// B3 (22/12/2026) : le contact du fournisseur LU sur la facture (personne que le vendeur désigne comme contact du client : nom, fonction, téléphone, e-mail tels qu'imprimés).
// Fichier PUR, sans import : copié vers le serveur (scripts/preparer-fonctions.js → functions/partage/achats-contact-lu.js) pour que l'assistant dise les MÊMES phrases que l'écran.
// Trois états, jamais de supposition : « lu » (la clé porte au moins une valeur), « pas_ecrit » (la clé existe à null : la lecture l'a cherché, rien n'est écrit),
// « pas_cherche » (pas de clé : facture lue avant cette règle, facture électronique, règle par code qui ne relève pas le contact, saisie à la main).
// La valeur lue n'est jamais modifiée : l'ajout aux contacts du fournisseur passe par la porte `ajouter_contact_fournisseur` (078), sur un clic de la personne.

export const TEXTES_CONTACT_LU = Object.freeze({
  titre: 'Contact du fournisseur (lu sur la facture)',
  pasEcrit: 'Pas de contact écrit sur cette facture.',
  pasCherche: 'Le contact n’a pas été cherché sur cette facture.',
  sansFiche: 'Pour l’ajouter aux contacts, le fournisseur doit d’abord être reconnu.',
  bouton: '+ Ajouter aux contacts du fournisseur',
  deja: '✓ Déjà dans les contacts du fournisseur',
  ajoute: 'Contact ajouté.',
  panne: '✕ Le contact n’a pas pu être ajouté. Rien n’est perdu : réessaie.',
  reessayer: 'Réessayer',
  aLaMain: 'Ajoute-le à la main dans les Négociations du fournisseur.',
});

/** Les refus de la porte des contacts (078) : ce ne sont pas des pannes, « Réessayer » n'y changerait rien ; la phrase de la porte est montrée telle quelle. */
export const REFUS_CONTACT = Object.freeze(['contact_vide', 'email_invalide', 'telephone_invalide', 'texte_trop_long', 'trop_de_contacts', 'contact_en_double', 'fournisseur_introuvable', 'champs_invalides', 'qui_obligatoire']);

const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Le contact lu, rangé ({ nom, fonction, telephone, email }, champ absent = null), ou null s'il ne porte aucune valeur. */
export function contactRange(v) {
  if (!v || typeof v !== 'object') return null;
  const c = { nom: texte(v.nom), fonction: texte(v.fonction), telephone: texte(v.telephone), email: texte(v.email) };
  return c.nom || c.telephone || c.email ? c : null;   // même condition que la porte (078) : une fonction seule n'est pas un contact
}

/** L'état du contact d'une extraction : { etat: 'lu' | 'pas_ecrit' | 'pas_cherche', contact } (contact : seulement pour « lu »). */
export function etatContact(extraction) {
  const ex = extraction && typeof extraction === 'object' ? extraction : null;
  if (!ex || !Object.hasOwn(ex, 'contact_fournisseur')) return { etat: 'pas_cherche', contact: null };
  const contact = contactRange(ex.contact_fournisseur);
  return contact ? { etat: 'lu', contact } : { etat: 'pas_ecrit', contact: null };
}

/** La phrase d'un contact absent (bulle de « – ⓘ » à l'écran, `contactFournisseurExplication` pour l'assistant) ; null pour un contact lu. */
export const explicationContact = (etat) => (etat === 'pas_ecrit' ? TEXTES_CONTACT_LU.pasEcrit : etat === 'pas_cherche' ? TEXTES_CONTACT_LU.pasCherche : null);

const chiffres = (v) => String(v ?? '').replace(/[^0-9]/g, '');
const nomCompare = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '');

/**
 * Le contact lu est-il DÉJÀ parmi les contacts actifs du fournisseur ? Mêmes comparaisons que `contact_fournisseur_en_double` (078) : même e-mail sans la casse, OU mêmes chiffres de
 * téléphone. Seul un nom lu (ni téléphone ni e-mail) : un contact qui porte exactement ce nom (majuscules, accents et espaces ignorés). Jamais « à peu près ».
 */
export function contactDejaConnu(contact, actifs) {
  const c = contactRange(contact);
  if (!c || !Array.isArray(actifs)) return false;
  const mail = c.email ? c.email.toLowerCase() : null;
  const tel = c.telephone ? chiffres(c.telephone) : '';
  if (mail || tel) return actifs.some((x) => (mail && texte(x?.email)?.toLowerCase() === mail) || (tel !== '' && chiffres(x?.telephone) === tel));
  const nom = c.nom ? nomCompare(c.nom) : '';
  return nom !== '' && actifs.some((x) => nomCompare(x?.nom) === nom);
}

/** Le corps de l'action `ajouter_contact_fournisseur` : les valeurs LUES (ni la fonction, qui n'a pas de colonne, ni `principal` : la porte décide). */
export const corpsAjoutContact = (fournisseurId, contact) => {
  const c = contactRange(contact) ?? {};
  return { fournisseur_id: fournisseurId, nom: c.nom ?? null, telephone: c.telephone ?? null, email: c.email ?? null };
};

/** La phrase d'un refus : celle de la porte ; pour une valeur imprimée que la porte n'accepte pas (téléphone, e-mail, nom trop long), elle dit aussi quoi faire (la carte n'a pas de crayon). */
export function phraseRefus(e) {
  const base = String(e?.message ?? '').trim() || TEXTES_CONTACT_LU.panne;
  return ['telephone_invalide', 'email_invalide', 'texte_trop_long'].includes(e?.code ?? e?.codeServeur) ? `${base} ${TEXTES_CONTACT_LU.aLaMain}` : base;
}

/** Un échec de l'ajout : 'refus' (la porte a refusé, sa phrase est dite, sans « Réessayer »), 'doublon' (déjà là : on relit) ou 'panne' (réseau, serveur : « Réessayer »). */
export function natureEchec(e) {
  const code = e?.code ?? e?.codeServeur ?? null;
  if (code === 'contact_en_double') return 'doublon';
  if (code === 'pas_installe') return 'refus';   // base sans 078 : « Pas disponible pour l’instant. », réessayer n'y changerait rien
  return REFUS_CONTACT.includes(code) ? 'refus' : 'panne';
}
