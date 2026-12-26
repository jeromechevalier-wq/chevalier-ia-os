// « Pas de BL » se retient et se propose (rapprochement des BL, PR 3a, 26/12/2026, migration 225). La logique de l'écran, une base sans 225 et la porte. Les règles de la base :
// outils/base/tests/225_memoire_pas_de_bl.sql (critères 3.1 à 3.9). Données inventées, exemples à 100 €.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lignesBl, liensDesPasDeBl } from '../js/modules/achatsfactures/bl-logique.js';
import { creerDonneesBl, COLONNES_BL_HABITUDES, COLONNES_PAS_DE_BL_RETENUS } from '../js/modules/achatsfactures/bl-donnees.js';
import { doitDemander } from '../js/modules/regles/etoile-lien.js';
import { MOTS_LIEN_PAS_DE_BL } from '../js/modules/regles/textes.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { REFUS_PAS_DE_BL } from '../functions/src/base/achats-base.js';

const E = (p, plus = {}) => ({ facture_id: 'f', rangee: 'ligne', ligne_id: `l${p}`, position: p, montant_ht: 100, bon_lu: null, numero: null, choix: null, ordre_vu: null, fait: false, ...plus });
const H = (p, etat, plus = {}) => ({ facture_id: 'f', ligne_id: `l${p}`, designation: `Article ${p}`, etat, cle: `d:article ${p}`, lien_id: null, mode_ia: null, validations_de_suite: 0, ...plus });

describe('« Pas de BL » retenu', () => {
  test('3.1 et 3.2 « première fois » sans habitude, « proposé » ensuite ; une proposition ne compte pas', () => {
    const l = lignesBl([E(1), E(2)], [], [], [H(1, 'premiere_fois'), H(2, 'propose', { lien_id: 'x', mode_ia: 'manuel' })]);
    assert.deepEqual(l.map((x) => [x.premiere, x.propose, x.retenable, x.choix]), [[true, false, true, null], [false, true, true, null]]);
  });
  test('3.7 une ligne avec un numéro lu ou choisi n’a ni proposition ni étoile ; une ligne choisie ne propose plus ; sans la migration, rien', () => {
    const h = [H(1, 'propose'), H(2, 'propose'), H(3, null, { lien_id: 'x', mode_ia: 'manuel' })];
    const l = lignesBl([E(1, { bon_lu: '12', numero: '12' }), E(2, { choix: 'bl', numero: '13' }), E(3, { choix: 'pas_de_bl', fait: true })], [], [], h);
    assert.deepEqual(l.map((x) => [x.retenable, x.propose, x.premiere]), [[false, false, false], [false, false, false], [true, false, false]]);
    assert.deepEqual(lignesBl([E(1)], [], []).map((x) => [x.retenable, x.propose, x.premiere]), [[false, false, false]]);
  });
  test('3.3 la question « Toujours automatiquement ? » à la troisième validation, sur une ligne en « Pas de BL »', () => {
    const [a, b] = liensDesPasDeBl([H(1, null, { lien_id: 'x', mode_ia: 'manuel', validations_de_suite: '3' }), H(2, 'premiere_fois')]);
    assert.equal(a.mots, MOTS_LIEN_PAS_DE_BL);
    assert.deepEqual([a.endroit, a.choix_id, a.validations_de_suite, b.lien_id, b.choix_id], ['l1', 'pas_de_bl', 3, null, null]);
    assert.equal(doitDemander(a, 'pas_de_bl'), true);
    assert.equal(doitDemander(a, null), false);
    assert.equal(doitDemander({ ...a, validations_de_suite: 2 }, 'pas_de_bl'), false);
    assert.equal(a.mots.question('x', 3), 'Validé 3 fois de suite pour cet article. Toujours automatiquement ?');
    assert.equal(liensDesPasDeBl(null), null);
  });
  test('3.9 les réglages : à l’écran seulement ; les vues ni pour l’assistant ni pour n8n, les tables jamais', () => {
    for (const v of ['v_bl_habitudes_facture', 'v_carnet_pas_de_bl']) assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v) && !LECTURES_ASSISTANT.includes(v), v);
    for (const t of ['carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts']) assert.ok(LECTURES_INTERDITES_N8N.includes(t) && !LECTURES_NAVIGATEUR.includes(t), t);
    for (const f of ['regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl', 'retenir_pas_de_bl', 'habitudes_bl_de_facture']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    for (const a of ['regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl']) assert.ok(ACTIONS_PAR_LA_PORTE[a] === a && ACTIONS_PORTE_SEULEMENT.includes(a), a);
    assert.match(REFUS_PAS_DE_BL.voie_refusee[1], /à l’écran, par une personne/);
  });
});

describe('« Pas de BL » : une base sans 225', () => {
  const absente = () => Object.assign(new Error('Table ou vue inconnue.'), { code: 'relation_inconnue', statut: 404, status: 404 });
  const client = (autres) => ({ client: { lire: async (vue) => {
    if (vue === 'v_bl_habitudes_facture' || vue === 'v_carnet_pas_de_bl') return autres();
    return { lignes: vue === 'v_bl_endroits' ? [E(1)] : vue === 'v_bl_facture' ? [{ facture_id: 'f', cites: 0, recus: 0 }] : [] };
  } }, actions: { appelerActionMetier: async () => ({ ok: true }) } });
  test('la liste « BL » reste, sans proposition ; les Réglages n’affichent rien ; une panne est dite dans les Réglages seulement', async () => {
    const sans = creerDonneesBl(client(async () => { throw absente(); }));
    const r = await sans.lireBons('f');
    assert.deepEqual([r.endroits.length, 'habitudes' in r, await sans.lirePasDeBlRetenus()], [1, false, null]);
    const panne = creerDonneesBl(client(async () => { throw new Error('panne'); }));
    assert.equal((await panne.lireBons('f')).endroits.length, 1);
    await assert.rejects(panne.lirePasDeBlRetenus(), /panne/);
  });
  test('les colonnes lues existent dans la migration', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/225_memoire_pas_de_bl.sql', import.meta.url), 'utf8');
    const vue = (nom) => new RegExp(`create or replace view public\\.${nom} [\\s\\S]*?;\\n`).exec(sql)[0];
    for (const c of COLONNES_BL_HABITUDES) assert.match(vue('v_bl_habitudes_facture'), new RegExp(`\\b${c}\\b`), c);
    for (const c of COLONNES_PAS_DE_BL_RETENUS) assert.match(vue('v_carnet_pas_de_bl'), new RegExp(`\\b${c}\\b`), c);
  });
});
