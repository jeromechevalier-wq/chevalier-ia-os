// Module Achats « Factures » (13/12/2026) : le contrôle « Doublon probable (même contenu) ».
// Cas de départ : deux factures du même fournisseur, de numéros et de dates différents, avec le même total HT et les mêmes lignes de produits : la même commande comptée deux fois.
// DÉPÔT PUBLIC : fournisseurs, numéros, références et montants INVENTÉS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { expect } from './_expect-achatsfactures.js';
import {
  controlerFacture, controleDoublonContenu, candidatsContenu, compterLignesIdentiques, memeReference, referenceCompacte, lignePeriodique, cleNomFournisseur,
  alertesAffichees, pointsAffiches, synthese, controleDoublon, TITRE_DOUBLON_CONTENU,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, idsAComparerContenu, niveauPastille } from '../js/modules/achatsfactures/pastilles.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { IDENT } from './_donnees-achatsfactures.js';

const SIREN = '552100554'; // inventé : seule l'égalité des SIREN compte pour regrouper les factures
const l = (ref, qte, ht, designation = 'Article de quincaillerie', o = {}) => ({ reference_fournisseur: ref, designation, quantite: qte, montant_ht: ht, prix_unitaire_ht: qte ? ht / qte : ht, ...o });
const fac = (id, o = {}) => ({
  id, statut: 'a_valider', type_document: 'facture', fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN, numero: `F-${id}`, numero_normalise: `F-${id}`,
  date_facture: '2026-03-27', montant_ht: 1399, montant_ttc: 1678.8, extraction: {}, extraction_erreur: null, lignes_etat: 'lues', lignes_somme_ht: 1399, ...o,
});

// La paire du 13/12/2026 (valeurs inventées, même forme) : références écrites avec et sans préfixe de lot, deux prix à 1 € d'écart, une ligne gratuite en plus dans la seconde.
const LIGNES_A = [l('4933478888', 4, 400), l('4933478901', 2, 300), l('77120045', 10, 500), l('77120046', 1, 199)];
const LIGNES_B = [l('T022 4933478888', 4, 401), l('T022 4933478901', 2, 299), l('T022 77120045', 10, 500), l('T022 77120046', 1, 199), l('T022 99900001', 1, 0, 'Échantillon offert')];
const A = fac('a', { numero: 'BA038077', numero_normalise: 'BA038077', date_facture: '2026-03-27', statut: 'acceptee' });
const B = fac('b', { numero: 'BA041320', numero_normalise: 'BA041320', date_facture: '2026-05-06' });
const ctx = (voisines, parId) => ({ voisines, lignesVoisines: new Map(Object.entries(parId)) });

describe('référence, lignes, période : les petits outils', () => {
  test('C1 les références se comparent sans espaces, sans casse, sans petit code de lot en tête', () => {
    expect(referenceCompacte(' t022 4933-478 888 ')).toBe('T0224933478888');
    expect(memeReference('T0224933478888', '4933478888')).toBe(true);
    expect(memeReference('4933478888', '4933478888')).toBe(true);
    expect(memeReference('0012345678', '12345678')).toBe(true); // zéros de tête
    expect(memeReference('4933478888', '4933478889')).toBe(false);
    expect(memeReference('91234567', '1234567')).toBe(false); // un chiffre en plus devant n'est pas un code de lot
    expect(memeReference('AB12', 'XAB12')).toBe(false); // trop courte pour être sûre
    expect(memeReference('', '4933478888')).toBe(false);
  });
  test('C2 une ligne de période (abonnement, loyer, « du 01/11 au 30/11 », un mois) ne compte ni pour ni contre', () => {
    for (const d of ['Abonnement fibre', 'Loyer atelier novembre', 'Maintenance du 01/11/2026 au 30/11/2026', 'Forfait mensuel', 'Assurance flotte']) expect(lignePeriodique(d)).toBe(true);
    for (const d of ['Vis inox 6x60', 'Plaque de plâtre BA13', 'Location de nacelle'.replace('Location', 'Nacelle')]) expect(lignePeriodique(d)).toBe(false);
  });
  test('C3 les prix qui diffèrent un peu et la ligne gratuite en plus ne gênent pas : 4 lignes sur 4', () => {
    expect(compterLignesIdentiques(LIGNES_A, LIGNES_B)).toEqual({ identiques: 4, sur: 4 });
  });
  test('C4 une quantité différente n’est pas la même ligne', () => {
    const autre = LIGNES_B.map((x, i) => (i === 0 ? { ...x, quantite: 5 } : x));
    expect(compterLignesIdentiques(LIGNES_A, autre)).toEqual({ identiques: 3, sur: 4 });
  });
  test('C5 clé du nom d’un fournisseur sans SIREN : espaces et majuscules mis à part', () => {
    expect(cleNomFournisseur('  Quincaillerie   EXEMPLE ')).toBe('quincaillerie exemple');
  });
});

describe('le contrôle, cas par cas', () => {
  test('D1 la paire du 13/12 : même total HT exact et 100 % de lignes identiques → ROUGE, avec le n° et la date de l’autre facture', () => {
    const c = controleDoublonContenu(B, [A], ctx([A], { a: LIGNES_A }), LIGNES_B);
    expect(c).toMatchObject({ id: 'doublon_contenu', titre: TITRE_DOUBLON_CONTENU, etat: 'anomalie', sansBlocage: true, autreFactureId: 'a' });
    expect(c.phrase).toBe('Ressemble à la facture BA038077 du 27/03/2026 : 4 lignes sur 4 identiques, même total, déjà acceptée');
  });
  test('D2 vue depuis l’autre côté (la plus ancienne regarde la plus récente) : même résultat', () => {
    const c = controleDoublonContenu(A, [B], ctx([B], { b: LIGNES_B }), LIGNES_A);
    expect(c.etat).toBe('anomalie'); expect(c.autreFactureId).toBe('b'); expect(c.phrase).toContain('BA041320');
  });
  test('D3 comparée à une facture encore « à valider » (le contrôle de n° ne la voyait pas) → alerte aussi', () => {
    const aValider = { ...A, statut: 'a_valider' };
    const c = controleDoublonContenu(B, [aValider], ctx([aValider], { a: LIGNES_A }), LIGNES_B);
    expect(c.etat).toBe('anomalie'); expect(c.phrase).not.toContain('acceptée');
    // le contrôle de n° d'avant, lui, reste muet : n° différent, autre facture à valider seulement
    expect(controleDoublon(B, [aValider]).etat).toBe('ok');
  });
  test('D4 même TTC mais total HT différent, lignes identiques : ORANGE (pas le même total HT exact)', () => {
    const autreHt = { ...A, montant_ht: 1398.5 };
    const c = controleDoublonContenu(B, [autreHt], ctx([autreHt], { a: LIGNES_A }), LIGNES_B);
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('même total TTC');
  });
  test('D5 même total HT mais seulement 3 lignes sur 4 identiques (75 %) : ORANGE', () => {
    const lignesA = [LIGNES_A[0], LIGNES_A[1], LIGNES_A[2], l('55500001', 1, 199)];
    const c = controleDoublonContenu(B, [{ ...A }], ctx([A], { a: lignesA }), LIGNES_B);
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('3 lignes sur 4 identiques');
  });
  test('D6 la moitié des lignes seulement (50 %) : aucune alerte', () => {
    const lignesA = [LIGNES_A[0], LIGNES_A[1], l('55500001', 3, 350), l('55500002', 1, 349)];
    expect(controleDoublonContenu(B, [A], ctx([A], { a: lignesA }), LIGNES_B).etat).toBe('ok');
  });
  test('D7 deux commandes vraiment différentes, même total par hasard : aucune alerte', () => {
    const lignesA = [l('11100001', 5, 700), l('11100002', 2, 699)];
    const c = controleDoublonContenu(B, [A], ctx([A], { a: lignesA }), LIGNES_B);
    expect(c.etat).toBe('ok');
  });
  test('D8 pas le même total : l’autre facture n’est même pas candidate (ses lignes ne sont pas lues)', () => {
    const autre = { ...A, montant_ht: 800, montant_ttc: 960 };
    expect(candidatsContenu(B, [autre])).toEqual([]);
    expect(controleDoublonContenu(B, [autre], ctx([autre], {}), LIGNES_B).etat).toBe('ok');
  });
  test('D9 abonnement mensuel à montant fixe : une seule ligne → jamais d’alerte', () => {
    const m1 = fac('m1', { montant_ht: 120, montant_ttc: 144, date_facture: '2026-10-01', numero: 'M-10', numero_normalise: 'M-10' });
    const m2 = fac('m2', { montant_ht: 120, montant_ttc: 144, date_facture: '2026-11-01', numero: 'M-11', numero_normalise: 'M-11' });
    const lignes1 = [l('ABO-FIBRE', 1, 120, 'Abonnement fibre du 01/10/2026 au 31/10/2026')];
    const lignes2 = [l('ABO-FIBRE', 1, 120, 'Abonnement fibre du 01/11/2026 au 30/11/2026')];
    expect(controleDoublonContenu(m2, [m1], ctx([m1], { m1: lignes1 }), lignes2).etat).toBe('ok');
  });
  test('D10 abonnement à plusieurs lignes référencées (loyer, assurance, option) : les lignes de période ne comptent pas → aucune alerte', () => {
    const m1 = fac('m1', { montant_ht: 450, montant_ttc: 540, date_facture: '2026-10-01', numero: 'L-10', numero_normalise: 'L-10' });
    const m2 = fac('m2', { montant_ht: 450, montant_ttc: 540, date_facture: '2026-11-01', numero: 'L-11', numero_normalise: 'L-11' });
    const lignes = (mois) => [l('LOY-01', 1, 300, `Loyer ${mois}`), l('ASS-01', 1, 100, `Assurance ${mois}`), l('OPT-01', 1, 50, `Option maintenance ${mois}`)];
    expect(controleDoublonContenu(m2, [m1], ctx([m1], { m1: lignes('octobre') }), lignes('novembre')).etat).toBe('ok');
  });
  test('D11 facture à ligne unique : jamais de signe (un seul article en commun ne prouve rien)', () => {
    const u1 = fac('u1', { montant_ht: 500, montant_ttc: 600, numero: 'U-1', numero_normalise: 'U-1' });
    const u2 = fac('u2', { montant_ht: 500, montant_ttc: 600, numero: 'U-2', numero_normalise: 'U-2' });
    const unique = [l('PAL-01', 1, 500, 'Palette de ciment')];
    expect(controleDoublonContenu(u2, [u1], ctx([u1], { u1: unique }), unique).etat).toBe('ok');
  });
  test('D12 lignes sans référence : rien de sûr à comparer, aucune alerte', () => {
    const sans = [l('', 2, 700, 'Fournitures diverses'), l('', 1, 699, 'Main d’œuvre')];
    expect(controleDoublonContenu(B, [A], ctx([A], { a: sans }), sans).etat).toBe('ok');
  });
  test('D13 la même facture déposée deux fois (même n°) : le contrôle d’avant garde sa phrase, le nouveau ne la remplace pas', () => {
    const copie = { ...B, id: 'c', numero: 'BA038077', numero_normalise: 'BA038077' };
    expect(controleDoublon(copie, [A]).phrase).toBe('N° BA038077 déjà accepté');
    const tous = controlerFacture(copie, [A], LIGNES_B, IDENT, { contenu: ctx([A], { a: LIGNES_A }) });
    expect(tous.find((c) => c.id === 'doublon').phrase).toBe('N° BA038077 déjà accepté');
    expect(tous.find((c) => c.id === 'doublon_contenu').etat).toBe('anomalie');
  });
  test('D14 un avoir n’est jamais comparé à une facture (ni l’un ni l’autre sens)', () => {
    const avoir = fac('v', { type_document: 'avoir', montant_ht: 1399, montant_ttc: 1678.8, numero: 'AV-1', numero_normalise: 'AV-1' });
    expect(controleDoublonContenu(avoir, [A], ctx([A], { a: LIGNES_A }), LIGNES_A)).toMatchObject({ etat: 'ok' });
    expect(candidatsContenu(B, [avoir])).toEqual([]);
  });
  test('D15 une facture de test est exclue (voisine de test : ignorée ; facture de test : non comparée, grise)', () => {
    const test_ = { ...A, test: true };
    expect(controleDoublonContenu(B, [test_], ctx([test_], { a: LIGNES_A }), LIGNES_B).etat).toBe('ok');
    const grise = controleDoublonContenu({ ...B, test: true }, [A], ctx([A], { a: LIGNES_A }), LIGNES_B);
    expect(grise.etat).toBe('indisponible'); expect(grise.aConfirmer).toBeUndefined();
  });
  test('D16 donnée manquante : historique illisible, ou lignes illisibles alors qu’une voisine a le même total → gris avec sa raison, jamais vert', () => {
    expect(controleDoublonContenu(B, null, ctx(null, {}), LIGNES_B)).toMatchObject({ etat: 'indisponible', phrase: 'Non comparée : historique du fournisseur illisible' });
    const sansLignes = controleDoublonContenu(B, [A], { voisines: [A], lignesVoisines: null }, LIGNES_B);
    expect(sansLignes.etat).toBe('indisponible'); expect(sansLignes.phrase).toContain('BA038077'); expect(sansLignes.phrase).toContain('lignes non lues');
    expect(controleDoublonContenu(B, [A], ctx([A], { a: LIGNES_A }), []).etat).toBe('indisponible'); // ses propres lignes non lues
  });
  test('D17 plusieurs voisines semblables : la plus proche est citée, les autres comptées', () => {
    const a2 = fac('a2', { numero: 'BA030000', numero_normalise: 'BA030000', date_facture: '2026-02-02' });
    const c = controleDoublonContenu(B, [A, a2], ctx([A, a2], { a: LIGNES_A, a2: LIGNES_A.slice(0, 3) }), LIGNES_B);
    expect(c.autreFactureId).toBe('a'); expect(c.phrase).toContain('(et 1 autre)');
  });
});

describe('cohérence : liste, fiche, synthèse, décision', () => {
  const controles = (f, voisines, parId, lignes) => controlerFacture(f, voisines, lignes, IDENT, { contenu: ctx(voisines, parId) });
  test('E1 sans `contenu` le calcul est celui d’avant (6 contrôles) ; avec, le 7e arrive juste après « Doublon »', () => {
    expect(controlerFacture(B, [A], LIGNES_B, IDENT)).toHaveLength(6);
    const sept = controles(B, [A], { a: LIGNES_A }, LIGNES_B);
    expect(sept).toHaveLength(7);
    expect(sept.map((c) => c.id).slice(3, 5)).toEqual(['doublon', 'doublon_contenu']);
  });
  test('E2 le signe compte comme un point à vérifier dans la synthèse (rouge : « dont 1 anomalie »)', () => {
    const sept = controles(B, [A], { a: LIGNES_A }, LIGNES_B);
    expect(synthese(sept)).toMatch(/à vérifier \(dont 1 anomalie\)/);
  });
  test('E3 l’outil avertit, il ne bloque pas : aucun motif exigé pour accepter (jamais dans les alertes de la décision)', () => {
    const sept = controles(B, [A], { a: LIGNES_A }, LIGNES_B);
    expect(alertesAffichees(sept).some((a) => a.code === 'doublon_contenu')).toBe(false);
    const pts = pointsAffiches(sept).find((p) => p.code === 'doublon_contenu');
    expect(pts).toMatchObject({ niveau: 'rouge', autre: 'a' });
    expect(pts.message.startsWith(TITRE_DOUBLON_CONTENU)).toBe(true);
  });
  test('E4 la pastille de la liste : rouge pour une anomalie, orange pour une alerte, le lien vers l’autre facture est dans les points', () => {
    const p = niveauPastille(controles(B, [A], { a: LIGNES_A }, LIGNES_B), B);
    expect(p).toMatchObject({ niveau: 'danger', rouge: true });
    expect(p.texte).toContain('Anomalie'); expect(p.texte).toContain('BA038077');
    const mien = p.points.find((x) => x.message.startsWith(TITRE_DOUBLON_CONTENU)); // les autres points viennent de l'analyse vide de la fausse facture
    expect(mien).toMatchObject({ rouge: true, autre: 'a' });
    const autreHt = { ...A, montant_ht: 1398.5 };
    const o = niveauPastille(controles(B, [autreHt], { a: LIGNES_A }, LIGNES_B), B);
    expect(o).toMatchObject({ niveau: 'danger', rouge: false }); expect(o.texte).toContain('À vérifier');
  });
  test('E5 une facture sans ressemblance garde sa pastille d’avant ; une pastille verte reste verte avec le 7e contrôle', () => {
    const sept = Array.from({ length: 7 }, (_, i) => ({ id: i === 6 ? 'doublon_contenu' : `x${i}`, titre: 'T', etat: 'ok', phrase: 'ok' }));
    expect(niveauPastille(sept, { statut: 'a_valider', extraction: {}, extraction_erreur: null }).niveau).toBe('ok');
  });
  test('E6 après la décision, les mêmes contrôles : le texte reste, l’état est gardé', () => {
    const decidee = { ...B, statut: 'acceptee' };
    expect(niveauPastille(controles(decidee, [A], { a: LIGNES_A }, LIGNES_B), decidee).texte).toBe('Facture déjà décidée : rien à contrôler');
  });
});

describe('la liste : même calcul que la fiche, lignes lues seulement pour les factures concernées', () => {
  const vue = (f, extra = {}) => ({ ...f, ...extra });
  const nb = () => ({});
  // les fausses factures ont une analyse vide : d'autres contrôles peuvent être orange ; on regarde seulement les points « même contenu »
  const signe = (pastille) => (pastille.points ?? []).find((x) => x.message.startsWith(TITRE_DOUBLON_CONTENU));
  test('F1 la paire en liste (« à valider » des deux côtés) : rouge des deux côtés, avec le lien de l’autre', () => {
    const a = vue(A, { statut: 'a_valider' });
    const toutes = [a, B];
    const lignes = new Map([['a', LIGNES_A], ['b', LIGNES_B]]);
    const p = calculerPastilles(toutes, nb(), true, true, IDENT, null, lignes);
    expect(signe(p.a)).toMatchObject({ rouge: true, autre: 'b' }); expect(signe(p.b)).toMatchObject({ rouge: true, autre: 'a' });
  });
  test('F2 la liste donne le même résultat que la fiche', () => {
    const a = vue(A, { statut: 'a_valider' });
    const lignes = new Map([['a', LIGNES_A], ['b', LIGNES_B]]);
    const p = calculerPastilles([a, B], nb(), true, true, IDENT, null, lignes);
    const fiche = niveauPastille(controlerFacture(B, [a], Array.from({ length: 5 }, (_, i) => ({ position: i + 1 })), IDENT, { contenu: { lignes: LIGNES_B, lignesVoisines: lignes, voisines: [a] } }), B);
    expect(p.b.niveau).toBe(fiche.niveau); expect(p.b.rouge).toBe(fiche.rouge);
  });
  test('F3 seules les factures à valider qui ont une voisine de même total (et ces voisines) ont leurs lignes lues', () => {
    const autre = fac('z', { montant_ht: 10, montant_ttc: 12, fournisseur_siren: '123456782', numero: 'Z-1', numero_normalise: 'Z-1' });
    const seule = fac('s', { montant_ht: 77, montant_ttc: 92.4 });
    const ids = idsAComparerContenu([vue(A), B, autre, seule]);
    expect([...ids].sort()).toEqual(['a', 'b']);
    expect(idsAComparerContenu([autre, seule]).size).toBe(0);
  });
  test('F4 lecture des lignes impossible (null) : gris, ni vert ni faux danger ; absente (ancien appel) : comme avant', () => {
    const a = vue(A, { statut: 'a_valider' });
    const p = calculerPastilles([a, B], nb(), true, true, IDENT, null, null);
    expect(signe(p.b)).toBeUndefined(); expect(p.b.niveau).not.toBe('ok');
    const avant = calculerPastilles([a, B], nb(), true, true, IDENT);
    expect(signe(avant.b)).toBeUndefined();
  });
  test('F5 liste incomplète : aucune comparaison inventée (gris)', () => {
    const a = vue(A, { statut: 'a_valider' });
    const p = calculerPastilles([a, B], nb(), false, true, IDENT, null, new Map());
    expect(signe(p.b)).toBeUndefined();
  });
  test('F6 fournisseur sans SIREN lu : même nom (espaces et majuscules mis à part) parmi les factures sans SIREN', () => {
    const a = vue(A, { statut: 'a_valider', fournisseur_siren: null, fournisseur: 'quincaillerie  exemple' });
    const b = { ...B, fournisseur_siren: null };
    const lignes = new Map([['a', LIGNES_A], ['b', LIGNES_B]]);
    expect(signe(calculerPastilles([a, b], nb(), true, true, IDENT, null, lignes).b)).toMatchObject({ rouge: true });
    const autreNom = { ...a, fournisseur: 'Autre Entreprise' };
    expect(signe(calculerPastilles([autreNom, b], nb(), true, true, IDENT, null, lignes).b)).toBeUndefined();
  });
  test('F7 une facture de test voisine est ignorée dans la liste', () => {
    const a = vue(A, { statut: 'a_valider', test: true });
    const lignes = new Map([['a', LIGNES_A], ['b', LIGNES_B]]);
    expect(signe(calculerPastilles([a, B], nb(), true, true, IDENT, null, lignes).b)).toBeUndefined();
  });
  test('F8 vitesse : 150 factures, 8 fournisseurs, calculées en moins d’une seconde', () => {
    const toutes = Array.from({ length: 150 }, (_, i) => fac(`n${i}`, { fournisseur_siren: `55210055${i % 8}`, montant_ht: 100 + (i % 40), montant_ttc: 120 + (i % 40), numero: `N-${i}`, numero_normalise: `N-${i}` }));
    const lignes = new Map(toutes.map((f, i) => [f.id, [l(`R${i % 5}1`, 1, 50), l(`R${i % 5}2`, 2, 50)]]));
    const t0 = performance.now();
    const p = calculerPastilles(toutes, Object.fromEntries(toutes.map((f) => [f.id, 2])), true, true, IDENT, null, lignes);
    assert.equal(Object.keys(p).length, 150);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('l’Examiner : lectures de « même contenu »', () => {
  const faux = (reponses) => {
    const appels = [];
    return { appels, client: { lire: async (table, opts) => { appels.push({ table, opts }); return reponses(table, opts); } }, actions: {} };
  };
  test('G1 lireLignesContenu lit par paquets de 80 et range les lignes par facture', async () => {
    const ids = Array.from({ length: 170 }, (_, i) => `f${i}`);
    const { client, actions, appels } = faux((table, { filtres }) => ({ tronque: false, lignes: filtres[0][2].map((id, i) => ({ facture_id: id, position: i + 1, reference_fournisseur: 'R1' })) }));
    const dn = creerDonneesExaminer({ client, actions });
    const lues = await dn.lireLignesContenu(ids);
    expect(appels).toHaveLength(3); expect(lues.size).toBe(170); expect(lues.get('f5')).toHaveLength(1);
    expect(appels[0].opts.colonnes).toContain('reference_fournisseur');
  });
  test('G2 une lecture coupée est une erreur (le contrôle devient gris)', async () => {
    const { client, actions } = faux(() => ({ tronque: true, lignes: [], message: 'coupée' }));
    await assert.rejects(creerDonneesExaminer({ client, actions }).lireLignesContenu(['a']));
  });
  test('G3 listerMemeNom : seulement les factures sans SIREN du même nom ; liste trop longue : null', async () => {
    const lignes = [{ id: 'x', fournisseur: 'Quincaillerie EXEMPLE', fournisseur_siren: null }, { id: 'y', fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN }, { id: 'z', fournisseur: 'Quincaillerie  Exemple', fournisseur_siren: null }];
    const { client, actions } = faux(() => ({ tronque: false, lignes }));
    const dn = creerDonneesExaminer({ client, actions });
    expect((await dn.listerMemeNom('Quincaillerie Exemple', 'q')).map((a) => a.id)).toEqual(['x', 'z']);
    const trop = faux(() => ({ tronque: true, lignes: [] }));
    expect(await creerDonneesExaminer({ client: trop.client, actions }).listerMemeNom('Quincaillerie Exemple', 'q')).toBeNull();
  });
});
