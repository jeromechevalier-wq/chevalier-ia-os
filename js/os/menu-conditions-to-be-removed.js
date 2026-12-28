// Entrées du menu qu'un module montre ou cache selon son état (L6, 25/12/2026 ; registre.js, champ `selonModule`) : la coque ne sait pas pourquoi. Le module répond à
// `lireVisibiliteMenu(cle)` (index.js) et annonce ici tout changement. Tant que la réponse n'est pas connue, l'entrée reste cachée.
const abonnes = new Set();
export function annoncerVisibiliteMenu(cle, visible) { for (const f of abonnes) f(cle, visible === true); }
export function surVisibiliteMenu(f) { abonnes.add(f); return () => abonnes.delete(f); }
