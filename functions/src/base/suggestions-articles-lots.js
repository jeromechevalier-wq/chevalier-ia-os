// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026) : la fabrique des LOTS, du pur code (aucune base, aucune IA, aucune horloge) : même entrée, même sortie.
// Un lot = 30 articles de fournisseur envoyés à l'IA dans UN appel. On met ensemble ceux qui se ressemblent (mots significatifs communs, nombres de dimension compris), sinon l'IA ne verrait
// jamais deux désignations voisines dans le même appel. Algorithme glouton déterministe : le plus lourd article pas encore placé, plus les 29 plus proches ; les isolés vont par lots de 30, par poids.
export const TAILLE_LOT = 30;
export const ARTICLES_MAX_PAR_PASSE = 5000;

const MOTS_VIDES = new Set(['les', 'des', 'une', 'pour', 'avec', 'sans', 'sur', 'sous', 'dans', 'par', 'the', 'and', 'ref', 'art', 'type', 'modele']);

/** Minuscules sans accents, lettres et chiffres seulement (« Ciment gris 25 kg » devient « ciment gris 25 kg »). */
export function normaliser(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Les mots qui comptent : au moins 3 lettres (hors mots vides) ou un nombre (une dimension, un diamètre : « 25 », « 50 »). Sans doublon. */
export function motsSignificatifs(texte) {
  const mots = new Set();
  for (const m of normaliser(texte).split(' ')) {
    if (!m) continue;
    if (/^[0-9]+$/.test(m)) { mots.add(m); continue; }
    if (m.length >= 3 && !MOTS_VIDES.has(m)) mots.add(m);
  }
  return [...mots];
}

const plusLourd = (a, b) => (b.depense - a.depense) || (b.nb_lignes - a.nb_lignes) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * `articles` : [{ id, designation, depense, nb_lignes, regarde_le }] ; rend des lots [{ rang, articles: [...], poids }] DANS L'ORDRE où ils seront envoyés :
 * d'abord ceux qui n'ont jamais été regardés ou le plus anciennement (C4.5), puis les plus lourds. Au plus ARTICLES_MAX_PAR_PASSE articles (les plus lourds) ;
 * `limite_atteinte` dit si on a dû en laisser. Les rangs sont 1, 2, 3… dans cet ordre.
 */
export function construireLots(articles, { taille = TAILLE_LOT, max = ARTICLES_MAX_PAR_PASSE } = {}) {
  const tous = (Array.isArray(articles) ? articles : []).map((a) => ({
    id: String(a.id), designation: String(a.designation ?? ''), depense: Number(a.depense) || 0, nb_lignes: Number(a.nb_lignes) || 0,
    regarde_le: a.regarde_le ?? null, mots: motsSignificatifs(a.designation), brut: a,
  })).sort(plusLourd);
  const limite_atteinte = tous.length > max;
  const retenus = tous.slice(0, max);
  const index = new Map();   // mot → articles (dans l'ordre de poids)
  for (const a of retenus) for (const m of a.mots) { if (!index.has(m)) index.set(m, []); index.get(m).push(a); }
  const places = new Set();
  const lots = [];
  for (const graine of retenus) {
    if (places.has(graine.id)) continue;
    const scores = new Map();
    for (const m of graine.mots) for (const b of index.get(m)) if (b !== graine && !places.has(b.id)) scores.set(b, (scores.get(b) ?? 0) + 1);
    const proches = [...scores.entries()].sort((x, y) => (y[1] - x[1]) || plusLourd(x[0], y[0])).slice(0, taille - 1).map((e) => e[0]);
    const membres = [graine, ...proches];
    for (const a of membres) places.add(a.id);
    lots.push(membres);
  }
  // Les lots à un seul article (aucun voisin) : regroupés par poids, 30 par lot, plutôt que d'envoyer des appels de un.
  const grands = lots.filter((l) => l.length > 1);
  const isoles = lots.filter((l) => l.length === 1).map((l) => l[0]).sort(plusLourd);
  for (let i = 0; i < isoles.length; i += taille) grands.push(isoles.slice(i, i + taille));
  const poids = (l) => l.reduce((s, a) => s + a.depense, 0);
  // Jamais regardé (date nulle) d'abord, puis le plus ancien ; dans un lot, la date la plus récente compte (un lot à moitié regardé passe après).
  const age = (l) => (l.some((a) => a.regarde_le) ? Math.max(...l.filter((a) => a.regarde_le).map((a) => new Date(a.regarde_le).getTime())) : -Infinity);
  grands.sort((x, y) => (age(x) - age(y) || 0) || (poids(y) - poids(x)) || (x[0].id < y[0].id ? -1 : 1));
  return { lots: grands.map((l, i) => ({ rang: i + 1, articles: l.map((a) => a.brut), poids: poids(l) })), limite_atteinte, total: retenus.length };
}
