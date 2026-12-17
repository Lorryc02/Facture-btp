// Tests de l'état du document (node --test)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Etat = require('../src/js/state.js');
const Calc = require('../src/js/calc.js');

test('ancienne « avance » convertie en acompte déduit', () => {
  const doc = Etat.normaliser({ type: 'facture', avance: { mode: 'montant', montant: '300 000' } });
  assert.deepEqual(doc.acomptes, [{ libelle: '', mode: 'montant', pourcent: 0, montant: 300000, deduit: true }]);
  assert.deepEqual(Etat.normaliser({ avance: { mode: 'pourcent', pourcent: 0 } }).acomptes, []);
  assert.deepEqual(Etat.normaliser({ acomptes: null }).acomptes, []);
});

test('Mobile Money retiré des documents', () => {
  const doc = Etat.normaliser({ paiement: { mobileMoney: { actif: true, numero: '034' }, especes: true } });
  assert.equal(doc.paiement.mobileMoney, undefined);
  assert.equal(doc.paiement.especes, true);
});

test('« Nouveau » : un acompte saisi en Ar est repris en pourcentage, déductions remises à zéro', () => {
  const precedent = {
    type: 'facture',
    lignes: [{ quantite: 1, prixUnitaire: 1000000 }],
    tva: { active: false },
    acomptes: [
      { mode: 'montant', montant: 300000, libelle: 'Commande', deduit: true },
      { mode: 'pourcent', pourcent: 70, libelle: 'Fin', deduit: true }
    ]
  };
  const repris = Etat.echeancierPourNouveau(precedent.acomptes, 'facture', Calc.calculerTotaux(precedent));
  assert.deepEqual(repris.map((a) => [a.mode, a.pourcent, a.montant, a.deduit, a.libelle]),
    [['pourcent', 30, 0, true, 'Commande'], ['pourcent', 70, 0, false, 'Fin']]);
  assert.deepEqual(Etat.echeancierPourNouveau(precedent.acomptes, 'devis', Calc.calculerTotaux(precedent)).map((a) => a.deduit),
    [false, false]);
});

test('facture suivante : l’acompte suivant est déduit en plus', () => {
  const ech = Etat.echeancierType('facture');
  assert.deepEqual(ech.map((a) => a.deduit), [true, false, false]);
  assert.deepEqual(Etat.deductionSuivante(ech).map((a) => a.deduit), [true, true, false]);
  assert.deepEqual(Etat.deductionSuivante(Etat.deductionSuivante(ech)).map((a) => a.deduit), [true, true, true]);
  assert.deepEqual(Etat.deductionPremiereFacture(Etat.echeancierType('devis')).map((a) => a.deduit), [true, false, false]);
});

test('statut payé et origine normalisés', () => {
  const doc = Etat.normaliser({ payee: true, payeeLe: '2026-10-21', origine: { id: 'doc-abc', type: 'devis', numero: '3 /ERZ/ DEVIS /26' } });
  assert.equal(doc.payee, true);
  assert.equal(doc.payeeLe, '2026-10-21');
  assert.deepEqual(doc.origine, { id: 'doc-abc', type: 'devis', numero: '3 /ERZ/ DEVIS /26' });
  assert.equal(Etat.normaliser({ origine: { id: '../x' } }).origine, null);
  assert.equal(Etat.normaliser({}).payee, false);
});

test('magasin : enregistrement d’une version précise et synchronisation sans « modifié »', () => {
  const m = Etat.creerMagasin();
  m.remplacer(Etat.documentVierge(), true);
  const envoye = Etat.cloner(m.doc);
  m.modifier((d) => { d.objet = 'tapé pendant l’enregistrement'; });
  m.marquerEnregistre(envoye);
  assert.equal(m.estModifie(), true, 'la frappe pendant l’enregistrement reste non enregistrée');
  m.marquerEnregistre();
  m.synchroniser((d) => { d.payee = true; });
  assert.equal(m.estModifie(), false);
});

test('remise et option des modalités normalisées (anciens documents compris)', () => {
  const ancien = Etat.normaliser({ type: 'facture' });
  assert.deepEqual(ancien.remise, { active: false, taux: 0 });
  assert.equal(ancien.afficherModalites, true);
  const doc = Etat.normaliser({ remise: { active: true, taux: '12,5' }, afficherModalites: false });
  assert.deepEqual(doc.remise, { active: true, taux: 12.5 });
  assert.equal(doc.afficherModalites, false);
  assert.equal(Etat.normaliser({ remise: { active: true, taux: 250 } }).remise.taux, 100);
});

test('document modifiable : textes, colonnes ajoutées, titres de section, textes libres', () => {
  const doc = Etat.normaliser({
    libelles: { reste: 'NET À PAYER', inconnu: 'x', acompte: 42 },
    colonnes: [{ id: 'c1', titre: 'LOT', largeur: 50 }, { id: 'c1', titre: 'doublon' }, { id: '../x' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
    masquer: { unite: true },
    lignes: [{ type: 'titre', designation: 'LOT 1' }, { designation: 'Membrane', extra: { c1: 'Terrasse', mal: 'x', c2: 5 } }],
    introduction: 'Suite à votre demande',
    remarque: 'Garantie 10 ans'
  });
  assert.deepEqual(doc.libelles, { reste: 'NET À PAYER' });
  assert.equal(Etat.libelle(doc, 'reste'), 'NET À PAYER');
  assert.equal(Etat.libelle(doc, 'ttc'), 'MONTANT TOTAL TTC');
  assert.deepEqual(doc.colonnes.map((c) => [c.id, c.largeur]), [['c1', 30], ['c2', 12], ['c3', 12]]);
  assert.deepEqual(doc.masquer, { num: false, unite: true });
  assert.equal(doc.lignes[0].type, 'titre');
  assert.equal(doc.lignes[1].type, 'article');
  assert.deepEqual(doc.lignes[1].extra, { c1: 'Terrasse' });
  assert.equal(doc.introduction, 'Suite à votre demande');
  assert.equal(doc.remarque, 'Garantie 10 ans');
  assert.equal(Etat.nouvelleColonne(doc).id, 'c4');
  // Un texte vidé volontairement reste vide (il n'est pas remplacé par celui d'origine)
  assert.equal(Etat.libelle(Etat.normaliser({ libelles: { objet: '' } }), 'objet'), '');
  // Ancien document : valeurs par défaut
  const ancien = Etat.normaliser({ lignes: [{ designation: 'x' }] });
  assert.deepEqual(ancien.colonnes, []);
  assert.deepEqual(ancien.libelles, {});
  assert.equal(ancien.lignes[0].type, 'article');
});
