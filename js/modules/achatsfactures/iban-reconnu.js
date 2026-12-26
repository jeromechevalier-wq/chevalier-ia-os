// A2-3 (15/12/2026) : l'ÉCRAN de « Je reconnais ce nouvel IBAN », sur la ligne « IBAN » de « Nos contrôles » d'une facture (dessin validé le 15/12/2026 :
// A2-bouton-iban-clair.png et -sombre.png du dossier des specs, bloc 2 « avant le clic », bloc 3 « après le clic »).
// L'écran ne calcule RIEN : tout vient de `controleIban` (controles.js, A2-2) : reconnaissable, ibanHabituelMasque, ibanFactureMasque, nbFacturesMemeIban, nbFacturesIbanHabituel,
// reconnuLe, reconnuPar, parOu, reconnaissanceId. Ici : seulement la mise en forme, les textes et les deux gestes (avec leurs états « Enregistrement… » et leur message d'erreur).
// Pas de bouton (ni de lien) quand la vue des IBAN reconnus n'a pas pu être lue (`lisible` faux : base Supabase, migration 093 pas installée, lecture coupée) : le contrôle reste celui d'avant.
import { h, valeurManquante } from '../../os/ui.js';
import { parQui } from '../achatscommun/qui-quand.js';
import { dateFr } from './logique.js';

/** Une adresse e-mail d'allure correcte : sans elle, on ne sait pas QUI a reconnu l'IBAN (la case montre « – ⓘ », jamais un nom inventé). */
export const estAdresseCourriel = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v ?? '').trim());

export const LIBELLE_RECONNAITRE = 'Je reconnais ce nouvel IBAN';
export const LIBELLE_ENREGISTREMENT = 'Enregistrement…';
export const LIBELLE_NE_PLUS_RECONNAITRE = 'Ne plus reconnaître cet IBAN';
export const ERREUR_PAR_DEFAUT = 'Impossible d’enregistrer. Réessaie.';
export const BULLE_DATE_RECONNUE = 'La date de cette reconnaissance n’a pas pu être lue.';
export const BULLE_PERSONNE_RECONNUE = 'La personne qui a reconnu cet IBAN n’est pas connue.';
export const BULLE_IBAN_FACTURE = 'L’IBAN de cette facture n’a pas pu être affiché en toute sécurité : compare avec le PDF.';
export const BULLE_IBAN_HABITUEL = 'Aucun IBAN habituel n’a pu être lu sur les factures de ce fournisseur qui comptent.'; // Contrôles 1 (22/12/2026) : « qui comptent » au lieu de « déjà acceptées »

/** Les phrases de refus de la porte (le code vient du serveur) ; tout autre cas (réseau, refus inconnu) : la phrase par défaut. */
export const MESSAGES_REFUS = Object.freeze({
  iban_non_reconnaissable: 'Cette facture n’a pas d’IBAN complet à reconnaître.',
  fournisseur_non_identifie: 'Le fournisseur de cette facture n’est pas identifié : corrige son numéro avant de reconnaître l’IBAN.',
  facture_refusee: 'Une facture rejetée ne sert pas à reconnaître un IBAN.',
  facture_de_test: 'Une facture de test ne sert pas à reconnaître un IBAN.',
  facture_avoir: 'Un avoir ne sert pas à reconnaître un IBAN.',
});
export const messageRefusIban = (e) => MESSAGES_REFUS[e?.code] ?? ERREUR_PAR_DEFAUT;

/** « FR76 •••• 4821 » (forme du contrôle) → « FR76 •••• •••• •••• 4821 » (forme du dessin). Un IBAN jamais écrit en entier. Valeur absente ou de forme inattendue : null. */
export function afficherIbanMasque(masque) {
  const m = /^(\S{4}) •••• (\S{4})$/.exec(String(masque ?? '').trim());
  if (m) return `${m[1]} •••• •••• •••• ${m[2]}`;
  return null; // une valeur qui n'a pas la forme masquée n'est jamais montrée telle quelle : « – ⓘ »
}
// Contrôles 1 (22/12/2026, dessin page 10 validé) : « N factures qui comptent » au lieu de « N factures acceptées ».
const factures = (n) => `${n} facture${n > 1 ? 's' : ''} qui compte${n > 1 ? 'nt' : ''}`;

/** Les deux lignes de détail : « Sur cette facture : … » et « Habituel : …, sur N factures qui comptent » (une donnée absente : « – ⓘ »). */
export function lignesDetail(c) {
  const sur = afficherIbanMasque(c.ibanFactureMasque);
  const habituel = afficherIbanMasque(c.ibanHabituelMasque);
  const dejaVu = Number(c.nbFacturesMemeIban) > 0 ? `, déjà vu sur ${factures(Number(c.nbFacturesMemeIban))}` : '';
  const nbHabituel = Number(c.nbFacturesIbanHabituel) > 0 ? `, sur ${factures(Number(c.nbFacturesIbanHabituel))}` : '';
  return [
    h('p', { class: 'controle-iban-ligne', dataset: { role: 'iban-facture' } }, 'Sur cette facture : ', sur ?? valeurManquante(BULLE_IBAN_FACTURE, 'IBAN de cette facture'), sur ? dejaVu : ''),
    h('p', { class: 'controle-iban-ligne', dataset: { role: 'iban-habituel' } }, 'Habituel : ', habituel ?? valeurManquante(BULLE_IBAN_HABITUEL, 'IBAN habituel'), habituel ? nbHabituel : ''),
  ];
}

/** « IBAN reconnu le 15/12/2026 par toi » : une date ou une personne illisible devient « – ⓘ » (jamais « Invalid Date », jamais un prénom écrit en dur). */
export function phraseReconnu(c, moi) {
  const date = c.reconnuLe && !Number.isNaN(Date.parse(c.reconnuLe)) ? dateFr(c.reconnuLe) : null;
  const par = estAdresseCourriel(c.reconnuPar) ? parQui(c.reconnuPar, moi) : null;
  return h('span', { dataset: { role: 'iban-reconnu-phrase' } }, 'IBAN reconnu le ', date ?? valeurManquante(BULLE_DATE_RECONNUE, 'Date de la reconnaissance'), ' ', par ?? ['par ', valeurManquante(BULLE_PERSONNE_RECONNUE, 'Personne qui a reconnu l’IBAN')]);
}

/**
 * Ce que la ligne « IBAN » ajoute : { phrase, detail } (null = rien : la ligne reste celle d'avant).
 * `etat` : { lisible, moi, enCours, erreur } ; `gestes` : { reconnaitre, retirer, acote } ; `acote` (Acquitter 2, dessin page 10) : les boutons du point, posés à côté de « Je reconnais ce nouvel IBAN » (`acote: true` dans la réponse).
 */
export function dessinIban(c, { lisible = false, moi = '', enCours = false, erreur = '' } = {}, { reconnaitre = null, retirer = null, acote = null } = {}) {
  if (!c || c.id !== 'iban' || !lisible) return { phrase: null, detail: null };
  const message = erreur ? h('p', { class: 'erreur controle-iban-erreur', role: 'alert', dataset: { role: 'iban-erreur' } }, erreur) : null;
  // Avant le clic : l'avertissement orange, le détail et UN bouton.
  if (c.etat === 'alerte' && c.reconnaissable === true) {
    const cote = (bouton) => (acote ? h('div', { class: 'controle-iban-boutons' }, bouton, acote) : bouton);
    return { phrase: null, ...(acote ? { acote: true } : {}), detail: h('div', { class: 'controle-iban-detail', dataset: { role: 'iban-geste' } }, ...lignesDetail(c),
      cote(h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: enCours, 'aria-busy': enCours ? 'true' : 'false', dataset: { action: 'reconnaitre-iban' }, onclick: () => reconnaitre?.() },
        LIBELLE_RECONNAITRE)), message) };
  }
  // Après le clic (et sur TOUTE facture verte par reconnaissance) : la phrase datée, avec le lien discret pour revenir en arrière.
  if (c.etat === 'ok' && c.reconnaissanceId) {
    return { phrase: phraseReconnu(c, moi), detail: h('div', { class: 'controle-iban-detail', dataset: { role: 'iban-geste' } },
      h('button', { type: 'button', class: 'lien-iban', disabled: enCours, dataset: { action: 'ne-plus-reconnaitre-iban' }, onclick: () => retirer?.() }, LIBELLE_NE_PLUS_RECONNAITRE), message) };
  }
  return { phrase: null, detail: null };
}
