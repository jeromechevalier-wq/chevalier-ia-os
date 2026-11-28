// Devis 0.2.0, PR 5-2 (28/11/2026) : prix d'achat réels, règles PURES de l'écran (js/modules/devisbase/logique.js) et tests statiques du bloc.
// Le service devisBase calcule tout (prix, écart, hausse, alerte) : l'écran met en forme, sans seuil ni arrondi. Données fictives, à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/devisbase/logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
const PRIX = { dernierPrix: 115, derniereDate: '2026-11-12', dernierFournisseur: 'Fournisseur A', ecartFichePct: 15, variation6MoisPct: 15, premierPrix6Mois: 100, premiereDate6Mois: '2026-06-12', nbReferences: 1, nbLignes: 2, alerte: true };

describe('R13 prixReel préparé (liste blanche de preparerArticle)', () => {
  test('R13 preparerArticle garde prixReel : nombres lus, alerte vraie seulement si le service a rendu true ; absent → null', () => {
    const a = L.preparerArticle({ id: 'a', libelle: 'Ciment gris', prixAchat: '100.00', prixReel: { ...PRIX, dernierPrix: '115.00', ecartFichePct: '15.00' } });
    assert.deepEqual(a.prixReel, { ...PRIX, dernierPrix: 115, ecartFichePct: 15 });
    assert.equal(L.preparerArticle({ id: 'b', prixReel: { ...PRIX, alerte: 'true' } }).prixReel.alerte, false);
    assert.equal(L.preparerArticle({ id: 'c', prixReel: { ...PRIX, alerte: 1 } }).prixReel.alerte, false);
    assert.equal(L.preparerArticle({ id: 'd' }).prixReel, null);
    assert.equal(L.preparerArticle({ id: 'e', prixReel: 'x' }).prixReel, null);
  });
  test('R13 badge : « Hausse +15 % » ; infobulle avec le premier et le dernier prix des 6 mois (dates en jj/mm/aaaa)', () => {
    assert.equal(L.texteBadgeHausse(PRIX), 'Hausse +15 %');
    assert.equal(L.infobulleHausse(PRIX), '+15 % en 6 mois : 100,00 € le 12/06/2026, 115,00 € le 12/11/2026.');
  });
});

describe('R12 mise en forme seulement (aucun calcul)', () => {
  test('R12 pourcentSigne : « +15 % », « −10 % » (vrai signe moins), « 0 % », « +1,83 % » ; absent « — »', () => {
    assert.equal(L.pourcentSigne(15), '+15 %');
    assert.equal(L.pourcentSigne(-10), '−10 %');
    assert.equal(L.pourcentSigne(0), '0 %');
    assert.equal(L.pourcentSigne(1.83), '+1,83 %');
    assert.equal(L.pourcentSigne(null), '—');
    assert.equal(L.pourcentSigne(Number.NaN), '—');
  });
  test('R12 test statique : aucun seuil, aucun arrondi, aucune règle d\'alerte dans js/modules/devisbase/ ; aucune comparaison sur l\'écart ni la hausse dans prix-reels.js et ecran.js', () => {
    for (const f of readdirSync(new URL('../js/modules/devisbase/', import.meta.url))) {
      const t = lire(`js/modules/devisbase/${f}`);
      assert.doesNotMatch(t, /SEUIL_HAUSSE_PCT|alerteHausse|arrondiCentime/, f);
    }
    for (const f of ['prix-reels.js', 'ecran.js']) {
      const t = sansCommentaires(lire(`js/modules/devisbase/${f}`));
      // `=>` (fonction fléchée) n'est pas une comparaison ; `!==` / `===` à null non plus (présence de la valeur).
      assert.doesNotMatch(t, /(ecartFichePct|variation6MoisPct)\s*(?:[<>]=?)(?!>)/, f);
      assert.doesNotMatch(t, /(?<![=!])(?:[<>]=?)\s*[\w.?]*(ecartFichePct|variation6MoisPct)/, f);
    }
    // Le badge ne dépend que du booléen du service.
    assert.match(lire('js/modules/devisbase/prix-reels.js'), /if \(prixReel\?\.alerte !== true\) return null;/);
  });
});

describe('R4 quantité : savoir si elle a changé, sans arrondi', () => {
  test('R4 « 25 » et « 25,000 » sont pareils ; « 25,5 » non ; une saisie illisible n\'est jamais pareille ; 1 000,5 lu avec espaces', () => {
    assert.equal(L.memeQuantite('25', 25), true);
    assert.equal(L.memeQuantite('25,000', 25), true);
    assert.equal(L.memeQuantite(' 25.0 ', 25), true);
    assert.equal(L.memeQuantite('25,5', 25), false);
    assert.equal(L.memeQuantite('abc', 25), false);
    assert.equal(L.memeQuantite('', null), false);
    assert.equal(L.memeQuantite('1,4400001', 1.44), false);
    assert.equal(L.quantiteLue('1 000,5'), 1000.5);
    assert.equal(L.texteQuantite(1.44), '1,44');
    assert.equal(L.texteQuantite(25), '25');
    assert.equal(L.texteQuantite(null), '');
  });
});

describe('R15 export des liens', () => {
  test('R15 CSV : BOM, « ; », en-têtes, une ligne par lien, quantité avec ses décimales, aucun identifiant, formules neutralisées', () => {
    const csv = L.liensCsv([
      { article: 'Ciment gris', codeArticle: 'CIM-1', articleInterne: 'Ciment 25 kg', uniteReference: 'sac', quantite: 25, dernierPrix: 4.6, derniereDate: '2026-11-12' },
      { article: '=SOMME(A1)', codeArticle: '', articleInterne: 'Carrelage', uniteReference: 'carton', quantite: '0.333333', dernierPrix: null, derniereDate: null, id: 'id-secret' },
    ]);
    assert.ok(csv.startsWith('﻿'));
    const lignes = csv.slice(1).split('\r\n');
    assert.equal(lignes[0], 'Article;Code de l’article;Article interne;Unité de l’article interne;Quantité;Dernier prix HT;Date du dernier prix');
    assert.equal(lignes[1], 'Ciment gris;CIM-1;Ciment 25 kg;sac;25;4,60;12/11/2026');
    assert.equal(lignes[2], '\'=SOMME(A1);;Carrelage;carton;0,333333;;');
    assert.equal(lignes.length, 4); // + la fin de ligne finale
    assert.doesNotMatch(csv, /id-secret/);
    assert.equal(L.liensCsv([]).slice(1), 'Article;Code de l’article;Article interne;Unité de l’article interne;Quantité;Dernier prix HT;Date du dernier prix\r\n');
    assert.equal(L.nomFichierLiens(new Date('2026-11-28T12:00:00Z')), 'catalogue-liens-2026-11-28.csv');
  });
  test('R15 chargement par pages de 500, 10 appels au plus ; une réponse inattendue lève (jamais son contenu)', async () => {
    const appels = [];
    const page = (n, total) => async (limite, decalage) => { appels.push([limite, decalage]); return { ok: true, liens: Array.from({ length: Math.min(n, total - decalage) }, (_, i) => ({ article: `A${decalage + i}` })), total }; };
    const r = await L.chargerLiens(page(500, 1200));
    assert.equal(r.liens.length, 1200);
    assert.deepEqual(appels, [[500, 0], [500, 500], [500, 1000]]);
    assert.equal(r.incomplet, false);
    appels.length = 0;
    const gros = await L.chargerLiens(page(500, 6000));
    assert.equal(appels.length, 10);
    assert.equal(gros.incomplet, true);
    await assert.rejects(L.chargerLiens(async () => ({ ok: false, erreurs: { general: 'x' } })), (e) => e.code === 'reponse' && e.message === L.MESSAGE_LECTURE);
  });
});

describe('R14 message de lecture', () => {
  test('R14 « Les prix réels ne se chargent pas. » (même forme que « Les familles ne se chargent pas. »)', () => {
    assert.equal(L.MESSAGE_LECTURE_PRIX_REELS, 'Les prix réels ne se chargent pas.');
  });
});
