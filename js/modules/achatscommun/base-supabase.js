// Code partagé des modules Achats : savoir si la connexion est une base Supabase (ancienne base, sans les dernières tables) et le mot dit quand un geste n'y existe pas.
// (Anciennement dans ibans-faux.js, retiré le 12/12/2026 avec le circuit de vérification des IBAN.) Aucun réseau, aucune coque.

/** Vrai si la connexion est une base Supabase : certaines tables et colonnes n'y existent pas (jamais demandées). */
export const estBaseSupabase = (c) => typeof c?.estSupabase === 'function' && c.estSupabase() === true;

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
