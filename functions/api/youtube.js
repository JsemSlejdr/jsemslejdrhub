// functions/api/youtube.js
const CACHE_TTL_SECONDS = 15 * 60;
const RSS_BASE = "https://www.youtube.com/feeds/videos.xml?channel_id=";

const DEFAULT_CHANNELS = [
  "UCH9niwaXQ_4DknNyLw2o6nA"
];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}, s-maxage=${CACHE_TTL_SECONDS}`,
      "Access-Control-Allow-Origin": "*"
    }
  });
}

function parseXml(xmlText) {
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRegex.exec(xmlText)) !== null) {
    const block = m[1];
    const get = (tag) => {
      const r = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(block);
      if (!r) return "";
      return r[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
    };
    const videoId = get("yt:videoId");
    const title = get("title");
    const published = get("published");
    const updated = get("updated");
    const channelTitle = get("name");
    const linkMatch = /<link[^>]*rel="alternate"[^>]*href="([^"]+)"/.exec(block);
    const link = linkMatch ? linkMatch[1] : (videoId ? `https://www.youtube.com/watch?v=${videoId}` : "");
    const thumbMatch = /<media:thumbnail[^>]*url="([^"]+)"/.exec(block);
    const thumbnail = thumbMatch ? thumbMatch[1] : (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");
    const viewsMatch = /<media:statistics[^>]*views="(\d+)"/.exec(block);
    const views = viewsMatch ? Number(viewsMatch[1]) : null;
    const isShort = link.includes("/shorts/") || /#shorts/i.test(title);
    entries.push({
      id: videoId,
      title,
      url: link,
      thumbnail,
      publishedAt: published,
      updatedAt: updated,
      channelTitle,
      views,
      type: isShort ? "short" : "video"
    });
  }
  return entries;
}

async function fetchChannel(channelId) {
  const url = RSS_BASE + encodeURIComponent(channelId);
  const res = await fetch(url, {
    headers: {
      "User-Agent": "JsemSlejdrHub/1.0",
      "Accept": "application/atom+xml, application/xml, text/xml"
    },
    cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true }
  });
  if (!res.ok) throw new Error(`RSS fetch failed: ${res.status}`);
  const xml = await res.text();
  return parseXml(xml).slice(0, 15);
}

export async function onRequestGet(context) {
  const { request } = context;
  const url = new URL(request.url);
  const channelsParam = url.searchParams.get("channels");
  const channelIds = channelsParam
    ? channelsParam.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_CHANNELS;

  const cache = caches.default;
  const cacheKey = new Request(url.toString(), request);
  const cached = await cache.match(cacheKey);
  if (cached) {
    const body = await cached.text();
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}, s-maxage=${CACHE_TTL_SECONDS}`,
        "Access-Control-Allow-Origin": "*",
        "X-Cache": "HIT"
      }
    });
  }

  try {
    const results = await Promise.all(
      channelIds.map(async (id) => {
        try {
          const items = await fetchChannel(id);
          return { id, items };
        } catch (e) {
          return { id, items: [], error: String(e) };
        }
      })
    );
    const channels = {};
    results.forEach((r) => { channels[r.id] = { items: r.items }; });
    const payload = { updatedAt: new Date().toISOString(), channels };
    const response = jsonResponse(payload, 200);
    context.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch (e) {
    return jsonResponse({ error: "Failed to load feed", detail: String(e) }, 502);
  }
}
