// LA comparaison des recherches de toute l'appli (demande du propriétaire du 22/12/2026) : « XYZ », « X.Y.Z. », « X. Y. Z. » et « X Y Z » se trouvent entre eux, partout.
// Fichier PUR, sans import et sans donnée : la barre du haut, les champs « Rechercher » des listes, les filtres « Contient… », les listes déroulantes à saisie et les outils de
// l'assistant (copie faite par scripts/preparer-fonctions.js) passent tous par `correspondSaisie`. tests/recherche-commune.test.js refuse une recherche neuve qui compare sans elle.
// Rangé à côté de barre-liste.js : comme elle, ce fichier peut être importé par tous les modules (il ne connaît aucune fiche du CRM).

/** Nombre de lettres à partir duquel une recherche commence. */
export const MIN_LETTRES = 2;

/** Texte comparable : minuscules, sans accents, espaces de début et de fin retirés. */
export function normaliser(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Comme `normaliser`, espaces réduits en plus (comparaison de noms). */
export function normaliserNom(texte) {
  return normaliser(texte).replace(/\s+/g, ' ');
}

// ---------------------------------------------------------------- les sigles

// Des lettres SEULES séparées par des points ou des espaces : « x.y.z. », « x. y. z. », « x y z ».
const SIGLE = /(^|[^\p{L}\p{N}])(\p{L}(?:(?:\.\s*|\s+)\p{L})+)(?![\p{L}\p{N}])/gu; // sans « (?<! » : un Safari ancien ne lirait plus ce fichier
const SIGLE_POINTE = /(^|[^\p{L}\p{N}])(\p{L}(?:\.\p{L})+)(?![\p{L}\p{N}])/gu;
// Un point ne s'enlève que s'il touche une lettre : « 1.50 » et « 12. » restent des nombres.
const POINT_DE_LETTRE = /(\p{L})\.|\.(?=\p{L})/gu;
const enlever = (texte, sigle) => normaliser(texte).split(/(\S*@\S*)/) // un e-mail garde ses points
  .map((m) => (m.includes('@') ? m : m.replace(sigle, (x, avant, lettres) => avant + lettres.replace(/[.\s]+/g, '')).replace(POINT_DE_LETTRE, '$1'))).join('').replace(/\s+/g, ' ').trim();

/** Un nom sans les points de ses sigles (22/12/2026) : « X.Y.Z. Négoce », « X. Y. Z. Négoce » et « X Y Z Négoce » deviennent « xyz negoce ». Nombres et e-mails gardent leurs points. */
export const sansPoints = (texte) => enlever(texte, SIGLE);

/**
 * Les écritures d'une saisie à essayer, la sienne d'abord : une recherche trouve si UNE d'elles correspond, donc jamais moins de résultats qu'avant.
 * La troisième garde les espaces : « x.y.z. n » (le mot suivant à peine commencé) reste « xyz n » ; elle ne sert pas si elle n'a que des lettres seules (elle trouverait tout).
 */
export function formesDeSaisie(saisie, min = MIN_LETTRES) {
  const q = normaliserNom(saisie);
  const espaces = enlever(q, SIGLE_POINTE);
  const autres = [sansPoints(q), ...(espaces.split(' ').some((m) => m.length > 1) ? [espaces] : [])].filter((f) => f.length >= min);
  return [...new Set([q, ...autres])];
}

/** Pour le gras : retrouve « xyz » dans un texte normalisé où il est écrit « x.y.z » (les points et les espaces du sigle sont pris avec). */
export const motifSigle = (mot) => new RegExp([...mot].map((c) => c.replace(/[^\p{L}\p{N}]/u, '\\$&')).join('[.\\s]*'));

// ---------------------------------------------------------------- la comparaison

/** Un champ comparé tel qu'il est écrit (numéro, référence, code, SIREN, IBAN, e-mail, téléphone) : la règle des sigles ne le regarde pas. */
export const exact = (valeur) => ({ exact: valeur });

const plat = (texte) => normaliserNom(texte).replace(/œ/g, 'oe').replace(/æ/g, 'ae');
const sansPonctuation = (texte) => plat(texte).replace(/[^a-z0-9]+/g, ' ').trim();
// Un texte sans point ni lettre seule n'a pas de sigle : on évite le travail (des milliers de lignes à chaque lettre tapée).
const PEUT_ETRE_SIGLE = /\.|\p{L}\s+\p{L}(?![\p{L}\p{N}])/u;
const nu = (texte) => { const t = String(texte).normalize('NFC'); return PEUT_ETRE_SIGLE.test(t) ? sansPoints(t) : t; };

let derniere = null; // la même saisie est comparée à toutes les lignes d'une liste : elle n'est préparée qu'une fois
function preparer(saisie, separateurs, bornes) {
  const brut = String(saisie ?? '');
  if (derniere && derniere.brut === brut && derniere.separateurs === separateurs && derniere.bornes === bornes) return derniere;
  const debut = bornes && /^\s/.test(brut);
  const fin = bornes && /\s$/.test(brut);
  const bord = debut || fin;
  const norme = separateurs || bord ? sansPonctuation : plat;
  // Avec une borne, un mot ponctué (« l'eau ») reste d'un seul tenant ; sinon la ponctuation sépare deux mots.
  const decouper = (t) => (bord ? plat(t).split(' ').map(norme) : norme(t).split(' ')).filter(Boolean);
  const [, ...autres] = formesDeSaisie(brut);
  const q = norme(brut);
  derniere = { brut, separateurs, bornes, debut, fin, bord, norme, q, mots: decouper(brut), autres: [...new Set(autres.map(plat))].map((f) => ({ q: norme(f), mots: decouper(f) })).filter((f) => f.q) };
  return derniere;
}

/**
 * La saisie correspond-elle à ces champs ? Sans casse ni accents, « œ » = « oe », et sans les points ni les espaces d'un sigle, dans les deux sens. Saisie vide : oui.
 * `champs` : les textes de la ligne, dans l'ordre ; `exact(valeur)` pour un numéro, une référence, un e-mail… (comparé comme il est écrit). Une valeur vide est ignorée.
 * Options :
 *  - `phrase` : toute la saisie d'un seul tenant (sinon chaque mot doit se trouver quelque part, dans n'importe quel ordre) ;
 *  - `separateurs` : la ponctuation vaut un espace (« saint-paul » = « saint paul ») ;
 *  - `bornes` : un espace au début de la saisie force un début de mot, un espace à la fin force une fin de mot ;
 *  - `colle` : 'espaces' (« HA10 » trouve « HA 10 »), 'tout' (espaces ET ponctuation ignorés, champ par champ).
 */
export function correspondSaisie(saisie, champs, { phrase = false, separateurs = false, bornes = false, colle = null } = {}) {
  const s = preparer(saisie, separateurs, bornes);
  if (!s.q) return true;
  const liste = champs.map((c) => (c !== null && typeof c === 'object' ? { t: c.exact, exact: true } : { t: c, exact: false })).filter((c) => c.t !== null && c.t !== undefined && c.t !== '');
  const cadre = (t) => (s.bord ? ` ${t} ` : t);
  const borner = (m, i, n) => `${s.debut && i === 0 ? ' ' : ''}${m}${s.fin && i === n - 1 ? ' ' : ''}`;

  // 1. La saisie telle qu'elle est tapée, dans tous les champs.
  const pile = cadre(s.norme(liste.map((c) => c.t).join(' ')));
  if (phrase ? pile.includes(s.q) : s.mots.every((m, i) => pile.includes(borner(m, i, s.mots.length)))) return true;

  // 2. Les sigles : seulement dans les textes, jamais dans un numéro ou une référence.
  const nus = liste.filter((c) => !c.exact).map((c) => cadre(s.norme(nu(c.t)))); // champ par champ : deux champs voisins ne font pas un sigle
  const formes = [{ q: s.q, mots: s.mots }, ...s.autres];
  if (phrase) { if (nus.some((t) => formes.some((f) => t.includes(f.q)))) return true; } else {
    const pileNue = nus.join(' ');
    const tapes = new Set(s.mots); // un mot tapé tel quel peut toujours venir d'un numéro (« x.y.z. fa-12 »)
    if (formes.some((f) => f.mots.every((m, i) => { const b = borner(m, i, f.mots.length); return pileNue.includes(b) || (tapes.has(m) && pile.includes(b)); }))) return true;
  }

  // 3. Sans les espaces, ou sans rien d'autre que les lettres et les chiffres.
  if (colle === 'espaces') { const serre = pile.replace(/ /g, ''); return s.mots.every((m) => pile.includes(m) || serre.includes(m)); }
  if (colle === 'tout') { const q = s.q.replace(/[^a-z0-9]/g, ''); return !q || liste.some((c) => plat(c.t).replace(/[^a-z0-9]/g, '').includes(q)); }
  return false;
}
