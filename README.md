# Vinted Hunter — marques Vinted vérifiées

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
Chaque recherche propose désormais des liens vers Vinted, eBay.fr et Beebs.
- Vinted : mots-clés, marques, prix et tri par nouveautés.
- eBay : mots-clés, prix minimum/maximum et tri « objets récemment mis en vente » (`_sop=10`).
- Beebs : ouverture d'une recherche par mots-clés ; les filtres et le tri doivent être vérifiés/ajustés sur Beebs.

Les plateformes appliquent leurs propres règles de recherche. Les exclusions et les identifiants de marque Vinted ne sont pas automatiquement transposés sur eBay ou Beebs.


## Recherche multi-plateformes

Chaque recherche propose désormais des liens vers Vinted, eBay, Beebs et Leboncoin. Le lien Leboncoin transmet les mots-clés et, lorsqu’ils sont renseignés, les prix minimum et maximum. Le tri et certains filtres restent à vérifier sur Leboncoin après ouverture.
