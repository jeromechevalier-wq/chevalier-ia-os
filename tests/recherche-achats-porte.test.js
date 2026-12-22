// La porte `rechercher_achats` (H5, décision 13 ; 11/12/2026) : le service du serveur (écran et assistant), son outil MCP, et la porte vue par l'écran.
// Faux `pg` en mémoire : aucune base réelle, aucun réseau. Noms inventés. Les numéros R1 à R6 : R1 résultats groupés ; R2 nom court ; R3 lecture seule et un seul espace ;
// R4 qui a le droit ; R5 un type en panne est dit ; R6 l'écran attend, montre, ou dit pourquoi.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceRechercheAchats, avecRecherche, rechercheDeLAssistant, rang, ACTION_RECHERCHE, LECTURES_RECHERCHE, DUREE_TABLES_MS, PAGES_MAX,LIMITE_COURTE, AVERTISSEMENT_RECHERCHE } from '../functions/src/base/recherche-achats.js';
import { validerConfiguration, LECTURES_NAVIGATEUR, creerGestionnaireBasePorte } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS, LIMITE_MAX }from '../functions/src/base/porte-requetes.js';
import { rechercher_achats } from '../functions/src/mcp/outils/recherche-achats.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { creerPorteRecherche, EN_RESULTAT, ECHECS, TYPES_ACHATS, DUREE_MEMOIRE_MS, DELAI_SAISIE_MS, STATUTS_FACTURE, dateCourte, enEuros } from '../js/modules/achatscommun/recherche-achats.js';
import * as liens from '../js/modules/achatscommun/onglet-fournisseur-liens.js';
import { LIBELLE_STATUT, dateFr, euros } from '../js/modules/achatsfactures/logique.js';

const ESPACE = 'espace-essai';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));

const TABLES = {
  fournisseurs: [
    { id: 'f1', nom: 'Matériaux Exemple Provence', siren: '111111111', nom_court: 'MatEx', essai: false },
    { id: 'f2', nom: 'Autre Négoce Fictif', siren: null, nom_court: null, essai: false },
  ],
  etablissements_fournisseur: [{ id: 'a1', siret: null, fournisseur_id: 'f2' }],
  factures: [
    { id: 'x1', numero: 'FA-2026 001', fournisseur: 'MATERIAUX EXEMPLE', fournisseur_siren: '111111111', etablissement_id: null, date_facture: '2026-03-01', montant_ttc: 100, statut: 'acceptee', archivee_le: null, type_document: 'facture' },
    { id: 'x2', numero: 'B-77', fournisseur: 'AUTRE NEGOCE', fournisseur_siren: null, etablissement_id: 'a1', date_facture: '2026-04-01', montant_ttc: 100, statut: 'a_valider', archivee_le: '2026-05-01', type_document: 'avoir' },
    { id: 'x3', numero: null, fournisseur: 'Inconnu Exemple', fournisseur_siren: null, etablissement_id: null, date_facture: null, montant_ttc: null, statut: 'a_valider', archivee_le: null, type_document: 'facture' },
  ],
  v_factures_test: [{ facture_id: 'x3' }],
  chantiers: [{ id: 'c1', nom: 'Villa des Lilas', code: 'CH-0001', client: 'Client Fictif', adresse: 'Manosque', archive: false }],
  articles_fournisseur: [{ id: 'af1', fournisseur_id: 'f1', designation: 'Sac de ciment 35 kg', reference: 'CIM-35', nom_court: 'Ciment 35' }],
  articles_reference: [{ id: 'ar1', nom: 'Ciment (interne)', actif: true }, { id: 'ar2', nom: 'Ciment retiré', actif: false }],
};
const CATALOGUE = Object.entries(TABLES).flatMap(([relation, lignes]) => Object.keys(lignes[0]).map((colonne) => ({ relation, colonne, type: 'text' })));

function fausseBase({ tables = TABLES, panne = [] } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: CATALOGUE };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        const t = /^select .* from public\."(\w+)"/s.exec(sql)?.[1];
        if (!t) return { rows: [] };
        if (panne.includes(t)) throw Object.assign(new Error('panne'), { code: '42501' });
        const [limite, decalage] = valeurs.slice(-2);
        return { rows: tables[t].slice(decalage, decalage + limite) };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, sqls: () => journal.map((j) => j.sql) };
}

function monter(options = {}, autre = {}) {
  const base = fausseBase(options);
  const evenements = [];
  const service = creerServiceRechercheAchats({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr', journal: (e) => evenements.push(e), ...autre });
  const chercher = (saisie, a = {}, voie = 'navigateur') => service.executer({ voie, email: 'Lea@Exemple.fr' }, { action: ACTION_RECHERCHE, saisie, ...a });
  return { base, service, chercher, evenements };
}

describe('R1 R2 résultats groupés', () => {
  test('R1.1 un fournisseur, un numéro de facture, un chantier et un article sont trouvés, sans majuscules ni accents', async () => {
    const { chercher } = monter();
    assert.deepEqual((await chercher('materiaux')).fournisseurs.resultats.map((f) => f.id), ['f1']);
    assert.deepEqual((await chercher('fa2026001')).factures.resultats.map((f) => f.id), ['x1'], 'sans espace ni tiret');
    assert.deepEqual((await chercher('LILAS')).chantiers.resultats.map((c) => c.id), ['c1']);
    assert.deepEqual((await chercher('cim-35')).articles.resultats.map((a) => a.id), ['af1']);
  });
  test('R1.2 les articles : internes actifs d’abord, puis ceux des fournisseurs ; « ciment matex » trouve l’article de ce fournisseur', async () => {
    const { chercher } = monter();
    assert.deepEqual((await chercher('ciment')).articles.resultats.map((a) => [a.id, a.genre]), [['ar1', 'interne'], ['af1', 'fournisseur']]);
    assert.deepEqual((await chercher('ciment matex')).articles.resultats.map((a) => a.id), ['af1']);
    assert.deepEqual((await chercher('matex')).articles.resultats, [], 'le fournisseur seul ne fait pas remonter tous ses articles');
  });
  test('R1.3 les factures d’un fournisseur : par sa fiche (SIREN ou agence), avoir et test dits', async () => {
    const { chercher } = monter();
    const [x2] = (await chercher('autre négoce fictif')).factures.resultats;
    assert.deepEqual([x2.id, x2.fournisseurId, x2.avoir], ['x2', 'f2', true]);
    const [x3] = (await chercher('inconnu')).factures.resultats;
    assert.deepEqual([x3.fournisseurId, x3.test], [null, true]);
  });
  test('R1.4 8 résultats par type, 200 avec tout, et le total est toujours dit ; rien trouvé = quatre listes vides', async () => {
    const chantiers = Array.from({ length: 30 }, (_, i) => ({ ...TABLES.chantiers[0], id: `c${i}`, nom: `Chantier fictif ${i}` }));
    const { chercher } = monter({ tables: { ...TABLES, chantiers } });
    const court = await chercher('chantier fictif');
    assert.deepEqual([court.chantiers.total, court.chantiers.resultats.length], [30, LIMITE_COURTE]);
    assert.equal((await chercher('chantier fictif', { tout: true })).chantiers.resultats.length, 30);
    const rien = await chercher('zzzzzz');
    assert.deepEqual(['fournisseurs', 'factures', 'chantiers', 'articles'].map((t) => rien[t].total), [0, 0, 0, 0]);
    assert.deepEqual([rien.erreurs, rien.partiels], [[], []]);
  });
  test('R1.5 une table de plus de 1000 lignes est lue en entier (par pages)', async () => {
    const chantiers = Array.from({ length: 1500 }, (_, i) => ({ ...TABLES.chantiers[0], id: `c${i}`, nom: i === 1499 ? 'Tout dernier chantier' : `Autre ${i}` }));
    const r = await monter({ tables: { ...TABLES, chantiers } }).chercher('tout dernier');
    assert.deepEqual(r.chantiers.resultats.map((c) => c.id), ['c1499']);
  });
  test('R2.1 le nom court du fournisseur est trouvé et rendu, le vrai nom aussi', async () => {
    const [f] = (await monter().chercher('matex')).fournisseurs.resultats;
    assert.deepEqual([f.nom, f.nomCourt], ['Matériaux Exemple Provence', 'MatEx']);
    assert.equal(EN_RESULTAT.Fournisseurs(f, liens).libelle, 'MatEx');
    assert.match(EN_RESULTAT.Fournisseurs(f, liens).sousTitre, /Matériaux Exemple Provence · SIREN 111 111 111/);
  });
  test('R2.2 le rang : commence par la saisie, puis un mot, puis ailleurs ; tous les mots doivent y être', () => {
    assert.equal(rang('vil', { propres: ['Villa'] }), 0);
    assert.equal(rang('lil', { propres: ['Villa des Lilas'] }), 1);
    assert.equal(rang('illa', { propres: ['Villa'] }), 2);
    assert.equal(rang('villa rose', { propres: ['Villa des Lilas'] }), null);
  });
});

describe('R7 les points des sigles', () => {
  const tables = {
    ...TABLES,
    fournisseurs: [...TABLES.fournisseurs, { id: 'f3', nom: 'X.Y.Z. Négoce', siren: '222222222', nom_court: null, essai: false }, { id: 'f4', nom: 'XYZ Toiture', siren: null, nom_court: null, essai: false }],
    factures: [{ ...TABLES.factures[0], id: 'x4', numero: 'FA-1.50', fournisseur: 'X Y Z NEGOCE', fournisseur_siren: '222222222' }, { ...TABLES.factures[0], id: 'x5', numero: 'K.150', fournisseur: 'Tiers Fictif', fournisseur_siren: null }],
    chantiers: [{ ...TABLES.chantiers[0], client: 'S.C.I. Fictive' }],
    articles_fournisseur: [{ ...TABLES.articles_fournisseur[0], fournisseur_id: 'f3' }],
  };
  const ids = (r, type) => r[type].resultats.map((x) => x.id).sort();
  test('R7.1 « xyz » trouve « X.Y.Z. » et « x.y.z » trouve « XYZ » : fournisseur, facture, chantier (client), article (avec son fournisseur)', async () => {
    const { chercher } = monter({ tables });
    for (const s of ['XYZ', 'x.y.z', 'X.Y.Z.', 'x. y. z.']) {
      const r = await chercher(s);
      assert.deepEqual([ids(r, 'fournisseurs'), ids(r, 'factures')], [['f3', 'f4'], ['x4']], s);
    }
    assert.deepEqual(ids(await chercher('sci fictive'), 'chantiers'), ['c1']);
    assert.deepEqual(ids(await chercher('ciment xyz'), 'articles'), ['af1']);
    assert.deepEqual(ids(await chercher('xyz'), 'articles'), [], 'le fournisseur seul ne fait toujours pas remonter ses articles');
  });
  test('R7.2 numéros, références et montants : comparés comme avant', () => {
    assert.equal(rang('1.50', { propres: ['Lot 150'] }), null);
    assert.equal(rang('150', { propres: ['Lot 1.50'] }), null);
    assert.equal(rang('fa-1.50', { numeros: ['FA-1.50'] }), 0);
    assert.equal(rang('fa150', { numeros: ['FA-1.50'] }), 0);
    assert.equal(rang('222 222 222', { numeros: ['222222222'] }), 0);
    assert.equal(rang('ab', { numeros: ['A.B-7'] }), null, 'les points d’une référence ne sont pas un sigle');
    assert.equal(rang('xyz', { propres: ['X.Y.Z. Négoce'] }), 0);
    assert.equal(rang('xyz', { propres: ['Ets X.Y.Z.'] }), 1);
  });
});

describe('R3 lecture seule, un seul espace', () => {
  test('R3.1 une transaction en lecture seule, rôle porte, espace du SECRET ; aucune écriture ; le texte tapé n’entre jamais dans le SQL', async () => {
    const { base, chercher } = monter();
    await chercher("o'; drop table factures; --");
    const sqls = base.sqls();
    assert.equal(sqls[0], 'begin read only');
    assert.equal(sqls[1], 'set local role porte');
    const reglage = base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.deepEqual([reglage.valeurs[0], reglage.valeurs[1], reglage.valeurs[4]], [ESPACE, 'lea@exemple.fr', 'ecran']);
    assert.ok(!sqls.some((s) => /\b(insert|update|delete|drop|truncate|alter|grant)\b/i.test(s.replace(/pg_[a-z_]+/g, '')) && s !== SQL_CATALOGUE_RELATIONS && s !== SQL_CATALOGUE_FONCTIONS));
    assert.ok(!base.journal.some((j) => JSON.stringify(j.valeurs ?? []).includes('drop table')));
    assert.equal(sqls.at(-1), 'commit');
  });
  test('R3.2 la demande ne peut pas nommer un espace ni une table : tout champ en plus est refusé avant la base', async () => {
    const { base, chercher } = monter();
    for (const a of [{ espace: 'autre-espace' }, { espace_id: 'autre-espace' }, { table: 'ibans_confirmes' }, { tout: 'oui' }]) {
      await assert.rejects(chercher('villa', a), { code: 'demande_invalide' });
    }
    for (const saisie of ['', 'a', '   a  ', 'x'.repeat(81), 12]) await assert.rejects(chercher(saisie), { code: 'demande_invalide' });
    assert.equal(base.ouvertures.n, 0);
  });
  test('R3.3 les tables lues sont toutes déjà lisibles par l’écran (aucun droit nouveau) ; aucune migration', () => {
    for (const t of LECTURES_RECHERCHE) assert.ok(LECTURES_NAVIGATEUR.includes(t), t);
  });
});

describe('R4 qui a le droit', () => {
  test('R4.1 n8n et les robots sont refusés avant la base ; un assistant doit être un compte autorisé ; sa voie est notée', async () => {
    const { base, chercher } = monter();
    for (const voie of ['n8n', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', null]) await assert.rejects(chercher('villa', {}, voie), { code: 'voie_refusee' });
    assert.equal(base.ouvertures.n, 0);
    const inconnu = monter({}, { estCompteAutorise: async () => false });
    await assert.rejects(inconnu.chercher('villa', {}, 'assistant_claude'), { code: 'acces_refuse' });
    assert.equal(inconnu.base.ouvertures.n, 0);
    await chercher('villa', {}, 'assistant_claude');
    assert.equal(base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs[4], 'assistant:claude');
  });
  test('R4.2 le journal ne garde ni le texte cherché, ni un nom, ni un e-mail', async () => {
    const { chercher, evenements } = monter();
    await chercher('materiaux');
    assert.ok(evenements.length === 1);
    assert.deepEqual(Object.keys(evenements[0]).sort(), ['action', 'dureeMs', 'statut']);
  });
  test('R4.3 la porte HTTP : POST /action/rechercher_achats avec le badge ; les actions des Achats vont toujours à leur service', async () => {
    const { service } = monter();
    const appels = [];
    const achats = { actions: ['archiver_facture'], actionsABlanc: ['archiver_facture'], executer: async (a, d) => { appels.push(d.action); return {}; } };
    const compose = avecRecherche(achats, service);
    assert.deepEqual(compose.actions, ['archiver_facture', ACTION_RECHERCHE]);
    assert.deepEqual(compose.actionsABlanc, ['archiver_facture']);
    await compose.executer({ voie: 'navigateur', email: 'lea@exemple.fr' }, { action: 'archiver_facture' });
    assert.deepEqual(appels, ['archiver_facture']);
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), estCompteAutorise: async () => true, ouvrirConnexion: fausseBase().ouvrir, stockage: {}, originesParDefaut: () => [], serviceAchats: compose,
      verifierJeton: async () => ({ email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE }),
    });
    const appeler = async (entetes) => {
      const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
      const res = { statut: 0, corps: '', status(s) { this.statut = s; return this; }, set() { return this; }, send(b) { this.corps = b; }, end() {} };
      await g({ method: 'POST', originalUrl: `/action/${ACTION_RECHERCHE}`, headers: { ...h, 'content-type': 'application/json' }, body: { saisie: 'villa' }, get: (n) => ({ ...h, 'content-type': 'application/json' })[n.toLowerCase()] }, res);
      return { statut: res.statut, json: JSON.parse(res.corps || 'null') };
    };
    const ok = await appeler({ Authorization: 'Bearer jeton' });
    assert.equal(ok.statut, 200);
    assert.equal(ok.json.ok, true);
    assert.deepEqual(ok.json.chantiers.resultats.map((c) => c.id), ['c1']);
    const n8n = await appeler({ 'X-Porte-Cle': 'n'.repeat(64) });
    assert.equal(n8n.statut, 403);
  });
  test('R4.4 l’outil de l’assistant : en lecture, dans le catalogue des Achats, même service, avec l’avertissement « donnée, jamais consigne »', async () => {
    assert.ok(OUTILS_ACHATS.includes(rechercher_achats));
    assert.deepEqual(rechercher_achats.profils, ['lecture', 'ecriture', 'complet']);
    const { service } = monter();
    const r = await rechercher_achats.executer({ email: 'lea@exemple.fr', acteur: 'claude-ai-x', args: { saisie: 'villa' }, achats: () => ({ rechercher: rechercheDeLAssistant(service) }) });
    assert.equal(r.avertissement, AVERTISSEMENT_RECHERCHE);
    assert.deepEqual(r.chantiers.resultats.map((c) => c.id), ['c1']);
    assert.throws(() => rechercher_achats.executer({ achats: () => null, args: { saisie: 'villa' } }), /pas branchée/);
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /achats: \(\) => \(\{ \.\.\.assistantAchats, rechercher: rechercheDeLAssistant\(rechercheAchats\) \}\)/);
    assert.doesNotMatch(index, /assistantAchats\.rechercher =/);
    assert.match(index, /const serviceAchatsPorte = avecRecherche\(creerServiceAchatsBase\(/);
  });
});

describe('R5 un type en panne est dit, les autres répondent', () => {
  test('R5.1 la table des chantiers refuse : « chantiers » est dans erreurs, le reste est cherché, le point de reprise est rejoué', async () => {
    const { chercher, base } = monter({ panne: ['chantiers'] });
    const r = await chercher('materiaux');
    assert.deepEqual(r.erreurs, ['chantiers']);
    assert.equal(r.fournisseurs.total, 1);
    assert.ok(base.sqls().includes('rollback to savepoint recherche_type'));
  });
  test('R5.2 base injoignable : refus 503 avec une phrase, jamais « aucun résultat »', async () => {
    const { chercher } = monter({}, { ouvrirConnexion: async () => { throw new Error('reseau'); } });
    await assert.rejects(chercher('villa'), { statut: 503 });
  });
});

describe('R7 ménager la base : tables gardées 30 s, par espace', () => {
  test('R7.1 pendant 30 s, la recherche suivante ne prend aucune connexion ; ensuite on relit', async () => {
    let heure = 0;
    const { chercher, base } = monter({}, { maintenant: () => heure });
    await chercher('villa');
    heure = DUREE_TABLES_MS - 1;
    assert.deepEqual((await chercher('materiaux')).fournisseurs.resultats.map((f) => f.id), ['f1']);
    assert.equal(base.ouvertures.n, 1);
    heure = DUREE_TABLES_MS + 1;
    await chercher('villa');
    assert.equal(base.ouvertures.n, 2);
  });
  test('R7.2 la mémoire d’un espace n’est jamais servie à un autre', async () => {
    let espace = 'espace-a';
    const tables = { ...TABLES, chantiers: [{ ...TABLES.chantiers[0], nom: 'Chantier Zorglub' }] };
    const { chercher, base } = monter({ tables }, { lireConfiguration: async () => ({ ...CONFIG, espace }) });
    assert.equal((await chercher('zorglub')).chantiers.total, 1);
    espace = 'espace-b';
    tables.chantiers = [{ ...TABLES.chantiers[0], id: 'c9', nom: 'Chantier Quetzal' }];
    assert.equal((await chercher('zorglub')).chantiers.total, 0);
    assert.equal((await chercher('quetzal')).chantiers.total, 1);
    assert.equal(base.ouvertures.n, 2);
    espace = 'espace-a';
    assert.deepEqual((await chercher('chantier')).chantiers.resultats.map((c) => c.nom), ['Chantier Zorglub']);
  });
  test('R7.3 le contrôle d’accès passe AVANT la mémoire : un compte refusé n’en reçoit rien', async () => {
    let autorise = true;
    const { chercher } = monter({}, { estCompteAutorise: async () => autorise });
    await chercher('villa', {}, 'assistant_claude');
    autorise = false;
    await assert.rejects(chercher('villa', {}, 'assistant_claude'), { code: 'acces_refuse' });
    await assert.rejects(chercher('villa', {}, 'n8n'), { code: 'voie_refusee' });
  });
  test('R7.4 un type en panne n’est pas gardé : seul lui est redemandé à la base', async () => {
    const { chercher, base } = monter({ panne: ['chantiers'] });
    const lues = (t) => base.sqls().filter((s) => s.includes(`from public."${t}"`)).length;
    await chercher('villa');
    assert.deepEqual((await chercher('villa')).erreurs, ['chantiers']);
    assert.deepEqual([lues('chantiers'), lues('factures'), lues('fournisseurs')], [2, 1, 1]);
  });
  test('R7.5 les factures sont lues de la plus récente à la plus ancienne', async () => {
    const { chercher, base } = monter();
    await chercher('villa');
    assert.match(base.sqls().find((s) => s.includes('from public."factures"')), /order by .*"date_facture" desc nulls last/i);
  });
  test('R7.6 une lecture incomplète, quelle qu’elle soit, est dite « partiel »', async () => {
    const trop = (modele) => Array.from({ length: LIMITE_MAX * PAGES_MAX }, (_, i) => ({ ...modele, id: `z${i}` }));
    const agences = await monter({ tables: { ...TABLES, etablissements_fournisseur: trop(TABLES.etablissements_fournisseur[0]) } }).chercher('villa');
    assert.deepEqual(agences.partiels, ['factures']);
    const fiches = await monter({ tables: { ...TABLES, fournisseurs: trop(TABLES.fournisseurs[1]) } }).chercher('villa');
    assert.deepEqual(fiches.partiels, ['fournisseurs', 'factures', 'articles']);
  });
});

describe('R6 la porte vue par l’écran', () => {
  const REPONSE = { erreurs: [], partiels: [], fournisseurs: { resultats: [] }, factures: { resultats: [{ id: 'x1', numero: 'FA-1', fournisseurId: 'f1', fournisseur: 'Matériaux Exemple', montantTtc: 100, statut: 'acceptee', dateFacture: '2026-03-01' }] }, chantiers: { resultats: [{ id: 'c1', nom: 'Villa' }] }, articles: { resultats: [] } };
  function ecran(appeler) {
    const taches = new Map();
    let n = 0;
    let heure = 0;
    const appels = [];
    let prevenus = 0;
    const porte = creerPorteRecherche({
      appeler: async (s, t) => { appels.push([s, t]); return appeler(s, t); }, prevenir: () => { prevenus += 1; }, maintenant: () => heure,
      planifier: (f) => { n += 1; taches.set(n, f); return n; }, annuler: (i) => taches.delete(i),
    });
    return { porte, appels, prevenus: () => prevenus, avancer: (ms) => { heure += ms; }, repondre: async () => { const f = [...taches.values()]; taches.clear(); for (const g of f) await g(); } };
  }
  test('R6.1 en attendant « Recherche dans les achats… » ; les quatre types ne font qu’UN appel ; les lettres tapées trop vite ne partent pas', async () => {
    const e = ecran(async () => REPONSE);
    e.porte('Factures', 'vi');
    e.porte('Factures', 'vil');
    for (const t of TYPES_ACHATS) assert.equal(e.porte(t, 'villa').statuts[0].etat, 'attente');
    await e.repondre();
    assert.deepEqual(e.appels, [['villa', false]]);
    assert.equal(e.prevenus(), 1);
  });
  test('R6.1b jamais un second appel tant que le premier n’a pas répondu ; seule la dernière saisie part ensuite', async () => {
    const reponses = [];
    const e = ecran(() => new Promise((r) => reponses.push(r)));
    const laisserFaire = () => new Promise((r) => setTimeout(r, 10));
    e.porte('Factures', 'vil');
    const premier = e.repondre();
    await laisserFaire();
    for (const s of ['vill', 'villa', 'villas']) { e.porte('Factures', s); await e.repondre(); }
    assert.deepEqual(e.appels, [['vil', false]]);
    reponses.shift()(REPONSE);
    await laisserFaire();
    assert.deepEqual(e.appels, [['vil', false], ['villas', false]]);
    reponses.shift()(REPONSE);
    await premier;
    assert.equal(e.porte('Factures', 'villas').groupes[0].resultats.length, 1);
    assert.equal(DELAI_SAISIE_MS, 400);
  });
  test('R6.2 la réponse donne des résultats cliquables ; un type sans résultat reste présent avec 0', async () => {
    const e = ecran(async () => REPONSE);
    e.porte('Factures', 'villa');
    await e.repondre();
    assert.equal(e.porte('Factures', 'villa').groupes[0].resultats[0].chemin, 'achatsfactures/fournisseur/f1/x1');
    assert.equal(e.porte('Chantiers', 'villa').groupes[0].resultats[0].chemin, 'achatschantiers/liste/c1');
    assert.deepEqual(e.porte('Articles', 'villa'), { groupes: [{ titre: 'Articles', resultats: [] }], statuts: [] });
    e.avancer(DUREE_MEMOIRE_MS + 1);
    assert.equal(e.porte('Factures', 'villa').statuts[0].etat, 'attente', 'après une minute, on redemande');
  });
  test('R6.3 les adresses : fournisseur, facture sans fiche, article de fournisseur, article interne ; un avoir est négatif', () => {
    assert.equal(EN_RESULTAT.Fournisseurs({ id: 'f1', nom: 'A' }, liens).chemin, 'achatsfactures/fournisseur/f1');
    assert.equal(EN_RESULTAT.Factures({ id: 'x3', fournisseurId: null, fournisseur: 'Inconnu Exemple' }, liens).chemin, 'achatsfactures/fournisseur-sans-fiche/Inconnu%20Exemple/x3');
    assert.equal(EN_RESULTAT.Articles({ id: 'af1', genre: 'fournisseur', nom: 'Sac' }).chemin, 'achatsarticles/liste/af1');
    assert.equal(EN_RESULTAT.Articles({ id: 'ar1', genre: 'interne', nom: 'Ciment' }).chemin, 'achatsarticles/article/ar1');
    assert.match(EN_RESULTAT.Factures({ id: 'x', avoir: true, montantTtc: 100 }, liens).sousTitre, /-100,00/);
  });
  test('R6.3b statuts, dates et montants écrits comme sur l’écran des Factures', () => {
    assert.deepEqual({ ...STATUTS_FACTURE }, { ...LIBELLE_STATUT });
    assert.equal(dateCourte('2026-03-01'), dateFr('2026-03-01'));
    assert.equal(enEuros(1234.5), euros(1234.5));
  });
  test('R6.4 un échec est gardé (pas de boucle d’appels), dit en gris, et « Réessayer » redemande', async () => {
    const e = ecran(async () => { throw Object.assign(new Error('x'), { raison: 'ancienne' }); });
    e.porte('Factures', 'villa');
    await e.repondre();
    const s = e.porte('Factures', 'villa').statuts[0];
    assert.deepEqual([s.etat, s.texte, s.reessayer], ['indisponible', ECHECS.ancienne.texte, true]);
    e.porte('Chantiers', 'villa');
    assert.equal(e.appels.length, 1);
    s.relancer();
    assert.equal(e.porte('Factures', 'villa').statuts[0].etat, 'attente');
    await e.repondre();
    assert.equal(e.appels.length, 2);
  });
  test('R6.5 un type que le serveur n’a pas pu lire est dit, les autres montrent leurs résultats', async () => {
    const e = ecran(async () => ({ ...REPONSE, erreurs: ['articles'] }));
    e.porte('Articles', 'villa');
    await e.repondre();
    assert.equal(e.porte('Articles', 'villa').statuts[0].etat, 'indisponible');
    assert.equal(e.porte('Chantiers', 'villa').groupes[0].resultats.length, 1);
  });
});
