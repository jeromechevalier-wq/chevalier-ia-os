// Le service de LECTURE de la seconde adresse « /assistant » (26/12/2026). Il est neuf exprès : il ne reçoit ni le service des Achats, ni n8n, ni l'ajout de facture, ni les gestes.
// Sa seule façon d'atteindre la base est `transaction`, où « lecture seule » est écrit EN DUR (aucun paramètre ne l'enlève) : la base refuse toute écriture faite dedans.
// Liste de vues à part (LECTURES_ASSISTANT_V2) : toute vue de plus passe par sa propre PR « porte ouverte ». Jamais les achats ligne par ligne de tous les articles.
// Journal : action, statut, code seulement.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { analyserRequete, sqlLecture, LIMITE_MAX } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { ErreurAssistant } from '../mcp/assistant/erreurs.js';

/** Les vues que « /assistant » peut lire. v_reglages_achats : la période de comparaison des prix (déjà ouverte à l'assistant d'avant). */
export const LECTURES_ASSISTANT_V2 = Object.freeze(['v_reglages_achats']);
/** Sans la vue (ou sans réglage), la base compare sur 12 mois (même règle que l'écran). */
export const PERIODE_SANS_REGLAGE = 12;
export const MESSAGE_PAS_BRANCHEE = 'La base n’est pas encore branchée dans cet espace.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_ACCES_REFUSE = 'Ce compte n’a pas accès à la base de cet espace.';

/** Lecteur d'UNE transaction : seulement LECTURES_ASSISTANT_V2, colonnes nommées, tri obligatoire (requêtes fabriquées par porte-requetes.js, jamais à la main). */
function lecteur(cx, catalogue) {
  const lire = async (vue, { colonnes, filtres = [], tri, limite = LIMITE_MAX }) => {
    if (!LECTURES_ASSISTANT_V2.includes(vue)) throw new ErreurAssistant('Cette lecture n’est pas ouverte à l’assistant : à voir à l’écran.', 'lecture_refusee');
    if (!colonnes?.length || !tri?.length) throw new ErreurAssistant(MESSAGE_SOUCI, 'lecture_mal_formee');
    const paires = [['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(limite)], ['offset', '0'], ...filtres];
    const requete = sqlLecture(vue, analyserRequete(paires, catalogue, vue));
    return (await cx.interroger(requete.sql, requete.valeurs)).rows;
  };
  lire.aColonne = (vue, colonne) => catalogue?.relations?.get(vue)?.has(colonne) === true;
  return lire;
}

/**
 * `lireConfiguration` : async → configuration de la porte (lève ConfigurationAbsente) ; `ouvrirConnexion(config)` : base/cloudsql.js ;
 * `estCompteAutorise(email)` : comptes_autorises, revérifié AVANT d'ouvrir la base (fermé par défaut).
 */
export function creerServiceLectureAssistant({ lireConfiguration, ouvrirConnexion, estCompteAutorise, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function transaction(email, action, travail) {
    const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
    let permis = false;
    try { permis = !!e && (await estCompteAutorise(e)) === true; } catch { permis = false; }
    if (!permis) throw new ErreurAssistant(MESSAGE_ACCES_REFUSE, 'acces_refuse');
    let config;
    try { config = await lireConfiguration(); } catch (err) {
      throw new ErreurAssistant(MESSAGE_PAS_BRANCHEE, err instanceof ConfigurationAbsente ? 'pas_branchee' : 'secret');
    }
    try {
      return await acces.dansTransaction(config, { voie: 'assistant', utilisateur: e }, true, (cx, cat) => travail(lecteur(cx, cat)));
    } catch (err) {
      if (err instanceof ErreurAssistant) throw err;
      journal({ action, statut: 'erreur', code: err instanceof ErreurConnexionBase ? 'base_injoignable' : (typeof err?.code === 'string' ? err.code.slice(0, 20) : 'erreur') });
      throw new ErreurAssistant(MESSAGE_SOUCI, 'base');
    }
  }

  return Object.freeze({
    /** La période de comparaison des prix de l'espace, en mois. */
    periodeComparaison: (email) => transaction(email, 'periode_comparaison', async (lire) => {
      if (!lire.aColonne('v_reglages_achats', 'periode_mois')) return PERIODE_SANS_REGLAGE;
      const mois = Number((await lire('v_reglages_achats', { colonnes: ['periode_mois'], tri: ['periode_mois'], limite: 1 }))[0]?.periode_mois);
      return Number.isInteger(mois) && mois > 0 ? mois : PERIODE_SANS_REGLAGE;
    }),
  });
}
