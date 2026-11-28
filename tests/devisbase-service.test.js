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
// PR 5-2 : + les articles internes des Achats, le lien et les deux vues du prix réel (colonnes et types de 002 et 016).
const COLS_REFERENCES = ['id:uuid', 'nom:text', 'nom_normalise:text', 'unite_reference:text', 'actif:boolean', ...SOCLE];
const COLS_LIENS = ['id:uuid', 'article_vente_id:uuid', 'article_reference_id:uuid', 'quantite_vente_par_reference:numeric', 'actif:boolean', ...SOCLE];
const COLS_RESUME = ['article_vente_id:uuid', 'libelle:text', 'unite:text', 'prix_achat_fiche:numeric', 'nb_references:integer', 'nb_lignes:integer', 'dernier_prix:numeric', 'derniere_date:date',
  'dernier_fournisseur_id:uuid', 'dernier_fournisseur:text', 'derniere_facture_id:uuid', 'ecart_fiche_pct:numeric', 'nb_lignes_6_mois:integer', 'premiere_date_6_mois:date', 'premier_prix_6_mois:numeric',
  'prix_min_6_mois:numeric', 'prix_moyen_6_mois:numeric', 'variation_6_mois_pct:numeric'];
const COLS_DETAIL = ['article_vente_id:uuid', 'lien_id:uuid', 'article_reference_id:uuid', 'article_reference:text', 'unite_reference:text', 'quantite_vente_par_reference:numeric', 'ligne_id:uuid',
  'facture_id:uuid', 'date_prix:date', 'fournisseur_id:uuid', 'fournisseur:text', 'etablissement_id:uuid', 'nom_agence:text', 'article_fournisseur_id:uuid', 'reference_fournisseur:text',
  'designation_fournisseur:text', 'montant_ht:numeric', 'prix_unite_reference:numeric', 'quantite_unite_vente:numeric', 'prix_unite_vente:numeric'];
const RELATIONS = [...rel('articles_vente', COLS_ARTICLES), ...rel('familles_articles', COLS_FAMILLES), ...rel('factures', ['id:uuid', 'numero:text']),
  ...rel('articles_reference', COLS_REFERENCES), ...rel('articles_vente_references', COLS_LIENS), ...rel('v_prix_achat_article_vente', COLS_RESUME), ...rel('v_prix_achat_article_vente_lignes', COLS_DETAIL)];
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
function fausseBase({ familles = famillesDepart(), articles = [], relations = RELATIONS, erreur = () => null, horloge = () => '2026-11-28T10:05:00.456Z',
  references = [], liens = [], resumes = [], detail = [] } = {}) { // PR 5-2 : quatre relations de plus, vides par défaut ; le faux `pg` ne trie pas
  const journal = [];
  const liberes = [];
  const tables = { familles_articles: familles, articles_vente: articles, articles_reference: references, articles_vente_references: liens, v_prix_achat_article_vente: resumes, v_prix_achat_article_vente_lignes: detail };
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
    const like = /"(libelle|nom)"::text ilike \$(\d+)/.exec(where); // PR 5-2 : + "nom" (lister_references)
    if (like) {
      const motif = valeurs[Number(like[2]) - 1].replace(/^%|%$/g, '').replace(/\\(.)/g, '$1').toLowerCase();
      conds.push((l) => String(l[like[1]]).toLowerCase().includes(motif));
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
    // PR 5-2 : + articles internes (lus seulement), le lien (lu et écrit), les deux vues du prix réel (lues seulement).
    assert.deepEqual(LECTURES_DEVISBASE, ['articles_vente', 'familles_articles', 'articles_reference', 'articles_vente_references', 'v_prix_achat_article_vente', 'v_prix_achat_article_vente_lignes']);
    assert.deepEqual(ECRITURES_DEVISBASE, ['articles_vente', 'familles_articles', 'articles_vente_references']);
    assert.deepEqual(RPC_DEVISBASE, ['liste_unites_vente', 'normaliser_unite_vente']);
    assert.deepEqual(VOIES_DEVISBASE, ['navigateur', 'assistant']);
    assert.deepEqual(ACTIONS_DEVISBASE, ['lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart',
      'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens']); // PR 3b-1 : poser_familles_depart ajoutée à la fin ; PR 5-2 : les six actions du prix réel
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

// ———————————————————— PR 5-2 : prix d'achat réels (lien vers les articles internes des Achats, prix réel, alerte de hausse)

import {
  COLONNES_LIEN, COLONNES_REFERENCE, COLONNES_PRIX_REEL, COLONNES_PRIX_LIGNE, SEUIL_HAUSSE_PCT, alerteHausse, lireQuantite, RefusAnnule, DETAILS_P0001, CONTRAINTES_UNIQUES,
  CONTRAINTES_CHECK, CONTRAINTES_ETRANGERES, MESSAGE_REFERENCE_INTROUVABLE, MESSAGE_REFERENCE_INACTIVE, MESSAGE_LIEN_TEXTE, MESSAGE_LIEN_OUVRAGE, MESSAGE_LIEN_ARTICLE_DESACTIVE,
  MESSAGE_LIEN_DOUBLON, MESSAGE_LIEN_ABSENT, MESSAGE_ARTICLE_LIE, MESSAGES_QUANTITE, MESSAGE_ATTENDU, MESSAGES_CONFLIT,
} from '../functions/src/base/devis-base.js';

describe('S21 prix réels (PR 5-2)', () => {
  const R1 = uuid(21); // « Ciment 25 kg » (sac), actif
  const R2 = uuid(22); // « Béton 35 kg » (sac), actif
  const ROFF = uuid(23); // désactivé dans les Achats
  const RX = uuid(24); // inconnu (ou d'un autre espace : invisible)
  const AC = uuid(31); // « Ciment gris » au kg, fiche 100 €
  const AT = uuid(32); // ligne de texte
  const AO = uuid(33); // ouvrage
  const AD = uuid(34); // article désactivé
  const AP = uuid(35); // « Prise double » 100 €, sans lien
  const L1 = uuid(41);
  const L2 = uuid(42);
  const refDe = (id, nom, unite = 'sac', actif = true) => ({ id, nom, nom_normalise: nom.toLowerCase(), unite_reference: unite, actif, espace_id: ESPACE });
  const lienDe = (id, art, ref, q = 25, actif = true) => ({ id, article_vente_id: art, article_reference_id: ref, quantite_vente_par_reference: q, actif, modifie_le: T0, espace_id: ESPACE, par_ou: 'ecran' });
  const resumeDe = (art, champs = {}) => ({
    article_vente_id: art, libelle: 'Ciment gris', unite: 'kg', prix_achat_fiche: 100, nb_references: 1, nb_lignes: 2, dernier_prix: 115, derniere_date: '2026-11-12', dernier_fournisseur_id: uuid(90),
    dernier_fournisseur: 'Fournisseur A', derniere_facture_id: uuid(91), ecart_fiche_pct: 15, nb_lignes_6_mois: 2, premiere_date_6_mois: '2026-06-12', premier_prix_6_mois: 100, prix_min_6_mois: 100,
    prix_moyen_6_mois: 107.5, variation_6_mois_pct: 15, ...champs,
  });
  const detailDe = (art, n, champs = {}) => ({
    article_vente_id: art, lien_id: L1, article_reference_id: R1, article_reference: 'Ciment 25 kg', unite_reference: 'sac', quantite_vente_par_reference: 25, ligne_id: uuid(200 + n), facture_id: uuid(300 + n),
    date_prix: '2026-11-12', fournisseur_id: uuid(90), fournisseur: 'Fournisseur A', etablissement_id: uuid(92), nom_agence: 'Agence A', article_fournisseur_id: uuid(93), reference_fournisseur: 'REF-1',
    designation_fournisseur: 'Ciment 25 kg', montant_ht: 115, prix_unite_reference: 115, quantite_unite_vente: 25, prix_unite_vente: 4.6, ...champs,
  });
  const horlogeQuiAvance = () => { let n = 0; return () => new Date(Date.UTC(2026, 10, 28, 10, 5, 0, ++n)).toISOString(); };
  const articles = () => [
    articleDe(AC, { libelle: 'Ciment gris', unite: 'kg', prix_achat: 100, code: 'CIM', famille_id: F1 }),
    articleDe(AT, { libelle: 'Conditions', type: 'texte', unite: null, prix_achat: null, code: null, famille_id: F2 }),
    articleDe(AO, { libelle: 'Ouvrage', type: 'ouvrage', prix_achat: null, code: null, famille_id: FO }),
    articleDe(AD, { libelle: 'Vieux ciment', actif: false, code: null }),
    articleDe(AP, { libelle: 'Prise double', unite: 'u', prix_achat: 100, code: 'PR' }),
  ];
  const base = (o = {}) => fausseBase({ articles: articles(), references: [refDe(R1, 'Ciment 25 kg'), refDe(R2, 'Béton 35 kg'), refDe(ROFF, 'Ancien ciment', 'sac', false)], horloge: horlogeQuiAvance(), ...o });
  /** Le faux `pg`, avec une réponse imposée pour certaines requêtes (`rows` rendu tel quel ; null = la règle normale). */
  const intercepter = (b, f) => ({ ...b, ouvrir: async () => { const cx = await b.ouvrir(); return { ...cx, interroger: async (sql, v) => { const r = f(sql, v); if (r) { b.journal.push({ sql, valeurs: v }); return r; } return cx.interroger(sql, v); } }; } });
  const lignesInserees = (b) => b.journal.filter((j) => j.sql.startsWith('insert into public."articles_vente_references"')).map((j) => {
    const cols = /\((.*?)\) values/.exec(j.sql)[1].split(', ').map((c) => c.replace(/"/g, ''));
    return Object.fromEntries(cols.map((c, i) => [c, j.valeurs[i]]));
  });
  const majDe = (b, table) => b.journal.filter((j) => j.sql.startsWith(`update public."${table}"`));
  const lecturesDe = (b, table) => b.sqls().filter((x) => x.startsWith('select ') && x.includes(`from public."${table}"`));
  const IDS_INTERDITS = ['factureId', 'fournisseurId', 'etablissementId', 'ligneId', 'lienId', 'derniereFactureId', 'dernierFournisseurId', 'articleFournisseurId', 'facture_id', 'fournisseur_id', 'etablissement_id', 'ligne_id', 'lien_id'];
  const sansIdInterdit = (r) => { const t = JSON.stringify(r); for (const k of [...IDS_INTERDITS, ...COLONNES_JAMAIS_RENDUES]) assert.ok(!t.includes(`"${k}"`), k); };
  const lier = (attendu = T0, champs = {}) => ({ action: 'lier_reference', articleId: AC, referenceId: R1, attendu, ...champs });

  test('S21.1 (R1) listes fermées : articles_reference lue, jamais écrite ; 6 actions, aucune suppression ; lectures en « begin read only », écritures en « begin » ; n8n refusé avant la base', async () => {
    assert.ok(LECTURES_DEVISBASE.includes('articles_reference') && !ECRITURES_DEVISBASE.includes('articles_reference'));
    assert.ok(!ECRITURES_DEVISBASE.includes('v_prix_achat_article_vente') && !ECRITURES_DEVISBASE.includes('v_prix_achat_article_vente_lignes'));
    assert.deepEqual(COLONNES_LIEN, ['id', 'article_vente_id', 'article_reference_id', 'quantite_vente_par_reference', 'actif', 'modifie_le']);
    assert.deepEqual(COLONNES_REFERENCE, ['id', 'nom', 'unite_reference', 'actif']);
    assert.ok(!COLONNES_PRIX_REEL.includes('dernier_fournisseur_id') && !COLONNES_PRIX_REEL.includes('derniere_facture_id'));
    assert.deepEqual(COLONNES_PRIX_LIGNE, ['date_prix', 'ligne_id', 'fournisseur', 'nom_agence', 'article_reference', 'unite_reference', 'quantite_vente_par_reference', 'reference_fournisseur', 'designation_fournisseur', 'prix_unite_reference', 'prix_unite_vente']);
    for (const a of ['lister_references', 'lire_prix_reel', 'lister_liens']) assert.ok(ACTIONS_LECTURE.includes(a), a);
    for (const a of ['lier_reference', 'modifier_lien', 'delier_reference']) assert.ok(!ACTIONS_LECTURE.includes(a), a);
    assert.ok(!ACTIONS_DEVISBASE.some((a) => /suppr|delete|effac/.test(a)));
    for (const [demande, debut] of [[{ action: 'lister_references' }, 'begin read only'], [{ action: 'lire_prix_reel', id: AC }, 'begin read only'], [{ action: 'lister_liens' }, 'begin read only'],
      [lier(), 'begin'], [{ action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '2', attendu: T0 }, 'begin'], [{ action: 'delier_reference', articleId: AC, referenceId: R1, attendu: T0 }, 'begin']]) {
      const b = base({ liens: demande.action === 'lier_reference' ? [] : [lienDe(L1, AC, R1)] });
      const { executer } = service({ base: b });
      await executer(demande);
      assert.equal(b.sqls()[0], debut, demande.action);
      const n8n = service({ base: base() });
      await rejette(n8n.executer(demande, { voie: 'n8n', email: 'n8n' }), 'voie_refusee');
      assert.equal(n8n.base.journal.length, 0, demande.action);
    }
  });

  test('S21.2 (R2) lier : écrit exactement le lien ; quantité absente → 1, « 1,44 » → 1.44 ; ordre lire l\'article, liens, article interne, verrou, insertion, relecture ; forme de lire_prix_reel ; un signal', async () => {
    for (const [quantite, attendue] of [[undefined, 1], ['', 1], ['1,44', 1.44], ['25', 25], [25, 25]]) {
      const b = base();
      const { executer, signaux } = service({ base: b });
      const r = await executer(lier(T0, quantite === undefined ? {} : { quantite }));
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.deepEqual(lignesInserees(b), [{ article_vente_id: AC, article_reference_id: R1, quantite_vente_par_reference: attendue }]);
      assert.deepEqual(signaux.map((x) => [x.objet, x.apres]), [['articles', 'commit']]);
      assert.notEqual(r.article.modifieLe, T0, 'nouvel attendu');
      assert.deepEqual(Object.keys(r).sort(), ['article', 'liens', 'lignes', 'ok', 'resume']);
      assert.deepEqual(r.liens, [{ referenceId: R1, nom: 'Ciment 25 kg', uniteReference: 'sac', referenceActive: true, quantite: attendue, modifieLe: b.tables.articles_vente_references[0].modifie_le }]);
    }
    const b = base();
    await service({ base: b }).executer(lier());
    const travail = b.sqls().filter((x) => !/^(begin|commit|rollback|set local role|select set_config)/.test(x) && !x.includes('pg_catalog'));
    const etapes = travail.map((x) => `${x.split(' ')[0]} ${/public\."(\w+)"/.exec(x)?.[1]}`);
    assert.deepEqual(etapes.slice(0, 6), ['select articles_vente', 'select articles_vente_references', 'select articles_reference', 'update articles_vente', 'insert articles_vente_references', 'select articles_vente']);
    const verrou = majDe(b, 'articles_vente')[0];
    assert.match(verrou.sql, /^update public\."articles_vente" set "type" = \$1 where "id" = \$2 and "modifie_le" >= \$3 and "modifie_le" < \$4/);
    assert.deepEqual(verrou.valeurs.slice(0, 3), ['fourniture', AC, T0], 'mise à jour SANS changement (le type relu), avec la garde attendu');
  });

  test('S21.3 (R3) refus AVANT d\'écrire : quantité, article interne inconnu / invisible / désactivé, doublon, article texte / ouvrage / désactivé ; aucune écriture, aucun signal, le même attendu passe ensuite', async () => {
    const cas = [
      [{ quantite: 0 }, { quantite: MESSAGES_QUANTITE.positive }], [{ quantite: '-1' }, { quantite: MESSAGES_QUANTITE.positive }], [{ quantite: 'abc' }, { quantite: MESSAGES_QUANTITE.illisible }],
      [{ quantite: '1,1234567' }, { quantite: MESSAGES_QUANTITE.decimales }], [{ quantite: 1000001 }, { quantite: MESSAGES_QUANTITE.tropGrande }], [{ quantite: { x: 1 } }, { quantite: MESSAGES_QUANTITE.illisible }],
      [{ referenceId: RX }, { referenceId: MESSAGE_REFERENCE_INTROUVABLE }], [{ referenceId: ROFF }, { referenceId: MESSAGE_REFERENCE_INACTIVE }],
      [{ articleId: AT }, { general: MESSAGE_LIEN_TEXTE }], [{ articleId: AO }, { general: MESSAGE_LIEN_OUVRAGE }], [{ articleId: AD }, { general: MESSAGE_LIEN_ARTICLE_DESACTIVE }],
      [{ articleId: uuid(98) }, { general: 'Article introuvable.' }, 'introuvable'],
    ];
    for (const [champs, erreurs, code] of cas) {
      const b = base({ liens: [lienDe(L2, AC, R2)] });
      const { executer, signaux } = service({ base: b });
      const r = await executer(lier(T0, champs));
      assert.deepEqual(r, { ok: false, ...(code ? { code } : {}), erreurs }, JSON.stringify(champs));
      assert.equal(ecritures(b).length, 0, JSON.stringify(champs));
      assert.equal(signaux.length, 0);
      assert.equal(b.tables.articles_vente.find((a) => a.id === AC).modifie_le, T0, 'l\'article n\'a pas bougé');
      if (!code && !champs.articleId) assert.equal((await executer(lier(T0))).ok, true, `le même attendu passe après ${JSON.stringify(champs)}`);
    }
    // Doublon : le même couple déjà actif.
    const b = base({ liens: [lienDe(L1, AC, R1)] });
    assert.deepEqual(await service({ base: b }).executer(lier()), { ok: false, erreurs: { referenceId: MESSAGE_LIEN_DOUBLON } });
    assert.equal(ecritures(b).length, 0);
    // Contrôles de la demande, sans ouvrir la base.
    const s = service();
    assert.deepEqual(await s.executer(lier(T0, { articleId: 'pas-un-uuid' })), { ok: false, code: 'introuvable', erreurs: { general: 'Article introuvable.' } });
    assert.deepEqual(await s.executer(lier(T0, { referenceId: 'x' })), { ok: false, erreurs: { referenceId: MESSAGE_REFERENCE_INTROUVABLE } });
    assert.deepEqual(await s.executer(lier('hier')), { ok: false, erreurs: { attendu: MESSAGE_ATTENDU } });
    assert.deepEqual(await s.executer({ action: 'delier_reference', articleId: AC, referenceId: R1 }), { ok: false, erreurs: { attendu: MESSAGE_ATTENDU } });
    assert.deepEqual(await s.executer({ ...lier(), prix: 1 }), { ok: false, erreurs: { prix: 'Champ non modifiable.' } });
    assert.equal(s.base.journal.length, 0);
    assert.equal(MESSAGE_REFERENCE_INTROUVABLE, 'Article interne introuvable.');
  });

  test('S21.4 (R3) le filet de la base : erreurs levées APRÈS le verrou → rollback (jamais de commit après la mise à jour de l\'article), messages traduits', async () => {
    const leve = (props) => Object.assign(new Error('pg'), props);
    const cas = [
      [leve({ code: 'P0001', detail: 'lien_article_texte' }), { general: MESSAGE_LIEN_TEXTE }],
      [leve({ code: 'P0001', detail: 'lien_article_ouvrage' }), { general: MESSAGE_LIEN_OUVRAGE }],
      [leve({ code: 'P0001', detail: 'lien_reference_inactive' }), { referenceId: MESSAGE_REFERENCE_INACTIVE }],
      [leve({ code: '23505', constraint: 'articles_vente_references_unique' }), { referenceId: MESSAGE_LIEN_DOUBLON }],
      [leve({ code: '23503', constraint: 'articles_vente_references_reference_fk' }), { referenceId: 'Article interne introuvable.' }],
      [leve({ code: '23503', constraint: 'articles_vente_references_article_fk' }), { general: 'Article introuvable.' }],
      [leve({ code: '23514', constraint: 'articles_vente_references_quantite_check' }), { quantite: 'Valeur refusée : quantite.' }],
    ];
    for (const [e, erreurs] of cas) {
      const b = base({ erreur: (sql) => (sql.startsWith('insert into public."articles_vente_references"') ? e : null) });
      const { executer, signaux } = service({ base: b });
      assert.deepEqual(await executer(lier()), { ok: false, erreurs }, e.detail ?? e.constraint);
      const s = b.sqls();
      assert.equal(s.at(-1), 'rollback');
      assert.ok(!s.includes('commit'));
      assert.ok(s.some((x) => x.startsWith('update public."articles_vente"')), 'le verrou a été posé puis annulé');
      assert.equal(signaux.length, 0);
    }
    assert.deepEqual(DETAILS_P0001.lien_reference_inactive, ['referenceId', MESSAGE_REFERENCE_INACTIVE]);
    assert.equal(CONTRAINTES_UNIQUES.articles_vente_references_unique, 'referenceId');
    assert.equal(CONTRAINTES_CHECK.articles_vente_references_quantite_check, 'quantite');
    assert.deepEqual(CONTRAINTES_ETRANGERES.articles_vente_references_reference_fk, ['referenceId', 'Article interne introuvable.']);
  });

  test('S21.5 (R4) modifier_lien n\'écrit que la quantité ; delier_reference que actif = false (jamais archive_le ni suppression) ; lier de nouveau = ligne neuve ; lien absent → referenceId', async () => {
    const b = base({ liens: [lienDe(L1, AC, R1, 25)] });
    const { executer, signaux } = service({ base: b });
    const m = await executer({ action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '30', attendu: T0 });
    assert.equal(m.ok, true, JSON.stringify(m));
    const majLien = majDe(b, 'articles_vente_references');
    assert.equal(majLien.length, 1);
    assert.match(majLien[0].sql, /^update public\."articles_vente_references" set "quantite_vente_par_reference" = \$1 where "id" = \$2 and "modifie_le" >= \$3/);
    assert.deepEqual(majLien[0].valeurs.slice(0, 3), [30, L1, T0]);
    assert.equal(m.liens[0].quantite, 30);
    const d = await executer({ action: 'delier_reference', articleId: AC, referenceId: R1, attendu: m.article.modifieLe });
    assert.equal(d.ok, true, JSON.stringify(d));
    const majs = majDe(b, 'articles_vente_references');
    assert.match(majs[1].sql, /^update public\."articles_vente_references" set "actif" = \$1 where/);
    assert.equal(majs[1].valeurs[0], false);
    assert.ok(!b.sqls().some((x) => /archive_le|^delete/.test(x)));
    assert.deepEqual(d.liens, []);
    assert.equal(d.resume, null);
    const l = await executer(lier(d.article.modifieLe, { quantite: '25' }));
    assert.equal(l.ok, true, JSON.stringify(l));
    assert.equal(b.tables.articles_vente_references.length, 2, 'une ligne neuve, l\'ancienne reste retirée');
    assert.deepEqual(b.tables.articles_vente_references.map((x) => x.actif), [false, true]);
    assert.deepEqual(signaux.map((x) => x.objet), ['articles', 'articles', 'articles']);
    assert.deepEqual(await service({ base: base() }).executer({ action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '2', attendu: T0 }), { ok: false, erreurs: { referenceId: MESSAGE_LIEN_ABSENT } });
    assert.deepEqual(await service({ base: base() }).executer({ action: 'delier_reference', articleId: AC, referenceId: R1, attendu: T0 }), { ok: false, erreurs: { referenceId: MESSAGE_LIEN_ABSENT } });
    // On peut toujours retirer : délier passe pour une ligne de texte (lien d'avant) ; changer sa quantité, non.
    assert.equal((await service({ base: base({ liens: [lienDe(L1, AT, R1)] }) }).executer({ action: 'delier_reference', articleId: AT, referenceId: R1, attendu: T0 })).ok, true);
    assert.deepEqual((await service({ base: base({ liens: [lienDe(L1, AT, R1)] }) }).executer({ action: 'modifier_lien', articleId: AT, referenceId: R1, quantite: '2', attendu: T0 })).erreurs, { general: MESSAGE_LIEN_TEXTE });
    // Le lien a bougé entre la lecture et l'écriture (0 ligne) : RefusAnnule → conflit, transaction annulée.
    const bc = base({ liens: [lienDe(L1, AC, R1)] });
    const ic = intercepter(bc, (sql) => (sql.startsWith('update public."articles_vente_references"') ? { rows: [] } : null));
    const rc = await service({ base: ic }).executer({ action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '2', attendu: T0 });
    assert.deepEqual(rc, { ok: false, code: 'conflit', erreurs: { general: MESSAGES_CONFLIT.articles_vente.conflit } });
    assert.equal(bc.sqls().at(-1), 'rollback');
    assert.ok(new RefusAnnule({ ok: false }) instanceof Error);
  });

  test('S21.6 (R5) lire_prix_reel : forme, liens triés par nom, article interne désactivé signalé, 20 dernières lignes (SQL), arrondis au centime, aucun identifiant ; sans lien : resume null', async () => {
    const b = base({
      liens: [lienDe(L1, AC, R1, 25), lienDe(L2, AC, ROFF, 1)], resumes: [resumeDe(AC, { prix_moyen_6_mois: 107.505 })],
      detail: [detailDe(AC, 1, { prix_unite_vente: 18.3333, prix_unite_reference: 2.675 }), detailDe(AC, 2, { date_prix: '2026-06-12', prix_unite_vente: 4, prix_unite_reference: 100 })],
    });
    const r = await service({ base: b }).executer({ action: 'lire_prix_reel', id: AC });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.liens.map((l) => [l.nom, l.referenceActive, l.quantite]), [['Ancien ciment', false, 1], ['Ciment 25 kg', true, 25]]);
    assert.deepEqual(r.resume, {
      dernierPrix: 115, derniereDate: '2026-11-12', dernierFournisseur: 'Fournisseur A', ecartFichePct: 15, nbReferences: 1, nbLignes: 2, nbLignes6Mois: 2, premiereDate6Mois: '2026-06-12',
      premierPrix6Mois: 100, prixMin6Mois: 100, prixMoyen6Mois: 107.51, variation6MoisPct: 15, alerte: true,
    });
    assert.deepEqual(r.article.prixReel, { dernierPrix: 115, derniereDate: '2026-11-12', dernierFournisseur: 'Fournisseur A', ecartFichePct: 15, variation6MoisPct: 15, premierPrix6Mois: 100, premiereDate6Mois: '2026-06-12', nbReferences: 1, nbLignes: 2, alerte: true });
    assert.deepEqual(r.lignes[0], { datePrix: '2026-11-12', fournisseur: 'Fournisseur A', nomAgence: 'Agence A', articleInterne: 'Ciment 25 kg', uniteReference: 'sac', quantite: 25, referenceFournisseur: 'REF-1', designationFournisseur: 'Ciment 25 kg', prixUniteReference: 2.68, prixUniteVente: 18.33 });
    sansIdInterdit(r);
    const sqlDetail = b.journal.find((j) => j.sql.includes('from public."v_prix_achat_article_vente_lignes"'));
    assert.match(sqlDetail.sql, /order by "date_prix" desc, "ligne_id" desc limit/);
    assert.equal(sqlDetail.valeurs.at(-2), 20);
    // Sans lien : resume null, liens et lignes vides, aucune lecture des vues.
    const b2 = base();
    const r2 = await service({ base: b2 }).executer({ action: 'lire_prix_reel', id: AP });
    assert.deepEqual([r2.resume, r2.liens, r2.lignes, r2.article.prixReel], [null, [], [], null]);
    assert.equal(lecturesDe(b2, 'v_prix_achat_article_vente').length + lecturesDe(b2, 'v_prix_achat_article_vente_lignes').length, 0);
    assert.deepEqual(await service({ base: base() }).executer({ action: 'lire_prix_reel', id: uuid(97) }), { ok: false, code: 'introuvable', erreurs: { general: 'Article introuvable.' } });
    const s = service();
    assert.equal((await s.executer({ action: 'lire_prix_reel', id: 'x' })).code, 'introuvable');
    assert.equal(s.base.journal.length, 0);
  });

  test('S21.7 (R6) l\'alerte, calculée par le service : hausse de PLUS de 10 % en 6 mois ; jamais sur l\'écart avec la fiche', async () => {
    assert.equal(SEUIL_HAUSSE_PCT, 10);
    for (const [v, attendu] of [[15, true], [10.01, true], [10, false], [5, false], [-10, false], [null, false], [undefined, false], ['15.00', true]]) assert.equal(alerteHausse({ variation6MoisPct: v }), attendu, String(v));
    assert.equal(alerteHausse(null), false);
    for (const [champs, attendu] of [
      [{ variation_6_mois_pct: 15 }, true], [{ variation_6_mois_pct: 10 }, false], [{ variation_6_mois_pct: 5, dernier_prix: 105 }, false], [{ variation_6_mois_pct: -10, dernier_prix: 90 }, false],
      [{ variation_6_mois_pct: null, nb_lignes_6_mois: 1 }, false], [{ variation_6_mois_pct: null, nb_lignes: 0, dernier_prix: null, ecart_fiche_pct: null }, false],
      [{ variation_6_mois_pct: 0, ecart_fiche_pct: 50 }, false], [{ variation_6_mois_pct: 15, prix_achat_fiche: null, ecart_fiche_pct: null }, true],
    ]) {
      const r = await service({ base: base({ liens: [lienDe(L1, AC, R1)], resumes: [resumeDe(AC, champs)] }) }).executer({ action: 'lire_prix_reel', id: AC });
      assert.equal(r.resume.alerte, attendu, JSON.stringify(champs));
      assert.equal(r.article.prixReel.alerte, attendu);
    }
  });

  test('S21.8 (R7) lister_articles : prixReel par article (null sans lien, toujours null pour texte et ouvrage), UNE lecture de la vue par page ; page vide : aucune ; lire_article aussi ; creer / modifier / activer inchangés', async () => {
    const b = base({ liens: [lienDe(L1, AC, R1), lienDe(L2, AP, R2, 1)], resumes: [resumeDe(AC), resumeDe(AP, { libelle: 'Prise double', variation_6_mois_pct: 5 }), resumeDe(AT)] });
    const { executer } = service({ base: b });
    const r = await executer({ action: 'lister_articles', actif: 'tous' });
    const par = Object.fromEntries(r.articles.map((a) => [a.id, a.prixReel]));
    assert.equal(par[AC].alerte, true);
    assert.equal(par[AP].alerte, false);
    assert.equal(par[AT], null, 'texte : jamais de prix réel');
    assert.equal(par[AO], null);
    assert.equal(par[AD], null, 'sans lien');
    assert.equal(lecturesDe(b, 'v_prix_achat_article_vente').length, 1, 'une seule lecture de la vue pour toute la page');
    const lecture = b.journal.find((j) => j.sql.includes('from public."v_prix_achat_article_vente"'));
    assert.match(lecture.sql, /"article_vente_id" = any\(\$1\)/);
    assert.deepEqual([...lecture.valeurs[0]].sort(), [AC, AD, AP].sort(), 'ni texte ni ouvrage demandés');
    sansIdInterdit(r);
    const vide = fausseBase({ articles: [] });
    await service({ base: vide }).executer({ action: 'lister_articles' });
    assert.equal(lecturesDe(vide, 'v_prix_achat_article_vente').length, 0, 'page vide : pas de in.() vide');
    assert.equal((await executer({ action: 'lire_article', id: AC })).article.prixReel.dernierPrix, 115);
    assert.equal((await executer({ action: 'lire_article', id: AP })).article.prixReel.variation6MoisPct, 5);
    for (const demande of [
      { action: 'creer_article', article: { libelle: 'Sable', unite: 'kg', prixAchat: 1 } },
      { action: 'modifier_article', id: AP, patch: { libelle: 'Prise double blanche' }, attendu: T0 },
      { action: 'activer_article', id: AC, actif: false, attendu: T0 },
    ]) {
      const bb = base({ liens: [lienDe(L1, AC, R1)], resumes: [resumeDe(AC)] });
      const rr = await service({ base: bb }).executer(demande);
      assert.equal(rr.ok, true, JSON.stringify(rr));
      assert.ok(!('prixReel' in rr.article), demande.action);
      assert.equal(lecturesDe(bb, 'v_prix_achat_article_vente').length + lecturesDe(bb, 'articles_vente_references').length, 0, demande.action);
    }
  });

  test('S21.9 (R8) un article lié ne devient pas texte : refus sous Famille, rien n\'est écrit ; sans lien : accepté ; sans changement de type : aucune lecture des liens ; désactiver garde les liens', async () => {
    const b = base({ liens: [lienDe(L1, AC, R1), lienDe(L2, AC, R2)] });
    const r = await service({ base: b }).executer({ action: 'modifier_article', id: AC, patch: { familleId: F2 }, attendu: T0 });
    assert.deepEqual(r, { ok: false, erreurs: { familleId: MESSAGE_ARTICLE_LIE } });
    assert.equal(ecritures(b).length, 0);
    assert.deepEqual(b.tables.articles_vente_references.map((l) => l.actif), [true, true]);
    const sans = base();
    assert.equal((await service({ base: sans }).executer({ action: 'modifier_article', id: AP, patch: { familleId: F2 }, attendu: T0 })).ok, true);
    const meme = base({ liens: [lienDe(L1, AC, R1)] });
    assert.equal((await service({ base: meme }).executer({ action: 'modifier_article', id: AC, patch: { libelle: 'Ciment gris foncé', familleId: F1A }, attendu: T0 })).ok, true);
    assert.equal(lecturesDe(meme, 'articles_vente_references').length, 0, 'type inchangé (fourniture) : aucune lecture de plus');
    const des = base({ liens: [lienDe(L1, AC, R1)] });
    assert.equal((await service({ base: des }).executer({ action: 'activer_article', id: AC, actif: false, attendu: T0 })).ok, true);
    assert.equal(majDe(des, 'articles_vente_references').length, 0);
    assert.equal(des.tables.articles_vente_references[0].actif, true);
    assert.equal(MESSAGE_ARTICLE_LIE, 'Cet article est lié à des articles internes (prix d\'achat réels) : retire d\'abord ses liens.');
  });

  test('S21.10 (R9) attendu périmé → conflit, aucun lien écrit, aucun signal', async () => {
    const b = base();
    const { executer, signaux } = service({ base: b });
    const r = await executer(lier('2026-11-27T08:00:00.000Z'));
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.equal(lignesInserees(b).length, 0);
    assert.equal(signaux.length, 0);
  });

  test('S21.11 lister_references : actifs seulement, recherche sur le nom, limite 20 par défaut (1 à 50), tri nom ; aucun prix', async () => {
    const b = base();
    const { executer } = service({ base: b });
    const r = await executer({ action: 'lister_references', recherche: 'ciment' });
    assert.deepEqual(r, { ok: true, references: [{ id: R1, nom: 'Ciment 25 kg', uniteReference: 'sac', actif: true }] });
    const sql = b.journal.find((j) => j.sql.includes('from public."articles_reference"'));
    assert.match(sql.sql, /"actif" is true and "nom"::text ilike \$1 order by "nom_normalise" asc, "id" asc limit/);
    assert.equal(sql.valeurs.at(-2), 20);
    assert.equal((await executer({ action: 'lister_references' })).references.length, 2, 'le désactivé ne se propose pas');
    for (const limite of [0, 51, 1.5, '10']) assert.ok((await executer({ action: 'lister_references', limite })).erreurs.limite, String(limite));
    assert.ok((await executer({ action: 'lister_references', recherche: 'x'.repeat(201) })).erreurs.recherche);
    assert.deepEqual((await executer({ action: 'lister_references', prix: true })).erreurs, { prix: 'Champ non modifiable.' });
  });

  test('S21.12 lister_liens (export) : liens actifs avec article, code, article interne, unité, quantité, dernier prix ; aucun identifiant ; 3 lectures in.(…) par page ; page vide : aucune', async () => {
    const b = base({ liens: [lienDe(L1, AC, R1, 25), lienDe(L2, AP, R2, 1), lienDe(uuid(43), AC, R2, 35, false)], resumes: [resumeDe(AC, { dernier_prix: 4.6 })] });
    const { executer } = service({ base: b });
    const r = await executer({ action: 'lister_liens' });
    assert.equal(r.total, 2);
    assert.deepEqual(r.liens, [
      { article: 'Ciment gris', codeArticle: 'CIM', articleInterne: 'Ciment 25 kg', uniteReference: 'sac', quantite: 25, dernierPrix: 4.6, derniereDate: '2026-11-12' },
      { article: 'Prise double', codeArticle: 'PR', articleInterne: 'Béton 35 kg', uniteReference: 'sac', quantite: 1, dernierPrix: null, derniereDate: null },
    ]);
    sansIdInterdit(r);
    assert.ok(!JSON.stringify(r).includes(AC) && !JSON.stringify(r).includes(R1));
    for (const t of ['articles_vente', 'articles_reference', 'v_prix_achat_article_vente']) assert.equal(lecturesDe(b, t).length, 1, t);
    const vide = base();
    assert.deepEqual(await service({ base: vide }).executer({ action: 'lister_liens' }), { ok: true, liens: [], total: 0 });
    assert.equal(lecturesDe(vide, 'articles_reference').length, 0);
    for (const limite of [0, 501]) assert.ok((await executer({ action: 'lister_liens', limite })).erreurs.limite);
  });

  test('S21.13 quantité : lecture française, bornes de 016, valeur exacte (pas d\'arrondi)', () => {
    assert.deepEqual(lireQuantite('1,44'), { valeur: 1.44 });
    assert.deepEqual(lireQuantite('25'), { valeur: 25 });
    assert.deepEqual(lireQuantite('0,000001'), { valeur: 0.000001 });
    assert.deepEqual(lireQuantite('1000000'), { valeur: 1000000 });
    assert.deepEqual(lireQuantite('', { defaut: 1 }), { valeur: 1 });
    assert.deepEqual(lireQuantite(''), { erreur: MESSAGES_QUANTITE.illisible });
    assert.deepEqual(lireQuantite(true), { erreur: MESSAGES_QUANTITE.illisible });
  });
});
