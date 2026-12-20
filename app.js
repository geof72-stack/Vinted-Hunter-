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

function load(){
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : starter;
  } catch { return starter; }
}
function save(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(searches)); render(); }
function escapeHtml(value){
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function vintedUrl(item){
  // Ouvre la recherche Vinted par mots-clés. Vérifier/ajuster le filtre de prix sur Vinted.
  return "https://www.vinted.fr/catalog?search_text=" + encodeURIComponent(item.keywords);
}
function render(){
  const active = searches.filter(x=>x.enabled);
  document.getElementById("activeCount").textContent = active.length;
  const max = searches.length ? Math.max(...searches.map(x=>Number(x.maxPrice)||0)) : 0;
  document.getElementById("maxBudget").textContent = max.toLocaleString("fr-FR")+" €";
  if(!searches.length){ list.innerHTML='<div class="empty">Aucune recherche enregistrée.<br>Ajoute ta première recherche.</div>'; return; }
  list.innerHTML = searches.map(item => `
    <article class="search-card">
      <div class="card-top">
        <div><p class="card-title">${escapeHtml(item.keywords)}</p><span class="status ${item.enabled?'':'off'}">${item.enabled?'● ACTIVE':'● EN PAUSE'}</span></div>
        <div class="price">≤ ${Number(item.maxPrice).toLocaleString("fr-FR")} €</div>
      </div>
      <div class="chips">
        ${(item.excluded||[]).map(word=>`<span class="chip">− ${escapeHtml(word)}</span>`).join("")}
      </div>
      <div class="card-actions">
        <a class="open-link" href="${vintedUrl(item)}" target="_blank" rel="noopener">Ouvrir sur Vinted ↗</a>
        <button class="edit-btn" data-edit="${item.id}">Modifier</button>
      </div>
    </article>`).join("");
  list.querySelectorAll("[data-edit]").forEach(btn=>btn.addEventListener("click",()=>edit(btn.dataset.edit)));
}
function edit(id){
  const item = searches.find(x=>x.id===id);
  if(!item) return;
  document.getElementById("formTitle").textContent="Modifier la recherche";
  document.getElementById("searchId").value=item.id;
  document.getElementById("keywords").value=item.keywords;
  document.getElementById("maxPrice").value=item.maxPrice;
  document.getElementById("excluded").value=(item.excluded||[]).join(", ");
  document.getElementById("enabled").checked=item.enabled;
  document.getElementById("deleteBtn").hidden=false;
  editor.showModal();
}
document.getElementById("addBtn").addEventListener("click",()=>{
  form.reset();
  document.getElementById("formTitle").textContent="Nouvelle recherche";
  document.getElementById("searchId").value="";
  document.getElementById("maxPrice").value="30";
  document.getElementById("enabled").checked=true;
  document.getElementById("deleteBtn").hidden=true;
  editor.showModal();
});
form.addEventListener("submit",event=>{
  event.preventDefault();
  const id=document.getElementById("searchId").value;
  const item={
    id:id||crypto.randomUUID(),
    keywords:document.getElementById("keywords").value.trim(),
    maxPrice:Number(document.getElementById("maxPrice").value),
    excluded:document.getElementById("excluded").value.split(",").map(x=>x.trim()).filter(Boolean),
    enabled:document.getElementById("enabled").checked
  };
  if(id) searches=searches.map(x=>x.id===id?item:x); else searches.unshift(item);
  save(); editor.close();
});
document.getElementById("deleteBtn").addEventListener("click",()=>{
  const id=document.getElementById("searchId").value;
  if(id && confirm("Supprimer cette recherche ?")){ searches=searches.filter(x=>x.id!==id); save(); editor.close(); }
});
if("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
render();