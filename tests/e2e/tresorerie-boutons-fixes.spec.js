// Trésorerie : boutons, onglets et fenêtre FIXES (16/12/2026, demandes de l'utilisateur après la PR 1197 du look « façon Excel ») :
//   F1 « les cases ne s'élargissent jamais » : choisir un bouton de la barre « Filtrer » ou un onglet de mois ne change ni la largeur ni la place d'aucun bouton ;
//   F2 « la hauteur du tableau passe son temps à varier » : la feuille, les onglets et la barre d'état gardent la même place et la même hauteur sur Tout, En retard, Sans date et un mois vide,
//      la ligne du titre de la vue garde sa place, et la page elle-même ne défile pas (1280 × 800 et 1440 × 900) ;
//   F3 la liste du filtre « RÉGLÉ PAR » se referme dès qu'une valeur est choisie, sur Échap et sur un clic ailleurs, et ne se rouvre pas toute seule (seule l'étiquette « Réglé par : VIR ✕ » reste).
// Ordinateur seulement (pas de version téléphone). Aucun réseau réel : faux réseau de _tresorerie-faux.js. Données inventées. Captures dans tests/e2e/captures/tresorerie-boutons-fixes/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-boutons-fixes/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const TOLERANCE = 0.5;
const capturer = async (page, nom, zone = null) => {
  await page.waitForTimeout(150);
  if (zone) await page.locator(zone).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
  else await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
};

/** Le jeu du dessin + assez de lignes pour remplir l'écran en décembre. Mars 2026 reste vide (onglet « mois vide »). */
const JEU = () => [
  ...LIGNES(),
  ...Array.from({ length: 16 }, (_, i) => ligne({ nom: `Société ${String.fromCharCode(76 + (i % 14))}`, numero: `FA-${700 + i}`, date_echeance: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}`, date_saisie: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}`, moyen: i % 3 ? 'virement' : 'prelevement' })),
];
/** Sans aucun retard : « En retard (0) ». */
const JEU_SANS_RETARD = () => JEU().filter((l) => !(l.date_echeance && l.date_echeance < '2026-12-15' && !l.regle_le));

async function ouvrir(page, { largeur = 1440, hauteur = 900, lignes = JEU() } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}

/** Position x et largeur de chaque bouton de la barre « Filtrer » et de chaque onglet ; place et hauteur de la feuille, des onglets et de la barre d'état ; la page défile-t-elle ? */
const releve = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, l: b.width, h: b.height }; };
  const un = (sel) => { const el = document.querySelector(sel); return el ? r(el) : null; };
  const d = document.scrollingElement;
  return {
    filtres: Object.fromEntries([...document.querySelectorAll('button.tresorerie-filtre')].map((b) => [b.dataset.bouton, r(b)])),
    onglets: Object.fromEntries([...document.querySelectorAll('button.tresorerie-onglet')].map((b) => [b.dataset.mois ?? 'prevision', r(b)])),
    zone: un('[data-role="zone-feuille"]'), ongletsBarre: un('[data-role="onglets-barre"]'), etat: un('[data-role="barre-etat"]'),
    titre: un('[data-role="titre-vue"], [data-role="titre-vue-reserve"]'), fenetre: un('[data-role="fenetre"]'),
    pageDefile: d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1,
  };
});
const proche = (a, b, quoi) => {
  for (const k of Object.keys(a)) expect(Math.abs(a[k] - b[k]), `${quoi} : ${k} (${a[k]} → ${b[k]})`).toBeLessThanOrEqual(TOLERANCE);
};
const memesBoutons = (avant, apres, geste, { onglets = true } = {}) => {
  for (const [id, b] of Object.entries(avant.filtres)) proche({ x: b.x, l: b.l }, { x: apres.filtres[id].x, l: apres.filtres[id].l }, `bouton « ${id} » après ${geste}`);
  if (!onglets) return;
  for (const [id, b] of Object.entries(avant.onglets)) proche({ x: b.x, l: b.l }, { x: apres.onglets[id].x, l: apres.onglets[id].l }, `onglet « ${id} » après ${geste}`);
};

test('F1 boutons fixes : cliquer chaque bouton de la barre « Filtrer » puis 2 onglets ne change ni la position x ni la largeur d\'AUCUN bouton (à 0,5 px près)', async ({ page }) => {
  await ouvrir(page);
  const depart = await releve(page);
  expect(Object.keys(depart.filtres)).toEqual(['tout', 'en_retard', 'sans_date', 'urgent', 'a_payer', 'a_recevoir', 'cotisations', 'tva']);
  await capturer(page, 'F1-barre-tout-1440-sombre', '[data-role="barre-filtrer"]');
  for (const id of ['en_retard', 'sans_date', 'urgent', 'a_payer', 'a_recevoir', 'cotisations', 'tva', 'tout']) {
    await page.locator(`button.tresorerie-filtre[data-bouton="${id}"]`).click();
    await expect(page.locator(`button.tresorerie-filtre[data-bouton="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    await attendreCalme(page, 250);
    memesBoutons(depart, await releve(page), `le clic sur « ${id} »`);
    if (id === 'a_payer') await capturer(page, 'F1-barre-a-payer-1440-sombre', '[data-role="barre-filtrer"]');
  }
  // Le libellé ne change jamais de mot : le même texte, choisi ou non.
  const textes = await page.locator('button.tresorerie-filtre .tresorerie-mot-fixe').allInnerTexts();
  await page.locator('button.tresorerie-filtre[data-bouton="a_payer"]').click();
  expect(await page.locator('button.tresorerie-filtre .tresorerie-mot-fixe').allInnerTexts()).toEqual(textes);
  await page.locator('button.tresorerie-filtre[data-bouton="tout"]').click();
  for (const mois of ['2026-11', '2026-10']) {
    await page.locator(`button.tresorerie-onglet[data-mois="${mois}"]`).click();
    await expect(page.locator(`button.tresorerie-onglet[data-mois="${mois}"]`)).toHaveAttribute('aria-selected', 'true');
    await attendreCalme(page, 250);
    memesBoutons(depart, await releve(page), `le clic sur l'onglet ${mois}`);
    await capturer(page, `F1-onglets-${mois}-1440-sombre`, '[data-role="onglets-barre"]');
  }
});

for (const [largeur, hauteur] of [[1440, 900], [1280, 800]]) {
  test(`F2 fenêtre fixe ${largeur} × ${hauteur} : sur Tout, En retard, Sans date et un mois vide, la feuille, les onglets et la barre d'état gardent leur place et leur hauteur ; la page ne défile pas`, async ({ page }) => {
    await ouvrir(page, { largeur, hauteur });
    const depart = await releve(page);
    expect(depart.pageDefile, 'la page ne défile pas : seule la feuille défile').toBe(false);
    expect(depart.titre.h, 'la ligne du titre de la vue est réservée sur « Tout »').toBeGreaterThan(10);
    const memePlace = (apres, geste) => {
      for (const cle of ['zone', 'ongletsBarre', 'etat', 'titre']) proche({ y: depart[cle].y, h: depart[cle].h }, { y: apres[cle].y, h: apres[cle].h }, `${cle} après ${geste}`);
      memesBoutons(depart, apres, geste, { onglets: false });
      expect(apres.pageDefile, `la page ne défile pas après ${geste}`).toBe(false);
    };
    if (largeur === 1440) await capturer(page, 'F2-tout-1440x900-sombre');
    for (const id of ['en_retard', 'sans_date', 'tout']) {
      await page.locator(`button.tresorerie-filtre[data-bouton="${id}"]`).click();
      await expect(page.locator(`button.tresorerie-filtre[data-bouton="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
      await attendreCalme(page, 250);
      memePlace(await releve(page), `« ${id} »`);
      if (largeur === 1440 && id === 'sans_date') await capturer(page, 'F2-sans-date-1440x900-sombre');
    }
    // Un mois sans aucune facture : pas de tableau, « Aucune facture ce mois-ci. » centré dans la même place.
    await page.locator('button.tresorerie-onglet[data-mois="2026-03"]').click();
    await expect(page.locator('[data-etat="vide"]')).toBeVisible();
    await attendreCalme(page, 250);
    memePlace(await releve(page), 'le mois vide');
    const centre = await page.evaluate(() => {
      const z = document.querySelector('[data-role="zone-feuille"]').getBoundingClientRect();
      const p = document.querySelector('[data-etat="vide"] p').getBoundingClientRect();
      return { zone: z.y + z.height / 2, texte: p.y + p.height / 2 };
    });
    expect(Math.abs(centre.zone - centre.texte), '« Rien ici » centré dans la place vide').toBeLessThanOrEqual(2);
    if (largeur === 1440) await capturer(page, 'F2-mois-vide-1440x900-sombre');
  });
}

test('F2 « En retard (0) » : la vue vide garde la même place ; « Rien ici » centré sous les titres', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_SANS_RETARD() });
  const depart = await releve(page);
  await expect(page.locator('button.tresorerie-filtre[data-bouton="en_retard"]')).toContainText('En retard (0)');
  await page.locator('button.tresorerie-filtre[data-bouton="en_retard"]').click();
  await expect(page.locator('[data-etat="vide"]')).toBeVisible();
  await attendreCalme(page, 250);
  const apres = await releve(page);
  for (const cle of ['zone', 'ongletsBarre', 'etat', 'titre']) proche({ y: depart[cle].y, h: depart[cle].h }, { y: apres[cle].y, h: apres[cle].h }, cle);
  memesBoutons(depart, apres, '« En retard (0) »', { onglets: false });
  expect(apres.pageDefile).toBe(false);
  await capturer(page, 'F2-en-retard-0-1440x900-sombre');
});

test('F3 filtre « RÉGLÉ PAR » : la fenêtre se ferme dès « OK » (VIR gardé), reste fermée après un changement d\'onglet ou de bouton, se ferme sur Échap et sur un clic ailleurs', async ({ page }) => {
  await ouvrir(page);
  const liste = page.locator('[data-role="fenetre-colonne"]');
  const pastille = page.locator('[data-role="barre-filtrer"] [data-role="pastille-par"]');
  const hauteurBarre = async () => (await page.locator('[data-role="barre-filtrer"]').boundingBox()).height;
  const barreAvant = await hauteurBarre();
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  await expect(pastille).toHaveText(/Réglé par : VIR/);
  expect(Math.abs((await hauteurBarre()) - barreAvant), 'à 1440 px, l\'étiquette tient au bout de la même ligne que les boutons').toBeLessThanOrEqual(TOLERANCE);
  await capturer(page, 'F3-filtre-vir-liste-fermee-1440-sombre');
  // Un autre bouton, un autre onglet : la liste ne se rouvre pas, l'étiquette reste.
  await page.locator('button.tresorerie-filtre[data-bouton="a_payer"]').click();
  await expect(liste).toHaveCount(0);
  await page.locator('button.tresorerie-onglet[data-mois="2026-11"]').click();
  await expect(page.locator('button.tresorerie-onglet[data-mois="2026-11"]')).toHaveAttribute('aria-selected', 'true');
  await attendreCalme(page, 250);
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  // Échap ferme la liste (même quand la liste à cases est déroulée).
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(liste).toHaveCount(0);
  // Un clic ailleurs la ferme aussi, sans rien changer d'autre.
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.locator('.tresorerie-titre').click();
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  // L'étiquette retire le filtre.
  await pastille.click();
  await expect(pastille).toHaveCount(0);
});

test('F4 dessin validé des boutons de filtre : de vrais boutons de même largeur sur UNE ligne à 1440 px, ≈ 48 px de haut, libellé en 14 px ; le choisi jaune et enfoncé avec ✓ ; plus de titre « Filtrer » (sombre et clair)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('.tresorerie-barre-filtrer-titre')).toHaveCount(0);
  await expect(page.locator('[data-role="barre-filtrer"]')).not.toContainText('Filtrer');
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.locator('button.tresorerie-filtre[data-bouton="tout"]').click();
    const m = await page.evaluate(() => {
      const bs = [...document.querySelectorAll('button.tresorerie-filtre')];
      const t = document.createElement('i'); t.style.color = 'var(--accent)'; t.style.backgroundColor = 'var(--panneau)'; document.body.append(t);
      const accent = getComputedStyle(t).color; const panneau = getComputedStyle(t).backgroundColor; t.remove();
      const actif = document.querySelector('button.tresorerie-filtre.actif');
      const autre = document.querySelector('button.tresorerie-filtre:not(.actif)');
      return {
        largeurs: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().width))).size, hauts: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size,
        hauteur: bs[0].getBoundingClientRect().height, police: getComputedStyle(bs[0].querySelector('.tresorerie-filtre-libelle')).fontSize,
        fondActif: getComputedStyle(actif).backgroundColor, ombreActif: getComputedStyle(actif).boxShadow, coche: actif.querySelectorAll('[data-role="coche"]').length,
        fondAutre: getComputedStyle(autre).backgroundColor, bordAutre: getComputedStyle(autre).borderTopWidth, ombreAutre: getComputedStyle(autre).boxShadow, accent, panneau,
      };
    });
    expect(m.largeurs, 'même largeur pour tous').toBe(1);
    expect(m.hauts, 'une seule ligne à 1440 px').toBe(1);
    expect(m.hauteur).toBeGreaterThanOrEqual(46);
    expect(m.hauteur).toBeLessThanOrEqual(54);
    expect(m.police).toBe('14px');
    expect(m.fondActif, 'le choisi est jaune (accent)').toBe(m.accent);
    expect(m.ombreActif).toContain('inset');
    expect(m.coche).toBe(1);
    expect(m.fondAutre, 'fond « panneau » du thème (blanc en clair)').toBe(m.panneau);
    expect(m.bordAutre).toBe('1px');
    expect(m.ombreAutre).not.toBe('none');
    await capturer(page, `F4-barre-tout-1440-${theme}`, '[data-role="barre-filtrer"]');
    await page.locator('button.tresorerie-filtre[data-bouton="a_payer"]').click();
    await capturer(page, `F4-barre-a-payer-1440-${theme}`, '[data-role="barre-filtrer"]');
  }
});

/** Ouvre le menu latéral (élargi) s'il est replié : le cas le plus étroit d'un ordinateur. */
async function menuOuvert(page) {
  if ((await page.locator('.coquille').getAttribute('data-menu')) !== 'elargi') await page.locator('[data-role="bascule-menu"]').first().click();
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'elargi');
  await attendreCalme(page, 250);
}
/** Les boutons sur une ligne ? Les tops de chaque bouton, la hauteur de la barre. */
const ligneDesBoutons = (page) => page.evaluate(() => ({
  hauts: new Set([...document.querySelectorAll('button.tresorerie-filtre')].map((b) => Math.round(b.getBoundingClientRect().top))).size,
  barre: document.querySelector('[data-role="barre-filtrer"]').getBoundingClientRect().height,
}));

test('F5 relecture du 16/12 : les 8 boutons sur UNE ligne à 1280 px menu ouvert ; le NOMBRE reste lisible quand « En retard (13) » est choisi ; l\'étiquette « Réglé par » longue se coupe sans ajouter de ligne (clair)', async ({ page }) => {
  // 13 retards inventés : « En retard (13) », le libellé le plus long (⚠ + mot + nombre à 2 chiffres).
  const retards = Array.from({ length: 12 }, (_, i) => ligne({ nom: `Société R${i}`, numero: `FR-${i}`, date_echeance: `2026-11-${String(10 + i).padStart(2, '0')}`, date_saisie: `2026-11-${String(10 + i).padStart(2, '0')}` }));
  await ouvrir(page, { largeur: 1280, hauteur: 800, lignes: [...JEU(), ...retards] });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await page.emulateMedia({ colorScheme: 'light' });
  await menuOuvert(page);
  const depart = await ligneDesBoutons(page);
  expect(depart.hauts, 'une seule ligne à 1280 px, menu ouvert').toBe(1);
  await capturer(page, 'H1-barre-1280-menu-ouvert-clair', '[data-role="barre-filtrer"]');
  const avant = await releve(page);
  // Le bouton au libellé le plus long, choisi : le nombre se lit en entier (le mot peut se couper avec « … », jamais le nombre).
  const retard = page.locator('button.tresorerie-filtre[data-bouton="en_retard"]');
  await expect(retard).toContainText('En retard (13)');
  await retard.click();
  await expect(retard).toHaveAttribute('aria-pressed', 'true');
  await attendreCalme(page, 250);
  memesBoutons(avant, await releve(page), 'le choix de « En retard (13) »', { onglets: false });
  const n = await retard.evaluate((b) => {
    const nb = b.querySelector('[data-role="nombre"]'); const rb = b.getBoundingClientRect(); const rn = nb.getBoundingClientRect(); const cs = getComputedStyle(b);
    return { texte: nb.textContent.trim(), coupe: nb.scrollWidth > nb.clientWidth + 0.5, droite: rn.right, limite: rb.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) + 0.5, coche: b.querySelectorAll('[data-role="coche"]').length };
  });
  expect(n.texte).toBe('(13)');
  expect(n.coupe, 'le nombre n\'est pas coupé').toBe(false);
  expect(n.droite, 'le nombre est entièrement dans la case').toBeLessThanOrEqual(n.limite);
  expect(n.coche).toBe(1);
  await capturer(page, 'H2-en-retard-13-choisi-1280-menu-ouvert-clair', '[data-role="barre-filtrer"]');
  // L'étiquette « Réglé par : … ✕ » avec TOUS les moyens : elle se coupe avec « … », le texte complet au survol, la barre garde sa hauteur (aucune ligne de plus).
  await page.locator('button.tresorerie-filtre[data-bouton="tout"]').click();
  // A14 : la fenêtre commune (toutes les valeurs cochées au départ) ; on garde VIR, PREL et CB, puis « OK ». Tout cocher = aucun filtre.
  const MOTS = ['VIR', 'PREL', 'CB'];
  const fenetre = page.locator('[data-role="fenetre-colonne"]');
  await page.locator('[data-role="entonnoir"]').click();
  await expect(fenetre).toBeVisible();
  await fenetre.locator('[data-role="tout-selectionner"]').uncheck();
  for (const mot of MOTS) await fenetre.locator('label', { hasText: new RegExp(`^${mot} \\(`) }).locator('input').check();
  await fenetre.locator('[data-role="ok-filtre-colonne"]').click();
  await expect(fenetre).toHaveCount(0);
  await attendreCalme(page, 250);
  const apres = await ligneDesBoutons(page);
  expect(apres.hauts).toBe(1);
  expect(Math.abs(apres.barre - depart.barre), 'l\'étiquette n\'ajoute aucune ligne à la barre').toBeLessThanOrEqual(TOLERANCE);
  // Pas la place au bout de la rangée : l'étiquette se coupe avec « … » (texte complet au survol), ou, plus étroite encore, elle passe dans « 1 filtre ▾ » (A14) ; jamais une ligne de plus.
  const groupes = page.locator('[data-role="filtres-groupes"]');
  if (await groupes.count()) await groupes.click();
  const pastille = page.locator('[data-role="barre-filtrer"] [data-role="pastille-par"]');
  await expect(pastille).toBeVisible();
  const p = await pastille.evaluate((b) => { const t = b.querySelector('.tresorerie-pastille-texte'); return { titre: b.title, ellipse: getComputedStyle(t).textOverflow }; });
  expect(p.ellipse).toBe('ellipsis');
  expect(p.titre.startsWith('Réglé par : '), p.titre).toBe(true);
  for (const mot of MOTS) expect(p.titre, 'texte complet au survol').toContain(mot);
  await capturer(page, 'H3-etiquette-longue-1280-menu-ouvert-clair', '[data-role="barre-filtrer"]');
  // 1440 px, menu ouvert : même ligne, l'étiquette a plus de place.
  await pastille.click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await attendreCalme(page, 250);
  expect((await ligneDesBoutons(page)).hauts).toBe(1);
  await capturer(page, 'H1-barre-1440-menu-ouvert-clair', '[data-role="barre-filtrer"]');
});
