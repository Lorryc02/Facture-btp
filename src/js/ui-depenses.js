/*
 * ui-depenses.js — module « Dépenses et gaz » : dépenses par catégorie, bonbonnes de gaz
 * (stock, achats, sorties vers les chantiers, inventaire, alerte et autonomie), charges mensuelles
 * créées en un clic, coût par chantier. Calculs dans depenses.js ; enregistrement automatique (gestion.js).
 *
 * Objet global : `UIDepenses`.
 */
(function (racine) {
  'use strict';

  const { $, h, montantAr, pluriel, dateCourte, aujourdhui, notifier, confirmer, formulaire } = racine.UI;
  const vue = $('#vue-depenses');
  const fmt = (n) => Calc.formaterMontant(n);
  const donnees = () => Gestion.depenses;
  const modifier = (mutateur) => Gestion.modifier('depenses', mutateur);
  const etat = { onglet: 'depenses', mode: 'mois', periode: Paie.periodeDe(aujourdhui()), annee: aujourdhui().slice(0, 4), categorie: '', recherche: '' };
  let chantiersDocuments = []; // noms de clients et objets des devis / factures (suggestions)

  // ------------------------------------------------------------------ Période

  /** Bornes de la période affichée : { debut, fin, libelle }. */
  function bornes() {
    if (etat.mode === 'tout') return { debut: '', fin: '', libelle: 'Toutes les dates' };
    if (etat.mode === 'annee') return { debut: etat.annee + '-01-01', fin: etat.annee + '-12-31', libelle: 'Année ' + etat.annee };
    return { debut: etat.periode + '-01', fin: Paie.finPeriode(etat.periode), libelle: Paie.libellePeriode(etat.periode) };
  }

  function selecteurPeriode() {
    const aller = (n) => {
      if (etat.mode === 'annee') etat.annee = String(Number(etat.annee) + n);
      else etat.periode = Paie.decalerPeriode(etat.periode, n);
      rendre();
    };
    const modes = h('select', { 'aria-label': 'Période', on: { change: (e) => { etat.mode = e.target.value; rendre(); } } },
      [['mois', 'Mois'], ['annee', 'Année'], ['tout', 'Tout']].map(([v, t]) => h('option', { value: v, text: t, selected: etat.mode === v })));
    return h('div', { class: 'selecteur-periode' },
      modes,
      etat.mode !== 'tout' ? h('button', { type: 'button', title: 'Précédent', text: '◀', on: { click: () => aller(-1) } }) : null,
      h('span', { class: 'periode', text: bornes().libelle }),
      etat.mode !== 'tout' ? h('button', { type: 'button', title: 'Suivant', text: '▶', on: { click: () => aller(1) } }) : null);
  }

  // ------------------------------------------------------------------ Rendu

  function rendre() {
    const onglet = (cle, texte) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(etat.onglet === cle), dataset: { onglet: cle }, text: texte,
      on: { click: () => { etat.onglet = cle; rendre(); } }
    });
    const alertesGaz = Depenses.stockGaz(donnees(), aujourdhui()).filter((s) => s.alerte && (s.achetees > 0 || s.consommees > 0)).length;
    const aCreer = chargesManquantes().nombre;
    const contenus = { depenses: vueDepenses, gaz: vueGaz, charges: vueCharges, chantiers: vueChantiers };
    vue.replaceChildren(
      h('div', { class: 'entete-module' },
        h('h1', { text: 'Dépenses et gaz' }),
        selecteurPeriode(),
        h('div', { class: 'actions-module' },
          h('button', { type: 'button', id: 'dep-nouvelle', class: 'principal', text: '+ Dépense', on: { click: () => formulaireDepense() } }),
          h('button', { type: 'button', id: 'dep-achat-gaz', text: '+ Achat de gaz', on: { click: () => formulaireAchatGaz() } }),
          h('button', { type: 'button', id: 'dep-sortie-gaz', text: '− Sortie de gaz', on: { click: () => formulaireSortieGaz() } }))),
      h('div', { class: 'onglets-module', role: 'tablist' },
        onglet('depenses', 'Dépenses'),
        onglet('gaz', 'Bonbonnes de gaz' + (alertesGaz ? ' ⚠' : '')),
        onglet('charges', 'Charges mensuelles' + (aCreer ? ' (' + aCreer + ' à créer)' : '')),
        onglet('chantiers', 'Coût par chantier')),
      h('div', { class: 'contenu-module' }, contenus[etat.onglet]()));
  }

  function carte(titre, valeur, detail, classe) {
    return h('div', { class: 'carte' + (classe ? ' ' + classe : '') }, h('div', { class: 'titre-carte', text: titre }),
      h('div', { class: 'valeur-carte', text: valeur }), detail ? h('div', { class: 'detail-carte', text: detail }) : null);
  }

  // ------------------------------------------------------------------ Dépenses

  function vueDepenses() {
    const { debut, fin, libelle } = bornes();
    const d = donnees();
    const t = Depenses.totaux(d, debut, fin);
    const gaz = d.depenses.filter((x) => x.gaz && (!debut || (x.date >= debut && x.date <= fin)));
    const liste = d.depenses.filter((x) => (!debut || (x.date >= debut && x.date <= fin)) && (!etat.categorie || x.categorie === etat.categorie))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const max = Math.max(1, ...t.parCategorie.map((c) => c.total));

    const recherche = h('input', { type: 'search', class: 'recherche', placeholder: 'Rechercher (libellé, chantier, fournisseur, montant…)', autocomplete: 'off' });
    recherche.value = etat.recherche; // gardée quand on change de catégorie ou de période
    const corps = h('tbody', {}, liste.map(ligneDepense));
    // Filtre instantané : on masque les lignes, rien n'est recréé pendant la frappe
    const filtrer = () => {
      const q = recherche.value.trim().toLowerCase();
      etat.recherche = recherche.value;
      Array.from(corps.children).forEach((tr) => { tr.hidden = !!q && !tr.dataset.recherche.includes(q); });
    };
    recherche.addEventListener('input', filtrer);
    filtrer();
    const categories = h('select', { 'aria-label': 'Catégorie', on: { change: (e) => { etat.categorie = e.target.value; rendre(); } } },
      h('option', { value: '', text: 'Toutes les catégories' }),
      Depenses.CATEGORIES.map((c) => h('option', { value: c.id, text: c.nom, selected: etat.categorie === c.id })));

    return h('div', {},
      h('div', { class: 'cartes' },
        carte('Dépenses — ' + libelle, montantAr(t.total), pluriel(t.nombre, 'dépense', 'dépenses')),
        carte('Gaz acheté', montantAr(gaz.reduce((s, x) => s + x.montant, 0)),
          pluriel(Math.round(gaz.reduce((s, x) => s + x.gaz.nombre, 0) * 100) / 100, 'bonbonne', 'bonbonnes')),
        carte('À payer (à crédit)', montantAr(t.aPayer), t.aPayer ? 'dettes fournisseurs' : 'rien à payer', t.aPayer ? 'attention' : ''),
        carte('Plus grosse catégorie', t.parCategorie[0] ? montantAr(t.parCategorie[0].total) : '—', t.parCategorie[0] ? t.parCategorie[0].nom : '')),
      t.parCategorie.length ? h('div', { class: 'barres', id: 'dep-categories' }, t.parCategorie.map((c) => h('div', { class: 'barre' },
        h('span', { class: 'nom-barre', text: c.nom }),
        h('span', { class: 'piste' }, h('span', { class: 'rempli', style: { width: Math.max(2, Math.round(c.total * 100 / max)) + '%' } })),
        h('span', { class: 'valeur-barre', text: montantAr(c.total) })))) : null,
      h('div', { class: 'filtres-module' }, recherche, categories,
        h('button', { type: 'button', text: 'Exporter (Excel)', on: { click: () => exporterCsv(liste) } }),
        h('button', { type: 'button', text: 'Rapport PDF', on: { click: () => UI.imprimerRapport(rapportDepenses(), 'Depenses-' + libelle.replace(/\s+/g, '-') + '.pdf', 'pdf') } })),
      liste.length ? h('table', { class: 'table-gestion', id: 'table-depenses' },
        h('thead', {}, h('tr', {}, ['Date', 'Catégorie', 'Libellé', 'Chantier', 'Fournisseur', 'Quantité × prix', 'Montant', 'Paiement', '']
          .map((x, i) => h('th', { class: i === 6 ? 'nombre' : '', text: x })))),
        corps) : h('p', { class: 'vide-module', text: 'Aucune dépense sur cette période. « + Dépense » pour en ajouter une.' }));
  }

  function ligneDepense(x) {
    const mode = (Depenses.MODES.find((m) => m.id === x.mode) || {}).nom || '';
    const quantite = x.gaz ? Calc.formaterPourcent(x.gaz.nombre) + ' bonbonne(s)'
      : (x.quantite !== null && x.prixUnitaire ? Calc.formaterPourcent(x.quantite) + ' × ' + fmt(x.prixUnitaire) : '');
    const tr = h('tr', { class: x.mode === 'credit' ? 'a-payer' : '', dataset: { id: x.id } },
      h('td', { text: dateCourte(x.date) }),
      h('td', { text: Depenses.nomCategorie(x.categorie) }),
      h('td', { text: x.libelle }),
      h('td', { text: x.chantier }),
      h('td', { text: x.fournisseur }),
      h('td', { text: quantite }),
      h('td', { class: 'nombre fort', text: fmt(x.montant) }),
      h('td', { text: mode }),
      h('td', { class: 'actions' },
        h('button', { type: 'button', class: 'petit', text: 'Modifier', on: { click: () => (x.gaz ? formulaireAchatGaz(null, x) : formulaireDepense(x)) } }),
        h('button', { type: 'button', class: 'petit', text: 'Copier', title: 'Nouvelle dépense identique, à la date du jour', on: { click: () => dupliquer(x) } }),
        h('button', { type: 'button', class: 'petit danger', text: '×', title: 'Supprimer', on: { click: () => supprimerDepense(x) } })));
    tr.dataset.recherche = [x.libelle, x.chantier, x.fournisseur, Depenses.nomCategorie(x.categorie), x.justificatif, x.note, fmt(x.montant).replace(/\u00A0/g, ' '), x.montant]
      .join(' ').toLowerCase();
    return tr;
  }

  function suggestionsChantiers() {
    return Array.from(new Set([...Depenses.nomsChantiers(donnees()), ...chantiersDocuments])).slice(0, 300);
  }

  async function formulaireDepense(depense, modele) {
    const nouvelle = !depense;
    const x = depense || Object.assign(Depenses.nouvelleDepense(aujourdhui()), modele || {});
    const types = donnees().gaz.types;
    const valeurs = await formulaire({
      titre: nouvelle ? 'Nouvelle dépense' : 'Dépense du ' + dateCourte(x.date),
      aide: 'Montant = quantité × prix unitaire si vous les remplissez, sinon le montant saisi. Rattachez la dépense à un chantier pour connaître son coût réel.',
      valeurs: Object.assign({}, x, { typeGaz: x.gaz ? x.gaz.typeId : (types[0] ? types[0].id : ''), nombreGaz: x.gaz ? x.gaz.nombre : 0,
        quantite: x.quantite === null ? '' : x.quantite, prixUnitaire: x.prixUnitaire === null ? 0 : x.prixUnitaire }),
      champs: [
        { cle: 'date', libelle: 'Date', type: 'date', demi: true },
        { cle: 'categorie', libelle: 'Catégorie', type: 'choix', demi: true, options: Depenses.CATEGORIES.map((c) => ({ valeur: c.id, texte: c.nom })) },
        { cle: 'libelle', libelle: 'Libellé', type: 'texte', placeholder: 'Ex. Membrane SBS 4 mm, gasoil, location échafaudage…' },
        { cle: 'typeGaz', libelle: 'Type de bonbonne', type: 'choix', demi: true, options: types.map((t) => ({ valeur: t.id, texte: t.nom })), visible: (v) => v.categorie === 'gaz' },
        { cle: 'nombreGaz', libelle: 'Nombre de bonbonnes achetées', type: 'nombre', demi: true, visible: (v) => v.categorie === 'gaz' },
        { cle: 'chantier', libelle: 'Chantier (facultatif)', type: 'texte', demi: true, suggestions: suggestionsChantiers(), visible: (v) => v.categorie !== 'gaz' },
        { cle: 'fournisseur', libelle: 'Fournisseur', type: 'texte', demi: true },
        { cle: 'quantite', libelle: 'Quantité', type: 'nombre', demi: true },
        { cle: 'prixUnitaire', libelle: 'Prix unitaire', type: 'montant', demi: true },
        { cle: 'montant', libelle: 'Montant (si pas de quantité × prix)', type: 'montant', demi: true },
        { cle: 'total', libelle: 'Montant retenu', type: 'calcule', demi: true, calcul: (v) => montantAr(Depenses.montantDepense(v)) },
        { cle: 'mode', libelle: 'Paiement', type: 'choix', demi: true, options: Depenses.MODES.map((m) => ({ valeur: m.id, texte: m.nom })) },
        { cle: 'justificatif', libelle: 'N° de facture / reçu', type: 'texte', demi: true },
        { cle: 'note', libelle: 'Note', type: 'zone', lignes: 2 }
      ],
      verifier: (v) => {
        if (!v.date) return 'Indiquez la date.';
        if (Depenses.montantDepense(v) <= 0) return 'Indiquez le montant (ou la quantité et le prix unitaire).';
        if (v.categorie === 'gaz' && v.nombreGaz <= 0) return 'Indiquez le nombre de bonbonnes achetées.';
        return '';
      }
    });
    if (!valeurs) return;
    const fiche = Depenses.normaliserDepense(Object.assign({}, x, valeurs, {
      id: x.id,
      quantite: valeurs.quantite === 0 ? null : valeurs.quantite,
      prixUnitaire: valeurs.prixUnitaire || null,
      gaz: valeurs.categorie === 'gaz' ? { typeId: valeurs.typeGaz, nombre: valeurs.nombreGaz } : null,
      chantier: valeurs.categorie === 'gaz' ? '' : valeurs.chantier.trim()
    }));
    enregistrerDepense(fiche);
    notifier((nouvelle ? 'Dépense ajoutée : ' : 'Dépense modifiée : ') + montantAr(fiche.montant) + '.', 'succes');
  }

  function enregistrerDepense(fiche) {
    modifier((d) => {
      const i = d.depenses.findIndex((x) => x.id === fiche.id);
      if (i >= 0) d.depenses[i] = fiche;
      else d.depenses.push(fiche);
    });
    rendre();
  }

  function dupliquer(x) {
    const copie = Object.assign({}, x, { id: Depenses.nouvelId('d'), date: aujourdhui(), recurrenteId: '' });
    if (x.gaz) formulaireAchatGaz(null, null, copie);
    else formulaireDepense(null, copie);
  }

  async function supprimerDepense(x) {
    if (!(await confirmer('Supprimer la dépense « ' + (x.libelle || Depenses.nomCategorie(x.categorie)) + ' » de ' + montantAr(x.montant) + ' ?',
      x.gaz ? 'C’est un achat de gaz : le stock de bonbonnes diminuera.' : 'Cette action est irréversible.'))) return;
    modifier((d) => { d.depenses = d.depenses.filter((y) => y.id !== x.id); });
    rendre();
  }

  // ------------------------------------------------------------------ Bonbonnes de gaz

  function vueGaz() {
    const d = donnees();
    const stocks = Depenses.stockGaz(d, aujourdhui());
    const { debut, fin, libelle } = bornes();
    const consommation = Depenses.consommationGaz(d, debut, fin);
    const historique = [
      ...d.depenses.filter((x) => x.gaz).map((x) => ({ date: x.date, typeId: x.gaz.typeId, sorte: 'achat', nombre: x.gaz.nombre, detail: x.fournisseur, montant: x.montant, id: x.id })),
      ...d.gaz.mouvements.map((m) => ({ date: m.date, typeId: m.typeId, sorte: m.sorte, nombre: m.nombre, detail: m.chantier || m.note, montant: null, id: m.id }))
    ].filter((m) => !debut || (m.date >= debut && m.date <= fin)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const nomType = (id) => (d.gaz.types.find((t) => t.id === id) || { nom: '?' }).nom;

    return h('div', {},
      h('div', { class: 'cartes cartes-gaz', id: 'gaz-stocks' }, stocks.map((s) => {
        const conso = consommation.find((c) => c.type.id === s.type.id);
        const utilise = s.achetees > 0 || s.consommees > 0;
        return h('div', { class: 'carte carte-gaz' + (s.alerte && utilise ? ' alerte' : ''), dataset: { type: s.type.id } },
          h('div', { class: 'titre-carte', text: s.type.nom }),
          h('div', { class: 'valeur-carte', text: Calc.formaterPourcent(s.stock) + ' en stock' }),
          h('div', { class: 'detail-carte', text: s.negatif ? '⚠ Stock négatif : un achat n’a pas été enregistré (ou faites un inventaire)'
            : s.alerte && utilise ? '⚠ Stock bas (seuil ' + Calc.formaterPourcent(s.type.seuil) + ') : pensez à racheter'
              : 'Seuil d’alerte : ' + Calc.formaterPourcent(s.type.seuil) }),
          h('div', { class: 'detail-carte', text: 'Coût moyen : ' + montantAr(s.coutMoyen) + ' · valeur du stock : ' + montantAr(s.valeurStock) }),
          h('div', { class: 'detail-carte', text: 'Consommé sur 30 jours : ' + Calc.formaterPourcent(s.consommation30j)
            + (s.autonomieJours !== null ? ' · autonomie ≈ ' + pluriel(s.autonomieJours, 'jour', 'jours') : '') }),
          h('div', { class: 'detail-carte', text: libelle + ' : ' + Calc.formaterPourcent(conso.nombre) + ' consommée(s), ' + montantAr(conso.cout) }),
          h('div', { class: 'actions-carte' },
            h('button', { type: 'button', class: 'petit', text: '+ Achat', on: { click: () => formulaireAchatGaz(s.type.id) } }),
            h('button', { type: 'button', class: 'petit', text: '− Sortie', on: { click: () => formulaireSortieGaz(s.type.id) } }),
            h('button', { type: 'button', class: 'petit', text: 'Inventaire', title: 'Corriger le stock après comptage', on: { click: () => formulaireInventaire(s) } }),
            h('button', { type: 'button', class: 'petit', text: 'Réglages', on: { click: () => formulaireTypeGaz(s.type) } })));
      })),
      h('div', { class: 'filtres-module' },
        h('button', { type: 'button', text: '+ Type de bonbonne', on: { click: () => formulaireTypeGaz() } }),
        h('span', { class: 'resume', text: 'Achat = bonbonnes pleines qui entrent en stock (et une dépense). Sortie = bonbonnes envoyées sur un chantier : leur coût est compté pour ce chantier.' })),
      historique.length ? h('table', { class: 'table-gestion', id: 'table-gaz' },
        h('thead', {}, h('tr', {}, ['Date', 'Bonbonne', 'Mouvement', 'Chantier / fournisseur / motif', 'Montant', ''].map((x, i) => h('th', { class: i === 4 ? 'nombre' : '', text: x })))),
        h('tbody', {}, historique.map((m) => h('tr', { class: 'mouvement-' + m.sorte },
          h('td', { text: dateCourte(m.date) }),
          h('td', { text: nomType(m.typeId) }),
          h('td', { text: m.sorte === 'achat' ? 'Achat : +' + Calc.formaterPourcent(m.nombre)
            : m.sorte === 'consommation' ? 'Sortie : −' + Calc.formaterPourcent(m.nombre)
              : 'Inventaire : ' + (m.nombre >= 0 ? '+' : '−') + Calc.formaterPourcent(Math.abs(m.nombre)) }),
          h('td', { text: m.detail || '' }),
          h('td', { class: 'nombre', text: m.montant === null ? '' : fmt(m.montant) }),
          h('td', { class: 'actions' }, h('button', { type: 'button', class: 'petit danger', text: '×', title: 'Supprimer ce mouvement',
            on: { click: () => supprimerMouvementGaz(m) } })))))) : h('p', { class: 'vide-module', text: 'Aucun mouvement de gaz sur cette période.' }));
  }

  async function formulaireAchatGaz(typeId, depense, modele) {
    const d = donnees();
    const x = depense || modele || null;
    const type = d.gaz.types.find((t) => t.id === (x && x.gaz ? x.gaz.typeId : typeId)) || d.gaz.types[0];
    if (!type) return formulaireTypeGaz();
    // Prix d'un achat existant : son prix unitaire, sinon son montant / nombre (achat saisi par « + Dépense »)
    const nombreInitial = x && x.gaz ? x.gaz.nombre : 0;
    const prixInitial = x && x.prixUnitaire ? x.prixUnitaire
      : x && x.gaz && x.gaz.nombre > 0 && x.montant > 0 ? Math.round(x.montant / x.gaz.nombre)
        : (type.prix || Depenses.coutMoyen(d, type.id));
    const valeurs = await formulaire({
      titre: depense ? 'Achat de gaz du ' + dateCourte(depense.date) : 'Achat de bonbonnes de gaz',
      aide: 'Les bonbonnes achetées entrent en stock ; l’achat est aussi compté dans les dépenses (catégorie Gaz).',
      valeurs: {
        date: x ? x.date : aujourdhui(), typeId: type.id, nombre: nombreInitial, prix: prixInitial,
        fournisseur: x ? x.fournisseur : '', mode: x ? x.mode : 'especes', justificatif: x ? x.justificatif : '', memoriser: !depense
      },
      champs: [
        { cle: 'date', libelle: 'Date', type: 'date', demi: true },
        { cle: 'typeId', libelle: 'Type de bonbonne', type: 'choix', demi: true, options: d.gaz.types.map((t) => ({ valeur: t.id, texte: t.nom })) },
        { cle: 'nombre', libelle: 'Nombre de bonbonnes', type: 'nombre', demi: true },
        { cle: 'prix', libelle: 'Prix par bonbonne', type: 'montant', demi: true },
        { cle: 'total', libelle: 'Total', type: 'calcule', demi: true, calcul: (v) => montantAr(Calc.montantLigne(v.nombre, v.prix)) },
        { cle: 'fournisseur', libelle: 'Fournisseur', type: 'texte', demi: true },
        { cle: 'mode', libelle: 'Paiement', type: 'choix', demi: true, options: Depenses.MODES.map((m) => ({ valeur: m.id, texte: m.nom })) },
        { cle: 'justificatif', libelle: 'N° de facture / reçu', type: 'texte', demi: true },
        { cle: 'memoriser', libelle: 'Retenir ce prix comme prix habituel de ce type de bonbonne', type: 'case' }
      ],
      verifier: (v) => (v.nombre <= 0 ? 'Indiquez le nombre de bonbonnes.' : v.prix <= 0 ? 'Indiquez le prix par bonbonne.' : '')
    });
    if (!valeurs) return;
    const nomType = (d.gaz.types.find((t) => t.id === valeurs.typeId) || type).nom;
    // Libellé, note… d'un achat existant gardés ; libellé automatique seulement s'il l'était déjà
    const libelleAuto = !x || !x.libelle || /^Achat /.test(x.libelle);
    // Nombre et prix inchangés : le montant d'origine est gardé tel quel (pas d'écart d'arrondi)
    const inchange = x && x.gaz && valeurs.nombre === nombreInitial && valeurs.prix === prixInitial;
    const fiche = Depenses.normaliserDepense(Object.assign({}, x || {}, {
      id: depense ? depense.id : (modele ? modele.id : Depenses.nouvelId('d')),
      date: valeurs.date, categorie: 'gaz', libelle: libelleAuto ? 'Achat ' + nomType : x.libelle, fournisseur: valeurs.fournisseur.trim(),
      quantite: inchange ? x.quantite : valeurs.nombre, prixUnitaire: inchange ? x.prixUnitaire : valeurs.prix,
      montant: inchange ? x.montant : 0, chantier: '',
      mode: valeurs.mode, justificatif: valeurs.justificatif.trim(),
      gaz: { typeId: valeurs.typeId, nombre: valeurs.nombre }
    }));
    modifier((dd) => {
      if (valeurs.memoriser) {
        const t = dd.gaz.types.find((y) => y.id === valeurs.typeId);
        if (t) t.prix = valeurs.prix;
      }
      const i = dd.depenses.findIndex((y) => y.id === fiche.id);
      if (i >= 0) dd.depenses[i] = fiche;
      else dd.depenses.push(fiche);
    });
    rendre();
    notifier('Achat enregistré : ' + Calc.formaterPourcent(valeurs.nombre) + ' × ' + nomType + ' (' + montantAr(fiche.montant) + ').', 'succes');
  }

  async function formulaireSortieGaz(typeId) {
    const d = donnees();
    const type = d.gaz.types.find((t) => t.id === typeId) || d.gaz.types[0];
    if (!type) return formulaireTypeGaz();
    const stockAu = (id, date) => (Depenses.stockGaz(d, date).find((s) => s.type.id === id) || { stock: 0 }).stock;
    const stock = (id) => stockAu(id, aujourdhui());
    // Bonbonnes disponibles pour une sortie : au jour de la sortie ET aujourd'hui (une sortie passée
    // ne doit pas rendre négatif un stock déjà consommé ensuite)
    const disponible = (v) => {
      const date = v.date || aujourdhui();
      return Math.min(stockAu(v.typeId, date), stockAu(v.typeId, date > aujourdhui() ? date : aujourdhui()));
    };
    const nomType = (id) => (d.gaz.types.find((t) => t.id === id) || type).nom;
    // Coût annoncé = part de la valeur du stock, calculée comme à l'enregistrement (pas d'écart d'arrondi)
    const coutSortie = (v) => {
      const s = Depenses.stockGaz(d, v.date || aujourdhui()).find((x) => x.type.id === v.typeId);
      if (!s || s.stock <= 0 || v.nombre <= 0) return Math.round(Math.max(0, v.nombre) * Depenses.coutMoyen(d, v.typeId));
      return v.nombre >= s.stock ? s.valeurStock : Math.round(s.valeurStock * v.nombre / s.stock);
    };
    const valeurs = await formulaire({
      titre: 'Sortie de gaz vers un chantier',
      aide: 'Les bonbonnes envoyées sur un chantier sortent du stock ; leur coût (au prix moyen d’achat) est compté pour ce chantier.',
      valeurs: { date: aujourdhui(), typeId: type.id, nombre: 1, chantier: '', note: '' },
      champs: [
        { cle: 'date', libelle: 'Date', type: 'date', demi: true },
        { cle: 'typeId', libelle: 'Type de bonbonne', type: 'choix', demi: true, options: d.gaz.types.map((t) => ({ valeur: t.id, texte: t.nom })) },
        { cle: 'nombre', libelle: 'Nombre de bonbonnes', type: 'nombre', demi: true },
        { cle: 'chantier', libelle: 'Chantier', type: 'texte', demi: true, suggestions: suggestionsChantiers() },
        { cle: 'note', libelle: 'Note (facultatif)', type: 'texte' },
        { cle: 'apres', libelle: 'Stock après la sortie', type: 'calcule',
          calcul: (v) => Calc.formaterPourcent(Math.round((stock(v.typeId) - v.nombre) * 100) / 100) + ' bonbonne(s) — coût pour le chantier : '
            + montantAr(coutSortie(v)) }
      ],
      verifier: (v) => {
        if (v.nombre <= 0) return 'Indiquez le nombre de bonbonnes.';
        if (!v.chantier.trim()) return 'Indiquez le chantier.';
        const dispo = Math.max(0, disponible(v));
        if (v.nombre > dispo + 1e-9) {
          return 'Stock insuffisant : ' + Calc.formaterPourcent(dispo) + ' ' + nomType(v.typeId) + ' en stock. '
            + 'Enregistrez d’abord l’achat (« + Achat de gaz ») ou corrigez le stock (« Inventaire »).';
        }
        return '';
      }
    });
    if (!valeurs) return;
    modifier((dd) => dd.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', valeurs.typeId, valeurs.date, valeurs.nombre, valeurs.chantier.trim(), valeurs.note.trim())));
    rendre();
    const apres = stock(valeurs.typeId);
    notifier('Sortie enregistrée pour « ' + valeurs.chantier.trim() + ' ». Stock restant : ' + Calc.formaterPourcent(apres) + '.', apres < 0 ? 'erreur' : 'succes');
  }

  async function formulaireInventaire(s) {
    const valeurs = await formulaire({
      titre: 'Inventaire : ' + s.type.nom,
      aide: 'Indiquez le nombre de bonbonnes PLEINES comptées : l’écart avec le stock calculé est enregistré (casse, perte, oubli).',
      valeurs: { compte: Math.max(0, s.stock), motif: '' },
      champs: [
        { cle: 'compte', libelle: 'Bonbonnes pleines comptées', type: 'nombre', demi: true },
        { cle: 'ecart', libelle: 'Écart', type: 'calcule', demi: true, calcul: (v) => {
          const e = Math.round((v.compte - s.stock) * 100) / 100;
          return (e >= 0 ? '+' : '−') + Calc.formaterPourcent(Math.abs(e)) + ' (stock calculé : ' + Calc.formaterPourcent(s.stock) + ')';
        } },
        { cle: 'motif', libelle: 'Motif', type: 'texte', placeholder: 'Ex. bonbonne percée, comptage de fin de mois' }
      ]
    });
    if (!valeurs) return;
    const ecart = Math.round((valeurs.compte - s.stock) * 100) / 100;
    if (!ecart) {
      notifier('Le stock compté correspond au stock calculé.');
      return;
    }
    modifier((d) => d.gaz.mouvements.push(Depenses.nouveauMouvement('ajustement', s.type.id, aujourdhui(), ecart, '', valeurs.motif.trim() || 'Inventaire')));
    rendre();
    notifier('Stock corrigé : ' + Calc.formaterPourcent(valeurs.compte) + ' bonbonne(s).', 'succes');
  }

  async function formulaireTypeGaz(type) {
    const d = donnees();
    const nouveau = !type;
    const utilise = type && (d.depenses.some((x) => x.gaz && x.gaz.typeId === type.id) || d.gaz.mouvements.some((m) => m.typeId === type.id));
    const valeurs = await formulaire({
      titre: nouveau ? 'Nouveau type de bonbonne' : 'Bonbonne : ' + type.nom,
      valeurs: type ? Object.assign({}, type) : { nom: 'Bonbonne ', prix: 0, seuil: 2 },
      champs: [
        { cle: 'nom', libelle: 'Nom', type: 'texte', placeholder: 'Ex. Bonbonne 35 kg propane' },
        { cle: 'prix', libelle: 'Prix habituel par bonbonne', type: 'montant', demi: true },
        { cle: 'seuil', libelle: 'Alerte quand le stock descend à', type: 'nombre', demi: true }
      ],
      verifier: (v) => (!v.nom.trim() ? 'Indiquez le nom.' : ''),
      autreBouton: nouveau ? null : {
        texte: 'Supprimer', classe: 'danger',
        action: async () => {
          if (utilise) {
            notifier('Ce type a déjà des achats ou des sorties : il ne peut pas être supprimé.', 'erreur');
            return false;
          }
          if (!(await confirmer('Supprimer le type « ' + type.nom + ' » ?'))) return false;
          modifier((dd) => { dd.gaz.types = dd.gaz.types.filter((t) => t.id !== type.id); });
          return true;
        }
      }
    });
    if (!valeurs) return;
    if (!valeurs._autre) {
      modifier((dd) => {
        const fiche = { id: type ? type.id : Depenses.nouvelId('g'), nom: valeurs.nom.trim(), prix: valeurs.prix, seuil: Math.max(0, valeurs.seuil) };
        const i = dd.gaz.types.findIndex((t) => t.id === fiche.id);
        if (i >= 0) dd.gaz.types[i] = fiche;
        else dd.gaz.types.push(fiche);
      });
    }
    rendre();
  }

  async function supprimerMouvementGaz(m) {
    if (m.sorte === 'achat') {
      const x = donnees().depenses.find((y) => y.id === m.id);
      if (x) await supprimerDepense(x);
      return;
    }
    if (!(await confirmer('Supprimer ce mouvement de gaz (' + dateCourte(m.date) + ') ?', 'Le stock sera recalculé.'))) return;
    modifier((d) => { d.gaz.mouvements = d.gaz.mouvements.filter((y) => y.id !== m.id); });
    rendre();
  }

  // ------------------------------------------------------------------ Charges mensuelles

  /** Charges manquantes jusqu'au mois en cours : { manquants: [{ periode, charges }], nombre }. */
  function chargesManquantes() {
    const manquants = Depenses.moisACreer(donnees(), Paie.periodeDe(aujourdhui()));
    return { manquants, nombre: manquants.reduce((t, m) => t + m.charges.length, 0) };
  }

  function vueCharges() {
    const d = donnees();
    const periode = Paie.periodeDe(aujourdhui());
    const aCreer = new Set(Depenses.chargesAGenerer(d, periode).map((r) => r.id));
    const { manquants, nombre } = chargesManquantes();
    const total = d.recurrentes.filter((r) => r.actif).reduce((t, r) => t + r.montant, 0);
    const texteBouton = !nombre ? 'Charges du mois déjà créées'
      : manquants.length === 1 ? 'Créer les charges de ' + Paie.libellePeriode(manquants[0].periode).toLowerCase() + ' (' + nombre + ')'
        : 'Créer les charges manquantes (' + nombre + ' sur ' + manquants.length + ' mois)';
    return h('div', {},
      h('div', { class: 'bandeau' },
        h('span', { text: 'Charges qui reviennent chaque mois (loyer, électricité, internet, assurance…) : un clic les ajoute aux dépenses du mois, sans doublon. Total mensuel : ' + montantAr(total) + '.' }),
        h('button', { type: 'button', id: 'dep-creer-charges', class: 'principal', disabled: !nombre,
          title: manquants.map((m) => Paie.libellePeriode(m.periode) + ' : ' + m.charges.map((r) => r.libelle).join(', ')).join('\n'),
          text: texteBouton, on: { click: () => creerCharges() } })),
      h('div', { class: 'filtres-module' }, h('button', { type: 'button', id: 'dep-nouvelle-charge', text: '+ Charge mensuelle', on: { click: () => formulaireCharge() } })),
      d.recurrentes.length ? h('table', { class: 'table-gestion', id: 'table-charges' },
        h('thead', {}, h('tr', {}, ['Libellé', 'Catégorie', 'Montant', 'Jour du mois', 'Depuis', 'Ce mois-ci', ''].map((x, i) => h('th', { class: i === 2 ? 'nombre' : '', text: x })))),
        h('tbody', {}, d.recurrentes.map((r) => h('tr', { class: r.actif ? '' : 'inactif' },
          h('td', { text: r.libelle }),
          h('td', { text: Depenses.nomCategorie(r.categorie) }),
          h('td', { class: 'nombre', text: fmt(r.montant) }),
          h('td', { text: 'le ' + r.jour }),
          h('td', { text: r.depuis ? Paie.libellePeriode(r.depuis).toLowerCase() : '' }),
          h('td', { text: !r.actif ? 'Arrêtée' : r.depuis > periode ? 'pas encore' : aCreer.has(r.id) ? 'à créer' : '✔ créée' }),
          h('td', { class: 'actions' },
            h('button', { type: 'button', class: 'petit', text: 'Modifier', on: { click: () => formulaireCharge(r) } }),
            h('button', { type: 'button', class: 'petit danger', text: '×', on: { click: () => supprimerCharge(r) } })))))) :
        h('p', { class: 'vide-module', text: 'Aucune charge mensuelle. Ajoutez par exemple le loyer du dépôt ou l’abonnement internet.' }));
  }

  async function formulaireCharge(r) {
    const nouvelle = !r;
    const moisCourant = Paie.periodeDe(aujourdhui());
    const valeurs = await formulaire({
      titre: nouvelle ? 'Nouvelle charge mensuelle' : 'Charge : ' + r.libelle,
      aide: 'Le mois de départ sert à rattraper les mois passés : « Créer les charges manquantes » ajoute chaque mois oublié depuis ce mois-là (12 mois au plus).',
      valeurs: Object.assign(r ? Object.assign({}, r) : { libelle: '', categorie: 'loyer', montant: 0, jour: 5, actif: true },
        { debut: ((r && r.depuis) || moisCourant) + '-01' }),
      champs: [
        { cle: 'libelle', libelle: 'Libellé', type: 'texte', placeholder: 'Ex. Loyer du dépôt' },
        { cle: 'categorie', libelle: 'Catégorie', type: 'choix', demi: true, options: Depenses.CATEGORIES.map((c) => ({ valeur: c.id, texte: c.nom })) },
        { cle: 'montant', libelle: 'Montant par mois', type: 'montant', demi: true },
        { cle: 'jour', libelle: 'Jour du mois (1 à 28)', type: 'nombre', demi: true },
        { cle: 'debut', libelle: 'À compter du mois de', type: 'date', demi: true },
        { cle: 'actif', libelle: 'Toujours en cours', type: 'case' }
      ],
      verifier: (v) => (!v.libelle.trim() ? 'Indiquez le libellé.' : v.montant <= 0 ? 'Indiquez le montant.' : !v.debut ? 'Indiquez le mois de départ.' : '')
    });
    if (!valeurs) return;
    modifier((d) => {
      const fiche = { id: r ? r.id : Depenses.nouvelId('r'), libelle: valeurs.libelle.trim(), categorie: valeurs.categorie, montant: valeurs.montant,
        jour: Calc.borner(Math.round(valeurs.jour) || 1, 1, 28), actif: valeurs.actif, depuis: valeurs.debut.slice(0, 7) };
      const i = d.recurrentes.findIndex((x) => x.id === fiche.id);
      if (i >= 0) d.recurrentes[i] = fiche;
      else d.recurrentes.push(fiche);
    });
    rendre();
  }

  async function supprimerCharge(r) {
    if (!(await confirmer('Supprimer la charge mensuelle « ' + r.libelle + ' » ?', 'Les dépenses déjà créées sont gardées.'))) return;
    modifier((d) => { d.recurrentes = d.recurrentes.filter((x) => x.id !== r.id); });
    rendre();
  }

  /** Crée toutes les charges manquantes (mois en cours et mois oubliés depuis le mois de départ). */
  function creerCharges() {
    const { manquants } = chargesManquantes();
    let n = 0;
    modifier((d) => {
      manquants.forEach((m) => { n += Depenses.genererCharges(d, m.periode, m.charges.map((r) => r.id)); });
    });
    rendre();
    const mois = manquants.map((m) => Paie.libellePeriode(m.periode).toLowerCase());
    notifier(pluriel(n, 'charge créée', 'charges créées') + (mois.length ? ' (' + mois.join(', ') + ')' : '') + '.', 'succes');
  }

  // ------------------------------------------------------------------ Coût par chantier

  function vueChantiers() {
    const { debut, fin, libelle } = bornes();
    const liste = Depenses.chantiers(donnees(), debut, fin);
    return h('div', {},
      h('p', { class: 'aide-module', text: 'Coût de chaque chantier (' + libelle.toLowerCase() + ') : dépenses rattachées au chantier + bonbonnes de gaz envoyées sur le chantier (au prix moyen d’achat). Comparez-le au montant facturé pour connaître votre marge.' }),
      liste.length ? h('table', { class: 'table-gestion', id: 'table-chantiers' },
        h('thead', {}, h('tr', {}, ['Chantier', 'Dépenses directes', 'Bonbonnes de gaz', 'Coût du gaz', 'Coût total'].map((x, i) => h('th', { class: i ? 'nombre' : '', text: x })))),
        h('tbody', {}, liste.map((c) => h('tr', {},
          h('td', {}, h('strong', { text: c.chantier })),
          h('td', { class: 'nombre', text: fmt(c.depenses) + (c.nombreDepenses ? ' (' + c.nombreDepenses + ')' : '') }),
          h('td', { class: 'nombre', text: Calc.formaterPourcent(c.bonbonnes) }),
          h('td', { class: 'nombre', text: fmt(c.coutGaz) }),
          h('td', { class: 'nombre fort', text: fmt(c.total) }))))) :
        h('p', { class: 'vide-module', text: 'Aucune dépense ni sortie de gaz rattachée à un chantier sur cette période.' }));
  }

  // ------------------------------------------------------------------ Exports

  function exporterCsv(liste) {
    if (!liste.length) {
      notifier('Aucune dépense à exporter.', 'erreur');
      return;
    }
    // Excel en français : virgule décimale (« 2,5 » et non « 2.5 », lu comme une date ou du texte)
    const decimal = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
    const champ = (v) => {
      const t = String(v === null || v === undefined ? '' : v);
      return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const lignes = [['Date', 'Catégorie', 'Libellé', 'Chantier', 'Fournisseur', 'Quantité', 'Prix unitaire', 'Montant', 'Paiement', 'Justificatif', 'Note']]
      .concat(liste.map((x) => [dateCourte(x.date), Depenses.nomCategorie(x.categorie), x.libelle, x.chantier, x.fournisseur,
        decimal(x.gaz ? x.gaz.nombre : x.quantite), x.prixUnitaire || '', x.montant,
        (Depenses.MODES.find((m) => m.id === x.mode) || {}).nom || '', x.justificatif, x.note]));
    racine.devisPro.exporterCsv('Depenses-' + bornes().libelle.replace(/\s+/g, '-') + '.csv',
      lignes.map((l) => l.map(champ).join(';')).join('\r\n') + '\r\n').then((r) => {
      if (r && r.erreur) notifier(r.erreur, 'erreur');
      else if (r && r.chemin) notifier('Liste exportée : ' + r.chemin, 'succes', { libelle: 'Ouvrir', action: () => racine.devisPro.ouvrirFichier(r.chemin) });
    });
  }

  function rapportDepenses() {
    const { debut, fin, libelle } = bornes();
    const d = donnees();
    const t = Depenses.totaux(d, debut, fin);
    const liste = d.depenses.filter((x) => !debut || (x.date >= debut && x.date <= fin)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const entreprise = racine.App && racine.App.entreprise ? racine.App.entreprise() : { nom: Emetteur.nom, lignes: Emetteur.lignes };
    return h('section', { class: 'rapport' },
      UI.enteteRapport(entreprise, 'DÉPENSES ET CHARGES', libelle),
      UI.tableauRapport([{ titre: 'Catégorie' }, { titre: 'Nombre', nombre: true }, { titre: 'Montant (Ar)', nombre: true }],
        t.parCategorie.map((c) => [c.nom, c.nombre, fmt(c.total)]), ['TOTAL', t.nombre, fmt(t.total)]),
      h('h2', { class: 'rapport-section', text: 'Détail' }),
      UI.tableauRapport([{ titre: 'Date' }, { titre: 'Catégorie' }, { titre: 'Libellé' }, { titre: 'Chantier' }, { titre: 'Montant (Ar)', nombre: true }],
        liste.map((x) => [dateCourte(x.date), Depenses.nomCategorie(x.categorie), x.libelle, x.chantier, fmt(x.montant)])));
  }

  // ------------------------------------------------------------------ Inscription

  async function activer() {
    rendre();
    try {
      const documents = await Stockage.lister();
      chantiersDocuments = Array.from(new Set(documents.flatMap((doc) => [doc.client, doc.objet]).filter(Boolean)));
    } catch {
      chantiersDocuments = [];
    }
  }

  const UIDepenses = {
    activer, etat, rendre, formulaireDepense, formulaireAchatGaz, formulaireSortieGaz, formulaireInventaire, creerCharges, rapportDepenses
  };
  racine.Modules.inscrire('depenses', UIDepenses);
  racine.UIDepenses = UIDepenses;
})(window);
