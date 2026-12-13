// Les règles propres à un fournisseur : un fichier par fournisseur dans ce dossier, branché ici. Chaque fichier commence par « CODE SPÉCIFIQUE AU FOURNISSEUR X ».
// Une règle ne s'applique que si le fournisseur est reconnu : son SIREN (champ lu, ou écrit dans le texte comme un numéro isolé), un en-tête propre à ses factures, ou son nom quand c'est
// le champ « fournisseur » d'un XML Factur-X. Jamais un mot n'importe où dans le texte. Sinon la lecture est exactement celle de tout le monde (test dédié).
// Une règle peut fournir `lire(pages)` (lecture par code, sans IA) et une consigne pour les appels à l'IA. Un PDF scanné (sans texte) n'a pas de règle.
import simc from './simc.js';
import denier from './denier.js';

export const REGLES_FOURNISSEURS = Object.freeze([simc, denier]);

const normaliser = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const chiffres = (s) => String(s ?? '').replace(/\D/g, '');
/** Le SIREN écrit dans un texte, seul ou suivi des 5 chiffres du SIRET, jamais au milieu d'une suite de chiffres. */
const sirenEcrit = (siren, texte) => new RegExp(`(?<!\\d)${siren.slice(0, 3)}[ .|]{0,3}${siren.slice(3, 6)}[ .|]{0,3}${siren.slice(6)}(?:[ .|]{0,3}\\d{5})?(?!\\d)`).test(texte);

/** Rend la règle du fournisseur reconnu, ou null. `indices` : { nom, siret, siren, texte } (tout est facultatif). */
export function regleDuFournisseur({ nom = null, siret = null, siren = null, texte = null } = {}, regles = REGLES_FOURNISSEURS) {
  const s9 = chiffres(siren).length === 9 ? chiffres(siren) : chiffres(siret).length === 14 ? chiffres(siret).slice(0, 9) : null;
  const mots = new Set(normaliser(nom).split(/[^a-z0-9]+/).filter(Boolean));
  const t = String(texte ?? '');
  for (const r of regles) {
    if (s9 && r.sirens.includes(s9)) return r;
    if (r.sirens.some((x) => x && sirenEcrit(x, t))) return r;
    if ((r.entetes ?? []).some((e) => e.test(t))) return r;
    if (r.motsNom.some((m) => mots.has(normaliser(m)))) return r;
  }
  return null;
}
