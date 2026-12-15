// Prévisionnel PR 1 : lecture de la structure d'un classeur Excel fictif (critères 1.1, 1.2, 1.5, 1.8, 1.11) et petit moteur de formules.
// Aucun appel réseau, aucune base : seulement des octets en mémoire. Le classeur est fabriqué par _previsionnel-classeur.js (données inventées).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur, montantDe, casesDe, extraire, retoucher, NOM_ONGLET } from './_previsionnel-classeur.js';
import { lireClasseur, ErreurPrevisionnel, MESSAGE_MOIS } from '../functions/src/previsionnel/index.js';
import { decalerLignes, deplacerRelatives, analyser, evaluer, tokeniser, referencesDe, ErreurNonGeree, ErreurValeur, texteVersCentimes, unitesVersTexte } from '../functions/src/excel-commun/formules.js';
import { appliquerTeinte } from '../functions/src/previsionnel/couleurs.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

const base = fabriquerClasseur();

describe('Prévisionnel PR 1 : lecture', () => {
  test('1.1 lecture de la structure : onglet, année, colonnes des mois (accents et casse indifférents), comptes, rubriques, lignes', () => {
    const r = lireClasseur(base.octets);
    assert.equal(r.nomFeuille, NOM_ONGLET);
    assert.equal(r.feuille, 'xl/worksheets/sheet1.xml');
    assert.equal(r.annee, 2026);
    // L'en-tête mêle « Janvier », « FÉVRIER », « mars », « Août », « DÉCEMBRE » (dont des textes en ligne) : les 12 colonnes sont trouvées.
    assert.deepEqual(r.colonnesMois, base.repere.colonnesMois);
    assert.equal(r.colonneComptes, 'B');
    assert.equal(r.rubriques.length, 7);
    r.rubriques.forEach((rub, i) => {
      const att = base.repere.rubriques[i];
      assert.equal(rub.ligne, att.ligne); assert.equal(rub.titre, att.titre);
      assert.deepEqual(rub.plage, { debut: att.lignes[0], fin: att.dernier });
      assert.deepEqual(rub.lignes, att.lignes);
    });
    // 106 lignes de postes + 7 titres de rubriques + 5 lignes calculées (total, résultat, ratio, contrôle, écart) ; les lignes blanches n'y sont pas
    assert.equal(r.lignes.length, 106 + 7 + 5);
    const l5 = r.lignes.find((l) => l.ligne === 5);
    assert.equal(l5.libelle, 'Produit 1'); assert.equal(l5.compte, '700000'); // compte stocké comme nombre
    assert.equal(l5.calculee, false); assert.equal(l5.rubriqueLigne, 4);
    assert.deepEqual([l5.valeurs[1], l5.valeurs[2], l5.valeurs[3], l5.valeurs[4], l5.valeurs[12]], [montantDe(1, 1), montantDe(1, 2), montantDe(1, 3), null, null]);
    const l13 = r.lignes.find((l) => l.ligne === 13);
    assert.equal(l13.compte, '601000'); // compte stocké comme texte
    const titre = r.lignes.find((l) => l.ligne === 4);
    assert.equal(titre.calculee, true); assert.equal(titre.rubriqueLigne, null);
    // ce qui n'est pas une rubrique : le total des charges (additionne des titres), le contrôle (cases une par une, plus bas)
    for (const l of [base.repere.ligneTotal, base.repere.ligneRes, base.repere.ligneRatio, base.repere.ligneControle, base.repere.ligneEcart]) {
      const x = r.lignes.find((q) => q.ligne === l);
      assert.equal(x.calculee, true, `ligne ${l} calculée`); assert.equal(x.rubriqueLigne, null);
      assert.ok(!r.rubriques.some((q) => q.ligne === l), `ligne ${l} n'est pas une rubrique`);
    }
    assert.deepEqual(r.fusions, ['A1:F1', 'A2:B2', 'C2:N2']);
    assert.equal(r.largeurs.A, 42.7109375); assert.equal(r.largeurs.O, 12.7109375);
    assert.deepEqual(r.ecartsExistants, []);
    assert.deepEqual(r.formulesNonCalculees, []);
    assert.deepEqual(reseau, []);
  });

  test('1.1 les valeurs des formules sont recalculées (centimes entiers), y compris le ratio et le contrôle cellule par cellule', () => {
    const r = lireClasseur(base.octets);
    const par = (n) => r.lignes.find((l) => l.ligne === n);
    for (let m = 1; m <= 12; m++) {
      const c = base.repere.colonnesMois[m];
      for (const rub of base.repere.rubriques) assert.equal(par(rub.ligne).valeurs[m], base.valeurs.get(c + rub.ligne) ?? 0, `titre ${rub.titre} mois ${m}`);
      assert.equal(par(base.repere.ligneTotal).valeurs[m], base.valeurs.get(c + base.repere.ligneTotal) ?? 0);
      assert.equal(par(base.repere.ligneEcart).valeurs[m], 0);
    }
    assert.equal(par(base.repere.ligneRes).valeurs[1], base.valeurs.get('C' + base.repere.ligneRes));
    // ratio de janvier = résultat / produits arrondi à 4 décimales, en centimes entiers (ex. -80,6176 → -8062 centimes)
    const att = Math.round((base.valeurs.get('C' + base.repere.ligneRes) / base.valeurs.get('C4')) * 10000) / 10000;
    assert.equal(par(base.repere.ligneRatio).valeurs[1], Math.round(att * 100));
    assert.equal(par(base.repere.ligneRatio).valeurs[4], 0); // IFERROR(… / 0) → 0 pour un mois sans produit
  });

  test('1.2 styles : fond, couleur, gras, italique, souligné ; couleurs de thème avec teinte et couleurs indexées (attendus calculés à la main)', () => {
    const { styles } = lireClasseur(base.octets);
    // Fond du titre : thème 4 (accent 1 = 4472C4) éclairci de 80 % (tint 0,79998…).
    //   4472C4 → rouge 68, vert 114, bleu 196 → luminosité 0,5176, saturation 0,5203, teinte 0,6068 ; luminosité éclaircie = 0,5176 × (1 − 0,8) + 0,8 = 0,9035
    //   → retour en rouge-vert-bleu : 218, 227, 243 = DA E3 F3.
    assert.deepEqual(styles.A1, { fond: '#DAE3F3', couleur: null, gras: true, italique: false, souligne: false });
    // Fond de l'en-tête : thème 0 (blanc FFFFFF) assombri de 5 % (tint −0,04999…) → luminosité 1 × 0,95 = 0,95 → 242,25 → F2 F2 F2.
    assert.deepEqual(styles.A3, { fond: '#F2F2F2', couleur: null, gras: true, italique: false, souligne: false });
    // Police de l'écart : thème 5 (accent 2 = ED7D31) assombri de 25 % : luminosité 0,5608 × 0,75 = 0,4206, saturation 0,8394, teinte 0,0673 → 197, 90, 17 = C5 5A 11.
    assert.deepEqual(styles['A' + base.repere.ligneEcart], { fond: null, couleur: '#C55A11', gras: true, italique: false, souligne: false });
    // Ratio : italique, souligné, couleur indexée 22 (C0C0C0) ; contrôle : fond indexé 22 ; sous-titre : fond rouge-vert-bleu direct FFC000.
    assert.deepEqual(styles['A' + base.repere.ligneRatio], { fond: null, couleur: '#C0C0C0', gras: false, italique: true, souligne: true });
    assert.equal(styles['A' + base.repere.ligneControle].fond, '#C0C0C0');
    assert.equal(styles.C2.fond, '#FFC000');
    assert.deepEqual(styles.A5, { fond: null, couleur: null, gras: false, italique: false, souligne: false });
    // La fonction de teinte seule : blanc assombri de 25 % → BF BF BF (0,75 × 255 = 191,25).
    assert.equal(appliquerTeinte('FFFFFF', -0.249977111117893), 'BFBFBF');
    assert.equal(appliquerTeinte('4472C4', 0), '4472C4');
  });

  test('1.5 formules partagées dépliées à la lecture (horizontales et verticales) et valeurs de la colonne « Total »', () => {
    const xml = extraire(base.octets).get('xl/worksheets/sheet1.xml');
    assert.match(xml, /<f t="shared" si="0"\/>/); // le fichier d'origine a bien des formules partagées
    const r = lireClasseur(base.octets);
    const t = r.lignes.find((l) => l.ligne === 12);
    assert.equal(t.formules[1], 'SUM(C13:C26)'); assert.equal(t.formules[2], 'SUM(D13:D26)'); assert.equal(t.formules[12], 'SUM(N13:N26)');
    const ratio = r.lignes.find((l) => l.ligne === base.repere.ligneRatio);
    assert.equal(ratio.formules[5], `IFERROR(ROUND(G${base.repere.ligneRes}/G4,4),0)`);
  });

  test('1.8 une formule non gérée est signalée, sa valeur d\'origine est gardée', () => {
    const f = fabriquerClasseur({ formuleInconnue: true });
    const r = lireClasseur(f.octets);
    assert.equal(r.formulesNonCalculees.length, 12);
    const x = r.formulesNonCalculees[0];
    assert.equal(x.cellule, 'C' + f.repere.ligneInconnue); assert.equal(x.feuille, NOM_ONGLET);
    assert.match(x.formule, /^SUMPRODUCT\(C5:C10,C5:C10\)$/); assert.match(x.raison, /SUMPRODUCT/);
    const ligne = r.lignes.find((l) => l.ligne === f.repere.ligneInconnue);
    const cache = /<v>([^<]*)<\/v>/.exec(casesDe(extraire(f.octets).get('xl/worksheets/sheet1.xml')).get('C' + f.repere.ligneInconnue).brut)[1];
    assert.equal(ligne.valeurs[1], Math.round(Number(cache) * 100));
  });

  test('1.11 100,00 € se lit 10000 ; un décimal du fichier devient des centimes entiers (et inversement, sans flottant)', () => {
    assert.equal(texteVersCentimes('100'), 10000);
    assert.equal(texteVersCentimes('1.0000000000000001E2'), 10000);
    assert.equal(texteVersCentimes('1234.56'), 123456);
    assert.equal(texteVersCentimes('1.15'), 115); // 1,15 × 100 vaut 114,99999… en flottant : on lit 115
    assert.equal(unitesVersTexte(10000), '100'); assert.equal(unitesVersTexte(123456), '1234.56'); assert.equal(unitesVersTexte(-250), '-2.5'); assert.equal(unitesVersTexte(5), '0.05');
    const octets = retoucher(base.octets, (nom, t) => (nom === 'xl/worksheets/sheet1.xml' ? t.replace('<c r="F5" s="4"/>', '<c r="F5" s="4"><v>100</v></c>') : undefined));
    assert.equal(lireClasseur(octets).lignes.find((l) => l.ligne === 5).valeurs[4], 10000);
  });

  test('1.11 année introuvable : annee vaut null ; colonnes des mois introuvables et onglets en double : refus en phrase claire', () => {
    assert.equal(lireClasseur(fabriquerClasseur({ sansAnnee: true }).octets).annee, null);
    assert.throws(() => lireClasseur(fabriquerClasseur({ sansMois: true }).octets), (e) => e instanceof ErreurPrevisionnel && e.code === 'mois_introuvables' && e.message === 'Je ne retrouve pas les colonnes des mois : rien n\'a été écrit.');
    assert.equal(MESSAGE_MOIS, 'Je ne retrouve pas les colonnes des mois : rien n\'a été écrit.');
    assert.throws(() => lireClasseur(fabriquerClasseur({ deuxCandidats: true }).octets), (e) => e.code === 'plusieurs_onglets' && e.message.includes('« Prévisionnel »') && e.message.includes('« Synthèse »'));
  });
});

describe('Prévisionnel PR 1 : jetons, décalage des références, moteur de calcul', () => {
  const surMain = { nomFeuille: 'Prévisionnel', surFeuille: true, p: 9, n: 2 };
  test('1.4 le décalage ne touche que les références : chaînes, autres feuilles, absolus, plages, lignes entières', () => {
    assert.equal(decalerLignes('SUM(C5:C9)', surMain), 'SUM(C5:C11)');
    assert.equal(decalerLignes('SUM(C10:C12)+C9+C8', surMain), 'SUM(C12:C14)+C11+C8');
    assert.equal(decalerLignes('$C$12+D$9+$E10', surMain), '$C$14+D$11+$E12');
    assert.equal(decalerLignes('SUM(3:7)+SUM(8:9)+SUM(A:C)', surMain), 'SUM(3:7)+SUM(8:11)+SUM(A:C)');
    // texte entre guillemets : jamais touché ; nom de feuille qui ressemble à une case : jamais touché
    assert.equal(decalerLignes('IF(A1="Feuil!A12 et C12",SUM(C12:C13),"A9")', surMain), 'IF(A1="Feuil!A12 et C12",SUM(C14:C15),"A9")');
    // autre feuille : seules les références qui visent « Prévisionnel » bougent
    assert.equal(decalerLignes('\'Autre feuille\'!C12+Prévisionnel!C12+C12', surMain), '\'Autre feuille\'!C12+Prévisionnel!C14+C14');
    assert.equal(decalerLignes('Prévisionnel!C12+\'Prévisionnel\'!C3:C10+C12', { ...surMain, surFeuille: false }), 'Prévisionnel!C14+\'Prévisionnel\'!C3:C12+C12');
    assert.equal(decalerLignes('LOG10(C12)+TVA20+C12', surMain), 'LOG10(C14)+TVA22+C14'); // LOG10( est une fonction (rien ne bouge), TVA20 est une case (elle descend)
  });

  test('1.5 recopie d\'une formule partagée : seules les parties sans $ bougent', () => {
    assert.equal(deplacerRelatives('SUM($B2:B$4)+Feuil1!C2', 1, 2), 'SUM($B3:D$4)+Feuil1!E3');
    assert.equal(deplacerRelatives('IFERROR(ROUND(C10/C4,4),0)', 0, 3), 'IFERROR(ROUND(F10/F4,4),0)');
    assert.equal(tokeniser('SUM(C5:C9)+"a""b"').map((j) => j.t).join(''), 'SUM(C5:C9)+"a""b"'); // le découpage ne perd rien
    assert.deepEqual(referencesDe('SUM(C5:C9)+\'Autre\'!A1')[1], { feuille: 'Autre', c1: 1, c2: 1, l1: 1, l2: 1 });
  });

  const calc = (formule, cases = {}) => evaluer(analyser(formule), { feuille: 'F', lire: (n, c, l) => cases[`${c},${l}`] ?? null, bornes: () => ({ maxCol: 5, maxLigne: 9 }) });
  const A1 = { '1,1': 10000, '1,2': 2500, '1,3': 0, '2,1': -5000 };
  test('1.5 moteur : + - * / parenthèses, moins unaire, SUM, ROUND, IF, ABS, MIN, MAX, IFERROR ; centimes entiers', () => {
    assert.equal(calc('A1+A2', A1), 12500);
    assert.equal(calc('A1-A2*2', A1), 5000); // 100 − 25 × 2
    assert.equal(calc('(A1+A2)/5', A1), 2500);
    assert.equal(calc('-A1+B1', A1), -15000);
    assert.equal(calc('SUM(A1:A3)', A1), 12500);
    assert.equal(calc('SUM(A:B)', A1), 7500);
    assert.equal(calc('MIN(A1:A3,B1)', A1), -5000); assert.equal(calc('MAX(A1:A3,B1)', A1), 10000);
    assert.equal(calc('ABS(B1)', A1), 5000);
    assert.equal(calc('ROUND(A1/3,2)', A1), 3333); // 33,33 €
    assert.equal(calc('ROUND(A1*1.005,0)', A1), 10100);
    assert.equal(calc('IF(A1>A2,A1,A2)', A1), 10000); assert.equal(calc('IF(A3=0,"vide",A3)', A1), 'vide');
    assert.equal(calc('A1/A2', A1), 400); // 100 / 25 = 4 (4,00 en « centimes d'unité »)
    assert.equal(calc('A1*0.2', A1), 2000);
    assert.ok(calc('A1/A3', A1) instanceof ErreurValeur); assert.equal(calc('IFERROR(A1/A3,7)', A1), 700);
    assert.equal(calc('A4+1', A1), 100); // case vide = 0
  });

  test('1.8 moteur : une formule inconnue ou un opérateur non géré lève ErreurNonGeree (la case garde sa valeur)', () => {
    for (const f of ['SUMPRODUCT(A1:A2,A1:A2)', 'A1^2', 'A1&"x"', 'LET(x,1,x)', 'MonNom+1']) assert.throws(() => analyser(f), ErreurNonGeree, f);
  });
});

describe('Prévisionnel : toutes les colonnes du fichier (écran)', () => {
  test('1.12 les autres colonnes (ex. « Total ») sont lues avec leur titre et leur valeur, jamais perdues', async () => {
    const { lireClasseur } = await import('../functions/src/previsionnel/ecriture.js');
    const { fabriquerClasseur } = await import('./_previsionnel-classeur.js');
    const cl = lireClasseur(fabriquerClasseur().octets);
    assert.equal(cl.entete.textes.O, 'Total');
    const ligne = cl.lignes.find((l) => !l.calculee && l.autres.O);
    assert.ok(ligne && Number.isFinite(ligne.autres.O.v), 'la colonne Total est lue pour une ligne de poste');
    assert.ok(cl.lignes.every((l) => l.autres && typeof l.autres === 'object'));
  });
});
