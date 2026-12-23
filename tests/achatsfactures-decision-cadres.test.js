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
    expect(BULLE_AGENCE_MANQUANTE).toBe('Agence non reconnue sur la facture : choisis-la dans la liste, ou crée-la tout en bas de la liste. Obligatoire pour que la facture compte.')
    expect(AIDE_ACCEPTER_GRISE).toBe('« Compter la facture » est grisé tant que l’agence n’est pas choisie.')
  })
  test('la phrase d’aide du chantier ; l’ancien libellé « Aucun chantier pour l’instant » (constante morte) n’existe plus', () => {
    expect(AIDE_SANS_CHANTIER).toBe('Le chantier est facultatif : tu peux relier la facture plus tard, depuis cet écran.')
    expect('LIBELLE_AUCUN_CHANTIER' in modeleDecision).toBe(false)
    expect(/LIBELLE_AUCUN_CHANTIER/.test(examiner + decision)).toBe(false)
  })
  // A4 « fiche sans Rouvrir » (22/12/2026, FS-5) : le cadre « Agence du fournisseur » est passé dans la case « Agence » de « La facture » (champAgenceATraiter) ;
  // « Ta décision » puis « Chantier » (ancien cadre seulement) restent dans cet ordre.
  test('FS-5 les cadres sont écrits dans l’ordre Ta décision, Chantier ; l’agence est la case « Agence » de « La facture » ; la donnée manquante passe par valeurManquante', () => {
    const i = ['cadre(\'decision\'', 'cadre(\'chantier\''].map((m) => cadres.indexOf(m))
    expect(i.every((n) => n > 0) && i[0] < i[1]).toBe(true)
    expect(cadres.includes('cadre(\'agence\'')).toBe(false)
    // 23/12/2026 : la case « Agence » est celle du gabarit commun (liste de choix unique) ; « ✨ » et « à valider » remplacent la phrase « Agence proposée… ».
    const caseAgence = examiner.slice(examiner.indexOf('function majCaseAgence'), examiner.indexOf('async function changerLAgence'))
    expect(caseAgence.includes('BULLE_AGENCE_MANQUANTE') && caseAgence.includes('caseChoix(') && caseAgence.includes('sousCase(')).toBe(true)
    expect(examiner.includes('valeurManquante(raison, nom)')).toBe(true)
    expect(cadres.includes('BULLE_AUCUN_CHANTIER') && cadres.includes('AIDE_ACCEPTER_GRISE')).toBe(true)
  })
  test('1 dans « Ta décision » : les boutons, puis les raisons du grisé, l’agence à vérifier, l’erreur du serveur, les points d’attention, le motif', () => {
    const i = ['actions-decision', 'aide-accepter', 'aide-chantier-ferme', 'agence-a-verifier', "erreur: 'decision'", 'alertes-decision', 'motif-acceptation'].map((m) => cadres.indexOf(m))
    expect(i.every((n) => n > 0) && i[0] < i[1] && i[1] < i[2] && i[2] < i[3]).toBe(true)
  })
  test('le mot « avertissement » n’est écrit dans aucun texte des trois cadres ni dans les textes de la décision (le niveau interne « orange » des alertes n’est pas du texte visible)', () => {
    expect(/avertiss|averti/i.test(cadres)).toBe(false)
    for (const t of [BULLE_AUCUN_CHANTIER, BULLE_AGENCE_MANQUANTE, AIDE_ACCEPTER_GRISE, AIDE_SANS_CHANTIER]) expect(/avertiss|averti/i.test(t)).toBe(false)
    expect(/orange|--attention/.test(cadres)).toBe(false)
    const feuille = css.slice(css.indexOf('Décision d\'une facture'), css.indexOf('dialogue-formulaire textarea.champ'))
    expect(/orange|--attention|avertiss/i.test(feuille)).toBe(false)
  })
  test('Refuser n’est plus rouge dans ce cadre (bouton-secondaire), « Compter la facture » reste le seul bouton jaune', () => {
    expect(/bouton-danger/.test(cadres)).toBe(false)
    expect((cadres.match(/bouton-principal/g) ?? []).length).toBe(1)
  })
  test('23/12/2026 : « Accepter » une facture n’existe plus dans la fiche ; interrupteur allumé, le bouton n’est même pas dessiné', () => {
    expect(/[«'’ ]Accepter|accepter quand même|acceptes-tu|Facture acceptée/.test(examiner.slice(examiner.indexOf('function majDecision'), examiner.indexOf('const boutonRejeter')).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))).toBe(false)
    expect(cadres.indexOf('if (allume())') > 0 && cadres.indexOf('if (allume())') < cadres.indexOf("action: 'accepter'")).toBe(true)
  })
  test('aucun bouton « Créer » à côté des champs : la création passe par la ligne fixe de la liste (chantier : libelleCreer + creerToujours ; agence : gabarit)', () => {
    expect(/libelleCreer: 'Créer un chantier'/.test(examiner)).toBe(true)
    expect((examiner.match(/creerToujours: true/g) ?? []).length).toBe(1)
    expect(/creer: true, texte: T\.creerAgence/.test(examiner)).toBe(true) // liste de choix unique (23/12/2026) : « + Créer une agence » est la dernière entrée de la liste
  })
  test('la création d’un chantier réutilise l’action existante creer_chantier : aucune nouvelle porte, un seul corps (copie du module Chantiers)', () => {
    const donnees = lire('../js/modules/achatsfactures/donnees-examiner.js')
    expect(/appelerActionMetier\('creer_chantier', corpsCreationChantier\(champs\)\)/.test(donnees)).toBe(true)
    expect(corpsCreationChantier({ nom: ' Ecole ', code: '', client: '', adresse: '' })).toEqual({ nom: 'Ecole', statut: 'en_preparation' })
    expect(/from '\.\.\/achatschantiers\//.test(fenetres + examiner + decision)).toBe(false) // un module Achats n'importe pas un autre module
  })
})
