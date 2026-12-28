// Code partagé des modules Achats : savoir si la connexion est une base Supabase (ancienne base, sans les dernières tables) et le mot dit quand un geste n'y existe pas.
// (Anciennement dans ibans-faux.js, retiré le 12/12/2026 avec le circuit de vérification des IBAN.) Aucun réseau, aucune coque.

/** Vrai si la connexion est une base Supabase : certaines tables et colonnes n'y existent pas (jamais demandées). */
export const estBaseSupabase = (c) => typeof c?.estSupabase === 'function' && c.estSupabase() === true;

// Ce que les écrans ont appris de la connexion, pour le « + Nouveau » (qui ne lit rien au démarrage) : tant qu'on ne sait pas, rien n'est grisé.
let supabaseVue = false;
export const noterBaseSupabase = (v) => { supabaseVue = v === true; };
export const baseSupabaseConnue = () => supabaseVue;

/** La raison écrite quand un geste n'existe pas avec cette base. */
export const RAISON_SUPABASE = 'Pas encore possible avec cette base.';

// PERF1 · P5 (16/12/2026) : les tables et colonnes des fournisseurs d'essai et des factures de test, à UN seul endroit, dans ce fichier PUR déjà chargé avec essai.js
// (aucun fichier de plus au démarrage, chez Jérôme comme chez un client) : lues par l'écran (essai.js les réexporte telles quelles) ET par le serveur
// (achatsfactures/lectures-page.js, plan de lectures de l'action `page_facture`). Jamais de copie à la main.
export const TABLE_FOURNISSEURS_ESSAI = 'fournisseurs';
/** Lue À PART (colonne absente avant 027, et chez Supabase) : un échec ne casse jamais une liste. */
export const COLONNES_ESSAI = ['id', 'siren', 'essai'];
/** A64 : la vue des factures de test (036) : une ligne par facture de test, marquée à la main (`marquee`) ou par son fournisseur de test (`par_fournisseur`). */
export const VUE_FACTURES_TEST = 'v_factures_test';
export const COLONNES_FACTURES_TEST = ['facture_id', 'marquee', 'par_fournisseur'];

// 138 (A1a, 21/12/2026) : les LECTURES des fournisseurs de test et des factures de test (A41, A64), sorties de essai.js (qui les réexporte telles quelles) et rangées ici,
// dans ce fichier PUR déjà chargé au démarrage (aucun fichier de plus) : lues par l'écran ET par le serveur (achatsfactures/donnees.js, copié par scripts/preparer-fonctions.js
// pour le statut des contrôles des factures). Aucun réseau ici : la connexion à la base est donnée par l'appelant.

/**
 * Les fournisseurs d'essai de cette base : { ids: Set, sirens: Set }, ou null (Supabase, colonne inconnue car 027 pas installée, refus, lecture coupée).
 * null = aucun fournisseur d'essai connu : les contrôles restent ceux d'avant (jamais plus vert à cause d'une panne).
 */
export async function lireEssais(c) {
  if (!c || estBaseSupabase(c)) return null;
  try {
    const r = await c.lire(TABLE_FOURNISSEURS_ESSAI, { colonnes: COLONNES_ESSAI, tri: ['id'] });
    if (r.tronque) return null;
    const coches = r.lignes.filter((x) => x.essai === true);
    return { ids: new Set(coches.map((x) => x.id)), sirens: new Set(coches.map((x) => x.siren).filter((s) => typeof s === 'string' && s)) };
  } catch { return null; }
}

/** Le fournisseur (id ou SIREN) est-il un fournisseur d'essai ? */
export const estEssai = (essais, { id = null, siren = null } = {}) => !!essais && ((!!id && essais.ids.has(id)) || (!!siren && essais.sirens.has(siren)));

/**
 * A64 : les factures de test de cette base (ou de la seule facture `factureId`, pour Examiner) : Map(facture_id → { marquee, parFournisseur }), ou null (Supabase, vue absente car 036 pas installée, refus, lecture coupée).
 * null = on ne sait pas : l'écran retombe sur les fournisseurs de test (affichage seulement) et ne montre ni le menu ni le filtre « Tests ». Jamais d'erreur levée.
 */
export async function lireFacturesTest(c, factureId = null) {
  if (!c || estBaseSupabase(c)) return null;
  try {
    const filtres = factureId ? [['facture_id', 'eq', factureId]] : [];
    const r = await c.lire(VUE_FACTURES_TEST, { colonnes: COLONNES_FACTURES_TEST, filtres, tri: ['facture_id'] });
    if (r.tronque) return null;
    return new Map(r.lignes.filter((x) => x.facture_id).map((x) => [x.facture_id, { marquee: x.marquee === true, parFournisseur: x.par_fournisseur === true }]));
  } catch { return null; }
}
