// Ports de « explications.test.ts » (11 cas) et « separateur.test.ts » (4 cas) de l'appli BTP : mêmes cas, mêmes valeurs ; noms et numéros fictifs.
// Différences de forme avec l'appli d'origine : `controlerFacture` reçoit aussi l'identité de l'espace (IDENT, fictive) et ses listes sont dans l'ordre (même fournisseur, IBAN ailleurs, lignes, IBAN confirmés) .
import { describe, test } from 'node:test'
import { expect } from './_expect-achatsfactures.js'
import { IDENT, IBAN_D, IBAN_E } from './_donnees-achatsfactures.js'
import { ACTIFS, EXPLICATIONS, EN_TETE } from '../js/modules/achatsfactures/explications.js'
import { controlerFacture } from '../js/modules/achatsfactures/controles.js'
import { bornerPart, lirePartMemorisee, partDepuisPosition, PART_DEFAUT } from '../js/modules/achatsfactures/separateur.js'

const SIREN_AUTRE = '12345670' + '2' // 9 chiffres ; sa clé de Luhn n'a pas d'importance ici (fournisseur d'une autre facture)
const vide = { nom: null, siret: null, siren: null, adresse: null }
const extraction = {
  fournisseur: { ...vide, nom: 'Matériaux Exemple', siret: IDENT.siret },
  destinataire: { ...vide, nom: IDENT.nom, siret: IDENT.siret, siren: IDENT.siren },
  numero: 'F1', date_facture: '2026-11-18', montant_ht: 100, montant_tva: 20, montant_ttc: 120, devise: 'EUR',
  annuaire: { interroge: true, disponible: true, trouve: true, actif: true, denomination: 'MATERIAUX EXEMPLE' },
  iban: IBAN_D,
}
const liee = (o) => ({ id: 'z', statut: 'acceptee', numero: 'Z', numero_normalise: 'Z', montant_ttc: 1, date_facture: '2026-01-01', fournisseur: 'X', fournisseur_siren: IDENT.siren, iban_normalise: IBAN_D, email_expediteur: 'a@exemple.example', ...o })
const controler = (f, memes, lignes) => controlerFacture(f, memes, lignes, IDENT, { contenu: { lignesVoisines: new Map() }, agences: [], bonsAilleurs: [{ bon_numero: '1001', autre_facture_id: 'z', autre_facture_numero: 'Z' }] }) // avec « même contenu » : c'est ce que montre l'Examiner

// A1 à A4 : les huit contrôles actifs (PR A d'Achats : le contrôle « Adresse d'envoi » est retiré) sont les mêmes dans le calcul, la liste « Nos contrôles anti-arnaque » et les « i ».
describe('Nos contrôles : le texte de la ligne IBAN dit la règle « connu à partir de 2 factures qui comptent »', () => {
  test('la ligne IBAN et l’en-tête disent le nouveau texte (Contrôles 1 : gris = contrôle non fait ou information pas obligatoire ; ni « motif » ni « bloquant »)', () => {
    expect(EXPLICATIONS.iban.quoi).toBe('IBAN connu dès 2 factures du même fournisseur qui comptent : pas d’alerte. Information pas obligatoire. Un IBAN nouveau se reconnaît d’un clic (« Je reconnais ce nouvel IBAN ») : la ligne passe au vert pour toutes les factures de ce fournisseur au même IBAN, et « Ne plus reconnaître cet IBAN » défait ce choix.')
    expect(EXPLICATIONS.iban.orange).toBe('IBAN différent de celui que ce fournisseur utilisait.')
    expect(EN_TETE).toEqual([
      'Vert : tout va bien.',
      'Orange ou rouge : à regarder. Rien n’est bloqué.',
      'Gris : contrôle non fait, ou information pas obligatoire.',
      'Obligatoire : numéro et date, total de la facture, SIREN du fournisseur, destinataire, agence du fournisseur, lignes. Tant qu’il en manque un, la facture n’est pas verte dans la liste.',
      'Doute sur un IBAN : appeler le fournisseur à un numéro déjà connu.',
    ])
    // CO-16 : garde statique, ni « motif » ni « bloquant » dans la fenêtre
    expect(JSON.stringify([EN_TETE, EXPLICATIONS])).not.toMatch(/motif|bloquant/i)
    expect(EXPLICATIONS.siret.orange).toBe('numéro relu sur l’image, ou doute sur les numéros.')
    expect(EXPLICATIONS.numero_date).toEqual({ quoi: 'Le numéro et la date de la facture sont lus.', orange: 'l’un des deux manque.' })
  })
})

describe('A1 : les contrôles actifs sont cohérents partout', () => {
  const calcules = controler({ statut: 'a_valider', extraction, extraction_erreur: null, lignes_etat: 'non_lues', email_expediteur: 'a@exemple.example' }, [liee({})], [], [], [])
  test('A1a : les identifiants du calcul, de la fenêtre « Nos contrôles » et des « i » sont les mêmes, dans le même ordre', () => {
    expect(calcules.map((c) => c.id)).toEqual(ACTIFS.map((a) => a.id))
    expect(Object.keys(EXPLICATIONS).sort()).toEqual(ACTIFS.map((a) => a.id).sort())
  })
  test('A1b : les titres de la fenêtre sont ceux affichés sur la facture', () => {
    // Pour « totaux » et « lignes », la facture montre une phrase (le résultat) et garde le même nom court.
    expect(calcules.map((c) => c.nom ?? c.titre)).toEqual(ACTIFS.map((a) => a.titre))
  })
  test('A1c : 10 contrôles actifs (« Bons de livraison », 179 ; « Doublon probable (même contenu) », 13/12/2026 ; « Numéro et date », Contrôles 1 ; « Agence du fournisseur », B1a), dont UN seul contrôle de l’IBAN (12/12/2026) ; plus de contrôle d’adresse d’envoi (PR A d’Achats, A.2)', () => {
    expect(ACTIFS).toHaveLength(10)
    expect(ACTIFS.map((a) => a.id)).toContain('bons_deja_factures')
    expect(ACTIFS.map((a) => a.id)).toContain('agence')
    expect(ACTIFS.map((a) => a.id)).toContain('numero_date')
    expect(ACTIFS.map((a) => a.id)).toContain('doublon_contenu')
    expect(ACTIFS.map((a) => a.id)).toContain('iban')
    for (const id of ['iban-historique', 'iban-partage']) expect(ACTIFS.map((a) => a.id)).not.toContain(id)
    expect(ACTIFS.map((a) => a.id)).not.toContain('adresse-envoi')
    expect('adresse-envoi' in EXPLICATIONS).toBe(false)
  })
  test('A1d : chaque contrôle a son texte « ce qui est comparé » et au moins un cas orange ou rouge', () => {
    for (const a of ACTIFS) {
      expect(EXPLICATIONS[a.id].quoi.trim().length).toBeGreaterThan(10)
      expect(Boolean(EXPLICATIONS[a.id].orange || EXPLICATIONS[a.id].rouge)).toBe(true)
    }
  })
})

describe('A3 : vocabulaire des textes affichés au client', () => {
  const textes = [...ACTIFS.map((a) => a.titre), ...Object.values(EXPLICATIONS).flatMap((e) => Object.values(e)), ...EN_TETE]
  test('A3a : jamais « fraude », « arnaque » ni « facture sûre » dans un titre de contrôle ni dans un texte d’explication', () => {
    for (const t of textes) expect(t).not.toMatch(/fraude|arnaque|escroc|sûre\b/i)
  })
  test('A3b : aucun chiffre de statistique (pourcentage) ni exemple dans les explications', () => {
    for (const t of textes) expect(t).not.toMatch(/\d\s*%|par exemple|100 €/)
  })
  test('A3c : les phrases calculées des contrôles ne disent jamais « fraude », « arnaque » ni « sûre », dans aucun état', () => {
    const cas = [
      controler({ extraction: null, extraction_erreur: null, lignes_etat: 'non_lues' }, [], [], [], []),
      controler({ extraction: { ...extraction, iban: IBAN_E.slice(0, -2) + '91' }, extraction_erreur: null, email_expediteur: 'x@exemple.example' }, [liee({ iban_normalise: IBAN_E, email_expediteur: 'a@exemple.example' })], [liee({ fournisseur_siren: SIREN_AUTRE })], [], []),
      controler({ extraction, extraction_erreur: 'pdf_trop_gros', lignes_etat: 'non_lues' }, null, null, null, []),
    ].flat()
    for (const c of cas) expect(`${c.titre} ${c.phrase}`).not.toMatch(/fraude|arnaque|escroc|sûre\b/i)
  })
  test('A3d : l’en-tête invite à appeler le fournisseur sur un numéro connu', () => {
    expect(EN_TETE.join(' ')).toMatch(/appeler le fournisseur à un numéro déjà connu/)
  })
})

describe('A4 : textes impersonnels (lecteur : un comptable)', () => {
  test('A4 : ni tutoiement ni vouvoiement dans la fenêtre', () => {
    for (const t of [...Object.values(EXPLICATIONS).flatMap((e) => Object.values(e)), ...EN_TETE]) expect(t).not.toMatch(/(^| )(tu|ton|ta|tes|vous|votre|vos)( |$)/i)
  })
})

describe('séparateur facture / vérifications', () => {
  test('borne entre 30 % et 75 %', () => {
    expect(bornerPart(10, 1440)).toBe(30)
    expect(bornerPart(95, 2400)).toBe(75)
    expect(bornerPart(50, 1440)).toBe(50)
  })
  test('garde 545 px aux vérifications : le tableau des lignes se lit en entier (07/12/2026)', () => {
    const p = bornerPart(75, 900)
    expect((900 * (100 - p)) / 100 - 12).toBeGreaterThanOrEqual(544)
  })
  test('valeur invalide : proportion par défaut', () => {
    expect(bornerPart(NaN, 1440)).toBe(PART_DEFAUT)
    expect(lirePartMemorisee(null)).toBe(PART_DEFAUT)
    expect(lirePartMemorisee('abc')).toBe(PART_DEFAUT)
    expect(lirePartMemorisee('45')).toBe(45)
    expect(lirePartMemorisee('5')).toBe(30)
  })
  test('position de la souris vers proportion', () => {
    expect(partDepuisPosition(100 + 720, 100, 1440)).toBe(50)
    expect(partDepuisPosition(0, 100, 1440)).toBe(30)
  })
})
