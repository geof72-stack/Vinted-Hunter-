const STORAGE_KEY = "vinted-hunter-searches-v1";
const starter = [{
  id: crypto.randomUUID(),
  keywords: "Funko Pop",
  brands: [],
  minPrice: 0,
  maxPrice: 30,
  excluded: ["endommagé", "sans boîte"],
  enabled: true
}];

let searches = load();
const list = document.getElementById("searchList");
const editor = document.getElementById("editor");
const form = document.getElementById("searchForm");

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(saved)) return starter;
    // Migration douce : les anciennes recherches gardent leurs critères.
    return saved.map(item => ({
      ...item,
      brands: Array.isArray(item.brands) ? item.brands : [],
      minPrice: Number(item.minPrice) || 0,
      excluded: Array.isArray(item.excluded) ? item.excluded : [],
      enabled: item.enabled !== false
    }));
  } catch {
    return starter;
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(searches));
  render();
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function euro(value) {
  return Number(value || 0).toLocaleString("fr-FR", {maximumFractionDigits: 2});
}
function priceLabel(item) {
  const min = Number(item.minPrice) || 0;
  const max = Number(item.maxPrice) || 0;
  if (min > 0 && max > 0) return `${euro(min)}–${euro(max)} €`;
  if (min > 0) return `≥ ${euro(min)} €`;
  return `≤ ${euro(max)} €`;
}
function vintedUrl(item) {
  const url = new URL("https://www.vinted.fr/catalog");
  url.searchParams.set("search_text", item.keywords);
  const min = Number(item.minPrice);
  const max = Number(item.maxPrice);
  if (Number.isFinite(min) && min > 0) url.searchParams.set("price_from", String(min));
  if (Number.isFinite(max) && max > 0) url.searchParams.set("price_to", String(max));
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

  list.innerHTML = searches.map(item => `
    <article class="search-card">
      <div class="card-top">
        <div class="card-main"><p class="card-title">${escapeHtml(item.keywords)}</p><span class="status ${item.enabled ? '' : 'off'}">${item.enabled ? '● ACTIVE' : '● EN PAUSE'}</span></div>
        <div class="price">${priceLabel(item)}</div>
      </div>
      ${(item.brands || []).length ? `<div class="chips">${item.brands.map(brand => `<span class="chip">Marque : ${escapeHtml(brand)}</span>`).join("")}</div>` : ''}
      ${(item.excluded || []).length ? `<div class="chips">${item.excluded.map(word => `<span class="chip">− ${escapeHtml(word)}</span>`).join("")}</div>` : '<p class="muted no-exclusions">Aucun mot exclu</p>'}
      <div class="card-actions">
        <a class="open-link ${item.enabled ? '' : 'disabled-link'}" href="${vintedUrl(item)}" target="_blank" rel="noopener">Voir les résultats Vinted ↗</a>
        <button class="edit-btn" type="button" data-edit="${escapeHtml(item.id)}">Modifier</button>
      </div>
      <p class="card-hint">La fourchette de prix est transmise à Vinted. Les marques sont mémorisées ici : sélectionne-les aussi dans le filtre « Marque » sur Vinted. Vérifie les exclusions sur les résultats.</p>
    </article>`).join("");

  list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => edit(button.dataset.edit)));
}
function edit(id) {
  const item = searches.find(search => search.id === id);
  if (!item) return;
  document.getElementById("formTitle").textContent = "Modifier la recherche";
  document.getElementById("searchId").value = item.id;
  document.getElementById("keywords").value = item.keywords;
  document.getElementById("brands").value = (item.brands || []).join(", ");
  document.getElementById("minPrice").value = item.minPrice || 0;
  document.getElementById("maxPrice").value = item.maxPrice;
  document.getElementById("excluded").value = (item.excluded || []).join(", ");
  document.getElementById("enabled").checked = item.enabled;
  document.getElementById("deleteBtn").hidden = false;
  editor.showModal();
}
document.getElementById("addBtn").addEventListener("click", () => {
  form.reset();
  document.getElementById("formTitle").textContent = "Nouvelle recherche";
  document.getElementById("searchId").value = "";
  document.getElementById("minPrice").value = "0";
  document.getElementById("maxPrice").value = "30";
  document.getElementById("enabled").checked = true;
  document.getElementById("deleteBtn").hidden = true;
  editor.showModal();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("searchId").value;
  const minPrice = Number(document.getElementById("minPrice").value) || 0;
  const maxPrice = Number(document.getElementById("maxPrice").value);
  if (maxPrice > 0 && minPrice > maxPrice) {
    alert("Le prix minimum ne peut pas dépasser le prix maximum.");
    return;
  }
  const item = {
    id: id || crypto.randomUUID(),
    keywords: document.getElementById("keywords").value.trim(),
    brands: document.getElementById("brands").value.split(",").map(brand => brand.trim()).filter(Boolean),
    minPrice,
    maxPrice,
    excluded: document.getElementById("excluded").value.split(",").map(word => word.trim()).filter(Boolean),
    enabled: document.getElementById("enabled").checked
  };
  if (id) searches = searches.map(search => search.id === id ? item : search);
  else searches.unshift(item);
  save();
  editor.close();
});
document.getElementById("deleteBtn").addEventListener("click", () => {
  const id = document.getElementById("searchId").value;
  if (id && confirm("Supprimer cette recherche ?")) {
    searches = searches.filter(search => search.id !== id);
    save();
    editor.close();
  }
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
render();
