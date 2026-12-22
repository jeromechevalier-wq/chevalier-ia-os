// Le nom du fournisseur CHOISI (la fiche) à la place du nom lu sur la facture : liste, filtre, recherche, page de la facture, création de l'agence. Un test par critère, noms inventés.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, FOURNISSEURS, SIREN_PP, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/nom-fournisseur/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const LU = 'Destinataire Fictif';
const FOURNI = 'Point Q Matériaux';
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const champ = (page) => page.locator('[data-champ="fournisseur"]');

async function ouvrir(page, route, options = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, retouches: { a1: { fournisseur: LU, fournisseur_siren: SIREN_PP }, a12: { fournisseur: LU, fournisseur_siren: '600000004' } }, ...options });
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page, undefined, { route });
}

test('1. la liste montre le nom de la fiche ; la recherche trouve aussi par le nom lu', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste/a-examiner');
  await expect(ligne(page, 'a1').locator('td').first()).toContainText(FOURNI);
  await expect(ligne(page, 'a1').locator('td').first()).toHaveAttribute('title', LU);
  await expect(ligne(page, 'a12').locator('td').first()).toContainText(LU); // sans fiche : inchangé
  await capture(page, '1-liste');
  const recherche = page.getByRole('searchbox').first();
  await recherche.fill('destinataire');
  await expect(ligne(page, 'a1')).toBeVisible();
  await recherche.fill('point q');
  await expect(ligne(page, 'a1')).toBeVisible();
  await expect(ligne(page, 'a12')).toHaveCount(0);
});

test('1. nom court de la fiche : il passe avant le nom de la fiche, sur la liste et le titre', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/examiner/a1', { fournisseurs: [{ ...FOURNISSEURS[0], nom_court: 'PointQ' }] });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PointQ');
  await expect(champ(page)).toContainText(FOURNI);
});

test('2. page de la facture : titre et champ au nom de la fiche, « lu sur la facture » dessous', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/examiner/a1', { affectation: true }); // AF3b : avec les vues de l'affectation (migration 100), la fiche garde ses autres blocs
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FOURNI);
  await expect(champ(page)).toContainText(FOURNI);
  await expect(champ(page).locator('[data-role="nom-lu"]')).toHaveText(`lu sur la facture : ${LU}`);
  await expect(page.locator('[data-role="etape-ronds"] [data-role="reste"]')).toHaveText('Reste : 3 lignes à choisir');
  await expect(page.locator('[data-cadre="chantier"]')).toHaveCount(0); // A4 (brief §3.6) : avec l'étape, plus de cadre « Chantier » en haut ; la destination se lit à l'étape
  await capture(page, '2-facture');
});

test('3. sans fiche, ou fiches illisibles : le nom lu, sans mention', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/examiner/a1', { fournisseursEnPanne: true });
  await expect(champ(page)).toContainText(LU);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LU);
  await expect(page.locator('[data-role="nom-lu"]')).toHaveCount(0);
});

test('4. après « Créer l’agence », le titre et le champ changent sans recharger', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/examiner/a12');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LU);
  await page.getByRole('combobox', { name: 'Agence du fournisseur' }).click();
  await page.getByRole('option', { name: 'Créer une agence' }).click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByLabel('Nom de l’entreprise').fill('Serrurerie Inventée');
  await fenetre.getByLabel('SIRET de l’agence (14 chiffres)').fill('');
  await fenetre.getByLabel('SIREN de l’entreprise (9 chiffres)').fill('600000004');
  await fenetre.getByLabel(/Nom de l’agence/).fill('Agence Sud');
  await fenetre.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Serrurerie Inventée');
  await expect(champ(page).locator('[data-role="nom-lu"]')).toHaveText(`lu sur la facture : ${LU}`);
  await expect(page.getByRole('combobox', { name: 'Agence du fournisseur' })).toHaveValue(/Agence Sud/);
  await capture(page, '4-apres-creation');
});
