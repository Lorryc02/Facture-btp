# CLAUDE.md — DevisPro

Application de bureau Windows (Electron) pour créer des **devis** et des **factures** A4
au nom de RAZAFIMAHEFA Harry Luc (Antananarivo, Madagascar), entreprise d'étanchéité.
Le rendu doit reproduire fidèlement `reference/facture-modele.jpg`.
Modules de gestion en plus : **Salaires** (paie, avances), **Dépenses et gaz** (dépenses,
charges, bonbonnes de gaz, chantiers), **Bilan** (tableau de bord).

## Règles permanentes

- **Autonomie** : ne jamais poser de question à l'utilisateur ; en cas d'ambiguïté,
  choisir un défaut raisonnable et le noter dans `README.md` (section « Choix par défaut »).
- **Node** : utiliser Node 18+. S'il est absent (Windows), télécharger le zip portable
  officiel Node LTS win-x64 dans `.tools/node` (sans installation système) et l'ajouter
  au PATH uniquement dans les commandes lancées.
- **Dépendances** : seulement `electron` et `electron-builder` en devDependencies.
  Aucune dépendance runtime, aucun framework, aucun bundler, aucune étape de build côté interface :
  HTML + CSS + JavaScript vanilla (scripts classiques, pas de modules ES).
- **Hors-ligne à 100 %** : aucune ressource distante (pas de CDN, pas de polices web,
  correcteur orthographique désactivé).
- **Français partout** : interface, messages, commentaires du code.
- **Sécurité Electron** : `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` ;
  l'interface ne parle au système que via `window.devisPro` (défini dans `preload.js`).
- **Travail par phases** : après chaque modification, lancer `npm test` (tests unitaires)
  et, pour le rendu, `npm run selftest` puis comparer `dist/selftest/apercu.png`
  avec `reference/facture-modele.jpg`.
- Les calculs sont **uniquement** dans des fonctions pures testées : `src/js/calc.js` (documents),
  `paie.js` (salaires, avances), `depenses.js` (dépenses, gaz, chantiers), `bilan.js` (tableau de bord).
  Les fichiers `ui-*.js` n'affichent que des résultats calculés par ces modules.
  Tous les montants sont des entiers en Ariary ; quantités en centièmes entiers.
- L'en-tête d'origine de l'émetteur est dans `src/js/emetteur.js` ; l'utilisateur peut le changer
  dans « Mon entreprise » (réglage `entreprise` de settings.json, lu par `App.entreprise()`).
- **Tout texte imprimé du document est modifiable** : un nouveau libellé s'ajoute dans
  `Etat.LIBELLES` (state.js) et s'affiche avec `editable(cle)` / `[data-libelle]` (app.js).
- Interface des modules : construire le DOM avec `UI.h()` (jamais de HTML en texte) ; saisies
  par `UI.formulaire()` ; rapports imprimés par `UI.imprimerRapport()` (html.mode-rapport).
  Les données de gestion se modifient par `Gestion.modifier(nom, mutateur)` (enregistrement auto).
- **Saisie** : un champ en cours de frappe ne doit JAMAIS être retiré ou recréé dans le DOM
  (sinon le curseur saute). L'autotest tape de vrais caractères (`selftest:taper`) pour le vérifier ;
  tester toute nouvelle saisie de cette façon, pas en affectant `value`.

## Commandes

| Commande            | Rôle                                                                 |
|---------------------|----------------------------------------------------------------------|
| `npm start`         | lance l'application                                                   |
| `npm test`          | tests unitaires (`node --test`) de `calc.js`, `numberToWords.js`, `state.js`, `paie.js`, `depenses.js`, `bilan.js` |
| `npm run selftest`  | ouvre le document d'exemple, exporte `dist/selftest/apercu.pdf` + `.png`, vérifie l'interface et les modules (rapports PDF, captures `ecran-*.png`) puis quitte |
| `npm run build`     | `electron-builder --win dir` → `dist/win-unpacked/DevisPro.exe`       |
| `npm run icon`      | régénère `build/icon.ico`                                             |
| `npm run zip`       | crée `dist/DevisPro-win-unpacked.zip`                                 |

Sous Linux (conteneur, CI) : `xvfb-run -a npm run selftest -- --no-sandbox`.

## Arborescence

```
CLAUDE.md                 ces règles
README.md                 mode d'emploi + choix par défaut
package.json              scripts + configuration electron-builder
main.js                   fenêtre, IPC, fichiers, export PDF (printToPDF), mode --selftest
preload.js                pont contextBridge → window.devisPro
src/
  index.html              barre d'outils + page A4 éditable + fenêtres modales
  css/document.css        rendu de la page A4 (identique écran / impression / PDF)
  css/app.css             barre des modules, barre d'outils, modales, contrôles (masqués à l'impression)
  css/gestion.css         écrans Salaires, Dépenses et gaz, Bilan ; formulaire générique
  css/rapports.css        rapports imprimés (bulletins, état des salaires, dépenses, bilan)
  js/emetteur.js          en-tête et cachet d'origine, échéancier type
  js/state.js             état du document, libellés modifiables, colonnes, sérialisation JSON
  js/calc.js              calculs (fonctions pures) + formats (montants, quantités, dates)
  js/numberToWords.js     nombre → lettres (français, MAJUSCULES, sans traits d'union)
  js/units.js             liste des unités proposées
  js/paie.js              paie, avances, bulletins (fonctions pures)
  js/depenses.js          dépenses, bonbonnes de gaz, chantiers, charges mensuelles (fonctions pures)
  js/bilan.js             tableau de bord et alertes (fonctions pures)
  js/signature.js         dessin de la signature (canvas) + import d'image
  js/storage.js           brouillon automatique, enregistrer / ouvrir / supprimer
  js/ui.js                briques d'interface : h(), notifier, formulaire, rapports imprimés
  js/modules.js           navigation entre les onglets (Ctrl+1 … Ctrl+4)
  js/gestion.js           données de gestion chargées / enregistrées automatiquement
  js/ui-salaires.js       écran Salaires
  js/ui-depenses.js       écran Dépenses et gaz
  js/ui-bilan.js          écran Bilan
  js/autotest-gestion.js  autotest des modules (mode --selftest seulement)
  js/app.js               document : événements, rendu, barre d'outils, acomptes, historique, autotest
tests/                    calc, numberToWords, state, paie, depenses, bilan (.test.js, node --test)
scripts/                  make-icon.js (icône), zip.js (archive du build), outils.js (CRC-32)
reference/facture-modele.jpg   modèle à reproduire
docs/apercu.png           aperçu du rendu (copie de dist/selftest/apercu.png)
build/icon.ico            icône générée par scripts/make-icon.js (+ icon.png, aperçu)
.github/workflows/        build Windows + DevisPro.exe --selftest + zip (artefact et Release)
.tools/                   Node portable éventuel (ignoré par git)
dist/                     sorties (build, selftest) — ignoré par git
```

## Données utilisateur

`app.getPath('userData')` (Windows : `%APPDATA%\DevisPro`) :
`documents/*.json`, `signature.png`, `settings.json`, `brouillon.json`,
`gestion/salaires.json`, `gestion/depenses.json`, `gestion/copies/` (copie quotidienne, 30 gardées).
