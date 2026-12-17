/*
 * ui-bilan.js — module « Tableau de bord » : chiffres clés de la période (chiffre d'affaires, encaissé,
 * à encaisser, dépenses, salaires, résultat, trésorerie), alertes « à faire », graphique des 12 mois,
 * dépenses par catégorie, gaz consommé, coût par chantier, rapport PDF.
 * Calculs dans bilan.js (fonctions pures, testées).
 *
 * Objet global : `UIBilan`.
 */
(function (racine) {
  'use strict';

  const { $, h, montantAr, pluriel, aujourdhui, notifier } = racine.UI;
  const vue = $('#vue-bilan');
  const fmt = (n) => Calc.formaterMontant(n);
  const etat = { mode: 'mois', periode: Paie.periodeDe(aujourdhui()), annee: aujourdhui().slice(0, 4) };
  let documents = [];

  const SVG = 'http://www.w3.org/2000/svg';
  const s = (balise, attributs, ...enfants) => {
    const e = document.createElementNS(SVG, balise);
    Object.entries(attributs || {}).forEach(([cle, valeur]) => e.setAttribute(cle, valeur));
    enfants.flat().forEach((enfant) => { if (enfant) e.append(enfant instanceof Node ? enfant : String(enfant)); });
    return e;
  };

  function bornes() {
    if (etat.mode === 'annee') return { debut: etat.annee + '-01-01', fin: etat.annee + '-12-31', libelle: 'Année ' + etat.annee };
    return { debut: etat.periode + '-01', fin: Paie.finPeriode(etat.periode), libelle: Paie.libellePeriode(etat.periode) };
  }

  const parametres = (b) => ({
    documents, salaires: Gestion.salaires, depenses: Gestion.depenses, debut: b.debut, fin: b.fin, aujourdhui: aujourdhui()
  });

  // ------------------------------------------------------------------ Rendu

  function rendre() {
    const b = bornes();
    const p = parametres(b);
    const r = Bilan.calculer(p);
    const alertes = Bilan.alertes(p);
    const aller = (n) => {
      if (etat.mode === 'annee') etat.annee = String(Number(etat.annee) + n);
      else etat.periode = Paie.decalerPeriode(etat.periode, n);
      rendre();
    };

    vue.replaceChildren(
      h('div', { class: 'entete-module' },
        h('h1', { text: 'Tableau de bord' }),
        h('div', { class: 'selecteur-periode' },
          h('select', { 'aria-label': 'Période', id: 'bilan-mode', on: { change: (e) => { etat.mode = e.target.value; rendre(); } } },
            [['mois', 'Mois'], ['annee', 'Année']].map(([v, t]) => h('option', { value: v, text: t, selected: etat.mode === v }))),
          h('button', { type: 'button', title: 'Précédent', text: '◀', on: { click: () => aller(-1) } }),
          h('span', { class: 'periode', id: 'bilan-periode', text: b.libelle }),
          h('button', { type: 'button', title: 'Suivant', text: '▶', on: { click: () => aller(1) } })),
        h('div', { class: 'actions-module' },
          h('button', { type: 'button', id: 'bilan-actualiser', text: 'Actualiser', title: 'Relire les factures et devis enregistrés', on: { click: () => activer() } }),
          h('button', { type: 'button', id: 'bilan-pdf', class: 'principal', text: 'Rapport PDF',
            on: { click: () => UI.imprimerRapport(rapportBilan(r, b), 'Bilan-' + b.libelle.replace(/\s+/g, '-') + '.pdf', 'pdf') } }))),
      h('div', { class: 'contenu-module' },
        blocAlertes(alertes),
        cartes(r),
        h('div', { class: 'colonnes-bilan' },
          h('section', { class: 'panneau' }, h('h2', { text: 'Chiffre d’affaires et charges — ' + (etat.mode === 'annee' ? etat.annee : b.debut.slice(0, 4)) }),
            graphique(Bilan.serieAnnuelle(p, etat.mode === 'annee' ? etat.annee : b.debut.slice(0, 4)))),
          h('section', { class: 'panneau' }, h('h2', { text: 'Où part l’argent — ' + b.libelle.toLowerCase() }), repartition(r))),
        h('div', { class: 'colonnes-bilan' },
          h('section', { class: 'panneau' }, h('h2', { text: 'Gaz consommé' }), blocGaz(r)),
          h('section', { class: 'panneau' }, h('h2', { text: 'Chantiers les plus coûteux' }), blocChantiers(r))),
        h('p', { class: 'aide-module', text: 'Chiffre d’affaires = factures de la période (hors taxes, après remise). Encaissé = factures marquées « payées » dans la période. '
          + 'Charges = dépenses + salaires bruts + charges patronales. Trésorerie = encaissé − dépenses réglées − salaires payés − avances versées.' })));
  }

  function blocAlertes(alertes) {
    if (!alertes.length) return h('div', { class: 'alertes vide-alertes', id: 'bilan-alertes' }, h('span', { text: '✔ Rien à signaler : tout est à jour.' }));
    const noms = { documents: 'Voir l’historique', salaires: 'Ouvrir les salaires', depenses: 'Ouvrir les dépenses' };
    return h('div', { class: 'alertes', id: 'bilan-alertes' }, h('h2', { text: 'À faire' }),
      h('ul', {}, alertes.map((a) => h('li', { class: 'alerte ' + a.niveau },
        h('span', { class: 'icone-alerte', 'aria-hidden': 'true', text: a.niveau === 'important' ? '⚠' : 'ℹ' }),
        h('span', { class: 'texte-alerte', text: a.texte }),
        h('button', { type: 'button', class: 'petit', text: noms[a.module] || 'Ouvrir', on: { click: () => allerVers(a.module) } })))));
  }

  function allerVers(module) {
    if (module === 'documents') {
      Modules.afficher('documents');
      if (racine.App && racine.App.ouvrirHistorique) racine.App.ouvrirHistorique();
      return;
    }
    Modules.afficher(module);
  }

  function carte(titre, valeur, detail, classe, id) {
    return h('div', { class: 'carte' + (classe ? ' ' + classe : ''), id: id || null },
      h('div', { class: 'titre-carte', text: titre }),
      h('div', { class: 'valeur-carte', text: valeur }),
      detail ? h('div', { class: 'detail-carte', text: detail }) : null);
  }

  function cartes(r) {
    const signe = (n) => (n > 0 ? 'positif' : n < 0 ? 'negatif' : '');
    return h('div', { class: 'cartes cartes-bilan', id: 'bilan-cartes' },
      carte('Chiffre d’affaires (HT)', montantAr(r.ventes.ht), pluriel(r.ventes.nombre, 'facture', 'factures') + ' · TTC ' + montantAr(r.ventes.ttc), '', 'bilan-ca'),
      carte('Encaissé', montantAr(r.encaisse), pluriel(r.nombreEncaissees, 'facture payée', 'factures payées'), '', 'bilan-encaisse'),
      carte('Reste à encaisser', montantAr(r.aEncaisser), r.nombreAEncaisser ? pluriel(r.nombreAEncaisser, 'facture non payée', 'factures non payées') + ' (à ce jour)' : 'tout est encaissé',
        r.aEncaisser ? 'attention' : '', 'bilan-a-encaisser'),
      carte('Dépenses', montantAr(r.depenses.total), pluriel(r.depenses.nombre, 'dépense', 'dépenses') + (r.depenses.aPayer ? ' · dont ' + montantAr(r.depenses.aPayer) + ' à crédit' : ''), '', 'bilan-depenses'),
      carte('Salaires', montantAr(r.salaires.brut + r.salaires.chargesEmployeur),
        'brut ' + montantAr(r.salaires.brut) + (r.salaires.chargesEmployeur ? ' + charges ' + montantAr(r.salaires.chargesEmployeur) : '') + (r.salaires.provisoire ? ' · provisoire' : ''), '', 'bilan-salaires'),
      carte('Résultat estimé', montantAr(r.resultat), r.marge === null ? 'aucune facture sur la période' : 'marge ' + Calc.formaterPourcent(r.marge) + ' %', signe(r.resultat), 'bilan-resultat'),
      carte('Trésorerie de la période', montantAr(r.tresorerie), 'entrées − sorties d’argent', signe(r.tresorerie), 'bilan-tresorerie'),
      carte('Devis', pluriel(r.devis.nombre, 'devis', 'devis'), r.devis.nombre ? montantAr(r.devis.ttc) + ' TTC · ' + r.devis.enAttente + ' sans facture' : 'aucun devis sur la période', '', 'bilan-devis'));
  }

  /** Histogramme groupé 12 mois : chiffre d'affaires (bleu) et charges (orange), une seule échelle. */
  function graphique(serie) {
    const L = 640, H = 230, G = 58, D = 8, HAUT = 14, BAS = 26;
    const max = Math.max(1, ...serie.map((m) => Math.max(m.ca, m.charges)));
    const pas = Math.pow(10, Math.floor(Math.log10(max)));
    const haut = Math.ceil(max / pas) * pas;
    const y = (v) => HAUT + (H - HAUT - BAS) * (1 - v / haut);
    const bande = (L - G - D) / 12;
    const larg = Math.min(16, (bande - 8) / 2);
    const barre = (x, v, classe, titre) => {
      const hauteur = Math.max(0, y(0) - y(v));
      if (hauteur < 0.5) return null;
      const r = Math.min(4, hauteur, larg / 2);
      const top = y(v);
      // Coins arrondis en haut seulement (carrés sur la ligne de base)
      const d = 'M' + x + ',' + y(0) + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top
        + 'H' + (x + larg - r) + 'Q' + (x + larg) + ',' + top + ' ' + (x + larg) + ',' + (top + r) + 'V' + y(0) + 'Z';
      return s('path', { d, class: classe }, s('title', {}, titre));
    };
    const graduations = [0, 0.25, 0.5, 0.75, 1].map((f) => haut * f);
    const court = (v) => (v >= 1e6 ? Calc.formaterPourcent(Math.round(v / 1e4) / 100) + ' M' : v >= 1e3 ? Math.round(v / 1e3) + ' k' : String(v));
    const svg = s('svg', { viewBox: '0 0 ' + L + ' ' + H, class: 'graphique', role: 'img', 'aria-label': 'Chiffre d’affaires et charges par mois', id: 'bilan-graphique' },
      graduations.map((v) => s('g', {},
        s('line', { x1: G, x2: L - D, y1: y(v), y2: y(v), class: v ? 'grille' : 'base' }),
        s('text', { x: G - 6, y: y(v) + 4, class: 'axe', 'text-anchor': 'end' }, court(v)))),
      serie.map((m, i) => {
        const x0 = G + i * bande + (bande - 2 * larg - 2) / 2;
        const mois = Calc.MOIS[i];
        return s('g', {},
          s('rect', { x: G + i * bande, y: HAUT, width: bande, height: H - HAUT - BAS, class: 'zone-survol' },
            s('title', {}, mois + ' : chiffre d’affaires ' + montantAr(m.ca) + ', charges ' + montantAr(m.charges) + ', résultat ' + montantAr(m.ca - m.charges))),
          barre(x0, m.ca, 'serie-1', mois + ' — chiffre d’affaires : ' + montantAr(m.ca)),
          barre(x0 + larg + 2, m.charges, 'serie-2', mois + ' — charges : ' + montantAr(m.charges)),
          s('text', { x: G + i * bande + bande / 2, y: H - 8, class: 'axe', 'text-anchor': 'middle' }, mois.slice(0, 3) + (mois.length > 4 ? '.' : '')));
      }));
    const total = (cle) => serie.reduce((t, m) => t + m[cle], 0);
    return h('div', { class: 'bloc-graphique' },
      h('div', { class: 'legende' },
        h('span', {}, h('i', { class: 'pastille serie-1' }), 'Chiffre d’affaires ' + montantAr(total('ca'))),
        h('span', {}, h('i', { class: 'pastille serie-2' }), 'Charges ' + montantAr(total('charges'))),
        h('span', { class: total('ca') - total('charges') >= 0 ? 'positif' : 'negatif', text: 'Résultat ' + montantAr(total('ca') - total('charges')) })),
      svg,
      h('details', { class: 'tableau-graphique' }, h('summary', { text: 'Voir les chiffres mois par mois' }),
        h('table', { class: 'table-gestion compacte' },
          h('thead', {}, h('tr', {}, ['Mois', 'Chiffre d’affaires', 'Charges', 'Résultat'].map((t, i) => h('th', { class: i ? 'nombre' : '', text: t })))),
          h('tbody', {}, serie.map((m, i) => h('tr', {},
            h('td', { text: Calc.MOIS[i] }), h('td', { class: 'nombre', text: fmt(m.ca) }), h('td', { class: 'nombre', text: fmt(m.charges) }),
            h('td', { class: 'nombre ' + (m.ca - m.charges < 0 ? 'negatif' : ''), text: fmt(m.ca - m.charges) })))))));
  }

  function repartition(r) {
    const postes = r.depenses.parCategorie.map((c) => ({ nom: c.nom, total: c.total }));
    if (r.salaires.brut + r.salaires.chargesEmployeur > 0) postes.push({ nom: 'Salaires et charges sociales', total: r.salaires.brut + r.salaires.chargesEmployeur });
    postes.sort((a, b) => b.total - a.total);
    if (!postes.length) return h('p', { class: 'vide-module', text: 'Aucune dépense ni salaire sur cette période.' });
    const total = postes.reduce((t, p) => t + p.total, 0);
    const max = postes[0].total || 1;
    return h('div', { class: 'barres', id: 'bilan-repartition' }, postes.map((p) => h('div', { class: 'barre' },
      h('span', { class: 'nom-barre', text: p.nom }),
      h('span', { class: 'piste' }, h('span', { class: 'rempli', style: { width: Math.max(2, Math.round(p.total * 100 / max)) + '%' } })),
      h('span', { class: 'valeur-barre', text: montantAr(p.total) + ' · ' + Math.round(p.total * 100 / total) + ' %' }))));
  }

  function blocGaz(r) {
    const stocks = Depenses.stockGaz(Gestion.depenses, aujourdhui());
    const lignes = r.gazConsomme.map((g) => ({ g, s: stocks.find((x) => x.type.id === g.type.id) }))
      .filter(({ g, s: st }) => g.nombre > 0 || (st && (st.achetees > 0 || st.consommees > 0)));
    if (!lignes.length) {
      return h('div', {}, h('p', { class: 'vide-module', text: 'Aucun mouvement de bonbonnes. Enregistrez vos achats et sorties de gaz dans « Dépenses et gaz ».' }),
        h('button', { type: 'button', class: 'petit', text: 'Ouvrir les bonbonnes de gaz', on: { click: () => { UIDepenses.etat.onglet = 'gaz'; Modules.afficher('depenses'); } } }));
    }
    return h('table', { class: 'table-gestion compacte', id: 'bilan-gaz' },
      h('thead', {}, h('tr', {}, ['Bonbonne', 'Consommées', 'Coût', 'Stock actuel'].map((t, i) => h('th', { class: i ? 'nombre' : '', text: t })))),
      h('tbody', {}, lignes.map(({ g, s: st }) => h('tr', { class: st && st.alerte ? 'alerte' : '' },
        h('td', { text: g.type.nom }),
        h('td', { class: 'nombre', text: Calc.formaterPourcent(g.nombre) }),
        h('td', { class: 'nombre', text: fmt(g.cout) }),
        h('td', { class: 'nombre', text: st ? Calc.formaterPourcent(st.stock) + (st.alerte ? ' ⚠' : '') + (st.autonomieJours !== null ? ' (≈ ' + st.autonomieJours + ' j)' : '') : '' })))));
  }

  function blocChantiers(r) {
    if (!r.chantiers.length) return h('p', { class: 'vide-module', text: 'Rattachez vos dépenses et sorties de gaz à un chantier pour voir ce que coûte chaque chantier.' });
    return h('table', { class: 'table-gestion compacte', id: 'bilan-chantiers' },
      h('thead', {}, h('tr', {}, ['Chantier', 'Dépenses', 'Gaz', 'Total'].map((t, i) => h('th', { class: i ? 'nombre' : '', text: t })))),
      h('tbody', {}, r.chantiers.slice(0, 8).map((c) => h('tr', {},
        h('td', { text: c.chantier }), h('td', { class: 'nombre', text: fmt(c.depenses) }), h('td', { class: 'nombre', text: fmt(c.coutGaz) }),
        h('td', { class: 'nombre fort', text: fmt(c.total) })))));
  }

  // ------------------------------------------------------------------ Rapport imprimé

  function rapportBilan(r, b) {
    const entreprise = racine.App && racine.App.entreprise ? racine.App.entreprise() : { nom: Emetteur.nom, lignes: Emetteur.lignes };
    const ligne = (libelle, valeur) => [libelle, valeur];
    return h('section', { class: 'rapport' },
      UI.enteteRapport(entreprise, 'BILAN DE GESTION', b.libelle),
      UI.tableauRapport([{ titre: 'Indicateur' }, { titre: 'Montant (Ar)', nombre: true }], [
        ligne('Chiffre d’affaires HT (' + pluriel(r.ventes.nombre, 'facture', 'factures') + ')', fmt(r.ventes.ht)),
        ligne('Chiffre d’affaires TTC', fmt(r.ventes.ttc)),
        ligne('Encaissé', fmt(r.encaisse)),
        ligne('Reste à encaisser (à ce jour)', fmt(r.aEncaisser)),
        ligne('Dépenses', fmt(r.depenses.total)),
        ligne('Salaires bruts' + (r.salaires.provisoire ? ' (provisoire)' : ''), fmt(r.salaires.brut)),
        ligne('Charges patronales', fmt(r.salaires.chargesEmployeur)),
        ligne('Total des charges', fmt(r.charges))
      ], ['RÉSULTAT ESTIMÉ' + (r.marge === null ? '' : ' (marge ' + Calc.formaterPourcent(r.marge) + ' %)'), fmt(r.resultat)]),
      r.depenses.parCategorie.length ? h('h2', { class: 'rapport-section', text: 'Dépenses par catégorie' }) : null,
      r.depenses.parCategorie.length ? UI.tableauRapport([{ titre: 'Catégorie' }, { titre: 'Nombre', nombre: true }, { titre: 'Montant (Ar)', nombre: true }],
        r.depenses.parCategorie.map((c) => [c.nom, c.nombre, fmt(c.total)]), ['TOTAL', r.depenses.nombre, fmt(r.depenses.total)]) : null,
      r.gazConsomme.some((g) => g.nombre > 0) ? h('h2', { class: 'rapport-section', text: 'Gaz consommé' }) : null,
      r.gazConsomme.some((g) => g.nombre > 0) ? UI.tableauRapport([{ titre: 'Bonbonne' }, { titre: 'Nombre', nombre: true }, { titre: 'Coût (Ar)', nombre: true }],
        r.gazConsomme.filter((g) => g.nombre > 0).map((g) => [g.type.nom, Calc.formaterPourcent(g.nombre), fmt(g.cout)])) : null,
      r.chantiers.length ? h('h2', { class: 'rapport-section', text: 'Coût par chantier' }) : null,
      r.chantiers.length ? UI.tableauRapport([{ titre: 'Chantier' }, { titre: 'Dépenses (Ar)', nombre: true }, { titre: 'Gaz (Ar)', nombre: true }, { titre: 'Total (Ar)', nombre: true }],
        r.chantiers.map((c) => [c.chantier, fmt(c.depenses), fmt(c.coutGaz), fmt(c.total)])) : null);
  }

  // ------------------------------------------------------------------ Inscription

  let chargement = Promise.resolve();

  function activer() {
    rendre(); // affichage immédiat, puis mise à jour avec l'historique relu
    chargement = Stockage.lister().then((liste) => { documents = liste; }, (erreur) => {
      documents = [];
      notifier('Lecture de l’historique impossible : ' + erreur.message, 'erreur');
    }).then(() => { if (Modules.actif() === 'bilan') rendre(); });
    return chargement;
  }

  /** Rapport de la période affichée. */
  function rapport() {
    const b = bornes();
    return rapportBilan(Bilan.calculer(parametres(b)), b);
  }

  const UIBilan = { activer, rendre, etat, rapport, chargement: () => chargement };
  racine.Modules.inscrire('bilan', UIBilan);
  racine.UIBilan = UIBilan;
})(window);
