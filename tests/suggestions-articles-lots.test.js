// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026) : la fabrique des lots (du pur code). Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { construireLots, motsSignificatifs, normaliser, TAILLE_LOT, ARTICLES_MAX_PAR_PASSE } from '../functions/src/base/suggestions-articles-lots.js';

const art = (id, designation, depense = 100, extra = {}) => ({ id, designation, depense, nb_lignes: 1, regarde_le: null, ...extra });

describe('S6 les mots qui comptent', () => {
  test('S6 sans accent ni casse ; les nombres de dimension comptent ; les petits mots et les mots vides non', () => {
    assert.equal(normaliser('  Ciment GRIS, sac 25 kg (été) '), 'ciment gris sac 25 kg ete');
    assert.deepEqual(motsSignificatifs('Tube PVC de 50 mm pour les eaux'), ['tube', 'pvc', '50', 'eaux']);
    assert.deepEqual(motsSignificatifs(null), []);
  });
});

describe('S6 les lots regroupent les articles qui se ressemblent', () => {
  const ciments = Array.from({ length: 5 }, (_, i) => art(`c${i}`, `Ciment gris sac ${20 + i} kg`, 500 - i));
  const tubes = Array.from({ length: 5 }, (_, i) => art(`t${i}`, `Tube PVC evacuation ${32 + i} mm`, 300 - i));
  test('S6 deux familles : un lot par famille (les voisins ensemble), 30 par lot au plus', () => {
    const { lots } = construireLots([...tubes, ...ciments], { taille: 5 });
    const familles = lots.map((l) => l.articles.map((a) => a.id[0]).join(''));
    assert.deepEqual(familles.sort(), ['ccccc', 'ttttt']);
    assert.ok(lots.every((l) => l.articles.length <= 5));
  });
  test('S6 chaque article est dans UN seul lot ; la taille par défaut est 30', () => {
    const tous = Array.from({ length: 95 }, (_, i) => art(`x${i}`, `Vis acier ${i} mm`, 10 + i));
    const { lots } = construireLots(tous);
    assert.equal(TAILLE_LOT, 30);
    assert.ok(lots.every((l) => l.articles.length <= 30));
    const ids = lots.flatMap((l) => l.articles.map((a) => a.id));
    assert.equal(ids.length, 95);
    assert.equal(new Set(ids).size, 95);
  });
  test('S6 les isolés (aucun mot en commun) sont regroupés par poids, pas envoyés un par un', () => {
    const isoles = Array.from({ length: 7 }, (_, i) => art(`i${i}`, `Zzqx${i}${'abcdefg'[i]} unique${i}${'hijklmn'[i]}`, 10 * (i + 1)));
    const { lots } = construireLots(isoles);
    assert.equal(lots.length, 1);
    assert.deepEqual(lots[0].articles.map((a) => a.id), ['i6', 'i5', 'i4', 'i3', 'i2', 'i1', 'i0'], 'du plus lourd au plus léger');
  });
  test('S6 déterministe : même entrée (dans n\'importe quel ordre), même sortie', () => {
    const a = construireLots([...ciments, ...tubes], { taille: 4 });
    const b = construireLots([...tubes].reverse().concat([...ciments].reverse()), { taille: 4 });
    assert.deepEqual(a.lots.map((l) => l.articles.map((x) => x.id)), b.lots.map((l) => l.articles.map((x) => x.id)));
  });
});

describe('S7 l\'ordre des lots et la limite', () => {
  test('S7 jamais regardé d\'abord, puis le plus ancien, puis le plus lourd ; rangs 1, 2, 3', () => {
    const { lots } = construireLots([
      art('a1', 'Ciment gris', 900, { regarde_le: '2026-12-01T10:00:00Z' }), art('a2', 'Ciment blanc', 800, { regarde_le: '2026-12-01T10:00:00Z' }),
      art('b1', 'Tube pvc', 100), art('b2', 'Tube cuivre', 90),
      art('c1', 'Peinture murale', 700, { regarde_le: '2026-11-01T10:00:00Z' }), art('c2', 'Peinture plafond', 600, { regarde_le: '2026-11-01T10:00:00Z' }),
    ], { taille: 2 });
    assert.deepEqual(lots.map((l) => l.rang), [1, 2, 3]);
    assert.deepEqual(lots.map((l) => l.articles[0].id[0]), ['b', 'c', 'a'], 'jamais regardé, puis le plus ancien, puis le plus récent');
  });
  test('S7 plus de 5 000 articles : seuls les plus lourds sont gardés et la limite est signalée', () => {
    const tous = Array.from({ length: ARTICLES_MAX_PAR_PASSE + 10 }, (_, i) => art(`n${i}`, `Article ${i} qq${i}`, i));
    const r = construireLots(tous);
    assert.equal(r.limite_atteinte, true);
    assert.equal(r.total, ARTICLES_MAX_PAR_PASSE);
    const ids = new Set(r.lots.flatMap((l) => l.articles.map((a) => a.id)));
    assert.ok(ids.has(`n${ARTICLES_MAX_PAR_PASSE + 9}`) && !ids.has('n0'), 'le plus lourd est gardé, le plus léger laissé');
    assert.equal(construireLots([art('z', 'x')]).limite_atteinte, false);
  });
  test('S7 aucun article : aucun lot', () => {
    assert.deepEqual(construireLots([]).lots, []);
    assert.deepEqual(construireLots(null).lots, []);
  });
});
