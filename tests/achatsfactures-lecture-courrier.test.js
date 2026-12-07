// Module Achats « Factures » (07/12/2026) : une facture venue du Courrier dont la lecture n'est pas terminée dit « Lecture en cours » ; si elle ne viendra pas, « Pas lue » (avec son
// explication) ; une facture lue, ou arrivée par un autre chemin, ne change pas. Logique pure : l'état se déduit seulement de ce que l'écran lit déjà (la marque du scan d'origine,
// le statut, l'archivage et la date d'arrivée) ; aucun appel réseau, aucune fausse horloge globale (l'heure est donnée à la fonction). Données inventées (dépôt public).
import { test, describe } from 'node:test';
import { expect } from './_expect-achatsfactures.js';
import { lecturePasFinie, pastillesCarte, MARQUE_LECTURE_DIFFEREE, DELAI_LECTURE_DIFFEREE_MS, TEXTES_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';
import { problemeLecture, controlerFacture } from '../js/modules/achatsfactures/controles.js';

const ARRIVEE = '2026-12-07T09:00:00Z';
const T0 = Date.parse(ARRIVEE);
const MIN = 60 * 1000;
const courrier = (o = {}) => ({
  id: 'c1', statut: 'a_valider', fournisseur: null, numero: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, archivee_le: null,
  extraction: null, extraction_erreur: MARQUE_LECTURE_DIFFEREE, created_at: ARRIVEE, ...o,
});

describe('lecture d’une facture venue du Courrier', () => {
  test('LC1 en cours : juste arrivée, pas lue, encore à valider → « Lecture en cours » avec son explication', () => {
    const l = lecturePasFinie(courrier(), T0 + 2 * MIN);
    expect(l.etat).toBe('en_cours'); expect(l.libelle).toBe('Lecture en cours'); expect(l.bulle).toBe(TEXTES_LECTURE_DIFFEREE.bulleEnCours)
    expect(l.bulle).toMatch(/une à deux minutes/)
  })
  test('LC2 en cours : tient encore juste avant le délai (3 h 59), jamais « en cours » pour toujours', () => {
    expect(lecturePasFinie(courrier(), T0 + DELAI_LECTURE_DIFFEREE_MS - MIN).etat).toBe('en_cours')
  })
  test('LC3 pas lue : passé le délai, la lecture ne viendra plus → « Pas lue » avec un ⓘ qui explique', () => {
    const l = lecturePasFinie(courrier(), T0 + DELAI_LECTURE_DIFFEREE_MS)
    expect(l.etat).toBe('pas_lue'); expect(l.libelle).toBe('Pas lue'); expect(l.bulle).toMatch(/n’a pas abouti/); expect(l.bulle).toMatch(/à la main/)
  })
  test('LC4 pas lue : facture décidée ou archivée avant d’être lue (le serveur ne lit plus une facture décidée), même tout de suite', () => {
    for (const o of [{ statut: 'acceptee' }, { statut: 'refusee' }, { archivee_le: '2026-12-07T09:30:00Z' }]) {
      const l = lecturePasFinie(courrier(o), T0 + MIN)
      expect(l.etat).toBe('pas_lue'); expect(l.bulle).toMatch(/décidée avant d’être lue/)
    }
  })
  test('LC5 pas lue : sans date d’arrivée on ne peut pas borner l’attente → jamais « en cours » sans fin', () => {
    expect(lecturePasFinie(courrier({ created_at: null }), T0).etat).toBe('pas_lue')
    expect(lecturePasFinie(courrier({ created_at: 'n’importe quoi' }), T0).etat).toBe('pas_lue')
  })
  test('LC6 lue : la lecture a écrit son scan (plus de marque, champs remplis) → rien ne change', () => {
    expect(lecturePasFinie(courrier({ extraction_erreur: null, extraction: { fournisseur: {} }, fournisseur: 'Point Q', numero: 'F-1' }), T0 + MIN)).toBeNull()
  })
  test('LC7 lecture ratée côté serveur : le scan en erreur remplace le scan d’origine → « Lecture impossible » comme avant, pas « Pas lue »', () => {
    const f = courrier({ extraction_erreur: 'Lecture impossible : trois essais sans résultat.' })
    expect(lecturePasFinie(f, T0 + MIN)).toBeNull()
    expect(pastillesCarte(f).map((p) => p.libelle)).toEqual(['Lecture impossible'])
  })
  test('LC8 autre chemin : facture ajoutée à la main, par e-mail ou erreur d’une autre lecture → jamais concernée', () => {
    for (const e of [null, 'pdf_trop_gros', 'La lecture a échoué']) expect(lecturePasFinie(courrier({ extraction_erreur: e }), T0 + MIN)).toBeNull()
    expect(lecturePasFinie(null)).toBeNull()
  })
})

describe('ce que les écrans en tirent', () => {
  test('LC9 la carte : « Lecture impossible » ni « Informations manquantes » (le badge « Lecture en cours » est posé par l’écran avec son ⓘ)', () => {
    expect(pastillesCarte(courrier())).toEqual([])
  })
  test('LC10 la facture ouverte : le texte du haut dit « Lecture en cours » (puis « Pas lue »), pas « La lecture automatique a échoué »', () => {
    const il_y_a = (ms) => new Date(Date.now() - ms).toISOString()   // problemeLecture lit l'heure réelle : les dates sont relatives
    expect(problemeLecture(courrier({ created_at: il_y_a(2 * MIN) }))).toBe(TEXTES_LECTURE_DIFFEREE.phraseEnCours)
    expect(problemeLecture(courrier({ created_at: il_y_a(DELAI_LECTURE_DIFFEREE_MS + MIN) }))).toBe(TEXTES_LECTURE_DIFFEREE.phrasePasLue)
    expect(problemeLecture(courrier({ extraction_erreur: 'pdf_trop_gros' }))).toMatch(/trop gros/)
  })
  test('LC11 les contrôles d’une facture pas encore lue restent grisés avec la même phrase (jamais verts)', () => {
    const controles = controlerFacture(courrier({ created_at: new Date().toISOString() }), [], [], [], [], null, [])
    expect(controles.some((c) => c.etat === 'ok' && !c.bientot)).toBe(false)
    const lues = controles.filter((c) => !c.bientot && c.phrase === TEXTES_LECTURE_DIFFEREE.phraseEnCours)
    expect(lues.length).toBeGreaterThanOrEqual(6)   // totaux, SIRET, destinataire et les trois IBAN portent la phrase « Lecture en cours »
  })
})
