
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/chat") {
      if (request.method === "GET") {
        return json({
          ok: true,
          message: "Study Hub Gemini endpoint is working."
        });
      }

      if (request.method !== "POST") {
        return json({ error: "Method not allowed." }, 405);
      }

      return handleChat(request, env);
    }

    return env.ASSETS.fetch(request);
  }
};

async function handleChat(request, env) {
  const apiKey = env.OPENAI_API_KEY;

  if (!apiKey) {
    return json({ error: "Missing Gemini API key." }, 500);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON request." }, 400);
  }

  if (!Array.isArray(body.messages) || !body.messages.length) {
    return json({ error: "Send at least one message." }, 400);
  }

  const messages = body.messages
    .filter(m =>
      m &&
      ["user", "assistant"].includes(m.role) &&
      typeof m.content === "string"
    )
    .slice(-30);

  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "Last message must be from the user." }, 400);
  }

  const contents = messages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content.slice(0, 12000) }]
  }));

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "You are Study Hub, a helpful study assistant. Explain clearly, use age-appropriate language, and guide students through problems rather than simply doing all their work."
            }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048
          }
        })
      }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      return json({
        error: result?.error?.message || `Gemini API error: ${response.status}`
      }, response.status);
    }

    const reply = result?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("");

    if (!reply || !reply.trim()) {
      return json({ error: "Gemini returned no text response." }, 502);
    }

    return json({ reply: reply.trim() });

  } catch (error) {
    return json({ error: error.message || "Could not reach Gemini." }, 502);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
