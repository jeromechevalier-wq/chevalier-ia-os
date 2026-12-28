// Le client d'un chantier : la logique pure (brief CL-C) : ce que montre le bloc, ce qui part quand on enregistre la case, les liens, le classement des refus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS_CLIENT, GENRE_DU_TYPE, blocClient, champsDuClient, classerEchecFiche, decisionCase, etatOuverture, lienMail, lienTel, phraseEchec } from '../js/modules/achatscommun/chantier-client-logique.js';
import { creationComplete } from '../js/os/case-fiche/logique.js';

const ligne = { genre: 'organisation', nom: 'Entreprise Essai', telephone: null, email: 'a@essai.example', archivee: false, organisation_id: 'o', contact_personne_id: null, contact_nom: null };
const bloc = (x = {}, plus = {}) => blocClient({ chantier: { client: 'Entreprise Essai' }, lecture: { etat: 'lue', ligne: x === null ? null : { ...ligne, ...x } }, modifiable: true, ...plus });
const stylos = (b) => b.lignes.filter((l) => l.stylo).map((l) => l.cle);

test('CLC-9 les cas du bloc : organisation, personne, contact, archivée, contact parti, panne, lecteur', () => {
  assert.deepEqual(stylos(bloc()), ['client', 'client-tel', 'client-mail', 'contact']);
  assert.equal(bloc({ genre: 'personne' }).lignes.length, 4);
  assert.deepEqual(stylos(bloc({ genre: 'personne' })), ['client', 'client-tel', 'client-mail']);
  assert.deepEqual(stylos(bloc({ archivee: true })), ['client']);
  assert.deepEqual(stylos(bloc({ contact_personne_id: 'p', contact_nom: 'Contact', contact_archive: true })), ['client', 'client-tel', 'client-mail', 'contact']);
  assert.equal(bloc({ contact_personne_id: 'p' }).retirerContact, true);
  assert.equal(bloc(null).relier, true);
  assert.equal(bloc(null, { chantier: { client: null } }).relier, false);
  assert.deepEqual(stylos(bloc({}, { modifiable: false })), []);
  const panne = bloc({}, { lecture: { etat: 'panne', ligne: null }, modifiable: false });
  assert.equal(panne.lignes.length, 1);
  assert.ok(panne.phrase);
});

test('CLC-17 « rien n’a changé » n’envoie rien ; seule une case remplie puis vidée retire', () => {
  const d = (ouverture, etat) => decisionCase(ouverture, { choix: null, creation: null, texte: '', ...etat }, creationComplete).sorte;
  const vide = etatOuverture();
  const main = etatOuverture({ texteDepart: 'Nom à la main' });
  const choisie = etatOuverture({ choix: { cle: 'organisation:o', nom: 'Entreprise Essai' } });
  assert.equal(d(vide, {}), 'rien');
  assert.equal(d(main, { texte: 'Nom à la main' }), 'rien');
  assert.equal(d(choisie, { choix: { cle: 'organisation:o' } }), 'rien');
  assert.equal(d(main, {}), 'retirer');
  assert.equal(d(choisie, {}), 'retirer');
  assert.equal(d(main, { texte: 'autre' }), 'sans_choix');
  assert.equal(d(choisie, { choix: { cle: 'organisation:p' } }), 'choisir');
  assert.equal(d(vide, { creation: { nom: 'X', type: null } }), 'incomplet');
});

test('CLC-12 les champs envoyés au chantier : la clé de la fiche, jamais le texte d’un chantier relié', () => {
  assert.deepEqual(champsDuClient('choisir', { genre: 'personne', id: 'p' }, 'organisation'), { personne_id: 'p' });
  assert.deepEqual(champsDuClient('retirer', null, 'organisation'), { organisation_id: null });
  assert.deepEqual(champsDuClient('retirer', null, null), { client: null });
});

test('CLC-1 les liens : chiffres et « + » seulement, adresse de forme valide seulement', () => {
  assert.equal(lienTel('04 00 00-00.01'), 'tel:0400000001');
  assert.equal(lienTel('à demander'), null);
  assert.equal(lienMail('a@essai.example'), 'mailto:a@essai.example');
  assert.equal(lienMail('a@essai.example?bcc=b@essai.example'), null);
});

test('CLC-14 le classement des refus du répertoire', () => {
  assert.equal(classerEchecFiche({ details: { code: 'doublon_nom', fiche_existante: { genre: 'personne', id: 'p' } } }).sorte, 'doublon');
  assert.equal(classerEchecFiche({ code: 'functions/unavailable' }).sorte, 'inconnu');
  assert.equal(classerEchecFiche({ details: { code: 'email_invalide' } }).sorte, 'refus');
});

test('CLC-3 le genre suit le type comme au serveur ; les actions de l’écran sont une liste fermée', () => {
  const serveur = readFileSync(new URL('../functions/src/base/crmsql-base.js', import.meta.url), 'utf8');
  for (const [type, genre] of Object.entries(GENRE_DU_TYPE)) assert.match(serveur, new RegExp(`${type}: '${genre}'`), type);
  assert.deepEqual([...ACTIONS_CLIENT].sort(), ['choix_avec_qui', 'creer_organisation', 'creer_personne', 'lire_fiche', 'modifier_fiche']);
});

test('CLC-14 sous la saisie : la phrase du serveur, jamais un texte technique', () => {
  assert.equal(phraseEchec({ details: { code: 'email_invalide' }, message: 'Adresse refusée.' }), 'Adresse refusée.');
  assert.equal(phraseEchec({ code: 'functions/permission-denied', message: 'Réservé au propriétaire.' }), 'Réservé au propriétaire.');
  assert.equal(phraseEchec({ details: { code: 'fiche_archivee' }, message: 'Cette fiche est archivée. [400]' }), 'Cette fiche est archivée.');
  for (const e of [{ code: 'functions/internal', message: 'internal' }, new TypeError('Failed to fetch')]) assert.match(phraseEchec(e), /n’a pas marché/);
});

test('lienTel : « +33 (0)6 … » ne compose pas le 0 entre parenthèses après l’indicatif', () => {
  assert.equal(lienTel('+33 (0)6 12 34 56 78'), 'tel:+33612345678');
  assert.equal(lienTel('0033(0)4 92 00 00 00'), 'tel:0033492000000');
  assert.equal(lienTel('(0)6 12 34 56 78'), 'tel:0612345678');
});
