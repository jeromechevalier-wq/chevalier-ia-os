import { readFileSync } from 'node:fs';
// Module Articles (PR 7) : un test par point de recette (le nom commence par son numéro), ordinateur et téléphone.
//  E1 la liste (compteur, filtres en un clic avec leur nombre, pastilles) ; E2 cas vide ; E3 cas d'erreur de lecture + « Réessayer » ; E4 rapprocher deux articles libres (création de l'article interne, coefficients) ;
//  E5 refuser une suggestion de groupe puis « Annuler » ; E6 « Demander des suggestions à l'IA » ; E7 filtre « Rapprochés » : une ligne par association ; E8 export (écran et Réglages) ;
//  E9 connexion non réglée ; E10 une écriture refusée par le serveur est dite et ne casse rien.
//  A57 (29/11/2026) : refuser une suggestion rend l'article libre (« À rapprocher ») ; plus d'état « Refusé », ni de bouton « Reprendre » ; « Annuler » remet la suggestion lue avant.
// Réseau et badge SIMULÉS (crochet `window.__accesBase` du mode émulateurs) : jamais la vraie base, jamais n8n. Aucune adresse d'exemple n'est écrite dans le code de l'appli.
// Captures dans tests/e2e/captures/achatsarticles/ (non commitées), une par point de recette, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, estTelephone, jour, cocherFiltre, masquerMenu } from './outils.js';
import { lettresCommunes } from '../fixtures/achats/lettres-communes.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles/', import.meta.url));
async function capturer(page, info, nom) { await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); }
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
import { https, FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';
import { AN, AVANT, colonneCout, libelleCout } from './_couts-hausses.js';
const ROUTE = 'achatsarticles/liste';

async function ouvrirEcran(page, { deplier = true, ...options } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE(options.adresseBase));
  await installerFausseBase(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  if (deplier) await deplierTout(page);
}

const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
/** La ligne d'un article interne (au moins 2 articles validés) : c'est elle qui porte la pastille « Article interne · N ». */
const interne = (page, nom) => page.locator('tr.ligne-association', { hasText: nom });
const parent = (page, ref) => page.locator(`tr.ligne-association[data-association="${ref}"]`);
const appels = (page) => page.evaluate(() => window.__appels.map((a) => a.action));
const fenetre = (page) => page.locator('.dialogue-association');
const enregistrer = (page) => page.locator('[data-action="assoc-enregistrer"]');

test('E1 la liste : compteur, filtres en un clic avec leur nombre, une ligne par article avec sa pastille et son dernier prix', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(page.locator('.compteur-liste')).toHaveText('7 articles · 3 à rapprocher · 2 suggestions IA à valider · 2 rapprochés'); // A57 : plus de « refusé »
  await expect(page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre')).toHaveText('3');
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('2');
  await expect(page.locator('[data-filtre="valide"] .filtre-rapide-nombre')).toHaveText('2');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await expect(ligne(page, 'a1')).toContainText('Bois du Sud');
  await expect(ligne(page, 'a1')).toContainText('10,00');
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toHaveText('À valider');
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).toHaveText('À rapprocher'); // A57 : un ancien refus ne compte plus
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E1-liste');
  // Un clic allume un filtre (les autres lignes disparaissent), un second clic l'éteint ; la recherche garde le focus pendant la frappe.
  await page.locator('[data-filtre="a_rapprocher"]').click();
  await expect(page.locator('tr[data-article]')).toHaveCount(3);
  await expect(page.locator('[data-filtre="a_rapprocher"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-filtre="a_rapprocher"]').click();
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un article' });
  await recherche.click();
  await recherche.pressSequentially('colle');
  await expect(page.locator('tr[data-article]')).toHaveCount(2);
  await expect(recherche).toBeFocused();
  await recherche.fill('zzz');
  await expect(page.getByText('Aucun article ne correspond à ta recherche ou à tes filtres.')).toBeVisible();
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
});

test('E2 cas vide : aucun article dans la base : la phrase qui dit comment ils arrivent', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: { ...DONNEES(), articles_fournisseur: [], rapprochements_articles: [], suggestions_refusees: [], lignes_facture: [] } });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun article pour l’instant : ils apparaissent quand des factures avec leurs lignes comptent.');
  await expect(page.locator('[data-action="exporter-articles"]')).toBeDisabled();
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E2-vide');
});

test('E3 cas d\'erreur : la lecture échoue : phrase claire et « Réessayer » qui relit', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });
  await ouvrirEcran(page, { pannes: ['articles_fournisseur'] });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger les articles. Vérifie ta connexion, puis réessaie.');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeDisabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E3-erreur');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await deplierTout(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
});

test('A1-11 E4 rapprocher deux articles libres (tout par la porte) : cases, barre d\'action, nom proposé, coefficients, un article interne créé puis chaque article validé', async ({ page }, info) => {
  await ouvrirEcran(page);
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await expect(page.locator('.barre-action-articles')).toBeVisible();
  // Une seule case : A75, l'aide « Coche un autre article… ou marque celui-ci sans équivalent » et le bouton « Sans équivalent » ; la seconde case fait apparaître « Rapprocher ces 2 articles ».
  await expect(page.locator('.baa-aide')).toContainText('Coche un autre article fournisseur pour le rapprocher, ou marque celui-ci sans équivalent.');
  await expect(page.locator('[data-action="sans-equivalent"]')).toHaveText('Sans équivalent');
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="ouvrir-association"]')).toHaveText('Rapprocher ces 2 articles');
  await capturer(page, info, 'E4-selection');
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(page.locator('[data-role="assoc-nom"]')).toHaveValue('Vis inox 4x40 boîte');
  // A44 : les deux articles ont l'unité « u », comme l'article interne créé : « Coef. » est pré-rempli à 1 (modifiable).
  const coefs = page.locator('[data-role="assoc-coef"]');
  await expect(coefs.nth(0)).toHaveValue('1');
  await expect(coefs.nth(1)).toHaveValue('1');
  await expect(enregistrer(page)).toBeEnabled();
  await coefs.nth(0).fill('1');
  await coefs.nth(1).fill('2'); // C3-2b : le champ est le CONTENU : 2 → coefficient 0,5
  await expect(enregistrer(page)).toBeEnabled();
  await expect(fenetre(page).locator('.bandeau-comparaison')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E4-fenetre');
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('2 articles rapprochés.');
  await expect(interne(page, 'Vis inox 4x40 boîte').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  expect(await appels(page)).toEqual(['creer_article_reference', 'valider_rapprochement', 'valider_rapprochement']);
  const corps = await page.evaluate(() => window.__appels.filter((a) => a.action === 'valider_rapprochement').map((a) => [a.article_fournisseur_id, a.coefficient]));
  expect(corps).toEqual([['a3', 1], ['a4', 0.5]]);
  // PR A18 : derrière une porte, l'article interne est créé par la porte (POST /action/creer_article_reference) ; PR A1 : la validation aussi (zéro webhook).
  expect(await page.evaluate(() => window.__appels.map((a) => [a.action, a.voie ?? 'webhook']))).toEqual([['creer_article_reference', 'porte'], ['valider_rapprochement', 'porte'], ['valider_rapprochement', 'porte']]);
  await capturer(page, info, 'E4-apres');
});

test('V10 E4 base Supabase (maison de Jérôme, adresse .supabase.co inventée) : l\'article interne est créé par le webhook « actions », corps inchangé', async ({ page }) => {
  await ouvrirEcran(page, { adresseBase: https('abcdefghijklmnop.supabase.co') });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  const coefs = page.locator('[data-role="assoc-coef"]');
  await coefs.nth(0).fill('1');
  await coefs.nth(1).fill('1');
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const premier = await page.evaluate(() => window.__appels[0]);
  expect(premier).toMatchObject({ action: 'creer_article_reference', nom: 'Vis inox 4x40 boîte', unite_reference: 'u' });
  expect(premier.voie).toBeUndefined(); // pas par la porte
});

test('E5 refuser une suggestion de groupe (décocher dans la fenêtre), puis « Annuler » dans les 8 secondes', async ({ page }, info) => {
  await ouvrirEcran(page);
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await expect(fenetre(page).locator('tr[data-article="a6"]')).toContainText('suggéré par l’IA');
  await expect(fenetre(page)).not.toContainText('par par'); // PAR-1 : jamais « par par u » sous les prix
  await capturer(page, info, 'E5-suggestion');
  await fenetre(page).locator('tr[data-article="a6"] input[type=checkbox]').uncheck();
  await expect(fenetre(page).locator('.fa-message')).toHaveText(''); // A45-3 : un seul texte, celui de l'encadré
  await enregistrer(page).click(); // première demande : confirmation (jamais d'écriture sans « Tu confirmes ? »)
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('L’article interne sera défait : les 2 suggestions de l’IA sont refusées. Tu confirmes ?'); // A75 : le résultat d'abord
  await expect(enregistrer(page)).toHaveText('Oui, défaire l’article interne');
  await capturer(page, info, 'E5-confirmation');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('2 suggestions refusées : l’IA ne les proposera plus.'); // 040 (réponse de Jérôme du 30/11)
  expect(await appels(page)).toEqual(['refuser_suggestion', 'refuser_suggestion']);
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toHaveText('À rapprocher'); // A57 : libre, plus « Refusé »
  await expect(page.locator('[data-action="reprendre"]')).toHaveCount(0);
  await capturer(page, info, 'E5-refus');
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(page.locator('#toasts')).toContainText('Refus annulé : les 2 suggestions sont revenues.');
  expect(await appels(page)).toEqual(['refuser_suggestion', 'refuser_suggestion', 'annuler_refus_suggestion', 'annuler_refus_suggestion']);
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toHaveText('À valider'); // sous-ligne d’un article interne proposé : le groupe est dit par la ligne parent
  // R14 (040) : « Annuler » archive aussi le refus de la paire : aucune pastille « Refusé » ne reste.
  await expect(page.locator('.pastille-refus')).toHaveCount(0);
  expect(await page.evaluate(() => window.__base.tables.v_refus_rapprochements.length)).toBe(0);
});

test('E6 « Demander des suggestions à l\'IA » par la porte du serveur : bouton occupé, avancement, résultat avec son coût gardé jusqu\'à « Fermer », liste relue', async ({ page }, info) => {
  await ouvrirEcran(page, { delaiIA: 700 });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-action="demander-suggestions"]')).toContainText('L’IA réfléchit…');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeDisabled();
  await expect(page.locator('[data-role="resultat-ia"]')).toContainText('Elle propose 1 article interne (2 articles fournisseurs).');
  await expect(page.locator('[data-role="resultat-ia"]')).toContainText('L’IA a regardé tes 4 articles pas encore rapprochés.');
  await expect(page.locator('[data-role="cout-ia"]')).toContainText('Coût de cette demande : environ 0,12 €');
  await expect(page.locator('[data-role="resultat-ia"]')).toContainText('Vérifie-les avant de valider.');
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('4');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
  expect(await appels(page)).toEqual(['suggestions_articles:lancer', 'suggestions_articles:continuer']); // le webhook n8n n'est plus appelé
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E6-ia');
  await page.locator('[data-action="fermer-ia"]').click();
  await expect(page.locator('[data-role="resultat-ia"]')).toBeHidden();
});

test('E6b (relecture I7) base Supabase : le service d\'avant, sa phrase d\'attente d\'avant (« jusqu\'à quatre minutes »), sa phrase de fin', async ({ page }) => {
  await ouvrirEcran(page, { adresseBase: https('abcdefghijklmnop.supabase.co'), delaiIA: 700 });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-role="attente-ia"]')).toContainText('jusqu’à quatre minutes');
  await expect(page.locator('[data-role="attente-ia"]')).not.toContainText('les plus achetés');
  await expect(page.locator('[data-action="arreter-ia"]')).toBeHidden();
  await expect(page.locator('[data-role="resultat-ia"]')).toBeVisible();
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
  expect(await appels(page)).toEqual(['suggestions']); // le webhook d'avant, jamais la porte
});

test('SIA-9 (relecture I4) « Arrêter » arrête entre deux étapes, et reste utilisable à la demande suivante', async ({ page }, info) => {
  await ouvrirEcran(page, { delaiIA: 500, ia: { vagues: 6 } });
  for (const fois of [1, 2]) {
    await page.locator('[data-action="demander-suggestions"]').click();
    const arreter = page.locator('[data-action="arreter-ia"]');
    await expect(arreter).toBeVisible();
    await expect(arreter).toBeEnabled();
    if (fois === 1) await capturer(page, info, 'SIA-9-avancement');
    await arreter.click();
    await expect(page.locator('[data-role="attente-ia"]')).toContainText('l’étape en cours');
    await expect(page.locator('[data-role="resultat-ia"]')).toContainText('La demande a été arrêtée');
    await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
    expect((await appels(page)).filter((x) => x === 'suggestions_articles:arreter')).toHaveLength(fois);
    await page.locator('[data-action="fermer-ia"]').click();
  }
});

test('SIA-1 une demande déjà lancée ailleurs : le bouton est grisé, la phrase dit qui l\'a lancée, et rien n\'est relancé', async ({ page }, info) => {
  await ouvrirEcran(page, { ia: { dejaEnCours: true } });
  await expect(page.locator('[data-role="attente-ia"]')).toContainText('Une demande est déjà en cours (lancée par');
  await expect(page.locator('[data-role="attente-ia"]')).toContainText('10 articles regardés sur 40');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeDisabled();
  expect((await appels(page)).filter((a) => a.endsWith(':lancer'))).toEqual([]);
  await capturer(page, info, 'SIA-1-deja-en-cours');
});

test('SIA-2 refus de la porte : une phrase claire, jamais de technique ; la liste reste lisible', async ({ page }) => {
  await ouvrirEcran(page, { ia: { refus: 'ia_non_reglee' } });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('.erreur[role="alert"]:not([hidden])')).toContainText('La lecture par l’IA n’est pas encore réglée pour cette entreprise.');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
});

test('SIA-3 plafond atteint : la phrase dit le plafond et ce qu\'il reste ; une NOUVELLE demande reste possible', async ({ page }, info) => {
  await ouvrirEcran(page, { ia: { fin: 'plafond', plus: { articles_non_regardes: 1 } } });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-role="resultat-ia"]')).toContainText('plafond de coût (2,00 €). Il reste 1 article');
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
  await capturer(page, info, 'SIA-3-plafond');
});

test('SIA-4 le groupe proposé montre « Pourquoi » et « Confiance » ; sans raison gardée : « – » et un ⓘ', async ({ page }, info) => {
  await ouvrirEcran(page, { ia: {} });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-role="resultat-ia"]')).toBeVisible();
  await deplierTout(page); // la suggestion arrive sous son article interne, replié
  await ligne(page, 'a3').locator('.pastille-rapprochement').click();
  await expect(fenetre(page).locator('[data-role="raison-ia"]')).toContainText('Pourquoi : même vis, longueur identique');
  await expect(fenetre(page).locator('[data-role="raison-ia"]')).toContainText('Confiance : haute');
  await capturer(page, info, 'SIA-4-raison');
});

test('SIA-4b (relecture) la raison n\'est pas gardée : « Pourquoi : – ⓘ · Confiance : – ⓘ », jamais une case vide', async ({ page }, info) => {
  await ouvrirEcran(page, { ia: { sansRaison: true } });
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-role="resultat-ia"]')).toBeVisible();
  await deplierTout(page); // la suggestion arrive sous son article interne, replié
  await ligne(page, 'a3').locator('.pastille-rapprochement').click();
  const raison = fenetre(page).locator('[data-role="raison-ia"]');
  await expect(raison).toContainText('Pourquoi');
  await expect(raison.locator('[data-role="donnee-manquante"]')).toHaveCount(2);
  await expect(raison.locator('[data-role="donnee-manquante"]').first()).toHaveText('–', { useInnerText: true });
  await capturer(page, info, 'SIA-4b-sans-raison');
});

test('SIA-5 (LF-a A-10) une ligne qui n\'est pas un article n\'est plus dans la liste ni dans ses compteurs ; une recherche sans résultat dit où elle est, sans les mots « frais » ni « charge »', async ({ page }, info) => {
  const t = DONNEES();
  t.v_articles_nature = [{ article_fournisseur_id: 'a3', nature: 'frais', origine: 'regle', raison: 'frais de port' }];
  await ouvrirEcran(page, { tables: t });
  await expect(ligne(page, 'a3')).toHaveCount(0);
  await expect(page.locator('.compteur-liste')).not.toContainText('7 articles');
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('zzz');
  await expect(page.locator('[data-role="aucun-frais"]')).toHaveText('Ce n’est pas un article ? Les lignes sans étiquette « Article » restent sur leur facture, pas dans cette liste.');
  // A-12 : la page Articles ouverte (recherche sans résultat comprise) ne montre aucun mot entier « frais » ni « charge ».
  expect(await page.locator('main').innerText()).not.toMatch(/(?<!\p{L})(frais|charges?)(?!\p{L})/iu);
  await capturer(page, info, 'SIA-5-frais-masques');
});

test('E7 filtre « Rapprochés » seul : une ligne par association ; un clic ouvre la fenêtre de l\'association avec ses deux articles', async ({ page }, info) => {
  await ouvrirEcran(page);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association]')).toHaveCount(1);
  const l = page.locator('tr[data-association="r1"]');
  await expect(l).toContainText('Planche sapin 27');
  await expect(l.locator('td[data-libelle="Fournisseurs"]')).toHaveAttribute('title', 'Bois du Sud, Fer et Fils');
  await expect(l.locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E7-associations');
  await l.locator('.pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await expect(fenetre(page).locator('tr[data-article="a2"] .dg-lieu')).toContainText('Agence Nord'); // villes d'achat lues dans la vue des prix
  await expect(fenetre(page).locator('tr[data-article="a1"]')).toContainText('validé');
  await expect(enregistrer(page)).toBeDisabled(); // rien n'a changé : la phrase est dite sous le bouton (A45-2)
  await expect(fenetre(page).locator('[data-role="assoc-rien"]')).toHaveText('Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E7-fenetre');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
});

test('E8 export : le bouton « Exporter » de l\'écran et la section « Sauvegarde » de Réglages donnent un fichier CSV', async ({ page }, info) => {
  await ouvrirEcran(page);
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^articles-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu.startsWith('﻿Fournisseur;Référence;Désignation;Unité;Dernier prix HT;')).toBe(true);
  expect(contenu.split('\r\n').filter(Boolean)).toHaveLength(8); // en-têtes + 7 articles
  expect(contenu).toContain('Bois du Sud;PL27;Planche sapin 27 mm;u;10;01/03/2026;1;Validé;Planche sapin 27;u;1');
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click(); // depuis le 26/11/2026, la sauvegarde de chaque module est repliée sous « Sauvegardes séparées »
  await expect(page.locator('#reglages-export-achatsarticles')).toBeVisible();
  await expect(page.locator('[data-role="aucun-reglage"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E8-reglages');
  const [second] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-achatsarticles"]').click()]);
  expect(second.suggestedFilename()).toMatch(/^articles-\d{4}-\d{2}-\d{2}\.csv$/);
});

test('E9 connexion non réglée : la carte d\'état avec le lien vers Réglages > Connexion à la base, aucune lecture', async ({ page }, info) => {
  await installerFausseBase(page);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('[data-role="achats-etat-texte"]')).toHaveText('Connexion à la base non réglée : Réglages > Connexion à la base');
  await expect(page.locator('tr[data-article]')).toHaveCount(0);
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeDisabled();
  expect(await page.evaluate(() => window.__base.etat.lectures.length)).toBe(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E9-non-regle');
});

test('E10 une écriture refusée par le serveur : le message du serveur est dit, la fenêtre reste ouverte, rien d\'autre n\'est envoyé', async ({ page }, info) => {
  await ouvrirEcran(page, { refus: { creer_article_reference: 'Création impossible pour l’instant.' } });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  const coefs = page.locator('[data-role="assoc-coef"]');
  await coefs.nth(0).fill('1');
  await coefs.nth(1).fill('1');
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.erreur[role="alert"]:not([hidden])')).toContainText('Création impossible pour l’instant.');
  await expect(fenetre(page)).toBeVisible();
  expect(await appels(page)).toEqual(['creer_article_reference']);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E10-refus');
  if (estTelephone(page)) await expect(fenetre(page)).toBeInViewport();
});

// A37 (29/11/2026) : après la dissociation d'un groupe, le clic « Enregistrer » suivant plantait (« Cannot read properties of undefined (reading 'filter') ») :
// le bandeau « Annuler » de la dissociation (items) était lu comme un bandeau de refus (ids). Même écran derrière la porte (Cloud SQL) et derrière Supabase (webhook).
const DONNEES_A37 = () => {
  const d = DONNEES();
  const valide = (a, r) => ({ article_fournisseur_id: a, article_reference_id: r, coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  d.rapprochements_articles = [valide('a1', 'r1'), valide('a2', 'r1'), valide('a3', 'r1'), valide('a5', 'r2'), valide('a6', 'r2')];
  return d;
};
async function defaireAvecConfirmation(page, decocher) {
  for (const id of decocher) await fenetre(page).locator(`tr[data-article="${id}"] input[type=checkbox]`).uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toContainText('L’article interne sera défait');
  await expect(fenetre(page).locator('.avertissement-fort')).toContainText('Tu confirmes ?');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
}
for (const [nom, adresseBase, voie] of [['porte (base Cloud SQL)', undefined, 'porte'], ['base Supabase (webhook)', https('abcdefghijklmnop.supabase.co'), 'webhook']]) {
  test(`A37-3 ${nom} : défaire un groupe de 3, puis défaire un groupe de 2 validé : aucune erreur, les 5 articles redeviennent libres`, async ({ page }, info) => {
    await ouvrirEcran(page, { tables: DONNEES_A37(), adresseBase });
    await page.locator('[data-filtre="valide"]').click();
    await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
    await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(3);
    await defaireAvecConfirmation(page, ['a2', 'a3']);
    await expect(fenetre(page)).toHaveCount(0);
    await expect(page.locator('#toasts')).toContainText('Sorti de l’article interne.');
    await expect(page.locator('tr[data-association="r1"]')).toHaveCount(0);
    // Le second groupe : un des deux articles décoché, puis « Enregistrer » (c'est ce clic qui plantait).
    await page.locator('tr[data-association="r2"] .pastille-rapprochement').click();
    await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
    await expect(fenetre(page).locator('tr[data-article="a5"]')).toContainText('validé');
    await defaireAvecConfirmation(page, ['a6']);
    await expect(fenetre(page)).toHaveCount(0);
    await expect(page.locator('.erreur[role="alert"]:not([hidden])')).toHaveCount(0);
    await expect(page.locator('tr[data-association]')).toHaveCount(0);
    const faits = await page.evaluate(() => window.__appels.map((a) => [a.action, a.voie ?? 'webhook', a.article_reference_id ?? a.article_fournisseur_id]));
    // A43 b : par la porte, UN appel defaire_groupe par groupe défait ; une base Supabase (son n8n ne connaît pas defaire_groupe) garde la série d'avant.
    expect(faits).toEqual(voie === 'porte' ? [['defaire_groupe', 'porte', 'r1'], ['defaire_groupe', 'porte', 'r2']]
      : ['a1', 'a2', 'a3', 'a5', 'a6'].map((a) => ['dissocier_rapprochement', voie, a]));
    expect(await page.evaluate(() => window.__base.tables.rapprochements_articles.length)).toBe(0);
    await capturer(page, info, `A37-degroupage-${voie}`);
  });
}

// A43 b (29/11/2026) : « Oui, défaire le groupe » = UN seul appel defaire_groupe (la base dissocie tout le groupe dans une seule transaction), jamais une série.
test('A43b-1 défaire un groupe de 2 : « Oui, défaire le groupe » envoie UN seul appel defaire_groupe (référence r1), aucun dissocier_rapprochement ; les 2 articles redeviennent libres', async ({ page }, info) => {
  await ouvrirEcran(page);
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await fenetre(page).locator('tr[data-article="a2"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toContainText('L’article interne sera défait');
  await expect(enregistrer(page)).toHaveText('Oui, défaire l’article interne');
  await capturer(page, info, 'A43b-1-confirmation');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('Sorti de l’article interne.');
  const faits = await page.evaluate(() => window.__appels.map((a) => ({ ...a })));
  expect(faits).toEqual([{ action: 'defaire_groupe', article_reference_id: 'r1', article_fournisseur_ids: ['a1', 'a2'], voie: 'porte' }]);
  expect(await page.evaluate(() => window.__base.tables.rapprochements_articles.filter((r) => r.article_reference_id === 'r1').length)).toBe(0);
  await expect(page.locator('tr[data-association="r1"]')).toHaveCount(0);
  await expect(page.locator('.erreur[role="alert"]:not([hidden])')).toHaveCount(0);
  await capturer(page, info, 'A43b-1-groupe-defait');
});

test('A43b-2 cas d’erreur : la base refuse « défaire le groupe » : la fenêtre reste ouverte avec le message, rien n’a bougé, un seul appel', async ({ page }, info) => {
  await ouvrirEcran(page, { refus: { defaire_groupe: 'La base a refusé la demande.' } });
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await fenetre(page).locator('tr[data-article="a2"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await expect(enregistrer(page)).toHaveText('Oui, défaire l’article interne');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toContainText('La base a refusé la demande');
  await expect(fenetre(page)).toHaveCount(1);
  expect(await appels(page)).toEqual(['defaire_groupe']);
  expect(await page.evaluate(() => window.__base.tables.rapprochements_articles.filter((r) => r.article_reference_id === 'r1' && r.valide_le).length)).toBe(2);
  await capturer(page, info, 'A43b-2-refus');
  if (estTelephone(page)) await expect(fenetre(page)).toBeInViewport();
});

test('A37-4 base occupée à l’ouverture : la lecture des villes est réessayée une fois, la fenêtre montre les villes (pas « Villes indisponibles » pour un raté passager)', async ({ page }, info) => {
  await ouvrirEcran(page);
  // Plan C8 (044) : le nombre « Hausses de prix » du menu Achats se compte dans la base (v_hausses_a_traiter) : il ne lit plus les lignes de prix. La panne vise la fenêtre.
  await page.evaluate(() => window.__base.etat.pannesUneFois.add('v_td_prix_lignes'));
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article="a2"] .dg-lieu')).toContainText('Agence Nord');
  await expect(fenetre(page).getByText('Villes indisponibles')).toBeHidden();
  await expect(fenetre(page).getByText('n’a pas pu être relue')).toBeHidden();
  await expect(enregistrer(page)).toHaveText('Enregistrer');
  // 2 lectures par la fenêtre (premier essai + second) ; le menu Achats ne lit plus les lignes de prix (plan C8 : il compte v_hausses_a_traiter).
  expect(await page.evaluate(() => window.__base.etat.lectures.filter((t) => t === 'v_td_prix_lignes').length)).toBe(2);
  await capturer(page, info, 'A37-villes');
});

test('A37-5 cas d’erreur : les villes restent illisibles après le second essai : « Villes indisponibles » est dit, la fenêtre marche quand même', async ({ page }) => {
  await ouvrirEcran(page, { pannes: ['v_td_prix_lignes'] });
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await expect(fenetre(page).getByText('Villes indisponibles')).toBeVisible();
  await expect(fenetre(page).locator('[data-role="assoc-rien"]')).toHaveText('Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer.');
  // 2 lectures par la fenêtre (premier essai + second) ; le menu Achats ne lit plus les lignes de prix (plan C8 : il compte v_hausses_a_traiter).
  expect(await page.evaluate(() => window.__base.etat.lectures.filter((t) => t === 'v_td_prix_lignes').length)).toBe(2);
});

// A45 (29/11/2026) : défauts vus en vrai sur l'écran Articles. Le service qui écrit répond « ok » avant que la lecture voie le changement (`retardEcriture`) :
// l'écran doit montrer tout de suite l'état confirmé, puis relire jusqu'à le voir (comme l'écran Examiner, A30).
const RETARD_MS = 2000;
const basePrete = (page, fn) => expect.poll(() => page.evaluate(fn), { timeout: 8000 });

test('A45-1 rapprocher 2 articles avec un service lent : liste et compteurs à jour tout de suite, cases décochées, barre fermée, « 2 articles rapprochés. »', async ({ page }, info) => {
  await ouvrirEcran(page, { retardEcriture: RETARD_MS });
  await page.locator('[data-filtre="a_rapprocher"]').click();
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('vis');
  await expect(page.locator('tr[data-article]')).toHaveCount(2);
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  const coefs = page.locator('[data-role="assoc-coef"]');
  await coefs.nth(0).fill('1');
  await coefs.nth(1).fill('2'); // C3-2b : le champ est le CONTENU : 2 → coefficient 0,5
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  // Avant que la base n'ait appliqué l'écriture (2 s) : l'écran montre déjà l'état confirmé.
  await expect(page.locator('#toasts')).toContainText('2 articles rapprochés.', { timeout: 1500 });
  await expect(page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre')).toHaveText('1', { timeout: 1500 }); // A57 : a7 (ancien refus) est libre
  await expect(page.locator('.compteur-liste')).toContainText('4 rapprochés', { timeout: 1500 });
  await expect(page.locator('tr[data-article]')).toHaveCount(0, { timeout: 1500 }); // filtre « À rapprocher » : les 2 lignes en sortent
  await expect(page.locator('.barre-action-articles')).toBeHidden();
  await capturer(page, info, 'A45-1-rapprochement');
  // Puis la base rattrape : la liste reste juste (jamais l'ancien état), et sans filtre les 2 lignes sont dans le groupe, décochées.
  await basePrete(page, () => window.__base.tables.rapprochements_articles.filter((r) => ['a3', 'a4'].includes(r.article_fournisseur_id)).length).toBe(2);
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre')).toHaveText('1');
  await page.locator('[data-filtre="a_rapprocher"]').click();
  await expect(interne(page, 'Vis inox 4x40 boîte').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(interne(page, 'Vis inox 4x40 boîte').locator('input[type=checkbox]')).not.toBeChecked();
  await expect(page.locator('.barre-action-articles')).toBeHidden();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A45-1-liste-rechargee');
});

test('A45-1 refuser puis revenir en arrière avec un service lent : « À rapprocher » puis « À valider » tout de suite (A57)', async ({ page }) => {
  await ouvrirEcran(page, { retardEcriture: RETARD_MS });
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await fenetre(page).locator('tr[data-article="a6"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toHaveText('À rapprocher', { timeout: 1500 });
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('0', { timeout: 1500 });
  await basePrete(page, () => window.__base.tables.rapprochements_articles.filter((r) => ['a5', 'a6'].includes(r.article_fournisseur_id)).length).toBe(0);
  expect(await page.evaluate(() => window.__base.tables.suggestions_refusees.filter((r) => ['a5', 'a6'].includes(r.article_fournisseur_id)).length)).toBe(0);
  // « Annuler » (8 s) : les deux suggestions reviennent tout de suite, avant que la base lente ne les montre.
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toContainText('À valider', { timeout: 1500 });
  await expect(ligne(page, 'a6').locator('.pastille-rapprochement')).toContainText('À valider', { timeout: 1500 });
  await basePrete(page, () => window.__base.tables.rapprochements_articles.filter((r) => ['a5', 'a6'].includes(r.article_fournisseur_id)).length).toBe(2);
  await page.waitForTimeout(1500);
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toContainText('À valider');
});

test('A45-2 fenêtre rouverte depuis une liste périmée : « Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer. » sous le bouton, et « existe déjà avec 2 articles »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À rapprocher'); // la liste est lue
  // Quelqu'un (ou un autre onglet) vient de rapprocher a3 et a4 : la liste de l'écran ne le sait pas encore.
  await page.evaluate(() => {
    const t = window.__base.tables;
    t.articles_reference.push({ id: 'r-vis', nom: 'Vis inox 4x40 boîte', unite_reference: 'u', actif: true });
    for (const a of ['a3', 'a4']) t.rapprochements_articles.push({ article_fournisseur_id: a, article_reference_id: 'r-vis', coefficient: 1, valide_le: '2026-11-29T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false });
  });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(fenetre(page).locator('[data-role="assoc-rien"]')).toHaveText('Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer.');
  await expect(fenetre(page).locator('[data-role="assoc-rien"]')).toBeVisible();
  await expect(enregistrer(page)).toBeDisabled();
  await expect(fenetre(page).getByText('ont changé depuis')).toHaveCount(0);
  await expect(fenetre(page)).toContainText('« Vis inox 4x40 boîte » existe déjà avec 2 articles.');
  await expect(fenetre(page)).not.toContainText('sans article');
  await expect(fenetre(page).locator('tr[data-article="a3"]')).toContainText('validé');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A45-2-deja-rapproches');
  expect(await appels(page)).toEqual([]);
});

test('A45-3 décocher jusqu’à 1 article : un seul texte (l’encadré), « Retour » et « Oui, défaire le groupe », aucune mention d’« Annuler »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await fenetre(page).locator('tr[data-article="a2"] input[type=checkbox]').uncheck();
  await expect(fenetre(page).locator('.fa-message')).toHaveText('');
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('L’article interne sera défait : 2 articles redeviennent à rapprocher. Tu confirmes ?'); // A75 : le résultat d'abord
  await expect(fenetre(page).locator('.fa-message')).toHaveText('');
  await expect(page.locator('[data-action="assoc-retour"]')).toHaveText('Retour');
  await expect(enregistrer(page)).toHaveText('Oui, défaire l’article interne');
  const texte = await fenetre(page).innerText();
  expect(texte).not.toMatch(/Annuler|bandeau/i);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A45-3-defaire');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page).locator('.avertissement-fort')).toBeHidden();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('tr[data-association="r1"]')).toHaveCount(0);
});

test('A44 « Coef. » pré-rempli à l\'ouverture de la fenêtre Association : coefficient précédent, 1 si même unité (« par u » = « u »), sinon vide avec le message rouge', async ({ page }, info) => {
  const tables = DONNEES();
  tables.articles_fournisseur.find((a) => a.id === 'a4').unite = 'par u';
  tables.rapprochements_articles.find((r) => r.article_fournisseur_id === 'a2').coefficient = 2.5;
  await ouvrirEcran(page, { tables });
  // Le groupe « Planche sapin 27 » (unité « u ») et deux articles libres : a4 (« par u ») et a7 (« kg »).
  await ligne(page, 'a1').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await ligne(page, 'a7').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(fenetre(page)).toBeVisible();
  const coef = (id) => fenetre(page).locator(`tr[data-article="${id}"] [data-role="assoc-coef"]`);
  await expect(coef('a1')).toHaveValue('1'); // A44-1 : coefficient enregistré
  await expect(coef('a2')).toHaveValue('0,4'); // A44-1 : coefficient enregistré (2,5), montré en contenu (1 ÷ 2,5), jamais remplacé par 1
  await expect(coef('a4')).toHaveValue('1'); // A44-2 : « par u » = « u »
  await expect(coef('a7')).toHaveValue(''); // A44-3 : « kg » contre « u » : vide
  await expect(fenetre(page).locator('tr[data-article="a7"] .erreur')).toHaveText('Indique un nombre plus grand que 0 (par exemple 1,59).');
  await expect(fenetre(page).locator('tr[data-article="a4"] .erreur')).toBeHidden();
  await expect(enregistrer(page)).toBeDisabled();
  if (estTelephone(page)) await expect(fenetre(page)).toBeInViewport();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A44-coef-prerempli');
  // Le pré-remplissage reste modifiable ; la valeur pré-remplie de a4 est celle envoyée au serveur.
  await coef('a7').fill('5'); // C3-2b : contenu 5 → coefficient 0,2
  await coef('a4').fill('1,5');
  await coef('a4').fill('1');
  await expect(enregistrer(page)).toBeEnabled();
  await enregistrer(page).click(); // ajout à une association validée : confirmation d'abord
  await expect(fenetre(page).locator('.avertissement-fort')).toBeVisible();
  await page.waitForTimeout(500); // délai de sécurité de la confirmation (DELAI_CONFIRMATION_MS)
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const corps = await page.evaluate(() => window.__appels.filter((a) => a.action === 'valider_rapprochement').map((a) => [a.article_fournisseur_id, a.coefficient]));
  expect(corps).toEqual([['a4', 1], ['a7', 0.2]]);
});

// A43 (a) : « un groupe, c'est 2 éléments minimum » (Jérôme). Un rapprochement validé à UN SEUL article affiche une pastille grise « Sans équivalent » (A75, avant « Seul »), jamais « Article interne · 1 ».
const DONNEES_SEUL = () => {
  const t = DONNEES();
  t.articles_fournisseur.push({ id: 'a8', fournisseur_id: 'f3', reference: 'AGG20', designation: 'Agglo 20 cm', unite: 'u', created_at: T0 });
  t.articles_reference.push({ id: 'r3', nom: 'Murs en agglo 20 cm, main-d’œuvre', unite_reference: 'u', actif: true });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a8', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  return t;
};
test('A43a / A75-3.1 un rapprochement à un seul article affiche « Sans équivalent » (gris), un groupe de 2 garde « Article interne · 2 », le filtre « Rapprochés » le compte toujours', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_SEUL() });
  // A43a-1 : liste, recherche « agglo » : « Sans équivalent », pas « Groupe … · 1 ».
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('agglo');
  const p = ligne(page, 'a8').locator('.pastille-rapprochement');
  await expect(p).toHaveText('Sans équivalent');
  await expect(p).toHaveClass(/badge-seul/);
  await expect(p).not.toHaveClass(/badge-succes/);
  await expect(page.locator('.pastille-rapprochement', { hasText: /· 1$/ })).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A43a-seul');
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('');
  // A43a-2 : le groupe de 2 garde sa pastille verte.
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  // A43a-3 : le filtre « Rapprochés » compte l'article seul (3 articles rapprochés) ; vue par association : « Sans équivalent » et « Article interne · 2 ».
  await expect(page.locator('[data-filtre="valide"] .filtre-rapide-nombre')).toHaveText('3');
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association]')).toHaveCount(2);
  await expect(page.locator('tr[data-association="r3"] .pastille-rapprochement')).toHaveText('Sans équivalent');
  await expect(page.getByText('Seul', { exact: true })).toHaveCount(0); // A75-3.1 : le mot « Seul » n'apparaît plus à l'écran
  await expect(page.locator('tr[data-association="r3"] .pastille-rapprochement')).toHaveClass(/badge-seul/);
  await expect(page.locator('tr[data-association="r1"] .pastille-rapprochement')).toHaveText('Article interne · 2');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A43a-rapproches');
});

// A57 (décision de Jérôme du 29/11/2026, migration 030) : refuser une suggestion ne laisse plus de trace ; l'article est libre (« À rapprocher ») et l'IA pourra le reproposer.
// La bulle dit seulement « Suggestion refusée : l’IA ne la proposera plus. » (040) ; son bouton « Annuler » remet la suggestion lue juste avant (même article interne, même coefficient).
const DONNEES_A57 = () => {
  const d = DONNEES();
  d.rapprochements_articles.push({ article_fournisseur_id: 'a7', article_reference_id: 'r2', coefficient: 2, valide_le: null, valide_par: null, suggere_par_ia: true });
  return d;
};
test('A57 refuser une suggestion : l’article est libre, plus de « Refusé » ni de « Reprendre » ; « Annuler » remet la même suggestion', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A57() });
  // A57-2 : ni filtre, ni compteur « refusés », ni case « Refusés » dans la fenêtre Filtres.
  await expect(page.locator('.compteur-liste')).not.toContainText(/refus/i);
  await expect(page.locator('[data-filtre="refusee"]')).toHaveCount(0);
  await page.locator('[data-action="ouvrir-filtres"]').click();
  await expect(page.getByRole('dialog')).toContainText('À rapprocher');
  await expect(page.getByRole('dialog')).not.toContainText(/Refus/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Un groupe de 3 suggestions : on décoche a7, les deux autres sont validées du même clic, a7 est refusée.
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(3);
  await fenetre(page).locator('tr[data-article="a7"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toContainText('1 suggestion de l’IA décochée est refusée.');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  // A57-3 : la bulle, mot pour mot, sans parler du bouton ; le bouton « Annuler » est bien là.
  const bulle = page.locator('#toasts .toast', { hasText: 'Suggestion refusée' });
  await expect(bulle).toContainText('Suggestion refusée : l’IA ne la proposera plus.'); // 040 (réponse de Jérôme du 30/11)
  await expect(bulle.locator('[data-action="toast-action"]')).toHaveText('Annuler');
  expect(await appels(page)).toEqual(['valider_rapprochement', 'valider_rapprochement', 'refuser_suggestion']);
  // A57-1 : l'article est libre, sans bouton « Reprendre » ; aucun refus n'est écrit.
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  await expect(page.locator('[data-action="reprendre"]')).toHaveCount(0);
  await expect(page.locator('.compteur-liste')).not.toContainText(/refus/i);
  expect(await page.evaluate(() => window.__base.tables.suggestions_refusees.filter((r) => r.article_fournisseur_id !== 'a7' || r.refuse_le !== '2026-03-01T10:00:00Z').length)).toBe(0);
  expect(await page.evaluate(() => window.__base.etat.lectures.includes('suggestions_refusees'))).toBe(false);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A57-refus-libre');
  // A57-4 : « Annuler » remet la suggestion lue avant le refus (r2, coefficient 2), par la porte.
  await bulle.locator('[data-action="toast-action"]').click();
  await expect(page.locator('#toasts')).toContainText('Refus annulé : la suggestion est revenue.');
  const dernier = await page.evaluate(() => window.__appels.at(-1));
  expect(dernier).toEqual({ action: 'annuler_refus_suggestion', article_fournisseur_id: 'a7', article_reference_id: 'r2', coefficient: 2, voie: 'porte' });
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).not.toHaveText('À rapprocher');
  expect(await page.evaluate(() => window.__base.tables.rapprochements_articles.find((r) => r.article_fournisseur_id === 'a7'))).toEqual({ article_fournisseur_id: 'a7', article_reference_id: 'r2', coefficient: 2, valide_le: null, valide_par: null, suggere_par_ia: true });
  await capturer(page, info, 'A57-annule');
});

test('A57 cas d’erreur : l’article a été rapproché entre-temps : « Annuler » dit que la suggestion n’est pas revenue, rien ne casse', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A57() });
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await fenetre(page).locator('tr[data-article="a7"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const bulle = page.locator('#toasts .toast', { hasText: 'Suggestion refusée' });
  await expect(bulle).toContainText('Suggestion refusée : l’IA ne la proposera plus.'); // 040 (réponse de Jérôme du 30/11)
  // Quelqu'un rapproche a7 entre-temps.
  await page.evaluate(() => window.__base.tables.rapprochements_articles.push({ article_fournisseur_id: 'a7', article_reference_id: 'r1', coefficient: 1, valide_le: '2026-11-29T10:00:00Z', valide_par: 'Autre', suggere_par_ia: false }));
  await bulle.locator('[data-action="toast-action"]').click();
  await expect(page.locator('.erreur[role="alert"]:not([hidden])')).toContainText('la suggestion n’est pas revenue');
  await expect(page.locator('.erreur[role="alert"]:not([hidden])')).not.toContainText(/Annuler|Reprendre/);
  await expect(ligne(page, 'a7')).toHaveAttribute('data-parent', 'r1'); // la liste est relue : a7 est rapproché
  await capturer(page, info, 'A57-erreur');
});

// A57 (décision de Jérôme du 30/11) : maison de Jérôme (base Supabase) : son n8n garde encore le refus en base. La bulle ne dit donc pas « libre » ;
// « Annuler » part par le webhook avec l'ancien geste reprendre_suggestion et la suggestion revient.
test('A57 base Supabase : la bulle dit seulement « Suggestion refusée. » (pas « libre ») ; « Annuler » envoie reprendre_suggestion par le webhook', async ({ page }, info) => {
  // Sans l'ancien refus inventé de a7 (DONNEES) : chez Jérôme, un article suggéré n'a pas de refus en cours.
  const tables = DONNEES_A57();
  tables.suggestions_refusees = tables.suggestions_refusees.filter((r) => r.article_fournisseur_id !== 'a7');
  await ouvrirEcran(page, { tables, adresseBase: https('abcdefghijklmnop.supabase.co') });
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await fenetre(page).locator('tr[data-article="a7"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const bulle = page.locator('#toasts .toast', { hasText: 'Suggestion refusée' });
  await expect(bulle).toContainText('Suggestion refusée.');
  await expect(bulle).not.toContainText(/libre/);
  await expect(bulle.locator('[data-action="toast-action"]')).toHaveText('Annuler');
  await capturer(page, info, 'A57-supabase-refus');
  await bulle.locator('[data-action="toast-action"]').click();
  await expect(page.locator('#toasts')).toContainText('Refus annulé : la suggestion est revenue.');
  const dernier = await page.evaluate(() => window.__appels.at(-1));
  expect([dernier.action, dernier.voie ?? 'webhook', dernier.article_fournisseur_id]).toEqual(['reprendre_suggestion', 'webhook', 'a7']);
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).not.toHaveText('À rapprocher');
});

// ---------------------------------------------------------------- 040 (30/11/2026) : un refus de suggestion est mémorisé (la PAIRE article / article interne) ;
// l'IA ne repropose plus la même paire. L'écran montre « Refusé par … » sur un article libre et permet « Autoriser l’IA à le reproposer » dans sa fenêtre Association.
const refusDe = (article, reference, refusePar = 'lea@exemple.test', parOu = 'ecran', refuseLe = '2026-11-30T10:00:00Z') =>
  ({ article_fournisseur_id: article, article_reference_id: reference, refuse_par: refusePar, refuse_le: refuseLe, par_ou: parOu });
const DONNEES_REFUS = (...refus) => { const t = DONNEES(); t.v_refus_rapprochements = refus; return t; };

test('R10 un article libre refusé par la personne connectée : « À rapprocher » puis la pastille grise « Refusé par toi » ; infobulle avec la date et le nom de l’article interne', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r2')) });
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  const p = ligne(page, 'a7').locator('.pastille-refus');
  await expect(p).toHaveText('Refusé par toi');
  await expect(p).toHaveClass(/badge-refus/);
  await expect(p).toHaveAttribute('title', 'Refusé par toi le 30/11/2026 : « Colle à bois »');
  // Ordre : « À rapprocher » d'abord, puis « Refusé par toi ».
  expect(await ligne(page, 'a7').locator('.cellule-pastille .badge').evaluateAll((els) => els.map((e) => e.textContent.trim()))).toEqual(['À rapprocher', 'Refusé par toi']);
  // Un seul article a un refus : aucune autre pastille « Refusé ».
  await expect(page.locator('.pastille-refus')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R10-refuse-par-toi');
});

test('R11 refusé par une autre personne : « Refusé par <prénom> » (tiré de l’adresse) ; refusé par un assistant : « Refusé par l’assistant » ; jamais plus de 4 mots', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r2', 'paul.martin@exemple.test'), refusDe('a3', 'r1', 'lea@exemple.test', 'assistant:claude')) });
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveText('Refusé par Paul');
  await expect(ligne(page, 'a3').locator('.pastille-refus')).toHaveText('Refusé par l’assistant');
  for (const t of await page.locator('.pastille-refus').allTextContents()) expect(t.trim().split(/\s+/).length).toBeLessThanOrEqual(4);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R11-refuse-par-prenom');
});

test('R12 fenêtre Association d’un article libre refusé : la ligne du refus et « Autoriser l’IA à le reproposer » ; un clic → un seul appel oublier_refus_suggestion, la bulle, la ligne et la pastille disparaissent', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r2')) });
  // Un clic sur la pastille « Refusé par toi » ouvre la fiche de l'article (sa fenêtre Association, lui seul).
  await ligne(page, 'a7').locator('.pastille-refus').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(1);
  const l = fenetre(page).locator('.dg-refus-ligne');
  await expect(l).toHaveCount(1);
  await expect(l).toContainText('Refusé par toi le 30/11/2026 : « Colle à bois »');
  const bouton = l.locator('[data-action="oublier-refus"]');
  await expect(bouton).toHaveText('Autoriser l’IA à le reproposer');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R12-oublier-avant');
  await bouton.click();
  await expect(page.locator('#toasts')).toContainText('Refus oublié : l’IA pourra reproposer cet article.');
  await expect(fenetre(page).locator('.dg-refus-ligne')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.action === 'oublier_refus_suggestion'))).toEqual([
    { action: 'oublier_refus_suggestion', article_fournisseur_id: 'a7', article_reference_id: 'r2', voie: 'porte' }]);
  await capturer(page, info, 'R12-oublier-apres');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveCount(0);
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  expect(await appels(page)).toEqual(['oublier_refus_suggestion']);
});

test('R13 cas d’erreur : « Autoriser l’IA à le reproposer » refusé par le serveur : le message sur la ligne, rien ne bouge', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le serveur simulé refuse « Autoriser l’IA à le reproposer » exprès' });
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r2')), refus: { oublier_refus_suggestion: 'Ce refus n’a pas pu être oublié (essai).' } });
  await ligne(page, 'a7').locator('.pastille-refus').click();
  const l = fenetre(page).locator('.dg-refus-ligne');
  await l.locator('[data-action="oublier-refus"]').click();
  await expect(l.locator('.erreur[role="alert"]')).toBeVisible();
  await expect(l.locator('.erreur[role="alert"]')).toContainText('Ce refus n’a pas pu être oublié (essai).');
  await expect(l).toHaveCount(1);
  await expect(l.locator('[data-action="oublier-refus"]')).toBeEnabled();
  expect(await page.evaluate(() => window.__base.tables.v_refus_rapprochements.length)).toBe(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R13-erreur');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveText('Refusé par toi');
});

test('R13 cas vide : aucun refus en cours : aucune pastille « Refusé », la fiche d’un article libre n’a aucune ligne de refus', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await expect(page.locator('.pastille-refus')).toHaveCount(0);
  await ligne(page, 'a3').locator('td[data-libelle="Fournisseur"]').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('.dg-refus-ligne')).toHaveCount(0);
  await expect(fenetre(page).locator('[data-action="oublier-refus"]')).toHaveCount(0);
});

test('R13 vue des refus illisible (base sans 040) : l’écran charge comme avant, sans pastille ni bouton', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue des refus simulée répond une erreur exprès' });
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r2')), pannes: ['v_refus_rapprochements'] });
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  await expect(page.locator('.pastille-refus')).toHaveCount(0);
  await ligne(page, 'a7').locator('td[data-libelle="Fournisseur"]').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('[data-action="oublier-refus"]')).toHaveCount(0);
});

test('R14 refuser dans la fenêtre sans « Annuler » : après la relecture, les articles refusés montrent « Refusé par toi »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await fenetre(page).locator('tr[data-article="a6"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('2 suggestions refusées : l’IA ne les proposera plus.');
  await expect(ligne(page, 'a5').locator('.pastille-refus')).toHaveText('Refusé par toi');
  await expect(ligne(page, 'a6').locator('.pastille-refus')).toHaveText('Refusé par toi');
  await expect(ligne(page, 'a5').locator('.pastille-refus')).toHaveAttribute('title', 'Refusé par toi le 30/11/2026 : « Colle à bois »');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R14-apres-refus');
});

test('R15 rapprocher soi-même un article avec l’article interne refusé (cases, « Ajouter au groupe », « Enregistrer ») : accepté, la pastille « Refusé » disparaît', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_REFUS(refusDe('a7', 'r1')) });
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveText('Refusé par toi');
  await ligne(page, 'a1').locator('input[type=checkbox]').check();
  await ligne(page, 'a7').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="ouvrir-association"]')).toHaveText('Ajouter à l’article interne « Planche sapin 27 »');
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(fenetre(page)).toBeVisible();
  // La fenêtre a fini de relire ses articles et leurs villes (a1 : Manosque) avant qu'on tape : comme une personne, jamais au milieu de la relecture.
  await expect(fenetre(page).locator('tr[data-article="a1"] .dg-lieu')).toContainText('Manosque');
  // a7 n'a pas la même unité (kg) que l'article interne (u) : le coefficient est à écrire.
  await fenetre(page).locator('tr[data-article="a7"] [data-role="assoc-coef"]').fill('1');
  await expect(enregistrer(page)).toBeEnabled();
  await enregistrer(page).click(); // groupe déjà validé : confirmation d'abord (jamais d'écriture sans « Tu confirmes ? »)
  await expect(fenetre(page).locator('.avertissement-fort')).toContainText('Tu confirmes ?');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const valides = await page.evaluate(() => window.__appels.filter((a) => a.action === 'valider_rapprochement').map((a) => [a.article_fournisseur_id, a.article_reference_id]));
  expect(valides).toContainEqual(['a7', 'r1']);
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 3');
  await expect(ligne(page, 'a7').locator('.pastille-refus')).toHaveCount(0);
  expect(await page.evaluate(() => window.__base.tables.v_refus_rapprochements.length)).toBe(0);
  await capturer(page, info, 'R15-rapproche-quand-meme');
});

// A58 : une suggestion de l'IA n'est pas un rapprochement validé. Données : a3 est une suggestion de l'IA pour le groupe VALIDÉ « Planche sapin 27 » (a1, a2).
const DONNEES_A58 = () => {
  const t = DONNEES();
  t.rapprochements_articles.push({ article_fournisseur_id: 'a3', article_reference_id: 'r1', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
  return t;
};
test('A58 un article refusé + un article « À valider · groupe de 2 » : « 2 libres » et « Rapprocher ces 2 articles », la validation remplace la suggestion ; un groupe validé ne compte pas les suggestions', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A58() });
  // Un groupe validé de 2 + 1 suggestion de l'IA : la pastille du groupe reste « · 2 » ; la suggestion garde « À valider · groupe de 3 ».
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À valider'); // sous-ligne d’un article interne proposé (le groupe est dit par la ligne parent)
  // Le cas de Jérôme : un article dont la suggestion a été refusée (A57 : libre, « À rapprocher ») et un article suggéré par l'IA dans un autre groupe.
  await expect(ligne(page, 'a7').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  await expect(ligne(page, 'a5').locator('.pastille-rapprochement')).toHaveText('À valider');
  await ligne(page, 'a7').locator('input[type=checkbox]').check();
  await ligne(page, 'a5').locator('input[type=checkbox]').check();
  await expect(page.locator('.baa-texte')).toHaveText('2 articles cochés : 2 libres');
  await expect(page.locator('[data-action="ouvrir-association"]')).toHaveText('Rapprocher ces 2 articles');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A58-bandeau');
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(fenetre(page)).toBeVisible();
  const coefs = page.locator('[data-role="assoc-coef"]');
  await coefs.nth(0).fill('1');
  await coefs.nth(1).fill('1');
  // Dans cette fenêtre, la suggestion vers l'autre groupe n'est pas présentée comme un membre « suggéré par l'IA ».
  await expect(fenetre(page).getByText('suggéré par l’IA')).toHaveCount(0);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('#toasts')).toContainText('2 articles rapprochés.');
  expect(await appels(page)).toEqual(['creer_article_reference', 'valider_rapprochement', 'valider_rapprochement']);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.action === 'valider_rapprochement').map((a) => a.article_fournisseur_id).sort())).toEqual(['a5', 'a7']);
  // a5 n'est plus que dans le nouveau groupe (la ligne de sa suggestion est mise à jour sur place, comme le SQL) ; a6, resté seul dans l'ancienne suggestion, redevient « À rapprocher »
  // (A59-4, 031 : sa suggestion est archivée en base).
  const nouveau = page.locator('tr.ligne-association', { hasText: 'COL1' });
  await expect(nouveau.locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await deplierTout(page);
  await expect(ligne(page, 'a5')).toHaveAttribute('data-parent', /./);
  await expect(ligne(page, 'a7')).toHaveAttribute('data-parent', /./);
  await expect(ligne(page, 'a6').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  const lignesBase = await page.evaluate(() => window.__base.tables.rapprochements_articles.filter((r) => ['a5', 'a7'].includes(r.article_fournisseur_id))
    .map((r) => [r.article_fournisseur_id, r.article_reference_id !== 'r2', !!r.valide_le, r.suggere_par_ia]).sort());
  // Une seule ligne en cours par article, vers le nouvel article interne, validée. A59-1 (031) : l'IA avait proposé a5 vers r2, pas vers ce nouvel
  // article interne : suggere_par_ia passe à faux (l'infobulle « proposé par l'IA » ne ment plus) ; a7 non plus.
  expect(lignesBase).toEqual([['a5', true, true, false], ['a7', true, true, false]]);
  // A59-4 (031) : la suggestion de a6, restée seule sur r2, est archivée (pas refusée).
  expect(await page.evaluate(() => window.__base.tables.rapprochements_articles.some((r) => r.article_fournisseur_id === 'a6'))).toBe(false);
  expect(await page.evaluate(() => window.__base.tables.suggestions_refusees.some((s) => s.article_fournisseur_id === 'a6'))).toBe(false);
  expect(await page.evaluate(() => window.__base.tables.suggestions_refusees.some((s) => s.article_fournisseur_id === 'a7'))).toBe(false);
});

test('A36-2 un article libre s’ouvre au clic (sa fiche : la fenêtre Association avec lui seul), la case ne l’ouvre pas, Entrée l’ouvre, pas de bouton « + » (table reflet)', async ({ page }, info) => {
  await ouvrirEcran(page);
  // A36-2-1 : clic sur la ligne d'un article libre (a3, « À rapprocher ») : sa fiche s'ouvre, avec lui seul et la phrase qui dit comment le rapprocher.
  await ligne(page, 'a3').locator('td[data-libelle="Fournisseur"]').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(1);
  await expect(fenetre(page).locator('tr[data-article="a3"]')).toContainText('Vis inox 4x40 boîte');
  await expect(fenetre(page)).toContainText('Seul pour l’instant : coche-le avec un autre article dans la liste, ou marque-le « Sans équivalent ».');
  await expect(enregistrer(page)).toBeDisabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A36-2-fiche-libre');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // A36-2-2 : la case à cocher garde son action : elle coche, sans ouvrir la fiche.
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.barre-action-articles')).toBeVisible();
  await ligne(page, 'a3').locator('input[type=checkbox]').uncheck();
  await expect(page.locator('.barre-action-articles')).toBeHidden();
  // A36-2-3 : Entrée sur la ligne qui a le focus ouvre la fiche ; un article rapproché ouvre toujours son association (2 articles).
  await ligne(page, 'a1').focus();
  await page.keyboard.press('Enter');
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // A36-2-4 : table reflet des factures des fournisseurs : pas de bouton « + » (décision de Jérôme du 29/11) ; le bouton jaune reste « Demander des suggestions à l'IA ».
  await expect(page.locator('.page-actions .bouton-principal')).toHaveCount(1);
  await expect(page.locator('[data-action="demander-suggestions"]')).toHaveClass(/bouton-principal/);
  await expect(page.locator('[data-action="nouvel-article"]')).toHaveCount(0);
  await expect(page.locator('.page-actions, .page-tete').getByRole('button', { name: /^\+?\s*Article$/ })).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
});

// ---------------------------------------------------------------- A39 partie 2 (30/11/2026) : l'écran Articles en « vue table », comme Factures (PR 829) :
// une ligne par article (ou par article interne dans « Rapprochés ») ; les filtres portent sur les colonnes de l'onglet affiché, un groupe par colonne dans l'ordre ;
// l'entonnoir ouvre son groupe et devient coloré ; chaque colonne se trie (second clic : sens inverse) ; la ligne ouvre ce qu'elle ouvrait (la fenêtre Association) ;
// table reflet : pas de bouton « + » ; une suggestion de l'IA ne ressemble jamais à un rapprochement validé.
const entonnoir = (page, col) => page.locator(`[data-action="filtrer-colonne"][data-colonne="${col}"]`);
const fenetreFiltres = (page) => page.locator('.dialogue-filtres');
const appliquer = (page) => fenetreFiltres(page).getByRole('button', { name: 'Appliquer' }).click();
const lignesArticles = (page) => page.locator('tr[data-article]');
const groupesFiltres = (page) => fenetreFiltres(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => `${e.dataset.groupe}:${e.dataset.type}`));
const colonnesTableau = (page) => page.locator('thead th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne));

test('A39-2-1 une ligne par article, une colonne par information, en-têtes visibles (téléphone compris) ; pas de bouton « + »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(lignesArticles(page)).toHaveCount(7);
  expect(await colonnesTableau(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', colonneCout(AN), colonneCout(AVANT), 'rapprochement']); // A75 : + « Acheté (12 mois) » ; + « Coût de la hausse » (deux dates)
  for (const tri of ['designation', 'fournisseur', 'prix', 'achete', 'etat']) await expect(page.locator(`[data-tri="${tri}"]`)).toBeVisible();
  await expect(page.locator('[data-action="nouvel-article"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A39-2-1-une-ligne-par-article');
});

test('A39-2-2 « Filtres » : un groupe par colonne de l\'onglet affiché, dans l\'ordre, du bon type ; l\'entonnoir ouvre son groupe et devient coloré', async ({ page }, info) => {
  await ouvrirEcran(page);
  await page.locator('[data-action="ouvrir-filtres"]').click();
  expect(await groupesFiltres(page)).toEqual(['favoris:valeurs', 'article:contient', 'fournisseur:valeurs', 'prix:montant', 'achete:montant', 'poids:valeurs', 'rapprochement:valeurs']); // A75 : + « Acheté (12 mois) »
  await expect(fenetreFiltres(page).locator('[data-groupe="fournisseur"] .liste-a-cases')).toHaveCount(0); // 3 fournisseurs : cases en ligne
  // La suggestion de l'IA garde son étincelle : elle ne ressemble pas à un rapprochement validé.
  await expect(fenetreFiltres(page).locator('[data-groupe="rapprochement"] label:has(input[data-valeur="suggere"]) svg')).toHaveCount(1);
  await expect(fenetreFiltres(page).locator('[data-groupe="rapprochement"] label:has(input[data-valeur="valide"]) svg')).toHaveCount(0);
  // A57 : la colonne « Rapprochement » n'a plus de valeur « Refusés » (un refus rend l'article libre).
  await expect(fenetreFiltres(page).locator('[data-groupe="rapprochement"] input[data-valeur="refusee"]')).toHaveCount(0);
  await capturer(page, info, 'A39-2-2-filtres-par-colonne');
  await page.keyboard.press('Escape');
  await expect(fenetreFiltres(page)).toHaveCount(0);
  // Article : contient.
  await entonnoir(page, 'article').click();
  await expect(fenetreFiltres(page).getByLabel('Article fournisseur : contient')).toBeFocused();
  await fenetreFiltres(page).getByLabel('Article fournisseur : contient').fill('vis');
  await appliquer(page);
  await expect(lignesArticles(page)).toHaveCount(2);
  await expect(entonnoir(page, 'article')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'article')).toHaveClass(/est-filtree/);
  const fond = (col) => entonnoir(page, col).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('article')).not.toBe(await fond('prix'));
  await expect(page.locator('.pastille-filtre')).toContainText('Article fournisseur contient « vis »');
  await capturer(page, info, 'A39-2-2-entonnoir-colore');
  await page.getByRole('button', { name: 'Retirer le filtre : Article fournisseur contient « vis »' }).click();
  await expect(lignesArticles(page)).toHaveCount(7);
  // Dernier prix HT : de … à ….
  await entonnoir(page, 'prix').click();
  await expect(fenetreFiltres(page).getByLabel('Dernier prix HT : de')).toBeFocused();
  await fenetreFiltres(page).getByLabel('Dernier prix HT : de').fill('20');
  await appliquer(page);
  await expect(lignesArticles(page)).toHaveCount(2); // a3 (30 €) et a4 (25 €)
  await expect(entonnoir(page, 'prix')).toHaveAttribute('data-filtree', 'oui');
  // Fournisseur : valeurs.
  await entonnoir(page, 'fournisseur').click();
  await cocherFiltre(fenetreFiltres(page).locator('[data-groupe="fournisseur"]').getByRole('checkbox', { name: 'Fer et Fils' }));
  await appliquer(page);
  await expect(lignesArticles(page)).toHaveCount(1);
  await expect(ligne(page, 'a4')).toHaveCount(1);
  await expect(entonnoir(page, 'rapprochement')).toHaveAttribute('data-filtree', 'non');
});

test('A39-2-3 chaque colonne se trie par son en-tête ; un second clic inverse ; cliquer l\'entonnoir ne trie pas', async ({ page }, info) => {
  await ouvrirEcran(page);
  const ordre = () => lignesArticles(page).evaluateAll((els) => els.map((e) => e.dataset.article));
  for (const [col, tri] of [['fournisseur', 'fournisseur'], ['prix', 'prix'], ['rapprochement', 'etat'], ['article', 'designation']]) {
    await page.locator(`[data-tri="${tri}"]`).click();
    await expect(page.locator(`th[data-colonne="${col}"]`)).not.toHaveAttribute('aria-sort', 'none');
    await expect(page.locator('th[aria-sort="ascending"], th[aria-sort="descending"]')).toHaveCount(1);
  }
  await expect(page.locator('th[data-colonne="article"]')).toHaveAttribute('aria-sort', 'ascending');
  const avant = await ordre();
  await page.locator('[data-tri="designation"]').click();
  await expect(page.locator('th[data-colonne="article"]')).toHaveAttribute('aria-sort', 'descending');
  expect(await ordre()).toEqual([...avant].reverse());
  await entonnoir(page, 'prix').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('th[data-colonne="article"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('th[data-colonne="prix"]')).toHaveAttribute('aria-sort', 'none');
  await capturer(page, info, 'A39-2-3-tri-colonne');
});

test('A39-2-4 la ligne ouvre toujours ce qu\'elle ouvrait : la fenêtre Association, filtre posé', async ({ page }, info) => {
  await ouvrirEcran(page);
  await entonnoir(page, 'article').click();
  await fenetreFiltres(page).getByLabel('Article fournisseur : contient').fill('planche');
  await appliquer(page);
  await expect(lignesArticles(page)).toHaveCount(2);
  await ligne(page, 'a1').locator('td[data-libelle="Fournisseur"]').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await capturer(page, info, 'A39-2-4-ligne-ouvre-association');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
});

test('A39-2-6 onglet « Rapprochés » : ses propres colonnes et ses filtres (Groupe / Sans équivalent, État des articles gardé) ; le filtre posé suit l\'onglet', async ({ page }, info) => {
  await ouvrirEcran(page);
  await entonnoir(page, 'article').click();
  await fenetreFiltres(page).getByLabel('Article fournisseur : contient').fill('planche');
  await appliquer(page);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association]')).toHaveCount(1);
  expect(await colonnesTableau(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', colonneCout(AN), colonneCout(AVANT), 'rapprochement']); // A75 : + « Acheté (12 mois) » ; + « Coût de la hausse » (deux dates)
  await expect(page.locator('th[data-colonne="article"]')).toContainText('Article'); // l'en-tête dit « Article »
  await expect(entonnoir(page, 'article')).toHaveAttribute('data-filtree', 'oui'); // le filtre posé suit l'onglet
  await page.locator('[data-action="ouvrir-filtres"]').click();
  expect(await groupesFiltres(page)).toEqual(['favoris:valeurs', 'article:contient', 'fournisseur:valeurs', 'prix:montant', 'achete:montant', 'poids:valeurs', 'rapprochement:valeurs', 'etats:valeurs']);
  await expect(fenetreFiltres(page).getByLabel('Article interne : contient')).toHaveValue('planche');
  await fenetreFiltres(page).locator('[data-groupe="rapprochement"]').getByRole('checkbox', { name: 'Sans équivalent' }).check();
  await capturer(page, info, 'A39-2-6-rapproches-filtres');
  await appliquer(page);
  await expect(page.locator('tr[data-association]')).toHaveCount(0); // r1 est un article interne de 2
  await expect(page.locator('.pastille-filtre')).toHaveText([/Article interne contient « planche »/, /Rapprochement : Sans équivalent/]);
  // Aucune ligne : le tableau laisse la place à la phrase « Aucun article ne correspond… » (pas d'en-tête à colorer).
  await expect(page.getByText('Aucun article ne correspond à ta recherche ou à tes filtres.')).toBeVisible();
  await page.getByRole('button', { name: 'Retirer le filtre : Rapprochement : Sans équivalent' }).click();
  await expect(page.locator('tr[data-association]')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

// ------------------------------------------------------------------ A75 (30/11/2026)
// « Poids € » (Pareto en euros sur 12 mois, calculé par la base : vue v_td_articles_poids de la migration 035), deux pastilles sur une ligne validée qui a des
// suggestions, « Sans équivalent », alignement des pastilles, fenêtre « Association » (effet des cases, résultat en tête). Sans la vue (fausse base sans la table :
// 404), l'écran garde son comportement d'avant : c'est le cas de tous les tests plus haut.
const POIDS = () => [
  { article_fournisseur_id: 'a4', achete_ht_12_mois: 50, nb_factures_12_mois: 1, poids: 'A' },
  { article_fournisseur_id: 'a1', achete_ht_12_mois: 40, nb_factures_12_mois: 2, poids: 'A' },
  { article_fournisseur_id: 'a3', achete_ht_12_mois: 30, nb_factures_12_mois: 1, poids: 'A' },
  { article_fournisseur_id: 'a2', achete_ht_12_mois: 12, nb_factures_12_mois: 1, poids: 'B' },
  { article_fournisseur_id: 'a5', achete_ht_12_mois: 9, nb_factures_12_mois: 1, poids: 'C' },
  { article_fournisseur_id: 'a6', achete_ht_12_mois: 0, nb_factures_12_mois: 0, poids: 'C' },
  { article_fournisseur_id: 'a7', achete_ht_12_mois: 0, nb_factures_12_mois: 0, poids: 'C' },
];
const DONNEES_POIDS = () => ({ ...DONNEES(), v_td_articles_poids: POIDS() });
/** Les lignes que les filtres retiennent : sans les articles grisés « hors filtre » montrés sous leur article interne. */
const retenues = (page) => page.locator('tr[data-article]:not(.ligne-hors-filtre)');
const ordreLignes = (page) => retenues(page).evaluateAll((els) => els.map((e) => e.dataset.article));
const comboPoids = (page) => page.locator('[data-role="poids-euros"]');
const textePoids = (page) => comboPoids(page).locator('.poids-euros-texte');
const panneauPoids = (page) => comboPoids(page).locator('.poids-euros-panneau');
// 30/11/2026 : plus de bouton « Tout cocher » : on coche B et C à la main (A est coché au départ).
const cocherToutPoids = async (page) => { for (const c of ['A', 'B', 'C']) await panneauPoids(page).locator(`input[data-classe="${c}"]`).check(); };
const centreY = (b) => b.y + b.height / 2;
const boite = async (loc) => { let b = null; await expect.poll(async () => { b = await loc.boundingBox(); return b !== null; }, { message: 'élément mesurable (visible, mise en page terminée)' }).toBe(true); return b; };

test('A75-1.2 A75-1.4 à l’ouverture « Poids : Fort » : seuls les articles A, triés par « Acheté (12 mois) » du plus grand au plus petit ; chaque ligne : montant, « · N fact. », colonne « Poids » en mots', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  await expect(retenues(page)).toHaveCount(3);
  expect(await ordreLignes(page)).toEqual(['a1', 'a4', 'a3']); // a1 est sous son article interne, classé sur son total
  await expect(ligne(page, 'a2').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre'); // classe B, montrée grisée sous son article interne
  await expect(page.locator('th[data-colonne="achete"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('[data-role="tri"]')).toHaveValue('achete');
  const cellule = ligne(page, 'a1').locator('td.cellule-achete');
  await expect(cellule.locator('.texte-achete')).toHaveText(/^40,00\s€ · 2 fact\.$/);
  await expect(ligne(page, 'a1').locator('[data-role="poids-article"]')).toHaveText('Fort');
  await expect(ligne(page, 'a4').locator('.texte-achete')).toHaveText(/^50,00\s€ · 1 fact\.$/);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A75-1.2-poids-a-au-depart');
  // 1.4 : toutes les classes, un article sans achat : « 0,00 € » sans « fact. », « Faible ».
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await cocherToutPoids(page);
  await page.keyboard.press('Escape');
  await deplierTout(page); // l’article interne proposé par l’IA arrive replié
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(ligne(page, 'a2').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'B');
  await expect(ligne(page, 'a7').locator('.texte-achete')).toHaveText(/^0,00\s€$/);
  await expect(ligne(page, 'a7').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'C');
  await capturer(page, info, 'A75-1.4-colonne-achete');
});

test('POIDS-1 colonne « Poids » après « Acheté » : Fort / Moyen / Faible, plus de pastille lettre, tri, entonnoir qui filtre, export', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  const colonnes = await colonnesTableau(page);
  expect(colonnes[colonnes.indexOf('achete') + 1]).toBe('poids');
  await expect(page.locator('.poids-classe')).toHaveCount(0);
  await expect(ligne(page, 'a2').locator('[data-role="poids-article"]')).toHaveText('Moyen');
  await page.locator('th[data-colonne="poids"] button[data-action="filtrer-colonne"]').click();
  for (const c of ['A', 'B']) await fenetreFiltres(page).locator(`[data-groupe="poids"] input[data-valeur="${c}"]`).setChecked(c === 'B');
  await fenetreFiltres(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(textePoids(page)).toHaveText('Poids : Moyen');
  await expect(retenues(page)).toHaveCount(1);
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await panneauPoids(page).locator('input[data-classe="B"]').uncheck();
  await page.keyboard.press('Escape');
  await page.locator('th[data-colonne="poids"] button.tri').click();
  await expect(page.locator('th[data-colonne="poids"]')).toHaveAttribute('aria-sort', 'ascending');
  expect((await ordreLignes(page)).at(-1)).not.toBe('a4'); // « Fort » d'abord, « Faible » à la fin
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-articles"]').click();
  const csv = readFileSync(await (await attente).path(), 'utf8');
  expect(csv.split('\r\n')[0]).toContain(`;Poids;${libelleCout(AN)} (€);`);
  expect(csv).toContain(';Fort;');
  await capturer(page, info, 'POIDS-1-colonne');
});

test('POIDS-2 le ⓘ de l’en-tête « Poids » dit Fort, Moyen, Faible ; « Acheté » n’en a plus', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await expect(page.locator('th[data-colonne="achete"] button.bouton-info')).toHaveCount(0);
  await page.locator('th[data-colonne="poids"] button.bouton-info').click();
  await expect(page.locator('th[data-colonne="poids"] [data-role="info-poids"]')).toHaveText('Fort : les premiers 80 % de tes achats. Moyen : les 15 % suivants. Faible : les 5 % restants et les articles sans achat.');
  await capturer(page, info, 'POIDS-2-info');
});

test('POIDS-3 le filtre « Poids » : « Fort · N articles », « Moyen · … », « Faible · … » avec leur explication', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await expect(panneauPoids(page).locator('label[data-classe="A"]')).toContainText('Fort · 3 articles');
  await expect(panneauPoids(page).locator('label[data-classe="A"]')).toContainText('sur 12 mois');
  await expect(panneauPoids(page).locator('label[data-classe="B"]')).toContainText('Les 15 % suivants');
  await expect(panneauPoids(page).locator('label[data-classe="C"]')).toContainText('Faible · 3 articles');
  await capturer(page, info, 'POIDS-3-filtre');
});

test('POIDS-4 poids indisponible : « – ⓘ » avec la raison dans la colonne « Poids »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await attendreTiretInfo(ligne(page, 'a1').locator('[data-role="poids-article"]'), 'Pas encore possible avec cette base.');
  await capturer(page, info, 'POIDS-4-indisponible');
});

test('A75-1.3 la liste « Poids € » : A, B, C cochables avec leur nombre ; cocher B ajoute les B ; tout décocher = tous ; cocher A, B et C à la main = tous ; Échap referme', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  const bouton = comboPoids(page).locator('[data-action="ouvrir-poids"]');
  await bouton.click();
  await expect(panneauPoids(page)).toBeVisible();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  await expect(panneauPoids(page).locator('label[data-classe="A"]')).toContainText('Fort · 3 articles');
  await expect(panneauPoids(page).locator('label[data-classe="B"]')).toContainText('Moyen · 1 article');
  await expect(panneauPoids(page).locator('label[data-classe="C"]')).toContainText('Faible · 3 articles');
  await expect(panneauPoids(page).locator('label[data-classe="A"]')).toContainText('premiers 80 %');
  await expect(panneauPoids(page).locator('input[data-classe="A"]')).toBeChecked();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A75-1.3-liste-poids-ouverte');
  await panneauPoids(page).locator('input[data-classe="B"]').check();
  await expect(retenues(page)).toHaveCount(4);
  await expect(textePoids(page)).toHaveText('Poids : Fort, Moyen');
  await panneauPoids(page).locator('input[data-classe="A"]').uncheck();
  await panneauPoids(page).locator('input[data-classe="B"]').uncheck();
  await expect(lignesArticles(page)).toHaveCount(5); // les 2 suggestions (a5, a6) sont sous leur article interne proposé, replié (la fenêtre « Poids € » reste ouverte)
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await panneauPoids(page).locator('input[data-classe="A"]').check();
  await expect(retenues(page)).toHaveCount(3);
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  await cocherToutPoids(page);
  await expect(lignesArticles(page)).toHaveCount(5); // les 2 suggestions (a5, a6) sont sous leur article interne proposé, replié (la fenêtre « Poids € » reste ouverte)
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await page.keyboard.press('Escape');
  await expect(panneauPoids(page)).toBeHidden();
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
});

test('A75-1.5 l’en-tête « Acheté (12 mois) » trie (second clic = sens inverse) ; son entonnoir ouvre « de … à … », devient coloré, la pastille de filtre se retire', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await cocherToutPoids(page);
  await page.keyboard.press('Escape');
  await page.locator('[data-tri="achete"]').click();
  await expect(page.locator('th[data-colonne="achete"]')).toHaveAttribute('aria-sort', 'ascending');
  expect((await ordreLignes(page)).slice(-2)).toEqual(['a2', 'a1']); // l'article interne (le plus gros total) en dernier, ses articles entre eux
  await page.locator('[data-tri="achete"]').click();
  await expect(page.locator('th[data-colonne="achete"]')).toHaveAttribute('aria-sort', 'descending');
  expect((await ordreLignes(page)).slice(0, 2)).toEqual(['a1', 'a2']);
  await entonnoir(page, 'achete').click();
  await expect(fenetreFiltres(page).getByLabel('Acheté (12 mois) : de')).toBeFocused();
  await fenetreFiltres(page).getByLabel('Acheté (12 mois) : de').fill('15');
  await appliquer(page);
  await expect(retenues(page)).toHaveCount(3); // a4 (50), a1 (40), a3 (30)
  await expect(entonnoir(page, 'achete')).toHaveAttribute('data-filtree', 'oui');
  await expect(page.locator('.pastille-filtre')).toContainText('Acheté à partir de');
  await capturer(page, info, 'A75-1.5-filtre-achete');
  await page.getByRole('button', { name: /^Retirer le filtre : Acheté à partir de/ }).click();
  await deplierTout(page); // l’article interne proposé par l’IA arrive replié
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(entonnoir(page, 'achete')).toHaveAttribute('data-filtree', 'non');
});

test('A75-1.6 onglet « Rapprochés » : même colonne (somme des articles validés, meilleure classe), même tri, même filtre de classes', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association]')).toHaveCount(1); // r1 : a1 (A) + a2 (B)
  const cellule = page.locator('tr[data-association="r1"] td.cellule-achete');
  await expect(cellule.locator('.texte-achete')).toHaveText(/^52,00\s€$/);
  await expect(ligne(page, 'a1').locator('[data-role="poids-article"]')).toHaveText('Fort');
  await expect(page.locator('th[data-colonne="achete"]')).toHaveAttribute('aria-sort', 'descending');
  await capturer(page, info, 'A75-1.6-rapproches-achete');
  // Seulement B : r1 reste (a2 est B) ; seulement C : plus rien (aucun article validé en C).
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await panneauPoids(page).locator('input[data-classe="A"]').uncheck();
  await panneauPoids(page).locator('input[data-classe="C"]').check();
  await expect(page.locator('tr[data-association]')).toHaveCount(0);
});

// N3-B, 2e partie (règle du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase ni de tiret seul dans la case).
/** La zone contient `nombre` « – ⓘ » ; chacun montre « – » (seul texte visible) et sa bulle dit `bulle`. */
async function attendreTiretInfo(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
test('A75-1.7 B8 poids indisponible (vue absente : migration 035 pas installée) : « – ⓘ » dans « Acheté », liste grisée avec sa raison, tous les articles triés par désignation, aucun message rouge', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(lignesArticles(page)).toHaveCount(7);
  expect((await ordreLignes(page))[0]).toBe('a6'); // « Colle à bois 750 g » : tri par désignation, comme avant
  await attendreTiretInfo(ligne(page, 'a1').locator('.texte-achete'), 'Pas encore possible avec cette base.');
  expect(await lignesArticles(page).locator('.texte-achete').evaluateAll((cs) => cs.some((c) => c.innerText.includes('—')))).toBe(false); // plus de « — » dans la colonne
  await expect(ligne(page, 'a1').locator('[data-role="poids-article"][data-poids]')).toHaveCount(0);
  const bouton = comboPoids(page).locator('[data-action="ouvrir-poids"]');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await expect(comboPoids(page).locator('.poids-euros-raison')).toHaveText('Pas encore possible avec cette base.'); // la bulle de « Acheté » dit la même raison
  await expect(lignesArticles(page).locator('[data-role="achete-lecture"]')).toHaveCount(0); // la lecture est finie : plus de « … »
  await bouton.dispatchEvent('click'); // aria-disabled : Playwright refuse un vrai clic ; le clic envoyé quand même n'ouvre rien
  await expect(panneauPoids(page)).toBeHidden();
  await expect(page.locator('p.erreur[role="alert"]:not([hidden])')).toHaveCount(0);
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  await capturer(page, info, 'A75-1.7-poids-indisponible');
});

test('A75-1.7 B8 base Supabase (adresse .supabase.co inventée) : « Poids € » grisé avec sa raison, « – ⓘ » partout dans « Acheté »', async ({ page }, info) => {
  await ouvrirEcran(page, { adresseBase: https('abcdefghijklmnop.supabase.co') });
  await expect(lignesArticles(page)).toHaveCount(7);
  await attendreTiretInfo(ligne(page, 'a4').locator('.texte-achete'), 'Pas encore possible avec cette base.');
  await expect(lignesArticles(page).locator('.texte-achete [data-role="donnee-manquante"]')).toHaveCount(7);
  await expect(comboPoids(page).locator('[data-action="ouvrir-poids"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(comboPoids(page).locator('.poids-euros-raison')).toHaveText('Pas encore possible avec cette base.');
  await expect(page.locator('p.erreur[role="alert"]:not([hidden])')).toHaveCount(0);
  await capturer(page, info, 'A75-1.7-supabase');
});

test('A75-1.8 téléphone et ordinateur : la liste « Poids € » ouverte et la colonne tiennent sans défilement de côté', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await expect(panneauPoids(page)).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await expect(panneauPoids(page)).toBeInViewport();
  await capturer(page, info, 'A75-1.8-poids-ouvert');
  await page.keyboard.press('Escape');
  await expect(ligne(page, 'a1').locator('td.cellule-achete')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A75-1.8-colonne');
});

// Données des points 2 et 5 : r1 = a1 + a2 validés + a8 suggéré ; r3 = a7 validé seul + a9 suggéré ; désignations longues (2 lignes) pour a3 (libre) et a5 (suggestion).
const LONG = ' pour charpente traditionnelle, longueur 4 mètres, qualité supérieure, traité classe 2';
const DONNEES_A75 = () => {
  const d = DONNEES();
  d.articles_fournisseur.push({ id: 'a8', fournisseur_id: 'f3', reference: null, designation: 'Planche sapin 27 brute', unite: 'u', created_at: T0 },
    { id: 'a9', fournisseur_id: 'f1', reference: null, designation: 'Pointe tête plate galva', unite: 'kg', created_at: T0 });
  for (const id of ['a3', 'a5']) { const a = d.articles_fournisseur.find((x) => x.id === id); a.designation += LONG; }
  d.articles_reference.push({ id: 'r3', nom: 'Pointe tête plate', unite_reference: 'kg', actif: true });
  d.rapprochements_articles.push(
    { article_fournisseur_id: 'a8', article_reference_id: 'r1', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
    { article_fournisseur_id: 'a7', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a9', article_reference_id: 'r3', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true });
  return d;
};
const textesPastilles = (loc) => loc.locator('.pastilles-ligne > button').evaluateAll((els) => els.map((e) => e.textContent.trim()));

test('A75-2.1 A75-2.2 mêmes pastilles partout : une ligne validée avec une suggestion en attente montre sa pastille PUIS « ✨ 1 suggestion » (liste, recherche, « Rapprochés ») ; la suggestion n’en a qu’une', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A75() });
  // Brief du 14/12/2026 : l’article validé seul (a7) et sa suggestion (a9) forment un article interne (ligne parent) ; la suggestion est une sous-ligne « À valider ».
  await expect.poll(() => textesPastilles(parent(page, 'r3'))).toEqual(['Sans équivalent', '1 suggestion']);
  await expect(parent(page, 'r3').locator('.pastille-rapprochement')).toHaveClass(/badge-seul/);
  await expect(parent(page, 'r3').locator('.pastille-suggestions')).toHaveClass(/badge-attention/);
  await expect(parent(page, 'r3').locator('.pastille-suggestions svg')).toHaveCount(1);
  await expect.poll(() => textesPastilles(ligne(page, 'a9').locator('td[data-libelle="Rapprochement"]'))).toEqual(['À valider']);
  await expect.poll(() => textesPastilles(parent(page, 'r1'))).toEqual(['Article interne · 2', '1 suggestion']);
  await expect.poll(() => textesPastilles(ligne(page, 'a8').locator('td[data-libelle="Rapprochement"]'))).toEqual(['À valider']);
  await capturer(page, info, 'A75-2.1-liste-complete');
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('pointe');
  await expect.poll(() => textesPastilles(parent(page, 'r3'))).toEqual(['Sans équivalent', '1 suggestion']);
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('');
  await page.locator('[data-filtre="suggere"]').click();
  await expect.poll(() => textesPastilles(ligne(page, 'a9').locator('td[data-libelle="Rapprochement"]'))).toEqual(['À valider']);
  await page.locator('[data-filtre="suggere"]').click();
  await page.locator('[data-filtre="valide"]').click();
  await expect.poll(() => textesPastilles(page.locator('tr[data-association="r3"]'))).toEqual(['Sans équivalent', '1 suggestion']);
  await expect.poll(() => textesPastilles(page.locator('tr[data-association="r1"]'))).toEqual(['Article interne · 2', '1 suggestion']);
  await expect(page.locator('tr[data-association="r1"] td[data-libelle="Dernier prix HT"]')).toContainText('10,00'); // A58 : prix des validés seulement (a8, suggéré, n'y entre pas)
  await capturer(page, info, 'A75-2.1-rapproches');
});

test('A75-2.4 clic sur « ✨ 1 suggestion » : la fenêtre « Association » de cet article interne s’ouvre, la suggestion y est ; un seul bouton .pastille-rapprochement par ligne', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A75() });
  for (const id of ['a8', 'a9', 'a3']) await expect(ligne(page, id).locator('.pastille-rapprochement')).toHaveCount(1);
  await expect(parent(page, 'r3').locator('.pastille-rapprochement')).toHaveCount(1); // a7 est sous son article interne (ligne parent r3) : la pastille est sur le parent
  await expect(parent(page, 'r1').locator('.pastille-rapprochement')).toHaveCount(1);
  await expect(parent(page, 'r1').locator('.pastille-suggestions')).toHaveAttribute('data-suggestions', '1');
  await parent(page, 'r1').getByRole('button', { name: /^Suggestion IA : 1 suggestion à valider, ouvrir/ }).click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(3);
  await expect(fenetre(page).locator('tr[data-article="a8"]')).toContainText('suggéré par l’IA');
  await capturer(page, info, 'A75-2.4-clic-suggestions');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
});

test('A75-4.3 A75-4.4 UN article libre coché : « Sans équivalent » → un appel, pastille grise, « Rapprochés », bandeau ; « Annuler » → un dissocier_rapprochement, l’article est de nouveau « À rapprocher »', async ({ page }, info) => {
  await ouvrirEcran(page);
  // Deux cochés, ou une suggestion cochée seule : pas ce bouton.
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="sans-equivalent"]')).toHaveCount(0);
  await ligne(page, 'a3').locator('input[type=checkbox]').uncheck();
  await ligne(page, 'a4').locator('input[type=checkbox]').uncheck();
  await ligne(page, 'a5').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="sans-equivalent"]')).toHaveCount(0);
  await ligne(page, 'a5').locator('input[type=checkbox]').uncheck();
  // Un seul article libre.
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await expect(page.locator('.baa-aide')).toHaveText('Coche un autre article fournisseur pour le rapprocher, ou marque celui-ci sans équivalent.');
  await expect(page.locator('[data-action="sans-equivalent"]')).toBeEnabled();
  await capturer(page, info, 'A75-4.3-bouton');
  await page.locator('[data-action="sans-equivalent"]').click();
  await expect(page.locator('#toasts')).toContainText('Marqué sans équivalent.');
  expect(await appels(page)).toEqual(['marquer_sans_equivalent']);
  expect(await page.evaluate(() => window.__appels[0])).toMatchObject({ action: 'marquer_sans_equivalent', article_fournisseur_id: 'a3', voie: 'porte' });
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('Sans équivalent');
  await expect(ligne(page, 'a3').locator('input[type=checkbox]')).not.toBeChecked();
  await expect(page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre')).toHaveText('2');
  await capturer(page, info, 'A75-4.3-marque');
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association="r101"] .pastille-rapprochement')).toHaveText('Sans équivalent');
  await page.locator('[data-filtre="valide"]').click();
  // 4.4 : « Annuler » dans les 8 secondes.
  await page.locator('#toasts [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  expect(await appels(page)).toEqual(['marquer_sans_equivalent', 'dissocier_rapprochement']);
  await expect(page.locator('[data-filtre="a_rapprocher"] .filtre-rapide-nombre')).toHaveText('3');
  await capturer(page, info, 'A75-4.4-annule');
});

test('A75-4.7 « Annuler » cliqué pendant qu’une autre écriture part : c’est dit et « Annuler » est reproposé ; l’annulation n’est pas perdue', async ({ page }) => {
  await ouvrirEcran(page);
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await page.locator('[data-action="sans-equivalent"]').click();
  await expect(page.locator('#toasts')).toContainText('Marqué sans équivalent.');
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('Sans équivalent');
  await deplierTout(page);
  // « Accepter » puis « Annuler » dans la même image : la validation n'a pas encore répondu quand « Annuler » arrive.
  await page.evaluate(() => {
    document.querySelector('tr[data-article="a5"] [data-action="accepter-suggestion"]').click();
    [...document.querySelectorAll('#toasts [data-action="toast-action"]')].find((b) => b.textContent === 'Annuler').click();
  });
  await expect(page.locator('#toasts')).toContainText('Un instant : l’action précédente se termine.');
  await expect(page.locator('#toasts')).toContainText('Suggestion acceptée.');
  expect(await appels(page)).toEqual(['marquer_sans_equivalent', 'valider_rapprochement']);
  await page.locator('#toasts .toast:not(.sortie) [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  expect(await appels(page)).toEqual(['marquer_sans_equivalent', 'valider_rapprochement', 'dissocier_rapprochement']);
});

test('A75-4.8 « Annuler » d’une sortie cliqué pendant qu’une autre écriture part : c’est dit, « Annuler » est reproposé et remet ensuite les deux liens', async ({ page }) => {
  await ouvrirEcran(page);
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('tr[data-association="r1"] .pastille-rapprochement').click();
  await fenetre(page).locator('tr[data-article="a2"] input[type=checkbox]').uncheck();
  await enregistrer(page).click();
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await page.locator('[data-filtre="valide"]').click();
  await deplierTout(page);
  await page.evaluate(() => {
    document.querySelector('tr[data-article="a5"] [data-action="accepter-suggestion"]').click();
    [...document.querySelectorAll('#toasts [data-action="toast-action"]')].find((b) => b.textContent === 'Annuler').click();
  });
  await expect(page.locator('#toasts')).toContainText('Un instant : l’action précédente se termine.');
  await expect(page.locator('#toasts')).toContainText('Suggestion acceptée.');
  await page.locator('#toasts .toast:not(.sortie) [data-action="toast-action"]', { hasText: 'Annuler' }).click();
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  expect(await appels(page)).toEqual(['defaire_groupe', 'valider_rapprochement', 'valider_rapprochement', 'valider_rapprochement']);
});

test('A75-4.6 cas d’erreur : le serveur refuse (deja_rapproche) : son message, la liste relue, rien d’autre n’est envoyé ; base Supabase : bouton grisé avec sa raison, aucun appel', async ({ page }, info) => {
  await ouvrirEcran(page);
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  // Entre-temps, quelqu'un a rapproché a3 (la liste de l'écran ne le sait pas encore).
  await page.evaluate(() => window.__base.tables.rapprochements_articles.push({ article_fournisseur_id: 'a3', article_reference_id: 'r1', coefficient: 1, valide_le: '2026-11-30T09:00:00Z', valide_par: 'Autre', suggere_par_ia: false }));
  await page.locator('[data-action="sans-equivalent"]').click();
  await expect(page.locator('p.erreur[role="alert"]:not([hidden])')).toContainText('Cet article est déjà rapproché');
  await expect(interne(page, 'Planche sapin 27').locator('.pastille-rapprochement')).toHaveText('Article interne · 3'); // liste relue
  expect(await appels(page)).toEqual(['marquer_sans_equivalent']);
  await capturer(page, info, 'A75-4.6-refus');
});

test('A75-4.6 base Supabase : « Sans équivalent » grisé avec sa raison, aucun appel', async ({ page }, info) => {
  await ouvrirEcran(page, { adresseBase: https('abcdefghijklmnop.supabase.co') });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  const bouton = page.locator('[data-action="sans-equivalent"]');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-role="raison-sans-equivalent"]')).toHaveText('Pas encore possible avec cette base.');
  await bouton.dispatchEvent('click'); // aria-disabled : le clic envoyé quand même ne fait rien
  await page.waitForTimeout(300);
  expect(await appels(page)).toEqual([]);
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toHaveText('À rapprocher');
  await capturer(page, info, 'A75-4.6-supabase');
});

test('A75-5.1 ordinateur : la pastille est centrée sur sa ligne (désignation sur 2 lignes) et le trait du bas de la cellule « Rapprochement » prolonge celui de la ligne (« Suggestions IA » et « À rapprocher »)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A75() });
  // Une suggestion est une sous-ligne de son article interne (« À valider » + Accepter / Refuser) : la ligne est plus haute, on vérifie qu'elle tient dans sa cellule, sans défilement de côté.
  await page.locator('[data-filtre="suggere"]').click();
  await deplierTout(page);
  const sousLigne = ligne(page, 'a5');
  await expect(sousLigne).toBeVisible();
  const celluleRapp = await boite(sousLigne.locator('td[data-libelle="Rapprochement"]'));
  for (const cible of [sousLigne.locator('.pastille-rapprochement'), sousLigne.locator('[data-action="accepter-suggestion"]'), sousLigne.locator('[data-action="refuser-suggestion"]')]) {
    const b = await boite(cible);
    expect(b.x + b.width).toBeLessThanOrEqual(celluleRapp.x + celluleRapp.width + 1); // la pastille et les deux boutons restent dans leur colonne
  }
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A75-5.1-alignement-suggere');
  await page.locator('[data-filtre="suggere"]').click();
  for (const [filtre, id] of [['a_rapprocher', 'a3']]) {
    await page.locator(`[data-filtre="${filtre}"]`).click();
    const l = ligne(page, id);
    await expect(l).toBeVisible();
    if (!estTelephone(page)) {
      const designation = await boite(l.locator('td[data-libelle="Article fournisseur"]'));
      const pastille = await boite(l.locator('.pastille-rapprochement'));
      expect(designation.height).toBeGreaterThan(pastille.height * 1.5); // la désignation tient bien sur 2 lignes
      const prix = await boite(l.locator('td[data-libelle="Dernier prix HT"]'));
      expect(Math.abs(centreY(pastille) - centreY(prix))).toBeLessThanOrEqual(2);
      const rapprochement = await boite(l.locator('td[data-libelle="Rapprochement"]'));
      const fournisseur = await boite(l.locator('td[data-libelle="Fournisseur"]'));
      expect(Math.abs((rapprochement.y + rapprochement.height) - (fournisseur.y + fournisseur.height))).toBeLessThanOrEqual(1);
      expect(Math.abs(rapprochement.y - fournisseur.y)).toBeLessThanOrEqual(1);
      expect(await l.locator('td[data-libelle="Rapprochement"]').evaluate((e) => getComputedStyle(e).display)).toBe('table-cell');
    }
    expect(await sansDefilementHorizontal(page)).toBe(true);
    await capturer(page, info, `A75-5.1-alignement-${filtre}`);
    await page.locator(`[data-filtre="${filtre}"]`).click();
  }
});

test('A75-5.2 deux pastilles sur la même ligne, centres alignés (liste complète et « Rapprochés ») ; téléphone : pas de défilement de côté', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_A75() });
  const verifier = async (l) => {
    const p1 = await boite(l.locator('.pastille-rapprochement'));
    const p2 = await boite(l.locator('.pastille-suggestions'));
    if (!estTelephone(page)) {
      expect(p2.x).toBeGreaterThanOrEqual(p1.x + p1.width - 1);
      expect(Math.abs(centreY(p1) - centreY(p2))).toBeLessThanOrEqual(2);
      expect(Math.abs(p1.height - p2.height)).toBeLessThanOrEqual(2); // chaque pastille sur UNE ligne de texte
    }
    expect(await sansDefilementHorizontal(page)).toBe(true);
  };
  if (!estTelephone(page)) {
    // Menu affiché (au premier lancement) : dès 1600 px, côte à côte ; à 1440 px, la colonne est plus étroite (tableau entier sans défiler, 24/12/2026) : l'une sous l'autre, alignées à gauche, jamais coupées.
    await page.setViewportSize({ width: 1600, height: 900 });
    await verifier(parent(page, 'r1'));
    await verifier(parent(page, 'r3'));
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const id of ['r1', 'r3']) {
      const l = parent(page, id);
      const [p1, p2, cellule] = [await boite(l.locator('.pastille-rapprochement')), await boite(l.locator('.pastille-suggestions')), await boite(l.locator('td[data-libelle="Rapprochement"]'))];
      expect(p2.y).toBeGreaterThanOrEqual(p1.y + p1.height - 1);
      expect(Math.abs(p2.x - p1.x)).toBeLessThanOrEqual(2);
      for (const p of [p1, p2]) expect(p.x + p.width).toBeLessThanOrEqual(cellule.x + cellule.width + 1);
    }
    expect(await page.locator('table.tableau-liste-unique').first().evaluate((e) => e.parentElement.scrollWidth <= e.parentElement.clientWidth + 1)).toBe(true);
    await masquerMenu(page);
  }
  await verifier(parent(page, 'r1'));
  await verifier(parent(page, 'r3'));
  await parent(page, 'r1').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A75-5.2-deux-pastilles-liste');
  await page.locator('[data-filtre="valide"]').click();
  await verifier(page.locator('tr[data-association="r1"]'));
  await verifier(page.locator('tr[data-association="r3"]'));
  await capturer(page, info, 'A75-5.2-deux-pastilles-rapproches');
});

// Données des points 6 et 7 : « Mur » = 3 validés (w1, w2, w3) + 1 suggestion (w4) ; « Dalle » = 2 validés (d1, d2) + 1 suggestion (d3).
const DONNEES_FENETRE = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Bois du Sud' }, { id: 'f2', nom: 'Fer et Fils' }, { id: 'f3', nom: 'Quincaillerie des Alpes' }, { id: 'f4', nom: 'Matériaux du Lac' }],
  articles_fournisseur: [
    ...['w1', 'w2', 'w3', 'w4'].map((id, i) => ({ id, fournisseur_id: `f${i + 1}`, reference: null, designation: `Mur ${i + 1}`, unite: 'u', created_at: T0 })),
    ...['d1', 'd2', 'd3'].map((id, i) => ({ id, fournisseur_id: `f${i + 1}`, reference: null, designation: `Dalle ${i + 1}`, unite: 'u', created_at: T0 })),
  ],
  articles_reference: [{ id: 'rM', nom: 'Mur', unite_reference: 'u', actif: true }, { id: 'rD', nom: 'Dalle', unite_reference: 'u', actif: true }],
  rapprochements_articles: [
    ...['w1', 'w2', 'w3', 'd1', 'd2'].map((id) => ({ article_fournisseur_id: id, article_reference_id: id[0] === 'w' ? 'rM' : 'rD', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false })),
    ...['w4', 'd3'].map((id) => ({ article_fournisseur_id: id, article_reference_id: id[0] === 'w' ? 'rM' : 'rD', coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true })),
  ],
  suggestions_refusees: [], factures: [], lignes_facture: [], v_td_prix_lignes: [],
});
// C9 (point 3) : l'effet de la case n'est plus écrit sur la carte ; il reste sur la ligne (data-effet) et UNE phrase au-dessus des boutons le dit.
const effet = (page, id) => fenetre(page).locator(`tr[data-article="${id}"]`);
const phraseEnregistrer = (page) => fenetre(page).locator('[data-role="phrase-enregistrer"]');
const caseFenetre = (page, id) => fenetre(page).locator(`tr[data-article="${id}"] input[type=checkbox]`);

test('A75-6.1 fenêtre « Association » : l’effet de chaque case est dit avant « Enregistrer » (C9 : une seule phrase au-dessus des boutons, les sortants par leur lettre) ; recocher le retire', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_FENETRE() });
  await parent(page, 'rM').locator('.pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(4);
  await expect(effet(page, 'w4')).toHaveAttribute('data-effet', 'validee');
  await expect(phraseEnregistrer(page)).toHaveText('En enregistrant : 1 suggestion de l’IA sera validée.');
  for (const id of ['w1', 'w2', 'w3']) await expect(effet(page, id)).not.toHaveAttribute('data-effet');
  await expect(fenetre(page).locator('.dg-effet')).toHaveCount(0); // C9 : plus de petite ligne sous chaque carte
  await caseFenetre(page, 'w1').uncheck();
  await expect(effet(page, 'w1')).toHaveAttribute('data-effet', 'libre');
  await caseFenetre(page, 'w4').uncheck();
  await expect(effet(page, 'w4')).toHaveAttribute('data-effet', 'refusee');
  await expect(effet(page, 'w2')).not.toHaveAttribute('data-effet');
  // Les lettres suivent l'ordre des cartes (qui peut changer quand les prix arrivent) : on vérifie la forme, pas une lettre lue une fois.
  await expect(phraseEnregistrer(page)).toHaveText(/^En enregistrant : 1 article redeviendra à rapprocher \([A-D]\) et 1 suggestion de l’IA sera refusée \([A-D]\)\.$/);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A75-6.1-effets');
  await caseFenetre(page, 'w1').check();
  await expect(effet(page, 'w1')).not.toHaveAttribute('data-effet');
  await caseFenetre(page, 'w4').check();
  await expect(effet(page, 'w4')).toHaveAttribute('data-effet', 'validee');
  await expect(phraseEnregistrer(page)).toHaveText('En enregistrant : 1 suggestion de l’IA sera validée.');
});

test('A75-6.2 association défaite (2 validés + 1 suggestion : un validé et la suggestion décochés) : les 2 validés « redevient à rapprocher », la suggestion « sera refusée », aucun « sera validé »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_FENETRE() });
  await parent(page, 'rD').locator('.pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(3);
  await caseFenetre(page, 'd1').uncheck();
  await caseFenetre(page, 'd3').uncheck();
  await expect(effet(page, 'd1')).toHaveAttribute('data-effet', 'libre');
  await expect(effet(page, 'd2')).toHaveAttribute('data-effet', 'libre');
  await expect(effet(page, 'd3')).toHaveAttribute('data-effet', 'refusee');
  await expect(phraseEnregistrer(page)).toContainText('En enregistrant : 2 articles redeviendront à rapprocher (');
  await expect(phraseEnregistrer(page)).toContainText('et 1 suggestion de l’IA sera refusée (');
  await expect(fenetre(page).getByText('sera validé')).toHaveCount(0);
  await capturer(page, info, 'A75-6.2-defaite');
});

test('A75-7.1 groupe de 3 + 1 suggestion, 2 validés décochés : l’encadré commence par « Après « Enregistrer » : groupe de 2. » ; valider_rapprochement PUIS 2 dissocier_rapprochement ; « Article interne · 2 »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_FENETRE() });
  await parent(page, 'rM').locator('.pastille-rapprochement').click();
  await caseFenetre(page, 'w1').uncheck();
  await caseFenetre(page, 'w2').uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('Après « Enregistrer » : article interne de 2 articles fournisseurs. 2 articles fournisseurs sortent de l’article interne. 1 suggestion cochée est validée. Tu confirmes ?');
  await capturer(page, info, 'A75-7.1-confirmation');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await appels(page)).toEqual(['valider_rapprochement', 'dissocier_rapprochement', 'dissocier_rapprochement']);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association="rM"] .pastille-rapprochement')).toHaveText('Article interne · 2');
});

test('A75-7.2 même groupe, 1 validé + la suggestion décochés : « Après « Enregistrer » : groupe de 2. 1 article sort de l’association ; … » ; aucun valider_rapprochement', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_FENETRE() });
  await parent(page, 'rM').locator('.pastille-rapprochement').click();
  await caseFenetre(page, 'w1').uncheck();
  await caseFenetre(page, 'w4').uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('Après « Enregistrer » : article interne de 2 articles fournisseurs. 1 article fournisseur sort de l’article interne ; 1 suggestion de l’IA décochée est refusée. Tu confirmes ?');
  await capturer(page, info, 'A75-7.2-confirmation');
  await page.waitForTimeout(500);
  await enregistrer(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  const faits = await appels(page);
  expect(faits).not.toContain('valider_rapprochement');
  expect([...faits].sort()).toEqual(['dissocier_rapprochement', 'refuser_suggestion']);
});

test('A75-7.3 association défaite (groupe de 2, un décoché) : « Après « Enregistrer » : l’association est défaite. » en tête, aucun mot sur « Annuler »', async ({ page }, info) => {
  await ouvrirEcran(page);
  await parent(page, 'r1').locator('.pastille-rapprochement').click();
  await caseFenetre(page, 'a2').uncheck();
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('L’article interne sera défait : 2 articles redeviennent à rapprocher. Tu confirmes ?');
  await expect(fenetre(page).locator('.avertissement-fort')).not.toContainText('Annuler');
  await capturer(page, info, 'A75-7.3-confirmation');
});

// ---------------------------------------------------------------- Liste plus rapide (30/11/2026, mesuré sur l'espace pilote) : la vue du « Poids € » met plusieurs secondes.
// P1 la liste s'affiche dès que les lectures rapides répondent ; « Poids : calcul… » discret, puis le poids arrive et le départ « Poids : Fort » se pose (sauf si la personne a déjà choisi).
// P2 relectures après une action et fenêtre « Association » : la vue du poids n'est jamais relue (ses chiffres sont gardés).
// P3 panne passagère du poids : « Poids indisponible pour l'instant » + « Réessayer » ; « Pas encore possible avec cette base. » seulement si la vue n'existe pas.
// P4 deux textes du rond qui tourne : « Vérification de l'accès à la base… » puis « Chargement des articles… ».
const lecturesDe = (page, nom) => page.evaluate((n) => window.__base.etat.lectures.filter((x) => x === n).length, nom);
// La vue du poids reste « tenue » (sans réponse) jusqu'à libererPoids : déterministe, sans délai fixe.
const POIDS_TENU = { v_td_articles_poids: 'tenue' };
const libererPoids = (page) => page.evaluate(() => window.__liberer('v_td_articles_poids'));
/** Raison du « Poids € » : dans l'icône ⓘ à côté du bouton (PR 863), lue par son nom accessible. */
const infoPoids = (page) => comboPoids(page).locator('.poids-euros-raison [data-role="info"]');
/** La barre (recherche, Filtres, filtres en un clic, Poids €) tient sur une ligne : tous ses éléments ont le même haut, à 2 px près. */
const barreSurUneLigne = (page) => page.evaluate(() => {
  const els = [...document.querySelectorAll('.filtres-rapides .filtre-rapide, [data-role="poids-euros"] .poids-euros-bouton, [data-role="poids-euros"] .poids-euros-raison:not([hidden])')];
  const hauts = els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2));
  return Math.max(...hauts) - Math.min(...hauts) <= 2;
});

test('P1 la liste s’affiche sans attendre le « Poids € » : « Poids : calcul… » grisé sans phrase dessous, puis le poids arrive et « Poids : Fort » se pose', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), retardsLecture: POIDS_TENU });
  // La liste est là (tous les articles, tri par désignation) alors que la base calcule encore le poids.
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(textePoids(page)).toHaveText('Poids : calcul…');
  await expect(comboPoids(page).locator('[data-action="ouvrir-poids"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(comboPoids(page).locator('.poids-euros-raison')).toBeHidden();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  const avant = await boite(page.locator('thead'));
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'P1-liste-poids-en-calcul');
  // Le poids arrive : départ A75 (seuls les A, triés par « Acheté »), montants et pastilles remplis, rien n'a bougé au-dessus de la liste.
  await libererPoids(page);
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  await expect(retenues(page)).toHaveCount(3);
  expect(await ordreLignes(page)).toEqual(['a1', 'a4', 'a3']); // a1 est sous son article interne, classé sur son total
  await expect(ligne(page, 'a1').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'A');
  expect(Math.abs((await boite(page.locator('thead'))).y - avant.y)).toBeLessThan(2);
  await capturer(page, info, 'P1-poids-arrive');
});

test('P1 la personne a changé la recherche pendant le calcul : le départ « Poids : Fort » ne se pose pas, rien ne saute', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), retardsLecture: POIDS_TENU });
  await expect(lignesArticles(page)).toHaveCount(7);
  await page.getByPlaceholder('Rechercher un article').fill('Planche');
  await expect(lignesArticles(page)).toHaveCount(2);
  await libererPoids(page);
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await expect(ligne(page, 'a2').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'B');
  await expect(lignesArticles(page)).toHaveCount(2);
  await expect(page.locator('[data-role="tri"]')).not.toHaveValue('achete');
  await capturer(page, info, 'P1-choix-garde');
});

test('P1 « Voir toutes les lignes » pendant le calcul compte comme un choix : le départ ne se pose pas, même si les filtres sont revenus à vide', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), retardsLecture: POIDS_TENU });
  await expect(lignesArticles(page)).toHaveCount(7);
  await page.getByPlaceholder('Rechercher un article').fill('zzz');
  await page.locator('[data-action="tout-afficher"]').click();
  await expect(lignesArticles(page)).toHaveCount(7);
  await libererPoids(page);
  await expect(ligne(page, 'a2').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'B');
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(page.locator('[data-role="tri"]')).not.toHaveValue('achete');
});

test('P1 une case cochée pendant le calcul : le départ ne se pose pas (la ligne cochée ne disparaît pas)', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), retardsLecture: POIDS_TENU });
  await expect(lignesArticles(page)).toHaveCount(7);
  await ligne(page, 'a2').locator('input[type=checkbox]').check();
  await libererPoids(page);
  await expect(ligne(page, 'a2').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'B');
  await expect(textePoids(page)).toHaveText('Poids : tous');
  await expect(ligne(page, 'a2').locator('input[type=checkbox]')).toBeChecked();
});

test('P2 la fenêtre « Association » et les relectures après une action ne relisent jamais la vue du « Poids € » ; ses chiffres restent affichés', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), retardsLecture: POIDS_TENU });
  await expect(lignesArticles(page)).toHaveCount(7);
  // Fenêtre ouverte PENDANT le calcul du poids (la vue ne répond pas tant qu'on ne la libère pas) : sa relecture ne l'attend pas.
  await ligne(page, 'a3').locator('td[data-libelle="Fournisseur"]').click();
  await expect(fenetre(page).locator('tr[data-article="a3"]')).toBeVisible();
  await expect(textePoids(page)).toHaveText('Poids : calcul…');
  await capturer(page, info, 'P2-fenetre-sans-attendre');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // Retour = une relecture sans le poids : toujours en calcul, puis le poids libéré pose le départ (aucun choix de la personne).
  await expect(textePoids(page)).toHaveText('Poids : calcul…');
  await libererPoids(page);
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  // Une action qui écrit (suggestions de l'IA) puis relit, et une autre fenêtre : toujours une seule lecture du poids.
  await page.locator('[data-action="demander-suggestions"]').click();
  await expect(page.locator('[data-role="resultat-ia"]')).toBeVisible();
  await parent(page, 'r1').locator('.pastille-rapprochement').click();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect.poll(() => lecturesDe(page, 'rapprochements_articles')).toBeGreaterThanOrEqual(4);
  expect(await lecturesDe(page, 'v_td_articles_poids')).toBe(1);
  await expect(ligne(page, 'a1').locator('[data-role="poids-article"][data-poids]')).toHaveAttribute('data-poids', 'A');
  await expect(ligne(page, 'a1').locator('.texte-achete')).toHaveText(/^40,00\s€ · 2 fact\.$/);
  await capturer(page, info, 'P2-poids-garde');
});

test('P3 panne passagère du « Poids € » : « Poids indisponible pour l’instant » et « Réessayer », la liste marche ; « Réessayer » le relit et pose « Poids : Fort »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS(), pannes: ['v_td_articles_poids'] });
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(infoPoids(page)).toHaveAttribute('aria-label', /Poids indisponible pour l’instant/);
  await expect(infoPoids(page)).not.toHaveAttribute('aria-label', /Pas encore possible/);
  const reessayer = comboPoids(page).locator('[data-action="poids-reessayer"]');
  await expect(reessayer).toBeVisible();
  await expect(comboPoids(page).locator('[data-action="ouvrir-poids"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  // « Réessayer » à côté du bouton, sur la même ligne (aucune ligne dessous) ; ordinateur : la barre tient sur une ligne ; téléphone : pas de défilement de côté.
  const b = await boite(comboPoids(page).locator('[data-action="ouvrir-poids"]'));
  const r = await boite(reessayer);
  expect(Math.abs(centreY(b) - centreY(r))).toBeLessThan(3);
  if (!estTelephone(page)) expect(await barreSurUneLigne(page)).toBe(true);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'P3-poids-indisponible-pour-l-instant');
  await page.evaluate(() => window.__corrigerPannes());
  await reessayer.click();
  await expect(textePoids(page)).toHaveText('Poids : Fort');
  await expect(comboPoids(page).locator('.poids-euros-raison')).toBeHidden();
  await expect(retenues(page)).toHaveCount(3);
  expect(await lecturesDe(page, 'v_td_articles_poids')).toBe(2);
});

test('P3 vue absente (relation inconnue, 404) : « Pas encore possible avec cette base. », sans « Réessayer »', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(lignesArticles(page)).toHaveCount(7);
  await expect(infoPoids(page)).toHaveAttribute('aria-label', /Pas encore possible avec cette base\./);
  await expect(comboPoids(page).locator('[data-action="poids-reessayer"]')).toHaveCount(0);
});

test('P4 le rond qui tourne dit d’abord « Vérification de l’accès à la base… », puis « Chargement des articles… » pendant la lecture', async ({ page }, info) => {
  // Chaque texte du rond qui apparaît est noté dans l'ordre (le premier passe trop vite pour être vu autrement).
  await page.addInitScript(() => {
    window.__textesChargement = [];
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-etat="chargement"] .aide')) {
        const t = el.textContent; if (window.__textesChargement.at(-1) !== t) window.__textesChargement.push(t);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await ouvrirEcran(page, { deplier: false, retardsLecture: { articles_fournisseur: 2500 } });
  await expect(page.locator('[data-etat="chargement"] .aide')).toHaveText('Chargement des articles…');
  await capturer(page, info, 'P4-chargement-des-articles');
  await deplierTout(page);
  await expect(lignesArticles(page)).toHaveCount(7, { timeout: 8000 });
  expect(await page.evaluate(() => window.__textesChargement)).toEqual(['Vérification de l’accès à la base…', 'Chargement des articles…']);
});

// L1 (30/11/2026) : passer d'un filtre en un clic à l'autre ne fait plus bouger les colonnes (largeurs fixes, les mêmes dans les trois vues et sans filtre).
const LONGUE = 'Vis inox tête fraisée Torx 4x40 boîte de 200 pièces, qualité A4 pour bardage extérieur en bord de mer';
const positionsColonnes = (page) => page.locator('.tableau-liste-unique thead th').evaluateAll((ths) => ths.map((th) => { const r = th.getBoundingClientRect(); return { x: r.x, l: r.width }; }));
const positionsCellules = (page) => page.locator('.tableau-liste-unique tbody tr:first-child td').evaluateAll((tds) => tds.map((td) => { const r = td.getBoundingClientRect(); return { x: r.x, l: r.width }; }));
test('L1 mêmes largeurs de colonnes dans les trois vues et sans filtre ; un texte long passe à la ligne sans pousser ses voisines', async ({ page }, info) => {
  const tables = DONNEES();
  tables.articles_fournisseur.find((a) => a.id === 'a3').designation = LONGUE;
  await ouvrirEcran(page, { tables });
  const vues = [['tous', null], ['a-rapprocher', 'a_rapprocher'], ['suggestions', 'suggere'], ['rapproches', 'valide']];
  const mesures = [];
  for (const [nom, filtre] of vues) {
    if (filtre) await page.locator(`[data-filtre="${filtre}"]`).click();
    await expect(page.locator(filtre === 'valide' ? 'tr[data-association]' : 'tr[data-article]').first()).toBeVisible();
    if (filtre) await expect(page.locator(`[data-filtre="${filtre}"]`)).toHaveAttribute('aria-pressed', 'true');
    expect(await sansDefilementHorizontal(page)).toBe(true);
    if (!estTelephone(page)) {
      const entetes = await positionsColonnes(page);
      expect(entetes).toHaveLength(9); // la colonne des cases garde sa place, même dans « Rapprochés »
      const cellules = await positionsCellules(page);
      for (let i = 0; i < 9; i += 1) { expect(Math.abs(cellules[i].x - entetes[i].x)).toBeLessThanOrEqual(1); expect(Math.abs(cellules[i].l - entetes[i].l)).toBeLessThanOrEqual(1); }
      mesures.push({ nom, entetes });
    }
    await capturer(page, info, `L1-${nom}`);
    if (filtre) await page.locator(`[data-filtre="${filtre}"]`).click(); // éteint le filtre avant le suivant
  }
  if (estTelephone(page)) return; // téléphone : cartes empilées, pas de colonnes
  const [reference, ...autres] = mesures;
  for (const m of autres) {
    for (let i = 0; i < 9; i += 1) {
      expect(Math.abs(m.entetes[i].x - reference.entetes[i].x), `${m.nom}, colonne ${i} : position`).toBeLessThanOrEqual(1);
      expect(Math.abs(m.entetes[i].l - reference.entetes[i].l), `${m.nom}, colonne ${i} : largeur`).toBeLessThanOrEqual(1);
    }
  }
  // Le texte long passe à la ligne dans sa colonne : la cellule ne déborde pas sur la colonne « Fournisseur ».
  await page.locator('[data-filtre="a_rapprocher"]').click();
  const cellule = ligne(page, 'a3').locator('td').nth(1);
  expect(await cellule.evaluate((td) => td.scrollWidth - td.clientWidth)).toBeLessThanOrEqual(1);
  const hauteur = await cellule.evaluate((td) => td.getBoundingClientRect().height);
  const hauteurCourte = await ligne(page, 'a4').locator('td').nth(1).evaluate((td) => td.getBoundingClientRect().height);
  expect(hauteur).toBeGreaterThan(hauteurCourte); // passé à la ligne
});

test('L2 l’en-tête de la colonne des prix dit « Dernier prix HT » dans « Rapprochés » comme dans les autres vues', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(page.locator('.tableau-liste-unique th[data-colonne="prix"] .tri')).toHaveText('Dernier prix HT');
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('tr[data-association]')).toHaveCount(1);
  await expect(page.locator('.tableau-arbre th[data-colonne="prix"] .tri')).toHaveText('Dernier prix HT');
  await expect(page.locator('tr[data-association="r1"] td[data-libelle="Dernier prix HT"]')).toContainText('10,00');
});

// 30/11/2026 (Jérôme) : plus de paragraphe d'explication sous le titre, une icône ⓘ juste après le titre ; texte court (20 mots au plus), au survol, au focus clavier et au toucher.
test('I30-1 Articles : une icône ⓘ après le titre au lieu du paragraphe, texte court lisible au focus et au toucher', async ({ page }, info) => {
  await ouvrirEcran(page);
  await expect(page.locator('.page-explication')).toHaveCount(0);
  await expect(page.getByText('Relie chaque article de tes fournisseurs')).toHaveCount(0);
  const tete = page.locator('.page-tete .titre-avec-aide');
  const icone = tete.locator('[data-role="info"]');
  await expect(icone).toBeVisible();
  const bulle = icone.locator('.bulle-info');
  await expect(bulle).toBeHidden();
  await expect(bulle).toHaveText('Relie les articles de tes fournisseurs qui sont le même produit, pour comparer leurs prix. L’IA propose, tu valides.');
  expect('Relie les articles de tes fournisseurs qui sont le même produit, pour comparer leurs prix. L’IA propose, tu valides.'.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length).toBeLessThanOrEqual(20);
  await icone.focus(); // clavier
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  await icone.click(); // souris ou doigt
  await expect(bulle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'I30-1-info-titre');
});

// 30/11/2026 (Jérôme) : le panneau « Poids € » n'a plus que les trois cases A, B, C avec leur explication ; ni « Tout cocher » ni « Revenir à A ».
test('I30-4 Poids : le panneau n’a que les trois cases A, B, C (A cochée au départ), sans « Tout cocher » ni « Revenir à A »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_POIDS() });
  await comboPoids(page).locator('[data-action="ouvrir-poids"]').click();
  await expect(panneauPoids(page)).toBeVisible();
  await expect(panneauPoids(page).locator('input[type="checkbox"]')).toHaveCount(3);
  await expect(panneauPoids(page).locator('input[data-classe="A"]')).toBeChecked();
  await expect(panneauPoids(page).locator('input[data-classe="B"]')).not.toBeChecked();
  await expect(panneauPoids(page).locator('.poids-euros-explication')).toHaveCount(3);
  await expect(panneauPoids(page).locator('button')).toHaveCount(0);
  await expect(panneauPoids(page).getByText('Tout cocher')).toHaveCount(0);
  await expect(panneauPoids(page).getByText('Revenir à A')).toHaveCount(0);
  await capturer(page, info, 'I30-4-poids-sans-boutons');
});

// 30/11/2026 (Jérôme : « alignement cassé », surtout en ouvrant la fenêtre Association) : la barre reste sur une ligne, tout centré (la raison du « Poids € » grisé
// est dans une icône ⓘ à côté du bouton, plus une ligne dessous), et rien ne bouge avant, pendant et après la fenêtre.
test('B30-1 barre des Articles : recherche, « Filtres », filtres en un clic et « Poids € » alignés ; rien ne bouge quand la fenêtre Association s’ouvre puis se ferme', async ({ page }, info) => {
  await ouvrirEcran(page); // vue du poids absente : « Poids € » grisé avec sa raison
  const elements = {
    recherche: page.getByRole('searchbox', { name: 'Rechercher un article' }),
    filtres: page.locator('[data-action="ouvrir-filtres"]'),
    rapide: page.locator('[data-filtre="a_rapprocher"]'),
    poids: comboPoids(page).locator('[data-action="ouvrir-poids"]'),
  };
  // Un élément peut être redessiné entre deux lectures (relecture de la liste après la fenêtre) : on attend qu'il soit là avant de le mesurer.
  const positions = async () => { const r = {}; for (const [k, l] of Object.entries(elements)) { await expect(l).toBeVisible(); r[k] = await boite(l); } return r; };
  await expect(comboPoids(page).locator('.poids-euros-raison [data-role="info"]')).toHaveAttribute('aria-label', /Pas encore possible avec cette base\./);
  const avant = await positions();
  if (info.project.name !== 'telephone') {
    const centres = Object.values(avant).map(centreY);
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(2);
  }
  await capturer(page, info, 'B30-1-barre-avant');
  const memes = (a, b) => { for (const k of Object.keys(a)) { expect(Math.abs(a[k].x - b[k].x), `${k} x`).toBeLessThanOrEqual(1); expect(Math.abs(a[k].y - b[k].y), `${k} y`).toBeLessThanOrEqual(1); } };
  await parent(page, 'r1').locator('.pastille-rapprochement').click();
  await expect(fenetre(page)).toBeVisible();
  if (info.project.name !== 'telephone') memes(avant, await positions()); // téléphone : la fenêtre prend tout l'écran, la barre n'est plus affichée dessous
  await capturer(page, info, 'B30-1-barre-fenetre-ouverte');
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // Téléphone : le focus revient sur la ligne ouverte, la page a défilé jusqu'à elle ; on remonte en haut pour comparer la barre.
  if (info.project.name === 'telephone') await page.evaluate(() => { for (const el of [document.scrollingElement, ...document.querySelectorAll('*')]) if (el && el.scrollTop) el.scrollTop = 0; });
  memes(avant, await positions());
  await capturer(page, info, 'B30-1-barre-apres');
});

// 30/11/2026 (Jérôme : « il était en Sans équivalent, on me propose de défaire le groupe, c'est bizarre ») : textes seulement, le comportement ne change pas.
test('S30-1 « Sans équivalent » décoché : « redeviendra à rapprocher » au-dessus des boutons (C9), « Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher. » et « Oui, le remettre à rapprocher »', async ({ page }, info) => {
  const tables = DONNEES();
  tables.articles_reference.push({ id: 'r3', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true });
  tables.rapprochements_articles.push({ article_fournisseur_id: 'a3', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  await ouvrirEcran(page, { tables });
  await expect(ligne(page, 'a3').locator('.pastille-rapprochement')).toContainText('Sans équivalent');
  await ligne(page, 'a3').locator('.pastille-rapprochement').click();
  await expect(fenetre(page)).toBeVisible();
  await caseFenetre(page, 'a3').uncheck();
  await expect(effet(page, 'a3')).toHaveAttribute('data-effet', 'libre');
  await expect(phraseEnregistrer(page)).toHaveText('En enregistrant : 1 article redeviendra à rapprocher (A).');
  await enregistrer(page).click();
  await expect(fenetre(page).locator('.avertissement-fort')).toHaveText('Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher. Tu confirmes ?');
  await expect(enregistrer(page)).toHaveText('Oui, le remettre à rapprocher');
  await expect(fenetre(page)).not.toContainText('L’article interne sera défait');
  await capturer(page, info, 'S30-1-sans-equivalent-confirmation');
});

// D16 (30/11/2026) : fenêtre « Groupe » : articles à gauche, courbe des prix en base 100 à droite (sur téléphone, dessous). Le nom de chaque test commence par le numéro du point du brief.
// Groupe r1 « Planche sapin 27 » de TROIS articles (deux chez Bois du Sud) ; prix sur 12 mois (jours relatifs à aujourd'hui) :
//  a1 (Bois du Sud, PL27) : 10 → 10,50 → 11 €, dépense 315 € ; a2 (Fer et Fils) : commence il y a 9 mois, 9 € → 10 €, dépense 95 € ; a8 (Bois du Sud, PL27R) : 12 → 12,50 €, dépense 49 €.
//  Ordre par dépense : A = a1, B = a2, C = a8 ; 100 % = B (9 €, le moins cher des premiers prix) ; a2 décoché : 100 % = A (10 €).
const PL = (id, article, d, quantite, montant, extra = {}) => ({ ligne_id: id, facture_id: `fa-${id}`, numero: `F-${id}`, date_prix: jour(-d), fournisseur: extra.fournisseur ?? 'Bois du Sud', etablissement_id: null, nom_agence: null, ville: extra.ville ?? null,
  chantier_id: null, chantier: null, article_fournisseur_id: article, reference_fournisseur: null, designation: 'x', unite: 'u', unite_normalisee: 'u', quantite, montant_ht: montant, prix_net: montant / quantite,
  article_reference_id: extra.ref ?? null, libelle_reference: null, unite_reference: extra.ref ? 'u' : null, coefficient: extra.ref ? 1 : null, prix_unite_reference: extra.ref ? montant / quantite : null, rapproche: !!extra.ref, origine_rapprochement: extra.ref ? 'valide' : null });
function DONNEES_COURBE() {
  const t = DONNEES();
  t.articles_fournisseur.push({ id: 'a8', fournisseur_id: 'f1', reference: 'PL27R', designation: 'Planche sapin 27 rabotée', unite: 'u', created_at: T0 });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a8', article_reference_id: 'r1', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.v_td_prix_lignes = [
    PL('p1', 'a1', 330, 10, 100, { ref: 'r1', ville: 'Manosque' }), PL('p2', 'a1', 200, 10, 105, { ref: 'r1' }), PL('p3', 'a1', 30, 10, 110, { ref: 'r1' }),
    PL('p4', 'a2', 270, 5, 45, { ref: 'r1', fournisseur: 'Fer et Fils' }), PL('p5', 'a2', 60, 5, 50, { ref: 'r1', fournisseur: 'Fer et Fils' }),
    PL('p6', 'a8', 300, 2, 24, { ref: 'r1' }), PL('p7', 'a8', 100, 2, 25, { ref: 'r1' }),
    PL('p8', 'a3', 50, 1, 30),
    PL('p9', 'a1', 500, 10, 50, { ref: 'r1' }), // hors des 12 mois : ignoré par la courbe et les chiffres
  ];
  return t;
}
const ouvrirGroupe = async (page) => { await page.locator('[data-filtre="valide"]').click(); await page.locator('tr[data-association="r1"] .pastille-rapprochement').click(); await expect(fenetre(page)).toBeVisible(); };
const courbeFenetre = (page) => fenetre(page).locator('[data-role="courbe-groupe"]');
const carteFenetre = (page, id) => fenetre(page).locator(`tr[data-article="${id}"]`);
const courbePrete = (page) => expect(fenetre(page).locator('[data-role="graphique"][data-pret="1"]')).toHaveCount(1);

test('1 2 3 4 5 6 groupe de 3 : « Groupe : <article interne> », une couleur et une lettre par article (ordre de la dépense, deux articles du même fournisseur = deux lettres), les chiffres, la courbe en base 100 et sa note', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await expect(fenetre(page).locator('.dialogue-titre, h2').first()).toHaveText('Article interne : Planche sapin 27');
  await courbePrete(page);
  await expect(fenetre(page).locator('.dg-lignes tbody > tr')).toHaveCount(3);
  expect(await fenetre(page).locator('.dg-lignes tbody > tr').evaluateAll((l) => l.map((x) => `${x.dataset.article}:${x.querySelector('[data-role="lettre"]').textContent}`))).toEqual(['a1:A', 'a2:B', 'a8:C']);
  await expect(carteFenetre(page, 'a1')).toContainText('Réf. PL27 · « Planche sapin 27 mm »');
  // Q3 (06/12/2026) : les MÊMES colonnes que la fiche d'un article : dernier prix, écart, dépensé (le premier prix et la variation sont dans la courbe en euros, voir plus bas).
  await expect(carteFenetre(page, 'a1').locator('[data-role="cellule-depense"]')).toContainText('315 €');
  await expect(carteFenetre(page, 'a1').locator('[data-role="cellule-prix"]')).toContainText('11,00 €');
  await expect(carteFenetre(page, 'a2').locator('[data-role="cellule-prix"]')).toContainText('10,00 €');
  // « Le moins cher » et la bande « Écart » suivent la case « Dernier » : B (10 €) est le moins cher, A et C plus chers (C : 12,50 €).
  await expect(carteFenetre(page, 'a2')).toContainText('Le moins cher');
  await expect(carteFenetre(page, 'a1')).not.toContainText('Le moins cher');
  await expect(fenetre(page)).toContainText('Écart entre le moins cher et le plus cher : 2,50 € par unité, soit 25,0 %');
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,B,C');
  // Q3 : la courbe est celle de la fiche d'un article, en euros à l'unité. SIMPLIF-FICHE (19/12/2026) : la ligne « Premier → dernier prix » est supprimée.
  await expect(fenetre(page).locator('[data-role="courbe-prix"] .bloc-repliable-titre')).toHaveText('Évolution des prix'); // UN seul titre : celui du bloc (la zone n'en a plus)
  await expect(courbeFenetre(page)).not.toContainText('Courbe des prix (en €)');
  await expect(fenetre(page).locator('[data-role="premier-dernier"]')).toHaveCount(0);
  await page.waitForTimeout(700); // laisse finir l'animation de la courbe (300 ms) : les points de départ sont dessinés après la ligne
  await capturer(page, info, 'D16-1-groupe-3-articles');
});

test('7 8 fenêtre : le tableau commun avec la fiche, puis la courbe EN DESSOUS (Q3 du 06/12/2026) ; rien ne disparaît (nom, unité, coefficients, Annuler, Enregistrer)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  const liste = await fenetre(page).locator('.dg-lignes').boundingBox(), courbe = await courbeFenetre(page).boundingBox();
  expect(courbe.y).toBeGreaterThanOrEqual(liste.y + liste.height - 2);
  await expect(fenetre(page).locator('[data-role="assoc-nom"]')).toHaveValue('Planche sapin 27');
  await expect(fenetre(page)).toContainText('Unité : unité.');
  await expect(fenetre(page).locator('[data-role="assoc-coef"]')).toHaveCount(3);
  await expect(page.locator('[data-action="assoc-retour"]')).toHaveText('Annuler');
  await expect(enregistrer(page)).toHaveText('Enregistrer');
  await expect(carteFenetre(page, 'a1').locator('.dg-lieu')).toContainText('Manosque'); // les villes viennent de la même lecture
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.waitForTimeout(700); // laisse finir l'animation de la courbe (300 ms) : les points de départ sont dessinés après la ligne
  await capturer(page, info, 'D16-7-mise-en-page');
});

test('9 décocher un article : sa courbe disparaît tout de suite et le 100 est recalculé sur les autres, sans rien enregistrer ; la phrase de « Enregistrer » le dit (C9)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await carteFenetre(page, 'a2').locator('[data-role="assoc-coche"]').uncheck();
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,C');
  await expect(carteFenetre(page, 'a2')).toHaveAttribute('data-effet', 'libre');
  await expect(fenetre(page).locator('[data-role="phrase-enregistrer"]')).toHaveText('En enregistrant : 1 article redeviendra à rapprocher (B).');
  expect(await appels(page)).toEqual([]);
  await page.waitForTimeout(700); // laisse finir l'animation de la courbe (300 ms) : les points de départ sont dessinés après la ligne
  await capturer(page, info, 'D16-9-un-decoche');
  await carteFenetre(page, 'a2').locator('[data-role="assoc-coche"]').check();
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,B,C');
});

test('9b (relecture Fable) décocher recalcule le moins cher et l’écart ; plus de « Premier → dernier prix » (SIMPLIF-FICHE) ; tout décoché : « Coche un article pour voir sa courbe. »', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(fenetre(page).locator('[data-role="premier-dernier"], [data-role="zone-premier-dernier"]')).toHaveCount(0);
  const avant = await fenetre(page).locator('[data-role="cellule-ecart"] [data-role="ecart"]').allTextContents();
  await carteFenetre(page, 'a2').locator('[data-role="assoc-coche"]').uncheck();
  await expect(carteFenetre(page, 'a2').locator('[data-role="cellule-ecart"]')).toContainText('–');
  expect(avant.length).toBeGreaterThan(0);
  for (const id of ['a1', 'a8']) await carteFenetre(page, id).locator('[data-role="assoc-coche"]').uncheck();
  await expect(courbeFenetre(page).locator('[data-role="courbe-vide"]')).toHaveText('Coche un article pour voir sa courbe.');
});

test('10 article seul : « Article : <désignation> », une seule courbe, la même fenêtre', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ligne(page, 'a3').getByRole('button', { name: 'Ouvrir : Vis inox 4x40 boîte' }).click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('.dialogue-titre, h2').first()).toHaveText('Article fournisseur : Vis inox 4x40 boîte');
  await courbePrete(page);
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A');
  await expect(fenetre(page).locator('.dg-lignes [data-role="lettre"]')).toHaveText(['A']);
  await page.waitForTimeout(700); // laisse finir l'animation de la courbe (300 ms) : les points de départ sont dessinés après la ligne
  await capturer(page, info, 'D16-10-article-seul');
});

test('11 chargement des prix sans bloquer la fenêtre : « Chargement des prix… », puis la courbe', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE(), retardsLecture: { v_td_prix_lignes: 'tenue' } });
  await ouvrirGroupe(page);
  await expect(courbeFenetre(page)).toContainText('Chargement des prix…');
  await expect(fenetre(page).locator('[data-role="assoc-nom"]')).toBeEditable(); // la fenêtre n'est pas bloquée
  await capturer(page, info, 'D16-11-chargement');
  await page.evaluate(() => window.__liberer('v_td_prix_lignes'));
  await courbePrete(page);
});

// C9 (dessin validé par Jérôme le 30/11/2026) : la fenêtre « Groupe » : bande de l'écart rouge à partir de 5 % (même seuil que Prix et hausses), surcoût sur un an
// lu dans la base (v_hausses_cartes), une seule phrase au-dessus des boutons, la phrase « 100 % = … » dans l'icône ⓘ du titre de la courbe, coefficient gardé.
// Groupe r1 de DONNEES_COURBE : dernier prix a1 11 €, a2 10 € (le moins cher), a8 12,50 € (le plus cher) → écart 2,50 € soit 25,0 %.
// Surcoût du groupe (relecture Fable) : somme de la base a1 120 € + a8 14,6 € = 134,6 € → « ≈ 130 € » (arrondi de Prix et hausses : à la dizaine de 100 à 1 000 €).
// periode_mois 12 : la période des données d'essai (sans v_reglages_achats, 12 mois).
const CARTES_BASE = () => [
  { article_fournisseur_id: 'a1', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: 120 },
  { article_fournisseur_id: 'a2', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: null, surcout_an: null },
  { article_fournisseur_id: 'a8', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: 14.6 },
];
const bande = (page) => fenetre(page).locator('.bandeau-comparaison');
const ligneSurcout = (page) => fenetre(page).locator('[data-role="surcout-groupe"]');
const montrer = async (page, loc) => { await loc.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); };

test('C9-1 bande de l’écart en rouge à partir de 5 % (le seuil de Prix et hausses), verte en dessous', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(bande(page)).toHaveClass(/bandeau-comparaison-fort/);
  const rouge = await bande(page).evaluate((el) => getComputedStyle(el).color);
  await montrer(page, bande(page));
  await capturer(page, info, 'C9-1-bande-rouge');
  // Sous 5 % : on ne garde que a1 (11 €) et a2 (10 €) en ramenant a1 par un coefficient tapé de 0,92 (10,12 €) : écart 1,2 %, la bande redevient verte.
  await carteFenetre(page, 'a8').locator('[data-role="assoc-coche"]').uncheck();
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coef"]').fill('1,087'); // C3-2b : contenu 1,087 → coefficient 0,919963
  await expect(bande(page)).toContainText('soit 1,2 %');
  await expect(bande(page)).not.toHaveClass(/bandeau-comparaison-fort/);
  expect(await bande(page).evaluate((el) => getComputedStyle(el).color)).not.toBe(rouge);
  await montrer(page, bande(page));
  await capturer(page, info, 'C9-1-bande-verte');
});

test('Q3-5 cellule « Écart » : rouge à +10 %, pas rouge à +4,9 % (coefficient tapé) ; cellule « Surcoût sur un an » : le chiffre de la base, « Article fournisseur décoché… » pour une ligne décochée', async ({ page }) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  const ecart = (id) => carteFenetre(page, id).locator('[data-role="cellule-ecart"] [data-role="ecart"]');
  await expect(ecart('a1')).toHaveAttribute('data-fort', '1');
  await expect(ecart('a1')).toContainText('+10,0 %');
  await expect(carteFenetre(page, 'a1').locator('[data-role="cellule-en-trop"]')).toContainText('120 €');
  await carteFenetre(page, 'a8').locator('[data-role="assoc-coche"]').uncheck();
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coef"]').fill('1,0487'); // C3-2b : contenu 1,0487 → coefficient 0,953561
  await expect(ecart('a1')).toContainText('+4,9 %');
  await expect(ecart('a1')).toHaveAttribute('data-fort', '0');
  await expect(carteFenetre(page, 'a8').locator('[data-role="cellule-en-trop"]')).toContainText('Article fournisseur décoché');
  await expect(carteFenetre(page, 'a8').locator('[data-role="cellule-ecart"]')).toContainText('–');
});

test('C9-2 surcoût sur un an au même volume du groupe lu dans la base (somme des articles plus chers que le moins cher) ; C12 : dès que la fenêtre ne compare plus la même chose que la base, la ligne reste et le dit (G1)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(fenetre(page).locator('[data-role="surcout-groupe-texte"]')).toHaveText('Surcoût sur un an au même volume : ≈ 130 €'); // 120 + 14,6 de la base, arrondi comme Prix et hausses
  await expect(bande(page)).toContainText('Écart entre le moins cher et le plus cher : 2,50 € par unité, soit 25,0 %');
  await montrer(page, bande(page));
  await capturer(page, info, 'C9-2-surcout');
  // Décocher un article : la base compare encore tout le groupe : C12 (G1), la ligne reste et dit « se calculera après « Enregistrer » » ; recocher remet le montant.
  const texte = fenetre(page).locator('[data-role="surcout-groupe-texte"]');
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coche"]').uncheck();
  await expect(texte).toHaveText('Surcoût sur un an : se calculera après « Enregistrer »');
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coche"]').check();
  await expect(texte).toHaveText('Surcoût sur un an au même volume : ≈ 130 €');
  // Un coefficient tapé différent de celui enregistré : la base ne le connaît pas encore : G1.
  await carteFenetre(page, 'a8').locator('[data-role="assoc-coef"]').fill('2');
  await expect(texte).toHaveText('Surcoût sur un an : se calculera après « Enregistrer »');
  // Q3-5 : la même raison dans la cellule « Surcoût sur un an » de la ligne (– ⓘ), le chiffre revient avec la base.
  const cEnTrop = carteFenetre(page, 'a1').locator('[data-role="cellule-en-trop"]');
  await expect(cEnTrop.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Se calculera après « Enregistrer »/);
  expect(await appels(page)).toEqual([]);
});

const lectures = (page) => page.evaluate(() => window.__base.etat.lectures);
test('C9-2 CS-25-G4 sans la vue du surcoût (base plus ancienne) : la ligne dit « pas assez de données pour le calculer », sans ⓘ, rien d’autre ne change', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect.poll(async () => (await lectures(page)).includes('v_hausses_cartes')).toBe(true); // la lecture a eu lieu (et a échoué)
  await expect(bande(page)).toContainText('Écart entre le moins cher et le plus cher');
  // C12 (G4) : la ligne reste ; N3-B : « Surcoût sur un an : – ⓘ », la raison dans la bulle.
  expect((await fenetre(page).locator('[data-role="surcout-groupe-texte"]').innerText()).replace(/\s+/g, ' ').trim()).toBe('Surcoût sur un an : –');
  await attendreTiretInfo(fenetre(page).locator('[data-role="surcout-groupe-texte"]'), 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.'); // la lecture a échoué : ce n'est pas « pas assez de données »
  await expect(fenetre(page).locator('[data-role="voir-calcul-groupe"]')).toBeHidden();
});

test('C9-2 article seul ou groupe de suggestions de l’IA : la vue du surcoût n’est pas lue (la base ne connaît pas ce groupe)', async ({ page }) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  // La liste ne lit plus les cartes (elle lit les carnets du coût des hausses) : la fenêtre ne doit pas les lire non plus.
  await expect.poll(() => lecturesDe(page, 'v_carnets_hausses')).toBe(1);
  const attendu = 0;
  await ligne(page, 'a3').getByRole('button', { name: 'Ouvrir : Vis inox 4x40 boîte' }).click();
  await courbePrete(page);
  await page.waitForTimeout(500);
  expect(await lecturesDe(page, 'v_hausses_cartes')).toBe(attendu);
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // La fermeture de la fenêtre relit la liste, donc le coût des hausses de la colonne (une lecture de plus, voulue).
  await expect.poll(() => lecturesDe(page, 'v_carnets_hausses')).toBe(2);
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await expect(fenetre(page).locator('.cg-courbe-corps')).not.toHaveAttribute('data-etat', 'chargement');
  await page.waitForTimeout(500);
  expect(await lecturesDe(page, 'v_hausses_cartes')).toBe(attendu);
});

test('C9-3 une seule phrase au-dessus des boutons (« En enregistrant : 2 suggestions de l’IA seront validées. »), plus de petite ligne sous chaque carte ; toujours juste au-dessus des boutons, même dans une longue fenêtre sur téléphone', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await parent(page, 'r2').locator('.pastilles-ligne > button').first().click(); // une sous-ligne suggestion ouvre l’article lu ; le Rapprochement s’ouvre par la ligne parent
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).locator('tr[data-article]')).toHaveCount(2);
  await expect(fenetre(page).locator('.cg-courbe-corps')).not.toHaveAttribute('data-etat', 'chargement');
  await expect(phraseEnregistrer(page)).toHaveText('En enregistrant : 2 suggestions de l’IA seront validées.');
  await expect(fenetre(page).locator('.dg-effet')).toHaveCount(0);
  await expect(fenetre(page).getByText('sera validé', { exact: true })).toHaveCount(0);
  // La phrase est dans le pied, au-dessus des boutons.
  const auDessus = async () => { const p = await phraseEnregistrer(page).boundingBox(), b = await enregistrer(page).boundingBox(); return !!p && !!b && p.y + p.height <= b.y + 1; };
  await expect.poll(auDessus).toBe(true);
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  // Longue fenêtre (3 cartes et la courbe) : la phrase reste juste au-dessus des boutons, visible avec eux.
  await ouvrirGroupe(page);
  await courbePrete(page);
  await carteFenetre(page, 'a8').locator('[data-role="assoc-coche"]').uncheck();
  await expect(phraseEnregistrer(page)).toHaveText(/^En enregistrant : 1 article redeviendra à rapprocher \([A-C]\)\.$/);
  await expect.poll(auDessus).toBe(true);
  await expect(phraseEnregistrer(page)).toBeInViewport();
  await expect(enregistrer(page)).toBeInViewport();
  await page.waitForTimeout(700);
  await capturer(page, info, 'C9-3-phrase-enregistrer');
});

test('C9-4 (Q3 du 06/12/2026) la courbe est celle de la fiche d’un article : en euros à l’unité, dans un bloc qui se replie, avec le ⓘ de la fiche (plus de « 100 % = … »)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(courbeFenetre(page).locator('[data-role="note-100"]')).toHaveCount(0);
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-mode', 'euros');
  const bloc = fenetre(page).locator('[data-role="courbe-prix"]');
  const icone = bloc.locator('[data-role="bloc-info"] [data-role="info"]');
  await expect(icone).toBeVisible();
  await expect(icone).toHaveAttribute('aria-label', /Le prix de chaque fournisseur en euros par unité/);
  await expect(bloc).toHaveAttribute('data-ouvert', '1');
  await bloc.locator('[data-action="basculer-bloc"]').click();
  await expect(bloc).toHaveAttribute('data-ouvert', '0');
  await expect(fenetre(page).locator('[data-role="premier-dernier"]')).toHaveCount(0); // la ligne « Premier → dernier prix » est supprimée
  await bloc.locator('[data-action="basculer-bloc"]').click();
  await expect(courbeFenetre(page)).toBeVisible();
  await page.waitForTimeout(700);
  await capturer(page, info, 'C9-4-courbe-euros');
});

test('C9-5 le champ « Contenu » (avant « Coef. ») reste sur chaque carte, à la même place', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(fenetre(page).locator('[data-role="assoc-coef"]')).toHaveCount(3);
  for (const id of ['a1', 'a2', 'a8']) {
    await expect(fenetre(page).locator('th.dg-col-coef')).toHaveText('Contenu'); // l'en-tête de la colonne (Q3 : un seul tableau ; C3-2b : « Contenu »)
    await expect(carteFenetre(page, id).locator('[data-role="assoc-coef"]')).toHaveValue('1');
  }
  await page.waitForTimeout(700);
  await capturer(page, info, 'C9-5-coef-garde');
});


test('11 cas d’erreur : « Prix indisponibles pour l’instant » et « Réessayer », qui relit et dessine la courbe', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE(), pannes: ['v_td_prix_lignes'] });
  await ouvrirGroupe(page);
  await expect(courbeFenetre(page)).toContainText('Prix indisponibles pour l’instant');
  await expect(fenetre(page).getByText('Villes indisponibles')).toBeVisible();
  await expect(enregistrer(page)).toHaveText('Enregistrer'); // la fenêtre marche quand même
  // Relecture de la PR 910 : prix NON LUS ≠ aucun achat. Chaque chiffre absent des cartes dit « … n'ont pas pu être lus », jamais « Aucun achat… ».
  const bulles = await fenetre(page).locator('[data-role="cellule-depense"] [data-role="donnee-manquante"] [role="tooltip"], [data-role="cellule-prix"] [data-role="donnee-manquante"] [role="tooltip"]').allTextContents();
  expect(bulles.length).toBeGreaterThan(0);
  expect([...new Set(bulles)]).toEqual(['Pas disponible pour l’instant : les prix n’ont pas pu être lus.']);
  await expect(fenetre(page).locator('[data-role="cellule-depense"] [data-role="donnee-manquante"]').first()).toHaveText('–', { useInnerText: true });
  await fenetre(page).locator('[data-role="cellule-depense"] button[data-role="info"]').first().hover();
  await capturer(page, info, 'D16-11-erreur');
  await page.mouse.move(2, 2);
  await page.evaluate(() => window.__corrigerPannes());
  await courbeFenetre(page).getByRole('button', { name: 'Réessayer' }).click();
  await courbePrete(page);
  await expect(fenetre(page).getByText('Villes indisponibles')).toBeHidden();
});

test('11 cas vide : « Aucun achat sur les 12 derniers mois »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ligne(page, 'a7').getByRole('button', { name: 'Ouvrir : Pointe tête plate' }).click();
  await expect(courbeFenetre(page)).toContainText('Aucun achat sur les 12 derniers mois');
  // B2 (règle du 02/12/2026) + Q3 : les chiffres absents du tableau sont « – ⓘ », la bulle dit pourquoi (les mêmes bulles que la fiche d'un article).
  const carteA7 = fenetre(page).locator('tr[data-article="a7"]');
  await expect(carteA7.locator('[data-role="cellule-depense"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(carteA7.locator('[data-role="cellule-depense"] [role="tooltip"]')).toHaveText('Aucun achat de cet article sur la période.');
  await expect(carteA7.locator('[data-role="cellule-ecart"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  expect(await carteA7.innerText()).not.toContain('—');
  await carteA7.locator('[data-role="cellule-depense"] button[data-role="info"]').hover();
  await capturer(page, info, 'D16-11-vide');
});


// Relecture Fable de la PR 871 (fenêtre « Groupe ») : le nom commence par le numéro du point de la relecture (F8, F9…).
test('F8 les prix arrivent pendant une saisie : les articles se rangent sans faire sauter le focus', async ({ page }) => {
  const t = DONNEES_COURBE();
  t.v_td_prix_lignes.push(PL('p10', 'a8', 20, 100, 1250, { ref: 'r1' })); // a8 devient la plus grosse dépense : il passe en tête
  await ouvrirEcran(page, { tables: t, retardsLecture: { v_td_prix_lignes: 'tenue' } });
  await ouvrirGroupe(page);
  await expect(courbeFenetre(page)).toContainText('Chargement des prix…');
  const coefB = carteFenetre(page, 'a2').locator('[data-role="assoc-coef"]');
  await coefB.focus();
  await page.evaluate(() => window.__liberer('v_td_prix_lignes'));
  await courbePrete(page);
  expect(await fenetre(page).locator('.dg-lignes tbody > tr').evaluateAll((l) => l.map((x) => x.dataset.article))).toEqual(['a8', 'a1', 'a2']);
  await expect(coefB).toBeFocused();
});

test('F9 fermer la fenêtre libère la courbe', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  const g = await fenetre(page).locator('[data-role="graphique"]').elementHandle();
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await g.evaluate((el) => el.dataset.libere)).toBe('1');
});

test('F10 unités mélangées : sans coefficient ni prix en unité de l’article interne, la courbe de l’article est masquée et la carte le dit', async ({ page }, info) => {
  const t = DONNEES_COURBE();
  t.v_td_prix_lignes = t.v_td_prix_lignes.map((l) => (l.article_fournisseur_id === 'a2' ? { ...l, prix_unite_reference: null, unite_reference: null } : l));
  await ouvrirEcran(page, { tables: t });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,B,C'); // coefficient 1 tapé : la courbe est là
  await expect(carteFenetre(page, 'a2').locator('[data-role="courbe-masquee"]')).toBeHidden();
  await carteFenetre(page, 'a2').locator('[data-role="assoc-coef"]').fill('');
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,C');
  await expect(carteFenetre(page, 'a2').locator('[data-role="courbe-masquee"]')).toHaveText('Courbe masquée : contenu manquant');
  await carteFenetre(page, 'a2').locator('[data-role="assoc-coef"]').fill('1');
  await expect(courbeFenetre(page).locator('.cg-courbe-corps')).toHaveAttribute('data-courbes', 'A,B,C');
});

test('F11 le titre suit le nom tapé dans la fenêtre', async ({ page }) => {
  await ouvrirEcran(page, { tables: DONNEES_COURBE() });
  await ouvrirGroupe(page);
  const titre = fenetre(page).locator('h2').first();
  await expect(titre).toHaveText('Article interne : Planche sapin 27');
  await fenetre(page).locator('[data-role="assoc-nom"]').fill('Planche sapin 27 brute');
  await expect(titre).toHaveText('Article interne : Planche sapin 27 brute');
});

// Plan C8 (migration 044, dessin validé par Jérôme le 30/11/2026) : la période de comparaison des prix de l'espace (v_reglages_achats) dans l'écran Articles et sa fenêtre Groupe,
// et le réglage Réglages > Achats > « Période de comparaison des prix ». Le nom de chaque test commence par le numéro du point du plan (C8-1, C8-9, C8-11, C8-12).
const DONNEES_24 = () => { const t = DONNEES_COURBE(); t.v_reglages_achats = [{ periode_mois: 24 }]; t.v_hausses_a_traiter = [{ article_fournisseur_id: 'a1' }]; return t; };
const optionsCourbe = (page) => page.evaluate(async () => {
  const e = await import('/assets/vendor/echarts/echarts.esm.min.js');
  const o = e.getInstanceByDom(document.querySelector('.dialogue-association [data-role="graphique"]')).getOption();
  return o.series.filter((s) => s.name !== '100 %').map((s) => ({ nom: s.name, points: s.data.length, tailles: s.data.map((d) => d.symbolSize), montres: s.showSymbol !== false && s.data.every((d) => d.symbol === 'circle') }));
});

test('C8-11 période de 24 mois : « Acheté (24 mois) » en tête de colonne, dans le tri et dans les filtres ; base encore en 043 : « Acheté (12 mois) »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_24() });
  await expect(page.locator('thead th[data-colonne="achete"]')).toContainText('Acheté (24 mois)');
  await expect(page.locator('td[data-libelle="Acheté (24 mois)"]').first()).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'C8-11-achete-24-mois');
});

test('C8-11 cas vide : sans la vue de la période (base en 043), l\'écran garde « Acheté (12 mois) »', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(page.locator('thead th[data-colonne="achete"]')).toContainText('Acheté (12 mois)');
});

test('C8-1 C8-9 fenêtre Groupe : la courbe porte sur 24 mois (un achat d\'il y a 16 mois compte), son titre le dit ; un rond sur chaque achat (le premier plus gros)', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_24() });
  await ouvrirGroupe(page);
  await courbePrete(page);
  // Q3 (06/12/2026) : la courbe est en euros à l'unité comme celle de la fiche : la période est dite dans le nom accessible du graphique.
  await expect(fenetre(page).locator('[data-role="graphique"]')).toHaveAttribute('aria-label', /Prix sur 24 mois en euros/);
  await expect(fenetre(page).locator('[data-role="graphique"]')).not.toHaveAttribute('aria-label', /12 mois/);
  const series = await optionsCourbe(page);
  const a = series.find((s) => s.points === 4); // A (a1) : 3 achats + celui d'il y a 500 jours, dans les 24 mois
  expect(a).toBeTruthy();
  for (const s of series) { expect(s.montres).toBe(true); expect(s.tailles[0]).toBe(8); for (const t of s.tailles.slice(1)) expect(t).toBe(6); }
  await page.waitForTimeout(700);
  await capturer(page, info, 'C8-9-groupe-ronds-24-mois');
});

test('C8-12 Réglages > Achats : « Période de comparaison des prix » 24 mois / 12 mois et la phrase du recalcul ; passer à 12 appelle la porte, le message le confirme, l\'écran Articles suit', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_24() });
  await expect(page.locator('tr[data-article]').first()).toBeVisible(); // la liste est lue (et, avec elle, les statuts de négociation) avant de partir aux Réglages
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, 'Achats');
  const section = page.locator('#reglages-periode-achatsarticles');
  await expect(section).toBeVisible();
  await expect(section.locator('h2')).toHaveText('Période de comparaison des prix');
  const choix = section.locator('[data-role="periode-achats"]');
  await expect(choix).toBeEnabled();
  await expect(choix).toHaveValue('24');
  expect(await choix.locator('option').allTextContents()).toEqual(['24 mois', '12 mois']);
  await expect(section.locator('[data-role="periode-aide"]')).toHaveText('Changer la période recalcule le poids des articles et les hausses à décider.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'C8-12-reglage-24');
  const comptes = () => page.evaluate(() => window.__base.etat.lectures.filter((t) => t === 'v_hausses_a_traiter').length);
  // Au départ : les nombres du menu, et les statuts de la liste d'articles. Dans cette base factice la lecture des négociations est refusée, donc jamais partagée : 2 ou 3 lectures.
  await expect.poll(comptes).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(500);
  const avant = await comptes();
  await choix.selectOption('12');
  await expect(page.locator('#toasts')).toContainText('Période enregistrée : 12 mois.');
  // Relecture Fable (mineur 4) : le nombre « Hausses de prix » du menu est recompté après le changement.
  // PR 1012 : le nombre « Négociations » aussi (ses « à décider » dépendent de la période). Deux lectures neuves et différentes (un compte, une liste d'articles), pas une de plus.
  await expect.poll(comptes).toBe(avant + 2);
  await page.waitForTimeout(500);
  expect(await comptes()).toBe(avant + 2);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.action === 'regler_periode_achats'))).toEqual([{ action: 'regler_periode_achats', periode_mois: 12, voie: 'porte' }]);
  await expect(choix).toHaveValue('12');
  await capturer(page, info, 'C8-12-reglage-12');
  await page.evaluate(() => { location.hash = '#/achatsarticles/liste'; });
  await expect(page.locator('thead th[data-colonne="achete"]')).toContainText('Acheté (12 mois)');
});

test('C8-12 cas d\'erreur : la porte refuse (compte non autorisé) : le message de la base est dit, la liste revient à 24 mois', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_24(), refus: { regler_periode_achats: 'Ce compte ne peut pas changer la période.' } });
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, 'Achats');
  const choix = page.locator('#reglages-periode-achatsarticles [data-role="periode-achats"]');
  await expect(choix).toHaveValue('24');
  await choix.selectOption('12');
  await expect(page.locator('#toasts')).toContainText('Ce compte ne peut pas changer la période.');
  await expect(choix).toHaveValue('24');
  await expect(choix).toBeEnabled();
  await capturer(page, info, 'C8-12-refus');
});

test('C8-12 base encore en 043 : la liste est grisée sur 12 mois avec sa raison, rien n\'est envoyé', async ({ page }, info) => {
  await ouvrirEcran(page);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, 'Achats');
  const section = page.locator('#reglages-periode-achatsarticles');
  await expect(section.locator('[data-role="periode-raison"]')).toHaveText('Pas encore possible avec cette base.');
  await expect(section.locator('[data-role="periode-achats"]')).toBeDisabled();
  await expect(section.locator('[data-role="periode-achats"]')).toHaveValue('12');
  // PR AL : la carte voisine « Noms du client sur les factures » demande seulement si ce compte peut modifier (`alias_client_lire`, lecture) ; rien sur la période.
  // La section temporaire « Outils » (PR 12d-2) fait UNE LECTURE seule (`achats_reperes_lot_etat`) à l'ouverture de Réglages › Achats : ce n'est pas un envoi.
  // « Pris par » (PR 1585) : la carte voisine lit les liens « texte → personne » (`personnes_lues_retenues`, lecture seule) : pas un envoi non plus.
  // E-mail (E4) : le bloc « Boîte d’envoi » de Réglages lit l'état de la boîte (`courriel_etat`, lecture seule, chargée après coup) : pas un envoi non plus.
  expect((await appels(page)).filter((a) => !a.startsWith('alias_client_') && !a.startsWith('achats_reperes_lot_etat') && a !== 'personnes_lues_retenues' && a !== 'courriel_etat')).toEqual([]);
  await capturer(page, info, 'C8-12-base-043');
});

test('C8-12 cas d\'erreur : la lecture de la période échoue (panne passagère) : « Lecture impossible, réessaie », pas « Pas encore possible avec cette base »', async ({ page }, info) => {
  await ouvrirEcran(page, { tables: DONNEES_24(), pannes: ['v_reglages_achats'] });
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await ouvrirSectionReglages(page, 'Achats');
  const section = page.locator('#reglages-periode-achatsarticles');
  await expect(section.locator('[data-role="periode-raison"]')).toHaveText('Lecture impossible, réessaie dans un instant.');
  await expect(section.locator('[data-role="periode-achats"]')).toBeDisabled();
  await capturer(page, info, 'C8-12-lecture-impossible');
});

// C12 (PR 2, dessin validé par Jérôme le 01/12/2026, diapo 3) : dans la fenêtre « Groupe », la bande garde l'écart et « ≈ 2 800 € », suivie d'un ⓘ ; le clic ouvre
// la boîte jaune (euros exacts, les deux montants du groupe, une ligne par article, « Voir les achats → » sans nombre). Groupe r1 de DONNEES_COURBE :
// A = a1 (Bois du Sud, dernier 11 €), B = a2 (Fer et Fils, le moins cher, 10 €), C = a8 (Bois du Sud, 12,50 €). Chiffres de la base (règle des 100 € du brief) :
// A 2 000 € au dernier prix et 1 200 € au prix moyen, C 840 € et 360 € : 2 840 € et 1 560 € ; la bande arrondit à « ≈ 2 800 € ».
const CARTES_C12 = (x = {}) => [
  { article_fournisseur_id: 'a1', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: 2000, ...x.a1 },
  { article_fournisseur_id: 'a2', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: null, surcout_an: null, ...x.a2 },
  { article_fournisseur_id: 'a8', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: 840, ...x.a8 },
];
const CALCUL_C12 = (id, x) => ({ article_fournisseur_id: id, article_reference_id: 'r1', fournisseur_id: 'f1', fournisseur: 'Bois du Sud', quantite_periode: 1500, montant_periode: 16500,
  nb_achats_periode: 3, periode_mois: 12, mois_couverts: 9, article_moins_cher_id: 'a2', fournisseur_moins_cher: 'Fer et Fils', prix_dernier: 11, date_dernier: jour(-30), prix_moins_cher: 10,
  date_moins_cher: jour(-60), ecart_unitaire: 1, surcout_periode: 1500, surcout_an: 2000, prix_moyen: 11, article_moins_cher_moyen_id: 'a2', fournisseur_moins_cher_moyen: 'Fer et Fils',
  montant_periode_moins_cher_moyen: 1040, quantite_periode_moins_cher_moyen: 100, prix_moyen_moins_cher: 10.4, ecart_unitaire_moyen: 0.6, surcout_periode_moyen: 900, surcout_an_moyen: 1200, unite: 'u', ...x });
const CALCULS_C12 = (x = {}) => [CALCUL_C12('a1', x.a1),
  CALCUL_C12('a8', { quantite_periode: 252, montant_periode: 3150, nb_achats_periode: 2, prix_dernier: 12.5, date_dernier: jour(-100), ecart_unitaire: 2.5, surcout_periode: 630, surcout_an: 840,
    prix_moyen: 12.5, ecart_unitaire_moyen: 1.0714, surcout_periode_moyen: 270, surcout_an_moyen: 360, ...x.a8 })];
const DETAIL_C12 = () => {
  const d = (id, art, jours, q, ea, eb, sb) => ({ article_fournisseur_id: art, article_reference_id: 'r1', fournisseur_id: 'f1', fournisseur: 'Bois du Sud', ligne_id: id, facture_id: `fa-${id}`,
    numero: `F-${id}`, date_prix: jour(-jours), quantite: q, montant_ht: q * 11, unite: 'u', ecart_unitaire: ea, surcout_ligne: q * ea, ecart_unitaire_moyen: eb, surcout_ligne_moyen: sb,
    article_moins_cher_id: 'a2', article_moins_cher_moyen_id: 'a2', mois_couverts: 9 });
  return [d('p1', 'a1', 250, 500, 1, 0.6, 300), d('p2', 'a1', 200, 500, 1, 0.6, 300), d('p3', 'a1', 30, 500, 1, 0.6, 300), d('p6', 'a8', 250, 126, 2.5, 1.0714, 135), d('p7', 'a8', 100, 126, 2.5, 1.0714, 135)];
};
const tablesC12 = (x = {}) => ({ ...DONNEES_COURBE(), v_hausses_cartes: CARTES_C12(x.cartes), v_hausses_calcul_surcout: CALCULS_C12(x.calculs), v_hausses_surcout_lignes: DETAIL_C12() });
const texteSurcout = (page) => fenetre(page).locator('[data-role="surcout-groupe-texte"]');
const infoGroupe = (page) => fenetre(page).locator('[data-role="voir-calcul-groupe"]');
const boiteGroupe = (page) => fenetre(page).locator('[data-role="boite-groupe"]');
/** Textes des éléments, espaces ramenées à une seule. */
/** Textes des éléments, sans le ⓘ, espaces ramenées à une seule. */
const textesDe = (loc) => loc.evaluateAll((l) => l.map((x) => { const c = x.cloneNode(true); c.querySelectorAll('.cs-info').forEach((e) => e.remove()); return c.textContent.replace(/[\s\u00a0\u202f]+/g, ' ').trim(); }));
/** Q54 : les deux puces de l’article interne, dans la bande. */
const montantsBande = (page) => fenetre(page).locator('[data-role="surcout-groupe-montants"]');
const texteUn = async (loc) => (await loc.textContent()).replace(/[\s  ]+/g, ' ').trim();
async function ouvrirC12(page, x) {
  await ouvrirEcran(page, { tables: tablesC12(x) });
  await ouvrirGroupe(page);
  await courbePrete(page);
}

test('CS-21 fenêtre « Groupe » (Q54, décision de Jérôme du 01/12) : sous l’écart, la bande montre tout de suite les deux montants arrondis comme la carte, le détail par lettre, puis le ⓘ ; pas de détail avant le clic', async ({ page }, info) => {
  await ouvrirC12(page);
  await expect(bande(page)).toContainText('Écart entre le moins cher et le plus cher : 2,50 € par unité, soit 25,0 %');
  await expect(montantsBande(page)).toBeVisible();
  await expect(texteSurcout(page)).toBeHidden();
  expect(await texteUn(montantsBande(page).locator('.cs-montants-titre'))).toBe('Surcoût de l’article interne sur un an au même volume :');
  // Arrondi de la carte (arrondiSurcout) : 2 840 → ≈ 2 800 €, 1 560 → ≈ 1 600 € ; le détail par lettre reste exact.
  expect(await textesDe(montantsBande(page).locator('.cs-puce'))).toEqual(['au dernier prix : ≈ 2 800 € (A 2 000 € + C 840 €)', 'au prix moyen sur 9 mois : ≈ 1 600 € (A 1 200 € + C 360 €)']);
  await expect(montantsBande(page).locator('[data-role="puce-moyen"] [data-role="voir-calcul-groupe"]')).toHaveCount(1); // le ⓘ au bout de la 2e puce
  await expect(infoGroupe(page)).toBeVisible();
  await expect(infoGroupe(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(boiteGroupe(page)).not.toHaveAttribute('open', '');
  await expect(boiteGroupe(page).locator('.cs-boite-corps')).toBeHidden();
  expect(await lecturesDe(page, 'v_hausses_surcout_lignes')).toBe(0); // rien lu avant le clic sur « Voir les achats »
  await montrer(page, bande(page));
  await capturer(page, info, 'CS-21-groupe');
});

test('CS-22 CS-25-G7 clic sur ⓘ : le détail seulement (« B est le moins cher : 0 € », les blocs par article, la phrase grise, « Voir les achats → » sans nombre, détail du groupe) ; les montants restent dans la bande', async ({ page }, info) => {
  await ouvrirC12(page);
  await infoGroupe(page).click();
  await expect(infoGroupe(page)).toHaveAttribute('aria-expanded', 'true');
  const boite = boiteGroupe(page);
  await expect(boite.locator('.cs-boite-corps')).toBeVisible();
  await expect(boite.locator('.cs-puce')).toHaveCount(0); // Q54 : les montants sont dans la bande, pas dans le détail
  await expect(montantsBande(page)).toBeVisible();
  expect(await textesDe(boite.locator('[data-role="moins-cher-groupe"]'))).toEqual(['B est le moins cher : 0 €']); // G7
  expect(await textesDe(boite.locator('[data-role="bloc-groupe-dernier"] li'))).toEqual(['A : 2 000 €', 'B est le moins cher : 0 €', 'C : 840 €']);
  expect(await textesDe(boite.locator('[data-role="bloc-groupe-moyen"] li'))).toEqual(['A : 1 200 €', 'B est le moins cher : 0 €', 'C : 360 €']);
  await expect(boite.locator('[data-role="phrase-grise"]')).not.toBeEmpty();
  expect(await texteUn(boite.locator('[data-role="voir-achats"] > summary'))).toBe('Voir les achats →');
  expect(await lecturesDe(page, 'v_hausses_surcout_lignes')).toBe(0);
  await montrer(page, boite);
  await capturer(page, info, 'CS-22-boite-groupe');
  await boite.locator('[data-role="voir-achats"] > summary').click();
  const detail = boite.locator('[data-role="detail-calcul"]');
  await expect(detail.locator('[data-role="detail-table"] tbody tr')).toHaveCount(5);
  expect(await textesDe(detail.locator('thead th'))).toEqual(['Article fournisseur', 'Date', 'Qté', 'Surcoût (dernier prix)', 'Surcoût (prix moyen)']);
  expect(await textesDe(detail.locator('tbody td:first-child'))).toEqual(['A', 'A', 'A', 'C', 'C']);
  expect(await texteUn(detail.locator('[data-role="total-dernier"]'))).toBe('2 130 €'); // 3 × 500 + 2 × 315
  expect(await texteUn(detail.locator('[data-role="total-moyen"]'))).toBe('1 170 €'); // 3 × 300 + 2 × 135
  expect(await lecturesDe(page, 'v_hausses_surcout_lignes')).toBe(1);
  expect(await appels(page)).toEqual([]); // rien n'est écrit
  // Un 2e clic sur le ⓘ referme la boîte.
  await infoGroupe(page).click();
  await expect(boite.locator('.cs-boite-corps')).toBeHidden();
});

// Relecture Fable de la PR 892 : même jeu de données que CS-27 de tableauachats.spec.js : mêmes lettres dans les deux écrans, par poids et à dépenses égales.
for (const cas of ['poids', 'egalite']) {
  test(`CS-27 lettres communes (${cas}) : la fenêtre « Groupe » donne les mêmes lettres que Prix et hausses sur le même jeu de données`, async ({ page }) => {
    const jeu = lettresCommunes(jour)[cas];
    await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_td_prix_lignes: jeu.lignes } });
    await ouvrirGroupe(page);
    await courbePrete(page);
    const lettres = await fenetre(page).locator('.dg-lignes tbody > tr').evaluateAll((l) => l.map((x) => `${x.dataset.article}:${x.querySelector('[data-role="lettre"]').textContent}`));
    expect(lettres).toEqual(jeu.attendu); // les cartes sont rangées par lettre
  });
}

test('CS-24 dans la fenêtre, la lettre et la couleur suivent le poids (A = la plus grosse dépense, couleur du rang 0, comme dans Prix et hausses), dès que les prix sont lus', async ({ page }) => {
  await ouvrirC12(page);
  const lettres = await fenetre(page).locator('.dg-lignes tbody > tr').evaluateAll((l) => l.map((x) => `${x.dataset.article}:${x.querySelector('[data-role="lettre"]').textContent}:${x.querySelector('[data-role="lettre"]').style.getPropertyValue('--fa-couleur')}`));
  expect(lettres).toEqual(['a1:A:var(--attention)', expect.stringMatching(/^a2:B:var\(/), expect.stringMatching(/^a8:C:var\(/)]);
});

// Un test par cas de donnée manquante de la bande (règle de Jérôme du 01/12/2026, brief C12 6.6) : la ligne reste et dit pourquoi ; ces cas cachaient la ligne avant (C9).
test('CS-25-G1 case décochée ou coefficient changé : « Surcoût sur un an : se calculera après « Enregistrer » », sans ⓘ ; recocher remet le montant', async ({ page }, info) => {
  await ouvrirC12(page);
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coche"]').uncheck();
  await expect(texteSurcout(page)).toHaveText('Surcoût sur un an : se calculera après « Enregistrer »');
  await expect(ligneSurcout(page)).toBeVisible();
  await expect(infoGroupe(page)).toBeHidden();
  await montrer(page, bande(page));
  await capturer(page, info, 'CS-25-G1');
  await expect(montantsBande(page)).toBeHidden(); // G1 : la raison à la place des deux montants
  await carteFenetre(page, 'a1').locator('[data-role="assoc-coche"]').check();
  await expect(montantsBande(page)).toBeVisible(); // recocher remet les deux montants (Q54)
  await carteFenetre(page, 'a8').locator('[data-role="assoc-coef"]').fill('2');
  await expect(texteSurcout(page)).toHaveText('Surcoût sur un an : se calculera après « Enregistrer »');
  expect(await appels(page)).toEqual([]);
});
test('CS-25-G2 B8 le moins cher de la base n’est pas celui de la bande : « Surcoût sur un an : – ⓘ », la bulle dit « … (prix pas encore à jour). », sans ⓘ du calcul', async ({ page }, info) => {
  await ouvrirC12(page, { cartes: { a8: { article_moins_cher_id: 'a1' } } });
  await expect.poll(() => lecturesDe(page, 'v_hausses_calcul_surcout')).toBe(1); // la lecture de 047 a eu lieu : le ⓘ caché n'est pas un ⓘ pas encore affiché
  expect((await texteSurcout(page).innerText()).replace(/\s+/g, ' ').trim()).toBe('Surcoût sur un an : –');
  await attendreTiretInfo(texteSurcout(page), 'Pas assez de données pour le calculer (prix pas encore à jour).');
  await texteSurcout(page).locator('button[data-role="info"]').hover();
  await capturer(page, info, 'B8-groupe-surcout-tiret-info');
  await expect(infoGroupe(page)).toBeHidden();
});
test('CS-25-G3 la base calcule sur une autre période : « … (période différente) », sans ⓘ', async ({ page }) => {
  await ouvrirC12(page, { cartes: { a8: { periode_mois: 24 } } });
  await expect.poll(() => lecturesDe(page, 'v_hausses_calcul_surcout')).toBe(1);
  expect((await texteSurcout(page).innerText()).replace(/\s+/g, ' ').trim()).toBe('Surcoût sur un an : –');
  await attendreTiretInfo(texteSurcout(page), 'Pas assez de données pour le calculer (période différente).');
  await expect(infoGroupe(page)).toBeHidden();
});
test('CS-25-G4 aucune ligne de la base pour le plus cher : « Surcoût sur un an : pas assez de données pour le calculer », sans ⓘ', async ({ page }) => {
  await ouvrirEcran(page, { tables: { ...tablesC12(), v_hausses_cartes: CARTES_C12().filter((c) => c.article_fournisseur_id !== 'a8') } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  expect((await texteSurcout(page).innerText()).replace(/\s+/g, ' ').trim()).toBe('Surcoût sur un an : –');
  await attendreTiretInfo(texteSurcout(page), 'Pas assez de données pour le calculer.');
  await expect(infoGroupe(page)).toBeHidden();
});
test('CS-25-G4 lecture du surcoût de la base en échec : « Surcoût sur un an : – ⓘ », la bulle dit « … le calcul n’a pas pu être lu. » (pas « pas assez de données »), sans ⓘ du calcul', async ({ page }) => {
  await ouvrirEcran(page, { tables: tablesC12(), pannes: ['v_hausses_cartes'] });
  await ouvrirGroupe(page);
  await courbePrete(page);
  expect((await texteSurcout(page).innerText()).replace(/\s+/g, ' ').trim()).toBe('Surcoût sur un an : –');
  await attendreTiretInfo(texteSurcout(page), 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  await expect(texteSurcout(page)).toHaveAttribute('data-lecture', 'echec');
  await expect(infoGroupe(page)).toBeHidden();
});
test('CS-25-G5 total de la base arrondi à 0 € : « Surcoût sur un an : 0 € »', async ({ page }) => {
  await ouvrirC12(page, { cartes: { a1: { surcout_an: 0 }, a8: { surcout_an: 0 } } });
  await expect(texteSurcout(page)).toHaveText('Surcoût sur un an : 0 €');
  // Le ⓘ reste (la base a des chiffres à expliquer) ; la boîte est fermée jusqu'au clic.
  await expect(infoGroupe(page)).toBeVisible();
  await expect(boiteGroupe(page).locator('.cs-boite-corps')).toBeHidden();
  await infoGroupe(page).click();
  await expect(boiteGroupe(page).locator('.cs-boite-corps')).toBeVisible();
});
test('CS-25-C2 groupe : un article au prix du moins cher compte 0 € (jamais « sans … pas assez de données ») ; seul plus cher, la boîte dit « 0 € »', async ({ page }) => {
  const egal = { ecart_unitaire: null, surcout_periode: null, surcout_an: null };
  await ouvrirC12(page, { cartes: { a8: { surcout_an: 0 } }, calculs: { a8: egal } });
  await infoGroupe(page).click();
  const boite = boiteGroupe(page);
  expect(await textesDe(montantsBande(page).locator('[data-role="puce-dernier"]'))).toEqual(['au dernier prix : ≈ 2 000 € (A 2 000 €)']);
  expect(await textesDe(boite.locator('[data-role="bloc-groupe-dernier"] li'))).toEqual(['A : 2 000 €', 'B est le moins cher : 0 €', 'C : 0 € (au prix du moins cher)']);
  await page.locator('[data-action="assoc-retour"]').click();
  await expect(fenetre(page)).toHaveCount(0);
});
test('CS-25-C2 groupe : les deux plus chers sont au prix du moins cher : « au dernier prix : 0 € », pas « pas assez de données »', async ({ page }) => {
  const egal = { ecart_unitaire: null, surcout_periode: null, surcout_an: null };
  await ouvrirC12(page, { cartes: { a1: { surcout_an: 0 }, a8: { surcout_an: 0 } }, calculs: { a1: egal, a8: egal } });
  await expect(texteSurcout(page)).toHaveText('Surcoût sur un an : 0 €');
  await infoGroupe(page).click();
  expect(await textesDe(boiteGroupe(page).locator('[data-role="bloc-groupe-dernier"] li'))).toEqual(['A : 0 € (au prix du moins cher)', 'B est le moins cher : 0 €', 'C : 0 € (au prix du moins cher)']);
  await expect(montantsBande(page)).toBeHidden(); // G5 : la ligne « 0 € » à la place des montants
});
test('CS-28 les prix ne se lisent pas : pas de ⓘ (les lettres sont inconnues : jamais « ( 2 000 € + 840 €) »)', async ({ page }) => {
  await ouvrirEcran(page, { tables: tablesC12(), pannes: ['v_td_prix_lignes'] });
  await ouvrirGroupe(page);
  await expect.poll(() => lecturesDe(page, 'v_td_prix_lignes')).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await expect(infoGroupe(page)).toBeHidden();
  await expect(fenetre(page)).not.toContainText('( 2');
});
test('CS-25-G6 le moins cher au prix moyen d’un article est hors du groupe : sa ligne reste avec la raison, le total dit « sans C »', async ({ page }) => {
  await ouvrirC12(page, { calculs: { a8: { article_moins_cher_moyen_id: 'a9', fournisseur_moins_cher_moyen: 'Ailleurs' } } });
  await infoGroupe(page).click();
  const boite = boiteGroupe(page);
  expect(await textesDe(boite.locator('[data-role="bloc-groupe-moyen"] li'))).toEqual(['A : 1 200 €', 'B est le moins cher : 0 €', 'C : pas assez de données pour le calculer (moins cher hors de l’article interne)']);
  expect(await textesDe(montantsBande(page).locator('[data-role="puce-moyen"]'))).toEqual(['au prix moyen sur 9 mois : ≈ 1 200 € (A 1 200 € ; sans C : pas assez de données)']);
  // Le détail ne compte pas les achats de C au prix moyen (« — ») : total de la période 900 € (3 × 300), qui donne bien 1 200 € sur un an (× 12 ÷ 9).
  await boite.locator('[data-role="voir-achats"] > summary').click();
  const detail = boite.locator('[data-role="detail-calcul"]');
  await expect(detail.locator('[data-role="detail-table"] tbody tr')).toHaveCount(5);
  expect(await textesDe(detail.locator('[data-role="surcout-ligne-moyen"]'))).toEqual(['300 €', '300 €', '300 €', '—', '—']);
  expect(await texteUn(detail.locator('[data-role="total-moyen"]'))).toBe('900 €');
  expect(await texteUn(detail.locator('[data-role="total-dernier"]'))).toBe('2 130 €'); // au dernier prix, C compte (son moins cher est dans l’article interne)
});
test('CS-25 la vue de calcul (047) ne répond pas : la bande garde « ≈ 2 800 € », sans ⓘ, rien d’autre ne change', async ({ page }) => {
  await ouvrirEcran(page, { tables: tablesC12(), pannes: ['v_hausses_calcul_surcout'] });
  await ouvrirGroupe(page);
  await courbePrete(page);
  await expect(texteSurcout(page)).toHaveText('Surcoût sur un an au même volume : ≈ 2 800 €');
  await expect.poll(() => lecturesDe(page, 'v_hausses_calcul_surcout')).toBe(1);
  await expect(texteSurcout(page)).toBeVisible(); // repli : la ligne d'avant, pas les deux montants
  await expect(montantsBande(page)).toBeHidden();
  await expect(infoGroupe(page)).toBeHidden();
});

test('N33 fenêtre « Groupe » : la colonne s’appelle « Surcoût sur un an »', async ({ page }) => {
  await ouvrirEcran(page, { tables: { ...DONNEES_COURBE(), v_hausses_cartes: CARTES_BASE() } });
  await ouvrirGroupe(page);
  await courbePrete(page);
  const entetes = fenetre(page).locator('thead th');
  await expect(entetes.filter({ hasText: 'Surcoût sur un an' })).toHaveCount(1);
  await expect(entetes.filter({ hasText: 'En trop' })).toHaveCount(0);
  await entetes.first().scrollIntoViewIfNeeded();
  await fenetre(page).screenshot({ path: fileURLToPath(new URL('./captures/vue-negociations/N33-surcout-groupe.png', import.meta.url)), animations: 'disabled' });
});
