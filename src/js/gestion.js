/*
 * gestion.js — données de gestion (salaires, dépenses et gaz) : chargées au démarrage,
 * enregistrées AUTOMATIQUEMENT peu après chaque modification (pas de bouton « Enregistrer »),
 * dans userData/gestion/salaires.json et userData/gestion/depenses.json.
 * Le processus principal garde aussi une copie de sécurité par jour (gestion/copies/).
 *
 * Objet global : `Gestion`.
 */
(function (racine) {
  'use strict';

  const api = racine.devisPro;
  const DELAI = 600; // ms entre la dernière modification et l'enregistrement
  const normaliseurs = { salaires: (d) => Paie.normaliser(d), depenses: (d) => Depenses.normaliser(d) };
  const donnees = { salaires: Paie.normaliser({}), depenses: Depenses.normaliser({}) };
  const minuteries = {};
  const enCours = {};
  const abonnes = new Set();

  async function ecrire(nom) {
    clearTimeout(minuteries[nom]);
    minuteries[nom] = null;
    enCours[nom] = api.ecrireGestion(nom, donnees[nom]).catch((erreur) => {
      UI.notifier('Enregistrement des ' + (nom === 'salaires' ? 'salaires' : 'dépenses') + ' impossible : ' + erreur.message, 'erreur');
    });
    await enCours[nom];
  }

  const Gestion = {
    async charger() {
      for (const nom of Object.keys(donnees)) {
        try {
          donnees[nom] = normaliseurs[nom](await api.lireGestion(nom));
        } catch (erreur) {
          console.error('Données ' + nom + ' illisibles', erreur);
        }
      }
    },

    get salaires() { return donnees.salaires; },
    get depenses() { return donnees.depenses; },

    /** Modifie un jeu de données puis l'enregistre automatiquement. */
    modifier(nom, mutateur) {
      mutateur(donnees[nom]);
      clearTimeout(minuteries[nom]);
      minuteries[nom] = setTimeout(() => ecrire(nom), DELAI);
      abonnes.forEach((fn) => fn(nom));
    },

    /** Écrit tout de suite ce qui attend (fermeture de la fenêtre, autotest). */
    async enregistrerTout() {
      for (const nom of Object.keys(donnees)) {
        if (minuteries[nom]) await ecrire(nom);
        else if (enCours[nom]) await enCours[nom];
      }
    },

    abonner(fn) {
      abonnes.add(fn);
    }
  };

  racine.Gestion = Gestion;
})(window);
