const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return {};

  const workerOrigin = new URL(request.url).origin;
  const allowedOrigins = [env.APP_ORIGIN, workerOrigin].filter(Boolean);

  if (!allowedOrigins.includes(origin)) return null;

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function randomBytes(length = 32) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomId() {
  return crypto.randomUUID();
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64url(new Uint8Array(digest));
}

async function hashPassword(password, salt) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    key,
    256
  );

  return base64url(new Uint8Array(bits));
}

async function createPassword(password) {
  if (typeof password !== "string" || password.length < 12 || password.length > 200) {
    throw new Error("Le mot de passe doit contenir entre 12 et 200 caractères.");
  }

  const salt = base64url(randomBytes(16));
  const passwordHash = await hashPassword(password, salt);

  return { salt, passwordHash };
}

function validUsername(username) {
  return typeof username === "string" &&
    /^[a-zA-Z0-9._-]{3,30}$/.test(username);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function authenticate(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!match) return null;

  const tokenHash = await sha256(match[1]);
  const now = Math.floor(Date.now() / 1000);

  const session = await env.DB.prepare(`
    SELECT users.id, users.username, users.role, users.active,
           sessions.id AS session_id, sessions.expires_at
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
      AND sessions.expires_at > ?
      AND users.active = 1
  `).bind(tokenHash, now).first();

  if (!session) return null;
  return session;
}

async function requireAdmin(request, env) {
  const user = await authenticate(request, env);
  if (!user || user.role !== "admin") return null;
  return user;
}

async function setupAdmin(request, env, headers) {
  const body = await readJson(request);
  if (!body) return json({ error: "JSON invalide." }, 400, headers);

  if (!env.ADMIN_SETUP_KEY) {
    return json({ error: "Clé de configuration absente." }, 500, headers);
  }

  if (body.setupKey !== env.ADMIN_SETUP_KEY) {
    return json({ error: "Clé de configuration incorrecte." }, 403, headers);
  }

  const adminCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'admin'"
  ).first();

  if (adminCount.count > 0) {
    return json({ error: "Le compte administrateur est déjà configuré." }, 403, headers);
  }

  const username = body.username || "Bebel";
  const password = body.password;

  if (!validUsername(username)) {
    return json({ error: "Identifiant invalide." }, 400, headers);
  }

  const existing = await env.DB.prepare(
    "SELECT id FROM users WHERE username = ? COLLATE NOCASE"
  ).bind(username).first();

  if (existing) {
    return json({ error: "Cet identifiant existe déjà." }, 409, headers);
  }

  let credentials;
  try {
    credentials = await createPassword(password);
  } catch (error) {
    return json({ error: error.message }, 400, headers);
  }

  await env.DB.prepare(`
    INSERT INTO users
      (id, username, password_hash, password_salt, role, active, created_at)
    VALUES (?, ?, ?, ?, 'admin', 1, ?)
  `).bind(
    randomId(),
    username,
    credentials.passwordHash,
    credentials.salt,
    Math.floor(Date.now() / 1000)
  ).run();

  return json({ success: true, message: "Administrateur créé." }, 201, headers);
}

async function login(request, env, headers) {
  const body = await readJson(request);
  if (!body) return json({ error: "JSON invalide." }, 400, headers);

  const username = body.username;
  const password = body.password;

  if (typeof username !== "string" || typeof password !== "string") {
    return json({ error: "Identifiants manquants." }, 400, headers);
  }

  const user = await env.DB.prepare(`
    SELECT id, username, password_hash, password_salt, role, active
    FROM users
    WHERE username = ? COLLATE NOCASE
  `).bind(username).first();

  if (!user || !user.active) {
    return json({ error: "Identifiant ou mot de passe incorrect." }, 401, headers);
  }

  const passwordHash = await hashPassword(password, user.password_salt);

  if (passwordHash !== user.password_hash) {
    return json({ error: "Identifiant ou mot de passe incorrect." }, 401, headers);
  }

  const token = base64url(randomBytes(32));
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_DAYS * 24 * 60 * 60;

  await env.DB.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      id = excluded.id,
      token_hash = excluded.token_hash,
      expires_at = excluded.expires_at,
      created_at = excluded.created_at
  `).bind(randomId(), user.id, tokenHash, expiresAt, now).run();

  // Enregistre la dernière connexion réussie.
  await env.DB.prepare(
    "UPDATE users SET last_login_at = ? WHERE id = ?"
  ).bind(now, user.id).run();

  return json({
    success: true,
    token,
    expiresAt,
    user: {
      id: user.id,
      username: user.username,
      role: user.role
    }
  }, 200, headers);
}

// Synchronise le nombre de recherches enregistrées pour l'utilisateur connecté.
async function savePushSubscription(request, env, headers) {
  const user = await authenticate(request, env);
  if (!user) return json({ error: "Session invalide ou expirée." }, 401, headers);

  const body = await readJson(request);
  const subscription = body && body.subscription;
  const endpoint = String(subscription && subscription.endpoint || "");
  const keys = subscription && subscription.keys;
  if (!endpoint || endpoint.length > 2048 || !keys ||
      typeof keys.p256dh !== "string" || typeof keys.auth !== "string") {
    return json({ error: "Abonnement aux notifications invalide." }, 400, headers);
  }
  let parsed;
  try {
    parsed = new URL(endpoint);
    if (parsed.protocol !== "https:") throw new Error("https required");
  } catch (_) {
    return json({ error: "Adresse de notification invalide." }, 400, headers);
  }

  const serialized = JSON.stringify(subscription);
  if (serialized.length > 6000) return json({ error: "Abonnement trop volumineux." }, 400, headers);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(`
    INSERT INTO cotepop_push_subscriptions
      (id, user_id, endpoint, subscription_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      user_id = excluded.user_id,
      subscription_json = excluded.subscription_json,
      updated_at = excluded.updated_at
  `).bind(randomId(), user.id, endpoint, serialized, now, now).run();

  return json({ success: true }, 200, headers);
}

async function deletePushSubscription(request, env, headers) {
  const user = await authenticate(request, env);
  if (!user) return json({ error: "Session invalide ou expirée." }, 401, headers);
  const body = await readJson(request);
  const endpoint = String(body && body.endpoint || "");
  if (!endpoint || endpoint.length > 2048) {
    return json({ error: "Abonnement invalide." }, 400, headers);
  }
  await env.DB.prepare(
    "DELETE FROM cotepop_push_subscriptions WHERE user_id = ? AND endpoint = ?"
  ).bind(user.id, endpoint).run();
  return json({ success: true }, 200, headers);
}

async function getPushConfig(request, env, headers) {
  const user = await authenticate(request, env);
  if (!user) return json({ error: "Session invalide ou expirée." }, 401, headers);
  return json({ publicKey: env.VAPID_PUBLIC_KEY || null }, 200, headers);
}

async function saveActiveSearches(request, env, headers) {
  const user = await authenticate(request, env);
  if (!user) return json({ error: "Session invalide ou expirée." }, 401, headers);

  const body = await readJson(request);
  if (!body || !Array.isArray(body.searches) || body.searches.length > 3) {
    return json({ error: "3 recherches actives maximum sont autorisées." }, 400, headers);
  }

  const seenIds = new Set();
  const cleaned = [];
  for (const item of body.searches) {
    if (!item || typeof item !== "object" || item.enabled !== true) {
      return json({ error: "Recherche active invalide." }, 400, headers);
    }
    const id = String(item.id || "");
    const keywords = String(item.keywords || "").trim();
    const minPrice = Number(item.minPrice || 0);
    const maxPrice = Number(item.maxPrice || 0);
    if (!id || id.length > 80 || seenIds.has(id) || !keywords || keywords.length > 100 ||
        !Number.isFinite(minPrice) || minPrice < 0 ||
        !Number.isFinite(maxPrice) || maxPrice < 0 ||
        (maxPrice > 0 && minPrice > maxPrice)) {
      return json({ error: "Paramètres d'une recherche active invalides." }, 400, headers);
    }
    seenIds.add(id);
    cleaned.push({
      id,
      keywords,
      brands: Array.isArray(item.brands) ? item.brands.slice(0, 10) : [],
      stickers: Array.isArray(item.stickers) ? item.stickers.slice(0, 3) : [],
      minPrice,
      maxPrice,
      excluded: Array.isArray(item.excluded) ? item.excluded.slice(0, 20) : [],
      enabled: true
    });
  }

  const now = Math.floor(Date.now() / 1000);
  const statements = [];
  if (cleaned.length) {
    const placeholders = cleaned.map(() => "?").join(", ");
    statements.push(env.DB.prepare(
      "DELETE FROM cotepop_active_searches WHERE user_id = ? AND search_id NOT IN (" + placeholders + ")"
    ).bind(user.id, ...cleaned.map(item => item.id)));
  } else {
    statements.push(env.DB.prepare(
      "DELETE FROM cotepop_active_searches WHERE user_id = ?"
    ).bind(user.id));
  }

  for (const item of cleaned) {
    const payload = JSON.stringify(item);
    if (payload.length > 12000) {
      return json({ error: "Une recherche contient trop de paramètres." }, 400, headers);
    }
    statements.push(env.DB.prepare(`
      INSERT INTO cotepop_active_searches
        (user_id, search_id, payload_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, search_id) DO UPDATE SET
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `).bind(user.id, item.id, payload, now, now));
  }

  await env.DB.batch(statements);
  return json({ success: true, active_search_count: cleaned.length, max_active_searches: 3 }, 200, headers);
}

async function updateSearchCount(request, env, headers) {
  const user = await authenticate(request, env);
  if (!user) {
    return json({ error: "Session invalide ou expirée." }, 401, headers);
  }

  const body = await readJson(request);

  if (
    !body ||
    !Number.isSafeInteger(body.count) ||
    body.count < 0 ||
    body.count > 10000
  ) {
    return json({ error: "Nombre de recherches invalide." }, 400, headers);
  }

  await env.DB.prepare(
    "UPDATE users SET search_count = ? WHERE id = ?"
  ).bind(body.count, user.id).run();

  return json({
    success: true,
    search_count: body.count
  }, 200, headers);
}

async function createUser(request, env, headers) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "Accès refusé." }, 401, headers);

  const body = await readJson(request);
  if (!body) return json({ error: "JSON invalide." }, 400, headers);

  if (!validUsername(body.username)) {
    return json({ error: "Identifiant invalide (3 à 30 caractères)." }, 400, headers);
  }

  const existing = await env.DB.prepare(
    "SELECT id FROM users WHERE username = ? COLLATE NOCASE"
  ).bind(body.username).first();

  if (existing) {
    return json({ error: "Cet identifiant existe déjà." }, 409, headers);
  }

  let credentials;
  try {
    credentials = await createPassword(body.password);
  } catch (error) {
    return json({ error: error.message }, 400, headers);
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(`
    INSERT INTO users
      (id, username, password_hash, password_salt, role, active, created_at,
       last_login_at, search_count)
    VALUES (?, ?, ?, ?, 'user', 1, ?, NULL, 0)
  `).bind(
    randomId(),
    body.username,
    credentials.passwordHash,
    credentials.salt,
    now
  ).run();

  return json({ success: true, message: "Compte créé." }, 201, headers);
}

async function updateUser(request, env, id, headers) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "Accès refusé." }, 401, headers);

  const target = await env.DB.prepare(
    "SELECT id, role FROM users WHERE id = ?"
  ).bind(id).first();

  if (!target) return json({ error: "Compte introuvable." }, 404, headers);

  if (target.role === "admin") {
    return json({ error: "Le compte administrateur principal est protégé." }, 403, headers);
  }

  const body = await readJson(request);
  if (!body) return json({ error: "JSON invalide." }, 400, headers);

  if (typeof body.active === "boolean") {
    await env.DB.prepare(
      "UPDATE users SET active = ? WHERE id = ?"
    ).bind(body.active ? 1 : 0, id).run();

    if (!body.active) {
      await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    }
  }

  if (body.password !== undefined) {
    let credentials;
    try {
      credentials = await createPassword(body.password);
    } catch (error) {
      return json({ error: error.message }, 400, headers);
    }

    await env.DB.prepare(`
      UPDATE users
      SET password_hash = ?, password_salt = ?
      WHERE id = ?
    `).bind(credentials.passwordHash, credentials.salt, id).run();

    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
  }

  return json({ success: true, message: "Compte mis à jour." }, 200, headers);
}

async function deleteUser(request, env, id, headers) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "Accès refusé." }, 401, headers);

  const target = await env.DB.prepare(
    "SELECT id, role FROM users WHERE id = ?"
  ).bind(id).first();

  if (!target) return json({ error: "Compte introuvable." }, 404, headers);

  if (target.role === "admin") {
    return json({ error: "Le compte administrateur principal ne peut pas être supprimé." }, 403, headers);
  }

  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();

  return json({ success: true, message: "Compte supprimé." }, 200, headers);
}

function adminPage() {
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CotePop - Administration</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#10131c;color:#f5f6fa;font-family:Arial,sans-serif;padding:22px}
main{max-width:760px;margin:35px auto}
.panel{background:#1b2030;border:1px solid #30384d;border-radius:16px;padding:22px;margin-bottom:18px}
h1{font-size:27px;margin:0 0 8px}
h2{font-size:19px;margin:0 0 16px}
p{color:#aeb7ca;line-height:1.5}
input{display:block;width:100%;padding:14px;margin:10px 0;border-radius:9px;border:1px solid #414a60;background:#111725;color:white;font-size:16px}
button{border:0;border-radius:9px;padding:12px 16px;background:#7767f5;color:white;font-weight:bold;font-size:15px;cursor:pointer}
button:disabled{opacity:.5}
button.secondary{background:#354057}
button.danger{background:#b63c50}
button.success{background:#238a65}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.user{border-top:1px solid #343d51;padding:15px 0}
.user strong{display:block;font-size:16px;margin-bottom:5px}
.small{font-size:13px;color:#aeb7ca;line-height:1.6}
.hidden{display:none!important}
#message{padding:12px;border-radius:8px;margin:12px 0;background:#29334a;display:none}
#message.error{background:#542a36;color:#ffdce2}
#message.ok{background:#1d493d;color:#d4ffed}
header{margin-bottom:20px}
</style>
</head>
<body>
<main>
<header>
<h1>CotePop</h1>
<p>Administration des comptes</p>
</header>

<div id="message"></div>

<section class="panel hidden" id="setupPanel">
<h2>Configuration du compte administrateur</h2>
<p>Crée ton compte administrateur initial. L'identifiant proposé est Bebel.</p>
<form id="setupForm">
<input id="setupKey" type="password" placeholder="Clé ADMIN_SETUP_KEY" required autocomplete="off">
<input id="setupUsername" value="Bebel" placeholder="Identifiant" required>
<input id="setupPassword" type="password" placeholder="Mot de passe (12 caractères minimum)" minlength="12" required>
<button type="submit">Créer mon compte administrateur</button>
</form>
</section>

<section class="panel" id="loginPanel">
<h2>Connexion administrateur</h2>
<form id="loginForm">
<input id="loginUsername" value="Bebel" placeholder="Identifiant" autocomplete="username" required>
<input id="loginPassword" type="password" placeholder="Mot de passe" autocomplete="current-password" required>
<button type="submit">Se connecter</button>
</form>
</section>

<section class="hidden" id="dashboard">
<div class="panel">
<h2>Gestion des comptes</h2>
<p>Connecté en tant qu'administrateur : <strong id="adminName"></strong></p>
<button class="secondary" id="logoutButton">Déconnexion</button>
</div>

<div class="panel">
<h2>Créer un compte utilisateur</h2>
<form id="createForm">
<input id="newUsername" placeholder="Identifiant du nouvel utilisateur" required>
<input id="newPassword" type="password" placeholder="Mot de passe (12 caractères minimum)" minlength="12" required>
<button type="submit">Créer le compte</button>
</form>
</div>

<div class="panel">
<h2>Comptes existants</h2>
<div id="usersList">Chargement...</div>
</div>
</section>
</main>

<script>
(function(){
const $ = function(id){return document.getElementById(id)};
let token = sessionStorage.getItem("cotepop_admin_token") || "";

function message(text,error){
  $("message").textContent=text;
  $("message").className=error?"error":"ok";
  $("message").style.display="block";
}
function clearMessage(){
  $("message").style.display="none";
}
async function api(path,method,body){
  const headers={"Content-Type":"application/json"};
  if(token) headers.Authorization="Bearer "+token;
  const response=await fetch(path,{
    method:method||"GET",
    headers:headers,
    body:body?JSON.stringify(body):undefined
  });
  let data={};
  try{data=await response.json()}catch(e){}
  if(!response.ok) throw new Error(data.error||"Une erreur est survenue.");
  return data;
}
function showLogin(){
  $("loginPanel").classList.remove("hidden");
  $("dashboard").classList.add("hidden");
}
function showDashboard(user){
  $("loginPanel").classList.add("hidden");
  $("setupPanel").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  $("adminName").textContent=user.username;
  loadUsers();
}
async function checkSetup(){
  try{
    const status=await api("/admin/status");
    if(!status.hasAdmin){
      $("setupPanel").classList.remove("hidden");
      $("loginPanel").classList.add("hidden");
    }
  }catch(e){message(e.message,true)}
}
async function loadUsers(){
  try{
    const result=await api("/admin/users");
    const list=$("usersList");
    list.textContent="";

    if(!result.users.length){
      list.textContent="Aucun compte utilisateur.";
      return;
    }

    result.users.forEach(function(user){
      const item=document.createElement("div");
      item.className="user";

      const name=document.createElement("strong");
      name.textContent=user.username;
      item.appendChild(name);

      const info=document.createElement("div");
      info.className="small";
      info.textContent=(user.role==="admin"?"Administrateur":"Utilisateur")+" · "+(user.active?"Actif":"Désactivé");
      item.appendChild(info);

      const stats=document.createElement("div");
      stats.className="small";

      const lastLogin=user.last_login_at
        ? new Date(user.last_login_at*1000).toLocaleString("fr-FR")
        : "Jamais connecté";

      stats.textContent=
        "Dernière connexion : "+lastLogin+
        " · Recherches enregistrées : "+(user.search_count||0);

      item.appendChild(stats);

      if(user.role!=="admin"){
        const actions=document.createElement("div");
        actions.className="actions";

        const toggle=document.createElement("button");
        toggle.className=user.active?"secondary":"success";
        toggle.textContent=user.active?"Désactiver":"Activer";

        toggle.addEventListener("click",async function(){
          try{
            await api("/admin/users/"+encodeURIComponent(user.id),"PATCH",{active:!user.active});
            message("Compte mis à jour.");
            loadUsers();
          }catch(e){message(e.message,true)}
        });
        actions.appendChild(toggle);

        const password=document.createElement("button");
        password.className="secondary";
        password.textContent="Changer le mot de passe";

        password.addEventListener("click",async function(){
          const value=prompt("Nouveau mot de passe (12 caractères minimum) :");
          if(value===null)return;
          try{
            await api("/admin/users/"+encodeURIComponent(user.id),"PATCH",{password:value});
            message("Mot de passe modifié.");
          }catch(e){message(e.message,true)}
        });
        actions.appendChild(password);

        const remove=document.createElement("button");
        remove.className="danger";
        remove.textContent="Supprimer";

        remove.addEventListener("click",async function(){
          if(!confirm("Supprimer définitivement le compte "+user.username+" ?"))return;
          try{
            await api("/admin/users/"+encodeURIComponent(user.id),"DELETE");
            message("Compte supprimé.");
            loadUsers();
          }catch(e){message(e.message,true)}
        });
        actions.appendChild(remove);
        item.appendChild(actions);
      }

      list.appendChild(item);
    });
  }catch(e){
    message(e.message,true);
    if(e.message==="Accès refusé."){
      token="";
      sessionStorage.removeItem("cotepop_admin_token");
      showLogin();
    }
  }
}

$("setupForm").addEventListener("submit",async function(event){
  event.preventDefault();
  clearMessage();

  try{
    await api("/setup-admin","POST",{
      setupKey:$("setupKey").value,
      username:$("setupUsername").value,
      password:$("setupPassword").value
    });

    $("loginUsername").value=$("setupUsername").value;
    $("loginPassword").value=$("setupPassword").value;
    $("setupForm").reset();
    $("setupPanel").classList.add("hidden");

    await doLogin($("loginUsername").value,$("loginPassword").value);
  }catch(e){message(e.message,true)}
});

async function doLogin(username,password){
  const result=await api("/login","POST",{username:username,password:password});
  token=result.token;
  sessionStorage.setItem("cotepop_admin_token",token);

  const me=await api("/me");

  if(!me.user||me.user.role!=="admin"){
    token="";
    sessionStorage.removeItem("cotepop_admin_token");
    throw new Error("Ce compte n'a pas les droits administrateur.");
  }

  showDashboard(me.user);
  message("Connexion réussie.");
}

$("loginForm").addEventListener("submit",async function(event){
  event.preventDefault();
  clearMessage();

  try{
    await doLogin($("loginUsername").value,$("loginPassword").value);
  }catch(e){message(e.message,true)}
});

$("createForm").addEventListener("submit",async function(event){
  event.preventDefault();

  try{
    await api("/admin/users","POST",{
      username:$("newUsername").value,
      password:$("newPassword").value
    });

    $("createForm").reset();
    message("Nouveau compte créé.");
    loadUsers();
  }catch(e){message(e.message,true)}
});

$("logoutButton").addEventListener("click",async function(){
  try{await api("/logout","POST")}catch(e){}

  token="";
  sessionStorage.removeItem("cotepop_admin_token");
  $("dashboard").classList.add("hidden");
  showLogin();
  message("Déconnexion effectuée.");
});

async function start(){
  if(token){
    try{
      const me=await api("/me");
      if(me.user&&me.user.role==="admin"){
        showDashboard(me.user);
        return;
      }
    }catch(e){}

    token="";
    sessionStorage.removeItem("cotepop_admin_token");
  }

  showLogin();
  await checkSetup();
}

start();
})();
</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer"
    }
  });
}

// ==========================================
// TABLEAU DE CONSOMMATION API (ADMIN UNIQUEMENT)
// Aucune donnée n'est enregistrée en D1.
// ==========================================

async function fetchUsageProvider(url, headers, providerName = "Fournisseur") {
  try {
    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12000),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const requestId = response.headers.get("x-request-id") ||
        response.headers.get("cf-ray") || "";
      return {
        available: false,
        error: response.status === 401 ? "Clé API invalide (HTTP 401)." :
          response.status === 403 ? "Accès refusé par le fournisseur (HTTP 403)." :
          response.status === 429 ? "Limite de consultation atteinte (HTTP 429), réessaie plus tard." :
          providerName + " a répondu avec HTTP " + response.status +
            (requestId ? " — référence " + requestId : "") + "."
      };
    }
    return { available: true, data };
  } catch (error) {
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    const detail = error?.name ? " (" + error.name + ")" : "";
    return {
      available: false,
      error: isTimeout
        ? providerName + " : délai de réponse dépassé après 12 secondes."
        : providerName + " : erreur réseau" + detail +
          (error?.message ? " — " + String(error.message).slice(0, 140) : "") + "."
    };
  }
}

async function getAdminApiUsage(request, env, headers) {
  const admin = await requireAdmin(request, env);
  if (!admin) return json({ error: "Accès réservé à l'administrateur." }, 403, headers);

  const tasks = [
    env.APISH_API_KEY
      ? fetchUsageProvider("https://api.api.sh/v1/account", { "x-api-key": env.APISH_API_KEY, "Accept": "application/json" }, "API.SH")
      : Promise.resolve({ available: false, error: "Secret APISH_API_KEY absent du Worker Auth." }),
    env.REEFAPI_API_KEY
      ? fetchUsageProvider("https://api.reefapi.com/account/v1/credits", { "x-api-key": env.REEFAPI_API_KEY, "Accept": "application/json" })
      : Promise.resolve({ available: false, error: "Secret REEFAPI_API_KEY absent du Worker Auth." }),
    env.WHATNOT_API_KEY
      ? fetchUsageProvider("https://whatnot-scraper.omkar.cloud/account/usage", { "API-Key": env.WHATNOT_API_KEY, "Accept": "application/json" })
      : Promise.resolve({ available: false, error: "Secret WHATNOT_API_KEY absent du Worker Auth." })
  ];

  const [apish, reefapi, omkar] = await Promise.all(tasks);
  let openai = {
    available: false,
    message: "Le cumul OpenAI nécessite une clé Admin API OpenAI distincte. La clé OPENAI_API_KEY du Worker Vision ne suffit pas."
  };

  if (env.OPENAI_ADMIN_API_KEY) {
    const endTime = Math.floor(Date.now() / 1000);
    const startTime = endTime - 30 * 24 * 60 * 60;
    const params = new URLSearchParams({
      start_time: String(startTime),
      end_time: String(endTime),
      bucket_width: "1d",
      limit: "31"
    });
    const [usage, costs] = await Promise.all([
      fetchUsageProvider("https://api.openai.com/v1/organization/usage/completions?" + params.toString(), {
        "Authorization": "Bearer " + env.OPENAI_ADMIN_API_KEY,
        "Accept": "application/json"
      }),
      fetchUsageProvider("https://api.openai.com/v1/organization/costs?" + params.toString(), {
        "Authorization": "Bearer " + env.OPENAI_ADMIN_API_KEY,
        "Accept": "application/json"
      })
    ]);
    if (usage.available && costs.available) {
      const usageRows = (usage.data.data || []).flatMap(bucket => bucket.results || []);
      const costRows = (costs.data.data || []).flatMap(bucket => bucket.results || []);
      openai = {
        available: true,
        period_days: 30,
        input_tokens: usageRows.reduce((sum, row) => sum + Number(row.input_tokens || 0), 0),
        output_tokens: usageRows.reduce((sum, row) => sum + Number(row.output_tokens || 0), 0),
        requests: usageRows.reduce((sum, row) => sum + Number(row.num_model_requests || 0), 0),
        costs: costRows.reduce((sum, row) => sum + Number(row.amount?.value || 0), 0),
        currency: costRows[0]?.amount?.currency || "usd",
        scope: "organisation",
        note: "Cumul de l'organisation OpenAI sur 30 jours, pas nécessairement limité à CotePop."
      };
    } else {
      openai = {
        available: false,
        error: usage.error || costs.error || "Lecture des statistiques OpenAI impossible."
      };
    }
  }

  return json({
    updated_at: new Date().toISOString(),
    apish,
    reefapi,
    omkar,
    openai
  }, 200, headers);
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === "/admin" && method === "GET") {
    return adminPage();
  }

  const headers = corsHeaders(request, env);
  if (headers === null) {
    return json({ error: "Origine non autorisée." }, 403);
  }

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (path === "/" && method === "GET") {
    return json({ service: "CotePop Auth", status: "ok" }, 200, headers);
  }

  if (path === "/admin/api-usage" && method === "GET") {
    return getAdminApiUsage(request, env, headers);
  }

  if (path === "/admin/status" && method === "GET") {
    const result = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM users WHERE role = 'admin'"
    ).first();

    return json({ hasAdmin: result.count > 0 }, 200, headers);
  }

  if (path === "/setup-admin" && method === "POST") {
    return setupAdmin(request, env, headers);
  }

  if (path === "/login" && method === "POST") {
    return login(request, env, headers);
  }

  if (path === "/search-count" && method === "POST") {
    return updateSearchCount(request, env, headers);
  }

  if (path === "/searches" && method === "POST") {
    return saveActiveSearches(request, env, headers);
  }

  if (path === "/push-config" && method === "GET") {
    return getPushConfig(request, env, headers);
  }

  if (path === "/push-subscription" && method === "POST") {
    return savePushSubscription(request, env, headers);
  }

  if (path === "/push-subscription" && method === "DELETE") {
    return deletePushSubscription(request, env, headers);
  }

  if (path === "/me" && method === "GET") {
    const user = await authenticate(request, env);
    if (!user) return json({ error: "Session invalide ou expirée." }, 401, headers);

    return json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    }, 200, headers);
  }

  if (path === "/logout" && method === "POST") {
    const user = await authenticate(request, env);
    if (user) {
      await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
        .bind(user.id).run();
    }
    return json({ success: true }, 200, headers);
  }

  if (path === "/admin/users" && method === "GET") {
    const admin = await requireAdmin(request, env);
    if (!admin) return json({ error: "Accès refusé." }, 401, headers);

    const result = await env.DB.prepare(`
      SELECT id, username, role, active, created_at,
             last_login_at, search_count
      FROM users
      ORDER BY created_at DESC
    `).all();

    return json({ users: result.results || [] }, 200, headers);
  }

  if (path === "/admin/users" && method === "POST") {
    return createUser(request, env, headers);
  }

  const userRoute = path.match(/^\/admin\/users\/([^/]+)$/);

  if (userRoute && method === "PATCH") {
    return updateUser(request, env, userRoute[1], headers);
  }

  if (userRoute && method === "DELETE") {
    return deleteUser(request, env, userRoute[1], headers);
  }

  return json({ error: "Route introuvable." }, 404, headers);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      console.error("CotePop Auth error:", error);
      return json({ error: "Erreur interne du serveur." }, 500);
    }
  }
};