// R9b (migration 193) : « C'est la même facture ? » aussi sur le total hors taxe, côté serveur et assistant. La base fait foi (outils/base/tests/193_meme_facture_hors_taxe*.sql) ;
// ici : les montants rendus, la base sans 193, les listes de la porte et les phrases.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MESSAGES_PAS_COMPTEE } from '../functions/src/base/compter-facture.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { lister_meme_facture_possible_achat, confirmer_meme_facture_achat } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1 } from './_achats-essai.js';

const AUTRE = '00000000-0000-4000-8000-000000000002';
const TROIS = '00000000-0000-4000-8000-000000000003';
const VUE = ['manuelle_id', 'autre_id', 'fournisseur', 'montant_ttc', 'date_manuelle', 'date_autre', 'numero_autre'];
const NEUVE = ['manuelle_id', 'autre_id', 'fournisseur', 'date_manuelle', 'date_autre', 'numero_autre', 'ttc_saisie', 'ttc_recue', 'ht_saisie', 'ht_recu', 'meme_ttc', 'meme_ht'];
const couple = (autre) => ({ manuelle_id: F1, autre_id: autre, fournisseur: 'Matériaux Essai', montant_ttc: 1200, date_manuelle: '2026-12-01', date_autre: '2026-12-03', numero_autre: 'FA-9' });
const montants = (autre, plus) => ({ ...couple(autre), ttc_saisie: 1200, ttc_recue: 1200, ht_saisie: 1000, ht_recu: 1000, meme_ttc: true, meme_ht: true, ...plus });

const lister = async ({ couples = [], suite = null, vues = { v_factures_meme_possible: VUE, v_factures_meme_montants: NEUVE } } = {}) => {
  const donnees = { ...donneesDeBase(), v_factures_meme_possible: couples, ...(suite ? { v_factures_meme_montants: suite } : {}) };
  const s = serviceAssistant({ base: fausseBase({ donnees, fonctions: FONCTIONS, colonnesEnPlus: vues }) });
  return lister_meme_facture_possible_achat.executer({ email: EMAIL, args: {}, achats: () => s.s, reserverEcriture: async () => {}, acteur: 'claude-ai-lea' });
};

describe('R9b l\'assistant : les couples et leurs montants', () => {
  test('R9b-1 : les deux TTC, les deux hors taxe et ce qui est égal', async () => {
    const r = await lister({ couples: [couple(AUTRE), couple(TROIS)], suite: [montants(AUTRE, { ttc_recue: 1100, meme_ttc: false }), montants(TROIS, { ht_recu: 990, meme_ht: false })] });
    const de = (id) => r.couples.find((c) => c.factureRecueId === id);
    assert.deepEqual([de(AUTRE).montantTtc, de(AUTRE).montantTtcRecu, de(AUTRE).montantHt, de(AUTRE).montantHtRecu, de(AUTRE).memeMontant], [1200, 1100, 1000, 1000, 'ht']);
    assert.equal(de(TROIS).memeMontant, 'ttc');
    assert.match(r.message, /2 couples à examiner \(même montant TTC ou même montant hors taxe\)/);
    const deux = await lister({ couples: [couple(AUTRE)], suite: [montants(AUTRE)] });
    assert.equal(deux.couples[0].memeMontant, 'ttc_et_ht');
  });
  test('R9b-1 : avec 193, la vue neuve seule est lue : aucun couple perdu entre deux lectures', async () => {
    const r = await lister({ couples: [], suite: [montants(AUTRE)] });
    assert.deepEqual([r.couples.length, r.couples[0].montantTtc, r.couples[0].memeMontant], [1, 1200, 'ttc_et_ht']);
  });
  test('R9b-1 : cas vide', async () => {
    const r = await lister({ suite: [] });
    assert.deepEqual(r.couples, []);
    assert.equal(r.message, 'Aucune facture saisie à la main ne ressemble à une facture reçue.');
  });
  test('R9b-2 : base sans 193, la liste d\'avant, sans erreur ; base sans 121, « pas encore installée »', async () => {
    const r = await lister({ couples: [couple(AUTRE)], vues: { v_factures_meme_possible: VUE } });
    assert.equal(r.couples.length, 1);
    assert.equal(r.couples[0].montantTtc, 1200);
    assert.ok(!('memeMontant' in r.couples[0]) && !('montantHt' in r.couples[0]));
    assert.equal(r.message, '1 couple à examiner.');
    assert.match((await lister({ vues: {} })).message, /pas encore installée/);
  });
  test('R9b-1 : les descriptions et la phrase « deux factures différentes »', () => {
    assert.match(lister_meme_facture_possible_achat.description, /même total TTC OU le même total hors taxe/);
    assert.match(lister_meme_facture_possible_achat.description, /avoir/);
    assert.doesNotMatch(lister_meme_facture_possible_achat.description, /du même montant TTC au centime/);
    assert.match(confirmer_meme_facture_achat.description, /trancher_ecart_saisie_facture_achat/);
    assert.match(MESSAGES_PAS_COMPTEE.meme_facture_confirmee, /Si ce sont deux factures différentes : rejette la saisie, fais compter celle-ci \(choisis son agence\), puis ressaisis l’autre et réponds Non\./);
  });
});

describe('R9b la porte', () => {
  test('R9b-3 : la vue neuve est lisible à l\'écran et à l\'assistant, jamais à n8n', () => {
    for (const liste of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N]) assert.ok(liste.includes('v_factures_meme_montants'));
    const migration = readFileSync(new URL('../outils/base/migrations/193_meme_facture_hors_taxe.sql', import.meta.url), 'utf8');
    assert.match(migration, /view public\.v_factures_meme_montants with \(security_invoker = true\)/);
    assert.doesNotMatch(migration, /security definer|delete from|drop table|truncate/i);
  });
});
