// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026) : ce qui part chez l'IA et la lecture STRICTE de sa réponse. Du pur code. Données inventées. Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { construireMessage, lireReponse, CONSIGNE, MODELE_SUGGESTIONS, PARAMETRES_APPEL, DELAI_APPEL_MS, REFERENCES_MAX, EXEMPLES_MAX } from '../functions/src/base/suggestions-articles-consigne.js';

const ID = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const lot = (n = 3) => Array.from({ length: n }, (_, i) => ({ id: ID(i + 1), designation: `Ciment gris sac ${20 + i} kg`, unite: 'sac', prix_unitaire_ht: 100 + i }));
const numeros = (n = 3) => new Map(Array.from({ length: n }, (_, i) => [i + 1, ID(i + 1)]));

describe('S8 ce qui part chez l\'IA', () => {
  test('S8 le modèle et les paramètres de l\'appel sont ceux du brief (C6)', () => {
    assert.equal(MODELE_SUGGESTIONS, 'anthropic/claude-sonnet-5.5');
    assert.equal(PARAMETRES_APPEL.max_tokens, 4000);
    assert.deepEqual(PARAMETRES_APPEL.reasoning, { effort: 'low' });
    assert.ok('temperature' in PARAMETRES_APPEL && PARAMETRES_APPEL.temperature === undefined);
    assert.equal(DELAI_APPEL_MS, 45_000);
  });
  test('S8 le message ne contient aucun identifiant, aucune adresse e-mail, aucun numéro de facture : seulement des numéros locaux 1 à N', () => {
    const { messages, numeros: n } = construireMessage(lot(), { references: [], exemples: [], refus: [] });
    const tout = JSON.stringify(messages);
    assert.doesNotMatch(tout, /0000-4000-8000/);
    assert.doesNotMatch(tout, /@/);
    assert.match(messages[1].content, /^ARTICLES À REGARDER :\n1 \| Ciment gris sac 20 kg \| unité : sac \| dernier prix 100\.00 euros/);
    assert.deepEqual([...n.keys()], [1, 2, 3]);
    assert.equal(n.get(2), ID(2));
    assert.equal(messages[0].content, CONSIGNE);
  });
  test('S8 la consigne dit : cas clairs seulement pour les non-articles, dates et lieux, dimensions, raison de 120 caractères, confiance', () => {
    for (const m of [/Au moindre doute, c'est un article/, /dates/, /dimensions/, /120 caractères/, /"haute"\|"moyenne"\|"basse"/, /hors_article/, /REFUSÉS/]) assert.match(CONSIGNE, m);
  });
  test('S8 un prix inconnu est dit « prix inconnu », jamais inventé', () => {
    const { messages } = construireMessage([{ id: ID(1), designation: 'Vis', unite: null, prix_unitaire_ht: null }], {});
    assert.match(messages[1].content, /Vis \| unité : \? \| prix inconnu/);
  });
});

describe('S9 le contexte : références, exemples validés, refus', () => {
  test('S9 au plus 150 références et 8 exemples, les plus proches du lot ; un exemple d\'un autre sujet n\'est pas envoyé', () => {
    const references = Array.from({ length: 200 }, (_, i) => ({ id: ID(i), nom: `Ciment gris ${i}`, unite_reference: 'kg' })).concat([{ id: ID(999), nom: 'Peinture blanche', unite_reference: 'l' }]);
    const exemples = Array.from({ length: 20 }, (_, i) => ({ nom: `Ciment exemple ${i}`, unite_reference: 'kg', membres: [{ designation: 'Ciment sac', unite: 'sac', coefficient: 25 }, { designation: 'Ciment gris', unite: 'sac', coefficient: 35 }] }))
      .concat([{ nom: 'Peinture exemple', unite_reference: 'l', membres: [{ designation: 'Peinture', unite: 'pot', coefficient: 10 }, { designation: 'Peinture', unite: 'pot', coefficient: 5 }] }]);
    const { messages } = construireMessage(lot(), { references, exemples });
    const c = messages[1].content;
    const refs = c.split('RÉFÉRENCES EXISTANTES (nom | unité) :\n')[1].split('\n\n')[0].split('\n');
    assert.equal(refs.length, REFERENCES_MAX);
    assert.doesNotMatch(c, /Peinture/);
    assert.equal(c.split('EXEMPLES DE GROUPES VALIDÉS PAR L\'ARTISAN :\n')[1].split('\n\n')[0].split('\n').length, EXEMPLES_MAX);
  });
  test('S9 les refus sont écrits avec le numéro LOCAL, au plus 5 par article et 100 par lot', () => {
    const refus = Array.from({ length: 8 }, (_, i) => ({ article_fournisseur_id: ID(1), article_reference_id: ID(500 + i), reference_nom: `Groupe refusé ${i}` }));
    const { messages } = construireMessage(lot(), { refus });
    const bloc = messages[1].content.split('REGROUPEMENTS DÉJÀ REFUSÉS (ne les propose plus) :\n')[1].split('\n');
    assert.equal(bloc.length, 5);
    assert.match(bloc[0], /^1 refusé dans « Groupe refusé 0 »$/);
    const beaucoup = Array.from({ length: 50 }, (_, a) => Array.from({ length: 5 }, (_, i) => ({ article_fournisseur_id: ID(a + 1), reference_nom: `G${i}` }))).flat();
    const { messages: m2 } = construireMessage(lot(50), { refus: beaucoup });
    assert.equal(m2[1].content.split('REGROUPEMENTS DÉJÀ REFUSÉS (ne les propose plus) :\n')[1].split('\n').length, 100);
  });
  test('S9 un refus d\'un article qui n\'est pas dans le lot n\'est pas envoyé', () => {
    const { messages } = construireMessage(lot(), { refus: [{ article_fournisseur_id: ID(77), reference_nom: 'Hors lot' }] });
    assert.doesNotMatch(messages[1].content, /Hors lot/);
  });
});

describe('S10 la lecture de la réponse est STRICTE', () => {
  const groupe = (o = {}) => JSON.stringify({ nom_reference: 'Ciment gris', unite_reference: 'kg', raison: 'même ciment, autre sac', confiance: 'haute', articles: [{ n: 1, coefficient: 25 }, { n: 2, coefficient: 35 }], ...o });
  test('S10 un groupe valide : nom, unité, raison, confiance et membres (identifiants réels, via la table des numéros)', () => {
    const r = lireReponse(groupe(), numeros());
    assert.equal(r.ecartes, 0);
    assert.deepEqual(r.groupes, [{ nom: 'Ciment gris', unite: 'kg', raison: 'même ciment, autre sac', confiance: 'haute', membres: [{ article_fournisseur_id: ID(1), coefficient: 25 }, { article_fournisseur_id: ID(2), coefficient: 35 }] }]);
  });
  test('S10 écartés et comptés : texte qui n\'est pas du JSON, numéro inventé, numéro en double, coefficient absurde, raison vide, confiance inconnue, groupe d\'un seul article', () => {
    const r = lireReponse([
      'Voici mes groupes :',
      groupe({ articles: [{ n: 1, coefficient: 25 }, { n: 99, coefficient: 1 }] }),
      groupe({ articles: [{ n: 1, coefficient: 25 }, { n: 1, coefficient: 25 }, { n: 2, coefficient: 0 }] }),
      groupe({ articles: [{ n: 2, coefficient: -5 }, { n: 3, coefficient: 1e9 }] }),
      groupe({ raison: '' }),
      groupe({ confiance: 'sûre' }),
      groupe({ nom_reference: 'x' }),
      '[1,2,3]',
    ].join('\n'), numeros());
    assert.deepEqual(r.groupes, []);
    assert.ok(r.ecartes >= 8);
  });
  test('S10 un article n\'est que dans UN groupe : le second groupe qui le reprend est réduit, puis écarté s\'il lui reste moins de 2 articles', () => {
    const r = lireReponse([groupe({ articles: [{ n: 1, coefficient: 1 }, { n: 2, coefficient: 1 }] }), groupe({ nom_reference: 'Autre', articles: [{ n: 2, coefficient: 1 }, { n: 3, coefficient: 1 }] })].join('\n'), numeros());
    assert.equal(r.groupes.length, 1);
    assert.equal(r.ecartes, 2);
  });
  test('S10 la raison est coupée à 120 caractères ; les balises ``` autour sont tolérées', () => {
    const r = lireReponse('```json\n' + groupe({ raison: 'x'.repeat(300) }) + '\n```', numeros());
    assert.equal(r.groupes[0].raison.length, 120);
  });
  test('S10 un groupe qui contient une paire déjà refusée est écarté (nom normalisé : « même renommé » n\'est pas testable)', () => {
    const refus = new Map([[ID(2), new Set(['ciment gris'])]]);
    const r = lireReponse(groupe({ nom_reference: 'CIMENT  Gris' }), numeros(), refus);
    assert.deepEqual(r.groupes, []);
    assert.equal(r.ecartes, 2);
    assert.equal(lireReponse(groupe({ nom_reference: 'Ciment gris renommé' }), numeros(), refus).groupes.length, 1, 'renommé : non testable, il passe');
  });
  test('S10 un texte vide ou nul ne donne rien', () => {
    assert.deepEqual(lireReponse('', numeros()), { groupes: [], hors_articles: [], ecartes: 0 });
    assert.deepEqual(lireReponse(null, numeros()).groupes, []);
  });
});

describe('S28 les lignes « hors article »', () => {
  test('S28 frais ou charge avec raison : lues ; autre nature, numéro inventé, doublon d\'un groupe : écartés', () => {
    const r = lireReponse([
      '{"hors_article":{"n":3,"nature":"frais","raison":"frais de port"}}',
      '{"hors_article":{"n":2,"nature":"article","raison":"non"}}',
      '{"hors_article":{"n":42,"nature":"charge","raison":"loyer"}}',
      '{"hors_article":{"n":1,"nature":"charge"}}',
      '{"nom_reference":"Ciment","unite_reference":"kg","raison":"r","confiance":"basse","articles":[{"n":1,"coefficient":1},{"n":2,"coefficient":2}]}',
      '{"hors_article":{"n":1,"nature":"frais","raison":"déjà dans un groupe"}}',
    ].join('\n'), numeros());
    assert.deepEqual(r.hors_articles, [{ article_fournisseur_id: ID(3), nature: 'frais', raison: 'frais de port' }]);
    assert.equal(r.groupes.length, 1);
    assert.equal(r.ecartes, 4);
  });
});
