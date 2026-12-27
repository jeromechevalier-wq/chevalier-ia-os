// Parcours « hausse → message » (27/12/2026), PR H2 : « Négocier » et « Ne pas négocier » sur la liste « Prix en hausse », puis l'arrivée sur « Contacter » chez le fournisseur.
// Les numéros sont ceux des critères de la spec (parcours-hausse-email, §10 ; « Accepter » s'appelle « Ne pas négocier » sur la liste). Données inventées, ordinateur seulement. Captures jamais commitées.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, jour, montrerEntree } from './outils.js';
import { poserBase, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';
import { ligneNeg, discussionDe, FOURNISSEURS_FICHES } from './_faux-reseau-negociations.js';
import { poserFausseProposition } from '../_fausse-proposition.js';

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats-decision-liste/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = async (page, nom) => { await page.waitForTimeout(300); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const MENU = 'tableauachats/prix-en-hausse';
const ROND = 'ref:ref-rond';
const liste = (page) => page.locator('.ta-liste-prix');
const ligne = (page, cle = ROND) => liste(page).locator(`tr[data-groupe="${cle}"]`);
const etat = (l) => l.locator('td[data-role="etat"]');
const boutons = (l) => etat(l).locator('[data-action="decider-hausse-ligne"]');
const actions = (page) => page.evaluate(() => window.__actions.map((a) => [a.action, a.corps.decision ?? null]));
const fenetre = (page) => page.locator('.dialogue-ouvrir-negociation');
const ouvrirNegociation = (page) => fenetre(page).getByRole('button', { name: 'Ouvrir la négociation' }).click();
const hash = (page) => page.evaluate(() => location.hash);
const compteur = (page) => page.locator(`.menu a.menu-entree[data-chemin="${MENU}"] [data-role="compteur-menu"]`);

/** La page à vues : ici un seul article de la ligne « Rond » (celui d'Aciers) est à décider ; celui du Négoce n'est plus à traiter. */
const hausses = () => modesDeLaPageAVues().hausses.map((l) => (l.article_fournisseur_id === 'art-rond-negoce' ? { ...l, a_traiter: false } : l));
const creation = () => {
  const negociation = ligneNeg({ article_fournisseur_id: 'art-rond', designation: 'Rond HA 10 barre 6 m', fournisseur_id: 'f-aciers', fournisseur: 'Aciers Essai SAS', depuis: jour(0), jours_depuis: 0 });
  return { negociation, discussion: { ...discussionDe(negociation), etat: 'a_negocier', contacte_le: null, contacte_par: null } };
};

/** Les tables lues par la fiche de l'article et par l'écran du fournisseur (mêmes formes que prix-en-hausse.spec.js). */
function tables() {
  const art = (id, f, designation) => ({ id, fournisseur_id: f, reference: id.toUpperCase(), designation, unite: 'barre', created_at: `${jour(-300)}T00:00:00Z` });
  const rap = (id) => ({ article_fournisseur_id: id, article_reference_id: 'ref-rond', coefficient: 0.62, valide_le: `${jour(-30)}T09:00:00Z`, valide_par: 'achats@exemple.test', suggere_par_ia: false });
  return {
    articles_fournisseur: [art('art-rond', 'f-aciers', 'Rond HA 10 barre 6 m'), art('art-rond-negoce', 'f-quinc', 'Rond béton 10')],
    fournisseurs: FOURNISSEURS_FICHES(),
    articles_reference: [{ id: 'ref-rond', nom: 'Rond à béton 10 mm', unite_reference: 'kg', actif: true }],
    rapprochements_articles: [rap('art-rond'), rap('art-rond-negoce')],
    lignes_facture: [], factures: [], etablissements_fournisseur: [],
  };
}

async function demarrer(page, { modes = {}, route, sansListe = Boolean(route) } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await poserFausseProposition(page);
  await poserBase(page, { hausses: hausses(), creerNegociation: creation(), tables: tables(), negociations: [], discussions: [], ...modes });
  await connecter(page, undefined, route ? { route } : undefined);
  if (!route) { await montrerEntree(page, MENU); await page.locator(`.menu a.menu-entree[data-chemin="${MENU}"]`).click(); }
  if (!sansListe) await expect(liste(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
/** La ligne « Rond » : un seul de ses articles (art-rond) est à décider dans le jeu de départ. */
const attendreBoutons = async (page) => { await expect(boutons(ligne(page))).toHaveText(['Négocier', 'Ne pas négocier']); };

test('H2-17 une ligne à décider montre « Négocier » et « Ne pas négocier » ; les autres gardent leur pastille ; aucun bouton jaune', async ({ page }) => {
  await demarrer(page);
  await attendreBoutons(page);
  await expect(etat(ligne(page)).locator('[data-role="etat-pastille"]')).toHaveCount(0);
  await expect(etat(ligne(page)).locator('.bouton-principal')).toHaveCount(0);
  await expect(liste(page).locator('[data-role="etat-pastille"][data-etat="a_traiter"] ~ [data-role="decision-ligne"]')).toHaveCount(0);
  await capturer(page, 'H2-17-liste');
});

test('H2-18 sous un filtre qui empêche de décider : la pastille « À décider », sa raison dans la bulle, aucun bouton', async ({ page }) => {
  await demarrer(page);
  await attendreBoutons(page);
  await liste(page).getByRole('button', { name: /^Chantier/ }).first().click();
  await capturer(page, 'H2-18-menu-chantier');
  await page.getByRole('checkbox').first().check(); // « Tout sélectionner » : la ligne reste, mais le filtre empêche de décider
  await page.getByRole('button', { name: 'Ajouter un filtre' }).click();
  await expect(liste(page).locator('[data-action="decider-hausse-ligne"]')).toHaveCount(0);
  await expect(etat(ligne(page)).locator('[data-role="etat-pastille"]')).toHaveAttribute('title', /Retire les filtres pour décider/);
  await capturer(page, 'H2-18-filtre');
});

test('H2-20, H2-21 et H2-22 « Négocier » ouvre la fenêtre sans ouvrir l’article ; ensuite « Contacter » chez le fournisseur, cet article seul coché ; recharger ne la rouvre pas', async ({ page }) => {
  await demarrer(page);
  await attendreBoutons(page);
  const avant = await hash(page);
  await boutons(ligne(page)).first().click();
  await expect(fenetre(page)).toBeVisible();
  expect(await hash(page)).toBe(avant);
  await ouvrirNegociation(page);
  await expect.poll(() => hash(page)).toBe('#/achatsfournisseurs/liste/negociations/f-aciers/en-cours');
  const contacter = page.locator('.nf-dialogue');
  await expect(contacter).toBeVisible();
  await expect(contacter.locator('[data-role="case-article"]')).toHaveCount(1);
  await expect(contacter.locator('[data-role="case-article"]:checked')).toHaveCount(1);
  expect((await actions(page)).map((a) => a[0])).toEqual(['ouvrir_negociation']);
  await capturer(page, 'H2-21-contacter-ouverte');
  await page.reload();
  await expect(page.locator('[data-role="ecran-negociation"]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.nf-dialogue')).toHaveCount(0);
});

test('H2-20b « Annuler » dans la fenêtre : rien n’est écrit, les boutons reviennent', async ({ page }) => {
  await demarrer(page);
  await attendreBoutons(page);
  await boutons(ligne(page)).first().click();
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(boutons(ligne(page)).first()).toBeEnabled();
  await expect(boutons(ligne(page)).nth(1)).toBeEnabled();
  expect(await actions(page)).toEqual([]);
});

test('H2-23 depuis la fiche d’un article : « À négocier » mène aussi à « Contacter » chez le fournisseur, cet article coché', async ({ page }) => {
  await demarrer(page);
  await ligne(page).locator('td').nth(1).click();
  const zone = page.locator('[data-role="onglet-article"] [data-role="decision-prix"] section[data-article="art-rond"]');
  await zone.locator('[data-decision="a_negocier"]').click();
  await ouvrirNegociation(page);
  await expect.poll(() => hash(page)).toBe('#/achatsfournisseurs/liste/negociations/f-aciers/en-cours');
  await expect(page.locator('.nf-dialogue [data-role="case-article"]:checked')).toHaveCount(1);
});

test('H2-27 « Voir la négociation → » mène chez ce fournisseur, la ligne en évidence, sans ouvrir « Contacter »', async ({ page }) => {
  const { negociation, discussion } = creation();
  const deja = hausses().map((l) => (l.article_fournisseur_id === 'art-rond' ? { ...l, a_traiter: false, decision_id: negociation.decision_id, decision: 'a_negocier', prix_decision: 3.72, date_prix_decision: jour(-20), decide_par: 'achats@exemple.test', decide_le: `${jour(-5)}T09:00:00Z` } : l));
  await demarrer(page, { route: 'achatsarticles/article/ref-rond', modes: { hausses: deja, negociations: [negociation], discussions: [{ ...discussion, etat: 'en_discussion', contacte_le: `${jour(-2)}T10:00:00Z`, contacte_par: 'gestion@exemple.fr' }] } });
  const zone = page.locator('[data-role="onglet-article"] [data-role="decision-prix"] section[data-article="art-rond"]');
  const lien = zone.locator('[data-role="voir-negociation"]');
  await expect(lien).toHaveAttribute('href', '#/achatsfournisseurs/liste/negociations/f-aciers/en-cours');
  await lien.click();
  await expect(page.locator('[data-role="ligne-en-cours"][data-evidence="1"]')).toHaveCount(1);
  await expect(page.locator('.nf-dialogue')).toHaveCount(0);
});

test('H2-19 et H2-28 deux articles à décider sur une ligne : la pastille, les boutons sur chaque sous-ligne ; un compte en lecture seule ne voit aucun bouton', async ({ page }) => {
  await demarrer(page, { modes: { hausses: modesDeLaPageAVues().hausses } });
  await expect(etat(ligne(page)).locator('[data-role="etat-pastille"]')).toHaveCount(1);
  await expect(etat(ligne(page)).locator('[data-action="decider-hausse-ligne"]')).toHaveCount(0);
  await ligne(page).locator('[data-deplier]').click();
  const sous = liste(page).locator('tr[data-parent="ref:ref-rond"]');
  await expect(sous.locator('[data-action="decider-hausse-ligne"]')).toHaveCount(4);
  await capturer(page, 'H2-19-sous-lignes');
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await ligne(page).locator('[data-deplier]').click(); // replier redessine la liste
  await ligne(page).locator('[data-deplier]').click();
  await expect(sous).toHaveCount(3);
  await expect(liste(page).locator('[data-action="decider-hausse-ligne"]')).toHaveCount(0);
});

test('LECT-1 fiche d’un article : un compte lecteur voit l’état de la hausse, aucun bouton « À négocier » ni « Accepter la hausse du prix »', async ({ page }) => {
  await demarrer(page);
  await ligne(page).locator('td').nth(1).click();
  const zone = page.locator('[data-role="onglet-article"] [data-role="decision-prix"] section[data-article="art-rond"]');
  await expect(zone.locator('[data-action="decider-hausse"]')).toHaveCount(2);
  await page.evaluate(async () => {
    (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' });
    for (const z of document.querySelectorAll('[data-role="hausse"]')) z._redessiner();
  });
  await expect(zone).toBeVisible(); // le fournisseur et ses liens restent
  await expect(zone.locator('[data-action="decider-hausse"], [data-action="hausse-changer"]')).toHaveCount(0);
  await capturer(page, 'LECT-1-fiche-lecteur');
});

test('H2-25 « Ne pas négocier » : un appel « acceptee », la case passe à « Hausse acceptée », le chiffre du menu est recompté, on reste sur la liste', async ({ page }) => {
  await demarrer(page);
  await attendreBoutons(page);
  const avant = Number((await compteur(page).innerText()).match(/\d+/)[0]);
  const adresse = await hash(page);
  await boutons(ligne(page)).nth(1).click();
  await expect(etat(ligne(page))).toContainText('Hausse acceptée');
  await expect(boutons(ligne(page))).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Nouveau prix accepté.');
  expect(await actions(page)).toEqual([['decider_hausse', 'acceptee']]);
  expect(await hash(page)).toBe(adresse);
  await expect.poll(async () => Number((await compteur(page).innerText()).match(/\d+/)[0])).toBeLessThan(avant);
});

test('H2-26 refus « le prix a changé » : la phrase de la base, les prix relus, les boutons reviennent ; un double clic n’envoie qu’un appel', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la porte refuse exprès' });
  await demarrer(page, { modes: { refusHausse: { code: 'prix_change', message: 'Le prix a changé depuis l’affichage : relis-le.' } } });
  await attendreBoutons(page);
  const lectures = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_hausses_etat')).length);
  const avant = await lectures();
  await boutons(ligne(page)).nth(1).dblclick();
  await expect(page.locator('.toast-erreur')).toContainText('Le prix a changé');
  await expect.poll(lectures).toBeGreaterThan(avant);
  await expect(boutons(ligne(page)).nth(1)).toBeEnabled();
  expect((await actions(page)).length).toBe(1);
});
