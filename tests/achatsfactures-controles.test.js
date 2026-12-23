// Module Achats « Factures » (25/11/2026, PR 8a) : tests des contrôles automatiques (« Nos contrôles »), du score de confiance et de leurs textes.
// Recopiés de l'appli d'origine avec LES MÊMES cas et LES MÊMES valeurs. Seules les données changent : le dépôt est public, donc aucune identité réelle ;
// l'entreprise de l'espace, ses numéros et son adresse sont fictifs (clés de Luhn valides), et le contrôle « Destinataire » reçoit cette identité de l'appelant.
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { expect } from './_expect-achatsfactures.js';
import {
  PREFIXE_SIRET_EXCEPTION,
  controleIban, PHRASE_IBAN_INVALIDE, PHRASE_IBAN_DIFFERENT, phraseIbanConnu, PHRASE_IBAN_VU_UNE_FOIS, PHRASE_IBAN_VU_UNE_FOIS_SOI, PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS, BULLE_IBAN_VU_UNE_FOIS, PHRASE_IBAN_RIEN_A_COMPARER, PHRASE_IBAN_MASQUE, PHRASE_IBAN_PARTIEL, ibanPartiel, ibanValide, normaliserIban, synthese, controleDestinataire as controleDestinataireBrut,
  controleDoublon, numeroNormalise, sirenDe, controleSiret, controleTotaux, controleLignes, controlerFacture as controlerFactureBrut, luhnValide, siretValide, nomsCoherents, alertesAffichees, phraseApresDecision, controlesApresDecision,
} from '../js/modules/achatsfactures/controles.js';
import * as tousLesControles from '../js/modules/achatsfactures/controles.js';

const IDENT = { nom: 'ENTREPRISE TEST', noms: ['ENTREPRISE TEST', 'Entreprise Test Construction'], siren: '987654324', siret: '98765432400019', adresseMots: ['rue des tests'] };
const dest = (x) => controleDestinataireBrut(x, IDENT);
// Ancienne forme d'appel gardée pour les cas : (facture, autres du même fournisseur, ancien paramètre inutilisé, lignes, ancien paramètre inutilisé).
const controler = (f, meme, _ancien, lignes) => controlerFactureBrut(f, meme, lignes, IDENT);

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
  // Contrôles 1 (22/12/2026) : les totaux sont obligatoires ; un montant non lu est un point orange, plus un gris.
  test('orange « obligatoire » : un montant non lu', () => expect(controleTotaux(extr({ montant_tva: null }))).toMatchObject({ etat: 'alerte', manque: true, phrase: 'HT, TVA ou TTC non lu : obligatoire' }))
  test('gris : pas d’extraction', () => expect(controleTotaux(null).phrase).toBe('Facture non analysée'))
  test('pas d’erreur d’arrondi (0,1 + 0,2 = 0,3)', () => expect(controleTotaux(extr({ montant_ht: 0.1, montant_tva: 0.2, montant_ttc: 0.3 })).etat).toBe('ok'))
})

describe('Vérification 2 : SIRET du fournisseur', () => {
  test('vert : numéro valide (l’annuaire ne compte plus)', () => expect(controleSiret(extr()).etat).toBe('ok'))
  test('12/12/2026 : nom différent de l’annuaire, inconnu, fermé, indisponible ou absent : plus aucun effet (vert, rien à confirmer)', () => {
    const reponses = [{ interroge: true, disponible: true, trouve: true, actif: true, denomination: 'LOXBEL' }, { interroge: true, disponible: true, trouve: false }, { interroge: true, disponible: true, trouve: true, actif: false, denomination: 'POINT Q' }, { interroge: true, disponible: false }, { interroge: false }, undefined]
    for (const annuaire of reponses) { const c = controleSiret(extr({ annuaire })); expect([c.etat, c.aConfirmer]).toEqual(['ok', undefined]) }
    expect(controleSiret(extr({ numero_saisi_a_la_main: true, annuaire: undefined })).aConfirmer).toBe(undefined)
  })
  test('rouge : la lecture avait pris le destinataire pour le fournisseur', () => expect(controleSiret(extr({ fournisseur: { ...vide }, avertissements: ['fournisseur_est_le_client'] })).phrase).toBe(tousLesControles.PHRASE_FOURNISSEUR_ECARTE))
  test('un numéro relu sur l’image est à vérifier (orange, jamais vert)', () => {
    const c = controleSiret(extr({ avertissements: ['identite_completee_par_image'] }))
    expect(c.etat).toBe('alerte')
    expect(c.phrase.endsWith('SIRET relu sur l’image : à vérifier')).toBe(true)
  })
  test('R4 fournisseur renseigné : contrôle normal, plus de « à compléter »', () => {
    const x = extr({ avertissements: ['fournisseur_est_le_client'] })
    expect(controleSiret(x, false, 'Fournisseur Saisi').etat).toBe('ok')
    expect(controleSiret(x, false, null).phrase).toBe(tousLesControles.PHRASE_FOURNISSEUR_ECARTE)
  })
  test('rouge : SIRET absent', () => expect(controleSiret(extr({ fournisseur: { ...vide, nom: 'X' } })).etat).toBe('anomalie'))
  test('rouge : SIRET invalide', () => expect(controleSiret(extr({ fournisseur: { ...vide, nom: 'X', siret: '12345678901234' } })).etat).toBe('anomalie'))
  test('gris : pas d’extraction', () => expect(controleSiret(null).etat).toBe('indisponible'))
  test('4a. ni SIREN ni SIRET lisibles : rouge, phrase dédiée', () => {
    const c = controleSiret(extr({ fournisseur: { ...vide, nom: 'X' } }))
    expect(c.etat).toBe('anomalie'); expect(c.phrase).toBe('Ni SIREN ni SIRET sur la facture')
  })
  test('4b. SIREN valide sans SIRET : vert « SIREN lu » (Contrôles 1 : seul le SIREN est obligatoire) ; relu sur l’image : orange, mots d’avant', () => {
    const c = controleSiret(extr({ fournisseur: { ...vide, nom: 'Point Q', siren: '123456782' } }))
    expect(c.etat).toBe('ok'); expect(c.phrase).toBe('SIREN lu : 123456782')
    const image = controleSiret(extr({ fournisseur: { ...vide, nom: 'Point Q', siren: '123456782' }, avertissements: ['identite_completee_par_image'] }))
    expect(image.etat).toBe('alerte'); expect(image.phrase).toBe('SIREN seul : agence à vérifier ; SIREN relu sur l’image : à vérifier')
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
  test('vert : seul le nom correspond (avec Construction), sans numéro (B7, 22/12/2026)', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'Entreprise Test Construction' } })).etat).toBe('ok'))
  test('orange : seule l’adresse de l’espace correspond', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'M. Gilles', adresse: '12 rue des Tests, 99999 Villeneuve-Test' } })).etat).toBe('alerte'))
  test('rouge : une autre entreprise (autre SIREN)', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'ENTREPRISE TEST', siren: '123456789' } })).etat).toBe('anomalie'))
  test('rouge : un autre nom sans numéro', () =>
    expect(dest(extr({ destinataire: { ...vide, nom: 'Jean Orvaline', adresse: '2 rue X, Paris' } })).etat).toBe('anomalie'))
  test('orange « obligatoire » : destinataire non lu (Contrôles 1)', () => expect(dest(extr({ destinataire: { ...vide } }))).toMatchObject({ etat: 'alerte', manque: true, phrase: 'Destinataire non lu : obligatoire' }))
})

describe('controlerFacture', () => {
  test('renvoie les sept vérifications actives (Contrôles 1 : « Numéro et date » en 4e ; IBAN gris sans IBAN ; lignes non lues : orange « obligatoire »)', () => {
    expect(controler({ numero: 'FA-1', date_facture: '2026-11-18', extraction: extr(), extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], []).map((c) => c.etat)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'indisponible', 'alerte'])
  })
  test('sans extraction : tout gris « non fait » (facture pas lue), aucun point', () => {
    const r = controler({ extraction: null, extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], [])
    expect(r.map((c) => c.etat)).toEqual(Array(7).fill('indisponible'))
    expect(r.every((c) => c.nonFait === 'pas_lue' && c.phrase === 'Facture non analysée')).toBe(true)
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
  test('le nom court ne dit jamais le résultat (23/12/2026 : pour les totaux et les lignes, le titre affiché, lui, le dit)', () => {
    const t = controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], []).map((c) => c.nom ?? c.titre)
    expect(t).toEqual(['Total de la facture', 'SIRET du fournisseur', 'Destinataire', 'Numéro et date', 'Doublon', 'IBAN', 'Lignes de la facture'])
  })
})

describe('controleDoublon', () => {
  const lie = (o) => ({ id: 'x', statut: 'acceptee', numero: 'FA-1', numero_normalise: 'FA-1', montant_ttc: 120, date_facture: '2026-11-18', ...o })
  const moi = { id: 'me', numero: ' fa-1 ', montant_ttc: 120, date_facture: '2026-11-18', extraction: extr() }
  test('rouge : même SIREN et même numéro qu’une facture acceptée (casse et espaces ignorés)', () => {
    const r = controleDoublon(moi, [lie({ numero: 'FA-1' })])
    expect(r.etat).toBe('anomalie')
    expect(r.phrase).toBe('N° FA-1 déjà porté par une facture qui compte')
  })
  test('deux établissements du même SIREN : même fournisseur (le SIREN vient du SIRET lu)', () => {
    const autre = { ...moi, extraction: extr({ fournisseur: { ...vide, siret: '12345678200028' } }) }
    expect(controleDoublon(autre, [lie({})]).etat).toBe('anomalie')
  })
  test('orange : même numéro en attente ; ignoré si refusée ; vert sans jumelle', () => {
    expect(controleDoublon(moi, [lie({ statut: 'a_valider' })]).etat).toBe('alerte')
    expect(controleDoublon(moi, [lie({ statut: 'refusee' })]).etat).toBe('ok')
    expect(controleDoublon(moi, [lie({ numero_normalise: 'AUTRE', numero: 'AUTRE' })]).phrase).toBe('Aucun')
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

// Pour l'IBAN : chaque voisine est un document DIFFERENT (numéro tiré de l'identifiant) ; les copies se déclarent à la main (voir I1).
const lieeI = (o = {}) => liee({ numero: o.id ?? 'x', numero_normalise: o.id ?? 'x', ...o })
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
  test('IBAN connu = 2 factures acceptées : 0 → rien à comparer ; 1 → gris « connu à partir de la 2e » ; 2 et plus → vert avec le vrai nombre', () => {
    const autre = lieeI({ id: 'z', iban_normalise: IBAN_FR2 }) // une autre facture acceptée, d'un autre IBAN
    expect(controleIban(moiIban(IBAN_FR), [autre])).toMatchObject({ etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT }) // 0 facture acceptée avec cet IBAN, un autre IBAN connu : alerte actuelle gardée
    const un = controleIban(moiIban(IBAN_FR), [lieeI({ id: 'a' }), autre])
    expect(un).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS, bulle: BULLE_IBAN_VU_UNE_FOIS })
    expect(PHRASE_IBAN_VU_UNE_FOIS).toBe('IBAN vu sur 1 facture qui compte : connu à partir de la 2e')
    expect(un.aConfirmer).toBeUndefined(); expect(un.sansMotif).toBeUndefined()
    expect(alertesAffichees([un])).toEqual([])
    for (const n of [2, 3]) {
      const c = controleIban(moiIban(IBAN_FR), Array.from({ length: n }, (_, i) => lieeI({ id: `a${i}` })))
      expect(c).toMatchObject({ etat: 'ok', phrase: `IBAN déjà utilisé sur ${n} factures de ce fournisseur qui comptent` })
      expect(c.phrase).toBe(phraseIbanConnu(n))
      expect(alertesAffichees([c])).toEqual([])
    }
  })
  test('IBAN connu : comparaison normalisée (espaces, casse) dans les deux sens', () => {
    const c = controleIban(moiIban('fr76 3000 6000 0112 3456 7890 189'), [lieeI({ id: 'a', iban_normalise: 'FR76 3000 6000 0112 3456 7890 189' }), lieeI({ id: 'b', iban_normalise: 'fr7630006000011234567890189' })])
    expect(c).toMatchObject({ etat: 'ok', phrase: phraseIbanConnu(2) })
  })
  test('IBAN d’une facture refusée, à valider ou d’elle-même : ne compte jamais comme connu (2 refusées = rien à comparer)', () => {
    const refusees = [lieeI({ id: 'a', statut: 'refusee' }), lieeI({ id: 'b', statut: 'refusee' })]
    expect(controleIban(moiIban(IBAN_FR), refusees)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER })
    expect(controleIban(moiIban(IBAN_FR), [...refusees, lieeI({ id: 'c' }), lieeI({ id: 'me' }), lieeI({ id: 'd', statut: 'a_valider' })])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
  })
  test('IBAN : la colonne normalisée de la facture prime sur la lecture de l’analyse (aucune correction à la main de l’IBAN n’existe aujourd’hui) ; jamais bloquant', () => {
    const f = { id: 'me', iban_normalise: IBAN_FR2, extraction: extr({ iban: IBAN_FR }) } // lu IBAN_FR, corrigé IBAN_FR2
    const deux = [lieeI({ id: 'a', iban_normalise: IBAN_FR2 }), lieeI({ id: 'b', iban_normalise: IBAN_FR2 })]
    expect(controleIban(f, deux)).toMatchObject({ etat: 'ok', phrase: phraseIbanConnu(2) })
    const c = controleIban(moiIban(IBAN_FR), deux)
    expect(c).toMatchObject({ etat: 'alerte', sansMotif: true })
    expect(alertesAffichees([c])).toEqual([])
  })
  test('I1 des factures DISTINCTES : une copie re-déposée (même n° normalisé, ou même date et même TTC) compte 1 ; facture + avoir = 1 ; 2 factures de test = 0', () => {
    const base = { statut: 'acceptee', iban_normalise: IBAN_FR, montant_ttc: 120, date_facture: '2026-11-18' }
    const copieNumero = [lieeI({ ...base, id: 'a', numero_normalise: 'F1' }), lieeI({ ...base, id: 'b', numero_normalise: 'F1', date_facture: '2026-11-19', montant_ttc: 99 })]
    expect(controleIban(moiIban(IBAN_FR), copieNumero)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
    const copieDateTtc = [lieeI({ ...base, id: 'a', numero_normalise: 'F1' }), lieeI({ ...base, id: 'b', numero_normalise: 'F2' })]
    expect(controleIban(moiIban(IBAN_FR), copieDateTtc)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
    const avoir = [lieeI({ ...base, id: 'a', numero_normalise: 'F1' }), lieeI({ ...base, id: 'b', numero_normalise: 'AV1', type_document: 'avoir', date_facture: '2026-12-01' })]
    expect(controleIban(moiIban(IBAN_FR), avoir)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
    const tests = [lieeI({ ...base, id: 'a', numero_normalise: 'F1', test: true }), lieeI({ ...base, id: 'b', numero_normalise: 'F2', date_facture: '2026-12-01', test: true })]
    expect(controleIban(moiIban(IBAN_FR), tests)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER })
    const vraies = [lieeI({ ...base, id: 'a', numero_normalise: 'F1' }), lieeI({ ...base, id: 'b', numero_normalise: 'F2', date_facture: '2026-12-01', montant_ttc: 50 })]
    expect(controleIban(moiIban(IBAN_FR), vraies)).toMatchObject({ etat: 'ok', phrase: phraseIbanConnu(2) })
  })
  test('I2 un AUTRE IBAN est connu (2 factures acceptées ou plus) et celui-ci vu 1 fois : orange sans motif, sans blocage ; B vu 2 fois : vert ; aucun IBAN connu à 2 : gris', () => {
    const A = (i) => lieeI({ id: `A${i}`, numero_normalise: `A${i}`, date_facture: `2026-10-0${i}`, montant_ttc: 10 + i, iban_normalise: IBAN_FR2 })
    const B = (i) => lieeI({ id: `B${i}`, numero_normalise: `B${i}`, date_facture: `2026-11-0${i}`, montant_ttc: 50 + i, iban_normalise: IBAN_FR })
    const c = controleIban(moiIban(IBAN_FR), [A(1), A(2), A(3), B(1)])
    expect(c).toMatchObject({ etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS })
    expect(PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS).toBe('IBAN différent de celui habituellement utilisé par ce fournisseur (vu sur 1 seule facture)')
    expect(alertesAffichees([c])).toEqual([])
    expect(controleIban(moiIban(IBAN_FR), [A(1), A(2), A(3), B(1), B(2)])).toMatchObject({ etat: 'ok', phrase: phraseIbanConnu(2) })
    expect(controleIban(moiIban(IBAN_FR), [A(1), B(1)])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
  })
  test('facture DÉJÀ acceptée : jamais comptée comme « autre », le texte dit « avec celle-ci, N » ; une facture acceptée puis archivée compte encore', () => {
    const moi = { ...moiIban(IBAN_FR), statut: 'acceptee' }
    const a = lieeI({ id: 'a', numero_normalise: 'F1', date_facture: '2026-10-01', montant_ttc: 11 })
    const b = lieeI({ id: 'b', numero_normalise: 'F2', date_facture: '2026-10-02', montant_ttc: 12, archivee_le: '2026-11-01T00:00:00Z' })
    expect(controleIban(moi, [{ ...moi, id: 'me' }, a])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS_SOI })
    expect(controleIban(moi, [a, b])).toMatchObject({ etat: 'ok', phrase: 'IBAN déjà utilisé sur 2 autres factures de ce fournisseur qui comptent (avec celle-ci, 3)' })
  })
  test('fournisseur de l’UE : des voisines sans n° de TVA lu (tva_ue absent) comptent ; un autre n° de TVA connu ne compte pas', () => {
    const ue = { id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null, tva_ue: 'DE123456789' } }) }
    const sansTva = [lieeI({ id: 'a', fournisseur_siren: null, numero_normalise: 'F1' }), lieeI({ id: 'b', fournisseur_siren: null, numero_normalise: 'F2', date_facture: '2026-12-01', montant_ttc: 7 })]
    expect(controleIban(ue, sansTva)).toMatchObject({ etat: 'ok' })
    expect(controleIban(ue, [{ ...sansTva[0], tva_ue: 'DE123456789' }, { ...sansTva[1], tva_ue: 'FR99999999999' }])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_VU_UNE_FOIS })
  })
  test('fournisseur de l’UE (sans SIREN) : compté par n° de TVA ; deux factures acceptées d’un AUTRE n° de TVA ne comptent pas', () => {
    const ue = { id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null, tva_ue: 'DE123456789' } }) }
    const memes = (tva) => [lieeI({ id: 'a', fournisseur_siren: null, tva_ue: tva }), lieeI({ id: 'b', fournisseur_siren: null, tva_ue: tva })]
    expect(controleIban(ue, memes('DE123456789'))).toMatchObject({ etat: 'ok', phrase: phraseIbanConnu(2) })
    expect(controleIban(ue, memes('DE999999999'))).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER })
  })
  test('IBAN différent : un seul avertissement simple, sans motif exigé (sansMotif), et jamais dans les alertes envoyées', () => {
    const c = controleIban(moiIban(IBAN_FR), [lieeI({ iban_normalise: IBAN_FR2 })])
    expect(c).toMatchObject({ id: 'iban', etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT })
    expect(PHRASE_IBAN_DIFFERENT).toBe('IBAN différent de celui que ce fournisseur utilisait')
    expect(alertesAffichees([c])).toEqual([])
  })
  test('rien à comparer (aucune facture acceptée, ou seulement une refusée, une à valider, elle-même) : gris, jamais vert, aucune alerte', () => {
    for (const autres of [[], [lieeI({ statut: 'refusee', iban_normalise: IBAN_FR2 })], [lieeI({ statut: 'a_valider', iban_normalise: IBAN_FR2 })], [lieeI({ id: 'me', iban_normalise: IBAN_FR2 })], [lieeI({ iban_normalise: null })]]) {
      expect(controleIban(moiIban(IBAN_FR), autres)).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER })
    }
  })
  test('un ancien IBAN accepté puis un nouveau accepté : l’IBAN porté par 2 factures est connu (vert), celui d’une seule est gris', () => {
    expect(controleIban(moiIban(IBAN_FR), [lieeI({ iban_normalise: IBAN_FR2 }), lieeI({}), lieeI({ id: 'y' })]).etat).toBe('ok')
    expect(controleIban(moiIban(IBAN_FR), [lieeI({ iban_normalise: IBAN_FR2 }), lieeI({})]).etat).toBe('indisponible')
  })
  test('même SIREN, autre établissement : même fournisseur (le SIREN vient du SIRET lu)', () => {
    const autre = { id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: '12345678200028' } }) }
    expect(controleIban(autre, [lieeI({}), lieeI({ id: 'y' })]).etat).toBe('ok')
  })
  test('gris : IBAN masqué, SIREN non lu, factures illisibles (null) ; jamais d’alerte', () => {
    expect(controleIban(moiIban('FR76 XXXX XXXX XXXX 1234'), [lieeI({})])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE })
    expect(controleIban({ id: 'me', extraction: extr({ iban: IBAN_FR, fournisseur: { ...vide, siret: null } }) }, [lieeI({})]).etat).toBe('indisponible')
    expect(controleIban(moiIban(IBAN_FR), null).etat).toBe('indisponible')
  })
  test('Clé de contrôle incorrecte (IBAN complet, souvent mal lu) : information seule, sans motif, jamais rouge ni dans les alertes ; l’IBAN étranger valide n’est plus jugé', () => {
    const c = controleIban(moiIban('FR7630006000011234567890188'), [lieeI({})])
    expect(c).toMatchObject({ id: 'iban', etat: 'alerte', sansMotif: true, phrase: 'Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF' })
    expect(PHRASE_IBAN_INVALIDE).toBe('Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF')
    expect(controleIban(moiIban('FR7630006000011234567890188'), null)).toMatchObject({ etat: 'alerte', sansMotif: true }) // même sans lecture des autres factures
    expect(alertesAffichees([c])).toEqual([])
    // Contrôles 1 : l'IBAN est un point comme les autres dans la synthèse (même compte que la liste), toujours sans motif.
    expect(synthese([c])).toBe('1 point à vérifier')
    expect(synthese([c])).not.toContain('avertissement')
    expect(controleIban(moiIban('DE89 3704 0044 0532 0130 00'), [lieeI({})])).toMatchObject({ etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT })
  })
  test('P1 IBAN masqué par des étoiles ou tronqué (EDF) : gris « non lisible en entier » avec sa bulle, jamais d’alerte, « aucun point relevé » ; la valeur lue n’est pas touchée', () => {
    const etoiles = { id: 'me', iban_normalise: 'FR763000370866', extraction: extr({ iban: 'FR7630003***70***866***' }) }
    const avant = JSON.stringify(etoiles)
    for (const f of [etoiles, { id: 'me', iban_normalise: 'FR763000370866', extraction: null }, moiIban('FR7630003***70***866***'), moiIban('FR76 1910 6143 60')]) {
      const c = controleIban(f, [lieeI({})])
      expect(c).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_PARTIEL })
      expect(c.bulle).toBeTruthy(); expect(c.sansMotif).toBeUndefined()
      expect(alertesAffichees([c])).toEqual([])
      expect(synthese([c])).not.toContain('avertissement')
    }
    expect(JSON.stringify(etoiles)).toBe(avant)
    expect(PHRASE_IBAN_PARTIEL).toBe('IBAN non lisible en entier (masqué sur le document)')
    expect(ibanPartiel('FR761910614360')).toBe(true)
    expect(ibanPartiel('FR7630006000011234567890188')).toBe(false) // complet, clé fausse : orange, pas partiel
    expect(ibanPartiel('FR7630006000011234567890189')).toBe(false) // complet et valide
  })
  test('P1b branche « signes de masque » seule (pas plus court que le pays, pas de pays lisible) ; X par groupes de 3 ; un mot n’est pas un IBAN partiel', () => {
    for (const brut of ['..76 3000 6000 0112 3456 7890 189', '∗∗76 3000 6000 0112 3456 7890 189', 'FR76 3000 6000 0112 3456 7890 1…9']) {
      expect(controleIban(moiIban(brut), [lieeI({})])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_PARTIEL })
    }
    expect(controleIban(moiIban('FR76 3000 3XXX 0123 XXX4 5678 XXX'), [lieeI({})])).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE })
    for (const mot of ['NON', 'France', 'SEPA']) expect(ibanPartiel(mot)).toBe(false)
  })
  test('B1 un IBAN complet et VALIDE suivi d’une étoile reste comparé : différent d’un IBAN connu = « IBAN différent », identique = vert', () => {
    expect(controleIban(moiIban(IBAN_FR + ' *'), [lieeI({ iban_normalise: IBAN_FR2 })])).toMatchObject({ etat: 'alerte', phrase: PHRASE_IBAN_DIFFERENT })
    expect(controleIban(moiIban('• ' + IBAN_FR), [lieeI({}), lieeI({ id: 'y' })]).etat).toBe('ok')
  })
  test('P2 un IBAN partiel n’est jamais une référence « connu » : une facture acceptée tronquée ne fait pas sonner la suivante', () => {
    const c = controleIban(moiIban(IBAN_FR), [lieeI({ iban_normalise: 'FR761910614360' })])
    expect(c).toMatchObject({ etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER })
  })
  test('P3 clé fausse sur un IBAN complet : orange, sans motif ; IBAN différent d’un IBAN connu : toujours l’avertissement orange déjà en place', () => {
    const c = controleIban(moiIban('FR7630006000011234567890188'), [lieeI({})])
    expect(c).toMatchObject({ etat: 'alerte', sansMotif: true, phrase: 'Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF' })
    expect(controleIban(moiIban(IBAN_FR), [lieeI({ iban_normalise: IBAN_FR2 })])).toMatchObject({ etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT })
  })
  test('gris : aucun IBAN lu (jamais rouge) ; anciennes factures sans le champ', () => {
    expect(controleIban(moiIban(null), [lieeI({})])).toMatchObject({ etat: 'indisponible', phrase: 'Aucun IBAN lu' })
    expect(controleIban({ extraction: extr() }, []).etat).toBe('indisponible')
    expect(controleIban({ extraction: null }, []).etat).toBe('indisponible')
  })
  test('lit la colonne calculée en priorité', () => {
    expect(controleIban({ iban_normalise: IBAN_FR, fournisseur_siren: '123456782', extraction: null }, [lieeI({}), lieeI({ id: 'y' })]).etat).toBe('ok')
  })
})

describe('Adresse d’envoi : contrôle retiré (PR A d’Achats, D25 = B, A.2 et A.3)', () => {
  test('A.3 la fonction du contrôle n’existe plus ; une facture a 7 contrôles (Contrôles 1 : + « Numéro et date ») et aucun ne compare l’adresse d’envoi', () => {
    expect(tousLesControles.controleAdresseEnvoi).toBe(undefined)
    expect(tousLesControles.estDeposeeALaMain).toBe(undefined)
    const c = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, email_expediteur: 'Compta@Fournisseur.fr' }, [liee({ email_expediteur: 'autre@x.fr' })], [], [], [])
    expect(c).toHaveLength(7)
    expect(c.some((x) => x.id === 'adresse-envoi')).toBe(false)
    expect(alertesAffichees(c).some((a) => /envoi/i.test(a.message))).toBe(false)
  })
})

describe('synthèse et liste', () => {
  test('phrases de synthèse, jamais « sûre »', () => {
    const ok = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, email_expediteur: 'a@b.fr' }, [liee({ id: 'z', numero_normalise: 'Z', numero: 'Z', email_expediteur: 'a@b.fr' })], [], [], [])
    expect(synthese(ok)).not.toMatch(/sûr/)
    // Contrôles 1 (22/12/2026) : l'avertissement d'IBAN (sansMotif) est un point comme les autres (même compte que la liste) ; plus de partie « avertissement »
    const avert = { id: 'iban', titre: 'IBAN', etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT }
    expect(synthese([{ id: 'a', titre: 'a', etat: 'ok', phrase: '' }, avert])).toBe('1 point à vérifier')
    expect(synthese([{ id: 'a', titre: 'a', etat: 'alerte', phrase: '' }, avert])).toBe('2 points à vérifier')
    // « contrôle non fait » ne compte que les nonFait ; un gris sans marque (pas obligatoire) ne compte pas
    expect(synthese([{ id: 'a', titre: 'a', etat: 'ok', phrase: '' }, { id: 'b', titre: 'b', etat: 'indisponible', nonFait: 'panne', phrase: '' }, { id: 'c', titre: 'c', etat: 'indisponible', phrase: '' }])).toBe('Aucun point relevé ; 1 contrôle non fait')
    expect(synthese([{ id: 'a', titre: 'a', etat: 'ok', phrase: '' }, { id: 'c', titre: 'c', etat: 'indisponible', phrase: '' }])).toBe('Aucun point relevé')
    expect(synthese([{ id: 'a', titre: 'a', etat: 'alerte', phrase: '' }, { id: 'b', titre: 'b', etat: 'anomalie', phrase: '' }])).toBe('2 points à vérifier (dont 1 anomalie)')
    expect(synthese([{ id: 'a', titre: 'a', etat: 'ok', phrase: '' }])).toBe('Aucun point relevé')
  })
  test('l’IBAN différent n’exige aucun motif : il ne part pas dans les alertes du serveur', async () => {
    const c = controler({ extraction: extr({ iban: IBAN_FR }), extraction_erreur: null }, [liee({ iban_normalise: IBAN_FR2 })], [], [], [])
    const codes = alertesAffichees(c).map((a) => a.code)
    expect(codes).not.toContain('iban')
  })
})

describe('Doublon : jamais vert quand la vérification est impossible', () => {
  const moi = { id: 'me', numero: 'FA-1', montant_ttc: 120, date_facture: '2026-11-18', extraction: extr() }
  // Contrôles 1 (22/12/2026) : le gris « à confirmer » disparaît ; historique illisible = panne (nonFait), SIREN ou numéro absent = même cause qu'une autre ligne (suit).
  test('historique non lu (erreur ou limite dépassée) : gris « non fait » (panne), jamais vert', () => {
    const c = controleDoublon(moi, null)
    expect(c).toMatchObject({ etat: 'indisponible', nonFait: 'panne' })
    expect(c.aConfirmer).toBeUndefined()
    expect(c.phrase).toContain('Non contrôlé')
  })
  test('SIREN absent ou numéro absent : gris « voir la ligne … » (suit), la phrase seule gardée pour le cas où l’autre ligne n’est pas allumée', () => {
    const a = controleDoublon({ ...moi, extraction: extr({ fournisseur: { ...vide, siret: null } }) }, [])
    expect(a).toMatchObject({ etat: 'indisponible', suit: 'siret', phrase: 'Non contrôlé : voir la ligne « SIRET du fournisseur »' })
    const b = controleDoublon({ ...moi, numero: null, extraction: extr({ numero: null }) }, [])
    expect(b).toMatchObject({ etat: 'indisponible', suit: 'numero_date', phrase: 'Non contrôlé : voir la ligne « Numéro et date »' })
  })
  test('une panne ne part plus dans les alertes envoyées au serveur ; la facture reste non verte (synthèse « non fait »)', async () => {
    const c = controler({ numero: 'FA-1', date_facture: '2026-11-18', extraction: extr(), extraction_erreur: null, lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100 }, null, null, null, [])
    expect(alertesAffichees(c)).toEqual([])
    expect(c.find((x) => x.id === 'doublon')).toMatchObject({ etat: 'indisponible', nonFait: 'panne', phrase: 'Contrôle non fait : recharge la page', bulle: 'Non contrôlé : factures précédentes illisibles, réessayer' })
    expect(synthese(c)).toMatch(/non fait/)
  })
  test('« autres factures non lues » ne rend jamais « IBAN » vert : gris, avec sa phrase, sans alerte', () => {
    const c = controler({ extraction: extr({ iban: 'FR7630006000011234567890189' }), extraction_erreur: null }, null, null, [], [])
    expect(c.find((x) => x.id === 'iban')).toMatchObject({ etat: 'indisponible' })
    expect(c.find((x) => x.id === 'iban').sansMotif).toBe(undefined)
  })
})

describe('Contrôle « Lignes » (6e et dernier contrôle actif)', () => {
  const lignes = [{ position: 1 }, { position: 2 }]
  test('titre : le résultat quand les lignes sont lues, le nom du contrôle sinon', () => {
    expect(controleLignes({ lignes_etat: 'lues' }, lignes).titre).toBe('Lignes de la facture')
    expect(controleLignes({ lignes_etat: 'non_lues' }, []).titre).toBe('Lignes de la facture')
    expect(controleLignes({ lignes_etat: 'lues' }, null).titre).toBe('Lignes de la facture')
  })
  test('lignes non lues : orange « obligatoire » (Contrôles 1)', () => {
    const c = controleLignes({ lignes_etat: 'non_lues' }, [])
    expect(c).toMatchObject({ etat: 'alerte', manque: true, phrase: 'Lignes non lues : obligatoire' })
  })
  test('lues : vert', () => expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100 }, lignes).etat).toBe('ok'))
  test('somme différente : orange, jamais rouge, avec l’écart', () => {
    const c = controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 410, montant_ht: 420 }, lignes)
    expect(c.etat).toBe('alerte')
    expect(c.phrase).toMatch(/on trouve 410,00\s€\. .* est 420,00\s€\. Il y a 10,00\s€ de différence/)
  })
  test('avoir : la valeur absolue de la somme est comparée au total HT', () => {
    const c = controleLignes({ type_document: 'avoir', lignes_etat: 'somme_ecart', lignes_somme_ht: -95, montant_ht: 100 }, lignes)
    expect(c.phrase).toMatch(/on trouve 95,00\s€\. En bas de l’avoir, .* est 100,00\s€\. Il y a 5,00\s€ de différence/)
  })
  test('lignes lues mais total HT ou somme illisible : même cause que la ligne « Total de la facture » (suit), jamais vert', () => {
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: null }, lignes)).toMatchObject({ etat: 'indisponible', suit: 'totaux' })
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: null, montant_ht: 100 }, lignes)).toMatchObject({ etat: 'indisponible', suit: 'totaux' })
    expect(controleLignes({ lignes_etat: 'somme_ecart', montant_ht: null }, lignes).phrase).toBe('Non contrôlé : voir la ligne « Total de la facture »')
  })
  test('état « lues » ou « somme_ecart » avec zéro ligne : orange « obligatoire » (donnée qui manque, acquittable ; pas une panne)', () => {
    expect(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 1, montant_ht: 1 }, [])).toMatchObject({ etat: 'alerte', manque: true, phrase: 'Lignes annoncées mais absentes : obligatoire' })
    expect(controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 2 }, [])).toMatchObject({ etat: 'alerte', manque: true })
  })
  test('lecture des lignes en échec : gris « non fait » (panne), jamais vert', () => {
    expect(controleLignes({ lignes_etat: 'lues' }, null)).toMatchObject({ etat: 'indisponible', nonFait: 'panne' })
  })
  test('état des lignes absent de la base (colonne absente) : gris « non fait » (panne)', () => {
    expect(controleLignes({}, lignes)).toMatchObject({ etat: 'indisponible', nonFait: 'panne' })
    expect(controleLignes({ lignes_etat: 'bizarre' }, lignes)).toMatchObject({ etat: 'indisponible', nonFait: 'panne' })
  })
  test('l’orange (écart, obligatoire manquant) part dans les alertes de la décision ; la panne non', async () => {
    expect(alertesAffichees([controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 2 }, lignes)]).map((a) => a.niveau)).toEqual(['orange'])
    expect(alertesAffichees([controleLignes({ lignes_etat: 'non_lues' }, [])]).map((a) => a.niveau)).toEqual(['orange'])
    expect(alertesAffichees([controleLignes({ lignes_etat: 'lues' }, null)])).toEqual([])
  })
  test('est le dernier contrôle de controlerFacture (le 7e) et ne contient jamais « fraude », « arnaque » ni « sûre »', () => {
    const r = controler({ extraction: extr(), extraction_erreur: null, lignes_etat: 'somme_ecart', lignes_somme_ht: 1, montant_ht: 100 }, [], [], lignes, [])
    expect(r).toHaveLength(7)
    expect(r[6].id).toBe('lignes')
    expect(r[5].phrase).not.toMatch(/fraude|arnaque|sûre/i)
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
  test('IBAN : seules les factures acceptées servent de référence (un IBAN vu sur une refusée ne compte pas)', () => {
    const c = controleIban(moi, [liee({ statut: 'refusee', iban_normalise: IBAN_FR2, fournisseur_siren: '123456782' })])
    expect(c.etat).toBe('indisponible') // rien à comparer : ni vert, ni accusation de changement d'IBAN
  })
  test('doublon : une facture refusée n’accuse pas l’originale', () => {
    const c = controleDoublon({ id: 'me', numero: 'A', numero_normalise: 'A', montant_ttc: 1, date_facture: null, fournisseur_siren: '123456782', extraction: null }, [liee({ statut: 'refusee', numero_normalise: 'A' })])
    expect(c.etat).toBe('ok')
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
    for (const f of ['js/modules/achatsfournisseurs/ecran.js', 'js/modules/achatsfactures/examiner.js', 'js/modules/achatscommun/fiche-fournisseur.js']) expect(PERIMETRE).toContain(f)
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
    expect(textes('js/modules/achatsfactures/controles.js').filter((t) => /IBAN/.test(t)).length > 3).toBe(true) // le contrôle lit bien les textes
  })
})

describe('T2 facture décidée : plus de « avant d’accepter »', () => {
  test('T2 la synthèse d’une facture décidée parle des points relevés, sans « avant d’accepter »', () => {
    const c = [{ id: 'a', titre: 'a', etat: 'alerte', phrase: '' }, { id: 'b', titre: 'b', etat: 'anomalie', phrase: '' }]
    expect(synthese(c, true)).toBe('2 points relevés (dont 1 anomalie)')
    expect(synthese([c[0]], true)).toBe('1 point relevé')
    expect(synthese(c)).toBe('2 points à vérifier (dont 1 anomalie)')
  })
  test('T2 les phrases gardent le constat et perdent le conseil (appeler, réessayer)', () => {
    expect(phraseApresDecision('Non contrôlé : lignes illisibles, réessayer')).toBe('Non contrôlé : lignes illisibles')
    expect(phraseApresDecision(PHRASE_IBAN_DIFFERENT)).toBe(PHRASE_IBAN_DIFFERENT)
    expect(phraseApresDecision('Format valide')).toBe('Format valide')
  })
  test('T2 aucune phrase des neuf contrôles d’une facture décidée ne dit « avant d’accepter », et les états ne changent pas', () => {
    const f = { id: 'me', statut: 'acceptee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, lignes_etat: 'inconnu' }
    const avant = controler(f, null, null, null, null)
    expect(avant.some((c) => /appeler|réessayer/.test(c.phrase))).toBe(true)
    const apres = controlesApresDecision(avant)
    expect(apres.some((c) => /appeler|réessayer/.test(c.phrase))).toBe(false)
    expect(apres.map((c) => c.etat)).toEqual(avant.map((c) => c.etat))
  })
  test('T2 facture REFUSÉE : même retrait du conseil, états inchangés', () => {
    const f = { id: 'me', statut: 'refusee', fournisseur_siren: '123456782', iban_normalise: IBAN_FR, extraction: extr({ iban: IBAN_FR }), extraction_erreur: null, lignes_etat: 'lues' }
    const avant = controler(f, [liee({ iban_normalise: IBAN_FR2 })], [], [{}], [])
    expect(avant.find((c) => c.id === 'iban').phrase).toBe(PHRASE_IBAN_DIFFERENT)
    const apres = controlesApresDecision(avant)
    expect(apres.some((c) => /appeler|réessayer/.test(c.phrase))).toBe(false)
    expect(apres.map((c) => c.etat)).toEqual(avant.map((c) => c.etat))
    expect(synthese(apres, true)).not.toMatch(/avant d’accepter|à vérifier/)
  })
})


// Les factures lues par notre moteur depuis le Courrier : une extraction réduite (ni destinataire, ni annuaire, ni lignes, ni version, ni source). Données inventées.
const REDUITE = { date: '2026-12-01', iban: null, numero: 'F-9', echeance: null, total_ht: 100, total_ttc: 120, total_tva: 20, fournisseur: { nom: 'Fournisseur Exemple', siren: '123456782', siret: '12345678200010' } };
const factureReduite = (extraction = REDUITE) => ({ id: 'r1', numero: 'F-9', date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction, lignes_etat: 'lues', lignes_somme_ht: 100 });

test('1 sans bloc destinataire : orange « obligatoire » avec sa phrase, jamais vert (Contrôles 1)', () => {
  const c = dest(REDUITE);
  expect(c.etat).toBe('alerte');
  expect(c.manque).toBe(true);
  expect(c.phrase).toBe('Destinataire non lu : obligatoire');
  expect(controleDestinataireBrut(REDUITE, { ...IDENT, siret: '' }).etat).toBe('alerte');
});

test('2 extraction réduite, valeurs numériques ou fournisseur absent : aucun contrôle ne plante, et un contrôle sans donnée n’est jamais « ok »', () => {
  const controles = controler(factureReduite(), [], [], [{}], []);
  const etat = Object.fromEntries(controles.map((c) => [c.id, c.etat]));
  // Les totaux de cette extraction sont lus (rangés « total_* ») : contrôlés depuis le 07/12/2026 ; les autres contrôles n'ont pas leur donnée.
  expect(etat.totaux).toBe('ok');
  for (const id of ['destinataire', 'iban']) expect([id, etat[id] === 'ok']).toEqual([id, false]);
  expect(etat.siret).toBe('ok'); // 12/12/2026 : le numéro lu est valide et l'annuaire n'est plus consulté
  expect(sirenDe({ fournisseur: { siret: 12345678200010 } })).toBe('123456782');
  expect(sirenDe({})).toBe(null);
  expect(numeroNormalise(12)).toBe('12');
  expect(normaliserIban(12)).toBe('12');
  const chiffres = { ...REDUITE, numero: 9, iban: 12, fournisseur: { nom: 5, siren: 123456782, siret: 12345678200010 }, destinataire: { nom: 4, siret: null, siren: null, adresse: 7 } };
  expect(controler({ ...factureReduite(chiffres), numero: null }, [], [], [], []).length).toBe(controles.length);
  expect(controler(factureReduite({ numero: 'F-9' }), [], [], [], []).find((c) => c.id === 'siret')).toMatchObject({ etat: 'alerte', manque: true }); // Contrôles 1 : fournisseur non lu = obligatoire manquant
});
