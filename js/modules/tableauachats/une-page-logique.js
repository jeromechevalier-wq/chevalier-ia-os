// Tableau de bord des achats « une page » (décisions du 23/12/2026, spec tableau-de-bord) : les CALCULS des cinq cases. LOGIQUE PURE (aucun écran, aucun réseau), testée par node
// (tests/tableauachats-une-page.test.js). Règles validées :
//  - un mois n'est montré que TERMINÉ et COMPLET : il est complet le 10 du mois suivant (« arrêté au 10 ») ; jamais de « mois en cours » ;
//  - achats = TOUTES les factures non rejetées (les avoirs comptent en moins), avec « dont X € encore à contrôler » ;
//  - une comparaison porte toujours sur des périodes de même longueur ; sans facture plus ancienne que le mois comparé : pas de comparaison (« pas encore d'historique ») ;
//  - un chiffre qui ne se calcule pas aujourd'hui vaut null (l'écran dit « bientôt » ou la raison) : JAMAIS un nombre inventé, jamais un faux 0.
// Exemple à 100 € : 3 factures de novembre (100 €, 200 € à contrôler, avoir de 50 €) : achats de novembre = 250 €, dont 200 € à contrôler.

import { nomFournisseurParSiren, nomFournisseurParNom } from '../achatscommun/noms-courts.js';
import { pourcentDeSommes } from '../achatscommun/vues-communes.js';

const nombre = (v) => { const n = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const somme = (l, champ = 'montant_ht') => l.reduce((t, x) => t + (nombre(x[champ]) ?? 0), 0);
const deux = (n) => String(n).padStart(2, '0');
const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const NOMS_MOIS = Object.freeze(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']);
export const MOIS_ABREGES = Object.freeze(['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']);
/** Le jour où un mois est « complet » : le 10 du mois suivant. */
export const JOUR_ARRETE = 10;
/** Part du budget à partir de laquelle un chantier est signalé. */
export const SEUIL_BUDGET = 90;

/** « AAAA-MM-01 » décalé de `n` mois (négatif : avant). */
export function decalerMois(mois, n) {
  const [a, m] = String(mois).split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-01`;
}
const anneeDe = (mois) => Number(String(mois).slice(0, 4));
const rangDe = (mois) => Number(String(mois).slice(5, 7)) - 1;
/** « novembre 2026 » ; `majuscule` : « Novembre 2026 ». */
export function nomMois(mois, { majuscule = false, annee = true } = {}) {
  const n = NOMS_MOIS[rangDe(mois)] ?? '';
  return `${majuscule ? n.charAt(0).toUpperCase() + n.slice(1) : n}${annee ? ` ${anneeDe(mois)}` : ''}`;
}
/** « 10 décembre », « 1er janvier 2025 ». */
export function jourEnClair(jour, { annee = false } = {}) {
  const [a, m, j] = String(jour).split('-').map(Number);
  return `${j === 1 ? '1er' : j} ${NOMS_MOIS[m - 1] ?? ''}${annee ? ` ${a}` : ''}`;
}
/** Le dernier jour d'un mois (« AAAA-MM-JJ »). */
export const finDeMois = (mois) => { const s = decalerMois(mois, 1); const d = new Date(Date.UTC(anneeDe(s), rangDe(s), 0)); return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`; };

/**
 * Le dernier mois TERMINÉ et COMPLET un jour donné (`aujourdhui` : « AAAA-MM-JJ », jour de Paris) : { mois, arreteAu }.
 * Le 23 décembre : novembre, arrêté au 10 décembre. Le 5 décembre : octobre, arrêté au 10 novembre (novembre n'est complet que le 10 décembre).
 */
export function dernierMoisComplet(aujourdhui) {
  const courant = `${String(aujourdhui).slice(0, 7)}-01`;
  const jour = Number(String(aujourdhui).slice(8, 10));
  const mois = decalerMois(courant, jour >= JOUR_ARRETE ? -1 : -2);
  return { mois, arreteAu: `${decalerMois(mois, 1).slice(0, 7)}-${deux(JOUR_ARRETE)}` };
}

const texte = (v) => (typeof v === 'string' && v.trim()) || '';
/**
 * Le nom montré d'un fournisseur sur une facture : le nom court de sa fiche, sinon le nom de sa fiche, sinon le nom lu. C'est la règle de la liste des Factures
 * (achatsfactures/logique.js, nomFournisseurAffiche) : le dernier clic « par fournisseur » y arrive avec le nom sur lequel son filtre « Fournisseur » compare.
 */
export const nomFournisseur = (f) => texte(f?.nom_court_fournisseur) || texte(f?.fournisseur_affiche) || texte(f?.fournisseur) || 'Fournisseur inconnu';
/**
 * Pose `nom_court_fournisseur` sur les factures de la vue (qui n'a pas l'identifiant du fournisseur) : par le SIREN de l'agence, sinon par le nom de la fiche quand un seul
 * fournisseur le porte (règles de achatscommun/noms-courts.js). Sans dictionnaire, ou sans nom court : la facture est rendue telle quelle. Rien n'est modifié sur place.
 */
export function poserNomsCourts(factures, dico) {
  if (!dico || !(dico.fournisseurs?.size > 0)) return factures ?? [];
  return (factures ?? []).map((f) => {
    if (!f) return f;
    const vrai = texte(f.fournisseur_affiche);
    const parNom = vrai ? nomFournisseurParNom(vrai, dico) : '';
    const court = nomFournisseurParSiren(f.siret_agence, dico, '') || (parNom && parNom !== vrai ? parNom : '');
    return court ? { ...f, nom_court_fournisseur: court } : f;
  });
}
const rejetee = (f) => f?.statut === 'refusee';
const aControler = (f) => f?.statut === 'a_valider';
/** Les factures qui comptent : toutes, sauf les rejetées. */
export const facturesComptees = (factures) => (factures ?? []).filter((f) => f && !rejetee(f));

/** Regroupe par fournisseur (clé sans accents ni casse) : [{ nom, nb, montant }], le plus gros `selon` d'abord. */
function parFournisseur(factures, selon = 'montant') {
  const g = new Map();
  for (const f of factures) {
    const nom = nomFournisseur(f);
    const cle = sansAccents(nom);
    const e = g.get(cle) ?? { nom, nb: 0, montant: 0 };
    e.nb += 1; e.montant += nombre(f.montant_ht) ?? 0;
    g.set(cle, e);
  }
  return [...g.values()].sort((a, b) => b[selon] - a[selon] || b.montant - a.montant || a.nom.localeCompare(b.nom, 'fr'));
}

/**
 * Case « À contrôler » (aujourd'hui) : les factures dont les contrôles ne sont pas passés, SUR toutes les factures reçues non rejetées.
 * { nb, sur, montant, plusAncienneJours (null si rien n'attend ou si l'attente n'est pas lue), parFournisseur: [{ nom, nb, montant }] }.
 */
export function calculerAControler(factures) {
  const toutes = facturesComptees(factures);
  const attente = toutes.filter(aControler);
  const jours = attente.map((f) => nombre(f.jours_attente)).filter((j) => j !== null);
  return { nb: attente.length, sur: toutes.length, montant: somme(attente), plusAncienneJours: jours.length ? Math.max(...jours) : null, parFournisseur: parFournisseur(attente, 'nb') };
}

/** Variation en pour cent, arrondie à l'unité ; null si la base de comparaison n'est pas positive. */
// On compte en centimes entiers et on multiplie avant de diviser : sinon un demi exact (−27,5 %) tombe juste à côté et l'arrondi perd un point.
export const variationPct = (actuel, avant) => {
  const base = Math.round(avant * 100);
  return base > 0 ? Math.round(((Math.round(actuel * 100) - base) * 100) / base) : null;
};

/**
 * Case « Achats HT » : le dernier mois complet, le même mois un an avant, les 12 derniers mois complets et le cumul de l'année.
 * `historique` faux : aucune facture plus ancienne que le mois comparé ; `anPasse`, `variation` et tous les `avant` valent alors null (jamais « 0 € l'an dernier »).
 * `arriveesApres` : factures du mois arrivées après le jour d'arrêt (elles sont comptées ; l'écran le dit).
 */
export function calculerAchats(factures, aujourdhui) {
  const { mois, arreteAu } = dernierMoisComplet(aujourdhui);
  const toutes = facturesComptees(factures).filter((f) => typeof f.mois === 'string' && f.date_future !== true);
  const duMois = (m) => toutes.filter((f) => f.mois === m);
  const plusAncien = toutes.reduce((min, f) => (min === null || f.mois < min ? f.mois : min), null);
  const moisCompare = decalerMois(mois, -12);
  const avantDe = (m) => { const c = decalerMois(m, -12); return plusAncien !== null && plusAncien < c ? somme(duMois(c)) : null; };
  const ceMois = duMois(mois);
  const total = somme(ceMois);
  const anPasse = avantDe(mois);
  const serie = Array.from({ length: 12 }, (_, i) => decalerMois(mois, i - 11)).map((m) => {
    const l = duMois(m);
    return { mois: m, total: somme(l), aControler: somme(l.filter(aControler)), avant: avantDe(m) };
  });
  // Cumul de l'année du mois montré : de janvier à ce mois, contre les mêmes mois un an avant (seulement si TOUS ces mois ont un historique).
  const debut = `${anneeDe(mois)}-01-01`;
  const moisCumul = Array.from({ length: rangDe(mois) + 1 }, (_, i) => decalerMois(debut, i));
  const cumulAvantPossible = plusAncien !== null && plusAncien < decalerMois(debut, -12);
  return {
    mois, arreteAu, moisCompare, total, aControler: somme(ceMois.filter(aControler)), nb: ceMois.length,
    historique: anPasse !== null, anPasse, variation: anPasse === null ? null : variationPct(total, anPasse),
    arriveesApres: ceMois.filter((f) => typeof f.created_at === 'string' && jourDe(f.created_at) > arreteAu).length,
    serie,
    cumul: { du: debut, au: mois, total: somme(moisCumul.flatMap(duMois)), avant: cumulAvantPossible ? somme(moisCumul.flatMap((m) => duMois(decalerMois(m, -12)))) : null },
    parFournisseur: parFournisseur(ceMois).filter((x) => x.montant !== 0),
    aucuneFacture: toutes.length === 0,
  };
}
/** Le jour de Paris d'un horodatage (« AAAA-MM-JJ ») ; une date déjà courte est rendue telle quelle. */
export function jourDe(iso) {
  const s = String(iso ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** La part du budget en pour cent entiers. L'arrondi ne franchit jamais les 90 % ni les 100 % : 89,5 % reste 89 (« à surveiller » commence à 90 sur la fiche du chantier), 99,6 % reste 99 (pas encore dépassé). */
function partDuBudget(depense, budget) {
  const part = (Math.round(depense * 100) * 100) / Math.round(budget * 100);
  const seuil = [SEUIL_BUDGET, 100].find((s) => part < s && Math.round(part) >= s);
  return seuil ? seuil - 1 : Math.round(part);
}

/**
 * Case « Budgets des chantiers » : les chantiers EN COURS non archivés. Par chantier : part du budget d'achats dépensée (contrôles passés) et part encore à contrôler ;
 * sans budget saisi : `pct` null (« budget à saisir »). Tri : la plus grande part d'abord, les chantiers sans budget à la fin.
 * `sansChantier` ({ nb, montant }) est donné par l'appelant (factures non rejetées sans chantier), ou null s'il n'est pas calculé.
 */
export function calculerBudgets(chantiers, sansChantier = null) {
  const lignes = (chantiers ?? []).filter((c) => c && c.statut === 'en_cours' && c.archive !== true).map((c) => {
    const budget = nombre(c.budget_ht);
    const aBudget = c.budget_renseigne === true && budget > 0;
    const depense = nombre(c.accepte_ht) ?? 0;
    const attente = nombre(c.en_attente_ht) ?? 0;
    return { id: c.chantier_id, nom: c.chantier || 'Chantier sans nom', budget: aBudget ? budget : null, depense, attente,
      pct: aBudget ? partDuBudget(depense, budget) : null, pctAttente: aBudget ? Math.round((Math.round(attente * 100) * 100) / Math.round(budget * 100)) : null };
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.depense - a.depense || a.nom.localeCompare(b.nom, 'fr'));
  return {
    lignes, nbPlus90: lignes.filter((l) => l.pct !== null && l.pct >= SEUIL_BUDGET).length, nbSansBudget: lignes.filter((l) => l.pct === null).length,
    nbAvecBudget: lignes.filter((l) => l.pct !== null).length, sansChantier,
  };
}

const centimes = (v) => { const n = nombre(v); return n === null ? null : Math.round(n * 100); };
/**
 * Case « Factures rangées » (les factures non rejetées du dernier mois complet).
 * Les TROIS taux se comptent en % des EUROS (décision du 27/12/2026), avec la règle de la fiche et de la liste (pourcentDeSommes) : montant fait / montant total des
 * factures mesurables, arrondi en dessous, jamais 100 tant qu'il reste quelque chose.
 *  - chantier : part du montant rangé sur un chantier (ou un autre endroit : stock, aucun chantier) ;
 *    `avancement` : rangées de v_factures_avancement, ou null (vue absente ou en panne : `etat` = 'indisponible').
 *  - bons : LA COLONNE « BL » de la liste des factures fait foi (mêmes choix par ligne) : part du montant dont la ligne a son bon relié ou « Aucun BL » ;
 *    `bons` : rangées de v_bl_factures_avancement, ou null ('indisponible'). Une facture archivée n'a pas de nombre, comme dans la colonne.
 *  - compte : part du montant dont le compte est choisi par une personne (une proposition ne compte pas, comme le rond « Comptes » d'une facture) ; `comptes` : rangées de
 *    v_comptes_montants, null ('indisponible'), ou `false` / absent ('eteint' : l'espace n'a pas les comptes, la ligne ne se montre pas).
 * Chaque taux : { etat: 'ok' | 'vide' (aucune facture mesurable) | 'indisponible', pct, mesurees (factures), restantes: { nb (factures), montant } }.
 */
export function calculerRangement(factures, mois, { avancement = null, bons = null, comptes = false } = {}) {
  const duMois = facturesComptees(factures).filter((f) => f.mois === mois);
  const ids = new Set(duMois.map((f) => String(f.facture_id)));
  // `total` et `fait` en centimes.
  const taux = (mesurees, restantes, total, fait) => (mesurees === 0 ? { etat: 'vide', pct: null, mesurees: 0, restantes: { nb: 0, montant: 0 } }
    : { etat: 'ok', pct: pourcentDeSommes({ nombre: mesurees, reste: restantes.nb, montants: mesurees, total, fait }).pct, mesurees, restantes });
  let chantier = { etat: 'indisponible', pct: null, mesurees: 0, restantes: { nb: 0, montant: 0 } };
  if (Array.isArray(avancement)) {
    let mesurees = 0, nb = 0, reste = 0, somme = 0, fait = 0;
    for (const s of avancement) {
      if (!ids.has(String(s.facture_id))) continue;
      const total = centimes(s.chantiers_total_ht) ?? 0;
      if (!(Number(s.chantiers_montants) > 0) || !(total > 0)) continue; // rien de mesurable : ni au numérateur ni au dénominateur
      mesurees += 1; somme += total;
      if (Number(s.chantiers_reste) > 0) { nb += 1; reste += Math.max(0, total - (centimes(s.chantiers_fait_ht) ?? 0)); fait += centimes(s.chantiers_fait_ht) ?? 0; }
      else fait += total;
    }
    chantier = taux(mesurees, { nb, montant: reste / 100 }, somme, fait);
  }
  let bl = { etat: 'indisponible', pct: null, mesurees: 0, restantes: { nb: 0, montant: 0 } };
  if (Array.isArray(bons)) {
    const archivees = new Set(duMois.filter((f) => f.archivee_le).map((f) => String(f.facture_id)));
    let mesurees = 0, nb = 0, reste = 0, somme = 0, fait = 0;
    for (const s of bons) {
      const id = String(s.facture_id);
      if (!ids.has(id) || archivees.has(id)) continue;
      const total = centimes(s.total_ht) ?? 0;
      if (!(Number(s.montants) > 0) || !(total > 0)) continue; // « – » dans la colonne : ni au numérateur ni au dénominateur
      mesurees += 1; somme += total;
      if (Number(s.reste) > 0) { nb += 1; reste += Math.max(0, total - (centimes(s.fait_ht) ?? 0)); fait += centimes(s.fait_ht) ?? 0; }
      else fait += total;
    }
    bl = taux(mesurees, { nb, montant: reste / 100 }, somme, fait);
  }
  let compte = { etat: comptes === null ? 'indisponible' : 'eteint', pct: null, mesurees: 0, restantes: { nb: 0, montant: 0 } };
  if (Array.isArray(comptes)) {
    const parFacture = new Map();
    for (const c of comptes) {
      const id = String(c.facture_id);
      // Le reste non réparti à 0 € d'une facture à lignes n'attend aucun compte.
      if (!ids.has(id) || (!c.ligne_id && centimes(c.montant_ht) === 0)) continue;
      const x = parFacture.get(id) ?? { total: 0, reste: 0, aFaire: false };
      const montant = Math.abs(centimes(c.montant_ht) ?? 0);
      x.total += montant;
      if (c.etat_compte !== 'valide') { x.aFaire = true; x.reste += montant; }
      parFacture.set(id, x);
    }
    const mesurables = [...parFacture.values()].filter((x) => x.total > 0); // sans montant : hors du taux, comme les deux autres
    const restantes = mesurables.filter((x) => x.aFaire);
    const somme = mesurables.reduce((t, x) => t + x.total, 0), reste = restantes.reduce((t, x) => t + x.reste, 0);
    compte = taux(mesurables.length, { nb: restantes.length, montant: reste / 100 }, somme, somme - reste);
  }
  return { mois, nbFactures: duMois.length, chantier, bons: bl, compte };
}

/**
 * Case « Hausses de prix » : ce que les hausses ont coûté (hausses moins baisses) depuis le 1er janvier de `anneeDepart`, lu dans les carnets de la base (rien n'est recalculé).
 *  - `couts` : { lecture: 'ok' | 'absente' | 'panne' | 'trop', lignes } de v_carnets_hausses_fournisseurs ; pas 'ok' : `total` null avec `raison` ;
 *  - `parMois` : même forme, v_carnets_hausses_mois ; sert à « dont cette année » (null si illisible) ;
 *  - `aDecider` : nombre de hausses à décider, ou null ; `negociations` : lignes de v_negociations, ou null (illisible).
 * `noms` : Map identifiant de fournisseur → nom montré (nom court s'il existe) ; `vraisNoms` : Map identifiant → nom de la fiche, celui sur lequel la liste des prix filtre
 * (`vraiNom` de chaque ligne : le dernier clic l'envoie, jamais le nom court).
 */
export function calculerHausses({ couts, parMois, aDecider = null, negociations = null, noms = new Map(), vraisNoms = new Map(), anneeDepart, anneeCourante }) {
  const depart = `${anneeDepart}-01-01`;
  const memeDepart = (l) => String(l?.date_depart ?? '').slice(0, 10) === depart;
  const base = { depart, anneeCourante, aDecider: Number.isInteger(aDecider) ? aDecider : null, negociations: negociationsEnCours(negociations) };
  if (couts?.lecture !== 'ok') return { ...base, total: null, raison: couts?.lecture ?? 'panne', cetteAnnee: null, nonCalcules: null, parFournisseur: [] };
  const lignes = couts.lignes.filter(memeDepart);
  if (!lignes.length) return { ...base, total: null, raison: 'sans_carnet', cetteAnnee: null, nonCalcules: null, parFournisseur: [] };
  const parFourn = lignes.map((l) => ({ id: String(l.fournisseur_id), nom: noms.get(String(l.fournisseur_id)) || 'Fournisseur sans nom', vraiNom: vraisNoms.get(String(l.fournisseur_id)) || noms.get(String(l.fournisseur_id)) || '', montant: nombre(l.total_euros) ?? 0 }))
    .filter((x) => x.montant !== 0).sort((a, b) => b.montant - a.montant || a.nom.localeCompare(b.nom, 'fr'));
  const debutAnnee = `${anneeCourante}-01-01`;
  const cetteAnnee = parMois?.lecture === 'ok' ? somme(parMois.lignes.filter((l) => memeDepart(l) && String(l.mois ?? '') >= debutAnnee), 'total_euros') : null;
  return { ...base, total: somme(lignes, 'total_euros'), raison: null, cetteAnnee, nonCalcules: lignes.reduce((t, l) => t + (Number(l.nb_articles_sans_calcul) || 0), 0), parFournisseur: parFourn };
}
/** Les négociations ouvertes (à négocier, décision pas archivée) : { nb, plusAncienneJours } ; null si elles n'ont pas pu être lues. */
export function negociationsEnCours(lignes) {
  if (!Array.isArray(lignes)) return null;
  const ouvertes = lignes.filter((l) => l?.etat === 'a_negocier' && !l.decision_archivee_le);
  const jours = ouvertes.map((l) => nombre(l.jours_depuis)).filter((j) => j !== null);
  return { nb: ouvertes.length, plusAncienneJours: jours.length ? Math.max(...jours) : null };
}

// ---- adresses des écrans existants, déjà filtrés (le DERNIER clic). Les noms de paramètres sont ceux des schémas d'adresse des écrans (jamais renommés) ; un test les compare
// aux schémas eux-mêmes (js/modules/achatsfactures/adresse-schema.js, js/modules/tableauachats/adresse-schema.js) : ce module n'importe pas un autre module.
const requete = (paires) => new URLSearchParams(paires.filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString(); // même écriture que js/os/etat-adresse.js
export const ROUTE_FACTURES = 'achatsfactures/liste';
export const ROUTE_CHANTIERS = 'achatschantiers/liste';
export const ROUTE_PRIX_EN_HAUSSE = 'tableauachats/prix-en-hausse';
/** Tri de départ de la liste des Factures : écrit dès qu'un filtre est posé (règle « l'état d'une liste vit dans l'adresse »). */
export const TRI_FACTURES = Object.freeze({ tri: 'date', sens: 'desc' });
export const TRI_HAUSSES = Object.freeze({ tri: 'depense', sens: 'desc' });
/** Factures filtrées : { statut, fournisseur, du, au, chantiersFaits }. */
export function adresseFactures({ statut = '', fournisseur = '', du = '', au = '', chantiersFaits = '' } = {}) {
  return { chemin: ROUTE_FACTURES, requete: requete([['tri', TRI_FACTURES.tri], ['sens', TRI_FACTURES.sens], ['statut', statut], ['fournisseur', fournisseur], ['date_du', du], ['date_au', au], ['chantiers_faits', chantiersFaits]]) };
}
export const adresseChantier = (id) => ({ chemin: id ? `achatschantiers/chantier/${encodeURIComponent(id)}` : ROUTE_CHANTIERS, requete: '' });
/** « Prix en hausse » : vue « À décider » (adresse nue) ou « Tous les articles » d'un fournisseur. */
export function adressePrixEnHausse({ fournisseur = '' } = {}) {
  return fournisseur ? { chemin: `${ROUTE_PRIX_EN_HAUSSE}/tous`, requete: requete([['tri', TRI_HAUSSES.tri], ['sens', TRI_HAUSSES.sens], ['fournisseur', fournisseur]]) } : { chemin: ROUTE_PRIX_EN_HAUSSE, requete: '' };
}

// ---- les cinq cases et leur adresse de détail (tableauachats/tableau/detail/<id>)
export const CASES = Object.freeze([
  Object.freeze({ id: 'a-controler', titre: 'À contrôler' }),
  Object.freeze({ id: 'hausses', titre: 'Hausses de prix' }),
  Object.freeze({ id: 'budgets', titre: 'Budgets des chantiers' }),
  Object.freeze({ id: 'achats', titre: 'Achats HT' }),
  Object.freeze({ id: 'rangees', titre: 'Factures rangées' }),
]);
export const ROUTE_TABLEAU = 'tableauachats/tableau';
export const routeDetail = (id) => `${ROUTE_TABLEAU}/detail/${id}`;
/** La case que nomme une adresse (`segs` : les segments après `tableauachats/tableau`) : son identifiant, null pour la page, undefined pour une adresse inconnue. */
export function caseDeSegments(segs) {
  const l = Array.isArray(segs) ? segs.filter((s) => s !== '') : [];
  if (l.length === 0) return null;
  if (l.length === 2 && l[0] === 'detail' && CASES.some((c) => c.id === l[1])) return l[1];
  return undefined;
}
