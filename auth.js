(() => {
  const AUTH_URL = "https://cotepop-auth.geoffray72-belliot.workers.dev";
  const TOKEN_KEY = "cotepop_session_token";
  const style = document.createElement("style");
  style.textContent = `
    .app{display:none!important}
    #cotepopAuthGate{max-width:480px;margin:4vh auto 20px;padding:24px 22px;background:#121d30;border:1px solid #34465f;border-radius:20px;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    #cotepopAuthGate h1{font-size:30px;margin:0 0 8px}
    #cotepopAuthGate p{color:#94a3b8;line-height:1.5}
    #cotepopAuthGate label{display:block;margin:16px 0 7px;font-size:13px;color:#cbd5e1}
    #cotepopAuthGate input{width:100%;padding:14px;border-radius:11px;border:1px solid #3a4b64;background:#0b1424;color:white;font-size:16px}
    #cotepopAuthGate button{width:100%;margin-top:18px;padding:14px;border:0;border-radius:11px;background:#22d3ee;color:#082032;font-size:15px;font-weight:800}
    #cotepopAuthMessage{margin-top:14px;color:#fca5a5;font-size:13px;overflow-wrap:anywhere}
    #cotepopAuthGate .cotepop-donate{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;box-sizing:border-box;margin:14px 0 4px;padding:12px 16px;border:1px solid #d99a25;border-radius:12px;background:linear-gradient(180deg,#ffe29a 0%,#f6bd4b 100%);color:#142b59;text-decoration:none;font-size:15px;font-weight:800;box-shadow:0 2px 0 rgba(150,94,15,.2)}
    #cotepopAuthGate .cotepop-donate .donate-label{font-size:13px;font-weight:900;letter-spacing:.3px;text-transform:uppercase}
    #cotepopAuthGate .cotepop-donate .paypal-word{font-size:19px;font-style:italic;font-weight:900;letter-spacing:-.7px}
    #cotepopAuthGate .cotepop-donate .paypal-word span:first-child{color:#173b83}
    #cotepopAuthGate .cotepop-donate .paypal-word span:last-child{color:#0879bd}
    #cotepopAuthGate .cotepop-donate:hover{filter:brightness(1.04)}
    #cotepopAuthGate .cotepop-donate:focus-visible{outline:3px solid #38bdf8;outline-offset:3px}
    #cotepopAuthGate .cotepop-login-brand{margin:18px auto 0;text-align:center}
    #cotepopAuthGate .cotepop-admin-link{display:inline-block;margin-top:14px;color:#8292a8;font-size:12px;text-decoration:none;opacity:.8}
    #cotepopAuthGate .cotepop-admin-link:hover{color:#cbd5e1;text-decoration:underline;opacity:1}
    #cotepopAuthGate .cotepop-login-brand img{display:block;width:145px;max-width:62%;height:auto;object-fit:contain;margin:0 auto 7px;filter:drop-shadow(0 0 12px rgba(139,92,246,.28))}
    #cotepopAuthGate .cotepop-login-brand div{font-size:12px;letter-spacing:.5px;color:#8292a8}
    #cotepopAccountBar{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:10px 12px;margin:0 0 14px;color:#cbd5e1;font-size:12px}#cotepopAccountBar>span{flex:0 0 100%}
    #cotepopAccountBar button{width:auto;margin:0;border:0;border-radius:9px;padding:9px 16px;background:#dc2626;color:#fff;font-weight:700}
  `;
  document.head.appendChild(style);

  const gate = document.createElement("section");
  gate.id = "cotepopAuthGate";
  gate.innerHTML = '<h1>CotePop</h1><p>Connecte-toi pour accéder à tes recherches, tes cotes et le suivi de ta collection.</p><form id="cotepopLoginForm" autocomplete="off"><label for="cotepopUsername">Identifiant</label><input id="cotepopUsername" name="cotepop_account" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" required><label for="cotepopPassword">Mot de passe</label><input id="cotepopPassword" name="cotepop_secret" type="password" autocomplete="off" required><button type="submit">Se connecter</button></form><a class="cotepop-donate" href="https://www.paypal.me/belliotgeoffray" target="_blank" rel="noopener noreferrer" aria-label="Faire un don à CotePop avec PayPal"><span class="donate-label">Donate</span><span class="paypal-word"><span>Pay</span><span>Pal</span></span></a><div id="cotepopAuthMessage" role="status" aria-live="polite"></div><div class="cotepop-login-brand"><img src="icons/cotepop-brand.png" alt="Logo CotePop"><div>© Geof_72</div></div>\n    <div style="text-align:center"><a class="cotepop-admin-link" href="https://cotepop-auth.geoffray72-belliot.workers.dev/admin" target="_blank" rel="noopener noreferrer">Administration</a></div>';
  // Le formulaire avec champ mot de passe n'est ajouté au DOM que si une connexion
  // est réellement nécessaire. Cela évite que Safari associe les champs de l'application
  // aux identifiants github.io enregistrés pendant une session déjà authentifiée.

  const form = gate.querySelector("#cotepopLoginForm");
  function showLoginGate() {
    if (!gate.isConnected) document.body.insertBefore(gate, document.querySelector("main.app"));
  }
  const message = gate.querySelector("#cotepopAuthMessage");
  let ready = false;

  function revealApp(user) {
    if (ready) return;
    ready = true;
    window.COTEPOP_USER_ID = user.id;
    window.COTEPOP_USER_ROLE = user.role;
    gate.remove();
    style.remove();
    const bar = document.createElement("div");
    bar.id = "cotepopAccountBar";
    // Styles inline prioritaires pour éviter toute règle CSS globale qui remettrait
    // le bouton sur la même ligne que l'identifiant.
    bar.style.setProperty("display", "flex", "important");
    bar.style.setProperty("flex-direction", "row", "important");
    bar.style.setProperty("flex-wrap", "wrap", "important");
    bar.style.setProperty("align-items", "center", "important");
    bar.style.setProperty("justify-content", "flex-start", "important");
    bar.style.setProperty("gap", "10px 12px", "important");
    bar.style.setProperty("width", "100%", "important");
    bar.style.setProperty("margin", "0 0 16px", "important");
    const label = document.createElement("span");
    label.style.setProperty("display", "block", "important");
    label.style.setProperty("flex", "0 0 100%", "important");
    label.textContent = "Connecté : " + user.username;
    const notificationButton = document.createElement("button");
    notificationButton.type = "button";
    notificationButton.textContent = "Activer les notifications";
    notificationButton.style.setProperty("display", "block", "important");
    notificationButton.style.setProperty("width", "auto", "important");
    notificationButton.style.setProperty("margin", "0", "important");
    notificationButton.style.setProperty("padding", "9px 16px", "important");
    notificationButton.style.setProperty("border", "1px solid #22d3ee", "important");
    notificationButton.style.setProperty("border-radius", "9px", "important");
    notificationButton.style.setProperty("background", "#12334a", "important");
    notificationButton.style.setProperty("color", "#e0f2fe", "important");
    notificationButton.style.setProperty("font-weight", "700", "important");
    notificationButton.addEventListener("click", async () => {
      notificationButton.disabled = true;
      const originalLabel = notificationButton.textContent;
      notificationButton.textContent = "Activation…";
      try {
        if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
          throw new Error("Les notifications ne sont pas prises en charge par ce navigateur.");
        }
        const token = localStorage.getItem(TOKEN_KEY);
        const headers = { "Authorization": "Bearer " + token };
        const configResponse = await fetch(AUTH_URL + "/push-config", { headers });
        const config = await configResponse.json().catch(() => ({}));
        if (!configResponse.ok || !config.publicKey) {
          throw new Error("Le service de notifications n'est pas encore configuré.");
        }
        const registration = await navigator.serviceWorker.ready;
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Autorisation de notification refusée.");
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          const padding = "=".repeat((4 - config.publicKey.length % 4) % 4);
          const raw = atob((config.publicKey + padding).replace(/-/g, "+").replace(/_/g, "/"));
          const applicationServerKey = Uint8Array.from(raw, char => char.charCodeAt(0));
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey
          });
        }
        const response = await fetch(AUTH_URL + "/push-subscription", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: subscription.toJSON() })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Enregistrement impossible.");
        notificationButton.textContent = "Notifications activées";
      } catch (error) {
        notificationButton.textContent = originalLabel;
        alert(error.message || "Impossible d'activer les notifications.");
      } finally {
        notificationButton.disabled = false;
      }
    });

    // Au rechargement, refléter l'abonnement Push déjà présent sur cet appareil.
    // Le libellé ne doit pas revenir à "Activer" si l'abonnement existe déjà.
    (async () => {
      try {
        if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
        const registration = await navigator.serviceWorker.ready;
        const existingSubscription = await registration.pushManager.getSubscription();
        if (existingSubscription && Notification.permission === "granted") {
          // L'abonnement local est conservé à la déconnexion. Après reconnexion,
          // on le rattache automatiquement au compte actuellement connecté.
          const token = localStorage.getItem(TOKEN_KEY);
          const response = await fetch(AUTH_URL + "/push-subscription", {
            method: "POST",
            headers: {
              "Authorization": "Bearer " + token,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ subscription: existingSubscription.toJSON() })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Synchronisation des notifications impossible.");
          notificationButton.textContent = "Notifications activées";
        }
      } catch (error) {
        console.warn("CotePop: vérification de l'abonnement aux notifications impossible.", error);
      }
    })();

    const logout = document.createElement("button");
    logout.type = "button";
    logout.textContent = "Déconnexion";
    logout.style.setProperty("display", "block", "important");
    logout.style.setProperty("width", "auto", "important");
    logout.style.setProperty("margin", "0", "important");
    logout.style.setProperty("padding", "9px 16px", "important");
    logout.style.setProperty("border", "0", "important");
    logout.style.setProperty("border-radius", "9px", "important");
    logout.style.setProperty("background", "#dc2626", "important");
    logout.style.setProperty("color", "#ffffff", "important");
    logout.style.setProperty("font-weight", "700", "important");
    logout.addEventListener("click", async () => {
      const token = localStorage.getItem(TOKEN_KEY);
      // Retirer l'abonnement du compte déconnecté côté serveur, mais conserver
      // l'abonnement Push local sur l'appareil pour le rattacher à la prochaine connexion.
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await fetch(AUTH_URL + "/push-subscription", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({ endpoint: subscription.endpoint })
          });
        }
      } catch (_) {}
      try {
        await fetch(AUTH_URL + "/logout", {
          method: "POST",
          headers: { "Authorization": "Bearer " + token }
        });
      } catch (_) {}
      localStorage.removeItem(TOKEN_KEY);
      location.reload();
    });
    const accountActions = document.createElement("div");
    accountActions.style.setProperty("display", "flex", "important");
    accountActions.style.setProperty("align-items", "center", "important");
    accountActions.style.setProperty("gap", "8px", "important");
    accountActions.style.setProperty("flex-wrap", "wrap", "important");
    accountActions.style.setProperty("width", "100%", "important");
    accountActions.style.setProperty("max-width", "100%", "important");
    notificationButton.style.setProperty("flex", "1 1 auto", "important");
    notificationButton.style.setProperty("min-width", "0", "important");
    notificationButton.style.setProperty("white-space", "nowrap", "important");
    notificationButton.style.setProperty("font-size", "13px", "important");
    notificationButton.style.setProperty("padding", "9px 10px", "important");
    logout.style.setProperty("flex", "0 0 auto", "important");
    logout.style.setProperty("white-space", "nowrap", "important");
    logout.style.setProperty("font-size", "13px", "important");
    logout.style.setProperty("padding", "9px 12px", "important");
    accountActions.append(notificationButton, logout);

    // Accès au tableau de consommation réservé à l'administrateur.
    if (String(user.role || "").toLowerCase() === "admin") {
      const apiUsageLink = document.createElement("a");
      apiUsageLink.id = "cotepopApiUsageLink";
      apiUsageLink.href = "consommation.html";
      apiUsageLink.textContent = "📊 Consommation API — Tableau de suivi";
      apiUsageLink.style.setProperty("display", "block", "important");
      apiUsageLink.style.setProperty("flex", "0 0 100%", "important");
      apiUsageLink.style.setProperty("flex", "0 0 100%", "important");
      apiUsageLink.style.setProperty("width", "100%", "important");
      apiUsageLink.style.setProperty("box-sizing", "border-box", "important");
      apiUsageLink.style.setProperty("margin", "2px 0 0", "important");
      apiUsageLink.style.setProperty("padding", "11px 13px", "important");
      apiUsageLink.style.setProperty("border", "1px solid #31516b", "important");
      apiUsageLink.style.setProperty("border-radius", "10px", "important");
      apiUsageLink.style.setProperty("background", "#142b40", "important");
      apiUsageLink.style.setProperty("color", "#a5f3fc", "important");
      apiUsageLink.style.setProperty("font-size", "13px", "important");
      apiUsageLink.style.setProperty("font-weight", "700", "important");
      apiUsageLink.style.setProperty("text-align", "center", "important");
      apiUsageLink.style.setProperty("text-decoration", "none", "important");
      accountActions.appendChild(apiUsageLink);
    }

    // Le rôle administrateur est appliqué par app.js : le bouton Stickers reste dans la navigation pour les admins.
    const stickersTab = document.getElementById("stickersTab");
    if (stickersTab && String(user.role || "").toLowerCase() !== "admin") {
      stickersTab.hidden = true;
    }

    bar.append(label, accountActions);
    const app = document.querySelector("main.app");
    app.insertBefore(bar, app.firstChild);
    document.dispatchEvent(new CustomEvent("cotepop-auth-ready", { detail: { user } }));
  }

  async function getMe(token) {
    const response = await fetch(AUTH_URL + "/me", {
      headers: { "Authorization": "Bearer " + token }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.user) throw new Error(data.error || "Session invalide.");
    return data.user;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    button.textContent = "Connexion…";
    message.textContent = "";
    try {
      const response = await fetch(AUTH_URL + "/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: form.elements.cotepop_account.value.trim(),
          password: form.elements.cotepop_secret.value
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Connexion impossible.");
      localStorage.setItem(TOKEN_KEY, data.token);
      const user = await getMe(data.token);
      revealApp(user);
    } catch (error) {
      localStorage.removeItem(TOKEN_KEY);
      message.textContent = error.message || "Connexion impossible.";
    } finally {
      button.disabled = false;
      button.textContent = "Se connecter";
    }
  });

  (async () => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      showLoginGate();
      return;
    }
    try {
      const user = await getMe(token);
      revealApp(user);
    } catch (_) {
      localStorage.removeItem(TOKEN_KEY);
      showLoginGate();
    }
  })();
})();
