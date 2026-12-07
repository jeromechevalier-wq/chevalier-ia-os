// Les règles propres à un fournisseur : un fichier par fournisseur dans ce dossier, branché ici. Chaque fichier commence par « CODE SPÉCIFIQUE AU FOURNISSEUR X ».
// Une règle ne s'applique que si le fournisseur est reconnu (SIREN, ou mot du nom) ; sinon la lecture est exactement celle de tout le monde (test dédié).
// Aucun appel IA en plus : la règle ajoute seulement une consigne au même appel. Le fournisseur est reconnu AVANT l'appel (texte du PDF ou XML Factur-X) ;
// un PDF scanné (sans texte) n'a pas de règle, faute de savoir de qui il vient avant de le lire.
import simc from './simc.js';

export const REGLES_FOURNISSEURS = Object.freeze([simc]);

const normaliser = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const chiffres = (s) => String(s ?? '').replace(/\D/g, '');

/** Rend la règle du fournisseur reconnu, ou null. `indices` : { nom, siret, siren, texte } (tout est facultatif). */
export function regleDuFournisseur({ nom = null, siret = null, siren = null, texte = null } = {}, regles = REGLES_FOURNISSEURS) {
  const s9 = chiffres(siren).length === 9 ? chiffres(siren) : chiffres(siret).length === 14 ? chiffres(siret).slice(0, 9) : null;
  const nomsEtTexte = `${normaliser(nom)} ${normaliser(texte)}`;
  const mots = new Set(nomsEtTexte.split(/[^a-z0-9]+/).filter(Boolean));
  const tous = chiffres(texte);
  for (const r of regles) {
    if (s9 && r.sirens.includes(s9)) return r;
    if (r.sirens.some((x) => x && tous.includes(x))) return r;
    if (r.motsNom.some((m) => mots.has(normaliser(m)))) return r;
  }
  return null;
}
