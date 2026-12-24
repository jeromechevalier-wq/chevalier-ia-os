// 189 (A3, lot 1) : la facture saisie à la main sans PDF compte tout de suite, côté serveur et assistant. La base fait foi (outils/base/tests/189_facture_main_compte.sql) ; ici : la forme
// contrôlée avant la base, l'appel d'avant gardé sans chantier ni agence, la base sans 189, les réponses en liste blanche, les phrases, et LA condition « sans PDF, rien à contrôler ».
// Faux pg. Données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validerConfiguration, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, MESSAGE_SAISIE_COMPTE_PAS_INSTALLEE, comptageSaisie, MESSAGE_SAISIE_PAS_ALLUME, reponseSaisieMain } from '../functions/src/base/achats-base.js';
import { essayerDeCompter, pourquoiSansControles, MESSAGES_PAS_COMPTEE, MESSAGE_PAS_COMPTEE, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES, SQL_A_RECLAMER, SQL_MEME_A_TRANCHER } from '../functions/src/base/compter-facture.js';
import { ajouter_facture_achat_a_la_main, refuser_meme_facture_achat } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1 } from './_achats-essai.js';

const MIGRATION = readFileSync(new URL('../outils/base/migrations/189_facture_main_compte.sql', import.meta.url), 'utf8');
const F = '00000000-0000-4000-8000-000000000001';
const FOUR = '00000000-0000-4000-8000-0000000000f1';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const CH = '00000000-0000-4000-8000-0000000000c1';
const AG = '00000000-0000-4000-8000-0000000000a1';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const fonction = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const N5 = ['p_fournisseur_id', 'p_montant_ttc', 'p_date_facture', 'p_facture_id', 'p_montant_ht'];
const T5 = ['uuid', 'numeric', 'date', 'uuid', 'numeric'];
const SAISIR_121 = fonction('factures_saisir_main', N5, T5);
const SAISIR_189 = fonction('factures_saisir_main', [...N5, 'p_chantier_id', 'p_etablissement_id'], [...T5, 'uuid', 'uuid']);
const REFUSER = fonction('factures_refuser_meme', ['p_manuelle_id', 'p_autre_id'], ['uuid', 'uuid']);
const APPEL = /"(factures_saisir_main|factures_refuser_meme)"/;

function porte({ fonctions = [SAISIR_189, REFUSER], rendu = {} } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      if (sql !== SQL_CATALOGUE_RELATIONS && APPEL.test(sql)) return { rows: [{ valeur: rendu }] };
      return { rows: [] };
    },
    liberer() {},
  });
  const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true });
  return { executer: (d) => s.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, d), journal, appels: () => journal.filter((j) => APPEL.test(j.sql)) };
}
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const SAISIE = { action: 'saisir_facture_main', fournisseur_id: FOUR, montant_ttc: 12000, date_facture: '2026-12-01', montant_ht: 10000 };

describe('189 la porte', () => {
  test('A3-10 sans chantier ni agence : l\'appel d\'avant, 5 arguments (base avec ou sans 189)', async () => {
    for (const f of [SAISIR_121, SAISIR_189]) {
      const p = porte({ fonctions: [f], rendu: { ok: true, facture_id: F, avertissements: [] } });
      assert.deepEqual(await p.executer(SAISIE), { ok: true, facture_id: F, avertissements: [] });
      assert.doesNotMatch(p.appels()[0].sql, /p_chantier_id|p_etablissement_id/);
      assert.equal(p.appels()[0].valeurs.length, 5);
    }
  });

  test('A3-1 chantier et agence : passés à la base, réponse en liste blanche', async () => {
    const p = porte({ rendu: { ok: true, facture_id: F, avertissements: [], compte: true, raison: null, meme_possible: [], secret: 'jamais' } });
    assert.deepEqual(await p.executer({ ...SAISIE, chantier_id: CH, agence_id: AG }), { ok: true, facture_id: F, avertissements: [], compte: true, raison: null, meme_possible: [] });
    const [a] = p.appels();
    assert.match(a.sql, /"p_chantier_id" => /);
    assert.match(a.sql, /"p_etablissement_id" => /);
    assert.ok(a.valeurs.includes(CH) && a.valeurs.includes(AG));
    for (const d of [{ chantier_id: 'x' }, { agence_id: 12 }]) assert.equal((await refus(porte().executer({ ...SAISIE, ...d }))).code, 'demande_invalide');
  });

  test('chantier ou agence sur une base sans 189 : « pas encore installé », jamais une erreur brute, rien d\'appelé', async () => {
    for (const d of [{ chantier_id: CH }, { agence_id: AG }]) {
      const p = porte({ fonctions: [SAISIR_121] });
      const e = await refus(p.executer({ ...SAISIE, ...d }));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_SAISIE_COMPTE_PAS_INSTALLEE]);
      assert.equal(p.appels().length, 0);
    }
  });

  test('A3-9 elle ne compte pas : la raison, sa phrase, les factures déjà arrivées (uuid seulement)', () => {
    for (const raison of ['pas_allume', 'agence_a_choisir', 'meme_facture_a_trancher']) {
      const r = reponseSaisieMain({ facture_id: F, avertissements: [], compte: false, raison, meme_possible: [AUTRE, 'x', 3] });
      assert.deepEqual(r, { ok: true, facture_id: F, avertissements: [], compte: false, raison, message: raison === 'pas_allume' ? MESSAGE_SAISIE_PAS_ALLUME : MESSAGES_PAS_COMPTEE[raison], meme_possible: [AUTRE] });
      assert.match(MIGRATION, new RegExp(`'${raison}'`));
    }
    assert.match(comptageSaisie({ compte: false, raison: 'chantier_termine' }).message, /chantier est terminé/);
    assert.equal(comptageSaisie({ compte: false, raison: 'inconnue' }).message, MESSAGE_PAS_COMPTEE);
    assert.deepEqual(comptageSaisie({ compte: false, raison: 'DROP <b>' }), { compte: false, raison: null, message: MESSAGE_PAS_COMPTEE });
  });

  test('A3-8 « Non » : compte et raison ; base sans 189 : la réponse d\'avant', async () => {
    const d = { action: 'refuser_meme_facture', manuelle_id: F, autre_id: AUTRE };
    assert.deepEqual(await porte({ rendu: { ok: true, compte: true, raison: null, secret: 1 } }).executer(d), { ok: true, compte: true, raison: null });
    assert.deepEqual(await porte({ rendu: { ok: true } }).executer(d), { ok: true });
  });

  test('A3-12 n8n ne peut appeler aucune des fonctions neuves', () => {
    for (const f of ['facture_main_faire_compter', 'facture_meme_a_trancher']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
  });
});

describe('189 « sans PDF, rien à contrôler » : une seule condition, dans les deux sens (A3-5)', () => {
  const COMPTER = { ensemble: false, composite: false, vide: false, args: [['p_facture_id', 'uuid'], ['p_etablissement_id', 'uuid'], ['p_qui', 'text'], ['p_qui_id', 'uuid']].map(([nom, type]) => ({ nom, type })) };
  // La fiche : jamais lue (ni extraction, ni PDF) : avec un PDF, ses contrôles répondent « pas encore lue ».
  const essayer = async ({ aReclamer, avec189 = true, agence = { id: AG, fournisseur: { nom: 'Fournisseur essai' } }, rendu = { comptee: true, deja: false, raison: null } }) => {
    const sqls = [];
    const cx = { async interroger(sql) {
      sqls.push(sql);
      if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
      if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
      if (sql === SQL_POINTS_ACQUITTES) return { rows: [] };
      if (sql === SQL_A_RECLAMER) return { rows: aReclamer === null ? [] : [{ a_reclamer: aReclamer }] };
      if (/"factures_compter"/.test(sql)) return { rows: [{ valeur: rendu }] };
      return { rows: [] };
    } };
    const fonctions = new Map([['factures_compter', [COMPTER]], ['sans_validation_actif', [fonction('sans_validation_actif', [], [])]], ...(avec189 ? [['facture_meme_a_trancher', [{}]]] : [])]);
    const cat = { fonctions, relations: new Map([['v_factures_points_acquittes', {}], ['v_factures_a_reclamer', {}]]) };
    const contexte = async () => ({ facture: { id: F, statut: 'a_valider', fournisseur: 'Fournisseur essai', extraction: null, fichier_path: null }, agence, ctx: { meme: [], lignes: [], contenu: {} }, test: false });
    const r = await essayerDeCompter(cx, cat, { factureId: F, agenceId: AG, qui: 'personne@exemple.test' }, { contexte });
    return { r, comptages: sqls.filter((q) => /"factures_compter"/.test(q)).length };
  };
  test('à réclamer : elle compte, sans contrôle', async () => {
    const { r, comptages } = await essayer({ aReclamer: true });
    assert.equal(r.comptee, true);
    assert.equal(comptages, 1);
  });
  test('le verrou de la base est rendu tel quel', async () => {
    const { r } = await essayer({ aReclamer: true, rendu: { comptee: false, deja: false, raison: 'meme_facture_a_trancher' } });
    assert.equal(r.raison, 'meme_facture_a_trancher');
  });
  test('saisie avec son PDF, ou facture arrivée : les contrôles sont exigés comme avant', async () => {
    for (const aReclamer of [false, null]) {
      const { r, comptages } = await essayer({ aReclamer });
      assert.equal(r.comptee, false);
      assert.equal(comptages, 0);
    }
  });
  test('base sans 189 (pas de verrou) : la règle d\'avant, jamais un double compte', async () => {
    const { r, comptages } = await essayer({ aReclamer: true, avec189: false });
    assert.equal(r.comptee, false);
    assert.equal(comptages, 0);
  });
  test('agence inconnue : son refus nommé, même sans PDF', async () => {
    assert.equal((await essayer({ aReclamer: true, agence: null })).r.raison, 'agence_introuvable');
  });
  test('la fiche dit pourquoi : la question d\'abord, puis l\'agence ; sans 189, rien', async () => {
    const cx = (oui) => ({ interroger: async (sql) => ({ rows: sql === SQL_MEME_A_TRANCHER ? [{ oui }] : [] }) });
    const cat = { fonctions: new Map([['facture_meme_a_trancher', [{}]]]) };
    assert.equal(await pourquoiSansControles(cx(true), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.meme_facture_a_trancher);
    assert.equal(await pourquoiSansControles(cx(false), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.agence_a_choisir);
    assert.equal(await pourquoiSansControles(cx(false), cat, F), null);
    assert.equal(await pourquoiSansControles(cx(true), { fonctions: new Map() }, F, { aReclamer: true }), null);
  });
});

describe('189 l\'assistant (A3-14)', () => {
  const avec = (rendu) => serviceAssistant({ base: fausseBase({ donnees: donneesDeBase(), fonctions: [...FONCTIONS, SAISIR_189, REFUSER], panne: (sql) => (APPEL.test(sql) ? { rows: [{ valeur: rendu }] } : null) }) });
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });
  const ARGS = { fournisseurId: FOUR, dateFacture: '2026-12-01', montantTtc: 12000, montantHt: 10000, chantierId: CH, agenceId: AG };

  test('l\'outil pose le chantier et l\'agence, et dit que la facture compte', async () => {
    const e = avec({ ok: true, facture_id: F1, avertissements: [], compte: true, raison: null, meme_possible: [] });
    const r = await ajouter_facture_achat_a_la_main.executer(ctx(e.s, ARGS));
    assert.deepEqual(r, { ok: true, factureId: F1, aReclamer: true, compte: true, aDire: 'La facture compte dès maintenant dans son chantier.' });
    const appel = e.base.journal.find((j) => APPEL.test(j.sql));
    assert.ok(appel.valeurs.includes(CH) && appel.valeurs.includes(AG));
  });
  test('sinon il dit pourquoi, et nomme la facture déjà arrivée', async () => {
    const e = avec({ ok: true, facture_id: F1, avertissements: ['doublon_probable'], compte: false, raison: 'meme_facture_a_trancher', meme_possible: [AUTRE] });
    const r = await ajouter_facture_achat_a_la_main.executer(ctx(e.s, ARGS));
    assert.deepEqual([r.compte, r.raison, r.memeFacturePossible, r.doublonProbable], [false, 'meme_facture_a_trancher', [AUTRE], true]);
    assert.match(r.aDire, /existe déjà.*ne compte pas encore\. Réponds d’abord à la question « C’est la même facture \? »/);
  });
  test('« Non » : dit si la saisie compte', async () => {
    const e = avec({ ok: true, compte: false, raison: 'agence_a_choisir' });
    const r = await refuser_meme_facture_achat.executer(ctx(e.s, { factureSaisieId: F1, factureRecueId: AUTRE }));
    assert.deepEqual([r.ok, r.compte, r.raison], [true, false, 'agence_a_choisir']);
    assert.match(r.aDire, /Choisis d’abord l’agence/);
  });
  test('la description ne dit plus « à valider » ni « ni agence ni chantier »', () => {
    assert.doesNotMatch(ajouter_facture_achat_a_la_main.description, /à valider|ni agence ni chantier/);
    assert.match(ajouter_facture_achat_a_la_main.description, /COMPTE TOUT DE SUITE/);
  });
});

describe('189 la migration', () => {
  test('elle ne supprime rien, n\'élève aucun droit, et dit de n\'être jamais installée sans 191 (lot 2)', () => {
    assert.doesNotMatch(MIGRATION, /security definer|delete from|drop table|truncate/i);
    assert.match(MIGRATION, /NE JAMAIS L'INSTALLER SEULE : 189 PUIS 191/);
  });
  test('factures_compter et factures_refuser_meme : mot pour mot, hors des branches bornées', () => {
    const lire = (f) => readFileSync(new URL(`../outils/base/migrations/${f}`, import.meta.url), 'utf8');
    const corps = (t, nom) => { const i = t.indexOf(`create or replace function public.${nom}(`); return t.slice(i, t.indexOf('\nend $$;', i)); };
    const sansBranche = (t) => t.replace(/ *-- 189 : début de la branche[\s\S]*?-- 189 : fin de la branche(?:\n|$)/g, '');
    assert.equal(sansBranche(corps(MIGRATION, 'factures_compter')), corps(lire('145_compter_sans_valider.sql'), 'factures_compter'));
    const non = sansBranche(corps(MIGRATION, 'factures_refuser_meme')).replace(/\n {2}v_raison text; v_detail text; {3}-- 189/, '').trimEnd();
    assert.equal(`${non}\n  return jsonb_build_object('ok', true);`, corps(lire('121_facture_a_la_main.sql'), 'factures_refuser_meme'));
  });
});
