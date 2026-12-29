// C2.4 : le service des actions `temoin_*` (functions/src/base/temoin-base.js) refuse hors du mode d'essai, AVANT les réglages, la configuration et la base.
// Base simulée (aucune vraie base ; la base jetable est dans outils/base/tester-temoin.mjs). Données inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../functions/src/base/temoin-base.js';
import { enModeEssai } from '../functions/src/securite/environnements.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const QUI = 'bureau@exemple.test';
const ECRAN = { voie: 'navigateur', email: QUI };
const ID = '00000000-0000-4000-8000-000000000001';
const SAISIE = { nom: 'Fiche d’essai', jour: '2026-12-27', montant: 150.5 };
const PRESENT = { etat: 'present', brut: ['temoin'] };

/** Un service sur une base simulée : `vu` compte les lectures du réglage, de la configuration et les ouvertures de base. */
function monter({ enEssai = () => true, reglage = PRESENT, ...options } = {}) {
  const vu = { reglage: 0, configuration: 0, base: 0, sql: [] };
  const journal = [];
  const reponses = (sql) => {
    if (sql.includes('to_regclass')) return [{ installe: true }];
    if (sql.includes('public.temoin_ajouter')) return [{ r: { id: ID } }];
    if (sql.includes('from public.temoin_fiches')) return [{ id: ID, ...SAISIE, montant: '150.50', etat: 'a_faire' }];
    return [];
  };
  const service = T.creerServiceTemoin({
    lireReglageModules: async () => { vu.reglage += 1; return reglage; },
    lireConfiguration: async () => { vu.configuration += 1; return { espace: 'esp-essai' }; },
    ouvrirConnexion: async () => { vu.base += 1; return { interroger: async (sql) => { vu.sql.push(sql); return { rows: reponses(sql), rowCount: 1 }; }, liberer: () => {} }; },
    estCompteAutorise: async (e) => e === QUI,
    comptesTitulaires: ['titulaire@exemple.test'],
    journal: (e) => journal.push(e),
    ...(enEssai ? { enEssai } : {}),
    ...options,
  });
  return { service, vu, journal, appeler: (action, demande = {}, appelant = ECRAN) => service.executer(appelant, { ...demande, action }) };
}
const refuse = (promesse, code) => assert.rejects(promesse, (e) => e.code === code || assert.fail(`attendu ${code}, reçu ${e.code}`));
const DEMANDES = { temoin_lire_liste: {}, temoin_lire_fiche: { fiche_id: ID }, temoin_exporter: {}, temoin_ajouter: { ...SAISIE, confirme: true }, temoin_retirer: { fiche_id: ID, confirme: true } };

describe('C2.4 le serveur refuse le témoin hors du mode d’essai', () => {
  // gabarit:verrou-debut
  test('C2.4 chaque action, module listé ou non : refus avant le réglage, la configuration et la base', async () => {
    assert.deepEqual(Object.keys(DEMANDES).sort(), [...T.ACTIONS_TEMOIN].sort());
    // Sans la dépendance, avec une valeur qui n'est pas exactement `true`, ou avec un signal qui plante : fermé.
    const fermes = [null, () => false, () => 'true', () => 1, () => { throw new Error('illisible'); }];
    for (const enEssai of fermes) {
      for (const brut of [['temoin'], []]) {
        const m = monter({ enEssai, reglage: { etat: 'present', brut } });
        for (const [action, demande] of Object.entries(DEMANDES)) await refuse(m.appeler(action, demande), 'module_eteint');
        assert.deepEqual([m.vu.reglage, m.vu.configuration, m.vu.base], [0, 0, 0]);
      }
    }
  });
  // gabarit:verrou-fin
  test('C2.4 en mode d’essai, le module doit encore être listé : sinon refus avant la configuration et la base', async () => {
    const cas = [
      [{ etat: 'present', brut: [] }, 'module_eteint'], [{ etat: 'present' }, 'module_eteint'], [{ etat: 'absent' }, 'module_eteint'],
      [{ etat: 'present', brut: ['echeances'] }, 'module_eteint'], [{ etat: 'present', brut: 'temoin' }, 'module_eteint'], [{ etat: 'indisponible' }, 'modules_illisibles'],
      [{ etat: 'present', brut: ['temoin'], jeromeSeul: ['temoin'] }, 'module_eteint'], // réservé au titulaire, un autre compte
    ];
    for (const [reglage, code] of cas) {
      const m = monter({ reglage });
      await refuse(m.appeler('temoin_lire_liste'), code);
      assert.deepEqual([m.vu.configuration, m.vu.base], [0, 0], JSON.stringify(reglage));
    }
  });
  test('C2.4 en mode d’essai et listé : la lecture passe', async () => {
    const m = monter();
    assert.deepEqual(await m.appeler('temoin_lire_liste'), { fiches: [{ id: ID, ...SAISIE, etat: 'a_faire' }], tronque: false });
    assert.equal(m.vu.base, 1);
  });
  // gabarit:verrou-debut
  test('C2.4 le signal : la variable de l’émulateur ET un projet « demo- » ; rien d’autre', () => {
    assert.equal(enModeEssai({ FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-essai' }), true);
    for (const env of [{}, { FUNCTIONS_EMULATOR: 'true' }, { FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'un-vrai-projet' }, { GCLOUD_PROJECT: 'demo-essai' },
      { FUNCTIONS_EMULATOR: '1', GCLOUD_PROJECT: 'demo-essai' }, { FUNCTIONS_EMULATOR: 'false', GCLOUD_PROJECT: 'demo-essai' }]) assert.equal(enModeEssai(env), false, JSON.stringify(env));
  });
  // gabarit:verrou-fin
  // gabarit:verrou-debut
  test('C2.4 le signal est lu à un seul endroit, et la porte ne reçoit que lui', () => {
    const src = join(RACINE, 'functions/src');
    const lecteurs = readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js') && /FUNCTIONS_EMULATOR/.test(readFileSync(join(src, f), 'utf8'))).map((f) => relative(src, join(src, f)));
    assert.deepEqual(lecteurs, ['securite/environnements.js']);
    const index = lire('functions/src/index.js');
    assert.equal([...index.matchAll(/enEssai:/g)].length, 1);
    assert.match(index, /enEssai: \(\) => enModeEssai\(\),/);
    assert.match(index, /servicesEcran: \[[^\]]*\.\.\.modulesNeufs\(\)\.map\(\(m\) => m\.service\)/);
    assert.match(index, /\{ id: 'temoin', outils: OUTILS_TEMOIN, service: serviceTemoinPorte \},/);
  });
  // gabarit:verrou-fin
});

describe('le service témoin : voies, forme des demandes, écriture confirmée', () => {
  test('voies : ni n8n ni robot ; l’assistant n’exporte pas et n’écrit qu’avec un profil d’écriture', async () => {
    const m = monter();
    for (const voie of ['n8n', 'robot_copie', undefined]) await refuse(m.appeler('temoin_lire_liste', {}, { voie, email: QUI }), 'voie_refusee');
    await refuse(m.appeler('temoin_exporter', {}, { voie: 'assistant', email: QUI }), 'export_par_ecran');
    await refuse(m.appeler('temoin_retirer', { fiche_id: ID }, { voie: 'assistant', email: QUI, profil: 'lecture' }), 'lecture_seule');
    await refuse(m.appeler('temoin_lire_liste', {}, { voie: 'assistant', email: 'autre@exemple.test' }), 'acces_refuse');
    await refuse(m.appeler('temoin_inconnue'), 'action_inconnue');
    assert.equal(m.vu.base, 0);
    assert.deepEqual([m.service.prefixe, m.service.ecranSeulement], ['temoin_', true]);
  });
  test('demandes mal formées : refusées avant la base', async () => {
    const m = monter();
    const mauvaises = [['temoin_lire_liste', { x: 1 }], ['temoin_lire_fiche', {}], ['temoin_lire_fiche', { fiche_id: 'x' }], ['temoin_lire_liste', { confirme: true }],
      ['temoin_ajouter', { ...SAISIE, nom: '  ' }], ['temoin_ajouter', { ...SAISIE, nom: 'a'.repeat(121) }], ['temoin_ajouter', { ...SAISIE, jour: '2026-02-30' }],
      ['temoin_ajouter', { ...SAISIE, montant: '12' }], ['temoin_ajouter', { ...SAISIE, montant: -1 }], ['temoin_ajouter', { ...SAISIE, montant: 1_000_001 }],
      ['temoin_ajouter', { ...SAISIE, confirme: 'oui' }]];
    for (const [action, demande] of mauvaises) await refuse(m.appeler(action, demande), 'demande_invalide');
    assert.deepEqual([m.vu.configuration, m.vu.base], [0, 0]);
  });
  test('sans « confirme » : joué puis annulé ; avec : validé. Le journal ne porte aucune valeur', async () => {
    const m = monter();
    assert.deepEqual(await m.appeler('temoin_ajouter', SAISIE), { ecrit: false, previsualisation: true, recapitulatif: SAISIE });
    assert.ok(m.vu.sql.includes('rollback') && !m.vu.sql.includes('commit'));
    assert.deepEqual(await m.appeler('temoin_ajouter', { ...SAISIE, confirme: true }), { ecrit: true, id: ID });
    assert.ok(m.vu.sql.includes('commit'));
    assert.doesNotMatch(JSON.stringify(m.journal), /essai’|2026-12-27|150|bureau@/);
  });
});
