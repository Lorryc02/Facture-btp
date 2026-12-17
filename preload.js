/*
 * preload.js — pont sécurisé entre l'interface et le processus principal.
 * contextIsolation est activé et nodeIntegration désactivé : l'interface n'a accès
 * qu'aux fonctions listées ici, via l'objet global `window.devisPro`.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const appeler = (canal, ...args) => ipcRenderer.invoke(canal, ...args);

contextBridge.exposeInMainWorld('devisPro', {
  // Documents enregistrés (userData/documents/*.json)
  listerDocuments: () => appeler('docs:lister'),
  lireDocument: (id) => appeler('docs:lire', id),
  enregistrerDocument: (doc) => appeler('docs:enregistrer', doc),
  supprimerDocument: (id) => appeler('docs:supprimer', id),
  marquerPayee: (id, payee) => appeler('docs:marquerPayee', id, payee),

  // Brouillon automatique (userData/brouillon.json)
  lireBrouillon: () => appeler('brouillon:lire'),
  ecrireBrouillon: (brouillon) => appeler('brouillon:ecrire', brouillon),

  // Données de gestion : salaires, dépenses et gaz (userData/gestion/*.json)
  lireGestion: (nom) => appeler('gestion:lire', nom),
  ecrireGestion: (nom, donnees) => appeler('gestion:ecrire', nom, donnees),
  exporterSauvegarde: () => appeler('sauvegarde:exporter'),

  // Réglages (userData/settings.json)
  lireReglages: () => appeler('reglages:lire'),
  ecrireReglages: (reglages) => appeler('reglages:ecrire', reglages),

  // Signature (userData/signature.png)
  lireSignature: () => appeler('signature:lire'),
  ecrireSignature: (dataUrl) => appeler('signature:ecrire', dataUrl),
  supprimerSignature: () => appeler('signature:supprimer'),

  // Sorties
  exporterPdf: (nomFichier) => appeler('pdf:exporter', nomFichier),
  ouvrirFichier: (chemin) => appeler('fichier:ouvrir', chemin),
  exporterCsv: (nomFichier, contenu) => appeler('fichier:exporterCsv', nomFichier, contenu),
  imprimer: () => appeler('imprimer'),

  // Boîte de dialogue native (boutons en français)
  question: (options) => appeler('dialogue:question', options),

  // Fermeture de la fenêtre (avertissement si modifications non enregistrées)
  surDemandeFermeture: (rappel) => {
    ipcRenderer.removeAllListeners('app:demande-fermeture');
    ipcRenderer.on('app:demande-fermeture', () => rappel());
  },
  accuserFermeture: () => appeler('app:fermeture-recue'),
  fermer: () => appeler('app:fermer'),

  // Autotest (npm run selftest)
  selftest: {
    infos: () => appeler('selftest:infos'),
    exporter: (nomFichier) => appeler('selftest:exporter', nomFichier),
    taper: (texte) => appeler('selftest:taper', texte),
    repondre: (choix) => appeler('selftest:repondre', choix),
    ecran: (nom) => appeler('selftest:ecran', nom),
    terminer: (rapport) => appeler('selftest:terminer', rapport)
  }
});
