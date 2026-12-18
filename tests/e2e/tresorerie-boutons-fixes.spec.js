// Trésorerie : boutons, onglets et fenêtre FIXES (16/12/2026, demandes de l'utilisateur après la PR 1197 du look « façon Excel ») :
//   PR C (16/12/2026) : la rangée des 8 boutons « Filtrer » est remplacée par la barre commune des listes (titre « <vue> ▾ », recherche, « Filtres », « ⬇ <fichier> », « + Ajouter ▾ ») :
//   les mêmes exigences portent désormais sur cette barre et sur les vues choisies dans la liste « <vue> ▾ ».
//   F1 « les cases ne s'élargissent jamais » : choisir une vue ou un onglet de mois ne change ni la largeur ni la place d'aucun bouton de la barre ni d'aucun onglet ;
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

/** Position x et largeur de chaque bouton de la barre (titre, Filtres, fichier, Ajouter) et de chaque onglet ; place et hauteur de la feuille, des onglets et de la barre d'état ; la page défile-t-elle ? */
const releve = (page) => page.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, l: b.width, h: b.height }; };
  const un = (sel) => { const el = document.querySelector(sel); return el ? r(el) : null; };
  const d = document.scrollingElement;
  const barre = { filtres: '[data-action="filtres"]', excel: '[data-role="excel"]', ajouter: '[data-role="ajouter"]', recherche: '.page-tresorerie .champ-avec-icone' };
  return {
    filtres: Object.fromEntries(Object.entries(barre).map(([k, sel]) => [k, un(sel)]).filter(([, v]) => v)),
    onglets: Object.fromEntries([...document.querySelectorAll('button.tresorerie-onglet')].map((b) => [b.dataset.mois, r(b)])),
    zone: un('[data-role="zone-feuille"]'), ongletsBarre: un('[data-role="onglets-barre"]'), etat: un('[data-role="barre-etat"]'),
    titre: un('.page-tresorerie .titre-vue'), fenetre: un('[data-role="fenetre"]'),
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
/** Choisit une vue dans la liste « <vue> ▾ » (PR C : elle remplace les 8 boutons). */
async function choisirVue(page, nom) {
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first().click();
  await expect(page.locator('[data-action="ouvrir-vues"]')).toContainText(nom);
}
const VUES_F = ['À payer en retard', 'Sans date', 'À payer en décembre 26', 'À encaisser en décembre 26', 'À encaisser en retard', 'À payer sous 7 jours', 'Lettres de change à 30 jours', 'Tout'];

test('F1 boutons fixes : choisir chaque vue de la liste puis 2 onglets ne change ni la position x ni la largeur d\'AUCUN bouton de la barre (à 0,5 px près)', async ({ page }) => {
  await ouvrir(page);
  const depart = await releve(page);
  expect(Object.keys(depart.filtres)).toEqual(['filtres', 'excel', 'ajouter', 'recherche']);
  await capturer(page, 'F1-barre-tout-1440-sombre', '.page-tresorerie .barre-affaires');
  for (const nom of VUES_F) {
    await choisirVue(page, nom);
    await attendreCalme(page, 250);
    memesBoutons(depart, await releve(page), `le choix de « ${nom} »`, { onglets: false });
  }
  for (const mois of ['2026-11', '2026-10']) {
    await page.locator(`button.tresorerie-onglet[data-mois="${mois}"]`).click();
    await expect(page.locator(`button.tresorerie-onglet[data-mois="${mois}"]`)).toHaveAttribute('aria-selected', 'true');
    await attendreCalme(page, 250);
    memesBoutons(depart, await releve(page), `le clic sur l'onglet ${mois}`);
    await capturer(page, `F1-onglets-${mois}-1440-sombre`, '[data-role="onglets-barre"]');
  }
});

for (const [largeur, hauteur] of [[1440, 900], [1280, 800]]) {
  test(`F2 fenêtre fixe ${largeur} × ${hauteur} : sur Tout, À payer en retard, Sans date et un mois vide, la feuille, les onglets et la barre d'état gardent leur place et leur hauteur ; la page ne défile pas`, async ({ page }) => {
    await ouvrir(page, { largeur, hauteur });
    const depart = await releve(page);
    expect(depart.pageDefile, 'la page ne défile pas : seule la feuille défile').toBe(false);
    expect(depart.titre.h, 'le titre « Tout ▾ » est là').toBeGreaterThan(10);
    const memePlace = (apres, geste) => {
      for (const cle of ['zone', 'ongletsBarre', 'etat', 'titre']) proche({ y: depart[cle].y, h: depart[cle].h }, { y: apres[cle].y, h: apres[cle].h }, `${cle} après ${geste}`);
      memesBoutons(depart, apres, geste, { onglets: false });
      expect(apres.pageDefile, `la page ne défile pas après ${geste}`).toBe(false);
    };
    if (largeur === 1440) await capturer(page, 'F2-tout-1440x900-sombre');
    for (const nom of ['À payer en retard', 'Sans date', 'Tout']) {
      await choisirVue(page, nom);
      await attendreCalme(page, 250);
      memePlace(await releve(page), `« ${nom} »`);
      if (largeur === 1440 && nom === 'Sans date') await capturer(page, 'F2-sans-date-1440x900-sombre');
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

test('F2 « À payer en retard » sans aucun retard : la vue vide garde la même place ; « Rien ici » centré sous les titres', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_SANS_RETARD() });
  const depart = await releve(page);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]')).toHaveCount(0);   // 0 en retard : aucun rond
  await page.keyboard.press('Escape');
  await choisirVue(page, 'À payer en retard');
  await expect(page.locator('[data-etat="vide"]')).toBeVisible();
  await attendreCalme(page, 250);
  const apres = await releve(page);
  for (const cle of ['zone', 'ongletsBarre', 'etat', 'titre']) proche({ y: depart[cle].y, h: depart[cle].h }, { y: apres[cle].y, h: apres[cle].h }, cle);
  memesBoutons(depart, apres, '« À payer en retard » vide', { onglets: false });
  expect(apres.pageDefile).toBe(false);
  await capturer(page, 'F2-en-retard-0-1440x900-sombre');
});

test('F3 filtre « RÉGLÉ PAR » : la fenêtre se ferme dès « OK » (VIR gardé), reste fermée après un changement d\'onglet ou de vue, se ferme sur Échap et sur un clic ailleurs', async ({ page }) => {
  await ouvrir(page);
  const liste = page.locator('[data-role="fenetre-colonne"]');
  const pastille = page.locator('[data-role="zone-pastilles"] [data-role="pastille-par"]');
  const hautFeuille = async () => (await page.locator('[data-role="fenetre"]').boundingBox()).y;
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  await expect(pastille).toHaveText(/Réglé par : VIR/);
  const feuilleAvecPastille = await hautFeuille();
  await capturer(page, 'F3-filtre-vir-liste-fermee-1440-sombre');
  // Une autre vue, un autre onglet : la liste ne se rouvre pas, l'étiquette reste.
  await choisirVue(page, 'À payer en décembre 26');
  await expect(liste).toHaveCount(0);
  await page.locator('button.tresorerie-onglet[data-mois="2026-11"]').click();
  await expect(page.locator('button.tresorerie-onglet[data-mois="2026-11"]')).toHaveAttribute('aria-selected', 'true');
  await attendreCalme(page, 250);
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  expect(Math.abs((await hautFeuille()) - feuilleAvecPastille)).toBeLessThanOrEqual(TOLERANCE);
  // Échap ferme la liste (même quand la liste à cases est déroulée).
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(liste).toHaveCount(0);
  // Un clic ailleurs la ferme aussi, sans rien changer d'autre.
  await page.locator('[data-role="entonnoir"]').click();
  await expect(liste).toBeVisible();
  await page.locator('[data-role="legende"]').click();
  await expect(liste).toHaveCount(0);
  await expect(pastille).toBeVisible();
  // L'étiquette retire le filtre.
  await pastille.click();
  await expect(pastille).toHaveCount(0);
});

test('F4 la barre commune (dessin validé « écran complet ») : plus de rangée de boutons de filtre ni de titre « Filtrer » ; les boutons ont la taille de ceux du reste de l\'application ; un seul jaune (sombre et clair)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('button.tresorerie-filtre, [data-role="barre-filtrer"], .tresorerie-barre-filtrer-titre')).toHaveCount(0);
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const m = await page.evaluate(() => {
      const t = document.createElement('i'); t.style.backgroundColor = 'var(--accent)'; document.body.append(t);
      const accent = getComputedStyle(t).backgroundColor; t.remove();
      const ajouter = document.querySelector('[data-role="ajouter"]');
      const filtres = document.querySelector('[data-action="filtres"]');
      const excel = document.querySelector('[data-role="excel"]');
      return { jaunes: document.querySelectorAll('.page-tresorerie .bouton-principal').length, fond: getComputedStyle(ajouter).backgroundColor, accent,
        hauteurs: [ajouter, filtres, excel].map((b) => Math.round(b.getBoundingClientRect().height)) };
    });
    expect(m.jaunes).toBe(1);
    expect(m.fond, '« + Ajouter ▾ » est jaune (accent)').toBe(m.accent);
    expect(new Set(m.hauteurs).size, 'mêmes hauteurs que les boutons communs').toBe(1);
    await capturer(page, `F4-barre-1440-${theme}`, '.page-tresorerie .page-tete');
  }
});

/** Ouvre le menu latéral (élargi) s'il est replié : le cas le plus étroit d'un ordinateur. */
async function menuOuvert(page) {
  if ((await page.locator('.coquille').getAttribute('data-menu')) !== 'elargi') await page.locator('[data-role="bascule-menu"]').first().click();
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'elargi');
  await attendreCalme(page, 250);
}

test('F5 relecture du 16/12 : à 1280 px menu ouvert, la barre et la barre d\'état tiennent chacune sur UNE ligne ; l\'étiquette « Réglé par » longue se coupe sans ajouter de ligne (clair)', async ({ page }) => {
  const retards = Array.from({ length: 12 }, (_, i) => ligne({ nom: `Société R${i}`, numero: `FR-${i}`, date_echeance: `2026-11-${String(10 + i).padStart(2, '0')}`, date_saisie: `2026-11-${String(10 + i).padStart(2, '0')}` }));
  await ouvrir(page, { largeur: 1280, hauteur: 800, lignes: [...JEU(), ...retards] });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await page.emulateMedia({ colorScheme: 'light' });
  await menuOuvert(page);
  const lignesDe = () => page.evaluate(() => {
    // Une seule ligne = toutes les boîtes se chevauchent en hauteur (le haut le plus bas est au-dessus du bas le plus haut) ; sinon 2.
    const hauts = (sel) => { const r = [...document.querySelectorAll(sel)].map((b) => b.getBoundingClientRect()).filter((b) => b.height > 0); return Math.max(...r.map((b) => b.top)) < Math.min(...r.map((b) => b.bottom)) ? 1 : 2; };
    return { barre: hauts('.page-tresorerie .barre-affaires .barre-filtres-ligne > *'), etat: hauts('[data-role="barre-etat"] .tresorerie-pied > *, [data-role="lien-retirees"], [data-role="copie"]'),
      hauteurEtat: document.querySelector('[data-role="barre-etat"]').getBoundingClientRect().height };
  });
  const depart = await lignesDe();
  expect(depart.barre, 'la recherche et « Filtres » sur une ligne').toBe(1);
  expect(depart.etat, 'la barre d\'état sur une ligne (copie de secours comprise)').toBe(1);
  await capturer(page, 'H1-barre-1280-menu-ouvert-clair', '.page-tresorerie');
  // L'étiquette « Réglé par : … ✕ » avec plusieurs moyens : elle se coupe avec « … », le texte complet au survol, aucune ligne de plus.
  const MOTS = ['VIR', 'PREL', 'CB'];
  const fenetre = page.locator('[data-role="fenetre-colonne"]');
  await page.locator('[data-role="entonnoir"]').click();
  await expect(fenetre).toBeVisible();
  await fenetre.locator('[data-role="tout-selectionner"]').uncheck();
  for (const mot of MOTS) await fenetre.locator('label', { hasText: new RegExp(`^${mot} \\(`) }).locator('input').check();
  await fenetre.locator('[data-role="ok-filtre-colonne"]').click();
  await expect(fenetre).toHaveCount(0);
  await attendreCalme(page, 250);
  const groupes = page.locator('[data-role="filtres-groupes"]');
  if (await groupes.count()) await groupes.click();
  const pastille = page.locator('[data-role="zone-pastilles"] [data-role="pastille-par"]');
  await expect(pastille).toBeVisible();
  const p = await pastille.evaluate((b) => { const t = b.querySelector('.tresorerie-pastille-texte'); return { titre: b.title, ellipse: getComputedStyle(t).textOverflow }; });
  expect(p.ellipse).toBe('ellipsis');
  expect(p.titre.startsWith('Réglé par : '), p.titre).toBe(true);
  for (const mot of MOTS) expect(p.titre, 'texte complet au survol').toContain(mot);
  const apres = await lignesDe();
  expect(apres.etat).toBe(1);
  expect(Math.abs(apres.hauteurEtat - depart.hauteurEtat)).toBeLessThanOrEqual(TOLERANCE);
  await capturer(page, 'H3-etiquette-longue-1280-menu-ouvert-clair', '.page-tresorerie');
});
