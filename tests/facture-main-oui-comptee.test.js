// 191 (brief A3, lot 2) : « Oui, c'est la même facture » sur une saisie qui compte, et la lecture de son PDF, côté serveur. La base fait foi
// (outils/base/tests/191_facture_main_oui_comptee.sql ; la vraie routine : outils/base/tester-lecture.mjs, A3-15) ; ici : réponses en liste blanche, phrases, n8n, gardes de texte.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MESSAGES_PAS_COMPTEE, pourquoiSansControles, SQL_SAISIE_EN_DOUBLE, SQL_MEME_CONFIRMEE } from '../functions/src/base/compter-facture.js';
import { reponseMemeOui, comptageSaisie, REFUS_MEME_OUI, MESSAGE_SAISIE_PAS_ALLUME } from '../functions/src/base/achats-base.js';
import { RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { confirmer_meme_facture_achat, ajouter_facture_achat_a_la_main } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1 } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/191_facture_main_oui_comptee.sql');
const RETOUR = lire('outils/base/scripts/191-revenir.sql');
const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const corps = (t, nom) => { const i = t.indexOf(`create or replace function public.${nom}(`); assert.ok(i >= 0, nom); return t.slice(i, t.indexOf('\nend $$;', i)); };

describe('191 la porte : le « Oui » dit si la facture compte', () => {
  test('A3-7, A3-9 : compte, raison et phrase en liste blanche ; base sans 191 : la réponse d\'avant', () => {
    const rendu = { ok: true, facture_id: F, rejetee_id: AUTRE, autre_ancien_statut: 'a_valider', autre_suivis_en_cours: 0, secret: 'jamais' };
    const avant = { ok: true, facture_id: F, rejetee_id: AUTRE, lecture: 'en_attente', autre_ancien_statut: 'a_valider', autre_suivis_en_cours: 0 };
    assert.deepEqual(reponseMemeOui(rendu), avant);
    assert.deepEqual(reponseMemeOui({ ...rendu, compte: true, raison: null }), { ...avant, compte: true, raison: null });
    assert.deepEqual(reponseMemeOui({ ...rendu, compte: false, raison: 'agence_a_choisir' }), { ...avant, compte: false, raison: 'agence_a_choisir', message: MESSAGES_PAS_COMPTEE.agence_a_choisir });
  });
  test('interrupteur éteint : rien d\'alarmant à dire', () => {
    assert.equal(comptageSaisie({ compte: false, raison: 'pas_allume' }).message, MESSAGE_SAISIE_PAS_ALLUME);
    assert.doesNotMatch(MESSAGE_SAISIE_PAS_ALLUME, /ne compte pas/);
  });
  test('chaque raison neuve a sa phrase et existe dans la migration ; aucune phrase ne parle de rouvrir', () => {
    for (const r of ['saisie_en_double', 'agence_autre_fournisseur', 'meme_facture_confirmee']) { assert.ok(MESSAGES_PAS_COMPTEE[r], r); assert.match(MIGRATION, new RegExp(`'${r}'`)); }
    for (const [code, [, phrase]] of Object.entries(REFUS_MEME_OUI)) assert.doesNotMatch(phrase, /rouvre/i, code);
  });
  test('A3-12 : aucune fonction neuve n\'est ouverte à n8n', () => {
    for (const f of ['facture_meme_verrou', 'facture_meme_confirmee', 'facture_saisie_en_double', 'agence_du_fournisseur_saisi', 'scan_du_oui_a_lire', 'saisie_main_poser_lignes', 'relier_lignes_saisies_main']) {
      assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f); assert.match(MIGRATION, new RegExp(`function public\\.${f}\\(`));
    }
  });
  test('la fiche dit « déjà saisie » avant « choisis l\'agence »', async () => {
    const cx = (oui) => ({ interroger: async (sql) => ({ rows: sql === SQL_SAISIE_EN_DOUBLE ? [{ oui }] : [{ oui: false }] }) });
    const cat = { fonctions: new Map([['facture_meme_a_trancher', [{}]], ['facture_saisie_en_double', [{}]]]) };
    assert.equal(await pourquoiSansControles(cx(true), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.saisie_en_double);
    assert.equal(await pourquoiSansControles(cx(false), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.agence_a_choisir);
    assert.equal(await pourquoiSansControles(cx(true), cat, F), null);
  });
  test('après un « Oui », la fiche dit dès l\'ouverture que l\'autre facture garde la place (reçue ou saisie) ; base sans la fonction : jamais demandé', async () => {
    const vus = [];
    const cx = (oui) => ({ interroger: async (sql) => { vus.push(sql); return { rows: [{ oui: sql === SQL_MEME_CONFIRMEE && oui }] }; } });
    const cat = { fonctions: new Map([['facture_meme_a_trancher', [{}]], ['facture_meme_confirmee', [{}]]]) };
    assert.equal(await pourquoiSansControles(cx(true), cat, F), MESSAGES_PAS_COMPTEE.meme_facture_confirmee);
    assert.equal(await pourquoiSansControles(cx(true), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.meme_facture_confirmee);
    assert.equal(await pourquoiSansControles(cx(false), cat, F), null);
    vus.length = 0;
    assert.equal(await pourquoiSansControles(cx(true), { fonctions: new Map([['facture_meme_a_trancher', [{}]]]) }, F), null);
    assert.ok(!vus.includes(SQL_MEME_CONFIRMEE));
  });
  test('juste après le retour arrière (catalogue encore en mémoire) : la fiche s\'ouvre, sous un point de reprise ; une autre erreur remonte', async () => {
    const vus = [];
    const cx = (code) => ({ interroger: async (sql) => { vus.push(sql); if (sql === SQL_SAISIE_EN_DOUBLE) throw Object.assign(new Error('essai'), { code }); return { rows: [{ oui: false }] }; } });
    const cat = { fonctions: new Map([['facture_meme_a_trancher', [{}]], ['facture_saisie_en_double', [{}]]]) };
    assert.equal(await pourquoiSansControles(cx('42883'), cat, F, { aReclamer: true }), MESSAGES_PAS_COMPTEE.agence_a_choisir);
    assert.match(vus[vus.indexOf(SQL_SAISIE_EN_DOUBLE) + 1], /^rollback to savepoint /);
    await assert.rejects(pourquoiSansControles(cx('40P01'), cat, F, { aReclamer: true }), { code: '40P01' });
  });
});

describe('191 l\'assistant', () => {
  const CONFIRMER = { nom: 'factures_confirmer_meme', ensemble: false, composite: false, vide: false, noms: ['p_manuelle_id', 'p_autre_id'], modes: [], types: ['uuid', 'uuid'] };
  const dire = async (rendu) => {
    const s = serviceAssistant({ base: fausseBase({ donnees: donneesDeBase(), fonctions: [...FONCTIONS.filter((f) => f.nom !== CONFIRMER.nom), CONFIRMER], panne: (sql) => (/"factures_confirmer_meme"/.test(sql) ? { rows: [{ valeur: rendu }] } : null) }) });
    return confirmer_meme_facture_achat.executer({ email: EMAIL, args: { factureSaisieId: F1, factureRecueId: AUTRE }, achats: () => s.s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });
  };
  test('« Oui » : dit que la saisie compte une seule fois, ou pourquoi pas', async () => {
    const oui = await dire({ ok: true, facture_id: F1, rejetee_id: AUTRE, compte: true, raison: null });
    assert.deepEqual([oui.compte, oui.raison ?? null], [true, null]); assert.match(oui.aDire, /compte, une seule fois/);
    const non = await dire({ ok: true, facture_id: F1, rejetee_id: AUTRE, compte: false, raison: 'agence_a_choisir' });
    assert.deepEqual([non.compte, non.raison], [false, 'agence_a_choisir']); assert.match(non.aDire, /ne compte pas encore.*agence/);
    const eteint = await dire({ ok: true, facture_id: F1, rejetee_id: AUTRE, compte: false, raison: 'pas_allume' });
    assert.doesNotMatch(eteint.aDire, /ne compte pas/);
    const sans191 = await dire({ ok: true, facture_id: F1, rejetee_id: AUTRE });
    assert.ok(!('compte' in sans191)); assert.doesNotMatch(sans191.aDire, /compte/);
  });
  test('les descriptions disent les cas neufs', () => {
    assert.match(confirmer_meme_facture_achat.description, /compte déjà/);
    assert.match(ajouter_facture_achat_a_la_main.description, /saisie_en_double/);
  });
});

describe('191 la migration', () => {
  test('elle ne supprime rien, n\'élève aucun droit, et ne touche pas au cadenas des scans ni au scan affiché', () => {
    for (const t of [MIGRATION, RETOUR]) assert.doesNotMatch(t, /security definer|delete from|drop table|truncate/i);
    assert.doesNotMatch(MIGRATION, /function public\.(factures_scans_cadenas|scan_affiche_facture|factures_vue_modifier|remplacer_lignes_facture)\(/);
  });
  test('retour arrière : les corps de 113, 128 et 189, mot pour mot', () => {
    for (const [f, noms] of [['113_rejet_factures', ['annuler_rejet_facture']], ['128_meme_facture_oui', ['factures_confirmer_meme']], ['189_facture_main_compte', ['factures_compter', 'factures_saisir_main', 'facture_main_faire_compter']]]) {
      for (const n of noms) assert.equal(corps(RETOUR, n), corps(lire(`outils/base/migrations/${f}.sql`), n), n);
    }
  });
});
