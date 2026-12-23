// Bloc repliable : LE gabarit commun des blocs d'une fiche ou d'un écran (dessins validés par Jérôme le 05/12/2026, « blocs repliables » : diapos 1a, 1b, 2a, 2b, 3). Un seul composant, pour tous les modules :
// aucun mot de métier ici (le titre, le résumé, le ⓘ et le corps viennent de l'écran qui l'utilise).
//  - le titre est cliquable (la flèche ▸ dit « replié », ▾ dit « ouvert ») ; un clic sur la ligne du titre, hors du ⓘ et des liens, fait la même chose ;
//  - replié, le bloc garde sa ligne de titre ET un résumé qui porte le chiffre clé (« À négocier · 3 en cours », « Payé en trop · 240 € ») : rien n'est perdu en repliant ;
//  - une donnée manquante dans le résumé s'écrit « – ⓘ » (`valeurManquante`, le composant commun de la règle du 02/12/2026), la bulle dit pourquoi : la ligne ne disparaît jamais ;
//  - l'appli retient ouvert / fermé PAR TYPE D'ÉCRAN (`ecran`, ex. « fiche-fournisseur ») et par bloc (`cle`), dans la mémoire locale du navigateur : ce qu'on replie sur la fiche d'un fournisseur
//    l'est sur la fiche de tous les fournisseurs, sans toucher aux autres écrans. Sans mémoire locale (navigation privée, accès refusé), le bloc marche et reprend son état de départ.
// Le corps reste dans la page même replié (attribut `hidden`) : une lecture en cours continue, un graphique garde ses données.
import { h, icone } from './ui.js';

export const CLE_MEMOIRE_BLOCS = 'blocs-repliables:v1';
const MARQUES_NE_PAS_BASCULER = 'button, a, summary, details, input, select, textarea, [data-role="info"], [data-role="donnee-manquante"]';
let compteur = 0;

/** Lit la mémoire entière : { [ecran]: { [cle]: true (ouvert) | false (replié) } } ; jamais d'exception. `stockage` : pour les tests (par défaut localStorage). */
export function lireMemoireBlocs(stockage = null) {
  try {
    const s = stockage ?? (typeof localStorage === 'undefined' ? null : localStorage);
    const brut = s?.getItem(CLE_MEMOIRE_BLOCS);
    const v = brut ? JSON.parse(brut) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

/** L'état retenu d'un bloc : true (ouvert), false (replié) ou null (rien de retenu : l'état de départ du bloc s'applique). */
export function etatRetenu(ecran, cle, stockage = null) {
  const e = lireMemoireBlocs(stockage)?.[ecran];
  const v = e && typeof e === 'object' ? e[cle] : undefined;
  return typeof v === 'boolean' ? v : null;
}

/** Retient l'état d'un bloc pour ce type d'écran. Ne lève jamais (mémoire pleine ou refusée : l'état n'est simplement pas retenu). */
export function retenirEtat(ecran, cle, ouvert, stockage = null) {
  try {
    const s = stockage ?? (typeof localStorage === 'undefined' ? null : localStorage);
    if (!s) return false;
    const tout = lireMemoireBlocs(s);
    tout[ecran] = { ...(tout[ecran] && typeof tout[ecran] === 'object' ? tout[ecran] : {}), [cle]: Boolean(ouvert) };
    s.setItem(CLE_MEMOIRE_BLOCS, JSON.stringify(tout));
    return true;
  } catch { return false; }
}

/**
 * Crée un bloc repliable : { element, mettre({ titre, info, resume, corps }), ouvrir({ retenir }), replier({ retenir }), estOuvert() } (`retenir: false` : replié pour cet affichage seulement, la mémoire ne change pas).
 * `ecran` : le type d'écran qui retient l'état ; `cle` : le bloc dans cet écran ; `titre` : son titre ; `ouvertParDefaut` : l'état tant que rien n'est retenu ;
 * `role` : le data-role de la section ; `classe` : classes en plus (le cadre de l'écran) ; `etiquette` : le nom lu à voix haute (par défaut le titre) ; `stockage` : pour les tests.
 * `mettre` redessine sur place les morceaux donnés : `titre` (un titre qui suit un choix fait dans le bloc), `info` (le ⓘ du titre, ou null), `resume` (un nœud ou un texte, ou null), `corps` (un nœud ou une liste de nœuds).
 */
export function creerBlocRepliable({ ecran, cle, titre, ouvertParDefaut = false, role = 'bloc-repliable', classe = '', etiquette = null, stockage = null } = {}) {
  compteur += 1;
  const idCorps = `bloc-repliable-corps-${compteur}`;
  const retenu = etatRetenu(ecran, cle, stockage);
  let ouvert = retenu === null ? Boolean(ouvertParDefaut) : retenu;
  const fleche = h('span', { class: 'bloc-repliable-fleche', 'aria-hidden': 'true' }, icone('chevron-right', { taille: 14 }));
  const texteTitre = h('span', { class: 'bloc-repliable-titre-texte' }, titre);
  const bouton = h('button', { type: 'button', class: 'bloc-repliable-bouton', 'aria-controls': idCorps, 'aria-expanded': 'false', dataset: { action: 'basculer-bloc' } }, fleche, texteTitre);
  const emplacementInfo = h('span', { class: 'bloc-repliable-info', dataset: { role: 'bloc-info' } });
  const emplacementResume = h('span', { class: 'bloc-repliable-resume', dataset: { role: 'bloc-resume' } });
  const entete = h('div', { class: 'bloc-repliable-entete', dataset: { role: 'bloc-entete' } }, h('h3', { class: 'bloc-repliable-titre' }, bouton), emplacementInfo, emplacementResume);
  const zoneCorps = h('div', { class: 'bloc-repliable-corps', id: idCorps, dataset: { role: 'bloc-corps' } });
  const element = h('section', { class: `bloc-repliable ${classe}`.trim(), 'aria-label': etiquette ?? titre, dataset: { role, bloc: cle, ecranBloc: ecran } }, entete, zoneCorps);

  function appliquer() {
    element.dataset.ouvert = ouvert ? '1' : '0';
    bouton.setAttribute('aria-expanded', String(ouvert));
    zoneCorps.hidden = !ouvert;
  }
  function choisir(valeur, { retenir = true } = {}) {
    if (ouvert === valeur) return;
    ouvert = valeur;
    appliquer();
    if (retenir) retenirEtat(ecran, cle, ouvert, stockage);
  }
  const basculer = () => choisir(!ouvert);
  bouton.addEventListener('click', basculer);
  // Un clic sur la ligne du titre (le résumé, l'espace vide) fait la même chose ; le ⓘ, un lien ou un bouton du résumé gardent leur propre geste.
  entete.addEventListener('click', (ev) => {
    if (ev.target.closest(MARQUES_NE_PAS_BASCULER)) return;
    basculer();
  });
  appliquer();

  const poser = (zone, valeur) => {
    if (valeur === undefined) return;
    const liste = (Array.isArray(valeur) ? valeur : [valeur]).filter((x) => x !== null && x !== undefined && x !== false);
    zone.replaceChildren(...liste.map((x) => (typeof x === 'string' ? document.createTextNode(x) : x)));
  };
  /** Redessine sur place ce qui est donné (un morceau absent de l'appel reste tel quel ; `null` vide le morceau). */
  function mettre({ titre: nouveauTitre, info, resume, corps } = {}) {
    if (nouveauTitre !== undefined) { texteTitre.textContent = nouveauTitre; if (etiquette === null) element.setAttribute('aria-label', nouveauTitre); }
    poser(emplacementInfo, info);
    // Le résumé commence par « · » (le séparateur du dessin) ; vide, il n'est pas écrit du tout.
    if (resume !== undefined) {
      const liste = (Array.isArray(resume) ? resume : [resume]).filter((x) => x !== null && x !== undefined && x !== false && x !== '');
      emplacementResume.replaceChildren(...(liste.length ? [h('span', { class: 'bloc-repliable-point', 'aria-hidden': 'true' }, '·'), ' ', ...liste.map((x) => (typeof x === 'string' ? document.createTextNode(x) : x))] : []));
      emplacementResume.hidden = !liste.length;
    }
    poser(zoneCorps, corps);
  }
  emplacementResume.hidden = true;

  return { element, mettre, ouvrir: (options) => choisir(true, options), replier: (options) => choisir(false, options), estOuvert: () => ouvert };
}
