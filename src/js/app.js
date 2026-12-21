/*
 * app.js — branchements des événements et rendu de la page.
 *
 * La page A4 est le formulaire : chaque champ modifie le document courant
 * (magasin de state.js), puis les montants, totaux, phrase d'arrêté et
 * blocs imprimés sont recalculés (calc.js, numberToWords.js).
 */
(function () {
  'use strict';

  const api = window.devisPro;
  const $ = (selecteur, racine) => (racine || document).querySelector(selecteur);
  const $$ = (selecteur, racine) => Array.from((racine || document).querySelectorAll(selecteur));

  const magasin = Etat.creerMagasin();
  let signatureDataUrl = null;   // signature mémorisée (userData/signature.png)
  let reglages = {};
  let padSignature = null;
  let modeSelftest = false;

  const el = {
    page: $('#page'),
    emetteur: $('#emetteur'),
    ville: $('#champ-ville'),
    dateTexte: $('#date-texte'),
    date: $('#champ-date'),
    destinataire: $('#champ-destinataire'),
    libelleNumero: $('#libelle-numero'),
    numero: $('#champ-numero'),
    objet: $('#champ-objet'),
    tableau: $('#tableau'),
    colonnes: $('#colonnes-tableau'),
    enteteTableau: $('#entete-tableau'),
    corps: $('#corps-lignes'),
    introduction: $('#champ-introduction'),
    remarque: $('#champ-remarque'),
    blocRemarque: $('#bloc-remarque'),
    blocFin: $('#bloc-fin'),
    paiements: $('#paiements'),
    titreModalites: $('#titre-modalites'),
    echeancier: $('#echeancier'),
    aideModalites: $('#aide-modalites'),
    aidePaiement: $('#aide-paiement'),
    modalites: $('#modalites'),
    modalitesMasquees: $('#modalites-masquees'),
    alertes: $('#alertes-ecran'),
    arretePhrase: $('#arrete-phrase'),
    arreteDebut: $('#arrete-debut'),
    arreteLettres: $('#arrete-lettres'),
    arreteChiffres: $('#arrete-chiffres'),
    zoneSignature: $('#zone-signature'),
    cachet: $('#cachet'),
    imageSignature: $('#image-signature'),
    aideSignature: $('#aide-signature'),
    etat: $('#etat-document'),
    unites: $('#liste-unites'),
    notification: $('#notification')
  };

  // ===========================================================================
  // Petites aides
  // ===========================================================================

  /** Crée un élément avec classe et texte. */
  function creer(balise, classe, texte) {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  }

  const formaterQuantiteOuVide = (q) => (q === null ? '' : Calc.formaterQuantite(q));
  const formaterPrixOuVide = (pu) => (pu === null ? '' : Calc.formaterMontant(pu));
  const libelleType = (type) => (type === 'devis' ? 'Devis' : 'Facture');


  /**
   * Affiche une notification en bas de la fenêtre.
   * @param {string} message
   * @param {'info'|'succes'|'erreur'} genre
   * @param {{libelle: string, action: Function}} [bouton]
   */
  function notifier(message, genre, bouton) {
    UI.notifier(message, genre, bouton); // une seule notification pour toute l'application (ui.js)
  }

  /** Question native avec boutons en français ; renvoie l'index du bouton choisi. */
  function question(options) {
    return api.question(options);
  }

  // ===========================================================================
  // Éléments fixes : en-tête, cachet, unités
  // ===========================================================================

  /** En-tête et cachet de l'entreprise : ceux des réglages (« Mon entreprise »), sinon emetteur.js. */
  function entreprise() {
    const e = reglages.entreprise || {};
    // Une liste vidée volontairement reste vide ; défaut seulement si rien n'a jamais été réglé
    const lignes = (v, defaut) => (Array.isArray(v) ? v.map(String) : defaut.slice());
    return {
      nom: typeof e.nom === 'string' ? e.nom : Emetteur.nom,
      lignes: lignes(e.lignes, Emetteur.lignes),
      cachetNom: typeof e.cachetNom === 'string' ? e.cachetNom : Emetteur.cachet.nom,
      cachetLignes: lignes(e.cachetLignes, Emetteur.cachet.lignes)
    };
  }

  function construireEntete() {
    const ent = entreprise();
    el.emetteur.replaceChildren(creer('div', 'nom', ent.nom));
    ent.lignes.forEach((ligne) => el.emetteur.append(creer('div', '', ligne)));
    el.cachet.replaceChildren(creer('div', 'nom', ent.cachetNom));
    ent.cachetLignes.forEach((ligne) => el.cachet.append(creer('div', '', ligne)));
  }

  function construireElementsFixes() {
    construireEntete();
    el.unites.replaceChildren(...Unites.LISTE.map((u) => {
      const option = document.createElement('option');
      option.value = u;
      return option;
    }));
  }

  // ===========================================================================
  // Textes modifiables (« accès total ») : chaque texte imprimé se change d'un clic
  // ===========================================================================

  /** Élément de texte imprimé modifiable (contenteditable, texte seul). */
  function editable(cle, classe) {
    const e = creer('span', 'libelle-editable' + (classe ? ' ' + classe : ''));
    e.contentEditable = 'plaintext-only';
    e.spellcheck = false;
    e.dataset.libelle = cle;
    e.title = 'Cliquez pour modifier ce texte';
    e.textContent = Etat.libelle(magasin.doc, cle);
    return e;
  }

  /** Met un texte à jour sans jamais toucher à l'élément en cours de saisie (le curseur ne saute pas). */
  function majTexte(element, texteVoulu) {
    if (!element) return;
    const actif = document.activeElement;
    if (actif && (element === actif || element.contains(actif))) return;
    if (element.textContent !== texteVoulu) element.textContent = texteVoulu;
  }

  /** Rafraîchit tous les textes modifiables de la page (sauf celui qu'on est en train de taper). */
  function rafraichirLibelles() {
    const doc = magasin.doc;
    $$('[data-libelle]', el.page).forEach((e) => majTexte(e, Etat.libelle(doc, e.dataset.libelle)));
    $$('.libelle-editable[data-colonne]', el.page).forEach((e) => {
      const c = doc.colonnes.find((x) => x.id === e.dataset.colonne);
      if (c) majTexte(e, c.titre);
    });
    ajusterEntetes();
  }

  /** « ACOMPTE N° » + 1 → « ACOMPTE N°1 » ; un texte qui ne finit pas par « ° » prend une espace. */
  function numeroApres(texteLibelle, n) {
    return (!texteLibelle || /[°º#]\s*$/.test(texteLibelle) ? '' : ' ') + n;
  }

  // ===========================================================================
  // Lignes du tableau
  // ===========================================================================

  const LARGEURS = Object.freeze({ num: 8, unite: 7, quantite: 9, pu: 13, montant: 13 });
  const ENTETES = Object.freeze({
    num: 'colNum', designation: 'colDesignation', unite: 'colUnite', quantite: 'colQuantite', pu: 'colPu', montant: 'colMontant'
  });

  /**
   * Colonnes visibles du tableau, dans l'ordre, avec leur largeur en % :
   * N° (masquable), désignation, colonnes ajoutées, UNITE (masquable), quantité, prix, montant.
   * La désignation prend le reste (au moins 20 %) ; les colonnes ajoutées rétrécissent si besoin.
   */
  function colonnesTableau(doc) {
    const cols = [];
    if (!doc.masquer.num) cols.push({ cle: 'num', largeur: LARGEURS.num });
    cols.push({ cle: 'designation', largeur: 0 });
    doc.colonnes.forEach((c) => cols.push({ cle: 'extra', colonne: c, largeur: c.largeur }));
    if (!doc.masquer.unite) cols.push({ cle: 'unite', largeur: LARGEURS.unite });
    cols.push({ cle: 'quantite', largeur: LARGEURS.quantite }, { cle: 'pu', largeur: LARGEURS.pu }, { cle: 'montant', largeur: LARGEURS.montant });
    const fixes = cols.filter((c) => c.cle !== 'designation' && c.cle !== 'extra').reduce((t, c) => t + c.largeur, 0);
    const extras = cols.filter((c) => c.cle === 'extra');
    const disponible = 100 - fixes - 20;
    let totalExtras = extras.reduce((t, c) => t + c.largeur, 0);
    if (totalExtras > disponible) {
      extras.forEach((c) => { c.largeur = Math.floor((c.largeur * disponible / totalExtras) * 10) / 10; });
      totalExtras = extras.reduce((t, c) => t + c.largeur, 0);
    }
    cols.find((c) => c.cle === 'designation').largeur = Math.round((100 - fixes - totalExtras) * 10) / 10;
    return cols;
  }

  /** Cellule d'en-tête du tableau : son titre se modifie d'un clic. */
  function celluleEntete(col) {
    const th = creer('th', 'th-' + col.cle);
    if (col.cle === 'extra') {
      const titre = creer('span', 'libelle-editable');
      titre.contentEditable = 'plaintext-only';
      titre.spellcheck = false;
      titre.dataset.colonne = col.colonne.id;
      titre.title = 'Cliquez pour modifier le titre de la colonne';
      titre.textContent = col.colonne.titre;
      const retirer = boutonLigne('retirer-colonne', '×', 'Retirer cette colonne');
      retirer.classList.add('retirer-colonne', 'ecran-seulement');
      retirer.dataset.colonne = col.colonne.id;
      th.append(titre, retirer);
    } else {
      th.append(editable(ENTETES[col.cle]));
    }
    return th;
  }

  function zoneTexteLigne(cle, valeur, etiquette, placeholder) {
    const zone = creer('textarea', 'champ ' + cle);
    zone.rows = 1;
    zone.spellcheck = false;
    zone.placeholder = placeholder;
    zone.dataset.cle = cle;
    zone.value = valeur;
    zone.setAttribute('aria-label', etiquette);
    return zone;
  }

  /**
   * Construit la ligne <tr> n° `index` (`numero` = numéro affiché, null pour un titre de section).
   * Boutons d'écran : ↑ ↓ T à gauche, + × à droite.
   */
  function creerLigne(index, ligne, numero, cols) {
    const tr = creer('tr', 'ligne' + (ligne.type === 'titre' ? ' titre' : ''));
    tr.dataset.index = String(index);
    const gauche = creer('span', 'actions-ligne actions-gauche ecran-seulement');
    gauche.append(boutonLigne('monter', '↑', 'Monter la ligne'), boutonLigne('descendre', '↓', 'Descendre la ligne'),
      boutonLigne('basculer-titre', 'T', ligne.type === 'titre' ? 'Transformer en ligne normale' : 'Transformer en titre de section (sans montant)'));
    const droite = creer('span', 'actions-ligne actions-droite ecran-seulement');
    droite.append(boutonLigne('inserer', '+', 'Insérer une ligne en dessous'), boutonLigne('supprimer', '×', 'Supprimer la ligne'));

    if (ligne.type === 'titre') {
      const cellules = [];
      if (cols[0].cle === 'num') cellules.push(creer('td', 'c-num'));
      const td = creer('td', 'c-titre');
      td.colSpan = cols.length - cellules.length;
      td.append(zoneTexteLigne('designation', ligne.designation, 'Titre de section', 'Titre de section (ex. LOT 1 : ÉTANCHÉITÉ TERRASSE)'), droite);
      cellules.push(td);
      cellules[0].append(gauche);
      tr.append(...cellules);
      return tr;
    }

    const cellules = cols.map((col) => {
      if (col.cle === 'num') {
        const td = creer('td', 'c-num');
        td.append(creer('span', 'numero-ligne', String(numero)));
        return td;
      }
      if (col.cle === 'designation') {
        const td = creer('td', 'c-designation');
        td.append(zoneTexteLigne('designation', ligne.designation, 'Désignation ligne ' + numero, 'Désignation'));
        return td;
      }
      if (col.cle === 'extra') {
        const td = creer('td', 'c-extra');
        const zone = zoneTexteLigne('extra', ligne.extra[col.colonne.id] || '', col.colonne.titre || 'Colonne ajoutée', '');
        zone.dataset.colonne = col.colonne.id;
        td.append(zone);
        return td;
      }
      if (col.cle === 'unite') {
        const td = creer('td', 'c-unite');
        const unite = champLigne('unite', 'Unité', ligne.unite);
        unite.setAttribute('list', 'liste-unites');
        td.append(unite);
        return td;
      }
      if (col.cle === 'quantite') {
        const td = creer('td', 'c-quantite');
        const quantite = champLigne('quantite', 'Quantité', formaterQuantiteOuVide(ligne.quantite));
        quantite.inputMode = 'decimal';
        td.append(quantite);
        return td;
      }
      if (col.cle === 'pu') {
        const td = creer('td', 'c-pu');
        const pu = champLigne('prixUnitaire', 'Prix unitaire', formaterPrixOuVide(ligne.prixUnitaire));
        pu.classList.add('pu');
        pu.inputMode = 'numeric';
        td.append(pu);
        return td;
      }
      const td = creer('td', 'c-montant');
      td.append(creer('span', 'montant'), droite);
      return td;
    });
    cellules[0].append(gauche);
    tr.append(...cellules);
    return tr;
  }

  function champLigne(cle, libelle, valeur) {
    const input = creer('input', 'champ ' + cle.toLowerCase());
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.dataset.cle = cle;
    input.value = valeur;
    input.setAttribute('aria-label', libelle);
    return input;
  }

  function boutonLigne(action, symbole, titre) {
    const b = creer('button', '', symbole);
    b.type = 'button';
    b.tabIndex = -1;
    b.dataset.action = action;
    b.title = titre;
    return b;
  }

  /** Reconstruit le tableau (colonnes, en-tête, lignes) après un changement de structure ou une ouverture. */
  function afficherLignes() {
    const doc = magasin.doc;
    const cols = colonnesTableau(doc);
    el.colonnes.replaceChildren(...cols.map((c) => {
      const col = creer('col');
      col.style.width = c.largeur + '%';
      return col;
    }));
    el.enteteTableau.replaceChildren(...cols.map(celluleEntete));
    let numero = 0;
    const trs = doc.lignes.map((l, i) => creerLigne(i, l, l.type === 'titre' ? null : ++numero, cols));
    const derniere = trs.pop();
    el.corps.replaceChildren(...trs);
    // La dernière ligne est placée avec les totaux pour ne jamais en être séparée ;
    // les lignes de total sont recréées (les colonnes ont pu changer)
    el.blocFin.replaceChildren(derniere);
    rafraichirCalculs();
    lignesDom().forEach(ajusterLigne);
    ajusterEntetes();
  }

  const lignesDom = () => $$('tr.ligne', el.tableau);

  /**
   * Titre de colonne trop long pour sa case : il passe à la ligne entre les mots, et sa police est
   * réduite par paliers si un mot seul ne tient pas (jamais coupé au milieu d'un mot ni masqué).
   */
  function ajusterEntetes() {
    $$('th', el.enteteTableau).forEach((th) => {
      if (!th.clientWidth) return; // page masquée (autre module) : refait à son affichage
      const texte = $('[data-libelle], .libelle-editable', th);
      if (!texte) return;
      // Le texte peut mordre sur la petite marge intérieure (0,3 mm), comme « QUANTITE » sur le modèle
      const plage = document.createRange();
      plage.selectNodeContents(texte);
      const deborde = () => plage.getBoundingClientRect().width > th.clientWidth - 0.5;
      th.style.fontSize = '';
      for (const taille of [8, 7.5, 7, 6.5, 6]) {
        if (!deborde()) return;
        th.style.fontSize = taille + 'pt';
      }
    });
  }

  /**
   * Une valeur trop longue pour sa case (prix à 9 chiffres, quantité de 10 000, « Rouleau »…)
   * n'est jamais coupée : marges réduites puis police réduite par paliers. La mesure faite à
   * l'écran vaut pour l'impression (même largeur de tableau).
   */
  function ajusterLargeur(element) {
    if (!element) return;
    const td = element.closest('td');
    const utile = () => {
      const style = getComputedStyle(td);
      return td.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    };
    const deborde = () => (element.tagName === 'INPUT'
      ? element.scrollWidth > element.clientWidth + 0.5
      : element.getBoundingClientRect().width > utile() + 0.5);
    if (!td.classList.contains('serre') && !element.style.fontSize && !deborde()) return;
    td.classList.remove('serre');
    element.style.fontSize = '';
    if (!deborde()) return;
    td.classList.add('serre');
    for (const taille of [null, 9.5, 9, 8.5, 8, 7.5, 7, 6.5]) {
      element.style.fontSize = taille ? taille + 'pt' : '';
      if (!deborde()) return;
    }
  }

  /** Ajuste les cellules à largeur fixe d'une ligne (unité, quantité, prix, montant). */
  function ajusterLigne(tr) {
    ['.unite', '.quantite', '.pu', '.montant'].forEach((selecteur) => ajusterLargeur($(selecteur, tr)));
  }

  /** Réaffiche les quantités et prix au format (« 3,00 », « 75 000 »). */
  function reformaterChamps() {
    lignesDom().forEach((tr) => {
      const l = magasin.doc.lignes[Number(tr.dataset.index)];
      if (!l || l.type === 'titre') return;
      $('.quantite', tr).value = formaterQuantiteOuVide(l.quantite);
      $('.pu', tr).value = formaterPrixOuVide(l.prixUnitaire);
      ajusterLigne(tr);
    });
  }

  function focaliserLigne(index, selecteur) {
    const tr = lignesDom()[index];
    // Une ligne de titre n'a ni quantité ni prix : on se rabat sur sa désignation
    const champ = tr && (($(selecteur || '.designation', tr)) || $('.designation', tr));
    if (champ) champ.focus();
  }

  function ajouterLigne(apres, type) {
    const position = apres === undefined ? magasin.doc.lignes.length : apres + 1;
    magasin.modifier((doc) => doc.lignes.splice(position, 0, Etat.nouvelleLigne(type)), 'structure');
    afficherLignes();
    focaliserLigne(position);
  }

  function supprimerLigne(index) {
    const doc = magasin.doc;
    const retiree = Etat.cloner(doc.lignes[index]);
    magasin.modifier((d) => {
      d.lignes.splice(index, 1);
      if (!d.lignes.length) d.lignes.push(Etat.nouvelleLigne());
    }, 'structure');
    afficherLignes();
    focaliserLigne(Math.min(index, magasin.doc.lignes.length - 1));
    notifier('Ligne ' + (index + 1) + ' supprimée.', 'info', {
      libelle: 'Annuler',
      action: () => {
        magasin.modifier((d) => {
          const vide = d.lignes.length === 1 && d.lignes[0].type !== 'titre' && !d.lignes[0].designation && d.lignes[0].quantite === null
            && d.lignes[0].prixUnitaire === null && !d.lignes[0].unite;
          if (vide) d.lignes.splice(0, 1);
          d.lignes.splice(Math.min(index, d.lignes.length), 0, retiree);
        }, 'structure');
        afficherLignes();
        focaliserLigne(Math.min(index, magasin.doc.lignes.length - 1));
      }
    });
  }

  /** Titre de section ↔ ligne normale (les valeurs saisies sont gardées). */
  function basculerTitre(index) {
    magasin.modifier((d) => {
      const l = d.lignes[index];
      l.type = l.type === 'titre' ? 'article' : 'titre';
    }, 'structure');
    afficherLignes();
    focaliserLigne(index);
  }

  /** Ajoute une colonne au tableau et place le curseur sur son titre. */
  function ajouterColonne() {
    const doc = magasin.doc;
    if (doc.colonnes.length >= Etat.MAX_COLONNES) {
      notifier('Trois colonnes ajoutées au plus : retirez-en une avec le × de son titre.', 'erreur');
      return;
    }
    const colonne = Etat.nouvelleColonne(doc);
    magasin.modifier((d) => d.colonnes.push(colonne), 'structure');
    afficherLignes();
    const titre = $('.libelle-editable[data-colonne="' + colonne.id + '"]', el.enteteTableau);
    if (titre) {
      titre.focus();
      document.getSelection().selectAllChildren(titre);
    }
    notifier('Colonne ajoutée : tapez son titre. Elle se règle aussi dans « Personnaliser ».');
  }

  async function retirerColonne(id) {
    const doc = magasin.doc;
    const colonne = doc.colonnes.find((c) => c.id === id);
    if (!colonne) return;
    const remplie = doc.lignes.some((l) => (l.extra[id] || '').trim());
    if (remplie) {
      const choix = await question({
        type: 'warning',
        message: 'Retirer la colonne « ' + (colonne.titre || 'sans titre') + ' » ?',
        detail: 'Le texte saisi dans cette colonne sera effacé.',
        boutons: ['Retirer', 'Annuler'],
        defaut: 1,
        annuler: 1
      });
      if (choix !== 0) return;
    }
    magasin.modifier((d) => {
      d.colonnes = d.colonnes.filter((c) => c.id !== id);
      d.lignes.forEach((l) => { delete l.extra[id]; });
    }, 'structure');
    afficherLignes();
  }

  function deplacerLigne(index, sens) {
    const cible = index + sens;
    if (cible < 0 || cible >= magasin.doc.lignes.length) return;
    magasin.modifier((d) => {
      const [l] = d.lignes.splice(index, 1);
      d.lignes.splice(cible, 0, l);
    }, 'structure');
    afficherLignes();
    focaliserLigne(cible);
  }

  // ===========================================================================
  // Rendu du document
  // ===========================================================================

  /** Affiche tout le document courant (ouverture, nouveau, brouillon). */
  function afficherDocument() {
    const doc = magasin.doc;
    el.ville.value = doc.ville;
    el.date.value = doc.date;
    el.destinataire.value = doc.destinataire;
    el.numero.value = doc.numero;
    el.objet.value = doc.objet;
    el.introduction.value = doc.introduction;
    el.remarque.value = doc.remarque;
    afficherLignes();
    ajusterZonesTexte();
  }

  /** Recalcule et affiche tout ce qui dépend des données (montants, totaux, arrêté…). */
  function rafraichirCalculs() {
    const doc = magasin.doc;
    const totaux = Calc.calculerTotaux(doc);

    // Montants des lignes (vides tant que quantité et prix ne sont pas saisis)
    lignesDom().forEach((tr) => {
      const i = Number(tr.dataset.index);
      const l = doc.lignes[i];
      const montant = $('.montant', tr);
      if (!l || !montant) return;
      const complet = l.quantite !== null && l.prixUnitaire !== null;
      const texteMontant = complet ? Calc.formaterMontant(totaux.montants[i]) : '';
      if (montant.textContent !== texteMontant) {
        montant.textContent = texteMontant;
        ajusterLargeur(montant);
      }
    });

    rafraichirTotaux(totaux);

    // Date, type, numéro
    el.dateTexte.textContent = Calc.formaterDateLongue(doc.date) || 'Choisir la date';
    el.libelleNumero.dataset.libelle = doc.type === 'devis' ? 'numeroDevis' : 'numeroFacture';

    // Phrase d'arrêté (début modifiable) : montant arrêté = reste à payer
    el.arreteDebut.dataset.libelle = doc.type === 'devis' ? 'arreteDevis' : 'arreteFacture';
    let lettres;
    try {
      lettres = NombreEnLettres.montantEnLettres(totaux.arrete);
    } catch {
      lettres = '(MONTANT HORS LIMITE)';
    }
    el.arreteLettres.textContent = lettres;
    el.arreteChiffres.textContent = '(Ar ' + Calc.formaterMontant(totaux.arrete) + ')';

    // Textes libres : imprimés seulement s'ils sont remplis
    el.introduction.classList.toggle('vide', !doc.introduction.trim());
    el.blocRemarque.classList.toggle('vide', !doc.remarque.trim());
    rafraichirLibelles();

    rafraichirModalites(totaux);
    rafraichirAlertes(totaux);
    rafraichirSignature();
    rafraichirBarreOutils(totaux);
  }

  /**
   * Ligne vide puis lignes de totaux dans le bloc de fin du tableau, MISES À JOUR EN PLACE :
   * une ligne n'est recréée que si sa structure change, jamais pendant qu'on tape son texte ;
   * la dernière ligne du tableau (rangée dans ce bloc) n'est jamais déplacée.
   * Chaque libellé est fait de morceaux : { cle } = texte modifiable, { texte } = partie calculée.
   */
  function rafraichirTotaux(t) {
    const doc = magasin.doc;
    const cols = colonnesTableau(doc);
    const avecNum = cols[0].cle === 'num';
    const nbLibelle = cols.length - (avecNum ? 1 : 0) - 2;
    const pct = (v) => Calc.formaterPourcent(v) + '\u00A0%';

    const specs = [{ cle: 'espace' }];
    specs.push({ cle: 'ht', parties: [{ cle: 'totalHt' }], valeur: t.ht });
    if (t.remiseActive) {
      specs.push({ cle: 'remise', parties: [{ cle: 'totalRemise' }, { texte: ' (' + pct(t.tauxRemise) + ')' }], valeur: t.htRemise });
    }
    if (t.tvaActive) {
      specs.push({ cle: 'tva', parties: [{ cle: 'tva' }, { texte: ' ' + Calc.formaterPourcent(t.taux) + '%' }], valeur: t.tva });
      specs.push({ cle: 'ttc', parties: [{ cle: 'ttc' }], valeur: t.ttc });
    }
    // Acomptes déduits (autant qu'il y en a), puis le reste à payer
    t.acomptes.forEach((a, i) => {
      if (!a.deduit || a.montantDeduit <= 0) return;
      const acompte = doc.acomptes[i];
      const parties = [
        { cle: 'acompte' },
        { texte: numeroApres(Etat.libelle(doc, 'acompte'), i + 1) + ' ' },
        { cle: 'acompteDeduit' }
      ];
      // Acompte saisi en Ar : pas de pourcentage ; acompte plafonné : pourcentage réellement déduit
      if (!(acompte && acompte.mode === 'montant' && !a.plafonne)) {
        parties.push({ texte: ' (' + pct(a.plafonne ? a.pourcentDeduit : a.pourcent) + ')' });
      }
      specs.push({ cle: 'acompte-' + (i + 1), classe: 'acompte', parties, valeur: a.montantDeduit });
    });
    if (t.totalAcomptes > 0) specs.push({ cle: 'reste', parties: [{ cle: 'reste' }], valeur: t.reste });

    const forme = [avecNum, nbLibelle, cols.length].join('/');
    const signature = (spec) => forme + '|' + (spec.parties || []).map((p) => (p.cle ? 'c:' + p.cle : 't')).join(',');
    const derniere = $('tr.ligne', el.blocFin);
    const existantes = new Map($$('tr[data-total]', el.blocFin).map((tr) => [tr.dataset.total, tr]));
    let ancre = derniere;
    specs.forEach((spec) => {
      let tr = existantes.get(spec.cle);
      existantes.delete(spec.cle);
      if (tr && tr.dataset.signature !== signature(spec)) {
        tr.remove();
        tr = null;
      }
      if (!tr) {
        tr = construireLigneTotal(spec, avecNum, nbLibelle, cols.length);
        tr.dataset.signature = signature(spec);
      }
      majLigneTotal(tr, spec);
      const attendue = ancre ? ancre.nextSibling : el.blocFin.firstChild;
      if (tr !== attendue) el.blocFin.insertBefore(tr, attendue);
      ancre = tr;
    });
    existantes.forEach((tr) => tr.remove());
  }

  function construireLigneTotal(spec, avecNum, nbLibelle, nbColonnes) {
    const tr = creer('tr', spec.cle === 'espace' ? 'espace' : 'total' + (spec.classe ? ' ' + spec.classe : ''));
    tr.dataset.total = spec.cle;
    if (spec.cle === 'espace') {
      for (let i = 0; i < nbColonnes; i++) tr.append(creer('td', i === 0 && avecNum ? 'vide' : ''));
      return tr;
    }
    const libelleTd = creer('td', 'libelle');
    libelleTd.colSpan = nbLibelle;
    spec.parties.forEach((partie) => libelleTd.append(partie.cle ? editable(partie.cle) : creer('span', 'calcule')));
    const valeurTd = creer('td', 'valeur');
    valeurTd.colSpan = 2;
    if (avecNum) tr.append(creer('td', 'vide'));
    tr.append(libelleTd, valeurTd);
    return tr;
  }

  function majLigneTotal(tr, spec) {
    if (spec.cle === 'espace') return;
    const morceaux = $('td.libelle', tr).children;
    spec.parties.forEach((partie, i) => {
      if (partie.cle) majTexte(morceaux[i], Etat.libelle(magasin.doc, partie.cle));
      else if (morceaux[i].textContent !== partie.texte) morceaux[i].textContent = partie.texte;
    });
    const valeur = $('td.valeur', tr);
    const texteValeur = Calc.formaterMontant(spec.valeur);
    if (valeur.textContent !== texteValeur) valeur.textContent = texteValeur;
  }

  /**
   * Bloc « MODALITÉS DE PAIEMENT » : échéancier des acomptes, puis moyens de paiement
   * cochés (espèces, virement), MIS À JOUR EN PLACE (leurs textes se modifient d'un clic).
   * Le titre n'apparaît que s'il y a quelque chose dessous.
   */
  function rafraichirModalites(t) {
    const doc = magasin.doc;

    const lignes = $$(':scope > .ligne-acompte', el.echeancier);
    doc.acomptes.forEach((a, i) => {
      let ligne = lignes[i];
      if (!ligne) {
        ligne = creerLigneEcheancier();
        el.echeancier.append(ligne);
      }
      majLigneEcheancier(ligne, a, t.acomptes[i], i);
    });
    lignes.slice(doc.acomptes.length).forEach((l) => l.remove());

    const p = doc.paiement;
    synchroniserPaiement('especes', p.especes, () => [editable('paiementEspeces', 'libelle'), creer('span', 'deux-points', ':'),
      editable('valeurEspeces', 'valeur')], () => {});
    synchroniserPaiement('virement', p.virement.actif, () => [editable('compteBancaire', 'libelle'), creer('span', 'deux-points', ':'),
      creer('span', 'valeur')], (ligne) => {
      const valeur = [p.virement.banque.trim(), p.virement.compte.trim()].filter(Boolean).join('  ');
      const span = ligne.children[2];
      if (span.textContent !== valeur) span.textContent = valeur;
    });

    const vide = !doc.acomptes.length && !p.especes && !p.virement.actif;
    el.titreModalites.hidden = vide;
    // Option « sans » : tout le bloc (titre, échéancier, paiements) disparaît du document
    el.modalites.classList.toggle('masquees', !doc.afficherModalites);
    el.aideModalites.hidden = doc.acomptes.length > 0;
    el.aidePaiement.hidden = p.especes || p.virement.actif;
  }

  /** Ligne d'échéancier : « Acompte n°1  20 %  Début des travaux  236 400 Ar  (déduit) ». */
  function creerLigneEcheancier() {
    const ligne = creer('div', 'ligne-acompte');
    const n = creer('span', 'n-acompte');
    n.append(editable('acompteEcheancier'), creer('span', 'num'));
    const etat = creer('span', 'etat-acompte vide');
    const contenu = creer('span', 'contenu');
    contenu.append('(', editable('deduitEcheancier'), creer('span', 'plafond'), ')');
    ligne.contenuDeduit = contenu; // rattaché seulement quand l'acompte est déduit
    etat.append();
    ligne.append(n, creer('span', 'pourcent-acompte'), creer('span', 'libelle-acompte'), creer('span', 'montant-acompte'), etat);
    return ligne;
  }

  function majLigneEcheancier(ligne, a, calcul, i) {
    const [n, pourcent, libelleA, montant, etat] = ligne.children;
    const doc = magasin.doc;
    const textes = [
      [$('.num', n), numeroApres(Etat.libelle(doc, 'acompteEcheancier'), i + 1)],
      [pourcent, (a.mode === 'montant' ? '≈\u00A0' : '') + Calc.formaterPourcent(calcul.pourcent) + '\u00A0%'],
      [libelleA, a.libelle.trim()],
      [montant, montantAr(calcul.montant)],
      [$('.plafond', ligne.contenuDeduit), calcul.plafonne ? '\u00A0: ' + montantAr(calcul.montantDeduit) : '']
    ];
    textes.forEach(([e, texteVoulu]) => { if (e.textContent !== texteVoulu) e.textContent = texteVoulu; });
    const deduit = calcul.deduit && calcul.montantDeduit > 0;
    if (deduit && ligne.contenuDeduit.parentNode !== etat) etat.append(ligne.contenuDeduit);
    if (!deduit && ligne.contenuDeduit.parentNode === etat) ligne.contenuDeduit.remove();
    etat.classList.toggle('vide', !deduit);
  }

  /** Ligne de moyen de paiement présente seulement si le moyen est coché (espèces avant virement). */
  function synchroniserPaiement(cle, actif, construire, maj) {
    let ligne = $(':scope > .ligne-paiement[data-cle="' + cle + '"]', el.paiements);
    if (!actif) {
      if (ligne) ligne.remove();
      return;
    }
    if (!ligne) {
      ligne = creer('div', 'ligne-paiement');
      ligne.dataset.cle = cle;
      ligne.append(...construire());
      const suivante = cle === 'especes' ? $(':scope > .ligne-paiement[data-cle="virement"]', el.paiements) : null;
      el.paiements.insertBefore(ligne, suivante);
    }
    maj(ligne);
  }

  /**
   * Alertes affichées à l'écran seulement (jamais imprimées) : échéancier qui ne tombe pas
   * juste, acompte plafonné, montant arrêté nul ou négatif.
   */
  function rafraichirAlertes(t) {
    const alertes = [];
    if (t.acomptes.length && t.ttc > 0 && t.montantEcheancier !== t.ttc) {
      alertes.push('L’échéancier fait ' + Calc.formaterPourcent(t.pourcentEcheancier) + '\u00A0% ('
        + montantAr(t.montantEcheancier) + ') au lieu de 100\u00A0% (' + montantAr(t.ttc) + ').');
    }
    t.acomptes.forEach((a, i) => {
      if (a.plafonne) {
        alertes.push('Les acomptes déduits dépassent le total : l’acompte n°' + (i + 1) + ' est plafonné à ' + montantAr(a.montantDeduit) + '.');
      }
    });
    if (t.arrete < 0) alertes.push('Le montant arrêté est négatif (' + montantAr(t.arrete) + ') : vérifiez les remises.');
    else if (t.arrete === 0 && t.totalAcomptes > 0) alertes.push('Tous les acomptes sont déduits : le document est arrêté à ZERO ARIARY.');
    el.alertes.replaceChildren(...alertes.map((texteAlerte) => creer('div', '', '⚠ ' + texteAlerte)));
    el.alertes.hidden = !alertes.length;
  }

  /** Cachet et image de signature selon les cases « Afficher ». */
  function rafraichirSignature() {
    const doc = magasin.doc;
    const avecImage = !!(doc.afficherSignature && signatureDataUrl);
    el.cachet.hidden = !doc.afficherCachet;
    el.imageSignature.hidden = !avecImage;
    if (avecImage && el.imageSignature.getAttribute('src') !== signatureDataUrl) {
      el.imageSignature.src = signatureDataUrl;
    }
    el.aideSignature.hidden = avecImage;
    el.aideSignature.textContent = signatureDataUrl
      ? 'Signature masquée — cliquez pour l’afficher'
      : 'Cliquez sur « Signer » pour ajouter la signature';
  }

  /** États de la barre d'outils, titre de la fenêtre et indicateur « modifié ». */
  function rafraichirBarreOutils(totaux) {
    const doc = magasin.doc;
    const t = totaux || Calc.calculerTotaux(doc);
    $$('.bascule-type button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === doc.type)));
    indicateur($('#btn-tva'), t.tvaActive ? Calc.formaterPourcent(t.taux) + ' %' : 'non');
    indicateur($('#btn-remise'), t.remiseActive ? '−' + Calc.formaterPourcent(t.tauxRemise) + '\u00A0%' : '');
    const deduits = t.acomptes.filter((a) => a.deduit && a.montantDeduit > 0).length;
    indicateur($('#btn-acomptes'), t.acomptes.length
      ? (deduits ? '−' + Calc.formaterPourcent(t.ttc > 0 ? Math.round(t.totalAcomptes * 10000 / t.ttc) / 100 : 0) + '\u00A0%' : String(t.acomptes.length))
      : '');
    $('#btn-acomptes').title = t.acomptes.length
      ? pluriel(t.acomptes.length, 'acompte', 'acomptes') + ' dans l’échéancier, dont ' + pluriel(deduits, 'déduit', 'déduits')
        + (deduits ? ' (' + montantAr(t.totalAcomptes) + ')' : '')
      : 'Acomptes : échéancier de paiement et acomptes déduits';

    const modifie = magasin.estModifie();
    el.etat.classList.toggle('modifie', modifie);
    el.etat.textContent = modifie ? '● Non enregistré' : (doc.id ? 'Enregistré' : 'Nouveau');
    el.etat.title = modifie
      ? 'Des modifications ne sont pas encore enregistrées (Ctrl+S). Un brouillon est gardé automatiquement.'
      : (doc.id ? 'Toutes les modifications sont enregistrées.' : 'Nouveau document, pas encore enregistré.');
    document.title = 'DevisPro — ' + libelleType(doc.type) + ' ' + (doc.numero || '') + (modifie ? ' •' : '');
  }

  function indicateur(bouton, texte) {
    let badge = $('.indicateur', bouton);
    if (!texte) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = creer('span', 'indicateur');
      bouton.append(badge);
    }
    badge.textContent = texte;
  }

  /** Repli si le navigateur ne gère pas `field-sizing: content` : hauteur des zones de texte. */
  const tailleAuto = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
  function ajusterZonesTexte(cible) {
    if (tailleAuto) return;
    (cible ? [cible] : $$('textarea.champ', el.page)).forEach((ta) => {
      ta.style.height = 'auto';
      ta.style.height = ta.scrollHeight + 'px';
    });
  }

  // ===========================================================================
  // Saisie sur la page
  // ===========================================================================

  function brancherPage() {
    el.page.addEventListener('input', (e) => {
      const cible = e.target;
      if (cible.tagName === 'TEXTAREA') ajusterZonesTexte(cible);

      // Texte imprimé modifié d'un clic (« RESTE À PAYER » → « NET À PAYER », titre de colonne…)
      if (cible.classList && cible.classList.contains('libelle-editable')) {
        const texte = cible.textContent.replace(/\s*\n\s*/g, ' ');
        // Le texte n'est pas coupé pendant la frappe (le curseur sauterait) : on prévient seulement
        const limite = cible.dataset.colonne ? Etat.MAX_TITRE_COLONNE : Etat.MAX_LIBELLE;
        if (texte.length > limite && !cible.dataset.tropLong) {
          cible.dataset.tropLong = '1';
          notifier('Texte trop long : seuls les ' + limite + ' premiers caractères seront enregistrés.', 'erreur');
        } else if (texte.length <= limite) delete cible.dataset.tropLong;
        if (cible.closest('thead')) ajusterEntetes();
        if (cible.dataset.colonne) {
          magasin.modifier((doc) => {
            const c = doc.colonnes.find((x) => x.id === cible.dataset.colonne);
            if (c) c.titre = texte;
          }, 'libelle');
        } else {
          const cle = cible.dataset.libelle;
          magasin.modifier((doc) => {
            if (texte === Etat.LIBELLES[cle]) delete doc.libelles[cle];
            else doc.libelles[cle] = texte;
          }, 'libelle');
        }
        return;
      }

      if (cible.dataset.cle) {
        const index = Number(cible.closest('tr.ligne').dataset.index);
        const cle = cible.dataset.cle;
        const texte = cible.value;
        magasin.modifier((doc) => {
          const l = doc.lignes[index];
          if (cle === 'quantite') l.quantite = texte.trim() ? Calc.lireDecimal(texte) : null;
          else if (cle === 'prixUnitaire') l.prixUnitaire = texte.trim() ? Calc.lireEntier(texte) : null;
          else if (cle === 'extra') l.extra[cible.dataset.colonne] = texte;
          else l[cle] = texte;
        }, 'ligne');
        if (cle !== 'designation' && cle !== 'extra') ajusterLargeur(cible);
        return;
      }
      const champ = cible.dataset.champ;
      if (champ) magasin.modifier((doc) => { doc[champ] = cible.value; }, champ);
    });

    // En quittant un champ numérique, on le réaffiche au format
    el.page.addEventListener('focusout', (e) => {
      const cible = e.target;
      if (cible.dataset.cle !== 'quantite' && cible.dataset.cle !== 'prixUnitaire') return;
      const tr = cible.closest('tr.ligne');
      const l = tr && magasin.doc.lignes[Number(tr.dataset.index)];
      if (!l) return;
      cible.value = cible.dataset.cle === 'quantite'
        ? formaterQuantiteOuVide(l.quantite)
        : formaterPrixOuVide(l.prixUnitaire);
      ajusterLargeur(cible);
    });

    // Entrée dans la quantité / le prix de la dernière ligne : nouvelle ligne
    el.page.addEventListener('keydown', (e) => {
      const cible = e.target;
      // Texte modifiable : une seule ligne, Entrée ou Échap = terminé
      if (cible.classList && cible.classList.contains('libelle-editable') && (e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault();
        cible.blur();
        return;
      }
      if (e.key !== 'Enter' || !cible.dataset || !['unite', 'quantite', 'prixUnitaire'].includes(cible.dataset.cle)) return;
      e.preventDefault();
      const index = Number(cible.closest('tr.ligne').dataset.index);
      if (index === magasin.doc.lignes.length - 1) ajouterLigne(index);
      else focaliserLigne(index + 1, '.' + cible.classList[1]);
    });

    // Boutons de ligne (↑ ↓ + ×)
    el.tableau.addEventListener('click', (e) => {
      const bouton = e.target.closest('button[data-action]');
      if (!bouton) return;
      const action = bouton.dataset.action;
      if (action === 'retirer-colonne') {
        retirerColonne(bouton.dataset.colonne);
        return;
      }
      const index = Number(bouton.closest('tr.ligne').dataset.index);
      if (action === 'inserer') ajouterLigne(index);
      else if (action === 'supprimer') supprimerLigne(index);
      else if (action === 'monter') deplacerLigne(index, -1);
      else if (action === 'descendre') deplacerLigne(index, 1);
      else if (action === 'basculer-titre') basculerTitre(index);
    });

    $('#btn-ajouter-ligne').addEventListener('click', () => ajouterLigne());
    $('#btn-ajouter-titre').addEventListener('click', () => ajouterLigne(undefined, 'titre'));
    $('#btn-ajouter-colonne').addEventListener('click', ajouterColonne);

    // Date : le texte « 14 Septembre 2026 » ouvre le sélecteur
    el.dateTexte.addEventListener('click', () => {
      try {
        el.date.showPicker();
      } catch {
        el.date.focus();
      }
    });
    el.date.addEventListener('change', () => {
      if (!el.date.value) {
        el.date.value = magasin.doc.date;
        return;
      }
      magasin.modifier((doc) => { doc.date = el.date.value; }, 'date');
    });

    el.zoneSignature.addEventListener('click', () => ouvrirSigner());
  }

  // ===========================================================================
  // Barre d'outils
  // ===========================================================================

  /** Avant de remplacer le document courant : propose d'enregistrer. Renvoie false pour annuler. */
  async function confirmerAbandon() {
    if (!magasin.estModifie()) return true;
    const choix = await question({
      message: 'Le document en cours contient des modifications non enregistrées.',
      detail: 'Voulez-vous les enregistrer avant de continuer ?',
      boutons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'],
      defaut: 0,
      annuler: 2
    });
    if (choix === 0) return actionEnregistrer();
    return choix === 1;
  }

  /**
   * Numéro du prochain document d'un type : le premier entier du dernier numéro
   * créé de ce type est incrémenté (« 48 /ERZ/ FACPRO /26 » → « 49 /ERZ/ FACPRO /26 »).
   */
  async function prochainNumero(type) {
    let documents = [];
    try {
      documents = await Stockage.lister();
    } catch {
      documents = [];
    }
    const memeType = documents
      .filter((d) => d.type === type && String(d.numero || '').trim())
      .sort((a, b) => String(b.creeLe || '').localeCompare(String(a.creeLe || '')));
    const actuel = magasin.doc;
    let numero;
    if (memeType.length) numero = Calc.incrementerNumero(memeType[0].numero);
    else if (actuel.type === type && actuel.numero.trim()) numero = Calc.incrementerNumero(actuel.numero);
    else numero = Etat.numeroParDefaut(type);
    // Un numéro déjà pris (par une facture ou un devis) n'est jamais réutilisé
    const pris = new Set(documents.map((d) => String(d.numero || '').trim().toLowerCase()));
    for (let essai = 0; essai < 1000 && pris.has(numero.trim().toLowerCase()); essai++) numero = Calc.incrementerNumero(numero);
    return numero;
  }

  async function actionNouveau() {
    if (!(await confirmerAbandon())) return;
    const actuel = magasin.doc;
    const doc = Etat.documentVierge();
    // On garde les réglages du document précédent (type, ville, TVA, échéancier, paiement, signature) ;
    // dans l'échéancier repris, seul le premier acompte est déduit sur une facture
    doc.type = actuel.type;
    doc.ville = actuel.ville || doc.ville;
    doc.tva = Etat.cloner(actuel.tva);
    doc.acomptes = Etat.echeancierPourNouveau(Etat.cloner(actuel.acomptes), doc.type, Calc.calculerTotaux(actuel));
    doc.paiement = Etat.cloner(actuel.paiement);
    doc.afficherCachet = actuel.afficherCachet;
    doc.afficherSignature = actuel.afficherSignature;
    doc.afficherModalites = actuel.afficherModalites;
    // Mise en forme reprise : textes modifiés, colonnes ajoutées (vides), colonnes masquées
    doc.libelles = Etat.cloner(actuel.libelles);
    doc.colonnes = Etat.cloner(actuel.colonnes);
    doc.masquer = Etat.cloner(actuel.masquer);
    doc.numero = await prochainNumero(doc.type);
    magasin.remplacer(doc, true);
    notifier((doc.type === 'devis' ? 'Nouveau devis n° ' : 'Nouvelle facture n° ') + doc.numero);
    el.destinataire.focus();
  }

  let enregistrementEnCours = null;

  /** Enregistre le document (un double-clic ou Ctrl+S répété ne crée jamais deux fichiers). */
  function actionEnregistrer() {
    if (!enregistrementEnCours) {
      enregistrementEnCours = enregistrer().finally(() => { enregistrementEnCours = null; });
    }
    return enregistrementEnCours;
  }

  async function enregistrer() {
    try {
      const envoye = Etat.cloner(magasin.doc);
      const enregistre = await Stockage.enregistrer(envoye);
      const identite = { id: enregistre.id, creeLe: enregistre.creeLe, modifieLe: enregistre.modifieLe };
      Object.assign(envoye, identite);
      magasin.modifier((doc) => Object.assign(doc, identite), 'identifiant');
      magasin.marquerEnregistre(envoye);
      await Stockage.ecrireBrouillon(magasin, true);
      const d = magasin.doc;
      reglages = await Stockage.ecrireReglages({
        ville: d.ville,
        tva: d.tva,
        paiement: d.paiement,
        afficherCachet: d.afficherCachet,
        afficherSignature: d.afficherSignature
      });
      notifier((d.type === 'devis' ? 'Devis ' : 'Facture ') + d.numero + (d.type === 'devis' ? ' enregistré.' : ' enregistrée.'), 'succes');
      return true;
    } catch (erreur) {
      notifier('Enregistrement impossible : ' + erreur.message, 'erreur');
      return false;
    }
  }

  async function actionPdf() {
    reformaterChamps();
    const doc = magasin.doc;
    try {
      const resultat = await api.exporterPdf(Calc.nomFichierPdf(doc.type, doc.numero));
      if (!resultat) return;
      if (resultat.erreur) {
        notifier(resultat.erreur, 'erreur');
        return;
      }
      notifier('PDF enregistré : ' + resultat.chemin, 'succes', {
        libelle: 'Ouvrir',
        action: () => api.ouvrirFichier(resultat.chemin)
      });
    } catch (erreur) {
      notifier('Export PDF impossible : ' + erreur.message, 'erreur');
    }
  }

  async function actionImprimer() {
    reformaterChamps();
    try {
      const r = await api.imprimer();
      if (!r.succes && r.raison && !/cancel/i.test(r.raison)) {
        const raison = /printer/i.test(r.raison)
          ? 'aucune imprimante n’est installée ou accessible'
          : 'l’impression a échoué (' + r.raison + ')';
        notifier('Impression impossible : ' + raison + '. Utilisez « Exporter PDF ».', 'erreur');
      }
    } catch (erreur) {
      notifier('Impression impossible : ' + erreur.message, 'erreur');
    }
  }

  // Mémoire de la dernière bascule Devis / Facture (remise à zéro à chaque changement de document)
  let bascule = { numeros: {}, deductionAuto: false };

  /**
   * Bascule Devis / Facture.
   *  - Le document prend le numéro suivant de la bonne série (devis ↔ facture) : jamais de
   *    devis numéroté « FACPRO » ni de doublon ; revenir au type précédent lui rend son numéro.
   *  - Devis devenu facture sans acompte déduit : le premier acompte est déduit (première facture) ;
   *    revenir aussitôt en devis annule cette déduction automatique.
   */
  async function changerType(type) {
    const doc = magasin.doc;
    if (doc.type === type) return;
    const ancienType = doc.type;
    bascule.numeros[ancienType] = doc.numero;
    const numero = bascule.numeros[type] || await prochainNumero(type);
    const deduirePremier = type === 'facture' && doc.acomptes.length > 0 && !doc.acomptes.some((a) => a.deduit);
    const annulerDeduction = type === 'devis' && bascule.deductionAuto && doc.acomptes.length > 0
      && doc.acomptes[0].deduit && doc.acomptes.slice(1).every((a) => !a.deduit);
    magasin.modifier((d) => {
      d.type = type;
      if (numero) d.numero = numero;
      if (deduirePremier) d.acomptes[0].deduit = true;
      if (annulerDeduction) d.acomptes[0].deduit = false;
    }, 'type');
    bascule.deductionAuto = deduirePremier;
    if (numero) el.numero.value = numero;
    const messages = [];
    if (numero) messages.push('Numéro : ' + numero + '.');
    if (deduirePremier) messages.push('Première facture : l’acompte n°1 est déduit (modifiable dans « Acomptes »).');
    if (messages.length) notifier((type === 'devis' ? 'Devis. ' : 'Facture. ') + messages.join(' '));
  }

  function brancherBarreOutils() {
    $('#btn-nouveau').addEventListener('click', actionNouveau);
    $('#btn-historique').addEventListener('click', ouvrirHistorique);
    $('#btn-enregistrer').addEventListener('click', actionEnregistrer);
    $('#btn-pdf').addEventListener('click', actionPdf);
    $('#btn-imprimer').addEventListener('click', actionImprimer);
    $$('.bascule-type button').forEach((b) => b.addEventListener('click', () => changerType(b.dataset.type)));
    $('#btn-tva').addEventListener('click', ouvrirTva);
    $('#btn-remise').addEventListener('click', ouvrirRemise);
    $('#btn-acomptes').addEventListener('click', ouvrirAcomptes);
    $('#btn-paiement').addEventListener('click', ouvrirPaiement);
    $('#btn-signer').addEventListener('click', ouvrirSigner);
    $('#btn-personnaliser').addEventListener('click', ouvrirPersonnaliser);
    $('#btn-entreprise').addEventListener('click', ouvrirEntreprise);

    // Raccourcis clavier
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const touche = e.key.toLowerCase();
      const actions = { s: actionEnregistrer, n: actionNouveau, o: ouvrirHistorique, h: ouvrirHistorique, p: actionImprimer, e: actionPdf };
      if (!actions[touche]) return;
      if (window.Modules && Modules.actif() !== 'documents') return;
      e.preventDefault();
      if ($('dialog[open]') && touche !== 's') return;
      actions[touche]();
    });

    // Toutes les modales : boutons « Fermer / OK / × »
    $$('dialog.modale').forEach((d) => {
      d.addEventListener('click', (e) => {
        if (e.target.closest('[data-fermer]')) d.close();
      });
    });

    // TVA, Paiement, Acomptes : Entrée dans un champ = OK
    $$('#modale-tva, #modale-remise, #modale-paiement, #modale-acomptes').forEach((d) => {
      d.addEventListener('keydown', (e) => {
        const c = e.target;
        if (e.key !== 'Enter' || e.isComposing || c.tagName !== 'INPUT' || c.type === 'checkbox') return;
        e.preventDefault();
        c.dispatchEvent(new Event('change', { bubbles: true }));
        d.close();
      });
    });

    // Champs numériques des fenêtres : contenu sélectionné à l'arrivée (taper « 30 » remplace « 20 »)
    let aSelectionner = null;
    document.addEventListener('focusin', (e) => {
      const c = e.target;
      if (c.matches && c.matches('dialog input[inputmode="decimal"], dialog input[inputmode="numeric"]')) {
        c.select();
        aSelectionner = c;
      }
    });
    document.addEventListener('mouseup', (e) => {
      if (aSelectionner && e.target === aSelectionner) e.preventDefault();
      aSelectionner = null;
    });
  }

  // ===========================================================================
  // Historique des factures et devis : recherche, filtres, tri, totaux, statut
  // « payée », facturer un devis, facture suivante, export Excel
  // ===========================================================================

  let documentsListes = [];
  const triHistorique = { cle: 'date', sens: -1 };
  const LIBELLES_STATUT = {
    payee: 'Payée',
    'a-encaisser': 'À encaisser',
    soldee: 'Soldée',
    'devis-facture': 'Facturé',
    'devis-attente': 'En attente'
  };

  const pluriel = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);
  const montantAr = (n) => Calc.formaterMontant(n) + '\u00A0Ar';

  /** Devis dont une facture a été tirée (« Facturer ») → numéro de cette facture. */
  function devisFactures() {
    const factures = new Map();
    documentsListes.forEach((d) => {
      if (d.type === 'facture' && d.origine && d.origine.type === 'devis') factures.set(d.origine.id, d.numero);
    });
    return factures;
  }

  /** Statut d'un document de l'historique (clé de LIBELLES_STATUT). */
  function statutDocument(d, factures) {
    if (d.type === 'facture') {
      if (d.payee) return 'payee';
      return d.arrete > 0 ? 'a-encaisser' : 'soldee';
    }
    return factures.has(d.id) ? 'devis-facture' : 'devis-attente';
  }

  async function ouvrirHistorique() {
    try {
      documentsListes = await Stockage.lister();
    } catch (erreur) {
      notifier('Historique illisible : ' + erreur.message, 'erreur');
      return;
    }
    $('#recherche-documents').value = '';
    remplirAnnees();
    remplirHistorique();
    $('#modale-historique').showModal();
    $('#recherche-documents').focus();
  }

  function remplirAnnees() {
    const select = $('#filtre-annee');
    const choisie = select.value;
    const annees = [...new Set(documentsListes.map((d) => String(d.date || '').slice(0, 4)))]
      .filter((a) => /^\d{4}$/.test(a)).sort().reverse();
    const option = (valeur, texte) => {
      const o = creer('option', '', texte);
      o.value = valeur;
      return o;
    };
    select.replaceChildren(option('', 'Toutes les années'), ...annees.map((a) => option(a, a)));
    select.value = annees.includes(choisie) ? choisie : '';
  }

  /** Documents qui passent la recherche et les filtres. */
  function documentsFiltres(factures) {
    const recherche = $('#recherche-documents').value.trim().toLowerCase().replace(/\s+/g, ' ');
    const type = $('#filtre-type').value;
    const annee = $('#filtre-annee').value;
    const statut = $('#filtre-statut').value;
    return documentsListes.filter((d) => {
      if (type && d.type !== type) return false;
      if (annee && !String(d.date || '').startsWith(annee)) return false;
      if (statut && statutDocument(d, factures) !== statut) return false;
      if (!recherche) return true;
      const montants = [d.total, d.arrete].map((m) => Calc.formaterMontant(m).replace(/\u00A0/g, ' ') + ' ' + m);
      return [libelleType(d.type), d.numero, d.client, d.objet, d.dateTexte, ...montants]
        .join(' ').toLowerCase().includes(recherche);
    });
  }

  function trierHistorique(liste, factures) {
    const { cle, sens } = triHistorique;
    const valeur = (d) => {
      if (cle === 'total' || cle === 'arrete') return d[cle];
      if (cle === 'statut') return LIBELLES_STATUT[statutDocument(d, factures)];
      if (cle === 'date') return (d.date || '') + ' ' + (d.creeLe || '');
      if (cle === 'type') return libelleType(d.type);
      return String(d[cle] || '').toLowerCase();
    };
    return liste.slice().sort((a, b) => {
      const va = valeur(a);
      const vb = valeur(b);
      const ordre = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), 'fr', { numeric: true });
      return ordre * sens;
    });
  }

  /** Une ligne du tableau de l'historique. */
  function ligneHistorique(d, factures) {
    const tr = creer('tr');
    tr.dataset.id = d.id;
    if (d.id === magasin.doc.id) tr.classList.add('courant');

    const tdType = creer('td');
    tdType.append(creer('span', 'badge ' + d.type, libelleType(d.type)));

    const tdNumero = creer('td', 'numero');
    tdNumero.append(creer('strong', '', d.numero || '—'));
    if (d.origine) {
      tdNumero.append(creer('small', 'origine',
        (d.origine.type === 'devis' ? 'du devis ' : 'suite de la facture ') + d.origine.numero));
    }

    const tdClient = creer('td', 'client');
    tdClient.append(creer('strong', '', d.client || '—'));
    if (d.objet) tdClient.append(creer('small', '', d.objet));
    tdClient.title = [d.client, d.objet].filter(Boolean).join('\n');

    const statut = statutDocument(d, factures);
    const tdStatut = creer('td', 'statut');
    if (d.type === 'facture') {
      const label = creer('label', 'case-payee');
      const coche = creer('input', 'payee');
      coche.type = 'checkbox';
      coche.checked = d.payee;
      label.append(coche, document.createTextNode(' Payée'));
      label.title = d.payee && d.payeeLe
        ? 'Payée le ' + Calc.formaterDateLongue(d.payeeLe)
        : 'Cochez quand le client a réglé cette facture';
      tdStatut.append(label);
      if (!d.payee) tdStatut.append(creer('small', 'etat ' + statut, LIBELLES_STATUT[statut]));
    } else {
      tdStatut.append(creer('span', 'etat ' + statut,
        statut === 'devis-facture' ? 'Facturé (n° ' + factures.get(d.id) + ')' : 'En attente'));
    }

    const tdActions = creer('td', 'actions');
    const boutons = creer('div', 'boutons');
    tdActions.append(boutons);
    const bouton = (action, texte, classe, titre) => {
      const b = creer('button', classe || '', texte);
      b.type = 'button';
      b.dataset.action = action;
      if (titre) b.title = titre;
      boutons.append(b);
    };
    bouton('ouvrir', 'Ouvrir', 'principal');
    if (d.type === 'devis') bouton('facturer', 'Facturer', '', 'Créer la facture de ce devis (même contenu, premier acompte déduit)');
    if (d.type === 'facture' && d.acomptesRestants > 0) {
      bouton('suivante', 'Facture suivante', '', 'Facture suivante du même chantier : l’acompte suivant est déduit en plus');
    }
    bouton('dupliquer', 'Dupliquer', '', 'Copie avec un nouveau numéro et la date du jour');
    bouton('supprimer', '×', 'danger supprimer', 'Supprimer définitivement');

    const tdDate = creer('td', 'date', /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date.split('-').reverse().join('/') : '');
    tdDate.title = d.dateTexte || '';
    tr.append(tdType, tdNumero, tdDate, tdClient,
      creer('td', 'nombre', montantAr(d.total)), creer('td', 'nombre', montantAr(d.arrete)), tdStatut, tdActions);
    return tr;
  }

  function remplirHistorique() {
    const factures = devisFactures();
    const visibles = trierHistorique(documentsFiltres(factures), factures);
    $('#liste-documents').replaceChildren(...visibles.map((d) => ligneHistorique(d, factures)));

    $$('#modale-historique th[data-tri]').forEach((th) => {
      const actif = th.dataset.tri === triHistorique.cle;
      th.classList.toggle('trie', actif);
      th.dataset.sens = actif ? (triHistorique.sens > 0 ? '▲' : '▼') : '';
      th.setAttribute('aria-sort', actif ? (triHistorique.sens > 0 ? 'ascending' : 'descending') : 'none');
    });

    const vide = $('#aucun-document');
    vide.hidden = visibles.length > 0;
    vide.textContent = documentsListes.length
      ? 'Aucun document ne correspond à la recherche ou aux filtres.'
      : 'Aucun document enregistré pour le moment. Enregistrez une facture ou un devis (Ctrl+S) pour le retrouver ici.';

    // Résumé des documents affichés
    const lesFactures = visibles.filter((d) => d.type === 'facture');
    const lesDevis = visibles.filter((d) => d.type === 'devis');
    // Factures en chaîne (facture suivante) : chaque facture ne compte que sa part propre (bilan.js),
    // une facture remplacée est réputée réglée jusqu'à la suivante
    const parts = Bilan.partsFactures(documentsListes);
    const remplacees = Bilan.facturesRemplacees(documentsListes);
    const somme = (liste) => liste.reduce((total, d) => total + (parts.has(d.id) ? parts.get(d.id) : d.arrete), 0);
    const payees = lesFactures.filter((d) => d.payee || remplacees.has(d.id));
    const aEncaisser = lesFactures.filter((d) => !d.payee && !remplacees.has(d.id));
    const resume = [pluriel(visibles.length, 'document affiché', 'documents affichés')];
    if (lesFactures.length) {
      resume.push(pluriel(lesFactures.length, 'facture', 'factures') + ' : ' + montantAr(somme(lesFactures))
        + ' net à payer, dont ' + montantAr(somme(payees)) + ' payés et ' + montantAr(somme(aEncaisser)) + ' à encaisser');
    }
    if (lesDevis.length) {
      const enAttente = lesDevis.filter((d) => !factures.has(d.id));
      resume.push(pluriel(lesDevis.length, 'devis', 'devis') + ' : ' + montantAr(lesDevis.reduce((t, d) => t + d.total, 0))
        + ' TTC, ' + (enAttente.length ? 'dont ' + pluriel(enAttente.length, 'non facturé', 'non facturés') : 'tous facturés'));
    }
    $('#resume-historique').textContent = resume.join(' · ');
    return visibles;
  }

  async function ouvrirDocument(id) {
    try {
      if (!(await confirmerAbandon())) return;
      const doc = await Stockage.lire(id);
      if (!doc) {
        notifier('Ce document est introuvable.', 'erreur');
        return;
      }
      magasin.remplacer(doc, true);
      $('#modale-historique').close();
      notifier((doc.type === 'devis' ? 'Devis ' : 'Facture ') + doc.numero + (doc.type === 'devis' ? ' ouvert.' : ' ouverte.'));
    } catch (erreur) {
      notifier('Ouverture impossible : ' + erreur.message, 'erreur');
    }
  }

  /**
   * Nouveau document à partir d'un document de l'historique :
   *  - « dupliquer » : copie avec le numéro suivant et la date du jour ;
   *  - « facturer » : la facture d'un devis (même contenu, premier acompte déduit) ;
   *  - « suivante » : facture suivante du même chantier (l'acompte suivant est déduit en plus).
   */
  async function creerDepuis(id, mode) {
    try {
      if (!(await confirmerAbandon())) return;
      const source = await Stockage.lire(id);
      if (!source) {
        notifier('Ce document est introuvable.', 'erreur');
        return;
      }
      const doc = Etat.cloner(source);
      Object.assign(doc, {
        id: null, creeLe: null, modifieLe: null, payee: false, payeeLe: null, origine: null,
        date: Calc.dateIso(new Date())
      });
      const origine = { id: source.id, type: source.type, numero: source.numero };
      if (mode === 'facturer') {
        doc.type = 'facture';
        doc.acomptes = Etat.deductionPremiereFacture(doc.acomptes);
        doc.origine = origine;
      } else if (mode === 'suivante') {
        doc.acomptes = Etat.deductionSuivante(doc.acomptes);
        doc.origine = origine;
      }
      doc.numero = await prochainNumero(doc.type);
      magasin.remplacer(doc, false);
      $('#modale-historique').close();
      const messages = {
        dupliquer: 'Copie créée (n° ' + doc.numero + '). Pensez à l’enregistrer.',
        facturer: 'Facture n° ' + doc.numero + ' créée depuis le devis ' + source.numero + '. Vérifiez-la puis enregistrez.',
        suivante: 'Facture suivante n° ' + doc.numero + ' créée : l’acompte suivant est déduit. Vérifiez-la puis enregistrez.'
      };
      notifier(messages[mode] || messages.dupliquer);
    } catch (erreur) {
      notifier('Création impossible : ' + erreur.message, 'erreur');
    }
  }

  async function supprimerDocument(id) {
    const d = documentsListes.find((x) => x.id === id);
    const nom = d
      ? (d.type === 'devis' ? 'le devis ' : 'la facture ') + d.numero + (d.client ? ' — ' + d.client : '')
      : 'ce document';
    try {
      const choix = await question({
        type: 'warning',
        message: 'Supprimer définitivement ' + nom + ' ?',
        detail: 'Cette action est irréversible.',
        boutons: ['Supprimer', 'Annuler'],
        defaut: 1,
        annuler: 1
      });
      if (choix !== 0) return;
      await Stockage.supprimer(id);
      if (magasin.doc.id === id) {
        // Le document affiché n'existe plus sur disque : il redevient « non enregistré »
        const doc = Etat.cloner(magasin.doc);
        doc.id = null;
        doc.creeLe = null;
        magasin.remplacer(doc, false);
      }
      documentsListes = documentsListes.filter((x) => x.id !== id);
      remplirAnnees();
      remplirHistorique();
      notifier('Document supprimé.');
    } catch (erreur) {
      notifier('Suppression impossible : ' + erreur.message, 'erreur');
    }
    $('#recherche-documents').focus();
  }

  async function marquerPayee(id, payee) {
    try {
      const resultat = await Stockage.marquerPayee(id, payee);
      const d = documentsListes.find((x) => x.id === id);
      if (d) Object.assign(d, resultat);
      if (magasin.doc.id === id) {
        magasin.synchroniser((doc) => Object.assign(doc, resultat));
      }
      remplirHistorique();
      const coche = $('#liste-documents tr[data-id="' + id + '"] input.payee');
      if (coche) coche.focus();
      notifier(payee ? 'Facture marquée comme payée.' : 'Facture marquée comme non payée.', 'succes');
    } catch (erreur) {
      remplirHistorique();
      notifier('Statut non enregistré : ' + erreur.message, 'erreur');
    }
  }

  /** Contenu CSV de l'historique affiché (séparateur « ; », lisible par Excel en français). */
  function csvHistorique(liste) {
    const factures = devisFactures();
    const champ = (valeur) => {
      const t = String(valeur === null || valeur === undefined ? '' : valeur);
      return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const dateFr = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : '');
    const entete = ['Type', 'Numéro', 'Date', 'Client', 'Objet', 'Total HT', 'Remise', 'TVA', 'Total TTC',
      'Acomptes déduits', 'Net à payer', 'Statut', 'Payée le', 'Origine'];
    const lignes = liste.map((d) => [
      libelleType(d.type), d.numero, dateFr(d.date), d.client, d.objet, d.ht, d.remise || 0, d.tva, d.total,
      d.acomptesDeduits, d.arrete, LIBELLES_STATUT[statutDocument(d, factures)], dateFr(d.payeeLe),
      d.origine ? libelleType(d.origine.type) + ' ' + d.origine.numero : ''
    ]);
    return [entete, ...lignes].map((l) => l.map(champ).join(';')).join('\r\n') + '\r\n';
  }

  async function exporterHistorique() {
    const factures = devisFactures();
    const liste = trierHistorique(documentsFiltres(factures), factures);
    if (!liste.length) {
      notifier('Aucun document à exporter.', 'erreur');
      return;
    }
    try {
      const r = await api.exporterCsv('Historique-DevisPro-' + Calc.dateIso(new Date()) + '.csv', csvHistorique(liste));
      if (!r) return;
      if (r.erreur) {
        notifier(r.erreur, 'erreur');
        return;
      }
      notifier('Liste exportée : ' + r.chemin, 'succes', { libelle: 'Ouvrir', action: () => api.ouvrirFichier(r.chemin) });
    } catch (erreur) {
      notifier('Export impossible : ' + erreur.message, 'erreur');
    }
  }

  function brancherHistorique() {
    $('#recherche-documents').addEventListener('input', remplirHistorique);
    ['#filtre-type', '#filtre-annee', '#filtre-statut'].forEach((s) => $(s).addEventListener('change', remplirHistorique));
    $$('#modale-historique th[data-tri]').forEach((th) => th.addEventListener('click', () => {
      if (triHistorique.cle === th.dataset.tri) triHistorique.sens = -triHistorique.sens;
      else Object.assign(triHistorique, { cle: th.dataset.tri, sens: th.dataset.tri === 'date' ? -1 : 1 });
      remplirHistorique();
    }));
    const corps = $('#liste-documents');
    corps.addEventListener('click', (e) => {
      const bouton = e.target.closest('button[data-action]');
      if (!bouton) return;
      const id = bouton.closest('tr').dataset.id;
      const action = bouton.dataset.action;
      if (action === 'ouvrir') ouvrirDocument(id);
      else if (action === 'supprimer') supprimerDocument(id);
      else creerDepuis(id, action);
    });
    corps.addEventListener('change', (e) => {
      if (e.target.classList.contains('payee')) marquerPayee(e.target.closest('tr').dataset.id, e.target.checked);
    });
    corps.addEventListener('dblclick', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr && !e.target.closest('button, label, input')) ouvrirDocument(tr.dataset.id);
    });
    $('#historique-csv').addEventListener('click', exporterHistorique);
  }

  // ===========================================================================
  // Modale « TVA »
  // ===========================================================================

  function ouvrirTva() {
    const tva = magasin.doc.tva;
    $('#tva-active').checked = tva.active;
    $('#tva-taux').value = Calc.formaterPourcent(tva.taux);
    $('#tva-taux').disabled = !tva.active;
    $('#modale-tva').showModal();
    if (tva.active) $('#tva-taux').select();
    else $('#tva-active').focus();
  }

  function brancherTva() {
    $('#tva-active').addEventListener('change', (e) => {
      magasin.modifier((doc) => { doc.tva.active = e.target.checked; }, 'tva');
      $('#tva-taux').disabled = !e.target.checked;
    });
    $('#tva-taux').addEventListener('input', (e) => {
      magasin.modifier((doc) => { doc.tva.taux = Calc.borner(Calc.lireDecimal(e.target.value), 0, 100); }, 'tva');
    });
    $('#tva-taux').addEventListener('change', (e) => {
      e.target.value = Calc.formaterPourcent(magasin.doc.tva.taux);
    });
  }

  // ===========================================================================
  // Modale « Personnaliser » : colonnes du tableau et tous les textes du document
  // ===========================================================================

  function ouvrirPersonnaliser() {
    remplirPersonnaliser();
    $('#modale-personnaliser').showModal();
  }

  /** (Re)construit les listes de la fenêtre (à l'ouverture et après ajout / retrait de colonne). */
  function remplirPersonnaliser() {
    const doc = magasin.doc;
    $('#perso-num').checked = !doc.masquer.num;
    $('#perso-unite').checked = !doc.masquer.unite;

    $('#perso-colonnes').replaceChildren(...doc.colonnes.map((c, i) => {
      const ligne = creer('div', 'ligne-colonne');
      ligne.dataset.id = c.id;
      const titre = creer('input', 'titre-colonne');
      titre.type = 'text';
      titre.value = c.titre;
      titre.placeholder = 'Titre de la colonne';
      titre.maxLength = Etat.MAX_TITRE_COLONNE;
      titre.setAttribute('aria-label', 'Titre de la colonne ' + (i + 1));
      const largeur = creer('input', 'largeur-colonne');
      largeur.type = 'text';
      largeur.inputMode = 'numeric';
      largeur.value = String(c.largeur);
      largeur.setAttribute('aria-label', 'Largeur de la colonne ' + (i + 1) + ' en %');
      const unite = creer('span', 'unite largeur-effective', '% de la largeur');
      const bouton = (action, texte, titreBouton) => {
        const b = creer('button', '', texte);
        b.type = 'button';
        b.dataset.action = action;
        b.title = titreBouton;
        return b;
      };
      ligne.append(titre, largeur, unite, bouton('gauche', '←', 'Déplacer vers la gauche'),
        bouton('droite', '→', 'Déplacer vers la droite'), bouton('retirer', '×', 'Retirer la colonne'));
      return ligne;
    }));
    majLargeursEffectives();
    $('#perso-aucune-colonne').hidden = doc.colonnes.length > 0;
    $('#perso-ajouter-colonne').disabled = doc.colonnes.length >= Etat.MAX_COLONNES;

    $('#perso-textes').replaceChildren(...Object.keys(Etat.LIBELLES).map((cle) => {
      const ligne = creer('label', 'ligne-texte');
      const nom = creer('span', 'nom-texte', Etat.NOMS_LIBELLES[cle] || cle);
      const champ = creer('input');
      champ.type = 'text';
      champ.dataset.cle = cle;
      champ.value = Etat.libelle(doc, cle);
      champ.placeholder = Etat.LIBELLES[cle];
      champ.maxLength = Etat.MAX_LIBELLE;
      const retablir = creer('button', 'retablir', '↺');
      retablir.type = 'button';
      retablir.dataset.cle = cle;
      retablir.title = 'Texte d’origine : ' + Etat.LIBELLES[cle];
      ligne.append(nom, champ, retablir);
      return ligne;
    }));
  }

  /** Largeur demandée réduite faute de place (la désignation garde 20 %) : on l'indique. */
  function majLargeursEffectives() {
    const effectives = new Map(colonnesTableau(magasin.doc).filter((c) => c.cle === 'extra').map((c) => [c.colonne.id, c.largeur]));
    $$('#perso-colonnes .ligne-colonne').forEach((ligne) => {
      const c = magasin.doc.colonnes.find((x) => x.id === ligne.dataset.id);
      const effective = effectives.get(ligne.dataset.id);
      const reduite = c && effective !== undefined && effective < c.largeur;
      $('.largeur-effective', ligne).textContent = reduite
        ? '% demandés → ' + Calc.formaterPourcent(effective) + ' % appliqués (place limitée)'
        : '% de la largeur';
    });
  }

  function brancherPersonnaliser() {
    const masquer = (cle, coche) => {
      magasin.modifier((d) => { d.masquer[cle] = !coche; }, 'structure');
      afficherLignes();
      majLargeursEffectives(); // masquer N° ou UNITE libère de la place
    };
    $('#perso-num').addEventListener('change', (e) => masquer('num', e.target.checked));
    $('#perso-unite').addEventListener('change', (e) => masquer('unite', e.target.checked));

    const colonnes = $('#perso-colonnes');
    colonnes.addEventListener('input', (e) => {
      if (!e.target.classList.contains('titre-colonne')) return;
      const id = e.target.closest('.ligne-colonne').dataset.id;
      magasin.modifier((d) => {
        const c = d.colonnes.find((x) => x.id === id);
        if (c) c.titre = e.target.value;
      }, 'libelle');
    });
    colonnes.addEventListener('change', (e) => {
      if (!e.target.classList.contains('largeur-colonne')) return;
      const id = e.target.closest('.ligne-colonne').dataset.id;
      const largeur = Calc.borner(Calc.lireEntier(e.target.value) || 12, 5, 30);
      magasin.modifier((d) => {
        const c = d.colonnes.find((x) => x.id === id);
        if (c) c.largeur = largeur;
      }, 'structure');
      e.target.value = String(largeur);
      afficherLignes();
      majLargeursEffectives();
    });
    colonnes.addEventListener('click', (e) => {
      const bouton = e.target.closest('button[data-action]');
      if (!bouton) return;
      const id = bouton.closest('.ligne-colonne').dataset.id;
      const i = magasin.doc.colonnes.findIndex((c) => c.id === id);
      if (bouton.dataset.action === 'retirer') {
        retirerColonne(id).then(remplirPersonnaliser);
        return;
      }
      const cible = i + (bouton.dataset.action === 'gauche' ? -1 : 1);
      if (cible < 0 || cible >= magasin.doc.colonnes.length) return;
      magasin.modifier((d) => {
        const [c] = d.colonnes.splice(i, 1);
        d.colonnes.splice(cible, 0, c);
      }, 'structure');
      afficherLignes();
      remplirPersonnaliser();
    });
    $('#perso-ajouter-colonne').addEventListener('click', () => {
      if (magasin.doc.colonnes.length >= Etat.MAX_COLONNES) return;
      const colonne = Etat.nouvelleColonne(magasin.doc);
      magasin.modifier((d) => d.colonnes.push(colonne), 'structure');
      afficherLignes();
      remplirPersonnaliser();
      const champ = $('#perso-colonnes .ligne-colonne[data-id="' + colonne.id + '"] .titre-colonne');
      if (champ) champ.select();
    });

    const textes = $('#perso-textes');
    textes.addEventListener('input', (e) => {
      const cle = e.target.dataset.cle;
      if (!cle) return;
      const valeur = e.target.value;
      magasin.modifier((d) => {
        if (valeur === Etat.LIBELLES[cle]) delete d.libelles[cle];
        else d.libelles[cle] = valeur;
      }, 'libelle');
    });
    textes.addEventListener('click', (e) => {
      const bouton = e.target.closest('button.retablir');
      if (!bouton) return;
      const cle = bouton.dataset.cle;
      magasin.modifier((d) => { delete d.libelles[cle]; }, 'libelle');
      const champ = $('input[data-cle="' + cle + '"]', textes);
      champ.value = Etat.LIBELLES[cle];
      champ.focus();
    });
    $('#perso-retablir').addEventListener('click', async () => {
      if (!Object.keys(magasin.doc.libelles).length) return;
      const choix = await question({
        message: 'Rétablir tous les textes d’origine de ce document ?',
        detail: 'Les colonnes ajoutées sont gardées.',
        boutons: ['Rétablir', 'Annuler'],
        defaut: 0,
        annuler: 1
      });
      if (choix !== 0) return;
      magasin.modifier((d) => { d.libelles = {}; }, 'libelle');
      remplirPersonnaliser();
    });
  }

  // ===========================================================================
  // Modale « Mon entreprise » : en-tête et cachet (réglages, pour tous les documents)
  // ===========================================================================

  let entrepriseAvant;
  let entrepriseEnregistree = false;

  /** Lit les deux zones de texte : 1re ligne = nom, puis une information par ligne. */
  function entrepriseSaisie() {
    const lignes = (texte) => texte.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
    const entete = lignes($('#ent-entete').value);
    const cachet = lignes($('#ent-cachet').value);
    const sansVidesFin = (l) => {
      const copie = l.slice();
      while (copie.length && !copie[copie.length - 1].trim()) copie.pop();
      return copie;
    };
    return {
      nom: entete[0] || '',
      lignes: sansVidesFin(entete.slice(1)),
      cachetNom: cachet[0] || '',
      cachetLignes: sansVidesFin(cachet.slice(1))
    };
  }

  function ouvrirEntreprise() {
    entrepriseAvant = reglages.entreprise ? Etat.cloner(reglages.entreprise) : null;
    entrepriseEnregistree = false;
    const ent = entreprise();
    $('#ent-entete').value = [ent.nom, ...ent.lignes].join('\n');
    $('#ent-cachet').value = [ent.cachetNom, ...ent.cachetLignes].join('\n');
    $('#modale-entreprise').showModal();
    $('#ent-entete').focus();
  }

  function brancherEntreprise() {
    const apercu = () => {
      reglages.entreprise = entrepriseSaisie();
      construireEntete();
    };
    $('#ent-entete').addEventListener('input', apercu);
    $('#ent-cachet').addEventListener('input', apercu);
    $('#ent-retablir').addEventListener('click', () => {
      $('#ent-entete').value = [Emetteur.nom, ...Emetteur.lignes].join('\n');
      $('#ent-cachet').value = [Emetteur.cachet.nom, ...Emetteur.cachet.lignes].join('\n');
      apercu();
    });
    $('#ent-annuler').addEventListener('click', () => $('#modale-entreprise').close());
    $('#ent-enregistrer').addEventListener('click', async () => {
      try {
        reglages = await Stockage.ecrireReglages({ entreprise: entrepriseSaisie() });
        entrepriseEnregistree = true;
        construireEntete();
        $('#modale-entreprise').close();
        notifier('En-tête et cachet enregistrés : ils sont utilisés sur tous les documents.', 'succes');
      } catch (erreur) {
        notifier('Enregistrement impossible : ' + erreur.message, 'erreur');
      }
    });
    // Fermeture sans enregistrer (Annuler, ×, Échap) : on revient à l'en-tête d'avant
    $('#modale-entreprise').addEventListener('close', () => {
      if (entrepriseEnregistree) return;
      reglages.entreprise = entrepriseAvant;
      construireEntete();
    });
  }

  // ===========================================================================
  // Modale « Remise » : remise en % sur le montant total (ajouter / enlever)
  // ===========================================================================

  function afficherApercuRemise() {
    const t = Calc.calculerTotaux(magasin.doc);
    $('#remise-apercu').textContent = t.remiseActive
      ? 'Remise : ' + montantAr(t.remise) + ' — MONTANT TOTAL REMISÉ (' + Calc.formaterPourcent(t.tauxRemise)
        + '\u00A0%) : ' + montantAr(t.htRemise) + ' (au lieu de ' + montantAr(t.ht) + ').'
      : 'Aucune remise : le tableau affiche le MONTANT TOTAL sans réduction.';
  }

  function ouvrirRemise() {
    const remise = magasin.doc.remise;
    $('#remise-active').checked = remise.active;
    $('#remise-taux').value = remise.taux ? Calc.formaterPourcent(remise.taux) : '';
    $('#remise-taux').disabled = !remise.active;
    afficherApercuRemise();
    $('#modale-remise').showModal();
    if (remise.active) $('#remise-taux').select();
    else $('#remise-active').focus();
  }

  function brancherRemise() {
    $('#remise-active').addEventListener('change', (e) => {
      magasin.modifier((doc) => { doc.remise.active = e.target.checked; }, 'remise');
      $('#remise-taux').disabled = !e.target.checked;
      afficherApercuRemise();
      if (e.target.checked) $('#remise-taux').focus();
    });
    $('#remise-taux').addEventListener('input', (e) => {
      magasin.modifier((doc) => { doc.remise.taux = Calc.borner(Calc.lireDecimal(e.target.value), 0, 100); }, 'remise');
      afficherApercuRemise();
    });
    $('#remise-taux').addEventListener('change', (e) => {
      e.target.value = magasin.doc.remise.taux ? Calc.formaterPourcent(magasin.doc.remise.taux) : '';
    });
    $('#remise-enlever').addEventListener('click', () => {
      magasin.modifier((doc) => { doc.remise = { active: false, taux: 0 }; }, 'remise');
      $('#modale-remise').close();
      notifier('Remise enlevée.');
    });
  }

  // ===========================================================================
  // Modale « Acomptes » : échéancier (autant d'acomptes que voulu),
  // % et Ar synchronisés, libellé libre, case « Déduit » par acompte
  // ===========================================================================

  /** Construit le tableau de la fenêtre (ouverture, ajout, suppression). */
  function afficherListeAcomptes() {
    const doc = magasin.doc;
    const champ = (classe, valeur, mode) => {
      const input = creer('input', classe);
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.inputMode = mode;
      input.value = valeur;
      return input;
    };
    const avecUnite = (input, unite, classe) => {
      const span = creer('span', 'avec-unite' + (classe ? ' ' + classe : ''));
      span.append(input, creer('span', '', unite));
      return span;
    };
    $('#liste-acomptes').replaceChildren(...doc.acomptes.map((a, i) => {
      const tr = creer('tr');
      tr.dataset.index = String(i);
      const pourcent = champ('pourcent', '', 'decimal');
      pourcent.setAttribute('aria-label', 'Pourcentage de l’acompte ' + (i + 1));
      const montant = champ('montant', '', 'numeric');
      montant.setAttribute('aria-label', 'Montant de l’acompte ' + (i + 1));
      const libelle = champ('libelle', a.libelle, 'text');
      libelle.placeholder = 'Ex. Début des travaux';
      libelle.setAttribute('aria-label', 'Libellé de l’acompte ' + (i + 1));
      const deduit = creer('input', 'deduit');
      deduit.type = 'checkbox';
      deduit.checked = a.deduit;
      deduit.title = 'Déduire cet acompte du total de ce document';
      const supprimer = creer('button', 'supprimer', '×');
      supprimer.type = 'button';
      supprimer.title = 'Supprimer cet acompte';

      const tdPourcent = creer('td');
      tdPourcent.append(avecUnite(pourcent, '%'));
      const tdMontant = creer('td');
      tdMontant.append(avecUnite(montant, 'Ar', 'large'));
      const tdLibelle = creer('td');
      tdLibelle.append(libelle);
      const tdDeduit = creer('td', 'deduit');
      tdDeduit.append(deduit);
      const tdSupprimer = creer('td');
      tdSupprimer.append(supprimer);
      tr.append(creer('td', 'n', String(i + 1)), tdPourcent, tdMontant, tdLibelle, tdDeduit, tdSupprimer);
      return tr;
    }));
    $('#aucun-acompte').hidden = doc.acomptes.length > 0;
    rafraichirFenetreAcomptes();
  }

  /**
   * Met à jour pourcentages, montants et résumé de la fenêtre sans reconstruire les champs
   * (`sauf` = champ en cours de saisie, laissé tel quel).
   */
  function rafraichirFenetreAcomptes(sauf) {
    const t = Calc.calculerTotaux(magasin.doc);
    $('#acomptes-ttc').textContent = Calc.formaterMontant(t.ttc);
    $$('#liste-acomptes tr').forEach((tr) => {
      const calcul = t.acomptes[Number(tr.dataset.index)];
      if (!calcul) return;
      const pourcent = $('input.pourcent', tr);
      const montant = $('input.montant', tr);
      if (pourcent !== sauf) pourcent.value = Calc.formaterPourcent(calcul.pourcent);
      if (montant !== sauf) montant.value = Calc.formaterMontant(calcul.montant);
    });
    const resume = $('#resume-acomptes');
    resume.replaceChildren();
    if (!t.acomptes.length) return;
    // L'échéancier est complet quand la somme des acomptes fait exactement le total
    const complet = t.ttc <= 0 || t.montantEcheancier === t.ttc;
    const total = creer('span', complet ? '' : 'alerte',
      'Échéancier : ' + Calc.formaterPourcent(t.pourcentEcheancier) + '\u00A0% (' + montantAr(t.montantEcheancier) + ')');
    if (!complet) total.title = 'La somme des acomptes ne fait pas le total du document (' + montantAr(t.ttc) + ')';
    resume.append(total, document.createTextNode(
      ' · Déduit : ' + montantAr(t.totalAcomptes) + ' · Reste à payer : ' + montantAr(t.reste)));
    const plafonnes = t.acomptes.map((a, i) => (a.plafonne ? i + 1 : 0)).filter(Boolean);
    if (plafonnes.length) {
      resume.append(creer('span', 'alerte', ' · Acompte n°' + plafonnes.join(', n°') + ' plafonné (le total est dépassé)'));
    }
  }

  function ouvrirAcomptes() {
    afficherListeAcomptes();
    $('#acomptes-afficher-modalites').checked = magasin.doc.afficherModalites;
    $('#modale-acomptes').showModal();
    const premier = $('#liste-acomptes input.pourcent');
    (premier || $('#acompte-ajouter')).focus();
  }

  /** Nouvel acompte ; sur une facture, le tout premier est déduit d'office (première facture). */
  function ajouterAcompte() {
    magasin.modifier((doc) => {
      const premierDeFacture = doc.type === 'facture' && doc.acomptes.length === 0;
      doc.acomptes.push(Etat.nouvelAcompte(0, '', premierDeFacture));
    }, 'acomptes');
    afficherListeAcomptes();
    const champs = $$('#liste-acomptes input.pourcent');
    if (champs.length) champs[champs.length - 1].focus();
  }

  function brancherAcomptes() {
    const corps = $('#liste-acomptes');
    corps.addEventListener('input', (e) => {
      const cible = e.target;
      const tr = cible.closest('tr');
      if (!tr || cible.type === 'checkbox') return;
      const i = Number(tr.dataset.index);
      magasin.modifier((doc) => {
        const a = doc.acomptes[i];
        if (cible.classList.contains('pourcent')) {
          a.mode = 'pourcent';
          a.pourcent = Calc.lireDecimal(cible.value);
        } else if (cible.classList.contains('montant')) {
          a.mode = 'montant';
          a.montant = Calc.lireEntier(cible.value);
        } else if (cible.classList.contains('libelle')) {
          a.libelle = cible.value;
        }
      }, 'acomptes');
      rafraichirFenetreAcomptes(cible);
    });
    // Case « Déduit » ; en quittant un champ, la valeur bornée est réaffichée
    corps.addEventListener('change', (e) => {
      const cible = e.target;
      const tr = cible.closest('tr');
      if (!tr) return;
      const i = Number(tr.dataset.index);
      if (cible.classList.contains('deduit')) {
        magasin.modifier((doc) => { doc.acomptes[i].deduit = cible.checked; }, 'acomptes');
      } else if (cible.classList.contains('pourcent') || cible.classList.contains('montant')) {
        // Ce qui est affiché (borné entre 0 et le total) est ce qui est mémorisé
        const calcul = Calc.calculerTotaux(magasin.doc).acomptes[i];
        magasin.modifier((doc) => {
          const a = doc.acomptes[i];
          if (a.mode === 'montant') a.montant = calcul.montant;
          else a.pourcent = calcul.pourcent;
        }, 'acomptes');
      }
      rafraichirFenetreAcomptes();
    });
    corps.addEventListener('click', (e) => {
      const bouton = e.target.closest('button.supprimer');
      if (!bouton) return;
      const i = Number(bouton.closest('tr').dataset.index);
      magasin.modifier((doc) => doc.acomptes.splice(i, 1), 'acomptes');
      afficherListeAcomptes();
      const restants = $$('#liste-acomptes input.pourcent');
      (restants[Math.min(i, restants.length - 1)] || $('#acompte-ajouter')).focus();
    });

    $('#acompte-ajouter').addEventListener('click', ajouterAcompte);
    $('#acompte-modele').addEventListener('click', async () => {
      if (magasin.doc.acomptes.length) {
        const choix = await question({
          message: 'Remplacer les acomptes actuels par l’échéancier 20 / 30 / 50 ?',
          boutons: ['Remplacer', 'Annuler'],
          defaut: 0,
          annuler: 1
        });
        if (choix !== 0) return;
      }
      magasin.modifier((doc) => { doc.acomptes = Etat.echeancierType(doc.type); }, 'acomptes');
      afficherListeAcomptes();
    });
    $('#acomptes-vider').addEventListener('click', async () => {
      if (!magasin.doc.acomptes.length) return;
      const choix = await question({
        type: 'warning',
        message: 'Supprimer tous les acomptes de ce document ?',
        boutons: ['Supprimer', 'Annuler'],
        defaut: 1,
        annuler: 1
      });
      if (choix !== 0) return;
      magasin.modifier((doc) => { doc.acomptes = []; }, 'acomptes');
      afficherListeAcomptes();
    });

    // Sur la page, le bloc « MODALITÉS DE PAIEMENT » ouvre les fenêtres correspondantes
    const horsTexte = (action) => (e) => { if (!e.target.closest('.libelle-editable')) action(); };
    el.echeancier.addEventListener('click', horsTexte(ouvrirAcomptes));
    el.aideModalites.addEventListener('click', ouvrirAcomptes);
    el.paiements.addEventListener('click', horsTexte(() => ouvrirPaiement()));
    el.aidePaiement.addEventListener('click', () => ouvrirPaiement());

    // Avec / sans « MODALITÉS DE PAIEMENT »
    $$('input.afficher-modalites').forEach((c) => c.addEventListener('change', () => {
      magasin.modifier((doc) => { doc.afficherModalites = c.checked; }, 'modalites');
      $$('input.afficher-modalites').forEach((autre) => { autre.checked = c.checked; });
    }));
    el.modalitesMasquees.addEventListener('click', () => {
      magasin.modifier((doc) => { doc.afficherModalites = true; }, 'modalites');
      notifier('Les modalités de paiement seront imprimées.');
    });
  }

  // ===========================================================================
  // Modale « Paiement »
  // ===========================================================================

  function ouvrirPaiement() {
    const p = magasin.doc.paiement;
    $('#paiement-especes').checked = p.especes;
    $('#paiement-virement').checked = p.virement.actif;
    $('#paiement-banque').value = p.virement.banque;
    $('#paiement-compte').value = p.virement.compte;
    $('#paiement-afficher-modalites').checked = magasin.doc.afficherModalites;
    activerChampsPaiement();
    $('#modale-paiement').showModal();
    $('#paiement-especes').focus();
  }

  function activerChampsPaiement() {
    const vir = $('#paiement-virement').checked;
    $('#paiement-banque').disabled = !vir;
    $('#paiement-compte').disabled = !vir;
  }

  function brancherPaiement() {
    const lier = (selecteur, evenement, appliquer) => {
      $(selecteur).addEventListener(evenement, (e) => {
        magasin.modifier((doc) => appliquer(doc.paiement, e.target), 'paiement');
        activerChampsPaiement();
      });
    };
    lier('#paiement-especes', 'change', (p, c) => { p.especes = c.checked; });
    lier('#paiement-virement', 'change', (p, c) => { p.virement.actif = c.checked; });
    lier('#paiement-banque', 'input', (p, c) => { p.virement.banque = c.value; });
    lier('#paiement-compte', 'input', (p, c) => { p.virement.compte = c.value; });
  }

  // ===========================================================================
  // Modale « Signer »
  // ===========================================================================

  async function ouvrirSigner() {
    const modale = $('#modale-signer');
    $('#afficher-signature').checked = magasin.doc.afficherSignature;
    $('#afficher-cachet').checked = magasin.doc.afficherCachet;
    $('#signature-couleur').value = reglages.couleurStylo || '#1B2A8F';
    $('#signature-supprimer').disabled = !signatureDataUrl;
    modale.showModal();
    padSignature.redimensionner();
    padSignature.definirCouleur($('#signature-couleur').value);
    padSignature.effacer();
    if (signatureDataUrl) {
      try {
        await padSignature.importer(signatureDataUrl, false);
      } catch {
        padSignature.effacer();
      }
    }
  }

  function brancherSigner() {
    padSignature = Signature.creerPad($('#canvas-signature'));
    window.addEventListener('resize', () => {
      if ($('#modale-signer').open) padSignature.redimensionner();
    });

    $('#signature-effacer').addEventListener('click', () => padSignature.effacer());
    $('#signature-couleur').addEventListener('change', (e) => {
      padSignature.definirCouleur(e.target.value);
      Stockage.ecrireReglages({ couleurStylo: e.target.value }).then((r) => { reglages = r; });
    });
    $('#signature-importer').addEventListener('click', () => $('#signature-fichier').click());
    $('#signature-fichier').addEventListener('change', (e) => {
      const fichier = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!fichier) return;
      const lecteur = new FileReader();
      lecteur.onload = async () => {
        try {
          await padSignature.importer(lecteur.result, $('#signature-fond-transparent').checked);
        } catch (erreur) {
          notifier('Image illisible (format non reconnu). Essayez un fichier PNG ou JPEG.', 'erreur');
        }
      };
      lecteur.readAsDataURL(fichier);
    });

    $('#afficher-signature').addEventListener('change', (e) => {
      magasin.modifier((doc) => { doc.afficherSignature = e.target.checked; }, 'signature');
    });
    $('#afficher-cachet').addEventListener('change', (e) => {
      magasin.modifier((doc) => { doc.afficherCachet = e.target.checked; }, 'signature');
    });

    $('#signature-valider').addEventListener('click', async () => {
      const png = padSignature.estVide() ? null : padSignature.exporterPng();
      if (!png) {
        notifier('Dessinez ou importez une signature avant de valider.', 'erreur');
        return;
      }
      try {
        await Stockage.ecrireSignature(png);
      } catch (erreur) {
        notifier('Signature non enregistrée : ' + erreur.message, 'erreur');
        return;
      }
      signatureDataUrl = png;
      if (!magasin.doc.afficherSignature) magasin.modifier((doc) => { doc.afficherSignature = true; }, 'signature');
      else rafraichirSignature();
      $('#modale-signer').close();
      notifier('Signature enregistrée. Elle sera proposée sur les prochains documents.', 'succes');
    });

    $('#signature-supprimer').addEventListener('click', async () => {
      const choix = await question({
        type: 'warning',
        message: 'Supprimer la signature enregistrée ?',
        detail: 'Elle disparaîtra de tous les documents.',
        boutons: ['Supprimer', 'Annuler'],
        defaut: 1,
        annuler: 1
      });
      if (choix !== 0) return;
      await Stockage.supprimerSignature();
      signatureDataUrl = null;
      padSignature.effacer();
      $('#signature-supprimer').disabled = true;
      rafraichirSignature();
    });
  }

  // ===========================================================================
  // Fermeture de la fenêtre
  // ===========================================================================

  /** « Sauvegarde » : copie toutes les données (documents, salaires, dépenses, réglages) dans un dossier choisi. */
  function brancherSauvegarde() {
    $('#btn-sauvegarde').addEventListener('click', async () => {
      try {
        await Gestion.enregistrerTout();
        await Stockage.ecrireBrouillon(magasin, true);
        const r = await api.exporterSauvegarde();
        if (!r) return;
        notifier('Sauvegarde copiée dans : ' + r.chemin, 'succes', { libelle: 'Ouvrir', action: () => api.ouvrirFichier(r.chemin) });
      } catch (erreur) {
        notifier('Sauvegarde impossible : ' + erreur.message, 'erreur');
      }
    });
  }

  function brancherFermeture() {
    api.surDemandeFermeture(async () => {
      api.accuserFermeture();
      try {
        await Gestion.enregistrerTout(); // salaires et dépenses en attente d'écriture
      } catch (erreur) {
        console.error(erreur);
      }
      try {
        await Stockage.ecrireBrouillon(magasin, true);
      } catch (erreur) {
        console.error(erreur);
      }
      if (!magasin.estModifie()) {
        api.fermer();
        return;
      }
      const choix = await question({
        type: 'warning',
        message: 'Le document contient des modifications non enregistrées.',
        detail: 'Si vous quittez sans enregistrer, le brouillon sera tout de même rouvert au prochain lancement.',
        boutons: ['Enregistrer et quitter', 'Quitter sans enregistrer', 'Annuler'],
        defaut: 0,
        annuler: 2
      });
      if (choix === 0) {
        if (await actionEnregistrer()) api.fermer();
      } else if (choix === 1) {
        api.fermer();
      }
    });
  }

  // ===========================================================================
  // Démarrage
  // ===========================================================================

  magasin.abonner((_doc, raison) => {
    if (raison === 'remplacement') {
      bascule = { numeros: {}, deductionAuto: false };
      afficherDocument();
    } else {
      rafraichirCalculs();
    }
  });

  async function demarrer() {
    construireElementsFixes();
    brancherPage();
    brancherBarreOutils();
    brancherHistorique();
    brancherTva();
    brancherRemise();
    brancherPersonnaliser();
    brancherEntreprise();
    brancherAcomptes();
    brancherPaiement();
    brancherSigner();
    brancherFermeture();
    brancherSauvegarde();

    const infos = await api.selftest.infos();
    modeSelftest = !!infos.actif;
    reglages = await Stockage.lireReglages();
    construireEntete(); // en-tête et cachet de « Mon entreprise » (sinon ceux d'origine)
    await Gestion.charger(); // salaires, dépenses et gaz
    // Retour à la page du document : les cases mesurées pendant qu'elle était masquée sont réajustées
    Modules.inscrire('documents', { activer: () => { lignesDom().forEach(ajusterLigne); ajusterEntetes(); } });
    Modules.demarrer();

    if (modeSelftest) {
      magasin.remplacer(Etat.documentExemple(), true);
    } else {
      const brouillon = await Stockage.lireBrouillon();
      if (brouillon) {
        magasin.remplacer(brouillon.document, !brouillon.modifie);
      } else {
        // Premier lancement : document vierge avec les derniers réglages connus
        const doc = Etat.documentVierge();
        if (reglages.ville) doc.ville = reglages.ville;
        if (reglages.tva) doc.tva = reglages.tva;
        if (reglages.paiement) doc.paiement = reglages.paiement;
        magasin.remplacer(doc, true);
      }
      try {
        signatureDataUrl = await Stockage.lireSignature();
      } catch {
        signatureDataUrl = null;
      }
      rafraichirSignature();
      Stockage.demarrerBrouillonAutomatique(magasin);
    }

    if (modeSelftest) lancerAutotest();
  }

  // ===========================================================================
  // Autotest de l'interface (npm run selftest)
  // ===========================================================================

  const deuxImages = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const texte = (noeud) => (noeud ? noeud.textContent.replace(/[  ]/g, ' ').trim() : '');
  const valeurTotal = (cle) => texte($('tr[data-total="' + cle + '"] .valeur', el.blocFin));

  /** Lignes de l'échéancier imprimé, une chaîne par acompte. */
  const lignesEcheancier = () => $$('.n-acompte', el.echeancier).map((n) => {
    const morceaux = [n];
    let suivant = n.nextElementSibling;
    while (suivant && !suivant.classList.contains('n-acompte')) {
      morceaux.push(suivant);
      suivant = suivant.nextElementSibling;
    }
    return morceaux.map(texte).filter(Boolean).join(' ');
  });

  /** Attend qu'une condition devienne vraie (au plus `delai` ms). */
  async function attendre(condition, delai) {
    const fin = Date.now() + (delai || 3000);
    while (Date.now() < fin) {
      if (condition()) return true;
      await new Promise((r) => setTimeout(r, 25));
    }
    return false;
  }

  /** Simule une saisie au clavier dans un champ. */
  function saisir(champ, valeur) {
    champ.value = valeur;
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    champ.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }

  async function lancerAutotest() {
    const controles = [];
    const verifier = (nom, ok, detail) => {
      controles.push({ nom, ok: !!ok, detail: ok ? '' : String(detail) });
    };
    const egal = (nom, obtenu, attendu) => verifier(nom, obtenu === attendu, 'obtenu « ' + obtenu + ' », attendu « ' + attendu + ' »');

    try {
      // Signature d'exemple pour vérifier sa position sur le cachet
      signatureDataUrl = Signature.genererExemple();
      rafraichirSignature();
      await el.imageSignature.decode().catch(() => {});
      await document.fonts.ready;
      await deuxImages();

      // --- Document d'exemple (facture du modèle)
      egal('Libellé du numéro', texte(el.libelleNumero), 'FACTURE N°:');
      egal('Numéro', el.numero.value, '48 /ERZ/ FACPRO /26');
      egal('Date', texte(el.dateTexte), '14 Septembre 2026');
      egal('Ville', el.ville.value, 'Antananarivo');
      egal('Montants des lignes', lignesDom().map((tr) => texte($('.montant', tr))).join(' | '),
        '75 000 | 60 000 | 50 000 | 50 000 | 270 000 | 480 000');
      egal('Quantités affichées', lignesDom().map((tr) => $('.quantite', tr).value).join(' | '),
        '1,00 | 1,00 | 1,00 | 1,00 | 3,00 | 5,00');
      egal('Prix unitaires affichés', lignesDom().map((tr) => $('.pu', tr).value.replace(/ /g, ' ')).join(' | '),
        '75 000 | 60 000 | 50 000 | 50 000 | 90 000 | 96 000');
      egal('MONTANT TOTAL', valeurTotal('ht'), '985 000');
      egal('Libellé TVA', texte($('tr[data-total="tva"] .libelle', el.blocFin)), 'TVA 20%');
      egal('TVA', valeurTotal('tva'), '197 000');
      egal('MONTANT TOTAL TTC', valeurTotal('ttc'), '1 182 000');
      verifier('Pas de ligne d’acompte', !$('tr.acompte', el.blocFin) && !$('tr[data-total="reste"]', el.blocFin), 'ligne présente');
      verifier('Titre « MODALITÉS DE PAIEMENT »', !el.titreModalites.hidden && texte(el.titreModalites) === 'MODALITÉS DE PAIEMENT', 'titre absent');
      verifier('Mobile Money retiré', !$('#paiement-mm') && !/MOBILE/i.test(document.body.textContent), 'encore présent');
      egal('Phrase d’arrêté', texte(el.arretePhrase),
        'Arrêtée la présente facture à la somme de: UN MILLION CENT QUATRE VINGT DEUX MILLE ARIARY');
      egal('Montant arrêté en chiffres', texte(el.arreteChiffres), '(Ar 1 182 000)');
      egal('Compte bancaire imprimé', texte(el.paiements), 'NUMERO DU COMPTE BANCAIRE:BRED  00008 00016 05003027539 68');
      egal('Unités proposées', el.unites.options.length, 18);
      verifier('Dernière ligne avec les totaux', $('tr.ligne', el.blocFin) && $('tr.ligne', el.blocFin).dataset.index === '5', 'mauvais bloc');
      verifier('Signature affichée', !el.imageSignature.hidden && el.imageSignature.naturalWidth > 0, 'image absente');
      egal('Nom du PDF proposé', Calc.nomFichierPdf(magasin.doc.type, magasin.doc.numero), 'Facture-48-ERZ-FACPRO-26.pdf');

      // --- Export de l'aperçu (PDF + PNG) avant toute modification
      await api.selftest.exporter('apercu');

      // --- Devis / Facture
      $('.bascule-type button[data-type="devis"]').click();
      await attendre(() => magasin.doc.type === 'devis');
      egal('Libellé devis', texte(el.libelleNumero), 'DEVIS N°:');
      egal('Phrase d’arrêté du devis', texte(el.arretePhrase),
        'Arrêté le présent devis à la somme de: UN MILLION CENT QUATRE VINGT DEUX MILLE ARIARY');
      await deuxImages();
      egal('Devis non enregistré : numéro de la série des devis', el.numero.value, '1 /ERZ/ DEVIS /26');
      $('.bascule-type button[data-type="facture"]').click();
      await attendre(() => el.numero.value === '48 /ERZ/ FACPRO /26');
      egal('Retour à la facture', texte(el.libelleNumero), 'FACTURE N°:');
      egal('Retour à la facture : numéro rendu', el.numero.value, '48 /ERZ/ FACPRO /26');

      // --- TVA désactivée : seul MONTANT TOTAL
      ouvrirTva();
      $('#tva-active').click();
      egal('Sans TVA : une seule ligne de total', $$('tr.total', el.blocFin).length, 1);
      egal('Sans TVA : montant arrêté', texte(el.arreteChiffres), '(Ar 985 000)');
      egal('Sans TVA : en lettres', texte(el.arretePhrase),
        'Arrêtée la présente facture à la somme de: NEUF CENT QUATRE VINGT CINQ MILLE ARIARY');
      $('#tva-active').click();
      saisir($('#tva-taux'), '10');
      egal('TVA 10 %', valeurTotal('tva'), '98 500');
      saisir($('#tva-taux'), '20');
      $('#modale-tva').close();
      egal('TVA rétablie', valeurTotal('ttc'), '1 182 000');

      // --- Remise en % : ajoutée au clavier (frappe réelle), puis enlevée
      ouvrirRemise();
      $('#remise-active').click();
      await attendre(() => document.activeElement === $('#remise-taux'));
      await api.selftest.taper('10');
      await deuxImages();
      egal('Remise : taux tapé au clavier', $('#remise-taux').value, '10');
      egal('Ligne « MONTANT TOTAL REMISÉ (10 %) »', texte($('tr[data-total="remise"] .libelle', el.blocFin)), 'MONTANT TOTAL REMISÉ (10 %)');
      egal('Montant total remisé', valeurTotal('remise'), '886 500');
      egal('MONTANT TOTAL avant remise', valeurTotal('ht'), '985 000');
      egal('TVA sur le montant remisé', valeurTotal('tva'), '177 300');
      egal('TTC après remise', valeurTotal('ttc'), '1 063 800');
      egal('Arrêté après remise', texte(el.arretePhrase),
        'Arrêtée la présente facture à la somme de: UN MILLION SOIXANTE TROIS MILLE HUIT CENTS ARIARY');
      egal('Ordre des lignes de total', $$('tr.total', el.blocFin).map((tr) => tr.dataset.total).join(','), 'ht,remise,tva,ttc');
      egal('Indicateur du bouton Remise', texte($('#btn-remise .indicateur')), '−10 %');
      $('#modale-remise').close();
      await deuxImages();
      await api.selftest.exporter('apercu-remise');
      ouvrirRemise();
      $('#remise-enlever').click();
      verifier('Remise enlevée', !$('tr[data-total="remise"]', el.blocFin) && valeurTotal('ttc') === '1 182 000'
        && !$('#btn-remise .indicateur'), valeurTotal('ttc'));
      // Sans TVA : MONTANT TOTAL puis MONTANT TOTAL REMISÉ, arrêté sur le montant remisé
      magasin.modifier((doc) => { doc.tva.active = false; doc.remise = { active: true, taux: 5 }; }, 'remise');
      egal('Remise sans TVA : lignes', $$('tr.total', el.blocFin).map((tr) => tr.dataset.total).join(','), 'ht,remise');
      egal('Remise sans TVA : arrêté', texte(el.arreteChiffres), '(Ar 935 750)');
      magasin.modifier((doc) => { doc.tva.active = true; doc.remise = { active: false, taux: 0 }; }, 'remise');

      // --- Acomptes : échéancier 20 / 30 / 50 ; première facture → seul le n°1 est déduit
      ouvrirAcomptes();
      $('#acompte-modele').click();
      const acomptes = (classe) => $$('#liste-acomptes input.' + classe);
      const valeurs = (classe) => acomptes(classe).map((c) => c.value.replace(/\u00A0/g, ' ')).join(' | ');
      egal('Échéancier : 3 acomptes', acomptes('pourcent').length, 3);
      egal('Pourcentages de l’échéancier', valeurs('pourcent'), '20 | 30 | 50');
      egal('Montants de l’échéancier', valeurs('montant'), '236 400 | 354 600 | 591 000');
      egal('Première facture : seul le n°1 est déduit', acomptes('deduit').map((c) => c.checked).join(','), 'true,false,false');
      egal('Ligne « ACOMPTE N°1 DÉDUIT »', texte($('tr[data-total="acompte-1"] .libelle', el.blocFin)), 'ACOMPTE N°1 DÉDUIT (20 %)');
      egal('Ligne « RESTE À PAYER »', texte($('tr[data-total="reste"] .libelle', el.blocFin)), 'RESTE À PAYER');
      egal('Montant de l’acompte n°1', valeurTotal('acompte-1'), '236 400');
      egal('Reste à payer', valeurTotal('reste'), '945 600');
      egal('Facture : arrêté = reste à payer', texte(el.arretePhrase),
        'Arrêtée la présente facture à la somme de: NEUF CENT QUARANTE CINQ MILLE SIX CENTS ARIARY');
      egal('Facture : reste en chiffres', texte(el.arreteChiffres), '(Ar 945 600)');
      egal('Échéancier imprimé', lignesEcheancier().join(' / '),
        'Acompte n°1 20 % Début des travaux 236 400 Ar (déduit) / Acompte n°2 30 % Mi-parcours des travaux 354 600 Ar'
        + ' / Acompte n°3 50 % Fin des travaux 591 000 Ar');

      // Deuxième facture : acomptes n°1 et n°2 déduits ; libellé modifié
      acomptes('deduit')[1].click();
      saisir(acomptes('libelle')[1], 'Pose du carrelage');
      egal('Acompte n°2 déduit', valeurTotal('acompte-2'), '354 600');
      egal('Reste après deux acomptes', valeurTotal('reste'), '591 000');
      egal('Libellé modifié imprimé', lignesEcheancier()[1], 'Acompte n°2 30 % Pose du carrelage 354 600 Ar (déduit)');

      // Saisie en Ar → % recalculé ; bornes
      saisir(acomptes('montant')[0], '300 000');
      egal('Acompte en Ar → %', acomptes('pourcent')[0].value, '25,38');
      egal('Reste avec un acompte en Ar', valeurTotal('reste'), '527 400');
      saisir(acomptes('montant')[0], '99 999 999');
      egal('Acompte borné au TTC', acomptes('montant')[0].value.replace(/\u00A0/g, ' '), '1 182 000');
      egal('Reste jamais négatif', valeurTotal('reste'), '0');
      saisir(acomptes('pourcent')[0], '20');
      egal('Retour à 20 %', valeurTotal('acompte-1'), '236 400');

      // Autant d'acomptes qu'on veut : un 4e, puis suppression
      $('#acompte-ajouter').click();
      egal('Quatrième acompte ajouté', acomptes('pourcent').length, 4);
      saisir(acomptes('pourcent')[3], '10');
      verifier('Alerte si l’échéancier dépasse 100 %', !!$('#resume-acomptes .alerte') && /110/.test(texte($('#resume-acomptes'))), texte($('#resume-acomptes')));
      verifier('Alerte à l’écran sur la page', !el.alertes.hidden && /110/.test(texte(el.alertes)), texte(el.alertes));
      $$('#liste-acomptes button.supprimer')[3].click();
      egal('Quatrième acompte supprimé', acomptes('pourcent').length, 3);

      verifier('Plus d’alerte une fois l’échéancier à 100 %', el.alertes.hidden, texte(el.alertes));

      // Acompte à 0 % déduit : pas de ligne « ACOMPTE … 0 » imprimée
      magasin.modifier((doc) => { doc.acomptes.push(Etat.nouvelAcompte(0, '', true)); }, 'acomptes');
      verifier('Acompte déduit à 0 Ar non imprimé', !$('tr[data-total="acompte-4"]', el.blocFin), 'ligne présente');
      magasin.modifier((doc) => { doc.acomptes.pop(); }, 'acomptes');

      // Acompte plafonné : pourcentage réellement déduit + alerte
      magasin.modifier((doc) => { doc.acomptes[0].pourcent = 80; doc.acomptes[1].pourcent = 50; }, 'acomptes');
      egal('Acompte plafonné : libellé', texte($('tr[data-total="acompte-2"] .libelle', el.blocFin)), 'ACOMPTE N°2 DÉDUIT (20 %)');
      egal('Acompte plafonné : montant', valeurTotal('acompte-2'), '236 400');
      verifier('Acompte plafonné : alerte', /plafonné/.test(texte(el.alertes)), texte(el.alertes));
      magasin.modifier((doc) => { doc.acomptes[0].pourcent = 20; doc.acomptes[1].pourcent = 30; }, 'acomptes');
      afficherListeAcomptes();

      // Devis : sans déduction l'arrêté est le TTC ; avec déduction, le reste à payer (cohérent avec le tableau)
      $('.bascule-type button[data-type="devis"]').click();
      await attendre(() => texte(el.libelleNumero) === 'DEVIS N°:');
      egal('Devis avec acomptes déduits : arrêté = reste', texte(el.arreteChiffres), '(Ar 591 000)');
      $('.bascule-type button[data-type="facture"]').click();
      await attendre(() => texte(el.libelleNumero) === 'FACTURE N°:');
      $('#modale-acomptes').close();
      await deuxImages();
      await api.selftest.exporter('apercu-acomptes');

      // On revient au seul premier acompte déduit pour la suite
      magasin.modifier((doc) => { doc.acomptes.forEach((a, i) => { a.deduit = i === 0; }); }, 'acomptes');

      // --- Paiement : espèces imprimées, virement retiré, puis rétabli
      ouvrirPaiement();
      $('#paiement-especes').click();
      $('#paiement-virement').click();
      egal('Paiement en espèces imprimé', texte(el.paiements), 'PAIEMENT:EN ESPÈCES');
      $('#paiement-especes').click();
      $('#paiement-virement').click();
      $('#modale-paiement').close();

      // --- Option « sans MODALITÉS DE PAIEMENT » (jusqu'à la phrase d'arrêté), puis « avec »
      ouvrirPaiement();
      $('#paiement-afficher-modalites').click();
      $('#modale-paiement').close();
      await deuxImages();
      verifier('Sans modalités : bloc masqué', el.modalites.classList.contains('masquees') && !el.titreModalites.offsetParent
        && !el.echeancier.offsetParent && !el.paiements.offsetParent, 'bloc encore visible');
      verifier('Sans modalités : rappel à l’écran', !!el.modalitesMasquees.offsetParent, 'pas de rappel');
      verifier('Sans modalités : arrêté et signature conservés', !!el.arretePhrase.offsetParent && !!el.cachet.offsetParent, 'arrêté absent');
      verifier('Sans modalités : même choix dans « Acomptes »', (ouvrirAcomptes(), !$('#acomptes-afficher-modalites').checked), 'case cochée');
      $('#modale-acomptes').close();
      await api.selftest.exporter('apercu-sans-modalites');
      el.modalitesMasquees.click();
      await deuxImages();
      verifier('Avec modalités : bloc réaffiché', !el.modalites.classList.contains('masquees') && !!el.titreModalites.offsetParent
        && !el.modalitesMasquees.offsetParent, 'bloc toujours masqué');

      // --- Lignes : ajout, saisie, calcul, suppression
      $('#btn-ajouter-ligne').click();
      egal('Ligne ajoutée', lignesDom().length, 7);
      const nouvelle = lignesDom()[6];
      saisir($('.designation', nouvelle), 'Main d’oeuvre\nsur deux lignes');
      saisir($('.unite', nouvelle), 'Forfait');
      saisir($('.quantite', nouvelle), '2,5');
      saisir($('.pu', nouvelle), '1000');
      egal('Quantité reformatée', $('.quantite', nouvelle).value, '2,50');
      egal('Prix reformaté', $('.pu', nouvelle).value.replace(/ /g, ' '), '1 000');
      egal('Montant 2,5 × 1 000', texte($('.montant', nouvelle)), '2 500');
      egal('HT avec la nouvelle ligne', valeurTotal('ht'), '987 500');
      saisir($('.quantite', nouvelle), 'abc');
      egal('Saisie invalide = 0', texte($('.montant', nouvelle)), '0');
      $('button[data-action="supprimer"]', nouvelle).click();
      egal('Ligne supprimée', lignesDom().length, 6);
      egal('HT après suppression', valeurTotal('ht'), '985 000');

      // --- Numérotation et enregistrement
      egal('Numéro suivant', await prochainNumero('facture'), '49 /ERZ/ FACPRO /26');
      const enregistre = await actionEnregistrer();
      verifier('Enregistrement', enregistre && magasin.doc.id && !magasin.estModifie(), 'échec');
      const liste = await Stockage.lister();
      egal('Liste des documents', liste.length, 1);
      egal('Total TTC dans la liste', liste[0] && liste[0].total, 1182000);
      egal('Client dans la liste', liste[0] && liste[0].client, 'VIVO ENERGIE Madagascar');
      const relu = await Stockage.lire(magasin.doc.id);
      egal('Relecture du document', relu && Etat.empreinte(relu), Etat.empreinte(magasin.doc));
      egal('Numéro suivant après enregistrement', await prochainNumero('facture'), '49 /ERZ/ FACPRO /26');

      // --- Historique : statut payé, facture suivante, devis facturé, filtres, export Excel
      const lignesHistorique = () => $$('#liste-documents tr');
      const celluleHistorique = (tr, n) => texte(tr.children[n]);
      await ouvrirHistorique();
      egal('Historique : 1 document', lignesHistorique().length, 1);
      let ligne48 = lignesHistorique()[0];
      egal('Historique : total TTC', celluleHistorique(ligne48, 4), '1 182 000 Ar');
      egal('Historique : net à payer', celluleHistorique(ligne48, 5), '945 600 Ar');
      verifier('Historique : facture à encaisser', /À encaisser/.test(celluleHistorique(ligne48, 6)), celluleHistorique(ligne48, 6));
      $('input.payee', ligne48).click();
      await attendre(() => documentsListes[0] && documentsListes[0].payee);
      verifier('Historique : facture marquée payée', documentsListes[0].payee && magasin.doc.payee && !magasin.estModifie(), JSON.stringify(documentsListes[0]));
      verifier('Historique : statut payé enregistré sur disque', (await Stockage.lire(magasin.doc.id)).payee === true, 'non enregistré');
      $('button[data-action="suivante"]', lignesHistorique()[0]).click();
      await attendre(() => magasin.doc.numero === '49 /ERZ/ FACPRO /26');
      egal('Facture suivante : numéro', magasin.doc.numero, '49 /ERZ/ FACPRO /26');
      egal('Facture suivante : acomptes déduits', magasin.doc.acomptes.map((a) => a.deduit).join(','), 'true,true,false');
      egal('Facture suivante : origine', magasin.doc.origine && magasin.doc.origine.numero, '48 /ERZ/ FACPRO /26');
      egal('Facture suivante : net à payer', texte(el.arreteChiffres), '(Ar 591 000)');
      verifier('Facture suivante : non payée', magasin.doc.payee === false, 'payée');
      await actionEnregistrer();

      const devis = Etat.documentVierge();
      Object.assign(devis, { type: 'devis', destinataire: 'SOCIETE RAKOTO SARL\nAnalakely', objet: 'Peinture façade' });
      devis.lignes = [{ designation: 'Peinture façade', unite: 'm²', quantite: 100, prixUnitaire: 5000 }];
      devis.acomptes = Etat.echeancierType('devis');
      devis.numero = await prochainNumero('devis');
      egal('Premier devis : numéro de la série devis', devis.numero, '1 /ERZ/ DEVIS /26');
      magasin.remplacer(devis, false);
      await actionEnregistrer();
      await ouvrirHistorique();
      egal('Historique : 3 documents', lignesHistorique().length, 3);
      $('#filtre-type').value = 'devis';
      $('#filtre-type').dispatchEvent(new Event('change'));
      egal('Filtre « Devis »', lignesHistorique().length, 1);
      $('button[data-action="facturer"]', lignesHistorique()[0]).click();
      await attendre(() => magasin.doc.type === 'facture' && magasin.doc.origine && magasin.doc.origine.type === 'devis');
      egal('Facturer un devis : numéro', magasin.doc.numero, '50 /ERZ/ FACPRO /26');
      egal('Facturer un devis : premier acompte déduit', magasin.doc.acomptes.map((a) => a.deduit).join(','), 'true,false,false');
      egal('Facturer un devis : client repris', Etat.nomClient(magasin.doc), 'SOCIETE RAKOTO SARL');
      await actionEnregistrer();
      await ouvrirHistorique();
      $('#filtre-type').value = '';
      $('#filtre-statut').value = 'devis-facture';
      $('#filtre-statut').dispatchEvent(new Event('change'));
      egal('Filtre « Devis facturés »', lignesHistorique().length, 1);
      verifier('Devis marqué « Facturé »', /Facturé \(n° 50/.test(celluleHistorique(lignesHistorique()[0], 6)), celluleHistorique(lignesHistorique()[0], 6));
      $('#filtre-statut').value = 'payee';
      $('#filtre-statut').dispatchEvent(new Event('change'));
      egal('Filtre « Factures payées »', lignesHistorique().length, 1);
      $('#filtre-statut').value = '';
      $('#filtre-statut').dispatchEvent(new Event('change'));
      saisir($('#recherche-documents'), 'vivo');
      egal('Recherche « vivo »', lignesHistorique().length, 2);
      saisir($('#recherche-documents'), 'façade');
      egal('Recherche dans l’objet', lignesHistorique().length, 2);
      saisir($('#recherche-documents'), '');
      verifier('Résumé de l’historique', /4 documents affichés/.test(texte($('#resume-historique'))) && /à encaisser/.test(texte($('#resume-historique'))),
        texte($('#resume-historique')));
      const csv = csvHistorique(documentsListes);
      verifier('Export Excel : en-tête', csv.startsWith('Type;Numéro;Date;Client;Objet;Total HT;Remise;TVA;Total TTC;Acomptes déduits;Net à payer;Statut;Payée le;Origine'), csv.split('\n')[0]);
      verifier('Export Excel : facture payée', /Facture;48 \/ERZ\/ FACPRO \/26;14\/09\/2026;VIVO ENERGIE Madagascar;.*;985000;0;197000;1182000;236400;945600;Payée;/.test(csv), csv);
      $('#modale-historique').close();

      // --- Exemple de l'utilisateur : 562 500 Ar sans TVA, acompte de 20 % déduit → 450 000 Ar
      const exemple = Etat.documentVierge();
      exemple.lignes = [{ designation: 'Fourniture et pose carrelage', unite: 'm²', quantite: 12.5, prixUnitaire: 45000 }];
      exemple.tva.active = false;
      exemple.acomptes = [Etat.nouvelAcompte(20, 'Début des travaux', true)];
      magasin.remplacer(exemple, true);
      egal('Exemple 450 000 : en lettres', texte(el.arretePhrase),
        'Arrêtée la présente facture à la somme de: QUATRE CENT CINQUANTE MILLE ARIARY');
      egal('Exemple 450 000 : en chiffres', texte(el.arreteChiffres), '(Ar 450 000)');

      // --- Frappe réelle au clavier dans la PREMIÈRE ligne d'un document neuf (une seule ligne)
      magasin.remplacer(Etat.documentVierge(), true);
      const taper = async (champ, valeur) => {
        champ.focus();
        await api.selftest.taper(valeur);
        await deuxImages();
      };
      const premiere = () => lignesDom()[0];
      await taper($('.designation', premiere()), 'Fourniture carrelage');
      egal('Frappe dans la 1re ligne : désignation complète', $('.designation', premiere()).value, 'Fourniture carrelage');
      verifier('Frappe dans la 1re ligne : le curseur reste dans le champ', document.activeElement === $('.designation', premiere()),
        'focus sur ' + (document.activeElement && document.activeElement.className));
      await taper($('.quantite', premiere()), '12,5');
      egal('Frappe dans la 1re ligne : quantité', $('.quantite', premiere()).value, '12,5');
      await taper($('.pu', premiere()), '45000');
      egal('Frappe dans la 1re ligne : montant calculé', texte($('.montant', premiere())), '562 500');
      egal('Frappe dans la 1re ligne : document à jour', magasin.doc.lignes[0].designation, 'Fourniture carrelage');

      // --- Accès total (frappe réelle) : textes imprimés, colonne ajoutée, titre de section, remarque
      const avantLibre = Etat.cloner(magasin.doc);
      const libre = Etat.documentVierge();
      libre.lignes = [
        { type: 'article', designation: 'Étanchéité terrasse', unite: 'm²', quantite: 10, prixUnitaire: 50000, extra: {} },
        { type: 'article', designation: 'Relevés', unite: 'ml', quantite: 4, prixUnitaire: 25000, extra: {} }
      ];
      libre.tva.active = false;
      libre.acomptes = [Etat.nouvelAcompte(20, 'Début des travaux', true)];
      magasin.remplacer(libre, true);
      await deuxImages();
      const libelleReste = $('tr[data-total="reste"] .libelle-editable', el.blocFin);
      libelleReste.focus();
      document.getSelection().selectAllChildren(libelleReste);
      await api.selftest.taper('NET À PAYER');
      await deuxImages();
      egal('Texte imprimé modifié au clavier (reste à payer)', magasin.doc.libelles.reste, 'NET À PAYER');
      verifier('Texte imprimé : le curseur reste dans le texte', document.activeElement === libelleReste
        && libelleReste === $('tr[data-total="reste"] .libelle-editable', el.blocFin), 'élément recréé ou focus perdu');
      libelleReste.blur();
      egal('Texte imprimé : rendu', texte($('tr[data-total="reste"] td.libelle', el.blocFin)), 'NET À PAYER');
      egal('Texte imprimé : montant inchangé', valeurTotal('reste'), '480 000');

      $('#btn-personnaliser').click();
      const champAcompte = $('#perso-textes input[data-cle="acompte"]');
      champAcompte.focus();
      champAcompte.select();
      await api.selftest.taper('AVANCE N°');
      await deuxImages();
      verifier('« Personnaliser » : ACOMPTE remplacé par AVANCE', /^AVANCE N°1 DÉDUIT \(20 %\)$/.test(texte($('tr[data-total="acompte-1"] td.libelle', el.blocFin))),
        texte($('tr[data-total="acompte-1"] td.libelle', el.blocFin)));
      $('#perso-num').checked = false;
      $('#perso-num').dispatchEvent(new Event('change', { bubbles: true }));
      egal('« Personnaliser » : colonne N° masquée', $$('th', el.enteteTableau).length, 5);
      $('#perso-num').checked = true;
      $('#perso-num').dispatchEvent(new Event('change', { bubbles: true }));
      $('#modale-personnaliser').close();
      await deuxImages();

      $('#btn-ajouter-colonne').click();
      await deuxImages();
      await api.selftest.taper('RÉF.');
      await deuxImages();
      const colonneLibre = magasin.doc.colonnes[0];
      egal('Colonne ajoutée : titre tapé', colonneLibre && colonneLibre.titre, 'RÉF.');
      egal('Colonne ajoutée : 7 colonnes', $$('th', el.enteteTableau).length, 7);
      await taper($('textarea[data-cle="extra"]', lignesDom()[0]), 'A-12');
      egal('Colonne ajoutée : cellule tapée', magasin.doc.lignes[0].extra[colonneLibre.id], 'A-12');

      $('#btn-ajouter-titre').click();
      await deuxImages();
      await api.selftest.taper('LOT 2 : RELEVÉS');
      await deuxImages();
      const derniereLigne = magasin.doc.lignes[magasin.doc.lignes.length - 1];
      egal('Titre de section tapé', derniereLigne.type + ' / ' + derniereLigne.designation, 'titre / LOT 2 : RELEVÉS');
      egal('Titre de section : sans montant', valeurTotal('ht'), '600 000');
      egal('Titre de section : numéros des lignes', $$('.numero-ligne', el.tableau).map(texte).join(','), '1,2');

      await taper(el.remarque, 'Garantie décennale sur l’étanchéité.');
      egal('Remarque tapée', magasin.doc.remarque, 'Garantie décennale sur l’étanchéité.');
      verifier('Remarque imprimée', !el.blocRemarque.classList.contains('vide'), 'bloc masqué');
      const exportLibre = await api.selftest.exporter('apercu-personnalise');
      verifier('Document personnalisé : une page', exportLibre && exportLibre.pages === 1, 'pages : ' + (exportLibre && exportLibre.pages));

      // Titres de colonnes longs : jamais masqués ni coupés au milieu d'un mot
      const plageDe = (element) => {
        const r = document.createRange();
        r.selectNodeContents(element);
        return r;
      };
      const entierementVisible = (element) => plageDe(element).getBoundingClientRect().width <= element.closest('th').clientWidth + 0.5;
      const titrePu = $('[data-libelle="colPu"]', el.enteteTableau);
      titrePu.focus();
      document.getSelection().selectAllChildren(titrePu);
      await api.selftest.taper('PRIX UNITAIRE HT (Ar)');
      await deuxImages();
      titrePu.blur();
      egal('Titre de colonne long : texte gardé', magasin.doc.libelles.colPu, 'PRIX UNITAIRE HT (Ar)');
      verifier('Titre de colonne long : entièrement visible (retour à la ligne)', entierementVisible(titrePu) && plageDe(titrePu).getClientRects().length >= 2,
        plageDe(titrePu).getBoundingClientRect().width + ' / ' + titrePu.closest('th').clientWidth);
      const titreLibre = $('.libelle-editable[data-colonne]', el.enteteTableau);
      titreLibre.focus();
      document.getSelection().selectAllChildren(titreLibre);
      await api.selftest.taper('LOCALISATION');
      await deuxImages();
      titreLibre.blur();
      verifier('Titre de colonne : un mot trop long n’est jamais coupé (police réduite)',
        plageDe(titreLibre).getClientRects().length === 1 && entierementVisible(titreLibre),
        plageDe(titreLibre).getClientRects().length + ' ligne(s), ' + titreLibre.closest('th').style.fontSize);

      // --- Modules de gestion : salaires, avances, dépenses, gaz, bilan (autotest-gestion.js)
      await AutotestGestion.lancer({ verifier, egal, attendre, deuxImages, texte, taper: api.selftest.taper });
      Modules.afficher('documents');

      // --- Document long : saut de page, en-tête répété, totaux avec la dernière ligne
      magasin.remplacer(avantLibre, true);
      magasin.modifier((doc) => {
        for (let i = 0; i < 38; i++) {
          doc.lignes.push({
            designation: i % 4 === 0 ? 'Ligne de test ' + (i + 7) + '\nsur deux lignes pour vérifier les sauts de page' : 'Ligne de test ' + (i + 7),
            unite: 'U/te',
            quantite: 1,
            prixUnitaire: 1000
          });
        }
      }, 'structure');
      afficherLignes();
      await deuxImages();
      const multi = await api.selftest.exporter('apercu-multipage');
      verifier('Document long sur plusieurs pages', multi && multi.pages >= 2, 'pages : ' + (multi && multi.pages));
    } catch (erreur) {
      verifier('Exception pendant l’autotest', false, erreur && erreur.stack ? erreur.stack : erreur);
    }

    await api.selftest.terminer({ succes: controles.every((c) => c.ok), controles });
  }

  // Services offerts aux modules de gestion (en-tête des rapports, historique des factures)
  window.App = { entreprise, ouvrirHistorique };

  demarrer().catch((erreur) => {
    console.error(erreur);
    notifier('Erreur au démarrage : ' + erreur.message, 'erreur');
    if (modeSelftest) api.selftest.terminer({ succes: false, controles: [{ nom: 'Démarrage', ok: false, detail: erreur.stack }] });
  });
})();
