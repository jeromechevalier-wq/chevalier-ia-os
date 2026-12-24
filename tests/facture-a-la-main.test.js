// 121 (A1a, 18/12/2026) : la facture fournisseur saisie « à la main », côté serveur. La base fait foi (outils/base/tests/121_facture_a_la_main.sql) ; ici : la forme contrôlée
// AVANT la base, n8n refusé, les réponses en liste blanche, les refus en français, la base sans 121 (« pas encore installé »), les lectures ouvertes à l'écran et à l'assistant
// et fermées à n8n, la saisie AVEC PDF (même transaction que la fiche du scan), les trois outils de l'assistant. Faux pg, faux stockage. Données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, REFUS_SAISIE_MAIN, MESSAGE_SAISIE_MAIN_PAS_INSTALLEE, reponseSaisieMain,
} from '../functions/src/base/achats-base.js';
import { creerServiceAjout, ACTION_AJOUTER_FACTURE_MAIN } from '../functions/src/base/ajout-facture.js';
import { ajouter_facture_achat_a_la_main, lister_meme_facture_possible_achat, refuser_meme_facture_achat, OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1 } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/121_facture_a_la_main.sql');
const MIGRATION_189 = lire('outils/base/migrations/189_facture_main_compte.sql'); // les refus du chantier et de l'agence de la saisie

const F = '00000000-0000-4000-8000-000000000001';
const FOUR = '00000000-0000-4000-8000-0000000000f1';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_SAISIR = { nom: 'factures_saisir_main', ensemble: false, composite: false, vide: false,
  noms: ['p_fournisseur_id', 'p_montant_ttc', 'p_date_facture', 'p_facture_id', 'p_montant_ht'], modes: [], types: ['uuid', 'numeric', 'date', 'uuid', 'numeric'] };
const FONC_REFUSER = { nom: 'factures_refuser_meme', ensemble: false, composite: false, vide: false, noms: ['p_manuelle_id', 'p_autre_id'], modes: [], types: ['uuid', 'uuid'] };
const SQL_FONCTIONS = /"(factures_saisir_main|factures_refuser_meme)"/;

/** Faux pg : `installe` = les deux fonctions sont dans le catalogue ; `refus` = un code P0001 ; `rendu` = ce que la base rend. */
function base({ installe = true, refus = null, rendu = { ok: true, facture_id: F, avertissements: [], secret: 'jamais' } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_SAISIR, FONC_REFUSER] : [] };
        if (SQL_FONCTIONS.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => SQL_FONCTIONS.test(j.sql)) };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const SAISIE = { action: 'saisir_facture_main', fournisseur_id: FOUR, montant_ttc: 120.5, date_facture: '2026-12-01' };
const SAISIE_HT = { ...SAISIE, montant_ht: 100.42 };
const REFUS_MEME = { action: 'refuser_meme_facture', manuelle_id: F, autre_id: AUTRE };

describe('121 la porte : saisir une facture à la main, refuser « c\'est la même facture »', () => {
  test('les deux actions : une personne, faisables à blanc (une transaction), fermées à n8n par /rpc', () => {
    for (const a of ['saisir_facture_main', 'refuser_meme_facture']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a), a);
      assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes(a) && !ACTIONS_ACHATSBASE_REFUSEES_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    for (const f of ['factures_saisir_main', 'factures_refuser_meme']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
  });

  test('n8n est refusé avant d\'ouvrir la base', async () => {
    for (const d of [SAISIE, REFUS_MEME]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, d));
      assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('une demande mal formée : 400 demande_invalide, base jamais ouverte (montant en texte, trois décimales, TTC nul, date impossible, clé en trop, p_qui)', async () => {
    const mauvaises = [
      { ...SAISIE, montant_ttc: '120' }, { ...SAISIE, montant_ttc: 10.123 }, { ...SAISIE, montant_ttc: 0 }, { ...SAISIE, montant_ttc: -4 }, { ...SAISIE, montant_ttc: undefined },
      { ...SAISIE, montant_ttc: Number.POSITIVE_INFINITY }, { ...SAISIE, montant_ht: '10' }, { ...SAISIE, montant_ht: -1 }, { ...SAISIE, montant_ht: 1.005 },
      { ...SAISIE, date_facture: '2026-02-30' }, { ...SAISIE, date_facture: undefined }, { ...SAISIE, date_facture: '01/12/2026' }, { ...SAISIE, fournisseur_id: 'x' },
      { ...SAISIE, facture_id: 'x' }, { ...SAISIE, facture_id: '11111111-1111-4111-8111-111111111111' }, { ...SAISIE, p_qui: 'x@exemple.test' }, { ...SAISIE, numero: 'F-1' },
      { ...REFUS_MEME, manuelle_id: 'x' }, { ...REFUS_MEME, autre_id: undefined }, { ...REFUS_MEME, extra: 1 },
    ];
    for (const corps of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('un appel juste : arguments nommés SANS p_qui (la fonction lit la personne de la séance), HT facultatif, réponse en liste blanche', async () => {
    const b = base({ rendu: { ok: true, facture_id: F, avertissements: ['doublon_probable', 'inconnu', 'doublon_probable'], secret: 'jamais' } });
    const r = await service(b).executer(ECRAN, SAISIE_HT);
    assert.deepEqual(r, { ok: true, facture_id: F, avertissements: ['doublon_probable'] });
    const [appel] = b.appels();
    for (const nom of ['p_fournisseur_id', 'p_montant_ttc', 'p_date_facture', 'p_facture_id', 'p_montant_ht']) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.doesNotMatch(appel.sql, /"p_qui"/);
    assert.ok(appel.valeurs.includes(FOUR) && appel.valeurs.includes(120.5) && appel.valeurs.includes(100.42) && appel.valeurs.includes('2026-12-01'));
    const sans = base();
    await service(sans).executer(ECRAN, SAISIE);
    assert.ok(sans.appels()[0].valeurs.includes(null), 'p_montant_ht et p_facture_id absents : null');
    assert.deepEqual(reponseSaisieMain(null), { ok: true });
    assert.deepEqual(reponseSaisieMain({ facture_id: 'pas-un-uuid', avertissements: 'x' }), { ok: true, avertissements: [] });
  });

  test('refuser « c\'est la même facture » : un seul appel, réponse { ok }', async () => {
    const b = base({ rendu: { ok: true, secret: 'jamais' } });
    assert.deepEqual(await service(b).executer(ECRAN, REFUS_MEME), { ok: true });
    assert.equal(b.appels().length, 1);
  });

  test('les refus de la base : une phrase en français par code, jamais le texte interne', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_SAISIE_MAIN)) {
      for (const d of [SAISIE, REFUS_MEME]) {
        const e = await refus(service(base({ refus: code })).executer(ECRAN, d));
        assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], `${d.action} ${code}`);
        assert.ok(!e.message.includes('pg'), code);
      }
    }
    for (const code of Object.keys(REFUS_SAISIE_MAIN)) assert.match(MIGRATION + MIGRATION_189, new RegExp(`'${code}'`), `le code ${code} existe dans la migration`);
  });

  test('base sans 121 : « pas encore installé », sans appel', async () => {
    for (const d of [SAISIE, REFUS_MEME]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_SAISIE_MAIN_PAS_INSTALLEE]);
      assert.equal(b.appels().length, 0);
    }
  });

  test('les deux vues : lues par l\'écran et l\'assistant, jamais par n8n ; la migration ne redéfinit rien d\'existant', () => {
    for (const v of ['v_factures_a_reclamer', 'v_factures_meme_possible']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_ASSISTANT.includes(v) && LECTURES_INTERDITES_N8N.includes(v), v);
      assert.match(MIGRATION, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`), v);
    }
    assert.doesNotMatch(MIGRATION, /security definer|delete from|drop table|truncate|create or replace function public\.(tresorerie_|factures_scans_cadenas)/i);
    assert.doesNotMatch(MIGRATION, /installée le|installé le/i, 'l\'en-tête ne dit pas « installée » : rien n\'est installé');
  });
});

describe('121 la saisie AVEC PDF : le fichier, la fiche et la saisie dans la même transaction', () => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 0x20), Buffer.from('\n%%EOF\n')]);
  const APPELANT = { voie: 'navigateur', email: 'personne@exemple.test' };
  const corps = (plus = {}) => ({ action: ACTION_AJOUTER_FACTURE_MAIN, nom: 'facture.pdf', contenu: PDF.toString('base64'), fournisseur_id: FOUR, montant_ttc: 99.9, date_facture: '2026-12-02', ...plus });

  function monter({ moteur = 'notre_code', saisie = { ok: true, facture_id: F, avertissements: ['doublon_probable'] }, erreurSaisie = null } = {}) {
    const fichiers = new Map(); const scans = []; const saisies = [];
    const stockage = {
      async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
      async memeEmpreinte() { return []; }, async memeContenu() { return []; },
    };
    const cx = {
      async interroger(sql, v = []) {
        if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur }] };
        if (sql.includes('count(*) filter')) return { rows: [{ heure: 0, jour: 0 }] };
        if (sql.startsWith('insert into public.factures_scans')) { const s = { id: 's1', facture_id: F, cree_le: '2026-12-18T10:00:00Z', source_ref: v[1] }; scans.push(s); return { rows: [s] }; }
        if (sql.includes('factures_saisir_main')) { saisies.push(v); if (erreurSaisie) throw erreurSaisie; return { rows: [{ r: saisie }] }; }
        if (sql.includes('s.source_ref = $2')) return { rows: [] };
        return { rows: [] };
      },
      liberer() {},
    };
    const s = creerServiceAjout({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => cx, stockage, lireSecret: async () => 'cle-fausse' });
    return { s, fichiers, scans, saisies };
  }

  test('le fichier est rangé, la fiche créée, la saisie reprend CETTE fiche ; l\'avertissement de doublon est rendu', async () => {
    const m = monter();
    const r = await m.s.executer(APPELANT, corps({ montant_ht: 83.25 }));
    assert.deepEqual(r, { ok: true, moteur: 'notre_code', facture_id: F, lecture: 'en_attente', a_la_main: true, avertissements: ['doublon_probable'] });
    assert.deepEqual(m.saisies, [[FOUR, 99.9, '2026-12-02', F, 83.25]]);
    assert.equal(m.scans.length, 1);
    assert.equal(m.fichiers.size, 1);
  });

  test('sans notre moteur de lecture : refus clair AVANT toute écriture (ni fichier ni fiche)', async () => {
    const m = monter({ moteur: 'n8n' });
    const e = await refus(m.s.executer(APPELANT, corps()));
    assert.deepEqual([e.statut, e.code], [409, 'main_lecture_n8n']);
    assert.deepEqual([m.scans.length, m.fichiers.size, m.saisies.length], [0, 0, 0]);
  });

  test('un refus de la base est dit en français (le fichier reste rangé, aucune fiche : la transaction est annulée par la base)', async () => {
    const erreur = Object.assign(new Error('interne'), { code: 'P0001', detail: 'fournisseur_introuvable' });
    const e = await refus(monter({ erreurSaisie: erreur }).s.executer(APPELANT, corps()));
    assert.deepEqual([e.statut, e.code, e.message], [404, 'fournisseur_introuvable', REFUS_SAISIE_MAIN.fournisseur_introuvable[1]]);
    const absente = Object.assign(new Error('interne'), { code: '42883' });
    const e2 = await refus(monter({ erreurSaisie: absente }).s.executer(APPELANT, corps()));
    assert.deepEqual([e2.statut, e2.code], [503, 'saisie_main_pas_installee']);
  });

  test('forme refusée avant tout : sans fournisseur, TTC en texte, voie autre que l\'écran, essai à blanc, clé en trop', async () => {
    const m = monter();
    for (const mauvais of [{ fournisseur_id: undefined }, { montant_ttc: '99.9' }, { montant_ttc: 0 }, { montant_ht: -1 }, { extra: 1 }]) {
      const e = await refus(m.s.executer(APPELANT, corps(mauvais)));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(mauvais));
    }
    // Le 31 février existe pour Date.parse mais pas dans un calendrier : refus clair en français, jamais une erreur de la base.
    for (const jour of ['2026-02-31', '2026-13-01']) {
      const f31 = await refus(m.s.executer(APPELANT, corps({ date_facture: jour })));
      assert.deepEqual([f31?.statut, f31?.code, f31?.message], [400, 'date_invalide', 'Cette date ne paraît pas juste : vérifie l’année.'], jour);
    }
    for (const voie of ['n8n', 'assistant']) assert.equal((await refus(m.s.executer({ voie, email: APPELANT.email }, corps()))).statut, 403);
    assert.equal((await refus(m.s.executer({ ...APPELANT, aBlanc: true }, corps()))).code, 'essai_a_blanc_impossible');
    assert.deepEqual([m.scans.length, m.fichiers.size, m.saisies.length], [0, 0, 0]);
  });

  test('l\'ajout d\'un PDF seul est inchangé : même action, même réponse, aucune saisie', async () => {
    const m = monter();
    const r = await m.s.executer(APPELANT, { action: 'achats_ajouter_facture', nom: 'facture.pdf', contenu: PDF.toString('base64') });
    assert.deepEqual(r, { ok: true, moteur: 'notre_code', facture_id: F, lecture: 'en_attente' });
    assert.equal(m.saisies.length, 0);
  });
});

describe('121 l\'assistant : trois outils neufs', () => {
  test('placés juste avant les contacts de N1, stricts, profils justes, descriptions en français', () => {
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    const i = noms.indexOf('ajouter_facture_achat_a_la_main');
    assert.deepEqual(noms.slice(i, i + 3), ['ajouter_facture_achat_a_la_main', 'lister_meme_facture_possible_achat', 'refuser_meme_facture_achat']);
    assert.equal(noms.length, new Set(noms).size, 'aucun nom en double');
    for (const o of [ajouter_facture_achat_a_la_main, lister_meme_facture_possible_achat, refuser_meme_facture_achat]) assert.equal(o.stricte, true, o.nom);
    assert.deepEqual(ajouter_facture_achat_a_la_main.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.deepEqual(refuser_meme_facture_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.deepEqual(lister_meme_facture_possible_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(Object.keys(ajouter_facture_achat_a_la_main.schema), ['fournisseurId', 'dateFacture', 'montantTtc', 'montantHt', 'chantierId', 'agenceId']);
    assert.ok(ajouter_facture_achat_a_la_main.schema.montantHt.isOptional());
    assert.match(ajouter_facture_achat_a_la_main.description, /TVA est calculée/);
  });

  const avec = (rendu, d = donneesDeBase(), vues = {}) => {
    const b = fausseBase({
      donnees: d, fonctions: [...FONCTIONS, FONC_SAISIR, FONC_REFUSER],
      panne: (sql) => (SQL_FONCTIONS.test(sql) ? { rows: [{ valeur: rendu }] } : null),
      ...vues,
    });
    return serviceAssistant({ base: b });
  };
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });

  test('saisir : la base reçoit le fournisseur, le TTC, la date ; l\'avertissement de doublon est à dire à la personne', async () => {
    const e = avec({ ok: true, facture_id: F1, avertissements: ['doublon_probable'] });
    const r = await ajouter_facture_achat_a_la_main.executer(ctx(e.s, { fournisseurId: FOUR, dateFacture: '2026-12-03', montantTtc: 42.5 }));
    assert.equal(r.ok, true);
    assert.equal(r.factureId, F1);
    assert.equal(r.aReclamer, true);
    assert.equal(r.doublonProbable, true);
    assert.match(r.aDire, /existe déjà/);
    const appel = e.base.journal.find((j) => j.sql.includes('"factures_saisir_main"'));
    assert.ok(appel.valeurs.includes(FOUR) && appel.valeurs.includes(42.5) && appel.valeurs.includes('2026-12-03'));
    assert.doesNotMatch(appel.sql, /"p_qui"/);
  });

  test('saisir sans doublon : pas d\'avertissement ; refuser le couple : la base reçoit les deux identifiants', async () => {
    const e = avec({ ok: true, facture_id: F1, avertissements: [] });
    const r = await ajouter_facture_achat_a_la_main.executer(ctx(e.s, { fournisseurId: FOUR, dateFacture: '2026-12-03', montantTtc: 42.5, montantHt: 35 }));
    assert.equal(r.doublonProbable, undefined);
    const e2 = avec({ ok: true });
    const r2 = await refuser_meme_facture_achat.executer(ctx(e2.s, { factureSaisieId: F1, factureRecueId: AUTRE }));
    assert.deepEqual(r2, { ok: true, factureSaisieId: F1, factureRecueId: AUTRE });
    assert.ok(e2.base.journal.find((j) => j.sql.includes('"factures_refuser_meme"')).valeurs.includes(AUTRE));
  });

  test('lister les couples : sans la vue (base sans 121), une liste vide et une phrase « pas encore installée », jamais une erreur', async () => {
    const e = avec({});
    const r = await lister_meme_facture_possible_achat.executer(ctx(e.s, {}));
    assert.deepEqual(r.couples, []);
    assert.match(r.message, /pas encore installée/);
  });
});
