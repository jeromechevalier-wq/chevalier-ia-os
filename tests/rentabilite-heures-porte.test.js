// 208 (mode autonome : taux horaires et heures de la semaine) côté serveur. La base fait foi (outils/base/tests/208_heures_saisies.sql) ; ici : qui passe la porte, la forme
// contrôlée AVANT la base, les phrases des refus, la base sans 208, le journal du serveur, les lectures ouvertes à l'écran et fermées à n8n et à l'assistant. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_NAVIGATEUR, RPC_ASSISTANT, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE_A_BLANC, MESSAGE_HEURES_PAS_INSTALLEES, MESSAGE_HEURES_PAR_ECRAN, MESSAGE_PERSONNE, MESSAGES_GESTES } from '../functions/src/base/achats-base.js';

const MIGRATION = readFileSync(new URL('../outils/base/migrations/208_heures_saisies.sql', import.meta.url), 'utf8');
const P = '00000000-0000-4000-8000-000000000001';
const C = '00000000-0000-4000-8000-000000000002';
const ID = '00000000-0000-4000-8000-000000000003';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONCTIONS = [
  { nom: 'poser_taux_personne', ensemble: false, composite: false, vide: false, noms: ['p_personne', 'p_taux_ht', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'enregistrer_heures_semaine', ensemble: false, composite: false, vide: false, noms: ['p_lundi', 'p_cases', 'p_qui', 'p_qui_id'], modes: [], types: ['date', 'jsonb', 'text', 'uuid'] },
];
const GESTE = /"(poser_taux_personne|enregistrer_heures_semaine)"/;

function base({ installe = true, detail = null, rendu = ID } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? FONCTIONS : [] };
        if (GESTE.test(sql)) {
          if (detail) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, ouvertures, appels: () => journal.filter((j) => GESTE.test(j.sql)) };
}
const service = (b, lignes = []) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, journal: (l) => lignes.push(l) });
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const CASE = { personne_id: P, chantier_id: C, jour: '2026-12-21', heures: 7.5 };
const TAUX = { action: 'poser_taux_personne', personne_id: P, taux_ht: 38 };
const SEMAINE = { action: 'enregistrer_heures_semaine', lundi: '2026-12-21', cases: [CASE] };
const forme = (e) => [e?.statut, e?.code, e?.message];

describe('208 la porte du mode autonome', () => {
  test('L2-A30 les deux gestes : à l’écran, par une personne ; la personne vient de la session', async () => {
    const b = base();
    assert.deepEqual(await service(b).executer(ECRAN, TAUX), { ok: true, id: ID });
    assert.ok(b.appels()[0].valeurs.includes('lea@exemple.fr') && b.appels()[0].valeurs.includes(P) && b.appels()[0].valeurs.includes(38));
    const s = base({ rendu: { ecrites: 1, inchangees: 0 } });
    assert.deepEqual(await service(s).executer(ECRAN, SEMAINE), { ok: true, ecrites: 1, inchangees: 0 });
    assert.ok(s.appels()[0].valeurs.includes(JSON.stringify([CASE])), 'les cases partent en JSON');
    for (const a of ['poser_taux_personne', 'enregistrer_heures_semaine']) assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
  });
  test('L2-A30 n8n, les assistants et les robots sont refusés AVANT la base', async () => {
    const b = base();
    for (const d of [TAUX, SEMAINE]) {
      for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt']) {
        assert.deepEqual(forme(await refus(service(b).executer({ voie, email: 'lea@exemple.fr' }, d))), [403, 'reglage_par_ecran', MESSAGE_HEURES_PAR_ECRAN], voie);
      }
      for (const voie of ['robot:courrier', 'robot:routine', 'robot:tiers']) assert.equal((await refus(service(b).executer({ voie }, d))).code, 'voie_refusee', voie);
    }
    assert.equal(b.ouvertures.n, 0);
  });
  test('L2-A31 chaque refus de la base rend son statut et sa phrase ; la phrase des factures n’a pas changé', async () => {
    const cas = {
      personne_obligatoire: [403, MESSAGE_PERSONNE], heures_par_ecran: [403, MESSAGE_HEURES_PAR_ECRAN],
      heures_mode_relie: [409, 'Les heures viennent du logiciel de chantier : elles ne se saisissent pas ici.'],
      heures_jour_relie: [409, 'Ce jour-là, les heures venaient du logiciel de chantier.'],
      semaine_invalide: [400, 'Cette semaine n’a pas pu être lue : recharge la page.'],
      heures_invalides: [400, 'Les heures d’un jour vont de 0 à 24, par quart d’heure.'],
      heures_jour_trop: [409, 'Plus de 24 heures le même jour pour une personne : vérifie la semaine.'],
      chantier_introuvable: [409, 'Ce chantier est introuvable.'],
      chantier_termine: [409, 'Ce chantier est terminé : il ne reçoit plus d’heures.'],
      chantier_suspendu: [409, 'Ce chantier est suspendu : il ne reçoit pas d’heures.'],
      chantier_archive: [409, 'Ce chantier est archivé : il ne reçoit plus d’heures.'],
      personne_introuvable: [409, 'Cette personne est introuvable dans le répertoire.'],
      personne_archivee: [409, 'Cette personne est archivée dans le répertoire.'],
      personne_pas_salarie: [409, 'Cette personne n’a plus l’étiquette « salarié » dans le répertoire.'],
      personne_sans_taux: [409, 'Cette personne n’a pas de taux horaire : donne-lui un taux dans les Réglages.'],
      taux_invalide: [400, 'Le taux horaire est un nombre plus grand que 0, au centime.'],
    };
    for (const [detail, [statut, phrase]] of Object.entries(cas)) {
      for (const d of [TAUX, SEMAINE]) assert.deepEqual(forme(await refus(service(base({ detail })).executer(ECRAN, d))), [statut, detail, phrase], `${d.action} ${detail}`);
      assert.ok(MIGRATION.includes(`detail = '${detail}'`), `la base le lève : ${detail}`);
    }
    assert.equal(MESSAGES_GESTES.chantier_termine[1], 'Ce chantier est terminé : choisis un autre chantier.');
  });
  test('L2-A32 une demande mal formée est refusée avant la base', async () => {
    const b = base();
    for (const taux_ht of [0, -1, '38', null, undefined, NaN, Infinity, 38.001, 1000]) {
      assert.deepEqual(forme(await refus(service(b).executer(ECRAN, { ...TAUX, taux_ht }))), [400, 'taux_invalide', 'Le taux horaire est un nombre plus grand que 0, au centime.'], String(taux_ht));
    }
    for (const lundi of ['2026-02-31', 'lundi', null]) assert.equal((await refus(service(b).executer(ECRAN, { ...SEMAINE, lundi }))).code, 'semaine_invalide', String(lundi));
    for (const heures of [-0.25, 24.25, 7.1]) assert.equal((await refus(service(b).executer(ECRAN, { ...SEMAINE, cases: [{ ...CASE, heures }] }))).code, 'heures_invalides', String(heures));
    const mauvaises = [[], Array.from({ length: 701 }, () => CASE), 'x', [null], [{ ...CASE, heures: '8' }], [{ ...CASE, x: 1 }], [{ ...CASE, personne_id: 'x' }],
      [{ ...CASE, chantier_id: undefined }], [{ ...CASE, jour: '2026-02-31' }]];
    for (const cases of mauvaises) assert.deepEqual(((e) => [e.statut, e.code])(await refus(service(b).executer(ECRAN, { ...SEMAINE, cases }))), [400, 'demande_invalide']);
    for (const d of [{ ...TAUX, p_qui: 'autre@exemple.fr' }, { ...TAUX, personne_id: 'x' }, { ...SEMAINE, x: 1 }]) assert.equal((await refus(service(b).executer(ECRAN, d))).code, 'demande_invalide');
    assert.equal(b.ouvertures.n, 0);
  });
  test('L2-A33 réponses en liste blanche ; base sans 208 : « pas encore installé »', async () => {
    assert.deepEqual(await service(base({ rendu: 'inchange' })).executer(ECRAN, TAUX), { ok: true, inchange: true });
    assert.deepEqual(await service(base({ rendu: { ecrites: 2, inchangees: 3, cout_ht: 304 } })).executer(ECRAN, SEMAINE), { ok: true, ecrites: 2, inchangees: 3 });
    for (const rendu of [null, 'x', { ecrites: -1, inchangees: 0 }, { ecrites: '2', inchangees: 0 }]) {
      assert.deepEqual(await service(base({ rendu })).executer(ECRAN, SEMAINE), { ok: true, ecrites: 0, inchangees: 0 });
    }
    for (const d of [TAUX, SEMAINE]) {
      const b = base({ installe: false });
      assert.equal((await refus(service(b).executer(ECRAN, d))).message, MESSAGE_HEURES_PAS_INSTALLEES);
      assert.equal(b.appels().length, 0);
    }
  });
  test('L2-A34 lectures et fonctions : l’écran seulement, jamais n8n ni l’assistant ; les tables par aucune voie', () => {
    for (const vue of ['v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(vue) && LECTURES_INTERDITES_N8N.includes(vue) && !LECTURES_ASSISTANT.includes(vue), vue);
    }
    for (const t of ['ouvriers_taux', 'heures_saisies']) assert.ok(!LECTURES_NAVIGATEUR.includes(t) && !LECTURES_ASSISTANT.includes(t) && LECTURES_INTERDITES_N8N.includes(t), t);
    for (const f of ['poser_taux_personne', 'enregistrer_heures_semaine']) {
      assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f) && !RPC_NAVIGATEUR.includes(f) && !RPC_ASSISTANT.includes(f), f);
    }
  });
  test('L2-A35 le journal du serveur ne porte ni nom, ni taux, ni coût, ni identifiant', async () => {
    const lignes = [];
    await service(base(), lignes).executer(ECRAN, { ...TAUX, taux_ht: 777.77 });
    await service(base({ rendu: { ecrites: 1, inchangees: 0 } }), lignes).executer(ECRAN, SEMAINE);
    await refus(service(base({ detail: 'personne_sans_taux' }), lignes).executer(ECRAN, SEMAINE));
    assert.equal(lignes.length, 3);
    for (const l of lignes) assert.ok(Object.keys(l).every((k) => ['action', 'statut', 'code', 'dureeMs'].includes(k)), JSON.stringify(l));
    assert.doesNotMatch(JSON.stringify(lignes), new RegExp(`777|${P}|${C}|lea@`, 'i'));
  });
  test('L2-A36 le répertoire ne nomme ni les taux ni les heures', () => {
    const source = readFileSync(new URL('../functions/src/base/crmsql-base.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ouvriers_taux|heures_saisies/);
  });
});
