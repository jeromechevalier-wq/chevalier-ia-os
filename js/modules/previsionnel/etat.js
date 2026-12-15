// État de l'écran Prévisionnel gardé d'un écran à l'autre : le mois choisi et les groupes de lignes sans montant dépliés. Rien n'est écrit sur le disque ni dans la base ; il repart de zéro
// quand le module s'arrête (déconnexion, changement de compte) ou que la page se recharge.
const neuf = () => ({ mois: null, depliees: new Set() });
let etat = neuf();

export const lireEtat = () => etat;
export function reinitialiserEtat() { etat = neuf(); }
export function poserEtat(partie) { etat = { ...etat, ...partie }; }
