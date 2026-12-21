// Tests du tableau de bord (node --test)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Bilan = require('../src/js/bilan.js');
const Paie = require('../src/js/paie.js');
const Depenses = require('../src/js/depenses.js');

function contexte() {
  const documents = [
    { id: 'f1', type: 'facture', numero: '48', date: '2026-12-02', ht: 1000000, remise: 100000, total: 1080000, arrete: 1080000, payee: true, payeeLe: '2026-12-10' },
    { id: 'f2', type: 'facture', numero: '49', date: '2026-10-20', ht: 500000, remise: 0, total: 600000, arrete: 480000, payee: false },
    { id: 'd1', type: 'devis', numero: '1', date: '2026-10-01', ht: 2000000, total: 2400000, arrete: 2400000 },
    { id: 'd2', type: 'devis', numero: '2', date: '2026-12-01', ht: 300000, total: 360000, arrete: 360000 },
    { id: 'f3', type: 'facture', numero: '50', date: '2026-12-15', ht: 300000, total: 360000, arrete: 288000, payee: false, origine: { id: 'd2', type: 'devis', numero: '2' } }
  ];
  const salaires = Paie.normaliser({ employes: [{ id: 'e1', nom: 'RAKOTO', type: 'mensuel', salaireBase: 500000 }] });
  salaires.avances.push(Paie.nouvelleAvance('e1', '2026-12-05', 100000, 'Avance'));
  Paie.paieDuMois(salaires, '2026-11');
  Paie.validerPaie(salaires, '2026-11', '2026-11-30');
  Paie.paieDuMois(salaires, '2026-11').paiements.e1 = { paye: true, payeLe: '2026-12-01' };
  const depenses = Depenses.normaliser({});
  depenses.depenses.push(
    Depenses.normaliserDepense({ date: '2026-12-03', categorie: 'materiaux', montant: 200000, chantier: 'Villa' }),
    Depenses.normaliserDepense({ date: '2026-12-04', categorie: 'gaz', montant: 190000, gaz: { typeId: 'g35', nombre: 2 } }),
    Depenses.normaliserDepense({ date: '2026-12-06', categorie: 'outillage', montant: 50000, mode: 'credit' })
  );
  return { documents, salaires, depenses, aujourdhui: '2026-12-17' };
}

test('bilan du mois : CA après remise, encaissé, à encaisser, charges, résultat, trésorerie', () => {
  const c = contexte();
  const b = Bilan.calculer(Object.assign({}, c, { debut: '2026-12-01', fin: '2026-12-31' }));
  assert.equal(b.ventes.nombre, 2);
  assert.equal(b.ventes.ht, 900000 + 300000);
  assert.equal(b.encaisse, 1080000);
  assert.equal(b.aEncaisser, 480000 + 288000);
  assert.equal(b.devis.nombre, 1);
  assert.equal(b.devis.enAttente, 0, 'le devis 2 a été facturé');
  assert.equal(b.depenses.total, 440000);
  assert.equal(b.salaires.brut, 500000, 'décembre provisoire : salaire de base');
  assert.equal(b.salaires.provisoire, true);
  assert.equal(b.salaires.avancesVersees, 100000);
  assert.equal(b.charges, 940000);
  assert.equal(b.resultat, 260000);
  // Trésorerie : 1 080 000 encaissés − 390 000 dépenses réglées − 500 000 (salaire de novembre remis le 1er décembre)
  // − 100 000 d'avance
  assert.equal(b.salaires.verses, 500000);
  assert.equal(b.tresorerie, 90000);
  assert.equal(b.chantiers[0].chantier, 'Villa');
});

test('bilan de l’année : mois futurs sans salaires, paie validée et payée comptée', () => {
  const c = contexte();
  const b = Bilan.calculer(Object.assign({}, c, { debut: '2026-01-01', fin: '2026-12-31' }));
  // Seuls novembre (paie validée) et décembre (mois en cours) comptent : rien n'est inventé pour les autres mois
  assert.deepEqual(b.salaires.mois.map((m) => m.periode), ['2026-11', '2026-12']);
  assert.equal(b.salaires.brut, 1000000);
  assert.equal(b.salaires.netPaye, 500000, 'novembre payé le 1er décembre');
  const serie = Bilan.serieAnnuelle(c, 2026);
  assert.equal(serie.length, 12);
  assert.equal(serie[11].ca, 1200000);
  assert.equal(serie[11].charges, 440000 + 500000);
  assert.equal(serie[9].ca, 500000);
  const futur = Bilan.serieAnnuelle(c, 2027);
  assert.equal(futur[5].charges, 0, 'pas de salaire compté pour un mois à venir');
  assert.deepEqual(Bilan.moisCouverts('2026-11-15', '2027-03-01', '2026-12-17'), ['2026-11', '2026-12']);
});

test('alertes : facture en retard, gaz bas, paie non validée, devis sans réponse, crédit fournisseur', () => {
  const c = contexte();
  const textes = Bilan.alertes(c).map((a) => a.module + ' | ' + a.texte);
  assert.ok(textes.some((t) => /^documents \| 1 facture\(s\) impayée\(s\).*n° 49/.test(t)), textes.join('\n'));
  assert.ok(textes.some((t) => /^depenses \| Bonbonne 35 kg : plus que 2 en stock/.test(t)), textes.join('\n'));
  assert.ok(!textes.some((t) => /12,5 kg/.test(t)), 'type jamais utilisé : pas d’alerte');
  assert.ok(textes.some((t) => /^salaires \| Avances sur salaire encore à déduire : 100/.test(t)), textes.join('\n'));
  assert.ok(textes.some((t) => /^documents \| 1 devis sans facture/.test(t)), textes.join('\n'));
  assert.ok(textes.some((t) => /crédit encore à payer aux fournisseurs : 50/.test(t)), textes.join('\n'));
  assert.ok(!textes.some((t) => /paie de novembre/.test(t)), 'novembre est validé');
  const sansValidation = contexte();
  Paie.rouvrirPaie(sansValidation.salaires, '2026-11');
  assert.ok(Bilan.alertes(sansValidation).some((a) => /La paie de novembre 2026 n’est pas validée/.test(a.texte)));
  // Première utilisation en décembre : on ne réclame pas la paie de novembre
  const debutant = contexte();
  delete debutant.salaires.paies['2026-11'];
  assert.ok(!Bilan.alertes(debutant).some((a) => /paie de novembre/.test(a.texte)), 'pas d’alerte avant la première utilisation');
  // Paie d'octobre validée mais pas celle de novembre : alerte
  const oubli = contexte();
  delete oubli.salaires.paies['2026-11'];
  Paie.validerPaie(oubli.salaires, '2026-10', '2026-10-31');
  assert.ok(Bilan.alertes(oubli).some((a) => /La paie de novembre 2026 n’est pas validée/.test(a.texte)));
});

test('factures en chaîne comptées une fois ; versements de cotisations hors charges', () => {
  const c = contexte();
  // Facture suivante du même chantier (tirée de f2) : pas de deuxième chiffre d'affaires, f2 n'est plus à encaisser
  c.documents.push({ id: 'f4', type: 'facture', numero: '51', date: '2026-12-16', ht: 500000, remise: 0, total: 600000, arrete: 300000,
    payee: false, origine: { id: 'f2', type: 'facture', numero: '49' } });
  c.depenses.depenses.push(Depenses.normaliserDepense({ date: '2026-12-08', categorie: 'cotisations', montant: 70000 }));
  const b = Bilan.calculer(Object.assign({}, c, { debut: '2026-01-01', fin: '2026-12-31' }));
  assert.equal(b.ventes.ht, 900000 + 500000 + 300000, 'f4 non recomptée');
  assert.equal(b.aEncaisser, 300000 + 288000, 'f2 remplacée par f4');
  assert.equal(b.cotisationsVersees, 70000);
  assert.equal(b.charges, b.depenses.total - 70000 + b.salaires.brut + b.salaires.chargesEmployeur);
  assert.ok(!Bilan.alertes(c).some((a) => /n° 49/.test(a.texte)), 'f2 remplacée : plus d’alerte de retard');
});

test('encaissé : une facture suivante ne fait pas recompter le reste à payer de la précédente', () => {
  // Échéancier 20 / 30 / 50 sur 1 200 000 TTC : reste 960 000, puis facture suivante 600 000
  const documents = [
    { id: 'a1', type: 'facture', numero: '60', date: '2026-12-01', ht: 1000000, remise: 0, total: 1200000, arrete: 960000, payee: true, payeeLe: '2026-12-05' },
    { id: 'a2', type: 'facture', numero: '61', date: '2026-12-10', ht: 1000000, remise: 0, total: 1200000, arrete: 600000, payee: true, payeeLe: '2026-12-20',
      origine: { id: 'a1', type: 'facture', numero: '60' } }
  ];
  const parts = Bilan.partsFactures(documents);
  assert.equal(parts.get('a1'), 360000, 'réglé entre les deux factures (acompte 2)');
  assert.equal(parts.get('a2'), 600000);
  const c = contexte();
  const b = Bilan.calculer(Object.assign({}, c, { documents, debut: '2026-12-01', fin: '2026-12-31' }));
  assert.equal(b.ventes.ht, 1000000);
  assert.equal(b.encaisse, 960000, 'jamais plus que le total du chantier');
  assert.ok(b.encaisse <= b.ventes.ttc);
  assert.equal(b.aEncaisser, 0);
});
