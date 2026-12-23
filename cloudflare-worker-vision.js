// CotePop - Cloudflare Worker pour l'identification visuelle OpenAI.
// Configure le secret OPENAI_API_KEY dans les paramètres du Worker.
const ALLOWED_ORIGIN = "https://geof72-stack.github.io";
const MAX_IMAGE_CHARS = 11_000_000;

function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin && origin !== ALLOWED_ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Accept",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }
    const url = new URL(request.url);
    if (url.pathname !== "/identify") return json({ error: "Not found" }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (!env.OPENAI_API_KEY) return json({ error: "Secret OPENAI_API_KEY manquant dans Cloudflare." }, 500);

    try {
      const body = await request.json();
      const image = body?.image;
      if (typeof image !== "string" || image.length > MAX_IMAGE_CHARS) {
        return json({ error: "Image absente ou trop volumineuse. Essaie une photo plus légère." }, 400);
      }
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) {
        return json({ error: "Format accepté : JPEG, PNG ou WEBP." }, 400);
      }

      const prompt = [
        "Tu es un expert en identification d'objets de collection et produits de seconde main.",
        "Analyse uniquement ce qui est visible. Lis les textes et références visibles sur la boîte ou l'objet.",
        "Identifie l'objet le plus précisément possible, sans inventer une référence ou une édition.",
        "Prépare une requête courte et utile pour rechercher le même objet sur eBay, Vinted et Leboncoin.",
        "Si l'objet est une figurine Funko, indique le nom du personnage et le numéro Pop uniquement s'il est lisible ou certain.",
        "Réponds uniquement avec un objet JSON valide contenant : item_name (nom descriptif), brand (marque ou chaîne vide), model (modèle ou chaîne vide), reference (référence visible ou chaîne vide), search_query (mots-clés de recherche, sans mots incertains), confidence (nombre entre 0 et 1), notes (limite ou détail utile, chaîne vide si rien).",
        "Si l'identification est incertaine, indique-le dans notes et garde search_query prudent."
      ].join(" ");

      const aiResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          store: false,
          input: [{
            role: "user",
            content: [
              { type: "input_text", text: prompt },
              { type: "input_image", image_url: image, detail: "high" }
            ]
          }]
        })
      });
      const aiData = await aiResponse.json();
      if (!aiResponse.ok) {
        return json({ error: "Erreur de l'API OpenAI.", details: aiData?.error?.message || `HTTP ${aiResponse.status}` }, aiResponse.status);
      }

      const outputText = aiData.output_text || (aiData.output || [])
        .flatMap(item => item.content || [])
        .filter(item => item.type === "output_text")
        .map(item => item.text)
        .join("\n");
      let result;
      try {
        const cleaned = outputText.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
        result = JSON.parse(cleaned);
      } catch {
        return json({ error: "La réponse de l'IA n'a pas pu être interprétée. Réessaie avec une autre photo." }, 502);
      }
      const searchQuery = String(result.search_query || "").trim().slice(0, 140);
      if (!searchQuery) return json({ error: "L'objet n'a pas pu être identifié avec assez de précision." }, 422);
      return json({
        item_name: String(result.item_name || "").slice(0, 140),
        brand: String(result.brand || "").slice(0, 80),
        model: String(result.model || "").slice(0, 100),
        reference: String(result.reference || "").slice(0, 80),
        search_query: searchQuery,
        confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0)),
        notes: String(result.notes || "").slice(0, 240)
      });
    } catch (error) {
      return json({ error: "Erreur pendant l'identification.", details: error?.message || String(error) }, 500);
    }
  }
};
