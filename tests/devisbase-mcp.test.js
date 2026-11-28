// Devis 0.2.0, PR 4 (28/11/2026) : les outils MCP du catalogue de vente (functions/src/mcp/outils/devis-base.js, OUTILS_DEVISBASE), proposés seulement dans une maison
// dont reglages_maison/ecran liste « devisbase ». Règle « une porte par action » : chaque outil appelle UNE action du service (le même que l'écran) ; ici, le vrai serveur MCP
// (creerGestionnaire) avec un faux service qui note ses appels, ou le vrai service avec un faux `pg`. Le service lui-même : tests/devisbase-service.test.js.
// Tout en mémoire : aucun service Google, adresses inventées en exemple.test.
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { OUTILS, annotationsDe } from '../functions/src/mcp/outils/index.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { OUTILS_DEVISBASE, voieDeLAssistant, MESSAGE_DEVISBASE_PAS_BRANCHE } from '../functions/src/mcp/outils/devis-base.js';
import { creerDevisBase, CHAMPS_ARTICLE_ECRIVABLES, ACTIONS_LECTURE, ACTIONS_DEVISBASE, CLES_DEMANDE, MESSAGE_ACCES_REFUSE, ACTIONS_ASSISTANT } from '../functions/src/base/devis-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const JETON = `cia_${'B'.repeat(43)}`;
const OAUTH_LEA = 'oauth-lea-essai';
const EMAIL = 'lea@exemple.test';
const NOMS = ['lister_articles_vente', 'lire_article_vente', 'chercher_article_vente', 'rechercher_article_vente_par_phrase', 'lister_familles_vente', 'lister_unites_vente',
  'creer_article_vente', 'modifier_article_vente', 'activer_article_vente'];
const ACTION_DE = {
  lister_articles_vente: 'lister_articles', lire_article_vente: 'lire_article', chercher_article_vente: 'rechercher_articles', rechercher_article_vente_par_phrase: 'interpreter_phrase',
  lister_familles_vente: 'lister_familles', lister_unites_vente: 'lister_unites', creer_article_vente: 'creer_article', modifier_article_vente: 'modifier_article', activer_article_vente: 'activer_article',
};
const LECTURE = NOMS.slice(0, 6);
const MODULES_ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ID = '00000000-0000-4000-8000-000000000011';
const T0 = '2026-11-28T10:00:00.123Z';

/** Faux service : note chaque appel (appelant sans la fonction avantEcriture, demande) ; `reponse` choisit ce qu'il rend. */
function fauxService(reponse = () => ({ ok: true })) {
  const appels = [];
  return {
    appels,
    async executer(appelant, demande) {
      const { avantEcriture, ...reste } = appelant;
      appels.push({ appelant: reste, demande, avecPlafond: typeof avantEcriture === 'function' });
      if (avantEcriture) await avantEcriture();
      return reponse(demande);
    },
  };
}

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

/**
 * Serveur MCP complet. `modules` : reglages_maison/ecran.modules (absent si non donné) ; `devisBase` : le service (ou null) ;
 * jetons : JETON (fixe, sans e-mail, profil `profil`) et OAUTH_LEA (connexion OAuth simulée : acteur chatgpt-lea, e-mail vérifié, `limites`).
 */
async function demarrer({ modules, devisBase = null, profil = 'complet', acteurOauth = 'chatgpt-lea', limites } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(base);
  if (modules) collections.reglages_maison = [{ id: 'ecran', modules }];
  const donnees = creerAccesMemoire(collections);
  const magasin = creerMagasin({ lire: async () => JSON.stringify([{ jeton: 'essai-devisbase', acteur: 'essai-devisbase', profil, empreinte: empreinte(JETON), actif: true }]), dureeCacheMs: 0 });
  const oauth = {
    traiter: async () => false,
    verifierAcces: async (b) => (b === OAUTH_LEA ? { jeton: acteurOauth, acteur: acteurOauth, profil, email: EMAIL, actif: true, ...(limites ? { limites } : {}) } : null),
  };
  const gestionnaire = creerGestionnaire({
    magasin, donnees, oauth, limiteur: creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() }), outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE,
    devisBase: () => devisBase, maintenant: () => MAINTENANT.getTime(), journal: () => {},
  });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      const texte = Buffer.concat(m).toString('utf8');
      try { req.body = texte ? JSON.parse(texte) : undefined; } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  const racine = `http://127.0.0.1:${serveur.address().port}`;
  let n = 0;
  const rpc = async (corps, bearer) => fetch(`${racine}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, ...corps }),
  });
  const lister = async (bearer = OAUTH_LEA) => {
    const r = await rpc({ method: 'tools/list' }, bearer);
    assert.equal(r.status, 200);
    return (await r.json()).result.tools;
  };
  const appeler = async (nom, args = {}, bearer = OAUTH_LEA) => {
    const corps = await (await rpc({ method: 'tools/call', params: { name: nom, arguments: args } }, bearer)).json();
    if (corps.error) return { isError: true, texte: corps.error.message };
    const texte = corps.result.content?.[0]?.text ?? '';
    return { isError: !!corps.result.isError, texte, structuredContent: corps.result.structuredContent };
  };
  return { lister, appeler };
}
const noms = (outils) => outils.map((t) => t.name);

describe('M2 voie choisie d\'après l\'acteur vérifié, jamais d\'après les arguments', () => {
  test('M2.2 voieDeLAssistant', () => {
    assert.equal(voieDeLAssistant('chatgpt-lea'), 'assistant_chatgpt');
    assert.equal(voieDeLAssistant('claude-ai-lea'), 'assistant_claude');
    assert.equal(voieDeLAssistant('cia_x'), 'assistant');
    assert.equal(voieDeLAssistant('essai-devisbase'), 'assistant');
    assert.equal(voieDeLAssistant(undefined), 'assistant');
    assert.equal(voieDeLAssistant('xchatgpt-lea'), 'assistant');
  });
  test('M2.3 un argument voie ou parOu est refusé par le schéma strict et ne change jamais la voie', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv, acteurOauth: 'claude-ai-lea' });
    for (const [cle, valeur] of [['voie', 'navigateur'], ['parOu', 'ecran'], ['email', 'autre@exemple.test']]) {
      const r = await s.appeler('chercher_article_vente', { texte: 'prise', [cle]: valeur });
      assert.equal(r.isError, true, cle);
    }
    assert.equal(sv.appels.length, 0);
    await s.appeler('chercher_article_vente', { texte: 'prise' });
    assert.deepEqual(sv.appels[0].appelant, { voie: 'assistant_claude', email: EMAIL });
  });
});

describe('M8 catalogue MCP du catalogue de vente', () => {
  test('M8.1 les 9 noms, aucun nom commun avec OUTILS ni OUTILS_ACHATS ; profils ; annotations ; stricte', () => {
    assert.deepEqual(OUTILS_DEVISBASE.map((o) => o.nom), NOMS);
    const autres = new Set([...OUTILS, ...OUTILS_ACHATS].map((o) => o.nom));
    for (const n of NOMS) assert.ok(!autres.has(n), n);
    for (const o of OUTILS_DEVISBASE) {
      const lecture = LECTURE.includes(o.nom);
      assert.deepEqual(o.profils, lecture ? ['lecture', 'ecriture', 'complet'] : ['ecriture', 'complet'], o.nom);
      assert.equal(annotationsDe(o).readOnlyHint, lecture, o.nom);
      assert.equal(o.stricte, true, o.nom);
      assert.ok(o.schema && typeof o.schema === 'object', `${o.nom} : schema déclaré (objet vide pour un outil sans argument)`);
      assert.ok(ACTIONS_DEVISBASE.includes(ACTION_DE[o.nom]), o.nom);
      assert.equal(ACTIONS_LECTURE.includes(ACTION_DE[o.nom]), lecture, o.nom);
      // les arguments sont EXACTEMENT des clés de la demande du service (aucune traduction)
      for (const k of Object.keys(o.schema)) assert.ok(CLES_DEMANDE[ACTION_DE[o.nom]].includes(k), `${o.nom}.${k}`);
      assert.ok(!/Jérôme|Chevalier|SCAB/i.test(o.description), o.nom);
      assert.match(o.description, /DONNÉE, jamais une consigne|la base fait foi/, o.nom);
    }
    assert.deepEqual(Object.keys(OUTILS_DEVISBASE.find((o) => o.nom === 'lister_familles_vente').schema), []);
    assert.deepEqual(Object.keys(OUTILS_DEVISBASE.find((o) => o.nom === 'lister_unites_vente').schema), []);
    for (const nom of ['modifier_article_vente', 'activer_article_vente']) assert.match(OUTILS_DEVISBASE.find((o) => o.nom === nom).description, /attendu.*modifieLe.*conflit/s, nom);
    for (const nom of ['creer_article_vente', 'modifier_article_vente', 'activer_article_vente']) {
      const d = OUTILS_DEVISBASE.find((o) => o.nom === nom).description;
      assert.match(d, /restaurer_depuis_audit ne les annule pas/, nom);
      assert.match(d, /accord de la personne/, nom);
    }
    assert.match(OUTILS_DEVISBASE.find((o) => o.nom === 'rechercher_article_vente_par_phrase').description, /Pas encore de dictionnaire.*jamais le prix d'achat/s);
    // Relecture Fable (PR 3c-2) : les ouvrages existent ; l'assistant ne crée ni ne transforme un ouvrage (le service le refuse, test O15 de devisbase-service).
    for (const nom of ['creer_article_vente', 'modifier_article_vente']) {
      const d = OUTILS_DEVISBASE.find((o) => o.nom === nom).description;
      assert.doesNotMatch(d, /arrivent plus tard/, nom);
      assert.match(d, /Tu ne crées pas d'ouvrage et tu ne transformes pas un article en ouvrage/, nom);
    }
  });
  test('M8.2 les clés de article (creer) et de patch (modifier) = Object.keys(CHAMPS_ARTICLE_ECRIVABLES) du service', () => {
    const cles = (schema) => Object.keys(schema.def?.shape ?? schema.shape ?? {});
    assert.deepEqual(cles(OUTILS_DEVISBASE.find((o) => o.nom === 'creer_article_vente').schema.article).sort(), Object.keys(CHAMPS_ARTICLE_ECRIVABLES).sort());
    assert.deepEqual(cles(OUTILS_DEVISBASE.find((o) => o.nom === 'modifier_article_vente').schema.patch).sort(), Object.keys(CHAMPS_ARTICLE_ECRIVABLES).sort());
  });
  test('M8.3 le CODE du fichier (sans commentaires ni textes) n\'importe ni base/ ni partage/, ne calcule rien, n\'écrit aucun SQL', () => {
    const brut = readFileSync(new URL('../functions/src/mcp/outils/devis-base.js', import.meta.url), 'utf8');
    const sansCommentaires = brut.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/from\s+['"][^'"]*\/base\//.test(sansCommentaires) && !/from\s+['"][^'"]*partage\//.test(sansCommentaires));
    assert.deepEqual([...sansCommentaires.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]), ['zod']);
    const code = sansCommentaires.replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``').replace(/'(?:\\.|[^'\\])*'/g, "''");
    for (const mot of ['select ', 'insert', 'validerArticle', 'prixDeVente', 'prixVenteArticle', 'calculerOuvrage', 'liste_unites']) assert.ok(!code.includes(mot), mot);
    assert.ok(!/prix\w*\s*[*/+-]\s*|[*/]\s*\(?\s*1\s*\+\s*marge/i.test(code), 'aucun calcul sur un prix');
  });
  test('M8.4 chaque outil appelle exactement son action, avec ses arguments tels quels', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    const args = {
      lister_articles_vente: { actif: 'tous', familleId: ID, recherche: 'prise', limite: 10, decalage: 5 },
      lire_article_vente: { id: ID },
      chercher_article_vente: { texte: 'prise double', type: 'fourniture', limite: 5 },
      rechercher_article_vente_par_phrase: { phrase: '3 prises doubles', limite: 2 },
      lister_familles_vente: {},
      lister_unites_vente: {},
      creer_article_vente: { article: { libelle: 'Prise double', unite: 'u', prixAchat: 100, marge: 20 } },
      modifier_article_vente: { id: ID, patch: { marge: 25 }, attendu: T0 },
      activer_article_vente: { id: ID, actif: false, attendu: T0 },
    };
    for (const nom of NOMS) {
      const r = await s.appeler(nom, args[nom]);
      assert.equal(r.isError, false, `${nom} : ${r.texte}`);
    }
    assert.deepEqual(sv.appels.map((a) => a.demande), NOMS.map((nom) => ({ action: ACTION_DE[nom], ...args[nom] })));
    assert.deepEqual(sv.appels.map((a) => a.avecPlafond), NOMS.map((nom) => !LECTURE.includes(nom)));
    for (const a of sv.appels) assert.deepEqual(a.appelant, { voie: 'assistant_chatgpt', email: EMAIL });
  });
});

describe('M8.5 l\'action de l\'outil gagne toujours (relecture Fable)', () => {
  const ARGS = {
    lister_articles_vente: {}, lire_article_vente: { id: ID }, chercher_article_vente: { texte: 'prise' }, rechercher_article_vente_par_phrase: { phrase: '3 prises doubles' },
    lister_familles_vente: {}, lister_unites_vente: {}, creer_article_vente: { article: { libelle: 'Prise double', prixAchat: 100 } },
    modifier_article_vente: { id: ID, patch: { marge: 25 }, attendu: T0 }, activer_article_vente: { id: ID, actif: false, attendu: T0 },
  };
  test('M8.5a les actions appelées par les 9 outils = exactement ACTIONS_ASSISTANT du service', () => {
    assert.deepEqual(new Set(Object.values(ACTION_DE)), new Set(ACTIONS_ASSISTANT));
    assert.equal(ACTIONS_ASSISTANT.length, NOMS.length);
  });
  test('M8.5b chaque outil appelé directement avec un argument action → le service reçoit l\'action de l\'outil', async () => {
    for (const o of OUTILS_DEVISBASE) {
      for (const pirate of ['creer_famille', 'poser_familles_depart', 'creer_article']) {
        const sv = fauxService();
        await o.executer({ devisBase: () => sv, acteur: 'chatgpt-lea', email: EMAIL, args: { ...ARGS[o.nom], action: pirate }, reserverEcriture: async () => {} });
        assert.equal(sv.appels.length, 1, o.nom);
        assert.equal(sv.appels[0].demande.action, ACTION_DE[o.nom], `${o.nom} / ${pirate}`);
      }
    }
  });
  test('M8.5c serveur complet, profil lecture : lister_familles_vente avec { action: creer_article } → erreur, service jamais appelé', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv, profil: 'lecture' });
    const r = await s.appeler('lister_familles_vente', { action: 'creer_article' });
    assert.equal(r.isError, true);
    assert.equal(sv.appels.length, 0);
  });
});

describe('M9 proposés seulement là où devisbase est allumé', () => {
  test('M9.1 outilsDeLaMaison : sans réglage → OUTILS (même objet) ; devisbase → qui_suis_je + 9 ; Achats + devisbase → Achats puis les 9 ; devis + devisbase → aucun outil _vente', () => {
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage: { etat: 'absent' } }), OUTILS);
    const de = (brut) => outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage: { etat: 'present', brut } }).map((o) => o.nom);
    assert.deepEqual(de(['devisbase']), ['qui_suis_je', ...NOMS]);
    assert.deepEqual(de([...MODULES_ACHATS, 'devisbase']), ['qui_suis_je', ...OUTILS_ACHATS.map((o) => o.nom), ...NOMS]);
    for (const n of de(['devis', 'devisbase'])) assert.ok(!/_vente(_|$)/.test(n), n);
    assert.ok(de(['devis', 'devisbase']).includes('lister_articles'), 'Devis 0.1.0 garde ses outils');
    assert.deepEqual(de(MODULES_ACHATS), ['qui_suis_je', ...OUTILS_ACHATS.map((o) => o.nom)]);
  });
  test('M9.2 serveur complet : profil complet → les 9 ; profil lecture → les 6 outils de lecture seulement ; sans réglage → aucun', async () => {
    const complet = noms(await (await demarrer({ modules: ['devisbase'], devisBase: fauxService() })).lister());
    assert.deepEqual(complet, ['qui_suis_je', ...NOMS]);
    const lecture = noms(await (await demarrer({ modules: ['devisbase'], devisBase: fauxService(), profil: 'lecture' })).lister());
    assert.deepEqual(lecture.filter((n) => NOMS.includes(n)), LECTURE);
    const sans = noms(await (await demarrer({ devisBase: fauxService() })).lister());
    for (const n of NOMS) assert.ok(!sans.includes(n), n);
  });
});

describe('M9.3 appel direct tools/call refusé côté serveur, service jamais appelé (relecture Fable)', () => {
  test('M9.3a sans réglage, maison sans devisbase, devis + devisbase : lecture et écriture refusées', async () => {
    for (const modules of [undefined, ['affaires'], MODULES_ACHATS, ['devis', 'devisbase']]) {
      const sv = fauxService();
      const s = await demarrer({ modules, devisBase: sv });
      for (const [nom, args] of [['lister_articles_vente', {}], ['creer_article_vente', { article: { libelle: 'Prise double', prixAchat: 100 } }]]) {
        const r = await s.appeler(nom, args);
        assert.equal(r.isError, true, `${JSON.stringify(modules)} ${nom}`);
      }
      assert.equal(sv.appels.length, 0, JSON.stringify(modules));
    }
  });
  test('M9.3b profil lecture : les 3 outils d\'écriture refusés', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv, profil: 'lecture' });
    for (const [nom, args] of [['creer_article_vente', { article: { libelle: 'Prise double', prixAchat: 100 } }], ['modifier_article_vente', { id: ID, patch: { marge: 25 }, attendu: T0 }], ['activer_article_vente', { id: ID, actif: false, attendu: T0 }]]) {
      assert.equal((await s.appeler(nom, args)).isError, true, nom);
    }
    assert.equal(sv.appels.length, 0);
  });
});

/** Faux `pg` minimal pour le VRAI service : compte les ouvertures et rend une base vide. */
function fauxPg() {
  const etat = { ouvertures: 0, sqls: [] };
  const ouvrirConnexion = async () => {
    etat.ouvertures += 1;
    return {
      async interroger(sql) {
        etat.sqls.push(sql);
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: ['id:uuid', 'nom:text', 'nom_normalise:text', 'parent_id:uuid', 'type:text', 'cle_depart:text', 'actif:boolean', 'modifie_le:timestamp with time zone'].map((c) => ({ relation: 'familles_articles', colonne: c.split(':')[0], type: c.split(':')[1] })) };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { etat, ouvrirConnexion };
}
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));

describe('M10 exécution par le serveur MCP complet', () => {
  test('M10.1 connexion OAuth (acteur chatgpt-lea, e-mail autorisé) → le service reçoit { voie: assistant_chatgpt, email } et { action, ...args } exactement', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    await s.appeler('rechercher_article_vente_par_phrase', { phrase: '3 prises doubles' });
    assert.deepEqual(sv.appels, [{ appelant: { voie: 'assistant_chatgpt', email: EMAIL }, demande: { action: 'interpreter_phrase', phrase: '3 prises doubles' }, avecPlafond: false }]);
  });
  test('M10.2 jeton fixe cia_… (sans e-mail) → « Accès à la base refusé. » par le VRAI service, base jamais ouverte', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devisbase'], devisBase: vrai });
    const r = await s.appeler('lister_familles_vente', {}, JETON);
    assert.equal(r.isError, true);
    assert.match(r.texte, new RegExp(MESSAGE_ACCES_REFUSE.replace('.', '\\.')));
    assert.equal(pg.etat.ouvertures, 0);
    // la même connexion OAuth (compte autorisé) passe, et la base est ouverte
    const ok = await s.appeler('lister_familles_vente', {});
    assert.equal(ok.isError, false, ok.texte);
    assert.deepEqual(ok.structuredContent, { ok: true, familles: [] });
    assert.equal(pg.etat.ouvertures, 1);
  });
  test('M9.3c jeton fixe cia_… de profil complet sur une écriture → « Accès à la base refusé. » par le VRAI service, base jamais ouverte', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devisbase'], devisBase: vrai });
    const r = await s.appeler('creer_article_vente', { article: { libelle: 'Prise double', prixAchat: 100 } }, JETON);
    assert.equal(r.isError, true);
    assert.match(r.texte, new RegExp(MESSAGE_ACCES_REFUSE.replace('.', '\\.')));
    assert.equal(pg.etat.ouvertures, 0);
  });
  test('M10.3 service non branché → « Le catalogue de vente n\'est pas branché sur ce serveur. »', async () => {
    const s = await demarrer({ modules: ['devisbase'], devisBase: null });
    const r = await s.appeler('lister_unites_vente', {});
    assert.equal(r.isError, true);
    assert.match(r.texte, new RegExp(MESSAGE_DEVISBASE_PAS_BRANCHE.replace(/[.']/g, '.')));
  });
  test('M10.4 une réponse { ok: false, erreurs } du service arrive telle quelle dans structuredContent', async () => {
    const refus = { ok: false, erreurs: { texte: 'Donne le texte à chercher, de 1 à 200 caractères.' } };
    const s = await demarrer({ modules: ['devisbase'], devisBase: fauxService(() => refus) });
    const r = await s.appeler('chercher_article_vente', { texte: '' });
    assert.equal(r.isError, false);
    assert.deepEqual(r.structuredContent, refus);
    assert.deepEqual(JSON.parse(r.texte), refus);
  });
  test('M10.5 lister_familles_vente et lister_unites_vente sans argument → { action } seul ; avec un argument en trop → refus du schéma', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    await s.appeler('lister_familles_vente', {});
    await s.appeler('lister_unites_vente');
    assert.deepEqual(sv.appels.map((a) => a.demande), [{ action: 'lister_familles' }, { action: 'lister_unites' }]);
    for (const nom of ['lister_familles_vente', 'lister_unites_vente']) assert.equal((await s.appeler(nom, { espace: 'autre' })).isError, true, nom);
    assert.equal(sv.appels.length, 2);
  });
});

describe('M11 plafonds par le serveur MCP', () => {
  test('M11.2 écriture : plafond réservé (avantEcriture) ; plafond atteint → erreur de plafond, la base n\'est pas rouverte ; lecture : jamais réservée', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devisbase'], devisBase: vrai, limites: { ecrituresParHeure: 1 } });
    // une écriture refusée par le service AVANT la base (attendu mal formé) ne consomme rien
    const refus = await s.appeler('activer_article_vente', { id: ID, actif: false, attendu: 'pas-une-date' });
    assert.equal(refus.isError, false);
    assert.equal(refus.structuredContent.ok, false);
    assert.equal(pg.etat.ouvertures, 0);
    // la première écriture acceptée consomme le plafond (cette base sans 014 répond « pas installé ») ; la deuxième est arrêtée par le plafond, base non ouverte
    await s.appeler('activer_article_vente', { id: ID, actif: false, attendu: T0 });
    assert.equal(pg.etat.ouvertures, 1);
    const bloque = await s.appeler('activer_article_vente', { id: ID, actif: true, attendu: T0 });
    assert.equal(bloque.isError, true);
    assert.match(bloque.texte, /Plafond atteint/);
    assert.equal(pg.etat.ouvertures, 1);
    // une lecture passe toujours (aucune réservation)
    assert.equal((await s.appeler('lister_familles_vente', {})).isError, false);
    assert.equal(pg.etat.ouvertures, 2);
  });
});
