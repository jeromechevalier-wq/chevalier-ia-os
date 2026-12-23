// « Ta décision » en trois cadres (05/12/2026) : verrous sans navigateur. Textes exacts des bulles « – ⓘ » (M1, M2), phrase d'aide du bouton éteint (M3), aucun « avertissement » dans les cadres,
// et les trois options de champIntelligent (libelleCreer, creerToujours, cases) sans effet quand elles sont absentes. Le comportement à l'écran est dans tests/e2e/achatsfactures-examiner.spec.js (5.1 à 5.8).
import { describe, test } from 'node:test'
import { readFileSync } from 'node:fs'
import { expect } from './_expect-achatsfactures.js'
import { BULLE_AGENCE_MANQUANTE, PHRASE_PAS_ALLUME } from '../js/modules/achatsfactures/decision.js'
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
  test('M2 et la phrase d’un espace pas allumé : textes exacts', () => {
    expect(BULLE_AGENCE_MANQUANTE).toBe('Agence non reconnue sur la facture : choisis-la dans la liste, ou crée-la tout en bas de la liste. Obligatoire pour que la facture compte.')
    expect(PHRASE_PAS_ALLUME).toBe('Cette facture ne peut pas encore compter : les « contrôles passés » ne sont pas allumés dans cet espace.')
  })
  test('les textes des cadres retirés (constantes mortes) n’existent plus', () => {
    for (const mort of ['LIBELLE_AUCUN_CHANTIER', 'AIDE_SANS_CHANTIER', 'BULLE_AUCUN_CHANTIER', 'AIDE_ACCEPTER_GRISE', 'LIBELLE_COMPTER', 'LIBELLE_COMPTER_MALGRE', 'QUESTION_MOTIF_ALERTES', 'MESSAGE_COMPTEE']) {
      expect(mort in modeleDecision).toBe(false)
      expect((examiner + decision).includes(mort)).toBe(false)
    }
  })
  // A4 « fiche sans Rouvrir » (22/12/2026, FS-5) : l'agence est la case « Agence » de « La facture ». 23/12/2026 : « Ta décision » et l'ancien cadre « Chantier » n'existent plus.
  test('FS-5 plus aucun cadre « Ta décision » ni « Chantier » ; l’agence est la case « Agence » de « La facture »', () => {
    for (const cle of ['decision', 'chantier', 'agence']) expect(cadres.includes(`cadre('${cle}'`)).toBe(false)
    expect(/Ta décision'/.test(examiner)).toBe(false)
    // 23/12/2026 : la case « Agence » est celle du gabarit commun (liste de choix unique) ; « ✨ » et « à valider » remplacent la phrase « Agence proposée… ».
    const caseAgence = examiner.slice(examiner.indexOf('function majCaseAgence'), examiner.indexOf('async function changerLAgence'))
    expect(caseAgence.includes('BULLE_AGENCE_MANQUANTE') && caseAgence.includes('caseChoix(') && caseAgence.includes('sousCase(')).toBe(true)
  })
  test('1 sous la fiche d’une facture à contrôler : les listes illisibles, l’espace pas allumé, l’erreur du serveur, « Rejeter » ; rien d’autre', () => {
    const b = examiner.slice(examiner.indexOf('function blocSansValidation'), examiner.indexOf('function majCaseAgence'))
    expect(/return \[listes, eteint, erreurDecision \?[^\n]*rejeter \?[^\n]*\]\.filter\(Boolean\)/.test(b)).toBe(true)
    expect((b.match(/h\('button'/g) ?? []).length).toBe(1) // « Réessayer » seulement ; « Rejeter » vient de boutonRejeter
    expect(b.includes("comptage?.etat === 'panne'")).toBe(true)
  })
  test('le mot « avertissement » n’est écrit dans aucun texte des trois cadres ni dans les textes de la décision (le niveau interne « orange » des alertes n’est pas du texte visible)', () => {
    expect(/avertiss|averti/i.test(cadres)).toBe(false)
    for (const t of [BULLE_AGENCE_MANQUANTE, PHRASE_PAS_ALLUME]) expect(/avertiss|averti/i.test(t)).toBe(false)
    expect(/orange|--attention/.test(cadres)).toBe(false)
    const feuille = css.slice(css.indexOf('Décision d\'une facture'), css.indexOf('dialogue-formulaire textarea.champ'))
    expect(/orange|--attention|avertiss/i.test(feuille)).toBe(false)
  })
  test('Refuser n’est plus rouge dans ce cadre (bouton-secondaire), plus aucun bouton jaune', () => {
    expect(/bouton-danger/.test(cadres)).toBe(false)
    expect((cadres.match(/bouton-principal/g) ?? []).length).toBe(0)
  })
  test('23/12/2026 : « Accepter » une facture n’existe plus dans la fiche, que l’interrupteur soit allumé ou non, et rien ne le remplace', () => {
    expect(/[«'’ ]Accepter|accepter quand même|acceptes-tu|Facture acceptée/.test(examiner.slice(examiner.indexOf('function majDecision'), examiner.indexOf('const boutonRejeter')).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))).toBe(false)
    expect(/action: 'accepter'|'accepter'|Compter la facture|motif-acceptation|accepter\(/.test(examiner.replace(/\/\/.*$/gm, '').replace(/accepter: accepterNomEntreprise|gestes\.accepter|accepter: \(/g, ''))).toBe(false)
    expect(cadres.includes('allume()')).toBe(false)
  })
  test('aucun bouton « Créer » à côté des champs : la création passe par la ligne fixe de la liste (gabarit)', () => {
    expect(/creerToujours: true/.test(examiner)).toBe(false)
    expect(/creer: true, texte: T\.creerAgence/.test(examiner)).toBe(true) // liste de choix unique (23/12/2026) : « + Créer une agence » est la dernière entrée de la liste
  })
  test('la création d’un chantier réutilise l’action existante creer_chantier : aucune nouvelle porte, un seul corps (copie du module Chantiers)', () => {
    const donnees = lire('../js/modules/achatsfactures/donnees-examiner.js')
    expect(/appelerActionMetier\('creer_chantier', corpsCreationChantier\(champs\)\)/.test(donnees)).toBe(true)
    expect(corpsCreationChantier({ nom: ' Ecole ', code: '', client: '', adresse: '' })).toEqual({ nom: 'Ecole', statut: 'en_preparation' })
    expect(/from '\.\.\/achatschantiers\//.test(fenetres + examiner + decision)).toBe(false) // un module Achats n'importe pas un autre module
  })
})
