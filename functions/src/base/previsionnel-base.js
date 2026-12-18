// Module Prévisionnel, PR 5 : le SERVICE de la porte (route /action/<nom> de porte-base.js, mécanisme générique « services d'écran »). Modèle : base/tresorerie-base.js (droits) et base/ajout-facture.js (fichier reçu en base64).
// Une action par geste, toutes préfixées `previsionnel_`, lectures comprises (l'écran ne lit AUCUNE table en direct : rien n'est ajouté à LECTURES_NAVIGATEUR ni à LECTURES_ASSISTANT). Aucun outil MCP,
// aucune action pour n8n : les chiffres contiennent des salaires.
// Deux barrières : (1) le SERVEUR vérifie la PERSONNE (comptes_previsionnel ou comptes_jerome_seul de la fiche de la maison), AVANT de lire la configuration et d'ouvrir la base ; (2) la BASE vérifie le
// RÔLE (`porte`) et la VOIE (`ecran`) : règle de sécurité par ligne et fonctions de la migration 081. Elle ne connaît aucune liste de personnes.
// Les règles du montant (qui, quand, par où, ancienne valeur lue sous verrou) sont dans les fonctions de la base ; la lecture du tableau, le rapprochement et la balance sont les PR 1 à 3 (functions/src/previsionnel/) ;
// base/previsionnel-gestes.js relie le tout. Montants : CENTIMES entiers à l'entrée et à la sortie ; la base les garde en euros (numeric), la conversion se fait dans base/previsionnel-gestes.js.
// Fichiers : rangés par CE service seul, dans `previsionnel/` (jamais dans DOSSIERS de porte-base.js : signer, deposer et lien le refusent), rendus seulement par lire_document et telecharger_fichier.
// Le journal du serveur ne reçoit JAMAIS un montant, un nom de personne, un nom de fichier ni un contenu : { evenement, action, statut, code, dureeMs }.
import { creerAccesBase, UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { creerContexteBulletins, ecrireCouts } from './previsionnel-bulletins.js';
import { creerContexteBalance, lireParLeCode, ecrireCouts as ecrireCoutsBalance } from './previsionnel-balance-pdf.js';
import { emailDans } from '../securite/reglages-maison.js';
import { lireClasseur } from '../previsionnel/index.js';
import { refus, traduireErreur } from './previsionnel-erreurs.js';
import * as G from './previsionnel-gestes.js';
import { cibleDuRattrapage, prelireRattrapage, rattraperReperes } from './previsionnel-rattrapage.js';

export const PREFIXE_PREVISIONNEL = 'previsionnel_';
export const VOIES_PREVISIONNEL = Object.freeze(['navigateur']);
export const TAILLE_MAX_FICHIER = G.TAILLE_MAX;
export const MONTANT_MAX = 99_999_999_999_999;   // 999 999 999 999,99 € en centimes (12 chiffres avant la virgule)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const TYPES = Object.freeze({
  annee: (v) => Number.isInteger(v) && v >= 2000 && v <= 2100,
  mois: (v) => Number.isInteger(v) && v >= 1 && v <= 12,
  uuid: (v) => typeof v === 'string' && UUID.test(v),
  centimes: (v) => Number.isSafeInteger(v) && Math.abs(v) <= MONTANT_MAX,
  centimes_ou_vide: (v) => v === null || (Number.isSafeInteger(v) && Math.abs(v) <= MONTANT_MAX),
  nom: (v) => typeof v === 'string' && v.trim().length >= 1 && v.length <= 255 && !v.includes('\u0000'),
  contenu: (v) => typeof v === 'string' && v.length > 0 && v.length <= Math.ceil(TAILLE_MAX_FICHIER / 3) * 4 && v.length % 4 === 0 && BASE64.test(v),
  booleen: (v) => typeof v === 'boolean',
  genre_document: (v) => v === 'bulletin' || v === 'balance',
  reponse_fichier: (v) => v === 'c_est_bon' || v === 'revenir',
  reponse_question: (v) => (typeof v === 'string' && v.length <= 200) || (v !== null && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= 5000),
});
/** La forme de chaque demande : clés obligatoires et facultatives avec leur type. Toute autre clé est refusée (`demande_invalide`). Liste fermée des actions = les clés de ce tableau. */
export const FORMES = Object.freeze({
  previsionnel_lire_etat: { facultatives: { annee: 'annee', mois: 'mois' } },
  previsionnel_deposer_fichier: { obligatoires: { nom: 'nom', contenu: 'contenu' }, facultatives: { confirmer_ancien: 'booleen' } },
  previsionnel_confirmer_fichier: { obligatoires: { changement_id: 'uuid', reponse: 'reponse_fichier' }, facultatives: { confirme: 'booleen' } },
  previsionnel_deposer_document: { obligatoires: { genre: 'genre_document', nom: 'nom', contenu: 'contenu', annee: 'annee', mois: 'mois' }, facultatives: { confirme: 'booleen' } },
  previsionnel_retirer_document: { obligatoires: { document_id: 'uuid' }, facultatives: { confirme: 'booleen' } },
  previsionnel_choisir_doublon: { obligatoires: { document_id: 'uuid' }, facultatives: { confirme: 'booleen' } },
  previsionnel_changer_montant: { obligatoires: { ligne_id: 'uuid', mois: 'mois', montant: 'centimes_ou_vide', ancienne_vue: 'centimes_ou_vide' }, facultatives: { confirme: 'booleen' } },
  previsionnel_revenir_valeur_lue: { obligatoires: { ligne_id: 'uuid', mois: 'mois' }, facultatives: { confirme: 'booleen' } },
  previsionnel_valider_mois: { obligatoires: { annee: 'annee', mois: 'mois' } },
  previsionnel_rouvrir_mois: { obligatoires: { annee: 'annee', mois: 'mois' } },
  previsionnel_repondre_question: { obligatoires: { question_id: 'uuid', reponse: 'reponse_question' }, facultatives: { confirme: 'booleen' } },
  previsionnel_lire_historique_case: { obligatoires: { ligne_id: 'uuid', mois: 'mois' } },
  previsionnel_lire_origine_case: { obligatoires: { ligne_id: 'uuid', mois: 'mois' } },
  previsionnel_rattraper_reperes: { obligatoires: { document_id: 'uuid' }, facultatives: { essai: 'booleen', refaire: 'booleen' } },   // PR 12b : range les repères d'un document lu avant la migration 125 (titulaires seulement)
  previsionnel_lire_mois_document: { obligatoires: { document_id: 'uuid' } },
  previsionnel_lire_document: { obligatoires: { document_id: 'uuid' } },
  previsionnel_telecharger_fichier: { facultatives: { annee: 'annee' } },
  previsionnel_exporter: {},
});
export const ACTIONS_PREVISIONNEL = Object.freeze(Object.keys(FORMES));
/** Les actions qui ne font que lire : transaction en lecture seule. */
const LECTURES = Object.freeze(['previsionnel_lire_etat', 'previsionnel_lire_historique_case', 'previsionnel_lire_origine_case', 'previsionnel_lire_mois_document', 'previsionnel_lire_document', 'previsionnel_telecharger_fichier', 'previsionnel_exporter']);

const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);

/** Contrôle la forme d'une demande (clés connues, types, bornes). Lève `demande_invalide`. Rend les valeurs. */
export function verifierDemande(action, demande) {
  const forme = FORMES[action];
  if (!forme || !objetSimple(demande)) throw refus(400, 'demande_invalide');
  const permises = { ...(forme.obligatoires ?? {}), ...(forme.facultatives ?? {}) };
  const valeurs = {};
  for (const [k, v] of Object.entries(demande)) {
    if (k === 'action') continue;
    if (!Object.hasOwn(permises, k) || v === undefined) throw refus(400, 'demande_invalide');
    if (!TYPES[permises[k]](v)) throw refus(400, 'demande_invalide');
    valeurs[k] = v;
  }
  for (const k of Object.keys(forme.obligatoires ?? {})) if (!Object.hasOwn(valeurs, k)) throw refus(400, 'demande_invalide');
  return valeurs;
}

/** Les octets d'un fichier envoyé en base64, contrôlés (taille, forme). */
function octetsDe(contenu, { excel = false } = {}) {
  const octets = Buffer.from(contenu, 'base64');
  if (octets.length === 0) throw refus(400, 'fichier_vide');
  if (octets.length > TAILLE_MAX_FICHIER) throw refus(413, 'fichier_trop_gros');
  const type = G.genreDeFichier(octets);
  if (excel && type !== 'xlsx') throw refus(422, 'pas_un_excel');
  if (!type) throw refus(422, 'type_inconnu');
  return octets;
}

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ; ouvrirConnexion(config) : async → { interroger, liberer } ;
 *  - stockage : { ecrire(bucket, nom, contenu, { contentType, remplacer }), lire(bucket, nom) } ;
 *  - comptesPrevisionnel, comptesTitulaires : les deux listes de personnes (fonctions asynchrones `comptesDe(...)`, ou des tableaux dans les essais) ; fiche illisible = liste vide = refus ;
 *  - maintenant, journal(evenement).
 * Rend `{ executer(appelant, demande), actions, prefixe, ecranSeulement: true }` ; `appelant` = { voie, email } reçu de la porte (jamais lu dans le corps).
 */
export function creerServicePrevisionnel({ lireConfiguration, ouvrirConnexion, stockage, comptesPrevisionnel, comptesTitulaires, lireSecret = null, creerClient = undefined, modele = undefined, creerClientBalance = undefined, modeleBalance = undefined, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const action = ACTIONS_PREVISIONNEL.includes(demande?.action) ? demande.action : null;
    const noter = (statut, code) => journal({ evenement: 'previsionnel_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action : AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_PREVISIONNEL.includes(appelant?.voie)) refuser(refus(403, 'voie_refusee'));
    if (!action) refuser(refus(404, 'action_inconnue'));
    if (appelant.aBlanc === true) refuser(refus(400, 'essai_a_blanc_impossible'));
    // 2. La personne : sa liste (serveur). Fiche illisible = liste vide = refus.
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui || !qui.includes('@')) refuser(refus(403, 'previsionnel_droit_refuse'));
    const autorise = (await emailDans(comptesPrevisionnel, qui, 'minuscules')) || (await emailDans(comptesTitulaires, qui, 'minuscules'));
    if (!autorise) refuser(refus(403, 'previsionnel_droit_refuse'));
    // PR 12b : le rattrapage des repères relit des PDF de salaires : les titulaires seulement (la liste du module ne suffit pas), avant toute lecture de configuration ou de base.
    if (action === 'previsionnel_rattraper_reperes' && !(await emailDans(comptesTitulaires, qui, 'minuscules'))) refuser(refus(403, 'previsionnel_droit_refuse'));
    // 3. La forme de la demande, les fichiers reçus : toujours avant la base.
    let d, octets, classeur, pdfPrelu = null;
    try {
      d = verifierDemande(action, demande);
      if (action === 'previsionnel_deposer_fichier') {
        octets = octetsDe(d.contenu, { excel: true });
        classeur = lireClasseur(octets);
        if (!Number.isInteger(classeur.annee) || classeur.annee < 2000 || classeur.annee > 2100) throw refus(422, 'annee_introuvable');
      } else if (action === 'previsionnel_deposer_document') {
        octets = octetsDe(d.contenu);
        // PR 11 : une balance PDF est analysée ICI, avant d'ouvrir la transaction (l'analyse peut durer, la transaction ne doit pas attendre) ; sans la migration 086 le résultat ne sert pas
        if (d.genre === 'balance' && G.genreDeFichier(octets) === 'pdf') pdfPrelu = await lireParLeCode(octets);
      }
    } catch (e) { refuser(traduireErreur(e)); }

    let config;
    try { config = await lireConfiguration(); } catch { refuser(refus(503, 'porte_non_branchee')); }

    // 4. UNE transaction (rôle de la porte, voie de l'écran).
    // PR 10 : le contexte de lecture des bulletins ; PR 11 : celui de la lecture d'une balance PDF. La clé de chaque module n'est lue que si l'IA est vraiment demandée ; le coût de chaque appel est écrit après la transaction, sous la voie `robot_lecture`.
    const ia = creerContexteBulletins({ lireSecret, ...(creerClient ? { creerClient } : {}), ...(modele ? { modele } : {}), espace: config.espace });
    const iaBalance = creerContexteBalance({ lireSecret, ...(creerClientBalance ? { creerClient: creerClientBalance } : {}), ...(modeleBalance ? { modele: modeleBalance } : {}), espace: config.espace });
    const env = { config, stockage, qui, ia, iaBalance, pdfPrelu, prelu: null };
    const noterCouts = async () => {
      if (!ia.appels.length && !iaBalance.appels.length) return;
      try {
        await acces.dansTransaction(config, { voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE }, false, async (cx) => {
          await ecrireCouts(cx, config.espace, ia.appels);
          await ecrireCoutsBalance(cx, config.espace, iaBalance.appels);
        });
      }
      catch { journal({ evenement: 'previsionnel_action', action, statut: 'erreur', code: 'cout_ia_non_ecrit' }); }
    };
    // PR 12b (rattrapage) : le PDF du document est lu ICI, avant la transaction d'écriture (une première transaction en lecture seule donne seulement le chemin du fichier).
    if (action === 'previsionnel_rattraper_reperes') {
      try {
        const cible = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, true, (cx) => cibleDuRattrapage(cx, d.document_id));
        env.prelu = await prelireRattrapage(env, cible);
      } catch (e) { refuser(traduireErreur(e)); }
    }
    let resultat;
    try {
      resultat = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, LECTURES.includes(action), async (cx) => {
        if ((await G.lire(cx, 'installe'))[0]?.installe !== true) throw refus(503, 'non_installe');
        return gerer(cx, env, action, d, { octets, classeur });
      });
    } catch (e) {
      await noterCouts();   // un appel déjà payé est noté même si le geste est refusé
      refuser(traduireErreur(e));
    }
    await noterCouts();
    noter('ok');
    return resultat;
  }

  return { executer, actions: ACTIONS_PREVISIONNEL, prefixe: PREFIXE_PREVISIONNEL, ecranSeulement: true };
}

/** Ce que fait chaque action, dans la transaction ouverte (voir previsionnel-gestes.js). */
async function gerer(cx, env, action, d, { octets, classeur }) {
  switch (action) {
    case 'previsionnel_lire_etat': return G.lireEtat(cx, env, { annee: d.annee ?? null, mois: d.mois ?? null });
    case 'previsionnel_deposer_fichier': return G.deposerFichier(cx, env, { nom: d.nom, octets, classeur, confirmerAncien: d.confirmer_ancien });
    case 'previsionnel_confirmer_fichier': return G.confirmerFichier(cx, { changementId: d.changement_id, reponse: d.reponse, confirme: d.confirme });
    case 'previsionnel_deposer_document': return G.deposerDocument(cx, env, { genre: d.genre, nom: d.nom, octets, annee: d.annee, mois: d.mois, confirme: d.confirme });
    case 'previsionnel_retirer_document': return G.retirerDocument(cx, env, d.document_id, d.confirme);
    case 'previsionnel_choisir_doublon': return G.choisirDoublon(cx, env, d.document_id, d.confirme);
    case 'previsionnel_changer_montant': return G.changerMontant(cx, env, { ligneId: d.ligne_id, mois: d.mois, montant: d.montant, ancienneVue: d.ancienne_vue, confirme: d.confirme });
    case 'previsionnel_revenir_valeur_lue': return G.revenirValeurLue(cx, env, { ligneId: d.ligne_id, mois: d.mois, confirme: d.confirme });
    case 'previsionnel_valider_mois': return G.validerMois(cx, env, { annee: d.annee, mois: d.mois });
    case 'previsionnel_rouvrir_mois': { const r = await G.appeler(cx, 'f_rouvrir_mois', [d.annee, d.mois]); return { avertissements: r.avertissements ?? [] }; }
    case 'previsionnel_repondre_question': return G.repondreQuestion(cx, env, { questionId: d.question_id, reponse: d.reponse, confirme: d.confirme });
    case 'previsionnel_lire_historique_case': {
      await (async () => { if (!(await G.lire(cx, 'ligne_une', [d.ligne_id])).length) throw refus(404, 'ligne_introuvable'); })();
      const rows = await G.lire(cx, 'changements_case', [d.ligne_id, d.mois]);
      return { ligne_id: d.ligne_id, mois: d.mois, changements: rows.map((r) => ({ id: r.id, ancienne: G.centimes(r.ancienne), nouvelle: G.centimes(r.nouvelle), genre: r.genre, origine: r.origine, quand: r.cree_le, qui: r.cree_par, par_ou: r.par_ou, document_id: r.document_id, fichier_id: r.fichier_id })) };
    }
    case 'previsionnel_lire_origine_case': return G.lireOrigineCase(cx, { ligneId: d.ligne_id, mois: d.mois });
    case 'previsionnel_rattraper_reperes': return rattraperReperes(cx, env, { documentId: d.document_id, essai: d.essai !== false, refaire: d.refaire === true });
    case 'previsionnel_lire_mois_document': return G.lireMoisDocument(cx, env, d.document_id);
    case 'previsionnel_lire_document': return G.lireDocument(cx, env, d.document_id);
    case 'previsionnel_telecharger_fichier': return G.telechargerFichier(cx, env, { annee: d.annee ?? null });
    case 'previsionnel_exporter': return G.exporter(cx);
    default: throw refus(404, 'action_inconnue');
  }
}

