// PR 12c-2 (19/12/2026) : le CADRE JAUNE sur le PDF d'une facture. Logique PURE de l'écran Examiner (aucun DOM, aucun réseau, aucun texte du PDF) : mettre en forme les repères lus avec la page
// (table `factures_reperes`, migration 127 : page et cadre en fractions de la page, notés à la lecture de la facture), retrouver ceux d'une ligne ou d'un bon, dire quand il n'y en a pas.
// Règle de fond : « un faux cadre est pire que pas de cadre » : un repère n'est montré que pour une ligne AFFICHÉE et lue (jamais une ligne ajoutée à la main), et un repère ambigu (deux cadres pour le
// même élément) est ignoré. Le clic ne lit rien de plus : tout est déjà là.
// Le format d'un cadre est celui du lecteur commun (achatscommun/pdf-lecteur.js, `poserReperes`) : { page, x, y, l, h, role, libelle }, fractions de la page.
import { nomDuBloc } from './lignes-facture.js';

// « facture » (20/12/2026, migration 133) : le cadre du NUMÉRO DE LA FACTURE, un seul par facture. Décision du propriétaire du 22/12/2026 (9 h 40, remplace D14) :
// il est surligné PAR DÉFAUT tant que rien n'est choisi à droite ; dès qu'une ligne, un bon ou une rangée d'étape est choisi, SEUL ce choix est surligné. La visionneuse s'ouvre sur sa page au premier affichage.
// « bon_entier » (L11, 22/12/2026, migration 153) : le bloc d'un bon (toutes ses lignes), un cadre par page, chacun rattaché à la première ligne du bon sur sa page ; montré au clic sur le bon, À LA PLACE du petit cadre du numéro (« bl »).
// « date », « total_ht », « total_tva », « total_ttc » (CAD, 22/12/2026, migration 154) : les cadres de l'EN-TÊTE, un seul de chaque par facture, montrés au clic sur leur case de la carte « La facture ».
export const NATURES_REPERES = Object.freeze(['ligne', 'bl', 'bon_entier', 'chantier', 'facture', 'date', 'total_ht', 'total_tva', 'total_ttc']);
/** L'entrée À PART du cadre du numéro dans l'index (jamais sous la première ligne, à laquelle la base le rattache : il n'est ni le cadre de cette ligne ni celui de son bon). */
export const ENTREE_NUMERO = '#numero-de-la-facture';
const NATURES_CHAMPS = Object.freeze(['date', 'total_ht', 'total_tva', 'total_ttc']);
/** L'entrée À PART d'un cadre d'en-tête (numéro, date, totaux) dans l'index, ou null pour une autre nature. */
export const entreeEntete = (nature) => (nature === 'facture' ? ENTREE_NUMERO : NATURES_CHAMPS.includes(nature) ? `#champ-${nature}` : null);
/** Cette clé de l'index est-elle une entrée d'en-tête ? LA seule fonction qui le dit : ces entrées ne sont jamais des lignes (`etatReperes`). */
const ENTREES_ENTETE = new Set(['facture', ...NATURES_CHAMPS].map(entreeEntete));
export const estEntreeEntete = (cle) => ENTREES_ENTETE.has(cle);

/**
 * CAD : les cases cliquables de la carte « La facture », par clé `data-champ` : la nature de leur cadre, le nom du champ (corrections) et l'étiquette FIXE de la phrase (« TVA », jamais « TVA (20 %) »).
 */
export const CHAMPS_REPERABLES = Object.freeze({
  numero: Object.freeze({ nature: 'facture', champ: 'numero', etiquette: 'Numéro' }),
  date: Object.freeze({ nature: 'date', champ: 'date_facture', etiquette: 'Date' }),
  ht: Object.freeze({ nature: 'total_ht', champ: 'montant_ht', etiquette: 'Total HT' }),
  tva: Object.freeze({ nature: 'total_tva', champ: 'montant_tva', etiquette: 'TVA' }),
  ttc: Object.freeze({ nature: 'total_ttc', champ: 'montant_ttc', etiquette: 'Total TTC' }),
});

export const TEXTES_REPERES = Object.freeze({
  introuvable: 'Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.',
  scan: 'Document scanné : l\'élément ne peut pas être entouré. Saisis-le ou dépose un PDF avec du texte.',
  libelles: Object.freeze({ ligne: 'Ligne de la facture', bl: 'Numéro de BL', bon_entier: 'Bon de livraison (toutes ses lignes)', chantier: 'Chantier', facture: 'Numéro de la facture', date: 'Date de la facture', total_ht: 'Total HT', total_tva: 'TVA', total_ttc: 'Total TTC' }),
  // C7 (22/12/2026) : les lignes de la facture ne sont plus celles qui ont été lues (empreinte qui ne colle plus, ou un repère qui pointe une ligne inconnue) : aucun cadre.
  nonDisponible: 'Cadre non disponible : les lignes de cette facture ne sont plus celles qui ont été lues.',
  // CAD (22/12/2026) : les autres raisons de « – ⓘ », une seule phrase chacune, ici et nulle part ailleurs.
  eco: 'Les éco-contributions n\'ont jamais de cadre : c\'est un choix, pas un oubli.',
  sansCadres: 'Cette facture n\'a pas encore de cadres : elle a été lue avant leur création, ou ils n\'ont pas pu être posés.',
  nonCharges: 'Les cadres n\'ont pas pu être chargés. Recharge la page.',
  champ: 'Je n\'ai pas pu entourer ce champ avec certitude sur le PDF : plusieurs endroits conviennent, ou aucun.',
  voirChamp: 'Voir ce champ sur la facture',
  voirLigne: 'Voir cette ligne sur la facture',
  voirBon: 'Voir ce bon sur la facture',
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
 * Les repères rangés par ligne lue (`lignes` : les lignes de la facture, pour écarter le cadre de ligne d'une éco-contribution ; ses cadres de bon et de chantier restent) : Map(identifiant de ligne → { ligne, bl, bon_entier, chantier }) ; le cadre « bon_entier » (bon entier, un par page) est rangé sur la première ligne du bon de sa page. Deux repères pour le même couple (ligne, nature) : AUCUN des deux (ambigu = aucun cadre ; la base
 * l'interdit déjà, c'est un filet). Chaque cadre d'en-tête (numéro, date, totaux) a son entrée à part (`entreeEntete`) ; deux cadres de la même nature d'en-tête pour la même facture : aucun.
 */
export function indexerReperes(reperes, lignes = []) {
  const eco = new Set((Array.isArray(lignes) ? lignes : []).filter((l) => l?.id && estEcoContribution(l.valeur_lue_designation ?? l.designation)).map((l) => String(l.id)));
  const parLigne = new Map();
  const vus = new Set();
  const ambigus = new Set();
  for (const r of Array.isArray(reperes) ? reperes : []) {
    if (r.nature === 'ligne' && eco.has(String(r.ligne_id))) continue;   // un cadre déjà rangé pour une éco-contribution n'est plus montré (rien n'est modifié en base)
    const entree = entreeEntete(r.nature) ?? r.ligne_id;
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

/**
 * C7 (22/12/2026) : peut-on se servir des cadres des LIGNES de cette facture ? Règle de fond : « Notre logiciel ne fait pas de suppositions » ; « un faux cadre est pire que pas de cadre ».
 * Les cadres sont rangés par IDENTIFIANT de ligne (jamais par position) : le cadre d'une ligne n'est montré que si son repère pointe l'identifiant même de cette ligne lue ; si un seul repère
 * de la facture pointe un identifiant inconnu, aucun cadre de la facture n'est montré. Rien n'est deviné par la position, le texte ou le montant.
 * `extraction` : celle de la facture ; `lignes` : les lignes affichées (`toutesLignes`) ; `index` : le résultat de `indexerReperes` (ou null : lecture des repères en échec).
 * Rend un état nommé (fonction pure, ne lève jamais) :
 *  - 'colle' : l'empreinte `lignes_lues` existe et colle (`lectureQuiColle`) : comme avant C7 ;
 *  - 'aucun_repere' : aucun cadre de LIGNE rangé (les cadres d'en-tête ne comptent pas) : le clic dit pourquoi (CAD) ;
 *  - 'lecture_changee' : l'empreinte existe mais ne colle plus : aucun cadre de ligne, le clic dit pourquoi ;
 *  - 'sans_empreinte_prouve' : pas d'empreinte, et CHAQUE repère (hors en-tête : numéro, date, totaux) pointe une ligne lue affichée (pas ajoutée à la main ; une ligne vidée compte) : les cadres sont montrés ;
 *  - 'incoherent' : pas d'empreinte, et au moins un repère pointe un identifiant absent des lignes lues affichées : aucun cadre de LIGNE, le clic dit pourquoi (les cadres d'en-tête restent).
 * `lectureColle` : le résultat de `lectureQuiColle(extraction, lignes) !== null` (calculé par l'appelant : la fonction des bons reste à un seul endroit, lignes-facture.js).
 */
export const ETATS_REPERES = Object.freeze(['colle', 'aucun_repere', 'lecture_changee', 'sans_empreinte_prouve', 'incoherent']);
export function etatReperes(extraction, lignes, index, lectureColle) {
  try {
    if (lectureColle === true) return 'colle';
    const entrees = index instanceof Map ? [...index.entries()].filter(([cle]) => !estEntreeEntete(cle)) : [];
    if (!entrees.some(([, e]) => e && e.ligne)) return 'aucun_repere';
    const empreinte = extraction && typeof extraction === 'object' ? extraction.lignes_lues : undefined;
    if (empreinte !== undefined && empreinte !== null) return 'lecture_changee';
    // Une ligne VIDÉE par une personne (`ligne_vide`) garde son identifiant et son repère : elle compte comme connue ici (elle reste non cliquable, `rangeeReperable`).
    const lues = new Set((Array.isArray(lignes) ? lignes : []).filter((l) => l && l.id && !l.ajoutee_a_la_main).map((l) => String(l.id)));
    return entrees.every(([cle]) => lues.has(String(cle))) ? 'sans_empreinte_prouve' : 'incoherent';
  } catch {
    return 'aucun_repere';
  }
}
/** C7 puis CAD : les rangées LUES sont-elles cliquables ? Oui dans tous les états connus : le cadre est montré, ou le clic dit pourquoi il n'y en a pas (CAD : aussi sur une facture sans aucun cadre). */
export const rangeesCliquables = (etat) => ETATS_REPERES.includes(etat);
/** C7 : les cadres des lignes peuvent-ils être montrés ? */
export const cadresDeLignesPermis = (etat) => etat === 'colle' || etat === 'sans_empreinte_prouve';

/** Le cadre d'une ligne ([] s'il n'y en a pas). `index` : le résultat de `indexerReperes`, ou null (lecture manquante : aucun cadre). */
export const cadresDeLigne = (index, ligneId) => { const r = ligneId ? index?.get(String(ligneId))?.ligne : null; return r ? [cadre(r)] : []; };

/**
 * Les cadres d'un bon, rattachés à sa première ligne (un seul par nature). Décision du propriétaire du 22/12/2026 : quand le bon ENTIER est rangé (L11, nature « bon_entier »), on montre le bon entier
 * et le chantier, SANS le petit cadre du numéro (« bl », déjà dans le bloc ; il reste rangé en base). REPLI, sans « bon_entier » sur la première ligne (autres fournisseurs, factures déjà en base,
 * base sans la migration 153) : le numéro de BL puis le chantier, comme avant. Le bon vient en PREMIER : la page du premier cadre est celle que le lecteur ouvre ou garde (le chantier peut être imprimé
 * une page plus haut). Le bon entier : le morceau rattaché à la première ligne, puis ceux des pages suivantes, rattachés chacun à la première ligne du bon sur sa page (`autresLignesIds` : les identifiants des autres lignes affichées du bon,
 * dans l'ordre ; voir `autresLignesDuBon`). Sans `autresLignesIds` : seulement le morceau de la première page. Une nature inconnue n'est jamais lue (`reperesLus`).
 */
export function cadresDeBon(index, premiereLigneId, autresLignesIds = []) {
  const e = premiereLigneId ? index?.get(String(premiereLigneId)) : null;
  if (!e) return [];
  const suite = (Array.isArray(autresLignesIds) ? autresLignesIds : []).filter((id) => id && String(id) !== String(premiereLigneId)).map((id) => index?.get(String(id))?.bon_entier);
  return [e.bon_entier ?? e.bl, e.chantier, ...suite].filter(Boolean).map(cadre);
}

/** L11 : les identifiants des AUTRES lignes affichées et lues d'un bon (positions `premiere_ligne` + 1 à `derniere_ligne`), dans l'ordre ; jamais une ligne ajoutée à la main. */
export function autresLignesDuBon(lignes, bon) {
  if (!Array.isArray(lignes) || !bon) return [];
  const p = Number(bon.premiere_ligne), q = Number(bon.derniere_ligne);
  if (!Number.isInteger(p) || !Number.isInteger(q)) return [];
  return lignes.filter((l) => l?.id && !l.ajoutee_a_la_main && Number(l.position) > p && Number(l.position) <= q).sort((a, b) => Number(a.position) - Number(b.position)).map((l) => String(l.id));
}

/** Le cadre du numéro de la facture ([] s'il n'y en a pas : facture pas encore reprise, base sans 133, numéro introuvable ; rien à dire à l'écran, aucun message). */
export const cadreDuNumero = (index) => { const r = index?.get(ENTREE_NUMERO)?.facture; return r ? [cadre(r)] : []; };

/** CAD : le cadre d'une case de l'en-tête (`cle` : `CHAMPS_REPERABLES`), ou []. Jamais soumis à `cadresDeLignesPermis` : il n'est attaché à aucune ligne. */
export const cadresDeChamp = (index, cle) => { const nature = CHAMPS_REPERABLES[cle]?.nature; const r = nature ? index?.get(entreeEntete(nature))?.[nature] : null; return r ? [cadre(r)] : []; };

/** CAD : l'index a été LU et ne porte aucun cadre de ligne (facture lue avant les cadres, ou cadres jamais posés). */
export const sansCadreDeLigne = (index) => index instanceof Map && ![...index.values()].some((e) => e?.ligne);

/**
 * Ce que le lecteur reçoit : { liste, ouvrir, page }. Décision du propriétaire du 22/12/2026 (9 h 40) : `liste` = les cadres du choix (ligne ou bon) et seulement eux ; RIEN de choisi :
 * le cadre du numéro de la facture, surligné par défaut (aucun s'il n'a pas de cadre en base). `ouvrir` : le lecteur va aux cadres du choix ; sans choix, au PREMIER affichage de la facture
 * seulement, il ouvre la `page` du numéro (relevé de plusieurs factures) ; ensuite (choix retiré, page redessinée) il reste où la personne l'a laissé. Un choix SANS cadre ne déplace pas
 * le lecteur et ne surligne rien (comme avant).
 */
export function cadresAPoser(index, cadresDuChoix, aUnChoix, premierAffichage = true) {
  const choix = Array.isArray(cadresDuChoix) ? cadresDuChoix : [];
  const page = !aUnChoix && premierAffichage === true ? cadreDuNumero(index)[0]?.page ?? null : null;
  return { liste: aUnChoix ? choix : cadreDuNumero(index), ouvrir: choix.length > 0 || (!aUnChoix && premierAffichage === true), page };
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
 * Le statut d'un clic : 'trouve' (au moins un cadre), sinon la RAISON de son absence, une par bulle (`bulleReperes`).
 * `etat` (`etatReperes`) : 'incoherent' ou 'lecture_changee' donne 'non_disponible' (lignes et bons seulement). `quoi` (CAD) : { champ (une case de l'en-tête), eco (ligne d'éco-contribution),
 * valeurAbsente (la case montre déjà « – »), nonCharges (la lecture des cadres a échoué), sansCadres (`sansCadreDeLigne`) }. De la raison la plus sûre à la plus générale ; « scan » seulement si l'extraction
 * note `format: 'pdf_scanne'` (la lecture ne le note pas aujourd'hui).
 */
export function statutReperes(cadres, extraction, etat, quoi = {}) {
  if (Array.isArray(cadres) && cadres.length) return 'trouve';
  if (quoi.eco) return 'eco';
  if (quoi.valeurAbsente) return 'valeur_absente';
  if (quoi.nonCharges) return 'non_charges';
  if (!quoi.champ && (etat === 'incoherent' || etat === 'lecture_changee')) return 'non_disponible';
  if (extraction?.format === 'pdf_scanne') return 'scan';
  if (quoi.champ) return 'champ_sans_cadre';
  return quoi.sansCadres || etat === 'aucun_repere' ? 'sans_cadres' : 'introuvable';
}

const BULLES = Object.freeze({ eco: TEXTES_REPERES.eco, non_charges: TEXTES_REPERES.nonCharges, non_disponible: TEXTES_REPERES.nonDisponible, scan: TEXTES_REPERES.scan,
  champ_sans_cadre: TEXTES_REPERES.champ, sans_cadres: TEXTES_REPERES.sansCadres, introuvable: TEXTES_REPERES.introuvable });
/** La bulle du ⓘ (dit pourquoi il n'y a pas de cadre), ou null quand le cadre est posé. `bulleDeLaCase` : la raison que la case « – ⓘ » donne déjà (jamais une seconde raison inventée). */
export const bulleReperes = (statut, bulleDeLaCase = null) => (statut === 'valeur_absente' ? bulleDeLaCase ?? TEXTES_REPERES.champ : BULLES[statut] ?? null);

/** L'étiquette courte d'une ligne (« Ligne 3 ») et d'un bon (« BL n° … » ; un retour de marchandise : « Retour n° … »). Jamais de texte lu sur le PDF autre que le numéro du bon déjà affiché. */
export const etiquetteLigne = (ligne) => `Ligne ${ligne.position}`;
// Une livraison sans numéro imprimé (type « LIV ») : « Livraison du jj/mm », comme son titre dans « Les lignes » (lignes-facture.js, `titreBon`), jamais le numéro fabriqué.
// Un bloc de facture d'intérim (type « INT ») : « NOM PRÉNOM · semaine AAAA.SS », comme son titre sans le chantier.
export const etiquetteBon = (bon) => {
  if (bon.type === 'INT') return nomDuBloc(bon);
  if (bon.type !== 'LIV') return `${bon.type === 'AV' ? 'Retour' : 'BL'} n° ${bon.numero}`;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(bon.date ?? ''));
  return m ? `Livraison du ${m[2]}/${m[1]}` : 'Livraison';
};

/**
 * La phrase d'un choix : « Ligne 3 : cadre posé sur la facture. » ; sans cadre « Ligne 3 : », que l'écran fait suivre du composant commun « – ⓘ » (`valeurManquante`).
 * `valeurLue` (CAD) : case corrigée à la main : le cadre montre où la valeur a été LUE, la phrase le dit.
 */
export const phraseReperes = (etiquette, statut, { valeurLue = false } = {}) => (statut === 'trouve' ? `${etiquette} : cadre posé sur ${valeurLue ? 'la valeur lue sur la facture' : 'la facture'}.` : `${etiquette} :`);
