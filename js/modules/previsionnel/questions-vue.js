// Écran « Prévisionnel » (PR 9) : le cadre « N questions avant de valider le mois » et l'avertissement « ligne ajoutée sous un total ».
// Le cadre est le composant commun des cadres repliables (achatscommun/cadre-repliable.js) : replié par défaut, il disparaît à zéro question. Chaque réponse se donne sur place, sans changer d'écran ;
// l'écran n'écrit rien lui-même : `surRepondre(question, reponse)` appelle l'action `previsionnel_repondre_question` de la porte, qui enregistre qui a répondu et par où.
// Les mots viennent de logique.js ; aucun prénom, aucun nom de personne.
import { h, icone } from '../../os/ui.js';
import { dessinerCadreRepliable } from '../achatscommun/cadre-repliable.js';
import { TEXTES, ROLES_RUBRIQUES, lignesPourCompte, questionAvecReponse, questionsDuMois, titreQuestionsMois } from './logique.js';

const bouton = (libelle, action, qid, onclick, occupe, principal = false) => h('button', {
  type: 'button', class: `bouton bouton-petit ${principal ? 'bouton-principal' : 'bouton-secondaire'}`, disabled: occupe, dataset: { action, question: qid }, onclick,
}, libelle);

/** Les boutons de réponse d'une question, selon son type. */
function reponses(q, rep, { occupe, surRepondre }) {
  if (q.type === 'rubrique-renommee' || q.type === 'meme-ligne') {
    return [bouton(TEXTES.oui, 'repondre-oui', q.id, () => surRepondre(q, 'oui'), occupe), bouton(TEXTES.non, 'repondre-non', q.id, () => surRepondre(q, 'non'), occupe)];
  }
  if (q.type === 'compte') {
    const choix = h('select', { class: 'champ', 'aria-label': `${TEXTES.libelleLigneChoisie} ${q.objet ?? ''}`.trim(), dataset: { champ: 'ligne-du-compte', question: q.id } },
      h('option', { value: '' }, TEXTES.choisirLigne), ...lignesPourCompte(rep).map((l) => h('option', { value: l.id }, l.compte ? `${l.libelle} (${l.compte})` : l.libelle)));
    const ranger = bouton(TEXTES.ranger, 'ranger-compte', q.id, () => { if (choix.value) surRepondre(q, { ligne_id: choix.value }); }, occupe, true);
    choix.addEventListener('change', () => { ranger.disabled = occupe || !choix.value; });
    ranger.disabled = true;
    return [choix, ranger];
  }
  if (q.type === 'roles') {
    const selects = (rep.roles_rubriques ?? []).map((r) => h('label', { class: 'previsionnel-role', dataset: { rubrique: r.cle } },
      h('span', {}, r.titre || 'Rubrique'), ' ',
      h('select', { class: 'champ', 'aria-label': `${TEXTES.libelleRole} : ${r.titre}`, dataset: { champ: 'role-rubrique', rubrique: r.cle } }, ...ROLES_RUBRIQUES.map(([valeur, nom]) => h('option', { value: valeur, selected: valeur === r.role }, nom)))));
    const envoyer = bouton(TEXTES.enregistrer, 'enregistrer-roles', q.id, (e) => {
      const roles = {};
      for (const s of e.currentTarget.closest('li').querySelectorAll('select[data-champ="role-rubrique"]')) roles[s.dataset.rubrique] = s.value;
      surRepondre(q, { roles });
    }, occupe, true);
    return [h('div', { class: 'previsionnel-roles', dataset: { role: 'roles' } }, selects), envoyer];
  }
  return [h('span', { class: 'aide', dataset: { role: 'question-sans-ecran' } }, TEXTES.questionSansEcran)];
}

/** Dessine le cadre dans `cadre` (une `<section>` déjà posée par l'écran) ; sans question, il est caché et vide. */
export function dessinerQuestionsMois(cadre, { rep, deplie, surBascule, occupe, surRepondre }) {
  const qs = (rep?.questions ? questionsDuMois(rep) : []).filter((q) => q.type !== 'case' || q.genre !== 'correction_ou_nouveau_chiffre');
  cadre.hidden = !qs.length;
  if (!qs.length) { cadre.replaceChildren(); return; }
  const lignes = qs.map((q) => h('li', { class: 'previsionnel-recap-ligne previsionnel-question', dataset: { question: q.id, type: q.type } },
    h('span', { class: 'previsionnel-recap-texte' }, q.type === 'compte' && q.objet ? `Compte ${q.objet} : ${q.texte}` : q.texte),
    h('span', { class: 'previsionnel-recap-reponses' }, ...reponses(q, rep, { occupe, surRepondre }))));
  dessinerCadreRepliable(cadre, { texteResume: titreQuestionsMois(qs.length), deplie, surBascule, idListe: 'previsionnel-questions-liste', lignes });
}

/** L'avertissement « ligne ajoutée sous un total » : elle est nommée, Excel ne l'additionne pas. Rien à dire = null. */
export function avertissementHorsTotal(rep) {
  const l = rep?.hors_total ?? [];
  if (!l.length) return null;
  return h('section', { class: 'cadre-suspects carte-section previsionnel-hors-total', role: 'status', dataset: { role: 'hors-total' } },
    h('p', { class: 'previsionnel-document-alerte' }, icone('triangle-alert', { taille: 14 }), ` ${TEXTES.titreHorsTotal}`),
    ...l.map((x) => h('p', { class: 'previsionnel-recap-texte', dataset: { ligne: String(x.ligne) } }, x.message)),
    h('p', { class: 'aide' }, TEXTES.horsTotalAide));
}
