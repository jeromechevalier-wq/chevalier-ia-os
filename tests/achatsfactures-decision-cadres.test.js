// « Ta décision » en trois cadres (05/12/2026) : verrous sans navigateur. Textes exacts des bulles « – ⓘ » (M1, M2), phrase d'aide du bouton éteint (M3), aucun « avertissement » dans les cadres,
// et les trois options de champIntelligent (libelleCreer, creerToujours, cases) sans effet quand elles sont absentes. Le comportement à l'écran est dans tests/e2e/achatsfactures-examiner.spec.js (5.1 à 5.8).
import { describe, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { expect } from './_expect-achatsfactures.js'
import { BULLE_AUCUN_CHANTIER, BULLE_AGENCE_MANQUANTE, AIDE_ACCEPTER_GRISE, AIDE_SANS_CHANTIER } from '../js/modules/achatsfactures/decision.js'
import * as modeleDecision from '../js/modules/achatsfactures/decision.js'
import { corpsCreationChantier } from '../js/modules/achatsfactures/logique-appli.js'

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), 'utf8')
const examiner = lire('../js/modules/achatsfactures/examiner.js')
const ui = lire('../js/os/ui.js')
const decision = lire('../js/modules/achatsfactures/decision.js')
const fenetres = lire('../js/modules/achatsfactures/fenetres.js')
const css = lire('../css/achatsfactures.css')
/** Le dessin des trois cadres : de `function majDecision` à `function blocDejaDecidee`. */
const cadres = examiner.slice(examiner.indexOf('function majDecision'), examiner.indexOf('function blocDejaDecidee'))

describe('cadres de la décision', () => {
  test('M1, M2, M3 : textes exacts du dessin validé', () => {
    expect(BULLE_AUCUN_CHANTIER).toBe('Aucun chantier relié : choisis-en un dans la liste, ou crée-le tout en bas de la liste.')
    expect(BULLE_AGENCE_MANQUANTE).toBe('Agence non reconnue sur la facture : choisis-la dans la liste, ou crée-la tout en bas de la liste.')
    expect(AIDE_ACCEPTER_GRISE).toBe('« Enregistrer l’agence » est grisé tant que l’agence n’est pas choisie.')
  })
  test('la phrase d’aide du chantier est inchangée ; l’ancien libellé « Aucun chantier pour l’instant » (constante morte) n’existe plus', () => {
    expect(AIDE_SANS_CHANTIER).toBe('Tu peux enregistrer l’agence sans chantier et relier la facture plus tard, depuis cet écran.')
    expect('LIBELLE_AUCUN_CHANTIER' in modeleDecision).toBe(false)
    expect(/LIBELLE_AUCUN_CHANTIER/.test(examiner + decision)).toBe(false)
  })
  test('les trois cadres sont écrits dans l’ordre Ta décision, Chantier, Agence ; la donnée manquante passe par le composant commun valeurManquante', () => {
    const i = ['cadre(\'decision\'', 'cadre(\'chantier\'', 'cadre(\'agence\''].map((m) => cadres.indexOf(m))
    expect(i.every((n) => n > 0) && i[0] < i[1] && i[1] < i[2]).toBe(true)
    expect(examiner.includes('valeurManquante(raison, nom)')).toBe(true)
    expect(cadres.includes('BULLE_AUCUN_CHANTIER') && cadres.includes('BULLE_AGENCE_MANQUANTE') && cadres.includes('AIDE_ACCEPTER_GRISE')).toBe(true)
  })
  test('1 dans « Ta décision » : les boutons, puis les raisons du grisé, l’agence à vérifier, l’erreur du serveur, les points d’attention (F1, 22/12/2026 : plus de case de motif)', () => {
    const i = ['actions-decision', 'aide-accepter', 'aide-chantier-ferme', 'agence-a-verifier', "erreur: 'decision'", 'alertes-decision'].map((m) => cadres.indexOf(m))
    expect(i.every((n) => n > 0) && i[0] < i[1] && i[1] < i[2] && i[2] < i[3]).toBe(true)
    expect(cadres.includes('motif-acceptation') || cadres.includes('textarea')).toBe(false)
  })
  test('F1 aucun texte « Accepter », « malgré les alertes » ni « acceptes-tu » dans les cadres de la décision ni dans les textes de decision.js', () => {
    expect(/Accepter|malgré les alertes|acceptes-tu|pour accepter/.test(cadres.replace(/dataset: \{ action: 'accepter' \}|accepter\(controles\)|peutAccepter|AIDE_ACCEPTER_GRISE|aide-accepter|accepteEnCours|\/\/.*$/gm, ''))).toBe(false)
    for (const t of [BULLE_AUCUN_CHANTIER, BULLE_AGENCE_MANQUANTE, AIDE_ACCEPTER_GRISE, AIDE_SANS_CHANTIER]) expect(/accept/i.test(t)).toBe(false)
  })
  test('le mot « avertissement » n’est écrit dans aucun texte des trois cadres ni dans les textes de la décision (le niveau interne « orange » des alertes n’est pas du texte visible)', () => {
    expect(/avertiss|averti/i.test(cadres)).toBe(false)
    for (const t of [BULLE_AUCUN_CHANTIER, BULLE_AGENCE_MANQUANTE, AIDE_ACCEPTER_GRISE, AIDE_SANS_CHANTIER]) expect(/avertiss|averti/i.test(t)).toBe(false)
    expect(/orange|--attention/.test(cadres)).toBe(false)
    const feuille = css.slice(css.indexOf('Décision d\'une facture'), css.indexOf('dialogue-formulaire textarea.champ'))
    expect(/orange|--attention|avertiss/i.test(feuille)).toBe(false)
  })
  test('Refuser n’est plus rouge dans ce cadre (bouton-secondaire), « Accepter » reste le seul bouton jaune', () => {
    expect(/bouton-danger/.test(cadres)).toBe(false)
    expect((cadres.match(/bouton-principal/g) ?? []).length).toBe(1)
  })
  test('aucun bouton « Créer » à côté des champs : la création passe par la ligne fixe de la liste (libelleCreer + creerToujours)', () => {
    expect(/libelleCreer: 'Créer un chantier'/.test(examiner) && /libelleCreer: 'Créer une agence'/.test(examiner)).toBe(true)
    expect((examiner.match(/creerToujours: true/g) ?? []).length).toBe(2)
    expect(/nomFournisseur\(d\.f\)\s*\}\s*;?\s*\n\s*\}/.test(examiner.slice(examiner.indexOf('function fournirAgences'), examiner.indexOf('async function creerUneAgence')))).toBe(false)
  })
  test('la création d’un chantier réutilise l’action existante creer_chantier : aucune nouvelle porte, un seul corps (copie du module Chantiers)', () => {
    const donnees = lire('../js/modules/achatsfactures/donnees-examiner.js')
    expect(/appelerActionMetier\('creer_chantier', corpsCreationChantier\(champs\)\)/.test(donnees)).toBe(true)
    expect(corpsCreationChantier({ nom: ' Ecole ', code: '', client: '', adresse: '' })).toEqual({ nom: 'Ecole', statut: 'en_preparation' })
    expect(/from '\.\.\/achatschantiers\//.test(fenetres + examiner + decision)).toBe(false) // un module Achats n'importe pas un autre module
  })
})
