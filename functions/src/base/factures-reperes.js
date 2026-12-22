// Module Achats (factures), PR 12c-1 : les REPÈRES de la lecture des factures (où est écrite chaque ligne lue, chaque numéro de bon de livraison, la ligne du chantier), notés À LA LECTURE
// dans la MÊME transaction que les lignes, en UN appel par facture. Table `factures_reperes` (migration 127) : jamais de texte du PDF, jamais de montant.
// Le code marche SANS la migration : avant d'écrire, il demande à la base si la table existe (réponse jamais gardée) ; absente = aucun repère, aucune erreur.
// Un repère est un confort : une erreur d'écriture des repères n'annule JAMAIS la lecture d'une facture (point de reprise : on revient avant l'appel, la lecture reste).
import { repererFacture } from './lecture-factures/reperes.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';

/** Le plafond de la fonction de la base (une liste plus longue y est refusée). */
export const REPERES_FACTURES_MAX = 5000;

export const SQL_REPERES = Object.freeze({
  installee: "select to_regclass('public.factures_reperes') is not null as installe",
  point_reprise: 'savepoint reperes_factures',
  liberer_point: 'release savepoint reperes_factures',
  retour_point: 'rollback to savepoint reperes_factures',
  noter: 'select public.factures_noter_reperes($1::uuid, $2::jsonb, $3::boolean) as r',
  // Les positions des éco-contributions de la facture ($2 = MOTIF_ECO) : leur cadre de ligne n'est jamais rangé.
  // La base connaît-elle la nature « facture » (le cadre du numéro de la facture, migration 133) ? Sans elle, la fonction de la base refuserait TOUT l'appel.
  nature_facture: "select 'facture' = any (public.liste_factures_natures_reperes()) as connue",
  positions_eco: 'select d."position"::int as "position" from public.lignes_facture_detail d where d.facture_id = $1::uuid and not d.ajoutee_a_la_main and d.valeur_lue_designation ~* $2::text',
});

/** La nature du cadre du numéro de la facture (migration 133). Elle ne compte jamais dans « la facture a des repères » : les passages et le garde-fou l'ignorent. */
export const NATURE_FACTURE = 'facture';
/** Les cadres hors numéro de facture : ce qui dit si une facture est « repérée ». */
export const sansCadreDeNumero = (liste) => (Array.isArray(liste) ? liste.filter((c) => c?.nature !== NATURE_FACTURE) : []);

/** La table des repères existe-t-elle ? (une requête, jamais gardée en mémoire). */
export async function facturesReperesInstalles(cx) {
  return (await cx.interroger(SQL_REPERES.installee, [])).rows[0]?.installe === true;
}

/**
 * Note les repères d'UNE facture en un seul appel. Rend { notes, archives } (+ `absente`, `trop` ou `erreur`). `strict` (rattrapage) : une erreur remonte ; sinon une erreur est rattrapée au point de reprise.
 * LE point commun de toutes les voies (lecture neuve, relectures, rattrapage d'une facture, lot ; code comme IA) : le cadre de nature « ligne » d'une éco-contribution est retiré ICI, juste avant l'écriture
 * (le repérage, lui, connaît toujours la ligne : elle sert à reconnaître les rangées). Les cadres de bon et de chantier restent, même si la première ligne du bon est une éco-contribution.
 * Le cadre du NUMÉRO de la facture (nature « facture ») reste aussi, même rattaché à une éco-contribution ; mais sur une base SANS la migration 133 il est retiré ICI, dans le point de reprise,
 * avant l'appel (la fonction de la base refuserait toute la liste et ferait perdre les autres cadres).
 * `remplacer` : archive d'abord tous les repères actifs de la facture (lignes remplacées, relecture à fond, rattrapage « refaire »). Rien n'est demandé à la base si la liste est vide et que rien n'est à remplacer.
 */
export async function noterReperesFacture(cx, factureId, liste, { remplacer = false, strict = false } = {}) {
  if (!liste.length && !remplacer) return { notes: 0, archives: 0 };
  if (liste.length > REPERES_FACTURES_MAX) {
    if (strict) throw Object.assign(new Error('reperes_invalides'), { statut: 400, code: 'reperes_invalides' });
    return { notes: 0, archives: 0, trop: true };
  }
  if (!(await facturesReperesInstalles(cx))) return { notes: 0, archives: 0, absente: true };
  const ecrire = async () => {
    let aRanger = liste;
    if (liste.some((c) => c?.nature === 'ligne')) {
      const eco = new Set(((await cx.interroger(SQL_REPERES.positions_eco, [factureId, MOTIF_ECO]))?.rows ?? []).map((x) => Number(x.position)));
      if (eco.size) aRanger = liste.filter((c) => !(c?.nature === 'ligne' && eco.has(Number(c.position))));
    }
    if (aRanger.some((c) => c?.nature === NATURE_FACTURE) && (await cx.interroger(SQL_REPERES.nature_facture, []))?.rows?.[0]?.connue !== true) aRanger = aRanger.filter((c) => c?.nature !== NATURE_FACTURE);
    if (!aRanger.length && !remplacer) return { notes: 0, archives: 0 };
    const r = (await cx.interroger(SQL_REPERES.noter, [factureId, JSON.stringify(aRanger), remplacer === true])).rows[0]?.r;
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    return { notes: Number(o?.notes) || 0, archives: Number(o?.archives) || 0 };
  };
  if (strict) return ecrire();
  await cx.interroger(SQL_REPERES.point_reprise, []);
  try {
    const sortie = await ecrire();
    await cx.interroger(SQL_REPERES.liberer_point, []);
    return sortie;
  } catch {
    await cx.interroger(SQL_REPERES.retour_point, []);
    return { notes: 0, archives: 0, erreur: true };
  }
}

/**
 * Les repères d'une facture JUSTE LUE : `lu.pages_positionnees` (le PDF lu avec positions, la même lecture que le texte), `lignes` (celles qui viennent d'être écrites, dans l'ordre : position = rang + 1),
 * `extraction` (celle du scan : `bons`, `lignes_lues`), `autresNumeros` (facultatif : les numéros des autres factures du même fichier, voir `autresNumerosDuFichier`). Sans pages (PDF de plus de 80 pages, trop long, scanné sans texte, absent) : aucun repère. Les lignes lues ne portent jamais de correction : leur valeur est la valeur lue.
 */
export function reperesDeLaLecture({ pages, lignes, extraction, autresNumeros = [] }) {
  if (!Array.isArray(pages) || !Array.isArray(lignes) || !lignes.length) return [];
  try {
    return repererFacture({
      pages,
      lignes: lignes.map((l, i) => ({ position: i + 1, reference_fournisseur: l.reference_fournisseur ?? null, designation: l.designation ?? null, quantite: l.quantite ?? null, montant_ht: l.montant_ht ?? null, taux_tva: l.taux_tva ?? null })),
      bons: extraction?.bons ?? [],
      extraction,
      autresNumeros,
    });
  } catch { return []; }   // une règle qui plante ne perd jamais une lecture
}

/** Les lignes lues ACTIVES d'une facture, avec la valeur LUE (jamais la valeur corrigée) : pour refaire les repères d'une facture déjà lue. */
export const SQL_LIGNES_POUR_REPERES = 'select d."position"::int as "position", d.valeur_lue_reference_fournisseur as reference_fournisseur, d.valeur_lue_designation as designation, '
  + 'd.valeur_lue_quantite::float8 as quantite, d.valeur_lue_montant_ht::float8 as montant_ht, d.valeur_lue_taux_tva::float8 as taux_tva, d.ajoutee_a_la_main from public.lignes_facture_detail d where d.facture_id = $1::uuid order by d."position"';

/** Les numéros des AUTRES factures rangées dans le même fichier (un relevé de plusieurs factures) : ils bornent la zone de la facture dans le PDF (`repererFacture`, paramètre `autresNumeros`). Lecture seule. */
export const SQL_AUTRES_NUMEROS = 'select f.numero from public.factures f where f.fichier_path = $1 and f.id <> $2::uuid and f.numero is not null';
/**
 * Lit ces numéros DANS la transaction de l'appelant, sous un point de reprise : une lecture en panne ne casse jamais la transaction ni la lecture de la facture ; elle rend [] (comportement d'avant).
 * Au plus 200 numéros (un relevé n'en porte jamais autant).
 */
export async function autresNumerosDuFichier(cx, fichierPath, factureId) {
  if (typeof fichierPath !== 'string' || !fichierPath.trim() || typeof factureId !== 'string' || !factureId) return [];
  let point = false;
  try {
    await cx.interroger('savepoint autres_numeros');
    point = true;
    const rows = (await cx.interroger(SQL_AUTRES_NUMEROS, [fichierPath, factureId]))?.rows ?? [];
    await cx.interroger('release savepoint autres_numeros');
    return rows.map((r) => r?.numero).filter((n) => typeof n === 'string' && n.trim()).slice(0, 200);
  } catch {
    if (point) { try { await cx.interroger('rollback to savepoint autres_numeros'); await cx.interroger('release savepoint autres_numeros'); } catch { /* rien de plus */ } }
    return [];
  }
}
