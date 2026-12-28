// Montage des modules d'une session (étape 4A du temps de chargement, 04/12/2026) : tous les modules sont chargés EN MÊME TEMPS (leurs fichiers se
// chevauchent au lieu de s'additionner), et non plus l'un après l'autre. Même code chez Jérôme (js/main.js) et chez un client (js/os/espace-modules.js).
import { h } from './ui.js';
import { prechargerModules } from './prechargement-modules.js';
import { repere } from './reperes.js';

const montes = new Set();
/** Vrai si ce module a été monté dans la session : un écran d'un autre module ne montre ses éléments que dans ce cas (ex. : « Sous-traitant » sur la fiche fournisseur). */
export const moduleMonte = (id) => montes.has(id);

/** Un module n'a pas pu être chargé (réseau coupé, fichier absent) : la session n'est pas ouverte du tout, jamais à moitié. */
export class EchecMontage extends Error {
  constructor(cause) {
    super('Montage des modules impossible');
    this.name = 'EchecMontage';
    this.cause = cause;
  }
}

/**
 * Charge tous les modules en parallèle et renvoie la Map id -> interface DANS L'ORDRE de `modules` (l'ordre du registre : celui de `demarrer`, du menu
 * et des objectifs de départ ne dépend pas de l'ordre d'arrivée des fichiers). Un seul échec : EchecMontage, aucune interface rendue.
 */
export async function monterModules(modules) {
  let interfaces;
  try {
    prechargerModules(modules.map((m) => m.id)); // fichiers des SEULS modules allumés, demandés tous ensemble avant les import() : la cascade (5 vagues) disparaît
    interfaces = await Promise.all(modules.map((m) => m.monter()));
    repere('modules');
  } catch (e) {
    throw new EchecMontage(e);
  }
  montes.clear(); // la dernière session ouverte fait foi
  for (const m of modules) montes.add(m.id);
  return new Map(modules.map((m, i) => [m.id, interfaces[i]]));
}

export const MESSAGE_ECHEC_MONTAGE = 'Impossible de charger cette partie de l’application.';

/**
 * Le message d'échec avec son bouton « Réessayer » (jamais de page blanche). « Réessayer » recharge la page : le navigateur retient l'échec d'un fichier
 * importé tant que la page vit (un second `import()` de la même adresse échoue aussitôt, sans rien redemander : constaté dans Chromium le 04/12/2026) ;
 * seul un rechargement redemande vraiment les fichiers. La connexion et l'adresse (#/…) sont gardées : on revient au même écran.
 */
export function blocEchecMontage(reessayer = () => location.reload()) {
  return h('div', { class: 'chargement-panne', role: 'alert', dataset: { role: 'echec-montage' } },
    h('p', {}, MESSAGE_ECHEC_MONTAGE),
    h('button', { type: 'button', class: 'bouton', onclick: reessayer }, 'Réessayer'));
}
