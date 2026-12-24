// Courrier, PR 8 (03/12/2026) : les lectures passent par les VUES (jamais une table), les écritures par la porte ; le code du module ne contient ni innerHTML, ni adresse écrite, ni prénom.
// Faux client, aucune base réelle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { creerDonnees, COLONNES_LISTE, VUE_PIECES } from '../js/modules/courrier/donnees.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const dossier = `${racine}js/modules/courrier/`;
const sources = readdirSync(dossier).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(dossier + f, 'utf8')]);

function faux({ echecRangement = false, sansMotif = false } = {}) {
  const appels = [];
  return {
    appels,
    async lire(table, o) {
      appels.push({ type: 'lire', table, o });
      if (echecRangement && o.colonnes.includes('rangement_erreur')) throw Object.assign(new Error('colonne absente'), { statut: 400, code: 'refus' });
      if (sansMotif && o.colonnes.includes('tri_motif')) throw Object.assign(new Error('colonne absente'), { statut: 400, code: 'refus' });
      if (table === 'v_courrier_compteurs') return { lignes: [{ a_valider: 7, ranges: 3, tous: 10 }] };
      if (table === 'v_courrier_etiquettes') return { lignes: [{ code: 'facture', nom_affiche: 'Facture', module_cible: 'achats', rang: 1 }] };
      if (table === 'v_courrier_bandeau') throw new Error('vue absente');
      return { lignes: [{ piece_id: 'p1', courriel_id: 'm1', rang: 1, nom_fichier: 'a.pdf', type_mime: 'application/pdf', taille_octets: 10, fichier_path: 'courrier/m1/p1', recu_le: '2026-12-01T08:00:00Z', tri_id: null }], tronque: false };
    },
    async action(nom, corps) { appels.push({ type: 'action', nom, corps }); return { ok: true }; },
    async lienPdf(d, c) { appels.push({ type: 'lien', d, c }); return 'adresse-signee'; },
  };
}

test('8.1 les lectures passent seulement par les vues v_courrier*, colonnes nommées et tri donné ; la liste ne lit jamais le corps des e-mails', async () => {
  const c = faux(); const d = creerDonnees({ client: c });
  await d.lirePieces([]); await d.lireCompteurs(); await d.lireEtiquettes();
  for (const a of c.appels.filter((x) => x.type === 'lire')) { assert.match(a.table, /^v_courrier/); assert.ok(a.o.colonnes.length > 0); assert.ok(a.o.tri.length > 0); }
  assert.ok(!COLONNES_LISTE.includes('corps_texte'));
  assert.equal(await d.compterAValider(), 7);
});

test('8.4 colonnes de rangement inconnues (400) : relecture sans elles ; toute autre panne reste une panne ; une boîte illisible lève (l’écran le dit)', async () => {
  const c = faux({ echecRangement: true }); const d = creerDonnees({ client: c });
  const r = await d.lirePieces([]);
  assert.equal(r.pieces.length, 1);
  assert.equal(c.appels.filter((x) => x.table === VUE_PIECES).length, 2);
  await assert.rejects(d.lireBoites());
  const panne = { async lire() { throw Object.assign(new Error('Connexion impossible'), { code: 'reseau' }); } };
  await assert.rejects(creerDonnees({ client: panne }).lirePieces([]), /Connexion impossible/);
});

test('8.8 les écritures passent par la porte : tri (avec le tri vu s’il existe), réessai, seconde action ; le lien signé est celui du dossier « courrier »', async () => {
  const c = faux(); const d = creerDonnees({ client: c });
  await d.trierPiece('p1', 'facture');
  await d.trierPiece('p2', 'facture', 'tri-x');
  await d.reessayerRangement('tri-y');
  await d.lancerAction('achats_lancer_lecture_courrier', { fiche_id: 'f1' });
  assert.deepEqual(c.appels.filter((x) => x.type === 'action').map((x) => [x.nom, x.corps]), [
    ['courrier_trier', { piece_id: 'p1', etiquette: 'facture' }], ['courrier_trier', { piece_id: 'p2', etiquette: 'facture', tri_vu: 'tri-x' }],
    ['courrier_reessayer_rangement', { tri_id: 'tri-y' }], ['achats_lancer_lecture_courrier', { fiche_id: 'f1' }]]);
  assert.equal(await d.lienPiece('courrier/m1/p1'), 'adresse-signee');
  assert.deepEqual(c.appels.at(-1), { type: 'lien', d: 'courrier', c: 'm1/p1' });
  assert.throws(() => d.lienPiece('factures/x.pdf'), /refusé/);
});

test('8.21 le module n’écrit jamais de HTML, n’évalue rien, ne pose pas de lien depuis un texte reçu, ne contient aucun prénom ni mot interdit', () => {
  for (const [f, s] of sources) {
    assert.doesNotMatch(s, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f);
    assert.doesNotMatch(s, /\bscore de confiance\b|pré-étiquette/i, f);
    assert.doesNotMatch(s, /https?:\/\/(?!www\.w3\.org)/, `${f} : aucune adresse web écrite`);
  }
});

test('8.1 le serveur n’est pas touché : « clients » n’est jamais écrit dans functions/src/index.js (leçon de la PR 3)', () => {
  assert.doesNotMatch(readFileSync(`${racine}functions/src/index.js`, 'utf8'), /clients/);
});

test('M.2/M.3 la clé « motif » ne part que s’il y a une phrase', async () => {
  const c = faux(); const d = creerDonnees({ client: c });
  await d.trierPiece('p1', 'sans_suite', null, 'Relevé de compte');
  await d.trierPiece('p1', 'sans_suite', 'tri-x', null);
  await d.trierPiece('p1', 'sans_suite', null, '');
  assert.deepEqual(c.appels.map((x) => x.corps), [{ piece_id: 'p1', etiquette: 'sans_suite', motif: 'Relevé de compte' }, { piece_id: 'p1', etiquette: 'sans_suite', tri_vu: 'tri-x' }, { piece_id: 'p1', etiquette: 'sans_suite' }]);
});

test('M.8 pièce ouverte : lue avec le motif ; base sans 188 (400) ou sans rangements : la lecture d’avant, motif impossible ; une panne reste une panne ; la liste ne le lit pas', async () => {
  const lectures = (c) => c.appels.filter((x) => x.table === VUE_PIECES).map((x) => [x.o.colonnes.includes('tri_motif'), x.o.colonnes.includes('rangement_erreur')]);
  const avec = faux();
  assert.equal((await creerDonnees({ client: avec }).lirePiece('p1', [])).motifPossible, true);
  assert.deepEqual(lectures(avec), [[true, true]]);
  const sans = faux({ sansMotif: true });
  const p = await creerDonnees({ client: sans }).lirePiece('p1', []);
  assert.deepEqual([p.id, p.motifPossible, p.triMotif], ['p1', false, null]);
  assert.deepEqual(lectures(sans), [[true, true], [false, true]]);
  const vieille = faux({ sansMotif: true, echecRangement: true });
  assert.equal((await creerDonnees({ client: vieille }).lirePiece('p1', [])).motifPossible, false);
  assert.deepEqual(lectures(vieille), [[true, true], [false, true], [false, false]]);
  let n = 0;
  await assert.rejects(creerDonnees({ client: { async lire() { n += 1; throw Object.assign(new Error('panne'), { statut: 500 }); } } }).lirePiece('p1', []), /panne/);
  assert.equal(n, 1);
  const liste = faux(); await creerDonnees({ client: liste }).lirePieces([]);
  assert.deepEqual(lectures(liste), [[false, true]]);
});
