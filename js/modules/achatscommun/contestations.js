// Code partagé des modules Achats : ce qui reste des anciens outils de la « contestation » et que l'écran « À négocier » utilise encore (lignes de v_lignes_prix_reference rendues sûres,
// noms d'articles et de factures, unités en mots, une alarme par ARTICLE). Aucun réseau, aucun écran : testé par node (tests/achatscommun-a-negocier.test.js).
// Ménage du 05/12/2026 (PR 4 du chantier « À négocier ») : les fenêtres, textes et états de la contestation ont été retirés (plus aucun appelant).
import { nombre } from './formats-prix.js';
import { libelleUniteAchat } from './unite-achat.js';

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/** NG2 : un code d'unité normalisé de 3 signes (C62, KGM, MTR…) s'écrit en mot dans les phrases ; tout autre texte reste tel quel (jamais deviné). */
const codeEnMot = (u) => (u && /^[A-Z0-9]{3}$/.test(u) ? libelleUniteAchat(u) : u);
const arrondi2 = (n) => Math.round(n * 100) / 100;

/** Une ligne de v_lignes_prix_reference (une ligne de facture au-dessus du prix de référence de son article) : nombres en nombres (ou null), textes en textes (ou null). */
export function enDepassement(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    ligne_id: texte(x.ligne_id), facture_id: texte(x.facture_id), position: nombre(x.position), numero: texte(x.numero), date_facture: jourSeul(x.date_facture), statut_facture: texte(x.statut_facture),
    article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '', designation: texte(x.designation),
    reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix), genre: x.genre === 'accepte' ? 'accepte' : 'negocie',
    prix_reference: nombre(x.prix_reference), fixe_le: jourSeul(x.fixe_le), fixe_par: texte(x.fixe_par), date_fin: jourSeul(x.date_fin),
    prix_facture: nombre(x.prix_facture), quantite_facturee: nombre(x.quantite_facturee), ecart_unitaire: nombre(x.ecart_unitaire), ecart_montant: nombre(x.ecart_montant), ecart_pct: nombre(x.ecart_pct),
  };
}
/** Le nom d'un article : la désignation, sinon la référence (jamais une case vide). */
export const nomArticle = (x) => x?.designation ?? x?.reference_fournisseur ?? 'Article fournisseur sans nom';
/** « Ciment CEM II 35 kg (réf. CIM35) » ; sans référence : la désignation seule. */
export const articleAvecReference = (x) => (x?.designation && x?.reference_fournisseur ? `${x.designation} (réf. ${x.reference_fournisseur})` : nomArticle(x));
/** « FA-1042 », ou « sans numéro » (jamais un trou). */
export const numeroFacture = (n) => texte(n) ?? 'sans numéro';

// ------------------------------------------------------------------ Les unités, en mots
const FEMININES = new Set(['palette', 'tonne', 'pièce', 'piece', 'unité', 'unite', 'boîte', 'boite', 'barre', 'plaque', 'planche', 'heure', 'journée', 'journee', 'bobine', 'benne', 'livraison']);
const MASCULINES = new Set(['sac', 'kg', 'g', 't', 'm', 'ml', 'm2', 'm²', 'm3', 'm³', 'l', 'litre', 'rouleau', 'seau', 'carton', 'lot', 'colis', 'paquet', 'bidon', 'pot', 'tube', 'jour', 'forfait', 'mètre', 'metre', 'kilo']);
/** « la palette », « le sac », « l’unité » (sans unité connue), sinon « par <unité> » (le genre d'une unité inconnue ne se devine pas). */
export function articleUnite(unite) {
  const u = codeEnMot(texte(unite)?.trim());
  if (!u) return 'l’unité';
  const b = u.toLowerCase();
  if (b === 'u' || b === 'unité' || b === 'unite') return 'l’unité';
  if (FEMININES.has(b)) return `la ${u}`;
  if (MASCULINES.has(b)) return `le ${u}`;
  return `par ${u}`;
}
const nombreSimple = (q) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(q);
/** « 10 palettes », « 1 palette », « 250 kg », « 10 » (sans unité) : un mot d'au moins 3 lettres prend un « s » à partir de 2. */
export function quantiteUnite(q, unite) {
  const u = codeEnMot(texte(unite)?.trim());
  if (!Number.isFinite(q)) return u ?? '';
  if (!u) return nombreSimple(q);
  const pluriel = q >= 2 && /^[a-zà-ÿ]{3,}$/i.test(u) && !/[sxz]$/i.test(u);
  // « rouleaux », « seaux » ; pas « pneux » ni « bleux ». Une unité écrite en capitales garde un « X » capital.
  const enX = /(au|eu)$/i.test(u) && !/^(pneu|bleu|landau|sarrau)$/i.test(u);
  return `${nombreSimple(q)} ${u}${pluriel ? (enX ? (u === u.toUpperCase() ? 'X' : 'x') : 's') : ''}`;
}

// ------------------------------------------------------------------ Une alarme par ARTICLE
/**
 * Range les lignes au-dessus du prix de référence par ARTICLE (règle de Jérôme du 02/12/2026 : un bandeau par article, pas par ligne), dans l'ordre de la facture.
 * Chaque alarme : l'article, le fournisseur, le genre (negocie | accepte), le prix de référence, ses lignes, et les chiffres de l'ensemble :
 * `prix_facture` = le prix le plus haut (c'est celui que « Accepter la hausse du prix » envoie : après lui, plus aucune ligne ne dépasse) ; `memePrix` = toutes les lignes au même
 * prix (au centime) ; `quantite` et `ecart_montant` = les sommes ; `ecart_unitaire` et `ecart_pct` = ceux de la ligne la plus chère ; `ligne` = cette ligne-là.
 */
export function alarmesParArticle(depassements) {
  const parArticle = new Map();
  for (const d of [...(depassements ?? [])].filter(Boolean).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.ligne_id).localeCompare(String(b.ligne_id)))) {
    if (!d.article_fournisseur_id || !d.ligne_id) continue;
    if (!parArticle.has(d.article_fournisseur_id)) parArticle.set(d.article_fournisseur_id, []);
    parArticle.get(d.article_fournisseur_id).push(d);
  }
  return [...parArticle.values()].map((lignes) => {
    const haute = lignes.reduce((m, l) => ((l.prix_facture ?? 0) > (m.prix_facture ?? 0) ? l : m), lignes[0]);
    const somme = (cle) => arrondi2(lignes.reduce((t, l) => t + (l[cle] ?? 0), 0));
    return {
      article_fournisseur_id: haute.article_fournisseur_id, facture_id: haute.facture_id, numero: haute.numero, date_facture: haute.date_facture,
      fournisseur_id: haute.fournisseur_id, fournisseur: haute.fournisseur, designation: haute.designation, reference_fournisseur: haute.reference_fournisseur, unite_prix: haute.unite_prix,
      genre: haute.genre, prix_reference: haute.prix_reference, fixe_le: haute.fixe_le, fixe_par: haute.fixe_par, date_fin: haute.date_fin,
      lignes, nbLignes: lignes.length, ligne: haute, prix_facture: haute.prix_facture,
      memePrix: lignes.every((l) => arrondi2(l.prix_facture ?? 0) === arrondi2(haute.prix_facture ?? 0)),
      quantite: Math.round(lignes.reduce((t, l) => t + (l.quantite_facturee ?? 0), 0) * 1000) / 1000,
      ecart_unitaire: haute.ecart_unitaire, ecart_montant: somme('ecart_montant'), ecart_pct: haute.ecart_pct,
    };
  });
}

export const depassementsParLigne = (depassements) => new Map((depassements ?? []).filter((d) => d && d.ligne_id).map((d) => [d.ligne_id, d]));
