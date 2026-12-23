// Code partagé des modules Achats (23/12/2026, décision du propriétaire) : EXPLIQUER l'enjeu par an d'une hausse, comme à quelqu'un de 12 ans, avec les vrais chiffres de l'article.
// « Avant la hausse : 100,00 € / palette (facture FA-12 du 03/11/25). Aujourd'hui : 102,00 € / palette (achat du 23/11/26). C'est 2,00 € de plus par palette. Tu achètes 150 palettes en 12 mois :
// 2,00 € × 150 = 300,00 € de plus par an. » UNE seule façon de le dire : l'écran, « Ouvrir la négociation », les listes et l'assistant (copie : functions/partage/achats-enjeu-mots.js).
// Aucun calcul métier : l'enjeu, les prix et la quantité viennent de la base (migrations 162 et 170) ; ici, seulement la différence des deux prix, pour la montrer. Aucun DOM, aucun réseau.
import { formater, nombre } from './formats-prix.js';
import { libelleUniteAchat } from './unite-achat.js';

/** Pourquoi l'enjeu d'une hausse à décider manque (l'état rendu par v_enjeux_hausses, 170). */
export const RAISONS_ENJEU = Object.freeze({
  sans_prix_avant: 'Pas d’autre prix retrouvé dans cette unité : il n’y a rien à comparer.',
  sans_quantite: 'Aucun achat depuis 12 mois : on ne peut pas estimer ce que la hausse coûte par an.',
  sans_achat: 'Aucun achat retrouvé sur la période : il n’y a rien à comparer.',
  pas_installe: 'L’enjeu par an n’est pas encore installé dans la base de cette maison.',
  illisible: 'L’enjeu par an n’a pas pu être lu : réessaie dans un instant.',
});
export const FORMULE_ENJEU = '(prix d’aujourd’hui − prix d’avant la hausse) × la quantité achetée en 12 mois';
export const PHRASE_ESTIMATION = 'C’est une estimation, pour toi seulement.';

const jour = (v) => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return x ? `${x[3]}/${x[2]}/${x[1].slice(2)}` : null; };
const auCentime = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
/** « palettes », « unités », « rouleaux » ; une abréviation (kg, m²) ne prend pas de s. */
const auPluriel = (mot, n) => (Math.abs(n) < 2 || !/^[a-zà-ÿ]{3,}$/.test(mot) || /[sxz]$/.test(mot) ? mot : `${mot}${/eau$/.test(mot) ? 'x' : 's'}`);

/**
 * L'explication d'un enjeu : { court, lignes, texte }, ou null s'il manque un chiffre. `court` tient sous le montant : « 2,00 € de plus × 150 palettes ».
 *   prixAvant, quantite, enjeu : lus dans la base ; prixActuel : de même, ou null (la fenêtre ne le reçoit pas : il se retrouve par l'enjeu).
 *   nomAvant : « Avant la hausse », « Prix de référence »… ; precisionAvant : « facture FA-12 du 03/11/25 » ; nomActuel et dateActuel ; rythme : comment la quantité a été comptée.
 */
export function expliquerEnjeu({ prixAvant, prixActuel = null, quantite, enjeu, unite = null, nomAvant = 'Avant la hausse', precisionAvant = null, nomActuel = 'Aujourd’hui', dateActuel = null, rythme = 'en 12 mois' }) {
  const avant = nombre(prixAvant), q = nombre(quantite), e = nombre(enjeu);
  if (avant === null || q === null || e === null || !(q > 0)) return null;
  const actuel = nombre(prixActuel) ?? (e > 0 ? avant + e / q : null);
  const ecart = actuel === null ? 0 : Math.max(0, Math.round((actuel - avant) * 10000) / 10000);
  // Les prix gardent leurs décimales utiles : sinon la multiplication montrée ne tomberait pas juste.
  const format = [avant, actuel ?? avant, ecart].every(auCentime) ? 'prix' : 'prix4';
  const mot = libelleUniteAchat(unite) || 'unité';
  const parUnite = (v) => `${formater(v, format)}${unite ? ` / ${mot}` : ''}`;
  const le = jour(dateActuel);
  const lignes = [`${nomAvant} : ${parUnite(avant)}${precisionAvant ? ` (${precisionAvant})` : ''}.`];
  if (actuel !== null) lignes.push(`${nomActuel} : ${parUnite(actuel)}${le ? ` (achat du ${le})` : ''}.`);
  const combien = formater(q, 'decimal2');
  if (!(ecart > 0)) {
    lignes.push('Le prix n’est pas plus haut qu’avant : rien n’est en jeu.');
    return { court: null, lignes, texte: lignes.join(' ') };
  }
  lignes.push(`C’est ${formater(ecart, format)} de plus par ${mot}.`, `Tu achètes ${combien} ${auPluriel(mot, q)} ${rythme} : ${formater(ecart, format)} × ${combien} = ${formater(e, 'euros2')} de plus par an.`, PHRASE_ESTIMATION);
  return { court: `${formater(ecart, format)} de plus × ${combien} ${auPluriel(mot, q)}`, lignes, texte: lignes.join(' ') };
}

/** D'où vient le prix d'avant : « facture FA-12 du 03/11/25 », « 2 factures du 03/11/25 », « prix obtenu en négociation le 04/11/26 ». */
export function precisionPrixAvant(l) {
  const le = jour(l?.date_avant);
  if (l?.origine_avant === 'prix_obtenu') return `prix obtenu en négociation${le ? ` le ${le}` : ''}`;
  if (Number(l?.nb_factures_avant) > 1) return `${Number(l.nb_factures_avant)} factures${le ? ` du ${le}` : ''}`;
  return `facture ${l?.facture_avant_numero || 'sans numéro lu'}${le ? ` du ${le}` : ''}`;
}
/** L'explication d'une ligne de v_enjeux_hausses (170) ; null sans enjeu. */
export const expliquerLigneEnjeu = (l) => expliquerEnjeu({ prixAvant: l?.prix_avant, prixActuel: l?.prix_actuel, quantite: l?.quantite_12_mois, enjeu: l?.enjeu_an, unite: l?.unite_normalisee, dateActuel: l?.date_actuel, precisionAvant: precisionPrixAvant(l) });

/** D'où vient le prix de référence d'une négociation (`origine_reference` de 137) ; `numero` : la facture du prix de référence, si elle a été lue. */
export function precisionReference({ origine, date, numero = null }) {
  if (origine === 'tape') return 'le prix que tu as tapé';
  if (origine === 'prix_convenu') return 'le prix convenu avec le fournisseur';
  const le = jour(date);
  return !le ? null : numero ? `facture ${numero} du ${le}` : `achat du ${le}`;
}
