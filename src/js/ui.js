/*
 * ui.js — petites briques d'interface partagées par tous les modules :
 *  - h()           : création d'éléments DOM en une ligne (jamais de HTML en texte : pas d'injection) ;
 *  - notifier()    : notification en bas de la fenêtre ;
 *  - question()    : boîte de dialogue native (boutons en français) ;
 *  - formulaire()  : fenêtre de saisie générique (employé, avance, dépense…), renvoie une promesse ;
 *  - imprimerRapport() : imprime / exporte en PDF un rapport (bulletin de paie, état, bilan) ;
 *  - formats : montants en Ariary, dates.
 *
 * Objet global : `UI`.
 */
(function (racine) {
  'use strict';

  const api = racine.devisPro;
  const $ = (selecteur, base) => (base || document).querySelector(selecteur);
  const $$ = (selecteur, base) => Array.from((base || document).querySelectorAll(selecteur));

  /**
   * Crée un élément : h('button', { class: 'principal', on: { click: f } }, 'OK').
   * Attributs spéciaux : class, text, dataset, on, style ; les autres sont des propriétés
   * (type, value, title, disabled…) ou, s'ils contiennent un tiret, des attributs.
   */
  function h(balise, attributs, ...enfants) {
    const e = document.createElement(balise);
    Object.entries(attributs || {}).forEach(([cle, valeur]) => {
      if (valeur === undefined || valeur === null || valeur === false) return;
      if (cle === 'class') e.className = valeur;
      else if (cle === 'text') e.textContent = valeur;
      else if (cle === 'dataset') Object.assign(e.dataset, valeur);
      else if (cle === 'style') Object.assign(e.style, valeur);
      else if (cle === 'on') Object.entries(valeur).forEach(([evt, f]) => e.addEventListener(evt, f));
      else if (cle.includes('-')) e.setAttribute(cle, valeur === true ? '' : valeur);
      else e[cle] = valeur;
    });
    enfants.flat().forEach((enfant) => {
      if (enfant === null || enfant === undefined || enfant === false) return;
      e.append(enfant instanceof Node ? enfant : String(enfant));
    });
    return e;
  }

  // ---------------------------------------------------------------- Formats

  const montantAr = (n) => Calc.formaterMontant(n) + '\u00A0Ar';
  const pluriel = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);
  /** 2026-12-17 → 17/12/2026 */
  const dateCourte = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : '');
  const aujourdhui = () => Calc.dateIso(new Date());

  // ----------------------------------------------------------- Notifications

  let minuterie = null;

  /** Notification en bas de la fenêtre ; `bouton` = { libelle, action } facultatif. */
  function notifier(message, genre, bouton) {
    const n = $('#notification');
    n.className = 'notification ' + (genre || 'info');
    $('.texte', n).textContent = message;
    const b = $('.action', n);
    b.hidden = !bouton;
    b.onclick = null;
    if (bouton) {
      b.textContent = bouton.libelle;
      b.onclick = () => {
        n.hidden = true;
        bouton.action();
      };
    }
    n.hidden = false;
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { n.hidden = true; }, bouton ? 8000 : 4500);
  }

  /** Question native : renvoie l'index du bouton choisi. */
  function question(options) {
    return api.question(options);
  }

  /** Confirmation simple « Supprimer / Annuler » ; renvoie true si confirmé. */
  async function confirmer(message, detail, bouton) {
    const choix = await question({
      type: 'warning', message, detail, boutons: [bouton || 'Supprimer', 'Annuler'], defaut: 1, annuler: 1
    });
    return choix === 0;
  }

  // ---------------------------------------------------------- Formulaire générique

  let dialogueFormulaire = null;

  /** Valeur lue dans un champ selon son type. */
  function lireChamp(champ, element) {
    if (champ.type === 'case') return element.checked;
    const v = element.value;
    if (champ.type === 'montant') return v.trim() ? Calc.lireEntier(v) : 0;
    if (champ.type === 'nombre') return v.trim() ? Calc.lireDecimal(v) : 0;
    return v;
  }

  /** Valeur affichée dans un champ selon son type. */
  function ecrireChamp(champ, element, valeur) {
    if (champ.type === 'case') element.checked = !!valeur;
    else if (champ.type === 'montant') element.value = valeur ? Calc.formaterMontant(valeur) : '';
    else if (champ.type === 'nombre') element.value = valeur ? Calc.formaterPourcent(valeur) : '';
    else element.value = valeur === undefined || valeur === null ? '' : String(valeur);
  }

  /**
   * Fenêtre de saisie générique.
   * @param {object} o
   *   titre, aide, boutonValider, champs: [{ cle, libelle, type: 'texte'|'zone'|'montant'|'nombre'|'date'|'choix'|'case'|'calcule',
   *   options: [{ valeur, texte }], suggestions: [texte], aide, demi: bool, placeholder, calcul: (valeurs) => texte, visible: (valeurs) => bool }],
   *   valeurs (initiales), verifier: (valeurs) => message d'erreur ou '', autreBouton: { texte, classe, action: (valeurs) => true pour fermer }
   * @returns {Promise<object|null>} les valeurs saisies, ou null si annulé
   */
  function formulaire(o) {
    if (!dialogueFormulaire) {
      dialogueFormulaire = h('dialog', { class: 'modale large formulaire', id: 'modale-formulaire', 'aria-labelledby': 'titre-formulaire' });
      document.body.append(dialogueFormulaire);
    }
    const d = dialogueFormulaire;
    const elements = {};
    const valeursInitiales = o.valeurs || {};

    return new Promise((resoudre) => {
      let resultat = null;
      const lire = () => {
        const v = Object.assign({}, valeursInitiales);
        o.champs.forEach((c) => { if (elements[c.cle] && c.type !== 'calcule') v[c.cle] = lireChamp(c, elements[c.cle]); });
        return v;
      };
      // Champs calculés et champs conditionnels : mis à jour sans reconstruire les champs saisis
      const rafraichir = () => {
        const v = lire();
        o.champs.forEach((c) => {
          if (c.type === 'calcule' && elements[c.cle]) elements[c.cle].textContent = c.calcul(v);
          if (c.visible && elements[c.cle]) elements[c.cle].closest('.champ-formulaire').hidden = !c.visible(v);
        });
      };

      const grille = h('div', { class: 'grille-formulaire' });
      o.champs.forEach((c) => {
        let element;
        const id = 'formulaire-' + c.cle;
        if (c.type === 'zone') {
          element = h('textarea', { id, rows: c.lignes || 3, spellcheck: false, placeholder: c.placeholder || '' });
        } else if (c.type === 'choix') {
          element = h('select', { id }, (c.options || []).map((opt) => h('option', { value: opt.valeur, text: opt.texte })));
        } else if (c.type === 'case') {
          element = h('input', { id, type: 'checkbox' });
        } else if (c.type === 'calcule') {
          element = h('output', { id, class: 'valeur-calculee' });
        } else {
          element = h('input', {
            id,
            type: c.type === 'date' ? 'date' : 'text',
            autocomplete: 'off',
            spellcheck: false,
            placeholder: c.placeholder || '',
            inputMode: c.type === 'montant' ? 'numeric' : (c.type === 'nombre' ? 'decimal' : undefined)
          });
          if (c.suggestions && c.suggestions.length) {
            const liste = h('datalist', { id: id + '-liste' }, c.suggestions.map((s) => h('option', { value: s })));
            element.setAttribute('list', id + '-liste');
            grille.append(liste);
          }
        }
        element.dataset.cle = c.cle;
        elements[c.cle] = element;
        if (c.type !== 'calcule') ecrireChamp(c, element, valeursInitiales[c.cle]);
        const bloc = c.type === 'case'
          ? h('label', { class: 'champ-formulaire case-formulaire' + (c.demi ? ' demi' : '') }, element, ' ' + c.libelle)
          : h('label', { class: 'champ-formulaire' + (c.demi ? ' demi' : '') }, c.libelle,
            c.type === 'montant' ? h('span', { class: 'avec-unite' }, element, h('span', { text: 'Ar' })) : element);
        if (c.aide) bloc.append(h('small', { class: 'aide-champ', text: c.aide }));
        grille.append(bloc);
      });

      const erreur = h('p', { class: 'erreur-formulaire', hidden: true, role: 'alert' });
      const valider = () => {
        const v = lire();
        const message = o.verifier ? o.verifier(v) : '';
        if (message) {
          erreur.textContent = message;
          erreur.hidden = false;
          return;
        }
        resultat = v;
        d.close();
      };
      const pied = h('div', { class: 'modale-pied' });
      if (o.autreBouton) {
        pied.append(h('button', {
          type: 'button',
          class: o.autreBouton.classe || '',
          text: o.autreBouton.texte,
          on: { click: async () => { if (await o.autreBouton.action(lire())) { resultat = { _autre: true }; d.close(); } } }
        }));
      }
      pied.append(
        h('span', { class: 'espace' }),
        h('button', { type: 'button', text: 'Annuler', on: { click: () => d.close() } }),
        h('button', { type: 'button', class: 'principal', id: 'formulaire-valider', text: o.boutonValider || 'Enregistrer', on: { click: valider } })
      );

      d.replaceChildren(
        h('div', { class: 'modale-entete' },
          h('h2', { id: 'titre-formulaire', text: o.titre }),
          h('button', { type: 'button', class: 'fermer', tabIndex: -1, 'aria-label': 'Fermer', text: '×', on: { click: () => d.close() } })),
        o.aide ? h('p', { class: 'aide', text: o.aide }) : null,
        grille,
        erreur,
        pied
      );
      d.oninput = rafraichir;
      d.onchange = rafraichir;
      d.onkeydown = (e) => {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && !e.isComposing) {
          e.preventDefault();
          valider();
        }
      };
      d.onclose = () => resoudre(resultat);
      rafraichir();
      d.showModal();
      const premier = o.champs.find((c) => c.type !== 'calcule' && !(c.visible && !c.visible(lire())));
      if (premier && elements[premier.cle]) elements[premier.cle].focus();
    });
  }

  // ---------------------------------------------------------------- Rapports imprimés

  /**
   * Imprime ou exporte en PDF un rapport (bulletin de paie, état des salaires, dépenses, bilan) :
   * le rapport remplace la page le temps de l'impression, puis tout revient comme avant.
   * @param {Node} contenu le rapport (construit avec h())
   * @param {string} nomFichier nom proposé pour le PDF
   * @param {'pdf'|'imprimer'|'selftest'} sortie
   */
  async function imprimerRapport(contenu, nomFichier, sortie) {
    const zone = $('#rapport-impression');
    zone.replaceChildren(contenu);
    document.documentElement.classList.add('mode-rapport');
    try {
      if (sortie === 'selftest') {
        // Autotest : rapport aussi affiché à l'écran pour la capture PNG, PDF sans boîte de dialogue
        document.documentElement.classList.add('mode-rapport-ecran');
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return await api.selftest.exporter(String(nomFichier || 'rapport').replace(/\.pdf$/i, ''));
      }
      if (sortie === 'imprimer') {
        const r = await api.imprimer();
        if (!r.succes && r.raison && !/cancel/i.test(r.raison)) {
          notifier('Impression impossible : ' + (/printer/i.test(r.raison) ? 'aucune imprimante n’est accessible' : r.raison)
            + '. Utilisez « PDF ».', 'erreur');
        }
        return r;
      }
      const r = await api.exporterPdf(nomFichier);
      if (r && r.erreur) notifier(r.erreur, 'erreur');
      else if (r && r.chemin) notifier('PDF enregistré : ' + r.chemin, 'succes', { libelle: 'Ouvrir', action: () => api.ouvrirFichier(r.chemin) });
      return r;
    } catch (erreur) {
      notifier('Export impossible : ' + erreur.message, 'erreur');
      return null;
    } finally {
      document.documentElement.classList.remove('mode-rapport', 'mode-rapport-ecran');
      zone.replaceChildren();
    }
  }

  /**
   * En-tête commun des rapports : nom et coordonnées de l'entreprise, titre, sous-titre.
   * `entreprise` = { nom, lignes }.
   */
  function enteteRapport(entreprise, titre, sousTitre) {
    return h('header', { class: 'rapport-entete' },
      h('div', { class: 'rapport-emetteur' },
        h('div', { class: 'nom', text: entreprise.nom }),
        entreprise.lignes.map((l) => h('div', { text: l }))),
      h('div', { class: 'rapport-titre' },
        h('h1', { text: titre }),
        sousTitre ? h('div', { class: 'sous-titre', text: sousTitre }) : null));
  }

  /** Tableau de rapport : colonnes [{ titre, nombre: bool }], lignes [[cellules]], pied [cellules]. */
  function tableauRapport(colonnes, lignes, pied) {
    const cellule = (balise, valeur, i) => h(balise, { class: colonnes[i] && colonnes[i].nombre ? 'nombre' : '' },
      valeur instanceof Node ? valeur : String(valeur === undefined || valeur === null ? '' : valeur));
    return h('table', { class: 'rapport-tableau' },
      h('thead', {}, h('tr', {}, colonnes.map((c, i) => cellule('th', c.titre, i)))),
      h('tbody', {}, lignes.map((l) => h('tr', {}, l.map((v, i) => cellule('td', v, i))))),
      pied ? h('tfoot', {}, h('tr', {}, pied.map((v, i) => cellule('td', v, i)))) : null);
  }

  racine.UI = {
    $, $$, h, montantAr, pluriel, dateCourte, aujourdhui,
    notifier, question, confirmer, formulaire,
    imprimerRapport, enteteRapport, tableauRapport
  };
})(window);
