// La fenêtre « Ouvrir la négociation » (étape 3 des hausses, dessins MH3 validés le 22/12/2026) : un test par critère ON-…, sur l'écran Négociations, la carte de « Prix en hausse » et la fiche d'un
// article. Porte SIMULÉE (tests/_fausse-proposition.js) : la base de l'étape 3 n'est pas encore écrite. Données inventées, ordinateur seulement. Captures jamais commitées.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, jour, montrerEntree } from './outils.js';
import { jeu, neg, poserBase, ouvrirFiche, cadre, etatHausse, NOM_A } from './_faux-reseau-fiche-negociation.js';
import { poserBase as poserHausses } from './_faux-reseau-hausses-vues.js';
import { ligneNeg, discussionDe } from './_faux-reseau-negociations.js';
import { poserFausseProposition, ACHATS_ENDUIT, ACHATS_PANNEAU, ACHAT_ARRIVE } from '../_fausse-proposition.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatscommun-ouvrir-negociation/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const esp = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
const fenetre = (page) => page.locator('.dialogue-ouvrir-negociation');
const role = (page, r) => fenetre(page).locator(`[data-role="${r}"]`);
const caseDe = (page, c) => fenetre(page).locator(`[data-champ="${c}-reference"]`);
const ouvrirBtn = (page) => fenetre(page).getByRole('button', { name: 'Ouvrir la négociation' });
const texte = async (page, r) => esp(await role(page, r).innerText());
const actions = (page) => page.evaluate(() => window.__actions);
const propositions = (page) => page.evaluate(() => window.__propositions ?? []);
const capturer = (page, nom) => fenetre(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const taper = async (page, c, t) => { await caseDe(page, c).fill(t); await caseDe(page, c).press('Enter'); };

function jeuEnduit(x = {}) {
  return { ...jeu(), negociations: [], discussions: [], totaux: [], calculs: [], journal: [], aDecider: ['art-end'], nomsHausses: { 'art-end': 'Enduit de façade gris 25 kg' },
    haussesEtat: [etatHausse('art-end', { prix_premier: 96, prix_dernier: 104 })], articlesFournisseur: [{ id: 'art-end', fournisseur_id: 'f-a', designation: 'Enduit de façade gris 25 kg', reference: 'EF-2504', unite: 'u' }],
    cartes: [{ article_fournisseur_id: 'art-end', quantite_periode: 160 }], prixLignes: [{ date_prix: jour(-700) }], contacts: [], ...x };
}
const boutonNegocier = (page) => cadre(page).locator('[data-action="negocier-hausse"]').first();
async function ouvrirEcran(page, mode = {}, donnees = jeuEnduit()) {
  await page.setViewportSize({ width: 900, height: 1100 });
  await poserFausseProposition(page, mode);
  await poserBase(page, donnees);
  await ouvrirFiche(page, NOM_A);
  await boutonNegocier(page).click();
}

test('ON-2 et ON-6 une hausse repérée : tout est déjà rempli, un clic envoie la facture et la date affichées, sans le prix', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(caseDe(page, 'date')).toHaveValue('12/06/26');
  await expect(caseDe(page, 'prix')).toHaveValue('100,00');
  expect(await texte(page, 'ouvrir-article')).toBe(`Enduit de façade gris 25 kg (réf. EF-2504) · ${NOM_A}`);
  expect(await texte(page, 'reference-annonce')).toBe('Hausse vue sur la facture FA-2026-0811 du 12/06/26 : 100,00 € → 104,00 € l’unité.');
  expect(await texte(page, 'aide-prix')).toBe('Prix de l’achat du 05/05/26.');
  expect(await texte(page, 'avoir-demande')).toBe('Avoir demandé : 300,00 € HT');
  expect(await texte(page, 'enjeu-an')).toContain('Enjeu par an (estimation) : ≈ 640 €');
  expect(esp(await role(page, 'enjeu-an').locator('.bulle-info').textContent())).toMatch(/^Prix de référence : 100,00 € \/ unité \(achat du 05\/05\/26\)\. Aujourd’hui : 104,00 € \/ unité\. C’est 4,00 € de plus par unité\. Tu achètes 160 unités en 12 mois : 4,00 € × 160 = 640,00 € de plus par an\./);
  await expect(role(page, 'facture-proposee')).toBeHidden();
  await capturer(page, 'ON-2-hausse-reperee');
  expect(await actions(page)).toEqual([]);
  await ouvrirBtn(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Négociation ouverte.');
  expect(await actions(page)).toEqual([{ action: 'ouvrir_negociation', corps: { article_fournisseur_id: 'art-end', date_prix_dernier: jour(-20), prix_dernier: 104, facture_id: 'fac-3', date_reference: '2026-06-12' } }]);
  await expect(cadre(page).locator('[data-role="ligne-nouvelle-hausse"]')).toHaveCount(0); // l'écran est relu
});

test('ON-3 et ON-4 la date changée fait suivre la facture et le prix ; un prix tapé ne suit plus la date ; case vidée : le prix proposé revient', async ({ page }) => {
  await ouvrirEcran(page);
  await taper(page, 'date', '01/05/26');
  await expect(role(page, 'avoir-demande')).toContainText('780,00');
  await expect(caseDe(page, 'prix')).toHaveValue('96,00');
  expect(await texte(page, 'facture-proposee')).toBe('Facture proposée : FA-2026-0545 du 05/05/26 (100,00 € l’unité).');
  expect(await texte(page, 'aide-prix')).toBe('Prix de l’achat du 03/02/26.');
  expect(await texte(page, 'enjeu-an')).toContain('≈ 1 280 €');
  await expect(role(page, 'reference-annonce')).toBeHidden();
  expect((await propositions(page)).at(-1)).toEqual({ article_fournisseur_id: 'art-end', date_reference: '2026-05-01' });
  await capturer(page, 'ON-3-date-changee');
  await taper(page, 'date', '12/06/26');
  await expect(role(page, 'avoir-demande')).toContainText('300,00');
  await taper(page, 'prix', '98');
  await expect(role(page, 'avoir-demande')).toContainText('450,00');
  await expect(caseDe(page, 'prix')).toHaveValue('98,00');
  await expect(role(page, 'prix-tape')).toBeVisible();
  expect(await texte(page, 'aide-prix')).toBe('Vide la case pour revenir à 100,00 €.');
  expect(await texte(page, 'enjeu-an')).toContain('≈ 960 €');
  await capturer(page, 'ON-4-prix-tape');
  await taper(page, 'date', '01/05/26');
  await expect(role(page, 'avoir-demande')).toContainText('540,00'); // 45 × 2 + 75 × 6
  await expect(caseDe(page, 'prix')).toHaveValue('98,00');
  await taper(page, 'prix', '');
  await expect(role(page, 'avoir-demande')).toContainText('780,00');
  await expect(caseDe(page, 'prix')).toHaveValue('96,00');
  await expect(role(page, 'prix-tape')).toBeHidden();
});

test('ON-5 date tapée puis clic immédiat : rien n’est ouvert ; une réponse en retard n’écrase pas la nouvelle', async ({ page }) => {
  await ouvrirEcran(page);
  await expect(ouvrirBtn(page)).toBeEnabled();
  await page.evaluate(() => { window.__proposition.attente = true; });
  await caseDe(page, 'date').fill('01/05/26');
  await expect(ouvrirBtn(page)).toBeDisabled();
  const b = await ouvrirBtn(page).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); // un vrai clic de souris, sur le bouton éteint
  await expect(role(page, 'recherche')).toBeVisible();
  await taper(page, 'date', '12/06/26');
  await expect.poll(() => page.evaluate(() => window.__attentes?.length)).toBe(2);
  await page.evaluate(() => window.__attentes[1]());
  await expect(role(page, 'avoir-demande')).toContainText('300,00');
  await page.evaluate(() => window.__attentes[0]());
  await page.waitForTimeout(150);
  await expect(caseDe(page, 'date')).toHaveValue('12/06/26');
  await expect(role(page, 'avoir-demande')).toContainText('300,00');
  expect(await actions(page)).toEqual([]);
});

test('ON-7 aucune hausse : cases vides, bouton éteint ; puis la date et le prix tapés', async ({ page }) => {
  await ouvrirEcran(page, { achats: ACHATS_PANNEAU });
  expect(await texte(page, 'reference-annonce')).toBe('Aucune hausse repérée sur cet article. Indique la date et le prix de référence.');
  await expect(caseDe(page, 'date')).toHaveValue('');
  await expect(caseDe(page, 'prix')).toHaveValue('');
  await expect(role(page, 'reference-montants')).toBeHidden();
  await expect(ouvrirBtn(page)).toBeDisabled();
  await capturer(page, 'ON-7a-aucune-hausse');
  await taper(page, 'date', '05/05/26');
  await expect(caseDe(page, 'prix')).toHaveValue('100,00');
  await taper(page, 'prix', '95,00');
  await expect(role(page, 'avoir-demande')).toContainText('225,00');
  expect(await texte(page, 'enjeu-an')).toContain('≈ 300 €');
  expect(await texte(page, 'facture-proposee')).toContain('FA-2026-0552 du 05/05/26 (100,00 € l’unité)');
  await capturer(page, 'ON-7b-date-et-prix');
  await ouvrirBtn(page).click();
  await expect.poll(async () => (await actions(page))[0]?.corps).toMatchObject({ facture_id: 'pan-2', date_reference: '2026-05-05', prix_reference: 95, origine_prix: 'tape' });
});

test('ON-8 et ON-9 date refusée, aucun achat depuis, aucun achat avant : la phrase sous la bonne case, « – ⓘ », bouton éteint', async ({ page }) => {
  await ouvrirEcran(page);
  await taper(page, 'date', '31/02/26');
  expect(await texte(page, 'aide-date')).toBe('Date non reconnue : écris-la comme 12/06/26');
  await expect(caseDe(page, 'date')).toHaveValue('31/02/26');
  await expect(ouvrirBtn(page)).toBeDisabled();
  await expect(role(page, 'avoir-demande').locator('[data-role="donnee-manquante"]')).toBeVisible();
  await capturer(page, 'ON-8-date-illisible');
  await taper(page, 'date', '20/12/26');
  await expect(role(page, 'aide-date')).toHaveText('Aucun achat de cet article depuis le 20/12/26.');
  await expect(ouvrirBtn(page)).toBeDisabled();
  await capturer(page, 'ON-9a-aucun-achat-depuis');
  await taper(page, 'date', '01/01/2026');
  await expect(role(page, 'aide-prix')).toHaveText('Aucun achat avant le 01/01/26 : tape le prix de référence.');
  await expect(caseDe(page, 'date')).toHaveValue('01/01/26');
  await expect(caseDe(page, 'prix')).toHaveValue('');
  await expect(role(page, 'avoir-demande').locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(role(page, 'reference-montants')).not.toContainText('0 €');
  await expect(ouvrirBtn(page)).toBeDisabled();
  await capturer(page, 'ON-9b-aucun-achat-avant');
});

test('ON-10 un refus de la porte : la fenêtre reste avec la saisie ; « prix_change » : elle se ferme et l’écran est relu', async ({ page }) => {
  await ouvrirEcran(page);
  await taper(page, 'prix', '98');
  await expect(ouvrirBtn(page)).toBeEnabled();
  await page.evaluate(() => { window.__proposition.refusOuvrir = { code: 'carnet_non_refait', message: 'Rien n’a été enregistré. Réessaie dans un instant.' }; });
  await ouvrirBtn(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toHaveText('Rien n’a été enregistré. Réessaie dans un instant.');
  await expect(caseDe(page, 'prix')).toHaveValue('98,00');
  await capturer(page, 'ON-10-refus');
  const lectures = await page.evaluate(() => window.__lectures.v_negociations);
  await page.evaluate(() => { window.__proposition.refusOuvrir = { code: 'prix_change', message: 'Le prix a changé depuis l’affichage : relis-le.' }; });
  await ouvrirBtn(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast-erreur')).toContainText('Le prix a changé');
  await expect.poll(() => page.evaluate(() => window.__lectures.v_negociations)).toBeGreaterThan(lectures);
  await expect(boutonNegocier(page)).toBeEnabled();
});

test('ON-11 déjà ouverte : on le dit ; déjà terminée : la phrase dans la fenêtre, jamais une confirmation avant', async ({ page }) => {
  const finie = neg({ decision_id: 'd-vieux', article_fournisseur_id: 'art-end', designation: 'Enduit de façade gris 25 kg', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 100, saisi_le: `${jour(-60)}T09:00:00Z` });
  await ouvrirEcran(page, { dejaOuverte: true }, jeuEnduit({ negociations: [finie] }));
  expect(await texte(page, 'deja-terminee')).toBe('Une négociation est déjà terminée sur cet article : elle reste dans l’historique. Tu en crées une nouvelle.');
  await expect(page.locator('.voile-dialogue')).toHaveCount(1);
  await capturer(page, 'ON-11-deja-terminee');
  await ouvrirBtn(page).click();
  await expect(page.locator('.toast')).toContainText('Cet article est déjà dans les négociations.');
});

test('ON-12 base pas encore à jour (sans 156) : le geste d’avant, un seul appel, sans fenêtre', async ({ page }) => {
  await ouvrirEcran(page, { refus: { code: 'pas_installe', message: 'pas installé' } });
  await expect.poll(async () => (await actions(page)).map((a) => [a.action, a.corps.decision])).toEqual([['decider_hausse', 'a_negocier']]);
  await expect(fenetre(page)).toHaveCount(0);
});
test('ON-12b une proposition sans la clé facture_numero (sans la migration de l’étape 3) : le geste d’avant', async ({ page }) => {
  await ouvrirEcran(page, { sansCles: true });
  await expect.poll(async () => (await actions(page)).map((a) => [a.action, a.corps.decision])).toEqual([['decider_hausse', 'a_negocier']]);
  await expect(fenetre(page)).toHaveCount(0);
});

test('ON-14 double clic : un seul appel ; Entrée dans une case, Échap, la croix et « Annuler » n’enregistrent rien', async ({ page }) => {
  await ouvrirEcran(page);
  await caseDe(page, 'date').press('Enter');
  await caseDe(page, 'prix').press('Enter');
  await expect(fenetre(page)).toBeVisible();
  await caseDe(page, 'prix').press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
  await boutonNegocier(page).click();
  await fenetre(page).getByRole('button', { name: 'Fermer' }).click();
  await boutonNegocier(page).click();
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await actions(page)).toEqual([]);
  await boutonNegocier(page).click();
  await ouvrirBtn(page).dblclick();
  await expect(fenetre(page)).toHaveCount(0);
  expect((await actions(page)).length).toBe(1);
});

test('ON-15 la fenêtre parle dans l’unité de la facture (kg), pas dans celle de l’article interne', async ({ page }) => {
  await ouvrirEcran(page, { unite: 'KG' });
  expect(await texte(page, 'reference-annonce')).toContain('100,00 € → 104,00 € / kg.');
  expect(esp(await role(page, 'enjeu-an').locator('.bulle-info').textContent())).toContain('C’est 4,00 € de plus par kg. Tu achètes 160 kg en 12 mois : 4,00 € × 160 = 640,00 €');
});

test('ON-16 une facture qui vient d’arriver : 40,00 € et 680 € tout de suite ; aucun texte ne parle d’accepter ou de valider', async ({ page }) => {
  await ouvrirEcran(page, { achats: [...ACHATS_ENDUIT, ACHAT_ARRIVE] });
  expect(await texte(page, 'reference-annonce')).toBe('Hausse vue sur la facture FA-2026-1290 du 18/12/26 : 104,00 € → 108,00 € l’unité.');
  expect(await texte(page, 'avoir-demande')).toBe('Avoir demandé : 40,00 € HT');
  expect(await texte(page, 'enjeu-an')).toContain('≈ 680 €');
  expect(await fenetre(page).innerText()).not.toMatch(/accept|valid/i);
  await capturer(page, 'ON-16-facture-arrivee');
});

// ------------------------------------------------------------------ La fiche d'un article (la même zone de décision que la carte de « Prix en hausse »)
const tablesFiche = () => ({
  articles_fournisseur: [['art-rond', 'f-a', 'Rond HA 10 barre 6 m'], ['art-rond-negoce', 'f-n', 'Rond béton 10']].map(([id, f, designation]) => ({ id, fournisseur_id: f, reference: id.toUpperCase(), designation, unite: 'barre', created_at: `${jour(-300)}T00:00:00Z` })),
  fournisseurs: [{ id: 'f-a', nom: 'Aciers Fictifs' }, { id: 'f-n', nom: 'Négoce Inventé' }], articles_reference: [{ id: 'ref-rond', nom: 'Rond à béton 10 mm', unite_reference: 'kg', actif: true }],
  rapprochements_articles: ['art-rond', 'art-rond-negoce'].map((id) => ({ article_fournisseur_id: id, article_reference_id: 'ref-rond', coefficient: 0.62, valide_le: `${jour(-30)}T09:00:00Z`, valide_par: 'achats@exemple.test', suggere_par_ia: false })),
  lignes_facture: [], factures: [],
});
async function ouvrirFicheArticle(page, modes = {}, mode = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await poserFausseProposition(page, mode);
  await poserHausses(page, { tables: tablesFiche(), ...modes });
  await connecter(page);
  await montrerEntree(page, 'tableauachats/prix-en-hausse'); await page.locator('.menu a.menu-entree[data-chemin="tableauachats/prix-en-hausse"]').click();
  await page.locator('tr[data-groupe="ref:ref-rond"]').locator('td').nth(1).click();
  return page.locator('[data-role="onglet-article"] [data-role="decision-prix"] section[data-article="art-rond"]');
}

/** Depuis le 27/12/2026, ouvrir depuis la fiche mène chez le fournisseur (fenêtre « Contacter ») : on revient à la fiche. */
async function revenirALaFiche(page) {
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/achatsfournisseurs\/liste\/negociations/);
  await page.waitForTimeout(800); // l'écran du fournisseur a fini de lire (ce faux jeu n'a pas sa fiche : il revient à la liste)
  await page.goBack();
  await expect(page.locator('[data-role="onglet-article"] [data-role="decision-prix"]')).toBeVisible();
}

test('ON-1 fiche d’un article : « À négocier » ouvre la même fenêtre ; « Annuler » rend les boutons ; ouvrir passe par ouvrir_negociation', async ({ page }) => {
  const zone = await ouvrirFicheArticle(page);
  const bouton = zone.locator('[data-decision="a_negocier"]');
  await bouton.click();
  await expect(fenetre(page)).toBeVisible();
  expect(await texte(page, 'ouvrir-article')).toBe('Rond à béton HA10 (réf. RB10) · Aciers Fictifs');
  expect(await actions(page)).toEqual([]);
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(bouton).toBeEnabled();
  await expect(bouton).toHaveText('À négocier');
  await bouton.click();
  await ouvrirBtn(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Négociation ouverte.' })).toBeVisible();
  await revenirALaFiche(page); // la pastille de la fiche relue vient de la base : la fausse base de ce jeu ne change pas ses hausses
  const a = await actions(page);
  expect(a.map((x) => x.action)).toEqual(['ouvrir_negociation']);
  expect(a[0].corps).toMatchObject({ article_fournisseur_id: 'art-rond', facture_id: 'fac-3', date_reference: '2026-06-12' });
  expect(a[0].corps).not.toHaveProperty('decision');
});

test('ON-11b fiche d’un article : après une négociation terminée, prix inchangé, « À négocier » reste à côté du résultat et ouvre la fenêtre avec sa phrase', async ({ page }) => {
  const creation = ligneNeg({ article_fournisseur_id: 'art-rond', designation: 'Rond HA 10 barre 6 m', fournisseur_id: 'f-a', fournisseur: 'Aciers Fictifs', depuis: jour(0), jours_depuis: 0, etat: 'negociee', resultat: 'obtenu', prix_obtenu: 5 });
  const discussion = { ...discussionDe(creation), etat: 'accord', resultat: 'obtenu', prix_obtenu: 5 };
  const zone = await ouvrirFicheArticle(page, { creerNegociation: { negociation: creation, discussion } });
  await zone.locator('[data-decision="a_negocier"]').click();
  await ouvrirBtn(page).click(); // la fausse base rend aussitôt une négociation déjà terminée
  await revenirALaFiche(page);
  await expect(zone.locator('[data-role="hausse-pastille"][data-decision="resultat"]')).toBeVisible();
  const bouton = zone.locator('button[data-decision="a_negocier"]');
  await expect(bouton).toBeEnabled();
  await zone.screenshot({ path: `${DOSSIER}ON-11b-fiche-terminee.png`, animations: 'disabled' });
  await bouton.click();
  await expect(role(page, 'deja-terminee')).toBeVisible();
  await expect(page.locator('.voile-dialogue')).toHaveCount(1);
});
