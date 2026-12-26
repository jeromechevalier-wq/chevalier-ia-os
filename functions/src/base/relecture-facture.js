// RELIRE une facture « À valider » avec le moteur actuel, pour récupérer ses numéros de BL et les prix imprimés qu'une lecture plus ancienne n'a pas relevés (migration 070, 08/12/2026).
// Seule la lecture PAR CODE relève ces informations : aucun appel à l'IA n'est fait ici (aucun coût, aucune clé lue).
// EXCEPTION (migration 072) : si les lignes enregistrées ne font pas le total HT et que les nouvelles le font (totaux, numéro, date et fournisseur concordants),
// les lignes sont REMPLACÉES (les anciennes archivées) par `relecture_remplacer_lignes`, qui refait les contrôles en base.
// Sinon rien n'est supprimé ni modifié : un scan « relecture:facture » est AJOUTÉ, copie exacte du scan affiché (montants, fournisseur, expéditeur, fichier), son `extraction` complétée des seuls relevés.
// La décision, l'agence et le chantier ne sont jamais écrits ; les lignes seulement dans le cas ci-dessus. La base refait ces contrôles (cadenas de factures_scans, 070).
// DEPUIS LA MIGRATION 140 (brief B6b) : quand la base a la migration 140, `relireFacture` passe par `relireParCode` (en bas du fichier) : TOUTE facture se relit (à traiter, dont
// l'agence est choisie, rejetée, corrigée), sans jamais écraser un geste d'une personne, avec une fiche d'enquête. Sans 140 : tout ce qui suit, inchangé.
// DEPUIS C3d (23/12/2026) : `relireParCode` accepte un objet `ia` (absent partout sauf dans relecture-scan-lot.js) : un SCAN déjà rangé, d'un fournisseur dont la règle relit ses scans, est
// alors relu UNE fois avec sa consigne, sur ordre, sous plafond. Sans `ia` : aucun appel payant n'est possible dans ce fichier (le client reçu par le moteur est fermé).
import { createHash } from 'node:crypto';
import { REGLES_FOURNISSEURS } from './lecture-factures/fournisseurs/index.js';
import { analyserFichier, FORMATS } from './lecture-factures/format.js';
import { regleDuScanLu } from './lecture-factures/moteur.js';
import { noterReperesFacture, reperesDeLaLecture, autresNumerosDuFichier } from './factures-reperes.js';
import { ErreurPorte } from './porte-requetes.js';
import { UTILISATEUR_ROUTINE } from './porte-base.js';
import { versionRegles as versionReglesLecture } from './version-regles-lecture.js';
import { estEcoContribution } from './lecture-factures/eco-contribution.js';
import { voieEcriture } from './factures-reperes-refaire.js';
import { lireFichierFacture } from './reserve-factures.js';

/** L'appelant des lectures de la relecture par le code (140) : la porte, voie routine (la Trésorerie ne se lit que sous la porte ; la marque « saisie à la main » y est lue aussi, et la base la recontrôle à l'écriture). */
export const ROUTINE_PAR_DEFAUT = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });

export const SOURCE_RELECTURE = 'relecture:facture';

export const REFUS_RELECTURE = Object.freeze({
  pas_installee: [503, 'relecture_pas_installee', 'La relecture n\'est pas encore installée dans la base.'],
  introuvable: [404, 'fiche_introuvable', 'Facture introuvable.'],
  archivee: [409, 'facture_archivee', 'Facture encore marquée archivée (ancien archivage) : elle n\'est pas relue.'],
  decidee: [409, 'facture_decidee', 'Seule une facture « À valider » peut être relue.'],
  corrigee: [409, 'facture_corrigee', 'Facture corrigée à la main : annule les corrections pour la relire.'],
  // AF1 (migration 100) : des lignes affectées une par une, ou un bon qui a son propre chantier ou sa propre catégorie (D-AF-10), ne se remplacent plus.
  affectee: [409, 'lignes_affectees_a_la_main', 'Une ligne ou un bon de cette facture a son propre chantier (ou sa catégorie, son compte, ou son bon de livraison) : remets-le sur « Comme au-dessus » (pour un bon de livraison : « Revenir au numéro lu ») pour relire.'],
  ligne_ajoutee: [409, 'facture_corrigee', 'Cette facture a une ligne ajoutée à la main : elle ne peut plus être relue par l\'IA.'],
  // Base sans la migration 074 : rien ne permet d'annuler une correction.
  corrigee_ancienne: [409, 'facture_corrigee', 'Facture corrigée à la main : elle n\'est pas relue.'],
  pas_lue: [409, 'facture_pas_lue', 'Cette facture n\'a pas encore de lecture ou de lignes à compléter.'],
  fichier: [409, 'fichier_introuvable', 'Le PDF de cette facture est introuvable.'],
  rien: [409, 'rien_a_ajouter', 'Rien à ajouter : la lecture actuelle ne relève ni numéro de BL ni prix imprimé de plus.'],
  differente: [409, 'lecture_differente', 'La nouvelle lecture ne colle pas (total, nombre de lignes ou montant d\'une ligne) : rien n\'a été écrit.'],
  cles: [409, 'identite_differente', 'Les références de cette facture (SIREN, numéro) ne sont pas à jour : elle n\'est pas relue.'],
  saisie: [409, 'ligne_avec_saisie', 'Une ligne de cette facture est contestée ou à négocier : les lignes ne sont pas remplacées, rien n\'a été écrit.'],
  association: [409, 'association_non_reportable', 'Une ligne associée à un article ne se retrouve pas à coup sûr dans la nouvelle lecture : rien n\'a été écrit.'],
  changee: [409, 'facture_changee', 'La facture a changé pendant la relecture : rien n\'a été écrit.'],
});
const refus = (cle) => new ErreurPorte(...REFUS_RELECTURE[cle]);

const SQL_INSTALLEE = 'select to_regprocedure(\'public.relecture_factures()\') is not null as ok';
const SQL_REMPLACEMENT_INSTALLE = 'select to_regprocedure(\'public.relecture_remplacer_lignes(uuid,jsonb,text)\') is not null as ok';
const SQL_REMPLACER = 'select public.relecture_remplacer_lignes($1, $2::jsonb, $3) as n';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
// La même ligne que celle que verrouillent les décisions : aucune ne passe entre le contrôle et l'ajout.
const SQL_VERROU_FICHE = 'select 1 from public.factures_identite where id = $1 for update';
// M16 (migration 074) : « corrigée » = une correction EN VIGUEUR, en-tête ou lignes (une correction annulée ne compte plus) ; une ligne ajoutée à la main a sa phrase.
const SQL_CORRECTIONS_INSTALLEES = 'select to_regprocedure(\'public.facture_a_corrections_en_vigueur(uuid)\') is not null as ok';
const sqlEtat = (m16) => 'select i.archive_le is not null as archivee, public.statut_de_facture(i.id) as statut, '
  + (m16
    ? 'public.facture_a_corrections_en_vigueur(i.id) as corrigee, '
      + 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.archive_le is null and c.genre = \'ajout_ligne\') as ligne_ajoutee, '
    : 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.archive_le is null) as corrigee, ')
  // L'ajout d'un scan recale les références de la fiche (004) : on ne relit que si elles sont déjà celles du scan affiché.
  + '(k.siren, k.numero_normalise) is not distinct from (i.fournisseur_siren, i.numero_normalise) as cles_a_jour '
  + 'from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k where i.id = $1';
const SQL_SCAN_AFFICHE = 'select s.id, s.fichier_path, s.numero, s.date_facture, s.fournisseur, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction from public.factures_scans s where s.facture_id = $1 order by s.rang desc limit 1';
const SQL_LIGNES_EN_COURS = 'select l."position", l.montant_ht from public.lignes_facture l where l.facture_id = $1 order by l."position"';
// Tout vient du scan affiché, sauf la référence : rien n'est retapé. L'analyse est composée par la base (l'ancienne, puis les seuls relevés).
const SQL_COPIE = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, '
  + 'montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_RELECTURE}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || $2::jsonb, s.extraction_erreur from public.factures_scans s where s.id = $3 '
  + 'returning id, case when jsonb_typeof(extraction -> \'bons\') = \'array\' then jsonb_array_length(extraction -> \'bons\') else 0 end as bons';
const SQL_JOURNAL = 'select public.journaliser_modification(\'factures_scans\', $1, \'creation\', $2, null, $3::jsonb, $4::jsonb)';

export const centimes = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100));
export const memeMontant = (a, b) => centimes(a) !== null && centimes(a) === centimes(b);
const numeroNu = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** La lecture colle-t-elle à la facture enregistrée : numéro, type, totaux HT et TTC, nombre de lignes et montant HT à chaque position. */
export function colle({ scan, lignes }, affiche, enregistrees) {
  if (affiche.numero && numeroNu(scan.numero) !== numeroNu(affiche.numero)) return false;
  if (scan.type_document !== affiche.type_document) return false;
  if (!memeMontant(scan.montant_ht, affiche.montant_ht) || !memeMontant(scan.montant_ttc, affiche.montant_ttc)) return false;
  return lignes.length === enregistrees.length && enregistrees.every((l, i) => Number(l.position) === i + 1 && centimes(l.montant_ht) === centimes(lignes[i].montant_ht));
}

const nomNu = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** La même tolérance que `lignes_etat` (vue factures) : 0,01 € × (nombre de lignes + 1). Rend null quand rien ne se compare. */
export function faitLeHT(lignes, ht, type) {
  const montants = lignes.map((l) => centimes(l.montant_ht)).filter((c) => c !== null);
  if (centimes(ht) === null || !montants.length) return null;
  const somme = montants.reduce((t, c) => t + c, 0);
  return Math.abs((type === 'avoir' ? Math.abs(somme) : somme) - centimes(ht)) <= lignes.length + 1;
}
/** Le même fournisseur : le SIREN quand les deux lectures en portent un, sinon le même nom. */
export function memeFournisseur(scan, affiche) {
  const a = affiche.extraction?.fournisseur?.siren;
  const b = scan.extraction?.fournisseur?.siren;
  if (a && b) return a === b;
  const ua = affiche.extraction?.fournisseur?.tva_ue; const ub = scan.extraction?.fournisseur?.tva_ue; // fournisseur de l'UE : son n° de TVA, comme le SIREN
  if (ua && ub) return ua === ub;
  return nomNu(affiche.fournisseur) !== '' && nomNu(scan.fournisseur) === nomNu(affiche.fournisseur);
}

/** Les lignes peuvent-elles être REMPLACÉES : les anciennes ne font pas le HT, les nouvelles le font ; numéro, date, fournisseur, type et totaux concordent. */
export function remplacable({ scan, lignes }, affiche, enregistrees) {
  if (!numeroNu(affiche.numero) || numeroNu(scan.numero) !== numeroNu(affiche.numero)) return false;
  if (!affiche.date_facture || String(scan.date_facture) !== String(affiche.date_facture)) return false;
  if (scan.type_document !== affiche.type_document || !memeFournisseur(scan, affiche)) return false;
  if (!memeMontant(scan.montant_ht, affiche.montant_ht) || !memeMontant(scan.montant_ttc, affiche.montant_ttc)) return false;
  if (centimes(affiche.montant_tva) !== centimes(scan.montant_tva)) return false;
  return faitLeHT(enregistrees, affiche.montant_ht, affiche.type_document) === false && faitLeHT(lignes, affiche.montant_ht, affiche.type_document) === true;
}

/** L'analyse quand les lignes sont remplacées : TOUS les relevés rangés par position viennent de la nouvelle lecture (un ancien se poserait sur la mauvaise ligne). */
export function completerRemplacement(nouvelle, { le, scan, avant, apres }) {
  return {
    ...Object.fromEntries(['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues'].map((c) => [c, nouvelle?.[c] ?? null])),
    ...(nouvelle?.regle_fournisseur ? { regle_fournisseur: nouvelle.regle_fournisseur } : {}),
    relecture: { le, scan, lignes_remplacees: { avant, apres } },
  };
}

/**
 * Les documents d'une lecture dont les relevés (bons, prix imprimés) peuvent être rangés : lus PAR LE CODE, ou lus dans le fichier électronique (XML) par la règle d'un fournisseur qui sait y lire ses bons
 * (`lireBonsFacturX`). Jamais ceux lus par l'IA.
 */
export const documentsRelus = (lu) => [lu, ...(lu.autres ?? [])].filter((d) => {
  const ex = d.scan.extraction;
  return ex.lecture === 'code' || (ex.lecture === 'xml' && REGLES_FOURNISSEURS.some((r) => r.id === ex.regle_fournisseur && typeof r.lireBonsFacturX === 'function'));
});

export const canonique = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/**
 * Ce qu'une relecture ajoute à l'analyse (la base le pose par-dessus l'ancienne : un relevé que la nouvelle lecture ne donne pas reste tel quel).
 * Rend null si les relevés n'apportent rien.
 */
export function completer(ancienne, nouvelle, { le, scan }) {
  if (!nouvelle?.lignes_lues || !['bons', 'prix_catalogue', 'eco_unitaires'].some((c) => nouvelle[c])) return null;
  const releves = ['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues'].filter((c) => nouvelle[c] !== undefined);
  if (releves.every((c) => canonique(ancienne[c]) === canonique(nouvelle[c]))) return null;
  return {
    ...Object.fromEntries(releves.map((c) => [c, nouvelle[c]])),
    ...(nouvelle.regle_fournisseur ? { regle_fournisseur: nouvelle.regle_fournisseur } : {}),
    relecture: { le, scan },
  };
}

/**
 * Relit UNE facture. `qui` : l'e-mail vérifié de la personne (le service a déjà contrôlé qu'elle en a le droit). Lève ErreurPorte (REFUS_RELECTURE) sans rien écrire.
 * Rend { bons } : le nombre de bons de livraison désormais rangés ; avec les lignes remplacées, { bons, lignes_remplacees: { avant, apres } }.
 */
export async function relireFacture({ lireFacture, acces, robot, routine = ROUTINE_PAR_DEFAUT, config, factureId, qui, parOu = 'ecran', stockage, espace, versionRegles, maintenant = Date.now }) {
  const etat = async (cx) => {
    const m16 = Boolean((await cx.interroger(SQL_CORRECTIONS_INSTALLEES)).rows[0]?.ok);
    const e = (await cx.interroger(sqlEtat(m16), [factureId])).rows[0];
    if (!e) throw refus('introuvable');
    if (e.archivee) throw refus('archivee');
    if (e.statut !== 'a_valider') throw refus('decidee');
    if (e.ligne_ajoutee) throw refus('ligne_ajoutee');
    if (e.corrigee) throw refus(m16 ? 'corrigee' : 'corrigee_ancienne');
    if (!e.cles_a_jour) throw refus('cles');
    const scan = (await cx.interroger(SQL_SCAN_AFFICHE, [factureId])).rows[0];
    const lignes = (await cx.interroger(SQL_LIGNES_EN_COURS, [factureId])).rows;
    const analyse = scan?.extraction;
    if (!analyse || typeof analyse !== 'object' || Array.isArray(analyse) || !scan.fichier_path || !lignes.length) throw refus('pas_lue');
    return { scan, lignes };
  };

  const avant = await acces.dansTransaction(config, robot, true, async (cx) => {
    // 140 : la relecture par le code de TOUTE facture (même cœur que le lot et l'assistant). Sans 140 : le comportement d'avant, inchangé.
    if ((await cx.interroger(SQL_140_INSTALLEE)).rows[0]?.installee_140 === true) return { code140: true };
    if (!(await cx.interroger(SQL_INSTALLEE)).rows[0]?.ok) throw refus('pas_installee');
    const remplacement = Boolean((await cx.interroger(SQL_REMPLACEMENT_INSTALLE)).rows[0]?.ok);   // sans la 072 : comme avant
    return { ...(await etat(cx)), remplacement };
  });

  if (avant.code140) {
    const r = await relireParCode({ lireFacture, acces, robot, routine, config, factureId, qui, parOu, stockage, espace, versionRegles: versionRegles ?? (await versionReglesLecture()), ecrire: true, maintenant });
    if (r.mots.includes('gardee')) {
      throw new ErreurPorte(409, 'relecture_gardee', `Facture gardée telle quelle : ${r.raisons.map((x) => RAISONS_EN_FRANCAIS[x] ?? x).join(', ') || 'rien à changer'}. La raison est notée dans l'historique de la facture.`);
    }
    if (r.resultat === 'identique') throw refus('rien');
    return { bons: r.bons ?? 0, ...(r.mots.includes('lignes_remplacees') ? { lignes_remplacees: r.lignes } : {}), resultat: r.resultat, raisons: r.raisons, signalements: r.signalements };
  }

  // Hors de toute transaction. Le client d'IA est une porte fermée : tout ce qui demanderait l'IA échoue, sans rien coûter.
  const fichier = await lireFichierFacture(stockage, config.bucket, avant.scan.fichier_path);
  if (!fichier) throw refus('fichier');
  const client = { completer: async () => { throw new Error('sans IA'); } };
  let lu = null;
  try { lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(fichier.contenu) }, modele: 'aucun', modeleSecours: 'aucun', client, espace, positions: true }); } catch { /* seule l'IA saurait lire */ }
  if (!lu?.ok) throw refus('rien');
  const documents = documentsRelus(lu);
  if (!documents.length) throw refus('rien');
  let document = documents.find((d) => colle(d, avant.scan, avant.lignes));
  let remplace = null;
  if (!document && avant.remplacement) {
    document = documents.find((d) => remplacable(d, avant.scan, avant.lignes));
    if (document) remplace = { avant: avant.lignes.length, apres: document.lignes.length };
  }
  if (!document) throw refus('differente');
  const repere = { le: new Date(maintenant()).toISOString(), scan: avant.scan.id };
  const ajout = remplace ? completerRemplacement(document.scan.extraction, { ...repere, ...remplace }) : completer(avant.scan.extraction, document.scan.extraction, repere);
  if (!ajout) throw refus('rien');

  return acces.dansTransaction(config, robot, false, async (cx) => {
    await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
    await cx.interroger(SQL_VERROU_FICHE, [factureId]);
    const apres = await etat(cx);
    if (apres.scan.id !== avant.scan.id || !(remplace ? remplacable : colle)(document, apres.scan, apres.lignes)) throw refus('changee');
    let ecrit;
    try {
      ecrit = (await cx.interroger(SQL_COPIE, [`${factureId}/${apres.scan.id}`, JSON.stringify(ajout), apres.scan.id])).rows[0];
    } catch (e) {
      if (e?.detail === 'relecture_refusee') throw refus('changee');   // le cadenas de la base a vu un changement
      throw e;
    }
    if (remplace) {
      try {
        await cx.interroger(SQL_REMPLACER, [factureId, JSON.stringify(document.lignes), qui]);
      } catch (e) {
        const cle = { relecture_saisie: 'saisie', relecture_association: 'association', relecture_refusee: 'changee', lignes_corrigees_a_la_main: 'corrigee',
          lignes_affectees_a_la_main: 'affectee' }[e?.detail];
        if (cle) throw refus(cle);   // la transaction entière est annulée, scan compris
        throw e;
      }
    }
    // PR 12c-1 : les repères du PDF relu (lignes, numéros de BL, chantier), dans la même transaction, en un appel ; lignes remplacées : tous les anciens repères sont archivés. Jamais bloquant.
    const reperes = reperesDeLaLecture({ pages: lu.pages_positionnees, lignes: document.lignes, extraction: document.scan.extraction });
    if (reperes.length) await noterReperesFacture(cx, factureId, reperes, { remplacer: Boolean(remplace) });   // rien de sûr à ranger : la base n'est pas interrogée
    const bons = Number(ecrit.bons);
    const plus = remplace ? { lignes_remplacees: remplace } : {};
    await cx.interroger(SQL_JOURNAL, [ecrit.id, qui, JSON.stringify({ scan: apres.scan.id }), JSON.stringify({ relecture_de: factureId, demandee_par_ou: parOu, bons, ...plus })]);
    return { bons, ...plus };
  });
}

// =====================================================================================================================================================================
// B6b (migration 140) : RELIRE PAR LE CODE TOUTE FACTURE. Gratuit (aucun appel à une IA : le client d'IA reste une porte fermée), essai à blanc par défaut dans le lot,
// n'écrase JAMAIS ce qu'une personne a fait, et laisse UNE FICHE D'ENQUÊTE par relecture (journal « relue par le code » : l'avant et l'après complets, qui, quand, par où,
// la version des règles, le résultat et ses raisons). Sans la migration 140 dans la base, `relireFacture` garde le comportement d'avant (rien ne change).
// Trois étages : (1) l'en-tête lu (numéro, date, fournisseur, HT, TVA, TTC) doit être celui du scan affiché, sinon la facture est GARDÉE ; (2) le type est repris quand le code
// lit un autre type, sauf type corrigé (même annulé), saisie à la main ou paiement engagé (dans le doute : gardée) ; (3) les lignes LUES sont remplacées quand la lecture est juste
// au centime ET différente, sauf geste d'une personne sur une ligne, saisie à la main ou facture rejetée (gardées : le scan n'est complété que si les positions collent).
// =====================================================================================================================================================================

/** Les relevés que la relecture par le code peut ajouter à l'analyse (les douze clés libres du cadenas de 140, sauf regle_fournisseur et relecture). */
export const RELEVES_070 = Object.freeze(['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues']);
export const RELEVES_140 = Object.freeze(['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'contact_fournisseur', 'remises_par_unite', 'frais_imprimes', 'totaux_imprimes', 'prix_nets_imprimes', 'mentions_imprimees']);
/**
 * Les relevés rangés PAR POSITION de ligne : quand les lignes sont remplacées, ils viennent tous de la nouvelle lecture (un ancien se poserait sur la mauvaise ligne). Par prudence
 * (relecture Fable du 22/12) : TOUS sauf le contact du fournisseur, seul relevé qui ne dépend pas des lignes (un relevé ajouté plus tard est ainsi par position d'office).
 */
export const RELEVES_PAR_POSITION = Object.freeze(RELEVES_140.filter((c) => c !== 'contact_fournisseur'));

/** Listes fermées (brief B6b). `ligne_touchee_introuvable` est réservée à la PR suivante (B6c) : jamais rendue ici. */
export const RESULTATS_CODE = Object.freeze(['identique', 'completee', 'lignes_remplacees', 'type_change', 'gardee']);
export const RAISONS_CODE = Object.freeze(['geste_sur_ligne', 'saisie_a_la_main', 'rejetee', 'positions_differentes', 'lecture_pas_juste', 'totaux_differents', 'numero_different',
  'besoin_ia', 'cles', 'fichier', 'pdf', 'tresorerie_engagee', 'type_corrige', 'ligne_touchee_introuvable',
  'relecture_non_retenue', 'avoir_garde', 'avoir_sans_preuve', 'recul', 'article_travaille', 'differe_de_l_essai', 'avancement_en_pourcentage']);
/** C3d : les sept raisons que seule la relecture d'un scan avec sa consigne peut rendre (les sept dernières de RAISONS_CODE). */
export const RAISONS_SCAN = Object.freeze(RAISONS_CODE.slice(-7));
export const SIGNALEMENTS_CODE = Object.freeze(['tresorerie_engagee', 'a_reprendre_a_la_main', 'liens_a_refaire']);
export const QUOI_FICHE = 'relue par le code';

/**
 * La trace d'une relecture qui ne remplace pas les lignes, avec ce qui reste vrai sur l'origine des relevés (l'analyse garde sa `lecture` d'origine, 'ia' par exemple : la base interdit d'y toucher) :
 * `bons_par_code` : les bons rangés sont ceux du code (lus aujourd'hui, ou par une relecture d'avant) ; `lignes_par_code` : les lignes ont été remplacées par le code lors d'une relecture d'avant.
 * `nouvelle` : la lecture dont les relevés sont posés, ou null si rien n'est posé.
 */
function traceDeRelecture(ancienne, nouvelle, repere) {
  const r = ancienne?.relecture;
  const remplacees = Boolean(r?.lignes_remplacees);
  const bonsPoses = Array.isArray(nouvelle?.bons) && nouvelle.bons.length > 0;
  // C3d : des bons posés par la relecture de l'IA (`ia_regle`) ne sont jamais dits « du code » (les cadres des bons s'y fient, reperes.js).
  const bons = bonsPoses ? repere?.lecture !== 'ia_regle' : remplacees || r?.bons_par_code === true;
  return { ...repere, ...(bons ? { bons_par_code: true } : {}), ...(remplacees || r?.lignes_par_code === true ? { lignes_par_code: true } : {}) };
}

/**
 * Ce qu'une relecture ajoute à l'analyse, avec la liste de relevés voulue (défaut : ceux de 070, comportement d'avant). Avec RELEVES_140, UN seul relevé neuf suffit
 * (un contact du fournisseur seul n'est plus perdu en silence). Rend null si rien n'est neuf.
 */
export function completerCode(ancienne, nouvelle, repere, releves = RELEVES_140) {
  if (!nouvelle || typeof nouvelle !== 'object') return null;
  const neufs = releves.filter((c) => nouvelle[c] !== undefined && nouvelle[c] !== null && canonique(ancienne?.[c]) !== canonique(nouvelle[c]));
  if (!neufs.length) return null;
  return {
    ...Object.fromEntries(neufs.map((c) => [c, nouvelle[c]])),
    ...(nouvelle.regle_fournisseur ? { regle_fournisseur: nouvelle.regle_fournisseur } : {}),
    relecture: traceDeRelecture(ancienne, nouvelle, repere),
  };
}
/** Lignes remplacées : les relevés PAR POSITION viennent tous de la nouvelle lecture (null s'il n'y en a pas) ; les autres (contact, totaux imprimés) seulement s'ils sont lus. */
export function completerRemplacementCode(nouvelle, repere, releves = RELEVES_140) {
  const parPosition = releves.filter((c) => RELEVES_PAR_POSITION.includes(c));
  const autres = releves.filter((c) => !RELEVES_PAR_POSITION.includes(c) && nouvelle?.[c] !== undefined && nouvelle?.[c] !== null);
  return {
    ...Object.fromEntries(parPosition.map((c) => [c, nouvelle?.[c] ?? null])),
    ...Object.fromEntries(autres.map((c) => [c, nouvelle[c]])),
    ...(nouvelle?.regle_fournisseur ? { regle_fournisseur: nouvelle.regle_fournisseur } : {}),
    relecture: { ...repere },
  };
}

const nombre = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const texte = (v) => (v === null || v === undefined ? '' : String(v).trim());
// Le prix unitaire comparé au millionième (relecture Fable du 22/12 : au centime, un prix lu 1,234 et rangé 1,23 passait pour identique) ; les montants restent au centime.
const prixFin = (v) => { const n = nombre(v); return n === null || !Number.isFinite(n) ? n : Math.round(n * 1e6) / 1e6; };
/** Une ligne réduite à ce qui se compare (référence, désignation, quantité, unité, prix, remise, montant, taux de TVA). */
export const ligneComparable = (l) => ({
  reference: texte(l.reference_fournisseur).toUpperCase(), designation: texte(l.designation), quantite: nombre(l.quantite), unite: texte(l.unite).toLowerCase(),
  prix: prixFin(l.prix_unitaire_ht), remise: nombre(l.remise_pct) ?? 0, montant: centimes(l.montant_ht), tva: nombre(l.taux_tva),
});
/** Les lignes lues rangées sont-elles EXACTEMENT celles de la lecture du jour (même nombre, mêmes valeurs à chaque position) ? */
export function memesLignes(lues, rangees) {
  if (lues.length !== rangees.length) return false;
  return lues.every((l, i) => canonique(ligneComparable(l)) === canonique(ligneComparable(rangees[i])));
}
/** Les positions collent : même nombre de lignes et même montant HT à chaque position (les relevés rangés par position restent justes). */
export function positionsCollent(lues, rangees) {
  return lues.length === rangees.length && lues.every((l, i) => centimes(l.montant_ht) === centimes(rangees[i].montant_ht));
}
/** L'en-tête lu est-il celui du scan affiché : numéro, date, fournisseur, HT, TVA, TTC (le type est jugé à part). Rend null, ou la raison. */
export function raisonEntete(scan, affiche) {
  if (numeroNu(scan.numero) !== numeroNu(affiche.numero)) return 'numero_different';
  if (String(scan.date_facture ?? '') !== String(affiche.date_facture ?? '') || !memeFournisseur(scan, affiche)) return 'totaux_differents';
  if (centimes(scan.montant_ht) !== centimes(affiche.montant_ht) || centimes(scan.montant_tva) !== centimes(affiche.montant_tva) || centimes(scan.montant_ttc) !== centimes(affiche.montant_ttc)) return 'totaux_differents';
  return null;
}

// ------------------------------------------------------------------ B6c (migration 141) : le MÉLANGE. Une ligne touchée par une personne est gardée, les autres sont remplacées.
/** Les précisions d'une ligne touchée qui ne se retrouve pas à coup sûr (liste fermée, dans l'ordre des six conditions ; les mêmes mots que le hint de la base). */
export const PRECISIONS_MELANGE = Object.freeze(['nombre_de_lignes', 'montant', 'produit', 'jumelle', 'bon', 'total_apres_melange']);
/** Les raisons d'une ligne touchée (liste fermée de ligne_lue_touchee, 141 ; « compte » : 181 ; « bl » : 222). */
export const RAISONS_LIGNE_TOUCHEE = Object.freeze(['correction', 'reponse_ligne', 'reponse_bon', 'hausse', 'compte', 'bl']);
/** Les refus de la base PENDANT l'écriture qui deviennent « gardée » (toute la transaction est annulée) : un geste posé entre l'essai et l'écriture, ou une garde rejouée sans 141. */
export const REFUS_BASE_GARDEE = Object.freeze(['ligne_touchee_introuvable', 'ligne_touchee', 'lignes_affectees_a_la_main', 'lignes_corrigees_a_la_main']);
const COLONNES_COMPARABLES = Object.freeze({ reference: 'reference_fournisseur', designation: 'designation', quantite: 'quantite', unite: 'unite', prix: 'prix_unitaire_ht', remise: 'remise_pct',
  montant: 'montant_ht', tva: 'taux_tva' });
/** Les champs où la lecture du jour n'est pas la valeur COURANTE d'une ligne (corrigée si elle l'a été). Rend les noms des colonnes. */
export function champsDifferents(lue, courante) {
  const a = ligneComparable(lue ?? {}); const b = ligneComparable(courante ?? {});
  return Object.keys(COLONNES_COMPARABLES).filter((k) => canonique(a[k]) !== canonique(b[k])).map((k) => COLONNES_COMPARABLES[k]);
}
/** Où est passée une quantité ou un prix que la ligne n'a plus : gardé à part (relevé imprimé, montré à l'écran), pas imprimé d'après la règle du fournisseur, ou perdu. */
export const SORTS_VALEUR_RETIREE = Object.freeze(['gardee_a_part', 'non_imprimee', 'perdue']);
/**
 * Les quantités et les prix qu'une ligne remplacée portait et que la nouvelle n'a plus (port, ligne offerte : « hors articles », le moteur les vide). Rien n'est remis sur la ligne :
 * le propriétaire a décidé que ce ne sont pas des articles achetés. Mais la relecture le DIT, avec le sort de chaque valeur (SORTS_VALEUR_RETIREE).
 * L'ancienne ligne et la nouvelle se retrouvent par leur montant (même position d'abord, puis même référence, puis la première libre) : deux lignes échangées ne sont pas une perte.
 * Une ancienne ligne sans nouvelle du même montant n'est pas jugée. `gardees` : les positions gardées par le mélange (rien n'y change).
 * Rend [{ position (la nouvelle), champ: 'quantite' | 'prix_unitaire_ht', avant, sort, imprimee? }].
 */
export function valeursRetirees({ rangees = [], lignes = [], extraction = null, gardees = [] }) {
  const pris = new Set(gardees.map((g) => Number(g.position)));
  const restantes = rangees.filter((r) => !pris.has(Number(r.position)));
  const paires = [];
  const chercher = (accepte) => {
    for (const r of [...restantes]) {
      const i = lignes.findIndex((l, k) => !pris.has(k + 1) && centimes(l.montant_ht) !== null && centimes(l.montant_ht) === centimes(r.montant_ht) && accepte(r, l, k + 1));
      if (i < 0) continue;
      pris.add(i + 1);
      restantes.splice(restantes.indexOf(r), 1);
      paires.push([r, lignes[i], i + 1]);
    }
  };
  chercher((r, l, position) => position === Number(r.position));
  chercher((r, l) => texte(r.reference_fournisseur) !== '' && texte(r.reference_fournisseur).toUpperCase() === texte(l.reference_fournisseur).toUpperCase());
  chercher(() => true);
  const sortDe = (champ, position) => {
    const releve = extraction?.frais_imprimes?.[position];
    const imprimee = nombre(releve?.[champ]) ?? (champ === 'prix_unitaire_ht' ? nombre(extraction?.eco_unitaires?.[position]) : null);
    if (imprimee !== null) return { sort: 'gardee_a_part', imprimee };
    return { sort: releve && Object.hasOwn(releve, champ) ? 'non_imprimee' : 'perdue' };
  };
  return paires.sort((a, b) => a[2] - b[2]).flatMap(([r, l, position]) => ['quantite', 'prix_unitaire_ht']
    .filter((champ) => nombre(r[champ]) !== null && nombre(l[champ]) === null)
    .map((champ) => ({ position, champ, avant: nombre(r[champ]), ...sortDe(champ, position) })));
}
/** Les cadres d'avant sont-ils TOUS archivés avant de ranger ceux de la lecture du jour ? Oui quand toutes les lignes sont remplacées ; jamais quand une ligne est gardée. */
export const archiverTousLesCadres = (decision) => Boolean(decision?.remplacer) && !(decision?.gardees ?? []).length;
const memeProduit = (a, b) => (a.r !== '' && b.r !== '' ? a.r === b.r : a.d !== '' && a.d === b.d);

/**
 * LA CONDITION « BON » (fonction pure ; relecture Fable du 22/12, constat 1) : après l'écriture, chaque réponse de bon en vigueur aura-t-elle encore son « endroit » ? La base
 * rend les bons d'une analyse en TOUT OU RIEN (bons_de_extraction, migration 100) : aucun bon si le relevé `lignes_lues` manque, n'a pas autant d'éléments que de lignes ou ne
 * colle pas au centime au montant lu de chaque position, ou si UN bon de l'analyse est mal formé. On exige donc, dès qu'une réponse de bon est en vigueur : (a) `lignes_lues`
 * est un tableau de n nombres, chacun égal au centime au montant de la même position ; (b) TOUS les bons sont justes (objet, numéro texte non vide, positions entières,
 * première ≥ 1, dernière ≥ première − 1, dernière ≤ n) ; (c) un seul bon du numéro répondu, aux positions exactes de ses lignes figées, qu'aucun autre bon ne recouvre.
 * `lignesEnCours` : [{ id, pos }] ; `extraction` : l'analyse telle qu'elle sera affichée ({ bons, lignes_lues }) ; `montants` : le montant lu, en centimes, de chaque position.
 * Rend la position (la première ligne du bon) du premier bon répondu qui ne serait plus rendu, ou null. Un bon qui ne couvre plus aucune ligne en cours ne compte pas.
 */
export function bonReponduPerdu({ reponsesBons = [], lignesEnCours = [], extraction, montants = [] }) {
  const bons = Array.isArray(extraction?.bons) ? extraction.bons : [];
  const lues = extraction?.lignes_lues;
  const n = montants.length;
  const objet = (b) => b !== null && typeof b === 'object' && !Array.isArray(b);
  const entier = (v) => typeof v === 'number' && Number.isInteger(v);
  const colle = Array.isArray(lues) && lues.length === n
    && lues.every((v, i) => typeof v === 'number' && Number.isFinite(v) && montants[i] !== null && montants[i] !== undefined && centimes(v) === montants[i]);
  const justes = bons.every((b) => objet(b) && typeof b.numero === 'string' && b.numero !== '' && entier(b.premiere_ligne) && entier(b.derniere_ligne)
    && b.premiere_ligne >= 1 && b.derniere_ligne >= b.premiere_ligne - 1 && b.derniere_ligne <= n);
  for (const rep of [...reponsesBons].sort((x, y) => (String(x.bon_numero) < String(y.bon_numero) ? -1 : 1))) {
    const figees = (rep.lignes_du_bon ?? []).map(String);
    const enCours = lignesEnCours.filter((a) => figees.includes(String(a.id)));
    if (!enCours.length) continue;   // le bon ne couvre plus aucune ligne en cours : sa réponse n'a plus d'endroit, rien à garder
    const min = Math.min(...enCours.map((a) => a.pos)); const max = Math.max(...enCours.map((a) => a.pos));
    const memes = bons.filter((b) => objet(b) && b.numero === String(rep.bon_numero));
    const recouvre = bons.some((b) => !memes.includes(b) && (!objet(b) || !entier(b.premiere_ligne) || !entier(b.derniere_ligne) || (b.premiere_ligne <= max && b.derniere_ligne >= min)));
    if (!colle || !justes || enCours.length !== figees.length || max - min + 1 !== enCours.length || memes.length !== 1
      || memes[0].premiere_ligne !== min || memes[0].derniere_ligne !== max || recouvre) return min;
  }
  return null;
}

/**
 * LES SIX CONDITIONS (fonction pure, testée seule ; le MÊME calcul que relecture_code_remplacer_lignes de 141, qui reste le juge à l'écriture). Les lignes touchées se
 * retrouvent-elles à coup sûr dans la lecture du jour ? Comparaisons entre ce que l'ancienne lecture avait LU (`rangees`) et ce que la nouvelle lit (`lignes`), jamais la valeur
 * corrigée, sauf pour le total. `touchees` : [{ ligne_id, position, raison }] ; `normalisees` : { identifiant de ligne → désignation normalisée par la base } ;
 * `nouvellesNormalisees` : la désignation normalisée de chaque ligne lue aujourd'hui, par la base aussi ; `reponsesBons` : [{ bon_numero, lignes_du_bon }] (réponses de bon en
 * vigueur) ; `bonsRelus` : les bons de l'analyse du scan relu ; `detail` : les lignes courantes (valeur corrigée, champs_corriges) ; `ht`, `type` : le scan affiché.
 * Rend { ok: true, gardees: [{ ligne_id, position, raison }] } ou { ok: false, precision, position } (la PREMIÈRE condition fausse, dans l'ordre).
 */
export function jugerMelange({ rangees, touchees, lignes, normalisees = {}, nouvellesNormalisees = [], reponsesBons = [], bonsRelus = [], lignesLues = null, detail = [], ht, type }) {
  const T = new Map(touchees.map((t) => [String(t.ligne_id), t]));
  const anc = rangees.map((l) => ({ id: String(l.id), pos: Number(l.position), t: T.has(String(l.id)), m: centimes(l.montant_ht), r: texte(l.reference_fournisseur).toUpperCase(), d: normalisees[l.id] ?? '' }));
  const nouv = lignes.map((l, i) => ({ pos: i + 1, m: centimes(l.montant_ht), r: texte(l.reference_fournisseur).toUpperCase(), d: nouvellesNormalisees[i] ?? '' }));
  const dansT = anc.filter((a) => a.t);
  const premiere = dansT.length ? Math.min(...dansT.map((a) => a.pos)) : null;
  const non = (precision, position) => ({ ok: false, precision, position: position ?? null });
  // (1) Même nombre de lignes, aux positions 1 à n.
  if (anc.length !== nouv.length || anc.some((a, i) => a.pos !== i + 1)) return non('nombre_de_lignes', premiere);
  // (2) Même montant HT lu à chaque position de T, au centime ; vide d'un côté : jamais égal.
  for (const a of dansT) { const n = nouv[a.pos - 1]; if (a.m === null || n.m === null || a.m !== n.m) return non('montant', a.pos); }
  // (3) Même produit à chaque position de T.
  for (const a of dansT) if (!memeProduit(a, nouv[a.pos - 1])) return non('produit', a.pos);
  // (4) Aucune jumelle hors de T, ancienne ou nouvelle.
  const posT = new Set(dansT.map((a) => a.pos));
  const autres = [...anc.filter((a) => !a.t), ...nouv.filter((n) => !posT.has(n.pos))];
  const jumelle = (x) => x.m !== null && autres.some((o) => o.m !== null && o.m === x.m && memeProduit(x, o));
  for (const a of dansT) if (jumelle(a) || jumelle(nouv[a.pos - 1])) return non('jumelle', a.pos);
  // (5) Chaque réponse de bon en vigueur : un seul bon de ce numéro dans l'analyse relue, aux positions exactes des lignes figées, qu'aucun autre bon ne recouvre ; ET les bons
  // de l'analyse relue seront bien RENDUS par la base (relevé des montants lus qui colle, tous les bons justes).
  const perdu = bonReponduPerdu({ reponsesBons, lignesEnCours: anc, extraction: { bons: bonsRelus, lignes_lues: lignesLues }, montants: nouv.map((n) => n.m) });
  if (perdu !== null) return non('bon', perdu);
  // (6) Le total après mélange : ligne gardée = sa valeur COURANTE (corrigée si son montant l'a été), ligne remplacée = la relecture. Tolérance de la vue des factures.
  const courantes = new Map(detail.map((l) => [String(l.id), l]));
  let somme = 0;
  for (const a of anc) {
    const c = courantes.get(a.id);
    const corrige = a.t && Array.isArray(c?.champs_corriges) && c.champs_corriges.includes('ligne_montant_ht');
    somme += (a.t ? (corrige ? centimes(c.montant_ht) : a.m) : nouv[a.pos - 1].m) ?? 0;
  }
  if (centimes(ht) === null || Math.abs((type === 'avoir' ? Math.abs(somme) : somme) - centimes(ht)) > nouv.length + 1) return non('total_apres_melange', premiere);
  return { ok: true, gardees: dansT.map((a) => ({ ligne_id: a.id, position: a.pos, raison: T.get(a.id).raison })) };
}

/**
 * LA DÉCISION (fonction pure, testée seule) : ce que la relecture va faire d'UNE facture, à partir de ce qui a été lu en base et dans le PDF.
 * Rend { resultat, mots, raisons, signalements, typeChange, remplacer, ajout } (ajout = ce qui sera posé sur l'analyse, ou null).
 * B6c : avec `etat.melange` (la migration 141 est dans la base : { touchees, normalisees, nouvellesNormalisees, reponsesBons }) et `detail` (les lignes courantes), `etat.geste`
 * ne dit plus que les gestes de TOUTE la facture ; la décision porte en plus `gardees` (lignes gardées par le mélange), `lignesGardees` (pour la fiche d'enquête : bon, « differe »)
 * et `introuvable` ({ precision, position }) quand une ligne touchée ne se retrouve pas à coup sûr. Sans `etat.melange` : la décision de B6b, inchangée.
 */
export function deciderRelecture({ etat, affiche, rangees, document, repere, detail = [] }) {
  const raisons = []; const signalements = [];
  const m = etat.melange ?? null;
  const T = m?.touchees ?? [];
  const posT = new Set(T.map((t) => Number(t.position)));
  const courantes = new Map(detail.map((l) => [Number(l.position), l]));
  const bonDe = (t) => (t.raison === 'reponse_bon' ? (m.reponsesBons ?? []).find((b) => (b.lignes_du_bon ?? []).map(String).includes(String(t.ligne_id)))?.bon_numero ?? null : null);
  /** Les lignes touchées, pour la fiche d'enquête : où la lecture du jour n'est pas la valeur courante de la ligne. */
  const pourFiche = (lues, plus = {}) => T.map((t) => ({ ligne_id: t.ligne_id, position: Number(t.position), raison: t.raison, ...(bonDe(t) ? { bon_numero: bonDe(t) } : {}),
    ...(lues ? { differe: lues[Number(t.position) - 1] ? champsDifferents(lues[Number(t.position) - 1], courantes.get(Number(t.position))) : ['ligne_absente'] } : {}), ...plus }));
  const plus141 = (o) => (m ? { gardees: [], lignesGardees: pourFiche(document?.lignes ?? null), introuvable: null, ...o } : {});
  const gardee = (r, s = [], o = {}) => ({ resultat: 'gardee', mots: ['gardee'], raisons: [...new Set([...raisons, ...r])], signalements: [...new Set([...signalements, ...s])], typeChange: false, remplacer: false, ajout: null, ...plus141(o) });
  if (!etat.cles_a_jour) return gardee(['cles']);
  if (!document) return gardee([etat.raison_lecture ?? 'besoin_ia']);
  const rEntete = raisonEntete(document.scan, affiche);
  if (rEntete) return gardee([rEntete]);
  const typeLu = document.scan.type_document === 'avoir' ? 'avoir' : 'facture';
  const typeAffiche = affiche.type_document === 'avoir' ? 'avoir' : 'facture';
  const typeChange = typeLu !== typeAffiche;
  if (typeChange) {
    if (etat.tresorerie_engagee) return gardee(['tresorerie_engagee'], ['tresorerie_engagee']);
    if (etat.type_corrige) return gardee(['type_corrige']);
    if (etat.saisie_a_la_main) return gardee(['saisie_a_la_main']);
  }
  const lignes = document.lignes ?? [];
  // B6c : avec des lignes touchées, « différente des lignes lues » se juge sur les positions NON touchées seulement (une position touchée ne sera jamais remplacée).
  const differe = (i) => canonique(ligneComparable(lignes[i])) !== canonique(ligneComparable(rangees[i]));
  const memeNombre = lignes.length === rangees.length;
  const differentes = T.length ? !memeNombre || rangees.some((r, i) => !posT.has(Number(r.position)) && differe(i)) : !memesLignes(lignes, rangees);
  const seulesTouchees = T.length > 0 && !differentes && rangees.some((r, i) => posT.has(Number(r.position)) && differe(i));
  // Les lignes rangées reprises telles quelles à l'essai ne sont plus celles de la base : rien n'est écrit.
  if (document.lignes_rangees_gardees && differentes) return gardee(['differe_de_l_essai']);
  if (document.situation_gardee && (rangees.length !== document.situation_gardee || !memesLignes(lignes.slice(0, rangees.length), rangees))) return gardee(['differe_de_l_essai']);
  const juste = lignes.length > 0 && faitLeHT(lignes, affiche.montant_ht, typeLu) === true;
  let remplacer = differentes && juste;
  let gardees = [];
  if (remplacer) {
    const bloque = etat.statut === 'refusee' ? 'rejetee' : etat.saisie_a_la_main ? 'saisie_a_la_main' : etat.geste ? 'geste_sur_ligne' : null;
    if (bloque) {
      remplacer = false;
      raisons.push(bloque);
      if (bloque !== 'rejetee') signalements.push('a_reprendre_a_la_main');
      if (!positionsCollent(lignes, rangees)) return gardee(['positions_differentes']);
    } else if (T.length) {
      // Le mélange : les lignes touchées se retrouvent-elles à coup sûr ? Dans le doute, RIEN n'est remplacé ni écrit, et la facture est listée avec sa raison.
      const j = jugerMelange({ rangees, touchees: T, lignes, normalisees: m.normalisees ?? {}, nouvellesNormalisees: m.nouvellesNormalisees ?? [], reponsesBons: m.reponsesBons ?? [],
        bonsRelus: Array.isArray(document.scan.extraction?.bons) ? document.scan.extraction.bons : [], lignesLues: document.scan.extraction?.lignes_lues ?? null, detail, ht: affiche.montant_ht, type: typeLu });
      if (!j.ok) {
        const introuvable = { precision: j.precision, position: j.position };
        return gardee(['ligne_touchee_introuvable'], ['a_reprendre_a_la_main'], { introuvable, lignesGardees: pourFiche(lignes, { retrouvee: false }) });
      }
      gardees = j.gardees;
    }
  } else if (differentes) {
    raisons.push('lecture_pas_juste');
    if (!positionsCollent(lignes, rangees)) return gardee([]);
  }
  const lignesGardees = m ? pourFiche(lignes) : [];
  // Une personne regarde : la lecture du jour ne dit plus la même chose qu'une ligne gardée (mélange écrit), ou seules des positions touchées ont changé (rien n'est remplacé).
  if ((gardees.length && lignesGardees.some((g) => g.differe.length)) || seulesTouchees) signalements.push('a_reprendre_a_la_main');
  const repereType = typeChange ? { type_change: true, type_avant: typeAffiche, type_apres: typeLu } : {};
  // C3d : « lignes_remplacees » veut dire « lignes et bons lus PAR LE CODE » pour les cadres des bons (reperes.js) et l'écran : la relecture par l'IA a son propre mot, elle ne se fait jamais passer pour du code.
  const motRemplacees = repere.lecture === 'ia_regle' ? 'lignes_remplacees_par_ia' : 'lignes_remplacees';
  const repereComplet = { ...repere, lecture: repere.lecture ?? 'code', ...repereType, ...(remplacer ? { [motRemplacees]: { avant: rangees.length, apres: lignes.length } } : {}),
    // Ce qui vient de la lecture d'avant (garderValeursRangees) : l'analyse le dit, ce n'est pas présenté comme relu.
    ...(remplacer || document.lignes_rangees_gardees ? marquesGardees(document) : {}),
    ...(gardees.length ? { lignes_gardees: gardees.map((g) => ({ position: g.position, raison: g.raison })) } : {}) };
  // Seules des positions touchées diffèrent ET les montants ne collent plus : les relevés rangés par position ne se posent pas (ils se poseraient sur la mauvaise ligne).
  const sansReleves = seulesTouchees && !positionsCollent(lignes, rangees);
  let ajout = sansReleves ? null : remplacer ? completerRemplacementCode(document.scan.extraction, repereComplet) : completerCode(affiche.extraction, document.scan.extraction, repereComplet);
  // Relecture Fable du 22/12, constat 3 : un scan seulement « complété » ne pose pas ses relevés si une réponse de bon en vigueur y perdait son endroit (le bon plus lu, lu
  // ailleurs, un bon mal formé, un relevé des montants qui ne colle plus). Rien n'est posé, et une personne regarde.
  if (ajout && !remplacer && m && (m.reponsesBons ?? []).length) {
    const apres = { ...(affiche.extraction ?? {}), ...ajout };
    if (bonReponduPerdu({ reponsesBons: m.reponsesBons, lignesEnCours: rangees.map((r) => ({ id: r.id, pos: Number(r.position) })), extraction: apres, montants: rangees.map((r) => centimes(r.montant_ht)) }) !== null) {
      ajout = null;
      signalements.push('a_reprendre_a_la_main');
    }
  }
  if (!ajout && typeChange) ajout = { relecture: traceDeRelecture(affiche.extraction, null, repereComplet) };
  const mots = [];
  if (remplacer) mots.push('lignes_remplacees');
  else if (ajout && Object.keys(ajout).some((k) => k !== 'relecture')) mots.push('completee');
  if (typeChange && ajout) mots.push('type_change');
  if (!mots.length) {
    if (raisons.length) return gardee([]);
    return { resultat: 'identique', mots: ['identique'], raisons: [], signalements, typeChange: false, remplacer: false, ajout: null, ...plus141({ lignesGardees }) };
  }
  return { resultat: mots.join('+'), mots, raisons: [...new Set(raisons)], signalements: [...new Set(signalements)], typeChange, remplacer, ajout, ...plus141({ gardees, lignesGardees }) };
}

// ------------------------------------------------------------------ Les requêtes (lectures sous la porte, voie routine ; écriture sous le rôle de lecture)
export const SQL_140_INSTALLEE = 'select to_regprocedure(\'public.relecture_code_toute_facture()\') is not null as installee_140';
const SQL_ETAT_140 = 'select public.statut_de_facture(i.id)::text as statut, i.archive_le is not null as archivee, i.fournisseur_id, '
  + '(k.siren, k.numero_normalise) is not distinct from (i.fournisseur_siren, i.numero_normalise) as cles_a_jour, '
  + 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.champ = \'type_document\') as type_corrige, '
  // Les gestes d'une personne sur une ligne : EXACTEMENT le bloc « 140 : gestes » de la base.
  + '(exists (select 1 from public.lignes_facture_corrigees c where c.facture_id = i.id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) '
  + ' or public.facture_a_lignes_affectees(i.id) '
  + ' or exists (select 1 from public.contestations c where c.facture_id = i.id) '
  + ' or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = i.id or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = i.id))) as geste '
  + 'from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k where i.id = $1';
// B6c (141) : la fonction ligne_lue_touchee est-elle dans la base ? Sans elle : le comportement de B6b, inchangé.
export const SQL_141_INSTALLEE = 'select to_regprocedure(\'public.ligne_lue_touchee(uuid)\') is not null as installee_141';
// Les gestes qui gardent TOUTE la facture avec 141 : EXACTEMENT le bloc « 140 : gestes » de relecture_code_remplacer_lignes telle que 141 la redéfinit.
const SQL_GESTE_FACTURE_141 = 'select (exists (select 1 from public.lignes_facture_corrigees c where c.facture_id = $1 and c.ajoutee_a_la_main) '
  + ' or exists (select 1 from public.contestations c where c.facture_id = $1) '
  + ' or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = $1 or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = $1))) as geste_facture';
// Chaque ligne en cours : la raison de son geste (ou vide) et sa désignation normalisée PAR LA BASE (le « même produit » se compare sur elle).
const SQL_LIGNES_TOUCHEES_141 = 'select l.id, l."position", public.ligne_lue_touchee(l.id) as raison, l.designation_normalisee from public.lignes_facture_lues l '
  + 'where l.facture_id = $1 and l.archive_le is null order by l."position"';
// Les réponses de bon en vigueur (la dernière par question et par bon, hors « Comme au-dessus ») : les mêmes que la base.
const SQL_REPONSES_BONS_141 = 'select x.bon_numero, x.lignes_du_bon from (select distinct on (a.question, a.bon_numero) a.question, a.bon_numero, a.reponse, a.lignes_du_bon '
  + 'from public.affectations_achats a where a.facture_id = $1 and a.niveau = \'bon\' order by a.question, a.bon_numero, a.ordre desc) x where x.reponse <> \'comme_au_dessus\' order by x.bon_numero, x.question';
// La désignation normalisée des lignes lues aujourd'hui, par la MÊME fonction de la base que la colonne des lignes rangées (jamais une copie en JavaScript).
const SQL_NORMALISER_141 = 'select e.ord::int as "position", coalesce(public.normaliser_texte(e.val), \'\') as d from unnest($1::text[]) with ordinality as e(val, ord) order by e.ord';
const SQL_SCAN_AFFICHE_140 ='select s.id, s.fichier_path, s.numero, s.date_facture, s.fournisseur, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur, s.rang '
  + 'from public.scan_affiche_facture($1) s';
const SQL_LIGNES_LUES_140 = 'select l.id, l."position", l.reference_fournisseur, l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht, l.taux_tva '
  + 'from public.lignes_facture_lues l where l.facture_id = $1 and l.archive_le is null order by l."position"';
const SQL_LIGNES_DETAIL_140 = 'select d.id, d."position", d.reference_fournisseur, d.designation, d.quantite, d.unite, d.prix_unitaire_ht, d.remise_pct, d.montant_ht, d.taux_tva, '
  + 'd.valeur_lue_reference_fournisseur, d.valeur_lue_designation, d.valeur_lue_quantite, d.valeur_lue_unite, d.valeur_lue_prix_unitaire_ht, d.valeur_lue_remise_pct, d.valeur_lue_montant_ht, '
  + 'd.valeur_lue_taux_tva, d.champs_corriges, d.ajoutee_a_la_main, d.article_fournisseur_id from public.lignes_facture_detail d where d.facture_id = $1 order by d."position"';
const SQL_MAIN_INSTALLEE = 'select to_regclass(\'public.factures_a_la_main\') is not null as t';
const SQL_MAIN = 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1) as a_la_main';
const SQL_TRESO_INSTALLEE = 'select to_regclass(\'public.tresorerie_lignes\') is not null and to_regprocedure(\'public.tresorerie_ligne_engagee(uuid)\') is not null as t';
// Une ligne de Trésorerie de cette facture dont une échéance est réglée ou en délégation (083 : la fonction prend l'identifiant d'une ligne de TRÉSORERIE).
const SQL_TRESO = 'select exists (select 1 from public.tresorerie_lignes l where l.facture_id = $1 and public.tresorerie_ligne_engagee(l.id)) as engagee';
// La trace seulement (réponse 2 du propriétaire) : le NOMBRE de négociations ouvertes sur les articles de la facture (comptage de 113). Jamais montré ni compté ailleurs.
const SQL_NEGOCIATIONS = 'select ((select count(*) from public.contestations c where c.facture_id = $1) + (select count(distinct h.id) from public.decisions_hausses h where h.archive_le is null '
  + 'and h.article_fournisseur_id in (select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id '
  + 'where l.facture_id = $1 and a.archive_le is null and l.archive_le is null)))::int as n';
const SQL_REPERES_INSTALLES = 'select to_regclass(\'public.factures_reperes\') is not null as t';
export const SQL_CADRES = 'select r.nature, count(*)::int as n from public.factures_reperes r where r.facture_id = $1 and r.archive_le is null group by r.nature order by r.nature';
const SQL_DERNIERE_FICHE = 'select v.resultat, v.raisons, v.version_regles, v.scan_apres, v.signalements, v.regle_fournisseur from public.v_relectures_code v where v.facture_id = $1 order by v.quand desc, v.journal_id desc limit 1';
const SQL_SANS_ARTICLE = 'select count(*)::int as n from public.lignes_facture_lues l where l.facture_id = $1 and l.archive_le is null '
  + 'and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null)';
// L'écriture : la copie exacte du scan AFFICHÉ, son type seulement s'il change (la base le recontrôle), l'analyse complétée des seuls relevés.
const SQL_COPIE_140 = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, '
  + 'montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_RELECTURE}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, coalesce($4, s.type_document), s.extraction || $2::jsonb, s.extraction_erreur from public.factures_scans s where s.id = $3 '
  + 'returning id, case when jsonb_typeof(extraction -> \'bons\') = \'array\' then jsonb_array_length(extraction -> \'bons\') else 0 end as bons';
const SQL_REMPLACER_140 = 'select public.relecture_code_remplacer_lignes($1, $2::jsonb, $3) as r';
const SQL_FICHE = 'select public.journaliser_modification(\'factures\', $1, \'modification\', $2, null, $3::jsonb, $4::jsonb)';
const SQL_RELIER_140 = 'select public.relier_lignes_relues($1) as r';
// A18 (migration 150) : quand une relecture corrige une référence mal lue, le regroupement en article interne de l'ancien article suit vers le nouveau, SEULEMENT si l'ancien n'a
// plus aucune ligne et si sa référence fausse contenait la référence imprimée (décision du propriétaire du 22/12/2026) ; sinon rien ne bouge. La base juge chaque cas. Appelé dans la
// transaction de relier (même voie, même personne), et SEULEMENT pour une facture relue par la règle d'un fournisseur qui le demande (`regroupementSuitReferenceCorrigee` dans son
// fichier de règles : aujourd'hui un seul fournisseur de visserie). Sans la migration : rien (pas d'ordre entre installation et mise en ligne).
export const SQL_150_INSTALLEE = 'select to_regprocedure(\'public.regroupement_suit_reference(uuid)\') is not null as installee_150';
const SQL_SUIVRE_150 = 'select public.regroupement_suit_reference($1) as r';
/** La règle de lecture `regleId` demande-t-elle que le regroupement suive la référence corrigée ? (code propre au fournisseur : jamais vrai par défaut) */
export function regroupementSuitReference(regleId) {
  return typeof regleId === 'string' && REGLES_FOURNISSEURS.some((r) => r.id === regleId && r.regroupementSuitReferenceCorrigee === true);
}
// Le recalcul des carnets d'une grosse facture peut dépasser les 10 s de la porte (relecture Fable du croisement 137 × 140, constat 4) : 60 s pour CETTE transaction seulement.
const SQL_DELAI_RELIER = "select set_config('statement_timeout', '60000', true)";
/** La marque « liens à refaire » : le signalement qui reste sur la DERNIÈRE fiche d'enquête tant que les liens et les carnets de la facture ne sont pas refaits. */
export const MARQUE_LIENS = 'liens_a_refaire';

const versJson = (o) => (typeof o === 'string' ? JSON.parse(o) : o);
/** B6c : un refus de la base pendant l'écriture qui devient « gardée » (interne à ce fichier : il sort de la transaction, annulée, puis il est rattrapé). */
class RefusBaseGardee extends Error {
  constructor(detail, hint, message) {
    super(`refus de la base : ${detail}`);
    this.detail = detail;
    this.hint = typeof hint === 'string' ? hint : null;
    // La position de la ligne touchée n'est que dans le texte du message de la base (« …, position 2) ») : relue ici pour la fiche d'enquête (vide si elle ne s'y lit pas).
    const p = /position (\d+)\)/.exec(typeof message === 'string' ? message : '');
    this.position = p ? Number(p[1]) : null;
  }
}
/** L'en-tête rangé dans la fiche (valeurs du scan, jamais de nom de fichier ni d'expéditeur). */
const entete = (s) => (s ? { numero: s.numero ?? null, date_facture: s.date_facture ?? null, fournisseur: s.fournisseur ?? null, montant_ht: s.montant_ht ?? null, montant_tva: s.montant_tva ?? null,
  montant_ttc: s.montant_ttc ?? null, type_document: s.type_document ?? null } : null);

/** Tout ce qui est lu en base AVANT la lecture du PDF (porte, voie routine, transaction en lecture seule). */
async function lireEtat(cx, factureId) {
  const e = (await cx.interroger(SQL_ETAT_140, [factureId])).rows[0];
  if (!e) throw refus('introuvable');
  const affiche = (await cx.interroger(SQL_SCAN_AFFICHE_140, [factureId])).rows[0] ?? null;
  const rangees = (await cx.interroger(SQL_LIGNES_LUES_140, [factureId])).rows;
  const detail = (await cx.interroger(SQL_LIGNES_DETAIL_140, [factureId])).rows;
  let saisieMain = false;
  if ((await cx.interroger(SQL_MAIN_INSTALLEE)).rows[0]?.t === true) saisieMain = (await cx.interroger(SQL_MAIN, [factureId])).rows[0]?.a_la_main === true;
  let tresorerie = false;
  // Installée mais illisible = une erreur (le lot s'arrête) : jamais « pas engagé » par défaut.
  if ((await cx.interroger(SQL_TRESO_INSTALLEE)).rows[0]?.t === true) tresorerie = (await cx.interroger(SQL_TRESO, [factureId])).rows[0]?.engagee === true;
  let negociations = null;
  try {
    await cx.interroger('savepoint negociations_140');
    negociations = Number((await cx.interroger(SQL_NEGOCIATIONS, [factureId])).rows[0]?.n ?? 0);
    await cx.interroger('release savepoint negociations_140');
  } catch { try { await cx.interroger('rollback to savepoint negociations_140'); } catch { /* rien */ } negociations = null; }
  let cadres = {};
  if ((await cx.interroger(SQL_REPERES_INSTALLES)).rows[0]?.t === true) cadres = Object.fromEntries((await cx.interroger(SQL_CADRES, [factureId])).rows.map((r) => [r.nature, Number(r.n)]));
  const derniere = (await cx.interroger(SQL_DERNIERE_FICHE, [factureId])).rows[0] ?? null;
  const sansArticle = Number((await cx.interroger(SQL_SANS_ARTICLE, [factureId])).rows[0]?.n ?? 0);
  // Les numéros des AUTRES factures du même fichier (un PDF qui en porte plusieurs) : sans eux, un cadre de numéro se poserait sur le numéro d'une voisine. Jamais bloquant.
  const autresNumeros = await autresNumerosDuFichier(cx, affiche?.fichier_path, factureId);
  // B6c (141) : avec la migration, « geste » ne dit plus que les gestes de TOUTE la facture ; les lignes touchées font le mélange. Sans elle : rien de plus n'est lu.
  let geste = e.geste === true; let melange = null;
  if ((await cx.interroger(SQL_141_INSTALLEE)).rows[0]?.installee_141 === true) {
    geste = (await cx.interroger(SQL_GESTE_FACTURE_141, [factureId])).rows[0]?.geste_facture === true;
    const l141 = (await cx.interroger(SQL_LIGNES_TOUCHEES_141, [factureId])).rows;
    const touchees = l141.filter((l) => l.raison !== null && l.raison !== undefined && l.raison !== '').map((l) => ({ ligne_id: String(l.id), position: Number(l.position), raison: String(l.raison) }));
    // Toutes les réponses de bon en vigueur dès qu'une ligne est touchée (une ligne corrigée peut AUSSI être dans un bon qui a sa réponse : la base les contrôle toutes).
    const reponsesBons = touchees.length
      ?(await cx.interroger(SQL_REPONSES_BONS_141, [factureId])).rows.map((b) => ({ bon_numero: String(b.bon_numero), lignes_du_bon: (b.lignes_du_bon ?? []).map(String) })) : [];
    melange = { touchees, normalisees: Object.fromEntries(l141.map((l) => [String(l.id), l.designation_normalisee ?? ''])), reponsesBons, nouvellesNormalisees: [] };
  }
  return {
    etat: { statut: e.statut, archivee: e.archivee === true, cles_a_jour: e.cles_a_jour === true, type_corrige: e.type_corrige === true, geste,
      saisie_a_la_main: saisieMain, tresorerie_engagee: tresorerie, fournisseur_id: e.fournisseur_id ?? null, ...(melange ? { melange } : {}) },
    affiche, rangees, detail, negociations, cadres, derniere, sansArticle, autresNumeros,
  };
}

/** L'« avant » (ou l'« après ») complet d'une fiche d'enquête : scan, en-tête, toutes les lignes (valeurs courantes ET lues, champs corrigés, article), bons, cadres par nature. */
const photo = (l) => ({ scan_id: l.affiche?.id ?? null, entete: entete(l.affiche), lignes: l.detail, bons: Array.isArray(l.affiche?.extraction?.bons) ? l.affiche.extraction.bons : [], cadres: l.cadres });

const aDuTexte = async (contenu) => { try { return (await analyserFichier({ nom: 'facture.pdf', octets: new Uint8Array(contenu) })).format === FORMATS.PDF_TEXTE; } catch { return false; } };
/** La lecture du PDF (hors transaction). Rend { document, raison } : document = celui dont l'en-tête est celui du scan affiché, sinon le premier lu par le code. */
async function lirePdf({ lireFacture, stockage, config, espace, affiche }) {
  if (!affiche?.fichier_path) return { raison: 'fichier' };
  // Réserve refusée ou en panne : une exception (rien n'est écrit, aucune fiche d'enquête), jamais la raison « fichier » (reserve-factures.js).
  const fichier = await lireFichierFacture(stockage, config.bucket, affiche.fichier_path);
  if (!fichier) return { raison: 'fichier' };
  let iaDemandee = false;
  const client = { completer: async () => { iaDemandee = true; throw new Error('sans IA'); } };   // porte fermée : rien ne coûte
  let lu = null;
  // Le PDF s'ouvre mais aucune règle ne sait le lire par le code : « seule une IA saurait le lire », jamais « PDF illisible » (un scan pur garde « pdf » : rien n'y est écrit en texte).
  try { lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(fichier.contenu) }, modele: 'aucun', modeleSecours: 'aucun', client, espace, positions: true }); } catch {
    return { raison: iaDemandee && await aDuTexte(fichier.contenu) ? 'besoin_ia' : 'pdf', fichier };
  }
  if (!lu?.ok) return { raison: 'besoin_ia', lu, fichier };
  const documents = documentsRelus(lu);
  if (!documents.length) return { raison: 'besoin_ia', lu, fichier };
  const document = documents.find((d) => !raisonEntete(d.scan, affiche)) ?? documents.find((d) => numeroNu(d.scan.numero) === numeroNu(affiche.numero)) ?? documents[0];
  return { document, lu };
}

// ------------------------------------------------------------------ C3d (23/12/2026) : un SCAN déjà rangé, relu une fois avec la consigne de son fournisseur, sur ordre (relecture-scan-lot.js)
/** Pourquoi AUCUN appel n'est fait pour une facture (liste fermée, pour le rapport du lot seulement : jamais dans une fiche d'enquête). */
export const RAISONS_SANS_APPEL = Object.freeze(['archivee', 'saisie_a_la_main', 'cles', 'rejetee', 'pas_a_valider', 'pas_un_scan_lu_par_ia', 'deja_relue', 'sans_regle', 'fichier', 'pas_un_scan',
  'touchee_par_une_personne', 'cadres_poses', 'bons_deja_lus']);   // les trois dernières : portée « tous les fournisseurs » seulement (`bons_deja_lus` : « bons seulement »)
/** Le moteur fait au plus deux appels pour un scan (`lecture`, puis `lecture_regle`) : un troisième ne part jamais. */
export const APPELS_MAX_SCAN = 2;
const AVERTISSEMENTS_NON_RETENUE = Object.freeze(['relecture_scan_non_retenue', 'relecture_scan_impossible', 'relecture_scan_autre_numero']);
const EMPREINTE = /^[0-9a-f]{64}$/;

/**
 * Les contrôles GRATUITS lus dans la base, avant tout appel (fonction pure). Rend { regle } (la règle du fournisseur qui relit ses scans) ou { raison } (RAISONS_SANS_APPEL).
 * `deja_relue` : le scan affiché a déjà été lu avec une consigne, ou la dernière fiche d'enquête est celle d'une relecture de cette porte (une de ses six raisons, ou la règle du
 * fournisseur notée alors que ce scan ne se lit pas par le code), à la même version des règles et sur le même scan : une relecture payante pour de bon par facture et par version.
 *
 * `tousFournisseurs` (23/12/2026, accord écrit du propriétaire) : TOUT scan non rejeté se relit, avec la consigne de son fournisseur s'il en a une ({ regle }), sinon avec la consigne commune
 * ({ regle: null }), quel que soit l'état de la facture. En échange, une facture qu'une personne a touchée (`etat.entete_corrigee`, type corrigé, geste, ligne touchée) n'est jamais relue, et une
 * facture dont les lignes portent déjà un cadre jaune (`etat.cadres_sur_lignes`) non plus : elle serait gardée après avoir été payée. Deux exceptions, où aucune ligne rangée ne change :
 * une facture de situation à qui il manque « déjà facturé » (`etat.situation_incomplete`, voir `garderSituation` : ses cadres sont reposés à l'identique), et `bonsSeulement` (voir `garderLignesPourBons`).
 * `reemploi` : une lecture déjà payée resert (`reprendreLecturePayee`) : les cadres n'arrêtent plus (leurs lignes gardent leur place, sinon la facture est gardée plus loin), ni un numéro ou un type
 * corrigé par une personne (`autre_champ_corrige` faux : rien d'autre n'est corrigé dans l'en-tête, et la correction survit à un scan neuf ; absent ou illisible = touchée). Un geste sur une ligne arrête toujours.
 */
export function scanRelisible({ etat, affiche, derniere = null, versionRegles, avecAcceptees = false, tousFournisseurs = false, bonsSeulement = false, reemploi = false }) {
  if (etat.archivee) return { raison: 'archivee' };
  if (etat.saisie_a_la_main) return { raison: 'saisie_a_la_main' };
  if (!etat.cles_a_jour) return { raison: 'cles' };
  if (etat.statut === 'refusee') return { raison: 'rejetee' };
  if (!tousFournisseurs && etat.statut !== 'a_valider' && !(avecAcceptees === true && etat.statut === 'acceptee')) return { raison: 'pas_a_valider' };
  const enteteTouche = reemploi && !bonsSeulement ? etat.autre_champ_corrige !== false : etat.entete_corrigee || etat.type_corrige;
  if (tousFournisseurs && (enteteTouche || etat.geste || etat.melange?.touchees?.length)) return { raison: 'touchee_par_une_personne' };
  const extraction = affiche?.extraction;
  if (!extraction || typeof extraction !== 'object' || extraction.lecture !== 'ia') return { raison: 'pas_un_scan_lu_par_ia' };
  const raisonsFiche = versJson(derniere?.raisons) ?? [];
  // Une facture refusée parce que la lecture du pour de bon n'était pas celle de l'essai (« differe_de_l_essai ») n'a rien reçu : elle se reprend par un nouvel essai, à la même version des règles.
  const aReprendre = raisonsFiche.includes('differe_de_l_essai');
  const ficheDeLaPorte = Boolean(derniere) && !aReprendre && (raisonsFiche.some((x) => RAISONS_SCAN.includes(x)) || Boolean(derniere.regle_fournisseur))
    && derniere.version_regles === versionRegles && String(derniere.scan_apres ?? '') === String(affiche.id ?? '');
  if (extraction.regle_fournisseur || ficheDeLaPorte) return { raison: 'deja_relue' };
  const regle = regleDuScanLu({ scan: { extraction } });
  if (!tousFournisseurs) return regle ? { regle } : { raison: 'sans_regle' };
  // Sans règle, la fiche ne porte pas de nom de règle : la relecture payante se reconnaît au repère écrit sur l'analyse, ou à une fiche (même version, même scan) qui n'est pas celle de la
  // relecture GRATUITE d'un scan, laquelle finit toujours par une de ces quatre raisons.
  const ficheGratuite = !derniere || aReprendre || raisonsFiche.some((x) => ['besoin_ia', 'pdf', 'fichier', 'cles'].includes(x));
  if (extraction.relecture?.lecture === 'ia_regle' || (!ficheGratuite && derniere.version_regles === versionRegles && String(derniere.scan_apres ?? '') === String(affiche.id ?? ''))) return { raison: 'deja_relue' };
  if (bonsSeulement && Array.isArray(extraction.bons) && extraction.bons.length) return { raison: 'bons_deja_lus' };
  if (etat.cadres_sur_lignes && !bonsSeulement && !etat.situation_incomplete && !reemploi) return { raison: 'cadres_poses' };
  return { regle: regle ?? null };
}

/**
 * L'EMPREINTE d'une lecture (SHA-256) : le type, le nombre de lignes et, par position, référence, quantité, unité, prix, remise, montant et taux de TVA (jamais la désignation, qui varie
 * d'un tour à l'autre). Elle sert à dire que deux lectures portent les MÊMES VALEURS (« identique »), jamais à permettre une écriture : voir `empreinteEssai`.
 */
export function empreinteLecture({ scan, lignes = [] }) {
  const parLigne = lignes.map((l) => { const c = ligneComparable(l); return [c.reference, c.quantite, c.unite, c.prix, c.remise, c.montant, c.tva]; });
  return createHash('sha256').update(JSON.stringify([scan?.type_document === 'avoir' ? 'avoir' : 'facture', lignes.length, parLigne])).digest('hex');
}

/** Une désignation comparée sans tenir compte des accents, de la casse ni des espaces ; tout le reste (un mot, un chiffre, un signe) doit être le même. */
const memeLibelle = (v) => texte(v).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\s+/g, ' ');
/** Les mots d'un libellé (sans accents ni casse) ; pour une taxe, sans l'habillage : « (taux 0,33 %) », « Montant », « Total », « HT ». */
const motsDe = (v) => memeLibelle(v).match(/[A-Z0-9]+/g) ?? [];
const motsDeTaxe = (v) => motsDe(memeLibelle(v).replace(/\(\s*TAUX[^()]*\)/g, ' ')).filter((m) => !['MONTANT', 'TOTAL', 'HT'].includes(m));
/** Les taux de TVA en vigueur : le taux de la taxe elle-même (« 0,33 % »), rangé un jour à la place de celui de la TVA, n'est pas repris sous un autre nom. */
const TAUX_DE_TVA = Object.freeze([0, 2.1, 5.5, 10, 20]);
/** Deux libellés de la MÊME taxe : les deux disent « taxe » (ou sont une éco-contribution), les mots de l'un sont tous dans l'autre, et aucun chiffre ne diffère. */
function memeTaxe(a, b) {
  const x = motsDeTaxe(a); const y = motsDeTaxe(b);
  if (![[a, x], [b, y]].every(([v, m]) => m.includes('TAXE') || m.includes('TAXES') || estEcoContribution(v))) return false;
  const [court, long] = (x.length <= y.length ? [x, y] : [y, x]).map((m) => new Set(m));
  return court.size > 0 && [...court].every((m) => long.has(m)) && [...long].every((m) => court.has(m) || !/\d/.test(m));
}

/**
 * LE TAUX DE TVA DÉJÀ RANGÉ (23/12/2026) : l'IA rend le taux d'une ligne de taxe ou de frais une fois sur deux (« 20 » ou vide), et toute la relecture était refusée (« recul ») pour ce seul vide.
 * Quand la relecture ne rend PAS le taux d'une ligne, celui de la même ligne rangée est gardé. Jamais inventé : il vient toujours d'une ligne rangée de même montant (au centime) et de même
 * désignation, dont aucune autre valeur rangée ne change ni ne se vide (une valeur vide peut se remplir). Des lignes en double : même nombre avant et après, et un seul taux entre elles.
 * Une ligne de TAXE dont l'IA change le nom (« Taxe affectée (taux 0,33 %) » devenu « Montant taxe affectée ») se reconnaît à son montant : non nul, porté par UNE seule ligne avant et après,
 * deux libellés de la même taxe (`memeTaxe`), et un vrai taux de TVA (`TAUX_DE_TVA`).
 * Dans le doute, rien n'est gardé et le jugement « recul » refuse comme avant. Un taux RENDU par la relecture n'est jamais remplacé. Rend { lignes (neuves), gardes: [positions] }.
 */
export function garderTauxRanges(lignes = [], rangees = []) {
  const cle = (l) => (centimes(l.montant_ht) === null || !memeLibelle(l.designation) ? null : canonique([centimes(l.montant_ht), memeLibelle(l.designation)]));
  const parCle = (liste) => liste.reduce((m, l) => { const k = cle(l); if (k !== null) m.set(k, [...(m.get(k) ?? []), l]); return m; }, new Map());
  const avant = parCle(rangees); const apres = parCle(lignes);
  const reste = (ancienne, neuve) => {
    const a = ligneComparable(ancienne); const b = ligneComparable(neuve);
    return ['reference', 'quantite', 'unite', 'prix', 'remise'].every((k) => a[k] === null || a[k] === '' || (k === 'remise' && a[k] === 0) || a[k] === b[k]);
  };
  const gardes = [];
  const seule = (liste, c) => { const l = liste.filter((x) => centimes(x.montant_ht) === c); return l.length === 1 ? l[0] : null; };
  const taxeRenommee = (l) => {
    const c = centimes(l.montant_ht);
    const r = c ? seule(rangees, c) : null;
    return r && seule(lignes, c) && TAUX_DE_TVA.includes(nombre(r.taux_tva)) && memeTaxe(r.designation, l.designation) ? [r] : [];
  };
  const sortie = lignes.map((l, i) => {
    const k = cle(l);
    const memes = k === null ? [] : avant.get(k) ?? taxeRenommee(l);
    if (nombre(l.taux_tva) !== null || !memes.length || memes.length !== apres.get(k).length) return l;
    const taux = nombre(memes[0].taux_tva);
    if (taux === null || !memes.every((r) => nombre(r.taux_tva) === taux && reste(r, l))) return l;
    // Relecture Fable du 23/12 : une jumelle que la relecture rend avec un AUTRE taux que le taux rangé : c'est un doute, rien n'est gardé.
    if (!apres.get(k).every((n) => nombre(n.taux_tva) === null || nombre(n.taux_tva) === taux)) return l;
    gardes.push(i + 1);
    return { ...l, taux_tva: taux };
  });
  return { lignes: sortie, gardes };
}

/** Les valeurs d'une ligne rangée, telles qu'une lecture les rend (les huit colonnes, rien d'autre). */
const commeLue = (r) => ({ reference_fournisseur: texte(r.reference_fournisseur) || null, designation: r.designation ?? null, quantite: nombre(r.quantite), unite: texte(r.unite) || null,
  prix_unitaire_ht: nombre(r.prix_unitaire_ht), remise_pct: nombre(r.remise_pct), montant_ht: nombre(r.montant_ht), taux_tva: nombre(r.taux_tva) });
const memesNombres = (a, b) => ['quantite', 'prix', 'remise', 'montant'].every((k) => a[k] === b[k]);
const uniteNue = (v) => { const u = memeLibelle(v); return ['HEURE', 'HEURES'].includes(u) ? 'H' : u; };

/**
 * INTÉRIM (23/12/2026) : la relecture rend les mêmes rangées, mais sans l'unité (« repas ») ni le contrat (« Ctr:… ») déjà rangés, avec un libellé plus court ; elle apporte seulement ses BLOCS
 * (une personne, une semaine). Alors les lignes rangées restent TOUTES telles quelles (contrat, unité, libellé, article) et la facture est seulement complétée de ses blocs.
 * Vrai seulement si TOUT est prouvé : des blocs d'intérim (`type` INT) et rien d'autre ; même nombre de lignes ; à chaque position, quantité, prix, remise et montant identiques ; la relecture
 * n'apporte ni référence, ni unité, ni taux ; son libellé commence par un mot du libellé rangé (« Hrs », « Prime », « Intempérie ») ; le contrat du bloc n'en contredit aucun ; et une valeur
 * rangée serait perdue. Ce que la relecture dirait de plus dans un libellé (une date) n'est pas repris : la ligne rangée ne change pas du tout.
 */
export function lignesInterimAGarder(document, rangees = []) {
  const lignes = document?.lignes ?? []; const bons = document?.scan?.extraction?.bons;
  if (!lignes.length || lignes.length !== rangees.length || !Array.isArray(bons) || !bons.length || !bons.every((b) => b?.type === 'INT')) return false;
  let perdue = false;
  return lignes.every((l, i) => {
    const r = rangees[i];
    const a = ligneComparable(r); const b = ligneComparable(l);
    const ref = b.reference === '' || b.reference === a.reference; const unite = b.unite === '' || uniteNue(b.unite) === uniteNue(a.unite); const tva = b.tva === null || b.tva === a.tva;
    if (!memesNombres(a, b) || !ref || !unite || !tva) return false;
    if (!motsDe(l.designation).length || !motsDe(r.designation).includes(motsDe(l.designation)[0])) return false;
    const contrat = /^CTR ?: ?(.+)$/.exec(a.reference)?.[1];
    if (contrat && bons.some((x) => x.premiere_ligne <= i + 1 && i + 1 <= x.derniere_ligne && texte(x.contrat) !== '' && texte(x.contrat).toUpperCase() !== contrat)) return false;
    if ((a.reference && !b.reference) || (a.unite && !b.unite) || (a.tva !== null && b.tva === null)) perdue = true;
    return true;
  }) && perdue;
}

const ecosDe = (liste) => liste.filter((l) => estEcoContribution(l.designation));
const totalCentimes = (liste) => liste.reduce((t, l) => t + (centimes(l.montant_ht) ?? NaN), 0);
/** La relecture réunit-elle les éco-taxes rangées article par article ? (moins de lignes d'éco-taxe, pour le même total au centime) */
export function ecoTaxesReunies(lignes = [], rangees = []) {
  const avant = ecosDe(rangees); const apres = ecosDe(lignes);
  return avant.length > apres.length && apres.length > 0 && totalCentimes(avant) === totalCentimes(apres);
}
/**
 * LE DÉTAIL DES ÉCO-TAXES DÉJÀ RANGÉ (23/12/2026) : l'IA prend le total « Eco Taxe » du bas de page à la place de l'éco-taxe de chaque article. Le détail rangé reprend sa place, derrière son
 * article, et la ligne du total s'en va : rien n'est inventé, le détail fait ce total au centime. Seulement si toutes les AUTRES lignes sont les mêmes, dans le même ordre (montant ; quantité, prix
 * et remise identiques ou encore vides), et si chaque éco-taxe rangée suit un article. Les bons et le relevé des montants suivent les nouvelles positions (l'éco-taxe va avec le bon de son article).
 * Un autre relevé par position, un bon qui ne se replace pas : null (la facture est alors gardée telle quelle, `ecoTaxesReunies`). Rend { ...document, eco_taxes_gardees: [positions] } ou null.
 */
export function garderEcoTaxes(document, rangees = []) {
  const lignes = document?.lignes ?? []; const extraction = document?.scan?.extraction ?? {};
  const [total, ...reste] = ecosDe(lignes);
  if (!ecoTaxesReunies(lignes, rangees) || reste.length || nombre(total.montant_ht) === 0) return null;
  if (RELEVES_PAR_POSITION.some((c) => !['bons', 'lignes_lues'].includes(c) && extraction[c] !== undefined && extraction[c] !== null)) return null;
  const estEco = rangees.map((r) => estEcoContribution(r.designation));
  if (estEco.some((e, i) => e && (i === 0 || estEco[i - 1]))) return null;   // une éco-taxe sans article juste au-dessus : ce n'est pas un détail par article
  const autres = lignes.map((l, i) => ({ l, i })).filter(({ l }) => l !== total);
  const articles = rangees.filter((_, i) => !estEco[i]);
  const pareil = (r, l) => { const a = ligneComparable(r); const b = ligneComparable(l);
    return a.montant !== null && a.montant === b.montant && ['quantite', 'prix'].every((k) => a[k] === null || a[k] === b[k]) && (a.remise === 0 || a.remise === b.remise); };
  if (autres.length !== articles.length || !articles.every((r, k) => pareil(r, autres[k].l))) return null;
  const sortie = []; const place = new Map(); const gardes = [];
  let k = 0;
  for (const [i, r] of rangees.entries()) {
    if (estEco[i]) { sortie.push(commeLue(r)); gardes.push(i + 1); } else { sortie.push(autres[k].l); place.set(autres[k].i + 1, i + 1); k += 1; }
  }
  const neuve = { ...extraction };
  if (Array.isArray(extraction.bons)) {
    neuve.bons = extraction.bons.map((b) => {
      const siennes = [...place.keys()].filter((p) => p >= b?.premiere_ligne && p <= b?.derniere_ligne).map((p) => place.get(p));
      if (!siennes.length) return null;
      const fin = Math.max(...siennes);
      return { ...b, premiere_ligne: Math.min(...siennes), derniere_ligne: estEco[fin] ? fin + 1 : fin };   // estEco[fin] : la ligne d'après (positions à partir de 1)
    });
    if (neuve.bons.includes(null)) return null;
  }
  if (extraction.lignes_lues !== undefined && extraction.lignes_lues !== null) {
    if (!Array.isArray(extraction.lignes_lues) || extraction.lignes_lues.length !== lignes.length) return null;
    const lues = new Map([...place].map(([de, a]) => [a, extraction.lignes_lues[de - 1]]));
    neuve.lignes_lues = sortie.map((l, i) => (lues.has(i + 1) ? lues.get(i + 1) : nombre(l.montant_ht)));
  }
  return { ...document, lignes: sortie, scan: { ...document.scan, extraction: neuve }, eco_taxes_gardees: gardes };
}

/** Une ligne « déjà facturé » : le cumul des situations d'avant, que le papier retire. */
const RE_DEJA_FACTURE = /\b(?:cumuls?|situations?|factures?|facturations?|avancements?) (?:anterieure?s?|precedente?s?)\b|\bdeja factures?\b/;
const motsNus = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Le même article sous deux libellés : tous les mots du plus court sont dans l'autre (« Phase étude » et « Phase étude, situation 4 »). */
function memeArticle(a, b) {
  const [court, long] = [motsDe(a), motsDe(b)].sort((x, y) => x.length - y.length);
  return court.length > 0 && court.every((m) => long.includes(m));
}
/** Une facture de SITUATION dont les lignes rangées dépassent le total HT : « déjà facturé » n'a pas été lu. (centimes exacts, jamais un avoir) */
export function situationIncomplete(rangees = [], affiche = null) {
  const ht = centimes(affiche?.montant_ht);
  return affiche?.type_document !== 'avoir' && ht !== null && rangees.length > 0 && rangees.every((r) => centimes(r.montant_ht) !== null) && totalCentimes(rangees) > ht && avancementEnPourcentage(rangees);
}
/**
 * FACTURE DE SITUATION (23/12/2026) : le papier compte « quantité × prix × pourcentage », puis retire ce qui est déjà facturé. La relecture trouve la ligne à retirer, mais elle divise parfois le prix
 * par 100 (« 65 × 10 € » pour « 65 % × 1 000 € »). Alors les lignes rangées restent TOUTES telles quelles (leur prix est celui du papier) et SEULES les lignes « déjà facturé » s'ajoutent, à la fin.
 * Vrai seulement si TOUT est prouvé : la facture rangée dépasse son total HT ; mêmes lignes dans le même ordre (montant au centime, même article) ; sur chaque ligne rangée, quantité × prix, ou
 * quantité × prix / 100 pour une unité « % », fait le montant ; les lignes en plus sont négatives, sans quantité ni prix, et disent « déjà facturé » ; et la somme fait le total HT AU CENTIME.
 * Des bons ou un relevé par position, d'un côté ou de l'autre : null. Dans le doute, null : la facture est gardée (`avancementEnPourcentage`). Rend { ...document, situation_gardee: nombre de lignes gardées }.
 */
export function garderSituation(document, rangees = [], affiche = null) {
  const lignes = document?.lignes ?? []; const extraction = document?.scan?.extraction ?? {};
  const plus = lignes.slice(rangees.length);
  if (!situationIncomplete(rangees, affiche) || document.scan?.type_document === 'avoir' || !plus.length || plus.length > 3) return null;
  const releve = (ex) => RELEVES_PAR_POSITION.some((c) => c !== 'lignes_lues' && (Array.isArray(ex?.[c]) ? ex[c].length : ex?.[c] !== undefined && ex?.[c] !== null));
  if (releve(extraction) || releve(affiche.extraction)) return null;
  const juste = (r) => {
    const [q, p, m] = [nombre(r.quantite), nombre(r.prix_unitaire_ht), centimes(r.montant_ht)];
    if (q === null || p === null || nombre(r.remise_pct)) return false;
    return Math.abs(centimes(q * p) - m) <= 1 || (RE_POURCENT.test(String(r.unite ?? '')) && Math.abs(centimes((q * p) / 100) - m) <= 1);
  };
  if (!rangees.every((r, i) => centimes(lignes[i].montant_ht) === centimes(r.montant_ht) && memeArticle(r.designation, lignes[i].designation) && juste(r))) return null;
  if (!plus.every((l) => centimes(l.montant_ht) < 0 && nombre(l.quantite) === null && nombre(l.prix_unitaire_ht) === null && RE_DEJA_FACTURE.test(motsNus(l.designation)))) return null;
  const sortie = [...rangees.map(commeLue), ...plus];
  if (!sommeExacte(sortie, affiche)) return null;
  return { ...document, lignes: sortie, scan: { ...document.scan, extraction: { ...extraction, ...(extraction.lignes_lues ? { lignes_lues: sortie.map((l) => nombre(l.montant_ht)) } : {}) } }, situation_gardee: rangees.length };
}

/** Chaque bon a un numéro et des positions justes (entre 1 et `n`), dans l'ordre, sans se recouvrir. */
function bonsBienPlaces(bons, n) {
  let fin = 0;
  for (const b of bons) {
    if (typeof b?.numero !== 'string' || !b.numero.trim() || !Number.isInteger(b.premiere_ligne) || !Number.isInteger(b.derniere_ligne)) return false;
    if (b.premiere_ligne <= fin || b.derniere_ligne < b.premiere_ligne || b.derniere_ligne > n) return false;
    fin = b.derniere_ligne;
  }
  return true;
}
/**
 * LIGNES COMPLÉTÉES (23/12/2026, seulement au RÉEMPLOI d'une lecture déjà payée) : les lignes rangées restent, et la lecture ne corrige que trois choses, chacune prouvée par un calcul au centime :
 *   1. une quantité ou un prix encore VIDE est rempli (avec l'unité si elle est vide), si quantité × prix fait le montant ;
 *   2. un prix rangé qui ne fait pas le montant (le prix avant remise) devient le prix lu, si la quantité est la même et si quantité × prix lu fait le montant ;
 *   3. UNE éco-taxe rangée en trop (imprimée « dont écotaxe » : elle est déjà dans le prix) s'en va, si elle fait exactement ce que la somme dépasse du total HT et si la lecture ne l'a pas comme ligne.
 * Tout le reste doit être pareil : même nombre de lignes, dans le même ordre, même montant, même article ; la somme fait le total HT AU CENTIME. Une ligne avec une remise n'est jamais changée.
 * Des bons ou un relevé par position déjà rangés : null (ils seraient perdus). Au moindre doute, ou s'il n'y a rien à corriger : null.
 * Rend { ...document, lignes_completees: [positions changées, après retrait], taxe_retiree?: position d'avant }.
 */
export function garderLignesCompletees(document, rangees = [], affiche = null) {
  const lignes = document?.lignes ?? []; const extraction = document?.scan?.extraction ?? {};
  const releve = (c) => { const v = affiche?.extraction?.[c]; return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null; };
  if (!lignes.length || RELEVES_PAR_POSITION.some((c) => c !== 'lignes_lues' && releve(c))) return null;
  let gardees = [...rangees]; let taxe = null;
  if (lignes.length === rangees.length - 1) {
    const enTrop = totalCentimes(rangees) - (centimes(affiche?.montant_ht) ?? NaN);
    const taxes = ecosDe(rangees).filter((r) => centimes(r.montant_ht) === enTrop);
    if (!(enTrop > 0) || taxes.length !== 1 || ecosDe(lignes).length !== ecosDe(rangees).length - 1) return null;
    taxe = rangees.indexOf(taxes[0]) + 1;
    gardees = rangees.filter((r) => r !== taxes[0]);
  }
  if (lignes.length !== gardees.length || !sommeExacte(gardees, affiche)) return null;
  const fait = (q, prix, m, ecart = 0) => q !== null && prix !== null && Math.abs(centimes(q * prix) - centimes(m)) <= ecart;
  const changees = [];
  const sortie = gardees.map((r, i) => {
    const l = lignes[i]; const c = commeLue(r);
    const a = ligneComparable(r); const b = ligneComparable(l);
    if (a.montant === null || a.montant !== b.montant || !(a.reference && b.reference ? a.reference === b.reference : memeArticle(r.designation, l.designation))) return null;
    if (a.remise || b.remise || fait(c.quantite, c.prix_unitaire_ht, c.montant_ht, 1)) return c;   // déjà juste (un arrondi d'un centime compris)
    const [q, prix] = [nombre(l.quantite), nombre(l.prix_unitaire_ht)];
    const complete = c.quantite !== null && c.prix_unitaire_ht !== null;
    if (!fait(q, prix, c.montant_ht)) return complete ? null : c;   // un prix rangé faux que la lecture n'explique pas : doute
    if ((c.quantite !== null && c.quantite !== q) || (!complete && c.prix_unitaire_ht !== null && a.prix !== b.prix)) return null;
    if (c.unite !== null && b.unite !== '' && uniteNue(c.unite) !== uniteNue(l.unite)) return null;
    changees.push(i + 1);
    return { ...c, quantite: q, prix_unitaire_ht: prix, unite: c.unite ?? (complete ? null : texte(l.unite) || null) };
  });
  if (sortie.includes(null) || (!changees.length && taxe === null)) return null;
  const autres = Object.fromEntries(Object.entries(extraction).filter(([c]) => !RELEVES_140.includes(c)));
  const bons = Array.isArray(extraction.bons) && extraction.bons.length && bonsBienPlaces(extraction.bons, sortie.length) ? { bons: extraction.bons } : {};
  return { ...document, lignes: sortie, scan: { ...document.scan, extraction: { ...autres, ...bons, lignes_lues: sortie.map((l) => nombre(l.montant_ht)) } }, lignes_completees: changees, ...(taxe === null ? {} : { taxe_retiree: taxe }) };
}

/**
 * « BONS SEULEMENT » (23/12/2026) : la relecture ne sert qu'à lire les BONS ; les lignes rangées (leur détail d'éco-taxes, leurs articles, leurs cadres jaunes) restent TOUTES telles quelles.
 * Les bons se rangent par position de ligne : il faut donc le même nombre de lignes (le détail des éco-taxes remis à sa place d'abord, `garderEcoTaxes`), et à chaque position le même montant, le même
 * article (référence, sinon libellé), et une quantité, un prix et une remise identiques ou vides d'un côté. Chaque bon a un numéro et des positions justes, dans l'ordre, sans se recouvrir.
 * De la relecture, seuls les bons et le relevé des montants sont gardés. Le moindre écart, ou aucun bon : null (rien n'est écrit).
 */
export function garderLignesPourBons(document, rangees = []) {
  const d = garderEcoTaxes(document, rangees) ?? document;
  const lignes = d?.lignes ?? []; const extraction = d?.scan?.extraction ?? {}; const bons = extraction.bons;
  if (!lignes.length || lignes.length !== rangees.length || !Array.isArray(bons) || !bons.length) return null;
  const pareil = (r, l) => {
    const a = ligneComparable(r); const b = ligneComparable(l);
    return a.montant !== null && a.montant === b.montant && (a.reference && b.reference ? a.reference === b.reference : memeArticle(r.designation, l.designation))
      && ['quantite', 'prix'].every((k) => a[k] === null || b[k] === null || a[k] === b[k]) && (!a.remise || !b.remise || a.remise === b.remise);
  };
  if (!rangees.every((r, i) => pareil(r, lignes[i]))) return null;
  if (!bonsBienPlaces(bons, lignes.length)) return null;
  const autres = Object.fromEntries(Object.entries(extraction).filter(([c]) => !RELEVES_140.includes(c)));
  const { eco_taxes_gardees: _, ...reste } = d;
  return { ...reste, lignes: rangees.map(commeLue), lignes_rangees_gardees: true, scan: { ...d.scan, extraction: { ...autres, bons, lignes_lues: rangees.map((r) => nombre(r.montant_ht)) } } };
}

/**
 * CE QUI EST DÉJÀ RANGÉ ET QUE LA RELECTURE NE REND PAS (à l'essai seulement) : les lignes d'intérim entières, sinon le détail des éco-taxes, puis les taux de TVA. Une facture qu'une personne a
 * touchée (`touchee`) garde le chemin d'avant pour les deux premiers : seules ses lignes touchées sont gardées, par le mélange.
 */
export function garderValeursRangees(document, rangees = [], { touchee = false, affiche = null } = {}) {
  const situation = touchee ? null : garderSituation(document, rangees, affiche);
  if (situation) return situation;
  if (!touchee && lignesInterimAGarder(document, rangees)) return { ...document, lignes: rangees.map(commeLue), lignes_rangees_gardees: true };
  const d = (touchee ? null : garderEcoTaxes(document, rangees)) ?? document;
  const t = garderTauxRanges(d.lignes, rangees);
  return t.gardes.length ? { ...d, lignes: t.lignes, taux_tva_gardes: t.gardes } : d;
}
/** Ce qui vient de la lecture d'avant dans un document relu (rangé avec l'essai, dit dans l'analyse) : jamais présenté comme relu. */
const marquesGardees = (d) => ({ ...(d.taux_tva_gardes?.length ? { taux_tva_gardes: d.taux_tva_gardes } : {}), ...(d.eco_taxes_gardees?.length ? { eco_taxes_gardees: d.eco_taxes_gardees } : {}),
  ...(d.lignes_rangees_gardees ? { lignes_rangees_gardees: true } : {}), ...(d.situation_gardee ? { situation_gardee: d.situation_gardee } : {}),
  ...(d.lignes_completees ? { lignes_completees: d.lignes_completees } : {}), ...(d.taxe_retiree ? { taxe_retiree: d.taxe_retiree } : {}), ...(d.reemploi ? { reemploi: d.reemploi } : {}) });
/** Chaque ligne rangée garde sa position (rien ne s'en va, rien ne s'intercale) : ses cadres jaunes se reposent à l'identique. */
const memesPlaces = (d) => Boolean(d?.situation_gardee) || (Array.isArray(d?.lignes_completees) && !d.taxe_retiree);

/** Ce qu'il faut garder d'une lecture payée pour l'écrire plus tard TELLE QUELLE (données de facture : jamais dans un rapport, un journal ni le dépôt). */
const documentARanger = (d) => JSON.parse(JSON.stringify({ format: d.format, regle_fournisseur: d.regle_fournisseur ?? null, avertissements: d.avertissements ?? [], scan: d.scan, lignes: d.lignes ?? [],
  ...marquesGardees(d) }));
/**
 * L'EMPREINTE D'UN ESSAI (SHA-256) : TOUT ce qui serait écrit (en-tête, type, analyse avec ses bons, chaque ligne avec sa désignation), plus le fichier, le scan affiché et la version des règles.
 * Le pour de bon ne rappelle pas l'IA (d'un appel à l'autre elle rend « 20 » ou vide, « 0 » ou vide) : il écrit la lecture rangée par l'essai, si elle a encore l'empreinte du rapport.
 */
export function empreinteEssai({ scan_affiche, fichier, version_regles, document }) {
  return createHash('sha256').update(canonique({ scan_affiche, fichier, version_regles, document })).digest('hex');
}
const empreinteFichier = (contenu) => createHash('sha256').update(contenu).digest('hex');
/** La lecture rangée par l'essai, prête à écrire. Le PDF, le scan affiché ou les règles ont changé, ou la lecture n'est plus celle du rapport : refus, rien n'est écrit (il faut un nouvel essai). */
function reprendreLectureEssai({ ia, contenu, affiche, versionRegles, regle }) {
  const l = ia.lectureEssai;
  const perimee = l.fichier !== empreinteFichier(contenu) || String(l.scan_affiche) !== String(affiche.id) || l.version_regles !== versionRegles || (l.document?.regle_fournisseur ?? null) !== (regle?.id ?? null);
  if (perimee) throw new ErreurPorte(409, 'lecture_essai_perimee', 'La facture ou les règles de lecture ont changé depuis l\'essai : refais l\'essai.');
  if (empreinteEssai(l) !== ia.empreinteAttendue) throw new ErreurPorte(409, 'lecture_essai_differente', 'La lecture rangée n\'est pas celle du rapport de l\'essai : refais l\'essai.');
  return { document: l.document, appels: 0 };
}

/** Ce dont dépend un réemploi : les lignes rangées et les corrections d'en-tête d'une personne. Changé entre l'essai et l'écriture : rien n'est écrit. */
const empreinteAvant = (rangees, corrections) => createHash('sha256').update(canonique([rangees.map(commeLue), corrections])).digest('hex');
/**
 * LE RÉEMPLOI (23/12/2026) : un ESSAI GRATUIT à partir d'une lecture DÉJÀ PAYÉE par un essai d'avant. Le code a appris depuis (« déjà facturé », « bons seulement », lignes complétées) : la lecture
 * est repassée par les gardes d'aujourd'hui, sans appel à l'IA, et un nouvel essai est rangé ; le pour de bon l'écrit comme un autre. La lecture doit être celle du rapport d'avant (son empreinte, avec
 * SA version des règles), sur le même PDF, le même scan affiché et la même règle de fournisseur, et n'avoir rien reçu d'une ancienne garde. Seule la version des règles a le droit d'avoir changé :
 * c'est pourquoi une lecture reprise ne remplace JAMAIS une ligne par elle-même. Il faut une des trois gardes qui gardent les lignes rangées ; sinon, rien.
 */
function reprendreLecturePayee({ ia, contenu, avant, regle, corrections }) {
  const l = ia.lectureEssai;
  const perimee = l.fichier !== empreinteFichier(contenu) || String(l.scan_affiche) !== String(avant.affiche.id) || (l.document?.regle_fournisseur ?? null) !== (regle?.id ?? null);
  if (perimee) throw new ErreurPorte(409, 'lecture_essai_perimee', 'La facture a changé depuis l\'essai : cette lecture ne peut pas resservir.');
  if (empreinteEssai(l) !== ia.empreinteAttendue) throw new ErreurPorte(409, 'lecture_essai_differente', 'La lecture rangée n\'est pas celle du rapport de l\'essai.');
  let d = l.document;
  if (Object.keys(marquesGardees(d)).length) return undefined;
  const parPersonne = Object.keys(corrections).length > 0;
  if (ia.bonsSeulement === true) d = garderLignesPourBons(d, avant.rangees);
  else {
    // Ce qu'une personne a corrigé fait foi : le numéro lu ne compte plus ; le type lu doit être le sien. Le scan rangé, lui, ne change pas : ni son numéro, ni son type.
    if (corrections.type_document !== undefined && (d.scan.type_document === 'avoir' ? 'avoir' : 'facture') !== corrections.type_document) return undefined;
    const scan = { ...d.scan, ...(corrections.numero === undefined ? {} : { numero: avant.affiche.numero }), ...(corrections.type_document === undefined ? {} : { type_document: avant.affiche.type_document }) };
    d = (parPersonne ? null : garderSituation(d, avant.rangees, avant.affiche)) ?? garderLignesCompletees({ ...d, scan }, avant.rangees, avant.affiche);
  }
  return d ? { ...d, reemploi: { version_lecture: l.version_regles, avant: empreinteAvant(avant.rangees, corrections) } } : undefined;
}

/** Un oubli du programme qui appelle est une erreur de programmation : rien n'est lu ni payé. */
function verifierIa(ia, { ecrire, espace }) {
  if (ia.compter === true) {
    if (ecrire) throw new TypeError('relireParCode : « compter » n\'écrit jamais');
    return;
  }
  if (typeof ia.jugerRecul !== 'function') throw new TypeError('relireParCode : ia.jugerRecul obligatoire');
  if (ecrire) {   // le pour de bon n'appelle jamais l'IA : il écrit la lecture de l'essai
    if (!EMPREINTE.test(String(ia.empreinteAttendue ?? ''))) throw new TypeError('relireParCode : empreinte de l\'essai obligatoire pour écrire');
    if (!ia.lectureEssai || typeof ia.lectureEssai !== 'object') throw new TypeError('relireParCode : lecture de l\'essai obligatoire pour écrire');
    return;
  }
  if (ia.reemploi === true) {   // un essai gratuit : aucun client, aucun appel possible
    if (ia.tousFournisseurs !== true || !EMPREINTE.test(String(ia.empreinteAttendue ?? '')) || !ia.lectureEssai || typeof ia.lectureEssai !== 'object') throw new TypeError('relireParCode : réemploi : portée, empreinte et lecture payée obligatoires');
    return;
  }
  if (typeof ia.noterCout !== 'function') throw new TypeError('relireParCode : ia.noterCout obligatoire');
  if (typeof ia.client?.completer !== 'function' || !ia.modele || !ia.modeleSecours || !ia.robot) throw new TypeError('relireParCode : client, modèles et robot obligatoires');
  if (!espace?.siren) throw new TypeError('relireParCode : identité de l\'espace obligatoire');
}

/**
 * LA LECTURE PAYANTE d'un scan : le moteur tel quel (première lecture, puis relecture avec la consigne et toutes ses gardes). Chaque appel est noté AVANT le suivant et avant toute autre
 * écriture, même quand le moteur lève (un appel coupé y figure avec un coût vide). Rend { document, appels } si le moteur a GARDÉ sa relecture avec la règle attendue, sinon { appels }.
 */
async function lireScanAvecConsigne({ lireFacture, ia, config, espace, contenu, regle, factureId, acces, debut }) {
  let notes = 0; let partis = 0; let trop = false; let panneCout = null;
  const recus = [];
  const noter = async (liste) => {
    for (const appel of liste.slice(notes)) {
      await ia.noterCout({ acces, config, robot: ia.robot, factureId, appel, rang: notes + 1, debut });
      notes += 1;
    }
  };
  const client = { completer: async (demande) => {
    if (partis >= APPELS_MAX_SCAN) { trop = true; throw new Error('un appel de trop pour un scan'); }
    partis += 1;
    const reponse = await ia.client.completer(demande);
    recus.push(reponse);
    return reponse;
  } };
  let lu;
  try {
    lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(contenu) }, modele: ia.modele, modeleSecours: ia.modeleSecours, delais: ia.delais ?? null, client, espace, positions: true,
      // Le moteur avale une erreur levée ici : elle est gardée, et relevée plus bas (un coût pas noté arrête le lot).
      noterAppels: async (liste) => { try { await noter(liste); } catch (e) { panneCout = e; throw e; } } });
  } catch (e) {
    // Le moteur donne ses appels (`e.appels`) ; une autre erreur : les réponses reçues sont notées avec un coût inconnu.
    await noter(Array.isArray(e?.appels) ? e.appels : [...Array(notes).fill(null), ...recus.slice(notes).map((r, i) => ({ etape: notes + i === 0 ? 'lecture' : 'lecture_regle', modele: r?.modele ?? ia.modeleSecours,
      jetons_entree: r?.jetons_entree ?? null, jetons_sortie: r?.jetons_sortie ?? null, id: r?.id ?? null, cout_eur: null, taux_usd_eur: null, date_taux: null }))]);
    throw e;
  }
  const appels = Array.isArray(lu?.appels) ? lu.appels : [];
  await noter(appels);
  if (panneCout) throw panneCout;
  if (trop || appels.length > APPELS_MAX_SCAN) throw new Error('relecture d\'un scan : plus de deux appels');
  const garde = lu?.ok === true && lu.format === FORMATS.PDF_SCANNE && (lu.regle_fournisseur ?? null) === (regle?.id ?? null) && lu.scan?.extraction?.lecture === 'ia' && !(lu.autres ?? []).length
    && !(lu.avertissements ?? []).some((a) => AVERTISSEMENTS_NON_RETENUE.includes(a));
  return { appels: appels.length, ...(garde ? { document: lu } : {}) };
}

/** Le type, avant toute autre question : un avoir rangé ne devient jamais une facture ; une facture ne devient un avoir qu'avec la preuve imprimée relevée par le moteur. */
function raisonType(document, affiche) {
  const lu = document.scan.type_document === 'avoir'; const range = affiche.type_document === 'avoir';
  if (range && !lu) return 'avoir_garde';
  if (!range && lu && !(document.avertissements ?? []).includes('relecture_scan_avoir')) return 'avoir_sans_preuve';
  return null;
}

// Les lignes d'une facture qui ont un article, avec le sort de leur lien si les lignes $2 (hors lignes gardées $3) les remplaçaient. LE MÊME calcul que relecture_code_remplacer_lignes (141) :
// le lien est reporté « par la clé » (référence en majuscules, désignation et unité normalisées PAR LA BASE) si toutes les anciennes lignes de la clé ont le même article.
// `travaille` : l'article porte le travail d'une personne (regroupement en cours, nature choisie, décision de hausse en cours). Lecture seule, sous la porte.
// `retrouve` (23/12/2026) : le lien n'est pas reporté par la clé (le libellé a changé), mais `relier_lignes_relues` rendra ce MÊME article aux nouvelles lignes. Mêmes conditions que la base : facture à
// traiter = son SIREN désigne UN SEUL fournisseur, celui de l'article ; sinon = le fournisseur rangé sur la facture ; une ligne au libellé vide ne compte pas (la base la saute) ; et même référence, par la règle de la base elle-même (`reference_utile`, comme `article_pour_ligne`) ; et l'article n'a pas moins de lignes qu'avant. Un article sans référence n'est jamais dit retrouvé.
export const SQL_LIENS_RELUS = 'with anciennes as (select l.id, a.article_fournisseur_id as article, '
  + 'jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, \'\'))), l.designation_normalisee, l.unite_normalisee)::text as cle from public.lignes_facture_lues l '
  + 'left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null where l.facture_id = $1 and l.archive_le is null), '
  + 'reportables as (select o.cle from anciennes o group by o.cle having count(o.article) = count(*) and count(distinct o.article) = 1), '
  + 'neuves as (select jsonb_build_array(upper(btrim(coalesce(e.val ->> \'reference_fournisseur\', \'\'))), public.normaliser_texte(e.val ->> \'designation\'), '
  + 'public.normaliser_unite(nullif(btrim(e.val ->> \'unite\'), \'\')))::text as cle, e.val ->> \'reference_fournisseur\' as ref, public.normaliser_texte(e.val ->> \'designation\') as d, e.val ->> \'designation\' as libelle from jsonb_array_elements($2::jsonb) as e(val)) '
  + 'select o.id::text as id, (o.id = any($3::uuid[])) as gardee, (o.cle in (select r.cle from reportables r) and o.cle in (select n.cle from neuves n)) as reporte, '
  + '(exists (select 1 from public.rapprochements_articles_tous g where g.article_fournisseur_id = o.article and g.archive_le is null) '
  + 'or exists (select 1 from public.articles_fournisseur f where f.id = o.article and f.nature_choisie is not null) '
  + 'or exists (select 1 from public.decisions_hausses h where h.article_fournisseur_id = o.article and h.archive_le is null)) as travaille, '
  + 'exists (select 1 from public.articles_fournisseur f join public.factures_identite i on i.id = $1 where f.id = o.article and f.reference_normalisee is not null '
  + 'and case when public.statut_de_facture($1) = \'a_valider\' then (select array_agg(s.id) from public.fournisseurs s where s.siren = i.fournisseur_siren) = array[f.fournisseur_id] '
  + 'else f.fournisseur_id = i.fournisseur_id end '
  + 'and (select count(*) from neuves n where not public.designation_est_vide(n.libelle) and public.reference_utile(f.fournisseur_id, n.ref, n.d) = f.reference_normalisee) '
  + '>= (select count(*) from anciennes x where x.article = o.article and not (x.id = any($3::uuid[])))) as retrouve '
  + 'from anciennes o where o.article is not null';
/** Les liens d'article avant, et ceux qui resteraient (reportés par la clé, ou ligne gardée) ; `travaille` : au moins un article travaillé par une personne perdrait sa ligne (ni reportée, ni retrouvée par sa référence). */
async function liensApresRelecture({ acces, config, routine, factureId, decision, document, detail }) {
  if (!decision.remplacer) { const n = detail.filter((l) => l.article_fournisseur_id).length; return { avant: n, reportes: n, travaille: false }; }
  const gardees = decision.gardees ?? [];
  const posees = document.lignes.filter((_, i) => !gardees.some((g) => Number(g.position) === i + 1))
    .map((l) => ({ reference_fournisseur: l.reference_fournisseur ?? null, designation: l.designation ?? null, unite: l.unite ?? null }));
  const rows = await acces.dansTransaction(config, routine, true, async (cx) => (await cx.interroger(SQL_LIENS_RELUS, [factureId, JSON.stringify(posees), gardees.map((g) => String(g.ligne_id))])).rows);
  const reste = (l) => l.gardee === true || l.reporte === true;
  return { avant: rows.length, reportes: rows.filter(reste).length, travaille: rows.some((l) => l.travaille === true && !reste(l) && l.retrouve !== true) };
}

// Les cadres jaunes ACTIFS posés sur une ligne qui serait remplacée ($2 : les lignes gardées), toutes natures (ligne, bon, chantier, et l'en-tête rattaché à la première ligne).
// Un cadre tient à SA ligne : la ligne remplacée, l'écran ne le montre plus. Et rien ne le repose pour un scan : « Refaire les cadres » ne lit que les PDF à texte
// (`pdf_sans_positions`), et le rattrapage par l'OCR ne reprend pas une facture qui a encore un cadre actif ou un passage fini. Lecture seule, sous la porte.
export const SQL_CADRES_DES_LIGNES = 'select count(*)::int as n from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id '
  + 'where r.facture_id = $1 and r.archive_le is null and l.archive_le is null and not (l.id = any($2::uuid[]))';
/** Les cadres jaunes des lignes d'une facture, hors lignes gardées (0 si la table des cadres est absente). Un nombre illisible lève : jamais « 0 » par défaut, la facture ne serait plus gardée. */
async function compterCadresDesLignes(cx, factureId, gardees) {
  if ((await cx.interroger(SQL_REPERES_INSTALLES)).rows[0]?.t !== true) return 0;
  const n = Number((await cx.interroger(SQL_CADRES_DES_LIGNES, [factureId, gardees])).rows[0]?.n);
  if (!Number.isInteger(n) || n < 0) throw new Error('cadres illisibles');
  return n;
}
/** Les cadres jaunes actifs d'une facture avec la position de leur ligne : pour les reposer à l'identique quand les lignes rangées sont réécrites telles quelles (`situation_gardee`). */
export const SQL_CADRES_A_REPOSER = 'select l."position"::int as "position", r.nature, r.page::int as page, r.x::float8 as x, r.y::float8 as y, r.largeur::float8 as largeur, r.hauteur::float8 as hauteur '
  + 'from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = $1 and r.archive_le is null and l.archive_le is null order by l."position", r.nature';
/**
 * Les corrections d'en-tête en vigueur : [{ champ, valeur, regle_m16 }] (réemploi : le numéro et le type d'une personne font foi). `regle_m16` faux = une correction d'avant la migration 074 : elle ne vaut
 * que si elle est plus récente que le scan affiché, donc un scan neuf la ferait tomber sans bruit. La facture est alors « touchée par une personne » : rien n'est relu.
 */
export const SQL_CORRECTIONS_ENTETE = 'select e.champ, e.valeur, e.regle_m16 from public.corrections_entete_en_vigueur($1::uuid) e order by e.champ';
/** Une correction d'une personne est-elle en vigueur sur la facture, en-tête compris (074) ? */
export const SQL_CORRECTIONS_EN_VIGUEUR = 'select public.facture_a_corrections_en_vigueur($1::uuid) as corrigee';
/** Les lignes font-elles le total HT AU CENTIME, sans tolérance ? (un avoir est rangé sans signe) */
export function sommeExacte(lignes, affiche) {
  const ht = centimes(affiche?.montant_ht);
  if (ht === null || !lignes?.length) return false;
  const somme = lignes.reduce((t, l) => t + (centimes(l.montant_ht) ?? 0), 0);
  return affiche.type_document === 'avoir' ? Math.abs(somme) === Math.abs(ht) : somme === ht;
}
const RE_POURCENT = /^\s*(?:%|pct\b|pour ?cent)/i;
const RE_AVANCEMENT = /\bavancement\b|\bsituation (?:de travaux |n o? ?)?\d|\bsituations? precedentes?\b|\bcumul (?:precedent|anterieur)\b|\bdeja facture/;
/**
 * Une facture de SITUATION à pourcentage d'avancement (essai du 23/12/2026) : le papier imprime « 65 % × 1 000 € », et la relecture rend « 65 × 10 € » : la somme est juste, le prix n'est pas celui
 * du papier, et aucun calcul ne le voit. Reconnue sur les lignes rangées ou relues : une unité « % », ou (sans règle de fournisseur, dont la consigne dit comment lire ses postes) un mot de situation.
 */
export function avancementEnPourcentage(lignes, { regle = null } = {}) {
  const nu = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return lignes.some((l) => RE_POURCENT.test(String(l.unite ?? '')) || (!regle && RE_AVANCEMENT.test(nu(l.designation))));
}
/** Combien de quantités et de prix unitaires ces lignes portent. */
const valeursLues = (lignes) => lignes.reduce((t, l) => t + ['quantite', 'prix_unitaire_ht'].filter((k) => l[k] !== null && l[k] !== undefined).length, 0);
/** Combien de cadres jaunes cette relecture ferait perdre (0 : aucune ligne remplacée, table des cadres absente, ou aucun cadre sur les lignes remplacées). */
async function cadresQuiSeraientPerdus({ acces, config, routine, factureId, decision }) {
  if (!decision.remplacer) return 0;
  return acces.dansTransaction(config, routine, true, (cx) => compterCadresDesLignes(cx, factureId, (decision.gardees ?? []).map((g) => String(g.ligne_id))));
}

/** L'état PRÉVU d'une facture si la décision était écrite (scan, en-tête, lignes, bons), sans rien écrire. Vides : l'identifiant du scan relu et des lignes neuves, leur article. */
function photoPrevue(av, d, doc) {
  const type = d.typeChange ? doc.scan.type_document : av.affiche.type_document;
  const prevues = !d.remplacer ? av.detail : doc.lignes.map((x, i) => {
    const g = (d.gardees ?? []).find((k) => Number(k.position) === i + 1);
    if (g) return av.detail.find((y) => Number(y.position) === i + 1);
    const v = { reference_fournisseur: texte(x.reference_fournisseur) || null, designation: x.designation ?? null, quantite: nombre(x.quantite), unite: texte(x.unite) || null,
      prix_unitaire_ht: nombre(x.prix_unitaire_ht), remise_pct: nombre(x.remise_pct), montant_ht: nombre(x.montant_ht), taux_tva: nombre(x.taux_tva) };
    return { id: null, position: i + 1, ...v, ...Object.fromEntries(Object.entries(v).map(([k, y]) => [`valeur_lue_${k}`, y])), champs_corriges: [], ajoutee_a_la_main: false, article_fournisseur_id: null };
  });
  return photo({ affiche: { ...av.affiche, id: null, type_document: type, extraction: { ...(av.affiche.extraction ?? {}), ...d.ajout } }, detail: prevues, cadres: av.cadres });
}

/**
 * Relit UNE facture par le code (140). `ecrire` false = l'essai : mêmes lectures, même calcul, rien d'écrit ni journalisé. `qui` : l'e-mail vérifié de la personne ;
 * `parOu` : ecran | assistant_claude | assistant_chatgpt | lot. `robot` : l'appelant du rôle de lecture ; `routine` : la porte, voie routine.
 * Rend { factureId, resultat, mots, raisons, signalements, ecrit, fiche, bons, lignes: { avant, apres }, liens: { reportes, reliees, articles_crees, sans_article, carnets_refaits, regroupements_suivis },
 *   liens_a_refaire, liens_erreur } ; liens_a_refaire vrai = la marque est sur la fiche d'enquête, liens_erreur = le code de l'échec (SQLSTATE ou « echec »).
 * C3d : `ia` (relecture-scan-lot.js SEULEMENT) = { client, modele, modeleSecours, delais, robot, noterCout, jugerRecul, avecAcceptees } (essai), { lectureEssai, empreinteAttendue, jugerRecul… } (pour de bon : aucun
 * appel, la lecture rangée par l'essai est écrite) ou { compter: true }. Le bilan porte alors en plus : `sans_appel` (raison : aucun appel, RIEN n'est écrit, ni fiche ni scan), ou `relisible`
 * (compter), ou `appels`, `regle`, `empreinte`, `lecture_essai` (essai : à ranger hors du dépôt, jamais affichée) et `liens_articles` { avant, reportes } ;
 * `cadres_a_perdre` (nombre) quand la facture est gardée (« recul ») parce que ses lignes remplacées portent des cadres jaunes.
 */
export async function relireParCode({ lireFacture, acces, robot, routine, config, factureId, qui, parOu, stockage, espace, versionRegles = 'inconnue', ecrire = false, lot = null, maintenant = Date.now,
  detail = false, ia = null }) {
  if (ia) verifierIa(ia, { ecrire, espace });
  const avant = await acces.dansTransaction(config, routine, true, (cx) => lireEtat(cx, factureId));
  if (!avant.affiche || typeof avant.affiche.extraction !== 'object' || avant.affiche.extraction === null) {
    return fin({ avant, decision: { resultat: 'gardee', mots: ['gardee'], raisons: ['besoin_ia'], signalements: [] }, lecture: null,
      ...(ia ? { plusIa: { sans_appel: scanRelisible({ etat: avant.etat, affiche: avant.affiche, versionRegles }).raison } } : {}) });
  }
  let { document, raison, lu, fichier } = await lirePdf({ lireFacture, stockage, config, espace, affiche: avant.affiche });
  const repere = { le: new Date(maintenant()).toISOString(), scan: avant.affiche.id };
  // C3d : le scan relu avec sa consigne. Tous les contrôles gratuits d'abord ; un « non » laisse la décision d'aujourd'hui, sans aucun appel.
  let plusIa = null;
  let corrections = {};   // au réemploi seulement : ce qu'une personne a corrigé dans l'en-tête
  if (ia) {
    const tousFournisseurs = ia.tousFournisseurs === true;
    // Un essai qui reprend une lecture payée, ou le pour de bon d'un tel essai (sa marque est couverte par l'empreinte, contrôlée plus bas).
    const reemploi = tousFournisseurs && (ia.reemploi === true || (ecrire && Boolean(ia.lectureEssai?.document?.reemploi)));
    let autreChamp = false;   // un autre champ que le numéro et le type, ou une correction qui tomberait avec un scan neuf (illisible = tomberait)
    if (reemploi) {
      const lues = await acces.dansTransaction(config, routine, true, async (cx) => (await cx.interroger(SQL_CORRECTIONS_ENTETE, [factureId])).rows);
      corrections = Object.fromEntries(lues.map((c) => [c.champ, c.valeur]));
      autreChamp = lues.some((c) => c.regle_m16 !== true || !['numero', 'type_document'].includes(c.champ));
    }
    const plusEtat = tousFournisseurs ? await acces.dansTransaction(config, routine, true, async (cx) => ({
      entete_corrigee: (await cx.interroger(SQL_CORRECTIONS_EN_VIGUEUR, [factureId])).rows[0]?.corrigee !== false,   // illisible = touchée : dans le doute, rien n'est relu
      cadres_sur_lignes: await compterCadresDesLignes(cx, factureId, []) > 0,
      situation_incomplete: situationIncomplete(avant.rangees, avant.affiche),
      ...(reemploi ? { autre_champ_corrige: autreChamp } : {}),
    })) : {};
    const possible = scanRelisible({ etat: { ...avant.etat, ...plusEtat }, affiche: avant.affiche, derniere: avant.derniere, versionRegles, avecAcceptees: ia.avecAcceptees, tousFournisseurs, bonsSeulement: ia.bonsSeulement === true, reemploi });
    let sansAppel = possible.raison ?? (raison === 'fichier' ? 'fichier' : document ? 'pas_un_scan' : null);
    if (!sansAppel && (await analyserFichier({ nom: 'facture.pdf', octets: new Uint8Array(fichier.contenu) })).format !== FORMATS.PDF_SCANNE) sansAppel = 'pas_un_scan';
    if (sansAppel) plusIa = { sans_appel: sansAppel };
    else if (ia.compter === true) plusIa = { relisible: true, regle: possible.regle?.id ?? null };
    else {
      const lue = ia.reemploi === true ? { document: reprendreLecturePayee({ ia, contenu: fichier.contenu, avant, regle: possible.regle, corrections }), appels: 0 }
        : ecrire ? reprendreLectureEssai({ ia, contenu: fichier.contenu, affiche: avant.affiche, versionRegles, regle: possible.regle })
        : await lireScanAvecConsigne({ lireFacture, ia, config, espace, contenu: fichier.contenu, regle: possible.regle, factureId, acces, debut: repere.le });
      // L'essai juge déjà la lecture telle qu'elle sera rangée puis relue du fichier : même objet aux deux tours.
      document = lue.document ? documentARanger(lue.document) : undefined;
      // Les valeurs rangées que la relecture ne rend pas : gardées À L'ESSAI, donc couvertes par son empreinte ; le pour de bon écrit cette lecture telle quelle, sans rien recalculer.
      raison = 'relecture_non_retenue';
      if (ia.reemploi === true) { if (!document) raison = 'positions_differentes'; } else if (document && !ecrire && ia.bonsSeulement === true) {
        document = garderLignesPourBons(document, avant.rangees) ?? undefined;
        if (!document) raison = 'positions_differentes';
      } else if (document && !ecrire) document = garderValeursRangees(document, avant.rangees, { touchee: avant.etat.geste || Boolean(avant.etat.melange?.touchees.length), affiche: avant.affiche });
      lu = null;   // un scan n'a pas de texte placé : aucun cadre jaune ne se pose ici (et une ligne qui en porte un n'est jamais remplacée : `cadresQuiSeraientPerdus`)
      repere.lecture = 'ia_regle';
      plusIa = { appels: lue.appels, regle: possible.regle?.id ?? null };
      if (document) {
        const lecture = { scan_affiche: String(avant.affiche.id), fichier: empreinteFichier(fichier.contenu), version_regles: versionRegles, document };
        plusIa.empreinte = empreinteEssai(lecture);
        if (!ecrire) plusIa.lecture_essai = lecture;   // à ranger par le lot, hors du dépôt
      }
    }
  }
  // B6c : des lignes touchées et un document lu : la désignation de chaque ligne lue aujourd'hui est normalisée par la base (lecture seule), comme celle des lignes rangées.
  let melange = avant.etat.melange ?? null;
  if (melange?.touchees.length && document?.lignes?.length) {
    const d = await acces.dansTransaction(config, routine, true, async (cx) => (await cx.interroger(SQL_NORMALISER_141, [document.lignes.map((x) => String(x.designation ?? ''))])).rows);
    melange = { ...melange, nouvellesNormalisees: document.lignes.map((_, i) => String(d.find((x) => Number(x.position) === i + 1)?.d ?? '')) };
  }
  let decision = deciderRelecture({ etat: { ...avant.etat, ...(melange ? { melange } : {}), raison_lecture: raison }, affiche: avant.affiche, rangees: avant.rangees, document, repere, detail: avant.detail });
  if (plusIa?.empreinte) {
    // C3d : les gardes de la relecture payante, AVANT toute écriture et en essai aussi. Dans l'ordre : le type, le recul, le travail d'une personne sur un article, les cadres jaunes.
    const garder = (r, s = []) => { decision = { ...decision, resultat: 'gardee', mots: ['gardee'], raisons: [r], signalements: s, typeChange: false, remplacer: false, ajout: null, ...(melange ? { gardees: [], introuvable: null } : {}) }; };
    // Tous les fournisseurs : une lecture qui a les mêmes valeurs que les lignes rangées (seuls des libellés varient d'un tour à l'autre) n'est pas une correction : rien ne change.
    if (ia.tousFournisseurs === true && decision.remplacer && empreinteLecture({ scan: avant.affiche, lignes: avant.rangees }) === empreinteLecture(document)) {
      decision = { ...decision, resultat: 'identique', mots: ['identique'], raisons: [], signalements: [], typeChange: false, remplacer: false, ajout: null };
    }
    const liens = await liensApresRelecture({ acces, config, routine, factureId, decision, document, detail: avant.detail });
    plusIa.liens_articles = { avant: liens.avant, reportes: liens.reportes };
    const rType = raisonType(document, avant.affiche);
    const aBouge = Boolean(document.reemploi) && document.reemploi.avant !== empreinteAvant(avant.rangees, corrections);
    if (aBouge) garder('differe_de_l_essai');
    else if (rType) garder(rType, rType === 'avoir_sans_preuve' ? ['a_reprendre_a_la_main'] : []);
    else if (ia.bonsSeulement === true && (decision.remplacer || decision.typeChange)) garder('differe_de_l_essai');   // « bons seulement » n'écrit jamais une ligne
    else if (decision.ajout && !document.situation_gardee && avancementEnPourcentage([...avant.rangees, ...(document.lignes ?? [])], { regle: plusIa.regle })) garder('avancement_en_pourcentage');
    else if (decision.ajout) {
      if (ia.jugerRecul({ avant: photo(avant), apres: photoPrevue(avant, decision, document) }).recul) garder('recul');
      // Les éco-taxes rangées article par article, réunies en une ligne, et dont le détail n'a pas pu être remis : il serait perdu.
      else if (decision.remplacer && ecoTaxesReunies(document.lignes, avant.rangees)) garder('recul');
      else if (liens.travaille) garder('article_travaille', ['a_reprendre_a_la_main']);
      // Tous les fournisseurs : la somme doit être EXACTE (la tolérance d'un centime par ligne ne suffit pas sans consigne de fournisseur) ; et des lignes
      // déjà exactes ne perdent pas le lien d'un article si la relecture n'apporte ni quantité ni prix de plus (sinon le lien se refait tout seul, avec la bonne unité ; un article travaillé par une personne est gardé ci-dessus).
      else if (ia.tousFournisseurs === true && decision.remplacer && !sommeExacte(document.lignes, avant.affiche)) garder('lecture_pas_juste');
      else if (ia.tousFournisseurs === true && decision.remplacer && liens.reportes < liens.avant && sommeExacte(avant.rangees, avant.affiche) && valeursLues(document.lignes) <= valeursLues(avant.rangees)) garder('recul');
      else {
        // Relecture Fable du 23/12 : remplacer une ligne qui porte un cadre jaune ferait perdre ce cadre, sans rien pour le reposer sur un scan : c'est un recul, la facture est gardée.
        const perdus = await cadresQuiSeraientPerdus({ acces, config, routine, factureId, decision });
        // Une facture de situation aux lignes gardées, ou des lignes seulement complétées : ses cadres sont reposés à l'identique dans la transaction de l'écriture, rien n'est perdu.
        if (perdus > 0 && !memesPlaces(document)) { plusIa.cadres_a_perdre = perdus; garder('recul'); }
      }
    }
  }
  const lecture = document ? { entete: entete(document.scan), lignes: document.lignes ?? [] } : null;
  return fin({ avant, decision, lecture, document, lu, plusIa });

  async function fin({ avant: av, decision, lecture: ld, document: doc, lu: l, plusIa: porteIa = null }) {
    let d = decision;   // B6c : un refus de la base pendant l'écriture la remplace par une décision « gardée »
    const avec141 = Boolean(av.etat.melange);
    /** Ce que le bilan dit des lignes gardées (positions et raisons seulement : jamais un numéro, un nom ni un montant). */
    const bilan141 = () => (avec141 ? { lignes_gardees: (d.gardees ?? []).map((g) => ({ position: g.position, raison: g.raison })),
      ...(d.introuvable ? { precision: d.introuvable.precision, position: d.introuvable.position } : {}) } : {});
    // Les quantités et les prix que les lignes n'ont plus : dits par l'essai, par le bilan (position, champ et sort seulement) et par la fiche d'enquête (avec les valeurs).
    const retireesDe = () => (d.remplacer ? valeursRetirees({ rangees: av.rangees, lignes: doc.lignes, extraction: doc.scan?.extraction, gardees: d.gardees ?? [] }) : []);
    const bilanRetirees = () => ({ valeurs_retirees: retireesDe().map(({ position, champ, sort }) => ({ position, champ, sort })) });
    const sortie = { factureId, resultat: d.resultat, mots: d.mots, raisons: d.raisons, signalements: [...d.signalements], ecrit: false, fiche: false, bons: null,
      lignes: { avant: av.rangees.length, apres: d.remplacer ? doc.lignes.length : av.rangees.length }, liens: { reportes: 0, reliees: 0, articles_crees: 0, sans_article: av.sansArticle, carnets_refaits: false, regroupements_suivis: 0 }, liens_a_refaire: false, liens_erreur: null,
      ...bilan141(), ...bilanRetirees(), ...(porteIa ?? {}) };
    // C3d : aucun appel n'a été fait : rien n'est écrit, pas même une fiche (elle effacerait la trace de la relecture payante, et la facture serait payée une seconde fois).
    if ((!ecrire && !detail) || porteIa?.sans_appel) return sortie;
    const ecrireScan = Boolean(d.ajout);
    // Fiche d'une facture gardée ou identique : seulement si la dernière fiche ne dit pas déjà la même chose (résultat, raisons, version des règles, scan affiché).
    const memeFiche = av.derniere && av.derniere.resultat === d.resultat && canonique(versJson(av.derniere.raisons) ?? []) === canonique(d.raisons)
      && av.derniere.version_regles === versionRegles && String(av.derniere.scan_apres ?? '') === String(av.affiche?.id ?? '');
    // La voie d'écriture : celle de la lecture des factures (rôle de lecture, « par où » robot:lecture) AU NOM de la personne (même forme que la PR 1303 : `qui` du journal,
    // `archive_par` des lignes archivées = son e-mail ; le canal de la demande dans `demandee_par_ou`). Refus (TypeError) si `qui` n'est pas un e-mail.
    const voie = voieEcriture(qui);
    // La marque « liens à refaire » laissée par un passage précédent (seconde transaction en échec ou coupée) : relier est rappelée MÊME si rien n'est écrit et que les liens
    // sont à jour (relecture Fable du croisement 137 × 140, constat 1).
    const marque = (versJson(av.derniere?.signalements) ?? []).includes(MARQUE_LIENS);
    // Relier (liens d'article et carnets des hausses) : après une écriture qui change les lignes ou le type, quand des lignes d'une facture dont l'agence est choisie sont
    // restées sans article (R14), ou sur la marque. Pas pour un scan seulement complété (relevés) : rien ne change pour les carnets (constat 5a).
    // A18 : le regroupement suit la référence corrigée, seulement pour la règle d'un fournisseur qui le demande (celle de la lecture du jour, sinon celle du scan affiché).
    const suivreRegroupement = regroupementSuitReference(doc?.scan?.extraction?.regle_fournisseur ?? av.affiche?.extraction?.regle_fournisseur ?? null);
    const appelerRelier = av.etat.statut !== 'refusee' && (marque || (ecrireScan && (Boolean(d.remplacer) || Boolean(d.typeChange)))
      || (av.sansArticle > 0 && av.etat.statut === 'acceptee'));
    // La fiche d'APRÈS (scan, lignes, cadres) : celle de l'écriture de ce passage, sinon l'état lu au début.
    let photoApres = photo(av);
    // B6c : le SORT de chaque ligne dans la fiche (avec 141 seulement) : « gardee » (avec sa raison) ou « remplacee » quand les lignes ont été remplacées, sinon « inchangee ».
    let lignesRemplacees = false;
    const avecSort = (lignes) => (!avec141 || !Array.isArray(lignes) ? lignes : lignes.map((x) => {
      const g = lignesRemplacees ? (d.gardees ?? []).find((k) => Number(k.position) === Number(x.position)) : null;
      return { ...x, sort: !lignesRemplacees ? 'inchangee' : g ? 'gardee' : 'remplacee', ...(g ? { raison: g.raison } : {}) };
    }));
    const ficheApres = (signalements, plus = {}) => ({
      ...photoApres, lignes: avecSort(photoApres.lignes), quoi: QUOI_FICHE, lance_par: voie.utilisateur, demandee_par_ou: parOu, version_regles: versionRegles,
      regle_fournisseur: doc?.scan?.extraction?.regle_fournisseur ?? null,
      resultat: d.resultat, raisons: d.raisons, lecture_du_jour: ld, lignes_gardees: avec141 ? (d.lignesGardees ?? []) : [], signalements, negociations_ouvertes: av.negociations, lot,
      valeurs_retirees: retireesDe(),
      ...(porteIa ? { relecture_par: 'ia_regle' } : {}),
      ...(d.introuvable ? { ligne_touchee_introuvable: d.introuvable } : {}), ...(d.refusBase ? { refus_base: d.refusBase } : {}), ...plus,
    });
    const avecMarque = (s) => (s.includes(MARQUE_LIENS) ? [...s] : [...s, MARQUE_LIENS]);
    // B6c : l'essai DÉTAILLÉ d'UNE facture : la fiche d'enquête PRÉVUE (même forme que la fiche écrite, « prevue »), sans rien écrire ni journaliser. Ce que l'essai ne peut pas
    // connaître est vide : l'identifiant du scan relu et des lignes neuves, leur article (les liens se reportent à l'écriture), les cadres d'après (ceux d'avant sont montrés).
    if (!ecrire) {
      if (ecrireScan) {
        lignesRemplacees = Boolean(d.remplacer);
        photoApres = photoPrevue(av, d, doc);
      }
      sortie.fiche_prevue = { avant: photo(av), apres: { ...ficheApres(appelerRelier ? avecMarque(sortie.signalements) : sortie.signalements), prevue: true } };
      return sortie;
    }
    // La marque est-elle sur la dernière fiche en base ? (posée par un passage précédent, ou par la fiche de ce passage, écrite AVANT relier : une coupure entre les deux
    // transactions laisse donc la marque, et le passage suivant refait les liens et les carnets.)
    let marqueEnBase = marque;
    if (ecrireScan || !memeFiche) {
      try {
      await acces.dansTransaction(config, voie, false, async (cx) => {
        await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
        await cx.interroger(SQL_VERROU_FICHE, [factureId]);
        let apresScan = av.affiche; let apresDetail = av.detail; let apresCadres = av.cadres;
        if (ecrireScan) {
          let ecrit;
          try {
            ecrit = (await cx.interroger(SQL_COPIE_140, [`${factureId}/${av.affiche.id}`, JSON.stringify(d.ajout), av.affiche.id, d.typeChange ? doc.scan.type_document : null])).rows[0];
          } catch (e) {
            if (e?.detail === 'relecture_refusee') throw refus('changee');   // le scan affiché a changé entre la lecture et l'écriture, ou la base refuse le type
            throw e;
          }
          sortie.bons = Number(ecrit.bons);
          if (d.remplacer) {
            const aReposer = memesPlaces(doc) && (await cx.interroger(SQL_REPERES_INSTALLES)).rows[0]?.t === true ? (await cx.interroger(SQL_CADRES_A_REPOSER, [factureId])).rows : [];
            let r;
            try { r = versJson((await cx.interroger(SQL_REMPLACER_140, [factureId, JSON.stringify(doc.lignes), voie.utilisateur])).rows[0]?.r); } catch (e) {
              // B6c : la base est le juge. Une ligne touchée qui ne se retrouve pas, ou qu'une garde refuse d'archiver : TOUTE la transaction est annulée (scan compris).
              // (Avec 141, « geste_sur_ligne » aussi : un geste de toute la facture posé depuis la lecture, ou la fonction de 140 rejouée sans 141. Ce contrôle passe AVANT
              // la liste des refus « la facture a changé », qui contient aussi geste_sur_ligne pour une base sans 141 : relecture Fable du 22/12, constat 2.)
              if (REFUS_BASE_GARDEE.includes(e?.detail) || (avec141 && e?.detail === 'geste_sur_ligne')) throw new RefusBaseGardee(e.detail, e.hint, e.message);
              if (['geste_sur_ligne', 'saisie_a_la_main', 'rejetee', 'lecture_pas_juste', 'relecture_refusee'].includes(e?.detail)) throw refus('changee');
              throw e;
            }
            // B6c : la base rend les lignes qu'elle a gardées. Si ce ne sont pas celles que le serveur avait prévues, tout est annulé (jamais une fiche qui dirait autre chose que la base).
            if (avec141 && canonique((r?.gardees ?? []).map((g) => [String(g.ligne_id), g.raison])) !== canonique((d.gardees ?? []).map((g) => [String(g.ligne_id), g.raison]))) throw refus('changee');
            lignesRemplacees = true;
            sortie.liens.reportes = Number(r?.liens_reportes ?? 0);
            sortie.liens.sans_article = Number(r?.sans_article ?? 0);
            // Un seul cadre qui ne se repose pas : tout est annulé (jamais un cadre perdu en silence).
            if (aReposer.length && (await noterReperesFacture(cx, factureId, aReposer, { remplacer: true, strict: true })).notes !== aReposer.length) throw refus('changee');
          }
          // Les cadres du PDF relu, dans la même transaction. Une liste vide n'archive JAMAIS les cadres existants. B6c : avec des lignes gardées, « remplacer » est FAUX : seuls
          // les cadres des lignes archivées sont archivés par la base ; une ligne gardée ne perd jamais un cadre parce que la lecture du jour n'en donne pas.
          const reperes = reperesDeLaLecture({ pages: l?.pages_positionnees, lignes: doc.lignes, extraction: { ...(av.affiche.extraction ?? {}), ...d.ajout }, autresNumeros: av.autresNumeros });
          if (reperes.length) await noterReperesFacture(cx, factureId, reperes, { remplacer: archiverTousLesCadres(d) });
          // Les cadres d'APRÈS, relus dans la même transaction (relecture Fable du 22/12 : la fiche montrait deux fois ceux d'avant).
          if ((await cx.interroger(SQL_REPERES_INSTALLES)).rows[0]?.t === true) {
            apresCadres = Object.fromEntries((await cx.interroger(SQL_CADRES, [factureId])).rows.map((r) => [r.nature, Number(r.n)]));
          }
          apresScan = { ...av.affiche, id: ecrit.id, type_document: d.typeChange ? doc.scan.type_document : av.affiche.type_document, extraction: { ...(av.affiche.extraction ?? {}), ...d.ajout } };
          apresDetail = (await cx.interroger(SQL_LIGNES_DETAIL_140, [factureId])).rows;
          await cx.interroger(SQL_JOURNAL, [ecrit.id, voie.utilisateur, JSON.stringify({ scan: av.affiche.id }), JSON.stringify({ relecture_de: factureId, demandee_par_ou: parOu, bons: sortie.bons, resultat: d.resultat })]);
        }
        photoApres = photo({ affiche: apresScan, detail: apresDetail, cadres: apresCadres });
        // Relier vient après, dans une autre transaction : la fiche porte la marque jusqu'à ce qu'elle réussisse.
        const apres = ficheApres(appelerRelier ? avecMarque(sortie.signalements) : sortie.signalements);
        // Son échec ANNULE l'écriture (même transaction) : pas de relecture sans trace.
        await cx.interroger(SQL_FICHE, [factureId, voie.utilisateur, JSON.stringify(photo(av)), JSON.stringify(apres)]);
        sortie.fiche = true;
      });
      } catch (e) {
        if (!(e instanceof RefusBaseGardee)) throw e;
        // B6c : la base a refusé pendant l'écriture : RIEN n'est écrit (transaction annulée). La facture devient « gardée » avec sa raison, une personne regarde, et une fiche
        // d'enquête « gardée » le dit (jamais une erreur). Une marque « liens à refaire » d'un passage précédent reste sur cette fiche : le passage suivant refera les liens.
        const introuvable = e.detail === 'ligne_touchee_introuvable';
        d = { resultat: 'gardee', mots: ['gardee'], raisons: [introuvable ? 'ligne_touchee_introuvable' : 'geste_sur_ligne'], signalements: ['a_reprendre_a_la_main'], typeChange: false, remplacer: false,
          ajout: null, gardees: [], lignesGardees: (d.lignesGardees ?? []).map((g) => ({ ...g, ...(introuvable ? { retrouvee: false } : {}) })),
          introuvable: introuvable ? { precision: PRECISIONS_MELANGE.includes(e.hint) ? e.hint : null, position: e.position } : null, refusBase: e.detail };
        lignesRemplacees = false;
        photoApres = photo(av);
        Object.assign(sortie, { resultat: d.resultat, mots: d.mots, raisons: d.raisons, signalements: marque ? avecMarque(d.signalements) : [...d.signalements], ecrit: false, fiche: false, bons: null,
          lignes: { avant: av.rangees.length, apres: av.rangees.length }, liens: { reportes: 0, reliees: 0, articles_crees: 0, sans_article: av.sansArticle, carnets_refaits: false, regroupements_suivis: 0 }, ...bilan141(), ...bilanRetirees() });
        await acces.dansTransaction(config, voie, false, async (cx) => {
          await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
          await cx.interroger(SQL_FICHE, [factureId, voie.utilisateur, JSON.stringify(photo(av)), JSON.stringify(ficheApres(sortie.signalements))]);
          sortie.fiche = true;
        });
        return sortie;
      }
      sortie.ecrit = ecrireScan;
      marqueEnBase = appelerRelier;
    }
    /** Une fiche courte (même voie que l'écriture) : la marque posée après un échec, ou levée après un rattrapage réussi. Son échec n'est jamais avalé. */
    const ficheCourte = (signalements, plus) => acces.dansTransaction(config, voie, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
      await cx.interroger(SQL_FICHE, [factureId, voie.utilisateur, JSON.stringify(photoApres), JSON.stringify(ficheApres(signalements, plus))]);
      sortie.fiche = true;
    });
    // Les liens d'article des lignes relues et les carnets des hausses (porte, voie routine, au nom de la personne). Un échec n'annule pas l'écriture déjà faite, mais il n'est
    // plus avalé : la marque reste (ou est posée) sur la fiche d'enquête, le bilan le dit avec son code, et le lot s'arrête (relecture-code-lot.js).
    if (appelerRelier) {
      let r;
      try {
        r = await acces.dansTransaction(config, { ...routine, utilisateur: voie.utilisateur }, false, async (cx) => {
          await cx.interroger(SQL_DELAI_RELIER);
          const relies = versJson((await cx.interroger(SQL_RELIER_140, [factureId])).rows[0]?.r);
          // A18 : APRÈS relier (les nouvelles lignes ont leur article), dans la même transaction : un échec annule aussi les liens et laisse la marque « liens à refaire ».
          let regroupement = null;
          if (suivreRegroupement && (await cx.interroger(SQL_150_INSTALLEE)).rows[0]?.installee_150 === true) {
            regroupement = versJson((await cx.interroger(SQL_SUIVRE_150, [factureId])).rows[0]?.r);
          }
          return { ...(relies ?? {}), regroupement };
        });
      } catch (e) {
        sortie.liens_a_refaire = true;
        sortie.liens_erreur = typeof e?.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code) ? e.code : 'echec';
        sortie.signalements = avecMarque(sortie.signalements);
        if (!marqueEnBase) await ficheCourte(sortie.signalements, { liens_erreur: sortie.liens_erreur });
        return sortie;
      }
      sortie.liens.reliees = Number(r?.reliees ?? 0);
      sortie.liens.articles_crees = Number(r?.articles_crees ?? 0);
      sortie.liens.carnets_refaits = r?.carnets_refaits === true;
      sortie.liens.regroupements_suivis = Number(r?.regroupement?.suivis ?? 0);
      // La marque est levée par une fiche courte sans elle (la vue « à reprendre » lit la dernière fiche).
      if (marqueEnBase) await ficheCourte(sortie.signalements.filter((s) => s !== MARQUE_LIENS), { liens_refaits: true, carnets_refaits: sortie.liens.carnets_refaits });
    }
    return sortie;
  }
}

/** La migration 140 est-elle dans la base ? (une requête ; jamais gardée en mémoire : pas d'ordre imposé entre la mise en ligne et l'installation). */
export async function relectureCodeInstallee(acces, config, appelant) {
  try {
    return await acces.dansTransaction(config, appelant, true, async (cx) => (await cx.interroger(SQL_140_INSTALLEE)).rows[0]?.installee_140 === true);
  } catch { return false; }
}

export const RAISONS_EN_FRANCAIS = Object.freeze({
  geste_sur_ligne: 'une ligne porte un geste d\'une personne', saisie_a_la_main: 'facture saisie à la main', rejetee: 'facture rejetée',
  positions_differentes: 'les lignes lues ne se rangent pas aux mêmes positions', lecture_pas_juste: 'les lignes lues ne font pas le total au centime',
  totaux_differents: 'les totaux, la date ou le fournisseur lus diffèrent', numero_different: 'le numéro lu diffère', besoin_ia: 'seule une IA saurait lire ce PDF',
  cles: 'les références de la facture ne sont pas à jour', fichier: 'PDF introuvable', pdf: 'PDF illisible', tresorerie_engagee: 'lue en avoir alors qu\'un paiement est engagé',
  type_corrige: 'le type a été corrigé par une personne', ligne_touchee_introuvable: 'une ligne touchée ne se retrouve pas',
  relecture_non_retenue: 'la relecture du scan avec la consigne du fournisseur n\'a pas été retenue', avoir_garde: 'un avoir relu en facture reste un avoir',
  avoir_sans_preuve: 'lue en avoir sans la preuve imprimée', recul: 'la relecture serait moins bonne que ce qui est rangé',
  article_travaille: 'un article travaillé par une personne perdrait sa ligne', differe_de_l_essai: 'la relecture diffère de celle de l\'essai',
  avancement_en_pourcentage: 'facture de situation à pourcentage d\'avancement : le prix relu peut ne pas être celui du papier',
});
