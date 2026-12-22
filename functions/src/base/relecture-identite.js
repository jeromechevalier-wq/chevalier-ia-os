// La RELECTURE D'IDENTITÉ d'UNE facture « À valider » sans SIREN (migration 111, 16/12/2026) : on relit la facture avec l'IA (moteur d'aujourd'hui) et on n'ajoute QUE le SIREN, le SIRET
// et le n° de TVA (complété seulement) du fournisseur. Consigne de Jérôme (16/12/2026) : « seuls SIREN/SIRET mis à jour, jamais une correction humaine écrasée, journal, annulable ».
// Ce qui s'écrit, dans UNE transaction (tout ou rien) : un scan « relecture:identite » (copie EXACTE du scan affiché, ancien scan intact) et une ligne de journal. Le SIREN de la fiche se recale par
// le déclencheur existant de la base ; il est RELU juste après, dans la même transaction : resté vide (le recalage se tait sur un doublon) = tout est annulé, refus « doublon ».
// Une ligne `couts_ia` est écrite par appel payant, AVANT tout le reste (même si la relecture est ensuite refusée).
// Ce qui ne s'écrit JAMAIS : le nom, l'adresse, un n° de TVA d'un autre pays de l'UE, les lignes, la décision, le fournisseur choisi ; ni rien au moindre doute de la lecture (deux numéros,
// numéro ambigu, nom différent (sauf SIREN déjà connu pour ce nom, décision du 16/12/2026), fournisseur = client) : on préfère moins de SIREN écrits à un seul SIREN faux (les écrans déduisent
// le fournisseur du SIREN de la fiche).
// Décisions du 16/12/2026 : (B) le document du PDF est retrouvé par son numéro sans séparateurs (espaces, tirets, barres, points) quand la comparaison habituelle ne trouve rien ;
// (C) les numéros CONNUS de l'espace (Réglages) sont retirés avant de juger une contradiction entre SIREN et SIRET (option `doutesSansNumerosClient` du moteur, posée ici seulement).
// Fichier à part de relecture-facture.js : relecture-fond.js importe déjà relecture-facture.js (l'import inverse ferait une boucle).
// Appelant : le lanceur en lot (relecture-identite-lot.js, outils/base/relire-identite-lot.mjs), sous la voie du robot de lecture. Aucun écran, aucun outil de l'assistant, aucune porte.
// Réservé à la maison qui a une base : absent de functions-plateforme/ (aucune base chez les clients de la plateforme).
import { ErreurPorte } from './porte-requetes.js';
import { UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurIaTransitoire } from './lecture-factures/moteur.js';
import { centimes, memeMontant } from './relecture-facture.js';
import { sirenDeAnalyse } from './relecture-fond.js';
import { numeroNormalise } from '../../partage/achats-controles.js';
import { lienCoutsInstalle, ajouterCout } from './historique-facture.js';

export const WORKFLOW_IDENTITE = 'relecture-identite';
export const SOURCE_IDENTITE = 'relecture:identite';
/** La seule voie que le cadenas accepte pour ce scan : `app.utilisateur` et « par où » valent alors `robot:lecture`. */
export const ROBOT_IDENTITE = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });

/** Chaque refus est une RAISON NOMMÉE (la clé) : le rapport du lot la reprend telle quelle. Rien n'est écrit dans aucun de ces cas (sauf les coûts déjà payés). */
export const REFUS_IDENTITE = Object.freeze({
  pas_installee: [503, 'La relecture d\'identité n\'est pas encore installée dans la base.'],
  introuvable: [404, 'Facture introuvable.'],
  archivee: [409, 'Facture encore marquée archivée (ancien archivage) : elle n\'est pas relue.'],
  decidee: [409, 'Seule une facture « À valider » est relue.'],
  rouverte: [409, 'Facture rouverte (déjà décidée une fois) : elle n\'est pas relue.'],
  corrigee: [409, 'Facture corrigée à la main (ou SIREN ou numéro corrigé un jour) : elle n\'est pas relue.'],
  cles: [409, 'Les références de cette facture (SIREN, numéro) ne sont pas à jour : elle n\'est pas relue.'],
  lecture_en_attente: [409, 'La lecture normale de cette facture n\'est pas finie.'],
  pas_lue: [409, 'Cette facture n\'a pas encore de lecture réussie.'],
  fichier: [409, 'Le PDF de cette facture est introuvable.'],
  totaux_absents: [409, 'La lecture affichée n\'a pas de total HT (ou pas de numéro) : à regarder par une personne.'],
  deja_identifiee: [409, 'Cette facture a déjà un SIREN.'],
  fournisseur_deja_choisi: [409, 'Le fournisseur de cette facture est déjà choisi : il fait foi.'],
  fournisseur_ue: [409, 'Fournisseur d\'un autre pays de l\'UE : pas de SIREN à ajouter.'],
  identite_douteuse: [409, 'La lecture doute du fournisseur (numéros qui se contredisent, fournisseur et client inversés...) : rien n\'a été écrit.'],
  identite_espace_illisible: [409, 'L\'identité de l\'espace est illisible : aucune relecture (le SIREN du client ne serait pas protégé).'],
  lecture_ratee: [409, 'La nouvelle lecture a échoué : rien n\'a été écrit.'],
  document_introuvable: [409, 'Aucun document du PDF n\'a le numéro de cette facture (ou plusieurs l\'ont) : rien n\'a été écrit.'],
  totaux_differents: [409, 'La date, le type ou les totaux diffèrent de la lecture actuelle : rien n\'a été écrit.'],
  fournisseur_different: [409, 'La nouvelle lecture donne un autre nom de fournisseur : rien n\'a été écrit.'],
  rien_trouve: [409, 'Aucun SIREN lisible sur la facture : rien n\'a été écrit.'],
  siren_du_client: [409, 'Le SIREN lu est celui de l\'entreprise qui reçoit les factures : rien n\'a été écrit.'],
  doublon: [409, 'Une autre facture porte déjà ce SIREN et ce numéro : rien n\'a été écrit.'],
  changee: [409, 'La facture a changé pendant la relecture : rien n\'a été écrit.'],
});
export const refusIdentite = (raison, appels = 0, plus = {}) => {
  const [statut, message] = REFUS_IDENTITE[raison];
  const e = new ErreurPorte(statut, raison, message);
  e.raison = raison;
  e.appels = appels;
  Object.assign(e, plus);
  return e;
};
/** Les avertissements de la lecture qui disent un DOUTE sur les numéros du fournisseur (mêmes clés que le contrôle de l'écran, achats-controles.js) : un seul suffit, rien n'est écrit. */
export const AVERTISSEMENTS_DOUTEUX = Object.freeze(['identifiants_differents', 'identifiant_ambigu', 'tva_differente_du_siret', 'tva_cle_incorrecte', 'tva_siren_invalide', 'identite_client_inconnue']);
const CLES_DOUTE = ['inversion', 'fournisseur_ecarte', 'fournisseur_doute'];

const SQL_INSTALLEE = 'select to_regprocedure(\'public.relecture_identite()\') is not null as ok';
const SQL_FICHE = 'select i.archive_le is not null as archivee, public.statut_de_facture(i.id) as statut, i.fournisseur_siren, i.fournisseur_id, i.numero_normalise, '
  + 'public.facture_a_corrections_en_vigueur(i.id) as corrigee, '
  + 'exists (select 1 from public.factures_corrections c where c.facture_id = i.id and c.champ in (\'siren\', \'numero\')) as identite_corrigee, '
  + 'exists (select 1 from public.factures_decisions d where d.facture_id = i.id) as decidee_un_jour, '
  + 'exists (select 1 from public.factures_scans c where c.facture_id = i.id and c.source_nom = \'courriel:courrier\' and not exists '
  + '(select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = c.id::text)) as lecture_en_attente, '
  + '(k.siren, k.numero_normalise) is not distinct from (i.fournisseur_siren, i.numero_normalise) as cles_a_jour '
  + 'from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k where i.id = $1';
const SQL_SCAN_AFFICHE = 'select s.id, s.fichier_path, s.numero, s.date_facture, s.fournisseur, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur, '
  + 's.fournisseur_siren, s.piece_jointe from public.factures_scans s where s.facture_id = $1 order by s.rang desc limit 1';
/** Le doublon, en LECTURE SEULE (l'essai le dit sans rien écrire ; le pour de bon le refait au cadenas, sous verrou). */
const SQL_AUTRE_FICHE = 'select i.id from public.factures_identite i where i.id <> $1 and i.fournisseur_siren = $2 and i.numero_normalise = $3 limit 1';
/** (A) Les noms enregistrés (distincts) des AUTRES factures qui portent déjà ce SIREN (même espace : la base isole). Ne comptent pas : une facture refusée, archivée ou marquée « test ». Lecture seule. */
export const SQL_SIREN_CONNU = 'select distinct s.fournisseur as nom_enregistre from public.factures_identite i '
  + 'cross join lateral (select x.fournisseur from public.factures_scans x where x.facture_id = i.id order by x.rang desc limit 1) s '
  + 'where i.fournisseur_siren = $2 and i.id <> $1 and i.archive_le is null and not i.test and public.statut_de_facture(i.id) <> \'refusee\' limit 200';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_VERROU_FICHE = 'select 1 from public.factures_identite where id = $1 for update';
// Tout vient du scan affiché, sauf la référence et l'analyse : l'ancienne, avec l'ajout posé par-dessus (la base contrôle que rien d'autre ne change).
const SQL_SCAN = 'insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, '
  + 'montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + `select '${SOURCE_IDENTITE}', $1, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero, s.date_facture, `
  + 's.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || $2::jsonb, s.extraction_erreur from public.factures_scans s where s.id = $3 returning id';
const SQL_SIREN_FICHE = 'select fournisseur_siren from public.factures_identite where id = $1';
const SQL_JOURNAL = 'select public.journaliser_modification(\'factures_scans\', $1, \'creation\', $2, null, $3::jsonb, $4::jsonb)';
const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + `values (null, $1, $2, '${WORKFLOW_IDENTITE}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13)`;
const SQL_COUT_LIE = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) '
  + `values (null, $1, $2, '${WORKFLOW_IDENTITE}', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'openrouter', $13, $14)`;

const jour = (v) => (v === null || v === undefined ? null : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10));
const chiffres = (v) => String(v ?? '').replace(/\D/g, '');
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const present = (v) => v !== null && v !== undefined && v !== false && v !== '';
const nomNu = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Le même nom de fournisseur : identique (sans accents, ni espaces, ni ponctuation), ou l'un contient l'autre (4 caractères au moins). Nom enregistré vide : on ne compare pas. */
export function memeNom(lu, enregistre) {
  const b = nomNu(enregistre);
  if (!b) return true;
  const a = nomNu(lu);
  if (!a) return false;
  return a === b || (b.length >= 4 && a.includes(b)) || (a.length >= 4 && b.includes(a));
}
/** (A) Vrai si au moins UN nom enregistré d'une autre facture portant ce SIREN est « le même » que le nom enregistré de la facture relue (memeNom). Nom vide d'un côté : ne compte pas. */
export function sirenDejaConnu(nomsEnregistres, nomFacture) {
  if (!nomNu(nomFacture)) return false;
  return (Array.isArray(nomsEnregistres) ? nomsEnregistres : []).some((n) => nomNu(n) !== '' && memeNom(n, nomFacture));
}
/** (B) Le numéro de facture sans AUCUN séparateur (espace, tiret, barre, point...), puis la règle de numeroNormalise (majuscules, zéros de tête retirés si tout est chiffre). Sert SEULEMENT à retrouver le document dans le PDF. */
export const numeroCompact = (n) => numeroNormalise(String(n ?? '').replace(/[^A-Za-z0-9]/g, ''));
/** La lecture doute-t-elle du fournisseur ? (clés de doute, ou un avertissement de la liste) */
export function douteIdentite(extraction) {
  const x = objet(extraction) ?? {};
  if (CLES_DOUTE.some((c) => present(x[c]))) return true;
  const a = Array.isArray(x.avertissements) ? x.avertissements : [];
  return a.some((v) => typeof v === 'string' && AVERTISSEMENTS_DOUTEUX.some((k) => v === k || v.startsWith(`${k}:`)));
}
/** Les SIREN de l'entreprise qui reçoit : l'espace (SIREN, 9 premiers chiffres du SIRET) et le destinataire lu (nouvelle lecture et scan affiché). */
export function sirensDuClient(espace, ...extractions) {
  const l = [espace?.siren, chiffres(espace?.siret).slice(0, 9)];
  for (const x of extractions) {
    const d = objet(objet(x)?.destinataire);
    if (d) { l.push(chiffres(d.siren)); l.push(chiffres(d.siret).slice(0, 9)); }
  }
  return new Set(l.map(chiffres).filter((c) => c.length === 9));
}
/**
 * L'AJOUT posé par-dessus l'analyse du scan affiché : le fournisseur d'avant avec siren, siret (et tva s'il manquait) ; l'origine de l'identifiant si la lecture en donne une ; le repère.
 * Jamais le nom, l'adresse, ni `tva_ue`. Rend null s'il n'y a pas de SIREN.
 */
/** Vrai quand la lecture donne un SIREN de 9 chiffres ET un SIRET de 14 chiffres d'une AUTRE entreprise (ses 9 premiers chiffres diffèrent) : jamais écrit. */
export function siretContredit(x) {
  const siret = chiffres(x?.fournisseur?.siret); const siren = chiffres(x?.fournisseur?.siren);
  return siret.length === 14 && siren.length === 9 && !siret.startsWith(siren);
}
/** (C) Une copie de l'analyse où le SIREN et le SIRET du fournisseur sont mis à null s'ils sont ceux de l'ESPACE (SIRET : ses 9 premiers chiffres). `connus` = sirensDuClient(espace), sans aucune analyse. Sert SEULEMENT à juger la contradiction. */
export function sansNumerosClient(x, connus) {
  const f = objet(x?.fournisseur);
  if (!f) return x;
  const siren = chiffres(f.siren); const siret = chiffres(f.siret);
  return { ...x, fournisseur: { ...f, ...(connus.has(siren) ? { siren: null } : {}), ...(siret.length >= 9 && connus.has(siret.slice(0, 9)) ? { siret: null } : {}) } };
}
export function ajoutIdentite(ancienne, nouvelle, { le, scan, modele }) {
  const siren = sirenDeAnalyse(nouvelle);
  if (!siren) return null;
  const f = objet(nouvelle?.fournisseur) ?? {};
  const avant = objet(ancienne?.fournisseur) ?? {};
  const siret = chiffres(f.siret);
  const tva = typeof f.tva === 'string' && f.tva.trim() ? f.tva.trim() : null;
  const tvaAvant = typeof avant.tva === 'string' && avant.tva.trim() ? avant.tva : null;
  const fournisseur = { ...avant, siren, siret: siret.length === 14 && siret.startsWith(siren) ? siret : null };
  if (!tvaAvant && tva) fournisseur.tva = tva;
  const avertissements = Array.isArray(nouvelle?.avertissements) ? nouvelle.avertissements.filter((a) => typeof a === 'string') : [];
  return {
    fournisseur,
    ...(typeof nouvelle?.origine_identifiant === 'string' && nouvelle.origine_identifiant ? { origine_identifiant: nouvelle.origine_identifiant } : {}),
    relecture_identite: { le, scan, avertissements, modele: modele ?? null },
  };
}

/**
 * Relit UNE facture. Lève `refusIdentite(raison)` (aucune écriture de métier ; `.appels` = nombre d'appels payants faits ; `.autre` = l'id de l'autre fiche pour un doublon) ou toute autre
 * erreur (INATTENDUE : le lot s'arrête).
 *  - lireFacture, client, modele, modeleSecours, delais : le moteur (injecté) ; acces, config : la base ; robot : ROBOT_IDENTITE (imposé) ; factureId ;
 *  - demandeePar : l'e-mail de la personne qui lance le lot (OBLIGATOIRE, rangé dans le journal) ; identite : l'identité de l'espace (identiteDestinataire), OBLIGATOIRE ;
 *  - stockage : { lire(bucket, nom) } ; essai : vrai = tout jusqu'à l'ajout, AUCUNE écriture de métier (coûts seulement) ; maintenant.
 * Rend { ecrit, essai, siren, siret, origine, appels } (+ `siren_deja_connu: true` quand le nom relu diffère mais que le SIREN est déjà connu pour ce nom, décision (A) du 16/12/2026).
 */
export async function relireIdentite({
  lireFacture, acces, robot = ROBOT_IDENTITE, config, factureId, demandeePar, stockage, identite, client, modele, modeleSecours, delais = null, essai = false, maintenant = Date.now,
}) {
  if (typeof demandeePar !== 'string' || !demandeePar.includes('@')) throw new TypeError('relireIdentite : demandeePar (e-mail de la personne qui lance) obligatoire');
  if (robot?.voie !== ROBOT_IDENTITE.voie || robot?.utilisateur !== ROBOT_IDENTITE.utilisateur) throw new TypeError('relireIdentite : voie du robot de lecture obligatoire');
  const espace = identite?.siren ? { siren: identite.siren ?? null, siret: identite.siret ?? null, noms: [...(identite.noms ?? []), ...(identite.alias ?? [])], doutesSansNumerosClient: true } : null;
  if (!espace) throw refusIdentite('identite_espace_illisible');

  // (a) Avant tout appel payant : transaction en LECTURE SEULE. Tous ces refus sont GRATUITS.
  const lire = async (cx) => {
    const f = (await cx.interroger(SQL_FICHE, [factureId])).rows[0];
    if (!f) throw refusIdentite('introuvable');
    if (f.archivee) throw refusIdentite('archivee');
    if (f.statut !== 'a_valider') throw refusIdentite('decidee');
    if (f.decidee_un_jour) throw refusIdentite('rouverte');
    if (f.corrigee || f.identite_corrigee) throw refusIdentite('corrigee');
    if (!f.cles_a_jour) throw refusIdentite('cles');
    if (f.lecture_en_attente) throw refusIdentite('lecture_en_attente');
    const scan = (await cx.interroger(SQL_SCAN_AFFICHE, [factureId])).rows[0];
    const a = objet(scan?.extraction);
    if (!a || scan.extraction_erreur) throw refusIdentite('pas_lue');
    if (!scan.fichier_path) throw refusIdentite('fichier');
    const fa = objet(a.fournisseur) ?? {};
    if (f.fournisseur_siren || scan.fournisseur_siren || /[0-9]/.test(String(fa.siren ?? '')) || /[0-9]/.test(String(fa.siret ?? ''))) throw refusIdentite('deja_identifiee');
    if (f.fournisseur_id) throw refusIdentite('fournisseur_deja_choisi');
    if (present(fa.tva_ue)) throw refusIdentite('fournisseur_ue');
    if (CLES_DOUTE.some((c) => present(a[c]))) throw refusIdentite('identite_douteuse');
    if (centimes(scan.montant_ht) === null || !f.numero_normalise) throw refusIdentite('totaux_absents');
    return { fiche: f, scan };
  };
  const avant = await acces.dansTransaction(config, robot, true, async (cx) => {
    if (!(await cx.interroger(SQL_INSTALLEE)).rows[0]?.ok) throw refusIdentite('pas_installee');
    return lire(cx);
  });
  const ancien = avant.scan;
  const reference = `${factureId}/${ancien.id}`;

  // (c) Le PDF.
  const fichier = await stockage.lire(config.bucket, `factures/${ancien.fichier_path}`);
  if (!fichier?.contenu?.length) throw refusIdentite('fichier');

  // (d) Hors de toute transaction : UN passage du moteur, avec l'IA. Le coût de chaque appel est noté AVANT le suivant ; payé = noté, quoi qu'il arrive ensuite.
  // Référence d'un coût : l'id de l'appel chez le fournisseur d'IA, sinon « <facture>/identite/<début>/<n>-<étape> » (jamais fixe : un essai puis le pour de bon ne se marchent pas dessus).
  // Lien vers la lecture (105) : seulement pour de bon (en essai, le scan n'existera jamais).
  const debut = new Date(maintenant()).toISOString();
  let notes = 0;
  const noterCouts = async (appels) => {
    const aNoter = appels.slice(notes);
    if (!aNoter.length) return;
    await acces.dansTransaction(config, robot, false, async (cx) => {
      const lie = !essai && await lienCoutsInstalle(cx, config);
      for (const [k, a] of aNoter.entries()) {
        const valeurs = [factureId, ancien.piece_jointe ?? null, a.etape, 'manuel', null, a.modele, a.jetons_entree, a.jetons_sortie,
          `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id ?? `${factureId}/identite/${debut}/${notes + k + 1}-${a.etape}`];
        await ajouterCout(cx, config, { sqlLie: SQL_COUT_LIE, sqlSansLien: SQL_COUT, valeurs, lien: lie ? reference : null });
      }
    }).catch((e) => { if (e?.code !== '23505') throw e; });
    notes = appels.length;
  };
  let lu;
  try {
    // Seule l'identité est gardée : la relecture d'un scan avec la consigne d'une règle de fournisseur coûterait un appel pour rien (relireScans: false).
    lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(fichier.contenu) }, modele, modeleSecours, delais, client, espace, noterAppels: noterCouts, relireScans: false });
  } catch (e) {
    if (e instanceof ErreurIaTransitoire) await noterCouts(e.appels ?? []).catch(() => {});
    throw e;   // erreur d'appel : le lot la compte (trois d'affilée l'arrêtent)
  }
  await noterCouts(lu?.appels ?? []);
  const appels = (lu?.appels ?? []).length;
  const non = (raison, plus) => refusIdentite(raison, appels, plus);

  // (e) Le bon document du PDF : même numéro, même date, même type, mêmes totaux au centime (les LIGNES ne comptent pas : seule l'identité est prise).
  if (!lu?.ok) throw non('lecture_ratee');
  // (B) En deux temps : la comparaison d'aujourd'hui d'abord ; seulement si elle ne trouve AUCUN document, la même sans séparateurs (décision du 16/12/2026).
  const documents = [lu, ...(lu.autres ?? [])].filter((d) => d?.scan);
  const numeroLu = (d) => d.scan.numero ?? d.scan.extraction?.numero;
  let memeNumero = documents.filter((d) => numeroNormalise(numeroLu(d)) === avant.fiche.numero_normalise);
  if (!memeNumero.length) {
    const cible = numeroCompact(avant.fiche.numero_normalise);
    memeNumero = cible === null ? [] : documents.filter((d) => { const c = numeroCompact(numeroLu(d)); return c !== null && c === cible; });
  }
  if (!memeNumero.length) throw non('document_introuvable');
  const accord = memeNumero.filter(({ scan: n }) => jour(n.date_facture) === jour(ancien.date_facture) && n.type_document === ancien.type_document
    && memeMontant(n.montant_ht, ancien.montant_ht) && memeMontant(n.montant_ttc, ancien.montant_ttc) && centimes(n.montant_tva) === centimes(ancien.montant_tva));
  if (!accord.length) throw non('totaux_differents');
  if (accord.length > 1) throw non('document_introuvable');
  const nouveau = accord[0].scan;
  const nx = objet(nouveau.extraction) ?? {};

  // (e bis) Jamais un SIREN douteux.
  if (douteIdentite(nx)) throw non('identite_douteuse');
  if (present(objet(nx.fournisseur)?.tva_ue)) throw non('fournisseur_ue');
  const clients = sirensDuClient(espace, nx, ancien.extraction);   // pour le refus « siren_du_client » : l'espace ET les destinataires lus (comme avant)
  const connusEspace = sirensDuClient(espace);                      // (C) les numéros CONNUS de l'espace seulement (Réglages), jamais un destinataire lu par l'IA
  const nomRelu = nouveau.fournisseur ?? nx.fournisseur?.nom;
  const nomDifferent = !memeNom(nomRelu, ancien.fournisseur);
  const nomReluVide = !nomNu(nomRelu);   // (A) un nom relu vide ou absent n'est pas « un autre nom » : pas d'assouplissement, le refus d'avant reste

  // (f) Le SIREN : lisible, et jamais celui du client. Un SIRET et un SIREN lus qui se contredisent : rien n'est écrit (le calcul de repli, SIRET d'abord, suit cles_facture).
  // (C) Les numéros CONNUS de l'espace sont retirés avant de juger la contradiction ; le SIREN écrit vient toujours de l'analyse COMPLÈTE (jamais un SIREN « deviné »).
  const contredit = siretContredit(sansNumerosClient(nx, connusEspace));
  const siren = sirenDeAnalyse(nx);
  // (A) Nom relu différent : accepté seulement si ce SIREN, lisible et pas celui du client, est déjà sur une autre facture au même nom enregistré. Sinon « fournisseur_different », comme avant.
  let sirenConnu = false;
  if (nomDifferent) {
    if (nomReluVide || contredit || !siren || clients.has(siren)) throw non('fournisseur_different');
    const noms = await acces.dansTransaction(config, robot, true, async (cx) => (await cx.interroger(SQL_SIREN_CONNU, [factureId, siren])).rows.map((r) => r.nom_enregistre));
    if (!sirenDejaConnu(noms, ancien.fournisseur)) throw non('fournisseur_different');
    sirenConnu = true;
  }
  if (contredit) throw non('identite_douteuse');
  if (!siren) throw non('rien_trouve');
  if (clients.has(siren)) throw non('siren_du_client');

  // (g) L'ajout.
  const dernier = (lu.appels ?? []).at(-1);
  const ajout = ajoutIdentite(ancien.extraction, nx, { le: new Date(maintenant()).toISOString(), scan: ancien.id, modele: dernier?.modele ?? null });
  const resultat = { ecrit: false, essai, siren, siret: ajout.fournisseur.siret, origine: ajout.origine_identifiant ?? null, appels, ...(sirenConnu ? { siren_deja_connu: true } : {}) };

  // Le doublon, en lecture seule : dit à l'essai, et AVANT d'ouvrir la transaction d'écriture (l'id de l'autre fiche pour le rapport).
  const autre = await acces.dansTransaction(config, robot, true, async (cx) => (await cx.interroger(SQL_AUTRE_FICHE, [factureId, siren, avant.fiche.numero_normalise])).rows[0]?.id ?? null);
  if (autre) throw non('doublon', { autre });
  if (essai) return resultat;

  // (h) L'écriture : UNE transaction, sous les verrous de la relecture (070), état relu juste avant ; la fiche relue juste après.
  try {
    await acces.dansTransaction(config, robot, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`relecture:${config.espace}:${factureId}`]);
      await cx.interroger(SQL_VERROU_FICHE, [factureId]);
      let apres;
      try { apres = await lire(cx); } catch (e) { if (e?.raison) throw non(e.raison === 'deja_identifiee' ? 'deja_identifiee' : 'changee'); throw e; }
      if (apres.scan.id !== ancien.id) throw non('changee');
      const ecrit = (await cx.interroger(SQL_SCAN, [reference, JSON.stringify(ajout), ancien.id])).rows[0];
      // Ceinture : le recalage de la fiche (074) se tait dans trois cas (doublon par SIREN, par fournisseur, ou au même instant) : la fiche DOIT avoir ce SIREN, sinon tout est annulé.
      const fiche = (await cx.interroger(SQL_SIREN_FICHE, [factureId])).rows[0];
      if (fiche?.fournisseur_siren !== siren) throw non('doublon');
      // Des états seulement : jamais un montant ni un nom (le SIREN est une référence publique d'entreprise, déjà rangée sur la fiche).
      await cx.interroger(SQL_JOURNAL, [ecrit.id, UTILISATEUR_ROBOT_LECTURE, JSON.stringify({ scan: ancien.id }),
        JSON.stringify({ relecture_identite_de: factureId, siren, origine: resultat.origine, demandee_par: demandeePar, demandee_par_ou: 'lot', ...(sirenConnu ? { siren_deja_connu: true } : {}) })]);
    });
  } catch (e) {
    if (e?.raison) throw e;
    if (e?.detail === 'facture_doublon') throw non('doublon');
    if (e?.detail === 'relecture_refusee') {
      // Le cadenas a refusé : si l'état a changé depuis la lecture, c'est « changée » ; sinon c'est inattendu (refus non prévu ici) : le lot s'arrête.
      const encore = await acces.dansTransaction(config, robot, true, lire).then((x) => x.scan.id === ancien.id, () => false);
      if (!encore) throw non('changee');
    }
    throw e;
  }
  return { ...resultat, ecrit: true };
}
