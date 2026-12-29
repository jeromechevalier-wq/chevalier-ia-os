// Module Devis, éditeur de devis, partie 2 : menus (ligne, Options, ajustement global, Finaliser), panneau Bibliothèque, impression depuis le navigateur.
// Un test par point du brief (le nom commence par le numéro du point), une capture par point : tests/e2e/captures/devis-editeur-menus/ (ordinateur ET téléphone : la mise en page change).
// Les fonctions du serveur (devisFinaliser) n'existent pas dans l'émulateur du navigateur : elles sont SIMULÉES par page.route, comme dans devis-editeur.spec.js.
import { fileURLToPath } from 'node:url';
import {
  test, expect, connecter, attendreCalme, ecrireDocument, lireDocument, listerDocuments, creerOrganisation, creerAffaire, estTelephone, JEROME, CHANTIER_ESSAI, ecrireEntrepriseComplete } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/devis-editeur-menus/', import.meta.url));
/** `pleine` : toute la page ; sinon ce qu'on voit à l'écran (pour montrer un menu ouvert ou un panneau). */
async function capturer(page, info, nom, { pleine = false } = {}) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: pleine, animations: 'disabled' });
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const dialogue = (page) => page.getByRole('dialog');
const lignes = (page) => page.locator('tr.ligne-devis-edition');
const total = (page, cle) => page.locator(`[data-total="${cle}"]`);
const textes = (page) => lignes(page).locator('[data-champ="libelle"]').evaluateAll((els) => els.map((e) => e.value));
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

async function article(id, valeurs = {}) {
  const maintenant = new Date();
  await ecrireDocument(`devis_articles/${id}`, {
    code: '', libelle: 'Article test', unite: 'u', prixAchat: 10, tauxTva: null, actif: true, proprietaire: JEROME,
    creeLe: maintenant, modifieLe: maintenant, creePar: JEROME, modifiePar: JEROME, ...valeurs,
  });
}
async function semer() {
  await creerOrganisation('o1', {
    nom: 'Société Exemple', adresses: [{ id: 'p1', libelle: 'Principale', adresse: '12 rue des Lilas\n75000 Paris', parDefaut: true }], emails: [{ valeur: 'contact@exemple.fr', type: 'travail' }],
    telephones: [{ valeur: '01 23 45 67 89', type: 'travail' }],
  });
  await creerAffaire('a1', { titre: 'Rénovation restaurant', organisationId: 'o1' });
  await article('a1', { libelle: 'Carrelage 60 x 60', unite: 'm²', prixAchat: 50, type: 'fourniture', code: 'CAR60' }); // vendu 60,00 € (marge des réglages : 20 %)
  await article('a2', { libelle: 'Pose du carrelage', unite: 'h', prixAchat: 30, tauxTva: 10, type: 'main_oeuvre' }); // vendu 36,00 €
}
const ligne = (id, libelle, quantite, prixAchat, extra = {}) => ({ id, libelle, quantite, unite: 'u', prixAchat, marge: 0, ...extra });
async function devis(id, sections, extra = {}) {
  const maintenant = new Date();
  await ecrireDocument(`devis_devis/${id}`, {
    racineId: id, version: 1, numero: null, statut: 'brouillon', affaireId: 'a1', organisationId: 'o1', personneId: null, modeMarge: 'majoration', marge: 0, tauxTvaDefaut: 20,
    regimeTva: 'assujetti', autoliquidation: false, archive: false, expireLe: '2026-11-23', destinataires: ['contact@exemple.fr'], objet: 'Rénovation restaurant', sections,
    adresses: { commanditaire: { texte: '12 rue des Lilas\n75000 Paris' }, facturation: { texte: '12 rue des Lilas\n75000 Paris' }, chantier: { texte: '12 rue des Lilas\n75000 Paris' } },
    creePar: JEROME, proprietaire: JEROME, creeLe: maintenant, modifieLe: maintenant, ...extra,
  });
  return id;
}
async function ouvrir(page, id) {
  await connecter(page, undefined, { route: `devis/editeur/${id}` });
  await expect(page.locator('.page-editeur-devis[data-devis]')).toBeVisible();
  await attendreCalme(page);
}
/** Options : sur ordinateur le bouton de la barre, sur téléphone le bouton « … ». */
async function ouvrirOptions(page) {
  if (estTelephone(page)) {
    await page.locator('[data-action="plus-actions"]').click();
    await page.getByRole('menuitem', { name: 'Options' }).click();
  } else {
    await page.locator('[data-action="options"]').click();
  }
  await expect(page.locator('[data-zone="options"]')).toBeVisible();
}
const enregistre = (page) => expect(page.locator('[data-valeur="enregistrement"]')).toHaveText('Enregistré');

test('1 le menu de la ligne : insérer au-dessus et en dessous (sous-menu), plus d’entrée « photos », dupliquer, monter, descendre, supprimer ; le bouton « Configurer les éléments de l’ouvrage » ouvre la composition', async ({ page }, info) => {
  await semer();
  const ouvrage = ligne('lo', 'Cloison', 1, 100, {
    marge: 20, type: 'ouvrage', description: '- Carrelage 60 x 60 (2 m²)',
    ouvrage: { composants: [{ articleId: 'a1', libelle: 'Carrelage 60 x 60', unite: 'm²', quantite: 2, prixVenteUnitaire: 60, prixAchat: 50 }], prixVenteHT: 120, deboursSecHT: 100 },
  });
  await ouvrir(page, await devis('d1', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50), ouvrage] }], { marge: 20 }));
  await page.locator('tr[data-id="l1"] [data-action="menu-ligne"]').click();
  const menu = page.locator('.menu-devis-ligne');
  await expect(menu).toBeVisible();
  for (const nom of ['Insérer au dessus', 'Insérer en dessous', 'Dupliquer', 'Monter', 'Descendre', 'Supprimer']) await expect(menu.getByRole('menuitem', { name: nom })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Ajouter des photos' })).toHaveCount(0); // Jérôme : « on peut s’en passer »
  // Le sous-menu « Insérer en dessous » propose les neuf choix ; on l'ouvre pour la capture.
  await menu.getByRole('menuitem', { name: 'Insérer en dessous' }).click();
  for (const nom of ['Fourniture', 'Main d’œuvre', 'Ouvrage', 'Sous-traitance', 'Matériel', 'Divers', 'Section', 'Texte', 'Saut de page']) await expect(menu.locator(`[data-menu^="inserer-apres-"]`).filter({ hasText: nom }).first()).toBeVisible();
  await capturer(page, info, '1-menu-ligne');
  // « Insérer au-dessus » : la nouvelle ligne se place avant la ligne choisie.
  await menu.getByRole('menuitem', { name: 'Insérer au dessus' }).click();
  await menu.locator('[data-menu="inserer-avant-texte"]').click();
  await expect(lignes(page)).toHaveCount(3);
  expect(await textes(page)).toEqual(['', 'Carrelage', 'Cloison']);
  // « Insérer en dessous » : juste après.
  await page.locator('tr[data-id="l1"] [data-action="menu-ligne"]').click();
  await page.getByRole('menuitem', { name: 'Insérer en dessous' }).click();
  await page.locator('[data-menu="inserer-apres-texte"]').click();
  expect(await textes(page)).toEqual(['', 'Carrelage', '', 'Cloison']);
  // Un ouvrage : le bouton apparaît quand on écrit dans sa désignation et ouvre la composition ; changer la quantité d'un élément recalcule le prix (3 × 60 = 180 €).
  await page.locator('tr[data-id="lo"] [data-champ="libelle"]').click();
  const configurer = page.locator('tr[data-id="lo"] [data-action="configurer-ouvrage"]');
  await expect(configurer).toBeVisible();
  await expect(configurer).toHaveText('Configurer les éléments de l’ouvrage');
  await configurer.click();
  await expect(dialogue(page)).toContainText('Éléments de l’ouvrage');
  await capturer(page, info, '1-ouvrage-composition');
  await dialogue(page).locator('[data-champ="quantite-composant"]').fill('3');
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-id="lo"] [data-champ="prix-vente"]')).toHaveValue('180,00');
  await expect(page.locator('tr[data-id="lo"] [data-valeur="composition"]')).toContainText('Carrelage 60 x 60 (3 m²)');
  // Supprimer garde la confirmation d'avant.
  await page.locator('tr[data-id="l1"] [data-action="menu-ligne"]').click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await expect(dialogue(page)).toContainText('Supprimer cette ligne ?');
  await dialogue(page).getByRole('button', { name: 'Annuler' }).click();
  await enregistre(page);
});

test('2 la Bibliothèque : l’arbre des familles à gauche, les articles à cocher à droite, « Ajouter au devis (N) » les pose à la fin de la section en cours ; le devis reste modifiable ; Échap ferme', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d2', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Dépose', 1, 10)] }, { id: 's2', titre: 'Salon', lignes: [ligne('l2', 'Peinture', 1, 20)] }]));
  await page.locator('[data-action="bibliotheque"]').click();
  const panneau = page.locator('[data-zone="bibliotheque"]');
  await expect(panneau).toBeVisible();
  await expect(panneau.locator('[data-famille="toutes"]')).toHaveClass(/choisie/);
  await expect(panneau.locator('[data-article-id]')).toHaveCount(2);
  await expect(panneau.locator('[data-zone="fin-resultats"]')).toHaveText('Fin des résultats');
  await expect(panneau.locator('[data-action="ajouter-bibliotheque"]')).toBeDisabled();
  await expect(panneau.locator('[data-action="ajouter-bibliotheque"]')).toHaveText('Ajouter au devis (0)');
  // Une famille : seuls ses articles ; une famille vide : le message du cas vide.
  await panneau.locator('[data-famille="famille-1"]').click();
  await expect(panneau.locator('[data-famille="famille-1"]')).toHaveClass(/choisie/);
  await expect(panneau.locator('[data-article-id]')).toHaveCount(1);
  await expect(panneau.locator('[data-article-id="a1"]')).toBeVisible();
  await panneau.locator('[data-famille="famille-4"]').click();
  await expect(panneau.locator('[data-vide="famille"]')).toHaveText('Aucun article dans cette famille.');
  // La recherche, puis les deux cases cochées.
  await panneau.locator('[data-famille="toutes"]').click();
  await panneau.locator('[data-champ="recherche-bibliotheque"]').fill('zzz');
  await expect(panneau.locator('[data-vide="famille"]')).toHaveText('Aucun article ne correspond.');
  await panneau.locator('[data-champ="recherche-bibliotheque"]').fill('');
  await panneau.locator('[data-article-id="a1"]').check();
  await panneau.locator('[data-article-id="a2"]').check();
  await expect(panneau.locator('[data-action="ajouter-bibliotheque"]')).toHaveText('Ajouter au devis (2)');
  await capturer(page, info, '2-bibliotheque');
  // On clique d'abord dans une ligne de la première section : les articles entrent à la FIN de cette section.
  if (!estTelephone(page)) {
    await page.locator('tr[data-id="l1"] [data-champ="libelle"]').click(); // le devis reste modifiable avec le panneau ouvert
    await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  } else {
    await panneau.locator('[data-action="ajouter-bibliotheque"]').click(); // sur téléphone le panneau couvre l'écran : section en cours = la dernière
  }
  await expect(panneau.locator('[data-action="ajouter-bibliotheque"]')).toHaveText('Ajouter au devis (0)');
  await expect(lignes(page)).toHaveCount(4);
  expect(await textes(page)).toEqual(estTelephone(page) ? ['Dépose', 'Peinture', 'Carrelage 60 x 60', 'Pose du carrelage'] : ['Dépose', 'Carrelage 60 x 60', 'Pose du carrelage', 'Peinture']);
  await expect(panneau).toBeVisible(); // le panneau reste ouvert pour continuer
  // Échap ferme le panneau sans perdre la saisie.
  await panneau.locator('[data-champ="recherche-bibliotheque"]').press('Escape');
  await expect(panneau).toHaveCount(0);
  await expect(lignes(page)).toHaveCount(4);
  await enregistre(page);
  expect((await lireDocument('devis_devis/d2')).sections.flatMap((s) => s.lignes).length).toBe(4);
  // Cas vide : un Bordereau sans article.
  await page.locator('[data-action="bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"]')).toBeVisible();
  if (estTelephone(page)) await page.locator('[data-action="retour-bibliotheque"]').click(); else await page.locator('[data-action="fermer-bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"]')).toHaveCount(0);
});

test('2 cas vide : une Bibliothèque sans aucun article le dit et renvoie au Bordereau', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'Société Exemple' });
  await creerAffaire('a1', { titre: 'Rénovation restaurant', organisationId: 'o1' });
  await ouvrir(page, await devis('d2v', []));
  await page.locator('[data-action="bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"] [data-vide="bordereau"]')).toContainText('Ton catalogue est vide');
  await expect(page.locator('[data-zone="bibliotheque"] [data-action="ajouter-bibliotheque"]')).toBeDisabled();
});

test('3 l’ajustement global : trois champs liés (%, €, coefficient), le Net à payer change à l’écran, la colonne devient « Prix U. HT ajusté », rien n’est enregistré si le coefficient est refusé', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d3', [{ id: 's1', titre: 'Travaux', lignes: [ligne('l1', 'Carrelage', 10, 60), ligne('l2', 'Pose', 5, 36), ligne('l3', 'Forfait', 1, 100)] }]));
  await expect(total(page, 'net')).toHaveText(/^1\s?056,00\s€$/); // 880 € HT + 20 %
  await expect(page.locator('th.col-pri')).toHaveText('Prix U. HT');
  await page.locator('[data-action="definir-ajustement"]').click();
  const menu = page.locator('.menu-devis-ajustement');
  await expect(menu.getByRole('heading', { name: 'Ajustement global' })).toBeVisible(); // trois blocs titrés, tout visible sans clic
  await expect(menu.getByRole('heading', { name: 'Marge du devis' })).toBeVisible();
  await expect(menu.getByRole('heading', { name: 'Remise client' })).toBeVisible();
  // Coefficient 1,10 : 10 × 66 + 5 × 39,60 + 110 = 968 € HT ; les deux autres champs suivent (10 % et 88 €).
  await menu.locator('[data-champ="ajust-coefficient"]').fill('1,10');
  await expect(menu.locator('[data-champ="ajust-pourcentage"]')).toHaveValue('10,00');
  await expect(menu.locator('[data-champ="ajust-montant"]')).toHaveValue('88,00');
  await expect(total(page, 'net')).toHaveText(/^1\s?161,60\s€$/);
  await expect(total(page, 'ht')).toHaveText(/^968,00\s€$/);
  await expect(page.locator('th.col-pri')).toHaveText('Prix U. HT ajusté');
  await expect(page.locator('tr[data-id="l1"] [data-prix-ajuste]')).toContainText('66,00');
  // Le pourcentage recalcule le coefficient et le montant.
  await menu.locator('[data-champ="ajust-pourcentage"]').fill('33');
  await expect(menu.locator('[data-champ="ajust-coefficient"]')).toHaveValue('1,3300');
  await expect(menu.locator('[data-champ="ajust-montant"]')).toHaveValue('290,40');
  await menu.locator('[data-champ="ajust-montant"]').fill('88');
  await expect(menu.locator('[data-champ="ajust-coefficient"]')).toHaveValue('1,1000');
  await capturer(page, info, '3-ajustement');
  // Cas d'erreur : un coefficient à 0 ou illisible est refusé avec un message sous le champ ; le total ne bouge pas.
  await menu.locator('[data-champ="ajust-coefficient"]').fill('0');
  await expect(menu.locator('[data-erreur="ajust-coefficient"]')).toContainText('plus grand que 0');
  await expect(menu.locator('[data-champ="ajust-coefficient"]')).toHaveClass(/invalide/);
  await expect(total(page, 'net')).toHaveText(/^1\s?161,60\s€$/);
  await menu.locator('[data-champ="ajust-coefficient"]').fill('abc');
  await expect(menu.locator('[data-erreur="ajust-coefficient"]')).toContainText('Écris un coefficient');
  await expect(total(page, 'net')).toHaveText(/^1\s?161,60\s€$/);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await enregistre(page);
  expect((await lireDocument('devis_devis/d3')).ajustement).toEqual({ coefficient: 1.1 });
  // Retirer l'ajustement rend les totaux d'avant.
  await page.locator('[data-action="definir-ajustement"]').click();
  await page.locator('.menu-devis-ajustement [data-action="retirer-ajustement"]').click();
  await expect(total(page, 'net')).toHaveText(/^1\s?056,00\s€$/);
  await expect(page.locator('th.col-pri')).toHaveText('Prix U. HT');
});

test('4 le menu Options : trois groupes de cases (Édition, Document, Clients), les choix pas encore prêts sont grisés « bientôt disponible » ; les cases agissent sur l’écran et l’aperçu et sont enregistrées dans le devis', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d4', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50, { code: 'CAR60' })] }], { affichage: { afficherMarges: false }, acomptes: [{ type: 'pourcentage', valeur: 30, moment: 'signature' }] }));
  // Un devis neuf (affichage sans marges) ne montre pas le calcul des marges.
  await expect(page.locator('[data-zone="marges"]')).toHaveCount(0);
  await expect(page.locator('[data-calcul-marge]')).toBeHidden();
  await ouvrirOptions(page);
  const menu = page.locator('[data-zone="options"]');
  await expect(menu.locator('.menu-devis-titre')).toHaveText(['Édition', 'Document', 'Clients', 'Import']);
  for (const cle of ['afficherMarges', 'afficherReferences', 'autoliquidation', 'cacherDechets', 'cacherTotauxSections', 'cacherQuantiteUnite', 'cacherTva', 'cacherElementsOuvrage', 'afficherPrixElementsOuvrage', 'cacherResteAFacturer',
    'afficherTelephone', 'afficherEmail', 'afficherNumeroTva', 'afficherSiren']) await expect(menu.locator(`[data-option="${cle}"]`)).toBeVisible();
  await expect(menu.locator('[data-champ="tva-defaut"]')).toBeVisible();
  // Les choix pas encore prêts : grisés, avec l'information.
  for (const nom of ['Afficher les remises par ligne', 'Afficher les stocks', 'Numérotation personnalisée', 'Date visite préalable', 'Cacher l’annexe photos']) {
    const c = menu.locator('label.menu-devis-case').filter({ hasText: nom });
    await expect(c.locator('input')).toBeDisabled();
    await expect(c).toContainText('bientôt disponible');
  }
  await expect(menu.getByRole('menuitem', { name: 'Exporter des lignes' })).toHaveCount(0); // 29/12/2026 : retiré
  for (const nom of ['Importer un devis']) {
    await expect(menu.getByRole('menuitem', { name: nom })).toBeDisabled();
    await expect(menu.getByRole('menuitem', { name: nom })).toContainText('bientôt disponible');
  }
  await capturer(page, info, '4-options');
  // Édition : « Afficher le calcul des marges » montre la carte des marges et une ligne « Achat · Marge · Vente » par article ; « Afficher les références » montre le code.
  await menu.locator('[data-option="afficherMarges"]').check();
  await expect(page.locator('[data-zone="marges"]')).toHaveCount(0);
  await expect(page.locator('tr[data-id="l1"] [data-calcul-marge]')).toContainText('Achat 50,00');
  await menu.locator('[data-option="afficherReferences"]').check();
  await expect(page.locator('tr[data-id="l1"] [data-valeur="reference"]')).toHaveText('Réf. : CAR60');
  // Document : cacher la colonne TVA, les colonnes quantité et unité, les totaux de section.
  await menu.locator('[data-option="cacherTva"]').check();
  await expect(page.locator('th.col-tva')).toHaveCount(0);
  await expect(page.locator('tr[data-id="l1"] [data-champ="tva"]')).toHaveCount(0);
  await menu.locator('[data-option="cacherQuantiteUnite"]').check();
  await expect(page.locator('th.col-qte')).toHaveCount(0);
  await expect(page.locator('th.col-uni')).toHaveCount(0);
  await menu.locator('[data-option="cacherTotauxSections"]').check();
  await expect(page.locator('[data-sous-total]')).toHaveCount(0);
  // « Cacher le reste à facturer » retire la ligne « Reste à facturer » du bloc Conditions de paiement (elle revient quand on décoche) ; elle n'existe qu'avec au moins un acompte (ce devis en a un).
  await expect(page.locator('[data-ligne="reste"]')).toBeVisible();
  await menu.locator('[data-option="cacherResteAFacturer"]').check();
  await expect(page.locator('[data-ligne="reste"]')).toBeHidden();
  await menu.locator('[data-option="cacherResteAFacturer"]').uncheck();
  await expect(page.locator('[data-ligne="reste"]')).toBeVisible();
  // Clients : le téléphone du client (01 23 45 67 89) apparaît dans l'aperçu seulement quand la case est cochée.
  await menu.locator('[data-option="afficherTelephone"]').check();
  // Autoliquidation : la TVA passe à 0.
  await menu.locator('[data-option="autoliquidation"]').check();
  await expect(total(page, 'tva')).toHaveText(/^0,00\s€$/);
  await menu.locator('[data-option="autoliquidation"]').uncheck();
  await expect(total(page, 'tva')).toHaveText(/^20,00\s€$/);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.locator('[data-onglet="apercu"]').click();
  const apercu = page.locator('iframe[data-zone="apercu"]').contentFrame().locator('body');
  await expect(apercu).toContainText('Carrelage');
  await expect(apercu).toContainText('01 23 45 67 89');
  await expect(apercu).not.toContainText('Sous-total');
  await expect(apercu).not.toContainText('Qté');
  await expect(apercu).toContainText('Réf. : CAR60');
  await capturer(page, info, '4-apercu-options', { pleine: true });
  await enregistre(page);
  const affichage = (await lireDocument('devis_devis/d4')).affichage;
  expect(affichage).toMatchObject({ afficherMarges: true, afficherReferences: true, cacherTva: true, cacherQuantiteUnite: true, cacherTotauxSections: true, afficherTelephone: true });
  // Rechargé, le devis garde ses cases.
  await page.reload();
  await expect(page.locator('.page-editeur-devis[data-devis]')).toBeVisible();
  await attendreCalme(page);
  await expect(page.locator('th.col-tva')).toHaveCount(0);
  await expect(page.locator('[data-zone="marges"]')).toHaveCount(0);
});

test('6 le menu Options est un panneau collé à droite : le devis se décale sans être caché, les cases changent l’aperçu en direct, seule la croix (ou Échap) le ferme, et Options et Bibliothèque ne sont jamais ouverts ensemble', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d6', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50, { code: 'CAR60' })] }], { affichage: { afficherReferences: false } }));
  const panneau = page.locator('[data-zone="options"]');
  const telephone = estTelephone(page);
  const taille = page.viewportSize();
  await ouvrirOptions(page);
  await expect(panneau).toBeVisible();
  if (!telephone) await expect(page.locator('[data-action="options"]')).toHaveAttribute('aria-expanded', 'true');
  const boite = await panneau.boundingBox();
  expect(Math.round(boite.x + boite.width)).toBeGreaterThanOrEqual(taille.width - 1); // contre le bord droit de la fenêtre
  if (telephone) expect(Math.round(boite.width)).toBeGreaterThanOrEqual(taille.width - 2); // plein écran, avec sa croix
  else {
    // Le devis se décale : sa feuille ne passe pas sous le panneau.
    const feuille = await page.locator('.document-devis').boundingBox();
    expect(feuille.x + feuille.width).toBeLessThanOrEqual(boite.x + 1);
    expect(feuille.width).toBeGreaterThan(300);
    await expect(page.locator('[data-action="options"]')).toBeInViewport();
    await expect(page.locator('[data-action="fermer"]')).toBeInViewport();
  }
  await capturer(page, info, '6-options-panneau');
  // Cocher une case change le devis tout de suite et ne ferme pas le panneau (y compris dans l'aperçu).
  await panneau.locator('[data-option="afficherReferences"]').check();
  await expect(page.locator('tr[data-id="l1"] [data-valeur="reference"]')).toHaveText('Réf. : CAR60');
  await expect(panneau).toBeVisible();
  if (!telephone) {
    await page.locator('[data-onglet="apercu"]').click();
    await expect(panneau).toBeVisible();
    await panneau.locator('[data-option="afficherReferences"]').uncheck();
    await expect(page.locator('iframe[data-zone="apercu"]').contentFrame().locator('body')).not.toContainText('Réf. : CAR60');
    await panneau.locator('[data-option="afficherReferences"]').check();
    await expect(page.locator('iframe[data-zone="apercu"]').contentFrame().locator('body')).toContainText('Réf. : CAR60');
    await page.locator('[data-onglet="edition"]').click();
    // Un clic ailleurs sur le devis ne ferme pas le panneau.
    await page.locator('.document-devis').click({ position: { x: 5, y: 5 } });
    await page.locator('tr[data-id="l1"] [data-champ="libelle"]').click();
    await expect(panneau).toBeVisible();
    // Le bouton Options est un interrupteur.
    await page.locator('[data-action="options"]').click();
    await expect(panneau).toHaveCount(0);
    await expect(page.locator('[data-action="options"]')).toHaveAttribute('aria-expanded', 'false');
    await ouvrirOptions(page);
  }
  // La croix ferme ; Échap ferme aussi.
  await panneau.locator('[data-action="fermer-options"]').click();
  await expect(panneau).toHaveCount(0);
  await ouvrirOptions(page);
  if (!telephone) await page.locator('tr[data-id="l1"] [data-champ="libelle"]').click(); // le focus est sur le devis : Échap ferme quand même
  await page.keyboard.press('Escape');
  await expect(panneau).toHaveCount(0);
  // Options et Bibliothèque ne sont jamais ouverts ensemble.
  await ouvrirOptions(page);
  if (telephone) await panneau.locator('[data-action="fermer-options"]').click();
  await page.locator('[data-action="bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"]')).toBeVisible();
  await expect(panneau).toHaveCount(0);
  if (!telephone) {
    await page.locator('[data-action="options"]').click();
    await expect(panneau).toBeVisible();
    await expect(page.locator('[data-zone="bibliotheque"]')).toHaveCount(0);
  }
  await enregistre(page);
});

test('4 un ancien devis (sans `affichage`) garde l’affichage d’avant : le calcul des marges reste visible', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d4b', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50)] }]));
  await expect(page.locator('[data-zone="marges"]')).toHaveCount(0);
  await expect(page.locator('tr[data-id="l1"] [data-calcul-marge]')).toContainText('Achat 50,00');
  await expect(page.locator('th.col-tva')).toHaveCount(1);
});

test('5 l’aperçu montre le devis (numéro et total) sans bouton d’impression du navigateur : le seul PDF est celui du serveur, par « Envoyer »', { tag: '@sans-telephone' }, async ({ page }, info) => {
  await semer();
  const id = await devis('d5', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Pose', 2, 100, { prixVente: 100, tauxTva: 20 })] }], { statut: 'en_attente_envoi', numero: 'DEV-2026-10-24-001', finaliseLe: new Date() });
  await ouvrir(page, id);
  await page.locator('[data-onglet="apercu"]').click(); // l'écran unique d'un devis finalisé ouvert par l'adresse d'édition montre l'Édition ; l'aperçu est l'autre onglet
  const cadre = page.locator('iframe[data-zone="apercu"]');
  await expect(cadre.contentFrame().locator('body')).toContainText('DEV-2026-10-24-001');
  await expect(cadre.contentFrame().locator('body')).toContainText('240,00');
  await expect(cadre).toHaveAttribute('sandbox', 'allow-same-origin');
  await expect(page.locator('[data-action="imprimer"]')).toHaveCount(0);
  await expect(page.getByText('Enregistrer au format PDF')).toHaveCount(0);
  await capturer(page, info, '5-apercu-sans-impression');
});

test('5 un devis finalisé (lecture seule) : « Imprimer » du menu « Envoyer » ouvre son PDF dans un nouvel onglet, sans quitter le devis (plus de page « PDF »)', { tag: '@sans-telephone' }, async ({ page }) => {
  await semer();
  const id = await devis('d5l', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Pose', 2, 100, { prixVente: 100, tauxTva: 20 })] }], { statut: 'en_attente_envoi', numero: 'DEV-2026-10-24-004', finaliseLe: new Date(), pdf: { statut: 'ok', chemin: 'devis/a1/d.pdf', nom: 'Devis.pdf', tentatives: 1 } });
  await page.context().route('https://stockage.exemple.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>PDF d’essai</p>' }));
  const liens = [];
  await page.route('**/devisPdfLien', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    liens.push(JSON.parse(route.request().postData()).data);
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ result: { url: 'https://stockage.exemple.test/devis-essai.pdf', expireDans: 300, nom: 'Devis.pdf' } }) });
  });
  await ouvrir(page, id);
  for (const nom of ['Imprimer']) {
    await page.locator('[data-action="envoyer"]').click();
    const ouverture = page.waitForEvent('popup');
    await page.locator('.menu-pop').getByRole('menuitem', { name: nom }).click();
    await (await ouverture).close();
    await expect(page).toHaveURL(new RegExp(`#/devis/editeur/${id}$`));
    await expect(page.locator('[data-valeur="lecture-seule"]')).toBeVisible();
  }
  expect(liens).toEqual([{ devisId: id }]);
});

test('5 brouillon : le bouton jaune est « Finaliser » ; « Imprimer » (menu « … ») ouvre le PDF brouillon SANS fenêtre « Finaliser » ; « Finaliser » ouvre la fenêtre et finalise', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond comme le vrai' } }, async ({ page }, info) => {
  await semer();
  await ecrireEntrepriseComplete(); // « Mon entreprise » complète : exigée pour finaliser
  const id = await devis('d5c', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Pose', 2, 100)] }], { chantier: CHANTIER_ESSAI, expireLe: '2099-12-31' }); // début, durée et validité à venir : exigés pour finaliser
  const appelsFinaliser = [];
  const appelsPdf = [];
  await page.route('**/devisFinaliser', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    appelsFinaliser.push(JSON.parse(route.request().postData()).data);
    const actuel = await lireDocument(`devis_devis/${id}`);
    await ecrireDocument(`devis_devis/${id}`, { ...actuel, statut: 'en_attente_envoi', numero: 'DEV-2026-10-24-005', finaliseLe: new Date() });
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ result: { ok: true, devisId: id, statut: 'en_attente_envoi', numero: 'DEV-2026-10-24-005', nouveauNumero: true } }) });
  });
  await page.route('**/devisPdf', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    appelsPdf.push(JSON.parse(route.request().postData()).data);
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ result: { statut: 'ok', lien: 'x', nom: 'Brouillon' } }) });
  });
  await page.route('**/devisPdfLien', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ result: { url: 'https://stockage.exemple.test/brouillon.pdf', expireDans: 300, nom: 'Brouillon.pdf' } }) });
  });
  await page.context().route('https://stockage.exemple.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>PDF d’essai</p>' }));
  await ouvrir(page, id);
  await expect(page.locator('[data-action="finaliser"]')).toHaveClass(/bouton-principal/);
  await expect(page.locator('[data-action="envoyer"]')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('[data-action="plus-actions"]').click();
  const menu = page.locator('.menu-pop');
  await expect(menu.getByRole('menuitem', { name: 'Télécharger le PDF' })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Imprimer' })).toBeEnabled();
  await capturer(page, info, '5-menu-plus-brouillon');
  const ouverturePdf = page.waitForEvent('popup');
  await menu.getByRole('menuitem', { name: 'Imprimer' }).click();
  // « Imprimer » un brouillon = son PDF « BROUILLON » : le serveur est appelé pour le brouillon, aucune fenêtre « Finaliser », aucune finalisation, et on reste dans le devis.
  await (await ouverturePdf).close();
  await expect(page).toHaveURL(new RegExp(`#/devis/editeur/${id}$`));
  expect(dialogue(page).filter({ hasText: 'Finaliser ce devis' })).toHaveCount(0);
  expect(appelsPdf).toEqual([{ devisId: id, brouillon: true }]);
  expect(appelsFinaliser).toEqual([]);
  expect((await lireDocument(`devis_devis/${id}`)).statut).toBe('brouillon');
  await expect(page.locator('[data-action="finaliser"]')).toBeVisible();
  // « Finaliser » (le bouton jaune) ouvre la fenêtre d'avant et finalise.
  await page.locator('[data-action="finaliser"]').click();
  await expect(dialogue(page)).toContainText('Finaliser ce devis ?');
  await dialogue(page).getByRole('button', { name: 'Finaliser' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Devis finalisé' })).toBeVisible();
  expect(appelsFinaliser).toEqual([{ devisId: id }]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('DEV-2026-10-24-005');
  // Finalisé : le jaune devient « Envoyer » et son menu propose l'e-mail, le PDF et l'impression.
  await expect(page.locator('[data-action="finaliser"]')).toHaveCount(0);
  await expect(page.locator('[data-action="envoyer"]')).toHaveClass(/bouton-principal/);
  await page.locator('[data-action="envoyer"]').click();
  await expect(page.locator('.menu-pop').getByRole('menuitem')).toHaveText([/Préparer l’e-mail/, /Télécharger le PDF/, /Imprimer/]);
  await page.keyboard.press('Escape');
});

test('7 téléphone : les menus s’ouvrent en feuille collée en bas de l’écran et la Bibliothèque couvre l’écran avec un bouton retour', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'ce scénario ne concerne que le format téléphone');
  await semer();
  await ouvrir(page, await devis('d7', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50)] }]));
  await page.locator('tr[data-id="l1"] [data-action="menu-ligne"]').click();
  const hauteur = page.viewportSize().height;
  let boite = await page.locator('.menu-devis-ligne').boundingBox();
  expect(Math.round(boite.y + boite.height)).toBeGreaterThanOrEqual(hauteur - 2); // collée au bas de l'écran
  expect(boite.x).toBeLessThanOrEqual(1);
  expect(Math.round(boite.width)).toBeGreaterThanOrEqual(page.viewportSize().width - 2);
  await page.keyboard.press('Escape');
  await page.locator('[data-action="bibliotheque"]').click();
  boite = await page.locator('[data-zone="bibliotheque"]').boundingBox();
  expect(Math.round(boite.width)).toBeGreaterThanOrEqual(page.viewportSize().width - 2);
  expect(Math.round(boite.height)).toBeGreaterThanOrEqual(hauteur - 2);
  await expect(page.locator('[data-action="retour-bibliotheque"]')).toBeVisible();
  await capturer(page, info, '7-bibliotheque-plein-ecran');
  await page.locator('[data-action="retour-bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"]')).toHaveCount(0);
  expect((await listerDocuments('devis_devis')).length).toBe(1);
});

test('2 le bouton « Catalogue » d’une ligne libre ouvre la Bibliothèque et l’article choisi prend la place de cette ligne', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d9', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Texte à remplacer', 1, 10), ligne('l2', 'Autre ligne', 1, 20)] }]));
  const bouton = page.locator('tr[data-id="l1"] [data-action="catalogue-ligne"]');
  await page.locator('tr[data-id="l1"]').hover(); // sur ordinateur le bouton n'apparaît qu'au survol de la ligne (il ne gêne pas la désignation)
  await expect(bouton).toBeVisible();
  await bouton.click();
  const panneau = page.locator('[data-zone="bibliotheque"]');
  await expect(panneau).toBeVisible();
  await panneau.locator('input[aria-label="Choisir Carrelage 60 x 60"]').check();
  await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  await expect(lignes(page)).toHaveCount(2); // remplacée, pas ajoutée
  await expect(page.locator('tr[data-id="l1"] [data-champ="libelle"]')).toHaveValue('Carrelage 60 x 60');
  await expect(page.locator('tr[data-id="l1"] [data-action="catalogue-ligne"]')).toHaveCount(0); // la ligne vient maintenant d'un article
  await expect(page.locator('tr[data-id="l2"] [data-champ="libelle"]')).toHaveValue('Autre ligne');
});

test('2 l’unité d’une ligne venue d’un article est verrouillée (elle se choisit à la création de l’article) ; celle d’une ligne libre se choisit dans la liste', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d10', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Colle à carrelage', 1, 10, { articleId: 'a1' }), ligne('l2', 'Ligne libre', 1, 20)] }]));
  await expect(page.locator('tr[data-id="l1"] select[data-champ="unite"]')).toBeDisabled();
  await expect(page.locator('tr[data-id="l1"] select[data-champ="unite"]')).toHaveValue('u');
  await expect(page.locator('tr[data-id="l2"] select[data-champ="unite"]')).toBeEnabled();
});

test('5 la flèche « ‹ Devis » en haut à gauche ferme le devis (retour à la liste) ; un brouillon a « Finaliser » (jaune) et « Envoyer » grisé', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d11', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Carrelage', 2, 50)] }]));
  await expect(page.locator('[data-action="finaliser"]')).toContainText('Finaliser');
  await expect(page.locator('[data-action="envoyer"]')).toContainText('Envoyer');
  await page.locator('[data-action="fermer"]').click();
  await expect(page).toHaveURL(/#\/devis\/liste/);
});

test('4 la marge affichée sous une ligne est arrondie à l’unité : 19,99626935273269 % s’écrit « Marge de ce produit 20 % »', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d4c', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Ouvrage', 1, 53.61, { marge: 19.99626935273269 })] }]));
  await expect(page.locator('tr[data-id="l1"] [data-calcul-marge]')).toContainText('Marge de ce produit 20 %');
  await expect(page.locator('tr[data-id="l1"] [data-calcul-marge]')).not.toContainText('19,9');
});

test('2 Bibliothèque ouverte : les lignes passent en cartes et les 5 titres (Qté, Unité, Prix U. HT, TVA, Total HT) restent bien lisibles, non coupés', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d2c', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Dépose', 2, 10)] }]));
  await page.locator('[data-action="bibliotheque"]').click();
  await expect(page.locator('[data-zone="bibliotheque"]')).toBeVisible();
  const carte = lignes(page).first();
  await expect(carte).toBeVisible();
  const titres = await carte.locator('td[data-libelle]').evaluateAll((tds) => tds.map((td) => {
    const avant = getComputedStyle(td, '::before');
    const r = td.getBoundingClientRect();
    return { libelle: td.dataset.libelle, contenu: avant.content, affiche: avant.display, taille: parseFloat(avant.fontSize), visible: r.width > 0 && r.height > 0, coupe: td.scrollWidth > td.clientWidth + 1 };
  }));
  for (const v of ['Qté', 'Unité', 'Prix U. HT', 'TVA', 'Total HT']) {
    const t = titres.find((x) => x.libelle.replace(/\s+/g, ' ').toLowerCase().startsWith(v.toLowerCase()));
    expect(t, `titre « ${v} » présent`).toBeTruthy();
    expect(t.contenu.replace(/["']/g, '').trim().length).toBeGreaterThan(0);
    expect(t.affiche).toBe('block');
    expect(t.visible).toBe(true);
    expect(t.coupe).toBe(false);
    expect(t.taille).toBeGreaterThanOrEqual(13);
  }
  await carte.scrollIntoViewIfNeeded();
  await capturer(page, info, '2-cartes-lisibles');
});

test('7 la prévisualisation se met à jour toute seule quand on ajoute un article depuis le Catalogue, sans quitter l’onglet', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d7', [{ id: 's1', titre: 'Cuisine', lignes: [ligne('l1', 'Dépose', 1, 10)] }]));
  await page.locator('[data-onglet="apercu"]').click();
  const apercu = page.locator('iframe[data-zone="apercu"]').contentFrame().locator('body');
  await expect(apercu).toContainText('Dépose');
  await expect(apercu).not.toContainText('Pose du carrelage');
  await page.locator('[data-action="bibliotheque"]').click();
  const panneau = page.locator('[data-zone="bibliotheque"]');
  await panneau.locator('[data-article-id="a2"]').check();
  await panneau.locator('[data-action="ajouter-bibliotheque"]').click();
  await expect(page.locator('iframe[data-zone="apercu"]').contentFrame().locator('body')).toContainText('Pose du carrelage');
  await capturer(page, info, '7-apercu-mis-a-jour');
});

test('8 « Marge et ajustement » : trois blocs titrés visibles sans clic (Ajustement global, Marge du devis, Remise client), les champs agissent sur les totaux, plus de « Compte prorata » ni de « Poste libre HT »', async ({ page }, info) => {
  await semer();
  await ouvrir(page, await devis('d8', [{ id: 's1', titre: 'Travaux', lignes: [ligne('l1', 'Carrelage', 10, 60), ligne('l2', 'Pose', 5, 36), ligne('l3', 'Forfait', 1, 100)] }]));
  await page.locator('[data-action="definir-ajustement"]').click();
  const fenetre = page.locator('.menu-devis-ajustement');
  // (a) les trois blocs sont là dès l'ouverture, dans l'ordre, sans interrupteur ni zone cachée.
  await expect(fenetre.getByRole('heading')).toHaveText(['Ajustement global', 'Marge du devis', 'Remise client']);
  for (const zone of ['ajustement-global', 'marge-devis', 'remise-devis']) await expect(fenetre.locator(`[data-zone="${zone}"]`)).toBeVisible();
  await expect(fenetre.getByRole('menuitem')).toHaveCount(0);
  await expect(fenetre.locator('.ajust-fenetre')).toBeFocused(); // le focus entre dans la fenêtre, sans ouvrir le clavier d'un téléphone
  // Cas vide : « Retirer l'ajustement » ne change rien.
  await expect(fenetre.locator('[data-champ="remise-valeur-menu"]')).toHaveValue('');
  await fenetre.locator('[data-action="retirer-ajustement"]').click();
  await expect(total(page, 'net')).toHaveText(/^1\s?056,00\s€$/);
  await capturer(page, info, '8-ajustement-trois-blocs');
  // (b) marge, remise et ajustement changent les totaux.
  await fenetre.locator('[data-champ="marge-menu"]').fill('25');
  await expect.poll(async () => (await listerDocuments('devis_devis')).find((d) => d.racineId === 'd8')?.marge).toBe(25); // la marge du devis est enregistrée
  await fenetre.locator('[data-champ="remise-valeur-menu"]').fill('10');
  await expect(page.locator('[data-champ="remise-valeur"]')).toHaveValue('10'); // les totaux reprennent la remise
  await expect(total(page, 'remise')).toHaveText(/^−\s/);
  const sansAjustement = await total(page, 'net').textContent();
  await fenetre.locator('[data-champ="ajust-pourcentage"]').fill('10');
  await expect(fenetre.locator('[data-champ="ajust-coefficient"]')).toHaveValue('1,1000');
  await expect(total(page, 'net')).not.toHaveText(sansAjustement);
  // (c) ces deux choix ne sont plus proposés du tout.
  await expect(fenetre).not.toContainText('Compte prorata');
  await expect(fenetre).not.toContainText('Poste libre');
  await expect(fenetre).not.toContainText('Poste HT');
  await page.keyboard.press('Escape');
  await expect(fenetre).toHaveCount(0);
});

test('8 (d) « Marge et ajustement » sur un devis finalisé : les trois blocs restent visibles mais en lecture seule', async ({ page }) => {
  await semer();
  await ouvrir(page, await devis('d8f', [{ id: 's1', titre: 'Travaux', lignes: [ligne('l1', 'Carrelage', 10, 60)] }], { statut: 'envoye', numero: 'DEV-2026-0008', marge: 5, remise: { type: 'pourcentage', valeur: 5 } }));
  const fenetre = page.locator('.menu-devis-ajustement');
  await page.locator('[data-action="definir-ajustement"]').click();
  for (const c of ['ajust-pourcentage', 'ajust-montant', 'ajust-coefficient', 'marge-menu', 'remise-valeur-menu']) await expect(fenetre.locator(`[data-champ="${c}"]`)).toHaveAttribute('readonly', '');
  await expect(fenetre.locator('[data-champ="remise-type-menu"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(fenetre.locator('[data-action="retirer-ajustement"]')).toHaveAttribute('aria-disabled', 'true');
});
