// Module « Visites », écrans du bureau (PR A) sur le faux serveur `visitesBase`. Un test nommé par le numéro du critère. Données inventées.
// Ne prouve que l'écran : « caché jamais effacé » et le numéro des visites sont prouvés par les essais de la base (214).
// Captures dans CAPTURES_VISITES, sinon tests/e2e/captures/visites/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxVisites, visite, uid, ELEMENTS, NOM_PDF } from './_faux-visites.js';

const DOSSIER = process.env.CAPTURES_VISITES || fileURLToPath(new URL('./captures/visites/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
test.use({ viewport: { width: 1280, height: 900 } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };

const VISITES = () => [
  visite(1, { client_nom: 'Société Exemple', adresse: '12 rue des Lilas, Paris', numero: 2, nb_photos: 5 }),
  visite(2, { client_nom: 'Copropriété Les Tilleuls', etat: 'relue', nb_photos: 8 }),
  visite(3, { client_nom: 'Garage Exemple', adresse: null, faite_par: 'autre@exemple.test', nb_photos: 0, nb_textes: 2 }),
];

async function ouvrir(page, { route = 'visites/liste', modules = ['visites'], fiche = {}, email = JEROME, visites = VISITES(), ...faux } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules, ...fiche } });
  const serveur = await poserFauxVisites(page, { visites, ...faux });
  await connecter(page, email, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  return serveur;
}
const lignes = (page) => page.locator('.tableau-visites tbody tr');
const entrees = (page) => page.locator('.menu .menu-entree[data-chemin^="visites"]');
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const texte = (page, n = 0) => page.locator('textarea.vis-texte').nth(n);
const corrections = (appels) => appels.filter((a) => a.action === 'corriger_texte');

test('VB-1 interrupteur éteint : ni menu ni écran, même par l’adresse tapée', async ({ page }) => {
  const { appels } = await ouvrir(page, { modules: ['devis'] });
  await expect(entrees(page)).toHaveCount(0);
  await expect(page.locator('.page-visites')).toHaveCount(0);
  expect(appels).toEqual([]);
});

test('VB-3 témoin : rien de réservé, le second compte a le menu et la liste', async ({ page }) => {
  await ouvrir(page, { modules: ['visites', 'devis'], fiche: { modules_jerome_seul: [] }, email: CHARLES });
  await expect(entrees(page)).toHaveCount(1);
  await expect(lignes(page)).toHaveCount(3);
});

for (const reserve of ['visites', 'affaires']) {
  test(`VB-3 réserve « ${reserve} » : un autre compte n’a ni menu ni écran, le titulaire les a`, async ({ page }) => {
    const { appels } = await ouvrir(page, { modules: ['visites', 'devis'], fiche: { modules_jerome_seul: [reserve] }, email: CHARLES });
    await expect(entrees(page)).toHaveCount(0);
    await expect(page.locator('.page-visites')).toHaveCount(0);
    expect(appels).toEqual([]);
  });
  test(`VB-3 réserve « ${reserve} » : le titulaire`, async ({ page }) => {
    await ouvrir(page, { modules: ['visites', 'devis'], fiche: { modules_jerome_seul: [reserve] } });
    await expect(entrees(page)).toHaveCount(1);
    await expect(lignes(page)).toHaveCount(3);
  });
}

test('VB-4 VB-2 VB-6 la liste, dessin 4 : menu, colonnes, compte, pied, état, adresse manquante', async ({ page }) => {
  await ouvrir(page, { modules: ['visites', 'devis'] });
  await expect(page.locator('.menu .menu-entree[data-chemin^="devis/"], .menu .menu-entree[data-chemin="visites/liste"], .menu .menu-entree[data-chemin="crm/personnes"]')).toContainText(['Devis', 'Clients', 'Visites', 'Relances', 'Statistiques']);
  await expect(page.getByRole('heading', { name: 'Visites', level: 1 })).toBeVisible();
  await expect(page.locator('.tableau-visites thead button.tri')).toHaveText(['Date', 'Client', 'Adresse', 'Visite', 'Faite par', 'Contenu', 'État']);
  await expect(page.locator('[data-role="nombre-visites"]')).toHaveText('3 visites');
  await expect(page.locator('[data-role="pied-liste"]')).toHaveText('1 à 3 sur 3 éléments');
  await expect(page.getByLabel('Période', { exact: true })).toHaveValue('mois');
  const garage = lignes(page).filter({ hasText: 'Garage Exemple' });
  await expect(garage.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(garage).toContainText('autre@exemple.test');
  await expect(garage).toContainText('2 textes');
  await expect(lignes(page).first()).toContainText('Jérôme');
  await expect(page.locator('.bouton-principal', { hasText: 'Nouvelle visite' })).toHaveCount(0);
  await capturer(page, 'VB-4-liste-sombre');
  await theme(page, 'clair');
  await capturer(page, 'VB-4-liste-clair');
});

test('VB-5 recherche, filtres, tri, période', async ({ page }) => {
  const { appels } = await ouvrir(page, { visites: [...VISITES(), visite(4, { client_nom: 'Ancien Client', jour: '2020-01-05' })] });
  await expect(lignes(page)).toHaveCount(3);
  await page.getByPlaceholder('Client ou adresse').fill('lilas');
  await expect(lignes(page)).toHaveCount(1);
  await expect(page).toHaveURL(/q=lilas/);
  await page.getByPlaceholder('Client ou adresse').fill('');
  for (const colonne of ['jour', 'client', 'adresse', 'numero', 'faite_par', 'contenu', 'etat']) {
    const th = page.locator(`.tableau-visites th[data-colonne="${colonne}"]`);
    await th.locator('button.tri').click();
    await expect(th).toHaveAttribute('aria-sort', /ascending|descending/);
  }
  await page.locator('.tableau-visites th[data-colonne="etat"] [data-action="filtrer-colonne"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Relue' }).check();
  await capturer(page, 'VB-5-filtres');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await page.getByPlaceholder('Client ou adresse').fill('zzz');
  await expect(page.locator('[data-etat="sans-resultat"]')).toContainText('Aucune visite ne correspond');
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(3);
  await page.getByLabel('Période', { exact: true }).selectOption('tout');
  await expect(lignes(page)).toHaveCount(4);
  expect(appels.at(-1).jour_debut).toBeUndefined();
});

test('VB-5 au-delà de 200 visites : 201 affichées, deuxième lecture avec `decalage` 200', async ({ page }) => {
  const { appels } = await ouvrir(page, { visites: Array.from({ length: 201 }, (_, i) => visite(i + 1)) });
  await expect(page.locator('[data-role="nombre-visites"]')).toHaveText('201 visites');
  expect(appels.filter((a) => a.action === 'lister_visites').map((a) => a.decalage ?? 0)).toEqual([0, 200]);
});

test('VB-7 Retour : mêmes filtres, même tri, même hauteur', async ({ page }) => {
  await ouvrir(page, { visites: Array.from({ length: 60 }, (_, i) => visite(i + 1)) });
  await page.getByPlaceholder('Client ou adresse').fill('rue');
  await page.locator('.tableau-visites th[data-colonne="numero"] button.tri').click();
  const ligne = lignes(page).nth(45);
  await ligne.scrollIntoViewIfNeeded();
  const hauteur = () => page.evaluate(() => [...document.querySelectorAll('*')].reduce((m, e) => Math.max(m, e.scrollTop), window.scrollY));
  const avant = await hauteur();
  expect(avant).toBeGreaterThan(200);
  await ligne.locator('td[data-colonne="numero"]').click();
  await expect(page.locator('.page-visite h1')).toBeVisible();
  await page.locator('[data-action="retour"]').click();
  await expect(lignes(page)).toHaveCount(60);
  await expect(page.getByPlaceholder('Client ou adresse')).toHaveValue('rue');
  await expect(page.locator('.tableau-visites th[data-colonne="numero"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect.poll(hauteur).toBe(avant);
});

test('VB-8 VB-9 le compte rendu, dessin 5 : page de garde et blocs', async ({ page }) => {
  await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await expect(page.locator('.page-visite h1')).toHaveText('Société Exemple · visite n° 2');
  await expect(page.locator('.page-visite .page-tete [data-role="etat"]')).toHaveText('À relire');
  const garde = page.locator('[data-role="page-de-garde"]');
  await expect(garde.locator('h2')).toHaveText('Compte rendu de visite n° 2');
  await expect(garde.locator('[data-ligne="client"] dd')).toHaveText('Société Exemple');
  await expect(garde.locator('[data-ligne="faite-par"] dd')).toHaveText('Jérôme');
  await expect(garde.locator('[data-ligne="adresse"] dd')).toContainText('12 rue des Lilas');
  await expect(garde.getByLabel('Demande')).toHaveValue('en_cours');
  const blocs = page.locator('[data-role="bloc"]');
  await expect(blocs).toHaveCount(2);
  await expect(blocs.nth(0).locator('img')).toHaveCount(3);
  await expect(blocs.nth(1).locator('img')).toHaveCount(2);
  await expect(page.locator('.page-visite .bouton-principal')).toHaveText(['Télécharger le PDF']); // PR B : le seul bouton jaune
  await capturer(page, 'VB-8-compte-rendu-sombre');
  await texte(page).focus();
  await capturer(page, 'VB-8-texte-en-cours');
  await theme(page, 'clair');
  await capturer(page, 'VB-8-compte-rendu-clair');
});

test('VB-10 corriger un texte : envoyé en quittant le champ ; vide refusé ; inchangé non envoyé', async ({ page }) => {
  const { appels } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await texte(page).focus();
  await page.locator('.page-visite h1').click();
  expect(corrections(appels)).toEqual([]);
  await texte(page).fill('Texte corrigé <b>sur place</b>');
  await page.locator('.page-visite h1').click();
  const avant = ELEMENTS()[3].texte;
  await expect.poll(() => corrections(appels)).toEqual([{ action: 'corriger_texte', element_id: uid(904), texte: 'Texte corrigé <b>sur place</b>', texte_avant: avant }]);
  await expect(page.locator('[data-role="blocs"] b')).toHaveCount(0);
  await texte(page).fill('   ');
  await page.locator('.page-visite h1').click();
  await expect(texte(page)).toHaveValue('Texte corrigé <b>sur place</b>');
  await expect(page.locator('[data-erreur="texte"]').first()).toContainText('ne peut pas être vide');
  expect(corrections(appels)).toHaveLength(1);
  await texte(page, 1).fill('Parti en quittant la page');
  await page.locator('[data-action="retour"]').click();
  await expect.poll(() => corrections(appels).map((a) => a.texte)).toContain('Parti en quittant la page');
});

test('VB-12 demande et adresse', async ({ page }) => {
  const { appels } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await page.getByLabel('Demande').selectOption('acceptee');
  await expect.poll(() => appels.filter((a) => a.action === 'modifier_demande')).toEqual([{ action: 'modifier_demande', demande_id: uid(501), etat: 'acceptee' }]);
  await page.locator('[data-action="modifier-adresse"]').click();
  await page.getByRole('textbox', { name: 'Adresse de la visite' }).fill('3 place du Test');
  await capturer(page, 'VB-12-adresse');
  await page.getByRole('textbox', { name: 'Adresse de la visite' }).press('Enter');
  await expect(page.locator('[data-ligne="adresse"] dd')).toContainText('3 place du Test');
  expect(appels.at(-1)).toEqual({ action: 'modifier_demande', demande_id: uid(501), adresse: '3 place du Test' });
});

test('VB-13a « … » : Marquer comme relue', async ({ page }) => {
  const { appels } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await page.locator('[data-action="plus"]').click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await capturer(page, 'VB-13a-menu');
  await page.getByRole('menuitem', { name: 'Marquer comme relue' }).click();
  await expect(page.locator('.page-visite .page-tete [data-role="etat"]')).toHaveText('Relue');
  expect(appels.at(-1)).toEqual({ action: 'marquer_relue', visite_id: uid(1) });
  await page.locator('[data-action="plus"]').click();
  await expect(page.getByRole('menuitem', { name: 'Marquer comme relue' })).toBeDisabled();
});

test('VB-V1 aucune visite du tout', async ({ page }) => {
  await ouvrir(page, { visites: [] });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucune visite pour l’instant.');
  await capturer(page, 'VB-V1-vide');
});

test('VB-V2 aucune visite sur la période : on propose de tout voir', async ({ page }) => {
  await ouvrir(page, { visites: [visite(1, { jour: '2020-01-05' })] });
  await expect(page.locator('[data-etat="vide-periode"]')).toContainText('Aucune visite sur cette période.');
  await capturer(page, 'VB-V2-periode-vide');
  await page.locator('[data-action="toute-la-periode"]').click();
  await expect(lignes(page)).toHaveCount(1);
});

test('VB-V3 visite sans élément restant', async ({ page }) => {
  await ouvrir(page, { route: `visites/visite/${uid(1)}`, elements: [] });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Ce compte rendu est vide.');
  await expect(page.locator('[data-role="page-de-garde"]')).toBeVisible();
});

test('VB-E1 liste illisible : message et « Réessayer », jamais « aucune visite »', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { panne: { lister_visites: true } });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les visites n’ont pas pu être lues.');
  await expect(page.getByText('Aucune visite')).toHaveCount(0);
  await capturer(page, 'VB-E1-liste-illisible');
  etat.panne = {};
  await page.locator('[data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(3);
});

test('VB-E2 visite introuvable', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { route: `visites/visite/${uid(77)}` });
  await expect(page.locator('[data-etat="introuvable"]')).toHaveText('Visite introuvable.');
  await expect(page.locator('[data-action="retour"]')).toBeVisible();
});

test('VB-E3 photo illisible : sa case le dit, le reste s’affiche', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}`, photoEnPanne: new Set([uid(902)]) });
  await expect(page.getByText('Photo illisible')).toBeVisible();
  await expect(page.locator('.vis-photo img')).toHaveCount(4);
  await capturer(page, 'VB-E3-photo-illisible');
  etat.photoEnPanne.clear();
  await page.locator('[data-action="reessayer-photo"]').click();
  await expect(page.locator('.vis-photo img')).toHaveCount(5);
});

test('VB-E4 écriture refusée : le texte tapé reste, message rouge', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { route: `visites/visite/${uid(1)}`, panne: { corriger_texte: true, modifier_demande: true } });
  await texte(page).fill('Mon texte tapé');
  await page.locator('.page-visite h1').click();
  await expect(page.locator('[data-erreur="texte"]').first()).toContainText('Pas enregistré.');
  await expect(texte(page)).toHaveValue('Mon texte tapé');
  await page.locator('[data-action="modifier-adresse"]').click();
  await page.getByRole('textbox', { name: 'Adresse de la visite' }).fill('Adresse tapée');
  await page.locator('[data-action="enregistrer"]').click();
  await expect(page.locator('[data-erreur="adresse"]')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Adresse de la visite' })).toHaveValue('Adresse tapée');
  await capturer(page, 'VB-E4-ecriture-refusee');
});

test('VB-E0 base pas branchée : le message du serveur, en clair', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: { lister_visites: { code: 'pas_branchee', message: 'La base n’est pas encore branchée.' } } });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('La base n’est pas encore branchée.');
});

test('VB-10 texte changé ailleurs : message, le texte tapé reste', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await expect(texte(page)).toBeVisible();
  etat.elements[3].texte = 'Changé par ailleurs';
  await texte(page).fill('Mon texte');
  await page.locator('.page-visite h1').click();
  await expect(page.locator('[data-erreur="texte"]').first()).toContainText('a changé entre-temps');
  await expect(texte(page)).toHaveValue('Mon texte');
});

test('VB-14 « Télécharger le PDF » : fichier au bon nom, puis « Relue »', async ({ page }) => {
  const { appels, etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await texte(page).fill('Parti juste avant le PDF');
  const attendu = page.waitForEvent('download');
  await page.locator('[data-action="pdf"]').click();
  expect((await attendu).suggestedFilename()).toBe(NOM_PDF);
  await expect(page.locator('.page-visite .page-tete [data-role="etat"]')).toHaveText('Relue');
  expect(etat.pdf).toEqual([{ visite_id: uid(1) }]);
  expect(appels.filter((a) => ['corriger_texte', 'marquer_relue'].includes(a.action)).map((a) => a.action)).toEqual(['corriger_texte', 'marquer_relue']);
  await capturer(page, 'VB-14-pdf-telecharge');
});

test('VB-E5 PDF en échec : message, bouton réactivé, la visite reste « À relire »', ATTENDUES, async ({ page }) => {
  const { appels, etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}`, panne: { pdf: { code: 'pdf_trop_lourd', message: 'Ce compte rendu a trop de photos pour un PDF.' } } });
  await page.locator('[data-action="pdf"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'trop de photos' })).toBeVisible();
  await expect(page.locator('[data-action="pdf"]')).toBeEnabled();
  await expect(page.locator('.page-visite .page-tete [data-role="etat"]')).toHaveText('À relire');
  expect(appels.filter((a) => a.action === 'marquer_relue')).toEqual([]);
  etat.panne = {};
});

test('VB-E5 PDF reçu mais marquage refusé : le fichier reste, message clair, « À relire »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { route: `visites/visite/${uid(1)}`, panne: { marquer_relue: true } });
  const attendu = page.waitForEvent('download');
  await page.locator('[data-action="pdf"]').click();
  await attendu;
  await expect(page.locator('.toast').filter({ hasText: 'reste « À relire »' })).toBeVisible();
  await expect(page.locator('.page-visite .page-tete [data-role="etat"]')).toHaveText('À relire');
});

test('VB-17 « Voir le texte d’origine », dessin 7 : seulement sous un texte corrigé, déplié puis masqué, en lecture seule', async ({ page }) => {
  const { appels } = await ouvrir(page, { route: `visites/visite/${uid(1)}`, origines: { [uid(908)]: 'alors la fenêtre faut la remplacer' } });
  const liens = page.locator('[data-action="texte-origine"]');
  await expect(liens).toHaveText(['Voir le texte d’origine']);
  await expect(page.locator('[data-role="bloc"]').nth(1).locator('[data-action="texte-origine"]')).toHaveCount(1);
  await liens.click();
  await expect(page.locator('.vis-citation')).toContainText('alors la fenêtre faut la remplacer');
  await expect(page.locator('.vis-citation textarea, .vis-citation input, .vis-citation [contenteditable]')).toHaveCount(0);
  await capturer(page, 'VB-17-texte-origine-sombre');
  await theme(page, 'clair');
  await capturer(page, 'VB-17-texte-origine-clair');
  await page.getByRole('button', { name: 'Masquer le texte d’origine' }).click();
  await expect(page.locator('.vis-citation')).toHaveCount(0);
  expect(appels.filter((a) => a.action === 'lire_texte_origine')).toHaveLength(1);
  // Un texte que l'on corrige gagne son lien tout de suite.
  await texte(page).fill('Texte retouché');
  await page.locator('.page-visite h1').click();
  await expect(liens).toHaveCount(2);
});

test('VB-E6 texte d’origine illisible : message et « Réessayer »', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}`, origines: { [uid(908)]: 'dicté' }, panne: { lire_texte_origine: true } });
  await page.locator('[data-action="texte-origine"]').click();
  await expect(page.locator('[data-erreur="origine"]')).toHaveText('Le texte d’origine n’a pas pu être lu.');
  etat.panne = {};
  await page.locator('[data-action="reessayer-origine"]').click();
  await expect(page.locator('.vis-citation')).toContainText('dicté');
});

test('VB-E5 texte pas enregistré : pas de PDF, un message le dit', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}`, panne: { corriger_texte: true } });
  await texte(page).fill('Mon texte tapé');
  await page.locator('[data-action="pdf"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Un texte n’est pas enregistré' })).toBeVisible();
  await expect(page.locator('[data-action="pdf"]')).toBeEnabled();
  expect(etat.pdf).toEqual([]);
});

test('VB-E5 texte vidé : pas de PDF avec l’ancien texte ; l’ancien revenu à l’écran, le clic suivant passe', async ({ page }) => {
  const { etat } = await ouvrir(page, { route: `visites/visite/${uid(1)}` });
  await texte(page).fill('');
  await page.locator('[data-action="pdf"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Un texte n’est pas enregistré' })).toBeVisible();
  await expect(texte(page)).toHaveValue(ELEMENTS()[3].texte);
  await expect(page.locator('[data-erreur="texte"]').first()).toContainText('ne peut pas être vide');
  await expect(page.locator('[data-action="pdf"]')).toBeEnabled();
  expect(etat.pdf).toEqual([]);
  const attendu = page.waitForEvent('download');
  await page.locator('[data-action="pdf"]').click();
  await attendu;
  expect(etat.pdf).toEqual([{ visite_id: uid(1) }]);
});
