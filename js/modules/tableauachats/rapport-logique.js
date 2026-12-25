// Rapport des achats par catégorie (195) : la LOGIQUE, pure (aucun réseau, aucun écran), testée par node et copiée pour le serveur (functions/partage/achats-rapport-logique.js) :
// l'écran et l'assistant choisissent les mois, additionnent l'année et le total avec EXACTEMENT les mêmes fonctions. Aucun montant d'achat n'est calculé ici : la base rend les
// sommes par mois et par ligne (rapport_categories_achat) ; ici on ne fait qu'additionner des mois (colonne « Année ») et des lignes (Total), en centimes.
import { construireCsv } from '../achatscommun/csv.js';
import { dernierMoisComplet, decalerMois, nomMois, finDeMois } from './une-page-logique.js';
import { LIGNES_RAPPORT, LIGNE_A_CHOISIR, MOT_TOTAL } from './rapport-mots.js';

export const FONCTION_RAPPORT = 'rapport_categories_achat';
export const ROUTE_RAPPORTS = 'tableauachats/rapports';
export const PARAM_MOIS = 'mois';
export const FONCTION_LISTE = 'rapport_categories_factures'; // 203 : les factures comptées dans la ligne jaune
export const ROUTE_A_CHOISIR = 'tableauachats/rapports/a-choisir';

const moisDe = (jour) => `${String(jour).slice(0, 7)}-01`;

/** Le mois choisi (« AAAA-MM-01 ») d'un texte « AAAA-MM » : invalide, absent ou futur → le dernier mois terminé. */
export function moisChoisi(texte, aujourdhui) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(texte ?? ''));
  const rang = m ? Number(m[2]) : 0;
  if (m && Number(m[1]) >= 2000 && rang >= 1 && rang <= 12 && `${texte}-01` <= moisDe(aujourdhui)) return `${texte}-01`;
  return dernierMoisComplet(aujourdhui).mois;
}
export const requeteDuMois = (mois) => `${PARAM_MOIS}=${String(mois).slice(0, 7)}`;
/** Les mois que la lecture doit couvrir : de janvier au mois choisi ; en janvier, avec décembre d'avant (le mois précédent). */
export function bornesLecture(mois) {
  const janvier = `${mois.slice(0, 4)}-01-01`;
  const avant = decalerMois(mois, -1);
  return { p_du: avant < janvier ? avant : janvier, p_au: mois };
}

const centimes = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error('reponse_illisible');
  return Math.round(n * 100);
};
const ajouter = (a, b) => (b === null ? a : (a ?? 0) + b);
const euros = (c) => (c === null ? null : c / 100);

/**
 * Le tableau d'un mois à partir des rangées de la base. Une case sans aucune part vaut null (« – ») ; des parts qui s'annulent valent 0.
 * Lève une erreur sur une réponse illisible (jamais un chiffre à moitié calculé).
 */
export function construireRapport(rangees, mois, aujourdhui) {
  if (!Array.isArray(rangees)) throw new Error('reponse_illisible');
  const precedent = decalerMois(mois, -1);
  const janvier = `${mois.slice(0, 4)}-01-01`;
  const codes = new Set(LIGNES_RAPPORT.map((l) => l.code));
  const cases = new Map(LIGNES_RAPPORT.map((l) => [l.code, { mois: null, precedent: null, annee: null }]));
  const controle = { mois: null, precedent: null, annee: null };
  let sansMontant = 0;
  let premierMois = null;
  for (const r of rangees) {
    const m = typeof r?.mois === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.mois) ? moisDe(r.mois) : null;
    if (m === null || typeof r.ligne !== 'string') throw new Error('reponse_illisible');
    if (r.ligne === 'premier_mois') { premierMois = m; continue; }
    if (r.ligne === 'sans_montant') { if (m === mois) sansMontant = Number(r.factures) || 0; continue; }
    if (!codes.has(r.ligne)) throw new Error('reponse_illisible'); // une ligne inconnue ferait un total faux
    const c = cases.get(r.ligne);
    const montant = centimes(r.montant_ht);
    const attente = centimes(r.a_controler_ht);
    if (montant === null) throw new Error('reponse_illisible'); // une ligne de catégorie porte toujours un montant
    for (const [colonne, dedans] of [['mois', m === mois], ['precedent', m === precedent], ['annee', m >= janvier && m <= mois]]) {
      if (!dedans) continue;
      c[colonne] = ajouter(c[colonne], montant);
      controle[colonne] = ajouter(controle[colonne], attente);
    }
  }
  const total = { mois: null, precedent: null, annee: null };
  for (const c of cases.values()) for (const k of Object.keys(total)) total[k] = ajouter(total[k], c[k]);
  const enEuros = (x) => ({ mois: euros(x.mois), precedent: euros(x.precedent), annee: euros(x.annee) });
  const dernier = dernierMoisComplet(aujourdhui);
  return {
    mois, moisPrecedent: precedent, janvier,
    lignes: LIGNES_RAPPORT.map((l) => ({ code: l.code, mot: l.mot, ...enEuros(cases.get(l.code)) })),
    total: enEuros(total), aControler: enEuros(controle), sansMontant, premierMois,
    enCours: mois === moisDe(aujourdhui), arreteAu: mois === dernier.mois ? dernier.arreteAu : null,
    aucuneFacture: total.mois === null && sansMontant === 0,
  };
}

/** Les mois proposés : du plus ancien mois compté (au plus tard le dernier mois terminé) au mois en cours, le plus récent d'abord. */
export function moisProposes(premierMois, aujourdhui, choisi) {
  const courant = moisDe(aujourdhui);
  let debut = dernierMoisComplet(aujourdhui).mois;
  for (const m of [premierMois, choisi]) if (m && m < debut) debut = m;
  const liste = [];
  for (let m = courant; m >= debut && liste.length < 600; m = decalerMois(m, -1)) liste.push(m);
  return liste;
}
/** « janvier à novembre » ; en janvier : « janvier ». */
export const periodeAnnee = (mois) => (mois.slice(5, 7) === '01' ? 'janvier' : `janvier à ${nomMois(mois, { annee: false })}`);

/** La ligne jaune : la liste des factures du mois dont les catégories restent à faire. Mêmes paramètres et même ordre que le schéma de la liste (un test les compare). */
export function adresseACategoriser(mois) {
  return { chemin: 'achatsfactures/liste', requete: new URLSearchParams([['tri', 'date'], ['sens', 'desc'], ['date_du', mois], ['date_au', finDeMois(mois)], ['categories_faites', 'a_faire']]).toString() };
}

export const nomCsv = (mois) => `rapport-achats-categories-${mois.slice(0, 7)}.csv`;
/** Le tableau en CSV, au centime ; une case vide reste vide. */
export function csvRapport(r) {
  const nom = (m) => nomMois(m, { majuscule: true });
  const rangee = (mot, c) => [mot, c.mois, c.precedent, c.annee];
  return construireCsv(['Catégorie', nom(r.mois), nom(r.moisPrecedent), `Année ${r.mois.slice(0, 4)}`],
    [...r.lignes.map((l) => rangee(l.mot, l)), rangee(MOT_TOTAL, r.total), rangee('dont à contrôler', r.aControler)]);
}

/** La liste ouverte par la ligne jaune (203), et le retour au rapport du même mois. */
export const adresseAChoisir = (mois) => ({ chemin: ROUTE_A_CHOISIR, requete: requeteDuMois(mois) });
export const adresseRapport = (mois) => ({ chemin: ROUTE_RAPPORTS, requete: requeteDuMois(mois) });
export const parametresAChoisir = (mois) => ({ p_mois: mois, p_ligne: LIGNE_A_CHOISIR });

const jourDe = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/**
 * La liste « Catégorie à choisir » à partir des rangées de la base (une par facture) : triée par date de référence, la plus récente d'abord ; le total est la somme au centime
 * de la colonne « À choisir ». `raisons` : sans_ligne, ecart (TOUT le montant vient de l'écart avec le total), sans_date. Lève une erreur sur une réponse illisible.
 */
export function construireAChoisir(rangees) {
  if (!Array.isArray(rangees)) throw new Error('reponse_illisible');
  const vues = new Set();
  let total = 0;
  const lignes = rangees.map((r) => {
    const ref = jourDe(r?.date_ref);
    const date = r?.date_facture ? jourDe(r.date_facture) : null;
    const id = typeof r?.facture_id === 'string' ? r.facture_id : '';
    const ht = centimes(r?.montant_ht);
    const aChoisir = centimes(r?.montant_ligne);
    const reste = centimes(r?.montant_reste);
    if (!id || vues.has(id) || !ref || (r.date_facture && !date) || ht === null || aChoisir === null || typeof r.fournisseur_affiche !== 'string') throw new Error('reponse_illisible');
    vues.add(id);
    total += aChoisir;
    const raisons = [];
    if (r.sans_ligne === true) raisons.push('sans_ligne');
    else if (reste !== null && reste === aChoisir) raisons.push('ecart');
    if (date === null) raisons.push('sans_date');
    return { id, numero: String(r.numero ?? ''), fournisseur: r.fournisseur_affiche, date, dateRef: ref, montantHt: euros(ht), aChoisir: euros(aChoisir), raisons };
  });
  lignes.sort((a, b) => b.dateRef.localeCompare(a.dateRef) || a.fournisseur.localeCompare(b.fournisseur, 'fr') || a.numero.localeCompare(b.numero, 'fr') || a.id.localeCompare(b.id));
  return { lignes, total: euros(total) };
}
