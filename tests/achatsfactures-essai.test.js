// Module Achats « Factures », PR A41 (29/11/2026) : les factures d'essai peuvent être vertes.
// « Jérôme veut avoir plus de factures vertes que d'oranges et de rouges sur la maison d'essai. »
// Données INVENTÉES (dépôt public) : l'identité de l'espace, les SIRET et les IBAN sont fictifs (clés justes), jamais ceux d'une vraie entreprise.
// A41-1 : une facture d'essai complète a ses 6 contrôles verts et une pastille verte (PR A d'Achats, 03/12/2026 : plus de score sur 100, plus de contrôle « Adresse d'envoi »).
// A41-2 : l'étiquette ESSAI (logique : qui est d'essai ; l'affichage est vu par le test e2e « A41-2 » de tests/e2e/achatsfactures-appli.spec.js).
// A41-4 : une facture déposée à la main n'a plus de contrôle d'adresse (le contrôle est retiré par la PR A, D25) : tout vert comme une facture venue par e-mail.
// A41-5 : « Destinataire » vérifié avec l'identité de l'espace (lue dans les réglages de la maison).
import { test, describe, afterEach } from 'node:test';
import { expect } from './_expect-achatsfactures.js';
import { calculerPastilles, niveauPastille } from '../js/modules/achatsfactures/pastilles.js';
import { controlerFacture, controleSiret, controleDestinataire, factureDeFournisseurEssai, synthese } from '../js/modules/achatsfactures/controles.js';
import { lireEssais, estEssai, LIBELLE_CASE_ESSAI, COLONNES_ESSAI } from '../js/modules/achatscommun/essai.js';
import { rangerIdentite, chargerIdentiteEspace } from '../js/modules/achatscommun/identite-espace.js';
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js';
import { IDENT, listeComplete, listeCompleteIbanConnu, nombreLignes } from './_donnees-achatsfactures.js';

const SIREN_A12 = '500000021'; // Ferronnerie du Verdon (fictive), facture a12 des données de test
const ESSAIS = { ids: new Set(['four-essai']), sirens: new Set([SIREN_A12]) };
const PAS_TROUVE = { interroge: true, disponible: true, trouve: false, actif: null, denomination: null };

/** La liste de test, avec a12 devenue une facture d'essai : son fournisseur est inconnu de l'annuaire (fictif). */
function listeEssai({ aLaMain = false } = {}) {
  return listeCompleteIbanConnu().map((f) => {
    if (f.fournisseur_siren !== SIREN_A12) return f;
    const g = { ...f, extraction: { ...f.extraction, annuaire: PAS_TROUVE } };
    if (f.id === 'a12' && aLaMain) Object.assign(g, { courriel_id: null, email_message_id: null, email_expediteur: null });
    return g;
  });
}
const controlesA12 = (liste, options) => {
  const f = liste.find((x) => x.id === 'a12');
  const meme = liste.filter((x) => x.fournisseur_siren === f.fournisseur_siren && x.id !== f.id);
  return controlerFacture(f, meme, [{ position: 1 }], IDENT, options);
};

describe('A41-1 une facture d’essai complète a ses 7 contrôles verts (Contrôles 1 : + « Numéro et date »)', () => {
  test('A41-1 fournisseur d’essai inconnu de l’annuaire : SIRET vert, 7 contrôles verts, pastille verte', () => {
    const c = controlesA12(listeEssai(), { fournisseurEssai: true });
    expect(c.length).toBe(7);
    expect(c.every((x) => x.etat === 'ok')).toBe(true);
    expect(c.find((x) => x.id === 'siret').phrase).toBe('SIRET lu : 50000002100005');
    const p = calculerPastilles(listeEssai(), nombreLignes(), true, true, IDENT, ESSAIS);
    expect(p.a12.niveau).toBe('ok');
  });
  test('A41-1 12/12/2026 : le même fournisseur NON coché : le SIRET est vert aussi (plus d’annuaire, donc plus d’anomalie « inconnu »)', () => {
    const c = controlesA12(listeEssai(), { fournisseurEssai: false });
    expect(c.find((x) => x.id === 'siret').etat).toBe('ok');
    expect(calculerPastilles(listeEssai(), nombreLignes(), true, true, IDENT, null).a12.niveau).toBe('ok');
  });
  test('A41-1 12/12/2026 : la réponse de l’annuaire (même « entreprise fermée ») n’a plus aucun effet sur le contrôle SIRET', () => {
    const x = { fournisseur: { nom: 'Ferronnerie du Verdon', siret: '50000002100005' }, annuaire: { interroge: true, disponible: true, trouve: true, actif: false, denomination: 'FERRONNERIE DU VERDON' } };
    const c = controleSiret(x, true);
    expect(c.essai).toBe(undefined);
    expect(c.etat).toBe('ok'); // 12/12/2026 : la réponse de l'annuaire (fermée) n'est plus lue
  });
  test('A41-1 annuaire indisponible ou non interrogé : le SIRET d’un fournisseur d’essai est vert aussi (12/12/2026 : l’annuaire ne compte plus)', () => {
    const x = (annuaire) => ({ fournisseur: { nom: 'Ferronnerie du Verdon', siret: '50000002100005' }, annuaire });
    for (const a of [{ interroge: true, disponible: false, trouve: null, actif: null, denomination: null }, { interroge: false, disponible: true, trouve: null }, null, undefined]) {
      const c = controleSiret(x(a), true);
      expect(c.etat).toBe('ok');
      expect(c.essai).toBe(undefined);
    }
    expect(controleSiret(x(PAS_TROUVE), true).etat).toBe('ok');
  });
  test('A41-1 un SIRET faux (clé de Luhn) reste une anomalie, même pour un fournisseur d’essai', () => {
    expect(controleSiret({ fournisseur: { nom: 'X', siret: '50000002100006' }, annuaire: PAS_TROUVE }, true).etat).toBe('anomalie');
  });
});

describe('A41-2 qui porte l’étiquette [TEST] (A64)', () => {
  test('A41-2 estEssai et factureDeFournisseurEssai : par l’identifiant ou le SIREN ; rien sans liste', () => {
    expect(LIBELLE_CASE_ESSAI).toBe('Fournisseur de test'); // A64 : un seul mot à l'écran, « test »
    expect(estEssai(ESSAIS, { id: 'four-essai' })).toBe(true);
    expect(estEssai(ESSAIS, { siren: SIREN_A12 })).toBe(true);
    expect(estEssai(ESSAIS, { siren: '500000005' })).toBe(false);
    expect(estEssai(null, { siren: SIREN_A12 })).toBe(false);
    const a12 = listeEssai().find((x) => x.id === 'a12');
    expect(factureDeFournisseurEssai(a12, ESSAIS)).toBe(true);
    expect(factureDeFournisseurEssai(listeEssai().find((x) => x.id === 'a1'), ESSAIS)).toBe(false);
    expect(factureDeFournisseurEssai(a12, null)).toBe(false);
  });
  test('A41-2 lireEssais : seules les cases cochées ; colonne absente, refus ou liste coupée → null (jamais plus vert à cause d’une panne)', async () => {
    const lus = [];
    const client = (r) => ({ lire: async (table, o) => { lus.push([table, o.colonnes]); if (r instanceof Error) throw r; return r; } });
    const e = await lireEssais(client({ lignes: [{ id: 'f1', siren: '500000021', essai: true }, { id: 'f2', siren: '500000005', essai: false }, { id: 'f3', siren: null, essai: true }] }));
    expect([...e.ids]).toEqual(['f1', 'f3']);
    expect([...e.sirens]).toEqual(['500000021']);
    expect(lus[0]).toEqual(['fournisseurs', COLONNES_ESSAI]);
    expect(await lireEssais(client(new Error('colonne inconnue')))).toBe(null);
    expect(await lireEssais(client({ lignes: [], tronque: true }))).toBe(null);
    expect(await lireEssais(null)).toBe(null);
  });
});

describe('A41-4 facture déposée à la main : plus de contrôle d’adresse (PR A d’Achats, A.2)', () => {
  test('A41-4 déposée à la main ou venue par e-mail : les mêmes 7 contrôles, tous verts, pastille verte, synthèse sans « Adresse »', () => {
    for (const aLaMain of [true, false]) {
      const c = controlesA12(listeEssai({ aLaMain }), { fournisseurEssai: true });
      expect(c.length).toBe(7);
      expect(c.some((x) => x.id === 'adresse-envoi')).toBe(false);
      expect(c.every((x) => x.etat === 'ok')).toBe(true);
      expect(niveauPastille(c, { statut: 'a_valider', extraction: {}, extraction_erreur: null }).niveau).toBe('ok');
      expect(synthese(c).includes('Adresse')).toBe(false);
      expect(calculerPastilles(listeEssai({ aLaMain }), nombreLignes(), true, true, IDENT, ESSAIS).a12.niveau).toBe('ok');
    }
  });
});

describe('A41-5 destinataire vérifié avec l’identité de l’espace', () => {
  afterEach(() => viderComptesMaison());
  const BRUT = { nom: 'ENTREPRISE TEST', siret: IDENT.siret, noms: ['Entreprise Test Construction'], adresse_mots: ['Rue des Tests'] };
  test('A41-5 rangerIdentite : SIREN tiré du SIRET, noms et mots d’adresse rangés ; incohérente ou fausse → null', () => {
    const i = rangerIdentite(BRUT);
    expect(i.siren).toBe(IDENT.siren);
    expect(i.siret).toBe(IDENT.siret);
    expect(i.noms).toEqual(['ENTREPRISE TEST', 'Entreprise Test Construction']);
    expect(i.adresseMots).toEqual(['rue des tests']);
    expect(rangerIdentite({ ...BRUT, siren: '500000021' })).toBe(null); // SIREN qui n'est pas le début du SIRET
    expect(rangerIdentite({ nom: 'X', siret: '98765432400018' })).toBe(null); // clé fausse
    expect(rangerIdentite({ siret: IDENT.siret })).toBe(null); // sans nom
    expect(rangerIdentite(null)).toBe(null);
  });
  test('A41-5 ancien champ des réglages en secours : le destinataire devient vert ; sans rien, gris', async () => {
    const vide = async () => ({});
    const x = { destinataire: { nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: null, adresse: null } };
    expect(await chargerIdentiteEspace(vide)).toBe(null);
    expect(controleDestinataire(x, await chargerIdentiteEspace(vide)).etat).toBe('indisponible');
    remplirComptesMaison({ personnes: [], comptes_jerome_seul: [], identite_destinataire: BRUT });
    expect(controleDestinataire(x, await chargerIdentiteEspace(vide)).etat).toBe('ok');
    expect(controleDestinataire({ destinataire: { nom: 'Autre', siret: '50000002100005', siren: null, adresse: null } }, await chargerIdentiteEspace(vide)).etat).toBe('anomalie');
  });
});
