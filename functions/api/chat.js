export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/chat") {
      if (request.method === "GET") {
        return json({
          ok: true,
          message: "Study Hub AI endpoint is deployed."
        });
      }

      if (request.method !== "POST") {
        return json({ error: "Method not allowed." }, 405);
      }

      return handleChat(request, env);
    }

    // Serve your website's static files.
    return env.ASSETS.fetch(request);
  }
};

async function handleChat(request, env) {
  const apiKey = env.OPENAI_API_KEY || env.BAZAARLINK_API_KEY;

  if (!apiKey) {
    return json({ error: "Missing BazaarLink API key. Add OPENAI_API_KEY as a Worker secret." }, 500);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: "The request body must be valid JSON." }, 400);
  }

  if (!Array.isArray(body.messages) || !body.messages.length) {
    return json({ error: "Send at least one message." }, 400);
  }

  let messages;
  try {
    messages = body.messages
    .filter(m => m && ["user", "assistant"].includes(m.role))
    .slice(-12)
    .map(m => {
      if (typeof m.content === "string") {
        return { role: m.role, content: m.content.slice(0, 12000) };
      }
      if (m.role !== "user" || !Array.isArray(m.content)) return null;
      const content = [];
      for (const part of m.content.slice(0, 4)) {
        if (part?.type === "text" && typeof part.text === "string") {
          content.push({ type: "text", text: part.text.slice(0, 12000) });
        } else if (part?.type === "image_url" && typeof part.image_url?.url === "string") {
          const match = part.image_url.url.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/);
          if (!match || match[2].length > 4_200_000) {
            throw new Error("Images must be valid PNG, JPG, or WEBP files no larger than 3 MB each.");
          }
          content.push({ type: "image_url", image_url: { url: part.image_url.url } });
        }
      }
      return content.length ? { role: m.role, content } : null;
    })
    .filter(Boolean);
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "The last message must be from the user." }, 400);
  }

  try {
    const upstream = await fetch("https://api.bazaarlink.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Study Hub"
      },
      body: JSON.stringify({
        model: env.BAZAARLINK_MODEL || "openai/gpt-4o",
        messages: [
          {
            role: "system",
            content: "You are Study Hub, a helpful study assistant. Explain clearly, use age-appropriate language, and guide students through problems rather than simply doing all their work."
          },
          ...messages
        ],
        temperature: 0.7
      })
    });

    const result = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      return json({
        error: result?.error?.message || result?.message || `BazaarLink returned HTTP ${upstream.status}.`
      }, upstream.status);
    }

    const reply = result?.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "BazaarLink returned no text response." }, 502);
    }

    return json({ reply: reply.trim() });

  } catch (error) {
    return json({ error: `Could not reach BazaarLink: ${error.message}` }, 502);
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
