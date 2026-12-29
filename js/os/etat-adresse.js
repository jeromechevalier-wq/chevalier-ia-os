// AM3 (18/12/2026) : l'état d'une liste (vue, tri, filtres, recherche) vit dans l'adresse du navigateur, pour qu'un lien rouvre la même liste, que Retour revienne sur la liste
// filtrée et qu'une machine (un assistant) puisse piloter la vue en ouvrant une adresse. Outil COMMUN, PUR (aucun accès à la page, aucun effet) : un écran qui s'y branche
// fournit un SCHÉMA (la liste de ses réglages) et la correspondance entre ses propres objets d'état et un objet PLAT de valeurs.
//
// Étage 1 (ici) : `etatVersRequete(valeurs, schema)` et `requeteVersValeurs(requete, schema)`. Étage 2 (propre à l'écran) : état de l'écran <-> valeurs plates
// (modèle : js/modules/achatsfactures/adresse-etat.js). La requête est le texte après le « ? » de l'adresse, sans le « ? ».
//
// Un champ du schéma : { cle, param, type, defaut, ... } avec
//   type 'choix'   : { choix: [...], equivalents?: { texte: valeur } }  liste fermée (un texte de `equivalents` est lu comme la valeur donnée, jamais écrit)
//   type 'texte'   : { max = 200 }                                      texte libre (espaces de bord retirés, tronqué)
//   type 'liste'   : { autorises?: [...], maxValeurs = 50, max = 200 }  paramètre répété (doublons retirés ; `autorises` : une valeur inconnue est ignorée)
//   type 'date'    : AAAA-MM-JJ réellement valable
//   type 'montant' : nombre (négatif accepté : les avoirs existent), point ou virgule à la lecture, point à l'écriture, 12 chiffres au plus ; `centimes(texte)` (facultatif) : la lecture d'un montant PROPRE à l'écran, pour qu'il n'y en ait qu'une (celle de ses filtres)
//   `ecrireSiNonStandard: true` : écrit dès que l'état n'est pas standard, même égal à son défaut (le tri et son sens : état déterministe pour une machine)
//   `defautSelon(valeurs)`      : défaut qui dépend d'un autre champ déjà lu (le sens naturel d'une colonne), utilisé seulement à la lecture
// Les défauts du schéma sont ceux du LOGICIEL, jamais la préférence de la personne.

export const LONGUEUR_ECRITE_MAX = 1500; // au-delà : seuls les réglages entiers qui tiennent sont écrits
export const LONGUEUR_LUE_MAX = 2000;   // au-delà : toute la requête est ignorée
const TEXTE_MAX = 200;
const VALEURS_MAX = 50;
const CHIFFRES_MAX = 12;

const copie = (v) => (Array.isArray(v) ? [...v] : v);

/** Les valeurs d'un état standard (tout égal aux défauts du logiciel). */
export function valeursParDefaut(schema) {
  return Object.fromEntries(schema.map((c) => [c.cle, copie(c.defaut)]));
}

// ---------------------------------------------------------------- lecture d'une valeur

/** Montant saisi (« 100 », « -100,5 », « 1 000.25 ») -> centimes entiers, ou null s'il ne se lit pas. */
export function centimesDeTexte(texte) {
  if (typeof texte !== 'string' && typeof texte !== 'number') return null;
  const t = String(texte).replace(/[\s  ]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  if (t.replace(/^-/, '').replace('.', '').replace(/^0+(?=\d)/, '').length > CHIFFRES_MAX) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
const texteDeCentimes = (c) => String(Number((c / 100).toFixed(2)));

function dateValable(t) {
  if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const [a, m, j] = t.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}

/** Lit UNE valeur de champ simple : { ok, valeur }. `ok` faux = valeur invalide (ignorée). */
const PLAFOND_CENTIMES = 10 ** (CHIFFRES_MAX + 2); // 12 chiffres d'euros au plus, quelle que soit la lecture de l'écran
const centimesDu = (champ, texte) => { const c = (champ.centimes ?? centimesDeTexte)(texte); return c !== null && Math.abs(c) < PLAFOND_CENTIMES ? c : null; };

function lireSimple(champ, brut) {
  switch (champ.type) {
    case 'choix': {
      if (champ.choix.includes(brut)) return { ok: true, valeur: brut };
      if (champ.equivalents && Object.prototype.hasOwnProperty.call(champ.equivalents, brut)) return { ok: true, valeur: champ.equivalents[brut] };
      return { ok: false };
    }
    case 'texte': {
      const t = String(brut).trim().slice(0, champ.max ?? TEXTE_MAX).trim();
      return t === '' ? { ok: false } : { ok: true, valeur: t };
    }
    case 'date': return dateValable(brut) ? { ok: true, valeur: brut } : { ok: false };
    case 'montant': {
      const c = centimesDu(champ, brut);
      return c === null ? { ok: false } : { ok: true, valeur: texteDeCentimes(c) };
    }
    default: return { ok: false };
  }
}

/**
 * Lit une requête. Renvoie { valeurs, reconnus, ignores } : `valeurs` complet (défauts pour l'absent), `reconnus` vrai si au moins UN paramètre du schéma a une valeur valable,
 * `ignores` = les noms inconnus ou à valeur invalide. Ne lève JAMAIS (vide, « % », « <script> », très longue).
 */
export function requeteVersValeurs(requete, schema) {
  const valeurs = valeursParDefaut(schema);
  const ignores = [];
  let reconnus = false;
  try {
    const texte = String(requete ?? '').replace(/^\?/, '');
    if (texte === '') return { valeurs, reconnus, ignores };
    if (texte.length > LONGUEUR_LUE_MAX) return { valeurs, reconnus, ignores: ['(requête trop longue)'] };
    const params = new URLSearchParams(texte);
    const connus = new Set(schema.map((c) => c.param));
    for (const nom of new Set(params.keys())) if (!connus.has(nom)) ignores.push(nom);
    const dejaLus = new Set();
    for (const champ of schema) {
      const bruts = params.getAll(champ.param);
      if (bruts.length === 0) continue;
      if (champ.type === 'liste') {
        const sortie = [];
        let rejet = false;
        for (const b of bruts) {
          const t = String(b).trim();
          const valable = t !== '' && t.length <= (champ.max ?? TEXTE_MAX) && (!champ.autorises || champ.autorises.includes(t));
          if (!valable) { rejet = true; continue; }
          if (sortie.includes(t)) continue;
          if (sortie.length >= (champ.maxValeurs ?? VALEURS_MAX)) { rejet = true; continue; }
          sortie.push(t);
        }
        if (rejet) ignores.push(champ.param);
        if (sortie.length > 0) { valeurs[champ.cle] = sortie; reconnus = true; dejaLus.add(champ.cle); }
        continue;
      }
      let lu = null;
      for (const b of bruts) { const r = lireSimple(champ, b); if (r.ok) { lu = r; break; } }
      if (lu) { valeurs[champ.cle] = lu.valeur; reconnus = true; dejaLus.add(champ.cle); } else ignores.push(champ.param);
    }
    // Défaut qui dépend d'un autre champ (le sens naturel de la colonne triée) : seulement pour un champ absent de l'adresse.
    for (const champ of schema) {
      if (typeof champ.defautSelon === 'function' && !dejaLus.has(champ.cle)) {
        try { const d = champ.defautSelon(valeurs); if (d !== undefined) valeurs[champ.cle] = d; } catch { /* défaut du schéma gardé */ }
      }
    }
  } catch (e) {
    console.warn('adresse : requête illisible', e?.message);
    return { valeurs: valeursParDefaut(schema), reconnus: false, ignores: ['(requête illisible)'] };
  }
  return { valeurs, reconnus, ignores };
}

// ---------------------------------------------------------------- écriture

function egal(champ, a, b) {
  if (champ.type === 'liste') return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
  if (champ.type === 'montant') return centimesDu(champ, a) === centimesDu(champ, b) || (!String(a ?? '').trim() && !String(b ?? '').trim());
  return (a ?? '') === (b ?? '');
}

/** Les valeurs sont-elles toutes celles d'un état standard ? */
export function estStandard(valeurs, schema) {
  return schema.every((c) => egal(c, valeurs?.[c.cle] ?? c.defaut, c.defaut));
}

/** Les paires [nom, valeur] d'UN champ (rien si le champ est à son défaut et qu'il n'est pas à écrire de toute façon). */
function pairesDuChamp(champ, valeur, ecrireTout) {
  const v = valeur ?? champ.defaut;
  const different = !egal(champ, v, champ.defaut);
  if (!different && !(ecrireTout && champ.ecrireSiNonStandard)) return [];
  switch (champ.type) {
    case 'liste': return (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x !== '').slice(0, champ.maxValeurs ?? VALEURS_MAX).map((x) => [champ.param, x]);
    case 'montant': { const c = centimesDu(champ, v); return c === null ? [] : [[champ.param, texteDeCentimes(c)]]; }
    case 'texte': { const t = String(v ?? '').trim().slice(0, champ.max ?? TEXTE_MAX).trim(); return t === '' ? [] : [[champ.param, t]]; }
    case 'date': return dateValable(v) ? [[champ.param, v]] : [];
    case 'choix': return v === '' || v === undefined || v === null ? [] : [[champ.param, String(v)]];
    default: return [];
  }
}

let avertiTronque = false;
/**
 * La requête (sans « ? ») qui décrit `valeurs`. État standard : '' (adresse nue). Sinon : tous les champs qui diffèrent de leur défaut ET les champs `ecrireSiNonStandard`
 * (le tri et son sens), dans l'ordre du schéma (adresse stable). Plus de 1 500 caractères : seuls les réglages ENTIERS qui tiennent sont gardés (jamais de valeur coupée), un avertissement une fois.
 */
export function etatVersRequete(valeurs, schema) {
  if (estStandard(valeurs, schema)) return '';
  const groupes = schema.map((c) => pairesDuChamp(c, valeurs?.[c.cle], true)).filter((g) => g.length > 0);
  const garde = [];
  let longueur = 0;
  for (const g of groupes) {
    const t = new URLSearchParams(g).toString();
    const ajout = t.length + (garde.length ? 1 : 0);
    if (longueur + ajout > LONGUEUR_ECRITE_MAX) { if (!avertiTronque) { avertiTronque = true; console.warn('adresse : réglages trop nombreux, les derniers ne sont pas écrits'); } continue; }
    garde.push(...g);
    longueur += ajout;
  }
  return new URLSearchParams(garde).toString();
}

/** Les écrans (dossiers de js/modules/) qui ont branché l'état dans l'adresse. L'étape suivante allonge cette liste d'UNE ligne par écran ; un test relit tout js/ contre elle. */
export const ECRANS_BRANCHES = Object.freeze(['achatsarticles', 'achatsfactures', 'achatsfournisseurs', 'echeances', 'tableauachats', 'tresorerie', 'visites',
  // gabarit:debut adresse
  'temoin',
  // gabarit:adresse
]);
