// Lecture des factures : un « SIREN : 9 chiffres » écrit côté vendeur est lu (consigne, mise en forme, filet de code sur le texte), jamais celui du client. Aucun appel réseau : faux client IA, valeurs inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, sirenEcritDansLeTexte, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';

const SIREN_FOURNISSEUR = '552100554';   // clé juste, inventé
const ESPACE = { siren: '123456782', siret: '12345678200010', noms: ['Atelier Fictif'] };
const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => {
    const r = reponses[vus.push(d) - 1];
    assert.ok(r !== undefined, 'appel IA de trop');
    return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele };
  } };
};

describe('SIREN écrit côté vendeur', () => {
  test('S1 la consigne demande la clé "siren" du fournisseur', () => assert.match(CONSIGNE_LECTURE, /clé "siren"/));
  test('S2 un SIREN lu (clé juste) est gardé quand il n\'y a pas de SIRET', () => {
    const { scan } = mettreEnForme({ ...BASE, siret: null, siren: SIREN_FOURNISSEUR }, { espace: ESPACE });
    assert.equal(scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
    assert.equal(scan.extraction.fournisseur.siret, null);
  });
  test('S3 un SIREN de 9 chiffres rendu dans "siret" est gardé aussi', () => {
    assert.equal(mettreEnForme({ ...BASE, siret: '552 100 554' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
  });
  test('S4 le SIREN du client n\'est jamais gardé', () => {
    assert.equal(mettreEnForme({ ...BASE, siren: ESPACE.siren }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null);
    assert.equal(mettreEnForme({ ...BASE, siren: '552100555' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, null, 'clé fausse');
  });
  test('S5 un SIRET de 14 chiffres garde la priorité', () => {
    assert.equal(mettreEnForme({ ...BASE, siret: '55210055400013', siren: '123456782' }, { espace: ESPACE }).scan.extraction.fournisseur.siren, '552100554');
  });
  test('S6 filet de code : « SIREN : … » dans le texte', () => {
    assert.equal(sirenEcritDansLeTexte('SIREN : 552 100 554 | Atelier', [ESPACE.siren]), SIREN_FOURNISSEUR);
    assert.equal(sirenEcritDansLeTexte('SIREN : 552100554 ; SIREN : 123456782', [ESPACE.siren]), null, 'deux numéros : celui du client, pas de choix');
    assert.equal(sirenEcritDansLeTexte('SIREN : 123456782', [ESPACE.siren]), null, 'celui du client');
    assert.equal(sirenEcritDansLeTexte('SIREN : 552100554', []), null, 'aucun SIREN du client connu');
    assert.equal(sirenEcritDansLeTexte('SIREN : 5521005540013', [ESPACE.siren]), null, 'pas au milieu d\'une suite de chiffres');
  });
  test('S7 lecture complète : l\'IA ne rend rien, le texte du PDF porte le SIREN', async () => {
    const client = faux({ ...BASE, siret: null });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Facture exemple SIREN : ${SIREN_FOURNISSEUR} Facturer à Atelier Fictif `.repeat(2), image: false }) }, client, espace: ESPACE });
    assert.equal(r.ok, true);
    assert.equal(r.scan.extraction.fournisseur.siren, SIREN_FOURNISSEUR);
    assert.ok(r.avertissements.includes('siren_lu_dans_le_texte'));
  });
  // Non-régression : ce qui est déjà lu ne change pas.
  test('S8 un SIRET lu par l\'IA n\'est jamais remplacé par le texte', async () => {
    const client = faux({ ...BASE, siret: '55210055400013' });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple SIREN : 732829320 Atelier Fictif '.repeat(2), image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siret, '55210055400013');
    assert.equal(r.scan.extraction.fournisseur.siren, '552100554');
    assert.ok(!r.avertissements.includes('siren_lu_dans_le_texte'));
  });
  test('S9 le SIREN du client imprimé seul : rien n\'est gardé comme fournisseur', async () => {
    const client = faux({ ...BASE, siret: null });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: `Facture exemple Facturer à Atelier Fictif SIREN : ${ESPACE.siren} `.repeat(2), image: false }) }, client, espace: ESPACE });
    assert.equal(r.scan.extraction.fournisseur.siren, null);
  });
  test('S10 facture à image d\'en-tête sans SIREN écrit : le second regard (image) part toujours', async () => {
    const client = faux({ ...BASE, siret: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: '55210055400013', siren: null, adresse: null } });
    const r = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple '.repeat(5), image: true }) }, client, espace: ESPACE });
    assert.equal(client.vus.length, 2);
    assert.equal(r.scan.extraction.fournisseur.siret, '55210055400013');
  });
});
