// Idée 33 (PR B) : la partie PURE du bloc « Payé en trop, mois par mois » et de l'ⓘ (js/modules/achatscommun/surcout-fournisseurs-detail.js) : totaux, phrase sans montant, lettres des
// articles, option du graphique, fichier du détail. Aucun DOM, aucun réseau. Chiffres inventés (règle des 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  TITRE_BLOC, SOUS_TITRE_BLOC, SOUS_TITRE_COLONNE, valeurSurcout, totauxFournisseur, phraseSansMontant, lettresDuDetail, optionBarres, texteLegende,
  fichierDetailFournisseur, nomFichierDetail, ENTETES_DETAIL_FOURNISSEUR, etiquetteMois,
} from '../js/modules/achatscommun/surcout-fournisseurs-detail.js';
import { MOIS_COURTS } from '../js/modules/achatscommun/formats-prix.js';
import { etapesSurcoutFournisseur, moisDuGraphique, PHRASE_ESTIMATION } from '../js/modules/achatscommun/surcout-fournisseurs.js';

const lire = (c) => readFileSync(new URL(`../${c}`, import.meta.url), 'utf8');
const esp = (t) => String(t).replace(/[  ]/g, ' ');
const BLEU = 'fo-bleu';
const AB = 'af-bleu', AV = 'af-vert';
const ligne = (x = {}) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1,
  nb_plus_chers_moyen: 1, surcout_periode: '1500.00', surcout_an: '2000.00', surcout_periode_moyen: '900.00', surcout_an_moyen: '1200.00', periode_mois: 24, mois_couverts: '9.00', ...x });
const mois = (m, q) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', article_fournisseur_id: AB, article_reference_id: 'g1', mois: m, nb_achats: 1, quantite: `${q}.000000`, unite: 'm2',
  ecart_unitaire: '10.0000', ecart_unitaire_moyen: '6.0000', surcout_mois: (q * 10).toFixed(2), surcout_mois_moyen: (q * 6).toFixed(2), periode_mois: 24, mois_couverts: '9.00' });
const MOIS = [mois('2026-03-01', 50), mois('2026-06-01', 60), mois('2026-11-01', 40)];
const calcul = (x = {}) => ({ ...calculBase(), ...x });
const calculBase = () => ({ article_fournisseur_id: AB, article_reference_id: 'g1', fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', quantite_periode: '150', montant_periode: '15000', nb_achats_periode: 3,
  periode_mois: 24, mois_couverts: '9', article_moins_cher_id: AV, fournisseur_moins_cher: 'Fournisseur Vert', prix_dernier: '100', date_dernier: '2026-11-20', prix_moins_cher: '90',
  date_moins_cher: '2026-11-10', ecart_unitaire: '10', surcout_periode: '1500', surcout_an: '2000', prix_moyen: '100', article_moins_cher_moyen_id: AV, fournisseur_moins_cher_moyen: 'Fournisseur Vert',
  montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '100', prix_moyen_moins_cher: '94', ecart_unitaire_moyen: '6', surcout_periode_moyen: '900', surcout_an_moyen: '1200', unite: 'm2' });

describe('S33-B1. les textes du dessin', () => {
  test('titre, sous-titre du bloc (écart 5 du dessin : sans « au prix d’aujourd’hui ») et sous-titre de la colonne', () => {
    assert.equal(TITRE_BLOC, 'Payé en trop, mois par mois');
    assert.equal(SOUS_TITRE_BLOC, 'par rapport au moins cher de chaque article');
    assert.equal(SOUS_TITRE_COLONNE, 'dernier prix · prix moyen');
  });
});

describe('S33-B2. totaux du bloc : la période (exacte) et un an (le chiffre de la colonne)', () => {
  test('« Sur 9 mois », deux lignes, le montant sur un an est celui de la colonne', () => {
    const t = totauxFournisseur(ligne(), MOIS, { periodeMois: 24 });
    assert.equal(t.entete, 'Sur 9 mois');
    assert.deepEqual(t.lignes.map((l) => [l.cle, l.periode, l.an]), [['dernier', 1500, 2000], ['moyen', 900, 1200]]);
    assert.match(t.lignes[0].libelle, /^Au dernier prix \(écart 10/); // un seul article plus cher : l'écart est dit
    assert.equal(valeurSurcout(ligne()), 2000); // la valeur du tri et du filtre de la colonne : le montant exact au dernier prix
  });
  test('sans montant : la ligne reste et dit pourquoi (jamais une ligne qui disparaît)', () => {
    const t = totauxFournisseur(ligne({ nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_an: '0.00', surcout_an_moyen: '0.00', surcout_periode: '0.00', surcout_periode_moyen: '0.00' }), [], { periodeMois: 24 });
    assert.equal(t.lignes.length, 2);
    for (const l of t.lignes) { assert.equal(l.an, null); assert.ok(l.raison?.texte); }
    assert.equal(valeurSurcout(null), null);
  });
  test('F3 : un fournisseur absent de la vue dit « Aucun achat … » ; « 0 € (le moins cher) » seulement face à un concurrent', () => {
    assert.match(phraseSansMontant(null, { periodeMois: 12 }), /^Aucun achat de ce fournisseur sur les 12 derniers mois/);
    assert.equal(phraseSansMontant(ligne(), { periodeMois: 24 }), null); // il y a un montant : pas de phrase
    assert.match(phraseSansMontant(ligne({ nb_articles_compares: 0, nb_plus_chers: 0, nb_plus_chers_moyen: 0 }), { periodeMois: 24 }), /Pas de comparaison possible/);
    assert.match(phraseSansMontant(ligne({ nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_an: '0.00', surcout_an_moyen: '0.00' }), { periodeMois: 24 }), /jamais été plus cher/);
  });
});

describe('S33-B3. lettres de l’ⓘ : les mêmes que sur la carte de Prix et hausses', () => {
  const articles = [
    { article_fournisseur_id: AB, article_reference_id: 'g1', fournisseur: 'Fournisseur Bleu', reference_fournisseur: 'B-1', designation: 'Bloc béton 20', libelle_reference: 'Bloc béton', origine_rapprochement: 'valide' },
    { article_fournisseur_id: AV, article_reference_id: 'g1', fournisseur: 'Fournisseur Vert', reference_fournisseur: 'V-1', designation: 'Bloc béton 20 cm', libelle_reference: 'Bloc béton', origine_rapprochement: 'valide' },
  ];
  const cartes = [{ article_fournisseur_id: AB, article_reference_id: 'g1', montant_periode: 15000 }, { article_fournisseur_id: AV, article_reference_id: 'g1', montant_periode: 9400 }];
  test('A = l’article où l’on dépense le plus ; le cadre de légende nomme les fournisseurs', () => {
    const d = lettresDuDetail({ calculs: [calcul()], cartes, articles });
    assert.equal(d.noms.get(AB), 'A'); assert.equal(d.noms.get(AV), 'B');
    assert.equal(d.legendes.length, 1);
    const texte = esp(texteLegende(d.legendes[0]));
    assert.match(texte, /A = Fournisseur Bleu/); assert.match(texte, /B = Fournisseur Vert/);
    assert.doesNotMatch(texte, /Samuel/); // aucun prénom : le dessin en avait un, jamais recopié
  });
});

describe('S33-B4. graphique : deux barres par mois, couleurs du thème, rien d’exécuté', () => {
  const couleurs = { dernier: '#aa5500', moyen: '#888888', texte: '#111111', texte2: '#777777', bordure: '#cccccc', panneau: '#ffffff' };
  const axe = moisDuGraphique(MOIS, { moisCouverts: 9, aujourdhui: '2026-12-15' });
  test('deux séries (orange = dernier prix, gris = prix moyen), axe des valeurs caché, un mois à 0 sans étiquette', () => {
    const o = optionBarres(axe, couleurs);
    assert.equal(o.series.length, 2);
    assert.deepEqual(o.series.map((s) => s.itemStyle.color), [couleurs.dernier, couleurs.moyen]);
    assert.equal(o.yAxis.show, false);
    assert.equal(o.series[0].data.length, axe.length); assert.equal(o.xAxis.data.length, axe.length);
    assert.equal(o.series[0].label.formatter({ value: 0 }), ''); // mois sans achat : barre absente, pas de « 0 € » posé dessus
    assert.ok(axe.some((m) => m.dernier === 0)); // tous les mois de la période sont sur l'axe, les vides à 0 (écart 1 du dessin)
    // Les seuls codes de l'option sont les trois formateurs d'étiquette (deux séries + infobulle) : on les compte VRAIMENT avant tout JSON.stringify, qui les ferait disparaître.
    const fonctions = [];
    const parcourir = (v, chemin) => { if (typeof v === 'function') fonctions.push(chemin); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) parcourir(x, `${chemin}.${k}`); };
    parcourir(o, 'option');
    assert.ok(fonctions.length >= 1 && fonctions.length <= 3, fonctions.join(', '));
    assert.ok(fonctions.every((c) => /formatter$/.test(c)), fonctions.join(', ')); // rien d'autre qu'un formateur d'affichage
    assert.doesNotMatch(JSON.stringify(o), /function|=>/); // et une fois sérialisée, l'option est de la pure donnée
  });
});

describe('S33-B5. fichier du détail (Exporter le détail)', () => {
  test('une ligne par mois × article, le total sur la période, un an par article puis pour le fournisseur ; nom de fichier sans accent', () => {
    const e = etapesSurcoutFournisseur(ligne(), MOIS, [calcul()], { noms: new Map([[AB, 'A'], [AV, 'B']]), articles: new Map([[AB, 'Bloc béton 20'], [AV, 'Bloc béton 20 cm']]) });
    assert.ok(e);
    const f = fichierDetailFournisseur({ fournisseur: 'Fournisseur Bleu', e, lettres: new Map([[AB, 'A'], [AV, 'B']]), calculs: [calcul()], jour: '2026-12-01' });
    assert.equal(f.nom, 'surcout-fournisseur-bleu-2026-12-01.csv');
    assert.equal(nomFichierDetail('Société Étoilée', '2026-12-01'), 'surcout-societe-etoilee-2026-12-01.csv');
    assert.equal(f.entetes.length, ENTETES_DETAIL_FOURNISSEUR.length);
    for (const l of f.lignes) assert.equal(l.length, ENTETES_DETAIL_FOURNISSEUR.length);
    assert.equal(f.lignes.filter((l) => /^2026-/.test(l[0])).length, 3);
    assert.ok(f.lignes.some((l) => /^Total sur 9 mois/.test(l[0])));
    assert.equal(f.lignes.at(-1)[0], 'Sur un an (fournisseur)');
    assert.equal(f.lignes.at(-1)[6], 2000);
  });
});

describe('S33-B5b. détails de présentation (relecture Fable)', () => {
  test('juillet s’abrège « juil. » (jamais « jui. », qu’on confond avec juin)', () => {
    const axeLong = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((m) => ({ mois: `${m}-01`, dernier: 10, moyen: 5, quantite: null, unite: null }));
    const etiquettes = optionBarres(axeLong, { dernier: '#a50', moyen: '#888', texte: '#111', texte2: '#777', bordure: '#ccc', panneau: '#fff' }).xAxis.data;
    const texte = etiquettes.map(esp).join('|');
    assert.match(texte, /juil\./);
    assert.doesNotMatch(texte, /(^|\|)jui\./);
  });
  // N3-A (02/12/2026) : « sept. » partout. L'axe court du graphique reprend les abréviations communes de formats-prix.js (jamais un nom de mois coupé à 3 lettres).
  const COULEURS = { dernier: '#a50', moyen: '#888', texte: '#111', texte2: '#777', bordure: '#ccc', panneau: '#fff' };
  const axeDe = (mois) => mois.map((m) => ({ mois: `${m}-01`, dernier: 10, moyen: 5, quantite: null, unite: null }));
  test('S1 sur un axe de 8 mois qui contient septembre, l’étiquette est « sept. » (plus « sep. »)', () => {
    const etiquettes = optionBarres(axeDe(['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']), COULEURS).xAxis.data.map(esp);
    assert.equal(etiquettes[6], 'sept.');
    assert.ok(!etiquettes.some((e) => /^sep\./.test(e)));
  });
  test('S2 les douze étiquettes courtes de l’axe sont exactement MOIS_COURTS de formats-prix.js (« janv. », « févr. », … « sept. », … « déc. »)', () => {
    assert.deepEqual(MOIS_COURTS, ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']);
    const douze = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
    const etiquettes = optionBarres(axeDe(douze), COULEURS).xAxis.data.map(esp);
    assert.deepEqual(etiquettes, MOIS_COURTS.map((m, i) => (i === 0 ? `${m}\n2026` : m))); // l'année sous le premier mois de l'axe (une étiquette large serait masquée par le graphique)
    // Plus de 12 mois : l'année revient à chaque janvier, l'abréviation ne change pas.
    const long = optionBarres(axeDe(['2025-09', ...douze]), COULEURS).xAxis.data.map(esp);
    assert.deepEqual([long[0], long[1], long[9]], ['sept.\n2025', 'janv.\n2026', 'sept.']);
    // Avec une quantité : le mois, l'année (s'il y en a une), puis la quantité.
    const q = optionBarres([{ mois: '2026-01-01', dernier: 10, moyen: 5, quantite: 12, unite: 'm2' }, ...axeDe(['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'])], COULEURS).xAxis.data.map(esp);
    assert.match(q[0], /^janv\.\n2026\n12/);
  });
  test('S3 verrou : nulle part dans js/ un mois abrégé fabriqué en coupant son nom à 3 lettres, ni un « sep. » écrit en dur', () => {
    const fichiers = [];
    const parcourir = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const c = `${d}/${f.name}`; if (f.isDirectory()) parcourir(c); else if (f.name.endsWith('.js')) fichiers.push(c); } };
    parcourir(fileURLToPath(new URL('../js', import.meta.url)));
    assert.ok(fichiers.length > 100);
    for (const f of fichiers) {
      const texte = readFileSync(f, 'utf8');
      assert.doesNotMatch(texte, /['"`]sep\.['"`]/, `${f} : « sep. » écrit en dur (écrire « sept. », MOIS_COURTS de formats-prix.js)`);
      for (const ligne of texte.split('\n')) {
        if (/\.(slice|substring|substr)\(0, ?3\)/.test(ligne)) assert.doesNotMatch(ligne, /mois|month|juillet/i, `${f} : un nom de mois coupé à 3 lettres (utiliser MOIS_COURTS de formats-prix.js)`);
      }
    }
  });
  test('la phrase grise ne dit plus « au prix d’aujourd’hui »', () => {
    assert.doesNotMatch(PHRASE_ESTIMATION, /aujourd/i);
  });
  // N3-B (cas 3 tranché par Jérôme le 02/12/2026, il remplace « la cellule dit pourquoi ») : jamais de texte dans une colonne de chiffres ; la raison va dans « Remarque ».
  test('B3-export dans le fichier du détail, un montant qui MANQUE laisse sa colonne de chiffres VIDE, un zéro connu y écrit 0, et la dernière colonne, « Remarque », dit pourquoi en toutes lettres', async () => {
    const e = etapesSurcoutFournisseur(ligne(), MOIS, [calcul({ ecart_unitaire: null, surcout_periode: null, surcout_an: null })], { noms: new Map([[AB, 'A'], [AV, 'B']]), articles: new Map([[AB, 'Bloc béton 20'], [AV, 'Bloc béton 20 cm']]) });
    const f = fichierDetailFournisseur({ fournisseur: 'Fournisseur Bleu', e, lettres: new Map([[AB, 'A'], [AV, 'B']]), calculs: [calcul({ ecart_unitaire: null, surcout_periode: null, surcout_an: null })], jour: '2026-12-01' });
    assert.equal(f.entetes.at(-1), 'Remarque');
    const REMARQUE = f.entetes.length - 1;
    let vides = 0;
    for (const l of f.lignes) {
      assert.equal(l.length, f.entetes.length);
      for (const [i, mot] of [[6, 'Au dernier prix : '], [8, 'Au prix moyen : ']]) {
        assert.ok(typeof l[i] !== 'string' || l[i] === '', `colonne ${f.entetes[i]} : du texte (« ${l[i]} ») sur « ${l[0]} »`);
        if (l[i] === '') { vides += 1; assert.ok(l[REMARQUE].includes(mot), `« ${l[0]} » : la remarque ne dit pas pourquoi ${f.entetes[i]} est vide (« ${l[REMARQUE]} »)`); }
        else if (l[i] !== 0) assert.ok(!l[REMARQUE].includes(mot), `« ${l[0]} » : remarque sur une colonne remplie`);
      }
      assert.doesNotMatch(String(l[REMARQUE]), /[—–]/);
    }
    // Une valeur qui MANQUE vraiment (quantités manquantes) : colonne vide, la raison dans « Remarque ».
    const C4 = 'pas assez de données pour le calculer (quantités manquantes)';
    const manquant = fichierDetailFournisseur({ fournisseur: 'Fournisseur Bleu', e: { ...e, parArticle: e.parArticle.map((x) => ({ ...x, dernier: null, raisonDernier: C4 })) }, lettres: new Map([[AB, 'A'], [AV, 'B']]), calculs: [calcul()], jour: '2026-12-01' });
    const surUnAn = manquant.lignes.filter((l) => l[0] === 'Sur un an');
    assert.ok(surUnAn.length > 0);
    for (const l of surUnAn) { vides += 1; assert.equal(l[6], ''); assert.ok(l[REMARQUE].includes(`Au dernier prix : ${C4}`), l[REMARQUE]); }
    assert.ok(vides > 0, 'le cas d’essai doit avoir au moins un montant absent');
    // Relecture de la PR 910 : une valeur CONNUE « 0 € (le moins cher) » écrit 0 dans la colonne de chiffres (la remarque garde ses mots) ; vide seulement si la valeur manque.
    const zeros = f.lignes.filter((l) => /0 € \(/.test(String(l[REMARQUE])));
    assert.ok(zeros.length > 0, 'le cas d’essai doit avoir au moins un « 0 € (…) »');
    for (const l of zeros) {
      for (const [i, mot] of [[6, 'Au dernier prix : '], [8, 'Au prix moyen : ']]) {
        const morceau = String(l[REMARQUE]).split(' ; ').find((m) => m.startsWith(mot)) ?? '';
        if (/^0 € \(/.test(morceau.slice(mot.length))) assert.equal(l[i], 0, `« ${l[0]} » : ${f.entetes[i]} doit valoir 0 (${morceau})`);
      }
    }
    const { construireCsv } = await import('../js/modules/achatscommun/csv.js');
    assert.match(construireCsv(f.entetes, zeros), /;0,00;/); // le fichier écrit bien « 0,00 », pas une cellule vide
    // Un fichier sans montant absent : la colonne « Remarque » est vide partout.
    const plein = etapesSurcoutFournisseur(ligne(), MOIS, [calcul()], { noms: new Map([[AB, 'A'], [AV, 'B']]), articles: new Map([[AB, 'Bloc béton 20'], [AV, 'Bloc béton 20 cm']]) });
    const fp = fichierDetailFournisseur({ fournisseur: 'Fournisseur Bleu', e: plein, lettres: new Map([[AB, 'A'], [AV, 'B']]), calculs: [calcul()], jour: '2026-12-01' });
    assert.deepEqual([...new Set(fp.lignes.map((l) => l.at(-1)))], ['']);
  });
});

describe('S33-B6. architecture : ce qui est copié sur le serveur reste mince', () => {
  test('surcout-fournisseurs.js (copié sur le serveur) n’importe ni le DOM, ni le CSV, ni le détail, ni la vue', () => {
    const src = lire('js/modules/achatscommun/surcout-fournisseurs.js').split('\n').filter((l) => /^\s*import\b|\bfrom\s+'/.test(l)).join('\n'); // seulement les lignes d'import (un commentaire peut nommer un fichier)
    for (const interdit of ['surcout-fournisseurs-detail', 'surcout-fournisseurs-vue', 'csv.js', 'lettres.js', 'os/ui.js']) assert.ok(!src.includes(interdit), `surcout-fournisseurs.js importe ${interdit}`);
  });
  test('le fichier de la vue ne contient aucun prénom ni adresse web', () => {
    for (const f of ['surcout-fournisseurs-vue.js', 'surcout-fournisseurs-detail.js']) {
      const src = lire(`js/modules/achatscommun/${f}`);
      assert.doesNotMatch(src, /https?:\/\//); assert.doesNotMatch(src, /Samuel/);
    }
  });
});
