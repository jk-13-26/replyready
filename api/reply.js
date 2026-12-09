// Vercel serverless function. The Gemini key stays on the server (env var), never in the browser.
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { shop, msg, lang, tone } = req.body || {};
  if (!shop || !msg) return res.status(400).json({ error: "Missing shop info or message" });
  if (String(shop).length > 8000 || String(msg).length > 2000) return res.status(400).json({ error: "Input too long" });

  const prompt = `You write WhatsApp/Instagram replies for a small online seller.

SHOP INFO (the ONLY source of facts):
"""
${shop}
"""

CUSTOMER MESSAGE:
"""
${msg}
"""

Rules:
- Reply language: ${lang}. Tone: ${tone}.
- If the language is Roman Urdu, write ONLY in Latin/English letters (e.g. "hai", "hain", "kar dein"). Never use any Urdu/Arabic script characters. If the language is Urdu, use Urdu script only, with no Latin words except numbers, prices and product names.
- Use ONLY facts from the shop info. Never invent prices, stock, delivery times or policies.
- If the answer is not in the shop info, say politely that you will check and confirm shortly.
- Keep it natural and chat-like, short (1-4 sentences), with at most one emoji. Ready to send as is.
- Give 3 different options: first a direct answer, second a warmer one that gently encourages the order, third the shortest.
Return ONLY JSON: [{"label":"Direct","text":"..."},{"label":"Warm","text":"..."},{"label":"Short","text":"..."}]`;

  const first = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const models = [first, "gemini-2.5-flash", "gemini-2.5-flash-lite"].filter((m, i, arr) => arr.indexOf(m) === i);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let lastError = "AI error";

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", maxOutputTokens: 800 }
            })
          }
        );
        const data = await r.json().catch(() => ({}));
        if (r.ok) {
          const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
          const text = parts.map(p => p.text || "").join("");
          if (text) return res.status(200).json({ text });
          lastError = "Empty answer";
          break;
        }
        lastError = (data.error && data.error.message) || ("AI error " + r.status);
        if (r.status === 503 || r.status === 429 || r.status === 500) { await sleep(900); continue; } // busy: retry, then next model
        break; // 404 / 400 / 403: try next model
      } catch (e) {
        lastError = "Network error";
        await sleep(500);
      }
    }
  }
  res.status(502).json({ error: lastError });
};
