// T58 (23/12/2026) : UN SEUL endroit pour « ce fichier est trop gros » (la limite, le filtre, la phrase), à toutes les portes d'entrée d'une facture : e-mail relevé par le Courrier,
// « + Facture », lien d'envoi de l'assistant, porte du serveur. Fichier pur SANS import : copié tel quel dans functions/partage/ et sur la plateforme clients (scripts/preparer-fonctions.js).

/** Taille maximale d'un PDF de facture et d'une pièce jointe du Courrier : 10 Mo. */
export const TAILLE_MAX_PDF = 10 * 1024 * 1024;
/** Le filtre : vrai au-delà de la limite (10 Mo tout juste passe). */
export const tropGros = (octets) => typeof octets === 'number' && octets > TAILLE_MAX_PDF;

/** « 2,4 Mo » (virgule française, sans passer par le formatage du navigateur). */
export const tailleLisibleMo = (octets) => `${(Math.round(octets / 1024 / 1024 * 10) / 10).toString().replace('.', ',')} Mo`;
const LIMITE = tailleLisibleMo(TAILLE_MAX_PDF);

/** La phrase montrée à la personne. Taille inconnue, ou qui s'arrondit à la limite (« fait 10 Mo, maximum 10 Mo ») : la phrase sans la taille. */
export function messagePdfTropGros(octets = null) {
  const taille = tropGros(octets) ? tailleLisibleMo(octets) : null;
  return `${taille && taille !== LIMITE ? `Ce PDF fait ${taille} : c’est trop gros` : 'Ce PDF est trop gros'} (maximum ${LIMITE}). Réduis-le ou scanne-le en moins haute qualité.`;
}

const estUnPdf = (ligne) => String(ligne.type_mime ?? '').trim().toLowerCase() === 'application/pdf' || /\.pdf$/i.test(String(ligne.nom_fichier ?? '').trim());

/** Pourquoi une pièce du Courrier n'a PAS été gardée ; null pour une pièce gardée. `ligne` : une ligne de v_courrier. La même phrase à l'écran et pour l'assistant. */
export function texteNonGardee(ligne) {
  const raison = ligne.raison_non_gardee;
  if (!raison) return null;
  const octets = ligne.taille_octets === null || ligne.taille_octets === undefined || ligne.taille_octets === '' ? NaN : Number(ligne.taille_octets); // la base peut rendre un texte
  const taille = Number.isFinite(octets) && octets >= 0 ? tailleLisibleMo(octets) : null;
  if (raison === 'trop_lourde') {
    if (estUnPdf(ligne)) return `${messagePdfTropGros(octets)} Il n’a pas été enregistré.`;
    return `Pièce jointe trop lourde (${taille ? `${taille}, ` : ''}au-delà de ${LIMITE}) : non enregistrée`;
  }
  if (raison === 'type_refuse') return 'Type de fichier non enregistré';
  if (raison === 'au_dela_de_10_pieces') return 'Pièce jointe non enregistrée : plus de 10 pièces jointes dans cet e-mail';
  if (raison === 'email_trop_lourd') return `E-mail trop lourd (${taille ? `${taille}, ` : ''}au-delà de 20 Mo) : pièces jointes non enregistrées. Il reste dans la boîte.`;
  if (raison === 'email_illisible') return 'E-mail illisible, gardé brut';
  return 'Pièce jointe non enregistrée';
}
