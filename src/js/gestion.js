/*
 * gestion.js — données de gestion (salaires, dépenses et gaz) : chargées au démarrage,
 * enregistrées AUTOMATIQUEMENT peu après chaque modification (pas de bouton « Enregistrer »),
 * dans userData/gestion/salaires.json et userData/gestion/depenses.json.
 * Le processus principal garde aussi une copie de sécurité par jour (gestion/copies/) ;
 * un fichier abîmé est mis de côté et la dernière copie lisible est rechargée.
 *
 * Objet global : `Gestion`.
 */
(function (racine) {
  'use strict';

  const api = racine.devisPro;
  const DELAI = 600; // ms entre la dernière modification et l'enregistrement
  const NOMS = { salaires: 'salaires', depenses: 'dépenses et gaz' };
  const normaliseurs = { salaires: (d) => Paie.normaliser(d), depenses: (d) => Depenses.normaliser(d) };
  const donnees = { salaires: Paie.normaliser({}), depenses: Depenses.normaliser({}) };
  const minuteries = {};
  const enCours = {};
  // Données qui n'ont pas pu être lues : on n'écrit RIEN pour ne pas écraser le fichier existant
  const bloquees = {};
  const abonnes = new Set();

  /** Enregistre un jeu de données ; les écritures d'un même fichier passent l'une après l'autre. */
  function ecrire(nom) {
    clearTimeout(minuteries[nom]);
    minuteries[nom] = null;
    if (bloquees[nom]) {
      UI.notifier('Les ' + NOMS[nom] + ' ne sont pas enregistrées : le fichier n’a pas pu être lu au démarrage ('
        + bloquees[nom] + '). Fermez puis rouvrez DevisPro.', 'erreur');
      return Promise.resolve();
    }
    const precedent = enCours[nom] || Promise.resolve();
    const tache = precedent.then(() => api.ecrireGestion(nom, donnees[nom])).catch((erreur) => {
      UI.notifier('Enregistrement des ' + NOMS[nom] + ' impossible : ' + erreur.message, 'erreur');
    });
    enCours[nom] = tache;
    tache.then(() => { if (enCours[nom] === tache) enCours[nom] = null; });
    return tache;
  }

  const Gestion = {
    async charger() {
      for (const nom of Object.keys(donnees)) {
        try {
          const lu = await api.lireGestion(nom);
          donnees[nom] = normaliseurs[nom](lu && lu.donnees);
          if (lu && lu.misDeCote) {
            const fichier = String(lu.misDeCote).split(/[\\/]/).pop();
            UI.notifier('Le fichier des ' + NOMS[nom] + ' était abîmé : il a été mis de côté (' + fichier + ') et '
              + (lu.restaure ? 'la copie de sécurité du ' + UI.dateCourte(lu.restaure) + ' a été rechargée.' : 'aucune copie de sécurité n’a été trouvée.'),
            'erreur');
          }
        } catch (erreur) {
          bloquees[nom] = erreur.message;
          console.error('Données ' + nom + ' illisibles', erreur);
          UI.notifier('Les ' + NOMS[nom] + ' n’ont pas pu être lues (' + erreur.message + ') : rien ne sera enregistré pour ne pas les écraser. Fermez puis rouvrez DevisPro.', 'erreur');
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
