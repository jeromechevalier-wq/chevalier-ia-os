// État de l'Échéancier gardé d'un écran à l'autre, le temps de la session : le mois affiché, la vue (`vue` : une des 8 vues de la liste « <vue> ▾ », ou « delegation »), la recherche, les
// filtres de colonne (`colonnes` : { [id de colonne]: filtre }, chantier A14 ; « RÉGLÉ PAR » en est un) et le tri (`tri` : { colonne, sens, critere } ou null). Rien n'est écrit sur le disque
// ni dans la base (« Mes vues » est enregistré à part, par la porte) ; il repart de zéro (« Tout » du mois en cours) quand le module s'arrête (déconnexion, changement de compte) ou que la page se
// recharge.
const neuf = () => ({ mois: null, vue: 'tout', recherche: '', colonnes: {}, tri: null });
let etat = neuf();

export const lireEtat = () => etat;
export function reinitialiserEtat() { etat = neuf(); }
export function poserEtat(partie) { etat = { ...etat, ...partie }; }
