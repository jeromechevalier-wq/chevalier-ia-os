// A13 (14/12/2026) : un document que la lecture reconnaît clairement comme NON facture (relevé, devis, bon de livraison seul, courrier, publicité) n'affiche PAS les alertes de facture :
// UNE ligne grise explicative avec son ⓘ, partout pareil (écran Examiner, liste, carte, assistant). Dans le doute, c'est une facture. Un test par critère, nom commençant par son numéro.
// Données fictives (exemple.test) : aucune donnée réelle. Les écrans sont vus dans un navigateur par la session principale (captures de la PR).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { controlerFacture, alertesAffichees, pointsAffiches, synthese, problemeLecture } from '../js/modules/achatsfactures/controles.js';
import { niveauPastille, calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { documentNonFacture, pastillesCarte, TEXTES_NON_FACTURE } from '../js/modules/achatsfactures/logique.js';
import { lire_facture_achat } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, donneesDeBase, F1, EMAIL } from './_achats-essai.js';
import { IDENT } from './_donnees-achatsfactures.js';

const lire = (f) => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
const VIDE = { nom: null, siret: null, siren: null, adresse: null };
/** Un document lu sans rien de facture : ni numéro, ni montant, ni fournisseur, aucune ligne. */
const document = (o = {}) => ({
  id: 'd1', statut: 'a_valider', type_document: 'facture', lignes_etat: 'non_lues', lignes_somme_ht: null, extraction_erreur: null, numero: null, date_facture: null, fournisseur: null, fournisseur_siren: null,
  montant_ht: null, montant_tva: null, montant_ttc: null, created_at: '2026-12-10T08:00:00Z', iban_normalise: null,
  extraction: { source: 'texte_openrouter', fournisseur: { ...VIDE }, destinataire: { nom: null }, numero: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, iban: null }, ...o,
});
const facture = (o = {}) => document({ numero: 'N-1', fournisseur: 'Matériaux Essai', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', ...o });

describe('A13 document qui n’est pas une facture', () => {
  test('N1 un document sans numéro, sans montant, sans fournisseur et sans ligne n’a qu’UN contrôle, gris, avec son ⓘ : aucune alerte rouge ni orange', () => {
    const c = controlerFacture(document(), [], [], IDENT);
    assert.equal(c.length, 1);
    assert.equal(c[0].etat, 'indisponible');
    assert.equal(c[0].phrase, TEXTES_NON_FACTURE.phrase);
    assert.ok(c[0].bulle.length > 20);
    assert.deepEqual(alertesAffichees(c), []);
    assert.deepEqual(pointsAffiches(c), []);
    assert.match(TEXTES_NON_FACTURE.phrase, /ne semble pas être une facture/);
  });
  test('N2 dans le doute, c’est une facture : un seul indice (numéro, montant, fournisseur, SIREN, avoir, ligne, lignes illisibles) garde les 7 contrôles (Contrôles 1 : + « Numéro et date »)', () => {
    const indices = [document({ numero: 'A-1' }), document({ montant_ttc: 12 }), document({ fournisseur: 'Bois Essai' }), document({ fournisseur_siren: '123456789' }),
      document({ extraction: { ...document().extraction, montant_ht: 5 } }), document({ extraction: { ...document().extraction, fournisseur: { ...VIDE, siret: '12345678900011' } } }),
      document({ extraction: { ...document().extraction, fournisseur: { ...VIDE, tva_ue: 'PL1234567890' } } }), document({ type_document: 'avoir' }), document({ lignes_etat: 'lues' }), document({ montant_ttc: 0 })];
    for (const f of indices) { assert.equal(documentNonFacture(f, []), false); assert.equal(controlerFacture(f, [], [], IDENT).length, 7); }
    assert.equal(controlerFacture(document(), [], [{ position: 1 }], IDENT).length, 7, 'une ligne lue');
    assert.equal(controlerFacture(document(), [], null, IDENT).length, 7, 'lecture des lignes en échec');
  });
  test('N3 une lecture pas faite, en échec ou absente n’est pas « pas une facture » : les messages d’avant sont gardés', () => {
    assert.equal(documentNonFacture(document({ extraction: null }), []), false);
    const echec = document({ extraction_erreur: 'echec' });
    assert.equal(documentNonFacture(echec, []), false);
    assert.equal(problemeLecture(echec), 'Lecture automatique en échec');
    const releve = document({ extraction_erreur: 'Relevé de factures, pas une facture : rien à saisir.' });
    assert.equal(documentNonFacture(releve, []), false);
    assert.equal(problemeLecture(releve), 'Relevé de factures, pas une facture');
    assert.equal(controlerFacture(echec, [], [], IDENT).length, 7);
  });
  test('N4 une vraie facture n’est pas touchée : mêmes contrôles qu’avant, plus « Numéro et date » (Contrôles 1)', () => {
    const c = controlerFacture(facture({ extraction: { ...document().extraction, numero: 'N-1', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: { ...VIDE, nom: 'Matériaux Essai' } } }), [], [{ position: 1 }], IDENT);
    assert.deepEqual(c.map((x) => x.id), ['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'iban', 'lignes']);
  });
  test('N5 la liste : la pastille est grise (jamais « danger »), dit la phrase et porte l’explication ; la ligne reste dans le calcul', () => {
    const p = calculerPastilles([document()], { d1: 0 }, true, true, IDENT).d1;
    assert.equal(p.niveau, 'neutre'); assert.equal(p.rouge, false);
    assert.equal(p.texte, TEXTES_NON_FACTURE.phrase); assert.equal(p.remarque, TEXTES_NON_FACTURE.bulle); assert.equal(p.nonFacture, true);
    assert.equal(p.points, undefined);
    assert.equal(niveauPastille(controlerFacture(document({ statut: 'acceptee' }), [], [], IDENT), document({ statut: 'acceptee' })).texte, 'Facture déjà décidée : rien à contrôler');
  });
  test('N6 la synthèse en haut de « Nos contrôles » dit la même phrase', () => {
    assert.equal(synthese(controlerFacture(document(), [], [], IDENT)), TEXTES_NON_FACTURE.phrase);
  });
  test('N7 la carte du Kanban : « Pas une facture ? » (gris) au lieu de « Informations manquantes » ; une facture sans fournisseur mais avec un numéro garde « Informations manquantes »', () => {
    assert.deepEqual(pastillesCarte(document()), [{ libelle: 'Pas une facture ?', ton: 'neutre' }]);
    assert.deepEqual(pastillesCarte(facture({ fournisseur: null, extraction: { ...document().extraction, numero: 'N-1' } })).map((p) => p.libelle).slice(0, 1), ['Informations manquantes']);
    assert.deepEqual(pastillesCarte(document({ statut: 'refusee' })), []);
  });
  test('N8 l’assistant (lire_facture_achat) rend la même ligne grise, sans alerte : même fonction que l’écran', async () => {
    const donnees = donneesDeBase();
    const f = donnees.factures.find((x) => x.id === F1);
    Object.assign(f, { numero: null, numero_normalise: null, fournisseur_siren: null, fournisseur: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, extraction_erreur: null, lignes_etat: 'non_lues', extraction: { fournisseur: { nom: null, siret: null, siren: null }, destinataire: { nom: null }, numero: null } });
    donnees.lignes_facture = donnees.lignes_facture.filter((l) => l.facture_id !== F1);
    const e = service({ base: fausseBase({ donnees }) });
    const r = await lire_facture_achat.executer({ email: EMAIL, args: { factureId: F1 }, achats: () => e.s });
    assert.deepEqual(r.controles.map((c) => c.id), ['document']);
    assert.equal(r.controles[0].phrase, TEXTES_NON_FACTURE.phrase);
    assert.deepEqual(r.alertes, []);
    assert.equal(r.synthese, TEXTES_NON_FACTURE.phrase);
  });
  test('N9 une seule définition : aucun autre fichier du module ne recopie la détection, tous passent par documentNonFacture', () => {
    const sources = ['ecran.js', 'examiner.js', 'pastilles.js', 'controles.js', 'logique.js'].map((n) => [n, lire(`js/modules/achatsfactures/${n}`)]);
    for (const [n, t] of sources) if (n !== 'logique.js') assert.doesNotMatch(t, /function documentNonFacture|const documentNonFacture/, n);
    assert.match(lire('js/modules/achatsfactures/controles.js'), /documentNonFacture\(f, lignes\)/);
    assert.match(lire('js/modules/achatsfactures/logique.js'), /documentNonFacture\(f\)\) p\.push/);
    assert.match(lire('functions/src/base/assistant-achats.js'), /controlerFacture\((f|controlee), ctx\.meme/);
  });
});
