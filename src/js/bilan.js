/*
 * bilan.js — tableau de bord (fonctions pures, testées) : rassemble factures et devis,
 * salaires et dépenses sur une période, et produit les chiffres clés et les alertes.
 *
 * Définitions :
 *  - chiffre d'affaires (CA) = factures de la période, montant hors taxes après remise ; une « facture
 *    suivante » (tirée d'une autre facture, même chantier) n'est pas recomptée ;
 *  - encaissé = factures marquées « payées » dans la période (montant net à payer) ; une facture
 *    remplacée par une facture suivante ne compte que la différence avec celle-ci (ce qui a été
 *    réglé entre les deux), pour que les « reste à payer » successifs ne s'additionnent pas ;
 *  - à encaisser = factures non payées, sauf celles remplacées par une facture suivante ;
 *  - charges = dépenses (hors versements de cotisations / IRSA) + salaires bruts + charges patronales ;
 *  - résultat estimé = CA − charges ;
 *  - trésorerie = encaissé − dépenses réglées − salaires remis (à la date du paiement) − avances versées.
 * Les mois futurs ne comptent pas de salaire ; un mois non validé est « provisoire ».
 *
 * Fonctionne dans l'interface (objet global `Bilan`) et dans Node (tests).
 */
(function (racine, fabrique) {
  'use strict';
  const estNode = typeof module === 'object' && module.exports;
  const api = estNode
    ? fabrique(require('./calc.js'), require('./paie.js'), require('./depenses.js'))
    : fabrique(racine.Calc, racine.Paie, racine.Depenses);
  if (estNode) module.exports = api;
  else racine.Bilan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Calc, Paie, Depenses) {
  'use strict';

  const RETARD_JOURS = 30;

  const dansPeriode = (date, debut, fin) => !!date && date >= debut && date <= fin;
  const htApresRemise = (d) => (d.ht || 0) - (d.remise || 0);

  function joursEntre(debut, fin) {
    return Math.round((new Date(fin + 'T12:00:00') - new Date(debut + 'T12:00:00')) / 86400000);
  }

  /** Mois (AAAA-MM) couverts par une période, sans dépasser le mois en cours. */
  function moisCouverts(debut, fin, aujourdhui) {
    const limite = Paie.periodeDe(fin < aujourdhui ? fin : aujourdhui);
    const liste = [];
    for (let p = Paie.periodeDe(debut); p <= limite; p = Paie.decalerPeriode(p, 1)) liste.push(p);
    return liste;
  }

  /**
   * Salaires d'une période : somme des paies des mois couverts. Un mois passé ne compte que si sa paie
   * a été saisie ou validée dans l'application (sinon, on ne sait pas : rien n'est inventé) ;
   * le mois en cours compte toujours, de façon provisoire tant qu'il n'est pas validé.
   */
  function salairesPeriode(salaires, debut, fin, aujourdhui) {
    const resultat = { brut: 0, net: 0, chargesEmployeur: 0, cout: 0, netPaye: 0, mois: [], provisoire: false };
    const enCours = Paie.periodeDe(aujourdhui);
    moisCouverts(debut, fin, aujourdhui).forEach((periode) => {
      if (periode !== enCours && !salaires.paies[periode]) return;
      const paie = Paie.calculerPaie(salaires, periode);
      if (!paie.lignes.length) return;
      resultat.brut += paie.totaux.brut;
      resultat.net += paie.totaux.net;
      resultat.chargesEmployeur += paie.totaux.chargesEmployeur;
      resultat.cout += paie.totaux.coutEmployeur;
      resultat.netPaye += paie.lignes.filter((l) => l.paiement.paye).reduce((t, l) => t + l.bulletin.net, 0);
      if (!paie.validee) resultat.provisoire = true;
      resultat.mois.push({ periode, validee: paie.validee, brut: paie.totaux.brut, net: paie.totaux.net, cout: paie.totaux.coutEmployeur });
    });
    resultat.avancesVersees = Paie.avancesVersees(salaires, debut, fin);
    resultat.verses = salairesVerses(salaires, debut, fin);
    return resultat;
  }

  /** Salaires remis aux employés entre deux dates (date de la case « Payé »), quel que soit le mois de paie. */
  function salairesVerses(salaires, debut, fin) {
    let total = 0;
    Object.keys(salaires.paies).forEach((periode) => {
      const paiements = Object.values(salaires.paies[periode].paiements);
      if (!paiements.some((x) => x.paye && dansPeriode(x.payeLe, debut, fin))) return;
      Paie.calculerPaie(salaires, periode).lignes.forEach((l) => {
        if (l.paiement.paye && dansPeriode(l.paiement.payeLe, debut, fin)) total += Paie.montantPaye(l);
      });
    });
    return total;
  }

  /** Factures dont une « facture suivante » a été tirée (elles sont remplacées par celle-ci). */
  function facturesRemplacees(documents) {
    return new Set(documents.filter((d) => d.type === 'facture' && d.origine && d.origine.type === 'facture').map((d) => d.origine.id));
  }

  const factureSuivante = (d) => !!(d.origine && d.origine.type === 'facture');

  /**
   * Part propre de chaque facture (Map id → montant) : son net à payer, ou, pour une facture
   * remplacée par une facture suivante, la différence avec le net à payer de celle-ci.
   * Ex. reste 960 000 puis facture suivante 600 000 → 360 000 + 600 000 = 960 000 (pas 1 560 000).
   */
  function partsFactures(documents) {
    const suivantes = new Map(); // facture d'origine → plus grand net à payer de ses factures suivantes
    documents.forEach((d) => {
      if (d.type !== 'facture' || !factureSuivante(d)) return;
      suivantes.set(d.origine.id, Math.max(suivantes.has(d.origine.id) ? suivantes.get(d.origine.id) : 0, d.arrete || 0));
    });
    const parts = new Map();
    documents.forEach((d) => {
      if (d.type !== 'facture') return;
      parts.set(d.id, suivantes.has(d.id) ? Math.max(0, (d.arrete || 0) - suivantes.get(d.id)) : (d.arrete || 0));
    });
    return parts;
  }

  /** Devis dont une facture a été tirée. */
  function devisFactures(documents) {
    return new Set(documents.filter((d) => d.type === 'facture' && d.origine && d.origine.type === 'devis').map((d) => d.origine.id));
  }

  /**
   * Bilan d'une période.
   * @param {object} p { documents (résumés de l'historique), salaires, depenses, debut, fin, aujourdhui }
   */
  function calculer(p) {
    const documents = p.documents || [];
    const aujourdhui = p.aujourdhui || Calc.dateIso(new Date());
    const factures = documents.filter((d) => d.type === 'facture' && !factureSuivante(d) && dansPeriode(d.date, p.debut, p.fin));
    const factures2 = new Set(factures.map((d) => d.id));
    const remplacees = facturesRemplacees(documents);
    const ventes = {
      nombre: factures.length,
      ht: factures.reduce((t, d) => t + htApresRemise(d), 0),
      ttc: factures.reduce((t, d) => t + (d.total || 0), 0),
      net: factures.reduce((t, d) => t + (d.arrete || 0), 0)
    };
    const encaissees = documents.filter((d) => d.type === 'facture' && d.payee && dansPeriode(d.payeeLe, p.debut, p.fin));
    const parts = partsFactures(documents);
    const encaisse = encaissees.reduce((t, d) => t + parts.get(d.id), 0);
    const nonPayees = documents.filter((d) => d.type === 'facture' && !d.payee && !remplacees.has(d.id) && (d.arrete || 0) > 0 && d.date <= p.fin);
    const facturesDevis = devisFactures(documents);
    const devis = documents.filter((d) => d.type === 'devis' && dansPeriode(d.date, p.debut, p.fin));

    const depenses = Depenses.totaux(p.depenses, p.debut, p.fin);
    const salaires = salairesPeriode(p.salaires, p.debut, p.fin, aujourdhui);
    const cotisationsVersees = (depenses.parCategorie.find((c) => c.categorie === 'cotisations') || { total: 0 }).total;
    const charges = depenses.total - cotisationsVersees + salaires.brut + salaires.chargesEmployeur;

    return {
      debut: p.debut,
      fin: p.fin,
      ventes,
      encaisse,
      nombreEncaissees: encaissees.length,
      aEncaisser: nonPayees.reduce((t, d) => t + d.arrete, 0),
      nombreAEncaisser: nonPayees.length,
      devis: {
        nombre: devis.length,
        ttc: devis.reduce((t, d) => t + (d.total || 0), 0),
        enAttente: devis.filter((d) => !facturesDevis.has(d.id)).length
      },
      depenses,
      cotisationsVersees,
      salaires,
      charges,
      resultat: ventes.ht - charges,
      marge: ventes.ht > 0 ? Math.round((ventes.ht - charges) * 1000 / ventes.ht) / 10 : null,
      tresorerie: encaisse - (depenses.total - depenses.aPayer) - salaires.verses - salaires.avancesVersees,
      gazConsomme: Depenses.consommationGaz(p.depenses, p.debut, p.fin),
      chantiers: Depenses.chantiers(p.depenses, p.debut, p.fin),
      facturesPeriode: factures2.size
    };
  }

  /** Chiffre d'affaires et charges de chaque mois d'une année (mois futurs : charges sans salaires). */
  function serieAnnuelle(p, annee) {
    const aujourdhui = p.aujourdhui || Calc.dateIso(new Date());
    const depensesMois = Depenses.parMois(p.depenses, annee);
    return Array.from({ length: 12 }, (_, i) => {
      const periode = annee + '-' + String(i + 1).padStart(2, '0');
      const debut = periode + '-01';
      const fin = Paie.finPeriode(periode);
      const ca = (p.documents || []).filter((d) => d.type === 'facture' && !factureSuivante(d) && dansPeriode(d.date, debut, fin))
        .reduce((t, d) => t + htApresRemise(d), 0);
      const salaires = debut <= aujourdhui ? salairesPeriode(p.salaires, debut, fin, aujourdhui) : { brut: 0, chargesEmployeur: 0 };
      const cotisations = p.depenses.depenses.filter((d) => d.categorie === 'cotisations' && d.date.slice(0, 7) === periode)
        .reduce((t, d) => t + d.montant, 0);
      return { periode, ca, charges: depensesMois[i] - cotisations + salaires.brut + salaires.chargesEmployeur };
    });
  }

  /**
   * Alertes « à faire » à la date du jour : factures impayées depuis plus de 30 jours,
   * gaz bientôt épuisé, avances en cours, paie du mois précédent non validée,
   * devis sans réponse depuis plus de 30 jours, charges mensuelles à créer, dépenses à crédit.
   */
  function alertes(p) {
    const aujourdhui = p.aujourdhui || Calc.dateIso(new Date());
    const documents = p.documents || [];
    const liste = [];
    const ajouter = (niveau, module, texteAlerte) => liste.push({ niveau, module, texte: texteAlerte });
    const montant = (n) => Calc.formaterMontant(n) + '\u00A0Ar';

    const remplacees = facturesRemplacees(documents);
    const enRetard = documents.filter((d) => d.type === 'facture' && !d.payee && !remplacees.has(d.id) && (d.arrete || 0) > 0
      && joursEntre(d.date, aujourdhui) > RETARD_JOURS);
    if (enRetard.length) {
      ajouter('important', 'documents', enRetard.length + ' facture(s) impayée(s) depuis plus de ' + RETARD_JOURS + ' jours : '
        + montant(enRetard.reduce((t, d) => t + d.arrete, 0)) + ' (' + enRetard.slice(0, 4).map((d) => 'n° ' + d.numero).join(', ')
        + (enRetard.length > 4 ? '…' : '') + ').');
    }

    // Seulement les types de bonbonnes réellement utilisés (déjà achetés ou consommés)
    Depenses.stockGaz(p.depenses, aujourdhui).filter((s) => s.achetees > 0 || s.consommees > 0).forEach((s) => {
      if (s.negatif) {
        ajouter('important', 'depenses', s.type.nom + ' : stock négatif (' + Calc.formaterPourcent(s.stock)
          + ') : un achat n’a pas été saisi, ou faites un inventaire.');
      } else if (s.alerte) {
        ajouter('important', 'depenses', s.type.nom + ' : plus que ' + Calc.formaterPourcent(Math.max(0, s.stock)) + ' en stock (seuil '
          + Calc.formaterPourcent(s.type.seuil) + '). Pensez à racheter du gaz.');
      } else if (s.autonomieJours !== null && s.autonomieJours < 7) {
        ajouter('important', 'depenses', s.type.nom + ' : environ ' + s.autonomieJours + ' jour(s) d’autonomie au rythme actuel.');
      }
    });

    // Paie du mois précédent non validée : seulement si elle a été commencée, ou si les mois d'avant
    // ont été validés (on ne réclame pas la paie d'un mois où l'application n'était pas encore utilisée)
    const precedent = Paie.decalerPeriode(Paie.periodeDe(aujourdhui), -1);
    const paiePrecedente = Paie.calculerPaie(p.salaires, precedent);
    const habitude = Object.keys(p.salaires.paies).some((periode) => periode < precedent && p.salaires.paies[periode].statut === 'validee');
    if ((p.salaires.paies[precedent] || habitude) && paiePrecedente.lignes.length && !paiePrecedente.validee && paiePrecedente.totaux.net > 0) {
      ajouter('important', 'salaires', 'La paie de ' + Paie.libellePeriode(precedent).toLowerCase()
        + ' n’est pas validée (' + montant(paiePrecedente.totaux.net) + ' net à payer).');
    }
    const enCours = Object.values(Paie.avancesEnCours(p.salaires)).reduce((t, v) => t + v, 0);
    if (enCours > 0) ajouter('info', 'salaires', 'Avances sur salaire encore à déduire : ' + montant(enCours) + '.');

    const facturesDevis = devisFactures(documents);
    const devisAnciens = documents.filter((d) => d.type === 'devis' && !facturesDevis.has(d.id) && joursEntre(d.date, aujourdhui) > RETARD_JOURS);
    if (devisAnciens.length) {
      ajouter('info', 'documents', devisAnciens.length + ' devis sans facture depuis plus de ' + RETARD_JOURS + ' jours : relancez les clients.');
    }

    const manquantes = Depenses.moisACreer(p.depenses, Paie.periodeDe(aujourdhui));
    if (manquantes.length) {
      const nombre = manquantes.reduce((t, m) => t + m.charges.length, 0);
      ajouter('info', 'depenses', nombre + ' charge(s) mensuelle(s) à créer'
        + (manquantes.length > 1 ? ' sur ' + manquantes.length + ' mois' : ' pour ' + Paie.libellePeriode(manquantes[0].periode).toLowerCase())
        + ' (onglet « Charges mensuelles »).');
    }
    const aPayer = Depenses.totaux(p.depenses).aPayer;
    if (aPayer > 0) ajouter('info', 'depenses', 'Dépenses à crédit encore à payer aux fournisseurs : ' + montant(aPayer) + '.');

    // IRSA désactivé alors que des employés déclarés dépassent le seuil exonéré
    const premiere = p.salaires.parametres.irsa.tranches[0];
    const seuil = premiere && premiere.taux === 0 && premiere.jusqua !== null ? premiere.jusqua : 0;
    if (!p.salaires.parametres.irsa.actif) {
      const concernes = p.salaires.employes.filter((e) => e.actif && e.declare && e.type === 'mensuel' && e.salaireBase > seuil);
      if (concernes.length) {
        ajouter('info', 'salaires', 'IRSA non calculé alors que ' + concernes.length + ' employé(s) déclaré(s) gagnent plus de ' + montant(seuil)
          + ' : vérifiez le barème puis activez-le dans « Paramètres de paie ».');
      }
    }
    return liste;
  }

  return { RETARD_JOURS, moisCouverts, salairesPeriode, facturesRemplacees, partsFactures, calculer, serieAnnuelle, alertes };
});
