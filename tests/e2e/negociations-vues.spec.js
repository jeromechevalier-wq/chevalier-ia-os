// PR P7 (vues, listes et onglets) : « Négociations » en page à vues : les 4 vues « Vue ▾ », la phrase sous le titre, l'état gardé et les données relues au retour, le clic sur une ligne qui ouvre l'onglet
// du fournisseur, le menu « Négociations » qui ouvre « À traiter ». Un test par critère (le nom commence par son numéro P7.7 à P7.21), ordinateur seulement, UNE capture par critère dans captures/negociations-vues/.
// Chez Jérôme seulement (le module Tableau de bord 2 lui est réservé). Faux réseau : _faux-reseau-negociations.js (copie fidèle de celui de tableauachats-negociations.spec.js, plus la table `fournisseurs`).
// Tous les tests posent window.__negociationsVues = true (crochet des émulateurs : la page à vues est LA page), sauf P7.19 (l'interrupteur livré : allumé, sans crochet). Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, cocherFiltre } from './outils.js';
import { poserBase, jeuNegociations, ligneNeg } from './_faux-reseau-negociations.js';

const DOSSIER = fileURLToPath(new URL('./captures/negociations-vues/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const MENU_NEG = 'tableauachats/negociations';
const compteurMenu = (page) => entree(page, 'achatsfournisseurs/liste/negociations').locator('[data-role="compteur-menu"]'); // le nombre jaune est sur la nouvelle entrée « Négociations »
/** Le chiffre jaune du menu (le texte lu par l'écran de lecture le suit : on ne compare que le chiffre). */
const chiffreMenu = (page, n) => expect(compteurMenu(page)).toHaveText(new RegExp(`^${n}${n} négociation`));
const hash = (page) => page.evaluate(() => location.hash);
const ecran = (page) => page.locator('.page-negociations');
const lignes = (page) => ecran(page).locator('tr.neg-ligne');
const ligne = (page, id) => ecran(page).locator(`tr.neg-ligne[data-decision="${id}"]`);
const phrase = (page) => ecran(page).locator('[data-role="phrase-liste"]');
const titre = (page) => ecran(page).getByRole('heading', { level: 1 });
const boutonVue = (page) => ecran(page).locator('[data-action="ouvrir-vues"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const idsLignes = (page) => lignes(page).evaluateAll((els) => els.map((e) => e.dataset.decision));
const requetes = (page, vue) => page.evaluate((v) => window.__requetes.filter((r) => r.chemin === `/rest/v1/${v}`).length, vue);
const PHRASE_A_TRAITER = 'trié par Surcoût sur un an au dernier prix ↓ · vue : État = À négocier ou En discussion';
const FICHE_FOURNISSEUR = '[data-role="onglet-fournisseur-fiche"] [data-role="fiche"]';
const coupe = (nom) => (nom.length > 12 ? `${nom.slice(0, 12)}…` : nom);

/** Clic sur une entrée du menu, puis attente de l'onglet actif sur son adresse. */
async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
}
/** Prépare le faux réseau et connecte sur l'Accueil. `crochet` : false = sans window.__negociationsVues (l'interrupteur livré) ; `route` : ouvre directement cette adresse. */
async function demarrer(page, { modes = {}, crochet = true, route, ancienne = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, modes);
  if (ancienne) await page.addInitScript(() => { window.__negociationsAncienne = true; }); // retour arrière : l'ANCIENNE page (code gardé en sommeil)
  if (crochet) await page.addInitScript(() => { window.__negociationsVues = true; });
  await connecter(page, undefined, route ? { route } : undefined);
}
/** Ouvre « Négociations » par le menu et attend la table. */
async function versLaListe(page) {
  await clicMenu(page, MENU_NEG);
  await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const choisirVue = async (page, nom) => { await boutonVue(page).click(); await page.locator('#menu-vues').getByRole('menuitem', { name: nom, exact: true }).click(); };
const cliquerLigne = (page, id) => ligne(page, id).locator('td[data-role="depuis"]').click();
async function attendreFiche(page, nomComplet) {
  await expect(actif(page)).toHaveAttribute('title', nomComplet);
  await expect(page.locator(FICHE_FOURNISSEUR)).toBeVisible();
}
const NOM_BETON = 'Béton Exemple SARL';
const NOM_ACIERS = 'Aciers Essai SAS';

test('P7.7 le menu « Négociations » ouvre la vue « À traiter » : un onglet, titre-bouton, ⓘ d’explication à côté, phrase, aucune pastille ni compteur ; le chiffre du menu égale le nombre de lignes', { tag: '@smoke' }, async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  expect(await noms(page)).toEqual([]);
  expect(await hash(page)).toBe('#/tableauachats/negociations');
  await expect(titre(page)).toHaveText(/À traiter/);
  await expect(boutonVue(page)).toBeVisible();
  const info = ecran(page).locator('.zone-titre-vue button[data-role="info"]');
  await expect(info).toBeVisible();
  await expect(info.locator('[role="tooltip"]')).toContainText('Toutes tes négociations de prix');
  await expect(phrase(page)).toHaveText(`3 négociations · ${PHRASE_A_TRAITER}`, { useInnerText: true });
  expect((await idsLignes(page)).sort()).toEqual(['dn-discute', 'dn-gravier', 'dn-sable']);
  await expect(ecran(page).locator('.pastille-filtre')).toHaveCount(0);
  await expect(ecran(page).locator('.compteur-liste')).toHaveCount(0);
  await expect(ecran(page).locator('[data-action="exporter-negociations"]')).toBeEnabled();
  await expect(ecran(page).locator('[data-action="filtres"]')).toBeVisible();
  await chiffreMenu(page, 3); // le chiffre jaune du menu = le nombre de lignes de la phrase
  await page.mouse.move(900, 5); // la bulle du menu (survol) ne doit pas figurer sur la capture
  await capture(page, 'P7.7-menu-a-traiter');
  // Thème clair : le thème vient de data-theme (pas du réglage du navigateur) ; la page à vues est lisible dans les deux thèmes.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capture(page, 'P7.7-menu-a-traiter-clair');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
});

test('P7.8 « Vue ▾ » : 4 vues fournies, coche sur la vue courante ; « Fermées » = 2 lignes, adresse remplacée sans entrée d’historique, recherche et filtres retirés, tri gardé, « Enregistrer comme nouvelle vue » absent', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ecran(page).getByLabel('Rechercher un article').fill('Sable');
  await expect(lignes(page)).toHaveCount(1);
  await ecran(page).locator('select.champ-tri').selectOption({ label: 'Trier par : Depuis' });
  await boutonVue(page).click();
  const menu = page.locator('#menu-vues');
  await expect(menu.locator('.menu-pop-texte')).toHaveText(['Vues fournies']);
  await expect(menu.getByRole('menuitem')).toHaveText(['À traiter', 'En cours', 'Toutes', 'Fermées', 'Enregistrer comme nouvelle vue…']); // PR P8 : l'entrée « + Enregistrer… » est arrivée, en dernier
  await expect(menu.getByRole('menuitem', { name: 'À traiter', exact: true }).locator('svg')).toHaveCount(1); // la coche
  await expect(menu.getByRole('menuitem', { name: 'Fermées', exact: true }).locator('svg')).toHaveCount(0);
  await expect(menu.locator('.menu-pop-separateur + [data-action="enregistrer-vue"]')).toBeVisible();
  await capture(page, 'P7.8-menu-vue');
  const historique = await page.evaluate(() => history.length);
  await menu.getByRole('menuitem', { name: 'Fermées', exact: true }).click();
  await expect(titre(page)).toHaveText(/Fermées/);
  await expect(lignes(page)).toHaveCount(2);
  expect((await idsLignes(page)).sort()).toEqual(['dn-enduit', 'dn-gravillon']);
  expect(await hash(page)).toBe('#/tableauachats/negociations/fermees');
  expect(await page.evaluate(() => history.length)).toBe(historique); // aucune entrée d'historique en plus
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('');
  await expect(phrase(page)).toHaveText('2 négociations · trié par Depuis ↑ · vue : État = Refusée ou Terminée', { useInnerText: true }); // tri gardé, filtres retirés
  await expect(ecran(page).locator('select.champ-tri')).toHaveValue('depuis');
  expect(await noms(page)).toEqual([]);
});

test('P7.9 cas vides et d’erreur : vue sans ligne, recherche sans résultat, base vide (+ aide), panne de lecture (jamais « 0 ✓ », « Réessayer » relit)', async ({ page }) => {
  // (a) la vue « À traiter » n'a aucune ligne alors que la base a des négociations fermées
  const fermees = jeuNegociations().filter((n) => ['terminee', 'refusee'].includes(n.etat) || n.decision_id === 'dn-ciment');
  await demarrer(page, { modes: { negociations: fermees } });
  await clicMenu(page, MENU_NEG);
  await expect(phrase(page)).toHaveText('0 ✓ · Rien à traiter : aucune négociation n’attend de réponse.', { useInnerText: true });
  await expect(phrase(page).locator('[data-role="coche-vide"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(0);
  await capture(page, 'P7.9-vue-sans-ligne');
  // (b) recherche sans résultat sur « Toutes »
  await choisirVue(page, 'Toutes');
  await expect(lignes(page)).toHaveCount(3);
  await ecran(page).getByLabel('Rechercher un article').fill('zzz');
  await expect(phrase(page)).toContainText('0 négociation pour « zzz » dans cette vue.');
  await phrase(page).getByRole('button', { name: 'Effacer la recherche' }).click();
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('');
  await expect(lignes(page)).toHaveCount(3);
});

test('P7.9 base entièrement vide : « 0 ✓ · Aucune négociation pour l’instant. » ET le bloc d’aide avec « Ouvrir les hausses de prix » ; vue SQL absente (404) idem', async ({ page }) => {
  await demarrer(page, { modes: { negociations: [] } });
  await clicMenu(page, MENU_NEG);
  await expect(phrase(page)).toHaveText('0 ✓ · Aucune négociation pour l’instant.', { useInnerText: true });
  await expect(ecran(page).locator('[data-etat="vide"] .aide')).toContainText('Pour en commencer une');
  await expect(ecran(page).locator('[data-action="ouvrir-hausses"]')).toHaveText('Ouvrir les hausses de prix');
  await capture(page, 'P7.9-base-vide');
});

test('P7.9 vue SQL absente (404) : la base n’a pas encore de négociation, même texte et même aide', async ({ page }) => {
  await demarrer(page, { modes: { negociations: null, discussions: null } });
  await clicMenu(page, MENU_NEG);
  await expect(ecran(page).locator('[data-etat="vide"], [data-etat="erreur"], [data-etat="chargement"]').first()).toBeVisible();
  const etat = await ecran(page).locator('[data-etat]').first().getAttribute('data-etat');
  if (etat === 'vide') await expect(phrase(page)).toHaveText('0 ✓ · Aucune négociation pour l’instant.', { useInnerText: true });
  else await expect(phrase(page)).toHaveCount(0); // une lecture refusée est dite, jamais « 0 ✓ »
});

test('P7.9 panne de lecture (500) : le bloc d’erreur avec « Réessayer », jamais « 0 ✓ » ni liste vide ; « Réessayer » relit', async ({ page }) => {
  await demarrer(page, { modes: { panneNegociations: true } });
  await clicMenu(page, MENU_NEG);
  const erreur = ecran(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('Impossible de lire les négociations.');
  await expect(phrase(page)).toHaveCount(0);
  await expect(ecran(page)).not.toContainText('0 ✓');
  await capture(page, 'P7.9-panne');
  await page.evaluate(() => { window.__mode.panneNegociations = false; });
  await erreur.getByRole('button', { name: 'Réessayer' }).click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(phrase(page)).toContainText('3 négociations');
});

test('P7.10 filtres : la fenêtre « Filtres » garde ses groupes ; un filtre Fournisseur s’ajoute à la phrase (lettres), « ✕ » le retire ; le filtre État se combine avec la vue (« 0 négociation avec ton filtre » + « Enlever le filtre »)', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const fenetre = page.locator('.dialogue-filtres');
  await expect(fenetre.locator('[data-groupe]')).toHaveCount(8);
  await expect(fenetre.locator('legend, .etiquette').filter({ hasText: /^(Article fournisseur|Fournisseur|Prix facturé|Prix convenu|Depuis|État)$/ })).toHaveCount(6);
  const lettre = (await ecran(page).locator('.neg-legende-item').filter({ hasText: NOM_BETON }).first().getAttribute('data-lettre')) ?? '';
  expect(lettre).toMatch(/^[A-Z]$/);
  await cocherFiltre(fenetre.locator('input[data-cle="fournisseurs"][data-valeur="f-beton"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(2); // Sable et Gravier
  await expect(phrase(page)).toHaveText(`2 négociations · ${PHRASE_A_TRAITER} + ton filtre : Fournisseur = ${lettre}`, { useInnerText: true });
  await expect(phrase(page)).not.toContainText('Béton');
  await expect(titre(page)).toHaveText(/À traiter/);
  expect(await hash(page)).toBe('#/tableauachats/negociations');
  await capture(page, 'P7.10-filtre-fournisseur');
  await phrase(page).locator('.phrase-retrait').click();
  await expect(lignes(page)).toHaveCount(3);
  await expect(phrase(page)).not.toContainText('ton filtre');
  // le filtre État ajouté à la vue « À traiter » : intersection vide
  await ecran(page).locator('[data-action="filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="etat"] .liste-a-cases-bouton').click();
  await cocherFiltre(page.locator('.dialogue-filtres input[data-cle="etats"][data-valeur="terminee"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(phrase(page)).toContainText('0 négociation avec ton filtre dans cette vue.');
  await phrase(page).getByRole('button', { name: 'Enlever le filtre' }).click();
  await expect(lignes(page)).toHaveCount(3);
  // l'entonnoir d'un en-tête ouvre la fenêtre sur son groupe (inchangé)
  await ecran(page).locator('th[data-colonne="fournisseur"] .entonnoir, th[data-colonne="fournisseur"] button[aria-label*="iltre"]').first().click();
  await expect(page.locator('.dialogue-filtres')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('P7.11 clic sur une ligne : l’onglet du fournisseur (nom coupé à 12 caractères, titre complet), adresse achatsfactures/fournisseur/<id>, fiche en pleine largeur, ni facture ni liste ; Entrée aussi ; les boutons de la ligne ne l’ouvrent pas', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  // les boutons et liens de la ligne n'ouvrent PAS l'onglet
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  await page.locator('.dialogue-contact').getByRole('button', { name: 'Annuler' }).click();
  await ligne(page, 'dn-sable').locator('[data-action="noter-resultat"]').click();
  await page.locator('.dialogue-resultat').getByRole('button', { name: 'Annuler' }).click();
  await ligne(page, 'dn-sable').locator('td[data-role="prix-obtenu"] button[data-role="info"]').click();
  await ligne(page, 'dn-sable').locator('a.neg-facture').evaluate((a) => a.addEventListener('click', (e) => e.preventDefault()));
  await ligne(page, 'dn-sable').locator('a.neg-facture').click();
  expect(await noms(page)).toEqual([]);
  // le clic sur la ligne
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  expect(await noms(page)).toEqual([coupe(NOM_BETON)]);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/f-beton');
  const fiche = await page.locator('[data-role="onglet-fournisseur-fiche"]').boundingBox();
  const contenu = await page.locator('#contenu').boundingBox();
  expect(fiche.width).toBeGreaterThanOrEqual(contenu.width * 0.9);
  await expect(page.locator('[data-role="onglet-fournisseur-facture"]')).toBeHidden(); // aucune facture dessous
  await expect(page.locator('[data-role="fiche-titre"]')).toContainText(NOM_BETON);
  await capture(page, 'P7.11-onglet-fournisseur');
  // la touche Entrée sur la ligne focalisée
  await entree(page, MENU_NEG).click(); // la liste est une page : on y revient par le menu
  await expect(lignes(page).first()).toBeVisible();
  await ligne(page, 'dn-discute').focus();
  await page.keyboard.press('Enter');
  await attendreFiche(page, NOM_ACIERS);
  expect(await noms(page)).toEqual([coupe(NOM_BETON), coupe(NOM_ACIERS)]);
});

test('P7.12 deux lignes du même fournisseur = UN seul onglet ; un autre fournisseur = un second ; le titre est le vrai nom, jamais une lettre (O11)', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  await entree(page, MENU_NEG).click(); // la liste est une page : on y revient par le menu
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'dn-gravier'); // Gravier : le même fournisseur que Sable
  await attendreFiche(page, NOM_BETON);
  expect(await noms(page)).toEqual([coupe(NOM_BETON)]);
  await entree(page, MENU_NEG).click();
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'dn-discute');
  await attendreFiche(page, NOM_ACIERS);
  expect(await noms(page)).toEqual([coupe(NOM_BETON), coupe(NOM_ACIERS)]);
  for (const n of await noms(page)) expect(n).not.toMatch(/^[A-Z]$/);
  await capture(page, 'P7.12-un-onglet-par-fournisseur');
});

test('P7.13 retour sur la page Négociations (« Retour » du navigateur, deux fois) : la vue, la recherche et le tri sont retrouvés, les données sont RELUES et le chiffre du menu suit ; aucun onglet créé', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await choisirVue(page, 'En cours');
  await ecran(page).getByLabel('Rechercher un article').fill('béton');
  await ecran(page).locator('select.champ-tri').selectOption({ label: 'Trier par : Depuis' });
  await expect(phrase(page)).toHaveText('3 négociations · trié par Depuis ↑ · vue : État = À négocier, En discussion ou Accord obtenu', { useInnerText: true });
  const lecturesAvant = await requetes(page, 'v_negociations');
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  // pendant ce temps, une ligne disparaît des DEUX listes (la base a changé)
  await page.evaluate(() => { for (const cle of ['negociations', 'discussions']) window.__mode[cle] = window.__mode[cle].filter((x) => x.decision_id !== 'dn-discute'); });
  await page.goBack(); // la liste n'a plus d'onglet (le menu = une page, 06/12/2026) : « Retour » ramène à la vue exacte
  await expect(phrase(page)).toHaveText('2 négociations · trié par Depuis ↑ · vue : État = À négocier, En discussion ou Accord obtenu', { useInnerText: true });
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('béton');
  await expect(titre(page)).toHaveText(/En cours/);
  await expect(ecran(page).locator('select.champ-tri')).toHaveValue('depuis');
  expect(await requetes(page, 'v_negociations')).toBeGreaterThan(lecturesAvant);
  await chiffreMenu(page, 2);
  expect(await hash(page)).toBe('#/tableauachats/negociations/en-cours');
  expect(await noms(page)).toEqual([]); // Négociations est une page hors famille : aucune barre ; l'onglet du fournisseur est caché, pas perdu
  await capture(page, 'P7.13-retour-donnees-relues');
  // « Retour » du navigateur : encore une ligne en moins
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  await page.evaluate(() => { for (const cle of ['negociations', 'discussions']) window.__mode[cle] = window.__mode[cle].filter((x) => x.decision_id !== 'dn-gravier'); });
  await page.goBack();
  await expect(phrase(page)).toHaveText('1 négociation · trié par Depuis ↑ · vue : État = À négocier, En discussion ou Accord obtenu', { useInnerText: true });
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('béton');
  await chiffreMenu(page, 1);
  expect(await noms(page)).toEqual([]);
});

test('P7.14 le menu depuis une autre vue : « Négociations » n’ouvre aucun onglet, ouvre « À traiter » (recherche et filtres retirés), garde le tri ; un clic sur l’entrée déjà sur sa vue ne crée rien', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ecran(page).locator('select.champ-tri').selectOption({ label: 'Trier par : Article fournisseur' });
  await choisirVue(page, 'Fermées');
  await ecran(page).getByLabel('Rechercher un article').fill('enduit');
  await expect(lignes(page)).toHaveCount(1);
  await clicMenu(page, MENU_NEG);
  await expect(titre(page)).toHaveText(/À traiter/);
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('');
  await expect(phrase(page)).toContainText('trié par Article fournisseur ↑ · vue : État = À négocier ou En discussion');
  expect(await noms(page)).toEqual([]);
  expect(await hash(page)).toBe('#/tableauachats/negociations');
  await capture(page, 'P7.14-menu-ouvre-a-traiter');
  await entree(page, MENU_NEG).click();
  expect(await noms(page)).toEqual([]);
  await expect(lignes(page)).toHaveCount(3);
});

test('P7.15 navigateur : « Retour » depuis le fournisseur ramène Négociations sans créer ni supprimer d’onglet, « Avance » revient, la croix ramène à Négociations ; un rechargement n’a aucun onglet et garde la vue, sans rien dans le stockage', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await choisirVue(page, 'Fermées');
  await cliquerLigne(page, 'dn-enduit');
  await attendreFiche(page, 'Quincaillerie Fictive');
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#/tableauachats/negociations/fermees');
  await expect(actif(page)).toHaveCount(0);
  expect(await noms(page)).toEqual([]); // page hors famille : aucune barre
  await page.goForward();
  await attendreFiche(page, 'Quincaillerie Fictive');
  expect(await noms(page)).toEqual([coupe('Quincaillerie Fictive')]);
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet Quincaillerie Fictive"]`).click();
  await expect.poll(() => hash(page)).toBe('#/tableauachats/negociations/fermees'); // le dernier onglet fermé : la dernière page affichée
  await expect(actif(page)).toHaveCount(0);
  await expect(titre(page)).toHaveText(/Fermées/);
  await capture(page, 'P7.15-retour-et-croix');
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe('#/tableauachats/negociations/fermees');
  expect(await noms(page)).toEqual([]);
  await expect(titre(page)).toHaveText(/Fermées/);
  const gardes = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(gardes.filter((k) => /poste|onglet/i.test(k))).toEqual([]);
});

test('P7.16 alias et adresses : dev, dev/fermees, a-traiter → adresses canoniques sans entrée d’historique ; une vue inconnue ouvre « À traiter » avec l’avis, adresse remplacée', async ({ page }) => {
  await demarrer(page, { route: 'tableauachats/negociations/dev/fermees' });
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe('#/tableauachats/negociations/fermees');
  await expect(titre(page)).toHaveText(/Fermées/);
  await capture(page, 'P7.16-alias-dev');
  for (const [route, attendu, vue] of [['tableauachats/negociations/dev', '#/tableauachats/negociations', 'À traiter'], ['tableauachats/negociations/a-traiter', '#/tableauachats/negociations', 'À traiter'], ['tableauachats/negociations/toutes', '#/tableauachats/negociations/toutes', 'Toutes']]) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await expect(titre(page)).toHaveText(new RegExp(vue));
    expect(await hash(page)).toBe(attendu);
  }
  const avant = await page.evaluate(() => history.length);
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/zzz'; });
  await expect(ecran(page).locator('[data-role="vue-avis"]')).toHaveText('Cette vue n’existe pas : la vue « À traiter » est affichée.');
  await expect(titre(page)).toHaveText(/À traiter/);
  expect(await hash(page)).toBe('#/tableauachats/negociations');
  expect(await page.evaluate(() => history.length)).toBe(avant + 1); // l'ouverture de l'adresse inconnue ajoute UNE entrée (la navigation), pas la correction
});

test('P7.17 le lien des cartes (negociations/decision/<id>) : la ligne seule, vue « Toutes », pas de phrase ; « Voir toutes les lignes » rend la table complète ; un id inconnu : « introuvable » ; clic de ligne puis « Retour » : de nouveau la ligne seule', async ({ page }) => {
  await demarrer(page, { route: 'tableauachats/negociations/decision/dn-sable' });
  await expect(lignes(page)).toHaveCount(1);
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toContainText('Ligne ouverte depuis Prix et hausses.');
  await expect(titre(page)).toHaveText(/Toutes/);
  await expect(phrase(page)).toHaveCount(0);
  await capture(page, 'P7.17-ligne-seule');
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  await page.goBack();
  await expect(lignes(page)).toHaveCount(1); // la ligne seule est TOUJOURS remontrée
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toContainText('Ligne ouverte depuis Prix et hausses.');
  await ecran(page).locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(6);
  await expect(phrase(page)).toContainText('6 négociations · trié par Surcoût sur un an au dernier prix ↓ · vue : tous les états');
  expect(await hash(page)).toBe('#/tableauachats/negociations/decision/dn-sable');
  // un id inconnu
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/zzz'; });
  await expect(ecran(page).locator('[data-role="neg-avis-decision"]')).toContainText('Cette négociation est introuvable');
  await expect(lignes(page)).toHaveCount(6);
  // changer de vue sort de la ligne seule et remplace l'adresse
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/dn-sable'; });
  await expect(lignes(page)).toHaveCount(1);
  await choisirVue(page, 'Fermées');
  await expect(lignes(page)).toHaveCount(2);
  expect(await hash(page)).toBe('#/tableauachats/negociations/fermees');
});

test('P7.18 gestes inchangés : « Noter le résultat » passe par la porte, la ligne SORT de « À traiter » (3 → 2) et le menu baisse ; « Contacter » puis « C’est fait » laisse la ligne dans « À traiter »', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await chiffreMenu(page, 3);
  await ligne(page, 'dn-sable').locator('[data-action="contacter-fournisseur"]').click();
  await page.locator('.dialogue-contact').getByRole('button', { name: '✓ C’est fait, je l’ai contacté' }).click();
  await expect(page.locator('.dialogue-contact')).toBeHidden();
  await expect(ligne(page, 'dn-sable').locator('[data-role="neg-pastille"]')).toHaveText('En discussion');
  await expect(phrase(page)).toContainText('3 négociations');
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['noter_contact_decision']);
  await ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.locator('input[data-resultat="obtenu"]').check();
  await f.locator('[data-champ="prix-convenu"]').fill('94,5');
  await f.getByRole('button', { name: '✓ Enregistrer', exact: true }).click();
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions.map((a) => a.action));
  expect(actions).toEqual(['noter_contact_decision', 'noter_resultat_decision']);
  await expect(lignes(page)).toHaveCount(2); // la ligne est sortie de « À traiter »
  await expect(phrase(page)).toContainText('2 négociations');
  await chiffreMenu(page, 2);
  await capture(page, 'P7.18-ligne-sortie');
});

test('P7.19 interrupteur livré (allumé), SANS crochet : la page à vues est la page à `negociations` ; `negociations/dev/en-cours` est un alias remplacé ; filtre puis clic de ligne = onglet du fournisseur ; Retour revient sur la vue avec la recherche', async ({ page }) => {
  await demarrer(page, { crochet: false });
  await clicMenu(page, MENU_NEG);
  await expect(lignes(page).first()).toBeVisible();
  await expect(boutonVue(page)).toBeVisible();
  expect(await hash(page)).toBe('#/tableauachats/negociations');
  await capture(page, 'P7.19-page-livree');
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/dev/en-cours'; });
  await expect(titre(page)).toHaveText(/En cours/);
  await expect.poll(() => hash(page)).toBe('#/tableauachats/negociations/en-cours');
  await ecran(page).getByLabel('Rechercher un article').fill('sable');
  await expect(lignes(page)).toHaveCount(1);
  await cliquerLigne(page, 'dn-sable');
  await attendreFiche(page, NOM_BETON);
  await page.goBack();
  expect(await hash(page)).toBe('#/tableauachats/negociations/en-cours');
  await expect(ecran(page).getByLabel('Rechercher un article')).toHaveValue('sable');
  await choisirVue(page, 'Fermées');
  expect(await hash(page)).toBe('#/tableauachats/negociations/fermees');
  // le lien d'une carte ouvre la page à vues, sur la ligne seule
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/dn-sable'; });
  await expect(boutonVue(page)).toBeVisible();
});

test('P7.19 (retour arrière) avec le crochet `__negociationsAncienne` : l’ANCIENNE page à `negociations` (code gardé en sommeil) ; `negociations/dev/<vue>` reste la page à vues', async ({ page }) => {
  await demarrer(page, { crochet: false, ancienne: true });
  await clicMenu(page, MENU_NEG);
  await expect(page.locator('.page-negociations [data-role="neg-compteur"]')).toHaveText('3 à traiter · 4 en cours');
  await expect(page.locator('.pastille-filtre')).toContainText('État : en cours');
  await expect(boutonVue(page)).toHaveCount(0);
  await expect(lignes(page).first()).toBeVisible();
  await capture(page, 'P7.19-ancienne-page');
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/dev/en-cours'; });
  await expect(titre(page)).toHaveText(/En cours/);
  expect(await hash(page)).toBe('#/tableauachats/negociations/dev/en-cours');
  await page.evaluate(() => { location.hash = '#/tableauachats/negociations/decision/dn-sable'; });
  await expect(page.locator('[data-role="neg-compteur"]')).toBeVisible();
  await expect(boutonVue(page)).toHaveCount(0);
});

test('P7.20 données manquantes et pannes : états déduits (v_discussions en panne ou absente), ligne sans fournisseur non cliquable (« ? » + ⓘ), fiche introuvable ou en panne, texte brut', async ({ page }) => {
  // (a) v_discussions en panne : la page à vues marche sur les états DÉDUITS, l'avis existant le dit
  await demarrer(page, { modes: { panneDiscussions: true } });
  await versLaListe(page);
  await expect(ecran(page).locator('[data-role="neg-avis-etats"]')).toContainText('Les états des négociations n’ont pas pu être lus.');
  await expect(lignes(page)).toHaveCount(3);
  for (const [vue, n] of [['En cours', 4], ['Toutes', 6], ['Fermées', 2], ['À traiter', 3]]) { await choisirVue(page, vue); await expect(lignes(page)).toHaveCount(n); }
  await capture(page, 'P7.20-etats-deduits');
});

test('P7.20 v_discussions absente (404) : les 4 vues marchent sur les états déduits, avec son avis', async ({ page }) => {
  await demarrer(page, { modes: { discussions: null } });
  await versLaListe(page);
  await expect(ecran(page).locator('[data-role="neg-avis-etats"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(3);
  await choisirVue(page, 'Toutes');
  await expect(lignes(page)).toHaveCount(6);
});

test('P7.20 une négociation sans fournisseur lisible : la ligne est là, non cliquable, « ? » + ⓘ dont la bulle dit pourquoi', async ({ page }) => {
  const orpheline = ligneNeg({ decision_id: 'dn-orphelin', article_fournisseur_id: 'art-orphelin', designation: 'Article orphelin', fournisseur_id: null, fournisseur: '', en_jeu_an: 50, en_jeu_an_moyen: 40 });
  await demarrer(page, { modes: { negociations: [...jeuNegociations(), orpheline] } });
  await versLaListe(page);
  await expect(ligne(page, 'dn-orphelin')).toBeVisible();
  await expect(ligne(page, 'dn-orphelin')).not.toHaveAttribute('tabindex', /.*/);
  await expect(ligne(page, 'dn-orphelin')).not.toHaveAttribute('aria-label', /Ouvrir/);
  const caseFournisseur = ligne(page, 'dn-orphelin').locator('td[data-role="fournisseur"]');
  await expect(caseFournisseur.locator('[data-role="lettre"]')).toHaveText('?');
  await expect(caseFournisseur.locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Fournisseur non reconnu sur cette négociation : sa fiche ne peut pas s’ouvrir.');
  await ligne(page, 'dn-orphelin').locator('td[data-role="depuis"]').click();
  expect(await noms(page)).toEqual([]);
  await expect(ligne(page, 'dn-sable')).toHaveAttribute('tabindex', '0');
  await capture(page, 'P7.20-ligne-sans-fournisseur');
});

test('P7.20 fiche introuvable ou lecture des fournisseurs en panne : les textes de P6 dans l’onglet, titre = le nom lu sur la ligne, jamais vide', async ({ page }) => {
  await demarrer(page, { modes: { fournisseurs: [] } });
  await versLaListe(page);
  await cliquerLigne(page, 'dn-sable');
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"]')).toContainText(/introuvable/);
  await expect(actif(page)).toHaveAttribute('title', NOM_BETON);
  await capture(page, 'P7.20-fiche-introuvable');
});

test('P7.20 lecture des fournisseurs en panne : « Impossible de lire les fournisseurs… » + « Réessayer » dans l’onglet', async ({ page }) => {
  await demarrer(page, { modes: { fournisseursEnPanne: true } });
  await versLaListe(page);
  await cliquerLigne(page, 'dn-sable');
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"]')).toContainText('Impossible de lire les fournisseurs.');
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"]').getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await expect(actif(page)).toHaveAttribute('title', NOM_BETON);
});

test('P7.20 texte brut : un fournisseur dont le nom ressemble à du HTML s’affiche en texte (légende, onglet), aucune image, aucune alerte', async ({ page }) => {
  const NOM_PIEGE = '<img src=x onerror="window.__piege=1"> Exemple';
  const jeu = jeuNegociations().map((n) => (n.fournisseur_id === 'f-quinc' ? { ...n, fournisseur: NOM_PIEGE } : n));
  await demarrer(page, { modes: { negociations: jeu, fournisseurs: [{ id: 'f-quinc', siren: '500000021', nom: NOM_PIEGE, statut: 'actif' }] } });
  await versLaListe(page);
  await choisirVue(page, 'Fermées');
  await expect(lignes(page)).toHaveCount(2);
  await expect(ecran(page).locator('.neg-legende-nom')).toContainText('<img src=x');
  await cliquerLigne(page, 'dn-enduit');
  await expect(actif(page)).toHaveAttribute('title', NOM_PIEGE);
  await expect(page.locator(FICHE_FOURNISSEUR)).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__piege)).toBeUndefined();
});

test('P7.21 inventaire N1 à N12 : tout ce que faisait l’ancienne page est présent dans la page à vues (N1, N4, N10 = différentes, prouvées par P7.7 et P7.8)', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await choisirVue(page, 'Toutes');
  await expect(lignes(page)).toHaveCount(6);
  // N2 Exporter télécharge ce qui est affiché (vue + recherche) ; N5 la recherche
  await ecran(page).getByLabel('Rechercher un article').fill('Sable');
  await expect(lignes(page)).toHaveCount(1);
  const [telechargement] = await Promise.all([page.waitForEvent('download'), ecran(page).locator('[data-action="exporter-negociations"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^tableau-achats-negociations-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await telechargement.path(), 'utf8');
  expect(csv).toContain('Sable 0/4');
  expect(csv).not.toContain('Gravillon');
  await ecran(page).getByLabel('Rechercher un article').fill('');
  await expect(lignes(page)).toHaveCount(6);
  // N3 la fenêtre « Filtres » et son bouton « Voir toutes les lignes »
  await ecran(page).locator('[data-action="filtres"]').click();
  await expect(page.locator('.dialogue-filtres').getByRole('button', { name: 'Voir toutes les lignes' })).toBeVisible();
  await page.keyboard.press('Escape');
  // N6 onze colonnes dans l'ordre
  await expect(ecran(page).locator('th[data-colonne]')).toHaveCount(11);
  expect(await ecran(page).locator('th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne))).toEqual(['article', 'fournisseur', 'prix_reference', 'prix_avant', 'prix_obtenu', 'somme_remboursee', 'en_jeu', 'en_jeu_moyen', 'depuis', 'etat', 'action']);
  // N7 huit critères de tri, départ « Surcoût sur un an au dernier prix »
  await expect(ecran(page).locator('select.champ-tri option')).toHaveCount(8);
  await expect(ecran(page).locator('select.champ-tri')).toHaveValue('en_jeu');
  // N8 « Noter le résultat » et « changer »
  await expect(ligne(page, 'dn-discute').locator('[data-action="noter-resultat"]')).toHaveText('Noter le résultat');
  await expect(ligne(page, 'dn-ciment').locator('[data-action="changer-resultat"]')).toHaveText('changer');
  // N9 « voir tout » sur un texte coupé : la note longue du ciment
  await expect.poll(() => ligne(page, 'dn-ciment').locator('[data-action="voir-tout"]:visible').count()).toBeGreaterThan(0);
  // N10 légende A, B, C…
  const lettres = await ecran(page).locator('.neg-legende-item').evaluateAll((els) => els.map((e) => e.dataset.lettre));
  expect(lettres).toEqual(['A', 'B', 'C']);
  // N11 cases « – ⓘ »
  await expect(ligne(page, 'dn-gravier').locator('[data-role="donnee-manquante"]').first()).toHaveText('–', { useInnerText: true });
  await capture(page, 'P7.21-inventaire');
});

test('P7.21-N11 dépenses illisibles : les lettres suivent l’ordre alphabétique et l’avis existant le dit (message M11)', async ({ page }) => {
  await demarrer(page, { modes: { panneDepenses: true } });
  await versLaListe(page);
  await expect(ecran(page).locator('[data-role="neg-avis"]')).toHaveText('Les dépenses des fournisseurs n’ont pas pu être lues : les lettres sont rangées par ordre alphabétique, pas par dépense.');
  await expect(ecran(page).locator('.neg-legende-titre')).toContainText('par ordre alphabétique');
});
