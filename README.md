# DevisPro

Application Windows hors-ligne pour créer des **devis** et des **factures** A4 au nom de
RAZAFIMAHEFA Harry Luc. La page affichée **est** le formulaire : on écrit directement dessus,
et le PDF ou l'impression reproduisent le modèle `reference/facture-modele.jpg`.

Quatre onglets en haut de la fenêtre (Ctrl+1 à Ctrl+4) :
**Factures et devis**, **Salaires** (paie, avances déduites toutes seules, bulletins),
**Dépenses et gaz** (dépenses, charges, bonbonnes de gaz, coût par chantier) et
**Bilan** (tableau de bord : chiffre d'affaires, dépenses, résultat, alertes).

![Aperçu](docs/apercu.png)

## Télécharger

Page **Releases** du dépôt GitHub → « DevisPro (dernière version) » → fichier
`DevisPro-win-unpacked.zip`. Il est reconstruit et vérifié sous Windows à chaque modification
(workflow `.github/workflows/build-windows.yml`, qui lance `DevisPro.exe --selftest`).

## Utilisation

1. Décompressez `DevisPro-win-unpacked.zip`, puis lancez `DevisPro\DevisPro.exe`
   (aucune installation). Au premier lancement, Windows peut afficher « Windows a protégé
   votre ordinateur » : *Informations complémentaires* → *Exécuter quand même*
   (l'application n'est pas signée).
2. Choisissez **Devis** ou **Facture** dans la barre d'outils, puis remplissez la page :
   ville et date (cliquez sur la date pour l'agenda), destinataire, numéro, objet, lignes.
3. Lignes : **+ Ajouter une ligne** sous le tableau ; au survol d'une ligne, les boutons
   **+** (insérer dessous) et **×** (supprimer, annulable) apparaissent à droite, **↑ ↓** à gauche.
   Entrée dans la quantité ou le prix de la dernière ligne crée une nouvelle ligne.
   Une désignation peut tenir sur plusieurs lignes. L'unité se choisit dans la liste ou se tape librement.
4. **TVA** (20 % par défaut, modifiable ou désactivée), **Remise**, **Acomptes**, **Paiement**
   (espèces, virement) et **Signer** (dessin à la souris, au doigt ou au stylet, ou image importée).
   - **Remise** : cochez « Appliquer une remise » et tapez le taux (ex. 10). Le tableau affiche
     « MONTANT TOTAL » puis « MONTANT TOTAL REMISÉ (10 %) » ; la TVA et le TTC sont calculés sur le
     montant remisé. « Enlever la remise » la retire. Le bouton affiche « −10 % » tant qu'elle
     est active.
   - **Avec ou sans « MODALITÉS DE PAIEMENT »** : dans les fenêtres **Paiement** et **Acomptes**,
     la case « Imprimer le bloc MODALITÉS DE PAIEMENT ». Décochée, tout le bloc (titre,
     échéancier, espèces, compte bancaire) disparaît du document, qui passe directement du
     tableau à la phrase « Arrêtée… ». À l'écran, un rappel « MODALITÉS DE PAIEMENT masquées »
     permet de les réafficher d'un clic (il n'est jamais imprimé).
5. **Acomptes** : autant d'acomptes que nécessaire (bouton « Échéancier 20 / 30 / 50 » ou
   « + Ajouter un acompte »). Pour chacun : le pourcentage **ou** le montant en Ar (l'un met
   l'autre à jour), un libellé libre (« Début des travaux », « Fin des travaux »…) et une case
   **Déduit**. Les acomptes cochés sont retirés du total (lignes « ACOMPTE N°1 DÉDUIT (20 %) »
   puis « RESTE À PAYER »), et la phrase « Arrêtée la présente facture à la somme de: … »
   reprend le **reste à payer**. Pour une première facture, seul le premier acompte est déduit ;
   la facture suivante se crée depuis l'**Historique** (« Facture suivante » déduit l'acompte
   suivant). Un **devis** ne déduit rien par défaut : sa phrase donne le total TTC.
   L'échéancier et les moyens de paiement sont imprimés sous le titre **MODALITÉS DE PAIEMENT**
   (cliquez dessus pour les modifier). Un cadre orange, visible à l'écran seulement, signale un
   échéancier qui ne fait pas 100 %, un acompte plafonné ou un montant arrêté à zéro.
6. **Tout est modifiable** (« accès total ») :
   - **Chaque texte imprimé se change d'un clic** : « RESTE À PAYER » → « NET À PAYER »,
     « ACOMPTE N° » → « AVANCE N° », « DÉDUIT », les titres de colonnes, « MONTANT TOTAL »,
     « MODALITÉS DE PAIEMENT », « Arrêtée la présente facture à la somme de: »… Cliquez, tapez,
     Entrée ou clic ailleurs pour valider. Les montants restent calculés automatiquement.
   - **+ Colonne** (sous le tableau) : jusqu'à 3 colonnes en plus (ex. « RÉF. », « LOCAL »,
     « DÉLAI »), titre modifiable, **×** dans son titre pour la retirer.
   - **+ Titre** : un titre de section dans le tableau (« LOT 1 : ÉTANCHÉITÉ TERRASSE »), sans
     montant ni numéro ; le bouton **T** à gauche d'une ligne la transforme en titre (et inversement).
   - **Texte libre** sous l'objet et **REMARQUE** avant la phrase « Arrêtée… » : ce que vous voulez
     (garantie, conditions, délais…). Vides, ils ne sont pas imprimés.
   - **Personnaliser** (barre d'outils) : masquer les colonnes N° ou UNITE, régler les colonnes
     ajoutées (titre, largeur, ordre), et la liste de **tous** les textes du document avec
     **↺** pour revenir au texte d'origine. Ces choix sont gardés pour les documents suivants.
   - **Mon entreprise** (en haut à droite) : l'en-tête (nom, adresse, NIF…) et le cachet,
     repris aussi sur les bulletins de paie et les rapports. « Rétablir » remet ceux d'origine.
7. **Enregistrer** (Ctrl+S), **Exporter PDF** (Ctrl+E, nom proposé
   `Facture-48-ERZ-FACPRO-26.pdf`), **Imprimer** (Ctrl+P), **Nouveau** (Ctrl+N : numéro suivant
   automatique, ex. `48 /ERZ/ FACPRO /26` → `49 /ERZ/ FACPRO /26`).
8. **Historique** (Ctrl+O ou Ctrl+H) : tous les devis et factures enregistrés.
   - Recherche (numéro, client, objet, montant), filtres par type, année et statut, tri en
     cliquant sur les titres de colonnes.
   - Colonnes « Total TTC » et « Net à payer » (après acomptes déduits), statut : case
     **Payée** pour chaque facture (« À encaisser » sinon), « Facturé » / « En attente » pour
     un devis.
   - Actions : **Ouvrir**, **Facturer** (crée la facture d'un devis, même contenu, premier acompte
     déduit), **Facture suivante** (même chantier, l'acompte suivant est déduit en plus),
     **Dupliquer**, **×** (supprimer, avec confirmation).
   - Résumé en bas : net facturé, payé, à encaisser ; **Exporter la liste (Excel)** crée un
     fichier CSV de la liste affichée.

Un brouillon est gardé automatiquement toutes les 3 secondes et rouvert au lancement suivant.
À la fermeture, DevisPro prévient s'il reste des modifications non enregistrées.

## Salaires

1. **+ Employé** : nom, poste, salaire **mensuel** (fixe) ou **journalier** (par jour travaillé),
   téléphone, CIN, date d'embauche, « déclaré » (cotisations CNaPS et santé).
2. **+ Avance** : l'employé, la date, le montant, le motif. L'avance est **déduite toute seule**
   de la paie du mois ; si elle dépasse le salaire, le net reste à 0 et le reste est **reporté**
   sur les mois suivants. L'onglet **Avances** montre ce qui est déjà déduit et ce qui reste.
3. **Paie du mois** : tapez seulement les jours d'absence (mensuel) ou les jours travaillés
   (journalier), les primes / heures sup. et les autres retenues : brut, cotisations, avances
   déduites et **net à payer** se calculent pendant la frappe, avec les totaux. Un employé
   embauché ou parti en cours de mois est payé au prorata (« + N j hors contrat » s'affiche).
4. **Valider la paie du mois** : les bulletins sont figés et les déductions d'avances inscrites
   (« Rouvrir pour modifier » si besoin). Cochez ensuite **Payé** quand le salaire est remis
   (le montant remis est gardé). **Bulletins de paie (PDF)** : un bulletin par page,
   avec le net en lettres et les signatures ; **État des salaires** (PDF ou impression) avec une
   colonne d'émargement.
5. **Paramètres de paie** : jours ouvrables, taux de cotisations, IRSA (désactivé par défaut).

## Dépenses et bonbonnes de gaz

- **+ Dépense** : catégorie (gaz, matériaux, carburant, transport, outillage, main-d'œuvre
  extérieure, loyer, électricité…), libellé, **chantier**, fournisseur, quantité × prix (ou
  montant direct), paiement (espèces, virement, chèque, **à crédit**), n° de reçu.
  Recherche instantanée, filtre par catégorie, **Copier** une dépense, export Excel et PDF.
- **Bonbonnes de gaz** : **+ Achat de gaz** (nombre × prix : entre en stock et compte comme
  dépense), **− Sortie de gaz** (bonbonnes envoyées sur un chantier : leur coût, au prix moyen
  d'achat, est compté pour ce chantier ; refusée si le stock ne suffit pas), **Inventaire**
  (corrige le stock après comptage).
  Pour chaque type (12,5 kg, 35 kg, ou les vôtres) : stock, coût moyen, consommation des
  30 derniers jours, **autonomie estimée** et **alerte** quand le stock atteint le seuil.
- **Charges mensuelles** (loyer, électricité, internet…), chacune avec son mois de départ :
  un clic les ajoute aux dépenses du mois — et rattrape les mois oubliés —, sans jamais de doublon.
- **Coût par chantier** : dépenses rattachées au chantier + gaz envoyé sur le chantier.
- Période : mois, année ou tout.

## Bilan (tableau de bord)

Pour le mois ou l'année choisis : **chiffre d'affaires** (factures HT, après remise),
**encaissé** (factures marquées payées), **reste à encaisser**, **dépenses**, **salaires**,
**résultat estimé** et marge, **trésorerie** (entrées − sorties d'argent), devis.
Graphique des 12 mois (chiffre d'affaires / charges, chiffres détaillés sous le graphique),
« Où part l'argent », gaz consommé, chantiers les plus coûteux, **Rapport PDF**.
L'encadré **À faire** signale tout seul : factures impayées depuis plus de 30 jours, gaz
bientôt épuisé, paie du mois précédent non validée, avances encore à déduire, devis sans
réponse, charges du mois à créer, dettes fournisseurs, stock de gaz négatif, IRSA à activer.

**Sauvegarde** (en haut à droite) copie toutes les données (documents, salaires, dépenses,
réglages, signature) dans le dossier choisi, par exemple une clé USB.

## Où sont mes données ?

Dans `%APPDATA%\DevisPro\` (tapez ce chemin dans l'Explorateur) :

| Fichier            | Contenu                                         |
|--------------------|-------------------------------------------------|
| `documents\*.json` | un fichier par devis / facture enregistré        |
| `signature.png`    | la signature mémorisée (PNG transparent)         |
| `settings.json`    | réglages (dernier dossier PDF, couleur d'encre…) |
| `brouillon.json`   | le document en cours (sauvegarde automatique)    |
| `gestion\salaires.json` | employés, avances, paies (enregistré automatiquement) |
| `gestion\depenses.json` | dépenses, gaz, charges mensuelles (idem)        |
| `gestion\copies\`  | une copie de sécurité par jour des deux fichiers ci-dessus (30 jours gardés) |

Pour une sauvegarde, utilisez le bouton **Sauvegarde** ou copiez simplement ce dossier.

## Modifier l'en-tête (adresse, téléphone, NIF…)

Depuis l'application : bouton **Mon entreprise**. L'en-tête et le cachet d'origine (utilisés
tant que rien n'est changé, et par « Rétablir ») sont dans **`src/js/emetteur.js`**.

## Pour le développeur

```
npm install          # electron + electron-builder (dépendances de développement uniquement)
npm start            # lance l'application
npm test             # tests unitaires (calculs, nombres en lettres, document, paie, dépenses, bilan)
npm run selftest     # document d'exemple → dist/selftest/apercu.pdf + apercu.png + rapport.txt
npm run build        # dist/win-unpacked/DevisPro.exe
npm run zip          # dist/DevisPro-win-unpacked.zip
npm run icon         # régénère build/icon.ico
```

Sous Linux : `xvfb-run -a npm run selftest -- --no-sandbox`.
L'autotest vérifie aussi l'interface (203 contrôles : totaux, TVA, remise, acomptes, paiement,
avec / sans modalités, lignes, frappe clavier réelle, textes modifiés, colonnes et titres ajoutés,
enregistrement, historique, document de plusieurs pages, puis les modules Salaires, Dépenses et
gaz, Bilan avec leurs rapports PDF et des captures d'écran `dist/selftest/ecran-*.png`). L'exécutable accepte la même option :
`DevisPro.exe --selftest --selftest-dir=C:\chemin\sortie`.

Le workflow GitHub Actions `.github/workflows/build-windows.yml` refait le build sous Windows,
lance `DevisPro.exe --selftest` et publie le zip dans l'onglet *Actions* du dépôt.

Si le build Windows s'arrête sur « Cannot create symbolic link » (winCodeSign), mettez
`"signAndEditExecutable": false` dans `package.json` (section `build.win`) ; en dernier recours,
utilisez `@electron/packager`. Si Node 18+ manque, téléchargez le zip portable officiel
Node LTS win-x64 dans `.tools/node` et ajoutez ce dossier au PATH de la console.

## Taille du build

| Élément                            | Taille  |
|------------------------------------|---------|
| `dist/win-unpacked/` (18 fichiers) | 320 Mo  |
| dont `DevisPro.exe` (Electron 44)  | 235 Mo  |
| `dist/DevisPro-win-unpacked.zip`   | 141 Mo  |

Seule la langue française de Chromium est gardée (`electronLanguages: ["fr"]`), le code est
dans `resources/app.asar`.

## Choix par défaut

Pris sans pouvoir demander, à revoir si besoin :

- **Dossier** : la racine du dépôt tient lieu de dossier `devis-pro/`. L'image modèle est
  enregistrée sous `reference/facture-modele.jpg` (le cahier des charges citait aussi
  `modele-facture.jpg`).
- **Node** : Node 22 était déjà présent dans l'environnement de build, donc pas de Node portable.
- **Polices** (celles de Windows, rien n'est téléchargé) : Arial pour l'en-tête et le tableau,
  Bookman Old Style pour le nom (sinon Georgia, puis Times New Roman), Calibri pour la phrase
  d'arrêté, comme sur le modèle.
- **Mise en page** : marges PDF de 12 mm, plus un retrait intérieur de 5 mm sur les côtés et
  12 mm en haut pour retrouver la position du modèle (positions vérifiées à ±1 mm).
- **Libellés** : « FACTURE N°: » collé au numéro et « TVA 20% » comme sur le modèle ;
  « MONTANT TOTAL » pour le total HT ; lignes « Acompte n°1 (20 %) » et « Reste à payer ».
- **Date** : « 1er » pour le premier jour du mois ; mois avec une majuscule (« 14 Septembre 2026 »).
- **Remise** : en pourcentage du MONTANT TOTAL (avant TVA), arrondie à l'ariary. Le tableau
  n'affiche que la ligne demandée « MONTANT TOTAL REMISÉ (x %) » (le montant de la remise se lit
  par différence ; il figure dans la colonne « Remise » de l'export Excel de l'historique). Les
  acomptes en % portent sur le TTC remisé. « Nouveau » ne reprend pas la remise (propre à
  chaque client) mais garde le choix avec / sans modalités.
- **Saisie des montants** : « 150.000 » ou « 45,000 » (un seul séparateur suivi de 3 chiffres)
  sont lus comme des milliers dans les prix et montants en Ariary ; « 12,5 » reste décimal.
  Les quantités gardent la virgule décimale (« 1.500 » = 1,5). « Ar » ou « Ariary » à la fin
  d'un montant est accepté.
- **Grands montants** : une valeur trop longue pour sa case (prix à 9 chiffres, quantité de
  10 000, unité « Rouleau »…) est affichée en plus petit au lieu d'être coupée.
- **Lignes** : une nouvelle ligne est vide (le montant s'affiche quand quantité et prix sont
  saisis) ; toutes les lignes sont numérotées ; une quantité ou un prix négatif est accepté
  (remise) ; une saisie invalide vaut 0.
- **Modalités de paiement imprimées** : titre en gras souligné « MODALITÉS DE PAIEMENT », puis
  une ligne par acompte (« Acompte n°1  20 %  Début des travaux  236 400 Ar  (déduit) »), puis
  « PAIEMENT : EN ESPECES » et « NUMERO DU COMPTE BANCAIRE : BRED … » (virement coché par
  défaut). Le titre disparaît s'il n'y a rien dessous. Mobile Money a été retiré.
- **Acomptes** : orthographe « acompte » (avec un seul c). Les pourcentages s'appliquent au
  total TTC et sont arrondis sur leur cumul : 20 % + 30 % + 50 % font exactement le total, sans
  écart d'un ariary. Un acompte déduit ne fait jamais passer le reste à payer sous zéro (au-delà,
  il est plafonné et signalé). Le montant arrêté est toujours le reste à payer : identique au TTC
  tant qu'aucun acompte n'est déduit (cas normal d'un devis). L'échéancier
  type 20 / 30 / 50 (Début des travaux / Mi-parcours des travaux / Fin des travaux) se modifie
  dans `src/js/emetteur.js`. Passer un devis en facture déduit d'office le premier acompte s'il
  n'y en a aucun de déduit (revenir aussitôt en devis annule cette déduction). « Nouveau »
  reprend l'échéancier en pourcentages : un acompte saisi en Ar est converti en %. Les documents de l'ancienne version avec une « avance » sont
  convertis en un acompte déduit.
- **Signature** : deux cases, « Afficher la signature » et « Afficher le cachet » ; encre bleue
  (noire au choix) ; à l'import, le fond blanc est rendu transparent (option) ; la signature
  se pose sur la partie droite du cachet ; encre du cachet `#2A2EAE`, relevée sur le modèle.
- **Numérotation** : « Nouveau » part du dernier document créé du même type (sinon du numéro
  affiché, sinon `1 /ERZ/ FACPRO /AA` ou `1 /ERZ/ DEVIS /AA`) et saute tout numéro déjà pris.
  Basculer Devis ↔ Facture donne le numéro suivant de l'autre série (revenir rend l'ancien
  numéro) : jamais de devis numéroté « FACPRO » ni de doublon. « Dupliquer » donne le numéro
  suivant et la date du jour. « Nouveau » garde le type, la ville, la TVA, l'échéancier
  d'acomptes (facture : seul le premier déduit), le paiement et les options de signature du
  document précédent.
- **Brouillon** : écrit toutes les 3 s ; il est rouvert au lancement même après « Quitter sans
  enregistrer » (rien n'est perdu ; il reste marqué « Non enregistré »).
- **Hors-ligne strict** : correcteur orthographique désactivé (il téléchargerait des
  dictionnaires) et toute requête réseau de la page est bloquée.
- **Montant au-delà de 999 999 999 999 Ar** : la phrase d'arrêté affiche « (MONTANT HORS LIMITE) ».
- **Historique** : la liste lit les fichiers `documents\*.json` (une copie faite à la main dans
  l'Explorateur, du type « … - Copie.json », est ignorée). Le statut « Payée » est enregistré
  directement dans la facture, avec la date. L'export Excel est un CSV (séparateur « ; »,
  dates jj/mm/aaaa, montants sans espaces) qui s'ouvre directement dans Excel.
- **Limite connue** : une désignation si longue qu'une seule ligne du tableau dépasse une page
  entière (environ 70 lignes de texte) ne peut pas être coupée proprement : scindez-la en
  plusieurs lignes du tableau.
- **Textes modifiables** : un texte modifié est gardé dans le document (et repris par
  « Nouveau ») ; effacé entièrement, il reste vide (rien n'est imprimé à sa place) ; **↺** dans
  « Personnaliser » rend le texte d'origine. Le numéro de l'acompte suit le texte (« AVANCE N° »
  → « AVANCE N°1 »). Au plus 3 colonnes ajoutées (largeur 5 à 30 % chacune), pour que la
  désignation garde au moins 20 % de la largeur. Une ligne-titre ne compte pas dans le total et
  n'a pas de numéro. Longueur : 300 caractères par texte, 120 par titre de colonne (un message
  prévient si on dépasse). Dans « Mon entreprise », des lignes d'en-tête effacées restent vides.
  Un titre de colonne trop long passe à la ligne entre les mots ; si un mot seul ne tient pas,
  sa police est réduite (jusqu'à 6 pt) : il n'est jamais masqué ni coupé au milieu. Quand la
  place manque, « Personnaliser » indique la largeur réellement appliquée à une colonne ajoutée.
- **Salaires — calculs** : mensuel = salaire de base − salaire × jours d'absence ÷ 26 (jours
  ouvrables, modifiable) + primes ; journalier = jours × taux + primes. Un employé « déclaré »
  paie CNaPS 1 % et santé 1 % (employeur : 13 % et 5 %, affichés pour information et comptés
  dans le bilan) ; taux modifiables dans « Paramètres de paie ». Pas de plafond CNaPS appliqué.
  **IRSA désactivé par défaut** : le barème proposé (0 % jusqu'à 350 000, puis 5 / 10 / 15 /
  20 %, minimum 3 000 Ar, réduction 2 000 Ar par personne à charge) est à **vérifier** avant de
  l'activer ; il est nul jusqu'au seuil exonéré, puis au moins le minimum. Le bilan signale
  quand des employés déclarés dépassent ce seuil alors que l'IRSA est désactivé.
  Embauche ou départ en cours de mois : les jours ouvrés (lundi-samedi) hors contrat sont retirés
  comme des absences. Un employé qui n'est plus « en activité » doit avoir une date de départ
  (aujourd'hui par défaut) ; il reste dans la paie jusqu'à ce jour, et dans tout mois où il a un
  bulletin ou une saisie. Les « autres retenues » ne peuvent pas dépasser ce qui reste du brut
  (le surplus non retenu est noté sur le bulletin). Montants arrondis à l'ariary.
- **Validation de la paie** : les mois se valident dans l'ordre (un mois commencé mais non
  validé bloque la validation du suivant) et se rouvrent dans l'ordre inverse. À la validation,
  les paramètres de paie sont figés avec les bulletins (un changement de taux ensuite ne modifie
  pas un mois validé). « Payé » ne se coche qu'après la validation et garde le montant remis.
  Rouvrir un mois recalcule ses bulletins avec les salaires et paramètres actuels : la demande de
  confirmation liste les nets qui changeraient.
- **Avances** : déduites de la plus ancienne à la plus récente, sans jamais rendre le net
  négatif ; le reste est reporté au mois suivant. Elles ne sont « inscrites » (onglet Avances)
  qu'à la validation du mois ; avant, la déduction est provisoire et recalculée à chaque saisie.
  Une avance déjà déduite ne peut ni être supprimée, ni descendre sous le montant déduit, ni
  être datée après le premier mois où elle a été déduite. « Ne plus déduire le reste » clôt une
  avance (remboursée autrement, ou abandonnée au départ de l'employé). Quand deux mois sont
  ouverts en même temps, une avance n'est jamais retenue deux fois.
- **Bilan — règles** : un mois passé dont la paie n'a jamais été saisie ni validée ne compte
  pas de salaire (rien n'est inventé) ; le mois en cours compte toujours, « provisoire » tant
  qu'il n'est pas validé. L'alerte « paie non validée » ne vise que le mois précédent, et
  seulement s'il a été commencé ou si des mois plus anciens ont déjà été validés.
  Les achats de gaz comptent dans les dépenses au moment de l'achat ; le coût d'un chantier, lui,
  compte le gaz **envoyé** sur ce chantier (au coût moyen), pas celui acheté.
  Une facture faite à partir d'une autre facture (facture d'acompte puis facture de solde) ne
  compte pas deux fois dans le chiffre d'affaires, et la facture remplacée ne reste pas « à
  encaisser ». Payée, une facture remplacée ne compte dans l'encaissé que pour la différence avec
  la suivante (ce qui a été réglé entre les deux) : l'encaissé d'un chantier ne dépasse jamais son
  total. Même règle pour le résumé de l'Historique. La trésorerie compte les salaires à la date où ils sont **payés**. La catégorie
  « Cotisations sociales et IRSA versées » n'est pas ajoutée aux charges (déjà comptées dans les
  salaires) : elle sert à suivre les versements.
- **Gaz** : types proposés « Bonbonne 12,5 kg » (seuil 3) et « Bonbonne 35 kg » (seuil 2), prix
  à 0 jusqu'au premier achat (le prix d'achat est retenu comme prix habituel si la case est
  cochée). Un type jamais acheté ni utilisé ne déclenche pas d'alerte. Les bonbonnes sont
  valorisées au **coût moyen pondéré** recalculé à chaque achat : un achat plus récent ne change
  pas le coût des sorties passées. Une sortie plus grande que le stock est refusée ; un stock
  devenu négatif (achat supprimé…) est signalé, à corriger par un achat ou un inventaire.
  L'autonomie se calcule sur le rythme des 30 derniers jours, mesuré sur les jours réellement
  écoulés depuis le premier mouvement (au moins 7 jours, pour ne pas affoler au début).
- **Charges mensuelles** : chaque charge a un mois de départ (le mois en cours par défaut). Le
  bouton crée les mois manquants depuis ce mois-là (12 mois en arrière au plus) ; une dépense de
  charge supprimée par erreur redevient « à créer ». Une charge enregistrée avant cette version,
  sans mois de départ, ne concerne que le mois en cours.
- **Export Excel** : fichier CSV séparé par des points-virgules, quantités avec une virgule
  décimale (« 2,5 »), comme l'attend Excel en français. Les noms de dossiers de sauvegarde
  portent la date et l'heure locales.
- **Enregistrement des salaires et dépenses** : automatique, 0,6 s après chaque modification
  (pas de bouton « Enregistrer »), et forcé à la fermeture ; une copie par jour est gardée
  (30 jours). Un fichier abîmé n'est jamais écrasé : il est mis de côté
  (`salaires.illisible-<date>.json`) et la dernière copie lisible est rechargée, avec un message.
  Si le fichier existe mais ne peut pas être lu (bloqué par un autre programme), rien n'est
  enregistré tant que DevisPro n'a pas été relancé.
- **Équipe de vérification** : quatre relectures indépendantes (code, interface avec vraies
  frappes, calculs et français, mise en page PDF sur ~110 PDF) ont été menées ; leurs constats
  ont tous été corrigés et sont couverts par l'autotest.
- **Vérification du build** : l'environnement de build est sous Linux, où un `.exe` Windows ne
  peut pas être lancé. Le code empaqueté (`app.asar`) a passé l'autotest complet avec
  Electron, et le workflow GitHub Actions lance réellement `DevisPro.exe` sous Windows.
