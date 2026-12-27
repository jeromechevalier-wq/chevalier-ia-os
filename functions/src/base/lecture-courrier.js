// La LECTURE des factures venues de Courrier (module Courrier V1, PR 7b, migration 058 ; spec §2.10, critères 7b.1 à 7b.16). Le service de lecture d'Achats, côté serveur.
// Deux entrées, UNE seule mécanique (`traiter`) :
//   - la routine planifiée, TOUTES LES 2 MINUTES (07/12/2026 ; « toutes les heures » avant : « + Facture » passe aussi par elle) : lit au plus 30 scans « courriel:courrier » qui n'ont pas encore de scan « lecture:courrier », 10 à la fois, du plus ancien (7b.11, 7b.15) ;
//   - l'action de l'écran `achats_lancer_lecture_courrier` (7b.13) : lance la lecture d'UNE fiche tout de suite, sans attendre la routine. Écran seulement : n8n et les assistants sont refusés
//     AVANT la base, ce n'est pas un outil MCP. Traitée à part dans /action : contrôle sous la voie de l'écran (transaction courte, lecture seule), puis la lecture ouvre SES transactions
//     sous la voie `robot_lecture` (rôle Postgres `robot_lecture`, par où « robot:lecture »). Elle ne rend rien à afficher.
// Mécanique « jamais doublée, aucun verrou pendant l'IA » (7b.14) :
//   1. transaction COURTE : verrou `pg_try_advisory_xact_lock` (espace + scan) : pris par un autre = on PASSE notre tour, sans attendre ; on relit qu'aucune lecture n'existe et qu'aucun essai de moins de
//      8 minutes n'est en cours ; on AJOUTE la ligne « lecture commencée » avec le numéro d'essai suivant (UNIQUE (espace, scan, essai) : un second est refusé par la base) ; commit.
//   2. l'appel à l'IA, HORS de toute transaction (aucune connexion à la base n'est tenue pendant l'IA) ;
//   3. transaction COURTE : verrou (attendu, bref), on relit qu'aucune lecture n'a été écrite entre-temps, puis le scan « lecture:courrier » (source_ref « <id du scan du tri>/<essai> », recopie
//      fichier_path et piece_jointe, AUCUN expéditeur), les lignes (remplacer_lignes_facture) et une ligne `couts_ia` par appel.
//   Une transaction par scan et par étape : un scan qui échoue n'empêche pas les autres (7b.16).
// Plafond de 3 essais (7b.15 bis), espacés de 8 minutes puis 1 heure ; au passage qui suit un 3e essai resté sans résultat depuis plus de 6 heures, AUCUN nouvel appel : un scan « lecture:courrier » avec extraction_erreur est écrit.
// LIMITE DU JOUR (11/12/2026) : au plus 200 factures lues par l'IA par jour (heure de Paris) et par espace (base/lecture-limite.js ; autre valeur : fiche de la maison). Le compte se fait sur ce que la
// base note déjà (lectures commencées et lues du jour, moins celles faites sans IA), sous un verrou d'espace : 10 lectures qui partent ensemble ne la dépassent pas. Limite atteinte : aucune réservation
// (aucun essai consommé), les factures attendent, une ligne de journal par jour prévient (alerte e-mail de Google), et la lecture reprend seule le lendemain. Ce qui se lit sans IA continue.
// « Trop de demandes » (429) : le passage s'arrête, sans modèle de secours ; l'essai est RENDU (une marque dans la réserve de fichiers : la table des essais est en ajout seul) et repris ensuite.
// Clé ou crédit refusé (401, 402) PENDANT la lecture, routine ou écran : l'essai est RENDU aussi, sans plafond. Les autres refus (400, 403, 404) peuvent tenir au fichier : ils comptent dans les trois essais. Sans clé ni refus passé : la facture attend, jamais un autre chemin.
// Un appel à l'IA qui ÉCHOUE (réseau, délai, 5xx) n'écrit rien : la ligne « commencée » reste, la routine fait l'essai suivant (au bout de 8 minutes, puis 1 heure). Une lecture RATÉE (format non lu, PDF illisible,
// réponse illisible) écrit tout de suite un scan « lecture:courrier » avec extraction_erreur : Factures garde son texte actuel (7b.2).
// Sans base, sans les tables ou le rôle de la 058 (migration pas encore appliquée), sans modèle choisi, ou sans scan : la routine finit SANS erreur, une ligne de journal « lecture : rien à lire » (7b.16).
// Jamais : `courrier_trier` ni `achats_recevoir_piece_courrier` n'appellent la lecture (7b.13) ; aucun secret ni texte de facture dans le journal.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_LECTURE, UTILISATEUR_ROBOT_REGLES, UTILISATEUR_ROUTINE, refusEssaiABlancImpossible } from './porte-base.js';
import { SQL_CASES_INSTALLEES, SQL_RATTRAPER_CASES, SQL_CHOIX_AUTO_INSTALLE, SQL_VALIDER_CHOIX_AUTO } from './cases-arrivee.js';
import { passerComptesAuto } from './comptes-auto.js';
import { passerCategoriesAuto } from './categories-auto.js';
import { passerPasDeBlAuto } from './pas-de-bl-auto.js';
import { creerPasseAgences } from './agence-depot.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { ACTION_LANCER_LECTURE } from './achats-pont-courrier.js';
import { lireFacture, compterDocumentsParCode, ErreurIaTransitoire, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from './lecture-factures/moteur.js';
import { creerClientIA, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './lecture-factures/conversion.js';
import { relireFacture } from './relecture-facture.js';
import { noterReperesFacture, reperesDeLaLecture } from './factures-reperes.js';
import { LECTURES_IA_PAR_JOUR, MESSAGE_ALERTE_LIMITE, limiteValide, jourDeParis } from './lecture-limite.js';
import { identiteDestinataire } from '../../partage/achats-identite.js';
import { avecIbansConnus } from './ibans-regles-lecture.js';
import { randomUUID } from 'node:crypto';
import { lienCoutsInstalle, ajouterCout } from './historique-facture.js';

/** R13 : le nombre de factures que la lecture par code sépare dans un PDF (ni IA ni base). Le moteur n'est appelé que d'ici : « Joindre le PDF » (ajout-facture.js) passe par le service de lecture. */
export const compterDocumentsDuPdf = ({ octets }) => compterDocumentsParCode({ octets });

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACTION_INCONNUE = 'Action inconnue.';
export const MESSAGE_INTROUVABLE = 'Facture introuvable.';
export const MESSAGE_LECTURE_NON_REGLEE = 'La lecture automatique n\'est pas encore réglée.';
export const MESSAGE_LECTURE_REFUSEE = 'La lecture attend : le service de lecture refuse pour le moment.';
export const MESSAGE_RELECTURE_RESERVEE = 'Seul l’administrateur peut relire une facture.';

/** Seule voie ouverte à l'action : l'écran. */
export const VOIES_LECTURE = Object.freeze(['navigateur']);
export const ACTIONS_LECTURE = Object.freeze([ACTION_LANCER_LECTURE]);
/** La personne qui écrit : la voie de la lecture (rôle Postgres `robot_lecture`). */
const ROBOT = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
/** Au plus 30 scans par passage de la routine, les plus anciens d'abord (D34 ; 10 avant le 10/12/2026). */
export const LECTURES_PAR_PASSAGE = 30;
/**
 * Au plus 10 scans lus EN MÊME TEMPS (10/12/2026). Les transactions restent courtes et attendent leur tour sur les 3 connexions du pool ; les écritures finales passent une par une
 * (deux factures d'un même fournisseur nouveau ne se marchent pas dessus). La mémoire de la fonction planifiée est réglée pour 10 PDF de 10 Mo (index.js).
 */
export const LECTURES_EN_PARALLELE = 10;
/** Écart minimal entre deux départs vers l'annuaire officiel (5 par seconde au plus : il refuse les rafales). */
export const ECART_ANNUAIRE_MS = 200;
/** Nombre d'essais au plus par scan (7b.15 bis). */
export const ESSAIS_MAX = 3;
/** Une « lecture commencée » de moins de 8 minutes est en cours : on ne fait pas l'essai suivant (plus long que la plus longue lecture possible : contrôle 10 s + PDF 20 s + 120 s + 200 s + annuaire 21 s = 6 min 11). */
export const DELAI_ESSAI_MINUTES = 8;
/** Attente après l'essai 1, 2 puis 3 (en minutes) : une panne d'IA de quelques heures ne ferme pas la fiche en erreur (3 essais au plus, borne de la base). */
export const ATTENTES_ESSAIS_MINUTES = Object.freeze([DELAI_ESSAI_MINUTES, 60, 360]);
const enAttente = (l) => `(clock_timestamp() - ${l}.le) < make_interval(mins => (array[${ATTENTES_ESSAIS_MINUTES.join(',')}])[${l}.essai])`;
/** Après une coupure de connexion à la base, une écriture payante est retentée UNE fois, au bout de ce délai. */
export const DELAI_REPRISE_BASE_MS = 1_000;
/** Un essai est rendu sur un 429 au plus 5 fois ; au-delà il compte (sinon un scan pourrait repayer le modèle sans fin). */
export const RENDUS_429_MAX = 5;
const CODES_COUPURE = new Set(['57P01', '57P02', '57P03', '08000', '08003', '08006', '08001', '08004', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT']);
export const estCoupureBase = (e) => e instanceof ErreurConnexionBase || CODES_COUPURE.has(e?.code) || /connection terminated|connection ended|not queryable/i.test(String(e?.message ?? ''));
/** Temps de la routine (fonction de 540 s) : plus aucun scan n'est démarré après ce budget ; les restants sont lus au passage suivant. */
export const BUDGET_ROUTINE_MS = 120_000;
/**
 * Délais des appels à l'IA pour UNE facture : `principal` puis `secours`, ou `seul` (PDF scanné).
 * Routine (arrière-plan) : mesure du 07/12/2026, le modèle principal dépasse 60 s sur 8 fichiers sur 15, d'où 120 s ; le secours doit pouvoir écrire environ 16 000 jetons (127 lignes), d'où 200 s
 * (300 s quand il est seul). Plus aucun scan n'est démarré après 120 s : 120 + 10 + 20 + 120 + 200 = 470 s, soit 70 s de marge sous les 540 s de la fonction, SANS compter l'annuaire (jusqu'à 21 s, encore appelé pour information) : marge réelle 49 s. Les valeurs au-delà de 60 s ne sont PAS mesurées.
 * Écran (lancement juste après « Valider » d'un courrier) : inchangé, la requête dure 120 s au plus. L'appel court sur le numéro (10 s) n'est plus lancé après 95 s de lecture (`numeroAvant`) :
 * 95 + 10 + 3 (base) + 4 (annuaire) = 112 s ; le numéro reste alors, avec sa réserve.
 */
export const DELAIS_IA_ROUTINE = Object.freeze({ controle: 10_000, principal: 120_000, secours: 200_000, seul: 300_000, numero: 30_000 });
export const ANNUAIRE_ECRAN = Object.freeze({ essais: 1, delaiMs: 4_000 });
export const DELAIS_IA_ECRAN = Object.freeze({ controle: 5_000, principal: 35_000, secours: 55_000, seul: 90_000, identite: 20_000, numero: 10_000, numeroAvant: 95_000 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);
/** Erreurs de Postgres qui veulent dire « la 058 n'est pas appliquée » : table absente, rôle absent, droit de prendre le rôle absent. */
const CODES_PAS_INSTALLE = new Set(['42P01', '42704', '22023', '42501', '3F000']);

// ————— Les requêtes (valeurs toujours en paramètres ; rôle `robot_lecture`, ou `porte` pour le contrôle de l'écran) —————
// 191 : LA seule lecture permise sur une facture décidée, le scan du « Oui, c'est la même facture » d'une saisie à la main qui compte. La condition est dans la base
// (scan_du_oui_a_lire), nulle part ailleurs. Base sans 191 : les requêtes d'avant, mot pour mot (`oui` faux).
const SQL_OUI_INSTALLE = 'select to_regprocedure(\'public.scan_du_oui_a_lire(uuid)\') is not null as installe';
const SQL_OUI = 'select public.scan_du_oui_a_lire($1::uuid) as oui';
const ouiInstalle = async (cx) => (await cx.interroger(SQL_OUI_INSTALLE)).rows[0]?.installe === true;
/**
 * Fait `faire(oui)` avec l'exception du « Oui » si la base la connaît. Un droit manquant sur scan_du_oui_a_lire (ou la table qu'elle lit) n'éteint JAMAIS la lecture des autres factures :
 * le point de reprise est repris, `refuse` est appelé (journal) et le même travail est refait sans l'exception, comme sur une base sans 191. Un 42501 venu d'ailleurs revient alors tel quel.
 */
async function avecLeOui(cx, refuse, faire) {
  if (!(await ouiInstalle(cx))) return faire(false);
  await cx.interroger('savepoint lecture_du_oui');
  let r;
  try { r = await faire(true); } catch (e) {
    if (e?.code !== '42501') throw e;
    await cx.interroger('rollback to savepoint lecture_du_oui');
    await cx.interroger('release savepoint lecture_du_oui');
    refuse();
    return faire(false);
  }
  await cx.interroger('release savepoint lecture_du_oui');
  return r;
}
const seLit = (oui) => (oui ? '(public.statut_de_facture(s.facture_id) = \'a_valider\' or public.scan_du_oui_a_lire(s.id))' : 'public.statut_de_facture(s.facture_id) = \'a_valider\'');
const sqlALire = (oui) => 'select s.id, s.facture_id, s.fichier_path, s.piece_jointe from public.factures_scans s '
  + 'where s.source_nom = \'courriel:courrier\' and s.facture_id is not null and s.fichier_path is not null '
  + 'and not exists (select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = s.id::text) '
  // Un scan qui attend son prochain essai ne prend pas une des 30 places.
  + `and not exists (select 1 from public.factures_lectures_courrier w where w.scan_id = s.id and ${enAttente('w')}) `
  // Une facture déjà décidée n'est plus lue, sauf UNE fois (migration 069, aucun essai encore) pour les documents suivants de son PDF, lus par code et sans IA.
  + `and (${seLit(oui)} or (to_regprocedure('public.lecture_plusieurs_documents()') is not null `
  + 'and not exists (select 1 from public.factures_lectures_courrier d where d.scan_id = s.id))) '
  // $2 : les scans déjà arrêtés par la limite du jour, pour passer aux suivants (ceux qui se lisent sans IA).
  + 'and s.id::text <> all($2::text[]) order by s.rang limit $1';
// Les scans dont le 2e ou 3e essai attend encore (1 h, 6 h) depuis plus de 8 minutes : repris tout de suite si cet essai a été rendu (429).
const sqlAttenteLongue = (oui) => 'select s.id, s.facture_id, s.fichier_path, s.piece_jointe, w.essai from public.factures_scans s join public.factures_lectures_courrier w on w.scan_id = s.id '
  + 'where s.source_nom = \'courriel:courrier\' and s.facture_id is not null and s.fichier_path is not null '
  + 'and not exists (select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = s.id::text) '
  + `and w.essai > 1 and ${enAttente('w')} and (clock_timestamp() - w.le) >= make_interval(mins => ${DELAI_ESSAI_MINUTES}) `
  + 'and not exists (select 1 from public.factures_lectures_courrier p where p.scan_id = s.id and p.essai > w.essai) '
  + `and ${seLit(oui)} order by w.le limit $1`;
const SQL_SCAN_DE_FICHE = 'select s.id, s.facture_id, s.fichier_path, s.piece_jointe from public.factures_scans s '
  + 'where s.facture_id = $1 and s.source_nom = \'courriel:courrier\' and s.facture_id is not null and s.fichier_path is not null order by s.rang limit 1';
const SQL_VERROU_ESSAYE = 'select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as pris';
const SQL_VERROU_ATTENDU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_LUE = 'select exists (select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = $1::text) as lue';
const SQL_STATUT = 'select public.statut_de_facture($1) as statut';
const SQL_DERNIER_ESSAI = `select l.essai, ${enAttente('l')} as recent from public.factures_lectures_courrier l where l.scan_id = $1 order by l.essai desc limit 1`;
const SQL_COMMENCEE = 'insert into public.factures_lectures_courrier (scan_id, essai, geste) values ($1, $2, \'commencee\')';
const SQL_SCAN_LECTURE = 'insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur) '
  + 'values (\'lecture:courrier\', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)';
// Plusieurs documents dans un même PDF (migration 069) : sans elle, rien n'est tenté et la fiche du PDF le signale.
const SQL_PLUSIEURS = 'select to_regprocedure(\'public.lecture_plusieurs_documents()\') is not null as ok';
// 206 : `supprimee` = la fiche existe mais n'est plus dans la vue factures (supprimée avec une trace) ; une fiche visible passe devant.
const SQL_DEJA_LA = 'select i.id, not exists (select 1 from public.factures f where f.id = i.id) as supprimee from public.factures_identite i, public.cles_facture($1::jsonb, $2) k where i.fournisseur_siren = k.siren and i.numero_normalise = k.numero_normalise order by 2 limit 1';
// 206 : le numéro lu est celui d'une AUTRE fiche, supprimée (elle garde sa clé : la nouvelle ne la reçoit pas, on le dit).
const SQL_NUMERO_SUPPRIME = 'select exists (select 1 from public.factures_identite i, public.cles_facture($1::jsonb, $2) k where i.fournisseur_siren = k.siren and i.numero_normalise = k.numero_normalise and i.id is distinct from $3::uuid '
  + 'and not exists (select 1 from public.factures f where f.id = i.id)) as supprime';
// 194 : un PDF joint à une saisie (« Joindre le PDF ») ne crée jamais d'autres fiches. Sans la table (base sans 194), aucun scan n'est joint.
const SQL_JOINTS_EXISTENT = 'select to_regclass(\'public.factures_pdf_joints\') is not null as installe';
const SQL_SCAN_JOINT = 'select exists (select 1 from public.factures_pdf_joints j where j.scan_id = $1::uuid) as joint';
// Le numéro lu est-il déjà porté par une AUTRE facture du même fournisseur, à une autre date ou pour un autre montant ? (lecture seule ; la même facture reçue deux fois n'est pas en cause)
const SQL_NUMERO_PORTE = 'select exists (select 1 from public.cles_facture($1::jsonb, $2) k join public.factures f on f.fournisseur_siren = k.siren and f.numero_normalise = k.numero_normalise '
  + 'where f.id is distinct from $3::uuid and f.statut <> \'refusee\' and (f.date_facture <> $4::date or abs(abs(f.montant_ttc) - abs($5::numeric)) > 0.02)) as porte';
const DELAI_NUMERO_MS = 3000;
// Le document suivant d'un PDF : sans fiche (la base la crée), référence « <scan du tri>/<essai>/<rang du document> ».
const SQL_SCAN_SUIVANT = 'insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction) '
  + 'values (\'lecture:courrier\', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) returning facture_id';
// Les factures lues par l'IA aujourd'hui (jour de Paris) : lectures commencées ou écrites ce jour, plus les essais repris en cours ($2), moins celles qu'aucune IA n'a lues (code, Factur-X).
// Une facture réessayée le même jour compte une fois. `deja` : celle-ci ($1) est déjà comptée.
const SQL_DU_JOUR = 'with debut as (select date_trunc(\'day\', clock_timestamp() at time zone \'Europe/Paris\') at time zone \'Europe/Paris\' as t), '
  + 'jour as (select w.scan_id::text as scan from public.factures_lectures_courrier w, debut where w.le >= debut.t '
  + 'union select left(l.source_ref, 36) from public.factures_scans l, debut where l.source_nom = \'lecture:courrier\' and l.cree_le >= debut.t '
  + 'union select unnest($2::text[])) '
  + 'select count(*)::int as n, coalesce(bool_or(j.scan = $1::text), false) as deja from jour j where not ('
  + 'exists (select 1 from public.factures_scans c where c.source_nom = \'lecture:courrier\' and left(c.source_ref, 36) = j.scan) '
  + 'and not exists (select 1 from public.factures_scans a where a.source_nom = \'lecture:courrier\' and left(a.source_ref, 36) = j.scan '
  + 'and not coalesce(a.extraction ->> \'lecture\' in (\'code\', \'xml\') and not coalesce(a.extraction -> \'avertissements\' ? \'lecture_par_code_incomplete\', false), false)))';
// Les fiches « À valider » qui attendent encore leur lecture (pour que l'écran dise pourquoi).
const sqlEnAttente = (oui) => 'select distinct s.facture_id from public.factures_scans s where s.source_nom = \'courriel:courrier\' and s.facture_id is not null and s.fichier_path is not null '
  + 'and not exists (select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = s.id::text) '
  + `and ${seLit(oui)} limit 2000`;
// 191 : les lignes du PDF rattaché par « Oui » à une saisie qui compte : posées une seule fois, jamais remplacées. Tout refus nommé garde le scan lu et est noté au journal.
const SQL_LIGNES_OUI = 'select public.saisie_main_poser_lignes($1, $2::jsonb, $3) as n';
const SQL_LIGNES = 'select public.remplacer_lignes_facture($1, $2::jsonb, $3, null) as n';
// M16 (migration 075) : la base refuse de remplacer des lignes corrigées à la main (detail lignes_corrigees_a_la_main) ; AF1 (migration 100) : ou affectées une par une
// (lignes_affectees_a_la_main). Dans les deux cas : les lignes restent, le scan est gardé, la lecture est notée (jamais retentée : pas de lecture payée en boucle).
const LIGNES_CORRIGEES = 'lignes_corrigees_a_la_main';
const LIGNES_AFFECTEES = 'lignes_affectees_a_la_main';
const LIGNES_GARDEES = Object.freeze({ [LIGNES_CORRIGEES]: 'lignes non remplacées : corrigées à la main', [LIGNES_AFFECTEES]: 'lignes non remplacées : ligne ou bon affecté à la main' });
const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + 'values (null, $1, $2, \'lecture-factures\', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, \'openrouter\', $13)';
// Brique A (migration 105) : le même ajout, avec le lien vers la lecture (`lecture_ref` = la source_ref du scan « lecture:courrier » de cet essai). Base sans 105 : SQL_COUT, exactement comme avant.
const SQL_COUT_LIE = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) '
  + 'values (null, $1, $2, \'lecture-factures\', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, \'openrouter\', $13, $14)';

/** Le nom du secret de la clé OpenRouter d'un espace : `<ESPACE>_OPENROUTER_ACHATS` (règle des noms : identifiant de l'espace, sans tirets, en majuscules). */
export const nomSecretLecture = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_OPENROUTER_ACHATS`;

/** Une erreur de la base vue par l'écran : jamais le texte de `pg`. */
function traduire(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
  if (e?.code === '42501') return new ErreurPorte(403, 'acces_base', 'Accès refusé par la base.');
  return new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI);
}

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : comme la porte ;
 *  - stockage : { lire(bucket, nom) → { contenu } | null } (le fichier du scan, rangé par la porte d'Achats sous `factures/courrier/...`) ;
 *  - lireSecret(nom) : async → la clé OpenRouter (nom : nomSecretLecture(espace)), lue À L'EXÉCUTION, jamais gardée ni journalisée ;
 *  - modele : le modèle de lecture (vide = lecture refusée) ; modeleSecours ; creerClient({ cle }) : le client IA (les tests injectent un faux, jamais le vrai service) ;
 *  - maintenant, journal(evenement) : { action, statut, code, motif, dureeMs, nombres… } seulement (jamais de nom de fichier ni de texte de facture ; un identifiant de fiche seulement pour les lignes non remplacées).
 *  - comptesRelecture : les comptes qui peuvent demander `relire: true` (base/relecture-facture.js) ; vide (défaut) = personne.
 * Rend `{ executer(appelant, demande), actions, routine(options), traiter, ... }`.
 */
/** R1 : au plus tant de factures reçoivent leurs cases par passage de la routine (les plus anciennes d'abord). */
export const RATTRAPAGE_CASES_PAR_PASSAGE = 200;
/** 178 : au plus 100 factures par passage pour la validation automatique. */
export const CHOIX_AUTO_PAR_PASSAGE = 100;
/** 114 (spec 10, E) : au plus tant de factures voient leurs lignes reliées à leurs articles par passage de la routine (les plus anciennes d'abord). */
export const LIENS_ARTICLES_PAR_PASSAGE = 50;
export const SQL_LIENS_INSTALLES = "select to_regprocedure('public.relier_lignes_en_attente(integer)') is not null as installe";
export const SQL_LIENS_SAISIES_INSTALLES = "select to_regprocedure('public.relier_lignes_saisies_main(integer)') is not null as installe";   // 191
export const SQL_RELIER_SAISIES = 'select public.relier_lignes_saisies_main($1::integer) as r';
export const SQL_RELIER_EN_ATTENTE = 'select public.relier_lignes_en_attente($1::integer) as n';

export function creerServiceLecture({
  lireConfiguration, ouvrirConnexion, stockage, lireSecret, modele = MODELE_LECTURE_FACTURES, modeleSecours = MODELE_SECOURS_FACTURES,
  creerClient = ({ cle }) => creerClientIA({ cle }), maintenant = Date.now, journal = () => {}, lireIdentite = null, chercherEntreprise = null,
  comptesRelecture = [], lireLimiteJour = null, delaiRepriseBaseMs = DELAI_REPRISE_BASE_MS,
}) {
  const titulairesRelecture = Object.freeze(comptesRelecture.filter((e) => typeof e === 'string' && e.includes('@')).map((e) => e.trim().toLowerCase()));
  if (!stockage || typeof stockage.lire !== 'function') throw new TypeError('creerServiceLecture : stockage.lire est obligatoire');
  if (typeof lireSecret !== 'function') throw new TypeError('creerServiceLecture : lireSecret est obligatoire');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  // AD3 (migration 152) : la passe de l'agence trouvée d'après le dépôt, voie du robot des règles ; ses curseurs vivent avec cette instance.
  const passeAgences = creerPasseAgences({ acces, robot: { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, maintenant, journal });
  const modeleChoisi = () => typeof modele === 'string' && modele.trim().length > 0;

  let fileEcritures = Promise.resolve();
  /** Les écritures de lecture, une à la fois ; l'échec de l'une ne bloque pas la suivante. */
  const aSonTour = (travail) => {
    const p = fileEcritures.then(travail);
    fileEcritures = p.catch(() => {});
    return p;
  };
  let prochainAnnuaire = 0;
  const attendreAnnuaire = async () => {
    const t = Date.now();
    const depart = Math.max(t, prochainAnnuaire);
    prochainAnnuaire = depart + ECART_ANNUAIRE_MS;
    if (depart > t) await new Promise((fin) => setTimeout(fin, depart - t));
  };

  /** La limite du jour : celle de la fiche de la maison si elle en porte une, sinon (absente, illisible) 200. */
  async function limiteDuJour() {
    try {
      const v = typeof lireLimiteJour === 'function' ? await lireLimiteJour() : null;
      return limiteValide(v) ? v : LECTURES_IA_PAR_JOUR;
    } catch { return LECTURES_IA_PAR_JOUR; }
  }

  const reprises = new Map();   // les essais rendus puis repris (scan → nombre de rendus), tant que leur lecture n'est pas écrite (aucune ligne du jour ne les compte)
  async function atteinte(cx, scanId, limite) {
    const r = (await cx.interroger(SQL_DU_JOUR, [scanId, [...reprises.keys()]])).rows[0];
    return !r?.deja && Number(r?.n ?? 0) >= limite;
  }

  /**
   * Prévenir UNE fois par jour et par limite (une limite relevée puis atteinte prévient de nouveau). La marque dans la réserve de fichiers vaut pour toutes les instances ;
   * le message part AVANT elle : une fonction coupée entre les deux donne deux messages, jamais zéro.
   */
  let prevenu = null;
  async function prevenirLimite(config, limite) {
    const cle = `${jourDeParis(maintenant())}-${limite}`;
    if (prevenu === cle) return;
    prevenu = cle;
    const marque = `lecture-factures/limite-atteinte/${cle}`;
    try { if (await stockage.lire(config.bucket, marque)) return; } catch { /* illisible : on prévient */ }
    journal({ action: 'lecture_planifiee', statut: 'alerte', message: MESSAGE_ALERTE_LIMITE, limite });
    try {
      await stockage.ecrire(config.bucket, marque, Buffer.from(String(limite)), { contentType: 'text/plain', remplacer: false });
    } catch (e) {
      if (!(e instanceof ErreurPorte && e.statut === 409)) journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'marque_limite_non_ecrite' });
    }
  }

  // L'essai rendu (429, 401 ou 402) : { etat: 'rendu' | 'repris', le, rendus (tous), limites (les 429 seuls, plafonnés) }. Illisible ou absent = null (l'essai compte, comme avant).
  const nomMarque = (scan, essai) => `lecture-factures/essais-rendus/${scan.id}-${essai}`;
  const ecrireMarque = (config, scan, essai, etat, rendus, limites = 0) => stockage.ecrire(config.bucket, nomMarque(scan, essai), Buffer.from(JSON.stringify({ etat, le: maintenant(), rendus, limites })), { contentType: 'application/json', remplacer: true });
  async function lireMarque(config, scan, essai) {
    try {
      const m = JSON.parse(String((await stockage.lire(config.bucket, nomMarque(scan, essai)))?.contenu));
      return m?.etat === 'rendu' || m?.etat === 'repris' ? m : null;
    } catch { return null; }
  }

  /**
   * Le dernier essai d'un scan et ce qu'il impose. La marque d'un essai rendu est lue AVANT l'attente notée en base : rendu ou repris depuis moins de 8 minutes = en cours ;
   * rendu depuis plus longtemps = à reprendre, sans attendre l'heure ou les 6 heures de son numéro.
   */
  async function dernierEssai(cx, config, scan) {
    const dernier = (await cx.interroger(SQL_DERNIER_ESSAI, [scan.id])).rows[0] ?? null;
    const marque = dernier ? await lireMarque(config, scan, Number(dernier.essai)) : null;
    const rendu = marque?.etat === 'rendu';
    const fraiche = marque !== null && maintenant() - marque.le < DELAI_ESSAI_MINUTES * 60_000;
    return { dernier, marque, rendu, attend: fraiche || (!rendu && Boolean(dernier?.recent)) };
  }

  const ouiRefuse = () => journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'oui_droit_manquant', message: 'le PDF rattaché par « Oui » n’est pas lu : droit manquant sur scan_du_oui_a_lire (191) ; les autres factures se lisent' });
  const scanDuOui = (cx, scanId) => avecLeOui(cx, ouiRefuse, async (oui) => oui && (await cx.interroger(SQL_OUI, [scanId])).rows[0]?.oui === true);

  /** Étape 1 (transaction courte) : réserver le prochain essai. Rend { etat, essai } ; états : reserve, passe, deja_lue, en_cours, decidee, plafond, limite. `limite` null : lecture sans IA, non comptée. */
  async function reserver(config, scan, limite = null) {
    const espace = config.espace;
    return acces.dansTransaction(config, ROBOT, false, async (cx) => {
      if (!(await cx.interroger(SQL_VERROU_ESSAYE, [`lecture_courrier:${espace}:${scan.id}`])).rows[0]?.pris) return { etat: 'passe' };   // quelqu'un lit déjà ce scan : on passe, sans attendre
      if ((await cx.interroger(SQL_LUE, [scan.id])).rows[0]?.lue) return { etat: 'deja_lue' };
      // 191 : le scan du « Oui » d'une saisie qui compte se lit comme celui d'une facture à traiter (essais, plafond, limite du jour, reprise après un 429).
      const decidee = (await cx.interroger(SQL_STATUT, [scan.facture_id])).rows[0]?.statut !== 'a_valider' && !(await scanDuOui(cx, scan.id));
      const { dernier, marque, rendu, attend } = await dernierEssai(cx, config, scan);
      if (decidee) {   // une facture décidée ne reçoit plus de lignes ; les AUTRES documents de son PDF sont cherchés une seule fois
        if (dernier || !(await cx.interroger(SQL_PLUSIEURS)).rows[0]?.ok) return { etat: 'decidee' };
        await cx.interroger(SQL_COMMENCEE, [scan.id, 1]);
        return { etat: 'reserve', essai: 1, decidee: true };
      }
      if (attend) return { etat: 'en_cours' };
      if (!rendu && dernier && Number(dernier.essai) >= ESSAIS_MAX) {
        // 7b.15 bis : trois essais sans résultat → aucun nouvel appel à l'IA ; un scan « lecture:courrier » en erreur ferme l'affaire.
        await cx.interroger(SQL_SCAN_LECTURE, [`${scan.id}/${ESSAIS_MAX}`, scan.facture_id, scan.fichier_path, scan.piece_jointe, null, null, null, null, null, null, 'facture', null,
          'Lecture impossible : trois essais sans résultat.']);
        return { etat: 'plafond' };
      }
      if (limite !== null) {
        // Un seul à la fois par espace, jusqu'au commit : le suivant compte la réservation de celui-ci.
        await cx.interroger(SQL_VERROU_ATTENDU, [`lecture_jour:${espace}`]);
        if (await atteinte(cx, scan.id, limite)) return { etat: 'limite' };
      }
      if (rendu) {
        const rendus = Number(marque.rendus) || 1;
        await ecrireMarque(config, scan, Number(dernier.essai), 'repris', rendus, Number(marque.limites ?? marque.rendus) || 0);
        reprises.set(scan.id, rendus);
        return { etat: 'reserve', essai: Number(dernier.essai) };
      }
      const essai = dernier ? Number(dernier.essai) + 1 : 1;
      await cx.interroger(SQL_COMMENCEE, [scan.id, essai]);
      return { etat: 'reserve', essai };
    });
  }

  /** Une ligne `couts_ia` par appel à l'IA qui a répondu (principal et secours ont des étapes distinctes). */
  async function ecrireCouts(cx, config, scan, essai, appels, declencheur, nbElements) {
    const reprise = reprises.get(scan.id);   // un essai repris garde son numéro : la référence de secours doit rester unique
    // Brique A : tous les appels d'un même essai portent le même lien (la source_ref du scan de lecture de cet essai). Le contrôle d'avant lecture (aucune fiche) garde le lien vide.
    const lien = scan.facture_id && await lienCoutsInstalle(cx, config) ? `${scan.id}/${essai}` : null;
    for (const [i, a] of appels.entries()) {
      const valeurs = [scan.facture_id, scan.piece_jointe, a.etape, declencheur, i === appels.length - 1 ? nbElements : null, a.modele, a.jetons_entree, a.jetons_sortie,
        `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id ?? `${scan.id}/${essai}/${a.etape}${reprise ? `/r${reprise}` : ''}`];
      await ajouterCout(cx, config, { sqlLie: SQL_COUT_LIE, sqlSansLien: SQL_COUT, valeurs, lien });
    }
  }

  /** Une écriture qui suit un appel payant : retentée UNE fois si la connexion à la base a lâché. `reprise` dit au travail que c'est le second essai. */
  async function avecUneReprise(travail) {
    try { return await travail(false); } catch (e) {
      if (!estCoupureBase(e)) throw e;
      journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'base_coupee_reprise' });
      await new Promise((fin) => setTimeout(fin, delaiRepriseBaseMs));
      return travail(true);
    }
  }

  const noterCouts = async (config, scan, essai, appels, declencheur, nbElements) => {
    if (!appels?.length) return;
    await avecUneReprise(async (reprise) => {
      try {
        await acces.dansTransaction(config, ROBOT, false, (cx) => ecrireCouts(cx, config, scan, essai, appels, declencheur, nbElements));
      } catch (e) {
        if (!(reprise && e?.code === '23505')) throw e;   // le premier envoi avait réussi avant la coupure
      }
    });
  };

  const nonSaisi = (d) => ({ numero: d.numero, date: d.date_facture, total_ht: d.montant_ht, type_document: d.type_document });

  /**
   * Remplace les lignes d'une facture par celles qui viennent d'être lues. Un point de reprise autour de l'appel : sans lui, un refus de la base annule TOUTE la
   * transaction (scan compris). Lignes corrigées à la main ou affectées une par une : elles restent, le scan est gardé, la lecture est notée (donc pas retentée). Toute autre erreur remonte.
   */
  async function ecrireLignes(cx, factureId, lignes, reperes = null, { oui = false } = {}) {
    await cx.interroger('savepoint lignes_lues');
    let ecrites = true;
    try {
      await cx.interroger(oui ? SQL_LIGNES_OUI : SQL_LIGNES, [factureId, JSON.stringify(lignes), UTILISATEUR_ROBOT_LECTURE]);
    } catch (e) {
      const refusDuOui = oui && e?.code === 'P0001' && /^[a-z_]{1,60}$/.test(e?.detail ?? '');
      if (!refusDuOui && !Object.hasOwn(LIGNES_GARDEES, e?.detail ?? '')) throw e;
      await cx.interroger('rollback to savepoint lignes_lues');
      journal({ action: 'lecture_planifiee', statut: 'refus', code: e.detail, message: LIGNES_GARDEES[e.detail] ?? 'lignes du PDF rattaché non posées', factureId });
      ecrites = false;
    }
    await cx.interroger('release savepoint lignes_lues');
    // PR 12c-1 : les repères de ces lignes (où elles sont écrites sur le PDF), dans la MÊME transaction, en UN appel. Jamais de blocage : une erreur laisse la lecture telle quelle.
    if (ecrites && reperes) {
      const liste = reperesDeLaLecture({ pages: reperes.pages, lignes, extraction: reperes.extraction });
      const r = liste.length ? await noterReperesFacture(cx, factureId, liste, { remplacer: true }) : {};   // rien de sûr à ranger : la base n'est pas interrogée
      if (r.erreur) journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'reperes_factures_non_notes', factureId });
    }
  }

  /**
   * Les documents 2, 3... d'un même PDF : une fiche chacun, dans la MÊME transaction que le premier (tout ou rien ; rejouée, la lecture est déjà là : rien de doublé).
   * Un document dont le fournisseur et le numéro sont déjà une facture n'est pas ajouté. Sans la migration 069, ou pour un PDF joint à une saisie (194), aucun n'est ajouté et la première fiche les liste (jamais de perte silencieuse).
   */
  async function ecrireSuivants(cx, scan, essai, lu) {
    // R13 : les trois chemins de lecture passent ici. Un scan joint : aucune autre fiche ; la première les liste, comme sur une base sans 069.
    const joint = (await cx.interroger(SQL_JOINTS_EXISTENT)).rows[0]?.installe === true
      && (await cx.interroger(SQL_SCAN_JOINT, [scan.id])).rows[0]?.joint === true;
    if (joint || !(await cx.interroger(SQL_PLUSIEURS)).rows[0]?.ok) {
      lu.scan.extraction.avertissements = [...(lu.scan.extraction.avertissements ?? []), 'documents_non_saisis'];
      lu.scan.extraction.documents_non_saisis = lu.autres.map(({ scan: d }) => nonSaisi(d));
      return;
    }
    for (const [i, { scan: d, lignes }] of lu.autres.entries()) {
      const extraction = JSON.stringify(d.extraction);
      const deja = (await cx.interroger(SQL_DEJA_LA, [extraction, d.numero])).rows[0];
      if (deja) {
        // 206 : un document dont la fiche est SUPPRIMÉE n'est pas recréé, mais jamais passé sous silence.
        if (deja.supprimee === true) {
          const x = lu.scan.extraction;
          x.avertissements = [...new Set([...(x.avertissements ?? []), 'documents_non_saisis'])];
          x.documents_non_saisis = [...(x.documents_non_saisis ?? []), { ...nonSaisi(d), raison: 'supprimee' }];
        }
        continue;
      }
      // Un point de reprise par document : son échec ne perd ni le premier ni les essais ; il est listé « non saisi ».
      await cx.interroger('savepoint document_suivant');
      try {
        const fiche = (await cx.interroger(SQL_SCAN_SUIVANT, [`${scan.id}/${essai}/${i + 2}`, scan.fichier_path, scan.piece_jointe,
          d.fournisseur, d.numero, d.date_facture, d.montant_ht, d.montant_tva, d.montant_ttc, d.type_document, extraction])).rows[0].facture_id;
        if (lignes.length) await ecrireLignes(cx, fiche, lignes, { pages: lu.pages_positionnees, extraction: d.extraction });
        await cx.interroger('release savepoint document_suivant');
      } catch (e) {
        await cx.interroger('rollback to savepoint document_suivant');
        journal({ action: 'lecture_planifiee', statut: 'erreur', code: `document_non_saisi:${String(e?.code ?? 'inconnu').slice(0, 10)}` });
        const x = lu.scan.extraction;
        x.avertissements = [...new Set([...(x.avertissements ?? []), 'documents_non_saisis'])];
        x.documents_non_saisis = [...(x.documents_non_saisis ?? []), nonSaisi(d)];
      }
    }
  }

  /** L'identité de l'espace (SIREN, SIRET, noms), pour ne jamais la prendre pour celle d'un fournisseur. Illisible : null, la lecture continue. */
  async function identiteEspace() {
    if (typeof lireIdentite !== 'function') return null;
    try {
      const { fiche, ancien } = await lireIdentite();
      const i = identiteDestinataire(fiche, ancien);
      return i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null; // un alias est un nom du client : jamais pris pour un fournisseur
    } catch { return null; }
  }
  /** L'identité de l'espace pour une lecture : avec les IBAN connus dans la base, demandés seulement pour un fournisseur reconnu par « IBAN et phrase » (ibans-regles-lecture.js). */
  async function espaceDeLecture(config) {
    return avecIbansConnus(await identiteEspace(), { acces, config, robot: ROBOT });
  }

  /** Pour `lireFacture` : vrai si une autre facture que `factureId` porte déjà ce numéro (SQL_NUMERO_PORTE). Une base lente ou en erreur remonte : le moteur garde alors le numéro. */
  const numeroDejaPorte = (config, factureId) => (s) => acces.dansTransaction(config, ROBOT, true, async (cx) => {
    await cx.interroger("select set_config('statement_timeout', $1, true)", [String(DELAI_NUMERO_MS)]);
    return (await cx.interroger(SQL_NUMERO_PORTE, [JSON.stringify(s.extraction), s.numero, factureId, s.date_facture, s.montant_ttc])).rows[0]?.porte === true;
  });

  /**
   * L'annuaire officiel, rangé dans `extraction.annuaire` (depuis le 12/12/2026 plus aucun contrôle ne le lit : il ne bloque plus l'acceptation ; gardé pour information) : après la lecture, hors de toute transaction, une fois par numéro. La routine laisse les délais de l'annuaire
   * (10 s, deux essais) ; l'action de l'écran, tenue par les 120 s de la porte, n'en fait qu'un de 4 s. Après un premier échec, les autres numéros du PDF ne sont pas appelés (borne le temps).
   * Une panne se range « non disponible » : elle ne bloque rien et n'use aucun essai.
   */
  async function ajouterAnnuaire(lu, declencheur) {
    if (!lu.ok || typeof chercherEntreprise !== 'function') return;
    const vus = new Map();
    const limites = declencheur === 'manuel' ? ANNUAIRE_ECRAN : undefined;
    let enPanne = false;
    for (const { scan: s } of [lu, ...(lu.autres ?? [])]) {
      const f = s.extraction.fournisseur;
      const numero = f?.siret ?? f?.siren;
      if (!numero) continue;
      if (!vus.has(numero)) {
        const reponse = enPanne ? null : await attendreAnnuaire().then(() => chercherEntreprise(numero, limites)).catch(() => null);
        enPanne = !reponse?.disponible;
        vus.set(numero, reponse);
      }
      const r = vus.get(numero);
      s.extraction.annuaire = r?.disponible
        ? { interroge: true, disponible: true, trouve: r.trouve === true, actif: r.actif ?? null, denomination: r.nom ?? null }
        : { interroge: true, disponible: false };
    }
  }

  /**
   * Étape 3 : les coûts d'abord, dans LEUR transaction (payés, donc notés quoi qu'il arrive ensuite), puis le scan de lecture et les lignes.
   * Rend 'lue', 'deja_lue' (une lecture a été écrite entre-temps) ou 'decidee' (la facture n'est plus « À valider ») : dans ces deux cas ni scan ni lignes.
   */
  async function ecrire(config, scan, essai, lu, declencheur) {
    await noterCouts(config, scan, essai, lu.appels, declencheur, lu.ok ? lu.lignes.length : null);
    // Rejouable : si la première écriture avait réussi avant la coupure, la seconde voit « déjà lue ».
    return aSonTour(() => avecUneReprise(() => acces.dansTransaction(config, ROBOT, false, async (cx) => {
      await cx.interroger(SQL_VERROU_ATTENDU, [`lecture_courrier:${config.espace}:${scan.id}`]);
      if ((await cx.interroger(SQL_LUE, [scan.id])).rows[0]?.lue) return 'deja_lue';
      const decidee = (await cx.interroger(SQL_STATUT, [scan.facture_id])).rows[0]?.statut !== 'a_valider';
      const oui = decidee && await scanDuOui(cx, scan.id);   // AVANT d'écrire la lecture : ensuite, ce scan est lu
      if (decidee && !oui) {
        if (lu.ok && lu.autres?.length) await ecrireSuivants(cx, scan, essai, lu);   // les autres documents du PDF ne sont pas perdus
        return 'decidee';
      }
      const s = lu.ok ? lu.scan : null;
      if (s?.numero && (await cx.interroger(SQL_NUMERO_SUPPRIME, [JSON.stringify(s.extraction), s.numero, scan.facture_id])).rows[0]?.supprime === true) {
        s.extraction.avertissements = [...new Set([...(s.extraction.avertissements ?? []), 'meme_numero_supprime'])];
      }
      if (lu.ok && lu.autres?.length) await ecrireSuivants(cx, scan, essai, lu);
      await cx.interroger(SQL_SCAN_LECTURE, [`${scan.id}/${essai}`, scan.facture_id, scan.fichier_path, scan.piece_jointe,
        s?.fournisseur ?? null, s?.numero ?? null, s?.date_facture ?? null, s?.montant_ht ?? null, s?.montant_tva ?? null, s?.montant_ttc ?? null, s?.type_document ?? 'facture',
        s ? JSON.stringify(s.extraction) : null, lu.ok ? null : String(lu.erreur).slice(0, 300)]);
      if (lu.ok && lu.lignes.length) await ecrireLignes(cx, scan.facture_id, lu.lignes, { pages: lu.pages_positionnees, extraction: s?.extraction }, { oui });
      return 'lue';
    })));
  }

  /** Vrai si ce scan appelle un geste (lecture, ou fermeture au 3e essai) : sinon, inutile de contrôler le service d'IA. 'decidee' : la facture n'est plus « À valider ». */
  const aFaire = (config, scan) => acces.dansTransaction(config, ROBOT, true, async (cx) => {
    if ((await cx.interroger(SQL_LUE, [scan.id])).rows[0]?.lue) return false;
    if ((await cx.interroger(SQL_STATUT, [scan.facture_id])).rows[0]?.statut !== 'a_valider' && !(await scanDuOui(cx, scan.id))) return 'decidee';
    return !(await dernierEssai(cx, config, scan)).attend;
  });

  /**
   * Le contrôle d'avant lecture, UNE fois par passage : le modèle de secours répond-il à cette clé ? Un refus (clé, crédit, modèle) arrête tout AVANT de réserver un essai :
   * la facture reste à lire, aucun essai n'est consommé, rien n'est payé au modèle principal. Rend le statut du refus, ou null.
   */
  function controleur(config, client, delais, declencheur) {
    let reponse = null;
    return () => (reponse ??= (async () => {
      if (typeof client.sonder !== 'function') return null;
      const { refus, appel } = await client.sonder({ modele: modeleSecours, delaiMs: delais.controle });
      if (appel) {
        const cout = typeof appel.cout_dollars === 'number' ? dollarsEnEuros(appel.cout_dollars) : null;
        await noterCouts(config, { facture_id: null, piece_jointe: null, id: 'controle' }, 0, [{
          etape: 'controle', modele: appel.modele ?? modeleSecours, jetons_entree: appel.jetons_entree, jetons_sortie: appel.jetons_sortie, id: appel.id ?? `controle/${randomUUID()}`,
          cout_eur: cout, taux_usd_eur: cout === null ? null : TAUX_DOLLAR_EN_EURO, date_taux: cout === null ? null : TAUX_DOLLAR_EN_EURO_DATE,
        }], declencheur, null);
      }
      return refus;
    })());
  }

  /**
   * La lecture SANS IA (code d'un fournisseur, Factur-X) : { lu, ia } où `ia` dit que l'IA aurait été appelée ; null si rien ne se lit sans elle.
   * `espace` : l'identité de lecture du courrier en cours (une seule par courrier, pour que les IBAN connus ne soient demandés qu'une fois) ; absente : une neuve.
   */
  async function lireSansIA(config, scan, espace = null, dejaPris = null) {
    try {
      const f = dejaPris ?? await stockage.lire(config.bucket, `factures/${scan.fichier_path}`);
      if (!f?.contenu?.length) return null;
      let ia = false;
      const client = { completer: async () => { ia = true; throw new Error('sans IA'); } };
      const lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(f.contenu) }, modele, modeleSecours, client, espace: espace ?? await espaceDeLecture(config), positions: true, releves: true });
      return { lu, ia };
    } catch { return null; }
  }

  // Facture décidée dont le fichier ne s'est pas laissé lire : { echecs, le } par scan, en mémoire et dans la réserve de fichiers (la base n'a pas de ligne pour un essai qui ne ferme pas la recherche).
  const sansFichier = new Map();
  const nomSansFichier = (scan) => `lecture-factures/decidee-sans-fichier/${scan.id}`;
  const enPause = (p) => Boolean(p) && maintenant() - p.le < ATTENTES_ESSAIS_MINUTES[Math.min(p.echecs, ESSAIS_MAX) - 1] * 60_000;

  /**
   * Le fichier d'une facture décidée, AVANT toute réservation : { fichier }, ou { attend: true } entre deux essais. Lecture qui lève : mêmes plafond et délais qu'une facture
   * « À valider » ; au dernier essai la réservation est quand même notée (le scan n'est plus jamais repris), et le journal le dit. L'erreur remonte.
   */
  async function fichierDeDecidee(config, scan) {
    let avant = sansFichier.get(scan.id) ?? null;
    try {
      const m = JSON.parse(String((await stockage.lire(config.bucket, nomSansFichier(scan)))?.contenu));
      if (Number.isInteger(m?.echecs) && m.echecs > (avant?.echecs ?? 0)) avant = m;
    } catch { /* absente ou illisible : la mémoire seule compte */ }
    if (enPause(avant)) { sansFichier.set(scan.id, avant); return { attend: true }; }
    try {
      const fichier = await stockage.lire(config.bucket, `factures/${scan.fichier_path}`);
      sansFichier.delete(scan.id);
      return { fichier };
    } catch (e) {
      const apres = { echecs: (avant?.echecs ?? 0) + 1, le: maintenant() };
      sansFichier.set(scan.id, apres);
      try { await stockage.ecrire(config.bucket, nomSansFichier(scan), Buffer.from(JSON.stringify(apres)), { contentType: 'application/json', remplacer: true }); }
      catch { journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'essai_non_note' }); }
      if (apres.echecs >= ESSAIS_MAX && (await reserver(config, scan)).etat === 'reserve') {
        journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'decidee_abandonnee', factureId: scan.facture_id });
      }
      throw e;
    }
  }

  /** Lit UN scan de bout en bout (étapes 1, 2, 3). `client` : le client IA. Rend { resultat }. Une erreur inattendue remonte (l'appelant l'isole). */
  async function traiter(config, scan, ...suite) {
    try { return await lireUnScan(config, scan, ...suite); } finally { reprises.delete(scan.id); }
  }

  async function lireUnScan(config, scan, client, declencheur, delais = DELAIS_IA_ROUTINE, controle = controleur(config, client, delais, declencheur)) {
    let pret = null;   // une lecture déjà faite sans IA (code ou Factur-X)
    // Une seule identité de lecture pour tout ce courrier : les IBAN connus dans la base ne sont demandés qu'une fois (réponse gardée), même si le code puis l'IA le lisent.
    let espaceMemo = null;
    const espace = () => (espaceMemo ??= espaceDeLecture(config));
    const limite = await limiteDuJour();
    const arretLimite = async () => { await prevenirLimite(config, limite); return { resultat: 'limite' }; };
    const geste = await aFaire(config, scan);
    // Facture décidée : ses autres documents ne sont cherchés qu'UNE fois. Le fichier est donc pris AVANT la réservation : une réserve de fichiers en panne lève ici (journalisée), rien n'est réservé.
    const decidee = geste === 'decidee' ? await fichierDeDecidee(config, scan) : null;
    if (decidee?.attend) return { resultat: 'en_cours' };
    if (geste === true) {
      // Le code d'abord : ce qui se lit sans IA ne demande ni sonde ni clé.
      const seul = await lireSansIA(config, scan, await espace());
      if (seul && !seul.ia) pret = seul.lu;
      else {
        // La limite AVANT le contrôle du service d'IA : plus rien n'est payé ensuite.
        if (client && await acces.dansTransaction(config, ROBOT, true, (cx) => atteinte(cx, scan.id, limite))) return arretLimite();
        const refus = client ? await controle() : 'cle';
        if (refus === 429) return { resultat: 'trop_de_demandes' };
        if (refus) {
          if (!(seul?.lu.ok && seul.lu.scan.extraction.lecture === 'code')) return { resultat: 'refusee', statut: refus };
          pret = seul.lu;   // IA indisponible : la lecture par code reste, avec son alerte
        }
      }
    }
    const r = await reserver(config, scan, pret ? null : limite);
    if (r.etat === 'limite') return arretLimite();
    if (r.etat !== 'reserve') return { resultat: r.etat };
    if (r.decidee) {
      const lu = (await lireSansIA(config, scan, await espace(), decidee?.fichier))?.lu;
      if (lu?.ok && lu.autres?.length) { await ajouterAnnuaire(lu, declencheur); await ecrire(config, scan, r.essai, lu, declencheur); }
      return { resultat: 'decidee' };
    }
    // 2. Hors de toute transaction : le fichier, puis l'IA.
    // Le coût d'un appel est noté AVANT de lancer le suivant (une fonction coupée pendant le secours ne perd pas le premier).
    let notes = 0;
    const noterAppels = async (appels) => {
      try { await noterCouts(config, scan, r.essai, appels.slice(notes), declencheur, null); notes = appels.length; } catch { journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'cout_non_note' }); }
    };
    let lu = pret;
    try {
      if (!lu) {
        const f = await stockage.lire(config.bucket, `factures/${scan.fichier_path}`);
        if (!f || !f.contenu || f.contenu.length === 0) throw new ErreurIaTransitoire('fichier introuvable', []);
        lu = await lireFacture({ fichier: { nom: 'facture.pdf', octets: new Uint8Array(f.contenu) }, modele, modeleSecours, delais, client, espace: await espace(), noterAppels, positions: true, releves: true, numeroDejaPorte: numeroDejaPorte(config, scan.facture_id),
          signaler: (code) => journal({ action: 'lecture_planifiee', statut: 'erreur', code }) });
      }
    } catch (e) {
      if (!(e instanceof ErreurIaTransitoire)) throw e;
      // Aucune lecture écrite : la ligne « commencée » reste, la routine fera l'essai suivant. Seul le coût d'un premier appel qui avait répondu est noté.
      await noterCouts(config, scan, r.essai, e.appels.slice(notes), declencheur, null);
      // Seuls la clé et le crédit (401, 402) ne sont jamais la faute de la facture ; un 400, 403 ou 404 peut tenir à son fichier : sans plafond, elle resterait « en attente » pour toujours.
      const sansPlafond = e.statut === 401 || e.statut === 402;
      if (e.statut === 429 || sansPlafond) {
        const marque = await lireMarque(config, scan, r.essai);
        const rendus = (Number(marque?.rendus) || 0) + 1;
        const limites = (Number(marque?.limites ?? marque?.rendus) || 0) + (sansPlafond ? 0 : 1);
        // Un 429 n'est rendu que RENDUS_429_MAX fois ; la clé ou le crédit refusé : toujours rendu.
        if (sansPlafond || limites <= RENDUS_429_MAX) {
          try { await ecrireMarque(config, scan, r.essai, 'rendu', rendus, limites); } catch { journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'essai_non_rendu' }); }
        }
        if (e.statut === 429) return { resultat: 'trop_de_demandes' };
      }
      return { resultat: 'a_reessayer', statut: e.statut ?? null };
    }
    await ajouterAnnuaire(lu, declencheur);
    const ecrit = await ecrire(config, scan, r.essai, { ...lu, appels: lu.appels.slice(notes) }, declencheur);
    return { resultat: ecrit === 'lue' && !lu.ok ? 'lue_en_erreur' : ecrit, secours: lu.secours === true };
  }

  /** Le client IA d'un espace : la clé est lue au moment de s'en servir (jamais gardée). */
  async function clientPour(config) {
    const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim();
    if (!cle) throw new Error('clé vide');
    return creerClient({ cle });
  }

  // Les scans arrêtés par la limite, pour ce jour et cette limite (en mémoire : une instance neuve les revoit une fois).
  let vusLimite = { cle: '', ids: new Set() };

  /**
   * R1 (migration 104) : la PASSE DE RATTRAPAGE des cases attendues. Les factures sans aucune ligne de cases, « à valider » (arrivées par n8n, par un ancien chemin, ou avant le
   * moteur) ou ACCEPTÉES APRÈS l'installation de 104 (chemin de n8n), reçoivent leurs lignes (valeur nulle, jamais une validation inventée) ; jamais une refusée ni une acceptée
   * d'avant l'installation (celles-là : l'ordre en bloc ; la base le garantit). Voie du robot des règles (rôle porte,
   * `robot:regles`). Ne fait jamais échouer la routine : sans la migration 104, ou en cas d'erreur, rien (le passage suivant réessaie). Une ligne de journal seulement si des cases ont été posées.
   */
  async function rattraperCases(config, debut) {
    try {
      const n = await acces.dansTransaction(config, { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, false, async (cx) => {
        if (!(await cx.interroger(SQL_CASES_INSTALLEES)).rows[0]?.installe) return 0;
        return Number((await cx.interroger(SQL_RATTRAPER_CASES, [RATTRAPAGE_CASES_PAR_PASSAGE])).rows[0]?.n ?? 0);
      });
      if (n > 0) journal({ action: 'rattrapage_cases', statut: 'ok', code: 'cases_posees', nombre: n, dureeMs: maintenant() - debut });
    } catch { /* jamais bloquant : le passage suivant réessaie */ }
  }

  /**
   * 178 (23/12/2026) : la PASSE DE L'ÉTOILE « AUTOMATIQUE ». La base pose l'agence et les chantiers des textes lus dont une personne a mis l'étoile en automatique, sur les factures arrivées
   * ensuite, jamais sur une case touchée par une personne ni une facture rejetée (tout est jugé par la base, valider_choix_auto). Voie du robot des règles. Une facture lue est donc remplie au
   * passage suivant (2 minutes au plus). Ne fait jamais échouer la routine : sans 178, ou en cas d'erreur, rien (le passage suivant réessaie). Journal : des nombres seulement.
   */
  async function validerChoixAuto(config, debut) {
    try {
      const r = await acces.dansTransaction(config, { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, false, async (cx) => {
        if (!(await cx.interroger(SQL_CHOIX_AUTO_INSTALLE)).rows[0]?.installe) return null;
        return (await cx.interroger(SQL_VALIDER_CHOIX_AUTO, [CHOIX_AUTO_PAR_PASSAGE])).rows[0]?.r ?? null;
      });
      const cases = Number(r?.cases) || 0;
      const erreurs = Number(r?.erreurs) || 0;
      if (cases > 0) journal({ action: 'choix_auto', statut: 'ok', code: 'cases_validees', nombre: cases, dureeMs: maintenant() - debut });
      if (erreurs > 0) journal({ action: 'choix_auto', statut: 'erreur', code: 'factures_passees', nombre: erreurs });
    } catch (e) { journal({ action: 'choix_auto', statut: 'erreur', code: `base:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` }); }
  }

  /**
   * AD3 (migration 152) : la PASSE DE L'AGENCE TROUVÉE d'après le dépôt imprimé (agence-depot.js). Voie du robot des règles, seule écriture : la porte proposer_agence_facture
   * (une ligne de propositions_ia, case agence) ; jamais l'agence d'une facture, jamais une décision, jamais une agence créée. Bornée (100 factures, 20 s pris sur le budget de la
   * routine) : la lecture des scans part juste après. Ne fait jamais échouer la routine : sans 152, ou en cas d'erreur, rien (le passage suivant réessaie). Le journal (une ligne
   * « agences_proposees » seulement si des propositions ont été écrites ; les refus par leur code) est tenu par la passe.
   */
  async function proposerAgences(config) {
    try { await passeAgences.passer(config); } catch { /* jamais bloquant : le passage suivant réessaie */ }
  }

  /**
   * 114 (spec 10, E) : la PASSE DES LIENS D'ARTICLES. Les lignes « à valider » écrites par la lecture (rôle de lecture) ou par n8n, qui n'ont pas le droit de créer un article, sont
   * reliées ici à l'article de leur fournisseur (reconnu par le SIREN lu), par la base (relier_lignes_en_attente : les fonctions de l'acceptation). Voie « routine » (rôle porte,
   * robot:routine). Les lignes d'avant l'installation de 114 seulement si l'interrupteur du rattrapage est allumé dans la base. Ne fait jamais échouer la routine : sans la
   * migration 114, ou en cas d'erreur, rien (le passage suivant réessaie). Une ligne de journal seulement si des factures ont été reliées.
   */
  async function relierLignes(config, debut) {
    try {
      const n = await acces.dansTransaction(config, { voie: 'routine', utilisateur: UTILISATEUR_ROUTINE }, false, async (cx) => {
        if (!(await cx.interroger(SQL_LIENS_INSTALLES)).rows[0]?.installe) return 0;
        return Number((await cx.interroger(SQL_RELIER_EN_ATTENTE, [LIENS_ARTICLES_PAR_PASSAGE])).rows[0]?.n ?? 0);
      });
      if (n > 0) journal({ action: 'liens_articles', statut: 'ok', code: 'lignes_reliees', nombre: n, dureeMs: maintenant() - debut });
    } catch { /* jamais bloquant : le passage suivant réessaie */ }
  }

  /**
   * 191 : les liens d'articles des lignes du PDF rattaché par « Oui » à une saisie qui compte (la passe de 114 ne prend que les factures à traiter). La base dit lesquelles
   * (relier_lignes_saisies_main) : une erreur est reprise au passage suivant, sans relire le PDF. Ne fait jamais échouer la routine. Base sans 191 : rien.
   */
  async function relierSaisies(config, debut) {
    try {
      const r = await acces.dansTransaction(config, { voie: 'routine', utilisateur: UTILISATEUR_ROUTINE }, false, async (cx) => {
        if (!(await cx.interroger(SQL_LIENS_SAISIES_INSTALLES)).rows[0]?.installe) return null;
        return (await cx.interroger(SQL_RELIER_SAISIES, [LIENS_ARTICLES_PAR_PASSAGE])).rows[0]?.r ?? null;
      });
      const factures = Number(r?.factures) || 0;
      const erreurs = Number(r?.erreurs) || 0;
      if (factures > 0) journal({ action: 'liens_articles_saisies', statut: 'ok', code: 'lignes_reliees', nombre: factures, dureeMs: maintenant() - debut });
      if (erreurs > 0) journal({ action: 'liens_articles_saisies', statut: 'erreur', code: 'liens_a_refaire', nombre: erreurs });
    } catch (e) { journal({ action: 'liens_articles_saisies', statut: 'erreur', code: `base:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` }); }
  }

  /**
   * LA ROUTINE (toutes les 2 minutes). Rend un bilan { lus, ... } et journalise UNE ligne : « lecture : rien à lire » quand il n'y avait rien à faire (sans base, sans les tables de la 058, sans
   * modèle choisi, sans scan). Ne lève que pour une panne inattendue de la lecture de la liste (l'ordonnanceur la voit) ; un scan qui échoue est compté et isolé (une transaction par scan).
   */
  async function routine({ budgetMs = BUDGET_ROUTINE_MS } = {}) {
    const debut = maintenant();
    const bilan = { lus: 0, lus_en_erreur: 0, a_reessayer: 0, passes: 0, plafonds: 0, erreurs: 0, restants: 0, secours: 0 };
    const rien = (motif) => { journal({ action: 'lecture_planifiee', statut: 'ok', code: 'rien_a_lire', message: 'lecture : rien à lire', motif, dureeMs: maintenant() - debut }); return { ...bilan, rien: true, motif }; };
    let config;
    try { config = await lireConfiguration(); } catch (e) { return rien(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible'); }
    await rattraperCases(config, debut);
    await proposerAgences(config);
    await relierLignes(config, debut);
    await relierSaisies(config, debut);
    await validerChoixAuto(config, debut);
    // 197 : l'étoile « automatique » des catégories, après les chantiers (ils ouvrent la catégorie) et avant les comptes (la catégorie peut changer un compte proposé).
    await passerCategoriesAuto({ acces, config, robot: { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, journal, maintenant });
    // 227 : « Aucun BL » posé seul (rien sans la migration, ni sans étoile automatique).
    await passerPasDeBlAuto({ acces, config, robot: { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, journal, maintenant });
    // 181 : l'étoile « automatique » du carnet des comptes (rien sans la migration, ni sans étoile automatique).
    await passerComptesAuto({ acces, config, robot: { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES }, journal, maintenant });
    if (!modeleChoisi()) return rien('modele_non_choisi');
    const cleLimite = `${jourDeParis(maintenant())}-${await limiteDuJour()}`;
    if (vusLimite.cle !== cleLimite) vusLimite = { cle: cleLimite, ids: new Set() };
    let scans;
    try {
      const lues = await acces.dansTransaction(config, ROBOT, true, (cx) => avecLeOui(cx, ouiRefuse, async (oui) => ({
        aLire: (await cx.interroger(sqlALire(oui), [LECTURES_PAR_PASSAGE, [...vusLimite.ids, ...[...sansFichier].filter(([, p]) => enPause(p)).map(([id]) => id)]])).rows,
        longs: (await cx.interroger(sqlAttenteLongue(oui), [LECTURES_PAR_PASSAGE])).rows,
      })));
      const rendus = [];
      for (const s of lues.longs) if ((await lireMarque(config, s, Number(s.essai)))?.etat === 'rendu') rendus.push(s);
      scans = [...rendus, ...lues.aLire].slice(0, LECTURES_PAR_PASSAGE);
    } catch (e) {
      if (e instanceof ErreurConnexionBase) return rien('base_injoignable');
      if (CODES_PAS_INSTALLE.has(e?.code)) return rien('pas_installe');
      throw e;
    }
    if (!scans.length) return rien('aucun_scan');
    let client = null;   // sans clé, ce qui se lit sans IA est lu quand même
    try { client = await clientPour(config); } catch {
      journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'cle_ia_absente', dureeMs: maintenant() - debut });
      bilan.erreur = 'cle_ia_absente';
    }
    let refusDit = false;
    let impossibleDit = false;
    let arret = false;   // le service d'IA refuse : plus aucun scan n'est démarré (ceux déjà partis finissent)
    let suivant = 0;     // le prochain scan à démarrer, les plus anciens d'abord
    const controle = controleur(config, client, DELAIS_IA_ROUTINE, 'planifie');
    const lireUn = async (scan) => {
      try {
        const { resultat, statut, secours } = await traiter(config, scan, client, 'planifie', DELAIS_IA_ROUTINE, controle);
        if (resultat === 'refusee') {   // clé, crédit ou modèle refusé : rien n'est consommé, tout reste à lire
          if (client && !refusDit) { refusDit = true; journal({ action: 'lecture_planifiee', statut: 'erreur', code: `ia_refuse_${statut}` }); }
          if (!impossibleDit) { impossibleDit = true; journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'lecture_impossible', motif: client ? `ia_refuse_${statut}` : 'cle_absente' }); }
          bilan.restants += 1;
          return;   // les suivants qui se lisent sans IA le sont quand même
        }
        if (resultat === 'limite') { vusLimite.ids.add(scan.id); bilan.restants += 1; bilan.limite = true; return; }   // les suivants qui se lisent sans IA le sont quand même
        if (resultat === 'trop_de_demandes') {   // 429 : le passage s'arrête, l'essai rendu est repris 8 minutes plus tard
          bilan.restants += 1;
          if (!arret) { arret = true; journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'ia_trop_de_demandes' }); }
          return;
        }
        if (secours) bilan.secours += 1;   // combien de factures ont eu besoin du modèle de secours
        if (resultat === 'lue') bilan.lus += 1; else if (resultat === 'lue_en_erreur') bilan.lus_en_erreur += 1; else if (resultat === 'a_reessayer') {
          bilan.a_reessayer += 1;
          if (STATUTS_REFUS.includes(statut) && !arret) {   // refus du service d'IA (clé, solde, modèle) : inutile d'insister avec les autres scans
            arret = true;
            journal({ action: 'lecture_planifiee', statut: 'erreur', code: `ia_refuse_${statut}` });
            if (!impossibleDit) { impossibleDit = true; journal({ action: 'lecture_planifiee', statut: 'erreur', code: 'lecture_impossible', motif: `ia_refuse_${statut}` }); }
          }
        }
        else if (resultat === 'plafond') bilan.plafonds += 1; else bilan.passes += 1;
      } catch (e) {
        bilan.erreurs += 1;
        journal({ action: 'lecture_planifiee', statut: 'erreur', code: `scan:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` });
      }
    };
    // Chaque place prend le scan suivant dès qu'elle est libre ; passé le budget de temps, aucune n'en démarre un autre.
    const place = async () => {
      while (!arret && suivant < scans.length && maintenant() - debut <= budgetMs) await lireUn(scans[suivant++]);
    };
    await Promise.all(Array.from({ length: Math.min(LECTURES_EN_PARALLELE, scans.length) }, place));
    if (bilan.lus > 0) await relierSaisies(config, debut);   // les lignes qui viennent d'être posées, tout de suite
    bilan.restants += scans.length - suivant;
    journal({ action: 'lecture_planifiee', statut: 'ok', ...bilan, dureeMs: maintenant() - debut });
    return bilan;
  }

  /**
   * L'ACTION DE L'ÉCRAN : { action: 'achats_lancer_lecture_courrier', fiche_id }. Rend { ok: true } (rien à afficher).
   * Avec `relire: true` (administrateur seul) : relit une facture « À valider » déjà lue pour compléter ses BL et prix imprimés ; rend { ok: true, bons }.
   */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = d.action === ACTION_LANCER_LECTURE ? ACTION_LANCER_LECTURE : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action et demande : contrôlées AVANT de lire la configuration et d'ouvrir la base (n8n et les assistants sont refusés ici).
    if (!VOIES_LECTURE.includes(appelant?.voie)) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', MESSAGE_ACTION_INCONNUE));
    // Essai à blanc (04/12/2026) : REFUSÉ. Cette action ouvre quatre transactions (contrôle, réservation, écriture, coûts) et appelle une IA entre deux : un rollback n'annulerait
    // ni l'appel payant ni les étapes déjà validées. Refus avant la configuration, la base et l'IA. (La porte refuse déjà : ce service n'a pas de liste `actionsABlanc`.)
    if (appelant?.aBlanc === true) refuser(refusEssaiABlancImpossible());
    const etat = objetSimple(demande) && d.etat === true && Object.keys(d).every((k) => k === 'action' || k === 'etat');
    if (!etat && (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && k !== 'fiche_id' && k !== 'relire') || (d.relire !== undefined && d.relire !== true) || typeof d.fiche_id !== 'string' || !UUID.test(d.fiche_id))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui || !qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    if (d.relire && !titulairesRelecture.includes(qui)) refuser(new ErreurPorte(403, 'relecture_reservee', MESSAGE_RELECTURE_RESERVEE));
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE));
    }
    // `etat: true` (lecture seule) : pourquoi des factures attendent. { limite, limite_atteinte, en_attente: [identifiants des fiches pas encore lues], raison?: 'cle_absente' }.
    if (etat) {
      const limite = await limiteDuJour();
      let r;
      try {
        r = await acces.dansTransaction(config, ROBOT, true, async (cx) => ({
          limite_atteinte: await atteinte(cx, '', limite),
          en_attente: await avecLeOui(cx, ouiRefuse, async (oui) => (await cx.interroger(sqlEnAttente(oui))).rows.map((l) => l.facture_id)),
        }));
      } catch (e) { refuser(traduire(e)); }
      let cle = true;
      try { await clientPour(config); } catch { cle = false; }
      noter('ok', 'etat');
      return { ok: true, limite, ...r, ...(cle ? {} : { raison: 'cle_absente' }) };
    }
    if (!d.relire && !modeleChoisi()) refuser(new ErreurPorte(503, 'lecture_non_reglee', MESSAGE_LECTURE_NON_REGLEE));

    if (d.relire) {
      let bilan;
      try {
        bilan = await relireFacture({ lireFacture, acces, robot: ROBOT, config, factureId: d.fiche_id, qui, stockage, espace: await espaceDeLecture(config), maintenant });
      } catch (e) { refuser(traduire(e)); }
      noter('ok', 'relue');
      return { ok: true, ...bilan };
    }

    // 2. Le contrôle, sous la voie de l'écran : la fiche existe dans CET espace (la sécurité par ligne cache les autres) et vient de Courrier (elle a un scan « courriel:courrier »).
    let scan;
    try {
      scan = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, true, async (cx) => (await cx.interroger(SQL_SCAN_DE_FICHE, [d.fiche_id])).rows[0] ?? null);
    } catch (e) { refuser(traduire(e)); }
    if (!scan) refuser(new ErreurPorte(404, 'fiche_introuvable', MESSAGE_INTROUVABLE));

    // 3. La lecture, sous la voie `robot_lecture` : ses propres transactions. Un scan déjà lu ou en cours : rien n'est fait, sans erreur.
    let client = null;
    try { client = await clientPour(config); } catch { /* sans clé : seule une lecture sans IA est possible (sinon « refusee » plus bas) */ }
    let resultat;
    let refusAEcrire = false;
    try {
      const t = await traiter(config, scan, client, 'manuel', DELAIS_IA_ECRAN);
      resultat = t.resultat;
      refusAEcrire = resultat === 'a_reessayer' && STATUTS_REFUS.includes(t.statut);
    } catch (e) { refuser(traduire(e)); }
    if (resultat === 'refusee') refuser(new ErreurPorte(503, 'lecture_non_reglee', client ? MESSAGE_LECTURE_REFUSEE : MESSAGE_LECTURE_NON_REGLEE));
    if (refusAEcrire) refuser(new ErreurPorte(503, 'lecture_refusee', MESSAGE_LECTURE_REFUSEE));
    noter('ok', resultat);
    return { ok: true };
  }

  return { executer, actions: ACTIONS_LECTURE, routine, traiter, reserver, ecrire };
}

/** Une ligne du journal du serveur : liste blanche de champs, valeurs courtes (jamais de texte de facture ; le seul identifiant est `factureId`, un uuid, pour retrouver la fiche dont les lignes n'ont pas été remplacées). */
export function ligneDeJournalLecture(entree) {
  const ligne = { severity: entree?.statut === 'erreur' ? 'ERROR' : entree?.statut === 'alerte' ? 'WARNING' : 'INFO', message: typeof entree?.message === 'string' ? entree.message.slice(0, 60) : 'lecturecourrier' };
  for (const c of ['action', 'statut', 'code', 'motif', 'dureeMs', 'lus', 'lus_en_erreur', 'a_reessayer', 'passes', 'plafonds', 'erreurs', 'restants', 'secours', 'limite', 'lots', 'coupures', 'ecrites', 'arret', 'appels', 'depense_eur', 'refus_total', 'version', 'code_erreur']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  // Relecture à fond : les refus par RAISON nommée (des comptes seulement, jamais une valeur de facture).
  if (entree?.refus && typeof entree.refus === 'object') ligne.refus = Object.fromEntries(Object.entries(entree.refus).filter(([k, n]) => /^[a-z_]{1,40}$/.test(k) && Number.isInteger(n)).slice(0, 30));
  if (typeof entree?.factureId === 'string' && UUID.test(entree.factureId)) ligne.factureId = entree.factureId;
  return JSON.stringify(ligne);
}
