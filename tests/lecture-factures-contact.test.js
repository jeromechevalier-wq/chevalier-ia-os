// B3 (22/12/2026) : le contact du fournisseur lu sur la facture (lecture commune). Aucun appel réseau ; tout est inventé (contact d'exemple, montants de 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, contactSur, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';

const BASE = Object.freeze({ fournisseur: 'Négoce Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const CONTACT = Object.freeze({ nom: 'Contact exemple', fonction: 'chargé de clientèle', telephone: '04 00 00 00 00', email: 'contact@exemple.test' });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const ESPACE = Object.freeze({ siren: '100000009', noms: ['Client Exemple'] });

describe('K1. Contact du fournisseur : lecture commune', () => {
  test('K1.1 la consigne demande la clé contact_fournisseur, la personne désignée par le VENDEUR, jamais le client, rien d\'inventé', () => {
    assert.match(CONSIGNE_LECTURE, /"contact_fournisseur" : \{"nom":texte ou null,"fonction":texte ou null,"telephone":texte ou null,"email":texte ou null\}/);
    assert.match(CONSIGNE_LECTURE, /la personne DE L'ENTREPRISE DU VENDEUR qui suit ce client/);
    assert.match(CONSIGNE_LECTURE, /ni un tiers \(transporteur, chauffeur, affactureur\)/);
    assert.match(CONSIGNE_LECTURE, /jamais le client ni une personne du client/);
    assert.match(CONSIGNE_LECTURE, /jamais le standard/);
    assert.match(CONSIGNE_LECTURE, /n'invente rien/);
  });
  test('K1.2 contactSur : longueurs bornées, téléphone tel qu\'imprimé, e-mail gardé seulement s\'il a une forme simple ; tout vide → null', () => {
    assert.deepEqual(contactSur(CONTACT), CONTACT);
    assert.equal(contactSur({ nom: 'x'.repeat(300) }).nom.length, 200);
    assert.equal(contactSur({ nom: 'Contact exemple', fonction: 'f'.repeat(100) }).fonction.length, 80);
    assert.equal(contactSur({ nom: 'Contact exemple', telephone: '04 00 00 00 00 / 04 00 00 00 01 / 04 00 00 00 02' }).telephone, null, 'plus de 40 caractères : jamais coupé, pas gardé');
    assert.equal(contactSur({ telephone: '04.00.00.00.00' }).telephone, '04.00.00.00.00', 'aucune mise en forme');
    assert.deepEqual(contactSur({ nom: 'Contact exemple', email: 'pas une adresse' }), { nom: 'Contact exemple', fonction: null, telephone: null, email: null });
    assert.equal(contactSur({ email: 'pas-une-adresse' }), null);
    assert.equal(contactSur({ nom: ' ', fonction: null, telephone: '', email: null }), null);
    assert.equal(contactSur(null), null);
    assert.equal(contactSur('Contact exemple'), null);
  });
  test('K1.3 la clé n\'est rangée que si la lecture la porte (même à null : cherché, rien d\'écrit) ; sans la clé, l\'extraction est EXACTEMENT celle d\'avant', () => {
    assert.deepEqual(mettreEnForme({ ...BASE, contact_fournisseur: CONTACT }).scan.extraction.contact_fournisseur, CONTACT);
    const vide = mettreEnForme({ ...BASE, contact_fournisseur: null }).scan.extraction;
    assert.ok(Object.hasOwn(vide, 'contact_fournisseur'));
    assert.equal(vide.contact_fournisseur, null);
    assert.equal(mettreEnForme({ ...BASE, contact_fournisseur: { nom: null, fonction: null, telephone: null, email: null } }).scan.extraction.contact_fournisseur, null);
    const sans = mettreEnForme(BASE).scan.extraction;
    assert.ok(!Object.hasOwn(sans, 'contact_fournisseur'), 'pas cherché : clé absente');
    // Même extraction, clé mise à part : rien d'autre ne change.
    const { contact_fournisseur: _c, ...reste } = mettreEnForme({ ...BASE, contact_fournisseur: CONTACT }).scan.extraction;
    assert.deepEqual(reste, sans);
  });
  test('K1.4 lecture inversée ou fournisseur écarté (c\'est le client) : le contact lu n\'est PAS gardé', () => {
    const ecarte = mettreEnForme({ ...BASE, fournisseur: 'Client Exemple', contact_fournisseur: CONTACT }, { espace: ESPACE }).scan.extraction;
    assert.ok(ecarte.fournisseur_ecarte, 'le fournisseur lu est le client');
    assert.ok(!Object.hasOwn(ecarte, 'contact_fournisseur'));
    const inverse = mettreEnForme({ ...BASE, fournisseur: 'Client Exemple', destinataire: { nom: 'Négoce Exemple', siren: '200000008' }, contact_fournisseur: CONTACT }, { espace: ESPACE }).scan.extraction;
    assert.ok(inverse.inversion, 'lecture inversée');
    assert.ok(!Object.hasOwn(inverse, 'contact_fournisseur'));
  });
  test('K1.6 un seul appel à l\'IA, comme avant, sur un PDF texte lu par l\'IA ; le contact lu est rangé', async () => {
    const c = faux({ ...BASE, contact_fournisseur: CONTACT });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: [['Négoce Exemple', 'Facture A1', 'Total 100,00']] }) }, client: c });
    assert.equal(lu.ok, true);
    assert.equal(c.vus.length, 1);
    assert.equal(lu.appels.length, 1, 'le coût de cet appel reste noté comme avant');
    assert.deepEqual(lu.scan.extraction.contact_fournisseur, CONTACT);
  });

  test('R2 une réponse de l\'IA qui n\'est ni null ni un objet (un texte, une liste) : clé absente (« pas cherché »), jamais « pas écrit »', () => {
    for (const v of ['Contact exemple 04 00 00 00 00', 12, ['Contact exemple'], true]) {
      assert.ok(!Object.hasOwn(mettreEnForme({ ...BASE, contact_fournisseur: v }).scan.extraction, 'contact_fournisseur'), JSON.stringify(v));
    }
  });
  test('R3 une fonction seule n\'est pas un contact (même condition que la porte) : null, « pas écrit »', () => {
    assert.equal(contactSur({ fonction: 'chargé de clientèle' }), null);
    assert.equal(mettreEnForme({ ...BASE, contact_fournisseur: { fonction: 'commercial' } }).scan.extraction.contact_fournisseur, null);
  });
  test('R4 garde par le code : un contact au nom du client lu ou de l\'espace n\'est pas gardé ; fournisseur douteux non plus', () => {
    const client = mettreEnForme({ ...BASE, destinataire: { nom: 'Client Destinataire SARL' }, contact_fournisseur: { nom: 'CLIENT DESTINATAIRE', telephone: '04 00 00 00 00' } }).scan.extraction;
    assert.ok(!Object.hasOwn(client, 'contact_fournisseur'), 'nom du destinataire');
    const espace = mettreEnForme({ ...BASE, contact_fournisseur: { nom: 'Client Exemple', email: 'contact@exemple.test' } }, { espace: ESPACE }).scan.extraction;
    assert.ok(!Object.hasOwn(espace, 'contact_fournisseur'), 'nom de l\'espace');
    assert.deepEqual(mettreEnForme({ ...BASE, contact_fournisseur: CONTACT }, { espace: ESPACE }).scan.extraction.contact_fournisseur, CONTACT, 'un autre nom reste gardé');
  });
});
