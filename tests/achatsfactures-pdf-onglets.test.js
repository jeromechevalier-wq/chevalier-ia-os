// A16 (22/12/2026) : la vue du PDF d'une facture gardée dans l'état de son onglet (memoire-pdf-onglet.js) et la validation d'une vue gardée (pdf-deplacement.js). Tests purs.
import { describe, test } from 'node:test'
import { expect } from './_expect-achatsfactures.js'
import { vueGardeeValide, ZOOM_MIN, ZOOM_MAX } from '../js/modules/achatscommun/pdf-deplacement.js'
import { lireVuePdf, etatAvecVuePdf, memoirePdfDuPoste, oublierMemoirePdf, LIMITE_VUES_PDF, lireEtape, etatAvecEtape } from '../js/modules/achatsfactures/memoire-pdf-onglet.js'

const VUE = { page: 2, zoom: 2, gauche: 120, haut: 900 }

describe('G6 état gardé invalide : départ normal', () => {
  test('G6 une vue valide est rendue nettoyée', () => {
    expect(vueGardeeValide(VUE, 3)).toEqual(VUE)
    expect(vueGardeeValide({ page: 1, zoom: 1.2549, gauche: 10.4, haut: 0 }, 1)).toEqual({ page: 1, zoom: 1.25, gauche: 10, haut: 0 })
  })
  test('G6 page disparue, zoom hors bornes, positions folles : null (départ normal), jamais d’erreur', () => {
    expect(vueGardeeValide({ ...VUE, page: 5 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, page: 0 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, page: 1.5 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, zoom: ZOOM_MAX + 0.5 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, zoom: ZOOM_MIN - 0.1 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, zoom: Number.NaN }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, haut: -4 }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, gauche: Infinity }, 3)).toBe(null)
    expect(vueGardeeValide({ ...VUE, haut: '900' }, 3)).toBe(null)
    expect(vueGardeeValide(null, 3)).toBe(null)
    expect(vueGardeeValide('vue', 3)).toBe(null)
    expect(vueGardeeValide(VUE, 0)).toBe(null)
  })
  test('G6 état d’onglet illisible : aucune vue lue', () => {
    expect(lireVuePdf(null, 'f1', 'a.pdf')).toBe(null)
    expect(lireVuePdf({ pdf: 'n’importe quoi' }, 'f1', 'a.pdf')).toBe(null)
    expect(lireVuePdf({ pdf: [null, 3, { id: 'f1' }] }, 'f1', 'a.pdf')).toBe(null)
    expect(lireVuePdf({ pdf: [{ id: 'f1', chemin: 'a.pdf', ...VUE }] }, 'f1', null)).toBe(null)
  })
})

describe('mémoire du PDF par facture dans l’état de l’onglet', () => {
  test('G2 chaque facture a sa vue ; une facture jamais vue n’en a pas', () => {
    let e = etatAvecVuePdf({}, 'f100', 'espace/f100.pdf', VUE)
    e = etatAvecVuePdf(e, 'f101', 'espace/f101.pdf', { page: 1, zoom: 1, gauche: 0, haut: 0 })
    expect(lireVuePdf(e, 'f100', 'espace/f100.pdf')).toEqual(VUE)
    expect(lireVuePdf(e, 'f101', 'espace/f101.pdf')).toEqual({ page: 1, zoom: 1, gauche: 0, haut: 0 })
    expect(lireVuePdf(e, 'f102', 'espace/f102.pdf')).toBe(null)
  })
  test('G2 un identifiant nombre ou texte désigne la même facture ; une nouvelle vue remplace l’ancienne', () => {
    let e = etatAvecVuePdf({}, 7, 'x.pdf', VUE)
    e = etatAvecVuePdf(e, '7', 'x.pdf', { ...VUE, page: 3 })
    expect(e.pdf.length).toBe(1)
    expect(lireVuePdf(e, 7, 'x.pdf').page).toBe(3)
  })
  test('PDF remplacé (autre fichier) : la vue gardée est oubliée', () => {
    const e = etatAvecVuePdf({}, 'f100', 'espace/ancien.pdf', VUE)
    expect(lireVuePdf(e, 'f100', 'espace/nouveau.pdf')).toBe(null)
  })
  test(`au plus ${LIMITE_VUES_PDF} factures par onglet : la plus ancienne est oubliée`, () => {
    let e = {}
    for (let i = 1; i <= LIMITE_VUES_PDF + 1; i += 1) e = etatAvecVuePdf(e, `f${i}`, `f${i}.pdf`, VUE)
    expect(e.pdf.length).toBe(LIMITE_VUES_PDF)
    expect(lireVuePdf(e, 'f1', 'f1.pdf')).toBe(null)
    expect(lireVuePdf(e, `f${LIMITE_VUES_PDF + 1}`, `f${LIMITE_VUES_PDF + 1}.pdf`)).toEqual(VUE)
    // revoir une facture la remet en dernier : elle n'est plus la plus ancienne
    e = etatAvecVuePdf(e, 'f2', 'f2.pdf', VUE)
    e = etatAvecVuePdf(e, 'f99', 'f99.pdf', VUE)
    expect(lireVuePdf(e, 'f2', 'f2.pdf')).toEqual(VUE)
    expect(lireVuePdf(e, 'f3', 'f3.pdf')).toBe(null)
  })
  test('une vue mal formée ou une facture sans fichier ne change rien', () => {
    const avant = { criteres: { q: 'a' } }
    expect(etatAvecVuePdf(avant, 'f1', null, VUE)).toEqual(avant)
    expect(etatAvecVuePdf(avant, 'f1', 'a.pdf', { page: 'deux' })).toEqual(avant)
    expect(etatAvecVuePdf(avant, null, 'a.pdf', VUE)).toEqual(avant)
  })
})

describe('G7 la mémoire du PDF ne touche pas au reste de l’onglet', () => {
  test('G7 les autres clés de l’état sont gardées telles quelles, l’état reçu n’est pas modifié', () => {
    const avant = { criteres: { statuts: ['a_valider'] }, tri: { critere: 'date', sens: 'desc' }, vue: 'liste', defilement: 340 }
    const copie = JSON.parse(JSON.stringify(avant))
    const apres = etatAvecVuePdf(avant, 'f100', 'f100.pdf', VUE)
    expect(avant).toEqual(copie)
    const { pdf, ...reste } = apres
    expect(reste).toEqual(copie)
    expect(pdf.length).toBe(1)
  })
  test('G7 memoirePdfDuPoste : lit l’état du montage, fusionne à chaque vue gardée, rien pour une page ni sans onglet', () => {
    const ecrits = []
    const poste = { etat: { vue: 'liste', pdf: [{ id: 'f100', chemin: 'f100.pdf', ...VUE }] }, garder: (e) => ecrits.push(e) }
    const m = memoirePdfDuPoste(poste)
    expect(m.lire('f100', 'f100.pdf')).toEqual(VUE)
    m.garder('f101', 'f101.pdf', { page: 1, zoom: 1, gauche: 0, haut: 0 })
    m.garder('f100', 'f100.pdf', { ...VUE, page: 3 })
    expect(ecrits.length).toBe(2)
    expect(ecrits[1].vue).toBe('liste')
    expect(ecrits[1].pdf.map((v) => `${v.id}:${v.page}`)).toEqual(['f101:1', 'f100:3'])
    expect(memoirePdfDuPoste(null)).toBe(null)
    expect(memoirePdfDuPoste({ page: true, etat: {}, garder() {} })).toBe(null)
    expect(memoirePdfDuPoste({ etat: {} })).toBe(null)
  })
  test('G7 un magasin qui refuse l’état : aucune erreur visible, la mémoire garde son point de départ', () => {
    const m = memoirePdfDuPoste({ etat: null, garder: () => { throw new Error('refusé') } })
    const avertir = console.warn
    const messages = []
    console.warn = (...a) => messages.push(a.join(' '))
    try { m.garder('f1', 'f1.pdf', VUE) } finally { console.warn = avertir }
    expect(messages.length).toBe(1)
    expect(m.lire('f1', 'f1.pdf')).toBe(null)
  })
})

describe('G2 deux sous-onglets du même onglet : la copie de l’état faite par la coque avant l’arrêt de la facture quittée', () => {
  test('G2 la facture suivante repart de la DERNIÈRE liste écrite pour cet onglet, pas de la copie plus vieille', () => {
    oublierMemoirePdf()
    const copieVieille = { pdf: [{ id: 'f100', chemin: 'f100.pdf', page: 1, zoom: 1, gauche: 0, haut: 0 }] }
    const ecrits = []
    const f100 = memoirePdfDuPoste({ cle: 'fournisseur:fo1', etat: copieVieille, garder: (e) => ecrits.push(e) })
    // La coque a déjà copié l'état pour F-101 ; puis F-100 s'arrête et écrit sa dernière vue.
    const posteF101 = { cle: 'fournisseur:fo1', etat: copieVieille, garder: (e) => ecrits.push(e) }
    f100.garder('f100', 'f100.pdf', VUE)
    const f101 = memoirePdfDuPoste(posteF101)
    expect(f101.lire('f100', 'f100.pdf')).toEqual(VUE)
    f101.garder('f101', 'f101.pdf', { page: 2, zoom: 1, gauche: 0, haut: 0 })
    expect(lireVuePdf(ecrits.at(-1), 'f100', 'f100.pdf')).toEqual(VUE)   // la vue de F-100 n'est pas réécrite par la copie vieille
  })
  test('G4 un autre onglet, ou un onglet rouvert (état sans liste), ne reprend pas la dernière liste', () => {
    oublierMemoirePdf()
    memoirePdfDuPoste({ cle: 'fournisseur:fo1', etat: {}, garder() {} }).garder('f100', 'f100.pdf', VUE)
    expect(memoirePdfDuPoste({ cle: 'fournisseur:fo2', etat: { pdf: [] }, garder() {} }).lire('f100', 'f100.pdf')).toBe(null)
    expect(memoirePdfDuPoste({ cle: 'fournisseur:fo1', etat: null, garder() {} }).lire('f100', 'f100.pdf')).toBe(null)
    oublierMemoirePdf()
    expect(memoirePdfDuPoste({ cle: 'fournisseur:fo1', etat: { pdf: [] }, garder() {} }).lire('f100', 'f100.pdf')).toBe(null)
  })
})

describe('23/12/2026 : l’étape ouverte d’une facture gardée dans son onglet', () => {
  test('ET-1 chaque facture a son étape ; « aucune » (null) se retient ; jamais vue ou illisible : undefined ; le reste de l’état ne change pas', () => {
    let e = etatAvecEtape({ pdf: ['x'] }, 'f1', 'chantiers')
    e = etatAvecEtape(e, 2, null)
    expect(lireEtape(e, 'f1')).toBe('chantiers')
    expect(lireEtape(e, '2')).toBe(null)
    expect(lireEtape(e, 'f3')).toBe(undefined)
    expect(e.pdf).toEqual(['x'])
    expect(etatAvecEtape(e, 'f1', 'inventee')).toEqual(e)
    expect(lireEtape({ etapes: [{ id: 'f1', etape: 'inventee' }, null] }, 'f1')).toBe(undefined)
    expect(lireEtape(null, 'f1')).toBe(undefined)
    for (let i = 0; i < LIMITE_VUES_PDF + 3; i += 1) e = etatAvecEtape(e, `g${i}`, 'controles')
    expect(e.etapes.length).toBe(LIMITE_VUES_PDF)
  })
  test('ET-2 l’étape et la vue du PDF partagent l’état de l’onglet sans s’effacer ; une PAGE ne garde rien', () => {
    oublierMemoirePdf()
    let range = {}
    const m = memoirePdfDuPoste({ cle: 'k', etat: {}, garder: (x) => { range = x } })
    m.garder('f1', 'a.pdf', VUE); m.etape.garder('f1', 'categories'); m.garder('f1', 'a.pdf', { ...VUE, page: 3 })
    expect(lireEtape(range, 'f1')).toBe('categories')
    expect(lireVuePdf(range, 'f1', 'a.pdf').page).toBe(3)
    expect(memoirePdfDuPoste({ cle: 'k', page: true, etat: {}, garder: () => {} })).toBe(null)
    oublierMemoirePdf()
  })
})
