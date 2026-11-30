// Code partagé des modules Achats (A49, 29/11/2026) : créer un fournisseur AVANT sa première facture (bouton jaune « + Fournisseur » de l'écran Fournisseurs et du volet).
// Règles pures (aucun réseau, aucun écran) : contrôle de la saisie (mêmes clés que la base : SIREN par Luhn, SIRET par Luhn ou règle de La Poste, IBAN par modulo 97),
// corps envoyé, messages. L'envoi passe par les actions métier (js/os/actions-metier.js) : `creer_fournisseur` et `chercher_entreprise`, par la porte seulement
// (chez Supabase, le bouton est grisé avec sa raison).
// L'IBAN donné ici n'est jamais vérifié d'office : il arrive « IBAN à vérifier », sauf si la case « Je viens de le vérifier avec lui au téléphone » est cochée
// (la base trace alors la vérification avec le motif « vérifié par téléphone à la création ») ; un IBAN déjà vérifié pour un autre fournisseur reste « IBAN suspect ».
import { ETATS_IBAN, ibanValide, luhnValide, normaliserIban, siretValide, PREFIXE_SIRET_EXCEPTION } from '../achatsfactures/controles.js';
import { MESSAGE_IBAN_SAISI_INVALIDE } from './gestes-iban.js';

export const LIBELLE_PLUS = 'Fournisseur';
export const TITRE_NOUVEAU = 'Nouveau fournisseur';
export const LIBELLE_CREER = 'Créer le fournisseur';
export const LIBELLE_CASE = 'Je viens de le vérifier avec lui au téléphone';
export const AIDE_CASE = 'Coche seulement si tu viens d’appeler le fournisseur à un numéro que tu connais déjà et qu’il t’a dicté le même IBAN. Sans la case, l’IBAN arrive « IBAN à vérifier ».';
export const LIMITE_TEXTE = 200;

export const MESSAGES_NOUVEAU = Object.freeze({
  numero: 'Indique le SIREN (9 chiffres) ou le SIRET (14 chiffres).',
  longueur: 'Le SIREN a 9 chiffres, le SIRET en a 14.',
  siren: 'Ce SIREN n’est pas valide : vérifie-le chiffre par chiffre.',
  siret: 'Ce SIRET n’est pas valide : vérifie-le chiffre par chiffre.',
  nom: 'Indique le nom de l’entreprise.',
  long: `${LIMITE_TEXTE} caractères au plus.`,
  email: 'Cet e-mail n’est pas valide.',
  iban: MESSAGE_IBAN_SAISI_INVALIDE,
  case: 'Sans IBAN, il n’y a rien à vérifier : décoche la case ou indique l’IBAN.',
});

/** Le numéro tapé, chiffres seulement (« 123 456 782 » → « 123456782 »). */
export const chiffresDe = (brut) => String(brut ?? '').replace(/\D/g, '');

/** SIREN (9 chiffres, clé de Luhn ; La Poste comprise) ou SIRET (14 chiffres, controles.js). Même règle que la base (siret_valide de 028). */
export function numeroValide(chiffres) {
  if (/^\d{9}$/.test(chiffres)) return chiffres === PREFIXE_SIRET_EXCEPTION || luhnValide(chiffres);
  return /^\d{14}$/.test(chiffres) && siretValide(chiffres);
}

/** Le premier problème de la saisie (message français), ou null. `v` : { numero, nom, ville, email, iban, verifie }. */
export function verifierNouveauFournisseur(v) {
  const n = chiffresDe(v.numero);
  if (!n) return MESSAGES_NOUVEAU.numero;
  if (n.length !== 9 && n.length !== 14) return MESSAGES_NOUVEAU.longueur;
  if (!numeroValide(n)) return n.length === 9 ? MESSAGES_NOUVEAU.siren : MESSAGES_NOUVEAU.siret;
  const nom = String(v.nom ?? '').trim();
  if (!nom) return MESSAGES_NOUVEAU.nom;
  if (nom.length > LIMITE_TEXTE) return `Le nom : ${MESSAGES_NOUVEAU.long}`;
  if (String(v.ville ?? '').trim().length > LIMITE_TEXTE) return `La ville : ${MESSAGES_NOUVEAU.long}`;
  const email = String(v.email ?? '').trim();
  if (email && (email.length > 300 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return MESSAGES_NOUVEAU.email;
  const iban = normaliserIban(v.iban);
  if (iban && !ibanValide(iban)) return MESSAGES_NOUVEAU.iban;
  if (v.verifie === true && !iban) return MESSAGES_NOUVEAU.case;
  return null;
}

/** Corps de `creer_fournisseur` : les facultatifs vides ne sont pas envoyés ; la case vaut vrai ou faux. Lève le message si la saisie a un problème. */
export function corpsNouveauFournisseur(v) {
  const probleme = verifierNouveauFournisseur(v);
  if (probleme) throw new Error(probleme);
  const corps = { siren: chiffresDe(v.numero), nom: String(v.nom).trim(), verifie_au_telephone: v.verifie === true };
  const ville = String(v.ville ?? '').trim();
  const email = String(v.email ?? '').trim();
  const iban = normaliserIban(v.iban);
  if (ville) corps.ville = ville;
  if (email) corps.email = email;
  if (iban) corps.iban = iban;
  return corps;
}

/** Le message court après la création : le nom, et l'état de l'IBAN s'il y en a un (mots du lexique IBAN). */
export const messageCree = (nom, etat) => `Fournisseur ajouté : ${nom}${ETATS_IBAN[etat] ? ` · ${ETATS_IBAN[etat].mot}` : ''}`;

/** Ce que dit l'annuaire officiel sous le numéro (rien ne bloque : sans réponse, on remplit à la main). */
export function texteAnnuaire(r) {
  if (!r || r.disponible !== true) return 'L’annuaire officiel ne répond pas : remplis le nom et la ville à la main.';
  if (r.trouve !== true) return 'Ce numéro n’est pas dans l’annuaire officiel : remplis le nom et la ville à la main.';
  return `Trouvé dans l’annuaire officiel : nom et ville pré-remplis, vérifie-les.${r.actif === false ? ' Attention : d’après l’annuaire, cet établissement est fermé.' : ''}`;
}

/**
 * Les gestes de la fenêtre, branchés sur les actions métier. `actions` : { appelerActionMetier } (ou une fonction qui le rend) ; `supabase` : la base est-elle Supabase ?
 * `chercher(numero)` ne lève jamais (annuaire muet = { disponible: false }) ; `creer(v)` lève le message français d'un refus (SIREN en double : code
 * `fournisseur_existe` et `detail` = l'identifiant de la fiche existante).
 */
export function creerGestesFournisseur({ actions, supabase = false }) {
  const appeler = (nom, corps) => (typeof actions === 'function' ? actions() : actions).appelerActionMetier(nom, corps);
  return {
    supabase,
    async chercher(numero) {
      const n = chiffresDe(numero);
      if (supabase || !numeroValide(n)) return { disponible: false };
      try { return await appeler('chercher_entreprise', { numero: n }); } catch { return { disponible: false }; }
    },
    async creer(v) {
      if (supabase) throw new Error(MESSAGE_PAS_POSSIBLE);
      return appeler('creer_fournisseur', corpsNouveauFournisseur(v));
    },
  };
}
export const MESSAGE_PAS_POSSIBLE = 'Pas encore possible avec cette base.';
