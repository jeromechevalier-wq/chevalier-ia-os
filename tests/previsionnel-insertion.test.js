// Prévisionnel PR 1 : ajouter des lignes « Réserve pour les futurs salariés » (critères 1.4, 1.5, 1.9). Aucun appel réseau, aucune base.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur, casesDe, extraire, retoucher, zipper, NOM_ONGLET } from './_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants, insererLignesReserve, controlerTotaux, LIBELLE_RESERVE } from '../functions/src/previsionnel/index.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

const SHEET = 'xl/worksheets/sheet1.xml';
const base = fabriquerClasseur();
const [produits, achats, salaires] = base.repere.rubriques;
// 3 lignes dans le bloc des achats (dernière ligne : 26), 2 lignes dans le bloc des salaires (dernière ligne : 58)
const DEMANDE = [{ rubriqueLigne: achats.ligne, nombre: 3 }, { rubriqueLigne: salaires.ligne, nombre: 2 }];
// Nouveau numéro d'une ligne d'avant : +3 à partir de 26 (avant la dernière ligne des achats), +2 de plus à partir de 58.
const nr = (n) => n + (n >= achats.dernier ? 3 : 0) + (n >= salaires.dernier ? 2 : 0);
// Mêmes formules, avec chaque numéro de ligne passé par nr (les formules du classeur d'essai n'ont que des cases simples et des SUM de plages)
const decale = (f) => f.replace(/(\$?[A-Z]{1,2}\$?)(\d+)/g, (t, c, n) => c + nr(Number(n)));

describe('Prévisionnel PR 1 : insertion de lignes de réserve', () => {
  const r = insererLignesReserve(base.octets, DEMANDE);
  const x = r.octets ? extraire(r.octets) : new Map();

  test('1.4 insérer 5 lignes dans deux blocs : les numéros rendus, le libellé, le style de la ligne voisine', () => {
    assert.equal(r.refus, undefined);
    assert.deepEqual(r.inserees, [{ rubriqueLigne: achats.ligne, lignes: [26, 27, 28] }, { rubriqueLigne: salaires.ligne, lignes: [61, 62] }]);
    const c = casesDe(x.get(SHEET));
    for (const n of [26, 27, 28, 61, 62]) {
      assert.match(c.get('A' + n).inline, /<t>Réserve pour les futurs salariés<\/t>/);
      assert.equal(c.get('A' + n).s, '3'); assert.equal(c.get('A' + n).t, 'inlineStr');
      assert.equal(c.get('B' + n).s, '3'); assert.equal(c.get('B' + n).v, null);
      for (const col of 'CDEFGHIJKLMN') assert.equal(c.get(col + n).brut, `<c r="${col}${n}" s="4"/>`, `${col}${n} vide, avec le style d'un montant`);
      assert.equal(c.get('O' + n).f, `SUM(C${n}:N${n})`); assert.equal(c.get('O' + n).v, '0'); // la colonne « Total » suit le modèle de la ligne voisine
    }
    assert.equal(LIBELLE_RESERVE, 'Réserve pour les futurs salariés');
    const L = lireClasseur(r.octets);
    assert.equal(L.lignes.find((l) => l.ligne === 26).libelle, LIBELLE_RESERVE);
    assert.equal(L.lignes.find((l) => l.ligne === 26).valeurs[1], null);
    assert.deepEqual(reseau, []);
  });

  test('1.4 les sommes englobent les nouvelles lignes ; toutes les formules de tous les onglets sont décalées (dont le contrôle cellule par cellule)', () => {
    const avant = casesDe(extraire(base.octets).get(SHEET)), apres = casesDe(x.get(SHEET));
    // somme des blocs : le titre englobe les lignes ajoutées
    assert.equal(apres.get('C' + achats.ligne).f, 'SUM(C13:C29)');
    assert.equal(apres.get('N' + achats.ligne).f, 'SUM(N13:N29)');
    assert.equal(apres.get('C' + nr(salaires.ligne)).f, 'SUM(C32:C63)');
    // chaque case de l'ancien fichier se retrouve à son nouveau numéro : sans formule = même texte, avec formule = même formule dont les lignes ont bougé
    for (const [ref, a] of avant) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref); const nouveau = m[1] + nr(Number(m[2]));
      const b = apres.get(nouveau);
      assert.ok(b, `${ref} → ${nouveau}`);
      if (a.f === null) assert.equal(b.brut, a.brut.replace(`r="${ref}"`, `r="${nouveau}"`), `${ref} → ${nouveau}`);
      else {
        const attendu = a.fa?.t === 'shared' && a.f === '' ? null : a.f;
        if (attendu !== null) { // titre de rubrique : sa plage de somme est celle d'avant, agrandie ; les autres : formule d'avant décalée
          if (Number(m[2]) === achats.ligne || Number(m[2]) === salaires.ligne) assert.match(b.f, /^SUM\([A-Z]\d+:[A-Z]\d+\)$/);
          else assert.equal(b.f, decale(attendu), `${ref} → ${nouveau}`);
        }
        assert.equal(b.fa?.t, undefined, `${nouveau} : plus de formule partagée`);
      }
    }
    // le contrôle qui additionne les salaires une par une : chaque case a suivi sa ligne (la dernière ligne a descendu de 5, les autres de 3)
    const lignesSal = salaires.lignes;
    for (const col of 'CDEFGHIJKLMN') assert.equal(apres.get(col + nr(base.repere.ligneControle)).f, lignesSal.map((n) => col + nr(n)).join('+'));
    assert.match(apres.get('C' + nr(base.repere.ligneControle)).f, /^C32\+C33\+.*\+C60\+C63$/);
    // second onglet : références vers le premier onglet
    const s2 = casesDe(x.get('xl/worksheets/sheet2.xml'));
    assert.equal(s2.get('B2').f, `'${NOM_ONGLET}'!O4`);
    assert.equal(s2.get('B3').f, `'${NOM_ONGLET}'!O${nr(base.repere.ligneTotal)}`);
    assert.equal(s2.get('B5').f, `SUM('${NOM_ONGLET}'!C32:C63)`);
    // les valeurs n'ont pas bougé (les lignes ajoutées sont vides) : aucun écart
    assert.deepEqual(lireClasseur(r.octets).ecartsExistants, []);
    assert.deepEqual(controlerTotaux(base.octets, r.octets).nouveaux, []);
    const L0 = lireClasseur(base.octets).lignes, L1 = lireClasseur(r.octets).lignes;
    for (const l of L0) assert.deepEqual(L1.find((q) => q.ligne === nr(l.ligne)).valeurs, l.valeurs, `ligne ${l.ligne}`);
  });

  test('1.4 fusions, dimension, filtre, zone d\'impression, titres d\'impression, saut de page suivent ; le reste de la feuille ne bouge pas', () => {
    const feuille = x.get(SHEET), avant = extraire(base.octets).get(SHEET);
    assert.match(feuille, /<dimension ref="A1:O133"\/>/);
    assert.match(feuille, /<autoFilter ref="A3:O133"\/>/);
    assert.match(feuille, /<mergeCells count="3"><mergeCell ref="A1:F1"\/><mergeCell ref="A2:B2"\/><mergeCell ref="C2:N2"\/><\/mergeCells>/); // fusions au-dessus du bloc : inchangées
    assert.match(feuille, /<brk id="36" max="16383" man="1"\/>/); // le saut après la ligne 33 descend de 3
    for (const motif of [/<cols>.*<\/cols>/, /<sheetViews>.*<\/sheetViews>/, /<pageMargins[^>]*\/>/, /<pageSetup[^>]*\/>/]) assert.equal(motif.exec(feuille)[0], motif.exec(avant)[0]);
    const wb = x.get('xl/workbook.xml');
    assert.match(wb, /<definedName name="_xlnm\._FilterDatabase" localSheetId="0" hidden="1">'Prévisionnel'!\$A\$3:\$O\$133<\/definedName>/);
    assert.match(wb, /<definedName name="_xlnm\.Print_Area" localSheetId="0">'Prévisionnel'!\$A\$1:\$O\$133<\/definedName>/);
    assert.match(wb, /<definedName name="_xlnm\.Print_Titles" localSheetId="0">'Prévisionnel'!\$3:\$3<\/definedName>/); // ligne 3 : au-dessus, ne bouge pas
  });

  test('1.4 mise en forme conditionnelle, validation de données, liens : leurs zones (sqref, ref) suivent aussi', () => {
    const f = fabriquerClasseur({ extras: true });
    const o = insererLignesReserve(f.octets, DEMANDE);
    const s = extraire(o.octets).get(SHEET);
    assert.match(s, /<conditionalFormatting sqref="C5:N10 C20:N33">/); // C20:N30 traverse la ligne 26 : elle s'agrandit de 3 ; C5:N10 ne bouge pas
    assert.match(s, /<dataValidation [^>]*sqref="C5:N10"/);
    assert.match(s, /<hyperlink ref="A31"/); // le titre des salaires (ligne 28) descend de 3
    assert.match(s, /<formula>0<\/formula>/); assert.match(s, /<formula1>0<\/formula1>/);
  });

  test('1.5 formules partagées dépliées, chaîne de calcul retirée, recalcul complet demandé à l\'ouverture', () => {
    assert.ok(!/t="shared"/.test(x.get(SHEET)) && !/t="shared"/.test(x.get('xl/worksheets/sheet2.xml')));
    assert.ok(!x.has('xl/calcChain.xml')); assert.ok(!/calcChain/.test(x.get('[Content_Types].xml') + x.get('xl/_rels/workbook.xml.rels')));
    assert.match(x.get('xl/workbook.xml'), /<calcPr [^>]*fullCalcOnLoad="1"/);
    // les autres pièces sont les mêmes qu'avant
    const av = extraire(base.octets);
    for (const n of ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/sharedStrings.xml', 'docProps/app.xml']) assert.equal(x.get(n), av.get(n), n);
  });

  test('1.4 on peut écrire dans une ligne de réserve juste après l\'avoir ajoutée (le total du bloc suit) ; un bloc d\'une seule ligne s\'agrandit aussi', () => {
    const e = ecrireMontants(r.octets, 4, [{ ligne: 26, montant: 15000 }, { ligne: 27, montant: 25000 }]);
    assert.equal(e.ecrites.length, 2);
    assert.equal(lireClasseur(e.octets).lignes.find((l) => l.ligne === achats.ligne).valeurs[4], 40000);
    // bloc d'une seule ligne : on fabrique un classeur dont le bloc « Produits » n'a plus que la ligne 5 (les lignes 6 à 10 deviennent blanches)
    const seule = retoucher(base.octets, (n, t) => {
      if (n !== SHEET) return undefined;
      return t.replace(/<row r="(?:[6-9]|10)"[^>]*>.*?<\/row>/g, '').replace('SUM(C5:C10)', 'SUM(C5:C5)');
    });
    const o = insererLignesReserve(seule, [{ rubriqueLigne: 4, nombre: 2 }]);
    assert.equal(o.refus, undefined, o.refus?.motif);
    const c = casesDe(extraire(o.octets).get(SHEET));
    assert.equal(c.get('C4').f, 'SUM(C5:C7)'); // le bloc d'une ligne s'étend sur les deux lignes ajoutées et la ligne d'origine
    assert.equal(c.get('A5').inline.includes('Réserve'), true); assert.equal(c.get('A7').t, 's');
  });

  test('1.4 demandes mal formées ou sans risque d\'être comprises de travers : refusées avec un motif, aucun fichier rendu', () => {
    const motif = (d) => { const o = insererLignesReserve(base.octets, d); assert.equal(o.octets, null); assert.deepEqual(o.inserees, []); return o.refus; };
    assert.equal(motif([{ rubriqueLigne: 5, nombre: 1 }]).code, 'rubrique_introuvable'); // une ligne de poste n'est pas un titre de rubrique
    assert.equal(motif([{ rubriqueLigne: achats.ligne, nombre: 0 }]).code, 'nombre_invalide');
    assert.equal(motif([{ rubriqueLigne: achats.ligne, nombre: 51 }]).code, 'nombre_invalide');
    assert.equal(motif([]).code, 'rien_a_faire');
    // somme qui additionne les cases une par une : on ne devine pas où ajouter la nouvelle case
    const liste = achats.lignes.map((n) => 'C' + n).join('+');
    const enumeree = retoucher(base.octets, (n, t) => (n === SHEET ? t.replace('si="2">SUM(C13:C26)</f>', `si="2">${liste}</f>`) : undefined));
    const r2 = insererLignesReserve(enumeree, [{ rubriqueLigne: achats.ligne, nombre: 1 }]);
    assert.equal(r2.octets, null); assert.equal(r2.refus.code, 'somme_non_extensible'); assert.match(r2.refus.motif, /une par une/);
    // mais le même fichier se lit et accepte les montants
    assert.equal(lireClasseur(enumeree).rubriques.find((q) => q.ligne === achats.ligne).plage.fin, 26);
    assert.equal(ecrireMontants(enumeree, 4, [{ ligne: 13, montant: 10000 }]).ecrites.length, 1);
  });

  test('1.9 graphique, commentaire, tableau structuré, lien externe, tableau croisé, formule matricielle : insertion refusée avec le motif, écriture des montants toujours possible', () => {
    const ajouter = (octets, nom, texte) => zipper([...extraire(octets).entries(), [nom, texte]]);
    const cas = [
      ['graphique', fabriquerClasseur({ graphique: true }).octets, /graphique ou un dessin/],
      ['commentaire', fabriquerClasseur({ commentaire: true }).octets, /commentaires/],
      ['tableau_structure', fabriquerClasseur({ tableau: true }).octets, /tableau structuré/],
      ['lien_externe', ajouter(base.octets, 'xl/externalLinks/externalLink1.xml', '<externalLink/>'), /autre classeur/],
      ['tableau_croise', ajouter(base.octets, 'xl/pivotTables/pivotTable1.xml', '<pivotTableDefinition/>'), /tableau croisé/],
      ['formule_matricielle', retoucher(base.octets, (n, t) => (n === SHEET ? t.replace(`<c r="B${base.repere.ligneEcart}" s="10"/>`, `<c r="B${base.repere.ligneEcart}" s="10"><f t="array" ref="B${base.repere.ligneEcart}">SUM(C5:C10)</f><v>0</v></c>`) : undefined)), /formule matricielle/],
    ];
    for (const [code, octets, phrase] of cas) {
      const o = insererLignesReserve(octets, DEMANDE);
      assert.equal(o.octets, null, code); assert.deepEqual(o.inserees, [], code);
      assert.equal(o.refus.code, code); assert.match(o.refus.motif, phrase, code);
      assert.match(o.refus.motif, /écrire les montants reste possible/, code);
      const e = ecrireMontants(octets, 4, [{ ligne: 5, montant: 10000 }, { ligne: 6, montant: 20000 }]);
      assert.equal(e.ecrites.length, 2, `${code} : écriture possible`); assert.ok(e.octets, code);
      assert.equal(lireClasseur(e.octets).lignes.find((l) => l.ligne === 5).valeurs[4], 10000, code);
    }
  });
});
