// Fiche d'un chantier (onglet à deux niveaux, 05/12/2026, rang 2 sur 4) : LOGIQUE PURE, sans écran ni réseau. Les chiffres du budget sont ceux de la base (vue v_td_chantiers : budget, accepté,
// en attente, reste, part du budget, niveau), jamais recalculés ici ; la liste des factures reliées et les dépenses par mois sont de SIMPLES calculs (sommes, regroupement par mois) faits sur les
// factures lues dans la vue v_td_factures (montants HT, les avoirs en négatif).
// FORMULE de la base (outils/base/migrations/006_vues.sql, v_td_chantiers) : accepté = somme des montants HT des factures « acceptée » du chantier ; en attente = somme des « à valider » ;
// reste = budget − accepté (SANS retirer l'attente) ; part = arrondi à 0,1 de 100 × accepté ÷ budget ; niveau : « dépassé » à 100 % et plus, « à surveiller » à 90 % et plus, sinon « ok ».
// Exemple à 100 € : budget 100 €, acceptées 60 €, une facture à valider de 10 € → accepté 60 €, en attente 10 €, reste 40 €, part 60 % ; « 30 € si l'attente est acceptée » (40 − 10).
import { euros, dateFr, lignesChiffres, lignesChiffresAbsentes, libelleStatutChantier, BULLES_CHANTIER } from './logique.js';
import { lettresFournisseurs } from '../achatscommun/lettres.js';

export const STATUT_A_VALIDER = 'a_valider';
export const STATUT_ACCEPTEE = 'acceptee';

/** Les mots du niveau du budget, COURTS : les mêmes sur la fiche et dans la liste (cohérence entre les écrans). La couleur n'est jamais seule : le mot l'accompagne. */
const MOTS_NIVEAU = Object.freeze({ ok: 'Dans le budget', a_surveiller: 'À surveiller', depasse: 'Budget dépassé' });
export const motNiveau = (niveau) => MOTS_NIVEAU[niveau] ?? '';
/** Le niveau est-il « mauvais » (à dire en mots dans la liste, à côté du pourcentage) ? */
export const niveauMauvais = (niveau) => niveau === 'a_surveiller' || niveau === 'depasse';
/** La phrase longue du niveau (infobulle) : celle de la fenêtre d'avant (« À surveiller (90 % ou plus) »). */
export { libelleNiveau as phraseNiveau } from './logique.js';

/** Les bulles « – ⓘ » de la FICHE : on est hors de la fenêtre, le champ se saisit avec « Modifier ». */
export const BULLES_FICHE = Object.freeze({
  budget: 'Budget non renseigné : saisis-le avec « Modifier ».',
  sansBudgetCalcul: 'Reste et part du budget ne se calculent pas sans budget : saisis le budget avec « Modifier ».',
  pasDisponible: BULLES_CHANTIER.pasDisponible,
  niveau: 'Niveau non calculable sans budget : saisis le budget avec « Modifier ».',
  factures: 'Les factures de ce chantier n’ont pas pu être lues. Réessaie plus tard.',
  aucuneFacture: 'Aucune facture reliée à ce chantier : relie une facture depuis sa page « Examiner ».',
  aucuneDepense: 'Aucune facture qui compte sur ce chantier : rien à répartir par mois.',
  finReelle: 'Fin réelle non renseignée : elle se remplit toute seule quand le chantier passe à « Terminé ».',
  date: BULLES_CHANTIER.date,
  code: BULLES_CHANTIER.code,
});
/** La note sous « Résumé » : de quel budget et de quel « accepté » on parle (dessin D2). */
export const NOTE_RESUME = 'Budget d’achats (compté = factures d’achat qui comptent).';
export const TEXTE_AUCUNE_FACTURE = 'Aucune facture reliée à ce chantier';
export const TEXTE_AUCUNE_DEPENSE = 'Aucune dépense comptée sur ce chantier';
export const TEXTE_FACTURES_ILLISIBLES = 'Les factures n’ont pas pu être lues.';

const nombre = (n) => typeof n === 'number' && Number.isFinite(n);
const montant = (v) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; };
const arrondi = (n) => Math.round(n * 100) / 100;

/** Les lignes de chiffres de la fiche (Résumé) : celles de la base (`lignesChiffres`), avec les bulles de la fiche. Ligne de chiffres absente : cinq lignes « – ⓘ » (rien ne disparaît). */
export function lignesResume(ch, { disponible = true } = {}) {
  const lignes = ch ? lignesChiffres(ch) : lignesChiffresAbsentes();
  const swap = { [BULLES_CHANTIER.budgetFenetre]: BULLES_FICHE.budget, [BULLES_CHANTIER.sansBudgetCalculFenetre]: BULLES_FICHE.sansBudgetCalcul };
  return lignes.map((l) => ({ ...l, manque: l.manque ? (swap[l.manque] ?? l.manque) : (disponible ? null : BULLES_FICHE.pasDisponible) }));
}

/** « 500 € si l'attente est acceptée » : le reste moins l'attente, seulement avec un budget et une attente non nulle. null sinon. */
export function resteSiAccepte(ch) {
  if (!ch || !ch.budget_renseigne || !nombre(ch.reste_ht) || !nombre(ch.en_attente_ht) || ch.en_attente_ht === 0) return null;
  return arrondi(ch.reste_ht - ch.en_attente_ht);
}
export const texteResteSiAccepte = (ch) => { const v = resteSiAccepte(ch); return v === null ? null : `${euros(v)} si l’attente est comptée`; };

/** Une facture lue dans v_td_factures, remise en forme (montant en nombre, statut connu) ; null si elle n'a pas d'identifiant. */
export function factureDeLigne(l) {
  if (!l || (l.facture_id === null || l.facture_id === undefined || String(l.facture_id) === '')) return null;
  return {
    id: String(l.facture_id),
    numero: typeof l.numero === 'string' ? l.numero.trim() : '',
    fournisseur: typeof l.fournisseur_affiche === 'string' && l.fournisseur_affiche.trim() ? l.fournisseur_affiche.trim() : 'Fournisseur inconnu',
    statut: l.statut === STATUT_A_VALIDER ? STATUT_A_VALIDER : STATUT_ACCEPTEE,
    montant: arrondi(montant(l.montant_ht)),
    total: l.montant_facture_ht === null || l.montant_facture_ht === undefined || l.montant_facture_ht === '' || !Number.isFinite(Number(l.montant_facture_ht)) ? null : arrondi(Number(l.montant_facture_ht)),
    date: typeof l.date_ref === 'string' ? l.date_ref.slice(0, 10) : (typeof l.date_facture === 'string' ? l.date_facture.slice(0, 10) : ''),
    mois: typeof l.mois === 'string' && l.mois ? l.mois.slice(0, 7) : (typeof l.date_ref === 'string' ? l.date_ref.slice(0, 7) : ''),
  };
}

/** Les factures reliées, « à valider » d'abord, puis par date décroissante (identifiant pour départager : un ordre stable). */
export function facturesReliees(lignes) {
  return (Array.isArray(lignes) ? lignes : []).map(factureDeLigne).filter(Boolean)
    .sort((a, b) => (a.statut === b.statut ? 0 : a.statut === STATUT_A_VALIDER ? -1 : 1) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Le résumé du titre de « Factures reliées » : « 4 · dont 1 à valider (100 €) » ; sans facture à valider : « 3 » ; aucune facture : null (l'écran écrit « – ⓘ »). */
export function resumeFactures(factures) {
  if (!factures.length) return null;
  const av = factures.filter((f) => f.statut === STATUT_A_VALIDER);
  const somme = arrondi(av.reduce((t, f) => t + f.montant, 0));
  return `${factures.length}${av.length ? ` · dont ${av.length} à valider (${euros(somme)})` : ''}`;
}

/** La légende des fournisseurs : A, B, C… classés par dépense acceptée (du plus gros au plus petit) ; un fournisseur sans facture acceptée a 0 €. Rend { lettres: Map nom → { lettre, depense, nom }, liste: [...] }. */
export function legendeFournisseurs(factures) {
  const acceptees = factures.filter((f) => f.statut === STATUT_ACCEPTEE).map((f) => ({ fournisseur_id: f.fournisseur, fournisseur: f.fournisseur, date_ref: f.date, montant_ht: f.montant }));
  const presents = factures.map((f) => ({ fournisseur_id: f.fournisseur, fournisseur: f.fournisseur }));
  const lettres = lettresFournisseurs(acceptees, null, presents);
  return { lettres, liste: [...lettres.values()].sort((a, b) => a.lettre.length - b.lettre.length || a.lettre.localeCompare(b.lettre)) };
}

/** Les dépenses ACCEPTÉES (HT) par mois de facture, de leur premier au dernier mois (un mois sans dépense est là, à 0, sans barre) : [{ mois: 'AAAA-MM', total, vide }]. Aucune dépense : []. */
export function depensesParMois(factures) {
  const par = new Map();
  for (const f of factures) if (f.statut === STATUT_ACCEPTEE && /^\d{4}-\d{2}$/.test(f.mois)) par.set(f.mois, arrondi((par.get(f.mois) ?? 0) + f.montant));
  const mois = [...par.keys()].sort();
  if (!mois.length) return [];
  const fin = mois[mois.length - 1];
  const sortie = [];
  let [a, m] = mois[0].split('-').map(Number);
  for (let garde = 0; garde < 240; garde += 1) {
    const cle = `${a}-${String(m).padStart(2, '0')}`;
    sortie.push({ mois: cle, total: par.get(cle) ?? 0, vide: !par.has(cle) });
    if (cle === fin) break;
    m += 1; if (m > 12) { m = 1; a += 1; }
  }
  return sortie;
}
/** Le total des dépenses acceptées (somme des mois) : doit être égal à « Accepté HT » du Résumé. */
export const totalDepenses = (factures) => arrondi(factures.filter((f) => f.statut === STATUT_ACCEPTEE).reduce((t, f) => t + f.montant, 0));

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** « oct. » ; avec `avecAnnee` (barres sur deux années) « oct. 2026 ». */
export const libelleMois = (cle, avecAnnee = false) => { const [a, m] = String(cle).split('-').map(Number); return `${MOIS_COURTS[(m || 1) - 1] ?? cle}${avecAnnee ? ` ${a}` : ''}`; };
/** Hauteur d'une barre en % du plus grand mois ; un total négatif ou nul n'a pas de barre (0). */
export const hauteurBarre = (total, maximum) => (maximum > 0 && total > 0 ? Math.max(4, Math.round((100 * total) / maximum)) : 0);

/** Le nom du chantier à montrer (jamais vide). */
export const nomChantier = (c) => (typeof c?.nom === 'string' && c.nom.trim() ? c.nom.trim() : 'Chantier');

/** Les lignes de « Détails » : l'identité du chantier (tout ce que la fenêtre « Modifier » montre), avec la bulle de chaque donnée manquante. */
export function lignesDetails(c) {
  const pris = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return [
    { cle: 'client', libelle: 'Client', valeur: pris(c.client) ?? '—', manque: BULLES_FICHE_DETAIL.client },
    { cle: 'adresse', libelle: 'Adresse', valeur: pris(c.adresse) ?? '—', manque: BULLES_FICHE_DETAIL.adresse },
    { cle: 'code', libelle: 'Code', valeur: pris(c.code) ?? '—', manque: BULLES_FICHE.code },
    { cle: 'debut', libelle: 'Début', valeur: c.date_debut ? dateFr(c.date_debut) : '—', manque: BULLES_FICHE.date },
    { cle: 'fin-prevue', libelle: 'Fin prévue', valeur: c.date_fin_prevue ? dateFr(c.date_fin_prevue) : '—', manque: BULLES_FICHE.date },
    { cle: 'fin-reelle', libelle: 'Fin réelle', valeur: c.date_fin_reelle ? dateFr(c.date_fin_reelle) : '—', manque: BULLES_FICHE.finReelle },
  ];
}
const BULLES_FICHE_DETAIL = Object.freeze({
  client: 'Client non renseigné : saisis-le avec « Modifier ».',
  adresse: 'Adresse non renseignée : saisis-la avec « Modifier ».',
});

/** Le statut du chantier en mots. */
export const statutDe = (c) => libelleStatutChantier(c?.statut);
