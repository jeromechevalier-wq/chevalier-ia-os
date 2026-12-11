// Prévisionnel PR 1 : le zip du classeur, ses refus en phrase claire (critère 1.10) et la recopie octet pour octet (1.3).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur, extraire, retoucher, zipper } from './_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants, insererLignesReserve } from '../functions/src/previsionnel/index.js';
import { lireZip, ecrireZip, nomSur, LIMITES_ZIP } from '../functions/src/previsionnel/zip-classeur.js';

const base = fabriquerClasseur();
const refus = (octets, code, phrase) => {
  for (const appel of [() => lireClasseur(octets), () => ecrireMontants(octets, 4, [{ ligne: 5, montant: 10000 }]), () => insererLignesReserve(octets, [{ rubriqueLigne: 12, nombre: 1 }])]) {
    assert.throws(appel, (e) => e.name === 'ErreurPrevisionnel' && e.code === code && phrase.test(e.message), `${code} : ${phrase}`);
  }
};
/** Positions des en-têtes du répertoire central d'un zip fabriqué ici. */
function centraux(octets) {
  const fin = octets.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const sortie = []; let p = octets.readUInt32LE(fin + 16);
  for (let i = 0; i < octets.readUInt16LE(fin + 10); i++) { sortie.push({ p, nom: octets.subarray(p + 46, p + 46 + octets.readUInt16LE(p + 28)).toString('utf8') }); p += 46 + octets.readUInt16LE(p + 28) + octets.readUInt16LE(p + 30) + octets.readUInt16LE(p + 32); }
  return { fin, entrees: sortie };
}

describe('Prévisionnel PR 1 : zip du classeur', () => {
  test('1.3 lire puis réécrire sans rien changer redonne exactement les mêmes octets ; chaque entrée est lisible (somme de contrôle vérifiée)', () => {
    const z = lireZip(base.octets);
    assert.ok(Buffer.from(ecrireZip(z.entrees.map((e) => ({ copie: e })))).equals(base.octets));
    for (const e of z.entrees) assert.equal(z.lire(e.nom).toString('utf8'), extraire(base.octets).get(e.nom), e.nom);
    assert.equal(z.lire('absent.xml'), null);
    // une entrée remplacée est compressée à neuf, les autres restent recopiées
    const autre = lireZip(ecrireZip(z.entrees.map((e) => (e.nom === 'docProps/app.xml' ? { nom: e.nom, octets: Buffer.from('<x/>'), modele: e } : { copie: e }))));
    assert.equal(autre.lire('docProps/app.xml').toString(), '<x/>');
    for (const e of autre.entrees) if (e.nom !== 'docProps/app.xml') assert.ok(Buffer.from(e.brutLocal).equals(Buffer.from(z.trouver(e.nom).brutLocal)), e.nom);
  });

  test('1.10 zip chiffré (mot de passe) : refus', () => {
    const o = Buffer.from(base.octets);
    o.writeUInt16LE(o.readUInt16LE(centraux(o).entrees[3].p + 8) | 1, centraux(o).entrees[3].p + 8);
    refus(o, 'chiffre', /chiffré .*mot de passe/);
    refus(Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(600)]), 'chiffre', /protégé par un mot de passe/); // ancien conteneur Office (.xls, ou classeur chiffré)
  });

  test('1.10 ZIP64 : refus', () => {
    const o = Buffer.from(base.octets);
    o.writeUInt16LE(0xffff, centraux(o).fin + 10); // nombre d'entrées « voir le champ ZIP64 »
    refus(o, 'zip64', /ZIP64/);
  });

  test('1.10 bombe : trop gros une fois ouvert (taille annoncée ou taille réelle) : refus', () => {
    const e = [...extraire(base.octets).entries()];
    const grosse = zipper([...e, ['gros.bin', Buffer.alloc(61 * 1024 * 1024)]]); // 61 Mo de zéros se compressent en 60 Ko
    assert.ok(grosse.length < 200 * 1024 && LIMITES_ZIP.decompresse === 60 * 1024 * 1024);
    refus(grosse, 'zip_bombe', /beaucoup trop gros/);
    // taille annoncée mensongère (10 octets annoncés, 100 000 réels) : la lecture s'arrête au lieu de tout décompresser
    const menteur = zipper([...e.slice(0, 4), ['xl/styles.xml', 'a'.repeat(100000)], ...e.slice(4).filter(([n]) => n !== 'xl/styles.xml')]);
    const c = centraux(menteur).entrees.find((x) => x.nom === 'xl/styles.xml');
    menteur.writeUInt32LE(10, c.p + 24);
    refus(menteur, 'zip_bombe', /beaucoup trop gros/);
  });

  test('1.10 nom d\'entrée avec « .. » ou commençant par « / » : refus', () => {
    const avec = (nouveau) => { const o = Buffer.from(base.octets); const c = centraux(o).entrees.find((x) => x.nom === 'docProps/app.xml'); assert.equal(nouveau.length, 'docProps/app.xml'.length); o.write(nouveau, c.p + 46); return o; };
    refus(avec('../../etc/pw.xml'), 'nom_dangereux', /chemin dangereux/);
    refus(avec('/ocProps/app.xml'), 'nom_dangereux', /chemin dangereux/);
    assert.equal(nomSur('xl/worksheets/sheet1.xml'), true); assert.equal(nomSur('a/../b'), false); assert.equal(nomSur('/x'), false); assert.equal(nomSur('x\\..\\y'), false); assert.equal(nomSur('a..b'), true);
  });

  test('1.10 plus de 10 Mo, plus de 2 000 entrées, fichier qui n\'est pas un classeur, zip abîmé : refus', () => {
    refus(Buffer.alloc(10 * 1024 * 1024 + 1), 'fichier_trop_gros', /plus de 10 Mo/);
    const beaucoup = zipper(Array.from({ length: 2001 }, (_, i) => [`e${i}.xml`, '<a/>']));
    refus(beaucoup, 'trop_d_entrees', /trop d'éléments/);
    refus(Buffer.from('Ceci n\'est pas un classeur Excel, juste du texte assez long pour dépasser vingt-deux octets.'), 'zip_invalide', /n'est pas un classeur Excel/);
    refus(zipper([['a.txt', 'bonjour']]), 'pas_un_classeur', /n'est pas un classeur Excel/);
    const abime = Buffer.from(base.octets); const c = centraux(abime).entrees.find((x) => x.nom === 'xl/styles.xml'); abime.writeUInt32LE(0x12345678, c.p + 16); // somme de contrôle fausse
    refus(abime, 'zip_invalide', /abîmé/);
  });

  test('1.10 déclaration de type de document ou d\'entité (DTD, ENTITY), instruction de feuille de style, XML mal formé, feuille de plus de 8 Mo : refus', () => {
    const sur = (nom, f) => retoucher(base.octets, (n, t) => (n === nom ? f(t) : undefined));
    const doctype = '<!DOCTYPE x [<!ENTITY a "bombe">]>';
    refus(sur('xl/worksheets/sheet1.xml', (t) => t.replace('?>', `?>${doctype}`)), 'xml_piege', /DTD ou entité/);
    refus(sur('xl/styles.xml', (t) => t.replace('?>', `?>${doctype}`)), 'xml_piege', /DTD ou entité/);
    refus(sur('xl/workbook.xml', (t) => t.replace('?>', '?><?xml-stylesheet href="x.xsl"?>')), 'xml_piege', /feuille de style/);
    refus(sur('xl/worksheets/sheet1.xml', (t) => t.replace('</sheetData>', '</sheetDat>')), 'xml_invalide', /mal formée/);
    refus(sur('xl/worksheets/sheet1.xml', (t) => t.replace('</worksheet>', ' '.repeat(8 * 1024 * 1024 + 1) + '</worksheet>')), 'xml_trop_gros', /plus de 8 Mo/);
    // un commentaire XML ordinaire reste accepté
    assert.ok(lireClasseur(sur('xl/worksheets/sheet1.xml', (t) => t.replace('?>', '?><!-- note -->'))).lignes.length > 100);
  });

  test('1.10 une pièce en UTF-16 : refus (on ne sait pas la réécrire sans abîmer sa déclaration)', () => {
    const utf16 = zipper([...extraire(base.octets).entries()].map(([n, t]) => (n === 'xl/styles.xml' ? [n, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')])] : [n, t])));
    refus(utf16, 'xml_utf16', /UTF-16/);
  });
});
