// Prévisionnel PR 1 : corrections après relecture (blocs avec lignes vides ou calculées, fichier non fiable, colonne des comptes, décimales,
// contrôle des formules décalées, ordre du schéma, insertion refusée devant les objets qu'on ne sait pas déplacer). Fichiers fictifs, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur, extraire, retoucher, zipper } from './_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants, insererLignesReserve } from '../functions/src/previsionnel/index.js';
import { formulesQuiOntChange } from '../functions/src/previsionnel/insertion.js';
import { analyser, evaluer, ErreurValeur, ErreurNonGeree, PROFONDEUR_MAX_IMBRICATION, PROFONDEUR_MAX_ARBRE } from '../functions/src/previsionnel/formules.js';
import { lireZip } from '../functions/src/previsionnel/zip-classeur.js';

const SHEET = 'xl/worksheets/sheet1.xml';
const base = fabriquerClasseur();
const [produits, achats] = base.repere.rubriques;
const ecartsTotal = (o) => lireClasseur(o).ecartsExistants.filter((e) => e.type === 'total');
const dansSheet1 = (f, fn) => retoucher(f.octets, (n, t) => (n === SHEET ? fn(t) : undefined));

describe('Prévisionnel PR 1 : corrections après relecture', () => {
  test('1.6 une ligne blanche dans un bloc ne fait pas un faux écart : on écrit', () => {
    const l = produits.lignes[2];
    const f = dansSheet1(base, (t) => t.replace(new RegExp(`<row r="${l}"[^>]*>[\\s\\S]*?</row>`), ''));
    assert.deepEqual(ecartsTotal(f), []);
    const r = ecrireMontants(f, 4, [{ ligne: produits.lignes[0], montant: 10000 }]);
    assert.ok(r.octets); assert.equal(r.ecrites.length, 1); assert.deepEqual(r.refusees, []);
  });

  test('1.6 une ligne calculée dans un bloc (une charge = un taux × un salaire) ne fait pas un faux écart : on écrit', () => {
    const l = produits.lignes[2];
    const f = dansSheet1(base, (t) => t.replace(`<c r="F${l}" s="4"/>`, `<c r="F${l}" s="4"><f>F${produits.lignes[0]}/2</f><v>0</v></c>`));
    assert.deepEqual(ecartsTotal(f), []);
    const r = ecrireMontants(f, 4, [{ ligne: produits.lignes[0], montant: 10000 }, { ligne: produits.lignes[1], montant: 20000 }]);
    assert.ok(r.octets); assert.equal(r.ecrites.length, 2); assert.deepEqual(r.refusees, []);
    // la ligne calculée a bien suivi (50 € = la moitié de 100 €), et le total aussi
    const apres = lireClasseur(r.octets);
    assert.equal(apres.lignes.find((x) => x.ligne === l).valeurs[4], 5000);
    assert.equal(apres.lignes.find((x) => x.ligne === produits.ligne).valeurs[4], 35000);
  });

  test('1.6 les centimes sous le centime ne font pas un faux refus (10,005 € trois fois, puis 100 €)', () => {
    const [a, b, c, d] = produits.lignes;
    const f = dansSheet1(base, (t) => [a, b, c].reduce((x, l) => x.replace(`<c r="F${l}" s="4"/>`, `<c r="F${l}" s="4"><v>10.005</v></c>`), t));
    assert.deepEqual(ecartsTotal(f), []);
    const r = ecrireMontants(f, 4, [{ ligne: d, montant: 10000 }]);
    assert.ok(r.octets); assert.equal(r.ecrites.length, 1);
  });

  test('1.10 plage énorme (A1:GR1048576), formule de plus de 8 192 caractères, Infinity, parenthèses imbriquées : rapide, sans plantage', () => {
    const ctx = { feuille: 'F', lire: () => null, bornes: () => ({ maxCol: 3, maxLigne: 5 }) };
    const debut = Date.now();
    assert.equal(evaluer(analyser('SUM(A1:GR1048576)'), ctx), 0);
    assert.equal(evaluer(analyser('SUM(A1:XFD1048576)'), ctx), 0);
    assert.ok(Date.now() - debut < 2000);
    assert.throws(() => analyser('1' + '+1'.repeat(4200)), (e) => e instanceof ErreurNonGeree && /trop longue/.test(e.raison));
    const inf = evaluer(analyser('1E300*1E300'), ctx);
    assert.ok(inf instanceof ErreurValeur && inf.code === '#NUM!');
    // dans un fichier : la formule trop longue ou trop profonde est listée « non gérée », rien ne plante
    // La profondeur refusée est fixée par le code (jamais par la pile de Node, qui varie avec la charge et l'état du compilateur) :
    // le résultat doit être identique à chaque passage, y compris après de nombreux passages qui « chauffent » le code.
    const longue = '1' + '+1'.repeat(4200), chaine = '1' + '+1'.repeat(3999), profonde = '('.repeat(4000) + '1' + ')'.repeat(4000);
    for (const [formule, raison, passages] of [[longue, 'formule trop longue, non gérée', 1], [chaine, 'formule trop profonde, non gérée', 10], [profonde, 'formule trop profonde, non gérée', 10]]) {
      const o = retoucher(base.octets, (n, t) => (n === 'xl/worksheets/sheet2.xml' ? t.replace(/(<c r="B2"><f>)[^<]*/, `$1${formule}`) : undefined));
      for (let i = 0; i < passages; i++) {
        const r = lireClasseur(o);
        assert.deepEqual(r.formulesNonCalculees.map((x) => [x.cellule, x.raison]), [['B2', raison]], `passage ${i}`);
        assert.ok(ecrireMontants(o, 4, [{ ligne: 5, montant: 10000 }]).ecrites.length === 1, `passage ${i}`);
      }
    }
  });

  test('1.10 profondeur : une imbrication raisonnable est calculée avec sa valeur, les limites sont exactes (limite − 1 calculé, limite refusé)', () => {
    const ctx = { feuille: 'F', lire: () => null, bornes: () => ({ maxCol: 3, maxLigne: 5 }) };
    assert.equal(evaluer(analyser('('.repeat(20) + '1' + ')'.repeat(20)), ctx), 100);
    assert.equal(evaluer(analyser('1' + '+1'.repeat(100)), ctx), 10100);
    // les 64 niveaux qu'Excel accepte, combinés (fonction + signe + parenthèses), restent calculés
    let combine = '1'; for (let i = 0; i < 64; i++) combine = `SUM(1,-(${combine}))`;
    assert.ok(typeof evaluer(analyser(combine), ctx) === 'number');
    let si = '1'; for (let i = 0; i < 64; i++) si = `IF(1,(${si}),0)`;
    assert.equal(evaluer(analyser(si), ctx), 100);
    // une longue addition qu'on calculait avant reste calculée
    assert.equal(evaluer(analyser('1' + '+1'.repeat(1400)), ctx), 140100);
    const refuse = (f) => assert.throws(() => analyser(f), (e) => e instanceof ErreurNonGeree && /trop profonde/.test(e.raison));
    // imbrication : n signes « - » = n + 2 niveaux d'analyse (l'expression et chaque signe, plus le dernier)
    assert.equal(evaluer(analyser('-'.repeat(PROFONDEUR_MAX_IMBRICATION - 2) + '1'), ctx), 100);
    refuse('-'.repeat(PROFONDEUR_MAX_IMBRICATION - 1) + '1');
    // arbre : une chaîne de k additions a la hauteur k + 1
    assert.equal(evaluer(analyser('1' + '+1'.repeat(PROFONDEUR_MAX_ARBRE - 2)), ctx), (PROFONDEUR_MAX_ARBRE - 1) * 100);
    assert.equal(evaluer(analyser('1' + '+1'.repeat(PROFONDEUR_MAX_ARBRE - 1)), ctx), PROFONDEUR_MAX_ARBRE * 100);
    refuse('1' + '+1'.repeat(PROFONDEUR_MAX_ARBRE));
  });

  test('1.10 une chaîne de 3000 cases qui dépendent l\'une de l\'autre : même résultat à chaque passage (la pile ne décide pas)', () => {
    let lignes = '';
    for (let i = 20; i < 3020; i++) lignes += `<row r="${i}"><c r="K${i}"><f>K${i + 1}+1</f><v>1</v></c></row>`;
    lignes += '<row r="3020"><c r="K3020"><v>1</v></c></row>';
    const o = retoucher(base.octets, (n, t) => (n === 'xl/worksheets/sheet2.xml' ? t.replace('</sheetData>', `${lignes}</sheetData>`) : undefined));
    let attendu = null;
    for (let i = 0; i < 10; i++) {
      const r = lireClasseur(o);
      const e = ecrireMontants(o, 4, [{ ligne: 5, montant: 10000 }]);
      const vu = JSON.stringify([r.formulesNonCalculees.map((x) => [x.cellule, x.raison]), e.ecrites.length, e.refusees]);
      assert.equal(e.ecrites.length, 1, `passage ${i}`);
      if (attendu === null) { attendu = vu; assert.ok(/chaîne de cases trop longue/.test(vu), vu.slice(0, 300)); }
      assert.equal(vu, attendu, `passage ${i}`);
    }
  });

  test('1.10 une formule qui se mord la queue est listée (référence circulaire)', () => {
    const o = retoucher(base.octets, (n, t) => (n === 'xl/worksheets/sheet2.xml' ? t.replace(/(<c r="B2"><f>)[^<]*/, '$1B2+1') : undefined));
    const r = lireClasseur(o);
    assert.ok(r.formulesNonCalculees.some((x) => x.cellule === 'B2' && /circulaire/.test(x.raison)), JSON.stringify(r.formulesNonCalculees));
  });

  test('1.10 zip : deux éléments qui partagent les mêmes octets (enregistrements qui se chevauchent) : refus', () => {
    const o = Buffer.from(base.octets);
    const fin = o.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const p0 = o.readUInt32LE(fin + 16);
    const p1 = p0 + 46 + o.readUInt16LE(p0 + 28) + o.readUInt16LE(p0 + 30) + o.readUInt16LE(p0 + 32);
    o.writeUInt32LE(o.readUInt32LE(p0 + 42), p1 + 42); // la 2e entrée pointe sur l'enregistrement de la 1re
    assert.throws(() => lireZip(o), (e) => e.code === 'zip_invalide' && /chevauchent/.test(e.message));
    assert.throws(() => lireClasseur(o), (e) => e.name === 'ErreurPrevisionnel');
  });

  test('1.10 les messages ne montrent pas le chemin interne d\'une pièce du classeur', () => {
    const o = dansSheet1(base, (t) => t.replace('<sheetData>', '<sheetData><x'));
    assert.throws(() => lireClasseur(o), (e) => e.code === 'xml_invalide' && !/xl\//.test(e.message));
  });

  test('1.1 colonne des comptes : un en-tête « N° » (sans le mot compte) donne la colonne des comptes, pas celle du total ; sans forme de compte : null', () => {
    const o = retoucher(base.octets, (n, t) => (n === 'xl/sharedStrings.xml' ? t.replace('N° de compte', 'N°') : undefined));
    assert.equal(lireClasseur(o).colonneComptes, 'B');
    // des numéros de ligne 1, 2, 3… ne sont pas des comptes
    let k = 0;
    const sans = retoucher(o, (n, t) => (n === SHEET ? t.replace(/<c r="B(\d+)"((?: s="\d+")?)(?: t="s")?><v>\d+/g, (m, r, st) => (Number(r) <= 3 ? m : `<c r="B${r}"${st}><v>${++k}`)) : undefined));
    assert.equal(lireClasseur(sans).colonneComptes, null);
  });

  test('1.5 sans calcPr et avec <definedNames/> auto-fermé : calcPr arrive après definedNames (ordre du schéma)', () => {
    const o = retoucher(base.octets, (n, t) => (n === 'xl/workbook.xml' ? t.replace(/<definedNames>[\s\S]*<\/definedNames>/, '<definedNames/>').replace(/<calcPr[^>]*\/>/, '') : undefined));
    const r = ecrireMontants(o, 4, [{ ligne: 5, montant: 10000 }]);
    const wb = extraire(r.octets).get('xl/workbook.xml');
    assert.ok(wb.indexOf('<definedNames/>') !== -1 && wb.indexOf('<definedNames/>') < wb.indexOf('<calcPr fullCalcOnLoad="1"/>'), wb);
    // aucune ancre : après <sheets/> auto-fermé
    const o2 = retoucher(base.octets, (n, t) => (n === 'xl/workbook.xml' ? t.replace(/<definedNames>[\s\S]*<\/definedNames>/, '').replace(/<calcPr[^>]*\/>/, '') : undefined));
    const wb2 = extraire(ecrireMontants(o2, 4, [{ ligne: 5, montant: 10000 }]).octets).get('xl/workbook.xml');
    assert.ok(wb2.indexOf('</sheets><calcPr fullCalcOnLoad="1"/>') !== -1, wb2);
  });

  test('1.4 insertion : formules d\'avant et d\'après comparées (ancien numéro → nouveau) ; une formule mal décalée est repérée', () => {
    const plan = [{ p: achats.dernier, n: 3 }];
    const bon = insererLignesReserve(base.octets, [{ rubriqueLigne: achats.ligne, nombre: 3 }]);
    assert.ok(bon.octets);
    assert.deepEqual(formulesQuiOntChange(base.octets, bon.octets, 'Prévisionnel', plan), []);
    // « Synthèse » B5 additionne les salaires (C29:C58 avant, C32:C61 après) : on la décale mal exprès
    const mal = retoucher(bon.octets, (n, t) => (n === 'xl/worksheets/sheet2.xml' ? t.replace("C32:C61", "C29:C58") : undefined));
    const liste = formulesQuiOntChange(base.octets, mal, 'Prévisionnel', plan);
    assert.deepEqual(liste, ['Synthèse!B5']);
  });

  const refuseInsertion = (nom, octets, code) => test(`1.9 ${nom} : insertion refusée (${code}), écriture des montants toujours possible`, () => {
    const i = insererLignesReserve(octets, [{ rubriqueLigne: achats.ligne, nombre: 1 }]);
    assert.equal(i.octets, null); assert.equal(i.refus.code, code, JSON.stringify(i.refus));
    const e = ecrireMontants(octets, 4, [{ ligne: 5, montant: 10000 }]);
    assert.ok(e.octets); assert.equal(e.ecrites.length, 1);
  });
  refuseInsertion('mise en forme étendue (extLst x14)', dansSheet1(base, (t) => t.replace('</worksheet>', '<extLst><ext uri="{00000000-0000-0000-0000-000000000000}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings/></ext></extLst></worksheet>')), 'extension_excel');
  refuseInsertion('table de données', dansSheet1(base, (t) => t.replace(`<c r="F${produits.lignes[3]}" s="4"/>`, `<c r="F${produits.lignes[3]}" s="4"><f t="dataTable" ref="F${produits.lignes[3]}" dt2D="1"/><v>1</v></c>`)), 'table_de_donnees');
  refuseInsertion('lien interne (location)', dansSheet1(base, (t) => t.replace('<pageMargins', '<hyperlinks><hyperlink ref="A1" location="\'Synthèse\'!A1"/></hyperlinks><pageMargins')), 'lien_interne');
  refuseInsertion('tri enregistré (sortState)', dansSheet1(base, (t) => t.replace(/(<autoFilter [^>]*)\/>/, '$1><sortState ref="A4:O20"/></autoFilter>')), 'tri_ou_vue');
  refuseInsertion('segments (slicers)', zipper([...extraire(base.octets).entries(), ['xl/slicers/slicer1.xml', '<slicer/>']]), 'objet_interactif');
  refuseInsertion('mise en forme d\'un autre onglet qui cite le prévisionnel', retoucher(base.octets, (n, t) => (n === 'xl/worksheets/sheet2.xml' ? t.replace('</worksheet>', "<conditionalFormatting sqref=\"B2\"><cfRule type=\"expression\" dxfId=\"0\" priority=\"1\"><formula>'Prévisionnel'!C5&gt;0</formula></cfRule></conditionalFormatting></worksheet>") : undefined)), 'autre_onglet_cite');

  test('1.3 écrire des montants garde aussi les largeurs, les hauteurs de lignes et les fusions de la feuille', () => {
    const r = ecrireMontants(base.octets, 4, [{ ligne: 5, montant: 10000 }]);
    const a = lireClasseur(base.octets), b = lireClasseur(r.octets);
    assert.deepEqual(b.largeurs, a.largeurs); assert.deepEqual(b.fusions, a.fusions);
    const lignesTag = (o) => (extraire(o).get(SHEET).match(/<row [^>]*>/g) ?? []).join('');
    assert.equal(lignesTag(r.octets), lignesTag(base.octets));
  });
});
