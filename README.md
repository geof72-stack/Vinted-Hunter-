# Vinted Hunter — prototype PWA

## Inclus
- Gestion locale de recherches (ajout, modification, suppression, pause).
- Recherche initiale préconfigurée : `Funko Pop`, budget maximum `30 €`, exclusions `endommagé` et `sans boîte`.
- Ouverture de la recherche par mots-clés sur Vinted.
- Interface responsive pensée pour iPhone.
- Manifest PWA et service worker minimal.

## Limites
Cette version ne collecte pas les annonces, ne lit pas les alertes privées Vinted et n'envoie pas de notifications Telegram ou push pour chaque annonce. Elle centralise les critères et ouvre Vinted. Le filtre de prix et les exclusions doivent être appliqués/vérifiés sur Vinted. Les données sont stockées dans le navigateur de l'appareil.

## Tester
Servir ce dossier sur un hébergement HTTPS (ou en local via un serveur de développement), puis ouvrir l'URL dans Safari sur iPhone.

## Installer sur iPhone
1. Ouvrir le site dans Safari.
2. Appuyer sur Partager.
3. Choisir « Sur l'écran d'accueil ».
4. Lancer l'icône Vinted Hunter.

Pour conserver les données, ne pas effacer les données du site. Une sauvegarde/export pourra être ajoutée dans une prochaine version.

## Hébergement
Déployer le contenu de ce dossier sur un hébergeur statique HTTPS (par exemple GitHub Pages, Netlify ou Cloudflare Pages). Aucun compte ni secret Vinted n'est requis.
