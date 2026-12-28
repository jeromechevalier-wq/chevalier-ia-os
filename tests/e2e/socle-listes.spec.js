// Socle commun des listes, des menus au clavier et des fenêtres : défauts trouvés le 27/12/2026. Chaque test reproduit un défaut réel.
import { test, expect, connecter, allerA, allerAuxReglagesCrm, creerAffaire, ecrireDocument, lireDocument } from './outils.js';

const dialogue = (page) => page.getByRole('dialog');
const choix = (page) => page.locator('[data-action="filtres-enregistres"]');
const menu = (page) => page.locator('.menu-pop');
const items = async () => ((await lireDocument('crm_parametres/filtres'))?.items ?? []);
const CHAUDES = { id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 };
const FROIDES = { id: 'froides_2', nom: 'Froides', liste: 'affaires', criteres: { priorites: ['froid'] }, ordre: 2 };

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

async function ouvrirAffaires(page, filtres = [CHAUDES]) {
  await creerAffaire('a1', { titre: 'Toiture chaude', etape: 'rdv_fixe', priorite: 'chaud' });
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: filtres });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('menuitem', { name: filtres[0].nom, exact: true })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await page.keyboard.press('Escape');
}

test('SL-1 Entrée dans une fenêtre qui demande un nom la ferme pour de bon (elle ne se rouvre pas)', async ({ page }) => {
  await connecter(page);
  await page.evaluate(async () => {
    const ui = await import('/js/os/ui.js');
    window.__essai = 0;
    const bouton = ui.h('button', { type: 'button', id: 'essai', onclick: () => { window.__essai += 1; ui.demanderTexte('Essai', { libelle: 'Nom' }); } }, 'Essai');
    document.body.prepend(bouton);
  });
  await page.locator('#essai').focus();
  await page.keyboard.press('Enter');
  await dialogue(page).getByLabel('Nom').fill('abc');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__essai)).toBe(1);
  await expect(dialogue(page)).toHaveCount(0);
});

test('SL-2 après un second clic sur le bouton d’un menu puis un choix au clavier, la touche Tab marche encore', async ({ page }) => {
  await ouvrirAffaires(page);
  await choix(page).click();
  await choix(page).click();
  await expect(menu(page)).toHaveCount(1);
  await menu(page).getByRole('menuitem', { name: 'Chaudes', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toHaveCount(0);
  await expect(choix(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choix(page)).not.toBeFocused();
});

test('SL-3 « Annuler » après la suppression d’un filtre remet ce filtre sans effacer un filtre ajouté entre-temps', async ({ page }) => {
  await ouvrirAffaires(page, [CHAUDES, FROIDES]);
  await choix(page).click();
  await menu(page).getByRole('button', { name: 'Options du filtre Chaudes' }).click();
  await menu(page).getByRole('menuitem', { name: 'Supprimer' }).click();
  await dialogue(page).getByRole('button', { name: 'Supprimer le filtre' }).click();
  await expect.poll(async () => (await items()).map((f) => f.nom)).toEqual(['Froides']);
  // Un autre filtre arrive pendant les 8 secondes (autre onglet, ou autre personne de l'espace).
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [FROIDES, { ...CHAUDES, id: 'neuf_3', nom: 'Neuf', ordre: 3 }] });
  await choix(page).click();
  await expect(menu(page).getByRole('menuitem', { name: 'Neuf', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('[data-action="toast-action"]').click();
  await expect.poll(async () => (await items()).map((f) => f.nom)).toEqual(['Chaudes', 'Froides', 'Neuf']);
});

test('SL-4 même chose depuis les Réglages : « Annuler » n’efface pas un filtre ajouté entre-temps', async ({ page }) => {
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [CHAUDES, FROIDES] });
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await page.locator('[data-action="supprimer-filtre"]').first().click();
  await dialogue(page).getByRole('button', { name: 'Supprimer le filtre' }).click();
  await expect.poll(async () => (await items()).map((f) => f.nom)).toEqual(['Froides']);
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [FROIDES, { ...CHAUDES, id: 'neuf_3', nom: 'Neuf', ordre: 3 }] });
  await expect(page.getByText('Neuf', { exact: false }).first()).toBeVisible();
  await page.locator('[data-action="toast-action"]').click();
  await expect.poll(async () => (await items()).map((f) => f.nom)).toEqual(['Chaudes', 'Froides', 'Neuf']);
});

test('SL-5 Échap sur un ⓘ dont la bulle est fermée ferme la fenêtre', async ({ page }) => {
  await connecter(page);
  await page.evaluate(async () => {
    const ui = await import('/js/os/ui.js');
    ui.dialogue({ titre: 'Essai', contenu: ui.iconeInfo('Une explication', 'essai') });
  });
  const info = dialogue(page).locator('.bouton-info');
  await info.focus();
  await expect(info).toHaveClass(/ouvert/);
  await page.keyboard.press('Escape'); // referme d'abord la bulle
  await expect(info).not.toHaveClass(/ouvert/);
  await expect(dialogue(page)).toHaveCount(1);
  await page.keyboard.press('Escape'); // puis la fenêtre
  await expect(dialogue(page)).toHaveCount(0);
});

// Même défaut sur les autres listes des Réglages : « Annuler » réécrivait la liste d'avant le retrait.
async function retirerPuisAjouter(page, { bouton, confirmation, champ, ajouter, lire, restant, attendu }) {
  await page.getByRole('button', { name: bouton, exact: true }).click();
  await dialogue(page).getByRole('button', { name: confirmation, exact: true }).click();
  await expect.poll(lire).toEqual(restant);
  await page.getByPlaceholder(champ).fill('Neuf');
  await page.getByPlaceholder(champ).press('Enter');
  await expect.poll(lire).toEqual([...restant, 'Neuf']);
  await page.locator('[data-action="toast-action"]').click();
  await expect.poll(lire).toEqual(attendu);
}

test('SL-7 « Annuler » après le retrait d’une source garde celle ajoutée entre-temps', async ({ page }) => {
  await ecrireDocument('crm_parametres/listes', { secteurs: [], sources: ['Alpha', 'Beta'] });
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await retirerPuisAjouter(page, { bouton: 'Retirer Alpha', confirmation: 'Retirer', champ: 'Nouvelle source',
    lire: async () => (await lireDocument('crm_parametres/listes'))?.sources, restant: ['Beta'], attendu: ['Alpha', 'Beta', 'Neuf'] });
});

test('SL-8 « Annuler » après le retrait d’une étiquette garde celle ajoutée entre-temps', async ({ page }) => {
  await ecrireDocument('crm_parametres/etiquettes', { items: [{ id: 'e1', nom: 'Alpha', couleur: '#b98ee0', ordre: 1 }, { id: 'e2', nom: 'Beta', couleur: '#b98ee0', ordre: 2 }] });
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await retirerPuisAjouter(page, { bouton: 'Retirer Alpha', confirmation: 'Retirer', champ: 'Nouvelle étiquette',
    lire: async () => (await lireDocument('crm_parametres/etiquettes'))?.items.map((e) => e.nom), restant: ['Beta'], attendu: ['Alpha', 'Beta', 'Neuf'] });
});

test('SL-9 « Annuler » après la suppression d’un modèle d’affaire garde celui ajouté entre-temps', async ({ page }) => {
  const modele = (id, nom, ordre) => ({ id, nom, ordre, actif: true, activites: [] });
  const noms = async () => (await lireDocument('crm_parametres/modeles_affaire'))?.items.map((m) => m.nom);
  await ecrireDocument('crm_parametres/modeles_affaire', { items: [modele('m1', 'Alpha', 1), modele('m2', 'Beta', 2)] });
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await page.locator('[data-modele-affaire="m1"] [data-action="supprimer-modele-affaire"]').click();
  await dialogue(page).getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect.poll(noms).toEqual(['Beta']);
  await ecrireDocument('crm_parametres/modeles_affaire', { items: [modele('m2', 'Beta', 1), modele('m3', 'Neuf', 2)] });
  await expect(page.locator('[data-modele-affaire="m3"]')).toHaveCount(1);
  await page.locator('[data-action="toast-action"]').click();
  await expect.poll(noms).toEqual(['Alpha', 'Beta', 'Neuf']);
});

test('SL-10 « Annuler » après le retrait d’un sous-dossier garde celui ajouté entre-temps', async ({ page }) => {
  await connecter(page);
  await expect.poll(async () => (await lireDocument('crm_parametres/reglages')) !== null).toBe(true);
  await ecrireDocument('crm_parametres/reglages', { ...(await lireDocument('crm_parametres/reglages')), boutonsDepot: true, sousDossiersDrive: ['Alpha', 'Beta'] });
  await allerAuxReglagesCrm(page);
  await retirerPuisAjouter(page, { bouton: 'Retirer Alpha', confirmation: 'Retirer', champ: 'Nouveau sous-dossier (ex. Contrat, Livrables)',
    lire: async () => (await lireDocument('crm_parametres/reglages'))?.sousDossiersDrive, restant: ['Beta'], attendu: ['Alpha', 'Beta', 'Neuf'] });
});
