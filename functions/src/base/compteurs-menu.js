// Les chiffres du menu en UN appel (PERF1 · P2, 16/12/2026) : l'action de LECTURE `compteurs_menu` de la porte (route POST /action/compteurs_menu), pour l'écran seulement.
// Avant : chaque module lisait ses chiffres un par un depuis le navigateur (jusqu'à une douzaine de lectures au montage du menu, pour trois connexions à la base).
// Décisions de Jérôme du 16/12/2026 : les 5 règles passent côté serveur SANS changer, et la règle vit dans UN SEUL fichier, lu par l'écran ET par le serveur (pas de copie à la main) :
//   achats.factures-a-examiner      : achatsfactures/compteur-menu.js, compterAExaminer (le filtre de la vue du compteur de la liste, vues.js) ;
//   achats.hausses-a-traiter        : achatscommun/periode-base.js, compterHaussesAvec (lignes de v_hausses_a_traiter, comptées par la base) ;
//   achats.negociations-fournisseurs: achatscommun/statuts-fournisseurs.js, compterFournisseursEnCours (lireStatutsFournisseurs + nombreFournisseursEnCours) ;
//   achats.articles-suggestions     : achatsarticles/compteur-menu.js, compterSuggestionsDe (nombreSuggestions, la règle du bouton de filtre) ;
//   courrier.pieces-a-valider       : courrier/compteur-menu.js, compterPiecesAValider (v_courrier_compteurs), seulement si le module Courrier est actif.
// Ces fichiers sont copiés TELS QUELS dans functions/partage/modules/ par scripts/preparer-fonctions.js (avant chaque test et chaque déploiement, jamais commités).
// Garde-fous (verrouillés par tests/compteurs-menu-porte.test.js) :
//  1. voie : l'écran seulement (jeton vérifié par la porte, service d'écran à préfixe : n8n, robots et assistants sont refusés AVANT la base) ; refait ici ;
//  2. une seule transaction `begin read only`, voie et rôle de l'écran (les mêmes droits que ses lectures directes : LECTURES_NAVIGATEUR), espace posé par le SERVEUR ;
//  3. les lectures passent par porte-requetes.js (colonnes nommées, tri, pages de 1 000 lignes, 20 pages au plus, comme le navigateur) ; aucune écriture ;
//  4. seulement les compteurs des MODULES ACTIFS de la maison (même règle que l'écran : champ `modules` de reglages_maison/ecran ; absent = les modules d'avant, sans ceux
//     « surReglage ») ; réglage illisible = 503, jamais « aucun module » à la place d'une panne ;
//  5. un compteur illisible vaut null (pastille vide, jamais 0) sans faire tomber les autres (un point de reprise par compteur) ;
//  6. journal : action, statut, code, durée, nombres de compteurs ; jamais une valeur, un nom ni un e-mail ;
//  7. modules réservés au titulaire (16/12/2026, champ `modules_jerome_seul` de reglages_maison/ecran, mcp/outils-maison.js) : pour un compte qui n'est pas dans
//     comptes_jerome_seul (`comptesTitulaires`, casse et espaces ignorés ; fiche illisible = non titulaire), les clés des modules réservés effectifs sont retirées de la réponse,
//     même demandées ; la liste des titulaires n'est lue que si un module est réservé.
// Réservé à la maison qui a la base (basePorte, RESERVEES_JEROME) : rien dans functions-plateforme/ (.github/A-FAIRE.md).
import { creerAccesBase, ConfigurationAbsente, LECTURES_NAVIGATEUR } from './porte-base.js';
import { analyserRequete, sqlLecture, sqlCompte, ErreurPorte, LIMITE_MAX } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { modulesActifsMaison, reservesDeLaMaison, malFormesDeLaMaison, CODE_RESERVES_MAL_FORMES } from '../mcp/outils-maison.js';
import { comptesJeromeSeul, emailDans } from '../securite/reglages-maison.js';
import { MODULES_DECLARES } from '../../partage/registre.js';
import { compterAExaminer } from '../../partage/modules/achatsfactures/compteur-menu.js';
import { compterSuggestionsDe } from '../../partage/modules/achatsarticles/compteur-menu.js';
import { compterHaussesAvec } from '../../partage/modules/achatscommun/periode-base.js';
import { compterFournisseursEnCours } from '../../partage/modules/achatscommun/statuts-fournisseurs.js';
import { compterPiecesAValider } from '../../partage/modules/courrier/compteur-menu.js';

export const ACTION_COMPTEURS_MENU = 'compteurs_menu';
export const PREFIXE_COMPTEURS = 'compteurs_';
/** Les pages lues au plus par table (comme le navigateur, js/os/supabase.js : PAGES_MAX) ; au-delà la lecture est « coupée » et le compteur vaut null (prudence : à 20 000 lignes tout juste, le serveur dit « coupée » là où l’écran recompte). */
export const PAGES_MAX = 20;

/**
 * Les compteurs connus, dans l'ordre où ils sont calculés (les plus légers d'abord), avec le module qui les porte (registre.js : `compteur` d'une entrée du menu ou
 * `compteurMenu` d'un module ; un test vérifie l'accord). `compter(client, maintenant)` rend un entier >= 0, ou null.
 */
async function compterEcheances(c) {
  const { lignes } = await c.lire('v_echeances_etats', { colonnes: ['id'], filtres: [['a_traiter', 'is', true]], tri: ['id'] });
  if (lignes.length) return lignes.length;
  return (await c.compter('v_echeances_etats', 'id')) > 0 ? 0 : null;
}

export const COMPTEURS = Object.freeze([
  Object.freeze({ cle: 'courrier.pieces-a-valider', module: 'courrier', compter: (c) => compterPiecesAValider(c) }),
  Object.freeze({ cle: 'achats.factures-a-examiner', module: 'achatsfactures', compter: (c) => compterAExaminer(c) }),
  Object.freeze({ cle: 'achats.hausses-a-traiter', module: 'tableauachats', compter: (c) => compterHaussesAvec(c) }),
  Object.freeze({ cle: 'achats.articles-suggestions', module: 'achatsarticles', compter: (c) => compterSuggestionsDe(c) }),
  Object.freeze({ cle: 'achats.negociations-fournisseurs', module: 'tableauachats', compter: (c, maintenant) => compterFournisseursEnCours(c, maintenant) }),
  // Échéances (E1-B) : les lignes « à traiter » de la seule vue des états (lecture bornée à elle, jamais ouverte au navigateur). Aucune échéance du tout : inconnu (null), jamais une coche verte.
  Object.freeze({ cle: 'echeances.a-traiter', module: 'echeances', lectures: Object.freeze(['v_echeances_etats']), compter: (c) => compterEcheances(c) }),
]);
export const CLES_COMPTEURS = Object.freeze(COMPTEURS.map((x) => x.cle));

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide : liste de compteurs inconnue.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_MODULES_ILLISIBLES = 'Les modules de l\'espace ne se lisent pas pour l\'instant : réessaie dans un instant.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';

/** Un nombre entier >= 0, ou null (jamais autre chose). */
const valide = (n) => (Number.isInteger(n) && n >= 0 ? n : null);

/**
 * Les modules actifs de la maison, avec la MÊME règle que l'écran (js/os/maison-modules.js, modulesDeLaMaison) : champ `modules` présent = ceux qu'il liste (dépendances vérifiées) ;
 * absent = les modules d'avant, sauf ceux « surReglage » (Courrier, Trésorerie…), qui ne s'allument que si le champ les liste. `reglage` = { etat, brut } de lireReglageDevisEcran.
 * Réglage illisible : lève (le service répond 503 ; jamais « aucun module » à la place d'une panne).
 */
export function modulesPourCompteurs(reglage) {
  if (reglage?.etat === 'present') return modulesActifsMaison(reglage.brut);
  if (reglage?.etat === 'absent') return MODULES_DECLARES.filter((m) => m.surReglage !== true).map((m) => m.id);
  throw new ErreurPorte(503, 'modules_illisibles', MESSAGE_MODULES_ILLISIBLES);
}

/**
 * Opérateurs permis côté serveur : liste FERMÉE. `eq`, `in`, `is` (les compteurs) ; `neq` et `ilike` (PERF1 · P5 : la page d'une facture). Jamais `like`, `gt`… tant
 * qu'aucune lecture partagée ne les emploie.
 */
export const OPERATEURS_SERVEUR = Object.freeze(['eq', 'neq', 'in', 'is', 'ilike']);

/**
 * Valeur d'un filtre au format de la porte, EXACTEMENT comme `valeurFiltre` de js/os/supabase.js : `in` prend une liste, `is` null/true/false ; `ilike` : « \ » → « \\ » et
 * « * » → « \* » (l'étoile est littérale, comme au navigateur) ; `eq` et `neq` : la valeur telle quelle (une valeur absente est refusée, comme au navigateur).
 */
function valeurFiltre(op, v) {
  if (!OPERATEURS_SERVEUR.includes(op)) throw new ErreurPorte(400, 'filtre_refuse', 'Filtre non pris en charge par les lectures du serveur.');
  if (v === undefined || (v === null && op !== 'is')) throw new ErreurPorte(400, 'filtre_refuse', `Le filtre « ${op} » attend une valeur.`);
  if (op === 'in') {
    if (!Array.isArray(v)) throw new ErreurPorte(400, 'filtre_refuse', 'Le filtre « in » attend une liste.');
    return `(${v.map((x) => `"${String(x).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')})`;
  }
  if (op === 'is') return v === null ? 'null' : String(Boolean(v));
  if (op === 'ilike') return String(v).replaceAll('\\', '\\\\').replaceAll('*', '\\*');
  return String(v);
}

/** Une erreur de la porte, avec le code que lit l'écran (`codeServeur`) : les fichiers communs reconnaissent ainsi une vue absente de la même façon qu'au navigateur. */
const refus = (statut, code, message) => Object.assign(new ErreurPorte(statut, code, message), { codeServeur: code });

/**
 * Le client de lecture du SERVEUR, avec la même forme que celui du navigateur (js/os/supabase.js) : `lire(table, { colonnes, filtres, tri })` → { lignes, tronque } et
 * `compter(table, colonne)` → nombre. Seulement les tables et vues que l'écran peut lire (LECTURES_NAVIGATEUR) ; requêtes fabriquées par porte-requetes.js (catalogue du rôle).
 */
export function clientServeur(cx, catalogue, { lectures = LECTURES_NAVIGATEUR } = {}) {
  // UNE requête à la fois sur la connexion (les fichiers communs lisent en parallèle, Promise.all) ; `fermer()` (fin du compteur) refuse les lectures restantes d'une
  // lecture sœur abandonnée et attend la requête en cours : rien ne s'exécute plus après le point de reprise de ce compteur.
  let file = Promise.resolve();
  let ferme = false;
  const interroger = (sql, valeurs) => {
    const p = file.then(() => {
      if (ferme) throw refus(503, 'lecture_fermee', 'Lecture abandonnée (compteur terminé).');
      return cx.interroger(sql, valeurs);
    });
    file = p.catch(() => {});
    return p;
  };
  const ouverte = (table) => {
    if (!lectures.includes(table)) throw refus(403, 'lecture_refusee', 'Lecture refusée pour cette table.');
    if (!catalogue?.relations?.get(table)) throw refus(404, 'relation_inconnue', 'Table ou vue inconnue.');
  };
  /** Les paires de la requête (`select`, filtres, `order`), comme l'adresse que fabrique `lire` du navigateur : exportées pour le test croisé (PERF1 · P5). */
  function paires(table, { colonnes, filtres = [], tri = [] } = {}) {
    ouverte(table);
    if (!Array.isArray(colonnes) || colonnes.length === 0) throw refus(400, 'colonnes_absentes', 'Il faut nommer les colonnes à lire.');
    const base = [['select', colonnes.join(',')]];
    for (const [col, op, val] of filtres) base.push([col, `${op}.${valeurFiltre(op, val)}`]);
    const cles = tri.map((t) => (typeof t === 'string' ? { col: t, asc: true } : { col: t.col, asc: t.asc !== false }));
    if (cles.length) base.push(['order', cles.map((t) => `${t.col}.${t.asc ? 'asc' : 'desc'}`).join(',')]);
    return { base, triee: cles.length > 0 };
  }
  // `tailleLot` et `pagesMax` (PERF1 · P5) : la MÊME sémantique que `lire` du navigateur derrière la porte (lot borné entre 1 et 1 000, page non pleine = fin, pas de 2e page sans
  // tri) ; sans eux, exactement comme avant (pages de 1 000 lignes, 20 au plus) : les compteurs ne changent pas.
  async function lire(table, { colonnes, filtres = [], tri = [], tailleLot = LIMITE_MAX, pagesMax = PAGES_MAX } = {}) {
    const { base, triee } = paires(table, { colonnes, filtres, tri });
    const lot = Math.min(LIMITE_MAX, Math.max(1, Math.floor(Number(tailleLot)) || LIMITE_MAX));
    const maxPages = Math.min(PAGES_MAX, Math.max(1, Math.floor(Number(pagesMax)) || PAGES_MAX));
    const lignes = [];
    let plein = false;
    let pages = 0;
    while (pages < maxPages) {
      if (pages >= 1 && !triee) throw refus(400, 'tri_absent', 'Lecture sur plusieurs pages sans tri : refusée.');
      const a = analyserRequete([...base, ['limit', String(lot)], ['offset', String(pages * lot)]], catalogue, table);
      const l = sqlLecture(table, a);
      const r = (await interroger(l.sql, l.valeurs)).rows;
      lignes.push(...r);
      pages += 1;
      plein = r.length >= lot;
      if (!plein) break;
    }
    return { lignes, tronque: plein && pages >= maxPages };
  }
  async function compter(table, colonne) {
    ouverte(table);
    const a = analyserRequete([['select', colonne]], catalogue, table);
    const c = sqlCompte(table, a);
    const total = Number((await interroger(c.sql, c.valeurs)).rows[0]?.total);
    if (!Number.isInteger(total) || total < 0) throw refus(500, 'reponse_inattendue', 'Réponse inattendue de la base : pas de nombre.');
    return total;
  }
  async function fermer() { ferme = true; await file; }
  return { lire, compter, fermer, paires };
}

/**
 * Le service, branché dans la route /action de la porte comme un service d'écran (préfixe `compteurs_`). `executer(appelant, demande)` : appelant = { voie, email },
 * demande = { action, cles? } ; `cles` : les compteurs voulus (ceux du menu affiché), tous par défaut. Rend { compteurs: { <cle>: n | null } } (la porte ajoute `ok: true`) :
 * seulement les compteurs demandés ET portés par un module actif.
 * Dépendances : `lireConfiguration`, `ouvrirConnexion` (les mêmes que la porte) ; `lireReglageModules()` → { etat, brut, jeromeSeul } (coeur/config.js, lireReglageMaisonEcran) ;
 * `comptesTitulaires` : comptes_jerome_seul de la fiche de la maison (fonction asynchrone ou tableau), lu seulement si un module est réservé.
 */
export function creerServiceCompteursMenu({ lireConfiguration, ouvrirConnexion, lireReglageModules, comptesTitulaires = comptesJeromeSeul, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code, nombres = {}) => journal({ action: ACTION_COMPTEURS_MENU, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut, ...nombres });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const cles = d.cles === undefined ? CLES_COMPTEURS : d.cles;
    if (Object.keys(d).some((k) => !['action', 'cles'].includes(k)) || !Array.isArray(cles) || cles.length === 0 || cles.length > CLES_COMPTEURS.length
      || cles.some((c) => !CLES_COMPTEURS.includes(c)) || new Set(cles).size !== cles.length) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    let actifs;
    let reserves = [];
    try {
      const reglage = await lireReglageModules();
      actifs = modulesPourCompteurs(reglage);
      reserves = reservesDeLaMaison(reglage);
      const malFormes = malFormesDeLaMaison(reglage); // champ modules_jerome_seul mal formé : une ligne SANS valeur (code + nombre)
      if (malFormes) journal({ action: ACTION_COMPTEURS_MENU, statut: 'avertissement', code: CODE_RESERVES_MAL_FORMES, reservesMalFormes: malFormes });
    } catch (e) { refuser(e instanceof ErreurPorte ? e : new ErreurPorte(503, 'modules_illisibles', MESSAGE_MODULES_ILLISIBLES)); }
    // Modules réservés : retirés pour un compte qui n'est pas titulaire (liste lue seulement s'il y a un module réservé ; illisible = non titulaire).
    if (reserves.length && !(await emailDans(comptesTitulaires, qui, 'normalisee'))) actifs = actifs.filter((id) => !reserves.includes(id));
    const voulus = COMPTEURS.filter((x) => cles.includes(x.cle) && actifs.includes(x.module));
    if (!voulus.length) { noter('ok', null, { demandes: cles.length, rendus: 0, illisibles: 0 }); return { compteurs: {} }; }
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }

    const compteurs = {};
    const codes = [];
    try {
      await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, async (cx, cat) => {
        const quand = new Date(maintenant());
        for (const x of voulus) {
          // Un point de reprise par compteur : une erreur de la base sur l'un ne fait pas tomber les autres (le compteur vaut alors null : pastille vide).
          await cx.interroger('savepoint compteur_menu');
          const client = clientServeur(cx, cat, x.lectures ? { lectures: x.lectures } : {}); // un client par compteur, fermé avant le point de reprise
          let n = null;
          try { n = valide(await x.compter(client, quand)); } catch (e) { codes.push(`${x.cle.split('.').pop()}_${String(e?.code ?? 'erreur')}`); }
          await client.fermer();
          try {
            await cx.interroger('release savepoint compteur_menu');
          } catch {
            // Transaction abîmée par une erreur rattrapée plus bas (fichier commun) : on revient au point de reprise, et le nombre ne compte pas.
            await cx.interroger('rollback to savepoint compteur_menu');
            n = null;
          }
          compteurs[x.cle] = n;
        }
      });
    } catch (e) {
      refuser(e instanceof ErreurPorte ? e : new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
    for (const c of codes) journal({ action: ACTION_COMPTEURS_MENU, statut: 'erreur', code: c.slice(0, 40), dureeMs: maintenant() - debut });
    noter('ok', null, { demandes: cles.length, rendus: voulus.length, illisibles: Object.values(compteurs).filter((n) => n === null).length });
    return { compteurs };
  }

  return { prefixe: PREFIXE_COMPTEURS, ecranSeulement: true, executer, actions: Object.freeze([ACTION_COMPTEURS_MENU]) };
}
