// 233 (bon de livraison saisi à la main) : la porte `saisir_bon_main`, côté serveur. La base fait foi (outils/base/tests/233_bon_saisi_main.sql) ; ici : les arguments, la réponse en
// liste blanche, les phrases, n8n et les robots refusés AVANT la base, la personne du jeton, « pas encore installé ». Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_SAISIE_BON, MESSAGE_SAISIE_BON_PAS_INSTALLEE, AVERTISSEMENTS_SAISIE_BON, reponseSaisieBon } from '../functions/src/base/achats-base.js';

const M233 = readFileSync(new URL('../outils/base/migrations/233_bon_saisi_main.sql', import.meta.url), 'utf8');
const FOUR = '00000000-0000-4000-8000-000000000001';
const AGENCE = '00000000-0000-4000-8000-000000000002';
const CHANTIER = '00000000-0000-4000-8000-000000000003';
const BON = '00000000-0000-4000-8000-0000000000B0';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const ARGS = [['p_fournisseur_id', 'uuid'], ['p_numero', 'text'], ['p_date_bon', 'date'], ['p_etablissement_id', 'uuid'], ['p_chantier_id', 'uuid'], ['p_montant_ht', 'numeric'], ['p_montant_ttc', 'numeric']];
const FONCTIONS = [{ nom: 'saisir_bon_main', ensemble: false, composite: false, vide: false, noms: ARGS.map((a) => a[0]), modes: [], types: ARGS.map((a) => a[1]) }];
const RENDU = { ok: true, bl_recu_id: BON, avertissements: [] };

function base({ installe = true, refus = null, rendu = RENDU } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? FONCTIONS : [] };
        if (/to_regprocedure/.test(sql)) return { rows: [{ ok: installe }] };
        if (/"saisir_bon_main"/.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => /"saisir_bon_main"/.test(j.sql) && !/to_regprocedure/.test(j.sql)) };
}
const service = (b, notes = []) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, journal: (n) => notes.push(n) });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const SAISIE = { action: 'saisir_bon_main', fournisseur_id: FOUR, numero: 'BL 4521', date_bon: '2026-12-01' };
const ENTIERE = { ...SAISIE, agence_id: AGENCE, chantier_id: CHANTIER, montant_ht: 100, montant_ttc: 120 };

describe('233 la porte : le bon de livraison saisi à la main', () => {
  test('A8 l’action : une personne, faisable à blanc, fermée à n8n ; la table des saisies ne s’ouvre à personne', () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('saisir_bon_main') && ACTIONS_ACHATSBASE_A_BLANC.includes('saisir_bon_main'));
    assert.ok(RPC_INTERDITES_N8N.includes('saisir_bon_main') && !RPC_PERMISES_N8N.includes('saisir_bon_main'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('achats_bl_saisies_main'));
    assert.ok(!LECTURES_NAVIGATEUR.includes('achats_bl_saisies_main') && !LECTURES_ASSISTANT.includes('achats_bl_saisies_main'));
    assert.doesNotMatch(M233.replace(/--[^\n]*/g, ''), /security definer/i);
  });

  test('A8 n8n, un appel sans personne et un robot sont refusés AVANT d’ouvrir la base', async () => {
    const b = base();
    const e = await refus(service(b).executer({ voie: 'n8n' }, SAISIE));
    assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [403, 'personne_obligatoire', 0]);
    const e2 = await refus(service(b).executer({ voie: 'navigateur' }, SAISIE));
    assert.deepEqual([e2?.statut, e2?.code, b.ouvertures.n], [403, 'acces_refuse', 0]);
    const e3 = await refus(service(b).executer({ voie: 'robot_lecture', email: 'robot@exemple.test' }, SAISIE));
    assert.ok(e3 && b.ouvertures.n === 0);
  });

  test('A8 la personne vient du jeton, jamais de la demande ; « par où » est la voie', async () => {
    for (const intrus of [{ p_qui: 'autre@exemple.test' }, { par_ou: 'ecran' }, { cree_par: 'autre@exemple.test' }, { test: true }, { fichier: 'x' }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, { ...SAISIE, ...intrus }));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [400, 'demande_invalide', 0], JSON.stringify(intrus));
    }
    for (const [voie, parOu] of [['navigateur', 'ecran'], ['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt']]) {
      const b = base();
      await service(b).executer({ voie, email: 'Personne@Exemple.test' }, SAISIE);
      const poses = b.journal.find((j) => /set_config\('app\.utilisateur'/.test(j.sql))?.valeurs ?? [];
      assert.ok(poses.includes('personne@exemple.test') && poses.includes(parOu), voie);
    }
  });

  test('A7 une demande mal formée : 400, base jamais ouverte', async () => {
    for (const corps of [{ ...SAISIE, fournisseur_id: 'x' }, { ...SAISIE, numero: '' }, { ...SAISIE, numero: 4521 }, { ...SAISIE, numero: undefined }, { ...SAISIE, date_bon: '2026-02-31' }, { ...SAISIE, date_bon: undefined },
      { ...SAISIE, agence_id: 'x' }, { ...SAISIE, chantier_id: 12 }, { ...SAISIE, montant_ht: '100' }, { ...SAISIE, montant_ht: -1 }, { ...SAISIE, montant_ttc: 0 }, { ...SAISIE, montant_ttc: 10.001 }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code, b.ouvertures.n], [400, 'demande_invalide', 0], JSON.stringify(corps).slice(0, 160));
    }
  });

  test('A4 les arguments passés à la base : nommés, sans p_qui ; les facultatives vides partent à null', async () => {
    const b = base();
    await service(b).executer(ECRAN, ENTIERE);
    const [appel] = b.appels();
    for (const [nom] of ARGS) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.doesNotMatch(appel.sql, /p_qui/);
    for (const v of [FOUR, 'BL 4521', '2026-12-01', AGENCE, CHANTIER, 100, 120]) assert.ok(appel.valeurs.includes(v), String(v));
    const b2 = base();
    await service(b2).executer(ECRAN, SAISIE);
    assert.equal(b2.appels()[0].valeurs.filter((v) => v === null).length, 4);
  });

  test('A4 A6 la réponse en liste blanche : l’identifiant du bon et les avertissements connus seulement', async () => {
    assert.deepEqual(await service(base()).executer(ECRAN, SAISIE), { ok: true, bl_recu_id: BON.toLowerCase(), avertissements: [] });
    const r = await service(base({ rendu: { ok: true, bl_recu_id: BON, avertissements: ['doublon_probable', 'doublon_probable', 'autre'], secret: 'x', fournisseur: 'Nom' } })).executer(ECRAN, SAISIE);
    assert.deepEqual(r, { ok: true, bl_recu_id: BON.toLowerCase(), avertissements: ['doublon_probable'] });
    assert.deepEqual(reponseSaisieBon({ bl_recu_id: 'pas-un-uuid', avertissements: 'x' }), { ok: true, avertissements: [] });
    assert.deepEqual(reponseSaisieBon(null), { ok: true });
    assert.deepEqual(AVERTISSEMENTS_SAISIE_BON, ['doublon_probable']);
  });

  test('A7 chaque refus de la base a sa phrase, jamais le texte interne ; chaque code levé par la migration est connu du serveur', async () => {
    for (const [code, [statut, phrase]] of Object.entries(REFUS_SAISIE_BON)) {
      const e = await refus(service(base({ refus: code })).executer(ECRAN, SAISIE));
      assert.deepEqual([e?.statut, e?.code, e?.message], [statut, code, phrase], code);
      assert.doesNotMatch(String(e?.message), /texte interne|P0001/);
    }
    const leves = [...M233.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]).filter((c) => c !== 'rien_a_remettre'); // rien_a_remettre : levé pour corriger_numero_bl (157)
    for (const code of new Set(leves)) assert.ok(Object.hasOwn(REFUS_SAISIE_BON, code), code);
  });

  test('A11 base sans 233 : « pas encore installé », rien n’est écrit', async () => {
    const b = base({ installe: false });
    const e = await refus(service(b).executer(ECRAN, SAISIE));
    assert.equal(e?.message, MESSAGE_SAISIE_BON_PAS_INSTALLEE);
    assert.equal(b.appels().length, 0);
  });

  test('A8 le journal du serveur : jamais un numéro, un nom ni un identifiant', async () => {
    const notes = [];
    await service(base(), notes).executer(ECRAN, ENTIERE);
    await refus(service(base({ refus: 'numero_invalide' }), notes).executer(ECRAN, ENTIERE));
    assert.equal(notes.length, 2);
    assert.doesNotMatch(notes.map((n) => (typeof n === 'string' ? n : JSON.stringify(n))).join('\n'), /4521|exemple\.test|00000000-0000/i);
  });
});
