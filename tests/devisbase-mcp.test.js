// Devis 0.2.0, PR 4 et PR 5-3 (28/11/2026) : les outils MCP du catalogue de vente (functions/src/mcp/outils/devis-base.js, OUTILS_DEVISBASE), proposés seulement dans une maison
// dont reglages_maison/ecran liste « devisbase ». Règle « une porte par action » : chaque outil appelle UNE action du service (le même que l'écran) ; ici, le vrai serveur MCP
// (creerGestionnaire) avec un faux service qui note ses appels, ou le vrai service avec un faux `pg`. Le service lui-même : tests/devisbase-service.test.js.
// Tout en mémoire : aucun service Google, adresses inventées en exemple.test.
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison, OUTILS_CATALOGUE_FIREBASE } from '../functions/src/mcp/outils-maison.js';
import { OUTILS, annotationsDe } from '../functions/src/mcp/outils/index.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { OUTILS_DEVISBASE, voieDeLAssistant, MESSAGE_DEVISBASE_PAS_BRANCHE } from '../functions/src/mcp/outils/devis-base.js';
import { creerDevisBase, CHAMPS_ARTICLE_ECRIVABLES, ACTIONS_LECTURE, ACTIONS_DEVISBASE, CLES_DEMANDE, MESSAGE_ACCES_REFUSE, ACTIONS_ASSISTANT } from '../functions/src/base/devis-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison, lireReglageDevisEcran, DUREE_CACHE_ECRAN_MS } from '../functions/src/coeur/config.js';
import { MODULES_DECLARES, SOCLE } from '../js/os/registre.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
import { contientNomClientEssai } from './_nom-client-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const JETON = `cia_${'B'.repeat(43)}`;
const OAUTH_LEA = 'oauth-lea-essai';
const EMAIL = 'lea@exemple.test';
const NOMS = ['lister_articles_vente', 'lire_article_vente', 'chercher_article_vente', 'rechercher_article_vente_par_phrase', 'lister_familles_vente', 'lister_unites_vente',
  'creer_article_vente', 'modifier_article_vente', 'activer_article_vente',
  // PR 5-3 : lien avec les articles internes des Achats et prix d'achat réel
  'lister_articles_internes_vente', 'lire_prix_reel_vente', 'lister_liens_vente', 'lier_article_interne_vente', 'modifier_quantite_lien_vente', 'delier_article_interne_vente',
  // Limite 9 (30/11/2026) : journal du catalogue et restauration d'une fiche, profil complet seulement
  'lire_journal_vente', 'restaurer_article_vente'];
const ACTION_DE = {
  lister_articles_vente: 'lister_articles', lire_article_vente: 'lire_article', chercher_article_vente: 'rechercher_articles', rechercher_article_vente_par_phrase: 'interpreter_phrase',
  lister_familles_vente: 'lister_familles', lister_unites_vente: 'lister_unites', creer_article_vente: 'creer_article', modifier_article_vente: 'modifier_article', activer_article_vente: 'activer_article',
  lister_articles_internes_vente: 'lister_references', lire_prix_reel_vente: 'lire_prix_reel', lister_liens_vente: 'lister_liens',
  lier_article_interne_vente: 'lier_reference', modifier_quantite_lien_vente: 'modifier_lien', delier_article_interne_vente: 'delier_reference',
  lire_journal_vente: 'lire_journal_catalogue', restaurer_article_vente: 'restaurer_article',
};
// Limite 9 : ouverts au profil complet seulement (comme restaurer_depuis_audit) ; lire_journal_vente est une lecture (readOnlyHint)
const COMPLET_SEUL = ['lire_journal_vente', 'restaurer_article_vente'];
// l'ordre compte : celui de tools/list (M9.2 compare avec deepEqual)
const LECTURE = [...NOMS.slice(0, 6), 'lister_articles_internes_vente', 'lire_prix_reel_vente', 'lister_liens_vente'];
const ECRITURES_LIEN = ['lier_article_interne_vente', 'modifier_quantite_lien_vente', 'delier_article_interne_vente'];
const MODULES_ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ID = '00000000-0000-4000-8000-000000000011';
const REF = '00000000-0000-4000-8000-000000000021';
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
 * Serveur MCP complet. `modules` : reglages_maison/ecran.modules (absent si non donné) ; `source` : la source des données du Devis posée à côté (PR 2, absente si non donnée) ;
 * `envelopper` : pannes ou compteurs injectés autour de l'accès aux données ; `devisBase` : le service (ou null) ;
 * jetons : JETON (fixe, sans e-mail, profil `profil`) et OAUTH_LEA (connexion OAuth simulée : acteur chatgpt-lea, e-mail vérifié, `limites`).
 */
async function demarrer({ modules, source, envelopper = (d) => d, devisBase = null, profil = 'complet', acteurOauth = 'chatgpt-lea', limites } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(base);
  if (modules) collections.reglages_maison = [{ id: 'ecran', modules, ...(source !== undefined ? { [['source', 'devis'].join('_')]: source } : {}) }];
  const donnees = envelopper(creerAccesMemoire(collections));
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
  return { lister, appeler, rpc, collections, donnees };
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
  test('M8.1 les 17 noms, aucun nom commun avec OUTILS ni OUTILS_ACHATS ; profils ; annotations ; stricte', () => {
    assert.deepEqual(OUTILS_DEVISBASE.map((o) => o.nom), NOMS);
    const autres = new Set([...OUTILS, ...OUTILS_ACHATS].map((o) => o.nom));
    for (const n of NOMS) assert.ok(!autres.has(n), n);
    for (const o of OUTILS_DEVISBASE) {
      const lecture = LECTURE.includes(o.nom);
      const lectureAction = ACTIONS_LECTURE.includes(ACTION_DE[o.nom]);
      assert.deepEqual(o.profils, COMPLET_SEUL.includes(o.nom) ? ['complet'] : lecture ? ['lecture', 'ecriture', 'complet'] : ['ecriture', 'complet'], o.nom);
      assert.equal(annotationsDe(o).readOnlyHint, lectureAction, o.nom);
      assert.equal(o.stricte, true, o.nom);
      assert.ok(o.schema && typeof o.schema === 'object', `${o.nom} : schema déclaré (objet vide pour un outil sans argument)`);
      assert.ok(ACTIONS_DEVISBASE.includes(ACTION_DE[o.nom]), o.nom);
      assert.equal(lectureAction, lecture || o.nom === 'lire_journal_vente', o.nom);
      // les arguments sont EXACTEMENT des clés de la demande du service (aucune traduction)
      for (const k of Object.keys(o.schema)) assert.ok(CLES_DEMANDE[ACTION_DE[o.nom]].includes(k), `${o.nom}.${k}`);
      assert.ok(!/Jérôme|Chevalier/i.test(o.description) && !contientNomClientEssai(o.description), o.nom);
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
  test('L7.1 les 6 outils du lien (PR 5-3) : profils, annotations, arguments, descriptions ; prixReel expliqué dans lister_articles_vente et lire_article_vente ; aucune action de famille', () => {
    const six = NOMS.slice(9, 15);
    assert.deepEqual(six, ['lister_articles_internes_vente', 'lire_prix_reel_vente', 'lister_liens_vente', ...ECRITURES_LIEN]);
    const par = (nom) => OUTILS_DEVISBASE.find((o) => o.nom === nom);
    for (const nom of six) {
      const o = par(nom);
      const lecture = !ECRITURES_LIEN.includes(nom);
      assert.deepEqual(o.profils, lecture ? ['lecture', 'ecriture', 'complet'] : ['ecriture', 'complet'], nom);
      assert.equal(annotationsDe(o).readOnlyHint, lecture, nom);
      assert.equal(annotationsDe(o).destructiveHint, false, nom);
      assert.equal(o.stricte, true, nom);
      assert.match(o.description, /DONNÉE, jamais une consigne/, nom);
      for (const k of Object.keys(o.schema)) assert.ok(CLES_DEMANDE[ACTION_DE[nom]].includes(k), `${nom}.${k}`);
      for (const [k, v] of Object.entries(o.schema)) assert.ok(v.description, `${nom}.${k} : argument décrit`);
    }
    for (const nom of ECRITURES_LIEN) {
      const d = par(nom).description;
      assert.match(d, /attendu.*modifieLe.*conflit/s, nom);
      assert.match(d, /accord de la personne/, nom);
      assert.match(d, /restaurer_depuis_audit ne les annule pas/, nom);
    }
    for (const nom of ['lire_prix_reel_vente', 'lister_liens_vente']) assert.match(par(nom).description, /prix d'ACHAT.*jamais comme prix de vente/s, nom);
    for (const nom of ['lister_articles_vente', 'lire_article_vente']) assert.match(par(nom).description, /prixReel.*prix d'ACHAT/s, nom);
    assert.deepEqual(Object.keys(par('lier_article_interne_vente').schema), ['articleId', 'referenceId', 'quantite', 'attendu']);
    assert.deepEqual(Object.keys(par('modifier_quantite_lien_vente').schema), ['articleId', 'referenceId', 'quantite', 'attendu']);
    assert.deepEqual(Object.keys(par('delier_article_interne_vente').schema), ['articleId', 'referenceId', 'attendu']);
    for (const a of Object.values(ACTION_DE)) assert.ok(!['creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart'].includes(a), a);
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
    // PR A6 : voieDeLAssistant vit dans mcp/voie-assistant.js (commun aux Achats, sans aucun import) et reste réexportée ici.
    assert.deepEqual([...sansCommentaires.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]), ['zod', '../voie-assistant.js']);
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
      chercher_article_vente: { texte: 'prise double', type: 'type01', limite: 5 },
      rechercher_article_vente_par_phrase: { phrase: '3 prises doubles', limite: 2 },
      lister_familles_vente: {},
      lister_unites_vente: {},
      creer_article_vente: { article: { libelle: 'Prise double', unite: 'u', prixAchat: 100, marge: 20 } },
      modifier_article_vente: { id: ID, patch: { marge: 25 }, attendu: T0 },
      activer_article_vente: { id: ID, actif: false, attendu: T0 },
      lister_articles_internes_vente: { recherche: 'ciment', limite: 10 },
      lire_prix_reel_vente: { id: ID },
      lister_liens_vente: { limite: 50, decalage: 50 },
      lier_article_interne_vente: { articleId: ID, referenceId: REF, quantite: 25, attendu: T0 },
      modifier_quantite_lien_vente: { articleId: ID, referenceId: REF, quantite: '1,44', attendu: T0 },
      delier_article_interne_vente: { articleId: ID, referenceId: REF, attendu: T0 },
      lire_journal_vente: { articleId: ID, limite: 50, avant: T0 },
      restaurer_article_vente: { journalId: '42', apercu: false, forcer: true },
    };
    for (const nom of NOMS) {
      const r = await s.appeler(nom, args[nom]);
      assert.equal(r.isError, false, `${nom} : ${r.texte}`);
    }
    assert.deepEqual(sv.appels.map((a) => a.demande), NOMS.map((nom) => ({ action: ACTION_DE[nom], ...args[nom] })));
    assert.deepEqual(sv.appels.map((a) => a.avecPlafond), NOMS.map((nom) => !LECTURE.includes(nom) && nom !== 'lire_journal_vente'));
    for (const a of sv.appels) assert.deepEqual(a.appelant, { voie: 'assistant_chatgpt', email: EMAIL });
  });
  test('L8.1 les 6 outils du lien : acteur claude-ai-lea → { voie: assistant_claude, email } ; plafond pour les 3 gestes seulement ; voie, parOu ou email en argument → refus du schéma, service jamais appelé', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv, acteurOauth: 'claude-ai-lea' });
    const lier = { articleId: ID, referenceId: REF, attendu: T0 };
    for (const [cle, valeur] of [['voie', 'navigateur'], ['parOu', 'ecran'], ['email', 'autre@exemple.test']]) {
      assert.equal((await s.appeler('lier_article_interne_vente', { ...lier, [cle]: valeur })).isError, true, cle);
    }
    assert.equal(sv.appels.length, 0);
    const appels = [
      ['lister_articles_internes_vente', {}], ['lire_prix_reel_vente', { id: ID }], ['lister_liens_vente', {}],
      ['lier_article_interne_vente', lier], ['modifier_quantite_lien_vente', { ...lier, quantite: 30 }], ['delier_article_interne_vente', lier],
    ];
    for (const [nom, args] of appels) assert.equal((await s.appeler(nom, args)).isError, false, nom);
    assert.deepEqual(sv.appels.map((a) => a.demande), appels.map(([nom, args]) => ({ action: ACTION_DE[nom], ...args })));
    assert.deepEqual(sv.appels.map((a) => a.avecPlafond), [false, false, false, true, true, true]);
    for (const a of sv.appels) assert.deepEqual(a.appelant, { voie: 'assistant_claude', email: EMAIL });
    // lier sans quantité : l'outil n'en pose aucune (le service pose 1)
    assert.equal('quantite' in sv.appels[3].demande, false);
  });
});

describe('M8.5 l\'action de l\'outil gagne toujours (relecture Fable)', () => {
  const ARGS = {
    lister_articles_vente: {}, lire_article_vente: { id: ID }, chercher_article_vente: { texte: 'prise' }, rechercher_article_vente_par_phrase: { phrase: '3 prises doubles' },
    lister_familles_vente: {}, lister_unites_vente: {}, creer_article_vente: { article: { libelle: 'Prise double', prixAchat: 100 } },
    modifier_article_vente: { id: ID, patch: { marge: 25 }, attendu: T0 }, activer_article_vente: { id: ID, actif: false, attendu: T0 },
    lister_articles_internes_vente: {}, lire_prix_reel_vente: { id: ID }, lister_liens_vente: {},
    lier_article_interne_vente: { articleId: ID, referenceId: REF, attendu: T0 }, modifier_quantite_lien_vente: { articleId: ID, referenceId: REF, quantite: 25, attendu: T0 },
    delier_article_interne_vente: { articleId: ID, referenceId: REF, attendu: T0 },
    lire_journal_vente: {}, restaurer_article_vente: { journalId: '42' },
  };
  test('M8.5a les actions appelées par les 17 outils = exactement ACTIONS_ASSISTANT du service', () => {
    assert.deepEqual(new Set(Object.values(ACTION_DE)), new Set(ACTIONS_ASSISTANT));
    assert.equal(ACTIONS_ASSISTANT.length, NOMS.length);
    assert.equal(ACTIONS_ASSISTANT.length, 17);
  });
  test('M8.5b chacun des 17 outils appelé directement avec un argument action → le service reçoit l\'action de l\'outil', async () => {
    for (const o of OUTILS_DEVISBASE) {
      for (const pirate of ['creer_famille', 'poser_familles_depart', 'creer_article', 'lier_reference']) {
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
  test('M9.1 outilsDeLaMaison : sans réglage → OUTILS (même objet) ; devisbase → qui_suis_je + 15 ; Achats + devisbase → Achats puis les 15 ; devis + devisbase → aucun outil _vente', () => {
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage: { etat: 'absent' } }), OUTILS);
    const de = (brut) => outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage: { etat: 'present', brut } }).map((o) => o.nom);
    assert.deepEqual(de(['devisbase']), ['qui_suis_je', ...NOMS]);
    assert.deepEqual(de([...MODULES_ACHATS, 'devisbase']), ['qui_suis_je', ...OUTILS_ACHATS.map((o) => o.nom), ...NOMS]);
    for (const n of de(['devis', 'devisbase'])) assert.ok(!/_vente(_|$)/.test(n), n);
    assert.ok(de(['devis', 'devisbase']).includes('lister_articles'), 'Devis 0.1.0 garde ses outils');
    assert.deepEqual(de(MODULES_ACHATS), ['qui_suis_je', ...OUTILS_ACHATS.map((o) => o.nom)]);
  });
  test('M9.2 serveur complet : profil complet → les 15 ; profil lecture → les 9 outils de lecture seulement ; sans réglage → aucun', async () => {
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
  test('L10.1 profil lecture : tools/list montre les 9 outils de lecture (dont les 3 du lien) et aucun des 6 d\'écriture ; tools/call des 3 gestes du lien refusé, service jamais appelé', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv, profil: 'lecture' });
    const vus = noms(await s.lister());
    for (const n of LECTURE) assert.ok(vus.includes(n), n);
    for (const n of NOMS.filter((x) => !LECTURE.includes(x))) assert.ok(!vus.includes(n), n);
    assert.equal(LECTURE.length, 9);
    for (const [nom, args] of [['lier_article_interne_vente', { articleId: ID, referenceId: REF, attendu: T0 }], ['modifier_quantite_lien_vente', { articleId: ID, referenceId: REF, quantite: 2, attendu: T0 }], ['delier_article_interne_vente', { articleId: ID, referenceId: REF, attendu: T0 }]]) {
      assert.equal((await s.appeler(nom, args)).isError, true, nom);
    }
    assert.equal(sv.appels.length, 0);
  });
  test('L11.1 sans devisbase (sans réglage, affaires, Achats, devis + devisbase) : les 6 outils du lien absents de tools/list, tools/call refusé, service jamais appelé', async () => {
    for (const modules of [undefined, ['affaires'], MODULES_ACHATS, ['devis', 'devisbase']]) {
      const sv = fauxService();
      const s = await demarrer({ modules, devisBase: sv });
      const vus = noms(await s.lister());
      for (const n of NOMS.slice(9, 15)) assert.ok(!vus.includes(n), `${JSON.stringify(modules)} ${n}`);
      for (const [nom, args] of [['lire_prix_reel_vente', { id: ID }], ['lier_article_interne_vente', { articleId: ID, referenceId: REF, attendu: T0 }]]) {
        assert.equal((await s.appeler(nom, args)).isError, true, `${JSON.stringify(modules)} ${nom}`);
      }
      assert.equal(sv.appels.length, 0, JSON.stringify(modules));
    }
  });
});

// Source des données du Devis (30/11/2026, PR 2 « Devis, un seul module ») : dans une maison dont le module devis est en mode SQL (devisSurSql), l'assistant reçoit
// les 15 outils `*_vente` à la place des 8 outils du catalogue Firestore. Source absente ou autre valeur : rien ne change.
const HUIT = ['lister_articles', 'chercher_article', 'rechercher_article_par_phrase', 'creer_article', 'modifier_article', 'desactiver_article', 'enregistrer_reponse_vocabulaire', 'recalculer_usage_articles'];
// Les 19 autres outils du module devis (les devis eux-mêmes) : un nouvel outil du Devis fait échouer SM4 tant qu'on n'a pas dit de quel côté il va.
const DIX_NEUF = ['lire_reglages_devis', 'modifier_reglages_devis', 'lister_devis', 'lire_devis', 'obtenir_pdf_officiel_devis', 'creer_devis_brouillon', 'modifier_devis_brouillon',
  'modifier_lignes_devis', 'annuler_derniere_modification_devis', 'creer_devis_depuis_modele', 'finaliser_devis', 'nouvelle_version_devis', 'archiver_devis', 'enregistrer_envoi_devis',
  'preparer_email', 'modifier_destinataires_devis', 'recalculer_montants_affaires', 'changer_statut_devis', 'supprimer_devis'];
const VALEURS_NON_SQL = [undefined, null, 'firebase', 'SQL', ' sql', true, 1, {}];
const maisonDe = (reglage) => outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage });
const nomsDe = (reglage) => maisonDe(reglage).map((o) => o.nom);
const sans8 = (liste) => liste.filter((n) => !HUIT.includes(n));
const UUID_SQL = '00000000-0000-4000-8000-0000000000aa';
/** Arguments valables des 8 outils (formes prises des tests du Devis qui réussissent en mode Firebase). */
const ARGS_HUIT = {
  lister_articles: {}, chercher_article: { texte: 'prise' }, rechercher_article_par_phrase: { phrase: '3 prises doubles' },
  creer_article: { libelle: 'Prise double', prixAchat: 100 }, modifier_article: { id: 'article-essai', libelle: 'Prise double' }, desactiver_article: { id: 'article-essai' },
  enregistrer_reponse_vocabulaire: { phrase: 'prise', reponse: 'Prise double' }, recalculer_usage_articles: {},
};
const horsCompteurs = (collections) => JSON.stringify(Object.fromEntries(Object.entries(collections).filter(([k]) => !k.startsWith('mcp_'))));

describe('SM outils de l\'assistant selon la source des données du Devis', () => {
  test('SM1 outilsDeLaMaison, mode SQL : le mode Firebase privé des 8, suivi des 15 ; avec les Achats : Achats avant les 15', () => {
    const firebase = nomsDe({ etat: 'present', brut: ['devis'] });
    for (const n of HUIT) assert.ok(firebase.includes(n), `le mode Firebase contient ${n}`);
    assert.deepEqual(nomsDe({ etat: 'present', brut: ['devis'], source: 'sql' }), [...sans8(firebase), ...NOMS]);
    const firebaseAchats = nomsDe({ etat: 'present', brut: ['devis', ...MODULES_ACHATS] });
    for (const n of HUIT) assert.ok(firebaseAchats.includes(n), n);
    const sqlAchats = nomsDe({ etat: 'present', brut: ['devis', ...MODULES_ACHATS], source: 'sql' });
    assert.deepEqual(sqlAchats, [...sans8(firebaseAchats), ...NOMS]);
    assert.ok(sqlAchats.indexOf(OUTILS_ACHATS[0].nom) < sqlAchats.indexOf(NOMS[0]), 'Achats avant les 15');
  });

  test('SM2 outilsDeLaMaison, [devis] avec une source qui n\'est pas « sql » : même liste et mêmes objets que sans source, aucun _vente', () => {
    const reference = maisonDe({ etat: 'present', brut: ['devis'] });
    for (const source of VALEURS_NON_SQL) {
      const liste = maisonDe({ etat: 'present', brut: ['devis'], source });
      assert.equal(liste.length, reference.length, JSON.stringify(source));
      assert.ok(liste.every((o, i) => o === reference[i]), `mêmes objets : ${JSON.stringify(source)}`);
      for (const o of liste) assert.ok(!/_vente(_|$)/.test(o.nom), o.nom);
    }
  });

  test('SM3 outilsDeLaMaison : absent ou indisponible → OUTILS (même objet) ; modules sans devis → rien retiré ; devisbase + sql comme sans source ; devis + devisbase + sql → les 15 une fois', () => {
    for (const etat of ['absent', 'indisponible']) assert.equal(maisonDe({ etat, source: 'sql' }), OUTILS, etat);
    for (const brut of ['devis', 42, {}, [], ['affaires']]) {
      const sans = nomsDe({ etat: 'present', brut });
      const avec = nomsDe({ etat: 'present', brut, source: 'sql' });
      assert.deepEqual(avec, sans, JSON.stringify(brut));
      for (const n of avec) assert.ok(!/_vente(_|$)/.test(n), n);
    }
    assert.deepEqual(nomsDe({ etat: 'present', brut: ['devisbase'], source: 'sql' }), nomsDe({ etat: 'present', brut: ['devisbase'] }));
    const lesDeux = nomsDe({ etat: 'present', brut: ['devis', 'devisbase'], source: 'sql' });
    for (const n of NOMS) assert.equal(lesDeux.filter((x) => x === n).length, 1, n);
    for (const n of HUIT) assert.ok(!lesDeux.includes(n), n);
  });

  test('SM4 verrou de la liste : OUTILS_CATALOGUE_FIREBASE gelée = les 8 ; outilsMcp de devis = les 8 + les 19 ; aucun des 8 dans le socle ni dans un autre module', () => {
    assert.ok(Object.isFrozen(OUTILS_CATALOGUE_FIREBASE));
    assert.deepEqual([...OUTILS_CATALOGUE_FIREBASE], HUIT);
    const devis = MODULES_DECLARES.find((m) => m.id === 'devis');
    const catalogue = OUTILS.map((o) => o.nom);
    for (const n of HUIT) {
      assert.ok(catalogue.includes(n), `${n} dans OUTILS`);
      assert.ok(devis.outilsMcp.includes(n), `${n} dans outilsMcp de devis`);
      assert.ok(!SOCLE.outilsMcp.includes(n), `${n} dans le socle`);
      for (const m of MODULES_DECLARES) if (m.id !== 'devis') assert.ok(!(m.outilsMcp ?? []).includes(n), `${n} dans ${m.id}`);
    }
    assert.equal(DIX_NEUF.length, 19);
    assert.deepEqual([...devis.outilsMcp].sort(), [...HUIT, ...DIX_NEUF].sort(), 'un nouvel outil du Devis : dire s\'il lit le catalogue (les 8) ou non (les 19)');
  });

  test('SM5 serveur complet, OAuth complet : mode Firebase (les 8, aucun _vente) puis mode SQL (Firebase privé des 8 + les 15) ; lecture : les 9 de LECTURE ; qui_suis_je = tools/list', async () => {
    const firebase = noms(await (await demarrer({ modules: ['devis'], devisBase: fauxService() })).lister());
    for (const n of HUIT) assert.ok(firebase.includes(n), n);
    for (const n of firebase) assert.ok(!/_vente(_|$)/.test(n), n);
    assert.ok(!firebase.includes('modifier_reglages_devis'), 'réservé aux super admins');
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: fauxService() });
    const sql = noms(await s.lister());
    assert.deepEqual(sql, [...sans8(firebase), ...NOMS]);
    assert.ok(!sql.includes('modifier_reglages_devis'));
    const qui = await s.appeler('qui_suis_je', {});
    assert.deepEqual((qui.structuredContent ?? JSON.parse(qui.texte)).outils, sql);
    const l = await demarrer({ modules: ['devis'], source: 'sql', devisBase: fauxService(), profil: 'lecture' });
    const lecture = noms(await l.lister());
    assert.deepEqual(lecture.filter((n) => NOMS.includes(n)), LECTURE);
    for (const n of HUIT) assert.ok(!lecture.includes(n), n);
    const quiLecture = await l.appeler('qui_suis_je', {});
    assert.deepEqual((quiLecture.structuredContent ?? JSON.parse(quiLecture.texte)).outils, lecture);
  });

  test('SM6 mode SQL : tools/call direct de chacun des 8 → outil introuvable, service jamais appelé, aucune collection ne bouge ; mode Firebase : creer_article réussit', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: sv });
    // « Devis, un seul module » PR 3 (SC19, suite de la relecture Fable de la PR 859) : l'attente est durcie, rien n'est retiré.
    // (a) Avant les appels, tools/list du même serveur ne contient aucun des 8.
    const presents = noms(await s.lister());
    for (const n of HUIT) assert.ok(!presents.includes(n), `${n} encore dans tools/list`);
    const avant = horsCompteurs(s.collections);
    for (const n of HUIT) {
      const r = await s.appeler(n, ARGS_HUIT[n]);
      assert.equal(r.isError, true, `${n} devait être refusé`);
      assert.match(r.texte, /not found|introuvable|inconnu/i, n);
      // (b) Le refus est celui d'un outil absent (message de @modelcontextprotocol/sdk 1.32.0, dist/esm/server/mcp.js : « Tool <nom> not found »),
      // jamais le refus d'un outil qui existerait encore (« Article introuvable. »).
      assert.match(r.texte, new RegExp(`Tool ${n} not found`), n);
      assert.ok(!/introuvable/i.test(r.texte), `${n} : ${r.texte}`);
    }
    assert.equal(sv.appels.length, 0);
    assert.equal(horsCompteurs(s.collections), avant);
    // Contre-épreuve : en mode Firebase, le même creer_article réussit et ajoute un document.
    const f = await demarrer({ modules: ['devis'], devisBase: fauxService() });
    const n0 = (f.collections.devis_articles ?? []).length;
    const r = await f.appeler('creer_article', ARGS_HUIT.creer_article);
    assert.equal(r.isError, false, r.texte);
    assert.equal(f.collections.devis_articles.length, n0 + 1);
  });

  test('SM7 mode SQL, OAuth : creer_article_vente atteint le service (voie assistant_chatgpt, e-mail, action creer_article) ; devis_articles ne reçoit rien', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: sv });
    const avant = JSON.stringify(s.collections.devis_articles ?? null);
    const r = await s.appeler('creer_article_vente', { article: { libelle: 'Prise double', prixAchat: 100 } });
    assert.equal(r.isError, false, r.texte);
    assert.equal(sv.appels.length, 1);
    assert.deepEqual(sv.appels[0].appelant, { voie: 'assistant_chatgpt', email: EMAIL });
    assert.equal(sv.appels[0].demande.action, 'creer_article');
    assert.equal(JSON.stringify(s.collections.devis_articles ?? null), avant);
  });

  test('SM8 mode SQL, jeton fixe cia_… (sans e-mail) : lister_familles_vente et creer_article_vente → « Accès à la base refusé. », base jamais ouverte ; OAuth autorisé : une ouverture', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: vrai });
    for (const [nom, args] of [['lister_familles_vente', {}], ['creer_article_vente', { article: { libelle: 'Prise double', prixAchat: 100 } }]]) {
      const r = await s.appeler(nom, args, JETON);
      assert.equal(r.isError, true, nom);
      assert.match(r.texte, new RegExp(MESSAGE_ACCES_REFUSE.replace('.', '\\.')), nom);
    }
    assert.equal(pg.etat.ouvertures, 0);
    const ok = await s.appeler('lister_familles_vente', {});
    assert.equal(ok.isError, false, ok.texte);
    assert.equal(pg.etat.ouvertures, 1);
  });

  test('SM9 fiche illisible : 503 à froid ; dernière fiche connue à chaud (liste du mode SQL) ; à froid une seule lecture de la fiche, puis aucune', async () => {
    let panne = true;
    const envelopper = (d) => ({ ...d, async document(nom, id) { if (nom === 'reglages_maison' && panne) throw new Error('panne simulée'); return d.document(nom, id); } });
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: fauxService(), envelopper });
    const froid = await s.rpc({ method: 'tools/list' }, OAUTH_LEA);
    assert.equal(froid.status, 503);
    assert.equal(await froid.text(), '{"error":"indisponible"}');
    // À chaud : une lecture réussie, puis la panne (cache expiré) : la dernière fiche connue sert.
    panne = false;
    let t = 1_000;
    viderCacheConfigurationMaison();
    assert.deepEqual(await lireReglageDevisEcran(s.donnees, { maintenant: () => t }), { etat: 'present', brut: ['devis'], source: 'sql' });
    panne = true;
    t += DUREE_CACHE_ECRAN_MS + 1;
    assert.deepEqual(await lireReglageDevisEcran(s.donnees, { maintenant: () => t }), { etat: 'present', brut: ['devis'], source: 'sql' });
    const firebase = nomsDe({ etat: 'present', brut: ['devis'] }).filter((n) => n !== 'modifier_reglages_devis');
    assert.deepEqual(noms(await s.lister()), [...sans8(firebase), ...NOMS]);
    // Serveur à part : à froid, exactement une lecture de reglages_maison/ecran ; juste après, aucune.
    const lectures = [];
    const compter = (d) => ({ ...d, async document(nom, id) { if (nom === 'reglages_maison' && id === 'ecran') lectures.push(id); return d.document(nom, id); } });
    const c = await demarrer({ modules: ['devis'], source: 'sql', devisBase: fauxService(), envelopper: compter });
    await c.lister();
    assert.equal(lectures.length, 1);
    await c.lister();
    assert.equal(lectures.length, 1);
  });

  test('SM10 limite connue (décision de Jérôme du 30/11/2026 : les outils des devis restent en mode SQL) : une ligne d\'article SQL → « Article introuvable », rien de créé ; sans ligne, le brouillon se crée', async () => {
    const s = await demarrer({ modules: ['devis'], source: 'sql', devisBase: fauxService() });
    const avant = JSON.stringify(s.collections.devis_devis ?? null);
    const r = await s.appeler('creer_devis_brouillon', { affaireId: 'a1', destinataires: ['client@exemple.test'], lignes: [{ articleId: UUID_SQL, quantite: 1 }] });
    assert.equal(r.isError, true, r.texte);
    assert.match(r.texte, /Article introuvable/);
    assert.equal(JSON.stringify(s.collections.devis_devis ?? null), avant);
    const liste = await s.appeler('lister_devis', {});
    assert.equal(liste.isError, false, liste.texte);
    const n0 = (s.collections.devis_devis ?? []).length;
    const sansLigne = await s.appeler('creer_devis_brouillon', { affaireId: 'a1', destinataires: ['client@exemple.test'] });
    assert.equal(sansLigne.isError, false, sansLigne.texte);
    assert.equal(s.collections.devis_devis.length, n0 + 1);
  });

  test('SM16 plateforme des clients : la copie de outils-maison.js rend la même liste ; la copie de config.js a lireReglageDevisEcran ; une base → absent, zéro lecture', async () => {
    const copie = await import(new URL('../functions-plateforme/serveur/src/mcp/outils-maison.js', import.meta.url).href);
    const de = (reglage) => copie.outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, outilsDevisBase: OUTILS_DEVISBASE, reglage });
    assert.deepEqual(de({ etat: 'present', brut: ['devis'], source: 'sql' }).map((o) => o.nom), nomsDe({ etat: 'present', brut: ['devis'], source: 'sql' }));
    assert.deepEqual(de({ etat: 'present', brut: ['devis', ...MODULES_ACHATS], source: 'sql' }).map((o) => o.nom), nomsDe({ etat: 'present', brut: ['devis', ...MODULES_ACHATS], source: 'sql' }));
    assert.equal(de(undefined), OUTILS);
    const texte = readFileSync(new URL('../functions-plateforme/serveur/src/coeur/config.js', import.meta.url), 'utf8');
    assert.ok(texte.includes('export async function lireReglageDevisEcran'));
    assert.ok(!texte.includes('lireSourceDevisEcran'));
    let lectures = 0;
    const donnees = { base: 'clients/essai', async document() { lectures += 1; return { modules: ['devis'], [['source', 'devis'].join('_')]: 'sql' }; } };
    viderCacheConfigurationMaison();
    assert.deepEqual(await lireReglageDevisEcran(donnees), { etat: 'absent', brut: undefined, source: undefined });
    assert.equal(lectures, 0);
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
  test('L12.1 jeton fixe cia_… de profil complet : lier_article_interne_vente et lire_prix_reel_vente → « Accès à la base refusé. » par le VRAI service, base jamais ouverte', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devisbase'], devisBase: vrai });
    for (const [nom, args] of [['lier_article_interne_vente', { articleId: ID, referenceId: REF, quantite: 25, attendu: T0 }], ['lire_prix_reel_vente', { id: ID }]]) {
      const r = await s.appeler(nom, args, JETON);
      assert.equal(r.isError, true, nom);
      assert.match(r.texte, new RegExp(MESSAGE_ACCES_REFUSE.replace('.', '\\.')), nom);
    }
    assert.equal(pg.etat.ouvertures, 0);
  });
  test('L14.1 une réponse { ok: false, erreurs } du service pour un geste du lien arrive telle quelle ; un articleId qui n\'est pas un uuid → erreur, service jamais appelé', async () => {
    const refus = { ok: false, erreurs: { quantite: 'La quantité doit être plus grande que 0.' } };
    const sv = fauxService(() => refus);
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    const r = await s.appeler('lier_article_interne_vente', { articleId: ID, referenceId: REF, quantite: '0', attendu: T0 });
    assert.equal(r.isError, false);
    assert.deepEqual(r.structuredContent, refus);
    assert.deepEqual(JSON.parse(r.texte), refus);
    assert.equal(sv.appels.length, 1);
    const mauvais = await s.appeler('lier_article_interne_vente', { articleId: 'pas-un-uuid', referenceId: REF, attendu: T0 });
    assert.equal(mauvais.isError, true);
    assert.equal(sv.appels.length, 1);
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
  test('L13.1 gestes du lien : attendu mal formé → refus sans base ni plafond ; une écriture acceptée consomme le plafond ; la suivante → « Plafond atteint », base non rouverte ; lire_prix_reel_vente n\'est pas arrêtée par le plafond', async () => {
    const pg = fauxPg();
    const vrai = creerDevisBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrirConnexion, estCompteAutorise: async (e) => e === EMAIL });
    const s = await demarrer({ modules: ['devisbase'], devisBase: vrai, limites: { ecrituresParHeure: 1 } });
    const refus = await s.appeler('lier_article_interne_vente', { articleId: ID, referenceId: REF, attendu: 'pas-une-date' });
    assert.equal(refus.isError, false);
    assert.equal(refus.structuredContent.ok, false);
    assert.equal(pg.etat.ouvertures, 0);
    // acceptée par le service et le plafond : la base est ouverte (cette base sans 014 ni 016 répond « pas installé », isError : seul `ouvertures` compte)
    await s.appeler('lier_article_interne_vente', { articleId: ID, referenceId: REF, quantite: 25, attendu: T0 });
    assert.equal(pg.etat.ouvertures, 1);
    const bloque = await s.appeler('modifier_quantite_lien_vente', { articleId: ID, referenceId: REF, quantite: 30, attendu: T0 });
    assert.equal(bloque.isError, true);
    assert.match(bloque.texte, /Plafond atteint/);
    assert.equal(pg.etat.ouvertures, 1);
    // une lecture n'est pas arrêtée par le plafond (avec cette base elle répond « pas installé » : on ne vérifie pas isError === false)
    const lecture = await s.appeler('lire_prix_reel_vente', { id: ID });
    assert.ok(!/Plafond atteint/.test(lecture.texte), lecture.texte);
    assert.equal(pg.etat.ouvertures, 2);
  });
});

describe('9-10 journal et restauration du catalogue : profil complet seulement (limite 9)', () => {
  test('9-10 outil au profil complet seulement : ecriture et lecture ne voient ni lire_journal_vente ni restaurer_article_vente, tools/call refusé, service jamais appelé', async () => {
    for (const o of COMPLET_SEUL.map((n) => OUTILS_DEVISBASE.find((x) => x.nom === n))) assert.deepEqual(o.profils, ['complet'], o.nom);
    assert.equal(annotationsDe(OUTILS_DEVISBASE.find((o) => o.nom === 'lire_journal_vente')).readOnlyHint, true);
    assert.equal(annotationsDe(OUTILS_DEVISBASE.find((o) => o.nom === 'restaurer_article_vente')).readOnlyHint, false);
    for (const profil of ['ecriture', 'lecture']) {
      const sv = fauxService();
      const s = await demarrer({ modules: ['devisbase'], devisBase: sv, profil });
      const vus = noms(await s.lister());
      for (const n of COMPLET_SEUL) assert.ok(!vus.includes(n), `${profil} ${n}`);
      assert.ok(vus.includes('lire_article_vente') && vus.includes('modifier_article_vente') === (profil === 'ecriture'), `${profil} : les autres outils sont là`);
      assert.equal((await s.appeler('lire_journal_vente', {})).isError, true, profil);
      assert.equal((await s.appeler('restaurer_article_vente', { journalId: '7', apercu: false })).isError, true, profil);
      assert.equal(sv.appels.length, 0, profil);
    }
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    const vus = noms(await s.lister());
    for (const n of COMPLET_SEUL) assert.ok(vus.includes(n), `complet ${n}`);
    assert.equal((await s.appeler('restaurer_article_vente', { journalId: '7' })).isError, false);
    assert.equal((await s.appeler('restaurer_article_vente', { journalId: '7', apercu: false })).isError, false);
    assert.deepEqual(sv.appels.map((a) => a.avecPlafond), [false, true], 'aperçu sans plafond d\'écriture ; écriture avec');
    assert.deepEqual(sv.appels.map((a) => a.demande.action), ['restaurer_article', 'restaurer_article']);
    for (const a of sv.appels) assert.equal(a.appelant.voie, 'assistant_chatgpt');
  });
  test('9-10 restaurer_article_vente : voie, parOu ou email en argument → refus du schéma ; la description dit aperçu, accord et forcer', async () => {
    const sv = fauxService();
    const s = await demarrer({ modules: ['devisbase'], devisBase: sv });
    for (const [cle, valeur] of [['voie', 'n8n'], ['parOu', 'n8n'], ['email', 'autre@exemple.test']]) {
      assert.equal((await s.appeler('restaurer_article_vente', { journalId: '7', [cle]: valeur })).isError, true, cle);
    }
    assert.equal(sv.appels.length, 0);
    const d = OUTILS_DEVISBASE.find((o) => o.nom === 'restaurer_article_vente').description;
    assert.match(d, /APERÇU/);
    assert.match(d, /accord/);
    assert.match(d, /forcer/);
    assert.ok(!/Jérôme|Chevalier/i.test(d) && !contientNomClientEssai(d));
  });
});
