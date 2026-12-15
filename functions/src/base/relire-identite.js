// « Relire le nom et le SIRET » d'une facture déjà importée sans SIREN (11/12/2026, migration 098, ex-077). LA porte de ce geste : l'écran (action `achats_lancer_lecture_identite`) et
// l'assistant (outil relire_identite_facture_achat) appellent cette seule fonction. Aucune IA, aucun coût, jamais n8n : le texte du PDF déjà rangé est relu par code
// (lecture-factures/identite-vendeur.js : au moindre doute, rien).
// Sans `ecrire`, c'est un ESSAI À BLANC : rien n'est écrit, la réponse dit ce qui le serait, ou pourquoi rien.
// Avec `ecrire`, un scan « relecture:identite » est AJOUTÉ : la copie du scan affiché, où seuls le SIREN, le SIRET (et le nom, s'il manquait) sont remplis. Rien de lu n'est écrasé.
// Une facture corrigée à la main, décidée, archivée ou qui a déjà un numéro n'est jamais touchée. La base refait ces contrôles (cadenas de factures_scans, 098).
import { ErreurPorte } from './porte-requetes.js';
import { lirePdf } from './lecture-factures/pdf.js';
import { chercherSirenVendeur, MOTIFS_IDENTITE } from './lecture-factures/identite-vendeur.js';

export const ACTION_RELIRE_IDENTITE = 'achats_lancer_lecture_identite';
export const SOURCE_IDENTITE = 'relecture:identite';
/** L'annuaire officiel est une vérification de plus : un seul essai court (la personne attend). Muet : on continue sans lui. */
const ANNUAIRE_COURT = Object.freeze({ essais: 1, delaiMs: 4000 });

export const REFUS_IDENTITE = Object.freeze({
  pas_installee: [503, 'identite_pas_installee', 'L’écriture n’est pas encore installée dans la base. Rien n’a été écrit.'],
  introuvable: [404, 'fiche_introuvable', 'Facture introuvable.'],
  archivee: [409, 'facture_archivee', 'Facture archivée : elle n’est pas relue.'],
  decidee: [409, 'facture_decidee', 'Facture déjà décidée : rouvre-la d’abord.'],
  corrigee: [409, 'facture_corrigee', 'Facture corrigée à la main : la relecture ne passe jamais par-dessus. Rien n’a été écrit.'],
  deja: [409, 'identite_deja_lue', 'Cette facture a déjà un SIREN : il n’y a rien à ajouter.'],
  pas_lue: [409, 'facture_pas_lue', 'Cette facture n’a pas encore été lue.'],
  cles: [409, 'identite_differente', 'Les références de cette facture ne sont pas à jour : elle n’est pas relue.'],
  fichier: [409, 'fichier_introuvable', 'Le PDF de cette facture est introuvable.'],
  changee: [409, 'facture_changee', 'La facture a changé pendant la relecture : rien n’a été écrit.'],
});
const refus = (cle) => new ErreurPorte(...REFUS_IDENTITE[cle]);
const MOTIF_ANNUAIRE = 'L’annuaire officiel des entreprises ne connaît pas ce numéro.';

const SQL_INSTALLEE = 'select to_regprocedure(\'public.relecture_identite()\') is not null as ok';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_VERROU_FICHE = 'select 1 from public.factures_identite where id = $1 for update';
const SQL_ETAT = 'select i.archive_le is not null as archivee, public.statut_de_facture(i.id) as statut, '
  + 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.archive_le is null) as corrigee, '
  + '(k.siren, k.numero_normalise) is not distinct from (i.fournisseur_siren, i.numero_normalise) as cles_a_jour, i.fournisseur_siren as siren_fiche '
  + 'from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k where i.id = $1';
const SQL_SCAN_AFFICHE = 'select s.id, s.fichier_path, s.numero, s.fournisseur, s.extraction from public.factures_scans s where s.facture_id = $1 order by s.rang desc limit 1';
const SQL_COPIE = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, '
  + 'montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_IDENTITE}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, coalesce(nullif(btrim(s.fournisseur), ''), $2), s.numero, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || $3::jsonb, s.extraction_erreur from public.factures_scans s where s.id = $4 returning id';
// Une autre facture porte déjà ce SIREN et ce numéro : la fiche garde ses références, on le DIT (pas de fusion, pas de blocage).
const SQL_DOUBLON = 'select exists (select 1 from public.factures_identite i, public.cles_facture($2::jsonb, $3) k where i.id <> $1 and i.fournisseur_siren = k.siren and i.numero_normalise = k.numero_normalise) as doublon';
const SQL_JOURNAL = 'select public.journaliser_modification(\'factures_scans\', $1, \'creation\', $2, null, $3::jsonb, $4::jsonb)';

const aUnNumero = (f) => /\d/.test(`${f?.siren ?? ''}${f?.siret ?? ''}`);
const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * `acces` / `robot` / `config` : comme la relecture (rôle robot_lecture). `espace` : { siren, siret, noms } de NOTRE entreprise (null : rien ne s'écrit).
 * `qui` : l'e-mail vérifié de la personne ; `parOu` : 'ecran' ou 'assistant'. `chercherEntreprise` : l'annuaire officiel, facultatif.
 * Rend { trouve: false, motif, message } (rien d'écrit) ou { trouve: true, ecrit, nom, nom_ajoute, siren, siret, preuves, annuaire, doublon }.
 * Lève ErreurPorte (REFUS_IDENTITE) quand la facture ne peut pas être relue.
 */
export async function relireIdentite({ acces, robot, config, factureId, qui, parOu, ecrire = false, stockage, espace = null, chercherEntreprise = null, lire = lirePdf, maintenant = Date.now }) {
  const etat = async (cx) => {
    const e = (await cx.interroger(SQL_ETAT, [factureId])).rows[0];
    if (!e) throw refus('introuvable');
    if (e.archivee) throw refus('archivee');
    if (e.statut !== 'a_valider') throw refus('decidee');
    if (e.corrigee) throw refus('corrigee');
    const scan = (await cx.interroger(SQL_SCAN_AFFICHE, [factureId])).rows[0];
    const analyse = scan?.extraction;
    if (!analyse || typeof analyse !== 'object' || Array.isArray(analyse) || !scan.fichier_path) throw refus('pas_lue');
    if (aUnNumero(analyse.fournisseur)) throw refus('deja');
    if (!e.cles_a_jour || e.siren_fiche) throw refus('cles');
    return { scan };
  };

  const avant = await acces.dansTransaction(config, robot, true, async (cx) => {
    const installee = Boolean((await cx.interroger(SQL_INSTALLEE)).rows[0]?.ok);
    if (ecrire && !installee) throw refus('pas_installee');
    return { ...(await etat(cx)), installee };
  });

  // Hors de toute transaction : le PDF, puis l'annuaire.
  const fichier = await stockage.lire(config.bucket, `factures/${avant.scan.fichier_path}`);
  if (!fichier?.contenu?.length) throw refus('fichier');
  let pages = [];
  try { pages = (await lire(new Uint8Array(fichier.contenu))).rangs; } catch { /* PDF illisible : aucun texte */ }

  const analyse = avant.scan.extraction;
  const sirenEspace = String(espace?.siren ?? '').replace(/\D/g, '') || String(espace?.siret ?? '').replace(/\D/g, '').slice(0, 9);
  const client = {
    // Sans le SIREN de NOTRE entreprise, la liste reste vide et rien n'est écrit (celui lu sur la facture ne suffit pas).
    sirens: sirenEspace.length === 9 ? [sirenEspace, analyse.destinataire?.siren, analyse.destinataire?.siret].filter(Boolean) : [],
    noms: [...(espace?.noms ?? []), analyse.destinataire?.nom].filter(Boolean),
  };
  const nomLu = texte(avant.scan.fournisseur) ?? texte(analyse.fournisseur?.nom);
  const annuaireDe = async (numero) => {
    if (typeof chercherEntreprise !== 'function') return null;
    try { return await chercherEntreprise(numero, ANNUAIRE_COURT); } catch { return null; }
  };
  const non = (motif, message = MOTIFS_IDENTITE[motif]) => ({ trouve: false, motif, message });

  let nom = nomLu;
  let r = chercherSirenVendeur({ pages, nom, client });
  let annuaire = null;
  if (!r.ok && r.motif === 'sans_nom' && !nomLu) {
    // Nom manquant : celui de l'annuaire officiel, À CONDITION de le retrouver écrit à côté du numéro dans le PDF.
    annuaire = await annuaireDe(r.siren);
    if (annuaire?.disponible && annuaire.trouve && texte(annuaire.nom)) {
      nom = annuaire.nom.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      r = chercherSirenVendeur({ pages, nom, client });
    }
  }
  if (!r.ok) return non(r.motif);
  if (!annuaire) annuaire = await annuaireDe(r.siret ?? r.siren);
  if (annuaire?.disponible && annuaire.trouve !== true) return non('annuaire_inconnu', MOTIF_ANNUAIRE);

  const annuaireRange = annuaire?.disponible
    ? { interroge: true, disponible: true, trouve: true, actif: annuaire.actif ?? null, denomination: annuaire.nom ?? null }
    : { interroge: true, disponible: false };
  const rendu = {
    trouve: true, nom, nom_ajoute: !nomLu, siren: r.siren, siret: r.siret, preuves: r.preuves,
    annuaire: annuaireRange.disponible ? { disponible: true, nom: annuaireRange.denomination, actif: annuaireRange.actif } : { disponible: false },
  };
  const ajout = {
    fournisseur: { ...(analyse.fournisseur ?? {}), nom, siren: r.siren, siret: r.siret },
    annuaire: annuaireRange,
    relecture_identite: { le: new Date(maintenant()).toISOString(), scan: avant.scan.id, preuves: r.preuves },
  };
  const extraction = JSON.stringify({ ...analyse, ...ajout });
  if (!ecrire) {
    const doublon = await acces.dansTransaction(config, robot, true, async (cx) => Boolean((await cx.interroger(SQL_DOUBLON, [factureId, extraction, avant.scan.numero])).rows[0]?.doublon));
    return { ...rendu, ecrit: false, installee: avant.installee, doublon };
  }

  return acces.dansTransaction(config, robot, false, async (cx) => {
    await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
    await cx.interroger(SQL_VERROU_FICHE, [factureId]);
    const apres = await etat(cx);
    if (apres.scan.id !== avant.scan.id) throw refus('changee');
    const doublon = Boolean((await cx.interroger(SQL_DOUBLON, [factureId, extraction, apres.scan.numero])).rows[0]?.doublon);
    let ecrit;
    try {
      ecrit = (await cx.interroger(SQL_COPIE, [`${factureId}/${apres.scan.id}`, nom, JSON.stringify(ajout), apres.scan.id])).rows[0];
    } catch (e) {
      if (e?.detail === 'relecture_refusee') throw refus('changee');   // le cadenas de la base a vu un changement
      throw e;
    }
    await cx.interroger(SQL_JOURNAL, [ecrit.id, qui, JSON.stringify({ scan: apres.scan.id }), JSON.stringify({ relecture_identite_de: factureId, demandee_par_ou: parOu, preuves: r.preuves })]);
    return { ...rendu, ecrit: true, installee: true, doublon };
  });
}
