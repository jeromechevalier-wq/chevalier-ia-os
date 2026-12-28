// L'écran de négociation lit les carnets du coût des hausses (machine à calculer les hausses, étape 4, dessins MH4 validés le 22/12/2026). Un test par critère EN-x, une capture quand c'est visible.
// Réseau SIMULÉ, aucun appel réel ; données inventées, celles des dessins (enduit 200 €, panneau 300 €, total 500 €, enjeu 660 € + 600 € = 1 260 €).
// Captures : tests/e2e/captures/achatsfournisseurs-negociation-carnets/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour } from './outils.js';
import { neg, jeu, poserBase, ouvrirFiche, discussion, etatHausse, NOM_A, NOM_B, calc } from './_faux-reseau-fiche-negociation.js';
// 24/12/2026 (N2, liste à onglets) : « Contacter » et « Noter un appel » s’ouvrent dans une fenêtre, la fiche d’un article sur le côté. `cadre` cherche dans les trois.
const cadre = (page) => page.locator('[data-role="negociation-fiche"], .nf-dialogue, [data-role="volet-article"]');
import { poserFauxCarnets, ACHATS_ENDUIT_4, ACHATS_PANNEAU_4, ACHATS_MORTIER_4 } from './_faux-carnets.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-negociation-carnets/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const esp = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
const capturer = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const deuxThemes = async (page, nom) => {
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, `${nom}-clair`);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, `${nom}-sombre`);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
};

const ARTICLES = { enduit: ['Enduit de façade', 'EF-2504', 100, 104], panneau: ['Panneau isolant', 'PI-120', 100, 112], mortier: ['Mortier-colle', 'MC-25', 100, 95] };
/** Les négociations en cours `cles`, et les carnets qui vont avec. */
function jeuCarnets(cles = ['enduit', 'panneau'], plus = {}) {
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null };
  return {
    ...jeu(), totaux: [], journal: [], aDecider: [], articlesFournisseur: [], prixLignes: [{ date_prix: jour(-700) }],
    negociations: cles.map((k) => neg({ decision_id: `d-${k}`, article_fournisseur_id: k, designation: ARTICLES[k][0], reference_fournisseur: ARTICLES[k][1], unite_prix: 'u', depuis: jour(-1), jours_depuis: 1, prix_avant: ARTICLES[k][3], date_avant: '2026-11-14', ...sans })),
    calculs: cles.includes('enduit') ? [calc({ article_fournisseur_id: 'enduit', article_reference_id: 'g1', quantite_periode: 165, article_moins_cher_id: 'enduit-B', fournisseur_moins_cher: NOM_B, prix_dernier: 104, prix_moins_cher: 98, date_moins_cher: '2026-10-14', ecart_unitaire: 6, surcout_an: 990, prix_moyen: 101,
      article_moins_cher_moyen_id: 'enduit-B', fournisseur_moins_cher_moyen: NOM_B, prix_moyen_moins_cher: 99, ecart_unitaire_moyen: 2, surcout_an_moyen: 330, unite: 'u' })] : [],
    discussions: cles.map((k) => discussion({ decision_id: `d-${k}`, article_fournisseur_id: k, etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-1)}T09:00:00Z`, prix_decision: ARTICLES[k][3] })),
    haussesEtat: cles.map((k) => etatHausse(k, { prix_premier: ARTICLES[k][2], prix_dernier: ARTICLES[k][3], variation_pct: ARTICLES[k][3] - 100, a_traiter: false, decision: 'a_negocier' })),
    cartes: cles.map((k) => ({ article_fournisseur_id: k, quantite_periode: 100 })),
    contacts: [{ id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` }],
    ...plus,
  };
}
const carnets = (decisions = {}, plus = {}) => ({
  achats: { enduit: ACHATS_ENDUIT_4, panneau: ACHATS_PANNEAU_4, mortier: ACHATS_MORTIER_4 },
  decisions: { 'd-enduit': { article: 'enduit', date: '2026-06-12', facture_id: 'fc-e1' }, 'd-panneau': { article: 'panneau', date: '2026-11-14', facture_id: 'fc-e4' }, ...decisions },
  annuels: {}, chemins: { 'fc-e0': 'x/e0.pdf', 'fc-e1': 'x/e1.pdf', 'fc-e2': 'x/e2.pdf', 'fc-e3': 'x/e3.pdf', 'fc-e4': 'x/e4.pdf' }, ...plus,
});
const role = (page, nom) => cadre(page).locator(`[data-role="${nom}"]`);
/** 27/12/2026 : « Tous les contacts » et « Pour toi seulement » sont repliés à l'ouverture de la fenêtre. */
const deplier = async (page) => { const fermes = page.locator('.nf-dialogue details.nf-repli:not([open]) > summary'); for (let reste = await fermes.count(); reste > 0; reste -= 1) await fermes.first().click(); };
const contacter = async (page) => { await cadre(page).locator('[data-action="contacter-groupe"]').click(); await expect(role(page, 'texte-contact')).toBeVisible(); await deplier(page); };
const ouvrir = async (page, { donnees = jeuCarnets(), c = carnets(), mode = {}, modes = {}, message = true } = {}) => {
  await page.setViewportSize({ width: 1000, height: 1500 });
  await poserFauxCarnets(page, c, mode);
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(role(page, 'ecran-negociation')).toBeVisible();
  if (message) await contacter(page);
};
const texte = async (page) => esp(await role(page, 'texte-contact').inputValue());
const lire = async (l) => esp(await l.innerText()).replace(/\s+/g, ' ').trim();
const champ = (page, k, quoi) => cadre(page).locator(`input[data-champ="${quoi}-reference"][data-decision="d-${k}"]`);
const reglage = (page, k) => cadre(page).locator(`[data-role="reglage-reference"][data-decision="d-${k}"]`);
const ecrits = (page) => page.evaluate(() => window.__actions.map((a) => [a.action, a.corps]));
const manque = (l) => l.locator('[data-role="donnee-manquante"]');
const copier = (page) => cadre(page).locator('[data-action="copier-texte"]');

test('EN-1 deux articles : le message des dessins, un bloc numéroté par article, 200,00 €, 300,00 €, total 500,00 €, le détail du calcul sous la signature', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => texte(page)).toContain('Nous avons relevé une hausse sur ces 2 articles.');
  const t = await texte(page);
  expect(t).toContain('1. Enduit de façade (réf. EF-2504)');
  expect(t).toContain('2. Panneau isolant (réf. PI-120)');
  expect(t).toContain('Avoir demandé : 200,00 € HT');
  expect(t).toContain('Avoir demandé : 300,00 € HT');
  expect(t).toContain('Total de l’avoir demandé : 500,00 € HT');
  expect(t).toContain('Pouvons-nous revenir à ces prix de référence ?');
  expect(t).toContain('facture FA-2026-0488 du 05/05/26');
  expect(t).toContain('12/06/26 : 50 unités × 4,00 € = 200,00 €'); // la base range « u », le fournisseur lit « unités »
  expect(t.indexOf('*** Détail du calcul des avoirs ***')).toBeGreaterThan(t.indexOf('Cordialement,'));
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
  await expect(role(page, 'message-a-verifier')).toHaveCount(0);
  await deuxThemes(page, 'EN-1-message');
  // Décocher retire l'article du message.
  await cadre(page).locator('[data-role="articles-contactes"] li[data-decision="d-panneau"] [data-role="case-article"]').uncheck();
  await expect.poll(() => texte(page)).not.toContain('Panneau isolant');
  expect(await texte(page)).toContain('Avoir demandé : 200,00 € HT');
});

test('EN-5 le même total en haut, dans « Pour toi seulement » et dans le message ; le même montant sur la ligne de l’article et sous sa case', async ({ page }) => {
  await ouvrir(page);
  expect(await lire(role(page, 'chiffre-en-cours'))).toContain('500,00 €');
  expect(await lire(role(page, 'pour-toi-avoir'))).toContain('Avoir demandé : 500,00 €');
  expect(await texte(page)).toContain('Total de l’avoir demandé : 500,00 € HT');
  const ligne = cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"]');
  expect(await lire(ligne.locator('[data-role="avoir-article"]'))).toBe('200,00 €') // 24/12/2026 : dans le tableau, l'intitulé est la colonne;
  expect(await lire(cadre(page).locator('li[data-decision="d-enduit"] [data-role="detail-message-article"]'))).toBe('· Réf. EF-2504 · Avoir 200,00 €');
  await role(page, 'voir-calcul-avoir').locator('summary').click();
  await expect(role(page, 'ligne-avoir')).toHaveCount(5);
  expect(await lire(role(page, 'ligne-avoir').first())).toBe('12/06/26 · FA-2026-0811 : 50 unités × 4,00 € = 200,00 €');
  await expect(role(page, 'pour-toi-surcout')).toHaveCount(0);
  await capturer(page, 'EN-5-pour-toi');
});

test('EN-6 date changée : la facture est proposée, rien n’est écrit avant « Confirmer » ; « Annuler » remet l’ancienne date', async ({ page }) => {
  await ouvrir(page);
  await champ(page, 'enduit', 'date').fill('01/11/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(reglage(page, 'enduit').locator('[data-role="facture-proposee"]')).toBeVisible();
  expect(await lire(reglage(page, 'enduit').locator('[data-role="facture-proposee"]'))).toBe('Enduit de façade : facture proposée FA-2026-1190 du 14/11/26. Avoir demandé : 225,00 €.');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('95,00');
  await expect(copier(page)).toBeDisabled();
  await expect(copier(page)).toHaveAttribute('title', /Confirme ou annule/);
  expect(await ecrits(page)).toEqual([]);
  expect(await texte(page)).toContain('Total de l’avoir demandé : 500,00 € HT');
  await deuxThemes(page, 'EN-6-proposition');
  await cadre(page).locator('[data-action="annuler-reference"]').click();
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
  await expect(copier(page)).toBeEnabled();
  expect(await ecrits(page)).toEqual([]);
  // Puis pour de vrai : un seul appel, l'écran entier suit.
  await champ(page, 'enduit', 'date').fill('01/11/26');
  await champ(page, 'enduit', 'date').press('Enter');
  await cadre(page).locator('[data-action="confirmer-reference"]').click();
  await expect.poll(() => texte(page)).toContain('Total de l’avoir demandé : 525,00 € HT');
  expect(await ecrits(page)).toEqual([['regler_reference_negociation', { decision_id: 'd-enduit', facture_id: 'fc-e4', date_reference: '2026-11-01' }]]);
  await expect(champ(page, 'enduit', 'date')).toHaveValue('01/11/26');
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toHaveCount(0);
  expect(await lire(role(page, 'chiffre-en-cours'))).toContain('525,00 €');
  await expect(copier(page)).toBeEnabled();
});

test('EN-7 prix tapé : un seul appel en quittant la case, le mot « tapé », la date et la facture ne bougent pas ; ensuite le prix ne suit plus la date ; vidé, le prix de la facture revient', async ({ page }) => {
  await ouvrir(page);
  await expect(reglage(page, 'enduit').locator('[data-role="prix-tape"]')).toBeHidden();
  await champ(page, 'enduit', 'prix').fill('98');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(reglage(page, 'enduit').locator('[data-role="prix-tape"]')).toBeVisible();
  await expect.poll(() => texte(page)).toContain('Prix demandé : 98,00 € l’unité');
  expect(await texte(page)).toContain('Pouvons-nous passer, pour cet article, à 98,00 € l’unité ?');
  expect(await ecrits(page)).toEqual([['regler_reference_negociation', { decision_id: 'd-enduit', facture_id: 'fc-e1', date_reference: '2026-06-12', prix_reference: 98, origine_prix: 'tape' }]]);
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await capturer(page, 'EN-7-prix-tape');
  await champ(page, 'enduit', 'date').fill('01/11/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(reglage(page, 'enduit').locator('[data-role="facture-proposee"]')).toContainText('150,00'); // 25 × (104 − 98)
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('98,00');
  await cadre(page).locator('[data-action="annuler-reference"]').click();
  await champ(page, 'enduit', 'prix').fill('');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
  await expect.poll(() => texte(page)).toContain('Total de l’avoir demandé : 500,00 € HT');
  const appels = await ecrits(page);
  expect(appels).toHaveLength(2);
  expect(appels[1][1]).toEqual({ decision_id: 'd-enduit', facture_id: 'fc-e1', date_reference: '2026-06-12' });
  // Le même prix retapé : aucun appel.
  await champ(page, 'enduit', 'prix').fill('100');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
  expect(await ecrits(page)).toHaveLength(2);
});

test('EN-8 date illisible, aucun achat depuis la date, prix illisible, refus de la porte : la phrase est dite, rien n’est enregistré, la valeur d’avant revient', async ({ page }) => {
  await ouvrir(page);
  const erreur = reglage(page, 'enduit').locator('[data-role="reglage-erreur"]');
  await champ(page, 'enduit', 'date').fill('31/02/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(erreur).toHaveText('Date non reconnue : écris-la comme 12/06/26');
  await champ(page, 'enduit', 'date').fill('01/12/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(erreur).toHaveText('Aucun achat de cet article depuis le 01/12/26.');
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toHaveCount(0);
  await capturer(page, 'EN-8-aucun-achat');
  await cadre(page).locator('[data-action="annuler-reference"]').click();
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await expect(erreur).toBeHidden();
  await champ(page, 'enduit', 'prix').fill('abc');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(erreur).toContainText('Prix non reconnu');
  await expect(copier(page)).toBeDisabled();
  await cadre(page).locator('[data-action="annuler-reference"]').click();
  expect(await ecrits(page)).toEqual([]);
  await page.evaluate(() => { window.__modeCarnets.refus = { regler: { code: 'voie_refusee', message: 'Ce réglage est refusé pour l’essai.' } }; });
  await champ(page, 'enduit', 'prix').fill('97');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(erreur).toHaveText('Ce réglage est refusé pour l’essai.');
  await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
  expect(await texte(page)).toContain('Total de l’avoir demandé : 500,00 € HT');
  await expect(copier(page)).toBeEnabled();
});

test('EN-9 texte retouché à la main puis prix changé : le texte de la personne reste ; « Refaire le texte » le remet à jour', async ({ page }) => {
  await ouvrir(page);
  await role(page, 'texte-contact').fill('Mon texte à moi');
  await champ(page, 'enduit', 'prix').fill('98');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect.poll(() => lire(role(page, 'chiffre-en-cours'))).toContain('750,00 €'); // 450 + 300
  expect(await texte(page)).toBe('Mon texte à moi');
  await expect(role(page, 'texte-retouche')).toContainText('ni les dates et les prix de référence');
  await cadre(page).locator('[data-action="recalculer-texte"]').click();
  await expect.poll(() => texte(page)).toContain('750,00 € HT');
});

test('EN-10 une facture corrigée après la copie : « Montant changé depuis la copie du message du … : 500,00 € → 450,00 € », aussi après rechargement ; juste après la copie, rien', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const copie = { le: '2026-12-22T09:00:00Z' };
  const c = carnets({ 'd-enduit': { article: 'enduit', date: '2026-06-12', facture_id: 'fc-e1', copie: { ...copie, total: 250 } }, 'd-panneau': { article: 'panneau', date: '2026-11-14', facture_id: 'fc-e4', copie: { ...copie, total: 300 } } });
  await ouvrir(page, { c, message: false });
  const phrase = role(page, 'montant-change');
  await expect(phrase).toHaveCount(1);
  expect(await lire(phrase)).toBe('⚠ Montant changé depuis la copie du message du 22/12 : 550,00 € → 500,00 €');
  await capturer(page, 'EN-10-montant-change');
  await page.reload();
  await expect(phrase).toHaveCount(1);
  await contacter(page);
  await copier(page).click();
  await expect(role(page, 'copie-notee')).toBeVisible();
  await expect(phrase).toHaveCount(0); // la nouvelle copie dit le montant d'aujourd'hui
});

test('EN-11 la liste des factures : les achats du carnet et la facture du prix de référence, sans doublon ; cocher et décocher ne relit rien', async ({ page }) => {
  await ouvrir(page);
  const f = role(page, 'facture-citee');
  await expect(f).toHaveCount(6); // enduit : 1 + 4 ; panneau : 1 + 1, dont une facture commune
  expect((await f.evaluateAll((l) => l.map((x) => x.dataset.facture)))).toEqual(['fc-e0', 'fc-p0', 'fc-e1', 'fc-e2', 'fc-e3', 'fc-e4']);
  await expect(f.nth(0)).toContainText('FA-2026-0488 du 05/05/26');
  await expect(f.nth(0).locator('[data-action="telecharger-facture"]')).toBeEnabled();
  await expect(manque(f.nth(1))).toHaveCount(1); // pas de fichier rangé
  const avant = await page.evaluate(() => window.__lectures.factures);
  await cadre(page).locator('li[data-decision="d-enduit"] [data-role="case-article"]').uncheck();
  await expect(f).toHaveCount(2);
  expect(await page.evaluate(() => window.__lectures.factures)).toBe(avant);
});

test('EN-13 sans carnet, autre unité, panne : « – ⓘ » avec la bonne bulle, jamais 0 ; sans carnet, le message d’avant reste et la date se règle', async ({ page }) => {
  await ouvrir(page, { donnees: jeuCarnets(['enduit']), c: carnets({ 'd-enduit': { article: 'enduit', sans: true } }) });
  for (const r of ['chiffre-en-cours', 'pour-toi-avoir', 'avoir-article']) {
    await expect(manque(role(page, r)).first()).toContainText('Négociation ouverte avant le nouveau calcul : pas de carnet.');
    expect(await lire(role(page, r))).not.toMatch(/(^|\s)0(,00)? €/);
  }
  expect(await texte(page)).toContain('Bonjour,');
  expect(await texte(page)).toContain('Enduit de façade');
  await expect(role(page, 'message-a-verifier')).toContainText('Écris sa date de référence');
  await expect(champ(page, 'enduit', 'date')).toHaveValue('');
  await capturer(page, 'EN-13-sans-carnet');
  await champ(page, 'enduit', 'prix').fill('100');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(reglage(page, 'enduit').locator('[data-role="reglage-erreur"]')).toHaveText('Écris d’abord la date de référence.');
  await champ(page, 'enduit', 'date').fill('12/06/26');
  await champ(page, 'enduit', 'date').press('Enter');
  await cadre(page).locator('[data-action="confirmer-reference"]').click();
  await expect.poll(() => lire(role(page, 'chiffre-en-cours'))).toContain('200,00 €');
  expect(await texte(page)).toContain('Avoir demandé : 200,00 € HT');
});

test('EN-13b un achat dans une autre unité : le montant reste, un ⓘ dit l’achat non compté', async ({ page }) => {
  const c = carnets();
  c.achats.enduit = ACHATS_ENDUIT_4.map((a) => (a.facture_id === 'fc-e3' ? { ...a, unite: 'kg' } : a));
  await ouvrir(page, { donnees: jeuCarnets(['enduit']), c });
  expect(await lire(role(page, 'avoir-article'))).toContain('300,00 €');
  await expect(role(page, 'avoir-article').locator('.bulle-info')).toHaveText('1 achat non compté : facturé en kg au lieu d’unité le 04/09/26.');
  await expect(role(page, 'facture-citee')).toHaveCount(4);
});

test('EN-13c lecture en panne : « – ⓘ », « Réessayer », le reste de l’écran marche, les cases sont éteintes', async ({ page }) => {
  await ouvrir(page, { mode: { panneDe: 'carnets_hausses_lignes' } });
  await expect(role(page, 'carnets-panne')).toContainText('n\'a pas pu être lu');
  await expect(manque(role(page, 'chiffre-en-cours')).first()).toContainText('n\'a pas pu être lu');
  await expect(champ(page, 'enduit', 'date')).toBeDisabled();
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-action="noter-appel"]').click(); // 24/12/2026 : la note est dans sa fenêtre
  await expect(role(page, 'note-appel')).toBeVisible();
  await page.keyboard.press('Escape');
  await capturer(page, 'EN-13c-panne');
  await page.evaluate(() => { window.__modeCarnets.panneDe = null; });
  await cadre(page).locator('[data-action="reessayer-carnets"]').click();
  await expect.poll(() => lire(role(page, 'chiffre-en-cours'))).toContain('500,00 €');
  await expect(role(page, 'carnets-panne')).toHaveCount(0);
  await contacter(page);
  await expect(champ(page, 'enduit', 'date')).toBeEnabled();
});

test('EN-14 un avoir négatif (−60 €) : « Pas d’avoir demandé », le total des autres reste 500,00 €', async ({ page }) => {
  await ouvrir(page, { donnees: jeuCarnets(['enduit', 'panneau', 'mortier']), c: carnets({ 'd-mortier': { article: 'mortier', date: '2026-06-15', facture_id: 'fc-m1' } }) });
  expect(await lire(cadre(page).locator('[data-role="avoir-article"][data-decision="d-mortier"]'))).toBe('Pas d’avoir demandé');
  expect(await lire(role(page, 'chiffre-en-cours'))).toContain('500,00 €');
  expect(await lire(role(page, 'pour-toi-avoir'))).toContain('500,00 €');
  const t = await texte(page);
  expect(t).toContain('2. Mortier-colle');
  expect(t).toContain('Pas d’avoir demandé');
  expect(t).toContain('Total de l’avoir demandé : 500,00 € HT');
  expect(t).toContain('Nous avons relevé une hausse sur');
  await capturer(page, 'EN-14-avoir-negatif');
});

test('EN-17 en haut : 500,00 € et ≈ 1 260 € ; sur la ligne : 200,00 € et ≈ 660 € ; (24/12/2026) des onglets à la place des étapes, le détail dans la fiche de l’article', async ({ page }) => {
  await ouvrir(page, { message: false });
  const g = await lire(role(page, 'chiffre-en-cours'));
  expect(g).toMatch(/En négociation : avoir demandé ?:? 500,00 €/);
  expect(g).toContain('Enjeu par an (estimation) : ≈ 1 260 €');
  expect(g).toContain('2 articles');
  const ligne = cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"]');
  expect(await lire(ligne.locator('[data-role="enjeu-article"]'))).toContain('≈ 660 €');
  await expect(ligne.locator('[data-role="enjeu-article"] .bulle-info')).toContainText(/Prix de référence : 100,00\s€ \/ unité \(facture FA-2026-0488 du 05\/05\/26\)[^]*4,00\s€ × 165 = 660,00\s€ de plus par an/);
  await expect(role(page, 'etapes')).toHaveCount(0);
  await deuxThemes(page, 'EN-17-haut');
  await ligne.locator('[data-action="ouvrir-fiche-article"]').click();
  const volet = page.locator('[data-role="volet-article"]');
  await expect(volet.locator('[data-role="volet-detail"]')).toContainText('Facture n° FA-2026-0811 · Ouvrir la facture'); // la facture du carnet
  await expect(volet.locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /fc-e1$/);
  await capturer(page, 'EN-17-bulle');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-onglet="a-decider"]').first().click();
  await expect(role(page, 'aucune-hausse')).toBeVisible();
});

test('EN-17b « À décider » : la case de droite additionne les carnets de l’année, la colonne « Enjeu par an (estimation) » vient de la base et range le tableau', async ({ page }) => {
  const h = [['h1', 'Brique rouge', 100, 102, 'palette'], ['h2', 'Mortier colle', 100, 102, 'sac'], ['h3', 'Vis inox', 100, 102, 'u']];
  const donnees = jeuCarnets(['enduit'], { aDecider: h.map((x) => x[0]), nomsHausses: Object.fromEntries(h), articlesFournisseur: h.map(([id, designation, , , unite]) => ({ id, fournisseur_id: 'f-a', designation, unite })) });
  donnees.haussesEtat.push(...h.map(([id, , a, b]) => etatHausse(id, { prix_premier: a, prix_dernier: b })));
  donnees.cartes.push(...h.map(([id]) => ({ article_fournisseur_id: id, quantite_periode: 10 })));
  await ouvrir(page, { donnees, c: carnets({}, { annuels: { h1: { total: 120, enjeu: 300, quantite: 150, unite: 'palette' }, h2: { total: 80.5, enjeu: 700, quantite: 350, unite: 'sac' } } }), message: false });
  await cadre(page).locator('[data-onglet="a-decider"]').first().click();
  const d = await lire(role(page, 'chiffre-a-decider'));
  expect(d).toContain('200,50 € · 1 sans calcul');
  expect(d).toContain('≈ 1 000 €');
  await expect(cadre(page).locator('[data-onglet="a-decider"]').first()).toContainText('(3)'); // 24/12/2026 : le nombre est dans l'onglet
  await expect(cadre(page).locator('[data-role="tableau-a-decider"] th.nf-col-perdu')).toHaveText('Enjeu par an (estimation)');
  const lignes = role(page, 'ligne-nouvelle-hausse');
  expect(await lignes.locator('.nf-nom').allInnerTexts()).toEqual(['Mortier colle', 'Brique rouge', 'Vis inox']);
  await expect(manque(lignes.nth(2).locator('.nf-col-perdu'))).toContainText('il n’y a rien à comparer');
  // 170 : le calcul est écrit sous le montant, et un clic le raconte avec la facture d'avant (sur place, sans ⓘ de plus).
  expect(await lire(lignes.nth(1).locator('[data-role="calcul-enjeu"] summary'))).toBe('2,00 € de plus × 150 palettes');
  const bulle = lignes.nth(1).locator('[data-role="calcul-enjeu"]');
  await expect(bulle.locator('p').first()).toBeHidden();
  await expect(bulle).toContainText(/Avant la hausse : 100,00\s€ \/ palette \(facture FA-2025-0412 du 03\/11\/25\)\.[^]*Aujourd’hui : 102,00\s€ \/ palette[^]*2,00\s€ × 150 = 300,00\s€ de plus par an/);
  await expect(role(page, 'tableau-a-decider')).not.toContainText(/dernier prix|prix moyen|1er janvier/i);
  await capturer(page, 'EN-17b-a-decider');
  await bulle.locator('summary').click();
  await expect(bulle.locator('p')).toHaveCount(5);
  await expect(bulle.locator('p').last()).toBeVisible();
  await deuxThemes(page, '170-explication');
});

test('EN-18 l’enjeu n’est jamais dans le message copié ; « Copier pour moi » : ni prix moyen ni surcoût ; quantité inconnue : « – ⓘ »', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, { c: carnets({ 'd-panneau': { article: 'panneau', date: '2026-11-14', facture_id: 'fc-e4', quantiteInconnue: true } }) });
  await cadre(page).locator('[data-action="copier-pour-moi"]').click();
  await expect.poll(async () => esp(await page.evaluate(() => navigator.clipboard.readText()))).toContain('Fiche interne');
  const moi = esp(await page.evaluate(() => navigator.clipboard.readText()));
  expect(moi).toContain('Avoir demandé : 200,00 €');
  expect(moi).toContain('Enjeu par an (estimation) : ≈ 660 €');
  expect(moi).toMatch(/Enjeu par an \(estimation\) : Pas assez de données/);
  expect(moi).not.toMatch(/prix moyen|surcoût|Quantité sur un an/i);
  await expect(manque(cadre(page).locator('[data-role="enjeu-article"][data-decision="d-panneau"]'))).toHaveCount(1);
  expect(await lire(role(page, 'chiffre-en-cours'))).toContain('≈ 660 € · 1 sans calcul');
  await copier(page).click();
  await expect(role(page, 'copie-notee')).toBeVisible();
  const envoye = esp(await page.evaluate(() => navigator.clipboard.readText()));
  expect(envoye).toContain('Total de l’avoir demandé : 500,00 € HT');
  expect(envoye).not.toMatch(/enjeu|par an|660/i);
});

test('EN-20 « Moins cher ailleurs » avec sa date dans « Pour toi seulement », absent de la bulle et du message', async ({ page }) => {
  await ouvrir(page);
  expect(await lire(cadre(page).locator('[data-role="pour-toi-moins-cher"][data-decision="d-enduit"]'))).toBe(`Enduit de façade : moins cher ailleurs : 98,00 € chez ${NOM_B}, le 14/10/26`);
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"] [data-action="ouvrir-fiche-article"]').click();
  const bulle = page.locator('[data-role="volet-detail"]');
  await expect(bulle).not.toContainText(/oins cher|98,00/);
  await page.keyboard.press('Escape');
  await contacter(page);
  expect(await texte(page)).not.toMatch(/oins cher|98,00/);
  expect(await texte(page)).not.toContain(NOM_B);
});

test('EN-21 ce qui est à vérifier est écrit au-dessus de « Copier », qui reste possible : montant inconnu, détail incomplet', async ({ page }) => {
  await ouvrir(page, { c: carnets({ 'd-enduit': { article: 'enduit', date: '2026-06-12', facture_id: 'fc-e1', fausser: 5 }, 'd-panneau': { article: 'panneau', sans: true } }) });
  const v = role(page, 'message-a-verifier');
  await expect(v.locator('[data-decision="d-enduit"]')).toContainText('Enduit de façade : détail incomplet');
  await expect(v.locator('[data-decision="d-panneau"]')).toContainText('Panneau isolant : montant inconnu');
  const [a, b] = [await v.boundingBox(), await copier(page).boundingBox()];
  expect(a.y).toBeLessThan(b.y);
  await expect(copier(page)).toBeEnabled();
  const t = await texte(page);
  expect(t).toContain('Panneau isolant');
  expect(t).not.toContain('Total de l’avoir demandé');
  await capturer(page, 'EN-21-a-verifier');
});

test('EN-22 base sans la migration 137 : l’écran s’ouvre, « – ⓘ », le message d’avant, les cases éteintes, aucun appel', async ({ page }) => {
  await ouvrir(page, { mode: { lecture: 'absente' } });
  await expect(manque(role(page, 'chiffre-en-cours')).first()).toContainText('n\'est pas encore installé');
  await expect(role(page, 'carnets-panne')).toHaveCount(0);
  expect(await texte(page)).toContain('Enduit de façade');
  for (const q of ['date', 'prix']) await expect(champ(page, 'enduit', q)).toBeDisabled();
  expect(await page.evaluate(() => window.__propositions ?? [])).toEqual([]);
  await expect(copier(page)).toBeEnabled();
  await capturer(page, 'EN-22-sans-137');
});

test('EN-22b base sans la porte du réglage (156) : les montants sont là, les cases s’éteignent toutes seules ; base sans 162 : seul l’enjeu manque', async ({ page }) => {
  await ouvrir(page, { mode: { sans156: true, sans162: true } });
  await expect(champ(page, 'enduit', 'date')).toBeDisabled();
  await expect(champ(page, 'panneau', 'prix')).toBeDisabled();
  await expect(manque(reglage(page, 'enduit'))).toContainText('Pas disponible pour l’instant.');
  expect(await lire(role(page, 'chiffre-en-cours'))).toContain('500,00 €');
  await expect(manque(role(page, 'chiffre-en-cours').locator('[data-role="chiffre-enjeu"]'))).toContainText('pas encore installé');
  expect(await ecrits(page)).toEqual([]);
});

test('EN-6b une date en attente survit à un redessin de l’écran, et une réponse en retard après « Annuler » est ignorée', async ({ page }) => {
  await ouvrir(page);
  await champ(page, 'enduit', 'date').fill('01/11/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toBeEnabled();
  await cadre(page).locator('li[data-decision="d-panneau"] [data-role="case-article"]').uncheck(); // redessine tout
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toBeEnabled();
  await expect(champ(page, 'enduit', 'date')).toHaveValue('01/11/26');
  await cadre(page).locator('[data-action="annuler-reference"]').click();
  await page.evaluate(() => { window.__modeCarnets.attente = true; window.__attentes = []; });
  await champ(page, 'enduit', 'date').fill('01/09/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(reglage(page, 'enduit').locator('[data-role="recherche"]')).toBeVisible();
  await cadre(page).locator('[data-action="annuler-reference"]').click({ timeout: 2000 });
  await page.evaluate(() => window.__attentes.forEach((f) => f()));
  await page.waitForTimeout(200);
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toHaveCount(0);
  expect(await ecrits(page)).toEqual([]);
});

test('EN-16 compte lecteur : les cases sont visibles mais éteintes, aucun appel à la base ; « Pour toi seulement » reste lisible', async ({ page }) => {
  await ouvrir(page, { message: false });
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await contacter(page);
  for (const k of ['enduit', 'panneau']) for (const q of ['date', 'prix']) await expect(champ(page, k, q)).toBeDisabled();
  await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
  await expect(manque(reglage(page, 'enduit'))).toContainText('Lecture seule');
  expect(await page.evaluate(() => window.__propositions ?? [])).toEqual([]);
  expect(await ecrits(page)).toEqual([]);
  expect(await lire(role(page, 'pour-toi-avoir'))).toContain('500,00 €');
  await capturer(page, 'EN-16-lecteur');
});

test('EN-7b « Annuler » juste après la saisie d’un prix, sans quitter la case avant : le clic est pris, rien n’est enregistré', async ({ page }) => {
  await ouvrir(page);
  const annuler = cadre(page).locator('[data-action="annuler-reference"]');
  const revenu = async () => {
    await expect(champ(page, 'enduit', 'date')).toHaveValue('12/06/26');
    await expect(champ(page, 'enduit', 'prix')).toHaveValue('100,00');
    await expect(annuler).toHaveCount(0);
    expect(await ecrits(page)).toEqual([]);
  };
  // Une date en attente, puis un prix tapé et « Annuler » tout de suite.
  await champ(page, 'enduit', 'date').fill('01/11/26');
  await champ(page, 'enduit', 'date').press('Tab');
  await expect(cadre(page).locator('[data-action="confirmer-reference"]')).toBeEnabled();
  await champ(page, 'enduit', 'prix').fill('98');
  await annuler.click();
  await revenu();
  // Après un prix refusé : le prix corrigé puis « Annuler » n'enregistre pas.
  await champ(page, 'enduit', 'prix').fill('abc');
  await champ(page, 'enduit', 'prix').press('Tab');
  await expect(annuler).toBeVisible();
  await champ(page, 'enduit', 'prix').fill('98');
  await annuler.click();
  await revenu();
  // La case quittée ensuite ne fait rien partir.
  await champ(page, 'enduit', 'prix').press('Tab');
  await revenu();
});
