// PR 12c-2 (19/12/2026) : le CADRE JAUNE sur le PDF d'une facture. Logique PURE de l'écran Examiner (aucun DOM, aucun réseau, aucun texte du PDF) : mettre en forme les repères lus avec la page
// (table `factures_reperes`, migration 127 : page et cadre en fractions de la page, notés à la lecture de la facture), retrouver ceux d'une ligne ou d'un bon, dire quand il n'y en a pas.
// Règle de fond : « un faux cadre est pire que pas de cadre » : un repère n'est montré que pour une ligne AFFICHÉE et lue (jamais une ligne ajoutée à la main), et un repère ambigu (deux cadres pour le
// même élément) est ignoré. Le clic ne lit rien de plus : tout est déjà là.
// Le format d'un cadre est celui du lecteur commun (achatscommun/pdf-lecteur.js, `poserReperes`) : { page, x, y, l, h, role, libelle }, fractions de la page.

// « facture » (20/12/2026, migration 133) : le cadre du NUMÉRO DE LA FACTURE, un seul par facture. A9 (22/12/2026, D14) : il n'est plus montré en permanence ; il s'allume au clic sur la case
// « Numéro » de la fiche, comme tout autre cadre. La visionneuse s'ouvre toujours sur sa page au premier affichage (relevé de plusieurs factures), sans le surligner.
export const NATURES_REPERES = Object.freeze(['ligne', 'bl', 'chantier', 'facture']);
/** L'entrée À PART du cadre du numéro dans l'index (jamais sous la première ligne, à laquelle la base le rattache : il n'est ni le cadre de cette ligne ni celui de son bon). */
export const ENTREE_NUMERO = '#numero-de-la-facture';

export const TEXTES_REPERES = Object.freeze({
  introuvable: 'Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.',
  scan: 'Document scanné : l\'élément ne peut pas être entouré. Saisis-le ou dépose un PDF avec du texte.',
  libelles: Object.freeze({ ligne: 'Ligne de la facture', bl: 'Numéro de BL', chantier: 'Chantier', facture: 'Numéro de la facture' }),
  voirLigne: 'Voir cette ligne sur la facture',
  voirBon: 'Voir ce bon sur la facture',
  voirNumero: 'Voir le numéro sur la facture',   // A9 : la case « Numéro » de la fiche
});

const arrondi = (v) => Math.round(Number(v) * 10000) / 10000;   // 4 décimales (le lecteur arrondit lui-même l'affichage)

/**
 * Les lignes brutes de la lecture (`ligne_id, nature, page, x, y, largeur, hauteur` ; les nombres décimaux reviennent en texte) mises en forme : { ligne_id, nature, page, x, y, l, h }.
 * Un repère mal formé (nature inconnue, page absente, nombre illisible, cadre qui sort de la page) est écarté : jamais deviné.
 */
export function reperesLus(lignes) {
  if (!Array.isArray(lignes)) return [];
  const sortie = [];
  for (const r of lignes) {
    const page = Number(r?.page);
    const [x, y, l, h] = [r?.x, r?.y, r?.largeur, r?.hauteur].map((v) => (v === null || v === undefined || v === '' ? NaN : arrondi(v)));
    if (!r?.ligne_id || !NATURES_REPERES.includes(r.nature) || !Number.isInteger(page) || page < 1) continue;
    if (![x, y, l, h].every((v) => Number.isFinite(v)) || x < 0 || y < 0 || l <= 0 || h <= 0 || x + l > 1.0001 || y + h > 1.0001) continue;
    sortie.push({ ligne_id: String(r.ligne_id), nature: r.nature, page, x, y, l, h });
  }
  return sortie;
}

// Une éco-contribution n'a jamais de cadre jaune (décision du propriétaire). MÊME motif que le serveur (functions/src/base/lecture-factures/eco-contribution.js ; le navigateur n'a pas accès à ce
// dossier : un test statique compare les deux lignes).
export const MOTIF_ECO = String.raw`^\s*(?:(?:e\u0301?|[éÉ\uFFFD])co(?:\s|-)*(?:contributions?|participations?|taxes?|part\.?)|d(?:eee|3e)|taxe\s+activit(?:e\u0301?|[éÉ\uFFFD])\s+polluante\s+(?:e\u0301?|[éÉ\uFFFD])co)(?![0-9A-Za-zÀ-ÿ])`;
const ECO = new RegExp(MOTIF_ECO, 'i');
export const estEcoContribution = (designation) => typeof designation === 'string' && ECO.test(designation);

/**
 * Les repères rangés par ligne lue (`lignes` : les lignes de la facture, pour écarter le cadre de ligne d'une éco-contribution ; ses cadres de bon et de chantier restent) : Map(identifiant de ligne → { ligne, bl, chantier }). Deux repères pour le même couple (ligne, nature) : AUCUN des deux (ambigu = aucun cadre ; la base
 * l'interdit déjà, c'est un filet). Le cadre du numéro de la facture a son entrée à part (`ENTREE_NUMERO`) ; deux cadres de numéro pour la même facture : aucun.
 */
export function indexerReperes(reperes, lignes = []) {
  const eco = new Set((Array.isArray(lignes) ? lignes : []).filter((l) => l?.id && estEcoContribution(l.valeur_lue_designation ?? l.designation)).map((l) => String(l.id)));
  const parLigne = new Map();
  const vus = new Set();
  const ambigus = new Set();
  for (const r of Array.isArray(reperes) ? reperes : []) {
    if (r.nature === 'ligne' && eco.has(String(r.ligne_id))) continue;   // un cadre déjà rangé pour une éco-contribution n'est plus montré (rien n'est modifié en base)
    const entree = r.nature === 'facture' ? ENTREE_NUMERO : r.ligne_id;
    const k = `${entree}|${r.nature}`;
    if (vus.has(k)) { ambigus.add(k); continue; }
    vus.add(k);
    if (!parLigne.has(entree)) parLigne.set(entree, {});
    parLigne.get(entree)[r.nature] = r;
  }
  for (const k of ambigus) { const [id, nature] = k.split('|'); if (parLigne.get(id)) delete parLigne.get(id)[nature]; }
  return parLigne;
}

const cadre = (r) => ({ page: r.page, x: r.x, y: r.y, l: r.l, h: r.h, role: r.nature, libelle: TEXTES_REPERES.libelles[r.nature] });

/** Une rangée peut-elle être cliquée ? Seulement une ligne LUE (jamais ajoutée à la main ni ignorée), reconnue (elle a son identifiant) et seulement si les lignes enregistrées sont celles qui ont été lues. */
export const rangeeReperable = (ligne, lectureColle) => Boolean(lectureColle && ligne && ligne.id && !ligne.ajoutee_a_la_main && !ligne.ligne_vide);

/** Le cadre d'une ligne ([] s'il n'y en a pas). `index` : le résultat de `indexerReperes`, ou null (lecture manquante : aucun cadre). */
export const cadresDeLigne = (index, ligneId) => { const r = ligneId ? index?.get(String(ligneId))?.ligne : null; return r ? [cadre(r)] : []; };

/** Les cadres d'un bon (le numéro de BL, puis la ligne du chantier s'il y en a une), rattachés à la première ligne du bon ; jamais plus d'un cadre par nature. */
export function cadresDeBon(index, premiereLigneId) {
  const e = premiereLigneId ? index?.get(String(premiereLigneId)) : null;
  return [e?.bl, e?.chantier].filter(Boolean).map(cadre);
}

/** Le cadre du numéro de la facture ([] s'il n'y en a pas : facture pas encore reprise, base sans 133, numéro introuvable ; rien à dire à l'écran, aucun message). */
export const cadreDuNumero = (index) => { const r = index?.get(ENTREE_NUMERO)?.facture; return r ? [cadre(r)] : []; };

/** A9 (D14) : le cadre du numéro n'est plus ajouté à chaque liste. Le remettre en permanence = remplacer `[]` par `cadreDuNumero(index)` dans `cadresAPoser` (un seul endroit). */
const CADRES_TOUJOURS_POSES = (_index) => [];

/**
 * Ce que le lecteur reçoit : { liste, ouvrir, page }. `liste` : les cadres du choix (ligne, bon ou numéro) et seulement eux. `ouvrir` : le lecteur va aux cadres du choix ;
 * sans choix, au PREMIER affichage de la facture seulement, il ouvre la `page` du numéro de la facture (relevé de plusieurs factures), SANS cadre ; ensuite (ligne désélectionnée, page
 * redessinée) il reste où la personne l'a laissé. Un choix SANS cadre ne déplace pas le lecteur (comme avant).
 */
export function cadresAPoser(index, cadresDuChoix, aUnChoix, premierAffichage = true) {
  const choix = Array.isArray(cadresDuChoix) ? cadresDuChoix : [];
  const page = !aUnChoix && premierAffichage === true ? cadreDuNumero(index)[0]?.page ?? null : null;
  return { liste: [...choix, ...CADRES_TOUJOURS_POSES(index)], ouvrir: choix.length > 0 || (!aUnChoix && premierAffichage === true), page };
}

/**
 * A9 (D10, 22/12/2026) : les cadres d'une ligne cliquée. Sans cadre pour la ligne : aucun (même si son bon en a un : « un faux cadre est pire que pas de cadre »). Avec : le sien ; et si le
 * numéro du bon de cette ligne (le cadre « bl » rangé sous la première ligne du bon) est sur la page JUSTE AVANT celle de la ligne, ce cadre d'abord, marqué `appui` (le lecteur montre les deux ensemble,
 * ou le bon d'abord quand ils ne tiennent pas). Bon sur la même page, ou deux pages plus haut ou plus : la ligne seule.
 */
export function cadresDeLigneEtDeSonBon(index, ligneId, premiereLigneDuBonId) {
  const ligne = cadresDeLigne(index, ligneId);
  if (!ligne.length) return [];
  const bl = premiereLigneDuBonId ? index?.get(String(premiereLigneDuBonId))?.bl : null;
  return bl && bl.page === ligne[0].page - 1 ? [{ ...cadre(bl), appui: true }, ...ligne] : ligne;
}

/** A9 : la première ligne affichée du bon qui contient `ligne` (bons qui collent aux lignes : `bonsDe`), ou null. Une ligne ajoutée à la main n'appartient à aucun bon. */
export function premiereLigneDuBon(lignes, bons, ligne) {
  if (!ligne || ligne.ajoutee_a_la_main || !Array.isArray(bons)) return null;
  const p = Number(ligne.position);
  const bon = bons.find((b) => p >= b.premiere_ligne && p <= b.derniere_ligne);
  return bon ? ligneDuBon(lignes, bon) : null;
}

/** La ligne affichée qui ouvre un bon (`premiere_ligne` = position de la ligne lue), ou null. Les lignes ajoutées à la main n'ont pas de position lue. */
export const ligneDuBon = (lignes, bon) => (Array.isArray(lignes) ? lignes.find((l) => !l.ajoutee_a_la_main && Number(l.position) === Number(bon?.premiere_ligne)) ?? null : null) ?? null;

/**
 * Le statut d'un clic : 'trouve' (au moins un cadre), 'scan' (aucun cadre et le PDF est un scan : l'extraction le dit), sinon 'introuvable' (aucun cadre : lecture manquante, facture pas encore reprise,
 * rangée ambiguë). Aujourd'hui la lecture ne note pas le format du PDF dans l'extraction : le cas « scan » ne s'allume que si elle le fait un jour (`extraction.format === 'pdf_scanne'`).
 */
export function statutReperes(cadres, extraction) {
  if (Array.isArray(cadres) && cadres.length) return 'trouve';
  return extraction?.format === 'pdf_scanne' ? 'scan' : 'introuvable';
}

/** La bulle du ⓘ (dit pourquoi il n'y a pas de cadre), ou null quand le cadre est posé. */
export const bulleReperes = (statut) => (statut === 'scan' ? TEXTES_REPERES.scan : statut === 'introuvable' ? TEXTES_REPERES.introuvable : null);

/** L'étiquette courte d'une ligne (« Ligne 3 ») et d'un bon (« BL n° … » ; un retour de marchandise : « Retour n° … »). Jamais de texte lu sur le PDF autre que le numéro du bon déjà affiché. */
export const etiquetteLigne = (ligne) => `Ligne ${ligne.position}`;
// Une livraison sans numéro imprimé (type « LIV ») : « Livraison du jj/mm », comme son titre dans « Les lignes » (lignes-facture.js, `titreBon`), jamais le numéro fabriqué.
export const etiquetteBon = (bon) => {
  if (bon.type !== 'LIV') return `${bon.type === 'AV' ? 'Retour' : 'BL'} n° ${bon.numero}`;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(bon.date ?? ''));
  return m ? `Livraison du ${m[2]}/${m[1]}` : 'Livraison';
};

/** La phrase sous le tableau : « Ligne 3 : cadre posé sur la facture. » ou « Ligne 3 » (l'écran ajoute alors le ⓘ SEUL, sans tiret). */
export const phraseReperes = (etiquette, statut) => (statut === 'trouve' ? `${etiquette} : cadre posé sur la facture.` : etiquette);
