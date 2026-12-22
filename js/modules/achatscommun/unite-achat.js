// Code partagé des Achats (décision de Jérôme du 07/12/2026) : un prix d'article dit toujours son unité, écrit pareil partout :
// « 10,00 € / unité », « 1,18 € / kg ». UNE seule fonction (`prixParUnite` pour un texte, `prixAvecUnite` pour un écran), pas de variante par écran.
// Les unités lues sur les factures sont abrégées de façons diverses (Uni, Kil, ML, U, M2…) : la table du socle les traduit ; une unité que la table ne connaît
// pas reste TELLE QUELLE (jamais devinée). La table est plus bas (C2). Unité absente : le prix est écrit seul, suivi d'un ⓘ « Unité non lue sur la facture. ».
// Ce fichier est PUR (aucun navigateur) ; la version « écran » (avec le ⓘ) est dans prix-unite.js. Les exports (CSV, fichiers) gardent l'unité brute et ne changent pas.
import { formater } from './formats-prix.js';

// ------------------------------------------------------------------ C2 (15/12/2026) : la table UNIQUE des mots des unités, et les règles pures du menu « Unité »
// Rangées dans CE fichier, déjà chargé au démarrage, pour que le nombre de fichiers du démarrage ne grandisse pas (tests chargement-ecrans et chargement-accueil).
// Devis 0.2 la lit par le socle (js/os/unites-libelles.js, qui la réexporte) : aucun module n'importe un autre module.
/** Clé de recherche d'une unité : sans casse, sans accent, sans point ni espace, ² et ³ en 2 et 3, sans « par » devant. */
const cleUnite = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.]/g, '').replace(/^par/, '');

/**
 * Abréviations (clés déjà passées par `cleUnite`) → mot affiché. Les unités lues sur les factures sont abrégées de façons diverses (Uni, Kil, ML, U, M2…) ;
 * seules celles-ci sont traduites : un mot écrit en entier (« tonne », « palette ») reste tel quel. C2 : « boite » → « boîte ».
 */
const TABLE = Object.freeze({
  u: 'unité', un: 'unité', uni: 'unité', unit: 'unité', unite: 'unité', unites: 'unité', pce: 'unité', pces: 'unité', pc: 'unité', pcs: 'unité', ea: 'unité',
  // 147 (22/12/2026) : « Piè » (pièce) imprimé par un fournisseur lu par le code, comme « pce ».
  pie: 'unité', piece: 'unité', pieces: 'unité',
  kg: 'kg', kil: 'kg', kilo: 'kg', kilos: 'kg',
  m: 'm', ml: 'm',
  m2: 'm²', m3: 'm³',
  l: 'L', lit: 'L',
  t: 't',
  boite: 'boîte',
  // NG2 (17/12/2026) : les codes d'unité NORMALISÉS (UN/ECE) que portent certaines factures électroniques ; C62 et H87 = « pièce » = unité. Sans effet sur le menu des unités (il garde le libellé brut d'une unité hors liste).
  c62: 'unité', h87: 'unité', kgm: 'kg', mtr: 'm', mtk: 'm²', mtq: 'm³', ltr: 'L', tne: 't',
  // 22/12/2026 : les abréviations imprimées par un fournisseur de factures électroniques. Les autres (PN, BT, LO...) restent telles quelles : leur sens n'est pas prouvé.
  ct: 'cent', sa: 'sac', pi: 'unité', pq: 'paquet', rl: 'rouleau',
});

/** L'unité écrite pour l'écran des Achats : traduite si la table la connaît, sinon telle quelle (nettoyée des espaces) ; `''` si elle est absente. */
export function libelleUniteAchat(unite) {
  const brut = String(unite ?? '').trim();
  if (brut === '') return '';
  return TABLE[cleUnite(brut)] ?? brut;
}

/**
 * Le mot d'un CODE de la liste de la base dans le MENU des unités des Achats : la table ci-dessus, avec UNE exception, `ml` → « ml » (sinon deux « m » dans le menu).
 * La valeur envoyée reste toujours le code (« u », « m2 ») : ce mot ne sert qu'à l'affichage.
 */
export const libelleUniteMenu = (code) => (code === 'ml' ? 'ml' : libelleUniteAchat(code));


// C3-2b (15/12/2026) : l'en-tête du prix RAMENÉ (fiche d'un article interne, fenêtre « Groupe », Prix et hausses). Les unités de la base (002, C2) dont le mot est féminin, et les trois cas à part (u, t, h). Une unité hors de la liste : « Prix par <mot> » (jamais un genre deviné).
const FEMININS = new Set(['palette', 'boite', 'plaque', 'planche', 'barre', 'botte', 'cartouche', 'paire']);
const MASCULINS = new Set(['m', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 'l', 'cl', 'sac', 'rouleau', 'lot', 'forfait', 'jour', 'paquet', 'carton', 'seau', 'bidon', 'pot', 'tube', 'kit']);
/** Les codes abrégés du menu qui ne se lisent pas dans une phrase : « ens » → « Prix par ensemble » (relecture Fable de C3-2b). */
const MOTS_LISIBLES = Object.freeze({ ens: 'ensemble' });
/** L'en-tête de la colonne du prix ramené : « Prix au m² », « Prix à l’unité », « Prix à la tonne », « Prix à la palette », « Prix par <mot> ». */
export function libellePrixAu(unite) {
  const code = String(unite ?? '').trim();
  const cle = code.toLowerCase();
  if (cle === 'u') return 'Prix à l’unité';
  if (cle === 't') return 'Prix à la tonne';
  if (cle === 'h') return 'Prix à l’heure';
  const mot = MOTS_LISIBLES[cle] ?? libelleUniteMenu(code);
  if (!mot) return 'Prix ramené';
  if (MOTS_LISIBLES[cle]) return `Prix par ${mot}`;
  if (FEMININS.has(cle)) return `Prix à la ${mot}`;
  if (MASCULINS.has(cle)) return `Prix au ${mot}`;
  return `Prix par ${mot}`;
}


// ------------------------------------------------------------------ Le menu « Unité » (C2)
// Rangées ici et non dans un fichier de plus : le nombre de fichiers chargés au démarrage ne doit pas grandir (tests chargement-ecrans et chargement-accueil).
// L'unité d'un article interne se CHOISIT dans une liste (chantier C2, 15/12/2026, consigne de Jérôme : « l'unité se choisit dans une liste déroulante partout où on la saisit »).
// Règles PURES (aucun navigateur, aucun réseau), partagées par les deux écrans qui saisissent une unité de référence : la fenêtre d'un groupe (Articles) et la fenêtre
// « + Article » d'une facture ; plus tard, le crayon « Unité de référence » (C3). La LISTE vient toujours de la base (liste_unites) : aucune unité n'est écrite ici.
// La valeur envoyée est toujours le CODE de la base (« u », « m2 »), jamais le mot affiché ni le mot lu sur la facture.

export const TEXTE_CHOISIS_UNE_UNITE = 'Choisis une unité';
/** Rien de choisi (ou une valeur hors liste) au moment d'enregistrer. */
export const MESSAGE_CHOISIS_UNITE = 'Choisis l’unité dans la liste.';
/** La base a refusé l'unité (code `unite_inconnue` de la porte) : la même phrase que le serveur (functions/src/base/porte-requetes.js ; un test vérifie l'égalité). */
export const MESSAGE_UNITE_INCONNUE = 'Unité inconnue : choisis-la dans la liste.';
/** Repli (la liste n'a pas pu être lue) : ligne d'info sous le champ texte d'avant. */
export const MESSAGE_LISTE_UNITES_ILLISIBLE = 'La liste des unités n’a pas pu être lue : écris l’unité (par exemple sac, kg, m2 ou u).';
/** Repli : champ vide au moment d'enregistrer (texte d'avant C2). */
export const MESSAGE_UNITE_A_ECRIRE = 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).';
export const LONGUEUR_MAX_UNITE = 30;

/** Même normalisation que normaliser_unite de la base (002) : « Sacs » = « sac », « m² » = « m2 », « PCE » = « u »… (une seule copie dans le code de l'écran). */
export function normaliserUnite(t) {
  const x = String(t ?? '').replace(/²/g, '2').replace(/³/g, '3').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim().replace(/ /g, '');
  // 147 (22/12/2026) : « pie » (Piè imprimé) et « uni » = u, « kil » = kg, comme normaliser_unite de la base depuis 147.
  if (['u', 'un', 'unite', 'unites', 'pce', 'pces', 'piece', 'pieces', 'pc', 'pcs', 'ea', 'pie', 'uni'].includes(x)) return 'u';
  if (['m', 'metre', 'metres'].includes(x)) return 'm';
  if (['ml', 'metrelineaire', 'metreslineaires'].includes(x)) return 'ml';
  if (['m2', 'metrecarre', 'metrescarres'].includes(x)) return 'm2';
  if (['m3', 'metrecube', 'metrescubes'].includes(x)) return 'm3';
  if (['kg', 'kilo', 'kilos', 'kilogramme', 'kilogrammes', 'kil'].includes(x)) return 'kg';
  if (['t', 'tonne', 'tonnes'].includes(x)) return 't';
  if (['l', 'litre', 'litres'].includes(x)) return 'l';
  if (['sac', 'sacs'].includes(x)) return 'sac';
  return x;
}

/** La liste rendue par la base : seulement des textes non vides, sans doublon, dans l'ordre reçu. Rien d'utilisable : `null` (le repli prend le relais). */
export function unitesLues(liste) {
  const u = [...new Set((Array.isArray(liste) ? liste : []).filter((x) => typeof x === 'string' && x.trim()))];
  return u.length ? u : null;
}

/** Le code de la liste qui correspond à une unité (lue ou enregistrée), après normalisation ; `''` si elle n'y est pas. */
export function codeDansListe(unite, unites) {
  if (!Array.isArray(unites) || String(unite ?? '').trim() === '') return '';
  const n = normaliserUnite(unite);
  return unites.includes(n) ? n : '';
}

/**
 * Les options du menu et le choix de départ.
 *   `valeur` : l'unité DÉJÀ ENREGISTRÉE (C3, crayon) : choisie si elle tombe dans la liste après normalisation ; sinon ajoutée en option finale et choisie (jamais perdue).
 *   `depart` : l'unité LUE proposée à la création (premier article) : choisie seulement si elle tombe dans la liste ; sinon aucun choix.
 * Rien de choisi : une première option grisée « Choisis une unité » (valeur vide).
 * Exemples : depart « PCE » → u ; « Sacs » → sac ; « MTR » → rien ; valeur « MTR » → option « MTR » ajoutée et choisie.
 * @returns {{ options: { valeur: string, libelle: string, grisee?: boolean }[], choisie: string }}
 */
export function optionsMenuUnite({ valeur = '', depart = '', unites = [] } = {}) {
  const liste = Array.isArray(unites) ? unites : [];
  const options = liste.map((u) => ({ valeur: u, libelle: libelleUniteMenu(u) }));
  const brute = String(valeur ?? '').trim();
  let choisie = '';
  if (brute) {
    choisie = codeDansListe(brute, liste);
    if (!choisie) { options.push({ valeur: brute, libelle: brute }); choisie = brute; }
  } else {
    choisie = codeDansListe(depart, liste);
  }
  if (!choisie) options.unshift({ valeur: '', libelle: TEXTE_CHOISIS_UNE_UNITE, grisee: true });
  return { options, choisie };
}

// UNITES (19/12/2026, proposition B de Jérôme) : le menu range les unités par FAMILLES et écrit chaque unité avec son nom complet (« tonne (t) »). Cette table ne fait que
// RANGER et NOMMER : la liste vient toujours de la base (liste_unites) ; un code que la table ne connaît pas va dans « Divers » (jamais ignoré), avec son mot court.
export const TITRE_VALEUR_ACTUELLE = 'Valeur actuelle';
export const TITRE_DIVERS = 'Divers';
/** Les familles, dans l'ordre d'affichage ; l'ordre des codes de chaque famille est celui du menu. */
export const FAMILLES_UNITES = Object.freeze([
  { titre: 'Poids', codes: ['g', 'kg', 't'] },
  { titre: 'Longueur', codes: ['mm', 'cm', 'm', 'ml', 'km'] },
  { titre: 'Surface', codes: ['m2'] },
  { titre: 'Volume', codes: ['m3', 'l', 'cl'] },
  { titre: 'Emballages et comptage', codes: ['u', 'lot', 'kit', 'ens', 'paire', 'sac', 'paquet', 'carton', 'boite', 'palette', 'rouleau', 'seau', 'bidon', 'pot', 'tube', 'cartouche', 'plaque', 'planche', 'barre', 'botte', 'forfait'] },
  { titre: 'Temps', codes: ['h', 'jour'] },
]);
/** Code → nom complet et abréviation, tel qu'on le lit dans la liste ouverte. */
export const LIBELLES_COMPLETS_UNITES = Object.freeze({
  g: 'gramme (g)', kg: 'kilogramme (kg)', t: 'tonne (t)',
  mm: 'millimètre (mm)', cm: 'centimètre (cm)', m: 'mètre (m)', ml: 'mètre linéaire (ml)', km: 'kilomètre (km)',
  m2: 'mètre carré (m²)', m3: 'mètre cube (m³)', l: 'litre (L)', cl: 'centilitre (cl)',
  u: 'unité', lot: 'lot', kit: 'kit', ens: 'ensemble (ens)', paire: 'paire', sac: 'sac', paquet: 'paquet', carton: 'carton', boite: 'boîte', palette: 'palette', rouleau: 'rouleau',
  seau: 'seau', bidon: 'bidon', pot: 'pot', tube: 'tube', cartouche: 'cartouche', plaque: 'plaque', planche: 'planche', barre: 'barre', botte: 'botte', forfait: 'forfait',
  h: 'heure (h)', jour: 'jour',
});

/**
 * Le menu rangé par familles. Mêmes règles de choix que `optionsMenuUnite` (valeur enregistrée, unité lue, jamais perdue), mais :
 *   - la première option grisée « Choisis une unité » est à part (`placeholder`), hors de tout groupe ;
 *   - une valeur enregistrée hors liste est dans un groupe « Valeur actuelle » en tête, choisie, avec son texte tel quel ;
 *   - un code de la liste inconnu de la table va dans « Divers » en fin de liste, avec son mot court ; une famille sans code n'est pas rendue.
 * Pour une « unité conseillée » (C), il suffira d'ajouter un groupe en tête de `groupes`.
 * @returns {{ groupes: { titre: string, options: { valeur: string, libelle: string }[] }[], placeholder: { valeur: string, libelle: string, grisee: true }|null, choisie: string }}
 */
export function groupesMenuUnite({ valeur = '', depart = '', unites = [] } = {}) {
  const liste = Array.isArray(unites) ? unites : [];
  const dispo = new Set(liste);
  const groupes = [];
  const brute = String(valeur ?? '').trim();
  let choisie = '';
  if (brute) {
    choisie = codeDansListe(brute, liste);
    if (!choisie) { groupes.push({ titre: TITRE_VALEUR_ACTUELLE, options: [{ valeur: brute, libelle: brute }] }); choisie = brute; }
  } else {
    choisie = codeDansListe(depart, liste);
  }
  const rangees = new Set();
  for (const f of FAMILLES_UNITES) {
    const options = f.codes.filter((c) => dispo.has(c)).map((c) => { rangees.add(c); return { valeur: c, libelle: LIBELLES_COMPLETS_UNITES[c] ?? libelleUniteMenu(c) }; });
    if (options.length) groupes.push({ titre: f.titre, options });
  }
  const divers = liste.filter((c) => !rangees.has(c)).map((c) => ({ valeur: c, libelle: libelleUniteMenu(c) }));
  if (divers.length) groupes.push({ titre: TITRE_DIVERS, options: divers });
  const placeholder = choisie ? null : { valeur: '', libelle: TEXTE_CHOISIS_UNE_UNITE, grisee: true };
  return { groupes, placeholder, choisie };
}

/**
 * Contrôle de l'unité au moment d'enregistrer. `unites` = la liste lue (menu) ou `null` (repli : champ texte) ; `max` = longueur permise de l'écran.
 * Menu : vide ou hors liste → « Choisis l’unité dans la liste. ». Repli : vide → le texte d'avant ; trop long → refus ; le reste, la base en juge.
 * @returns {string|null} la phrase d'erreur, ou null si l'unité peut partir.
 */
export function erreurUnite(unite, unites, max = LONGUEUR_MAX_UNITE) {
  const u = String(unite ?? '').trim();
  if (Array.isArray(unites)) return u && unites.includes(u) ? null : MESSAGE_CHOISIS_UNITE;
  if (!u) return MESSAGE_UNITE_A_ECRIRE;
  if (u.length > max) return `L’unité est trop longue (${max} caractères au maximum).`;
  return null;
}

// ------------------------------------------------------------------ Un prix dit son unité

export const BULLE_UNITE_NON_LUE = 'Unité non lue sur la facture.';

/** « 10,00 € / unité » (texte seul : phrases, infobulles, courbes). Prix absent : `''`. Unité absente : le prix seul. */
export function prixParUnite(prix, unite) {
  const p = formater(prix, 'prix');
  if (p === '') return '';
  const u = libelleUniteAchat(unite);
  return u ? `${p} / ${u}` : p;
}

