// Code partagé des modules Achats (machine à calculer les hausses, étapes 5 et 6) : dessiner une case « Coût de la hausse » (dessin validé MH v2, 21/12/2026) : « 220 € · +10 % », une baisse en vert
// AVEC son signe et le mot « (baisse) », « · N sans calcul », et « – ⓘ » quand la valeur manque. La même case pour les listes et les cartes du Kanban ; les textes viennent de cout-hausses-liste.js.
import { h, icone, iconeInfo, valeurManquante } from '../../os/ui.js';
import { feuilleCommune } from './feuille-commune.js';
import { TEXTE_COUT_EN_LECTURE, TITRE_COUT, depuisCout, enBaisse, libelleCout, raisonCoutNonLu, texteEuros, textePourcentage } from './cout-hausses-liste.js';

export function celluleCout(c, annee) {
  feuilleCommune();
  const nom = libelleCout(annee);
  if (c.etat === 'lecture') return h('span', { class: 'aide', role: 'status', title: TEXTE_COUT_EN_LECTURE, dataset: { role: 'cout-lecture' } }, '…');
  if (c.etat === 'manque') return valeurManquante(c.raison, nom);
  // Le pourcentage seul manque : son « – ⓘ » porte toute l'explication (une cause, un seul ⓘ).
  const sansPourcentage = c.pourcentage === null;
  return h('span', { class: `cout-hausses${enBaisse(c) ? ' cout-baisse' : ''}`, dataset: { role: 'cout-montant' } },
    h('span', { class: 'cout-partie' }, texteEuros(c.euros), ' ·'), ' ',
    h('span', { class: 'cout-partie' }, sansPourcentage ? valeurManquante(c.raison, nom) : textePourcentage(c.pourcentage), enBaisse(c) ? ' (baisse)' : null),
    c.sans ? [' ', h('span', { class: 'aide cout-partie', dataset: { role: 'cout-sans-calcul' } }, `· ${c.sans} sans calcul`)] : null,
    c.raison && !sansPourcentage ? [' ', iconeInfo(c.raison, nom)] : null);
}

/** Le sous-titre gris de l'en-tête : « depuis le 01/01/26 ». L'en-tête écrit « Coût de la hausse » (TITRE_COUT). */
export const sousTitreCout = (annee) => h('span', { class: 'aide entete-sous', dataset: { role: 'cout-sous-titre' } }, depuisCout(annee));
export { TITRE_COUT };

/** Le bandeau d'une lecture qui n'a pas abouti (M5) ; « Réessayer » seulement quand une nouvelle lecture peut aider. null quand il n'y a rien à dire (base sans les carnets : chaque case le dit). */
export function bandeauCout(lus, reessayer) {
  if (lus?.lecture !== 'panne' && lus?.lecture !== 'trop') return null;
  return h('div', { class: 'ligne-boutons', role: 'status', dataset: { role: 'bandeau-cout' } }, h('span', { class: 'aide' }, raisonCoutNonLu(lus)),
    lus.lecture === 'panne' ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-cout' }, onclick: reessayer }, icone('refresh-cw', { taille: 16 }), 'Réessayer') : null);
}
