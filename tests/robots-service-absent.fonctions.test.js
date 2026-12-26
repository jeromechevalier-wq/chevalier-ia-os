// Copie horaire des automatisations et relevé Buffer : silencieux sans le service, bruyants sur une vraie panne. Les VRAIES fonctions planifiées sont lancées
// (`.run()`), avec la fiche de la maison et n8n en mémoire : aucun Firestore, aucun réseau.
import './_fiche-essai.js';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { etatModule, sansN8n } from '../functions/src/automatisations/service-absent.js';

const lire = (brut, etat = 'present') => ({ lireReglage: async () => ({ etat, brut }), modulesActifs: (b) => b });

describe('R1 module allumé ou éteint', () => {
  test('liste sans le module = éteint ; avec = allumé ; champ absent = allumé', async () => {
    assert.equal(await etatModule('reseauxsociaux', lire(['courrier'])), 'eteint');
    assert.equal(await etatModule('reseauxsociaux', lire(['reseauxsociaux'])), 'allume');
    assert.equal(await etatModule('reseauxsociaux', lire(undefined, 'absent')), 'allume');
  });
  test('réglage illisible = inconnu (le robot tourne et la panne se voit)', async () => {
    assert.equal(await etatModule('x', lire(undefined, 'indisponible')), 'inconnu');
    assert.equal(await etatModule('x', { lireReglage: async () => { throw new Error('panne'); } }), 'inconnu');
  });
});

describe('R2 pas de n8n', () => {
  const cas = (adresse, module) => sansN8n({ lireAdresse: async () => adresse, lireModule: async () => module });
  test('sans adresse et module éteint : silence', async () => assert.equal(await cas('', 'eteint'), true));
  test('adresse présente, module éteint (maison avec n8n sans l\'écran) : la copie continue', async () => assert.equal(await cas('https://n8n.exemple.test', 'eteint'), false));
  test('module allumé ou inconnu : la copie continue, même sans adresse', async () => {
    assert.equal(await cas('', 'allume'), false);
    assert.equal(await cas('', 'inconnu'), false);
  });
  test('fiche illisible : la copie continue', async () => {
    assert.equal(await sansN8n({ lireAdresse: async () => { throw new Error('fiche'); }, lireModule: async () => 'eteint' }), false);
  });
});

describe('R3 une vraie panne est toujours signalée', () => {
  test('n8n présent qui refuse la clé (401) : ligne ERROR et copie marquée injoignable', async () => {
    const { copieInterne } = await import('../functions/src/automatisations/appels.js');
    const { creerLecteurN8n } = await import('../functions/partage/automatisations/n8n.js');
    const ecrits = [];
    const doc = (chemin) => ({ path: chemin, get: async () => ({ exists: false, data: () => undefined, get: () => undefined }), set: async (v) => { ecrits.push([chemin, v]); } });
    const db = { doc, collection: (c) => ({ doc: (id) => doc(`${c}/${id}`) }) };
    const lignes = [];
    const origine = process.stdout.write;
    process.stdout.write = (t, ...reste) => (String(t).startsWith('{"severity"') ? (lignes.push(JSON.parse(t)), true) : origine.call(process.stdout, t, ...reste));
    let rendu;
    try {
      rendu = await copieInterne({ db, n8n: creerLecteurN8n({ cle: 'cle-essai', url: 'https://n8n.exemple.test', fetchImpl: async () => new Response('', { status: 401 }) }) });
    } finally { process.stdout.write = origine; }
    assert.equal(rendu.resultat, 'n8n-injoignable');
    assert.ok(lignes.some((l) => l.severity === 'ERROR' && l.message === 'Journal : liste des workflows illisible (interne)'));
    assert.ok(ecrits.length > 0, 'la panne est notée pour l\'écran');
  });
});

describe('R4 branchement', () => {
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  test('les deux robots passent par le contrôle, en INFO, et gardent leur chemin d\'erreur', () => {
    assert.match(index, /if \(await moduleDeLaMaison\('reseauxsociaux'\) === 'eteint'\) \{[^\n]*\n[^\n]*severity: 'INFO'[^\n]*\n\s*return;\n\s*\}\n\s*try \{\n\s*await releverMaintenant\(\{ ecraser: true \}\)/);
    assert.match(index, /severity: 'ERROR', message: 'reseauxsociauxMesures : relevé hebdomadaire en échec'/);
    assert.match(index, /if \(await sansN8n\(\{ lireAdresse: \(\) => texteDe\('n8n_url'\), lireModule: \(\) => moduleDeLaMaison\('automatisations'\) \}\)\) \{[^\n]*\n[^\n]*severity: 'INFO'[^\n]*\n\s*return;\n\s*\}\n\s*await copieInterne\(/);
  });
});
