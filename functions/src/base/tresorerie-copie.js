// Module Trésorerie, PR 8 : la COPIE DE NUIT, partie indépendante du client (migration 085). Deux portes pour UN appelant, le « robot de copie » (voie `robot_copie` de porte-base.js, en-tête
// X-Porte-Cle-Copie, secret BASE_PORTE_COPIE) : `tresorerie_copie_fichier` (rend le fichier Excel du jour, même fabricant que le bouton « Excel », lecture seule) et `tresorerie_copie_noter`
// (note « réussie » ou « échouée » + une cause d'une liste fermée, jamais un contenu). Plus la routine du CONTRÔLE (`controle`) : une ligne de journal en ERREUR si la dernière copie réussie date de
// plus de 36 heures, ou si aucune n'a jamais réussi alors que des copies ont été tentées ; l'alerte e-mail à Jérôme est une alerte de journal de Google (scripts/maison/alerte-copie-tresorerie.js).
//
// Règles (CLAUDE.md « n8n = seulement le pont ») : le connecteur (n8n, plus tard) ne fait que PRENDRE le fichier et le DÉPOSER chez le client ; il n'écrit jamais dans la base (la seule écriture
// du robot est le journal des copies, par la fonction de la base). Aucun nom de client, aucune adresse, aucun compte ici : on ne sait pas encore où le fichier sera déposé.
// Deux barrières : (1) ICI, la voie (seule `robot_copie`) et l'action avant la base ; (2) la BASE : tresorerie_entrer_copie() exige rôle porte + « par où » robot:copie + personne robot:copie.
// Le journal du serveur ne reçoit JAMAIS un montant, un nom, un contenu ni un nom de fichier : { action, statut, code, dureeMs } et, pour l'alerte, un message fixe.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_COPIE, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { lireDonneesExcel, fabriquerExcelDepuis, traduireErreurTresorerie, CODES_ECHEC_COPIE, MESSAGES_TRESORERIE } from './tresorerie-base.js';
import { TYPE_XLSX } from './tresorerie-excel.js';

export const PREFIXE_COPIE = 'tresorerie_';
export const ACTIONS_COPIE = Object.freeze(['tresorerie_copie_fichier', 'tresorerie_copie_noter']);
export const VOIES_COPIE = Object.freeze(['robot_copie']);
/** Les deux messages fixes de l'alerte (filtre de l'alerte de journal) : un échec noté par le robot ; une copie qui manque depuis plus de 36 heures. */
export const MESSAGE_ALERTE_COPIE_ECHEC = 'tresorerie copie de nuit : echec';
export const MESSAGE_ALERTE_COPIE_ABSENTE = 'tresorerie copie de nuit : aucune copie reussie depuis plus de 36 heures';
/** Une ligne de journal à CHAQUE remise du fichier (INFO) ; au-delà de la borne du jour : une ligne en ERREUR (alerte) ; le contrôle qui ne peut pas se faire : une ligne en ERREUR (alerte). Messages FIXES. */
export const MESSAGE_REMISE = 'tresorerie copie de nuit : remise du fichier';
export const MESSAGE_ALERTE_COPIE_LIMITE = 'tresorerie copie de nuit : trop de remises du fichier aujourd hui';
export const MESSAGE_ALERTE_COPIE_CONTROLE = 'tresorerie copie de nuit : controle impossible';
/** Garde-fou (écart d'architecture à trancher par le propriétaire, voir le brief 08) : au plus N remises du fichier par jour (Paris), compté par la base ; au-delà, refus 429 en français et alerte. */
export const MAX_REMISES_PAR_JOUR = 6;
export const DELAI_ALERTE_SECONDES = 36 * 3600;
export const SQL_REMISE = 'select public.tresorerie_prendre_remise($1::integer) as remise';
export const SQL_ENTRER_COPIE = 'select public.tresorerie_entrer_copie() as qui';
export const SQL_NOTER_COPIE = 'select public.tresorerie_noter_copie($1::boolean, $2::text) as resultat';
export const SQL_ENTRER_PONT = 'select public.tresorerie_entrer_pont() as qui';
export const SQL_ETAT_COPIE = 'select derniere_jour, echec_apres_reussie, secondes_depuis_reussie::text as secondes_depuis_reussie, secondes_depuis_premiere::text as secondes_depuis_premiere, nb_copies::int as nb_copies from public.tresorerie_v_copie';

export const ROBOT = Object.freeze({ voie: 'robot_copie', utilisateur: UTILISATEUR_ROBOT_COPIE });
const ROUTINE = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);
export const CODES_SILENCE = new Set(['42883', '42P01', '3F000']);   // migration pas installée : la routine finit sans bruit
const refus = (statut, code, message) => new ErreurPorte(statut, code, message ?? MESSAGES_TRESORERIE[code]);

/** Une ligne du journal du serveur : liste blanche, nombres et codes seulement. `message` fixe = ce que filtre l'alerte. */
export function ligneDeJournalCopie(entree) {
  const ligne = { severity: entree?.severity === 'ERROR' ? 'ERROR' : (entree?.severity === 'WARNING' ? 'WARNING' : 'INFO') };
  if (typeof entree?.message === 'string') ligne.message = entree.message.slice(0, 120);
  for (const c of ['evenement', 'action', 'statut', 'code', 'motif', 'dureeMs', 'heures', 'numero']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/** Les demandes du robot : forme fermée. `reussie` booléen strict ; une cause inconnue d'un échec devient « autre » (un échec n'est jamais perdu pour une faute de frappe du connecteur). */
const DEMANDES = Object.freeze({
  tresorerie_copie_fichier: { cles: [], valider: () => ({}) },
  tresorerie_copie_noter: {
    cles: ['reussie', 'code'],
    valider(d) {
      if (typeof d.reussie !== 'boolean') return null;
      if (d.reussie) {
        if (d.code !== undefined && d.code !== 'ok') return null;
        return { reussie: true, code: 'ok' };
      }
      return { reussie: false, code: typeof d.code === 'string' && CODES_ECHEC_COPIE.includes(d.code) ? d.code : 'autre' };
    },
  },
});

/** Les refus de la base traduits pour LE ROBOT : un refus d'accès dit « voie refusée », jamais la phrase de l'écran. */
function traduire(e) {
  const t = traduireErreurTresorerie(e);
  if (t instanceof ErreurPorte && t.code === 'tresorerie_droit_refuse') return refus(403, 'voie_refusee');
  return t;
}

/**
 * Fabrique le service. Injecté : lireConfiguration (lève ConfigurationAbsente), ouvrirConnexion(config), maintenant (ms), journal(evenement).
 * Rend `{ executer(appelant, demande), controle(), actions, prefixe, voies }` : la porte de la base le sert seulement à la voie `robot_copie`.
 */
export function creerServiceCopieTresorerie({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = ACTIONS_COPIE.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ evenement: 'tresorerie_copie_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. La voie, l'action, les clés : AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_COPIE.includes(appelant?.voie)) refuser(refus(403, 'voie_refusee'));
    if (!action) refuser(refus(404, 'action_inconnue'));
    if (appelant.aBlanc === true) refuser(refus(400, 'demande_invalide'));   // aucun essai à blanc pour ces portes
    const modele = DEMANDES[action];
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !modele.cles.includes(k))) refuser(refus(400, 'demande_invalide'));
    const params = modele.valider(d);
    if (params === null) refuser(refus(400, 'demande_invalide'));

    let config;
    try { config = await lireConfiguration(); } catch { refuser(refus(503, 'porte_non_branchee')); }

    try {
      if (action === 'tresorerie_copie_fichier') {
        // 1. La remise est COMPTÉE d'abord, dans sa propre transaction (borne par jour, par la base) ; au-delà : refus 429 et alerte. Elle reste comptée même si la lecture échoue ensuite.
        const remise = await acces.dansTransaction(config, ROBOT, false, async (cx) => {
          const r = (await cx.interroger(SQL_REMISE, [MAX_REMISES_PAR_JOUR])).rows[0]?.remise;
          return r && typeof r === 'object' ? r : {};
        });
        journal({ severity: 'INFO', message: MESSAGE_REMISE, evenement: 'tresorerie_copie_remise', action, statut: 'ok', numero: Number.isInteger(remise.n) ? remise.n : undefined });
        // 2. Les cinq lectures du fichier voient le MÊME état (isolation « repeatable read », comme le bouton « Excel »). Lecture seule : la base ne laisse rien écrire.
        const lu = await acces.dansTransaction(config, ROBOT, true, async (cx) => {
          await cx.interroger(SQL_ENTRER_COPIE);
          return lireDonneesExcel(cx);
        }, null, { repeatableRead: true });
        // Une prévision absente (la vue ne répond pas) : jamais un fichier à moitié vide qui aurait l'air d'une copie réussie.
        if (lu.resume === null) throw refus(500, 'erreur_base');
        const f = fabriquerExcelDepuis(lu, { journalerErreur: (nom) => journal({ evenement: 'tresorerie_copie_fabrication', action, statut: 'erreur', code: String(nom ?? 'Error').slice(0, 40) }) });
        noter('ok');
        return { ok: true, nom: f.nom, mime: TYPE_XLSX, contenu: f.octets.toString('base64'), date: lu.aujourdhui, nb_mois: f.mois };
      }
      const resultat = await acces.dansTransaction(config, ROBOT, false, async (cx) => {
        const r = (await cx.interroger(SQL_NOTER_COPIE, [params.reussie, params.code])).rows[0]?.resultat;
        return r && typeof r === 'object' ? r : {};
      });
      noter('ok', params.reussie ? null : params.code);
      // L'alerte de l'échec : UNE ligne de journal, APRÈS l'écriture (une écriture qui échoue n'alerte pas deux fois : le robot réessaie).
      if (!params.reussie) journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COPIE_ECHEC, evenement: 'tresorerie_copie_alerte', code: params.code });
      return { ok: true, reussie: params.reussie, jour: typeof resultat.jour === 'string' ? resultat.jour : null };
    } catch (e) {
      const t = e instanceof ErreurPorte ? e : traduire(e);
      if (t.code === 'copie_limite') journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COPIE_LIMITE, evenement: 'tresorerie_copie_alerte', action, code: 'copie_limite' });
      refuser(t);
    }
    return null;
  }

  /**
   * Le contrôle des 36 heures (routine planifiée, voie neutre « routine » : lecture seule de la vue). Rend un petit bilan et écrit UNE ligne de journal, en ERREUR si une copie manque.
   * Aucune copie jamais tentée (le client n'a pas encore branché son dossier) : pas d'alerte, une ligne d'information. Sans base, sans la migration : finit sans bruit.
   */
  async function controle() {
    const debut = maintenant();
    // Seuls deux motifs portent le message de l'alerte « copie absente » ; une panne du contrôle lui-même est une erreur à part (un autre message), jamais une fausse alerte de copie.
    const sortie = (motif, severity = 'INFO', plus = {}) => {
      const alerte = motif === 'jamais_reussie' || motif === 'trop_ancienne';
      const impossible = motif === 'panne' || motif === 'acces_refuse' || motif === 'base_injoignable';   // le contrôle lui-même ne peut pas se faire : UNE alerte à part, jamais silencieux
      journal({ severity, message: alerte ? MESSAGE_ALERTE_COPIE_ABSENTE : (impossible ? MESSAGE_ALERTE_COPIE_CONTROLE : `tresorerie copie de nuit : controle ${motif}`), evenement: 'tresorerie_copie_controle', action: 'copie_controle', motif, dureeMs: maintenant() - debut, ...plus });
      return { motif, ...plus };
    };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      if (e instanceof ConfigurationAbsente) return { motif: 'pas_branchee' };
      return sortie('configuration_illisible', 'WARNING');
    }
    let etat;
    try {
      etat = await acces.dansTransaction(config, ROUTINE, true, async (cx) => {
        await cx.interroger(SQL_ENTRER_PONT);
        return (await cx.interroger(SQL_ETAT_COPIE)).rows[0] ?? null;
      });
    } catch (e) {
      if (e instanceof ConfigurationAbsente || CODES_SILENCE.has(e?.code)) return { motif: 'pas_installe' };
      if (e instanceof ErreurConnexionBase) return sortie('base_injoignable', 'ERROR');
      return sortie('panne', 'ERROR', { code: String(e?.code ?? 'inconnu').slice(0, 20) });
    }
    if (!etat) return sortie('acces_refuse', 'ERROR');
    const nb = Number(etat.nb_copies) || 0;
    if (nb === 0) return sortie('aucune_copie_tentee');
    const secondes = etat.secondes_depuis_reussie === null || etat.secondes_depuis_reussie === undefined ? null : Number(etat.secondes_depuis_reussie);
    if (secondes === null || !Number.isFinite(secondes)) {
      // Des copies tentées, aucune réussie : on n'alerte « absente » que si la PREMIÈRE tentative a plus de 36 h (un premier essai raté du jour a déjà SON alerte d'échec : pas trois e-mails le même jour).
      const premiere = etat.secondes_depuis_premiere === null || etat.secondes_depuis_premiere === undefined ? null : Number(etat.secondes_depuis_premiere);
      return premiere !== null && Number.isFinite(premiere) && premiere > DELAI_ALERTE_SECONDES ? sortie('jamais_reussie', 'ERROR') : sortie('premiere_copie_attendue');
    }
    if (secondes > DELAI_ALERTE_SECONDES) return sortie('trop_ancienne', 'ERROR', { heures: Math.floor(secondes / 3600) });
    return sortie('ok');
  }

  return { executer, controle, actions: ACTIONS_COPIE, prefixe: PREFIXE_COPIE, voies: VOIES_COPIE };
}
