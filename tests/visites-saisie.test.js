// Module « Visites », saisie sur téléphone et tablette : logique pure, dictée, hébergement et icône. Données inventées. Chaque nom commence par « VS ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estCoupure, cleContexte, idDeCle, instantane, routeSaisie, dimensionsReduites, aContinuer, demandeEnvoi, estPasParti, compteRendu, COTE_PHOTO_MAX } from '../js/modules/visites/saisie-logique.js';
import { texteEntendu, ajouterDicte, messageDictee } from '../js/os/dictee.js';
import { SQL_VISITES } from '../functions/src/base/visites-base.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('VS-1 les routes de la saisie, et elles seules', () => {
  assert.deepEqual(routeSaisie(['saisie']), { ecran: 'accueil' });
  assert.deepEqual(routeSaisie(['saisie', 'client']), { ecran: 'client' });
  assert.deepEqual(routeSaisie(['saisie', 'demande', 'personne', uid(1)]), { ecran: 'demande', genre: 'personne', id: uid(1) });
  assert.deepEqual(routeSaisie(['saisie', 'visite', uid(2)]), { ecran: 'visite', visiteId: uid(2) });
  for (const s of [['liste'], ['visite', uid(2)], ['saisie', 'autre'], ['saisie', 'visite', 'x'], ['saisie', 'demande', 'chien', uid(1)]]) assert.equal(routeSaisie(s), null, s.join('/'));
});

test('VS-2 une photo est réduite dans l’appareil, jamais agrandie', () => {
  assert.deepEqual(dimensionsReduites(4032, 3024), { largeur: COTE_PHOTO_MAX, hauteur: 1500 });
  assert.deepEqual(dimensionsReduites(3024, 4032), { largeur: 1500, hauteur: COTE_PHOTO_MAX });
  assert.deepEqual(dimensionsReduites(800, 600), { largeur: 800, hauteur: 600 });
});

test('VS-3 « À continuer » : mes visites du jour, et tout ce qui n’est pas parti', () => {
  const visites = [
    { visite_id: uid(1), jour: '2026-12-27', faite_par: 'moi@exemple.test', client_nom: 'Société Exemple', numero: 2, nb_photos: 5, nb_textes: 1, nb_localisations: 0 },
    { visite_id: uid(2), jour: '2026-12-27', faite_par: 'autre@exemple.test', client_nom: 'Autre', numero: 1, nb_photos: 1, nb_textes: 0 },
    { visite_id: uid(3), jour: '2026-12-26', faite_par: 'moi@exemple.test', client_nom: 'Hier', numero: 1, nb_photos: 1, nb_textes: 0 },
  ];
  const contextes = [
    { visite_id: uid(4), jour: '2026-12-20', client_nom: 'Jamais partie', numero: 1, texte: '' },
    { visite_id: uid(5), jour: '2026-12-27', client_nom: 'Rien du tout', numero: 1, texte: '' },
  ];
  const lignes = aContinuer({ visites, contextes, attente: [{ visite_id: uid(4) }], email: 'Moi@exemple.test', jour: '2026-12-27' });
  assert.deepEqual(lignes.map((l) => [l.visite_id, l.pasParti]), [[uid(1), false], [uid(4), true]]);
});

test('VS-4 chaque envoi porte le client et la demande : le premier arrivé crée la visite', () => {
  const contexte = { visite_id: uid(1), client_genre: 'personne', client_id: uid(2), demande_id: uid(3), adresse: '1 rue du Test' };
  assert.deepEqual(demandeEnvoi(contexte, { element_id: uid(4), genre: 'texte', texte: 'Mur humide' }), {
    action: 'envoyer', visite_id: uid(1), element_id: uid(4), genre: 'texte', client_genre: 'personne', client_id: uid(2), demande_id: uid(3), adresse: '1 rue du Test', texte: 'Mur humide',
  });
  assert.equal('adresse' in demandeEnvoi({ ...contexte, adresse: null }, { element_id: uid(4), genre: 'localisation', latitude: 1, longitude: 2 }), false);
});

test('VS-5 réseau coupé = « pas parti » ; refus du serveur = sa phrase', () => {
  assert.equal(estPasParti(new Error('internal')), true);
  assert.equal(estPasParti({ details: { code: 'base' } }), true);
  assert.equal(estPasParti({ details: { code: 'photo_refusee' } }), false);
});

test('VS-6 le compte rendu : ce qui est rangé, puis ce qui attend, sans doublon', () => {
  const l = compteRendu([{ element_id: 'a', genre: 'texte', texte: 'un' }], [{ element_id: 'a', genre: 'texte', texte: 'un' }, { element_id: 'b', genre: 'texte', texte: 'deux' }]);
  assert.deepEqual(l.map((e) => [e.element_id, e.attend === true]), [['a', false], ['b', true]]);
});

const res = (...textes) => textes.map((t) => [{ transcript: t }]);

test('VS-7 dictée : les morceaux se suivent, les répétitions d’Android ne se doublent pas', () => {
  assert.equal(texteEntendu(res('le mur est humide', ' prévoir un traitement')), 'le mur est humide prévoir un traitement');
  assert.equal(texteEntendu(res('le mur', 'le mur est', 'le mur est humide')), 'le mur est humide');
  assert.equal(ajouterDicte('Cuisine.', 'le mur est humide'), 'Cuisine. le mur est humide');
  assert.equal(ajouterDicte('', 'bonjour'), 'Bonjour');
  assert.equal(ajouterDicte('Cuisine.', ''), 'Cuisine.');
});

test('VS-8 dictée : un message clair pour chaque échec', () => {
  assert.equal(messageDictee('not-allowed'), 'Le micro est bloqué : autorise-le dans les réglages.');
  assert.equal(messageDictee('no-speech'), 'Je n’ai pas compris : redis-le, ou tape ton texte.');
  assert.match(messageDictee('service-not-allowed', { iconeIphone: true }), /Safari/);
  assert.match(messageDictee('absente'), /tape ton texte/);
});

const politique = (f) => JSON.parse(lire(f)).hosting.headers.find((h) => h.source === '**').headers.find((h) => h.key === 'Permissions-Policy').value;

test('VS-9 micro et position ouverts à notre seule page, là où Visites existe ; jamais la caméra, jamais la plateforme', () => {
  for (const f of ['firebase.json', 'firebase.serveur-test.json']) {
    assert.match(politique(f), /microphone=\(self\)/, f);
    assert.match(politique(f), /geolocation=\(self\)/, f);
    assert.match(politique(f), /camera=\(\)/, f);
  }
  assert.match(politique('firebase.plateforme.json'), /microphone=\(\)/);
  assert.match(politique('firebase.plateforme.json'), /geolocation=\(\)/);
});

test('VS-10 l’icône de l’écran d’accueil ouvre la saisie ; celle de l’appli ne change pas', () => {
  const m = JSON.parse(lire('manifest-visites.webmanifest'));
  assert.equal(m.start_url, './#/visites/saisie');
  assert.equal(m.name, 'Visites');
  assert.equal(JSON.parse(lire('manifest.webmanifest')).start_url, './#/crm/accueil');
});

test('VS-11 la liste des clients rend la ville', () => {
  assert.match(SQL_VISITES.lister_clients, /^select genre, id, nom, ville from /);
  assert.equal(SQL_VISITES.lister_clients.match(/f\.nom, f\.ville/g).length, 2);
});

test('VS-12 seule une coupure arrête la file ; une erreur sans code alors que le réseau est là ne bloque pas la suite', () => {
  assert.equal(estCoupure(new Error('internal'), false), true);
  assert.equal(estCoupure({ details: { code: 'base' } }, true), true);
  for (const code of ['functions/unavailable', 'functions/deadline-exceeded']) assert.equal(estCoupure({ code }, true), true, code);
  for (const code of ['functions/internal', 'functions/permission-denied', 'functions/unauthenticated']) assert.equal(estCoupure({ code }, true), false, code);
});

test('VS-13 les visites gardées : jamais de clé commune sans e-mail, jamais celles d’un autre compte', () => {
  assert.equal(cleContexte('', uid(1)), null);
  const autre = cleContexte('a@exemple.test.uk', uid(1));
  assert.equal(idDeCle(cleContexte('a@exemple.test', uid(1)), 'a@exemple.test'), uid(1));
  assert.equal(idDeCle(autre, 'a@exemple.test'), null);
  assert.equal(idDeCle(autre, ''), null);
});

test('VS-14 chaque envoi emporte de quoi partir même si le reste a disparu', () => {
  const c = { visite_id: uid(1), client_genre: 'personne', client_id: uid(2), client_nom: 'Famille Exemple', demande_id: uid(3), adresse: null, numero: 1, jour: '2026-12-27', texte: 'brouillon', neuve: true };
  assert.deepEqual(instantane(c), { visite_id: uid(1), client_genre: 'personne', client_id: uid(2), client_nom: 'Famille Exemple', demande_id: uid(3), adresse: null, numero: 1, jour: '2026-12-27' });
  const lignes = aContinuer({ contextes: [], attente: [{ visite_id: uid(1), contexte: instantane(c) }, { visite_id: uid(9) }, { visite_id: uid(9) }], jour: '2026-12-28' });
  assert.deepEqual(lignes.map((l) => [l.visite_id, l.pasParti, l.orphelin === true]), [[uid(1), true, false], [uid(9), true, true]]);
});
