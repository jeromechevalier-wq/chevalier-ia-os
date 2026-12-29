// Module Échéances (E1-B) : les écrans sur le faux réseau des actions `echeances_*`, un test par critère (B0 à B28). Données inventées.
// Captures dans CAPTURES_ECHEANCES, sinon tests/e2e/captures/echeances/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, exporterDepuisReglages } from './outils.js';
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

async function nouveau(page, entree) {
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await page.getByRole('menuitem', { name: entree, exact: true }).click();
}
async function ouvrirAjout(page) {
  await nouveau(page, 'Échéance');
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
  const pastilleDe = (n) => lignes(page).nth(n).locator('[data-role="a-faire"]'); // 0 : expiré (rouge) ; 1 : bientôt (orange)
  await theme(page, 'sombre');
  await expect(pastilleDe(0)).toHaveCSS('color', 'rgb(255, 143, 134)');
  await expect(pastilleDe(1)).toHaveCSS('color', 'rgb(242, 180, 107)');
  await capturer(page, 'B1-a-traiter-sombre');
  await theme(page, 'clair');
  await expect(pastilleDe(0)).toHaveCSS('color', 'rgb(179, 38, 30)');
  await expect(pastilleDe(1)).toHaveCSS('color', 'rgb(154, 83, 0)');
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
  await page.getByRole('option', { name: /Créer « zzz »/ }).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Créer un nouveau document' })).toBeVisible();
  await expect(fenetre(page).getByLabel('Nom', { exact: true })).toHaveValue('zzz');
  await capturer(page, 'B6-creer-document');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await choisirDocument(page, 'Registre', 'Registre C');
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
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
  await choisirDocument(page, 'Registre', 'Registre C');
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await ouvrirAjout(page);
  await choisirDocument(page, 'Attestation F', 'Attestation F');
  await fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]').click();
  await page.getByRole('option', { name: /Sous-traitant B/ }).click();
  await fenetre(page).locator('input[type="file"]').setInputFiles([PDF('un.pdf'), PDF('deux.pdf'), PDF('trois.pdf')]);
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2031');
  await capturer(page, 'B7-trois-fichiers');
  // Trois fichiers : rien n'est caché sous les boutons, et sur un écran plus bas le milieu défile au-dessus d'eux.
  const place = () => page.evaluate(() => {
    const corps = document.querySelector('.dialogue-echeance .dialogue-corps');
    const pied = document.querySelector('.dialogue-echeance .dialogue-pied');
    return { cache: corps.scrollHeight - corps.clientHeight, chevauche: corps.getBoundingClientRect().bottom - pied.getBoundingClientRect().top, depasse: pied.getBoundingClientRect().bottom - window.innerHeight, trait: getComputedStyle(pied).borderTopWidth };
  });
  expect(await place()).toMatchObject({ cache: 0, trait: '1px' });
  await page.setViewportSize({ width: 1280, height: 650 });
  const bas = await place();
  expect(bas.chevauche).toBeLessThanOrEqual(0.5);
  expect(bas.depasse).toBeLessThanOrEqual(0);
  await capturer(page, 'B7-trois-fichiers-ecran-bas');
  await page.setViewportSize({ width: 1280, height: 800 });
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
  await expect(page.locator('[data-bloc="historique"] h3')).toHaveText('Historique (2)');
  await capturer(page, 'B11-historique');
});

test('B12 retirer l’échéance et un fichier, avec « Annuler » ; la vue « Retirées »', async ({ page }) => {
  await ouvrir(page, `echeances/fiche/${uid(401)}`);
  await page.locator('[data-action="retirer-fichier"]').click();
  await expect(page.locator('[data-bloc="fichiers"] h3')).toHaveText('Fichiers (0)');
  await page.getByRole('button', { name: 'Annuler' }).last().click();
  await expect(page.locator('[data-bloc="fichiers"] h3')).toHaveText('Fichiers (1)');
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

test('B14 B18 B26 le tableau des échéances (Réglages), la remarque, la colonne « Test » ; « · n manquent »', async ({ page }) => {
  const fiches = [...FICHES(), echeance(7, 'Attestation A', { jours: null, test: true })];
  await ouvrir(page, 'echeances/liste/toutes', { fiches });
  await expect(page.locator('.tableau-echeances')).toContainText('TEST');
  await expect(page.locator('[data-action="exporter"]')).toHaveCount(0); // lot C : plus de bouton sur la liste
  await capturer(page, 'B18-test');
  const telechargement = await exporterDepuisReglages(page, 'Échéances', 'exporter-echeances-tableau');
  expect(telechargement.suggestedFilename()).toMatch(/^echeances-\d{4}-\d{2}\.csv$/);
  const flux = await telechargement.createReadStream();
  let csv = '';
  for await (const m of flux) csv += m;
  expect(csv).toContain('Remarque');
  expect(csv).toContain('Test');
  expect(csv).toContain('État de la fiche');
  expect(csv).toContain('Date de fin non renseignée');
  expect(csv.trim().split('\n').length).toBeGreaterThanOrEqual(6); // toutes les fiches (archivées comprises), pas la seule liste affichée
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
  await theme(page, 'clair');
  await expect(page.locator('[data-etat="erreur"] p span')).toHaveCSS('color', 'rgb(179, 38, 30)');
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
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/echeances/materiel'; });
  const tableau = page.locator('.tableau-materiel');
  await expect(tableau).toContainText('Utilitaire 2');
  await capturer(page, 'B19-materiel');
  await tableau.getByRole('button', { name: 'Utilitaire 2', exact: true }).click(); // exact : l'étoile (E6) porte aussi le nom
  await fenetre(page).getByRole('checkbox', { name: 'Actif' }).uncheck();
  await enregistrer(page).click();
  await expect(tableau).not.toContainText('Utilitaire 2');
});

test('B21 fichier refusé et envoi en échec : un message, l’échéance reste', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes', { refus: { joindre_fichier: { statut: 500, code: 'panne', message: 'Panne.' } } });
  await ouvrirAjout(page);
  await choisirDocument(page, 'Registre', 'Registre C');
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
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
  await expect(depart.locator('li', { hasText: 'Assurance B' }).locator('.ech-sous')).toHaveText('Tous les 12 mois');
  await expect(depart.locator('li', { hasText: 'Assurance B' }).locator('.ech-lien-or')).toHaveText(['+ Ajouter', 'Pas concerné']);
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
  const pastille = page.locator('[data-role="a-faire"][data-genre="manque"]');
  await theme(page, 'clair');
  await expect(pastille).toHaveCSS('color', 'rgb(179, 38, 30)');
  await capturer(page, 'B26-manquantes-clair');
  await theme(page, 'sombre');
  await expect(pastille).toHaveCSS('color', 'rgb(255, 143, 134)');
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

test('B10 la fiche au gabarit : Résumé et Détails côte à côte, cadenas, liens, 2 fichiers et 2 lignes d’historique', async ({ page }) => {
  const pdf = (n, nom) => ({ id: uid(n), nom, ajoute_le: '2025-02-03', retire: false });
  const fiches = [echeance(2, 'Contrôle technique', { jours: 39, cible: uid(301), rappel_jours: 60, test: true, note: 'Prendre rendez-vous en janvier',
    fichiers: [pdf(601, 'proces-verbal.pdf'), pdf(602, 'facture-du-centre.pdf')],
    historique: [{ id: uid(701), jours: -691, nb_fichiers: 1, remplace_le: '2025-02-03' }, { id: uid(702), jours: -1419, nb_fichiers: 1, remplace_le: '2023-02-02' }] })];
  await page.setViewportSize({ width: 1280, height: 1100 });
  await ouvrir(page, `echeances/fiche/${uid(402)}`, { fiches });
  const resume = await page.locator('[data-bloc="resume"]').boundingBox();
  const details = await page.locator('[data-bloc="details"]').boundingBox();
  expect(Math.abs(resume.y - details.y)).toBeLessThan(2);
  expect(details.x).toBeGreaterThan(resume.x + resume.width);
  await expect(page.locator('[data-bloc="details"] .af-cadenas')).toHaveCount(2);
  await expect(page.locator('[data-bloc="resume"] .ech-lien-or')).toHaveText(['Renouveler', 'Retirer']);
  await expect(page.locator('[data-bloc="fichiers"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-bloc="historique"] tbody tr')).toHaveCount(2);
  await theme(page, 'clair');
  await page.screenshot({ path: join(DOSSIER, 'B10-fiche-pleine-clair.png'), fullPage: true, animations: 'disabled' });
  await theme(page, 'sombre');
  await page.screenshot({ path: join(DOSSIER, 'B10-fiche-pleine-sombre.png'), fullPage: true, animations: 'disabled' });
});

test('B19 « Véhicules et matériel » au gabarit des listes : onglet principal, filtres, colonnes, tri par en-tête, adresse', async ({ page }) => {
  await ouvrir(page, 'echeances/materiel');
  await expect(page.locator('[data-principal="materiel"]')).toBeVisible();
  await expect(page.locator('[data-role="phrase-liste"] strong')).toHaveText(['2', 'prochaine échéance']);
  await expect(page.getByRole('button', { name: 'Colonnes', exact: true })).toBeVisible();
  await theme(page, 'clair');
  await capturer(page, 'B19-liste-materiel');
  const tableau = page.locator('.tableau-materiel tbody tr');
  await page.locator('.tableau-materiel th[data-colonne="nom"] button.tri').click();
  await expect(tableau.first()).toContainText('Dépôt 1');
  await expect(page).toHaveURL(/tri=nom/);
  await page.locator('.tableau-materiel th[data-colonne="type"] .entete-colonne button').last().click();
  await fenetre(page).getByRole('checkbox', { name: 'Véhicule' }).check();
  await fenetre(page).getByRole('button', { name: /Appliquer/ }).click();
  await expect(tableau).toHaveCount(1);
  await expect(page).toHaveURL(/type=vehicule/);
  await page.reload();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await expect(tableau).toHaveCount(1);
});

test('B7 les refus du serveur se lisent sous le champ : date manquante, échéance déjà en cours', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await ouvrirAjout(page);
  await choisirDocument(page, 'Assurance', 'Assurance B');
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="date"]')).toHaveText('Donne une date de fin, ou coche « sans fin ».');
  await capturer(page, 'B7-date-obligatoire');
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2030');
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="document"]')).toHaveText('Une échéance est déjà en cours pour ce document : corrige-la ou renouvelle-la.');
  await capturer(page, 'B7-deja-en-cours');
  expect(await page.evaluate(() => window.__refus.map((r) => r.code))).toEqual(['date_fin_obligatoire', 'deja_en_cours']);
});

test('B16 module éteint ou réservé : la phrase du serveur, jamais « Reconnecte-toi »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { refus: { lire_liste: { statut: 403, code: 'module_eteint', message: 'Le module Échéances n’est pas allumé dans cet espace.' } } });
  await expect(page.locator('[data-etat="refus"]')).toHaveText('Le module Échéances n’est pas allumé dans cet espace.');
  await expect(page.locator('body')).not.toContainText('Reconnecte-toi');
});

test('une vue enregistrée ne range ni la recherche ni le filtre « Concerne » (un nom de personne)', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/echeances/liste?concerne=Nomprive&q=Motprive'; });
  await expect(page).toHaveURL(/concerne=Nomprive/);
  await attendreCalme(page);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Ma vue');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const ecrits = () => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'enregistrer_preference_personne').map((a) => a.corps.p_contenu));
  await expect.poll(async () => (await ecrits()).length).toBe(1);
  const [contenu] = await ecrits();
  expect(contenu.etat.filtresAjoutes.concerne).toBe('');
  expect(contenu.etat.recherche).toBe('');
  expect(JSON.stringify(contenu)).not.toMatch(/Nomprive|Motprive/);
});

test('catalogue illisible : la note est cachée sur la fiche et après « Créer un nouveau document »', ATTENDUES, async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjout(page);
  await champDocument(page).fill('zzz');
  await page.getByRole('option', { name: /Créer « zzz »/ }).click();
  await page.evaluate(() => { window.__faux.panne = ['lire_catalogue']; });
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(champDocument(page)).toHaveValue('zzz');
  await expect(fenetre(page).locator('[data-champ="note"]')).toBeHidden();
  await fenetre(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await lignes(page).first().locator('a').first().click();
  await expect(page.locator('[data-role="fiche-titre"]')).toBeVisible();
  await expect(page.locator('[data-action="modifier-rappel"]')).toBeVisible();
  await expect(page.locator('[data-action="modifier-note"]')).toHaveCount(0);
});

test('un PDF ouvert puis l’écran quitté : l’adresse temporaire est rendue', async ({ page }) => {
  await page.addInitScript(() => {
    window.__adresses = { crees: [], rendues: [] };
    const creer = URL.createObjectURL.bind(URL);
    const rendre = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { const u = creer(b); if (b.type === 'application/pdf') window.__adresses.crees.push(u); return u; };
    URL.revokeObjectURL = (u) => { window.__adresses.rendues.push(u); rendre(u); };
  });
  await ouvrir(page);
  await lignes(page).filter({ hasText: 'Attestation A' }).locator('a').first().click();
  await page.locator('[data-action="ouvrir-fichier"]').first().click();
  await expect.poll(() => page.evaluate(() => window.__adresses.crees.length)).toBe(1);
  await page.evaluate(() => { location.hash = '#/echeances/liste'; });
  await expect.poll(() => page.evaluate(() => window.__adresses.crees.every((u) => window.__adresses.rendues.includes(u)))).toBe(true);
});

test('« Créer un nouveau document » : « Ce document concerne » habillé comme les autres champs', async ({ page }) => {
  await ouvrir(page);
  await ouvrirAjout(page);
  await champDocument(page).fill('zzz');
  await page.getByRole('option', { name: /Créer « zzz »/ }).click();
  const cadre = fenetre(page).locator('fieldset');
  await expect(cadre).toHaveCSS('border-top-width', '0px');
  await expect(cadre).toHaveCSS('padding-left', '0px');
  await capturer(page, 'creer-document');
});

test('aucun bouton jaune en haut des listes : « + Nouveau » est la seule porte, le bouton du milieu d’une liste vide reste', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await expect(lignes(page)).toHaveCount(4);
  await expect(page.locator('[data-action="ajouter-echeance"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/echeances/materiel'; });
  await expect(page.locator('.tableau-materiel tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-action="ajouter-materiel"]')).toHaveCount(0);
  await capturer(page, 'sans-bouton-jaune');
  await nouveau(page, 'Véhicule ou matériel');
  await fenetre(page).getByLabel('Nom', { exact: true }).fill('Remorque 9');
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.locator('.tableau-materiel')).toContainText('Remorque 9');
});

test('listes vides : le bouton du milieu ouvre la création', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes', { fiches: [], objets: [] });
  await page.locator('[data-etat="vide"] [data-action="ajouter-echeance"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Ajouter une échéance' })).toBeVisible();
  await fenetre(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.evaluate(() => { location.hash = '#/echeances/materiel'; });
  await page.locator('[data-etat="vide"] [data-action="ajouter-materiel"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Créer un véhicule ou un matériel' })).toBeVisible();
});

const ADRESSES = 'Adresses qui le reçoivent';
const reglage = (x = {}) => ({ courriel: { courriel_actif: false, adresses: [], branche: true, dernier_envoi_le: null, ...x } });
async function ouvrirRappel(page, options = {}) {
  await ouvrir(page, 'reglages/echeances', options);
  const bloc = page.locator('[data-role="courriel-echeances"]');
  await expect(bloc).toBeVisible();
  await expect(bloc).toHaveAttribute('data-ouvert', '1');   // déplié, comme le dessin
  return { bloc, champ: bloc.getByRole('textbox', { name: ADRESSES }), bouton: bloc.getByRole('switch') };
}
const reglages = (page) => appels(page, 'regler_courriel');

test('E4-6 E4-6bis rappel : éteint, puis l’interrupteur envoie ce qui est écrit, en un seul appel', async ({ page }) => {
  const { bloc, champ, bouton } = await ouvrirRappel(page);
  await expect(bloc).toContainText('· éteint');
  await expect(bloc).toContainText('Éteint : rien ne part. L’e-mail ne cite aucun salarié.');
  await expect(champ).toHaveAttribute('placeholder', 'bureau@exemple.fr');
  await expect(page.locator('#reglages-echeances-courriel + #reglages-echeances-sauvegarde')).toBeVisible();   // avant « Sauvegarde »
  await bloc.scrollIntoViewIfNeeded();
  await capturer(page, 'E4-6-eteint');
  await champ.fill('Bureau@exemple.fr, chef@exemple.fr');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-checked', 'true');
  await expect(champ).toHaveValue('bureau@exemple.fr, chef@exemple.fr');
  await expect(bloc).toContainText('· allumé');
  await expect(bloc).toContainText('Il part le lundi vers 7 h.');
  await expect(bloc).toContainText('Aucun envoi pour l’instant.');
  expect(await reglages(page)).toEqual([{ actif: true, adresses: ['Bureau@exemple.fr', 'chef@exemple.fr'], confirme: true }]);
  await capturer(page, 'E4-6-allume');
});

test('E4-6bis rappel : Entrée puis sortie du champ, un seul appel ; sortie seule, un appel', async ({ page }) => {
  const { champ } = await ouvrirRappel(page);
  await champ.fill('a@exemple.fr');
  await champ.press('Enter');
  await champ.blur();
  await expect(champ).toHaveValue('a@exemple.fr');
  await expect.poll(async () => (await reglages(page)).length).toBe(1);
  await champ.fill('a@exemple.fr, b@exemple.fr');
  await champ.blur();
  await expect.poll(async () => (await reglages(page)).length).toBe(2);
  await attendreCalme(page);
  expect((await reglages(page))[1]).toEqual({ actif: false, adresses: ['a@exemple.fr', 'b@exemple.fr'], confirme: true });
});

test('E4-6 rappel : adresse refusée, rien ne s’allume et la saisie reste', ATTENDUES, async ({ page }) => {
  const { bloc, champ, bouton } = await ouvrirRappel(page);
  await champ.fill('pas-une-adresse');
  await bouton.click();
  await expect(bloc.locator('[data-erreur="adresses-rappel"]')).toHaveText('Vérifie les adresses e-mail (10 au plus).');
  await expect(bouton).toHaveAttribute('aria-checked', 'false');
  await expect(champ).toHaveValue('pas-une-adresse');
  await capturer(page, 'E4-6-refusee');
});

test('E4-6 rappel : pas branché (grisé), et on peut éteindre un rappel déjà allumé', async ({ page }) => {
  const { bloc, bouton } = await ouvrirRappel(page, reglage({ branche: false }));
  await expect(bloc).toContainText('L’envoi n’est pas encore branché dans cet espace.');
  await expect(bouton).toBeDisabled();
  await capturer(page, 'E4-6-pas-branche');
  await page.evaluate(() => { Object.assign(window.__faux.courriel, { courriel_actif: true, adresses: ['a@exemple.fr'] }); location.hash = '#/echeances/liste'; });
  await expect(lignes(page).first()).toBeVisible();
  await page.evaluate(() => { location.hash = '#/reglages/echeances'; });
  await expect(bouton).toHaveAttribute('aria-checked', 'true');
  await expect(bloc).toContainText('L’envoi n’est pas encore branché dans cet espace.');
  await expect(bloc).not.toContainText('Il part le lundi');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-checked', 'false');
  await expect(bouton).toBeDisabled();
});

test('E4-6 rappel : allumé sans adresse (orange), dernier envoi daté, lecture en échec', ATTENDUES, async ({ page }) => {
  const { bloc, champ } = await ouvrirRappel(page, reglage({ courriel_actif: true, dernier_envoi_le: '2026-12-21T06:05:00Z' }));
  await expect(bloc.locator('[data-role="sans-adresse"]')).toHaveText('Ajoute au moins une adresse : sans elle, rien ne part.');
  await capturer(page, 'E4-6-sans-adresse');
  await champ.fill('a@exemple.fr');
  await champ.press('Enter');
  await expect(bloc.locator('[data-role="dernier-envoi"]')).toHaveText('Dernier envoi : 21/12/2026');
  await page.evaluate(() => { window.__faux.panne = ['lire_reglages']; location.hash = '#/echeances/liste'; });
  await expect(lignes(page).first()).toBeVisible();
  await page.evaluate(() => { location.hash = '#/reglages/echeances'; });
  await expect(bloc.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await page.evaluate(() => { window.__faux.panne = []; });
  await bloc.getByRole('button', { name: 'Réessayer' }).click();
  await expect(champ).toHaveValue('a@exemple.fr');
});

test('E4-6bis rappel : éteindre puis changer les adresses sans attendre ne rallume pas', async ({ page }) => {
  const { champ, bouton } = await ouvrirRappel(page, { ...reglage({ courriel_actif: true, adresses: ['a@exemple.fr'] }), lent: ['regler_courriel'] });
  await bouton.click();
  await champ.fill('b@exemple.fr');
  await champ.press('Enter');
  await expect.poll(async () => (await reglages(page)).length).toBe(2);
  await attendreCalme(page);
  await expect(bouton).toHaveAttribute('aria-checked', 'false');
  await expect(champ).toHaveValue('b@exemple.fr');
  expect((await reglages(page)).map((c) => c.actif)).toEqual([false, false]);
  await expect.poll(() => page.evaluate(() => window.__faux.courriel)).toMatchObject({ courriel_actif: false, adresses: ['b@exemple.fr'] });
});

test('E4-6 rappel : éteindre passe même avec une adresse fausse dans le champ', ATTENDUES, async ({ page }) => {
  const { bloc, champ, bouton } = await ouvrirRappel(page, reglage({ courriel_actif: true, adresses: ['a@exemple.fr'] }));
  await champ.fill('pas-une-adresse');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-checked', 'false');
  await expect(bloc.locator('[data-erreur="adresses-rappel"]')).toHaveText('Vérifie les adresses e-mail (10 au plus).');
  await expect(champ).toHaveValue('pas-une-adresse');
  expect((await reglages(page))[0]).toEqual({ actif: false, adresses: ['a@exemple.fr'], confirme: true });
  expect(await page.evaluate(() => window.__faux.courriel)).toMatchObject({ courriel_actif: false, adresses: ['a@exemple.fr'] });
});

// Deux clics avant que la fenêtre ne soit là (elle attend le serveur) : le geste ne doit pas être doublé.
const deuxClics = (cible) => cible.evaluate((b) => { b.click(); b.click(); });

test('D1 un double clic sur un matériel n’ouvre qu’une fenêtre (la seconde remettait les anciennes valeurs)', async ({ page }) => {
  await ouvrir(page, 'echeances/materiel', { lent: ['lire_liste'] });
  const nom = page.locator('.tableau-materiel').getByRole('button', { name: 'Utilitaire 1', exact: true });
  await expect(nom).toBeVisible();
  await deuxClics(nom);
  await expect(fenetre(page)).toBeVisible();
  await page.waitForTimeout(900); // le temps qu'une seconde fenêtre arrive
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await fenetre(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await nom.click(); // fermée, elle se rouvre
  await expect(fenetre(page)).toBeVisible();
});

test('D2 un double clic sur « Renouveler » n’ouvre qu’une fenêtre', async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { lent: ['lire_catalogue'] });
  await lignes(page).first().click();
  const bouton = page.locator('[data-action="renouveler"]');
  await expect(bouton).toBeVisible();
  await deuxClics(bouton);
  await expect(fenetre(page)).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await fenetre(page).getByRole('button', { name: 'Annuler', exact: true }).click();
  await bouton.click();
  await expect(fenetre(page)).toBeVisible();
});

test('D3 nouvelle famille créée puis document refusé : « Créer » se rejoue sans « Une famille porte déjà ce nom »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { refus: { creer_document: { statut: 500, code: 'panne', message: 'Panne.' } } });
  await ouvrirAjout(page);
  await champDocument(page).fill('Contrôle du portail');
  await page.getByRole('option', { name: /Créer « Contrôle du portail »/ }).click();
  await fenetre(page).getByLabel('Famille', { exact: true }).selectOption('+');
  await fenetre(page).getByLabel('Nom de la famille').fill('Bâtiment');
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(fenetre(page)).toContainText('La base a un souci');
  await page.evaluate(() => { window.__faux.refus = {}; });
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1); // la fenêtre du document est fermée, reste « Ajouter une échéance »
  await expect(fenetre(page).locator('[data-role="famille-choisie"]')).toHaveText('Famille : Bâtiment');
  expect(await appels(page, 'creer_famille')).toHaveLength(1);
});
