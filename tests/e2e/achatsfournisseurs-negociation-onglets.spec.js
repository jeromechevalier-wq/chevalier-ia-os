// N2 (24/12/2026) : l'écran Négociations d'un fournisseur en liste à onglets (spec validée). Un test par critère, nommé par son numéro, avec une capture.
// Réseau SIMULÉ, données et montants inventés. Ordinateur seulement. Captures : tests/e2e/captures/achatsfournisseurs-negociation-onglets/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { neg, jeu, poserBase, ouvrirFiche, cadre, discussion, etatHausse, NOM_A } from './_faux-reseau-fiche-negociation.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-negociation-onglets/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
// 5 grosses hausses (600, 400, 300, 200, 100 € par an) et 6 petites (45, 40, 40, 35, 30, 30 = 220) : de quoi vérifier qu'elles sont toutes dans le même tableau, triées.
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
// Étape 4 des hausses (22/12/2026) : les montants viennent des carnets de la base. Mêmes chiffres qu'avant pour l'enjeu : ciment (112 − 100) × 110 = 1 320 €, hausses à décider 600 + … + 30 = 1 820 €.
const carnetsNG = () => carnetsSimples({ cim: { reference: 100, dernier: 112, avant: 60, apres: 50 } },
  { annuels: Object.fromEntries([...GROSSES, ...PETITES].map(([, avant, apres, q], i) => [`art-h${i}`, { total: Math.round((apres - avant) * q * 50) / 100, enjeu: Math.round((apres - avant) * q * 100) / 100 }])) });
const ouvrir = async (page, donnees = jeuNG(), modes = {}) => {
  await poserFauxCarnets(page, carnetsNG());
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
};

const terminee = () => neg({ decision_id: 'd-fin', article_fournisseur_id: 'art-fin', designation: 'Treillis soudé', unite_prix: 'lot', etat: 'negociee', resultat: 'obtenu', prix_avant: 130, prix_obtenu: 120, economies_an: 200, saisi_le: `${jour(-2)}T09:00:00Z`, depuis: jour(-30), jours_depuis: 30, date_avant: jour(-30), prix_moyen_avant: 110, quantite_periode: 20, quantite_an: 20, surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null });
const complet = () => { const j = jeuNG(); return { ...j, negociations: [...j.negociations, terminee()], discussions: [...j.discussions, discussion({ decision_id: 'd-fin', article_fournisseur_id: 'art-fin', etat: 'negociee', contacte_le: `${jour(-4)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 130, prix_reference_garde: 115 })] }; };
const aller = async (page, onglet) => { await cadre(page).locator(`[data-onglet="${onglet}"]`).first().click(); await expect(cadre(page).locator(`[data-role="onglet-contenu"][data-onglet="${onglet}"]`)).toBeVisible(); };
const jaunes = (page) => cadre(page).locator('.bouton-principal:visible');

test('N2-1 à N2-4 quatre onglets avec leur nombre, plus de ronds ni de bandeau, l’onglet et le bouton jaune de la chose à faire', async ({ page }) => {
  await ouvrir(page, complet());
  const c = cadre(page);
  await expect(c.locator('[data-role="etapes"], [data-role="a-faire"]')).toHaveCount(0);
  await expect(c).not.toContainText('À faire maintenant');
  await expect(c.locator('[data-role="nombre-onglet"]')).toHaveText([' (11)', ' (1)', ' (1)', /\(\d+\)/]);
  await expect(c.locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'a-decider');
  await expect(c.locator('.nf-onglet-agir')).toHaveCount(1);
  await expect(jaunes(page)).toHaveCount(1);
  await expect(jaunes(page)).toHaveAttribute('data-action', 'negocier-hausse');
  await capturer(page, 'n2-6-a-decider');
});

test('N2-5 l’onglet est dans l’adresse ; recharger et revenir en arrière le gardent', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await expect(page).toHaveURL(/negociations\/f-a\/en-cours$/);
  await aller(page, 'terminees');
  await page.goBack();
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'en-cours');
});

test('N2-5 bis un clic sur un onglet ne fait pas remonter la page', async ({ page }) => {
  await ouvrir(page, complet());
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.evaluate(() => window.scrollTo(0, 100));
  const avant = await page.evaluate(() => Math.round(window.scrollY));
  expect(avant).toBeGreaterThan(50);
  await cadre(page).locator('[data-onglet="en-cours"]').first().evaluate((e) => e.click());
  await expect(page).toHaveURL(/\/en-cours$/);
  await page.waitForTimeout(300);
  expect(Math.abs((await page.evaluate(() => Math.round(window.scrollY))) - avant)).toBeLessThanOrEqual(2);
});

test('N2-7, N2-8, N2-9 « En cours » : colonnes, pastille, « Contacter » d’une ligne coche ce seul article, contacts et message dans la fenêtre', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  const ligne = cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-cim"]');
  await expect(ligne).toContainText('Réponse attendue');
  await expect(ligne.locator('[data-role="avoir-article"]')).toContainText('600,00');
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"]')).toContainText('avoir demandé');
  await capturer(page, 'n2-7-en-cours');
  await page.emulateMedia({ colorScheme: 'light' });
  await capturer(page, 'n2-7-en-cours-clair');
  await ligne.locator('[data-action="relancer-ligne"]').click();
  const fen = page.locator('[data-role="encart-contact"]');
  await expect(fen.locator('[data-role="contacts"]')).toContainText('Contact Comptoir');
  await expect(fen.locator('[data-role="pour-toi"]')).toBeVisible();
  await expect(fen.locator('[data-role="texte-contact"]')).toBeVisible();
  await expect(fen.locator('[data-role="case-article"]:checked')).toHaveCount(1);
  await capturer(page, 'n2-9-contacter');
});

test('N2-10 la note d’appel en fenêtre : saisie gardée à la fermeture ; N2-14 la fiche d’un article s’ouvre et se ferme par Échap', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="note-appel"]').fill('Il rappelle lundi');
  await page.locator('[data-role="prix-article"]').fill('104');
  await expect(page.locator('[data-action="enregistrer-appel"]')).toHaveText(/Fermer la négociation à 104,00/);
  await capturer(page, 'n2-10-noter-appel');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await expect(page.locator('[data-role="note-appel"]')).toHaveValue('Il rappelle lundi');
  await expect(page.locator('[data-role="prix-article"]')).toHaveValue('104');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-role="ligne-en-cours"] [data-action="ouvrir-fiche-article"]').click();
  const volet = page.locator('[data-role="volet-article"]');
  await expect(volet.locator('[data-role="fil"]')).toBeVisible();
  await expect(volet.locator('[data-role="volet-detail"]')).toContainText('Dernier prix');
  await capturer(page, 'n2-14-fiche-article');
  await page.keyboard.press('Escape');
  await expect(volet).toHaveCount(0);
});

test('N2-12, N2-13, N2-15 « Terminées », « Historique », recherche sans résultat', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'terminees');
  const ligne = cadre(page).locator('[data-role="negociation-terminee"]');
  await expect(ligne).toContainText('120,00');
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toBeVisible();
  await expect(ligne.locator('[data-action="changer-resultat"]')).toBeVisible();
  await capturer(page, 'n2-12-terminees');
  await aller(page, 'historique');
  await expect(cadre(page).locator('[data-role="historique-ligne"]')).not.toHaveCount(0);
  await capturer(page, 'n2-13-historique');
  await aller(page, 'a-decider');
  await cadre(page).locator('[data-role="recherche-article"]').fill('zzz');
  await expect(cadre(page).locator('[data-role="rien-trouve"]')).toContainText('0 article');
  await capturer(page, 'n2-15-rien-trouve');
});

test('N2-20 aucun rouge : « hausse forte » est orange', async ({ page }) => {
  await ouvrir(page, complet());
  const c = await cadre(page).locator('.nf-pct-fort').first().evaluate((e) => { const s = document.createElement('span'); s.style.color = 'var(--attention)'; e.append(s); const r = [getComputedStyle(e).color, getComputedStyle(s).color]; s.remove(); return r; });
  expect(c[0]).toBe(c[1]);
});

const NOM_V = 'Vis 4x40';
const autreContenu = (page) => cadre(page).locator('[data-role="onglet-contenu"]');

test('N2-3 à la relance : « En cours » s’ouvre et « Contacter » est le seul bouton jaune', async ({ page }) => {
  const j = jeuNG();
  j.discussions = [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'en_discussion', contacte_le: `${jour(-20)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })];
  j.journal = [{ id: 'j1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact', ecrit_le: `${jour(-20)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false }];
  await ouvrir(page, j);
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'en-cours');
  await expect(cadre(page).locator('[data-role="a-relancer"]')).toContainText('⚠ À relancer');
  await expect(jaunes(page)).toHaveCount(1);
  await expect(jaunes(page)).toHaveText(/Contacter/);
  await capturer(page, 'n2-3-a-relancer');
});

test('N2-6 « À décider » : « Accepter » retire la seule ligne, « Négocier » la fait passer « En cours »', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'a-decider');
  const lignes = cadre(page).locator('[data-role="ligne-nouvelle-hausse"]');
  await lignes.filter({ hasText: NOM_V }).locator('[data-action="accepter-hausse"]').click();
  await expect(lignes).toHaveCount(10);
  await page.waitForTimeout(700); // l’écran est relu après le premier geste
  await page.evaluate(() => { window.__fausseProposition = undefined; }); // cet article n’a pas d’achats dans les faux carnets : sans proposition de référence
  await lignes.first().locator('[data-action="negocier-hausse"]').click(); // sans proposition de référence (fausse base), la négociation s’ouvre d’un geste
  await expect(lignes).toHaveCount(9);
  expect(await page.evaluate(() => window.__actions.map((x) => x.action).filter((x) => /hausse|negociation/.test(x)))).toEqual(['decider_hausse', 'decider_hausse']);
  await expect(cadre(page).locator('[data-onglet="en-cours"]').first()).toContainText('(2)');
});

test('N2-11 une note qui ferme : « ✓ Enregistré », « Terminées » ouvert, la ligne y est', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="prix-article"]').fill('104');
  await page.locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('Enregistré');
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'terminees');
  await expect(cadre(page).locator('[data-role="negociation-terminee"]').filter({ hasText: 'Ciment 35 kg' })).toBeVisible();
  await capturer(page, 'n2-11-apres-note');
});

test('N2-16 rien du tout : la phrase le dit, chaque onglet dit qu’il est vide', async ({ page }) => {
  await ouvrir(page, jeuNG({ negociations: [], discussions: [], journal: [], aDecider: [], haussesEtat: [], articlesFournisseur: [], cartes: [] }));
  await expect(cadre(page).locator('[data-role="negociation-vide"]')).toBeVisible();
  for (const [onglet, role] of [['a-decider', 'aucune-hausse'], ['en-cours', 'en-cours-vide'], ['terminees', 'terminees-vide'], ['historique', 'historique-vide']]) {
    await aller(page, onglet);
    await expect(cadre(page).locator(`[data-role="${role}"]`)).toBeVisible();
  }
  await capturer(page, 'n2-16-vide');
});

test('N2-17 un refus de la porte à la note : la phrase reste dans la fenêtre, la saisie aussi', async ({ page }) => {
  await ouvrir(page, complet(), { refus: { noter_appel_fournisseur: { statut: 409, message: 'La négociation a changé.' } } });
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="note-appel"]').fill('Il baisse.');
  await page.locator('[data-action="enregistrer-appel"]').click();
  await expect(page.locator('.nf-dialogue [data-role="erreur-appel"]')).toContainText('La négociation a changé.');
  await expect(page.locator('[data-role="note-appel"]')).toHaveValue('Il baisse.');
  await expect(page.locator('[data-action="enregistrer-appel"]')).toBeEnabled();
});

test('N2-18 ancienne adresse d’une négociation terminée : son onglet, la ligne en évidence', async ({ page }) => {
  await ouvrir(page, complet());
  await page.evaluate(() => { window.location.hash = '#/tableauachats/negociations/decision/d-fin'; });
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'terminees');
  await expect(cadre(page).locator('[data-role="negociation-terminee"][data-decision="d-fin"]')).toHaveAttribute('data-evidence', '1');
});

test('N2-21 lecture seule : aucun bouton qui écrit sur les lignes ni « Noter un appel »', async ({ page }) => {
  // Le rôle « lecteur » est noté à chaque affichage de l'écran : le module du rôle est remplacé pour ce test.
  await page.route('**/js/modules/achatscommun/compte-lecteur.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'export function noterCompte() {} export const compteLecteur = () => true;' }));
  await ouvrir(page, complet());
  for (const onglet of ['en-cours', 'terminees', 'a-decider']) {
    await aller(page, onglet);
    await expect(cadre(page).locator('[data-action="noter-appel"], [data-action="negocier-hausse"], [data-action="accepter-hausse"], [data-action="relancer-ligne"], [data-action="noter-ligne"], [data-action="contacter-ligne"], [data-action="changer-resultat"]')).toHaveCount(0);
  }
  await capturer(page, 'n2-21-lecture-seule');
});

test('N2-22 aucun tableau coupé à 1280 de large, dans les quatre onglets, en clair et en sombre', async ({ page }) => {
  await ouvrir(page, complet());
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    for (const onglet of ['a-decider', 'en-cours', 'terminees', 'historique']) {
      await aller(page, onglet);
      await page.waitForTimeout(150);
      expect(await cadre(page).locator('.zone-tableau').evaluateAll((l) => l.every((z) => z.scrollWidth <= z.clientWidth + 1)), `${onglet} ${theme}`).toBe(true);
    }
  }
});
