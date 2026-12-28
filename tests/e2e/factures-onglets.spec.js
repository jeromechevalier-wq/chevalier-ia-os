// PR P6 (vues, listes et onglets) : « Factures dans un onglet » : la page à vues, le clic sur une ligne qui ouvre l'onglet du fournisseur (fiche en haut, facture dessous), l'état gardé et les données
// relues au retour. Un test par critère (le nom commence par son numéro P6.1 à P6.19), ordinateur seulement, UNE capture par critère dans captures/factures-onglets/.
// Chez Jérôme seulement : le module Factures lui est réservé (aucun écran client ne lit `poste`). Faux réseau : _faux-reseau-factures-onglets.js (copie de celui de achatsfactures-appli.spec.js).
// Les noms sont inventés (« Point Q Matériaux ») ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cocherFiltre, montrerEntree } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { poserComptage, validerLAgence, attendreComptee, sansAccepter } from './_compter.js';

const DOSSIER = fileURLToPath(new URL('./captures/factures-onglets/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const fermer = (page, nom) => page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const compteurMenu = (page) => entree(page, 'achatsfactures/liste/a-examiner').locator('[data-role="compteur-menu"]');
const hash = (page) => page.evaluate(() => location.hash);
const lignes = (page) => page.locator('tbody tr[data-facture]');
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const phrase = (page) => page.locator('[data-role="phrase-liste"]');
const titre = (page) => page.getByRole('heading', { level: 1 });
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const lecturesFactures = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.methode !== 'POST').length);
const FOURNISSEUR = 'Point Q Matériaux';
const TITRE_FOURNISSEUR = 'Point Q Maté…';

/** Clic sur une entrée du menu, puis attente de l'onglet actif sur son adresse (la navigation est asynchrone). */
async function clicMenu(page, chemin, { etatGarde = '' } = {}) { // etatGarde : ce que la liste ajoute elle-même à l'adresse en s'ouvrant (le tri gardé)
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await montrerEntree(page, chemin);
  await lien.click();
  await expect.poll(() => hash(page)).toBe(`${href}${etatGarde}`); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
}

/**
 * Prépare le faux réseau et connecte Jérôme sur l'Accueil. `options` : options du faux réseau ; 
 * `avant` : une fonction ajoutée en script d'initialisation APRÈS le faux réseau (elle peut changer window.__faux).
 */
async function demarrer(page, { options = {}, avant = null, route } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, ...options });
  if (options.comptage) await poserComptage(page); // espace où les « contrôles passés » sont allumés
  if (avant) await page.addInitScript(avant);
  await connecter(page, undefined, route ? { route } : undefined);
}
/** Ouvre la vue « Factures en cours » par le menu (8 factures) et attend la liste. */
async function versLaListe(page, chemin = 'achatsfactures/liste/a-examiner') {
  await clicMenu(page, chemin);
  await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const ongletFournisseur = (page) => onglets(page).filter({ hasText: TITRE_FOURNISSEUR });
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu, son état est gardé dans la mémoire de page.
const ongletFactures = (page) => entree(page, 'achatsfactures/liste/a-examiner');
/** Clic sur une ligne (sur sa case « Date », jamais sur un bouton ou un lien). */
const cliquerLigne = (page, id) => ligne(page, id).locator('td[data-role="date"]').click();
// Gabarit à deux niveaux (05/12/2026) : après un clic de ligne, le sous-onglet de la FACTURE est actif et occupe toute la page (ses boutons de décision sont là) ;
// la fiche du fournisseur est dans le sous-onglet « Fiche fournisseur » (`attendreFiche`).
async function attendreFournisseur(page, nom = TITRE_FOURNISSEUR) {
  await expect(actif(page)).toHaveText(nom);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
}
async function attendreFiche(page, nom = TITRE_FOURNISSEUR) {
  await expect(actif(page)).toHaveText(nom);
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"] [data-role="fiche"]')).toBeVisible();
}
const SOUS = '[data-role="barre-sous-postes"]';
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const sousOnglet = (page, nom) => page.locator(`${SOUS} [role="tab"]`).filter({ hasText: nom });

test('P6.1 clic sur une ligne d’une facture d’un fournisseur reconnu : l’onglet du fournisseur (nom coupé à 12, nom complet au survol), la facture en sous-onglet sur toute la page, la fiche dans le sous-onglet « Fiche fournisseur »', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await expect(actif(page)).toHaveAttribute('title', FOURNISSEUR);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
  const contenu = await page.locator('#contenu').boundingBox();
  const grille = await page.locator('[data-role="examiner-grille"]').boundingBox();
  expect(grille.width).toBeGreaterThanOrEqual(contenu.width * 0.85); // la facture a TOUTE la page
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche"]')).toHaveCount(0); // plus de fiche écrasée au-dessus de la facture
  await expect(page.locator('tbody tr[data-facture]')).toHaveCount(0); // aucune liste de fournisseurs ni de factures derrière
  await expect(page.locator('.page-fournisseurs')).toHaveCount(0);
  await capture(page, 'P6.1-onglet-fournisseur');
  await sousOnglet(page, 'Fiche fournisseur').click();
  await attendreFiche(page);
  await expect(page.locator('[data-role="fiche-titre"]')).toContainText(FOURNISSEUR);
  const fiche = await page.locator('[data-role="onglet-fournisseur-fiche"]').boundingBox();
  expect(fiche.width).toBeGreaterThanOrEqual(contenu.width * 0.9); // la fiche en pleine largeur
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture(page, 'P6.1-onglet-fournisseur-sombre');
});

test('P6.2 deux factures du même fournisseur = UN seul onglet : un sous-onglet de plus, le titre du haut est inchangé', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  await ongletFactures(page).click();
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'a14');
  await attendreFournisseur(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(actif(page)).toHaveAttribute('title', FOURNISSEUR);
  await expect(page.locator('#contenu')).toContainText('FA-2026-0300');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412', 'FA-2026-0300']);
  await capture(page, 'P6.2-un-seul-onglet');
});

test('P6.3 la croix d’un sous-onglet remplace « Fermer la facture » : retour à la fiche, l’onglet du haut garde sa place et son nom complet ; la croix de l’onglet ramène à Factures', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  await expect(page.locator('[data-action="fermer-facture"]')).toHaveCount(0); // le bouton n'existe plus : la croix du sous-onglet fait la même chose
  await page.locator(`${SOUS} [data-role="fermer-sous-poste"]`).click();
  await expect(page.locator('[data-role="examiner-grille"]')).toHaveCount(0);
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]); // même place, même nom (le titre provisoire n'est pas réappliqué)
  await expect(actif(page)).toHaveAttribute('title', FOURNISSEUR);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1');
  await capture(page, 'P6.3-facture-fermee');
  await fermer(page, FOURNISSEUR).click();
  await expect(actif(page)).toHaveCount(0); // une page : aucun onglet actif
  expect(await noms(page)).toEqual([]);
  expect(await hash(page)).toBe('#/achatsfactures/liste/a-examiner');
});

test('P6.4 retour sur Factures : l’état gardé (vue, filtre, recherche, tri) ET les données relues : 2 factures puis 1, le chiffre du menu 8 puis 7', async ({ page }) => {
  await demarrer(page, { options: { comptage: true } });
  await versLaListe(page);
  await expect(compteurMenu(page)).toHaveText(/^8/);
  await page.getByLabel('Rechercher une facture').fill('FA-2026');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: FOURNISSEUR }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await page.locator('button[data-tri="montant"]').click();
  await expect(lignes(page)).toHaveCount(2);
  const avant = await texteDe(phrase(page));
  expect(avant).toMatch(/^2 factures/);
  expect(avant).toContain('trié par Montant');
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  await validerLAgence(page);
  await attendreComptee(page, 'a1');
  await sansAccepter(page);
  const lectures = await lecturesFactures(page);
  await ongletFactures(page).click();
  await expect(titre(page)).toContainText('Factures en cours');
  await expect(lignes(page)).toHaveCount(1); // la facture qui compte a quitté la vue : les données ont été relues
  const apres = await texteDe(phrase(page));
  expect(apres).toMatch(/^1 facture /);
  expect(apres).toContain('trié par Montant'); // le tri est gardé
  expect(apres).toContain(FOURNISSEUR); // le filtre ajouté est gardé
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('FA-2026'); // la recherche aussi
  await expect(compteurMenu(page)).toHaveText(/^7/);
  expect(await lecturesFactures(page)).toBeGreaterThan(lectures);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await capture(page, 'P6.4-retour-etat-et-donnees');
});

test('P6.5 facture sans fournisseur reconnu : l’onglet du NOM LU sur la facture + « fiche à créer » (dessin du 05/12 : remplace « la facture s’ouvre seule »), la facture en sous-onglet ; un second clic la retrouve', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await cliquerLigne(page, 'a12'); // Ferronnerie du Verdon : aucune fiche
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await expect(actif(page)).toContainText('Ferronnerie');
  await expect(actif(page).locator('[data-role="poste-etiquette"]')).toHaveText('fiche à créer');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur-sans-fiche/Ferronnerie%20du%20Verdon/a12');
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FQ-100']);
  await expect(page.locator('[data-action="retour-liste"]')).toHaveCount(0); // ni flèche de retour ni « N sur M » : ils mèneraient hors de l'onglet
  await expect(page.locator('[data-role="navigateur-documents"]')).toHaveCount(0);
  await capture(page, 'P6.5-facture-seule');
  await ongletFactures(page).click();
  await expect(lignes(page).first()).toBeVisible();
  await cliquerLigne(page, 'a12');
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  expect(await noms(page)).toEqual(['Ferronnerie …fiche à créer']); // pas de doublon
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FQ-100']);
  // sans nom lisible : « Fournisseur inconnu »
  await ongletFactures(page).click();
  await cliquerLigne(page, 'a3');
  await expect(actif(page)).toHaveAttribute('title', 'Fournisseur inconnu');
  expect(await noms(page)).toEqual(['Ferronnerie …fiche à créer', 'Fournisseur …']);
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche fournisseur', '20/11/2026']); // le nom du sous-onglet arrive avec la facture lue
});

test('P6.6 un seul chemin pour ouvrir : le menu « … » > Examiner et la touche Entrée donnent le même onglet que le clic ; le bouton « … » lui-même n’ouvre rien', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ligne(page, 'a1').locator('[data-action="menu-facture"]').click();
  await expect(page.locator('.menu-pop')).toBeVisible();
  expect(await noms(page)).toEqual([]); // ouvrir le menu n'ouvre rien
  await page.keyboard.press('Escape');
  // un lien ou un bouton DANS la ligne (étoile, lien) n'ouvre rien non plus : la règle `closest('a, button')`
  await ligne(page, 'a1').locator('td[data-role="date"]').evaluate((td) => {
    const lien = document.createElement('a'); lien.href = '#'; lien.dataset.role = 'lien-essai'; lien.textContent = 'x'; lien.addEventListener('click', (e) => e.preventDefault()); td.append(lien);
    const bouton = document.createElement('button'); bouton.type = 'button'; bouton.dataset.role = 'bouton-essai'; bouton.textContent = 'y'; td.append(bouton);
  });
  await ligne(page, 'a1').locator('[data-role="lien-essai"]').click();
  await ligne(page, 'a1').locator('[data-role="bouton-essai"]').click();
  expect(await noms(page)).toEqual([]);
  await ligne(page, 'a1').locator('[data-action="menu-facture"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Examiner' }).click();
  await attendreFournisseur(page);
  const adresse = await hash(page);
  expect(adresse).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await ongletFactures(page).click();
  await expect(lignes(page).first()).toBeVisible();
  await ligne(page, 'a1').focus();
  await page.keyboard.press('Enter');
  await attendreFournisseur(page);
  expect(await hash(page)).toBe(adresse);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await capture(page, 'P6.6-meme-chemin');
});

test('P6.7 retour et avance du navigateur : Factures puis l’onglet du fournisseur, sans créer ni supprimer d’onglet ; après la croix, le retour rouvre un onglet fournisseur et Factures garde son filtre', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.getByLabel('Rechercher une facture').fill('FA-2026');
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  await page.goBack();
  await expect(actif(page)).toHaveCount(0); // une page : aucun onglet actif
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await page.goForward();
  await attendreFournisseur(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await capture(page, 'P6.7-retour-avance');
  // B5 : fermer l'onglet par la croix puis revenir en arrière
  await fermer(page, FOURNISSEUR).click();
  await expect(actif(page)).toHaveCount(0); // une page : aucun onglet actif
  await page.goBack();
  await attendreFournisseur(page); // l'adresse d'avant : la facture du fournisseur, dans un onglet rouvert
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]); // un onglet fournisseur rouvert, aucun onglet de liste
  await ongletFactures(page).click();
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('FA-2026');
});

test('P6.8 rechargement (O12) : un seul onglet, « Fournisseur » au départ puis le vrai nom, la fiche et la facture affichées, rien dans le stockage ; un signet marche', async ({ page }) => {
  await demarrer(page, { avant: () => {
    // la lecture des fournisseurs est retenue sur l'adresse d'un fournisseur, pour voir le titre provisoire
    if (location.hash.includes('/fournisseur/')) {
      let ouvrir; const promesse = new Promise((r) => { ouvrir = r; });
      window.__faux.attentes.push({ cle: 'fiches', chemin: '/rest/v1/fournisseurs', promesse, ouvrir });
      window.__lacherFiches = ouvrir;
    }
  } });
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await attendreFournisseur(page);
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(onglets(page)).toHaveCount(1);
  await expect(actif(page)).toHaveText('Fournisseur'); // titre provisoire
  await capture(page, 'P6.8-rechargement-provisoire');
  await page.evaluate(() => window.__lacherFiches());
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await expect(onglets(page)).toHaveCount(1);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible(); // la facture de l'adresse (sous-onglet actif)
  await expect(sousOnglet(page, 'Fiche fournisseur')).toBeVisible();
  const gardes = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(gardes.filter((k) => /poste|onglet/i.test(k))).toEqual([]);
  // un signet : l'adresse ouverte à neuf
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur/fo1');
  await page.reload();
  await page.evaluate(() => window.__lacherFiches?.());
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await expect(onglets(page)).toHaveCount(1);
  await attendreFiche(page); // le signet nomme la fiche : le sous-onglet « Fiche fournisseur » est actif
});

test('P6.9 adresses : canoniques gardées ; alias dev, dev/<vue>, liste/a-controler et liste/toutes remplacés sans entrée d’historique ; vue inconnue = avis ; « Vue ▾ » met l’adresse canonique', async ({ page }) => {
  await demarrer(page);
  const ouvrirAdresse = async (adresse) => { await page.goto(`/?emulateurs=1#/${adresse}`); await expect(titre(page)).toBeVisible(); await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0); };
  await ouvrirAdresse('achatsfactures/liste');
  await expect(titre(page)).toContainText(/factures/i);
  expect(await hash(page)).toBe('#/achatsfactures/liste');
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('aria-current', 'page');
  await ouvrirAdresse('achatsfactures/liste/a-examiner');
  await expect(titre(page)).toContainText('Factures en cours');
  expect(await hash(page)).toBe('#/achatsfactures/liste/a-examiner');
  await expect(entree(page, 'achatsfactures/liste/a-examiner')).toHaveAttribute('aria-current', 'page');
  await ouvrirAdresse('achatsfactures/liste/acceptees-malgre-alerte');
  await expect(titre(page)).toContainText('Comptées malgré alerte');
  expect(await hash(page)).toBe('#/achatsfactures/liste/acceptees-malgre-alerte');
  const historique = () => page.evaluate(() => history.length);
  for (const [alias, canonique, nom] of [['achatsfactures/dev/toutes', '#/achatsfactures/liste', 'Toutes les factures'], ['achatsfactures/dev', '#/achatsfactures/liste/a-examiner', 'Factures en cours'],
    ['achatsfactures/liste/a-controler', '#/achatsfactures/liste/a-examiner', 'Factures en cours'], ['achatsfactures/liste/toutes', '#/achatsfactures/liste', 'Toutes les factures']]) {
    await ouvrirAdresse('achatsfactures/liste/acceptees-malgre-alerte');
    const avant = await historique();
    await ouvrirAdresse(alias);
    await expect(titre(page)).toContainText(nom);
    expect(await hash(page), alias).toBe(canonique);
    expect(await historique(), alias).toBe(avant + 1); // une seule entrée : la redirection n'en ajoute pas
  }
  for (const [inconnue, canonique, nom] of [['achatsfactures/liste/zzz', '#/achatsfactures/liste', 'Toutes les factures'], ['achatsfactures/dev/zzz', '#/achatsfactures/liste/a-examiner', 'Factures en cours']]) {
    await ouvrirAdresse(inconnue);
    await expect(titre(page)).toContainText(nom);
    await expect(page.locator('[data-role="vue-avis"]')).toHaveText(`Cette vue n’existe pas : la vue « ${nom} » est affichée.`);
    expect(await hash(page), inconnue).toBe(canonique);
  }
  // « Vue ▾ » : adresse canonique, toujours aucun onglet (la liste est une page)
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: /Rejetées/ }).click();   // 20/12/2026 : les vues fournies sont Toutes / En cours / Rejetées
  await expect(titre(page)).toContainText('Rejetées');
  expect(await hash(page)).toBe('#/achatsfactures/liste/rejetees');
  expect(await noms(page)).toHaveLength(0); // une page : aucun onglet (le menu = une page, 06/12/2026)
  await expect(actif(page)).toHaveCount(0);
  await capture(page, 'P6.9-adresses');
});

test('P6.9 (course, 22/12/2026) : la lecture de l’ancienne vue qui finit entre le changement d’adresse et son événement ne remet pas son adresse ; la nouvelle vue s’affiche', async ({ page }) => {
  // un écouteur posé AVANT ceux de l'application retient l'événement « hashchange » quand le test le demande (l'adresse change, son événement n'arrive pas encore)
  await demarrer(page, { avant: () => { window.addEventListener('hashchange', (e) => { if (window.__retenirHash) e.stopImmediatePropagation(); }); } });
  // la lecture de la liste est retenue : elle finira APRÈS que l'adresse a changé
  await page.evaluate(() => {
    let ouvrir; const promesse = new Promise((r) => { ouvrir = r; });
    window.__faux.attentes.push({ chemin: '/rest/v1/factures', promesse, ouvrir });
    window.__lacherFactures = ouvrir;
  });
  await page.goto('/?emulateurs=1#/achatsfactures/liste/a-examiner');
  await expect(titre(page)).toContainText('Factures en cours');
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(1); // la lecture est bien retenue : la liste n'est pas encore prête
  await page.evaluate(() => { window.__retenirHash = true; });
  await page.goto('/?emulateurs=1#/achatsfactures/liste/acceptees-malgre-alerte');
  expect(await hash(page)).toBe('#/achatsfactures/liste/acceptees-malgre-alerte');
  // l'ancienne vue finit sa lecture pendant ce temps-là
  await page.evaluate(() => window.__lacherFactures());
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(titre(page)).toContainText('Factures en cours'); // l'ancienne vue, encore montée, a fini de se dessiner
  expect(await hash(page)).toBe('#/achatsfactures/liste/acceptees-malgre-alerte'); // elle n'a PAS remis son adresse
  // l'événement arrive : la nouvelle vue s'affiche
  await page.evaluate(() => {
    window.__retenirHash = false;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await expect(titre(page)).toContainText('Comptées malgré alerte');
  expect(await hash(page)).toBe('#/achatsfactures/liste/acceptees-malgre-alerte');
});

test('P6.10 menu et état : « Factures » n’ouvre aucun onglet (le menu = une page), sans filtre ni recherche mais avec le même tri ; l’entrée de la même adresse ne remonte pas l’écran', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.getByLabel('Rechercher une facture').fill('FA-2026');
  await page.locator('button[data-tri="montant"]').click();
  await expect(lignes(page)).toHaveCount(2);
  // même adresse que l'onglet : rien ne se remonte
  await page.evaluate(() => { document.querySelector('table').dataset.marque = 'oui'; });
  await montrerEntree(page, 'achatsfactures/liste/a-examiner'); await entree(page, 'achatsfactures/liste/a-examiner').click();
  await expect(page.locator('table[data-marque="oui"]')).toHaveCount(1);
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('FA-2026');
  // autre entrée du menu : autre vue, sans recherche, même tri. La liste écrit ce tri dans l'adresse juste après son ouverture : on attend cette adresse FINALE
  // (attendre l'adresse nue ne marchait que si on la lisait avant cette écriture : rouge sur une machine lente, 22/12/2026).
  await clicMenu(page, 'achatsfactures/liste', { etatGarde: '?tri=montant&sens=desc' });
  await expect(titre(page)).toContainText(/factures/i);
  expect(await noms(page)).toEqual([]);
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('');
  const t = await texteDe(phrase(page));
  expect(t).toContain('trié par Montant'); // même tri
  expect(t).not.toContain('FA-2026');
  await capture(page, 'P6.10-autre-entree-du-menu');
});

test('P6.11 `achatsfactures/liste` est la page à vues (ni .kanban, ni .bascule-vues)', async ({ page }) => {
  await demarrer(page, {});
  await page.goto('/?emulateurs=1#/achatsfactures/liste');
  await expect(page.locator('table.tableau-factures')).toBeVisible();
  await expect(page.locator('.kanban')).toHaveCount(0);
  await expect(page.locator('.bascule-vues')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Kanban', exact: true })).toHaveCount(0);
  await capture(page, 'P6.11-liste-livree');
});

test('P6.14 texte brut : un fournisseur dont le nom ressemble à du HTML s’affiche en texte dans la barre, la fiche et la liste ; aucune image, aucune alerte', async ({ page }) => {
  const NOM = '<img src=x onerror=alert(1)>';
  let alerte = false;
  page.on('dialog', async (d) => { alerte = true; await d.dismiss(); });
  await demarrer(page, { avant: () => {
    const nom = '<img src=x onerror=alert(1)>';
    window.__faux.fournisseurs[0].nom = nom;
    window.__faux.factures.find((f) => f.id === 'a1').fournisseur = nom;
  } });
  await versLaListe(page);
  await expect(ligne(page, 'a1')).toContainText(NOM);
  await cliquerLigne(page, 'a1');
  await expect(actif(page)).toHaveAttribute('title', NOM);
  await expect(actif(page)).toHaveText('<img src=x o…');
  await sousOnglet(page, 'Fiche fournisseur').click();
  await expect(page.locator('[data-role="fiche-titre"]')).toContainText(NOM);
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(alerte).toBe(false);
  await capture(page, 'P6.14-texte-brut');
});

test('P6.15 cas vides et d’erreur : fiche introuvable, lecture des fournisseurs en panne (« Réessayer »), facture introuvable sous la fiche, fiches illisibles dans la liste ; la barre marche toujours', async ({ page }) => {
  await demarrer(page, { avant: () => { if (sessionStorage.getItem('panne') === '1') window.__faux.fournisseursEnPanne = true; } });
  // (a) identifiant inconnu
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur/inconnu');
  await expect(page.getByText('Cette fiche est introuvable : elle a peut-être été retirée.')).toBeVisible();
  await expect(actif(page)).toHaveText('Fournisseur');
  await capture(page, 'P6.15-fiche-introuvable');
  await expect(fermer(page, 'Fournisseur')).toHaveCount(1);
  // (c) facture introuvable sous une fiche qui existe
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur/fo1/zzz');
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await expect(page.getByText('Cette facture est introuvable : elle a peut-être été retirée.')).toBeVisible();
  await expect(sousOnglet(page, 'Fiche fournisseur')).toBeVisible(); // la fiche reste à un clic
  await capture(page, 'P6.15-facture-introuvable');
  // (b) lecture en panne : message, « Réessayer », puis la fiche et le vrai nom
  await page.evaluate(() => sessionStorage.setItem('panne', '1'));
  await page.goto('/?emulateurs=1#/achatsfactures/fournisseur/fo1');
  await page.reload();
  await expect(page.getByText('Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.')).toBeVisible();
  await expect(actif(page)).toHaveText('Fournisseur');
  await capture(page, 'P6.15-lecture-en-panne');
  await page.evaluate(() => { window.__faux.fournisseursEnPanne = false; });
  await page.locator('[data-action="reessayer-fiche"]').click();
  await attendreFiche(page);
  await expect(onglets(page)).toHaveCount(1);
});

test('P6.15 (suite, B6b) fiches illisibles pendant la liste : le clic reste celui d’avant (la page Examiner dans l’onglet Factures), sans onglet propre ni bulle : une panne n’est jamais « sans fournisseur »', async ({ page }) => {
  await demarrer(page, { avant: () => { window.__faux.fournisseursEnPanne = true; } });
  await versLaListe(page);
  await cliquerLigne(page, 'a1');
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/examiner/a1');
  expect(await noms(page)).toEqual([]);
  await expect(page.locator('[role="tooltip"]', { hasText: 'Fournisseur non reconnu' })).toHaveCount(0);
});

test('P6.17 non-régression de la barre : le menu n’ouvre aucun onglet (le menu = une page, 06/12/2026) et « Retour » du navigateur reste cohérent', async ({ page }) => {
  await demarrer(page);
  await clicMenu(page, 'achatsfactures/liste');
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  expect(await noms(page)).toEqual([]);
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  await page.goBack();
  await expect(actif(page)).toHaveCount(0); // une page : aucun onglet actif
  expect(await noms(page)).toEqual([]);
});

test('P6.19 `liste` = la page à vues ; `dev/toutes` est un alias remplacé par `liste` ; filtre puis clic = onglet du fournisseur ; retour = filtre gardé ; « Vue ▾ » met liste/<id>', async ({ page }) => {
  await demarrer(page, {});
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes');
  await expect(titre(page)).toContainText(/factures/i);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await expect(page.locator('.kanban')).toHaveCount(0);
  await expect(lignes(page).first()).toBeVisible();
  await page.getByLabel('Rechercher une facture').fill('FA-2026');
  await expect(lignes(page).first()).toBeVisible();
  await page.locator('tr[data-facture="a1"] td[data-role="date"]').click();
  await attendreFournisseur(page);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await page.goBack();
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&q=FA-2026'); // AM3 : l'adresse de la liste porte son état (recherche comprise), Retour la rouvre à l'identique
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('FA-2026');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: /Rejetées/ }).click();   // 20/12/2026 : vues fournies Toutes / En cours / Rejetées
  expect(await hash(page)).toBe('#/achatsfactures/liste/rejetees');
  await capture(page, 'P6.19-interrupteur-livre');
});

test('2 bis : un double clic sur « Créer la fiche » n’ouvre qu’une fenêtre', async ({ page }) => {
  await demarrer(page, { options: { retouches: { a12: { fournisseur_siren: null } } } });
  await versLaListe(page);
  await cliquerLigne(page, 'a12');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await sousOnglet(page, 'Fiche fournisseur').click();
  // Les deux clics partent avant la relecture de la facture, donc avant que la fenêtre couvre le bouton.
  await page.locator('[data-action="creer-fiche"]').evaluate((b) => { b.click(); b.click(); });
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.waitForTimeout(800); // la seconde fenêtre arriverait avec sa propre relecture
  await expect(page.getByRole('dialog')).toHaveCount(1);
  // Fermée, le bouton rouvre bien la fenêtre.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-action="creer-fiche"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('2 extraction réduite : l’onglet d’un fournisseur sans fiche ouvre la facture et « Créer la fiche »', async ({ page }) => {
  const extraction = { date: '2026-11-20', iban: null, numero: 'FQ-100', echeance: null, total_ht: 100, total_ttc: 120, total_tva: 20, fournisseur: { nom: 'Ferronnerie du Verdon', siren: null, siret: null } };
  await demarrer(page, { options: { retouches: { a12: { extraction, fournisseur_siren: null } } } });
  await versLaListe(page);
  await cliquerLigne(page, 'a12');
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await sousOnglet(page, 'Fiche fournisseur').click();
  await page.locator('[data-action="creer-fiche"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // CP-4 (23/12/2026) : la fenêtre de création a sa case « Code postal », facultative, contrôlée avant l'envoi, transmise par la même action `creer_agence`.
  const f = page.getByRole('dialog'), envois = () => page.evaluate(() => window.__appels.map((x) => x.corps).filter((c) => c?.nom_fournisseur));
  await f.locator('[data-champ="nom_agence"]').fill('Agence Nord');
  await f.locator('[data-champ="ville"]').fill('Valmoran');
  await expect(f.locator('[data-champ="code_postal"]')).toHaveValue('');
  await f.locator('[data-champ="code_postal"]').fill('041');
  await f.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le code postal doit avoir 5 chiffres.');
  expect(await envois()).toEqual([]);
  await f.locator('[data-champ="code_postal"]').fill('04 100');
  await capture(page, 'CP-4-creer-agence');
  await f.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect(f).toHaveCount(0);
  expect(await envois()).toEqual([expect.objectContaining({ nom_fournisseur: 'Ferronnerie du Verdon', nom_agence: 'Agence Nord', ville: 'Valmoran', code_postal: '04100' })]);
});
