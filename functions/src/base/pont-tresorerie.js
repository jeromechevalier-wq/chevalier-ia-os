// Le PONT des Achats vers la Trésorerie (migration 083, PR 2) : une routine du serveur (toutes les 5 minutes) et un contrôle de nuit. Ce fichier ne fait QUE appeler des fonctions de la base
// (tresorerie_pont_*) par la voie neutre « routine » : aucune règle métier ici, aucun insert ni update (un test le verrouille), aucun import des fichiers d'écriture des Achats ni du MCP.
// La base décide ce qui s'ajoute, se retire, se remet, se date : ce fichier ne fait que parcourir les listes page par page et rendre compte. Il n'écrit jamais dans les tables des Achats.
// Tout est injecté (configuration, connexion, horloge, journal) : les tests tournent sans base ni réseau.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';

const ROBOT = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
/** Durée au plus d'un passage (ms) : au-delà, on s'arrête proprement, le passage suivant reprend où la base en est (les listes ne rendent que ce qui reste à faire). */
export const BUDGET_PASSAGE_MS = 120_000;
export const TAILLE_PAGE = 100;
export const ESSAIS_MAX = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Fin silencieuse : la fonction n'existe pas encore, la table non plus, le schéma non plus (migration pas installée). */
const CODES_SILENCE = new Set(['42883', '42P01', '3F000']);
/** Pannes qui valent une nouvelle tentative (connexion perdue, verrou mortel, sérialisation). */
const CODES_REPRISE = new Set(['40P01', '40001', '57P01', '57P02', '57P03', '08000', '08003', '08006', '08001', '08004', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT']);
export const MESSAGE_ALERTE_CONTROLE = 'Trésorerie : le contrôle de nuit du pont a trouvé un écart.';

const LISTES = Object.freeze([
  { nom: 'ajouter', liste: 'tresorerie_pont_a_ajouter', geste: 'tresorerie_pont_ajouter' },
  { nom: 'retirer', liste: 'tresorerie_pont_a_retirer', geste: 'tresorerie_pont_retirer' },
  { nom: 'remettre', liste: 'tresorerie_pont_a_remettre', geste: 'tresorerie_pont_remettre' },
  { nom: 'dater', liste: 'tresorerie_pont_a_dater', geste: 'tresorerie_pont_dater' },
  // 199 : noter le montant payé. TOUJOURS LA DERNIÈRE : les quatre gestes d'avant ont déjà tourné. Liste absente (base sans la 199) = liste vide : le passage finit par sa sortie normale, bilan écrit.
  { nom: 'figer', liste: 'tresorerie_pont_a_figer', geste: 'tresorerie_pont_figer' },
]);
const COMPTEURS = Object.freeze({ ajouter: 'ajoutees', retirer: 'retirees', remettre: 'remises', dater: 'datees' });
/** La création des lignes des dépenses qui reviennent (migration 084) : à part des quatre listes du pont, car elle ne dépend pas du jour J. */
const GENERATION = Object.freeze({ liste: 'tresorerie_pont_a_generer', geste: 'tresorerie_pont_generer' });
const SQL_DEPART = 'select public.tresorerie_pont_depart()::text as depart';
const SQL_CONTROLE = 'select public.tresorerie_pont_controle() as controle';
const sqlListe = (nom) => `select cible_id, arrivee from public.${nom}($1::timestamptz, $2::uuid, $3::int)`;
const sqlGeste = (nom) => `select public.${nom}($1::uuid) as resultat`;

const estRefus = (e) => e?.code === '42501' || (e?.code === 'P0001' && /acces_refuse/.test(String(e?.detail ?? '')));
const estCoupure = (e) => e instanceof ErreurConnexionBase || CODES_REPRISE.has(e?.code) || /connection terminated|connection ended|not queryable/i.test(String(e?.message ?? ''));
const silencieux = (e) => e instanceof ConfigurationAbsente || CODES_SILENCE.has(e?.code);

/** Une ligne du journal du serveur : liste blanche, nombres et codes seulement (jamais un texte de facture ; le seul identifiant admis est l'uuid d'une facture). */
export function ligneDeJournalPont(entree) {
  const ligne = { severity: entree?.severity === 'ERROR' ? 'ERROR' : 'INFO', message: typeof entree?.message === 'string' ? entree.message.slice(0, 120) : 'pont tresorerie' };
  for (const c of ['action', 'code', 'motif', 'dureeMs', 'ajoutees', 'retirees', 'remises', 'datees', 'figees', 'figees_corrigees', 'erreurs', 'restantes', 'creees', 'repetitions', 'jour_j', 'a', 'c', 'd', 'e', 'g', 'f', 'reparees']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  if (typeof entree?.cibleId === 'string' && UUID.test(entree.cibleId)) ligne.cibleId = entree.cibleId;
  return JSON.stringify(ligne);
}

/** Identifiant du module dans le registre (functions/partage/registre.js) : la Trésorerie n'existe que dans la maison qui l'a allumé (champ `modules` de sa fiche). */
export const MODULE_TRESORERIE = 'tresorerie';

/**
 * Fabrique le service. Injecté : lireConfiguration (lève ConfigurationAbsente), ouvrirConnexion, maintenant (ms), journal(evenement),
 * lireModulesActifs (15/12/2026) : rend la liste des modules allumés de la maison (lève si la fiche est illisible). Une maison sans le module Trésorerie n'a pas ses fonctions
 * (migrations 082 à 087 installées seulement là où le module existe) : les trois routines s'arrêtent alors AVANT d'ouvrir la base, sans erreur, avec au plus une ligne d'info
 * par vie d'instance. Fiche illisible : on continue comme avant. Sans lecteur (tests anciens), pas de contrôle : comportement d'avant.
 */
export function creerServicePont({ lireConfiguration, ouvrirConnexion, maintenant = () => Date.now(), journal = () => {}, lireModulesActifs = null }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  let moduleAbsentDit = false;   // « module absent » : une seule ligne d'info par vie d'instance, pas 288 par jour

  /**
   * Rend 'module_absent' si la fiche de la maison est LUE et ne liste pas la Trésorerie (avec au plus une ligne d'info par vie d'instance) ; sinon null : module allumé, ou fiche
   * illisible (on continue comme avant : une panne durable de lecture ne doit pas arrêter le pont en silence, la base dira elle-même si ses fonctions manquent).
   */
  async function moduleAbsent({ sansJournal = false } = {}) {
    if (!lireModulesActifs) return null;
    let modules;
    try { modules = await lireModulesActifs(); } catch { return null; }
    if (Array.isArray(modules) && modules.includes(MODULE_TRESORERIE)) return null;
    if (!moduleAbsentDit && !sansJournal) { moduleAbsentDit = true; journal({ severity: 'INFO', message: 'pont tresorerie : module absent de cette maison, rien à faire', action: 'pont_module', motif: 'module_absent' }); }
    return 'module_absent';
  }

  async function avecReprises(travail) {
    let derniere;
    for (let essai = 1; essai <= ESSAIS_MAX; essai += 1) {
      try { return await travail(); } catch (e) {
        derniere = e;
        if (!(estCoupure(e) && essai < ESSAIS_MAX)) throw e;
      }
    }
    throw derniere;
  }

  /** Un passage : ajouter, retirer, remettre, dater, noter les montants payés, page par page. Rend le bilan (nombres). Ne lève pas pour une facture qui échoue : elle est comptée et sautée. */
  async function passage({ budgetMs = BUDGET_PASSAGE_MS, sansJournal = false } = {}) {
    const debut = maintenant();
    const bilan = { ajoutees: 0, retirees: 0, remises: 0, datees: 0, figees: 0, figees_corrigees: 0, erreurs: 0, restantes: 0 };
    // Les sorties « normales » de la passe de 5 minutes (pas branchée, pas installée, jour J non réglé) n'écrivent RIEN : 288 lignes par jour de bruit sinon (brief §3.3).
    const MUETS = new Set(['pas_branchee', 'pas_installe', 'jour_j_non_regle']);
    const sortie = (motif, severity = 'INFO') => { if (!MUETS.has(motif) && !sansJournal) journal({ severity, message: `pont tresorerie : ${motif}`, action: 'pont_passage', motif, dureeMs: maintenant() - debut, ...bilan }); return { ...bilan, rien: motif }; };
    const absent = await moduleAbsent({ sansJournal });
    if (absent) return { ...bilan, rien: absent };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      if (e instanceof ConfigurationAbsente) return sortie('pas_branchee');
      return sortie('configuration_illisible', 'ERROR');
    }
    try {
      const depart = await acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(SQL_DEPART)).rows[0]?.depart ?? null);
      if (!depart) return sortie('jour_j_non_regle');
    } catch (e) {
      if (silencieux(e)) return sortie('pas_installe');
      if (estRefus(e)) return sortie('acces_refuse', 'ERROR');
      if (e instanceof ErreurConnexionBase || estCoupure(e)) return sortie('base_injoignable', 'ERROR');
      return sortie('panne', 'ERROR');
    }
    let refuse = false;
    for (const { nom, liste, geste } of LISTES) {
      let apres = null;
      let apresId = null;
      for (;;) {
        if (maintenant() - debut > budgetMs) { bilan.restantes += 1; return sortie('budget_epuise'); }
        let page;
        try {
          page = await avecReprises(() => acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(sqlListe(liste), [apres, apresId, TAILLE_PAGE])).rows));
        } catch (e) {
          if (silencieux(e)) { if (nom === 'figer') break; return sortie('pas_installe'); }
          if (estRefus(e)) return sortie('acces_refuse', 'ERROR');
          bilan.erreurs += 1;
          if (!sansJournal) journal({ severity: 'ERROR', message: `pont tresorerie : liste ${nom} illisible`, action: 'pont_liste', code: String(e?.code ?? 'inconnu').slice(0, 20) });
          break;
        }
        if (!page.length) break;
        for (const ligne of page) {
          if (maintenant() - debut > budgetMs) { bilan.restantes += 1; return sortie('budget_epuise'); }
          try {
            const r = await avecReprises(() => acces.dansTransaction(config, ROBOT, false, async (cx) => (await cx.interroger(sqlGeste(geste), [ligne.cible_id])).rows[0]?.resultat));
            // « figer » compte des ÉCHÉANCES (une ligne peut en avoir plusieurs) ; les quatre autres comptent des lignes.
            if (r?.fait) {
              if (nom === 'figer') { bilan.figees += Number(r.nb) || 0; bilan.figees_corrigees += Number(r.corrigees_apres) || 0; } else bilan[COMPTEURS[nom]] += 1;
            }
          } catch (e) {
            if (estRefus(e)) refuse = true;
            bilan.erreurs += 1;
            if (!sansJournal) journal({ severity: 'ERROR', message: `pont tresorerie : ${nom} refusée ou en échec`, action: 'pont_geste', code: String(e?.code ?? 'inconnu').slice(0, 20), cibleId: ligne.cible_id });
          }
        }
        const derniere = page[page.length - 1];
        if (page.length < TAILLE_PAGE) break;
        apres = derniere.arrivee;
        apresId = derniere.cible_id;
      }
    }
    return sortie(refuse ? 'acces_refuse' : bilan.erreurs ? 'avec_erreurs' : 'ok', refuse || bilan.erreurs ? 'ERROR' : 'INFO');
  }

  /**
   * La création à l'avance des lignes des dépenses qui reviennent (PR 5, migration 084) : UNE FOIS PAR JOUR, indépendante du jour J (elle ne lit que les dépenses qui reviennent). Même règles que `passage` :
   * page par page, un geste par transaction, un échec est compté et sauté. Les mêmes sorties silencieuses (pas branchée, pas installée) ; jamais une valeur dans le journal.
   */
  async function generation({ budgetMs = BUDGET_PASSAGE_MS } = {}) {
    const debut = maintenant();
    const bilan = { creees: 0, repetitions: 0, erreurs: 0 };
    const sortie = (motif, severity = 'INFO') => { journal({ severity, message: `pont tresorerie : generation ${motif}`, action: 'pont_generation', motif, dureeMs: maintenant() - debut, ...bilan }); return { ...bilan, motif }; };
    const absent = await moduleAbsent();
    if (absent) return { ...bilan, motif: absent };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      if (e instanceof ConfigurationAbsente) return { ...bilan, motif: 'pas_branchee' };
      return sortie('configuration_illisible', 'ERROR');
    }
    let apres = null;
    let apresId = null;
    for (;;) {
      if (maintenant() - debut > budgetMs) return sortie('budget_epuise');
      let page;
      try {
        page = await avecReprises(() => acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(sqlListe(GENERATION.liste), [apres, apresId, TAILLE_PAGE])).rows));
      } catch (e) {
        if (silencieux(e)) return { ...bilan, motif: 'pas_installe' };
        if (estRefus(e)) return sortie('acces_refuse', 'ERROR');
        return sortie('panne', 'ERROR');
      }
      if (!page.length) break;
      for (const r of page) {
        if (maintenant() - debut > budgetMs) return sortie('budget_epuise');
        try {
          const res = await avecReprises(() => acces.dansTransaction(config, ROBOT, false, async (cx) => (await cx.interroger(sqlGeste(GENERATION.geste), [r.cible_id])).rows[0]?.resultat));
          if (res?.fait) { bilan.repetitions += 1; bilan.creees += Number.isInteger(res.creees) ? res.creees : 0; }
        } catch (e) {
          bilan.erreurs += 1;
          journal({ severity: 'ERROR', message: 'pont tresorerie : generation en échec', action: 'pont_generation_geste', code: String(e?.code ?? 'inconnu').slice(0, 20) });
        }
      }
      if (page.length < TAILLE_PAGE) break;
      apres = page[page.length - 1].arrivee;
      apresId = page[page.length - 1].cible_id;
    }
    return sortie(bilan.erreurs ? 'avec_erreurs' : 'ok', bilan.erreurs ? 'ERROR' : 'INFO');
  }

  /** Le contrôle de nuit : un passage de réparation, puis le contrôle en LECTURE SEULE. Une ligne de journal, au format fixe ; ERROR si (a), (c), (d) ou (g) n'est pas à zéro. */
  async function controleDeNuit({ reparer = () => passage({ sansJournal: true }) } = {}) {
    const debut = maintenant();
    const absent = await moduleAbsent();
    if (absent) return { rien: absent };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      if (e instanceof ConfigurationAbsente) return { rien: 'pas_branchee' };
      journal({ severity: 'ERROR', message: MESSAGE_ALERTE_CONTROLE, action: 'pont_controle', motif: 'configuration_illisible' });
      return { rien: 'configuration_illisible' };
    }
    let reparees = 0;
    let erreursReparation = 0;
    let figees = 0;
    let figeesCorrigees = 0;
    try { const b = await reparer(); reparees = (b?.ajoutees ?? 0) + (b?.retirees ?? 0) + (b?.remises ?? 0) + (b?.datees ?? 0); erreursReparation = Number(b?.erreurs) || 0; figees = Number(b?.figees) || 0; figeesCorrigees = Number(b?.figees_corrigees) || 0; } catch { /* le contrôle voit alors les écarts restants */ }
    let c;
    try {
      c = await acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(SQL_CONTROLE)).rows[0]?.controle ?? null);
    } catch (e) {
      if (silencieux(e)) return { rien: 'pas_installe' };
      journal({ severity: 'ERROR', message: MESSAGE_ALERTE_CONTROLE, action: 'pont_controle', motif: 'controle_impossible', code: String(e?.code ?? 'inconnu').slice(0, 20), dureeMs: maintenant() - debut });
      return { rien: 'controle_impossible' };
    }
    if (!c || c.jour_j === false) {
      journal({ severity: 'INFO', message: 'pont tresorerie : jour J non réglé', action: 'pont_controle', motif: 'jour_j_non_regle', dureeMs: maintenant() - debut });
      return { rien: 'jour_j_non_regle' };
    }
    const n = (v) => Number(v) || 0;
    const ecart = n(c.a) + n(c.c) + n(c.d) + n(c.g) + erreursReparation > 0;
    journal({
      severity: ecart ? 'ERROR' : 'INFO',
      message: ecart ? MESSAGE_ALERTE_CONTROLE : 'pont tresorerie : contrôle de nuit sans écart',
      action: 'pont_controle', a: n(c.a), c: n(c.c), d: n(c.d), e: n(c.e), g: n(c.g), f: n(c.f), erreurs: erreursReparation, reparees, figees, figees_corrigees: figeesCorrigees, dureeMs: maintenant() - debut,
    });
    return { ecart, controle: c, reparees };
  }

  return { passage, generation, controleDeNuit };
}
