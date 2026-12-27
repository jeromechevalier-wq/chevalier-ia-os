// « Factures citées dans ce message » (22/12/2026) : la liste sans doublon, le nom du fichier, et la lecture groupée des chemins. Données inventées, aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facturesCitees, libelleFacture, nomFichier } from '../js/modules/achatscommun/factures-citees.js';
import { creerGestesNegociation, lireFichiersFactures, DOSSIER_FACTURES, SECONDES_LIEN_FACTURE, PAQUET_FICHIERS } from '../js/modules/achatscommun/negociation-fournisseur-gestes.js';
import { DOSSIER_PDF, SECONDES_LIEN_PDF } from '../js/modules/achatsfactures/donnees-examiner.js';

test('4A-4 une facture citée deux fois : une seule ligne ; tri par date puis par numéro ; sans date à la fin ; vides ignorés', () => {
  const l = facturesCitees([
    { factureId: 'f3', numero: 'FA-10', date: '2026-09-18' }, null, undefined, { factureId: null, numero: ' ', date: '2026-01-01' },
    { factureId: 'f1', numero: 'FA-1', date: '2026-04-20' }, { factureId: 'f4', numero: 'FA-9', date: '2026-09-18T00:00:00Z' },
    { factureId: 'f1', numero: 'FA-1', date: '2026-04-20' }, { factureId: 'f5', numero: null, date: null },
  ]);
  assert.deepEqual(l.map((f) => f.factureId), ['f1', 'f4', 'f3', 'f5']);
  assert.deepEqual(facturesCitees([]), []);
  assert.deepEqual(facturesCitees(null), []);
});

test('4A-4 bis deux factures au même numéro mais d’identifiants différents restent deux lignes ; une facture non retrouvée (sans identifiant) reste, une seule fois', () => {
  assert.equal(facturesCitees([{ factureId: 'a', numero: '12', date: '2026-01-02' }, { factureId: 'b', numero: '12', date: '2026-01-02' }]).length, 2);
  assert.deepEqual(facturesCitees([{ numero: '12', date: '2026-01-02' }, { factureId: null, numero: '12', date: '2026-01-02' }]), [{ factureId: null, numero: '12', date: '2026-01-02' }]);
  // la date manquante d'une source est complétée par l'autre
  assert.deepEqual(facturesCitees([{ factureId: 'a', numero: '12', date: null }, { factureId: 'a', numero: '12', date: '2026-01-02' }]), [{ factureId: 'a', numero: '12', date: '2026-01-02' }]);
});

test('4A-7 le nom du fichier : AAAA-MM-JJ-<numéro>.pdf, numéro nettoyé ; le libellé : « <numéro> du JJ/MM/AA »', () => {
  assert.equal(nomFichier({ numero: 'FA-2026-0488', date: '2026-04-20' }), '2026-04-20-FA-2026-0488.pdf');
  assert.equal(nomFichier({ numero: 'FA 2026/04\\88:*?"<>|', date: '2026-04-20' }), '2026-04-20-FA-2026-04-88.pdf');
  assert.equal(nomFichier({ numero: '../..', date: '2026-04-20' }), '2026-04-20-sans-numero.pdf');
  assert.equal(nomFichier({ numero: null, date: null }), 'sans-numéro.pdf');
  // Une facture rangée en image garde son extension : celle du chemin d'abord, sinon celle du type, sinon « pdf ».
  const f = { numero: 'FA-2026-0488', date: '2026-04-20' };
  for (const [fichier, fin] of [[{ chemin: 'essai/a.JPG' }, 'jpg'], [{ chemin: 'essai/a.png', type: 'application/octet-stream' }, 'png'], [{ chemin: 'essai/sans-extension', type: 'image/jpeg' }, 'jpg'],
    [{ chemin: 'essai/a.v2', type: 'image/png; charset=binary' }, 'png'], [{ chemin: 'essai/a.pdf', type: '' }, 'pdf'], [{ chemin: 'essai/a.exe' }, 'pdf'], [{ chemin: null, type: null }, 'pdf']]) {
    assert.equal(nomFichier(f, fichier), `2026-04-20-FA-2026-0488.${fin}`, JSON.stringify(fichier));
  }
  assert.equal(libelleFacture({ numero: 'FA-2026-0488', date: '2026-04-20' }), 'FA-2026-0488 du 20/04/26');
  assert.equal(libelleFacture({ numero: null, date: null }), 'sans numéro');
});

test('4A-8 les chemins : UNE lecture groupée (identifiant et chemin seulement), sans doublon ; aucune facture : aucune lecture ; une panne LÈVE (jamais « pas de fichier »)', async () => {
  const lectures = [];
  const client = { lire: async (...a) => { lectures.push(a); return { lignes: [{ id: 'a', fichier_path: 'x/a.pdf' }, { id: 'b', fichier_path: null }], tronque: false }; } };
  const m = await lireFichiersFactures(['a', 'b', 'a', null, 'c'], client);
  assert.deepEqual([...m], [['a', 'x/a.pdf'], ['b', null]]);
  assert.deepEqual(lectures, [['factures', { colonnes: ['id', 'fichier_path'], filtres: [['id', 'in', ['a', 'b', 'c']]], tri: ['id'] }]]);
  assert.equal((await lireFichiersFactures([], client)).size, 0);
  assert.equal(lectures.length, 1);
  await assert.rejects(lireFichiersFactures(['a'], { lire: async () => { throw new Error('panne'); } }), /panne/);
  await assert.rejects(lireFichiersFactures(['a'], { lire: async () => ({ lignes: [], tronque: true }) }), /incomplète/);
  await lireFichiersFactures(Array.from({ length: PAQUET_FICHIERS + 1 }, (_, i) => `f${i}`), client);
  assert.equal(lectures.length, 3); // au-delà d'un paquet, l'adresse de la requête reste courte
});

test('4A-7 bis le fichier est demandé dans le même dossier et pour la même durée que la page d’une facture', async () => {
  assert.equal(DOSSIER_FACTURES, DOSSIER_PDF);
  assert.equal(SECONDES_LIEN_FACTURE, SECONDES_LIEN_PDF);
  const appels = [];
  const g = creerGestesNegociation({ client: { lireFichier: async (...a) => { appels.push(a); return 'contenu'; } } });
  assert.equal(await g.lireFichierFacture('x/a.pdf'), 'contenu');
  assert.deepEqual(appels, [['factures', 'x/a.pdf', 600]]);
});

test('« voir » une facture : une adresse signée (rien n’est lu ni enregistré), même dossier et même durée', async () => {
  const appels = [];
  const g = creerGestesNegociation({ client: { lienPdf: async (...x) => { appels.push(x); return 'https://base.test/x'; } } });
  assert.equal(await g.lienFichierFacture('x/a.pdf'), 'https://base.test/x');
  assert.deepEqual(appels, [['factures', 'x/a.pdf', 600]]);
});
