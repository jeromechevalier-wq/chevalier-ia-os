// Code partagé des modules Achats (négociation des hausses, partie 2, 02/12/2026, dessins v2 8a et 9a validés par Jérôme) : les deux fenêtres de la contestation,
// communes à la page d'une facture (module Factures) et à l'écran Négociations (module Tableau de bord) :
//   - « Contester la facture … » : les informations, un texte suggéré à COPIER (rien n'est envoyé, aucun brouillon), et « Noter la contestation » ;
//   - « Résultat de la contestation » : avoir ou facture corrigée obtenu (montant proposé d'office : l'écart) ou refusé, une note facultative.
// Aucune écriture n'est faite ici : chaque fenêtre reçoit `ecrire(corps)` (qui passe par la porte). Une fenêtre reste OUVERTE si la porte refuse (sa phrase est dite,
// la saisie est gardée) ; elle ne se ferme que si l'écriture a réussi. Une donnée manquante s'écrit « – » suivi d'un ⓘ qui dit pourquoi (règle du 02/12/2026).
import { h, icone, iconeInfo, toast } from '../../os/ui.js';
import { fenetreAction } from './fenetre-action.js';
import { feuilleCommune } from './fenetre-iban.js';
import {
  TEXTES_CONTESTATION, TITRE_RESULTAT_CONTESTATION, LIBELLES_RESULTAT_CONTESTATION, titreContester, champsContester, texteSuggere, corpsLigne, enteteResultat, ligneResultat,
  phrasePrixReste, montantPropose, erreurResultatContestation, avertissementMontant, corpsResultatContestation,
} from './contestations.js';

/** « – » suivi d'un ⓘ (le composant ⓘ de l'appli) : une donnée manquante dit toujours pourquoi. */
export const manque = (pourquoi, libelle = '') => h('span', { class: 'ct-manque', dataset: { role: 'donnee-manquante' } }, '–', iconeInfo(pourquoi, libelle));

async function copier(texte) {
  try { await navigator.clipboard.writeText(texte); return true; } catch { return false; }
}

/**
 * La fenêtre « Contester la facture FA-1042 ». `alarme` : l'alarme de l'article (alarmesParArticle) ; `lettre` : la lettre du fournisseur (ou rien) ; `agence` : le nom de
 * l'agence de la facture (ou rien) ; `expediteur` : l'adresse d'où vient la facture (ou rien) ; `entreprise` : le nom de l'entreprise lu dans les réglages de l'espace (signature
 * du texte, ou rien). `ecrire(corps)` : l'action `contester_prix_ligne`. Rend { ok: true, resultat } après une contestation notée, sinon null.
 */
export function fenetreContester({ alarme, lettre = '', agence = null, expediteur = null, entreprise = '', ecrire }) {
  feuilleCommune();
  const suggere = texteSuggere(alarme, { entreprise });
  return fenetreAction({
    titre: titreContester(alarme), classe: 'dialogue-formulaire dialogue-contester', libelle: TEXTES_CONTESTATION.noterContestation,
    contenu: () => {
      const zoneTexte = h('textarea', { class: 'champ ct-texte-suggere', rows: 11, readOnly: true, id: 'ct-texte-suggere', dataset: { role: 'texte-suggere' } }, suggere);
      return h('div', { class: 'pile' },
        h('div', { class: 'ct-champs', dataset: { role: 'contester-champs' } }, champsContester(alarme, { lettre, agence, expediteur }).map((c) => h('div', { class: 'ct-champ', dataset: { champ: c.cle } },
          h('span', { class: 'etiquette' }, c.libelle),
          h('span', { class: `ct-valeur${c.attention ? ' ct-attention' : ''}` }, c.valeur ?? manque(c.pourquoi, c.libelle))))),
        h('p', { class: 'ct-rien-envoye', role: 'note', dataset: { role: 'rien-envoye' } }, TEXTES_CONTESTATION.rienEnvoye),
        h('label', { class: 'bloc-champ', for: 'ct-texte-suggere' }, h('span', { class: 'etiquette' }, 'Texte suggéré'), zoneTexte),
        h('div', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'copier-texte' }, onclick: async () => {
          if (await copier(suggere)) toast(TEXTES_CONTESTATION.copie);
          else { zoneTexte.focus(); zoneTexte.select(); toast(TEXTES_CONTESTATION.copieImpossible, { type: 'erreur' }); }
        } }, icone('copy', { taille: 16 }), TEXTES_CONTESTATION.copier)));
    },
    executer: () => ecrire(corpsLigne(alarme)),
  });
}

/**
 * La fenêtre « Résultat de la contestation ». `contestation` : la ligne de v_contestations (enContestation) ; `moi` : l'adresse de la personne connectée (« par toi ») ;
 * pour corriger un résultat (lien « changer »), la fenêtre s'ouvre pré-remplie avec le résultat en cours (un nouveau résultat archive l'ancien).
 * `ecrire(corps)` : l'action `noter_resultat_contestation`. Rend { ok: true, resultat } après un enregistrement réussi, sinon null.
 */
export function fenetreResultatContestation({ contestation, moi = '', ecrire }) {
  feuilleCommune();
  const c = contestation;
  const etat = {
    resultat: c.resultat ?? 'avoir_obtenu',
    montant: c.resultat === 'avoir_obtenu' && c.montant_obtenu !== null ? c.montant_obtenu.toFixed(2).replace('.', ',') : montantPropose(c),
    note: c.resultat ? c.note ?? '' : '',
  };
  return fenetreAction({
    titre: TITRE_RESULTAT_CONTESTATION, classe: 'dialogue-formulaire dialogue-resultat-contestation', libelle: TEXTES_CONTESTATION.enregistrer,
    contenu: (majBouton, dire) => {
      const avertissement = h('p', { class: 'ct-avertissement', role: 'status', hidden: true, dataset: { role: 'montant-avertissement' } });
      const majAvertissement = () => { const a = avertissementMontant(etat, c); avertissement.textContent = a ?? ''; avertissement.hidden = !a; };
      const champMontant = h('input', { class: 'champ champ-court', type: 'text', inputMode: 'decimal', autocomplete: 'off', value: etat.montant, id: 'ct-montant', dataset: { champ: 'montant-obtenu' },
        oninput: (e) => { etat.montant = e.target.value; dire(null); majAvertissement(); } });
      const champNote = h('textarea', { class: 'champ', rows: 3, id: 'ct-note', dataset: { champ: 'note' }, 'aria-label': 'Note (facultatif)', oninput: (e) => { etat.note = e.target.value; } }, etat.note);
      const blocMontant = h('div', { class: 'pile ct-montant', dataset: { role: 'bloc-montant' }, hidden: etat.resultat !== 'avoir_obtenu' },
        h('label', { class: 'bloc-champ', for: 'ct-montant' }, h('span', { class: 'etiquette' }, 'Montant obtenu (€ HT)'), champMontant), avertissement);
      const choix = (valeur) => h('label', { class: 'case', dataset: { choix: valeur } },
        h('input', { type: 'radio', name: 'resultat-contestation', value: valeur, checked: etat.resultat === valeur, dataset: { resultat: valeur },
          onchange: () => { etat.resultat = valeur; blocMontant.hidden = valeur !== 'avoir_obtenu'; dire(null); majAvertissement(); majBouton(); if (valeur === 'avoir_obtenu') champMontant.focus(); } }),
        LIBELLES_RESULTAT_CONTESTATION[valeur]);
      majAvertissement();
      return h('div', { class: 'pile' },
        h('p', { class: 'ct-entete', dataset: { role: 'resultat-entete' } }, h('strong', {}, enteteResultat(c))),
        h('p', { class: 'aide', dataset: { role: 'resultat-ligne' } }, ligneResultat(c, moi)),
        h('div', { class: 'pile ct-choix', role: 'radiogroup', 'aria-label': 'Résultat' }, choix('avoir_obtenu'), blocMontant, choix('refuse')),
        h('label', { class: 'bloc-champ', for: 'ct-note' }, h('span', { class: 'etiquette' }, 'Note (facultatif)'), champNote),
        h('p', { class: 'aide', dataset: { role: 'resultat-principe' } }, phrasePrixReste(c)));
    },
    executer: async () => {
      const e = erreurResultatContestation(etat);
      if (e) throw new Error(e);
      return ecrire(corpsResultatContestation({ contestationId: c.contestation_id, resultat: etat.resultat, montant: etat.montant, note: etat.note }));
    },
  });
}
