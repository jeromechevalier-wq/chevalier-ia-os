// Module Échéances (E1-B) : les écrans sur le faux réseau des actions `echeances_*`, un test par critère (B0 à B28). Données inventées.
// Captures dans CAPTURES_ECHEANCES, sinon tests/e2e/captures/echeances/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxEcheances, appels, uid, FICHES, echeance } from './_faux-echeances.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = process.env.CAPTURES_ECHEANCES || fileURLToPath(new URL('./captures/echeances/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const PDF = (nom) => ({ name: nom, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
test.use({ viewport: { width: 1280, height: 800 } });

async function ouvrir(page, route = 'echeances/liste', options = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['echeances'] } });
  await poserFauxPreferences(page);
  await poserFauxEcheances(page, options);
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
}
const lignes = (page) => page.locator('.tableau-echeances tbody tr');
const fenetre = (page) => page.getByRole('dialog').last();

async function ouvrirAjout(page) {
  await page.locator('[data-action="ajouter-echeance"]').click();
  await expect(fenetre(page)).toBeVisible();
}
const champDocument = (page) => fenetre(page).locator('[data-champ="document"] input[role="combobox"]');
async function choisirDocument(page, saisie, nom) {
  await champDocument(page).fill(saisie);
  await page.getByRole('option', { name: new RegExp(nom) }).first().click();
}
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true });
const sansAnglais = async (page) => expect(await page.locator('body').innerText()).not.toMatch(/Choose Files|No file chosen|mm\/dd\/yyyy|yyyy|\bLoading\b|papier/i);

test('B0 le menu a ses deux entrées, « + Nouveau » offre « Échéance », et le mot « papier » n’est nulle part', async ({ page }) => {
  await ouvrir(page);
  const menu = page.locator('nav').first();
  await expect(menu.getByText('Échéances', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Véhicules et matériel' })).toBeVisible();
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Échéance' })).toBeVisible();
  await capturer(page, 'B0-nouveau');
  await page.getByRole('menuitem', { name: 'Échéance' }).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Ajouter une échéance' })).toBeVisible();
  await sansAnglais(page);
});

test('B1 B9 « À traiter » d’abord, triée par date ; pastilles ; phrase (sombre et clair)', async ({ page }) => {
  await ouvrir(page);
  await expect(lignes(page)).toHaveCount(3);
  await expect(lignes(page).first()).toContainText('Attestation A');
  await expect(lignes(page).first().locator('[data-role="a-faire"]')).toContainText('⚠ Expiré depuis 12 jours');
  await expect(lignes(page).nth(1).locator('[data-role="a-faire"]')).toHaveText('Dans 9 jours');
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('3 échéances · trié par date de fin ↑ · vue : le rappel a commencé ou la date est passée');
  await expect(page.getByRole('button', { name: /n’ont pas pu être lues/ })).toHaveCount(0);
  await theme(page, 'sombre');
  await capturer(page, 'B1-a-traiter-sombre');
  await theme(page, 'clair');
  await capturer(page, 'B1-a-traiter-clair');
});

test('B2 B17 la barre commune ; la recherche et la vue vivent dans l’adresse', async ({ page }) => {
  await ouvrir(page);
  await page.getByPlaceholder('Rechercher une échéance').fill('controle');
  await expect(lignes(page)).toHaveCount(1);
  await expect(page).toHaveURL(/q=controle/);
  await capturer(page, 'B2-recherche');
  await page.reload();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await expect(lignes(page)).toHaveCount(1);
  await expect(page.getByPlaceholder('Rechercher une échéance')).toHaveValue('controle');
});

test('B3 chaque colonne se trie et son entonnoir se colore', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  for (const colonne of ['echeance', 'famille', 'concerne', 'date_fin', 'afaire', 'fichiers']) {
    const th = page.locator(`.tableau-echeances th[data-colonne="${colonne}"]`);
    await th.locator('button.tri').click();
    await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
  }
  await page.locator('.tableau-echeances th[data-colonne="famille"] .entete-colonne button').last().click();
  await fenetre(page).getByRole('checkbox', { name: 'Famille Véhicules' }).check();
  await fenetre(page).getByRole('button', { name: /Appliquer/ }).click();
  await expect(lignes(page)).toHaveCount(1);
  await capturer(page, 'B3-filtre-famille');
});

test('B4 B5 B6 le champ Document : recherche, famille écrite, désactivés à part, « Créer » en dernier, « Aucun résultat »', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await ouvrirAjout(page);
  await champDocument(page).fill('contrôle tech');
  await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('Contrôle technique');
  await champDocument(page).fill('formations');
  await expect(page.getByRole('listbox')).toContainText('Désactivés : en choisir un l’active');
  await expect(page.getByRole('option', { name: /Formation D/ })).toBeVisible();
  await capturer(page, 'B5-formations');
  await champDocument(page).fill('zzz');
  await expect(page.getByRole('listbox')).toContainText('Aucun résultat');
  await expect(page.getByRole('listbox').getByRole('option').last()).toContainText('Créer « zzz »');
  await capturer(page, 'B6-aucun-resultat');
  await choisirDocument(page, 'Registre', 'Registre C');
  await enregistrer(page).click();
  await expect(page.locator('.tableau-echeances')).toContainText('Registre C');
});

test('B7 B20 « Enregistrer » gris sans document ; sans PDF puis avec trois PDF ; tout est en français', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await ouvrirAjout(page);
  await expect(enregistrer(page)).toBeDisabled();
  await expect(fenetre(page).getByRole('button', { name: 'Choisir des fichiers' })).toBeVisible();
  await expect(fenetre(page).locator('input[type="date"]')).toHaveCount(0);
  await sansAnglais(page);
  await choisirDocument(page, 'Assurance', 'Assurance B');
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await ouvrirAjout(page);
  await choisirDocument(page, 'Attestation A', 'Attestation A');
  await fenetre(page).locator('input[type="file"]').setInputFiles([PDF('un.pdf'), PDF('deux.pdf'), PDF('trois.pdf')]);
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2031');
  await capturer(page, 'B7-trois-fichiers');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect((await appels(page, 'joindre_fichier')).map((c) => c.nom)).toEqual(['un.pdf', 'deux.pdf', 'trois.pdf']);
  expect(await appels(page, 'ajouter')).toHaveLength(2);
});

test('B8 « Concerne » ne propose que la bonne sorte ; l’entreprise ne demande rien', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await ouvrirAjout(page);
  await choisirDocument(page, 'Assurance', 'Assurance B');
  await expect(fenetre(page).locator('[data-champ="concerne"]')).toBeHidden();
  await choisirDocument(page, 'Attestation F', 'Attestation F');
  const concerne = fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]');
  await expect(concerne).toBeVisible();
  await expect(enregistrer(page)).toBeDisabled();
  await concerne.click();
  await expect(page.getByRole('option', { name: /Sous-traitant/ })).toHaveCount(2);
  await expect(page.getByRole('option', { name: /Utilitaire|Salarié A/ })).toHaveCount(0);
  await capturer(page, 'B8-concerne');
});

test('B10 B11 la fiche ; renouveler propose une date modifiable et garde l’ancienne dans l’historique', async ({ page }) => {
  await ouvrir(page, `echeances/fiche/${uid(404)}`);
  for (const bloc of ['resume', 'details', 'fichiers', 'historique']) await expect(page.locator(`[data-bloc="${bloc}"]`)).toBeVisible();
  await expect(page.locator('.menu-entree[aria-current]')).toHaveAttribute('data-chemin', 'echeances/liste');
  await theme(page, 'sombre');
  await capturer(page, 'B10-fiche-sombre');
  await theme(page, 'clair');
  await capturer(page, 'B10-fiche-clair');
  await theme(page, 'sombre');
  await page.locator('[data-action="renouveler"]').click();
  const date = fenetre(page).getByLabel('Date de fin', { exact: true });
  await expect(date).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
  await date.fill('15/06/2031');
  await capturer(page, 'B11-renouveler');
  await enregistrer(page).click();
  await expect(page.locator('[data-bloc="resume"]')).toContainText('15/06/2031');
  await expect(page.locator('[data-bloc="historique"] h2')).toHaveText('Historique (2)');
  await capturer(page, 'B11-historique');
});

test('B12 retirer l’échéance et un fichier, avec « Annuler » ; la vue « Retirées »', async ({ page }) => {
  await ouvrir(page, `echeances/fiche/${uid(401)}`);
  await page.locator('[data-action="retirer-fichier"]').click();
  await expect(page.locator('[data-bloc="fichiers"] h2')).toHaveText('Fichiers (0)');
  await page.getByRole('button', { name: 'Annuler' }).last().click();
  await expect(page.locator('[data-bloc="fichiers"] h2')).toHaveText('Fichiers (1)');
  await page.locator('[data-action="retirer"]').click();
  await fenetre(page).getByRole('button', { name: 'Retirer' }).click();
  await expect(page.locator('[data-action="remettre"]')).toBeVisible();
  await capturer(page, 'B12-retiree');
  await page.evaluate(() => { location.hash = '#/echeances/liste/retirees'; });
  await expect(lignes(page)).toHaveCount(1);
});

test('B13 Réglages : désactiver une famille la sort de la fenêtre d’ajout, pas les échéances ; la dernière reste', async ({ page }) => {
  await ouvrir(page, 'reglages/echeances');
  const interrupteur = page.getByRole('switch', { name: 'Famille active : Famille Véhicules' });
  if (!(await interrupteur.isVisible())) await page.getByText(/^Famille Véhicules ·/).click();
  await capturer(page, 'B13-reglages');
  await interrupteur.click();
  await expect(page.getByText(/^Famille Véhicules ·/)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/echeances/liste/toutes'; });
  await expect(page.locator('.tableau-echeances')).toContainText('Contrôle technique');
  await ouvrirAjout(page);
  await champDocument(page).fill('contrôle tech');
  await expect(page.getByRole('listbox')).toContainText('Désactivés : en choisir un l’active');
});

test('B13 la dernière famille active ne se désactive pas ; « + Famille » propose les désactivées d’abord', async ({ page }) => {
  const f = (id, nom, active) => ({ id: uid(id), nom, active, fournie: true, sans_note: false, documents: [] });
  await ouvrir(page, 'reglages/echeances', { catalogue: [f(1, 'Famille Une', true), f(2, 'Famille Deux', false)] });
  const interrupteur = page.getByRole('switch', { name: 'Famille active : Famille Une' });
  if (!(await interrupteur.isVisible())) await page.getByText(/^Famille Une ·/).click();
  await expect(interrupteur).toBeDisabled();
  await page.locator('[data-action="ajouter-famille"]').click();
  await expect(page.getByRole('menuitem').first()).toContainText('Réactiver « Famille Deux »');
});

test('B14 B18 B26 l’export de ce qui est affiché, la remarque, la colonne « Test » ; « · n manquent »', async ({ page }) => {
  const fiches = [...FICHES(), echeance(7, 'Attestation A', { jours: null, test: true })];
  await ouvrir(page, 'echeances/liste/toutes', { fiches });
  await expect(page.locator('.tableau-echeances')).toContainText('TEST');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^echeances-\d{4}-\d{2}\.csv$/);
  const flux = await telechargement.createReadStream();
  let csv = '';
  for await (const m of flux) csv += m;
  expect(csv).toContain('Remarque');
  expect(csv).toContain('Test');
  expect(csv).toContain('Date de fin non renseignée');
  expect(csv.trim().split('\n')).toHaveLength(6);
  await capturer(page, 'B18-test');
});

test('B15 le menu montre le nombre à traiter ; rien le premier jour', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('.menu-entree[data-chemin="echeances/liste"]')).toContainText('3');
  await capturer(page, 'B15-compteur');
});

test('B16 vue vide, recherche sans résultat', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes', { fiches: [echeance(4, 'Assurance B', { jours: 250 })] });
  await page.getByPlaceholder('Rechercher une échéance').fill('zzz');
  await expect(page.locator('[data-etat="sans-resultat"]')).toBeVisible();
  await capturer(page, 'B16-sans-resultat');
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/echeances/liste/expirees'; });
  await expect(page.locator('[data-etat="vide-vue"]')).toBeVisible();
  await capturer(page, 'B16-vide');
});

test('B16 erreur de lecture : le message et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { panne: ['lire_liste'] });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les échéances n’ont pas pu être lues.');
  await expect(page.locator('.menu-entree[data-chemin="echeances/liste"]')).not.toContainText(/\d/);
  await capturer(page, 'B16-erreur');
  await page.evaluate(() => { window.__faux.panne = []; });
  await page.locator('[data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(3);
});

test('B16 pas installé', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { sansInstall: true });
  await expect(page.locator('[data-etat="pas-installe"]')).toContainText('pas encore installées');
  await capturer(page, 'B16-pas-installe');
});

test('B19 un véhicule créé depuis « Concerne » apparaît dans la page ; on le désactive', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await ouvrirAjout(page);
  await choisirDocument(page, 'Contrôle', 'Contrôle technique');
  await fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]').fill('Utilitaire 2');
  await page.getByRole('option', { name: /Créer « Utilitaire 2 »/ }).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Créer un véhicule ou un matériel' })).toBeVisible();
  await capturer(page, 'B19-creer');
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/echeances/materiel'; });
  const tableau = page.locator('.tableau-materiel');
  await expect(tableau).toContainText('Utilitaire 2');
  await capturer(page, 'B19-materiel');
  await tableau.getByRole('button', { name: 'Utilitaire 2' }).click();
  await fenetre(page).getByRole('checkbox', { name: 'Actif' }).uncheck();
  await enregistrer(page).click();
  await expect(tableau).not.toContainText('Utilitaire 2');
});

test('B21 fichier refusé et envoi en échec : un message, l’échéance reste', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes', { refus: { joindre_fichier: { statut: 500, code: 'panne', message: 'Panne.' } } });
  await ouvrirAjout(page);
  await choisirDocument(page, 'Assurance', 'Assurance B');
  await fenetre(page).locator('input[type="file"]').setInputFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') }, PDF('un.pdf')]);
  await enregistrer(page).click();
  await expect(page.getByText('Ce fichier n’est pas accepté : PDF seulement, 10 Mo au plus.')).toBeVisible();
  await expect(page.getByText('L’échéance est enregistrée, mais le fichier n’a pas pu être envoyé. Réessaie.')).toBeVisible();
  await capturer(page, 'B21-refus');
  expect(await appels(page, 'ajouter')).toHaveLength(1);
});

test('B22 B25 un lecteur n’a aucun bouton d’écriture', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  // Le rôle vient de la coque (`ctx.compte`) : on le note, puis on dessine les écrans dans une zone à part.
  const dessiner = (quoi, arg) => page.evaluate(async ([q, a]) => {
    (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' });
    const zone = document.createElement('div');
    zone.id = 'essai-lecteur';
    const hote = document.querySelector('.page-echeances, .page-echeance').parentElement;
    hote.replaceChildren(zone);
    if (q === 'fiche') (await import('/js/modules/echeances/fiche.js')).rendreFiche(zone, { id: a });
    else (await import('/js/modules/echeances/ecran-liste.js')).rendreListe(zone, { vue: a });
  }, [quoi, arg]);
  const ecritures = '[data-action="ajouter-echeance"], [data-action="renouveler-ligne"], [data-action="ajouter-depart"], [data-action="pas-concerne"], [data-action="renouveler"], [data-action="retirer"], [data-action="retirer-fichier"], [data-action="ajouter-fichier"], [data-action^="modifier-"]';
  await dessiner('liste', 'a-traiter');
  await expect(page.locator('#essai-lecteur .tableau-echeances tbody tr')).toHaveCount(3);
  await expect(page.locator(ecritures)).toHaveCount(0);
  await dessiner('fiche', uid(401));
  await expect(page.locator('#essai-lecteur [data-bloc="resume"]')).toBeVisible();
  await expect(page.locator(ecritures)).toHaveCount(0);
  await capturer(page, 'B22-lecteur');
});

test('B23 un nom de 80 caractères et 200 échéances', async ({ page }) => {
  const catalogue = [{ id: uid(1), nom: 'Famille Entreprise', active: true, fournie: true, sans_note: false, documents: [{ id: uid(101), nom: 'Attestation de longueur '.padEnd(80, 'x'), sorte: 'entreprise', rappel_jours: 30, duree_mois: 12, actif: true, fourni: true, attendu_pour_tous: false, nb_usages: 0 }] }];
  const fiches = Array.from({ length: 200 }, (_, i) => echeance(1000 + i, catalogue[0].documents[0].nom, { jours: i - 50 }));
  await ouvrir(page, 'echeances/liste/toutes', { catalogue, fiches });
  await expect(lignes(page)).toHaveCount(200);
  await capturer(page, 'B23-longue');
});

test('B24 B25 le premier jour ; « Pas concerné » désactive, avec « Annuler »', async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { fiches: [] });
  const depart = page.locator('[data-role="premier-jour"]');
  await expect(depart).toContainText('Voici les documents que la loi demande à ton entreprise');
  await expect(page.locator('.menu-entree[data-chemin="echeances/liste"]')).not.toContainText(/[\d✓]/);
  await capturer(page, 'B24-premier-jour');
  const ligne = depart.locator('li', { hasText: 'Assurance B' });
  await ligne.locator('[data-action="pas-concerne"]').click();
  await expect(ligne).toHaveCount(0);
  await capturer(page, 'B25-pas-concerne');
  await page.getByRole('button', { name: 'Annuler' }).last().click();
  await expect(ligne).toHaveCount(1);
  await ligne.locator('[data-action="ajouter-depart"]').click();
  await expect(champDocument(page)).toHaveValue('Assurance B');
});

test('B26 « · n manquent », « + Ajouter » sur les manquantes, et « À traiter » vide', async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { fiches: [echeance(4, 'Assurance B', { jours: 250 })] });
  await expect(page.locator('[data-etat="rien-a-traiter"]')).toContainText('1 manque');
  await expect(page.locator('[data-role="manquent"]')).toHaveText('1 manque');
  await capturer(page, 'B26-rien-a-traiter');
  await page.locator('[data-role="manquent"]').click();
  await expect(page.locator('[data-action="ajouter-manquante"]')).toHaveCount(1);
  await capturer(page, 'B26-manquantes');
  await page.locator('[data-action="ajouter-manquante"]').click();
  await expect(champDocument(page)).toHaveValue('Attestation A');
});

test('B27 « Renouveler » seulement dans « À traiter », pas dans « Colonnes »', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-action="renouveler-ligne"]')).toHaveCount(3);
  await page.getByRole('button', { name: 'Colonnes', exact: true }).click();
  await expect(page.getByRole('dialog').or(page.locator('.menu-flottant, .menu')).first()).not.toContainText('Renouveler');
  await page.keyboard.press('Escape');
  await page.locator('[data-action="renouveler-ligne"]').first().click();
  await expect(fenetre(page).getByRole('heading', { name: 'Renouveler' })).toBeVisible();
  await capturer(page, 'B27-renouveler');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/echeances/liste/toutes'; });
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('[data-action="renouveler-ligne"]')).toHaveCount(0);
});

test('B28 les vues « Sous-traitants » et « Entreprise » sont dans l’adresse', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/sous-traitants');
  await expect(lignes(page)).toHaveCount(1);
  await expect(lignes(page)).toContainText('Sous-traitant A');
  await capturer(page, 'B28-sous-traitants');
  await page.evaluate(() => { location.hash = '#/echeances/liste/entreprise'; });
  await expect(lignes(page)).toHaveCount(2);
  await capturer(page, 'B28-entreprise');
});
