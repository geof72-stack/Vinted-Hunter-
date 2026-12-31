// CotePop - Worker Cloudflare Vision + bibliothèque de stickers + historique privé.
// Bindings Production requis : D1 = DB ; R2 = STICKERS_BUCKET.
// Secret requis : OPENAI_API_KEY.
// L'historique conserve les 100 dernières identifications par compte.

const ALLOWED_ORIGIN = "https://geof72-stack.github.io";
const MAX_AI_IMAGE_CHARS = 11_000_000;
const MAX_ORIGINAL_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_STICKER_IMAGE_BYTES = 3 * 1024 * 1024;
const HISTORY_LIMIT = 100;
const MAX_STICKER_REFERENCES = 20;
const OPENAI_MODEL = "gpt-6.1-terra";

const SYSTEM_PROMPT = `
Tu es un expert de l'identification des figurines Funko Pop et de leurs éditions.
Analyse la photo avec une grande prudence. Lis en priorité le nom du personnage imprimé au bas de la boîte, le numéro Pop situé en haut à droite et le sticker d'édition visible.
N'invente jamais un numéro, un nom ou un sticker illisible. Si une information n'est pas lisible ou certaine, laisse le champ vide et explique l'incertitude dans notes.
Identifie le personnage et le numéro Pop. Reconnais les stickers et conventions, puis retourne leur forme courte lorsqu'elle est certaine : NYCC, SDCC, ECCC, C2E2, CCXP, MANILA, AFRICA, CONVENTION, CHASE, GITD, METALLIC, FLOCKED, DIAMOND.
Le champ search_query sert exclusivement à rechercher des annonces de prix. Il doit contenir uniquement le nom du personnage, le numéro Funko et le sticker abrégé s'il est visible. N'ajoute jamais le nom de la licence, ni les mots Funko, Funko Pop, Pop, figurine, vinyl, ni des termes génériques.
N'ajoute aucun mot qui n'est pas utile à l'identification de cette édition précise.
Retourne aussi le champ license : nom exact de la licence ou franchise (ex. One Piece, Naruto, Marvel), jamais Funko. Le champ brand désigne le fabricant si identifiable. Retourne stickers comme tableau de 0 à 3 stickers courts distincts, dans l’ordre visible. Conserve sticker comme premier sticker pour compatibilité. Ne déduis jamais un sticker non visible. Réponds uniquement par un JSON valide avec les champs item_name, license, brand, model, reference, sticker, stickers, search_query, confidence et notes.
confidence est un nombre entre 0 et 1.
`.trim();

function corsHeaders(origin = ALLOWED_ORIGIN) {
  return {
    "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function withCors(response, origin) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(origin))) headers.set(key, value);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(origin),
      "Cache-Control": "no-store"
    }
  });
}
function errorResponse(message, status = 400, origin = ALLOWED_ORIGIN, details = "") {
  const body = { error: message };
  if (details) body.details = details;
  return json(body, status, origin);
}
function uuid() {
  return crypto.randomUUID();
}
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return base64Url(new Uint8Array(digest));
}
function normalizeSticker(value) {
  const text = String(value || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const mappings = [
    [/NEW YORK COMIC CON|NYCC/, "NYCC"],
    [/SAN DIEGO COMIC CON|SDCC/, "SDCC"],
    [/EMERALD CITY COMIC CON|ECCC/, "ECCC"],
    [/CHICAGO COMIC|C2E2/, "C2E2"],
    [/CCXP/, "CCXP"],
    [/MANILA/, "MANILA"],
    [/AFRICA/, "AFRICA"],
    [/CONVENTION EXCLUSIVE|CONVENTION/, "CONVENTION"],
    [/CHASE/, "CHASE"],
    [/GLOW IN THE DARK|GITD/, "GITD"],
    [/METALLIC/, "METALLIC"],
    [/FLOCKED/, "FLOCKED"],
    [/DIAMOND/, "DIAMOND"]
  ];
  for (const [pattern, shortName] of mappings) if (pattern.test(text)) return shortName;
  return String(value || "").trim().slice(0, 60);
}
async function authenticate(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 LIMIT 1"
  ).bind(tokenHash, now).first();
  return row || null;
}
async function verifyAdmin(request, env) {
  const user = await authenticate(request, env);
  if (!user) return { error: "Authentification requise.", status: 401 };
  if (String(user.role || "").toLowerCase() !== "admin" || String(user.username || "").toLowerCase() !== "bebel") {
    return { error: "Accès réservé à l'administration.", status: 403 };
  }
  return { user };
}
function requireBindings(env) {
  if (!env.DB || !env.STICKERS_BUCKET) throw new Error("Bindings Cloudflare DB ou STICKERS_BUCKET manquants.");
}
function imageExtension(type) {
  const mime = String(type || "").toLowerCase().split(";")[0];
  const map = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/avif": "avif",
    "image/gif": "gif"
  };
  return map[mime] || "";
}
function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return "data:" + (blob.type || "image/jpeg") + ";base64," + bytesToBase64(bytes);
}
async function loadStickerReferences(env) {
  const rows = await env.DB.prepare(
    "SELECT id, keyword, display_name, image_key FROM stickers ORDER BY keyword COLLATE NOCASE LIMIT ?"
  ).bind(MAX_STICKER_REFERENCES).all();
  const references = [];
  for (const row of rows.results || []) {
    const object = await env.STICKERS_BUCKET.get(row.image_key);
    if (!object) continue;
    const mime = object.httpMetadata?.contentType || "image/jpeg";
    references.push({
      keyword: row.keyword,
      display_name: row.display_name,
      data_url: await blobToDataUrl(new Blob([await object.arrayBuffer()], { type: mime }))
    });
  }
  return references;
}
async function callVisionAI(env, imageData, references) {
  const content = [
    { type: "input_text", text: SYSTEM_PROMPT },
    { type: "input_image", image_url: imageData, detail: "high" }
  ];

  for (const reference of references) {
    content.push({
      type: "input_text",
      text: "Image de référence de sticker classée " + reference.keyword +
        " (" + reference.display_name +
        "). Utilise-la uniquement pour comparer le sticker visible."
    });
    content.push({
      type: "input_image",
      image_url: reference.data_url,
      detail: "high"
    });
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + env.OPENAI_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      store: false,
      input: [{ role: "user", content }],
      text: {
        format: { type: "json_object" }
      }
    })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data?.error?.message || "Erreur OpenAI HTTP " + response.status
    );
  }

  if (data.status === "incomplete") {
    throw new Error(
      "Réponse OpenAI incomplète : " +
      (data.incomplete_details?.reason || "réessaie avec une photo plus nette.")
    );
  }

  if (data.status === "failed") {
    throw new Error(
      data.error?.message || "La génération OpenAI a échoué."
    );
  }

  const output = data.output_text || (data.output || [])
    .flatMap(item => item.content || [])
    .filter(item => item.type === "output_text")
    .map(item => item.text)
    .join("\n");

  const cleaned = String(output || "").trim();

  if (!cleaned) {
    throw new Error("OpenAI n'a retourné aucun contenu exploitable.");
  }

  try {
    const parsed = JSON.parse(cleaned);

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("La réponse JSON n'est pas un objet.");
    }

    return parsed;
  } catch (error) {
    throw new Error(
      "Réponse de l'IA non conforme au format JSON : " +
      (error?.message || String(error)) +
      ". Réessaie avec la même photo."
    );
  }
}
async function trimUserHistory(env, userId) {
  const result = await env.DB.prepare(
    "SELECT id, image_key FROM identification_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?"
  ).bind(userId, HISTORY_LIMIT).all();
  for (const row of result.results || []) {
    if (row.image_key) await env.STICKERS_BUCKET.delete(row.image_key);
    await env.DB.prepare("DELETE FROM identification_history WHERE id = ? AND user_id = ?")
      .bind(row.id, userId).run();
  }
}
async function identify(request, env, origin, user) {
  if (!env.OPENAI_API_KEY) return errorResponse("Secret OPENAI_API_KEY manquant dans Cloudflare.", 500, origin);
  let form;
  try {
    form = await request.formData();
  } catch {
    return errorResponse("Envoi invalide. Recharge l'application puis réessaie.", 400, origin);
  }
  const imageData = form.get("image");
  const original = form.get("original_image");
  if (typeof imageData !== "string" || imageData.length > MAX_AI_IMAGE_CHARS ||
      !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(imageData)) {
    return errorResponse("Image d'analyse absente ou invalide. Formats IA acceptés : JPEG, PNG ou WEBP.", 400, origin);
  }
  if (!(original instanceof File) || !String(original.type || "").toLowerCase().startsWith("image/")) {
    return errorResponse("La photo originale est manquante. Sélectionne à nouveau ta photo.", 400, origin);
  }
  if (original.size <= 0 || original.size > MAX_ORIGINAL_IMAGE_BYTES) {
    return errorResponse("La photo originale doit peser moins de 12 Mo.", 413, origin);
  }
  const extension = imageExtension(original.type);
  if (!extension) return errorResponse("Format original non pris en charge. Utilise JPEG, PNG, WEBP ou HEIC.", 415, origin);
  let result;
  try {
    const references = await loadStickerReferences(env);
    result = await callVisionAI(env, imageData, references);
  } catch (error) {
    return errorResponse("Erreur pendant l'identification.", 502, origin, error?.message || String(error));
  }
  const itemName = String(result.item_name || "").trim().slice(0, 140);
  const reference = String(result.reference || "").trim().slice(0, 80);
  const stickers = normalizeCollectionStickers(result.stickers, result.sticker || "");
  const sticker = stickers.map(item => item.keyword).join(" ");
  const searchQuery = String(result.search_query || "").trim().slice(0, 140);
  if (!searchQuery) return errorResponse("L'objet n'a pas pu être identifié avec assez de précision.", 422, origin);
  const confidence = Math.max(0, Math.min(1, Number(result.confidence) || 0));
  const id = uuid();
  const createdAt = Math.floor(Date.now() / 1000);
  const imageKey = "history/" + user.id + "/" + id + "." + extension;
  try {
    await env.STICKERS_BUCKET.put(imageKey, original.stream(), {
      httpMetadata: { contentType: original.type || "application/octet-stream" },
      customMetadata: { user_id: String(user.id), identification_id: id }
    });
    await env.DB.prepare(
      "INSERT INTO identification_history (id, user_id, item_name, reference, sticker, search_query, confidence, notes, image_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      id, user.id, itemName || "Objet identifié", reference, sticker, searchQuery,
      confidence, String(result.notes || "").slice(0, 500), imageKey, createdAt
    ).run();
    await trimUserHistory(env, user.id);
  } catch (error) {
    await env.STICKERS_BUCKET.delete(imageKey).catch(() => {});
    return errorResponse("Identification réussie mais sauvegarde de l'historique impossible.", 500, origin, error?.message || String(error));
  }
  return json({
    item_name: itemName,
    brand: String(result.brand || "").slice(0, 80),
    model: String(result.model || "").slice(0, 100),
    reference,
    sticker,
    stickers,
    search_query: searchQuery,
    confidence,
    notes: String(result.notes || "").slice(0, 500),
    sticker_library_used: true,
    history_id: id,
    created_at: createdAt
  }, 200, origin);
}
async function getHistory(request, env, origin, user) {
  const url = new URL(request.url);
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 100);
  let result;
  if (q) {
    const like = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
    result = await env.DB.prepare(
      "SELECT id, item_name, reference, sticker, search_query, confidence, notes, created_at FROM identification_history WHERE user_id = ? AND (item_name LIKE ? ESCAPE '\\' OR reference LIKE ? ESCAPE '\\' OR sticker LIKE ? ESCAPE '\\' OR search_query LIKE ? ESCAPE '\\') ORDER BY created_at DESC, id DESC LIMIT ?"
    ).bind(user.id, like, like, like, like, HISTORY_LIMIT).all();
  } else {
    result = await env.DB.prepare(
      "SELECT id, item_name, reference, sticker, search_query, confidence, notes, created_at FROM identification_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
    ).bind(user.id, HISTORY_LIMIT).all();
  }
  return json({ history: result.results || [], limit: HISTORY_LIMIT }, 200, origin);
}
async function getHistoryImage(env, origin, user, id) {
  const row = await env.DB.prepare(
    "SELECT image_key FROM identification_history WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first();
  if (!row) return errorResponse("Identification introuvable.", 404, origin);
  const object = await env.STICKERS_BUCKET.get(row.image_key);
  if (!object) return errorResponse("Photo introuvable.", 404, origin);
  const headers = new Headers({
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    ...corsHeaders(origin)
  });
  return new Response(object.body, { headers });
}
async function deleteHistoryItem(env, origin, user, id) {
  const row = await env.DB.prepare(
    "SELECT image_key FROM identification_history WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first();
  if (!row) return errorResponse("Identification introuvable.", 404, origin);
  if (row.image_key) await env.STICKERS_BUCKET.delete(row.image_key);
  await env.DB.prepare("DELETE FROM identification_history WHERE id = ? AND user_id = ?")
    .bind(id, user.id).run();
  return json({ success: true }, 200, origin);
}
async function clearHistory(env, origin, user) {
  const rows = await env.DB.prepare(
    "SELECT image_key FROM identification_history WHERE user_id = ?"
  ).bind(user.id).all();
  for (const row of rows.results || []) if (row.image_key) await env.STICKERS_BUCKET.delete(row.image_key);
  await env.DB.prepare("DELETE FROM identification_history WHERE user_id = ?").bind(user.id).run();
  return json({ success: true, deleted: (rows.results || []).length }, 200, origin);
}

function normalizeCollectionStickers(values, legacySticker = "") {
  const source = Array.isArray(values) && values.length ? values : (legacySticker ? [legacySticker] : []);
  const seen = new Set(), result = [];
  for (const value of source) {
    const item = typeof value === "string" ? { keyword: value } : (value && typeof value === "object" ? value : null);
    if (!item) continue;
    const keyword = normalizeSticker(item.keyword || item.display_name || item.name || "");
    if (!keyword || seen.has(keyword.toUpperCase())) continue;
    seen.add(keyword.toUpperCase());
    result.push({ id: String(item.id || "").slice(0, 80), keyword, display_name: String(item.display_name || item.keyword || keyword).slice(0, 80) });
    if (result.length === 3) break;
  }
  return result;
}
function collectionIdentityKey(license, itemName, reference, sticker) {
  const normalize = value => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return [license, itemName, reference, sticker].map(normalize).join("|");
}
async function addCollectionItem(request, env, origin, user) {
  if (!env.OPENAI_API_KEY) return errorResponse("Secret OPENAI_API_KEY manquant dans Cloudflare.", 500, origin);
  let form;
  try { form = await request.formData(); }
  catch { return errorResponse("Envoi invalide. Recharge l'application puis réessaie.", 400, origin); }
  const imageData = form.get("image");
  const original = form.get("original_image");
  if (typeof imageData !== "string" || imageData.length > MAX_AI_IMAGE_CHARS ||
      !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(imageData)) {
    return errorResponse("Image d'analyse absente ou invalide. Formats acceptés : JPEG, PNG ou WEBP.", 400, origin);
  }
  if (!(original instanceof File) || !String(original.type || "").toLowerCase().startsWith("image/")) {
    return errorResponse("La photo originale est manquante. Sélectionne à nouveau ta photo.", 400, origin);
  }
  if (original.size <= 0 || original.size > MAX_ORIGINAL_IMAGE_BYTES) {
    return errorResponse("La photo originale doit peser moins de 12 Mo.", 413, origin);
  }
  const extension = imageExtension(original.type);
  if (!extension) return errorResponse("Format original non pris en charge. Utilise JPEG, PNG, WEBP ou HEIC.", 415, origin);
  let result;
  try {
    const references = await loadStickerReferences(env);
    result = await callVisionAI(env, imageData, references);
  } catch (error) {
    return errorResponse("Erreur pendant l'identification.", 502, origin, error?.message || String(error));
  }
  const itemName = String(result.item_name || "").trim().slice(0, 140);
  const license = String(result.license || result.brand || "").trim().slice(0, 100) || "Licence à identifier";
  const reference = String(result.reference || "").trim().slice(0, 80);
  const stickers = normalizeCollectionStickers(result.stickers, result.sticker || "");
  const sticker = stickers.map(item => item.keyword).join(" ");
  const searchQuery = String(result.search_query || "").trim().slice(0, 140);
  if (!itemName || !searchQuery) {
    return errorResponse("La Pop n'a pas pu être identifiée avec assez de précision. Essaie une photo plus nette.", 422, origin);
  }
  const identityKey = collectionIdentityKey(license, itemName, reference, sticker);
  const id = uuid();
  const createdAt = Math.floor(Date.now() / 1000);
  const imageKey = "collection/" + user.id + "/" + id + "." + extension;
  try {
    await env.STICKERS_BUCKET.put(imageKey, original.stream(), {
      httpMetadata: { contentType: original.type || "application/octet-stream" },
      customMetadata: { user_id: String(user.id), collection_item_id: id }
    });
    try {
      await env.DB.prepare(
        "INSERT INTO collection_items (id, user_id, license, item_name, reference, sticker, stickers_json, search_query, confidence, notes, identity_key, image_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        id, user.id, license, itemName, reference, sticker, JSON.stringify(stickers), searchQuery,
        Math.max(0, Math.min(1, Number(result.confidence) || 0)),
        String(result.notes || "").slice(0, 500), identityKey, imageKey, createdAt, createdAt
      ).run();
    } catch (insertError) {
      await env.STICKERS_BUCKET.delete(imageKey).catch(() => {});
      const message = String(insertError?.message || insertError);
      if (/unique|constraint/i.test(message)) {
        return errorResponse("Cette Pop est déjà présente dans ta collection. Les doublons sont refusés.", 409, origin);
      }
      throw insertError;
    }
  } catch (error) {
    await env.STICKERS_BUCKET.delete(imageKey).catch(() => {});
    return errorResponse("Impossible d'enregistrer cette Pop dans ta collection.", 500, origin, error?.message || String(error));
  }
  return json({
    success: true, item: {
      id, license, item_name: itemName, reference, sticker, stickers, search_query: searchQuery,
      confidence: Math.max(0, Math.min(1, Number(result.confidence) || 0)),
      notes: String(result.notes || "").slice(0, 500), created_at: createdAt
    }
  }, 201, origin);
}
async function getCollection(request, env, origin, user) {
  const url = new URL(request.url);
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 100);
  let result;
  if (q) {
    const like = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
    result = await env.DB.prepare(
      "SELECT id, license, item_name, reference, sticker, stickers_json, quote_cache_json, quotes_updated_at, search_query, confidence, notes, created_at, updated_at FROM collection_items WHERE user_id = ? AND (license LIKE ? ESCAPE '\\' OR item_name LIKE ? ESCAPE '\\' OR reference LIKE ? ESCAPE '\\' OR sticker LIKE ? ESCAPE '\\' OR stickers_json LIKE ? ESCAPE '\\' OR search_query LIKE ? ESCAPE '\\') ORDER BY license COLLATE NOCASE, item_name COLLATE NOCASE"
    ).bind(user.id, like, like, like, like, like, like).all();
  } else {
    result = await env.DB.prepare(
      "SELECT id, license, item_name, reference, sticker, stickers_json, quote_cache_json, quotes_updated_at, search_query, confidence, notes, created_at, updated_at FROM collection_items WHERE user_id = ? ORDER BY license COLLATE NOCASE, item_name COLLATE NOCASE"
    ).bind(user.id).all();
  }
  const items = (result.results || []).map(row => {
    let stickers = [];
    try { stickers = normalizeCollectionStickers(JSON.parse(row.stickers_json || "[]"), row.sticker || ""); }
    catch { stickers = normalizeCollectionStickers([], row.sticker || ""); }
    let quoteCache = null;
    try { quoteCache = JSON.parse(row.quote_cache_json || "{}"); } catch {}
    return { ...row, stickers, quote_cache: quoteCache, quotes_updated_at: row.quotes_updated_at || null };
  });
  return json({ items }, 200, origin);
}
async function getCollectionImage(env, origin, user, id) {
  const row = await env.DB.prepare(
    "SELECT image_key FROM collection_items WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first();
  if (!row) return errorResponse("Pop introuvable dans ta collection.", 404, origin);
  const object = await env.STICKERS_BUCKET.get(row.image_key);
  if (!object) return errorResponse("Photo introuvable.", 404, origin);
  return new Response(object.body, { headers: {
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    ...corsHeaders(origin)
  }});
}
async function updateCollectionItem(request, env, origin, user, id) {
  const row = await env.DB.prepare(
    "SELECT id, license, item_name, reference, sticker, stickers_json FROM collection_items WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first();
  if (!row) return errorResponse("Pop introuvable dans ta collection.", 404, origin);
  let body;
  try { body = await request.json(); }
  catch { return errorResponse("Données de modification invalides.", 400, origin); }
  const license = String(body.license ?? row.license).trim().slice(0, 100);
  const itemName = String(body.item_name ?? row.item_name).trim().slice(0, 140);
  const reference = String(body.reference ?? row.reference ?? "").trim().slice(0, 80);
  let existingStickers = [];
  try { existingStickers = JSON.parse(row.stickers_json || "[]"); } catch {}
  const stickers = normalizeCollectionStickers(
    body.stickers !== undefined ? body.stickers : existingStickers,
    body.stickers === undefined ? (body.sticker ?? row.sticker ?? "") : ""
  );
  const sticker = stickers.map(item => item.keyword).join(" ");
  if (!license || !itemName) return errorResponse("La licence et le nom sont obligatoires.", 400, origin);
  const identityKey = collectionIdentityKey(license, itemName, reference, sticker);
  try {
    await env.DB.prepare(
      "UPDATE collection_items SET license = ?, item_name = ?, reference = ?, sticker = ?, stickers_json = ?, identity_key = ?, quote_cache_json = '{}', quotes_updated_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?"
    ).bind(license, itemName, reference, sticker, JSON.stringify(stickers), identityKey, Math.floor(Date.now() / 1000), id, user.id).run();
  } catch (error) {
    if (/unique|constraint/i.test(String(error?.message || error))) {
      return errorResponse("Une Pop identique existe déjà dans ta collection. Modification refusée.", 409, origin);
    }
    throw error;
  }
  return json({ success: true }, 200, origin);
}
async function saveCollectionQuotes(request, env, origin, user, id) {
  const row = await env.DB.prepare("SELECT id, quote_cache_json FROM collection_items WHERE id = ? AND user_id = ? LIMIT 1").bind(id, user.id).first();
  if (!row) return errorResponse("Pop introuvable dans ta collection.", 404, origin);
  let body;
  try { body = await request.json(); } catch { return errorResponse("Données de cotes invalides.", 400, origin); }
  const average = Number(body.average);
  if (!Number.isFinite(average) || average < 0 || average > 10000000) return errorResponse("Valeur moyenne invalide.", 400, origin);
  const quotes = Array.isArray(body.quotes) ? body.quotes.slice(0, 4).map(q => ({
    label: String(q?.label || "Plateforme").slice(0, 40),
    value: Number(q?.value),
    count: Math.max(0, Math.min(100000, Math.floor(Number(q?.count) || 0)))
  })).filter(q => Number.isFinite(q.value) && q.value >= 0 && q.value <= 10000000) : [];
  let previousCache = null;
  try { previousCache = JSON.parse(row.quote_cache_json || "null"); } catch {}
  const previousAverage = Number(previousCache?.average);
  const hasPrevious = Number.isFinite(previousAverage);
  const trend = hasPrevious
    ? average > previousAverage ? "up" : average < previousAverage ? "down" : "same"
    : null;
  const updatedAt = Math.floor(Date.now() / 1000);
  const cache = {
    average,
    quotes,
    updated_at: updatedAt,
    ...(hasPrevious ? { previous_average: previousAverage, trend } : {})
  };
  await env.DB.prepare("UPDATE collection_items SET quote_cache_json = ?, quotes_updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(JSON.stringify(cache), updatedAt, id, user.id).run();
  return json({ success: true, quote_cache: cache }, 200, origin);
}
async function deleteCollectionItem(env, origin, user, id) {
  const row = await env.DB.prepare(
    "SELECT image_key FROM collection_items WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(id, user.id).first();
  if (!row) return errorResponse("Pop introuvable dans ta collection.", 404, origin);
  await env.DB.prepare("DELETE FROM collection_items WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  if (row.image_key) await env.STICKERS_BUCKET.delete(row.image_key);
  return json({ success: true }, 200, origin);
}


async function listShareableUsers(env, origin, user) {
  const result = await env.DB.prepare(
    "SELECT username FROM users WHERE active = 1 AND id <> ? ORDER BY username COLLATE NOCASE LIMIT 2000"
  ).bind(user.id).all();
  return json({ users: (result.results || []).map(row => row.username).filter(Boolean) }, 200, origin);
}
async function listCollectionShares(env, origin, user) {
  const outgoing = await env.DB.prepare(
    "SELECT s.id, s.created_at, u.username AS username FROM collection_shares s JOIN users u ON u.id = s.recipient_id WHERE s.owner_id = ? ORDER BY s.created_at DESC"
  ).bind(user.id).all();
  const incoming = await env.DB.prepare(
    "SELECT s.id, s.created_at, u.username AS username FROM collection_shares s JOIN users u ON u.id = s.owner_id WHERE s.recipient_id = ? ORDER BY s.created_at DESC"
  ).bind(user.id).all();
  return json({ outgoing: outgoing.results || [], incoming: incoming.results || [] }, 200, origin);
}
async function createCollectionShare(request, env, origin, user) {
  let body;
  try { body = await request.json(); } catch { return errorResponse("Données de partage invalides.", 400, origin); }
  const username = String(body.username || "").trim();
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) return errorResponse("Saisis un identifiant CotePop valide.", 400, origin);
  const recipient = await env.DB.prepare(
    "SELECT id, username FROM users WHERE username = ? COLLATE NOCASE AND active = 1 LIMIT 1"
  ).bind(username).first();
  if (!recipient) return errorResponse("Aucun utilisateur actif ne correspond à cet identifiant.", 404, origin);
  if (String(recipient.id) === String(user.id)) return errorResponse("Tu ne peux pas partager ta collection avec toi-même.", 400, origin);
  const existing = await env.DB.prepare(
    "SELECT id FROM collection_shares WHERE owner_id = ? AND recipient_id = ? LIMIT 1"
  ).bind(user.id, recipient.id).first();
  if (existing) return json({ success: true, already_shared: true, share: { id: existing.id, username: recipient.username } }, 200, origin);
  const id = uuid();
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    "INSERT INTO collection_shares (id, owner_id, recipient_id, created_at) VALUES (?, ?, ?, ?)"
  ).bind(id, user.id, recipient.id, now).run();
  return json({ success: true, share: { id, username: recipient.username, created_at: now } }, 201, origin);
}
async function revokeCollectionShare(env, origin, user, shareId) {
  const result = await env.DB.prepare(
    "DELETE FROM collection_shares WHERE id = ? AND owner_id = ?"
  ).bind(shareId, user.id).run();
  if (!result.meta?.changes) return errorResponse("Partage introuvable ou déjà révoqué.", 404, origin);
  return json({ success: true }, 200, origin);
}
async function getSharedCollection(env, origin, user, shareId) {
  const share = await env.DB.prepare(
    "SELECT s.id, s.owner_id, u.username AS owner_username FROM collection_shares s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND s.recipient_id = ? AND u.active = 1 LIMIT 1"
  ).bind(shareId, user.id).first();
  if (!share) return errorResponse("Ce partage n'existe plus ou ne t'est pas destiné.", 404, origin);
  const result = await env.DB.prepare(
    "SELECT id, license, item_name, reference, sticker, stickers_json, created_at, updated_at FROM collection_items WHERE user_id = ? ORDER BY license COLLATE NOCASE, item_name COLLATE NOCASE"
  ).bind(share.owner_id).all();
  const items = (result.results || []).map(row => {
    let stickers = [];
    try { stickers = normalizeCollectionStickers(JSON.parse(row.stickers_json || "[]"), row.sticker || ""); }
    catch { stickers = normalizeCollectionStickers([], row.sticker || ""); }
    return { ...row, stickers };
  });
  return json({ owner_username: share.owner_username, items, permission: "read" }, 200, origin);
}
async function getSharedCollectionImage(env, origin, user, shareId, itemId) {
  const share = await env.DB.prepare(
    "SELECT owner_id FROM collection_shares WHERE id = ? AND recipient_id = ? LIMIT 1"
  ).bind(shareId, user.id).first();
  if (!share) return errorResponse("Accès à cette collection non autorisé.", 403, origin);
  const row = await env.DB.prepare(
    "SELECT image_key FROM collection_items WHERE id = ? AND user_id = ? LIMIT 1"
  ).bind(itemId, share.owner_id).first();
  if (!row) return errorResponse("Pop introuvable dans cette collection.", 404, origin);
  const object = await env.STICKERS_BUCKET.get(row.image_key);
  if (!object) return errorResponse("Photo introuvable.", 404, origin);
  return new Response(object.body, { headers: {
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    ...corsHeaders(origin)
  }});
}
async function collectionShareRoutes(request, env, origin, url, user) {
  if (url.pathname === "/shares/users" && request.method === "GET") return listShareableUsers(env, origin, user);
  if (url.pathname === "/shares" && request.method === "GET") return listCollectionShares(env, origin, user);
  if (url.pathname === "/shares" && request.method === "POST") return createCollectionShare(request, env, origin, user);
  const sharedMatch = url.pathname.match(/^\/shares\/([^/]+)\/collection$/);
  if (sharedMatch && request.method === "GET") return getSharedCollection(env, origin, user, decodeURIComponent(sharedMatch[1]));
  const imageMatch = url.pathname.match(/^\/shares\/([^/]+)\/items\/([^/]+)\/image$/);
  if (imageMatch && request.method === "GET") {
    return getSharedCollectionImage(env, origin, user, decodeURIComponent(imageMatch[1]), decodeURIComponent(imageMatch[2]));
  }
  const revokeMatch = url.pathname.match(/^\/shares\/([^/]+)$/);
  if (revokeMatch && request.method === "DELETE") return revokeCollectionShare(env, origin, user, decodeURIComponent(revokeMatch[1]));
  return errorResponse("Route de partage introuvable.", 404, origin);
}

async function stickerRoutes(request, env, origin, url) {
  const auth = await verifyAdmin(request, env);
  if (auth.error) return errorResponse(auth.error, auth.status, origin);
  const method = request.method;
  if (url.pathname === "/stickers" && method === "GET") {
    const result = await env.DB.prepare(
      "SELECT id, keyword, display_name, created_at, updated_at FROM stickers ORDER BY keyword COLLATE NOCASE, updated_at DESC"
    ).all();
    return json({ stickers: result.results || [] }, 200, origin);
  }
  if (url.pathname === "/stickers" && method === "POST") {
    const form = await request.formData();
    const keyword = String(form.get("keyword") || "").trim().toUpperCase().slice(0, 40);
    const displayName = String(form.get("display_name") || "").trim().slice(0, 80);
    const image = form.get("image");
    if (!keyword || !displayName || !(image instanceof File)) return errorResponse("Mot-clé, nom et image obligatoires.", 400, origin);
    if (!image.type.startsWith("image/") || image.size > MAX_STICKER_IMAGE_BYTES) return errorResponse("Image invalide ou supérieure à 3 Mo.", 413, origin);
    const ext = imageExtension(image.type);
    if (!ext) return errorResponse("Format d'image non pris en charge.", 415, origin);
    const id = uuid(), now = Math.floor(Date.now() / 1000), key = "stickers/" + id + "." + ext;
    await env.STICKERS_BUCKET.put(key, image.stream(), { httpMetadata: { contentType: image.type } });
    await env.DB.prepare("INSERT INTO stickers (id, keyword, display_name, image_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, keyword, displayName, key, now, now).run();
    return json({ success: true, id }, 201, origin);
  }
  const match = url.pathname.match(/^\/stickers\/([^/]+)(?:\/image)?$/);
  if (!match) return errorResponse("Not found", 404, origin);
  const id = decodeURIComponent(match[1]);
  const imageRoute = url.pathname.endsWith("/image");
  const row = await env.DB.prepare("SELECT id, keyword, display_name, image_key FROM stickers WHERE id = ?").bind(id).first();
  if (!row) return errorResponse("Sticker introuvable.", 404, origin);
  if (imageRoute && method === "GET") {
    const object = await env.STICKERS_BUCKET.get(row.image_key);
    if (!object) return errorResponse("Image introuvable.", 404, origin);
    return new Response(object.body, { headers: {
      "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
      "Cache-Control": "private, no-store",
      ...corsHeaders(origin)
    }});
  }
  if (imageRoute) return errorResponse("Method not allowed", 405, origin);
  if (method === "PUT") {
    const form = await request.formData();
    const keyword = String(form.get("keyword") || row.keyword).trim().toUpperCase().slice(0, 40);
    const displayName = String(form.get("display_name") || row.display_name).trim().slice(0, 80);
    const image = form.get("image");
    let imageKey = row.image_key;
    if (image instanceof File && image.size > 0) {
      if (!image.type.startsWith("image/") || image.size > MAX_STICKER_IMAGE_BYTES) return errorResponse("Image invalide ou supérieure à 3 Mo.", 413, origin);
      const ext = imageExtension(image.type);
      if (!ext) return errorResponse("Format d'image non pris en charge.", 415, origin);
      imageKey = "stickers/" + id + "." + ext;
      await env.STICKERS_BUCKET.put(imageKey, image.stream(), { httpMetadata: { contentType: image.type } });
      if (row.image_key !== imageKey) await env.STICKERS_BUCKET.delete(row.image_key);
    }
    await env.DB.prepare("UPDATE stickers SET keyword = ?, display_name = ?, image_key = ?, updated_at = ? WHERE id = ?")
      .bind(keyword, displayName, imageKey, Math.floor(Date.now() / 1000), id).run();
    return json({ success: true }, 200, origin);
  }
  if (method === "DELETE") {
    await env.STICKERS_BUCKET.delete(row.image_key);
    await env.DB.prepare("DELETE FROM stickers WHERE id = ?").bind(id).run();
    return json({ success: true }, 200, origin);
  }
  return errorResponse("Method not allowed", 405, origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || ALLOWED_ORIGIN;
    if (origin !== ALLOWED_ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(origin) });
    const url = new URL(request.url);
    try {
      if (url.pathname === "/" || url.pathname === "/health") {
        return json({ status: "ok", service: "cotepop-vision", history_limit: HISTORY_LIMIT }, 200, origin);
      }
      requireBindings(env);
      if (url.pathname === "/identify") {
        if (request.method !== "POST") return errorResponse("Method not allowed", 405, origin);
        const user = await authenticate(request, env);
        if (!user) return errorResponse("Session expirée. Reconnecte-toi à CotePop.", 401, origin);
        return identify(request, env, origin, user);
      }
      if (url.pathname === "/history" || url.pathname.startsWith("/history/")) {
        const user = await authenticate(request, env);
        if (!user) return errorResponse("Session expirée. Reconnecte-toi à CotePop.", 401, origin);
        if (url.pathname === "/history" && request.method === "GET") return getHistory(request, env, origin, user);
        if (url.pathname === "/history" && request.method === "DELETE") return clearHistory(env, origin, user);
        const match = url.pathname.match(/^\/history\/([^/]+)(?:\/image)?$/);
        if (!match) return errorResponse("Not found", 404, origin);
        const id = decodeURIComponent(match[1]);
        if (url.pathname.endsWith("/image") && request.method === "GET") return getHistoryImage(env, origin, user, id);
        if (!url.pathname.endsWith("/image") && request.method === "DELETE") return deleteHistoryItem(env, origin, user, id);
        return errorResponse("Method not allowed", 405, origin);
      }
      if (url.pathname === "/collection/add") {
        if (request.method !== "POST") return errorResponse("Method not allowed", 405, origin);
        const user = await authenticate(request, env);
        if (!user) return errorResponse("Session expirée. Reconnecte-toi à CotePop.", 401, origin);
        return addCollectionItem(request, env, origin, user);
      }
      if (url.pathname === "/collection" || url.pathname.startsWith("/collection/")) {
        const user = await authenticate(request, env);
        if (!user) return errorResponse("Session expirée. Reconnecte-toi à CotePop.", 401, origin);
        if (url.pathname === "/collection" && request.method === "GET") return getCollection(request, env, origin, user);
        const quoteMatch = url.pathname.match(/^\/collection\/([^/]+)\/quotes$/);
        if (quoteMatch && request.method === "POST") return saveCollectionQuotes(request, env, origin, user, decodeURIComponent(quoteMatch[1]));
        const match = url.pathname.match(/^\/collection\/([^/]+)(?:\/image)?$/);
        if (!match) return errorResponse("Not found", 404, origin);
        const id = decodeURIComponent(match[1]);
        if (url.pathname.endsWith("/image") && request.method === "GET") return getCollectionImage(env, origin, user, id);
        if (!url.pathname.endsWith("/image") && request.method === "PUT") return updateCollectionItem(request, env, origin, user, id);
        if (!url.pathname.endsWith("/image") && request.method === "DELETE") return deleteCollectionItem(env, origin, user, id);
        return errorResponse("Method not allowed", 405, origin);
      }
      if (url.pathname === "/shares" || url.pathname.startsWith("/shares/")) {
        const user = await authenticate(request, env);
        if (!user) return errorResponse("Session expirée. Reconnecte-toi à CotePop.", 401, origin);
        return collectionShareRoutes(request, env, origin, url, user);
      }
      if (url.pathname === "/stickers" || url.pathname.startsWith("/stickers/")) {
        return stickerRoutes(request, env, origin, url);
      }
      return errorResponse("Not found", 404, origin);
    } catch (error) {
      return errorResponse("Erreur interne du Worker.", 500, origin, error?.message || String(error));
    }
  }
};
