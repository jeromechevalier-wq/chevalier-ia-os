// Recherche globale H5, partie écran (décisions de Jérôme du 05/12/2026 : 7, 9, 11, 14 ; 8 et 12 sont verrouillées par tests/recherche-globale-logique.test.js : les trois adresses d'une
// « application de module » sont débranchées, et l'article/chantier seul demande la base des achats, absente des émulateurs).
// Un test par critère (le nom commence par le numéro). Captures rognées (données fictives) dans tests/e2e/captures/recherche-globale/.
// Cas vide : « zzzzzz » ; cas d'erreur : un module dont les données sont abîmées (point 14). Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { test, expect, connecter, ecrireDocument, creerPersonne, creerOrganisation, creerAffaire, JEROME } from './outils.js';

const CAPTURES = 'e2e/captures/recherche-globale';
const capture = (nom, cible) => cible.screenshot({ path: `${CAPTURES}/${nom}.png`, animations: 'disabled' });
const aller = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const liste = (page) => page.locator('ul.suggestions[aria-label="Suggestions : Rechercher"]');
const champ = (page) => page.locator('[data-role="recherche-globale"]');
const BARRE = '[data-role="barre-postes"]';

async function semer() {
  await creerOrganisation('o1', { nom: 'Point Q Matériaux', ville: 'Manosque' });
  for (let i = 1; i <= 5; i += 1) await creerPersonne(`p${i}`, { nom: `Point Q Contact ${i}`, organisationId: 'o1', emails: [{ valeur: `contact${i}@pointq.fr`, type: 'travail' }] });
  await creerAffaire('a1', { titre: 'Atelier pour Point Q', personneId: 'p1', organisationId: 'o1' });
}

test('7 le champ est visible sur toutes les pages (Achats et Veille compris), centré, avec « / » écrit dedans', async ({ page }) => {
  await connecter(page, JEROME);
  for (const hash of ['#/crm/accueil', '#/veille/contenus', '#/automatisations/historique', '#/reglages', '#/achatsfactures/liste']) {
    await aller(page, hash);
    await expect(champ(page), hash).toBeVisible();
    await expect(page.locator('[data-role="bouton-plus"]'), hash).toBeVisible();
  }
  await aller(page, '#/achatsfactures/liste');
  await expect(champ(page)).toHaveAttribute('placeholder', 'Rechercher (/)');
  const barre = await page.locator('.barre-outils').boundingBox();
  const boite = await page.locator('.recherche-globale').boundingBox();
  expect(boite.width).toBeLessThanOrEqual(561);
  expect(Math.abs((boite.x + boite.width / 2) - (barre.x + barre.width / 2))).toBeLessThan(2); // centré dans la barre
  const plus = await page.locator('[data-role="bouton-plus"]').boundingBox();
  expect(plus.x + plus.width).toBeLessThan(boite.x); // « + Nouveau » est en haut du menu, à gauche (23/12/2026)
  // La touche « / » place le curseur dans le champ, même sur une page d'Achats.
  await page.keyboard.press('/');
  await expect(champ(page)).toBeFocused();
  await capture('7-barre-sur-achats', page.locator('.barre-outils'));
});

test('9 trois résultats par groupe, puis « Voir tous les résultats pour … » en pied de liste', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  await champ(page).fill('point q');
  const groupes = await liste(page).locator('.suggestion-groupe').allTextContents();
  expect(groupes).toContain('Personnes');
  await expect(liste(page).locator('a.suggestion:not(.suggestion-pied)')).toHaveCount(3 + 1 + 1 + 0, { timeout: 5000 }); // 3 personnes (sur 5), 1 organisation, 1 affaire
  const pied = liste(page).locator('a.suggestion-pied');
  await expect(pied).toHaveText(/Voir tous les résultats pour « point q »/);
  await expect(pied).toHaveAttribute('href', /#\/recherche\/resultats\/point%20q$/);
  await expect(pied.locator('kbd')).toHaveText(['↑', '↓', 'Échap']);
  await capture('9-liste-3-par-groupe', liste(page));
  // Une saisie sans résultat n'a pas de pied.
  await champ(page).fill('zzzzzz');
  await expect(liste(page).locator('a.suggestion-pied')).toHaveCount(0);
});

test('15 les points d’un sigle ne comptent pas : « xyz » trouve « X.Y.Z. », « x.y.z » trouve « XYZ »', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'X.Y.Z. Négoce', ville: 'Manosque' });
  await creerOrganisation('o2', { nom: 'XYZ Toiture', ville: 'Manosque' });
  await creerPersonne('p1', { nom: 'Léa Fictive', organisationId: 'o1', emails: [{ valeur: 'lea@exemple.fr', type: 'travail' }] });
  await connecter(page, JEROME);
  const resultats = liste(page).locator('a.suggestion:not(.suggestion-pied)');
  for (const saisie of ['xyz', 'x.y.z', 'X.Y.Z.']) {
    await champ(page).fill('');
    await champ(page).fill(saisie);
    await expect(resultats.filter({ hasText: 'X.Y.Z. Négoce' }).filter({ hasText: 'Manosque' }), saisie).toHaveCount(1);
    await expect(resultats.filter({ hasText: 'XYZ Toiture' }), saisie).toHaveCount(1);
    await expect(resultats.filter({ hasText: 'Léa Fictive' }), saisie).toHaveCount(1); // par son organisation
  }
  await champ(page).fill('xyz');
  await expect(resultats).toHaveCount(3);
  await capture('15-sigle-avec-points', liste(page));
});

test('16 la même règle dans la recherche propre à chaque liste : Organisations et Personnes (par leur organisation)', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'X.Y.Z. Négoce', ville: 'Manosque' });
  await creerOrganisation('o2', { nom: 'XYZ Toiture', ville: 'Manosque' });
  await creerOrganisation('o3', { nom: 'Lot Neutre', ville: 'Manosque' });
  await creerPersonne('p1', { nom: 'Léa Fictive', organisationId: 'o1', emails: [{ valeur: 'lea@exemple.fr', type: 'travail' }] });
  await creerPersonne('p2', { nom: 'Hugo Inventé', organisationId: 'o3', emails: [{ valeur: 'hugo@exemple.fr', type: 'travail' }] });
  await connecter(page, JEROME);
  const vue = page.locator('#vue, main').first();
  const saisir = (texte) => vue.locator('input[type="search"]').first().fill(texte);
  await aller(page, '#/crm/organisations');
  await expect(vue.getByText('Lot Neutre').first()).toBeVisible();
  for (const saisie of ['xyz', 'x.y.z', 'X. Y. Z.']) {
    await saisir(saisie);
    await expect(vue.getByText('Lot Neutre'), saisie).toHaveCount(0);
    await expect(vue.getByText('X.Y.Z. Négoce').first(), saisie).toBeVisible();
    await expect(vue.getByText('XYZ Toiture').first(), saisie).toBeVisible();
  }
  await capture('16-liste-organisations', page);
  await aller(page, '#/crm/personnes');
  await expect(vue.getByText('Hugo Inventé').first()).toBeVisible();
  await saisir('xyz');
  await expect(vue.getByText('Hugo Inventé')).toHaveCount(0);
  await expect(vue.getByText('Léa Fictive').first()).toBeVisible();
  await capture('16-liste-personnes', page);
});

test('11 « Voir tous les résultats » ouvre la page Résultats dans un onglet de travail, types à gauche avec compteurs, types à 0 en bas', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  await champ(page).fill('point q');
  await liste(page).locator('a.suggestion-pied').click();
  await expect(page).toHaveURL(/#\/recherche\/resultats\/point%20q$/);
  const onglet = page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
  await expect(onglet).toContainText('Résultats : point q');
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1); // famille « Recherche » : cet onglet seul (l'accueil est une page, sans onglet, 06/12/2026)
  const p = page.locator('[data-role="page-resultats"]');
  await expect(p.locator('[data-role="titre-resultats"]')).toContainText('« point q » · 7 résultats'); // 5 personnes + 1 organisation + 1 affaire
  const types = await p.locator('[data-role="type-resultats"]').allTextContents();
  expect(types[0]).toMatch(/^Tout\s*7$/);
  expect(types.some((t) => /^Personnes\s*5$/.test(t))).toBe(true);
  // Les types à 0 (ou indisponibles) sont après ceux qui ont des résultats.
  const dernierAvecResultat = Math.max(...types.map((t, i) => (/\s[1-9]\d*$/.test(t) ? i : -1)));
  const premierSans = types.findIndex((t) => /\s0$/.test(t) || /–/.test(t));
  if (premierSans >= 0) expect(premierSans).toBeGreaterThan(dernierAvecResultat);
  await expect(p.locator('[data-role="groupe-resultats"][data-type="Personnes"] [data-role="resultat"]')).toHaveCount(5); // la page montre TOUT (la liste n'en montrait que 3)
  await capture('11-page-resultats', p);
  // Choisir un type limite la liste.
  await p.locator('[data-role="type-resultats"][data-type="Affaires"] button').click();
  await expect(p.locator('[data-role="groupe-resultats"]')).toHaveCount(1);
  // Un résultat (une page, ici une organisation) s'affiche sans onglet propre : l'onglet « Résultats » RESTE visible (famille « Recherche » sur une page hors famille), un clic y revient.
  await p.locator('[data-role="type-resultats"][data-type="tout"] button').click();
  await p.locator('[data-role="groupe-resultats"][data-type="Organisations"] [data-role="resultat"]').first().click();
  await expect(page).toHaveURL(/#\/crm\/organisations\/o1$/);
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
  await expect(page.locator(`${BARRE} [role="tab"][aria-selected="true"]`)).toHaveCount(0); // la page affichée n'est pas l'onglet
  await page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Résultats : point q' }).click();
  await expect(page.locator('[data-role="titre-resultats"]')).toContainText('7 résultats'); // on y revient sans refaire la recherche
});

test('14 un type qui échoue est dit avec « Réessayer » ; un type pas encore branché est dit en gris, avec un ⓘ, sans rouge', async ({ page }) => {
  await semer();
  // Une personne aux données abîmées : le module des personnes échoue, les autres répondent quand même.
  await ecrireDocument('crm_personnes/p9', { nom: 'Point Cassé', emails: 'pas-une-liste', telephones: 12, organisationId: 'fantome', archive: false, proprietaire: JEROME, creeLe: new Date(), modifieLe: new Date() });
  await connecter(page, JEROME);
  await champ(page).fill('point');
  const erreur = liste(page).locator('[data-role="statut-recherche"][data-etat="erreur"]');
  await expect(erreur).toContainText('n\'ont pas pu être cherchées');
  await expect(erreur.locator('[data-role="reessayer-recherche"]')).toBeVisible();
  const gris = liste(page).locator('[data-role="statut-recherche"][data-etat="indisponible"]');
  await expect(gris).toHaveCount(1); // une seule ligne pour les quatre modules Achats
  await expect(gris).toContainText('la base n\'est pas réglée'); // émulateurs : aucune base réglée (depuis le 11/12/2026 la porte rechercher_achats existe)
  await expect(gris.locator('[data-role="info"]')).toBeVisible();
  // Un clic sur le ⓘ ouvre sa bulle SANS fermer la liste (le champ perdait le focus et la liste se refermait).
  await gris.locator('[data-role="info"]').click();
  await expect(gris.locator('[data-role="bulle-info"]')).toBeVisible();
  await expect(liste(page)).toBeVisible();
  // La couleur n'est jamais seule : le texte dit l'état ; le gris n'est pas rouge (fond de l'état « erreur » différent).
  const fonds = await Promise.all([erreur, gris].map((l) => l.evaluate((n) => getComputedStyle(n).backgroundColor)));
  expect(fonds[0]).not.toBe(fonds[1]);
  await capture('14-erreur-et-indisponible', liste(page));
  // « Réessayer » relance la recherche (le même état revient : la donnée est toujours abîmée) sans casser la liste.
  await erreur.locator('[data-role="reessayer-recherche"]').click();
  await expect(erreur).toHaveCount(1);
  await expect(champ(page)).toHaveValue('point');
  // Même chose dans la page Résultats : « – ⓘ » à la place du compteur des types indisponibles, et « Réessayer ».
  await champ(page).evaluate((n) => n.blur()); // la liste d'en haut se ferme : la capture montre seulement la page
  await aller(page, '#/recherche/resultats/point');
  const p = page.locator('[data-role="page-resultats"]');
  await expect(p.locator('[data-role="statut-recherche"][data-etat="erreur"] [data-role="reessayer-recherche"]')).toBeVisible();
  await expect(p.locator('[data-role="type-resultats"][data-type="Factures"] [data-role="donnee-manquante"]')).toBeVisible();
  await capture('14-page-resultats-statuts', p);
});

test('cas vide : moins de 2 lettres ne cherche rien, la page Résultats le dit', async ({ page }) => {
  await connecter(page, JEROME);
  await champ(page).fill('p');
  await expect(liste(page)).toBeHidden();
  await aller(page, '#/recherche/resultats/p');
  await expect(page.locator('[data-role="moins-de-2-lettres"]')).toHaveText('Tape au moins 2 lettres.');
  await aller(page, '#/recherche/resultats/zzzzzz');
  await expect(page.locator('[data-role="aucun-resultat"]')).toContainText('Aucun résultat pour « zzzzzz ».');
  await capture('cas-vide-page-resultats', page.locator('[data-role="page-resultats"]'));
});

test('1 (relecture) la page Résultats rechargée (F5) attend les données au lieu de dire « 0 résultat », puis les montre', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  await aller(page, '#/recherche/resultats/point%20q');
  await page.reload();
  const p = page.locator('[data-role="page-resultats"]');
  await expect(p.locator('[data-role="titre-resultats"]')).toContainText('« point q » · 7 résultats', { timeout: 15000 });
  await expect(p.locator('[data-role="aucun-resultat"]')).toHaveCount(0);
  await capture('1-page-resultats-rechargee', p);
});

test('2 (relecture) un résultat choisi dans la liste s\'affiche (page sans onglet) : l\'onglet Résultats reste visible à côté', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  await champ(page).fill('point q');
  await liste(page).locator('a.suggestion-pied').click();
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1); // la famille « Recherche » : cet onglet seul
  await champ(page).fill('contact 1');
  await liste(page).locator('a.suggestion:not(.suggestion-pied)').first().click();
  await expect(page).not.toHaveURL(/recherche\/resultats/);
  await expect(page.locator(`${BARRE} [role="tab"]`).filter({ hasText: 'Résultats : point q' })).toHaveCount(1); // la fiche d'une personne (page hors famille) : l'onglet Résultats reste visible
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
  await capture('2-onglets-gardes', page.locator(BARRE));
});

// La réponse du serveur (recherche des achats) arrive après la frappe et redessine la liste (évènement « recherche:arrivee », js/os/recherche-logique.js) : elle ne doit rien défaire.
const reponseArrive = (page) => page.evaluate(() => window.dispatchEvent(new Event('recherche:arrivee')));
/** Tape « point q » puis descend de deux crans : rend l'adresse du résultat choisi (ni le premier). */
async function choisirLeDeuxieme(page) {
  await champ(page).fill('point q');
  const resultats = liste(page).locator('a.suggestion:not(.suggestion-pied)');
  await expect(resultats).toHaveCount(5, { timeout: 5000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(resultats.nth(1)).toHaveAttribute('aria-selected', 'true');
  return resultats.nth(1).getAttribute('href');
}

test('17 Entrée ouvre le résultat choisi aux flèches, pas le premier', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  const adresse = await choisirLeDeuxieme(page);
  await page.keyboard.press('Enter');
  await expect(champ(page)).toHaveValue('');
  expect(await page.evaluate(() => location.hash)).toBe(adresse);
});

test('18 une réponse arrivée après la frappe garde le résultat choisi aux flèches', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  const adresse = await choisirLeDeuxieme(page);
  await reponseArrive(page);
  await expect(liste(page).locator('a.suggestion[aria-selected="true"]')).toHaveAttribute('href', adresse);
});

test('19 une liste fermée avec Échap le reste quand une réponse arrive, et Entrée n’ouvre alors rien', async ({ page }) => {
  await semer();
  await connecter(page, JEROME);
  await champ(page).fill('point q');
  await expect(liste(page)).toBeVisible();
  const avant = await page.evaluate(() => location.hash);
  await page.keyboard.press('Escape');
  await expect(liste(page)).toBeHidden();
  await reponseArrive(page);
  await expect(champ(page)).toBeFocused();
  await expect(liste(page)).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(champ(page)).toHaveValue('point q');
  expect(await page.evaluate(() => location.hash)).toBe(avant);
  await page.keyboard.press('ArrowDown'); // on peut toujours la rouvrir
  await expect(liste(page)).toBeVisible();
});
