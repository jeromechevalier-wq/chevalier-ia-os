// Le PASSAGE DU JOUR des carnets du coût des hausses (migration 137, machine à calculer les hausses, PR 2a) : une fois par nuit, la base refait les carnets qui ont du retard
// (carnets_passage_du_jour : une facture datée d'hier dans le futur, le carnet du 1er janvier, un écart), par lots, puis la vue de contrôle est lue. Ce fichier ne fait QU'APPELER
// la base par la voie neutre « routine » : aucune règle de calcul ici, aucun ordre d'écriture, aucune table écrite en direct (un test le verrouille).
// Tout est injecté (configuration, connexion, modules, horloge, journal) : les tests tournent sans base ni réseau. Le journal ne porte que des nombres et des codes.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';

const ROBOT = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
/** Articles refaits par lot (un lot = une transaction). */
export const TAILLE_LOT = 50;
/** Au-delà, on s'arrête entre deux lots : le passage de la nuit suivante reprend où la base en est. */
export const BUDGET_PASSAGE_MS = 400_000;
export const ESSAIS_MAX = 3;
/** Un lot, ou la lecture de la vue de contrôle, peut dépasser les 10 s de la porte (même délai que la relecture d'une grosse facture). Budget + un lot + la lecture restent sous les 720 s de la fonction (contrôle de la répartition compris). */
export const DELAI_REQUETE_PASSAGE_MS = 60_000;
/** Le module des Achats dans le registre (functions/partage/registre.js) : sans lui, la maison n'a pas de carnets. */
export const MODULE_ACHATS = 'achatsfactures';
export const MESSAGE_ALERTE_CARNETS = 'Achats : le passage du jour des carnets du coût des hausses demande une vérification.';

const SQL_DELAI = "select set_config('statement_timeout', $1, true)";
export const SQL_LOT = 'select public.carnets_passage_du_jour($1::int) as resultat';
export const SQL_ECARTS = 'select sens, count(*)::int as nombre from public.v_carnets_hausses_ecarts group by sens';
/** Fin silencieuse : la fonction, la vue ou le schéma n'existent pas encore (137 pas installée). */
const CODES_SILENCE = new Set(['42883', '42P01', '3F000']);
/** Pannes qui valent une nouvelle tentative (connexion perdue, interblocage, sérialisation) : les mêmes que le pont de la Trésorerie. */
const CODES_REPRISE = new Set(['40P01', '40001', '57P01', '57P02', '57P03', '08000', '08003', '08006', '08001', '08004', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT']);
/** Les écarts qui doivent être à zéro après le passage ; `date_trop_ancienne` (une facture mal datée, à corriger à la main) n'est qu'une information. */
const SENS_EN_ERREUR = Object.freeze(['manque', 'en_trop', 'total']);

const silencieux = (e) => CODES_SILENCE.has(e?.code);
const estCoupure = (e) => e instanceof ErreurConnexionBase || CODES_REPRISE.has(e?.code) || /connection terminated|connection ended|not queryable/i.test(String(e?.message ?? ''));
const estRefus = (e) => e?.code === '42501' || (e?.code === 'P0001' && /acces_base_refuse|acces_refuse/.test(String(e?.detail ?? '')));
const entier = (v) => (Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

const NOMBRES = Object.freeze(['lots', 'traites', 'refaits', 'restants', 'manque', 'en_trop', 'total', 'date_trop_ancienne', 'autres', 'dureeMs']);
const CODES = Object.freeze(['action', 'motif', 'code']);
/** Une ligne du journal du serveur, en liste blanche : nombres et codes simples seulement (jamais un texte de facture, un nom, un montant ni un identifiant). */
export function ligneDeJournalCarnets(entree) {
  const erreur = entree?.severity === 'ERROR';
  const ligne = { severity: erreur ? 'ERROR' : 'INFO', message: erreur ? MESSAGE_ALERTE_CARNETS : 'carnets des hausses : passage du jour' };
  for (const c of CODES) if (typeof entree?.[c] === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(entree[c])) ligne[c] = entree[c];
  for (const c of NOMBRES) if (Number.isSafeInteger(entree?.[c]) && entree[c] >= 0) ligne[c] = entree[c];
  return JSON.stringify(ligne);
}

/**
 * Fabrique le service. Injecté : lireConfiguration (lève ConfigurationAbsente), ouvrirConnexion, lireModulesActifs (liste des modules allumés ; lève si la fiche est illisible : on
 * continue, la base dira elle-même si ses fonctions manquent), maintenant (ms), journal(evenement).
 * Rend `{ passage() }` : ne lève jamais ; rend le bilan et son `motif`. UNE ligne de journal par passage au plus :
 *   ERREUR : `ecart` (manque, en_trop ou total restants), `budget_epuise` (arrêt par le temps, avec le nombre d'articles restants), `acces_refuse`, `configuration_illisible`,
 *   `base_injoignable`, `panne` ; INFO : `ok` (avec les factures mal datées, s'il y en a). Rien du tout : module éteint, pas de base, 137 pas installée.
 */
export function creerServiceCarnetsPassage({ lireConfiguration, ouvrirConnexion, lireModulesActifs = null, maintenant = () => Date.now(), journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function moduleEteint() {
    if (!lireModulesActifs) return false;
    try {
      const modules = await lireModulesActifs();
      return Array.isArray(modules) && !modules.includes(MODULE_ACHATS);
    } catch { return false; }
  }

  async function passage({ budgetMs = BUDGET_PASSAGE_MS } = {}) {
    const debut = maintenant();
    const bilan = { lots: 0, traites: 0, refaits: 0, restants: 0 };
    const sortie = (motif, severity = 'INFO', extra = {}) => {
      journal({ severity, action: 'carnets_passage', motif, ...bilan, ...extra, dureeMs: maintenant() - debut });
      return { ...bilan, ...extra, motif };
    };
    if (await moduleEteint()) return { ...bilan, motif: 'module_absent' };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      return e instanceof ConfigurationAbsente ? { ...bilan, motif: 'pas_branchee' } : sortie('configuration_illisible', 'ERROR');
    }
    /** Une transaction, rejouée si la connexion est coupée ou si la base a choisi ce geste dans un interblocage (3 essais au plus, jamais au-delà du temps donné). */
    const requete = async (lectureSeule, sql, valeurs) => {
      for (let essai = 1; ; essai += 1) {
        try {
          return await acces.dansTransaction(config, ROBOT, lectureSeule, async (cx) => {
            await cx.interroger(SQL_DELAI, [String(DELAI_REQUETE_PASSAGE_MS)]);
            return (await cx.interroger(sql, valeurs)).rows ?? [];
          });
        } catch (e) {
          if (!estCoupure(e) || essai >= ESSAIS_MAX || maintenant() - debut >= budgetMs) throw e;
        }
      }
    };
    const panne = (e) => {
      if (silencieux(e)) return { ...bilan, motif: 'pas_installe' };
      const motif = estRefus(e) ? 'acces_refuse' : (estCoupure(e) ? 'base_injoignable' : 'panne');
      return sortie(motif, 'ERROR', typeof e?.code === 'string' ? { code: e.code } : {});
    };

    for (;;) {
      let r;
      try { r = (await requete(false, SQL_LOT, [TAILLE_LOT]))[0]?.resultat; } catch (e) { return panne(e); }
      const refaits = entier(r?.refaits);
      bilan.lots += 1;
      bilan.traites += entier(r?.traites);
      bilan.refaits += refaits;
      bilan.restants = entier(r?.restants);
      if (bilan.restants === 0 || refaits === 0) break;   // plus rien à refaire, ou un lot qui n'avance plus (la vue de contrôle dira ce qui reste)
      if (maintenant() - debut >= budgetMs) return sortie('budget_epuise', 'ERROR');
    }

    let lignes;
    try { lignes = await requete(true, SQL_ECARTS, []); } catch (e) { return panne(e); }
    const ecarts = { manque: 0, en_trop: 0, total: 0, date_trop_ancienne: 0, autres: 0 };
    for (const l of lignes) ecarts[l?.sens !== 'autres' && Object.hasOwn(ecarts, l?.sens) ? l.sens : 'autres'] += entier(l?.nombre);
    const enErreur = SENS_EN_ERREUR.some((s) => ecarts[s] > 0) || ecarts.autres > 0;   // un sens inconnu (base plus récente que ce code) se signale aussi
    return sortie(enErreur ? 'ecart' : 'ok', enErreur ? 'ERROR' : 'INFO', ecarts);
  }

  return { passage };
}
