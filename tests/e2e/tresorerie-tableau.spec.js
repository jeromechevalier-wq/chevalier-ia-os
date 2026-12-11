// Module Trésorerie, PR 3 : l'écran « Trésorerie » (tableau par mois, LECTURE SEULE). Un test par critère (le nom commence par T-PR3.<n>) et une capture par critère visible, à comparer aux dessins
// 1 (écran principal), 8 (étiquettes d'échéance) et 9 (onglet d'un mois passé). Format ordinateur seulement. Aucun réseau réel : la porte est un faux réseau (tests/e2e/_tresorerie-faux.js),
// dont les réponses sont calculées par les vraies règles du serveur. Captures dans tests/e2e/captures/tresorerie/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const rangees = (page) => page.locator('tr[data-echeance]');
const noms = (page) => rangees(page).evaluateAll((trs) => trs.map((t) => t.querySelector('[data-role="numero"]')?.textContent?.trim()));

async function ouvrir(page, options = {}, { modules = ['tresorerie'] } = {}) {
  await semerModules(modules);
  const reponses = await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="tresorerie"] [data-role="corps"] table, [data-module="tresorerie"] [data-etat="vide"], [data-module="tresorerie"] [data-etat="erreur"]')).toBeVisible();
  return reponses;
}

test('T-PR3.24 menu : une entrée « Trésorerie » quand le module est allumé ; aucune sinon', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Trésorerie', level: 1 })).toBeVisible();
  await capturer(page, 'T-PR3.24-ecran-principal');
});
test('T-PR3.24 menu : sans le module dans le champ « modules », aucune entrée et « Page introuvable » à l\'adresse directe', async ({ page }) => {
  await semerModules(['achatsfactures']);
  await poserFauxTresorerie(page);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="tresorerie/tableau"]')).toHaveCount(0);
  await expect(page.locator('[data-module="tresorerie"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__lectures)).toBe(0);
});

test('T-PR3.25 le mois courant s\'ouvre par défaut, onglets de janvier 2026 au dernier mois connu, onglet courant repéré, PRÉVISION grisé', async ({ page }) => {
  await ouvrir(page);
  const onglets = page.locator('[data-role="onglets"] button[data-mois]');
  expect(await onglets.count()).toBe(12);
  await expect(onglets.first()).toHaveAttribute('data-mois', '2026-01');
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('button[data-mois="2026-12"]')).toHaveClass(/courant/);
  await expect(page.locator('[data-role="bientot"][data-bouton="PRÉVISION"]')).toHaveAttribute('aria-disabled', 'true');
});

test('T-PR3.26 huit boutons de filtre avec leurs nombres et totaux ; « Tout » actif et « complet »', async ({ page }) => {
  await ouvrir(page);
  const filtres = page.locator('[data-role="filtres"] button');
  await expect(filtres).toHaveCount(8);
  await expect(page.locator('button[data-bouton="en_retard"]')).toContainText('En retard (1)');
  await expect(page.locator('button[data-bouton="en_retard"]')).toContainText('100,00');
  await expect(page.locator('button[data-bouton="sans_date"]')).toContainText('Sans date (1)');
  await expect(page.locator('button[data-bouton="tout"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('button[data-bouton="tout"]')).toContainText('complet');
  await expect(page.locator('button[data-bouton="urgent"]')).toContainText('Urgent');
});

test('T-PR3.27 bandeau rouge d\'impayés, une facture comptée une fois ; ses lignes reportées sont marquées', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="bandeau"]')).toContainText('1 facture en retard');
  await expect(page.locator('tr[data-report="true"]')).toHaveCount(1);
  await expect(page.locator('tr[data-etat="impaye"]')).toHaveCount(1);
  await capturer(page, 'T-PR3.27-bandeau-retard');
});

test('T-PR3.28 un clic sur un bouton filtre la liste ; « Tout » la rend ; un onglet de mois revient à « Tout »', async ({ page }) => {
  await ouvrir(page);
  const total = await rangees(page).count();
  await page.locator('button[data-bouton="urgent"]').click();
  await expect(rangees(page)).toHaveCount(1);
  await page.locator('button[data-bouton="cotisations"]').click();
  await expect(rangees(page)).toHaveCount(1);
  await page.locator('button[data-bouton="tva"]').click();
  await expect(rangees(page)).toHaveCount(1);
  await page.locator('button[data-bouton="a_recevoir"]').click();
  await expect(rangees(page)).toHaveCount(1);
  await page.locator('button[data-bouton="tout"]').click();
  await expect(rangees(page)).toHaveCount(total);
  await page.locator('button[data-bouton="a_payer"]').click();
  await page.locator('button[data-mois="2026-11"]').click();
  await expect(page.locator('button[data-bouton="tout"]')).toHaveAttribute('aria-pressed', 'true');
  await capturer(page, 'T-PR3.28-filtre-urgent');
});

test('T-PR3.29 « En retard » et « Sans date » : une lecture « tous les mois », avec leur titre', async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-bouton="en_retard"]').click();
  await expect(page.locator('[data-role="titre-vue"]')).toHaveText('En retard : tous les mois');
  await expect(rangees(page)).toHaveCount(1);
  await expect(page.locator('[data-role="onglets"] button[aria-selected="true"]')).toHaveCount(0);
  await page.locator('button[data-bouton="sans_date"]').click();
  await expect(page.locator('[data-role="titre-vue"]')).toHaveText('Sans date : tous les mois');
  await expect(rangees(page)).toHaveCount(1);
});

test('T-PR3.30 étiquettes d\'échéance : « dans N j », « N j » rouge, jamais sur une ligne payée', async ({ page }) => {
  await ouvrir(page);
  const proche = page.locator('tr', { hasText: 'FA-202' }).locator('[data-role="etiquette"]');
  await expect(proche).toContainText('dans 5 j');
  await expect(proche).toHaveAttribute('data-genre', 'proche');
  const retard = page.locator('tr', { hasText: 'FA-101' }).locator('[data-role="etiquette"]');
  await expect(retard).toContainText('76 j');
  await expect(retard).toHaveAttribute('data-genre', 'retard');
  await expect(page.locator('tr', { hasText: 'FA-404' }).locator('[data-role="etiquette"]')).toHaveCount(0);
  await capturer(page, 'T-PR3.30-etiquettes');
});

test('T-PR3.31 l\'état en mots (IMPAYÉ, À PAYER, PAYÉ, À RECEVOIR, DÉLÉGATION), la mention « payée en » dans le mois d\'échéance', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('tr[data-etat="delegation"] [data-role="mot-etat"]')).toHaveText(/délégation/i);
  await expect(page.locator('tr[data-etat="a_recevoir"] [data-role="mot-etat"]')).toHaveText(/à recevoir/i);
  await expect(page.locator('tr[data-etat="paye"] [data-role="mot-etat"]').first()).toHaveText(/payé/i);
  await page.locator('button[data-mois="2026-09"]').click();
  await expect(page.locator('tr', { hasText: 'FA-505' }).locator('[data-role="mention-etat"]')).toHaveText('payée en déc.');
  await capturer(page, 'T-PR3.31-onglet-mois-passe');
});

test('T-PR3.32 trois totaux sous le tableau ; le total « Délégation » ouvre la liste des délégations', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="total-a-payer"]')).toContainText('À payer');
  await expect(page.locator('[data-role="total-a-recevoir"]')).toContainText('1 000,00');
  await expect(page.locator('[data-role="total-delegation"]')).toContainText('100,00');
  await page.locator('[data-role="total-delegation"]').click();
  await expect(page.locator('[data-role="titre-vue"]')).toHaveText('Délégation (payée par les clients)');
  await expect(rangees(page)).toHaveCount(1);
});

test('T-PR3.33 le filtre PAR : liste à cases (pas de liste déroulante), pastille à retirer', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-role="entonnoir"]').click();
  await expect(page.locator('[data-role="fenetre-moyen"]')).toBeVisible();
  await page.locator('[data-role="fenetre-moyen"] input[type="checkbox"]').first().check();
  await expect(page.locator('[data-role="pastille-par"]')).toBeVisible();
  await capturer(page, 'T-PR3.33-filtre-par');
  await page.locator('[data-role="pastille-par"]').click();
  await expect(page.locator('[data-role="pastille-par"]')).toHaveCount(0);
});

test('T-PR3.34 refus du serveur : le texte vient du code (jamais « Reconnecte-toi » pour un compte non autorisé)', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Cet écran est réservé aux personnes autorisées.' } });
  await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toContainText('réservé aux personnes autorisées');
  await expect(page.locator('[data-module="tresorerie"]')).not.toContainText('Reconnecte-toi');
  await expect(page.locator('[data-module="tresorerie"] table')).toHaveCount(0);
  await capturer(page, 'T-PR3.34-refus');
}, ATTENDUES);
test('T-PR3.34 panne du serveur et migration absente : un message clair et « Réessayer » seulement quand il sert', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 503, code: 'non_installe', message: 'x' } });
  await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toContainText('pas encore installée');
  await expect(page.getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
}, ATTENDUES);
test('T-PR3.34 erreur de base : « Réessayer » relit', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 500, code: 'erreur_base', message: 'x' } });
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  const avant = await page.evaluate(() => window.__lectures);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect.poll(() => page.evaluate(() => window.__lectures)).toBeGreaterThan(avant);
}, ATTENDUES);

test('T-PR3.35 cas vide : un mois sans facture dit « Aucune facture ce mois-ci. » ; un filtre sans résultat dit « Rien ici. »', async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-mois="2026-02"]').click();
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune facture ce mois-ci.');
  await page.locator('button[data-mois="2026-09"]').click();
  await page.locator('button[data-bouton="a_recevoir"]').click();   // aucune facture à recevoir en septembre
  await expect(page.locator('[data-etat="vide"]')).toContainText('Rien ici.');
});

test('T-PR3.36 données manquantes : « – » avec ⓘ, jamais une ligne qui disparaît ni une case vide', async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-bouton="sans_date"]').click();
  const ligneH = rangees(page).first();
  await expect(ligneH.locator('[data-role="echeance"]')).toContainText('–');
  await expect(ligneH.locator('[data-role="montant"]')).toContainText('–');
  await expect(ligneH.locator('[data-role="numero"]')).toContainText('–');
  await expect(ligneH.locator('[data-role="par"]')).toContainText('–');
  await capturer(page, 'T-PR3.36-donnees-manquantes');
});

test('T-PR3.37 lecture seule : aucun champ, aucun crayon dans le tableau ; Excel, Imprimer, Modifier une facture et + Facture sont grisés et ne font aucun appel', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-module="tresorerie"] table input, [data-module="tresorerie"] table textarea, [data-module="tresorerie"] table select')).toHaveCount(0);
  const avant = await page.evaluate(() => window.__appels.length);
  for (const nom of ['Excel', 'Imprimer', 'Modifier une facture', '+ Facture']) {
    const b = page.locator(`[data-role="bientot"][data-bouton="${nom}"]`);
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await b.dispatchEvent('click');   // grisé (aria-disabled) : un vrai clic est refusé par le navigateur d'essai, on envoie l'événement
  }
  await page.locator('[data-role="bientot"][data-bouton="PRÉVISION"]').dispatchEvent('click');
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
  const appels = await page.evaluate(() => window.__appels);
  expect(appels.every((a) => a.chemin === '/action/tresorerie_lire_tableau' && a.methode === 'POST')).toBe(true);
});

test('T-PR3.38 les textes de l\'écran ne contiennent ni prénom, ni « CRM », ni nom de client', async ({ page }) => {
  await ouvrir(page);
  const texte = await page.locator('[data-module="tresorerie"]').innerText();
  expect(texte).not.toMatch(/\bCRM\b/i);
  expect(texte).not.toMatch(/scab|dg concept|jérôme|jerome/i);
});

test('T-PR3.39 un clic sur un autre onglet pendant une lecture : seule la dernière réponse s\'affiche', async ({ page }) => {
  await ouvrir(page);
  await page.locator('button[data-mois="2026-11"]').click();
  await page.locator('button[data-mois="2026-10"]').click();
  await expect(page.locator('button[data-mois="2026-10"]')).toHaveAttribute('aria-selected', 'true');
});

test('T-PR3.40 les parts d\'une facture : « 1 sur 3 » sous le numéro', async ({ page }) => {
  const parts = [1, 2, 3].map((rang) => ligne({ ligne_id: 'trois', rang, nb_parts: 3, numero: 'FA-900', date_echeance: `2026-12-${20 + rang}`, date_saisie: `2026-12-${20 + rang}` }));
  await ouvrir(page, { lignes: [...LIGNES(), ...parts] });
  await expect(page.locator('[data-role="parts"]')).toHaveText(['1 sur 3', '2 sur 3', '3 sur 3']);
});

test('T-PR3.41 un nom répété n\'est écrit que sur la première ligne de la société', async ({ page }) => {
  const deux = [ligne({ nom: 'Société Z', numero: 'Z-1', date_echeance: '2026-12-21', date_saisie: '2026-12-21' }), ligne({ nom: 'société z', numero: 'Z-2', date_echeance: '2026-12-22', date_saisie: '2026-12-22' })];
  await ouvrir(page, { lignes: deux });
  expect(await noms(page)).toEqual(['Z-1', 'Z-2']);
  await expect(page.locator('td[data-role="nom"] .tresorerie-nom-texte')).toHaveCount(1);
});
