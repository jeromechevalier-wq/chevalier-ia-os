// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// Module Achats (factures), PR 12d-1 (migration 130) : le RATTRAPAGE EN LOT des repères de surlignage des anciennes factures, avec un essai sur dix factures puis la suite. Écran seulement, titulaire seul.
// CINQ actions d'un seul service (préfixe `achats_reperes_lot_`) : `etat` (lecture), `preparer` (recense les fichiers par le code seul), `traiter` (UN passage par appel), `annuler_essai` (retour arrière exact de l'essai),
// `plafond` (C5a, 22/12/2026 : le plafond d'argent de l'IA pour l'espace, champ `reperes_ia_plafond_eur` de la fiche reglages_maison/maison, écrit par le serveur avec sa ligne de journal ; titulaire seul).
// Le code d'abord : un PDF texte ou un Factur-X se range par le code seul (briques de la 12c : `repererFacture`, `noterReperesFacture`), gratuit. Un PDF scanné passe d'abord par l'OCR du serveur, gratuit
// (PR « OCR des scans », `lecture-factures/ocr.js`) ; s'il reste des lignes sans cadre, et seulement alors, il peut appeler l'IA (un modèle de vision qui POSE les rangées ; le code choisit) :
// jamais un PDF texte (re-trié avant l'envoi), jamais une photo (JPG, PNG : `image_non_lue`), jamais un montant ni une quantité dans la consigne. Un appel payant n'a lieu qu'après une RÉSERVATION (issue `en_cours`,
// `tentatives` + 1, `appel_le`) ; au plus deux appels payants par facture, pour toujours. Le plafond du jour et le coût se comptent dans la table des passages, JAMAIS en relisant `couts_ia` (aucun droit de lecture n'est ajouté).
// Le rattrapage ne modifie jamais une facture, une ligne, un scan ni un montant : il range des repères (par la fonction de la 127) et ses propres passages. Il ne dépend d'aucune donnée de client.
// Le journal du serveur ne reçoit que { evenement, action, statut, code, dureeMs } : jamais un nom de fichier, de fournisseur, un numéro, un montant. Les réponses portent des nombres, des identifiants, des mots d'état
// et, pour la liste de l'essai seulement, le numéro et la date de chaque facture (valeurs lues en base). Titulaire = `comptes_jerome_seul` (jamais COMPTES_BASE) ; fiche illisible = refus.
import { createHash, randomUUID } from 'node:crypto';
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { SQL_MOTEUR, SQL_FACTURE_ET_SCAN } from './factures-reperes-rattrapage.js';
import { SQL_LIGNES_POUR_REPERES, noterReperesFacture, autresNumerosDuFichier, LISTE_ENTETE_SQL, estNatureEntete } from './factures-reperes.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { repererFacture } from './lecture-factures/reperes.js';
import { trierFormat, FORMATS } from './lecture-factures/format.js';
import { creerClientIA, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { LIGNES_IA_MAX } from './lecture-factures/reperes-ia.js';
import { pagesParOCR, cadresDuScan, lignesAReperer, lireRangeesParIA, DELAI_RANGEES_SCAN_MS, PAGES_RANGEES_MAX, BUDGET_OCR_MS } from './lecture-factures/ocr.js';
import { PAGES_LECTURE_MAX } from './lecture-factures/pdf.js';
import { nomSecretLecture } from './lecture-courrier.js';
import { LECTURES_IA_PAR_JOUR, limiteValide } from './lecture-limite.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { lirePlafondCentimes, ecrirePlafond, plafondIaValide, CHAMP_PLAFOND_IA, PLAFOND_IA_MIN_EUR, PLAFOND_IA_MAX_EUR, PLAFOND_IA_DEFAUT_CENTIMES } from './reperes-plafond-ia.js';

export const PREFIXE_REPERES_LOT = 'achats_reperes_lot_';
export const ACTIONS_REPERES_LOT = Object.freeze(['achats_reperes_lot_etat', 'achats_reperes_lot_preparer', 'achats_reperes_lot_traiter', 'achats_reperes_lot_annuler_essai', 'achats_reperes_lot_plafond']);
export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_NON_INSTALLEE = 'Le rattrapage n\'est pas installé dans cet espace.';
export const MESSAGE_MOTEUR_N8N = 'La lecture des factures de cet espace n\'est pas encore faite par notre code : le rattrapage attend.';
export const MESSAGE_PLAFOND_COUT = 'Le coût réel dépasse deux fois l\'estimation : j\'ai arrêté. Rien n\'est perdu.';
export const MESSAGE_COUT_IMPOSSIBLE = 'Le coût ne peut pas être noté dans cet espace : je n\'appelle pas l\'IA.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLES = Object.freeze({
  achats_reperes_lot_etat: ['action'],
  achats_reperes_lot_preparer: ['action', 'etape', 'lot_id'],
  achats_reperes_lot_traiter: ['action', 'lot_id', 'confirme'],
  achats_reperes_lot_annuler_essai: ['action', 'lot_id'],
  achats_reperes_lot_plafond: ['action', 'plafond_eur'],
});
export const ESSAI_TAILLE = 10;
export const ESSAI_VUES_MAX = 60;
export const PAQUET_RECENSEMENT = 25;
// C5a (22/12/2026) : l'essai prend jusqu'à DIX scans quand l'espace en a (avant : deux), étalés dans le temps (voir choisirEssai) ; toujours dix factures au plus.
export const ESSAI_SCANS_MAX = 10;
export const ESSAI_FACTURX_MAX = 2;
export const DELAI_EN_COURS_MS = 4 * 60 * 1000;
export const COUT_ESPACE_MAX_CENTIMES = PLAFOND_IA_DEFAUT_CENTIMES;   // garde-fou PAR DÉFAUT : jamais plus de 1 € d'IA pour un espace
// C5a (22/12/2026) : le plafond d'argent de l'IA pour l'espace se règle (fiche reglages_maison/maison, champ `reperes_ia_plafond_eur`, 0,10 à 10 €, au centime : reperes-plafond-ia.js).
// Absent, mal formé, hors bornes ou fiche illisible : le défaut (1 €), jamais plus. Seul le titulaire l'écrit, par l'action `plafond` (personne contrôlée ici, côté serveur).
export { plafondIaValide, CHAMP_PLAFOND_IA, PLAFOND_IA_MIN_EUR, PLAFOND_IA_MAX_EUR };
/** « 1 € », « 3 € », « 2,50 € » (centimes entiers). */
export const eurosEnClair = (centimes) => (centimes % 100 === 0 ? `${centimes / 100} €` : `${Math.floor(centimes / 100)},${String(centimes % 100).padStart(2, '0')} €`);
/** Le message de l'arrêt « coût de l'espace » : il dit le plafond en vigueur. */
export const messageCoutEspace = (centimes) => `Arrêté : le coût de l'IA dépasserait ${eurosEnClair(centimes)} pour cet espace. Je ne reprends rien tout seul. Rien n'est perdu.`;
export const MESSAGE_PLAFOND_INVALIDE = `Le plafond doit être un montant de ${String(PLAFOND_IA_MIN_EUR).replace('.', ',')}0 € à ${PLAFOND_IA_MAX_EUR} €, au centime près.`;
export const MESSAGE_PLAFOND_ILLISIBLE = 'Arrêté : le plafond d\'IA de cet espace est illisible pour l\'instant, je m\'arrête par prudence. Je ne reprends rien tout seul. Rien n\'est perdu.';
export const MESSAGE_PLAFOND_INDISPONIBLE = 'Le plafond n\'a pas pu être enregistré : réessaie dans un instant. Rien n\'a changé.';
// Valeur provisoire : un lot normal sur factures hétérogènes en donne facilement 15 à 30 % ; en dessous de 30 % on continue (seuil non encore tranché par le propriétaire).
// Le taux est pondéré par lignes et se compte EN DIRECT (pas avec nb_lignes / nb_reperes du passage) : lignes lues actives, hors éco-contributions (jamais de cadre, décision du propriétaire) ;
// une ligne est trouvée si elle porte un repère actif de nature « ligne » (un cadre de bon ou de chantier ne compense rien) ; une facture relue après son passage est hors mesure.
export const NON_RETROUVES_MAX = 0.3;
export const NON_RETROUVES_MIN_PASSAGES = 5;          // (sous cinq factures mesurées, un pourcentage ne veut rien dire)
export { MOTIF_ECO };                                // le motif des éco-contributions (lecture-factures/eco-contribution.js) : hors mesure du garde-fou, jamais de cadre
/** Le temps d'une exécution de la fonction (`basePorte` : 120 s), moins une marge pour écrire le résultat ; un appel payant n'est lancé que s'il lui reste au moins `DELAI_IA_MIN_MS`. */
export const TEMPS_FONCTION_MS = 105_000;
export const DELAI_IA_MIN_MS = 30_000;
export const SCANS_SANS_COUT_MAX = 2;                 // suite sans coût connu : au plus deux scans pour l'apprendre
export const MESSAGE_COUT_ESPACE = messageCoutEspace(COUT_ESPACE_MAX_CENTIMES);   // le texte du défaut (1 €), inchangé
const NOMS_GENRES = Object.freeze({ facturx: 'Factur-X', pdf_texte: 'PDF texte', pdf_scanne: 'PDF scanné' });
/** Le taux de lignes sans repère, arrondi AU DIXIÈME SUPÉRIEUR (jamais « 30 % » quand la règle est « plus de 30 % »), écrit « 42 % » ou « 30,4 % ». Calcul en entiers. */
export const tauxEnClair = (manquantes, lignes) => { const dixiemes = Math.ceil((manquantes * 1000) / lignes - 1e-9) / 10; return `${String(dixiemes).replace('.', ',')} %`; };
/**
 * « Arrêté : 42 % des lignes sans repère (surtout : Factur-X), plus que les 30 % permis. Je ne reprends rien tout seul. Rien n'est perdu, rien n'est effacé. » :
 * le taux, les genres de facture qui comptent le plus (jusqu'à deux) et POURQUOI l'arrêt (C5a : le seuil dépassé). L'arrêt n'efface rien (aucun repère archivé, aucun passage changé).
 */
export function messageNonRetrouves(manquantes, lignes, genres) {
  const surtout = (genres ?? []).filter((g) => g && Number(g.manquantes) > 0).sort((a, b) => Number(b.manquantes) - Number(a.manquantes) || String(a.genre).localeCompare(String(b.genre))).slice(0, 2).map((g) => NOMS_GENRES[g.genre] ?? g.genre);
  return `Arrêté : ${tauxEnClair(manquantes, lignes)} des lignes sans repère${surtout.length ? ` (surtout : ${surtout.join(', ')})` : ''}, plus que les ${Math.round(NON_RETROUVES_MAX * 100)} % permis. Je ne reprends rien tout seul. Rien n'est perdu, rien n'est effacé.`;
}
/** Depuis quand un appel payant pose des RANGÉES (ocr.js) : avant, une autre consigne, d'un autre prix (23/12/2026). */
export const METHODE_ACTUELLE_DEPUIS = '2026-12-22T15:44:56+01:00';
const FINALES = Object.freeze(['trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon']);
const LISTE_FINALES_SQL = FINALES.map((f) => `'${f}'`).join(', ');

// ————— Les requêtes (valeurs toujours en paramètres) —————
const SQL_INSTALLE = "select to_regclass('public.factures_reperes_passages') is not null as installe";
/** Une facture RATTRAPABLE : un fichier, une ligne lue active (pas ajoutée à la main), aucun repère actif (les cadres d'en-tête, numéro, date et totaux, ne comptent pas : `NATURES_ENTETE`), aucun passage final. Refusée, archivée ou décidée : comme les autres. */
export const SQL_RATTRAPABLES = 'select f.id, f.date_facture from public.factures f where f.fichier_path is not null '
  + 'and exists (select 1 from public.lignes_facture_detail d where d.facture_id = f.id and not d.ajoutee_a_la_main) '
  + `and not exists (select 1 from public.factures_reperes r where r.facture_id = f.id and r.archive_le is null and r.nature not in (${LISTE_ENTETE_SQL})) `
  + `and not exists (select 1 from public.factures_reperes_passages p where p.facture_id = f.id and p.issue in (${LISTE_FINALES_SQL}))`;
const SQL_REPERE_LIGNE = "exists (select 1 from public.factures_reperes r where r.ligne_id = d.id and r.nature = 'ligne' and r.archive_le is null)";
// Les lignes mesurées par le garde-fou ($1 = lot, $2 = MOTIF_ECO) : un seul morceau pour les deux requêtes.
const SQL_MESURE = "from public.factures_reperes_passages p join public.lignes_facture_detail d on d.facture_id = p.facture_id and not d.ajoutee_a_la_main "
  + "and (d.valeur_lue_designation is null or d.valeur_lue_designation !~* $2::text) "
  + "where p.lot = $1::uuid and p.nb_lignes > 0 and ((p.issue = 'trouves' and p.nb_reperes > 0) or p.issue in ('aucun_cadre', 'ia_sans_cadre')) "
  + "and not exists (select 1 from public.lignes_facture_detail n where n.facture_id = p.facture_id and not n.ajoutee_a_la_main and n.created_at > p.traite_le)";
const SQL = Object.freeze({
  installe: SQL_INSTALLE,
  nb_rattrapables: `select count(*)::int as n from (${SQL_RATTRAPABLES}) x`,
  lot_suite: "select lot from public.factures_reperes_passages where etape = 'suite' and issue not in ('annule', 'recense') order by cree_le desc, id desc limit 1",
  lot_suite_ouvert: "select lot from public.factures_reperes_passages where etape = 'suite' and issue <> 'annule' and lot_confirme_le is null order by cree_le desc, id desc limit 1",
  lot_essai_choisi: "select lot from public.factures_reperes_passages where etape = 'essai' and issue not in ('annule', 'recense') order by cree_le desc, id desc limit 1",
  lot_essai_ouvert: "select lot from public.factures_reperes_passages where etape = 'essai' and issue <> 'annule' order by cree_le desc, id desc limit 1",
  lot_etape: 'select etape from public.factures_reperes_passages where lot = $1::uuid limit 1',
  lot_nb_lignes: "select count(*)::int as n, count(*) filter (where issue <> 'recense')::int as choisies from public.factures_reperes_passages where lot = $1::uuid and issue <> 'annule'",
  avec_reperes: `select count(distinct facture_id)::int as n from public.factures_reperes where archive_le is null and nature not in (${LISTE_ENTETE_SQL})`,
  sans_cadre: "select count(*)::int as n from public.factures_reperes_passages where issue in ('aucun_cadre', 'ia_sans_cadre')",
  images_suite: "select count(*)::int as n from public.factures_reperes_passages where lot = $1::uuid and issue <> 'annule' and genre in ('image', 'pdf_scanne')",
  utilises_aujourdhui: "select count(*)::int as n from public.factures_reperes_passages where appel_le >= date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'",
  // Le total compte tout ; la moyenne (l'estimation) seulement les appels de la méthode d'aujourd'hui : l'ancienne méthode coûtait un autre prix.
  cout_connu: `select coalesce(sum(cout_eur), 0)::float8 as total, (avg(cout_eur) filter (where appel_le >= '${METHODE_ACTUELLE_DEPUIS}'::timestamptz))::float8 as moyenne from public.factures_reperes_passages where cout_eur is not null`,
  // C5a (relecture) : sous le verrou du jour, le plafond d'argent de l'espace se recontrôle avant chaque appel : coût connu, coût max d'un passage, appels en cours (tous lots).
  cout_reservation: "select coalesce(sum(cout_eur) filter (where cout_eur is not null), 0)::float8 as total, max(cout_eur)::float8 as maximum, "
    + "(count(*) filter (where issue = 'en_cours' and appel_le >= now() - interval '4 minutes'))::int as en_cours from public.factures_reperes_passages",
  essai_factures: 'select p.facture_id, f.numero, f.date_facture::text as date, p.genre, p.issue, p.nb_reperes, p.cout_eur::float8 as cout_eur from public.factures_reperes_passages p '
    + "join public.factures f on f.id = p.facture_id where p.lot = $1::uuid and p.issue not in ('recense', 'annule') order by f.date_facture desc nulls last, p.facture_id",
  candidates: `select x.id from (${SQL_RATTRAPABLES}) x where not exists (select 1 from public.factures_reperes_passages q where q.lot = $1::uuid and q.facture_id = x.id and q.issue <> 'annule') `
    + 'order by x.date_facture desc nulls last, x.id limit $2::int',
  restant: `select count(*)::int as n from (${SQL_RATTRAPABLES}) x where not exists (select 1 from public.factures_reperes_passages q where q.lot = $1::uuid and q.facture_id = x.id and q.issue <> 'annule')`,
  genres_connus: 'select distinct on (facture_id) facture_id, genre from public.factures_reperes_passages where facture_id = any($1::uuid[]) order by facture_id, cree_le desc, id desc',
  noter: 'select public.factures_passages_noter($1::uuid, $2::text, $3::jsonb) as r',
  recensees: 'select p.id, p.facture_id, p.genre from public.factures_reperes_passages p join public.factures f on f.id = p.facture_id '
    + "where p.lot = $1::uuid and p.issue = 'recense' order by f.date_facture desc nulls last, p.facture_id",
  choisir: "update public.factures_reperes_passages set issue = 'prevu' where id = any($1::uuid[]) and issue = 'recense'",
  tout_prevoir: "update public.factures_reperes_passages set issue = 'prevu' where lot = $1::uuid and issue = 'recense'",
  plan_lot: "select genre, count(*)::int as n, count(*) filter (where genre = 'pdf_scanne' and tentatives < 2)::int as appels from public.factures_reperes_passages where lot = $1::uuid and issue not in ('annule', 'recense') group by genre",
  plan_fige: "select plan_appels, plan_estimation_centimes, lot_confirme_le from public.factures_reperes_passages where lot = $1::uuid and issue <> 'annule' and lot_confirme_le is not null limit 1",
  figer: "update public.factures_reperes_passages set plan_appels = $2::int, plan_estimation_centimes = $3::int, lot_confirme_le = now() where lot = $1::uuid and issue <> 'annule' and lot_confirme_le is null",
  progression: "select count(*) filter (where issue <> 'annule' and issue <> 'recense')::int as total, count(*) filter (where issue in (" + LISTE_FINALES_SQL + "))::int as faits, "
    + "count(*) filter (where issue in ('prevu', 'en_cours', 'erreur', 'plafond'))::int as reste, count(*) filter (where issue in ('prevu', 'plafond', 'en_cours'))::int as avant_erreurs, "
    + "coalesce(sum(cout_eur), 0)::float8 as cout, count(*) filter (where appel_ia)::int as appels_faits from public.factures_reperes_passages where lot = $1::uuid",
  prochain: "select id, facture_id, genre, issue, tentatives, appel_le from public.factures_reperes_passages where lot = $1::uuid and genre <> all($2::text[]) "
    + "and (issue in ('prevu', 'erreur', 'plafond') or (issue = 'en_cours' and appel_le < now() - interval '4 minutes')) "
    + "order by case issue when 'prevu' then 0 when 'plafond' then 1 else 2 end, cree_le, id limit 1",
  en_cours_recent: "select count(*)::int as n from public.factures_reperes_passages where lot = $1::uuid and issue = 'en_cours' and appel_le >= now() - interval '4 minutes'",
  finaliser_direct: 'update public.factures_reperes_passages set issue = $2::text, traite_le = now() where id = $1::uuid',
  plafonner_scans: "update public.factures_reperes_passages set issue = 'plafond' where lot = $1::uuid and genre = 'pdf_scanne' and issue = 'prevu'",
  prendre: 'select id, issue, tentatives, appel_le from public.factures_reperes_passages where id = $1::uuid for update skip locked',
  reserver: "update public.factures_reperes_passages set issue = 'en_cours', tentatives = tentatives + 1, appel_ia = true, appel_le = now() where id = $1::uuid",
  abandonner: "update public.factures_reperes_passages set issue = 'abandon', traite_le = now() where id = $1::uuid",
  relire: 'select issue, cout_eur from public.factures_reperes_passages where id = $1::uuid for update',
  verrou: "select pg_advisory_xact_lock(hashtextextended('factures_reperes:' || $1::text, 0))",
  // Un cadre d'en-tête (numéro, date, totaux) ne dit jamais qu'une facture est « trouvée » : il n'est pas compté ici. `ids_actifs` les rend TOUS (annulation exacte de l'essai).
  actifs: `select count(*)::int as n from public.factures_reperes where facture_id = $1::uuid and archive_le is null and nature not in (${LISTE_ENTETE_SQL})`,
  ids_actifs: 'select id, nature from public.factures_reperes where facture_id = $1::uuid and archive_le is null order by id',
  clore: 'update public.factures_reperes_passages set issue = $2::text, nb_lignes = $3::int, nb_reperes = $4::int, reperes_ids = $5::uuid[], cout_eur = case when $6::numeric is null then cout_eur else coalesce(cout_eur, 0) + $6::numeric end, traite_le = now() where id = $1::uuid',
  seul_cout: 'update public.factures_reperes_passages set cout_eur = coalesce(cout_eur, 0) + $2::numeric where id = $1::uuid',
  erreur: "update public.factures_reperes_passages set issue = $2::text, traite_le = case when $2::text = 'abandon' then now() else traite_le end where id = $1::uuid and issue in ('en_cours', 'prevu', 'erreur', 'plafond')",
  annuler: 'select public.factures_passages_annuler_essai($1::uuid) as r',
  suite_non_annulee: "select 1 as n from public.factures_reperes_passages where etape = 'suite' and issue <> 'annule' limit 1",
  suite_demarree: "select 1 as n from public.factures_reperes_passages where etape = 'suite' and issue <> 'annule' and lot_confirme_le is not null limit 1",
  autre_lot: "select lot from public.factures_reperes_passages where etape = $1::text and lot <> $2::uuid and issue <> 'annule' limit 1",
  autres_passages: "select (count(*) filter (where issue in (" + LISTE_FINALES_SQL + ") or (issue = 'en_cours' and appel_le >= now() - interval '4 minutes')))::int as bloque, "
    + "coalesce(sum(tentatives) filter (where issue <> 'annule'), 0)::int as tentatives from public.factures_reperes_passages where facture_id = $1::uuid and id <> $2::uuid and lot <> $3::uuid",
  non_retrouves: `select count(distinct p.facture_id)::int as n, count(*)::int as lignes, (count(*) filter (where ${SQL_REPERE_LIGNE}))::int as reperes ${SQL_MESURE}`,
  non_retrouves_genres: `select p.genre, (count(*) filter (where not ${SQL_REPERE_LIGNE}))::int as manquantes ${SQL_MESURE} group by p.genre order by 2 desc`,
  erreur_gratuit: "update public.factures_reperes_passages set issue = case when tentatives >= 1 then 'abandon' else 'erreur' end, tentatives = tentatives + 1, "
    + "traite_le = case when tentatives >= 1 then now() else traite_le end where id = $1::uuid and issue in ('en_cours', 'prevu', 'erreur', 'plafond') and tentatives < 2 returning issue",
  cout_possible: 'select 1 as ok',
  cout_ia: "insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) "
    + "values (null, null, $1, 'reperes-factures', 'rangees_scan', 'manuel', $2, $3, $4, $5, $6, $7, $8, $9, 'openrouter', $10)",
});
export const SQL_REPERES_LOT = SQL;

const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const empreinteLignes = (lignes) => JSON.stringify(lignes.map((l) => [l.position, l.reference_fournisseur ?? null, l.designation ?? null, l.quantite ?? null, l.montant_ht ?? null, l.ajoutee_a_la_main === true]));
const nombre = (v) => (v === null || v === undefined ? null : Number(v));

/** Le plan d'un lot : { appels, estimation_centimes (null = inconnue), par_genre }. Estimation = appels × coût moyen réel (des passages), arrondie au centime supérieur ; aucun appel prévu : 0. */
export function calculerPlan(lignesGenre, moyenneEur) {
  const par_genre = {};
  let appels = 0;
  for (const g of lignesGenre) { par_genre[g.genre] = (par_genre[g.genre] ?? 0) + Number(g.n); appels += Number(g.appels ?? 0); }
  let estimation_centimes = null;
  if (appels === 0) estimation_centimes = 0;
  else if (typeof moyenneEur === 'number' && Number.isFinite(moyenneEur) && moyenneEur >= 0) estimation_centimes = Math.ceil(appels * moyenneEur * 100 - 1e-9);
  return { appels, estimation_centimes, par_genre };
}
/** Le jeton du plan : l'empreinte du lot, des appels et de l'estimation. Il ne change pas au fil des coûts une fois le plan figé. */
export const jetonDuPlan = (lot, appels, estimationCentimes) => createHash('sha256').update(`${lot}|${appels}|${estimationCentimes ?? 'inconnue'}`).digest('hex').slice(0, 32);

/**
 * Le choix des dix factures de l'essai (règle écrite, déterministe). `vues` : [{ id, genre }] dans l'ordre (la plus récente d'abord). D'abord les scans, jusqu'à 10 (au plus `scansMax`) :
 * s'il y en a plus que de places, ils sont ÉTALÉS sur toute la liste vue (la plus récente, puis à intervalles réguliers : des dates, donc des fournisseurs, variés ; C5a du 22/12/2026) ;
 * puis jusqu'à 2 Factur-X, le reste en PDF texte jusqu'à 10 ; si un genre manque, les places vont au genre suivant (Factur-X en plus, puis PDF texte). Image, sans PDF, illisible : jamais choisis.
 * L'ordre rendu est celui de `vues`.
 */
export function choisirEssai(vues, { scansMax = ESSAI_SCANS_MAX, taille = ESSAI_TAILLE } = {}) {
  const gardes = new Set();
  const prendre = (genre, max) => { let n = 0; for (const v of vues) { if (gardes.size >= taille || n >= max) break; if (v.genre === genre && !gardes.has(v.id)) { gardes.add(v.id); n += 1; } } };
  const scans = vues.filter((v) => v.genre === 'pdf_scanne');
  const nScans = Math.min(scans.length, Math.max(0, Math.min(ESSAI_SCANS_MAX, scansMax, taille)));
  for (let i = 0; i < nScans; i += 1) gardes.add(scans[Math.floor((i * scans.length) / nScans)].id);
  prendre('facturx', ESSAI_FACTURX_MAX);
  prendre('pdf_texte', taille);
  prendre('facturx', taille);
  return vues.filter((v) => gardes.has(v.id)).map((v) => v.id);
}

/** Le genre d'un fichier lu : { genre, pages, tri }. `octets` null : `sans_pdf`. */
export async function genreDuFichier(octets) {
  if (!octets || !octets.length) return { genre: 'sans_pdf', tri: null };
  let tri;
  try { tri = await trierFormat({ octets, positions: true }); } catch { return { genre: 'illisible', tri: null }; }
  if (tri.format === FORMATS.FACTURX) return { genre: 'facturx', tri };
  if (tri.format === FORMATS.PDF_TEXTE) return tri.pages > PAGES_LECTURE_MAX ? { genre: 'illisible', tri } : { genre: 'pdf_texte', tri };
  if (tri.format === FORMATS.PDF_SCANNE) return tri.pages > PAGES_LECTURE_MAX ? { genre: 'illisible', tri } : { genre: 'pdf_scanne', tri };
  if (tri.format === FORMATS.NON_LU_V1 && String(tri.raison).startsWith('image')) return { genre: 'image', tri };
  return { genre: 'illisible', tri };
}

/**
 * Fabrique le service. Tout est injecté : lireConfiguration, ouvrirConnexion, stockage ({ lire }), comptesTitulaires (fonction asynchrone : `comptes_jerome_seul`), lireSecret (clé OpenRouter), lireLimiteJour,
 * fetchImpl (pour les essais : jamais le vrai service), maintenant, journal. Rend `{ prefixe, ecranSeulement: true, executer(appelant, demande), actions }`.
 */
export function creerServiceRepereLot({ lireConfiguration, ouvrirConnexion, stockage, comptesTitulaires, lireSecret = async () => '', lireLimiteJour = async () => undefined, fetchImpl = globalThis.fetch, maintenant = Date.now, journal = () => {}, donnees = null,
  lireOCR = (octets, options) => pagesParOCR(octets, options) }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  // C5a : le plafond d'argent de l'espace, relu À NEUF dans la fiche de la maison (`donnees` : coeur/donnees.js, jamais le cache de 60 s). Tout doute : le défaut (1 €).
  const plafondCentimes = () => lirePlafondCentimes(donnees);

  async function executer(appelant, demande) {
    const debut = maintenant();
    const action = typeof demande?.action === 'string' ? demande.action : 'inconnue';
    const noter = (statut, code) => journal({ evenement: 'reperes_lot', action: ACTIONS_REPERES_LOT.includes(action) ? action : 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    // 1. Voie, personne, titulaire, demande : AVANT la configuration et la base.
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    if (!(await emailDans(comptesTitulaires, qui, 'minuscules'))) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    const d = objetSimple(demande) ? demande : null;
    const cles = d ? CLES[d.action] : null;
    if (!d || !cles || Object.keys(d).some((k) => !cles.includes(k)) || appelant?.aBlanc === true) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (d.lot_id !== undefined && (typeof d.lot_id !== 'string' || !UUID.test(d.lot_id))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (d.action === 'achats_reperes_lot_preparer' && !['essai', 'suite'].includes(d.etape)) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if ((d.action === 'achats_reperes_lot_traiter' || d.action === 'achats_reperes_lot_annuler_essai') && d.lot_id === undefined) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (d.confirme !== undefined && (typeof d.confirme !== 'string' || d.confirme.length > 100)) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    // ————— plafond (C5a) : écrit par reperes-plafond-ia.js dans la fiche de la maison, sans ouvrir la base ; la personne (titulaire, voie de l'écran) est déjà contrôlée ci-dessus —————
    if (d.action === 'achats_reperes_lot_plafond') {
      if (!plafondIaValide(d.plafond_eur)) refuser(new ErreurPorte(400, 'plafond_invalide', MESSAGE_PLAFOND_INVALIDE));
      let r;
      try { r = await ecrirePlafond(donnees, { acteur: qui, euros: d.plafond_eur, maintenant }); } catch { refuser(new ErreurPorte(503, 'plafond_indisponible', MESSAGE_PLAFOND_INDISPONIBLE)); }
      noter('ok', 'plafond');
      return { ok: true, plafond_ia_eur: r.apres, avant_eur: r.avant ?? COUT_ESPACE_MAX_CENTIMES / 100 };
    }
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }
    const identite = { voie: 'navigateur', utilisateur: qui };
    const robot = { voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE };
    const ecriture = (travail) => acces.dansTransaction(config, identite, false, travail);
    const lecture = (travail) => acces.dansTransaction(config, identite, true, travail);
    const traduire = (e) => {
      if (e instanceof ErreurPorte) return e;
      if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
      return new ErreurPorte(503, 'erreur_base', MESSAGE_SOUCI);
    };

    // — Les briques communes —
    const limiteDuJour = async () => { try { const v = await lireLimiteJour(); return limiteValide(v) ? v : LECTURES_IA_PAR_JOUR; } catch { return LECTURES_IA_PAR_JOUR; } };
    const entete = async (cx) => {
      if ((await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur !== 'notre_code') return 'moteur_n8n';
      if ((await cx.interroger(SQL.installe)).rows[0]?.installe !== true) return 'non_installe';
      return null;
    };
    const exiger = (probleme) => {
      if (probleme === 'moteur_n8n') throw new ErreurPorte(409, 'moteur_n8n', MESSAGE_MOTEUR_N8N);
      if (probleme === 'non_installe') throw new ErreurPorte(409, 'non_installee', MESSAGE_NON_INSTALLEE);
    };
    const lireFichier = async (fichierPath) => {
      try {
        const f = await stockage.lire(config.bucket, `factures/${fichierPath}`);
        return f?.contenu?.length ? new Uint8Array(f.contenu) : null;
      } catch { return null; }
    };
    const planDuLot = async (cx, lot) => {
      const genres = (await cx.interroger(SQL.plan_lot, [lot])).rows;
      const moyenne = (await cx.interroger(SQL.cout_connu)).rows[0]?.moyenne;
      return calculerPlan(genres, nombre(moyenne));
    };
    /** Le plan vu par l'écran : figé si le lot a déjà démarré, sinon calculé maintenant. */
    const planAffiche = async (cx, lot) => {
      const fige = (await cx.interroger(SQL.plan_fige, [lot])).rows[0];
      const vivant = await planDuLot(cx, lot);
      if (fige) return { ...vivant, appels: Number(fige.plan_appels), estimation_centimes: nombre(fige.plan_estimation_centimes), fige: true, jeton_plan: jetonDuPlan(lot, Number(fige.plan_appels), nombre(fige.plan_estimation_centimes)) };
      return { ...vivant, fige: false, jeton_plan: jetonDuPlan(lot, vivant.appels, vivant.estimation_centimes) };
    };

    try {
      // ————— etat —————
      if (d.action === 'achats_reperes_lot_etat') {
        const plafond = await plafondCentimes();   // C5a : lu hors de la transaction de la base
        const r = await lecture(async (cx) => {
          const probleme = await entete(cx);
          if (probleme === 'moteur_n8n') return { moteur: 'moteur_n8n' };
          if (probleme === 'non_installe') return { moteur: 'notre_code', non_installe: true };
          const suiteLot = (await cx.interroger(SQL.lot_suite)).rows[0]?.lot ?? null;
          let aRattraper;
          let suite = null;
          let images = null;
          if (suiteLot) {
            const p = (await cx.interroger(SQL.progression, [suiteLot])).rows[0];
            aRattraper = Number(p.reste);
            const plan = await planAffiche(cx, suiteLot);
            suite = { lot_id: suiteLot, total: Number(p.total), faits: Number(p.faits), reste: Number(p.reste), cout_eur: Number(p.cout), plan_appels: plan.appels, plan_estimation_centimes: plan.estimation_centimes, jeton_plan: plan.jeton_plan, plan_confirme: plan.fige };
            images = Number((await cx.interroger(SQL.images_suite, [suiteLot])).rows[0]?.n ?? 0);
          } else {
            aRattraper = Number((await cx.interroger(SQL.nb_rattrapables)).rows[0]?.n ?? 0);
          }
          let essai = null;
          if (!(await cx.interroger(SQL.suite_demarree)).rows.length) {
            const lot = (await cx.interroger(SQL.lot_essai_choisi)).rows[0]?.lot ?? null;
            if (lot) {
              const factures = (await cx.interroger(SQL.essai_factures, [lot])).rows.map((x) => ({ facture_id: x.facture_id, numero: x.numero ?? null, date: x.date ?? null, genre: x.genre, issue: x.issue, nb_reperes: nombre(x.nb_reperes), cout_eur: nombre(x.cout_eur) }));
              const p = (await cx.interroger(SQL.progression, [lot])).rows[0];
              const plan = await planAffiche(cx, lot);
              const statut = Number(p.reste) === 0 ? 'termine' : (Number(p.faits) > 0 || Number(p.appels_faits) > 0 ? 'en_cours' : 'prepare');
              // C5a (relecture) : le taux de lignes sans cadre de l'essai, dit dans le bilan (l'essai mesure, il ne s'arrête pas à 30 %).
              const nr = (await cx.interroger(SQL.non_retrouves, [lot, MOTIF_ECO])).rows[0];
              essai = { lot_id: lot, statut, factures, cout_eur: Number(p.cout), lignes_mesurees: Number(nr?.lignes ?? 0), lignes_sans_cadre: Math.max(0, Number(nr?.lignes ?? 0) - Number(nr?.reperes ?? 0)), plan_appels: plan.appels, plan_estimation_centimes: plan.estimation_centimes, jeton_plan: plan.jeton_plan };
            }
          }
          const limite = await limiteDuJour();
          const utilises = Number((await cx.interroger(SQL.utilises_aujourdhui)).rows[0]?.n ?? 0);
          const cout = (await cx.interroger(SQL.cout_connu)).rows[0];
          return {
            moteur: 'notre_code', a_rattraper: aRattraper, avec_reperes: Number((await cx.interroger(SQL.avec_reperes)).rows[0]?.n ?? 0), sans_cadre_sur: Number((await cx.interroger(SQL.sans_cadre)).rows[0]?.n ?? 0),
            images, essai, suite, reste_aujourdhui: Math.max(0, limite - utilises), cout_connu_eur: Number(cout?.total ?? 0),
            plafond_ia_eur: plafond === null ? null : plafond / 100, ...(plafond === null ? { plafond_illisible: true } : {}), plafond_ia_min_eur: PLAFOND_IA_MIN_EUR, plafond_ia_max_eur: PLAFOND_IA_MAX_EUR,
          };
        });
        noter('ok', r.non_installe ? 'non_installe' : (r.moteur === 'moteur_n8n' ? 'moteur_n8n' : 'etat'));
        return { ok: true, ...r };
      }

      // ————— annuler_essai —————
      if (d.action === 'achats_reperes_lot_annuler_essai') {
        const r = await ecriture(async (cx) => {
          exiger(await entete(cx));
          const etape = (await cx.interroger(SQL.lot_etape, [d.lot_id])).rows[0]?.etape;
          if (!etape) throw new ErreurPorte(404, 'lot_inconnu', MESSAGE_DEMANDE_INVALIDE);
          if (etape !== 'essai') throw new ErreurPorte(409, 'lot_pas_essai', 'Seul un essai s\'annule.');
          if ((await cx.interroger(SQL.suite_non_annulee)).rows.length) throw new ErreurPorte(409, 'suite_existe', 'La suite est déjà préparée : l\'essai ne s\'efface plus.');
          const v = (await cx.interroger(SQL.annuler, [d.lot_id])).rows[0]?.r;
          return typeof v === 'string' ? JSON.parse(v) : v;
        });
        noter('ok', 'annule');
        return { ok: true, lot_id: d.lot_id, archives: Number(r?.archives ?? 0), annules: Number(r?.annules ?? 0) };
      }

      // ————— preparer —————
      if (d.action === 'achats_reperes_lot_preparer') {
        // (1) lecture : le lot, les factures à recenser, les genres déjà connus.
        const avant = await ecriture(async (cx) => {
          exiger(await entete(cx));
          await cx.interroger(SQL.verrou, [`lot:${d.etape}`]);
          let lot = d.lot_id ?? null;
          if (lot) {
            const etape = (await cx.interroger(SQL.lot_etape, [lot])).rows[0]?.etape;
            if (etape !== d.etape) throw new ErreurPorte(404, 'lot_inconnu', MESSAGE_DEMANDE_INVALIDE);
          } else if (d.etape === 'essai') {
            const existant = (await cx.interroger(SQL.lot_essai_ouvert)).rows[0]?.lot ?? null;
            if (existant) {
              if ((await cx.interroger(SQL.lot_nb_lignes, [existant])).rows[0].choisies > 0) throw new ErreurPorte(409, 'essai_existe', 'Un essai existe déjà : efface-le avant d\'en refaire un.');
              lot = existant;
            }
          } else {
            const essai = (await cx.interroger(SQL.lot_essai_choisi)).rows[0]?.lot ?? null;
            if (!essai) throw new ErreurPorte(409, 'essai_requis', 'Fais d\'abord l\'essai sur dix factures.');
            const confirme = (await cx.interroger(SQL.lot_suite)).rows[0]?.lot ?? null;
            if (confirme) throw new ErreurPorte(409, 'suite_existe', 'La suite est déjà préparée.');
            lot = (await cx.interroger(SQL.lot_suite_ouvert)).rows[0]?.lot ?? null;
          }
          lot ??= randomUUID();
          const vus = Number((await cx.interroger(SQL.lot_nb_lignes, [lot])).rows[0].n);
          if (d.etape === 'essai' && (await cx.interroger(SQL.lot_nb_lignes, [lot])).rows[0].choisies > 0) throw new ErreurPorte(409, 'essai_existe', 'Un essai existe déjà : efface-le avant d\'en refaire un.');
          const place = d.etape === 'essai' ? Math.max(0, ESSAI_VUES_MAX - vus) : PAQUET_RECENSEMENT;
          const taille = Math.min(PAQUET_RECENSEMENT, place);
          const candidates = taille > 0 ? (await cx.interroger(SQL.candidates, [lot, taille])).rows.map((x) => x.id) : [];
          const connus = candidates.length ? new Map((await cx.interroger(SQL.genres_connus, [candidates])).rows.map((x) => [x.facture_id, x.genre])) : new Map();
          return { lot, candidates, connus };
        });
        // (2) hors transaction : le fichier de chaque facture sans genre connu (le code seul, aucune IA).
        const passages = [];
        for (const id of avant.candidates) {
          if (avant.connus.has(id)) { passages.push({ facture_id: id, genre: avant.connus.get(id) }); continue; }
          const fichier = await lecture(async (cx) => (await cx.interroger(SQL_FACTURE_ET_SCAN, [id])).rows[0]?.fichier_path ?? null);
          const octets = fichier ? await lireFichier(fichier) : null;
          passages.push({ facture_id: id, genre: (await genreDuFichier(octets)).genre });
        }
        // (3) l'écriture : le recensement, puis (si tout est vu) le choix de l'essai ou la mise en route de la suite.
        const r = await ecriture(async (cx) => {
          // Un seul lot par étape : verrou par étape, puis aucun AUTRE lot non annulé de cette étape (deux « préparer » au même instant).
          await cx.interroger(SQL.verrou, [`lot:${d.etape}`]);
          if ((await cx.interroger(SQL.autre_lot, [d.etape, avant.lot])).rows.length) throw new ErreurPorte(409, d.etape === 'essai' ? 'essai_existe' : 'suite_existe', d.etape === 'essai' ? 'Un essai existe déjà : efface-le avant d\'en refaire un.' : 'La suite est déjà préparée.');
          if (passages.length) await cx.interroger(SQL.noter, [avant.lot, d.etape, JSON.stringify(passages)]);
          const restant = Number((await cx.interroger(SQL.restant, [avant.lot])).rows[0]?.n ?? 0);
          const vus = Number((await cx.interroger(SQL.lot_nb_lignes, [avant.lot])).rows[0].n);
          const fini = d.etape === 'essai' ? (restant === 0 || vus >= ESSAI_VUES_MAX) : restant === 0;
          if (!fini) return { lot_id: avant.lot, etape: d.etape, pret: false, vues: vus, restant };
          let scansDansEchantillon = null;
          if (d.etape === 'essai') {
            const vues = (await cx.interroger(SQL.recensees, [avant.lot])).rows.map((x) => ({ id: x.id, genre: x.genre }));
            scansDansEchantillon = vues.filter((v) => v.genre === 'pdf_scanne').length;
            const reste = Math.max(0, (await limiteDuJour()) - Number((await cx.interroger(SQL.utilises_aujourdhui)).rows[0]?.n ?? 0));
            const choisies = choisirEssai(vues, { scansMax: Math.min(ESSAI_SCANS_MAX, reste) });
            if (choisies.length) await cx.interroger(SQL.choisir, [choisies]);
          } else {
            await cx.interroger(SQL.tout_prevoir, [avant.lot]);
          }
          const plan = await planAffiche(cx, avant.lot);
          return { lot_id: avant.lot, etape: d.etape, pret: true, vues: vus, restant: 0, ...(scansDansEchantillon === null ? {} : { scans_dans_echantillon: scansDansEchantillon }),
            plan: { genres: plan.par_genre, appels: plan.appels, estimation_centimes: plan.estimation_centimes }, jeton_plan: plan.jeton_plan,
            ...(d.etape === 'suite' && plan.appels > 0 && plan.estimation_centimes === null ? { cout_inconnu: true } : {}) };
        });
        noter('ok', r.pret ? 'pret' : 'recensement');
        return { ok: true, ...r };
      }

      // ————— traiter : UN passage —————
      const lot = d.lot_id;
      const traiterUn = async (sansScans, cleAbsente = sansScans) => {
      const plafond = await plafondCentimes();   // C5a : lu hors de la transaction de la base
      // (A) lecture et choix du prochain passage.
      const choix = await ecriture(async (cx) => {
        exiger(await entete(cx));
        const p = (await cx.interroger(SQL.progression, [lot])).rows[0];
        if (!p || Number(p.total) === 0) throw new ErreurPorte(404, 'lot_inconnu', MESSAGE_DEMANDE_INVALIDE);
        // Le plan : jeton obligatoire dès qu'un appel payant est prévu ; figé au premier traitement.
        const fige = (await cx.interroger(SQL.plan_fige, [lot])).rows[0];
        if (fige) {
          if (Number(fige.plan_appels) > 0 && d.confirme !== jetonDuPlan(lot, Number(fige.plan_appels), nombre(fige.plan_estimation_centimes))) throw new ErreurPorte(409, 'plan_change', 'Le plan a changé : relis-le et confirme de nouveau.');
        } else {
          const plan = await planDuLot(cx, lot);
          if (plan.appels > 0 && d.confirme !== jetonDuPlan(lot, plan.appels, plan.estimation_centimes)) throw new ErreurPorte(409, 'plan_change', 'Le plan a changé : relis-le et confirme de nouveau.');
          const etape = (await cx.interroger(SQL.lot_etape, [lot])).rows[0]?.etape;
          await cx.interroger(SQL.figer, [lot, plan.appels, plan.estimation_centimes]);
        }
        const figeMaintenant = (await cx.interroger(SQL.plan_fige, [lot])).rows[0];
        const estimation = nombre(figeMaintenant?.plan_estimation_centimes);
        // Garde-fous voulus par le propriétaire : jamais de reprise automatique, un message en français simple.
        const cc = (await cx.interroger(SQL.cout_connu)).rows[0];
        const coutEspace = Number(cc?.total ?? 0);
        if (plafond === null) return { arret: 'plafond_illisible', reste: Number(p.reste), message: MESSAGE_PLAFOND_ILLISIBLE };
        if ((estimation ?? 0) > plafond || coutEspace * 100 > plafond) return { arret: 'cout_espace', reste: Number(p.reste), message: messageCoutEspace(plafond) };
        const etapeDuLot = (await cx.interroger(SQL.lot_etape, [lot])).rows[0]?.etape;
        // Le seuil : plus de 30 % de lignes sans repère (exactement 30 % : on continue), hors éco-contributions, compté en direct (voir NON_RETROUVES_MAX).
        // C5a (relecture, décision du pilote à montrer au propriétaire) : seulement pour la SUITE ; l'essai de dix sert à mesurer, son bilan dit le taux sans s'arrêter.
        const nr = etapeDuLot === 'suite' ? (await cx.interroger(SQL.non_retrouves, [lot, MOTIF_ECO])).rows[0] : null;
        if (nr && Number(nr?.n ?? 0) >= NON_RETROUVES_MIN_PASSAGES && Number(nr.lignes) > 0 && (Number(nr.lignes) - Number(nr.reperes)) / Number(nr.lignes) > NON_RETROUVES_MAX) {
          const genres = (await cx.interroger(SQL.non_retrouves_genres, [lot, MOTIF_ECO])).rows;
          return { arret: 'reperes_manquants', reste: Number(p.reste), message: messageNonRetrouves(Number(nr.lignes) - Number(nr.reperes), Number(nr.lignes), genres) };
        }
        const coutInconnu = cc?.moyenne === null || cc?.moyenne === undefined;
        const scansAttendent = etapeDuLot === 'suite' && coutInconnu && Number(p.appels_faits) >= SCANS_SANS_COUT_MAX;
        // Plafond d'argent : deux fois l'estimation figée (seulement si elle existe et n'est pas nulle).
        if (estimation && estimation > 0 && Number(p.cout) * 100 > 2 * estimation) return { arret: 'plafond_cout', reste: Number(p.reste), message: MESSAGE_PLAFOND_COUT };
        const limite = await limiteDuJour();
        const utilises = Number((await cx.interroger(SQL.utilises_aujourdhui)).rows[0]?.n ?? 0);
        const plafondJour = utilises >= limite;
        // Plafond du jour ou coût encore inconnu : les scans passent quand même (l'OCR est gratuit) ; seul l'appel payant est sauté (`sansAppel`).
        const exclus = sansScans ? ['pdf_scanne'] : [];
        const prochain = (await cx.interroger(SQL.prochain, [lot, exclus.length ? exclus : ['aucun']])).rows[0] ?? null;
        if (plafondJour) await cx.interroger(SQL.plafonner_scans, [lot]);
        if (!prochain) {
          const recent = Number((await cx.interroger(SQL.en_cours_recent, [lot])).rows[0]?.n ?? 0);
          return { rien: true, deja_en_cours: recent > 0, plafond_atteint: plafondJour, sans_scans: cleAbsente, cout_inconnu: scansAttendent, reste: Number(p.reste), appels_faits: Number(p.appels_faits) };
        }
        if (['sans_pdf', 'illisible', 'image'].includes(prochain.genre)) {
          const issue = prochain.genre === 'image' ? 'image_non_lue' : prochain.genre;
          await cx.interroger(SQL.finaliser_direct, [prochain.id, issue]);
          return { direct: issue, reste: Number(p.reste) - 1 };
        }
        const scan = (await cx.interroger(SQL_FACTURE_ET_SCAN, [prochain.facture_id])).rows[0] ?? null;
        const lignes = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [prochain.facture_id])).rows;
        // Les numéros des autres factures du même fichier (relevé de plusieurs factures) : en panne, [] et comportement d'avant.
        const autresNumeros = await autresNumerosDuFichier(cx, scan?.fichier_path, prochain.facture_id);
        return { passage: prochain, scan, lignes, autresNumeros, reste: Number(p.reste), appels_faits: Number(p.appels_faits), plafond_atteint: plafondJour, sansAppel: plafondJour || scansAttendent };
      });
      const sortie = (issue, plus = {}) => ({ ok: true, lot_id: lot, fait: true, issue, ...plus });
      const resteApres = async () => {
        const p = await lecture(async (cx) => (await cx.interroger(SQL.progression, [lot])).rows[0]);
        return { reste: Number(p.reste), fini: Number(p.avant_erreurs) === 0 };
      };
      if (choix.arret) { noter('ok', choix.arret); return { ok: true, lot_id: lot, fait: false, reste: choix.reste, plafond_atteint: false, fini: true, arret: choix.arret, message: choix.message ?? MESSAGE_PLAFOND_COUT }; }
      if (choix.rien) {
        const p = await resteApres();
        noter('ok', choix.deja_en_cours ? 'deja_en_cours' : 'rien');
        return { ok: true, lot_id: lot, fait: false, reste: p.reste, plafond_atteint: choix.plafond_atteint === true, fini: p.fini && !choix.deja_en_cours && choix.plafond_atteint !== true && !choix.sans_scans && !choix.cout_inconnu, ...(choix.deja_en_cours ? { deja_en_cours: true } : {}), ...(choix.sans_scans ? { ia_non_reglee: true } : {}), ...(choix.cout_inconnu ? { cout_inconnu: true, message: 'Le coût d\'un appel n\'est pas encore connu : deux scans ont été lus pour l\'apprendre ; les autres attendent.' } : {}) };
      }
      if (choix.direct) { const p = await resteApres(); noter('ok', choix.direct); return sortie(choix.direct, { reste: p.reste, fini: p.fini, plafond_atteint: false }); }

      const { passage, scan, lignes, autresNumeros = [] } = choix;
      const lignesLues = lignes.filter((l) => !l.ajoutee_a_la_main);
      const marquer = async (issue) => ecriture(async (cx) => { await cx.interroger(SQL.erreur, [passage.id, issue]); });
      // (B) le fichier, lu et re-trié hors de toute transaction.
      const octets = scan?.fichier_path ? await lireFichier(scan.fichier_path) : null;
      const { genre, tri } = await genreDuFichier(octets);
      const finir = async (issue, nbLignes = 0) => {
        await ecriture(async (cx) => { await cx.interroger(SQL.clore, [passage.id, issue, nbLignes, 0, '{}', null]); });
        const p = await resteApres(); noter('ok', issue); return sortie(issue, { reste: p.reste, fini: p.fini, plafond_atteint: false });
      };
      if (genre === 'sans_pdf') return finir('sans_pdf');
      if (genre === 'illisible') return finir('illisible');
      if (genre === 'image') return finir('image_non_lue');
      if (!lignesLues.length) return finir('aucun_cadre');

      // L'écriture des repères d'un passage (B3) : verrou, repères déjà actifs, lignes inchangées, UN appel de la fonction de la 127, identifiants lus, nombres égaux.
      const ranger = async (cx, liste, coutEur) => {
        await cx.interroger(SQL.verrou, [passage.facture_id]);
        if (Number((await cx.interroger(SQL.actifs, [passage.facture_id])).rows[0].n) > 0) {
          await cx.interroger(SQL.clore, [passage.id, 'trouves', lignesLues.length, 0, '{}', coutEur]);
          return { issue: 'trouves', nb: 0 };
        }
        const apres = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [passage.facture_id])).rows;
        if (empreinteLignes(apres.filter((l) => !l.ajoutee_a_la_main)) !== empreinteLignes(lignesLues)) throw new ErreurPorte(409, 'facture_changee', 'La facture a changé pendant la lecture.');
        // Un cadre de numéro déjà rangé (rattrapage d'une facture) n'est pas posé par CE passage : il est mis de côté avant de compter.
        const deja = new Set(liste.length ? (await cx.interroger(SQL.ids_actifs, [passage.facture_id])).rows.map((x) => x.id) : []);
        const r = liste.length ? await noterReperesFacture(cx, passage.facture_id, liste, { remplacer: false, strict: true }) : { notes: 0 };
        const poses = liste.length ? (await cx.interroger(SQL.ids_actifs, [passage.facture_id])).rows.filter((x) => !deja.has(x.id)) : [];
        const ids = poses.map((x) => x.id);   // TOUS les cadres posés par ce passage, celui du numéro compris : l'annulation de l'essai les archive tous
        if (Number(r.notes) !== ids.length) throw new ErreurPorte(500, 'reperes_incoherents', MESSAGE_SOUCI);
        // L'issue et `nb_reperes` se décident SANS les cadres d'en-tête (numéro, date, totaux) : seuls, ils ne font pas une facture « trouvée ».
        const nb = poses.filter((x) => !estNatureEntete(x.nature)).length;
        return { issue: nb ? 'trouves' : null, ids, nb };
      };

      // Le rangement SANS appel payant (PDF texte, Factur-X, et scan entièrement repéré par l'OCR du serveur) : verrou, relecture du passage, UN appel de la fonction de la 127, clôture.
      const rangerGratuit = async (liste) => {
        try {
          const r = await ecriture(async (cx) => {
            const ligne = (await cx.interroger(SQL.relire, [passage.id])).rows[0];
            if (!ligne || !['prevu', 'erreur', 'plafond', 'en_cours'].includes(ligne.issue)) return { saute: true };
            const e = await ranger(cx, liste, null);
            if (e.issue === 'trouves' && !e.ids) return e;
            await cx.interroger(SQL.clore, [passage.id, e.issue ?? 'aucun_cadre', lignesLues.length, e.nb, e.ids ?? [], null]);
            return { issue: e.issue ?? 'aucun_cadre' };
          });
          const p = await resteApres();
          noter('ok', r.saute ? 'deja_traite' : r.issue);
          return r.saute ? { ok: true, lot_id: lot, fait: false, reste: p.reste, plafond_atteint: false, fini: false, deja_en_cours: true } : sortie(r.issue, { reste: p.reste, fini: p.fini, plafond_atteint: false });
        } catch (e) {
          let issue = 'erreur';
          try { issue = await ecriture(async (cx) => (await cx.interroger(SQL.erreur_gratuit, [passage.id])).rows[0]?.issue ?? 'erreur'); } catch { /* le passage restera prévu */ }
          const p = await resteApres();
          noter('erreur', e?.code ?? 'erreur');
          return sortie(issue, { reste: p.reste, fini: p.fini, plafond_atteint: false });
        }
      };

      // (C) PDF texte et Factur-X : le code seul.
      if (genre === 'pdf_texte' || genre === 'facturx') {
        let liste = [];
        const pages = tri?.pages_positionnees;
        if (Array.isArray(pages) && pages.length === tri.pages) liste = repererFacture({ pages, lignes: lignesLues, bons: scan?.extraction?.bons ?? [], extraction: scan?.extraction, autresNumeros });
        return rangerGratuit(liste);
      }

      // (D) PDF scanné : l'OCR du serveur, puis l'IA s'il reste des lignes. Jamais pour un passage qui n'est pas noté « scan » (le fichier a changé depuis le recensement : erreur, sans appel).
      if (passage.genre !== 'pdf_scanne') {
        let issue = 'erreur';
        try { issue = await ecriture(async (cx) => (await cx.interroger(SQL.erreur_gratuit, [passage.id])).rows[0]?.issue ?? 'erreur'); } catch { /* repris plus tard */ }
        const p = await resteApres(); noter('erreur', 'genre_change');
        return sortie(issue, { reste: p.reste, fini: p.fini, plafond_atteint: false });
      }
      // (D1) L'OCR du serveur, gratuit, une page à la fois, dans un budget de temps (la fonction s'arrête à 120 s) : les pages lues avant l'échéance sont gardées.
      // Puis les règles du code (`cadresDuScan`). Une panne de l'OCR : erreur sans appel (repris une fois, puis abandon) ; jamais d'appel payant sans l'OCR, qui contrôle les rangées de l'IA.
      const preuves = { bons: scan?.extraction?.bons ?? [], extraction: scan?.extraction, autresNumeros };
      let pagesOCR = null;
      try { pagesOCR = await lireOCR(octets, { echeance: debut + BUDGET_OCR_MS, maintenant }); } catch { pagesOCR = null; }
      if (!Array.isArray(pagesOCR) || pagesOCR.length !== tri.pages) {
        let issue = 'erreur';
        try { issue = await ecriture(async (cx) => (await cx.interroger(SQL.erreur_gratuit, [passage.id])).rows[0]?.issue ?? 'erreur'); } catch { /* repris plus tard */ }
        const p = await resteApres(); noter('erreur', 'ocr_erreur');
        return sortie(issue, { reste: p.reste, fini: p.fini, plafond_atteint: false });
      }
      const parOCR = cadresDuScan({ pages: pagesOCR, lignes: lignesLues, ...preuves });
      const lignesOCR = parOCR.filter((c) => c.nature === 'ligne');
      const manquent = lignesAReperer(lignesLues).filter((l) => !lignesOCR.some((c) => Number(c.position) === Number(l.position)));
      // (D2) Toutes les lignes à montant ont leur cadre : rangé sans appel payant. Trop de lignes ou de pages pour l'IA : on garde ce que l'OCR a trouvé, sinon « ia_sans_cadre » comme avant.
      const iaPossible = lignesLues.length <= LIGNES_IA_MAX && tri.pages <= PAGES_RANGEES_MAX;
      if (!manquent.length || (!iaPossible && lignesOCR.length)) return rangerGratuit(parOCR);
      if (!iaPossible) return finir('ia_sans_cadre', lignesLues.length);
      // Plus assez de temps pour un appel, plafond du jour atteint ou coût encore inconnu : le scan attend (issue « plafond », repris plus tard), les autres fichiers continuent.
      const delaiIA = Math.min(DELAI_RANGEES_SCAN_MS, TEMPS_FONCTION_MS - (maintenant() - debut));
      const attendre = async (cle) => {
        try { await marquer('plafond'); } catch { /* repris plus tard */ }
        return traiterUn(true, cle);
      };
      if (choix.sansAppel || delaiIA < DELAI_IA_MIN_MS) {
        if (sansScans) { const p = await resteApres(); noter('ok', 'scan_attend'); return { ok: true, lot_id: lot, fait: false, reste: p.reste, plafond_atteint: choix.plafond_atteint === true, fini: false }; }
        return attendre(false);
      }
      let cle = '';
      try { cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); } catch { cle = ''; }
      if (!cle) {
        if (!sansScans) return attendre(true);   // la clé manque : les scans attendent, les PDF texte continuent
        const p = await resteApres();
        noter('ok', 'ia_non_reglee');
        return { ok: true, lot_id: lot, fait: false, reste: p.reste, plafond_atteint: false, fini: false, ia_non_reglee: true, message: 'La clé de l\'IA de cet espace n\'est pas réglée : les scans attendent.' };
      }
      // Avant le PREMIER appel payant du lot : le coût doit pouvoir être noté.
      if (Number(choix.appels_faits) === 0) {
        try { await acces.dansTransaction(config, robot, true, async (cx) => { await cx.interroger(SQL.cout_possible); }); }
        catch { noter('erreur', 'cout_impossible'); throw new ErreurPorte(409, 'cout_impossible', MESSAGE_COUT_IMPOSSIBLE); }
      }
      // La réservation : la ligne est prise, marquée « en cours », une tentative de plus. Un appel payant n'a jamais lieu sans elle.
      const reservation = await ecriture(async (cx) => {
        const l = (await cx.interroger(SQL.prendre, [passage.id])).rows[0];
        if (!l) return { refus: 'deja_en_cours' };
        // Entre deux lots : verrou de la facture, puis (a) repère déjà actif, (b) passage final ou en cours récent dans un autre lot : rien à payer, le passage se clôt sans appel ; (c) au plus deux appels payés pour toujours.
        await cx.interroger(SQL.verrou, [passage.facture_id]);
        const autres = (await cx.interroger(SQL.autres_passages, [passage.facture_id, passage.id, lot])).rows[0] ?? {};
        if (Number((await cx.interroger(SQL.actifs, [passage.facture_id])).rows[0].n) > 0 || Number(autres.bloque ?? 0) > 0) {
          await cx.interroger(SQL.clore, [passage.id, 'trouves', lignesLues.length, 0, '{}', null]);
          return { refus: 'deja_fait' };
        }
        const vieux = l.issue === 'en_cours' && l.appel_le && (maintenant() - new Date(l.appel_le).getTime()) >= DELAI_EN_COURS_MS;
        if (!['prevu', 'erreur', 'plafond'].includes(l.issue) && !vieux) return { refus: 'deja_en_cours' };
        if (Number(l.tentatives) + Number(autres.tentatives ?? 0) >= 2) { await cx.interroger(SQL.abandonner, [passage.id]); return { refus: 'abandon' }; }
        // Le plafond du jour se compte sous un verrou commun à tous les lots : deux réservations au même instant ne le dépassent pas.
        await cx.interroger(SQL.verrou, ['jour']);
        const limite = await limiteDuJour();
        if (Number((await cx.interroger(SQL.utilises_aujourdhui)).rows[0]?.n ?? 0) >= limite) { await cx.interroger(SQL.erreur, [passage.id, 'plafond']); return { refus: 'plafond' }; }
        // C5a (relecture) : le plafond d'argent de l'espace, recontrôlé sous le même verrou : coût connu + (cet appel et ceux en cours) × le coût le plus haut déjà vu.
        // Coût jamais vu (premier appel) : on ne peut rien prévoir, l'appel passe (le contrôle de (A) reste).
        const c = (await cx.interroger(SQL.cout_reservation)).rows[0] ?? {};
        if (c.maximum !== null && c.maximum !== undefined && (Number(c.total ?? 0) + Number(c.maximum) * (1 + Number(c.en_cours ?? 0))) * 100 > plafond) return { refus: 'cout_espace' };
        await cx.interroger(SQL.reserver, [passage.id]);
        return { tentative: Number(l.tentatives) + 1 };
      });
      if (reservation.refus) {
        const p = await resteApres();
        noter('ok', reservation.refus);
        if (reservation.refus === 'deja_fait') return sortie('trouves', { reste: p.reste, fini: p.fini, plafond_atteint: false });
        if (reservation.refus === 'cout_espace') return { ok: true, lot_id: lot, fait: false, reste: p.reste, plafond_atteint: false, fini: true, arret: 'cout_espace', message: messageCoutEspace(plafond) };
        return { ok: true, lot_id: lot, fait: reservation.refus === 'abandon', ...(reservation.refus === 'abandon' ? { issue: 'abandon' } : {}), reste: p.reste, plafond_atteint: reservation.refus === 'plafond',
          fini: false, ...(reservation.refus === 'deja_en_cours' ? { deja_en_cours: true } : {}) };
      }
      // L'appel : UN seul, hors de toute transaction.
      let lu = null;
      let echec = null;
      try {
        // (D3) UN appel : le modèle de vision pose les rangées à montant de chaque page (rien de la base ne part : ni ligne, ni montant) ; le CODE choisit, après les cadres de l'OCR (gardés).
        const client = creerClientIA({ cle, fetchImpl, delaiMs: delaiIA });
        const r = await lireRangeesParIA({ client, octets, nbPages: tri.pages });
        // Le choix du code ne doit jamais faire perdre le coût payé : une erreur ici garde les cadres de l'OCR seuls.
        let cadres = parOCR;
        if (!r.tronquee) { try { cadres = cadresDuScan({ pages: r.pages, lignes: lignesLues, ...preuves, deja: parOCR, controle: pagesOCR }); } catch { cadres = parOCR; } }
        lu = { appel: r.appel, cadres };
      } catch (e) { echec = e; }
      if (echec) {
        const abandon = reservation.tentative >= 2;
        // Second échec payant (abandon) : les cadres déjà trouvés par l'OCR sont rangés quand même (le passage est encore « en cours »).
        if (abandon && lignesOCR.length) {
          const r = await rangerGratuit(parOCR);
          return STATUTS_REFUS.includes(echec?.statut) || echec?.statut === 429 ? { ...r, arret: 'ia_refusee', message: 'L\'IA a refusé la demande (clé, crédit ou limite) : j\'ai arrêté. Rien n\'est perdu.' } : r;
        }
        try { await marquer(abandon ? 'abandon' : 'erreur'); } catch { /* repris plus tard */ }
        const refusConfig = STATUTS_REFUS.includes(echec?.statut) || echec?.statut === 429;
        const p = await resteApres();
        noter('erreur', refusConfig ? 'ia_refusee' : 'ia_erreur');
        return sortie(abandon ? 'abandon' : 'erreur', { reste: p.reste, fini: p.fini && !refusConfig, plafond_atteint: false, ...(refusConfig ? { arret: 'ia_refusee', message: 'L\'IA a refusé la demande (clé, crédit ou limite) : j\'ai arrêté. Rien n\'est perdu.' } : {}) });
      }
      // La ligne de coût (rôle `robot_lecture`), jamais relue.
      const a = lu.appel;
      let coutNonEcrit = false;
      try {
        await acces.dansTransaction(config, robot, false, async (cx) => {
          await cx.interroger(SQL.cout_ia, [passage.facture_id, lignesLues.length, a.modele, a.jetons_entree, a.jetons_sortie, `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`,
            a.cout_eur, a.taux_usd_eur, a.date_taux, a.id ?? `reperes/${randomUUID()}`]);
        });
      } catch { coutNonEcrit = true; }
      // L'écriture finale : le passage relu sous verrou ; s'il n'est plus « en cours » (annulé pendant l'appel), seul le coût est noté.
      let issueFinale = null;
      try {
        issueFinale = await ecriture(async (cx) => {
          const ligne = (await cx.interroger(SQL.relire, [passage.id])).rows[0];
          if (!ligne || ligne.issue !== 'en_cours') {
            if (ligne && a.cout_eur !== null) await cx.interroger(SQL.seul_cout, [passage.id, a.cout_eur]);
            return ligne ? ligne.issue : null;   // la vraie issue (annulé pendant l'appel, ou déjà finale), jamais « erreur » par défaut
          }
          if (!lu.cadres.length) { await cx.interroger(SQL.clore, [passage.id, 'ia_sans_cadre', lignesLues.length, 0, '{}', a.cout_eur]); return 'ia_sans_cadre'; }
          const e = await ranger(cx, lu.cadres, a.cout_eur);
          if (e.issue === 'trouves' && !e.ids) return 'trouves';
          await cx.interroger(SQL.clore, [passage.id, e.issue ?? 'ia_sans_cadre', lignesLues.length, e.nb, e.ids ?? [], a.cout_eur]);
          return e.issue ?? 'ia_sans_cadre';
        });
      } catch {
        // Le coût d'un appel déjà payé se note quand même.
        issueFinale = 'erreur';
        try {
          issueFinale = await ecriture(async (cx) => {
            if (a.cout_eur !== null) await cx.interroger(SQL.seul_cout, [passage.id, a.cout_eur]);
            const l = (await cx.interroger(SQL.relire, [passage.id])).rows[0];
            if (l && ['en_cours', 'prevu', 'erreur', 'plafond'].includes(l.issue)) { await cx.interroger(SQL.erreur, [passage.id, 'erreur']); return 'erreur'; }
            return l ? l.issue : 'erreur';
          });
        } catch { /* repris plus tard */ }
      }
      const p = await resteApres();
      noter(coutNonEcrit ? 'erreur' : 'ok', coutNonEcrit ? 'cout_non_ecrit' : (issueFinale ?? 'annule'));
      return sortie(issueFinale ?? 'annule', { reste: p.reste, fini: p.fini && !coutNonEcrit, plafond_atteint: false, ...(coutNonEcrit ? { arret: 'cout_non_ecrit', message: 'Le coût de l\'appel n\'a pas pu être rangé : j\'ai arrêté. Rien n\'est perdu.' } : {}) });
      };
      return await traiterUn(false);
    } catch (e) {
      refuser(traduire(e));
    }
    return null;
  }

  return { prefixe: PREFIXE_REPERES_LOT, ecranSeulement: true, executer, actions: ACTIONS_REPERES_LOT };
}
