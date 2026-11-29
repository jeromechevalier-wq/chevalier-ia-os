// Code partagé des modules Achats (PR A17, 29/11/2026) : LE petit composant « cadenas + bulle ». Un seul composant pour tous les écrans Achats (décision A20 du
// 28/11/2026 : grand socle commun) : la fiche du volet Factures (SIREN, SIRET des agences, article du fournisseur, champs cadenassés par le mode d'emploi),
// la bulle de l'onglet Articles, et demain le SIREN et l'IBAN (PR A15-2).
// C'est la bulle d'explication commune (iconeInfo de js/os/ui.js : survol, focus clavier, toucher ; Échap ou un clic ailleurs la ferme), avec un cadenas à la place du « i ».
import { icone, iconeInfo } from '../../os/ui.js';

/**
 * `phrase` : le texte de la bulle ; `nom` : ce qu'elle explique (lu à voix haute : « Explication : <nom> : <phrase> ») ; `cle` : posée dans `data-cadenas`.
 * Rend un bouton (data-role="cadenas", classe af-cadenas), ou null sans phrase.
 */
export function bulleCadenas(phrase, nom = '', cle = '') {
  const b = iconeInfo(phrase, nom);
  if (!b) return null;
  b.querySelector('svg')?.replaceWith(icone('lock', { taille: 14 }));
  // iconeInfo remplace toute espace (\s) par une espace simple : on remet le texte de la phrase en gardant ses espaces insécables (le « ; » ne commence
  // jamais une ligne de la bulle ; relecture Fable de la PR 807). Seuls les blancs ordinaires sont resserrés.
  const t = String(phrase).replace(/[ \t\r\n]+/g, ' ').trim();
  const bulle = b.querySelector('[role="tooltip"]');
  if (bulle) bulle.textContent = t;
  b.setAttribute('aria-label', `Explication${nom ? ` : ${nom}` : ''} : ${t}`);
  b.classList.add('af-cadenas');
  b.dataset.role = 'cadenas';
  if (cle) b.dataset.cadenas = cle;
  return b;
}
