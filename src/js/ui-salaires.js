/*
 * ui-salaires.js — module « Salaires » : employés, paie du mois calculée automatiquement,
 * avances sur salaire déduites toutes seules, validation du mois, bulletins de paie et état
 * des salaires en PDF. Les calculs sont dans paie.js ; les données s'enregistrent seules (gestion.js).
 *
 * Règle de saisie : un champ en cours de frappe n'est jamais recréé ; seules les cellules
 * calculées (brut, avances, net, totaux) sont mises à jour.
 *
 * Objet global : `UISalaires`.
 */
(function (racine) {
  'use strict';

  const { $, $$, h, montantAr, pluriel, dateCourte, aujourdhui, notifier, confirmer, formulaire } = racine.UI;
  const vue = $('#vue-salaires');
  const etat = { periode: Paie.periodeDe(aujourdhui()), onglet: 'paie', employe: '', enCoursSeulement: false };
  const fmt = (n) => Calc.formaterMontant(n);
  const donnees = () => Gestion.salaires;
  const modifier = (mutateur) => Gestion.modifier('salaires', mutateur);
  const nomEmploye = (id) => {
    const e = donnees().employes.find((x) => x.id === id);
    return e ? e.nom || '(sans nom)' : '(employé supprimé)';
  };

  // ------------------------------------------------------------------ Rendu général

  function rendre() {
    const d = donnees();
    const onglet = (cle, texte) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(etat.onglet === cle), dataset: { onglet: cle }, text: texte,
      on: { click: () => { etat.onglet = cle; rendre(); } }
    });
    const nbAvances = Object.keys(Paie.avancesEnCours(d)).length;
    vue.replaceChildren(
      h('div', { class: 'entete-module' },
        h('h1', { text: 'Salaires' }),
        selecteurMois(),
        h('div', { class: 'actions-module' },
          h('button', { type: 'button', id: 'sal-nouvel-employe', class: 'principal', text: '+ Employé', on: { click: () => formulaireEmploye() } }),
          h('button', { type: 'button', id: 'sal-nouvelle-avance', text: '+ Avance', on: { click: () => formulaireAvance() } }),
          h('button', { type: 'button', id: 'sal-parametres', text: 'Paramètres de paie', on: { click: formulaireParametres } }))),
      h('div', { class: 'onglets-module', role: 'tablist' },
        onglet('paie', 'Paie de ' + Paie.libellePeriode(etat.periode).toLowerCase()),
        onglet('employes', 'Employés (' + d.employes.filter((e) => e.actif).length + ')'),
        onglet('avances', 'Avances' + (nbAvances ? ' (' + nbAvances + ' en cours)' : ''))),
      h('div', { class: 'contenu-module' },
        etat.onglet === 'employes' ? vueEmployes() : etat.onglet === 'avances' ? vueAvances() : vuePaie()));
  }

  function selecteurMois() {
    const aller = (n) => { etat.periode = Paie.decalerPeriode(etat.periode, n); rendre(); };
    return h('div', { class: 'selecteur-periode' },
      h('button', { type: 'button', title: 'Mois précédent', text: '◀', on: { click: () => aller(-1) } }),
      h('span', { class: 'periode', id: 'sal-periode', text: Paie.libellePeriode(etat.periode) }),
      h('button', { type: 'button', title: 'Mois suivant', text: '▶', on: { click: () => aller(1) } }),
      etat.periode !== Paie.periodeDe(aujourdhui())
        ? h('button', { type: 'button', class: 'lien', text: 'Ce mois-ci', on: { click: () => { etat.periode = Paie.periodeDe(aujourdhui()); rendre(); } } })
        : null);
  }

  // ------------------------------------------------------------------ Paie du mois

  let lignesPaie = new Map(); // id employé → { cellules calculées }
  let totauxPaie = {};
  let cartesPaie = null;

  function vuePaie() {
    const d = donnees();
    if (!d.employes.length) {
      return h('div', { class: 'vide-module' },
        h('p', { text: 'Aucun employé pour le moment.' }),
        h('p', { text: 'Ajoutez vos employés (nom, poste, salaire mensuel ou journalier) : la paie se calcule ensuite toute seule, avances déduites.' }),
        h('button', { type: 'button', class: 'principal', text: '+ Ajouter un employé', on: { click: () => formulaireEmploye() } }));
    }
    const paie = Paie.calculerPaie(d, etat.periode);
    const validee = paie.validee;
    lignesPaie = new Map();
    totauxPaie = {};
    cartesPaie = h('div', { class: 'cartes', id: 'sal-cartes' });

    const bandeau = validee
      ? h('div', { class: 'bandeau valide' },
        h('span', { text: '✔ Paie validée le ' + dateCourte(paie.valideeLe) + ' : bulletins figés, avances déduites.' }),
        h('button', { type: 'button', id: 'sal-rouvrir', text: 'Rouvrir pour modifier', on: { click: rouvrir } }))
      : h('div', { class: 'bandeau' },
        h('span', { text: 'Saisissez les jours, absences et primes : brut, avances et net se calculent tout seuls.' }),
        h('button', { type: 'button', id: 'sal-valider', class: 'principal', text: 'Valider la paie du mois', on: { click: valider } }));

    const entetes = ['Employé', 'Salaire', 'Jours travaillés / absences', 'Primes, heures sup.', 'Autres retenues', 'Brut',
      'Cotisations, IRSA', 'Avances déduites', 'Net à payer', 'Payé', ''];
    const corps = h('tbody', {}, paie.lignes.map((l) => lignePaie(l, validee)));
    const pied = h('tr', { class: 'totaux' },
      h('td', { colSpan: 5, text: 'Total (' + pluriel(paie.lignes.length, 'employé', 'employés') + ')' }),
      totauxPaie.brut = h('td', { class: 'nombre' }),
      totauxPaie.retenues = h('td', { class: 'nombre' }),
      totauxPaie.avances = h('td', { class: 'nombre' }),
      totauxPaie.net = h('td', { class: 'nombre fort' }),
      totauxPaie.payes = h('td', {}),
      h('td', {}));
    const tableau = h('table', { class: 'table-gestion table-paie', id: 'table-paie' },
      h('thead', {}, h('tr', {}, entetes.map((t, i) => h('th', { class: i >= 5 && i <= 8 ? 'nombre' : '', text: t })))),
      corps,
      h('tfoot', {}, pied));
    corps.addEventListener('input', saisiePaie);
    corps.addEventListener('change', changementPaie);
    corps.addEventListener('focusout', reformaterSaisie);
    majCalculs(paie);

    return h('div', {},
      bandeau,
      cartesPaie,
      tableau,
      h('div', { class: 'actions-bas' },
        h('button', { type: 'button', id: 'sal-bulletins', text: 'Bulletins de paie (PDF)', on: { click: () => imprimerBulletins(null, 'pdf') } }),
        h('button', { type: 'button', text: 'État des salaires (PDF)', on: { click: () => imprimerEtat('pdf') } }),
        h('button', { type: 'button', text: 'Imprimer l’état des salaires', on: { click: () => imprimerEtat('imprimer') } })));
  }

  function champSaisie(cle, valeur, desactive, etiquette) {
    return h('input', {
      type: 'text', class: 'saisie', autocomplete: 'off', spellcheck: false, disabled: desactive,
      inputMode: cle === 'primes' || cle === 'autresRetenues' ? 'numeric' : 'decimal',
      value: valeur ? (cle === 'primes' || cle === 'autresRetenues' ? fmt(valeur) : Calc.formaterPourcent(valeur)) : '',
      placeholder: '0', dataset: { saisie: cle }, 'aria-label': etiquette
    });
  }

  function lignePaie(l, validee) {
    const e = l.employe;
    const b = l.bulletin;
    const journalier = (b.employe || e).type === 'journalier';
    const cellules = {
      brut: h('td', { class: 'nombre' }),
      retenues: h('td', { class: 'nombre' }),
      avances: h('td', { class: 'nombre' }),
      net: h('td', { class: 'nombre fort' })
    };
    const tr = h('tr', { dataset: { id: e.id } },
      h('td', {}, h('strong', { text: e.nom || '(sans nom)' }), h('small', { text: e.poste || '' })),
      h('td', { class: 'nombre' }, journalier
        ? fmt((b.employe || e).tauxJournalier) + ' / jour'
        : fmt((b.employe || e).salaireBase) + ' / mois'),
      h('td', {}, journalier
        ? h('span', { class: 'saisie-avec-unite' }, champSaisie('jours', l.saisie.jours, validee, 'Jours travaillés de ' + e.nom), ' j travaillés')
        : h('span', { class: 'saisie-avec-unite' }, champSaisie('absences', l.saisie.absences, validee, 'Jours d’absence de ' + e.nom), ' j d’absence'),
        b.horsContrat ? h('small', { text: '+ ' + Calc.formaterPourcent(b.horsContrat) + ' j hors contrat (' + (e.dateEmbauche && e.dateEmbauche.slice(0, 7) === etat.periode ? 'entré le ' + dateCourte(e.dateEmbauche) : 'parti le ' + dateCourte(e.dateDepart)) + ')' }) : null),
      h('td', {}, champSaisie('primes', l.saisie.primes, validee, 'Primes de ' + e.nom)),
      h('td', {}, champSaisie('autresRetenues', l.saisie.autresRetenues, validee, 'Autres retenues de ' + e.nom)),
      cellules.brut, cellules.retenues, cellules.avances, cellules.net,
      h('td', { class: 'centre' }, h('label', { class: 'case-paye', title: validee ? 'Cochez quand le salaire est remis' : 'Validez d’abord la paie du mois' },
        h('input', { type: 'checkbox', class: 'paye', checked: l.paiement.paye, disabled: !validee && !l.paiement.paye, 'aria-label': 'Payé : ' + e.nom }),
        h('small', { class: 'date-paye', text: l.paiement.paye && l.paiement.payeLe ? dateCourte(l.paiement.payeLe) : '' }))),
      h('td', {}, h('button', { type: 'button', class: 'petit', text: 'Bulletin', title: 'Bulletin de paie en PDF',
        on: { click: () => imprimerBulletins(e.id, 'pdf') } })));
    lignesPaie.set(e.id, cellules);
    return tr;
  }

  /** Met à jour les cellules calculées et les totaux (sans toucher aux champs saisis). */
  function majCalculs(paie) {
    paie.lignes.forEach((l) => {
      const c = lignesPaie.get(l.employe.id);
      if (!c) return;
      const b = l.bulletin;
      c.brut.textContent = fmt(b.brut);
      c.retenues.textContent = fmt(b.cnaps + b.sante + b.irsa);
      c.avances.textContent = b.totalAvances ? '−' + fmt(b.totalAvances) : '0';
      c.avances.title = b.avances.length
        ? b.avances.map((a) => 'Avance du ' + dateCourte(a.date) + ' : ' + fmt(a.deduit) + ' déduits'
          + (a.restantApres ? ', ' + fmt(a.restantApres) + ' reportés' : '')).join('\n')
        : 'Aucune avance à déduire';
      c.avances.classList.toggle('reporte', b.avancesReportees > 0);
      c.net.textContent = fmt(b.net);
    });
    const t = paie.totaux;
    if (totauxPaie.brut) {
      totauxPaie.brut.textContent = fmt(t.brut);
      totauxPaie.retenues.textContent = fmt(t.cnaps + t.sante + t.irsa);
      totauxPaie.avances.textContent = t.avances ? '−' + fmt(t.avances) : '0';
      totauxPaie.net.textContent = fmt(t.net);
      totauxPaie.payes.textContent = t.payes + '/' + t.employes;
    }
    if (cartesPaie) {
      cartesPaie.replaceChildren(
        carte('Net à payer', montantAr(t.net), pluriel(t.employes, 'employé', 'employés')),
        carte('Salaires bruts', montantAr(t.brut), t.chargesEmployeur ? 'charges patronales ' + montantAr(t.chargesEmployeur) : ''),
        carte('Avances déduites', montantAr(t.avances), ''),
        carte('Déjà payé', montantAr(t.netPaye), t.payes + ' sur ' + t.employes));
    }
  }

  function carte(titre, valeur, detail) {
    return h('div', { class: 'carte' }, h('div', { class: 'titre-carte', text: titre }), h('div', { class: 'valeur-carte', text: valeur }),
      detail ? h('div', { class: 'detail-carte', text: detail }) : null);
  }

  function saisiePaie(e) {
    const cle = e.target.dataset.saisie;
    if (!cle) return;
    const id = e.target.closest('tr').dataset.id;
    const v = e.target.value;
    modifier((d) => {
      const p = Paie.paieDuMois(d, etat.periode);
      const s = Object.assign({ jours: 0, absences: 0, primes: 0, autresRetenues: 0, note: '' }, p.saisies[id] || {});
      s[cle] = cle === 'primes' || cle === 'autresRetenues' ? Math.max(0, Calc.lireEntier(v)) : Math.max(0, Calc.lireDecimal(v));
      p.saisies[id] = s;
    });
    majCalculs(Paie.calculerPaie(donnees(), etat.periode));
  }

  function reformaterSaisie(e) {
    const cle = e.target.dataset.saisie;
    if (!cle) return;
    const id = e.target.closest('tr').dataset.id;
    const p = donnees().paies[etat.periode];
    const valeur = p && p.saisies[id] ? p.saisies[id][cle] : 0;
    e.target.value = valeur ? (cle === 'primes' || cle === 'autresRetenues' ? fmt(valeur) : Calc.formaterPourcent(valeur)) : '';
  }

  function changementPaie(e) {
    if (!e.target.classList.contains('paye')) return;
    const id = e.target.closest('tr').dataset.id;
    const paye = e.target.checked;
    // Le montant remis est gardé (la trésorerie du bilan le compte à la date du paiement)
    const ligne = Paie.calculerPaie(donnees(), etat.periode).lignes.find((l) => l.employe.id === id);
    const montant = paye && ligne ? ligne.bulletin.net : null;
    modifier((d) => { Paie.paieDuMois(d, etat.periode).paiements[id] = { paye, payeLe: paye ? aujourdhui() : null, montant }; });
    const date = e.target.parentNode.querySelector('.date-paye');
    date.textContent = paye ? dateCourte(aujourdhui()) : '';
    majCalculs(Paie.calculerPaie(donnees(), etat.periode));
  }

  async function valider() {
    const avant = Paie.moisOuvertAvant(donnees(), etat.periode);
    if (avant) {
      notifier('Validez d’abord la paie de ' + Paie.libellePeriode(avant).toLowerCase() + ' : les avances se déduisent mois après mois.', 'erreur',
        { libelle: 'Y aller', action: () => { etat.periode = avant; etat.onglet = 'paie'; rendre(); } });
      return;
    }
    const paie = Paie.calculerPaie(donnees(), etat.periode);
    const ok = await confirmer('Valider la paie de ' + Paie.libellePeriode(etat.periode).toLowerCase() + ' ?',
      'Net à payer : ' + montantAr(paie.totaux.net) + '. Les bulletins sont figés et les avances déduites ('
      + montantAr(paie.totaux.avances) + ') sont inscrites. Vous pourrez rouvrir le mois si besoin.', 'Valider');
    if (!ok) return;
    modifier((d) => Paie.validerPaie(d, etat.periode, aujourdhui()));
    rendre();
    notifier('Paie de ' + Paie.libellePeriode(etat.periode).toLowerCase() + ' validée.', 'succes',
      { libelle: 'Bulletins PDF', action: () => imprimerBulletins(null, 'pdf') });
  }

  async function rouvrir() {
    const apres = Paie.moisValideApres(donnees(), etat.periode);
    if (apres) {
      notifier('Rouvrez d’abord la paie de ' + Paie.libellePeriode(apres).toLowerCase() + ' (validée après ce mois).', 'erreur',
        { libelle: 'Y aller', action: () => { etat.periode = apres; etat.onglet = 'paie'; rendre(); } });
      return;
    }
    // Essai sur une copie : quels nets changeraient (salaire ou paramètres modifiés depuis la validation) ?
    const figee = Paie.calculerPaie(donnees(), etat.periode);
    const essai = JSON.parse(JSON.stringify(donnees()));
    Paie.rouvrirPaie(essai, etat.periode);
    const recalculee = Paie.calculerPaie(essai, etat.periode);
    const changements = figee.lignes.map((l) => {
      const r = recalculee.lignes.find((x) => x.employe.id === l.employe.id);
      return r && r.bulletin.net !== l.bulletin.net ? l.employe.nom + ' : ' + montantAr(l.bulletin.net) + ' → ' + montantAr(r.bulletin.net) : '';
    }).filter(Boolean);
    const ok = await confirmer('Rouvrir la paie de ' + Paie.libellePeriode(etat.periode).toLowerCase() + ' ?',
      'Les bulletins redeviennent modifiables et sont recalculés avec les salaires et paramètres ACTUELS ; les déductions d’avances de ce mois sont annulées (elles seront recalculées).'
      + (changements.length ? ' Attention, des nets à payer changeront : ' + changements.slice(0, 5).join(' ; ') + (changements.length > 5 ? '…' : '') + '.' : ''),
      'Rouvrir');
    if (!ok) return;
    modifier((d) => Paie.rouvrirPaie(d, etat.periode));
    rendre();
  }

  // ------------------------------------------------------------------ Employés

  function vueEmployes() {
    const d = donnees();
    const enCours = Paie.avancesEnCours(d);
    if (!d.employes.length) {
      return h('div', { class: 'vide-module' }, h('p', { text: 'Aucun employé.' }),
        h('button', { type: 'button', class: 'principal', text: '+ Ajouter un employé', on: { click: () => formulaireEmploye() } }));
    }
    const lignes = d.employes.slice().sort((a, b) => (b.actif - a.actif) || a.nom.localeCompare(b.nom, 'fr'));
    return h('table', { class: 'table-gestion', id: 'table-employes' },
      h('thead', {}, h('tr', {}, ['Nom', 'Poste', 'Rémunération', 'Déclaré', 'Téléphone', 'Avances à déduire', 'État', '']
        .map((t, i) => h('th', { class: i === 5 ? 'nombre' : '', text: t })))),
      h('tbody', {}, lignes.map((e) => h('tr', { class: e.actif ? '' : 'inactif', dataset: { id: e.id } },
        h('td', {}, h('strong', { text: e.nom || '(sans nom)' })),
        h('td', { text: e.poste }),
        h('td', { text: e.type === 'journalier' ? fmt(e.tauxJournalier) + ' Ar / jour' : fmt(e.salaireBase) + ' Ar / mois' }),
        h('td', { text: e.declare ? 'Oui' : 'Non' }),
        h('td', { text: e.telephone }),
        h('td', { class: 'nombre', text: enCours[e.id] ? fmt(enCours[e.id]) : '—' }),
        h('td', { text: e.actif ? 'Actif' : 'Parti' }),
        h('td', { class: 'actions' },
          h('button', { type: 'button', class: 'petit', text: 'Modifier', on: { click: () => formulaireEmploye(e) } }),
          h('button', { type: 'button', class: 'petit', text: '+ Avance', on: { click: () => formulaireAvance(null, e.id) } }))))));
  }

  async function formulaireEmploye(employe) {
    const nouveau = !employe;
    const e = employe || Paie.nouvelEmploye();
    const historique = !nouveau && (donnees().avances.some((a) => a.employeId === e.id)
      || Object.values(donnees().paies).some((p) => p.bulletins[e.id]));
    const valeurs = await formulaire({
      titre: nouveau ? 'Nouvel employé' : 'Employé : ' + (e.nom || ''),
      aide: 'Mensuel : salaire fixe, les absences sont retirées au prorata des jours ouvrables. Journalier : payé au nombre de jours travaillés.',
      // Date de départ proposée : aujourd'hui (un employé parti sans date disparaîtrait de la paie du mois)
      valeurs: Object.assign({}, e, { dateDepart: e.dateDepart || aujourdhui() }),
      champs: [
        { cle: 'nom', libelle: 'Nom et prénom', type: 'texte', demi: true },
        { cle: 'poste', libelle: 'Poste', type: 'texte', demi: true, suggestions: Paie.POSTES },
        { cle: 'type', libelle: 'Rémunération', type: 'choix', demi: true, options: [{ valeur: 'mensuel', texte: 'Mensuelle (salaire fixe)' }, { valeur: 'journalier', texte: 'Journalière (par jour travaillé)' }] },
        { cle: 'salaireBase', libelle: 'Salaire mensuel de base', type: 'montant', demi: true, visible: (v) => v.type !== 'journalier' },
        { cle: 'tauxJournalier', libelle: 'Salaire par jour', type: 'montant', demi: true, visible: (v) => v.type === 'journalier' },
        { cle: 'telephone', libelle: 'Téléphone', type: 'texte', demi: true },
        { cle: 'cin', libelle: 'N° CIN', type: 'texte', demi: true },
        { cle: 'dateEmbauche', libelle: 'Date d’embauche', type: 'date', demi: true },
        { cle: 'declare', libelle: 'Employé déclaré (cotisations CNaPS et santé, IRSA si activé)', type: 'case' },
        { cle: 'personnesACharge', libelle: 'Personnes à charge (réduction d’IRSA)', type: 'nombre', demi: true, visible: (v) => v.declare },
        { cle: 'actif', libelle: 'Travaille encore dans l’entreprise (décochez s’il est parti)', type: 'case' },
        { cle: 'dateDepart', libelle: 'Date de départ (payé jusqu’à ce jour)', type: 'date', demi: true, visible: (v) => !v.actif },
        { cle: 'note', libelle: 'Note', type: 'zone', lignes: 2 }
      ],
      verifier: (v) => {
        if (!v.nom.trim()) return 'Indiquez le nom de l’employé.';
        if (v.type === 'journalier' ? v.tauxJournalier <= 0 : v.salaireBase <= 0) return 'Indiquez le salaire.';
        if (!v.actif && !v.dateDepart) return 'Indiquez la date de départ.';
        if (!v.actif && v.dateEmbauche && v.dateDepart < v.dateEmbauche) return 'La date de départ est avant la date d’embauche.';
        return '';
      },
      autreBouton: nouveau ? null : {
        texte: 'Supprimer', classe: 'danger',
        action: async () => {
          if (historique) {
            await confirmer('Cet employé a des avances ou des bulletins enregistrés.',
              'Pour garder l’historique, décochez plutôt « Travaille encore dans l’entreprise ».', 'Compris');
            return false;
          }
          if (!(await confirmer('Supprimer l’employé ' + (e.nom || '') + ' ?', 'Cette action est irréversible.'))) return false;
          modifier((d) => { d.employes = d.employes.filter((x) => x.id !== e.id); });
          return true;
        }
      }
    });
    if (!valeurs) return;
    if (valeurs._autre) {
      rendre();
      notifier('Employé supprimé.');
      return;
    }
    const fiche = Paie.normaliserEmploye(Object.assign({}, e, valeurs, { id: e.id, nom: valeurs.nom.trim(), dateDepart: valeurs.actif ? '' : valeurs.dateDepart }));
    modifier((d) => {
      const i = d.employes.findIndex((x) => x.id === e.id);
      if (i >= 0) d.employes[i] = fiche;
      else d.employes.push(fiche);
    });
    rendre();
    notifier(nouveau ? 'Employé ajouté : ' + fiche.nom + '.' : 'Employé modifié.', 'succes');
  }

  // ------------------------------------------------------------------ Avances

  function vueAvances() {
    const d = donnees();
    const liste = Paie.listeAvances(d, etat.employe).filter((a) => !etat.enCoursSeulement || a.restant > 0);
    const total = liste.reduce((t, a) => t + a.montant, 0);
    const restant = liste.reduce((t, a) => t + a.restant, 0);
    const filtre = h('select', { 'aria-label': 'Employé', on: { change: (e) => { etat.employe = e.target.value; rendre(); } } },
      h('option', { value: '', text: 'Tous les employés' }),
      d.employes.map((e) => h('option', { value: e.id, text: e.nom || '(sans nom)', selected: e.id === etat.employe })));
    return h('div', {},
      h('div', { class: 'filtres-module' },
        filtre,
        h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: etat.enCoursSeulement,
          on: { change: (e) => { etat.enCoursSeulement = e.target.checked; rendre(); } } }), ' Seulement les avances encore à déduire'),
        h('span', { class: 'resume', text: pluriel(liste.length, 'avance', 'avances') + ' · ' + montantAr(total) + ' versés · '
          + montantAr(restant) + ' encore à déduire' })),
      liste.length ? h('table', { class: 'table-gestion', id: 'table-avances' },
        h('thead', {}, h('tr', {}, ['Date', 'Employé', 'Montant', 'Motif', 'Déjà déduit', 'Reste à déduire', '']
          .map((t, i) => h('th', { class: [2, 4, 5].includes(i) ? 'nombre' : '', text: t })))),
        h('tbody', {}, liste.map((a) => h('tr', { dataset: { id: a.id } },
          h('td', { text: dateCourte(a.date) }),
          h('td', { text: nomEmploye(a.employeId) }),
          h('td', { class: 'nombre', text: fmt(a.montant) }),
          h('td', { text: a.motif }),
          h('td', { class: 'nombre', text: fmt(a.deduit), title: a.deductions.map((x) => Paie.libellePeriode(x.periode) + ' : ' + fmt(x.montant)).join('\n') }),
          h('td', { class: 'nombre fort', text: a.cloturee ? 'Clôturée' : a.restant ? fmt(a.restant) : 'Soldée' }),
          h('td', { class: 'actions' },
            h('button', { type: 'button', class: 'petit', text: 'Modifier', on: { click: () => formulaireAvance(a) } }),
            h('button', { type: 'button', class: 'petit danger', text: '×', title: 'Supprimer', on: { click: () => supprimerAvance(a) } })))))) :
        h('p', { class: 'vide-module', text: 'Aucune avance enregistrée. Une avance donnée est déduite automatiquement de la paie du mois.' }));
  }

  async function formulaireAvance(avance, employeId) {
    const d = donnees();
    // Employés proposés : présents, + celui de la ligne demandée ou de l'avance modifiée (même parti)
    const actifs = d.employes.filter((e) => e.actif || e.id === employeId || (avance && e.id === avance.employeId));
    if (!actifs.length) {
      notifier('Ajoutez d’abord un employé.', 'erreur');
      return;
    }
    const nouvelle = !avance;
    const deja = avance ? avance.deductions.reduce((t, x) => t + x.montant, 0) : 0;
    // Premier mois où l'avance a été déduite : sa date ne peut pas passer après ce mois
    const premierMois = avance && avance.deductions.length ? avance.deductions.map((x) => x.periode).sort()[0] : null;
    const valeurs = await formulaire({
      titre: nouvelle ? 'Nouvelle avance sur salaire' : 'Avance du ' + dateCourte(avance.date),
      aide: 'L’avance est déduite automatiquement de la paie du mois (et des mois suivants si elle dépasse le salaire).',
      valeurs: avance ? { employeId: avance.employeId, date: avance.date, montant: avance.montant, motif: avance.motif, cloturee: avance.cloturee }
        : { employeId: employeId || actifs[0].id, date: aujourdhui(), montant: 0, motif: '', cloturee: false },
      champs: [
        { cle: 'employeId', libelle: 'Employé', type: 'choix', options: actifs.map((e) => ({ valeur: e.id, texte: e.nom || '(sans nom)' })) },
        { cle: 'date', libelle: 'Date', type: 'date', demi: true },
        { cle: 'montant', libelle: 'Montant', type: 'montant', demi: true },
        { cle: 'motif', libelle: 'Motif (facultatif)', type: 'texte', placeholder: 'Ex. frais médicaux, rentrée scolaire…' },
        { cle: 'cloturee', libelle: 'Ne plus déduire le reste (remboursé autrement, ou abandonné au départ de l’employé)', type: 'case', visible: () => !nouvelle },
        {
          cle: 'apres', libelle: 'Après cette avance', type: 'calcule',
          calcul: (v) => {
            const enCours = (Paie.avancesEnCours(d)[v.employeId] || 0) - (avance ? avance.montant - deja : 0);
            return montantAr(Math.max(0, enCours) + Math.max(0, v.montant - deja)) + ' à déduire pour ' + nomEmploye(v.employeId);
          }
        }
      ],
      verifier: (v) => {
        if (v.montant <= 0) return 'Indiquez le montant de l’avance.';
        if (!v.date) return 'Indiquez la date.';
        if (v.montant < deja) return 'Cette avance a déjà été déduite de ' + montantAr(deja) + ' : le montant ne peut pas être plus petit (rouvrez la paie concernée).';
        if (deja && v.employeId !== avance.employeId) return 'Cette avance est déjà en partie déduite : l’employé ne peut plus changer.';
        if (premierMois && v.date > Paie.finPeriode(premierMois)) {
          return 'Cette avance est déjà déduite de la paie de ' + Paie.libellePeriode(premierMois).toLowerCase()
            + ' : sa date ne peut pas être après ce mois (rouvrez la paie concernée).';
        }
        return '';
      }
    });
    if (!valeurs) return;
    modifier((dd) => {
      if (nouvelle) dd.avances.push(Paie.nouvelleAvance(valeurs.employeId, valeurs.date, valeurs.montant, valeurs.motif.trim()));
      else Object.assign(dd.avances.find((a) => a.id === avance.id), { employeId: valeurs.employeId, date: valeurs.date, montant: valeurs.montant, motif: valeurs.motif.trim(), cloturee: !!valeurs.cloturee });
    });
    rendre();
    notifier((nouvelle ? 'Avance enregistrée : ' : 'Avance modifiée : ') + montantAr(valeurs.montant) + ' pour ' + nomEmploye(valeurs.employeId) + '.', 'succes');
  }

  async function supprimerAvance(a) {
    if (a.deduit > 0) {
      notifier('Cette avance est déjà déduite d’une paie validée : rouvrez cette paie avant de la supprimer.', 'erreur');
      return;
    }
    if (!(await confirmer('Supprimer l’avance de ' + montantAr(a.montant) + ' (' + nomEmploye(a.employeId) + ') ?', 'Cette action est irréversible.'))) return;
    modifier((d) => { d.avances = d.avances.filter((x) => x.id !== a.id); });
    rendre();
  }

  // ------------------------------------------------------------------ Paramètres

  async function formulaireParametres() {
    const p = donnees().parametres;
    const tranchesTexte = p.irsa.tranches.map((t) => (t.jusqua === null ? 'au-delà' : fmt(t.jusqua)) + ' : ' + Calc.formaterPourcent(t.taux)).join('\n');
    const valeurs = await formulaire({
      titre: 'Paramètres de paie',
      aide: 'Vérifiez les taux en vigueur (CNaPS, organisme de santé, IRSA) : ils ne s’appliquent qu’aux employés déclarés.',
      valeurs: {
        joursOuvrables: p.joursOuvrables, cnapsSalarie: p.cotisations.cnapsSalarie, santeSalarie: p.cotisations.santeSalarie,
        cnapsEmployeur: p.cotisations.cnapsEmployeur, santeEmployeur: p.cotisations.santeEmployeur,
        irsaActif: p.irsa.actif, irsaMinimum: p.irsa.minimum, irsaReduction: p.irsa.reductionParPersonne, tranches: tranchesTexte
      },
      champs: [
        { cle: 'joursOuvrables', libelle: 'Jours ouvrables par mois (calcul des absences)', type: 'nombre', demi: true },
        { cle: 'cnapsSalarie', libelle: 'CNaPS salarié (%)', type: 'nombre', demi: true },
        { cle: 'santeSalarie', libelle: 'Santé salarié (%)', type: 'nombre', demi: true },
        { cle: 'cnapsEmployeur', libelle: 'CNaPS employeur (%)', type: 'nombre', demi: true },
        { cle: 'santeEmployeur', libelle: 'Santé employeur (%)', type: 'nombre', demi: true },
        { cle: 'irsaActif', libelle: 'Calculer l’IRSA (impôt sur les salaires) des employés déclarés', type: 'case' },
        { cle: 'tranches', libelle: 'Tranches d’IRSA (une par ligne : « jusqu’à : taux % », la dernière « au-delà : taux »)', type: 'zone', lignes: 5, visible: (v) => v.irsaActif },
        { cle: 'irsaMinimum', libelle: 'Minimum d’IRSA', type: 'montant', demi: true, visible: (v) => v.irsaActif },
        { cle: 'irsaReduction', libelle: 'Réduction par personne à charge', type: 'montant', demi: true, visible: (v) => v.irsaActif }
      ],
      verifier: (v) => (lireTranches(v.tranches) ? '' : 'Tranches d’IRSA illisibles : écrivez par exemple « 350 000 : 0 » sur chaque ligne et « au-delà : 20 » à la fin.')
    });
    if (!valeurs) return;
    modifier((d) => {
      d.parametres = Paie.normaliserParametres({
        joursOuvrables: valeurs.joursOuvrables,
        cotisations: { cnapsSalarie: valeurs.cnapsSalarie, santeSalarie: valeurs.santeSalarie, cnapsEmployeur: valeurs.cnapsEmployeur, santeEmployeur: valeurs.santeEmployeur },
        irsa: { actif: valeurs.irsaActif, tranches: lireTranches(valeurs.tranches), minimum: valeurs.irsaMinimum, reductionParPersonne: valeurs.irsaReduction }
      });
    });
    rendre();
    notifier('Paramètres de paie enregistrés (les paies déjà validées ne changent pas).', 'succes');
  }

  /** « 350 000 : 0 » par ligne, « au-delà : 20 » à la fin → tranches, ou null si illisible. */
  function lireTranches(texte) {
    const lignes = String(texte || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lignes.length) return null;
    const tranches = [];
    for (const ligne of lignes) {
      const m = /^(.+?)\s*:\s*([\d.,]+)\s*%?$/.exec(ligne);
      if (!m) return null;
      const dernier = /au[- ]?del[aà]/i.test(m[1]);
      tranches.push({ jusqua: dernier ? null : Calc.lireEntier(m[1]), taux: Calc.lireDecimal(m[2]) });
    }
    if (tranches[tranches.length - 1].jusqua !== null) tranches.push({ jusqua: null, taux: tranches[tranches.length - 1].taux });
    return tranches;
  }

  // ------------------------------------------------------------------ Rapports PDF

  function entrepriseRapport() {
    return racine.App && racine.App.entreprise ? racine.App.entreprise() : { nom: Emetteur.nom, lignes: Emetteur.lignes };
  }

  /** Bulletin de paie d'un employé (une page A4). */
  function bulletinRapport(l, periode, parametres) {
    const b = l.bulletin;
    const e = b.employe || l.employe;
    const lignes = [];
    const ajouter = (libelle, base, montant, classe) => lignes.push({ libelle, base, montant, classe });
    if (e.type === 'journalier') ajouter('Jours travaillés', Calc.formaterPourcent(b.jours) + ' j × ' + fmt(e.tauxJournalier) + ' Ar', b.base);
    else {
      ajouter('Salaire de base', 'mensuel', b.base);
      if (b.retenueAbsences) {
        const jours = (b.absences || 0) + (b.horsContrat || 0);
        ajouter(b.horsContrat ? (b.absences ? 'Absences et jours hors contrat' : 'Jours hors contrat (entrée / départ)') : 'Absences',
          Calc.formaterPourcent(Math.min(jours, parametres.joursOuvrables)) + ' j sur ' + parametres.joursOuvrables, -b.retenueAbsences);
      }
    }
    if (b.primes) ajouter('Primes et heures supplémentaires', '', b.primes);
    ajouter('SALAIRE BRUT', '', b.brut, 'sous-total');
    if (b.cnaps) ajouter('Cotisation CNaPS salarié', Calc.formaterPourcent(parametres.cotisations.cnapsSalarie) + ' %', -b.cnaps);
    if (b.sante) ajouter('Cotisation santé salarié', Calc.formaterPourcent(parametres.cotisations.santeSalarie) + ' %', -b.sante);
    if (b.irsa) ajouter('IRSA', '', -b.irsa);
    if (b.autresRetenues) ajouter('Autres retenues', '', -b.autresRetenues);
    b.avances.filter((a) => a.deduit > 0).forEach((a) => ajouter('Avance du ' + dateCourte(a.date) + (a.motif ? ' (' + a.motif + ')' : ''), '', -a.deduit));
    let lettres = '';
    try { lettres = NombreEnLettres.montantEnLettres(b.net); } catch { lettres = ''; }
    const signe = (n) => (n < 0 ? '−\u00A0' + fmt(-n) : fmt(n));
    return h('section', { class: 'rapport rapport-bulletin' },
      UI.enteteRapport(entrepriseRapport(), 'BULLETIN DE PAIE', 'Période : ' + Paie.libellePeriode(periode)),
      h('div', { class: 'rapport-identite' },
        h('div', {}, h('span', { class: 'etiquette', text: 'Employé : ' }), h('strong', { text: e.nom })),
        h('div', {}, h('span', { class: 'etiquette', text: 'Poste : ' }), e.poste || '—'),
        h('div', {}, h('span', { class: 'etiquette', text: 'Rémunération : ' }), e.type === 'journalier' ? 'journalière' : 'mensuelle'),
        e.cin ? h('div', {}, h('span', { class: 'etiquette', text: 'CIN : ' }), e.cin) : null,
        e.dateEmbauche ? h('div', {}, h('span', { class: 'etiquette', text: 'Embauché le : ' }), dateCourte(e.dateEmbauche)) : null),
      h('table', { class: 'rapport-tableau bulletin' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Libellé' }), h('th', { text: 'Base' }), h('th', { class: 'nombre', text: 'Montant (Ar)' }))),
        h('tbody', {}, lignes.map((x) => h('tr', { class: x.classe || '' }, h('td', { text: x.libelle }), h('td', { text: x.base }), h('td', { class: 'nombre', text: signe(x.montant) })))),
        h('tfoot', {}, h('tr', { class: 'net' }, h('td', { colSpan: 2, text: 'NET À PAYER' }), h('td', { class: 'nombre', text: fmt(b.net) })))),
      h('p', { class: 'rapport-lettres', text: 'Arrêté le présent bulletin à la somme nette de : ' + lettres + ' (Ar ' + fmt(b.net) + ')' }),
      b.avancesReportees ? h('p', { class: 'rapport-note', text: 'Avances restant à déduire sur les prochains mois : ' + montantAr(b.avancesReportees) + '.' }) : null,
      b.retenuesNonAppliquees ? h('p', { class: 'rapport-note', text: 'Retenues non appliquées ce mois (salaire insuffisant) : ' + montantAr(b.retenuesNonAppliquees) + '.' }) : null,
      b.cnapsEmployeur || b.santeEmployeur ? h('p', { class: 'rapport-note', text: 'Charges patronales (pour information) : CNaPS ' + montantAr(b.cnapsEmployeur)
        + ', santé ' + montantAr(b.santeEmployeur) + '.' }) : null,
      h('div', { class: 'rapport-signatures' },
        h('div', {}, h('div', { text: 'L’employeur' }), h('div', { class: 'ligne-signature' })),
        h('div', {}, h('div', { text: 'Le salarié (lu et approuvé)' }), h('div', { class: 'ligne-signature' }))));
  }

  async function imprimerBulletins(employeId, sortie) {
    const paie = Paie.calculerPaie(donnees(), etat.periode);
    const lignes = paie.lignes.filter((l) => !employeId || l.employe.id === employeId);
    if (!lignes.length) {
      notifier('Aucun bulletin pour ce mois.', 'erreur');
      return null;
    }
    const paieMois = donnees().paies[etat.periode];
    const parametres = (paie.validee && paieMois && paieMois.parametres) || donnees().parametres; // taux du mois validé
    const contenu = h('div', {}, lignes.map((l) => bulletinRapport(l, etat.periode, parametres)));
    const nom = employeId
      ? 'Bulletin-' + Calc.nomFichierPdf('facture', lignes[0].employe.nom).replace(/^Facture-?/, '').replace(/\.pdf$/, '') + '-' + etat.periode + '.pdf'
      : 'Bulletins-de-paie-' + etat.periode + '.pdf';
    return UI.imprimerRapport(contenu, nom, sortie);
  }

  function etatRapport() {
    const paie = Paie.calculerPaie(donnees(), etat.periode);
    const t = paie.totaux;
    return h('section', { class: 'rapport' },
      UI.enteteRapport(entrepriseRapport(), 'ÉTAT DES SALAIRES', Paie.libellePeriode(etat.periode) + (paie.validee ? ' — paie validée le ' + dateCourte(paie.valideeLe) : ' — provisoire')),
      UI.tableauRapport(
        [{ titre: 'Employé' }, { titre: 'Poste' }, { titre: 'Brut', nombre: true }, { titre: 'Cotisations, IRSA', nombre: true },
          { titre: 'Avances', nombre: true }, { titre: 'Autres retenues', nombre: true }, { titre: 'Net à payer', nombre: true }, { titre: 'Émargement' }],
        paie.lignes.map((l) => [l.employe.nom, l.employe.poste, fmt(l.bulletin.brut), fmt(l.bulletin.cnaps + l.bulletin.sante + l.bulletin.irsa),
          fmt(l.bulletin.totalAvances), fmt(l.bulletin.autresRetenues), fmt(l.bulletin.net), l.paiement.paye ? 'Payé le ' + dateCourte(l.paiement.payeLe) : '']),
        ['TOTAL', pluriel(t.employes, 'employé', 'employés'), fmt(t.brut), fmt(t.cnaps + t.sante + t.irsa), fmt(t.avances), fmt(t.autresRetenues), fmt(t.net), '']),
      t.chargesEmployeur ? h('p', { class: 'rapport-note', text: 'Charges patronales du mois : ' + montantAr(t.chargesEmployeur) + ' — coût total employeur : ' + montantAr(t.coutEmployeur) + '.' }) : null);
  }

  function imprimerEtat(sortie) {
    return UI.imprimerRapport(etatRapport(), 'Etat-des-salaires-' + etat.periode + '.pdf', sortie);
  }

  // ------------------------------------------------------------------ Inscription

  const UISalaires = {
    activer: rendre,
    etat,
    formulaireEmploye,
    formulaireAvance,
    imprimerBulletins,
    imprimerEtat,
    bulletinRapport,
    etatRapport
  };
  racine.Modules.inscrire('salaires', UISalaires);
  racine.UISalaires = UISalaires;
})(window);
