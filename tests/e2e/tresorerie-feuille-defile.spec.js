// Feuille façon Excel, étape B (15/12/2026) : le cadre de la feuille commune (js/os/feuille-excel.js, css/feuille-excel.css) défile dans les deux sens, la ligne des titres et la colonne des noms
// restent figées, la liste « PAR » et les bulles ⓘ ne sont jamais coupées. Un test par critère du brief (nom : B<n>), sur les 3 tableaux de la Trésorerie. Ordinateur seulement (1280 × 800).
// Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js. Données inventées (« Société A », 100 €). Captures dans tests/e2e/captures/feuille-defile/ (jamais commitées).
// 16/12/2026 (look « façon Excel ») : les colonnes du tableau des mois sont resserrées et TIENNENT à 1280 px (aucun défilement en travers sur un portable) ; les essais du défilement en travers du
// tableau des mois se font donc dans une fenêtre plus étroite (LARGEUR_ETROITE). La colonne grise des numéros de ligne est figée à l'extrême gauche, la colonne des noms juste après elle.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, masquerMenu } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/feuille-defile/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const capturer = async (page, nom) => { await page.waitForTimeout(150); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

/** Un mois de décembre long (assez de lignes pour défiler vers le bas) ; la DERNIÈRE ligne (31/12) n'a pas de moyen de paiement : « – ⓘ » dans la dernière colonne. */
const LIGNES_LONGUES = () => [
  ...Array.from({ length: 34 }, (_, i) => ligne({ nom: `Société ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? ' bis' : ''}`, numero: `FA-${100 + i}`, date_echeance: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}`, date_saisie: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}` })),
  ligne({ nom: 'Société Z', numero: 'FA-999', date_echeance: '2026-12-31', date_saisie: '2026-12-31', moyen: null }),
];
const SOCIETES_LONGUES = () => Array.from({ length: 45 }, (_, i) => ({
  id: `s${i + 1}`, nom: `Société ${i + 1}`, sens: i % 3 ? 'fournisseur' : 'client', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: i, nb_repetitions: 0, derniere_activite: i % 4 ? '2026-12-02' : null,
}));
const REPETITIONS_LONGUES = () => Array.from({ length: 45 }, (_, i) => ({
  id: `r${i + 1}`, societe_id: `s${i + 1}`, societe_nom: `Société ${i + 1}`, sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: 10000, moyen: i % 5 ? 'prelevement' : null, avoir: false,
  prochaine_le: '2027-03-15', arretee: false, montant_prochain: null, nb_lignes: 1, prochaine_ligne: '2026-12-15',
}));

async function ouvrir(page, { route = 'tresorerie/tableau', largeur = 1280, hauteur = 800, ...options } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES_LONGUES(), societes: SOCIETES_LONGUES(), fournisseursLibres: [], repetitions: REPETITIONS_LONGUES(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
}
async function montrerDecembre(page) {
  await page.locator('button[data-mois="2026-12"]').click();
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}
/** Défile le cadre (gauche / haut en pixels ; « max » = jusqu'au bout), après avoir amené la feuille juste sous les barres collantes du haut (comme on le fait à la molette). */
const defiler = (page, { gauche = null, haut = null }) => page.evaluate(({ gauche, haut }) => {
  const c = document.querySelector('.feuille-excel-cadre');
  const barres = document.querySelector('.barres-collantes')?.getBoundingClientRect().bottom ?? 0;
  window.scrollBy(0, c.getBoundingClientRect().top - Math.max(0, barres) - 8);
  if (gauche !== null) c.scrollLeft = gauche === 'max' ? c.scrollWidth : gauche;
  if (haut !== null) c.scrollTop = haut === 'max' ? c.scrollHeight : haut;
  return { gauche: c.scrollLeft, haut: c.scrollTop };
}, { gauche, haut });
/** Ce que le cadre montre : ses dimensions, où sont la case du coin, la première case de la colonne des noms, le premier titre après le coin. */
const releve = (page) => page.evaluate(() => {
  const c = document.querySelector('.feuille-excel-cadre');
  const r = c.getBoundingClientRect();
  const boite = (el) => { const b = el.getBoundingClientRect(); return { gauche: b.left, haut: b.top, droite: b.right, bas: b.bottom }; };
  const corps = [...c.querySelectorAll('tbody tr')];
  const visible = corps.find((tr) => tr.getBoundingClientRect().top >= c.querySelector('thead th').getBoundingClientRect().bottom - 1) ?? corps[0];
  return {
    cadre: { gauche: r.left + c.clientLeft, haut: r.top + c.clientTop, droite: r.right, bas: r.bottom }, defileEnTravers: c.scrollWidth > c.clientWidth + 1, defileEnHaut: c.scrollHeight > c.clientHeight + 1,
    coin: boite(c.querySelector('thead th')), titre2: boite(c.querySelectorAll('thead th')[1]), nom: boite(visible.querySelector('td.feuille-excel-figee')), numero: boite(visible.querySelector('td.feuille-excel-figee + td')),
    decalage: c.querySelector('thead th.feuille-excel-num')?.getBoundingClientRect().width ?? 0,   // la colonne des numéros de ligne (figée avant les noms), s'il y en a une
  };
});
/** L'élément vu au point (x, y) appartient-il à `selecteur` (ou en est-il un enfant) ? */
const auPoint = (page, x, y, selecteur) => page.evaluate(({ x, y, selecteur }) => Boolean(document.elementFromPoint(x, y)?.closest(selecteur)), { x, y, selecteur });
const pasDeDefilementDePage = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** Une fenêtre d'ordinateur étroite, où les colonnes du tableau des mois ne tiennent plus : le cadre défile en travers. */
const LARGEUR_ETROITE = 900;

test('B1 tableau des mois, fenêtre étroite : le cadre défile à droite, les numéros et la colonne des noms restent visibles à gauche', async ({ page }) => {
  await ouvrir(page, { largeur: LARGEUR_ETROITE });
  await montrerDecembre(page);
  const avant = await releve(page);
  expect(avant.defileEnTravers, 'les colonnes gardent leur largeur minimale : le cadre défile en travers').toBe(true);
  await defiler(page, { gauche: 'max' });
  const apres = await releve(page);
  expect(apres.decalage, 'la colonne des numéros de ligne est là').toBeGreaterThan(20);
  expect(Math.abs(apres.nom.gauche - apres.cadre.gauche - apres.decalage), 'la colonne des noms est collée juste après les numéros').toBeLessThanOrEqual(2);
  expect(apres.numero.gauche, 'les autres colonnes ont glissé sous la colonne des noms').toBeLessThan(avant.numero.gauche - 5);
  expect(await auPoint(page, apres.nom.gauche + 10, (apres.nom.haut + apres.nom.bas) / 2, 'td.tresorerie-nom'), 'le nom se voit (rien par-dessus)').toBe(true);
  await capturer(page, 'B1-mois-defile-a-droite');
});

test('B2 défilement vers le bas : la ligne des titres (orange clair, texte foncé) reste en haut', async ({ page }) => {
  await ouvrir(page);
  await montrerDecembre(page);
  expect((await releve(page)).defileEnHaut, 'un mois long défile vers le bas dans le cadre').toBe(true);
  await defiler(page, { haut: 400 });
  const r = await releve(page);
  expect(Math.abs(r.titre2.haut - r.cadre.haut), 'les titres restent collés en haut du cadre').toBeLessThanOrEqual(2);
  const th = page.locator('table.feuille-excel thead th').nth(1);
  await expect(th).toHaveCSS('background-color', 'rgb(242, 180, 107)');
  await expect(th).toHaveCSS('color', 'rgb(27, 27, 27)');
  expect(await auPoint(page, (r.titre2.gauche + r.titre2.droite) / 2, (r.titre2.haut + r.titre2.bas) / 2, 'thead th'), 'le titre se voit (aucune case par-dessus)').toBe(true);
  await capturer(page, 'B2-mois-defile-en-bas');
});

test('B3 défilement dans les deux sens : la case du coin reste visible, les cases figées sont opaques', async ({ page }) => {
  await ouvrir(page, { largeur: LARGEUR_ETROITE });
  await montrerDecembre(page);
  await defiler(page, { gauche: 'max', haut: 300 });
  await expect(page.locator('.feuille-excel-cadre'), 'l\'ombre de la zone figée apparaît une fois le cadre défilé').toHaveClass(/feuille-excel-cadre--defile/);
  const r = await releve(page);
  expect(Math.abs(r.coin.gauche - r.cadre.gauche)).toBeLessThanOrEqual(2);
  expect(Math.abs(r.coin.haut - r.cadre.haut)).toBeLessThanOrEqual(2);
  // Au centre du coin, c'est le coin qu'on voit (ni un titre ni une case qui défile dessous).
  expect(await auPoint(page, (r.coin.gauche + r.coin.droite) / 2, (r.coin.haut + r.coin.bas) / 2, 'thead th:first-child')).toBe(true);
  // Dans la colonne des noms, c'est toujours la case du nom qu'on voit, et chaque case figée a un fond opaque.
  expect(await auPoint(page, r.nom.droite - 6, (r.nom.haut + r.nom.bas) / 2, 'td.feuille-excel-figee')).toBe(true);
  const transparentes = await page.evaluate(() => [...document.querySelectorAll('table.feuille-excel thead th, table.feuille-excel tbody td:first-child, table.feuille-excel tbody td.feuille-excel-figee')]
    .filter((el) => { const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/); const p = m ? m[1].split(',').map(Number) : []; return p.length === 4 && p[3] < 1; }).length);
  expect(transparentes, 'aucune case figée transparente').toBe(0);
  // Le bord droit de la zone figée est un trait ÉPAIS gris foncé (3 px, 16/12/2026), avec une ombre douce quand le cadre a défilé ; sous les titres, un trait un peu plus marqué
  // (--feuille-trait-fort) ; le quadrillage des cases reste gris fin.
  const traits = await page.evaluate(() => ({
    colonne: getComputedStyle(document.querySelector('table.feuille-excel tbody td.feuille-excel-figee'), '::before').backgroundColor,
    epaisseur: getComputedStyle(document.querySelector('table.feuille-excel tbody td.feuille-excel-figee'), '::before').width,
    ombre: getComputedStyle(document.querySelector('table.feuille-excel tbody td.feuille-excel-figee'), '::before').boxShadow !== 'none',
    titres: getComputedStyle(document.querySelector('table.feuille-excel thead th'), '::after').backgroundColor,
    case: getComputedStyle(document.querySelector('table.feuille-excel tbody td.feuille-excel-figee')).borderRightColor,
  }));
  expect(traits).toEqual({ colonne: 'rgb(107, 107, 107)', epaisseur: '3px', ombre: true, titres: 'rgb(154, 154, 154)', case: 'rgb(200, 200, 200)' });
});

test('B4 la liste « RÉGLÉ PAR » ouverte, cadre défilé : entière dans la fenêtre, cliquable, jamais coupée', async ({ page }) => {
  await ouvrir(page, { largeur: LARGEUR_ETROITE });
  await montrerDecembre(page);
  await defiler(page, { gauche: 'max', haut: 300 });
  await page.locator('[data-role="entonnoir"]').click();
  const liste = page.locator('[data-role="fenetre-colonne"]');
  await expect(liste).toBeVisible();
  const etat = await page.evaluate(() => {
    const l = document.querySelector('[data-role="fenetre-colonne"]');
    const b = l.getBoundingClientRect();
    const labels = [...l.querySelectorAll('label')];
    return {
      dansLaFenetre: b.left >= 0 && b.top >= 0 && b.right <= window.innerWidth && b.bottom <= window.innerHeight,
      nb: labels.length,
      chaqueCaseVue: labels.every((lb) => { const r = lb.getBoundingClientRect(); return l.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }),
      cadreGarde: document.querySelector('.feuille-excel-cadre').scrollLeft > 0,
    };
  });
  expect(etat).toEqual({ dansLaFenetre: true, nb: expect.any(Number), chaqueCaseVue: true, cadreGarde: true });
  expect(etat.nb).toBeGreaterThan(3);
  await capturer(page, 'B4-liste-par-cadre-defile');
  // Cliquable : cocher « VIR » filtre le tableau et referme la liste (16/12/2026 : seule l'étiquette « Réglé par : VIR ✕ » reste) ; rouverte, elle est entière.
  const defileAvant = await page.evaluate(() => { const c = document.querySelector('.feuille-excel-cadre'); return { gauche: c.scrollLeft, haut: c.scrollTop }; });
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  // A14 : à cette largeur, la pastille « Réglé par : VIR ✕ » ne tient pas au bout de la rangée et se regroupe en « 1 filtre ▾ » (même filtre, même ✕ une fois la liste ouverte).
  await expect(page.locator('[data-role="pastille-par"], [data-role="filtres-groupes"]')).toBeVisible();
  await expect(page.locator('table.feuille-excel tbody [data-role="par"]').filter({ hasNotText: 'VIR' }), 'seules les lignes réglées par VIR restent').toHaveCount(0);
  await expect(page.locator('tr[data-echeance]')).not.toHaveCount(0);
  // Le cadre garde son défilement, même quand les pastilles se regroupent (second dessin) : rien ne saute.
  const defileApres = await page.evaluate(() => { const c = document.querySelector('.feuille-excel-cadre'); return { gauche: c.scrollLeft, haut: c.scrollTop, maxHaut: c.scrollHeight - c.clientHeight }; });
  expect(defileApres.gauche, 'défilement horizontal gardé après « OK »').toBe(defileAvant.gauche);
  expect(defileApres.haut, 'défilement vertical gardé après « OK »').toBe(Math.min(defileAvant.haut, defileApres.maxHaut));
  await expect(liste).toHaveCount(0);
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  const b = await liste.boundingBox();
  expect(b.y + b.height).toBeLessThanOrEqual(800);
  // Le cadre défile encore : la liste suit son titre (jamais coupée ni laissée en l'air).
  await defiler(page, { gauche: 0 });
  await expect(liste).toBeVisible();
  const apres = await page.evaluate(() => { const l = document.querySelector('[data-role="fenetre-colonne"]').getBoundingClientRect(); const c = document.querySelector('.feuille-excel-cadre').getBoundingClientRect(); return { droite: l.right, cadre: c.right, gauche: l.left }; });
  expect(apres.droite).toBeLessThanOrEqual(apres.cadre + 1);
  expect(apres.gauche).toBeGreaterThanOrEqual(0);
});

test('B5 la bulle ⓘ de la dernière ligne et de la dernière colonne est entière dans la fenêtre', async ({ page }) => {
  await ouvrir(page);
  await montrerDecembre(page);
  await defiler(page, { gauche: 'max', haut: 'max' });
  const derniere = page.locator('table.feuille-excel tbody tr').last();
  await derniere.locator('[data-role="par"]').hover();   // « – » seul : le ⓘ apparaît au survol de la case
  await expect(derniere).toContainText('FA-999');
  const info = derniere.locator('[data-role="par"] .bouton-info');
  await info.click();
  const bulle = derniere.locator('[data-role="par"] [data-role="bulle-info"]');
  await expect(bulle).toBeVisible();
  const [bb, vue] = await Promise.all([bulle.boundingBox(), page.evaluate(() => ({ l: window.innerWidth, h: window.innerHeight }))]);
  expect(bb.x).toBeGreaterThanOrEqual(0);
  expect(bb.y).toBeGreaterThanOrEqual(0);
  expect(bb.x + bb.width).toBeLessThanOrEqual(vue.l);
  expect(bb.y + bb.height).toBeLessThanOrEqual(vue.h);
  await page.keyboard.press('Escape');
  // Une bulle de la dernière colonne d'une autre ligne (cadre défilé à droite) : entière aussi.
  await defiler(page, { haut: 0 });
  const autre = page.locator('table.feuille-excel tbody tr').first().locator('[data-role="echeance"] .bouton-info, [data-role="par"] .bouton-info').first();
  if (await autre.count()) {
    await autre.click();
    const b2 = await page.locator('.bouton-info.ouvert [data-role^="bulle"]').first().boundingBox();
    expect(b2.x + b2.width).toBeLessThanOrEqual(vue.l);
    expect(b2.y + b2.height).toBeLessThanOrEqual(vue.h);
  }
});

for (const [route, nom, largeur, titre] of [['tresorerie/societes', 'societes', 1280, 'Sociétés'], ['tresorerie/repetitions', 'repetitions', 1280, 'Dépenses qui reviennent']]) {
  test(`B6 ${titre} : le cadre défile, titres et colonne des sociétés figés`, async ({ page }) => {
    await ouvrir(page, { route, largeur });
    // La mesure dépend de la largeur de la page : l'état du menu est dit (affiché, comme au premier lancement), et la page est en place à côté de lui.
    await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'elargi');
    await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.zone').getBoundingClientRect().left - document.querySelector('.menu').getBoundingClientRect().right))).toBeLessThan(1);
    if (nom === 'repetitions') await page.locator('[data-role="filtres-etat"] [data-etat="toutes"]').first().click();
    await expect(page.locator('table.feuille-excel tbody tr')).toHaveCount(45);
    await attendreCalme(page);   // la feuille se recale en hauteur après « Toutes » : on ne mesure qu'une page posée
    const avant = await releve(page);
    expect(avant.defileEnTravers, `${nom} : défile en travers`).toBe(true);
    expect(avant.defileEnHaut, `${nom} : défile vers le bas`).toBe(true);
    await defiler(page, { gauche: 'max', haut: 300 });
    await attendreCalme(page);
    const r = await releve(page);
    expect(Math.abs(r.nom.gauche - r.cadre.gauche - r.decalage), `${nom} : colonne des sociétés figée`).toBeLessThanOrEqual(2);
    expect(r.numero.gauche, `${nom} : les autres colonnes ont glissé`).toBeLessThan(avant.numero.gauche - 5);
    expect(Math.abs(r.titre2.haut - r.cadre.haut), `${nom} : titres figés`).toBeLessThanOrEqual(2);
    expect(await auPoint(page, (r.coin.gauche + r.coin.droite) / 2, (r.coin.haut + r.coin.bas) / 2, 'thead th:first-child'), `${nom} : coin visible`).toBe(true);
    expect(await pasDeDefilementDePage(page), `${nom} : la page ne défile pas en travers`).toBe(true);
    await capturer(page, `B6-${nom}-defile`);
  });
}

test('B8 fenêtre étroite : la PAGE n\'a pas de barre de défilement horizontale (c\'est le cadre qui défile)', async ({ page }) => {
  await ouvrir(page, { largeur: LARGEUR_ETROITE });
  await montrerDecembre(page);
  const verifier = async (etat) => {
    await defiler(page, { gauche: 0 });
    expect((await releve(page)).defileEnTravers, etat).toBe(true);
    expect(await pasDeDefilementDePage(page), etat).toBe(true);
    await defiler(page, { gauche: 'max' });
    expect(await page.evaluate(() => window.scrollX), etat).toBe(0);
  };
  await verifier('menu affiché, 900 px');
  // Le tri ne recouvre pas « Colonnes » (il passe sous la recherche).
  const [colonnes, tri] = [await page.locator('.tresorerie-barre').getByRole('button', { name: /^Colonnes/ }).first().boundingBox(), await page.locator('.tresorerie-barre > .selecteur-tri').boundingBox()];
  expect(tri.x >= colonnes.x + colonnes.width || tri.y >= colonnes.y + colonnes.height, 'le tri à côté ou en dessous de « Colonnes »').toBe(true);
  await page.setViewportSize({ width: 800, height: 800 });   // plus étroit encore : la légende des couleurs passe à la ligne au lieu de pousser la page
  await verifier('menu affiché, 800 px');
  await page.setViewportSize({ width: LARGEUR_ETROITE, height: 800 });
  await masquerMenu(page);
  await verifier('menu masqué, 900 px');
});

test('B9 cas vide : un filtre qui vide la liste garde les titres, le texte vide du module, et rien à faire défiler', async ({ page }) => {
  await ouvrir(page);
  await montrerDecembre(page);
  await page.locator('[data-role="entonnoir"]').click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « TRAITE », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'TRAITE' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(page.locator('[data-etat="vide"]')).toBeVisible();
  await expect(page.locator('table.feuille-excel thead th').first()).toBeVisible();
  await expect(page.locator('table.feuille-excel')).toHaveClass(/feuille-excel--vide/);
  const defile = await page.evaluate(() => { const c = document.querySelector('.feuille-excel-cadre'); return c.scrollWidth > c.clientWidth + 1; });
  expect(defile, 'aucune barre de défilement pour une feuille vide').toBe(false);
  expect(await pasDeDefilementDePage(page)).toBe(true);
});


test('Dépenses qui reviennent, 1400 px, menu affiché : la feuille tient en largeur, la colonne « État » n’est pas coupée', async ({ page }) => {
  await ouvrir(page, { route: 'tresorerie/repetitions', largeur: 1400, hauteur: 900 });
  await expect(page.locator('.coquille[data-menu="elargi"]')).toHaveCount(1);
  const r = await page.locator('.feuille-excel-cadre').evaluate((c) => ({ deborde: c.scrollWidth - c.clientWidth, cadre: c.getBoundingClientRect().right, etat: [...c.querySelectorAll('thead th')].at(-1).getBoundingClientRect().right }));
  expect(r.deborde).toBeLessThanOrEqual(1);
  expect(r.etat).toBeLessThanOrEqual(r.cadre + 1);
  await capturer(page, 'repetitions-1400-menu-affiche');
});
