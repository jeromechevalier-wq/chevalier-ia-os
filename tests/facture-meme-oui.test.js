// 128 (A1b, 19/12/2026) : « Oui, c'est la même facture » et la comparaison de la saisie avec le PDF, côté serveur et gardes de la migration. La base fait foi
// (outils/base/tests/128_meme_facture_oui.sql) ; ici : la forme contrôlée AVANT la base, n8n refusé, les réponses en liste blanche, chaque refus en français, la base sans 128,
// les lectures et les outils de l'assistant, et les gardes de TEXTE de la migration (A1b-15 : le cadenas des scans est celui de 111 mot pour mot, sauf la branche de la 128).
// Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_MEME_OUI, MESSAGE_MEME_OUI_PAS_INSTALLE, reponseMemeOui, reponseTrancherEcart,
  CHAMPS_ECART_SAISIE, CHOIX_ECART_SAISIE,
} from '../functions/src/base/achats-base.js';
import { confirmer_meme_facture_achat, trancher_ecart_saisie_facture_achat, OUTILS_ACHATS, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1 } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/128_meme_facture_oui.sql');
const MIGRATION_189 = lire('outils/base/migrations/189_facture_main_compte.sql'); // les refus du chantier et de l'agence de la saisie, hérités de REFUS_SAISIE_MAIN
const M111 = lire('outils/base/migrations/111_relecture_identite.sql');

const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_OUI = { nom: 'factures_confirmer_meme', ensemble: false, composite: false, vide: false, noms: ['p_manuelle_id', 'p_autre_id'], modes: [], types: ['uuid', 'uuid'] };
const FONC_TRANCHER = { nom: 'factures_trancher_ecart_saisie', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_champ', 'p_choix'], modes: [], types: ['uuid', 'text', 'text'] };
const SQL_FONCTIONS = /"(factures_confirmer_meme|factures_trancher_ecart_saisie)"/;

function base({ installe = true, refus = null, rendu = { ok: true } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_OUI, FONC_TRANCHER] : [] };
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
const OUI = { action: 'confirmer_meme_facture', manuelle_id: F, autre_id: AUTRE };
const TRANCHER = { action: 'trancher_ecart_saisie_facture', facture_id: F, champ: 'montant_ttc', choix: 'pdf' };

describe('128 la porte : « Oui, c\'est la même facture » et l\'écart saisie / PDF', () => {
  test('les deux actions : une personne, faisables à blanc, fermées à n8n par /rpc (fonctions et actions)', () => {
    for (const a of ['confirmer_meme_facture', 'trancher_ecart_saisie_facture']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    for (const f of ['factures_confirmer_meme', 'factures_trancher_ecart_saisie']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
  });

  test('n8n est refusé avant d\'ouvrir la base', async () => {
    for (const d of [OUI, TRANCHER]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, d));
      assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('une demande mal formée : 400 demande_invalide, base jamais ouverte', async () => {
    const mauvaises = [
      { ...OUI, manuelle_id: 'x' }, { ...OUI, autre_id: undefined }, { ...OUI, extra: 1 }, { ...OUI, p_qui: 'x@exemple.test' },
      { ...TRANCHER, facture_id: 'x' }, { ...TRANCHER, champ: 'numero' }, { ...TRANCHER, champ: undefined }, { ...TRANCHER, choix: 'oui' }, { ...TRANCHER, choix: undefined }, { ...TRANCHER, extra: 1 },
    ];
    for (const corps of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('un appel juste : arguments nommés SANS p_qui, réponses en liste blanche (rien d\'inventé)', async () => {
    const b = base({ rendu: { ok: true, facture_id: F, rejetee_id: AUTRE, lecture: 'inventee', autre_ancien_statut: 'acceptee', autre_suivis_en_cours: 2, secret: 'jamais' } });
    const r = await service(b).executer(ECRAN, OUI);
    assert.deepEqual(r, { ok: true, facture_id: F, rejetee_id: AUTRE, lecture: 'en_attente', autre_ancien_statut: 'acceptee', autre_suivis_en_cours: 2 });
    const [appel] = b.appels();
    for (const nom of ['p_manuelle_id', 'p_autre_id']) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.doesNotMatch(appel.sql, /"p_qui"/);
    assert.ok(appel.valeurs.includes(F) && appel.valeurs.includes(AUTRE));
    const b2 = base({ rendu: { ok: true, champ: 'montant_ttc', choix: 'pdf', champs_remis: ['montant_ht', 'montant_tva', 'montant_ttc', 'numero', 'montant_ht'], secret: 'jamais' } });
    assert.deepEqual(await service(b2).executer(ECRAN, TRANCHER), { ok: true, champ: 'montant_ttc', choix: 'pdf', champs_remis: ['montant_ht', 'montant_tva', 'montant_ttc'] });
    assert.ok(b2.appels()[0].valeurs.includes('montant_ttc') && b2.appels()[0].valeurs.includes('pdf'));
    assert.deepEqual(reponseMemeOui(null), { ok: true });
    assert.deepEqual(reponseMemeOui({ facture_id: 'x', autre_ancien_statut: 'refusee', autre_suivis_en_cours: -1 }), { ok: true, lecture: 'en_attente', autre_suivis_en_cours: 0 });
    assert.deepEqual(reponseTrancherEcart({ champ: 'numero', choix: 'x', champs_remis: 'x' }), { ok: true, champs_remis: [] });
    assert.deepEqual([...CHAMPS_ECART_SAISIE, ...CHOIX_ECART_SAISIE], ['date_facture', 'montant_ht', 'montant_ttc', 'garder', 'pdf']);
  });

  test('chaque refus de la base : une phrase en français, jamais le texte interne ; chaque code propre à la 128 existe dans la migration', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_MEME_OUI)) {
      for (const d of [OUI, TRANCHER]) {
        const e = await refus(service(base({ refus: code })).executer(ECRAN, d));
        assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], `${d.action} ${code}`);
        assert.ok(!e.message.includes('pg'), code);
      }
    }
    const des074 = ['facture_decidee', 'facture_decidee_rouvrir', 'facture_archivee', // codes de 074 (la reprise du PDF)
      'fournisseur_introuvable', 'montant_invalide', 'montant_ht_invalide', 'montant_ht_superieur_ttc', 'date_obligatoire', 'date_invalide', 'deja_a_la_main']; // hérités de la saisie (121), jamais levés ici
    for (const code of Object.keys(REFUS_MEME_OUI)) if (!des074.includes(code)) assert.match(MIGRATION + MIGRATION_189, new RegExp(`'${code}'`), `le code ${code} existe dans la migration`);
    for (const code of ['deja_rattachee', 'saisie_decidee', 'pdf_introuvable', 'lecture_n8n', 'autre_pas_facture', 'champ_invalide', 'choix_invalide', 'pas_d_ecart', 'a_change']) assert.ok(REFUS_MEME_OUI[code], code);
  });

  test('base sans 128 : « pas encore installé », sans appel', async () => {
    for (const d of [OUI, TRANCHER]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_MEME_OUI_PAS_INSTALLE]);
      assert.equal(b.appels().length, 0);
    }
  });

  test('la vue des écarts : lue par l\'écran et l\'assistant, jamais par n8n ; les deux tables fermées à n8n', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_saisie_ecarts') && LECTURES_ASSISTANT.includes('v_factures_saisie_ecarts'));
    for (const t of ['v_factures_saisie_ecarts', 'factures_meme_confirmes', 'factures_saisie_ecarts_gardes']) assert.ok(LECTURES_INTERDITES_N8N.includes(t), t);
    assert.match(MIGRATION, /view public\.v_factures_saisie_ecarts with \(security_invoker = true\)/);
  });
});

describe('128 l\'assistant : deux outils neufs et les lectures', () => {
  test('placés après les outils de 121, stricts, profils justes, description du « Oui » honnête', () => {
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    const i = noms.indexOf('refuser_meme_facture_achat');
    assert.deepEqual(noms.slice(i, i + 3), ['refuser_meme_facture_achat', 'confirmer_meme_facture_achat', 'trancher_ecart_saisie_facture_achat']);
    assert.equal(noms.length, new Set(noms).size);
    for (const o of [confirmer_meme_facture_achat, trancher_ecart_saisie_facture_achat]) { assert.equal(o.stricte, true, o.nom); assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS], o.nom); }
    assert.match(confirmer_meme_facture_achat.description, /rejette la facture reçue comme doublon/);
    assert.match(confirmer_meme_facture_achat.description, /annuler_rejet_facture_achat/);
    assert.match(confirmer_meme_facture_achat.description, /confirmé le couple/);
    assert.deepEqual(Object.keys(trancher_ecart_saisie_facture_achat.schema), ['factureId', 'champ', 'choix']);
  });

  const avec = (rendu, d = donneesDeBase()) => serviceAssistant({
    base: fausseBase({ donnees: d, fonctions: [...FONCTIONS, FONC_OUI, FONC_TRANCHER], panne: (sql) => (SQL_FONCTIONS.test(sql) ? { rows: [{ valeur: rendu }] } : null) }),
  });
  const ctx = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });

  test('« Oui » : la base reçoit les deux identifiants ; la réponse dit que le PDF sera relu', async () => {
    const e = avec({ ok: true, facture_id: F1, rejetee_id: AUTRE, autre_ancien_statut: 'a_valider', autre_suivis_en_cours: 0 });
    const r = await confirmer_meme_facture_achat.executer(ctx(e.s, { factureSaisieId: F1, factureRecueId: AUTRE }));
    assert.equal(r.ok, true);
    assert.equal(r.lecture, 'en_attente');
    assert.match(r.aDire, /rejetée comme doublon/);
    const appel = e.base.journal.find((j) => j.sql.includes('"factures_confirmer_meme"'));
    assert.ok(appel.valeurs.includes(F1) && appel.valeurs.includes(AUTRE));
  });

  test('trancher : le champ et le choix partent à la base ; les champs remis reviennent', async () => {
    const e = avec({ ok: true, champ: 'montant_ttc', choix: 'pdf', champs_remis: ['montant_ht', 'montant_tva', 'montant_ttc'] });
    const r = await trancher_ecart_saisie_facture_achat.executer(ctx(e.s, { factureId: F1, champ: 'montant_ttc', choix: 'pdf' }));
    assert.deepEqual(r, { ok: true, factureId: F1, champ: 'montant_ttc', choix: 'pdf', champsRemis: ['montant_ht', 'montant_tva', 'montant_ttc'] });
  });

  test('lectures : sans la vue des écarts, la liste et la fiche ne portent aucun champ d\'écart (base sans 128)', async () => {
    const e = avec({});
    const l = await e.s.listerFactures({ email: EMAIL });
    for (const f of l.factures ?? []) assert.equal(f.aUnEcartSaisie, undefined);
  });
});

describe('128 les gardes de texte de la migration (A1b-15, A1b-25)', () => {
  const sansCommentaires = MIGRATION.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  test('aucun « security definer », aucune suppression, aucune écriture de la Trésorerie, aucune autre fonction métier redéfinie', () => {
    assert.doesNotMatch(sansCommentaires, /security definer/i);
    assert.doesNotMatch(sansCommentaires, /\bdelete\s+from\b|\bdrop\s+table\b|\btruncate\b/i);
    assert.doesNotMatch(sansCommentaires, /(insert\s+into|update)\s+public\.tresorerie_/i);
    const definies = [...sansCommentaires.matchAll(/create or replace function (?:public\.)?([a-z_0-9]+)\(/gi)].map((m) => m[1]);
    for (const interdite of ['rejeter_facture', 'revenir_valeur_lue', 'corriger_champ', 'tresorerie_pont_ajouter', 'tresorerie_pont_retirer', 'statut_de_facture']) {
      assert.ok(!definies.includes(interdite), `${interdite} n'est pas redéfinie`);
    }
    assert.deepEqual(definies.filter((n) => !n.startsWith('cas_')).sort(), ['factures_confirmer_meme', 'factures_scans_cadenas', 'factures_trancher_ecart_saisie']);
    assert.doesNotMatch(MIGRATION.split('create table')[0], /installée le|installé le/i, 'l\'en-tête ne dit pas « installée » : rien n\'est installé');
  });

  test('le cadenas des scans est celui de 111 mot pour mot : la seule différence est la branche entre les deux commentaires « 128 »', () => {
    const corps = (t, depart) => {
      const i = t.indexOf('create or replace function public.factures_scans_cadenas()', depart);
      const j = t.indexOf('end $$;', i);
      return t.slice(i, j + 7);
    };
    const c111 = corps(M111, M111.lastIndexOf('create or replace function public.factures_scans_cadenas()') - 1);
    const c128 = corps(MIGRATION, 0);
    const debut = c128.indexOf('-- 128 : début de la branche');
    const fin = c128.indexOf('-- 128 : fin de la branche');
    assert.ok(debut > 0 && fin > debut);
    const sans = c128.slice(0, debut).replace(/[ \t]+$/, '') + c128.slice(fin + '-- 128 : fin de la branche'.length);
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    assert.equal(norm(sans), norm(c111));
    assert.equal(MIGRATION.split('-- 128 : début de la branche').length, 2, 'une seule branche');
    const branche = c128.slice(debut, fin);
    for (const attendu of [/app\.meme_facture_porte/, /facture_main_voie_permise\(\)/, /facture_est_a_reclamer/, /source_nom = 'courriel:courrier'/]) assert.match(branche, attendu);
  });
});
