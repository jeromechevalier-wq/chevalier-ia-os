// Code partagé des écrans Achats (décision de Jérôme du 07/12/2026) : un prix d'article dit son unité, avec UNE seule fonction (voir unite-achat.js pour la table des
// unités et la version texte). Ici la version « écran » : unité absente = le prix puis un ⓘ « Unité non lue sur la facture. ». Les exports gardent l'unité brute.
import { h, iconeInfo } from '../../os/ui.js';
import { formater } from './formats-prix.js';
import { BULLE_UNITE_NON_LUE, libelleUniteAchat } from './unite-achat.js';

export { BULLE_UNITE_NON_LUE, libelleUniteAchat, prixParUnite } from './unite-achat.js';

/** Ajoute l'unité à un prix déjà écrit (un prix ou une fourchette « 9,00 € – 10,00 € ») pour un écran : « … / kg » ; unité absente : le prix puis un ⓘ « Unité non lue sur la facture. ». */
export function avecUnite(contenu, unite, { libelle = 'Prix', motUnite = null } = {}) {
  // C2 : `motUnite`, le mot déjà écrit (celui du menu des unités, « ml » compris) ; sinon la table commune.
  const u = motUnite || libelleUniteAchat(unite);
  const racine = (...fils) => h('span', { class: 'prix-unite', dataset: { role: 'prix-unite' } }, ...fils);
  const nombre = h('span', { class: 'prix-nombre' }, contenu); // le tableau des lignes d'une facture l'empêche de se couper
  return u ? racine(nombre, ` / ${u}`) : racine(nombre, ' ', iconeInfo(BULLE_UNITE_NON_LUE, `${libelle} : unité`));
}

/** Le même prix pour un écran : « 10,00 € / unité » (voir `avecUnite`). Prix absent : `null` (l'écran garde son « – ⓘ »). */
export function prixAvecUnite(prix, unite, options = {}) {
  const p = formater(prix, 'prix');
  return p === '' ? null : avecUnite(p, unite, options);
}
