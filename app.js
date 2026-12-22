const STORAGE_KEY = "vinted-hunter-searches-v1";
const VERIFIED_BRANDS = [
  { name: "Funko", id: "295656" },
  { name: "Funko Pop", id: "15436642" }
];
// Vinted : sélectionner Funko OU Funko Pop doit inclure les deux marques.
const BRAND_GROUPS = {
  funko: ["295656", "15436642"]
};
const starter = [{
  id: crypto.randomUUID(), keywords: "Funko Pop", brands: [], minPrice: 0,
  maxPrice: 30, excluded: ["endommagé", "sans boîte"], enabled: true
}];
let searches = load();
const list = document.getElementById("searchList");
const editor = document.getElementById("editor");
const form = document.getElementById("searchForm");
// Les boutons de fermeture doivent fermer explicitement le dialogue.
// Le gestionnaire submit empêche le comportement natif du formulaire pour valider/enregistrer.
document.getElementById("closeEditorBtn").addEventListener("click", () => editor.close());
document.getElementById("cancelEditorBtn").addEventListener("click", () => editor.close());
// Fermer aussi en touchant l'arrière-plan du dialogue.
editor.addEventListener("click", event => {
  if (event.target === editor) editor.close();
});
let selectedBrands = [];

function normalizeBrand(brand) {
  if (typeof brand === "string") {
    const known = VERIFIED_BRANDS.find(b => b.name.toLocaleLowerCase("fr") === brand.trim().toLocaleLowerCase("fr"));
    return known ? {...known} : { name: brand.trim(), id: "" };
  }
  if (brand && typeof brand === "object" && brand.name) {
    return { name: String(brand.name).trim(), id: /^\d+$/.test(String(brand.id || "")) ? String(brand.id) : "" };
  }
  return null;
}
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(saved)) return starter;
    return saved.map(item => ({
      ...item,
      keywords: normalizeSearchTerms(item.keywords),
      brands: Array.isArray(item.brands) ? item.brands.map(normalizeBrand).filter(b => b && b.id !== "191646" && b.name.toLocaleLowerCase("fr") !== "pokémon" && b.name.toLocaleLowerCase("fr") !== "pokemon") : [],
      minPrice: Number(item.minPrice) || 0,
      excluded: Array.isArray(item.excluded) ? item.excluded : [],
      enabled: item.enabled !== false
    }));
  } catch { return starter; }
}
function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(searches)); render(); }
function normalizeSearchTerms(value) {
  // Normalisation de l'espacement uniquement : ne jamais modifier la saisie en cours.
  return String(value || "").replace(/[\s\u00A0]+/g, " ").trim();
}
function normalizeQueryTerms(value) {
  // Au lancement de la recherche seulement, « + » devient un séparateur de mots.
  return normalizeSearchTerms(String(value || "").replace(/\+/g, " "));
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function euro(value) { return Number(value || 0).toLocaleString("fr-FR", {maximumFractionDigits: 2}); }
function priceLabel(item) {
  const min = Number(item.minPrice) || 0, max = Number(item.maxPrice) || 0;
  if (min > 0 && max > 0) return `${euro(min)}–${euro(max)} €`;
  if (min > 0) return `≥ ${euro(min)} €`;
  return `≤ ${euro(max)} €`;
}
function marketplaceKeywords(item) {
  // Sur eBay et Leboncoin, les marques sont ajoutées aux mots-clés
  // car ces plateformes n'utilisent pas les identifiants de marque Vinted.
  // Les marques doivent apparaître avant les mots-clés sur eBay et Leboncoin.
  const terms = [...(item.brands || []).map(brand => brand.name || ""), item.keywords || ""]
    .map(normalizeQueryTerms).filter(Boolean);
  const unique = [];
  for (const term of terms) {
    if (!unique.some(existing => existing.toLocaleLowerCase("fr") === term.toLocaleLowerCase("fr"))) unique.push(term);
  }
  return unique.join(" ");
}
function ebayUrl(item) {
  const url = new URL("https://www.ebay.fr/sch/i.html");
  url.searchParams.set("_nkw", marketplaceKeywords(item));
  url.searchParams.set("_sop", "10"); // Nouveautés en premier
  const min = Number(item.minPrice), max = Number(item.maxPrice);
  if (Number.isFinite(min) && min > 0) url.searchParams.set("_udlo", String(min));
  if (Number.isFinite(max) && max > 0) url.searchParams.set("_udhi", String(max));
  return url.toString();
}
function leboncoinUrl(item) {
  // URL publique de recherche Leboncoin : mots-clés et fourchette de prix.
  const url = new URL("https://www.leboncoin.fr/recherche");
  const query = marketplaceKeywords(item);
  if (query) url.searchParams.set("text", query);
  const min = Number(item.minPrice), max = Number(item.maxPrice);
  if ((Number.isFinite(min) && min > 0) || (Number.isFinite(max) && max > 0)) {
    url.searchParams.set("price", `${min > 0 ? min : ""}-${max > 0 ? max : ""}`);
  }
  // Leboncoin n'interprète pas correctement les espaces encodés en « + » dans certains cas.
  // Remplacer les + générés par URLSearchParams par %20 dans l'URL finale.
  return url.toString().replace(/\+/g, "%20");
}

function vintedSearchTerms(value) {
  // Convertir les + uniquement au moment de construire la recherche Vinted.
  return normalizeQueryTerms(String(value || "").replace(/%2B/gi, " "));
}
function vintedQueryUrl(terms, minPrice = 0, maxPrice = 0, brandIds = []) {
  // Pour Vinted uniquement, remplacer les espaces entre mots par des tirets dans search_text.
  const searchText = encodeURIComponent(vintedSearchTerms(terms)).replace(/%20/g, "-");
  const params = [`search_text=${searchText}`, "order=relevance"];
  if (Number.isFinite(Number(minPrice)) && Number(minPrice) > 0) params.push(`price_from=${encodeURIComponent(String(Number(minPrice)))}`);
  if (Number.isFinite(Number(maxPrice)) && Number(maxPrice) > 0) params.push(`price_to=${encodeURIComponent(String(Number(maxPrice)))}`);
  for (const id of brandIds) params.push(`brand_ids%5B%5D=${encodeURIComponent(String(id))}`);
  return `https://www.vinted.fr/catalog?${params.join("&")}`;
}
function vintedUrl(item) {
  // Les deux marques Funko et Funko Pop sont toujours appliquées à Vinted,
  // sans afficher de cases à cocher dans le formulaire.
  const defaultBrandIds = VERIFIED_BRANDS.map(brand => brand.id);
  return vintedQueryUrl(item.keywords, Number(item.minPrice), Number(item.maxPrice), defaultBrandIds);
}
function render() {
  const active = searches.filter(item => item.enabled);
  document.getElementById("activeCount").textContent = active.length;
  const max = searches.length ? Math.max(...searches.map(item => Number(item.maxPrice) || 0)) : 0;
  document.getElementById("maxBudget").textContent = euro(max) + " €";
  if (!searches.length) {
    list.innerHTML = '<div class="empty">Aucune recherche enregistrée.<br>Appuie sur « Ajouter » pour créer ta première recherche.</div>';
    return;
  }
  list.innerHTML = searches.map(item => {
    const brands = item.brands || [];
    return `<article class="search-card">
      <div class="card-top"><div class="card-main"><p class="card-title">${escapeHtml(item.keywords)}</p><span class="status ${item.enabled ? '' : 'off'}">${item.enabled ? '● ACTIVE' : '● EN PAUSE'}</span></div><div class="price">${priceLabel(item)}</div></div>
      ${(item.excluded || []).length ? `<div class="chips">${item.excluded.map(word => `<span class="chip">− ${escapeHtml(word)}</span>`).join('')}</div>` : '<p class="muted no-exclusions">Aucun mot exclu</p>'}
      <div class="card-actions platform-actions">
        <a class="open-link vinted-link ${item.enabled ? '' : 'disabled-link'}" href="${vintedUrl(item)}" target="_blank" rel="noopener">Vinted ↗</a>
        <a class="open-link ebay-link ${item.enabled ? '' : 'disabled-link'}" href="${ebayUrl(item)}" target="_blank" rel="noopener">eBay ↗</a>
        <a class="open-link leboncoin-link ${item.enabled ? '' : 'disabled-link'}" href="${leboncoinUrl(item)}" target="_blank" rel="noopener">Leboncoin ↗</a>
        <button class="edit-btn" type="button" data-edit="${escapeHtml(item.id)}">Modifier</button>
      </div>

    </article>`;
  }).join("");
  list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => edit(button.dataset.edit)));
}
function renderBrandSelection() {
  document.querySelectorAll("#brandOptions input[type=checkbox]").forEach(box => {
    box.checked = selectedBrands.some(b => b.id === box.value);
  });
}

function edit(id) {
  const item = searches.find(search => search.id === id); if (!item) return;
  document.getElementById("formTitle").textContent = "Modifier la recherche";
  document.getElementById("searchId").value = item.id;
  document.getElementById("keywords").value = item.keywords;
  selectedBrands = (item.brands || []).map(normalizeBrand).filter(Boolean);
  renderBrandSelection();
  document.getElementById("minPrice").value = item.minPrice || 0;
  document.getElementById("maxPrice").value = item.maxPrice;
  document.getElementById("excluded").value = (item.excluded || []).join(", ");
  document.getElementById("enabled").checked = item.enabled;
  document.getElementById("deleteBtn").hidden = false;
  editor.showModal();
}
document.getElementById("addBtn").addEventListener("click", () => {
  form.reset(); selectedBrands = []; renderBrandSelection();
  document.getElementById("formTitle").textContent = "Nouvelle recherche";
  document.getElementById("searchId").value = "";
  document.getElementById("minPrice").value = "0";
  document.getElementById("maxPrice").value = "30";
  document.getElementById("enabled").checked = true;
  document.getElementById("deleteBtn").hidden = true;
  editor.showModal();
});
document.querySelectorAll("#brandOptions input[type=checkbox]").forEach(box => box.addEventListener("change", () => {
  const brand = { name: box.dataset.brandName, id: box.value };
  if (box.checked && !selectedBrands.some(b => b.id === brand.id)) selectedBrands.push(brand);
  if (!box.checked) selectedBrands = selectedBrands.filter(b => b.id !== brand.id);
  renderBrandSelection();
}));
// Ne jamais réécrire la valeur du champ pendant la frappe : cela supprimait
// l'espace final et empêchait l'utilisateur de séparer les mots au clavier.
const searchKeywordsInput = document.getElementById("keywords");
form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("searchId").value;
  const minPrice = Number(document.getElementById("minPrice").value) || 0;
  const maxPrice = Number(document.getElementById("maxPrice").value);
  if (maxPrice > 0 && minPrice > maxPrice) { alert("Le prix minimum ne peut pas dépasser le prix maximum."); return; }
  const item = {
    id: id || crypto.randomUUID(), keywords: normalizeSearchTerms(document.getElementById("keywords").value),
    brands: selectedBrands.filter(b => b.id !== "191646" && b.name.toLocaleLowerCase("fr") !== "pokémon" && b.name.toLocaleLowerCase("fr") !== "pokemon").map(b => ({name:b.name, id:b.id})), minPrice, maxPrice,
    excluded: document.getElementById("excluded").value.split(",").map(word => word.trim()).filter(Boolean),
    enabled: document.getElementById("enabled").checked
  };
  if (id) searches = searches.map(search => search.id === id ? item : search); else searches.unshift(item);
  save(); editor.close();
});
document.getElementById("deleteBtn").addEventListener("click", () => {
  const id = document.getElementById("searchId").value;
  if (id && confirm("Supprimer cette recherche ?")) { searches = searches.filter(search => search.id !== id); save(); editor.close(); }
});

// Navigation entre Recherches et Cotes
const searchesPanel = document.getElementById("searchesPanel");
const quotesPanel = document.getElementById("quotesPanel");
document.querySelectorAll(".tab-btn").forEach(button => button.addEventListener("click", () => {
  const quotes = button.dataset.tab === "quotes";
  searchesPanel.hidden = quotes; quotesPanel.hidden = !quotes;
  document.querySelectorAll(".tab-btn").forEach(tab => tab.classList.toggle("active", tab === button));
}));

// Recherche Cotes : liens directs et estimation automatique des prix eBay.
const quoteQuery = document.getElementById("quoteQuery");
// Dans l’onglet Cotes, Funko et Funko Pop sont toujours sélectionnés
// en arrière-plan : les cases ne sont pas affichées à l’utilisateur.
const QUOTE_BRAND_NAMES = ["Funko", "Funko Pop"];
const QUOTE_VINTED_BRAND_IDS = ["295656", "15436642"];
function quoteSearchText() {
  return vintedSearchTerms([...QUOTE_BRAND_NAMES, quoteQuery.value].filter(Boolean).join(' '));
}
function updateQuoteLinks() {
  const q = quoteSearchText();
  const query = normalizeQueryTerms(q);
  const vintedHref = vintedQueryUrl(quoteQuery.value, 0, 0, QUOTE_VINTED_BRAND_IDS);
  const e = new URL("https://www.ebay.fr/sch/i.html"); e.searchParams.set("_nkw", query); e.searchParams.set("_sop", "10");
  const l = new URL("https://www.leboncoin.fr/recherche"); l.searchParams.set("text", query);
  document.getElementById("quoteVinted").href = vintedHref;
  document.getElementById("quoteEbay").href = e.toString();
  document.getElementById("quoteLbc").href = l.toString().replace(/\+/g, "%20");
  ["quoteVinted","quoteEbay","quoteLbc"].forEach(id => { document.getElementById(id).style.opacity = q ? "1" : ".45"; });
}
// Mise à jour des liens sans modifier le texte saisi : les espaces restent
// libres pendant la frappe, y compris l'espace en fin de saisie.
quoteQuery.addEventListener("input", updateQuoteLinks);
updateQuoteLinks();

// Recherche eBay via le Worker Cloudflare : les identifiants restent côté serveur.
const EBAY_WORKER_URL = "https://cotepop-ebay.geoffray72-belliot.workers.dev";
const LEBONCOIN_WORKER_URL = "https://cotepop-leboncoin.geoffray72-belliot.workers.dev";
const quoteApiButton = document.getElementById("searchQuotesApi");
const ebayApiStatus = document.getElementById("ebayApiStatus");
const ebayApiResults = document.getElementById("ebayApiResults");
const ebayFranceResults = document.getElementById("ebayFranceResults");

function euroEbay(value) {
  return Number(value).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}


function formatEbayPrice(value, currency) {
  return Number(value).toLocaleString("fr-FR", {
    style: "currency", currency, maximumFractionDigits: 2
  });
}

function getEbayStats(payload, currency) {
  const items = (payload?.items || [])
    .filter(item => !/\blots?\b/i.test(String(item?.title || "")))
    .filter(item => item && item.price != null && (!item.currency || item.currency === currency));
  const allPrices = items.map(item => Number(String(item.price).replace(",", ".")))
    .filter(price => Number.isFinite(price) && price > 0).sort((a, b) => a - b);
  if (!allPrices.length) return { count: 0, rawCount: 0, excludedCount: 0, total: Number(payload?.total || 0), prices: [] };

  // Quartiles interpolés (méthode IQR) pour neutraliser les prix aberrants.
  const percentile = (values, p) => {
    const position = (values.length - 1) * p;
    const lower = Math.floor(position);
    const fraction = position - lower;
    return values[lower] + (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
  };
  let prices = allPrices;
  if (allPrices.length >= 8) {
    const q1 = percentile(allPrices, 0.25);
    const q3 = percentile(allPrices, 0.75);
    const iqr = q3 - q1;
    const lowerBound = q1 - 1.5 * iqr;
    const upperBound = q3 + 1.5 * iqr;
    const filtered = allPrices.filter(price => price >= lowerBound && price <= upperBound);
    // Sécurité : ne jamais produire une cote vide à cause du seul filtre statistique.
    if (filtered.length) prices = filtered;
  }
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  return {
    count: prices.length, rawCount: allPrices.length,
    excludedCount: allPrices.length - prices.length,
    total: Number(payload?.total || 0), prices,
    mean: prices.reduce((sum, price) => sum + price, 0) / prices.length, median
  };
}

function getLeboncoinStats(payload) {
  const lotTerms = ["lot", "lots", "bundle", "bundles", "bulk", "konvolut", "konvolute", "lote", "lotes", "lotto", "lotti", "partij", "partijen", "conjunto", "conjuntos", "pacote", "pacotes", "zestaw", "zestawy"];
  const lotRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${lotTerms.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
  const ads = Array.isArray(payload?.ads) ? payload.ads : [];
  const usableAds = ads.filter(ad => ad && !lotRegex.test(String(ad.title || "")) && Number.isFinite(Number(ad.price)) && Number(ad.price) > 0);
  const allPrices = usableAds.map(ad => Number(ad.price)).sort((a, b) => a - b);
  if (!allPrices.length) return { count: 0, rawCount: 0, excludedCount: ads.length, total: Number(payload?.total || 0), prices: [], ads: [] };
  const percentile = (values, p) => {
    const position = (values.length - 1) * p;
    const lower = Math.floor(position);
    const fraction = position - lower;
    return values[lower] + (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
  };
  let prices = allPrices;
  if (allPrices.length >= 8) {
    const q1 = percentile(allPrices, 0.25);
    const q3 = percentile(allPrices, 0.75);
    const iqr = q3 - q1;
    const filtered = allPrices.filter(price => price >= q1 - 1.5 * iqr && price <= q3 + 1.5 * iqr);
    if (filtered.length) prices = filtered;
  }
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  const retained = new Set(prices);
  const retainedAds = usableAds.filter(ad => retained.has(Number(ad.price)));
  return {
    count: prices.length,
    rawCount: allPrices.length,
    excludedCount: ads.length - prices.length,
    total: Number(payload?.total || ads.length),
    prices,
    ads: retainedAds,
    mean: prices.reduce((sum, price) => sum + price, 0) / prices.length,
    median
  };
}

function renderLeboncoinQuote(stats, ads = []) {
  if (!stats.count) return `
    <div class="ebay-quote-result">
      <div class="ebay-quote-main"><span class="muted">Cote Leboncoin</span><strong>—</strong>
      <span class="muted">Aucune annonce avec prix exploitable</span></div>
    </div>`;
  const links = (stats.ads || ads).filter(ad => ad.url).slice(0, 3).map(ad =>
    `<div class="quote-row"><a href="${escapeHtml(ad.url)}" target="_blank" rel="noopener">${escapeHtml(ad.title || "Annonce Leboncoin")}</a><strong>${formatEbayPrice(ad.price, "EUR")}</strong></div>`
  ).join("");
  return `
    <div class="ebay-quote-result">
      <div class="ebay-quote-main">
        <span class="muted">Cote Leboncoin</span>
        <strong>${formatEbayPrice(stats.mean, "EUR")}</strong>
        <span class="muted">${stats.count} annonce(s) retenue(s) sur ${stats.rawCount}</span>
      </div>
      <div class="ebay-quote-grid">
        <div class="quote-stat"><span class="muted">Prix médian</span><strong>${formatEbayPrice(stats.median, "EUR")}</strong></div>
        <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], "EUR")}</strong></div>
        <div class="quote-stat"><span class="muted">Prix maximum</span><strong>${formatEbayPrice(stats.prices[stats.prices.length - 1], "EUR")}</strong></div>
        <div class="quote-stat"><span class="muted">Annonces écartées</span><strong>${stats.excludedCount}</strong></div>
        <div class="quote-stat"><span class="muted">Résultats Leboncoin</span><strong>${stats.total.toLocaleString("fr-FR")}</strong></div>
      </div>
      ${links ? `<div class="leboncoin-sample-links"><p class="field-help">Quelques annonces trouvées :</p>${links}</div>` : ""}
      <p class="field-help">Annonces actuellement en ligne. Les lots sont exclus. À partir de 8 prix, les valeurs extrêmes sont filtrées par la méthode IQR. Les frais de livraison et l’état des objets ne sont pas déduits.</p>
    </div>`;
}

function renderEbayMarketCard(label, flag, payload, currency) {
  const stats = getEbayStats(payload, currency);
  if (!stats.count) return `
    <div class="ebay-quote-result">
      <div class="ebay-quote-flag-emoji" role="img" aria-label="${label}">${flag}</div>
      <div class="ebay-quote-main"><span class="muted">Cote ${label}</span><strong>—</strong>
      <span class="muted">Aucune annonce avec prix exploitable</span></div>
    </div>`;
  return `
    <div class="ebay-quote-result">
      <div class="ebay-quote-flag-emoji" role="img" aria-label="${label}">${flag}</div>
      <div class="ebay-quote-main">
        <span class="muted">Cote ${label}</span>
        <strong>${formatEbayPrice(stats.mean, currency)}</strong>
        <span class="muted">${stats.count} annonce(s) retenue(s) sur ${stats.rawCount}</span>
      </div>
      <div class="ebay-quote-grid">
        <div class="quote-stat"><span class="muted">Prix médian</span><strong>${formatEbayPrice(stats.median, currency)}</strong></div>
        <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], currency)}</strong></div>
        <div class="quote-stat"><span class="muted">Prix maximum</span><strong>${formatEbayPrice(stats.prices[stats.prices.length - 1], currency)}</strong></div>
        <div class="quote-stat"><span class="muted">Annonces écartées</span><strong>${stats.excludedCount}</strong></div>
        <div class="quote-stat"><span class="muted">Résultats eBay</span><strong>${stats.total.toLocaleString("fr-FR")}</strong></div>
      </div>
      <p class="field-help">Annonces actuellement en vente. Les lots sont exclus. À partir de 8 prix, les valeurs extrêmes sont filtrées par la méthode IQR (écart interquartile). En dessous de 8 prix, aucun filtrage statistique n’est appliqué. Les frais de livraison et l’état des objets ne sont pas déduits.</p>
    </div>`;
}


function getVintedStats(payload) {
  const lotTerms = ["lot", "lots", "bundle", "bundles", "bulk", "konvolut", "konvolute", "lote", "lotes", "lotto", "lotti", "partij", "partijen", "conjunto", "conjuntos", "pacote", "pacotes", "zestaw", "zestawy"];
  const lotRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${lotTerms.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const usable = items.filter(item => item && item.currency === "EUR" && !lotRegex.test(String(item.title || "")) && Number.isFinite(Number(item.price)) && Number(item.price) > 0);
  const allPrices = usable.map(item => Number(item.price)).sort((a,b) => a-b);
  if (!allPrices.length) return { count: 0, rawCount: usable.length, excludedCount: items.length, total: Number(payload?.total || 0), prices: [], items: [] };
  const percentile = (values, p) => {
    const pos = (values.length - 1) * p, lo = Math.floor(pos), fraction = pos - lo;
    return values[lo] + (values[Math.min(lo + 1, values.length - 1)] - values[lo]) * fraction;
  };
  let prices = allPrices;
  if (allPrices.length >= 8) {
    const q1 = percentile(allPrices, .25), q3 = percentile(allPrices, .75), iqr = q3 - q1;
    const filtered = allPrices.filter(price => price >= q1 - 1.5 * iqr && price <= q3 + 1.5 * iqr);
    if (filtered.length) prices = filtered;
  }
  const median = prices.length % 2 ? prices[Math.floor(prices.length / 2)] : (prices[prices.length/2-1] + prices[prices.length/2]) / 2;
  const retained = new Set(prices);
  return { count: prices.length, rawCount: allPrices.length, excludedCount: items.length - prices.length,
    total: Number(payload?.total || 0), prices, items: usable.filter(item => retained.has(Number(item.price))),
    mean: prices.reduce((sum, price) => sum + price, 0) / prices.length, median };
}

function renderVintedQuote(stats) {
  if (!stats.count) return `<div class="ebay-quote-result"><div class="ebay-quote-main"><span class="muted">Cote Vinted France</span><strong>—</strong><span class="muted">Aucune annonce avec prix vendeur exploitable en euros</span></div></div>`;
  const links = stats.items.filter(item => item.url).slice(0, 3).map(item =>
    `<div class="quote-row"><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title || "Annonce Vinted")}</a><strong>${formatEbayPrice(item.price, "EUR")}</strong></div>`
  ).join("");
  return `<div class="ebay-quote-result"><div class="ebay-quote-main"><span class="muted">Cote Vinted France</span><strong>${formatEbayPrice(stats.mean, "EUR")}</strong><span class="muted">${stats.count} annonce(s) retenue(s) sur ${stats.rawCount}</span></div>
    <div class="ebay-quote-grid"><div class="quote-stat"><span class="muted">Prix médian</span><strong>${formatEbayPrice(stats.median, "EUR")}</strong></div>
    <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], "EUR")}</strong></div>
    <div class="quote-stat"><span class="muted">Prix maximum</span><strong>${formatEbayPrice(stats.prices[stats.prices.length-1], "EUR")}</strong></div>
    <div class="quote-stat"><span class="muted">Annonces écartées</span><strong>${stats.excludedCount}</strong></div>
    <div class="quote-stat"><span class="muted">Résultats Vinted</span><strong>${stats.total.toLocaleString("fr-FR")}</strong></div></div>
    ${links ? `<div class="leboncoin-sample-links"><p class="field-help">Quelques annonces trouvées :</p>${links}</div>` : ""}
    <p class="field-help">Prix affichés par les vendeurs uniquement (hors frais acheteur et livraison). Les lots sont exclus. Filtre IQR appliqué à partir de 8 prix. Annonces actuellement en ligne.</p></div>`;
}

async function fetchVintedQuote(query) {
  const endpoint = new URL("/vinted-search", LEBONCOIN_WORKER_URL);
  endpoint.searchParams.set("q", query);
  const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
  const stats = getVintedStats(data);
  vintedApiResults.innerHTML = renderVintedQuote(stats);
  vintedApiStatus.textContent = `Vinted : ${stats.count} annonce(s) retenue(s), ${stats.excludedCount} écartée(s). Prix vendeur uniquement.`;
}

// Un seul bouton lance simultanément les recherches eBay, Leboncoin et Vinted.
async function fetchEbayQuotes(query) {
  const endpoint = new URL("/multi-search", EBAY_WORKER_URL);
  endpoint.searchParams.set("q", `${query} -lot -lots`);
  endpoint.searchParams.set("limit", "50");
  endpoint.searchParams.set("marketplaces", "EBAY_FR,EBAY_US,EBAY_DE,EBAY_IT,EBAY_ES,EBAY_NL,EBAY_BE");
  const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);

  const markets = data.markets || {};
  const europeanIds = ["EBAY_FR", "EBAY_DE", "EBAY_IT", "EBAY_ES", "EBAY_NL", "EBAY_BE"];
  const europeItems = [];
  let europeTotal = 0;
  const seenEuropeItems = new Set();
  europeanIds.forEach(id => {
    const market = markets[id] || {};
    europeTotal += Number(market.total || 0);
    (market.items || []).forEach(item => {
      const uniqueId = item.itemId || item.legacyItemId || `${item.title}|${item.price}|${item.itemWebUrl}`;
      if (!seenEuropeItems.has(uniqueId)) {
        seenEuropeItems.add(uniqueId);
        europeItems.push(item);
      }
    });
  });
  const europe = { items: europeItems, total: europeTotal };
  ebayFranceResults.innerHTML = renderEbayMarketCard("France", "🇫🇷", markets.EBAY_FR, "EUR");
  ebayApiResults.innerHTML = `<div class="ebay-quote-results-list">
    ${renderEbayMarketCard("États-Unis", "🇺🇸", markets.EBAY_US, "USD")}
    ${renderEbayMarketCard("Europe", "🇪🇺", europe, "EUR")}
  </div>`;
  const frCount = getEbayStats(markets.EBAY_FR, "EUR").count;
  const usCount = getEbayStats(markets.EBAY_US, "USD").count;
  const euCount = getEbayStats(europe, "EUR").count;
  ebayApiStatus.textContent = `eBay : ${frCount} annonce(s) en France, ${usCount} aux États-Unis et ${euCount} en Europe. La France est incluse dans la cote européenne.`;
}

async function fetchLeboncoinQuote(query) {
  const endpoint = new URL("/search", LEBONCOIN_WORKER_URL);
  endpoint.searchParams.set("q", query);
  const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
  const stats = getLeboncoinStats(data);
  leboncoinApiResults.innerHTML = renderLeboncoinQuote(stats, data.ads);
  leboncoinApiStatus.textContent = `Leboncoin : ${stats.count} annonce(s) retenue(s), ${stats.excludedCount} écartée(s). Filtre IQR appliqué à partir de 8 prix.`;
}

quoteApiButton.addEventListener("click", async () => {
  const query = quoteSearchText().trim();
  if (!query) {
    ebayApiStatus.textContent = "Saisis un mot-clé avant de calculer les cotes.";
    leboncoinApiStatus.textContent = "";
    vintedApiStatus.textContent = "";
    return;
  }
  quoteApiButton.disabled = true;
  quoteApiButton.textContent = "Calcul des cotes en cours…";
  ebayApiStatus.textContent = "Recherche eBay France, États-Unis et Europe…";
  leboncoinApiStatus.textContent = "Recherche Leboncoin…";
  vintedApiStatus.textContent = "Recherche Vinted France…";
  ebayFranceResults.innerHTML = "";
  ebayApiResults.innerHTML = "";
  leboncoinApiResults.innerHTML = "";
  vintedApiResults.innerHTML = "";

  // Les trois fournisseurs sont interrogés en parallèle : une panne de l'un
  // n'empêche pas d'afficher les résultats des autres.
  const [ebayResult, leboncoinResult, vintedResult] = await Promise.allSettled([
    fetchEbayQuotes(query),
    fetchLeboncoinQuote(query),
    fetchVintedQuote(query)
  ]);
  if (ebayResult.status === "rejected") {
    ebayApiStatus.textContent = `Le calcul eBay a échoué : ${ebayResult.reason?.message || ebayResult.reason}. Vérifie le Worker cotepop-ebay.`;
  }
  if (leboncoinResult.status === "rejected") {
    leboncoinApiStatus.textContent = `Le calcul Leboncoin a échoué : ${leboncoinResult.reason?.message || leboncoinResult.reason}. Vérifie le Worker cotepop-leboncoin et sa clé API.SH.`;
  }
  if (vintedResult.status === "rejected") {
    vintedApiStatus.textContent = `Le calcul Vinted a échoué : ${vintedResult.reason?.message || vintedResult.reason}. Mets à jour le Worker cotepop-leboncoin avec le nouveau code fourni.`;
  }
  quoteApiButton.disabled = false;
  quoteApiButton.textContent = "Calculer les cotes";
});

document.getElementById('clearQuoteSearch').addEventListener('click', () => {
  quoteQuery.value = '';
  updateQuoteLinks();
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(() => {});
render();
