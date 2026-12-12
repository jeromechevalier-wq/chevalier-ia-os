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

describe('5.12 routes directes : la porte HTTP refuse tout accès direct aux tables et fonctions du module', () => {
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
  const N8N = { Authorization: `Bearer ${'n'.repeat(64)}` };

  test('5.12 une table ou une fonction `previsionnel_*` : refusée par voie_refusee, base jamais ouverte, même depuis l\'écran', async () => {
    const { gestionnaire, ctx } = porte();
    for (const entetes of [NAV, N8N]) {
      for (const [m, u] of [['GET', '/rest/v1/previsionnel_lignes?select=*'], ['GET', '/rest/v1/v_previsionnel_cases?select=*'], ['POST', '/rest/v1/rpc/previsionnel_f_changer_montant'], ['POST', '/rest/v1/rpc/f_valider_mois']]) {
        const res = reponse();
        await gestionnaire(requete(m, u, entetes, {}), res);
        if (u.includes('f_valider_mois')) continue;
        assert.equal(res.statut, 403, `${m} ${u}`);
        assert.equal(res.json().code, 'voie_refusee');
      }
    }
    assert.equal(ctx.ouvertures(), 0);
  });
  test('5.12 les actions : refusées à n8n avant la base, acceptées depuis l\'écran', async () => {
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
  test('5.12 le dossier previsionnel/ n\'est pas un dossier de stockage de la porte (ni signer, ni déposer, ni lien)', () => {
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
  test('5.1 erreur interne de la base : message neutre, sans détail (ni montant ni nom)', async () => {
    const ctx = monter({ panne: 'erreur_base' });
    await ctx.deposer(Buffer.from('x')).catch(() => {});
    const e = await ctx.appeler('previsionnel_lire_etat').catch((x) => x);
    assert.ok(!JSON.stringify({ m: e.message, c: e.code }).match(/100,00|Salarié/));
  });
});
