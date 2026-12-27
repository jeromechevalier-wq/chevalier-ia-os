// Le CONTRÔLE de la répartition rangée (vue v_affectations_reparties_ecarts, migration 108 : VIDE = rangé et calculé identiques, au centime), lu chaque nuit à la suite du passage
// des carnets. Il LIT seulement, par la voie neutre « routine » : il ne corrige rien. La vue est lue EN UNE FOIS : mesurée sur base jetable (27/12/2026), 0,3 s pour 1 000 factures
// toutes réparties et 3,1 s pour 10 000. NE PAS la lire par paquets de factures (where facture_id = any) : le filtre ne descend pas dans la vue, chaque paquet coûte la vue
// entière. Le journal ne porte que des nombres et des codes.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';

const ROBOT = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
export const DELAI_REQUETE_CONTROLE_MS = 60_000;
export const MODULE_ACHATS = 'achatsfactures';
export const MESSAGE_ALERTE_REPARTITION = 'Achats : le contrôle de la répartition des factures entre chantiers demande une vérification.';

const SQL_DELAI = "select set_config('statement_timeout', $1, true)";
export const SQL_ECARTS = 'select sens, count(*)::int as nombre from public.v_affectations_reparties_ecarts group by sens';
/** Fin silencieuse : la table, la vue ou le schéma n'existent pas encore (108 pas installée). */
const CODES_SILENCE = new Set(['42P01', '3F000']);
const CODES_REPRISE = new Set(['40P01', '40001', '57P01', '57P02', '57P03', '08000', '08003', '08006', '08001', '08004', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT']);
export const ESSAIS_MAX = 3;
const estCoupure = (e) => e instanceof ErreurConnexionBase || CODES_REPRISE.has(e?.code) || /connection terminated|connection ended|not queryable/i.test(String(e?.message ?? ''));
const estRefus = (e) => e?.code === '42501' || (e?.code === 'P0001' && /acces_base_refuse|acces_refuse/.test(String(e?.detail ?? '')));
const entier = (v) => (Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

const NOMBRES = Object.freeze(['manque', 'en_trop', 'autres', 'dureeMs']);
const CODES = Object.freeze(['action', 'motif', 'code']);
/** Une ligne du journal du serveur, en liste blanche (jamais un nom, un montant ni un identifiant). */
export function ligneDeJournalRepartition(entree) {
  const erreur = entree?.severity === 'ERROR';
  const ligne = { severity: erreur ? 'ERROR' : 'INFO', message: erreur ? MESSAGE_ALERTE_REPARTITION : 'répartition des factures : contrôle du jour' };
  for (const c of CODES) if (typeof entree?.[c] === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(entree[c])) ligne[c] = entree[c];
  for (const c of NOMBRES) if (Number.isSafeInteger(entree?.[c]) && entree[c] >= 0) ligne[c] = entree[c];
  return JSON.stringify(ligne);
}

/**
 * Fabrique le service (mêmes entrées que creerServiceCarnetsPassage). `controle()` ne lève jamais ; rend le bilan et son `motif`. Une ligne de journal au plus :
 * ERREUR : `ecart`, `acces_refuse`, `configuration_illisible`, `base_injoignable`, `panne` ; INFO : `ok`. Rien : module éteint, pas de base, 108 pas installée.
 */
export function creerServiceControleRepartition({ lireConfiguration, ouvrirConnexion, lireModulesActifs = null, maintenant = () => Date.now(), journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function moduleEteint() {
    if (!lireModulesActifs) return false;
    try {
      const modules = await lireModulesActifs();
      return Array.isArray(modules) && !modules.includes(MODULE_ACHATS);
    } catch { return false; }
  }

  async function controle() {
    const debut = maintenant();
    const sortie = (motif, severity = 'INFO', extra = {}) => {
      journal({ severity, action: 'repartition_controle', motif, ...extra, dureeMs: maintenant() - debut });
      return { ...extra, motif };
    };
    if (await moduleEteint()) return { motif: 'module_absent' };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      return e instanceof ConfigurationAbsente ? { motif: 'pas_branchee' } : sortie('configuration_illisible', 'ERROR');
    }
    let lignes;
    for (let essai = 1; ; essai += 1) {
      try {
        lignes = await acces.dansTransaction(config, ROBOT, true, async (cx) => {
          await cx.interroger(SQL_DELAI, [String(DELAI_REQUETE_CONTROLE_MS)]);
          return (await cx.interroger(SQL_ECARTS)).rows ?? [];
        });
        break;
      } catch (e) {
        if (estCoupure(e) && essai < ESSAIS_MAX) continue;
        if (CODES_SILENCE.has(e?.code)) return { motif: 'pas_installe' };
        const motif = estRefus(e) ? 'acces_refuse' : (estCoupure(e) ? 'base_injoignable' : 'panne');
        return sortie(motif, 'ERROR', typeof e?.code === 'string' ? { code: e.code } : {});
      }
    }
    const ecarts = { manque: 0, en_trop: 0, autres: 0 };
    for (const l of lignes) ecarts[l?.sens === 'manque' || l?.sens === 'en_trop' ? l.sens : 'autres'] += entier(l?.nombre);
    const faux = lignes.length > 0;
    return sortie(faux ? 'ecart' : 'ok', faux ? 'ERROR' : 'INFO', ecarts);
  }

  return { controle };
}
