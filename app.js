const STORAGE_KEY = "vinted-hunter-searches-v1";
const starter = [{
  id: crypto.randomUUID(),
  keywords: "Funko Pop",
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
    return Array.isArray(saved) ? saved : starter;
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
function vintedUrl(item) {
  const url = new URL("https://www.vinted.fr/catalog");
  url.searchParams.set("search_text", item.keywords);
  if (Number.isFinite(Number(item.maxPrice)) && Number(item.maxPrice) > 0) {
    url.searchParams.set("price_to", String(item.maxPrice));
  }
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
        <div class="price">≤ ${euro(item.maxPrice)} €</div>
      </div>
      ${(item.excluded || []).length ? `<div class="chips">${item.excluded.map(word => `<span class="chip">− ${escapeHtml(word)}</span>`).join("")}</div>` : '<p class="muted no-exclusions">Aucun mot exclu</p>'}
      <div class="card-actions">
        <a class="open-link ${item.enabled ? '' : 'disabled-link'}" href="${vintedUrl(item)}" target="_blank" rel="noopener">Voir les résultats Vinted ↗</a>
        <button class="edit-btn" type="button" data-edit="${escapeHtml(item.id)}">Modifier</button>
      </div>
      <p class="card-hint">Le mot-clé et le prix maximum sont transmis à Vinted. Vérifie les exclusions sur les résultats.</p>
    </article>`).join("");

  list.querySelectorAll("[data-edit]").forEach(button => button.addEventListener("click", () => edit(button.dataset.edit)));
}
function edit(id) {
  const item = searches.find(search => search.id === id);
  if (!item) return;
  document.getElementById("formTitle").textContent = "Modifier la recherche";
  document.getElementById("searchId").value = item.id;
  document.getElementById("keywords").value = item.keywords;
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
  document.getElementById("maxPrice").value = "30";
  document.getElementById("enabled").checked = true;
  document.getElementById("deleteBtn").hidden = true;
  editor.showModal();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.getElementById("searchId").value;
  const item = {
    id: id || crypto.randomUUID(),
    keywords: document.getElementById("keywords").value.trim(),
    maxPrice: Number(document.getElementById("maxPrice").value),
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
