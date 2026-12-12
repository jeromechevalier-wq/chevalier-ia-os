// Module Prévisionnel, PR 5 : les PORTES du serveur (functions/src/base/previsionnel-base.js + previsionnel-gestes.js). Un test par critère 5.1 à 5.12 du brief.
// Les scénarios sont écrits une fois dans tests/_previsionnel-scenarios.js et joués ici contre un faux PostgreSQL en mémoire (tests/_previsionnel-fausse-base.js, qui rejoue la
// migration 081) ; les mêmes, contre le VRAI PostgreSQL, par outils/base/tester-previsionnel-porte.mjs (à la main, hors coche). Données INVENTÉES, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as porteBase from '../functions/src/base/porte-base.js';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { scenarios, ADRESSE, TITULAIRE, INTRUS, NOM } from './_previsionnel-scenarios.js';

const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const ORIGINE = 'https://site-essai.web.app';

function fauxStockage() {
  const fichiers = new Map();
  return {
    async ecrire(bucket, nom, contenu, { remplacer } = {}) { if (fichiers.has(nom) && remplacer === false) throw Object.assign(new Error('dup'), { statut: 409 }); fichiers.set(nom, { contenu: Buffer.from(contenu) }); },
    async lire(bucket, nom) { const f = fichiers.get(nom); return f ? { contenu: f.contenu, contentType: 'application/octet-stream' } : null; },
    cles: () => [...fichiers.keys()],
  };
}

function monter({ panne = null, installe = true } = {}) {
  const base = fausseBase({ panne, installe });
  const stockage = fauxStockage();
  const journal = [];
  const creerService = ({ previsionnel = [ADRESSE], titulaires = [TITULAIRE] } = {}) => creerServicePrevisionnel({
    lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage,
    comptesPrevisionnel: previsionnel, comptesTitulaires: titulaires, journal: (e) => journal.push(e),
  });
  const service = creerService();
  const ctx = {
    journal, stockage, creerService, ouvertures: base.ouvertures, base,
    async appeler(action, demande = {}, email = ADRESSE) { return service.executer({ voie: 'navigateur', email }, { ...demande, action }); },
    async deposer(octets, nom = NOM, extra = {}) { return ctx.appeler('previsionnel_deposer_fichier', { nom, contenu: Buffer.from(octets).toString('base64'), ...extra }); },
  };
  return ctx;
}

describe('Prévisionnel, portes (critères 5.1 à 5.12)', () => {
  for (const sc of scenarios) test(sc.nom, async () => { await sc.essai(monter()); });
});

describe('5.9 routes directes : la porte HTTP refuse tout accès direct aux tables, fonctions et dossiers du module', () => {
  function porte() {
    const ctx = monter();
    const service = ctx.creerService();
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), verifierJeton: async (j) => ({ email: j, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' }),
      estCompteAutorise: async () => true, ouvrirConnexion: ctx.base.ouvrir, stockage: ctx.stockage, servicesEcran: [service], originesParDefaut: () => [ORIGINE],
    });
    return { gestionnaire, ctx };
  }
  const requete = (methode, url, entetes, corps) => { const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v])); return { method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }; };
  const reponse = () => ({ statut: null, corps: undefined, status(s) { this.statut = s; return this; }, set() { return this; }, send(b) { this.corps = b; return this; }, end() { return this; }, json() { return typeof this.corps === 'string' ? JSON.parse(this.corps) : this.corps; } });
  const NAV = { Authorization: `Bearer ${ADRESSE}`, Origin: ORIGINE };
  const N8N = { 'X-Porte-Cle': 'n'.repeat(64) };
  const NOMS = ['previsionnel_lignes', 'previsionnel_changements', 'v_previsionnel_cases'];

  for (const [voie, entetes] of [['navigateur', NAV], ['n8n', N8N]]) {
    test(`5.9 routes directes : voie ${voie}, table, vue et fonction « previsionnel_* » : 403 voie_refusee, base jamais ouverte`, async () => {
      const { gestionnaire, ctx } = porte();
      for (const nom of NOMS) for (const methode of ['GET', 'POST', 'PATCH']) {
        const res = reponse();
        await gestionnaire(requete(methode, `/rest/v1/${nom}?select=id`, entetes, {}), res);
        assert.equal(res.statut, 403, `${methode} ${nom}`);
        assert.equal(res.json().code, 'voie_refusee', `${methode} ${nom}`);
      }
      for (const nom of ['previsionnel_changer_montant', 'previsionnel_valider_mois']) {
        const res = reponse();
        await gestionnaire(requete('POST', `/rest/v1/rpc/${nom}`, entetes, {}), res);
        assert.equal(res.statut, 403, `rpc ${nom}`);
        assert.equal(res.json().code, 'voie_refusee', `rpc ${nom}`);
      }
      assert.equal(ctx.ouvertures(), 0);
    });
  }
  test('5.9 routes directes : une action `previsionnel_*` est refusée à n8n avant la base, acceptée depuis l\'écran', async () => {
    const { gestionnaire, ctx } = porte();
    const res = reponse();
    await gestionnaire(requete('POST', '/action/previsionnel_lire_etat', N8N, {}), res);
    assert.equal(res.statut, 403);
    assert.equal(ctx.ouvertures(), 0);
    const ok = reponse();
    await gestionnaire(requete('POST', '/action/previsionnel_lire_etat', NAV, {}), ok);
    assert.equal(ok.statut, 200);
    assert.equal(ok.json().aucun_fichier, true);
  });
  test('5.7 le dossier previsionnel/ : signer, deposer et lien le refusent par la porte HTTP, et il n\'est dans aucune liste', async () => {
    const { gestionnaire, ctx } = porte();
    for (const [methode, url] of [['POST', '/storage/v1/object/sign/previsionnel/2026/a.xlsx'], ['POST', '/storage/v1/object/previsionnel/2026/a.xlsx'], ['GET', '/storage/v1/object/sign/previsionnel/2026/a.xlsx?token=x']]) {
      const res = reponse();
      await gestionnaire(requete(methode, url, NAV, {}), res);
      assert.ok([403, 404].includes(res.statut), `${methode} ${url} : ${res.statut}`);
    }
    assert.equal(ctx.stockage.cles().length, 0);
    assert.ok(!porteBase.DOSSIERS.includes('previsionnel'));
    for (const nom of ['LECTURES_NAVIGATEUR', 'LECTURES_ASSISTANT', 'RPC_NAVIGATEUR', 'RPC_ASSISTANT']) {
      const v = porteBase[nom];
      if (Array.isArray(v)) for (const e of v) assert.ok(!/previsionnel/i.test(String(e)), `${nom} cite ${e}`);
    }
    assert.ok(!/previsionnel/i.test(readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8')));
  });
});

describe('5.1 base non installée, base indisponible', () => {
  test('5.1 migration 081 absente : 503 non_installe, message clair', async () => {
    const ctx = monter({ installe: false });
    await assert.rejects(ctx.appeler('previsionnel_lire_etat'), (e) => e.statut === 503 && e.code === 'non_installe');
  });
  test('5.1 erreur interne de la base : 500 erreur_base, message neutre, sans détail (ni montant ni nom)', async () => {
    const ctx = monter();
    const { fabriquerClasseur } = await import('./_previsionnel-classeur.js');
    await ctx.deposer(fabriquerClasseur().octets);
    ctx.base.mettrePanne('erreur_base');
    const e = await ctx.appeler('previsionnel_lire_etat').then(() => null, (x) => x);
    assert.ok(e, 'une erreur est attendue');
    assert.equal(e.statut, 500);
    assert.equal(e.code, 'erreur_base');
    assert.ok(!/100,00|Salarié|57014|inconnu/.test(e.message));
    assert.ok(ctx.journal.some((j) => j.statut === 'erreur' && j.code === 'erreur_base'));
  });
});
