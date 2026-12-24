// Onglets par famille (décisions de Jérôme du 06/12/2026, dessin validé « onglets-avant-apres ») : LE MENU = UNE PAGE, UNE BARRE PAR FAMILLE (Chantiers ; Fournisseurs + Factures ; Articles ;
// Recherche), « Tout fermer », barre vide, mémoire de page. Un test par point (le nom commence par son numéro 1 à 7, « TF » pour « Tout fermer »), ordinateur seulement, UNE capture par point
// dans captures/onglets-familles/ (1, 1bis, 2, 3, 4, 5, 6, 7, 8-clair, 8-sombre : les captures du dessin). Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js) + les chantiers
// (même forme que chantiers-onglets.spec.js). Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, basculerThemeParMenu, choisirDansMenuUtilisateur, montrerEntree } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/onglets-familles/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });
const haut = (page, nom, hauteur = 560) => capture(page, nom, { clip: { x: 0, y: 0, width: 1280, height: hauteur } });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const CADRE = '.barre-postes-cadre';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const toutFermer = (page) => page.locator('[data-role="tout-fermer-postes"]');
const hash = (page) => page.evaluate(() => location.hash);
const carte = (page, id) => page.locator(`article.carte-affaire[data-chantier="${id}"]`);
const ligneFacture = (page, id) => page.locator(`tr[data-facture="${id}"] td[data-role="date"]`);

const CH = ['Villa Orvali…', 'Atelier Sans…', 'Résidence Dé…'];
const FO = 'Point Q Maté…';
const FERRO = 'Ferronnerie …fiche à créer';

const CHANTIERS = [
  { id: 'c1', nom: 'Villa Orvaline', code: 'CH-0001', client: 'Client fictif', statut: 'en_cours', archive: false, adresse: '1 rue des essais 75000 Valmoran', budget_ht: 100, date_debut: '2026-03-01', date_fin_prevue: '2026-12-31', date_fin_reelle: null },
  { id: 'c2', nom: 'Atelier Sans Budget', code: 'CH-0002', client: null, statut: 'en_preparation', archive: false, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
  { id: 'c3', nom: 'Résidence Dépassée', code: 'CH-0003', client: 'Autre client', statut: 'en_cours', archive: false, adresse: 'Quartier des Pins', budget_ht: 50, date_debut: '2026-01-10', date_fin_prevue: '2026-11-30', date_fin_reelle: null },
];
const CHIFFRES = [
  { chantier_id: 'c1', budget_ht: 100, budget_renseigne: true, accepte_ht: 60, en_attente_ht: 10, reste_ht: 40, pct_budget_consomme: 60, niveau: 'ok' },
  { chantier_id: 'c2', budget_ht: 0, budget_renseigne: false, accepte_ht: 0, en_attente_ht: 0, reste_ht: 0, pct_budget_consomme: null, niveau: 'budget_non_renseigne' },
  { chantier_id: 'c3', budget_ht: 50, budget_renseigne: true, accepte_ht: 55, en_attente_ht: 0, reste_ht: -5, pct_budget_consomme: 110, niveau: 'depasse' },
];

async function demarrer(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ chantiers, chiffres }) => {
    window.__chantiersFaux = structuredClone(chantiers);
    window.__favorisFaux = [];
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/chantiers') return liste(window.__chantiersFaux);
      if (u.pathname === '/rest/v1/v_td_chantiers') return liste(chiffres);
      if (u.pathname === '/rest/v1/v_td_factures') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep(window.__favorisFaux);
      return f(url, init);
    };
  }, { chantiers: CHANTIERS, chiffres: CHIFFRES });
  await connecter(page);
}
/** Clic sur une entrée du menu : la page s'affiche, AUCUN onglet n'est actif (le menu = une page). */
async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await montrerEntree(page, chemin);
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href);
  await expect(lien).toHaveAttribute('aria-current', 'page');
  await expect(actif(page)).toHaveCount(0);
}
/** Les trois chantiers ouverts depuis la page Chantiers (Kanban), puis le PREMIER rendu actif (comme le dessin). */
async function troisChantiers(page) {
  await clicMenu(page, 'achatschantiers/liste');
  for (const id of ['c1', 'c2', 'c3']) {
    if (id !== 'c1') await clicMenu(page, 'achatschantiers/liste');
    await carte(page, id).locator('.carte-titre').click();
    await expect(page.locator('[data-role="onglet-chantier"] [data-role="fiche"]')).toBeVisible();
  }
  await expect.poll(() => noms(page)).toEqual(CH);
  await onglets(page).first().click();
  await expect(actif(page)).toHaveText(CH[0]);
}
/** Deux fournisseurs ouverts depuis « Factures en cours » : le fournisseur connu (a1, facture en sous-onglet) puis le fournisseur au nom lu (a12) ; le premier rendu actif. */
async function deuxFournisseurs(page) {
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  await ligneFacture(page, 'a1').click();
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  await ligneFacture(page, 'a12').click();
  await expect(actif(page)).toHaveAttribute('title', 'Ferronnerie du Verdon');
  await onglets(page).first().click();
  await expect(actif(page)).toHaveText(FO);
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
}

test('1 le menu = une page : Devis, Réglages (menu du compte), Prix en hausse et Chantiers s’affichent sans ajouter d’onglet ; l’entrée cliquée s’allume', async ({ page }) => {
  await demarrer(page);
  await troisChantiers(page);
  await clicMenu(page, 'devis/liste');
  expect(await noms(page)).toEqual([]); // page hors famille : aucune barre
  await choisirDansMenuUtilisateur(page, 'Réglages');
  await expect.poll(() => hash(page)).toMatch(/^#\/reglages/);
  expect(await noms(page)).toEqual([]);
  await clicMenu(page, 'tableauachats/prix-en-hausse');
  expect(await noms(page)).toEqual([]);
  await expect(page.locator(CADRE)).toBeHidden();
  await haut(page, '5-menu-aucun-onglet');
  await clicMenu(page, 'achatschantiers/liste');
  await expect.poll(() => noms(page)).toEqual(CH); // les onglets des chantiers, ni plus ni moins
});

test('2 un clic sur un chantier = SON onglet (le premier actif, comme le dessin) ; la page Chantiers seule : aucun onglet surligné ; « Tout fermer » à droite', async ({ page }) => {
  await demarrer(page);
  await troisChantiers(page);
  await expect(toutFermer(page)).toBeVisible();
  await expect(toutFermer(page)).toHaveText('Tout fermer');
  await expect(toutFermer(page)).toHaveAttribute('aria-label', 'Fermer tous les onglets de cette famille');
  const [b, d] = [await toutFermer(page).boundingBox(), await onglets(page).last().boundingBox()];
  expect(b.x).toBeGreaterThan(d.x + d.width); // à droite des onglets
  await haut(page, '1-chantiers-trois-onglets');
  await clicMenu(page, 'achatschantiers/liste');
  expect(await noms(page)).toEqual(CH);
  await expect(actif(page)).toHaveCount(0);
  await haut(page, '1bis-page-chantiers-aucun-surligne');
});

test('2 un clic sur une facture = l’onglet du FOURNISSEUR, « Fiche fournisseur » puis la facture en sous-onglet ; 4 les onglets des chantiers sont cachés (pas dans la barre)', async ({ page }) => {
  await demarrer(page);
  await troisChantiers(page);
  await deuxFournisseurs(page);
  expect(await noms(page)).toEqual([FO, FERRO]); // jamais deux familles côte à côte
  await expect(page.locator(`${BARRE} [title="Villa Orvaline"]`)).toHaveCount(0);
  await expect(toutFermer(page)).toBeVisible();
  await haut(page, '2-factures-onglets-fournisseur');
});

test('4 retour dans Chantiers : les trois onglets des chantiers sont REVENUS, ceux des fournisseurs cachés à leur tour', async ({ page }) => {
  await demarrer(page);
  await troisChantiers(page);
  await deuxFournisseurs(page);
  await clicMenu(page, 'achatschantiers/liste');
  await expect.poll(() => noms(page)).toEqual(CH);
  await onglets(page).filter({ hasText: CH[1] }).click();
  await expect(actif(page)).toHaveText(CH[1]);
  await haut(page, '3-retour-chantiers-onglets-revenus');
  await clicMenu(page, 'achatsfactures/liste/a-examiner');
  await expect.poll(() => noms(page)).toEqual([FO, FERRO]);
  await onglets(page).first().click();
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']); // ses sous-onglets sont gardés
});

test('TF « Tout fermer » dans Factures : sans confirmation propre (la garde de sortie d’un écran modifié s’applique comme pour la ✕), une saisie en cours est perdue sans question ; plus aucun onglet de travail (onglets principaux seuls) ; les onglets des chantiers sont toujours là au retour', async ({ page }) => {
  await demarrer(page);
  let dialogues = 0;
  page.on('dialog', async (d) => { dialogues += 1; await d.dismiss(); });
  await troisChantiers(page);
  await deuxFournisseurs(page);
  await page.locator('#contenu [data-role="case-agence"]').click();
  const champ = page.locator('#contenu').getByRole('searchbox', { name: 'Chercher une agence' }); // une saisie de la page de la facture (sans garde de sortie : perdue sans question)
  await champ.fill('saisie en cours');
  await expect(champ).toHaveValue('saisie en cours');
  await toutFermer(page).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste/a-examiner'); // la dernière page affichée
  await expect(onglets(page)).toHaveCount(0);
  // 16/12/2026 (onglet principal fixe) : plus aucun onglet de travail, mais la rangée reste avec ses onglets principaux (« Factures » surligné), sans « Tout fermer ».
  await expect(page.locator(CADRE)).toBeVisible();
  await expect(page.locator('[data-role="onglets-principaux"] [aria-selected="true"]')).toHaveText('Factures');
  await expect(toutFermer(page)).toBeHidden();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(dialogues).toBe(0);
  await haut(page, '4-tout-fermer-barre-vide');
  await clicMenu(page, 'achatschantiers/liste');
  await expect.poll(() => noms(page)).toEqual(CH);
  // « Tout fermer » sur la page (aucun onglet actif) : l'adresse ne change pas
  await toutFermer(page).click();
  await expect(onglets(page)).toHaveCount(0);
  expect(await hash(page)).toBe('#/achatschantiers/liste');
});

test('6 rien d’ouvert, ou clic sur le logo : barre vide, plus d’onglet « Accueil » ; les onglets ouverts sont gardés', async ({ page }) => {
  await demarrer(page);
  await expect(onglets(page)).toHaveCount(0);
  await expect(page.locator(CADRE)).toBeHidden();
  await troisChantiers(page);
  await page.locator('[data-role="marque-accueil"]').click();
  await expect.poll(() => hash(page)).toBe('#/crm/accueil');
  await expect(onglets(page)).toHaveCount(0);
  await expect(page.locator(CADRE)).toBeHidden();
  await haut(page, '6-logo-barre-vide');
  await clicMenu(page, 'achatschantiers/liste');
  await expect.poll(() => noms(page)).toEqual(CH);
});

test('7 mémoire de page : la recherche et la vue de la liste des chantiers sont retrouvées après un passage par une autre page (Devis) et par un onglet', async ({ page }) => {
  await demarrer(page);
  await clicMenu(page, 'achatschantiers/liste');
  await page.locator('[data-vue="liste"]').click();
  await page.getByLabel('Rechercher un chantier').fill('Villa');
  await expect(page.locator('tr.ligne-liste[data-chantier="c3"]')).toHaveCount(0);
  await page.locator('tr.ligne-liste[data-chantier="c1"] td').nth(3).click();
  await expect(actif(page)).toHaveText(CH[0]);
  await clicMenu(page, 'devis/liste');
  await clicMenu(page, 'achatschantiers/liste');
  await expect(page.getByLabel('Rechercher un chantier')).toHaveValue('Villa');
  await expect(page.locator('[data-vue="liste"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tr.ligne-liste[data-chantier="c3"]')).toHaveCount(0);
  await haut(page, '7-memoire-de-page');
});

test('8 la barre par famille et « Tout fermer » se lisent en clair ET en sombre (écran 2 du dessin)', async ({ page }) => {
  await demarrer(page);
  await deuxFournisseurs(page);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const premier = await theme();
  await haut(page, `8-${premier}`, 360);
  await basculerThemeParMenu(page);
  const second = await theme();
  expect(second).not.toBe(premier);
  await haut(page, `8-${second}`, 360);
});
