// Module Achats « Factures » (13/12/2026) : le contrôle « Doublon probable (même contenu) ».
// Cas de départ : deux factures du même fournisseur, de numéros et de dates différents, avec le même total HT et les mêmes lignes de produits : la même commande comptée deux fois.
// DÉPÔT PUBLIC : fournisseurs, numéros, dates, références et montants INVENTÉS (aucune valeur d'une vraie facture).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { expect } from './_expect-achatsfactures.js';
import {
  controlerFacture, controleDoublonContenu, candidatsContenu, compterLignesIdentiques, memeReference, referenceCompacte, lignePeriodique, cleNomFournisseur,
  alertesAffichees, pointsAffiches, synthese, controleDoublon, TITRE_DOUBLON_CONTENU, PHRASE_CONTENU_TROP,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, idsAComparerContenu, niveauPastille, lignesContenuDeLaListe } from '../js/modules/achatsfactures/pastilles.js';
import { creerDonneesExaminer, lireContenuFiche } from '../js/modules/achatsfactures/donnees-examiner.js';
import { IDENT } from './_donnees-achatsfactures.js';

const SIREN = '552100554'; // inventé : seule l'égalité des SIREN compte pour regrouper les factures
const l = (ref, qte, ht, designation = 'Article de quincaillerie', o = {}) => ({ reference_fournisseur: ref, designation, quantite: qte, montant_ht: ht, prix_unitaire_ht: qte ? ht / qte : ht, ...o });
const fac = (id, o = {}) => ({
  id, statut: 'a_valider', type_document: 'facture', fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN, numero: `F-${id}`, numero_normalise: `F-${id}`,
  date_facture: '2026-02-11', montant_ht: 2150, montant_ttc: 2580, extraction: {}, extraction_erreur: null, lignes_etat: 'lues', lignes_somme_ht: 2150, ...o,
});

// Une paire de même forme que le cas du 13/12/2026 (valeurs inventées) : références écrites avec et sans préfixe de lot, deux prix à 1 € d'écart, une ligne gratuite en plus dans la seconde.
const LIGNES_A = [l('7188200455', 4, 400), l('7188200462', 2, 300), l('50310071', 10, 500), l('50310088', 1, 199)];
const LIGNES_B = [l('K417 7188200455', 4, 401), l('K417 7188200462', 2, 299), l('K417 50310071', 10, 500), l('K417 50310088', 1, 199), l('K417 60700013', 1, 0, 'Échantillon offert')];
const A = fac('a', { numero: 'FX-20417', numero_normalise: 'FX-20417', date_facture: '2026-02-11', statut: 'acceptee' });
const B = fac('b', { numero: 'FX-20988', numero_normalise: 'FX-20988', date_facture: '2026-03-30' });
const ctx = (voisines, parId) => ({ voisines, lignesVoisines: new Map(Object.entries(parId)) });

describe('référence, lignes, période : les petits outils', () => {
  test('C1 les références se comparent sans espaces, sans casse, sans petit code de lot en tête', () => {
    expect(referenceCompacte(' k417 7188-200 455 ')).toBe('K4177188200455');
    expect(memeReference('K4177188200455', '7188200455')).toBe(true);
    expect(memeReference('7188200455', '7188200455')).toBe(true);
    expect(memeReference('0012345678', '12345678')).toBe(true); // zéros de tête
    expect(memeReference('7188200455', '7188200456')).toBe(false);
    expect(memeReference('91234567', '1234567')).toBe(false); // un chiffre en plus devant n'est pas un code de lot
    expect(memeReference('AB12', 'XAB12')).toBe(false); // trop courte pour être sûre
    expect(memeReference('', '7188200455')).toBe(false);
  });
  test('C2 une ligne de période (abonnement, loyer, « du 01/11 au 30/11 », un mois) ne compte ni pour ni contre', () => {
    for (const d of ['Abonnement fibre', 'Loyer atelier novembre', 'Maintenance du 01/11/2026 au 30/11/2026', 'Forfait mensuel', 'Assurance flotte', 'Contrat de télésurveillance', 'Entretien chaudière', 'ABT téléphonie', 'LOC nacelle', 'Location nacelle 12 m']) expect(lignePeriodique(d)).toBe(true);
    for (const d of ['Vis inox 6x60', 'Plaque de plâtre BA13', 'Nacelle de levage 12 m', 'Disque diamant 125']) expect(lignePeriodique(d)).toBe(false);
  });
  test('C3 les prix qui diffèrent un peu et la ligne gratuite en plus ne gênent pas : 4 lignes sur 4', () => {
    expect(compterLignesIdentiques(LIGNES_A, LIGNES_B)).toMatchObject({ identiques: 4, fortes: 4, faibles: 0, sur: 4 });
  });
  test('C4 une quantité différente n’est pas la même ligne', () => {
    const autre = LIGNES_B.map((x, i) => (i === 0 ? { ...x, quantite: 5 } : x));
    expect(compterLignesIdentiques(LIGNES_A, autre)).toMatchObject({ identiques: 3, sur: 4 });
  });
  test('C5 clé du nom d’un fournisseur sans SIREN : majuscules mises à part, rien d’autre retiré (comme la recherche de la base)', () => {
    expect(cleNomFournisseur('Quincaillerie EXEMPLE')).toBe('quincaillerie exemple'); expect(cleNomFournisseur('   ')).toBe('');
  });
});

describe('le contrôle, cas par cas', () => {
  test('D1 la paire du 13/12 : même total HT exact et 100 % de lignes identiques → ROUGE, avec le n° et la date de l’autre facture', () => {
    const c = controleDoublonContenu(B, [A], ctx([A], { a: LIGNES_A }), LIGNES_B);
    expect(c).toMatchObject({ id: 'doublon_contenu', titre: TITRE_DOUBLON_CONTENU, etat: 'anomalie', sansBlocage: true, autreFactureId: 'a' });
    expect(c.phrase).toBe('Ressemble à la facture FX-20417 du 11/02/2026 : 4 lignes sur 4 identiques, même total, qui compte déjà'); // Contrôles 1 : « qui compte » au lieu de « acceptée »
  });
  test('D2 vue depuis l’autre côté (la plus ancienne regarde la plus récente) : même résultat', () => {
    const c = controleDoublonContenu(A, [B], ctx([B], { b: LIGNES_B }), LIGNES_A);
    expect(c.etat).toBe('anomalie'); expect(c.autreFactureId).toBe('b'); expect(c.phrase).toContain('FX-20988');
  });
  test('D3 comparée à une facture encore « à valider » (le contrôle de n° ne la voyait pas) → alerte aussi', () => {
    const aValider = { ...A, statut: 'a_valider' };
    const c = controleDoublonContenu(B, [aValider], ctx([aValider], { a: LIGNES_A }), LIGNES_B);
    expect(c.etat).toBe('anomalie'); expect(c.phrase).not.toContain('qui compte');
    // le contrôle de n° d'avant, lui, reste muet : n° différent, autre facture à valider seulement
    expect(controleDoublon(B, [aValider]).etat).toBe('ok');
  });
  test('D4 même TTC mais total HT différent, lignes identiques : ORANGE (pas le même total HT exact)', () => {
    const autreHt = { ...A, montant_ht: 2149.5 };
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
  test('D12 copie exacte sans aucune référence : jamais vert ; comparée par désignation et quantité, ORANGE (jamais rouge, la référence manque)', () => {
    const sans = [l('', 2, 1100, 'Fournitures diverses de plomberie'), l('', 1, 1050, 'Main d’œuvre de pose')];
    const c = controleDoublonContenu(B, [A], ctx([A], { a: sans }), sans);
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('2 lignes sur 2'); expect(c.phrase).toContain('reconnues à leur désignation');
  });
  test('D12b lignes sans référence et sans désignation exploitable : gris « comparer à la main », jamais vert', () => {
    const vides = [l('', 1, 1100, 'Div'), l('', 1, 1050, 'RAS')];
    const c = controleDoublonContenu(B, [A], ctx([A], { a: vides }), vides);
    expect(c.etat).toBe('indisponible'); expect(c.phrase).toContain('comparer à la main');
    // des lignes de période seulement : une facture récurrente, rien à signaler (pas de gris à chaque mois)
    const seulementPeriode = [l('', 1, 1100, 'Abonnement octobre'), l('', 1, 1050, 'Loyer octobre')];
    expect(controleDoublonContenu(B, [A], ctx([A], { a: seulementPeriode }), seulementPeriode).etat).toBe('ok');
  });
  test('D12c des lignes sans référence (port, éco-participation) ne comptent pas contre une copie exacte', () => {
    const avecPort = (r) => [l(`${r}7188200455`, 4, 900), l(`${r}7188200462`, 2, 900), l('', 1, 200, 'Frais de port forfaitaire'), l('', 1, 150, 'Éco-participation DEEE')];
    const c = controleDoublonContenu(B, [A], ctx([A], { a: avecPort('') }), avecPort('K417 '));
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('4 lignes sur 4');
  });
  test('D12d une facture avec références face à la même sans références (lecture différente) : repli par désignation, pas de vert trompeur', () => {
    const avec = [l('7188200455', 4, 900, 'Disjoncteur différentiel 40 A'), l('7188200462', 2, 900, 'Câble U1000 R2V 3G2,5')];
    const sans = avec.map((x) => ({ ...x, reference_fournisseur: '' }));
    expect(controleDoublonContenu(B, [A], ctx([A], { a: avec }), sans).etat).toBe('alerte');
  });
  test('D13 la même facture déposée deux fois (même n°) : le contrôle d’avant garde sa phrase, le nouveau ne la remplace pas', () => {
    const copie = { ...B, id: 'c', numero: 'FX-20417', numero_normalise: 'FX-20417' };
    expect(controleDoublon(copie, [A]).phrase).toBe('N° FX-20417 déjà porté par une facture qui compte');
    const tous = controlerFacture(copie, [A], LIGNES_B, IDENT, { contenu: ctx([A], { a: LIGNES_A }) });
    expect(tous.find((c) => c.id === 'doublon').phrase).toBe('N° FX-20417 déjà porté par une facture qui compte');
    expect(tous.find((c) => c.id === 'doublon_contenu').etat).toBe('anomalie');
  });
  test('D14 un avoir n’est jamais comparé à une facture (ni l’un ni l’autre sens)', () => {
    const avoir = fac('v', { type_document: 'avoir', montant_ht: 2150, montant_ttc: 2580, numero: 'AV-1', numero_normalise: 'AV-1' });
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
    expect(sansLignes.etat).toBe('indisponible'); expect(sansLignes.phrase).toContain('FX-20417'); expect(sansLignes.phrase).toContain('lignes non lues');
    expect(controleDoublonContenu(B, [A], ctx([A], { a: LIGNES_A }), []).etat).toBe('indisponible'); // ses propres lignes non lues
  });
  test('D17 plusieurs voisines semblables : la plus proche est citée, les autres comptées', () => {
    const a2 = fac('a2', { numero: 'BA030000', numero_normalise: 'BA030000', date_facture: '2026-02-02' });
    const c = controleDoublonContenu(B, [A, a2], ctx([A, a2], { a: LIGNES_A, a2: LIGNES_A.slice(0, 3) }), LIGNES_B);
    expect(c.autreFactureId).toBe('a'); expect(c.phrase).toContain('(et 1 autre)');
  });
});

describe('rouge ou orange : statut et écart de dates de l’autre facture', () => {
  test('H1 l’autre facture a plus de 90 jours d’écart : ORANGE (la même commande peut être légitimement repassée)', () => {
    const loin = { ...A, date_facture: '2025-10-01' };
    expect(controleDoublonContenu(B, [loin], ctx([loin], { a: LIGNES_A }), LIGNES_B).etat).toBe('alerte');
    const juste = { ...A, date_facture: '2026-01-02' }; // 87 jours
    expect(controleDoublonContenu(B, [juste], ctx([juste], { a: LIGNES_A }), LIGNES_B).etat).toBe('anomalie');
  });
  test('1 (H2) DBL1 : l’autre facture est REJETÉE : elle ne compte plus, le contrôle est vert et ne désigne personne', () => {
    const refusee = { ...A, statut: 'refusee' };
    const c = controleDoublonContenu(B, [refusee], ctx([refusee], { a: LIGNES_A }), LIGNES_B);
    expect(c.etat).toBe('ok'); expect(c.phrase).toBe('Aucune autre facture de ce fournisseur ne lui ressemble');
    expect(c.autreFactureId).toBeUndefined();
  });
  test('1 DBL1 : une voisine rejetée n’est plus candidate (ses lignes ne sont plus lues) ; lignes non lues : plus de gris « comparer à la main »', () => {
    const refusee = { ...A, statut: 'refusee' };
    expect(candidatsContenu(B, [refusee, { ...A, id: 'c' }]).map((x) => x.id)).toEqual(['c']);
    expect(candidatsContenu(B, [refusee])).toEqual([]);
    expect(controleDoublonContenu(B, [refusee], { voisines: [refusee], lignesVoisines: null }, LIGNES_B).etat).toBe('ok');
  });
  test('H3 une date manquante : orange (le rouge demande de savoir que c’est proche)', () => {
    const sansDate = { ...A, date_facture: null };
    expect(controleDoublonContenu(B, [sansDate], ctx([sansDate], { a: LIGNES_A }), LIGNES_B).etat).toBe('alerte');
  });
  test('H4 la même facture refusée puis une copie acceptée : le rouge reste possible pour une voisine acceptée même si une refusée existe', () => {
    const refusee = { ...A, id: 'r', statut: 'refusee' };
    const c = controleDoublonContenu(B, [refusee, A], ctx([refusee, A], { a: LIGNES_A, r: LIGNES_A }), LIGNES_B);
    expect(c.etat).toBe('anomalie'); expect(c.autreFactureId).toBe('a');
  });
  test('H5 la quantité lue en texte avec virgule (« 2,5 ») est comprise', () => {
    const a = [l('7188200455', '2,5', 900), l('7188200462', 1, 900)];
    const b = [l('K417 7188200455', 2.5, 900), l('K417 7188200462', 1, 900)];
    expect(compterLignesIdentiques(a, b)).toMatchObject({ identiques: 2, sur: 2 });
  });
  test('H6 fournisseur de 500 factures ou plus : gris avec la vraie raison, pas « illisible »', () => {
    const c = controleDoublonContenu(B, null, { raison: 'trop' }, LIGNES_B);
    expect(c.etat).toBe('indisponible'); expect(c.phrase).toBe(PHRASE_CONTENU_TROP); expect(c.phrase).not.toContain('illisible');
  });
});

describe('cohérence : liste, fiche, synthèse, décision', () => {
  const controles = (f, voisines, parId, lignes) => controlerFacture(f, voisines, lignes, IDENT, { contenu: ctx(voisines, parId) });
  test('E1 sans `contenu` le calcul est celui d’avant (7 contrôles depuis « Numéro et date », Contrôles 1) ; avec, le 8e arrive juste après « Doublon »', () => {
    expect(controlerFacture(B, [A], LIGNES_B, IDENT)).toHaveLength(7);
    const sept = controles(B, [A], { a: LIGNES_A }, LIGNES_B);
    expect(sept).toHaveLength(8);
    expect(sept.map((c) => c.id).slice(4, 6)).toEqual(['doublon', 'doublon_contenu']);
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
    expect(p.texte).toContain('Anomalie');
    const mien = p.points.find((x) => x.message.startsWith(TITRE_DOUBLON_CONTENU)); // les autres points viennent de l'analyse vide de la fausse facture (Contrôles 1 : obligatoires manquants, cités en premier)
    expect(mien).toMatchObject({ rouge: true, autre: 'a' }); expect(mien.message).toContain('FX-20417');
    const autreHt = { ...A, montant_ht: 2149.5 };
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
  test('1 DBL1 : dans la liste, la fiche gardée d’une copie rejetée n’a plus ce point, et aucune ligne n’est lue pour elle', () => {
    const rejetee = vue(A, { statut: 'refusee' });
    const lignes = new Map([['a', LIGNES_A], ['b', LIGNES_B]]);
    const avec = calculerPastilles([A, B], nb(), true, true, IDENT, null, lignes).b;
    const sans = calculerPastilles([rejetee, B], nb(), true, true, IDENT, null, lignes).b;
    expect(signe(avec)).toBeTruthy(); expect(signe(sans)).toBeUndefined();
    expect(avec.points.length - sans.points.length).toBe(1);
    expect([...idsAComparerContenu([rejetee, B])]).toEqual([]);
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
  const sept = (gris) => [...Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, titre: 'T', etat: 'ok', phrase: 'ok' })), gris];
  const SAIN = { statut: 'a_valider', extraction: {}, extraction_erreur: null };
  test('F4 contrôle gris (lignes non lues) sans autre alerte : la facture est verte (Contrôles 1, ligne 9 : ce contrôle ne fait qu’avertir) et la liste dit la remarque dans le détail', () => {
    const gris = controleDoublonContenu(B, [A], { voisines: [A], lignesVoisines: null }, LIGNES_B);
    const p = niveauPastille(sept(gris), SAIN);
    expect(p.niveau).toBe('ok'); expect(p.remarque).toContain('lignes non lues');
    expect(niveauPastille(sept({ ...gris, etat: 'ok' }), SAIN).remarque).toBeUndefined();
  });
  test('F5 la lecture des lignes de la liste : Map si tout va bien, null si elle échoue, undefined si l’accès ne sait pas lire ou la liste est incomplète ; rien à lire : aucune requête', async () => {
    const toutes = [{ ...A, statut: 'a_valider' }, B];
    const lues = new Map([['a', LIGNES_A]]);
    expect(await lignesContenuDeLaListe({ chargerLignesContenu: async () => lues }, toutes, { analysesLues: true, complete: true })).toBe(lues);
    expect(await lignesContenuDeLaListe({ chargerLignesContenu: async () => { throw new Error('panne'); } }, toutes, { analysesLues: true, complete: true })).toBeNull();
    expect(await lignesContenuDeLaListe({}, toutes, { analysesLues: true, complete: true })).toBeUndefined();
    expect(await lignesContenuDeLaListe({ chargerLignesContenu: async () => lues }, toutes, { analysesLues: true, complete: false })).toBeUndefined();
    let appels = 0;
    const rien = await lignesContenuDeLaListe({ chargerLignesContenu: async () => { appels += 1; return lues; } }, [{ ...A, montant_ht: 1, montant_ttc: 2 }, B], { analysesLues: true, complete: true });
    expect(rien.size).toBe(0); expect(appels).toBe(0);
    // liste incomplète : aucune comparaison inventée
    const p = calculerPastilles(toutes, nb(), false, true, IDENT, null, new Map());
    expect(signe(p.b)).toBeUndefined();
  });
  test('F6 fournisseur sans SIREN lu : même nom (majuscules mises à part) parmi les factures sans SIREN', () => {
    const a = vue(A, { statut: 'a_valider', fournisseur_siren: null, fournisseur: 'QUINCAILLERIE EXEMPLE' });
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
  test('F8 vitesse : 150 factures, 8 fournisseurs, calculées en moins de 2 secondes (garde-fou large : le calcul est linéaire, une requête par paquet)', () => {
    const toutes = Array.from({ length: 150 }, (_, i) => fac(`n${i}`, { fournisseur_siren: `55210055${i % 8}`, montant_ht: 100 + (i % 40), montant_ttc: 120 + (i % 40), numero: `N-${i}`, numero_normalise: `N-${i}` }));
    const lignes = new Map(toutes.map((f, i) => [f.id, [l(`R${i % 5}1`, 1, 50), l(`R${i % 5}2`, 2, 50)]]));
    const t0 = performance.now();
    const p = calculerPastilles(toutes, Object.fromEntries(toutes.map((f) => [f.id, 2])), true, true, IDENT, null, lignes);
    assert.equal(Object.keys(p).length, 150);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(idsAComparerContenu(toutes).size).toBeGreaterThan(0);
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
    const lignes = [{ id: 'x', fournisseur: 'Quincaillerie EXEMPLE', fournisseur_siren: null }, { id: 'y', fournisseur: 'Quincaillerie Exemple', fournisseur_siren: SIREN }, { id: 'z', fournisseur: 'QUINCAILLERIE EXEMPLE', fournisseur_siren: null }, { id: 'w', fournisseur: 'Quincaillerie  Exemple', fournisseur_siren: null }];
    const { client, actions } = faux(() => ({ tronque: false, lignes }));
    const dn = creerDonneesExaminer({ client, actions });
    expect((await dn.listerMemeNom('Quincaillerie Exemple', 'q')).map((a) => a.id)).toEqual(['x', 'z']); // même regroupement que la liste et l’assistant : seules les majuscules sont ignorées (la base compare ainsi)
    const trop = faux(() => ({ tronque: true, lignes: [] }));
    expect(await creerDonneesExaminer({ client: trop.client, actions }).listerMemeNom('Quincaillerie Exemple', 'q')).toBeNull();
  });
});

describe('la fiche : lireContenuFiche', () => {
  const dnFaux = (o = {}) => ({ lireLignesContenu: async (ids) => new Map(ids.map((id) => [id, LIGNES_A])), lireTestFacture: async () => new Set(), listerMemeNom: async () => [A], ...o });
  test('J1 avec SIREN : voisines = celles du SIREN, lignes lues pour les seules voisines de même total', async () => {
    const autre = fac('z', { montant_ht: 10, montant_ttc: 12 });
    let lus = null;
    const c = await lireContenuFiche(dnFaux({ lireLignesContenu: async (ids) => { lus = ids; return new Map([['a', LIGNES_A]]); } }), B, [A, autre], false);
    expect(lus).toEqual(['a']); expect(c.lignesVoisines.get('a')).toHaveLength(4);
    expect(controleDoublonContenu(B, c.voisines, { ...c, lignes: LIGNES_B }).etat).toBe('anomalie');
  });
  test('J2 sans SIREN : le nom sert (listerMemeNom)', async () => {
    const sansSiren = { ...B, fournisseur_siren: null };
    const c = await lireContenuFiche(dnFaux(), sansSiren, [], false);
    expect(c.voisines.map((x) => x.id)).toEqual(['a']);
  });
  test('J3 pannes : historique en échec ou lignes en échec → gris, jamais d’exception ; fournisseur de 500 factures ou plus → raison « trop »', async () => {
    expect((await lireContenuFiche(dnFaux(), B, null, true)).voisines).toBeNull();
    expect((await lireContenuFiche(dnFaux({ lireLignesContenu: async () => { throw new Error('panne'); } }), B, [A], false)).lignesVoisines).toBeNull();
    expect((await lireContenuFiche(dnFaux(), B, null, false)).raison).toBe('trop');
    expect(controleDoublonContenu(B, null, await lireContenuFiche(dnFaux(), B, null, false), LIGNES_B).phrase).toBe(PHRASE_CONTENU_TROP);
  });
  test('J4 un accès sans cette lecture : pas de 7e contrôle (undefined) ; une voisine de test est marquée', async () => {
    expect(await lireContenuFiche({}, B, [A], false)).toBeUndefined();
    const c = await lireContenuFiche(dnFaux({ lireTestFacture: async () => new Set(['a']) }), B, [A], false);
    expect(c.voisines[0].test).toBe(true);
  });
});
