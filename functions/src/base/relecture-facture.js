// RELIRE une facture « À valider » avec le moteur actuel, pour récupérer ses numéros de BL et les prix imprimés qu'une lecture plus ancienne n'a pas relevés (migration 070, 08/12/2026).
// Seule la lecture PAR CODE relève ces informations : aucun appel à l'IA n'est fait ici (aucun coût, aucune clé lue).
// EXCEPTION (migration 072) : si les lignes enregistrées ne font pas le total HT et que les nouvelles le font (totaux, numéro, date et fournisseur concordants),
// les lignes sont REMPLACÉES (les anciennes archivées) par `relecture_remplacer_lignes`, qui refait les contrôles en base.
// Sinon rien n'est supprimé ni modifié : un scan « relecture:facture » est AJOUTÉ, copie exacte du scan affiché (montants, fournisseur, expéditeur, fichier), son `extraction` complétée des seuls relevés.
// La décision, l'agence et le chantier ne sont jamais écrits ; les lignes seulement dans le cas ci-dessus. La base refait ces contrôles (cadenas de factures_scans, 070).
import { REGLES_FOURNISSEURS } from './lecture-factures/fournisseurs/index.js';
import { noterReperesFacture, reperesDeLaLecture } from './factures-reperes.js';
import { ErreurPorte } from './porte-requetes.js';

export const SOURCE_RELECTURE = 'relecture:facture';

export const REFUS_RELECTURE = Object.freeze({
  pas_installee: [503, 'relecture_pas_installee', 'La relecture n\'est pas encore installée dans la base.'],
  introuvable: [404, 'fiche_introuvable', 'Facture introuvable.'],
  archivee: [409, 'facture_archivee', 'Facture encore marquée archivée (ancien archivage) : elle n\'est pas relue.'],
  decidee: [409, 'facture_decidee', 'Seule une facture « À valider » peut être relue.'],
  corrigee: [409, 'facture_corrigee', 'Facture corrigée à la main : annule les corrections pour la relire.'],
  // AF1 (migration 100) : des lignes affectées une par une, ou un bon qui a son propre chantier ou sa propre catégorie (D-AF-10), ne se remplacent plus.
  affectee: [409, 'lignes_affectees_a_la_main', 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : remets-le sur « Comme au-dessus » pour relire.'],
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
export async function relireFacture({ lireFacture, acces, robot, config, factureId, qui, stockage, espace, maintenant = Date.now }) {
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
    if (!(await cx.interroger(SQL_INSTALLEE)).rows[0]?.ok) throw refus('pas_installee');
    const remplacement = Boolean((await cx.interroger(SQL_REMPLACEMENT_INSTALLE)).rows[0]?.ok);   // sans la 072 : comme avant
    return { ...(await etat(cx)), remplacement };
  });

  // Hors de toute transaction. Le client d'IA est une porte fermée : tout ce qui demanderait l'IA échoue, sans rien coûter.
  const fichier = await stockage.lire(config.bucket, `factures/${avant.scan.fichier_path}`);
  if (!fichier?.contenu?.length) throw refus('fichier');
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
    await cx.interroger(SQL_JOURNAL, [ecrit.id, qui, JSON.stringify({ scan: apres.scan.id }), JSON.stringify({ relecture_de: factureId, demandee_par_ou: 'ecran', bons, ...plus })]);
    return { bons, ...plus };
  });
}
