// functions/api/vote.js
function jsonResponse(data, status = 200) {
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
  try {
    body = await request.json();
  } catch (e) {
    return jsonResponse({ error: "Neplatný JSON" }, 400);
  }

  if (body.website) {
    return jsonResponse({ ok: true, silent: true });
  }

  const type = String(body.type || "");
  const kv = env.VOTES_KV;

  if (!kv) {
    return jsonResponse({ error: "KV binding chybí" }, 500);
  }

  try {
    if (type === "poll") {
      const pollId = String(body.pollId || "").slice(0, 64);
      const optionId = String(body.optionId || "").slice(0, 64);
      if (!pollId || !optionId) return jsonResponse({ error: "Chybí pollId/optionId" }, 400);
      const key = `poll:${pollId}:${optionId}`;
      const current = Number(await kv.get(key)) || 0;
      await kv.put(key, String(current + 1));
      return jsonResponse({ ok: true, pollId, optionId, count: current + 1 });
    }

    if (type === "idea") {
      const ideaId = String(body.ideaId || "").slice(0, 64);
      if (!ideaId) return jsonResponse({ error: "Chybí ideaId" }, 400);
      const key = `idea:${ideaId}`;
      const current = Number(await kv.get(key)) || 0;
      await kv.put(key, String(current + 1));
      return jsonResponse({ ok: true, ideaId, count: current + 1 });
    }

    if (type === "topic") {
      const idea = String(body.idea || "").trim().slice(0, 200);
      const email = String(body.email || "").trim().slice(0, 120);
      if (idea.length < 3) return jsonResponse({ error: "Téma je moc krátké" }, 400);
      const id = `topic:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      await kv.put(id, JSON.stringify({ idea, email, createdAt: new Date().toISOString() }));
      return jsonResponse({ ok: true, id });
    }

    return jsonResponse({ error: "Neznámý typ" }, 400);
  } catch (e) {
    return jsonResponse({ error: "Chyba serveru", detail: String(e) }, 500);
  }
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
