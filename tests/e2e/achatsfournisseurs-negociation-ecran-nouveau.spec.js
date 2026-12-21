// L'écran de négociation d'un fournisseur (NG3, 18/12/2026, dessins validés du 17/12 : pages 3 à 5). Un test et une capture par critère NG-3 à NG-16 du brief.
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseur, articles et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Dates calculées depuis le jour de Paris d'aujourd'hui (jamais en dur). Captures : tests/e2e/captures/achatsfournisseurs-negociation-ecran/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour } from './outils.js';
import { neg, jeu, poserBase, ouvrirFiche, ouvrirFicheSeule, cadre, discussion, etatHausse, NOM_A } from './_faux-reseau-fiche-negociation.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-negociation-ecran/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const esp = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
const capturer = async (page, nom) => { await page.waitForTimeout(400); await cadre(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

// 5 grosses hausses (600, 400, 300, 200, 100 € par an) et 6 petites (45, 40, 40, 35, 30, 30 = 220) : de quoi vérifier tri, repli et « Accepter les 6 ».
const GROSSES = [['Béton prêt à l’emploi', 100, 110, 60], ['Parpaing plein 20', 50, 54, 100], ['Sable fin 0/4', 30, 33, 100], ['Gravier 6/10', 20, 21, 200], ['Cheville 8 mm', 10, 10.5, 200]];
const PETITES = [['Vis 4x40', 10, 10.5, 90], ['Joint silicone', 10, 10.4, 100], ['Colle carrelage', 10, 10.2, 200], ['Équerre 40', 10, 10.35, 100], ['Rondelle M8', 10, 10.3, 100], ['Manchon PVC', 10, 10.15, 200]];
function jeuNG(x = {}) {
  const base = jeu();
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null };
  const hausses = [...GROSSES, ...PETITES].map(([nom, avant, apres, q], i) => ({ id: `art-h${i}`, nom, avant, apres, q }));
  const haussesEtat = [etatHausse('art-cim', { prix_premier: 100, prix_dernier: 112, a_traiter: false, decision: 'a_negocier' }),
    ...hausses.map((h) => etatHausse(h.id, { prix_premier: h.avant, prix_dernier: h.apres }))];
  return {
    ...base,
    negociations: [neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment 35 kg', unite_prix: 'sac', depuis: jour(-9), jours_depuis: 9, prix_avant: 112, date_avant: jour(-9), prix_moyen_avant: 104, quantite_periode: 110, quantite_an: 110, ...sans })],
    totaux: [], calculs: [],
    journal: [
      { id: 'jc-1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact', ecrit_le: `${jour(-5)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false },
      { id: 'jn-1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'suivi', ecrit_le: `${jour(-3)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: 'Il doit rappeler', prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false },
    ],
    discussions: [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'en_discussion', contacte_le: `${jour(-5)}T09:00:00Z`, decide_le: `${jour(-9)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })],
    aDecider: hausses.map((h) => h.id), haussesEtat, nomsHausses: Object.fromEntries(hausses.map((h) => [h.id, h.nom])),
    articlesFournisseur: hausses.map((h) => ({ id: h.id, fournisseur_id: 'f-a', designation: h.nom, unite: 'lot' })),
    cartes: [{ article_fournisseur_id: 'art-cim', quantite_periode: 110 }, ...hausses.map((h) => ({ article_fournisseur_id: h.id, quantite_periode: h.q }))],
    prixLignes: [{ date_prix: jour(-700) }],
    contacts: [{ id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` }],
    ...x,
  };
}
const ouvrir = async (page, donnees = jeuNG(), modes = {}) => {
  await page.setViewportSize({ width: 900, height: 1400 });
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
};
const actionsVues = (page) => page.evaluate(() => window.__actions.map((a) => a.action));

test('40-1 (20/12/2026) la fiche du fournisseur : UNE carte « Négociations », « 1 en cours · 11 hausses à décider · 3 140 € / an en jeu », et le lien ; plus de cadre, d’étapes ni de gestes dans la fiche', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1400 });
  await poserBase(page, jeuNG());
  await ouvrirFicheSeule(page, NOM_A);
  const carte = page.locator('[data-role="carte-negociations"]');
  await expect(carte).toHaveAttribute('data-etat', 'ok');
  await expect(carte.locator('.nf-carte-fiche-titre')).toHaveText('Négociations');
  expect(esp(await carte.locator('[data-role="carte-negociations-phrase"]').innerText())).toBe('1 en cours · 11 hausses à décider · 3 140 € / an en jeu'); // 1 320 + 1 820 : la somme des deux chiffres de l'écran Négociations
  await expect(carte.locator('[data-role="ouvrir-negociations"]')).toHaveText('Ouvrir les négociations de ce fournisseur →');
  await expect(page.locator('[data-role="contacts-fiche"]')).toHaveText('Contact Comptoir · 04 00 00 00 02 · comptoir@exemple.test'); // un seul contact : rien après lui (jamais le mot « null »)
  await expect(page.locator('[data-role="fiche"]').locator('[data-role="negociation-fiche"], [data-role="ecran-negociation"], .nf-etapes, [data-action="contacter-groupe"]')).toHaveCount(0);
  await page.locator('[data-role="fiche"]').screenshot({ path: `${DOSSIER}40-1-carte-negociations-fiche.png`, animations: 'disabled' });
});

test('40-5 (20/12/2026) le lien de la carte ouvre l’écran Négociations de CE fournisseur : son nom, le cadre complet (deux chiffres, étapes, « Contacter le fournisseur », hausses à décider), « Négociations » allumé au menu, retour à la liste', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1400 });
  await poserBase(page, jeuNG());
  await ouvrirFicheSeule(page, NOM_A);
  await page.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]').click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations\/f-a$/);
  const ecran = page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]');
  await expect(ecran.locator('[data-role="fiche-titre"]')).toHaveText(NOM_A);
  await expect(ecran.locator('.ff-titre .aide')).toHaveText('Négociations de ce fournisseur');
  const c = ecran.locator('[data-role="negociation-fiche"]');
  await expect(c.locator('[data-role="ecran-negociation"]')).toBeVisible();
  expect(esp(await c.locator('[data-role="chiffre-en-cours"]').innerText())).toMatch(/1 320 €\s*\/ an/);
  expect(esp(await c.locator('[data-role="chiffre-a-decider"]').innerText())).toMatch(/1 820 €\s*\/ an/);
  await expect(c.locator('[data-action="contacter-groupe"]').first()).toBeVisible(); // contacter reste faisable ici
  await expect(page.locator('.menu a.menu-entree[aria-current="page"] > .menu-texte')).toHaveText(['Négociations']); // 41 : le menu montre l'écran où l'on est
  await capturer(page, '40-5-negociations-du-fournisseur');
  await expect(ecran.locator('[data-role="voir-fiche-fournisseur"]')).toHaveText('Fiche du fournisseur →');
  await ecran.locator('[data-action="retour-liste"]').click();
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste\/negociations(\?.*)?$/);
  await expect(ecran).toBeHidden();
});

test('NG-3 les deux chiffres : « en jeu en cours » et « en jeu si tu ouvres les autres », avec leur ligne grise', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await expect(c.locator('[data-role="chiffre-en-cours"]')).toContainText('En jeu dans les négociations en cours');
  expect(esp(await c.locator('[data-role="chiffre-en-cours"]').innerText())).toMatch(/1 320 €\s*\/ an/);
  await expect(c.locator('[data-role="chiffre-en-cours"]')).toContainText('1 article · contacté il y a 5 jours');
  await expect(c.locator('[data-role="chiffre-a-decider"]')).toContainText('En jeu si tu ouvres les autres');
  expect(esp(await c.locator('[data-role="chiffre-a-decider"]').innerText())).toMatch(/1 820 €\s*\/ an/);
  await expect(c.locator('[data-role="chiffre-a-decider"]')).toContainText('11 hausses à décider');
  await expect(c.locator('[data-role="phrase-hausse"]')).toHaveCount(0);
  await capturer(page, 'NG-3-deux-chiffres-clair');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'NG-3-deux-chiffres-sombre');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
});

test('NG-4 la barre des 4 étapes : Décider (jaune) · Contacter (vert) · Sa réponse · Gagné', async ({ page }) => {
  await ouvrir(page);
  const e = cadre(page).locator('[data-role="etape"]');
  await expect(e).toHaveCount(4);
  await expect(e.nth(0)).toHaveAttribute('data-etat', 'jaune');
  await expect(e.nth(0)).toContainText('11 hausses');
  await expect(e.nth(1)).toHaveAttribute('data-etat', 'vert');
  await expect(e.nth(1)).toContainText('1 contacté');
  await expect(e.nth(2)).toContainText('attendue');
  await expect(e.nth(3)).toContainText('Gagné');
  await expect(e.nth(0).locator('.sr-only')).toContainText('à faire');
  await capturer(page, 'NG-4-etapes');
});

test('NG-5 « À faire maintenant » : une seule action, « Commencer ↓ » descend aux hausses', async ({ page }) => {
  await ouvrir(page);
  const b = cadre(page).locator('[data-role="a-faire"]');
  await expect(b).toHaveCount(1);
  await expect(b).toContainText('À faire maintenant : décide les 5 grosses hausses');
  await expect(b.locator('[data-action="faire-commencer"]')).toHaveText('Commencer ↓');
  await b.locator('[data-action="faire-commencer"]').click();
  await expect(cadre(page).locator('[data-action="negocier-hausse"]').first()).toBeFocused();
  await capturer(page, 'NG-5-a-faire');
});

test('NG-6 « En négociation (1) » : ligne de titre (nom, prix, %, Hausse sur un an, détail) et fil daté', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await expect(c.locator('[data-role="titre-en-negociation"]')).toHaveText('En négociation (1)');
  const l = c.locator('[data-role="ligne-en-cours"]');
  await expect(l).toContainText('Ciment 35 kg');
  await expect(l.locator('[data-role="pourcent"]')).toHaveText(/\+12 %/);
  await expect(l.locator('[data-role="pourcent"]')).toHaveAttribute('data-fort', '1');
  expect(esp(await l.locator('[data-role="hausse-article"]').innerText())).toMatch(/^≈ 1 320 € \/ an/);
  await expect(l.locator('[data-role="voir-detail-article"] summary')).toHaveText('détail');
  const fil = l.locator('[data-role="fil-ligne"]');
  expect(await fil.count()).toBeGreaterThanOrEqual(4);
  await expect(fil.last()).toContainText('auj.');
  await expect(fil.last()).toContainText('En attente de sa réponse');
  await expect(fil.last()).toContainText('5 jours');
  await expect(l.locator('[data-type="note"]')).toContainText('Il doit rappeler');
  await expect(l.locator('[data-type="contact"]')).toContainText('Fournisseur contacté');
  await capturer(page, 'NG-6-en-negociation');
});

test('NG-7 « À décider » : trié par Perdu / an, petites hausses (< 50 €) repliées avec « Accepter les 6 »', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await expect(c.locator('[data-role="titre-a-decider"]')).toHaveText('À décider (11) · triées par euros perdus sur un an');
  const noms = await c.locator('[data-role="tableau-a-decider"] [data-role="ligne-nouvelle-hausse"] .nf-nom').allInnerTexts();
  expect(noms).toEqual(GROSSES.map((g) => g[0]));
  const perdus = (await c.locator('[data-role="tableau-a-decider"] .nf-col-perdu strong').allInnerTexts()).map((t) => Number(esp(t).replace(/[^\d]/g, '')));
  expect(perdus).toEqual([600, 400, 300, 200, 100]);
  await expect(c.locator('[data-role="petites-titre"]')).toContainText('6 petites hausses, moins de 50 € par an chacune');
  expect(esp(await c.locator('[data-role="petites-titre"]').innerText())).toContain('220 €');
  await expect(c.locator('[data-action="accepter-les-n"]')).toHaveText('Accepter les 6');
  await expect(c.locator('[data-role="petites-suite"]')).not.toHaveAttribute('open', ''); // replié au départ, ouvert au clic (dessin 4)
  await expect(c.locator('[data-role="petites-tableau"]')).toBeHidden();
  await c.locator('[data-role="petites-titre"]').click();
  await expect(c.locator('[data-role="petites-tableau"] [data-role="ligne-nouvelle-hausse"]')).toHaveCount(6);
  await capturer(page, 'NG-7-a-decider');
});

test('NG-8 « Accepter les 6 » : confirmation, UN seul appel de la porte, les 6 lignes disparaissent', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await c.locator('[data-action="accepter-les-n"]').click();
  await expect(page.locator('.dialogue')).toContainText('Accepter les 6 petites hausses ?');
  expect(esp(await page.locator('.dialogue').innerText())).toContain('220 € par an en tout');
  await expect(page.locator('.dialogue')).not.toContainText('Annuler les');
  await page.locator('.dialogue button', { hasText: 'Accepter les 6' }).click();
  await expect(page.locator('.toast')).toContainText('6 nouveaux prix acceptés.');
  await expect(c.locator('[data-role="petites-hausses"]')).toHaveCount(0);
  await expect(c.locator('[data-role="chiffre-a-decider"]')).toContainText('5 hausses à décider');
  const actions = await page.evaluate(() => window.__actions.filter((a) => a.action === 'accepter_hausses'));
  expect(actions).toHaveLength(1);
  expect(actions[0].corps.hausses).toHaveLength(6);
  expect(Object.keys(actions[0].corps.hausses[0]).sort()).toEqual(['article_fournisseur_id', 'date_prix_dernier', 'prix_dernier']);
  await capturer(page, 'NG-8-apres-accepter');
});

test('NG-9 le score : « Avant / Il voulait / Tu obtiens » et « Fermer la négociation à 104,00 € »', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await expect(c.locator('[data-action="enregistrer-appel"]')).toHaveText('Enregistrer');
  await expect(c.locator('[data-role="score-ligne"]')).toHaveCount(0);
  await c.locator('[data-role="prix-article"]').fill('104');
  await expect(c.locator('[data-action="enregistrer-appel"]')).toHaveText(/Fermer la négociation à 104,00\s*€/);
  expect(esp(await c.locator('[data-role="score-avant"]').innerText())).toContain('100,00 €');
  expect(esp(await c.locator('[data-role="score-voulait"]').innerText())).toContain('112,00 €');
  expect(esp(await c.locator('[data-role="score-obtient"]').innerText())).toContain('104,00 €');
  expect(esp(await c.locator('[data-role="score-gagne"]').innerText())).toMatch(/≈ 880 € gagnés par an/);
  await expect(c.locator('[data-role="ligne-en-cours"] [data-role="fil-ligne"]').last()).toContainText('Sa réponse');
  await expect(c.locator('[data-role="prix-article"]')).toBeFocused();
  await capturer(page, 'NG-9-score');
  await c.locator('[data-role="prix-article"]').fill('');
  await expect(c.locator('[data-role="score-ligne"]')).toHaveCount(0);
});

test('NG-10 un prix pas plus bas que ce qu’il voulait : accepté sans blocage, 0 € gagné', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await c.locator('[data-role="prix-article"]').fill('120');
  expect(esp(await c.locator('[data-role="score-gagne"]').innerText())).toContain('0 € gagné par an');
  await expect(c.locator('[data-action="enregistrer-appel"]')).toBeEnabled();
});

test('NG-11 les tiroirs « Négociations terminées (0) » et « Historique (N) » sont toujours là, repliés', async ({ page }) => {
  await ouvrir(page);
  const c = cadre(page);
  await expect(c.locator('[data-role="negociations-terminees"] summary')).toHaveText('Négociations terminées (0)');
  await expect(c.locator('[data-role="negociations-terminees"]')).not.toHaveAttribute('open', '');
  await expect(c.locator('[data-role="negociation-historique"] summary')).toContainText('Historique (');
  await c.locator('[data-role="negociations-terminees"] summary').click();
  await expect(c.locator('[data-role="terminees-vide"]')).toBeVisible();
  await capturer(page, 'NG-11-tiroirs');
});

test('NG-14 un refus de la porte : la phrase est dite, les 6 lignes restent, les boutons redeviennent actifs', async ({ page }) => {
  await ouvrir(page, jeuNG(), { refus: { accepter_hausses: { statut: 409, message: 'Le prix a changé depuis l’affichage.' } } });
  const c = cadre(page);
  await c.locator('[data-action="accepter-les-n"]').click();
  await page.locator('.dialogue button', { hasText: 'Accepter les 6' }).click();
  await expect(page.locator('.toast-erreur')).toContainText('Le prix a changé');
  await expect(c.locator('[data-role="petites-hausses"]')).toHaveCount(1);
  await expect(c.locator('[data-action="accepter-les-n"]')).toBeEnabled();
});

test('NG-15 base sans la migration 118 : « Pas disponible pour l’instant. », bouton grisé, la ligne reste', async ({ page }) => {
  await ouvrir(page, jeuNG(), { sans118: true });
  const c = cadre(page);
  await c.locator('[data-action="accepter-les-n"]').click();
  await page.locator('.dialogue button', { hasText: 'Accepter les 6' }).click();
  await expect(page.locator('.toast-erreur')).toContainText('Pas disponible pour l’instant.');
  await expect(c.locator('[data-action="accepter-les-n"]')).toBeDisabled();
  await expect(c.locator('[data-role="petites-hausses"]')).toHaveCount(1);
});

test('NG-16 aucune hausse, aucune négociation : l’écran le dit, rien ne disparaît, les tiroirs restent', async ({ page }) => {
  await ouvrir(page, jeuNG({ negociations: [], discussions: [], journal: [], aDecider: [], haussesEtat: [], articlesFournisseur: [], cartes: [] }));
  const c = cadre(page);
  await expect(c.locator('[data-role="negociation-vide"]')).toBeVisible();
  await expect(c.locator('[data-role="a-faire"]')).toContainText('Rien à faire maintenant');
  await expect(c.locator('[data-role="titre-en-negociation"]')).toHaveText('En négociation (0)');
  await expect(c.locator('[data-action="contacter-groupe"]')).toBeVisible();
  await expect(c.locator('[data-role="negociations-terminees"] summary')).toHaveText('Négociations terminées (0)');
  await expect(c.locator('[data-role="aucune-hausse"]')).toBeVisible();
  expect(await actionsVues(page)).toEqual([]);
  await capturer(page, 'NG-16-vide');
});
