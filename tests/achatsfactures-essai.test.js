// Module Achats « Factures », PR A41 (29/11/2026) : les factures d'essai peuvent être vertes.
// « Jérôme veut avoir plus de factures vertes que d'oranges et de rouges sur la maison d'essai. »
// Données INVENTÉES (dépôt public) : l'identité de l'espace, les SIRET et les IBAN sont fictifs (clés justes), jamais ceux d'une vraie entreprise.
// A41-1 : une facture d'essai complète atteint 85 avec 9 contrôles verts (ou « sans objet »).
// A41-2 : l'étiquette ESSAI (logique : qui est d'essai ; l'affichage est vu par le test e2e « A41-2 » de tests/e2e/achatsfactures-appli.spec.js).
// A41-4 : « Adresse d'envoi » sans objet pour une facture déposée à la main, sans bloquer le vert ni le score.
// A41-5 : « Destinataire » vérifié avec l'identité de l'espace (lue dans les réglages de la maison).
import { test, describe, afterEach } from 'node:test';
import { expect } from './_expect-achatsfactures.js';
import { calculerPastilles, niveauPastille } from '../js/modules/achatsfactures/pastilles.js';
import { controlerFacture, controleSiret, controleAdresseEnvoi, controleDestinataire, factureDeFournisseurEssai, synthese, PHRASE_SIRET_ESSAI, PHRASE_ADRESSE_SANS_OBJET } from '../js/modules/achatsfactures/controles.js';
import { scoreConfiance } from '../js/modules/achatsfactures/score.js';
import { lireEssais, estEssai, LIBELLE_CASE_ESSAI, COLONNES_ESSAI } from '../js/modules/achatscommun/essai.js';
import { rangerIdentite, identiteEspace } from '../js/modules/achatscommun/identite-espace.js';
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js';
import { IDENT, listeComplete, nombreLignes } from './_donnees-achatsfactures.js';

const SIREN_A12 = '500000021'; // Ferronnerie du Verdon (fictive), facture a12 des données de test
const ESSAIS = { ids: new Set(['four-essai']), sirens: new Set([SIREN_A12]) };
const PAS_TROUVE = { interroge: true, disponible: true, trouve: false, actif: null, denomination: null };

/** La liste de test, avec a12 devenue une facture d'essai : son fournisseur est inconnu de l'annuaire (fictif). */
function listeEssai({ aLaMain = false } = {}) {
  return listeComplete().map((f) => {
    if (f.fournisseur_siren !== SIREN_A12) return f;
    const g = { ...f, extraction: { ...f.extraction, annuaire: PAS_TROUVE } };
    if (f.id === 'a12' && aLaMain) Object.assign(g, { courriel_id: null, email_message_id: null, email_expediteur: null });
    return g;
  });
}
const controlesA12 = (liste, options) => {
  const f = liste.find((x) => x.id === 'a12');
  const meme = liste.filter((x) => x.fournisseur_siren === f.fournisseur_siren && x.id !== f.id);
  return controlerFacture(f, meme, [], [{ position: 1 }], [], IDENT, [], options);
};

describe('A41-1 une facture d’essai complète atteint 85 avec 9 contrôles verts', () => {
  test('A41-1 fournisseur d’essai inconnu de l’annuaire : SIRET vert « annuaire non consulté », score ≥ 85, pastille verte', () => {
    const c = controlesA12(listeEssai(), { fournisseurEssai: true });
    expect(c.length).toBe(9);
    expect(c.every((x) => x.etat === 'ok')).toBe(true);
    expect(c.find((x) => x.id === 'siret').phrase).toBe(PHRASE_SIRET_ESSAI);
    const s = scoreConfiance(c);
    expect(s.score >= 85).toBe(true);
    expect(s.niveau).toBe('eleve');
    const p = calculerPastilles(listeEssai(), nombreLignes(), true, true, [], IDENT, [], ESSAIS);
    expect(p.a12.niveau).toBe('ok');
  });
  test('A41-1 le même fournisseur NON coché : le SIRET reste une anomalie (jamais vert à tort)', () => {
    const c = controlesA12(listeEssai(), { fournisseurEssai: false });
    expect(c.find((x) => x.id === 'siret').etat).toBe('anomalie');
    expect(scoreConfiance(c).score <= 40).toBe(true);
    expect(calculerPastilles(listeEssai(), nombreLignes(), true, true, [], IDENT, [], null).a12.niveau).toBe('danger');
  });
  test('A41-1 une vraie entreprise cochée par erreur (trouvée dans l’annuaire) garde le contrôle normal', () => {
    const x = { fournisseur: { nom: 'Ferronnerie du Verdon', siret: '50000002100005' }, annuaire: { interroge: true, disponible: true, trouve: true, actif: false, denomination: 'FERRONNERIE DU VERDON' } };
    const c = controleSiret(x, true);
    expect(c.essai).toBe(undefined);
    expect(c.etat === 'ok').toBe(false);
  });
  test('A41-1 annuaire indisponible ou non interrogé : le SIRET d’un fournisseur d’essai reste « non fait » (jamais vert sans réponse de l’annuaire)', () => {
    const x = (annuaire) => ({ fournisseur: { nom: 'Ferronnerie du Verdon', siret: '50000002100005' }, annuaire });
    for (const a of [{ interroge: true, disponible: false, trouve: null, actif: null, denomination: null }, { interroge: false, disponible: true, trouve: null }, null, undefined]) {
      const c = controleSiret(x(a), true);
      expect(c.etat).toBe('indisponible');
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

describe('A41-4 adresse d’envoi « sans objet » pour une facture déposée à la main', () => {
  test('A41-4 déposée à la main (aucun e-mail) : « Sans objet », avec sa phrase', () => {
    const c = controleAdresseEnvoi({ id: 'z', fournisseur_siren: SIREN_A12, courriel_id: null, email_message_id: null, email_expediteur: null, extraction: {} }, []);
    expect(c.etat).toBe('sans_objet');
    expect(c.phrase).toBe(PHRASE_ADRESSE_SANS_OBJET);
  });
  test('A41-4 arrivée par e-mail : le contrôle reste fait comme avant (jamais « sans objet »)', () => {
    const c = controleAdresseEnvoi({ id: 'z', fournisseur_siren: SIREN_A12, courriel_id: 'c1', email_expediteur: 'x@fournisseur.example', extraction: {} }, []);
    expect(c.etat === 'sans_objet').toBe(false);
    // courriel_id non lu (ancienne liste) : comme avant, jamais « sans objet ».
    expect(controleAdresseEnvoi({ id: 'z', fournisseur_siren: SIREN_A12, email_message_id: null, email_expediteur: null, extraction: {} }, []).etat === 'sans_objet').toBe(false);
  });
  test('A41-4 venue par e-mail mais sans courriel relié (email_message_id rempli) : jamais « sans objet » ; email_message_id non lu : non plus', () => {
    const base = { id: 'z', fournisseur_siren: SIREN_A12, courriel_id: null, email_expediteur: null, extraction: {} };
    expect(controleAdresseEnvoi({ ...base, email_message_id: '<abc@fournisseur.example>' }, []).etat === 'sans_objet').toBe(false);
    expect(controleAdresseEnvoi(base, []).etat === 'sans_objet').toBe(false);
    expect(controleAdresseEnvoi({ ...base, email_message_id: '  ' }, []).etat).toBe('sans_objet');
  });
  test('A41-4 « sans objet » ne bloque ni le score ni la pastille verte, et la synthèse ne le compte pas', () => {
    const c = controlesA12(listeEssai({ aLaMain: true }), { fournisseurEssai: true });
    expect(c.find((x) => x.id === 'adresse-envoi').etat).toBe('sans_objet');
    const s = scoreConfiance(c);
    expect(s.score >= 85).toBe(true);
    expect(s.nonFaits).toEqual([]);
    expect(niveauPastille(c, { statut: 'a_valider', extraction: {}, extraction_erreur: null }).niveau).toBe('ok');
    expect(synthese(c).includes('Adresse')).toBe(false);
    expect(calculerPastilles(listeEssai({ aLaMain: true }), nombreLignes(), true, true, [], IDENT, [], ESSAIS).a12.niveau).toBe('ok');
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
  test('A41-5 lue dans les réglages de la maison : le destinataire devient vert ; sans réglage, « non vérifié » comme avant', () => {
    const x = { destinataire: { nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: null, adresse: null } };
    expect(identiteEspace()).toBe(null);
    expect(controleDestinataire(x, identiteEspace()).etat).toBe('indisponible');
    remplirComptesMaison({ personnes: [], comptes_jerome_seul: [], identite_destinataire: BRUT });
    expect(controleDestinataire(x, identiteEspace()).etat).toBe('ok');
    expect(controleDestinataire({ destinataire: { nom: 'Autre', siret: '50000002100005', siren: null, adresse: null } }, identiteEspace()).etat).toBe('anomalie');
  });
});
