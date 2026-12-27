// Routage par ancre : #/crm/accueil (défaut), #/crm/kanban, #/crm/liste, #/crm/fiche/<id>, #/reglages.
// Chez un client (chantier 7), toutes les routes des modules vivent sous #/espace/<client>/… : `definirPrefixe('espace/<client>')` fait
// que routeCourante() rend la route SANS ce préfixe (les modules continuent de parler en `crm/personnes`) et que naviguer() / lien() le remettent.
// Sans préfixe (CRM de Jérôme), rien ne change.
export const ROUTE_DEFAUT = 'crm/accueil';

let prefixe = '';

/** Préfixe de route d'un client, ou '' pour le CRM de Jérôme. */
export function definirPrefixe(p = '') {
  prefixe = String(p ?? '').split('/').filter(Boolean).join('/');
  routeDeSuivi = typeof location === 'undefined' ? '' : routeCourante(); // le préfixe change la lecture de l'adresse : le suivi repart de la page actuelle
}

/** Route (sans le « # » ni le préfixe) lue dans une adresse de la forme #/…. Fonction pure, testée seule. */
export function routeDepuisHash(hash, pref = '') {
  // AM3 : une adresse peut porter une requête (#/achatsfactures/liste?tri=montant). Le « ? » LITTÉRAL (avant tout décodage) la sépare du chemin ; un « ? » faisant partie d'un identifiant
  // arrive toujours encodé (%3F, encodeURIComponent) et reste donc dans la route. Sans « ? » littéral : résultat identique à celui d'avant.
  const brut = decoder(sansRequete(String(hash ?? '')).replace(/^#\/?/, '')).replace(/\/+$/, '');
  if (!pref) return brut || ROUTE_DEFAUT;
  const bas = brut.toLowerCase();
  const p = pref.toLowerCase();
  if (bas === p) return '';
  if (bas.startsWith(`${p}/`)) return brut.slice(p.length + 1);
  return '';
}

// Un lien coupé ou tapé à la main (« % » seul) est lu tel quel : sans cela, l'erreur arrêtait le démarrage de l'appli (écran vide).
export const decoder = (texte) => { try { return decodeURIComponent(texte); } catch { return texte; } };
const sansRequete = (hash) => { const i = hash.indexOf('?'); return i < 0 ? hash : hash.slice(0, i); };

/** La requête (texte après le premier « ? » littéral, sans le « ? ») d'une adresse, ou '' : jamais d'exception. Fonction pure. */
export function requeteDepuisHash(hash) {
  try {
    const t = String(hash ?? '');
    const i = t.indexOf('?');
    return i < 0 ? '' : t.slice(i + 1);
  } catch { return ''; }
}

/** La requête de l'adresse actuelle ('' sans requête, ou hors navigateur). Les écrans qui ne la lisent pas ne la voient pas. */
export function requeteCourante() {
  return typeof location === 'undefined' ? '' : requeteDepuisHash(location.hash);
}

/** L'adresse (#/…) est-elle déjà sous ce préfixe de client ? (Une requête éventuelle est ignorée.) */
export function estSousPrefixe(hash, pref) {
  const bas = sansRequete(String(hash ?? '')).replace(/^#\/?/, '').toLowerCase();
  const p = String(pref ?? '').toLowerCase();
  return Boolean(p) && (bas === p || bas.startsWith(`${p}/`));
}

/** Adresse (avec « # ») d'une route de module. */
export function lien(chemin, pref = prefixe) {
  const c = String(chemin ?? '').replace(/^#?\/+/, '');
  return `#/${pref ? `${pref}/` : ''}${c}`.replace(/\/+$/, '');
}

/** Adresse d'un chemin AVEC une requête (sans « ? » ; vide = adresse nue). La requête est toujours un argument à part : `lien()` ne devine jamais une requête dans un chemin. */
export function adresseAvecRequete(chemin, requete = '', pref = prefixe) {
  const r = String(requete ?? '').replace(/^\?/, '');
  return `${lien(chemin, pref)}${r ? `?${r}` : ''}`;
}

export function routeCourante() {
  return routeDepuisHash(location.hash, prefixe);
}

export function segments(route = routeCourante()) {
  return route.split('/').filter(Boolean);
}

export function naviguer(chemin, { remplacer = false, requete = '' } = {}) {
  const cible = adresseAvecRequete(chemin, requete);
  if (location.hash === cible) return;
  if (remplacer) {
    remplacement = true;
    try {
      history.replaceState(null, '', `${location.pathname}${location.search}${cible}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } finally { remplacement = false; } // même si la garde de sortie annule ce changement
  } else {
    location.hash = cible;
  }
}

/**
 * Change l'adresse SANS réafficher l'écran (A21, 30/11/2026) : un écran ouvert avec un filtre venu de l'adresse (#/achatsfactures/liste/a-examiner) dont la personne
 * éteint le filtre remet l'adresse sans filtre, pour qu'un rechargement ou un signet redonne ce qu'elle voit. Aucune entrée d'historique en plus (le retour arrière
 * ramène à la page d'avant), aucun événement « hashchange » (l'écran n'est pas relu).
 */
export function remplacerAdresse(chemin, { requete = '' } = {}) {
  const cible = adresseAvecRequete(chemin, requete);
  if (memeAdresse(location.hash, cible)) return;
  // AM3 : la cadence de replaceState est limitée par certains navigateurs (Safari lève une erreur) : on ne casse rien, l'adresse restera celle d'avant.
  try { history.replaceState(history.state, '', `${location.pathname}${location.search}${cible}`); } catch (e) { console.warn('adresse non remplacée', e?.message); return; }
  derniereAdresse = cible;
  const avant = routeDeSuivi;
  routeDeSuivi = routeCourante();
  if (routeDeSuivi === avant) return; // AM3 : seule la requête a changé : le menu et la barre d'onglets n'ont rien à rallumer (sinon un clic juste après une frappe pourrait se perdre)
  // L'écran n'est pas relu, mais le menu allume l'entrée de la nouvelle adresse (sinon « Factures en cours » resterait allumé et « Toutes les factures » ne ferait rien).
  for (const rappel of [...abonnesRemplacement]) { try { rappel(routeDeSuivi); } catch (e) { console.warn('adresse remplacée : abonné en erreur', e?.message); } }
}

/** Deux adresses sont-elles les mêmes ? Le navigateur peut les encoder autrement (shell.js, adresseActuelle) : on compare aussi décodées. */
function memeAdresse(a, b) {
  if (a === b) return true;
  if (requeteDepuisHash(a) !== requeteDepuisHash(b)) return false; // la requête se compare telle quelle (décoder « %26 » changerait son sens)
  try { return decodeURIComponent(sansRequete(a)) === decodeURIComponent(sansRequete(b)); } catch { return false; }
}

const abonnesRemplacement = new Set();
/** `rappel(route)` est appelé quand `remplacerAdresse` a changé l'adresse sans réafficher l'écran (la coque y rallume la bonne entrée du menu). Renvoie la fonction qui retire l'écouteur. */
export function surAdresseRemplacee(rappel) {
  abonnesRemplacement.add(rappel);
  return () => abonnesRemplacement.delete(rappel);
}

// Route d'où l'on vient (sans le préfixe du client), pour qu'un écran puisse proposer « Retour » : '' tant qu'on n'a pas changé de page (ouverture directe, rechargement).
// Une redirection (naviguer avec `remplacer`) ne compte pas : la page qu'elle remplace n'a jamais été « vue ».
let remplacement = false;
let dernierEstUnRemplacement = false;
/** Le changement d'adresse en cours est-il une redirection (naviguer avec `remplacer`) ? À lire depuis un écouteur de « hashchange » posé après celui du routeur. */
export function estUnRemplacement() {
  return dernierEstUnRemplacement;
}
let routeAvant = '';
let routeDeSuivi = typeof location === 'undefined' ? '' : routeCourante();

/** La route de la page précédente (sans préfixe), ou '' si on ne sait pas. */
export function routePrecedente() {
  return routeAvant;
}

const abonnesAnnulation = new Set();
/** `rappel()` est appelé quand la garde de sortie a arrêté une navigation (la personne a choisi « Rester »). Renvoie la fonction qui retire l'écouteur. */
export function surNavigationAnnulee(rappel) {
  abonnesAnnulation.add(rappel);
  return () => abonnesAnnulation.delete(rappel);
}

export function surChangementRoute(rappel) {
  const f = () => rappel(routeCourante());
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
}

/**
 * Chez un client : les liens écrits en dur par les modules (`href="#/crm/personnes/…"`) sont ramenés sous le préfixe du client.
 * Ne fait rien sans préfixe. Renvoie la fonction qui retire l'écouteur.
 */
export function suivreLiensDuPrefixe() {
  if (!prefixe) return () => {};
  const surClic = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target?.closest?.('a[href^="#/"]');
    if (!a || a.hasAttribute('data-hors-prefixe')) return; // data-hors-prefixe : lien volontairement hors du préfixe (« Espace complet » du portail)
    const cible = a.getAttribute('href');
    if (estSousPrefixe(cible, prefixe)) return;
    e.preventDefault();
    naviguer(cible.replace(/^#\/?/, ''));
  };
  // Clic droit, Ctrl/Cmd+clic, clic molette : le navigateur ouvre le href tel quel. On le réécrit donc avant (survol, clavier, appui),
  // pour que « ouvrir dans un nouvel onglet » et l'adresse affichée en bas du navigateur gardent le préfixe du client.
  const reecrire = (e) => {
    const a = e.target?.closest?.('a[href^="#/"]');
    if (!a || a.hasAttribute('data-hors-prefixe')) return;
    const cible = a.getAttribute('href');
    if (!cible || estSousPrefixe(cible, prefixe)) return;
    a.setAttribute('href', lien(cible.replace(/^#\/?/, '')));
  };
  const avant = ['mouseover', 'focusin', 'pointerdown', 'mousedown', 'auxclick', 'contextmenu'];
  for (const type of avant) document.addEventListener(type, reecrire, true);
  document.addEventListener('click', surClic);
  return () => {
    document.removeEventListener('click', surClic);
    for (const type of avant) document.removeEventListener(type, reecrire, true);
  };
}

// ---------------------------------------------------------------- garde de sortie
// Une page avec un brouillon non enregistré (Réglages) déclare une garde : tant qu'elle répond « modifié », un changement d'adresse est annulé
// puis une fenêtre demande « Quitter sans enregistrer ? ». Sans brouillon modifié, la navigation n'est jamais touchée.
const gardes = new Set();
let derniereAdresse = typeof location === 'undefined' ? '' : location.hash;
let sortieConfirmee = false;

/** `modifie()` : vrai s'il y a un brouillon non enregistré. Une garde dont la page a disparu doit répondre faux (elle est alors retirée). */
export function ajouterGardeSortie(modifie, { message = 'Des changements ne sont pas enregistrés.', enregistrer = null, messageEchec = 'L’enregistrement a échoué : tu restes sur la page.' } = {}) {
  const g = { modifie, message, enregistrer, messageEchec };
  gardes.add(g);
  return () => gardes.delete(g);
}

function gardeActive() {
  return [...gardes].find((g) => g.modifie());
}

if (typeof window !== 'undefined') {
  // Enregistré à l'import du routeur, donc avant les écouteurs de la coque : stopImmediatePropagation empêche le changement de page.
  window.addEventListener('hashchange', async (e) => {
    const nouvelle = location.hash;
    if (sortieConfirmee) { sortieConfirmee = false; derniereAdresse = nouvelle; return; }
    const garde = nouvelle === derniereAdresse ? null : gardeActive();
    if (!garde) { derniereAdresse = nouvelle; return; }
    e.stopImmediatePropagation();
    history.replaceState(null, '', `${location.pathname}${location.search}${derniereAdresse}`);
    const ui = await import('./ui.js');
    // Une garde qui sait enregistrer (`enregistrer()` rend true si c'est fait) propose trois choix : Rester, Quitter, Enregistrer et quitter.
    let quitter;
    if (garde.enregistrer) {
      const choix = await ui.dialogue({
        titre: 'Quitter sans enregistrer ?',
        contenu: ui.h('p', {}, `${garde.message} Si tu quittes sans enregistrer, ils seront perdus.`),
        boutons: [
          { libelle: 'Rester', valeur: 'rester' },
          { libelle: 'Quitter', valeur: 'quitter', style: 'danger' },
          { libelle: 'Enregistrer et quitter', valeur: 'enregistrer', style: 'principal' },
        ],
      });
      quitter = choix === 'quitter' || (choix === 'enregistrer' && await garde.enregistrer());
      if (choix === 'enregistrer' && !quitter) ui.toast(garde.messageEchec, { type: 'erreur', duree: 6000 });
    } else {
      quitter = await ui.confirmer('Quitter sans enregistrer ?', `${garde.message} Si tu quittes, ils seront perdus.`, { libelleOk: 'Quitter sans enregistrer', danger: true });
    }
    if (quitter) {
      sortieConfirmee = true;
      location.hash = nouvelle;
    } else {
      for (const f of abonnesAnnulation) f();
    }
  });
  // Enregistré APRÈS la garde : une navigation annulée par la garde n'arrive pas jusqu'ici. Avant les écouteurs de la coque : routePrecedente() est déjà à jour quand un module est affiché.
  window.addEventListener('hashchange', () => {
    const maintenant = routeCourante();
    if (!remplacement) routeAvant = routeDeSuivi;
    dernierEstUnRemplacement = remplacement;
    remplacement = false;
    routeDeSuivi = maintenant;
  });
  window.addEventListener('beforeunload', (e) => { if (gardeActive()) { e.preventDefault(); e.returnValue = ''; } });
}
