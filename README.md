# vinted_assistant
Assistant Vinted

Application web responsive pour photographier, catégoriser et préparer des articles à vendre sur Vinted depuis un téléphone ou un ordinateur.

## Fonctionnalités

- Prise de photo ou choix de plusieurs images sur mobile
- Redimensionnement automatique des photos dans le navigateur
- Titre, description, catégorie, sous-catégorie, taille, marque, état, couleurs, motif, matière, genre et prix
- Génération rapide du titre et de la description
- Brouillons et articles prêts à publier
- Recherche et filtres par statut ou catégorie
- Synchronisation entre le téléphone et l’ordinateur via le même serveur
- Export CSV pour Excel et export JSON complet
- Protection optionnelle par code d’accès
- Stockage persistant des articles et des photos

## Démarrage local

Prérequis : Node.js 20 ou supérieur. Aucune dépendance à installer.

```bash
npm start
```

Ouvre ensuite [http://localhost:3000](http://localhost:3000).

Par défaut, le serveur écoute uniquement sur ton ordinateur. Pour l’utiliser sur ton réseau local, avec le téléphone et l’ordinateur connecté au même Wi-Fi :

```bash
HOST=0.0.0.0 ACCESS_CODE="ton-code" npm start
```

Sous Windows PowerShell :

```powershell
$env:HOST="0.0.0.0"; $env:ACCESS_CODE="ton-code"; npm start
```

Ouvre alors `http://IP_DU_COMPUTER:3000` sur tes appareils et saisis le code d’accès. Sans `ACCESS_CODE`, l’authentification est désactivée.

## Données et exports

Les articles sont stockés dans `data/items` et les photos dans `data/photos`. Sauvegarde le dossier `data` pour faire une copie de sécurité.

Les boutons **Exporter CSV** et **JSON** sont disponibles dans la page principale. L’export CSV est compatible avec Excel et contient les informations nécessaires pour préparer les annonces.

L’application ne publie pas directement sur Vinted : tu copies le titre et la description générés, ou tu utilises l’export pour finaliser les annonces sur ton ordinateur.

## Tests

```bash
npm test
```

Les tests couvrent la création, la modification, la suppression, les photos, les exports et l’authentification.

## Configuration

| Variable | Défaut | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port du serveur |
| `HOST` | `127.0.0.1` | Adresse d’écoute |
| `ACCESS_CODE` | vide | Code d’accès ; vide désactive l’authentification |
| `DATA_DIR` | `./data` | Dossier de stockage des données |

Pour une mise en production, utilise HTTPS et conserve un code d’accès fort.
