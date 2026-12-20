const STORAGE_KEY = "vinted-hunter-searches-v1";
const VERIFIED_BRANDS = [
  { name: "Funko", id: "295656" },
  { name: "Funko Pop", id: "15436642" },
  { name: "Pokémon", id: "191646" }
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
      brands: Array.isArray(item.brands) ? item.brands.map(normalizeBrand).filter(Boolean) : [],
      minPrice: Number(item.minPrice) || 0,
      excluded: Array.isArray(item.excluded) ? item.excluded : [],
      enabled: item.enabled !== false
    }));
  } catch { return starter; }
}
function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(searches)); render(); }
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
    .map(value => String(value).trim()).filter(Boolean);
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

function vintedUrl(item) {
  const url = new URL("https://www.vinted.fr/catalog");
  url.searchParams.set("search_text", item.keywords);
  url.searchParams.set("order", "newest_first");
  const min = Number(item.minPrice), max = Number(item.maxPrice);
  if (Number.isFinite(min) && min > 0) url.searchParams.set("price_from", String(min));
  if (Number.isFinite(max) && max > 0) url.searchParams.set("price_to", String(max));
  const selectedIds = new Set();
  (item.brands || []).forEach(brand => {
    if (brand.id && /^\d+$/.test(String(brand.id))) {
      const id = String(brand.id);
      if (BRAND_GROUPS.funko.includes(id)) BRAND_GROUPS.funko.forEach(groupId => selectedIds.add(groupId));
      else selectedIds.add(id);
    }
  });
  selectedIds.forEach(id => url.searchParams.append("brand_ids[]", id));
  return url.toString();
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
    const unknown = brands.filter(b => !b.id);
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
      <p class="card-hint">${unknown.length ? 'Certaines marques sans identifiant ne sont pas transmises à Vinted. Modifie la recherche pour ajouter leur ID. ' : ''}Vinted : mots-clés, marques et prix. eBay et Leboncoin : mots-clés + marques et fourchette de prix ; eBay affiche les nouveautés en premier ; vérifie le tri et les filtres sur le site. Les mots exclus restent à vérifier manuellement.</p>
    </article>`;
  }).join("");
  list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => edit(button.dataset.edit)));
}
function renderBrandSelection() {
  document.querySelectorAll("#brandOptions input[type=checkbox]").forEach(box => {
    box.checked = selectedBrands.some(b => b.id === box.value);
  });
  const custom = selectedBrands.filter(b => !VERIFIED_BRANDS.some(v => v.id === b.id));
  document.getElementById("customBrandList").innerHTML = custom.map((b, i) => `<span class="chip custom-chip">${escapeHtml(b.name)} · ID ${escapeHtml(b.id || 'manquant')} <button type="button" data-remove-brand="${i}" aria-label="Retirer ${escapeHtml(b.name)}">×</button></span>`).join("");
  document.querySelectorAll("[data-remove-brand]").forEach(btn => btn.addEventListener("click", () => {
    const customs = selectedBrands.filter(b => !VERIFIED_BRANDS.some(v => v.id === b.id));
    const remove = customs[Number(btn.dataset.removeBrand)];
    selectedBrands = selectedBrands.filter(b => b !== remove);
    renderBrandSelection();
  }));
}
function edit(id) {
  const item = searches.find(search => search.id === id); if (!item) return;
  document.getElementById("formTitle").textContent = "Modifier la recherche";
  document.getElementById("searchId").value = item.id;
  document.getElementById("keywords").value = item.keywords;
  selectedBrands = (item.brands || []).map(normalizeBrand).filter(Boolean);
  renderBrandSelection();
  document.getElementById("customBrandName").value = "";
  document.getElementById("customBrandId").value = "";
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
document.getElementById("addBrandBtn").addEventListener("click", () => {
  const name = document.getElementById("customBrandName").value.trim();
  const id = document.getElementById("customBrandId").value.trim();
  if (!name || !/^\d+$/.test(id)) { alert("Indique le nom de la marque et son identifiant numérique Vinted."); return; }
  if (selectedBrands.some(b => b.id === id)) { alert("Cette marque est déjà sélectionnée."); return; }
  selectedBrands.push({name, id});
  document.getElementById("customBrandName").value = "";
  document.getElementById("customBrandId").value = "";
  renderBrandSelection();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("searchId").value;
  const minPrice = Number(document.getElementById("minPrice").value) || 0;
  const maxPrice = Number(document.getElementById("maxPrice").value);
  if (maxPrice > 0 && minPrice > maxPrice) { alert("Le prix minimum ne peut pas dépasser le prix maximum."); return; }
  const item = {
    id: id || crypto.randomUUID(), keywords: document.getElementById("keywords").value.trim(),
    brands: selectedBrands.map(b => ({name:b.name, id:b.id})), minPrice, maxPrice,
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
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(() => {});
render();
