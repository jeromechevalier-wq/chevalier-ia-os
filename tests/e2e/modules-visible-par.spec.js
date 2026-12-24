// « Visible par : Personne / Moi seul / Tout le monde » (D11, 17/12/2026 ; trois cases le même jour) : Réglages › Modules actifs, vue CATALOGUE du titulaire dans la maison d'un client ; interrupteur à gauche,
// colonne « Visible par », lecture seule. La valeur vient du champ existant `modules_jerome_seul` de reglages_maison/ecran (aucun nouveau champ ; le retrait du menu, de l'accueil et
// des adresses pour un compte non titulaire est déjà verrouillé par tests/e2e/modules-jerome-seul.spec.js, MJ1 à MJ5). Un test par critère (le nom commence par son numéro).
// Comptes des parcours (outils.js) : JEROME = titulaire (comptes_jerome_seul) ; CHARLES = un autre compte de la maison. Format ordinateur seulement. Données inventées.
// Captures dans tests/e2e/captures/modules-visible-par/ (jamais commitées). Logique sans navigateur : tests/modules-visible-par.test.js.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/modules-visible-par/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
// Courrier et Achats allumés pour tout le monde, Trésorerie allumée pour le titulaire seul (« Moi seul »), le CRM éteint.
const AIDE = 'Visible par : « Personne » retire le module du menu de tout le monde, toi compris (il continue de tourner) ; « Moi seul » le garde dans ton menu seulement ; « Tout le monde » : tous les comptes le voient. Ces réglages se changent par l’administrateur.';
const MAISON = { modules: ['courrier', 'tresorerie', ...ACHATS], modules_jerome_seul: ['tresorerie'] };
const semer = (champs) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, ...champs } });
const ligne = (page, id) => page.locator(`.reglages-module-ligne[data-module="${id}"]`);
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);

async function capturer(page, nom, { menu = false } = {}) {
  const v = page.viewportSize();
  const bord = menu ? 0 : Math.round(await page.locator('.menu').first().evaluate((el) => el.getBoundingClientRect().right).catch(() => 0));
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: bord, y: 0, width: Math.min(900, v.width - bord), height: v.height } });
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1180, height: 900 }); });

async function ouvrirCatalogue(page, maison = MAISON) {
  await semer(maison);
  await poserFauxCourrier(page);
  await connecter(page, JEROME, { attendreAccueil: false, route: 'reglages/modules' });
  await expect(page.locator('[data-reglages="espace:modules"]')).toBeVisible();
  await expect(page.locator('[data-role="modules-catalogue"]')).toBeVisible();
}

test('VP1 catalogue du titulaire : en-têtes « Allumé | Module | Visible par », interrupteur à gauche en lecture seule, choix « Personne » / « Moi seul » / « Tout le monde »', async ({ page }) => {
  await ouvrirCatalogue(page);
  await expect(page.locator('[data-role="modules-visible-par-aide"]')).toHaveText(AIDE);
  await expect(page.locator('.reglages-modules-entetes > span')).toHaveText(['Allumé', 'Module', 'Visible par']);
  // Interrupteur : le PREMIER élément de la ligne, désactivé, avec son libellé accessible, et le mot écrit à côté.
  for (const [id, allume] of [['courrier', true], ['tresorerie', true], ['achats', true], ['crm', false]]) {
    const l = ligne(page, id);
    const inter = l.locator('[data-interrupteur]');
    await expect(inter).toHaveAttribute('role', 'switch');
    await expect(inter).toBeDisabled();
    await expect(inter).toHaveAttribute('aria-checked', String(allume));
    await expect(inter).toHaveAttribute('aria-label', new RegExp(`: ${allume ? 'allumé' : 'éteint'}$`));
    expect(await l.evaluate((el) => el.firstElementChild.contains(el.querySelector('[data-interrupteur]')))).toBe(true);
    await expect(l.locator('.reglages-module-allume .badge')).toHaveText(allume ? 'Allumé' : 'Éteint');
    await expect(l).toHaveAttribute('data-etat', allume ? 'allume' : 'eteint');
  }
  // Visible par : Trésorerie « Moi seul », Courrier et Achats « Tout le monde » ; la case active est mise en valeur (et cochée).
  const visible = (id) => ligne(page, id).locator('[data-role="visible-par"]');
  await expect(visible('tresorerie')).toHaveAttribute('data-valeur', 'moi');
  await expect(visible('tresorerie').locator('.bascule-vue.actif')).toHaveText('Moi seul');
  await expect(visible('courrier')).toHaveAttribute('data-valeur', 'tous');
  await expect(visible('courrier').locator('.bascule-vue.actif')).toHaveText('Tout le monde');
  await expect(visible('achats')).toHaveAttribute('data-valeur', 'tous');
  await expect(visible('courrier').locator('[role="img"]')).toHaveAttribute('aria-label', 'Visible par : tout le monde');
  await expect(visible('courrier').locator('.bascule-vue')).toHaveText(['Personne', 'Moi seul', 'Tout le monde']);
  // Lecture seule : aucun bouton ni case dans la colonne « Visible par ».
  await expect(page.locator('[data-role="visible-par"] button, [data-role="visible-par"] input')).toHaveCount(0);
  await expect(page.locator('#reglages-modules button:not([data-interrupteur]), #reglages-modules input')).toHaveCount(0);
});

test('VP2 ligne éteinte : grisée entière, son « Visible par » ne compte pas (montré grisé, dit « sans effet »)', async ({ page }) => {
  await ouvrirCatalogue(page);
  const crm = ligne(page, 'crm');
  await expect(crm).toHaveClass(/reglages-module-eteint/);
  expect(Number(await crm.locator('.reglages-module-nom').evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1);
  expect(Number(await ligne(page, 'courrier').locator('.reglages-module-nom').evaluate((el) => getComputedStyle(el).opacity))).toBe(1);
  await expect(crm.locator('[data-role="visible-par"]')).toHaveAttribute('data-compte', 'non');
  await expect(crm.locator('[data-role="visible-par"] [role="img"]')).toHaveAttribute('aria-label', /sans effet : module éteint$/);
  await expect(ligne(page, 'courrier').locator('[data-role="visible-par"]')).toHaveAttribute('data-compte', 'oui');
});

for (const theme of ['clair', 'sombre']) {
  test(`VP3 lisible en ${theme} : mots écrits, texte distinct du fond, capture du catalogue (Tout le monde, Moi seul, éteint)`, async ({ page }) => {
    await ouvrirCatalogue(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    for (const id of ['tresorerie', 'courrier']) {
      const actif = ligne(page, id).locator('.bascule-vue.actif');
      const [texte, fond] = await actif.evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
      expect(texte).not.toBe(fond);
      await expect(actif.locator('svg')).toHaveCount(1); // la coche accompagne la couleur
    }
    await page.locator('#reglages-modules').screenshot({ path: `${DOSSIER}VP3-catalogue-${theme}.png`, animations: 'disabled' }); // la section entière : les trois colonnes
  });
}

test('VP4 compte NON titulaire : le module « Moi seul » n’est ni dans le menu ni dans sa liste « Modules actifs » ; pas de colonne « Visible par »', async ({ page }) => {
  await semer({ ...MAISON, comptes_tresorerie: [CHARLES] }); // même s'il a le droit de la Trésorerie, « Moi seul » la lui retire
  await poserFauxCourrier(page);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page).toHaveURL(/#\/courrier\/liste$/); // l'accueil n'est jamais un module « Moi seul »
  await expect(page.locator('.menu .menu-entree[data-chemin^="courrier"]')).toHaveCount(1);
  await expect(page.locator('.menu .menu-entree[data-chemin^="tresorerie"]')).toHaveCount(0);
  const elargir = page.getByRole('button', { name: 'Afficher le menu' });
  if (await elargir.count()) await elargir.click(); // menu replié par défaut à cette largeur : on l'élargit pour que les noms se lisent sur la capture
  await expect(page.locator('.menu .menu-entree', { hasText: 'Trésorerie' })).toHaveCount(0);
  await capturer(page, 'VP4-menu-non-titulaire', { menu: true });
  await aller(page, 'reglages/modules');
  await expect(page.locator('[data-reglages="espace:modules"]')).toBeVisible();
  await expect(ligne(page, 'courrier')).toHaveCount(1);
  await expect(ligne(page, 'tresorerie')).toHaveCount(0);
  await expect(page.locator('[data-role="visible-par"], .reglages-modules-entetes, [data-role="modules-visible-par-aide"]')).toHaveCount(0);
  // Adresse tapée à la main : jamais l'écran du module (bloc « Page introuvable » avec « Retour à l’accueil », comme MJ3).
  await aller(page, 'tresorerie/tableau');
  await expect(page.locator('[data-role="page-introuvable"]')).toBeVisible();
});

test('VP5 titulaire : le module « Moi seul » reste dans son menu, comme avant', async ({ page }) => {
  await semer(MAISON);
  await poserFauxCourrier(page);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('.menu .menu-entree[data-chemin^="tresorerie"]')).not.toHaveCount(0);
});

// VP6 (trois cases) : Courrier caché (`modules_masques` : « Personne »), Trésorerie réservée (« Moi seul »), Achats normal (« Tout le monde »). Le module caché reste listé
// dans le catalogue du titulaire, allumé, mais il est hors de son menu.
const MAISON_VP6 = { ...MAISON, modules_masques: ['courrier'] };

for (const theme of ['clair', 'sombre']) {
  test(`VP6 trois cases en ${theme} : un module caché (« Personne »), un réservé (« Moi seul »), un normal (« Tout le monde »)`, async ({ page }) => {
    await ouvrirCatalogue(page, MAISON_VP6);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('[data-role="modules-visible-par-aide"]')).toHaveText(AIDE);
    const visible = (id) => ligne(page, id).locator('[data-role="visible-par"]');
    // le module caché reste listé, allumé
    await expect(ligne(page, 'courrier')).toHaveCount(1);
    await expect(ligne(page, 'courrier')).toHaveAttribute('data-etat', 'allume');
    for (const [id, valeur, mot] of [['courrier', 'personne', 'Personne'], ['tresorerie', 'moi', 'Moi seul'], ['achats', 'tous', 'Tout le monde']]) {
      await expect(visible(id)).toHaveAttribute('data-valeur', valeur);
      await expect(visible(id).locator('.bascule-vue')).toHaveText(['Personne', 'Moi seul', 'Tout le monde']);
      await expect(visible(id).locator('.bascule-vue.actif')).toHaveCount(1);
      await expect(visible(id).locator('.bascule-vue.actif')).toHaveText(mot);
      const actif = visible(id).locator('.bascule-vue.actif');
      await expect(actif.locator('svg')).toHaveCount(1); // la coche accompagne la couleur
      const [texte, fond] = await actif.evaluate((e) => { const st = getComputedStyle(e); return [st.color, st.backgroundColor]; });
      expect(texte).not.toBe(fond);
    }
    await expect(visible('courrier').locator('[role="img"]')).toHaveAttribute('aria-label', 'Visible par : personne');
    // lecture seule
    await expect(page.locator('[data-role="visible-par"] button, [data-role="visible-par"] input')).toHaveCount(0);
    // le module caché n'est pas dans le menu du titulaire ; le module réservé, si
    await expect(page.locator('.menu .menu-entree[data-chemin^="courrier"]')).toHaveCount(0);
    await expect(page.locator('.menu .menu-entree[data-chemin^="tresorerie"]')).not.toHaveCount(0);
    await page.locator('#reglages-modules').screenshot({ path: `${DOSSIER}VP6-trois-cases-${theme}.png`, animations: 'disabled' });
  });
}
