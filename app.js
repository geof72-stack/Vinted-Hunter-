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
  // Vinted attend ici les espaces sous forme de « + ».
  const searchText = encodeURIComponent(vintedSearchTerms(terms)).replace(/%20/g, "+");
  const params = [`search_text=${searchText}`, "order=newest_first"];
  if (Number.isFinite(Number(minPrice)) && Number(minPrice) > 0) params.push(`price_from=${encodeURIComponent(String(Number(minPrice)))}`);
  if (Number.isFinite(Number(maxPrice)) && Number(maxPrice) > 0) params.push(`price_to=${encodeURIComponent(String(Number(maxPrice)))}`);
  for (const id of brandIds) params.push(`brand_ids%5B%5D=${encodeURIComponent(String(id))}`);
  return `https://www.vinted.fr/catalog?${params.join("&")}`;
}
function vintedUrl(item) {
  const selectedIds = new Set();
  (item.brands || []).forEach(brand => {
    if (brand.id && /^\d+$/.test(String(brand.id))) {
      const id = String(brand.id);
      if (BRAND_GROUPS.funko.includes(id)) BRAND_GROUPS.funko.forEach(groupId => selectedIds.add(groupId));
      else selectedIds.add(id);
    }
  });
  return vintedQueryUrl(item.keywords, Number(item.minPrice), Number(item.maxPrice), [...selectedIds]);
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
      ${brands.length ? `<div class="chips">${brands.map(b => `<span class="chip">Marque : ${escapeHtml(b.name)}${b.id ? '' : ' (ID à renseigner)'}</span>`).join('')}</div>` : ''}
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

// Recherche Cotes : liens directs et relevés de prix conservés localement.
const QUOTE_KEY = "vinted-hunter-price-observations-v1";
let quoteObservations = [];
try { quoteObservations = JSON.parse(localStorage.getItem(QUOTE_KEY) || "[]"); if (!Array.isArray(quoteObservations)) quoteObservations = []; } catch { quoteObservations = []; }
const quoteQuery = document.getElementById("quoteQuery");
document.getElementById('takeQuotePhoto').addEventListener('click', () => document.getElementById('quotePhotoCamera').click());
document.getElementById('chooseQuotePhoto').addEventListener('click', () => document.getElementById('quotePhotoLibrary').click());
function quoteSearchText() {
  const selected = [...document.querySelectorAll('#quoteBrandOptions input:checked')].map(input => input.value);
  return vintedSearchTerms([...new Set(selected), quoteQuery.value].filter(Boolean).join(' '));
}
function updateQuoteLinks() {
  const q = quoteSearchText();
  const query = normalizeQueryTerms(q);
  const vintedHref = vintedQueryUrl(query);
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
document.querySelectorAll('#quoteBrandOptions input').forEach(input => input.addEventListener('change', updateQuoteLinks));
updateQuoteLinks();

// Recherche eBay via le Worker Cloudflare : les identifiants restent côté serveur.
const EBAY_WORKER_URL = "https://cotepop-ebay.geoffray72-belliot.workers.dev";
const ebayApiButton = document.getElementById("searchEbayApi");
const ebayApiStatus = document.getElementById("ebayApiStatus");
const ebayApiResults = document.getElementById("ebayApiResults");

function euroEbay(value) {
  return Number(value).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

function renderEbayQuote(items, total = 0) {
  // La cote est calculée uniquement sur les annonces avec un prix en euros.
  const prices = items
    .filter(item => item && item.price != null && (!item.currency || item.currency === "EUR"))
    .map(item => Number(String(item.price).replace(",", ".")))
    .filter(price => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);

  if (!prices.length) {
    ebayApiResults.innerHTML = '<p class="field-help">Aucun prix exploitable trouvé dans les annonces eBay.</p>';
    return;
  }

  const mean = prices.reduce((sum, price) => sum + price, 0) / prices.length;
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2
    ? prices[middle]
    : (prices[middle - 1] + prices[middle]) / 2;

  ebayApiResults.innerHTML = `
    <div class="ebay-quote-result">
      <div class="ebay-quote-main">
        <span class="muted">Cote moyenne eBay</span>
        <strong>${euroEbay(mean)}</strong>
        <span class="muted">${prices.length} annonce(s) avec prix analysée(s)</span>
      </div>
      <div class="ebay-quote-grid">
        <div class="quote-stat"><span class="muted">Prix médian</span><strong>${euroEbay(median)}</strong></div>
        <div class="quote-stat"><span class="muted">Prix minimum</span><strong>${euroEbay(prices[0])}</strong></div>
        <div class="quote-stat"><span class="muted">Prix maximum</span><strong>${euroEbay(prices[prices.length - 1])}</strong></div>
        <div class="quote-stat"><span class="muted">Résultats eBay</span><strong>${Number(total).toLocaleString("fr-FR")}</strong></div>
      </div>
      <p class="field-help">Estimation basée sur les annonces actuellement en vente, et non sur les ventes terminées. Les frais de livraison et l’état des objets ne sont pas déduits.</p>
    </div>`;
}

ebayApiButton.addEventListener("click", async () => {
  const query = quoteSearchText().trim();
  if (!query) {
    ebayApiStatus.textContent = "Saisis un mot-clé ou sélectionne une marque avant de calculer la cote.";
    return;
  }

  ebayApiButton.disabled = true;
  ebayApiStatus.textContent = "Calcul de la cote à partir des annonces eBay…";
  ebayApiResults.innerHTML = "";

  try {
    const endpoint = new URL("/search", EBAY_WORKER_URL);
    endpoint.searchParams.set("q", query);
    endpoint.searchParams.set("limit", "50");
    const response = await fetch(endpoint.toString(), {
      headers: { "Accept": "application/json" }
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.details || data.error || `Erreur HTTP ${response.status}`);
    }

    renderEbayQuote(data.items || [], data.total || 0);
    const usable = (data.items || []).filter(item => item && item.price != null && (!item.currency || item.currency === "EUR")).length;
    ebayApiStatus.textContent = `Cote calculée pour « ${query} » : ${usable} prix eBay analysé(s) sur ${data.total || 0} résultat(s) annoncés.`;
  } catch (error) {
    ebayApiStatus.textContent = `Le calcul de la cote eBay a échoué : ${error.message}. Vérifie le Worker et ses identifiants eBay.`;
  } finally {
    ebayApiButton.disabled = false;
  }
});

function clearQuotePhoto() {
  const cameraInput = document.getElementById('quotePhotoCamera'); const libraryInput = document.getElementById('quotePhotoLibrary'); const preview = document.getElementById('quotePreview');
  cameraInput.value = ''; libraryInput.value = ''; preview.removeAttribute('src'); preview.hidden = true;
}
document.getElementById('clearQuotePhoto').addEventListener('click', clearQuotePhoto);
document.getElementById('clearQuoteSearch').addEventListener('click', () => {
  clearQuotePhoto(); quoteQuery.value = '';
  document.querySelectorAll('#quoteBrandOptions input').forEach(input => input.checked = false);
  updateQuoteLinks();
});
function handleQuotePhotoChange(event) {
  const file = event.target.files && event.target.files[0]; const preview = document.getElementById("quotePreview");
  if (!file) { preview.hidden = true; preview.removeAttribute("src"); return; }
  if (!file.type.startsWith("image/")) { alert("Choisis une image."); event.target.value = ""; return; }
  const reader = new FileReader(); reader.onload = () => { preview.src = reader.result; preview.hidden = false; }; reader.readAsDataURL(file);
}
document.getElementById('quotePhotoCamera').addEventListener('change', handleQuotePhotoChange);
document.getElementById('quotePhotoLibrary').addEventListener('change', handleQuotePhotoChange);
function euroQuote(n) { return Number(n).toLocaleString("fr-FR", {style:"currency",currency:"EUR"}); }
function renderQuoteObservations() {
  const groups = ["Vinted","eBay en cours","eBay vendues","Leboncoin"];
  const stats = groups.map(group => { const vals = quoteObservations.filter(x => x.platform === group).map(x => Number(x.price)).filter(Number.isFinite); const avg = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null; return `<div class="quote-stat"><span class="muted">${group}</span><strong>${avg === null ? "—" : euroQuote(avg)}</strong><span class="muted">${vals.length} prix relevé(s)</span></div>`; }).join("");
  document.getElementById("quoteStats").innerHTML = stats;
  document.getElementById("quoteRows").innerHTML = quoteObservations.map((x,i)=>`<div class="quote-row"><span>${escapeHtml(x.platform)}</span><strong>${euroQuote(x.price)}</strong><button type="button" data-quote-remove="${i}" aria-label="Supprimer">×</button></div>`).join("");
  document.querySelectorAll("[data-quote-remove]").forEach(btn=>btn.addEventListener("click",()=>{quoteObservations.splice(Number(btn.dataset.quoteRemove),1); saveQuoteObservations();}));
}
function saveQuoteObservations(){localStorage.setItem(QUOTE_KEY,JSON.stringify(quoteObservations));renderQuoteObservations();}
document.getElementById("addQuotePrice").addEventListener("click",()=>{const price=Number(document.getElementById("quotePrice").value);if(!Number.isFinite(price)||price<=0){alert("Indique un prix supérieur à zéro.");return;}quoteObservations.unshift({platform:document.getElementById("quotePlatform").value,price});document.getElementById("quotePrice").value="";saveQuoteObservations();});
document.getElementById("clearQuotes").addEventListener("click",()=>{if(confirm("Effacer tous les prix relevés ?")){quoteObservations=[];saveQuoteObservations();}});
renderQuoteObservations();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(() => {});
render();
