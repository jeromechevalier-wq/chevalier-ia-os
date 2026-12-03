// PR 7a : tri du format et lecture du Factur-X (critères 7a.1, 7a.2, 7a.3, 7a.5). Aucun appel réseau, exemples inventés.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { trierFormat, analyserFichier, FORMATS } from '../functions/src/base/lecture-factures/format.js';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { lireXmlSur, ErreurXml, TAILLE_MAX_XML } from '../functions/src/base/lecture-factures/xml-sur.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

const TEXTE_FACTURE = 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR';

describe('PR 7a : format et Factur-X', () => {
  test('7a.1 Factur-X : le XML intégré au PDF est lu sans appel à l\'IA (en-tête, lignes, totaux)', async () => {
    const octets = pdf({ texte: TEXTE_FACTURE, joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('en16931') }] });
    const r = await analyserFichier({ nom: 'facture.pdf', octets });
    assert.equal(r.format, FORMATS.FACTURX);
    assert.equal(r.lecture.profil, 'EN 16931');
    assert.equal(r.lecture.lignes_a_lire_comme_pdf, false);
    assert.equal(r.lecture.entete.numero, 'FA-2026-0042');
    assert.equal(r.lecture.entete.date, '2026-11-15');
    assert.equal(r.lecture.entete.fournisseur, 'Fournisseur Exemple SARL');
    assert.equal(r.lecture.entete.total_ttc, 120);
    assert.equal(r.lecture.entete.iban, 'FR7612345678901234567890123');
    assert.equal(r.lecture.lignes.length, 2);
    assert.deepEqual(r.lecture.lignes[0], { numero: '1', designation: 'Tube cuivre 16 mm', reference: 'TC16', quantite: 10, unite: 'C62', prix_unitaire_ht: 6, tva_taux: 20, total_ht: 60 });
    assert.deepEqual(reseau, []);
  });

  test('7a.1 (V1) un XML seul (UBL ou CII) et une image sont « non lus en V1 », sans lecture', async () => {
    const xml = await trierFormat({ nom: 'facture.xml', octets: new TextEncoder().encode(xmlFacturX()) });
    assert.equal(xml.format, FORMATS.NON_LU_V1);
    const img = await trierFormat({ nom: 'scan.jpg', octets: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]) });
    assert.equal(img.format, FORMATS.NON_LU_V1);
  });

  test('7a.1 (tri) PDF texte (au moins 40 caractères) et PDF scanné (sans texte)', async () => {
    assert.equal((await trierFormat({ nom: 'a.pdf', octets: pdf({ texte: TEXTE_FACTURE }) })).format, FORMATS.PDF_TEXTE);
    assert.equal((await trierFormat({ nom: 'b.pdf', octets: pdf({ texte: 'trop court' }) })).format, FORMATS.PDF_SCANNE);
    assert.equal((await trierFormat({ nom: 'c.pdf', octets: pdf({ texte: '' }) })).format, FORMATS.PDF_SCANNE);
  });

  test('7a.2 Factur-X MINIMUM et BASIC WL : en-tête lu, lignes « à lire comme un PDF »', async () => {
    for (const [profil, nom] of [['minimum', 'MINIMUM'], ['basicwl', 'BASIC WL']]) {
      const octets = pdf({ texte: TEXTE_FACTURE, joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX(profil) }] });
      const r = await analyserFichier({ nom: 'f.pdf', octets });
      assert.equal(r.format, FORMATS.FACTURX);
      assert.equal(r.lecture.profil, nom);
      assert.equal(r.lecture.entete.numero, 'FA-2026-0042');
      assert.equal(r.lecture.entete.total_ttc, 120);
      assert.equal(r.lecture.lignes_a_lire_comme_pdf, true);
      assert.deepEqual(r.lecture.lignes, []);
      assert.match(r.lecture.raison_lignes, new RegExp(nom));
    }
  });

  test('7a.3 XML piégé (DTD, entité externe) refusé sans aucun appel réseau', async () => {
    const piege = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY secret SYSTEM "http://exemple.test/vole">]><rsm:CrossIndustryInvoice xmlns:rsm="urn:x">&secret;</rsm:CrossIndustryInvoice>';
    assert.throws(() => lireXmlSur(piege), (e) => e instanceof ErreurXml && e.code === 'xml_piege');
    assert.throws(() => lireFacturX(piege), (e) => e.code === 'xml_piege');
    // Même piège dans un PDF (PR 7b, « l'outil avertit, il ne bloque pas ») : le XML douteux est IGNORÉ (jamais lu), le PDF lisible reste lu comme un PDF, avec un avertissement `xml_ignore`.
    const r = await analyserFichier({ nom: 'f.pdf', octets: pdf({ texte: TEXTE_FACTURE, joints: [{ nom: 'factur-x.xml', contenu: piege }] }) });
    assert.equal(r.format, FORMATS.PDF_TEXTE);
    assert.equal(r.xml_ignore.code, 'xml_piege');
    assert.equal(r.xml_ignore.nom, 'factur-x.xml');
    assert.equal(r.lecture, undefined);
    // Un commentaire reste permis.
    assert.ok(lireXmlSur('<a><!-- ok --><b>1</b></a>').a);
    assert.deepEqual(reseau, []);
  });

  test('7a.3 XML trop gros refusé (taille maximale)', () => {
    const gros = `<a>${'x'.repeat(TAILLE_MAX_XML)}</a>`;
    assert.throws(() => lireXmlSur(gros), (e) => e.code === 'xml_trop_gros');
  });

  test('7a.5 un fichier .pdf sans %PDF- est classé « type non enregistré »', async () => {
    const r = await trierFormat({ nom: 'facture.pdf', octets: new TextEncoder().encode('Ceci est du texte, pas un PDF.') });
    assert.equal(r.format, FORMATS.TYPE_NON_ENREGISTRE);
    const r2 = await trierFormat({ nom: 'x.pdf', type_mime: 'application/pdf', octets: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]) });
    assert.equal(r2.format, FORMATS.TYPE_NON_ENREGISTRE);
    assert.equal((await trierFormat({ nom: 'x.docx', octets: new Uint8Array([1, 2, 3]) })).format, FORMATS.TYPE_NON_ENREGISTRE);
  });

  test('7a.5 (garde) un PDF abîmé est classé « illisible », sans planter', async () => {
    const r = await trierFormat({ nom: 'x.pdf', octets: new TextEncoder().encode('%PDF-1.4 abîmé sans structure') });
    assert.equal(r.format, FORMATS.PDF_ILLISIBLE);
  });
});
