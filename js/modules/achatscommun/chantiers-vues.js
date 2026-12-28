// Les deux vues de la même liste de chantiers (L6, 25/12/2026) : « Suivi des chantiers » et « Rentabilité des chantiers ». Le titre de l'écran est le bouton « Vue » du gabarit ;
// il n'existe que si les deux modules sont montés. Choisir une vue est une navigation (le bouton « Retour » du navigateur marche).
import { h, iconeInfo } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { boutonVue } from '../crm/barre-liste.js';

export const VUES_CHANTIERS = Object.freeze([
  Object.freeze({ id: 'suivi', nom: 'Suivi des chantiers', route: 'achatschantiers/liste', bulle: 'Suivi : le budget d’achats, les dates et le statut de chaque chantier.' }),
  Object.freeze({ id: 'rentabilite', nom: 'Rentabilité des chantiers', route: 'rentabilite/liste', bulle: 'Rentabilité : le vendu, les achats, la main-d’œuvre et la marge de chaque chantier.' }),
]);

// La liste n'a qu'un onglet principal, donc une seule mémoire de page : au changement de vue, la recherche et les filtres repartent à zéro (MU2). Lu une fois par la liste « Suivi ».
let vueChangee = false;
export function prendreChangementDeVue() { const v = vueChangee; vueChangee = false; return v; }

export function titreDesVues(courante) {
  const vue = VUES_CHANTIERS.find((v) => v.id === courante) ?? VUES_CHANTIERS[0];
  return h('div', { class: 'chantiers-titre' },
    boutonVue({
      nom: vue.nom, courante: vue.id, groupes: [{ titre: 'Vues fournies', vues: VUES_CHANTIERS.map((v) => ({ id: v.id, nom: v.nom })) }],
      surChoix: (id) => { const v = VUES_CHANTIERS.find((x) => x.id === id); if (v && v.id !== vue.id) { vueChangee = true; naviguer(v.route); } },
    }),
    iconeInfo(vue.bulle, vue.nom));
}
