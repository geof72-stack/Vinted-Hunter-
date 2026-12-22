# CotePop — recherches multi-plateformes et cotes

Cette mise à jour conserve les recherches déjà enregistrées dans le navigateur (même clé localStorage).

## Marques natives intégrées
- Funko Pop — ID Vinted `15436642` (lien de marque extrait d'une annonce Vinted).
- Pokémon — ID Vinted `191646` (page officielle `https://www.vinted.fr/brand/191646-pokemon`).

Les identifiants sont transmis dans les liens de recherche sous forme `brand_ids[]`. Les prix utilisent `price_from` et `price_to`.

## Ajouter une autre marque
Depuis une page de marque Vinted, relever l'ID numérique dans l'adresse : `/brand/ID-nom`. Saisir le nom et cet ID dans le formulaire. Ne pas deviner l'ID.

## Compatibilité
Les anciennes marques enregistrées comme simples textes sont conservées. Si elles ne correspondent pas aux deux marques vérifiées, elles restent affichées mais ne sont pas ajoutées au filtre Vinted tant qu'un ID numérique valide n'est pas renseigné.

## Limites
Les liens utilisent les paramètres de recherche du site Vinted, qui peuvent évoluer. Les mots exclus restent indicatifs et doivent être vérifiés sur Vinted. Cette PWA ne collecte pas les annonces et n'envoie pas de notifications autonomes.


## Mise à jour Funko
- La sélection de la marque Funko (ID 295656) ou Funko Pop (ID 15436642) transmet automatiquement les deux identifiants à Vinted.
- Le mot-clé reste distinct du filtre de marque.
- Les autres marques sélectionnées conservent leurs identifiants individuels.


## Tri des résultats Vinted
Les liens de recherche ajoutent automatiquement `order=newest_first` pour afficher les annonces les plus récentes en premier.


## Liens multi-plateformes
Chaque recherche propose désormais des liens vers Vinted, eBay.fr et Leboncoin.
- Vinted : mots-clés, marques, prix et tri par nouveautés.
- eBay : mots-clés, prix minimum/maximum et tri « objets récemment mis en vente » (`_sop=10`).
- Leboncoin : recherche avec mots-clés et fourchette de prix lorsque renseignée.

Les plateformes appliquent leurs propres règles de recherche. Les exclusions et les identifiants de marque Vinted ne sont pas automatiquement transposés sur eBay ou Leboncoin.


## Recherche multi-plateformes

Chaque recherche propose des liens vers Vinted, eBay et Leboncoin. Le lien Leboncoin transmet les mots-clés et, lorsqu’ils sont renseignés, les prix minimum et maximum. Le tri et certains filtres restent à vérifier sur Leboncoin après ouverture.


## Cotes eBay multi-marchés
La page Cotes affiche maintenant trois estimations séparées : France (EBAY_FR), États-Unis (EBAY_US) et Europe en euros (France, Allemagne, Italie, Espagne, Pays-Bas et Belgique). La France est incluse dans l'agrégat européen. Les prix américains restent affichés en USD pour éviter une conversion approximative.

Pour activer cette fonction, le Worker Cloudflare existant doit aussi être remplacé par le fichier `cloudflare-worker-multi-markets.js` fourni à la racine de l'archive. Dans Cloudflare > Workers & Pages > cotepop-ebay > Edit code, remplacer le code par celui du fichier, puis Deploy. Conserver les secrets `EBAY_CLIENT_ID` et `EBAY_CLIENT_SECRET` déjà configurés.

## Mise à jour cote Vinted API.SH

Cette version ajoute une troisième carte « Vinted France » dans l'onglet Cotes. Le calcul Vinted utilise le prix `price` affiché par le vendeur (et non `total_price`), filtre les lots, puis applique le filtre IQR à partir de 8 prix.

### Déploiement
1. Dans Cloudflare, ouvre le Worker `cotepop-leboncoin`.
2. Remplace tout le code du Worker par le contenu du fichier `cloudflare-worker-leboncoin.js` fourni à la racine de cette archive, puis clique sur Deploy.
3. Conserve le secret existant `APISH_API_KEY` : aucune nouvelle clé n'est nécessaire.
4. Remplace les fichiers du dépôt GitHub Pages par ceux du dossier `Vinted-Hunter--main` de cette archive.

Le Worker expose maintenant `/search` pour Leboncoin et `/vinted-search` pour Vinted. Chaque calcul Vinted appelle API.SH une fois (1 crédit), avec `country=FR`. Le compte API.SH annonce 1 000 crédits gratuits par mois ; vérifie le solde de ton compte.
