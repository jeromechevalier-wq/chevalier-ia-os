// Module Courrier, PR 9 (05/12/2026) : Réglages > Courrier (règles du tri, e-mails sans pièce jointe, étiquettes en lecture seule). Un test par critère (le nom commence par son numéro : 9.1 à 9.6, 9.9, 9.10)
// et une capture par critère visible, comparée aux dessins v7-2 (règles) et v7-6 (étiquettes). 9.7 (export) : SUPPRIMÉ par décision de Jérôme du 05/12/2026 ; 9.8 (boîtes lues) : pas de porte ni de vue côté serveur.
// Aucun réseau réel : les vues et les portes sont un faux réseau (tests/e2e/_courrier-faux.js). Données inventées. Captures dans tests/e2e/captures/courrier/ (ordinateur seulement).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, appelsVers, REGLES, mois } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };

async function ouvrir(page, options = {}, { modules = ['courrier', 'achatsfactures'] } = {}) {
  await semerModules(modules);
  await poserFauxCourrier(page, options);
  await connecter(page, JEROME, { route: 'reglages/courrier' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-role="reglages-courrier-regles"]')).toBeVisible();
  await expect(page.locator('[data-role="zone-regles"] [data-etat="chargement"]')).toHaveCount(0);
}
const regles = (page) => page.locator('[data-role="zone-regles"] tr[data-role="regle"]');
const sec = (page, id) => page.locator(`[data-role="${id}"]`);

test('9.1 « Règles du tri » : tableau « Si l’objet commence par » · « Étiquette » · « Bilan », une ligne par règle active avec « Retirer », bouton « Ajouter une règle »', async ({ page }) => {
  await ouvrir(page);
  const zone = sec(page, 'reglages-courrier-regles');
  await expect(zone.getByRole('heading', { name: 'Règles du tri' })).toBeVisible();
  await expect(zone.locator('thead th')).toHaveText(['Si l’objet commence par', 'Étiquette', 'Bilan', 'Actions']);
  await expect(regles(page)).toHaveCount(3);
  await expect(regles(page).nth(0)).toContainText('FA-');
  await expect(regles(page).nth(0).locator('[data-role="etiquette-regle"]')).toHaveText('Facture');
  await expect(regles(page).locator('button[data-action="retirer"]')).toHaveCount(3);
  await expect(zone.locator('button[data-action="ajouter-regle"]')).toHaveText('Ajouter une règle');
  await expect(page.locator('button:has-text("Exporter")')).toHaveCount(0); // décision de Jérôme du 05/12/2026 : pas d'export ici
  await capturer(page, '9.1-regles-du-tri');
});

test('9.2 ajouter une règle : champ, liste des étiquettes actives, « Ajouter » / « Annuler » ; la nouvelle règle apparaît dans le tableau ; Annuler ne change rien', async ({ page }) => {
  await ouvrir(page);
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  const form = zone.locator('[data-role="formulaire-regle"]');
  await expect(form).toBeVisible();
  await expect(form.locator('select option')).toHaveText(['Facture', 'BL', 'Sans suite']);
  await form.locator('button[data-action="annuler-ajout"]').click();
  await expect(form).toHaveCount(0);
  expect(await appelsVers(page, '/action/courrier_ajouter_regle')).toEqual([]);
  await zone.locator('button[data-action="ajouter-regle"]').click();
  await form.locator('input').fill('Avoir');
  await form.locator('select').selectOption('facture');
  await capturer(page, '9.2-ajouter-une-regle');
  await form.locator('button[data-action="valider-ajout"]').click();
  await expect(regles(page)).toHaveCount(4);
  await expect(regles(page).nth(3)).toContainText('Avoir');
  await expect(regles(page).nth(3)).toContainText('Facture');
  await expect(regles(page).nth(3)).toHaveAttribute('data-numero', '10');
  expect(await appelsVers(page, '/action/courrier_ajouter_regle')).toEqual([{ debut_objet: 'Avoir', etiquette: 'facture' }]);
});

test('9.2 les refus de la porte (trop court, déjà prise, trop long) affichent leur texte, la saisie reste, rien n’est ajouté', async ({ page }) => {
  await ouvrir(page);
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  const form = zone.locator('[data-role="formulaire-regle"]');
  await form.locator('input').fill('F');
  await form.locator('button[data-action="valider-ajout"]').click();
  await expect(form.locator('[data-role="message-regle"]')).toHaveText('Écris au moins 2 caractères.');
  await form.locator('input').fill('fa-');
  await form.locator('button[data-action="valider-ajout"]').click();
  await expect(form.locator('[data-role="message-regle"]')).toHaveText('Cette règle existe déjà : retire-la d’abord pour en changer l’étiquette.');
  await expect(form.locator('input')).toHaveValue('fa-');
  await capturer(page, '9.2-refus-regle-existe');
  await form.locator('input').fill('x'.repeat(81));
  await form.locator('button[data-action="valider-ajout"]').click();
  await expect(form.locator('[data-role="message-regle"]')).toHaveText('Ce texte est trop long (80 caractères au plus).');
  await expect(regles(page)).toHaveCount(3);
}, ATTENDUES);

test('9.2 étiquette non active : le refus de la porte est montré tel quel', async ({ page }) => {
  await ouvrir(page, { refusRegle: { statut: 400, code: 'etiquette_non_active', message: 'Choisis une étiquette active.' } });
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  await zone.locator('[data-role="formulaire-regle"] input').fill('Devis');
  await zone.locator('button[data-action="valider-ajout"]').click();
  await expect(zone.locator('[data-role="message-regle"]')).toHaveText('Choisis une étiquette active.');
}, ATTENDUES);

test('9.2 module Achats éteint : seules les étiquettes actives (Sans suite) sont proposées ; une règle dont l’étiquette n’est plus active reste listée, grisée', async ({ page }) => {
  await ouvrir(page, {}, { modules: ['courrier'] });
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  await expect(zone.locator('[data-role="formulaire-regle"] select option')).toHaveText(['Sans suite']);
  await expect(regles(page).nth(0).locator('[data-role="etiquette-regle"]')).toHaveAttribute('data-active', 'non');
  await expect(regles(page).nth(0)).toContainText('étiquette non active');
});

test('9.1b « Ouvrir Courrier » reste sur la page, au-dessus des trois sections, et ouvre la liste', async ({ page }) => {
  await ouvrir(page);
  const bouton = page.getByRole('link', { name: 'Ouvrir Courrier' });
  await expect(bouton).toBeVisible();
  expect((await bouton.boundingBox()).y).toBeLessThan((await sec(page, 'reglages-courrier-regles').boundingBox()).y);
  await capturer(page, '9.1b-ouvrir-courrier');
  await bouton.click();
  await expect(page).toHaveURL(/courrier\/liste/);
});

test('9.2 pendant l’envoi « Annuler » est grisé ; réponse perdue : la liste est relue, la saisie et le message restent', async ({ page }) => {
  await ouvrir(page, { reponsePerdue: true });
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  const form = zone.locator('[data-role="formulaire-regle"]');
  await form.locator('input').fill('Avoir');
  await form.locator('button[data-action="valider-ajout"]').click();
  await expect(form.locator('button[data-action="annuler-ajout"]')).toBeDisabled();
  await page.waitForFunction(() => window.__perdre);
  await page.evaluate(() => window.__perdre());
  await expect(regles(page)).toHaveCount(4);
  await expect(form.locator('[data-role="message-regle"]')).not.toBeEmpty();
  await expect(form.locator('input')).toHaveValue('Avoir');
  await expect(form.locator('button[data-action="annuler-ajout"]')).toBeEnabled();
}, ATTENDUES);

test('9.3 retirer une règle pendant que le formulaire est ouvert garde le texte tapé', async ({ page }) => {
  await ouvrir(page);
  const zone = sec(page, 'reglages-courrier-regles');
  await zone.locator('button[data-action="ajouter-regle"]').click();
  await zone.locator('[data-role="formulaire-regle"] input').fill('Relance');
  await zone.locator('[data-role="formulaire-regle"] select').selectOption('bl');
  await regles(page).nth(1).locator('button[data-action="retirer"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(regles(page)).toHaveCount(2);
  await expect(zone.locator('[data-role="formulaire-regle"] input')).toHaveValue('Relance');
  await expect(zone.locator('[data-role="formulaire-regle"] select')).toHaveValue('bl');
});

test('9.3 retirer : confirmation « Retirer la règle n° … ? » ; Annuler ne change rien ; après confirmation la ligne disparaît', async ({ page }) => {
  await ouvrir(page);
  await regles(page).nth(1).locator('button[data-action="retirer"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Retirer la règle n° 5 ?' })).toBeVisible();
  await expect(fenetre).toContainText('Elle ne proposera plus rien. Les pièces déjà rangées ne changent pas.');
  await capturer(page, '9.3-retirer-confirmation');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(regles(page)).toHaveCount(3);
  expect(await appelsVers(page, '/action/courrier_retirer_regle')).toEqual([]);
  await regles(page).nth(1).locator('button[data-action="retirer"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(regles(page)).toHaveCount(2);
  await expect(page.locator('[data-role="zone-regles"]')).not.toContainText('13 pièces');
  expect(await appelsVers(page, '/action/courrier_retirer_regle')).toEqual([{ regle_id: REGLES()[1].regle_id }]);
});

test('9.3 deux « Retirer » rapprochés : la lecture en retard du premier ne réaffiche pas la règle retirée ensuite', async ({ page }) => {
  await ouvrir(page);
  const retirer = async (numero) => {
    await page.locator(`button[data-action="retirer"][data-regle="${numero}"]`).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Retirer', exact: true }).click();
  };
  const numeros = () => regles(page).evaluateAll((els) => els.map((e) => Number(e.dataset.numero)));
  const [premier, second, reste] = await numeros();
  await page.evaluate(() => { window.__retenirRegles = true; });
  await retirer(premier);
  await page.waitForFunction(() => window.__lacherRegles); // la relecture est partie, sa réponse se fait attendre
  await retirer(second);
  await expect.poll(numeros).toEqual([reste]);
  await page.evaluate(() => window.__lacherRegles()); // la première lecture (avec la seconde règle encore là) arrive enfin
  await page.waitForTimeout(300);
  expect(await numeros()).toEqual([reste]);
});

test('9.4 bilan « 90 pièces », « 13 pièces · 1 corrigée » ; une règle sans pièce triée montre « – » + ⓘ avec son texte ; aucun pourcentage', async ({ page }) => {
  await ouvrir(page);
  await expect(regles(page).nth(0).locator('[data-role="bilan"]')).toHaveText('90 pièces');
  await expect(regles(page).nth(1).locator('[data-role="bilan"]')).toHaveText('13 pièces · 1 corrigée');
  const vide = regles(page).nth(2).locator('[data-role="bilan"]');
  await expect(vide).toHaveAttribute('data-etat', 'vide');
  await expect(vide).toContainText('–');
  await vide.locator('button[data-role="info"]').click();
  await expect(vide.locator('[data-role="bulle-bilan"]')).toHaveText('Aucune pièce triée à la main avec cette règle : les pièces classées automatiquement ne comptent pas.');
  await capturer(page, '9.4-bilan-et-tiret');
  // les en-têtes sont alignés sur les cellules (même marge à gauche)
  const marge = (cible) => cible.evaluate((e) => getComputedStyle(e).paddingLeft);
  for (const id of ['reglages-courrier-regles', 'reglages-courrier-etiquettes']) {
    const zone = sec(page, id);
    expect(await marge(zone.locator('thead th').first())).toBe(await marge(zone.locator('tbody td').first()));
  }
  await expect(sec(page, 'reglages-courrier-regles')).not.toContainText('%');
});

test('9.5 « 12 e-mails sans pièce jointe ignorés ce mois-ci » avec son ⓘ ; le compte est celui du mois courant seulement', async ({ page }) => {
  await ouvrir(page);
  const ligne = sec(page, 'reglages-courrier-sans-piece').locator('[data-role="sans-piece"]');
  await expect(ligne).toContainText('12 e-mails sans pièce jointe ignorés ce mois-ci'); // les 4 du mois d'avant ne comptent pas
  await ligne.locator('button[data-role="info"]').click();
  await expect(ligne.locator('[data-role="bulle-sans-piece"]')).toHaveText('Ces e-mails n’ont pas de pièce jointe : ils sont gardés, mais ils n’apparaissent pas dans la liste du Courrier.');
  await capturer(page, '9.5-sans-piece-jointe');
});
test('9.5 aucun e-mail ce mois-ci (seulement le mois d’avant) → « Aucun e-mail sans pièce jointe ce mois-ci. »', async ({ page }) => {
  await ouvrir(page, { sansPiece: [{ mois: mois(-1), nb_courriels: 4 }] });
  await expect(sec(page, 'reglages-courrier-sans-piece').locator('[data-role="sans-piece"]')).toContainText('Aucun e-mail sans pièce jointe ce mois-ci.');
});

test('9.6 « Étiquettes » en lecture seule : Rang · Nom affiché · Range dans · État · Actions ; Renommer, Désactiver et + Étiquette visibles et grisés, un clic ne fait rien ; bulles ⓘ', async ({ page }) => {
  await ouvrir(page);
  const zone = sec(page, 'reglages-courrier-etiquettes');
  await expect(zone.locator('thead th')).toHaveText(['Rang', 'Nom affiché', 'Range dans', 'État', 'Actions']);
  const lignes = zone.locator('tr[data-role="etiquette"]');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.nth(0)).toContainText('Facture');
  await expect(lignes.nth(0)).toContainText('Achats');
  await expect(lignes.nth(2)).toContainText('Sans suite');
  await expect(lignes.nth(2)).toContainText('Courrier');
  await expect(lignes.locator('button[data-role="renommer"]')).toHaveCount(3);
  for (const role of ['renommer', 'desactiver']) for (const b of await lignes.locator(`button[data-role="${role}"]`).all()) await expect(b).toBeDisabled();
  await expect(zone.locator('button[data-role="plus-etiquette"]')).toBeDisabled();
  await zone.locator('button[data-role="plus-etiquette"]').click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0); // aucune fenêtre « Ajouter une étiquette » en version 1
  await zone.screenshot({ path: `${DOSSIER}9.6-etiquettes-lecture-seule.png`, animations: 'disabled' }); // la section entière (elle dépasse le bas de l'écran)
  await lignes.nth(0).locator('.col-actions button[data-role="info"]').click();
  await expect(lignes.nth(0).locator('[data-role="bulle-etiquette"]')).toHaveText('Facture et BL viennent du module Achats : elles ne se renomment pas et ne se désactivent pas.');
  await lignes.nth(2).locator('.col-actions button[data-role="info"]').click();
  await expect(lignes.nth(2).locator('[data-role="bulle-etiquette"]')).toHaveText('Disponible dans une prochaine version');
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/')).length)).toBe(0); // aucune requête n'est partie
});
test('9.6 module Achats éteint : Facture et BL grisées « module non activé »', async ({ page }) => {
  await ouvrir(page, {}, { modules: ['courrier'] });
  const lignes = sec(page, 'reglages-courrier-etiquettes').locator('tr[data-role="etiquette"]');
  await expect(lignes.nth(0)).toHaveAttribute('data-active', 'non');
  await expect(lignes.nth(0).locator('[data-role="module-non-active"]')).toHaveText('module non activé');
  await expect(lignes.nth(2)).toHaveAttribute('data-active', 'oui');
});

test('1 le tableau des règles n’affiche plus « n° N » derrière le début de l’objet ni l’étiquette ; la fenêtre « Retirer » garde le numéro', async ({ page }) => {
  await ouvrir(page);
  await expect(regles(page)).toHaveCount(3);
  await expect(sec(page, 'reglages-courrier-regles').locator('[data-role="tableau-regles"]')).not.toContainText('n°');
  await expect(regles(page).nth(0).locator('td').first()).toHaveText('FA-');
  await capturer(page, '1-regles-sans-numero');
});

test('2 « Sans suite » porte un ⓘ à côté de son nom, avec sa bulle ; Facture et BL n’en ont pas', async ({ page }) => {
  await ouvrir(page);
  const lignes = sec(page, 'reglages-courrier-etiquettes').locator('tr[data-role="etiquette"]');
  await expect(lignes.locator('.courrier-reglages-nom button[data-role="info"]')).toHaveCount(1);
  const nom = lignes.nth(2).locator('.courrier-reglages-nom');
  await nom.locator('button[data-role="info"]').click();
  await expect(nom.locator('[data-role="bulle-reste-au-courrier"]')).toBeVisible();
  await expect(nom.locator('[data-role="bulle-reste-au-courrier"]')).toHaveText('La pièce reste dans le Courrier et sort de « À valider ». Rien n’est supprimé.');
});

test('9.9 cas vide : « Aucune règle : rien n’est proposé, tout se trie à la main. » et le bouton « Ajouter une règle » reste là', async ({ page }) => {
  await ouvrir(page, { regles: [] });
  await expect(sec(page, 'reglages-courrier-regles').locator('[data-role="aucune-regle"]')).toHaveText('Aucune règle : rien n’est proposé, tout se trie à la main.');
  await expect(sec(page, 'reglages-courrier-regles').locator('button[data-action="ajouter-regle"]')).toBeVisible();
  await capturer(page, '9.9-aucune-regle');
});

test('9.9 cas d’erreur : une lecture en panne dit « Impossible de charger » avec « Réessayer » (les sections restent)', async ({ page }) => {
  await semerModules(['courrier', 'achatsfactures']);
  await poserFauxCourrier(page, { lectureEnPanne: true });
  await connecter(page, JEROME, { route: 'reglages/courrier' });
  await expect(page.locator('[data-role="reglages-courrier-regles"]')).toBeVisible();
  await expect(page.locator('[data-role="reglages-courrier-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="reglages-courrier-regles"]').locator('[data-etat="erreur"]')).toBeVisible();
  await expect(page.locator('[data-role="reglages-courrier-regles"]').getByRole('button', { name: 'Réessayer' })).toBeVisible();
}, ATTENDUES);

test('9.10 aucun écran « Suivi du tri », aucune vue « Règles » complète : seules les trois sections des Réglages', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('section.courrier-reglages-section')).toHaveCount(3);
  await expect(page.getByText(/suivi du tri/i)).toHaveCount(0);
  await expect(page.locator('a[href*="courrier/regles"], a[href*="courrier/suivi"]')).toHaveCount(0);
});
