# Déploiement du partage CotePop v2.3

Le partage est volontairement limité à la **consultation uniquement**. Le destinataire ne reçoit aucun endpoint de modification ou de suppression.

## 1. Mettre à jour la base D1

Dans Cloudflare :
1. Ouvrir **Workers & Pages > D1 SQL Database**.
2. Sélectionner la base déjà utilisée par le Worker `cotepop-vision` (binding `DB`).
3. Ouvrir l'éditeur SQL.
4. Copier-coller le contenu de `cotepop-sharing-schema-v2.3.sql`.
5. Exécuter le script une seule fois.

Il crée uniquement la table `collection_shares` et ses index. Les comptes et collections existants ne sont pas modifiés.

## 2. Déployer le Worker Vision

Dans **Workers & Pages > cotepop-vision > Edit code** :
1. Remplacer le code du Worker par le contenu complet de `cloudflare-worker-vision.js` dans ce dépôt.
2. Conserver les bindings existants `DB` et `STICKERS_BUCKET`, ainsi que le secret `OPENAI_API_KEY`.
3. Cliquer sur **Deploy**.

Les routes ajoutées sont authentifiées par session :
- `GET /shares` : partages envoyés et reçus.
- `POST /shares` : partager avec un identifiant CotePop actif.
- `DELETE /shares/:id` : révoquer un partage dont on est propriétaire.
- `GET /shares/:id/collection` : consulter la collection partagée.
- `GET /shares/:id/items/:itemId/image` : lire une photo si le partage est toujours actif.

## 3. Interface GitHub Pages

Les fichiers de l'interface v2.3 sont déjà enregistrés dans la branche `main`. GitHub Pages doit publier :
- `index.html`
- `app.js`
- `auth.js`
- `styles.css`

## 4. Vérification conseillée

Créer ou utiliser un second compte CotePop de test :
1. Depuis le compte propriétaire, ouvrir **Ma Collection > Partager**.
2. Saisir l'identifiant exact du second compte.
3. Depuis le second compte, ouvrir l'onglet **Partage** puis **Consulter**.
4. Vérifier que les Pops et leurs photos sont visibles, sans bouton de modification ou de suppression.
5. Depuis le propriétaire, révoquer le partage et vérifier que le second compte perd immédiatement l'accès, y compris aux photos.

Aucun partage public par lien n'est créé : seul le compte destinataire authentifié peut consulter la collection.
