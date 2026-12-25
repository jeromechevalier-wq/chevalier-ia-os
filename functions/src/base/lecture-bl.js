// La LECTURE du numéro des bons de livraison (BL) scannés (rapprochement des BL, PR A, migration 139). Le service, côté serveur ; AUCUN écran, AUCUNE porte (les gestes d'une personne
// viennent avec la PR B). Une seule entrée : la routine planifiée `achatsLireBlCourrier` (index.js), À PART de celle des factures (son budget de temps n'est jamais partagé).
// Ce qui est lu : le numéro du bon, le fournisseur qui livre (nom, SIREN s'il est imprimé), la date du bon et, DANS LE MÊME APPEL (T57, 23/12/2026, migration 180), ce qui est écrit au stylo
// et peut désigner un chantier (tout le bon, ou une ligne). C'est un indice montré à la personne, jamais une affectation. Rien d'autre (ni lignes, ni prix).
// CE QUI EST LU D'OFFICE : seulement les BL rangés APRÈS l'installation de 139 (`bl_lecture_depuis()`), et ceux d'avant qu'une personne a demandé de reprendre, par lots
// (`bl_reprise_preparer`, compte propriétaire : outils/base/scripts/139-reprise-bl.sql, essai à blanc d'abord, avec le nombre et le coût estimé). L'installation ne lance donc aucune
// lecture payante de l'existant.
// Mécanique (la même que base/lecture-courrier.js, en plus simple) :
//   0. la liste « à lire » est lue par la porte, voie neutre `robot:routine` (rôle porte : lecture seule) ; le rôle de la lecture ne lit jamais la table des BL reçus ;
//   1. sans IA, d'abord : une photo JPEG est posée dans un PDF d'une page et lue comme un scan (T57 : les bons arrivent en photo), réduite d'abord si elle est très grande ; les autres images (PNG, HEIC…) ne sont pas envoyées
//      (raison `type_non_lu`), ni un PDF illisible (`document_illisible`), ni un PDF de plus de PAGES_MAX_BL pages (`document_trop_long`) : la lecture est écrite tout de suite, sans appel payant ;
//   2. transaction COURTE (rôle robot_lecture, voie robot:lecture) : verrou `pg_try_advisory_xact_lock` (espace + BL) : pris = on PASSE ; on relit qu'aucune lecture n'existe et qu'aucun
//      essai récent n'est en cours ; limite du jour ; on AJOUTE l'essai « commencé » (unique par BL et par essai : un second est refusé par la base) ; commit ;
//   3. l'appel à l'IA, HORS de toute transaction (aucune connexion tenue pendant l'IA) ;
//   4. transaction courte : la ligne `couts_ia` de l'appel (workflow `lecture-bl`, lien `lecture_ref` = '<BL>/<essai>'), puis transaction courte : la lecture (lu ou illisible).
// 3 essais au plus, espacés de 8 minutes puis 1 heure ; 6 heures après un 3e essai sans résultat, une lecture « erreur » (`lecture_en_erreur`) ferme l'affaire sans nouvel appel.
// Une réponse cassée ou coupée, une panne passagère, un fichier introuvable : l'essai compte, rien n'est écrit (le BL sera relu à l'essai suivant).
// « Trop de demandes » (429) ou refus de la clé / du crédit (401, 402, 403) : l'essai est RENDU (ligne « rendue » : il ne compte pas), le passage s'arrête, SANS plafond
// (une panne de clé ne ferme jamais un BL) ; 400 et 404 : 5 rendus au plus par essai, ensuite l'essai compte.
// LIMITE DU JOUR : au plus LECTURES_BL_PAR_JOUR BL lus par l'IA par jour (heure de Paris) et par espace, comptés dans la base sous un verrou d'espace ; atteinte : rien n'est réservé,
// les BL attendent le lendemain, une ligne de journal par jour le dit.
// Garde-fou « client » : le nom ou le SIREN de l'espace (le client livré, imprimé sur le BL) n'est JAMAIS rangé comme fournisseur.
// Sans base, sans 139, sans modèle choisi, ou sans BL à lire : la routine finit SANS erreur, une ligne de journal « lecture BL : rien à lire ».
// Jamais : `achats_recevoir_piece_courrier` n'appelle cette lecture ; aucun secret, aucun numéro ni nom lu dans le journal.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_LECTURE, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { creerClientIA, contenuAvecPdf, jsonDeReponse, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { MODELE_SECOURS_FACTURES, MOTEUR_PDF_NATIF } from './lecture-factures/moteur.js';
import { lirePdf, TAILLE_MAX_PDF } from './lecture-factures/pdf.js';
import { estJpeg, pdfPourEnvoi } from './lecture-factures/photo-en-pdf.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './lecture-factures/conversion.js';
import { jourDeParis } from './lecture-limite.js';
import { nomSecretLecture } from './lecture-courrier.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { identiteDestinataire } from '../../partage/achats-identite.js';

/** Le modèle : celui qui lit les PDF scannés des factures (il lit les images lui-même, moteur « native ») ; un BL est presque toujours un scan. Vide = aucune lecture (arrêt d'urgence). */
export const MODELE_LECTURE_BL = MODELE_SECOURS_FACTURES;
/** Au plus 30 BL par passage, 5 en même temps, les plus anciens d'abord. */
export const BL_PAR_PASSAGE = 30;
export const BL_EN_PARALLELE = 5;
/** Plafond de pages d'un BL (décision prise seul, 21/12/2026) : un bon fait une ou deux pages ; au-delà, rien n'est envoyé (`document_trop_long`). */
export const PAGES_MAX_BL = 5;
/** Limite du jour propre aux BL (D5 du brief) : 200 BL lus par l'IA par jour et par espace. Le plafond compte des BL, pas des appels : au pire 3 appels par BL (essais à 8 minutes puis 1 heure). */
export const LECTURES_BL_PAR_JOUR = 200;
export const ESSAIS_MAX_BL = 3;
/** Attente après l'essai 1, 2 puis 3 (minutes) ; un essai rendu (429) se reprend au bout de 8 minutes. */
export const ATTENTES_BL_MINUTES = Object.freeze([8, 60, 360]);
export const RENDUS_MAX_BL = 5;
/** Délai d'un appel (un BL est court) et budget de temps d'un passage (fonction de 540 s : plus aucun BL n'est démarré après 120 s). */
export const DELAI_IA_BL_MS = 90_000;
export const BUDGET_ROUTINE_BL_MS = 120_000;
/** Plafond de sortie (pas un coût : seul ce qui est écrit se paie) : assez pour quarante textes au stylo, sinon la réponse coupée ferait perdre aussi le numéro. */
export const JETONS_SORTIE_BL = 6_000;
/** Au plus 40 textes au stylo par bon (contrainte de 180). */
export const ECRITURES_MAX_BL = 40;
export const MESSAGE_ALERTE_LIMITE_BL = 'lecture bl alerte limite du jour';

export const CONSIGNE_BL = [
  'Tu lis un bon de livraison (BL) reçu par un artisan du bâtiment et tu réponds par UN SEUL objet JSON, sans texte autour, avec exactement ces clés :',
  '{"lisible":true ou false,"type":"livraison" ou "retour" ou null,"bons":[{"numero":texte,"date":"AAAA-MM-JJ" ou null}],"numero_sur":true ou false,"fournisseur":{"nom":texte ou null,"siren":texte ou null},"ecrit_a_la_main":[{"texte":texte,"sur":true ou false,"ligne":{"reference":texte ou null,"designation":texte ou null} ou null}]}',
  '"bons" : un élément par bon de livraison DIFFÉRENT présent dans le document ; "numero" est le numéro du bon de livraison, jamais celui d\'une commande, d\'une préparation (BP), d\'une facture ou d\'un client. Recopie-le en entier, avec son suffixe s\'il en a un (exemple : 10000001-002).',
  '"type" : "retour" si le document dit que la marchandise est RENDUE au fournisseur (bon de retour, bon d\'avoir, bon de reprise) ; son "numero" est alors celui du retour, jamais celui du bon de livraison d\'origine. "livraison" pour un bon de livraison ou d\'enlèvement. null si tu hésites.',
  '"fournisseur" : l\'entreprise qui LIVRE (en-tête du bon), jamais le client livré ni l\'adresse de livraison ; "siren" : 9 chiffres s\'ils sont imprimés (SIREN ou début du SIRET).',
  '"numero_sur" : false si tu hésites entre plusieurs numéros. "lisible" : false si la page est floue ou vide.',
  '"ecrit_a_la_main" : les noms écrits AU STYLO sur le bon qui peuvent désigner un chantier (nom d\'un client, d\'un lieu, d\'un chantier), recopiés tels quels. Jamais un texte imprimé, même surligné ; jamais une signature, un paraphe, une coche, un prix, une quantité, une date ou un numéro de téléphone.',
  '"ligne" : null si le nom vaut pour tout le bon ; s\'il est écrit devant ou à côté d\'une ligne d\'article, la référence et la désignation IMPRIMÉES de cette ligne, recopiées telles quelles. Un nom qui vise plusieurs lignes (accolade, trait) : un élément par ligne. "sur" : false si tu hésites sur les lettres. Aucun nom au stylo : [].',
  'Si une valeur est absente ou illisible, mets null : n\'invente jamais rien.',
].join('\n');

const ROUTINE = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
const ROBOT = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
/** Erreurs de Postgres qui veulent dire « 139 n'est pas installée » : table, fonction ou rôle absent. Un DROIT manquant (42501) n'en fait pas partie : c'est une panne, elle remonte (relecture de la PR 1288). */
const CODES_PAS_INSTALLE = new Set(['42P01', '42883', '42704', '22023', '3F000']);
/** Refus de la clé ou du crédit (401, 402, 403) et « trop de demandes » (429) : rien n'est payé, l'essai est rendu SANS plafond (le passage s'arrête déjà).
 *  400 et 404 peuvent venir du document lui-même : rendus 5 fois au plus, ensuite l'essai compte. */
const STATUTS_RENDUS_SANS_PLAFOND = Object.freeze([401, 402, 403, 429]);
const enAttente = (l) => `(clock_timestamp() - ${l}.le) < case when ${l}.geste = 'rendue' then make_interval(mins => ${ATTENTES_BL_MINUTES[0]}) `
  + `else make_interval(mins => (array[${ATTENTES_BL_MINUTES.join(',')}])[${l}.essai]) end`;

// ————— Les requêtes (valeurs toujours en paramètres) —————
// Ces requêtes sont jouées MOT POUR MOT contre un vrai PostgreSQL, sous leur rôle, par outils/base/tests/139_bl_lectures.sql (tests/bl-lecture.test.js vérifie l'égalité des textes).
// Voie robot:routine (porte, lecture seule) : les BL rangés depuis l'installation, ou demandés en reprise, sans aucune lecture, dont le dernier essai n'attend pas.
export const SQL_A_LIRE_BL = 'select b.id, b.fichier_path, b.type_mime from public.achats_bl_recus b '
  + 'where (b.cree_le >= public.bl_lecture_depuis() or exists (select 1 from public.achats_bl_reprises r where r.bl_recu_id = b.id)) '
  + 'and not exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = b.id) '
  + 'and exists (select 1 from public.v_bl_recus v where v.bl_recu_id = b.id) '
  + `and not exists (select 1 from (select w.essai, w.geste, w.le from public.achats_bl_lectures_commencees w where w.bl_recu_id = b.id order by w.ordre desc limit 1) d where ${enAttente('d')}) `
  + 'order by b.recu_le, b.id limit $1';
export const SQL_VERROU_ESSAYE = 'select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as pris';
export const SQL_VERROU_ATTENDU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
export const SQL_FINI = 'select exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = $1) as fini';
export const SQL_DERNIER = `select d.essai, d.geste, ${enAttente('d')} as attend, (select count(*)::int from public.achats_bl_lectures_commencees r where r.bl_recu_id = $1 and r.essai = d.essai and r.geste = 'rendue') as rendus `
  + 'from (select w.essai, w.geste, w.le from public.achats_bl_lectures_commencees w where w.bl_recu_id = $1 order by w.ordre desc limit 1) d';
export const SQL_ESSAI = 'insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values ($1, $2, $3)';
// Les BL dont la lecture par l'IA a commencé aujourd'hui (jour de Paris) : un BL repris le même jour compte une fois. `deja` : celui-ci ($1) est déjà compté.
export const SQL_DU_JOUR = 'with debut as (select date_trunc(\'day\', clock_timestamp() at time zone \'Europe/Paris\') at time zone \'Europe/Paris\' as t) '
  + 'select count(distinct w.bl_recu_id)::int as n, coalesce(bool_or(w.bl_recu_id = $1), false) as deja from public.achats_bl_lectures_commencees w, debut '
  + 'where w.le >= debut.t and w.geste in (\'commencee\', \'reprise\')';
export const SQL_LECTURE = 'insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref) '
  + 'values ($1, \'ia\', \'lecture\', $2, $3, $4, $5::date, $6, $7, $8, $9, $10)';
// La même, avec le type du scan (migration 179) : jouée seulement quand un type a été lu ; base sans 179 (colonne ou droit absent) : SQL_LECTURE.
export const SQL_LECTURE_TYPE = 'insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref, type_bon) '
  + 'values ($1, \'ia\', \'lecture\', $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11)';
const SANS_TYPE = new Set(['42703', '42501']);
// 180 : les textes au stylo de la lecture qui vient d'être écrite ($2 : son lecture_ref ; $3 : la liste JSON). Jouée mot pour mot par outils/base/tests/180_bl_ecritures_main.sql.
export const SQL_ECRITURES = 'insert into public.achats_bl_ecritures_main (bl_recu_id, rang, texte, sur, ligne_reference, ligne_designation, lecture_ref) '
  + 'select $1, e.rang, e.texte, e.sur, e.ligne_reference, e.ligne_designation, $2 from jsonb_to_recordset($3::jsonb) as e(rang integer, texte text, sur boolean, ligne_reference text, ligne_designation text)';
// La règle de « même numéro » est dans la base (cle_bl) : chaque numéro lu reçoit sa clé (dans l'ordre rendu), jamais calculée en JavaScript.
export const SQL_CLES = 'select u.x as numero, public.cle_bl(u.x) as cle from unnest($1::text[]) with ordinality u(x, i) order by u.i';
export const SQL_COUT = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) '
  + 'values (null, null, null, \'lecture-bl\', \'lecture\', \'planifie\', 1, $1, $2, $3, $4, $5, $6, $7, \'openrouter\', $8, $9)';

const texteCourt = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const dateIso = (v) => {
  if (typeof v !== 'string' || !/^(19[89]\d|20\d\d)-\d{2}-\d{2}$/.test(v)) return null;   // années 1980 à 2099 : une date absurde n'est jamais rangée
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
};
const sirenDe = (v) => {
  const c = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : '';
  return c.length === 9 || c.length === 14 ? c.slice(0, 9) : null;
};
const nomCompare = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Ce qui se décide SANS appeler l'IA. Rend { raison } (lecture écrite tout de suite) ou { ia: true } (à envoyer ; `envoi` : le PDF fait d'une photo) ou { transitoire: true } (fichier introuvable : essai suivant). */
export async function analyserSansIa({ typeMime, octets, lirePages = async (o) => (await lirePdf(o)).pages }) {
  if (!octets || !octets.length) return { transitoire: true };
  if (estJpeg(octets)) {
    const envoi = await pdfPourEnvoi(octets, { tailleMax: TAILLE_MAX_PDF });   // une très grande photo est réduite ; l'original rangé chez nous ne change pas
    return envoi ? { ia: true, pages: 1, envoi } : { raison: 'type_non_lu' };
  }
  const pdf = octets.length > 4 && Buffer.from(octets.slice(0, 5)).toString('latin1') === '%PDF-';
  if (!pdf || (typeof typeMime === 'string' && /^image\//i.test(typeMime))) return { raison: 'type_non_lu' };
  let pages;
  try { pages = await lirePages(octets); } catch { return { raison: 'document_illisible' }; }
  if (!Number.isInteger(pages) || pages < 1) return { raison: 'document_illisible' };
  if (pages > PAGES_MAX_BL) return { raison: 'document_trop_long' };
  return { ia: true, pages };
}

/** Le type du scan : une livraison ou un retour. Autre chose, ou un doute : rien n'est rangé. */
export const TYPES_BL = Object.freeze(['livraison', 'retour']);

/** Les bons rendus par l'IA dont le numéro est un texte (dans l'ordre rendu) : ce sont leurs numéros qui partent à `cle_bl`. */
export const bonsRendus = (json) => (Array.isArray(json?.bons) ? json.bons : []).filter((b) => b && typeof b === 'object' && texteCourt(b.numero, 80));

/**
 * Ce que l'IA a rendu → la lecture à ranger. `cles` : la clé (calculée par la base, null si le numéro n'en a pas) de chaque bon de `bonsRendus(json)`, dans le même ordre.
 * `identite` : celle de l'espace (le client livré). Rend { etat, raison, numero, fournisseur, siren, date_bon } (et `type_bon` s'il est lu), ou null si la réponse est cassée (l'essai compte, rien n'est écrit).
 * Le numéro rangé est celui d'un bon dont la clé est la clé retenue (jamais un « numéro » sans clé, que la base refuserait), avec SA date.
 */
export function interpreterLecture(json, cles, identite = null) {
  const illisible = (raison) => ({ etat: 'illisible', raison, numero: null, fournisseur: null, siren: null, date_bon: null });
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  if (json.lisible === false) return illisible('document_illisible');
  const bons = bonsRendus(json);
  const distinctes = [...new Set((cles ?? []).filter((k) => typeof k === 'string' && k))];
  if (distinctes.length > 1) return illisible('a_separer');
  if (!bons.length || distinctes.length === 0) return illisible('pas_de_numero');
  if (json.numero_sur === false) return illisible('numero_ambigu');
  const retenu = bons[cles.findIndex((k) => k === distinctes[0])];
  let fournisseur = texteCourt(json.fournisseur?.nom, 160);
  let siren = sirenDe(json.fournisseur?.siren);
  // Garde-fou : le client livré n'est jamais rangé comme fournisseur (SIREN d'abord, nom ensuite).
  if (identite) {
    const sirenClient = identite.siren ?? (identite.siret ? String(identite.siret).slice(0, 9) : null);
    const nomsClient = (identite.noms ?? []).map(nomCompare).filter((n) => n.length >= 3);
    if ((siren && sirenClient && siren === sirenClient) || (fournisseur && nomsClient.includes(nomCompare(fournisseur)))) { fournisseur = null; siren = null; }
  }
  return { etat: 'lu', raison: null, numero: texteCourt(retenu.numero, 80), fournisseur, siren, date_bon: dateIso(retenu.date), ...(TYPES_BL.includes(json.type) ? { type_bon: json.type } : {}) };
}

/**
 * Les textes au stylo rendus par l'IA → les lignes à ranger (180) : { rang, texte, sur, ligne_reference, ligne_designation }. Un texte sans deux lettres (prix, coche, numéro) n'est pas gardé ;
 * le même texte devant la même ligne ne compte qu'une fois. Fichier de plusieurs bons, ou document illisible : rien (on ne sait pas de quel bon il s'agit).
 */
export function ecrituresARanger(json, lecture) {
  if (!Array.isArray(json?.ecrit_a_la_main) || lecture?.raison === 'a_separer' || lecture?.raison === 'document_illisible') return [];
  const vus = new Set();
  const gardes = [];
  for (const e of json.ecrit_a_la_main) {
    const texte = texteCourt(e?.texte, 120);
    if (!texte || (texte.match(/\p{L}/gu) ?? []).length < 2) continue;
    const ligne_reference = texteCourt(e.ligne?.reference, 80);
    const ligne_designation = texteCourt(e.ligne?.designation, 200);
    const cle = [texte, ligne_reference, ligne_designation].map(nomCompare).join('|');
    if (vus.has(cle)) continue;
    vus.add(cle);
    // Une ligne visée mais non recopiée : le texte ne vaut pas pour tout le bon, il est donc rangé comme incertain (montré, jamais proposé).
    const ligneInconnue = Boolean(e.ligne) && !ligne_reference && !ligne_designation;
    gardes.push({ rang: gardes.length + 1, texte, sur: e.sur !== false && !ligneInconnue, ligne_reference, ligne_designation });
    if (gardes.length >= ECRITURES_MAX_BL) break;
  }
  return gardes;
}

/**
 * Fabrique le service. Tout est injecté (les tests n'appellent jamais le vrai service d'IA ni une vraie base) :
 *  lireConfiguration, ouvrirConnexion (comme la porte), stockage { lire(bucket, nom) }, lireSecret(nom) (la clé `<ESPACE>_OPENROUTER_ACHATS`, lue à l'exécution, jamais gardée),
 *  modele, creerClient({ cle }), maintenant, journal(evenement) (des codes et des nombres seulement), lireIdentite (l'identité de l'espace), lirePages (nombre de pages d'un PDF).
 */
export function creerServiceLectureBl({
  lireConfiguration, ouvrirConnexion, stockage, lireSecret, modele = MODELE_LECTURE_BL, creerClient = ({ cle }) => creerClientIA({ cle }),
  maintenant = Date.now, journal = () => {}, lireIdentite = null, lirePages = undefined, limiteJour = LECTURES_BL_PAR_JOUR,
}) {
  if (!stockage || typeof stockage.lire !== 'function') throw new TypeError('creerServiceLectureBl : stockage.lire est obligatoire');
  if (typeof lireSecret !== 'function') throw new TypeError('creerServiceLectureBl : lireSecret est obligatoire');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const modeleChoisi = () => typeof modele === 'string' && modele.trim().length > 0;
  let prevenu = '';

  async function identiteEspace() {
    if (typeof lireIdentite !== 'function') return null;
    try {
      const { fiche, ancien } = await lireIdentite();
      const i = identiteDestinataire(fiche, ancien);
      return i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null;
    } catch { return null; }
  }

  /**
   * La lecture d'un BL, écrite (ajout seul). Rend l'état écrit, ou null si cet essai était déjà écrit (deux passages qui se croisent : rien, sans erreur).
   * Filet (relecture de la PR 1288) : si la base refuse une DONNÉE lue (contrainte 23514, non-nul 23502, valeur 22xxx), une lecture « erreur » est écrite à la place :
   * l'essai ne reste jamais ouvert (sinon le BL serait repayé à chaque passage).
   */
  async function ecrireLecture(cx, bl, essai, l, modeleRepondu) {
    const ecrire = async (x) => {
      await cx.interroger('savepoint lecture_bl');
      try {
        const valeurs = [bl.id, x.numero, x.fournisseur, x.siren, x.date_bon, x.etat, x.raison, essai, modeleRepondu, `${bl.id}/${essai}`];
        await (x.type_bon ? cx.interroger(SQL_LECTURE_TYPE, [...valeurs, x.type_bon]) : cx.interroger(SQL_LECTURE, valeurs));
        await cx.interroger('release savepoint lecture_bl');
        return x.etat;
      } catch (e) {
        await cx.interroger('rollback to savepoint lecture_bl');
        if (e?.code === '23505') return null;
        if (x.type_bon && SANS_TYPE.has(e?.code)) return ecrire({ ...x, type_bon: null });
        if (x.etat !== 'erreur' && (e?.code === '23514' || e?.code === '23502' || /^22/.test(String(e?.code ?? '')))) return 'refus';
        throw e;
      }
    };
    const ecrit = await ecrire(l);
    if (ecrit !== 'refus') return ecrit;
    journal({ action: 'lecture_bl', statut: 'erreur', code: 'donnee_refusee' });
    return ecrire({ etat: 'erreur', raison: 'lecture_en_erreur', numero: null, fournisseur: null, siren: null, date_bon: null });
  }

  /** Range les textes au stylo de la lecture qui vient d'être écrite. À part (savepoint) : base sans 180, ou texte refusé : le numéro lu et payé reste rangé, et le journal le dit. */
  async function ecrireEcritures(cx, bl, essai, ecritures) {
    if (!ecritures.length) return;
    await cx.interroger('savepoint ecritures_bl');
    try {
      await cx.interroger(SQL_ECRITURES, [bl.id, `${bl.id}/${essai}`, JSON.stringify(ecritures)]);
      await cx.interroger('release savepoint ecritures_bl');
    } catch (e) {
      await cx.interroger('rollback to savepoint ecritures_bl');
      journal({ action: 'lecture_bl', statut: CODES_PAS_INSTALLE.has(e?.code) ? 'ok' : 'erreur', code: CODES_PAS_INSTALLE.has(e?.code) ? 'ecriture_main_pas_installee' : 'ecriture_main_refusee' });
    }
  }

  /**
   * Étape 2 (transaction courte, rôle robot_lecture) : réserver un essai, ou écrire tout de suite une lecture sans IA (`sansIa` : { raison }).
   * Rend { etat } : reserve (avec essai), passe, deja_lu, en_cours, plafond, limite, ecrit_sans_ia.
   */
  function reserver(config, bl, { sansIa = null, avecLimite = false } = {}) {
    return acces.dansTransaction(config, ROBOT, false, async (cx) => {
      if (!(await cx.interroger(SQL_VERROU_ESSAYE, [`lecture_bl:${config.espace}:${bl.id}`])).rows[0]?.pris) return { etat: 'passe' };
      if ((await cx.interroger(SQL_FINI, [bl.id])).rows[0]?.fini) return { etat: 'deja_lu' };
      const d = (await cx.interroger(SQL_DERNIER, [bl.id])).rows[0] ?? null;
      const essaiCourant = d ? Number(d.essai) : 0;
      if (sansIa) {
        // Rien n'est envoyé à l'IA : la lecture s'écrit à l'essai suivant (aucun essai « commencé », la limite du jour n'est pas touchée).
        const essai = Math.min(Math.max(essaiCourant + (d?.geste === 'rendue' ? 0 : 1), 1), ESSAIS_MAX_BL);
        await ecrireLecture(cx, bl, essai, { etat: 'illisible', raison: sansIa.raison, numero: null, fournisseur: null, siren: null, date_bon: null }, null);
        return { etat: 'ecrit_sans_ia' };
      }
      if (d?.attend) return { etat: 'en_cours' };
      const rendu = d?.geste === 'rendue';
      if (!rendu && essaiCourant >= ESSAIS_MAX_BL) {
        await ecrireLecture(cx, bl, ESSAIS_MAX_BL, { etat: 'erreur', raison: 'lecture_en_erreur', numero: null, fournisseur: null, siren: null, date_bon: null }, null);
        return { etat: 'plafond' };
      }
      if (avecLimite) {
        await cx.interroger(SQL_VERROU_ATTENDU, [`lecture_bl_jour:${config.espace}`]);
        const j = (await cx.interroger(SQL_DU_JOUR, [bl.id])).rows[0];
        if (!j?.deja && Number(j?.n ?? 0) >= limiteJour) return { etat: 'limite' };
      }
      if (rendu) {
        await cx.interroger(SQL_ESSAI, [bl.id, essaiCourant, 'reprise']);
        return { etat: 'reserve', essai: essaiCourant, rendus: Number(d.rendus) || 0 };
      }
      const essai = essaiCourant + 1;
      await cx.interroger(SQL_ESSAI, [bl.id, essai, 'commencee']);
      return { etat: 'reserve', essai, rendus: 0 };
    });
  }

  /**
   * Rendre un essai qui n'a rien coûté : il ne compte pas. 401, 402, 403 et 429 (clé, crédit, trop de demandes) : SANS plafond, une panne de clé ne ferme jamais un BL.
   * 400 et 404 (qui peuvent venir du document lui-même) : 5 fois au plus, ensuite l'essai compte.
   */
  async function rendre(config, bl, r, statut) {
    if (!STATUTS_RENDUS_SANS_PLAFOND.includes(statut) && r.rendus >= RENDUS_MAX_BL) return;
    try { await acces.dansTransaction(config, ROBOT, false, (cx) => cx.interroger(SQL_ESSAI, [bl.id, r.essai, 'rendue'])); } catch { journal({ action: 'lecture_bl', statut: 'erreur', code: 'essai_non_rendu' }); }
  }

  async function noterCout(config, bl, essai, appel) {
    const cout = typeof appel.cout_dollars === 'number' ? dollarsEnEuros(appel.cout_dollars) : null;
    await acces.dansTransaction(config, ROBOT, false, (cx) => cx.interroger(SQL_COUT, [
      String(appel.modele ?? modele).slice(0, 120), appel.jetons_entree ?? null, appel.jetons_sortie ?? null, `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`,
      cout, cout === null ? null : TAUX_DOLLAR_EN_EURO, cout === null ? null : TAUX_DOLLAR_EN_EURO_DATE, appel.id ?? `bl/${bl.id}/${essai}`, `${bl.id}/${essai}`]));
  }

  /** Lit UN BL de bout en bout. Rend { resultat } : lu, illisible, en_erreur, ecrit_sans_ia, a_reessayer, trop_de_demandes, refusee, limite, passe, deja_lu, en_cours, plafond. */
  async function traiter(config, bl, client) {
    let f = null;
    try { f = await stockage.lire(config.bucket, `factures/${bl.fichier_path}`); } catch { f = null; }
    const octets = f?.contenu?.length ? new Uint8Array(f.contenu) : null;
    const analyse = await analyserSansIa({ typeMime: bl.type_mime, octets, ...(lirePages ? { lirePages } : {}) });
    if (analyse.raison) return { resultat: (await reserver(config, bl, { sansIa: analyse })).etat };
    if (analyse.ia && !client) return { resultat: 'refusee' };   // sans clé : rien n'est réservé, le BL attend
    const r = await reserver(config, bl, { avecLimite: Boolean(analyse.ia) });
    if (r.etat === 'limite') {
      const cle = `${jourDeParis(maintenant())}-${limiteJour}`;
      if (prevenu !== cle) { prevenu = cle; journal({ action: 'lecture_bl', statut: 'alerte', message: MESSAGE_ALERTE_LIMITE_BL, limite: limiteJour }); }
      return { resultat: 'limite' };
    }
    if (r.etat !== 'reserve') return { resultat: r.etat };
    if (analyse.transitoire) return { resultat: 'a_reessayer' };   // fichier introuvable : l'essai compte, la routine réessaiera
    // 3. Hors de toute transaction : l'appel à l'IA.
    let appel;
    try {
      appel = await client.completer({
        modele, messages: [{ role: 'user', content: contenuAvecPdf({ consigne: CONSIGNE_BL, nomFichier: 'bl.pdf', octets: analyse.envoi ?? octets }) }],
        moteurPdf: MOTEUR_PDF_NATIF, extra: { reasoning: { effort: 'low' }, max_tokens: JETONS_SORTIE_BL, temperature: undefined }, delaiMs: DELAI_IA_BL_MS,
      });
    } catch (e) {
      if (e?.statut === 429 || STATUTS_REFUS.includes(e?.statut)) {
        await rendre(config, bl, r, e.statut);
        return { resultat: e.statut === 429 ? 'trop_de_demandes' : 'refusee', statut: e.statut };
      }
      return { resultat: 'a_reessayer', statut: e?.statut ?? null };   // réseau, délai, 5xx : l'essai compte
    }
    // 4. Le coût d'abord (payé : noté quoi qu'il arrive ensuite), puis la lecture.
    try { await noterCout(config, bl, r.essai, appel); } catch { journal({ action: 'lecture_bl', statut: 'erreur', code: 'cout_non_note' }); }
    // Réponse cassée ou coupée : l'essai compte (coût noté), RIEN n'est écrit ; après le 3e essai, le chemin « plafond » écrit l'erreur (brief : 3 essais).
    let json = null;
    try { json = appel.tronquee ? null : jsonDeReponse(appel.texte); } catch { json = null; }
    if (!json || typeof json !== 'object' || Array.isArray(json)) return { resultat: 'a_reessayer', code: 'reponse_cassee' };
    const identite = await identiteEspace();
    const ecrit = await acces.dansTransaction(config, ROBOT, false, async (cx) => {
      await cx.interroger(SQL_VERROU_ATTENDU, [`lecture_bl:${config.espace}:${bl.id}`]);
      if ((await cx.interroger(SQL_FINI, [bl.id])).rows[0]?.fini) return null;
      const numeros = bonsRendus(json).map((b) => texteCourt(b.numero, 80));
      const cles = numeros.length ? (await cx.interroger(SQL_CLES, [numeros])).rows.map((x) => x.cle ?? null) : [];
      const l = interpreterLecture(json, cles, identite);
      const etat = await ecrireLecture(cx, bl, r.essai, l, String(appel.modele ?? modele).slice(0, 120));
      if (etat === 'lu' || etat === 'illisible') await ecrireEcritures(cx, bl, r.essai, ecrituresARanger(json, l));
      return etat;
    });
    return { resultat: ecrit === 'lu' ? 'lu' : ecrit === 'illisible' ? 'illisible' : ecrit === 'erreur' ? 'en_erreur' : 'deja_lu' };
  }

  async function clientPour(config) {
    const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim();
    if (!cle) throw new Error('clé vide');
    return creerClient({ cle });
  }

  /** LA ROUTINE (toutes les 2 minutes). Rend un bilan et écrit UNE ligne de journal. Ne lève que pour une panne inattendue de la lecture de la liste. */
  async function routine({ budgetMs = BUDGET_ROUTINE_BL_MS } = {}) {
    const debut = maintenant();
    const bilan = { lus: 0, illisibles: 0, en_erreur: 0, sans_ia: 0, a_reessayer: 0, passes: 0, plafonds: 0, erreurs: 0, restants: 0 };
    const rien = (motif) => { journal({ action: 'lecture_bl', statut: 'ok', code: 'rien_a_lire', message: 'lecture BL : rien à lire', motif, dureeMs: maintenant() - debut }); return { ...bilan, rien: true, motif }; };
    let config;
    try { config = await lireConfiguration(); } catch (e) { return rien(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible'); }
    if (!modeleChoisi()) return rien('modele_non_choisi');
    let bls;
    try {
      bls = await acces.dansTransaction(config, ROUTINE, true, async (cx) => (await cx.interroger(SQL_A_LIRE_BL, [BL_PAR_PASSAGE])).rows);
    } catch (e) {
      if (e instanceof ErreurConnexionBase) return rien('base_injoignable');
      if (CODES_PAS_INSTALLE.has(e?.code)) return rien('pas_installe');
      throw e;
    }
    if (!bls.length) return rien('aucun_bl');
    let client = null;   // sans clé : les images non lues et les PDF illisibles s'écrivent quand même (aucun appel)
    try { client = await clientPour(config); } catch { journal({ action: 'lecture_bl', statut: 'erreur', code: 'cle_ia_absente' }); bilan.erreur = 'cle_ia_absente'; }
    let arret = false;
    let suivant = 0;
    const lireUn = async (bl) => {
      try {
        const { resultat, statut } = await traiter(config, bl, client);
        if (resultat === 'lu') bilan.lus += 1;
        else if (resultat === 'illisible') bilan.illisibles += 1;
        else if (resultat === 'en_erreur') bilan.en_erreur += 1;
        else if (resultat === 'ecrit_sans_ia') bilan.sans_ia += 1;
        else if (resultat === 'a_reessayer') bilan.a_reessayer += 1;
        else if (resultat === 'plafond') bilan.plafonds += 1;
        else if (resultat === 'trop_de_demandes' || resultat === 'refusee' || resultat === 'limite') {
          bilan.restants += 1;
          if (client && !arret) { arret = true; journal({ action: 'lecture_bl', statut: resultat === 'limite' ? 'ok' : 'erreur', code: resultat === 'refusee' ? `ia_refuse_${statut ?? 'cle'}` : resultat }); }
          if (resultat === 'limite') bilan.limite = true;
        } else bilan.passes += 1;
      } catch (e) {
        bilan.erreurs += 1;
        journal({ action: 'lecture_bl', statut: 'erreur', code: `bl:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` });
      }
    };
    // Un refus du service d'IA ou la limite arrêtent les appels payants ; les lectures sans IA continuent (elles ne coûtent rien).
    const place = async () => {
      while (suivant < bls.length && maintenant() - debut <= budgetMs) {
        const bl = bls[suivant++];
        if (arret) {
          const r = await (async () => { try { return await traiter(config, bl, null); } catch { return { resultat: 'erreur' }; } })();
          if (r.resultat === 'ecrit_sans_ia') bilan.sans_ia += 1; else bilan.restants += 1;
          continue;
        }
        await lireUn(bl);
      }
    };
    await Promise.all(Array.from({ length: Math.min(BL_EN_PARALLELE, bls.length) }, place));
    bilan.restants += bls.length - suivant;
    journal({ action: 'lecture_bl', statut: 'ok', ...bilan, dureeMs: maintenant() - debut });
    return bilan;
  }

  return { routine, traiter, reserver };
}

/** Une ligne du journal du serveur : liste blanche de champs, valeurs courtes (jamais un numéro, un nom ou un texte lu sur un BL ; jamais une clé). */
export function ligneDeJournalLectureBl(entree) {
  const ligne = { severity: entree?.statut === 'erreur' ? 'ERROR' : entree?.statut === 'alerte' ? 'WARNING' : 'INFO', message: typeof entree?.message === 'string' ? entree.message.slice(0, 60) : 'lecturebl' };
  for (const c of ['action', 'statut', 'code', 'motif', 'dureeMs', 'lus', 'illisibles', 'en_erreur', 'sans_ia', 'a_reessayer', 'passes', 'plafonds', 'erreurs', 'restants', 'limite', 'erreur']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}
