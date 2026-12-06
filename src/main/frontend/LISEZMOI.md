# Sources front-end compilées

`envol3d.js` est la scène 3D de la section « Envol » de la page d'accueil (Three.js).
Le navigateur charge la version compilée `src/main/resources/public/js/envol3d.min.js`,
qui contient Three.js : aucune connexion Internet n'est nécessaire à l'exécution.

Après une modification de `envol3d.js`, régénérer le fichier compilé (Node.js 18 ou plus) :

```powershell
cd src/main/frontend
npm install --no-save three@0.187.0 esbuild@0.28
npx esbuild envol3d.js --bundle --minify --format=esm --target=es2020 --legal-comments=eof --outfile=../resources/public/js/envol3d.min.js
```

## Modèle 3D

`public/img/3d/a320.glb` : Airbus A320 du dépôt [Flightradar24/fr24-3d-models](https://github.com/Flightradar24/fr24-3d-models),
issu du projet [FlightGear](https://www.flightgear.org/) (FGMEMBERS/A320-family), sous licence GPL-2.0
(texte complet : `public/img/3d/LICENSE-GPL-2.0.txt`). Il a été converti de glTF 1.0 en glTF 2.0
avec `gltf-pipeline`. Les matériaux (peinture, métal, vitrages) et la dérive orange sont appliqués dans `envol3d.js`.
