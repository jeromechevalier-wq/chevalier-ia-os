// Module Achats (factures), 23/12/2026 : les CADRES JAUNES DES SCANS, en lot, sur ordre, par une commande du Mac (outils/base/cadres-scans-lot.mjs). Accord écrit du propriétaire du même jour :
// des cadres sur toutes les factures non rejetées, scans compris, avec l'IA, « ajouts seulement, aucun cadre retiré », 20 € d'IA au plus pour les lignes et les cadres des deux espaces.
// Pourquoi à côté du rattrapage de l'écran (factures-reperes-lot.js) : celui-ci ne reprend jamais une facture qui a déjà un cadre, ni une facture déjà passée, et la base n'accepte ses passages
// que de l'écran (130). Ici, aucun passage : ce qui compte est l'état VRAI de la facture. Une facture est à faire tant qu'une de ses lignes lues à montant n'a pas de cadre.
// Pour UNE facture : (1) lecture seule ; (2) le fichier est-il un scan ? (3) l'OCR du serveur, gratuit ; (4) s'il manque encore des lignes, UN appel au modèle de vision, qui pose les rangées ;
// le CODE choisit, comme à l'écran (mêmes fonctions, ocr.js) ; (5) on range SEULEMENT les cadres dont la place (nature + position de ligne) est vide. Un cadre existant ne bouge jamais.
// Argent : le coût de chaque appel est rangé dans `couts_ia` aussitôt, avant toute autre écriture et avant l'appel suivant ; la dépense de l'espace est relue avant CHAQUE appel.
// Trois temps : compter (gratuit) ; essai (payant, aucun cadre rangé, le rapport garde les places) ; pour de bon (range l'essai sans le repayer si la facture n'a pas changé, paie le reste).
// Le rapport du pour de bon a le format de « refaire les cadres » : `refaire-cadres-lot.mjs --defaire <rapport>` remet tout comme avant.
// 23/12/2026 : `lignesSeulement` = seuls les cadres des lignes du tableau sont rendus et rangés (ni numéro, ni date, ni totaux, ni bon, ni chantier). Et le numéro cherché est celui EN VIGUEUR :
// corrigé, c'est le numéro corrigé ; introuvable ou douteux, aucun cadre du numéro (même règle que « refaire les cadres »).
// Rien de propre à un espace ; le rapport ne porte que des identifiants, des mots, des nombres et des places de cadres.
import { createHash, randomUUID } from 'node:crypto';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { LIGNES_IA_MAX } from './lecture-factures/reperes-ia.js';
import { marqueAppelPermise } from './cadres-scans-marques.js';
import { pagesParOCR, cadresDuScan, confirmerEnTete, NATURES_SERREES, lignesAReperer, lireRangeesParIA, PAGES_RANGEES_MAX, PAGES_OCR_MAX } from './lecture-factures/ocr.js';
import { jumellesDouteuses, rangeeDuCalcul } from './lecture-factures/ocr-rangees.js';
import { genreDuFichier, SQL_REPERES_LOT } from './factures-reperes-lot.js';
import { SQL_FACTURE_ET_SCAN, SQL_MOTEUR } from './factures-reperes-rattrapage.js';
import { SQL_LIGNES_POUR_REPERES, SQL_AUTRES_NUMEROS, facturesReperesInstalles, noterReperesFacture, naturesConnues, natureRangeable } from './factures-reperes.js';
import { ROBOT_REFAIRE, NATURES_CADRES, SQL_CADRES_ACTIFS, SQL_ETAT, SQL_VERROU, SQL_JOURNAL, voieEcriture, PAR_OU_DEMANDE, defaireCadresFacture, numeroCorrige, avecNumeroCorrige } from './factures-reperes-refaire.js';
import { lireFichierFacture } from './reserve-factures.js';

/** Plafond d'IA TOTAL de ce travail dans la base (workflow `reperes-factures`, écran et lancements précédents compris). Le lancement doit donner le sien (--plafond-eur) : le total accordé (20 €) se partage entre les espaces et avec la relecture des lignes. */
export const PLAFOND_CADRES_MAX_EUR = 10;
/** Un appel mesuré le 22/12/2026 coûte en moyenne 0,023 € (de 0,01 à 0,05). L'estimation part de là, jamais des coûts rangés par une ancienne méthode. */
export const COUT_MESURE_EUR = 0.023;
/** Un appel dont le coût est inconnu (délai dépassé, réponse sans prix) compte pour ce prix ; c'est aussi la marge gardée avant chaque appel. */
export const COUT_PRUDENT_EUR = 0.06;
export const APPELS_DEFAUT = 1000;
export const ESSAI_NOMBRE = 10;
export const LOT_CADRES_MAX = 2000;
export const ERREURS_IA_MAX = 3;
/** Sur le Mac, pas d'arrêt à 120 s : l'OCR a le temps de lire toutes les pages. */
export const BUDGET_OCR_MAC_MS = 300_000;
export const MODES_CADRES = Object.freeze(['compter', 'essai', 'pour_de_bon']);
export const QUOI_ESSAI = 'cadres des scans';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Les factures à faire ($1 = motif des éco-contributions) : un fichier, non rejetée, non archivée (personne ne la voit : aucun appel payé pour elle), et au moins une ligne lue à montant sans cadre actif. Ordre stable qui mélange les fournisseurs (l'essai est varié). */
export const SQL_A_ENCADRER = 'select f.id::text as id from public.factures f where f.fichier_path is not null and f.statut::text <> \'refusee\' and f.archivee_le is null and exists (select 1 from public.lignes_facture_detail d '
  + 'where d.facture_id = f.id and not d.ajoutee_a_la_main and d.valeur_lue_montant_ht <> 0 and (d.valeur_lue_designation is null or d.valeur_lue_designation !~* $1::text) '
  + 'and not exists (select 1 from public.factures_reperes r where r.ligne_id = d.id and r.nature = \'ligne\' and r.archive_le is null)) order by md5(f.id::text), f.id';
/** La dépense de l'espace DEPUIS LE DÉBUT, pour la commande du Mac (`--plafond-eur`) ; la réception, elle, compte par mois (SQL_DEPENSE_DU_MOIS, cadres-scans-reception.js) ($1 = le prix d'un appel au coût inconnu). Le rôle de lecture ne lit que `workflow` et `cout_eur` (089). */
export const SQL_DEPENSE_CADRES = 'select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = \'reperes-factures\'';

const RE_ECO = new RegExp(MOTIF_ECO, 'i');
const cle = (c) => `${c.nature}|${Number(c.position)}`;
const r6 = (v) => Math.round(Number(v) * 1e6) / 1e6;
const forme = (c) => ({ nature: c.nature, position: Number(c.position), page: Number(c.page), x: r6(c.x), y: r6(c.y), largeur: r6(c.largeur), hauteur: r6(c.hauteur) });
/** L'empreinte de ce dont dépendent les cadres : le fichier et les lignes lues. L'essai la garde ; une facture changée depuis est relue, jamais encadrée avec d'anciennes places. */
export const empreinteFacture = (fichier, lignes) => createHash('sha256').update(JSON.stringify([fichier, lignes.map((l) => [Number(l.position), l.reference_fournisseur ?? null, l.designation ?? null,
  l.quantite ?? null, l.prix_unitaire ?? null, l.montant_ht ?? null])])).digest('hex').slice(0, 32);
/** Les lignes qui doivent avoir un cadre : lues, à montant, hors éco-contributions (jamais de cadre, décision du propriétaire). */
const attendues = (lignes) => lignesAReperer(lignes).filter((l) => !(typeof l.designation === 'string' && RE_ECO.test(l.designation)));
const sansCadre = (lignes, cadres) => { const p = new Set(cadres.filter((c) => c.nature === 'ligne').map((c) => Number(c.position))); return attendues(lignes).filter((l) => !p.has(Number(l.position))); };
/** Seulement les places vides, une fois chacune, jamais une éco-contribution ni une nature inconnue de la base. */
export function aAjouter(proposes, actifs, lignes, connues) {
  const prises = new Set(actifs.map(cle));
  const eco = new Set(lignes.filter((l) => typeof l.designation === 'string' && RE_ECO.test(l.designation)).map((l) => Number(l.position)));
  const sortie = [];
  for (const c of proposes) {
    if (!NATURES_CADRES.includes(c?.nature) || !natureRangeable(c.nature, connues) || prises.has(cle(c)) || (c.nature === 'ligne' && eco.has(Number(c.position)))) continue;
    prises.add(cle(c));
    sortie.push(forme(c));
  }
  return sortie;
}
/** La voie routine (la porte) : elle lit le réglage de lecture de l'espace, que le rôle de lecture des factures n'a pas le droit de lire. */
export const ROUTINE = Object.freeze({ voie: 'routine', utilisateur: 'robot:routine' });
/** Les cadres peuvent-ils être posés dans cet espace ? Rend null, ou la phrase qui dit pourquoi non. Lecture seule. */
export async function raisonPasPret({ acces, config }) {
  const moteur = await acces.dansTransaction(config, ROUTINE, true, async (cx) => (await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur);
  if (moteur !== 'notre_code') return 'La lecture des factures de cet espace n\'est pas faite par notre code.';
  return (await acces.dansTransaction(config, ROBOT_REFAIRE, true, facturesReperesInstalles)) ? null : 'Les cadres ne sont pas installés dans cet espace.';
}
class Arret extends Error { constructor(mot) { super(mot); this.mot = mot; } }

/** L'état d'UNE facture, en lecture seule. */
async function lireFacture({ acces, config, factureId }) {
  return acces.dansTransaction(config, ROBOT_REFAIRE, true, async (cx) => {
    const scan = (await cx.interroger(SQL_FACTURE_ET_SCAN, [factureId])).rows[0];
    if (!scan) return { mot: 'introuvable' };
    if ((await cx.interroger(SQL_ETAT, [factureId])).rows[0]?.statut === 'refusee') return { mot: 'rejetee' };
    if (!scan.fichier_path) return { mot: 'sans_pdf' };
    const lignes = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [factureId])).rows.filter((l) => !l.ajoutee_a_la_main);
    if (!lignes.length) return { mot: 'sans_lignes' };
    const actifs = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows.filter((c) => c.ligne_active !== false);
    const connues = new Set((await naturesConnues(cx)) ?? []);
    // Une lecture en panne lève : poser des cadres sans savoir qu'un relevé porte plusieurs factures en poserait de faux.
    const autresNumeros = (await cx.interroger(SQL_AUTRES_NUMEROS, [scan.fichier_path, factureId])).rows.map((x) => x?.numero).filter((x) => typeof x === 'string' && x.trim()).slice(0, 200);
    const corrige = await numeroCorrige(cx, factureId);   // en panne : lève, comme les autres numéros
    return { scan, lignes, actifs, connues, autresNumeros, corrige, empreinte: empreinteFacture(scan.fichier_path, lignes) };
  });
}

/** Range les cadres d'une facture : sous son verrou, si ni le fichier ni les lignes n'ont changé, dans les seules places encore vides ; une ligne de journal. */
async function ranger({ acces, config, factureId, cadres, empreinte, corrige, lignesSeulement, qui, lot, ia, parOu }) {
  const voie = parOu === PAR_OU_RECEPTION ? ROBOT_REFAIRE : voieEcriture(qui);   // à la réception, personne n'a lancé : le robot de la lecture
  return acces.dansTransaction(config, voie, false, async (cx) => {
    await cx.interroger(SQL_VERROU, [factureId]);
    const scan = (await cx.interroger(SQL_FACTURE_ET_SCAN, [factureId])).rows[0];
    const lignes = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [factureId])).rows.filter((l) => !l.ajoutee_a_la_main);
    if (empreinteFacture(scan?.fichier_path, lignes) !== empreinte) throw new Arret('facture_changee');
    if ((await numeroCorrige(cx, factureId)) !== corrige) throw new Arret('facture_changee');
    if ((await cx.interroger(SQL_ETAT, [factureId])).rows[0]?.statut === 'refusee') throw new Arret('rejetee');
    const avant = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
    const vivants = avant.filter((c) => c.ligne_active !== false);
    const liste = aAjouter(cadres, vivants, lignes, new Set((await naturesConnues(cx)) ?? []));
    if (!liste.length) return { poses: [], archives_ids: [], sans_cadre: sansCadre(lignes, vivants).length };
    await noterReperesFacture(cx, factureId, liste, { remplacer: false, strict: true });
    const apres = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
    const la = new Set(apres.map((c) => c.id)); const etait = new Set(avant.map((c) => c.id));
    // « Aucun cadre retiré » : seul un cadre dont la LIGNE a été remplacée (déjà invisible) peut être archivé par la base. Sinon, tout est annulé.
    if (vivants.some((c) => !la.has(c.id))) throw new Error('cadre_perdu');
    const poses = apres.map((c) => c.id).filter((id) => !etait.has(id)).sort();
    const archives = avant.map((c) => c.id).filter((id) => !la.has(id)).sort();
    const manque = sansCadre(lignes, apres.filter((c) => c.ligne_active !== false)).length;
    await cx.interroger(SQL_JOURNAL, [factureId, voie.utilisateur, JSON.stringify({ actifs_ids: [...etait].sort() }),
      JSON.stringify({ quoi: 'cadres refaits', methode: 'scan', ia: ia === true, lance_par: voie.utilisateur, demandee_par_ou: parOu, niveau: 'ajouter', ...(lignesSeulement ? { lignes_seulement: true } : {}), lot, poses, archives_ids: archives, lignes_sans_cadre: manque })]);
    return { poses, archives_ids: archives, sans_cadre: manque };
  });
}

/** « Par où » quand personne n'a demandé : la routine de la réception (cadres-scans-reception.js). */
export const PAR_OU_RECEPTION = 'reception';
/** La ligne de coût d'un appel (rôle de lecture). Déjà rangée (23505) : rien de plus. Toute autre panne remonte : le lot s'arrête. */
export async function noterCoutCadres({ acces, config, factureId, nbLignes, appel = {}, source, sql = SQL_REPERES_LOT.cout_ia }) {
  try {
    await acces.dansTransaction(config, ROBOT_REFAIRE, false, (cx) => cx.interroger(sql, [factureId, nbLignes, appel.modele ?? null, appel.jetons_entree ?? null, appel.jetons_sortie ?? null, source,
      appel.cout_eur ?? null, appel.taux_usd_eur ?? null, appel.date_taux ?? null, appel.id ?? `reperes/${randomUUID()}`]));
  } catch (e) { if (e?.code !== '23505') throw e; }
}

/**
 * UNE facture. Rend { lecture (mot), lignes, sans_cadre_avant, sans_cadre, appels, cadres? , empreinte?, poses?, archives_ids?, ia? }. Mots : `rien_a_faire`, `a_faire` (compter), `essai`, `rangee`,
 * `rien_trouve`, `facture_changee`, `ia_en_panne`, `ocr_en_panne`, `pas_un_scan`, `image`, `illisible`, `sans_pdf`, `sans_lignes`, `rejetee`, `introuvable`.
 * `lignesSeulement` : seuls les cadres de nature « ligne » (l'essai et le pour de bon). `numero_corrige` : le numéro de la facture a été corrigé, c'est lui qui est cherché.
 * `permis()` : appelé juste avant l'appel payant (plafond, nombre d'appels) ; rend un mot d'arrêt ou null. `essai` : la ligne de cette facture dans le rapport de l'essai.
 * T56 (23/12/2026) : `marques` (cadres-scans-marques.js) garde, par CONTENU de fichier, la trace de l'appel payant et les rangées rendues : un fichier déjà payé ressert sans rien repayer ; un appel dont
 * l'issue est inconnue ne se refait que si `reprendrePerdus` (ordre d'une personne). `garderOCR` : quand l'appel n'a pas lieu, les cadres gratuits de l'OCR sont rangés quand même (l'arrêt est rendu à côté).
 */
export async function encadrerScan({ acces, config, stockage, factureId, mode, qui, lot, client, permis, source, essai: essaiRecu = null, lignesSeulement = false, lireOCR = pagesParOCR, trier = genreDuFichier, maintenant = Date.now,
  marques = null, reprendrePerdus = false, garderOCR = false, parOu = PAR_OU_DEMANDE.script, noterCout = noterCoutCadres, budgetOcrMs = BUDGET_OCR_MAC_MS }) {
  if (!MODES_CADRES.includes(mode)) throw new TypeError('encadrerScan : mode inconnu');
  const voulus = (liste) => (lignesSeulement ? liste.filter((c) => c.nature === 'ligne') : liste);
  const essai = essaiRecu && { ...essaiRecu, cadres: voulus(essaiRecu.cadres) };
  const f = await lireFacture({ acces, config, factureId });
  if (f.mot) return { lecture: f.mot, appels: 0 };
  const manqueAvant = sansCadre(f.lignes, f.actifs).length;
  const base = { lignes: attendues(f.lignes).length, sans_cadre_avant: manqueAvant, sans_cadre: manqueAvant, appels: 0, ...(lignesSeulement ? { lignes_seulement: true } : {}), ...(f.corrige === null ? {} : { numero_corrige: true }) };
  if (!manqueAvant) return { ...base, lecture: 'rien_a_faire' };
  const finir = async (trouves, plus) => {
    const cadres = voulus(trouves);
    if (mode === 'essai') return { ...base, ...plus, lecture: cadres.length ? 'essai' : (plus.panne ?? 'rien_trouve'), sans_cadre: sansCadre(f.lignes, [...f.actifs, ...cadres]).length, cadres, empreinte: f.empreinte };
    if (!cadres.length) return { ...base, ...plus, lecture: plus.panne ?? 'rien_trouve' };
    try {
      const r = await ranger({ acces, config, factureId, cadres, empreinte: f.empreinte, corrige: f.corrige, lignesSeulement, qui, lot, ia: plus.ia, parOu });
      return { ...base, ...plus, ...r, lecture: r.poses.length ? 'rangee' : 'rien_a_faire', lot };
    } catch (e) { if (e instanceof Arret) return { ...base, ...plus, lecture: e.mot }; throw e; }
  };
  // L'essai a déjà payé (ou lu) cette facture, et rien n'a changé : ses places, sans rien repayer. Un essai d'avant le 23/12/2026 a pu échanger deux lignes jumelles : ses cadres de jumelles qui ne suivent pas
  // l'ordre des lignes sont écartés ; puis l'OCR du serveur (gratuit, jamais l'IA) complète ce qui manque, avec les règles d'aujourd'hui.
  const deLEssai = mode === 'pour_de_bon' && essai && essai.empreinte === f.empreinte;
  // Un essai d'avant ce contrôle a aussi pu poser une date, un total ou un numéro sur une autre case de la rangée de l'IA. L'essai ne dit pas d'où vient chaque cadre : dès que l'IA a servi, ceux-là attendent
  // l'OCR, qui les confirme (`confirmerEnTete`) ou non ; sans OCR, ils sont écartés. Un cadre déjà rangé n'est jamais regardé ici.
  let gardes = [];
  let aConfirmer = [];
  if (deLEssai) {
    const doute = jumellesDouteuses({ lignes: f.lignes, cadres: [...essai.cadres, ...f.actifs.map(forme)] });   // pour une même ligne, le cadre déjà rangé fait foi
    gardes = essai.cadres.filter((c) => c.nature !== 'ligne' || !doute.has(Number(c.position)));
    // Un numéro corrigé (à l'essai ou depuis) : le cadre du numéro de l'essai a pu entourer un autre numéro ; il attend lui aussi l'OCR, qui doit lire le numéro en vigueur à cet endroit.
    const incertain = (c) => (essai.ia === true && NATURES_SERREES.includes(c.nature)) || (c.nature === 'facture' && (f.corrige !== null || essai.numeroCorrige === true));
    aConfirmer = aAjouter(gardes.filter(incertain), f.actifs, f.lignes, f.connues);
    gardes = gardes.filter((c) => !incertain(c));
    if (!aConfirmer.length && !sansCadre(f.lignes, [...f.actifs, ...gardes]).length) return finir(gardes, { ia: essai.ia === true, de_l_essai: true });
  }
  const finirEssai = (cadres) => finir(cadres, { ia: essai.ia === true, de_l_essai: true });

  let fichier;
  try { fichier = await lireFichierFacture(stockage, config.bucket, f.scan.fichier_path); } catch { return deLEssai ? finirEssai(gardes) : { ...base, lecture: 'fichier_en_panne' }; }
  const octets = fichier?.contenu?.length ? new Uint8Array(fichier.contenu) : null;
  const { genre, tri } = await trier(octets);
  if (genre !== 'pdf_scanne' && deLEssai) return finirEssai(gardes);
  if (genre !== 'pdf_scanne') return { ...base, lecture: genre === 'pdf_texte' || genre === 'facturx' ? 'pas_un_scan' : genre };
  if (mode === 'compter') return { ...base, lecture: 'a_faire', ia_possible: f.lignes.length <= LIGNES_IA_MAX && tri.pages <= PAGES_RANGEES_MAX && tri.pages <= PAGES_OCR_MAX };

  const preuves = { bons: f.scan.extraction?.bons ?? [], extraction: avecNumeroCorrige(f.scan.extraction ?? null, f.corrige), autresNumeros: f.autresNumeros };
  let pages = null;
  if (tri.pages <= PAGES_OCR_MAX) { try { pages = await lireOCR(octets, { echeance: maintenant() + budgetOcrMs, maintenant }); } catch { pages = null; } }
  if (deLEssai) {
    if (!Array.isArray(pages) || pages.length !== tri.pages) return finirEssai(gardes);
    gardes = [...gardes, ...aConfirmer.map((c) => confirmerEnTete(c, { pagesOCR: pages, extraction: preuves.extraction })).filter(Boolean)];
    // Un essai d'avant ce contrôle a pu poser une ligne sur un sous-total : ses cadres repassent, jamais ceux déjà rangés.
    gardes = rangeeDuCalcul({ pages, lignes: f.lignes, cadres: gardes });
    const union = [...f.actifs.map(forme), ...aAjouter(gardes, f.actifs, f.lignes, f.connues)];
    return finirEssai(aAjouter(cadresDuScan({ pages, lignes: f.lignes, ...preuves, deja: union }), f.actifs, f.lignes, f.connues));
  }
  if (!Array.isArray(pages) || pages.length !== tri.pages) return { ...base, lecture: tri.pages > PAGES_OCR_MAX ? 'trop_de_pages' : 'ocr_en_panne' };   // jamais d'IA sans l'OCR, qui la contrôle
  // Les cadres déjà là comptent : leurs lignes et leurs rangées ne sont jamais reprises.
  const deja = f.actifs.map(forme);
  const parOCR = cadresDuScan({ pages, lignes: f.lignes, ...preuves, deja });
  const neufs = (liste) => aAjouter(liste, f.actifs, f.lignes, f.connues);
  if (!sansCadre(f.lignes, parOCR).length) return finir(neufs(parOCR), {});
  if (f.lignes.length > LIGNES_IA_MAX || tri.pages > PAGES_RANGEES_MAX) return finir(neufs(parOCR), { sans_ia: 'trop_long' });
  const sansAppel = async (mot) => (garderOCR ? { ...(await finir(neufs(parOCR), {})), arret: mot } : { ...base, lecture: 'non_traitee', arret: mot });
  // Ce fichier a-t-il déjà été payé ? Une marque illisible = aucun appel (on ne sait pas).
  let marque = null;
  if (marques) { try { marque = await marques.lire(octets); } catch { return sansAppel('marque_illisible'); } }
  let lu;
  const cout = (appel) => noterCout({ acces, config, factureId, nbLignes: f.lignes.length, appel, source });
  if (marque?.etat === 'lu') {
    lu = { pages: marque.pages, tronquee: false };
    if (marque.appel) await cout(marque.appel);   // si la base ne l'avait pas pris ; déjà rangé : rien de plus (même identifiant)
  } else {
    // Un appel coupé en plein vol a pu être payé : compté une fois au prix prudent, puis noté « perdu ».
    if (marque?.etat === 'commence' && marqueAppelPermise(marque, { maintenant }) === 'appel_perdu') {
      await cout({ id: marques.idAppel(octets, marque) });
      try { await marques.noter(octets, 'perdu'); } catch { /* reste « commencé » : recompté sous le même identifiant, donc une seule fois */ }
    }
    const nonPermis = marqueAppelPermise(marque, { reprendrePerdus, maintenant }) ?? await permis();
    if (nonPermis) return sansAppel(nonPermis);
    // La marque est posée AVANT l'appel : une fonction coupée en plein appel ne le refait jamais seule.
    let posee = null;
    if (marques) { try { posee = await marques.commencer(octets, marque); } catch { return sansAppel('marque_illisible'); } if (!posee) return sansAppel('appel_en_cours'); }
    const id = posee ? marques.idAppel(octets, posee) : `reperes/${randomUUID()}`;
    const marquer = async (etat, plus) => { if (marques) { try { await marques.noter(octets, etat, plus); } catch { /* la marque « commencé » reste : jamais repayé tout seul */ } } };
    try { lu = await lireRangeesParIA({ client, octets, nbPages: tri.pages }); } catch (e) {
      const refuse = STATUTS_REFUS.includes(e?.statut) || e?.statut === 429;
      // Un délai dépassé a pu être facturé : rangé au coût inconnu (compté au prix prudent). Un refus net (clé, crédit, limite) ne coûte rien.
      if (!refuse) await cout({ id });
      await marquer(refuse ? 'libre' : 'perdu');
      return { ...(await finir(neufs(parOCR), { panne: 'ia_en_panne' })), appels: 1, erreur_ia: true, ...(refuse ? { arret: 'ia_refusee', statut_ia: e.statut } : {}) };
    }
    const appel = { ...lu.appel, id: lu.appel?.id ?? id };
    await marquer('lu', { pages: lu.tronquee ? [] : lu.pages, appel });
    await cout(appel);   // AVANT toute écriture en base ; en panne : le lot s'arrête
  }
  let cadres = parOCR;
  if (!lu.tronquee) { try { cadres = cadresDuScan({ pages: lu.pages, lignes: f.lignes, ...preuves, deja: parOCR, controle: pages }); } catch { cadres = parOCR; } }
  return finir(neufs(cadres), { ia: true, appels: lu.appel ? 1 : 0, ...(lu.appel ? { cout_eur: lu.appel.cout_eur ?? null } : { deja_paye: true }) });
}

/**
 * Le LOT. `encadrer({ factureId, permis, essai })` = UNE facture ; `depense()` = la dépense de l'espace relue dans la base. S'arrête : plafond, appels du lancement épuisés, dépense illisible,
 * IA refusée, trois pannes d'IA de suite, erreur inattendue (un coût qui ne se range pas compris). Rien ne reprend tout seul. `scansMax` : l'essai s'arrête
 * après ce nombre de scans lus (mot « nombre »). `auFil(rapport)` : après chaque facture.
 */
export async function encadrerScansLot({ ids, mode, encadrer, depense, plafondEur, appelsMax = APPELS_DEFAUT, scansMax = Infinity, essais = new Map(), lot = null, journal = () => {}, auFil = () => {} }) {
  if (!MODES_CADRES.includes(mode)) throw new TypeError('encadrerScansLot : mode inconnu');
  if (!Array.isArray(ids) || ids.length > LOT_CADRES_MAX || ids.some((x) => !UUID.test(x))) throw new TypeError(`encadrerScansLot : ids invalides (${LOT_CADRES_MAX} au plus)`);
  if (mode !== 'compter' && !(Number(plafondEur) > 0 && Number(plafondEur) <= PLAFOND_CADRES_MAX_EUR)) throw new TypeError('encadrerScansLot : plafond invalide');
  if (!(Number.isInteger(appelsMax) && appelsMax > 0)) throw new TypeError('encadrerScansLot : nombre d\'appels invalide');
  const pourDeBon = mode === 'pour_de_bon';
  const r = { quoi: pourDeBon ? 'cadres refaits' : QUOI_ESSAI, mode, essai: !pourDeBon, niveau: 'ajouter', portee: 'scans', lot, arret: 'en_cours', lignes: [],
    totaux: { factures_vues: 0, appels: 0, cadres: 0, lignes_sans_cadre_avant: 0, lignes_sans_cadre: 0, par_mot: {} } };
  const t = r.totaux;
  const lireDepense = async () => { try { const v = await depense(); const n = typeof v === 'number' ? v : NaN; return Number.isFinite(n) && n >= 0 ? n : null; } catch { return null; } };
  const permis = async () => {
    if (t.appels >= appelsMax) return 'appels_du_lancement';
    const d = await lireDepense();
    if (d === null) return 'depense_illisible';
    return d + COUT_PRUDENT_EUR > Number(plafondEur) ? 'plafond' : null;
  };
  let pannes = 0; let scans = 0;
  for (const factureId of ids) {
    let l;
    try { l = await encadrer({ factureId, permis, essai: essais.get(factureId) ?? null }); } catch (e) {
      l = { lecture: 'erreur', code: String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40), arret: 'erreur_inattendue' };
    }
    const { arret: motArret = null, ...ligne } = l;
    const arret = motArret === 'appel_en_cours' ? null : motArret;   // un autre lancement lit ce même fichier : cette facture attend, le lot continue
    r.lignes.push({ facture_id: factureId, ...ligne });
    t.factures_vues += 1;
    t.appels += ligne.appels ?? 0;
    t.cadres += ligne.poses?.length ?? ligne.cadres?.length ?? 0;
    t.lignes_sans_cadre_avant += ligne.sans_cadre_avant ?? 0;
    t.lignes_sans_cadre += ligne.sans_cadre ?? 0;
    t.par_mot[ligne.lecture] = (t.par_mot[ligne.lecture] ?? 0) + 1;
    journal(`${factureId} ${ligne.lecture}${ligne.sans_ia ? ` (${ligne.sans_ia})` : ''}${ligne.code ? ` (${ligne.code})` : ''} : sans cadre ${ligne.sans_cadre_avant ?? '-'} -> ${ligne.sans_cadre ?? '-'}, appels ${ligne.appels ?? 0}`);
    if (ligne.erreur_ia) pannes += 1; else if (ligne.appels) pannes = 0;
    r.arret = arret ?? (pannes >= ERREURS_IA_MAX ? 'pannes_ia' : 'en_cours');
    if (r.arret !== 'en_cours') { r.reprendre_a = factureId; break; }
    if (['essai', 'rien_trouve'].includes(ligne.lecture)) scans += 1;
    if (scans >= scansMax) { r.arret = 'nombre'; break; }
    auFil(r);
  }
  if (r.arret === 'en_cours') r.arret = ids.length ? 'fin' : 'vide';
  t.non_vues = ids.length - r.lignes.length;
  t.depense_espace_eur = await lireDepense();
  if (mode === 'compter') {
    const n = r.lignes.filter((l) => l.lecture === 'a_faire' && l.ia_possible).length;
    r.estimation = { appels_au_plus: n, cout_eur_au_plus: Math.round(n * COUT_MESURE_EUR * 100) / 100 };
  }
  auFil(r);
  return r;
}

const nombreFini = (v) => typeof v === 'number' && Number.isFinite(v);
const cadreValide = (c) => c && NATURES_CADRES.includes(c.nature) && Number.isInteger(c.position) && c.position > 0 && Number.isInteger(c.page) && c.page > 0
  && ['x', 'y', 'largeur', 'hauteur'].every((k) => nombreFini(c[k]) && c[k] >= 0 && c[k] <= 1);
/** Relit le rapport d'un ESSAI : { essais: Map facture → { cadres, empreinte, ia, numeroCorrige } } ou { erreur }. Une panne d'IA n'y est pas : elle se refait. */
export function lireEssaiCadres(texte) {
  let o;
  try { o = JSON.parse(String(texte ?? '')); } catch { o = null; }
  if (!o || o.quoi !== QUOI_ESSAI || o.mode !== 'essai' || !Array.isArray(o.lignes)) return { erreur: 'Ce fichier n\'est pas le rapport d\'un ESSAI des cadres des scans : rien n\'a été lancé.' };
  const essais = new Map();
  for (const l of o.lignes) {
    if (!['essai', 'rien_trouve'].includes(l?.lecture) || l.erreur_ia) continue;
    if (!UUID.test(l.facture_id) || !/^[0-9a-f]{32}$/.test(l.empreinte) || !Array.isArray(l.cadres) || !l.cadres.every(cadreValide)) return { erreur: 'Une ligne de l\'essai est abîmée : rien n\'a été lancé.' };
    essais.set(l.facture_id, { cadres: l.cadres, empreinte: l.empreinte, ia: l.ia === true, numeroCorrige: l.numero_corrige === true });
  }
  return essais.size ? { essais } : { erreur: 'Cet essai n\'a lu aucun scan : rien n\'a été lancé.' };
}
/** Les factures d'un ancien rapport (essai ou pour de bon) qu'il ne faut pas REPAYER : l'IA les a déjà lues, ou n'y peut rien. */
export function dejaPayees(texte) {
  let o;
  try { o = JSON.parse(String(texte ?? '')); } catch { return null; }
  if (!Array.isArray(o?.lignes) || ![QUOI_ESSAI, 'cadres refaits'].includes(o.quoi)) return null;
  return o.lignes.filter((l) => UUID.test(l?.facture_id) && !l.erreur_ia && (l.ia === true || l.sans_ia || ['pas_un_scan', 'image', 'illisible', 'trop_de_pages'].includes(l.lecture))).map((l) => l.facture_id);
}

/** Les cadres posés par un ancien ESSAI de l'écran « Surligner les anciennes factures » (130), encore en place dans ses passages : une ligne par facture. */
export const SQL_ESSAI_ECRAN = "select p.facture_id::text as facture_id, p.lot::text as lot, array(select x::text from unnest(p.reperes_ids) x) as poses from public.factures_reperes_passages p "
  + "where p.etape = 'essai' and p.issue <> 'annule' and cardinality(p.reperes_ids) > 0 order by p.cree_le, p.id";
/**
 * Efface les cadres d'un ancien essai de l'écran (23/12/2026 : la carte de Réglages est retirée, le geste reste, par la commande). Même chemin que « défaire un lot » : la voie de la lecture des
 * factures, au nom de la personne, une ligne de journal par facture ; les autres cadres restent. Les passages ne sont pas touchés (la base ne les ouvre qu'à l'écran) et rien ici ne les regarde.
 * Une facture dont un cadre de l'essai n'est plus en place est laissée telle quelle (« deja_change »). `ecrire` faux : rien n'est écrit, les nombres sont annoncés.
 */
export async function effacerEssaiEcran({ acces, config, ecrire = false, qui, lot, journal = () => {}, auFil = () => {} }) {
  const lignes = (await acces.dansTransaction(config, ROUTINE, true, (cx) => cx.interroger(SQL_ESSAI_ECRAN))).rows;
  const r = { quoi: 'essai de l\'écran effacé', essai: !ecrire, lot, arret: 'en_cours', lignes: [], totaux: { factures: lignes.length, effacees: 0, cadres: 0, laissees: 0 } };
  for (const l of lignes) {
    const x = await defaireCadresFacture({ acces, config, factureId: l.facture_id, poses: l.poses, archivesIds: [], ecrire, qui, parOu: PAR_OU_DEMANDE.script, lot, lotDefait: l.lot });
    const fait = ['defaite', 'essai_defaire'].includes(x.lecture);
    r.lignes.push({ facture_id: l.facture_id, ...x });
    if (fait) { r.totaux.effacees += 1; r.totaux.cadres += l.poses.length; } else r.totaux.laissees += 1;
    journal(`${l.facture_id} ${x.lecture} : ${fait ? l.poses.length : 0} cadre(s) de l'essai`);
    auFil(r);
  }
  r.arret = lignes.length ? 'fin' : 'vide';
  auFil(r);
  return r;
}
