// scripts/generate-ideas.mjs
// Stačí Node 18+ (fetch je vestavěný). Běží v GitHub Actions každých 12 hodin.
import fs from "node:fs/promises";
import path from "node:path";

const CHANNEL_ID = process.env.YOUTUBE_CHANNEL_ID || "UCH9niwaXQ_4DknNyLw2o6nA";
const AI_PROVIDER = (process.env.AI_PROVIDER || "gemini").toLowerCase();
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const NAPADY_PATH = path.resolve("napady.json");

function parseRssTitles(xml) {
  const titles = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let m;
  while ((m = entryRegex.exec(xml)) !== null) {
    const block = m[1];
    const r = /<title[^>]*>([\s\S]*?)<\/title>/.exec(block);
    if (r) {
      const t = r[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
      if (t) titles.push(t);
    }
  }
  return titles.slice(0, 15);
}

async function fetchRecentTitles() {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(CHANNEL_ID)}`;
  const res = await fetch(url, { headers: { "User-Agent": "JsemSlejdrIdeasBot/1.0" } });
  if (!res.ok) throw new Error(`RSS fetch failed: ${res.status}`);
  return parseRssTitles(await res.text());
}

function stripCodeFence(text) {
  return String(text || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function normalizeThumb(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 3).join(" ").toUpperCase() || "NOVÉ VIDEO";
}

async function generateWithGemini(prompt) {
  if (!GEMINI_API_KEY) throw new Error("Chybí GEMINI_API_KEY");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.85, responseMimeType: "application/json" }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Gemini error: " + JSON.stringify(data));
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  return text;
}

async function generateWithOpenAI(prompt) {
  if (!OPENAI_API_KEY) throw new Error("Chybí OPENAI_API_KEY");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      temperature: 0.85,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Jsi kreativní stratég YouTube kanálu. Vracíš vždy validní JSON." },
        { role: "user", content: prompt }
      ]
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error("OpenAI error: " + JSON.stringify(data));
  return data?.choices?.[0]?.message?.content || "";
}

function buildPrompt(recentTitles, existingTitles) {
  return `Jsem český YouTube tvůrce (Roblox RP, herní videa, výzvy, stavby map, reaction/komentáře).
Moje posledních 15 videí:
${recentTitles.map((t, i) => `${i + 1}. ${t}`).join("\n")}

Už existující nápady (neopakuj je):
${existingTitles.slice(0, 30).join("; ") || "(žádné)"}

Vymysli přesně 3 nová videa, která navazují na to, co na kanálu funguje, ale nejsou kopií.
Vrať ONLY validní JSON objekt ve tvaru:
{
  "ideas": [
    {
      "title": "Pracovní název videa (česky, poutavě)",
      "thumbText": "MAX 3 SLOVA NA MINIATURU",
      "editNote": "Krátká poznámka pro střihače (1 věta)"
    }
  ]
}`;
}

async function main() {
  const recentTitles = await fetchRecentTitles();
  if (!recentTitles.length) throw new Error("RSS nevrátil žádná videa");

  let napady = { updatedAt: new Date().toISOString(), items: [] };
  try {
    const raw = await fs.readFile(NAPADY_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.items)) napady = parsed;
  } catch (e) {
    // soubor ještě neexistuje – vytvoříme nový
  }

  const existingTitles = napady.items.map((i) => i.title);
  const prompt = buildPrompt(recentTitles, existingTitles);

  const rawAi = AI_PROVIDER === "openai"
    ? await generateWithOpenAI(prompt)
    : await generateWithGemini(prompt);

  let parsedAi;
  try {
    parsedAi = JSON.parse(stripCodeFence(rawAi));
  } catch (e) {
    throw new Error("AI nevrátila validní JSON: " + rawAi.slice(0, 300));
  }

  const ideas = Array.isArray(parsedAi.ideas) ? parsedAi.ideas : [];
  if (!ideas.length) throw new Error("AI nevrátila žádné nápady");

  const today = new Date().toISOString().slice(0, 10);
  const newItems = ideas.slice(0, 3).map((idea, idx) => ({
    id: `ai-${Date.now()}-${idx + 1}`,
    date: today,
    title: String(idea.title || "Nové video").slice(0, 160),
    thumbText: normalizeThumb(idea.thumbText),
    editNote: String(idea.editNote || "").slice(0, 300),
    status: "Nápad"
  }));

  napady.items = [...newItems, ...napady.items].slice(0, 100);
  napady.updatedAt = new Date().toISOString();

  await fs.writeFile(NAPADY_PATH, JSON.stringify(napady, null, 2) + "\n", "utf8");
  console.log(`Přidány ${newItems.length} nové nápady do napady.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
