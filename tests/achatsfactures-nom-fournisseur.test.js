// Le nom du fournisseur CHOISI (la fiche) à la place du nom lu sur la facture. Un test par critère, nommé par son numéro. Noms inventés.
import { describe, test } from 'node:test';
import { expect } from './_expect-achatsfactures.js';
import { rattacher, ficheDeFacture } from '../js/modules/achatsfactures/donnees.js';
import { nomFournisseur, nomFournisseurAffiche, titreNomFournisseur, nomLuDifferent, nomFiltreFournisseur, nomAConfirmer, correspondRecherche, filtrer, trier, valeursDeFiltre, CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import { construireDictionnaire } from '../js/modules/achatscommun/noms-courts.js';

const FICHES = [{ id: 'fo1', siren: '900000001', nom: 'Zinguerie Inventée' }, { id: 'fo2', siren: '900000002', nom: 'Autre Fiche' }];
const AGENCES = [{ id: 'ag2', fournisseur_id: 'fo2', siret: '90000000200011' }];
const facture = (x = {}) => ({ id: 'a', fournisseur: 'Destinataire Fictif', fournisseur_siren: '900000001', etablissement_id: null, statut: 'a_valider', ...x });
const une = (x, dico = null, fiches = FICHES) => rattacher([facture(x)], [], AGENCES, fiches, dico)[0];

describe('nom du fournisseur choisi', () => {
  test('1. rattachée : nom court de la fiche, sinon nom de la fiche, sinon nom lu ; filtre, tri et confirmations suivent', () => {
    const court = construireDictionnaire({ fournisseurs: [{ ...FICHES[0], nom_court: 'Zingue' }] });
    expect(nomFournisseurAffiche(une({}, court))).toBe('Zingue');
    expect(nomFiltreFournisseur(une({}, court))).toBe('Zingue');
    const f = une();
    expect(nomFournisseurAffiche(f)).toBe('Zinguerie Inventée');
    expect(titreNomFournisseur(f)).toBe('Destinataire Fictif');
    expect(nomAConfirmer(f)).toBe('Zinguerie Inventée');
    expect(nomFournisseur(f)).toBe('Destinataire Fictif'); // le texte lu reste la clé interne
    expect(valeursDeFiltre([f]).fournisseurs).toEqual(['Zinguerie Inventée']);
    expect(filtrer([f], { ...CRITERES_VIDES, fournisseurs: ['Zinguerie Inventée'] })).toHaveLength(1);
    const autre = une({ id: 'b', fournisseur: 'Maçonnerie Inventée', fournisseur_siren: null });
    expect(trier([f, autre], { critere: 'fournisseur', sens: 'asc' }).map((x) => x.id)).toEqual(['b', 'a']);
    expect(nomFournisseurAffiche(une({ fournisseur: null }))).toBe('Zinguerie Inventée');
  });
  test('1. le nom court d’un AUTRE fournisseur ne remplace jamais le nom de la fiche reconnue', () => {
    const dico = construireDictionnaire({ fournisseurs: [{ ...FICHES[1], nom_court: 'Autre' }], agences: AGENCES });
    expect(nomFournisseurAffiche(une({ etablissement_id: 'ag2' }, dico))).toBe('Zinguerie Inventée');
  });
  test('1. la recherche trouve par le nom de la fiche ET par le nom lu', () => {
    expect(correspondRecherche(une(), 'zinguerie')).toBe(true);
    expect(correspondRecherche(une(), 'destinataire')).toBe(true);
  });
  test('2. le nom lu n’est signalé que s’il diffère du nom de la fiche', () => {
    expect(nomLuDifferent(une())).toBe('Destinataire Fictif');
    expect(nomLuDifferent(une({ fournisseur: 'ZINGUERIE  inventee' }))).toBeNull();
    expect(nomLuDifferent(une({ fournisseur: null }))).toBeNull();
  });
  test('3. sans fiche, ou fiches illisibles : le nom lu ; à valider rattachée par le SIREN lu, ou par l’agence enregistrée', () => {
    expect(nomFournisseurAffiche(une({ fournisseur_siren: '999999999' }))).toBe('Destinataire Fictif');
    expect(nomFournisseurAffiche(une({}, null, []))).toBe('Destinataire Fictif');
    expect(ficheDeFacture(facture(), FICHES, [])?.id).toBe('fo1');
    expect(ficheDeFacture(facture({ fournisseur_siren: null, etablissement_id: 'ag2' }), FICHES, AGENCES)?.id).toBe('fo2');
  });
});
