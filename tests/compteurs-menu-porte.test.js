// Les chiffres du menu en UN appel (PERF1 · P2, 16/12/2026) : l'action de lecture `compteurs_menu` de la porte (functions/src/base/compteurs-menu.js) et l'appel de l'écran
// (js/os/badges.js). Faux `pg` en mémoire qui exécute les requêtes fabriquées par porte-requetes.js sur un jeu de données inventé : aucune base réelle, aucun réseau.
//  P2.1 un seul appel à la porte pour tous les compteurs, aucune lecture de table par l'écran ; P2.2 compteur inconnu = null (pastille vide), jamais 0 ;
//  P2.3 pour chaque compteur, le chiffre du serveur = celui que l'écran calcule aujourd'hui sur le même jeu de données ; P2.4 garde-fous (voie, modules actifs, demande, copie).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { creerServiceCompteursMenu, modulesPourCompteurs, COMPTEURS, CLES_COMPTEURS, ACTION_COMPTEURS_MENU, PREFIXE_COMPTEURS } from '../functions/src/base/compteurs-menu.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { lireCompteursServeur, promessesCompteurs, oublierCompteursServeur, GARDE_COMPTEURS_MS, annoncerCompteur } from '../js/os/badges.js';
import { estEcriture } from '../js/os/supabase.js';
import { GROUPES_MENU, MODULES_DECLARES } from '../js/os/registre.js';
import { nombreAExaminer } from '../js/modules/achatsfactures/compteur-menu.js';
import { creerDonnees as donneesFactures } from '../js/modules/achatsfactures/donnees.js';
import { nombreSuggestions } from '../js/modules/achatsarticles/compteur-menu.js';
import { lireStatutsFournisseurs, nombreFournisseursEnCours, oublierVueLegereAbsente } from '../js/modules/achatscommun/statuts-fournisseurs.js';
import { creerDonnees as donneesCourrier } from '../js/modules/courrier/donnees.js';

const ESPACE = 'espace-essai';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const NEG = (id, art, fo, etat, extra = {}) => ({ decision_id: id, article_fournisseur_id: art, fournisseur_id: fo, etat, depuis: '2026-11-01', decide_le: '2026-11-01T10:00:00Z',
  decision_archivee_le: null, terminee_sans_resultat: false, designation: `Article fictif ${art}`, reference_fournisseur: `R-${art}`, saisi_le: null, fin_le: null, ...extra });

/** Le jeu de données inventé (noms fictifs). Négociations : F1 en négociation, F3 à négocier, F2 à décider (a4 en hausse), F4 terminé seulement : 3 fournisseurs en cours. */
const TABLES = () => ({
  factures: [
    { id: 'x1', statut: 'a_valider', archivee_le: null },
    { id: 'x3', statut: 'acceptee', archivee_le: null }, { id: 'x4', statut: 'a_valider', archivee_le: null }, { id: 'x5', statut: 'refusee', archivee_le: null },
  ],
  v_hausses_a_traiter: [{ article_fournisseur_id: 'a4' }, { article_fournisseur_id: 'a1' }],
  v_negociations_etats: [NEG('d1', 'a1', 'F1', 'a_negocier'), NEG('d2', 'a2', 'F2', 'negociee'), NEG('d3', 'a3', 'F3', 'a_negocier'), NEG('d4', 'a5', 'F4', 'refusee')],
  v_discussions: [{ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'en_discussion', decision_archivee_le: null }, { decision_id: 'd3', article_fournisseur_id: 'a3', etat: 'a_negocier', decision_archivee_le: null },
    { decision_id: 'd2', article_fournisseur_id: 'a2', etat: 'accord', decision_archivee_le: null }, { decision_id: 'd4', article_fournisseur_id: 'a5', etat: 'refusee', decision_archivee_le: null }],
  articles_fournisseur: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((id, i) => ({ id, fournisseur_id: ['F1', 'F2', 'F3', 'F2', 'F4', 'F1'][i] })),
  rapprochements_articles: [
    { article_fournisseur_id: 'a1', article_reference_id: 'r1', valide_le: null }, { article_fournisseur_id: 'a2', article_reference_id: 'r1', valide_le: null },
    { article_fournisseur_id: 'a3', article_reference_id: 'r2', valide_le: '2026-11-01T10:00:00Z' }, { article_fournisseur_id: 'a6', article_reference_id: 'r3', valide_le: null },
  ],
  v_courrier_compteurs: [{ a_valider: 7, ranges: 12, tous: 19 }],
});

/** Les lignes d'une table qui passent les filtres (`eq`, `in`, `is null`) : le même sens pour le faux pg et le faux client du navigateur. */
const passe = (l, [col, op, val]) => (op === 'neq' ? String(l[col]) !== String(val) : op === 'ilike' ? String(l[col] ?? '').toLowerCase() === String(val).toLowerCase() : op === 'eq' ? String(l[col]) === String(val) : op === 'in' ? val.map(String).includes(String(l[col])) : op === 'is' ? (val === null ? l[col] === null || l[col] === undefined : l[col] === val) : true);

/** Faux client du NAVIGATEUR (forme de js/os/supabase.js) : `lire` et `compter` sur le jeu de données ; il compte ses lectures. */
function fauxClientEcran(tables = TABLES(), { absentes = [] } = {}) {
  const lectures = [];
  const absente = (t) => Object.assign(new Error('relation inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
  return {
    lectures,
    async lire(t, { colonnes, filtres = [] } = {}) {
      lectures.push(t);
      if (absentes.includes(t) || !tables[t]) throw absente(t);
      const lignes = tables[t].filter((l) => filtres.every((f) => passe(l, f))).map((l) => Object.fromEntries(colonnes.map((c) => [c, l[c] ?? null])));
      return { lignes, tronque: false };
    },
    async compter(t) { lectures.push(t); if (absentes.includes(t) || !tables[t]) throw absente(t); return tables[t].length; },
  };
}

/** Faux `pg` : exécute les SELECT et COUNT fabriqués par porte-requetes.js (where : `"c" = $n`, `"c" = any($n)`, `"c" is null`) ; `panne` : tables qui lèvent une erreur SQL. */
function fausseBase({ tables = TABLES(), panne = [] } = {}) {
  const journal = [];
  const catalogue = Object.entries(tables).flatMap(([relation, lignes]) => [...new Set(lignes.flatMap((l) => Object.keys(l)))].map((colonne) => ({ relation, colonne, type: 'text' })));
  let abimee = false;
  const etat = { enCours: 0, max: 0 };
  const ouvrir = async () => ({
    async interroger(sql, valeurs = []) {
      etat.enCours += 1;
      etat.max = Math.max(etat.max, etat.enCours);
      try { await new Promise((r) => setImmediate(r)); return executer(sql, valeurs); } finally { etat.enCours -= 1; }
    },
    liberer() {},
  });
  function executer(sql, valeurs) {
    {
      journal.push(sql);
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: catalogue };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (sql.startsWith('rollback to savepoint')) { abimee = false; return { rows: [] }; }
      if (abimee) throw Object.assign(new Error('transaction abîmée'), { code: '25P02' });
      const m = /^select (.*?) from public\."(\w+)"(?: where (.*?))?(?: order by .*?)?(?: limit \$\d+ offset \$\d+)?$/s.exec(sql);
      if (!m) return { rows: [] };
      const [, select, t, where] = m;
      if (panne.includes(t)) { abimee = true; throw Object.assign(new Error('panne'), { code: '57014' }); }
      const conditions = (where ? where.split(' and ') : []).map((c) => {
        let x = /^"(\w+)" = any\(\$(\d+)\)$/.exec(c); if (x) return [x[1], 'in', valeurs[Number(x[2]) - 1]];
        x = /^"(\w+)" = \$(\d+)$/.exec(c); if (x) return [x[1], 'eq', valeurs[Number(x[2]) - 1]];
        x = /^"(\w+)" is null$/.exec(c); if (x) return [x[1], 'is', null];
        x = /^"(\w+)" is true$/.exec(c); if (x) return [x[1], 'is', true];
        // PERF1 · P5 : `<>` et `ilike` (la page d'une facture) ; le motif ilike sans joker (`\x` → x littéral, comparaison sans la casse).
        x = /^"(\w+)" <> \$(\d+)$/.exec(c); if (x) return [x[1], 'neq', valeurs[Number(x[2]) - 1]];
        x = /^"(\w+)"::text ilike \$(\d+)$/.exec(c); if (x) return [x[1], 'ilike', String(valeurs[Number(x[2]) - 1]).replace(/\\(.)/g, '$1')];
        throw new Error(`condition inconnue : ${c}`);
      });
      const lignes = tables[t].filter((l) => conditions.every((f) => passe(l, f)));
      if (select === 'count(*) as total') return { rows: [{ total: String(lignes.length) }] };
      const [limite, decalage] = valeurs.slice(-2);
      const cols = select.split(', ').map((c) => c.replaceAll('"', ''));
      return { rows: lignes.slice(decalage, decalage + limite).map((l) => Object.fromEntries(cols.map((c) => [c, l[c] ?? null]))) };
    }
  }
  return { ouvrir, journal, etat };
}

const PRESENT = (modules) => async () => ({ etat: 'present', brut: modules });
const TOUS_MODULES = ['achatsfactures', 'tableauachats', 'achatsarticles', 'courrier'];
function monter({ base = fausseBase(), reglage = PRESENT(TOUS_MODULES) } = {}) {
  const evenements = [];
  const service = creerServiceCompteursMenu({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, lireReglageModules: reglage, journal: (e) => evenements.push(e) });
  const demander = (corps = {}, voie = 'navigateur') => service.executer({ voie, email: 'Essai@Exemple.fr' }, { action: ACTION_COMPTEURS_MENU, ...corps });
  return { base, service, demander, evenements };
}

describe('P2.3 même chiffre que l’écran, sur le même jeu de données', () => {
  beforeEach(() => oublierVueLegereAbsente());
  test('P2.3 les cinq compteurs du serveur = ceux que l’écran calcule aujourd’hui (liste des factures, vue des hausses, Fournisseurs, bouton « Suggestions IA », Courrier)', async () => {
    const { compteurs } = await monter().demander();
    const t = TABLES();
    const ecran = fauxClientEcran();
    const attendu = {
      'achats.factures-a-examiner': nombreAExaminer(t.factures, true),
      'achats.hausses-a-traiter': t.v_hausses_a_traiter.length,
      'achats.negociations-fournisseurs': nombreFournisseursEnCours(await lireStatutsFournisseurs(ecran, new Date(), { sansJournal: true })),
      'achats.articles-suggestions': nombreSuggestions(t.articles_fournisseur, t.rapprochements_articles),
      'courrier.pieces-a-valider': await donneesCourrier({ client: ecran }).compterAValider(),
    };
    assert.deepEqual(compteurs, attendu);
    // Des chiffres non triviaux (le jeu de données les fait exister) :
    assert.deepEqual([attendu['achats.factures-a-examiner'], attendu['achats.hausses-a-traiter'], attendu['achats.negociations-fournisseurs'], attendu['courrier.pieces-a-valider']], [2, 2, 3, 7]);
    assert.ok(attendu['achats.articles-suggestions'] > 0);
  });
  test('P2.3 la lecture d’avant du module Factures (compterFacturesAValider) donne le même chiffre que le serveur', async () => {
    const { compteurs } = await monter().demander({ cles: ['achats.factures-a-examiner'] });
    assert.equal(await donneesFactures({ client: fauxClientEcran() }).compterFacturesAValider(), compteurs['achats.factures-a-examiner']);
  });
  test('P2.3 base sans la vue légère v_negociations_etats (106) : le serveur relit v_negociations, comme l’écran, et le chiffre reste le même', async () => {
    const t = TABLES();
    t.v_negociations = t.v_negociations_etats;
    delete t.v_negociations_etats;
    const { compteurs } = await monter({ base: fausseBase({ tables: t }) }).demander({ cles: ['achats.negociations-fournisseurs'] });
    assert.equal(compteurs['achats.negociations-fournisseurs'], 3);
  });
});

describe('P2.2 un compteur illisible reste inconnu (pastille vide), jamais 0', () => {
  beforeEach(() => oublierVueLegereAbsente());
  test('P2.2 une table en panne : SON compteur vaut null, les autres répondent (un point de reprise par compteur)', async () => {
    const { compteurs } = await monter({ base: fausseBase({ panne: ['rapprochements_articles'] }) }).demander();
    assert.equal(compteurs['achats.articles-suggestions'], null);
    assert.equal(compteurs['achats.factures-a-examiner'], 2);
    assert.equal(compteurs['achats.negociations-fournisseurs'], 3, 'le compteur calculé APRÈS la panne répond');
  });
  test('P2.2 vue absente de la base (v_hausses_a_traiter) : null, jamais 0', async () => {
    const t = TABLES();
    delete t.v_hausses_a_traiter;
    const { compteurs } = await monter({ base: fausseBase({ tables: t }) }).demander({ cles: ['achats.hausses-a-traiter'] });
    assert.deepEqual(compteurs, { 'achats.hausses-a-traiter': null });
  });
  test('P2.2 côté écran : une réponse null, absente ou bizarre (texte, -1, 2.5) donne null ; une erreur de la porte : null partout, sans relancer les anciennes lectures', async () => {
    oublierCompteursServeur({ tout: true });
    const client = { cleBase: () => 'b-p22', async action() { return { ok: true, compteurs: { 'achats.factures-a-examiner': null, 'achats.hausses-a-traiter': '4', 'achats.articles-suggestions': -1, 'courrier.pieces-a-valider': 2.5 } }; } };
    const r = await lireCompteursServeur([...CLES_COMPTEURS], { client });
    assert.deepEqual(Object.values(r.compteurs), [null, null, null, null, null, null]);
    oublierCompteursServeur({ tout: true });
    let anciennes = 0;
    const enPanne = { cleBase: () => 'b-p22b', async action() { throw Object.assign(new Error('panne'), { statut: 503 }); } };
    const p = promessesCompteurs(['achats.factures-a-examiner'], { lire: (cles, o) => lireCompteursServeur(cles, { ...o, client: enPanne }), lireModule: async () => { anciennes += 1; return 5; } });
    assert.equal(await p['achats.factures-a-examiner'], null);
    assert.equal(anciennes, 0);
  });
});

describe('P2.1 un seul appel pour tous les compteurs', () => {
  beforeEach(() => oublierCompteursServeur({ tout: true }));
  /** Faux client de l'écran qui compte ses appels : l'action rend le chiffre `n` pour chaque clé demandée. */
  const client = (n = 4, base = 'base-essai') => {
    const appels = { action: [], lire: 0 };
    return { appels, cleBase: () => base, estSupabase: () => false, async lire() { appels.lire += 1; return { lignes: [], tronque: false }; },
      async action(nom, corps) { appels.action.push([nom, corps]); await new Promise((r) => setImmediate(r)); return { ok: true, compteurs: Object.fromEntries(corps.cles.map((k) => [k, n])) }; } };
  };
  test('P2.1 tous les compteurs du menu : UNE action compteurs_menu, aucune lecture de table ; le menu et la bulle de l’accueil ensemble : toujours une seule', async () => {
    const c = client();
    const lire = (cles, o) => lireCompteursServeur(cles, { ...o, client: c });
    const menu = promessesCompteurs([...CLES_COMPTEURS], { lire, lireModule: async () => { throw new Error('jamais en temps normal'); } });
    const village = promessesCompteurs(['achats.factures-a-examiner'], { lire });
    assert.deepEqual(await Promise.all(Object.values(menu)), [4, 4, 4, 4, 4, 4]);
    assert.equal(await village['achats.factures-a-examiner'], 4);
    assert.deepEqual(c.appels.action, [[ACTION_COMPTEURS_MENU, { cles: [...CLES_COMPTEURS] }]]);
    assert.equal(c.appels.lire, 0);
  });
  test('P2.1 garde de 60 s : la réponse resservie avant 60 s, relue après ; le relevé de chaque minute (`neuf`) relit, mais deux relevés ensemble partagent l’appel ; une erreur n’est pas gardée', async () => {
    let t = 1000;
    const maintenant = () => t;
    const c = client();
    const lire = (o = {}) => lireCompteursServeur(['achats.factures-a-examiner', 'courrier.pieces-a-valider'], { client: c, maintenant, ...o });
    await lire();
    t += GARDE_COMPTEURS_MS - 1;
    await lire();
    assert.equal(c.appels.action.length, 1);
    t += 2;
    await lire();
    assert.equal(c.appels.action.length, 2);
    await Promise.all([lire({ neuf: true }), lire({ neuf: true })]);
    assert.equal(c.appels.action.length, 3);
    const enPanne = { ...c, async action() { throw Object.assign(new Error('panne'), { statut: 500 }); } };
    oublierCompteursServeur();
    await assert.rejects(lireCompteursServeur(['achats.factures-a-examiner'], { client: enPanne, maintenant }));
    await lire();
    assert.equal(c.appels.action.length, 4, 'l’erreur n’a pas été gardée');
  });
  test('P2.1 repli : porte sans l’action (404) ou base Supabase : la lecture d’avant de chaque module, et l’action n’est plus redemandée pour cette base', async () => {
    const c = client();
    c.action = async (nom, corps) => { c.appels.action.push([nom, corps]); throw Object.assign(new Error('Action inconnue.'), { statut: 404 }); };
    const lire = (cles, o) => lireCompteursServeur(cles, { ...o, client: c });
    const lus = [];
    const p = promessesCompteurs(['achats.factures-a-examiner', 'achats.hausses-a-traiter'], { lire, lireModule: async (cle) => { lus.push(cle); return 3; } });
    assert.deepEqual(await Promise.all(Object.values(p)), [3, 3]);
    assert.deepEqual(lus, ['achats.factures-a-examiner', 'achats.hausses-a-traiter']);
    await lire(['achats.factures-a-examiner']);
    assert.equal(c.appels.action.length, 1, 'une seule tentative par base');
    const supa = client(4, 'base-supabase');
    supa.estSupabase = () => true;
    assert.deepEqual(await lireCompteursServeur(['achats.factures-a-examiner'], { client: supa }), { disponible: false });
    assert.equal(supa.appels.action.length, 0);
  });
  test('P2.1 l’action est une LECTURE : elle ne vide pas les instantanés des écrans (supabase.js)', () => {
    assert.equal(estEcriture(`/action/${ACTION_COMPTEURS_MENU}`, { cles: ['achats.factures-a-examiner'] }), false);
  });
});

describe('E1-B B15 le compteur « Échéances »', () => {
  const avec = (lignes) => { const t = TABLES(); if (lignes) t.v_echeances_etats = lignes; return t; };
  const lire = async (lignes, modules = ['echeances']) => (await monter({ base: fausseBase({ tables: avec(lignes) }), reglage: PRESENT(modules) }).demander({ cles: ['echeances.a-traiter'] })).compteurs;
  test('B15 le nombre de lignes « à traiter », 0 seulement s\'il existe au moins une échéance', async () => {
    assert.deepEqual(await lire([{ id: 'e1', a_traiter: true }, { id: 'e2', a_traiter: true }, { id: 'e3', a_traiter: false }]), { 'echeances.a-traiter': 2 });
    assert.deepEqual(await lire([{ id: 'e3', a_traiter: false }]), { 'echeances.a-traiter': 0 });
  });
  test('B15 aucune échéance ou vue absente : null, jamais 0 ; module éteint : rien', async () => {
    assert.deepEqual(await lire([]), { 'echeances.a-traiter': null });
    assert.deepEqual(await lire(null), { 'echeances.a-traiter': null });
    assert.deepEqual(await lire([{ id: 'e1', a_traiter: true }], ['courrier']), {});
  });
});

describe('P2.4 garde-fous du serveur', () => {
  test('P2.4 seulement les compteurs des modules ACTIFS : sans le Courrier, pas de chiffre Courrier ; champ `modules` absent = les modules d’avant, jamais ceux « sur réglage » (Courrier)', async () => {
    const sansCourrier = await monter({ reglage: PRESENT(['achatsfactures', 'tableauachats', 'achatsarticles']) }).demander();
    assert.equal('courrier.pieces-a-valider' in sansCourrier.compteurs, false);
    assert.equal(sansCourrier.compteurs['achats.factures-a-examiner'], 2);
    const courrierSeul = await monter({ reglage: PRESENT(['courrier']) }).demander();
    assert.deepEqual(courrierSeul.compteurs, { 'courrier.pieces-a-valider': 7 }, 'aucun lien entre modules vendables seuls');
    const absent = modulesPourCompteurs({ etat: 'absent' });
    assert.ok(absent.includes('achatsfactures') && absent.includes('tableauachats') && absent.includes('achatsarticles'));
    assert.equal(absent.includes('courrier'), false);
  });
  test('P2.4 réglage des modules illisible : 503, jamais « aucun module » ; aucune connexion ouverte', async () => {
    const m = monter({ reglage: async () => ({ etat: 'indisponible' }) });
    await assert.rejects(m.demander(), (e) => e.statut === 503 && e.code === 'modules_illisibles');
    assert.equal(m.base.journal.length, 0);
  });
  test('P2.4 l’écran seulement : n8n, assistants et robots refusés avant la base ; demande invalide refusée ; une seule transaction en lecture seule', async () => {
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'routine']) {
      const m = monter();
      await assert.rejects(m.demander({}, voie), (e) => e.statut === 403);
      assert.equal(m.base.journal.length, 0, voie);
    }
    for (const corps of [{ cles: [] }, { cles: ['inconnue'] }, { cles: ['achats.factures-a-examiner', 'achats.factures-a-examiner'] }, { cles: 'achats.factures-a-examiner' }, { autre: 1 }]) {
      await assert.rejects(monter().demander(corps), (e) => e.statut === 400, JSON.stringify(corps));
    }
    const m = monter();
    await m.demander();
    assert.equal(m.base.journal.filter((s) => /^begin/.test(s)).length, 1);
    assert.ok(m.base.journal.includes('begin read only'));
    assert.equal(m.base.journal.some((s) => /^(insert|update|delete)/i.test(s)), false);
    assert.ok(m.base.journal.includes('set local role porte'), 'les droits de l’écran');
  });
  test('P2.4 le journal ne dit que des nombres et des codes (jamais une valeur ni un e-mail)', async () => {
    const m = monter({ base: fausseBase({ panne: ['factures'] }) });
    await m.demander();
    const texte = JSON.stringify(m.evenements);
    assert.equal(texte.includes('@'), false);
    assert.ok(m.evenements.some((e) => e.statut === 'ok' && e.rendus === 5 && e.illisibles === 1));
  });
  test('P2.4 chaque compteur du serveur est celui d’une entrée du menu, porté par le même module (registre.js) ; service d’écran à préfixe', () => {
    const duRegistre = new Map();
    for (const g of Object.values(GROUPES_MENU ?? {})) for (const r of g.rubriques ?? []) for (const e of r.entrees ?? []) if (e.compteur) duRegistre.set(e.compteur.cle, e.module);
    for (const m of MODULES_DECLARES) if (m.compteurMenu) duRegistre.set(m.compteurMenu.cle, m.id);
    for (const x of COMPTEURS) assert.equal(duRegistre.get(x.cle), x.module, x.cle);
    assert.deepEqual([...duRegistre.keys()].sort(), [...CLES_COMPTEURS].sort());
    const s = monter().service;
    assert.equal(s.prefixe, PREFIXE_COMPTEURS);
    assert.equal(s.ecranSeulement, true);
    assert.deepEqual([...s.actions], [ACTION_COMPTEURS_MENU]);
    assert.ok(ACTION_COMPTEURS_MENU.startsWith(PREFIXE_COMPTEURS));
  });
  test('P2.4 les règles du serveur sont les fichiers de l’écran, copiés tels quels (scripts/preparer-fonctions.js), jamais vers la plateforme des clients', () => {
    for (const f of ['achatsfactures/compteur-menu.js', 'achatsfactures/vues.js', 'achatsarticles/compteur-menu.js', 'achatsarticles/logique.js', 'achatscommun/statuts-fournisseurs.js', 'achatscommun/periode-base.js', 'courrier/compteur-menu.js']) {
      assert.equal(readFileSync(new URL(`../functions/partage/modules/${f}`, import.meta.url), 'utf8'), readFileSync(new URL(`../js/modules/${f}`, import.meta.url), 'utf8'), f);
    }
    assert.equal(existsSync(new URL('../functions-plateforme/serveur/partage/modules', import.meta.url)), false);
    assert.equal(existsSync(new URL('../functions-plateforme/serveur/src/base', import.meta.url)), false);
  });
});

describe('P2.5 relecture Fable : pages, connexion, garde', () => {
  beforeEach(() => { oublierVueLegereAbsente(); oublierCompteursServeur({ tout: true }); });
  const facturesAValider = (n) => Array.from({ length: n }, (_, i) => ({ id: `f${String(i).padStart(6, '0')}`, statut: 'a_valider', archivee_le: null }));
  test('P2.5 plus de 1 000 lignes : le serveur lit page par page (1 001 factures = 1 001) ; au-delà de 20 pages : coupé, null (jamais un chiffre faux)', async () => {
    const t = TABLES();
    t.factures = facturesAValider(1001);
    const m = monter({ base: fausseBase({ tables: t }) });
    assert.deepEqual((await m.demander({ cles: ['achats.factures-a-examiner'] })).compteurs, { 'achats.factures-a-examiner': 1001 });
    assert.equal(m.base.journal.filter((q) => q.includes('from public."factures"')).length, 2);
    t.factures = facturesAValider(20001);
    assert.deepEqual((await monter({ base: fausseBase({ tables: t }) }).demander({ cles: ['achats.factures-a-examiner'] })).compteurs, { 'achats.factures-a-examiner': null });
  });
  test('P2.5 une seule requête à la fois sur la connexion ; une lecture sœur refusée : la lecture longue s’arrête avec son compteur (rien après le point de reprise)', async () => {
    const t = TABLES();
    delete t.rapprochements_articles; // refusée AVANT le SQL (404) pendant que articles_fournisseur lit 3 pages
    t.articles_fournisseur = Array.from({ length: 2500 }, (_, i) => ({ id: `a${String(i).padStart(5, '0')}`, fournisseur_id: 'F1' }));
    const m = monter({ base: fausseBase({ tables: t }) });
    const { compteurs } = await m.demander();
    assert.equal(compteurs['achats.articles-suggestions'], null);
    assert.equal(compteurs['achats.factures-a-examiner'], 2);
    assert.equal(m.base.etat.max, 1, 'jamais deux requêtes ensemble');
    const j = m.base.journal;
    j.forEach((q, i) => {
      if (/^(release|rollback to) savepoint/.test(q)) assert.ok(['savepoint compteur_menu', 'commit', undefined].includes(j[i + 1]), `après ${q} : ${j[i + 1]}`);
    });
  });
  test('P2.5 filtres : liste fermée (eq, in, is) ; « eq » sans valeur refusé', async () => {
    const { clientServeur } = await import('../functions/src/base/compteurs-menu.js');
    const client = clientServeur({ interroger: async () => ({ rows: [] }) }, { relations: new Map([['factures', new Map([['id', 'text'], ['statut', 'text']])]]) });
    for (const f of [['statut', 'like', 'a%'], ['statut', 'eq', null], ['statut', 'eq', undefined]]) {
      await assert.rejects(client.lire('factures', { colonnes: ['id'], filtres: [f] }), (e) => e.statut === 400, JSON.stringify(f));
    }
  });
  test('P2.5 un écran annonce un autre chiffre (geste sur une facture) : la réponse gardée est oubliée, la bulle et le menu relisent du neuf', async () => {
    let n = 6;
    const appels = [];
    const client = { cleBase: () => 'b-p25', async action(nom, corps) { appels.push(nom); return { ok: true, compteurs: Object.fromEntries(corps.cles.map((k) => [k, n])) }; } };
    const lire = () => lireCompteursServeur(['achats.factures-a-examiner'], { client });
    assert.equal((await lire()).compteurs['achats.factures-a-examiner'], 6);
    annoncerCompteur('achats.factures-a-examiner', 6); // le même chiffre (la coque pose la réponse) : rien n'est oublié
    await lire();
    assert.equal(appels.length, 1);
    n = 5;
    annoncerCompteur('achats.factures-a-examiner', 5); // l'écran des factures annonce 5
    assert.equal((await lire()).compteurs['achats.factures-a-examiner'], 5);
    assert.equal(appels.length, 2);
    annoncerCompteur('achats.factures-a-examiner', null);
  });
  test('P2.5 l’appel unique a 20 s (les cinq comptés à la suite), pas les 10 s d’une seule lecture', async () => {
    const { DELAI_COMPTEURS_SERVEUR, DELAI_COMPTEUR_MENU } = await import('../js/os/badges.js');
    assert.equal(DELAI_COMPTEURS_SERVEUR, 20000);
    assert.ok(DELAI_COMPTEURS_SERVEUR > DELAI_COMPTEUR_MENU);
  });
});

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : la page d'une facture en UN appel (functions/src/base/page-facture.js), V5.
describe('PERF1 · P5 · V5 garde-fous du serveur de la page d’une facture', async () => {
  const { creerServicePageFacture, ACTION_PAGE_FACTURE, PREFIXE_PAGE, LECTURES_MAX, BUDGET_MS } = await import('../functions/src/base/page-facture.js');
  const { clientServeur, OPERATEURS_SERVEUR } = await import('../functions/src/base/compteurs-menu.js');
  const { jouerPlan } = await import('../js/modules/achatsfactures/lectures-page.js');
  const { creerClient } = await import('../js/os/supabase.js');
  const { LECTURES_NAVIGATEUR } = await import('../functions/src/base/porte-base.js');
  const ID = '00000000-0000-4000-8000-000000000001';
  const ID2 = '00000000-0000-4000-8000-000000000002';
  const col = await import('../js/modules/achatsfactures/logique.js');
  /** Chaque ligne porte toutes les colonnes lues (le faux catalogue vient des clés des lignes ; une colonne inconnue est refusée, comme en vrai). */
  const completer = (lignes, ...listes) => lignes.map((l) => ({ ...Object.fromEntries(listes.flat().map((c) => [c, null])), ...l }));
  const tablesFacture = () => ({
    factures: completer([
      { id: ID, statut: 'acceptee', fournisseur: 'Nom * piège_% \\ essai', fournisseur_siren: null, montant_ht: '100.50', date_facture: '2026-12-01', extraction: { fournisseur: {} }, archivee_le: null },
      { id: ID2, statut: 'acceptee', fournisseur: 'NOM * PIÈGE_% \\ ESSAI', fournisseur_siren: null, montant_ht: '100.50', date_facture: '2026-11-01', extraction: { fournisseur: {} }, archivee_le: null },
    ], col.COLONNES_FACTURE_EXAMINER, col.COLONNES_LIEES, col.COLONNES_ORIGINES_IBAN, ['extraction']),
    lignes_facture: completer([{ id: 'l1', facture_id: ID, position: 1, article_fournisseur_id: null, montant_ht: '100.50' }], col.COLONNES_LIGNE, col.COLONNES_LIGNES_ARTICLES, col.COLONNES_LIGNES_CONTENU),
    chantiers: completer([{ id: 'c1', nom: 'Chantier essai' }], col.COLONNES_CHANTIERS_EXAMINER, col.COLONNES_CHANTIER_NOM),
  });
  function monterPage({ base = fausseBase({ tables: tablesFacture() }), etape, maintenant, budgetMs, lecturesMax } = {}) {
    const evenements = [];
    const service = creerServicePageFacture({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e),
      ...(etape ? { etape } : {}), ...(maintenant ? { maintenant } : {}), ...(budgetMs !== undefined ? { budgetMs } : {}), ...(lecturesMax !== undefined ? { lecturesMax } : {}) });
    const demander = (corps = { facture_id: ID }, voie = 'navigateur') => service.executer({ voie, email: 'Essai@Exemple.fr' }, { action: ACTION_PAGE_FACTURE, ...corps });
    return { base, service, demander, evenements };
  }
  /** Un plan truqué : un seul tour, les descripteurs donnés. */
  const unTour = (descripteurs) => (id, R) => (R.size ? [] : descripteurs);

  test('V5 l’écran seulement : n8n, robot, assistants refusés (403) avant toute requête à la base ; service d’écran à préfixe', async () => {
    for (const voie of ['n8n', 'robot_copie', 'assistant', 'assistant_claude', 'routine']) {
      const m = monterPage();
      await assert.rejects(m.demander(undefined, voie), (e) => e.statut === 403, voie);
      assert.equal(m.base.journal.length, 0, voie);
    }
    const m = monterPage();
    assert.equal(m.service.prefixe, PREFIXE_PAGE);
    assert.equal(m.service.ecranSeulement, true);
    assert.deepEqual([...m.service.actions], [ACTION_PAGE_FACTURE]);
    assert.ok(ACTION_PAGE_FACTURE.startsWith(PREFIXE_PAGE));
  });
  test('V5 demande invalide (clé en trop, sans facture_id, identifiant qui n’est pas un uuid) : 400, aucune connexion', async () => {
    for (const corps of [{}, { facture_id: ID, autre: 1 }, { facture_id: 'pas-un-uuid' }, { facture_id: 12 }, { facture_id: [ID] }]) {
      const m = monterPage();
      await assert.rejects(m.demander(corps), (e) => e.statut === 400 && e.code === 'demande_invalide', JSON.stringify(corps));
      assert.equal(m.base.journal.length, 0);
    }
  });
  test('V5 UNE transaction `repeatable read read only`, avec le rôle de l’écran ; aucune écriture ; la facture et ses lignes rendues', async () => {
    const m = monterPage();
    const r = await m.demander();
    const j = m.base.journal;
    assert.equal(j.filter((q) => /^begin/.test(q)).length, 1);
    assert.ok(j.includes('begin isolation level repeatable read read only'));
    assert.ok(j.includes('set local role porte'));
    assert.equal(j.some((q) => /^(insert|update|delete)/i.test(q)), false);
    const facture = r.lectures.find((l) => l.table === 'factures' && l.options.filtres.some((f) => f[0] === 'id' && f[1] === 'eq'));
    assert.equal(facture.lignes[0].id, ID);
    assert.ok(r.lectures.some((l) => l.table === 'lignes_facture'));
    assert.equal(Object.keys(r).join(), 'lectures');
  });
  test('V5 une table hors LECTURES_NAVIGATEUR dans un plan truqué : omise, jamais lue ; une lecture en erreur omise, les autres rendues ; une lecture coupée omise', async () => {
    const t = tablesFacture();
    t.table_secrete = [{ id: 's' }];
    t.chantiers_en_panne = [{ id: 'x' }];
    assert.equal(LECTURES_NAVIGATEUR.includes('table_secrete'), false);
    const m = monterPage({ base: fausseBase({ tables: t, panne: ['lignes_facture'] }), etape: unTour([
      { nom: 'a', table: 'table_secrete', colonnes: ['id'], filtres: [], tri: ['id'] },
      { nom: 'b', table: 'lignes_facture', colonnes: ['id'], filtres: [], tri: ['id'] },
      { nom: 'c', table: 'factures', colonnes: ['id'], filtres: [], tri: ['id'], tailleLot: 1, pagesMax: 1 },
      { nom: 'd', table: 'chantiers', colonnes: ['id', 'nom'], filtres: [], tri: ['id'] },
    ]) });
    const r = await m.demander();
    assert.deepEqual(r.lectures.map((l) => l.table), ['chantiers']);
    assert.equal(m.base.journal.some((q) => q.includes('table_secrete')), false);
    const fin = m.evenements.at(-1);
    assert.equal(fin.rendues, 1);
    assert.equal(fin.omises, 3);
  });
  test('V5 opérateur hors de la liste fermée : refusé (400) ; `neq` et `ilike` permis', async () => {
    assert.deepEqual([...OPERATEURS_SERVEUR], ['eq', 'neq', 'in', 'is', 'ilike']);
    const client = clientServeur({ interroger: async () => ({ rows: [] }) }, { relations: new Map([['factures', new Map([['id', 'text'], ['fournisseur', 'text']])]]) });
    for (const f of [['fournisseur', 'like', 'a'], ['fournisseur', 'gt', 'a'], ['fournisseur', 'neq', null]]) await assert.rejects(client.lire('factures', { colonnes: ['id'], filtres: [f] }), (e) => e.statut === 400, JSON.stringify(f));
    await client.lire('factures', { colonnes: ['id'], filtres: [['fournisseur', 'ilike', 'a*b'], ['id', 'neq', 'x']], tri: ['id'] });
  });
  test('V5 plus de 60 lectures : les 60 premières rendues, les suivantes omises', async () => {
    assert.equal(LECTURES_MAX, 60);
    const plan = Array.from({ length: 70 }, (_, i) => ({ nom: `n${i}`, table: 'chantiers', colonnes: ['id'], filtres: [['id', 'neq', `x${i}`]], tri: ['id'] }));
    const m = monterPage({ etape: unTour(plan) });
    const r = await m.demander();
    assert.equal(r.lectures.length, 60);
    assert.equal(m.evenements.at(-1).omises, 10);
  });
  test('V5 budget de 3 s dépassé : les lectures pas encore parties sont omises, la réponse part', async () => {
    assert.equal(BUDGET_MS, 3000);
    let t = 0;
    const base = fausseBase({ tables: tablesFacture() });
    const ouvrir = async () => { const cx = await base.ouvrir(); return { ...cx, interroger: async (sql, v) => { if (/^select .* from public\."chantiers"/.test(sql)) t += 2000; return cx.interroger(sql, v); } }; };
    const plan = Array.from({ length: 5 }, (_, i) => ({ nom: `n${i}`, table: 'chantiers', colonnes: ['id'], filtres: [['id', 'neq', `x${i}`]], tri: ['id'] }));
    const m = monterPage({ base: { ...base, ouvrir }, etape: unTour(plan), maintenant: () => t });
    const r = await m.demander();
    assert.equal(r.lectures.length, 2, 'deux lectures (4 s) puis le budget est dépassé');
    assert.equal(m.evenements.at(-1).statut, 'ok');
  });
  test('V5 test croisé des noms pièges (`ilike`, `neq`) : le serveur fabrique les mêmes paires que l’adresse de `lire` du navigateur, et trouve la même voisine', async () => {
    const nom = 'Nom * piège_% \\ essai';
    const opts = { colonnes: ['id'], filtres: [['fournisseur', 'ilike', nom], ['id', 'neq', ID]], tri: ['id'] };
    const cat = { relations: new Map([['factures', new Map([['id', 'text'], ['fournisseur', 'text']])]]) };
    const serveur = clientServeur({ interroger: async () => ({ rows: [] }) }, cat).paires('factures', opts).base;
    let adresse = null;
    const c = creerClient({ lireConnexion: () => ({ adresseBase: 'https://base-essai.invalid', clePublique: 'cle', espace: 'essai', webhooks: {} }), obtenirBadge: async () => ({ jeton: 'j', claims: { role: 'authenticated', espace_base: 'essai' } }),
      fetchImpl: async (url) => { adresse = new URL(url); return { ok: true, status: 200, headers: { get: () => null }, json: async () => [] }; } });
    await c.lire('factures', opts);
    for (const [k, v] of serveur) assert.equal(adresse.searchParams.get(k), v, k);
    const m = monterPage({ etape: unTour([{ nom: 'v', table: 'factures', ...opts }]) });
    const r = await m.demander();
    assert.deepEqual(r.lectures[0].lignes.map((x) => x.id), [ID2]);
  });
  test('V5 le journal ne contient ni valeur, ni nom, ni e-mail, ni identifiant de facture', async () => {
    const m = monterPage({ base: fausseBase({ tables: tablesFacture(), panne: ['lignes_facture'] }) });
    await m.demander();
    const texte = JSON.stringify(m.evenements);
    for (const interdit of [ID, ID2, 'essai@exemple.fr', 'Essai@Exemple.fr', 'piège', 'Chantier', '100.50']) assert.equal(texte.includes(interdit), false, interdit);
    assert.ok(m.evenements.every((e) => e.action === ACTION_PAGE_FACTURE && ['ok', 'erreur', 'refus'].includes(e.statut)));
  });
  test('V5 même résultat, ligne à ligne, que le plan joué par les lectures de l’écran sur les mêmes données (nombre décimal, date, jsonb, liste pile au plafond)', async () => {
    const t = tablesFacture();
    const m = monterPage({ base: fausseBase({ tables: t }) });
    const r = await m.demander();
    const ecran = await jouerPlan(fauxClientEcran(t), ID);
    const cle = (l) => JSON.stringify([l.table, l.options]);
    const parCle = new Map(ecran.lectures.map((l) => [cle(l), l.lignes]));
    assert.ok(r.lectures.length > 3);
    for (const l of r.lectures) assert.deepEqual(l.lignes, parCle.get(cle(l)), l.table);
    // Liste pile au plafond `tailleLot` : coupée (tronque) des deux côtés, donc omise par le serveur comme elle serait relue par l'écran.
    const plafond = { nom: 'p', table: 'factures', colonnes: ['id'], filtres: [], tri: ['id'], tailleLot: 2, pagesMax: 1 };
    const r2 = await monterPage({ etape: unTour([plafond]) }).demander();
    assert.equal(r2.lectures.length, 0);
    const sous = await monterPage({ etape: unTour([{ ...plafond, tailleLot: 3 }]) }).demander();
    assert.equal(sous.lectures[0].lignes.length, 2);
  });
  test('V5 le plan du serveur est le fichier de l’écran, copié tel quel (scripts/preparer-fonctions.js), jamais vers la plateforme des clients ; branché avant le service des noms', () => {
    for (const f of ['achatsfactures/lectures-page.js', 'achatsfactures/logique.js', 'achatscommun/contestations-donnees.js', 'achatscommun/negociations-donnees.js']) {
      assert.equal(readFileSync(new URL(`../functions/partage/modules/${f}`, import.meta.url), 'utf8'), readFileSync(new URL(`../js/modules/${f}`, import.meta.url), 'utf8'), f);
    }
    assert.equal(existsSync(new URL('../functions-plateforme/src/base/page-facture.js', import.meta.url)), false);
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /serviceCompteursPorte, servicePageFacturePorte, serviceAliasPorte\]/);
  });
});

// Modules réservés au titulaire (16/12/2026, PR A) : champ facultatif `modules_jerome_seul` de reglages_maison/ecran, lu avec les modules (lireReglageMaisonEcran).
describe('MJ8 compteurs du menu et modules réservés au titulaire', () => {
  const TITULAIRE = 'titulaire@exemple.test';
  const RESERVE = async () => ({ etat: 'present', brut: TOUS_MODULES, jeromeSeul: ['achatsfactures'] });
  const monterMj = ({ reglage = RESERVE, comptesTitulaires } = {}) => {
    const appels = { n: 0 };
    const espion = typeof comptesTitulaires === 'function' ? async () => { appels.n += 1; return comptesTitulaires(); } : comptesTitulaires;
    const service = creerServiceCompteursMenu({ lireConfiguration: async () => CONFIG, ouvrirConnexion: fausseBase().ouvrir, lireReglageModules: reglage, comptesTitulaires: espion });
    const demander = (email, cles = ['achats.factures-a-examiner', 'courrier.pieces-a-valider']) => service.executer({ voie: 'navigateur', email }, { action: ACTION_COMPTEURS_MENU, cles });
    return { demander, appels };
  };

  test('MJ8 non-titulaire qui demande achats.factures-a-examiner : clé absente ; les autres compteurs restent', async () => {
    const { compteurs } = await monterMj({ comptesTitulaires: async () => [TITULAIRE] }).demander('secretaire@exemple.test');
    assert.ok(!('achats.factures-a-examiner' in compteurs), 'clé retirée même demandée');
    assert.equal(compteurs['courrier.pieces-a-valider'], 7);
  });

  test('MJ8 titulaire (casse et espaces ignorés) : le nombre', async () => {
    for (const email of [TITULAIRE, ' Titulaire@Exemple.TEST ']) {
      const { compteurs } = await monterMj({ comptesTitulaires: async () => [TITULAIRE] }).demander(email);
      assert.equal(compteurs['achats.factures-a-examiner'], 2, email);
    }
  });

  test('MJ8 liste des titulaires illisible : clé absente (fermé)', async () => {
    const { compteurs } = await monterMj({ comptesTitulaires: async () => { throw new Error('panne simulée'); } }).demander(TITULAIRE);
    assert.ok(!('achats.factures-a-examiner' in compteurs));
    assert.equal(compteurs['courrier.pieces-a-valider'], 7);
  });

  test('MJ8 aucun module réservé (absent, [], mal formé, module éteint, champ `modules` absent) : comptesTitulaires n\'est jamais appelé', async () => {
    for (const reglage of [
      { etat: 'present', brut: TOUS_MODULES }, { etat: 'present', brut: TOUS_MODULES, jeromeSeul: [] }, { etat: 'present', brut: TOUS_MODULES, jeromeSeul: 'achatsfactures' },
      { etat: 'present', brut: TOUS_MODULES, jeromeSeul: ['tresorerie'] }, { etat: 'absent', jeromeSeul: ['achatsfactures'] },
    ]) {
      const m = monterMj({ reglage: async () => reglage, comptesTitulaires: () => [TITULAIRE] });
      const { compteurs } = await m.demander('secretaire@exemple.test');
      assert.equal(m.appels.n, 0, JSON.stringify(reglage));
      assert.equal(compteurs['achats.factures-a-examiner'], 2, JSON.stringify(reglage));
    }
  });

  test('MJ8 champ `modules_jerome_seul` mal formé : une ligne de journal { code: modules_reserves_mal_formes, reservesMalFormes } SANS valeur ; le compteur reste rendu', async () => {
    const lignes = [];
    const service = creerServiceCompteursMenu({
      lireConfiguration: async () => CONFIG, ouvrirConnexion: fausseBase().ouvrir, comptesTitulaires: async () => [TITULAIRE], journal: (e) => lignes.push(e),
      lireReglageModules: async () => ({ etat: 'present', brut: TOUS_MODULES, jeromeSeul: ['valeur-secrete@exemple.test', 'console'] }),
    });
    const { compteurs } = await service.executer({ voie: 'navigateur', email: 'secretaire@exemple.test' }, { action: ACTION_COMPTEURS_MENU, cles: ['achats.factures-a-examiner'] });
    assert.equal(compteurs['achats.factures-a-examiner'], 2, 'mal formé : rien de réservé');
    const mal = lignes.filter((l) => l.code === 'modules_reserves_mal_formes');
    assert.deepEqual(mal.map((l) => [l.statut, l.reservesMalFormes]), [['avertissement', 2]]);
    assert.ok(!JSON.stringify(lignes).includes('valeur-secrete'), 'aucune valeur du champ dans le journal');
    const idx = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(idx, /reservesMalFormes: e\?\.reservesMalFormes/, 'index.js recopie le nombre dans sa ligne de journal');
  });

  test('MJ8 le serveur branche la lecture à quatre clés et la liste des titulaires', () => {
    const idx = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    const m = /const serviceCompteursPorte = creerServiceCompteursMenu\(\{([\s\S]*?)\n\}\);/.exec(idx);
    assert.ok(m);
    assert.match(m[1], /lireReglageModules: \(\) => lireReglageMaisonEcran\(donnees\)/);
    assert.match(m[1], /comptesTitulaires: comptesJeromeSeul/);
  });
});
