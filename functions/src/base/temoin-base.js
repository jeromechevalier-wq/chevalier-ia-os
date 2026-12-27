// Module témoin (gabarit 2C) : le service des actions `temoin_*`, servi par la porte de la base (mécanisme des services d'écran : écran seulement par HTTP) et,
// plus tard, appelé dans son propre processus par l'assistant (voie d'assistant). C'est le MODÈLE des services des modules neufs : tout tient dans ce fichier.
// Ordre des contrôles, à garder : la voie, l'action, la personne, le module, la forme de la demande, PUIS la configuration et la base.
// L'espace, la personne et la voie ne viennent jamais de la demande. Les règles (refus, pas de vraie suppression) sont dans la base (outils/base/gabarit/temoin.sql).
// Le journal du serveur ne porte aucune valeur : ni nom, ni date, ni montant.
import { creerAccesBase } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { modulesActifsMaison } from '../mcp/outils-maison.js';
import { comptesJeromeSeul, emailDans } from '../securite/reglages-maison.js';
import { lireModulesMaison, lireModulesJeromeSeul } from '../../partage/maison-modules.js';

export const PREFIXE_TEMOIN = 'temoin_';
export const MODULE_TEMOIN = 'temoin';
export const VOIES_TEMOIN = Object.freeze(['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
/** Les profils d'assistant qui écrivent ; tout autre profil (dont « lecture », ou absent) est refusé à l'écriture. */
export const PROFILS_ECRITURE_TEMOIN = Object.freeze(['ecriture', 'complet']);
export const MAX_FICHES = 2000;
export const NOM_MAX = 120;
export const MONTANT_MAX = 1_000_000;

export const LECTURES_TEMOIN = Object.freeze(['temoin_lire_liste', 'temoin_lire_fiche', 'temoin_exporter']);
export const ECRITURES_TEMOIN = Object.freeze(['temoin_ajouter', 'temoin_retirer']);
export const ACTIONS_TEMOIN = Object.freeze([...LECTURES_TEMOIN, ...ECRITURES_TEMOIN]);
// Pas d'essai à blanc de la porte (aucune liste `actionsABlanc` : la porte le refuse) ; une écriture sans « confirme » montre déjà ce qu'elle ferait, sans rien écrire.

// ———————————————————— les refus : aucune phrase ne porte une valeur saisie

export const REFUS_TEMOIN = Object.freeze({
  voie_refusee: [403, 'Accès à la base refusé.'],
  action_inconnue: [404, 'Action inconnue.'],
  demande_invalide: [400, 'Demande invalide.'],
  acces_refuse: [403, 'Accès à la base refusé.'],
  lecture_seule: [403, 'Ton accès est en lecture seule.'],
  export_par_ecran: [403, 'L\'export se fait à l\'écran.'],
  module_eteint: [403, 'Le module Fiches témoin n\'est pas allumé dans cet espace.'],
  modules_illisibles: [503, 'La base a un souci, réessaie dans un instant.'],
  porte_non_branchee: [503, 'La base n\'est pas encore branchée.'],
  non_installe: [503, 'Les fiches témoin ne sont pas installées dans cette base.'],
  base_injoignable: [503, 'La base a un souci, réessaie dans un instant.'],
  erreur_base: [500, 'La base a un souci, réessaie dans un instant.'],
  // Les « detail » levés par la base.
  personne_obligatoire: [403, 'Seule une personne peut faire ça, à l\'écran ou avec son assistant.'],
  saisie_invalide: [400, 'Vérifie le nom, la date et le montant.'],
  fiche_introuvable: [404, 'Fiche introuvable.'],
});

export const refus = (code) => {
  const [statut, message] = REFUS_TEMOIN[code] ?? REFUS_TEMOIN.erreur_base;
  return new ErreurPorte(statut, Object.hasOwn(REFUS_TEMOIN, code) ? code : 'erreur_base', message);
};

/** Les pannes, traduites (jamais le texte de `pg`, qui peut citer une valeur). */
export function traduireErreurTemoin(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return refus('base_injoignable');
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === '42P01' || code === '42883' || code === '42703') return refus('non_installe');
  if (code === '42501') return refus('acces_refuse');
  if (code === '23514') return refus('saisie_invalide');
  if (code === 'P0001' && Object.hasOwn(REFUS_TEMOIN, e?.detail ?? '')) return refus(e.detail);
  if (['55P03', '57014', '40001', '40P01'].includes(code)) return refus('base_injoignable');
  return refus('erreur_base');
}

// ———————————————————— la forme des demandes (liste fermée de clés et de types)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TYPES = {
  uuid: (v) => typeof v === 'string' && UUID.test(v),
  nom: (v) => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= NOM_MAX && !/[\u0000-\u001f\u007f]/.test(v),
  jour: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v),
  montant: (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MONTANT_MAX,
};
/** Chaque clé d'une forme est obligatoire. */
export const FORMES_TEMOIN = Object.freeze({
  temoin_lire_liste: {},
  temoin_lire_fiche: { fiche_id: 'uuid' },
  temoin_exporter: {},
  temoin_ajouter: { nom: 'nom', jour: 'jour', montant: 'montant' },
  temoin_retirer: { fiche_id: 'uuid' },
});

/** Contrôle la demande et rend ses arguments rangés. `confirme` n'existe que pour les écritures. */
export function verifierDemandeTemoin(action, demande) {
  const forme = FORMES_TEMOIN[action];
  if (!forme || !objetSimple(demande)) throw refus('demande_invalide');
  const ecrit = ECRITURES_TEMOIN.includes(action);
  if (Object.keys(demande).some((k) => k !== 'action' && !(ecrit && k === 'confirme') && !Object.hasOwn(forme, k))) throw refus('demande_invalide');
  const d = {};
  for (const [cle, type] of Object.entries(forme)) {
    if (!TYPES[type](demande[cle])) throw refus('demande_invalide');
    d[cle] = demande[cle];
  }
  if (ecrit) {
    if (demande.confirme !== undefined && typeof demande.confirme !== 'boolean') throw refus('demande_invalide');
    d.confirme = demande.confirme === true;
  }
  return d;
}

// ———————————————————— le SQL : constant, les valeurs passent en paramètres $n

const SQL_INSTALLE = 'select to_regclass(\'public.temoin_fiches\') is not null as installe';
const SQL_FICHES = 'select f.id, f.nom, f.jour::text as jour, f.montant, f.etat from public.temoin_fiches f where f.retire_le is null';
const rendue = (l) => ({ id: l.id, nom: l.nom, jour: l.jour, montant: Number(l.montant), etat: l.etat });
const toutes = async (cx) => (await cx.interroger(`${SQL_FICHES} order by f.jour desc, f.ordre desc limit $1::int`, [MAX_FICHES + 1])).rows;
async function uneFiche(cx, id) {
  const l = (await cx.interroger(`${SQL_FICHES} and f.id = $1::uuid`, [id])).rows[0];
  if (!l) throw refus('fiche_introuvable');
  return rendue(l);
}

const LECTURES = {
  async temoin_lire_liste(cx) {
    const l = await toutes(cx);
    return { fiches: l.slice(0, MAX_FICHES).map(rendue), tronque: l.length > MAX_FICHES };
  },
  async temoin_lire_fiche(cx, d) { return { fiche: await uneFiche(cx, d.fiche_id) }; },
  async temoin_exporter(cx) {
    const l = await toutes(cx);
    if (l.length > MAX_FICHES) throw refus('erreur_base'); // jamais un export incomplet
    return { fiches: l.map(rendue) };
  },
};

/** Un geste : `resultat` = ce que la base rend ({ id } ou { inchange }) ; `recapitulatif` = ce qu'une personne doit relire avant de confirmer. */
const GESTES = {
  async temoin_ajouter(cx, d) {
    const nom = d.nom.trim();
    const r = await cx.interroger('select public.temoin_ajouter($1::text, $2::date, $3::numeric) as r', [nom, d.jour, d.montant]);
    return { resultat: r.rows[0]?.r ?? {}, recapitulatif: { nom, jour: d.jour, montant: d.montant } };
  },
  async temoin_retirer(cx, d) {
    const avant = (await cx.interroger('select f.nom, f.jour::text as jour, f.montant from public.temoin_fiches f where f.id = $1::uuid', [d.fiche_id])).rows[0];
    const r = await cx.interroger('select public.temoin_retirer($1::uuid) as r', [d.fiche_id]);
    return { resultat: r.rows[0]?.r ?? {}, recapitulatif: avant ? { nom: avant.nom, jour: avant.jour, montant: Number(avant.montant) } : {} };
  },
};

/** Sans « confirme », le geste est joué puis annulé : on sort de la transaction par cette marque. */
class Annulation extends Error {
  constructor(valeur) { super('annulation'); this.valeur = valeur; }
}

export function creerServiceTemoin({ lireConfiguration, ouvrirConnexion, estCompteAutorise = async () => false, lireReglageModules = null, enEssai = () => false,
  modulesActifs = modulesActifsMaison, comptesTitulaires = comptesJeromeSeul, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  /** Le module est-il allumé pour ce compte ? Réglage illisible = panne (503), jamais « éteint » à la place. */
  async function exigerModule(qui) {
    // gabarit:verrou-debut (module d'exemple seulement : le générateur retire ce bloc) : hors mode d'essai, refus avant toute lecture.
    let essai = false;
    try { essai = enEssai() === true; } catch { essai = false; }
    if (!essai) throw refus('module_eteint');
    // gabarit:verrou-fin
    if (typeof lireReglageModules !== 'function') throw refus('module_eteint');
    let r;
    try { r = await lireReglageModules(); } catch { throw refus('modules_illisibles'); }
    if (r?.etat === 'indisponible') throw refus('modules_illisibles');
    if (r?.etat !== 'present') throw refus('module_eteint');
    const allumes = [...modulesActifs(r.brut)];
    // gabarit:verrou-debut : `verifierActivation` (la règle commune, ci-dessus) refuse tout module `gabarit` ; en mode d'essai, le témoin est lu dans le réglage lui-même.
    if (lireModulesMaison(r.brut).demandes.includes(MODULE_TEMOIN)) allumes.push(MODULE_TEMOIN);
    // gabarit:verrou-fin
    if (!allumes.includes(MODULE_TEMOIN)) throw refus('module_eteint');
    const { reserves } = lireModulesJeromeSeul(r.jeromeSeul, { modulesBrut: r.brut });
    if (reserves.includes(MODULE_TEMOIN) && !(await emailDans(comptesTitulaires, qui, 'normalisee'))) throw refus('module_eteint');
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const action = ACTIONS_TEMOIN.includes(demande?.action) ? demande.action : null;
    const noter = (statut, code) => journal({ evenement: 'temoin_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    try {
      const resultat = await jouer(appelant, demande, action);
      noter('ok');
      return resultat;
    } catch (e) {
      const erreur = traduireErreurTemoin(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  async function jouer(appelant, demande, action) {
    // 1. La voie, l'action, la personne.
    if (!VOIES_TEMOIN.includes(appelant?.voie)) throw refus('voie_refusee');
    if (!action) throw refus('action_inconnue');
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) throw refus('acces_refuse');
    if (appelant.voie !== 'navigateur') {
      let autorise = false;
      try { autorise = (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
      if (!autorise) throw refus('acces_refuse');
      if (action === 'temoin_exporter') throw refus('export_par_ecran');
      if (ECRITURES_TEMOIN.includes(action) && !PROFILS_ECRITURE_TEMOIN.includes(appelant.profil)) throw refus('lecture_seule');
    }
    // 2. Le module, puis la forme de la demande : toujours avant la configuration et la base.
    await exigerModule(qui);
    const d = verifierDemandeTemoin(action, demande);
    let config;
    try { config = await lireConfiguration(); } catch { throw refus('porte_non_branchee'); }

    if (appelant.aBlanc === true) throw refus('demande_invalide');
    const identite = { voie: appelant.voie, utilisateur: qui };
    const dans = (lectureSeule, travail) => acces.dansTransaction(config, identite, lectureSeule, async (cx) => {
      if ((await cx.interroger(SQL_INSTALLE)).rows[0]?.installe !== true) throw refus('non_installe');
      return travail(cx);
    });

    // 3. Une lecture.
    if (Object.hasOwn(LECTURES, action)) return dans(true, (cx) => LECTURES[action](cx, d));

    // 4. Une écriture : sans « confirme », la transaction est annulée et seul le récapitulatif sort.
    try {
      const r = await dans(false, async (cx) => {
        const joue = await GESTES[action](cx, d);
        if (!d.confirme) throw new Annulation(joue);
        return joue;
      });
      return { ecrit: !r.resultat.inchange, ...(r.resultat.id ? { id: r.resultat.id } : {}), ...(r.resultat.inchange ? { inchange: true } : {}) };
    } catch (e) {
      if (!(e instanceof Annulation)) throw e;
      return { ecrit: false, previsualisation: true, recapitulatif: e.valeur.recapitulatif, ...(e.valeur.resultat.inchange ? { inchange: true } : {}) };
    }
  }

  return { executer, actions: ACTIONS_TEMOIN, prefixe: PREFIXE_TEMOIN, ecranSeulement: true };
}
