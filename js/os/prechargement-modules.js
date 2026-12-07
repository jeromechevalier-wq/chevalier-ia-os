// Préchargement des fichiers des modules ALLUMÉS de la session (solution 1 de docs/etude-lenteur-affichage.md, 07/12/2026). Les listes viennent de
// js/os/prechargement-liste.js (généré par scripts/prechargement.js, vérifié par un test) : pas de liste figée dans la page, un client ne télécharge que ses modules.
// Précharger n'est pas exécuter : <link rel="modulepreload"> demande le fichier (et lui seul) en parallèle des autres ; l'ordre d'exécution ne change pas.
// Même politique de cache qu'avant, même code chez Jérôme et chez les clients. Un échec de préchargement n'est jamais une erreur : l'`import()` normal reprend la main.
import { PRECHARGEMENT } from './prechargement-liste.js';

/** Adresse absolue d'un fichier du dépôt (« js/os/ui.js ») : la même que celle de l'`import()` qui le demandera plus tard (sinon le préchargement ne servirait à rien). */
const adresse = (fichier) => new URL(`../../${fichier}`, import.meta.url).href;

/** Les fichiers d'une étape (`modules` ou `ecrans`) pour ces modules, sans doublon, dans l'ordre. Un module inconnu de la liste est ignoré. */
export function fichiersAPrecharger(idsModules, etape, liste = PRECHARGEMENT) {
  const fichiers = [];
  for (const id of idsModules) for (const f of liste[id]?.[etape] ?? []) if (!fichiers.includes(f)) fichiers.push(f);
  return fichiers;
}

/** Pose un <link rel="modulepreload"> par fichier, sauf s'il y en a déjà un (le noyau, un appel précédent). Renvoie les adresses ajoutées. */
export function precharger(fichiers, doc = globalThis.document) {
  const ajoutes = [];
  const head = doc?.head;
  if (!head) return ajoutes;
  const deja = new Set([...doc.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.href));
  for (const f of fichiers) {
    const href = adresse(f);
    if (deja.has(href)) continue;
    const l = doc.createElement('link');
    l.rel = 'modulepreload';
    l.href = href;
    head.append(l);
    deja.add(href);
    ajoutes.push(href);
  }
  return ajoutes;
}

/** Au montage (js/os/montage.js) : les fichiers des index.js des modules allumés, juste avant leurs `import()`. */
export function prechargerModules(idsModules, doc) {
  try { return precharger(fichiersAPrecharger(idsModules, 'modules'), doc); } catch { return []; }
}

/**
 * Crochet de test (mode émulateurs seulement : localhost avec ?emulateurs=1, comme js/os/firebase.js) : les parcours qui comptent les fichiers demandés « avant l'ouverture d'un écran »
 * (tests/e2e/chargement-*.spec.js) coupent ce préchargement ; le parcours qui le vérifie le rallume. Jamais actif en production.
 */
export function sansPrechargementDeTest(w = globalThis) {
  return !!w.location && ['localhost', '127.0.0.1'].includes(w.location.hostname) && new URLSearchParams(w.location.search).get('emulateurs') === '1' && w.__emulateurs?.sansPrechargementEcrans === true;
}

const auRepos = (action, w = globalThis) => (typeof w.requestIdleCallback === 'function' ? w.requestIdleCallback(action, { timeout: 4000 }) : setTimeout(action, 1500));

/** Une fois l'accueil affiché, quand le navigateur est au repos : les ecrans.js des modules allumés (leur première ouverture n'attend plus la cascade). */
export function prechargerEcransAuRepos(idsModules, { doc, repos = auRepos, sans = sansPrechargementDeTest() } = {}) {
  if (sans) return;
  repos(() => { try { precharger(fichiersAPrecharger(idsModules, 'ecrans'), doc); } catch { /* le préchargement n'est jamais une erreur */ } });
}
