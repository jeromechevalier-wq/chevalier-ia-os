// Module Trésorerie : le SERVICE de la porte (route /action/<nom> de porte-base.js). Modèle : base/courrier-actions.js.
// PR 3 : `tresorerie_lire_tableau` (lecture seule). PR 4 : les lectures des fenêtres (société et factures à choisir, historique, lignes retirées, doublon) ici, et les ÉCRITURES dans
// base/tresorerie-ecritures.js (une action = une fonction de la base, UNE transaction ; liste fermée écrite nom par nom ci-dessous).
// Qui l'appelle : la porte, voie `navigateur` (écran, jeton Firebase vérifié) ; et, depuis M1 (24/12/2026), les outils de lecture de l'assistant (voies `assistant_claude` et `assistant_chatgpt`), pour QUATRE lectures
// seulement, qui rendent la réponse de base/tresorerie-assistant.js (salaires regroupés, colonnes fermées), jamais celle de l'écran. Toute autre voie (n8n, robots) est refusée ICI et par la porte, avant la base.
// Deux barrières : (1) le SERVEUR vérifie la PERSONNE (comptes_tresorerie ou comptes_jerome_seul, avant de lire la configuration) ; (2) la BASE vérifie le rôle, la voie ET sa propre liste
// (`tresorerie_acces_ouvert()`, dans la même transaction) : faux = refus, jamais un tableau vide (sinon une personne absente de la liste verrait « Aucune facture »).
// Les règles du tableau (quelle ligne dans quel onglet, états, étiquettes, boutons, totaux) sont dans base/tresorerie-onglets.js : ici, seulement le droit, la lecture et la traduction des pannes.
// Le journal du serveur ne reçoit JAMAIS un montant, un nom de société, un e-mail ni un numéro de facture : { action, statut, code, dureeMs }.
import { creerAccesBase, refusEssaiABlancImpossible } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { construireTableau, construireRecherche, MoisHorsPlage, moisValide, VUES, vueCanonique } from './tresorerie-onglets.js';
import { relireFicheExistante } from './crmsql-base.js';
import { ECRITURES as ECRITURES_DE_BASE, DemandeInvalide, uuid, uuidOuNull, texteOuNull as texteBorneOuNull } from './tresorerie-ecritures.js';
import { ECRITURES_REPRISE, LECTURES_REPRISE, ACTIONS_REPRISE } from './tresorerie-reprise-porte.js';
import { construirePrevision, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES, LIGNES_PREVISION_MAX } from './tresorerie-prevision.js';
import { ACTIONS_ASSISTANT_TRESORERIE, VOIES_ASSISTANT_TRESORERIE, SQL_ASSISTANT_INSTALLE, SQL_ENTRER_ASSISTANT, lecturesAssistant } from './tresorerie-assistant.js';
import { construireCourriel, enteteRubrique, libelleLigne, montantLigne, phrasesSolde, phraseDelegation, lignesSauvegarde } from './tresorerie-courriel-contenu.js';
import { PHRASE_ROTATION } from './tresorerie-sauvegarde-rotation.js';
import { fabriquerClasseurTresorerie, TYPE_XLSX } from './tresorerie-excel.js';
import { JOURS_MAX_HISTORIQUE, LIMITE_DEFAUT, LIMITE_MAX, LIGNES_MAX_HISTORIQUE, periodeValide, limiteValide, limiteEffective, curseurValide, FORME_CURSEUR_ORDRE, bornesParis } from './historique-commun.js';

export const PREFIXE_TRESORERIE = 'tresorerie_';
// La liste fermée, écrite nom par nom (un test la compare aux lectures et aux écritures).
export const ACTIONS_LECTURE_TRESORERIE = Object.freeze(['tresorerie_lire_tableau', 'tresorerie_lire_tous_les_mois', 'tresorerie_lire_fenetre', 'tresorerie_lire_historique', 'tresorerie_lire_retirees', 'tresorerie_chercher_doublon', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions', 'tresorerie_lire_prevision', 'tresorerie_exporter_excel', 'tresorerie_lire_copie', 'tresorerie_lire_courriel', 'tresorerie_apercu_courriel', 'tresorerie_reprise_apercu', 'tresorerie_reprise_lire', 'tresorerie_lire_doublons', 'tresorerie_lire_historique_global']);
export const ACTIONS_TRESORERIE = Object.freeze([
  'tresorerie_lire_tableau', 'tresorerie_lire_tous_les_mois', 'tresorerie_lire_fenetre', 'tresorerie_lire_historique', 'tresorerie_lire_retirees', 'tresorerie_chercher_doublon', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions', 'tresorerie_lire_prevision',
  'tresorerie_regler', 'tresorerie_remettre_a_payer', 'tresorerie_changer_date', 'tresorerie_decouper', 'tresorerie_redecouper_reste', 'tresorerie_marquer_urgent', 'tresorerie_corriger_ligne',
  'tresorerie_delegation', 'tresorerie_delegation_payee', 'tresorerie_retirer_ligne', 'tresorerie_remettre_ligne', 'tresorerie_defaire', 'tresorerie_ajouter_ligne',
  'tresorerie_creer_societe', 'tresorerie_modifier_societe', 'tresorerie_fusionner_societes', 'tresorerie_creer_repetition', 'tresorerie_modifier_repetition', 'tresorerie_arreter_repetition',
  'tresorerie_saisir_solde', 'tresorerie_exporter_excel', 'tresorerie_lire_copie',
  'tresorerie_lire_courriel', 'tresorerie_apercu_courriel',
  // T2 : les doublons possibles (bandeau du tableau) : une lecture et deux écritures (migration 101).
  'tresorerie_lire_doublons', 'tresorerie_relier', 'tresorerie_pas_doublon',
  // « Reporter le paiement ici » (migration 200) : la même facture sur deux lignes, dont celle en trop est payée.
  'tresorerie_reporter_paiement',
  // H1 (17/12/2026) : l'écran « Historique » (tout ce qui a été changé sur une période), lecture seule.
  'tresorerie_lire_historique_global',
  // D2a : « Ajouter un décaissement / un encaissement » (nouveau modèle de T1, une seule porte).
  'tresorerie_ajouter_mouvement',
  // PR 10 : la reprise du classeur (réservée à la personne qui administre l'espace : voir ACTIONS_REPRISE).
  ...ACTIONS_REPRISE,
]);
/** PR 8 : les causes d'échec d'une copie de nuit (liste FERMÉE, la même que la contrainte de la base, migration 085) ; l'écran écrit lui-même la phrase de chaque code. Jamais un texte libre. */
export const CODES_ECHEC_COPIE = Object.freeze(['acces_refuse', 'dossier_introuvable', 'espace_plein', 'connexion', 'fichier_refuse', 'autre']);
export const VOIES_TRESORERIE = Object.freeze(['navigateur']);
export const LIGNES_MAX = 20_000;
/** Le fichier Excel rendu par la porte : 12 Mo au plus (jamais une réponse que le navigateur ne saurait pas porter). */
export const OCTETS_EXCEL_MAX = 12 * 1024 * 1024;
/** Les lignes placées dans les onglets (toutes les années) : au-delà, la porte refuse (message « fichier trop gros ») plutôt que de fabriquer un fichier énorme. */
export const LIGNES_EXCEL_MAX = 60_000;

export const MESSAGES_TRESORERIE = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  tresorerie_droit_refuse: 'Cet écran est réservé aux personnes autorisées.',
  porte_non_branchee: 'La base n\'est pas encore branchée.',
  demande_invalide: 'Demande invalide.',
  note_trop_longue: 'La note est trop longue : raccourcis-la.',
  confirmation_obligatoire: 'La phrase de confirmation n\'est pas la bonne : recopie-la exactement.',
  action_inconnue: 'Action inconnue.',
  trop_de_lignes: 'Le tableau est trop gros pour s\'afficher en entier.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  non_installe: 'La trésorerie n\'est pas encore installée dans la base de cette maison.',
  assistant_pas_installe: 'La lecture par l\'assistant n\'est pas encore installée dans la base de cette maison.',
  erreur_base: 'La base a un souci, réessaie dans un instant.',
  conflit: 'Cette société existe déjà.',
  conflit_autre: 'Cet enregistrement existe déjà : recharge la page.',
  sauvegarde_pas_installee: 'La sauvegarde complète n\'est pas encore installée sur la base : le bouton « Excel » du tableau marche toujours.',
});

// Les refus de la base (code `detail` des fonctions de la PR 1) : statut et phrase en français simple, jamais le texte de `pg` (qui peut citer une valeur).
export const REFUS_BASE = Object.freeze({
  acces_refuse: [403, 'Cet écran est réservé aux personnes autorisées.'],
  societe_introuvable: [404, 'Cette société est introuvable : recharge la page.'],
  ligne_introuvable: [404, 'Cette ligne est introuvable : recharge la page.'],
  echeance_introuvable: [404, 'Cette facture est introuvable : recharge la page.'],
  facture_introuvable: [404, 'Cette facture est introuvable : recharge la page.'],
  fournisseur_introuvable: [404, 'Ce fournisseur est introuvable.'],
  repetition_introuvable: [404, 'Cette dépense récurrente est introuvable.'],
  repetition_arretee: [409, 'Cette dépense ne revient plus : crées-en une nouvelle.'],
  fusion_impossible: [400, 'Choisis deux sociétés différentes.'],
  echeance_remplacee: [409, 'Cette échéance a changé entre-temps : recharge la page.'],
  ligne_retiree: [409, 'Cette ligne est retirée : remets-la d\'abord.'],
  defaire_impossible: [409, 'Ce changement ne peut pas être défait.'],
  delegation_active: [409, 'Impossible : cette facture est déjà payée ou en délégation.'],
  pas_en_delegation: [409, 'Cette facture n\'est pas payée par le client.'],
  societe_existe: [409, 'Cette société existe déjà.'],
  fournisseur_pris: [409, 'Ce fournisseur est déjà relié à une autre société.'],
  repetition_existe: [409, 'Cette ligne fait déjà partie d\'une dépense récurrente.'],
  plusieurs_parts: [409, 'Cette facture a plusieurs parts : change la date de chaque part.'],
  champ_achats: [409, 'Ce champ se corrige dans les Achats.'],
  champ_inconnu: [400, 'Rien à corriger.'],
  note_trop_longue: [400, 'La note est trop longue : raccourcis-la.'],
  copie_limite: [429, 'Trop de remises du fichier aujourd’hui.'],   // PR 8 : la borne de remises par jour
  copie_invalide: [400, 'Résultat de copie invalide.'],   // PR 8 : la copie de nuit (service du robot, tresorerie-copie.js)
  date_lue_figee: [409, 'La date lue sur la facture ne se remplace pas : la nouvelle date s\'écrit à côté.'],
  raison_obligatoire: [400, 'Dis pourquoi tu retires cette ligne.'],
  montant_invalide: [400, 'Le montant doit être un nombre positif.'],
  nom_obligatoire: [400, 'Donne un nom à la société.'],
  sens_invalide: [400, 'Dis si c\'est un client ou un fournisseur.'],
  famille_invalide: [400, 'Famille inconnue.'],
  moyen_invalide: [400, 'Moyen de paiement inconnu.'],
  date_obligatoire: [400, 'Donne une date.'],
  parts_invalides: [400, 'Les parts ne sont pas valides : une date réelle et un montant positif pour chacune.'],
  periodicite_invalide: [400, 'Périodicité inconnue.'],
  jour_invalide: [400, 'Le jour va de 1 à 31.'],
  confirmation_obligatoire: [400, 'La phrase de confirmation n\'est pas la bonne : recopie-la exactement.'],
  reprise_invalide: [400, 'Le fichier de reprise n\'est pas valide : refais-le avec le programme de lecture du classeur.'],
  reprise_totaux: [400, 'Les totaux du fichier de reprise ne sont pas ceux de ses lignes : refais-le.'],
  reprise_introuvable: [404, 'Cette reprise est introuvable : recharge la page.'],
  // T2 (migration 101) : « C'est la même (relier) » et « Ce sont deux factures ».
  meme_ligne: [400, 'Choisis deux lignes différentes.'],
  relier_pas_achats: [409, 'La première ligne doit être une facture reçue par les Achats : recharge la page.'],
  relier_autre_invalide: [409, 'La seconde ligne doit être une ligne saisie, une dépense récurrente ou une ligne reprise du classeur.'],
  relier_autre_societe: [409, 'Ces deux lignes ne sont pas de la même société : on ne les relie pas.'],
  relier_deja_engagee: [409, 'La facture des Achats a déjà un paiement noté : la liaison est refusée. Retire à la main la ligne en trop.'],
  relier_montant_non_lu: [409, 'La facture n\'a pas pu être lue : complète-la dans les Achats, puis relie.'],
  relier_sans_echeance: [409, 'La ligne saisie n\'a aucune part à reprendre : la liaison est refusée.'],
  relier_parts_invalides: [409, 'Les parts de la ligne saisie ne peuvent pas être recopiées : corrige-les (un montant pour chaque part), puis relie.'],
  paire_invalide: [409, 'Une paire est faite d\'une facture reçue par les Achats et d\'une autre ligne : recharge la page.'],
  // 200 : « Reporter le paiement ici » ; rien n'est écrit quand c'est refusé.
  reporter_pas_achats: [409, 'Report impossible : les deux lignes doivent venir des Achats. Rien n\'a changé.'],
  reporter_pas_meme_facture: [409, 'Report impossible : ces deux lignes ne sont plus reconnues comme la même facture. Rien n\'a changé.'],
  reporter_rien_a_reporter: [409, 'Report impossible : la ligne en trop n\'a plus de paiement. Rien n\'a changé.'],
  reporter_deja_engagee: [409, 'Report impossible : cette ligne a déjà un paiement. Rien n\'a changé.'],
  reporter_parts_invalides: [409, 'Report impossible : les parts ne peuvent pas être recopiées. Rien n\'a changé.'],
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_TRESORERIE[code]);
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);


// Les requêtes (valeurs jamais mises dans le texte ; colonnes NOMMÉES, jamais `*`). Dates et montants lus en TEXTE : jamais un objet Date (décalage d'un jour selon le fuseau),
// jamais un nombre à virgule (les montants deviennent des centimes entiers ci-dessous).
export const SQL_ACCES = 'select public.tresorerie_acces_ouvert() as ouvert';
export const SQL_AUJOURDHUI = 'select public.tresorerie_aujourdhui()::text as aujourdhui';
export const SQL_ECHEANCES = 'select echeance_id::text as echeance_id, ligne_id::text as ligne_id, societe_id::text as societe_id, origine, nom, sens, famille, numero, '
  + 'date_piece::text as date_piece, montant_signe::text as montant_signe, avoir, date_lue::text as date_lue, date_saisie::text as date_saisie, date_echeance::text as date_echeance, '
  + 'regle_le::text as regle_le, moyen, delegation, delegation_payee_le::text as delegation_payee_le, urgent, a_confirmer, rang::int as rang, nb_parts::int as nb_parts '
  + `from public.tresorerie_v_echeances limit ${LIGNES_MAX + 1}`;

// 199 : les factures payées dont les Achats disent autre chose aujourd'hui (vue des écarts). Absente (migration pas installée, ou retour arrière) : aucune alerte, aucune erreur.
export const SQL_ECARTS_INSTALLES = "select to_regclass('public.tresorerie_v_ecarts_payes') is not null as installee";
export const SQL_ECARTS_PAYES = 'select ligne_id::text as ligne_id, nb_parts::int as nb_parts, montant_paye::text as montant_paye, total_ligne::text as total_ligne, '
  + 'montant_facture::text as montant_facture, ecart::text as ecart, sens_change from public.tresorerie_v_ecarts_payes';
/** Les lignes de la vue des écarts, lues dans la MÊME transaction que les échéances. */
export async function lireEcartsPayes(cx) {
  if ((await cx.interroger(SQL_ECARTS_INSTALLES)).rows[0]?.installee !== true) return [];
  return (await cx.interroger(SQL_ECARTS_PAYES)).rows;
}
/** ligne_id → { paye, total, facture, ecart, parts, sens_change } (centimes entiers ; `facture` nul = la facture n'a plus de montant). */
export function ecartsParLigne(rows) {
  return new Map((rows ?? []).filter((r) => typeof r?.ligne_id === 'string').map((r) => [r.ligne_id, {
    paye: enCentimes(r.montant_paye), total: enCentimes(r.total_ligne), facture: enCentimes(r.montant_facture), ecart: enCentimes(r.ecart), parts: Number(r.nb_parts) || 1, sens_change: r.sens_change === true,
  }]));
}

// 200 : la même facture sur deux lignes, dont celle en trop est payée. « Installée » = la vue ET le droit d'exécuter le geste (après 200-revenir : plus d'alerte ni de bouton, aucune erreur).
export const SQL_MEME_PAYEE_INSTALLEE = "select (to_regclass('public.tresorerie_v_meme_payee') is not null "
  + "and coalesce(has_function_privilege('porte', to_regprocedure('public.tresorerie_reporter_paiement(uuid,uuid)'), 'execute'), false)) as installee";
export const SQL_MEME_PAYEE = 'select ligne_gardee_id::text as ligne_gardee_id, ligne_payee_id::text as ligne_payee_id, payee_le::text as payee_le, deux_payees, report_possible, '
  + 'gardee_echeance::text as gardee_echeance, payee_montant::text as payee_montant, payee_moyen from public.tresorerie_v_meme_payee';
/** Les couples, lus dans la MÊME transaction que les échéances. */
export async function lireMemePayee(cx) {
  if ((await cx.interroger(SQL_MEME_PAYEE_INSTALLEE)).rows[0]?.installee !== true) return [];
  return (await cx.interroger(SQL_MEME_PAYEE)).rows;
}
/** ligne_id → { role, autre_ligne_id, payee_le, deux_payees, report_possible, echeance_gardee, montant (centimes), moyen }, des deux côtés du couple. */
export function memePayeeParLigne(rows) {
  const par = new Map();
  for (const r of rows ?? []) {
    if (typeof r?.ligne_gardee_id !== 'string' || typeof r?.ligne_payee_id !== 'string') continue;
    const commun = { payee_le: texteOuNull(r.payee_le), deux_payees: r.deux_payees === true, report_possible: r.report_possible === true, echeance_gardee: texteOuNull(r.gardee_echeance), montant: enCentimes(r.payee_montant), moyen: texteOuNull(r.payee_moyen) };
    par.set(r.ligne_gardee_id, { role: 'gardee', autre_ligne_id: r.ligne_payee_id, ...commun });
    par.set(r.ligne_payee_id, { role: 'payee', autre_ligne_id: r.ligne_gardee_id, ...commun });
  }
  return par;
}

// 252 : la « Note » d'une ligne est lue À PART (la vue des échéances ne change pas), dans la MÊME transaction. Colonne absente (migration pas installée) : aucune note, aucune erreur.
export const SQL_NOTES_INSTALLEES = "select exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.tresorerie_lignes') and a.attname = 'note' and not a.attisdropped) as installee";
export const SQL_NOTES = 'select id::text as ligne_id, note from public.tresorerie_lignes where note is not null';
export async function lireNotes(cx) {
  if ((await cx.interroger(SQL_NOTES_INSTALLEES)).rows[0]?.installee !== true) return [];
  return (await cx.interroger(SQL_NOTES)).rows;
}
/** Les lignes brutes, chacune recollée à la note de sa ligne (les parts d'une ligne découpée montrent la même). */
export function avecNotes(rows, notes) {
  const parLigne = new Map((notes ?? []).map((r) => [r.ligne_id, r.note]));
  return rows.map((r) => (parLigne.has(r?.ligne_id) ? { ...r, note: parLigne.get(r.ligne_id) } : r));
}

/** Les lignes brutes, chacune avec l'écart de sa ligne s'il y en a un (seules les échéances PAYÉES l'affichent) et son couple « même facture » s'il y en a un. */
function lignesAvecEcarts(rows, ecarts, memes) {
  const parLigne = ecartsParLigne(ecarts);
  const couples = memePayeeParLigne(memes);
  return rows.map(ligneBrute).map((l) => (parLigne.has(l.ligne_id) || couples.has(l.ligne_id)
    ? { ...l, ...(parLigne.has(l.ligne_id) ? { ecart_paye: parLigne.get(l.ligne_id) } : {}), ...(couples.has(l.ligne_id) ? { meme_payee: couples.get(l.ligne_id) } : {}) } : l));
}

/** « 123.45 » (texte de la base) → 12345 (centimes entiers), sans aucun calcul en virgule flottante. Autre forme = null (la ligne reste, sans montant). */
export function enCentimes(texte) {
  if (typeof texte !== 'string') return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(texte.trim());
  if (!m) return null;
  const decimales = (m[3] ?? '').padEnd(3, '0');
  let centimes = BigInt(m[2]) * 100n + BigInt(decimales.slice(0, 2));
  if (decimales[2] >= '5') centimes += 1n;
  const n = Number(centimes);
  if (!Number.isSafeInteger(n)) return null;
  return m[1] === '-' && n !== 0 ? -n : n;
}

const texteOuNull = (v) => (typeof v === 'string' && v !== '' ? v : null);
/** Une ligne de la vue → la forme que lisent les règles (dates en texte, montant en centimes). */
export function ligneBrute(r) {
  return {
    echeance_id: r.echeance_id, ligne_id: r.ligne_id, societe_id: texteOuNull(r.societe_id), origine: texteOuNull(r.origine), nom: texteOuNull(r.nom), sens: r.sens ?? null, famille: r.famille ?? 'normal',
    numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant_signe: enCentimes(r.montant_signe), avoir: r.avoir === true,
    date_lue: texteOuNull(r.date_lue), date_saisie: texteOuNull(r.date_saisie), date_echeance: texteOuNull(r.date_echeance),
    regle_le: texteOuNull(r.regle_le), moyen: texteOuNull(r.moyen), delegation: r.delegation === true, delegation_payee_le: texteOuNull(r.delegation_payee_le),
    urgent: r.urgent === true, a_confirmer: r.a_confirmer === true, rang: Number(r.rang) || 1, nb_parts: Number(r.nb_parts) || 1, note: texteOuNull(r.note),
  };
}

/** Les pannes et les refus de la base, traduits (jamais le texte de `pg`, qui peut citer une valeur). */
export function traduireErreurTresorerie(e, traduireAction = null) {
  if (e instanceof ErreurPorte) return e;
  const propre = typeof traduireAction === 'function' ? traduireAction(e) : null;   // D2a : les phrases propres à l'action d'abord (REFUS_MOUVEMENT, refus des fiches)
  if (propre) return propre;
  if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    const connu = Object.hasOwn(REFUS_BASE, detail) ? REFUS_BASE[detail] : null;
    if (connu) return new ErreurPorte(connu[0], detail === 'acces_refuse' ? 'tresorerie_droit_refuse' : detail, connu[1]);
    return refus(500, 'erreur_base');
  }
  if (code === '23505') return refus(409, typeof e.constraint === 'string' && e.constraint.includes('societe') ? 'conflit' : 'conflit_autre');   // deux enregistrements qui se croisent (même société créée deux fois)
  if (code === '22P02' || code === '22007' || code === '22008' || code === '22003' || code === '22023' || code === '23502' || code === '23503' || code === '23514') return refus(400, 'demande_invalide');
  if (code === '42P01' || code === '42883') return refus(503, 'non_installe');   // table, vue ou fonction absente : la migration n'est pas installée
  if (code === '42501') return refus(403, 'tresorerie_droit_refuse');
  return refus(500, 'erreur_base');
}

// ————— Les lectures des fenêtres (PR 4) : colonnes NOMMÉES, dates et montants en TEXTE, centimes entiers rendus ; aucun mot d'écriture dans ce fichier —————
const LIMITE_FENETRE = 20_000;
export const SQL_SOCIETES = 'select id::text as id, nom, sens, famille, salaires from public.tresorerie_societes where archive_le is null order by lower(nom) limit 5001';
export const SQL_FENETRE_ECHEANCES = 'select echeance_id::text as echeance_id, ligne_id::text as ligne_id, societe_id::text as societe_id, origine, nom, sens, famille, salaires, numero, '
  + 'date_piece::text as date_piece, montant::text as montant, montant_piece::text as montant_piece, montant_signe::text as montant_signe, avoir, date_lue::text as date_lue, '
  + 'date_saisie::text as date_saisie, date_echeance::text as date_echeance, regle_le::text as regle_le, moyen, delegation, delegation_payee_le::text as delegation_payee_le, '
  + 'urgent, a_confirmer, rang::int as rang, nb_parts::int as nb_parts, sans_montant, est_solde '
  + `from public.tresorerie_v_echeances where not est_solde or echeance_id = $1::uuid limit ${LIMITE_FENETRE + 1}`;
export const SQL_HISTORIQUE = 'select id::text as id, ordre::text as ordre, action, qui, par_ou, to_char(quand at time zone \'Europe/Paris\', \'YYYY-MM-DD HH24:MI\') as quand, avant, apres, annule_id::text as annule_id, '
  + 'echeance_id::text as echeance_id from public.tresorerie_historique h where h.ligne_id = $1::uuid order by h.ordre desc limit 201';
// D2a : le sens se lit sur la ligne d'abord (nouveau modèle, migration 122), sinon comme avant. Le nom : la société, le fournisseur de la facture, puis la fiche en face (MÊME ordre que la vue de T1).
const SENS_RETIREE = "coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end)";
const NOM_EN_FACE = 'coalesce(s.nom, f.fournisseur, fo.nom, pe.nom, og.nom)';
/**
 * D2c : le TYPE de la fiche en face de chaque ligne de la fenêtre ($1 uuid[], une seule lecture). Le type = l'étiquette protégée ACTIVE de la personne ou de l'organisation ; un fournisseur
 * des Achats est un fournisseur ; une ligne de l'ancien modèle (société) n'a pas de type. La vue (SQL_FENETRE_ECHEANCES) ne change pas : le type vient de cette lecture, dans la MÊME transaction.
 */
export const SQL_TYPES_DES_LIGNES = 'select l.id::text as ligne_id, (l.sens is null) as ancien_modele, t.code, t.nom, t.couleur from public.tresorerie_lignes l'
  + ' left join lateral (select e.code, e.nom, e.couleur from ('
  + 'select pe.etiquette_id from public.crmsql_personnes_etiquettes pe where pe.espace_id = public.espace_obligatoire() and pe.personne_id = l.personne_id and pe.actif'
  + ' union all select oe.etiquette_id from public.crmsql_organisations_etiquettes oe where oe.espace_id = public.espace_obligatoire() and oe.organisation_id = l.organisation_id and oe.actif'
  + " union all select e2.id from public.crmsql_etiquettes e2 where e2.espace_id = public.espace_obligatoire() and e2.code = 'fournisseur' and l.fournisseur_id is not null"
  + ') x join public.crmsql_etiquettes e on e.espace_id = public.espace_obligatoire() and e.id = x.etiquette_id and e.archive_le is null and e.code is not null limit 1) t on true'
  + ' where l.id = any($1::uuid[])';
/** Le type rendu d'une ligne de la fenêtre : { type: {code, nom, couleur} | null, type_raison: null | 'ancien_modele' | 'sans_type' }. */
export function typeDeLigne(r) {
  if (r && typeof r.code === 'string') return { type: { code: r.code, nom: r.nom, couleur: r.couleur ?? null }, type_raison: null };
  return { type: null, type_raison: r?.ancien_modele === true ? 'ancien_modele' : 'sans_type' };
}
const JOINTURES_EN_FACE = 'left join public.fournisseurs fo on fo.espace_id = l.espace_id and fo.id = l.fournisseur_id left join public.crmsql_personnes pe on pe.espace_id = l.espace_id and pe.id = l.personne_id '
  + 'left join public.crmsql_organisations og on og.espace_id = l.espace_id and og.id = l.organisation_id ';
const AVOIR_RETIREE = "case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end";
// Le signe (+1 : on reçoit, -1 : on paie) est calculé ICI : un client reçoit, un avoir inverse.
export const SQL_RETIREES = `select l.id::text as ligne_id, ${NOM_EN_FACE} as nom, ${SENS_RETIREE} as sens, coalesce(l.numero, f.numero) as numero, `
  + 'coalesce(l.date_piece, f.date_facture)::text as date_piece, coalesce(l.montant_ttc, f.montant_ttc)::text as montant, '
  + `${AVOIR_RETIREE} as avoir, (case when ${SENS_RETIREE} = 'client' then 1 else -1 end) * (case when ${AVOIR_RETIREE} then -1 else 1 end) as signe, l.origine, l.commentaire_retrait, l.retrait_auto, l.archive_le::text as retiree_le `
  + `from public.tresorerie_lignes l left join public.tresorerie_societes s on s.id = l.societe_id left join public.factures f on f.id = l.facture_id ${JOINTURES_EN_FACE}`
  + 'where l.archive_le is not null order by l.archive_le desc limit 501';
export const SQL_DOUBLON = 'select distinct on (e.ligne_id) e.ligne_id::text as ligne_id, e.nom, e.numero, e.date_piece::text as date_piece, e.montant_piece::text as montant, e.origine, '
  + 'coalesce(e.date_echeance, e.regle_le)::text as repere from public.tresorerie_v_echeances e '
  + 'where lower(btrim(e.numero)) = lower(btrim($3::text)) and (e.societe_id = $1::uuid or ($2::text is not null and public.tresorerie_nom_simple(e.nom) = public.tresorerie_nom_simple($2::text))) '
  + 'order by e.ligne_id, e.rang limit 5';
// ————— T2 : les DOUBLONS POSSIBLES (facture reçue par les Achats A, ligne saisie, reprise ou qui revient B) —————
/** « Montant proche » : 10 % d'écart au plus, écrit à UN seul endroit et passé en paramètre (calcul en numeric dans la base, jamais en virgule flottante). */
export const ECART_DOUBLON = 0.10;
/** Le bandeau dit « 200 et plus » au-delà : la requête lit une paire de plus que la borne. */
export const DOUBLONS_MAX = 200;
/** La migration 101 est-elle en place ? (la table des paires, la règle « même société » ET « relier » ouvert à la porte : après 101-revenir, plus de bandeau). Sinon la lecture répond
 * `{ ok: true, installee: false, paires: [] }` : l'écran n'affiche aucun bandeau (pas une panne). `has_function_privilege` sur un oid absent rend NULL (jamais une erreur). */
export const SQL_DOUBLONS_INSTALLES = "select (to_regclass('public.tresorerie_pas_doublons') is not null and to_regprocedure('public.tresorerie_meme_societe(uuid,uuid)') is not null "
  + "and coalesce(has_function_privilege('porte', to_regprocedure('public.tresorerie_relier(uuid,uuid)'), 'execute'), false)) as installee";
// Une ligne par paire (A, B). A : ligne des Achats non retirée (numéro, date et montant lus dans les Achats). B : ligne non retirée d'origine saisie, reprise ou repetition, sans facture.
// Même société (tresorerie_meme_societe, la règle de la base écrite une fois). Paire absente des « deux factures ». Puis :
//  - « numero » : les deux numéros non vides et égaux (comme SQL_DOUBLON : sans la casse ni les espaces autour) ;
//  - « mois » : A ou B sans numéro, OU B ligne qui revient (elle recopie souvent un ancien numéro) ; deux montants à zéro ne sont jamais « proches » ; même mois entre la date de la facture A et (la date de pièce de B OU la date d'une échéance active de B) ; montants à $1 près
//    (|A - B| <= $1 × le plus grand). A sans date ou sans montant lus : n'entre que par le numéro.
// Pour chaque ligne : « echeance » = la plus proche date des parts actives non payées (sinon la dernière date de paiement) ; « payee » = toutes les parts actives réglées.
const ETAT_ECHEANCES = '(select min(coalesce(e.date_saisie, e.date_lue)) filter (where e.regle_le is null) as prochaine, max(e.regle_le) as dernier, '
  + 'coalesce(bool_and(e.regle_le is not null), false) as payee from public.tresorerie_echeances e where e.ligne_id = x.id and e.remplacee_le is null)';
const NUMERO_VIDE = (col) => `coalesce(btrim(${col}), '') = ''`;
export const SQL_DOUBLONS_POSSIBLES = 'with a as (select l.id, f.fournisseur as nom, f.numero, f.date_facture as date_piece, f.montant_ttc as montant, l.origine '
  + "from public.tresorerie_lignes l join public.factures f on f.id = l.facture_id where l.origine = 'achats' and l.archive_le is null), "
  + 'b as (select l.id, s.nom, l.numero, l.date_piece, l.montant_ttc as montant, l.origine from public.tresorerie_lignes l join public.tresorerie_societes s on s.id = l.societe_id '
  + "where l.origine in ('saisie', 'reprise', 'repetition') and l.facture_id is null and l.archive_le is null), "
  + 'p as (select a.id as a_id, b.id as b_id, '
  + `(not ${NUMERO_VIDE('a.numero')} and not ${NUMERO_VIDE('b.numero')} and lower(btrim(a.numero)) = lower(btrim(b.numero))) as meme_numero `
  + 'from a join b on true where '
  + `((not ${NUMERO_VIDE('a.numero')} and not ${NUMERO_VIDE('b.numero')} and lower(btrim(a.numero)) = lower(btrim(b.numero))) `
  + `or ((${NUMERO_VIDE('a.numero')} or ${NUMERO_VIDE('b.numero')} or b.origine = 'repetition') and a.date_piece is not null and a.montant is not null and b.montant is not null `
  + 'and greatest(abs(a.montant), abs(b.montant)) > 0 '
  + "and (date_trunc('month', b.date_piece) = date_trunc('month', a.date_piece) or exists (select 1 from public.tresorerie_echeances e where e.ligne_id = b.id and e.remplacee_le is null "
  + "and date_trunc('month', coalesce(e.date_saisie, e.date_lue)) = date_trunc('month', a.date_piece))) "
  + 'and abs(abs(a.montant) - abs(b.montant)) <= $1::numeric * greatest(abs(a.montant), abs(b.montant)))) '
  + 'and public.tresorerie_meme_societe(a.id, b.id) '
  + 'and not exists (select 1 from public.tresorerie_pas_doublons d where d.ligne_a = least(a.id, b.id) and d.ligne_b = greatest(a.id, b.id))) '
  + "select p.a_id::text as a_id, a.nom as a_nom, a.numero as a_numero, a.date_piece::text as a_date_piece, a.montant::text as a_montant, a.origine as a_origine, "
  + "ea.prochaine::text as a_prochaine, ea.dernier::text as a_dernier, ea.payee as a_payee, "
  + "p.b_id::text as b_id, b.nom as b_nom, b.numero as b_numero, b.date_piece::text as b_date_piece, b.montant::text as b_montant, b.origine as b_origine, "
  + "eb.prochaine::text as b_prochaine, eb.dernier::text as b_dernier, eb.payee as b_payee, case when p.meme_numero then 'numero' else 'mois' end as raison "
  + 'from p join a on a.id = p.a_id join b on b.id = p.b_id '
  + `cross join lateral ${ETAT_ECHEANCES.replace('x.id', 'p.a_id')} ea cross join lateral ${ETAT_ECHEANCES.replace('x.id', 'p.b_id')} eb `
  + `order by a.date_piece desc nulls last, p.a_id, p.b_id limit ${DOUBLONS_MAX + 1}`;
const coteDeDoublon = (r, x) => ({
  ligne_id: r[`${x}_id`], nom: texteOuNull(r[`${x}_nom`]), numero: texteOuNull(r[`${x}_numero`]), date_piece: texteOuNull(r[`${x}_date_piece`]), montant: enCentimes(r[`${x}_montant`]),
  origine: texteOuNull(r[`${x}_origine`]), echeance: texteOuNull(r[`${x}_prochaine`]) ?? texteOuNull(r[`${x}_dernier`]), payee: r[`${x}_payee`] === true,
});
/** Une paire lue → { achats, autre, raison } (montants en centimes entiers, dates en texte). */
export const paireDeDoublon = (r) => ({ achats: coteDeDoublon(r, 'a'), autre: coteDeDoublon(r, 'b'), raison: r.raison === 'numero' ? 'numero' : 'mois' });

/** Les 8 gestes qu'on peut défaire : la MÊME liste que `tresorerie_defaire` (migration 083, verrouillée par tests/tresorerie-historique-global-porte.test.js, H1-5). */
export const ACTIONS_DEFAISABLES = Object.freeze(['changer_date', 'regler', 'remettre_a_payer', 'urgent', 'delegation', 'corriger', 'retirer', 'remettre']);
/** Les entrées qui ne comptent pas comme « un changement plus récent » (083 puis 199 : `x.action not in ('defaire', 'date_lue', 'figer_montant')`) : un « défaire », la date lue et le montant payé notés par la base. */
export const ACTIONS_SANS_EFFET_SUR_DEFAIRE = Object.freeze(['defaire', 'date_lue', 'figer_montant']);
/**
 * La règle « défaisable », écrite UNE fois (la même que la base, migration 083, qui la revérifie au clic). `rows` : TOUTES les entrées d'UNE ligne, du plus récent au plus ancien
 * (champs `id, action, annule_id`). Rend une Map id → { defait, defaisable } : défait = une entrée de la ligne l'annule ; défaisable = c'est le dernier changement qui n'est ni un « défaire »,
 * ni une date lue, ni un montant noté par la routine, ni déjà défait, ET son action est une des 8.
 */
export function etatsDefaire(rows) {
  const liste = Array.isArray(rows) ? rows : [];
  const annulees = new Set(liste.map((r) => r.annule_id).filter(Boolean));
  const dernier = liste.find((r) => !ACTIONS_SANS_EFFET_SUR_DEFAIRE.includes(r.action) && !annulees.has(r.id));
  // H2 (constat F2 de la relecture Fable de H1) : si l'entrée n'est pas la dernière, le changement plus récent se défait-il d'ici (`dernierSeDefait`) ou non ? La bulle n'est pas la même.
  const dernierSeDefait = dernier !== undefined && ACTIONS_DEFAISABLES.includes(dernier.action);
  const etats = new Map();
  for (const r of liste) etats.set(r.id, { defait: annulees.has(r.id), defaisable: dernier?.id === r.id && ACTIONS_DEFAISABLES.includes(r.action), dernierSeDefait });
  return etats;
}
const collateurFr = new Intl.Collator('fr', { sensitivity: 'base' });

/** Une échéance de la vue pour la fenêtre : dates en texte, montants en centimes entiers. */
export function echeanceDeFenetre(r) {
  return {
    echeance_id: r.echeance_id, ligne_id: r.ligne_id, societe_id: texteOuNull(r.societe_id), origine: texteOuNull(r.origine), nom: texteOuNull(r.nom), sens: r.sens ?? null, famille: r.famille ?? 'normal', salaires: r.salaires === true,
    numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant: enCentimes(r.montant), montant_piece: enCentimes(r.montant_piece), montant_signe: enCentimes(r.montant_signe), avoir: r.avoir === true,
    date_lue: texteOuNull(r.date_lue), date_saisie: texteOuNull(r.date_saisie), date_echeance: texteOuNull(r.date_echeance), regle_le: texteOuNull(r.regle_le), moyen: texteOuNull(r.moyen),
    delegation: r.delegation === true, delegation_payee_le: texteOuNull(r.delegation_payee_le), urgent: r.urgent === true, a_confirmer: r.a_confirmer === true,
    rang: Number(r.rang) || 1, nb_parts: Number(r.nb_parts) || 1, sans_montant: r.sans_montant === true, solde: r.est_solde === true, note: texteOuNull(r.note),
  };
}

/** Quel changement de l'historique peut être défait : le DERNIER qui n'est ni un « défaire » ni déjà défait, s'il est d'une action défaisable (même règle que la base, qui la revérifie). `entrees` : du plus récent au plus ancien. */
export function entreesDeHistorique(rows) {
  const etats = etatsDefaire(rows);   // H1 : la règle est écrite une fois (etatsDefaire) ; la réponse de la fenêtre ne change pas d'un octet
  return rows.map((r) => ({
    id: r.id, action: r.action, qui: r.qui, par_ou: r.par_ou ?? null, quand: r.quand, avant: r.avant ?? null, apres: r.apres ?? null, defait: etats.get(r.id).defait,
    defaisable: etats.get(r.id).defaisable,
  }));
}

// ————— H1 (17/12/2026) : l'écran « Historique » de la Trésorerie (tout ce qui a été changé sur une période, toutes lignes confondues). Lecture seule, DEUX lectures simples :
// (1) les entrées de la période, filtrées par jour (heure de Paris), une page à la fois (curseur = `ordre`) ; (2) TOUTES les entrées des lignes de la page, pour dire « défaisable » sur
// tout l'historique de chaque ligne (jamais sur la seule page : une entrée d'hier peut avoir un changement plus récent aujourd'hui).
// H2 (18/12/2026) : la période passe à 92 jours (décision 12), les règles communes vivent dans historique-commun.js (partagées avec la porte des Achats).
export const HISTORIQUE_GLOBAL = Object.freeze({ limiteDefaut: LIMITE_DEFAUT, limiteMax: LIMITE_MAX, joursMax: JOURS_MAX_HISTORIQUE, lignesMax: LIGNES_MAX_HISTORIQUE });
const SIGNE_HISTORIQUE = `case when h.ligne_id is null then 1 else (case when ${SENS_RETIREE} = 'client' then 1 else -1 end) * (case when ${AVOIR_RETIREE} then -1 else 1 end) end`;
// Relecture Opus du 17/12 : la PAGE est choisie d'abord dans la seule table de l'historique (filtre par jour, curseur, ordre, limite), PUIS les jointures (dont la vue `factures`) ne
// portent que sur ces 201 lignes au plus. H2 : le filtre par jour est écrit en bornes (indexable, historique-commun.js `bornesParis`) ; les index sont dans la migration 124 (le code marche sans elle).
export const SQL_HISTORIQUE_GLOBAL = 'with page as (select h.id, h.ordre, h.action, h.qui, h.par_ou, h.quand, h.avant, h.apres, h.annule_id, h.ligne_id, h.echeance_id, h.societe_id, h.solde_id, h.repetition_id '
  + 'from public.tresorerie_historique h '
  + `where ${bornesParis('h.quand')} and ($3::bigint is null or h.ordre < $3::bigint) `
  + 'order by h.ordre desc limit ($4::int + 1)) '
  + 'select h.id::text as id, h.ordre::text as ordre, h.action, h.qui, h.par_ou, to_char(h.quand at time zone \'Europe/Paris\', \'YYYY-MM-DD HH24:MI\') as quand, '
  + 'h.avant, h.apres, h.annule_id::text as annule_id, h.ligne_id::text as ligne_id, h.echeance_id::text as echeance_id, h.societe_id::text as societe_id, h.solde_id::text as solde_id, '
  + `h.repetition_id::text as repetition_id, ${NOM_EN_FACE} as societe, coalesce(l.numero, f.numero) as numero, coalesce(l.montant_ttc, f.montant_ttc, o.montant)::text as montant, `
  + `${SIGNE_HISTORIQUE} as signe, l.origine, l.archive_le is not null as retiree, a.action as defait_action, a.avant as defait_avant, a.apres as defait_apres, `
  + '(select e.id::text from public.tresorerie_echeances e where e.ligne_id = l.id and e.remplacee_le is null order by coalesce(e.id = h.echeance_id, false) desc, e.rang limit 1) as echeance_ouvrir '
  + 'from page h left join public.tresorerie_lignes l on l.id = h.ligne_id left join public.tresorerie_repetitions r on r.id = h.repetition_id '
  + `left join public.tresorerie_societes s on s.id = coalesce(l.societe_id, h.societe_id, r.societe_id) left join public.factures f on f.id = l.facture_id ${JOINTURES_EN_FACE}`
  + 'left join public.tresorerie_soldes o on o.id = h.solde_id left join public.tresorerie_historique a on a.id = h.annule_id '
  + 'order by h.ordre desc';
export const SQL_HISTORIQUE_DES_LIGNES = 'select id::text as id, ligne_id::text as ligne_id, action, annule_id::text as annule_id from public.tresorerie_historique '
  + `where ligne_id = any($1::uuid[]) order by ligne_id, ordre desc limit ${HISTORIQUE_GLOBAL.lignesMax + 1}`;

const FORME_JOUR_HISTORIQUE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** La demande de l'écran : `du` et `au` (obligatoires, 92 jours d'écart au plus : historique-commun.js), `avant` (le numéro d'ordre de la dernière entrée reçue, en texte), `limite` (1 à 200, défaut 100). */
export function validerHistoriqueGlobal(d) {
  if (!periodeValide(d.du, d.au)) throw new DemandeInvalide();
  if (!curseurValide(d.avant, FORME_CURSEUR_ORDRE) || !limiteValide(d.limite)) throw new DemandeInvalide();
  return { du: d.du, au: d.au, avant: d.avant ?? null, limite: limiteEffective(d.limite) };
}

/** L'objet d'une entrée : une ligne, sinon un solde, une dépense récurrente, une société, sinon un réglage du tableau (date de départ). */
const objetHistorique = (r) => (r.ligne_id ? 'ligne' : r.solde_id ? 'solde' : r.repetition_id ? 'repetition' : r.societe_id ? 'societe' : 'reglage');

/**
 * Ce que les deux lectures ont rendu → la réponse de la porte (fonction PURE, réutilisée telle quelle par le faux serveur des essais dans le navigateur).
 * `lu` : { aujourdhui, rows (lecture 1, `limite` + 1 lignes au plus), lignes (lecture 2 : toutes les entrées des lignes de la page) } ; `params` : { limite }.
 * Aucun texte en français : l'écran écrit les phrases. `defaisable` et `raison` sont décidés ICI (l'écran ne calcule jamais « défaisable »).
 */
export function construireHistoriqueGlobal(lu, { limite = HISTORIQUE_GLOBAL.limiteDefaut } = {}) {
  if (typeof lu?.aujourdhui !== 'string' || !FORME_JOUR_HISTORIQUE.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
  const rows = Array.isArray(lu.rows) ? lu.rows : [];
  const lignes = Array.isArray(lu.lignes) ? lu.lignes : [];
  if (lignes.length > HISTORIQUE_GLOBAL.lignesMax) throw refus(500, 'trop_de_lignes');   // jamais une coupe silencieuse
  const parLigne = new Map();
  for (const x of lignes) {
    if (!parLigne.has(x.ligne_id)) parLigne.set(x.ligne_id, []);
    parLigne.get(x.ligne_id).push(x);
  }
  const etats = new Map();
  for (const liste of parLigne.values()) for (const [id, e] of etatsDefaire(liste)) etats.set(id, e);
  const fini = rows.length <= limite;
  const entrees = rows.slice(0, limite).map((r) => {
    const ligneId = texteOuNull(r.ligne_id);
    const etat = ligneId ? (etats.get(r.id) ?? { defait: false, defaisable: false }) : { defait: false, defaisable: false };
    const raison = etat.defaisable ? null : etat.defait ? 'deja_defait' : (!ligneId || !ACTIONS_DEFAISABLES.includes(r.action)) ? 'pas_ici' : etat.dernierSeDefait === false ? 'plus_recent_fixe' : 'plus_recent';
    return {
      id: r.id, ordre: texteOuNull(r.ordre), quand: texteOuNull(r.quand), qui: texteOuNull(r.qui), par_ou: texteOuNull(r.par_ou), action: texteOuNull(r.action), avant: r.avant ?? null, apres: r.apres ?? null,
      ligne_id: ligneId, echeance_ouvrir: ligneId ? texteOuNull(r.echeance_ouvrir) : null, retiree: r.retiree === true, origine: texteOuNull(r.origine), societe: texteOuNull(r.societe), numero: texteOuNull(r.numero),
      montant: enCentimes(r.montant), signe: Number(r.signe) === 1 ? 1 : -1, objet: objetHistorique(r), defait: etat.defait, defaisable: etat.defaisable, raison,
      defait_de: r.action === 'defaire' && typeof r.defait_action === 'string' ? { action: r.defait_action, avant: r.defait_avant ?? null, apres: r.defait_apres ?? null } : null,
    };
  });
  return { ok: true, aujourdhui: lu.aujourdhui, entrees, curseur: fini ? null : (entrees.at(-1)?.ordre ?? null), fini };
}

// ————— PR 5 : l'écran « Sociétés » et les dépenses qui reviennent (lectures) —————
export const SQL_SOCIETES_ECRAN = 'select s.id::text as id, s.nom, s.sens, s.famille, s.salaires, s.fournisseur_id::text as fournisseur_id, f.nom as fournisseur_nom, '
  + '(select count(*)::int from public.tresorerie_lignes l where l.societe_id = s.id and l.archive_le is null) as nb_lignes, '
  + "(select count(*)::int from public.tresorerie_repetitions r where r.societe_id = s.id and r.arretee_le is null) as nb_repetitions, "
  + "to_char((select max(l.cree_le) from public.tresorerie_lignes l where l.societe_id = s.id), 'YYYY-MM-DD') as derniere_activite "
  + 'from public.tresorerie_societes s left join public.fournisseurs f on f.id = s.fournisseur_id where s.archive_le is null order by lower(s.nom) limit 5001';
export const SQL_FOURNISSEURS_LIBRES = 'select f.id::text as id, f.nom from public.fournisseurs f where not exists (select 1 from public.tresorerie_societes s where s.fournisseur_id = f.id and s.archive_le is null) order by lower(f.nom) limit 2001';
export const SQL_REPETITIONS = 'select r.id::text as id, r.societe_id::text as societe_id, s.nom as societe_nom, s.sens, r.periodicite, r.jour, r.montant::text as montant, r.moyen, r.avoir, '
  + "to_char(r.prochaine_le, 'YYYY-MM-DD') as prochaine_le, r.arretee_le is not null as arretee, r.montant_prochain::text as montant_prochain, "
  + "(select count(*)::int from public.tresorerie_lignes l where l.repetition_id = r.id and l.archive_le is null) as nb_lignes, "
  + "to_char((select min(e.date_saisie) from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = r.id and l.archive_le is null and e.remplacee_le is null and e.regle_le is null and e.date_saisie >= (select public.tresorerie_aujourdhui())), 'YYYY-MM-DD') as prochaine_ligne "
  + 'from public.tresorerie_repetitions r join public.tresorerie_societes s on s.id = r.societe_id where r.archive_le is null order by r.arretee_le is not null, lower(s.nom), r.jour limit 2001';

// ————— T1a : la SAUVEGARDE COMPLÈTE (bouton « Sauvegarde » des Réglages ; la copie de nuit, T1b, la réutilisera telle quelle) —————
// Des lectures PROPRES à la sauvegarde (celles de l'écran sont bornées pour une fenêtre, pas pour un fichier). Chacune lit UNE ligne de plus que sa borne : on sait ainsi s'il y en a davantage, et
// l'onglet le dit en première ligne (« Seulement les 5 000 … les plus récentes »), jamais une coupe silencieuse. Du plus récent au plus ancien : au-delà de la borne, on garde les plus récents.
export const SAUVEGARDE_MAX = Object.freeze({ retirees: 5_000, historique: 5_000, societes: 5_000, repetitions: 5_000, soldes: 5_000 });
const PARIS = (col, forme) => `to_char(${col} at time zone 'Europe/Paris', '${forme}')`;
export const SQL_SAUVEGARDE_RETIREES = `select l.id::text as ligne_id, ${NOM_EN_FACE} as nom, coalesce(l.numero, f.numero) as numero, coalesce(l.date_piece, f.date_facture)::text as date_piece, `
  + `coalesce(l.montant_ttc, f.montant_ttc)::text as montant, (case when ${SENS_RETIREE} = 'client' then 1 else -1 end) * (case when ${AVOIR_RETIREE} then -1 else 1 end) as signe, `
  + `l.commentaire_retrait, l.retrait_auto, ${PARIS('l.archive_le', 'YYYY-MM-DD')} as retiree_le `
  + `from public.tresorerie_lignes l left join public.tresorerie_societes s on s.id = l.societe_id left join public.factures f on f.id = l.facture_id ${JOINTURES_EN_FACE}`
  + `where l.archive_le is not null order by l.archive_le desc, l.id limit ${SAUVEGARDE_MAX.retirees + 1}`;
// TOUT l'historique (celui de l'écran est celui d'UNE ligne, borné à 201) : la société et le n° de facture par la même règle que les lignes retirées (la société de la ligne, sinon celle du
// changement, sinon celle de la dépense récurrente ; sinon le fournisseur lu sur la facture des Achats).
export const SQL_SAUVEGARDE_HISTORIQUE = `select ${PARIS('h.quand', 'YYYY-MM-DD HH24:MI')} as quand, h.qui, h.par_ou, h.action, ${NOM_EN_FACE} as societe, `
  + 'coalesce(l.numero, f.numero) as numero, h.avant, h.apres '
  + 'from public.tresorerie_historique h left join public.tresorerie_lignes l on l.id = h.ligne_id left join public.tresorerie_repetitions r on r.id = h.repetition_id '
  + `left join public.tresorerie_societes s on s.id = coalesce(l.societe_id, h.societe_id, r.societe_id) left join public.factures f on f.id = l.facture_id ${JOINTURES_EN_FACE}`
  + `order by h.ordre desc limit ${SAUVEGARDE_MAX.historique + 1}`;
// Toutes les sociétés, archivées comprises (les plus récentes d'abord ; l'onglet les range ensuite par nom).
export const SQL_SAUVEGARDE_SOCIETES = 'select s.nom, s.sens, s.famille, s.salaires, fo.nom as fournisseur, '
  + `${PARIS('s.archive_le', 'YYYY-MM-DD')} as archivee_le from public.tresorerie_societes s left join public.fournisseurs fo on fo.id = s.fournisseur_id `
  + `order by s.cree_le desc, s.id limit ${SAUVEGARDE_MAX.societes + 1}`;
// Toutes les dépenses qui reviennent, arrêtées et archivées comprises.
export const SQL_SAUVEGARDE_REPETITIONS = 'select s.nom as societe, s.sens, r.periodicite, r.jour, r.montant::text as montant, r.montant_prochain::text as montant_prochain, r.moyen, r.avoir, '
  + `r.prochaine_le::text as prochaine_le, ${PARIS('r.arretee_le', 'YYYY-MM-DD')} as arretee_le, ${PARIS('r.archive_le', 'YYYY-MM-DD')} as archivee_le `
  + 'from public.tresorerie_repetitions r left join public.tresorerie_societes s on s.id = r.societe_id '
  + `order by r.cree_le desc, r.id limit ${SAUVEGARDE_MAX.repetitions + 1}`;
// Tous les soldes lus à la banque (ajout seul : chaque saisie reste).
export const SQL_SAUVEGARDE_SOLDES = `select o.date_solde::text as date_solde, o.montant::text as montant, o.cree_par as qui, ${PARIS('o.saisi_le', 'YYYY-MM-DD HH24:MI')} as saisi_le `
  + `from public.tresorerie_soldes o order by o.ordre desc limit ${SAUVEGARDE_MAX.soldes + 1}`;
/**
 * Les deux règles de lecture de la migration 099 sont-elles en place ? Sans elles, le robot de copie lirait 0 ligne d'historique SANS erreur (règle restrictive) : la sauvegarde serait
 * incomplète en silence. On le vérifie AVANT toute lecture ; une seule réponse attendue : 6 (les quatre règles de 085 et les deux de 099).
 */
export const SQL_SAUVEGARDE_INSTALLEE = "select count(*)::int as n from pg_policies where schemaname = 'public' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%' "
  + "and tablename in ('tresorerie_societes', 'tresorerie_soldes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_repetitions')";
/** Les six règles de lecture qui portent le robot de copie : quatre de 085, deux de 099 (un rejeu de 084 les retire toutes ; il faut rejouer 085 puis 099). */
export const SAUVEGARDE_REGLES_ATTENDUES = 6;
export const LECTURES_SAUVEGARDE = Object.freeze([
  ['retirees', SQL_SAUVEGARDE_RETIREES], ['historique', SQL_SAUVEGARDE_HISTORIQUE], ['societes', SQL_SAUVEGARDE_SOCIETES], ['repetitions', SQL_SAUVEGARDE_REPETITIONS], ['soldes', SQL_SAUVEGARDE_SOLDES],
]);

/**
 * Les trois lectures de l'Excel (tableau, prévision) dans la MÊME transaction : réutilisée telle quelle par la copie de nuit (PR 8). `cx` : la connexion de la porte (`interroger`).
 * Rend { aujourdhui, rows, resume, semaines, lignes } (lignes brutes de la base, dates en texte).
 */
export async function lireDonneesExcel(cx) {
  const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
  const echeances = (await cx.interroger(SQL_ECHEANCES)).rows;
  const notes = await lireNotes(cx);
  const rows = avecNotes(echeances, notes);
  const resume = (await cx.interroger(SQL_PREVISION)).rows[0] ?? null;
  const semaines = (await cx.interroger(SQL_PREVISION_SEMAINES)).rows;
  const lignes = (await cx.interroger(SQL_PREVISION_LIGNES)).rows;
  const ecarts = await lireEcartsPayes(cx);
  const memes = await lireMemePayee(cx);
  return { aujourdhui, rows, resume, semaines, lignes, ecarts, memes, notes };
}

/**
 * T1a : TOUT ce que contient la sauvegarde complète : `lireDonneesExcel` + les cinq lectures ci-dessus, dans la MÊME transaction que l'appelant ouvre (lecture seule, `repeatableRead` : un seul
 * état de la base). Vérifie d'abord que la migration 099 est en place, sinon lève `sauvegarde_pas_installee` sans rien lire d'autre. Rend { …lireDonneesExcel, complements: { retirees, … } }.
 */
export async function lireDonneesSauvegarde(cx) {
  const installee = (await cx.interroger(SQL_SAUVEGARDE_INSTALLEE)).rows[0]?.n;
  if (Number(installee) !== SAUVEGARDE_REGLES_ATTENDUES) throw refus(503, 'sauvegarde_pas_installee');
  const lu = await lireDonneesExcel(cx);
  const complements = {};
  for (const [cle, sql] of LECTURES_SAUVEGARDE) complements[cle] = (await cx.interroger(sql)).rows;
  complements.retirees = avecNotes(complements.retirees, lu.notes);
  return { ...lu, complements };
}

const borne = (rows, max) => ({ lignes: rows.slice(0, max), tronque: rows.length > max, max });
const vrai = (v) => v === true;
/** Les lignes brutes des cinq lectures → la forme que lit le fabricant (montants en centimes entiers, dates en texte) ; chaque onglet est borné et sait s'il l'a été. */
export function complementsDepuis(c) {
  const m = SAUVEGARDE_MAX;
  return {
    retirees: borne((c.retirees ?? []).map((r) => {
      const montant = enCentimes(r.montant);
      return { nom: texteOuNull(r.nom), numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant: montant === null ? null : (Number(r.signe) === 1 ? 1 : -1) * Math.abs(montant),
        retiree_le: texteOuNull(r.retiree_le), raison: texteOuNull(r.commentaire_retrait), auto: vrai(r.retrait_auto), note: texteOuNull(r.note) };
    }), m.retirees),
    historique: borne((c.historique ?? []).map((r) => ({ quand: texteOuNull(r.quand), qui: texteOuNull(r.qui), par_ou: texteOuNull(r.par_ou), action: texteOuNull(r.action),
      societe: texteOuNull(r.societe), numero: texteOuNull(r.numero), avant: r.avant ?? null, apres: r.apres ?? null })), m.historique),
    societes: borne((c.societes ?? []).map((r) => ({ nom: texteOuNull(r.nom), sens: texteOuNull(r.sens), famille: texteOuNull(r.famille), salaires: vrai(r.salaires),
      fournisseur: texteOuNull(r.fournisseur), archivee_le: texteOuNull(r.archivee_le) })), m.societes),
    repetitions: borne((c.repetitions ?? []).map((r) => ({ societe: texteOuNull(r.societe), sens: texteOuNull(r.sens), periodicite: texteOuNull(r.periodicite), jour: Number.isInteger(Number(r.jour)) ? Number(r.jour) : null,
      montant: enCentimes(r.montant), montant_prochain: r.montant_prochain === null || r.montant_prochain === undefined ? null : enCentimes(r.montant_prochain), moyen: texteOuNull(r.moyen), avoir: vrai(r.avoir),
      prochaine_le: texteOuNull(r.prochaine_le), arretee_le: texteOuNull(r.arretee_le), archivee_le: texteOuNull(r.archivee_le) })), m.repetitions),
    soldes: borne((c.soldes ?? []).map((r) => ({ date_solde: texteOuNull(r.date_solde), montant: enCentimes(r.montant), qui: texteOuNull(r.qui), saisi_le: texteOuNull(r.saisi_le) })), m.soldes),
  };
}

/** Ce que `lireDonneesExcel` a lu → le fichier : { octets, nom, onglets, mois }. Lève ErreurPorte (jamais une coupe silencieuse) ; réutilisée par la copie de nuit (PR 8). */
export function fabriquerExcelDepuis(lu, { journalerErreur = () => {}, complet = false } = {}) {
  if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
  if (lu.rows.length > LIGNES_MAX || lu.lignes.length > LIGNES_PREVISION_MAX) throw refus(500, 'trop_de_lignes');
  // Sauvegarde complète demandée sans les compléments lus : jamais un fichier « complet » qui n'en aurait que la moitié.
  if (complet === true && (lu.complements === null || typeof lu.complements !== 'object')) throw refus(500, 'erreur_base');
  let fichier;
  try {
    const prevision = construirePrevision({ aujourdhui: lu.aujourdhui, resume: lu.resume, semaines: lu.semaines, lignes: lu.lignes }, enCentimes);
    // T1a : `complet` = la sauvegarde complète (les cinq onglets de plus) ; sinon EXACTEMENT le fichier d'avant (mêmes octets : le bouton « Excel » du tableau et la pièce jointe du lundi).
    const complements = complet ? complementsDepuis(lu.complements) : undefined;
    fichier = fabriquerClasseurTresorerie({ lignes: lignesAvecEcarts(lu.rows, lu.ecarts, lu.memes), prevision, aujourdhui: lu.aujourdhui, lignesMax: LIGNES_EXCEL_MAX, ...(complements ? { complements } : {}) });   // le compte des lignes PLACÉES (une facture coupée en parts compte plusieurs fois) se fait avant de fabriquer
  } catch (e) {
    if (e?.code === 'trop_de_lignes') throw refus(500, 'trop_de_lignes');
    journalerErreur(e?.name);   // le NOM de l'erreur seulement (jamais son texte : il pourrait porter un nom ou un montant)
    throw refus(500, 'erreur_base');
  }
  if (fichier.octets.length > OCTETS_EXCEL_MAX) throw refus(500, 'trop_de_lignes');
  return fichier;
}

/** La dernière copie de nuit (vue de la migration 085) : dates en TEXTE (heure de Paris), jamais un objet Date. */
export const SQL_COPIE = 'select derniere_jour, derniere_quand, echec_jour, echec_quand, echec_code, echec_apres_reussie, nb_copies::int as nb_copies from public.tresorerie_v_copie';
const FORME_JOUR = /^\d{4}-\d{2}-\d{2}$/;
const FORME_QUAND = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
/** Une ligne de la vue → ce que lit l'écran (null = jamais). Une date illisible vaut « absente » (jamais une valeur inventée) ; un code inconnu vaut « autre ». */
export function copieDeLigne(r) {
  const jour = (v) => (typeof v === 'string' && FORME_JOUR.test(v) ? v : null);
  const quand = (v) => (typeof v === 'string' && FORME_QUAND.test(v) ? v : null);
  const derniere = jour(r?.derniere_jour) ? { jour: r.derniere_jour, quand: quand(r.derniere_quand) } : null;
  const echec = jour(r?.echec_jour) ? { jour: r.echec_jour, quand: quand(r.echec_quand), code: CODES_ECHEC_COPIE.includes(r.echec_code) ? r.echec_code : 'autre', en_cours: r.echec_apres_reussie === true } : null;
  return { derniere, echec, nb_copies: Number(r?.nb_copies) || 0 };
}

/**
 * La date de la dernière copie réussie, lue DANS la transaction de l'appelant (vue des copies, 085), protégée par un point de reprise : si la vue manque ou ne répond pas, la transaction
 * continue et la date vaut « pas lue ». Rend { jour: 'AAAA-MM-JJ' | null (jamais), lue: booléen }. Sert l'e-mail du lundi ET l'aperçu de l'écran.
 */
export async function lireDerniereCopie(cx) {
  try {
    await cx.interroger('savepoint derniere_copie');
    const r = (await cx.interroger(SQL_COPIE)).rows[0] ?? {};
    await cx.interroger('release savepoint derniere_copie');
    if (r.derniere_jour === null || r.derniere_jour === undefined) return { jour: null, lue: true };   // aucune copie réussie : « jamais »
    return typeof r.derniere_jour === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.derniere_jour) ? { jour: r.derniere_jour, lue: true } : { jour: null, lue: false };
  } catch {
    try { await cx.interroger('rollback to savepoint derniere_copie'); } catch { /* la transaction est fermée par l'appelant */ }
    return { jour: null, lue: false };
  }
}

const ECRITURES = Object.freeze({ ...ECRITURES_DE_BASE, ...ECRITURES_REPRISE });
const LECTURES = Object.freeze({
  ...LECTURES_REPRISE,
  tresorerie_lire_societes: {
    cles: [],
    valider: () => ({}),
    async lire(cx) {
      const societes = (await cx.interroger(SQL_SOCIETES_ECRAN)).rows;
      const fournisseurs = (await cx.interroger(SQL_FOURNISSEURS_LIBRES)).rows;
      return { societes, fournisseurs };
    },
    construire(lu) {
      if (lu.societes.length > 5000 || lu.fournisseurs.length > 2000) throw refus(500, 'trop_de_lignes');
      return {
        ok: true,
        societes: lu.societes.map((x) => ({ id: x.id, nom: x.nom, sens: x.sens, famille: x.famille, salaires: x.salaires === true, fournisseur_id: texteOuNull(x.fournisseur_id), fournisseur_nom: texteOuNull(x.fournisseur_nom),
          nb_lignes: Number(x.nb_lignes) || 0, nb_repetitions: Number(x.nb_repetitions) || 0, derniere_activite: texteOuNull(x.derniere_activite) })),
        fournisseurs_libres: lu.fournisseurs.map((x) => ({ id: x.id, nom: x.nom })),
      };
    },
  },
  tresorerie_lire_repetitions: {
    cles: [],
    valider: () => ({}),
    async lire(cx) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      const rows = (await cx.interroger(SQL_REPETITIONS)).rows;
      const societes = (await cx.interroger(SQL_SOCIETES)).rows;
      return { aujourdhui, rows, societes };
    },
    construire(lu) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.rows.length > 2000 || lu.societes.length > 5000) throw refus(500, 'trop_de_lignes');
      return {
        ok: true, aujourdhui: lu.aujourdhui,
        societes: lu.societes.map((x) => ({ id: x.id, nom: x.nom, sens: x.sens })),
        repetitions: lu.rows.map((r) => ({ id: r.id, societe_id: r.societe_id, societe_nom: r.societe_nom, sens: r.sens, periodicite: r.periodicite, jour: Number(r.jour), montant: enCentimes(r.montant),
          moyen: texteOuNull(r.moyen), avoir: r.avoir === true, prochaine_le: texteOuNull(r.prochaine_le), arretee: r.arretee === true, montant_prochain: r.montant_prochain === null ? null : enCentimes(r.montant_prochain),
          nb_lignes: Number(r.nb_lignes) || 0, prochaine_ligne: texteOuNull(r.prochaine_ligne) })),
      };
    },
  },
  // La Prévision (PR 6) : le solde saisi, le solde calculé, ce qui reste à payer et à recevoir, le cumul par semaine. Les calculs sont dans les vues de la base (tresorerie-prevision.js).
  tresorerie_lire_prevision: {
    cles: [],
    valider: () => ({}),
    async lire(cx) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      const resume = (await cx.interroger(SQL_PREVISION)).rows[0] ?? null;
      const semaines = (await cx.interroger(SQL_PREVISION_SEMAINES)).rows;
      const lignes = (await cx.interroger(SQL_PREVISION_LIGNES)).rows;
      return { aujourdhui, resume, semaines, lignes };
    },
    construire(lu) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.lignes.length > LIGNES_PREVISION_MAX) throw refus(500, 'trop_de_lignes');   // jamais une coupe silencieuse
      try { return construirePrevision(lu, enCentimes); } catch { throw refus(500, 'erreur_base'); }
    },
  },
  // L'Excel (PR 7) : le tableau de chaque mois et la prévision, en valeurs, dans un fichier .xlsx rendu en base64. Lecture seule ; la personne est contrôlée comme pour le tableau.
  // T1a : `complet: true` (bouton de la section « Sauvegarde ») = la sauvegarde complète ; absent ou `false` (bouton « Excel » du tableau) = le fichier d'avant. Booléen STRICT : toute autre
  // valeur (« true », 1, null…) est refusée AVANT la base.
  tresorerie_exporter_excel: {
    cles: ['complet'],
    valider: (d) => {
      if (d.complet !== undefined && d.complet !== true && d.complet !== false) throw new DemandeInvalide();
      return { complet: d.complet === true };
    },
    repeatableRead: true,   // des lectures qui doivent voir le même état de la base
    lire: (cx, p) => (p.complet ? lireDonneesSauvegarde(cx) : lireDonneesExcel(cx)),
    construire(lu, p, ctx = {}) {
      const f = fabriquerExcelDepuis(lu, { ...ctx, complet: p.complet === true });
      return { ok: true, nom: f.nom, mime: TYPE_XLSX, contenu: f.octets.toString('base64'), nb_mois: f.mois };
    },
  },
  // La section « Sauvegarde » (PR 8) : la date de la dernière copie réussie et le dernier échec (jamais un contenu). Le titre du tableau lit la même chose DANS la réponse de `tresorerie_lire_tableau` (même requête, même transaction). Lecture seule, la personne est contrôlée comme pour le tableau.
  tresorerie_lire_copie: {
    cles: [],
    valider: () => ({}),
    lire: async (cx) => (await cx.interroger(SQL_COPIE)).rows[0] ?? null,
    sauvegarde: true,   // T1b : le lien du dossier des copies (réglage lu APRÈS la transaction, jamais un identifiant de fichier) ; null = pas branchée
    construire: (ligne, _p, ctx = {}) => ({ ok: true, ...copieDeLigne(ligne), dossier: ctx.etatSauvegarde?.lien ?? null, rotation: PHRASE_ROTATION }),
  },
  // L'e-mail du lundi (PR 9) : l'état des réglages (jamais une adresse ni un secret) et l'aperçu du contenu tel qu'il partirait maintenant (mêmes chiffres, rien n'est envoyé). Lecture seule, même contrôle de la personne.
  tresorerie_lire_courriel: {
    cles: [],
    valider: () => ({}),
    lire: async () => ({}),   // rien à lire dans la base : l'état vient de la fiche et du secret, lus APRÈS la transaction (executer), jamais dans une connexion tenue
    horsBase: true,
    construire(etat) {
      if (!etat) throw refus(500, 'erreur_base');
      return { ok: true, destinataires: etat.destinataires, copie: etat.copie, refusees: etat.refusees, jour: etat.jour, heure: etat.heure, envoi_branche: etat.envoi_branche === true };
    },
  },
  tresorerie_apercu_courriel: {
    cles: [],
    valider: () => ({}),
    repeatableRead: true,
    sauvegarde: true,   // T1b : le même bloc « Copie de secours » que l'e-mail (même réglage, même vue des copies)
    lire: async (cx) => ({ ...(await lireDonneesExcel(cx)), derniere: await lireDerniereCopie(cx) }),
    construire(lu, _p, ctx = {}) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.rows.length > LIGNES_MAX || lu.lignes.length > LIGNES_PREVISION_MAX) throw refus(500, 'trop_de_lignes');
      try {
        const prevision = construirePrevision({ aujourdhui: lu.aujourdhui, resume: lu.resume, semaines: lu.semaines, lignes: lu.lignes }, enCentimes);
        const lienDossier = ctx.etatSauvegarde?.lien ?? null;
        const c = construireCourriel({ lignes: lu.rows.map(ligneBrute), prevision, aujourdhui: lu.aujourdhui, lien: ctx.lienApp ?? '',
          sauvegarde: lienDossier ? { lien: lienDossier, derniere_jour: lu.derniere?.jour ?? null, lue: lu.derniere?.lue === true } : null });
        // Les phrases sont écrites ICI, une seule fois (comme l'e-mail) : l'écran ne fait que les montrer.
        return {
          ok: true, objet: c.objet, aujourdhui: c.aujourdhui,
          rubriques: c.rubriques.map((r) => ({ id: r.id, entete: enteteRubrique(r), vide: r.vide, nb: r.nb, lignes: r.lignes.map((l) => ({ libelle: libelleLigne(l, r.id), montant: montantLigne(l.montant), montant_absent: l.montant === null })) })),
          delegation: c.delegation.nb > 0 ? phraseDelegation(c.delegation) : null,
          solde: { saisi: c.solde.saisi, phrases: phrasesSolde(c.solde) },
          sauvegarde: c.sauvegarde,
        };
      } catch { throw refus(500, 'erreur_base'); }
    },
  },
  tresorerie_lire_tableau: {
    cles: ['mois', 'vue'],
    valider(d) {
      if (d.mois !== undefined && d.mois !== null && !moisValide(d.mois)) throw new DemandeInvalide();
      const vue = vueCanonique(d.vue);
      if (vue !== undefined && vue !== null && !VUES.includes(vue)) throw new DemandeInvalide();
      return { mois: d.mois ?? null, vue: vue ?? 'mois' };
    },
    async lire(cx) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      const rows = avecNotes((await cx.interroger(SQL_ECHEANCES)).rows, await lireNotes(cx));
      // PR 8 : la date de la dernière copie de nuit, dans la MÊME transaction (le titre du tableau et la section « Sauvegarde » disent la même chose). Si la vue n'est pas encore installée, ou ne répond pas :
      // le tableau reste servi (point de reprise, aucune erreur) et la copie vaut `null` = « pas lue » (le titre dit « – », jamais « jamais faite » à tort).
      let copie = null;
      try {
        await cx.interroger('savepoint copie_titre');
        copie = (await cx.interroger(SQL_COPIE)).rows[0] ?? {};
        await cx.interroger('release savepoint copie_titre');
      } catch {
        copie = null;
        try { await cx.interroger('rollback to savepoint copie_titre'); } catch { /* la transaction est fermée par l'appelant */ }
      }
      return { aujourdhui, rows, copie, ecarts: await lireEcartsPayes(cx), memes: await lireMemePayee(cx) };
    },
    construire(lu, p) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.rows.length > LIGNES_MAX) throw refus(500, 'trop_de_lignes');   // jamais une coupe silencieuse
      return { ...construireTableau(lignesAvecEcarts(lu.rows, lu.ecarts, lu.memes), { aujourdhui: lu.aujourdhui, mois: p.mois, vue: p.vue }), copie: lu.copie === null || lu.copie === undefined ? null : copieDeLigne(lu.copie) };
    },
  },
  // La recherche signale les autres mois (30/12/2026) : tous les onglets en UNE lecture, sans paramètre, avec les notes. Jamais pour l'assistant.
  tresorerie_lire_tous_les_mois: {
    cles: [],
    valider: () => ({}),
    async lire(cx) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      return { aujourdhui, rows: avecNotes((await cx.interroger(SQL_ECHEANCES)).rows, await lireNotes(cx)) };
    },
    construire(lu) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.rows.length > LIGNES_MAX) throw refus(500, 'trop_de_lignes');   // jamais une coupe silencieuse
      return { ok: true, ...construireRecherche(lignesAvecEcarts(lu.rows, [], []), { aujourdhui: lu.aujourdhui }) };
    },
  },
  // La fenêtre « Modifier une facture » : les sociétés et toutes les factures pas encore payées (plus la ligne cliquée, même payée), du plus utile au plus lisible (nom puis échéance).
  tresorerie_lire_fenetre: {
    cles: ['echeance_id'],
    valider: (d) => ({ echeanceId: uuidOuNull(d.echeance_id) }),
    async lire(cx, p) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      const societes = (await cx.interroger(SQL_SOCIETES)).rows;
      const rows = avecNotes((await cx.interroger(SQL_FENETRE_ECHEANCES, [p.echeanceId])).rows, await lireNotes(cx));
      const ids = [...new Set(rows.map((r) => r.ligne_id).filter((x) => typeof x === 'string'))];
      const types = new Map((ids.length ? (await cx.interroger(SQL_TYPES_DES_LIGNES, [ids])).rows : []).map((r) => [r.ligne_id, r]));
      return { aujourdhui, societes, rows, types, ecarts: await lireEcartsPayes(cx), memes: await lireMemePayee(cx) };
    },
    construire(lu) {
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw refus(500, 'erreur_base');
      if (lu.rows.length > LIMITE_FENETRE || lu.societes.length > 5000) throw refus(500, 'trop_de_lignes');
      // 199 : sur une échéance PAYÉE d'une ligne en écart, le même objet qu'au tableau et le montant payé de CETTE échéance (la vue rend le montant noté).
      const ecarts = ecartsParLigne(lu.ecarts);
      const avecEcart = (e) => (e.regle_le !== null && ecarts.has(e.ligne_id) ? { ...e, ecart_paye: ecarts.get(e.ligne_id), montant_paye: e.montant } : e);
      // 200 : le couple « même facture » (les deux lignes), même objet qu'au tableau.
      const couples = memePayeeParLigne(lu.memes);
      const avecCouple = (e) => (couples.has(e.ligne_id) ? { ...e, meme_payee: couples.get(e.ligne_id) } : e);
      const echeances = lu.rows.map((r) => ({ ...avecCouple(avecEcart(echeanceDeFenetre(r))), ...typeDeLigne(lu.types?.get(r.ligne_id)) })).sort((a, b) => collateurFr.compare(a.nom ?? '', b.nom ?? '')
        || (a.date_echeance === null) - (b.date_echeance === null) || String(a.date_echeance).localeCompare(String(b.date_echeance)) || a.rang - b.rang);
      const societes = lu.societes.map((x) => ({ id: x.id, nom: x.nom, sens: x.sens, famille: x.famille, salaires: x.salaires === true }));
      return { ok: true, aujourdhui: lu.aujourdhui, societes, echeances };
    },
  },
  tresorerie_lire_historique: {
    cles: ['ligne_id'],
    valider: (d) => ({ ligneId: uuid(d.ligne_id) }),
    lire: async (cx, p) => (await cx.interroger(SQL_HISTORIQUE, [p.ligneId])).rows,
    construire: (rows) => ({ ok: true, entrees: entreesDeHistorique(rows.slice(0, 200)), tronque: rows.length > 200 }),
  },
  // H1 : l'écran « Historique » (toutes les lignes, sur une période). Deux lectures du MÊME état (repeatable read) : la page, puis tout l'historique des lignes de la page.
  tresorerie_lire_historique_global: {
    cles: ['du', 'au', 'avant', 'limite'],
    valider: validerHistoriqueGlobal,
    repeatableRead: true,
    async lire(cx, p) {
      const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
      const rows = (await cx.interroger(SQL_HISTORIQUE_GLOBAL, [p.du, p.au, p.avant, p.limite])).rows;
      const ids = [...new Set(rows.slice(0, p.limite).map((r) => r.ligne_id).filter((x) => typeof x === 'string' && x !== ''))];
      const lignes = ids.length ? (await cx.interroger(SQL_HISTORIQUE_DES_LIGNES, [ids])).rows : [];
      return { aujourdhui, rows, lignes };
    },
    construire: (lu, p) => construireHistoriqueGlobal(lu, p),
  },
  tresorerie_lire_retirees: {
    cles: [],
    valider: () => ({}),
    lire: async (cx) => avecNotes((await cx.interroger(SQL_RETIREES)).rows, await lireNotes(cx)),
    construire: (rows) => ({
      ok: true, tronque: rows.length > 500,
      lignes: rows.slice(0, 500).map((r) => ({
        ligne_id: r.ligne_id, nom: texteOuNull(r.nom), numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant: enCentimes(r.montant),
        signe: Number(r.signe) === 1 ? 1 : -1, origine: texteOuNull(r.origine), raison: texteOuNull(r.commentaire_retrait), auto: r.retrait_auto === true, retiree_le: texteOuNull(r.retiree_le), note: texteOuNull(r.note),
      })),
    }),
  },
  // T2 : les doublons possibles du bandeau. Migration 101 absente : `installee: false` et aucune paire (l'écran n'affiche rien), jamais une panne.
  tresorerie_lire_doublons: {
    cles: [],
    valider: () => ({}),
    async lire(cx) {
      if ((await cx.interroger(SQL_DOUBLONS_INSTALLES)).rows[0]?.installee !== true) return null;
      return (await cx.interroger(SQL_DOUBLONS_POSSIBLES, [String(ECART_DOUBLON)])).rows;
    },
    construire: (rows) => (rows === null ? { ok: true, installee: false, plus: false, paires: [] }
      : { ok: true, installee: true, plus: rows.length > DOUBLONS_MAX, paires: rows.slice(0, DOUBLONS_MAX).map(paireDeDoublon) }),
  },
  // « Celle-ci existe déjà ? » : même société (ou même nom) et même numéro. Ne bloque jamais : l'écran avertit seulement.
  tresorerie_chercher_doublon: {
    cles: ['societe_id', 'nom', 'numero'],
    valider: (d) => {
      const societeId = uuidOuNull(d.societe_id);
      const nom = texteBorneOuNull(d.nom, 200);
      const numero = texteBorneOuNull(d.numero, 100);
      if (!numero || (societeId === null && nom === null)) throw new DemandeInvalide();
      return { societeId, nom, numero };
    },
    lire: async (cx, p) => (await cx.interroger(SQL_DOUBLON, [p.societeId, p.nom, p.numero])).rows,
    construire: (rows) => ({
      ok: true,
      doublons: rows.map((r) => ({ ligne_id: r.ligne_id, nom: texteOuNull(r.nom), numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant: enCentimes(r.montant), origine: texteOuNull(r.origine), repere: texteOuNull(r.repere) })),
    }),
  },
});

const LECTURES_ASSISTANT = lecturesAssistant(LECTURES, { DemandeInvalide });

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } ;
 *  - comptesTresorerie, comptesTitulaires : les deux listes de personnes (fonctions asynchrones `comptesDe(...)`, ou des tableaux dans les essais) ; fiche illisible = liste vide = refus ;
 *  - maintenant, journal(evenement) : { evenement, action, statut, code, dureeMs } seulement.
 * Rend `{ executer(appelant, demande), actions, prefixe, ecranSeulement: true }` ; `appelant` = { voie, email } reçu de la porte (jamais lu dans le corps).
 */
export function creerServiceTresorerie({ lireConfiguration, ouvrirConnexion, comptesTresorerie, comptesTitulaires, lireEtatCourriel = null, lireEtatSauvegarde = null, adresseApp = () => '', maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = ACTIONS_TRESORERIE.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ evenement: 'tresorerie_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action, clés : contrôlées AVANT de lire la configuration et d'ouvrir la base.
    const assistant = VOIES_ASSISTANT_TRESORERIE.includes(appelant?.voie);
    if (!assistant && !VOIES_TRESORERIE.includes(appelant?.voie)) refuser(refus(403, 'voie_refusee'));
    if (assistant && !ACTIONS_ASSISTANT_TRESORERIE.includes(action)) refuser(refus(403, 'voie_refusee'));   // liste fermée : une action ajoutée plus tard est refusée sans y penser
    if (!action) refuser(refus(404, 'action_inconnue'));
    if (appelant.aBlanc === true) refuser(refusEssaiABlancImpossible());   // aucun essai à blanc pour ces actions
    const ecriture = !assistant && Object.hasOwn(ECRITURES, action) ? ECRITURES[action] : null;
    const lecture = assistant ? LECTURES_ASSISTANT[action] : LECTURES[action];
    const permises = ecriture ? ecriture.cles : (lecture?.cles ?? []);
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !permises.includes(k))) refuser(refus(400, 'demande_invalide'));
    // 2. La personne : sa liste (serveur), avant la configuration de la base. Fiche illisible = liste vide = refus.
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui || !qui.includes('@')) refuser(refus(403, 'tresorerie_droit_refuse'));
    // La reprise du classeur : la personne qui administre l'espace SEULE (liste « titulaires »), jamais la liste de la trésorerie.
    const autorise = ACTIONS_REPRISE.includes(action) ? await emailDans(comptesTitulaires, qui, 'minuscules')
      : (await emailDans(comptesTresorerie, qui, 'minuscules')) || (await emailDans(comptesTitulaires, qui, 'minuscules'));
    if (!autorise) refuser(refus(403, 'tresorerie_droit_refuse'));
    // 3. La FORME de la demande (avant la base).
    let params;
    try { params = ecriture ? ecriture.valider(d) : lecture.valider(d); } catch (e) { refuser(e instanceof DemandeInvalide ? refus(400, ['confirmation_obligatoire', 'note_trop_longue'].includes(e.code) ? e.code : 'demande_invalide') : refus(500, 'erreur_base')); }

    let config;
    try { config = await lireConfiguration(); } catch { refuser(refus(503, 'porte_non_branchee')); }

    // 4. UNE transaction (rôle de la porte, voie de l'appelant) : en lecture seule pour une lecture, en écriture pour une écriture. La base ferme aussi : une personne autorisée par le serveur
    // mais absente de sa liste est REFUSÉE (jamais un tableau vide, jamais une écriture).
    let lu;
    try {
      lu = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, !ecriture, async (cx) => {
        if (assistant) {   // l'entrée de l'assistant (migration 201) : elle lève si la personne n'est pas listée ou si la transaction n'est pas en lecture seule
          const installe = (await cx.interroger(SQL_ASSISTANT_INSTALLE)).rows[0];
          if (installe?.tresorerie !== true) throw refus(503, 'non_installe');
          if (installe.assistant !== true) throw refus(503, 'assistant_pas_installe');
          await cx.interroger(SQL_ENTRER_ASSISTANT);
        } else if ((await cx.interroger(SQL_ACCES)).rows[0]?.ouvert !== true) throw refus(403, 'tresorerie_droit_refuse');
        return ecriture ? ecriture.executer(cx, params, { qui }) : lecture.lire(cx, params);
      }, null, { repeatableRead: !ecriture && (assistant || lecture.repeatableRead === true) });
    } catch (e) {
      const erreur = traduireErreurTresorerie(e, typeof ecriture?.traduire === 'function' ? (x) => ecriture.traduire(x, params) : null);
      // D2c : le garde-fou de nom cherche dans les DEUX tables ; la fiche déjà existante arrive sans genre. La transaction du refus est annulée : on relit dans une SECONDE transaction de lecture
      // (échec = `fiche_existante: null`, jamais un genre inventé).
      const existante = erreur?.details?.fiche_existante;
      if (existante && existante.genre === null && typeof existante.id === 'string') {
        let relue = null;
        try { relue = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, true, (cx) => relireFicheExistante(cx, existante.id)); } catch { relue = null; }
        erreur.details = { ...erreur.details, fiche_existante: relue ? { genre: relue.genre, id: relue.id } : null };
      }
      refuser(erreur);
    }
    if (!ecriture && lecture.horsBase === true) {
      try { lu = typeof lireEtatCourriel === 'function' ? await lireEtatCourriel(config) : { destinataires: 0, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: false }; } catch { refuser(refus(500, 'erreur_base')); }
    }
    // T1b : le réglage de la copie de nuit (secret), lu APRÈS la transaction ; illisible = pas branchée (jamais un refus de l'écran).
    let etatSauvegarde = null;
    if (!ecriture && lecture.sauvegarde === true) {
      try { etatSauvegarde = typeof lireEtatSauvegarde === 'function' ? await lireEtatSauvegarde(config) : null; } catch { etatSauvegarde = null; }
    }
    let reponse;
    try {
      reponse = ecriture ? { ok: true, ...lu } : lecture.construire(lu, params, { lienApp: adresseApp(), etatSauvegarde, journalerErreur: (nom) => journal({ evenement: 'tresorerie_fabrication', action, statut: 'erreur', code: String(nom ?? 'Error').slice(0, 40) }) });
    } catch (e) {
      refuser(e instanceof MoisHorsPlage ? refus(400, 'demande_invalide') : e instanceof ErreurPorte ? e : refus(500, 'erreur_base'));
    }
    noter('ok');
    return reponse;
  }

  return { executer, actions: ACTIONS_TRESORERIE, prefixe: PREFIXE_TRESORERIE, ecranSeulement: true };
}
