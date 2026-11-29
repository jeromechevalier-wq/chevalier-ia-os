// La clé d'API n8n porte le nom de son espace, <NOM>_N8N_API_KEY (décisions de Jérôme du 28/11/2026) : lecteur functions/src/securite/cle-n8n.js,
// champ `espace` de la fiche reglages_maison/maison (lu avec tolérance), fonctions sans liaison au déploiement, script scripts/maison-espace.js.
// Un test par critère, le nom commence par son numéro (N1…). Aucun appel réseau : faux Secret Manager et faux réseau partout.
// Dépôt public : identifiants inventés seulement (atelier-dupont → ATELIERDUPONT_N8N_API_KEY), jamais un espace ni un nom de secret réel.
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nomCleN8n } from '../functions/src/securite/nom-espace.js';
import {
  creerLecteurCleApiN8n, creerLecteurN8nDiffere, ANCIEN_NOM_CLE_N8N, DUREE_CACHE_CLE_N8N_MS, JOURNAUX_CLE_N8N, METHODES_LECTEUR_N8N, codeErreurSecret, TEXTE_CLE_ABSENTE,
} from '../functions/src/securite/cle-n8n.js';
import { validerReglagesMaison, espaceDe } from '../functions/src/securite/reglages-maison.js';
import { creerLecteurN8n, ErreurN8n } from '../functions-plateforme/src/n8n.js';
import { principal, lireArguments } from '../scripts/maison-espace.js';

const racine = fileURLToPath(new URL('../', import.meta.url));
const lire = (f) => readFileSync(join(racine, f), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const VALEUR = 'valeur-piege-de-la-cle-0123456789';
const ANCIENNE = 'ancienne-valeur-piege-9876543210';

/** Faux Secret Manager : `secrets` { nom: valeur | Error } ; note chaque nom demandé. */
function fauxSecrets(secrets) {
  const appels = [];
  const lireSecret = async (nom) => {
    appels.push(nom);
    const v = secrets[nom];
    if (v instanceof Error) throw v;
    if (v === undefined) throw Object.assign(new Error(`Secret [projects/p/secrets/${nom}] not found`), { code: 5 });
    return v;
  };
  return { lireSecret, appels };
}
const erreurGrpc = (code, nom) => Object.assign(new Error(`${code} : projects/projet-essai/secrets/${nom}/versions/latest refusé`), { code });

describe('N1 le nom vient de nomCleN8n', () => {
  test('N1 atelier-dupont → ATELIERDUPONT_N8N_API_KEY ; os → OS_N8N_API_KEY ; immeuble → IMMEUBLE_N8N_API_KEY (Secret Manager appelé avec ce nom)', async () => {
    for (const [espace, nom] of [['atelier-dupont', 'ATELIERDUPONT_N8N_API_KEY'], ['os', 'OS_N8N_API_KEY'], ['immeuble', 'IMMEUBLE_N8N_API_KEY']]) {
      assert.equal(nomCleN8n(espace), nom);
      const s = fauxSecrets({ [nom]: VALEUR });
      const cle = creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => espace, journal: () => {} });
      assert.equal(await cle(), VALEUR);
      assert.deepEqual(s.appels, [nom], espace);
    }
  });
});

describe('N2 nouveau secret présent : lu seul, cache de 5 minutes', () => {
  test('N2 l\'ancien n\'est pas lu ; 2e lecture dans les 5 minutes sans appel ; relu après 5 minutes', async () => {
    let t = 1_000;
    const s = fauxSecrets({ ATELIERDUPONT_N8N_API_KEY: VALEUR, [ANCIEN_NOM_CLE_N8N]: ANCIENNE });
    const journaux = [];
    const cle = creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => 'atelier-dupont', journal: (e) => journaux.push(e), maintenant: () => t });
    assert.equal(await cle(), VALEUR);
    t += DUREE_CACHE_CLE_N8N_MS - 1;
    assert.equal(await cle(), VALEUR);
    assert.deepEqual(s.appels, ['ATELIERDUPONT_N8N_API_KEY']);
    t += 1;
    await cle();
    assert.deepEqual(s.appels, ['ATELIERDUPONT_N8N_API_KEY', 'ATELIERDUPONT_N8N_API_KEY']);
    assert.ok(!s.appels.includes(ANCIEN_NOM_CLE_N8N));
    assert.deepEqual(journaux, [], 'aucun journal quand tout va bien');
  });
});

describe('N3 échec sur le nouveau nom : un journal et repli', () => {
  test('N3 NOT_FOUND, PERMISSION_DENIED, réseau, valeur vide → « nouveau nom illisible » (code seul) + ancien nom ; l\'échec n\'est pas gardé', async () => {
    for (const [panne, code] of [[erreurGrpc(5, 'ATELIERDUPONT_N8N_API_KEY'), 'NOT_FOUND'], [erreurGrpc(7, 'ATELIERDUPONT_N8N_API_KEY'), 'PERMISSION_DENIED'], [new Error('ECONNRESET'), 'AUTRE'], ['  ', 'VIDE']]) {
      const s = fauxSecrets({ ATELIERDUPONT_N8N_API_KEY: panne, [ANCIEN_NOM_CLE_N8N]: ANCIENNE });
      const journaux = [];
      const cle = creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => 'atelier-dupont', journal: (e) => journaux.push(e) });
      assert.equal(await cle(), ANCIENNE, code);
      assert.deepEqual(journaux, [{ message: JOURNAUX_CLE_N8N.nouveauNomIllisible, code }], code);
      assert.deepEqual(s.appels, ['ATELIERDUPONT_N8N_API_KEY', ANCIEN_NOM_CLE_N8N]);
    }
    // L'échec n'est pas gardé : une fois le nouveau secret créé, la lecture suivante (cache expiré) le prend.
    let t = 0;
    const secrets = { [ANCIEN_NOM_CLE_N8N]: ANCIENNE };
    const s = fauxSecrets(secrets);
    const cle = creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => 'atelier-dupont', journal: () => {}, maintenant: () => t });
    assert.equal(await cle(), ANCIENNE);
    secrets.ATELIERDUPONT_N8N_API_KEY = VALEUR;
    t = DUREE_CACHE_CLE_N8N_MS;
    assert.equal(await cle(), VALEUR);
    // Les deux noms manquent : journal « absente » (code seul), la lecture lève une erreur au texte fixe (jamais celle de Google), rien n'est gardé.
    const journauxVide = [];
    const vide = creerLecteurCleApiN8n({ lireSecret: fauxSecrets({}).lireSecret, lireEspace: async () => 'atelier-dupont', journal: (e) => journauxVide.push(e) });
    await assert.rejects(vide(), (e) => e.message === TEXTE_CLE_ABSENTE);
    assert.deepEqual(journauxVide, [{ message: JOURNAUX_CLE_N8N.nouveauNomIllisible, code: 'NOT_FOUND' }, { message: JOURNAUX_CLE_N8N.absente, code: 'NOT_FOUND' }]);
    const journauxSansEspace = [];
    await assert.rejects(creerLecteurCleApiN8n({ lireSecret: fauxSecrets({ [ANCIEN_NOM_CLE_N8N]: erreurGrpc(7, ANCIEN_NOM_CLE_N8N) }).lireSecret, journal: (e) => journauxSansEspace.push(e) })(), (e) => e.message === TEXTE_CLE_ABSENTE);
    assert.deepEqual(journauxSansEspace, [{ message: JOURNAUX_CLE_N8N.ancienNom }, { message: JOURNAUX_CLE_N8N.absente, code: 'PERMISSION_DENIED' }]);
    assert.equal(codeErreurSecret({ code: 7 }), 'PERMISSION_DENIED');
  });
});

describe('N4 espace absent ou invalide', () => {
  test('N4 absent → ancien nom + « ancien nom » ; invalide → « espace invalide » + ancien nom ; la fiche n\'est jamais refusée pour ce champ', async () => {
    for (const [espace, message] of [[undefined, JOURNAUX_CLE_N8N.ancienNom], ['', JOURNAUX_CLE_N8N.ancienNom], ['Pas Valide!', JOURNAUX_CLE_N8N.espaceInvalide], ['a', JOURNAUX_CLE_N8N.espaceInvalide]]) {
      const s = fauxSecrets({ [ANCIEN_NOM_CLE_N8N]: ANCIENNE });
      const journaux = [];
      const cle = creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => espace, journal: (e) => journaux.push(e) });
      assert.equal(await cle(), ANCIENNE);
      assert.deepEqual(journaux, [{ message }], String(espace));
      assert.deepEqual(s.appels, [ANCIEN_NOM_CLE_N8N]);
    }
    // Fiche illisible : traité comme un espace absent.
    const s = fauxSecrets({ [ANCIEN_NOM_CLE_N8N]: ANCIENNE });
    const journaux = [];
    assert.equal(await creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => { throw new Error('fiche illisible'); }, journal: (e) => journaux.push(e) })(), ANCIENNE);
    assert.deepEqual(journaux, [{ message: JOURNAUX_CLE_N8N.ancienNom }]);
    // validerReglagesMaison ne lève jamais pour `espace` ; les autres champs restent lus.
    for (const espace of ['Pas Valide!', 42, ['liste'], { a: 1 }, null]) {
      const f = validerReglagesMaison({ n8n_url: 'https://n8n.exemple.test', comptes_autorises: ['admin@exemple.test'], espace });
      assert.equal(f.n8n_url, 'https://n8n.exemple.test');
      assert.deepEqual([...f.comptes_autorises], ['admin@exemple.test']);
      assert.equal(typeof f.espace, 'string');
    }
    assert.equal(validerReglagesMaison({ espace: ' atelier-dupont ' }).espace, 'atelier-dupont');
    assert.equal(await espaceDe(async () => validerReglagesMaison({ espace: 'os' })), 'os');
    assert.ok(!lire('functions/src/securite/reglages-maison.js').match(/export const TEXTES = .*'espace'/), 'espace n\'est pas dans TEXTES (qui fait refuser la fiche)');
  });
});

describe('N5 aucune liaison de la clé n8n au déploiement', () => {
  test('N5 chez Jérôme et dans l\'immeuble : aucune fonction n\'a N8N_API_KEY dans secretEnvironmentVariables ; plus de defineSecret pour la clé', async () => {
    process.env.GCLOUD_PROJECT ??= 'demo-chevalier-ia-os';
    const os = await import('../functions/src/index.js');
    const immeuble = await import('../functions-plateforme/src/index.js');
    for (const [nom, m] of [['CRM', os], ['immeuble', immeuble]]) {
      for (const [f, v] of Object.entries(m)) {
        const secrets = (v?.__endpoint?.secretEnvironmentVariables ?? []).map((x) => x.key);
        assert.ok(!secrets.some((k) => /N8N_API_KEY/.test(k)), `${nom} ${f}`);
      }
    }
    for (const f of ['functions/src/index.js', 'functions-plateforme/src/index.js', 'functions/src/porte.js', 'functions-plateforme/src/porte.js']) {
      assert.doesNotMatch(sansCommentaires(lire(f)), /defineSecret\(\s*['"][A-Z_]*N8N_API_KEY|CLE_N8N\.value\(\)/, f);
    }
  });
});

describe('N6 une seule fabrique du nom', () => {
  test('N6 un seul fichier de functions/src, functions-plateforme/src et scripts écrit un nom en _N8N_API_KEY (nom-espace.js) ; les fonctions passent par cle-n8n.js', () => {
    const fichiers = [];
    const marcher = (d) => {
      for (const n of readdirSync(join(racine, d))) {
        if (n === 'node_modules' || n.startsWith('.')) continue;
        const c = join(d, n);
        if (statSync(join(racine, c)).isDirectory()) marcher(c);
        else if (n.endsWith('.js')) fichiers.push(c);
      }
    };
    for (const d of ['functions/src', 'functions-plateforme/src', 'scripts']) marcher(d);
    const fabriquent = fichiers.filter((f) => /_N8N_API_KEY/.test(sansCommentaires(lire(f))));
    assert.deepEqual(fabriquent, [join('functions/src/securite/nom-espace.js')]);
    assert.match(lire('functions/src/securite/cle-n8n.js'), /import \{ nomCleN8n \} from '\.\/nom-espace\.js';/);
    assert.match(lire('functions/src/index.js'), /creerLecteurCleApiN8n\(\{ lireEspace: \(\) => espaceDe\(\) \}\)/);
    assert.match(lire('functions/src/porte.js'), /lireSecret = creerLecteurCleApiN8n\(\{ lireEspace: \(\) => espaceDe\(\) \}\)/);
    assert.match(lire('functions-plateforme/src/index.js'), /from '\.\.\/serveur\/src\/securite\/cle-n8n\.js'/);
    assert.match(lire('functions-plateforme/src/index.js'), /creerGestionnairePortePlateforme\(\{ lireSecret: lireCleN8n \}\)/);
    assert.match(lire('scripts/maison-espace.js'), /import \{ nomCleN8n \} from '\.\.\/functions\/src\/securite\/nom-espace\.js';/);
  });
  test('N6 le lecteur différé a toutes les méthodes du vrai lecteur n8n ; clé illisible = ErreurN8n « refuse » au premier appel, jamais au chargement', async () => {
    const vrai = creerLecteurN8n({ cle: 'x', url: 'https://n8n.exemple.test' });
    assert.deepEqual([...METHODES_LECTEUR_N8N].sort(), Object.keys(vrai).sort());
    const differe = creerLecteurN8nDiffere({ lireCle: async () => { throw new Error('absente'); }, creer: (cle) => creerLecteurN8n({ cle, url: 'https://n8n.exemple.test' }) });
    await assert.rejects(differe.workflows(), (e) => e instanceof ErreurN8n && e.genre === 'refuse');
    // Avec erreurCleAbsente (branché ainsi dans les deux index.js) : le texte dit la vraie cause, pas « clé refusée par n8n ».
    const vrai2 = creerLecteurN8nDiffere({ lireCle: async () => { throw new Error('absente'); }, creer: () => assert.fail('jamais créé sans clé'), erreurCleAbsente: () => new ErreurN8n('refuse', TEXTE_CLE_ABSENTE) });
    await assert.rejects(vrai2.workflows(), (e) => e instanceof ErreurN8n && e.message === TEXTE_CLE_ABSENTE);
    for (const f of ['functions/src/index.js', 'functions-plateforme/src/index.js']) assert.match(lire(f), /erreurCleAbsente: \(\) => new ErreurN8n\('refuse', TEXTE_CLE_ABSENTE\)/, f);
    const vus = [];
    const bon = creerLecteurN8nDiffere({ lireCle: async () => ` ${VALEUR} `, creer: (cle) => ({ workflows: async (o) => { vus.push([cle, o]); return []; } }) });
    assert.deepEqual(await bon.workflows({ etiquette: 'x' }), []);
    assert.deepEqual(vus, [[VALEUR, { etiquette: 'x' }]]);
  });
});

describe('N7 aucune valeur, aucun nom réel, aucun espace dans les sorties', () => {
  test('N7 journaux (y compris le journal par défaut) sans la valeur, le nom du secret ni l\'espace', async () => {
    const pieges = [VALEUR, ANCIENNE, 'ATELIERDUPONT', 'atelier-dupont', 'atelierdupont', 'projet-essai'];
    const lignes = [];
    const ecrire = process.stdout.write;
    process.stdout.write = (l) => { lignes.push(String(l)); return true; };
    try {
      for (const panne of [erreurGrpc(5, 'ATELIERDUPONT_N8N_API_KEY'), erreurGrpc(7, 'ATELIERDUPONT_N8N_API_KEY'), new Error('ATELIERDUPONT_N8N_API_KEY atelier-dupont réseau')]) {
        const s = fauxSecrets({ ATELIERDUPONT_N8N_API_KEY: panne, [ANCIEN_NOM_CLE_N8N]: ANCIENNE });
        await creerLecteurCleApiN8n({ lireSecret: s.lireSecret, lireEspace: async () => 'atelier-dupont' })();
      }
      await creerLecteurCleApiN8n({ lireSecret: fauxSecrets({ [ANCIEN_NOM_CLE_N8N]: ANCIENNE }).lireSecret, lireEspace: async () => 'Atelier-Dupont!' })();
      // Les deux noms manquent : deux lignes (« nouveau nom illisible », « absente »), et l'erreur levée ne contient aucun nom.
      await assert.rejects(creerLecteurCleApiN8n({ lireSecret: fauxSecrets({}).lireSecret, lireEspace: async () => 'atelier-dupont' })(), (e) => !/ATELIERDUPONT|N8N_API_KEY|projet/i.test(e.message));
    } finally {
      process.stdout.write = ecrire;
    }
    assert.equal(lignes.length, 6);
    for (const l of lignes) {
      const j = JSON.parse(l);
      assert.deepEqual(Object.keys(j).filter((k) => !['severity', 'message', 'code'].includes(k)), [], l);
      for (const p of pieges) assert.ok(!l.toLowerCase().includes(p.toLowerCase()), `${p} dans ${l}`);
    }
  });
});

describe('N8 scripts/maison-espace.js', () => {
  test('N8 essai à blanc sans écriture ; --oui : un PATCH avec updateMask.fieldPaths=espace seulement ; espace hors motif refusé', async () => {
    const requetes = [];
    const requete = async (url, options) => { requetes.push({ url: String(url), options }); return { status: 200, json: async () => ({}) }; };
    const afficher = () => {};
    const lireJeton = () => 'jeton-essai';
    assert.equal(await principal(['--projet', 'projet-essai-m1', '--espace', 'atelier-dupont'], { requete, afficher, lireJeton: () => { throw new Error('jamais en essai'); } }), 'essai');
    assert.equal(requetes.length, 0);
    assert.equal(await principal(['--projet', 'projet-essai-m1', '--espace', 'atelier-dupont', '--oui'], { requete, afficher, lireJeton }), 'ecrit');
    assert.equal(requetes.length, 1);
    const u = new URL(requetes[0].url);
    assert.equal(requetes[0].options.method, 'PATCH');
    assert.match(u.pathname, /\/documents\/reglages_maison\/maison$/);
    assert.deepEqual(u.searchParams.getAll('updateMask.fieldPaths'), ['espace']);
    assert.equal(u.searchParams.get('currentDocument.exists'), 'true', 'jamais de fiche créée vide');
    assert.deepEqual(JSON.parse(requetes[0].options.body), { fields: { espace: { stringValue: 'atelier-dupont' } } });
    for (const mauvais of ['Atelier', 'a', '', 'a b', 'x'.repeat(41), 'atelier/../x']) {
      await assert.rejects(principal(['--projet', 'projet-essai-m1', '--espace', mauvais, '--oui'], { requete, afficher, lireJeton }), /--espace/, mauvais);
    }
    assert.throws(() => lireArguments(['--espace', 'os']), /--projet/);
    assert.equal(requetes.length, 1, 'aucune écriture après un refus');
    // Fiche absente : refus clair, rien de créé.
    await assert.rejects(principal(['--projet', 'projet-essai-m1', '--espace', 'os', '--oui'], { requete: async () => ({ status: 404, json: async () => ({ error: { status: 'NOT_FOUND' } }) }), afficher, lireJeton }), /n'existe pas/);
  });
});
