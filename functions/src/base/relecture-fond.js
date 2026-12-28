// La RELECTURE À FOND d'UNE facture « À valider » (migration 089, 14/12/2026) : on refait l'extraction complète de la facture (avec l'IA) avec le moteur d'aujourd'hui, sans que personne la redépose.
// Ce qui s'écrit, dans UNE transaction (tout ou rien) : un scan « relecture:fond » (ajout seul, ancien scan intact), les lignes remplacées (anciennes ARCHIVÉES, jamais effacées), une ligne de journal.
// Les références de la fiche (SIREN) se recalent par le déclencheur existant de la base, jamais par une écriture directe. Une ligne `couts_ia` est écrite par appel payant, AVANT tout le reste.
// Ce qui ne s'écrit JAMAIS : la décision, l'archivage, l'agence, le chantier, le fournisseur de la fiche, une facture décidée (même rouverte : V1), corrigée à la main, ou dont la lecture n'est pas finie ;
// ni les AUTRES documents du même PDF. Rien ne change en silence : numéro, type, date, totaux, fournisseur, identifiants, IBAN identiques (ou complétés) sinon RIEN n'est écrit et la facture est
// listée avec sa raison (REFUS_FOND). La base refait les contrôles qui la protègent (cadenas de factures_scans, 089), quel que soit le chemin.
// Réservé à la maison qui a une base (comme lecture-courrier.js) : absent de functions-plateforme/ (aucune base chez les clients de la plateforme).
// Appelant : le robot de lecture (voie `robot_lecture`, par où « robot:lecture »), par le pilotage de la routine ; aucun écran, aucun outil de l'assistant.
import { noterReperesFacture, reperesDeLaLecture } from './factures-reperes.js';
import { ErreurPorte } from './porte-requetes.js';
import { UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurIaTransitoire } from './lecture-factures/moteur.js';
import { centimes, memeMontant, faitLeHT, memeFournisseur, canonique } from './relecture-facture.js';
import { controleTotaux, controleSiret, controleDestinataire, luhnValide, numeroNormalise } from '../../partage/achats-controles.js';
import { lienCoutsInstalle, ajouterCout } from './historique-facture.js';

export const WORKFLOW_COUT = 'relecture-fond';
export const SOURCE_FOND = 'relecture:fond';

/** Chaque refus est une RAISON NOMMÉE (la clé) : le rapport « à regarder par une personne » la reprend telle quelle. Rien n'est écrit dans aucun de ces cas. */
export const REFUS_FOND = Object.freeze({
  pas_installee: [503, 'La relecture à fond n\'est pas encore installée dans la base.'],
  introuvable: [404, 'Facture introuvable.'],
  archivee: [409, 'Facture encore marquée archivée (ancien archivage) : elle n\'est pas relue.'],
  decidee: [409, 'Seule une facture « À valider » peut être relue à fond.'],
  rouverte: [409, 'Facture rouverte (déjà décidée une fois) : elle n\'est pas relue à fond.'],
  corrigee: [409, 'Facture corrigée à la main : elle n\'est pas relue.'],
  corrigee_a_la_main: [409, 'Des lignes de cette facture ont été corrigées à la main : rien n\'a été écrit.'],
  affectee_a_la_main: [409, 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie, ou sa propre tâche) : rien n\'a été écrit.'], // AF1 (migration 100)
  ligne_ajoutee: [409, 'Cette facture a une ligne ajoutée à la main : elle n\'est pas relue.'],
  pas_lue: [409, 'Cette facture n\'a pas encore de lecture réussie.'],
  lecture_en_attente: [409, 'La lecture normale de cette facture n\'est pas finie.'],
  fichier: [409, 'Le PDF de cette facture est introuvable.'],
  deja_relue: [409, 'Cette facture a déjà été relue à fond dans cette version.'],
  identite_espace_illisible: [409, 'L\'identité de l\'espace est illisible : aucune relecture à fond (le SIREN du client ne serait pas protégé).'],
  lecture_incomplete: [409, 'La nouvelle lecture est incomplète (pas de ligne, ou lecture ratée) : rien n\'a été écrit.'],
  document_introuvable: [409, 'Aucun document du PDF n\'a le numéro de cette facture (ou plusieurs l\'ont) : rien n\'a été écrit.'],
  fournisseur_different: [409, 'La nouvelle lecture donne un autre fournisseur : rien n\'a été écrit.'],
  siren_different: [409, 'La nouvelle lecture donne un autre SIREN : rien n\'a été écrit.'],
  siren_perdu: [409, 'La nouvelle lecture ne retrouve plus le SIREN : rien n\'a été écrit.'],
  siren_du_client: [409, 'Le SIREN lu est celui de l\'entreprise qui reçoit les factures : rien n\'a été écrit.'],
  totaux_absents: [409, 'L\'ancienne lecture n\'a pas de total HT : rien n\'a été écrit (à regarder par une personne).'],
  deja_commencee: [409, 'Cette facture a déjà été commencée dans cette version (jamais repayée).'],
  totaux_differents: [409, 'Les totaux ou la TVA diffèrent de la lecture actuelle : rien n\'a été écrit.'],
  type_ou_date_differents: [409, 'Le type de document ou la date diffère de la lecture actuelle : rien n\'a été écrit.'],
  iban_different: [409, 'L\'IBAN lu est différent : rien n\'a été écrit.'],
  iban_perdu: [409, 'L\'IBAN n\'est plus retrouvé : rien n\'a été écrit.'],
  lignes_ne_font_pas_le_ht: [409, 'Les nouvelles lignes ne font pas le total HT : rien n\'a été écrit.'],
  rien_de_neuf: [409, 'La nouvelle lecture n\'apporte rien de plus : rien n\'a été écrit.'],
  doublon: [409, 'Une autre facture porte déjà ces références : rien n\'a été écrit.'],
  contestee_ou_a_negocier: [409, 'Une ligne est contestée ou à négocier : rien n\'a été écrit.'],
  lien_article: [409, 'Une ligne associée à un article ne se retrouve pas à coup sûr : rien n\'a été écrit.'],
  changee: [409, 'La facture a changé pendant la relecture : rien n\'a été écrit.'],
});
/** Les raisons « structurelles » : trois d'affilée arrêtent le lot (signe qu'un réglage est faux, pas que trois factures sont bizarres). */
export const RAISONS_STRUCTURELLES = Object.freeze(['siren_different', 'totaux_differents']);
export const refusFond = (raison, appels = 0) => {
  const [statut, message] = REFUS_FOND[raison];
  const e = new ErreurPorte(statut, raison, message);
  e.raison = raison;
  e.appels = appels;
  return e;
};

const SQL_INSTALLEE = 'select to_regprocedure(\'public.relecture_fond()\') is not null as ok';
const SQL_AFFECTATION_INSTALLEE = 'select to_regprocedure(\'public.facture_a_lignes_affectees(uuid)\') is not null as ok';
const sqlFiche = (af1) => 'select i.archive_le is not null as archivee, public.statut_de_facture(i.id) as statut, i.fournisseur_siren, i.numero_normalise, '
  + 'public.facture_a_corrections_en_vigueur(i.id) as corrigee, '
  + 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.archive_le is null and c.genre = \'ajout_ligne\') as ligne_ajoutee, '
  + 'exists (select 1 from public.factures_decisions d where d.facture_id = i.id) as decidee_un_jour, '
  + 'exists (select 1 from public.factures_scans c where c.facture_id = i.id and c.source_nom = \'courriel:courrier\' and not exists '
  + '(select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = c.id::text)) as lecture_en_attente, '
  + 'exists (select 1 from public.factures_scans f where f.facture_id = i.id and f.source_nom = \'relecture:fond\' and f.source_ref = $2) as deja_relue, '
  // AF1 (migration 100) : des lignes ou un bon affectés à la main (D-AF-10) ne se remplacent plus ; refus GRATUIT ici, avant tout appel payant. Base sans 100 : « faux » (la fonction
  // n'est jamais nommée : PostgreSQL refuserait la requête entière, même dans un « case »).
  + `${af1 ? 'public.facture_a_lignes_affectees(i.id)' : 'false'} as affectee `
  + 'from public.factures_identite i where i.id = $1';
const SQL_SCAN_AFFICHE = 'select s.id, s.fichier_path, s.numero, s.date_facture, s.fournisseur, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur, '
  + 's.fournisseur_siren, s.iban_normalise, s.piece_jointe from public.factures_scans s where s.facture_id = $1 order by s.rang desc limit 1';
const SQL_LIGNES_EN_COURS = 'select l."position", l.reference_fournisseur, l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.remise_pct, l.montant_ht, l.taux_tva '
  + 'from public.lignes_facture l where l.facture_id = $1 order by l."position"';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_VERROU_FICHE = 'select 1 from public.factures_identite where id = $1 for update';
// Tout ce qui est « le document » vient du scan affiché (jamais retapé) ; seuls le fournisseur, le numéro et l'analyse viennent de la nouvelle lecture.
const SQL_SCAN = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, '
  + 'montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_FOND}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, $4, $5, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, $2::jsonb, null from public.factures_scans s where s.id = $3 returning id';
const SQL_LIGNES = 'select public.relecture_fond_remplacer_lignes($1, $2::jsonb, $3) as n';
const SQL_JOURNAL = 'select public.journaliser_modification(\'factures_scans\', $1, \'creation\', $2, null, $3::jsonb, $4::jsonb)';
const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + `values (null, $1, $2, '${WORKFLOW_COUT}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13)`;
// Brique A (migration 105) : le même ajout avec le lien vers la relecture (`lecture_ref` = « <facture>/fond-<version> », la source_ref du scan « relecture:fond »). Base sans 105 : SQL_COUT.
const SQL_COUT_LIE = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) '
  + `values (null, $1, $2, '${WORKFLOW_COUT}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13, $14)`;

/** Les coûts connus, en euros, du workflow (le plafond d'argent de la reprise) : un coût inconnu compte `parInconnu`. */
export const SQL_COUT_TOTAL = `select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = '${WORKFLOW_COUT}'`;

const jour = (v) => (v === null || v === undefined ? null : String(v).slice(0, 10));
const chiffres = (v) => String(v ?? '').replace(/\D/g, '');
const ibanDe = (x) => { const v = String(x?.iban ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(); return v || null; };
/** Le SIREN d'une analyse, comme la base (cles_facture) : 9 premiers chiffres d'un SIRET de 14, sinon un SIREN de 9, clé de Luhn bonne. */
export function sirenDeAnalyse(x) {
  const siret = chiffres(x?.fournisseur?.siret); const siren = chiffres(x?.fournisseur?.siren);
  const c = siret.length === 14 ? siret.slice(0, 9) : siren.length === 9 ? siren : null;
  return c && luhnValide(c) ? c : null;
}
const sans = (x, cles) => { const o = { ...(x ?? {}) }; for (const c of cles) delete o[c]; return o; };
const CLES_REPERES = ['annuaire', 'relecture_fond', 'relecture'];
const CLES_LIGNE = ['reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva'];
const nombre = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const texte = (v) => (v === null || v === undefined ? null : String(v).trim() || null);
function memesLignes(nouvelles, anciennes) {
  if (nouvelles.length !== anciennes.length) return false;
  return anciennes.every((a, i) => CLES_LIGNE.every((c) => (['reference_fournisseur', 'designation', 'unite'].includes(c) ? texte(a[c]) === texte(nouvelles[i][c]) : nombre(a[c]) === nombre(nouvelles[i][c]))));
}
/** Les états (rien d'autre : jamais une valeur de facture) des contrôles qui ne dépendent pas d'une autre facture : totaux, SIRET, destinataire. */
export function etatsControles({ extraction, type_document, fournisseur }, identite) {
  const etat = (c) => c.etat;
  return {
    totaux: etat(controleTotaux(extraction, type_document === 'avoir')),
    siret: etat(controleSiret(extraction, false, fournisseur)),
    destinataire: etat(controleDestinataire(extraction, identite)),
  };
}

/**
 * Relit UNE facture. Lève `refusFond(raison)` (aucune écriture de métier ; `.appels` = nombre d'appels payants faits) ou toute autre erreur (INATTENDUE : le pilotage arrête le lot).
 *  - acces, robot, config : la base, sous la voie du robot de lecture ; factureId ; version : entier de 1 à 999 (une facture n'est relue qu'une fois par version) ;
 *  - lireFacture, client, modele, modeleSecours, delais : le moteur (injecté) ; identite : l'identité de l'espace (identiteDestinataire) : OBLIGATOIRE ;
 *  - stockage : { lire(bucket, nom) } ; chercherEntreprise : l'annuaire officiel (information seulement) ; declencheur : 'planifie' ; maintenant.
 * Rend { ecrit: true, appels, lignes: { avant, apres }, siren: 'complete' | 'inchange', controles: { avant, apres } }.
 */
export async function relireAFond({
  lireFacture, acces, robot, config, factureId, version, stockage, identite, client, modele, modeleSecours, delais = null, chercherEntreprise = null,
  declencheur = 'planifie', maintenant = Date.now, avantAppelPayant = null,
}) {
  if (!Number.isInteger(version) || version < 1 || version > 999) throw new TypeError('relireAFond : version invalide');
  const reference = `${factureId}/fond-${version}`;
  const espace = identite?.siren ? { siren: identite.siren ?? null, siret: identite.siret ?? null, noms: [...(identite.noms ?? []), ...(identite.alias ?? [])] } : null;
  if (!espace) throw refusFond('identite_espace_illisible');

  // 1. Avant tout appel payant : transaction en LECTURE SEULE.
  const lire = async (cx) => {
    const af1 = (await cx.interroger(SQL_AFFECTATION_INSTALLEE)).rows[0]?.ok === true;
    const f = (await cx.interroger(sqlFiche(af1), [factureId, reference])).rows[0];
    if (!f) throw refusFond('introuvable');
    if (f.archivee) throw refusFond('archivee');
    if (f.statut !== 'a_valider') throw refusFond('decidee');
    if (f.decidee_un_jour) throw refusFond('rouverte');
    if (f.ligne_ajoutee) throw refusFond('ligne_ajoutee');
    if (f.corrigee) throw refusFond('corrigee');
    if (f.affectee) throw refusFond('affectee_a_la_main');
    if (f.deja_relue) throw refusFond('deja_relue');
    if (f.lecture_en_attente) throw refusFond('lecture_en_attente');
    const scan = (await cx.interroger(SQL_SCAN_AFFICHE, [factureId])).rows[0];
    const a = scan?.extraction;
    if (!a || typeof a !== 'object' || Array.isArray(a) || scan.extraction_erreur) throw refusFond('pas_lue');
    if (!scan.fichier_path) throw refusFond('fichier');
    const lignes = (await cx.interroger(SQL_LIGNES_EN_COURS, [factureId])).rows;
    return { fiche: f, scan, lignes };
  };
  const avant = await acces.dansTransaction(config, robot, true, async (cx) => {
    if (!(await cx.interroger(SQL_INSTALLEE)).rows[0]?.ok) throw refusFond('pas_installee');
    return lire(cx);
  });

  const fichier = await stockage.lire(config.bucket, `factures/${avant.scan.fichier_path}`);
  if (!fichier?.contenu?.length) throw refusFond('fichier');

  // 2. Hors de toute transaction : UN seul passage du moteur (jusqu'à 3 appels). Le coût de chaque appel est noté AVANT le suivant ; payé = noté, quoi qu'il arrive ensuite.
  // Juste avant le premier appel payant, APRÈS tous les contrôles gratuits : le pilotage y écrit sa marque « commencée » (un refus gratuit ou une coupure de base ne brûle donc aucune facture).
  if (typeof avantAppelPayant === 'function') await avantAppelPayant();
  let notes = 0;
  const noterCouts = async (appels) => {
    const aNoter = appels.slice(notes);
    if (!aNoter.length) return;
    await acces.dansTransaction(config, robot, false, async (cx) => {
      const lie = await lienCoutsInstalle(cx, config);
      for (const a of aNoter) {
        const valeurs = [factureId, avant.scan.piece_jointe ?? null, a.etape, declencheur, null, a.modele, a.jetons_entree, a.jetons_sortie,
          `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id ?? `${reference}/${a.etape}`];
        await ajouterCout(cx, config, { sqlLie: SQL_COUT_LIE, sqlSansLien: SQL_COUT, valeurs, lien: lie ? reference : null });
      }
    }).catch((e) => { if (e?.code !== '23505') throw e; });
    notes = appels.length;
  };
  let lu;
  try {
    lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(fichier.contenu) }, modele, modeleSecours, delais, client, espace, noterAppels: noterCouts, positions: true });
  } catch (e) {
    if (e instanceof ErreurIaTransitoire) await noterCouts(e.appels ?? []).catch(() => {});
    throw e;   // inattendu : le pilotage arrête le lot ; la marque « commencée » empêche de repayer cette facture
  }
  await noterCouts(lu.appels ?? []);
  const appels = (lu.appels ?? []).length;
  const non = (raison) => refusFond(raison, appels);

  // 3. Le bon document du PDF : celui qui porte le numéro de la fiche. Les AUTRES ne sont jamais écrits.
  if (!lu.ok) throw non('lecture_incomplete');
  const candidats = [lu, ...(lu.autres ?? [])].filter((d) => d?.scan && numeroNormalise(d.scan.numero ?? d.scan.extraction?.numero) === avant.fiche.numero_normalise);
  if (candidats.length !== 1) throw non('document_introuvable');
  const doc = candidats[0];
  const nouveau = doc.scan;
  const ancien = avant.scan;
  if (numeroNormalise(nouveau.numero) !== numeroNormalise(ancien.numero)) throw non('document_introuvable');
  if (!doc.lignes?.length || nouveau.extraction?.erreur) throw non('lecture_incomplete');

  // 4. La nouvelle lecture est-elle au moins aussi bonne ? (la base refait ses propres contrôles au cadenas)
  if (!memeFournisseur(nouveau, ancien)) throw non('fournisseur_different');
  const tvaAvant = ancien.extraction?.fournisseur?.tva_ue; const tvaApres = nouveau.extraction?.fournisseur?.tva_ue;
  if (tvaAvant && tvaAvant !== tvaApres) throw non('fournisseur_different');
  const sirenAvant = ancien.fournisseur_siren ?? avant.fiche.fournisseur_siren ?? null;
  const sirenApres = sirenDeAnalyse(nouveau.extraction);
  if (sirenApres && (sirenApres === espace.siren || (espace.siret && sirenApres === chiffres(espace.siret).slice(0, 9)))) throw non('siren_du_client');
  if (sirenAvant && !sirenApres) throw non('siren_perdu');
  if (sirenAvant && sirenApres !== sirenAvant) throw non('siren_different');
  if (avant.fiche.fournisseur_siren && sirenApres !== avant.fiche.fournisseur_siren) throw non('siren_different');
  if (centimes(ancien.montant_ht) === null) throw non('totaux_absents');
  if (!memeMontant(nouveau.montant_ht, ancien.montant_ht) || !memeMontant(nouveau.montant_ttc, ancien.montant_ttc) || centimes(nouveau.montant_tva) !== centimes(ancien.montant_tva)) throw non('totaux_differents');
  if (nouveau.type_document !== ancien.type_document || jour(nouveau.date_facture) !== jour(ancien.date_facture)) throw non('type_ou_date_differents');
  // La date d'échéance pilote la Trésorerie : jamais changée en silence (la même, ou complétée si elle manquait).
  const echAvant = ancien.extraction?.echeance ?? null;
  if (echAvant && (nouveau.extraction?.echeance ?? null) !== echAvant) throw non('type_ou_date_differents');
  const ibanAvant = ancien.iban_normalise ?? null; const ibanApres = ibanDe(nouveau.extraction);
  if (ibanAvant && !ibanApres) throw non('iban_perdu');
  if (ibanAvant && ibanApres !== ibanAvant) throw non('iban_different');
  if (faitLeHT(doc.lignes, ancien.montant_ht, ancien.type_document) !== true) throw non('lignes_ne_font_pas_le_ht');
  if (canonique(sans(nouveau.extraction, CLES_REPERES)) === canonique(sans(ancien.extraction, CLES_REPERES)) && memesLignes(doc.lignes, avant.lignes)) throw non('rien_de_neuf');

  // 5. L'annuaire officiel : information seulement (une panne ne bloque rien).
  const extraction = { ...nouveau.extraction };
  const numeroAnnuaire = extraction.fournisseur?.siret ?? extraction.fournisseur?.siren;
  if (numeroAnnuaire && typeof chercherEntreprise === 'function') {
    const r = await Promise.resolve(chercherEntreprise(numeroAnnuaire)).catch(() => null);
    extraction.annuaire = r?.disponible
      ? { interroge: true, disponible: true, trouve: r.trouve === true, actif: r.actif ?? null, denomination: r.nom ?? null }
      : { interroge: true, disponible: false };
  }
  const controles = { avant: etatsControles({ extraction: ancien.extraction, type_document: ancien.type_document, fournisseur: ancien.fournisseur }, identite),
    apres: etatsControles({ extraction, type_document: ancien.type_document, fournisseur: nouveau.fournisseur }, identite) };
  const siren = sirenAvant ? 'inchange' : sirenApres ? 'complete' : 'inchange';
  extraction.relecture_fond = { le: new Date(maintenant()).toISOString(), scan_precedent: ancien.id, version, controles };
  const lignes = { avant: avant.lignes.length, apres: doc.lignes.length };

  // 6. L'écriture : UNE transaction, sous les verrous de la relecture normale (070), état relu juste avant.
  try {
    await acces.dansTransaction(config, robot, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
      await cx.interroger(SQL_VERROU_FICHE, [factureId]);
      let apres;
      try { apres = await lire(cx); } catch (e) { if (e?.raison) throw non(e.raison === 'deja_relue' ? 'deja_relue' : 'changee'); throw e; }
      if (apres.scan.id !== ancien.id || apres.lignes.length !== avant.lignes.length) throw non('changee');
      const ecrit = (await cx.interroger(SQL_SCAN, [reference, JSON.stringify(extraction), ancien.id, nouveau.fournisseur, nouveau.numero])).rows[0];
      await cx.interroger(SQL_LIGNES, [factureId, JSON.stringify(doc.lignes), UTILISATEUR_ROBOT_LECTURE]);
      // PR 12c-1 : les repères des lignes remplacées (anciens archivés), dans la même transaction, en un appel ; jamais bloquant.
      const reperes = reperesDeLaLecture({ pages: lu.pages_positionnees, lignes: doc.lignes, extraction: doc.scan.extraction });
      if (reperes.length) await noterReperesFacture(cx, factureId, reperes, { remplacer: true });   // rien de sûr à ranger : la base n'est pas interrogée
      // Des COMPTES et des états seulement : jamais un numéro, un montant ni un nom.
      await cx.interroger(SQL_JOURNAL, [ecrit.id, UTILISATEUR_ROBOT_LECTURE, JSON.stringify({ scan: ancien.id }),
        JSON.stringify({ relecture_de: factureId, demandee_par: 'routine', lignes, siren, controles_avant: controles.avant, controles_apres: controles.apres })]);
    });
  } catch (e) {
    if (e?.raison) throw e;
    const detail = { relecture_siren_different: 'siren_different', facture_doublon: 'doublon', relecture_saisie: 'contestee_ou_a_negocier', relecture_association: 'lien_article',
      lignes_corrigees_a_la_main: 'corrigee_a_la_main', lignes_affectees_a_la_main: 'affectee_a_la_main' }[e?.detail];
    if (detail) throw non(detail);
    if (e?.detail === 'relecture_refusee') {
      // Le cadenas a refusé : si l'état a changé depuis la lecture, c'est « changée » ; sinon c'est inattendu (on n'a pas prévu ce refus) : le lot s'arrête.
      const encore = await acces.dansTransaction(config, robot, true, lire).then((x) => x.scan.id === ancien.id, () => false);
      if (!encore) throw non('changee');
    }
    throw e;
  }
  return { ecrit: true, appels, lignes, siren, controles };
}
