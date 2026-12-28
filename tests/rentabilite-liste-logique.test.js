// Liste « Rentabilité chantier » : la logique d'écran (RC3-L1 à RC3-L7) et la déclaration du module (RC3-M1). Sans réseau ni émulateur, données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/rentabilite/liste-logique.js';
import { BULLES, MAIN_OEUVRE_COMPTEE, TEXTES } from '../js/modules/rentabilite/fiche-logique.js';
import { MODULES_DECLARES, moduleDeclare, blocsDuMenu } from '../js/os/registre.js';
import { modulesDeLaMaison } from '../js/os/maison-modules.js';
import { CHANTIERS, ligne } from './e2e/_faux-rentabilite-donnees.js';

const simple = (x) => (typeof x === 'string' ? x.replace(/[\u00a0\u202f]/g, ' ') : x);
const rangees = (options) => CHANTIERS().map((c) => L.rangee(c, options));
const enCours = () => L.chantiersDeLOnglet(CHANTIERS(), 'en-cours').map((c) => L.rangee(c));
const noms = (r) => r.map((x) => x.nom.replace('Chantier ', ''));
const parNom = (nom) => rangees().find((r) => r.nom === `Chantier ${nom}`);

test('RC3-L1 rangées et valeurs manquantes : vendu absent, aucun coût, illisible, marge négative', () => {
  const c = parNom('C');
  for (const v of [c.vendu, c.marge, c.margePct]) assert.deepEqual(v, { n: null, manque: BULLES.venduAbsent });
  assert.equal(c.achats.n, 2100);
  const e = parNom('E');
  for (const v of [e.marge, e.margePct]) assert.deepEqual(v, { n: null, manque: BULLES.aucunCout });
  assert.equal(e.vendu.n, 9800);
  const d = parNom('D');
  assert.deepEqual([simple(L.montant(d.marge)), simple(L.part(d.margePct)), d.alerte], ['-1 750,00 €', '-8,3 %', true]);
  assert.deepEqual(L.rangee(ligne(9, { achats_ht: 'abc' })).achats, { n: null, manque: BULLES.pasDisponible });
  assert.equal(L.rangee(ligne(9, { code: null })).sous, 'Client 9', 'pas de « · » orphelin');
  // Rien n'est recalculé : des chiffres incohérents restent ceux de la base.
  const x = L.rangee(ligne(9, { marge_ht: 5.55, marge_pct: 12.3 }));
  assert.deepEqual([x.marge.n, x.margePct.n], [5.55, 12.3]);
});

test('RC3-L2 main-d’œuvre : les montants de la base sont montrés et additionnés ; « – ⓘ » seulement si on dit qu’elle n’est pas comptée (L2-B20)', () => {
  assert.equal(MAIN_OEUVRE_COMPTEE, true);
  const vraies = [L.rangee(ligne(1, { main_oeuvre_ht: 400 })), L.rangee(ligne(2, { main_oeuvre_ht: 100.5 }))];
  assert.deepEqual(vraies.map((r) => r.mainOeuvre.n), [400, 100.5]);
  assert.equal(L.total(vraies).mainOeuvre.n, 500.5);
  for (const r of rangees()) assert.deepEqual(L.rangee(ligne(1), { comptee: false }).mainOeuvre, { n: null, manque: BULLES.mainOeuvre }, r.nom);
  assert.deepEqual(L.total(enCours(), { comptee: false }).mainOeuvre, { n: null, manque: BULLES.mainOeuvre });
  assert.equal(TEXTES.mainOeuvreNonComptee, undefined, 'la phrase « pas encore comptée » n’existe plus');
});

test('RC3-L3 total : vendu et achats des affichés ; marge et % des seuls calculables, au centime', () => {
  const t = L.total(enCours());
  assert.equal(t.libelle, 'Total · 5 chantiers');
  assert.equal(t.vendu.n, 48000 + 32000 + 21000 + 9800);
  assert.equal(t.achats.n, 14250 + 30000 + 2100 + 22750);
  assert.equal(t.marge.n, 33750 + 2000 - 1750);
  assert.equal(simple(L.part(t.margePct)), '33,7 %'); // 34 000 / 101 000
  assert.equal(t.note, 'La marge du total compte seulement les chantiers dont la marge se calcule (3 sur 5).');
  // Des centimes qui, additionnés en virgule flottante, dériveraient.
  const c = [0.1, 0.2, 0.7].map((v, i) => L.rangee(ligne(i + 1, { achats_ht: 100 + v, vendu_ht: 200 })));
  assert.equal(L.total(c).achats.n, 301);
  assert.equal(L.total(c).note, null, 'tous calculables : pas de ⓘ');
  const aucun = L.total([parNom('C'), parNom('E')]);
  assert.deepEqual([aucun.marge.n, aucun.margePct.n, aucun.marge.manque], [null, null, L.bulleMargeTotal(0, 2)]);
  assert.equal(L.total([L.rangee(ligne(9, { achats_ht: 'abc' }))]).achats.n, null, 'un chiffre illisible : pas de total faux');
  assert.equal(L.total([parNom('C')]).libelle, 'Total · 1 chantier');
});

test('RC3-L4 onglets et compteurs : suspendu et en préparation dans « En cours », archivé nulle part', () => {
  assert.deepEqual(L.compteursOnglets(CHANTIERS()), { 'en-cours': 5, termines: 1 });
  assert.deepEqual(L.chantiersDeLOnglet(CHANTIERS(), 'termines').map((c) => c.chantier), ['Chantier F']);
  for (const o of L.ONGLETS) assert.equal(L.chantiersDeLOnglet(CHANTIERS(), o.id).some((c) => c.chantier === 'Chantier G'), false);
  assert.equal(L.ongletValide('n’importe quoi'), 'en-cours');
});

test('RC3-L5 tri (les « – » à la fin dans les deux sens), recherche sans accent ni casse, filtres', () => {
  const r = enCours();
  assert.deepEqual(noms(L.trier(r, L.lireTri(''))), ['D', 'B', 'A', 'C', 'E']);
  assert.deepEqual(noms(L.trier(r, { critere: 'marge', sens: 'desc' })), ['A', 'B', 'D', 'C', 'E']);
  assert.deepEqual(noms(L.trier(r, { critere: 'marge_pct', sens: 'asc' })), ['D', 'B', 'A', 'C', 'E']);
  assert.deepEqual(noms(L.trier(r, { critere: 'vendu', sens: 'asc' })), ['E', 'D', 'B', 'A', 'C']);
  assert.deepEqual(noms(L.trier(r, { critere: 'vendu', sens: 'desc' })), ['A', 'B', 'D', 'E', 'C']);
  assert.deepEqual(noms(L.trier(r, { critere: 'achats', sens: 'asc' })), ['E', 'C', 'A', 'D', 'B']);
  assert.deepEqual(noms(L.trier(r, { critere: 'chantier', sens: 'desc' })), ['E', 'D', 'C', 'B', 'A']);
  assert.deepEqual(noms(L.trier(r, { critere: 'code', sens: 'asc' })), ['A', 'B', 'C', 'D', 'E']);
  for (const q of ['ELAN', 'société élan', 'ch-0002', 'chantier b']) assert.deepEqual(noms(L.filtrer(r, { recherche: q })), ['B'], q);
  assert.deepEqual(noms(L.filtrer(r, { statuts: ['suspendu', 'en_preparation'] })), ['B', 'E']);
  assert.deepEqual(noms(L.filtrer(r, { client: 'elan' })), ['B']);
  assert.deepEqual(noms(L.filtrer(r, { client: 'client', statuts: ['en_preparation'] })), ['E']);
  assert.deepEqual(L.lireTri('achats:desc'), { critere: 'achats', sens: 'desc' });
});

test('RC3-L6 export : les colonnes, cellule vide pour chaque « – », virgule décimale, formule protégée', () => {
  const csv = L.chantiersCsv([parNom('C'), parNom('D'), L.rangee(ligne(9, { chantier: '=1+1' }))]);
  const l = csv.replace(/^\ufeff/, '').trimEnd().split('\r\n');
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(l[0], 'Code;Chantier;Client;Statut;Vendu HT;Achats HT;Main-d\'œuvre HT;Marge HT;Marge %');
  assert.equal(l[1], 'CH-0003;Chantier C;Client 3;En cours;;2100,00;0,00;;');
  assert.equal(l[2], 'CH-0004;Chantier D;Client 4;En cours;21000,00;22750,00;0,00;-1750,00;-8,3');
  assert.match(l[3], /^CH-0009;'=1\+1;/);
  assert.equal(l.length, 4, 'pas de ligne de total');
  assert.equal(L.nomFichierCsv('2026-12-25'), 'rentabilite-chantiers-2026-12-25.csv');
});

test('RC3-L7 textes : tutoiement, ni « CRM », ni nom d’outil', () => {
  const t = [...Object.values(L.TEXTES_LISTE), L.bulleMargeTotal(1, 2), BULLES.mainOeuvre, ...L.STATUTS.map((s) => s.libelle)].join('\n');
  assert.doesNotMatch(t, /\bCRM\b|n8n|Cloud SQL|Supabase|Firebase|OpenRouter|\bvous\b|\bvotre\b|\bvos\b/i);
});

test('RC3-M1 registre : une entrée de menu (la liste) quand le module est allumé, aucune quand il est éteint', () => {
  const m = moduleDeclare('rentabilite');
  assert.deepEqual([m.entreeMenu, m.horsMenu, m.surReglage, m.seulJerome, m.version], ['rentabilite/liste', undefined, true, true, '0.7.0']);
  const entrees = (actifs) => blocsDuMenu(actifs).flatMap((b) => b.sections.flat()).filter((e) => e.chemin.startsWith('rentabilite'));
  assert.deepEqual(entrees(['achatsfactures', 'rentabilite']).map((e) => [e.chemin, e.libelle, e.prefixe]), [['rentabilite/liste', 'Chantiers', 'rentabilite'], ['rentabilite/heures', 'Heures de la semaine', undefined]]); // L6 : la ligne « Chantiers » du module « Chantier », et les heures (montrée selon le mode)
  assert.deepEqual(entrees(['achatsfactures']), []);
  const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
  for (const titulaire of [true, false]) assert.equal(modulesDeLaMaison(TOUS, { titulaire, brut: undefined }).modules.some((x) => x.id === 'rentabilite'), false);
});

test('arrondi des demis : 11,50 € de marge sur 40 € vendus font 28,75 % au total', () => {
  const v = (n) => ({ n, manque: null });
  const t = L.total([{ etat: 'ok', marge: v(11.5), vendu: v(40), achats: v(28.5), mainOeuvre: v(0) }]);
  assert.equal(t.margePct.n, 28.75);
});
