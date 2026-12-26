// Plusieurs factures et photos (spec saisie-factures, 25/12/2026) : ce qui se prouve sans navigateur. La lecture HEIC est prouvée dans le navigateur (tests/e2e, DEP-4 et DEP-5). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pdfDesPhotos, lireJpeg, genreDePhoto, ordreNaturel } from '../js/modules/achatsfactures/photos-factures.js';
import { pdfDePhoto } from '../functions/src/base/lecture-factures/photo-en-pdf.js';
import { envoyerEnSerie, classerRefus, ErreurUpload } from '../js/modules/achatsfactures/upload.js';
import { messageAjouts } from '../js/modules/achatsfactures/ajout-messages.js';

/** Un JPEG minimal (en-têtes seulement) de 8 × 12 points, sens de prise de vue 6. */
const JPEG = Uint8Array.from([0xff, 0xd8,
  0xff, 0xe1, 0, 34, ...Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0', 'latin1'),
  0xff, 0xc0, 0, 17, 8, 0, 12, 0, 8, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);

test('PH-1 une page : les mêmes octets que le PDF fabriqué par le serveur (rotation comprise)', () => {
  const j = lireJpeg(JPEG);
  assert.deepEqual(j, { largeur: 8, hauteur: 12, couleurs: 3, rotation: 90 });
  const ecran = pdfDesPhotos([{ jpeg: JPEG, ...j }]);
  assert.deepEqual(Buffer.from(ecran), Buffer.from(pdfDePhoto(Buffer.from(JPEG))));
});

test('PH-2 plusieurs pages : /Count, table des positions juste, aucune date', () => {
  const page = { jpeg: JPEG, ...lireJpeg(JPEG) };
  const pdf = Buffer.from(pdfDesPhotos([page, page, page])).toString('latin1');
  assert.ok(pdf.includes('/Kids [3 0 R 6 0 R 9 0 R] /Count 3'));
  const table = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  const positions = pdf.slice(table).match(/^\d{10} 00000 n $/gm).map((l) => Number(l.slice(0, 10)));
  positions.forEach((p, i) => assert.ok(pdf.slice(p).startsWith(`${i + 1} 0 obj`), `objet ${i + 1}`));
  assert.ok(!/CreationDate|ModDate|\/ID/.test(pdf));
});

test('PH-3 reconnaissance par le contenu : JPG, PNG, HEIC ; AVIF et le reste refusés', () => {
  const ftyp = (majeure, ...autres) => Uint8Array.from([0, 0, 0, 16 + 4 * autres.length, ...Buffer.from(`ftyp${majeure}\0\0\0\0${autres.join('')}`, 'latin1')]);
  assert.equal(genreDePhoto(JPEG), 'jpeg');
  assert.equal(genreDePhoto(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0])), 'png');
  assert.equal(genreDePhoto(ftyp('heic', 'mif1')), 'heic');
  assert.equal(genreDePhoto(ftyp('mif1', 'heic')), 'heic');
  assert.equal(genreDePhoto(ftyp('avif', 'mif1')), null);
  assert.equal(genreDePhoto(Uint8Array.from(Buffer.from('%PDF-1.4 bonjour'))), null);
});

test('PH-4 les pages suivent l’ordre naturel des noms : IMG_9 avant IMG_10', () => {
  assert.deepEqual(['IMG_10.heic', 'IMG_9.heic'].sort(ordreNaturel), ['IMG_9.heic', 'IMG_10.heic']);
});

const passer = async (reponses, options = {}) => {
  const etats = {};
  let n = 0;
  await envoyerEnSerie(['a', 'b', 'c'], { envoyer: async () => { const r = reponses[n]; n += 1; if (r instanceof Error) throw r; return r ?? { factureId: 'x' }; }, noter: (u, e) => { etats[u] = e; }, ...options });
  return { etats, envois: n };
};

test('PH-5 un refus n’arrête pas les autres ; session, plafond et « pas branché » arrêtent la série', async () => {
  const doublon = await passer([new ErreurUpload('Déjà.', 'doublon', { factureId: 'f1' })]);
  assert.equal(doublon.envois, 3);
  assert.deepEqual([doublon.etats.a.ton, doublon.etats.a.factureId, doublon.etats.a.reessayable], ['orange', 'f1', false]);
  for (const [code, reessayable] of [['session', true], ['trop_d_ajouts', false], ['non_configure', false]]) {
    const r = await passer([new ErreurUpload('Phrase du serveur.', code)]);
    assert.equal(r.envois, 1, code);
    assert.equal(r.etats.c.texte, 'Pas envoyée : Phrase du serveur.');
    assert.equal(r.etats.c.reessayable, reessayable, code);
  }
  assert.equal(classerRefus(new ErreurUpload('x', 'reseau')).reessayable, true);
  assert.equal(classerRefus(new ErreurUpload('x', 'trop_gros')).ton, 'gris');
  assert.equal(classerRefus(new ErreurUpload('x', 'pas_un_pdf')).ton, 'rouge');
});

test('PH-6 arrêt demandé : les suivants sont « Pas envoyée » et réessayables', async () => {
  let n = 0;
  const r = await passer([], { arretDemande: () => { n += 1; return n > 1; } });
  assert.equal(r.envois, 1);
  assert.deepEqual([r.etats.b.texte, r.etats.b.reessayable, r.etats.c.texte], ['Pas envoyée', true, 'Pas envoyée']);
});

test('PH-7 messages de fin au pluriel', () => {
  const l = (resultat, test_ = null) => ({ resultat: { lectureReussie: true, ...resultat }, test: test_ });
  assert.equal(messageAjouts([l({}), l({}), l({})]), '3 factures ajoutées : elles sont dans « Factures en cours ».');
  assert.equal(messageAjouts([l({ lectureEnAttente: true }), l({ lectureEnAttente: true })], { allume: true }), '2 factures ajoutées : elles sont dans la liste des factures, leur lecture arrive dans quelques minutes.');
  assert.equal(messageAjouts([l({ lectureReussie: false }, false), l({ dejaConnue: true })]), '1 facture ajoutée : elle est dans « Factures en cours ». Lecture automatique à compléter : 1. Pas marquées test (cette base ne sait pas encore le faire) : 1. Déjà connues, lecture mise à jour : 1.');
});
