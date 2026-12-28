// Module Échéances (E6) : la logique pure de l'étoile (clé, rangement, adresse, messages). Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleEcheance, rangerFavoris } from '../js/modules/echeances/favoris.js';
import { nombreFiltres, FILTRES_VIDES } from '../js/modules/echeances/logique.js';
import { requeteDeEtat, etatDeRequete } from '../js/modules/echeances/adresse.js';
import * as F from '../js/modules/achatscommun/favoris.js';

const D = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const ligne = (sorte, id = C) => ({ document: { id: D }, concerne: { sorte, id } });

test('E6-1 la clé d’une ligne : document puis cible sans tirets ; l’entreprise : le document seul ; « Manque » : aucune', () => {
  assert.equal(cleEcheance(ligne('salarie')), D.replace(/-/g, '') + C.replace(/-/g, ''));
  assert.match(cleEcheance(ligne('entreprise', null)), /^[0-9a-f]{32}$/);
  assert.equal(cleEcheance({ ...ligne('salarie'), manquant: true }), null);
});

test('E6-2 E6-7 rangement : sans favoris lus, la liste reste entière et dans le même ordre, même filtre coché', () => {
  const l = [1, 2, 3];
  assert.deepEqual(rangerFavoris(l, { favoris: 'oui' }, () => false), l);
});

test('E6-3 le filtre « Mes favoris » compte et va dans l’adresse', () => {
  const filtres = { ...FILTRES_VIDES, favoris: 'oui' };
  assert.equal(nombreFiltres(filtres), 1);
  const requete = requeteDeEtat({ filtres, tri: { critere: 'date_fin', sens: 'asc' }, recherche: '' });
  assert.match(requete, /favoris=oui/);
  assert.equal(etatDeRequete(requete).filtres.favoris, 'oui');
});

test('E6-1 E6-7 les trois genres sont gardés à la lecture ; le message d’une base sans la mise à jour parle des échéances', () => {
  const lus = [{ genre: 'echeance', cle: 'a' }, { genre: 'echeance_salarie', cle: 'b' }, { genre: 'echeance_objet', cle: 'c' }, { genre: 'autre', cle: 'd' }];
  assert.deepEqual(F.favorisDeReponse(lus), lus.slice(0, 3));
  assert.equal(F.messageFavori({ detail: 'favori_genre_inconnu' }, 'echeance_objet'), F.MESSAGE_FAVORI_ECHEANCES_PAS_INSTALLE);
  assert.equal(F.messageFavori({ detail: 'favori_genre_inconnu' }, 'article'), F.MESSAGE_FAVORI_PAS_INSTALLE);
});
