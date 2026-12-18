/*
 * autotest-gestion.js — autotest des modules de gestion (npm run selftest uniquement) :
 * salaires (employés, avances déduites, paie validée, bulletins PDF), dépenses et bonbonnes de gaz
 * (achat, sortie chantier, alerte de stock, coût par chantier, charges mensuelles), tableau de bord.
 * Les saisies se font par VRAIE frappe au clavier (selftest:taper), comme un utilisateur.
 *
 * Objet global : `AutotestGestion` (appelé par l'autotest d'app.js).
 */
(function (racine) {
  'use strict';

  const { $, $$ } = racine.UI;
  const api = racine.devisPro;

  async function lancer(o) {
    const { verifier, egal, attendre, deuxImages, texte, taper } = o;
    const espaces = (t) => String(t).replace(/[\u00A0\u202F]/g, ' ');
    const fmt = (n) => espaces(Calc.formaterMontant(n));
    const ouvert = () => !!($('#modale-formulaire') && $('#modale-formulaire').open);
    const champ = (cle) => $('#formulaire-' + cle);
    const remplir = async (cle, valeur) => {
      const c = champ(cle);
      c.focus();
      if (c.select) c.select();
      await taper(valeur);
    };
    const choisir = (cle, valeur) => {
      const c = champ(cle);
      c.value = valeur;
      c.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const ouvrir = async (selecteur) => {
      $(selecteur).click();
      return attendre(ouvert);
    };
    const enregistrer = async () => {
      $('#formulaire-valider').click();
      const ferme = await attendre(() => !ouvert());
      await deuxImages();
      if (!ferme) {
        const erreur = $('#modale-formulaire .erreur-formulaire');
        verifier('Formulaire validé', false, erreur ? erreur.textContent : 'resté ouvert');
        $('#modale-formulaire').close();
      }
      return ferme;
    };
    const periode = Paie.periodeDe(UI.aujourdhui());

    // ================================================================== Salaires
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ctrlKey: true, bubbles: true }));
    await deuxImages();
    egal('Ctrl+2 ouvre les salaires', Modules.actif(), 'salaires');
    verifier('Module Salaires affiché (page du document masquée)', !$('#vue-salaires').hidden && $('#zone-travail').hidden && $('.barre-outils').hidden,
      'vue masquée ou page visible');
    verifier('Salaires : invitation à ajouter un employé', /Aucun employé/.test(texte($('#vue-salaires'))), texte($('#vue-salaires')).slice(0, 120));

    verifier('Formulaire « Nouvel employé » ouvert', await ouvrir('#sal-nouvel-employe'), 'pas ouvert');
    await remplir('nom', 'RAKOTO Jean');
    egal('Frappe dans le formulaire : nom complet', champ('nom').value, 'RAKOTO Jean');
    verifier('Frappe dans le formulaire : le curseur reste dans le champ', document.activeElement === champ('nom'), 'focus perdu');
    await remplir('poste', 'Étancheur');
    await remplir('salaireBase', '400000');
    await enregistrer();

    await ouvrir('#sal-nouvel-employe');
    await remplir('nom', 'RABE Paul');
    choisir('type', 'journalier');
    verifier('Employé journalier : champ « salaire par jour » affiché', !champ('tauxJournalier').closest('.champ-formulaire').hidden
      && champ('salaireBase').closest('.champ-formulaire').hidden, 'champs conditionnels');
    await remplir('tauxJournalier', '15000');
    await enregistrer();
    const employes = Gestion.salaires.employes;
    egal('Deux employés enregistrés', employes.length, 2);
    const rakoto = employes.find((e) => e.nom === 'RAKOTO Jean');
    const rabe = employes.find((e) => e.nom === 'RABE Paul');
    verifier('Employés : salaires lus', rakoto && rakoto.salaireBase === 400000 && rabe && rabe.type === 'journalier' && rabe.tauxJournalier === 15000,
      JSON.stringify(employes));

    // Avances : une normale, une plus grosse que le salaire (le reste est reporté)
    await ouvrir('#sal-nouvelle-avance');
    choisir('employeId', rakoto.id);
    await remplir('montant', '100000');
    await remplir('motif', 'Frais médicaux');
    verifier('Avance : aperçu du reste à déduire', /100 000\s*Ar à déduire pour RAKOTO Jean/.test(texte(champ('apres'))), texte(champ('apres')));
    await enregistrer();
    await ouvrir('#sal-nouvelle-avance');
    choisir('employeId', rabe.id);
    await remplir('montant', '350000');
    await enregistrer();
    egal('Deux avances enregistrées', Gestion.salaires.avances.length, 2);

    // Saisie dans le tableau de paie (frappe réelle) : absences, prime, jours travaillés
    const lignePaie = (id) => $('#table-paie tr[data-id="' + id + '"]');
    const cellule = (id, n) => texte(lignePaie(id).children[n]);
    const absences = $('[data-saisie="absences"]', lignePaie(rakoto.id));
    absences.focus();
    await taper('2');
    await deuxImages();
    verifier('Paie : le curseur reste dans la case pendant la frappe', document.activeElement === absences
      && absences === $('[data-saisie="absences"]', lignePaie(rakoto.id)), 'case recréée ou focus perdu');
    const primes = $('[data-saisie="primes"]', lignePaie(rakoto.id));
    primes.focus();
    await taper('20000');
    const jours = $('[data-saisie="jours"]', lignePaie(rabe.id));
    jours.focus();
    await taper('20');
    await deuxImages();
    // RAKOTO : 400 000 − 400 000 × 2/26 (30 769) + 20 000 = 389 231 ; avance 100 000 → 289 231
    egal('Paie mensuelle : brut (absences au prorata + prime)', cellule(rakoto.id, 5), '389 231');
    egal('Paie mensuelle : avance déduite', cellule(rakoto.id, 7), '−100 000');
    egal('Paie mensuelle : net à payer', cellule(rakoto.id, 8), '289 231');
    // RABE : 20 j × 15 000 = 300 000 ; avance 350 000 → 300 000 déduits, 50 000 reportés, net 0
    egal('Paie journalière : brut', cellule(rabe.id, 5), '300 000');
    egal('Paie journalière : net jamais négatif', cellule(rabe.id, 8), '0');
    verifier('Paie journalière : reste de l’avance reporté', /50 000 reportés/.test(espaces(lignePaie(rabe.id).children[7].title)), lignePaie(rabe.id).children[7].title);
    egal('Paie : total net', texte($('#table-paie tfoot td.fort')), '289 231');
    verifier('Paie : carte « Net à payer »', /289 231/.test(texte($('#sal-cartes'))), texte($('#sal-cartes')));

    verifier('Paie : « Payé » impossible avant la validation du mois', $('input.paye', lignePaie(rakoto.id)).disabled, 'case active');

    await api.selftest.repondre(0); // « Valider »
    $('#sal-valider').click();
    await attendre(() => Paie.calculerPaie(Gestion.salaires, periode).validee);
    await deuxImages();
    verifier('Paie validée', Paie.calculerPaie(Gestion.salaires, periode).validee && !!$('#sal-rouvrir'), 'non validée');
    const avanceRabe = Gestion.salaires.avances.find((a) => a.employeId === rabe.id);
    verifier('Validation : déductions d’avance inscrites', avanceRabe.deductions.length === 1 && avanceRabe.deductions[0].montant === 300000,
      JSON.stringify(avanceRabe.deductions));
    verifier('Paie validée : cases figées', $$('#table-paie input.saisie').every((c) => c.disabled), 'cases encore modifiables');
    const paye = $('input.paye', lignePaie(rakoto.id));
    verifier('Paie validée : « Payé » disponible', !paye.disabled, 'case désactivée');
    paye.click();
    await deuxImages();
    const paiementRakoto = Paie.paieDuMois(Gestion.salaires, periode).paiements[rakoto.id];
    verifier('Paie : salaire marqué payé (montant remis gardé)', paiementRakoto.paye === true && paiementRakoto.montant === 289231,
      JSON.stringify(paiementRakoto));
    const suivant = Paie.calculerPaie(Gestion.salaires, Paie.decalerPeriode(periode, 1));
    const rakotoSuivant = suivant.lignes.find((l) => l.employe.id === rakoto.id);
    egal('Mois suivant : avance soldée non redéduite', rakotoSuivant.bulletin.totalAvances, 0);
    egal('Mois suivant : reste de l’avance de RABE', Paie.avancesEnCours(Gestion.salaires)[rabe.id], 50000);

    await api.selftest.ecran('ecran-salaires');
    const bulletins = await UISalaires.imprimerBulletins(null, 'selftest');
    egal('Bulletins de paie : une page par employé', bulletins && bulletins.pages, 2);
    const etatSalaires = await UI.imprimerRapport(UISalaires.etatRapport(), 'rapport-salaires', 'selftest');
    egal('État des salaires : une page', etatSalaires && etatSalaires.pages, 1);

    // ================================================================== Dépenses et gaz
    $('.barre-modules [data-module="depenses"]').click();
    await deuxImages();
    egal('Onglet « Dépenses et gaz »', Modules.actif(), 'depenses');

    await ouvrir('#dep-achat-gaz');
    choisir('typeId', 'g35');
    await remplir('nombre', '6');
    await remplir('prix', '180000');
    verifier('Achat de gaz : total calculé', /1 080 000/.test(texte(champ('total'))), texte(champ('total')));
    await enregistrer();
    await ouvrir('#dep-sortie-gaz');
    choisir('typeId', 'g35');
    await remplir('nombre', '5');
    await remplir('chantier', 'Villa Ivandry');
    verifier('Sortie de gaz : stock restant annoncé', /^1 bonbonne\(s\)/.test(texte(champ('apres'))), texte(champ('apres')));
    await enregistrer();
    // Sortie plus grande que le stock (1 restante) : refusée, avec un conseil
    await ouvrir('#dep-sortie-gaz');
    choisir('typeId', 'g35');
    await remplir('nombre', '3');
    await remplir('chantier', 'Villa Ivandry');
    $('#formulaire-valider').click();
    await deuxImages();
    const erreurSortie = $('#modale-formulaire .erreur-formulaire');
    verifier('Sortie de gaz au-delà du stock refusée', ouvert() && erreurSortie && /Stock insuffisant : 1 /.test(texte(erreurSortie)),
      erreurSortie ? texte(erreurSortie) : 'formulaire fermé');
    $('#modale-formulaire').close();
    await deuxImages();
    egal('Sortie refusée : aucun mouvement ajouté', Gestion.depenses.gaz.mouvements.length, 1);

    await ouvrir('#dep-nouvelle');
    choisir('categorie', 'materiaux');
    await remplir('libelle', 'Membrane SBS 4 mm');
    await remplir('chantier', 'Villa Ivandry');
    await remplir('quantite', '10');
    await remplir('prixUnitaire', '85000');
    verifier('Dépense : montant = quantité × prix', /850 000/.test(texte(champ('total'))), texte(champ('total')));
    await enregistrer();
    await ouvrir('#dep-nouvelle');
    choisir('categorie', 'carburant');
    await remplir('libelle', 'Gasoil camionnette');
    await remplir('montant', '120000');
    choisir('mode', 'credit');
    await enregistrer();
    egal('Trois dépenses enregistrées', Gestion.depenses.depenses.length, 3);

    UIDepenses.etat.onglet = 'depenses';
    UIDepenses.rendre();
    const recherche = $('#vue-depenses .recherche');
    recherche.focus();
    await taper('membrane');
    await deuxImages();
    egal('Recherche dans les dépenses', $$('#table-depenses tbody tr').filter((tr) => !tr.hidden).length, 1);
    await api.selftest.ecran('ecran-depenses');
    verifier('Répartition par catégorie', $$('#dep-categories .barre').length === 3, $$('#dep-categories .barre').length);

    UIDepenses.etat.onglet = 'gaz';
    UIDepenses.rendre();
    const carteGaz = $('#gaz-stocks [data-type="g35"]');
    verifier('Gaz : stock de 1 bonbonne de 35 kg', /1 en stock/.test(texte(carteGaz)), texte(carteGaz));
    verifier('Gaz : alerte de stock bas', carteGaz.classList.contains('alerte'), 'pas d’alerte');
    verifier('Gaz : pas d’alerte pour un type jamais utilisé', !$('#gaz-stocks [data-type="g12"]').classList.contains('alerte'), 'alerte inutile');
    // 5 bonbonnes sorties aujourd'hui, rythme mesuré sur 7 jours au moins → 1 restante ≈ 1 jour
    verifier('Gaz : autonomie estimée', /autonomie ≈ 1 jour(?!s)/.test(texte(carteGaz)), texte(carteGaz));

    await api.selftest.ecran('ecran-gaz');
    UIDepenses.etat.onglet = 'chantiers';
    UIDepenses.rendre();
    // 850 000 de membrane + 5 bonbonnes × 180 000 = 1 750 000
    verifier('Coût du chantier (dépenses + gaz consommé)', /Villa Ivandry\s*850 000 \(1\)\s*5\s*900 000\s*1 750 000/.test(texte($('#table-chantiers tbody tr'))),
      texte($('#table-chantiers tbody tr')));

    UIDepenses.etat.onglet = 'charges';
    UIDepenses.rendre();
    await ouvrir('#dep-nouvelle-charge');
    await remplir('libelle', 'Loyer du dépôt');
    await remplir('montant', '300000');
    await enregistrer();
    $('#dep-creer-charges').click();
    await deuxImages();
    egal('Charges du mois créées', Gestion.depenses.depenses.filter((d) => d.recurrenteId).length, 1);
    verifier('Charges du mois : pas de doublon possible', $('#dep-creer-charges').disabled, 'bouton encore actif');
    const rapportDepenses = await UI.imprimerRapport(UIDepenses.rapportDepenses(), 'rapport-depenses', 'selftest');
    verifier('Rapport des dépenses exporté', rapportDepenses && rapportDepenses.pages >= 1, JSON.stringify(rapportDepenses));

    // ================================================================== Tableau de bord
    Modules.afficher('bilan');
    await UIBilan.chargement();
    await deuxImages();
    // 1 080 000 (gaz) + 850 000 + 120 000 + 300 000 (loyer) = 2 350 000
    verifier('Bilan : dépenses du mois', /2 350 000/.test(texte($('#bilan-depenses'))), texte($('#bilan-depenses')));
    verifier('Bilan : dont à crédit', /120 000\s*Ar à crédit/.test(texte($('#bilan-depenses'))), texte($('#bilan-depenses')));
    verifier('Bilan : salaires du mois', /689 231/.test(texte($('#bilan-salaires'))), texte($('#bilan-salaires')));
    const alertes = texte($('#bilan-alertes'));
    verifier('Bilan : alerte gaz', /Bonbonne 35 kg : plus que 1 en stock/.test(alertes), alertes);
    verifier('Bilan : alerte avances en cours', /Avances sur salaire encore à déduire : 50 000/.test(alertes), alertes);
    verifier('Bilan : alerte dépenses à crédit', /à payer aux fournisseurs : 120 000/.test(alertes), alertes);
    egal('Bilan : graphique des 12 mois', $$('#bilan-graphique > g').length, 17); // 5 graduations + 12 mois
    const r = Bilan.calculer({ documents: await Stockage.lister(), salaires: Gestion.salaires, depenses: Gestion.depenses,
      debut: periode + '-01', fin: Paie.finPeriode(periode), aujourdhui: UI.aujourdhui() });
    verifier('Bilan : résultat = CA − charges', r.resultat === r.ventes.ht - 2350000 - 689231
      && texte($('#bilan-resultat .valeur-carte')) === fmt(r.resultat) + ' Ar', texte($('#bilan-resultat')) + ' / ' + r.resultat);
    const rapportBilan = await UI.imprimerRapport(UIBilan.rapport(), 'rapport-bilan', 'selftest');
    verifier('Rapport du bilan exporté', rapportBilan && rapportBilan.pages >= 1, JSON.stringify(rapportBilan));
    verifier('Capture du tableau de bord', await api.selftest.ecran('ecran-bilan'), 'pas de capture');

    // Enregistrement automatique sur le disque
    await Gestion.enregistrerTout();
    const surDisque = (await api.lireGestion('salaires')).donnees;
    const depensesDisque = (await api.lireGestion('depenses')).donnees;
    verifier('Salaires enregistrés automatiquement', surDisque && surDisque.employes && surDisque.employes.length === 2, JSON.stringify(surDisque).slice(0, 200));
    verifier('Dépenses enregistrées automatiquement', depensesDisque && depensesDisque.depenses && depensesDisque.depenses.length === 4,
      JSON.stringify(depensesDisque).slice(0, 200));
  }

  racine.AutotestGestion = { lancer };
})(window);
