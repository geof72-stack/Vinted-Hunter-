/**
 * CotePop Notifications Worker
 * Cron: every 12 hours. Bind DB to the existing cotepop-auth D1 database.
 *
 * Required secrets:
 * EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, APISH_API_KEY, REEFAPI_API_KEY,
 * WHATNOT_API_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
 *
 * Optional vars:
 * MARKET_WORKER_URL (defaults to the existing CotePop market Worker)
 */
const EUROPEAN_AND_US_MARKETS = [
  "EBAY_FR", "EBAY_US", "EBAY_DE", "EBAY_IT",
  "EBAY_ES", "EBAY_NL", "EBAY_BE"
];
const DEFAULT_BRANDS = ["295656", "15436642"];
const MAX_RESULTS = 50;
const APP_URL = "https://geof72-stack.github.io/Vinted-Hunter/";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "https://geof72-stack.github.io",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}
function normalize(value) {
  return String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr-FR")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function words(value) { return normalize(value).split(/\s+/).filter(Boolean); }
function matches(title, query) {
  const titleWords = new Set(words(title));
  return words(query).every(word => titleWords.has(word));
}
function matchesEbay(title, query) {
  const ignored = new Set(["funko", "pop"]);
  const required = words(query).filter(word => !ignored.has(word) && !/^\d+$/.test(word));
  const available = new Set(words(title));
  return required.every(word => available.has(word));
}
// Notifications eBay: accept only listings whose title explicitly identifies Funko.
// This filter is intentionally limited to the notifications Worker; the Cotes tab is untouched.
function isFunkoPopListing(title) {
  return words(title).includes("funko");
}
function hasCustomExcluded(item, listing) {
  const excluded = (item.excluded || []).flatMap(words);
  const titleWords = new Set(words([listing.title, listing.description, listing.condition].filter(Boolean).join(" ")));
  return excluded.some(word => titleWords.has(word));
}
function vintedQuery(item) {
  return [item.keywords || "", ...(item.stickers || []).map(s => s.keyword || s.display_name || "").filter(Boolean)]
    .join(" ").replace(/\s+/g," ").trim();
}
const EXCLUDED = new Set(["signe","signee","signed","signature","damage","damaged","abimee","abime","autographed","autograph"]);
function isExcluded(item) {
  const all = words([item.title,item.description,item.condition].filter(Boolean).join(" "));
  return all.some(word => EXCLUDED.has(word));
}
function safeUrl(value) {
  try { const u = new URL(String(value || "")); return u.protocol === "https:" ? u.href : ""; }
  catch (_) { return ""; }
}
function stableString(value) {
  if (Array.isArray(value)) return "[" + value.map(stableString).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k)+":"+stableString(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
async function hash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2,"0")).join("");
}
function queryFor(item, provider) {
  const base = vintedQuery(item);
  if (provider === "ebay" || provider === "leboncoin") {
    const brandNames = (item.brands || []).map(b => typeof b === "string" ? b : b?.name || "").filter(Boolean);
    return [...brandNames, base].filter(Boolean).join(" ").replace(/\s+/g," ").trim();
  }
  return base;
}
function inPriceRange(item, listing) {
  const p = Number(listing.price);
  if (!Number.isFinite(p) || p <= 0) return false;
  if (item.minPrice > 0 && p < item.minPrice) return false;
  if (item.maxPrice > 0 && p > item.maxPrice) return false;
  return true;
}
async function getEbayToken(env) {
  const credentials = btoa(env.EBAY_CLIENT_ID + ":" + env.EBAY_CLIENT_SECRET);
  const response = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + credentials, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope"
  });
  const body = await response.json();
  if (!response.ok || !body.access_token) throw new Error(body.error_description || "Authentification eBay impossible.");
  return body.access_token;
}
function ebayLanguage(market) {
  return ({EBAY_FR:"fr-FR",EBAY_US:"en-US",EBAY_DE:"de-DE",EBAY_IT:"it-IT",EBAY_ES:"es-ES",EBAY_NL:"nl-NL",EBAY_BE:"fr-BE"})[market] || "fr-FR";
}
async function searchEbay(q, item, env) {
  const token = await getEbayToken(env);
  const results = [];
  for (const market of EUROPEAN_AND_US_MARKETS) {
    const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
    // Une seule requête globale par recherche et par marché. Aucun découpage par mot.
    url.searchParams.set("q", q);
    url.searchParams.set("limit", String(MAX_RESULTS));
    const response = await fetch(url, { headers: {
      Authorization: "Bearer " + token,
      "X-EBAY-C-MARKETPLACE-ID": market,
      "Accept-Language": ebayLanguage(market)
    }});
    const body = await response.json();
    if (!response.ok) throw new Error("eBay " + market + " HTTP " + response.status + ": " + (body.errors?.[0]?.message || "erreur"));
    for (const x of body.itemSummaries || []) {
      const listing = {
        id: String(x.itemId || x.legacyItemId || x.itemWebUrl || ""),
        title: x.title || "",
        price: Number(x.price?.value),
        currency: x.price?.currency || "",
        url: x.itemWebUrl || "",
        image: x.image?.imageUrl || "",
        platform: "eBay",
        market
      };
      if (listing.id && isFunkoPopListing(listing.title) && matchesEbay(listing.title, q) && !isExcluded(listing) && !hasCustomExcluded(item, listing) && inPriceRange(item, listing)) results.push(listing);
    }
  }
  return results;
}
async function getJson(url, options = {}, env) {
  const request = new Request(url, { ...options, signal: AbortSignal.timeout(45000) });
  // Prefer the Cloudflare Service Binding to reach cotepop-leboncoin internally.
  // Keep public fetch as a fallback until the binding is configured.
  const response = env?.MARKET_WORKER
    ? await env.MARKET_WORKER.fetch(request)
    : await fetch(request);
  const raw = await response.text();
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch (_) {
    body = {};
  }
  if (!response.ok || body.error) {
    const reason = body.details || body.error || ("HTTP " + response.status);
    throw new Error(
      reason +
      " | URL: " + String(url) +
      " | HTTP: " + response.status +
      " | Réponse: " + raw.slice(0, 500)
    );
  }
  return body;
}
async function searchVinted(q, item, env) {
  const url = new URL((env.MARKET_WORKER_URL || "https://cotepop-leboncoin.geoffray72-belliot.workers.dev") + "/vinted-search");
  url.searchParams.set("q", q);
  url.searchParams.set("brand_ids", DEFAULT_BRANDS.join(","));
  const body = await getJson(url, { headers: { Accept: "application/json" } }, env);
  return (body.items || []).filter(x => matches(x.title,q) && !isExcluded(x) && !hasCustomExcluded(item,x) && inPriceRange(item,x))
    .map(x => ({ id:String(x.id || x.url), title:x.title, price:Number(x.price), currency:x.currency || "EUR", url:x.url, image:x.image || "", platform:"Vinted", market:"FR" }))
    .filter(x => x.id);
}
async function searchLeboncoin(q, item, env) {
  const url = new URL((env.MARKET_WORKER_URL || "https://cotepop-leboncoin.geoffray72-belliot.workers.dev") + "/search");
  url.searchParams.set("q", q);
  const body = await getJson(url, { headers: { Accept: "application/json" } }, env);
  return (body.ads || []).filter(x => matches(x.title,q) && !isExcluded(x) && !hasCustomExcluded(item,x) && inPriceRange(item,x))
    .map(x => ({ id:String(x.id || x.url), title:x.title, price:Number(x.price), currency:"EUR", url:x.url, image:"", platform:"Leboncoin", market:"FR" }))
    .filter(x => x.id);
}
async function searchWhatnot(q, item, env) {
  const url = new URL((env.MARKET_WORKER_URL || "https://cotepop-leboncoin.geoffray72-belliot.workers.dev") + "/whatnot-search");
  url.searchParams.set("q", q);
  if (item.minPrice > 0) url.searchParams.set("min_price", String(item.minPrice));
  if (item.maxPrice > 0) url.searchParams.set("max_price", String(item.maxPrice));
  const body = await getJson(url, { headers: { Accept: "application/json" } }, env);
  return (body.listings || []).filter(x => matches(x.title,q) && !isExcluded(x) && inPriceRange(item,x))
    .map(x => ({ id:String(x.id), title:x.title, price:Number(x.price), currency:x.currency || "USD", url:x.url, image:x.image || "", platform:"Whatnot", market:"GLOBAL" }))
    .filter(x => x.id);
}
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
function fromB64url(s) {
  const t = s.replace(/-/g,"+").replace(/_/g,"/");
  const raw = atob(t + "=".repeat((4-t.length%4)%4));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function hkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name:"HKDF", hash:"SHA-256", salt, info }, key, length*8));
}
async function sendWebPush(subscription, payload, env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) throw new Error("Clés VAPID non configurées.");
  const endpoint = new URL(subscription.endpoint);
  const auth = fromB64url(subscription.keys.auth);
  const userPublic = fromB64url(subscription.keys.p256dh);
  const serverKeys = await crypto.subtle.generateKey({ name:"ECDH", namedCurve:"P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const userKey = await crypto.subtle.importKey("raw", userPublic, { name:"ECDH", namedCurve:"P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name:"ECDH", public:userKey }, serverKeys.privateKey, 256));
  const ikm = await hkdf(shared, auth, new TextEncoder().encode("WebPush: info\0").length ? new Uint8Array([...new TextEncoder().encode("WebPush: info\0"), ...userPublic, ...serverPublic]) : new Uint8Array(), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = new TextEncoder().encode("Content-Encoding: aes128gcm\0");
  const nonceInfo = new TextEncoder().encode("Content-Encoding: nonce\0");
  const cek = await hkdf(ikm, salt, keyInfo, 16);
  const nonce = await hkdf(ikm, salt, nonceInfo, 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, { name:"AES-GCM" }, false, ["encrypt"]);
  const plaintext = new Uint8Array([...new TextEncoder().encode(JSON.stringify(payload)), 2]);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name:"AES-GCM", iv:nonce, tagLength:128 }, aesKey, plaintext));
  const recordSize = new Uint8Array([0,0,16,0]);
  const body = new Uint8Array([...salt, ...recordSize, serverPublic.length, ...serverPublic, ...encrypted]);

  const now = Math.floor(Date.now()/1000);
  const audience = endpoint.origin;
  const jwtHeader = b64url(new TextEncoder().encode(JSON.stringify({ typ:"JWT", alg:"ES256" })));
  const jwtPayload = b64url(new TextEncoder().encode(JSON.stringify({ aud:audience, exp:now+12*60*60, sub:env.VAPID_SUBJECT })));
  const unsigned = jwtHeader + "." + jwtPayload;
  const privateKey = await crypto.subtle.importKey("pkcs8", fromB64url(env.VAPID_PRIVATE_KEY), { name:"ECDSA", namedCurve:"P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name:"ECDSA", hash:"SHA-256" }, privateKey, new TextEncoder().encode(unsigned)));
  const authorization = "vapid t=" + unsigned + "." + b64url(signature) + ", k=" + env.VAPID_PUBLIC_KEY;
  const response = await fetch(endpoint.href, { method:"POST", headers:{
    "Authorization":authorization, "Content-Encoding":"aes128gcm", "Content-Type":"application/octet-stream", "TTL":"86400", "Urgency":"normal"
  }, body });
  if (response.status === 404 || response.status === 410) return "expired";
  if (!response.ok) throw new Error("Push HTTP " + response.status + ": " + (await response.text()).slice(0,200));
  return "sent";
}
async function loadActiveSearches(env) {
  const result = await env.DB.prepare(`
    SELECT s.user_id, s.search_id, s.payload_json
    FROM cotepop_active_searches s
    JOIN users u ON u.id=s.user_id
    WHERE u.active=1
    ORDER BY s.user_id, s.search_id
  `).all();
  return result.results || [];
}
async function deliverListing(env, subscribers, listing, searchKey, query) {
  const users = [...new Set(subscribers.map(x=>x.user_id))];
  const rows = await env.DB.prepare(
    "SELECT id, endpoint, subscription_json FROM cotepop_push_subscriptions WHERE user_id IN ("+users.map(()=>"?").join(",")+")"
  ).bind(...users).all();
  const payload = {
    title: "CotePop · " + listing.platform,
    body: listing.title + " · " + (Number.isFinite(listing.price) ? listing.price.toLocaleString("fr-FR",{maximumFractionDigits:2})+" "+listing.currency : "Prix indisponible") + " · " + query,
    url: safeUrl(listing.url) || APP_URL,
    listingId: listing.id,
    tag: "cp-" + (await hash(searchKey + "|" + listing.id)).slice(0,32)
  };
  for (const row of rows.results || []) {
    try {
      const sub = JSON.parse(row.subscription_json);
      const result = await sendWebPush(sub,payload,env);
      if (result === "expired") await env.DB.prepare("DELETE FROM cotepop_push_subscriptions WHERE id=?").bind(row.id).run();
    } catch (error) {
      console.error("Push send failed", error.message);
    }
  }
}
async function processGroup(env, group, stats) {
  const { key, provider, query, item, subscribers } = group;
  let listings = [];
  if (provider === "ebay") listings = await searchEbay(query,item,env);
  if (provider === "vinted") listings = await searchVinted(query,item,env);
  if (provider === "leboncoin") listings = await searchLeboncoin(query,item,env);
  if (provider === "whatnot") listings = await searchWhatnot(query,item,env);
  const state = await env.DB.prepare("SELECT initialized_at FROM cotepop_notification_search_state WHERE search_key=?").bind(key).first();
  const now = Math.floor(Date.now()/1000);
  let newCount = 0;
  for (const listing of listings) {
    const listingKey = await hash(key + "|" + listing.id);
    // One D1 write replaces the previous SELECT + INSERT pair.
    // D1 reports changes=1 only when this listing was newly inserted.
    const inserted = await env.DB.prepare("INSERT OR IGNORE INTO cotepop_notification_seen (listing_key,search_key,listing_id,created_at) VALUES (?,?,?,?)")
      .bind(listingKey,key,String(listing.id),now).run();
    if (!(inserted.meta?.changes > 0)) continue;
    if (state) {
      await deliverListing(env,subscribers,listing,key,query);
      newCount++;
    }
  }
  await env.DB.prepare(`
    INSERT INTO cotepop_notification_search_state(search_key,provider,query,initialized_at,last_checked_at,last_result_count)
    VALUES(?,?,?,?,?,?)
    ON CONFLICT(search_key) DO UPDATE SET last_checked_at=excluded.last_checked_at,last_result_count=excluded.last_result_count
  `).bind(key,provider,query,state?.initialized_at || now,now,listings.length).run();
  stats.groups++;
  stats.listings += listings.length;
  stats.new_notifications += newCount;
}
async function runScheduled(env) {
  const rows = await loadActiveSearches(env);
  const groups = new Map();
  for (const row of rows) {
    let item;
    try { item = JSON.parse(row.payload_json); } catch (_) { continue; }
    if (!item.enabled) continue;
    // Whatnot notifications are temporarily paused at the user's request. Keep the search function for later reactivation.
    for (const provider of ["vinted","ebay","leboncoin"]) {
      const query = queryFor(item, provider);
      if (!query) continue;
      const descriptor = { provider, query:normalize(query), minPrice:Number(item.minPrice)||0, maxPrice:Number(item.maxPrice)||0, brands:provider==="vinted"?DEFAULT_BRANDS:[], excluded:item.excluded||[] };
      const key = await hash(stableString(descriptor));
      if (!groups.has(key)) groups.set(key,{ key,provider,query,item,subscribers:[] });
      groups.get(key).subscribers.push({ user_id:row.user_id,search_id:row.search_id });
    }
  }
  const stats = { active_searches:rows.length, unique_groups:groups.size, groups:0, listings:0, new_notifications:0, errors:[] };
  for (const group of groups.values()) {
    try { await processGroup(env,group,stats); }
    catch (error) { stats.errors.push({ provider:group.provider, query:group.query, error:error.message }); }
  }
  return stats;
}
export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(env).then(result=>console.log("CotePop notifications cron",JSON.stringify(result))));
  },
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null,{status:204,headers:json({},204).headers});
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ status:"ok", cron:"0 */12 * * *", markets:EUROPEAN_AND_US_MARKETS });
    if (url.pathname === "/run" && request.method === "POST") {
      const secret = request.headers.get("Authorization") || "";
      if (!env.ADMIN_RUN_TOKEN || secret !== "Bearer " + env.ADMIN_RUN_TOKEN) return json({error:"Accès refusé."},401);
      const result = await runScheduled(env);
      return json(result);
    }
    return json({error:"Route inconnue."},404);
  }
};
