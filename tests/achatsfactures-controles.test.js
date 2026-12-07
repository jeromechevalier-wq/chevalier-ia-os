// Module Achats « Factures » (25/11/2026, PR 8a) : tests des contrôles automatiques (« Nos contrôles »), du score de confiance et de leurs textes.
// Recopiés de l'appli d'origine avec LES MÊMES cas et LES MÊMES valeurs. Seules les données changent : le dépôt est public, donc aucune identité réelle ;
// l'entreprise de l'espace, ses numéros et son adresse sont fictifs (clés de Luhn valides), et le contrôle « Destinataire » reçoit cette identité de l'appelant.
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { expect } from './_expect-achatsfactures.js';
import {
  PREFIXE_SIRET_EXCEPTION,
  controleIban, controleIbanHistorique, controleIbanPartage, ibanValide, normaliserIban, synthese, CONTROLES_BIENTOT, controleDestinataire as controleDestinataireBrut,
  controleDoublon, numeroNormalise, sirenDe, controleSiret, controleTotaux, controleLignes, controlerFacture as controlerFactureBrut, luhnValide, siretValide, nomsCoherents, alertesAffichees, phraseApresDecision, controlesApresDecision,
  etatIban, ETATS_IBAN, ibanFauxAilleurs, CONFIRMATION_IBAN_FAUX_AILLEURS, CODE_IBAN_PARTAGE,
} from '../js/modules/achatsfactures/controles.js';
import * as tousLesControles from '../js/modules/achatsfactures/controles.js';

const IDENT = { nom: 'ENTREPRISE TEST', noms: ['ENTREPRISE TEST', 'Entreprise Test Construction'], siren: '987654324', siret: '98765432400019', adresseMots: ['rue des tests'] };
const dest = (x) => controleDestinataireBrut(x, IDENT);
const controler = (f, a, b, c, d) => controlerFactureBrut(f, a, b, c, d, IDENT);

const vide = { nom: null, siret: null, siren: null, adresse: null }
const extr = (o = {}) => ({
  fournisseur: { ...vide, nom: 'Point Q Matériaux', siret: '12345678200010' },
  destinataire: { ...vide, nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: IDENT.siren },
  numero: 'F1', date_facture: '2026-11-18', montant_ht: 100, montant_tva: 20, montant_ttc: 120, devise: 'EUR',
  annuaire: { interroge: true, disponible: true, trouve: true, actif: true, denomination: 'POINT Q MATERIAUX' },
  ...o,
})

describe('Luhn et SIRET', () => {
  test('Luhn : accepte un numéro valide, refuse un numéro faux', () => {
    expect(luhnValide('12345678200010')).toBe(true)
    expect(luhnValide('12345678200011')).toBe(false)
  })
  test('SIRET : 14 chiffres exigés, espaces tolérés', () => {
    expect(siretValide('123 456 782 00010')).toBe(true)
    expect(siretValide('1234567820001')).toBe(false)
    expect(siretValide('abc')).toBe(false)
  })
  test('SIRET : exception de la règle publique (préfixe exporté par le module)', () => {
    const exception = `${PREFIXE_SIRET_EXCEPTION}12345`
    expect(luhnValide(exception)).toBe(false)
    expect(siretValide(exception)).toBe(true)
    expect(siretValide(`${PREFIXE_SIRET_EXCEPTION.replace('356', '357')}12345`)).toBe(false)
  })
})

describe('Comparaison de noms', () => {
  test('ignore majuscules, accents et forme juridique', () => {
    expect(nomsCoherents('Point Q Matériaux SAS', 'POINT Q MATERIAUX')).toBe(true)
  })
  test('accepte un nom contenu dans l’autre, refuse deux noms différents', () => {
    expect(nomsCoherents('LA POSTE - TEST FICTIF', 'LA POSTE')).toBe(true)
    expect(nomsCoherents('Bricolo Dépôt', 'Loxbel Location')).toBe(false)
  })
  test('accepte une petite faute de frappe', () => {
    expect(nomsCoherents('Electro Services', 'Electro Servises')).toBe(true)
  })
})

describe('Vérification 1 : totaux', () => {
  test('vert : HT + TVA = TTC', () => expect(controleTotaux(extr()).etat).toBe('ok'))
  test('vert : écart de 2 centimes toléré', () => expect(controleTotaux(extr({ montant_ttc: 120.02 })).etat).toBe('ok'))
  test('rouge : écart de 3 centimes', () => expect(controleTotaux(extr({ montant_ttc: 120.03 })).etat).toBe('anomalie'))
  test('rouge : total faux', () => expect(controleTotaux(extr({ montant_ttc: 130 })).etat).toBe('anomalie'))
  test('gris : un montant non lu', () => expect(controleTotaux(extr({ montant_tva: null })).etat).toBe('indisponible'))
  test('gris : pas d’extraction', () => expect(controleTotaux(null).phrase).toBe('Analyse non disponible pour cette facture.'))
  test('pas d’erreur d’arrondi (0,1 + 0,2 = 0,3)', () => expect(controleTotaux(extr({ montant_ht: 0.1, montant_tva: 0.2, montant_ttc: 0.3 })).etat).toBe('ok'))
})

describe('Vérification 2 : SIRET du fournisseur', () => {
  test('vert : valide, actif, nom cohérent', () => expect(controleSiret(extr()).etat).toBe('ok'))
  test('orange : nom différent de l’annuaire', () => {
    const x = extr({ annuaire: { interroge: true, disponible: true, trouve: true, actif: true, denomination: 'LOXBEL' } })
    expect(controleSiret(x).etat).toBe('alerte')
  })
  test('rouge : SIRET absent', () => expect(controleSiret(extr({ fournisseur: { ...vide, nom: 'X' } })).etat).toBe('anomalie'))
  test('rouge : SIRET invalide', () => expect(controleSiret(extr({ fournisseur: { ...vide, nom: 'X', siret: '12345678901234' } })).etat).toBe('anomalie'))
  test('rouge : inconnu dans l’annuaire', () => expect(controleSiret(extr({ annuaire: { interroge: true, disponible: true, trouve: false } })).etat).toBe('anomalie'))
  test('rouge : entreprise fermée', () => expect(controleSiret(extr({ annuaire: { interroge: true, disponible: true, trouve: true, actif: false, denomination: 'POINT Q' } })).etat).toBe('anomalie'))
  test('gris : annuaire indisponible', () => expect(controleSiret(extr({ annuaire: { interroge: true, disponible: false } })).etat).toBe('indisponible'))
  test('gris : pas d’extraction', () => expect(controleSiret(null).etat).toBe('indisponible'))
  test('4a. ni SIREN ni SIRET lisibles : rouge, phrase dédiée', () => {
    const c = controleSiret(extr({ fournisseur: { ...vide, nom: 'X' } }))
    expect(c.etat).toBe('anomalie'); expect(c.phrase).toBe('Aucun SIREN ni SIRET du fournisseur trouvé sur la facture.')
  })
  test('4b. SIREN valide sans SIRET : orange (agence non identifiée), phrase dédiée', () => {
    const c = controleSiret(extr({ fournisseur: { ...vide, nom: 'Point Q', siren: '123456782' } }))
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('ne donne que le SIREN')
  })
  test('4c. SIREN invalide sans SIRET : rouge', () => {
    expect(controleSiret(extr({ fournisseur: { ...vide, nom: 'X', siren: '123456789' } })).etat).toBe('anomalie')
  })
  test('4d. SIREN seul : les autres contrôles gardent le SIREN (sirenDe)', () => {
    expect(sirenDe(extr({ fournisseur: { ...vide, nom: 'X', siren: '123456782' } }))).toBe('123456782')
  })
})

describe('Vérification 3 : destinataire', () => {
  test('vert : SIRET de l’entreprise de l’espace', () => expect(dest(extr()).etat).toBe('ok'))
  test('vert : SIREN seul', () => expect(dest(extr({ destinataire: { ...vide, siren: IDENT.siren } })).etat).toBe('ok'))
  test('orange : seul le nom correspond (avec Construction)', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'Entreprise Test Construction' } })).etat).toBe('alerte'))
  test('orange : seule l’adresse de l’espace correspond', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'M. Gilles', adresse: '12 rue des Tests, 99999 Villeneuve-Test' } })).etat).toBe('alerte'))
  test('rouge : une autre entreprise (autre SIREN)', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'ENTREPRISE TEST', siren: '123456789' } })).etat).toBe('anomalie'))
  test('rouge : un autre nom sans numéro', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'Jean Orvaline', adresse: '2 rue X, Paris' } })).etat).toBe('anomalie'))
  test('gris : destinataire non lu', () => expect(dest(extr({ destinataire: { ...vide } })).etat).toBe('indisponible'))
})

describe('controlerFacture', () => {
  test('renvoie les huit vérifications actives (IBAN et lignes grises sans IBAN, historique ni lignes lues)', () => {
    expect(controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], []).map((c) => c.etat)).toEqual(['ok', 'ok', 'ok', 'ok', 'indisponible', 'indisponible', 'indisponible', 'indisponible'])
  })
  test('sans extraction : tout gris', () => {
    const r = controler({ extraction: null, extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], [])
    expect(r.map((c) => c.etat)).toEqual(Array(8).fill('indisponible'))
    expect(r[0].phrase).toBe('Analyse non disponible pour cette facture.')
  })
  test('PDF trop gros : gris ; les trois lectures donnent la raison', () => {
    const r = controler({ extraction: null, extraction_erreur: 'pdf_trop_gros', lignes_etat: 'non_lues' }, [], [], [], [])
    expect(r.every((c) => c.etat === 'indisponible')).toBe(true)
    expect(r.slice(0, 3).every((c) => c.phrase.includes('trop gros'))).toBe(true)
  })
})

describe('Doublons : normalisation', () => {
  test('numéro : casse et séparateurs multiples ramenés à un seul tiret', () => {
    expect(numeroNormalise(' fa-2026/0412 ')).toBe('FA-2026-0412')
    expect(numeroNormalise('FA  2026 -- 0412')).toBe('FA-2026-0412')
    expect(numeroNormalise('---')).toBeNull()
    expect(numeroNormalise(null)).toBeNull()
  })
  test('numéro : les séparateurs comptent (« A-1 » ≠ « A1 », « 2026-1-12 » ≠ « 2026-11-2 »)', () => {
    expect(numeroNormalise('A-1')).not.toBe(numeroNormalise('A1'))
    expect(numeroNormalise('2026-1-12')).not.toBe(numeroNormalise('2026-11-2'))
  })
  test('numéro : zéros de tête retirés seulement si tout est en chiffres', () => {
    expect(numeroNormalise('0012')).toBe('12')
    expect(numeroNormalise('0012')).toBe(numeroNormalise('12'))
    expect(numeroNormalise('000')).toBe('0')
    expect(numeroNormalise('A-001')).toBe('A-001')
    expect(numeroNormalise('00-12')).toBe('00-12')
  })
  test('SIREN : 9 premiers chiffres du SIRET ; deux établissements = même SIREN', () => {
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '123 456 782 00010' } }))).toBe('123456782')
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '12345678200028' } }))).toBe('123456782')
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '1234' } }))).toBeNull()
    expect(sirenDe(null)).toBeNull()
  })
  test('SIREN : SIRET à 13 chiffres = rien ; SIREN de 9 chiffres en repli ; clé de Luhn exigée', () => {
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '1234567820001' } }))).toBeNull()
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '', siren: '123456782' } }))).toBe('123456782')
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '12345678200010', siren: null } }))).toBe('123456782')
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '123456783', siren: '123456783' } }))).toBeNull()
    expect(sirenDe(extr({ fournisseur: { ...vide, siret: '12345678300010' } }))).toBeNull()
  })
})

describe('titres neutres', () => {
  test('le titre ne dit jamais le résultat ; la phrase le dit', () => {
    const t = controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], []).map((c) => c.titre)
    expect(t).toEqual(['Totaux', 'SIRET du fournisseur', 'Destinataire', 'Doublon', 'IBAN', 'IBAN et historique du fournisseur', 'IBAN partagé', 'Lignes'])
  })
})

describe('controleDoublon', () => {
  const lie = (o) => ({ id: 'x', statut: 'acceptee', numero: 'FA-1', numero_normalise: 'FA-1', montant_ttc: 120, date_facture: '2026-11-18', ...o })
  const moi = { id: 'me', numero: ' fa-1 ', montant_ttc: 120, date_facture: '2026-11-18', extraction: extr() }
  test('rouge : même SIREN et même numéro qu’une facture acceptée (casse et espaces ignorés)', () => {
    const r = controleDoublon(moi, [lie({ numero: 'FA-1' })])
    expect(r.etat).toBe('anomalie')
    expect(r.phrase).toBe('Doublon : la facture n° FA-1 de ce fournisseur est déjà acceptée.')
  })
  test('deux établissements du même SIREN : même fournisseur (le SIREN vient du SIRET lu)', () => {
    const autre = { ...moi, extraction: extr({ fournisseur: { ...vide, siret: '12345678200028' } }) }
    expect(controleDoublon(autre, [lie({})]).etat).toBe('anomalie')
  })
  test('orange : même numéro en attente ; ignoré si refusée ; vert sans jumelle', () => {
    expect(controleDoublon(moi, [lie({ statut: 'a_valider' })]).etat).toBe('alerte')
    expect(controleDoublon(moi, [lie({ statut: 'refusee' })]).etat).toBe('ok')
    expect(controleDoublon(moi, [lie({ numero_normalise: 'AUTRE', numero: 'AUTRE' })]).phrase).toBe('Aucun doublon trouvé.')
    expect(controleDoublon(moi, [lie({ id: 'me' })]).etat).toBe('ok')
  })
  test('numéro absent : repli orange (même TTC + même date), sinon gris', () => {
    const sans = { ...moi, numero: null, extraction: extr({ numero: null }) }
    expect(controleDoublon(sans, [lie({ numero: null, numero_normalise: null })]).etat).toBe('alerte')
    expect(controleDoublon(sans, [lie({ numero: null, numero_normalise: null, montant_ttc: 99 })]).etat).toBe('indisponible')
  })
  test('gris : SIREN non lu', () => {
    expect(controleDoublon({ ...moi, extraction: extr({ fournisseur: { ...vide, siret: null } }) }, [lie({})]).etat).toBe('indisponible')
    expect(controleDoublon({ ...moi, extraction: null }, [lie({})]).etat).toBe('indisponible')
  })
})

const IBAN_FR = 'FR7630006000011234567890189'
const IBAN_FR2 = 'FR1420041010050500013M02606'
const moiIban = (iban, o = {}) => ({ id: 'me', extraction: extr({ iban }), ...o })
const liee = (o) => ({ id: 'x', statut: 'acceptee', numero: 'A', numero_normalise: 'A', montant_ttc: 1, date_facture: null, fournisseur_siren: '123456782', iban_normalise: IBAN_FR, email_expediteur: 'compta@fournisseur.fr', fournisseur: 'Autre SA', ...o })

describe('IBAN : format', () => {
  test('valide : exemples connus de plusieurs pays, espaces et minuscules ignorés', () => {
    for (const i of [IBAN_FR, IBAN_FR2, 'DE89370400440532013000', 'GB82WEST12345698765432', 'ES9121000418450200051332', 'IT60X0542811101000000123456', 'NL91ABNA0417164300', 'BE68539007547034', 'CH9300762011623852957', 'LU280019400644750000']) expect(ibanValide(i), i).toBe(true)
    expect(ibanValide('fr76 3000 6000 0112 3456 7890 189')).toBe(true)
    expect(normaliserIban('fr76 3000-6000')).toBe('FR7630006000')
  })
  test('invalide : clé fausse, mauvaise longueur, pays inconnu, caractères', () => {
    expect(ibanValide('FR7630006000011234567890188')).toBe(false)
    expect(ibanValide('FR76300060000112345678901')).toBe(false)
    expect(ibanValide('ZZ7630006000011234567890189')).toBe(false)
    expect(ibanValide('')).toBe(false)
    expect(ibanValide('1234')).toBe(false)
  })
  test('vert : IBAN français valide (texte exact)', () => {
    const c = controleIban(moiIban(IBAN_FR))
    expect(c.etat).toBe('ok')
    expect(c.phrase).toBe('Format de l’IBAN correct. Cela ne prouve pas à qui appartient le compte.')
  })
  test('rouge : IBAN invalide, avec la mention de lecture possiblement fausse', () => {
    const c = controleIban(moiIban('FR7630006000011234567890188'))
    expect(c.etat).toBe('anomalie')
    expect(c.phrase).toContain('IBAN invalide : le format ne respecte pas la norme.')
    expect(c.phrase).toContain('mal lu')
  })
  test('orange : IBAN étranger valide (jamais rouge)', () => {
    const c = controleIban(moiIban('DE89 3704 0044 0532 0130 00'))
    expect(c.etat).toBe('alerte')
    expect(c.phrase).toContain('IBAN étranger')
  })
  test('gris : aucun IBAN lu (jamais rouge) ; anciennes factures sans le champ', () => {
    expect(controleIban(moiIban(null))).toMatchObject({ etat: 'indisponible', phrase: 'Aucun IBAN lu sur cette facture' })
    expect(controleIban({ extraction: extr() }).etat).toBe('indisponible')
    expect(controleIban({ extraction: null }).etat).toBe('indisponible')
  })
  test('lit la colonne calculée en priorité', () => {
    expect(controleIban({ iban_normalise: IBAN_FR, extraction: null }).etat).toBe('ok')
  })
})

describe('IBAN et historique du fournisseur', () => {
  const moi = moiIban(IBAN_FR)
  test('vert : identique à une facture acceptée (espaces et minuscules ignorés)', () => {
    expect(controleIbanHistorique(moiIban('fr76 3000 6000 0112 3456 7890 189'), [liee({})]).etat).toBe('ok')
  })
  test('rouge : différent des factures acceptées, avec la consigne de rappeler', () => {
    const c = controleIbanHistorique(moi, [liee({ iban_normalise: IBAN_FR2 })])
    expect(c.etat).toBe('anomalie')
    expect(c.phrase).toBe('L’IBAN a changé depuis les factures précédentes de ce fournisseur : appelle-le sur un numéro que tu connais déjà avant d’accepter.')
  })
  test('orange : premier IBAN (aucune facture)', () => {
    const c = controleIbanHistorique(moi, [])
    expect(c.etat).toBe('alerte')
    expect(c.phrase).toContain('Premier IBAN vu pour ce fournisseur')
  })
  test('une facture non acceptée (à valider ou refusée) ne compte pas comme historique', () => {
    expect(controleIbanHistorique(moi, [liee({ statut: 'a_valider' }), liee({ statut: 'refusee' })]).etat).toBe('alerte')
    expect(controleIbanHistorique(moi, [liee({ statut: 'a_valider' }), liee({ iban_normalise: IBAN_FR2 })]).etat).toBe('anomalie')
  })
  test('une facture ne se compare pas à elle-même', () => {
    expect(controleIbanHistorique(moi, [liee({ id: 'me' })]).etat).toBe('alerte')
  })
  test('acceptées sans IBAN lu (anciennes) : pas de référence, orange', () => {
    expect(controleIbanHistorique(moi, [liee({ iban_normalise: null })]).etat).toBe('alerte')
  })
  test('un ancien IBAN accepté puis un nouveau accepté : les deux sont connus', () => {
    expect(controleIbanHistorique(moi, [liee({ iban_normalise: IBAN_FR2 }), liee({})]).etat).toBe('ok')
  })
  test('même SIREN, autre établissement : même fournisseur (le SIREN vient du SIRET)', () => {
    const autre = { id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: '12345678200028' } }) }
    expect(controleIbanHistorique(autre, [liee({})]).etat).toBe('ok')
  })
  test('gris : pas d’IBAN, ou SIREN non lu', () => {
    expect(controleIbanHistorique(moiIban(null), [liee({})]).etat).toBe('indisponible')
    expect(controleIbanHistorique({ id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null } }) }, [liee({})]).etat).toBe('indisponible')
  })
})

describe('IBAN partagé', () => {
  const moi = moiIban(IBAN_FR)
  test('rouge : même IBAN sur une facture ACCEPTÉE d’un autre SIREN (piège accepté par erreur), avec le nom', () => {
    const c = controleIbanPartage(moi, [liee({ statut: 'acceptee', fournisseur_siren: '222222226', fournisseur: 'Bâtiment Fictif' })])
    expect(c.etat).toBe('anomalie'); expect(c.phrase).toContain('Bâtiment Fictif')
  })
  test('orange : même IBAN seulement sur une facture encore à valider d’un autre SIREN (nom non cité)', () => {
    const c = controleIbanPartage(moi, [liee({ statut: 'a_valider', fournisseur_siren: '222222226', fournisseur: 'Bâtiment Fictif' })])
    expect(c.etat).toBe('alerte'); expect(c.phrase).not.toContain('Bâtiment Fictif')
  })
  test('vrai titulaire (facture acceptée de mon SIREN avec cet IBAN) + piège REFUSÉ chez un autre SIREN : vert', () => {
    const titulaire = liee({ id: 'ok1', statut: 'acceptee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR })
    const c = controleIbanPartage(moi, [liee({ statut: 'refusee', fournisseur_siren: '222222226', fournisseur: 'Fournisseur piège' })], [titulaire])
    expect(c.etat).toBe('ok')
  })
  test('refusée sous le SIREN B, puis même IBAN sous le SIREN C (aucun titulaire connu) : jamais vert, orange', () => {
    const c = controleIbanPartage(moi, [liee({ statut: 'refusee', fournisseur_siren: '222222226' })], [])
    expect(c.etat).toBe('alerte'); expect(c.phrase).toContain('figure sur une facture refusée d’un autre fournisseur')
    expect(controleIbanPartage(moi, [liee({ statut: 'refusee', fournisseur_siren: '222222226' })], null).etat).toBe('alerte') // historique illisible : titulaire inconnu
  })
  test('une facture ACCEPTÉE chez un autre SIREN reste rouge, même si je suis le titulaire connu ; les noms viennent des acceptées seulement', () => {
    const titulaire = liee({ id: 'ok1', statut: 'acceptee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR })
    const c = controleIbanPartage(moi, [liee({ id: 'v', statut: 'a_valider', fournisseur_siren: '111111118', fournisseur: 'Nom à valider' }), liee({ id: 'x', statut: 'acceptee', fournisseur_siren: '222222226', fournisseur: 'Nom accepté' })], [titulaire])
    expect(c.etat).toBe('anomalie'); expect(c.phrase).toContain('Nom accepté'); expect(c.phrase).not.toContain('Nom à valider')
  })
  test('recherche incomplète (null) : indisponible, à confirmer, jamais vert', () => {
    const c = controleIbanPartage(moi, null)
    expect(c.etat).toBe('indisponible'); expect(c.aConfirmer).toBe(true)
  })
  test('refusée + acceptée d’un autre SIREN : l’acceptée suffit (rouge)', () => {
    const c = controleIbanPartage(moi, [liee({ id: 'r', statut: 'refusee', fournisseur_siren: '222222226' }), liee({ id: 'x', statut: 'acceptee', fournisseur_siren: '999999998' })])
    expect(c.etat).toBe('anomalie')
  })
  test('vert : même IBAN seulement chez le même SIREN, ou nulle part', () => {
    expect(controleIbanPartage(moi, [liee({})]).etat).toBe('ok')
    expect(controleIbanPartage(moi, []).etat).toBe('ok')
    expect(controleIbanPartage(moi, [liee({ fournisseur_siren: '222222226', iban_normalise: IBAN_FR2 })]).etat).toBe('ok')
  })
  test('gris : pas d’IBAN ou SIREN non lu', () => {
    expect(controleIbanPartage(moiIban(null), []).etat).toBe('indisponible')
    expect(controleIbanPartage({ id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null } }) }, []).etat).toBe('indisponible')
  })
})

describe('Adresse d’envoi : contrôle retiré (PR A d’Achats, D25 = B, A.2 et A.3)', () => {
  test('A.3 la fonction du contrôle n’existe plus ; une facture n’a plus que 8 contrôles et aucun ne compare l’adresse d’envoi', () => {
    expect(tousLesControles.controleAdresseEnvoi).toBe(undefined)
    expect(tousLesControles.estDeposeeALaMain).toBe(undefined)
    const c = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, email_expediteur: 'Compta@Fournisseur.fr' }, [liee({ email_expediteur: 'autre@x.fr' })], [], [], [])
    expect(c).toHaveLength(8)
    expect(c.some((x) => x.id === 'adresse-envoi')).toBe(false)
    expect(alertesAffichees(c).some((a) => /envoi/i.test(a.message))).toBe(false)
  })
})

describe('synthèse et liste', () => {
  test('trois lignes « bientôt » seulement', () => expect(CONTROLES_BIENTOT.map((c) => c.titre)).toEqual(['Taux de TVA', 'Dates', 'N° de TVA intracommunautaire']))
  test('phrases de synthèse, jamais « sûre »', () => {
    const ok = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, email_expediteur: 'a@b.fr' }, [liee({ id: 'z', numero_normalise: 'Z', numero: 'Z', email_expediteur: 'a@b.fr' })], [], [], [])
    expect(synthese(ok)).not.toMatch(/sûr/)
    expect(synthese([{ id: 'a', titre: 'a', etat: 'alerte', phrase: '' }, { id: 'b', titre: 'b', etat: 'anomalie', phrase: '' }])).toBe('2 points à vérifier avant d’accepter (dont 1 anomalie).')
    expect(synthese([{ id: 'a', titre: 'a', etat: 'ok', phrase: '' }])).toBe('Aucun point d’attention détecté par l’outil.')
  })
  test('les nouveaux contrôles orange ou rouge partent dans les alertes du serveur', async () => {
    const c = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null }, [liee({ iban_normalise: IBAN_FR2 })], [liee({ fournisseur_siren: '222222226' })], [], [])
    const codes = alertesAffichees(c).map((a) => a.code)
    expect(codes).toContain('iban-historique')
    expect(codes).toContain('iban-partage')
  })
})

describe('Doublon : jamais vert quand la vérification est impossible', () => {
  const moi = { id: 'me', numero: 'FA-1', montant_ttc: 120, date_facture: '2026-11-18', extraction: extr() }
  test('historique non lu (erreur ou limite dépassée) : gris « Vérification indisponible », à confirmer', () => {
    const c = controleDoublon(moi, null)
    expect(c).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(c.phrase).toContain('Vérification indisponible')
  })
  test('SIREN absent ou numéro absent : « Doublon non vérifiable », à confirmer', () => {
    const a = controleDoublon({ ...moi, extraction: extr({ fournisseur: { ...vide, siret: null } }) }, [])
    expect(a).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(a.phrase).toContain('Doublon non vérifiable')
    const b = controleDoublon({ ...moi, numero: null, extraction: extr({ numero: null }) }, [])
    expect(b).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(b.phrase).toContain('Doublon non vérifiable')
  })
  test('un contrôle à confirmer part dans les alertes envoyées au serveur (orange), les autres gris non', async () => {
    const c = controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'non_lues' }, null, null, [], [])
    const a = alertesAffichees(c)
    expect(a.map((x) => x.code)).toEqual(['doublon'])
    expect(a[0].niveau).toBe('orange')
    expect(synthese(c)).toMatch(/à vérifier avant d’accepter/)
  })
  test('« historique non lu » ne rend jamais « IBAN et historique » ni « IBAN partagé » verts', () => {
    const c = controler({ extraction: extr({ iban: 'FR7630006000011234567890189' }), extraction_erreur: null }, null, null, [], [])
    for (const id of ['iban-historique', 'iban-partage']) expect(c.find((x) => x.id === id)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
  })
})

describe('Contrôle « Lignes » (8e et dernier contrôle actif)', () => {
  const lignes = [{ position: 1 }, { position: 2 }]
  test('titre neutre « Lignes »', () => expect(controleLignes({ lignes_etat: 'lues' }, lignes).titre).toBe('Lignes'))
  test('lignes non lues : gris simple, sans motif exigé', () => {
    const c = controleLignes({ lignes_etat: 'non_lues' }, [])
    expect(c).toMatchObject({ etat: 'indisponible' })
    expect(c.aConfirmer).toBeUndefined()
    expect(c.phrase).toContain('Lignes non lues')
  })
  test('lues : vert', () => expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100 }, lignes).etat).toBe('ok'))
  test('somme différente : orange, jamais rouge, avec l’écart', () => {
    const c = controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 410, montant_ht: 420 }, lignes)
    expect(c.etat).toBe('alerte')
    expect(c.phrase).toMatch(/La somme des lignes ne correspond pas au total HT : écart de 10,00\s€\./)
  })
  test('avoir : la valeur absolue de la somme est comparée au total HT', () => {
    const c = controleLignes({ type_document: 'avoir', lignes_etat: 'somme_ecart', lignes_somme_ht: -95, montant_ht: 100 }, lignes)
    expect(c.phrase).toMatch(/écart de 5,00\s€/)
  })
  test('lignes lues mais total HT ou somme illisible : gris à confirmer, jamais vert', () => {
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: null }, lignes)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: null, montant_ht: 100 }, lignes)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(controleLignes({ lignes_etat: 'somme_ecart', montant_ht: null }, lignes).phrase).toMatch(/total HT n’a pas pu être lu/)
  })
  test('état « lues » ou « somme_ecart » avec zéro ligne : gris à confirmer', () => {
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 1, montant_ht: 1 }, [])).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 2 }, [])).toMatchObject({ etat: 'indisponible', aConfirmer: true })
  })
  test('lecture des lignes en échec : gris À CONFIRMER (jamais vert, motif exigé)', () => {
    expect(controleLignes({ lignes_etat: 'lues' }, null)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
  })
  test('état des lignes absent de la base (colonne absente) : gris à confirmer', () => {
    expect(controleLignes({}, lignes)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
    expect(controleLignes({ lignes_etat: 'bizarre' }, lignes)).toMatchObject({ etat: 'indisponible', aConfirmer: true })
  })
  test('l’orange et le gris à confirmer partent dans les alertes de la décision ; le gris simple non', async () => {
    expect(alertesAffichees([controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 2 }, lignes)]).map((a) => a.niveau)).toEqual(['orange'])
    expect(alertesAffichees([controleLignes({ lignes_etat: 'lues' }, null)]).map((a) => a.niveau)).toEqual(['orange'])
    expect(alertesAffichees([controleLignes({ lignes_etat: 'non_lues' }, [])])).toEqual([])
  })
  test('est le dernier contrôle de controlerFacture (le 8e) et ne contient jamais « fraude », « arnaque » ni « sûre »', () => {
    const r = controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 100 }, [], [], lignes, [])
    expect(r).toHaveLength(8)
    expect(r[7].id).toBe('lignes')
    expect(r[7].phrase).not.toMatch(/fraude|arnaque|sûre/i)
  })
})

describe('Avoirs : le contrôle Totaux compare en valeur absolue', () => {
  test('un avoir lu avec des montants négatifs est cohérent', () => {
    expect(controleTotaux(extr({ montant_ht: -100, montant_tva: -20, montant_ttc: -120 }), true).etat).toBe('ok')
  })
  test('un avoir aux totaux faux reste une anomalie', () => {
    expect(controleTotaux(extr({ montant_ht: -100, montant_tva: -20, montant_ttc: -130 }), true).etat).toBe('anomalie')
  })
  test('une facture normale aux montants négatifs n’est PAS adoucie (valeur absolue seulement pour un avoir)', () => {
    expect(controleTotaux(extr({ montant_ht: -100, montant_tva: 20, montant_ttc: 120 })).etat).toBe('anomalie')
  })
  test('controlerFacture passe le type de document au contrôle Totaux', () => {
    const r = controler({ extraction: extr({ montant_ht: -100, montant_tva: -20, montant_ttc: -120 }), extraction_erreur: null, type_document: 'avoir', lignes_etat: 'non_lues' }, [], [], [], [])
    expect(r[0].etat).toBe('ok')
  })
})

describe('une facture refusée ne sert jamais de preuve', () => {
  const moi = moiIban(IBAN_FR)
  test('historique : seules les factures acceptées servent de référence (un IBAN vu sur une refusée ne compte pas)', () => {
    const c = controleIbanHistorique(moi, [liee({ statut: 'refusee', iban_normalise: IBAN_FR2, fournisseur_siren: '123456782' })])
    expect(c.etat).toBe('alerte') // « premier IBAN vu » : aucune acceptée à comparer, et pas d'accusation de changement d'IBAN
  })
  test('doublon : une facture refusée n’accuse pas l’originale', () => {
    const c = controleDoublon({ id: 'me', numero: 'A', numero_normalise: 'A', montant_ttc: 1, date_facture: null, fournisseur_siren: '123456782', extraction: null }, [liee({ statut: 'refusee', numero_normalise: 'A' })])
    expect(c.etat).toBe('ok')
  })
})

describe('5 : IBAN vérifié (lexique IBAN, PR A15-1)', () => {
  const moi = moiIban(IBAN_FR)
  const conf = (o = {}) => ({ iban: IBAN_FR, siren: '123456782', revoque_le: null, ...o })
  const avecSiren = { ...moi, fournisseur_siren: '123456782' }
  const REV = '2026-11-20T10:00:00Z'
  test('5 : un IBAN vérifié pour ce SIREN est vert, même sans facture acceptée, avec la date et la réponse', () => {
    const c = controleIbanHistorique(avecSiren, [], [{ ...conf(), confirme_le: '2026-11-10T10:00:00Z', moyen_verification: 'Appel' }])
    expect(c).toMatchObject({ etat: 'ok', phrase: 'IBAN vérifié pour ce fournisseur le 10/11/2026 (Appel).' })
  })
  test('5 : sans vérification, le comportement d\'avant est inchangé (premier IBAN : orange)', () => {
    expect(controleIbanHistorique(avecSiren, [], []).etat).toBe('alerte')
    expect(controleIbanHistorique(avecSiren, []).etat).toBe('alerte')
  })
  test('5 : une vérification annulée (type non précisé) est ROUGE « IBAN suspect » (même si l\'historique est identique), avec la date et le motif', () => {
    const ancienne = liee({ statut: 'acceptee', iban_normalise: IBAN_FR })
    const c = controleIbanHistorique(avecSiren, [ancienne], [conf({ revoque_le: REV, motif_revocation: 'RIB piraté' })])
    expect(c).toMatchObject({ etat: 'anomalie', phrase: 'IBAN suspect : la vérification de cet IBAN a été annulée le 20/11/2026 (RIB piraté). Appelle-le sur un numéro que tu connais déjà avant d’accepter.' })
  })
  test('5 : annulée puis vérifiée de nouveau : vert', () => {
    expect(controleIbanHistorique(avecSiren, [], [conf({ revoque_le: REV, motif_revocation: 'x' }), conf()]).etat).toBe('ok')
  })
  test('5 : IBAN vérifié pour un autre SIREN : rouge sur « IBAN partagé » ; vérifié puis plus vérifié chez un autre SIREN : au moins orange', () => {
    expect(controleIbanPartage(avecSiren, [], [], [conf({ siren: '222222226' })])).toMatchObject({ etat: 'anomalie', phrase: 'Cet IBAN est vérifié pour un autre fournisseur : appelle avant d’accepter.' })
    expect(controleIbanPartage(avecSiren, [], [], [conf({ siren: '222222226', revoque_le: REV })])).toMatchObject({ etat: 'alerte', phrase: 'Cet IBAN a été vérifié pour un autre fournisseur, puis ne l’est plus : appelle avant d’accepter.' })
    expect(controleIbanPartage(avecSiren, [], [], []).etat).toBe('ok')
  })
  test('5 : vérifié pour moi ne masque pas une facture d\'un autre SIREN : acceptée = rouge, à valider = orange', () => {
    const moiConfirme = [conf()]
    expect(controleIbanPartage(avecSiren, [liee({ statut: 'acceptee', fournisseur_siren: '222222226' })], [], moiConfirme).etat).toBe('anomalie')
    expect(controleIbanPartage(avecSiren, [liee({ statut: 'a_valider', fournisseur_siren: '222222226' })], [], moiConfirme).etat).toBe('alerte')
  })
  test('5 : liste des vérifications illisible (null) : jamais de vert, mais une anomalie d\'historique reste rouge', () => {
    expect(controleIbanHistorique(avecSiren, [liee({ statut: 'acceptee', iban_normalise: IBAN_FR })], null).etat).toBe('indisponible')
    expect(controleIbanPartage(avecSiren, [], [], null).etat).toBe('indisponible')
    expect(controleIbanPartage(avecSiren, [], [], null).aConfirmer).toBe(true)
    expect(controleIbanPartage(avecSiren, [], [], null).phrase).toBe('Vérification indisponible : la liste des IBAN vérifiés n’a pas pu être lue. Réessaie avant d’accepter.')
    expect(controleIbanHistorique(avecSiren, [liee({ statut: 'acceptee', iban_normalise: IBAN_FR2 })], null).etat).toBe('anomalie')
  })
  test('5 : liste des IBAN faux illisible (null) : jamais de vert non plus (historique et partage)', () => {
    expect(controleIbanHistorique(avecSiren, [], [conf()], null).etat).toBe('indisponible')
    expect(controleIbanPartage(avecSiren, [], [], [], null).etat).toBe('indisponible')
  })
  test('5 : sans SIREN, une vérification ne rend jamais le contrôle vert', () => {
    const sansSiren = { id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null } }) }
    expect(controleIbanHistorique(sansSiren, [], [conf()]).etat).toBe('indisponible')
    expect(controleIbanPartage(sansSiren, [], [], [conf()]).etat).toBe('indisponible')
  })
  test('5 : controlerFacture transmet les vérifications et les IBAN faux', () => {
    const f = { id: 'me', statut: 'a_valider', numero: 'A', numero_normalise: 'A', montant_ttc: 1, date_facture: null, fournisseur_siren: '123456782', iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null }
    expect(controler(f, [], [], [], [conf()]).find((c) => c.id === 'iban-historique')?.etat).toBe('ok')
    expect(controler(f, [], [], [], [conf({ revoque_le: REV })]).find((c) => c.id === 'iban-historique')?.etat).toBe('anomalie')
    const faux = [{ iban: IBAN_FR, siren: '123456782', declare_le: '2026-11-25T10:00:00Z', reponse: 'Pas son compte' }]
    expect(controlerFactureBrut(f, [], [], [], [], IDENT, faux).find((c) => c.id === 'iban-historique')).toMatchObject({ etat: 'anomalie', phrase: 'IBAN faux : déclaré faux le 25/11/2026 (Pas son compte). Ne paie pas sur cet IBAN.' })
  })
})

// Corrections de l'essai réel du 28/11/2026 : textes. Mots du lexique IBAN depuis la PR A15-1.
describe('T1 IBAN : un seul message cohérent quand le fournisseur a déjà un IBAN vérifié', () => {
  const moi = moiIban(IBAN_FR)
  const confAutre = (o = {}) => ({ id: 'k', fournisseur_id: 'fo', siren: '123456782', iban: IBAN_FR2, confirme_le: '2026-06-01T08:00:00Z', revoque_le: null, motif_revocation: null, ...o })
  test('T1 un AUTRE IBAN est vérifié pour ce fournisseur : plus de « Premier IBAN vu », « IBAN suspect : ce n’est pas l’IBAN vérifié de ce fournisseur » (rouge)', () => {
    const c = controleIbanHistorique(moi, [], [confAutre()])
    expect(c.etat).toBe('anomalie')
    expect(c.phrase).toBe('IBAN suspect : ce n’est pas l’IBAN vérifié de ce fournisseur. Appelle-le sur un numéro que tu connais déjà avant d’accepter.')
  })
  test('T1 l’ancien IBAN vérifié ne l’est plus : « Nouvel IBAN », jamais « Premier IBAN vu » (toujours orange)', () => {
    const c = controleIbanHistorique(moi, [], [confAutre({ revoque_le: '2026-11-20T08:00:00Z', motif_revocation: 'Changement' })])
    expect(c.etat).toBe('alerte')
    expect(c.phrase).toBe('Nouvel IBAN pour ce fournisseur : son ancien IBAN n’est plus vérifié et celui-ci ne l’est pas encore. Appelle-le sur un numéro que tu connais déjà avant d’accepter.')
  })
  test('T1 aucun IBAN vérifié pour ce fournisseur (celui d’un autre SIREN ne compte pas) : « Premier IBAN vu » reste juste', () => {
    expect(controleIbanHistorique(moi, [], []).phrase).toContain('Premier IBAN vu pour ce fournisseur')
    expect(controleIbanHistorique(moi, [], [confAutre({ siren: '222222226' })]).phrase).toContain('Premier IBAN vu pour ce fournisseur')
  })
})

// PR A15-1 (28/11/2026) : une seule fonction pure, etatIban, décide de l'état d'un IBAN pour un fournisseur ; l'historique en prend la couleur.
describe('I7 états de l’IBAN (etatIban)', () => {
  const S = '123456782'
  const AUTRE = '222222226'
  const IBAN_X = 'DE89370400440532013000'
  const v = (o = {}) => ({ id: 'k', fournisseur_id: 'fo', siren: S, iban: IBAN_FR, confirme_le: '2026-06-01T10:00:00Z', revoque_le: null, motif_revocation: null, moyen_verification: null, ...o })
  const faux = (o = {}) => ({ id: 'z', siren: S, iban: IBAN_FR, declare_le: '2026-11-25T10:00:00Z', reponse: 'Le gérant dit que ce n’est pas son compte', ...o })
  const etat = (verifications, o = {}) => etatIban({ iban: IBAN_FR, siren: S, verifications, faux: [], ...o })

  test('I7-1 les cinq états, avec leur mot du lexique et leur couleur', () => {
    expect(etat([v()]).etat).toBe('verifie')
    expect(etat([]).etat).toBe('a_verifier')
    expect(etat([v({ siren: AUTRE })]).etat).toBe('suspect')
    expect(etat([v()], { faux: [faux()] }).etat).toBe('faux')
    expect(etat([v({ revoque_le: '2026-11-20T10:00:00Z', motif_revocation_type: 'iban_change' })]).etat).toBe('ancien')
    expect(Object.fromEntries(Object.entries(ETATS_IBAN).map(([k, x]) => [k, `${x.mot}|${x.couleur}`]))).toEqual({
      verifie: 'IBAN vérifié|ok', a_verifier: 'IBAN à vérifier|alerte', suspect: 'IBAN suspect|anomalie', faux: 'IBAN faux|anomalie', ancien: 'Ancien IBAN|alerte',
    })
  })
  test('I7-2 chaque raison de « suspect » : vérifié ailleurs, vérification annulée, autre IBAN vérifié, invalide, vu ailleurs', () => {
    expect(etat([v({ siren: AUTRE })])).toMatchObject({ code: 'verifie_ailleurs', raison: 'Cet IBAN est vérifié pour un autre fournisseur' })
    expect(etat([v({ revoque_le: '2026-11-20T10:00:00Z', motif_revocation: 'RIB piraté', motif_revocation_type: 'fraude_suspectee' })]))
      .toMatchObject({ code: 'verification_annulee', raison: 'La vérification de cet IBAN a été annulée le 20/11/2026 (RIB piraté)' })
    expect(etat([v({ iban: IBAN_FR2 })])).toMatchObject({ code: 'autre_iban_verifie', raison: 'Ce n’est pas l’IBAN vérifié de ce fournisseur' })
    expect(etatIban({ iban: 'FR7630006000011234567890188', siren: S, verifications: [], faux: [] })).toMatchObject({ etat: 'suspect', code: 'invalide', raison: 'Cet IBAN n’est pas valide : il a peut-être été mal lu' })
    expect(etat([], { vuAilleurs: true })).toMatchObject({ etat: 'suspect', code: 'vu_ailleurs', raison: 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur' })
  })
  test('I7-3 plusieurs IBAN vérifiés pour le même fournisseur : tous verts (aucun n’est « ancien » tant qu’il est vérifié)', () => {
    const deux = [v({ id: 'a' }), v({ id: 'b', iban: IBAN_X, confirme_le: '2026-11-21T10:00:00Z' })]
    expect(etat(deux).etat).toBe('verifie')
    expect(etatIban({ iban: IBAN_X, siren: S, verifications: deux, faux: [] }).etat).toBe('verifie')
    expect(controleIbanHistorique(moiIban(IBAN_FR, { fournisseur_siren: S }), [], deux).etat).toBe('ok')
  })
  test('I7-4 retrait de type iban_change → ancien ; tout autre type (non_precise, vide, erreur_de_saisie, fraude_suspectee, autre) → suspect', () => {
    const R = '2026-11-20T10:00:00Z'
    expect(etat([v({ revoque_le: R, motif_revocation_type: 'iban_change' })])).toMatchObject({ etat: 'ancien', raison: 'Le fournisseur a changé d’IBAN le 20/11/2026' })
    for (const type of ['non_precise', '', null, 'erreur_de_saisie', 'fraude_suspectee', 'autre']) {
      expect(etat([v({ revoque_le: R, motif_revocation: 'Motif', motif_revocation_type: type })]).etat).toBe('suspect')
    }
    // Le dernier retrait compte : vérifié, retiré « changé », revérifié puis annulé pour fraude → suspect.
    expect(etat([v({ id: 'a', revoque_le: '2026-10-01T10:00:00Z', motif_revocation_type: 'iban_change' }), v({ id: 'b', revoque_le: R, motif_revocation_type: 'fraude_suspectee' })]).etat).toBe('suspect')
  })
  test('I7-5 base Supabase (colonne du type absente) : le début du motif décide (« Le fournisseur a changé d’IBAN » → ancien, « IBAN faux » → faux, sinon suspect)', () => {
    const R = '2026-11-20T10:00:00Z'
    expect(etat([v({ revoque_le: R, motif_revocation: 'Le fournisseur a changé d’IBAN : nouvelle banque' })]).etat).toBe('ancien')
    expect(etat([v({ revoque_le: R, motif_revocation: "Le fournisseur a changé d'IBAN" })]).etat).toBe('ancien')
    expect(etat([v({ revoque_le: R, motif_revocation: 'IBAN faux : pas son compte' })]).etat).toBe('faux')
    expect(etat([v({ revoque_le: R, motif_revocation: 'Changement de banque' })]).etat).toBe('suspect')
    // Base Cloud SQL : le type fait foi, le motif ne compte pas.
    expect(etat([v({ revoque_le: R, motif_revocation: 'Le fournisseur a changé d’IBAN', motif_revocation_type: 'non_precise' })]).etat).toBe('suspect')
  })
  test('I7-6 IBAN faux : seulement pour ce SIREN ; il passe avant tout ; un IBAN faux chez un autre fournisseur rend « IBAN partagé » rouge', () => {
    expect(etat([v()], { faux: [faux({ siren: AUTRE })] }).etat).toBe('verifie')
    expect(etat([], { faux: [faux(), faux({ id: 'y', declare_le: '2026-11-26T10:00:00Z', reponse: 'Deuxième avis' })] })).toMatchObject({ etat: 'faux', raison: 'Déclaré faux le 26/11/2026 (Deuxième avis)' })
    expect(controleIbanPartage(moiIban(IBAN_FR, { fournisseur_siren: S }), [], [], [], [faux({ siren: AUTRE })]))
      .toMatchObject({ etat: 'anomalie', phrase: 'Cet IBAN a été déclaré faux pour un autre fournisseur : appelle avant d’accepter.' })
  })
})

// Décision de Jérôme du 28/11/2026 (IBAN différent de l'IBAN vérifié = ROUGE, sans bloquer « Accepter »), reprise par etatIban depuis la PR A15-1.
describe('IBAN couleurs : historique d’après l’état de l’IBAN', () => {
  const S = '123456782'
  const IBAN_X = 'DE89370400440532013000'
  const moi = moiIban(IBAN_FR, { fournisseur_siren: S })
  const c = (o = {}) => ({ id: 'k', fournisseur_id: 'fo', siren: S, iban: IBAN_FR2, confirme_le: '2026-06-01T10:00:00Z', revoque_le: null, motif_revocation: null, moyen_verification: null, ...o })
  const PAS_VERIFIE = 'IBAN suspect : ce n’est pas l’IBAN vérifié de ce fournisseur. Appelle-le sur un numéro que tu connais déjà avant d’accepter.'
  const ANCIEN_20 = 'Ancien IBAN : le fournisseur a changé d’IBAN le 20/11/2026. Vérifie lequel payer.'
  const NOUVEAU_21 = c({ id: 'nv', confirme_le: '2026-11-21T10:00:00Z' })
  const hist = (mf, ibans, f = moi, faux = []) => controleIbanHistorique(f, mf, ibans, faux)

  test('C1 IBAN inconnu alors qu’un autre IBAN est vérifié : ROUGE « IBAN suspect », avec ou sans factures acceptées', () => {
    expect(hist([], [c()])).toMatchObject({ etat: 'anomalie', phrase: PAS_VERIFIE })
    expect(hist([liee({ iban_normalise: IBAN_X, date_decision: '2025-03-03T10:00:00Z' })], [c()])).toMatchObject({ etat: 'anomalie', phrase: PAS_VERIFIE })
    expect(hist([liee({ iban_normalise: IBAN_FR2, date_decision: '2025-03-03T10:00:00Z' })], [c()])).toMatchObject({ etat: 'anomalie', phrase: PAS_VERIFIE })
  })
  test('C2 le fournisseur a changé d’IBAN (type iban_change), un nouveau est vérifié : ORANGE « Ancien IBAN… » avec la date du changement', () => {
    const ancien = c({ id: 'an', iban: IBAN_FR, revoque_le: '2026-11-20T10:00:00Z', motif_revocation: 'Nouvelle banque', motif_revocation_type: 'iban_change' })
    expect(hist([], [ancien, NOUVEAU_21])).toMatchObject({ etat: 'alerte', phrase: ANCIEN_20 })
    expect(hist([], [ancien])).toMatchObject({ etat: 'alerte', phrase: ANCIEN_20 })
  })
  test('C3 un IBAN jamais vérifié, vu sur une facture acceptée, alors qu’un autre est vérifié : ROUGE (Décision prise seul, A15-1 : seul un changement déclaré rend « ancien »)', () => {
    expect(hist([liee({ iban_normalise: IBAN_FR, date_decision: '2025-03-03T10:00:00Z' })], [NOUVEAU_21])).toMatchObject({ etat: 'anomalie', phrase: PAS_VERIFIE })
  })
  test('C4 non-régression : IBAN vérifié vert ; vérification annulée rouge ; « Premier IBAN vu » ; « Nouvel IBAN » ; liste illisible jamais verte', () => {
    expect(hist([], [c({ iban: IBAN_FR, moyen_verification: 'Appel' })])).toMatchObject({ etat: 'ok', phrase: 'IBAN vérifié pour ce fournisseur le 01/06/2026 (Appel).' })
    const rev = hist([], [c({ iban: IBAN_FR, revoque_le: '2026-11-20T10:00:00Z', motif_revocation: 'RIB piraté' })])
    expect(rev).toMatchObject({ etat: 'anomalie', phrase: 'IBAN suspect : la vérification de cet IBAN a été annulée le 20/11/2026 (RIB piraté). Appelle-le sur un numéro que tu connais déjà avant d’accepter.' })
    expect(hist([], [])).toMatchObject({ etat: 'alerte', phrase: 'Premier IBAN vu pour ce fournisseur : aucune facture acceptée ne permet de le comparer.' })
    const nv = hist([], [c({ revoque_le: '2026-11-20T10:00:00Z' })])
    expect(nv.etat).toBe('alerte')
    expect(nv.phrase).toMatch(/^Nouvel IBAN pour ce fournisseur/)
    expect(hist([liee({ iban_normalise: IBAN_FR })], [])).toMatchObject({ etat: 'ok', phrase: 'Même IBAN que sur les factures déjà acceptées de ce fournisseur.' })
    expect(hist([liee({ iban_normalise: IBAN_FR })], null).etat).toBe('indisponible')
    expect(hist([liee({ iban_normalise: IBAN_FR2 })], []).phrase).toMatch(/^L’IBAN a changé depuis/)
  })
  test('C5 facture décidée : la phrase orange reste identique, la rouge perd seulement le conseil, états inchangés', () => {
    expect(phraseApresDecision(ANCIEN_20)).toBe(ANCIEN_20)
    const f = { id: 'me', statut: 'acceptee', fournisseur_siren: S, iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, lignes_etat: 'lues' }
    const ancien = c({ id: 'an', iban: IBAN_FR, revoque_le: '2026-11-20T10:00:00Z', motif_revocation: 'Nouvelle banque', motif_revocation_type: 'iban_change' })
    const avant = controler(f, [], [], [], [ancien, NOUVEAU_21])
    const apres = controlesApresDecision(avant)
    expect(apres.find((x) => x.id === 'iban-historique')).toMatchObject({ etat: 'alerte', phrase: ANCIEN_20 })
    expect(apres.map((x) => x.etat)).toEqual(avant.map((x) => x.etat))
    const rouge = controlesApresDecision(controler(f, [], [], [], [c()])).find((x) => x.id === 'iban-historique')
    expect(rouge).toMatchObject({ etat: 'anomalie', phrase: 'IBAN suspect : ce n’est pas l’IBAN vérifié de ce fournisseur.' })
    const faux = controlesApresDecision(controlerFactureBrut(f, [], [], [], [], IDENT, [{ iban: IBAN_FR, siren: S, declare_le: '2026-11-25T10:00:00Z', reponse: 'Pas son compte' }])).find((x) => x.id === 'iban-historique')
    expect(faux.phrase).toBe('IBAN faux : déclaré faux le 25/11/2026 (Pas son compte). Ne paie pas sur cet IBAN.')
  })
  test('C6 la facture porte un IBAN vérifié : vert, même s’il a été annulé puis vérifié de nouveau, même si un autre IBAN est vérifié plus tard', () => {
    const recent = c({ id: 'r', iban: IBAN_FR, confirme_le: '2026-11-21T10:00:00Z' })
    expect(hist([liee({ iban_normalise: IBAN_FR, date_decision: '2025-03-03T10:00:00Z' })], [c(), recent]).etat).toBe('ok')
    const annule = c({ id: 'v', iban: IBAN_FR, confirme_le: '2026-05-01T10:00:00Z', revoque_le: '2026-05-10T10:00:00Z' })
    expect(hist([], [annule, c(), recent]).etat).toBe('ok')
    expect(hist([], [c({ id: 'e', iban: IBAN_FR, confirme_le: '2026-01-01T10:00:00Z' }), NOUVEAU_21]).etat).toBe('ok')
  })
  test('C7 IBAN déclaré faux : ROUGE « IBAN faux », même s’il a été vérifié avant ; « IBAN partagé » ne le répète pas pour ce fournisseur', () => {
    const f = moi
    const faux = [{ iban: IBAN_FR, siren: S, declare_le: '2026-11-25T10:00:00Z', reponse: 'Pas son compte' }]
    expect(hist([liee({ iban_normalise: IBAN_FR })], [c({ iban: IBAN_FR, revoque_le: '2026-11-25T10:00:00Z', motif_revocation_type: 'autre' })], f, faux))
      .toMatchObject({ etat: 'anomalie', phrase: 'IBAN faux : déclaré faux le 25/11/2026 (Pas son compte). Ne paie pas sur cet IBAN.' })
    expect(controleIbanPartage(f, [], [], [], faux).etat).toBe('ok')
  })
  test('C8 IBAN vérifié pour un autre fournisseur : le rouge est dit par « IBAN partagé », l’historique garde ses règles de factures (pas deux fois le même rouge)', () => {
    const ailleurs = [c({ iban: IBAN_FR, siren: '222222226' })]
    expect(hist([liee({ iban_normalise: IBAN_FR })], ailleurs).etat).toBe('ok')
    expect(controleIbanPartage(moi, [], [], ailleurs).etat).toBe('anomalie')
  })
  test('C9 historique illisible avec un autre IBAN vérifié : ROUGE ; vérifications illisibles : comportement d’avant, jamais vert', () => {
    expect(hist(null, [c()])).toMatchObject({ etat: 'anomalie', phrase: PAS_VERIFIE })
    expect(hist(null, null).etat).toBe('indisponible')
    expect(hist([liee({ iban_normalise: IBAN_FR })], null).etat).toBe('indisponible')
  })
  test('C10 (correction Fable, PR 803) IBAN déclaré faux + facture acceptée du même IBAN : rouge « IBAN faux » ; liste des faux illisible (null) : jamais vert (historique et contrôles complets)', () => {
    const faux = [{ id: 'z', siren: S, iban: IBAN_FR, declare_le: '2026-11-25T10:00:00Z', reponse: 'Pas son compte' }]
    const acceptee = [liee({ iban_normalise: IBAN_FR, date_decision: '2026-10-01T10:00:00Z' })]
    // Témoin : avec la liste des faux lue, l'IBAN faux est rouge.
    expect(hist(acceptee, [], moi, faux)).toMatchObject({ etat: 'anomalie' })
    expect(hist(acceptee, [], moi, faux).phrase).toContain('IBAN faux')
    // Liste des faux illisible : jamais « ok » (sinon un IBAN faux repasserait au vert grâce à l'ancienne facture acceptée).
    expect(hist(acceptee, [], moi, null).etat).not.toBe('ok')
    expect(controleIbanPartage(moi, [], acceptee, [], null).etat).not.toBe('ok')
    const f = { ...moi, extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, nom: 'Point Q Matériaux', siret: '12345678200010' } }) }
    const tous = controlerFactureBrut(f, acceptee, [], [], [], IDENT, null)
    for (const id of ['iban-historique', 'iban-partage']) expect(tous.find((x) => x.id === id).etat).not.toBe('ok')
  })
})

// I8 (PR A15-1) : les mots du lexique IBAN. Dans controles.js, assistant-achats.js et mcp/outils/achats.js, aucun texte qui parle d'IBAN n'emploie les mots
// à ne plus employer (Confirmer, Confirmer quand même, Reconfirmer, Révoquer, Retirer, Revérifier). PR A15-2 : le contrôle couvre tout le périmètre (les écrans Achats et le code commun).
describe('I8 lexique IBAN : aucun ancien mot dans les textes', () => {
  const ANCIENS = /\b(re)?confirm|révoqu|revoqu|retir|revérifi|reverifi/i
  const textes = (chemin) => {
    const code = readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
    return [...code.matchAll(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"/g)].map((m) => m[0])
      // Le code glissé dans un gabarit (${…}) et les noms de colonnes (revoque_le, confirme_le…) ne sont pas du texte montré.
      .map((t) => t.replace(/\$\{[^}]*\}?/g, ' ').replace(/\b[a-z]+(?:_[a-z]+)+\b/g, ' '))
  }
  const DOSSIERS = ['js/modules/achatsfournisseurs', 'js/modules/achatsfactures', 'js/modules/achatsarticles', 'js/modules/achatschantiers', 'js/modules/tableauachats', 'js/modules/achatscommun']
  const PERIMETRE = DOSSIERS.flatMap((d) => readdirSync(new URL(`../${d}`, import.meta.url)).filter((f) => f.endsWith('.js')).sort().map((f) => `${d}/${f}`))
    .concat(['functions/src/base/assistant-achats.js', 'functions/src/mcp/outils/achats.js'])
  test('I8 le périmètre couvre les écrans Achats et le code commun', () => {
    for (const f of ['js/modules/achatsfournisseurs/ecran.js', 'js/modules/achatsfactures/volet.js', 'js/modules/achatscommun/fenetre-iban.js', 'js/modules/achatscommun/gestes-iban.js']) expect(PERIMETRE).toContain(f)
  })
  for (const chemin of PERIMETRE) {
    test(`I8 ${chemin}`, () => {
      const fautifs = textes(chemin).filter((t) => /IBAN/i.test(t) && ANCIENS.test(t))
      expect(fautifs).toEqual([])
    })
  }
  test('I8 le contrôle trouve bien un ancien mot (témoin)', () => {
    expect(ANCIENS.test('IBAN confirmé à la main')).toBe(true)
    expect(ANCIENS.test('Cet IBAN a été révoqué')).toBe(true)
    expect(ANCIENS.test('IBAN vérifié pour ce fournisseur')).toBe(false)
    expect(textes('js/modules/achatsfactures/controles.js').filter((t) => /IBAN/.test(t)).length > 10).toBe(true) // le contrôle lit bien les textes
  })
})

describe('T2 facture décidée : plus de « avant d’accepter »', () => {
  test('T2 la synthèse d’une facture décidée parle des points relevés, sans « avant d’accepter »', () => {
    const c = [{ id: 'a', titre: 'a', etat: 'alerte', phrase: '' }, { id: 'b', titre: 'b', etat: 'anomalie', phrase: '' }]
    expect(synthese(c, true)).toBe('2 points d’attention relevés par l’outil (dont 1 anomalie).')
    expect(synthese([c[0]], true)).toBe('1 point d’attention relevé par l’outil.')
    expect(synthese(c)).toBe('2 points à vérifier avant d’accepter (dont 1 anomalie).')
  })
  test('T2 les phrases gardent le constat et perdent le conseil « avant d’accepter »', () => {
    expect(phraseApresDecision('L’IBAN a changé depuis les factures précédentes de ce fournisseur : appelle-le sur un numéro que tu connais déjà avant d’accepter.')).toBe('L’IBAN a changé depuis les factures précédentes de ce fournisseur.')
    expect(phraseApresDecision('Cet IBAN a été révoqué le 01/11/2026 (RIB piraté) : appelle avant d’accepter.')).toBe('Cet IBAN a été révoqué le 01/11/2026 (RIB piraté).')
    expect(phraseApresDecision('Vérification indisponible : les lignes de cette facture n’ont pas pu être lues. Réessaie avant d’accepter.')).toBe('Vérification indisponible : les lignes de cette facture n’ont pas pu être lues.')
    expect(phraseApresDecision('Vérification indisponible : l’état de lecture des lignes est inconnu. Compare avec le PDF avant d’accepter.')).toBe('Vérification indisponible : l’état de lecture des lignes est inconnu. Compare avec le PDF.')
    expect(phraseApresDecision('Nouvel IBAN pour ce fournisseur : son ancien IBAN confirmé a été retiré et celui-ci n’est pas encore confirmé. Appelle-le sur un numéro que tu connais déjà avant d’accepter.')).toBe('Nouvel IBAN pour ce fournisseur : son ancien IBAN confirmé a été retiré et celui-ci n’est pas encore confirmé.')
    expect(phraseApresDecision('Cet IBAN n’est pas celui confirmé pour ce fournisseur : appelle-le sur un numéro que tu connais déjà avant d’accepter.')).toBe('Cet IBAN n’est pas celui confirmé pour ce fournisseur.')
    expect(phraseApresDecision('Format de l’IBAN correct. Cela ne prouve pas à qui appartient le compte.')).toBe('Format de l’IBAN correct. Cela ne prouve pas à qui appartient le compte.')
  })
  test('T2 aucune phrase des neuf contrôles d’une facture décidée ne dit « avant d’accepter », et les états ne changent pas', () => {
    const f = { id: 'me', statut: 'acceptee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, lignes_etat: 'inconnu' }
    const avant = controler(f, null, null, null, null)
    expect(avant.some((c) => c.phrase.includes('avant d’accepter'))).toBe(true)
    const apres = controlesApresDecision(avant)
    expect(apres.some((c) => c.phrase.includes('avant d’accepter'))).toBe(false)
    expect(apres.map((c) => c.etat)).toEqual(avant.map((c) => c.etat))
  })
  test('T2 facture REFUSÉE : même retrait du conseil (phrase « Nouvel IBAN » comprise), états inchangés', () => {
    const conf = { id: 'k', fournisseur_id: 'fo', siren: '123456782', iban: IBAN_FR2, confirme_le: '2026-06-01T08:00:00Z', revoque_le: '2026-11-20T08:00:00Z', motif_revocation: 'Changement' }
    const f = { id: 'me', statut: 'refusee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, lignes_etat: 'lues' }
    const avant = controler(f, [], [], [], [conf])
    const hist = avant.find((c) => c.id === 'iban-historique')
    expect(hist.phrase).toMatch(/^Nouvel IBAN pour ce fournisseur/)
    const apres = controlesApresDecision(avant)
    expect(apres.find((c) => c.id === 'iban-historique').phrase).toBe('Nouvel IBAN pour ce fournisseur : son ancien IBAN n’est plus vérifié et celui-ci ne l’est pas encore.')
    expect(apres.some((c) => c.phrase.includes('avant d’accepter'))).toBe(false)
    expect(apres.map((c) => c.etat)).toEqual(avant.map((c) => c.etat))
    expect(synthese(apres, true)).not.toMatch(/avant d’accepter/)
  })
})

// A80 (migration 041, décision de Jérôme du 30/11/2026, proposition A) : un IBAN déclaré faux chez un autre fournisseur. L'écran montre « IBAN partagé » en ROUGE avec la date,
// même sans SIRET lu, et pose le repère qui ouvre la fenêtre de confirmation ; la règle JS a EXACTEMENT les entrées de la base (relecture Fable B1).
describe('A80 IBAN déclaré faux chez un autre fournisseur', () => {
  const S = '123456782'
  const AUTRE = '222222226'
  const decl = (o = {}) => ({ id: 'z', fournisseur_id: 'fo', siren: AUTRE, iban: IBAN_FR, declare_le: '2026-11-28T10:00:00Z', reponse: 'Pas son compte', declare_par: 'a@exemple.test', ...o })
  const sansSiret = extr({ iban: IBAN_FR, fournisseur: { ...vide, nom: 'Inconnu', siret: null, siren: null } })
  const fac = (o = {}) => ({ id: 'me', fournisseur_siren: S, iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), ...o })
  const partage = (f, faux) => controleIbanPartage(f, [], [], [], faux)

  test('A80-1 IBAN faux chez un autre SIREN : rouge avec la date et le repère de confirmation ; l’alerte part en « iban-partage » rouge', () => {
    const c = partage(fac(), [decl({ declare_le: '2026-11-20T10:00:00Z' }), decl({ id: 'y' })])
    expect(c).toMatchObject({ id: 'iban-partage', etat: 'anomalie', confirmation: CONFIRMATION_IBAN_FAUX_AILLEURS,
      phrase: 'Cet IBAN a été déclaré faux pour un autre fournisseur le 28/11/2026 : appelle avant d’accepter.' })
    const a = alertesAffichees([c])
    expect(a).toEqual([{ code: 'iban-partage', niveau: 'rouge', message: 'IBAN partagé : Cet IBAN a été déclaré faux pour un autre fournisseur le 28/11/2026 : appelle avant d’accepter.' }])
    // Dans la liste complète des contrôles aussi (la page et l'assistant appellent controlerFacture).
    const tous = controlerFactureBrut({ ...fac(), lignes_etat: 'non_lues' }, [], [], [], [], IDENT, [decl()])
    expect(tous.find((x) => x.id === 'iban-partage').confirmation).toBe(CONFIRMATION_IBAN_FAUX_AILLEURS)
    expect(alertesAffichees(tous).find((x) => x.code === 'iban-partage').niveau).toBe('rouge')
    // Sans date connue : la phrase reste juste, sans « le … ».
    expect(partage(fac(), [decl({ declare_le: null })]).phrase).toBe('Cet IBAN a été déclaré faux pour un autre fournisseur : appelle avant d’accepter.')
  })
  test('A80-2 sans SIRET + IBAN faux : rouge (avant : gris « SIRET non lu ») ; cas B1 (SIREN seulement dans la lecture) : rouge aussi', () => {
    const c = partage(fac({ fournisseur_siren: null, extraction: sansSiret }), [decl({ siren: S })])
    expect(c).toMatchObject({ etat: 'anomalie', confirmation: CONFIRMATION_IBAN_FAUX_AILLEURS,
      phrase: 'Cet IBAN a été déclaré faux pour un fournisseur le 28/11/2026, et le SIRET de cette facture n’a pas été lu : appelle avant d’accepter.' })
    // Témoin : sans déclaration, le gris d'avant reste.
    expect(partage(fac({ fournisseur_siren: null, extraction: sansSiret }), []).etat).toBe('indisponible')
    // B1 : identité sans SIREN, SIREN S lu dans l'extraction, IBAN faux pour S SEULEMENT : la base (041) exige l'alerte, donc rouge avec le repère.
    const b1 = partage(fac({ fournisseur_siren: null }), [decl({ siren: S })])
    expect(b1).toMatchObject({ etat: 'anomalie', confirmation: CONFIRMATION_IBAN_FAUX_AILLEURS })
    expect(b1.phrase).toBe('Cet IBAN a été déclaré faux pour un fournisseur le 28/11/2026, et le SIRET de cette facture n’est pas encore rattaché à un fournisseur : appelle avant d’accepter.')
  })
  test('A80-2 la règle JS = la règle SQL de 041 (mêmes entrées : iban_normalise et fournisseur_siren seulement)', () => {
    // [nom, facture, déclarations, la base exige l'alerte ?] : mêmes cas que tests/43 (A80-1, A80-4, A80-4 B1, A80-5, A80-6).
    const cas = [
      ['A80-1 autre SIREN', fac(), [decl()], true],
      ['A80-4 sans SIREN, faux pour n’importe qui', fac({ fournisseur_siren: null, extraction: sansSiret }), [decl()], true],
      ['A80-4 B1 SIREN seulement dans la lecture', fac({ fournisseur_siren: null }), [decl({ siren: S })], true],
      ['A80-5 même SIREN seulement', fac(), [decl({ siren: S })], false],
      ['A80-6 aucune déclaration visible (autre espace)', fac(), [], false],
      ['IBAN différent', fac(), [decl({ iban: 'DE89370400440532013000' })], false],
      ['IBAN seulement dans la lecture (iban_normalise vide) : la base ne voit rien', fac({ iban_normalise: null }), [decl()], false],
      ['IBAN écrit avec espaces dans la déclaration', fac(), [decl({ iban: 'fr76 3000 6000 0112 3456 7890 189' })], true],
    ]
    for (const [nom, f, faux, exige] of cas) {
      expect([nom, !!ibanFauxAilleurs(f, faux)]).toEqual([nom, exige])
      const c = partage(f, faux)
      expect([nom, c.confirmation === CONFIRMATION_IBAN_FAUX_AILLEURS]).toEqual([nom, exige])
      if (exige) expect([nom, c.etat]).toEqual([nom, 'anomalie'])
    }
    // Même SIREN : la règle 041 ne joue pas, mais l'historique dit « IBAN faux » en rouge (comportement d'avant).
    expect(controleIbanHistorique(fac(), [], [], [decl({ siren: S })]).etat).toBe('anomalie')
  })
  test('A80-3 liste des IBAN faux illisible (null) : jamais vert, pas de repère (la porte refuse et l’écran relit la facture)', () => {
    expect(ibanFauxAilleurs(fac(), null)).toBe(null)
    const c = partage(fac(), null)
    expect(c.etat).not.toBe('ok')
    expect(c.confirmation).toBe(undefined)
    expect(partage(fac({ fournisseur_siren: null, extraction: sansSiret }), null).etat).not.toBe('ok')
  })
  test('A80-4 après décision : plus de « appelle avant d’accepter », l’état rouge et le repère restent ; lecture en échec : la phrase change, le rouge reste', () => {
    const f = { ...fac(), statut: 'acceptee', lignes_etat: 'non_lues' }
    const apres = controlesApresDecision(controlerFactureBrut(f, [], [], [], [], IDENT, [decl()])).find((x) => x.id === 'iban-partage')
    expect(apres).toMatchObject({ etat: 'anomalie', phrase: 'Cet IBAN a été déclaré faux pour un autre fournisseur le 28/11/2026.' })
    expect(phraseApresDecision('Cet IBAN a été déclaré faux pour un fournisseur le 28/11/2026, et le SIRET de cette facture n’a pas été lu : appelle avant d’accepter.'))
      .toBe('Cet IBAN a été déclaré faux pour un fournisseur le 28/11/2026, et le SIRET de cette facture n’a pas été lu.')
    const illisible = controlerFactureBrut({ ...fac(), extraction_erreur: 'echec', lignes_etat: 'non_lues' }, [], [], [], [], IDENT, [decl()]).find((x) => x.id === 'iban-partage')
    expect(illisible).toMatchObject({ etat: 'anomalie', confirmation: CONFIRMATION_IBAN_FAUX_AILLEURS })
  })
  test('A80-5 le code « iban-partage » de controles.js est celui que lit la migration 041 (au niveau rouge), avec la même condition', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/041_iban_faux_ailleurs_facture.sql', import.meta.url), 'utf8')
    expect(CODE_IBAN_PARTAGE).toBe('iban-partage')
    expect(sql.includes(`x ->> 'code' = '${CODE_IBAN_PARTAGE}' and x ->> 'niveau' = 'rouge'`)).toBe(true)
    expect(sql.includes('x.iban = p_iban and (p_siren is null or x.siren <> p_siren)')).toBe(true)
    expect(sql.includes('select f.statut, f.iban_normalise, f.fournisseur_siren into v_statut, v_iban, v_siren')).toBe(true)
    expect(sql.includes("detail = 'iban_faux_ailleurs_non_confirme'")).toBe(true)
    // L'anomalie part au niveau rouge (alertesAffichees), jamais orange.
    expect(alertesAffichees([partage(fac(), [decl()])])[0].niveau).toBe('rouge')
  })
})

// Les factures lues par notre moteur depuis le Courrier : une extraction réduite (ni destinataire, ni annuaire, ni lignes, ni version, ni source). Données inventées.
const REDUITE = { date: '2026-12-01', iban: null, numero: 'F-9', echeance: null, total_ht: 100, total_ttc: 120, total_tva: 20, fournisseur: { nom: 'Fournisseur Exemple', siren: '123456782', siret: '12345678200010' } };
const factureReduite = (extraction = REDUITE) => ({ id: 'r1', numero: 'F-9', date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction, lignes_etat: 'lues', lignes_somme_ht: 100 });

test('1 sans bloc destinataire : « indisponible » avec sa phrase, jamais vert', () => {
  const c = dest(REDUITE);
  expect(c.etat).toBe('indisponible');
  expect(c.phrase).toBe('Le destinataire n’a pas pu être lu sur la facture.');
  expect(controleDestinataireBrut(REDUITE, { ...IDENT, siret: '' }).etat).toBe('indisponible');
});

test('2 extraction réduite, valeurs numériques ou fournisseur absent : aucun contrôle ne plante, et un contrôle sans donnée n’est jamais « ok »', () => {
  const controles = controler(factureReduite(), [], [], [{}], []);
  const etat = Object.fromEntries(controles.map((c) => [c.id, c.etat]));
  for (const id of ['totaux', 'siret', 'destinataire', 'iban', 'iban-historique', 'iban-partage']) expect([id, etat[id] === 'ok']).toEqual([id, false]);
  expect(sirenDe({ fournisseur: { siret: 12345678200010 } })).toBe('123456782');
  expect(sirenDe({})).toBe(null);
  expect(numeroNormalise(12)).toBe('12');
  expect(normaliserIban(12)).toBe('12');
  const chiffres = { ...REDUITE, numero: 9, iban: 12, fournisseur: { nom: 5, siren: 123456782, siret: 12345678200010 }, destinataire: { nom: 4, siret: null, siren: null, adresse: 7 } };
  expect(controler({ ...factureReduite(chiffres), numero: null }, [], [], [], []).length).toBe(controles.length);
  expect(controler(factureReduite({ numero: 'F-9' }), [], [], [], []).find((c) => c.id === 'siret').etat).toBe('indisponible');
});
