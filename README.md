# Baobab Voyages

Application Java de réservation de vols avec plan de cabine, gestion des pilotes et communication entre agences.

## Prérequis

- JDK 17 ou version supérieure (`java -version`)
- Apache Maven 3.8 ou version supérieure (`mvn -version`)
- Une connexion Internet au premier lancement pour télécharger les dépendances Maven

Deux bases sont possibles. **SQLite** est utilisée par défaut : aucun serveur à installer, le fichier de données est créé au démarrage. **PostgreSQL** est activée en renseignant `BV_DB_URL` (voir plus bas) ; c'est la configuration utilisée par Docker Compose.

## Lancer une agence

À la racine du projet, dans un terminal :

```powershell
mvn exec:java
```

Le serveur démarre sur [http://localhost:7070](http://localhost:7070). La page principale permet de réserver un vol ; le plan de cabine est disponible depuis la navigation ou directement sur `/plan.html`.

Pour choisir explicitement le port, le fichier SQLite et l'identifiant d'agence :

```powershell
mvn exec:java "-Dexec.args=7070 agence1.db agence1"
```

Les paramètres sont, dans l'ordre : `port fichier-base identifiant-agence [URL-des-autres-agences]`.

## Lancer deux agences distribuées

Ouvrir deux terminaux dans le dossier du projet et démarrer chaque serveur avec un fichier SQLite distinct.

Terminal 1 :

```powershell
mvn exec:java "-Dexec.args=7070 agence1.db agence1 http://localhost:7071"
```

Terminal 2 :

```powershell
mvn exec:java "-Dexec.args=7071 agence2.db agence2 http://localhost:7070"
```

Ouvrir ensuite `http://localhost:7070` et `http://localhost:7071`. Les agences interrogent leurs pairs pour afficher et vérifier les places. L'agence `agence1` charge les réservations de démonstration ; l'agence `agence2` démarre sans ces réservations.

Pour démarrer plus d'agences, donner à chacune un port et un fichier de base distincts, puis ajouter les URL des autres agences comme dernier paramètre. Les ports doivent être disponibles sur le poste.

## Configuration par variables d'environnement

Chaque paramètre peut aussi venir d'une variable d'environnement ou du fichier `.env` à la racine du projet, lu automatiquement au démarrage. Ordre de priorité : argument de la ligne de commande, variable du terminal, puis `.env`. Le fichier [.env.example](.env.example) documente toutes les variables : le copier en `.env` et y mettre les vraies valeurs. `.env` est ignoré par git ; `.env.example` est publié et ne doit contenir aucun secret.

| Variable | Rôle | Valeur par défaut |
| --- | --- | --- |
| `BV_PORT` (ou `PORT`) | Port HTTP | `7070` |
| `BV_DB_URL` | Base PostgreSQL : `jdbc:postgresql://hote:5432/agence1` ou `postgresql://user:mdp@hote:5432/agence1` | vide (SQLite) |
| `BV_DB_USER` / `BV_DB_PASSWORD` | Identifiants PostgreSQL | aucun |
| `BV_DB_PATH` | Fichier SQLite si `BV_DB_URL` est vide (le dossier est créé) | `agence1.db` |
| `BV_AGENCY_ID` | Identifiant de l'agence | `agence1` |
| `BV_PEERS` | URL des autres agences, séparées par des virgules | aucune |
| `BV_AGENCY_KEY` | Clé partagée entre agences (en-tête `X-Agency-Key`) | clé de démonstration |
| `BV_DEMO_DATA` | Charger les réservations de démonstration | `true` pour `agence1` seulement |
| `BV_STAFF_PASSWORD` | Mot de passe du compte `agent` | `agence2026` |
| `BV_PILOT_PASSWORD` | Mot de passe des comptes pilotes | `cockpit` |
| `BV_SESSION_HOURS` | Durée d'une session connectée | `8` |

Les tables sont créées automatiquement au premier démarrage, sur SQLite comme sur PostgreSQL. **Chaque agence doit avoir sa propre base** (`agence1`, `agence2`…) : c'est ce qui en fait des agences distinctes qui se synchronisent par le réseau.

Exemple avec une base hébergée (Neon, Supabase…) : coller l'URL de connexion fournie par l'hébergeur dans `.env`, puis lancer `mvn exec:java`.

```
BV_DB_URL=postgresql://utilisateur:motdepasse@ep-xxxx.neon.tech/agence1?sslmode=require
```

Pour une deuxième agence, créer une deuxième base chez l'hébergeur (par exemple `agence2`) et la passer dans le terminal de cette agence ; la variable du terminal remplace celle de `.env` :

```powershell
$env:BV_DB_URL = "postgresql://utilisateur:motdepasse@ep-xxxx.neon.tech/agence2?sslmode=require"
mvn exec:java "-Dexec.args=7071 agence2.db agence2 http://localhost:7070"
```

Exemple avec un PostgreSQL déjà installé sur le poste (après `CREATE DATABASE agence1;`) :

```powershell
$env:BV_DB_URL = "jdbc:postgresql://localhost:5432/agence1"
$env:BV_DB_USER = "postgres"; $env:BV_DB_PASSWORD = "votre-mot-de-passe"
mvn exec:java
```

Les mots de passe sont appliqués à chaque démarrage, y compris sur une base existante. Le serveur affiche un avertissement s'il tourne avec la clé ou les mots de passe de démonstration.

## Docker

Le [Dockerfile](Dockerfile) compile le projet, exécute les tests puis produit une image d'exécution légère (JRE 21, utilisateur non root, base SQLite dans le volume `/data`, vérification de santé sur `/api/health`).

Une agence seule :

```powershell
docker build -t baobab-voyages .
docker run -p 7070:7070 -v baobab-data:/data baobab-voyages
```

Deux agences reliées entre elles, sur [http://localhost:7070](http://localhost:7070) et [http://localhost:7071](http://localhost:7071), avec un serveur PostgreSQL qui contient une base par agence :

```powershell
copy .env.example .env   # puis renseigner BV_AGENCY_KEY et les mots de passe
docker compose up --build
```

Les données sont conservées dans le volume `pg-data` ; `docker compose down -v` les supprime. Pour consulter les bases (pgAdmin, DBeaver), se connecter à `localhost:5433` avec `BV_DB_USER` / `BV_DB_PASSWORD`, bases `agence1` et `agence2`. Le compte PostgreSQL est créé au premier démarrage : changer ensuite `BV_DB_PASSWORD` dans `.env` demande de recréer le volume, ou de modifier le mot de passe dans PostgreSQL.

## Sécurité

- Après 5 échecs de connexion depuis une même adresse IP en 10 minutes, `/api/login` répond `429` avec un en-tête `Retry-After`. Il en va de même après 20 codes d'annulation erronés.
- Les sessions expirent après `BV_SESSION_HOURS` heures.
- Les routes `/internal/*` exigent la clé partagée `BV_AGENCY_KEY`, comparée en temps constant.

## Comptes de démonstration

| Rôle | Identifiant | Mot de passe |
| --- | --- | --- |
| Personnel | `agent` | `agence2026` (ou `BV_STAFF_PASSWORD`) |
| Pilote | `pilote` | `cockpit` (ou `BV_PILOT_PASSWORD`) |
| Pilotes supplémentaires | `pilote2`, `pilote3` | `cockpit` |

Les réservations client ne demandent pas de compte : le code d'annulation conservé dans le navigateur autorise leur modification et leur annulation. Ces identifiants sont destinés à la démonstration, pas à un déploiement public.

## Développement et données

Compiler et exécuter les vérifications Maven :

```powershell
mvn test
```

Les tests automatisés vérifient la couverture maximale, l'équilibrage, les indisponibilités et les vols partagés entre agences. Pour compiler le projet :

```powershell
mvn package
```

Les fichiers SQLite sont créés dans le dossier courant si nécessaire, et les réservations persistent entre les lancements. Pour tester avec une base neuve sans supprimer les données existantes, choisir un autre nom dans les paramètres, par exemple `test.db`.

## État par rapport au cahier des charges

| Exigence | État |
| --- | --- |
| Créer, modifier et annuler une réservation | Implémenté ; le changement de siège vérifie la disponibilité avant de libérer l'ancien siège. |
| Plan interactif de cabine avec sièges libres/occupés | Implémenté ; vue de dessus, 24 rangées et 6 sièges par rangée. |
| Serveur concurrent et protection contre les doubles réservations locales | Implémenté avec Javalin, les contraintes SQLite et des transactions pour les opérations qui doivent être atomiques. |
| Personnel, clients et pilotes avec accès différenciés | Implémenté ; les clients réservent sans compte, le personnel et les pilotes se connectent. |
| Afficher les informations d'une réservation occupée après authentification | Implémenté pour le personnel et les pilotes, avec des champs visibles selon le rôle. Le propriétaire client peut modifier sa réservation avec son code d'annulation. |
| Plan de vol des pilotes et indisponibilités par date | Implémenté ; les affectations manuelles restent possibles, et l'optimiseur respecte les indisponibilités ainsi que les conflits de date. |
| Plusieurs agences et recherche/vérification de places entre serveurs | Implémenté ; les agences configurées interrogent leurs pairs, et une indisponibilité réseau est signalée et traitée comme une vérification en attente. |
| Optimisation automatique des affectations de N vols à P pilotes | Implémentée pour le personnel ; maximise le nombre de vols couverts, équilibre la charge des pilotes ensuite et respecte les indisponibilités ainsi que la limite d'un vol par pilote et par jour. |
| Communication inter-agences pour l'optimisation | Implémentée ; les serveurs échangent leurs plannings, valident le résultat avant application et refusent de démarrer si une agence configurée ne répond pas. En cas d'échec pendant l'application, une restauration est tentée et tout échec partiel est signalé. |
| Tolérance aux pannes de base de données | **Partielle** ; les erreurs serveur sont signalées, mais il n'y a pas de mécanisme de réparation ou de reprise automatique d'une base SQLite défaillante. |

## Limites de déploiement

Avant une mise en ligne, définir `BV_AGENCY_KEY`, `BV_STAFF_PASSWORD` et `BV_PILOT_PASSWORD`, et placer les agences derrière un proxy HTTPS : les échanges entre agences ne sont pas chiffrés par l'application. Les sessions sont gardées en mémoire, donc un redémarrage déconnecte les utilisateurs. La résolution des conflits entre agences s'appuie sur l'heure de chaque serveur : les horloges doivent être synchronisées (NTP).
