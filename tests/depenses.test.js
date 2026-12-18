// Tests des dépenses, charges et bonbonnes de gaz (node --test)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Depenses = require('../src/js/depenses.js');

function exemple() {
  const d = Depenses.normaliser({});
  d.depenses.push(
    Depenses.normaliserDepense({ date: '2026-12-02', categorie: 'gaz', libelle: 'Achat gaz', quantite: 10, prixUnitaire: 95000, gaz: { typeId: 'g35', nombre: 10 } }),
    Depenses.normaliserDepense({ date: '2026-12-10', categorie: 'gaz', libelle: 'Achat gaz', quantite: 5, prixUnitaire: 101000, gaz: { typeId: 'g35', nombre: 5 } }),
    Depenses.normaliserDepense({ date: '2026-12-03', categorie: 'materiaux', libelle: 'Membrane SBS', chantier: 'EPP Anosizato', quantite: 20, prixUnitaire: 85000 }),
    Depenses.normaliserDepense({ date: '2026-12-04', categorie: 'carburant', libelle: 'Gasoil', montant: '150 000', chantier: 'epp anosizato ' }),
    Depenses.normaliserDepense({ date: '2026-11-28', categorie: 'loyer', libelle: 'Loyer dépôt', montant: 400000 })
  );
  d.gaz.mouvements.push(
    Depenses.nouveauMouvement('consommation', 'g35', '2026-12-05', 4, 'EPP Anosizato'),
    Depenses.nouveauMouvement('consommation', 'g35', '2026-12-12', 3, 'Villa Ivandry'),
    Depenses.nouveauMouvement('ajustement', 'g35', '2026-12-15', -1, '', 'Bonbonne percée')
  );
  return d;
}

test('montant d’une dépense : quantité × prix, sinon montant saisi', () => {
  assert.equal(Depenses.montantDepense({ quantite: 20, prixUnitaire: 85000 }), 1700000);
  assert.equal(Depenses.montantDepense({ quantite: 2.5, prixUnitaire: '1 000' }), 2500);
  assert.equal(Depenses.montantDepense({ quantite: null, prixUnitaire: null, montant: '150 000' }), 150000);
  assert.equal(Depenses.montantDepense({ montant: 'abc' }), 0);
});

test('totaux par période et par catégorie, dépenses à crédit à part', () => {
  const d = exemple();
  d.depenses.push(Depenses.normaliserDepense({ date: '2026-12-20', categorie: 'outillage', montant: 60000, mode: 'credit' }));
  const t = Depenses.totaux(d, '2026-12-01', '2026-12-31');
  assert.equal(t.nombre, 5);
  assert.equal(t.total, 950000 + 505000 + 1700000 + 150000 + 60000);
  assert.equal(t.aPayer, 60000);
  assert.deepEqual(t.parCategorie.map((c) => c.categorie), ['materiaux', 'gaz', 'carburant', 'outillage']);
  assert.equal(Depenses.parMois(d, 2026)[10], 400000);
  assert.equal(Depenses.parMois(d, 2026)[11], t.total);
});

test('stock de gaz : achats − consommations ± ajustements, coût moyen, alerte de stock bas', () => {
  const d = exemple();
  const g35 = Depenses.stockGaz(d, '2026-12-17').find((s) => s.type.id === 'g35');
  assert.equal(g35.achetees, 15);
  assert.equal(g35.consommees, 7);
  assert.equal(g35.ajustement, -1);
  assert.equal(g35.stock, 7);
  // CMP perpétuel : 10 × 95 000 ; −4 (380 000) ; +5 × 101 000 → 11 pour 1 075 000 ; −3 ; −1 (perte)
  assert.equal(g35.coutMoyen, 97727);
  assert.equal(g35.valeurStock, 684091);
  assert.equal(g35.consommation30j, 7);
  assert.equal(g35.autonomieJours, 16); // 7 bonbonnes en 16 jours (depuis le 2 décembre) → 7 restantes ≈ 16 jours
  assert.equal(g35.alerte, false);
  // Le stock à une date passée ne compte que les mouvements jusque-là
  assert.equal(Depenses.stockGaz(d, '2026-12-05').find((s) => s.type.id === 'g35').stock, 6);
  d.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', 'g35', '2026-12-16', 6, 'Villa Ivandry'));
  const bas = Depenses.stockGaz(d, '2026-12-17').find((s) => s.type.id === 'g35');
  assert.equal(bas.stock, 1);
  assert.equal(bas.alerte, true, 'stock ≤ seuil (2)');
  const g12 = Depenses.stockGaz(d, '2026-12-17').find((s) => s.type.id === 'g12');
  assert.equal(g12.stock, 0);
  assert.equal(g12.autonomieJours, null);
});

test('coût par chantier : dépenses directes + gaz consommé (sans compter deux fois les achats de gaz)', () => {
  const d = exemple();
  const liste = Depenses.chantiers(d, '2026-12-01', '2026-12-31');
  const epp = liste.find((c) => c.chantier.toLowerCase().startsWith('epp'));
  assert.equal(epp.depenses, 1700000 + 150000, 'les deux écritures du nom sont regroupées');
  assert.equal(epp.bonbonnes, 4);
  assert.equal(epp.coutGaz, 380000, '4 bonbonnes au coût moyen du 5 décembre (95 000)');
  assert.equal(epp.total, 2230000);
  const villa = liste.find((c) => c.chantier === 'Villa Ivandry');
  assert.equal(villa.bonbonnes, 3);
  assert.equal(villa.depenses, 0);
  assert.equal(liste[0], epp, 'du plus coûteux au moins coûteux');
  assert.deepEqual(Depenses.consommationGaz(d, '2026-12-01', '2026-12-31').map((c) => [c.type.id, c.nombre, c.cout]),
    [['g12', 0, 0], ['g35', 7, 380000 + 293182]]);
  assert.deepEqual(Depenses.nomsChantiers(d), ['EPP Anosizato', 'Villa Ivandry']);
});

test('charges mensuelles : créées une seule fois par mois', () => {
  const d = Depenses.normaliser({
    recurrentes: [
      { id: 'r1', libelle: 'Loyer dépôt', categorie: 'loyer', montant: 400000, jour: 5 },
      { id: 'r2', libelle: 'Internet', categorie: 'telephone', montant: 89000, jour: 40 },
      { id: 'r3', libelle: 'Ancienne charge', montant: 1000, actif: false }
    ]
  });
  assert.equal(Depenses.chargesAGenerer(d, '2026-12').length, 2);
  assert.equal(Depenses.genererCharges(d, '2026-12'), 2);
  assert.equal(Depenses.genererCharges(d, '2026-12'), 0, 'pas de doublon');
  assert.deepEqual(d.depenses.map((x) => [x.date, x.montant]), [['2026-12-05', 400000], ['2026-12-28', 89000]]);
  assert.equal(Depenses.genererCharges(d, '2027-01'), 2);
});

test('normalisation : valeurs abîmées, types de bonbonnes par défaut', () => {
  const d = Depenses.normaliser({ depenses: [{ categorie: 'inconnue', montant: '-50', mode: 'bitcoin' }], gaz: { mouvements: [{ typeId: 'g35', nombre: '-3' }] } });
  assert.equal(d.depenses[0].categorie, 'divers');
  assert.equal(d.depenses[0].montant, 0);
  assert.equal(d.depenses[0].mode, 'especes');
  assert.deepEqual(d.gaz.types.map((t) => t.id), ['g12', 'g35']);
  assert.equal(d.gaz.mouvements[0].nombre, 0, 'une consommation ne peut pas être négative');
  assert.equal(Depenses.normaliser(null).depenses.length, 0);
});

test('gaz : un achat plus tardif ne change pas le coût des sorties passées, pas de dérive d’arrondi', () => {
  const d = Depenses.normaliser({});
  d.depenses.push(Depenses.normaliserDepense({ date: '2026-01-10', categorie: 'gaz', quantite: 10, prixUnitaire: 90000, gaz: { typeId: 'g35', nombre: 10 } }));
  d.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', 'g35', '2026-01-20', 8, 'Chantier A'));
  const avant = Depenses.chantiers(d, '', '')[0].coutGaz;
  d.depenses.push(Depenses.normaliserDepense({ date: '2026-03-01', categorie: 'gaz', quantite: 10, prixUnitaire: 110000, gaz: { typeId: 'g35', nombre: 10 } }));
  d.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', 'g35', '2026-03-05', 6, 'Chantier B'));
  assert.equal(avant, 720000);
  assert.equal(Depenses.chantiers(d, '', '').find((c) => c.chantier === 'Chantier A').coutGaz, 720000);
  // B : 2 restantes à 90 000 + 10 à 110 000 → CMP 106 666,67 × 6 = 640 000
  assert.equal(Depenses.chantiers(d, '', '').find((c) => c.chantier === 'Chantier B').coutGaz, 640000);
  assert.equal(Depenses.stockGaz(d, '2026-02-28').find((x) => x.type.id === 'g35').valeurStock, 180000);
  // 9 bonbonnes pour 888 000, sorties une à une : exactement 888 000 au total
  const e = Depenses.normaliser({});
  e.depenses.push(Depenses.normaliserDepense({ date: '2026-05-01', categorie: 'gaz', montant: 888000, gaz: { typeId: 'g12', nombre: 9 } }));
  for (let i = 0; i < 9; i++) e.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', 'g12', '2026-05-0' + (i + 1), 1, 'C'));
  assert.equal(Depenses.consommationGaz(e, '', '').find((x) => x.type.id === 'g12').cout, 888000);
  // Sortie plus grande que le stock : signalée comme stock négatif
  e.gaz.mouvements.push(Depenses.nouveauMouvement('consommation', 'g12', '2026-05-20', 2, 'C'));
  const g12 = Depenses.stockGaz(e, '2026-05-31').find((x) => x.type.id === 'g12');
  assert.equal(g12.stock, -2);
  assert.equal(g12.negatif, true);
  assert.equal(g12.valeurStock, 0);
});

test('charges mensuelles : mois de départ, mois oubliés rattrapés, dépense supprimée recréée', () => {
  const d = Depenses.normaliser({
    recurrentes: [
      { id: 'r1', libelle: 'Loyer dépôt', categorie: 'loyer', montant: 400000, jour: 5, depuis: '2026-10' },
      { id: 'r2', libelle: 'Internet', categorie: 'telephone', montant: 89000, jour: 10 }, // sans mois de départ
      { id: 'r3', libelle: 'Assurance', categorie: 'assurance', montant: 50000, jour: 1, depuis: '2027-02' } // pas encore
    ]
  });
  assert.equal(d.recurrentes[1].depuis, '');
  const manquants = Depenses.moisACreer(d, '2026-12');
  assert.deepEqual(manquants.map((m) => [m.periode, m.charges.map((r) => r.id)]),
    [['2026-10', ['r1']], ['2026-11', ['r1']], ['2026-12', ['r1', 'r2']]]);
  manquants.forEach((m) => Depenses.genererCharges(d, m.periode, m.charges.map((r) => r.id)));
  assert.equal(d.depenses.length, 4);
  assert.equal(Depenses.genererCharges(d, '2026-12'), 0, 'pas de doublon');
  assert.deepEqual(Depenses.moisACreer(d, '2026-12'), []);
  // La dépense de novembre est supprimée : elle redevient « à créer »
  d.depenses = d.depenses.filter((x) => x.date !== '2026-11-05');
  assert.deepEqual(Depenses.moisACreer(d, '2026-12').map((m) => m.periode), ['2026-11']);
  // Au plus 12 mois en arrière
  const ancienne = Depenses.normaliser({ recurrentes: [{ id: 'r9', libelle: 'Loyer', montant: 1000, jour: 1, depuis: '2020-01' }] });
  const liste = Depenses.moisACreer(ancienne, '2026-12');
  assert.equal(liste.length, 12);
  assert.equal(liste[0].periode, '2026-01');
});

test('quantité 0 : le montant saisi compte ; liste de bonbonnes vidée gardée vide', () => {
  assert.equal(Depenses.montantDepense({ quantite: 0, prixUnitaire: 85000, montant: 120000 }), 120000);
  assert.equal(Depenses.normaliserDepense({ quantite: 0, prixUnitaire: 85000, montant: 120000 }).montant, 120000);
  assert.deepEqual(Depenses.normaliser({ gaz: { types: [] } }).gaz.types, []);
  assert.equal(Depenses.normaliser({ gaz: {} }).gaz.types.length, 2, 'types par défaut au premier lancement');
});
