// Devis 0.2.0, PR 2 (28/11/2026) : le service du catalogue de vente dans la base (functions/src/base/devis-base.js) et la fonction appelable devisBase
// (functions/src/devisbase-appel.js, branchée dans functions/src/index.js), avec un faux `pg` (petite base en mémoire), une fausse requête et un faux signal.
// Le même service est joué contre un vrai PostgreSQL 17 par outils/base/tester-devisbase.mjs (S17, lancé à part).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  creerDevisBase, ErreurDevisBase, LECTURES_DEVISBASE, ECRITURES_DEVISBASE, RPC_DEVISBASE, ACTIONS_DEVISBASE, VOIES_DEVISBASE, COLONNES_ARTICLE, COLONNES_FAMILLE,
  COLONNES_JAMAIS_RENDUES, CHAMPS_ARTICLE_ECRIVABLES, CHAMPS_FAMILLE_ECRIVABLES, lecteurDevisBase, MESSAGE_PAS_INSTALLE, borneAttendu,
  MESSAGE_DEPART_DEJA, MESSAGE_DEPART_NON_VIDE, ACTIONS_LECTURE, prixDeVente, reglagesMargeDe, margeEffective,
  COLONNES_COMPOSANT, calculerPrixCompose, articleRendu, MESSAGE_PAS_COMPOSE, MESSAGE_COMPOSE_DESACTIVE, MESSAGE_COMPOSANT_ABSENT, MESSAGE_QUANTITE_TROP_GRANDE,
  MESSAGE_PLAFOND_COMPOSANTS, MESSAGE_COMPOSE_RESTE, messageComposantDevientCompose, messageComposantDevientTexte, messageDoublon,
  ACTIONS_COMPOSITION, MESSAGE_COMPOSE_ECRAN, // RefusAnnule, DETAILS_P0001 et CONTRAINTES_* : importés plus bas (PR 5-2)
  CLES_DEMANDE, SQL_TRGM_PRESENT, SQL_SEUIL_TRGM, SQL_RECHERCHE_TRGM, SQL_RECHERCHE_MOTS, SEUIL_RESSEMBLANCE, LOT_PRETRI, LIMITE_RECHERCHE_ARTICLES, motifMot, motsRecherche,
  VOIES_ASSISTANT, estVoieAssistant, MESSAGE_ACCES_REFUSE, ACTIONS_ASSISTANT,
  TABLES_JOURNAL_CATALOGUE, COLONNES_JOURNAL, CLES_JOURNAL_PAR_TABLE, LIMITE_JOURNAL, MESSAGE_JOURNAL_INTROUVABLE, MESSAGE_RESTAURER_TABLE, MESSAGE_RESTAURER_CREATION,
  MESSAGE_RESTAURER_SANS_AVANT, MESSAGE_RESTAURER_DEJA, MESSAGE_RESTAURER_CONFLIT, MESSAGE_RESTAURER_PRIX_FORCE, etatPourRestaurer, ligneJournalRendue,
} from '../functions/src/base/devis-base.js';
import { creerAppelDevisBase, devisBaseAllume, ligneDeJournalDevisBase, MESSAGE_ETEINT } from '../functions/src/devisbase-appel.js';
import { validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { MODULES_DECLARES } from '../functions/partage/registre.js';
import { FAMILLES_PAR_DEFAUT, typeDeFamille } from '../functions/partage/devis-familles.js';
import { calculerOuvrage, erreursOuvrage } from '../functions/partage/devis-ouvrages.js';
import { depuisBase, versBase } from '../js/modules/devisbase/types-base.js';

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
const COLS_COMPOSANTS = ['id:uuid', 'article_compose_id:uuid', 'composant_id:uuid', 'quantite:numeric', 'ordre:integer', 'actif:boolean', ...SOCLE]; // PR 3c-2 (015)
// Limite 9 : le journal (001_socle.sql + colonnes du socle), lu seulement.
const COLS_JOURNAL = ['id:bigint', 'table_nom:text', 'enregistrement_id:uuid', 'action:text', 'qui:text', 'qui_id:uuid', 'quand:timestamp with time zone', 'avant:jsonb', 'apres:jsonb', ...SOCLE];
const RELATIONS = [...rel('journal_modifications', COLS_JOURNAL), ...rel('articles_vente', COLS_ARTICLES), ...rel('familles_articles', COLS_FAMILLES), ...rel('articles_vente_composants', COLS_COMPOSANTS), ...rel('factures', ['id:uuid', 'numero:text']),
  ...rel('articles_reference', COLS_REFERENCES), ...rel('articles_vente_references', COLS_LIENS), ...rel('v_prix_achat_article_vente', COLS_RESUME), ...rel('v_prix_achat_article_vente_lignes', COLS_DETAIL)];
const FONCTIONS = [
  { nom: 'liste_unites_vente', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] },
  { nom: 'normaliser_unite_vente', ensemble: false, composite: false, vide: false, noms: ['t'], modes: [], types: ['text'] },
];
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot', 'forfait', 'h', 'jour', 'ens', 'paquet', 'carton', 'plaque', 'planche', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot', 'tube', 'paire', 'kit', 'semaine', 'mois'];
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
const famillesDepart = () => [familleDe(F1, 'Fournitures', null, 'type01'), familleDe(F1A, 'Carrelage', F1), familleDe(F2, 'Textes', null, 'texte'), familleDe(F3, 'Ancienne', null, 'type05', false), familleDe(FO, 'Ouvrages', null, 'compose')];
const articleDe = (id, champs = {}) => ({
  id, libelle: 'Carrelage 60x60', unite: 'm2', prix_achat: 12.5, code: 'CAR60', taux_tva: 20, type: 'type01', prix_vente_force: null, marge: null, reference: null, marque: null,
  famille_id: F1A, url_source: null, actif: true, cree_le: T0, modifie_le: T0, espace_id: ESPACE, cree_par: EMAIL, par_ou: 'ecran', ...champs,
});

/** Faux `pg` : une petite base en mémoire qui comprend le SQL fabriqué par porte-requetes.js. `erreur(sql)` : lève une erreur choisie. */
/** Recherche approchée simulée (PR 4) : les articles actifs, filtrés par familles () et type (), limités () ; ressemblance 0.5, pas de code exact. Le vrai classement : M13. */
const rechercheParDefaut = (sql, valeurs, tables) => tables.articles_vente
  .filter((l) => l.actif && (valeurs[1] === null || valeurs[1].includes(l.famille_id)) && (valeurs[2] === null || l.type === valeurs[2]))
  .slice(0, valeurs[3])
  .map((l) => ({ ...Object.fromEntries(COLONNES_ARTICLE.map((c) => [c, l[c] ?? null])), ressemblance: 0.5, code_exact: false }));
function fausseBase({ familles = famillesDepart(), articles = [], composants = [], relations = RELATIONS, erreur = () => null, horloge = () => '2026-11-28T10:05:00.456Z', trgm = true, recherche = rechercheParDefaut,
  references = [], liens = [], resumes = [], detail = [], lignesJournal = [] } = {}) { // limite 9 : lignesJournal (déjà triées du plus récent au plus ancien) // PR 5-2 : quatre relations de plus, vides par défaut ; le faux `pg` ne trie pas
  const journal = [];
  const liberes = [];
  const tables = { familles_articles: familles, articles_vente: articles, articles_vente_composants: composants, articles_reference: references, articles_vente_references: liens, v_prix_achat_article_vente: resumes, v_prix_achat_article_vente_lignes: detail, journal_modifications: lignesJournal };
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
      if (/^(begin|commit|rollback|set local role|set constraints)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      const e = erreur(sql, valeurs);
      if (e) throw e;
      // Les trois requêtes constantes de la recherche approchée (PR 4), reconnues par égalité de texte avec les constantes exportées.
      if (sql === SQL_TRGM_PRESENT) return { rows: [{ present: trgm }] };
      if (sql === SQL_SEUIL_TRGM) return { rows: [{ set_config: valeurs[0] }] };
      if (sql === SQL_RECHERCHE_TRGM || sql === SQL_RECHERCHE_MOTS) return { rows: recherche(sql, valeurs, tables) };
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
function service({ base = fausseBase(), config = async () => CONFIG, signaler, delaiSignalMs, estCompteAutorise = async () => true, lireReglagesMarge } = {}) {
  const evenements = [];
  const signaux = [];
  const s = creerDevisBase({
    lireConfiguration: config, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e), delaiSignalMs, estCompteAutorise, // PR 4 : voies d'assistant fermées sans lui
    ...(lireReglagesMarge ? { lireReglagesMarge } : {}), // A50-E1 : réglages de marge de l'espace (absent : 20 % en majoration)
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
  // Source des données du Devis (30/11/2026, PR 2) : elle arrive dans le réglage lui-même (`{ etat, brut, source }`, une seule lecture de la fiche).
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

// Source des données du Devis (30/11/2026) : la porte accepte aussi le module « devis » quand l'espace est en mode SQL (devisSurSql). Fermé par défaut.
// PR 2 : modules et source viennent d'UNE seule lecture (`lireReglage` → { etat, brut, source }) ; les compteurs de la source sont devenus des compteurs de `lireReglage`.
describe('SD porte devisBase : module devis en mode SQL', () => {
  const CLIENT = 'client@exemple.fr';
  const REGLAGE_SQL = { etat: 'present', brut: ['devis'], source: 'sql' };
  /** Base qui compte ses ouvertures, et lecteur du réglage qui compte ses appels. */
  function compteurs(reglage = async () => REGLAGE_SQL) {
    const base = fausseBase();
    const etat = { ouvertures: 0, lectures: 0 };
    const compte = { ...base, ouvrir: async (...x) => { etat.ouvertures += 1; return base.ouvrir(...x); } };
    const lireReglage = async () => { etat.lectures += 1; return reglage(); };
    return { base: compte, etat, lireReglage, brute: base };
  }
  const eteint = (e) => { assert.equal(e.code, 'permission-denied'); assert.equal(e.message, MESSAGE_ETEINT); return true; };

  test('SD6 titulaire, mentions justes, réglage [devis] + source sql → l\'appel atteint le service', async () => {
    const c = compteurs();
    const a = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
    const r = await a.appel(requete(MENTIONS, { action: 'lister_familles' }));
    assert.equal(r.ok, true);
    assert.equal(c.etat.lectures, 1);
    assert.equal(c.etat.ouvertures, 1);
  });

  test('SD7 autre compte de la maison (un client), mêmes mentions, même réglage → accepté de la même façon', async () => {
    const c = compteurs();
    const a = appelDe({ base: c.base, allume: devisBaseAllume, comptes: [EMAIL, CLIENT], lireReglage: c.lireReglage });
    const r = await a.appel(requete({ ...MENTIONS, email: CLIENT }, { action: 'lister_familles' }));
    assert.equal(r.ok, true);
    assert.equal(r.familles.length, 5);
    assert.equal(c.etat.lectures, 1);
  });

  test('SD8 mode SQL : compte hors liste, e-mail non vérifié, pas de connexion → refus, base jamais ouverte, réglage jamais lu', async () => {
    const cas = [
      [{ ...MENTIONS, email: 'intrus@exemple.fr' }, 'permission-denied'],
      [{ ...MENTIONS, email_verified: false }, 'permission-denied'],
      [null, 'unauthenticated'],
    ];
    for (const [jeton, code] of cas) {
      const c = compteurs();
      const a = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
      await assert.rejects(a.appel(requete(jeton, { action: 'lister_familles' })), codeHttps(code));
      assert.equal(c.etat.ouvertures, 0);
      assert.equal(c.etat.lectures, 0);
    }
  });

  test('SD9 mode SQL : jeton sans les mentions (role absent ou faux, espace_base d\'un autre espace, cas d\'un jeton de bot) → permission-denied, base jamais ouverte', async () => {
    for (const t of [{ email: EMAIL, email_verified: true }, { ...MENTIONS, role: undefined }, { ...MENTIONS, role: 'anon' }, { ...MENTIONS, espace_base: 'autre-espace' }]) {
      const c = compteurs();
      const a = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
      await assert.rejects(a.appel(requete(t, { action: 'lister_familles' })), codeHttps('permission-denied'));
      assert.equal(c.etat.ouvertures, 0);
      assert.equal(c.etat.lectures, 1);
    }
  });

  test('SD10 mode SQL, assistant : le service reçoit toujours la voie navigateur ; une clé voie dans la demande est refusée et rien n\'est écrit', async () => {
    const c = compteurs();
    const sv = service({ base: c.base });
    const voies = [];
    const espion = { executer: (appelant, demande) => { voies.push(appelant.voie); return sv.s.executer(appelant, demande); } };
    const appel = creerAppelDevisBase({ service: espion, lireReglage: c.lireReglage, comptes: [EMAIL], allume: devisBaseAllume });
    for (const voie of ['assistant', 'n8n']) {
      const r = await appel(requete(MENTIONS, { action: 'creer_article', voie, article: { libelle: 'Essai', prixAchat: 100 } }));
      assert.equal(r.ok, false);
      assert.deepEqual(r.erreurs, { voie: 'Champ non modifiable.' });
    }
    assert.deepEqual(voies, ['navigateur', 'navigateur']);
    assert.equal(ecritures(c.brute).length, 0);
    assert.equal(c.etat.lectures, 2, 'une lecture du réglage par appel');
  });

  test('SD11 mode Firebase (source absente, null, firebase, SQL, « sql » avec espace, true) → refus MESSAGE_ETEINT, journal module_eteint, base jamais ouverte', async () => {
    const reglages = [
      { etat: 'present', brut: ['devis'] }, { etat: 'present', brut: ['devis'], source: undefined }, { etat: 'present', brut: ['devis'], source: null },
      { etat: 'present', brut: ['devis'], source: 'firebase' }, { etat: 'present', brut: ['devis'], source: 'SQL' }, { etat: 'present', brut: ['devis'], source: ' sql' },
      { etat: 'present', brut: ['devis'], source: true },
    ];
    for (const reglage of reglages) {
      const c = compteurs(async () => reglage);
      const a = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
      await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), eteint);
      assert.deepEqual(a.journal.map(({ statut, code }) => ({ statut, code })), [{ statut: 'refus', code: 'module_eteint' }], JSON.stringify(reglage));
      assert.equal(c.etat.ouvertures, 0);
    }
  });

  test('SD12 réglage absent (CRM de Jérôme), indisponible ou en panne, même avec une source sql → refus MESSAGE_ETEINT, journal module_eteint, réglage lu une fois', async () => {
    const lecteurs = [async () => ({ etat: 'absent', source: 'sql' }), async () => ({ etat: 'indisponible', source: 'sql' }), async () => { throw new Error('fiche illisible'); }];
    for (const lecteur of lecteurs) {
      const c = compteurs(lecteur);
      const a = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
      await assert.rejects(a.appel(requete(MENTIONS, { action: 'lister_familles' })), eteint);
      assert.deepEqual(a.journal.map(({ statut, code }) => ({ statut, code })), [{ statut: 'refus', code: 'module_eteint' }]);
      assert.equal(c.etat.lectures, 1);
      assert.equal(c.etat.ouvertures, 0);
    }
  });

  test('SD13 non-régression : devisbase allumé → accepté comme avant ; une lireSource donnée par erreur n\'est jamais appelée ; source firebase ou sql ne change rien', async () => {
    const sans = appelDe({ allume: () => true });
    assert.equal((await sans.appel(requete(MENTIONS, { action: 'lister_familles' }))).ok, true);
    // Une fonction `lireSource` donnée par erreur (le paramètre n'existe plus) avec un réglage [devisbase] : jamais appelée.
    let sources = 0;
    const lireSource = async () => { sources += 1; return { etat: 'present', brut: 'sql' }; };
    const sv = service();
    const avec = creerAppelDevisBase({ service: sv.s, lireReglage: async () => ({ etat: 'present', brut: ['devisbase'] }), lireSource, comptes: [EMAIL], allume: () => true });
    assert.equal((await avec(requete(MENTIONS, { action: 'lister_familles' }))).ok, true);
    assert.equal(sources, 0);
    // Avec le vrai test du module et le réglage [devisbase] (allumé seulement si le registre le déclare, S1.4) ; la source (firebase ou sql) n'y change rien.
    assert.equal(devisBaseAllume({ etat: 'present', brut: ['devisbase'] }), true, 'devisbase est déclaré dans le registre');
    for (const reglage of [{ etat: 'present', brut: ['devisbase'] }, { etat: 'present', brut: ['devisbase'], source: 'firebase' }, { etat: 'present', brut: ['devisbase'], source: 'sql' }]) {
      const c = compteurs(async () => reglage);
      const vrai = appelDe({ base: c.base, allume: devisBaseAllume, lireReglage: c.lireReglage });
      assert.equal((await vrai.appel(requete(MENTIONS, { action: 'lister_familles' }))).ok, true, JSON.stringify(reglage));
      assert.equal(c.etat.lectures, 1);
    }
  });

  test('SM13 porte : un appel accepté = une lecture du réglage ; un compte refusé = zéro ; une lireSource donnée par erreur avec [devis] sans source n\'est jamais appelée et l\'appel est refusé', async () => {
    const ok = compteurs();
    assert.equal((await appelDe({ base: ok.base, allume: devisBaseAllume, lireReglage: ok.lireReglage }).appel(requete(MENTIONS, { action: 'lister_familles' }))).ok, true);
    assert.equal(ok.etat.lectures, 1);
    const refuse = compteurs();
    await assert.rejects(appelDe({ base: refuse.base, allume: devisBaseAllume, lireReglage: refuse.lireReglage }).appel(requete({ ...MENTIONS, email: 'intrus@exemple.fr' }, { action: 'lister_familles' })), codeHttps('permission-denied'));
    assert.equal(refuse.etat.lectures, 0);
    let sources = 0;
    const lireSource = async () => { sources += 1; return { etat: 'present', brut: 'sql' }; };
    const c = compteurs(async () => ({ etat: 'present', brut: ['devis'] }));
    const sv = service({ base: c.base });
    const appel = creerAppelDevisBase({ service: sv.s, lireReglage: c.lireReglage, lireSource, comptes: [EMAIL], allume: devisBaseAllume });
    await assert.rejects(appel(requete(MENTIONS, { action: 'lister_familles' })), eteint);
    assert.equal(sources, 0);
    assert.equal(c.etat.lectures, 1);
    assert.equal(c.etat.ouvertures, 0);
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
    await rejette(executer({ action: 'creer_famille', nom: 'Peinture', type: 'type01' }), 'base');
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
    assert.deepEqual(LECTURES_DEVISBASE, ['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_reference', 'articles_vente_references', 'v_prix_achat_article_vente', 'v_prix_achat_article_vente_lignes', 'journal_modifications']); // PR 3c-2 : articles_vente_composants ; limite 9 : le journal, lu seulement
    assert.deepEqual(ECRITURES_DEVISBASE, ['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references']);
    assert.deepEqual(RPC_DEVISBASE, ['liste_unites_vente', 'normaliser_unite_vente']);
    assert.deepEqual(VOIES_DEVISBASE, ['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']); // PR 4 : deux voies d'assistant nommées
    assert.deepEqual(ACTIONS_DEVISBASE, ['lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart', 'rechercher_articles', 'interpreter_phrase',
      'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens',
      'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant', 'lire_journal_catalogue', 'restaurer_article']); // PR 3b-1 : poser_familles_depart ; PR 4 : les deux recherches ; PR 5-2 : les six actions du prix réel ; PR 3c-2 : les quatre des ouvrages ; limite 9 : le journal et la restauration, à la fin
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
    for (const t of ['factures', 'tickets_n8n', 'favoris_os']) await rejette(lire(t, { colonnes: ['id'], tri: ['id'] }), 'demande_invalide'); // limite 9 : journal_modifications est LU (jamais écrit : 9-11)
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
      assert.equal(r.article.type, 'type01', 'type déduit de la famille (colonne type du parent)');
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
  test('S8.1 type hors des 7 valeurs refusé ; ouvrage ACCEPTÉ depuis la PR 3c-2 (donné ou déduit de la famille), sans prix d\'achat', async () => {
    let r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, type: 'magie' } });
    assert.ok(r.erreurs.type);
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', type: 'compose' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'compose');
    const { base, executer } = service();
    r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', familleId: FO } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'compose');
    assert.equal(ecritures(base).length, 1);
  });
  test('S8.2 type déduit de la colonne type de la famille de premier niveau (uuid) ; type contraire à la famille refusé', async () => {
    let r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1A } });
    assert.equal(r.article.type, 'type01');
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1, type: 'type02' } });
    assert.match(r.erreurs.type, /ne va pas avec la famille/);
    r = await service().executer({ action: 'creer_article', article: { libelle: 'x', unite: 'h', prixAchat: 1, type: 'type02' } });
    assert.equal(r.article.type, 'type02', 'sans famille, le type donné reste');
  });
  test('S8.3 modifier : changer de famille réécrit le type ; vider le type d\'un article rangé dans une famille typée est refusé', async () => {
    const { executer } = service({ base: fausseBase({ articles: [articleDe(A1)], familles: [...famillesDepart(), familleDe(uuid(6), 'Main d’œuvre', null, 'type02')] }) });
    let r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { type: '' } });
    assert.match(r.erreurs.type, /se déduit de la famille/);
    r = await executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { familleId: uuid(6) } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'type02');
  });
  test('A6 (PR 7a) le service parle en CODES : chaque code est accepté et rendu tel quel ; un ancien type (« fourniture », « ouvrage »…) est refusé avec la phrase habituelle, rien n\'est écrit', async () => {
    for (const code of ['type01', 'type02', 'type03', 'type04', 'type05']) {
      const r = await service().executer({ action: 'creer_article', article: { libelle: `x ${code}`, unite: 'u', prixAchat: 1, type: code } });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.article.type, code);
    }
    const texte = await service().executer({ action: 'creer_article', article: { libelle: 'Note', type: 'texte' } });
    assert.equal(texte.article.type, 'texte');
    for (const ancien of ['fourniture', 'main_oeuvre', 'ouvrage', 'sous_traitance', 'materiel', 'divers']) {
      const { base, executer } = service();
      const r = await executer({ action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, type: ancien } });
      assert.deepEqual(r, { ok: false, erreurs: { type: `Le type « ${ancien} » n’existe pas. Choisis parmi : Fourniture, Main d’œuvre, Ouvrage, Sous-traitance, Matériel, Divers, Texte.` } });
      assert.equal(ecritures(base).length, 0, ancien);
      const m = await service({ base: fausseBase({ articles: [articleDe(A1)], familles: famillesDepart() }) }).executer({ action: 'modifier_article', id: A1, attendu: T0, patch: { type: ancien } });
      assert.match(m.erreurs.type, /n’existe pas/, ancien);
      const f = await service().executer({ action: 'creer_famille', nom: `Famille ${ancien}`, type: ancien });
      assert.match(f.erreurs.type, /n'existe pas\. Choisis parmi : type01, type02, compose, type03, type04, type05, texte\./, ancien);
      const c = await service().executer({ action: 'rechercher_articles', texte: 'prise', type: ancien });
      assert.match(c.erreurs.type, /n'existe pas/, ancien);
    }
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
    const { executer } = service({ base: fausseBase({ familles: [familleDe(F1, 'Fournitures', null, 'type01'), familleDe(F3, 'Ancienne', null, null, false)] }) });
    const r = await executer({ action: 'activer_famille', id: F1, actif: false, attendu: T0 });
    assert.deepEqual(r.erreurs, { general: 'Il en faut au moins une.' });
    assert.ok((await executer({ action: 'activer_famille', id: F1, actif: 'non', attendu: T0 })).erreurs.actif);
  });
});

describe('S13 familles', () => {
  test('S13.1 premier niveau avec type ; deuxième niveau sans type ; type au 2e niveau refusé', async () => {
    const { executer, signaux } = service();
    let r = await executer({ action: 'creer_famille', nom: 'Peinture', type: 'type01' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual({ nom: r.famille.nom, parentId: r.famille.parentId, type: r.famille.type }, { nom: 'Peinture', parentId: null, type: 'type01' });
    r = await executer({ action: 'creer_famille', nom: 'Faïence', parentId: F1 });
    assert.equal(r.famille.parentId, F1);
    assert.equal(r.famille.type, null);
    r = await executer({ action: 'creer_famille', nom: 'Bois', parentId: F1, type: 'type01' });
    assert.match(r.erreurs.type, /premier niveau/);
    r = await executer({ action: 'creer_famille', nom: 'Bois', type: 'magie' });
    assert.ok(r.erreurs.type);
    r = await executer({ action: 'creer_famille', nom: 'Ouvrages bis', type: 'compose' });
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
    // 22/12/2026 : un sigle se trouve avec ou sans ses points, par la liste exacte des libellés (base/filtre-texte.js).
    const sigles = service({ base: fausseBase({ articles: [articleDe(A1, { libelle: 'Colle X.Y.Z. grise, "sac"', code: null }), articleDe(uuid(12), { libelle: 'Colle XYZ', code: null }), articleDe(uuid(13), { libelle: 'Sable', code: null })] }) });
    for (const recherche of ['xyz', 'X.Y.Z.', 'colle x. y. z.']) assert.deepEqual((await sigles.executer({ action: 'lister_articles', recherche })).articles.map((x) => x.id).sort(), [A1, uuid(12)].sort(), recherche);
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
    await executer({ action: 'creer_famille', nom: 'Neuve', type: 'type05' });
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
      const r = await s.executer({ action: 'creer_famille', nom: 'Neuve', type: 'type05' });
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
    assert.match(index, /export const devisBase = onCallProduction\(OPTIONS_DEVIS, /);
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
    for (const l of premiers) { assert.equal(l.parent_id, null); assert.equal(l.type, versBase(typeDeFamille(FAMILLES_PAR_DEFAUT, l.cle_depart))); assert.ok(l.type); }
    assert.deepEqual(premiers.map((l) => l.type), ['type01', 'type02', 'compose', 'type03', 'type04', 'texte', 'type05']);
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
    for (const familles of [famillesDepart(), [familleDe(F3, 'Ancienne', null, 'type05', false)]]) {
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
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, type: 'type01' }), { prixVente: 120, margeAppliquee: 20 });
    assert.deepEqual(prixDeVente({ prix_achat: '100.00', marge: '50.00', type: 'type01' }), { prixVente: 150, margeAppliquee: 50 });
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: 20, prix_vente_force: 99.9 }), { prixVente: 99.9, margeAppliquee: null });
    assert.deepEqual(prixDeVente({ prix_achat: null, type: 'texte' }), { prixVente: null, margeAppliquee: null });
    assert.deepEqual(prixDeVente({ prix_achat: null, type: 'type01' }), { prixVente: null, margeAppliquee: null });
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

// ———————————————————— A50-E1 (29/11/2026) : le prix de vente suit les réglages de marge de l'espace, comme Devis 0.1.0

describe('A50-E1 le prix de vente suit le réglage de marge (mode de calcul et marge par défaut), comme Devis 0.1.0', () => {
  const MAJ25 = { marge: 25, modeMarge: 'majoration' };
  const COMPTA25 = { marge: 25, modeMarge: 'marge_vente' };
  test('A50-E1.1 prixDeVente : 100 € marge vide → 125 € en majoration à 25 %, 133,33 € en calcul comptable à 25 % ; sans réglages 120 € ; marge propre de l\'article gardée, mode réglé appliqué', () => {
    const ligne = { prix_achat: 100, marge: null, type: 'type01' };
    assert.deepEqual(prixDeVente(ligne, MAJ25), { prixVente: 125, margeAppliquee: 25 });
    assert.deepEqual(prixDeVente(ligne, COMPTA25), { prixVente: 133.33, margeAppliquee: 25 });
    assert.deepEqual(prixDeVente(ligne, null), { prixVente: 120, margeAppliquee: 20 });
    assert.deepEqual(prixDeVente(ligne), { prixVente: 120, margeAppliquee: 20 });
    // Marge propre de l'article (20 %) : la marge par défaut ne s'applique pas, le mode réglé si (comme prixVenteArticle de 0.1.0).
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: 20, type: 'type01' }, COMPTA25), { prixVente: 125, margeAppliquee: 20 });
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: 20, type: 'type01' }, MAJ25), { prixVente: 120, margeAppliquee: 20 });
    // Prix forcé : il gagne toujours.
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, prix_vente_force: 99.9 }, COMPTA25), { prixVente: 99.9, margeAppliquee: null });
    // Mode réglé seul (marge par défaut non réglée) : 20 % en calcul comptable → 125 €.
    assert.deepEqual(prixDeVente(ligne, { modeMarge: 'marge_vente' }), { prixVente: 125, margeAppliquee: 20 });
  });
  test('A50-E1.2 reglagesMargeDe garde seulement marge et modeMarge ; document absent → null ; valeurs mal formées → défauts ; margeEffective remplit les défauts', () => {
    assert.deepEqual(reglagesMargeDe({ id: 'reglages', marge: 25, modeMarge: 'marge_vente', motOuvrage: 'lot', tauxTva: 10 }), COMPTA25);
    assert.equal(reglagesMargeDe(null), null);
    assert.deepEqual(reglagesMargeDe({ marge: '25', modeMarge: '' }), { marge: 20, modeMarge: 'majoration' });
    assert.deepEqual(reglagesMargeDe({ marge: 30 }), { marge: 30, modeMarge: 'majoration' });
    assert.deepEqual(margeEffective(null), { marge: 20, modeMarge: 'majoration' });
    assert.deepEqual(margeEffective({ marge: 30 }), { marge: 30, modeMarge: 'majoration' });
  });
  test('A50-E1.2b normalisé comme l\'écran de 0.1 : mode inconnu → majoration (100 € à 25 % → 125 €)', () => {
    const r = reglagesMargeDe({ marge: 25, modeMarge: 'inconnu' });
    assert.deepEqual(r, MAJ25);
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, type: 'type01' }, r), { prixVente: 125, margeAppliquee: 25 });
  });
  test('A50-E1.2c marge par défaut de 100 % ou plus en calcul comptable → 20 % (100 € → 125 €) ; en majoration, 100 % reste 100 % (200 €)', () => {
    const r = reglagesMargeDe({ marge: 100, modeMarge: 'marge_vente' });
    assert.deepEqual(r, { marge: 20, modeMarge: 'marge_vente' });
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, type: 'type01' }, r), { prixVente: 125, margeAppliquee: 20 });
    assert.deepEqual(reglagesMargeDe({ marge: 150, modeMarge: 'marge_vente' }), { marge: 20, modeMarge: 'marge_vente' });
    assert.deepEqual(prixDeVente({ prix_achat: 100, marge: null, type: 'type01' }, reglagesMargeDe({ marge: 100, modeMarge: 'majoration' })), { prixVente: 200, margeAppliquee: 100 });
  });
  test('A50-E1.3 calculerPrixCompose : les composants sans marge propre suivent les réglages (2 × 100 € à 25 % comptable → 266,66 €)', () => {
    const O = uuid(41); const P = uuid(42);
    const lignes = [{ id: uuid(43), article_compose_id: O, composant_id: P, quantite: 2, ordre: 1, actif: true, cree_le: T0, modifie_le: T0 }];
    const articles = [articleDe(P, { prix_achat: 100, marge: null })];
    assert.equal(calculerPrixCompose({ id: O }, lignes, articles).prixVente, 240);
    assert.equal(calculerPrixCompose({ id: O }, lignes, articles, MAJ25).prixVente, 250);
    assert.equal(calculerPrixCompose({ id: O }, lignes, articles, COMPTA25).prixVente, 266.66);
  });
  test('A50-E1.4 le service lit les réglages de l\'espace : lister_articles, lire_article et creer_article rendent le prix des réglages, et reglagesMarge pour l\'écran', async () => {
    for (const [reglages, prix] of [[{ marge: 25, modeMarge: 'majoration' }, 125], [{ marge: 25, modeMarge: 'marge_vente' }, 133.33]]) {
      let lectures = 0;
      const { executer } = service({ base: fausseBase({ articles: [articleDe(A1, { prix_achat: 100, marge: null })] }), lireReglagesMarge: async () => { lectures += 1; return { id: 'reglages', ...reglages }; } });
      const l = await executer({ action: 'lister_articles' });
      assert.deepEqual([l.articles[0].prixVente, l.articles[0].margeAppliquee], [prix, 25]);
      assert.deepEqual(l.reglagesMarge, reglages);
      const lu = await executer({ action: 'lire_article', id: A1 });
      assert.deepEqual([lu.article.prixVente, lu.article.margeAppliquee], [prix, 25]);
      assert.deepEqual(lu.reglagesMarge, reglages);
      const c = await executer({ action: 'creer_article', article: { libelle: 'Prise double', unite: 'u', prixAchat: 100 } });
      assert.deepEqual([c.article.prixVente, c.article.margeAppliquee], [prix, 25]);
      assert.equal(lectures, 3, 'une lecture des réglages par appel');
    }
  });
  test('A50-E1.5 réglages absents ou en panne : 20 % en majoration (120 €), l\'appel ne tombe pas', async () => {
    for (const lireReglagesMarge of [async () => null, async () => { throw new Error('firestore'); }, undefined]) {
      const { executer } = service({ base: fausseBase({ articles: [articleDe(A1, { prix_achat: 100, marge: null })] }), lireReglagesMarge });
      const l = await executer({ action: 'lister_articles' });
      assert.deepEqual([l.articles[0].prixVente, l.articles[0].margeAppliquee], [120, 20]);
      assert.deepEqual(l.reglagesMarge, { marge: 20, modeMarge: 'majoration' });
    }
  });
  test('A50-E1.7 voie d\'assistant : le prix suit les réglages, mais la réponse ne montre jamais le mode de calcul (ni reglagesMarge ni modeMarge, décision du 30/10/2026)', async () => {
    for (const voie of VOIES_ASSISTANT) {
      const { executer } = service({ base: fausseBase({ articles: [articleDe(A1, { prix_achat: 100, marge: null })] }), lireReglagesMarge: async () => COMPTA25 });
      for (const d of [{ action: 'lister_articles' }, { action: 'lire_article', id: A1 }]) {
        const r = await executer(d, { voie, email: EMAIL });
        assert.equal(r.ok, true, JSON.stringify(r));
        const cles = clesProfondes(r);
        assert.ok(!cles.has('reglagesMarge') && !cles.has('modeMarge'), `${voie} ${d.action}`);
        const a = r.articles?.[0] ?? r.article;
        assert.equal(a.prixVente, 133.33);
      }
    }
  });
  test('A50-E1.6 index.js branche la lecture de devis_parametres/reglages dans le service', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    const bloc = index.slice(index.indexOf('const serviceDevisBase'), index.indexOf('export const devisBase'));
    assert.match(bloc, /lireReglagesMarge: \(\) => donnees\.document\('devis_parametres', 'reglages'\)/);
  });
});

// ———————————————————— PR 3c-2 : les ouvrages (composer un ouvrage, son prix calculé par le service)

describe('S20 ouvrages (PR 3c-2)', () => {
  const O = uuid(21); // l'ouvrage « Pose de prises »
  const P = uuid(22); // « Prise double », 100 €, marge 20
  const B = uuid(23); // « Boîte d'encastrement », 40 €, marge 50
  const TX = uuid(24); // ligne de texte
  const DS = uuid(25); // article désactivé
  const O2 = uuid(26); // un autre ouvrage
  const NV = uuid(27); // « Gaine », 5 €, dans aucun ouvrage
  const L1 = uuid(31);
  const L2 = uuid(32);
  const PERIME = '2026-11-28T09:00:00.000Z';
  const ouvrageDe = (id, champs = {}) => articleDe(id, { libelle: 'Pose de prises', unite: 'u', prix_achat: null, code: null, type: 'compose', marge: null, famille_id: FO, ...champs });
  const catalogue = () => [
    ouvrageDe(O), articleDe(P, { libelle: 'Prise double', unite: 'u', prix_achat: '100.00', marge: '20', code: 'PR-01' }),
    articleDe(B, { libelle: 'Boîte d’encastrement', unite: 'u', prix_achat: 40, marge: 50, code: 'BO-01' }),
    articleDe(TX, { libelle: 'Mention de garantie', unite: null, prix_achat: null, code: null, type: 'texte', famille_id: F2 }),
    articleDe(DS, { libelle: 'Interrupteur ancien', prix_achat: 10, code: null, actif: false }),
    ouvrageDe(O2, { libelle: 'Pose de luminaires' }),
    articleDe(NV, { libelle: 'Gaine', unite: 'm', prix_achat: 5, code: null }),
  ];
  const ligneDe = (id, ouvrage, composant, quantite, ordre, champs = {}) => ({ id, article_compose_id: ouvrage, composant_id: composant, quantite, ordre, actif: true, cree_le: T0, modifie_le: T0, espace_id: ESPACE, cree_par: EMAIL, par_ou: 'ecran', ...champs });
  const exemple = () => [ligneDe(L1, O, P, '2', 1), ligneDe(L2, O, B, '0.5', 2)];
  /** Horloge qui avance d'une milliseconde à chaque écriture (le socle date chaque mise à jour). */
  const horlogeQuiAvance = () => { let t = 0; return () => new Date(Date.UTC(2026, 10, 28, 10, 5, 0, ++t)).toISOString(); };
  const avec = (options = {}) => service({ base: fausseBase({ articles: catalogue(), horloge: horlogeQuiAvance(), ...options }) });
  const ecrituresComposants = (base) => base.sqls().filter((s) => s.startsWith('update public."articles_vente_composants"') || s.startsWith('insert into public."articles_vente_composants"'));

  test('O1 créer un ouvrage : famille de type ouvrage, sans prix d\'achat, sans composant, sans erreur « composants » ; prix d\'achat non vide refusé (texte de 0.1.0)', async () => {
    const { base, executer } = service();
    const r = await executer({ action: 'creer_article', article: { libelle: 'Pose de prises', familleId: FO, unite: 'u', prixAchat: '', marge: '' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'compose');
    assert.equal(r.article.prixAchat, null);
    assert.equal(r.article.prixVente, null);
    assert.deepEqual(r.article.composition, { prixAchat: null, prixVente: null, margeBrute: null, tauxMarge: null, nombreComposants: 0, alertes: erreursOuvrage({ composants: [] }, {}) });
    assert.deepEqual(ecritures(base).map((s) => s.slice(0, 35).trim()), ['insert into public."articles_vente"']);
    const refuse = await service().executer({ action: 'creer_article', article: { libelle: 'Pose de prises', familleId: FO, unite: 'u', prixAchat: '12' } });
    assert.deepEqual(refuse, { ok: false, erreurs: { prixAchat: 'Un ouvrage n’a pas de prix d’achat : il se calcule à partir de ses composants.' } });
    const sansFamille = await service().executer({ action: 'creer_article', article: { libelle: 'Forfait', type: 'compose' } });
    assert.equal(sansFamille.ok, true, JSON.stringify(sansFamille));
    assert.equal(sansFamille.article.unite, 'u', 'unité u par défaut');
  });

  test('O5 l\'exemple (2 × 100 € à 20 %, 0,5 × 40 € à 50 %) : 220,00 / 270,00 / 50,00 / 22,73 %, le résultat de calculerOuvrage ; lire_ouvrage trie par ordre', async () => {
    const attendu = calculerOuvrage({ composants: [{ articleId: P, quantite: 2 }, { articleId: B, quantite: 0.5 }] },
      { [P]: { libelle: 'Prise double', prixAchat: 100, marge: 20 }, [B]: { libelle: 'Boîte', prixAchat: 40, marge: 50 } }, null);
    assert.deepEqual([attendu.deboursSecHT, attendu.prixVenteHT, attendu.margeBruteHT, attendu.tauxMarge], [220, 270, 50, 22.73]);
    const { base, executer } = avec({ composants: [ligneDe(L2, O, B, '0.5', 2), ligneDe(L1, O, P, '2', 1)] });
    const r = await executer({ action: 'lire_ouvrage', id: O });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.calcul, { prixAchat: attendu.deboursSecHT, prixVente: attendu.prixVenteHT, margeBrute: attendu.margeBruteHT, tauxMarge: attendu.tauxMarge, alertes: [] });
    assert.deepEqual(r.composants.map((c) => [c.composantId, c.quantite, c.ordre, c.prixVenteUnitaire, c.totalAchat, c.totalVente, c.manquant]), [[P, 2, 1, 120, 200, 240, false], [B, 0.5, 2, 60, 20, 30, false]]);
    assert.equal(r.article.modifieLe, T0);
    assert.equal(r.article.prixVente, 270);
    assert.equal(r.article.margeAppliquee, null);
    assert.deepEqual(r.article.composition, { prixAchat: 220, prixVente: 270, margeBrute: 50, tauxMarge: 22.73, nombreComposants: 2, alertes: [] });
    assert.equal(base.sqls()[0], 'begin read only');
    for (const c of COLONNES_JAMAIS_RENDUES) assert.ok(!(c in r.article) && !r.composants.some((x) => c in x), c);
  });

  test('O5 lister_articles et lire_article rendent l\'objet `ouvrage` ; un article simple ne change pas ; lectures par lots (pas une lecture par ouvrage) ; aucune requête de plus sans ouvrage', async () => {
    const { base, executer } = avec({ composants: [...exemple(), ligneDe(uuid(33), O2, DS, 1, 1)] });
    const l = await executer({ action: 'lister_articles', actif: true });
    const o = l.articles.find((a) => a.id === O);
    assert.deepEqual(o.composition, { prixAchat: 220, prixVente: 270, margeBrute: 50, tauxMarge: 22.73, nombreComposants: 2, alertes: [] });
    assert.equal(o.prixVente, 270);
    const o2 = l.articles.find((a) => a.id === O2);
    assert.equal(o2.composition.alertes[0], 'Composant « Interrupteur ancien » : article désactivé. Il est compté pour 0 € : retire-le ou remplace-le.');
    assert.equal(o2.prixVente, 0);
    const simple = l.articles.find((a) => a.id === P);
    assert.deepEqual([simple.prixVente, simple.margeAppliquee, 'composition' in simple], [120, 20, false]);
    const lectures = base.sqls().filter((s) => s.startsWith('select "'));
    assert.equal(lectures.filter((s) => s.includes('"articles_vente_composants"')).length, 1, 'une lecture des composants pour toute la page');
    assert.equal(lectures.filter((s) => s.includes('"articles_vente"')).length, 2, 'la page, puis les composants absents de la page (le désactivé)');
    assert.match(lectures.find((s) => s.includes('"articles_vente_composants"')), /"article_compose_id" = any\(\$1\) and "actif" is true order by "article_compose_id" asc, "ordre" asc, "cree_le" asc, "id" asc/);
    const lu = await executer({ action: 'lire_article', id: O });
    assert.equal(lu.article.composition.prixAchat, 220);
    // Sans ouvrage : la suite de requêtes de la PR 3b-1, sans rien de plus.
    const seul = service({ base: fausseBase({ articles: [articleDe(A1)] }) });
    await seul.executer({ action: 'lister_articles' });
    await seul.executer({ action: 'lire_article', id: A1 });
    assert.ok(!seul.base.sqls().some((s) => s.includes('articles_vente_composants')));
  });

  test('O5 calculerPrixCompose : composant introuvable compté 0 € avec l\'alerte de 0.1.0 ; prix forcé d\'un composant ignoré ; ligne retirée ignorée', () => {
    const c = calculerPrixCompose({ id: O }, [ligneDe(L1, O, P, 1, 1), ligneDe(L2, O, uuid(98), 3, 2), ligneDe(uuid(35), O, B, 9, 3, { actif: false })],
      [articleDe(P, { prix_achat: 100, marge: 20, prix_vente_force: 999 }), articleDe(B, { prix_achat: 40 })]);
    assert.equal(c.prixVente, 120);
    assert.equal(c.nombreComposants, 2);
    assert.equal(c.composants[1].manquant, true);
    assert.equal(c.composants[1].totalVente, 0);
    assert.match(c.alertes[0], /article introuvable\. Il est compté pour 0 €/);
  });

  test('O2 ajouter un composant : ordre = plus grand + 1, verrou de l\'ouvrage EN PREMIER, réponse de lire_ouvrage avec le nouvel attendu, un signal après le commit', async () => {
    const { base, executer, signaux } = avec({ composants: [ligneDe(L1, O, P, '2', 7)] });
    const r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: B, quantite: '0,5', attendu: T0 });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(ecritures(base)[0], /^update public\."articles_vente" set "type" = \$1 where "id" = \$2 and "modifie_le" >= \$3 and "modifie_le" < \$4 returning/);
    const ins = base.journal.find((j) => j.sql.startsWith('insert into public."articles_vente_composants"'));
    assert.deepEqual(ins.valeurs, [O, B, 0.5, 8]);
    assert.deepEqual(r.composants.map((c) => c.composantId), [P, B]);
    assert.deepEqual([r.calcul.prixAchat, r.calcul.prixVente], [220, 270]);
    assert.notEqual(r.article.modifieLe, T0);
    assert.equal(r.article.modifieLe, base.tables.articles_vente.find((a) => a.id === O).modifie_le);
    assert.equal(base.sqls()[0], 'begin');
    assert.deepEqual(signaux.map((s) => [s.objet, s.apres]), [['articles', 'commit']]);
    assert.ok(!('ecrit' in r));
  });

  test('O2 ordre plafonné à 1000 ; composant inconnu (ou d\'un autre espace, invisible) : texte d\'erreursOuvrage ; identifiants mal formés et attendu absent refusés sans ouvrir la base', async () => {
    const { base, executer } = avec({ composants: [ligneDe(L1, O, P, 1, 1000)] });
    const r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: B, quantite: 1, attendu: T0 });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(base.journal.find((j) => j.sql.startsWith('insert into public."articles_vente_composants"')).valeurs[3], 1000);
    const inconnu = await avec().executer({ action: 'ajouter_composant', articleComposeId: O, composantId: FX, quantite: 1, attendu: T0 });
    assert.deepEqual(inconnu, { ok: false, erreurs: { composantId: erreursOuvrage({ id: O, composants: [{ articleId: FX, quantite: 1 }] }, {})[0] } });
    const s = avec();
    assert.equal((await s.executer({ action: 'ajouter_composant', articleComposeId: 'pas-un-uuid', composantId: B, quantite: 1, attendu: T0 })).code, 'introuvable');
    assert.ok((await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: 'x', quantite: 1, attendu: T0 })).erreurs.composantId);
    assert.ok((await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: B, quantite: 1 })).erreurs.attendu);
    assert.equal(s.base.journal.length, 0);
  });

  test('O2 l\'ouvrage : introuvable, pas un ouvrage, désactivé → refus, rien d\'écrit ; lire_ouvrage d\'un article simple → « Cet article n’est pas un ouvrage. »', async () => {
    let s = avec();
    assert.equal((await s.executer({ action: 'ajouter_composant', articleComposeId: uuid(97), composantId: B, quantite: 1, attendu: T0 })).code, 'introuvable');
    assert.deepEqual(await s.executer({ action: 'ajouter_composant', articleComposeId: P, composantId: B, quantite: 1, attendu: T0 }), { ok: false, erreurs: { general: MESSAGE_PAS_COMPOSE } });
    assert.equal(ecritures(s.base).length, 0);
    s = service({ base: fausseBase({ articles: [ouvrageDe(O, { actif: false }), articleDe(B)] }) });
    assert.deepEqual(await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: B, quantite: 1, attendu: T0 }), { ok: false, erreurs: { general: MESSAGE_COMPOSE_DESACTIVE } });
    assert.deepEqual(await avec().executer({ action: 'lire_ouvrage', id: P }), { ok: false, code: 'introuvable', erreurs: { general: MESSAGE_PAS_COMPOSE } });
    assert.equal((await avec().executer({ action: 'lire_ouvrage', id: uuid(97) })).code, 'introuvable');
    const sansBase = avec();
    assert.equal((await sansBase.executer({ action: 'lire_ouvrage', id: 'x' })).code, 'introuvable');
    assert.equal(sansBase.base.journal.length, 0);
  });

  test('O3 changer la quantité : « 2,5 » → 2.5 sur la ligne (id et date de la ligne), après le verrou de l\'ouvrage ; un composant désactivé garde une quantité modifiable', async () => {
    const { base, executer } = avec({ composants: [...exemple(), ligneDe(uuid(34), O, DS, 1, 3)] });
    const r = await executer({ action: 'modifier_composant', articleComposeId: O, composantId: P, quantite: '2,5', attendu: T0 });
    assert.equal(r.ok, true, JSON.stringify(r));
    const ecr = ecritures(base);
    assert.match(ecr[0], /^update public\."articles_vente"/);
    assert.match(ecr[1], /^update public\."articles_vente_composants" set "quantite" = \$1 where "id" = \$2 and "modifie_le" >= \$3/);
    assert.equal(base.tables.articles_vente_composants.find((l) => l.id === L1).quantite, 2.5);
    assert.equal(r.composants.find((c) => c.composantId === P).quantite, 2.5);
    const r2 = await executer({ action: 'modifier_composant', articleComposeId: O, composantId: DS, quantite: 4, attendu: r.article.modifieLe });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.deepEqual(await executer({ action: 'modifier_composant', articleComposeId: O, composantId: B, quantite: 1, attendu: T0 }), { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.deepEqual(await executer({ action: 'modifier_composant', articleComposeId: O, composantId: NV, quantite: 1, attendu: r2.article.modifieLe }), { ok: false, erreurs: { composantId: MESSAGE_COMPOSANT_ABSENT } });
  });

  test('O4 retirer : la ligne passe à actif = false (jamais de delete) ; retirer le dernier est permis → aucun composant, prix null, alerte de 0.1.0', async () => {
    const { base, executer } = avec({ composants: exemple() });
    let r = await executer({ action: 'retirer_composant', articleComposeId: O, composantId: P, attendu: T0 });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(ecritures(base)[1], /^update public\."articles_vente_composants" set "actif" = \$1 where/);
    assert.equal(base.tables.articles_vente_composants.find((l) => l.id === L1).actif, false);
    assert.deepEqual(r.composants.map((c) => c.composantId), [B]);
    r = await executer({ action: 'retirer_composant', articleComposeId: O, composantId: B, attendu: r.article.modifieLe });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.composants, []);
    assert.deepEqual(r.calcul, { prixAchat: null, prixVente: null, margeBrute: null, tauxMarge: null, alertes: erreursOuvrage({ composants: [] }, {}) });
    assert.equal(r.article.prixVente, null);
    assert.ok(!base.sqls().some((s) => /^delete/.test(s)));
    assert.deepEqual(await executer({ action: 'retirer_composant', articleComposeId: O, composantId: B, attendu: r.article.modifieLe }), { ok: false, erreurs: { composantId: MESSAGE_COMPOSANT_ABSENT } });
  });

  test('O7 boucle refusée : l\'ouvrage lui-même, ou un ouvrage comme composant (profondeur 1) → composantId (texte d\'erreursOuvrage), rien d\'écrit, pas de signal ; P0001 composant_compose → composantId, rollback', async () => {
    const { base, executer, signaux } = avec();
    const articles = Object.fromEntries(catalogue().map((a) => [a.id, { libelle: a.libelle, type: depuisBase(a.type), actif: a.actif }]));
    let r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: O, quantite: 1, attendu: T0 });
    assert.deepEqual(r, { ok: false, erreurs: { composantId: erreursOuvrage({ id: O, composants: [{ articleId: O, quantite: 1 }] }, articles)[0] } });
    assert.match(r.erreurs.composantId, /ne peut pas se contenir lui-même/);
    r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: O2, quantite: 1, attendu: T0 });
    assert.deepEqual(r, { ok: false, erreurs: { composantId: erreursOuvrage({ id: O, composants: [{ articleId: O2, quantite: 1 }] }, articles)[0] } });
    assert.match(r.erreurs.composantId, /ne peut pas en contenir un autre/);
    assert.equal(ecritures(base).length, 0);
    assert.equal(signaux.length, 0);
    const p = avec({ erreur: (sql) => (sql.startsWith('insert into public."articles_vente_composants"') ? Object.assign(new Error('pg dit x'), { code: 'P0001', detail: 'composant_compose' }) : null) });
    r = await p.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: B, quantite: 1, attendu: T0 });
    assert.deepEqual(r, { ok: false, erreurs: { composantId: DETAILS_P0001.composant_compose[1] } });
    assert.equal(p.base.sqls().at(-1), 'rollback');
    assert.ok(!p.base.sqls().includes('commit'));
    assert.equal(p.signaux.length, 0);
  });

  test('O8 quantité refusée : 0, -1, « abc », « 1,2345 », vide (textes d\'erreursOuvrage), 2 000 000 (« trop grande ») → quantite, rien d\'écrit ; 23514 quantite_check → quantite', async () => {
    for (const [q, n] of [[0, 0], [-1, -1], ['abc', null], ['1,2345', 1.2345], ['', null]]) {
      const s = avec({ composants: exemple() });
      const m = await s.executer({ action: 'modifier_composant', articleComposeId: O, composantId: P, quantite: q, attendu: T0 });
      assert.deepEqual(m, { ok: false, erreurs: { quantite: erreursOuvrage({ composants: [{ articleId: P, quantite: n }] }, { [P]: { libelle: 'Prise double', actif: true } })[0] } }, String(q));
      const a = await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: NV, quantite: q, attendu: T0 });
      assert.deepEqual(a, { ok: false, erreurs: { quantite: erreursOuvrage({ composants: [{ articleId: NV, quantite: n }] }, { [NV]: { libelle: 'Gaine', actif: true } })[0] } }, String(q));
      assert.equal(ecritures(s.base).length, 0);
      assert.equal(s.signaux.length, 0);
    }
    const s = avec();
    for (const q of ['2000000', 2_000_000, '1 000 001']) {
      const r = await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: q, attendu: T0 });
      assert.deepEqual(r, { ok: false, erreurs: { quantite: MESSAGE_QUANTITE_TROP_GRANDE } }, String(q));
    }
    assert.equal(ecritures(s.base).length, 0);
    const p = avec({ erreur: (sql) => (sql.startsWith('insert into public."articles_vente_composants"') ? Object.assign(new Error('x'), { code: '23514', constraint: 'articles_vente_composants_quantite_check' }) : null) });
    const r = await p.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0 });
    assert.deepEqual(Object.keys(r.erreurs), ['quantite']);
    assert.equal(p.base.sqls().at(-1), 'rollback');
  });

  test('O9 doublon (« Augmente sa quantité »), texte, désactivé refusés ; 30 composants actifs → le 31e refusé ; 23505 articles_vente_composants_unique → composantId', async () => {
    const { base, executer } = avec({ composants: exemple() });
    let r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0 });
    assert.match(r.erreurs.composantId, /« Prise double » : cet article est déjà dans l’ouvrage\. Augmente sa quantité au lieu de l’ajouter deux fois\./);
    r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: TX, quantite: 1, attendu: T0 });
    assert.match(r.erreurs.composantId, /c’est une ligne de texte, sans prix/);
    r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: DS, quantite: 1, attendu: T0 });
    assert.match(r.erreurs.composantId, /cet article est désactivé/);
    assert.equal(ecritures(base).length, 0);
    const trente = Array.from({ length: 30 }, (_, i) => ligneDe(uuid(200 + i), O, uuid(300 + i), 1, i + 1));
    const plein = avec({ composants: trente });
    assert.deepEqual(await plein.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0 }), { ok: false, erreurs: { composantId: MESSAGE_PLAFOND_COMPOSANTS } });
    assert.equal(ecritures(plein.base).length, 0);
    const p = avec({ erreur: (sql) => (sql.startsWith('insert into public."articles_vente_composants"') ? Object.assign(new Error('x'), { code: '23505', constraint: 'articles_vente_composants_unique' }) : null) });
    assert.deepEqual(await p.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0 }), { ok: false, erreurs: { composantId: messageDoublon('Prise double') } });
  });

  test('O10 deux personnes : attendu périmé → conflit exact, aucune écriture de composant ; après un refus, le MÊME attendu passe encore ; refus levé après le verrou → rollback', async () => {
    const { base, executer, signaux } = avec({ composants: exemple() });
    const r = await executer({ action: 'ajouter_composant', articleComposeId: O, composantId: NV, quantite: 3, attendu: PERIME });
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.deepEqual(ecrituresComposants(base), []);
    assert.equal(signaux.length, 0);
    // Refus (doublon, quantité, plafond, composant absent) : aucun update de l'ouvrage → le même attendu passe au geste suivant.
    for (const demande of [
      { action: 'ajouter_composant', composantId: P, quantite: 1 }, { action: 'ajouter_composant', composantId: NV, quantite: 'abc' },
      { action: 'modifier_composant', composantId: B, quantite: 0 }, { action: 'retirer_composant', composantId: NV },
    ]) {
      const n = base.journal.length;
      const refuse = await executer({ articleComposeId: O, attendu: T0, ...demande });
      assert.equal(refuse.ok, false);
      assert.ok(!base.journal.slice(n).some((j) => j.sql.startsWith('update ') || j.sql.startsWith('insert ')), JSON.stringify(demande));
    }
    assert.equal(base.tables.articles_vente.find((a) => a.id === O).modifie_le, T0);
    const passe = await executer({ action: 'modifier_composant', articleComposeId: O, composantId: P, quantite: 3, attendu: T0 });
    assert.equal(passe.ok, true, JSON.stringify(passe));
    // Le geste suivant part avec le modifieLe rendu ; l'ancien attendu tombe en conflit.
    assert.equal((await executer({ action: 'retirer_composant', articleComposeId: O, composantId: B, attendu: T0 })).code, 'conflit');
    assert.equal((await executer({ action: 'retirer_composant', articleComposeId: O, composantId: B, attendu: passe.article.modifieLe })).ok, true);
    // P0001 après le verrou : rollback (le verrou n'est pas gardé).
    const p = avec({ composants: exemple(), erreur: (sql) => (sql.startsWith('insert into public."articles_vente_composants"') ? Object.assign(new Error('x'), { code: 'P0001', detail: 'composant_inactif' }) : null) });
    assert.deepEqual(Object.keys((await p.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: NV, quantite: 1, attendu: T0 })).erreurs), ['composantId']);
    assert.ok(p.base.sqls().includes('rollback') && !p.base.sqls().includes('commit'));
    // La ligne du composant ne se met pas à jour (0 ligne) APRÈS le verrou : RefusAnnule → rollback, réponse conflit, pas de signal.
    const b2 = fausseBase({ articles: catalogue(), composants: exemple(), horloge: horlogeQuiAvance() });
    const ouvrir = b2.ouvrir;
    const b2bis = { ...b2, ouvrir: async (...x) => { const cx = await ouvrir(...x); return { ...cx, interroger: (sql, v) => (sql.startsWith('update public."articles_vente_composants"') ? (b2.journal.push({ sql, valeurs: v }), { rows: [] }) : cx.interroger(sql, v)) }; } };
    const s2 = service({ base: b2bis });
    const annule = await s2.executer({ action: 'retirer_composant', articleComposeId: O, composantId: P, attendu: T0 });
    assert.deepEqual(annule, { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.equal(b2.sqls().at(-1), 'rollback');
    assert.ok(!b2.sqls().includes('commit'));
    assert.equal(s2.signaux.length, 0);
    assert.ok(new RefusAnnule({ ok: false }) instanceof Error);
  });

  test('O11 changer de type : composant actif → ni ouvrage ni texte (familleId, avant écriture) ; article simple → ouvrage perd son prix d\'achat ; ouvrage → Fournitures refusé ; P0001 sous familleId', async () => {
    const { base, executer } = avec({ composants: exemple() });
    let r = await executer({ action: 'modifier_article', id: P, attendu: T0, patch: { familleId: FO } });
    assert.deepEqual(r, { ok: false, erreurs: { familleId: messageComposantDevientCompose('Pose de prises') } });
    r = await executer({ action: 'modifier_article', id: P, attendu: T0, patch: { familleId: F2 } });
    assert.deepEqual(r, { ok: false, erreurs: { familleId: messageComposantDevientTexte('Pose de prises') } });
    for (const patch of [{ familleId: F1A }, { familleId: F1A, prixAchat: '100' }, { familleId: F2 }]) {
      r = await executer({ action: 'modifier_article', id: O, attendu: T0, patch });
      assert.deepEqual(r, { ok: false, erreurs: { familleId: MESSAGE_COMPOSE_RESTE } }, JSON.stringify(patch));
    }
    r = await executer({ action: 'modifier_article', id: O2, attendu: T0, patch: { familleId: F1A, prixAchat: '10' } });
    assert.deepEqual(r.erreurs, { familleId: MESSAGE_COMPOSE_RESTE }, 'même sans composant');
    const libre = service({ base: fausseBase({ articles: [ouvrageDe(O, { famille_id: null })] }) });
    assert.deepEqual((await libre.executer({ action: 'modifier_article', id: O, attendu: T0, patch: { type: 'type01', prixAchat: '10' } })).erreurs, { familleId: MESSAGE_COMPOSE_RESTE }, 'clé type donnée sans famille');
    assert.equal(ecritures(base).length, 0);
    assert.equal(base.tables.articles_vente_composants.filter((l) => l.actif).length, 2, 'composants intacts');
    // Retirer sa famille reste permis : le type ne bouge pas ; l'ouvrage modifié revient avec son calcul.
    r = await executer({ action: 'modifier_article', id: O, attendu: T0, patch: { familleId: '' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.article.type, 'compose');
    assert.equal(r.article.composition.prixVente, 270);
    // Un article simple (pas composant) devient ouvrage : prix_achat → null dans le même update ; sa marge reste.
    const s = avec();
    const art = await s.executer({ action: 'modifier_article', id: NV, attendu: T0, patch: { familleId: FO } });
    assert.equal(art.ok, true, JSON.stringify(art));
    const maj = s.base.journal.find((j) => j.sql.startsWith('update public."articles_vente"'));
    assert.match(maj.sql, /"famille_id" = \$1, "type" = \$2, "prix_achat" = \$3 where/);
    assert.deepEqual(maj.valeurs.slice(0, 3), [FO, 'compose', null]);
    assert.equal(art.article.type, 'compose');
    // Filets de la base pendant modifier_article : sous familleId.
    for (const detail of ['compose_garde_composants', 'article_est_composant', 'composant_texte']) {
      const p = service({ base: fausseBase({ articles: catalogue(), erreur: (sql) => (sql.startsWith('update public."articles_vente"') ? Object.assign(new Error('x'), { code: 'P0001', detail }) : null) }) });
      const e = await p.executer({ action: 'modifier_article', id: B, attendu: T0, patch: { libelle: 'Boîte' } });
      assert.deepEqual(Object.keys(e.erreurs), ['familleId'], detail);
    }
  });

  test('O14 portes et listes fermées : voie n8n refusée avant la base pour les 4 actions ; lire_ouvrage en lecture seule, les 3 gestes en écriture ; cartes des contraintes ; aucune suppression ; clé en trop refusée', async () => {
    assert.deepEqual(COLONNES_COMPOSANT, ['id', 'article_compose_id', 'composant_id', 'quantite', 'ordre', 'actif', 'cree_le', 'modifie_le']);
    assert.deepEqual(ACTIONS_COMPOSITION, ['ajouter_composant', 'modifier_composant', 'retirer_composant']);
    assert.ok(ACTIONS_LECTURE.includes('lire_ouvrage'));
    for (const a of ACTIONS_COMPOSITION) assert.ok(!ACTIONS_LECTURE.includes(a));
    const s = avec({ composants: exemple() });
    for (const action of ['lire_ouvrage', ...ACTIONS_COMPOSITION]) await rejette(s.executer({ action, id: O }, { voie: 'n8n', email: 'n8n' }), 'voie_refusee');
    assert.equal(s.base.journal.length, 0);
    for (const [a, composantId] of [['ajouter_composant', NV], ['modifier_composant', P], ['retirer_composant', P]]) {
      const t = avec({ composants: exemple() });
      const r = await t.executer({ action: a, articleComposeId: O, composantId, ...(a === 'retirer_composant' ? {} : { quantite: 1 }), attendu: T0 });
      assert.equal(r.ok, true, `${a} ${JSON.stringify(r)}`);
      assert.equal(t.base.sqls()[0], 'begin', a);
    }
    const r = await s.executer({ action: 'retirer_composant', articleComposeId: O, composantId: B, attendu: T0 });
    for (const c of COLONNES_JAMAIS_RENDUES) assert.ok(!(c in r.article) && !r.composants.some((x) => c in x), c);
    assert.equal(CONTRAINTES_UNIQUES.articles_vente_composants_unique, 'composantId');
    assert.equal(CONTRAINTES_CHECK.articles_vente_composants_quantite_check, 'quantite');
    assert.equal(CONTRAINTES_ETRANGERES.articles_vente_composants_composant_fk[0], 'composantId');
    for (const d of ['compose_pas_compose', 'composant_compose', 'composant_texte', 'composant_inactif', 'compose_trente_composants', 'article_est_composant', 'compose_garde_composants']) assert.ok(DETAILS_P0001[d], d);
    assert.ok(!ACTIONS_DEVISBASE.some((a) => /suppr|delete|effac/.test(a)));
    const k = await s.executer({ action: 'ajouter_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0, ordre: 1 });
    assert.deepEqual(k.erreurs, { ordre: 'Champ non modifiable.' });
    assert.deepEqual((await s.executer({ action: 'retirer_composant', articleComposeId: O, composantId: P, quantite: 1, attendu: T0 })).erreurs, { quantite: 'Champ non modifiable.' });
  });
  test('O15 voies d\'assistant : les 4 actions des ouvrages sont refusées (acces_refuse, base jamais ouverte) tant qu\'elles ne sont pas dans ACTIONS_ASSISTANT', async () => {
    const ACTIONS = ['lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant'];
    for (const a of ACTIONS) assert.ok(!ACTIONS_ASSISTANT.includes(a), a);
    for (const voie of VOIES_ASSISTANT) {
      for (const action of ACTIONS) {
        let ouvertures = 0;
        const base = fausseBase();
        const sv = service({ base: { ...base, ouvrir: async () => { ouvertures += 1; return base.ouvrir(); } } });
        await assert.rejects(sv.s.executer({ voie, email: EMAIL }, { action }), (e) => e.code === 'acces_refuse', `${voie} ${action}`);
        assert.equal(ouvertures, 0, `${voie} ${action}`);
      }
    }
  });
  test('O15 voies d\'assistant (relecture Fable) : ni créer un ouvrage, ni faire d\'un article un ouvrage (refus, rien d\'écrit, prix d\'achat intact) ; modifier un ouvrage existant reste permis ; l\'écran fait les deux', async () => {
    for (const voie of VOIES_ASSISTANT) {
      const assistant = { voie, email: EMAIL };
      const { base, executer } = avec();
      const cree = await executer({ action: 'creer_article', article: { libelle: 'Pose de spots', familleId: FO, unite: 'u' } }, assistant);
      assert.deepEqual(cree, { ok: false, erreurs: { familleId: MESSAGE_COMPOSE_ECRAN } }, voie);
      const parType = await executer({ action: 'creer_article', article: { libelle: 'Forfait', type: 'compose' } }, assistant);
      assert.deepEqual(parType, { ok: false, erreurs: { type: MESSAGE_COMPOSE_ECRAN } }, voie);
      const devient = await executer({ action: 'modifier_article', id: NV, patch: { familleId: FO }, attendu: T0 }, assistant);
      assert.deepEqual(devient, { ok: false, erreurs: { familleId: MESSAGE_COMPOSE_ECRAN } }, voie);
      assert.deepEqual(ecritures(base), [], `${voie} : rien n'est écrit`);
      assert.equal(base.tables.articles_vente.find((a) => a.id === NV).prix_achat, 5, `${voie} : prix d'achat intact`);
      const libelle = await executer({ action: 'modifier_article', id: O, patch: { libelle: 'Pose de prises doubles' }, attendu: T0 }, assistant);
      assert.equal(libelle.ok, true, `${voie} ${JSON.stringify(libelle)}`);
      assert.equal(libelle.article.libelle, 'Pose de prises doubles');
    }
    const ecran = avec();
    assert.equal((await ecran.executer({ action: 'creer_article', article: { libelle: 'Pose de spots', familleId: FO, unite: 'u' } })).ok, true);
    const devient = await ecran.executer({ action: 'modifier_article', id: NV, patch: { familleId: FO }, attendu: T0 });
    assert.equal(devient.ok, true, JSON.stringify(devient));
    assert.equal(devient.article.type, 'compose');
  });
  test('O5 lire_prix_reel et rechercher_articles rendent aussi le prix de l\'ouvrage calculé par ses composants ; la recherche garde l\'ordre et la ressemblance ; sans ouvrage, aucune lecture des composants', async () => {
    const RESSEMBLANCES = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
    const recherche = (sql, valeurs, tables) => rechercheParDefaut(sql, valeurs, tables).map((l, i) => ({ ...l, ressemblance: RESSEMBLANCES[i] }));
    const { base, executer } = avec({ composants: exemple(), recherche });
    const pr = await executer({ action: 'lire_prix_reel', id: O });
    assert.equal(pr.ok, true, JSON.stringify(pr));
    assert.deepEqual([pr.article.prixVente, pr.article.margeAppliquee, pr.article.composition.prixAchat, pr.article.prixReel], [270, null, 220, null]);
    const r = await executer({ action: 'rechercher_articles', texte: 'pose' });
    assert.equal(r.ok, true, JSON.stringify(r));
    const actifs = base.tables.articles_vente.filter((l) => l.actif).map((l) => l.id);
    assert.deepEqual(r.articles.map((a) => [a.id, a.ressemblance]), actifs.map((id, i) => [id, RESSEMBLANCES[i]]), 'ordre et ressemblance de la recherche');
    const o = r.articles.find((a) => a.id === O);
    assert.deepEqual([o.prixVente, o.margeAppliquee, o.composition.prixAchat, o.composition.nombreComposants], [270, null, 220, 2]);
    const p = r.articles.find((a) => a.id === P);
    assert.deepEqual([p.prixVente, p.margeAppliquee, 'composition' in p], [120, 20, false]);
    const seul = service({ base: fausseBase({ articles: [articleDe(A1)] }) });
    const s = await seul.executer({ action: 'rechercher_articles', texte: 'carrelage' });
    assert.equal(s.articles.length, 1);
    await seul.executer({ action: 'lire_prix_reel', id: A1 });
    assert.ok(!seul.base.sqls().some((q) => q.includes('articles_vente_composants')), 'sans ouvrage : aucune lecture des composants');
  });
});

// ———————————————————— PR 4 : voies d'assistant, recherche approchée, phrase → article (le service ; les outils MCP : tests/devisbase-mcp.test.js)

const prise = (id, libelle, champs = {}) => articleDe(id, { libelle, code: null, unite: 'u', prix_achat: 100, marge: 20, famille_id: F1, ...champs });
const LOT_PRISES = () => [prise(uuid(21), 'Prise double'), prise(uuid(22), 'Prise simple'), prise(uuid(23), 'Interrupteur double')];
const recherches = (base) => base.journal.filter((j) => j.sql === SQL_RECHERCHE_TRGM || j.sql === SQL_RECHERCHE_MOTS);
/** Toutes les clés d'un objet, en profondeur. */
const clesProfondes = (v, acc = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => clesProfondes(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.add(k); clesProfondes(x, acc); }
  return acc;
};

describe('M1 voie assistant fermée dans le service (compte autorisé exigé, fermé par défaut)', () => {
  test('M1.1 assistant, assistant_claude, assistant_chatgpt : sans e-mail, hors liste, estCompteAutorise qui lève ou absent → acces_refuse, ni configuration ni base ; compte autorisé → ok', async () => {
    assert.deepEqual(VOIES_ASSISTANT, ['assistant', 'assistant_claude', 'assistant_chatgpt']);
    assert.equal(estVoieAssistant('navigateur'), false);
    for (const voie of VOIES_ASSISTANT) {
      const cas = [
        [{ voie, email: '' }, async () => true],
        [{ voie }, async () => true],
        [{ voie, email: 'intrus@exemple.fr' }, async (e) => e === EMAIL],
        [{ voie, email: EMAIL }, async () => { throw new Error('fiche illisible'); }],
        [{ voie, email: EMAIL }, null],
        [{ voie, email: EMAIL }, async () => 'oui'], // seul `true` vaut oui
      ];
      for (const [appelant, estCompteAutorise] of cas) {
        let lectures = 0;
        let ouvertures = 0;
        const base = fausseBase();
        const sv = service({ base: { ...base, ouvrir: async () => { ouvertures += 1; return base.ouvrir(); } }, config: async () => { lectures += 1; return CONFIG; }, estCompteAutorise });
        await assert.rejects(sv.s.executer(appelant, { action: 'lister_familles' }), (e) => { assert.equal(e.code, 'acces_refuse'); assert.equal(e.message, MESSAGE_ACCES_REFUSE); return true; });
        assert.equal(ouvertures, 0, `${voie} ${JSON.stringify(appelant)}`);
        assert.equal(lectures, 0, 'configuration jamais lue');
        assert.deepEqual(sv.evenements.map((e) => [e.statut, e.code]), [['refus', 'acces_refuse']]);
      }
      const vus = [];
      const ok = service({ estCompteAutorise: async (e) => { vus.push(e); return e === EMAIL; } });
      assert.equal((await ok.s.executer({ voie, email: ' Lea@Exemple.fr ' }, { action: 'lister_familles' })).ok, true, voie);
      assert.deepEqual(vus, [EMAIL], 'e-mail en minuscules');
    }
  });
  test('M1.2 la voie navigateur sans estCompteAutorise marche toujours (contrôlée par la fonction appelable)', async () => {
    const { executer } = service({ estCompteAutorise: null });
    assert.equal((await executer({ action: 'lister_familles' })).ok, true);
  });
});

describe('M1.3 voies d\'assistant : familles refusées par le service (relecture Fable)', () => {
  const FAMILLES = [
    ['creer_famille', { nom: 'Peinture', type: 'type01' }],
    ['renommer_famille', { id: F1, nom: 'Autre' }],
    ['activer_famille', { id: F1, actif: false }],
    ['poser_familles_depart', {}],
  ];
  test('M1.3 3 voies × 4 actions de familles, compte autorisé → acces_refuse, configuration jamais lue, base jamais ouverte', async () => {
    for (const voie of VOIES_ASSISTANT) {
      for (const [action, champs] of FAMILLES) {
        let lectures = 0;
        let ouvertures = 0;
        const base = fausseBase();
        const sv = service({ base: { ...base, ouvrir: async () => { ouvertures += 1; return base.ouvrir(); } }, config: async () => { lectures += 1; return CONFIG; } });
        await assert.rejects(sv.s.executer({ voie, email: EMAIL }, { action, ...champs }), (e) => { assert.equal(e.code, 'acces_refuse'); assert.equal(e.message, MESSAGE_ACCES_REFUSE); return true; }, `${voie} ${action}`);
        assert.equal(ouvertures, 0, `${voie} ${action}`);
        assert.equal(lectures, 0, `${voie} ${action} : configuration jamais lue`);
      }
    }
  });
  test('M1.3b la voie navigateur fait toujours les 4 actions de familles (pas refusées par la liste des assistants)', async () => {
    for (const [action, champs] of FAMILLES) {
      const { s } = service();
      let erreur = null;
      try { await s.executer({ voie: 'navigateur', email: EMAIL, mentions: { role: 'authenticated', espace_base: ESPACE } }, { action, ...champs }); } catch (e) { erreur = e; }
      assert.notEqual(erreur?.code, 'acces_refuse', `${action} : ${erreur?.message}`);
    }
  });
});

describe('M2 par où des voies d\'assistant', () => {
  test('M2.1 assistant_claude → assistant:claude, assistant_chatgpt → assistant:chatgpt, assistant → assistant ; rôle porte pour les trois', async () => {
    for (const [voie, parOu] of [['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt'], ['assistant', 'assistant']]) {
      const { base, s } = service();
      const r = await s.executer({ voie, email: EMAIL }, { action: 'creer_article', article: { libelle: `Prise ${voie}`, unite: 'u', prixAchat: 100, marge: 20 } });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(base.sqls()[1], 'set local role porte');
      assert.equal(base.journal[2].valeurs[4], parOu);
    }
  });
});

describe('M3 listes et SQL constants', () => {
  test('M3.1 listes figées (deepEqual)', () => {
    assert.deepEqual(ACTIONS_LECTURE, ['lister_articles', 'lire_article', 'lister_familles', 'lister_unites', 'rechercher_articles', 'interpreter_phrase', 'lister_references', 'lire_prix_reel', 'lister_liens', 'lire_ouvrage', 'lire_journal_catalogue']); // fusion avec la PR 5-2 : ses trois lectures ; PR 3c-2 : lire_ouvrage ; limite 9 : le journal
    assert.deepEqual(CLES_DEMANDE.rechercher_articles, ['texte', 'familleId', 'type', 'limite']);
    assert.deepEqual(CLES_DEMANDE.interpreter_phrase, ['phrase', 'familleId', 'type', 'limite']);
    assert.ok(Object.isFrozen(ACTIONS_LECTURE) && Object.isFrozen(VOIES_DEVISBASE) && Object.isFrozen(CLES_DEMANDE));
    assert.equal(SEUIL_RESSEMBLANCE, '0.3');
    assert.equal(LOT_PRETRI, 50);
    assert.equal(LIMITE_RECHERCHE_ARTICLES, 50);
    assert.deepEqual(ACTIONS_ASSISTANT, ['lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'lister_unites', 'rechercher_articles', 'interpreter_phrase',
      'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens', 'lire_journal_catalogue', 'restaurer_article']); // PR 5-3 : + les 6 actions du prix réel ; limite 9 : + le journal et la restauration (profil complet)
    assert.ok(Object.isFrozen(ACTIONS_ASSISTANT));
  });
  test('M3.2 SQL_TRGM_PRESENT, SQL_RECHERCHE_TRGM, SQL_RECHERCHE_MOTS (et le seuil) : lecture seule, figés, paramètres $n, seulement articles_vente et pg_extension', () => {
    assert.equal(SQL_TRGM_PRESENT, "select exists (select 1 from pg_extension where extname = 'pg_trgm') as present");
    assert.equal(SQL_SEUIL_TRGM, "select set_config('pg_trgm.word_similarity_threshold', $1, true)");
    for (const sql of [SQL_TRGM_PRESENT, SQL_SEUIL_TRGM, SQL_RECHERCHE_TRGM, SQL_RECHERCHE_MOTS]) {
      assert.ok(sql.startsWith('select '), sql);
      assert.ok(!/\b(insert|update|delete|drop|alter|grant|truncate)\b/i.test(sql), sql);
      assert.ok(!sql.includes('${') && !sql.includes(';'), sql);
      for (const m of sql.matchAll(/\bfrom\s+([a-z_.]+)/g)) assert.ok(['public.articles_vente', 'pg_extension'].includes(m[1]), m[1]);
    }
    for (const sql of [SQL_RECHERCHE_TRGM, SQL_RECHERCHE_MOTS]) {
      const colonnes = /^select (.*?), (word_similarity|0::real)/.exec(sql)[1].split(', ');
      assert.deepEqual(colonnes, [...COLONNES_ARTICLE], 'les colonnes rendues = COLONNES_ARTICLE');
      assert.match(sql, /where espace_id = public\.espace_courant\(\) and actif /);
      assert.match(sql, / limit \$4$/);
    }
    assert.match(SQL_RECHERCHE_TRGM, /libelle_normalise %> public\.normaliser_texte\(\$1\)/);
    assert.match(SQL_RECHERCHE_MOTS, /libelle_normalise like any\(\$1::text\[\]\)/);
  });
  test('M3.3 dans devis-base.js, tout cx.interroger( hors du lecteur et de l\'écrivain passe une des constantes', () => {
    const source = readFileSync(new URL('../functions/src/base/devis-base.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const appels = [...source.matchAll(/cx\.interroger\(([^,)]+)/g)].map((m) => m[1].trim());
    assert.ok(appels.length >= 7, String(appels));
    for (const a of appels) assert.ok(['l.sql', 'c.sql', 's.sql', 'SQL_TRGM_PRESENT', 'SQL_SEUIL_TRGM', 'SQL_RECHERCHE_TRGM', 'SQL_RECHERCHE_MOTS'].includes(a), a);
    for (const c of ['SQL_TRGM_PRESENT', 'SQL_SEUIL_TRGM', 'SQL_RECHERCHE_TRGM', 'SQL_RECHERCHE_MOTS']) assert.ok(appels.includes(c), c);
  });
});

describe('M4 rechercher_articles : contrôles et pré-tri pg_trgm', () => {
  test('M4.1 texte absent, vide, 201 caractères ; limite 0, 51, 2.5 ; familleId non uuid ; type inconnu ; clé en trop → refus, la base n\'est pas ouverte', async () => {
    const cas = [{}, { texte: '' }, { texte: '   ' }, { texte: 'x'.repeat(201) }, { texte: 42 }, { texte: 'prise', limite: 0 }, { texte: 'prise', limite: 51 }, { texte: 'prise', limite: 2.5 },
      { texte: 'prise', familleId: 'abc' }, { texte: 'prise', type: 'inconnu' }, { texte: 'prise', espace: 'autre' }];
    for (const c of cas) {
      const { base, executer } = service();
      const r = await executer({ action: 'rechercher_articles', ...c }, { voie: 'assistant_claude', email: EMAIL });
      assert.equal(r.ok, false, JSON.stringify(c));
      assert.ok(Object.keys(r.erreurs).length, JSON.stringify(r));
      assert.equal(base.journal.length, 0, JSON.stringify(c));
    }
  });
  test('M4.2 cas permis : begin read only, SQL_TRGM_PRESENT, seuil 0.3, SQL_RECHERCHE_TRGM [texte, famille + sous-familles, type, limite] ; réponse avec ressemblance, prixVente et margeAppliquee, sans colonne interne', async () => {
    const base = fausseBase({ articles: [articleDe(A1, { libelle: 'Prise double', prix_achat: 100, marge: null, famille_id: F1A })] });
    const { executer } = service({ base });
    const r = await executer({ action: 'rechercher_articles', texte: '  prise   double ', familleId: F1, type: 'type01', limite: 10 }, { voie: 'assistant_chatgpt', email: EMAIL });
    assert.equal(r.ok, true, JSON.stringify(r));
    const s = base.sqls();
    assert.equal(s[0], 'begin read only');
    const i = s.indexOf(SQL_TRGM_PRESENT);
    assert.ok(i > 0);
    assert.equal(s[i + 1], SQL_SEUIL_TRGM);
    assert.deepEqual(base.journal[i + 1].valeurs, ['0.3']);
    assert.equal(s[i + 2], SQL_RECHERCHE_TRGM);
    assert.deepEqual(base.journal[i + 2].valeurs, ['prise double', [F1, F1A], 'type01', 10]);
    assert.equal(s.at(-1), 'commit');
    assert.equal(r.methode, 'trigrammes');
    assert.equal(r.articles.length, 1);
    const a = r.articles[0];
    assert.deepEqual([a.libelle, a.ressemblance, a.prixVente, a.margeAppliquee], ['Prise double', 0.5, 120, 20]);
    assert.ok(!('total' in r));
    const texte = JSON.stringify(r);
    for (const c of [...COLONNES_JAMAIS_RENDUES, 'code_exact', 'codeExact']) assert.ok(!texte.includes(`"${c}"`), c);
    // sans famille ni type : null, limite par défaut 20
    const b2 = fausseBase();
    await service({ base: b2 }).executer({ action: 'rechercher_articles', texte: 'prise' });
    assert.deepEqual(recherches(b2)[0].valeurs, ['prise', null, null, 20]);
  });
});

describe('M5 rechercher_articles sans pg_trgm', () => {
  test('M5.1 present = false → SQL_RECHERCHE_MOTS, motifs échappés, methode « mots », ressemblance de 0 à 1 calculée par le service', async () => {
    assert.equal(motifMot('100%_x\\'), '%100\\%\\_x\\\\%', '« 100%_x » ne devient pas un joker');
    assert.deepEqual(motsRecherche('Prise  DOUBLE prise ; é 16A'), ['prise', 'double', '16a']);
    assert.equal(motsRecherche('a b c d e f g h i j kk ll mm nn oo pp qq').length, 6);
    const base = fausseBase({ trgm: false, articles: [prise(uuid(21), 'Prise simple'), prise(uuid(22), 'Prise double'), prise(uuid(23), 'Câble')] });
    const r = await service({ base }).executer({ action: 'rechercher_articles', texte: 'prise double 100%_x' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(!base.sqls().includes(SQL_SEUIL_TRGM) && !base.sqls().includes(SQL_RECHERCHE_TRGM));
    const [appel] = recherches(base);
    assert.equal(appel.sql, SQL_RECHERCHE_MOTS);
    assert.deepEqual(appel.valeurs, [['%prise%', '%double%', '%100%'], null, null, 20, 'prise double 100%_x']);
    for (const m of appel.valeurs[0]) assert.ok(!/(^|[^\\])[%_]/.test(m.slice(1, -1)), `joker non échappé dans ${m}`);
    assert.equal(r.methode, 'mots');
    assert.deepEqual(r.articles.map((a) => [a.libelle, a.ressemblance]), [['Prise double', 0.667], ['Prise simple', 0.333], ['Câble', 0]]);
    for (const a of r.articles) assert.ok(a.ressemblance >= 0 && a.ressemblance <= 1);
  });
});

describe('M6 interpreter_phrase', () => {
  const phrase = (p, o = {}) => ({ action: 'interpreter_phrase', phrase: p, ...o });
  test('M6.1 phrase vide ou de 301 caractères, limite > 5 → refus sans ouvrir la base', async () => {
    for (const d of [phrase(''), phrase('x'.repeat(301)), phrase('prise', { limite: 6 }), phrase('prise', { limite: 0 }), { action: 'interpreter_phrase' }]) {
      const { base, executer } = service();
      const r = await executer(d);
      assert.equal(r.ok, false, JSON.stringify(d));
      assert.equal(base.journal.length, 0);
    }
  });
  test('M6.2 « à 25 € » (clé vide) → aucune requête d\'articles, demander, candidats vides ; « 3 » → recherche normale du texte « 3 »', async () => {
    const b1 = fausseBase({ articles: LOT_PRISES() });
    const r = await service({ base: b1 }).executer(phrase('à 25 €'));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.decision, 'demander');
    assert.deepEqual(r.candidats, []);
    assert.equal(r.prixVente, 25);
    assert.ok(!b1.sqls().includes(SQL_TRGM_PRESENT));
    assert.equal(recherches(b1).length, 0);
    const b2 = fausseBase({ articles: LOT_PRISES() });
    await service({ base: b2 }).executer(phrase('3'));
    assert.equal(recherches(b2)[0].valeurs[0], '3');
  });
  test('M6.3 texte du pré-tri = clé + nombre de fin ; lot demandé avec limite 50 ; familles et type transmis', async () => {
    const base = fausseBase({ articles: LOT_PRISES() });
    await service({ base }).executer(phrase('disjoncteur 32', { familleId: F1, type: 'type01' }));
    assert.deepEqual(recherches(base)[0].valeurs, ['disjoncteur 32', [F1, F1A], 'type01', LOT_PRETRI]);
  });
  test('M6.4 nombres convertis, prix du SERVICE (prix forcé compris) ; aucune clé prixAchat, marge, regleId, prix_achat ; dictionnaire absent', async () => {
    const base = fausseBase({ articles: [prise(uuid(21), 'Prise double', { prix_achat: '100', marge: '30' }), prise(uuid(22), 'Prise étanche', { prix_vente_force: 150 })] });
    const { executer } = service({ base });
    const r1 = await executer(phrase('2 prises doubles'));
    assert.equal(r1.candidats[0].libelle, 'Prise double');
    assert.equal(r1.candidats[0].prixVenteHT, 130, 'marge « 30 » = 30 %, pas 20 %');
    const r2 = await executer(phrase('prise étanche'));
    assert.equal(r2.candidats[0].libelle, 'Prise étanche');
    assert.equal(r2.candidats[0].prixVenteHT, 150, 'le prix forcé du service, pas 120 du moteur');
    for (const r of [r1, r2]) {
      const cles = clesProfondes(r);
      for (const k of ['prixAchat', 'marge', 'regleId', 'prix_achat', 'prixVenteForce', 'prix_vente_force', 'margeAppliquee', 'article']) assert.ok(!cles.has(k), k);
      assert.equal(r.dictionnaire, 'absent');
      assert.equal(r.methode, 'trigrammes');
      assert.deepEqual(Object.keys(r).sort(), ['autres', 'candidats', 'choixFamilles', 'cle', 'decision', 'dictionnaire', 'etape', 'methode', 'ok', 'precision', 'prixIncertain', 'prixVente', 'quantite', 'quantiteIncertaine', 'question'].sort());
      for (const c of r.candidats) assert.deepEqual(Object.keys(c).sort(), ['articleId', 'libelle', 'pourquoi', 'prixVenteHT', 'score', 'unite']);
    }
  });
  test('M6.5 limite appliquée après le moteur : limite 1 et deux articles cités (proposer) → 2 candidats ; limite 1 et utiliser → 1', async () => {
    const { executer } = service({ base: fausseBase({ articles: LOT_PRISES() }) });
    const r = await executer(phrase('prise', { limite: 1 }));
    assert.equal(r.decision, 'proposer');
    assert.match(r.question, /Prise double.*Prise simple/);
    assert.equal(r.candidats.length, 2);
    const u = await executer(phrase('3 prises doubles', { limite: 1 }));
    assert.equal(u.decision, 'utiliser');
    assert.equal(u.candidats.length, 1);
  });
});

describe('M7 « 3 prises doubles »', () => {
  test('M7.1 quantité 3, premier candidat « Prise double » à 120 € HT, décision du moteur (utiliser)', async () => {
    const { executer } = service({ base: fausseBase({ articles: LOT_PRISES() }) });
    const r = await executer({ action: 'interpreter_phrase', phrase: '3 prises doubles' }, { voie: 'assistant_claude', email: EMAIL });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.quantite, 3);
    assert.equal(r.cle, 'prise double');
    assert.equal(r.candidats[0].libelle, 'Prise double');
    assert.equal(r.candidats[0].prixVenteHT, 120);
    assert.equal(r.decision, 'utiliser');
    assert.equal(r.question, '');
  });
});

describe('M11 plafonds d\'écriture (avantEcriture)', () => {
  test('M11.1 refus de la demande → jamais appelé ; accepté → une fois, avant d\'ouvrir la base ; lecture → jamais ; une erreur de plafond remonte telle quelle, base fermée', async () => {
    const ordre = [];
    const base = fausseBase();
    const sv = service({ base: { ...base, ouvrir: async () => { ordre.push('ouvrir'); return base.ouvrir(); } } });
    const assistant = { voie: 'assistant_claude', email: EMAIL, avantEcriture: async () => { ordre.push('plafond'); } };
    const r = await sv.s.executer(assistant, { action: 'creer_article', article: { libelle: 'x', prixAchat: 1, espace_id: 'pirate' } });
    assert.equal(r.ok, false);
    assert.deepEqual(ordre, []);
    assert.equal((await sv.s.executer(assistant, { action: 'creer_article', article: { libelle: 'Prise', unite: 'u', prixAchat: 1 } })).ok, true);
    assert.deepEqual(ordre, ['plafond', 'ouvrir']);
    ordre.length = 0;
    await sv.s.executer(assistant, { action: 'rechercher_articles', texte: 'prise' });
    await sv.s.executer(assistant, { action: 'interpreter_phrase', phrase: 'prise' });
    assert.deepEqual(ordre, ['ouvrir', 'ouvrir']);
    ordre.length = 0;
    class ErreurLimite extends Error { constructor() { super('Plafond atteint : 30 écritures par heure.'); this.name = 'ErreurLimite'; } }
    const plafond = new ErreurLimite();
    await assert.rejects(sv.s.executer({ ...assistant, avantEcriture: async () => { throw plafond; } }, { action: 'creer_article', article: { libelle: 'Prise', unite: 'u', prixAchat: 1 } }), (e) => e === plafond);
    assert.deepEqual(ordre, []);
    assert.equal(sv.evenements.at(-1).code, 'limite');
  });
});

describe('M12 signal et journal des voies d\'assistant', () => {
  test('M12.1 une écriture par l\'assistant : UN signal après commit ; les deux recherches : aucun ; journal sans texte cherché, phrase ni e-mail', async () => {
    const base = fausseBase({ articles: LOT_PRISES() });
    const sv = service({ base });
    const assistant = { voie: 'assistant_chatgpt', email: 'Lea@Exemple.fr' };
    assert.equal((await sv.s.executer(assistant, { action: 'creer_article', article: { libelle: 'Prise', unite: 'u', prixAchat: 1 } })).ok, true);
    assert.deepEqual(sv.signaux, [{ espace: ESPACE, objet: 'articles', apres: 'commit' }]);
    await sv.s.executer(assistant, { action: 'rechercher_articles', texte: 'prise secret@pirate.fr' });
    await sv.s.executer(assistant, { action: 'interpreter_phrase', phrase: '3 prises doubles pour secret@pirate.fr' });
    assert.equal(sv.signaux.length, 1);
    const journal = JSON.stringify(sv.evenements);
    for (const t of ['secret@pirate.fr', 'pirate', 'lea@', 'Lea@', 'prise']) assert.ok(!journal.includes(t), t);
    for (const e of sv.evenements) for (const k of Object.keys(e)) assert.ok(['action', 'statut', 'code', 'dureeMs'].includes(k), k);
    assert.deepEqual(sv.evenements.map((e) => [e.action, e.statut]), [['creer_article', 'ok'], ['rechercher_articles', 'ok'], ['interpreter_phrase', 'ok']]);
  });
});

// ———————————————————— PR 5-2 : prix d'achat réels (lien vers les articles internes des Achats, prix réel, alerte de hausse)

import {
  COLONNES_LIEN, COLONNES_REFERENCE, COLONNES_PRIX_REEL, COLONNES_PRIX_LIGNE, SEUIL_HAUSSE_PCT, alerteHausse, lireQuantite, RefusAnnule, DETAILS_P0001, CONTRAINTES_UNIQUES,
  CONTRAINTES_CHECK, CONTRAINTES_ETRANGERES, MESSAGE_REFERENCE_INTROUVABLE, MESSAGE_REFERENCE_INACTIVE, MESSAGE_LIEN_TEXTE, MESSAGE_LIEN_COMPOSE, MESSAGE_LIEN_ARTICLE_DESACTIVE,
  MESSAGE_LIEN_DOUBLON, MESSAGE_LIEN_ABSENT, MESSAGE_ARTICLE_LIE, MESSAGES_QUANTITE, MESSAGE_ATTENDU, MESSAGES_CONFLIT,
} from '../functions/src/base/devis-base.js';

describe('S21 prix réels (PR 5-2)', () => {
  test('S21.0 voies d\'assistant : les 6 actions du prix réel sont dans ACTIONS_ASSISTANT (PR 5-3) ; sans compte autorisé, refusées avant la base', async () => {
    const ACTIONS = ['lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens'];
    for (const a of ACTIONS) assert.ok(ACTIONS_ASSISTANT.includes(a), a);
    for (const voie of VOIES_ASSISTANT) {
      for (const action of ACTIONS) {
        let ouvertures = 0;
        const base = fausseBase();
        const sv = service({ base: { ...base, ouvrir: async () => { ouvertures += 1; return base.ouvrir(); } }, estCompteAutorise: async () => false });
        await assert.rejects(sv.s.executer({ voie, email: EMAIL }, { action }), (e) => e.code === 'acces_refuse', `${voie} ${action}`);
        assert.equal(ouvertures, 0, `${voie} ${action}`);
      }
    }
  });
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
    articleDe(AO, { libelle: 'Ouvrage', type: 'compose', prix_achat: null, code: null, famille_id: FO }),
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
    assert.deepEqual(verrou.valeurs.slice(0, 3), ['type01', AC, T0], 'mise à jour SANS changement (le type relu), avec la garde attendu');
  });

  test('S21.3 (R3) refus AVANT d\'écrire : quantité, article interne inconnu / invisible / désactivé, doublon, article texte / ouvrage / désactivé ; aucune écriture, aucun signal, le même attendu passe ensuite', async () => {
    const cas = [
      [{ quantite: 0 }, { quantite: MESSAGES_QUANTITE.positive }], [{ quantite: '-1' }, { quantite: MESSAGES_QUANTITE.positive }], [{ quantite: 'abc' }, { quantite: MESSAGES_QUANTITE.illisible }],
      [{ quantite: '1,1234567' }, { quantite: MESSAGES_QUANTITE.decimales }], [{ quantite: 1000001 }, { quantite: MESSAGES_QUANTITE.tropGrande }], [{ quantite: { x: 1 } }, { quantite: MESSAGES_QUANTITE.illisible }],
      [{ referenceId: RX }, { referenceId: MESSAGE_REFERENCE_INTROUVABLE }], [{ referenceId: ROFF }, { referenceId: MESSAGE_REFERENCE_INACTIVE }],
      [{ articleId: AT }, { general: MESSAGE_LIEN_TEXTE }], [{ articleId: AO }, { general: MESSAGE_LIEN_COMPOSE }], [{ articleId: AD }, { general: MESSAGE_LIEN_ARTICLE_DESACTIVE }],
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
      [leve({ code: 'P0001', detail: 'lien_article_compose' }), { general: MESSAGE_LIEN_COMPOSE }],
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
    const sql = b.journal.find((j) => j.sql.includes('from public."articles_reference"') && j.sql.includes('ilike')); // avant elle : les noms seuls (base/filtre-texte.js)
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

  // ———— PR 5-3 : les 6 actions ouvertes aux voies d'assistant (outils MCP du lien et du prix réel)

  const FAMILLES_FERMEES = ['creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart'];
  /** Une demande complète par action (correction 4 de la relecture Fable : une demande nue est refusée « introuvable » avant la base pour 4 des 6). */
  const DEMANDES_COMPLETES = [
    ['lister_references', () => ({ action: 'lister_references' }), () => base()],
    ['lire_prix_reel', () => ({ action: 'lire_prix_reel', id: AC }), () => base()],
    ['lister_liens', () => ({ action: 'lister_liens' }), () => base()],
    ['lier_reference', () => lier(), () => base()],
    ['modifier_lien', () => ({ action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '2', attendu: T0 }), () => base({ liens: [lienDe(L1, AC, R1)] })],
    ['delier_reference', () => ({ action: 'delier_reference', articleId: AC, referenceId: R1, attendu: T0 }), () => base({ liens: [lienDe(L1, AC, R1)] })],
  ];
  /** Le service avec un compteur d'ouvertures de la base et de lectures de la configuration, et l'ordre plafond / ouverture. */
  const compte = (b, options = {}) => {
    const etat = { ouvertures: 0, lectures: 0, ordre: [] };
    const sv = service({ base: { ...b, ouvrir: async () => { etat.ouvertures += 1; etat.ordre.push('ouvrir'); return b.ouvrir(); } }, config: async () => { etat.lectures += 1; return CONFIG; }, ...options });
    return { ...sv, etat };
  };
  const parOuDe = (b) => { const j = b.journal.find((x) => x.sql.startsWith('select set_config')); assert.ok(j, 'set_config posé'); return j.valeurs[4]; };

  test('L1.1 ACTIONS_ASSISTANT : exactement les 17 actions (limite 9 : + journal et restauration), gelée, incluse dans ACTIONS_DEVISBASE, aucune action de familles', () => {
    assert.deepEqual(ACTIONS_ASSISTANT, ['lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'lister_unites', 'rechercher_articles', 'interpreter_phrase',
      'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens', 'lire_journal_catalogue', 'restaurer_article']);
    assert.ok(Object.isFrozen(ACTIONS_ASSISTANT));
    for (const a of ACTIONS_ASSISTANT) assert.ok(ACTIONS_DEVISBASE.includes(a), a);
    for (const a of FAMILLES_FERMEES) assert.ok(!ACTIONS_ASSISTANT.includes(a), a);
  });

  test('L2.1 3 voies × 6 actions : compte autorisé et demande complète → ok, base ouverte une fois ; compte non autorisé (hors liste, sans e-mail, absent, qui lève) → acces_refuse, ni configuration ni base', async () => {
    for (const voie of VOIES_ASSISTANT) {
      for (const [action, demande, b] of DEMANDES_COMPLETES) {
        const sv = compte(b(), { estCompteAutorise: async (e) => e === EMAIL });
        const r = await sv.s.executer({ voie, email: EMAIL }, demande());
        assert.equal(r.ok, true, `${voie} ${action} : ${JSON.stringify(r)}`);
        assert.equal(sv.etat.ouvertures, 1, `${voie} ${action}`);
        const refus = [
          [{ voie, email: 'intrus@exemple.fr' }, async (e) => e === EMAIL],
          [{ voie }, async () => true],
          [{ voie, email: EMAIL }, null],
          [{ voie, email: EMAIL }, async () => { throw new Error('fiche illisible'); }],
        ];
        for (const [appelant, estCompteAutorise] of refus) {
          const non = compte(b(), { estCompteAutorise });
          await assert.rejects(non.s.executer(appelant, demande()), (e) => { assert.equal(e.code, 'acces_refuse'); assert.equal(e.message, MESSAGE_ACCES_REFUSE); return true; }, `${voie} ${action} ${JSON.stringify(appelant)}`);
          assert.equal(non.etat.ouvertures, 0, `${voie} ${action}`);
          assert.equal(non.etat.lectures, 0, `${voie} ${action} : configuration jamais lue`);
        }
      }
    }
  });

  test('L4.1 gestes par une voie d\'assistant : lier (assistant_claude), changer la quantité et délier (assistant_chatgpt) → rôle porte, par_ou de la voie, plafond une fois avant la base, un signal après commit', async () => {
    const cas = [
      ['assistant_claude', 'assistant:claude', lier(T0, { quantite: '25' }), () => base(), (b) => assert.deepEqual(lignesInserees(b), [{ article_vente_id: AC, article_reference_id: R1, quantite_vente_par_reference: 25 }])],
      ['assistant_chatgpt', 'assistant:chatgpt', { action: 'modifier_lien', articleId: AC, referenceId: R1, quantite: '30', attendu: T0 }, () => base({ liens: [lienDe(L1, AC, R1, 25)] }),
        (b) => assert.deepEqual(majDe(b, 'articles_vente_references')[0].valeurs.slice(0, 2), [30, L1])],
      ['assistant_chatgpt', 'assistant:chatgpt', { action: 'delier_reference', articleId: AC, referenceId: R1, attendu: T0 }, () => base({ liens: [lienDe(L1, AC, R1, 25)] }),
        (b) => assert.equal(b.tables.articles_vente_references[0].actif, false)],
    ];
    for (const [voie, parOu, demande, b0, verifier] of cas) {
      const b = b0();
      const sv = compte(b);
      const r = await sv.s.executer({ voie, email: EMAIL, avantEcriture: async () => { sv.etat.ordre.push('plafond'); } }, demande);
      assert.equal(r.ok, true, `${demande.action} : ${JSON.stringify(r)}`);
      assert.deepEqual(sv.etat.ordre, ['plafond', 'ouvrir'], demande.action);
      assert.equal(b.sqls()[0], 'begin');
      assert.equal(b.sqls()[1], 'set local role porte');
      assert.equal(parOuDe(b), parOu, demande.action);
      assert.deepEqual(sv.signaux.map((x) => [x.objet, x.apres]), [['articles', 'commit']], demande.action);
      verifier(b);
    }
  });

  test('L5.1 cas d\'erreur par une voie d\'assistant : attendu mal formé (sans base ni plafond), quantité 0, article interne désactivé, attendu périmé (conflit) ; rien n\'est inséré, aucun signal', async () => {
    const appelant = (sv) => ({ voie: 'assistant_claude', email: EMAIL, avantEcriture: async () => { sv.etat.ordre.push('plafond'); } });
    // (a) attendu mal formé : refusé par le service avant la base, plafond jamais réservé
    const a = compte(base());
    assert.deepEqual(await a.s.executer(appelant(a), lier('pas-une-date')), { ok: false, erreurs: { attendu: MESSAGE_ATTENDU } });
    assert.deepEqual(a.etat.ordre, []);
    assert.equal(a.etat.ouvertures, 0);
    // (b), (c), (d) : refus rendu par la transaction, APRÈS le plafond (comportement de la porte depuis la PR 4)
    const cas = [
      [lier(T0, { quantite: '0' }), (r) => assert.equal(r.erreurs.quantite, MESSAGES_QUANTITE.positive)],
      [lier(T0, { referenceId: ROFF }), (r) => assert.equal(r.erreurs.referenceId, MESSAGE_REFERENCE_INACTIVE)],
      [lier('2026-11-27T08:00:00.000Z'), (r) => assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: MESSAGES_CONFLIT.articles_vente.conflit } })],
    ];
    for (const [demande, verifier] of cas) {
      const b = base();
      const sv = compte(b);
      const r = await sv.s.executer(appelant(sv), demande);
      assert.equal(r.ok, false, JSON.stringify(demande));
      verifier(r);
      assert.equal(lignesInserees(b).length, 0, JSON.stringify(demande));
      assert.equal(sv.signaux.length, 0, JSON.stringify(demande));
      assert.equal(sv.etat.ordre.filter((x) => x === 'plafond').length, 1, JSON.stringify(demande));
    }
  });

  test('L6.1 les 3 lectures par une voie d\'assistant : begin read only, plafond jamais réservé, aucun signal, aucun identifiant interdit', async () => {
    const donnees = () => base({ liens: [lienDe(L1, AC, R1, 25), lienDe(L2, AP, R2, 1)], resumes: [resumeDe(AC)], detail: [detailDe(AC, 1)] });
    for (const demande of [{ action: 'lister_references' }, { action: 'lire_prix_reel', id: AC }, { action: 'lister_liens' }]) {
      const b = donnees();
      const sv = compte(b);
      const r = await sv.s.executer({ voie: 'assistant_chatgpt', email: EMAIL, avantEcriture: async () => { sv.etat.ordre.push('plafond'); } }, demande);
      assert.equal(r.ok, true, `${demande.action} : ${JSON.stringify(r)}`);
      assert.equal(b.sqls()[0], 'begin read only', demande.action);
      assert.deepEqual(sv.etat.ordre, ['ouvrir'], demande.action);
      assert.equal(sv.signaux.length, 0, demande.action);
      if (demande.action !== 'lister_references') sansIdInterdit(r);
    }
  });
});

describe('A50-E1 même prix partout', () => {
  test('A50-E1.8 avec 25 % en calcul comptable, interpreter_phrase et rechercher_articles donnent le même prix que lister_articles', async () => {
    const reglages = async () => ({ marge: 25, modeMarge: 'marge_vente' });
    const { executer } = service({ base: fausseBase({ articles: LOT_PRISES() }), lireReglagesMarge: reglages });
    const l = await executer({ action: 'lister_articles' });
    const double = l.articles.find((a) => a.libelle === 'Prise double');
    assert.ok(double, JSON.stringify(l));
    const attendu = double.prixVente;
    assert.notEqual(attendu, 120, 'le réglage s\'applique');
    const r = await executer({ action: 'rechercher_articles', texte: 'prise' });
    assert.equal(r.articles.find((a) => a.id === double.id).prixVente, attendu);
    const p = await executer({ action: 'interpreter_phrase', phrase: '3 prises doubles' });
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.equal(p.candidats.find((c) => c.articleId === double.id).prixVenteHT, attendu);
  });
});

// ———————————————————— Limite 9 du mode SQL (30/11/2026) : journal du catalogue (lire_journal_catalogue) et restauration d'une fiche (restaurer_article)

const Q1 = '2026-11-29T09:00:00.100Z';
const Q2 = '2026-11-29T08:00:00.200Z';
const Q3 = '2026-11-29T07:00:00.300Z';
/** Une ligne de journal_modifications (copies complètes to_jsonb, avec les colonnes internes qui ne doivent jamais sortir). */
const ligneJ = (id, champs = {}) => ({
  id: String(id), table_nom: 'articles_vente', enregistrement_id: A1, action: 'update', qui: EMAIL, qui_id: null, quand: Q1, par_ou: 'ecran', espace_id: ESPACE, ...champs,
});
const copieArticle = (champs = {}) => ({ ...articleDe(A1), libelle_normalise: 'carrelage 60x60', code_normalise: 'car60', modifie_par: EMAIL, archive_le: null, ...champs });
/** Article A1 modifié à l'écran : prix d'achat 100 → 120 (la ligne 7 du journal). */
const scenarioPrix = ({ actuel = {}, journal = {} } = {}) => {
  const base = fausseBase({
    articles: [articleDe(A1, { prix_achat: '120.00', ...actuel })], // `pg` rend un numeric en texte
    lignesJournal: [ligneJ(7, { avant: copieArticle({ prix_achat: 100 }), apres: copieArticle({ prix_achat: 120 }), ...journal })],
  });
  return service({ base });
};

describe('L9 journal du catalogue et restauration d\'une fiche (limite 9)', () => {
  test('9-7 aperçu (par défaut) : le patch revient à la valeur d\'avant (prixAchat 120 → 100), rien n\'est écrit, transaction en lecture', async () => {
    const { executer, base, signaux } = scenarioPrix();
    const r = await executer({ action: 'restaurer_article', journalId: '7' });
    assert.deepEqual(r, { ok: true, apercu: true, journalId: '7', articleId: A1, patch: { prixAchat: 100 }, forcer: false });
    assert.equal(ecritures(base).length, 0);
    assert.equal(signaux.length, 0);
    assert.equal(base.tables.articles_vente[0].prix_achat, '120.00');
  });
  test('9-7 apercu: false : l\'article revient à 100 par le chemin de modifier_article (garde « modifié entre-temps »), signal « articles »', async () => {
    const { executer, base, signaux } = scenarioPrix();
    const r = await executer({ action: 'restaurer_article', journalId: 7, apercu: false }); // un id en nombre est accepté
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.apercu, false);
    assert.deepEqual(r.patch, { prixAchat: 100 });
    assert.equal(r.article.prixAchat, 100);
    assert.equal(base.tables.articles_vente[0].prix_achat, 100);
    const maj = ecritures(base);
    assert.equal(maj.length, 1);
    assert.match(maj[0], /^update public\."articles_vente"/);
    assert.match(maj[0], /"modifie_le" >= \$\d+ and "modifie_le" < \$\d+/);
    assert.equal(signaux.length, 1);
  });
  test('9-7 champs ET actif : deux écritures dans la même transaction, la seconde avec l\'attendu rendu par la première', async () => {
    const base = fausseBase({
      articles: [articleDe(A1, { prix_achat: '120', actif: false })],
      lignesJournal: [ligneJ(8, { avant: copieArticle({ prix_achat: 100, actif: true }), apres: copieArticle({ prix_achat: 120, actif: false }) })],
    });
    const { executer } = service({ base });
    const apercu = await executer({ action: 'restaurer_article', journalId: '8' });
    assert.deepEqual([apercu.patch, apercu.actif], [{ prixAchat: 100 }, true]);
    const r = await executer({ action: 'restaurer_article', journalId: '8', apercu: false });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(base.tables.articles_vente[0].prix_achat, 100);
    assert.equal(base.tables.articles_vente[0].actif, true);
    const maj = base.journal.filter((j) => /^update /.test(j.sql));
    assert.equal(maj.length, 2);
    assert.ok(maj[1].valeurs.includes('2026-11-28T10:05:00.456Z'), 'attendu de la 2e écriture = modifie_le rendu par la 1re');
  });
  test('9-7 même normalisation : numeric de pg en texte (« 100.00 ») et nombre du jsonb (100) sont égaux ; texte vide = null', () => {
    assert.deepEqual(etatPourRestaurer({ prix_achat: '100.00', code: '', actif: true }), etatPourRestaurer({ prix_achat: 100, code: null }));
  });
  test('9-8 article changé depuis l\'opération : refus « conflit », rien d\'écrit ; avec forcer, la restauration passe', async () => {
    const { executer, base } = scenarioPrix({ actuel: { libelle: 'Carrelage changé depuis' } });
    const r = await executer({ action: 'restaurer_article', journalId: '7', apercu: false });
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: MESSAGE_RESTAURER_CONFLIT } });
    assert.equal(ecritures(base).length, 0);
    const f = await executer({ action: 'restaurer_article', journalId: '7', apercu: false, forcer: true });
    assert.equal(f.ok, true, JSON.stringify(f));
    assert.equal(f.forcer, true);
    assert.deepEqual(f.patch, { libelle: 'Carrelage 60x60', prixAchat: 100 });
    assert.equal(base.tables.articles_vente[0].libelle, 'Carrelage 60x60');
  });
  test('9-8 article déjà dans l\'état d\'avant : refus « deja », rien d\'écrit', async () => {
    const { executer, base } = scenarioPrix({ actuel: { prix_achat: '100' } });
    const r = await executer({ action: 'restaurer_article', journalId: '7', apercu: false, forcer: true });
    assert.deepEqual(r, { ok: false, code: 'deja', erreurs: { general: MESSAGE_RESTAURER_DEJA } });
    assert.equal(ecritures(base).length, 0);
  });
  for (const table of ['familles_articles', 'articles_vente_composants', 'articles_vente_references']) {
    test(`9-9 ligne de ${table} : refus clair, rien d'écrit`, async () => {
      const { executer, base } = scenarioPrix({ journal: { table_nom: table } });
      const r = await executer({ action: 'restaurer_article', journalId: '7', apercu: false });
      assert.deepEqual(r, { ok: false, erreurs: { general: MESSAGE_RESTAURER_TABLE } });
      assert.equal(ecritures(base).length, 0);
    });
  }
  test('9-9 ligne de création : refus (on désactive l\'article), rien d\'écrit', async () => {
    const { executer, base } = scenarioPrix({ journal: { action: 'insert', avant: null } });
    assert.deepEqual(await executer({ action: 'restaurer_article', journalId: '7', apercu: false }), { ok: false, erreurs: { general: MESSAGE_RESTAURER_CREATION } });
    assert.equal(ecritures(base).length, 0);
  });
  test('9-9 ligne sans état d\'avant : refus, rien d\'écrit', async () => {
    const { executer, base } = scenarioPrix({ journal: { avant: null } });
    assert.deepEqual(await executer({ action: 'restaurer_article', journalId: '7', apercu: false }), { ok: false, erreurs: { general: MESSAGE_RESTAURER_SANS_AVANT } });
    assert.equal(ecritures(base).length, 0);
  });
  test('9-9 prix de vente forcé différent : refus, rien d\'écrit', async () => {
    const { executer, base } = scenarioPrix({ actuel: { prix_vente_force: '150' }, journal: { apres: copieArticle({ prix_achat: 120, prix_vente_force: 150 }) } });
    assert.deepEqual(await executer({ action: 'restaurer_article', journalId: '7', apercu: false }), { ok: false, erreurs: { general: MESSAGE_RESTAURER_PRIX_FORCE } });
    assert.equal(ecritures(base).length, 0);
  });
  test('9-9 ligne d\'un AUTRE espace (invisible par la sécurité par ligne) ou id inconnu : « introuvable », rien d\'écrit', async () => {
    const { executer, base } = scenarioPrix();
    assert.deepEqual(await executer({ action: 'restaurer_article', journalId: '999', apercu: false }), { ok: false, code: 'introuvable', erreurs: { general: MESSAGE_JOURNAL_INTROUVABLE } });
    for (const journalId of ['abc', '0', '-1', '1.5', '', null, 1.5, '12345678901234567890']) {
      const r = await executer({ action: 'restaurer_article', journalId, apercu: false });
      assert.equal(r.code, 'introuvable', JSON.stringify(journalId));
    }
    assert.equal((await executer({ action: 'restaurer_article', journalId: '7', apercu: 'non' })).ok, false);
    assert.equal(ecritures(base).length, 0);
  });
  test('9-9 article disparu ou l\'enregistrement n\'est pas un uuid : « introuvable »', async () => {
    const { executer } = scenarioPrix({ journal: { enregistrement_id: uuid(77) } });
    assert.equal((await executer({ action: 'restaurer_article', journalId: '7' })).code, 'introuvable');
  });
  test('9-9 voie d\'assistant : les gardes de modifier_article restent (un article ne repasse pas en ouvrage par l\'assistant), rien d\'écrit', async () => {
    const base = fausseBase({
      articles: [articleDe(A1, { type: 'type01', famille_id: F1 })],
      lignesJournal: [ligneJ(9, { avant: copieArticle({ type: 'compose', famille_id: FO }), apres: copieArticle({ type: 'type01', famille_id: F1 }) })],
    });
    const { executer } = service({ base });
    const r = await executer({ action: 'restaurer_article', journalId: '9', apercu: false }, { voie: 'assistant_claude', email: EMAIL });
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.equal(ecritures(base).length, 0);
  });

  test('9-11 listes fermées : journal_modifications lu seulement ; aucune action n\'écrit le journal ni source_devis', () => {
    assert.ok(LECTURES_DEVISBASE.includes('journal_modifications'));
    for (const t of ['journal_modifications', 'source_devis']) {
      assert.ok(!ECRITURES_DEVISBASE.includes(t), t);
      assert.ok(!LECTURES_DEVISBASE.includes('source_devis'));
    }
    assert.deepEqual([...TABLES_JOURNAL_CATALOGUE], ['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references']);
    assert.deepEqual(CLES_DEMANDE.lire_journal_catalogue, ['avant', 'limite', 'articleId']);
    assert.deepEqual(CLES_DEMANDE.restaurer_article, ['journalId', 'apercu', 'forcer']);
    assert.ok(ACTIONS_LECTURE.includes('lire_journal_catalogue') && !ACTIONS_LECTURE.includes('restaurer_article'));
    // Correction 3 de la relecture Fable : l'assistant lit le journal (profil complet, côté MCP) et peut restaurer une fiche.
    assert.ok(ACTIONS_ASSISTANT.includes('lire_journal_catalogue') && ACTIONS_ASSISTANT.includes('restaurer_article'));
    assert.ok(Object.isFrozen(TABLES_JOURNAL_CATALOGUE) && Object.isFrozen(COLONNES_JOURNAL) && Object.isFrozen(CLES_JOURNAL_PAR_TABLE));
    assert.ok(!COLONNES_JOURNAL.includes('espace_id') && !COLONNES_JOURNAL.includes('qui_id'));
  });
  test('9-11 requête forgée : clé inconnue (table, filtres…) refusée avant la base ; une ligne d\'une autre table n\'est jamais rendue', async () => {
    const autre = ligneJ(5, { table_nom: 'factures', enregistrement_id: uuid(50), avant: { numero: 'F-1' }, apres: { numero: 'F-2' } });
    const base = fausseBase({ lignesJournal: [ligneJ(6, { avant: copieArticle(), apres: copieArticle() }), autre] });
    const { executer } = service({ base });
    for (const forge of [{ table: 'factures' }, { filtres: [['table_nom', 'eq.factures']] }, { tables: ['factures'] }]) {
      const r = await executer({ action: 'lire_journal_catalogue', ...forge });
      assert.equal(r.ok, false, JSON.stringify(forge));
      assert.ok(Object.keys(r.erreurs).some((k) => k in forge), JSON.stringify(r.erreurs));
    }
    const sql = base.journal.filter((j) => j.sql.includes('journal_modifications'));
    assert.equal(sql.length, 0);
    // Même si la base rendait une ligne d'une autre table (le faux pg filtre `= any`, ici contourné par articleId absent : on appelle la fonction pure)
    assert.equal(ligneJournalRendue(autre), null);
    const r = await executer({ action: 'lire_journal_catalogue' });
    assert.deepEqual(r.lignes.map((l) => l.id), ['6']);
    const lu = base.journal.find((j) => j.sql.includes('journal_modifications'));
    assert.match(lu.sql, /"table_nom" = any\(\$1\)/);
    assert.deepEqual(lu.valeurs[0], [...TABLES_JOURNAL_CATALOGUE]);
    assert.ok(!/"espace_id"|"qui_id"/.test(lu.sql.split(' from ')[0]), 'colonnes lues : jamais espace_id ni qui_id');
    // La table est lue en lecture seule (transaction de lecture) : aucun insert/update.
    assert.equal(ecritures(base).length, 0);
  });
  test('9-11 liste blanche des colonnes : avant / apres ne gardent que les colonnes déjà rendues par le service (jamais espace_id, *_normalise, cree_par…)', async () => {
    const base = fausseBase({ lignesJournal: [ligneJ(6, { avant: copieArticle({ prix_achat: 100 }), apres: copieArticle({ prix_achat: 120 }) })] });
    const r = await service({ base }).executer({ action: 'lire_journal_catalogue' });
    const [l] = r.lignes;
    assert.deepEqual(Object.keys(l), ['id', 'table', 'enregistrementId', 'action', 'qui', 'parOu', 'quand', 'avant', 'apres']);
    for (const copie of [l.avant, l.apres]) {
      for (const interdit of ['espaceId', 'espace_id', 'libelleNormalise', 'codeNormalise', 'creePar', 'modifiePar', 'parOu', 'archiveLe']) assert.ok(!(interdit in copie), interdit);
      assert.ok(Object.keys(copie).every((k) => COLONNES_ARTICLE.map((c) => c.replace(/_(\w)/g, (_, x) => x.toUpperCase())).includes(k)), Object.keys(copie).join());
    }
    assert.equal(l.avant.prixAchat, 100);
    assert.equal(l.apres.prixAchat, 120);
    assert.equal(l.quand, Q1);
    assert.equal(l.qui, EMAIL);
  });
  test('9-11 lire_journal_catalogue : articleId filtre la fiche de cet article ; limite hors bornes et curseur mal formé refusés', async () => {
    const base = fausseBase({ lignesJournal: [ligneJ(6, { avant: copieArticle(), apres: copieArticle() }), ligneJ(5, { enregistrement_id: uuid(12), quand: Q2 }), ligneJ(4, { table_nom: 'familles_articles', enregistrement_id: F1, quand: Q3 })] });
    const { executer } = service({ base });
    assert.deepEqual((await executer({ action: 'lire_journal_catalogue', articleId: A1 })).lignes.map((l) => l.id), ['6']);
    assert.deepEqual((await executer({ action: 'lire_journal_catalogue' })).lignes.map((l) => l.id), ['6', '5', '4']);
    for (const d of [{ limite: 0 }, { limite: LIMITE_JOURNAL + 1 }, { limite: 1.5 }, { avant: 'hier' }, { avant: '2026-11-29T09:00:00Z' }, { articleId: 'pas-un-uuid' }]) {
      assert.equal((await executer({ action: 'lire_journal_catalogue', ...d })).ok, false, JSON.stringify(d));
    }
  });
  test('9-11 frontière de page : une écriture (même qui, même milliseconde) n\'est jamais coupée entre deux pages ; curseur = cette milliseconde', async () => {
    // 5 lignes, du plus récent au plus ancien ; les lignes 3, 2 et 1 viennent d'UN même appel (même milliseconde Q2).
    const lignes = [ligneJ(10, { quand: Q1 }), ligneJ(9, { quand: Q1, table_nom: 'familles_articles', enregistrement_id: F1 }), ligneJ(3, { quand: Q2 }), ligneJ(2, { quand: Q2, table_nom: 'articles_vente_composants' }), ligneJ(1, { quand: Q3 })];
    const base = fausseBase({ lignesJournal: lignes });
    const { executer } = service({ base });
    const p1 = await executer({ action: 'lire_journal_catalogue', limite: 3 });
    assert.deepEqual(p1.lignes.map((l) => l.id), ['10', '9', '3', '2'], 'la milliseconde Q2 est relue en entier');
    assert.equal(p1.fini, false);
    assert.equal(p1.avant, Q2);
    const p2 = await executer({ action: 'lire_journal_catalogue', limite: 3, avant: p1.avant });
    assert.deepEqual(p2.lignes.map((l) => l.id), ['1']);
    assert.equal(p2.fini, true);
    assert.equal(p2.avant, null);
  });
  test('9-11 frontière : plus de 1000 lignes dans la même milliseconde (relue par lots de 1000, rien n\'est coupé)', async () => {
    // Fable (PR 874) : une seule relecture limitée à 1000 lignes aurait tronqué en silence une milliseconde plus grosse.
    const meme = Array.from({ length: 2003 }, (_, k) => ligneJ(3000 - k, { quand: Q2 }));
    const base = fausseBase({ lignesJournal: [ligneJ(5000, { quand: Q1 }), ...meme, ligneJ(1, { quand: Q3 })] });
    const { executer } = service({ base });
    const p1 = await executer({ action: 'lire_journal_catalogue', limite: 2 });
    assert.equal(p1.lignes.length, 1 + 2003);
    assert.deepEqual(new Set(p1.lignes.slice(1).map((l) => l.id)), new Set(meme.map((l) => l.id)));
    assert.equal(p1.avant, Q2);
    assert.equal(base.sqls().filter((x) => x.startsWith('select ') && x.includes('from public."journal_modifications"')).length, 1 + 3, 'la milliseconde Q2 est relue en 3 lots (1000, 1000, 3)');
    const p2 = await executer({ action: 'lire_journal_catalogue', limite: 2, avant: p1.avant });
    assert.deepEqual(p2.lignes.map((l) => l.id), ['1']);
    assert.equal(p2.fini, true);
  });
  test('9-7 aperçu : mêmes contrôles que l\'écriture (lecture seule) ; un aperçu ne dit jamais OK pour une restauration qui sera refusée', async () => {
    // Assistant : l'article ne repasse pas en ouvrage, même en aperçu.
    const b1 = fausseBase({
      articles: [articleDe(A1, { type: 'type01', famille_id: F1 })],
      lignesJournal: [ligneJ(9, { avant: copieArticle({ type: 'compose', famille_id: FO }), apres: copieArticle({ type: 'type01', famille_id: F1 }) })],
    });
    const r1 = await service({ base: b1 }).executer({ action: 'restaurer_article', journalId: '9' }, { voie: 'assistant_claude', email: EMAIL });
    assert.deepEqual(r1, { ok: false, erreurs: { familleId: MESSAGE_COMPOSE_ECRAN } });
    assert.equal(ecritures(b1).length, 0);
    // Écran : un article lié à des articles internes ne redevient pas texte, même en aperçu.
    const b2 = fausseBase({
      articles: [articleDe(A1, { type: 'type01', famille_id: F1 })],
      liens: [{ id: uuid(40), article_vente_id: A1, article_reference_id: uuid(41), quantite_vente_par_reference: 1, actif: true, modifie_le: T0, espace_id: ESPACE, par_ou: 'ecran' }],
      lignesJournal: [ligneJ(10, { avant: copieArticle({ type: 'texte', famille_id: F2 }), apres: copieArticle({ type: 'type01', famille_id: F1 }) })],
    });
    const r2 = await service({ base: b2 }).executer({ action: 'restaurer_article', journalId: '10' });
    assert.deepEqual(r2, { ok: false, erreurs: { familleId: MESSAGE_ARTICLE_LIE } });
    assert.equal(ecritures(b2).length, 0);
    // Même chose avec apercu: false : la réponse est identique.
    assert.deepEqual(await service({ base: b2 }).executer({ action: 'restaurer_article', journalId: '10', apercu: false }), r2);
  });
  test('9-10 voie n8n (ou inconnue) : lire_journal_catalogue et restaurer_article refusés par la porte, base jamais ouverte', async () => {
    for (const voie of ['n8n', 'navigateur_faux', undefined]) {
      const { executer, base } = scenarioPrix();
      for (const demande of [{ action: 'lire_journal_catalogue' }, { action: 'restaurer_article', journalId: '7', apercu: false }]) {
        await rejette(executer(demande, { voie, email: EMAIL }), 'voie_refusee');
      }
      assert.equal(base.journal.length, 0, String(voie));
    }
  });
  test('9-10 voies d\'assistant : le journal se lit (profil complet côté MCP), la restauration écrit avec par_ou de l\'assistant', async () => {
    const { executer, base } = scenarioPrix();
    assert.equal((await executer({ action: 'lire_journal_catalogue' }, { voie: 'assistant_claude', email: EMAIL })).ok, true);
    const r = await executer({ action: 'restaurer_article', journalId: '7', apercu: false }, { voie: 'assistant_chatgpt', email: EMAIL });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(base.journal.some((j) => j.sql.includes("set_config('app.par_ou'") && j.valeurs?.includes?.('assistant:chatgpt')), 'par_ou de l\'assistant posé');
  });
});

// ———————————————————— Essai à blanc (décision de Jérôme du 04/12/2026 ; règles dans functions/src/base/porte-base.js, tests de la porte : base-porte-essai-a-blanc.test.js)
// « jerome@exemple.fr » est une adresse INVENTÉE qui joue le compte de Jérôme (la vraie liste est injectée dans functions/src/index.js).
describe('EB11 Devis : essai à blanc (rollback, pas de signal, deux verrous)', () => {
  const JEROME = 'jerome@exemple.fr';
  const MENTIONS_J = { email: JEROME, email_verified: true, role: 'authenticated', espace_base: ESPACE };
  const CONFIG_OUVERTE = validerConfiguration(JSON.stringify({
    instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
    bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [], essai_a_blanc: true,
  }));
  const ARTICLE = { action: 'creer_article', article: { libelle: 'Article à blanc', unite: 'u', prixAchat: 100, familleId: F1A, code: 'C-BLANC' } };
  const fabriquer = ({ config = CONFIG_OUVERTE, comptes = [JEROME] } = {}) => {
    const base = fausseBase();
    const signaux = [];
    const s = creerDevisBase({ lireConfiguration: async () => config, ouvrirConnexion: base.ouvrir, estCompteAutorise: async () => true, signaler: async (e, o) => { signaux.push(o); }, ...(comptes ? { comptesEssaiABlanc: comptes } : {}) });
    return { base, signaux, s };
  };
  const fins = (base) => base.sqls().filter((x) => x === 'commit' || x === 'rollback');

  test('EB11.1 à blanc (compte de Jérôme, maison ouverte) : l\'article est inséré dans la transaction puis ANNULÉ (rollback), AUCUN signal, réponse a_blanc: true', async () => {
    const { base, signaux, s } = fabriquer();
    const r = await s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J, aBlanc: true }, ARTICLE);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.a_blanc, true);
    assert.equal(r.article.libelle, 'Article à blanc');
    assert.ok(base.sqls().some((x) => x.startsWith('insert into public."articles_vente"')), 'le travail est fait');
    assert.deepEqual(fins(base), ['rollback']);
    assert.equal(signaux.length, 0);
  });
  test('EB11.2 sans aBlanc : commit, un signal, pas de a_blanc (rien ne change)', async () => {
    const { base, signaux, s } = fabriquer();
    const r = await s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J }, ARTICLE);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.a_blanc, undefined);
    assert.deepEqual(fins(base), ['commit']);
    assert.equal(signaux.length, 1);
  });
  test('EB11.3 refus sans le champ du secret (la vraie maison) : essai_a_blanc_refuse, aucune base ouverte, rien fait pour de vrai', async () => {
    const { base, signaux, s } = fabriquer({ config: CONFIG });
    await rejette(s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J, aBlanc: true }, ARTICLE), 'essai_a_blanc_refuse');
    assert.equal(base.journal.length, 0);
    assert.equal(signaux.length, 0);
  });
  test('EB11.4 refus pour chaque identité interdite : éditeur et lecteur d\'un client, les trois voies d\'assistant (même au nom de Jérôme), liste des comptes absente', async () => {
    const cas = [
      [{ voie: 'navigateur', email: EMAIL, mentions: MENTIONS }, {}],                                         // éditeur d'un client
      [{ voie: 'navigateur', email: 'max@exemple.fr', mentions: { ...MENTIONS, email: 'max@exemple.fr' } }, {}], // lecteur d'un client
      ...VOIES_ASSISTANT.map((voie) => [{ voie, email: JEROME }, {}]),
      [{ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J }, { comptes: null }],                       // liste non injectée : personne
    ];
    assert.equal(VOIES_ASSISTANT.length, 3);
    for (const [appelant, options] of cas) {
      const { base, signaux, s } = fabriquer(options);
      await rejette(s.executer({ ...appelant, aBlanc: true }, ARTICLE), 'essai_a_blanc_refuse');
      assert.equal(base.journal.length, 0, JSON.stringify(appelant));
      assert.equal(signaux.length, 0);
    }
  });
  test('EB11.6 à blanc, demande refusée AVANT la base (clé non modifiable) : la réponse de refus porte a_blanc: true, aucune base ouverte ; sans le mode : pas de a_blanc', async () => {
    const demande = { ...ARTICLE, voie: 'assistant' };
    const { base, signaux, s } = fabriquer();
    const r = await s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J, aBlanc: true }, demande);
    assert.deepEqual(r, { ok: false, erreurs: { voie: 'Champ non modifiable.' }, a_blanc: true });
    assert.equal(base.journal.length, 0);
    assert.equal(signaux.length, 0);
    const reel = fabriquer();
    assert.deepEqual(await reel.s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J }, demande), { ok: false, erreurs: { voie: 'Champ non modifiable.' } });
  });
  test('EB11.7 à blanc, refus de la base traduit en réponse (23503, famille introuvable) : la réponse porte a_blanc: true, rollback, pas de signal ; sans le mode : pas de a_blanc', async () => {
    const err = () => Object.assign(new Error('insert or update violates foreign key'), { code: '23503', constraint: 'articles_vente_famille_fk' });
    const avecErreur = () => {
      const base = fausseBase({ erreur: (sql) => (sql.startsWith('insert') ? err() : null) });
      const signaux = [];
      const s = creerDevisBase({ lireConfiguration: async () => CONFIG_OUVERTE, ouvrirConnexion: base.ouvrir, estCompteAutorise: async () => true, signaler: async (e, o) => { signaux.push(o); }, comptesEssaiABlanc: [JEROME] });
      return { base, signaux, s };
    };
    const demande = { action: 'creer_article', article: { libelle: 'x', unite: 'u', prixAchat: 1, familleId: F1 } };
    const a = avecErreur();
    const r = await a.s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J, aBlanc: true }, demande);
    assert.deepEqual(r, { ok: false, erreurs: { familleId: 'Famille introuvable.' }, a_blanc: true });
    assert.deepEqual(fins(a.base), ['rollback']);
    assert.equal(a.signaux.length, 0);
    const b = avecErreur();
    assert.deepEqual(await b.s.executer({ voie: 'navigateur', email: JEROME, mentions: MENTIONS_J }, demande), { ok: false, erreurs: { familleId: 'Famille introuvable.' } });
  });
  test('EB11.5 fonction appelable : le mode vient de l\'EN-TÊTE de la requête HTTP, jamais de `data` ; valeur invalide → invalid-argument, service jamais appelé ; refus du service → permission-denied', async () => {
    const recus = [];
    const espion = { executer: async (appelant) => { recus.push([appelant.aBlanc, appelant.voie]); return { ok: true }; } };
    const appel = creerAppelDevisBase({ service: espion, lireReglage: async () => ({ etat: 'present', brut: ['devisbase'] }), comptes: [JEROME], allume: () => true });
    const avec = (entetes, data) => ({ ...requete(MENTIONS_J, data), rawRequest: { headers: entetes } });
    await appel(avec({ 'x-porte-essai-a-blanc': 'true' }, { action: 'lister_familles' }));
    await appel(avec({}, { action: 'lister_familles', aBlanc: true, a_blanc: true }));   // dans `data` : aucun effet sur l'appelant
    await appel(requete(MENTIONS_J, { action: 'lister_familles' }));                      // pas de requête HTTP brute : pas de mode
    assert.deepEqual(recus, [[true, 'navigateur'], [undefined, 'navigateur'], [undefined, 'navigateur']]);
    await assert.rejects(appel(avec({ 'x-porte-essai-a-blanc': 'oui' }, { action: 'lister_familles' })), codeHttps('invalid-argument'));
    assert.equal(recus.length, 3, 'en-tête invalide : le service n\'est pas appelé (jamais « pour de vrai » à la place)');
    // le vrai service derrière la fonction : maison fermée → permission-denied, rien d'ouvert
    const { base, s } = fabriquer({ config: CONFIG });
    const vrai = creerAppelDevisBase({ service: s, lireReglage: async () => ({ etat: 'present', brut: ['devisbase'] }), comptes: [JEROME], allume: () => true });
    await assert.rejects(vrai(avec({ 'x-porte-essai-a-blanc': 'true' }, ARTICLE)), codeHttps('permission-denied'));
    assert.equal(base.journal.length, 0);
  });
});
