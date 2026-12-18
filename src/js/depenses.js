/*
 * depenses.js — dépenses, charges et bonbonnes de gaz (fonctions pures, testées).
 *
 * Données (userData/gestion/depenses.json) :
 * {
 *   version,
 *   depenses: [{ id, date, categorie, libelle, chantier, fournisseur, quantite, prixUnitaire, montant,
 *                mode, justificatif, note, gaz: { typeId, nombre } | null, recurrenteId }],
 *   gaz: { types: [{ id, nom, prix, seuil }],
 *          mouvements: [{ id, date, typeId, sorte: 'consommation'|'ajustement', nombre, chantier, note }] },
 *   recurrentes: [{ id, libelle, categorie, montant, jour, actif }],
 *   generees: { 'AAAA-MM': [idRecurrente…] }
 * }
 *
 * Bonbonnes de gaz :
 *  - un ACHAT est une dépense de catégorie « gaz » (nombre de bonbonnes pleines × prix) : il remplit le stock ;
 *  - une CONSOMMATION (sortie vers un chantier) vide le stock et donne le coût du gaz par chantier,
 *    au coût moyen d'achat de ce type de bonbonne ;
 *  - un AJUSTEMENT (inventaire, casse, perte) corrige le stock (+ ou −).
 * Le coût d'un chantier = dépenses directes rattachées au chantier (hors achats de gaz, qui vont au stock)
 * + gaz consommé sur ce chantier.
 *
 * Fonctionne dans l'interface (objet global `Depenses`) et dans Node (tests).
 */
(function (racine, fabrique) {
  'use strict';
  const estNode = typeof module === 'object' && module.exports;
  const api = estNode ? fabrique(require('./calc.js')) : fabrique(racine.Calc);
  if (estNode) module.exports = api;
  else racine.Depenses = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Calc) {
  'use strict';

  const VERSION = 1;

  /** Catégories (adaptées à une entreprise d'étanchéité). */
  const CATEGORIES = Object.freeze([
    { id: 'gaz', nom: 'Gaz (bonbonnes)' },
    { id: 'materiaux', nom: 'Matériaux (membranes, bitume, primaire…)' },
    { id: 'carburant', nom: 'Carburant' },
    { id: 'transport', nom: 'Transport et location' },
    { id: 'outillage', nom: 'Outillage et équipements' },
    { id: 'soustraitance', nom: 'Main-d’œuvre extérieure' },
    { id: 'loyer', nom: 'Loyer' },
    { id: 'energie', nom: 'Électricité et eau' },
    { id: 'telephone', nom: 'Téléphone et internet' },
    { id: 'vehicule', nom: 'Entretien véhicule' },
    { id: 'impots', nom: 'Impôts et taxes' },
    // Versement des cotisations CNaPS / santé et de l'IRSA : sortie d'argent, mais pas une charge de plus
    // (déjà comptées dans les salaires bruts et les charges patronales du bilan)
    { id: 'cotisations', nom: 'Cotisations sociales et IRSA versées' },
    { id: 'banque', nom: 'Frais bancaires' },
    { id: 'divers', nom: 'Divers' }
  ].map(Object.freeze));

  const MODES = Object.freeze([
    { id: 'especes', nom: 'Espèces' },
    { id: 'virement', nom: 'Virement' },
    { id: 'cheque', nom: 'Chèque' },
    { id: 'credit', nom: 'À crédit (à payer)' },
    { id: 'autre', nom: 'Autre' }
  ].map(Object.freeze));

  /** Types de bonbonnes proposés au départ (prix et seuils modifiables). */
  const TYPES_GAZ_DEFAUT = Object.freeze([
    Object.freeze({ id: 'g12', nom: 'Bonbonne 12,5 kg', prix: 0, seuil: 3 }),
    Object.freeze({ id: 'g35', nom: 'Bonbonne 35 kg', prix: 0, seuil: 2 })
  ]);

  const JOURS_MOYENNE = 30; // période pour la consommation moyenne et l'autonomie
  const JOURS_MINIMUM = 7; // durée minimale de mesure du rythme de consommation

  const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const texte = (v, longueur) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : '')).slice(0, longueur || 300);
  const dateOk = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const idOk = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : '');
  const nomCategorie = (id) => (CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1]).nom;
  let compteur = 0;

  function nouvelId(prefixe) {
    compteur = (compteur + 1) % 1000;
    return prefixe + Date.now().toString(36) + compteur.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /** Montant d'une dépense : quantité × prix unitaire s'ils sont donnés, sinon le montant saisi. */
  function montantDepense(d) {
    if (d.quantite !== null && d.quantite !== undefined && d.prixUnitaire !== null && d.prixUnitaire !== undefined
      && String(d.quantite) !== '' && String(d.prixUnitaire) !== '' && Calc.lireEntier(d.prixUnitaire) > 0
      && Calc.lireDecimal(d.quantite) !== 0) {
      return Calc.montantLigne(d.quantite, d.prixUnitaire);
    }
    return Math.max(0, Calc.lireEntier(d.montant));
  }

  // ---------------------------------------------------------------- Créations

  function nouvelleDepense(date) {
    return {
      id: nouvelId('d'), date: date || Calc.dateIso(new Date()), categorie: 'divers', libelle: '', chantier: '', fournisseur: '',
      quantite: null, prixUnitaire: null, montant: 0, mode: 'especes', justificatif: '', note: '', gaz: null, recurrenteId: ''
    };
  }

  function nouveauMouvement(sorte, typeId, date, nombre, chantier, note) {
    return { id: nouvelId('m'), date: date || Calc.dateIso(new Date()), typeId, sorte, nombre, chantier: chantier || '', note: note || '' };
  }

  // ---------------------------------------------------------------- Normalisation

  function normaliserDepense(source) {
    const d = objet(source);
    const categorie = CATEGORIES.some((c) => c.id === d.categorie) ? d.categorie : 'divers';
    const gaz = objet(d.gaz);
    const resultat = {
      id: idOk(d.id) || nouvelId('d'),
      date: dateOk(d.date) || Calc.dateIso(new Date()),
      categorie,
      libelle: texte(d.libelle, 200),
      chantier: texte(d.chantier, 160),
      fournisseur: texte(d.fournisseur, 120),
      quantite: d.quantite === null || d.quantite === undefined || d.quantite === '' ? null : Calc.lireDecimal(d.quantite),
      prixUnitaire: d.prixUnitaire === null || d.prixUnitaire === undefined || d.prixUnitaire === '' ? null : Math.max(0, Calc.lireEntier(d.prixUnitaire)),
      montant: 0,
      mode: MODES.some((m) => m.id === d.mode) ? d.mode : 'especes',
      justificatif: texte(d.justificatif, 80),
      note: texte(d.note, 500),
      gaz: categorie === 'gaz' && idOk(gaz.typeId) ? { typeId: gaz.typeId, nombre: Math.max(0, Calc.lireDecimal(gaz.nombre)) } : null,
      recurrenteId: idOk(d.recurrenteId)
    };
    resultat.montant = montantDepense(Object.assign({}, resultat, { montant: d.montant }));
    return resultat;
  }

  function normaliser(source) {
    const s = objet(source);
    const gaz = objet(s.gaz);
    // Liste vide gardée vide (l'utilisateur a pu supprimer tous les types) ; défauts seulement au premier lancement
    const types = Array.isArray(gaz.types)
      ? gaz.types.map(objet).filter((t) => idOk(t.id)).map((t) => ({
        id: t.id, nom: texte(t.nom, 80) || 'Bonbonne', prix: Math.max(0, Calc.lireEntier(t.prix)), seuil: Math.max(0, Calc.lireDecimal(t.seuil))
      }))
      : TYPES_GAZ_DEFAUT.map((t) => Object.assign({}, t));
    const generees = {};
    Object.entries(objet(s.generees)).forEach(([periode, ids]) => {
      if (/^\d{4}-\d{2}$/.test(periode) && Array.isArray(ids)) generees[periode] = ids.filter(idOk);
    });
    return {
      version: VERSION,
      depenses: (Array.isArray(s.depenses) ? s.depenses : []).map(normaliserDepense),
      gaz: {
        types,
        mouvements: (Array.isArray(gaz.mouvements) ? gaz.mouvements : []).map(objet)
          .filter((m) => idOk(m.typeId))
          .map((m) => ({
            id: idOk(m.id) || nouvelId('m'),
            date: dateOk(m.date) || Calc.dateIso(new Date()),
            typeId: m.typeId,
            sorte: m.sorte === 'ajustement' ? 'ajustement' : 'consommation',
            nombre: m.sorte === 'ajustement' ? Calc.lireDecimal(m.nombre) : Math.max(0, Calc.lireDecimal(m.nombre)),
            chantier: texte(m.chantier, 160),
            note: texte(m.note, 200)
          }))
      },
      recurrentes: (Array.isArray(s.recurrentes) ? s.recurrentes : []).map(objet).map((r) => ({
        id: idOk(r.id) || nouvelId('r'),
        libelle: texte(r.libelle, 200),
        categorie: CATEGORIES.some((c) => c.id === r.categorie) ? r.categorie : 'divers',
        montant: Math.max(0, Calc.lireEntier(r.montant)),
        jour: Calc.borner(Calc.lireEntier(r.jour) || 1, 1, 28),
        actif: r.actif !== false,
        depuis: typeof r.depuis === 'string' && /^\d{4}-\d{2}$/.test(r.depuis) ? r.depuis : '' // premier mois concerné
      })),
      generees
    };
  }

  // ---------------------------------------------------------------- Dépenses

  const dansPeriode = (date, debut, fin) => (!debut || date >= debut) && (!fin || date <= fin);

  /** Total, nombre et répartition par catégorie des dépenses entre deux dates (incluses). */
  function totaux(donnees, debut, fin) {
    const liste = donnees.depenses.filter((d) => dansPeriode(d.date, debut, fin));
    const parCategorie = CATEGORIES.map((c) => {
      const items = liste.filter((d) => d.categorie === c.id);
      return { categorie: c.id, nom: c.nom, total: items.reduce((t, d) => t + d.montant, 0), nombre: items.length };
    }).filter((c) => c.nombre > 0).sort((a, b) => b.total - a.total);
    return {
      nombre: liste.length,
      total: liste.reduce((t, d) => t + d.montant, 0),
      aPayer: liste.filter((d) => d.mode === 'credit').reduce((t, d) => t + d.montant, 0),
      parCategorie
    };
  }

  /** Dépenses de chaque mois d'une année (12 montants). */
  function parMois(donnees, annee) {
    const mois = new Array(12).fill(0);
    donnees.depenses.forEach((d) => {
      if (d.date.slice(0, 4) === String(annee)) mois[Number(d.date.slice(5, 7)) - 1] += d.montant;
    });
    return mois;
  }

  // ---------------------------------------------------------------- Gaz

  const arrondi2 = (n) => Math.round(n * 100) / 100;

  /**
   * Valorisation d'un type de bonbonne au COÛT MOYEN PONDÉRÉ (CMP) perpétuel, mouvement après mouvement,
   * dans l'ordre des dates (le même jour : achats, puis inventaires, puis sorties).
   * Chaque sortie est valorisée au coût moyen du moment : un achat plus tardif ne la change pas.
   * La valeur du stock suit exactement ce qui a été payé (pas de dérive d'arrondi).
   * @returns {{ couts: Map<string, number>, etats: Array<{date, stock, valeur, cmp}> }}
   *   couts : coût de chaque sortie (id du mouvement) ; etats : situation après chaque mouvement.
   */
  function valorisationGaz(donnees, typeId) {
    const type = donnees.gaz.types.find((t) => t.id === typeId);
    const evenements = donnees.depenses.filter((d) => d.gaz && d.gaz.typeId === typeId && d.gaz.nombre > 0)
      .map((d) => ({ date: d.date, ordre: 0, nombre: d.gaz.nombre, montant: d.montant, id: d.id }))
      .concat(donnees.gaz.mouvements.filter((m) => m.typeId === typeId)
        .map((m) => ({ date: m.date, ordre: m.sorte === 'ajustement' ? 1 : 2, nombre: m.nombre, id: m.id, sorte: m.sorte })))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ordre - b.ordre));
    let stock = 0;
    let valeur = 0;
    let cmp = type ? type.prix : 0;
    const couts = new Map();
    const etats = [];
    // Sortie de n bonbonnes (sortie chantier ou perte) : valeur retirée au coût moyen
    const sortir = (n) => {
      let cout = 0;
      if (stock > 0) {
        const pris = Math.min(n, stock);
        const part = pris === stock ? valeur : Math.round(valeur * pris / stock);
        cout += part;
        valeur -= part;
        n = arrondi2(n - pris);
      }
      if (n > 0) cout += Math.round(n * cmp); // au-delà du stock (achat non saisi) : au dernier coût connu
      return cout;
    };
    evenements.forEach((e) => {
      if (e.ordre === 0) {
        const prix = e.montant / e.nombre;
        if (stock <= 0) {
          stock = arrondi2(stock + e.nombre);
          valeur = Math.round(Math.max(0, stock) * prix);
          cmp = prix;
        } else {
          stock = arrondi2(stock + e.nombre);
          valeur += e.montant;
          cmp = valeur / stock;
        }
      } else if (e.ordre === 2) {
        couts.set(e.id, sortir(e.nombre));
        stock = arrondi2(stock - e.nombre);
      } else if (e.nombre >= 0) {
        if (stock > 0) valeur += Math.round(e.nombre * cmp);
        else valeur = Math.round(Math.max(0, stock + e.nombre) * cmp);
        stock = arrondi2(stock + e.nombre);
      } else {
        sortir(-e.nombre);
        stock = arrondi2(stock + e.nombre);
      }
      if (stock <= 0) valeur = 0;
      etats.push({ date: e.date, stock, valeur, cmp });
    });
    return { couts, etats };
  }

  /** Coût moyen d'un type de bonbonne à une date (toutes dates si `date` est omise ; sinon prix du type). */
  function coutMoyen(donnees, typeId, date) {
    const etats = valorisationGaz(donnees, typeId).etats.filter((e) => !date || e.date <= date);
    if (etats.length) return Math.round(etats[etats.length - 1].cmp);
    const type = donnees.gaz.types.find((t) => t.id === typeId);
    return type ? type.prix : 0;
  }

  /**
   * État du stock de chaque type de bonbonne à une date (incluse) :
   * achetées, consommées, ajustements, stock, coût moyen, valeur du stock, consommation des 30 derniers
   * jours, autonomie estimée en jours (rythme mesuré sur les jours réellement écoulés, de 7 à 30)
   * et alerte « stock bas » (stock ≤ seuil).
   */
  function stockGaz(donnees, date) {
    const jour = date || Calc.dateIso(new Date());
    const temps = (iso) => Date.parse(iso + 'T12:00:00Z');
    const debutMoyenne = new Date(temps(jour) - (JOURS_MOYENNE - 1) * 86400000).toISOString().slice(0, 10);
    return donnees.gaz.types.map((type) => {
      const achats = donnees.depenses.filter((d) => d.gaz && d.gaz.typeId === type.id && d.date <= jour);
      const mouvements = donnees.gaz.mouvements.filter((m) => m.typeId === type.id && m.date <= jour);
      const achetees = arrondi2(achats.reduce((t, d) => t + d.gaz.nombre, 0));
      const consommees = arrondi2(mouvements.filter((m) => m.sorte === 'consommation').reduce((t, m) => t + m.nombre, 0));
      const ajustement = arrondi2(mouvements.filter((m) => m.sorte === 'ajustement').reduce((t, m) => t + m.nombre, 0));
      const stock = arrondi2(achetees - consommees + ajustement);
      const recentes = arrondi2(mouvements.filter((m) => m.sorte === 'consommation' && m.date >= debutMoyenne)
        .reduce((t, m) => t + m.nombre, 0));
      // Rythme : sur les jours écoulés depuis le premier mouvement de ce type (au moins 7 jours pour
      // lisser les débuts, au plus 30)
      const premier = achats.map((d) => d.date).concat(mouvements.map((m) => m.date)).sort()[0];
      const jours = premier ? Calc.borner(Math.round((temps(jour) - temps(premier)) / 86400000) + 1, JOURS_MINIMUM, JOURS_MOYENNE) : JOURS_MOYENNE;
      const parJour = recentes / jours;
      const etats = valorisationGaz(donnees, type.id).etats.filter((e) => e.date <= jour);
      const dernier = etats[etats.length - 1];
      return {
        type,
        achetees,
        consommees,
        ajustement,
        stock,
        negatif: stock < 0,
        coutMoyen: dernier ? Math.round(dernier.cmp) : type.prix,
        valeurStock: dernier && stock > 0 ? dernier.valeur : 0,
        consommation30j: recentes,
        autonomieJours: parJour > 0 ? Math.floor(Math.max(0, stock) / parJour) : null,
        alerte: stock <= type.seuil
      };
    });
  }

  /** Bonbonnes consommées entre deux dates, par type : nombre et coût (au coût moyen du jour de chaque sortie). */
  function consommationGaz(donnees, debut, fin) {
    return donnees.gaz.types.map((type) => {
      const { couts } = valorisationGaz(donnees, type.id);
      const sorties = donnees.gaz.mouvements.filter((m) => m.typeId === type.id && m.sorte === 'consommation' && dansPeriode(m.date, debut, fin));
      return {
        type,
        nombre: arrondi2(sorties.reduce((t, m) => t + m.nombre, 0)),
        cout: sorties.reduce((t, m) => t + (couts.get(m.id) || 0), 0)
      };
    });
  }

  // ---------------------------------------------------------------- Chantiers

  const cleChantier = (nom) => String(nom || '').trim().replace(/\s+/g, ' ').toLowerCase();

  /**
   * Coût par chantier entre deux dates : dépenses directes rattachées au chantier (hors achats de gaz,
   * qui vont au stock) + gaz consommé sur le chantier au coût moyen. Triés du plus coûteux au moins coûteux.
   */
  function chantiers(donnees, debut, fin) {
    const parCle = new Map();
    const fiche = (nom) => {
      const cle = cleChantier(nom);
      if (!parCle.has(cle)) parCle.set(cle, { chantier: String(nom).trim(), depenses: 0, nombreDepenses: 0, bonbonnes: 0, coutGaz: 0, total: 0 });
      return parCle.get(cle);
    };
    donnees.depenses.forEach((d) => {
      if (!cleChantier(d.chantier) || d.gaz || !dansPeriode(d.date, debut, fin)) return;
      const f = fiche(d.chantier);
      f.depenses += d.montant;
      f.nombreDepenses += 1;
    });
    const couts = new Map();
    donnees.gaz.types.forEach((t) => valorisationGaz(donnees, t.id).couts.forEach((c, id) => couts.set(id, c)));
    donnees.gaz.mouvements.forEach((m) => {
      if (m.sorte !== 'consommation' || !cleChantier(m.chantier) || !dansPeriode(m.date, debut, fin)) return;
      const f = fiche(m.chantier);
      f.bonbonnes = arrondi2(f.bonbonnes + m.nombre);
      f.coutGaz += couts.get(m.id) || 0;
    });
    return Array.from(parCle.values()).map((f) => Object.assign(f, { total: f.depenses + f.coutGaz }))
      .sort((a, b) => b.total - a.total);
  }

  /** Noms de chantiers déjà utilisés (suggestions de saisie). */
  function nomsChantiers(donnees) {
    const noms = new Map();
    donnees.depenses.forEach((d) => { if (cleChantier(d.chantier)) noms.set(cleChantier(d.chantier), d.chantier.trim()); });
    donnees.gaz.mouvements.forEach((m) => { if (cleChantier(m.chantier)) noms.set(cleChantier(m.chantier), m.chantier.trim()); });
    return Array.from(noms.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  }

  // ---------------------------------------------------------------- Charges récurrentes

  const moisSuivant = (periode) => {
    const [a, m] = periode.split('-').map(Number);
    return m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0');
  };

  /**
   * Charges mensuelles actives pas encore créées pour ce mois : on regarde les dépenses réellement
   * présentes (une dépense de charge supprimée peut donc être recréée), à partir du mois `depuis`.
   */
  function chargesAGenerer(donnees, periode) {
    return donnees.recurrentes.filter((r) => r.actif && (!r.depuis || r.depuis <= periode)
      && !donnees.depenses.some((d) => d.recurrenteId === r.id && d.date.slice(0, 7) === periode));
  }

  /**
   * Mois (jusqu'à `jusqua` inclus, 12 mois en arrière au plus) où des charges mensuelles manquent :
   * [{ periode, charges }]. Une charge sans mois de départ ne concerne que le mois `jusqua`.
   */
  function moisACreer(donnees, jusqua) {
    const debutMax = (() => {
      let p = jusqua;
      for (let i = 0; i < 11; i++) {
        const [a, m] = p.split('-').map(Number);
        p = m === 1 ? (a - 1) + '-12' : a + '-' + String(m - 1).padStart(2, '0');
      }
      return p;
    })();
    const departs = donnees.recurrentes.filter((r) => r.actif).map((r) => (r.depuis && r.depuis < jusqua ? r.depuis : jusqua));
    if (!departs.length) return [];
    let p = departs.sort()[0] < debutMax ? debutMax : departs.sort()[0];
    const liste = [];
    for (; p <= jusqua; p = moisSuivant(p)) {
      const charges = chargesAGenerer(donnees, p).filter((r) => r.depuis || p === jusqua);
      if (charges.length) liste.push({ periode: p, charges });
    }
    return liste;
  }

  /**
   * Crée les dépenses du mois pour les charges mensuelles (modifie `donnees`) ; renvoie le nombre créé.
   * `ids` (facultatif) limite la création à ces charges.
   */
  function genererCharges(donnees, periode, ids) {
    const aCreer = chargesAGenerer(donnees, periode).filter((r) => !ids || ids.includes(r.id));
    aCreer.forEach((r) => {
      const depense = normaliserDepense({
        date: periode + '-' + String(r.jour).padStart(2, '0'),
        categorie: r.categorie,
        libelle: r.libelle,
        montant: r.montant,
        mode: 'especes',
        recurrenteId: r.id
      });
      donnees.depenses.push(depense);
    });
    if (aCreer.length) donnees.generees[periode] = Array.from(new Set((donnees.generees[periode] || []).concat(aCreer.map((r) => r.id))));
    return aCreer.length;
  }

  return {
    VERSION,
    CATEGORIES,
    MODES,
    TYPES_GAZ_DEFAUT,
    nomCategorie,
    nouvelId,
    montantDepense,
    nouvelleDepense,
    nouveauMouvement,
    normaliser,
    normaliserDepense,
    totaux,
    parMois,
    coutMoyen,
    valorisationGaz,
    stockGaz,
    consommationGaz,
    chantiers,
    nomsChantiers,
    chargesAGenerer,
    moisACreer,
    genererCharges
  };
});
