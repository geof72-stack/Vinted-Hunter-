document.addEventListener("cotepop-auth-ready", () => {
const STORAGE_KEY = "vinted-hunter-searches-v1:" + (window.COTEPOP_USER_ID || "local");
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
    let rawSaved = localStorage.getItem(STORAGE_KEY);
    // Migration des anciennes recherches locales vers le compte administrateur.
    if (!rawSaved && String(window.COTEPOP_USER_ROLE || "").toLowerCase() === "admin") {
      // Récupération des anciennes recherches locales, sans dépendre de la casse du rôle.
      rawSaved = localStorage.getItem("vinted-hunter-searches-v1");
      if (rawSaved) localStorage.setItem(STORAGE_KEY, rawSaved);
    }
    const saved = JSON.parse(rawSaved);
    if (!Array.isArray(saved)) return starter;
    return saved.map(item => ({
      ...item,
      keywords: normalizeSearchTerms(item.keywords),
      brands: Array.isArray(item.brands) ? item.brands.map(normalizeBrand).filter(b => b && b.id !== "191646" && b.name.toLocaleLowerCase("fr") !== "pokémon" && b.name.toLocaleLowerCase("fr") !== "pokemon") : [],
      minPrice: Number(item.minPrice) || 0,
      noPrice: item.noPrice === true,
      excluded: Array.isArray(item.excluded) ? item.excluded : [],
      enabled: item.enabled !== false
    }));
  } catch { return starter; }
}
async function syncSearchCount() {
  const token = localStorage.getItem("cotepop_session_token");
  if (!token || !window.COTEPOP_USER_ID) return;
  try {
    await fetch("https://cotepop-auth.geoffray72-belliot.workers.dev/search-count", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify({ count: searches.length })
    });
  } catch (_) {
    // Le compteur d'administration ne doit jamais bloquer l'application.
  }
}
let activeSearchSyncQueue = Promise.resolve();
function syncActiveSearches() {
  activeSearchSyncQueue = activeSearchSyncQueue.then(async () => {
    const token = localStorage.getItem("cotepop_session_token");
    if (!token || !window.COTEPOP_USER_ID) return;
    const activeSearches = searches.filter(item => item.enabled);
    const response = await fetch("https://cotepop-auth.geoffray72-belliot.workers.dev/searches", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token
      },
      body: JSON.stringify({ searches: activeSearches })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Synchronisation des recherches impossible.");
  }).catch(error => {
    console.warn("CotePop active searches sync:", error);
  });
  return activeSearchSyncQueue;
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(searches));
  render();
  syncSearchCount();
  syncActiveSearches();
}
function normalizeSearchTerms(value) {
  // Normalisation de l'espacement uniquement : ne jamais modifier la saisie en cours.
  return String(value || "").replace(/[\s\u00A0]+/g, " ").trim();
}
function removeDefaultExcludedKeywords(value) {
  // Mots descriptifs à ne jamais envoyer dans les recherches marketplaces.
  const excluded = new Set(["signé", "signée", "signed", "signature", "damage", "damaged", "abîmée", "abimé"]);
  return String(value || "")
    .split(/\s+/)
    .filter(token => {
      const word = token.toLocaleLowerCase("fr").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      return !excluded.has(word);
    })
    .join(" ");
}

// Filtre les annonces retournées par les marketplaces, pas seulement les mots-clés envoyés.
function hasExcludedListingKeyword(...texts) {
  const excluded = new Set(["signe", "signee", "signed", "signature", "damage", "damaged", "abimee", "abime"]);
  const words = texts
    .filter(value => value != null)
    .map(value => String(value))
    .join(" ")
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[\p{L}\p{N}]+/gu) || [];
  return words.some(word => excluded.has(word));
}

function normalizeQueryTerms(value) {
  // Au lancement de la recherche seulement, « + » devient un séparateur de mots.
  return normalizeSearchTerms(removeDefaultExcludedKeywords(String(value || "").replace(/\+/g, " ")));
}

function removeParentheticalInfo(value) {
  return normalizeSearchTerms(removeDefaultExcludedKeywords(String(value || "").replace(/\([^)]*\)/g, " ").replace(/[\[\]{}]/g, " ")));
}

function buildThreeVintedQueries(value) {
  const clean = removeParentheticalInfo(value);
  const words = clean.split(/\s+/).filter(Boolean);
  const stickerPattern = /^(CCXP|NYCC|SDCC|ECCC|C2E2|ECC|MANILA|AFRICA|CONVENTION)(\d{2,4})?$/i;
  const sticker = words.filter(word => stickerPattern.test(word)).join(" ");
  const reference = words.find(word => /^#?\d{1,6}[A-Z]?$/i.test(word)) || "";
  const characterWords = words.filter(word => !stickerPattern.test(word) && word !== reference && !/^(funko|pop|funko-pop)$/i.test(word));
  const fullName = characterWords.join(" ");
  const identity = characterWords.length ? characterWords[characterWords.length - 1] : "";
  const variants = sticker ? [[identity, reference, sticker], [identity, sticker], [fullName, sticker]] : [[clean]];
  return variants.map(parts => vintedSearchTerms(parts.filter(Boolean).join(" "))).filter((query, index, all) => query && all.indexOf(query) === index);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function euro(value) { return Number(value || 0).toLocaleString("fr-FR", {maximumFractionDigits: 2}); }
function priceLabel(item) {
  const min = Number(item.minPrice) || 0, max = Number(item.maxPrice) || 0;
  if (item.noPrice) return "Sans prix";
  if (min > 0 && max > 0) return `${euro(min)}–${euro(max)} €`;
  if (min > 0) return `≥ ${euro(min)} €`;
  return `≤ ${euro(max)} €`;
}
function itemSearchTerms(item) {
  const stickerTerms = (Array.isArray(item.stickers) ? item.stickers : []).map(sticker => sticker.keyword || sticker.display_name || "").filter(Boolean);
  return normalizeSearchTerms([item.keywords || "", ...stickerTerms].join(" "));
}
function marketplaceKeywords(item) {
  // Sur eBay et Leboncoin, les marques sont ajoutées aux mots-clés
  // car ces plateformes n'utilisent pas les identifiants de marque Vinted.
  // Les marques doivent apparaître avant les mots-clés sur eBay et Leboncoin.
  const terms = [...(item.brands || []).map(brand => removeParentheticalInfo(brand.name || "")), removeParentheticalInfo(itemSearchTerms(item))]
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
  url.searchParams.set("_sop", "15"); // Prix + livraison : du moins cher au plus cher
  const min = Number(item.minPrice), max = Number(item.maxPrice);
  if (!item.noPrice && Number.isFinite(min) && min > 0) url.searchParams.set("_udlo", String(min));
  if (!item.noPrice && Number.isFinite(max) && max > 0) url.searchParams.set("_udhi", String(max));
  return url.toString();
}
function leboncoinUrl(item) {
  // URL publique de recherche Leboncoin : mots-clés et fourchette de prix.
  const url = new URL("https://www.leboncoin.fr/recherche");
  const query = marketplaceKeywords(item);
  if (query) url.searchParams.set("text", query);
  const min = Number(item.minPrice), max = Number(item.maxPrice);
  if (!item.noPrice && ((Number.isFinite(min) && min > 0) || (Number.isFinite(max) && max > 0))) {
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
  return vintedQueryUrl(removeParentheticalInfo(itemSearchTerms(item)), item.noPrice ? 0 : Number(item.minPrice), item.noPrice ? 0 : Number(item.maxPrice), defaultBrandIds);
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
        ${buildThreeVintedQueries(itemSearchTerms(item)).map((query, index) => `<a class="open-link vinted-link ${item.enabled ? "" : "disabled-link"}" href="${vintedQueryUrl(query, item.noPrice ? 0 : Number(item.minPrice), item.noPrice ? 0 : Number(item.maxPrice), VERIFIED_BRANDS.map(brand => brand.id))}" target="_blank" rel="noopener">Vinted ${index + 1} ↗</a>`).join("")}
        <a class="open-link ebay-link ${item.enabled ? '' : 'disabled-link'}" href="${ebayUrl(item)}" target="_blank" rel="noopener">eBay ↗</a>
        <a class="open-link leboncoin-link ${item.enabled ? '' : 'disabled-link'}" href="${leboncoinUrl(item)}" target="_blank" rel="noopener">Leboncoin ↗</a>
        <button class="open-link whatnot-link" type="button" data-whatnot="${escapeHtml(item.id)}" ${item.enabled ? "" : "disabled"}>Whatnot ↗</button>
        <button class="edit-btn" type="button" data-edit="${escapeHtml(item.id)}">Modifier</button>
      </div>
      <section class="whatnot-results" id="whatnot-${escapeHtml(item.id)}" hidden aria-live="polite"></section>
    </article>`;
  }).join("");
  list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => edit(button.dataset.edit)));
  list.querySelectorAll("[data-whatnot]").forEach(button => button.addEventListener("click", () => searchWhatnot(button.dataset.whatnot, button)));
}

const WHATNOT_API_URL = "https://cotepop-leboncoin.geoffray72-belliot.workers.dev";

// Filtre commun Whatnot pour les onglets Recherches et Cotes.
// Les devises sont séparées. En plus de l'IQR, on écarte les prix très
// inférieurs au marché (moins de 50 % de la médiane) pour éliminer les
// annonces manifestement sous-évaluées qui passent à travers l'IQR classique.
function filterWhatnotIqrListings(listings) {
  const source = (Array.isArray(listings) ? listings : []).filter(item => !hasExcludedListingKeyword(item?.title));
  const groups = new Map();
  const withoutPrice = [];

  source.forEach(item => {
    const price = Number(String(item?.price ?? "").replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) {
      withoutPrice.push(item);
      return;
    }
    const currency = String(item?.currency || "USD").toUpperCase();
    if (!groups.has(currency)) groups.set(currency, []);
    groups.get(currency).push({ item, price });
  });

  const retained = [...withoutPrice];
  const percentile = (values, p) => {
    const position = (values.length - 1) * p;
    const lower = Math.floor(position);
    const fraction = position - lower;
    return values[lower] + (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
  };

  for (const entries of groups.values()) {
    const sortedPrices = entries.map(entry => entry.price).sort((a, b) => a - b);
    if (sortedPrices.length < 4) {
      retained.push(...entries.map(entry => entry.item));
      continue;
    }

    const q1 = percentile(sortedPrices, 0.25);
    const q3 = percentile(sortedPrices, 0.75);
    const median = percentile(sortedPrices, 0.5);
    const iqr = q3 - q1;
    const lowerIqrBound = q1 - 1.5 * iqr;
    const upperIqrBound = q3 + 1.5 * iqr;
    const lowerMarketBound = median * 0.5;
    const lowerBound = Math.max(lowerIqrBound, lowerMarketBound);

    retained.push(...entries
      .filter(entry => entry.price >= lowerBound && entry.price <= upperIqrBound)
      .map(entry => entry.item));
  }
  return retained;
}
async function searchWhatnot(id, button) {
  const item = searches.find(entry => entry.id === id);
  const panel = document.getElementById("whatnot-" + id);
  if (!item || !panel) return;

  // Whatnot : uniquement les mots-clés saisis, sans marque ajoutée ni catégorie.
  const query = normalizeQueryTerms(removeParentheticalInfo(itemSearchTerms(item)));
  if (!query) return;

  panel.hidden = false;
  panel.innerHTML = '<p class="whatnot-message">Recherche des annonces Whatnot en achat immédiat…</p>';
  button.disabled = true;

  try {
    const params = new URLSearchParams({ q: query });
    const min = item.noPrice ? 0 : (Number(item.minPrice) || 0);
    const max = item.noPrice ? 0 : (Number(item.maxPrice) || 0);
    if (min > 0) params.set("min_price", String(min));
    if (max > 0) params.set("max_price", String(max));

    const response = await fetch(`${WHATNOT_API_URL}/whatnot-search?${params.toString()}`, {
      method: "GET",
      headers: { "Accept": "application/json" }
    });

    const data = await response.json();
    if (!response.ok || data.error) {
      throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
    }

    const rawListings = Array.isArray(data.listings) ? data.listings : [];
    const listings = filterWhatnotIqrListings(rawListings);
    const excludedCount = rawListings.length - listings.length;
    if (!listings.length) {
      panel.innerHTML = '<p class="whatnot-message">Aucune annonce en achat immédiat trouvée sur Whatnot après le filtre des prix aberrants.</p>';
      return;
    }

    const cards = listings.map(listing => {
      const title = escapeHtml(listing.title || "Annonce Whatnot");
      const currency = /^[A-Z]{3}$/.test(String(listing.currency || "")) ? listing.currency : "USD";
      const numericPrice = Number(listing.price);
      const price = Number.isFinite(numericPrice)
        ? numericPrice.toLocaleString("fr-FR", { style: "currency", currency, maximumFractionDigits: 2 })
        : "";
      const image = typeof listing.image === "string" && /^https:\/\//i.test(listing.image)
        ? listing.image
        : "";
      const href = typeof listing.url === "string" && /^https:\/\//i.test(listing.url)
        ? listing.url
        : "";

      return `<article class="whatnot-item">
        ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : ""}
        <div class="whatnot-item-info">
          <strong>${title}</strong>
          ${price ? `<span class="whatnot-price">${price}</span>` : ""}
          ${listing.seller ? `<span class="muted">Vendeur : ${escapeHtml(listing.seller)}</span>` : ""}
          ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">Voir sur Whatnot ↗</a>` : ""}
        </div>
      </article>`;
    }).join("");

    const count = listings.length;
    const excludedLabel = excludedCount ? ` · ${excludedCount} prix aberrant(s) écarté(s)` : "";
    panel.innerHTML = `<div class="whatnot-heading"><strong>Whatnot — ${count} annonces</strong><span>Achat immédiat${excludedLabel}</span></div><div class="whatnot-list">${cards}</div>`;
  } catch (error) {
    panel.innerHTML = `<p class="whatnot-message whatnot-error">Impossible de charger Whatnot : You have used all 1000 requests of your monthly limit.</p>`;
  } finally {
    button.disabled = false;
  }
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
  selectedSearchStickers = Array.isArray(item.stickers) ? item.stickers.map(sticker => ({ id: String(sticker.id || ""), keyword: String(sticker.keyword || ""), display_name: String(sticker.display_name || sticker.keyword || "") })) : [];
  renderSearchStickerSelected();
  selectedBrands = (item.brands || []).map(normalizeBrand).filter(Boolean);
  renderBrandSelection();
  document.getElementById("minPrice").value = item.minPrice ?? 0;
  document.getElementById("maxPrice").value = item.maxPrice ?? 30;
  document.getElementById("noPrice").checked = item.noPrice === true;
  document.getElementById("minPrice").disabled = item.noPrice === true;
  document.getElementById("maxPrice").disabled = item.noPrice === true;
  document.getElementById("excluded").value = (item.excluded || []).join(", ");
  document.getElementById("enabled").checked = item.enabled;
  document.getElementById("deleteBtn").hidden = false;
  editor.showModal();
  loadSearchStickerCatalog();
}
document.getElementById("addBtn").addEventListener("click", () => {
  form.reset(); selectedBrands = []; selectedSearchStickers = []; renderBrandSelection();
  renderSearchStickerSelected();
  document.getElementById("formTitle").textContent = "Nouvelle recherche";
  document.getElementById("searchId").value = "";
  document.getElementById("minPrice").value = "0";
  document.getElementById("maxPrice").value = "30";
  document.getElementById("noPrice").checked = true;
  document.getElementById("minPrice").disabled = true;
  document.getElementById("maxPrice").disabled = true;
  document.getElementById("enabled").checked = true;
  document.getElementById("deleteBtn").hidden = true;
  editor.showModal();
  loadSearchStickerCatalog();
});
document.querySelectorAll("#brandOptions input[type=checkbox]").forEach(box => box.addEventListener("change", () => {
  const brand = { name: box.dataset.brandName, id: box.value };
  if (box.checked && !selectedBrands.some(b => b.id === brand.id)) selectedBrands.push(brand);
  if (!box.checked) selectedBrands = selectedBrands.filter(b => b.id !== brand.id);
  renderBrandSelection();
}));
// Ne jamais réécrire la valeur du champ pendant la frappe : cela supprimait
// l'espace final et empêchait l'utilisateur de séparer les mots au clavier.
const noPriceInput = document.getElementById("noPrice");
noPriceInput.addEventListener("change", () => {
  document.getElementById("minPrice").disabled = noPriceInput.checked;
  document.getElementById("maxPrice").disabled = noPriceInput.checked;
});
const searchKeywordsInput = document.getElementById("keywords");
form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("searchId").value;
  const noPrice = document.getElementById("noPrice").checked;
  const minPrice = noPrice ? 0 : (Number(document.getElementById("minPrice").value) || 0);
  const maxPrice = noPrice ? 0 : Number(document.getElementById("maxPrice").value);
  if (!noPrice && maxPrice > 0 && minPrice > maxPrice) { alert("Le prix minimum ne peut pas dépasser le prix maximum."); return; }
  const item = {
    id: id || crypto.randomUUID(), keywords: normalizeSearchTerms(document.getElementById("keywords").value),
    brands: selectedBrands.filter(b => b.id !== "191646" && b.name.toLocaleLowerCase("fr") !== "pokémon" && b.name.toLocaleLowerCase("fr") !== "pokemon").map(b => ({name:b.name, id:b.id})),
    stickers: selectedSearchStickers.map(sticker => ({ id: sticker.id, keyword: sticker.keyword, display_name: sticker.display_name })), minPrice, maxPrice, noPrice,
    excluded: document.getElementById("excluded").value.split(",").map(word => word.trim()).filter(Boolean),
    enabled: document.getElementById("enabled").checked
  };
  const nextSearches = id
    ? searches.map(search => search.id === id ? item : search)
    : [item, ...searches];
  const activeCount = nextSearches.filter(search => search.enabled).length;
  if (activeCount > 3) {
    alert("Tu peux avoir 3 recherches actives maximum. Mets une recherche en pause avant d'en activer une autre.");
    return;
  }
  searches = nextSearches;
  save(); editor.close();
});
document.getElementById("deleteBtn").addEventListener("click", () => {
  const id = document.getElementById("searchId").value;
  if (id && confirm("Supprimer cette recherche ?")) { searches = searches.filter(search => search.id !== id); save(); editor.close(); }
});

// Bibliothèque centralisée de stickers : interface réservée aux administrateurs.
const stickersTab = document.getElementById("stickersTab");
const stickersPanel = document.getElementById("stickersPanel");
const historyPanel = document.getElementById("historyPanel");
const collectionPanel = document.getElementById("collectionPanel");
const stickerForm = document.getElementById("stickerForm");
const stickerList = document.getElementById("stickerList");
const stickerStatus = document.getElementById("stickerAdminStatus");
const stickerImageInput = document.getElementById("stickerImage");
let stickerImageUrls = [];

function stickerToken() {
  return localStorage.getItem("cotepop_session_token") || "";
}
function stickerHeaders(extra = {}) {
  return { ...extra, "Authorization": "Bearer " + stickerToken() };
}
function revokeStickerImages() {
  stickerImageUrls.forEach(url => URL.revokeObjectURL(url));
  stickerImageUrls = [];
}
function resetStickerForm() {
  stickerForm.reset();
  document.getElementById("stickerId").value = "";
  document.getElementById("saveStickerButton").textContent = "Ajouter le sticker";
  document.getElementById("cancelStickerEdit").hidden = true;
  document.getElementById("stickerImageHelp").textContent = "Choisis une image nette du sticker. Obligatoire lors d'un ajout.";
}
async function stickerRequest(path, options = {}) {
  const response = await fetch(VISION_WORKER_URL + path, {
    ...options,
    headers: stickerHeaders(options.headers || {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error || data.success === false) {
    throw new Error(data.details || data.error || "Erreur HTTP " + response.status);
  }
  return data;
}
async function loadStickerImage(sticker) {
  const response = await fetch(VISION_WORKER_URL + "/stickers/" + encodeURIComponent(sticker.id) + "/image", {
    headers: stickerHeaders()
  });
  if (!response.ok) throw new Error("Image indisponible");
  const url = URL.createObjectURL(await response.blob());
  stickerImageUrls.push(url);
  return url;
}

let searchStickerCatalog = [];
let selectedSearchStickers = [];
const searchStickerImageUrls = new Map();
let searchStickerCatalogLoaded = false;
let searchStickerLoadPromise = null;
function renderSearchStickerSelected() {
  const container = document.getElementById("searchStickerSelected");
  if (!container) return;
  container.innerHTML = "";
  if (!selectedSearchStickers.length) { container.innerHTML = '<span class="field-help">Aucun sticker sélectionné.</span>'; return; }
  selectedSearchStickers.forEach(sticker => {
    const chip = document.createElement("button");
    chip.type = "button"; chip.className = "search-sticker-chip";
    chip.textContent = sticker.display_name + " ×";
    chip.addEventListener("click", () => { selectedSearchStickers = selectedSearchStickers.filter(x => x.id !== sticker.id); renderSearchStickerSelected(); renderSearchStickerResults(); });
    container.appendChild(chip);
  });
}
async function loadSearchStickerCatalog() {
  if (searchStickerCatalogLoaded) return;
  if (searchStickerLoadPromise) return searchStickerLoadPromise;
  const status = document.getElementById("searchStickerStatus");
  status.textContent = "Chargement de la bibliothèque…";
  searchStickerLoadPromise = (async () => {
    try {
      const data = await stickerRequest("/stickers");
      searchStickerCatalog = Array.isArray(data.stickers) ? data.stickers : [];
      searchStickerCatalogLoaded = true;
      status.textContent = searchStickerCatalog.length ? searchStickerCatalog.length + " sticker(s) disponibles." : "Aucun sticker dans la bibliothèque.";
      // Ne bloque pas l'ouverture du sélecteur sur le chargement des images de la recherche.
      void renderSearchStickerResults();
    } catch (error) { status.textContent = "Impossible de charger les stickers : " + error.message; }
    finally { searchStickerLoadPromise = null; }
  })();
  return searchStickerLoadPromise;
}
async function getSearchStickerImage(sticker) {
  if (searchStickerImageUrls.has(sticker.id)) return searchStickerImageUrls.get(sticker.id);
  const response = await fetch(VISION_WORKER_URL + "/stickers/" + encodeURIComponent(sticker.id) + "/image", { headers: stickerHeaders() });
  if (!response.ok) throw new Error("Image indisponible");
  const objectUrl = URL.createObjectURL(await response.blob());
  searchStickerImageUrls.set(sticker.id, objectUrl);
  return objectUrl;
}

async function renderSharedStickerPicker(queryId, resultsId, selectedId, selected, setSelected, statusId) {
  const queryInput = document.getElementById(queryId);
  const results = document.getElementById(resultsId);
  const selectedBox = document.getElementById(selectedId);
  const status = document.getElementById(statusId);
  if (!queryInput || !results || !selectedBox || !status) return;
  if (!searchStickerCatalogLoaded) await loadSearchStickerCatalog();
  selectedBox.innerHTML = "";
  if (!selected.length) selectedBox.innerHTML = '<span class="field-help">Aucun sticker sélectionné.</span>';
  selected.forEach(sticker => {
    const chip = document.createElement("button");
    chip.type = "button"; chip.className = "search-sticker-chip";
    chip.textContent = (sticker.display_name || sticker.keyword) + " ×";
    chip.addEventListener("click", () => {
      const next = selected.filter(item => String(item.id) !== String(sticker.id));
      setSelected(next);
      renderSharedStickerPicker(queryId, resultsId, selectedId, next, setSelected, statusId);
      if (queryId === "quoteStickerQuery") updateQuoteLinks();
    });
    selectedBox.appendChild(chip);
  });
  const term = String(queryInput.value || "").trim().toLocaleLowerCase("fr");
  const matches = searchStickerCatalog.filter(sticker =>
    !selected.some(item => String(item.id) === String(sticker.id)) &&
    (!term || String(sticker.keyword || "").toLocaleLowerCase("fr").includes(term) ||
      String(sticker.display_name || "").toLocaleLowerCase("fr").includes(term)));
  results.innerHTML = "";
  if (!matches.length) { results.innerHTML = '<span class="field-help">Aucun sticker correspondant.</span>'; return; }
  for (const sticker of matches) {
    const button = document.createElement("button"); button.type = "button"; button.className = "search-sticker-option";
    const image = document.createElement("img"); image.alt = ""; image.loading = "lazy";
    const label = document.createElement("span"), name = document.createElement("strong"), keyword = document.createElement("small");
    name.textContent = sticker.display_name || sticker.keyword; keyword.textContent = sticker.keyword || "";
    label.append(name, keyword); button.append(image, label);
    // Affiche immédiatement le nom et la ligne ; l'image se charge en arrière-plan.
    getSearchStickerImage(sticker).then(src => { image.src = src; })
      .catch(() => image.classList.add("history-image-missing"));
    button.addEventListener("click", () => {
      if (selected.length >= 3) { status.textContent = "3 stickers maximum."; return; }
      const next = [...selected, { id:String(sticker.id), keyword:String(sticker.keyword || ""), display_name:String(sticker.display_name || sticker.keyword || "") }];
      setSelected(next);
      status.textContent = next.length + " sticker(s) sélectionné(s). Les annonces devront correspondre à tous.";
      renderSharedStickerPicker(queryId, resultsId, selectedId, next, setSelected, statusId);
      if (queryId === "quoteStickerQuery") updateQuoteLinks();
    });
    results.appendChild(button);
  }
  status.textContent = selected.length
    ? selected.length + " sticker(s) sélectionné(s). Correspondance obligatoire pour chacun."
    : "Tu peux sélectionner jusqu'à 3 stickers.";
}
function renderQuoteStickerPicker() {
  return renderSharedStickerPicker("quoteStickerQuery","quoteStickerResults","quoteStickerSelected",
    selectedQuoteStickers,value=>{selectedQuoteStickers=value;},"quoteStickerStatus");
}
function renderCollectionStickerPicker() {
  return renderSharedStickerPicker("collectionStickerQuery","collectionStickerResults","collectionStickerSelected",
    selectedCollectionEditStickers,value=>{selectedCollectionEditStickers=value;},"collectionStickerStatus");
}
document.getElementById("quoteStickerQuery")?.addEventListener("focus", renderQuoteStickerPicker);
document.getElementById("quoteStickerQuery")?.addEventListener("input", renderQuoteStickerPicker);
document.getElementById("collectionStickerQuery")?.addEventListener("input", renderCollectionStickerPicker);

function normalizeStickerEvidence(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLocaleLowerCase("fr").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
function stickerEvidenceAliases(sticker) {
  const keyword = String(sticker?.keyword || sticker || "").trim();
  const displayName = String(sticker?.display_name || "").trim();
  const normalized = normalizeStickerEvidence(keyword + " " + displayName);
  const aliases = [keyword, displayName];
  const known = [
    [/\bnycc\b|new york comic con/i,"NYCC","New York Comic Con"],
    [/\bsdcc\b|san diego comic con/i,"SDCC","San Diego Comic Con"],
    [/\beccc\b|emerald city comic con/i,"ECCC","Emerald City Comic Con"],
    [/\bc2e2\b|chicago comic/i,"C2E2","Chicago Comic Expo"],
    [/\bccxp\b/i,"CCXP","CCXP"],[/\bmanila\b/i,"MANILA","Manila Comic Con"],
    [/\bafrica\b/i,"AFRICA","Comic Con Africa"],[/\bchase\b/i,"CHASE","Chase"],
    [/\bgitd\b|glow in the dark/i,"GITD","Glow in the Dark"],
    [/\bmetallic\b/i,"METALLIC","Metallic"],[/\bflocked\b/i,"FLOCKED","Flocked"],
    [/\bdiamond\b/i,"DIAMOND","Diamond"]
  ];
  for (const [pattern,shortName,longName] of known) if(pattern.test(normalized)) aliases.push(shortName,longName);
  return [...new Set(aliases.map(normalizeStickerEvidence).filter(Boolean))];
}
function listingMatchesAllStickers(listing, stickers, fields=["title"]) {
  const required = Array.isArray(stickers) ? stickers : [];
  if (!required.length) return true;
  const text = fields.map(field => listing?.[field] || "").join(" ");
  const normalizedText = " " + normalizeStickerEvidence(text) + " ";
  return required.every(sticker => stickerEvidenceAliases(sticker).some(alias => normalizedText.includes(" " + alias + " ")));
}

async function renderSearchStickerResults() {
  const container = document.getElementById("searchStickerResults");
  if (!container) return;
  const query = String(document.getElementById("searchStickerQuery").value || "").trim().toLocaleLowerCase("fr");
  const matches = searchStickerCatalog.filter(sticker => !selectedSearchStickers.some(x => x.id === String(sticker.id)) &&
    (!query || String(sticker.keyword || "").toLocaleLowerCase("fr").includes(query) || String(sticker.display_name || "").toLocaleLowerCase("fr").includes(query)));
  container.innerHTML = "";
  if (!matches.length) { container.innerHTML = '<span class="field-help">Aucun sticker correspondant.</span>'; return; }
  for (const sticker of matches) {
    const card = document.createElement("button"); card.type = "button"; card.className = "search-sticker-option";
    const image = document.createElement("img"); image.alt = "Image " + (sticker.display_name || sticker.keyword); image.loading = "lazy";
    const label = document.createElement("span");
    label.innerHTML = "<strong>" + escapeHtml(sticker.display_name || sticker.keyword) + "</strong><small>" + escapeHtml(sticker.keyword || "") + "</small>";
    card.append(image, label);
    card.addEventListener("click", () => { selectedSearchStickers.push({id:String(sticker.id),keyword:String(sticker.keyword||""),display_name:String(sticker.display_name||sticker.keyword||"")}); renderSearchStickerSelected(); renderSearchStickerResults(); });
    container.appendChild(card);
    try { image.src = await getSearchStickerImage(sticker); } catch (_) { image.alt = "Image indisponible"; }
  }
}
document.getElementById("searchStickerQuery").addEventListener("input", renderSearchStickerResults);

async function renderStickerLibrary() {
  stickerStatus.textContent = "Chargement de la bibliothèque…";
  stickerList.innerHTML = "";
  revokeStickerImages();
  try {
    const data = await stickerRequest("/stickers");
    const stickers = Array.isArray(data.stickers) ? data.stickers : [];
    stickerStatus.textContent = stickers.length ? stickers.length + " sticker(s) enregistré(s)." : "La bibliothèque est vide. Ajoute ton premier sticker.";
    for (const sticker of stickers) {
      const card = document.createElement("article");
      card.className = "sticker-item";
      const image = document.createElement("img");
      image.alt = "Sticker " + (sticker.keyword || "");
      image.className = "sticker-thumb";
      image.src = "";
      const info = document.createElement("div");
      info.className = "sticker-item-info";
      const keyword = document.createElement("strong");
      keyword.textContent = sticker.keyword || "";
      const displayName = document.createElement("span");
      displayName.textContent = sticker.display_name || "";
      const actions = document.createElement("div");
      actions.className = "sticker-item-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "Modifier";
      edit.addEventListener("click", () => {
        document.getElementById("stickerId").value = sticker.id;
        document.getElementById("stickerKeyword").value = sticker.keyword || "";
        document.getElementById("stickerDisplayName").value = sticker.display_name || "";
        stickerImageInput.value = "";
        document.getElementById("saveStickerButton").textContent = "Enregistrer les modifications";
        document.getElementById("cancelStickerEdit").hidden = false;
        document.getElementById("stickerImageHelp").textContent = "Laisse vide pour conserver l'image actuelle, ou choisis une nouvelle image.";
        stickerForm.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "sticker-delete";
      remove.textContent = "Supprimer";
      remove.addEventListener("click", async () => {
        if (!confirm("Supprimer le sticker " + (sticker.keyword || "") + " ?")) return;
        remove.disabled = true;
        try {
          await stickerRequest("/stickers/" + encodeURIComponent(sticker.id), { method: "DELETE" });
          stickerStatus.textContent = "Sticker supprimé.";
          await renderStickerLibrary();
        } catch (error) {
          stickerStatus.textContent = "Suppression impossible : " + error.message;
          remove.disabled = false;
        }
      });
      actions.append(edit, remove);
      info.append(keyword, displayName, actions);
      card.append(image, info);
      stickerList.append(card);
      try { image.src = await loadStickerImage(sticker); }
      catch (_) { image.alt = "Image non disponible"; }
    }
  } catch (error) {
    stickerStatus.textContent = "Impossible de charger la bibliothèque : " + error.message;
  }
}
if (String(window.COTEPOP_USER_ROLE || "").toLowerCase() === "admin") {
  stickersTab.hidden = false;
}
document.getElementById("reloadStickers").addEventListener("click", renderStickerLibrary);
document.getElementById("cancelStickerEdit").addEventListener("click", resetStickerForm);
stickerForm.addEventListener("submit", async event => {
  event.preventDefault();
  const id = document.getElementById("stickerId").value;
  const keyword = document.getElementById("stickerKeyword").value.trim().toUpperCase();
  const displayName = document.getElementById("stickerDisplayName").value.trim();
  const image = stickerImageInput.files && stickerImageInput.files[0];
  if (!id && !image) {
    stickerStatus.textContent = "Sélectionne une image pour ajouter un sticker.";
    return;
  }
  if (image && image.size > 3 * 1024 * 1024) {
    stickerStatus.textContent = "L'image dépasse 3 Mo. Choisis un fichier plus léger.";
    return;
  }
  const button = document.getElementById("saveStickerButton");
  button.disabled = true;
  button.textContent = "Enregistrement…";
  stickerStatus.textContent = "Enregistrement du sticker…";
  try {
    const body = new FormData();
    body.append("keyword", keyword);
    body.append("display_name", displayName);
    if (image) body.append("image", image, image.name);
    await stickerRequest(id ? "/stickers/" + encodeURIComponent(id) : "/stickers", {
      method: id ? "PUT" : "POST",
      body
    });
    resetStickerForm();
    stickerStatus.textContent = "Sticker enregistré.";
    await renderStickerLibrary();
  } catch (error) {
    stickerStatus.textContent = "Enregistrement impossible : " + error.message;
  } finally {
    button.disabled = false;
    if (document.getElementById("stickerId").value) button.textContent = "Enregistrer les modifications";
    else button.textContent = "Ajouter le sticker";
  }
});

// Navigation entre Recherches et Cotes
const searchesPanel = document.getElementById("searchesPanel");
const quotesPanel = document.getElementById("quotesPanel");
const sharingPanel = document.getElementById("sharingPanel");
const brandHeader = document.querySelector(".top");
document.querySelectorAll(".tab-btn").forEach(button => button.addEventListener("click", () => {
  const tab = button.dataset.tab;
  if (brandHeader) brandHeader.hidden = tab !== "searches";
  if (tab === "stickers" && String(window.COTEPOP_USER_ROLE || "").toLowerCase() !== "admin") return;
  searchesPanel.hidden = tab !== "searches";
  quotesPanel.hidden = tab !== "quotes";
  stickersPanel.hidden = tab !== "stickers";
  historyPanel.hidden = tab !== "history";
  collectionPanel.hidden = tab !== "collection";
  sharingPanel.hidden = tab !== "sharing";
  document.querySelectorAll(".tab-btn").forEach(item => item.classList.toggle("active", item === button));
  if (tab === "stickers") renderStickerLibrary();
  if (tab === "history") loadHistory();
  if (tab === "collection") loadCollection();
  if (tab === "sharing") loadCollectionShares();
}));

// Partage de collection CotePop v2.3 : consultation uniquement.
const sharingStatus = document.getElementById("sharingStatus");
const outgoingShares = document.getElementById("outgoingShares");
const incomingShares = document.getElementById("incomingShares");
const sharedCollectionView = document.getElementById("sharedCollectionView");
const sharedCollectionItems = document.getElementById("sharedCollectionItems");
const collectionShareForm = document.getElementById("collectionShareForm");
const collectionShareSubmit = document.getElementById("collectionShareSubmit");

const collectionShareUsername = document.getElementById("collectionShareUsername");
const collectionShareUserSuggestions = document.getElementById("collectionShareUserSuggestions");
let shareableUsernamesLoaded = false;
let shareableUsernames = [];
function renderShareableUserSuggestions() {
  const query = collectionShareUsername.value.trim().toLocaleLowerCase();
  collectionShareUserSuggestions.innerHTML = "";
  if (!query) {
    collectionShareUserSuggestions.hidden = true;
    return;
  }
  const matches = shareableUsernames.filter(username => username.toLocaleLowerCase().includes(query));
  collectionShareUserSuggestions.hidden = false;
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "share-user-empty";
    empty.textContent = "Aucun compte correspondant.";
    collectionShareUserSuggestions.append(empty);
    return;
  }
  matches.forEach(username => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "share-user-option";
    option.textContent = username;
    option.addEventListener("click", () => {
      collectionShareUsername.value = username;
      collectionShareUserSuggestions.hidden = true;
      collectionShareUsername.focus();
    });
    collectionShareUserSuggestions.append(option);
  });
}
collectionShareUsername.addEventListener("input", renderShareableUserSuggestions);

// Sur iPhone, attendre l'ouverture du clavier avant de remonter le formulaire
// afin que le champ et le bouton de partage restent accessibles.
collectionShareUsername.addEventListener("focus", () => {
  window.setTimeout(() => {
    collectionShareForm.scrollIntoView({ behavior: "smooth", block: "center" });
  }, 350);
});
async function loadShareableUsernames() {
  try {
    const data = await collectionRequest("/shares/users");
    shareableUsernames = Array.isArray(data.users) ? data.users : [];
    shareableUsernamesLoaded = true;
    collectionShareUsername.placeholder = shareableUsernames.length
      ? shareableUsernames.length + " compte(s) CotePop disponible(s)"
      : "Aucun autre compte actif";
  } catch (error) {
    collectionShareUsername.placeholder = "Saisis l'identifiant exact";
    sharingStatus.textContent = "Liste des utilisateurs indisponible : " + error.message;
  }
}
async function loadCollectionShares() {
  if (!shareableUsernamesLoaded) await loadShareableUsernames();
  sharingStatus.textContent = "Chargement des partages…";
  outgoingShares.innerHTML = "";
  incomingShares.innerHTML = "";
  try {
    const data = await collectionRequest("/shares");
    const outgoing = Array.isArray(data.outgoing) ? data.outgoing : [];
    const incoming = Array.isArray(data.incoming) ? data.incoming : [];
    sharingStatus.textContent = "";
    if (!outgoing.length) outgoingShares.innerHTML = '<p class="field-help">Tu ne partages encore aucune collection.</p>';
    for (const share of outgoing) {
      const row = document.createElement("article");
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = share.username;
      const meta = document.createElement("small");
      meta.textContent = "Accès en consultation uniquement";
      info.append(name, meta);
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "history-delete";
      revoke.textContent = "Révoquer";
      revoke.addEventListener("click", async () => {
        if (!confirm("Révoquer l'accès de " + share.username + " à ta collection ?")) return;
        revoke.disabled = true;
        try {
          await collectionRequest("/shares/" + encodeURIComponent(share.id), { method: "DELETE" });
          await loadCollectionShares();
        } catch (error) {
          sharingStatus.textContent = "Révocation impossible : " + error.message;
          revoke.disabled = false;
        }
      });
      row.append(info, revoke);
      outgoingShares.append(row);
    }
    if (!incoming.length) incomingShares.innerHTML = "<p class='field-help'>Aucune collection ne t'a encore été partagée.</p>";
    for (const share of incoming) {
      const row = document.createElement("article");
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = share.username;
      const meta = document.createElement("small");
      meta.textContent = "Collection partagée avec toi · Lecture seule";
      info.append(name, meta);
      const open = document.createElement("button");
      open.type = "button";
      open.className = "primary";
      open.textContent = "Consulter";
      open.addEventListener("click", () => loadSharedCollection(share.id, share.username));
      row.append(info, open);
      incomingShares.append(row);
    }
  } catch (error) {
    sharingStatus.textContent = "Chargement des partages impossible : " + error.message;
  }
}
collectionShareForm.addEventListener("submit", async event => {
  event.preventDefault();
  const username = document.getElementById("collectionShareUsername").value.trim();
  if (!username) return;
  collectionShareSubmit.disabled = true;
  sharingStatus.textContent = "Création du partage…";
  try {
    const result = await collectionRequest("/shares", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username })
    });
    sharingStatus.textContent = result.already_shared
      ? "Ta collection est déjà partagée avec " + (result.share?.username || username) + "."
      : "Collection partagée avec " + (result.share?.username || username) + " en consultation uniquement.";
    collectionShareForm.reset();
    await loadCollectionShares();
  } catch (error) {
    sharingStatus.textContent = "Partage impossible : " + error.message;
  } finally {
    collectionShareSubmit.disabled = false;
  }
});
async function loadSharedCollection(shareId, ownerUsername) {
  sharedCollectionView.hidden = false;
  sharedCollectionItems.innerHTML = '<p class="field-help">Chargement de la collection…</p>';
  document.getElementById("sharedCollectionTitle").textContent = "Collection de " + ownerUsername;
  try {
    const data = await collectionRequest("/shares/" + encodeURIComponent(shareId) + "/collection");
    const items = Array.isArray(data.items) ? data.items : [];
    sharedCollectionItems.innerHTML = "";
    if (!items.length) {
      sharedCollectionItems.innerHTML = '<div class="empty">Cette collection est actuellement vide.</div>';
      return;
    }
    const groups = new Map();
    items.forEach(item => {
      const license = String(item.license || "Licence à identifier").trim() || "Licence à identifier";
      if (!groups.has(license)) groups.set(license, []);
      groups.get(license).push(item);
    });
    for (const [license, groupItems] of groups) {
      const section = document.createElement("section");
      section.className = "collection-category shared-collection-category";
      const heading = document.createElement("h3");
      heading.className = "collection-category-heading";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "collection-license-toggle";
      toggle.setAttribute("aria-expanded", "false");
      const chevron = document.createElement("span");
      chevron.className = "collection-license-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "▸";
      const label = document.createElement("span");
      label.textContent = license + " · " + groupItems.length;
      toggle.append(chevron, label);
      const cards = document.createElement("div");
      cards.className = "collection-cards";
      cards.hidden = true;
      toggle.addEventListener("click", () => {
        const expanded = toggle.getAttribute("aria-expanded") === "true";
        toggle.setAttribute("aria-expanded", String(!expanded));
        cards.hidden = expanded;
      });
      heading.append(toggle);
      for (const item of groupItems) {
        const card = document.createElement("article");
        card.className = "shared-collection-item";
        const image = document.createElement("img");
        image.alt = "Photo de " + (item.item_name || "Pop");
        image.loading = "lazy";
        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.item_name || "Pop sans nom";
        const stickers = Array.isArray(item.stickers) ? item.stickers.map(s => s.display_name || s.keyword).filter(Boolean).join(" + ") : "";
        const details = document.createElement("p");
        details.textContent = ["N° " + (item.reference || "non renseigné"), stickers].filter(Boolean).join(" · ");
        info.append(title, details);
        card.append(image, info);
        cards.append(card);
        try {
          const response = await fetch(VISION_WORKER_URL + "/shares/" + encodeURIComponent(shareId) + "/items/" + encodeURIComponent(item.id) + "/image", { headers: stickerHeaders() });
          if (!response.ok) throw new Error("Photo indisponible");
          const objectUrl = URL.createObjectURL(await response.blob());
          collectionImageUrls.push(objectUrl);
          image.src = objectUrl;
        } catch (_) {
          image.classList.add("history-image-missing");
        }
      }
      section.append(heading, cards);
      sharedCollectionItems.append(section);
    }
  } catch (error) {
    sharedCollectionItems.textContent = "Impossible d'ouvrir cette collection : " + error.message;
  }
}
document.getElementById("openCollectionShare").addEventListener("click", () => {
  document.querySelector('.tab-btn[data-tab="sharing"]').click();
  document.getElementById("collectionShareUsername").focus();
});
document.getElementById("closeSharedCollection").addEventListener("click", () => {
  sharedCollectionView.hidden = true;
  sharedCollectionItems.innerHTML = "";
});

const quoteQuery = document.getElementById("quoteQuery");
let selectedQuoteStickers = [];
let selectedCollectionEditStickers = [];
// Dans l’onglet Cotes, Funko et Funko Pop sont toujours sélectionnés
// en arrière-plan : les cases ne sont pas affichées à l’utilisateur.
const QUOTE_BRAND_NAMES = ["Funko", "Funko Pop"];
const QUOTE_VINTED_BRAND_IDS = ["295656", "15436642"];
let photoGenericSearch = false;

// Nettoyage automatique des mots-clés fournis par l'IA photo.
// On retire les catégories/génériques de la figurine, mais on conserve
// le personnage, la licence et le numéro de référence.
function cleanPhotoSearchQuery(value) {
  const original = String(value || "").replace(/[\u00A0\s]+/g, " ").trim();
  let cleaned = original
    // Normaliser les conventions en abréviations courtes dans le champ visible.
    .replace(/\bNew\s+York\s+Comic\s+Con\b/gi, "NYCC")
    .replace(/\bNYCC\b/gi, "NYCC")
    .replace(/\bSan\s+Diego\s+Comic\s*[-–]?\s*Con\b/gi, "SDCC")
    .replace(/\bSDCC\b/gi, "SDCC")
    .replace(/\bEmerald\s+City\s+Comic\s+Con\b/gi, "ECCC")
    .replace(/\bECCC\b/gi, "ECCC")
    .replace(/\bChicago\s+Comic\s+(?:Expo|Exposition)\b/gi, "C2E2")
    .replace(/\bC2E2\b/gi, "C2E2")
    .replace(/\b(?:Exclusivo|Edici[oó]n)\s+CCXP\b/gi, "CCXP")
    .replace(/\bCCXP\b/gi, "CCXP")
    .replace(/\bSuper\s+Manila\s+Comic\s+Con\b/gi, "MANILA")
    .replace(/\bMANILA\b/gi, "MANILA")
    .replace(/\bComic\s+Con\s+Africa\s+Special\b/gi, "AFRICA")
    .replace(/\bAFRICA\b/gi, "AFRICA")
    .replace(/\bfunko\s*pop\b/gi, " ")
    .replace(/\bfunko\b/gi, " ")
    .replace(/\banimation\b/gi, " ")
    // Retirer également Limited Edition des mots-clés de recherche.
    .replace(/\blimited\s+edition\b/gi, " ")
    .replace(/\blimited\b/gi, " ")
    .replace(/\bedition\b/gi, " ")
    // Retirer également « Glows in the Dark » des mots-clés.
    .replace(/\bglows?\s+in\s+the\s+dark\b/gi, " ")
    .replace(/[·•|—–,:;]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, "")
    .trim();
  return cleaned || original;
}

function quoteSearchText() {
  // eBay et Leboncoin : rechercher uniquement « Pop » + les mots-clés.
  // Ne pas ajouter Funko ni Funko Pop en entier.
  return vintedSearchTerms(["Pop", removeParentheticalInfo(quoteQuery.value), ...selectedQuoteStickers.map(item=>item.keyword)].filter(Boolean).join(" "));
}
function quoteVintedSearchText() {
  // Vinted : les marques sont filtrées directement par leurs identifiants.
  // Le texte de recherche ne contient donc que les mots-clés de la figurine.
  return vintedSearchTerms([removeParentheticalInfo(quoteQuery.value), ...selectedQuoteStickers.map(item=>item.keyword)].filter(Boolean).join(" "));
}
function updateQuoteLinks() {
  const q = quoteSearchText();
  const query = normalizeQueryTerms(q);
  const vintedQuery = quoteVintedSearchText();
  const vintedHref = vintedQueryUrl(vintedQuery, 0, 0, QUOTE_VINTED_BRAND_IDS);
  const e = new URL("https://www.ebay.fr/sch/i.html"); e.searchParams.set("_nkw", query); e.searchParams.set("_sop", "15");
  const l = new URL("https://www.leboncoin.fr/recherche"); l.searchParams.set("text", query);
  document.getElementById("quoteVinted").href = vintedHref;
  document.getElementById("quoteEbay").href = e.toString();
  document.getElementById("quoteLbc").href = l.toString().replace(/\+/g, "%20");
  const whatnot = new URL("https://www.whatnot.com/search");
  whatnot.searchParams.set("query", vintedQuery || query);
  document.getElementById("quoteWhatnot").href = whatnot.toString();
  ["quoteVinted","quoteEbay","quoteLbc","quoteWhatnot"].forEach(id => { document.getElementById(id).style.opacity = (q || vintedQuery) ? "1" : ".45"; });
}
// Mise à jour des liens sans modifier le texte saisi : les espaces restent
// libres pendant la frappe, y compris l'espace en fin de saisie.
quoteQuery.addEventListener("input", updateQuoteLinks);
updateQuoteLinks();


// Estimation par photo avec IA visuelle OpenAI via un Worker Cloudflare sécurisé.
const VISION_WORKER_URL = "https://cotepop-vision.geoffray72-belliot.workers.dev";
const photoInput = document.getElementById("photoInput");
const cameraInput = document.getElementById("cameraInput");
const photoPreview = document.getElementById("photoPreview");
const photoAnalyzeButton = document.getElementById("photoAnalyzeButton");
const photoStatus = document.getElementById("photoStatus");
let selectedPhoto = null;

document.getElementById("choosePhotoButton").addEventListener("click", () => photoInput.click());
document.getElementById("takePhotoButton").addEventListener("click", () => cameraInput.click());

function readAndResizePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) return reject(new Error("Choisis une image valide."));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Impossible de lire cette photo."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Le format de cette photo n'est pas reconnu."));
      image.onload = () => {
        const maxSide = 1400;
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("Préparation de la photo impossible."));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function setSelectedPhoto(file) {
  selectedPhoto = file || null;
  photoPreview.hidden = !selectedPhoto;
  photoAnalyzeButton.disabled = !selectedPhoto;
  photoStatus.textContent = selectedPhoto ? "Photo prête. Tu peux lancer l'identification." : "";
  if (selectedPhoto) {
    const previewUrl = URL.createObjectURL(selectedPhoto);
    photoPreview.onload = () => URL.revokeObjectURL(previewUrl);
    photoPreview.src = previewUrl;
  } else {
    photoPreview.removeAttribute("src");
  }
}
photoInput.addEventListener("change", () => setSelectedPhoto(photoInput.files?.[0]));
cameraInput.addEventListener("change", () => setSelectedPhoto(cameraInput.files?.[0]));

photoAnalyzeButton.addEventListener("click", async () => {
  if (!selectedPhoto) return;
  photoAnalyzeButton.disabled = true;
  photoAnalyzeButton.textContent = "Identification en cours…";
  photoStatus.textContent = "L'IA examine la photo et prépare des mots-clés de recherche…";
  try {
    const imageData = await readAndResizePhoto(selectedPhoto);
    const response = await fetch(`${VISION_WORKER_URL}/identify`, {
      method: "POST",
      headers: { "Accept": "application/json", "Authorization": "Bearer " + stickerToken() },
      body: (() => { const form = new FormData(); form.append("image", imageData); form.append("original_image", selectedPhoto, selectedPhoto.name || "identification-photo"); return form; })()
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
    if (!data.search_query) throw new Error("L'IA n'a pas trouvé de mots-clés fiables. Essaie une photo plus nette.");
    photoGenericSearch = true;
    const generatedKeywords = [
      data.item_name,
      data.reference,
      data.sticker
    ].map(value => String(value || "").trim()).filter(Boolean).join(" ");
    quoteQuery.value = cleanPhotoSearchQuery(generatedKeywords || data.search_query);
    updateQuoteLinks();
    const confidence = Number.isFinite(Number(data.confidence)) ? Math.round(Number(data.confidence) * 100) : null;
    const details = [data.brand, data.model, data.reference].filter(Boolean).join(" · ");
    photoStatus.textContent = `Mots-clés générés : ${quoteQuery.value}. Vérifie-les puis appuie sur « Calculer les cotes ».`;
    quoteQuery.focus();
  } catch (error) {
    photoStatus.textContent = `Identification impossible : ${error.message}. Vérifie que le Worker cotepop-vision est déployé et que sa clé OPENAI_API_KEY est configurée.`;
  } finally {
    photoAnalyzeButton.disabled = !selectedPhoto;
    photoAnalyzeButton.textContent = "Identifier l'objet";
  }
});



// Historique privé des identifications : données et photos synchronisées via le Worker.
const historySearchInput = document.getElementById("historySearchInput");
const historyList = document.getElementById("historyList");
const historyStatus = document.getElementById("historyStatus");
const clearHistoryButton = document.getElementById("clearHistoryButton");
let historySearchTimer = null;
let historyImageUrls = [];

function revokeHistoryImages() {
  historyImageUrls.forEach(url => URL.revokeObjectURL(url));
  historyImageUrls = [];
}
async function historyRequest(path, options = {}) {
  const response = await fetch(VISION_WORKER_URL + path, {
    ...options,
    headers: stickerHeaders(options.headers || {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.details || data.error || "Erreur HTTP " + response.status);
  return data;
}
async function loadHistory() {
  historyStatus.textContent = "Chargement de ton historique…";
  historyList.innerHTML = "";
  revokeHistoryImages();
  try {
    const query = historySearchInput.value.trim();
    const data = await historyRequest("/history" + (query ? "?q=" + encodeURIComponent(query) : ""));
    const entries = Array.isArray(data.history) ? data.history : [];
    historyStatus.textContent = entries.length ? entries.length + " identification(s) affichée(s), sur 100 maximum." : "Aucune identification dans ton historique.";
    if (!entries.length) {
      historyList.innerHTML = '<div class="empty">Ton historique apparaîtra ici après ta prochaine identification par photo.</div>';
      return;
    }
    for (const entry of entries) {
      const card = document.createElement("article");
      card.className = "history-item";
      const image = document.createElement("img");
      image.className = "history-thumb";
      image.alt = "Photo originale de " + (entry.item_name || "l'identification");
      image.loading = "lazy";
      const info = document.createElement("div");
      info.className = "history-info";
      const heading = document.createElement("strong");
      heading.textContent = entry.item_name || "Objet non nommé";
      const details = document.createElement("p");
      details.className = "history-details";
      details.textContent = [
        entry.reference ? "N° " + entry.reference : "",
        entry.sticker || "",
        entry.created_at ? new Date(entry.created_at * 1000).toLocaleString("fr-FR") : "",
        Number.isFinite(Number(entry.confidence)) ? "Confiance " + Math.round(Number(entry.confidence) * 100) + "%" : ""
      ].filter(Boolean).join(" · ");
      const notes = document.createElement("p");
      notes.className = "history-notes";
      notes.textContent = entry.notes || "";
      const actions = document.createElement("div");
      actions.className = "history-actions";
      const relaunch = document.createElement("button");
      relaunch.type = "button";
      relaunch.className = "primary";
      relaunch.textContent = "Relancer la recherche";
      relaunch.addEventListener("click", () => {
        quoteQuery.value = entry.search_query || [entry.item_name, entry.reference, entry.sticker].filter(Boolean).join(" ");
        updateQuoteLinks();
        document.querySelector('.tab-btn[data-tab="quotes"]').click();
        quoteApiButton.click();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "history-delete";
      remove.textContent = "Supprimer";
      remove.addEventListener("click", async () => {
        if (!confirm("Supprimer cette identification de ton historique ?")) return;
        remove.disabled = true;
        try {
          await historyRequest("/history/" + encodeURIComponent(entry.id), { method: "DELETE" });
          await loadHistory();
        } catch (error) {
          historyStatus.textContent = "Suppression impossible : " + error.message;
          remove.disabled = false;
        }
      });
      actions.append(relaunch, remove);
      info.append(heading, details);
      if (notes.textContent) info.append(notes);
      info.append(actions);
      card.append(image, info);
      historyList.append(card);
      try {
        const response = await fetch(VISION_WORKER_URL + "/history/" + encodeURIComponent(entry.id) + "/image", { headers: stickerHeaders() });
        if (!response.ok) throw new Error("Image indisponible");
        const objectUrl = URL.createObjectURL(await response.blob());
        historyImageUrls.push(objectUrl);
        image.src = objectUrl;
      } catch (_) {
        image.alt = "Photo originale indisponible";
        image.classList.add("history-image-missing");
      }
    }
  } catch (error) {
    historyStatus.textContent = "Impossible de charger l’historique : " + error.message;
  }
}
historySearchInput.addEventListener("input", () => {
  clearTimeout(historySearchTimer);
  historySearchTimer = setTimeout(loadHistory, 300);
});
clearHistoryButton.addEventListener("click", async () => {
  if (!confirm("Vider définitivement tout ton historique d’identifications ?")) return;
  clearHistoryButton.disabled = true;
  try {
    await historyRequest("/history", { method: "DELETE" });
    await loadHistory();
  } catch (error) {
    historyStatus.textContent = "Impossible de vider l’historique : " + error.message;
  } finally {
    clearHistoryButton.disabled = false;
  }
});


// Ma Collection : espace privé synchronisé avec Cloudflare D1 et les photos R2.

const collectionList = document.getElementById("collectionList");
const collectionStatus = document.getElementById("collectionStatus");
const collectionAddStatus = document.getElementById("collectionAddStatus");
const collectionCount = document.getElementById("collectionCount");
const collectionSearchInput = document.getElementById("collectionSearchInput");
const collectionCameraInput = document.getElementById("collectionCameraInput");
const collectionGalleryInput = document.getElementById("collectionGalleryInput");
const collectionPhotoPreview = document.getElementById("collectionPhotoPreview");
const collectionAddButton = document.getElementById("collectionAddButton");
let collectionPhoto = null;
let collectionSearchTimer = null;
let collectionImageUrls = [];
function revokeCollectionImages() {
  collectionImageUrls.forEach(url => URL.revokeObjectURL(url));
  collectionImageUrls = [];
}
async function collectionRequest(path, options = {}) {
  const response = await fetch(VISION_WORKER_URL + path, {
    ...options,
    headers: stickerHeaders(options.headers || {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.details || data.error || "Erreur HTTP " + response.status);
  return data;
}
function setCollectionPhoto(file) {
  collectionPhoto = file || null;
  collectionPhotoPreview.hidden = !collectionPhoto;
  collectionAddButton.disabled = !collectionPhoto;
  if (collectionPhoto) {
    const url = URL.createObjectURL(collectionPhoto);
    collectionPhotoPreview.onload = () => URL.revokeObjectURL(url);
    collectionPhotoPreview.src = url;
    collectionAddStatus.textContent = "Photo prête. Vérifie que le nom et le numéro de la boîte sont lisibles.";
  } else {
    collectionPhotoPreview.removeAttribute("src");
    collectionAddStatus.textContent = "";
  }
}
document.getElementById("collectionCameraButton").addEventListener("click", () => collectionCameraInput.click());
document.getElementById("collectionGalleryButton").addEventListener("click", () => collectionGalleryInput.click());
collectionCameraInput.addEventListener("change", () => setCollectionPhoto(collectionCameraInput.files?.[0]));
collectionGalleryInput.addEventListener("change", () => setCollectionPhoto(collectionGalleryInput.files?.[0]));
collectionAddButton.addEventListener("click", async () => {
  if (!collectionPhoto) return;
  collectionAddButton.disabled = true;
  collectionAddButton.textContent = "Identification en cours…";
  collectionAddStatus.textContent = "L'IA identifie la Pop et vérifie si elle est déjà dans ta collection…";
  try {
    const imageData = await readAndResizePhoto(collectionPhoto);
    const form = new FormData();
    form.append("image", imageData);
    form.append("original_image", collectionPhoto, collectionPhoto.name || "cotepop-collection");
    const result = await collectionRequest("/collection/add", { method: "POST", body: form });
    collectionAddStatus.textContent = result.item.item_name + " a été ajoutée dans " + result.item.license + " !";
    setCollectionPhoto(null);
    collectionCameraInput.value = "";
    collectionGalleryInput.value = "";
    await loadCollection();
  } catch (error) {
    collectionAddStatus.textContent = error.message;
  } finally {
    collectionAddButton.disabled = !collectionPhoto;
    collectionAddButton.textContent = "Identifier et ajouter à ma collection";
  }
});
function renderCollectionQuoteCache(cache, output) {
  const average = Number(cache?.average);
  const quotes = Array.isArray(cache?.quotes) ? cache.quotes : [];
  const trend = cache?.trend === "up"
    ? '<span class="collection-quote-trend is-up" role="img" aria-label="Cote en hausse">↑</span>'
    : cache?.trend === "down"
      ? '<span class="collection-quote-trend is-down" role="img" aria-label="Cote en baisse">↓</span>'
      : '';
  output.innerHTML = '<div class="collection-quote-card"><div class="collection-quote-total"><span>Cote moyenne sauvegardee</span><strong class="collection-quote-value">' +
    (Number.isFinite(average) ? formatEbayPrice(average, "EUR") : "Indisponible") + trend +
    '</strong></div>' +
    (quotes.length ? '<div class="collection-quote-breakdown">' + quotes.map(q =>
      '<div><span>' + escapeHtml(q.label || "Plateforme") + '</span><strong>' +
      formatEbayPrice(Number(q.value), "EUR") + '</strong></div>'
    ).join("") + '</div>' : '') +
    (cache?.updated_at ? '<small class="field-help">Mis a jour le ' + new Date(Number(cache.updated_at) * 1000).toLocaleString("fr-FR") + '</small>' : '') +
    '</div>';
}
async function saveCollectionQuoteCache(item, cache) {
  return await collectionRequest("/collection/" + encodeURIComponent(item.id) + "/quotes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cache)
  });
}
async function loadCollection(options = {}) {
  const forceRefresh = Boolean(options.forceRefresh);
  collectionStatus.textContent = "Chargement de ta collection…";
  collectionList.innerHTML = "";
  revokeCollectionImages();
  try {
    const query = collectionSearchInput.value.trim();
    const data = await collectionRequest("/collection" + (query ? "?q=" + encodeURIComponent(query) : ""));
    const items = Array.isArray(data.items) ? data.items : [];
    const quoteTasks = [];
    const licenseTotalElements = new Map();
    collectionCount.textContent = String(items.length);
    collectionStatus.textContent = items.length ? items.length + " Pop(s) affichee(s), classees par licence." : "Ta collection est vide pour le moment.";
    if (!items.length) {
      collectionList.innerHTML = '<div class="empty">Ajoute ta premiere Pop en la photographiant ci-dessus.</div>';
      return;
    }
    const totalBanner = document.createElement("div");
    totalBanner.className = "collection-grand-total";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = "Valeur totale de la collection";
    const totalValueElement = document.createElement("strong");
    totalValueElement.textContent = "Calcul en cours…";
    const refreshButton = document.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "collection-refresh-quotes";
    refreshButton.textContent = "↻ Rafraîchir les cotes";
    refreshButton.addEventListener("click", async () => {
      collectionSearchInput.value = "";
      await loadCollection({ forceRefresh: true });
    });
    totalBanner.append(totalLabel, totalValueElement, refreshButton);
    collectionList.append(totalBanner);
    const groups = new Map();
    items.forEach(item => {
      const license = item.license || "Licence à identifier";
      if (!groups.has(license)) groups.set(license, []);
      groups.get(license).push(item);
    });
    for (const [license, groupItems] of groups) {
      const section = document.createElement("section");
      section.className = "collection-category";
      const heading = document.createElement("h3");
      heading.className = "collection-category-heading";
      const headingName = document.createElement("button");
      headingName.type = "button";
      headingName.className = "collection-license-toggle";
      headingName.setAttribute("aria-expanded", "false");
      headingName.innerHTML = '<span class="collection-license-chevron" aria-hidden="true">▸</span>';
      const headingLabel = document.createElement("span");
      headingLabel.textContent = license + " · " + groupItems.length;
      headingName.append(headingLabel);
      const headingTotal = document.createElement("strong");
      headingTotal.className = "collection-license-total";
      headingTotal.textContent = "—";
      heading.append(headingName, headingTotal);
      licenseTotalElements.set(license, headingTotal);
      const cards = document.createElement("div");
      cards.className = "collection-cards";
      cards.hidden = true;
      headingName.addEventListener("click", () => {
        const expanded = headingName.getAttribute("aria-expanded") === "true";
        headingName.setAttribute("aria-expanded", String(!expanded));
        cards.hidden = expanded;
      });
      for (const item of groupItems) {
        const card = document.createElement("article");
        card.className = "collection-item";
        const image = document.createElement("img");
        image.className = "collection-thumb";
        image.alt = "Photo originale de " + item.item_name;
        image.loading = "lazy";
        const info = document.createElement("div");
        info.className = "collection-item-info";
        const title = document.createElement("strong");
        title.textContent = item.item_name || "Pop sans nom";
        const details = document.createElement("p");
        details.className = "history-details";
        const itemStickerList = Array.isArray(item.stickers) && item.stickers.length
          ? item.stickers.map(sticker => sticker.display_name || sticker.keyword).filter(Boolean).join(" + ")
          : (item.sticker || "");
        details.textContent = ["N° " + (item.reference || "non renseigné"), itemStickerList].filter(Boolean).join(" · ");
        const actions = document.createElement("div");
        actions.className = "history-actions";
        const quoteOutput = document.createElement("div");
        quoteOutput.className = "collection-quote-output";
        quoteOutput.setAttribute("aria-live", "polite");
        const cache = item.quote_cache && typeof item.quote_cache === "object" ? item.quote_cache : null;
        if (cache && Number.isFinite(Number(cache.average))) renderCollectionQuoteCache(cache, quoteOutput);
        else quoteOutput.textContent = "Cote non encore calculee";
        if (forceRefresh) {
          quoteTasks.push({ item, output: quoteOutput, license: item.license || "Licence à identifier" });
        }
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "secondary";
        edit.textContent = "Modifier";
        edit.addEventListener("click", () => {
          document.getElementById("collectionEditId").value=item.id;
          document.getElementById("collectionEditName").value=item.item_name||"";
          document.getElementById("collectionEditLicense").value=item.license||"";
          document.getElementById("collectionEditReference").value=item.reference||"";
          selectedCollectionEditStickers=Array.isArray(item.stickers)&&item.stickers.length
            ? item.stickers.map(s=>({id:String(s.id||""),keyword:String(s.keyword||""),display_name:String(s.display_name||s.keyword||"")}))
            : (item.sticker?[{id:"",keyword:String(item.sticker),display_name:String(item.sticker)}]:[]);
          document.getElementById("collectionStickerQuery").value="";
          document.getElementById("collectionEditDialog").showModal();
          renderCollectionStickerPicker();
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "history-delete";
        remove.textContent = "Supprimer";
        remove.addEventListener("click", async () => {
          if (!confirm("Supprimer cette Pop et sa photo originale de ta collection ?")) return;
          try {
            await collectionRequest("/collection/" + encodeURIComponent(item.id), { method: "DELETE" });
            await loadCollection();
          } catch (error) { collectionStatus.textContent = "Suppression impossible : " + error.message; }
        });
        const changeLicense = document.createElement("button");
        changeLicense.type = "button";
        changeLicense.className = "secondary";
        changeLicense.textContent = "Modifier la licence";
        changeLicense.addEventListener("click", () => {
          const select = document.getElementById("collectionLicenseSelect");
          const currentLicense = String(item.license || "");
          const licenses = [...new Set(items.map(entry => String(entry.license || "").trim()).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, "fr"));
          select.innerHTML = "";
          licenses.forEach(licenseName => {
            const option = document.createElement("option");
            option.value = licenseName;
            option.textContent = licenseName;
            select.appendChild(option);
          });
          const currentOption = [...select.options].find(option => option.value === currentLicense);
          if (!currentOption && currentLicense) {
            const option = document.createElement("option");
            option.value = currentLicense;
            option.textContent = currentLicense;
            select.appendChild(option);
          }
          select.value = currentLicense || licenses[0] || "";
          document.getElementById("collectionLicenseEditId").value = item.id;
          document.getElementById("collectionLicenseCurrent").textContent = "Licence actuelle : " + (currentLicense || "Non renseignée");
          document.getElementById("collectionLicenseDialog").showModal();
        });
        const refreshOne = document.createElement("button");
        refreshOne.type = "button";
        refreshOne.className = "collection-refresh-one";
        refreshOne.textContent = "↻ Rafraîchir cote";
        refreshOne.addEventListener("click", async () => {
          refreshOne.disabled = true;
          refreshOne.textContent = "Rafraîchissement…";
          collectionStatus.textContent = "Rafraîchissement de la cote de " + (item.item_name || "cette Pop") + "…";
          try {
            const result = await calculateCollectionQuotes(item, quoteOutput);
            if (!result || !Number.isFinite(Number(result.average))) {
              throw new Error("Aucune cote moyenne exploitable n'a pu être calculée.");
            }
            const previousAverage = Number(item.quote_cache?.average);
            const cache = {
              average: Number(result.average),
              quotes: result.quotes || [],
              updated_at: Math.floor(Date.now() / 1000)
            };
            if (Number.isFinite(previousAverage)) {
              cache.previous_average = previousAverage;
              cache.trend = cache.average > previousAverage ? "up" : cache.average < previousAverage ? "down" : "same";
            }
            const saved = await saveCollectionQuoteCache(item, cache);
            item.quote_cache = saved.quote_cache || cache;
            renderCollectionQuoteCache(item.quote_cache, quoteOutput);
            updateTotals();
            collectionStatus.textContent = "Cote de " + (item.item_name || "la Pop") + " mise à jour. Les autres Pops n'ont pas été recalculées.";
          } catch (error) {
            if (item.quote_cache && Number.isFinite(Number(item.quote_cache.average))) {
              renderCollectionQuoteCache(item.quote_cache, quoteOutput);
            }
            collectionStatus.textContent = "Rafraîchissement impossible pour " + (item.item_name || "cette Pop") + " : " + error.message;
          } finally {
            refreshOne.disabled = false;
            refreshOne.textContent = "↻ Rafraîchir cote";
          }
        });
        actions.append(edit, changeLicense, remove, refreshOne);
        info.append(title, details, quoteOutput, actions);
        card.append(image, info);
        cards.append(card);
        try {
          const response = await fetch(VISION_WORKER_URL + "/collection/" + encodeURIComponent(item.id) + "/image", { headers: stickerHeaders() });
          if (!response.ok) throw new Error("Photo indisponible");
          const objectUrl = URL.createObjectURL(await response.blob());
          collectionImageUrls.push(objectUrl);
          image.src = objectUrl;
        } catch { image.classList.add("history-image-missing"); }
      }
      section.append(heading, cards);
      collectionList.append(section);
    }
    const updateTotals = () => {
      const totals = new Map(), counts = new Map();
      let grandTotal = 0, grandCount = 0;
      for (const item of items) {
        const average = Number(item.quote_cache?.average);
        if (!item.quote_cache || !Number.isFinite(average)) continue;
        const license = item.license || "Licence à identifier";
        totals.set(license, (totals.get(license) || 0) + average);
        counts.set(license, (counts.get(license) || 0) + 1);
        grandTotal += average;
        grandCount++;
      }
      for (const [license, element] of licenseTotalElements) {
        element.textContent = counts.get(license) ? formatEbayPrice(totals.get(license), "EUR") : "Indisponible";
      }
      totalValueElement.textContent = grandCount ? formatEbayPrice(grandTotal, "EUR") : "Indisponible";
    };
    updateTotals();
    if (quoteTasks.length) {
      refreshButton.disabled = true;
      refreshButton.textContent = forceRefresh ? "Rafraîchissement…" : "Calcul des nouvelles cotes…";
    }
    let completed = 0;
    for (const task of quoteTasks) {
      try {
        const result = await calculateCollectionQuotes(task.item, task.output);
        if (result && Number.isFinite(Number(result.average))) {
          const cache = { average: Number(result.average), quotes: result.quotes || [], updated_at: Math.floor(Date.now() / 1000) };
          try {
            const saved = await saveCollectionQuoteCache(task.item, cache);
            task.item.quote_cache = saved.quote_cache || cache;
          } catch (saveError) {
            const previousAverage = Number(task.item.quote_cache?.average);
            if (Number.isFinite(previousAverage)) {
              task.item.quote_cache = {
                ...cache,
                previous_average: previousAverage,
                trend: cache.average > previousAverage ? "up" : cache.average < previousAverage ? "down" : "same"
              };
            } else {
              task.item.quote_cache = cache;
            }
            collectionStatus.textContent = "Cote calculee mais sauvegarde impossible : " + saveError.message;
          }
          renderCollectionQuoteCache(task.item.quote_cache, task.output);
        } else if (task.item.quote_cache && Number.isFinite(Number(task.item.quote_cache.average))) {
          renderCollectionQuoteCache(task.item.quote_cache, task.output);
        } else if (!task.output.querySelector(".collection-quote-diagnostic")) {
          task.output.textContent = "Cote moyenne indisponible";
        }
      } catch (error) {
        if (task.item.quote_cache && Number.isFinite(Number(task.item.quote_cache.average))) {
          renderCollectionQuoteCache(task.item.quote_cache, task.output);
        } else if (!task.output.querySelector(".collection-quote-diagnostic")) {
          task.output.textContent = "Cote moyenne indisponible : " + (error?.message || "erreur inconnue");
        }
      }
      completed++;
      updateTotals();
      collectionStatus.textContent = (forceRefresh ? "Rafraîchissement" : "Calcul des nouvelles Pops") + " : " + completed + "/" + quoteTasks.length + ".";
    }
    refreshButton.disabled = false;
    refreshButton.textContent = "↻ Rafraîchir les cotes";
    collectionStatus.textContent = quoteTasks.length
      ? "Cotes mises à jour. " + items.length + " Pop(s) affichée(s)."
      : items.length + " Pop(s) affichée(s). Cotes sauvegardées.";
  } catch (error) {
    collectionStatus.textContent = "Impossible de charger Ma Collection : " + error.message;
  }
}
collectionSearchInput.addEventListener("input", () => {
  clearTimeout(collectionSearchTimer);
  collectionSearchTimer = setTimeout(loadCollection, 300);
});

const collectionLicenseDialog=document.getElementById("collectionLicenseDialog");
document.getElementById("closeCollectionLicense").addEventListener("click",()=>collectionLicenseDialog.close());
document.getElementById("cancelCollectionLicense").addEventListener("click",()=>collectionLicenseDialog.close());
collectionLicenseDialog.addEventListener("click",event=>{if(event.target===collectionLicenseDialog)collectionLicenseDialog.close();});
document.getElementById("collectionLicenseForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const id=document.getElementById("collectionLicenseEditId").value;
  const license=document.getElementById("collectionLicenseSelect").value.trim();
  const button=document.getElementById("saveCollectionLicense");
  if(!id||!license)return;
  button.disabled=true;
  try{
    await collectionRequest("/collection/"+encodeURIComponent(id),{
      method:"PUT",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({license})
    });
    collectionLicenseDialog.close();
    await loadCollection();
    collectionStatus.textContent="Licence de la Pop mise à jour.";
  }catch(error){
    collectionStatus.textContent="Modification de la licence impossible : "+error.message;
  }finally{button.disabled=false;}
});

const collectionEditDialog=document.getElementById("collectionEditDialog");
document.getElementById("closeCollectionEdit").addEventListener("click",()=>collectionEditDialog.close());
document.getElementById("cancelCollectionEdit").addEventListener("click",()=>collectionEditDialog.close());
collectionEditDialog.addEventListener("click",event=>{if(event.target===collectionEditDialog)collectionEditDialog.close();});
document.getElementById("collectionEditForm").addEventListener("submit",async event=>{
  event.preventDefault();const id=document.getElementById("collectionEditId").value;
  const button=document.getElementById("saveCollectionEdit");button.disabled=true;
  try{
    await collectionRequest("/collection/"+encodeURIComponent(id),{method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({item_name:document.getElementById("collectionEditName").value.trim(),
        license:document.getElementById("collectionEditLicense").value.trim(),
        reference:document.getElementById("collectionEditReference").value.trim(),
        stickers:selectedCollectionEditStickers.map(s=>({id:s.id,keyword:s.keyword,display_name:s.display_name}))})});
    collectionEditDialog.close();await loadCollection();
  }catch(error){document.getElementById("collectionStickerStatus").textContent="Modification impossible : "+error.message;}
  finally{button.disabled=false;}
});


// Recherche eBay via le Worker Cloudflare : les identifiants restent côté serveur.
const EBAY_WORKER_URL = "https://cotepop-ebay.geoffray72-belliot.workers.dev";
const LEBONCOIN_WORKER_URL = "https://cotepop-leboncoin.geoffray72-belliot.workers.dev";
const quoteApiButton = document.getElementById("searchQuotesApi");
const clearQuoteSearchButton = document.getElementById("clearQuoteSearch");
const ebayApiStatus = document.getElementById("ebayApiStatus");
const ebayApiResults = document.getElementById("ebayApiResults");
const ebayFranceResults = document.getElementById("ebayFranceResults");
const whatnotApiResults = document.getElementById("whatnotApiResults");
const whatnotUsdApiResults = document.getElementById("whatnotUsdApiResults");

function euroEbay(value) {
  return Number(value).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}


function formatEbayPrice(value, currency) {
  return Number(value).toLocaleString("fr-FR", {
    style: "currency", currency, maximumFractionDigits: 2
  });
}

function ebayTitleMatchesAllKeywords(title, query) {
  // Filtre commun à eBay France, US et EU : chaque mot saisi doit
  // apparaître comme mot entier dans le titre de l'annonce.
  const normalize = value => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr");
  const titleTokens = new Set(normalize(title).match(/[\p{L}\p{N}]+/gu) || []);
  const queryTokens = normalize(query).match(/[\p{L}\p{N}]+/gu) || [];
  const requiredTokens = [...new Set(queryTokens.filter(token => token !== "pop" && token !== "funko" && !/^\\d+$/.test(token)))];
  if (!requiredTokens.length) return true;
  return requiredTokens.every(token => titleTokens.has(token));
}

function getEbayStats(payload, currency, queryText = quoteQuery.value, requiredStickers = []) {
  // Pour les recherches NYCC/SDCC, écarter les annonces contenant « shared ».
  const isComicConSearch = /\b(?:NYCC|SDCC)\b/i.test(String(queryText || ""));
  const items = (payload?.items || [])
    .filter(item => !/\blots?\b/i.test(String(item?.title || "")))
    .filter(item => !hasExcludedListingKeyword(item?.title))
    .filter(item => listingMatchesAllStickers(item, requiredStickers, ["title"]))
    .filter(item => ebayTitleMatchesAllKeywords(item?.title, queryText))
    .filter(item => !isComicConSearch || !/\bshared\b/i.test(String(item?.title || "")))
    .filter(item => item && item.price != null && (!item.currency || item.currency === currency))
    .map(item => ({...item, numericPrice: Number(String(item.price).replace(",", "."))}))
    .filter(item => Number.isFinite(item.numericPrice) && item.numericPrice > 0)
    .sort((a, b) => a.numericPrice - b.numericPrice);
  const allPrices = items.map(item => item.numericPrice);
  if (!allPrices.length) return { count: 0, rawCount: 0, excludedCount: 0, total: Number(payload?.total || 0), prices: [], items: [] };
  const percentile = (values, p) => {
    const position = (values.length - 1) * p;
    const lower = Math.floor(position);
    const fraction = position - lower;
    return values[lower] + (values[Math.min(lower + 1, values.length - 1)] - values[lower]) * fraction;
  };
  let prices = allPrices;
  if (allPrices.length >= 8) {
    const q1 = percentile(allPrices, 0.25), q3 = percentile(allPrices, 0.75), iqr = q3 - q1;
    const filtered = allPrices.filter(price => price >= q1 - 1.5 * iqr);
    if (filtered.length) prices = filtered;
  }
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  const retainedPrices = new Set(prices);
  const retainedItems = items.filter(item => retainedPrices.has(item.numericPrice));
  return { count: prices.length, rawCount: allPrices.length, excludedCount: allPrices.length - prices.length,
    total: Number(payload?.total || 0), prices, items: retainedItems, mean: prices.reduce((sum, price) => sum + price, 0) / prices.length, median };
}

function getLeboncoinStats(payload, requiredStickers = []) {
  const lotTerms = ["lot", "lots", "bundle", "bundles", "bulk", "konvolut", "konvolute", "lote", "lotes", "lotto", "lotti", "partij", "partijen", "conjunto", "conjuntos", "pacote", "pacotes", "zestaw", "zestawy"];
  const lotRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${lotTerms.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
  const ads = Array.isArray(payload?.ads) ? payload.ads : [];
  const usableAds = ads.filter(ad => ad &&
    !hasExcludedListingKeyword(ad.title, ad.description, ad.description_text, ad.descriptionText, ad.desc, ad.body, ad.text) &&
    listingMatchesAllStickers(ad, requiredStickers, ["title"]) &&
    !lotRegex.test(String(ad.title || "")) &&
    Number.isFinite(Number(ad.price)) && Number(ad.price) > 0);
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
    const filtered = allPrices.filter(price => price >= q1 - 1.5 * iqr);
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

function renderListingToggle(items, currency = "EUR") {
  const rows = (Array.isArray(items) ? items : []).map(item => {
    const price = Number(String(item?.numericPrice ?? item?.price ?? "").replace(",", "."));
    const url = item?.itemWebUrl || item?.url || item?.item_url || item?.link || "";
    return { title: String(item?.title || "Annonce sans titre"), price, url,
      displayPrice: String(item?.displayPrice || "") };
  }).filter(item => Number.isFinite(item.price) && item.price > 0 &&
    (String(item.url).startsWith("https://") || String(item.url).startsWith("http://")))
    .sort((a, b) => a.price - b.price).slice(0, 5);
  if (!rows.length) return "";
  return `<div class="listing-toggle">
    <button type="button" class="listing-toggle-btn" aria-expanded="false">Voir les annonces relevées <span aria-hidden="true">⌄</span></button>
    <div class="listing-list" hidden>
      ${rows.map(item => `<a class="listing-item" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
        <span class="listing-item-title">${escapeHtml(item.title)}</span>
        <strong>${escapeHtml(item.displayPrice || formatEbayPrice(item.price, currency))}</strong><span class="listing-item-open" aria-hidden="true">↗</span>
      </a>`).join("")}
    </div>
  </div>`;
}
// Délégation au document : les cartes eBay US/EU sont rendues hors de
// .quote-comparison-grid, dans #ebayApiResults.
document.addEventListener("click", event => {
  const button = event.target.closest(".listing-toggle-btn");
  if (!button) return;
  const list = button.nextElementSibling;
  if (!list || !list.classList.contains("listing-list")) return;
  const expanded = button.getAttribute("aria-expanded") === "true";
  button.setAttribute("aria-expanded", String(!expanded));
  list.hidden = expanded;
  button.innerHTML = expanded
    ? 'Voir les annonces relevées <span aria-hidden="true">⌄</span>'
    : 'Masquer les annonces <span aria-hidden="true">⌃</span>';
});

function renderLeboncoinQuote(stats, ads = []) {
  if (!stats.count) return `
    <div class="ebay-quote-result"><div class="ebay-quote-main"><span class="muted">Cote Leboncoin</span><strong>—</strong>
    <span class="muted">Aucune annonce avec prix exploitable</span></div></div>`;
  return `
    <div class="ebay-quote-result">
      <div class="ebay-quote-main"><span class="muted">Cote Leboncoin</span><strong>${formatEbayPrice(stats.median, "EUR")}</strong></div>
      <div class="ebay-quote-grid"><div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], "EUR")}</strong></div></div>
      ${renderListingToggle(stats.ads || ads, "EUR")}
    </div>`;
}

function renderEbayMarketCard(label, flag, payload, currency, requiredStickers = []) {
  const stats = getEbayStats(payload, currency, quoteSearchText(), requiredStickers);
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
        <strong>${formatEbayPrice(stats.median, currency)}</strong>
      </div>
      <div class="ebay-quote-grid">
        <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], currency)}</strong></div>
      </div>
      ${renderListingToggle(stats.items, currency)}
    </div>`;
}


function getVintedStats(payload, requiredStickers = [], diagnosticMeta = {}) {
  const lotTerms = ["lot", "lots", "bundle", "bundles", "bulk", "konvolut", "konvolute", "lote", "lotes", "lotto", "lotti", "partij", "partijen", "conjunto", "conjuntos", "pacote", "pacotes", "zestaw", "zestawy"];
  const lotRegex = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${lotTerms.join("|")})(?=$|[^\\p{L}\\p{N}])`, "iu");
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const rejected = { currency: 0, excludedKeyword: 0, sticker: 0, lot: 0, price: 0 };
  const usable = [];
  for (const item of items) {
    if (!item) { rejected.price++; continue; }
    if (item.currency !== "EUR") { rejected.currency++; continue; }
    if (hasExcludedListingKeyword(item.title)) { rejected.excludedKeyword++; continue; }
    if (!listingMatchesAllStickers(item, requiredStickers, ["title"])) { rejected.sticker++; continue; }
    if (lotRegex.test(String(item.title || ""))) { rejected.lot++; continue; }
    if (!Number.isFinite(Number(item.price)) || Number(item.price) <= 0) { rejected.price++; continue; }
    usable.push(item);
  }
  const allPrices = usable.map(item => Number(item.price)).sort((a,b) => a-b);
  const diagnostic = { ...diagnosticMeta, uniqueReceived: items.length, ...rejected, retainedBeforeIqr: allPrices.length, excludedByIqr: 0 };
  if (!allPrices.length) return { count: 0, rawCount: 0, excludedCount: items.length, total: Number(payload?.total || 0), prices: [], items: [], diagnostic };
  const percentile = (values, p) => {
    const pos = (values.length - 1) * p, lo = Math.floor(pos), fraction = pos - lo;
    return values[lo] + (values[Math.min(lo + 1, values.length - 1)] - values[lo]) * fraction;
  };
  let prices = allPrices;
  if (allPrices.length >= 8) {
    const q1 = percentile(allPrices, .25), q3 = percentile(allPrices, .75), iqr = q3 - q1;
    const filtered = allPrices.filter(price => price >= q1 - 1.5 * iqr);
    if (filtered.length) prices = filtered;
  }
  const median = prices.length % 2 ? prices[Math.floor(prices.length / 2)] : (prices[prices.length/2-1] + prices[prices.length/2]) / 2;
  const retained = new Set(prices);
  diagnostic.excludedByIqr = allPrices.length - prices.length;
  return { count: prices.length, rawCount: allPrices.length, excludedCount: items.length - prices.length,
    total: Number(payload?.total || 0), prices, items: usable.filter(item => retained.has(Number(item.price))),
    mean: prices.reduce((sum, price) => sum + price, 0) / prices.length, median, diagnostic };
}
function renderVintedQuote(stats) {
  if (!stats.count) return `<div class="ebay-quote-result"><div class="ebay-quote-main"><span class="muted">Cote Vinted France</span><strong>—</strong><span class="muted">Aucune annonce avec prix vendeur exploitable en euros</span></div></div>`;
  return `<div class="ebay-quote-result"><div class="ebay-quote-main"><span class="muted">Cote Vinted France</span><strong>${formatEbayPrice(stats.median, "EUR")}</strong></div>
    <div class="ebay-quote-grid"><div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], "EUR")}</strong></div></div>
    ${renderListingToggle(stats.items, "EUR")}
  </div>`;
}

function getWhatnotStats(payload, currency, requiredStickers = []) {
  const listings = Array.isArray(payload?.listings) ? payload.listings : [];
  const usable = listings.filter(item =>
    item && item.buying_format === "buy_it_now" &&
    listingMatchesAllStickers(item, requiredStickers, ["title","description","subtitle","condition"]) &&
    Number.isFinite(Number(item.price)) && Number(item.price) > 0 &&
    item.currency === currency
  ).sort((a, b) => Number(a.price) - Number(b.price));

  const allPrices = usable.map(item => Number(item.price));
  if (!allPrices.length) {
    return { count: 0, rawCount: 0, excludedCount: 0, currency, prices: [], listings: [] };
  }

  // Même filtre IQR que dans l'onglet Recherches.
  const retainedListings = filterWhatnotIqrListings(usable);
  const prices = retainedListings.map(item => Number(item.price)).sort((a, b) => a - b);
  const median = prices.length % 2
    ? prices[Math.floor(prices.length / 2)]
    : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;

  return {
    count: prices.length,
    rawCount: allPrices.length,
    excludedCount: allPrices.length - prices.length,
    currency,
    prices,
    median,
    listings: retainedListings
  };
}

function renderWhatnotQuote(stats, currency) {
  const label = currency === "EUR" ? "Whatnot · Euros" : "Whatnot · Dollars";
  if (!stats.count) {
    return `<div class="ebay-quote-result whatnot-quote-result">
      <div class="ebay-quote-main"><span class="muted">Cote ${label}</span><strong>—</strong>
      <span class="muted">Aucune annonce en achat immédiat dans cette devise</span></div>
    </div>`;
  }

  return `<div class="ebay-quote-result whatnot-quote-result">
    <div class="ebay-quote-main">
      <span class="muted">Cote ${label}</span>
      <strong>${formatEbayPrice(stats.median, currency)}</strong>
      <span class="muted">${stats.count} annonce(s) retenue(s)</span>
    </div>
    <div class="ebay-quote-grid">
      <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${formatEbayPrice(stats.prices[0], currency)}</strong></div>
    </div>
    ${renderListingToggle(stats.listings, currency)}
  </div>`;
}

async function fetchWhatnotQuote(query) {
  const endpoint = new URL("/whatnot-search", LEBONCOIN_WORKER_URL);
  endpoint.searchParams.set("q", query);
  const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);

  // Séparer strictement les devises : aucune conversion ni médiane mélangée.
  whatnotApiResults.innerHTML = renderWhatnotQuote(getWhatnotStats(data, "EUR", selectedQuoteStickers), "EUR");
  whatnotUsdApiResults.innerHTML = renderWhatnotQuote(getWhatnotStats(data, "USD", selectedQuoteStickers), "USD");
}

async function fetchVintedQuote(query) {
  const queries = buildThreeVintedQueries(query);
  const responses = await Promise.allSettled(queries.map(async searchQuery => {
    const endpoint = new URL("/vinted-search", LEBONCOIN_WORKER_URL);
    endpoint.searchParams.set("q", searchQuery);
    endpoint.searchParams.set("brand_ids", QUOTE_VINTED_BRAND_IDS.join(","));
    const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
    return data;
  }));
  const merged = new Map();
  let successful = 0;
  const errors = [];
  for (const result of responses) {
    if (result.status !== "fulfilled") { errors.push(result.reason?.message || "Recherche Vinted indisponible"); continue; }
    successful++;
    for (const item of (Array.isArray(result.value.items) ? result.value.items : [])) {
      const key = String(item.itemId || item.id || item.url || item.itemWebUrl || (String(item.title || "") + "|" + String(item.price || "")).toLocaleLowerCase("fr"));
      if (!merged.has(key)) merged.set(key, item);
    }
  }
  if (!successful) throw new Error(errors.join(" · ") || "Les recherches Vinted ont échoué.");
  const stats = getVintedStats({ items: [...merged.values()], total: merged.size }, selectedQuoteStickers);
  vintedApiResults.innerHTML = renderVintedQuote(stats);
  vintedApiStatus.textContent = `Vinted : ${stats.count} annonce(s) retenue(s) sur ${successful} recherche(s), ${stats.excludedCount} écartée(s). Prix vendeur uniquement.`;
}

// Collection quotes
async function collectionFetchJson(url) {
  const response = await fetch(url, { headers: { "Accept": "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.details || data.error || "Erreur HTTP " + response.status);
  return data;
}
async function fetchCollectionVintedStats(item) {
  const name = String(item.item_name || "").trim(), reference = String(item.reference || "").trim();
  const stickers = Array.isArray(item.stickers) && item.stickers.length ? item.stickers.slice(0,3) :
    (item.sticker ? [{keyword:String(item.sticker),display_name:String(item.sticker)}] : []);
  const stickerTerms = stickers.map(s=>s.keyword||s.display_name).filter(Boolean);
  const nameWords=name.split(/\s+/).filter(Boolean), identity=nameWords.length?nameWords[nameWords.length-1]:"";
  const normalizedReference = reference.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const queries=buildThreeVintedQueries([name,reference,...stickerTerms].filter(Boolean).join(" "));
  if(!queries.length)return getVintedStats({items:[]},stickers,{queries:0,successfulQueries:0,searchReturned:0,identityRejected:0,referenceRejected:0,errors:[]});
  const responses=await Promise.allSettled(queries.map(async query=>{
    const url=new URL("/vinted-search",LEBONCOIN_WORKER_URL);url.searchParams.set("q",query);
    url.searchParams.set("brand_ids",QUOTE_VINTED_BRAND_IDS.join(","));return collectionFetchJson(url);
  }));
  const merged=new Map();let successful=0,searchReturned=0,identityRejected=0,referenceRejected=0;const errors=[];
  for(const result of responses){
    if(result.status!=="fulfilled"){errors.push(result.reason?.message||"Recherche Vinted indisponible");continue;}
    successful++;
    const entries=Array.isArray(result.value.items)?result.value.items:[];
    searchReturned+=entries.length;
    for(const entry of entries){
      const title=String(entry?.title||"");
      const normalizedTitle=title.toLocaleLowerCase("fr");
      const titleTokens=normalizedTitle.normalize("NFD").replace(/[\u0300-\u036f]/g,"").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const hasIdentity=identity?normalizedTitle.includes(identity.toLocaleLowerCase("fr")):true;
      const hasReference=reference?titleTokens.includes(normalizedReference):true;
      if(!hasIdentity){identityRejected++;continue;}
      // Une référence Funko renseignée est obligatoire dans le titre.
      // Un sticker ne peut jamais remplacer la référence manquante.
      if(!hasReference){referenceRejected++;continue;}
      const key=String(entry.itemId||entry.id||entry.url||entry.itemWebUrl||(String(entry.title||"")+"|"+String(entry.price||"")).toLocaleLowerCase("fr"));
      if(!merged.has(key))merged.set(key,entry);
    }
  }
  if(!successful)throw new Error(errors.join(" · ")||"Recherche Vinted impossible");
  return getVintedStats({items:[...merged.values()],total:merged.size},stickers,{
    queries:queries.length,successfulQueries:successful,searchReturned,identityRejected,referenceRejected,errors
  });
}
async function calculateCollectionQuotes(item, output) {
  const stickers=Array.isArray(item.stickers)&&item.stickers.length?item.stickers.slice(0,3):
    (item.sticker?[{keyword:String(item.sticker),display_name:String(item.sticker)}]:[]);
  const stickerTerms=stickers.map(s=>s.keyword||s.display_name).filter(Boolean);
  const baseQuery=[item.item_name,item.reference,...stickerTerms].filter(Boolean).join(" ").trim();
  if(!baseQuery){output.textContent="Aucun mot-clé fiable pour rechercher cette Pop.";return null;}
  const cleanBaseQuery=removeParentheticalInfo(baseQuery);
  const vintedQuery=vintedSearchTerms(cleanBaseQuery);
  const marketplaceQuery=normalizeQueryTerms(vintedSearchTerms(["Pop",cleanBaseQuery].join(" ")));
  output.textContent="Calcul des cotes…";
  const ebayUrl=new URL("/multi-search",EBAY_WORKER_URL);ebayUrl.searchParams.set("q",marketplaceQuery);
  ebayUrl.searchParams.set("limit","50");
  ebayUrl.searchParams.set("marketplaces","EBAY_FR,EBAY_US,EBAY_DE,EBAY_IT,EBAY_ES,EBAY_NL,EBAY_BE");
  const lbcUrl=new URL("/search",LEBONCOIN_WORKER_URL);lbcUrl.searchParams.set("q",marketplaceQuery);
  const whatnotUrl=new URL("/whatnot-search",LEBONCOIN_WORKER_URL);whatnotUrl.searchParams.set("q",vintedQuery);
  const results=await Promise.allSettled([collectionFetchJson(ebayUrl),collectionFetchJson(lbcUrl),fetchCollectionVintedStats(item),collectionFetchJson(whatnotUrl)]);
  const quotes=[], warnings=[];
  const addQuote=(label,stats,display)=>{if(stats&&stats.count>0&&Number.isFinite(stats.median))
    quotes.push({label,value:stats.median,count:stats.count,display:display||formatEbayPrice(stats.median,"EUR")});};
  let ebayData=null;
  if(results[0].status==="fulfilled") {
    ebayData=results[0].value;
    const markets=ebayData.markets||{};
    const fr=markets.EBAY_FR||{};
    addQuote("eBay France",getEbayStats({items:fr.items||[],total:fr.total||0},"EUR",marketplaceQuery,stickers));
    // L'Europe exclut la France ici pour ne pas compter les annonces françaises deux fois dans la moyenne.
    const europeanIds=["EBAY_DE","EBAY_IT","EBAY_ES","EBAY_NL","EBAY_BE"];
    const europeItems=[],seenEurope=new Set();let europeTotal=0;
    europeanIds.forEach(id=>{
      const market=markets[id]||{};europeTotal+=Number(market.total||0);
      (market.items||[]).forEach(entry=>{
        const key=entry.itemId||entry.legacyItemId||entry.url||entry.itemWebUrl||[entry.title,entry.price].join("|");
        if(!seenEurope.has(key)){seenEurope.add(key);europeItems.push(entry);}
      });
    });
    const europeStats=getEbayStats({items:europeItems,total:europeTotal},"EUR",marketplaceQuery,stickers);
    addQuote("eBay Europe",europeStats);

    const fx=ebayData.exchange_rate;
    const us=markets.EBAY_US||{};
    if(fx&&Number.isFinite(Number(fx.rate))&&Number(fx.rate)>0) {
      let missingShipping=0;
      const converted=(us.items||[]).flatMap(entry=>{
        const price=Number(String(entry.price??"").replace(",","."));
        const shipping=Number(String(entry.shippingCost??"").replace(",","."));
        if(entry.currency!=="USD"||!Number.isFinite(price)||price<=0||
          !Number.isFinite(shipping)||shipping<0||entry.shippingCurrency!=="USD") {
          missingShipping++;return [];
        }
        const totalUsd=price+shipping, totalEur=totalUsd*Number(fx.rate);
        return [{...entry,price:totalEur,currency:"EUR",originalTotalUsd:totalUsd,
          displayPrice:formatEbayPrice(totalUsd,"USD")+" (article + livraison) · "+formatEbayPrice(totalEur,"EUR")}];
      });
      const usStats=getEbayStats({items:converted,total:us.total||0},"EUR",marketplaceQuery,stickers);
      const retainedUsd=usStats.items.map(entry=>Number(entry.originalTotalUsd)).filter(Number.isFinite).sort((a,b)=>a-b);
      const usdMedian=retainedUsd.length%2?retainedUsd[Math.floor(retainedUsd.length/2)]:
        (retainedUsd[retainedUsd.length/2-1]+retainedUsd[retainedUsd.length/2])/2;
      addQuote("eBay US",usStats,usStats.count?
        formatEbayPrice(usStats.median,"EUR")+" (médiane d'origine : "+formatEbayPrice(usdMedian,"USD")+")":undefined);
      if(missingShipping)warnings.push("eBay US : "+missingShipping+" annonce(s) écartée(s), frais de livraison absents ou non exprimés en USD.");
      if(!usStats.count)warnings.push("eBay US : aucune annonce avec prix et livraison exploitables.");
    } else {
      warnings.push("eBay US non intégré : "+(ebayData.exchange_rate_error||"taux USD/EUR absent dans la réponse du Worker eBay")+". Aucune conversion approximative n’a été utilisée.");
    }
  } else {
    warnings.push("eBay indisponible : "+(results[0].reason?.message||"erreur inconnue"));
  }
  if(results[1].status==="fulfilled")addQuote("Leboncoin",getLeboncoinStats(results[1].value,stickers));
  if(results[2].status==="fulfilled")addQuote("Vinted",results[2].value);
  if(results[3].status==="fulfilled")addQuote("Whatnot France",getWhatnotStats(results[3].value,"EUR",stickers));
  const average=quotes.length?quotes.reduce((sum,q)=>sum+q.value,0)/quotes.length:null;
  const vintedStats=results[2].status==="fulfilled"?results[2].value:null;
  const d=vintedStats?.diagnostic;
  const diagnosticHtml=d?'<div class="collection-quote-diagnostic"><strong>Diagnostic Vinted</strong>'+
    '<div>Recherches réussies : '+Number(d.successfulQueries||0)+' / '+Number(d.queries||0)+'</div>'+
    '<div>Annonces reçues : '+Number(d.searchReturned||0)+' · Annonces uniques : '+Number(d.uniqueReceived||0)+'</div>'+
    '<div>Écartées — identité : '+Number(d.identityRejected||0)+' · référence : '+Number(d.referenceRejected||0)+'</div>'+
    '<div>Écartées — devise : '+Number(d.currency||0)+' · prix : '+Number(d.price||0)+'</div>'+
    '<div>Écartées — sticker : '+Number(d.sticker||0)+' · mots exclus : '+Number(d.excludedKeyword||0)+' · lots : '+Number(d.lot||0)+'</div>'+
    '<div>Retenues avant IQR : '+Number(d.retainedBeforeIqr||0)+' · écartées par IQR : '+Number(d.excludedByIqr||0)+'</div>'+
    (d.errors?.length?'<small>'+escapeHtml(d.errors.join(" · "))+'</small>':'')+'</div>':'<div class="collection-quote-diagnostic">Diagnostic Vinted indisponible : '+escapeHtml(results[2].reason?.message||"réponse non disponible")+'</div>';
  const breakdownHtml=quotes.length?'<div class="collection-quote-diagnostic"><strong>Détail des cotes intégrées</strong>'+
    quotes.map(q=>'<div>'+escapeHtml(q.label)+' : '+escapeHtml(q.display)+' · '+Number(q.count)+' annonce(s)</div>').join("")+'</div>':'';
  const warningHtml=warnings.length?'<div class="collection-quote-diagnostic"><strong>À signaler</strong>'+
    warnings.map(w=>'<div>'+escapeHtml(w)+'</div>').join("")+'</div>':'';
  output.innerHTML='<div class="collection-quote-card"><div class="collection-quote-total"><span>Cote moyenne</span><strong>'+
    (average===null?"Indisponible":formatEbayPrice(average,"EUR"))+'</strong></div>'+
    (stickers.length?'<small class="field-help">Filtre strict : '+escapeHtml(stickerTerms.join(" + "))+'</small>':'')+
    breakdownHtml+warningHtml+diagnosticHtml+'</div>';
  return average===null ? null : { average, quotes };
}

// Un seul bouton lance simultanément les recherches eBay, Leboncoin et Vinted.
async function fetchEbayQuotes(query) {
  const endpoint = new URL("/multi-search", EBAY_WORKER_URL);
  // Même requête pour eBay France, US et Europe : « Pop » + mots-clés.
  // On la reconstruit ici explicitement pour ne pas dépendre du filtre Vinted.
  const ebayQuery = normalizeQueryTerms(quoteSearchText());
  endpoint.searchParams.set("q", ebayQuery);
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
  ebayFranceResults.innerHTML = renderEbayMarketCard("eBay", "🇫🇷", markets.EBAY_FR, "EUR", selectedQuoteStickers);
  ebayApiResults.innerHTML = `<div class="ebay-quote-results-list">
    ${renderEbayMarketCard("eBay US", "🇺🇸", markets.EBAY_US, "USD", selectedQuoteStickers)}
    ${renderEbayMarketCard("eBay EU", "🇪🇺", europe, "EUR", selectedQuoteStickers)}
  </div>`;
  ebayApiStatus.textContent = "Calcul des cotes eBay terminé. La France est incluse dans la cote européenne.";
}

async function fetchLeboncoinQuote(query) {
  const endpoint = new URL("/search", LEBONCOIN_WORKER_URL);
  endpoint.searchParams.set("q", query);
  const response = await fetch(endpoint.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
  const stats = getLeboncoinStats(data, selectedQuoteStickers);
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
  clearQuoteSearchButton.disabled = true;
  quoteApiButton.textContent = "Calcul des cotes en cours…";
  ebayApiStatus.textContent = "Recherche eBay France, États-Unis et Europe…";
  leboncoinApiStatus.textContent = "Recherche Leboncoin…";
  vintedApiStatus.textContent = "Recherche Vinted France…";
  ebayFranceResults.innerHTML = "";
  ebayApiResults.innerHTML = "";
  leboncoinApiResults.innerHTML = "";
  vintedApiResults.innerHTML = "";
  whatnotApiResults.innerHTML = "";
  whatnotUsdApiResults.innerHTML = "";

  // Les fournisseurs sont interrogés en parallèle : une panne de l'un
  // n'empêche pas d'afficher les résultats des autres.
  const [ebayResult, leboncoinResult, vintedResult, whatnotResult] = await Promise.allSettled([
    fetchEbayQuotes(query),
    fetchLeboncoinQuote(query),
    fetchVintedQuote(quoteVintedSearchText().trim()),
    fetchWhatnotQuote(quoteVintedSearchText().trim())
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
  if (whatnotResult.status === "rejected") {
    const errorCard = `<div class="ebay-quote-result whatnot-quote-result"><div class="ebay-quote-main"><span class="muted">Whatnot</span><strong>—</strong><span class="muted">Erreur : ${escapeHtml(whatnotResult.reason?.message || whatnotResult.reason)}</span></div></div>`;
    whatnotApiResults.innerHTML = errorCard;
    whatnotUsdApiResults.innerHTML = errorCard;
  }
  quoteApiButton.disabled = false;
  clearQuoteSearchButton.disabled = false;
  quoteApiButton.textContent = "Calculer les cotes";
});

clearQuoteSearchButton.addEventListener('click', () => {
  quoteQuery.value = '';
  selectedQuoteStickers = [];
  document.getElementById("quoteStickerQuery").value = "";
  renderQuoteStickerPicker();
  photoGenericSearch = false;
  selectedPhoto = null;
  photoInput.value = '';
  cameraInput.value = '';
  setSelectedPhoto(null);
  photoStatus.textContent = '';
  updateQuoteLinks();

  // Effacer aussi toutes les cotes et les messages du calcul précédent.
  ebayFranceResults.innerHTML = '';
  ebayApiResults.innerHTML = '';
  leboncoinApiResults.innerHTML = '';
  vintedApiResults.innerHTML = '';
  whatnotApiResults.innerHTML = '';
  whatnotUsdApiResults.innerHTML = '';
  ebayApiStatus.textContent = 'Lance le calcul pour afficher les cotes eBay.';
  leboncoinApiStatus.textContent = 'Lance le calcul pour afficher la cote Leboncoin.';
  vintedApiStatus.textContent = 'La cote Vinted utilise les prix affichés par les vendeurs, sans frais acheteur ni livraison.';
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js?v=20261227-push-ready", { updateViaCache: "none" }).then(registration => registration.update()).catch(() => {});
render();
// Ne pas écraser les recherches synchronisées sur le compte avec une recherche
// de démarrage si le stockage local doit être récupéré. La synchronisation reprend
// normalement après la prochaine modification volontaire de l'utilisateur.

});
