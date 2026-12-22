// Gabarit « onglets à deux niveaux » (dessin validé par Jérôme le 05/12/2026), premier usage : Factures (route d'essai achatsfactures/dev). Un test par point du brief (le nom commence par son numéro 1 à 7),
// ordinateur seulement, UNE capture par point dans captures/onglets-deux-niveaux/. Chez Jérôme seulement (le module Factures lui est réservé). Faux réseau : _faux-reseau-factures-onglets.js.
// Tous les tests posent window.__facturesVues = true (crochet des émulateurs : la page à vues joue le rôle de LA liste). Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/onglets-deux-niveaux/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const fermer = (page, nom) => page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const sousOnglets = (page) => page.locator(`${SOUS} [role="tab"]:visible`);
const sousNoms = (page) => sousOnglets(page).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const sousActif = (page) => page.locator(`${SOUS} [role="tab"][aria-selected="true"]`);
const fermerSous = (page, nom) => page.locator(`${SOUS} [data-role="fermer-sous-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const hash = (page) => page.evaluate(() => location.hash);
const lignes = (page) => page.locator('tbody tr[data-facture]');
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const FOURNISSEUR = 'Point Q Matériaux';
const TITRE_FOURNISSEUR = 'Point Q Maté…';
const FICHE_AFFICHEE = '[data-role="onglet-fournisseur-fiche"] [data-role="fiche"]';

async function demarrer(page, options = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, ...options });
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page);
}
async function versLaListe(page) {
  const lien = entree(page, 'achatsfactures/liste/a-examiner');
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const cliquerLigne = (page, id) => ligne(page, id).locator('td[data-role="date"]').click();
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu, son état est gardé dans la mémoire de page.
const ongletFactures = (page) => entree(page, 'achatsfactures/liste/a-examiner');
/** La facture est affichée en pleine page dans le sous-onglet actif (la page Examiner : ses boutons de décision sont là). */
async function attendreFacture(page, titreSous) {
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  if (titreSous) await expect(sousActif(page)).toHaveText(titreSous);
}

test('1 clic sur une ligne : onglet du fournisseur, sous-onglet « Fiche fournisseur » sans croix puis la facture (active, avec croix) qui occupe TOUTE la page ; la fiche est un clic à côté', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await attendreFacture(page, 'FA-2026-0412');
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]); // l'onglet Factures reste
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await expect(fermerSous(page, 'Fiche fournisseur')).toHaveCount(0); // « Fiche fournisseur » n'a pas de croix
  await expect(fermerSous(page, 'FA-2026-0412')).toBeVisible();
  await expect(page.locator(FICHE_AFFICHEE)).toHaveCount(0); // plus de fiche écrasée au-dessus de la facture
  const pdf = await page.locator('[data-role="examiner-grille"]').boundingBox();
  const contenu = await page.locator('#contenu').boundingBox();
  expect(pdf.width).toBeGreaterThanOrEqual(contenu.width * 0.85);
  await capture(page, '1-facture-sous-onglet');
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toContainText(FOURNISSEUR);
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
  await expect(sousActif(page)).toHaveText('Fiche fournisseur');
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1');
  await capture(page, '1-fiche-sous-onglet');
});

test('2 deux factures du même fournisseur = UN onglet du haut, un sous-onglet par facture ; un clic sur une facture déjà ouverte retrouve son sous-onglet', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  await ongletFactures(page).click();
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'a14');
  await attendreFacture(page, 'FA-2026-0300');
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412', 'FA-2026-0300']);
  await capture(page, '2-deux-factures');
  await ongletFactures(page).click();
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412', 'FA-2026-0300']); // aucun doublon
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
});

test('3 rangée pleine : noms coupés à 12 caractères suivis de « … » (nom complet au survol), sous-onglet actif toujours visible, « ▾ N autres » avec la liste ; tout tient = ni coupure ni bouton', async ({ page }) => {
  await demarrer(page, { retouches: { a14: { numero: 'FACTURE-2026-AVOIR-0300' }, a4: { numero: 'ANCIENNE-FACTURE-SANS-ANALYSE' }, a5: { numero: 'GROS-PDF-FICTIF-2026-0005' } } });
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  await expect(page.locator(`[data-role="sous-postes-autres"]`)).toBeHidden(); // tout tient : pas de bouton
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a14');
  await attendreFacture(page, 'FACTURE-2026-AVOIR-0300');
  // d'autres factures du même fournisseur, ouvertes par leur adresse (sans recharger : les sous-onglets restent) : la rangée ne tient plus
  for (const id of ['a2', 'a4', 'a5', 'a6', 'a7']) {
    await page.evaluate((x) => { location.hash = `#/achatsfactures/fournisseur/fo1/${x}`; }, id);
    await expect(page.locator(`${SOUS} [data-cadre-sous="facture:${id}"]`)).toHaveCount(1);
    // a2, a4, a5 existent : on attend leur lecture (vrai nom posé) avant de passer à la suivante ; a6 et a7 n'existent pas et gardent « Facture »
    if (['a2', 'a4', 'a5'].includes(id)) await expect(sousActif(page)).not.toHaveAttribute('title', 'Facture');
  }
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1/a14'; }); // la facture longue redevient active
  await expect(sousActif(page)).toHaveAttribute('title', 'FACTURE-2026-AVOIR-0300');
  await page.setViewportSize({ width: 1000, height: 800 });
  const autres = page.locator(`[data-role="sous-postes-autres"]`);
  await expect(autres).toBeVisible();
  await expect(autres).toHaveText(/^▾ \d+ autres?$/);
  await expect(sousActif(page)).toBeVisible(); // l'actif reste visible
  const visibles = await sousNoms(page);
  expect(visibles.some((n) => n.endsWith('…'))).toBe(true);
  expect(visibles.every((n) => n === 'Fiche fournisseur' || n.length <= 13)).toBe(true);
  await expect(sousActif(page)).toHaveAttribute('title', 'FACTURE-2026-AVOIR-0300'); // le nom complet reste au survol
  await expect(sousActif(page)).toHaveText('FACTURE-2026…'); // coupé à 12 caractères + « … »
  const hauteur = (await page.locator('.barre-sous-postes-cadre').boundingBox()).height;
  expect(hauteur).toBeLessThan(40); // une seule ligne
  await autres.click();
  await expect(page.locator('.menu-pop')).toBeVisible();
  const entiers = await page.locator('.menu-pop [role="menuitem"]').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  expect(entiers.some((n) => n.length > 13 && !n.endsWith('…'))).toBe(true); // dans la liste, les noms sont ENTIERS
  await capture(page, '3-rangee-pleine');
  await page.locator('.menu-pop [role="menuitem"]').first().click();
  await expect(page.locator('.menu-pop')).toHaveCount(0);
  await expect(sousActif(page)).toBeVisible();
});

test('4 facture sans fiche : onglet au nom lu + « fiche à créer », sous-onglet « Fiche fournisseur » avec « Créer la fiche » (porte existante) ; fiche créée = onglet normal sans étiquette ; sans nom lisible = « Fournisseur inconnu »', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a12'); // Ferronnerie du Verdon : aucune fiche
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveText('fiche à créer');
  await attendreFacture(page, 'FQ-100');
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur-sans-fiche/Ferronnerie%20du%20Verdon/a12');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FQ-100']);
  await capture(page, '4-sans-fiche-facture');
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  const bloc = page.locator('[data-role="sans-fiche"]');
  await expect(bloc).toContainText('Ferronnerie du Verdon');
  await expect(bloc).toContainText('Nom lu sur la facture, pas de fiche pour l’instant.');
  const boutonCreer = bloc.getByRole('button', { name: 'Créer la fiche' });
  await expect(boutonCreer).toBeVisible();
  // Écart 1 (dessin validé le 05/12) : petit bouton JAUNE de taille normale (classe de bouton principal), pas une grande barre grise pleine largeur.
  await expect(boutonCreer).toHaveClass(/bouton-principal/);
  expect((await boutonCreer.boundingBox()).width).toBeLessThan(220);
  await capture(page, '4-sans-fiche-creer');
  // Un second clic sur une autre facture du même nom n'ouvre pas un second onglet ; un autre nom en ouvre un.
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a3'); // aucun nom lisible
  await expect(actif(page)).toHaveAttribute('title', 'Fournisseur inconnu');
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveCount(0);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur-sans-fiche/_inconnu/a3');
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  await expect(page.locator('[data-role="sans-fiche"]')).toContainText('Pas de fiche.');
  await expect(page.locator('[data-role="sans-fiche"] [role="tooltip"]')).toHaveCount(1); // « – ⓘ » : la bulle dit pourquoi le nom manque
  await capture(page, '4-fournisseur-inconnu');
  // « Créer la fiche » sur l'onglet du nom lu : l'onglet devient celui de la fiche (même place), l'étiquette disparaît.
  await onglets(page).filter({ hasText: 'Ferronnerie' }).click();
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  await page.locator('[data-role="sans-fiche"]').getByRole('button', { name: 'Créer la fiche' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-champ="nom_fournisseur"]')).toHaveValue('Ferronnerie du Verdon');
  await fenetre.locator('[data-champ="siret"]').fill('50000002100005');
  await fenetre.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveCount(0);
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo-nouveau');
  expect(await noms(page)).toEqual(['Ferronnerie …', 'Fournisseur …']); // la fiche créée garde la place de l'onglet du nom lu (avant « Fournisseur inconnu »)
  await capture(page, '4-fiche-creee');
});

test('4 écart 2 : fiche créée avec 3 factures ouvertes = les 3 factures restent, l’étiquette part, l’onglet garde sa PLACE (une autre fiche reste après lui) ; rouvrir une de ces factures retrouve cet onglet', async ({ page }) => {
  await demarrer(page, { retouches: { a13: { fournisseur: 'Ferronnerie du Verdon', numero: 'FQ-101' }, a2: { fournisseur: 'Ferronnerie du Verdon', numero: 'FQ-102' } } });
  await versLaListe(page);
  await cliquerLigne(page, 'a12');
  await attendreFacture(page, 'FQ-100');
  for (const [id, num] of [['a13', 'FQ-101'], ['a2', 'FQ-102']]) {
    await ongletFactures(page).click();
    await cliquerLigne(page, id);
    await attendreFacture(page, num);
  }
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a1'); // une autre fiche, APRÈS l'onglet du nom lu
  await attendreFacture(page, 'FA-2026-0412');
  expect(await noms(page)).toEqual(['Ferronnerie …fiche à créer', TITRE_FOURNISSEUR]);
  await onglets(page).filter({ hasText: 'Ferronnerie' }).click();
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(sousOnglets(page)).toHaveCount(4);
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FQ-100', 'FQ-101', 'FQ-102']);
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  await expect(page.locator('[data-role="sans-fiche"]')).toBeVisible();
  await capture(page, '4-trois-factures-avant');
  await page.locator('[data-role="sans-fiche"]').getByRole('button', { name: 'Créer la fiche' }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-champ="siret"]')).toHaveValue(/^\d{14}$/); // ce que la lecture de la facture d'origine a vu
  await fenetre.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveCount(0);
  expect(await noms(page)).toEqual(['Ferronnerie …', TITRE_FOURNISSEUR]); // même place : avant l'autre fiche
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FQ-100', 'FQ-101', 'FQ-102']);
  await expect(sousActif(page)).toHaveText('Fiche fournisseur');
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo-nouveau');
  await capture(page, '4-trois-factures-apres');
  // Rouvrir une de ces factures depuis la liste : l'onglet de la fiche est retrouvé, aucun onglet provisoire à côté.
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a13');
  await attendreFacture(page, 'FQ-101');
  expect(await noms(page)).toEqual(['Ferronnerie …', TITRE_FOURNISSEUR]);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo-nouveau/a13');
});

test('4 fiche créée par la page Examiner de la facture (menu de l’agence) : l’onglet du haut devient celui de la fiche (plus d’étiquette, plus de bouton) et la facture reste ouverte', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a12');
  await attendreFacture(page, 'FQ-100');
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toBeVisible(); // facture à traiter
  const champ = page.locator('[data-bloc="champs"] [data-champ="agence"]').getByRole('combobox', { name: 'Agence du fournisseur' }); // A4 (PR 1340) : l'agence est la case « Agence » de « La facture » ; // 05/12/2026 : le placeholder « Chercher une agence » est devenu « Chercher » (cadres de la décision)
  await champ.click();
  await champ.fill('Ferronnerie du Verdon');
  await page.getByText(/^Créer/).first().click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveCount(0);
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo-nouveau/a12');
  await expect(sousActif(page)).toHaveText('FQ-100');
  await attendreFacture(page, 'FQ-100');
});

test('5 fermetures sans confirmation : ✕ d’un sous-onglet = fiche (ou facture voisine) ; ✕ de l’onglet du haut ferme tout et ramène à « Factures » ; saisie en cours perdue sans question', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a14');
  await attendreFacture(page, 'FA-2026-0300');
  let dialogues = 0;
  page.on('dialog', async (d) => { dialogues += 1; await d.dismiss(); });
  // une saisie en cours dans la facture : la recherche de chantier
  const saisie = page.locator('#contenu input[type="text"], #contenu input:not([type])').first();
  if (await saisie.count()) await saisie.fill('essai');
  await fermerSous(page, 'FA-2026-0300').click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await attendreFacture(page, 'FA-2026-0412'); // la facture voisine
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await fermerSous(page, 'FA-2026-0412').click();
  await expect(sousActif(page)).toHaveText('Fiche fournisseur'); // plus de facture : retour à la fiche
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur']);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1');
  await capture(page, '5-retour-a-la-fiche');
  // ✕ de l'onglet du haut : ferme le fournisseur et ses sous-onglets, retour à la liste
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a1');
  await attendreFacture(page);
  await fermer(page, FOURNISSEUR).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste/a-examiner'); // le dernier onglet fermé : retour à la dernière page affichée
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator(`${SOUS}`)).toBeHidden();
  expect(await noms(page)).toEqual([]);
  expect(dialogues).toBe(0);
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  await capture(page, '5-onglet-ferme');
});

test('6 adresses : chaque sous-onglet est un vrai lien (signet qui marche), l’ancienne adresse fournisseur/<id>/<facture> ouvre le bon onglet ET le bon sous-onglet, Retour du navigateur = adresse d’avant', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  await expect(sousOnglets(page).filter({ hasText: 'Fiche fournisseur' })).toHaveAttribute('href', '#/achatsfactures/fournisseur/fo1');
  await expect(sousOnglets(page).filter({ hasText: 'FA-2026-0412' })).toHaveAttribute('href', '#/achatsfactures/fournisseur/fo1/a1');
  await sousOnglets(page).filter({ hasText: 'Fiche fournisseur' }).click();
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  await page.goBack();
  await attendreFacture(page, 'FA-2026-0412'); // l'adresse d'avant : la facture, dans le MÊME onglet
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
  await page.goForward();
  await expect(page.locator(FICHE_AFFICHEE)).toBeVisible();
  // un signet ouvert à neuf : le bon onglet du haut ET le bon sous-onglet
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur/fo1/a14');
  await page.reload();
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await attendreFacture(page, 'FA-2026-0300');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0300']);
  await capture(page, '6-signet');
});

test('7 style : rangée plus claire sous la barre du haut, actif = trait jaune + fond + gras comme la barre du haut, lisible en mode clair ET sombre, aucune version téléphone', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFacture(page, 'FA-2026-0412');
  const haut = await page.locator('.barre-postes-cadre').boundingBox();
  const bas = await page.locator('.barre-sous-postes-cadre').boundingBox();
  expect(bas.y).toBeGreaterThanOrEqual(haut.y + haut.height - 1); // sous la barre du haut
  const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
  const cadreActif = page.locator(`${SOUS} .sous-poste-cadre.actif`);
  const cadreHaut = page.locator(`${BARRE} .poste-cadre.actif`);
  expect(await style(cadreActif, 'borderTopColor')).toBe(await style(cadreHaut, 'borderTopColor')); // le même trait jaune
  expect(await style(cadreActif, 'borderTopWidth')).toBe('2px');
  expect(await style(cadreActif, 'fontWeight')).toBe(await style(cadreHaut, 'fontWeight')); // la même graisse
  const inactif = page.locator(`${SOUS} .sous-poste-cadre:not(.actif)`).first();
  expect(await style(inactif, 'fontWeight')).not.toBe(await style(cadreActif, 'fontWeight'));
  expect(await style(page.locator('.barre-sous-postes-cadre'), 'backgroundColor')).not.toBe(await style(page.locator('.barre-postes-cadre'), 'backgroundColor'));
  await page.emulateMedia({ colorScheme: 'light' });
  await capture(page, '7-clair');
  await page.emulateMedia({ colorScheme: 'dark' });
  const fond = await style(page.locator('.barre-sous-postes-cadre'), 'backgroundColor');
  const texte = await style(cadreActif, 'color');
  expect(fond).not.toBe(texte);
  await capture(page, '7-sombre');
  expect(await page.locator('.barre-sous-postes-cadre').evaluate((el) => getComputedStyle(el).display)).toBe('flex');
});
