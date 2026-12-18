// Tests de la paie : salaires, absences, cotisations, IRSA, avances (node --test)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Paie = require('../src/js/paie.js');

function donneesExemple() {
  const d = Paie.normaliser({
    employes: [
      { id: 'e1', nom: 'RAKOTO Jean', poste: 'Étancheur', type: 'mensuel', salaireBase: 520000 },
      { id: 'e2', nom: 'RABE Paul', poste: 'Aide-étancheur', type: 'journalier', tauxJournalier: 15000 },
      { id: 'e3', nom: 'Ancien', type: 'mensuel', salaireBase: 300000, actif: false }
    ]
  });
  return d;
}

test('périodes : fin de mois, libellé, mois suivant / précédent', () => {
  assert.equal(Paie.finPeriode('2026-02'), '2026-02-28');
  assert.equal(Paie.finPeriode('2028-02'), '2028-02-29');
  assert.equal(Paie.finPeriode('2026-12'), '2026-12-31');
  assert.equal(Paie.libellePeriode('2026-12'), 'Décembre 2026');
  assert.equal(Paie.decalerPeriode('2026-12', 1), '2027-01');
  assert.equal(Paie.decalerPeriode('2026-01', -1), '2025-12');
  assert.equal(Paie.periodeDe('2026-12-17'), '2026-12');
});

test('salaire mensuel : absences retenues sur la base des jours ouvrables, primes ajoutées', () => {
  const d = donneesExemple();
  const b = Paie.calculerBulletin(d.employes[0], { absences: 2, primes: 30000 }, [], d.parametres, '2026-12');
  assert.equal(b.base, 520000);
  assert.equal(b.retenueAbsences, 40000); // 520 000 × 2 / 26
  assert.equal(b.brut, 510000);
  assert.equal(b.cnaps, 0, 'non déclaré : pas de cotisation');
  assert.equal(b.net, 510000);
});

test('salaire journalier : jours travaillés × taux (demi-journées comprises)', () => {
  const d = donneesExemple();
  const b = Paie.calculerBulletin(d.employes[1], { jours: 22.5, primes: 10000 }, [], d.parametres, '2026-12');
  assert.equal(b.base, 337500);
  assert.equal(b.brut, 347500);
  assert.equal(b.net, 347500);
});

test('avances : déduites automatiquement, dans l’ordre des dates, reportées si elles dépassent le salaire', () => {
  const d = donneesExemple();
  d.avances.push(
    Paie.nouvelleAvance('e2', '2026-12-05', 100000, 'Avance 1'),
    Paie.nouvelleAvance('e2', '2026-12-20', 300000, 'Avance 2'),
    Paie.nouvelleAvance('e2', '2027-01-03', 50000, 'Avance de janvier')
  );
  const decembre = Paie.calculerBulletin(d.employes[1], { jours: 20 }, d.avances, d.parametres, '2026-12');
  assert.equal(decembre.brut, 300000);
  assert.equal(decembre.totalAvances, 300000, 'le net ne devient jamais négatif');
  assert.equal(decembre.net, 0);
  assert.equal(decembre.avancesReportees, 100000);
  assert.deepEqual(decembre.avances.map((a) => [a.motif, a.deduit, a.restantApres]), [['Avance 1', 100000, 0], ['Avance 2', 200000, 100000]]);

  // Validation de décembre : les déductions sont inscrites, le reste passe en janvier
  Paie.paieDuMois(d, '2026-12').saisies.e2 = { jours: 20 };
  const valide = Paie.validerPaie(d, '2026-12', '2026-12-31');
  assert.equal(valide.validee, true);
  assert.deepEqual(Paie.listeAvances(d, 'e2').map((a) => [a.motif, a.restant]),
    [['Avance de janvier', 50000], ['Avance 2', 100000], ['Avance 1', 0]]);
  const janvier = Paie.calculerBulletin(d.employes[1], { jours: 25 }, d.avances, d.parametres, '2027-01');
  assert.equal(janvier.brut, 375000);
  assert.equal(janvier.totalAvances, 150000);
  assert.equal(janvier.net, 225000);

  // Rouvrir décembre retire ses déductions
  Paie.rouvrirPaie(d, '2026-12');
  assert.equal(Paie.listeAvances(d, 'e2').find((a) => a.motif === 'Avance 1').restant, 100000);
  assert.deepEqual(Paie.avancesEnCours(d), { e2: 450000 });
});

test('paie du mois : employés actifs seulement, totaux, bulletins figés après validation', () => {
  const d = donneesExemple();
  const p = Paie.paieDuMois(d, '2026-12');
  p.saisies.e2 = { jours: 10 };
  let paie = Paie.calculerPaie(d, '2026-12');
  assert.deepEqual(paie.lignes.map((l) => l.employe.id), ['e1', 'e2']);
  assert.equal(paie.totaux.brut, 520000 + 150000);
  assert.equal(paie.totaux.net, 670000);
  Paie.validerPaie(d, '2026-12', '2026-12-31');
  d.employes[0].salaireBase = 999999; // changé après validation : le bulletin figé ne bouge pas
  paie = Paie.calculerPaie(d, '2026-12');
  assert.equal(paie.lignes[0].bulletin.brut, 520000);
  assert.equal(paie.valideeLe, '2026-12-31');
  // Un employé embauché en janvier n'apparaît pas en décembre
  d.employes.push(Paie.normaliserEmploye({ id: 'e4', nom: 'Nouveau', salaireBase: 200000, dateEmbauche: '2027-01-10' }));
  assert.equal(Paie.employesDuMois(d, '2026-11').some((e) => e.id === 'e4'), false);
  assert.equal(Paie.employesDuMois(d, '2027-01').some((e) => e.id === 'e4'), true);
});

test('employé déclaré : cotisations salariales et patronales, IRSA par tranches (si activé)', () => {
  const d = donneesExemple();
  const e = Paie.normaliserEmploye({ id: 'e9', type: 'mensuel', salaireBase: 700000, declare: true, personnesACharge: 2 });
  let b = Paie.calculerBulletin(e, {}, [], d.parametres, '2026-12');
  assert.equal(b.cnaps, 7000);
  assert.equal(b.sante, 7000);
  assert.equal(b.irsa, 0, 'IRSA désactivé par défaut');
  assert.equal(b.cnapsEmployeur, 91000);
  assert.equal(b.santeEmployeur, 35000);
  assert.equal(b.coutEmployeur, 826000);
  assert.equal(b.net, 686000);
  d.parametres.irsa.actif = true;
  b = Paie.calculerBulletin(e, {}, [], d.parametres, '2026-12');
  // base imposable 686 000 : 5 % de 50 000 + 10 % de 100 000 + 15 % de 100 000 + 20 % de 86 000 = 44 700 ; − 2 × 2 000
  assert.equal(b.irsa, 40700);
  assert.equal(b.net, 645300);
  // Sous le premier seuil : pas d'impôt ; juste au-dessus : minimum de perception
  assert.equal(Paie.calculerIrsa(350000, d.parametres.irsa, 0), 0);
  assert.equal(Paie.calculerIrsa(351000, d.parametres.irsa, 0), 3000);
});

test('normalisation : données vides, abîmées ou partielles', () => {
  const d = Paie.normaliser({ employes: [{ nom: 'Sans id', salaireBase: '450 000' }, null], avances: [{ montant: '-5' }], paies: { mauvais: {}, '2026-12': { statut: 'validee' } } });
  assert.equal(d.employes.length, 2);
  assert.equal(d.employes[0].salaireBase, 450000);
  assert.ok(d.employes[0].id);
  assert.equal(d.avances[0].montant, 0);
  assert.deepEqual(Object.keys(d.paies), ['2026-12']);
  assert.equal(d.parametres.joursOuvrables, 26);
  assert.equal(Paie.normaliser(undefined).employes.length, 0);
});

test('deux mois ouverts : une même avance n’est jamais retenue deux fois', () => {
  const d = donneesExemple();
  d.avances.push(Paie.nouvelleAvance('e1', '2026-12-05', 100000, 'Avance'));
  Paie.paieDuMois(d, '2026-12').saisies.e1 = { jours: 0, absences: 0, primes: 0, autresRetenues: 0, note: '' };
  const decembre = Paie.calculerPaie(d, '2026-12').lignes.find((l) => l.employe.id === 'e1').bulletin;
  const janvier = Paie.calculerPaie(d, '2027-01').lignes.find((l) => l.employe.id === 'e1').bulletin;
  assert.equal(decembre.totalAvances, 100000);
  assert.equal(janvier.totalAvances, 0, 'déjà retenue (provisoirement) en décembre');
  assert.equal(Paie.moisOuvertAvant(d, '2027-01'), '2026-12', 'décembre doit être validé avant janvier');
  Paie.validerPaie(d, '2026-12', '2026-12-31');
  assert.equal(Paie.moisOuvertAvant(d, '2027-01'), null);
  assert.equal(Paie.moisValideApres(d, '2026-11'), '2026-12', 'rouvrir novembre : rouvrir décembre d’abord');
  assert.equal(Paie.calculerPaie(d, '2027-01').lignes.find((l) => l.employe.id === 'e1').bulletin.totalAvances, 0);
});

test('autres retenues : le net ne devient jamais négatif', () => {
  const d = donneesExemple();
  const b = Paie.calculerBulletin(d.employes[1], { jours: 0, autresRetenues: 30000 }, [], d.parametres, '2026-12');
  assert.equal(b.net, 0);
  assert.equal(b.autresRetenues, 0);
  assert.equal(b.retenuesNonAppliquees, 30000);
});

test('embauche et départ en cours de mois : salaire au prorata des jours ouvrés (lundi-samedi)', () => {
  const d = donneesExemple();
  // Décembre 2026 : du 1er (mardi) au 19, 17 jours ouvrés avant une embauche le lundi 21
  const embauche = Object.assign({}, d.employes[0], { dateEmbauche: '2026-12-21' });
  const b = Paie.calculerBulletin(embauche, {}, [], d.parametres, '2026-12');
  assert.equal(b.horsContrat, 17);
  assert.equal(b.brut, 520000 - 340000);
  // Départ le jeudi 10 : 18 jours ouvrés du 11 au 31 ; l'employé reste dans la paie de décembre seulement
  const parti = Object.assign({}, d.employes[0], { dateDepart: '2026-12-10', actif: false });
  assert.equal(Paie.calculerBulletin(parti, {}, [], d.parametres, '2026-12').brut, 520000 - 360000);
  d.employes[0] = parti;
  assert.ok(Paie.employesDuMois(d, '2026-12').some((e) => e.id === 'e1'));
  assert.ok(!Paie.employesDuMois(d, '2027-01').some((e) => e.id === 'e1'));
  assert.equal(Paie.joursOuvres('2026-12-01', '2026-12-31'), 27);
});

test('IRSA : minimum dès le seuil exonéré dépassé, tranches remises en ordre', () => {
  const p = Paie.normaliserParametres({ irsa: { actif: true } });
  assert.equal(Paie.calculerIrsa(350000, p.irsa, 0), 0);
  assert.equal(Paie.calculerIrsa(350005, p.irsa, 0), 3000);
  const desordre = Paie.normaliserParametres({ irsa: { actif: true, tranches: [
    { jusqua: 500000, taux: 10 }, { jusqua: null, taux: 20 }, { jusqua: 350000, taux: 0 }, { jusqua: 400000, taux: 5 }, { jusqua: 600000, taux: 15 }
  ] } });
  assert.deepEqual(desordre.irsa.tranches.map((t) => t.jusqua), [350000, 400000, 500000, 600000, null]);
  assert.equal(Paie.calculerIrsa(450000, desordre.irsa, 0), 2500 + 5000);
});

test('validation : paramètres figés, montant payé gardé, avance clôturée non déduite', () => {
  const d = donneesExemple();
  d.employes[0].declare = true;
  Paie.validerPaie(d, '2026-12', '2026-12-31');
  d.parametres.cotisations.cnapsSalarie = 2;
  const relu = Paie.normaliser(JSON.parse(JSON.stringify(d)));
  assert.equal(relu.paies['2026-12'].parametres.cotisations.cnapsSalarie, 1, 'taux du mois validé');
  Paie.paieDuMois(relu, '2026-12').paiements.e1 = { paye: true, payeLe: '2027-01-02', montant: 400000 };
  assert.equal(Paie.calculerPaie(relu, '2026-12').totaux.netPaye, 400000);
  const avance = Paie.nouvelleAvance('e1', '2027-01-03', 50000, '');
  avance.cloturee = true;
  relu.avances.push(avance);
  assert.equal(Paie.calculerPaie(relu, '2027-01').totaux.avances, 0);
  assert.deepEqual(Paie.avancesEnCours(relu), {});
});

test('mois rouvert : un employé parti depuis (sans date de départ) reste dans la paie de ce mois', () => {
  const d = donneesExemple();
  Paie.validerPaie(d, '2026-11', '2026-11-30');
  assert.equal(Paie.calculerPaie(d, '2026-11').lignes.length, 2);
  d.employes[1].actif = false; // RABE parti, date de départ oubliée
  Paie.rouvrirPaie(d, '2026-11');
  assert.deepEqual(Paie.calculerPaie(d, '2026-11').lignes.map((l) => l.employe.id), ['e1', 'e2']);
  assert.deepEqual(Paie.calculerPaie(d, '2026-12').lignes.map((l) => l.employe.id), ['e1'], 'plus présent le mois suivant');
});
