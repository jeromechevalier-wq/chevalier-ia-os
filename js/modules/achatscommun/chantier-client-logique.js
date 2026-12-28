// Le client d'un chantier = une fiche des personnes et organisations (spec « bloc Client ») : la LOGIQUE PURE. Aucun réseau, aucun écran : ce que montre le bloc « Client » selon le cas, ce qu'il faut envoyer
// quand on enregistre la case (rien, quand rien n'a changé), et la forme des liens. Les règles métier restent dans la base (migration 213).

import { BULLE_VIDE_LOGICIEL } from './chantiers-logique.js';

/** Les seules actions que les écrans d'un chantier envoient aux personnes et organisations. */
export const ACTIONS_CLIENT = Object.freeze(['choix_avec_qui', 'lire_fiche', 'creer_personne', 'creer_organisation', 'modifier_fiche']);
/** Le genre d'une fiche se déduit de son type (copie du serveur, base/crmsql-base.js : un test les compare). */
export const GENRE_DU_TYPE = Object.freeze({ client_particulier: 'personne', salarie: 'personne', client_entreprise: 'organisation', fournisseur: 'organisation', organisme: 'organisation' });
export const TYPES_CONTACT = Object.freeze(['client_particulier', 'salarie']);
const NOM_DU_GENRE = Object.freeze({ organisation: 'Organisation', personne: 'Personne' });

export const TEXTES_CLIENT = Object.freeze({
  sansChoix: 'Choisis une fiche dans la liste, « + Créer », ou vide la case.',
  incomplet: 'Donne un nom et un type à la nouvelle fiche, ou vide la case.',
  panne: 'Les coordonnées du client n’ont pas pu être lues. Réessaie.',
  echec: 'L’enregistrement n’a pas marché. Réessaie dans un instant.',
  inconnu: 'On ne sait pas si la fiche a été créée : cherche-la dans la liste.',
  ficheIllisible: 'La fiche n’a pas pu être lue. Réessaie dans un instant.',
  pasChezCeClient: 'Cette personne n’est pas rattachée à ce client.',
  vautClient: 'Vaut pour tous les chantiers de ce client.',
  vautContact: 'Vaut pour tous les chantiers de ce contact.',
  archivee: 'fiche archivée',
  relier: 'Relier à une fiche',
  retirerContact: 'Retirer ce contact',
});

export const BULLES_CLIENT = Object.freeze({
  telephone: 'Téléphone non saisi : ajoute-le avec son stylo.',
  email: 'E-mail non saisi : ajoute-le avec son stylo.',
  telephoneSansStylo: 'Téléphone non saisi.',
  emailSansStylo: 'E-mail non saisi.',
  aRelier: 'Relie le client à une fiche pour le saisir.',
  sansClient: 'Choisis d’abord le client.',
  contact: 'Contact non choisi : ajoute-le avec son stylo.',
  contactSansStylo: 'Contact non choisi.',
  particulier: 'Un particulier n’a pas de contact.',
  contactParti: 'Ce contact ne travaille plus chez ce client : choisis-en un autre.',
});

const pris = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** « tel: » : des chiffres et « + » seulement ; null quand il n'y a aucun chiffre. */
export function lienTel(v) {
  // « +33 (0)6 … » : après un indicatif, le 0 entre parenthèses ne se compose pas (même règle que les fiches des personnes).
  const n = String(v ?? '').replace(/^(\s*(?:\+|00)[\d\s.-]*)\(0\)/, '$1').replace(/[^0-9+]/g, '');
  return /[0-9]/.test(n) ? `tel:${n}` : null;
}
/** « mailto: » : une adresse de forme valide seulement (sinon le texte reste un texte). */
export function lienMail(v) {
  const t = pris(v);
  return t && /^[^\s@?&#%]+@[^\s@?&#%]+\.[^\s@?&#%]+$/.test(t) ? `mailto:${t}` : null;
}

/**
 * Le bloc « Client » selon le cas. `lecture` : { etat: 'lue' | 'panne', ligne } (`ligne` = celle de v_chantiers_fiche_client, null si le chantier n'est pas relié). La vue absente n'arrive pas ici
 * (la fiche garde alors sa ligne « Client » d'avant). Rend { lignes, relier, retirerContact, phrase }. Une ligne : { cle, libelle, texte, sous, lien, bulle, stylo: null | 'case' | 'coordonnee', sansStylo }.
 */
export function blocClient({ chantier, lecture, modifiable }) {
  const nom = pris(chantier.client);
  const ligne = (cle, libelle, x = {}) => ({ cle, libelle, texte: null, sous: null, lien: null, bulle: null, stylo: null, sansStylo: false, ...x });
  const miroir = typeof chantier.recu?.client === 'string'; // 223 : le client vient du logiciel de chantier, même vide
  const recu = pris(chantier.recu?.client);
  const videLaBas = miroir && !recu ? BULLE_VIDE_LOGICIEL : null;
  const rendre = (lignes, x = {}) => ({ lignes, relier: false, retirerContact: false, phrase: null, ...x });
  if (lecture.etat === 'panne') return rendre([ligne('client', 'Client', { texte: nom })], { phrase: TEXTES_CLIENT.panne });
  const f = lecture.ligne;
  if (!f) { // pas relié : aucun client, ou un nom écrit à la main
    const manque = (cle, libelle) => ligne(cle, libelle, { bulle: nom ? BULLES_CLIENT.aRelier : BULLES_CLIENT.sansClient });
    return rendre([
      ligne('client', 'Client', { texte: nom, bulle: videLaBas, stylo: modifiable && !miroir ? 'case' : null, sansStylo: Boolean(nom) || miroir }),
      manque('client-tel', 'Téléphone'), manque('client-mail', 'E-mail'), manque('contact', 'Contact'),
    ], { relier: modifiable && (Boolean(nom) || miroir) });
  }
  const ecrire = modifiable && !f.archivee;
  const coordonnee = (cle, libelle, valeur, type, stylo) => ligne(cle, libelle, {
    texte: pris(valeur), lien: type === 'telephone' ? lienTel(valeur) : lienMail(valeur),
    bulle: pris(valeur) ? null : BULLES_CLIENT[stylo ? type : `${type}SansStylo`], stylo: stylo ? 'coordonnee' : null,
  });
  const lignes = [
    // Nom reçu : c'est lui qu'on montre ; s'il diffère de celui de la fiche, la fiche est nommée dessous. Le stylo ne change que la fiche reliée.
    ligne('client', 'Client', { texte: miroir ? recu : pris(f.nom) ?? nom, bulle: videLaBas, sous: [NOM_DU_GENRE[f.genre], f.archivee ? TEXTES_CLIENT.archivee : null, miroir && pris(f.nom) && recu !== pris(f.nom) ? `fiche « ${pris(f.nom)} »` : null].filter(Boolean).join(' · '), stylo: modifiable ? 'case' : null }),
    coordonnee('client-tel', 'Téléphone', f.telephone, 'telephone', ecrire),
    coordonnee('client-mail', 'E-mail', f.email, 'email', ecrire),
  ];
  if (f.genre === 'personne') return rendre([...lignes, ligne('contact', 'Contact', { bulle: BULLES_CLIENT.particulier })]);
  const contact = pris(f.contact_nom);
  const parti = Boolean(f.contact_personne_id) && !contact;
  lignes.push(ligne('contact', 'Contact', {
    texte: contact, sous: contact && f.contact_archive ? TEXTES_CLIENT.archivee : null, stylo: ecrire ? 'case' : null,
    bulle: contact ? null : parti ? BULLES_CLIENT.contactParti : ecrire ? BULLES_CLIENT.contact : BULLES_CLIENT.contactSansStylo,
  }));
  if (contact) {
    const s = ecrire && !f.contact_archive;
    lignes.push(coordonnee('contact-tel', 'Tél. contact', f.contact_telephone, 'telephone', s), coordonnee('contact-mail', 'E-mail contact', f.contact_email, 'email', s));
  }
  return rendre(lignes, { retirerContact: ecrire && parti });
}

/** Les codes d'un refus dont la phrase est écrite par notre serveur, même sans `details.code`. */
const REFUS_ECRITS = /(permission-denied|unauthenticated|failed-precondition|resource-exhausted|invalid-argument)$/;
/** La phrase à montrer : celle du serveur quand c'est bien un refus de sa part ; sinon une phrase à nous (jamais un texte technique en anglais). */
export function phraseEchec(e) {
  const refus = Boolean(e?.details?.code) || REFUS_ECRITS.test(String(e?.code ?? ''));
  return refus && typeof e.message === 'string' && e.message ? e.message.replace(/\s*\[\d{3}\]$/, '') : TEXTES_CLIENT.echec; // la bibliothèque colle « [400] » derrière la phrase
}

/** L'état de la case à son ouverture : la fiche déjà choisie, ou le texte déjà écrit. */
export const etatOuverture = ({ choix = null, texteDepart = '' } = {}) => ({ cle: choix?.cle ?? null, texte: String(choix?.nom ?? texteDepart ?? '') });

/**
 * Ce qu'« Enregistrer » doit faire de la case, comparée à son ouverture : « rien » (rien n'a changé, même sur une fiche archivée ou un nom écrit à la main) ; « retirer » (la case était remplie et a été
 * vidée) ; « choisir » ; « creer » ; « incomplet » (fiche à créer sans nom ou sans type) ; « sans_choix » (du texte tapé sans fiche choisie).
 */
export function decisionCase(ouverture, etat, complete) {
  if (etat.creation) return complete(etat.creation) ? { sorte: 'creer', creation: etat.creation } : { sorte: 'incomplet' };
  if (etat.choix) return etat.choix.cle === ouverture.cle ? { sorte: 'rien' } : { sorte: 'choisir', choix: etat.choix };
  const texte = String(etat.texte ?? '').trim();
  if (texte === ouverture.texte.trim()) return { sorte: 'rien' };
  return texte === '' ? { sorte: 'retirer' } : { sorte: 'sans_choix' };
}

/** Les champs de `modifier_chantier` pour le client. `relie` : le genre de la fiche reliée à l'ouverture, ou null (nom écrit à la main). */
export function champsDuClient(decision, choix, relie) {
  if (decision === 'retirer') return relie ? { [`${relie}_id`]: null } : { client: null };
  return { [`${choix.genre}_id`]: choix.id };
}

/** Classe l'échec d'un appel aux personnes et organisations (HttpsError : `details.code`, jamais la phrase). « inconnu » : la réponse s'est perdue. */
export function classerEchecFiche(erreur) {
  const code = erreur?.details?.code ?? '';
  if (code === 'doublon_nom' || code === 'siren_en_double') {
    const f = erreur.details.fiche_existante;
    return { sorte: 'doublon', ficheExistante: f && typeof f.id === 'string' && ['personne', 'organisation'].includes(f.genre) ? { genre: f.genre, id: f.id } : null };
  }
  if (!code && /(unavailable|internal|deadline-exceeded|unknown)$/.test(String(erreur?.code ?? ''))) return { sorte: 'inconnu', code };
  return { sorte: 'refus', code };
}
