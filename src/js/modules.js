/*
 * modules.js — navigation entre les modules : Factures et devis, Salaires, Dépenses et gaz, Bilan.
 * Chaque module s'inscrit avec Modules.inscrire(nom, { activer() }) ; activer() est appelé
 * à chaque fois que l'on ouvre son onglet (pour se remettre à jour).
 *
 * Objet global : `Modules`.
 */
(function (racine) {
  'use strict';

  const { $, $$ } = racine.UI;
  const inscrits = {};
  let actif = 'documents';

  function afficher(module) {
    actif = module;
    document.documentElement.dataset.module = module;
    $$('.barre-modules [data-module]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.module === module)));
    const documents = module === 'documents';
    $('.barre-outils').hidden = !documents;
    $('#zone-travail').hidden = !documents;
    $('#etat-document').hidden = !documents;
    $$('.vue-module').forEach((v) => { v.hidden = v.id !== 'vue-' + module; });
    if (inscrits[module] && inscrits[module].activer) inscrits[module].activer();
  }

  function demarrer() {
    $$('.barre-modules [data-module]').forEach((b) => b.addEventListener('click', () => afficher(b.dataset.module)));
    // Ctrl+1 … Ctrl+4 : changer de module
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || $('dialog[open]')) return;
      const ordre = ['documents', 'salaires', 'depenses', 'bilan'];
      const i = ['1', '2', '3', '4'].indexOf(e.key);
      if (i < 0) return;
      e.preventDefault();
      afficher(ordre[i]);
    });
  }

  racine.Modules = {
    inscrire(nom, module) { inscrits[nom] = module; },
    afficher,
    actif: () => actif,
    demarrer
  };
})(window);
