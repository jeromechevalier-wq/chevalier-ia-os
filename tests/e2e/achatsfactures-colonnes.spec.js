// PR P8 (vues, listes et onglets) : bouton « Colonnes » et « Enregistrer comme nouvelle vue » sur la page à vues des Factures (#/achatsfactures/dev : l'interrupteur livré reste éteint).
// Un test par critère (le nom commence par son numéro P8.8 à P8.16), ordinateur seulement, UNE capture par critère dans captures/achatsfactures-colonnes/ (non commitées).
// Faux réseau : _faux-reseau-factures.js et la fausse porte des préférences (_faux-preferences.js : les trois fonctions de la migration 059). Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, cocherFiltre } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures.js';
import { appelsPreferences, lignesPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-colonnes/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
// 20/12/2026 (liste des factures, avancement) : plus de colonne « Statut » ; « BL », « Chantiers », « Catégories » après le montant ; « Décidée le/par » existe mais reste masquée, comme « Détail des contrôles ».
const TOUTES = ['fournisseur', 'numero', 'date', 'chantier', 'montant', 'avbl', 'avchantiers', 'avcategories', 'controles']; // colonnes visibles par défaut
const CONNUES = ['fournisseur', 'numero', 'date', 'chantier', 'montant', 'avbl', 'avchantiers', 'avcategories', 'decision', 'controles', 'pourquoi']; // « Détail des contrôles » existe mais reste masquée tant qu'on ne la coche pas
const BULLE_M8 = 'Tes colonnes n’ont pas pu être lues : voici les colonnes par défaut.';

async function ouvrir(page, { route = 'achatsfactures/dev', preferences = {} } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { preferences });
  await connecter(page, undefined, { route });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const colonnes = (page) => page.locator('table.tableau-factures thead th[data-colonne]').evaluateAll((ths) => ths.map((th) => th.dataset.colonne));
const lignes = (page) => page.locator('tbody tr[data-facture]');
const phrase = (page) => page.locator('[data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const titre = (page) => page.getByRole('heading', { level: 1 });
const boutonVue = (page) => page.locator('[data-action="ouvrir-vues"]');
const boutonColonnes = (page) => page.locator('[data-action="colonnes"]');
const fenetre = (page) => page.getByRole('dialog');
// La case d'une colonne, par son identifiant (« Chantier » et « Chantiers » sont deux colonnes depuis le 20/12/2026 : le nom seul ne suffit plus).
const ID_DE = { Fournisseur: 'fournisseur', 'N°': 'numero', Date: 'date', Chantier: 'chantier', 'Montant TTC': 'montant', BL: 'avbl', Chantiers: 'avchantiers', Catégories: 'avcategories', 'Décidée le/par': 'decision', 'Détail des contrôles': 'pourquoi' };
const caseDe = (page, nom) => fenetre(page).locator(`input[type="checkbox"][data-colonne="${typeof nom === 'string' ? ID_DE[nom] : 'controles'}"]`);
const appliquer = (page) => fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
const attendreEcriture = (page, fonction, n = 1) => expect.poll(async () => (await appelsPreferences(page)).filter((a) => a.fonction === fonction).length).toBe(n);
const menuVues = (page) => page.locator('#menu-vues');
/** Enregistre la vue affichée sous `nom` par « + Enregistrer comme nouvelle vue… ». */
async function enregistrerVue(page, nom) {
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await fenetre(page).getByLabel('Nom de la vue').fill(nom);
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
}
const filtrerFournisseur = async (page, nom) => {
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(fenetre(page).getByRole('checkbox', { name: nom }));
  await appliquer(page);
};

test('P8.8 « Colonnes » : une case par colonne, la première ne se décoche pas ; décocher cache la colonne tout de suite ; le choix est écrit par la porte et retrouvé après rechargement', { tag: '@smoke' }, async ({ page }) => {
  await ouvrir(page);
  expect(await colonnes(page)).toEqual(TOUTES);
  await expect(boutonColonnes(page)).toHaveText('Colonnes');
  await boutonColonnes(page).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Colonnes' })).toBeVisible();
  await expect(fenetre(page).getByRole('checkbox')).toHaveCount(11);
  for (const nom of ['Fournisseur', 'N°', 'Date', 'Chantier', 'Montant TTC', 'BL', 'Chantiers', 'Catégories', /^Contrôles/]) await expect(caseDe(page, nom)).toBeChecked();
  await expect(caseDe(page, 'Décidée le/par')).not.toBeChecked(); // masquée par défaut depuis le 20/12/2026
  await expect(caseDe(page, 'Détail des contrôles')).not.toBeChecked(); // la colonne « Détail des contrôles » est masquée par défaut
  await expect(caseDe(page, 'Fournisseur')).toBeDisabled(); // la première colonne (le nom de la chose) ne se décoche pas
  await caseDe(page, 'Chantier').uncheck();
  await caseDe(page, /^Contrôles/).uncheck();
  await capturer(page, 'P8.8-fenetre-colonnes');
  await appliquer(page);
  expect(await colonnes(page)).toEqual(['fournisseur', 'numero', 'date', 'montant', 'avbl', 'avchantiers', 'avcategories']);
  await expect(lignes(page).first().locator('td')).toHaveCount(8); // 7 colonnes + le menu « … » de la ligne, toujours là
  await expect(lignes(page)).toHaveCount(8); // les lignes ne changent pas
  await attendreEcriture(page, 'enregistrer_preference_personne');
  const ecrit = (await appelsPreferences(page)).find((a) => a.fonction === 'enregistrer_preference_personne').corps;
  expect(ecrit).toEqual({ p_genre: 'colonnes', p_type_liste: 'facture', p_cle: 'defaut', p_contenu: { parVue: { 'a-controler': { colonnes: ['fournisseur', 'numero', 'date', 'montant', 'avbl', 'avchantiers', 'avcategories'], connues: CONNUES } } } });
  await capturer(page, 'P8.8-colonnes-cachees');
  // une autre vue de la liste garde ses propres colonnes ; la première retrouve les siennes après rechargement (gardé par personne)
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes');
  await expect(titre(page)).toContainText(/factures/i);
  await expect.poll(() => colonnes(page)).toEqual(TOUTES);
  await page.goto('/?emulateurs=1#/achatsfactures/dev/a-controler');
  await expect.poll(() => colonnes(page)).toEqual(['fournisseur', 'numero', 'date', 'montant', 'avbl', 'avchantiers', 'avcategories']);
  await page.reload();
  await expect(lignes(page).first()).toBeVisible();
  await expect.poll(() => colonnes(page)).toEqual(['fournisseur', 'numero', 'date', 'montant', 'avbl', 'avchantiers', 'avcategories']);
});

test('P8.9 l’ordre : les flèches montent et descendent une colonne (jamais au-dessus de la première) ; « Revenir aux colonnes par défaut » remet les 9 colonnes et retire la préférence', async ({ page }) => {
  await ouvrir(page);
  await boutonColonnes(page).click();
  const ligne = (id) => fenetre(page).locator(`li[data-colonne="${id}"]`);
  await expect(ligne('fournisseur').locator('button')).toHaveCount(0); // la première n'a pas de flèche
  await expect(ligne('numero').getByRole('button', { name: 'Monter la colonne : N°' })).toBeDisabled();
  await expect(ligne('pourquoi').getByRole('button', { name: 'Descendre la colonne : Détail des contrôles' })).toBeDisabled();
  await ligne('montant').getByRole('button', { name: 'Monter la colonne : Montant TTC' }).click();
  await ligne('montant').getByRole('button', { name: 'Monter la colonne : Montant TTC' }).click();
  await ligne('numero').getByRole('button', { name: 'Descendre la colonne : N°' }).click();
  await capturer(page, 'P8.9-ordre');
  await appliquer(page);
  const ordre = ['fournisseur', 'montant', 'numero', 'date', 'chantier', 'avbl', 'avchantiers', 'avcategories', 'controles'];
  expect(await colonnes(page)).toEqual(ordre);
  await expect(lignes(page).first().locator('td').nth(1)).toHaveAttribute('data-role', 'montant'); // les cases suivent les en-têtes
  await attendreEcriture(page, 'enregistrer_preference_personne');
  expect((await lignesPreferences(page))[0].contenu.parVue['a-controler'].colonnes).toEqual(ordre);
  // retour aux colonnes par défaut : la fenêtre reste ouverte et se remet à zéro ; « Appliquer » retire la préférence
  await boutonColonnes(page).click();
  await fenetre(page).getByRole('button', { name: 'Revenir aux colonnes par défaut' }).click();
  await expect(fenetre(page)).toBeVisible();
  expect(await fenetre(page).locator('li[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne))).toEqual([...TOUTES, 'decision', 'pourquoi']);   // les colonnes visibles d'abord, puis celles qui se cochent sur demande
  await appliquer(page);
  expect(await colonnes(page)).toEqual(TOUTES);
  await attendreEcriture(page, 'retirer_preference_personne');
  expect(await lignesPreferences(page)).toEqual([]);
});

test('P8.10 une colonne cachée reste filtrable par « Filtres » et reste dans l’export ; fermer la fenêtre sans appliquer ne change rien', async ({ page }) => {
  await ouvrir(page);
  await boutonColonnes(page).click();
  await caseDe(page, 'Chantier').uncheck();
  await page.keyboard.press('Escape');
  expect(await colonnes(page)).toEqual(TOUTES); // fermée sans appliquer
  expect(await appelsPreferences(page)).toEqual([{ fonction: 'lister_preferences_personnes', corps: { p_type_liste: 'facture' } }]);
  await boutonColonnes(page).click();
  await caseDe(page, 'Chantier').uncheck();
  await appliquer(page);
  expect(await colonnes(page)).not.toContain('chantier');
  await page.locator('[data-action="filtres"]').click();
  await expect(fenetre(page).locator('[data-groupe="chantier"]')).toBeVisible();
  await cocherFiltre(fenetre(page).getByRole('checkbox', { name: 'Villa Orvaline' }));
  await appliquer(page);
  expect(await texteDe(phrase(page))).toContain('+ ton filtre : Chantier = Villa Orvaline');
  await capturer(page, 'P8.10-colonne-cachee-filtree');
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-factures"]').click()]);
  const csv = (await readFile(await fichier.path(), 'utf8')).split('\r\n').filter(Boolean);
  expect(csv[0]).toContain('Chantier');
  expect(csv.slice(1).every((l) => l.includes('Villa Orvaline'))).toBe(true);
});

test('P8.11 « + Enregistrer comme nouvelle vue… » : un nom ; la vue garde filtres, tri et colonnes ; elle est dans « Mes vues », devient le titre, se rouvre à l’identique et survit au rechargement', { tag: '@smoke' }, async ({ page }) => {
  await ouvrir(page);
  await filtrerFournisseur(page, 'Loxbel Location');
  await page.locator('th[data-colonne="montant"] button.tri').click();
  await boutonColonnes(page).click();
  await caseDe(page, 'Chantiers').uncheck();
  await appliquer(page);
  const phraseVoulue = await texteDe(phrase(page));
  expect(phraseVoulue).toContain('trié par Montant');
  expect(phraseVoulue).toContain('+ ton filtre : Fournisseur = Loxbel Location');
  const nombre = await lignes(page).count();
  const sansDecision = TOUTES.filter((c) => c !== 'avchantiers');
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Enregistrer comme nouvelle vue' })).toBeVisible();
  await expect(fenetre(page).locator('[data-role="resume-vue"]')).toHaveText('La vue garde les filtres, le tri et les colonnes que tu vois maintenant. La recherche n’est pas gardée.');
  await fenetre(page).getByLabel('Nom de la vue').fill('Locations à contrôler');
  await capturer(page, 'P8.11-fenetre-nouvelle-vue');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(titre(page)).toContainText('Locations à contrôler');
  await expect(page).toHaveURL(/#\/achatsfactures\/dev(\/a-controler)?(\?.*)?$/); // l'adresse reste celle de la vue fournie de départ (AM3 : la requête décrit le tri et les filtres)
  const ecrit = (await appelsPreferences(page)).filter((a) => a.fonction === 'enregistrer_preference_personne').at(-1).corps;
  expect(ecrit.p_genre).toBe('vue');
  expect(ecrit.p_type_liste).toBe('facture');
  expect(ecrit.p_cle).toBe('Locations à contrôler');
  expect(ecrit.p_contenu.etat.vue).toBe('a-controler');
  expect(ecrit.p_contenu.etat.filtresAjoutes.fournisseurs).toEqual(['Loxbel Location']);
  expect(ecrit.p_contenu.etat.tri.critere).toBe('montant');
  expect(ecrit.p_contenu.etat.recherche).toBe('');
  expect(ecrit.p_contenu.colonnes).toEqual(sansDecision);
  // le menu : groupe « Mes vues » sous « Vues fournies », coche sur la vue de la personne
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies', 'Mes vues']);
  await expect(menuVues(page).locator('.menu-vue-perso .menu-pop-entree')).toHaveText(['Locations à contrôler']);
  await expect(menuVues(page).locator('.menu-vue-perso .menu-pop-entree svg')).toHaveCount(1);
  await capturer(page, 'P8.11-mes-vues');
  await page.keyboard.press('Escape');
  // « Colonnes » dans une de mes vues : le choix est gardé DANS cette vue (les vues fournies gardent les colonnes de la liste)
  await boutonColonnes(page).click();
  await caseDe(page, 'BL').uncheck();
  await appliquer(page);
  const colonnesDeLaVue = sansDecision.filter((c) => c !== 'avbl');
  expect(await colonnes(page)).toEqual(colonnesDeLaVue);
  await expect.poll(async () => (await lignesPreferences(page)).find((l) => l.cle === 'Locations à contrôler')?.contenu.colonnes).toEqual(colonnesDeLaVue);
  expect((await lignesPreferences(page)).find((l) => l.genre === 'colonnes').contenu.parVue['a-controler'].colonnes).toEqual(sansDecision);
  // une autre vue : filtres retirés (Q5), ses colonnes à elle ; puis la vue de la personne revient à l'identique
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Toutes les factures', exact: true }).click();
  await expect(titre(page)).toContainText('Toutes les factures');
  expect(await texteDe(phrase(page))).not.toContain('ton filtre');
  expect(await colonnes(page)).toEqual(TOUTES);
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Locations à contrôler', exact: true }).click();
  await expect(titre(page)).toContainText('Locations à contrôler');
  expect(await texteDe(phrase(page))).toBe(phraseVoulue);
  await expect(lignes(page)).toHaveCount(nombre);
  expect(await colonnes(page)).toEqual(colonnesDeLaVue);
  // après rechargement : la vue est toujours dans « Mes vues »
  await page.reload();
  await expect(lignes(page).first()).toBeVisible();
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Locations à contrôler', exact: true }).click();
  expect(await texteDe(phrase(page))).toBe(phraseVoulue);
  expect(await colonnes(page)).toEqual(colonnesDeLaVue);
});

test('P8.12 le nom d’une vue : vide, déjà celui d’une vue fournie ou d’une de mes vues = refusé avec un message, la fenêtre reste ouverte et rien n’est écrit', async ({ page }) => {
  await ouvrir(page, { preferences: { preferences: [{ genre: 'vue', type_liste: 'facture', cle: 'Mes urgences', contenu: { etat: { typeListe: 'facture', vue: 'toutes', filtresAjoutes: { fournisseurs: [], chantiers: [], statuts: [], numero: '', du: '', au: '', montantDe: '', montantA: '', decideeDu: '', decideeAu: '', controles: '', tests: '' }, recherche: '', tri: { critere: 'date', sens: 'desc' }, page: null, ligneOuverte: null }, colonnes: TOUTES, connues: CONNUES } }] } });
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-vue-perso .menu-pop-entree')).toHaveText(['Mes urgences']); // la vue lue dans la base est lisible (sinon elle serait grisée)
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  const erreur = fenetre(page).locator('[data-erreur="nom-vue"]');
  const enregistrer = fenetre(page).getByRole('button', { name: 'Enregistrer' });
  await enregistrer.click();
  await expect(erreur).toHaveText('Donne un nom à la vue.');
  await fenetre(page).getByLabel('Nom de la vue').fill('  factures en cours ');
  await enregistrer.click();
  await expect(erreur).toHaveText('Une vue fournie porte déjà ce nom : choisis un autre nom.');
  await fenetre(page).getByLabel('Nom de la vue').fill('mes urgences');
  await enregistrer.click();
  await expect(erreur).toHaveText('Tu as déjà une vue à ce nom : choisis un autre nom, ou retire d’abord l’ancienne.');
  await capturer(page, 'P8.12-nom-refuse');
  await expect(fenetre(page)).toBeVisible();
  expect((await appelsPreferences(page)).filter((a) => a.fonction !== 'lister_preferences_personnes')).toEqual([]);
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(titre(page)).toContainText('Factures en cours');
});

test('P8.13 retirer une de mes vues : corbeille, confirmation, la vue quitte « Mes vues » (retirée par la porte) et le titre redevient celui de la vue fournie', async ({ page }) => {
  await ouvrir(page);
  await enregistrerVue(page, 'Vue à retirer');
  await expect(titre(page)).toContainText('Vue à retirer');
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Retirer la vue : Vue à retirer' }).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Retirer cette vue ?' })).toBeVisible();
  await expect(fenetre(page)).toContainText('La vue « Vue à retirer » ne sera plus dans « Mes vues ». Les lignes de la liste ne changent pas.');
  await capturer(page, 'P8.13-retirer-vue');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(titre(page)).toContainText('Vue à retirer'); // annulé : rien ne change
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Retirer la vue : Vue à retirer' }).click();
  await fenetre(page).getByRole('button', { name: 'Retirer' }).click();
  await expect(titre(page)).toContainText('Factures en cours');
  await expect(lignes(page)).toHaveCount(8);
  expect((await appelsPreferences(page)).at(-1)).toEqual({ fonction: 'retirer_preference_personne', corps: { p_genre: 'vue', p_type_liste: 'facture', p_cle: 'Vue à retirer' } });
  expect(await lignesPreferences(page)).toEqual([]);
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies']); // l’article interne vide n'est plus montré
});

test('P8.14 cas d’erreur de la porte : lecture en panne = colonnes par défaut et ⓘ, la liste marche ; écriture en panne = message clair, le choix reste à l’écran ; vue non enregistrée = message dans la fenêtre', async ({ page }) => {
  await ouvrir(page, { preferences: { panne: 'tout' } });
  await expect(lignes(page)).toHaveCount(8); // la liste est là, entière
  expect(await colonnes(page)).toEqual(TOUTES);
  const info = page.locator('[data-role="colonnes-info"] [role="tooltip"]');
  await expect(info).toHaveText(BULLE_M8);
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies']);
  await page.keyboard.press('Escape');
  // écrire les colonnes pendant la panne : le choix s'applique, un message dit qu'il n'est pas gardé
  await boutonColonnes(page).click();
  await caseDe(page, 'BL').uncheck();
  await appliquer(page);
  await expect.poll(() => colonnes(page)).not.toContain('avbl');
  const toast = page.locator('.toast-erreur');
  await expect(toast).toContainText('Tes colonnes n’ont pas pu être enregistrées : elles restent ainsi sur cet écran, mais ne seront pas gardées. Réessaie plus tard.');
  await capturer(page, 'P8.14-ecriture-en-panne');
  await expect(lignes(page)).toHaveCount(8);
  expect((await appelsPreferences(page)).filter((a) => a.fonction !== 'lister_preferences_personnes')).toEqual([]); // jamais d'écriture sans lecture réussie
  // enregistrer une vue pendant la panne : le message est dans la fenêtre, qui reste ouverte ; la liste derrière n'a pas changé
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await fenetre(page).getByLabel('Nom de la vue').fill('Vue en panne');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page).locator('[data-erreur="nom-vue"]')).toHaveText('Tes vues n’ont pas pu être lues : la vue n’est pas enregistrée, pour ne pas en remplacer une autre. Vérifie ta connexion, puis réessaie.');
  await expect(fenetre(page)).toBeVisible();
  // la panne finie : le même clic réussit
  await page.evaluate(() => { window.__fauxPreferences.panne = null; });
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(titre(page)).toContainText('Vue en panne');
  expect((await lignesPreferences(page)).map((l) => l.cle)).toEqual(['Vue en panne']);
});

test('P8.15 cas vide et donnée manquante : sans préférence, les 9 colonnes, ni ⓘ ni « Mes vues » ; la liste n’attend pas la lecture ; une de mes vues qui cite un critère disparu est grisée avec son ⓘ', async ({ page }) => {
  const illisible = { genre: 'vue', type_liste: 'facture', cle: 'Vue d’avant', contenu: { etat: { typeListe: 'facture', vue: 'vue-disparue', filtresAjoutes: {}, recherche: '', tri: { critere: 'date', sens: 'desc' }, page: null, ligneOuverte: null }, colonnes: ['fournisseur', 'colonne-disparue', 'date'] } };
  const colonnesAvecDisparue = { genre: 'colonnes', type_liste: 'facture', cle: 'defaut', contenu: { colonnes: ['fournisseur', 'colonne-disparue', 'date', 'numero'], connues: CONNUES } };
  await ouvrir(page, { preferences: { preferences: [illisible, colonnesAvecDisparue, { genre: 'vue', type_liste: 'negociation', cle: 'Vue d’une autre liste', contenu: { etat: {} } }], lent: true } });
  // la lecture des préférences n'a pas répondu : la liste est déjà là, avec ses colonnes par défaut
  await expect(lignes(page)).toHaveCount(8);
  expect(await colonnes(page)).toEqual(TOUTES);
  await expect(page.locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveCount(0);
  await page.evaluate(() => window.__libererPreferences());
  // la préférence arrive : la colonne disparue est ignorée, l'ordre choisi est appliqué
  await expect.poll(() => colonnes(page)).toEqual(['fournisseur', 'date', 'numero']);
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies', 'Mes vues']);
  const grisee = menuVues(page).locator('.menu-vue-illisible');
  await expect(grisee).toHaveCount(1); // la vue d'une autre liste n'est pas montrée
  await expect(grisee.locator('button.menu-pop-entree')).toBeDisabled();
  await expect(grisee.locator('button.menu-pop-entree')).toHaveText('Vue d’avant');
  await expect(grisee.locator('[role="tooltip"]')).toHaveText('Cette vue ne peut pas s’afficher pour le moment.');
  await expect(grisee.getByRole('menuitem', { name: 'Retirer la vue : Vue d’avant' })).toBeVisible(); // elle peut quand même être retirée
  await capturer(page, 'P8.15-vue-grisee');
  await page.keyboard.press('Escape');
  await expect(titre(page)).toContainText('Factures en cours');
});

test('P8.16 interrupteur éteint : l’ancienne page des Factures ne change pas (ni bouton « Colonnes », ni « Enregistrer… », aucun appel aux préférences)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('.kanban')).toBeVisible();
  await expect(boutonColonnes(page)).toHaveCount(0);
  await expect(boutonVue(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Liste', exact: true }).click();
  await expect(page.locator('table.tableau-factures thead th[data-colonne]')).toHaveCount(8);
  await expect(boutonColonnes(page)).toHaveCount(0);
  await capturer(page, 'P8.16-ancienne-page');
  expect(await appelsPreferences(page)).toEqual([]);
});

// ── Correctifs de la relecture de la PR 950 (un test par correctif) ──
const ETAT_TOUTES = { typeListe: 'facture', vue: 'toutes', filtresAjoutes: { fournisseurs: [], chantiers: [], statuts: [], numero: '', du: '', au: '', montantDe: '', montantA: '', decideeDu: '', decideeAu: '', controles: '', tests: '' }, recherche: '', tri: { critere: 'date', sens: 'desc' }, page: null, ligneOuverte: null };
const VUE_EXISTANTE = { genre: 'vue', type_liste: 'facture', cle: 'Mes urgences', contenu: { etat: ETAT_TOUTES, colonnes: TOUTES, connues: TOUTES } };
const SANS_CHANTIER = TOUTES.filter((c) => c !== 'chantier');
const COLONNES_EXISTANTES = { genre: 'colonnes', type_liste: 'facture', cle: 'defaut', contenu: { colonnes: SANS_CHANTIER, connues: TOUTES } };
const ecritures = async (page) => (await appelsPreferences(page)).filter((a) => a.fonction !== 'lister_preferences_personnes');

test('P8.21 enregistrer une vue sans avoir pu lire « Mes vues » : rien n’est écrit ; la lecture revenue, « Mes vues » est relue d’abord et un nom déjà pris est refusé (la vue existante n’est pas remplacée)', async ({ page }) => {
  await ouvrir(page, { preferences: { preferences: [VUE_EXISTANTE], panne: 'lecture' } });
  await expect(page.locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveText(BULLE_M8);
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-pop-texte')).toHaveText(['Vues fournies']); // « Mes vues » n'a pas pu être lue
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  const erreur = fenetre(page).locator('[data-erreur="nom-vue"]');
  await fenetre(page).getByLabel('Nom de la vue').fill('Mes urgences');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(erreur).toHaveText('Tes vues n’ont pas pu être lues : la vue n’est pas enregistrée, pour ne pas en remplacer une autre. Vérifie ta connexion, puis réessaie.');
  expect(await ecritures(page)).toEqual([]);
  await capturer(page, 'P8.21-vues-non-lues');
  // la lecture revient : le même clic relit d'abord, et découvre que le nom est pris
  await page.evaluate(() => { window.__fauxPreferences.panne = null; });
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(erreur).toHaveText('Tu as déjà une vue à ce nom : choisis un autre nom, ou retire d’abord l’ancienne.');
  expect(await ecritures(page)).toEqual([]);
  expect((await lignesPreferences(page))[0].contenu.etat.vue).toBe('toutes'); // la vue existante est intacte
  await fenetre(page).getByLabel('Nom de la vue').fill('Autre vue');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(titre(page)).toContainText('Autre vue');
  await expect(page.locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveCount(0); // les préférences sont lues : le ⓘ est parti
  await boutonVue(page).click();
  await expect(menuVues(page).locator('.menu-vue-perso .menu-pop-entree')).toHaveText(['Mes urgences', 'Autre vue']);
});

test('P8.22 « Colonnes » après un échec de lecture : « Appliquer » ne retire ni ne remplace la préférence non lue ; la lecture revenue, on relit avant d’écrire', async ({ page }) => {
  await ouvrir(page, { preferences: { preferences: [COLONNES_EXISTANTES], panne: 'lecture' } });
  expect(await colonnes(page)).toEqual(TOUTES); // préférence non lue : colonnes par défaut et ⓘ
  await boutonColonnes(page).click();
  await appliquer(page); // les colonnes par défaut, telles quelles
  await expect(page.locator('.toast-erreur')).toContainText('Tes colonnes n’ont pas pu être enregistrées');
  expect(await ecritures(page)).toEqual([]); // surtout pas de « retirer »
  expect(await lignesPreferences(page)).toEqual([COLONNES_EXISTANTES]);
  await capturer(page, 'P8.22-pas-d-ecriture-sans-lecture');
  // la lecture revient : le choix de la personne est écrit après une relecture
  await page.evaluate(() => { window.__fauxPreferences.panne = null; });
  await boutonColonnes(page).click();
  await caseDe(page, 'BL').uncheck();
  await appliquer(page);
  const voulu = TOUTES.filter((c) => c !== 'avbl');
  await expect.poll(() => colonnes(page)).toEqual(voulu);
  await expect.poll(async () => (await lignesPreferences(page))[0].contenu.parVue?.['a-controler'].colonnes).toEqual(voulu);
  expect((await lignesPreferences(page))[0].contenu.colonnes).toEqual(SANS_CHANTIER); // l'ancien choix commun est conservé
  const appels = (await appelsPreferences(page)).map((a) => a.fonction);
  expect(appels.slice(-2)).toEqual(['lister_preferences_personnes', 'enregistrer_preference_personne']); // relu, puis écrit
  await expect(page.locator('[data-role="colonnes-info"] [role="tooltip"]')).toHaveCount(0);
});

test('P8.23 une lecture lente ne remplace pas un choix fait pendant qu’elle court : l’écriture attend la lecture, puis le choix de la personne gagne, à l’écran et dans la base', async ({ page }) => {
  await ouvrir(page, { preferences: { preferences: [COLONNES_EXISTANTES], lent: true } });
  expect(await colonnes(page)).toEqual(TOUTES); // la lecture n'a pas répondu
  await boutonColonnes(page).click();
  await caseDe(page, 'BL').uncheck();
  await appliquer(page);
  expect(await ecritures(page)).toEqual([]); // rien n'est écrit tant que la lecture court
  await page.evaluate(() => window.__libererPreferences());
  const voulu = TOUTES.filter((c) => c !== 'avbl');
  await expect.poll(() => colonnes(page)).toEqual(voulu); // pas l'ancienne préférence (sans « Chantier ») : le choix fait entre-temps
  await expect.poll(async () => (await lignesPreferences(page))[0].contenu.parVue?.['a-controler'].colonnes).toEqual(voulu);
  await capturer(page, 'P8.23-lecture-lente');
});

test('P8.24 la base refuse un contenu trop gros : le message dit « trop de filtres », pas « vérifie ta connexion » (vue neuve, et colonnes changées dans une de mes vues)', async ({ page }) => {
  await ouvrir(page, { preferences: { preferences: [VUE_EXISTANTE] } });
  await page.evaluate(() => { window.__fauxPreferences.panne = 'trop-gros'; });
  await boutonVue(page).click();
  await menuVues(page).locator('[data-action="enregistrer-vue"]').click();
  await fenetre(page).getByLabel('Nom de la vue').fill('Vue trop grosse');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page).locator('[data-erreur="nom-vue"]')).toHaveText('Cette vue a trop de filtres pour être enregistrée : retire des filtres, puis réessaie.');
  await capturer(page, 'P8.24-trop-gros');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  // les colonnes changées dans une de mes vues réenregistrent la vue : même message si la base refuse
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: 'Mes urgences', exact: true }).click();
  await expect(titre(page)).toContainText('Mes urgences');
  await boutonColonnes(page).click();
  await caseDe(page, 'BL').uncheck();
  await appliquer(page);
  await expect(page.locator('.toast-erreur')).toContainText('Cette vue a trop de filtres pour être enregistrée : retire des filtres, puis réessaie.');
  expect(await colonnes(page)).not.toContain('avbl'); // le choix reste à l'écran
  expect((await lignesPreferences(page))[0].contenu.colonnes).toEqual(TOUTES); // rien n'a été remplacé
});

test('CV6 deux écrans, deux vues : chacun relit avant d’écrire, les deux choix restent à la fin', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(async () => {
    const { creerPreferencesListe } = await import('/js/modules/achatscommun/preferences-listes-ecran.js');
    window.__lignes = [];
    const client = { appeler: async (fonction, a) => {
      if (fonction === 'lister_preferences_personnes') return JSON.parse(JSON.stringify(window.__lignes));
      window.__lignes = [{ genre: a.p_genre, type_liste: a.p_type_liste, cle: a.p_cle, contenu: a.p_contenu }];
      return true;
    } };
    const zone = document.createElement('div');
    zone.style.cssText = 'position:fixed;top:0;left:0;z-index:50;display:flex;gap:8px';
    for (const vue of ['une', 'deux']) {
      const p = creerPreferencesListe({ typeListe: 'facture', colonnes: [{ id: 'a', libelle: 'A' }, { id: 'b', libelle: 'B' }, { id: 'c', libelle: 'C' }], etatValide: () => true, lireEtat: () => ({}), client, vueFournie: () => ({ id: vue }) });
      p.bouton.dataset.essai = vue;
      zone.append(p.bouton);
      p.charger();
    }
    document.body.append(zone);
  });
  for (const [vue, colonne] of [['une', 'B'], ['deux', 'C']]) {
    await page.locator(`[data-essai="${vue}"]`).locator('xpath=descendant-or-self::*[@data-action="colonnes"]').click();
    await fenetre(page).locator(`li[data-colonne="${colonne.toLowerCase()}"] input`).uncheck();
    await appliquer(page);
  }
  await expect.poll(() => page.evaluate(() => Object.keys(window.__lignes[0]?.contenu.parVue ?? {}))).toEqual(['une', 'deux']);
});
