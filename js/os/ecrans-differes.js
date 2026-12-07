// Écrans d'un module chargés quand on les ouvre (étape 4B du temps de chargement, 05/12/2026).
// Chaque module a un `index.js` léger (données, compteurs, recherche, « + ») monté à l'ouverture de la session, et un `ecrans.js` (tout ce qui dessine)
// que ce fichier fait venir au premier affichage d'un écran du module, ou de ses réglages. Même code chez Jérôme et chez les clients.
// Mode d'emploi : docs/creer-un-module.md (« index.js léger + ecrans.js »). État de chargement et d'erreur : docs/consignes-ui.md.
import { h, remplir, vider, toast } from './ui.js';
import { ecranAffiche } from './reperes.js';

export const MESSAGE_ECHEC_ECRAN = 'Cet écran n’a pas pu se charger.';

/**
 * Le rond qui tourne, dans la zone de l'écran (jamais toute la page : le menu reste utilisable). Il porte `data-etat="chargement"`, comme les indicateurs de chargement
 * des écrans eux-mêmes (Mon espace, onglet Devis…) : sur un réseau lent, « un indicateur pendant le chargement » est visible dès le clic, avant même l'arrivée du fichier.
 */
export function blocChargementEcran() {
  return h('div', { class: 'chargement-bloc', role: 'status', dataset: { role: 'chargement-ecran', etat: 'chargement' } },
    h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement'));
}

/**
 * Le message d'échec et son bouton « Réessayer », dans la zone de l'écran. « Réessayer » recharge la page, comme l'échec du montage (js/os/montage.js) :
 * le navigateur retient l'échec d'un fichier importé tant que la page vit (un second `import()` échoue aussitôt, sans rien redemander). L'adresse et la
 * connexion sont gardées : on revient au même écran.
 */
export function blocEchecEcran(reessayer = () => location.reload()) {
  return h('div', { class: 'chargement-bloc echec-ecran', role: 'alert', dataset: { role: 'echec-ecran' } },
    h('p', { class: 'erreur' }, MESSAGE_ECHEC_ECRAN),
    h('button', { type: 'button', class: 'bouton', onclick: reessayer }, 'Réessayer'));
}

/**
 * Les écrans d'un module, chargés à la demande. `importer` : `() => import('./ecrans.js')` (écrit dans le module, pour que l'adresse soit relative à lui).
 * Renvoie :
 *  - `afficher(conteneur, segs, ctx)` : même contrat que celui d'un module. Fichier déjà là : appel direct (rien ne change). Sinon : le rond de chargement,
 *    puis l'écran quand le fichier arrive ; si l'utilisateur est parti entre-temps (autre écran, autre module), rien n'est monté. Renvoie toujours `quitter`.
 *  - `reglages(page, ctx)` : les sections du module dans la page Réglages, si le fichier est là (la page attend `preparerReglages()` avant de l'appeler).
 *  - `preparerReglages()` : null si le fichier d'écrans est déjà là, sinon sa promesse (js/os/reglages.js l'attend avant de ranger les sections).
 *  - `action((ecrans, ...args) => …)` : une fonction pour le « + » ou un bouton posé ailleurs par le module, qui fait venir les écrans puis agit.
 *  - `charger()` : promesse du fichier d'écrans.
 *  - `charges()` : le fichier d'écrans s'il est arrivé, sinon null (pour `arreter()` : rien à arrêter si aucun écran n'a été ouvert).
 */
export function creerEcransDifferes(importer) {
  let ecrans = null;
  let attente = null;
  let tour = 0; // +1 à chaque affichage demandé avant l'arrivée du fichier : seul le dernier monte son écran

  function charger() {
    if (ecrans) return Promise.resolve(ecrans);
    attente ??= Promise.resolve().then(importer).then((m) => { ecrans = m; return m; }, (e) => { attente = null; throw e; });
    return attente;
  }

  function afficher(conteneur, segs, ctx) {
    if (ecrans) { tour += 1; const q = ecrans.afficher(conteneur, segs, ctx); ecranAffiche(); return q; } // chemin direct ; un affichage différé encore en route (fichier tout juste arrivé) est annulé
    const moi = ++tour;
    let parti = false;
    let quitterEcran = null;
    remplir(conteneur, blocChargementEcran());
    charger().then((m) => {
      if (parti || moi !== tour) return; // l'utilisateur est déjà ailleurs
      vider(conteneur);
      try {
        const q = m.afficher(conteneur, segs, ctx);
        if (typeof q === 'function') quitterEcran = q;
        ecranAffiche(); // repère « écran affiché » (js/os/reperes.js) : un seul par page
      } catch (e) {
        // L'écran a planté pendant son montage différé : jamais une zone vide ni une erreur muette, le même message que pour un fichier absent.
        console.error('Montage de l’écran impossible', e);
        if (moi === tour) remplir(conteneur, blocEchecEcran());
      }
    }, (e) => {
      console.warn('Chargement de l’écran impossible', e);
      if (parti || moi !== tour) return;
      remplir(conteneur, blocEchecEcran());
    });
    return () => { parti = true; quitterEcran?.(); };
  }

  /** Une action qui a besoin des écrans (« + », bouton posé ailleurs) : elle les fait venir puis s'exécute ; fichier introuvable : un message, jamais une erreur muette. */
  // Pendant que le fichier arrive, la même action redemandée (double clic, touche répétée) est ignorée : jamais deux fenêtres empilées. Le curseur « occupé » dit que ça vient.
  const action = (faire) => {
    let enAttente = false;
    return (...args) => {
      if (ecrans) return Promise.resolve(faire(ecrans, ...args)); // fichier déjà là : tout de suite, comme avant
      if (enAttente) return Promise.resolve();
      enAttente = true;
      document.body.style.cursor = 'progress';
      return charger().then((m) => faire(m, ...args), (e) => {
        console.warn('Chargement de l’écran impossible', e);
        toast('Impossible d’ouvrir cet écran pour le moment. Réessaie.', { type: 'erreur' });
      }).finally(() => { enAttente = false; document.body.style.cursor = ''; });
    };
  };

  return {
    afficher,
    action,
    reglages: (page, ctx) => ecrans?.reglages?.(page, ctx),
    preparerReglages: () => (ecrans ? null : charger()),
    charger,
    charges: () => ecrans,
    enCours: () => !ecrans && attente !== null, // le fichier a été demandé et n'est pas encore là
  };
}
