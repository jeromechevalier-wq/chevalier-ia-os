// « Envoyer les achats » (L5-A). Aucun réseau réel : tests/e2e/_faux-envoi.js, données inventées. Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxEnvoi, envoi, part, uid, PARTS } from './_faux-envoi.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
test.use({ viewport: { width: 1400, height: 900 } });

async function ouvrir(page, options = {}, { theme = 'clair' } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await poserFauxEnvoi(page, options);
  await connecter(page, JEROME, { route: 'rentabilite/envoyer', attendreAccueil: false });
  await expect(page.locator('[data-role="envoyer-achats"]')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin === `/action/${a}`), action);
const bouton = (page) => page.locator('[data-action="envoyer"]');

test('L5-02 tout est coché, cases à trois états à tous les étages, compte en bas', async ({ page }) => {
  await ouvrir(page, { lu: { pas_proposees: [{ raison: 'controles', objet_id: uid(7), numero: 'F-7', fournisseur_nom: 'Fournisseur 7' }], a_verifier: [envoi(8, 'a_verifier', 500, { sans_reponse: true })] } });
  await expect(bouton(page)).toHaveText('Envoyer les achats cochés · 4 lignes');
  await page.locator('[data-action="tout-deplier"]').click();
  await page.getByRole('checkbox', { name: 'Article b' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Chantier A' })).toHaveAttribute('data-etat', 'partie');
  await expect(bouton(page)).toHaveText('Envoyer les achats cochés · 3 lignes');
  await expect(page.locator('[data-role="bilan"]')).toContainText('3 factures cochées, dont 1 en partie · 3 lignes sur 4');
  await expect(page.locator('[data-role="pas-proposees"]')).toContainText('Contrôles à finir');
  await capturer(page, 'e1-liste');
  await page.locator('[data-action="tout-cocher"]').click(); // « Tout décocher »
  await expect(bouton(page)).toBeDisabled();
  await page.locator('[data-action="tout-cocher"]').click(); // « Tout cocher »
  await expect(bouton(page)).toHaveText('Envoyer les achats cochés · 4 lignes');
});

test('L5-03 et L5-13 récapitulatif, envoi, puis le résultat avec les problèmes en haut', async ({ page }) => {
  const lot = { lot_id: uid(30), termine: true, envois: [
    envoi(1, 'envoye_verifie', 1940), envoi(2, 'refuse', 620, { message: 'Ce chantier est terminé dans le logiciel de chantier : l’envoi est refusé.' }),
    envoi(3, 'a_verifier', 1870, { ecart: 'Montant : attendu 1 870,00 €, trouvé 1 780,00 €.' })] };
  await ouvrir(page, { etats: [{ lot_id: uid(30), termine: false, envois: [envoi(1, 'en_cours', 1940, { parti: false }), envoi(2, 'prepare', 620, { parti: false }), envoi(3, 'prepare', 1870, { parti: false })] }, lot] });
  await bouton(page).click();
  const recap = page.getByRole('dialog');
  await expect(recap).toContainText('Rien n’est encore parti');
  await capturer(page, 'e4-recapitulatif');
  expect(await appels(page, 'envois_lancer')).toHaveLength(0);
  await recap.getByRole('button', { name: 'Oui, envoyer ces 4 lignes' }).click();
  await expect(page.locator('[data-etape="1"]')).toContainText('facture sur 3');
  await capturer(page, 'e5-avancement');
  await expect(page.locator('[data-role="envoi-titre"]')).toHaveText('Envoi terminé : 1 envoyée · 1 refusée · 1 à vérifier');
  const rangees = page.locator('[data-role="resultat"] tbody tr');
  await expect(rangees.first()).toContainText('Envoi refusé');
  await expect(rangees.nth(1)).toContainText('Ne la renvoie pas : elle serait comptée deux fois.');
  expect((await appels(page, 'envois_lancer'))[0].corps).toMatchObject({ empreinte: 'e1', mots: 'Oui, envoyer ces 4 lignes' });
  await capturer(page, 'e6-resultat');
});

// Ce que la barre montre vraiment à l'écran : la couleur d'un point à 10 % et d'un point à 90 % de sa largeur.
async function couleursBarre(page) {
  const image = (await page.locator('[data-etape="1"] progress').screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
    c.drawImage(img, 0, 0);
    return [0.1, 0.9].map((x) => [...c.getImageData(Math.floor(img.width * x), Math.floor(img.height / 2), 1, 1).data].slice(0, 3));
  }, image);
}

for (const theme of ['clair', 'sombre']) {
  test(`L5-13 barre d’avancement : vide à 0 sur 3, puis remplie en jaune ; thème ${theme}`, async ({ page }) => {
    const lot = (partis) => ({ lot_id: uid(30), termine: false, envois: [1, 2, 3].map((f) => envoi(f, f <= partis ? 'envoye' : 'prepare', 100, { parti: f <= partis })) });
    await ouvrir(page, { etats: [lot(0)] }, { theme });
    await bouton(page).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Oui, envoyer ces 4 lignes' }).click();
    const barre = page.locator('[data-etape="1"] progress');
    await expect(barre).toHaveJSProperty('value', 0);
    await expect(page.locator('[data-etape="1"] .aide')).toHaveText('0 facture sur 3'); // singulier à 0 et 1
    const vide = await couleursBarre(page);
    expect(vide[0]).toEqual(vide[1]);
    // En thème clair le fond est clair ; en sombre il reste discret, proche du panneau.
    if (theme === 'clair') expect(Math.min(...vide[0])).toBeGreaterThan(190);
    else expect(Math.max(...vide[0])).toBeLessThan(100);
    await capturer(page, `e5-barre-0-sur-3-${theme}`);
    await page.evaluate((etat) => { window.__envoi.etats = [etat]; }, lot(1));
    await expect(barre).toHaveJSProperty('value', 1);
    await expect(page.locator('[data-etape="1"] .aide')).toHaveText('1 facture sur 3');
    const [rempli, reste] = await couleursBarre(page);
    expect(rempli).toEqual([236, 188, 6]); // --jaune
    expect(reste).toEqual(vide[1]);
    await capturer(page, `e5-barre-1-sur-3-${theme}`);
  });
}

test('Stock : un groupe coché d’avance comme un chantier, compté dans le total et dans le récapitulatif', async ({ page }) => {
  const stock = { cible_id: null, cible_nom: 'Stock', cible_code: null };
  await ouvrir(page, { lu: { parts: [part(2, 's1', 90, 300, stock), ...PARTS(), part(3, 's2', 90, 470, stock)] } });
  const groupes = page.locator('.envoi-chantier');
  await expect(groupes).toHaveCount(3);
  await expect(groupes.last()).toHaveAttribute('data-chantier', 'Stock'); // en dernier, après les chantiers
  await expect(groupes.last().locator('.envoi-chantier-tete')).toContainText('envoyé comme copie');
  await expect(groupes.last().locator('.envoi-chantier-tete')).toContainText('parts de 2 factures · 2 lignes');
  await expect(groupes.last().locator('.envoi-chantier-tete .montant')).toHaveText(/^770,00/);
  await expect(bouton(page)).toHaveText('Envoyer les achats cochés · 6 lignes');
  await expect(page.locator('[data-role="bilan"]')).toContainText(/6 lignes sur 6 · 5\s200,00/);
  await capturer(page, 'e1-stock');
  await page.getByRole('checkbox', { name: 'Stock' }).uncheck();
  await expect(bouton(page)).toHaveText('Envoyer les achats cochés · 4 lignes');
  await page.getByRole('checkbox', { name: 'Stock' }).check();
  await bouton(page).click();
  const recap = page.getByRole('dialog');
  await expect(recap.locator('[data-role="recapitulatif"]')).toContainText('Stock');
  await expect(recap).toContainText(/6 lignes · 5\s200,00/);
  await expect(recap.getByRole('button', { name: 'Oui, envoyer ces 6 lignes' })).toBeVisible();
  await capturer(page, 'e4-stock-recapitulatif');
  await recap.getByRole('button', { name: 'Annuler' }).click();
  expect(await appels(page, 'envois_lancer')).toHaveLength(0);
});

test('L5-23 pas branché : bandeau orange, bouton grisé ; thème sombre', async ({ page }) => {
  await ouvrir(page, { lu: { branche: false } }, { theme: 'sombre' });
  await expect(page.locator('[data-role="pas-branche"]')).toContainText('n’est pas branché');
  await expect(bouton(page)).toBeDisabled();
  await capturer(page, 'e11-pas-branche-sombre');
});

test('L5-11 vide, et historique', async ({ page }) => {
  await ouvrir(page, { lu: { parts: [] }, historique: [envoi(1, 'envoye_verifie', 1940)] });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucun achat à envoyer');
  await page.locator('[data-action="historique"]').click();
  await expect(page.locator('[data-role="historique"]')).toContainText('F-2612-1');
});

test('historique : un envoi fait juste après minuit est daté du bon jour (heure de Paris)', async ({ page }) => {
  await ouvrir(page, { lu: { parts: [] }, historique: [envoi(1, 'envoye_verifie', 1940, { quand: '2026-12-26T23:30:00.000Z', verifie_le: '2026-12-26T23:31:00.000Z' })] });
  await page.locator('[data-action="historique"]').click();
  const historique = page.locator('[data-role="historique"]');
  await expect(historique).toContainText('27/12/2026 · jerome@exemple.test');
  await expect(historique).toContainText('Envoyée au logiciel de chantier le 27/12/2026');
});

test('recherche : corriger au milieu du mot garde le curseur à sa place', async ({ page }) => {
  await ouvrir(page);
  const champ = page.locator('.envoi-recherche');
  await champ.pressSequentially('Fourniseur');
  for (let i = 0; i < 4; i += 1) await champ.press('ArrowLeft'); // « Fourni|seur »
  await champ.pressSequentially('s');
  await expect(champ).toHaveValue('Fournisseur');
});

test('L5-11 lecture en panne : la phrase et Réessayer', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
  await ouvrir(page, { panne: ['envois_lire'] });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les achats n’ont pas pu être lus.');
  await page.evaluate(() => { window.__envoi.panne = []; });
  await page.locator('[data-action="relire"]').click();
  await expect(bouton(page)).toBeVisible();
});

test('L5-21 mode autonome : l’écran n’existe pas', async ({ page }) => {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await poserFauxEnvoi(page, { lu: { mode: 'autonome' } });
  await connecter(page, JEROME, { route: 'rentabilite/envoyer', attendreAccueil: false });
  await expect(page).toHaveURL(/rentabilite\/liste/);
});
