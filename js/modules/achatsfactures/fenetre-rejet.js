// Spec 10, PR 10c (16/12/2026) : la fenêtre « Rejeter la facture » (dessin 2 validé le 15/12/2026), composant partagé : la fiche d'une facture (examiner.js) et, plus tard, le menu « … » de la liste.
// Gabarit commun : `fenetreAction` (achatscommun/fenetre-action.js) : elle reste OUVERTE si le serveur refuse (message rouge dans la fenêtre, saisie gardée), et ne se ferme qu'après un rejet réussi.
// Cases à choix unique : la classe commune `.case` ; avertissements orange : le cadre `.corr-attention` des corrections. Aucune écriture ici : `executer({ code, phrase })` est fourni par l'appelant.
import { h, icone } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { MOTIFS_REJET, TEXTES_REJET, PHRASE_MAX, raisonRejetGrise, avertissementsRejet, messageErreurRejet } from './rejet-logique.js';

/**
 * Ouvre la fenêtre. `f` : la facture (statut, chantier, montant HT : avertissement chiffré) ; `doublonVu` : un contrôle « Doublon » ou « Doublon probable » orange ou rouge ;
 * `lireNumeroOriginalDe()` (facultatif) : promesse du numéro d'une facture déjà rejetée comme doublon de celle-ci (ou null) : l'avertissement s'ajoute quand elle arrive, une panne ne montre rien ;
 * `motif` (facultatif) : le motif déjà coché à l'ouverture (« Doublon » depuis la ligne du doublon) ;
 * `executer({ code, phrase })` : écrit (lève une erreur pour garder la fenêtre ouverte). Rend { ok: true, resultat } après un rejet réussi, null si la fenêtre est fermée sans rejeter.
 */
export function fenetreRejet({ f, doublonVu = false, lireNumeroOriginalDe = null, motif = null, executer }) {
  let code = motif;
  let phrase = '';
  let numeroOriginalDe = null;
  const zoneAvert = h('div', { class: 'rejet-avertissements', dataset: { role: 'avertissements-rejet' } });
  const raison = h('p', { class: 'aide sous-boutons', dataset: { role: 'raison-grise' } });
  let majBoutonRef = () => {};
  const maj = () => {
    zoneAvert.replaceChildren(...avertissementsRejet({ f, numeroOriginalDe, doublonVu, code }).map((t) =>
      h('p', { class: 'corr-attention rejet-avertissement', dataset: { role: 'avertissement-rejet' } }, h('span', {}, icone('triangle-alert', { taille: 16 }), ' ', t))));
    const r = raisonRejetGrise(code, phrase);
    raison.textContent = r ?? '';
    raison.hidden = !r;
    majBoutonRef();
  };
  if (typeof lireNumeroOriginalDe === 'function') {
    Promise.resolve().then(lireNumeroOriginalDe).then((n) => { if (n) { numeroOriginalDe = String(n); maj(); } }).catch(() => { /* lecture en panne : pas d'avertissement, le rejet reste possible */ });
  }
  return fenetreAction({
    titre: TEXTES_REJET.titre, libelle: TEXTES_REJET.valider, style: 'danger', classe: 'dialogue-formulaire dialogue-rejet',
    contenu: (majBouton) => {
      majBoutonRef = majBouton;
      const choix = MOTIFS_REJET.map((m) => h('label', { class: 'case rejet-motif' },
        h('input', { type: 'radio', name: 'motif-rejet', value: m.code, checked: m.code === code, dataset: { motif: m.code }, onchange: (e) => { if (e.target.checked) { code = m.code; maj(); } } }),
        h('span', {}, m.libelle), m.aide ? h('span', { class: 'aide' }, m.aide) : null));
      const champ = h('textarea', { class: 'champ', rows: 3, maxlength: PHRASE_MAX, 'aria-label': TEXTES_REJET.explication, dataset: { champ: 'phrase-rejet' },
        oninput: (e) => { phrase = e.target.value; maj(); } });
      maj();
      return [
        h('fieldset', { class: 'rejet-motifs', dataset: { role: 'motifs-rejet' } },
          h('legend', {}, h('b', {}, TEXTES_REJET.question), ' ', TEXTES_REJET.questionAide), ...choix),
        h('label', { class: 'bloc-champ' }, h('span', {}, h('b', {}, TEXTES_REJET.explication), ' ', h('span', { class: 'aide' }, TEXTES_REJET.explicationAide)), champ),
        zoneAvert,
      ];
    },
    sousBoutons: raison,
    pret: () => raisonRejetGrise(code, phrase) === null,
    executer: () => executer({ code, phrase }),
    messageErreur: (e) => messageErreurRejet(e),
  });
}
