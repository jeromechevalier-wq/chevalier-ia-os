// « .com » dans un nom de fichier : permis au milieu (une adresse de site), refusé à la fin (un programme Windows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlerFichier } from '../js/modules/crm/fichiers-regles.js';

const controle = (nom, typeMime = '') => controlerFichier({ nom, typeMime, taille: 10 });

test('« Facture exemple.com.pdf » est accepté comme un PDF', () => {
  for (const nom of ['Facture exemple.com.pdf', 'exemple.com.pdf', 'releve.exemple.COM.2026.pdf']) {
    const r = controle(nom, 'application/pdf');
    assert.deepEqual([r.ok, r.extension, r.typeMime], [true, 'pdf', 'application/pdf'], nom);
  }
});

test('« .com » à la toute fin reste refusé, même maquillé', () => {
  for (const nom of ['virus.com', 'facture.pdf.com', 'virus.COM', 'virus.com.', 'virus.com   ', 'virus.com. .', 'virus.com\u200b', 'virus.com\u202e', 'dossier.pdf/virus.com', `${'a'.repeat(200)}.com`]) {
    const r = controle(nom, 'application/pdf');
    assert.equal(r.ok, false, JSON.stringify(nom));
  }
});

test('les autres extensions de programme restent refusées au milieu, « .com » à côté n’ouvre rien', () => {
  for (const nom of ['facture.exe.pdf', 'facture.com.exe.pdf', 'facture.exe.com.pdf', 'facture.js.com.pdf', 'facture.com.bat']) {
    assert.equal(controle(nom).ok, false, nom);
  }
});
