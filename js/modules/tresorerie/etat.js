// État de l'écran Trésorerie gardé d'un écran à l'autre : l'onglet, le bouton-filtre, les filtres de colonne (`colonnes` : { [id de colonne]: filtre }, chantier A14 ; « RÉGLÉ PAR » en est un)
// et le tri (`tri` : { colonne, sens, critere } ou null). Rien n'est écrit sur le disque ni dans la base ; il repart de zéro
// quand le module s'arrête (déconnexion, changement de compte) ou que la page se recharge.
const neuf = () => ({ mois: null, bouton: 'tout', colonnes: {}, tri: null, onglet: null });   // `onglet` : 'prevision' quand l'onglet PRÉVISION est ouvert, sinon un mois
let etat = neuf();

export const lireEtat = () => etat;
export function reinitialiserEtat() { etat = neuf(); }
export function poserEtat(partie) { etat = { ...etat, ...partie }; }
