// functions/api/order.js
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store"
    }
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  let body;
  try { body = await request.json(); } catch { return json({ error: "Neplatný JSON" }, 400); }

  if (body.website) return json({ ok: true });

  const orderId = "SLJ-" + Date.now().toString(36).toUpperCase().slice(-6);
  const order = {
    orderId,
    createdAt: new Date().toISOString(),
    ...body
  };

  if (env.VOTES_KV) {
    try {
      await env.VOTES_KV.put(`order:${orderId}`, JSON.stringify(order));
    } catch (e) {}
  }

  return json({ ok: true, orderId });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}
