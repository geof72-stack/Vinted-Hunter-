# Vinted Hunter

PWA légère pour enregistrer plusieurs recherches de collection sur Vinted.

## Fonctionnalités
- Plusieurs recherches indépendantes.
- Mots-clés, une ou plusieurs marques, prix minimum et maximum.
- Mots à exclure et activation/pause d'une recherche.
- Liens directs vers les résultats Vinted avec mot-clé et fourchette de prix.
- Données conservées localement dans le navigateur.

## Important concernant les marques
Les noms de marques sont enregistrés et affichés dans Vinted Hunter. Vinted utilise des identifiants internes pour son filtre « Marque » ; l'application ne peut donc pas appliquer automatiquement les marques à partir de simples noms. Après ouverture des résultats, sélectionnez les marques souhaitées dans le filtre Vinted.

## Alertes
Vinted Hunter ne récupère pas les annonces et n'envoie pas ses propres notifications. Pour les alertes, enregistrez chaque recherche dans Vinted et activez les notifications officielles. Toute automatisation de collecte doit utiliser une source autorisée.

## Publication
Déployer le contenu de ce dossier à la racine du dépôt GitHub Pages existant, en conservant `manifest.webmanifest`, `sw.js` et le dossier `icons`.
