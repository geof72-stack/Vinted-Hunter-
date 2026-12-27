# Mise en service du moteur de notifications CotePop

Le Worker dédié est `cloudflare-worker-notifications.js`. Il ne remplace pas le Worker eBay utilisé par l'onglet Cotes et ne modifie pas les recherches de cet onglet.

## Fonctionnement prévu

- Déclenchement Cloudflare Cron : `0 */12 * * *` (toutes les 12 heures, en UTC).
- Plateformes : Vinted, eBay, Leboncoin et Whatnot.
- eBay : 7 marchés (`EBAY_FR`, `EBAY_US`, `EBAY_DE`, `EBAY_IT`, `EBAY_ES`, `EBAY_NL`, `EBAY_BE`). Une seule requête Browse API par recherche et par marché, avec tous les mots-clés ensemble.
- Jusqu'à 3 recherches actives par compte (la validation existe aussi côté Worker Auth).
- Recherches identiques mutualisées entre comptes pour chaque plateforme, avec distribution aux abonnés concernés.
- Le premier passage initialise l'historique sans envoyer de rafale d'anciennes annonces. Les annonces vues sont ensuite dédupliquées.
- Les push sont envoyés aux appareils enregistrés dans `cotepop_push_subscriptions`.

## Déploiement Cloudflare — à faire avant activation

### 1. Préparer la base D1 existante

Dans Cloudflare > Workers & Pages > D1 > base `cotepop-auth` > Console, exécuter le contenu de ces deux fichiers, dans cet ordre :

1. `cotepop-notifications-schema.sql`
2. `cotepop-notifications-worker-schema.sql`

Ne pas créer une nouvelle base : les trois Workers (Auth et Notifications) doivent utiliser la même base D1.

### 2. Créer le Worker

Créer un Worker nommé `cotepop-notifications`, puis coller le contenu de `cloudflare-worker-notifications.js`.

Dans Settings > Bindings, ajouter une liaison D1 :
- Variable name : `DB`
- Database : `cotepop-auth`

Dans Settings > Triggers > Cron Triggers, ajouter :
- `0 */12 * * *`

### 3. Variables et secrets du Worker Notifications

Ajouter les secrets suivants (reprendre les identifiants eBay déjà utilisés par le Worker eBay ; ne jamais les coller dans le code source) :
- `EBAY_CLIENT_ID`
- `EBAY_CLIENT_SECRET`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (par exemple une adresse de contact au format `mailto:...`)

Le Worker utilise par défaut le Worker de marché existant :
`https://cotepop-leboncoin.geoffray72-belliot.workers.dev`

### 4. Générer les clés VAPID

Les clés doivent être une paire P-256. Sur un ordinateur avec OpenSSL, exécuter :

```bash
openssl ecparam -name prime256v1 -genkey -noout -out vapid-private.pem
openssl pkcs8 -topk8 -nocrypt -in vapid-private.pem -outform DER | openssl base64 -A
openssl ec -in vapid-private.pem -pubout -outform DER | tail -c 65 | openssl base64 -A
```

La première sortie est la clé privée PKCS#8 DER encodée en Base64 ; la seconde est la clé publique non compressée encodée en Base64. Pour les deux valeurs, convertir le Base64 en Base64URL (remplacer `+` par `-`, `/` par `_`, retirer les `=` de fin). Mettre la valeur publique dans `VAPID_PUBLIC_KEY` et la valeur privée dans `VAPID_PRIVATE_KEY` du Worker Notifications.

Mettre exactement la même valeur publique dans la variable `VAPID_PUBLIC_KEY` du Worker `cotepop-auth`, car son endpoint `/push-config` la transmet au navigateur. Garder la clé privée uniquement comme secret du Worker Notifications. Ne jamais publier les clés dans GitHub ni les envoyer dans une conversation.

### 5. Contrôles à faire avant le premier test

- Vérifier que les deux fichiers SQL ont été exécutés sans erreur.
- Vérifier que le Worker Notifications est lié à la base D1 `cotepop-auth`.
- Vérifier que les secrets eBay et VAPID sont présents.
- Vérifier que le Cron est affiché dans les déclencheurs.
- Ouvrir `/health` sur le Worker Notifications : il doit répondre `status: ok` et afficher les 7 marchés eBay.

Ensuite, se connecter à CotePop, activer les notifications sur l'appareil et vérifier que les recherches actives sont bien synchronisées. Le premier passage Cron sert de référence et n'envoie pas les annonces déjà présentes ; les nouvelles annonces seront notifiées lors des passages suivants.

## Limites à connaître

- La disponibilité et les quotas des fournisseurs restent applicables. En particulier, si le quota Whatnot est épuisé, ce fournisseur renverra une erreur et les autres plateformes continueront leur traitement.
- Le Cron est planifié en UTC. Les passages ont lieu à 00:00 et 12:00 UTC.
- Les alertes ne sont pas opérationnelles tant que le Worker n'est pas déployé, que les deux scripts SQL ne sont pas exécutés et que les clés VAPID ne sont pas configurées.
