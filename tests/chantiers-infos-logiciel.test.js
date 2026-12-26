// 223 : client, dates et adresse d'un chantier relié suivent le logiciel de chantier. La base fait foi (outils/base/tests/223_chantier_infos_logiciel.sql) ; ici : la porte, le refus,
// la lecture de l'adresse et ce que l'écran grise ou dit. Données inventées, aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reponseErreur, MESSAGE_CHANTIER_INFOS_RELIE } from '../functions/src/base/porte-requetes.js';
import { LECTURES_NAVIGATEUR, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { traduireErreurAchats } from '../functions/src/base/achats-base.js';
import { chantiersPourBase } from '../functions/src/base/tiers-copie.js';
import { creerDonnees, avecStatutEnVigueur, recuDe, VUE_RECUS, VUE_NOMS_RECUS } from '../js/modules/achatscommun/chantiers-donnees.js';
import { vientDeLaBas, mentionAJour, BULLE_VIDE_LOGICIEL } from '../js/modules/achatscommun/chantiers-logique.js';
import { blocClient } from '../js/modules/achatscommun/chantier-client-logique.js';
import { phraseDepuisLe } from '../js/modules/rentabilite/reglages-logique.js';
import { fausseBase, fauxLogiciel, chantierTiers, service } from './_faux-tiers.js';

const range = (t) => t.base.objets.find((o) => o.quoi === 'chantiers').lignes;
const logiciel = () => fauxLogiciel({ chantiers: [chantierTiers('c1', { adresse: ' 9 chemin Inventé ' }), chantierTiers('c2', { adresse: '' }), chantierTiers('c3')] });
test('223-7 l’adresse n’est envoyée à la base que si elle sait la ranger', async () => {
  const avec = service({ base: fausseBase({ adresse: true }), logiciel: logiciel() });
  await avec.s.passage();
  assert.deepEqual(range(avec).map((l) => l.adresse), ['9 chemin Inventé', '', undefined]); // vide là-bas : envoyé ; champ absent : pas envoyé
  const sans = service({ logiciel: logiciel() });
  await sans.s.passage();
  assert.ok(range(sans).every((l) => !('adresse' in l)));
  assert.deepEqual(await chantiersPourBase({ interroger: async () => { throw new Error('aucune question sans adresse'); } }, [{ ref: 'x' }]), [{ ref: 'x' }]);
});

test('223-7 toutes les adresses vides, base sans 223 : aucune clé « adresse » envoyée', async () => {
  const vides = () => fauxLogiciel({ chantiers: [chantierTiers('c1', { adresse: '' }), chantierTiers('c2', { adresse: '' })] });
  const sans = service({ logiciel: vides() });
  await sans.s.passage();
  assert.equal(range(sans).length, 2);
  assert.ok(range(sans).every((l) => !('adresse' in l)));
  const avec = service({ base: fausseBase({ adresse: true }), logiciel: vides() });
  await avec.s.passage();
  assert.deepEqual(range(avec).map((l) => l.adresse), ['', '']);
});

test('223-8 « liste des chantiers lue en entier » est notée dans la copie, et seulement alors', async () => {
  const entiere = service({ logiciel: logiciel() });
  await entiere.s.passage();
  assert.equal(entiere.base.echanges.at(-1).detail.chantiers_lus, true);
  const coupee = service({ logiciel: fauxLogiciel({ panne: (nom) => (nom === 'get-chantiers-list' ? new Response('', { status: 500 }) : null) }) });
  await coupee.s.passage();
  assert.equal(coupee.base.echanges.at(-1).detail.chantiers_lus, undefined);
});

test('223-3 le refus : 409 et la phrase ; les vues ne sont pas pour n8n', () => {
  const brute = () => Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: 'chantier_infos_relie' });
  const r = reponseErreur(brute());
  assert.deepEqual([r.statut, r.corps.message], [409, MESSAGE_CHANTIER_INFOS_RELIE]);
  const e = traduireErreurAchats(brute(), 'modifier_chantier');
  assert.deepEqual([e.statut, e.code, e.message], [409, 'chantier_infos_relie', MESSAGE_CHANTIER_INFOS_RELIE]);
  for (const vue of [VUE_RECUS, 'v_rentabilite_depuis']) assert.ok(LECTURES_NAVIGATEUR.includes(vue) && LECTURES_INTERDITES_N8N.includes(vue), vue);
});

const LIGNE = { chantier_id: 'a', nom: 'Maison', client: 'Client de là-bas', date_debut: '2026-03-02', date_fin: null, adresse: null, a_jour_au: '2026-12-26T01:10:00Z' };

test('223-8 l’écran : ce qui vient de là-bas est marqué et daté ; base sans 223, seul le nom ; sans rien, comme avant', async () => {
  const donnees = (lire) => creerDonnees({ actions: {}, client: { lire: async (vue) => (vue === VUE_RECUS || vue === VUE_NOMS_RECUS ? lire(vue) : { lignes: [] }) } });
  const chantiers = [{ id: 'a', nom: 'Maison' }, { id: 'b', nom: 'Atelier' }];
  const [a, b] = avecStatutEnVigueur(chantiers, await donnees(() => ({ lignes: [LIGNE] })).chargerStatuts());
  assert.deepEqual(['client', 'adresse', 'date_debut', 'date_fin_prevue'].map((c) => vientDeLaBas(a, c)), [true, false, true, true]); // date de fin vide là-bas : reçue quand même ; adresse jamais lue : la nôtre
  assert.equal(a.nom_de_la_bas, true);
  assert.equal(mentionAJour(a), 'Du logiciel de chantier (nom, client et dates) : à jour au 26/12 à 02:10');
  assert.equal(vientDeLaBas(b, 'client') || mentionAJour(b) !== '', false);
  assert.equal(mentionAJour({ ...a, a_jour_au: null }), '');
  const [sans] = avecStatutEnVigueur(chantiers, await donnees((vue) => { if (vue === VUE_RECUS) throw { statut: 404 }; return { lignes: [{ chantier_id: 'a' }] }; }).chargerStatuts());
  assert.deepEqual([sans.nom_de_la_bas, vientDeLaBas(sans, 'client')], [true, false]);
  const [rien] = avecStatutEnVigueur(chantiers, await donnees(() => { throw { statut: 404 }; }).chargerStatuts());
  assert.deepEqual(rien, chantiers[0]);
});

test('223-6 le bloc Client : leur nom, la fiche nommée quand elle diffère ; sans fiche, pas de stylo mais « Relier à une fiche »', () => {
  const chantier = { client: 'Client de là-bas', ...recuDe(LIGNE) };
  const fiche = { genre: 'organisation', nom: 'Fiche Inventée', telephone: null, email: null, archivee: false };
  const reliee = blocClient({ chantier, lecture: { etat: 'lue', ligne: fiche }, modifiable: true });
  assert.deepEqual([reliee.lignes[0].texte, reliee.lignes[0].sous], ['Client de là-bas', 'Organisation · fiche « Fiche Inventée »']);
  const libre = blocClient({ chantier, lecture: { etat: 'lue', ligne: null }, modifiable: true });
  assert.deepEqual([libre.lignes[0].texte, libre.lignes[0].sansStylo, libre.relier], ['Client de là-bas', true, true]);
  assert.equal(blocClient({ chantier: { client: 'X' }, lecture: { etat: 'lue', ligne: fiche }, modifiable: true }).lignes[0].texte, 'Fiche Inventée');
});

test('223-4 miroir : vide là-bas, montré vide et non modifiable ; jamais copié, comme avant', () => {
  const vide = { ...recuDe({ ...LIGNE, client: '', date_debut: null, adresse: '' }) };
  const chantier = { client: null, ...vide };
  assert.deepEqual(['client', 'adresse', 'date_debut', 'date_fin_prevue'].map((c) => vientDeLaBas(chantier, c)), [true, true, true, true]);
  const libre = blocClient({ chantier, lecture: { etat: 'lue', ligne: null }, modifiable: true });
  assert.deepEqual([libre.lignes[0].texte, libre.lignes[0].bulle, libre.lignes[0].stylo, libre.relier], [null, BULLE_VIDE_LOGICIEL, null, true]);
  const fiche = { genre: 'organisation', nom: 'Fiche Inventée', telephone: null, email: null, archivee: false };
  const reliee = blocClient({ chantier, lecture: { etat: 'lue', ligne: fiche }, modifiable: true }).lignes[0];
  assert.deepEqual([reliee.texte, reliee.sous, reliee.bulle], [null, 'Organisation · fiche « Fiche Inventée »', BULLE_VIDE_LOGICIEL]);
  const jamais = blocClient({ chantier: { client: null }, lecture: { etat: 'lue', ligne: null }, modifiable: true });
  assert.deepEqual([jamais.lignes[0].stylo, jamais.relier], ['case', false]);
});

test('223-9 la date de départ du mode : une phrase, rien sans date', () => {
  assert.equal(phraseDepuisLe('relie', '2025-01-01'), 'Mode « Outil tiers : Suivi Chantier » en service depuis le 01/01/2025.');
  assert.equal(phraseDepuisLe('autonome', '2026-01-01'), 'Mode « Autonome » en service depuis le 01/01/2026.');
  assert.equal(phraseDepuisLe('relie', null), '');
});
