// Visiting /api/chat in a browser confirms that this Pages Function deployed.
export async function onRequestGet() {
  return json({
    ok: true,
    message: 'Study Hub AI endpoint is deployed. Send a POST request from the AI chat.'
  });
}

export async function onRequestPost({ request, env }) {
  const apiKey = env.OPENAI_API_KEY || env.BAZAARLINK_API_KEY;
  if (!apiKey) {
    return json({ error: 'Missing API key. Add your BazaarLink key as the OPENAI_API_KEY Cloudflare secret, then redeploy.' }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'The request body must be valid JSON.' }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: 'Send at least one message.' }, 400);
  }

  const messages = body.messages
    .filter(message => message && ['user', 'assistant'].includes(message.role) && typeof message.content === 'string')
    .slice(-30)
    .map(message => ({ role: message.role, content: message.content.slice(0, 12000) }));

  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return json({ error: 'The last message must be from the user.' }, 400);
  }

  try {
    const upstream = await fetch('https://api.bazaarlink.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'Study Hub'
      },
      body: JSON.stringify({
        model: env.BAZAARLINK_MODEL || 'openai/gpt-4o',
        messages: [
          { role: 'system', content: 'You are Study Hub, a helpful study assistant. Explain clearly, use age-appropriate language, and guide students through problems rather than simply doing all their work.' },
          ...messages
        ],
        temperature: 0.7
      })
    });

    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = result?.error?.message || result?.message || `BazaarLink returned HTTP ${upstream.status}.`;
      return json({ error: detail }, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502);
    }

    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) {
      return json({ error: 'BazaarLink did not return a text response. Check that the selected model supports chat completions.' }, 502);
    }
    return json({ reply: reply.trim() });
  } catch (error) {
    return json({ error: `Could not reach BazaarLink: ${error.message}` }, 502);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
