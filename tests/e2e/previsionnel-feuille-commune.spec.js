// Feuille façon Excel, PR C (15/12/2026) : le tableau du Prévisionnel est fabriqué par la feuille commune (js/os/feuille-excel.js), SANS AUCUN changement visible. Un test par critère du brief
// (le nom commence par C<n>). Pour comparer « avant / après » dans le même test, on pose à côté de la feuille un TÉMOIN : la même feuille sans les classes du commun (exactement le tableau d'avant,
// mêmes cases, mêmes styles du fichier), et on compare les styles calculés de chaque élément, en thème clair (C1) et sombre (C2). Ordinateur seulement (1280 × 800). Captures dans
// tests/e2e/captures/previsionnel-feuille-commune/ (jamais commitées). Aucun réseau réel (tests/e2e/_previsionnel-faux.js). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { balance, HAUT } from '../_previsionnel-balance.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel-feuille-commune/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const E = 100;
const LIGNES_BALANCE = [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]];

async function ouvrir(page, { mois, avecBalance = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME });
  if (avecBalance) await faux.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: LIGNES_BALANCE }).toString('base64'), annee: 2026, mois: 1 });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  if (mois) {
    await tout(page).locator('[data-action="ouvrir-vues"]').click();
    await page.locator('#menu-vues').getByText(new RegExp(`^${mois}`)).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(mois);
  }
}

const PROPRIETES = ['display', 'position', 'top', 'left', 'z-index', 'overflow-x', 'overflow-y', 'max-height', 'min-width', 'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'font-stretch',
  'font-style', 'line-height', 'letter-spacing', 'text-align', 'vertical-align', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom',
  'border-top-width', 'border-top-style', 'border-top-color', 'border-right-width', 'border-right-style', 'border-right-color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
  'border-left-width', 'border-left-style', 'border-left-color', 'border-radius', 'box-shadow', 'outline-style', 'outline-width', 'opacity', 'overflow-wrap', 'white-space'];

/** Pose le témoin (la feuille d'avant : même contenu, sans les classes ni les marques du commun), compare chaque élément à la feuille réelle, retire le témoin. Rend la liste des écarts. */
function comparerAuTemoin(page) {
  return page.evaluate((PROPRIETES) => {
    const cadre = document.querySelector('[data-module="previsionnel"] .previsionnel-feuille-zone');
    const temoin = cadre.cloneNode(true);
    const sansCommun = (el) => { for (const c of [...el.classList]) if (c.startsWith('feuille-excel')) el.classList.remove(c); };
    for (const el of [temoin, ...temoin.querySelectorAll('*')]) { sansCommun(el); delete el.dataset.feuille; }
    delete temoin.dataset.role;
    temoin.querySelector('table').style.minWidth = '';
    cadre.after(temoin);
    const a = [cadre, ...cadre.querySelectorAll('*')];
    const b = [temoin, ...temoin.querySelectorAll('*')];
    const ecarts = [];
    a.forEach((el, i) => {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') return;
      const x = getComputedStyle(el);
      const y = getComputedStyle(b[i]);
      for (const p of PROPRIETES) if (x.getPropertyValue(p) !== y.getPropertyValue(p)) ecarts.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${p} : ${y.getPropertyValue(p)} (avant) → ${x.getPropertyValue(p)} (après)`);
      const ra = el.getBoundingClientRect(); const rb = b[i].getBoundingClientRect();
      if (Math.abs(ra.width - rb.width) > 0.5 || Math.abs(ra.height - rb.height) > 0.5) ecarts.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} taille : ${rb.width}×${rb.height} (avant) → ${ra.width}×${ra.height} (après)`);
    });
    temoin.remove();
    return { nb: a.length, ecarts: [...new Set(ecarts)].slice(0, 30) };
  }, PROPRIETES);
}

async function memeAspectQuAvant(page, theme) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });   // aucune transition en cours pendant la comparaison
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.mouse.move(5, 5);
  const r = await comparerAuTemoin(page);
  expect(r.nb).toBeGreaterThan(500);
  expect(r.ecarts).toEqual([]);
}

async function capturer(page, nom, theme) {
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await page.mouse.move(5, 5);
  await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, animations: 'disabled' });
}

for (const [critere, theme] of [['C1', 'clair'], ['C2', 'sombre']]) {
  test(`${critere}.a thème ${theme}, 1280 × 800 : la feuille d'un mois a exactement l'aspect d'avant (styles calculés et tailles de chaque case identiques au témoin), aussi après avoir descendu`, async ({ page }) => {
    await ouvrir(page, { mois: 'Mars' });
    await memeAspectQuAvant(page, theme);
    await capturer(page, `${critere}-mars`, theme);
    // ni défilement de côté ni zone figée du commun : la feuille tient dans la page, l'en-tête reste collé sous la barre de la page quand on descend
    const cadre = tout(page).locator('.previsionnel-feuille-zone');
    expect(await cadre.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = 1500; window.scrollTo(0, 1500); });
    await expect(tout(page).locator('table[data-role="feuille"] thead th').first()).toBeInViewport();
    await memeAspectQuAvant(page, theme);
  });

  test(`${critere}.b thème ${theme} : les cases « à saisir » (pointillés, ⓘ) ont exactement l'aspect d'avant`, async ({ page }) => {
    await ouvrir(page, { mois: 'Mai' });
    await expect(tout(page).locator('td[data-etat="a-saisir"]').first()).toBeVisible();
    await memeAspectQuAvant(page, theme);
    await capturer(page, `${critere}-mai-a-saisir`, theme);
  });

  test(`${critere}.d thème ${theme} : la ligne éclairée (document d'une case ouvert à droite), aussi en DERNIÈRE ligne et sur une case « à saisir », a exactement l'aspect d'avant`, async ({ page }) => {
    await ouvrir(page, { mois: 'Janvier', avecBalance: true });
    const cellule = tout(page).locator('tr.previsionnel-ligne').filter({ hasText: 'Produit 1' }).first().locator('td[data-mois="1"]');
    await cellule.locator('[data-action="ouvrir-origine"]').click();
    await expect(tout(page).locator('table[data-role="feuille"] tr.previsionnel-eclairee')).toHaveCount(1);
    await memeAspectQuAvant(page, theme);
    // la dernière ligne de la feuille, éclairée, avec une case « à saisir » (le témoin est cloné après : il a les mêmes classes)
    await tout(page).locator('table[data-role="feuille"] > tbody > tr:last-child').evaluate((tr) => {
      tr.classList.add('previsionnel-eclairee');
      const td = tr.querySelector('td:last-child');
      td.classList.add('previsionnel-a-saisir');
    });
    await memeAspectQuAvant(page, theme);
  });

  test(`${critere}.c thème ${theme} : la saisie au crayon et l'historique d'une case (fenêtre posée dans la case) ont exactement l'aspect d'avant`, async ({ page }) => {
    await ouvrir(page, { mois: 'Janvier', avecBalance: true });
    const cellule = tout(page).locator('tr.previsionnel-ligne').filter({ hasText: 'Produit 1' }).first().locator('td[data-mois="1"]');
    await cellule.locator('[data-action="corriger"]').click();
    await expect(cellule.locator('input[data-saisie="montant"]')).toBeFocused();
    await memeAspectQuAvant(page, theme);
    await cellule.locator('input[data-saisie="montant"]').fill('1 500');
    await cellule.locator('input[data-saisie="montant"]').press('Enter');
    await expect(cellule.locator('input')).toHaveCount(0);
    await cellule.locator('[data-action="corriger"]').click();
    await cellule.locator('[data-action="ouvrir-historique"]').click();
    await expect(cellule.locator('[data-role="historique-popover"]')).toBeVisible();
    await memeAspectQuAvant(page, theme);
    await capturer(page, `${critere}-historique`, theme);
  });
}

test('C4 la feuille du Prévisionnel est construite par le composant commun (cadre et table « feuille-excel »), sans largeur minimale ni zone figée du commun', async ({ page }) => {
  await ouvrir(page);
  const table = tout(page).locator('table[data-role="feuille"]');
  await expect(table).toHaveClass(/(^|\s)feuille-excel(\s|$)/);
  await expect(table).toHaveClass(/(^|\s)previsionnel-feuille(\s|$)/);
  await expect(table).toHaveAttribute('data-feuille', 'excel');
  await expect(table).not.toHaveClass(/feuille-excel--titres-figes|feuille-excel--colonne-figee/);
  expect(await table.evaluate((el) => el.style.minWidth)).toBe('');
  await expect(table).toHaveAttribute('data-annee', /^\d{4}$/);
  const cadre = tout(page).locator('[data-role="feuille-cadre"]');
  await expect(cadre).toHaveClass(/feuille-excel-cadre/);
  await expect(cadre).toHaveClass(/previsionnel-feuille-zone/);
  await expect(cadre.locator('> table[data-role="feuille"]')).toHaveCount(1);
  await expect(page.locator('link[data-feuille-excel]')).toHaveCount(1);
  // la feuille commune est chargée AVANT celle du module (le module précise ses cases après le commun)
  const ordre = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.dataset.feuilleExcel ? 'commun' : l.dataset.previsionnel === 'previsionnel' ? 'module' : null).filter(Boolean));
  expect(ordre.indexOf('commun')).toBeLessThan(ordre.indexOf('module'));
});
