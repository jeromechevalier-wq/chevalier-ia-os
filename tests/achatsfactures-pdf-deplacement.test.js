import { describe, test } from 'node:test'
import { expect, espion } from './_expect-achatsfactures.js'
import { positionApresGlissement } from '../js/modules/achatsfactures/pdf-deplacement.js'
import { vueVersCadres } from '../js/modules/achatscommun/pdf-deplacement.js'

const debut = { x: 100, y: 100, gauche: 200, haut: 300 }
const max = { x: 500, y: 900 }

describe('glisser la feuille du PDF', () => {
  test('la feuille suit la main dans les quatre directions', () => {
    expect(positionApresGlissement(debut, { x: 150, y: 100 }, max)).toEqual({ gauche: 150, haut: 300 }) // main à droite : on voit la gauche
    expect(positionApresGlissement(debut, { x: 50, y: 100 }, max)).toEqual({ gauche: 250, haut: 300 })
    expect(positionApresGlissement(debut, { x: 100, y: 160 }, max)).toEqual({ gauche: 200, haut: 240 })
    expect(positionApresGlissement(debut, { x: 100, y: 40 }, max)).toEqual({ gauche: 200, haut: 360 })
  })
  test('reste borné entre 0 et le maximum', () => {
    expect(positionApresGlissement(debut, { x: 900, y: 900 }, max)).toEqual({ gauche: 0, haut: 0 })
    expect(positionApresGlissement(debut, { x: -900, y: -2000 }, max)).toEqual({ gauche: 500, haut: 900 })
  })
  test('pas de défilement possible (zoom 100 %) : reste à 0 sur cet axe', () => {
    expect(positionApresGlissement(debut, { x: 0, y: 100 }, { x: 0, y: 900 })).toEqual({ gauche: 0, haut: 300 })
  })
  test('un simple clic (aucun mouvement) ne change rien', () => {
    expect(positionApresGlissement(debut, { x: 100, y: 100 }, max)).toEqual({ gauche: 200, haut: 300 })
  })
})

import { defilementApresZoom, estDoubleAppui, zoomApresDoubleClic } from '../js/modules/achatsfactures/pdf-deplacement.js'

describe('zoom au double-clic', () => {
  test('100 % → 200 %, puis retour à 100 %', () => {
    expect(zoomApresDoubleClic(1)).toBe(2)
    expect(zoomApresDoubleClic(0.75)).toBe(2)
    expect(zoomApresDoubleClic(2)).toBe(1)
    expect(zoomApresDoubleClic(1.25)).toBe(1)
  })
  test('le point cliqué reste sous le curseur', () => {
    // Point à 100 px du bord gauche et 50 px du haut, non défilé, zoom ×2 : le contenu sous le curseur passe de 100 à 200 px, il faut défiler de 100.
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 0 }, { x: 100, y: 50 }, 2, { x: 1000, y: 1000 })).toEqual({ gauche: 100, haut: 50 })
    // Déjà défilé : (300 + 100) × 2 − 100 = 700.
    expect(defilementApresZoom({ zoom: 1, gauche: 300, haut: 0 }, { x: 100, y: 0 }, 2, { x: 1000, y: 1000 }).gauche).toBe(700)
    // Retour à 100 % : on revient au contenu d'origine.
    expect(defilementApresZoom({ zoom: 2, gauche: 100, haut: 50 }, { x: 100, y: 50 }, 1, { x: 0, y: 0 })).toEqual({ gauche: 0, haut: 0 })
  })
  test('borné par le défilement maximal', () => {
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 0 }, { x: 600, y: 600 }, 2, { x: 300, y: 200 })).toEqual({ gauche: 300, haut: 200 })
  })
  test('double-appui au doigt : vite et au même endroit seulement', () => {
    const a = { t: 1000, x: 50, y: 50 }
    expect(estDoubleAppui(a, { t: 1200, x: 55, y: 52 })).toBe(true)
    expect(estDoubleAppui(a, { t: 1600, x: 50, y: 50 })).toBe(false)
    expect(estDoubleAppui(a, { t: 1100, x: 200, y: 50 })).toBe(false)
    expect(estDoubleAppui(null, a)).toBe(false)
  })
})

describe('zoom centré avec marge de centrage et espace entre pages', () => {
  const g = { largeur: 600, hauteurPage: 800, vue: 600, ecart: 10 }
  const grand = { x: 9999, y: 99999 }
  test('sans marge ni espace : même résultat que le rapport simple', () => {
    const sans = { ...g, ecart: 0 }
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 100 }, { x: 100, y: 50 }, 2, grand, sans)).toEqual(defilementApresZoom({ zoom: 1, gauche: 0, haut: 100 }, { x: 100, y: 50 }, 2, grand))
  })
  test('feuille centrée sous 100 % : la marge de gauche disparaît au zoom, le point reste sous le curseur', () => {
    // Zoom 0,5 : feuille de 300 px centrée dans 600 (marge 150). Curseur à x = 300 (milieu) → fraction 0,5 de la feuille.
    const r = defilementApresZoom({ zoom: 0.5, gauche: 0, haut: 0 }, { x: 300, y: 0 }, 1, grand, g)
    // Zoom 1 : feuille de 600, marge 0 ; le milieu (300) doit rester à x = 300 : défilement 0.
    expect(r.gauche).toBe(0)
    const r2 = defilementApresZoom({ zoom: 1, gauche: 0, haut: 0 }, { x: 150, y: 0 }, 0.5, grand, g)
    // Zoom 0,5 : marge 150, fraction 0,25 → x' = 75 + 150 = 225 sur la feuille ; le curseur est à 150 → défilement 75 (puis borné par max).
    expect(r2.gauche).toBe(75)
  })
  test('l’espace entre pages garde sa taille', () => {
    // Début de la 2e page (y = 810 au zoom 1) : au zoom 2 elle commence à 1610 ; le curseur en haut de la zone la garde en haut.
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 810 }, { x: 0, y: 0 }, 2, grand, g).haut).toBe(1610)
    // Dans l'espace entre deux pages (y = 805) : on reste dans l'espace (1600 + 5).
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 805 }, { x: 0, y: 0 }, 2, grand, g).haut).toBe(1605)
  })
  test('borné', () => {
    expect(defilementApresZoom({ zoom: 1, gauche: 0, haut: 0 }, { x: 600, y: 0 }, 2, { x: 300, y: 100 }, g).gauche).toBe(300)
  })
})

// A9 (22/12/2026) : où va la vue au clic sur une ligne (D9 : jusqu'au cadre ; D10 et D15 : avec le numéro de son bon sur la page d'avant).
// Vue de 600 px de haut et 500 de large ; pages de 1000 px de haut, l'une sous l'autre (page 2 commence à 1010).
const vue = (haut = 0, gauche = 0) => ({ haut, gauche, hauteur: 600, largeur: 500, maxHaut: 2400, maxGauche: 400 })
const r = (haut, bas, gauche = 50, droite = 450) => ({ haut, bas, gauche, droite })

describe('V4 le PDF défile jusqu\'au cadre', () => {
  test('V4 cadre déjà entièrement visible : rien ne bouge', () => {
    expect(vueVersCadres({ vue: vue(100), cible: r(300, 330), hautPage: 0 })).toEqual({ haut: 100, gauche: 0, regle: 'visible' })
  })
  test('V4 cadre hors de la vue mais visible depuis le haut de sa page : la vue va au haut de la page (comme ‹ ›)', () => {
    expect(vueVersCadres({ vue: vue(1500), cible: r(300, 330), hautPage: 0 })).toEqual({ haut: 0, gauche: 0, regle: 'page' })
  })
  test('V4 zoom fort, cadre en bas de page : la vue descend jusqu\'à lui (au tiers haut de la vue)', () => {
    const v = vueVersCadres({ vue: vue(0), cible: r(900, 930), hautPage: 0 })
    expect(v.regle).toBe('cadre')
    expect(v.haut).toBe(700)
    expect(900 >= v.haut && 930 <= v.haut + 600).toBe(true)
  })
  test('V4 cadre hors de la vue en largeur : la vue se décale pour le montrer entier ; bornée par le défilement possible', () => {
    const v = vueVersCadres({ vue: vue(0), cible: r(100, 130, 700, 860), hautPage: 0 })
    expect(v.gauche).toBe(400)
    expect(vueVersCadres({ vue: vue(0), cible: r(2950, 2980), hautPage: null }).haut).toBe(2400)
  })
})

describe('V5 deux cadres : où va la vue (a, b, c)', () => {
  test('V5 (a) le bon en bas de la page 1 et la ligne en haut de la page 2 tiennent ensemble : les deux sont montrés', () => {
    const v = vueVersCadres({ vue: vue(1400), cible: r(1100, 1130), avant: r(900, 930), hautPage: 1010 })
    expect(v.regle).toBe('a')
    expect(900 >= v.haut && 1130 <= v.haut + 600).toBe(true)
  })
  test('V5 (a) déjà tous deux visibles : rien ne bouge', () => {
    expect(vueVersCadres({ vue: vue(850), cible: r(1100, 1130), avant: r(900, 930), hautPage: 1010 }).haut).toBe(850)
  })
  test('V5 (b) ils ne tiennent pas, la ligne est à moins de deux hauteurs visibles du bon : le bon d\'abord, en haut', () => {
    const v = vueVersCadres({ vue: vue(0), cible: r(1500, 1530), avant: r(900, 930), hautPage: 1010 })
    expect(v).toEqual({ haut: 888, gauche: 0, regle: 'b' })
  })
  test('V5 (c) la ligne est loin du bon (au-delà de deux hauteurs visibles) : la vue va sur la LIGNE cliquée', () => {
    const v = vueVersCadres({ vue: vue(0), cible: r(2150, 2180), avant: r(900, 930), hautPage: 1010 })
    expect(v.regle).toBe('c')
    expect(2150 >= v.haut && 2180 <= v.haut + 600).toBe(true)
  })
})

// A9, relecture Fable du 22/12/2026 : la position gardée au redessin (D6) est notée JUSTE APRÈS chaque défilement fait par le code, pas seulement par l'événement de défilement
// (qui arrive plus tard : un redessin de la fiche entre les deux ramenait l'ancienne vue). Et une pose en attente garde la page du CHOIX, jamais celle du cadre d'appui (le bon de la page d'avant).
describe('lecteur commun : mémoire de la position et page gardée', async () => {
  const { readFileSync } = await import('node:fs')
  const assert = (await import('node:assert/strict')).default
  const lecteur = readFileSync(new URL('../js/modules/achatscommun/pdf-lecteur.js', import.meta.url), 'utf8')
  const corps = (debut) => { const i = lecteur.indexOf(debut); assert.ok(i >= 0, debut); let n = 0; for (let j = debut.endsWith('{') ? i + debut.length - 1 : lecteur.indexOf('{', i); j < lecteur.length; j++) { if (lecteur[j] === '{') n++; else if (lecteur[j] === '}' && --n === 0) return lecteur.slice(i, j + 1) } return '' }
  test('V1 la mémoire est notée à la fin de allerPage, de allerCadres (les deux sorties) et dans le requestAnimationFrame du zoom', () => {
    // A16 : `noter` signale aussi la vue (`vueChangee`) ; l'événement de défilement le fait après une pause (`noter(true)`).
    assert.match(lecteur, /function noter\(pause = false\) \{ if \(colonne\.isConnected && colonne\.clientHeight > 0\) \{ memoire = \{ haut: colonne\.scrollTop, gauche: colonne\.scrollLeft \}; vueChangee\(pause\); \} \}/)
    assert.match(corps('function allerPage(n)'), /posee = colonne\.scrollTop;\s*noter\(\);\s*\}$/)
    const cadres = corps('function allerCadres(liste)')
    assert.match(cadres, /allerPage\(page\); colonne\.scrollLeft = r\.gauche; noter\(\); return;/)
    assert.match(cadres, /colonne\.scrollTop = r\.haut; colonne\.scrollLeft = r\.gauche;\s*noter\(\);\s*\}$/)
    assert.match(corps('function definirZoom('), /requestAnimationFrame\(\(\) => \{[\s\S]*?colonne\.scrollLeft = p\.gauche; colonne\.scrollTop = p\.haut;\s*noter\(\);/)
    assert.match(lecteur, /colonne\.addEventListener\('scroll', \(\) => noter\(true\), \{ passive: true \}\);/)
  })
  test('V5 une pose « sans changer de page » arrivée avant la fin du chargement garde la page du premier cadre qui n\'est PAS un appui', () => {
    const enveloppe = corps('    poserReperes(liste, options = {}) {')
    assert.match(enveloppe, /e\.pageGardee \?\? e\.liste\.find\(\(r\) => !r\.appui\)\?\.page \?\? e\.page \?\? null/)
    assert.doesNotMatch(enveloppe, /e\.liste\[0\]\?\.page/)
  })
})
