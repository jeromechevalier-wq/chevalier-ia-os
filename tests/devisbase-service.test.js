// Devis 0.2.0, PR 2 (28/11/2026) : le service du catalogue de vente dans la base (functions/src/base/devis-base.js) et la fonction appelable devisBase
// (functions/src/devisbase-appel.js, branchée dans functions/src/index.js), avec un faux `pg` (petite base en mémoire), une fausse requête et un faux signal.
// Le même service est joué contre un vrai PostgreSQL 17 par outils/base/tester-devisbase.mjs (S17, lancé à part).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  creerDevisBase, ErreurDevisBase, LECTURES_DEVISBASE, ECRITURES_DEVISBASE, RPC_DEVISBASE, ACTIONS_DEVISBASE, VOIES_DEVISBASE, COLONNES_ARTICLE, COLONNES_FAMILLE,
  COLONNES_JAMAIS_RENDUES, CHAMPS_ARTICLE_ECRIVABLES, CHAMPS_FAMILLE_ECRIVABLES, lecteurDevisBase, MESSAGE_OUVRAGE, MESSAGE_PAS_INSTALLE, borneAttendu,
  MESSAGE_DEPART_DEJA, MESSAGE_DEPART_NON_VIDE, ACTIONS_LECTURE, prixDeVente,
} from '../functions/src/base/devis-base.js';
import { creerAppelDevisBase, devisBaseAllume, ligneDeJournalDevisBase, MESSAGE_ETEINT } from '../functions/src/devisbase-appel.js';
import { validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { MODULES_DECLARES } from '../functions/partage/registre.js';
import { FAMILLES_PAR_DEFAUT, typeDeFamille } from '../functions/partage/devis-familles.js';

const ESPACE = 'espace-essai';
const EMAIL = 'lea@exemple.fr';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [],
}));
const SOCLE = ['espace_id:text', 'cree_le:timestamp with time zone', 'cree_par:text', 'modifie_le:timestamp with time zone', 'modifie_par:text', 'archive_le:timestamp with time zone', 'archive_par:text', 'par_ou:text'];
const COLS_ARTICLES = ['id:uuid', 'libelle:text', 'libelle_normalise:text', 'unite:text', 'prix_achat:numeric', 'code:text', 'code_normalise:text', 'taux_tva:numeric', 'type:text',
  'prix_vente_force:numeric', 'marge:numeric', 'reference:text', 'marque:text', 'famille_id:uuid', 'url_source:text', 'actif:boolean', ...SOCLE];
const COLS_FAMILLES = ['id:uuid', 'nom:text', 'nom_normalise:text', 'parent_id:uuid', 'type:text', 'cle_depart:text', 'actif:boolean', ...SOCLE];
const rel = (relation, cols) => cols.map((c) => ({ relation, colonne: c.split(':')[0], type: c.split(':')[1] }));
const RELATIONS = [...rel('articles_vente', COLS_ARTICLES), ...rel('familles_articles', COLS_FAMILLES), ...rel('factures', ['id:uuid', 'numero:text'])];
const FONCTIONS = [
  { nom: 'liste_unites_vente', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] },
  { nom: 'normaliser_unite_vente', ensemble: false, composite: false, vide: false, noms: ['t'], modes: [], types: ['text'] },
];
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot', 'forfait', 'h', 'jour', 'ens', 'paquet', 'carton', 'plaque', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot', 'tube', 'paire', 'kit', 'semaine', 'mois'];
const normaliserUnite = (t) => {
  const x = String(t ?? '').trim().toLowerCase().replace('²', '2').replace('³', '3').replace(/\s+/g, '');
  const y = { ensemble: 'ens', ensembles: 'ens', litre: 'l', piece: 'u', pièce: 'u' }[x] ?? x;
  return y || null;
};

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F1 = uuid(1); // Fournitures (type fourniture)
const F1A = uuid(2); // Carrelage, sous Fournitures
const F2 = uuid(3); // Textes (type texte)
const F3 = uuid(4); // famille désactivée
const FO = uuid(5); // Ouvrages (type ouvrage)
const FX = uuid(99); // inconnue (ou d'un autre espace : invisible)
const A1 = uuid(11);
const T0 = '2026-11-28T10:00:00.123Z';

const familleDe = (id, nom, parent = null, type = null, actif = true) => ({ id, nom, parent_id: parent, type, cle_depart: null, actif, modifie_le: T0, espace_id: ESPACE, cree_par: EMAIL, nom_normalise: nom.toLowerCase() });
const famillesDepart = () => [familleDe(F1, 'Fournitures', null, 'fourniture'), familleDe(F1A, 'Carrelage', F1), familleDe(F2, 'Textes', null, 'texte'), familleDe(F3, 'Ancienne', null, 'divers', false), familleDe(FO, 'Ouvrages', null, 'ouvrage')];
const articleDe = (id, champs = {}) => ({
  id, libelle: 'Carrelage 60x60', unite: 'm2', prix_achat: 12.5, code: 'CAR60', taux_tva: 20, type: 'fourniture', prix_vente_force: null, marge: null, reference: null, marque: null,
  famille_id: F1A, url_source: null, actif: true, cree_le: T0, modifie_le: T0, espace_id: ESPACE, cree_par: EMAIL, par_ou: 'ecran', ...champs,
});

/** Faux `pg` : une petite base en mémoire qui comprend le SQL fabriqué par porte-requetes.js. `erreur(sql)` : lève une erreur choisie. */
function fausseBase({ familles = famillesDepart(), articles = [], relations = RELATIONS, erreur = () => null, horloge = () => '2026-11-28T10:05:00.456Z' } = {}) {
  const journal = [];
  const liberes = [];
  const tables = { familles_articles: familles, articles_vente: articles };
  let n = 100;
  const lireWhere = (sql, valeurs) => {
    const conds = [];
    const where = /where (.*?)( order by| limit| returning|$)/.exec(sql)?.[1] ?? '';
    for (const m of where.matchAll(/"(\w+)" (=|>=|<|is) (\$(\d+)|true|false|any\(\$(\d+)\))/g)) {
      const [, col, op, , i, j] = m;
      if (op === 'is') conds.push((l) => l[col] === (m[3] === 'true'));
      else if (m[3].startsWith('any')) conds.push((l) => valeurs[Number(j) - 1].includes(l[col]));
      else if (op === '=') conds.push((l) => l[col] === valeurs[Number(i) - 1]);
      else if (op === '>=') conds.push((l) => String(l[col]) >= String(valeurs[Number(i) - 1]));
      else if (op === '<') conds.push((l) => String(l[col]) < String(valeurs[Number(i) - 1]));
    }
    const like = /"libelle"::text ilike \$(\d+)/.exec(where);
    if (like) {
      const motif = valeurs[Number(like[1]) - 1].replace(/^%|%$/g, '').replace(/\\(.)/g, '$1').toLowerCase();
      conds.push((l) => l.libelle.toLowerCase().includes(motif));
    }
    return (l) => conds.every((c) => c(l));
  };
  const choisir = (sql, l) => {
    const cols = /select (.*?) from/.exec(sql)?.[1] ?? /returning (.*)$/.exec(sql)?.[1];
    return Object.fromEntries(cols.split(', ').map((c) => c.replace(/"/g, '')).map((c) => [c, l[c] ?? null]));
  };
  const ouvrir = async () => ({
    async interroger(sql, valeurs = []) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: relations };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      const e = erreur(sql, valeurs);
      if (e) throw e;
      if (sql.includes('"liste_unites_vente"')) return { rows: [{ valeur: UNITES }] };
      if (sql.includes('"normaliser_unite_vente"')) return { rows: [{ valeur: normaliserUnite(valeurs[0]) }] };
      const table = /public\."(\w+)"/.exec(sql)?.[1];
      const lignes = tables[table];
      if (sql.startsWith('select count(*)')) return { rows: [{ total: lignes.filter(lireWhere(sql, valeurs)).length }] };
      if (sql.startsWith('select ')) {
        const lim = Number(valeurs.at(-2));
        const dec = Number(valeurs.at(-1));
        return { rows: lignes.filter(lireWhere(sql, valeurs)).slice(dec, dec + lim).map((l) => choisir(sql, l)) };
      }
      if (sql.startsWith('insert ')) {
        const cols = /\((.*?)\) values/.exec(sql)[1].split(', ').map((c) => c.replace(/"/g, ''));
        n += 1;
        const l = { id: uuid(n), actif: true, cree_le: horloge(), modifie_le: horloge(), espace_id: ESPACE, cree_par: EMAIL, par_ou: 'ecran', cle_depart: null };
        cols.forEach((c, i) => { l[c] = valeurs[i]; });
        lignes.push(l);
        return { rows: [choisir(sql, l)] };
      }
      if (sql.startsWith('update ')) {
        const sets = /set (.*?) where/.exec(sql)[1].split(', ').map((x) => /"(\w+)" = \$(\d+)/.exec(x));
        const touchees = lignes.filter(lireWhere(sql, valeurs));
        for (const l of touchees) { for (const [, c, i] of sets) l[c] = valeurs[Number(i) - 1]; l.modifie_le = horloge(); }
        return { rows: touchees.map((l) => choisir(sql, l)) };
      }
      throw new Error(`SQL inattendu : ${sql}`);
    },
    liberer(casse) { liberes.push(casse); },
  });
  return { ouvrir, journal, liberes, tables, sqls: () => journal.map((j) => j.sql) };
}

const MENTIONS = { email: EMAIL, email_verified: true, role: 'authenticated', espace_base: ESPACE };
function service({ base = fausseBase(), config = async () => CONFIG, signaler, delaiSignalMs } = {}) {
  const evenements = [];
  const signaux = [];
  const s = creerDevisBase({
    lireConfiguration: config, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e), delaiSignalMs,
    signaler: signaler ?? (async (espace, objet) => { signaux.push({ espace, objet, apres: base.sqls().at(-1) }); }),
  });
  const executer = (demande, appelant = { voie: 'navigateur', email: 'Lea@Exemple.fr', mentions: MENTIONS }) => s.executer(appelant, demande);
  return { s, base, evenements, signaux, executer };
}
const rejette = (p, code) => assert.rejects(p, (e) => { assert.ok(e instanceof ErreurDevisBase, e?.message); assert.equal(e.code, code); return true; });
const ecritures = (base) => base.sqls().filter((s) => /^(insert|update|delete)/.test(s));

// ———————————————————— appel (fonction devisBase)

const requete = (token, data) => ({ auth: token ? { uid: 'u1', token } : undefined, data });
function appelDe({ base = fausseBase(), allume = () => true, comptes = [EMAIL], lireReglage = async () => ({ etat: 'present', brut: ['devisbase'] }), config } = {}) {
  const sv = service({ base, config });
  const journal = [];
  const appel = creerAppelDevisBase({ service: sv.s, lireReglage, comptes, allume, journal: (e) => journal.push(e) });
  return { appel, base, journal, sv };
}
const codeHttps = (code) => (e) => { assert.equal(e.code, code, e.message); return true; };

describe('S1 accès (contrôlé côté serveur à chaque appel, avant d\'ouvrir la base)', () => {
  test('S1.1 sans connexion → unauthenticated', async () => {
    const a = appelDe();
    await assert.rejects(a.appel(requete(null, { action: 'lister_familles' })), codeHttps('unauthenticated'));
  });
  test('S1.2 e-mail non vérifié, ou hors des comptes autorisés → permission-denied', async () => {
    await assert.rejects(appelDe().appel(requete({ ...MENTIONS, email_verified: false }, { action: 'lister_familles' })), codeHttps('permission-denied'));
    await assert.rejects(appelDe().appel(requete({ ...MENTIONS, email: 'intrus@exemple.fr' }, { action: 'lister_familles' })), codeHttps('permission-denied'));
  });
  test('S1.3 mentions absentes, role faux ou espace_base d\'un autre espace → permission-denied', async () => {
    for (const t of [{ email: EMAIL, email_verified: true }, { ...MENTIONS, role: 'anon' }, { ...MENTIONS, espace_base: 'autre-espace' }]) {
      const a = appelDe();
      await assert.rejects(a.appel(requete(t, { action: 'lister_familles' })), codeHttps('permission-denied'));
      assert.equal(a.base.journal.length, 0);
    }
  });
  test('S1.4 module : champ absent, indisponible, devisbase non listé → refus ; allumé seulement si le registre le déclare', async () => {
    for (const reglage of [{ etat: 'absent' }, { etat: 'indisponible' }, { etat: 'present', brut: ['devis'] }, null]) assert.equal(devisBaseAllume(reglage), false);
    assert.equal(devisBaseAllume({ etat: 'present', brut: ['devisbase'] }, { actifs: () => ['devisbase'] }), true);
    assert.equal(devisBaseAllume({ etat: 'absent' }, { actifs: () => ['devisbase'] }), false);
    // Invariant (vrai aujourd'hui, faux des deux côtés ; encore vrai quand la PR 3a déclarera le module) :
    assert.equal(devisBaseAllume({ etat: 'present', brut: ['devisbase'] }), MODULES_DECLARES.some((m) => m.id === 'devisbase'));
    for (const lireReglage of [async () => ({ etat: 'absent' }), async () => ({ etat: 'indisponible' }), async () => { throw new Error('fiche illisible'); }]) {
      const a = appelDe({ allume: devisBaseAllume, lireReglage });
      await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), (e) => { assert.equal(e.code, 'permission-denied'); assert.equal(e.message, MESSAGE_ETEINT); return true; });
    }
  });
  test('S1.5 dans tous ces cas, la base n\'est jamais ouverte', async () => {
    let ouvertures = 0;
    const base = fausseBase();
    const compte = { ...base, ouvrir: async (...x) => { ouvertures += 1; return base.ouvrir(...x); } };
    const cas = [
      [null, {}], [{ ...MENTIONS, email_verified: false }, {}], [{ ...MENTIONS, email: 'intrus@exemple.fr' }, {}], [{ ...MENTIONS, role: undefined }, {}],
      [{ ...MENTIONS, espace_base: 'x' }, {}], [MENTIONS, { allume: () => false }],
    ];
    for (const [t, o] of cas) {
      const a = appelDe({ base: compte, ...o });
      await assert.rejects(a.appel(requete(t, { action: 'creer_article', article: { libelle: 'x', prixAchat: 1 } })));
    }
    assert.equal(ouvertures, 0);
  });
  test('S1.6 compte autorisé, module allumé, bonnes mentions → la demande passe (voie navigateur écrite par le serveur)', async () => {
    const a = appelDe();
    const r = await a.appel(requete(MENTIONS, { action: 'lister_familles', voie: 'n8n' }));
    assert.equal(r.ok, false, 'une clé « voie » dans la demande est refusée');
    assert.deepEqual(r.erreurs, { voie: 'Champ non modifiable.' });
    const r2 = await a.appel(requete(MENTIONS, { action: 'lister_familles' }));
    assert.equal(r2.ok, true);
    assert.equal(r2.familles.length, 5);
  });
});

describe('S2 base absente ou en panne', () => {
  test('S2.1 secret absent → failed-precondition « La base n\'est pas encore branchée. »', async () => {
    const a = appelDe({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
    await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), (e) => { assert.equal(e.code, 'failed-precondition'); assert.equal(e.message, 'La base n\'est pas encore branchée.'); return true; });
  });
  test('S2.2 ErreurConnexionBase → unavailable, message fixe', async () => {
    const a = appelDe({ base: { ouvrir: async () => { throw new ErreurConnexionBase('connexion'); } } });
    await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), (e) => { assert.equal(e.code, 'unavailable'); assert.equal(e.message, 'La base a un souci, réessaie dans un instant.'); return true; });
  });
  test('S2.3 base sans 014 (catalogue sans articles_vente) → failed-precondition « Le catalogue n\'est pas encore installé dans la base. »', async () => {
    const a = appelDe({ base: fausseBase({ relations: rel('factures', ['id:uuid']) }) });
    await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_articles' })), (e) => { assert.equal(e.code, 'failed-precondition'); assert.equal(e.message, MESSAGE_PAS_INSTALLE); return true; });
  });
});

describe('S3 transaction', () => {
  test('S3.1 lecture : begin read only → set local role porte → set_config (espace du secret, e-mail en minuscules, par_ou = ecran) → travail → commit', async () => {
    const { base, executer } = service();
    await executer({ action: 'lister_familles' });
    const s = base.sqls();
    assert.equal(s[0], 'begin read only');
    assert.equal(s[1], 'set local role porte');
    assert.ok(s[2].startsWith("select set_config('app.espace_id'"));
    const v = base.journal[2].valeurs;
    assert.equal(v[0], ESPACE);
    assert.equal(v[1], EMAIL);
    assert.equal(v[4], 'ecran');
    assert.equal(s.at(-1), 'commit');
  });
  test('S3.2 écriture : begin (sans read only) ; rollback sur erreur', async () => {
    const { base, executer } = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? Object.assign(new Error('boum'), { code: '57014' }) : null) }) });
    await rejette(executer({ action: 'creer_famille', nom: 'Peinture', type: 'fourniture' }), 'base');
    const s = base.sqls();
    assert.equal(s[0], 'begin');
    assert.equal(s.at(-1), 'rollback');
    assert.ok(!s.includes('commit'));
  });
  test('S3.3 voie assistant : rôle porte, par_ou = assistant', async () => {
    const { base, executer } = service();
    await executer({ action: 'lister_familles' }, { voie: 'assistant', email: EMAIL });
    assert.equal(base.sqls()[1], 'set local role porte');
    assert.equal(base.journal[2].valeurs[4], 'assistant');
  });
  test('S3.4 une clé espace / espace_id / id / cree_par / par_ou dans la demande est refusée, rien n\'est ouvert', async () => {
    for (const cle of ['espace', 'espace_id', 'id', 'cree_par', 'modifie_par', 'par_ou']) {
      const { base, executer } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'x', prixAchat: 1 }, [cle]: 'pirate' });
      assert.equal(r.ok, false, cle);
      assert.equal(r.erreurs[cle], 'Champ non modifiable.');
      const r2 = await executer({ action: 'creer_article', article: { libelle: 'x', prixAchat: 1, [cle]: 'pirate' } });
      assert.equal(r2.erreurs[cle], 'Champ non modifiable.', `${cle} dans l'article`);
      assert.equal(base.journal.length, 0);
    }
  });
});

describe('S4 listes fermées', () => {
  test('S4.1 listes figées (deepEqual)', () => {
    assert.deepEqual(LECTURES_DEVISBASE, ['articles_vente', 'familles_articles']);
    assert.deepEqual(ECRITURES_DEVISBASE, ['articles_vente', 'familles_articles']);
    assert.deepEqual(RPC_DEVISBASE, ['liste_unites_vente', 'normaliser_unite_vente']);
    assert.deepEqual(VOIES_DEVISBASE, ['navigateur', 'assistant']);
    assert.deepEqual(ACTIONS_DEVISBASE, ['lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart']); // PR 3b-1 : poser_familles_depart ajoutée à la fin
    assert.deepEqual(COLONNES_ARTICLE, ['id', 'libelle', 'unite', 'prix_achat', 'code', 'taux_tva', 'type', 'prix_vente_force', 'marge', 'reference', 'marque', 'famille_id', 'url_source', 'actif', 'cree_le', 'modifie_le']);
    assert.deepEqual(COLONNES_FAMILLE, ['id', 'nom', 'parent_id', 'type', 'cle_depart', 'actif', 'modifie_le']);
    assert.deepEqual(COLONNES_JAMAIS_RENDUES, ['espace_id', 'cree_par', 'modifie_par', 'par_ou', 'archive_le', 'archive_par', 'libelle_normalise', 'code_normalise', 'nom_normalise']);
    assert.deepEqual(CHAMPS_ARTICLE_ECRIVABLES, { libelle: 'libelle', unite: 'unite', prixAchat: 'prix_achat', code: 'code', tauxTva: 'taux_tva', type: 'type', marge: 'marge', reference: 'reference', marque: 'marque', familleId: 'famille_id', urlSource: 'url_source' });
    assert.deepEqual(CHAMPS_FAMILLE_ECRIVABLES, { nom: 'nom', parentId: 'parent_id', type: 'type' });
    for (const l of [LECTURES_DEVISBASE, ECRITURES_DEVISBASE, RPC_DEVISBASE, ACTIONS_DEVISBASE, COLONNES_ARTICLE, CHAMPS_ARTICLE_ECRIVABLES]) assert.ok(Object.isFrozen(l));
    for (const c of COLONNES_JAMAIS_RENDUES) assert.ok(!COLONNES_ARTICLE.includes(c) && !COLONNES_FAMILLE.includes(c), c);
  });
  test('S4.2 le lecteur refuse factures et toute table hors liste', async () => {
    const lire = lecteurDevisBase({ interroger: async () => ({ rows: [] }) }, { relations: new Map(), fonctions: new Map() });
    for (const t of ['factures', 'journal_modifications', 'tickets_n8n']) await rejette(lire(t, { colonnes: ['id'], tri: ['id'] }), 'demande_invalide');
  });
  test('S4.3 voie n8n (ou inconnue) refusée avant d\'ouvrir la base ; action inconnue → invalid-argument ; aucune action « supprimer »', async () => {
    const { base, executer } = service();
    await rejette(executer({ action: 'lister_familles' }, { voie: 'n8n', email: 'n8n' }), 'voie_refusee');
    await rejette(executer({ action: 'lister_familles' }, { voie: 'console', email: EMAIL }), 'voie_refusee');
    await rejette(executer({ action: 'supprimer_article', id: A1 }), 'demande_invalide');
    assert.equal(base.journal.length, 0);
    assert.ok(!ACTIONS_DEVISBASE.some((a) => /suppr|delete|effac/.test(a)));
    await assert.rejects(appelDe().appel(requete(MENTIONS, { action: 'supprimer_article' })), codeHttps('invalid-argument'));
  });
});

describe('S5 créer un article', () => {
  test('S5.1 insertion avec l\'unité normalisée (ensemble → ens, m² → m2, L → l ; semaine et mois acceptés), réponse camelCase sans colonne interne', async () => {
    for (const [saisie, rangee] of [['ensemble', 'ens'], ['m²', 'm2'], ['L', 'l'], ['semaine', 'semaine'], ['mois', 'mois']]) {
      const { base, executer, signaux } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: `Article ${saisie}`, unite: saisie, prixAchat: '12,50', familleId: F1A, code: `C-${rangee}` } });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.article.unite, rangee);
      const ins = base.journal.find((j) => j.sql.startsWith('insert'));
      assert.match(ins.sql, /^insert into public\."articles_vente" \(/);
      assert.ok(ins.valeurs.includes(rangee));
      assert.equal(r.article.prixAchat, 12.5);
      assert.equal(r.article.familleId, F1A);
      assert.equal(r.article.type, 'fourniture', 'type déduit de la famille (colonne type du parent)');
      for (const c of [...COLONNES_JAMAIS_RENDUES, 'espaceId', 'creePar', 'parOu']) assert.ok(!(c in r.article), c);
      assert.deepEqual(Object.keys(r.article).sort(), [...COLONNES_ARTICLE.map((c) => c.replace(/_([a-z])/g, (_, l) => l.toUpperCase())), 'prixVente', 'margeAppliquee'].sort()); // PR 3b-1 : + prix de vente calculé par le service
      assert.equal(signaux.length, 1);
    }
  });
  test('S5.2 textes vides → null (article sans code, sans famille, sans référence ni adresse)', async () => {
    const { base, executer } = service();
    const r = await executer({ action: 'creer_article', article: { libelle: 'Déplacement', unite: 'forfait', prixAchat: 30, code: '', familleId: '', reference: '  ', marque: '', urlSource: '' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    const ins = base.journal.find((j) => j.sql.startsWith('insert'));
    const cols = /\((.*?)\) values/.exec(ins.sql)[1].split(', ').map((c) => c.replace(/"/g, ''));
    const ligne = Object.fromEntries(cols.map((c, i) => [c, ins.valeurs[i]]));
    for (const c of ['code', 'famille_id', 'reference', 'marque', 'url_source', 'type']) assert.equal(ligne[c], null, c);
  });
  test('S5.3 adresse de la page produit : http:// ou https:// acceptées ; autre protocole ou espace refusés', async () => {
    assert.equal((await service().executer({ action: 'creer_article', article: { libelle: 'a', unite: 'u', prixAchat: 1, urlSource: 'http://exemple.fr/p' } })).ok, true);
    for (const u of ['ftp://exemple.fr', 'javascript:alert(1)', 'https://exemple.fr/a b', 'exemple.fr']) {
      const { base, executer } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'a', unite: 'u', prixAchat: 1, urlSource: u } });
      assert.equal(r.erreurs.urlSource, 'L\'adresse doit commencer par http:// ou https://, sans espace.', u);
      assert.equal(ecritures(base).length, 0);
    }
  });
});

describe('S6 unité inconnue', () => {
  test('S6.1 brouette, texte libre « Autre… » → { ok: false, erreurs.unite } avec la liste des unités permises ; rien n\'est écrit', async () => {
    for (const u of ['brouette', 'Autre…']) {
      const { base, executer, signaux } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'Sable', unite: u, prixAchat: 3 } });
      assert.equal(r.ok, false);
      assert.match(r.erreurs.unite, /n'est pas dans la liste/);
      assert.match(r.erreurs.unite, /semaine, mois/);
      assert.equal(ecritures(base).length, 0);
      assert.equal(signaux.length, 0);
    }
  });
  test('S6.2 carton EST dans la liste ; une ligne de texte sans unité n\'appelle pas la base pour l\'unité', async () => {
    assert.equal((await service().executer({ action: 'creer_article', article: { libelle: 'Vis', unite: 'carton', prixAchat: 3 } })).ok, true);
    const { base, executer } = service();
    const r = await executer({ action: 'creer_article', article: { libelle: 'Conditions générales', familleId: F2 } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.unite, null);
    assert.equal(r.article.type, 'texte');
    assert.ok(!base.sqls().some((s) => s.includes('unite_vente')));
  });
});

describe('S7 nombres', () => {
  test('S7.1 prix d\'achat négatif, marge hors 0-1000, TVA hors 0-100, prix au-dessus de 10 000 000, 3 décimales → refusés avant la base', async () => {
    const cas = [[{ prixAchat: -1 }, 'prixAchat'], [{ prixAchat: 10_000_001 }, 'prixAchat'], [{ prixAchat: '1,234' }, 'prixAchat'], [{ marge: -1 }, 'marge'], [{ marge: 1001 }, 'marge'], [{ tauxTva: 101 }, 'tauxTva'], [{ tauxTva: -5 }, 'tauxTva']];
    for (const [champs, cle] of cas) {
      const { base, executer } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, ...champs } });
      assert.equal(r.ok, false, JSON.stringify(champs));
      assert.ok(r.erreurs[cle], `${cle} : ${JSON.stringify(r.erreurs)}`);
      assert.equal(ecritures(base).length, 0);
    }
  });
  test('S7.2 prixVenteForce ou composants dans la demande → refusé', async () => {
    for (const cle of ['prixVenteForce', 'composants']) {
      const r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, [cle]: cle === 'composants' ? [] : 10 } });
      assert.deepEqual(r.erreurs, { [cle]: 'Champ non modifiable.' });
    }
  });
});

describe('S8 types', () => {
  test('S8.1 type hors des 7 valeurs refusé ; ouvrage refusé (donné ou déduit de la famille)', async () => {
    let r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, type: 'magie' } });
    assert.ok(r.erreurs.type);
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', type: 'ouvrage' } });
    assert.deepEqual(r.erreurs, { type: MESSAGE_OUVRAGE });
    const { base, executer } = service();
    r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', familleId: FO } });
    assert.deepEqual(r.erreurs, { type: MESSAGE_OUVRAGE });
    assert.equal(ecritures(base).length, 0);
  });
  test('S8.2 type déduit de la colonne type de la famille de premier niveau (uuid) ; type contraire à la famille refusé', async () => {
    let r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1A } });
    assert.equal(r.article.type, 'fourniture');
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1, type: 'main_oeuvre' } });
    assert.match(r.erreurs.type, /ne va pas avec la famille/);
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'h', prixAchat: 1, type: 'main_oeuvre' } });
    assert.equal(r.article.type, 'main_oeuvre', 'sans famille, le type donné reste');
  });
  test('S8.3 modifier : changer de famille réécrit le type ; vider le type d\'un article rangé dans une famille typée est refusé', async () => {
    const { executer } = service({ base: fausseBase({ articles: [articleDe(A1)], familles: [...famillesDepart(), familleDe(uuid(6), 'Main d’œuvre', null, 'main_oeuvre')] }) });
    let r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { type: '' } });
    assert.match(r.erreurs.type, /se déduit de la famille/);
    r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { familleId: uuid(6) } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'main_oeuvre');
  });
});

describe('S9 famille', () => {
  test('S9.1 famille inconnue (ou d\'un autre espace, invisible), désactivée, identifiant mal formé → refusée, rien n\'est écrit', async () => {
    for (const familleId of [FX, F3, 'famille-1', 42]) {
      const { base, executer } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId } });
      assert.equal(r.ok, false, String(familleId));
      assert.ok(r.erreurs.familleId, JSON.stringify(r.erreurs));
      assert.equal(ecritures(base).length, 0);
    }
  });
  test('S9.2 23503 sur articles_vente_famille_fk → « Famille introuvable. » ; pas de signal', async () => {
    const err = Object.assign(new Error(`insert or update violates foreign key, Key (espace_id, famille_id)=(${ESPACE}, …)`), { code: '23503', constraint: 'articles_vente_famille_fk' });
    const { executer, signaux, base } = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? err : null) }) });
    const r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1 } });
    assert.deepEqual(r, { ok: false, erreurs: { familleId: 'Famille introuvable.' } });
    assert.equal(signaux.length, 0);
    assert.equal(base.sqls().at(-1), 'rollback');
  });
});

describe('S10 code en double', () => {
  test('S10.1 23505 sur articles_vente_code_unique → message clair avec le code, sans texte de pg', async () => {
    const err = Object.assign(new Error('duplicate key value violates unique constraint "articles_vente_code_unique" Key (espace_id, code_normalise)=(espace-essai, car60)'), { code: '23505', constraint: 'articles_vente_code_unique', detail: 'Key (espace_id, code_normalise)=(espace-essai, car60) already exists.' });
    const { executer } = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? err : null) }) });
    const r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, code: 'CAR60' } });
    assert.deepEqual(r, { ok: false, erreurs: { code: 'Le code « CAR60 » est déjà utilisé par un article actif.' } });
    assert.ok(!JSON.stringify(r).includes('duplicate') && !JSON.stringify(r).includes(ESPACE));
  });
  test('S10.2 réactiver un article dont le code a été repris : le message cite son code', async () => {
    const err = Object.assign(new Error('duplicate'), { code: '23505', constraint: 'articles_vente_code_unique' });
    const { executer } = service({ base: fausseBase({ articles: [articleDe(A1, { actif: false })], erreur: (sql) => (sql.startsWith('update') ? err : null) }) });
    const r = await executer({ action: 'activer_article', id: A1, actif: true, attendu: T0 });
    assert.deepEqual(r.erreurs, { code: 'Le code « CAR60 » est déjà utilisé par un article actif.' });
  });
});

describe('S11 modifier', () => {
  test('S11.1 champ non modifiable dans patch refusé (actif, prixVenteForce, espace_id…) ; patch vide refusé', async () => {
    for (const cle of ['actif', 'prixVenteForce', 'composants', 'espace_id', 'cle_depart', 'id']) {
      const { base, executer } = service({ base: fausseBase({ articles: [articleDe(A1)] }) });
      const r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { [cle]: 1 } });
      assert.deepEqual(r.erreurs, { [cle]: 'Champ non modifiable.' });
      assert.equal(base.journal.length, 0);
    }
    assert.equal((await service().executer({ action: 'modifier_article', id: A1, attendu: T0, patch: {} })).ok, false);
  });
  test('S11.2 modification réussie : deux filtres sur modifie_le (≥ attendu et < attendu + 1 ms), la ligne revient avec son nouveau modifieLe', async () => {
    const { base, executer, signaux } = service({ base: fausseBase({ articles: [articleDe(A1)] }) });
    const r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { libelle: 'Carrelage 60 x 60 gris', unite: 'm²' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.libelle, 'Carrelage 60 x 60 gris');
    assert.equal(r.article.unite, 'm2');
    assert.notEqual(r.article.modifieLe, T0);
    const maj = base.journal.find((j) => j.sql.startsWith('update'));
    assert.match(maj.sql, /where "id" = \$\d+ and "modifie_le" >= \$\d+ and "modifie_le" < \$\d+ returning/);
    assert.ok(maj.valeurs.includes(T0));
    assert.ok(maj.valeurs.includes('2026-11-28T10:00:00.124Z'));
    assert.match(maj.sql, /set "libelle" = \$1, "unite" = \$2 where/, 'seulement les champs touchés');
    assert.equal(signaux.length, 1);
    assert.equal(borneAttendu(T0), '2026-11-28T10:00:00.124Z');
  });
  test('S11.3 attendu dépassé → conflit, rien d\'écrit ; id inconnu → introuvable ; attendu absent ou mal formé → refus', async () => {
    const { base, executer, signaux } = service({ base: fausseBase({ articles: [articleDe(A1, { modifie_le: '2026-11-28T10:01:00.000Z' })] }) });
    let r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { libelle: 'autre' } });
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.equal(base.tables.articles_vente[0].libelle, 'Carrelage 60x60');
    assert.equal(signaux.length, 0);
    r = await executer({ action: 'modifier_article', id: uuid(77), attendu: T0, patch: { libelle: 'autre' } });
    assert.equal(r.code, 'introuvable');
    r = await executer({ action: 'modifier_article', id: 'pas-un-uuid', attendu: T0, patch: { libelle: 'autre' } });
    assert.equal(r.code, 'introuvable');
    for (const attendu of [undefined, '2026-11-28', '2026-11-28T10:00:00Z', '2026-11-28T10:00:00.123456Z']) {
      r = await executer({ action: 'modifier_article', id: A1, attendu, patch: { libelle: 'autre' } });
      assert.ok(r.erreurs.attendu, String(attendu));
    }
  });
});

describe('S12 activer / désactiver', () => {
  test('S12.1 un article et une famille se désactivent puis se réactivent ; jamais de delete dans le SQL produit', async () => {
    const base = fausseBase({ articles: [articleDe(A1)] });
    const { executer } = service({ base });
    let r = await executer({ action: 'activer_article', id: A1, actif: false, attendu: T0 });
    assert.equal(r.article.actif, false);
    r = await executer({ action: 'activer_article', id: A1, actif: true, attendu: r.article.modifieLe });
    assert.equal(r.article.actif, true);
    r = await executer({ action: 'activer_famille', id: F1A, actif: false, attendu: T0 });
    assert.equal(r.famille.actif, false);
    r = await executer({ action: 'activer_famille', id: F1A, actif: true, attendu: r.famille.modifieLe });
    assert.equal(r.famille.actif, true);
    assert.ok(base.sqls().every((s) => !/\bdelete\b/i.test(s)));
    assert.ok(base.sqls().some((s) => s.startsWith('update public."familles_articles" set "actif"')));
  });
  test('S12.2 la dernière famille de premier niveau active ne se désactive pas ; actif non booléen refusé', async () => {
    const { executer } = service({ base: fausseBase({ familles: [familleDe(F1, 'Fournitures', null, 'fourniture'), familleDe(F3, 'Ancienne', null, null, false)] }) });
    const r = await executer({ action: 'activer_famille', id: F1, actif: false, attendu: T0 });
    assert.deepEqual(r.erreurs, { general: 'Il en faut au moins une.' });
    assert.ok((await executer({ action: 'activer_famille', id: F1, actif: 'non', attendu: T0 })).erreurs.actif);
  });
});

describe('S13 familles', () => {
  test('S13.1 premier niveau avec type ; deuxième niveau sans type ; type au 2e niveau refusé', async () => {
    const { executer, signaux } = service();
    let r = await executer({ action: 'creer_famille', nom: 'Peinture', type: 'fourniture' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual({ nom: r.famille.nom, parentId: r.famille.parentId, type: r.famille.type }, { nom: 'Peinture', parentId: null, type: 'fourniture' });
    r = await executer({ action: 'creer_famille', nom: 'Faïence', parentId: F1 });
    assert.equal(r.famille.parentId, F1);
    assert.equal(r.famille.type, null);
    r = await executer({ action: 'creer_famille', nom: 'Bois', parentId: F1, type: 'fourniture' });
    assert.match(r.erreurs.type, /premier niveau/);
    r = await executer({ action: 'creer_famille', nom: 'Bois', type: 'magie' });
    assert.ok(r.erreurs.type);
    r = await executer({ action: 'creer_famille', nom: 'Ouvrages bis', type: 'ouvrage' });
    assert.equal(r.ok, true, 'une famille de type ouvrage reste permise');
    assert.equal(signaux.length, 3);
    assert.ok(signaux.every((s) => s.objet === 'familles'));
  });
  test('S13.2 nom en double sous le même parent refusé ; même nom sous un autre parent permis ; 3e niveau refusé ; parent désactivé ou inconnu refusé', async () => {
    const { executer } = service();
    let r = await executer({ action: 'creer_famille', nom: 'carrelage', parentId: F1 });
    assert.match(r.erreurs.nom, /existe déjà/);
    r = await executer({ action: 'creer_famille', nom: 'Carrelage', parentId: F2 });
    assert.equal(r.ok, true);
    r = await executer({ action: 'creer_famille', nom: 'Joints', parentId: F1A });
    assert.deepEqual(r.erreurs, { parentId: 'Deux niveaux de familles seulement.' });
    r = await executer({ action: 'creer_famille', nom: 'X', parentId: F3 });
    assert.match(r.erreurs.parentId, /Réactive d'abord/);
    r = await executer({ action: 'creer_famille', nom: 'X', parentId: FX });
    assert.deepEqual(r.erreurs, { parentId: 'Famille parente introuvable.' });
  });
  test('S13.3 le déclencheur de 014 (P0001 famille_deux_niveaux) et l\'index d\'unicité (23505) sont traduits', async () => {
    const p0001 = Object.assign(new Error('Une sous-famille ne peut pas avoir de sous-famille'), { code: 'P0001', detail: 'famille_deux_niveaux' });
    let s = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? p0001 : null) }) });
    assert.deepEqual(await s.executer({ action: 'creer_famille', nom: 'Y', parentId: F1 }), { ok: false, erreurs: { parentId: 'Deux niveaux de familles seulement.' } });
    assert.deepEqual(s.evenements.at(-1).code, 'famille_deux_niveaux');
    const d = Object.assign(new Error('duplicate'), { code: '23505', constraint: 'familles_articles_nom_unique' });
    s = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? d : null) }) });
    assert.deepEqual(await s.executer({ action: 'creer_famille', nom: 'Z' }), { ok: false, erreurs: { nom: 'Une famille porte déjà ce nom à cet endroit.' } });
    const autre = Object.assign(new Error('espace figé'), { code: 'P0001', detail: 'espace_fige' });
    s = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? autre : null) }) });
    assert.deepEqual(await s.executer({ action: 'creer_famille', nom: 'Z' }), { ok: false, erreurs: { general: 'La base a refusé la demande.' } });
    const chk = Object.assign(new Error('check'), { code: '23514', constraint: 'familles_articles_type_premier_niveau' });
    s = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? chk : null) }) });
    assert.deepEqual(await s.executer({ action: 'creer_famille', nom: 'Z' }), { ok: false, erreurs: { type: 'Valeur refusée : type.' } });
  });
  test('S13.4 renommer avec attendu ; nom pris refusé ; attendu dépassé → conflit', async () => {
    const { executer } = service();
    let r = await executer({ action: 'renommer_famille', id: F1A, nom: 'Carrelage et faïence', attendu: T0 });
    assert.equal(r.famille.nom, 'Carrelage et faïence');
    r = await executer({ action: 'renommer_famille', id: F2, nom: 'fournitures', attendu: T0 });
    assert.match(r.erreurs.nom, /existe déjà/);
    r = await executer({ action: 'renommer_famille', id: F1A, nom: 'Encore', attendu: T0 });
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: 'Cette famille a été modifiée entre-temps : recharge-la.' } });
  });
  test('S13.5 lister les familles, les unités et les articles (filtres actif, famille avec ses sous-familles, recherche échappée, limite)', async () => {
    const articles = [articleDe(A1), articleDe(uuid(12), { libelle: 'Colle 100%_x', famille_id: F1, code: null }), articleDe(uuid(13), { libelle: 'Vieux', actif: false, famille_id: F2, type: 'texte' })];
    const { base, executer } = service({ base: fausseBase({ articles }) });
    let r = await executer({ action: 'lister_articles' });
    assert.equal(r.total, 2);
    r = await executer({ action: 'lister_articles', actif: 'tous', familleId: F1 });
    assert.deepEqual(r.articles.map((a) => a.id).sort(), [A1, uuid(12)]);
    r = await executer({ action: 'lister_articles', recherche: '100%_' });
    assert.deepEqual(r.articles.map((a) => a.id), [uuid(12)]);
    const like = base.journal.find((j) => j.sql.includes('ilike'));
    assert.ok(like.valeurs.includes('%100\\%\\_%'), JSON.stringify(like.valeurs));
    assert.ok(base.journal.filter((j) => j.sql.startsWith('select "id", "libelle"')).every((j) => /order by "libelle_normalise" asc, "id" asc/.test(j.sql)));
    assert.ok((await executer({ action: 'lister_articles', limite: 501 })).erreurs.limite);
    assert.ok((await executer({ action: 'lister_articles', actif: 'oui' })).erreurs.actif);
    r = await executer({ action: 'lister_unites' });
    assert.deepEqual(r, { ok: true, unites: UNITES });
    r = await executer({ action: 'lire_article', id: A1 });
    assert.equal(r.article.code, 'CAR60');
    assert.ok(!('espaceId' in r.article) && !('creePar' in r.article));
  });
});

describe('S14 signal', () => {
  test('S14.1 appelé une fois, APRÈS le commit, pour chaque écriture réussie, avec l\'espace du secret', async () => {
    const { executer, signaux } = service();
    await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1 } });
    await executer({ action: 'creer_famille', nom: 'Neuve', type: 'divers' });
    assert.deepEqual(signaux.map((s) => [s.espace, s.objet, s.apres]), [[ESPACE, 'articles', 'commit'], [ESPACE, 'familles', 'commit']]);
  });
  test('S14.2 jamais pour une lecture, un refus, un conflit ou un rollback', async () => {
    const { executer, signaux } = service({ base: fausseBase({ articles: [articleDe(A1, { modifie_le: '2026-11-28T11:00:00.000Z' })], erreur: (sql) => (sql.startsWith('insert into public."familles') ? Object.assign(new Error('x'), { code: '57014' }) : null) }) });
    await executer({ action: 'lister_articles' });
    await executer({ action: 'lister_familles' });
    await executer({ action: 'creer_article', article: { libelle: '', unite: 'u', prixAchat: 1 } });
    await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { libelle: 'y' } });
    await assert.rejects(executer({ action: 'creer_famille', nom: 'Panne' }));
    assert.equal(signaux.length, 0);
  });
  test('S14.3 signal en échec ou trop long → réponse ok: true et journal signal_echec', async () => {
    for (const signaler of [async () => { throw new Error('firestore en panne'); }, () => new Promise(() => {})]) {
      const s = service({ signaler, delaiSignalMs: 20 });
      const r = await s.executer({ action: 'creer_famille', nom: 'Neuve', type: 'divers' });
      assert.equal(r.ok, true);
      assert.ok(!('ecrit' in r));
      assert.ok(s.evenements.some((e) => e.statut === 'signal_echec'));
      assert.equal(s.evenements.at(-1).statut, 'ok');
    }
  });
});

describe('S15 journal et erreurs', () => {
  test('S15.1 une erreur de pg qui cite un faux secret et un e-mail → ni la réponse ni le journal ne les contiennent ; le journal n\'a que action, statut, code, dureeMs', async () => {
    const SECRET = 'mdp-tres-secret-123';
    const fuite = Object.assign(new Error(`password ${SECRET} for lea@exemple.fr refused`), { code: 'XX000', detail: `user ${EMAIL} ${SECRET}` });
    const a = appelDe({ base: fausseBase({ erreur: (sql) => (sql.includes('familles_articles') ? fuite : null) }) });
    let message = '';
    await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), (e) => { message = `${e.code} ${e.message} ${JSON.stringify(e.details ?? null)}`; return true; });
    const tout = message + JSON.stringify(a.sv.evenements) + JSON.stringify(a.journal) + a.sv.evenements.map(ligneDeJournalDevisBase).join('');
    assert.ok(!tout.includes(SECRET) && !tout.toLowerCase().includes('lea@exemple.fr'), tout);
    for (const e of [...a.sv.evenements, ...a.journal]) for (const k of Object.keys(e)) assert.ok(['action', 'statut', 'code', 'dureeMs'].includes(k), k);
    const ligne = JSON.parse(ligneDeJournalDevisBase({ action: 'x', statut: 'ok', code: 'c', dureeMs: 3, email: EMAIL, valeur: SECRET }));
    assert.deepEqual(Object.keys(ligne).sort(), ['action', 'code', 'dureeMs', 'message', 'severity', 'statut']);
  });
  test('S15.2 42501 → « Accès refusé par la base. » ; 22P02 et autres → message fixe ; un succès est journalisé « ok »', async () => {
    let s = service({ base: fausseBase({ erreur: (sql) => (sql.includes('familles_articles') ? Object.assign(new Error('permission denied for table'), { code: '42501' }) : null) }) });
    await assert.rejects(s.executer({ action: 'lister_familles' }), (e) => e.message === 'Accès refusé par la base.');
    s = service({ base: fausseBase({ erreur: (sql) => (sql.includes('familles_articles') ? Object.assign(new Error('invalid input syntax for type uuid'), { code: '22P02' }) : null) }) });
    await assert.rejects(s.executer({ action: 'lister_familles' }), (e) => e.message === 'La base a un souci, réessaie dans un instant.');
    s = service();
    await s.executer({ action: 'lister_familles' });
    assert.equal(s.evenements.at(-1).statut, 'ok');
    assert.equal(s.evenements.at(-1).action, 'lister_familles');
  });
});

describe('S16 branchement', () => {
  const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const index = sansCommentaires(readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8'));
  test('S16.1 index.js exporte devisBase en onCall avec les options des devis (Paris, compte porte-serveur), sans defineSecret ni nom de secret', () => {
    assert.match(index, /export const devisBase = onCall\(OPTIONS_DEVIS, /);
    assert.match(index, /const OPTIONS_DEVIS = \{ region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: compteDeService\('porte-serveur'\) \}/);
    const bloc = index.slice(index.indexOf('const serviceDevisBase'), index.indexOf('export const devisPreparerEmail'));
    assert.ok(!/defineSecret|BASE_PORTE/.test(bloc));
    assert.match(bloc, /creerLecteurConfiguration\(\{ lireSecret: lecteurSecretsPorte \}\)/);
    assert.match(bloc, /collection\('devisbase_signaux'\)\.doc\(espace\)/);
    assert.match(bloc, /if \(!getApps\(\)\.length\) initializeApp\(\);/);
  });
  test('S16.2 absente de la plateforme des clients ; devis-base.js n\'importe ni pg ni le connecteur', () => {
    const plateforme = readFileSync(new URL('../functions-plateforme/src/index.js', import.meta.url), 'utf8');
    assert.ok(!/devisBase|devisbase/.test(plateforme));
    for (const f of ['../functions/src/base/devis-base.js', '../functions/src/devisbase-appel.js']) {
      const t = sansCommentaires(readFileSync(new URL(f, import.meta.url), 'utf8'));
      assert.ok(!/cloud-sql-connector|['"]pg['"]/.test(t), f);
    }
    // mcp/ et coeur/ (copiés chez les clients) n'importent pas le service
    const fichiers = [];
    const parcourir = (dossier) => {
      for (const f of readdirSync(new URL(dossier, import.meta.url), { withFileTypes: true })) {
        if (f.isDirectory()) parcourir(`${dossier}${f.name}/`);
        else if (f.name.endsWith('.js')) fichiers.push(`${dossier}${f.name}`);
      }
    };
    parcourir('../functions/src/mcp/');
    parcourir('../functions/src/coeur/');
    for (const f of fichiers) assert.ok(!/devis-base\.js|devisbase-appel/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
  });
});

describe('S18 familles de départ (PR 3b-1)', () => {
  const insertionsFamilles = (base) => base.journal.filter((j) => j.sql.startsWith('insert into public."familles_articles"'));
  const ligneInseree = (j) => {
    const cols = /\((.*?)\) values/.exec(j.sql)[1].split(', ').map((c) => c.replace(/"/g, ''));
    return Object.fromEntries(cols.map((c, i) => [c, j.valeurs[i]]));
  };
  test('S18.1 catalogue vide → 42 insertions (7 typées sans parent, puis 35 sans type avec le bon parent), cle_depart conformes, noms de FAMILLES_PAR_DEFAUT, un signal', async () => {
    const { base, executer, signaux } = service({ base: fausseBase({ familles: [] }) });
    const r = await executer({ action: 'poser_familles_depart' });
    assert.equal(r.ok, true, JSON.stringify(r));
    const lignes = insertionsFamilles(base).map(ligneInseree);
    assert.equal(lignes.length, 42);
    const premiers = lignes.slice(0, 7);
    const sous = lignes.slice(7);
    assert.equal(sous.length, 35);
    for (const l of premiers) { assert.equal(l.parent_id, null); assert.equal(l.type, typeDeFamille(FAMILLES_PAR_DEFAUT, l.cle_depart)); assert.ok(l.type); }
    assert.deepEqual(premiers.map((l) => l.type), ['fourniture', 'main_oeuvre', 'ouvrage', 'sous_traitance', 'materiel', 'texte', 'divers']);
    const uuidDe = new Map(base.tables.familles_articles.filter((f) => !f.parent_id).map((f) => [f.cle_depart, f.id]));
    for (const l of sous) {
      assert.equal(l.type, null);
      const depart = FAMILLES_PAR_DEFAUT.find((f) => f.id === l.cle_depart);
      assert.equal(l.parent_id, uuidDe.get(depart.parentId), l.cle_depart);
    }
    for (const l of lignes) assert.match(l.cle_depart, /^famille-[0-9]{1,3}(-[0-9]{1,3})?$/);
    assert.deepEqual(lignes.map((l) => [l.nom, l.cle_depart]), FAMILLES_PAR_DEFAUT.map((f) => [f.nom, f.id]));
    assert.equal(new Set(lignes.map((l) => l.cle_depart)).size, 42);
    assert.equal(r.familles.length, 42);
    assert.ok(r.familles.every((f) => typeof f.id === 'string' && 'parentId' in f && 'cleDepart' in f && !('nomNormalise' in f) && !('espaceId' in f)));
    assert.deepEqual(signaux.map((x) => [x.objet, x.apres]), [['familles', 'commit']]);
    assert.ok(!('ecrit' in r));
  });
  test('S18.2 une famille déjà là (même désactivée) → refus « seulement quand… », aucune insertion, aucun signal, journal « saisie »', async () => {
    for (const familles of [famillesDepart(), [familleDe(F3, 'Ancienne', null, 'divers', false)]]) {
      const { base, executer, signaux, evenements } = service({ base: fausseBase({ familles }) });
      const r = await executer({ action: 'poser_familles_depart' });
      assert.deepEqual(r, { ok: false, erreurs: { general: MESSAGE_DEPART_NON_VIDE } });
      assert.equal(ecritures(base).length, 0);
      assert.equal(signaux.length, 0);
      assert.deepEqual([evenements.at(-1).statut, evenements.at(-1).code], ['refus', 'saisie']);
    }
    assert.equal(MESSAGE_DEPART_NON_VIDE, 'Les familles de départ se posent seulement quand le catalogue n’a encore aucune famille.');
  });
  test('S18.3 second appel simultané : 23505 sur familles_articles_nom_unique PUIS sur familles_articles_cle_depart_unique → « déjà posées », pas de signal', async () => {
    for (const constraint of ['familles_articles_nom_unique', 'familles_articles_cle_depart_unique']) {
      const d = Object.assign(new Error('duplicate'), { code: '23505', constraint });
      let n = 0;
      const { executer, signaux, base } = service({ base: fausseBase({ familles: [], erreur: (sql) => (sql.startsWith('insert') && ++n === 3 ? d : null) }) });
      assert.deepEqual(await executer({ action: 'poser_familles_depart' }), { ok: false, erreurs: { general: 'Les familles de départ sont déjà posées.' } }, constraint);
      assert.equal(signaux.length, 0);
      assert.ok(base.sqls().includes('rollback'));
    }
    assert.equal(MESSAGE_DEPART_DEJA, 'Les familles de départ sont déjà posées.');
  });
  test('S18.4 une clé en trop dans la demande → « Champ non modifiable. », rien n\'est ouvert', async () => {
    const { base, executer } = service({ base: fausseBase({ familles: [] }) });
    for (const cle of ['familles', 'espace', 'cle_depart']) {
      assert.deepEqual(await executer({ action: 'poser_familles_depart', [cle]: 'x' }), { ok: false, erreurs: { [cle]: 'Champ non modifiable.' } });
    }
    assert.equal(base.journal.length, 0);
  });
  test('S18.5 la même erreur familles_articles_nom_unique sur creer_famille reste « Une famille porte déjà ce nom à cet endroit. » sous nom ; cle_depart toujours refusé dans creer_famille', async () => {
    const d = Object.assign(new Error('duplicate'), { code: '23505', constraint: 'familles_articles_nom_unique' });
    const s = service({ base: fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? d : null) }) });
    assert.deepEqual(await s.executer({ action: 'creer_famille', nom: 'Z' }), { ok: false, erreurs: { nom: 'Une famille porte déjà ce nom à cet endroit.' } });
    assert.deepEqual((await service().executer({ action: 'creer_famille', nom: 'Z', cle_depart: 'famille-1' })).erreurs, { cle_depart: 'Champ non modifiable.' });
    assert.ok(!('cle_depart' in CHAMPS_FAMILLE_ECRIVABLES) && !Object.values(CHAMPS_FAMILLE_ECRIVABLES).includes('cle_depart'));
  });
  test('S18.6 transaction d\'écriture (begin sans read only), pas une lecture ; voie n8n refusée avant la base ; aucune colonne de COLONNES_JAMAIS_RENDUES dans la réponse', async () => {
    assert.ok(!ACTIONS_LECTURE.includes('poser_familles_depart'));
    const { base, executer } = service({ base: fausseBase({ familles: [] }) });
    const r = await executer({ action: 'poser_familles_depart' });
    assert.equal(base.sqls().find((x) => x.startsWith('begin')), 'begin');
    const texte = JSON.stringify(r);
    for (const c of COLONNES_JAMAIS_RENDUES) {
      const camel = c.replace(/_([a-z])/g, (_, l) => l.toUpperCase());
      assert.ok(!texte.includes(`"${c}"`) && !texte.includes(`"${camel}"`), c);
    }
    const n8n = service({ base: fausseBase({ familles: [] }) });
    await rejette(n8n.executer({ action: 'poser_familles_depart' }, { voie: 'n8n', email: 'n8n' }), 'voie_refusee');
    assert.equal(n8n.base.journal.length, 0);
  });
});

describe('S19 prix de vente rendu par le service (règle « une porte par action », PR 3b-1)', () => {
  test('S19.1 100 € à marge vide → 120 € et margeAppliquee 20 ; marge 50 → 150 ; prix forcé gagne ; texte ou sans prix d\'achat → null', () => {
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, type: 'fourniture' }), { prixVente: 120, margeAppliquee: 20 });
    assert.deepEqual(prixDeVente({ prix_achat: '100.00', marge: '50.00', type: 'fourniture' }), { prixVente: 150, margeAppliquee: 50 });
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: 20, prix_vente_force: 99.9 }), { prixVente: 99.9, margeAppliquee: null });
    assert.deepEqual(prixDeVente({ prix_achat: null, type: 'texte' }), { prixVente: null, margeAppliquee: null });
    assert.deepEqual(prixDeVente({ prix_achat: null, type: 'fourniture' }), { prixVente: null, margeAppliquee: null });
    assert.deepEqual(prixDeVente({ prix_achat: 100, type: 'texte' }), { prixVente: null, margeAppliquee: null });
  });
  test('S19.2 lister_articles, lire_article et creer_article rendent prixVente et margeAppliquee', async () => {
    const { executer } = service({ base: fausseBase({ articles: [articleDe(A1, { prix_achat: 100, marge: null })] }) });
    const l = await executer({ action: 'lister_articles' });
    assert.deepEqual([l.articles[0].prixVente, l.articles[0].margeAppliquee], [120, 20]);
    const lu = await executer({ action: 'lire_article', id: A1 });
    assert.deepEqual([lu.article.prixVente, lu.article.margeAppliquee], [120, 20]);
    const c = await executer({ action: 'creer_article', article: { libelle: 'Prise double', unite: 'u', prixAchat: 100, marge: 20 } });
    assert.deepEqual([c.article.prixVente, c.article.margeAppliquee], [120, 20]);
  });
});
