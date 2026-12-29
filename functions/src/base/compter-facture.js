// « Plus de validation » (brief du 22/12/2026, PR 1 « Compter sans valider : base et porte », migration 145). TOUT EST ÉTEINT tant que l'interrupteur de la base
// (`sans_validation_actif()`) n'est pas allumé dans l'espace.
// Une facture COMPTE (prix, hausses, budgets) quand ses contrôles sont passés et que son agence est choisie : il n'y a plus de geste de validation. Ce fichier fait les DEUX
// choses que la base ne fait pas :
//  1. `essayerDeCompter` : dans la transaction de la porte (achats-base.js, action `choisir_agence_facture`), il RECALCULE les contrôles de la facture avec EXACTEMENT les
//     fichiers de l'écran (controles.js, pastilles.js, copiés dans functions/partage/) et les lectures de la fiche (assistant-achats.js, lireContexteControles), puis appelle
//     `factures_compter` (145) seulement si la pastille est verte (`passeLesControles`). Jamais vert par défaut : une lecture en échec, une lecture pas finie, un contrôle
//     non fait = la facture n'est PAS comptée, et la réponse dit pourquoi.
//  2. `compterEssai` : l'essai chiffré (action `compter_essai`, écran, compte titulaire seul, transaction en LECTURE SEULE) : des NOMBRES seulement (factures « à traiter »,
//     combien passent leurs contrôles, combien ont une agence par chacune des règles 1 à 4 de `preselectionAgence`, combien n'en ont aucune ; AD3 : combien par raison de la règle
//     du dépôt, comme la passe de la routine les rangerait), avec le calcul de la liste en mode strict (controles-factures.js).
// Garde-fous : aucune règle de contrôle ICI (une seule source : les fichiers de l'écran) ; la base garde sa ceinture (voie, personne, interrupteur, IBAN déclaré faux ailleurs) ;
// réponses en liste blanche ; journal : action, statut, code, durée et nombres seulement (jamais un nom, un montant ni un numéro).
// Réservé à la maison qui a la base : absent chez les clients de la plateforme (pas de base), ligne dans .github/A-FAIRE.md.
import { ErreurPorte, sqlRpc, resultatRpc } from './porte-requetes.js';
import { clientServeur } from './compteurs-menu.js';
import { calculerParDefaut, surveillerLectures } from './controles-factures.js';
import { ErreurLecturePartielle } from '../../partage/modules/achatsfactures/statut-controles.js';
import { avecSirenAffiche, controlerFacture, pointsAffiches, sirenDe } from '../../partage/achats-controles.js';
import { passeLesControles, pourquoiPasEncore } from '../../partage/achats-pastilles.js';
import { alerteNomFournisseur } from '../../partage/achats-decision.js';
import { agenceDUnAutreFournisseur, preselectionAgenceAvecRegle } from '../../partage/achats-agences.js';
import { identiteDestinataire, IDENTITE_ILLISIBLE } from '../../partage/achats-identite.js';
import { mesurerAgencesEssaiBorne, CLES_ESSAI_DEPOT } from './agence-depot.js';

export const FONCTION_COMPTER = 'factures_compter';
export const FONCTION_INTERRUPTEUR = 'sans_validation_actif';
export const VUE_POINTS_ACQUITTES = 'v_factures_points_acquittes';

export const MESSAGE_COMPTAGE_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base (migration 145).';
export const MESSAGE_COMPTAGE_PAS_BRANCHE = 'Ce geste n’est pas encore branché sur ce serveur.';
export const MESSAGE_REOUVERTURE_RETIREE = 'Recharge la page : une facture ne se rouvre plus. Corrige-la directement, ou rejette-la.';
export const MESSAGE_ESSAI_COMPTAGE_RESERVE = 'Seul l’administrateur peut lancer cet essai.';
export const MESSAGE_ESSAI_LECTURE_PARTIELLE = 'Une lecture a échoué : l’essai n’a rien compté, réessaie dans un instant.';
export const MESSAGE_CONTROLE_NON_FAIT = 'Un contrôle n’a pas pu être fait : réessaie.';

/** Un refus de la porte à rendre TEL QUEL (statut, code, phrase) : `traduireErreurAchats` ne le remplace pas par « demande invalide ». */
export class RefusComptage extends ErreurPorte {
  constructor(statut, code, message) { super(statut, code, message); this.name = 'RefusComptage'; }
}

/** Les raisons d'une facture PAS comptée, une phrase chacune (aucun code montré à la personne). Une raison inconnue : la phrase générale. */
export const MESSAGES_PAS_COMPTEE = Object.freeze({
  pas_allume: 'Ce geste n’est pas encore en service.',
  voie_refusee: 'L’agence d’une facture se choisit à l’écran ou par l’assistant d’une personne.',
  personne_obligatoire: 'L’agence d’une facture se choisit à l’écran ou par l’assistant d’une personne.',
  facture_introuvable: 'Facture introuvable : recharge la page.',
  facture_rejetee: 'Cette facture est rejetée : elle ne compte pas.',
  agence_a_choisir: 'Choisis d’abord l’agence du fournisseur.',
  meme_facture_a_trancher: 'Réponds d’abord à la question « C’est la même facture ? » sur cette facture.', // 189
  meme_facture_confirmee: 'Tu as dit que c’est la même facture qu’une autre : une seule des deux compte. Pour faire compter celle-ci, rejette d’abord l’autre. Si ce sont deux factures différentes : ouvre la facture reçue et clique « Ce sont deux factures différentes » (par l’assistant : defaire_meme_facture_achat).', // 191
  agence_autre_fournisseur: 'Cette agence est celle d’un autre fournisseur : choisis une agence de ce fournisseur.', // 191
  saisie_en_double: 'Tu as déjà saisi cette facture (même fournisseur, même montant, même date). Si ce sont bien deux factures, acquitte le point « Doublon » ; sinon, rejette-la.', // 191, mots d'A4
  controles_a_passer: 'La saisie ne compte pas toute seule : quand le PDF sera lu, ouvre-la et choisis (ou confirme) son agence pour la faire compter.', // 196 : dit après un « Oui » (la base ne fait plus compter seule)
  agence_introuvable: 'Cette agence n’existe pas : choisis-en une autre, ou crée-la d’abord.',
  agence_inactive: 'Cette agence n’est plus active : choisis une autre agence.',
  iban_faux_ailleurs_non_acquitte: 'L’IBAN de cette facture a été déclaré faux pour un autre fournisseur : vérifie ce point dans l’étape « Contrôles », ou acquitte-le.',
  doublon_meme_numero: 'Une autre facture de ce fournisseur porte déjà ce numéro : corrige le numéro, ou rejette la facture en double.',
  ligne_sans_designation: 'Une ligne de cette facture n’a pas de désignation : donne-lui un nom, ou mets son montant et son prix à 0.',
  rattachement_impossible: 'Les lignes de cette facture n’ont pas pu être reliées aux articles du fournisseur : vérifie l’agence.',
  controle_non_fait: MESSAGE_CONTROLE_NON_FAIT,
  pas_lue: 'Cette facture n’est pas encore lue : les contrôles se font après la lecture.',
  non_facture: 'Ce document ne semble pas être une facture. Si c’en est une, dis-le dans l’étape « Contrôles ».',
});
export const MESSAGE_PAS_COMPTEE = 'Cette facture ne compte pas encore : recharge la page.';

const CODE_SIMPLE = /^[a-z][a-z0-9_]{1,59}$/;
// Le code d'un point ou d'un avertissement : celui de l'écran, qui peut porter un tiret (« nom-fournisseur », decision.js).
const CODE_DE_POINT = /^[a-z][a-z0-9_-]{1,59}$/;
export const POINTS_MAX = 20;
const pasComptee = (raison, plus = {}) => ({ comptee: false, deja: false, raison, ...plus });

export const SQL_INTERRUPTEUR = `select public.${FONCTION_INTERRUPTEUR}() as actif`;
export const SQL_VERROU_FICHE = 'select 1 as la from public.factures_identite where id = $1::uuid for update';
/** Les acquittements en vigueur d'une facture ; lue par le comptage et par l'assistant (assistant-achats.js). */
export const SQL_POINTS_ACQUITTES = `select id, controle, etat_constate, constat, autre_facture_id, raison, cree_le, cree_par, par_ou from public.${VUE_POINTS_ACQUITTES} where facture_id = $1::uuid order by controle`;

/** 29/12/2026 : parmi des factures voisines, celles au point « IBAN » acquitté (assistant-achats.js, contexte). */
export const SQL_IBANS_ACQUITTES = `select facture_id, controle from public.${VUE_POINTS_ACQUITTES} where controle = 'iban' and facture_id = any($1::uuid[])`;

/** 179 : les bons de cette facture dont le BL est aussi sur une autre facture. Base sans la vue : undefined (pas de contrôle), aucune requête. Une panne remonte à l'appelant. */
export const VUE_BONS_DEJA = 'v_bons_deja_factures';
export const SQL_BONS_DEJA = `select bon_numero, autre_facture_id, autre_facture_numero from public.${VUE_BONS_DEJA} where facture_id = $1::uuid order by bon_numero, bl_recu_id`;
export const lireBonsDeja = async (cx, cat, factureId) => (cat?.relations?.get?.(VUE_BONS_DEJA) ? (await cx.interroger(SQL_BONS_DEJA, [factureId]))?.rows ?? null : undefined);

/**
 * A4 (24/12/2026) : une saisie encore SANS PDF passe les mêmes contrôles que toute facture (lus par `contexte`, qui dit `ctx.sansPdf`). Elle demande le verrou de 189
 * (facture_meme_a_trancher, dans factures_compter) : sur une base qui ne l'a pas, elle reste « pas encore lue », sinon la saisie et la vraie facture compteraient toutes deux.
 */
export const FONCTION_VERROU_MEME = 'facture_meme_a_trancher';
export const SQL_MEME_A_TRANCHER = `select public.${FONCTION_VERROU_MEME}($1::uuid) as oui`;
export const FONCTION_MEME_CONFIRMEE = 'facture_meme_confirmee'; // 191
export const SQL_MEME_CONFIRMEE = `select public.${FONCTION_MEME_CONFIRMEE}($1::uuid) as oui`;
export const FONCTION_AGENCE_SAISIE = 'agence_du_fournisseur_saisi'; // 191
export const SQL_AGENCE_SAISIE = `select public.${FONCTION_AGENCE_SAISIE}($1::uuid, $2::uuid) as oui`;
const POINT_AIDE = 'comptage_aide';
// F1 : une SEULE règle pour les deux portes (`poser_agence`, `choisir_agence_facture`) : la facture avec le SIREN AFFICHÉ (comme l'écran), l'agence FINALE (cible d'une fusion).
export const SQL_FOURNISSEUR_DE_L_AGENCE = `select f.fournisseur, f.fournisseur_siren, f.etablissement_id, f.extraction, fo.nom, fo.siren, e.siret
  from public.factures f, public.etablissements_fournisseur a
  join public.etablissements_fournisseur e on e.id = coalesce(a.fusionne_dans, a.id)
  left join public.fournisseurs fo on fo.id = e.fournisseur_id
 where f.id = $1::uuid and a.id = $2::uuid`;
export const SQL_SIREN_AFFICHE = 'select siren_saisi_a_la_main, fournisseur_siren_affiche, fournisseur_siret_affiche from public.v_factures_corrections_etat where facture_id = $1::uuid';
export async function agenceRefusee(cx, cat, factureId, agenceId) {
  const r = (await cx.interroger(SQL_FOURNISSEUR_DE_L_AGENCE, [factureId, agenceId]))?.rows?.[0];
  if (!r) return false; // facture ou agence introuvable : la base a son propre refus nommé
  const etat = cat?.relations?.get?.('v_factures_corrections_etat') ? (await cx.interroger(SQL_SIREN_AFFICHE, [factureId]))?.rows?.[0] : null;
  return agenceDUnAutreFournisseur(avecSirenAffiche(r, etat), { id: agenceId, siret: r.siret, fournisseur: { nom: r.nom, siren: r.siren } });
}
/**
 * Une aide de 189 ou 191 qui répond oui ou non, sous un point de reprise : juste après un retour arrière, le catalogue (gardé quelques minutes) la dit encore là.
 * « Fonction inconnue » (42883) veut dire ABSENTE : faux, et la fiche s'ouvre (même parade que sansValidationActif). Toute autre erreur remonte.
 */
async function aideDitOui(cx, sql, factureId) {
  await cx.interroger(`savepoint ${POINT_AIDE}`, []);
  try {
    const res = await cx.interroger(sql, [factureId]);
    await cx.interroger(`release savepoint ${POINT_AIDE}`, []);
    return res?.rows?.[0]?.oui === true;
  } catch (e) {
    await cx.interroger(`rollback to savepoint ${POINT_AIDE}`, []);
    await cx.interroger(`release savepoint ${POINT_AIDE}`, []);
    if (e?.code === '42883') return false;
    throw e;
  }
}
/** 189 : la question « C'est la même facture ? » (ou sa réponse « Oui ») qui retient cette facture, AVANT ses contrôles : la raison, sinon null (ou base sans 189). */
async function raisonMeme(cx, cat, factureId) {
  if (!cat?.fonctions?.has?.(FONCTION_VERROU_MEME)) return null;
  if (await aideDitOui(cx, SQL_MEME_A_TRANCHER, factureId)) return 'meme_facture_a_trancher';
  // 191 : une personne a déjà répondu « Oui » : l'autre facture garde la place, dit dès l'ouverture (et pas seulement au refus du comptage).
  if (cat.fonctions.has(FONCTION_MEME_CONFIRMEE) && await aideDitOui(cx, SQL_MEME_CONFIRMEE, factureId)) return 'meme_facture_confirmee';
  return null;
}
/** La même, en phrase (assistant). */
export async function pourquoiSansControles(cx, cat, factureId) {
  const raison = await raisonMeme(cx, cat, factureId);
  return raison ? MESSAGES_PAS_COMPTEE[raison] : null;
}

/** 145 est-elle installée (fonctions vues dans le catalogue du rôle, avant toute requête : une requête en échec ferait échouer les suivantes) ? */
export const comptageInstalle = (cat) => cat?.fonctions?.has?.(FONCTION_COMPTER) === true && cat.fonctions.has(FONCTION_INTERRUPTEUR);

/**
 * L'interrupteur de l'espace : vrai seulement si la base a 145 ET qu'il est allumé. Base sans 145 : éteint (tout marche comme avant).
 * Lu sous un POINT DE REPRISE (relecture Fable du 22/12) : le catalogue de la porte est gardé quelques minutes en mémoire ; juste après le retour arrière
 * (`145-revenir.sql`), il dit encore « la fonction existe » alors qu'elle n'existe plus. L'erreur « fonction inconnue » (42883) de cette lecture est alors annulée par le
 * point de reprise (la transaction de « accepter » ou de « rouvrir » continue) et veut dire ÉTEINT. Toute autre erreur remonte : la porte la traduit.
 */
export const POINT_INTERRUPTEUR = 'comptage_interrupteur';
export async function sansValidationActif(cx, cat) {
  if (!cat?.fonctions?.has?.(FONCTION_INTERRUPTEUR)) return false;
  await cx.interroger(`savepoint ${POINT_INTERRUPTEUR}`, []);
  try {
    const res = await cx.interroger(SQL_INTERRUPTEUR, []);
    await cx.interroger(`release savepoint ${POINT_INTERRUPTEUR}`, []);
    return res?.rows?.[0]?.actif === true;
  } catch (e) {
    await cx.interroger(`rollback to savepoint ${POINT_INTERRUPTEUR}`, []);
    await cx.interroger(`release savepoint ${POINT_INTERRUPTEUR}`, []);
    if (e?.code === '42883') return false; // fonction absente (retour arrière tout juste joué) : éteint, sans erreur
    throw e;
  }
}

/**
 * Essaie de faire compter une facture avec l'agence choisie, DANS la transaction de la porte (`cx`, `cat` : rôle porte, voie et personne posées par la porte).
 * `contexte(cx, cat, factureId, agenceId)` (assistant-achats.js, contexteComptage) rend { facture, agence, ctx, test, identite } lus comme la fiche, ou { facture: null }.
 * Rend TOUJOURS { comptee, deja, raison, points?, avertissements? } ; ne lève que « pas installé » (base sans 145 ou sans 142) et les erreurs de la base que la porte traduit
 * (interblocage, délai dépassé…).
 */
export async function essayerDeCompter(cx, cat, { factureId, agenceId, qui }, { contexte }) {
  if (!comptageInstalle(cat) || !cat?.relations?.get?.(VUE_POINTS_ACQUITTES)) throw new ErreurPorte(404, 'fonction_inconnue', 'Fonction inconnue.');
  if (!(await sansValidationActif(cx, cat))) return pasComptee('pas_allume');
  const compter = async () => {
    const r = sqlRpc(FONCTION_COMPTER, { p_facture_id: factureId, p_etablissement_id: agenceId, p_qui: qui }, cat);
    return resultatRpc(r.forme, (await cx.interroger(r.sql, r.valeurs))?.rows ?? []);
  };
  // Le verrou de la fiche AVANT de relire : une correction faite en même temps attend la fin, ou passe avant le recalcul (jamais entre le recalcul et le comptage).
  const verrou = await cx.interroger(SQL_VERROU_FICHE, [factureId]);
  if (!verrou?.rows?.length) return pasComptee('facture_introuvable');

  // Les lectures du recalcul, sous un point de reprise : une lecture en échec ne casse pas la transaction, et ne donne JAMAIS un vert par défaut.
  let lu = null;
  let acquittes = null;
  let bonsAilleurs;
  await cx.interroger('savepoint comptage_lectures');
  try {
    lu = await contexte(cx, cat, factureId, agenceId);
    acquittes = (await cx.interroger(SQL_POINTS_ACQUITTES, [factureId]))?.rows ?? null;
    bonsAilleurs = await lireBonsDeja(cx, cat, factureId);
    await cx.interroger('release savepoint comptage_lectures');
  } catch {
    await cx.interroger('rollback to savepoint comptage_lectures');
    await cx.interroger('release savepoint comptage_lectures');
    return pasComptee('controle_non_fait');
  }
  // A4 : la saisie sans PDF (et le verrou de 189) : mêmes contrôles, sur ce qui a été tapé.
  const sansPdf = lu?.ctx?.sansPdf === true && cat.fonctions.has(FONCTION_VERROU_MEME);
  // Les couples « Non, ce sont deux factures » voyagent à côté de la fiche (ctx.refusMeme) : sans eux, « Doublon » resterait allumé sans rien à acquitter (saisie comme facture reçue).
  const f = lu?.facture ? { ...lu.facture, ...(sansPdf ? { sans_pdf: true } : {}), ...(lu.ctx?.refusMeme ? { refus_meme: lu.ctx.refusMeme } : {}) } : null;
  if (!f) return pasComptee('facture_introuvable');
  // Déjà décidée : la base répond (déjà comptée : rien d'écrit ; rejetée : refus nommé).
  if (f.statut !== 'a_valider') return compter();
  if (!lu.ctx || !Array.isArray(acquittes)) return pasComptee('controle_non_fait');
  // A4 : sur une saisie sans PDF, la question passe avant les contrôles (jamais « 1 point à vérifier » tant qu'elle attend).
  if (sansPdf) { const raison = await raisonMeme(cx, cat, factureId); if (raison) return pasComptee(raison); }
  // R13 (194) : PDF joint illisible : aucune lecture pour l'arrêter, l'agence reste celle du fournisseur saisi (règle de 191 pour une saisie sans PDF, que la base ne pose plus une fois le fichier rangé).
  if (sansPdf && f.extraction_erreur && agenceId && cat.fonctions.has(FONCTION_AGENCE_SAISIE)
    && (await cx.interroger(SQL_AGENCE_SAISIE, [factureId, agenceId]))?.rows?.[0]?.oui === false) return pasComptee('agence_autre_fournisseur');

  // B1a : l'agence est un contrôle comme les autres ; ici, c'est celle que la personne vient de choisir (sa fiche seule est lue). Une agence inconnue garde son refus nommé.
  if (agenceId && lu.agence === null) return pasComptee('agence_introuvable');
  if (agenceId && await agenceRefusee(cx, cat, factureId, agenceId)) return pasComptee('agence_autre_fournisseur'); // F1
  const agences = lu.agence ? [lu.agence] : agenceId ? null : [];
  let controles;
  try {
    // Les MÊMES options que la fiche (lireFacture) ; `pointsAcquittes` : les acquittements en vigueur (142) : un point acquitté est passé (controles.js, appliquerAcquittements).
    controles = controlerFacture(f, lu.ctx.meme, lu.ctx.lignes, lu.identite === undefined ? IDENTITE_ILLISIBLE : lu.identite, {
      contenu: { ...lu.ctx.contenu, test: lu.test === true }, ibansReconnus: lu.ctx.ibansReconnus, testsIllisibles: lu.ctx.testsIllisibles,
      ...(lu.ctx.memesDoublon !== undefined ? { memesDoublon: lu.ctx.memesDoublon } : {}), memesNumeroSansSiren: lu.ctx.memesNumeroSansSiren,
      pointsAcquittes: acquittes, bonsAilleurs, agences, agenceChoisie: agenceId ?? null,
    });
  } catch { return pasComptee('controle_non_fait'); }
  if (!passeLesControles(controles, f)) {
    const pourquoi = pourquoiPasEncore(f, controles);
    if (pourquoi?.code === 'points') {
      let points = [];
      try { points = pointsAffiches(controles).map((p) => ({ code: p.code, niveau: p.niveau, message: p.message })); } catch { points = []; }
      return pasComptee('controles', { points, message: pourquoi.phrase });
    }
    return pasComptee(pourquoi?.code ?? 'controle_non_fait');
  }
  const rendu = await compter();
  // L'alerte « nom du fournisseur différent de l'agence » : dite, elle ne bloque pas (l'humain a le dernier mot).
  let nom = null;
  try { nom = alerteNomFournisseur(f.fournisseur, lu.agence?.fournisseur?.nom); } catch { nom = null; }
  return rendu && typeof rendu === 'object' && rendu.comptee === true && nom ? { ...rendu, avertissements: [{ code: nom.code, message: nom.message }] } : rendu;
}

export const SQL_AGENCE_DE_LA_FICHE = 'select etablissement_id from public.factures where id = $1::uuid';
const POINT_SAISIE = 'comptage_saisie';
// Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (l'appelant recommence), jamais changés en raison.
const ERREURS_A_REFAIRE = Object.freeze(['40001', '40P01', '57014', '55P03', '25P02']);
/**
 * A4 : après une saisie ou un « Non » où la base répond `controles_a_passer` (196), le MÊME comptage que l'écran, avec l'agence de la fiche, DANS la même transaction. Sous un point
 * de reprise : un refus de la base (chantier terminé…) n'annule jamais la saisie ni le « Non », il est nommé. Rend `rendu` complété : compte, raison, message, points.
 */
export async function compterApresSaisie(cx, cat, rendu, { factureId, qui }, { contexte }) {
  await cx.interroger(`savepoint ${POINT_SAISIE}`, []);
  try {
    const agenceId = (await cx.interroger(SQL_AGENCE_DE_LA_FICHE, [factureId]))?.rows?.[0]?.etablissement_id ?? null;
    const r = reponseComptage(await essayerDeCompter(cx, cat, { factureId, agenceId, qui }, { contexte }));
    await cx.interroger(`release savepoint ${POINT_SAISIE}`, []);
    return { ...rendu, compte: r.comptee, raison: r.raison, message: r.message, points: r.points };
  } catch (e) {
    await cx.interroger(`rollback to savepoint ${POINT_SAISIE}`, []);
    await cx.interroger(`release savepoint ${POINT_SAISIE}`, []);
    if (ERREURS_A_REFAIRE.includes(e?.code)) throw e;
    const raison = e?.code === '23505' ? 'doublon_meme_numero' : CODE_SIMPLE.test(e?.detail ?? '') ? e.detail : 'controle_non_fait';
    return { ...rendu, compte: false, raison };
  }
}

/**
 * La réponse de `choisir_agence_facture` en LISTE BLANCHE : comptee et deja (booléens), raison (code simple ou null), message (la phrase de la raison), points (20 au plus :
 * code, niveau orange ou rouge, phrase) et avertissements (code, phrase). Jamais une valeur inattendue rendue à l'écran ou à l'assistant.
 */
export function reponseComptage(rendu) {
  const r = { ok: true, comptee: false, deja: false, raison: null, points: [], avertissements: [] };
  if (!rendu || typeof rendu !== 'object' || Array.isArray(rendu)) return { ...r, raison: 'controle_non_fait', message: MESSAGE_CONTROLE_NON_FAIT };
  r.comptee = rendu.comptee === true;
  r.deja = rendu.deja === true;
  const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null);
  const liste = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object' && typeof x.code === 'string' && CODE_DE_POINT.test(x.code) && texte(x.message)).slice(0, POINTS_MAX);
  if (!r.comptee) {
    r.raison = typeof rendu.raison === 'string' && CODE_SIMPLE.test(rendu.raison) ? rendu.raison : 'controle_non_fait';
    r.message = r.raison === 'controles' ? (texte(rendu.message) ?? MESSAGE_PAS_COMPTEE) : (MESSAGES_PAS_COMPTEE[r.raison] ?? MESSAGE_PAS_COMPTEE);
    r.points = liste(rendu.points).map((p) => ({ code: p.code, niveau: p.niveau === 'rouge' ? 'rouge' : 'orange', message: texte(p.message) }));
  } else {
    r.avertissements = liste(rendu.avertissements).map((a) => ({ code: a.code, message: texte(a.message) }));
  }
  return r;
}

// ------------------------------------------------------------------ L'essai chiffré (lecture seule, nombres seulement)
const REGLES_AGENCE = Object.freeze(['regle_1', 'regle_2', 'regle_3', 'regle_4', 'aucune']);

/**
 * Par QUELLE règle l'écran trouve-t-il l'agence d'une facture ? La règle elle-même le dit (`preselectionAgenceAvecRegle`, agences.js, jamais recopiée ici), garde-fou du dépôt
 * compris (AG-C) : une agence d'une autre ville que le dépôt lu compte dans « aucune ». `memes` null : pas de règle 4.
 * Rend 'regle_1' | 'regle_2' | 'regle_3' | 'regle_4' | 'aucune'.
 */
export function regleAgence(extraction, agences, memes) {
  const trouvee = preselectionAgenceAvecRegle(extraction, agences, Array.isArray(memes) ? memes : null);
  return trouvee ? `regle_${trouvee.regle}` : 'aucune';
}

/** Les agences de l'espace avec le SIREN de leur fournisseur, lues comme la fiche (donnees-examiner.js). Une lecture coupée ou en échec : ErreurLecturePartielle. */
async function lireAgencesEssai(client) {
  const ag = await client.lire('etablissements_fournisseur', { colonnes: ['id', 'fournisseur_id', 'siret', 'ville', 'actif', 'fusionne_dans'], tri: ['id'] });
  const fo = await client.lire('fournisseurs', { colonnes: ['id', 'siren'], tri: ['id'] });
  if (ag?.tronque || fo?.tronque || !Array.isArray(ag?.lignes) || !Array.isArray(fo?.lignes)) throw new ErreurLecturePartielle('agences');
  const parId = new Map(fo.lignes.map((x) => [x.id, x]));
  return ag.lignes.map((a) => ({ ...a, fournisseur: parId.get(a.fournisseur_id) ?? null }));
}

/**
 * L'essai chiffré, DANS une transaction en lecture seule (`cx`, `cat`). `identite` : l'identité de l'espace (même règle que l'écran) ; `calculer(client, identite)` : le calcul
 * de la liste en mode strict (remplacé seulement dans les tests). Rend des NOMBRES seulement. Une lecture en échec arrête tout (ErreurLecturePartielle) : jamais un nombre
 * d'après des données partielles.
 */
export async function compterEssai(cx, cat, { identite, calculer = calculerParDefaut }) {
  const brut = clientServeur(cx, cat);
  const { client, pannes } = surveillerLectures(brut);
  let calcul;
  let agences;
  try {
    calcul = await calculer(client, identite);
    agences = await lireAgencesEssai(client);
  } catch (e) {
    if (e instanceof ErreurLecturePartielle || e instanceof ErreurPorte) throw e;
    throw new ErreurLecturePartielle('lecture');
  } finally { await brut.fermer(); }
  if (pannes.size) throw new ErreurLecturePartielle([...pannes].sort().join(', '));
  // AD3 (critère 11) : ce que la passe de l'agence trouvée rangerait, par raison, avec les MÊMES lectures et la MÊME règle que la passe (agence-depot.js) : le scan affiché,
  // les agences du fournisseur de la facture (avec leur code postal si 149 est installée), les villes vues pour chaque SIRET. Lecture seule ; marche sans 149 ni 152.
  // Relecture du 22/12 : une erreur ou plus de 10 s ne font jamais tomber l'essai : depot_mesure faux, les autres nombres restent.
  const depot = await mesurerAgencesEssaiBorne(cx);
  const liste = Array.isArray(calcul?.liste) ? calcul.liste : [];
  const complete = calcul?.complete === true;
  const vides = () => Object.fromEntries(REGLES_AGENCE.map((k) => [k, 0]));
  const nombres = { a_traiter: 0, passent: 0, agence: vides(), agence_parmi_passent: vides(), liste_complete: complete, depot: depot.comptes, depot_mesure: depot.mesure === true };
  // La règle 4 (dernière agence utilisée) lit les factures qui comptent du même SIREN : seulement si la liste est complète (sinon on ne devine pas).
  const parSiren = new Map();
  if (complete) {
    for (const x of liste) {
      if (x?.statut !== 'acceptee' || !x.etablissement_id || !x.fournisseur_siren) continue;
      (parSiren.get(x.fournisseur_siren) ?? parSiren.set(x.fournisseur_siren, []).get(x.fournisseur_siren)).push(x);
    }
  }
  for (const f of liste) {
    if (f?.statut !== 'a_valider') continue;
    nombres.a_traiter += 1;
    const passe = calcul?.pastilles?.[f.id]?.niveau === 'ok';
    if (passe) nombres.passent += 1;
    let regle = 'aucune';
    try {
      const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
      regle = regleAgence(f.extraction ?? null, agences, complete ? (parSiren.get(siren) ?? []) : null);
    } catch { regle = 'aucune'; }
    nombres.agence[regle] += 1;
    if (passe) nombres.agence_parmi_passent[regle] += 1;
  }
  return nombres;
}

/** La réponse de `compter_essai` en LISTE BLANCHE : des entiers positifs et un booléen, rien d'autre. */
export function reponseEssaiComptage(rendu) {
  const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const regles = (o) => Object.fromEntries(REGLES_AGENCE.map((k) => [k, n(o?.[k])]));
  return { ok: true, essai: true, a_traiter: n(rendu?.a_traiter), passent: n(rendu?.passent), agence: regles(rendu?.agence), agence_parmi_passent: regles(rendu?.agence_parmi_passent),
    liste_complete: rendu?.liste_complete === true,
    // AD3 : la règle du dépôt, des entiers par raison (liste blanche : les 8 raisons et « sans_depot_lu ») ; depot_mesure faux = base sans les fonctions de 074 et 104.
    depot: Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, n(rendu?.depot?.[k])])), depot_mesure: rendu?.depot_mesure === true };
}

/** Les nombres d'un essai pour le JOURNAL du serveur (à plat) : jamais autre chose que des nombres. */
export function nombresEssaiPourJournal(rendu) {
  const r = reponseEssaiComptage(rendu);
  return { a_traiter: r.a_traiter, passent: r.passent, ...Object.fromEntries(REGLES_AGENCE.map((k) => [`agence_${k}`, r.agence[k]])),
    ...Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [`depot_${k}`, r.depot[k]])) };
}

/** L'identité attendue de l'espace, même règle que l'écran et l'assistant ; une lecture en échec : « illisible » (le contrôle « Destinataire » n'est alors jamais vert). */
export async function identiteAttendueEssai(lireIdentite) {
  try {
    const { fiche = null, ancien = null, incomplet = false } = (await lireIdentite?.()) ?? {};
    return identiteDestinataire(fiche, ancien) ?? (incomplet ? IDENTITE_ILLISIBLE : null);
  } catch { return IDENTITE_ILLISIBLE; }
}
