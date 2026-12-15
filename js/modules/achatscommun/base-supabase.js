// Code partagé des modules Achats : savoir si la connexion est une base Supabase (ancienne base, sans les dernières tables) et le mot dit quand un geste n'y existe pas.
// (Anciennement dans ibans-faux.js, retiré le 12/12/2026 avec le circuit de vérification des IBAN.) Aucun réseau, aucune coque.

/** Vrai si la connexion est une base Supabase : certaines tables et colonnes n'y existent pas (jamais demandées). */
export const estBaseSupabase = (c) => typeof c?.estSupabase === 'function' && c.estSupabase() === true;

/** La raison écrite quand un geste n'existe pas avec cette base. */
export const RAISON_SUPABASE = 'Pas encore possible avec cette base.';
