// Robot mensuel de contrôle des espaces (A63, 30/11/2026) : règles pures, passage complet avec un faux réseau, workflow (contrôles statiques).
// Lancer : node --test tests/robot-conformite.test.js   (ou npm run test:module robot-conformite, depuis tests/)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  lirePlan, problemesDuPlan, valeursAMasquer, elementN8n, elementBase, elementAlerte, jugerSauvegardes, construireDepot, verdict, VERSION_ROBOT,
} from '../scripts/robots/conformite/regles.js';
import { construireCourriel, OBJET_OK, OBJET_PROBLEME } from '../scripts/robots/conformite/rapport.js';
import { executer } from '../scripts/robots/conformite/robot.js';
import { politiqueAttendue, ANCIEN_NOM_POLITIQUE } from '../scripts/maison/alerte-refus-modele.js';
import { validerDepot, clesDuPlan } from '../functions/src/console/conformite.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

// Valeurs inventées (dépôt public) : aucune n'existe chez Google.
const PROJET = 'projet-essai-maison';
const PLAN = {
  espaces: [
    { cle: 'os', id: 'os', genre: 'os', n8n_url: 'https://n8n.exemple.test', modules: ['veille', 'devis'], lecture_projet: 'projet-essai-os', base: null },
    { cle: 'immeuble', id: 'immeuble', genre: 'immeuble', n8n_url: 'https://n8n.exemple.test', modules: [], lecture_projet: 'projet-essai-app', base: null, n8n_partage: true },
    { cle: 'atelierdupont', id: 'atelier-dupont', genre: 'maison', n8n_url: null, modules: ['achats'], lecture_projet: PROJET, base: { instance: `${PROJET}:europe-west9:base`, nom: 'carnet' } },
    { cle: 'menuiserie', id: 'menuiserie', genre: 'appartement', n8n_url: 'https://n8n.exemple.test', modules: ['devis'], lecture_projet: 'projet-essai-os', base: null },
  ],
  motifs: [],
};
const MAINTENANT = new Date('2026-12-02T06:00:00Z');
const maison = () => lirePlan(PLAN).espaces.find((e) => e.genre === 'maison');
const politiqueOk = (projet = PROJET, espace = 'atelier-dupont') => ({ ...politiqueAttendue({ projet, espace, canal: 'projects/x/notificationChannels/1' }) });

describe('A63-1 lecture du plan', () => {
  test('A63-1 garde les espaces bien formés, découpe l\'instance, ignore le reste', () => {
    const p = lirePlan({ espaces: [...PLAN.espaces, { cle: 'MAUVAIS', genre: 'maison' }, { cle: 'os', genre: 'os' }, null], motifs: ['note'] });
    assert.equal(p.espaces.length, 4);
    assert.equal(p.ignores, 3);
    assert.deepEqual(p.motifs, ['note']);
    assert.deepEqual(maison().base, { projet: PROJET, instance: 'base', nom: 'carnet' });
    assert.equal(p.espaces[1].n8n_partage, true);
    assert.deepEqual(lirePlan(null), { espaces: [], motifs: [], ignores: 0 });
  });
  test('A63-1 masque projets, identifiants, instances et adresses ; os et immeuble restent lisibles', () => {
    const v = valeursAMasquer(lirePlan(PLAN).espaces);
    for (const x of [PROJET, 'atelierdupont', 'atelier-dupont', 'carnet', 'https://n8n.exemple.test', 'projet-essai-os', 'menuiserie']) assert.ok(v.includes(x), x);
    assert.ok(!v.includes('os') && !v.includes('immeuble'));
  });
});

describe('A63-2 éléments du dépôt : jamais un vert sans preuve', () => {
  test('A63-2 n8n : « sans clé », sauf l\'immeuble qui partage le n8n du CRM', () => {
    const [os, imm] = lirePlan(PLAN).espaces;
    assert.equal(elementN8n(os).statut, 'sans_cle');
    assert.equal(elementN8n(imm).statut, 'partage');
  });
  test('A63-2 base : « non vérifié » pour une maison lue, « injoignable » sinon, « pas de base » ailleurs', () => {
    assert.equal(elementBase(maison()).statut, 'non_verifie');
    assert.equal(elementBase(maison(), { instanceLue: false }).statut, 'injoignable');
    assert.equal(elementBase(lirePlan(PLAN).espaces[0]).statut, 'sans_base');
  });
});

describe('A63-3 sauvegardes de la base', () => {
  const inst = { state: 'RUNNABLE', settings: { backupConfiguration: { enabled: true, pointInTimeRecoveryEnabled: true } } };
  test('A63-3 récente et tout activé : OK', () => {
    const r = jugerSauvegardes({ espace: maison(), instance: inst, bases: [{ name: 'carnet' }], sauvegardes: [{ status: 'SUCCESSFUL', endTime: '2026-12-02T01:10:00Z' }, { status: 'FAILED', endTime: '2026-12-02T05:00:00Z' }], maintenant: MAINTENANT });
    assert.equal(r.etat, 'ok');
    assert.equal(r.derniere, '2026-12-02T01:10:00.000Z');
  });
  test('A63-3 trop vieille, désactivée, base absente, instance arrêtée : chaque point est dit', () => {
    const r = jugerSauvegardes({ espace: maison(), instance: { state: 'SUSPENDED', settings: { backupConfiguration: { enabled: false } } }, bases: [], sauvegardes: [{ status: 'SUCCESSFUL', endTime: '2026-11-29T01:00:00Z' }], maintenant: MAINTENANT });
    assert.equal(r.etat, 'defaut');
    assert.equal(r.points.length, 5);
    assert.ok(r.points.some((p) => /il y a 77 h/.test(p)));
  });
  test('A63-3 aucune sauvegarde réussie ; instance illisible ; pas de base', () => {
    assert.deepEqual(jugerSauvegardes({ espace: maison(), instance: inst, bases: [{ name: 'carnet' }], sauvegardes: [], maintenant: MAINTENANT }).points, ['aucune sauvegarde réussie trouvée']);
    assert.equal(jugerSauvegardes({ espace: maison(), lue: false }).etat, 'injoignable');
    assert.equal(jugerSauvegardes({ espace: lirePlan(PLAN).espaces[0] }).etat, 'sans_base');
  });
  test('A63-3 N1 liste des bases ou des sauvegardes illisible (null) : un point dit, jamais un silence', () => {
    const r = jugerSauvegardes({ espace: maison(), instance: inst, bases: null, sauvegardes: [{ status: 'SUCCESSFUL', endTime: '2026-12-02T01:10:00Z' }], maintenant: MAINTENANT });
    assert.equal(r.etat, 'defaut');
    assert.deepEqual(r.points, ['liste des bases illisible']);
    const s2 = jugerSauvegardes({ espace: maison(), instance: inst, bases: [{ name: 'carnet' }], sauvegardes: null, maintenant: MAINTENANT });
    assert.deepEqual(s2.points, ['liste des sauvegardes illisible']);
  });
});

describe('A63-4 alerte des refus (modèle partagé scripts/maison/alerte-refus-modele.js)', () => {
  test('A63-4 conforme : OK ; hors maison : omise (non vérifié)', () => {
    assert.deepEqual(elementAlerte(maison(), { politiques: [politiqueOk()] }), { statut: 'ok', defauts: [] });
    assert.equal(elementAlerte(lirePlan(PLAN).espaces[0], { politiques: [] }), null);
  });
  test('A63-4 absente, désactivée, sans canal : défaut avec le détail', () => {
    assert.equal(elementAlerte(maison(), { politiques: [] }).statut, 'defaut');
    const r = elementAlerte(maison(), { politiques: [{ ...politiqueOk(), enabled: false, notificationChannels: [] }] });
    assert.equal(r.statut, 'defaut');
    assert.deepEqual(r.defauts.map((d) => d.detail).sort(), ['aucun canal e-mail', 'désactivée']);
  });
  test('A63-4 ancien nom : à vérifier ; liste illisible : injoignable', () => {
    const r = elementAlerte(maison(), { politiques: [{ ...politiqueOk(), displayName: ANCIEN_NOM_POLITIQUE }] });
    assert.equal(r.statut, 'a_verifier');
    assert.equal(r.defauts.length, 1);
    assert.equal(elementAlerte(maison(), { politiques: null, lue: false }).statut, 'injoignable');
  });
});

describe('A63-5 dépôt accepté par la porte (même validateur que le serveur)', () => {
  // Registre brut (forme de la fiche privée) qui donne les mêmes clés que PLAN : le dépôt est validé contre le VRAI clesDuPlan du serveur.
  const REGISTRE = { espaces: [
    { id: 'atelier-dupont', genre: 'maison', nom: 'Atelier Dupont', etat: 'en_service', lecture_projet: PROJET, base: { instance: `${PROJET}:europe-west9:base`, nom: 'carnet' } },
    { id: 'menuiserie', genre: 'appartement', nom: 'Menuiserie', etat: 'en_service', cree_le: '2026-11-29' },
  ] };
  test('A63-5 construireDepot passe validerDepot avec les clés du plan', () => {
    const espaces = lirePlan(PLAN).espaces;
    const clesConnues = clesDuPlan(REGISTRE);
    assert.deepEqual(clesConnues, espaces.map((e) => e.cle), 'le registre d\'essai donne exactement les clés du plan');
    const resultats = espaces.map((espace) => ({
      espace, n8n: elementN8n(espace), base: elementBase(espace), sauvegardes: { etat: 'ok', points: [] },
      alerte: elementAlerte(espace, { politiques: espace.genre === 'maison' ? [] : null }),
    }));
    const depot = construireDepot({ resultats, le: MAINTENANT.toISOString(), declencheur: 'mensuel' });
    assert.equal(depot.passage.version_robot, VERSION_ROBOT);
    const { depot: valide, motifs } = validerDepot(depot, { clesConnues, maintenant: MAINTENANT });
    assert.deepEqual(motifs, []);
    assert.equal(valide.espaces.length, 4);
    assert.equal(valide.espaces[0].alerte.statut, 'non_verifie');
    assert.equal(valide.espaces[2].base.statut, 'non_verifie');
    // Une clé hors du vrai plan est refusée (preuve que la validation porte).
    assert.equal(validerDepot({ ...depot, espaces: [{ ...depot.espaces[0], cle: 'inconnu' }] }, { clesConnues, maintenant: MAINTENANT }).depot, null);
  });
  test('A63-5 verdict : PROBLÈME si plan, dépôt, alerte ou sauvegarde en défaut', () => {
    const ok = [{ alerte: { statut: 'ok' }, sauvegardes: { etat: 'ok' } }];
    assert.equal(verdict({ planOk: true, depotOk: true, resultats: ok }), 'OK');
    assert.equal(verdict({ planOk: false, depotOk: true, resultats: ok }), 'PROBLÈME');
    assert.equal(verdict({ planOk: true, depotOk: false, resultats: ok }), 'PROBLÈME');
    assert.equal(verdict({ planOk: true, depotOk: true, resultats: [{ alerte: null, sauvegardes: { etat: 'defaut' } }] }), 'PROBLÈME');
    assert.equal(verdict({ planOk: true, depotOk: true, resultats: ok, problemesPlan: ['x'] }), 'PROBLÈME');
    assert.equal(verdict({ planOk: true, depotOk: true, resultats: [{ alerte: { statut: 'a_verifier' }, sauvegardes: { etat: 'ok' } }] }), 'OK', 'N7 : « À vérifier » garde OK (voulu)');
  });
});

describe('A63-8 plan dégradé : jamais un passage vert (relecture Fable B1, N2)', () => {
  test('A63-8 notes de la Console (registre illisible) : problème', () => {
    const p = lirePlan({ espaces: PLAN.espaces.slice(0, 2), motifs: ['registre illisible pour l\'instant'] });
    assert.equal(problemesDuPlan(p).length, 1);
  });
  test('A63-8 corps vide {} : CRM absent, problème', () => {
    assert.deepEqual(problemesDuPlan(lirePlan({})), ['ligne du CRM absente de la liste']);
  });
  test('A63-8 espaces rejetés par le robot : problème', () => {
    const p = lirePlan({ espaces: [PLAN.espaces[0], { cle: 'X Y', genre: 'maison' }], motifs: [] });
    assert.deepEqual(problemesDuPlan(p), ['1 espace(s) rejeté(s) par le robot (forme invalide)']);
  });
  test('A63-8 liste SANS maison (CRM + immeuble seulement) : pas un problème', () => {
    assert.deepEqual(problemesDuPlan(lirePlan({ espaces: PLAN.espaces.slice(0, 2), motifs: [] })), []);
  });
  test('A63-8 N2 base mal formée : jamais « Pas de base », injoignable et sauvegardes en défaut', () => {
    const e = lirePlan({ espaces: [PLAN.espaces[0], { ...PLAN.espaces[2], base: { instance: 'pas-une-instance', nom: 'carnet' } }], motifs: [] }).espaces[1];
    assert.equal(e.base_invalide, true);
    assert.equal(elementBase(e).statut, 'injoignable');
    assert.equal(elementAlerte(e, { politiques: [] }).statut, 'injoignable');
    assert.equal(jugerSauvegardes({ espace: e }).etat, 'defaut');
    assert.equal(problemesDuPlan(lirePlan({ espaces: [PLAN.espaces[0], { ...PLAN.espaces[2], base: 'x' }], motifs: [] })).length, 1);
  });
});

/** Faux réseau : répond selon l'adresse ; note chaque appel. */
function fauxReseau({ planStatut = 200, depotStatut = 200, politiques = [politiqueOk()] } = {}) {
  const appels = [];
  const repondre = (statut, corps) => ({ ok: statut >= 200 && statut < 300, status: statut, json: async () => corps });
  const fetch = async (adresse, options = {}) => {
    const corps = options.body ? JSON.parse(options.body) : null;
    appels.push({ adresse, methode: options.method, entetes: options.headers, corps });
    if (adresse.endsWith('/consoleConformiteRobot')) {
      if (corps.action === 'plan') return repondre(planStatut, planStatut === 200 ? PLAN : { erreur: 'Accès refusé.' });
      return repondre(depotStatut, depotStatut === 200 ? { ok: true, espaces: corps.depot.espaces.length, defauts: 0 } : { ok: false });
    }
    if (adresse.includes('/backupRuns')) return repondre(200, { items: [{ status: 'SUCCESSFUL', endTime: '2026-12-02T01:10:00Z' }] });
    if (adresse.includes('/databases')) return repondre(200, { items: [{ name: 'carnet' }] });
    if (adresse.includes('sqladmin')) return repondre(200, { state: 'RUNNABLE', settings: { backupConfiguration: { enabled: true, pointInTimeRecoveryEnabled: true } } });
    if (adresse.includes('alertPolicies')) return repondre(200, { alertPolicies: politiques });
    return repondre(404, null);
  };
  return { fetch, appels };
}
function fauxJournal() {
  const lignes = [];
  return {
    lignes,
    masquer: (v) => lignes.push(`::add-mask::${v}`), compte: (l, n) => lignes.push(`${l} : ${n}`), etape: (l, ok) => lignes.push(`${ok ? '✓' : '✗'} ${l}`),
    erreur: (c) => lignes.push(`::error::${c}`), resultat: (ok) => lignes.push(`résultat : ${ok ? 'OK' : 'PROBLÈME'}`),
  };
}
const ENV = { INTERNE_CONTROLE_ESPACES_PORTE: 'https://europe-west9-projet-essai-os.cloudfunctions.net/consoleConformiteRobot', ROBOT_JETON_ID: 'jeton-id-essai', ROBOT_JETON_ACCES: 'jeton-acces-essai', ROBOT_DECLENCHEUR: 'mensuel' };
const SECRETS = { SMTP_ROBOT: '{}', RECAP_DESTINATAIRE: 'destinataire@exemple.test' };
function fauxCourrier() {
  const envois = [];
  return { envois, charger: async () => ({ createTransport: () => ({ sendMail: async (m) => { envois.push(m); return { accepted: [m.to] }; }, close() {} }) }) };
}

describe('A63-6 passage complet (faux réseau)', () => {
  test('A63-6 tout va bien : plan, lectures en GET seulement chez Google, dépôt, e-mail OK, sortie 0', async () => {
    const reseau = fauxReseau();
    const journal = fauxJournal();
    const courrier = fauxCourrier();
    const smtp = JSON.stringify({ hote: 'smtp.exemple.test', port: 465, utilisateur: 'robot', mot_de_passe: 'x', de: 'robot@exemple.test' });
    const r = await executer({ env: ENV, fetch: reseau.fetch, journal, secrets: { ...SECRETS, SMTP_ROBOT: smtp }, chargerNodemailer: courrier.charger, maintenant: () => MAINTENANT });
    assert.equal(r.verdict, 'OK');
    assert.equal(r.code, 0);
    assert.equal(courrier.envois.length, 1);
    assert.equal(courrier.envois[0].subject, OBJET_OK);
    const google = reseau.appels.filter((a) => !a.adresse.endsWith('/consoleConformiteRobot'));
    assert.equal(google.length, 4, '3 lectures Cloud SQL + 1 lecture Monitoring, seulement pour la maison');
    for (const a of google) {
      assert.equal(a.methode, 'GET');
      assert.equal(a.entetes['x-goog-user-project'], PROJET);
    }
    const porte = reseau.appels.filter((a) => a.adresse.endsWith('/consoleConformiteRobot'));
    assert.deepEqual(porte.map((a) => a.corps.action), ['plan', 'deposer']);
    for (const a of porte) assert.equal(a.entetes['X-Robot-Jeton'], 'jeton-id-essai');
    assert.equal(r.depot.passage.declencheur, 'mensuel');
    // Journal public : masques posés AVANT tout compte, et aucune valeur en clair hors des masques.
    const horsMasques = journal.lignes.filter((l) => !l.startsWith('::add-mask::')).join('\n');
    for (const v of [PROJET, 'atelier-dupont', 'carnet', 'jeton-id-essai', 'jeton-acces-essai']) assert.ok(!horsMasques.includes(v), v);
    assert.ok(journal.lignes.includes(`::add-mask::${PROJET}`));
  });
  test('A63-6 porte refusée : PROBLÈME, aucun appel à Google, e-mail quand même, sortie 1', async () => {
    const reseau = fauxReseau({ planStatut: 403 });
    const courrier = fauxCourrier();
    const smtp = JSON.stringify({ hote: 'smtp.exemple.test', port: 465, utilisateur: 'robot', mot_de_passe: 'x', de: 'robot@exemple.test' });
    const r = await executer({ env: ENV, fetch: reseau.fetch, journal: fauxJournal(), secrets: { ...SECRETS, SMTP_ROBOT: smtp }, chargerNodemailer: courrier.charger, maintenant: () => MAINTENANT });
    assert.equal(r.verdict, 'PROBLÈME');
    assert.equal(r.code, 1);
    assert.equal(reseau.appels.length, 1);
    assert.equal(courrier.envois[0].subject, OBJET_PROBLEME);
    assert.match(courrier.envois[0].text, /E_PLAN_403/);
  });
  test('A63-6 B1 plans dégradés (registre illisible, {}, tous rejetés) : PROBLÈME, sortie 1, e-mail PROBLÈME', async () => {
    const smtp = JSON.stringify({ hote: 'smtp.exemple.test', port: 465, utilisateur: 'robot', mot_de_passe: 'x', de: 'robot@exemple.test' });
    for (const corps of [{ espaces: PLAN.espaces.slice(0, 2), motifs: ['registre illisible pour l\'instant'] }, {}, { espaces: [{ cle: 'X Y', genre: 'maison' }], motifs: [] }]) {
      const courrier = fauxCourrier();
      const fetch = async (adresse, options) => {
        const c = JSON.parse(options.body);
        return { ok: true, status: 200, json: async () => (c.action === 'plan' ? corps : { ok: true }) };
      };
      const r = await executer({ env: ENV, fetch, journal: fauxJournal(), secrets: { ...SECRETS, SMTP_ROBOT: smtp }, chargerNodemailer: courrier.charger, maintenant: () => MAINTENANT });
      assert.equal(r.verdict, 'PROBLÈME', JSON.stringify(corps));
      assert.equal(r.code, 1);
      assert.equal(courrier.envois[0].subject, OBJET_PROBLEME);
    }
  });
  test('A63-6 N1 la liste des bases refusée (403) : PROBLÈME, point dit dans l\'e-mail', async () => {
    const reseau = fauxReseau();
    const fetch = async (adresse, options) => (adresse.includes('/databases') ? { ok: false, status: 403, json: async () => null } : reseau.fetch(adresse, options));
    const courrier = fauxCourrier();
    const smtp = JSON.stringify({ hote: 'smtp.exemple.test', port: 465, utilisateur: 'robot', mot_de_passe: 'x', de: 'robot@exemple.test' });
    const r = await executer({ env: ENV, fetch, journal: fauxJournal(), secrets: { ...SECRETS, SMTP_ROBOT: smtp }, chargerNodemailer: courrier.charger, maintenant: () => MAINTENANT });
    assert.equal(r.verdict, 'PROBLÈME');
    assert.match(courrier.envois[0].text, /liste des bases illisible/);
  });
  test('A63-6 alerte absente : PROBLÈME dans l\'e-mail ; sans boîte d\'envoi : rien, sortie 1', async () => {
    const courrier = fauxCourrier();
    const smtp = JSON.stringify({ hote: 'smtp.exemple.test', port: 465, utilisateur: 'robot', mot_de_passe: 'x', de: 'robot@exemple.test' });
    const r = await executer({ env: ENV, fetch: fauxReseau({ politiques: [] }).fetch, journal: fauxJournal(), secrets: { ...SECRETS, SMTP_ROBOT: smtp }, chargerNodemailer: courrier.charger, maintenant: () => MAINTENANT });
    assert.equal(r.verdict, 'PROBLÈME');
    assert.match(courrier.envois[0].text, /absente/);
    const vide = await executer({ env: ENV, fetch: fauxReseau().fetch, journal: fauxJournal(), secrets: {}, chargerNodemailer: courrier.charger });
    assert.equal(vide.code, 1);
  });
  test('A63-6 e-mail : textes échappés dans le HTML, limites dites', () => {
    const espace = { ...maison(), id: '<b>x</b>' };
    const c = construireCourriel({ date: MAINTENANT, verdict: 'OK', planOk: true, depotOk: true, resultats: [{ espace, n8n: elementN8n(espace), base: elementBase(espace), alerte: null, sauvegardes: { etat: 'ok', points: [], derniere: null } }], declencheur: 'manuel' });
    assert.ok(!c.html.includes('<b>x</b>'));
    assert.match(c.texte, /ne le sont pas/);
    assert.match(c.texte, /Charles, assistant personnel de Jérôme Chevalier/);
  });
});

describe('A63-7 workflow (dépôt public)', () => {
  const yml = lire('.github/workflows/interne-controle-espaces.yml');
  test('A63-7 nom, cron mensuel, lancement manuel, droits minimaux, main seulement, actions épinglées', () => {
    assert.match(yml, /\nname: interne - conformité - contrôle mensuel des espaces\n/);
    assert.ok(yml.includes("- cron: '0 6 2 * *'"));
    assert.match(yml, /\n  workflow_dispatch:\n/);
    assert.match(yml, /\npermissions:\n  contents: read\n  id-token: write\n\n/);
    assert.ok(!/contents: write|write-all|pull-requests:|issues:/.test(yml));
    assert.match(yml, /if: github\.ref == 'refs\/heads\/main'/);
    for (const [, ref, reste] of yml.matchAll(/uses:\s*(\S+)(.*)/g)) {
      assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, ref);
      assert.match(reste, /# v\d/, ref);
    }
    const sans = yml.replace(/^#.*$/gm, '');
    assert.ok(!/upload-artifact|actions\/cache|GITHUB_STEP_SUMMARY|ACTIONS_STEP_DEBUG: *true|set -x|cache:/.test(sans));
    assert.match(yml, /persist-credentials: false/);
    for (const c of yml.matchAll(/run: [^\n]*\bnpm (ci|i|install)\b[^\n]*/g)) assert.match(c[0], /--ignore-scripts/);
    assert.ok(yml.indexOf('secrets-tri.js') < yml.indexOf('run: npm ci'));
  });
  test('A63-7 fédération sans clé : aucun fichier d\'identité, rien dans l\'environnement, identité de la porte avec e-mail', () => {
    assert.ok(!/credentials_json|GOOGLE_APPLICATION_CREDENTIALS|INTERNE_CONTROLE_ESPACES_GCP/.test(yml));
    assert.equal((yml.match(/create_credentials_file: false/g) ?? []).length, 2);
    assert.equal((yml.match(/export_environment_variables: false/g) ?? []).length, 2);
    assert.match(yml, /workload_identity_provider: \$\{\{ vars\.INTERNE_WIF_FOURNISSEUR \}\}/);
    assert.match(yml, /token_format: id_token\n\s+id_token_audience: \$\{\{ vars\.INTERNE_CONTROLE_ESPACES_PORTE \}\}\n\s+id_token_include_email: true/);
    assert.ok(!/projects\/\d+|chevalier-ia-[a-z0-9]/.test(yml), 'aucun projet ni numéro en dur');
  });
  test('A63-7 la porte n\'accepte que le compte du robot (même nom que chez Google)', () => {
    assert.match(lire('functions/src/index.js'), /compteRobot: \(\) => compteDeService\('interne-controle-espaces'\)/);
  });
  test('A63-7 le code du robot ne fait que lire chez Google (aucun POST, PATCH, PUT ni DELETE hors de la porte)', () => {
    const code = lire('scripts/robots/conformite/robot.js');
    assert.ok(!/methode: '(PATCH|PUT|DELETE)'/.test(code));
    assert.equal((code.match(/methode: 'POST'/g) ?? []).length, 2, 'seulement plan et deposer, vers la porte');
  });
});
