// Module Achats « Factures » (13/12/2026) : un fournisseur d'un autre pays de l'UE n'a ni SIREN ni SIRET ; son n° de TVA intracommunautaire est son identifiant.
// Contrôle « SIRET du fournisseur » gris (jamais rouge), « Doublon » et « IBAN » qui marchent avec ce n° (même fournisseur = même n° de TVA), écran, liste et assistant alignés.
// DÉPÔT PUBLIC : sociétés, n° de TVA, IBAN inventés ; aucune valeur d'une vraie facture.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { expect } from './_expect-achatsfactures.js';
import { controleSiret, controleDoublon, controleIban, controlerFacture, tvaUeDe, numeroFournisseurAffiche, synthese } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { creerDonneesExaminer, lireContenuFiche } from '../js/modules/achatsfactures/donnees-examiner.js';
import { EXPLICATIONS } from '../js/modules/achatsfactures/explications.js';
import { IDENT } from './_donnees-achatsfactures.js';

const TVA = 'PL1234567890'; const AUTRE_TVA = 'PL0987654321';
const IBAN_A = 'DE89370400440532013000'; const IBAN_B = 'FR1420041010050500013M02606';
const fournisseurUe = (o = {}) => ({ nom: 'Exemple Sp. z o.o.', siret: null, siren: null, adresse: null, tva_ue: TVA, tva: TVA, ...o });
const extr = (o = {}) => ({ fournisseur: fournisseurUe(), destinataire: { nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: IDENT.siren }, numero: 'F1', date_facture: '2026-11-18', montant_ht: 100, montant_tva: 20, montant_ttc: 120, origine_identifiant: 'tva_ue', ...o });
const fac = (id, o = {}) => ({ id, statut: 'a_valider', type_document: 'facture', fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: null, numero: 'F1', numero_normalise: 'F1', date_facture: '2026-11-18', montant_ht: 100, montant_ttc: 120,
  iban_normalise: IBAN_A, extraction: extr(), extraction_erreur: null, lignes_etat: 'lues', lignes_somme_ht: 100, ...o });

describe('1. Le contrôle « SIRET du fournisseur » pour un fournisseur de l\'UE', () => {
  test('1.1 gris, ni rouge ni orange : « Fournisseur de l\'UE : n° de TVA … », sans motif exigé', () => {
    const c = controleSiret(extr());
    expect(c.etat).toBe('indisponible'); expect(c.aConfirmer).toBe(undefined);
    expect(c.phrase).toBe('Fournisseur de l’UE : n° de TVA PL1234567890');
    expect(c.bulle).toMatch(/ni SIREN ni SIRET/);
  });
  test('1.2 sans n° de TVA lisible : toujours rouge « Ni SIREN ni SIRET » (rien n\'est inventé)', () => {
    expect(controleSiret(extr({ fournisseur: fournisseurUe({ tva_ue: null, tva: null }) })).etat).toBe('anomalie');
    expect(controleSiret(extr({ fournisseur: fournisseurUe({ tva_ue: 'FR25900000019' }) })).etat).toBe('anomalie'); // un n° français n'est jamais un identifiant « UE »
    expect(tvaUeDe(extr({ fournisseur: fournisseurUe({ tva_ue: 'pl 123.456.78.90' }) }))).toBe('PL1234567890');
  });
  test('1.3 un SIRET ou un SIREN lu passe avant le n° de TVA', () => {
    expect(controleSiret(extr({ fournisseur: fournisseurUe({ siren: '900000019' }) })).etat).toBe('ok'); // Contrôles 1 : un SIREN valide seul est vert
    expect(controleSiret(extr({ fournisseur: fournisseurUe({ siret: '90000001900019' }) })).phrase).toMatch(/SIRET lu/);
  });
  test('1.4 SIREN lu ailleurs que sur un SIRET : la phrase dit d\'où il vient ; avertissements de lecture repris', () => {
    const f = { nom: 'X', siret: null, siren: '900000019', adresse: null, tva: 'FR25900000019' };
    // Contrôles 1 (22/12/2026) : vert « SIREN lu : … », la précision d'origine est gardée ; avec un doute sur les numéros, orange avec les mots d'avant.
    expect(controleSiret(extr({ fournisseur: f, origine_identifiant: 'siren_pied' })).phrase).toBe('SIREN lu : 900000019 (lu dans les mentions légales)');
    expect(controleSiret(extr({ fournisseur: f, origine_identifiant: 'tva_deduit' })).phrase).toBe('SIREN lu : 900000019 (déduit du n° de TVA FR25900000019)');
    expect(controleSiret(extr({ fournisseur: f, origine_identifiant: undefined })).phrase).toBe('SIREN lu : 900000019'); // valeur écrite
    expect(controleSiret(extr({ fournisseur: f, origine_identifiant: 'siren_pied', avertissements: ['identifiants_differents'] })).phrase).toMatch(/^SIREN seul : agence à vérifier \(lu dans les mentions légales\)/);
    expect(controleSiret(extr({ fournisseur: f, origine_identifiant: 'siren_pied', avertissements: ['identifiants_differents'] })).phrase).toMatch(/Deux SIREN différents sur la facture : à vérifier/);
  });
  test('1.5 la synthèse ne compte pas ce gris comme un point, et la fenêtre « Nos contrôles » le dit', () => {
    const controles = controlerFacture(fac('a'), [], [{ position: 1 }], IDENT);
    expect(controles.find((c) => c.id === 'siret').etat).toBe('indisponible');
    expect(synthese(controles)).not.toMatch(/anomalie/);
    expect(EXPLICATIONS.siret.quoi).toMatch(/autre pays de l’UE/);
  });
});

describe('2. « Doublon » et « IBAN » avec le n° de TVA (même fournisseur = même n° de TVA)', () => {
  const acceptee = (o = {}) => fac('x', { statut: 'acceptee', numero: 'F1', numero_normalise: 'F1', tva_ue: TVA, ...o });
  test('2.1 doublon : même n° de TVA et même numéro qu\'une facture acceptée = rouge ; autre n° de TVA = pas de doublon', () => {
    expect(controleDoublon(fac('a'), [acceptee()]).etat).toBe('anomalie');
    expect(controleDoublon(fac('a'), [acceptee({ tva_ue: AUTRE_TVA })]).etat).toBe('ok');
    expect(controleDoublon(fac('a'), [acceptee({ statut: 'a_valider' })]).etat).toBe('alerte');
  });
  test('2.2 sans aucun identifiant : « Non contrôlé », même cause que la ligne « SIRET du fournisseur » (Contrôles 1)', () => {
    const f = fac('a', { extraction: extr({ fournisseur: fournisseurUe({ tva_ue: null, tva: null }) }) });
    expect(controleDoublon(f, [acceptee()])).toMatchObject({ etat: 'indisponible', suit: 'siret' });
  });
  test('2.3 IBAN : comparé aux factures acceptées du même n° de TVA', () => {
    const f = fac('a');
    expect(controleIban(f, [acceptee({ id: 'a1', numero_normalise: 'N1', date_facture: '2026-01-01', iban_normalise: IBAN_A }), acceptee({ id: 'a2', numero_normalise: 'N2', date_facture: '2026-02-01', iban_normalise: IBAN_A })]).etat).toBe('ok');
    expect(controleIban(f, [acceptee({ iban_normalise: IBAN_B })])).toMatchObject({ etat: 'alerte', sansMotif: true });
    expect(controleIban(f, [acceptee({ iban_normalise: IBAN_B, tva_ue: AUTRE_TVA })]).phrase).toMatch(/rien à comparer/); // un autre fournisseur ne compte pas
  });
  test('2.4 la liste regroupe par nom puis écarte les factures d\'un AUTRE n° de TVA ; le résultat est celui de la fiche', () => {
    const a = fac('a'); const x = fac('x', { statut: 'acceptee' }); const autre = fac('y', { statut: 'acceptee', extraction: extr({ fournisseur: fournisseurUe({ tva_ue: AUTRE_TVA }) }) });
    const p = calculerPastilles([a, x, autre], {}, true, true, IDENT, null, undefined);
    expect(p.a.niveau).toBe('danger');
    expect(p.a.points.map((q) => q.message).join(' ')).toMatch(/déjà porté par une facture qui compte/);
    const sans = calculerPastilles([a, autre], {}, true, true, IDENT, null, undefined);
    expect(JSON.stringify(sans.a.points ?? [])).not.toMatch(/déjà porté par une facture qui compte/);
    // facture acceptée dont l'analyse n'est pas lue (liste légère) : le n° de TVA est inconnu, le nom suffit
    const { extraction: _e, ...legere } = x;
    expect(calculerPastilles([a, legere], {}, true, true, IDENT, null, undefined).a.niveau).toBe('danger');
  });
});

describe('3. L\'écran : lecture des factures du même n° de TVA', () => {
  const faux = (lignes, tronque = false) => { const appels = []; return { appels, client: { lire: async (table, opts) => { appels.push({ table, opts }); return { tronque, lignes }; } }, actions: {} }; };
  const bruit = [
    { id: 'u1', fournisseur: 'EXEMPLE Sp. z o.o.', fournisseur_siren: null, extraction: extr(), statut: 'acceptee' },
    { id: 'u2', fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: null, extraction: extr({ fournisseur: fournisseurUe({ tva_ue: AUTRE_TVA }) }), statut: 'acceptee' },
    { id: 'u3', fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: '900000019', extraction: extr(), statut: 'acceptee' },
    { id: 'u4', fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: null, extraction: {}, statut: 'acceptee' },
  ];
  test('3.1 listerMemeTvaUe : même nom, sans SIREN, même n° de TVA seulement ; l\'analyse n\'est pas rendue ; liste coupée : null', async () => {
    const { client, actions, appels } = faux(bruit);
    const dn = creerDonneesExaminer({ client, actions });
    const r = await dn.listerMemeTvaUe(TVA, 'Exemple Sp. z o.o.', 'a');
    expect(r.map((a) => a.id)).toEqual(['u1', 'u4']); // u2 : AUTRE n° de TVA connu, écartée ; u3 : a un SIREN ; u4 : ancienne facture sans n° de TVA lu, gardée (jamais de faux « Aucun »)
    expect(r[0].extraction).toBe(undefined); expect(r[0].tva_ue).toBe(TVA); expect(r[1].tva_ue).toBe(undefined);
    expect(appels[0].opts.colonnes).toContain('extraction');
    expect(await creerDonneesExaminer({ client: faux([], true).client, actions }).listerMemeTvaUe(TVA, 'Exemple Sp. z o.o.', 'a')).toBeNull();
    expect(await dn.listerMemeTvaUe(TVA, '  ', 'a')).toEqual([]);
  });
  test('3.1b B1 : ancienne facture acceptée sans n° de TVA lu, même nom et même numéro : « Doublon » rouge, jamais un faux « Aucun »', async () => {
    const ancienne = { id: 'old', statut: 'acceptee', numero: 'F1', numero_normalise: 'F1', fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: null, extraction: { numero: 'F1' }, iban_normalise: null };
    const dn = creerDonneesExaminer({ ...faux([ancienne]), });
    const memes = await dn.listerMemeTvaUe(TVA, 'Exemple Sp. z o.o.', 'a');
    expect(memes.map((a) => a.id)).toEqual(['old']);
    expect(controleDoublon(fac('a'), memes).etat).toBe('anomalie');
  });
  test('3.2 la fiche : « même contenu » compare avec les factures de même n° de TVA (comme avec un SIREN)', async () => {
    const dn = { lireLignesContenu: async (ids) => new Map(ids.map((id) => [id, []])), lireTestFacture: async () => new Set(), listerMemeNom: async () => assert.fail('le nom ne sert pas : le n° de TVA a donné la liste') };
    const f = fac('a', { montant_ht: 100, montant_ttc: 120 });
    const r = await lireContenuFiche(dn, f, [{ id: 'u1', statut: 'acceptee', type_document: 'facture', montant_ht: 100, montant_ttc: 120 }], false);
    expect(r.voisines.map((a) => a.id)).toEqual(['u1']);
    expect((await lireContenuFiche(dn, f, null, false)).raison).toBe('trop');
  });
});

describe('4. Le champ « SIRET lu » de la fiche (I8)', () => {
  test('4.1 n° de TVA de l\'UE montré dans les deux cas (avec ou sans la vue des corrections), SIREN lu ailleurs, jamais « – » quand un n° est connu', () => {
    const vide = { fournisseur_siret_affiche: null, fournisseur_siren_affiche: null };
    expect(numeroFournisseurAffiche(fac('a'), null)).toBe('n° de TVA PL1234567890 (UE)');
    expect(numeroFournisseurAffiche(fac('a'), vide)).toBe('n° de TVA PL1234567890 (UE)');
    expect(numeroFournisseurAffiche(fac('a'), { ...vide, fournisseur_siren_affiche: '900000019' })).toBe('900000019');
    expect(numeroFournisseurAffiche(fac('a', { extraction: extr({ fournisseur: fournisseurUe({ tva_ue: null, siren: '900000019' }) }) }), vide)).toBe('SIREN 900000019');
    expect(numeroFournisseurAffiche(fac('a', { extraction: extr({ fournisseur: fournisseurUe({ tva_ue: null }) }) }), vide)).toBe(undefined);
  });
  test('4.2 « deux numéros possibles » est dit dans la phrase (jamais seulement « Ni SIREN ni SIRET »)', () => {
    const c = controleSiret(extr({ fournisseur: fournisseurUe({ tva_ue: null }), avertissements: ['identifiant_ambigu:siren'] }));
    expect(c.etat).toBe('anomalie'); expect(c.phrase).toMatch(/deux numéros possibles sur la facture : à vérifier/);
  });
});
