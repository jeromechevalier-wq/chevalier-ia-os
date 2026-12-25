// Préférences d'une personne pour une liste à vues (spec vues, listes et onglets, PR P8 ; décision D14) : les colonnes choisies pour CHAQUE vue fournie et les vues enregistrées (« Mes vues »).
// Logique PURE : aucun import, aucun réseau, aucun écran (testée par node, tests/preferences-listes.test.js). Les lignes viennent de la table des préférences par personne (migration 059),
// lues et écrites par la porte (preferences-listes-ecran.js). Une préférence qui cite une colonne ou un critère disparu est ignorée ou grisée, jamais une erreur (spec 7.1).

export const GENRE_COLONNES = 'colonnes';
export const GENRE_VUE = 'vue';
/** La clé de la seule préférence de colonnes d'une liste (contrainte de la table). */
export const CLE_COLONNES = 'defaut';
/** Dans le bouton « Vue ▾ », l'identifiant d'une vue enregistrée : ce préfixe suivi de son nom (une vue fournie n'a jamais de « : » dans son identifiant). */
export const PREFIXE_VUE_PERSO = 'perso:';
export const TITRE_MES_VUES = 'Mes vues';
/** Taille du contenu au plus, comptée comme la base l'écrit (`tailleEnBase`) : elle refuse au-delà de 4 000 caractères ; une petite marge est gardée. */
export const TAILLE_MAX_CONTENU = 3950;
/** Le « details » du refus de la base quand le contenu est trop gros (migration 059). */
export const DETAIL_CONTENU_TROP_GROS = 'preference_contenu_trop_gros';
export const LONGUEUR_MAX_NOM = 64;

/** M8 : bulle du ⓘ à côté du bouton « Colonnes » quand les préférences n'ont pas pu être lues. */
export const BULLE_COLONNES_ILLISIBLES = 'Tes colonnes n’ont pas pu être lues : voici les colonnes par défaut.';
export const TEXTES_PREFERENCES = Object.freeze({
  colonnesNonEnregistrees: 'Tes colonnes n’ont pas pu être enregistrées : elles restent ainsi sur cet écran, mais ne seront pas gardées. Réessaie plus tard.',
  vueNonEnregistree: 'La vue n’a pas pu être enregistrée. Vérifie ta connexion, puis réessaie.',
  vuesNonLues: 'Tes vues n’ont pas pu être lues : la vue n’est pas enregistrée, pour ne pas en remplacer une autre. Vérifie ta connexion, puis réessaie.',
  vueTropGrosse: 'Cette vue a trop de filtres pour être enregistrée : retire des filtres, puis réessaie.',
  vueEnregistree: 'Vue enregistrée : elle est dans « Mes vues ».',
  vueNonRetiree: 'La vue n’a pas pu être retirée. Vérifie ta connexion, puis réessaie.',
  vueRetiree: 'Vue retirée.',
  nomVide: 'Donne un nom à la vue.',
  nomTropLong: `Le nom fait ${LONGUEUR_MAX_NOM} caractères au plus.`,
  nomInterdit: 'Ce nom contient un caractère qui ne peut pas être enregistré.',
  nomFourni: 'Une vue fournie porte déjà ce nom : choisis un autre nom.',
  nomDejaPris: 'Tu as déjà une vue à ce nom : choisis un autre nom, ou retire d’abord l’ancienne.',
});

const estTexte = (v) => typeof v === 'string';
const estObjet = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const sansCasse = (t) => String(t ?? '').trim().toLocaleLowerCase('fr');

/** Les identifiants de toutes les colonnes d'une liste, dans l'ordre de départ. `colonnes` : [{ id, libelle }] ; la PREMIÈRE est le nom de la chose (elle ne se décoche pas et reste en tête). */
export const idsParDefaut = (colonnes) => colonnes.map((c) => c.id);

/**
 * Les colonnes à afficher, dans l'ordre (nouvelle liste d'identifiants). `choix` : { colonnes: [ids visibles, dans l'ordre], connues: [ids connus au moment du choix] } ou null.
 * Règles : sans choix lisible, toutes les colonnes ; un identifiant disparu est ignoré ; la première colonne est toujours là, en tête ; une colonne ajoutée à la liste APRÈS le choix
 * (absente de `connues`) est montrée à sa place de départ ; jamais une liste vide. Ne lève jamais.
 * Colonne `remplace` (identifiant d'une ancienne colonne) : un choix enregistré qui cite l'ancienne montre la nouvelle à la même place (ou la garde cachée).
 * Colonne `surDemande` : elle n'apparaît d'elle-même que dans la vue fournie qui la déclare (`vue.colonnes`), jamais ailleurs.
 */
export function colonnesVisibles(colonnes, choix, vue = null) {
  const toutes = idsParDefaut(colonnes);
  if (toutes.length === 0) return [];
  const nouvelle = new Map(colonnes.filter((c) => c.remplace).map((c) => [c.remplace, c.id]));
  const suivre = (ids) => ids.map((id) => nouvelle.get(id) ?? id);
  const voulues = estObjet(choix) && Array.isArray(choix.colonnes) ? suivre(choix.colonnes.filter(estTexte)) : null;
  if (!voulues) return [...toutes];
  const premiere = toutes[0];
  const ordre = [premiere];
  for (const id of voulues) if (toutes.includes(id) && !ordre.includes(id)) ordre.push(id);
  if (Array.isArray(choix.connues)) {
    const connues = suivre(choix.connues);
    for (const id of toutes) {
      if (ordre.includes(id) || connues.includes(id)) continue;
      if (colonnes[toutes.indexOf(id)].surDemande && !vue?.colonnes?.includes(id)) continue;
      // colonne nouvelle : juste après la colonne affichée qui la précède dans l'ordre de départ
      const avant = toutes.slice(0, toutes.indexOf(id)).reverse().find((x) => ordre.includes(x));
      ordre.splice(ordre.indexOf(avant) + 1, 0, id);
    }
  }
  return ordre;
}

/** Les colonnes par défaut d'une vue fournie : celles qu'elle déclare (`vue.colonnes`), sinon toutes celles qui ne sont pas « sur demande ». */
export const defautDeLaVue = (colonnes, vue) => (Array.isArray(vue?.colonnes) ? colonnesVisibles(colonnes, { colonnes: vue.colonnes }) : colonnes.filter((c) => !c.surDemande).map((c) => c.id));

const choixPropre = (parVue, vue) => (estObjet(parVue) && estTexte(vue?.id) && Object.hasOwn(parVue, vue.id) ? parVue[vue.id] : null);

/**
 * Les colonnes d'une vue FOURNIE : son propre choix (`parVue`). Sinon, s'il y a un choix commun enregistré avant les colonnes par vue (`choixListe`), on ne perd rien : ce choix,
 * complété en dernier des colonnes dont la vue a besoin et qui lui manquent (`vue.colonnesAjoutees`, ou à défaut `vue.colonnes`). Sinon les colonnes par défaut de la vue.
 */
export function colonnesDeVueFournie(colonnes, { choixListe = null, parVue = null } = {}, vue = null) {
  const propre = choixPropre(parVue, vue);
  if (propre) return colonnesVisibles(colonnes, propre, vue);
  if (!choixListe) return defautDeLaVue(colonnes, vue);
  const ids = colonnesVisibles(colonnes, choixListe, vue);
  const toutes = idsParDefaut(colonnes);
  for (const id of vue?.colonnesAjoutees ?? vue?.colonnes ?? []) if (toutes.includes(id) && !ids.includes(id)) ids.push(id);
  return ids;
}

/**
 * Ce qu'il faut garder après « Colonnes » dans une vue fournie : { parVue (nouvel objet), contenu } ; `contenu` : le contenu de la clé « defaut », ou null = la ligne se retire.
 * `brut` : le contenu tel qu'il a été lu : il est recopié, aucun champ inconnu n'est perdu. L'ancien choix commun et les choix des autres vues sont conservés.
 * Un retour aux colonnes par défaut retire l'entrée de la vue, sauf quand l'ancien choix commun reprendrait alors la main : l'entrée est gardée.
 */
export function apresChoixDeVue(colonnes, { choixListe = null, parVue = null, brut = null } = {}, vue, ids) {
  const lu = estObjet(brut) ? brut : {};
  const suite = { ...(estObjet(parVue) ? parVue : {}), ...(estObjet(lu.parVue) ? lu.parVue : {}) };
  const voulues = colonnesVisibles(colonnes, { colonnes: ids });
  const estDefaut = JSON.stringify(voulues) === JSON.stringify(defautDeLaVue(colonnes, vue));
  if (estDefaut && !choixListe) delete suite[vue.id];
  else suite[vue.id] = { ...(estObjet(suite[vue.id]) ? suite[vue.id] : {}), ...contenuColonnes(colonnes, voulues) };
  const commun = choixListe ? { colonnes: choixListe.colonnes, ...(choixListe.connues ? { connues: choixListe.connues } : {}) } : null;
  const contenu = { ...lu, ...commun };
  if (Object.keys(suite).length > 0) contenu.parVue = suite; else delete contenu.parVue;
  return { parVue: suite, contenu: Object.keys(contenu).length > 0 ? contenu : null };
}

/** Un choix de colonnes lu dans la base, ou null s'il n'en est pas un. */
const choixLu = (c) => (estObjet(c) && Array.isArray(c.colonnes) ? { colonnes: c.colonnes.filter(estTexte), connues: Array.isArray(c.connues) ? c.connues.filter(estTexte) : null } : null);

/** Le contenu rangé pour un choix de colonnes : les colonnes visibles (dans l'ordre) et toutes celles connues ce jour-là. */
export const contenuColonnes = (colonnes, ids) => ({ colonnes: colonnesVisibles(colonnes, { colonnes: ids }), connues: idsParDefaut(colonnes) });

/**
 * L'ordre montré dans la fenêtre « Colonnes » : les colonnes affichées (dans leur ordre), puis les cachées (dans l'ordre de départ). [{ id, libelle, visible, fixe }] ; `fixe` : la première.
 */
export function lignesFenetreColonnes(colonnes, ids) {
  const visibles = colonnesVisibles(colonnes, { colonnes: ids });
  const parId = new Map(colonnes.map((c) => [c.id, c]));
  const cachees = idsParDefaut(colonnes).filter((id) => !visibles.includes(id));
  return [...visibles.map((id) => ({ id, visible: true })), ...cachees.map((id) => ({ id, visible: false }))]
    .map((l, i) => ({ ...l, libelle: parId.get(l.id).libelleListe ?? parId.get(l.id).libelle, fixe: i === 0 }));
}

/** Déplace la ligne `id` d'un cran (`sens` : -1 monte, +1 descend) sans jamais passer au-dessus de la première (fixe). Nouvelle liste ; la liste reçue n'est pas modifiée. */
export function deplacerLigne(lignes, id, sens) {
  const i = lignes.findIndex((l) => l.id === id);
  const j = i + (sens < 0 ? -1 : 1);
  if (i <= 0 || j <= 0 || j >= lignes.length) return lignes.map((l) => ({ ...l }));
  const copie = lignes.map((l) => ({ ...l }));
  [copie[i], copie[j]] = [copie[j], copie[i]];
  return copie;
}

/**
 * L'état rangé dans une vue enregistrée : l'état de la liste SANS la recherche (couche temporaire, spec 5.4), sans page ni ligne ouverte ni courbes masquées. Copie ; l'état reçu n'est pas modifié.
 * `pageDeDepart` : la page d'une liste qui s'ouvre (null pour Factures et Négociations, dont une page numérique vaut au moins 1 ; 0 pour Prix et hausses, dont les pages se comptent à partir de 0) :
 * jamais un 0 dans un état qui ne l'accepte pas.
 */
export function etatDeVue(etat, { pageDeDepart = null } = {}) {
  const e = JSON.parse(JSON.stringify(etat));
  e.recherche = '';
  if ('page' in e) e.page = pageDeDepart;
  if ('ligneOuverte' in e) e.ligneOuverte = null;
  if ('masques' in e) e.masques = {};
  return e;
}

/** Le contenu rangé pour une vue enregistrée. */
export const contenuVue = ({ etat, colonnes, ids, pageDeDepart = null }) => ({ etat: etatDeVue(etat, { pageDeDepart }), ...contenuColonnes(colonnes, ids) });

/**
 * Le nombre de caractères du contenu tel que la base le compte (`char_length(contenu::text)`) : l'écriture JSON, plus UNE espace après chaque « : » et chaque « , » de structure
 * (la base écrit `{"a": 1, "b": [1, 2]}`). Les « : » et « , » qui sont DANS un texte ne comptent pas en plus.
 */
export function tailleEnBase(contenu) {
  const espaces = (v) => {
    if (Array.isArray(v)) return Math.max(0, v.length - 1) + v.reduce((t, x) => t + espaces(x), 0);
    if (v && typeof v === 'object') { const cles = Object.keys(v).filter((k) => v[k] !== undefined); return cles.length + Math.max(0, cles.length - 1) + cles.reduce((t, k) => t + espaces(v[k]), 0); }
    return 0;
  };
  return JSON.stringify(contenu).length + espaces(contenu);
}

/** Vrai quand le contenu dépasse ce que la base accepte. */
export const contenuTropGros = (contenu) => tailleEnBase(contenu) > TAILLE_MAX_CONTENU;

/** L'avertissement de la fenêtre « Colonnes » quand la colonne du tri en cours est cachée (mêmes mots sur toutes les listes). */
export const texteTriCache = (libelle) => `Le tri porte sur une colonne cachée (« ${libelle} ») : il continue de s’appliquer.`;
/** PR Trésorerie D2 : un filtre posé sur une colonne qu'on cache reste actif (sa pastille reste) : la fenêtre « Colonnes » le dit, comme pour le tri. */
export const texteFiltreCache = (libelles) => (libelles.length > 1
  ? `Des filtres portent sur des colonnes cachées (${libelles.map((l) => `« ${l} »`).join(', ')}) : ils continuent de s’appliquer.`
  : `Un filtre porte sur une colonne cachée (« ${libelles[0]} ») : il continue de s’appliquer.`);

/** Le nom d'une vue tel qu'il sera rangé (sans espace au début ni à la fin, espaces en double réduits). */
export const nomPropre = (nom) => String(nom ?? '').replace(/\s+/g, ' ').trim();

/** Le message qui refuse un nom de vue, ou null s'il convient. `nomsFournis` : noms des vues fournies ; `nomsPerso` : noms des vues déjà enregistrées par la personne. */
export function verifierNomVue(nom, { nomsFournis = [], nomsPerso = [] } = {}) {
  const n = nomPropre(nom);
  if (n === '') return TEXTES_PREFERENCES.nomVide;
  if (n.length > LONGUEUR_MAX_NOM) return TEXTES_PREFERENCES.nomTropLong;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(n)) return TEXTES_PREFERENCES.nomInterdit;
  if (nomsFournis.some((x) => sansCasse(x) === sansCasse(n))) return TEXTES_PREFERENCES.nomFourni;
  if (nomsPerso.some((x) => sansCasse(x) === sansCasse(n))) return TEXTES_PREFERENCES.nomDejaPris;
  return null;
}

export const idDeVuePerso = (nom) => `${PREFIXE_VUE_PERSO}${nom}`;
export const estIdDeVuePerso = (id) => estTexte(id) && id.startsWith(PREFIXE_VUE_PERSO);

/**
 * Les préférences lues dans la réponse de la base ([{ genre, type_liste, cle, contenu }]) pour UN type de liste : { colonnes: choix commun | null, parVue: { idVue: choix } (absent s'il est vide), brut: le contenu de la ligne des colonnes tel que lu (absent sans ligne), vues: [{ id, nom, etat, choix, lisible }] }.
 * Une ligne d'un autre type de liste, d'un genre inconnu ou mal formée est ignorée. Une vue dont l'état n'est plus valable (`etatValide` de la liste dit faux : critère ou vue disparus)
 * reste dans la liste, `lisible: false` (elle sera grisée avec son ⓘ, M9). Une réponse qui n'est pas une liste rend des préférences vides. Ne lève jamais.
 */
export function preferencesDeReponse(reponse, { typeListe, etatValide = () => true } = {}) {
  const vide = { colonnes: null, vues: [] };
  if (!Array.isArray(reponse)) return vide;
  const resultat = { colonnes: null, vues: [] };
  for (const l of reponse) {
    try {
      if (!estObjet(l) || l.type_liste !== typeListe || !estTexte(l.cle) || !estObjet(l.contenu)) continue;
      if (l.genre === GENRE_COLONNES && l.cle === CLE_COLONNES) {
        resultat.colonnes = choixLu(l.contenu);
        resultat.brut = JSON.parse(JSON.stringify(l.contenu));
        const parVue = Object.entries(estObjet(l.contenu.parVue) ? l.contenu.parVue : {}).map(([id, c]) => [id, choixLu(c)]).filter(([, c]) => c);
        if (parVue.length) resultat.parVue = Object.fromEntries(parVue); else delete resultat.parVue;
      } else if (l.genre === GENRE_VUE && nomPropre(l.cle) !== '') {
        let lisible = false;
        try { lisible = estObjet(l.contenu.etat) && etatValide(l.contenu.etat) === true; } catch { lisible = false; }
        const choix = choixLu(l.contenu);
        resultat.vues = [...resultat.vues.filter((v) => v.nom !== l.cle), { id: idDeVuePerso(l.cle), nom: l.cle, etat: lisible ? JSON.parse(JSON.stringify(l.contenu.etat)) : null, choix, lisible }];
      }
    } catch { /* ligne ignorée */ }
  }
  return resultat;
}
