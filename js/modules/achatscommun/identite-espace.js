// Code partagé des modules Achats (PR A41, 29/11/2026) : l'IDENTITÉ de l'espace qui reçoit les factures d'achat (contrôle « Destinataire » de l'Examiner et des pastilles).
// Source : le champ facultatif `identite_destinataire` de reglages_maison/ecran (js/os/comptes-maison.js), écrit par le SDK d'administration seulement.
// Elle n'est JAMAIS écrite dans le dépôt (public) : ce fichier ne fait que la ranger et la vérifier. Champ absent ou mal formé : null (destinataire « non vérifié », comme avant).
// Forme attendue : { nom: texte, siret?: 14 chiffres, siren?: 9 chiffres, noms?: [textes], adresse_mots?: [textes] } ; il faut un SIREN valide (donné, ou les 9 premiers chiffres du SIRET).
import { identiteEcranBrut } from '../../os/comptes-maison.js';

const LONGUEUR_MAX = 120;
const MOTS_MAX = 10;

/** Clé de Luhn (SIREN et SIRET). */
function luhn(chiffres) {
  let somme = 0;
  for (let i = 0; i < chiffres.length; i++) {
    let n = Number(chiffres[chiffres.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    somme += n;
  }
  return somme % 10 === 0;
}
const texte = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LONGUEUR_MAX) : '');
const textes = (v) => (Array.isArray(v) ? v.map(texte).filter(Boolean).slice(0, MOTS_MAX) : []);
const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * L'identité rangée pour controleDestinataire (js/modules/achatsfactures/controles.js) : { nom, noms, siren, siret, adresseMots }, ou null.
 * SIRET : 14 chiffres à la clé juste (exception publique de La Poste : 356000000…). SIREN : celui donné (9 chiffres, clé juste), sinon le début du SIRET.
 * Un SIREN donné qui n'est pas le début du SIRET donné : null (jamais une identité incohérente).
 */
export function rangerIdentite(brut) {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null;
  const nom = texte(brut.nom);
  const siretBrut = typeof brut.siret === 'string' ? brut.siret.replace(/\s/g, '') : '';
  const siret = /^\d{14}$/.test(siretBrut) && (siretBrut.startsWith('356000000') || luhn(siretBrut)) ? siretBrut : null;
  const sirenBrut = typeof brut.siren === 'string' ? brut.siren.replace(/\s/g, '') : '';
  const siren = /^\d{9}$/.test(sirenBrut) && luhn(sirenBrut) ? sirenBrut : siret ? siret.slice(0, 9) : null;
  if (!nom || !siren || (siret && siret.slice(0, 9) !== siren)) return null;
  return Object.freeze({ nom, noms: Object.freeze([nom, ...textes(brut.noms)]), siren, siret, adresseMots: Object.freeze(textes(brut.adresse_mots).map(sansAccents).filter(Boolean)) });
}

/** L'identité de l'espace, lue dans les réglages de la maison (null si absente ou mal formée). */
export const identiteEspace = () => rangerIdentite(identiteEcranBrut());
