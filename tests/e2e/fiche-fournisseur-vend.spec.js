// PR LF-b (spec 13 « article / pas article », 16/12/2026) : la ligne « Ce fournisseur vend : » du Résumé de la fiche fournisseur, deux ronds (dessin des ronds validé le 16/12).
// Un test par critère (F-1 à F-7, F-3a à F-3g), noms qui commencent par le numéro. Captures dans captures/fiche-fournisseur-vend/ (jamais commitées). Ordinateur seulement.
// Faux réseau : _faux-reseau-factures-onglets.js (colonne `vend`, vue v_fournisseurs_effet_vend, `modifier_fournisseur` avec `vend`). Noms et nombres inventés, aucun prénom.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cliquerStylo } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiche-fournisseur-vend/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });
const NEGOCIATION_VIDE = { negociations: [], totaux: [], calculs: [], factures: [] };
const NOM = 'Fournisseur Exemple Négoce Bâtiment et Distribution Régionale des Essais'; // nom inventé, long : coupé par « … » dans la fenêtre
const PHRASE_ARTICLES = 'Par défaut, toutes les lignes de facture de ce fournisseur comptent comme des articles.';
const PHRASE_AUTRE = 'Par défaut, aucune ligne de facture de ce fournisseur n’apparaît dans la table des articles.';

/** `vend` : la valeur en base du fournisseur fo1 (undefined = jamais renseignée) ; `effet` : sa ligne de v_fournisseurs_effet_vend (null = vue absente, 404). */
async function demarrer(page, { vend, effet = null, theme = null, options = {}, faux = {} } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, negociation: NEGOCIATION_VIDE, ...options });
  await page.addInitScript(({ v, e, f, n }) => {
    window.__faux.fournisseurs[0].nom = n;
    if (v !== undefined) window.__faux.fournisseurs[0].vend = v;
    if (e) window.__faux.effetVend = [{ fournisseur_id: 'fo1', ...e }];
    Object.assign(window.__faux, f);
  }, { v: vend, e: effet, f: faux, n: NOM });
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1' });
  await expect(page.locator('[data-role="fiche"]')).toBeVisible();
  if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  // NG2 (17/12/2026) : « Résumé » (qui porte la ligne « Ce fournisseur vend ») est replié au départ : on l'ouvre pour lire la ligne.
  const resume = page.locator('section[data-role="fiche-bloc-resume"]');
  if ((await resume.getAttribute('data-ouvert')) === '0') await resume.locator('[data-action="basculer-bloc"]').click();
  await expect(resume).toHaveAttribute('data-ouvert', '1');
}
const fiche = (page) => page.locator('[data-role="fiche"]');
const ligne = (page) => fiche(page).locator('[data-ligne="vend"]');
const bouton = (page, choix) => ligne(page).locator(`[data-action="vend-${choix}"]`);
const cadres = (page) => ligne(page).locator('[data-role="vend-explication"]');
const fenetre = (page) => page.locator('.ff-vend-dialogue');
const appelsVend = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/modifier_fournisseur').map((a) => a.corps));
const cadreLigne = async (page) => { const b = await ligne(page).boundingBox(); return { x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 12), width: b.width + 24, height: b.height + 24 }; }; // la ligne seule, sans la barre latérale

test('F-1 « Ce fournisseur vend : » juste après le SIREN, deux ronds (vrais boutons radio avec leur label) l’un sous l’autre, le bon coché, les deux phrases exactes, puis l’exception ; jamais dans « Modifier »', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux' });
  const libelles = await fiche(page).locator('section[data-role="fiche-bloc-resume"] .af-fiche-ligne dt').allTextContents();
  expect(libelles.indexOf('Ce fournisseur vend :')).toBe(libelles.indexOf('SIREN') + 1);
  await expect(ligne(page).locator('input[type="radio"]')).toHaveCount(2);
  await expect(ligne(page).locator('button[data-action^="vend-"], .ff-vend-cadre')).toHaveCount(0); // plus de boutons ni de cadres
  await expect(ligne(page).getByRole('radio', { name: 'Des articles' })).toBeChecked();
  await expect(ligne(page).getByRole('radio', { name: 'Autre chose' })).not.toBeChecked();
  await expect(ligne(page).getByRole('radiogroup', { name: 'Ce fournisseur vend :' })).toBeVisible();
  await expect(cadres(page)).toHaveText([PHRASE_ARTICLES, PHRASE_AUTRE]);
  await expect(ligne(page)).not.toContainText('choix actuel');
  const [b1, b2] = await Promise.all(['materiaux', 'services'].map((c) => bouton(page, c).boundingBox()));
  expect(b2.y).toBeGreaterThan(b1.y + 20); // l'un sous l'autre
  expect(Math.abs(b2.x - b1.x)).toBeLessThan(2);
  await expect(ligne(page).locator('.ff-vend-exception')).toHaveText('Une exception se règle ligne par ligne, au crayon.');
  await capture(page, 'F1-ligne-vend', { clip: await cadreLigne(page) });
  await cliquerStylo(fiche(page), 'nom'); // 20/12/2026 : un stylo par champ (plus de « Modifier ») ; « Ce fournisseur vend » n'a pas de stylo, il se règle par ses ronds
  await expect(fiche(page).locator('[data-action="modifier-champ"][data-champ="vend"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-champ="vend"]')).toHaveCount(0);
  await expect(ligne(page)).toBeVisible();
});

for (const theme of ['clair', 'sombre']) {
  test(`F-2 (${theme}) services : le rond « Autre chose » est coché, l’autre non ; phrases en gris 13 px ; un clic sur le libellé coche aussi (label)`, async ({ page }) => {
    await demarrer(page, { vend: 'services', theme, effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
    await expect(bouton(page, 'services')).toBeChecked();
    await expect(bouton(page, 'materiaux')).not.toBeChecked();
    expect(await cadres(page).first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px');
    await capture(page, `F2-autre-chose-${theme}`, { clip: await cadreLigne(page) });
    await ligne(page).locator('label', { hasText: 'Des articles' }).click();
    await expect(bouton(page, 'materiaux')).toBeChecked();
    expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'materiaux' } }]);
  });
}

for (const theme of ['clair', 'sombre']) {
  test(`F-3a/b vers « Autre chose » (${theme}) : comptes lus à part, fenêtre avec N et M, nom du fournisseur coupé, complet au survol`, async ({ page }) => {
    await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 12, articles_ranges: 3, articles_retires_par_reglage: 0 }, theme });
    await bouton(page, 'services').click();
    await expect(fenetre(page)).toBeVisible();
    await expect(fenetre(page).locator('h2')).toHaveText('Passer ce fournisseur sur « Autre chose » ?');
    await expect(fenetre(page).locator('[data-role="vend-fenetre-nombre"]')).toHaveText('12 lignes déjà reçues de ce fournisseur vont quitter la liste des Articles.');
    await expect(fenetre(page).locator('[data-role="vend-fenetre-note"]')).toHaveText(['3 restent dans la liste : déjà rangées dans un article interne (défais d’abord le rapprochement).',
      'Les lignes dont l’étiquette « Article » a été posée au crayon restent dans la liste.']);
    await expect(fenetre(page).locator('.ff-vend-fournisseur-nom')).toHaveAttribute('title', NOM);
    const coupe = await fenetre(page).locator('.ff-vend-fournisseur-nom').evaluate((e) => e.scrollWidth > e.clientWidth);
    expect(coupe).toBe(true); // coupé par « … », complet au survol
    await expect(fenetre(page).locator('button')).toHaveText(['', 'Annuler', 'Confirmer']);
    const lus = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_fournisseurs_effet_vend').length);
    expect(lus).toBe(1);
    await capture(page, `F3b-fenetre-autre-chose-${theme}`, { clip: await fenetre(page).boundingBox() });
  });
}

test('F-3c vers « Des articles » : « N lignes … vont revenir », et la note grise sur l’étiquette retirée au crayon ; après « Confirmer », la ligne « … revenues · Annuler »', async ({ page }) => {
  await demarrer(page, { vend: 'services', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 1 } });
  await bouton(page, 'materiaux').click();
  await expect(fenetre(page).locator('h2')).toHaveText('Passer ce fournisseur sur « Des articles » ?');
  await expect(fenetre(page).locator('[data-role="vend-fenetre-nombre"]')).toHaveText('1 ligne déjà reçue de ce fournisseur va revenir dans la liste des Articles.');
  await expect(fenetre(page).locator('[data-role="vend-fenetre-note"]')).toHaveText('Les lignes dont l’étiquette « Article » a été retirée au crayon restent hors de la liste.');
  await capture(page, 'F3c-fenetre-des-articles', { clip: await fenetre(page).boundingBox() });
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveText('1 ligne revenue dans la liste des Articles · Annuler');
  await expect(bouton(page, 'materiaux')).toBeChecked();
});

test('F-3d comptes à 0 dans ce sens : pas de fenêtre, le clic enregistre tout de suite (« Réglage enregistré · Annuler »)', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 4 } });
  await bouton(page, 'services').click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveText('Réglage enregistré · Annuler');
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }]);
});

test('F-3e comptes illisibles (vue absente) : la fenêtre s’ouvre quand même avec « Nombre de lignes concernées : – ⓘ », et l’on peut confirmer', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux' });
  await bouton(page, 'services').click();
  const nombre = fenetre(page).locator('[data-role="vend-fenetre-nombre"]');
  await expect(nombre).toContainText('Nombre de lignes concernées :');
  await expect(nombre.locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Pas disponible pour l’instant : le nombre n’a pas pu être compté.');
  await capture(page, 'F3e-fenetre-comptes-illisibles', { clip: await fenetre(page).boundingBox() });
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveText('Réglage enregistré · Annuler');
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }]);
});

test('F-3f « Confirmer » : UN appel modifier_fournisseur { vend }, fiche relue, ligne « N lignes retirées de la liste des Articles · Annuler » qui reste ; « Annuler » de la FENÊTRE : rien n’est envoyé', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 12, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').click();
  await fenetre(page).locator('button', { hasText: 'Annuler' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVend(page)).toEqual([]);
  await expect(bouton(page, 'materiaux')).toBeChecked();
  await expect(bouton(page, 'services')).toBeEnabled();
  await bouton(page, 'services').click();
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  const effet = ligne(page).locator('[data-role="vend-effet"]');
  await expect(effet).toHaveText('12 lignes retirées de la liste des Articles · Annuler');
  await expect(bouton(page, 'services')).toBeChecked();
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }]);
  await capture(page, 'F3f-ligne-retirees-annuler', { clip: await cadreLigne(page) });
  await page.waitForTimeout(1500);
  await expect(effet).toBeVisible(); // pas un message qui s'efface : la ligne reste
});

test('F-3g « Annuler » de la LIGNE : UN appel qui remet la valeur d’avant (null compris), sans fenêtre ; la ligne s’efface ; un clic sur le bouton vert n’envoie rien', async ({ page }) => {
  await demarrer(page, { effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
  await bouton(page, 'services').click({ force: true }); // déjà vert : rien
  await ligne(page).locator('[data-action="vend-annuler"]').click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveCount(0);
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }, { id: 'fo1', champs: { vend: null } }]);
  await expect(bouton(page, 'services')).not.toBeChecked();
  await expect(ligne(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
});

test('F-4 non renseigné : « – ⓘ » (« Pas encore renseigné… »), deux ronds actifs, aucun coché', async ({ page }) => {
  await demarrer(page);
  const manque = ligne(page).locator('.ff-vend-ronds [data-role="donnee-manquante"]');
  await expect(manque.locator('[role="tooltip"]')).toHaveText('Pas encore renseigné : l’IA trie ses lignes une par une.');
  for (const c of ['materiaux', 'services']) { await expect(bouton(page, c)).not.toBeChecked(); await expect(bouton(page, c)).toBeEnabled(); }
  await expect(cadres(page)).toHaveText([PHRASE_ARTICLES, PHRASE_AUTRE]);
  await manque.locator('[data-role="info"]').hover();
  await capture(page, 'F4-non-renseigne-bulle', { clip: await cadreLigne(page) });
});

test('F-4b « les_deux » (jamais écrit par l’écran) : même affichage que non renseigné, avec sa propre bulle', async ({ page }) => {
  await demarrer(page, { vend: 'les_deux' });
  await expect(bouton(page, 'materiaux')).not.toBeChecked();
  await expect(ligne(page).locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Réglé sur « les deux » : l’IA trie ses lignes une par une.');
  await expect(bouton(page, 'services')).not.toBeChecked();
});

test('F-5 refus de l’écriture : phrase rouge (role="alert"), le choix d’avant reste vert, aucune ligne « retirées » ; base sans 110 : « Pas encore installé… »', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', faux: { refusPorte: { code: 'personne_obligatoire', message: 'Seule une personne change ce réglage.' } } });
  await bouton(page, 'services').click();
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  const erreur = ligne(page).locator('[data-role="vend-erreur"]');
  await expect(erreur).toHaveAttribute('role', 'alert');
  await expect(erreur).toHaveText('Seule une personne change ce réglage.');
  await expect(bouton(page, 'materiaux')).toBeChecked();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveCount(0);
  await capture(page, 'F5-refus', { clip: await cadreLigne(page) });
  await page.evaluate(() => { window.__faux.refusPorte = { code: 'champ_non_modifiable', message: 'Ce champ ne change plus après sa création.' }; });
  await bouton(page, 'services').click();
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  await expect(erreur).toHaveText('Pas encore installé dans la base de cette maison.');
});

test('F-6 fiche non modifiable : deux boutons grisés et « Pas encore possible avec cette base. » dessous', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', options: { emailAbsent: true } });
  for (const c of ['materiaux', 'services']) await expect(bouton(page, c)).toBeDisabled();
  await expect(ligne(page).locator('[data-role="vend-raison"]')).toHaveText('Pas encore possible avec cette base.');
});

test('F-6b colonne « vend » illisible : la ligne reste, « – ⓘ » (« Pas disponible pour l’instant… »), sans boutons', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', faux: { vendAbsent: true } });
  await expect(ligne(page).locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Pas disponible pour l’instant : ce réglage n’a pas pu être lu.');
  await expect(ligne(page).locator('button[data-action^="vend-"]')).toHaveCount(0);
});

test('F-7 rien d’autre ne bouge : les autres lignes, les stylos, les blocs ; aucun mot « frais » ni « charge » dans la fiche', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux' });
  const libelles = await fiche(page).locator('.af-fiche-ligne dt').allTextContents();
  for (const l of ['Nom', 'Nom court', 'SIREN', 'SIRET', 'Agence(s)', 'Contacts', 'IBAN', 'Nombre de factures', 'Dernière facture']) expect(libelles).toContain(l);
  await expect(fiche(page).locator('[data-action="modifier-champ"]')).toHaveCount(2); // 20/12/2026 : les stylos de « Nom » et « Nom court » remplacent « Modifier »
  for (const role of ['carte-negociations', 'surcout-fiche', 'factures-fournisseur']) await expect(page.locator(`section[data-role="${role}"]`)).toHaveCount(1);
  expect(await fiche(page).innerText()).not.toMatch(/\b(frais|charges?)\b/i);
  await bouton(page, 'services').click();
  expect(await fenetre(page).innerText()).not.toMatch(/\b(frais|charges?)\b/i);
});

test('F-3a-0 N = 0 et M > 0 : « Aucune ligne ne quitte la liste des Articles. » puis la note M', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 2, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').click();
  await expect(fenetre(page).locator('[data-role="vend-fenetre-nombre"]')).toHaveText('Aucune ligne ne quitte la liste des Articles.');
  await expect(fenetre(page).locator('[data-role="vend-fenetre-note"]').first()).toHaveText('2 restent dans la liste : déjà rangées dans un article interne (défais d’abord le rapprochement).');
});

test('F-3h la ligne « · Annuler » reste quand la fenêtre suivante est annulée ou que l’écriture suivante est refusée ; le focus revient sur le bouton', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 2 } });
  await bouton(page, 'services').click(); // comptes à 0 dans ce sens : enregistré tout de suite
  const effet = ligne(page).locator('[data-role="vend-effet"]');
  await expect(effet).toHaveText('Réglage enregistré · Annuler');
  await bouton(page, 'materiaux').click(); // 2 reviendraient : fenêtre
  await fenetre(page).locator('button', { hasText: 'Annuler' }).click();
  await expect(effet).toHaveText('Réglage enregistré · Annuler');
  await expect(bouton(page, 'materiaux')).toBeFocused();
  await page.evaluate(() => { window.__faux.refusPorte = { code: 'personne_obligatoire', message: 'Seule une personne change ce réglage.' }; });
  await bouton(page, 'materiaux').click();
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click();
  await expect(ligne(page).locator('[data-role="vend-erreur"]')).toBeVisible();
  await expect(effet).toHaveText('Réglage enregistré · Annuler');
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }, { id: 'fo1', champs: { vend: 'materiaux' } }]); // le second, refusé par la porte, ne change rien à l'écran
});

test('F-3i la ligne d’effet est sous les ronds, avant « Une exception se règle… »', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
  const ordre = await ligne(page).locator('.ff-vend > *').evaluateAll((els) => els.map((e) => e.dataset.role || e.className));
  expect(ordre).toEqual(['ff-vend-ronds', 'vend-effet', 'ff-vend-exception']);
  const lib = await ligne(page).locator('dt').boundingBox();
  const btn = await bouton(page, 'materiaux').boundingBox();
  expect(Math.abs((lib.y + 10) - (btn.y + btn.height / 2))).toBeLessThan(12); // libellé en haut, à la hauteur des boutons
});

test('F-3j double clic sur le bouton gris : un seul appel', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').dblclick();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }]);
});

for (const avant of ['materiaux', 'les_deux']) {
  test(`F-3g-${avant} « Annuler » de la ligne remet « ${avant} »`, async ({ page }) => {
    await demarrer(page, { vend: avant, effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
    await bouton(page, 'services').click();
    await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
    await ligne(page).locator('[data-action="vend-annuler"]').click();
    await expect(ligne(page).locator('[data-role="vend-effet"]')).toHaveCount(0);
    expect(await appelsVend(page)).toEqual([{ id: 'fo1', champs: { vend: 'services' } }, { id: 'fo1', champs: { vend: avant } }]);
  });
}

test('F-3k « Annuler » de la ligne refusé : phrase rouge, la ligne « · Annuler » reste, « Autre chose » reste vert', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await bouton(page, 'services').click();
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.refusPorte = { code: 'personne_obligatoire', message: 'Seule une personne change ce réglage.' }; });
  await ligne(page).locator('[data-action="vend-annuler"]').click();
  await expect(ligne(page).locator('[data-role="vend-erreur"]')).toHaveText('Seule une personne change ce réglage.');
  await expect(ligne(page).locator('[data-role="vend-effet"]')).toBeVisible();
  await expect(bouton(page, 'services')).toBeChecked();
});

test('F-1b pendant la saisie d’un champ (stylo), les boutons ne font rien, même au clavier (focus puis Entrée)', async ({ page }) => {
  await demarrer(page, { vend: 'materiaux', effet: { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 0 } });
  await cliquerStylo(fiche(page), 'nom');
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await bouton(page, 'services').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect(await appelsVend(page)).toEqual([]);
  await expect(fenetre(page)).toHaveCount(0);
});
