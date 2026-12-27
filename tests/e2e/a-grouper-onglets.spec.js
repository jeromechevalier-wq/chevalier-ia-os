// PR « Articles à rapprocher sur les onglets à deux niveaux » (rang 4 sur 4, 05/12/2026) : « Rapprocher ces N articles » (et un clic sur une suggestion de l'IA) ouvre un ONGLET au lieu de la fenêtre « Association ».
// Un test par critère (le nom commence par son numéro C1 à C8), ordinateur seulement, UNE capture par critère dans captures/a-grouper-onglets/ (non commitées). Fausse base : celle de achatsarticles.spec.js
// (_faux-base-articles.js, `ancienne: false` = les onglets). Noms inventés ; aucun prénom. Exemple chiffré à 100 € : 100 € et 108 € (écart 8 %, alerte), 100 € et 104 € (4 %, pas d'alerte).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, montrerEntree } from './outils.js';
import { DONNEES, FICHE, T0, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/a-grouper-onglets/', import.meta.url));
const capture = (page, nom, hauteur = 900) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: hauteur } });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const hash = (page) => page.evaluate(() => location.hash);
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu (« Articles à rapprocher »), son état est gardé dans la mémoire de page.
const ongletListe = (page) => page.locator('.menu a.menu-entree[data-chemin="achatsarticles/liste/suggestions"]');
const ongletNouveau = (page) => onglets(page).filter({ hasText: /^Nouvel/ });
const appels = (page) => page.evaluate(() => window.__appels.map((a) => a.action));
const PAGE = '[data-role="onglet-rapprochement"]';
const enregistrer = (page) => page.locator('[data-action="assoc-enregistrer"]');
const annuler = (page) => page.locator(`${PAGE} [data-action="assoc-retour"]`);
const jour = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

const prix = (ligneId, articleId, montant) => ({ ligne_id: ligneId, article_fournisseur_id: articleId, date_prix: jour(10), fournisseur: 'Fournisseur', nom_agence: null, ville: null, unite: 'u', quantite: 1, montant_ht: montant, unite_reference: 'u', prix_unite_reference: montant });
/**
 * Les articles de l'essai : a1, a2, a3 (suggestion de l'IA, « Ciment gris 35 kg »), a4, a5 (suggestion de l'IA, « Peinture blanche 10 L »), a6 (100 €) et a7 (108 €) libres, a11 (100 €) et a12 (104 €) libres,
 * a8 et a9 déjà groupés (« Colle à bois », validé) et a10 libre (à ajouter à ce groupe).
 */
const TABLES = () => {
  const t = DONNEES();
  const art = (id, f, designation, reference = null) => ({ id, fournisseur_id: f, reference, designation, unite: 'u', created_at: T0 });
  t.articles_fournisseur = [
    art('a1', 'f1', 'Ciment gris sac 35 kg', 'CIM-35'), art('a2', 'f2', 'Ciment CEM II 35 kg'), art('a3', 'f3', 'Ciment gris 35 kg palette'),
    art('a4', 'f1', 'Peinture blanche 10 L', 'PB10'), art('a5', 'f2', 'Peinture blanche mate 10 litres'),
    art('a6', 'f1', 'Vis inox 4x40 boîte', 'VIS4'), art('a7', 'f2', 'Vis inox 4x40 b/200'),
    art('a8', 'f1', 'Colle bois 750 g', 'COL1'), art('a9', 'f3', 'Colle à bois 750 g'), art('a10', 'f2', 'Colle bois pro 750 g'),
    art('a11', 'f1', 'Joint silicone 310 ml', 'JS31'), art('a12', 'f2', 'Joint silicone cartouche 310'),
  ];
  t.articles_reference = [
    { id: 'r1', nom: 'Ciment gris 35 kg', unite_reference: 'u', actif: true }, { id: 'r2', nom: 'Peinture blanche 10 L', unite_reference: 'u', actif: true }, { id: 'r3', nom: 'Colle à bois', unite_reference: 'u', actif: true },
  ];
  const ia = (id, ref) => ({ article_fournisseur_id: id, article_reference_id: ref, coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
  const ok = (id, ref) => ({ article_fournisseur_id: id, article_reference_id: ref, coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.rapprochements_articles = [ia('a1', 'r1'), ia('a2', 'r1'), ia('a3', 'r1'), ia('a4', 'r2'), ia('a5', 'r2'), ok('a8', 'r3'), ok('a9', 'r3')];
  t.suggestions_refusees = [];
  t.lignes_facture = [];
  t.v_td_prix_lignes = [prix('p6', 'a6', 100), prix('p7', 'a7', 108), prix('p11', 'a11', 100), prix('p12', 'a12', 104), prix('p1', 'a1', 100), prix('p2', 'a2', 104), prix('p3', 'a3', 102)];
  for (const v of ['v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes', 'v_td_articles_poids']) t[v] = [];
  t.v_reglages_achats = [{ periode_mois: 12 }];
  return t;
};

async function demarrer(page, { route = 'achatsarticles/liste/suggestions', ancienne = false, hauteur = 800, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: hauteur });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, { ancienne, tables: TABLES(), ...options });
  await connecter(page, undefined, { route });
}
// PR 1137 (14/12/2026, décision Q2 du 06/12) : les suggestions de l'IA sont rangées sous leur article interne (ligne parent repliée) ; le clic sur une sous-ligne suggestion ouvre l'article LU,
// le Rapprochement s'ouvre par la ligne parent (sa pastille « ✨ N suggestions »). a1, a2, a3 sont sous le parent r1, a4 et a5 sous r2.
const parentGroupe = (page, ref) => page.locator(`tr.ligne-association[data-association="${ref}"]`);
const ouvrirParParent = (page, ref) => parentGroupe(page, ref).locator('.pastilles-ligne > button').first().click();
/** Une sous-ligne suggestion (repliée sous son parent) : on déplie, elle se voit et dit « À valider ». */
async function voirSuggestion(page, id) {
  await deplierTout(page);
  await expect(ligne(page, id)).toBeVisible();
  await expect(ligne(page, id)).toContainText('À valider');
}
const attendreListe = (page) => expect(parentGroupe(page, 'r1')).toBeVisible();
async function ouvrirSuggestion(page) {
  await attendreListe(page);
  await ouvrirParParent(page, 'r1');
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
}
/** Coche deux articles libres et clique « Rapprocher ces 2 articles ». */
async function rapprocher(page, a, b) {
  await ligne(page, a).locator('input[type=checkbox]').check();
  await ligne(page, b).locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="ouvrir-association"]')).toHaveText('Rapprocher ces 2 articles');
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toBeVisible();
}

test('C1 le rapprochement ouvre son onglet, un seul par groupe d’articles ; la liste garde sa recherche', async ({ page }) => {
  await demarrer(page);
  await attendreListe(page);
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('ciment');
  await ouvrirParParent(page, 'r1');
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  expect((await noms(page)).length).toBe(1); // la liste est une page : seul l'onglet « Nouvel article interne »
  await expect(actif(page)).toContainText('Nouvel');
  await expect(actif(page)).toContainText('à créer');
  expect(await sousNoms(page)).toEqual(['Rapprochement']);
  expect(await hash(page)).toBe('#/achatsarticles/rapprochement/a1.a2.a3');
  expect(await appels(page)).toEqual([]); // ouvrir l'onglet n'écrit rien
  await capture(page, 'C1-onglet-nouvel-article-ordinateur');
  // la liste (clic sur son onglet) : sa recherche est gardée ; un autre article du même groupe rouvre le MÊME onglet
  await montrerEntree(page, 'achatsarticles/liste/suggestions'); await ongletListe(page).click();
  await attendreListe(page);
  await expect(page.getByRole('searchbox', { name: 'Rechercher un article' })).toHaveValue('ciment');
  await ouvrirParParent(page, 'r1'); // le même groupe d'articles (a1, a2, a3) rouvre le MÊME onglet
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toBeVisible();
  await expect(ongletNouveau(page)).toHaveCount(1);
  expect((await noms(page)).length).toBe(1);
});

test('C1 « Ajouter au groupe » : l’onglet de l’article interne s’ouvre avec « Rapprochement » en plus de sa fiche ; adresse ouverte à froid : onglet père nommé d’après l’article', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste' });
  await deplierTout(page); await expect(ligne(page, 'a8')).toBeVisible();
  await ligne(page, 'a8').locator('input[type=checkbox]').check();
  await ligne(page, 'a10').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="ouvrir-association"]')).toHaveText(/Ajouter à l’article interne/);
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Colle à bois');
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne', 'Rapprochement']);
  expect(await hash(page)).toMatch(/^#\/achatsarticles\/rapprochement\/r3\/a10\.a8\.a9$/);
  await capture(page, 'C1-onglet-article-ordinateur');
  // à froid : on recharge l'adresse du sous-onglet
  await page.reload();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Colle à bois');
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne', 'Rapprochement']);
  await expect(actif(page)).toHaveAttribute('title', 'Colle à bois');
});

test('C1 adresse ouverte à froid sur « Nouvel article » : aucun onglet piégé (clic sur la liste, croix de l’onglet)', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/rapprochement/a1.a2.a3' });
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  expect(await sousNoms(page)).toEqual(['Rapprochement']);
  // la croix de l'onglet « Nouvel article » le ferme vraiment
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label^="Fermer l’onglet Nouvel"]`).click();
  await expect(page.locator(PAGE)).toHaveCount(0);
  await expect(ongletNouveau(page)).toHaveCount(0);
  // démarré à froid : plus aucun onglet, une page s'affiche (la dernière vue, sinon la liste par défaut des articles), la page n'est pas piégée sur l'adresse du rapprochement
  await expect.poll(() => noms(page)).toEqual([]); // attente d'un ÉTAT (l'onglet disparu), pas d'un délai
  await expect(actif(page)).toHaveCount(0);
  expect(await hash(page)).not.toContain('rapprochement');
  // une fois la liste ouverte par le menu, le rapprochement rouvert à la main puis fermé par « Annuler » ramène à la liste « Articles à rapprocher »
  await page.evaluate(() => { location.hash = '#/achatsarticles/rapprochement/a1.a2.a3'; });
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toBeVisible();
  await annuler(page).click();
  await expect(page.locator(PAGE)).toHaveCount(0);
  await voirSuggestion(page, 'a1');
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste/suggestions'); // la PAGE « Articles à rapprocher », sans onglet de liste
  expect(await noms(page)).toEqual([]);
});

test('C2 « Ranger dans », phrase « Une fois groupés », alerte d’écart dès 5 % (100 € et 108 € : alerte ; 100 € et 104 € : pas d’alerte)', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste', hauteur: 1100 });
  await expect(ligne(page, 'a6')).toBeVisible();
  await rapprocher(page, 'a6', 'a7');
  await expect(page.locator(PAGE)).toContainText('Ranger dans');
  await expect(page.locator(PAGE)).not.toContainText('Cible');
  await expect(page.locator(`${PAGE} [data-role="consequence"]`)).toContainText('Une fois groupés');
  const alerte = page.locator(`${PAGE} [data-role="alerte-ecart"]`);
  await expect(alerte).toBeVisible();
  await expect(alerte).toContainText('Écart'); // le mot, pas seulement la couleur
  await expect(alerte).toContainText('8');
  await expect(page.locator(`${PAGE} [data-role="details-rapprochement"]`)).toContainText('écart élevé');
  // Dessins 9 à 11 (modifiés par Q3 du 06/12 : le tableau passe au-dessus, pleine largeur) : « Ranger dans » et « Détails » à gauche, la courbe à droite, l'alerte dans « Détails », chaque bloc se replie
  const boite = async (role) => (await page.locator(`${PAGE} [data-role="${role}"]`).boundingBox());
  const [ranger, details, articles, courbe] = [await boite('ranger-dans-bloc'), await boite('details-rapprochement'), await boite('articles-a-rapprocher'), await boite('courbe-prix')];
  // Q3 (06/12/2026) : le tableau « Articles à rapprocher » est celui de la fiche (sept colonnes) : il prend toute la largeur AU-DESSUS ; dessous, « Ranger dans » et « Détails » à gauche, la courbe à droite.
  expect(articles.y + articles.height).toBeLessThanOrEqual(ranger.y + 2);
  expect(courbe.x).toBeGreaterThan(ranger.x + ranger.width - 2);
  expect(courbe.x).toBeGreaterThan(details.x + details.width - 2);
  expect(details.y).toBeGreaterThan(ranger.y);
  await expect(page.locator(`${PAGE} [data-role="details-rapprochement"] [data-role="alerte-ecart"]`)).toBeVisible();
  await page.locator(`${PAGE} [data-role="details-rapprochement"] > summary`).click();
  await expect(page.locator(`${PAGE} [data-role="details-rapprochement"] [data-role="alerte-ecart"]`)).toBeHidden();
  await page.locator(`${PAGE} [data-role="details-rapprochement"] > summary`).click();
  await expect(page.locator(`${PAGE} [data-role="bandeau-suggestion-ia"]`)).toHaveCount(0); // un rapprochement fait à la main n'a pas de bandeau de l'IA
  await capture(page, 'C2-rapprochement-ordinateur', 1100);
  // 4 % : pas d'alerte
  await annuler(page).click();
  await expect(page.locator(PAGE)).toHaveCount(0);
  await page.locator('[data-action="tout-decocher"]').click(); // les cases cochées reviennent avec la liste : on les décoche pour le second essai
  await rapprocher(page, 'a11', 'a12');
  await expect(page.locator(`${PAGE} [data-role="consequence"]`)).toContainText('Une fois groupés');
  await expect(page.locator(`${PAGE} [data-role="ecart-groupe"]`)).toBeVisible();
  await expect(page.locator(`${PAGE} [data-role="alerte-ecart"]`)).toBeHidden();
});

test('C3 « Annuler » ferme l’onglet sans rien écrire et sans refuser la suggestion de l’IA', async ({ page }) => {
  await demarrer(page);
  await ouvrirSuggestion(page);
  await expect(page.locator(`${PAGE} [data-action="refuser-suggestion"]`)).toBeVisible(); // « Refuser » et « Annuler » sont deux boutons distincts
  await capture(page, 'C3-annuler-ordinateur');
  // La ligne du surcoût et sa bulle citent le bouton par son vrai nom.
  await expect(enregistrer(page)).toHaveText('Enregistrer le rapprochement');
  await expect(page.locator(PAGE)).toContainText('se calculera après « Enregistrer le rapprochement »');
  await expect(page.locator(`${PAGE} [data-role="info"][aria-label*="Se calculera après « Enregistrer le rapprochement »"]`).first()).toBeAttached();
  await annuler(page).click();
  await expect(page.locator(PAGE)).toHaveCount(0);
  await attendreListe(page);
  expect(await appels(page)).toEqual([]); // aucune écriture, aucun refus
  await voirSuggestion(page, 'a1');
  expect(await noms(page)).toHaveLength(0); // « Nouvel article interne » est fermé, la liste s'affiche en page (B1, 06/12/2026)
});

test('C4 « Enregistrer » remplace l’onglet par celui de l’article, « Rapprochement » disparaît, « Suivant (N restants) » ouvre le groupe suivant, 0 restant : retour à la liste', async ({ page }) => {
  await demarrer(page);
  await ouvrirSuggestion(page);
  await enregistrer(page).click();
  const message = page.locator('#toasts');
  await expect(message).toContainText('Rapprochement enregistré');
  await expect(message).toContainText('Suivant (1 restant)');
  await expect(message.locator('[data-action="toast-action"]')).toHaveCount(1); // UN seul message après « Enregistrer » (pas deux)
  expect(await appels(page)).toEqual(['valider_rapprochement', 'valider_rapprochement', 'valider_rapprochement']);
  await expect(onglets(page).filter({ hasText: /^Ciment gris/ })).toHaveCount(1);
  await expect(ongletNouveau(page)).toHaveCount(0);
  await expect(page.locator('[data-role="onglet-article"]').first()).toBeVisible();
  expect(await sousNoms(page)).toEqual(['Fiche de l’article interne']);
  expect(await hash(page)).toBe('#/achatsarticles/article/r1');
  await capture(page, 'C4-enregistre-ordinateur');
  await page.locator('[data-action="toast-action"]').click();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  expect(await hash(page)).toBe('#/achatsarticles/rapprochement/a4.a5');
  await enregistrer(page).click();
  await expect(page.locator('#toasts')).toContainText(/plus aucune suggestion/i);
  await expect(page.locator(PAGE)).toHaveCount(0);
  await expect(ongletNouveau(page)).toHaveCount(0);
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste/suggestions'); // retour à la PAGE « Articles à rapprocher » : plus aucune suggestion, la liste le dit
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator('.etat-vide, [data-etat="vide"]').first()).toContainText('Aucun article');
});

test('C5 « Refuser la suggestion » : confirmation, refus, puis 8 secondes pour annuler ; annuler remet la suggestion', async ({ page }) => {
  await demarrer(page);
  await ouvrirSuggestion(page);
  await page.locator(`${PAGE} [data-action="refuser-suggestion"]`).click();
  await expect(page.locator(`${PAGE} [data-role="refus-confirmation"]`)).toBeVisible();
  expect(await appels(page)).toEqual([]); // la confirmation n'écrit rien
  await capture(page, 'C5-refuser-ordinateur');
  await page.locator(`${PAGE} [data-action="refus-confirmer"]`).click();
  await expect(page.locator('#toasts [data-action="toast-action"]')).toHaveText('Annuler');
  await expect(page.locator(PAGE)).toHaveCount(0);
  expect((await appels(page)).filter((a) => a === 'refuser_suggestion')).toHaveLength(3);
  await page.locator('#toasts [data-action="toast-action"]').click();
  await expect.poll(async () => (await appels(page)).filter((a) => a === 'annuler_refus_suggestion').length).toBe(3);
  await voirSuggestion(page, 'a1');
});

test('C6 rapprochement disparu : « Ce rapprochement n’existe plus » et retour à la liste ; écriture en échec : message dans l’onglet, rien de perdu, l’onglet reste', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/rapprochement/zz1.zz2' });
  const vide = page.locator('[data-role="rapprochement-introuvable"]');
  await expect(vide).toContainText('Ce rapprochement n’existe plus');
  await capture(page, 'C6-cas-vide-ordinateur', 500);
  await vide.locator('[data-action="vers-liste"]').click();
  await attendreListe(page);
  await expect(page.locator('[data-role="rapprochement-introuvable"]')).toHaveCount(0);
});

test('C6 écriture refusée par le serveur : le message est dit dans l’onglet, l’onglet reste, les articles aussi', async ({ page }) => {
  await demarrer(page, { hauteur: 1500, refus: { valider_rapprochement: 'Refus d’essai du serveur.' } });
  await ouvrirSuggestion(page);
  await enregistrer(page).click();
  await expect(page.locator(`${PAGE} .erreur[role="alert"]:not([hidden])`)).toContainText('Refus d’essai du serveur');
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  expect(await sousNoms(page)).toEqual(['Rapprochement']);
  await capture(page, 'C6-cas-erreur-ordinateur', 1500);
  await annuler(page).click();
  await attendreListe(page);
  await voirSuggestion(page, 'a2');
});

test('C7 repli : avec l’ancienne façon, la fenêtre « Association » s’ouvre comme avant (corps partagé : « Ranger dans » et l’alerte), liste/suggestions inchangée', async ({ page }) => {
  await demarrer(page, { ancienne: true, route: 'achatsarticles/liste', hauteur: 1100 });
  await expect(ligne(page, 'a6')).toBeVisible();
  await ligne(page, 'a6').locator('input[type=checkbox]').check();
  await ligne(page, 'a7').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  const fenetre = page.locator('.dialogue-association');
  await expect(fenetre).toBeVisible();
  await expect(fenetre).toContainText('Ranger dans');
  await expect(fenetre.locator('[data-role="alerte-ecart"]')).toBeVisible();
  await expect(fenetre.locator('[data-role="consequence"]')).toContainText('Une fois groupés');
  expect(await noms(page)).toHaveLength(0); // aucun onglet (la liste est une page)
  await capture(page, 'C7-repli-ordinateur', 1100);
  await page.keyboard.press('Escape');
  await expect(fenetre).toHaveCount(0);
  // liste/suggestions : le filtre est posé comme avant
  await page.evaluate(() => { location.hash = '#/achatsarticles/liste/suggestions'; });
  await voirSuggestion(page, 'a1');
  await expect(ligne(page, 'a6')).toHaveCount(0);
});

for (const mode of ['dark', 'light']) {
  test(`C8 lisible en ${mode === 'dark' ? 'sombre' : 'clair'} : l’alerte d’écart a le mot et le symbole, pas la couleur seule`, async ({ page }) => {
    await demarrer(page, { route: 'achatsarticles/liste', hauteur: 1100 });
    await expect(ligne(page, 'a6')).toBeVisible();
    await rapprocher(page, 'a6', 'a7');
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, mode === 'dark' ? 'sombre' : 'clair'); // le thème de l'application (bouton de la coque)
    const alerte = page.locator(`${PAGE} [data-role="alerte-ecart"]`);
    await expect(alerte).toBeVisible();
    await expect(alerte).toContainText('Écart');
    await expect(alerte.locator('svg')).toHaveCount(1); // le symbole
    const [texte, fond] = await alerte.evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
    expect(texte).not.toBe(fond);
    await capture(page, `C8-${mode === 'dark' ? 'sombre' : 'clair'}-ordinateur`, 1100);
  });
}

// ---- Corrections de la relecture (11 points) : sortie partielle, sous-onglet d'un article, refus en échec, adresse triée.
const CONFIRMER = async (page) => {
  // « Enregistrer » avec une sortie demande une confirmation, qui ne s'accepte qu'après un court délai : on réessaie jusqu'à voir le message de fin (attente d'un état).
  await enregistrer(page).click();
  await expect(async () => {
    if (await page.locator(`${PAGE} .avertissement-fort[role="alert"]`).isVisible()) await enregistrer(page).click();
    await expect(page.locator('#toasts')).toContainText('Rapprochement enregistré', { timeout: 400 });
  }).toPass({ timeout: 8000 });
};
test('C9 décocher 1 article sur 3 puis « Enregistrer » : 2 rapprochés + 1 refusé, l’onglet est remplacé, « Annuler » du refus remet la suggestion', async ({ page }) => {
  await demarrer(page, { hauteur: 1100 });
  await ouvrirSuggestion(page);
  await page.locator(`${PAGE} tr[data-article="a3"] input[type=checkbox]`).uncheck();
  await CONFIRMER(page);
  const a = await appels(page);
  expect(a.filter((x) => x === 'valider_rapprochement')).toHaveLength(2);
  expect(a.filter((x) => x === 'refuser_suggestion')).toHaveLength(1);
  await expect(ongletNouveau(page)).toHaveCount(0);
  await expect(onglets(page).filter({ hasText: /^Ciment gris/ })).toHaveCount(1);
  await expect(page.locator('#toasts')).toContainText('Suggestion refusée');
  await capture(page, 'C9-sortie-partielle-ordinateur', 1100);
  const annulerRefus = page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' });
  await annulerRefus.click();
  await expect.poll(async () => (await appels(page)).filter((x) => x === 'annuler_refus_suggestion').length).toBe(1);
  await montrerEntree(page, 'achatsarticles/liste/suggestions'); await ongletListe(page).click();
  await voirSuggestion(page, 'a3');
});

test('C9 « Enregistrer » depuis le sous-onglet d’un article qui existe : UN appel, le sous-onglet « Rapprochement » disparaît, la fiche est active, un seul message', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste' });
  await deplierTout(page); await expect(ligne(page, 'a8')).toBeVisible();
  await ligne(page, 'a8').locator('input[type=checkbox]').check();
  await ligne(page, 'a10').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Colle à bois');
  await CONFIRMER(page); // ajout à un article interne déjà validé : une confirmation (« Oui, ajouter »)
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche de l’article interne']);
  expect((await appels(page)).filter((x) => x === 'valider_rapprochement')).toHaveLength(1);
  await expect(actif(page)).toHaveAttribute('title', 'Colle à bois');
  await expect(page.locator('[data-role="onglet-article"]').first()).toBeVisible();
  await expect(page.locator('#toasts [data-action="toast-action"]')).toHaveCount(1);
  expect(await hash(page)).toBe('#/achatsarticles/article/r3');
});

test('C9 « Refuser la suggestion » en échec : le message est dit dans l’onglet, l’onglet reste, « Enregistrer » et « Annuler » reprennent la main', async ({ page }) => {
  await demarrer(page, { refus: { refuser_suggestion: 'Refus d’essai du serveur.' } });
  await ouvrirSuggestion(page);
  await page.locator(`${PAGE} [data-action="refuser-suggestion"]`).click();
  await page.locator(`${PAGE} [data-action="refus-confirmer"]`).click();
  await expect(page.locator(`${PAGE} [data-role="refus-erreur"]`)).toContainText('Refus d’essai du serveur');
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  await expect(enregistrer(page)).toBeEnabled();
  await expect(annuler(page)).toBeEnabled();
  await expect(page.locator(`${PAGE} [data-action="refuser-suggestion"]`)).toBeEnabled();
});

test('C9 « Refuser » et « Enregistrer » n’écrivent jamais en même temps : pendant un refus, Enregistrer et Annuler sont grisés', async ({ page }) => {
  await demarrer(page);
  await ouvrirSuggestion(page);
  // Les écritures (POST) prennent 1,5 s : le temps de voir les boutons grisés.
  await page.evaluate(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (...a) => { if ((a[1]?.method ?? 'GET') === 'POST') await new Promise((r) => { setTimeout(r, 1500); }); return f(...a); }; });
  await page.locator(`${PAGE} [data-action="refuser-suggestion"]`).click();
  await page.locator(`${PAGE} [data-action="refus-confirmer"]`).click();
  await expect(enregistrer(page)).toBeDisabled();
  await expect(annuler(page)).toBeDisabled();
  await expect(page.locator(PAGE)).toHaveCount(0); // le refus fini, l'onglet cède sa place à la liste
});

test('C9 adresse écrite avec les articles dans un autre ordre : l’onglet est remplacé par celui de l’adresse triée, jamais deux onglets', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/rapprochement/a3.a2.a1' });
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toHaveText('Nouvel article interne');
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/rapprochement/a1.a2.a3');
  await expect(ongletNouveau(page)).toHaveCount(1);
});

test('C9 les cases cochées de la liste reviennent au retour du rapprochement', async ({ page }) => {
  await demarrer(page, { route: 'achatsarticles/liste' });
  await expect(ligne(page, 'a6')).toBeVisible();
  await ligne(page, 'a6').locator('input[type=checkbox]').check();
  await ligne(page, 'a7').locator('input[type=checkbox]').check();
  await ligne(page, 'a11').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator(`${PAGE} [data-role="rapprochement-titre"]`)).toBeVisible();
  await annuler(page).click();
  await expect(ligne(page, 'a6')).toBeVisible();
  for (const id of ['a6', 'a7', 'a11']) await expect(ligne(page, id).locator('input[type=checkbox]')).toBeChecked();
});

test('C7 « Annuler » de « Sorti de l’article interne. » cliqué pendant qu’une autre écriture part : c’est dit, « Annuler » est reproposé et remet ensuite le lien', async ({ page }) => {
  const tables = TABLES();
  const lien = { coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false };
  tables.rapprochements_articles.push({ article_fournisseur_id: 'a10', article_reference_id: 'r3', ...lien }, { article_fournisseur_id: 'a11', article_reference_id: 'r3', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
  // La sortie s'arrête en route (le refus de la suggestion échoue) : l'onglet reste, avec « Sorti de l’article interne. » et son « Annuler ».
  await demarrer(page, { route: 'achatsarticles/rapprochement/r3/a10.a11.a8.a9', hauteur: 1500, tables, refus: { refuser_suggestion: 'Refus d’essai du serveur.' } });
  await page.locator(`${PAGE} tr[data-article="a10"] input[type=checkbox]`).uncheck();
  await page.locator(`${PAGE} tr[data-article="a11"] input[type=checkbox]`).uncheck();
  await enregistrer(page).click(); // « Tu confirmes ? »
  await page.waitForTimeout(700); // un second clic trop rapide ne confirme pas
  await page.getByRole('button', { name: 'Oui, enregistrer' }).click();
  await expect(page.locator('#toasts')).toContainText('Sorti de l’article interne.');
  // Une autre écriture part et ne répond pas encore.
  await page.evaluate(() => {
    const acces = window.__accesBase; const f = acces.fetchImpl;
    acces.fetchImpl = (u, i) => (String(u).includes('refuser_suggestion') ? new Promise((ok) => { window.__libererEcriture = () => ok(f(u, i)); }) : f(u, i));
  });
  await page.locator(`${PAGE} [data-action="refuser-suggestion"]`).click();
  await page.locator(`${PAGE} [data-action="refus-confirmer"]`).click();
  await page.waitForFunction(() => window.__libererEcriture);
  const annulerSortie = () => page.locator('#toasts .toast:not(.sortie)', { hasText: 'Sorti de l’article interne.' }).locator('[data-action="toast-action"]');
  await annulerSortie().click();
  await expect(page.locator('#toasts')).toContainText('Un instant : l’action précédente se termine.');
  expect(await appels(page)).not.toContain('valider_rapprochement');
  await page.evaluate(() => window.__libererEcriture());
  await expect.poll(async () => (await appels(page)).filter((a) => a === 'refuser_suggestion').length).toBe(2);
  await annulerSortie().click();
  await expect.poll(() => appels(page)).toContain('valider_rapprochement');
});
