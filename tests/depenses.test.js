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
  assert.equal(g35.coutMoyen, 97000); // (950 000 + 505 000) / 15
  assert.equal(g35.valeurStock, 679000);
  assert.equal(g35.consommation30j, 7);
  assert.equal(g35.autonomieJours, 30); // 7 bonbonnes à 7 par 30 jours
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
  assert.equal(epp.coutGaz, 388000);
  assert.equal(epp.total, 2238000);
  const villa = liste.find((c) => c.chantier === 'Villa Ivandry');
  assert.equal(villa.bonbonnes, 3);
  assert.equal(villa.depenses, 0);
  assert.equal(liste[0], epp, 'du plus coûteux au moins coûteux');
  assert.deepEqual(Depenses.consommationGaz(d, '2026-12-01', '2026-12-31').map((c) => [c.type.id, c.nombre, c.cout]),
    [['g12', 0, 0], ['g35', 7, 679000]]);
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
