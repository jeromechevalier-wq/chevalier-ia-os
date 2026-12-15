// Recherche globale (H5, décisions de Jérôme du 05/12/2026) : LOGIQUE PURE, sans écran, partagée par la liste déroulante du haut (js/os/shell.js) et la page « Résultats »
// (js/os/recherche-resultats.js). Un module qui cherche répond { groupes: [{ titre, resultats, icone? }], statuts?: [...] } à `api.rechercher(saisie, { tout })`.
//  - Décision 9 : la liste déroulante montre 3 résultats par groupe ; la page Résultats montre tout (`tout: true`).
//  - Décision 14 : un type qui n'a pas pu être cherché est DIT (statut « erreur », avec « Réessayer ») ; un type pas encore branché est dit en gris, avec un ⓘ (statut « indisponible »).
//  - Décision 11 : à gauche de la page, les types avec leur compteur ; les types à 0 passent en bas, grisés.
// Un statut : { cle (un statut de même clé n'est montré qu'une fois), etat: 'erreur' | 'indisponible' | 'attente', texte, info?, types?: [titres de types concernés], reessayer?: bool, relancer?: () => void }.
//  « attente » : la réponse d'une porte du serveur n'est pas encore là ; le module envoie EVENEMENT_RECHERCHE sur `window` quand elle arrive (l'écran relit alors la recherche).

export const EVENEMENT_RECHERCHE = 'recherche:arrivee';
export const texteAucunResultat = (saisie) => `Aucun résultat pour « ${String(saisie ?? '').replace(/\s+/g, ' ').trim()} ».`;
export const etatDuStatut = (s) => (s?.etat === 'erreur' || s?.etat === 'attente' ? s.etat : 'indisponible');
export const MIN_LETTRES_RECHERCHE = 2;
export const LIMITE_PAR_GROUPE = 3;
export const TEXTE_MOINS_DE_2_LETTRES = 'Tape au moins 2 lettres.';

/** Icône de chaque type de résultat (noms de js/os/ui.js) : les mêmes dans la liste déroulante et dans la page Résultats. */
export const ICONES_TYPES = Object.freeze({
  Personnes: 'user', Organisations: 'building-2', Affaires: 'briefcase', Projets: 'folder-kanban', Devis: 'file-text',
  Fournisseurs: 'building-2', Factures: 'file-text', Chantiers: 'folder-kanban', Articles: 'tag', 'Rendez-vous': 'calendar',
});
/** Ordre des types d'Achats quand leur recherche manque (celui du dessin validé). */
const ORDRE_TYPES = ['Fournisseurs', 'Factures', 'Chantiers', 'Articles'];
export const iconeDuType = (titre) => ICONES_TYPES[titre] ?? 'search';

/** Nombre de lettres de la saisie, espaces de côté. */
export const lettres = (saisie) => String(saisie ?? '').replace(/\s+/g, ' ').trim().length;
export const saisieAssezLongue = (saisie) => lettres(saisie) >= MIN_LETTRES_RECHERCHE;

/** Les groupes des Achats dans l'ordre du dessin (Fournisseurs, Factures, Chantiers, Articles), quel que soit l'ordre des modules ; les autres groupes ne bougent pas. */
export function ordonnerGroupes(groupes) {
  const achats = (groupes || []).filter((g) => ORDRE_TYPES.includes(g?.titre)).sort((a, b) => ORDRE_TYPES.indexOf(a.titre) - ORDRE_TYPES.indexOf(b.titre));
  let i = 0;
  return (groupes || []).map((g) => (ORDRE_TYPES.includes(g?.titre) ? achats[i++] : g));
}

/** Les `n` premiers résultats de chaque groupe (la liste déroulante). Un groupe vide n'est pas rendu. Les groupes ne sont jamais modifiés. */
export function limiterGroupes(groupes, n = LIMITE_PAR_GROUPE) {
  return (groupes || []).filter((g) => g?.resultats?.length).map((g) => ({ ...g, resultats: g.resultats.slice(0, n), total: g.resultats.length }));
}

/** Les statuts sans doublon (même clé = une seule ligne ; les `types` des doublons s'additionnent), dans l'ordre d'arrivée. */
export function fusionnerStatuts(statuts) {
  const parCle = new Map();
  for (const s of statuts || []) {
    if (!s || !s.texte) continue;
    const cle = s.cle ?? s.texte;
    const deja = parCle.get(cle);
    if (!deja) { parCle.set(cle, { ...s, types: [...(s.types || [])] }); continue; }
    for (const t of s.types || []) if (!deja.types.includes(t)) deja.types.push(t);
  }
  return [...parCle.values()];
}

const TYPES_FEMININS = new Set(['personnes', 'organisations', 'affaires', 'factures']);
/** Texte du statut d'un module qui a planté (décision 14). `types` : les types qu'il cherche (« Chantiers »…) ; sans eux, le nom du module. */
export function texteErreurModule(types, nomModule) {
  const t = (types || []).filter(Boolean);
  if (!t.length) return `La recherche dans « ${nomModule} » n'a pas pu aboutir.`;
  const noms = t.map((x) => String(x).toLowerCase());
  const liste = noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}` : noms[0];
  // Accord : « cherchées » seulement si tous les types sont féminins (personnes, organisations, affaires, factures) ; un mélange reste au masculin.
  const toutFeminin = t.every((x) => TYPES_FEMININS.has(String(x).toLowerCase()));
  return `Les ${liste} n'ont pas pu être cherché${toutFeminin ? 'es' : 's'}.`;
}

/** Route de la page Résultats pour une saisie (une adresse = un onglet de travail). */
export const routeResultats = (saisie) => `recherche/resultats/${encodeURIComponent(String(saisie ?? '').replace(/\s+/g, ' ').trim())}`;
/** La saisie d'une route de la page Résultats, ou null si ce n'est pas elle. Le routeur a déjà décodé la route : on ne décode pas une seconde fois. */
export function saisieDeRoute(route) {
  const m = /^recherche\/resultats\/(.+)$/.exec(String(route ?? ''));
  return m ? m[1] : null;
}
/** Titre de l'onglet : « Résultats : point q » (une saisie longue est coupée). */
export function titreOnglet(saisie, max = 24) {
  const s = String(saisie ?? '').replace(/\s+/g, ' ').trim();
  return `Résultats : ${s.length > max ? `${s.slice(0, max - 1)}…` : s}`;
}

/**
 * Les types de la colonne de gauche de la page Résultats : [{ titre, nombre, manque }]. D'abord les types qui ont des résultats (ordre d'arrivée), puis ceux à 0 (grisés), puis
 * ceux dont la recherche n'est pas disponible (`manque: true`, « – ⓘ »). Un type qui revient dans deux groupes est compté une fois (leurs résultats s'additionnent).
 */
export function typesDeResultats(groupes, statuts = []) {
  const nombres = new Map();
  for (const g of groupes || []) if (g?.titre) nombres.set(g.titre, (nombres.get(g.titre) ?? 0) + (g.resultats?.length ?? 0));
  const manquants = new Set((statuts || []).filter((s) => s?.etat === 'indisponible' || s?.etat === 'erreur').flatMap((s) => s.types || []));
  const liste = [...nombres].filter(([t]) => !manquants.has(t)).map(([titre, nombre]) => ({ titre, nombre, manque: false }));
  const avec = liste.filter((t) => t.nombre > 0);
  const zero = liste.filter((t) => t.nombre === 0);
  const rang = (t) => { const i = ORDRE_TYPES.indexOf(t); return i < 0 ? ORDRE_TYPES.length : i; }; // ordre du dessin : Fournisseurs, Factures, Chantiers, Articles
  const sans = [...manquants].sort((a, b) => rang(a) - rang(b)).map((titre) => ({ titre, nombre: null, manque: true }));
  return [...avec, ...zero, ...sans];
}

/** Total affiché dans le titre : la somme des résultats (4 = 1 + 3 + 0 + 0 dans le dessin validé). */
export const totalResultats = (groupes) => (groupes || []).reduce((n, g) => n + (g?.resultats?.length ?? 0), 0);

/** « Chantiers et Articles : 0 résultat, en bas de la liste de gauche. » : null s'il n'y a aucun type à 0. */
export function phraseTypesVides(types) {
  const zero = (types || []).filter((t) => !t.manque && t.nombre === 0).map((t) => t.titre);
  if (!zero.length) return null;
  const liste = zero.length > 1 ? `${zero.slice(0, -1).join(', ')} et ${zero[zero.length - 1]}` : zero[0];
  return `${liste} : 0 résultat, en bas de la liste de gauche.`;
}
