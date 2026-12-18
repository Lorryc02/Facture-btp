/*
 * paie.js — calculs de la paie (fonctions pures, testées) : employés, paie du mois,
 * avances sur salaire déduites automatiquement, validation du mois.
 *
 * Données (userData/gestion/salaires.json) :
 * {
 *   version, parametres: { joursOuvrables, cotisations: {…}, irsa: {…} },
 *   employes: [{ id, nom, poste, telephone, cin, type: 'mensuel'|'journalier', salaireBase, tauxJournalier,
 *                declare, personnesACharge, dateEmbauche, actif, note }],
 *   avances: [{ id, employeId, date, montant, motif, deductions: [{ periode, montant }] }],
 *   paies: { 'AAAA-MM': { statut: 'ouverte'|'validee', saisies: { idEmploye: { jours, absences, primes, autresRetenues, note } },
 *                         paiements: { idEmploye: { paye, payeLe } }, bulletins: { idEmploye: bulletin figé }, valideeLe } }
 * }
 *
 * Règles :
 *  - mensuel : brut = salaire de base − absences (base × jours d'absence ÷ jours ouvrables) + primes ;
 *  - journalier : brut = jours travaillés × taux journalier + primes ;
 *  - employé déclaré : cotisations salariales (CNaPS, santé) en % du brut, et IRSA si activé ;
 *  - avances : chaque avance datée au plus tard le dernier jour du mois est déduite, dans l'ordre des dates,
 *    sans que le net devienne négatif ; ce qui dépasse est reporté sur les mois suivants ;
 *  - un mois validé fige ses bulletins et inscrit les déductions sur les avances (rouvrir les retire).
 * Tous les montants sont des entiers en Ariary.
 *
 * Fonctionne dans l'interface (objet global `Paie`) et dans Node (tests).
 */
(function (racine, fabrique) {
  'use strict';
  const estNode = typeof module === 'object' && module.exports;
  const api = estNode ? fabrique(require('./calc.js')) : fabrique(racine.Calc);
  if (estNode) module.exports = api;
  else racine.Paie = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Calc) {
  'use strict';

  const VERSION = 1;

  /**
   * Paramètres par défaut. IRSA désactivé : les tranches proposées sont celles de la loi de finances
   * 2024 de Madagascar et doivent être vérifiées avant activation.
   */
  const PARAMETRES_DEFAUT = Object.freeze({
    joursOuvrables: 26,
    cotisations: Object.freeze({ cnapsSalarie: 1, santeSalarie: 1, cnapsEmployeur: 13, santeEmployeur: 5 }),
    irsa: Object.freeze({
      actif: false,
      tranches: Object.freeze([
        Object.freeze({ jusqua: 350000, taux: 0 }),
        Object.freeze({ jusqua: 400000, taux: 5 }),
        Object.freeze({ jusqua: 500000, taux: 10 }),
        Object.freeze({ jusqua: 600000, taux: 15 }),
        Object.freeze({ jusqua: null, taux: 20 })
      ]),
      minimum: 3000,
      reductionParPersonne: 2000
    })
  });

  const POSTES = Object.freeze([
    'Chef de chantier', 'Chef d’équipe', 'Étancheur', 'Aide-étancheur', 'Manœuvre',
    'Chauffeur', 'Magasinier', 'Gardien', 'Secrétaire', 'Comptable'
  ]);

  const MOIS = Calc.MOIS;

  // ---------------------------------------------------------------- Aides

  const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const texte = (v, defaut) => (typeof v === 'string' ? v : (typeof v === 'number' ? String(v) : (defaut || '')));
  const dateOk = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const idOk = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : '');
  let compteur = 0;

  /** Identifiant court et unique (préfixe + date + compteur + hasard). */
  function nouvelId(prefixe) {
    compteur = (compteur + 1) % 1000;
    return prefixe + Date.now().toString(36) + compteur.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  /** Arrondi d'un montant × pourcentage (pourcentage à 2 décimales au plus). */
  function pourcentDe(montant, pourcent) {
    return Calc.diviserArrondi(BigInt(Math.round(montant)) * BigInt(Calc.lireCentiemes(pourcent)), 10000);
  }

  // ---------------------------------------------------------------- Périodes

  /** « 2026-12-17 » → « 2026-12 » */
  const periodeDe = (dateIso) => String(dateIso || '').slice(0, 7);

  /** Dernier jour du mois : « 2026-02 » → « 2026-02-28 ». */
  function finPeriode(periode) {
    const [a, m] = periode.split('-').map(Number);
    const jour = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return periode + '-' + String(jour).padStart(2, '0');
  }

  /** « 2026-12 » → « Décembre 2026 » */
  function libellePeriode(periode) {
    const [a, m] = periode.split('-').map(Number);
    return (MOIS[m - 1] || '?') + ' ' + a;
  }

  /** Mois suivant (+1) ou précédent (−1). */
  function decalerPeriode(periode, n) {
    const [a, m] = periode.split('-').map(Number);
    const total = a * 12 + (m - 1) + n;
    return Math.floor(total / 12) + '-' + String((total % 12) + 1).padStart(2, '0');
  }

  // ---------------------------------------------------------------- Créations

  function nouvelEmploye() {
    return {
      id: nouvelId('e'), nom: '', poste: '', telephone: '', cin: '', type: 'mensuel', salaireBase: 0, tauxJournalier: 0,
      declare: false, personnesACharge: 0, dateEmbauche: '', dateDepart: '', actif: true, note: ''
    };
  }

  function nouvelleAvance(employeId, date, montant, motif) {
    return { id: nouvelId('a'), employeId, date, montant: Math.max(0, Math.round(montant) || 0), motif: motif || '', deductions: [], cloturee: false };
  }

  // ---------------------------------------------------------------- Normalisation

  function normaliserParametres(source) {
    const p = objet(source);
    const c = objet(p.cotisations);
    const i = objet(p.irsa);
    const taux = (v, defaut) => Calc.borner(v === undefined ? defaut : Calc.lireDecimal(v), 0, 100);
    // Tranches toujours croissantes (une saisie dans le désordre est remise en ordre), une seule « au-delà »
    const lues = Array.isArray(i.tranches) && i.tranches.length
      ? i.tranches.map(objet).map((t) => ({
        jusqua: t.jusqua === null || t.jusqua === undefined || t.jusqua === '' ? null : Calc.lireEntier(t.jusqua),
        taux: taux(t.taux, 0)
      }))
      : PARAMETRES_DEFAUT.irsa.tranches.map((t) => Object.assign({}, t));
    const bornees = lues.filter((t) => t.jusqua !== null).sort((a, b) => a.jusqua - b.jusqua)
      .filter((t, n, liste) => n === 0 || t.jusqua !== liste[n - 1].jusqua);
    const auDela = lues.find((t) => t.jusqua === null);
    const tranches = bornees.concat([auDela || { jusqua: null, taux: bornees.length ? bornees[bornees.length - 1].taux : 0 }]);
    return {
      joursOuvrables: Calc.borner(Calc.lireEntier(p.joursOuvrables === undefined ? 26 : p.joursOuvrables) || 26, 1, 31),
      cotisations: {
        cnapsSalarie: taux(c.cnapsSalarie, 1),
        santeSalarie: taux(c.santeSalarie, 1),
        cnapsEmployeur: taux(c.cnapsEmployeur, 13),
        santeEmployeur: taux(c.santeEmployeur, 5)
      },
      irsa: {
        actif: i.actif === true,
        tranches,
        minimum: Math.max(0, i.minimum === undefined ? 3000 : Calc.lireEntier(i.minimum)),
        reductionParPersonne: Math.max(0, i.reductionParPersonne === undefined ? 2000 : Calc.lireEntier(i.reductionParPersonne))
      }
    };
  }

  function normaliserEmploye(source) {
    const e = objet(source);
    return {
      id: idOk(e.id) || nouvelId('e'),
      nom: texte(e.nom).slice(0, 120),
      poste: texte(e.poste).slice(0, 80),
      telephone: texte(e.telephone).slice(0, 40),
      cin: texte(e.cin).slice(0, 40),
      type: e.type === 'journalier' ? 'journalier' : 'mensuel',
      salaireBase: Math.max(0, Calc.lireEntier(e.salaireBase)),
      tauxJournalier: Math.max(0, Calc.lireEntier(e.tauxJournalier)),
      declare: e.declare === true,
      personnesACharge: Calc.borner(Calc.lireEntier(e.personnesACharge), 0, 20),
      dateEmbauche: dateOk(e.dateEmbauche),
      dateDepart: dateOk(e.dateDepart),
      actif: e.actif !== false,
      note: texte(e.note).slice(0, 500)
    };
  }

  function normaliserAvance(source) {
    const a = objet(source);
    return {
      id: idOk(a.id) || nouvelId('a'),
      employeId: idOk(a.employeId),
      date: dateOk(a.date) || Calc.dateIso(new Date()),
      montant: Math.max(0, Calc.lireEntier(a.montant)),
      motif: texte(a.motif).slice(0, 200),
      deductions: (Array.isArray(a.deductions) ? a.deductions : []).map(objet)
        .filter((d) => /^\d{4}-\d{2}$/.test(d.periode))
        .map((d) => ({ periode: d.periode, montant: Math.max(0, Calc.lireEntier(d.montant)) })),
      // Clôturée : le reste ne sera plus déduit (remboursé autrement, ou abandonné au départ de l'employé)
      cloturee: a.cloturee === true
    };
  }

  function normaliserPaie(source) {
    const p = objet(source);
    const saisies = {};
    Object.entries(objet(p.saisies)).forEach(([id, s]) => {
      if (!idOk(id)) return;
      const o = objet(s);
      saisies[id] = {
        jours: Math.max(0, Calc.lireDecimal(o.jours)),
        absences: Math.max(0, Calc.lireDecimal(o.absences)),
        primes: Math.max(0, Calc.lireEntier(o.primes)),
        autresRetenues: Math.max(0, Calc.lireEntier(o.autresRetenues)),
        note: texte(o.note).slice(0, 200)
      };
    });
    const paiements = {};
    Object.entries(objet(p.paiements)).forEach(([id, v]) => {
      if (!idOk(id)) return;
      const o = objet(v);
      paiements[id] = {
        paye: o.paye === true,
        payeLe: dateOk(o.payeLe) || null,
        montant: o.montant === null || o.montant === undefined ? null : Math.max(0, Calc.lireEntier(o.montant)) // net remis
      };
    });
    const bulletins = {};
    Object.entries(objet(p.bulletins)).forEach(([id, b]) => { if (idOk(id) && b && typeof b === 'object') bulletins[id] = b; });
    return {
      statut: p.statut === 'validee' ? 'validee' : 'ouverte',
      saisies,
      paiements,
      bulletins,
      valideeLe: dateOk(p.valideeLe) || null,
      // Paramètres figés à la validation (taux imprimés sur les bulletins de ce mois)
      parametres: p.parametres && typeof p.parametres === 'object' ? normaliserParametres(p.parametres) : null
    };
  }

  /** Complète et corrige des données lues sur disque. */
  function normaliser(source) {
    const s = objet(source);
    const paies = {};
    Object.entries(objet(s.paies)).forEach(([periode, p]) => { if (/^\d{4}-\d{2}$/.test(periode)) paies[periode] = normaliserPaie(p); });
    return {
      version: VERSION,
      parametres: normaliserParametres(s.parametres),
      employes: (Array.isArray(s.employes) ? s.employes : []).map(normaliserEmploye),
      avances: (Array.isArray(s.avances) ? s.avances : []).map(normaliserAvance),
      paies
    };
  }

  // ---------------------------------------------------------------- Calculs

  /** Montant d'une avance pas encore déduit (sans compter les déductions de `periodeExclue`) ; 0 si clôturée. */
  function restantAvance(avance, periodeExclue) {
    if (avance.cloturee) return 0;
    const deja = avance.deductions.filter((d) => d.periode !== periodeExclue).reduce((t, d) => t + d.montant, 0);
    return Math.max(0, avance.montant - deja);
  }

  /** Jours du lundi au samedi entre deux dates incluses (« AAAA-MM-JJ »). */
  function joursOuvres(debut, fin) {
    if (!debut || !fin || fin < debut) return 0;
    let n = 0;
    for (let t = Date.parse(debut + 'T12:00:00Z'); t <= Date.parse(fin + 'T12:00:00Z'); t += 86400000) {
      if (new Date(t).getUTCDay() !== 0) n += 1;
    }
    return n;
  }

  const veille = (iso) => new Date(Date.parse(iso + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const lendemain = (iso) => new Date(Date.parse(iso + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

  /**
   * Jours ouvrés (lundi-samedi) du mois hors contrat : avant l'embauche et après le départ.
   * Ils sont retirés du salaire mensuel comme des absences (embauche ou départ en cours de mois).
   */
  function joursHorsContrat(employe, periode) {
    const debut = periode + '-01';
    const fin = finPeriode(periode);
    let n = 0;
    if (employe.dateEmbauche && employe.dateEmbauche > debut) {
      const avant = veille(employe.dateEmbauche);
      n += joursOuvres(debut, avant < fin ? avant : fin);
    }
    if (employe.dateDepart && employe.dateDepart < fin) {
      const apres = lendemain(employe.dateDepart);
      n += joursOuvres(apres > debut ? apres : debut, fin);
    }
    return n;
  }

  /**
   * IRSA (impôt sur les revenus salariaux) par tranches progressives, sur le brut moins les cotisations.
   * Si l'impôt est dû : moins la réduction pour personnes à charge, avec un minimum de perception.
   */
  function calculerIrsa(baseImposable, irsa, personnesACharge) {
    if (!irsa || !irsa.actif || baseImposable <= 0) return 0;
    // Seuil exonéré : les premières tranches à 0 % ; au-dessus, le minimum de perception s'applique toujours
    let exonere = 0;
    for (const tranche of irsa.tranches) {
      if (tranche.taux > 0 || tranche.jusqua === null) break;
      exonere = tranche.jusqua;
    }
    if (baseImposable <= exonere) return 0;
    let impot = 0;
    let bas = 0;
    for (const tranche of irsa.tranches) {
      const haut = tranche.jusqua === null ? Infinity : tranche.jusqua;
      if (baseImposable > bas) {
        const assiette = Math.min(baseImposable, haut) - bas;
        impot += pourcentDe(assiette, tranche.taux);
      }
      bas = haut;
      if (haut === Infinity) break;
    }
    impot -= irsa.reductionParPersonne * (personnesACharge || 0);
    return Math.max(impot, irsa.minimum);
  }

  /** Saisie vide d'un employé pour un mois. */
  function saisieVide() {
    return { jours: 0, absences: 0, primes: 0, autresRetenues: 0, note: '' };
  }

  /**
   * Bulletin de paie d'un employé pour un mois (paie ouverte : calculé à la volée).
   * @param {object} employe
   * @param {object} saisie { jours, absences, primes, autresRetenues }
   * @param {Array} avances toutes les avances (celles de l'employé sont retenues)
   * @param {object} parametres
   * @param {string} periode 'AAAA-MM'
   */
  function calculerBulletin(employe, saisie, avances, parametres, periode) {
    const s = Object.assign(saisieVide(), saisie || {});
    const p = parametres || normaliserParametres({});
    let base;
    let retenueAbsences = 0;
    let horsContrat = 0;
    if (employe.type === 'journalier') {
      base = Calc.montantLigne(s.jours, employe.tauxJournalier);
    } else {
      base = employe.salaireBase;
      horsContrat = Math.min(p.joursOuvrables, joursHorsContrat(employe, periode));
      const jours = Math.min(p.joursOuvrables, s.absences + horsContrat);
      retenueAbsences = Calc.borner(
        Calc.diviserArrondi(BigInt(employe.salaireBase) * BigInt(Calc.lireCentiemes(jours)), 100 * p.joursOuvrables), 0, base);
    }
    const primes = Math.max(0, Math.round(s.primes) || 0);
    const brut = base - retenueAbsences + primes;
    const cnaps = employe.declare ? pourcentDe(brut, p.cotisations.cnapsSalarie) : 0;
    const sante = employe.declare ? pourcentDe(brut, p.cotisations.santeSalarie) : 0;
    const cnapsEmployeur = employe.declare ? pourcentDe(brut, p.cotisations.cnapsEmployeur) : 0;
    const santeEmployeur = employe.declare ? pourcentDe(brut, p.cotisations.santeEmployeur) : 0;
    const irsa = employe.declare ? calculerIrsa(brut - cnaps - sante, p.irsa, employe.personnesACharge) : 0;
    // Autres retenues : jamais plus que ce qui reste (le net ne devient pas négatif), l'excédent est signalé
    const autresDemandees = Math.max(0, Math.round(s.autresRetenues) || 0);
    const autresRetenues = Math.min(autresDemandees, Math.max(0, brut - cnaps - sante - irsa));
    const netAvantAvances = brut - cnaps - sante - irsa - autresRetenues;

    // Avances : dans l'ordre des dates, sans rendre le net négatif ; le reste est reporté
    const fin = finPeriode(periode);
    const candidates = (avances || [])
      .filter((a) => a.employeId === employe.id && a.date <= fin && restantAvance(a, periode) > 0)
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.id < y.id ? -1 : 1)));
    let disponible = Math.max(0, netAvantAvances);
    const detailAvances = candidates.map((a) => {
      const restantAvant = restantAvance(a, periode);
      const deduit = Math.min(restantAvant, disponible);
      disponible -= deduit;
      return { id: a.id, date: a.date, motif: a.motif, montant: a.montant, restantAvant, deduit, restantApres: restantAvant - deduit };
    });
    const totalAvances = detailAvances.reduce((t, a) => t + a.deduit, 0);
    const reporte = detailAvances.reduce((t, a) => t + a.restantApres, 0);

    return {
      periode,
      employe: { id: employe.id, nom: employe.nom, poste: employe.poste, type: employe.type, declare: employe.declare,
        salaireBase: employe.salaireBase, tauxJournalier: employe.tauxJournalier, cin: employe.cin, dateEmbauche: employe.dateEmbauche },
      jours: s.jours,
      absences: employe.type === 'journalier' ? 0 : s.absences,
      horsContrat,
      base,
      retenueAbsences,
      primes,
      brut,
      cnaps,
      sante,
      irsa,
      autresRetenues,
      retenuesNonAppliquees: autresDemandees - autresRetenues,
      netAvantAvances,
      avances: detailAvances.filter((a) => a.deduit > 0 || a.restantApres > 0),
      totalAvances,
      avancesReportees: reporte,
      net: netAvantAvances - totalAvances,
      cnapsEmployeur,
      santeEmployeur,
      coutEmployeur: brut + cnapsEmployeur + santeEmployeur,
      note: s.note || ''
    };
  }

  /** Employés concernés par un mois : actifs et embauchés au plus tard ce mois-là (+ ceux déjà figés). */
  function employesDuMois(donnees, periode) {
    const paie = donnees.paies[periode];
    const debut = periode + '-01';
    const fin = finPeriode(periode);
    // Un employé parti reste dans la paie de son dernier mois (jusqu'à sa date de départ),
    // et dans tout mois où il a un bulletin figé ou une saisie
    return donnees.employes.filter((e) => (paie && (paie.bulletins[e.id] || paie.saisies[e.id]))
      || ((e.actif || (e.dateDepart && e.dateDepart >= debut))
        && (!e.dateEmbauche || e.dateEmbauche <= fin)
        && (!e.dateDepart || e.dateDepart >= debut)));
  }

  /**
   * Avances telles qu'elles se présentent pour un mois : les déductions PROVISOIRES des mois
   * antérieurs encore ouverts y sont ajoutées, dans l'ordre des mois, pour qu'une même avance
   * ne soit jamais retenue deux fois (ex. décembre et janvier ouverts en même temps).
   */
  function avancesPour(donnees, periode) {
    const ouverts = Object.keys(donnees.paies).filter((p) => p < periode && donnees.paies[p].statut !== 'validee'
      && (Object.keys(donnees.paies[p].saisies).length || Object.keys(donnees.paies[p].paiements).length)).sort();
    if (!ouverts.length || !donnees.avances.length) return donnees.avances;
    const avances = donnees.avances.map((a) => Object.assign({}, a, { deductions: a.deductions.slice() }));
    ouverts.forEach((p) => {
      const paie = donnees.paies[p];
      employesDuMois(donnees, p).forEach((employe) => {
        const b = calculerBulletin(employe, paie.saisies[employe.id], avances, donnees.parametres, p);
        b.avances.forEach((detail) => {
          const avance = detail.deduit > 0 && avances.find((a) => a.id === detail.id);
          if (avance) avance.deductions.push({ periode: p, montant: detail.deduit, provisoire: true });
        });
      });
    });
    return avances;
  }

  /** Mois antérieur commencé (paie saisie) mais pas validé : il doit être validé avant `periode`. */
  function moisOuvertAvant(donnees, periode) {
    return Object.keys(donnees.paies).filter((p) => p < periode && donnees.paies[p].statut !== 'validee'
      && (Object.keys(donnees.paies[p].saisies).length || Object.keys(donnees.paies[p].paiements).length)).sort()[0] || null;
  }

  /** Mois postérieur déjà validé : il faut le rouvrir avant de rouvrir `periode`. */
  function moisValideApres(donnees, periode) {
    return Object.keys(donnees.paies).filter((p) => p > periode && donnees.paies[p].statut === 'validee').sort().pop() || null;
  }

  /**
   * Paie complète d'un mois : une ligne par employé (bulletin figé si le mois est validé,
   * sinon calculé), état du paiement, et totaux.
   */
  function calculerPaie(donnees, periode) {
    const paie = donnees.paies[periode] || normaliserPaie({});
    const validee = paie.statut === 'validee';
    const avances = validee ? donnees.avances : avancesPour(donnees, periode);
    const lignes = employesDuMois(donnees, periode).map((employe) => {
      const bulletin = validee && paie.bulletins[employe.id]
        ? paie.bulletins[employe.id]
        : calculerBulletin(employe, paie.saisies[employe.id], avances, donnees.parametres, periode);
      const paiement = paie.paiements[employe.id] || { paye: false, payeLe: null };
      return { employe, saisie: Object.assign(saisieVide(), paie.saisies[employe.id] || {}), bulletin, paiement };
    }).filter((l) => !validee || paie.bulletins[l.employe.id]);
    const somme = (cle) => lignes.reduce((t, l) => t + (l.bulletin[cle] || 0), 0);
    return {
      periode,
      statut: paie.statut,
      validee,
      valideeLe: paie.valideeLe,
      lignes,
      totaux: {
        employes: lignes.length,
        brut: somme('brut'),
        cnaps: somme('cnaps'),
        sante: somme('sante'),
        irsa: somme('irsa'),
        autresRetenues: somme('autresRetenues'),
        avances: somme('totalAvances'),
        net: somme('net'),
        chargesEmployeur: somme('cnapsEmployeur') + somme('santeEmployeur'),
        coutEmployeur: somme('coutEmployeur'),
        payes: lignes.filter((l) => l.paiement.paye).length,
        netPaye: lignes.filter((l) => l.paiement.paye).reduce((t, l) => t + montantPaye(l), 0)
      }
    };
  }

  /** Montant réellement remis à l'employé (enregistré au moment où « Payé » est coché, sinon le net). */
  function montantPaye(ligne) {
    return ligne.paiement.montant === null || ligne.paiement.montant === undefined ? ligne.bulletin.net : ligne.paiement.montant;
  }

  /** Crée la paie d'un mois si besoin et la renvoie. */
  function paieDuMois(donnees, periode) {
    if (!donnees.paies[periode]) donnees.paies[periode] = normaliserPaie({});
    return donnees.paies[periode];
  }

  /**
   * Valide un mois : fige les bulletins et inscrit les avances déduites (modifie `donnees`).
   * @returns {object} la paie calculée au moment de la validation
   */
  function validerPaie(donnees, periode, dateValidation) {
    const paie = paieDuMois(donnees, periode);
    // On repart d'un mois ouvert, sans déduction déjà inscrite pour ce mois
    paie.statut = 'ouverte';
    paie.bulletins = {};
    donnees.avances.forEach((a) => { a.deductions = a.deductions.filter((d) => d.periode !== periode); });
    const resultat = calculerPaie(donnees, periode);
    resultat.lignes.forEach((l) => {
      paie.bulletins[l.employe.id] = l.bulletin;
      l.bulletin.avances.forEach((detail) => {
        if (detail.deduit <= 0) return;
        const avance = donnees.avances.find((a) => a.id === detail.id);
        if (avance) avance.deductions.push({ periode, montant: detail.deduit });
      });
    });
    paie.statut = 'validee';
    paie.valideeLe = dateValidation || Calc.dateIso(new Date());
    paie.parametres = JSON.parse(JSON.stringify(donnees.parametres));
    return calculerPaie(donnees, periode);
  }

  /** Rouvre un mois validé : les bulletins redeviennent calculés et les déductions d'avances sont retirées. */
  function rouvrirPaie(donnees, periode) {
    const paie = paieDuMois(donnees, periode);
    // Les employés figés dans ce mois y restent (même partis depuis) : on leur garde une saisie
    Object.keys(paie.bulletins).forEach((id) => { if (!paie.saisies[id]) paie.saisies[id] = saisieVide(); });
    paie.statut = 'ouverte';
    paie.bulletins = {};
    paie.valideeLe = null;
    paie.parametres = null;
    donnees.avances.forEach((a) => { a.deductions = a.deductions.filter((d) => d.periode !== periode); });
  }

  /** Avances d'un employé (ou de tous) avec ce qui reste à déduire, les plus récentes d'abord. */
  function listeAvances(donnees, employeId) {
    return donnees.avances
      .filter((a) => !employeId || a.employeId === employeId)
      .map((a) => {
        const deduit = a.deductions.reduce((t, d) => t + d.montant, 0);
        return Object.assign({}, a, { deduit, restant: a.cloturee ? 0 : Math.max(0, a.montant - deduit) });
      })
      .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  }

  /** Total des avances encore à déduire, par employé (employés encore présents ; avances non clôturées). */
  function avancesEnCours(donnees) {
    const parEmploye = {};
    const presents = new Set(donnees.employes.filter((e) => e.actif).map((e) => e.id));
    listeAvances(donnees).forEach((a) => {
      if (a.restant > 0 && presents.has(a.employeId)) parEmploye[a.employeId] = (parEmploye[a.employeId] || 0) + a.restant;
    });
    return parEmploye;
  }

  /** Avances versées entre deux dates (sortie d'argent le jour de l'avance). */
  function avancesVersees(donnees, debut, fin) {
    return donnees.avances.filter((a) => a.date >= debut && a.date <= fin).reduce((t, a) => t + a.montant, 0);
  }

  return {
    VERSION,
    PARAMETRES_DEFAUT,
    POSTES,
    nouvelId,
    periodeDe,
    finPeriode,
    libellePeriode,
    decalerPeriode,
    nouvelEmploye,
    nouvelleAvance,
    normaliser,
    normaliserEmploye,
    normaliserParametres,
    restantAvance,
    joursOuvres,
    joursHorsContrat,
    avancesPour,
    moisOuvertAvant,
    moisValideApres,
    montantPaye,
    calculerIrsa,
    calculerBulletin,
    employesDuMois,
    calculerPaie,
    paieDuMois,
    validerPaie,
    rouvrirPaie,
    listeAvances,
    avancesEnCours,
    avancesVersees
  };
});
