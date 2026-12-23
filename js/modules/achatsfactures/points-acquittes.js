// Acquitter 2 (22/12/2026, dessins validés pages 03, 05 à 07, 10 à 13) : l'ÉCRAN d'un point acquitté, sur les lignes de « Nos contrôles » d'une facture. Seulement la mise en forme et
// les textes : la règle (« ce point s'acquitte-t-il ? », « est-il acquitté ? ») vient de controles.js (`acquittable`, `appliquerAcquittements`), les gestes de examiner.js.
// Raison et constat viennent de l'extérieur : toujours posés en TEXTE (h() écrit des nœuds de texte), jamais en HTML.
// Ce fichier n'est importé par aucun fichier chargé au démarrage (controles.js, pastilles.js, logique.js : plafond du test 4B.4).
import { h, icone, valeurManquante } from '../../os/ui.js';
import { estAdresseCourriel } from './iban-reconnu.js';
import { dateFr } from './logique.js';
import { RAISON_ACQUITTEMENT_MAX, EXPLICATION_OBLIGATOIRE } from './controles.js';

export const TEXTES_ACQUITTER = Object.freeze({
  acquitter: 'Acquitter',
  bienUneFacture: 'C’est bien une facture',
  corrigerNumero: 'Corriger le numéro',
  rejeter: 'Rejeter la facture',
  annuler: 'Annuler l’acquittement',
  acquitterEtc: 'Acquitter…',
  pourquoi: 'Pourquoi est-ce normal ? (obligatoire)',
  pourquoiVide: 'Écris pourquoi c’est normal : l’explication est obligatoire.',
  fermer: 'Annuler',
  ajouterRaison: 'Ajouter une raison',
  raison: 'Raison (facultative)',
  enregistrer: 'Enregistrer',
  acquittee: 'acquittée',
  toast: 'Point acquitté.',
  erreur: 'Impossible d’enregistrer. Réessaie.',
  apresCoup: 'Un point est apparu après coup. La facture reste rangée et continue de compter. Corrige-la ou acquitte ce point.',
});
const T = TEXTES_ACQUITTER;

export const BULLE_PERSONNE_ACQUITTE = 'La personne qui a acquitté ce point n’est pas connue.';
export const BULLE_DATE_ACQUITTE = 'La date de cet acquittement n’a pas pu être lue.';
/** Les bulles ⓘ des titres qui ont deux gestes (celle de « Destinataire » vit dans nom-entreprise.js). */
export const BULLE_TITRE_IBAN = 'Acquitter : c’est bon pour cette facture seulement. Je reconnais ce nouvel IBAN : c’est bon pour cette facture et pour toutes les suivantes.';
export const BULLE_MEME_NUMERO = 'Pas de bouton « Acquitter » ici : deux factures du même fournisseur avec le même numéro ne peuvent pas compter toutes les deux (règle de la base). Numéro mal lu : corrige-le. Copie : rejette-la.';
export const BULLE_AUTRE_DOUBLON = 'Acquitter : ce sont deux vrais achats, les deux factures comptent. Même achat facturé deux fois : rejette l’une des deux.';

/** « 22/12/2026 », ou null si la date manque ou ne se lit pas (jamais « Invalid Date »). */
const jour = (v) => (v && !Number.isNaN(Date.parse(v)) ? dateFr(v) : null);
const VOIE_ASSISTANT = /^assistant/;

/** « par toi », « par compta@entreprise.fr », « par l'assistant de compta@entreprise.fr » ; personne inconnue : null. Le compte est écrit en entier (jamais un prénom). */
export function parQuiAcquitte({ par, parOu }, moi) {
  if (!estAdresseCourriel(par)) return null;
  const compte = String(par).trim();
  if (VOIE_ASSISTANT.test(String(parOu ?? ''))) return `par l’assistant de ${compte}`;
  return moi && compte.toLowerCase() === String(moi).trim().toLowerCase() ? 'par toi' : `par ${compte}`;
}

/** « Acquittée le 22/12/2026 par toi · « raison » » ; pour « document » : « Déclaré « c'est bien une facture » le … par toi ». Date ou personne inconnue : « – ⓘ ». */
export function mentionAcquittee(c, moi) {
  const a = c.acquitte;
  const par = parQuiAcquitte(a, moi);
  return h('span', { dataset: { role: 'acquittement-mention' } }, c.id === 'document' ? 'Déclaré « c’est bien une facture » le ' : 'Acquittée le ',
    jour(a.le) ?? valeurManquante(BULLE_DATE_ACQUITTE, 'Date de l’acquittement'), ' ', par ?? ['par ', valeurManquante(BULLE_PERSONNE_ACQUITTE, 'Personne qui a acquitté ce point')],
    a.raison ? h('span', { dataset: { role: 'acquittement-raison' } }, ` · « ${a.raison} »`) : null);
}

const lien = (action, texte, onclick, enCours) => h('button', { type: 'button', class: 'lien-iban', disabled: enCours, dataset: { action }, onclick }, texte);
const bouton = (action, texte, onclick, { enCours = false, nomIcone = null, titre = '', grand = false } = {}) => h('button', { type: 'button', class: `bouton bouton-secondaire${grand ? '' : ' bouton-petit'}`, disabled: enCours,
  'aria-busy': enCours ? 'true' : 'false', 'aria-label': titre ? `${texte} : ${titre}` : null, dataset: { action }, onclick }, nomIcone ? icone(nomIcone, { taille: 14 }) : null, texte);
const message = (texte) => (texte ? h('p', { class: 'erreur controle-iban-erreur', role: 'alert', dataset: { role: 'acquittement-erreur' } }, texte) : null);

/** Le champ « Raison (facultative) » : 100 caractères au plus (la case refuse le 101e, la base aussi), Entrée enregistre, Échap ferme. `surTexte` garde la frappe d'un redessin à l'autre.
 *  `obligatoire` (178, bon déjà facturé) : « Pourquoi est-ce normal ? », demandé AVANT d'acquitter, avec « Acquitter » et « Annuler ». */
function champRaison({ texte, enCours, erreur, obligatoire = false }, { surTexte, enregistrer, fermer }) {
  const nom = obligatoire ? T.pourquoi : T.raison;
  const compteur = h('span', { class: 'aide', dataset: { role: 'raison-compteur' } }, '');
  const compter = (v) => { compteur.textContent = `${Array.from(v).length} / ${RAISON_ACQUITTEMENT_MAX}`; };
  compter(texte);
  return h('div', { class: 'controle-raison', dataset: { role: 'raison-acquittement' } },
    h('input', { type: 'text', class: 'champ', maxlength: RAISON_ACQUITTEMENT_MAX, placeholder: nom, 'aria-label': nom, 'aria-required': obligatoire ? 'true' : null, value: texte, disabled: enCours, style: obligatoire ? { flex: '1 1 320px' } : null, dataset: { champ: 'raison-acquittement' },
      oninput: (e) => { compter(e.target.value); surTexte(e.target.value); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); enregistrer(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); } } }),
    compteur, obligatoire ? bouton('annuler-raison', T.fermer, () => fermer(), { enCours }) : null, bouton('enregistrer-raison', obligatoire ? T.acquitter : T.enregistrer, () => enregistrer(), { enCours }), message(erreur));
}

/**
 * Ce que la ligne d'un contrôle ajoute : { mot, bulleTitre, detail, gestes } (null = rien, la ligne reste celle d'avant).
 *  - `mot` : « acquittée » à la place de « Tout va bien » ; `bulleTitre` : l'ⓘ du titre (doublons et IBAN à deux gestes) ; `detail` : sous la phrase ; `gestes` : les boutons, à droite.
 * `etat` : { peut (la vue est lue, la facture n'est pas rejetée, le compte n'est pas lecteur), moi, enCours, erreur, raison: null | { texte, enCours, erreur } , acquittable, crayonNumero, rejetable } ;
 * `gestes` : { acquitter, annuler, ouvrirRaison, surTexte, enregistrerRaison, fermerRaison, corrigerNumero, rejeter }.
 */
export function dessinPoint(c, etat, gestes) {
  const { peut = false, moi = '', enCours = false, erreur = '', raison = null } = etat;
  if (c.acquitte) {
    const separateur = () => h('span', { 'aria-hidden': 'true' }, ' · ');
    return { mot: T.acquittee, bulleTitre: null, gestes: null, detail: h('div', { class: 'controle-acquittement', dataset: { role: 'acquittement' } },
      h('p', { class: 'controle-iban-ligne' }, mentionAcquittee(c, moi),
        peut && !c.acquitte.raison && !raison && c.id !== 'document' ? [separateur(), lien('ajouter-raison', T.ajouterRaison, () => gestes.ouvrirRaison(), enCours)] : null,
        peut ? [separateur(), lien('annuler-acquittement', T.annuler, () => gestes.annuler(), enCours)] : null),
      peut && raison ? champRaison({ ...raison, enCours: enCours || raison.enCours }, { surTexte: gestes.surTexte, enregistrer: gestes.enregistrerRaison, fermer: gestes.fermerRaison }) : null, message(erreur)) };
  }
  const allume = c.etat === 'alerte' || c.etat === 'anomalie';
  const autreConstat = c.acquitteAutreConstat ? h('p', { class: 'controle-iban-ligne', dataset: { role: 'deja-acquittee' } }, 'Déjà acquittée le ',
    jour(c.acquitteAutreConstat.le) ?? valeurManquante(BULLE_DATE_ACQUITTE, 'Date de l’acquittement'), ', mais la valeur a changé') : null;
  if (!peut) return { mot: null, bulleTitre: null, gestes: null, detail: autreConstat };
  const doublon = allume && (c.id === 'doublon' || c.id === 'doublon_contenu');
  const explique = EXPLICATION_OBLIGATOIRE.includes(c.id);
  if (explique && raison && etat.acquittable) {
    return { mot: null, bulleTitre: null, gestes: null, detail: h('div', {}, autreConstat, champRaison({ ...raison, enCours: enCours || raison.enCours, obligatoire: true }, { surTexte: gestes.surTexte, enregistrer: gestes.enregistrerRaison, fermer: gestes.fermerRaison })) };
  }
  const boutons = [
    doublon && c.memeNumero && etat.crayonNumero ? bouton('corriger-numero-du-point', T.corrigerNumero, () => gestes.corrigerNumero(), { enCours, nomIcone: 'pencil' }) : null,
    etat.acquittable ? bouton('acquitter', c.id === 'document' ? T.bienUneFacture : explique ? T.acquitterEtc : T.acquitter, () => (explique ? gestes.ouvrirRaison() : gestes.acquitter()), { enCours, titre: c.id === 'document' ? '' : c.titre, grand: c.id === 'iban' && c.reconnaissable === true }) : null,
    doublon && etat.rejetable ? bouton('rejeter-depuis-le-point', T.rejeter, () => gestes.rejeter(), { enCours, nomIcone: 'x' }) : null,
  ].filter(Boolean);
  return {
    mot: null, detail: autreConstat,
    bulleTitre: !boutons.length ? null : doublon ? (c.memeNumero ? BULLE_MEME_NUMERO : BULLE_AUTRE_DOUBLON) : c.id === 'iban' && c.reconnaissable === true && etat.acquittable ? BULLE_TITRE_IBAN : null,
    gestes: boutons.length ? h('div', { class: 'controle-gestes', dataset: { role: 'gestes-du-point' } }, h('div', { class: 'groupe-boutons' }, boutons), message(erreur)) : null,
  };
}
