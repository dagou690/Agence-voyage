# Sources front-end compilées

Scènes 3D (Three.js) du site :

- `core.js` : monde partagé (ciel, mer de nuages, A320, cabine en coupe avec ses sièges, hublot, caméra).
- `envol3d.js` : section « Envol » de la page d'accueil (vol au-dessus des nuages, cabine par zones, plongée vers le hublot).
- `cabine3d.js` : cabine 3D interactive de `plan.html` (survol, sélection, « Vue depuis ce siège »).

Le navigateur charge les versions compilées de `src/main/resources/public/js/3d/` :
`envol3d.js`, `cabine3d.js` et un morceau commun `commun-<hash>.js` qui contient Three.js.
Aucune connexion Internet n'est nécessaire à l'exécution.

Après une modification, régénérer les fichiers compilés (Node.js 18 ou plus) :

```powershell
cd src/main/frontend
npm install --no-save three@0.187.0 esbuild@0.28
Remove-Item ../resources/public/js/3d/* -ErrorAction SilentlyContinue
npx esbuild envol3d.js cabine3d.js --bundle --splitting --minify --format=esm --target=es2022 --legal-comments=eof --outdir=../resources/public/js/3d --entry-names=[name] --chunk-names=commun-[hash]
```

Si le serveur tourne déjà, recopier ensuite `src/main/resources/public` vers `target/classes/public`
(ou relancer `mvn compile exec:java`).

## Modèle 3D

`public/img/3d/a320.glb` : Airbus A320 du dépôt [Flightradar24/fr24-3d-models](https://github.com/Flightradar24/fr24-3d-models),
issu du projet [FlightGear](https://www.flightgear.org/) (FGMEMBERS/A320-family), sous licence GPL-2.0
(texte complet : `public/img/3d/LICENSE-GPL-2.0.txt`). Il a été converti de glTF 1.0 en glTF 2.0
avec `gltf-pipeline`. Les matériaux (peinture, métal, vitrages) et la dérive orange sont appliqués dans `core.js`.
