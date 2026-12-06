# Baobab Voyages

Application Java de réservation de vols avec plan de cabine, gestion des pilotes et communication entre agences.

## Prérequis

- JDK 17 ou version supérieure (`java -version`)
- Apache Maven 3.8 ou version supérieure (`mvn -version`)
- Une connexion Internet au premier lancement pour télécharger les dépendances Maven

Le projet n'a pas besoin d'un serveur de base de données séparé : il utilise SQLite et crée le fichier de données indiqué au démarrage.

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

## Comptes de démonstration

| Rôle | Identifiant | Mot de passe |
| --- | --- | --- |
| Personnel | `agent` | `agence2026` |
| Pilote | `pilote` | `cockpit` |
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

La communication entre agences utilise une clé partagée définie dans le code et les comptes de démonstration ont des mots de passe connus. Avant une mise en ligne, il faut notamment configurer des secrets propres à l'installation et protéger les échanges réseau.
