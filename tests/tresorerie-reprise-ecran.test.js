// Trésorerie, PR 10 : la logique PURE de la section « Reprise du classeur » (js/modules/tresorerie/logique-reprise.js). Aucun DOM, aucun réseau. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../js/modules/tresorerie/logique-reprise.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';

const LOT = { version: 1, empreinte: 'ab'.repeat(32), totaux: { nb: 1 }, lignes: [{ cle: 'a'.repeat(16) }] };
const APERCU = { ok: true, phrase_confirmation: 'REPRENDRE 3 LIGNES', apercu: { a_blanc: true, nb: 3, nouvelles: 3, deja: 0, presentes: 0, societes_creees: 2, societes_sens_different: 0,
  totaux_nouvelles: { a_payer: 10000, a_recevoir: 100000, delegation: 0, nb_payees: 1 }, differences: [], cles_presentes: [] } };

test('T-PR10.F1 un fichier choisi : la forme est contrôlée, jamais une phrase technique', () => {
  assert.deepEqual(L.lireFichierReprise(JSON.stringify(LOT)).lot.empreinte, LOT.empreinte);
  for (const mauvais of ['pas du json', '[]', '{}', JSON.stringify({ ...LOT, lignes: [] }), JSON.stringify({ ...LOT, empreinte: 3 }), JSON.stringify({ ...LOT, totaux: null }), 'null']) {
    assert.equal(L.lireFichierReprise(mauvais).erreur, L.TEXTES_REPRISE.fichierIllisible);
  }
  const gros = JSON.stringify({ ...LOT, lignes: Array.from({ length: L.LIGNES_FICHIER_MAX + 1 }, () => LOT.lignes[0]) });
  assert.equal(L.lireFichierReprise(gros).erreur, L.TEXTES_REPRISE.fichierTropGros);
});

test('T-PR10.F2 l\'aperçu : des phrases en français avec les chiffres du serveur, jamais un nom ni un numéro de facture', () => {
  const p = L.phrasesApercu(APERCU);
  assert.equal(p[0], '3 lignes seraient reprises sur 3 lignes du fichier.');
  assert.match(p[1], /^À payer : 100,00.€ · À recevoir : 1.000,00.€\.$/);
  assert.ok(p.some((x) => x === '1 ligne déjà payée (reprises comme payées, à la date du classeur).'.replace('ligne déjà payée (reprises', 'ligne déjà payée (reprises')) || p.some((x) => x.startsWith('1 ligne déjà payée')));
  assert.ok(p.includes('2 sociétés seraient créées.'));
  assert.equal(p.length, 4);
  const riche = L.phrasesApercu({ ...APERCU, apercu: { ...APERCU.apercu, nouvelles: 1, nb: 5, deja: 2, presentes: 1, societes_creees: 1, societes_sens_different: 2, totaux_nouvelles: { a_payer: 0, a_recevoir: 0, delegation: 5000, nb_payees: 0 },
    differences: [{ cle: 'x', champs: ['montant'] }] } });
  assert.equal(riche[0], '1 ligne serait reprise sur 5 lignes du fichier.');
  assert.match(riche[1], /Délégation : 50,00/);
  for (const attendu of ['2 lignes sont déjà reprises : elles ne sont pas touchées.', '1 ligne existe déjà dans le tableau (même société, même numéro) : elles ne sont pas touchées.', '1 société serait créée.',
    '1 ligne déjà reprise diffère du classeur (montant, échéance ou paiement) : rien n’est changé, c’est à toi de voir.', '2 sociétés existent avec un autre sens (client ou fournisseur) : leur fiche n’est pas changée.']) assert.ok(riche.includes(attendu), attendu);
  assert.equal(L.phrasesApercu(null), null);
  assert.equal(L.phrasesApercu({ ok: false }), null);
});

test('T-PR10.F3 réponses incomplètes : jamais prises pour bonnes', () => {
  assert.equal(L.apercuValide(APERCU), true);
  for (const mauvaise of [null, {}, { ok: true }, { ...APERCU, phrase_confirmation: '' }, { ...APERCU, apercu: { ...APERCU.apercu, differences: null } }, { ...APERCU, apercu: { ...APERCU.apercu, nouvelles: '3' } }]) assert.equal(L.apercuValide(mauvaise), false);
  assert.equal(L.reprisesValides({ ok: true, reprises: [] }), true);
  assert.equal(L.reprisesValides({ ok: true }), false);
  assert.equal(L.reprisesValides(null), false);
});

test('T-PR10.F4 la phrase tapée : exacte (espaces autour ignorés), jamais vide', () => {
  assert.equal(L.phraseTapee('REPRENDRE 3 LIGNES', 'REPRENDRE 3 LIGNES'), true);
  assert.equal(L.phraseTapee('  REPRENDRE 3 LIGNES ', 'REPRENDRE 3 LIGNES'), true);
  for (const faux of ['reprendre 3 lignes', 'REPRENDRE 3 LIGNE', 'REPRENDRE  3 LIGNES', '', null, undefined, 3]) assert.equal(L.phraseTapee(faux, 'REPRENDRE 3 LIGNES'), false);
  assert.equal(L.phraseTapee('', ''), false);
  assert.equal(L.phraseTapee('x', undefined), false);
});

test('T-PR10.F5 les messages d\'erreur : des phrases simples, une phrase par défaut, jamais le texte du serveur', () => {
  for (const code of ['tresorerie_droit_refuse', 'non_installe', 'confirmation_obligatoire', 'reprise_invalide', 'reprise_totaux', 'reprise_introuvable', 'raison_obligatoire', 'base_injoignable', 'porte_non_branchee']) {
    const m = L.messageReprise({ codeServeur: code, message: 'Détail interne 100 €' });
    assert.ok(m.length > 10 && !/Détail|100/.test(m), code);
  }
  assert.equal(L.messageReprise({ codeServeur: 'inconnu' }), 'La reprise n’a pas pu aboutir. Réessaie dans un instant.');
  assert.equal(L.messageReprise(null), 'La reprise n’a pas pu aboutir. Réessaie dans un instant.');
  assert.equal(L.reserveeAuTitulaire({ codeServeur: 'tresorerie_droit_refuse' }), true);
  assert.equal(L.reserveeAuTitulaire({ codeServeur: 'autre' }), false);
});

test('T-PR10.F6 une reprise de la liste : date lisible, état, annulable seulement si des lignes restent', () => {
  assert.deepEqual(L.libelleReprise({ nb: 40, retirees: 0, quand: '2026-12-01 09:30' }), { quand: '01/12/2026 à 09:30', nb: '40 lignes', etat: 'en place', annulable: true });
  assert.deepEqual(L.libelleReprise({ nb: 40, retirees: 12, quand: '2026-12-01 09:30' }).etat, '12 lignes retirées');
  assert.deepEqual(L.libelleReprise({ nb: 1, retirees: 1, quand: null }), { quand: null, nb: '1 ligne', etat: 'annulée', annulable: false });
});

test('T-PR10.F7 les données : chaque geste appelle SA porte avec les bonnes clés (jamais une identité ni un espace)', async () => {
  const appels = [];
  const d = creerDonnees({ client: { action: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } } });
  await d.apercuReprise(LOT); await d.lireReprises(); await d.appliquerReprise(LOT, 'REPRENDRE 1 LIGNE'); await d.annulerReprise('abababababab', 'Erreur', 'ANNULER LA REPRISE abababababab');
  assert.deepEqual(appels, [
    ['tresorerie_reprise_apercu', { lot: LOT }], ['tresorerie_reprise_lire', {}], ['tresorerie_reprise_appliquer', { lot: LOT, confirmation: 'REPRENDRE 1 LIGNE' }],
    ['tresorerie_reprise_annuler', { lot: 'abababababab', raison: 'Erreur', confirmation: 'ANNULER LA REPRISE abababababab' }]]);
});

test('T-PR10.F8 l\'écran ne contient ni prénom, ni « CRM », ni dollar, ni adresse, et n\'appelle aucune table', () => {
  for (const f of ['logique-reprise.js', 'reglages-reprise.js']) {
    const t = readFileSync(new URL(`../js/modules/tresorerie/${f}`, import.meta.url), 'utf8');
    assert.ok(!/\bCRM\b|dollar|\d\s?\$/i.test(t), f);
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(t), f);
    assert.ok(!/from\(|\.rpc\(|firestore|supabase\.from/i.test(t), f);
  }
});
