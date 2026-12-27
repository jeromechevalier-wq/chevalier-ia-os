// L2-B : la carte « Personnes et taux horaires » (logique) et ce que l'écran envoie au répertoire. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/rentabilite/taux-logique.js';
import { TEXTES_HEURES } from '../js/modules/rentabilite/heures-logique.js';
import { ouvrier } from './e2e/_faux-rentabilite-donnees.js';

const simple = (t) => t.replace(/\s/g, ' ');

test('L2-B3 la ligne d’une personne : le taux, « depuis le » et « avant … jusqu’au » viennent de la vue', () => {
  const r = L.rangeeTaux(ouvrier(2, 'Ouvrier B', 38, { taux_depuis_le: '2026-11-01', taux_avant_ht: '36.00', taux_avant_jusqu_au: '2026-10-31' }));
  assert.deepEqual([simple(r.tauxFr), r.depuis, simple(r.avant)], ['38,00 € de l\'heure', '01/11/2026', '36,00 € jusqu\'au 31/10/2026']);
  const sans = L.rangeeTaux(ouvrier(4, 'Ouvrier D', null));
  assert.deepEqual([sans.taux, sans.tauxFr, sans.depuis, sans.avant], [null, '', '', '']);
});

test('L2-B4 le taux tapé : virgule ou point, plus grand que 0, plus petit que 1 000, au centime', () => {
  assert.deepEqual(['38', '38,5', '38.25', '38,', '38.'].map(L.lireTaux), [38, 38.5, 38.25, 38, 38]);
  for (const v of ['', '0', '-1', '1000', '38,255', 'abc']) assert.equal(L.lireTaux(v), null, v);
});

test('L2-B25 la liste fermée des actions envoyées au répertoire ; le type vient de la réponse ; introuvable : rien n’est créé', async () => {
  assert.deepEqual([...L.ACTIONS_REPERTOIRE], ['choix_avec_qui', 'creer_personne', 'lire_fiche', 'poser_etiquettes']);
  const appels = [];
  const appeler = async (d) => { appels.push(d); return d.action === 'choix_avec_qui' ? { etiquettes: [{ id: 'et-1', code: 'fournisseur' }, { id: 'et-2', code: 'salarie' }] } : { ok: true }; };
  await assert.rejects(() => L.appelerRepertoire({ action: 'modifier_fiche' }, appeler), /refusée/);
  assert.equal(appels.length, 0);
  await L.creerSalarie('  Ouvrier E ', { appeler });
  await L.creerSalarie('Ouvrier E', { confirmer: true, appeler });
  assert.deepEqual(appels.filter((a) => a.action === 'creer_personne'), [{ action: 'creer_personne', nom: 'Ouvrier E', etiquettes: ['et-2'] }, { action: 'creer_personne', nom: 'Ouvrier E', etiquettes: ['et-2'], confirmer_doublon: true }]);
  const sansType = [];
  await assert.rejects(() => L.creerSalarie('X', { appeler: async (d) => { sansType.push(d.action); return { etiquettes: [] }; } }), { message: L.TEXTES_TAUX.typeIntrouvable });
  assert.deepEqual(sansType, ['choix_avec_qui']);
  assert.equal(L.estDoublon({ code: 'functions/already-exists' }), true);
  assert.equal(L.estDoublon({ code: 'functions/internal' }), false);
});

test('L2-B26 la case cherche parmi les personnes seulement (une organisation ne peut pas être salariée)', async () => {
  const appels = [];
  const reponse = { fournisseurs: [{ id: 'f1', nom: 'F' }], organisations: [{ id: 'o1', nom: 'O' }], personnes: [{ id: 'p1', nom: 'P' }], etiquettes: [{ id: 'et-2', code: 'salarie' }], plus: { organisations: true, personnes: false } };
  const d = L.donneesSalaries(async (x) => { appels.push(x); return x.action === 'lire_fiche' ? { fiche: { genre: x.genre, id: x.id } } : reponse; });
  const r = await d.choisir('  pa ', null);
  assert.deepEqual(r, { personnes: reponse.personnes, etiquettes: reponse.etiquettes, plus: { personnes: false } });
  await d.choisir('', 'salarie');
  assert.deepEqual(appels, [{ action: 'choix_avec_qui', texte: 'pa' }, { action: 'choix_avec_qui', etiquette_code: 'salarie' }]);
  assert.equal(d.etiquetteSalarie(), 'et-2');
  assert.equal((await d.lireFiche('personne', 'p1')).fiche.id, 'p1');
  await assert.rejects(() => d.lireFiche('organisation', 'o1'), (e) => e.messageCase === L.TEXTES_TAUX.organisation);
});

test('L2-B27 la fiche choisie reçoit le type « salarié » : aucune fiche n’est créée ; type introuvable : rien ne part', async () => {
  const appels = [];
  await L.poserSalarie('p1', 'et-2', async (x) => { appels.push(x); return { ok: true }; });
  assert.deepEqual(appels, [{ action: 'poser_etiquettes', genre: 'personne', id: 'p1', etiquettes: ['et-2'] }]);
  await assert.rejects(() => L.poserSalarie('p1', '', async (x) => { appels.push(x); }), { message: L.TEXTES_TAUX.typeIntrouvable });
  assert.equal(appels.length, 1);
});

/** Faux répertoire : la fiche choisie, et les salariés que la recherche rend. */
function repertoireAvec(fiche, salaries = []) {
  const appels = [];
  const appeler = async (d) => {
    appels.push(d);
    if (d.action === 'lire_fiche') return { fiche };
    if (d.action === 'choix_avec_qui') return { personnes: salaries, etiquettes: [] };
    return { ok: true };
  };
  return { appels, appeler, ecritures: () => appels.filter((a) => !['lire_fiche', 'choix_avec_qui'].includes(a.action)) };
}
const CLIENT = { genre: 'personne', id: 'p1', nom: 'Camille Exemple', email: 'camille@exemple.test', telephone: '0600000000', adresse: '1 rue Exemple', code_postal: '75001', ville: 'Paris', note: 'n', type: { code: 'client_particulier' } };

test('L2-B28 une fiche d’un autre type n’est jamais changée : une deuxième fiche « salarié » reprend le nom et les coordonnées', async () => {
  const r = repertoireAvec(CLIENT);
  assert.equal(await L.ajouterFicheChoisie('p1', 'et-2', r.appeler), 'doublee');
  assert.deepEqual(r.ecritures(), [{ action: 'creer_personne', nom: 'Camille Exemple', email: 'camille@exemple.test', telephone: '0600000000', adresse: '1 rue Exemple', code_postal: '75001', ville: 'Paris', etiquettes: ['et-2'], confirmer_doublon: true }]);
  const nue = repertoireAvec({ genre: 'personne', id: 'p1', nom: 'Sans Coordonnées', email: null, telephone: '', type: { code: 'client_particulier' } });
  await L.ajouterFicheChoisie('p1', 'et-2', nue.appeler);
  assert.deepEqual(nue.ecritures(), [{ action: 'creer_personne', nom: 'Sans Coordonnées', etiquettes: ['et-2'], confirmer_doublon: true }]);
});

test('L2-B29 une fiche salariée de ce nom existe déjà (accents, casse, tirets ignorés) : pas de troisième fiche', async () => {
  const r = repertoireAvec({ ...CLIENT, nom: 'Jean-Noël Exemple' }, [{ id: 'p9', nom: 'jean noel EXEMPLE' }]);
  assert.equal(await L.ajouterFicheChoisie('p1', 'et-2', r.appeler), 'deja');
  assert.deepEqual(r.ecritures(), []);
  assert.deepEqual(r.appels.find((a) => a.action === 'choix_avec_qui'), { action: 'choix_avec_qui', texte: 'Jean-Noël Exemple', etiquette_code: 'salarie', limite: 100 });
  const autre = repertoireAvec(CLIENT, [{ id: 'p9', nom: 'Camille Exemple Fils' }]);
  assert.equal(await L.ajouterFicheChoisie('p1', 'et-2', autre.appeler), 'doublee');
});

test('L2-B30 fiche sans type : elle reçoit « salarié » ; fiche déjà salariée : reprise telle quelle ; type introuvable : rien ne part', async () => {
  const sans = repertoireAvec({ genre: 'personne', id: 'p1', nom: 'X', type: null });
  assert.equal(await L.ajouterFicheChoisie('p1', 'et-2', sans.appeler), 'typee');
  assert.deepEqual(sans.ecritures(), [{ action: 'poser_etiquettes', genre: 'personne', id: 'p1', etiquettes: ['et-2'] }]);
  const deja = repertoireAvec({ genre: 'personne', id: 'p1', nom: 'X', type: { code: 'salarie' } });
  assert.equal(await L.ajouterFicheChoisie('p1', 'et-2', deja.appeler), 'deja');
  assert.deepEqual(deja.ecritures(), []);
  const rien = repertoireAvec(CLIENT);
  await assert.rejects(() => L.ajouterFicheChoisie('p1', '', rien.appeler), { message: L.TEXTES_TAUX.typeIntrouvable });
  assert.deepEqual(rien.appels, []);
});

test('L2-B20 et B23 la phrase « pas encore comptée » a disparu ; aucun nom de logiciel ou d’outil dans les sources et les textes du module', () => {
  const dossier = new URL('../js/modules/rentabilite/', import.meta.url);
  for (const f of readdirSync(dossier).filter((n) => n.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(f, dossier), 'utf8'), /suivi ?chantier(?!s)\.com|batappli|obat\b|\bebp\b/i, f);
  for (const f of readdirSync(dossier).filter((n) => n.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(f, dossier), 'utf8'), /œuvre n\\?['’]est pas encore comptée/, f);
  assert.doesNotMatch([...Object.values(L.TEXTES_TAUX), ...Object.values(TEXTES_HEURES)].join('\n'), /suivi ?chantier|\bCRM\b|Supabase|n8n/i);
});
