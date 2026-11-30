// Code partagé des modules Achats (PR A15-2, 29/11/2026) : LA fenêtre « J'ai vérifié / J'ai appelé » et LA pastille de l'état d'un IBAN, les mêmes partout
// (écran Fournisseurs, fiche fournisseur du volet Factures). Mots du lexique IBAN de docs/consignes-ui.md.
// La fenêtre montre le fournisseur, l'IBAN en entier (groupes de 4) et sa raison s'il est suspect ; puis deux boutons, « L'IBAN est exact » et « L'IBAN est faux ».
// Chacun pose d'abord SA question (réponse obligatoire, 3 à 500 caractères ; bouton grisé tant que la réponse est trop courte). Un refus de la base : son message
// est dit dans la fenêtre, qui reste ouverte avec la saisie. Aucun e-mail n'est envoyé. Aucune écriture ici : les gestes sont donnés (gestes-iban.js).
// A31 (29/11/2026) : sur un IBAN suspect (clé fausse, ou déjà vérifié pour un autre fournisseur), « L'IBAN est exact » montre d'abord l'avertissement de sa raison,
// avec « Annuler » (retour aux deux boutons, rien n'est écrit) et « Confirmer » (la question, puis l'envoi avec l'avertissement accepté).
// A78 (décision de Jérôme du 30/11/2026) : `possibles.exact.confirmationForte` : une SECONDE étape après « Confirmer » (même « Annuler » / « Confirmer »), avant la question.
// A78 : `depart: 'faux'` ouvre la fenêtre directement sur la question de « L'IBAN est faux » (bouton « L'IBAN est faux » de la fiche) ; « Retour » montre les deux boutons.
import { h, dialogue } from '../../os/ui.js';
import { ETATS_IBAN, normaliserIban } from '../achatsfactures/controles.js';
import {
  LIBELLE_FENETRE, LIBELLE_EXACT, LIBELLE_FAUX, QUESTION_EXACT, QUESTION_FAUX, REPONSE_MIN, REPONSE_MAX, reponseValide,
  LIBELLE_ANNULER_AVERTISSEMENT, LIBELLE_CONFIRMER_AVERTISSEMENT, phraseNouveauxSuspects,
} from './gestes-iban.js';

/** Feuille de style commune des Achats (pastilles et fenêtre IBAN), ajoutée au premier usage (index.html reste inchangé). */
export function feuilleCommune() {
  if (typeof document === 'undefined' || document.querySelector('link[data-achatscommun]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatscommun.css', import.meta.url).href;
  l.dataset.achatscommun = '1';
  document.head.append(l);
}

/** IBAN en groupes de 4 (lecture facile au téléphone). */
export const ibanParQuatre = (iban) => (normaliserIban(iban) ?? '').replace(/(.{4})/g, '$1 ').trim();

/** Couleur d'une pastille : verte (ok), orange (alerte), rouge (anomalie) ; le mot est toujours écrit (jamais la couleur seule). */
export function pastilleIban(etat) {
  feuilleCommune();
  const e = ETATS_IBAN[etat];
  if (!e) return null;
  return h('span', { class: `pastille-iban pastille-iban-${e.couleur}`, dataset: { role: 'pastille-iban', etat } }, e.mot);
}

export const MESSAGE_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';

/**
 * Ouvre la fenêtre. `cible` : { nom, siren, iban, etat: { etat, raison } } ; `possibles` : { exact: { ok, raison }, faux: { ok, raison } } ;
 * `limites` : { exact, faux } la vraie longueur au plus de chaque réponse (500 moins le début ajouté devant, gestes-iban.js reponseMax) ;
 * `exact(reponse, { malgreAlerte })`, `faux(reponse)` : écrivent (promesse ; un refus lève le message à montrer). `possibles.exact.avertissements` (A31) : phrases
 * montrées avant la question ; `malgreAlerte` vaut vrai seulement après « Confirmer » (et, s'il y a `confirmationForte`, après le second « Confirmer »).
 * `depart` (A78) : 'faux' pour commencer par la question de « L'IBAN est faux » (si ce geste est possible).
 * Rend une promesse : { geste: 'exact' | 'faux', resultat } après un succès, null si on ferme sans rien écrire.
 */
export function fenetreIban({ cible, possibles, limites = {}, exact, faux, depart = null }) {
  feuilleCommune();
  let occupe = false;
  let choix = null; // null (les deux boutons) | 'exact' | 'faux'
  let malgreAlerte = false; // A31 : l'avertissement de « L'IBAN est exact » a été accepté (« Confirmer »)
  let resultat = null;
  let pied = null;
  let fermer = () => {};
  const saisies = { exact: '', faux: '' }; // la saisie est gardée si l'on revient en arrière
  const etape = h('div', { class: 'pile fenetre-iban-etape' });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fenetre' } });
  const dire = (m) => { erreur.textContent = m || ''; erreur.hidden = !m; };
  const raison = cible.etat?.raison ? h('p', { class: 'fenetre-iban-raison', dataset: { role: 'raison-iban' } }, cible.etat.raison) : null;
  const tete = h('div', { class: 'fenetre-iban-tete' },
    h('p', {}, h('strong', {}, cible.nom || 'Fournisseur sans nom'), cible.siren ? ` · SIREN ${cible.siren}` : ''),
    h('p', {}, 'IBAN ', h('span', { class: 'iban-complet', dataset: { role: 'iban-complet' } }, ibanParQuatre(cible.iban))),
    h('div', { class: 'fenetre-iban-etat' }, pastilleIban(cible.etat?.etat), raison));
  const contenu = h('div', { class: 'pile fenetre-iban', dataset: { role: 'fenetre-iban' } }, tete, etape, erreur);

  const bouton = (libelle, style, attrs = {}) => h('button', { type: 'button', class: `bouton ${style}`, ...attrs }, libelle);

  /** Étape 1 : les deux boutons ; un bouton grisé dit pourquoi juste en dessous (lisible au toucher). */
  function dessinerChoix() {
    choix = null; malgreAlerte = false; dire(null);
    const option = (cle, libelle, style) => {
      const p = possibles[cle];
      const avertir = cle === 'exact' && (p.avertissements ?? []).length > 0;
      const b = bouton(libelle, style, { disabled: !p.ok, title: p.ok ? null : p.raison, dataset: { action: `iban-${cle}` }, onclick: () => (avertir ? dessinerAvertissement(p.avertissements, p.confirmationForte ?? null) : dessinerQuestion(cle)) });
      return h('div', { class: 'fenetre-iban-option' }, b, p.ok ? null : h('p', { class: 'aide', dataset: { role: `raison-${cle}` } }, p.raison));
    };
    etape.replaceChildren(h('div', { class: 'fenetre-iban-choix' }, option('exact', LIBELLE_EXACT, 'bouton-secondaire'), option('faux', LIBELLE_FAUX, 'bouton-secondaire')));
    if (pied) pied.replaceChildren(bouton('Annuler', 'bouton-secondaire', { dataset: { action: 'annuler-iban' }, onclick: () => fermer(null) }));
    requestAnimationFrame(() => etape.querySelector('button:not([disabled])')?.focus());
  }

  /**
   * Étape 1 bis (A31) : l'avertissement d'un IBAN suspect, avant « L'IBAN est exact ». « Annuler » : retour aux deux boutons ; « Confirmer » : la question.
   * A78 : `forte` (la seconde confirmation) : « Confirmer » la montre d'abord, seule, avec les mêmes boutons ; `seconde` vrai pendant cette seconde étape.
   */
  function dessinerAvertissement(phrases, forte = null, seconde = false) {
    choix = null; malgreAlerte = false; dire(null);
    etape.replaceChildren(h('div', { class: 'fenetre-iban-avertissement', role: 'alert', dataset: { role: seconde ? 'avertissement-fort-iban' : 'avertissement-iban' } },
      ...phrases.map((t) => h('p', {}, t))));
    if (pied) {
      pied.replaceChildren(
        bouton(LIBELLE_ANNULER_AVERTISSEMENT, 'bouton-secondaire', { dataset: { action: 'annuler-avertissement-iban' }, onclick: () => dessinerChoix() }),
        bouton(LIBELLE_CONFIRMER_AVERTISSEMENT, 'bouton-principal', { dataset: { action: 'accepter-avertissement-iban' },
          onclick: () => { if (forte) { dessinerAvertissement([forte], null, true); return; } dessinerQuestion('exact'); malgreAlerte = true; } }));
    }
    requestAnimationFrame(() => pied?.querySelector('[data-action="annuler-avertissement-iban"]')?.focus());
  }

  /** Étape 2 : la question du bouton choisi, la réponse obligatoire, puis le bouton qui écrit (grisé tant que la réponse est trop courte). */
  function dessinerQuestion(cle) {
    choix = cle; malgreAlerte = false; dire(null);
    const question = cle === 'exact' ? QUESTION_EXACT : QUESTION_FAUX;
    const libelle = cle === 'exact' ? LIBELLE_EXACT : LIBELLE_FAUX;
    const max = limites[cle] ?? REPONSE_MAX;
    const champ = h('textarea', { class: 'champ', rows: 3, maxLength: max, 'aria-label': question, dataset: { champ: 'reponse-iban' } });
    champ.value = saisies[cle];
    const valider = bouton(libelle, cle === 'exact' ? 'bouton-principal' : 'bouton-danger', { dataset: { action: `valider-iban-${cle}` }, onclick: () => { void envoyer(champ, valider, maj, max); } });
    const retour = bouton('Retour', 'bouton-secondaire', { dataset: { action: 'retour-iban' }, onclick: () => { saisies[cle] = champ.value; dessinerChoix(); } });
    const maj = () => { saisies[cle] = champ.value; valider.disabled = occupe || !reponseValide(champ.value, max); retour.disabled = occupe; champ.disabled = occupe; };
    champ.addEventListener('input', maj);
    const suspects = cle === 'exact' ? phraseNouveauxSuspects(cible.nouveauxSuspects) : null; // A52 : dit juste avant « L'IBAN est exact »
    etape.replaceChildren(h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, question), champ),
      h('p', { class: 'aide' }, `Réponse obligatoire, de ${REPONSE_MIN} à ${max} caractères.`),
      ...(suspects ? [h('p', { class: 'fenetre-iban-raison', dataset: { role: 'nouveaux-suspects' } }, `${suspects}.`)] : []));
    if (pied) pied.replaceChildren(retour, valider);
    maj();
    requestAnimationFrame(() => champ.focus());
  }

  async function envoyer(champ, valider, maj, max) {
    if (occupe || !choix || !reponseValide(champ.value, max)) return;
    const cle = choix;
    occupe = true; dire(null); maj();
    valider.textContent = 'Envoi…';
    try {
      resultat = await (cle === 'exact' ? exact(champ.value, { malgreAlerte }) : faux(champ.value));
    } catch (e) {
      occupe = false;
      valider.textContent = cle === 'exact' ? LIBELLE_EXACT : LIBELLE_FAUX;
      dire(e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT);
      maj();
      return;
    }
    occupe = false;
    fermer({ geste: cle, resultat }, true);
  }

  const promesse = dialogue({
    titre: LIBELLE_FENETRE, classe: 'dialogue-formulaire dialogue-iban', contenu, boutons: [],
    peutFermer: () => !occupe,
    auMontage: ({ boite, fermer: f }) => {
      fermer = f;
      pied = boite.querySelector('.dialogue-pied');
      if (depart === 'faux' && possibles.faux?.ok) dessinerQuestion('faux'); else dessinerChoix();
    },
  });
  return promesse.then((v) => (v && typeof v === 'object' && v.geste ? v : null));
}
