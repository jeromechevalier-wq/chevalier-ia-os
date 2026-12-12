// Module Prévisionnel, PR 8 : les documents du mois et le panneau à droite. Un test par critère du brief (le nom commence par 8.<n>), une capture par critère visible, en thème sombre ET clair, à comparer
// aux dessins B3, B4, B7, B8, B9 et 3-depot-apres. Ordinateur seulement. Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base (tests/e2e/_previsionnel-faux.js). Données inventées.
// 8.10 (les tests du lecteur PDF des Factures et du Courrier passent sans changement après le déplacement) est tenu par les tests existants : tests/achatsfactures-pdf-deplacement.test.js, achatsfactures-pra.test.js.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { balance, HAUT } from '../_previsionnel-balance.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};
const E = 100;
const lignes = (...x) => x;
const balanceDe = (debut, fin, l) => balance({ haut: HAUT(debut, fin), lignes: l });
const B_JANVIER = () => balanceDe('01/01/2026', '31/01/2026', lignes([601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]));
const B_FEVRIER = () => balanceDe('01/01/2026', '28/02/2026', lignes([601000, 'Achats 1', 3400 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E]));
const B_FEVRIER_BIS = () => balanceDe('01/01/2026', '28/02/2026', lignes([601000, 'Achats 1', 3500 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9500 * E]));
const B_MARS = () => balanceDe('01/01/2026', '31/03/2026', lignes([601000, 'Achats 1', 3900 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9900 * E]));

/** Un petit PDF de `n` pages (fabriqué ici, comme celui du Courrier). */
function pdfFictif(n = 2) {
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${n} >>`];
  for (let i = 0; i < n; i += 1) objets.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents ${3 + n + i} 0 R /Resources << >> >>`);
  for (let i = 0; i < n; i += 1) { const flux = `0.${9 - i} g 20 20 260 360 re f`; objets.push(`<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`); }
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}
const b64 = (octets) => Buffer.from(octets).toString('base64');

/**
 * Ouvre l'écran sur Février. `preparer(faux)` dépose les documents voulus AVANT l'ouverture. Par défaut : les balances de janvier et de février (la case « Produit 1 » de février a une valeur lue).
 */
async function ouvrir(page, { preparer = null, avecBalances = true, mois = 'Février', largeur = 1440 } = {}) {
  await page.setViewportSize({ width: largeur, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME });
  const depose = (genre, nom, octets, m) => faux.appeler('previsionnel_deposer_document', { genre, nom, contenu: b64(octets), annee: 2026, mois: m });
  faux.depose = depose;
  if (avecBalances) { await depose('balance', 'balance-janvier.xlsx', B_JANVIER(), 1); await depose('balance', 'balance-fevrier.xlsx', B_FEVRIER(), 2); }
  if (preparer) await preparer(faux, depose);
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(new RegExp(`^${mois}`)).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(mois);
  return faux;
}
const ligne = (page, libelle) => tout(page).locator('tr.previsionnel-ligne').filter({ hasText: libelle }).first();
const caseDe = (page, libelle, mois = 2) => ligne(page, libelle).locator(`td[data-mois="${mois}"]`);
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin.endsWith(a)).map((x) => x.corps), action);
const fenetre = (page) => page.locator('.dialogue');
const fermerFenetre = (page) => page.locator('.dialogue').last().locator('.dialogue-pied').getByRole('button', { name: 'Fermer', exact: true }).click();
const sansEspaces = (t) => t.replace(/[\s  ]/g, '');
const ouvrirDocuments = async (page) => { await tout(page).locator('[data-action="documents"]').click(); await expect(fenetre(page).locator('[data-role="documents"]')).toBeVisible(); };

test('8.1 ajout : « + Documents » ouvre la fenêtre, « Ajouter des documents » liste ce qui est là et ce qui manque, plusieurs fichiers partent d\'un coup', async ({ page }) => {
  const faux = await ouvrir(page, { avecBalances: false });
  await expect(tout(page).locator('[data-action="deposer"]')).toHaveCount(0);   // l'ancien bouton « Déposer le fichier » est devenu « + Documents »
  await ouvrirDocuments(page);
  await expect(fenetre(page).locator('[data-etat="vide"]')).toContainText('Aucun document pour ce mois.');
  await fenetre(page).locator('[data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  await expect(ajout.locator('h2')).toHaveText('Ajouter les documents de février');
  const attendus = ajout.locator('[data-role="attendus"] li');
  await expect(attendus).toHaveCount(4);
  await expect(attendus.nth(0)).toContainText('Bulletins de paie de février'); await expect(attendus.nth(0)).toContainText('À ajouter');
  await expect(attendus.nth(1)).toContainText('Balance à fin février');
  await expect(attendus.nth(2)).toContainText('Balance à fin janvier');
  await expect(attendus.nth(3)).toContainText('Fichier previsionnel.xlsx'); await expect(attendus.nth(3)).toContainText('Déjà là');
  const envoyer = ajout.getByRole('button', { name: 'Envoyer' });
  await expect(envoyer).toBeDisabled();   // aucun fichier choisi
  await capturer(page, '8.1-ajout-vide');
  await ajout.locator('input[data-champ="documents-previsionnel"]').setInputFiles([
    { name: 'Balance fevrier.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: B_FEVRIER() },
    { name: 'Balance janvier.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: B_JANVIER() },
    { name: 'Bulletin Salarié 1.pdf', mimeType: 'application/pdf', buffer: pdfFictif(2) },
    { name: 'Bulletin Salarié 2.pdf', mimeType: 'application/pdf', buffer: pdfFictif(1) },
  ]);
  const choisis = ajout.locator('[data-role="fichiers-choisis"] li');
  await expect(choisis).toHaveCount(4);
  await expect(choisis.nth(0).locator('select')).toHaveValue('balance');
  await expect(choisis.nth(2).locator('select')).toHaveValue('bulletin');
  await choisis.nth(1).locator('select').selectOption('balance_precedente');   // la balance de janvier est celle du mois d'avant
  await capturer(page, '8.1-ajout-fichiers');
  await expect(envoyer).toBeEnabled();
  await envoyer.click();
  await expect(page.locator('.dialogue')).toHaveCount(1);   // la fenêtre d'ajout s'est fermée, celle des documents reste
  const envoyes = await appels(page, 'previsionnel_deposer_document');
  // Le mois d'avant d'abord : la balance de février se calcule dès que celle de janvier est arrivée.
  expect(envoyes.map((c) => [c.nom, c.genre, c.mois])).toEqual([['Balance janvier.xlsx', 'balance', 1], ['Balance fevrier.xlsx', 'balance', 2], ['Bulletin Salarié 1.pdf', 'bulletin', 2], ['Bulletin Salarié 2.pdf', 'bulletin', 2]]);
  await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'non calculée' }), 'plus de « non calculée » périmé : la balance de février a été calculée dès que celle de janvier est arrivée').toHaveCount(0);
  await expect(fenetre(page).locator('h2')).toContainText('Documents de février 2026 (4)');
  await expect(fenetre(page).locator('[data-role="utilises"] .previsionnel-document')).toHaveCount(4);
  await expect(fenetre(page).locator('[data-role="manque"]')).toHaveCount(0);
  expect(faux.fichiers.size).toBeGreaterThanOrEqual(5);   // le fichier du prévisionnel et les quatre documents sont rangés
  await capturer(page, '8.1-documents-ajoutes');
});

test('8.1 ajout : un fichier refusé (ni PDF ni Excel) reste dans la liste avec sa phrase et bloque « Envoyer » ; on peut l\'enlever', async ({ page }) => {
  await ouvrir(page, { avecBalances: false });
  await ouvrirDocuments(page);
  await fenetre(page).locator('[data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  await ajout.locator('input[data-champ="documents-previsionnel"]').setInputFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') }]);
  await expect(ajout.locator('[data-erreur="fichier"]')).toContainText('ni un PDF ni un fichier Excel');
  await expect(ajout.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await ajout.locator('[data-action="enlever-fichier"]').click();
  await expect(ajout.locator('[data-role="aucun-fichier"]')).toBeVisible();
  expect((await appels(page, 'previsionnel_deposer_document')).length).toBe(0);
});

test('8.2 retirer : la croix demande « Retirer … ? », les cases venues du document redeviennent « à saisir », le fichier est gardé ; « Annuler » ne change rien', async ({ page }) => {
  // Mai : le fichier du client n'a aucun montant pour ce mois, les chiffres ne viennent que des balances de fin avril et de fin mai.
  const B_AVRIL = balanceDe('01/01/2026', '30/04/2026', lignes([601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]));
  const B_MAI = balanceDe('01/01/2026', '31/05/2026', lignes([601000, 'Achats 1', 3400 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E]));
  const faux = await ouvrir(page, { mois: 'Mai', avecBalances: false, preparer: async (f, depose) => { await depose('balance', 'balance-avril.xlsx', B_AVRIL, 4); await depose('balance', 'balance-mai.xlsx', B_MAI, 5); } });
  expect(sansEspaces(await caseDe(page, 'Produit 1', 5).innerText())).toContain('950');   // cumul de mai (8 850) moins cumul d'avril (7 900)
  await ouvrirDocuments(page);
  const croix = fenetre(page).locator('[data-document][data-genre="balance"]').filter({ hasText: 'balance-mai.xlsx' }).locator('[data-action="retirer-document"]');
  await croix.click();
  const confirmation = page.locator('.dialogue').last();
  await expect(confirmation.locator('h2')).toHaveText('Retirer « balance-mai.xlsx » ?');
  await expect(confirmation.locator('[data-role="retrait"]')).toContainText('redeviennent « ⚠ à saisir »');
  await expect(confirmation.locator('[data-role="retrait"]')).toContainText('Le fichier est gardé de côté, il n’est pas détruit.');
  await capturer(page, '8.2-retirer-confirmation');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  expect((await appels(page, 'previsionnel_retirer_document')).length).toBe(0);
  await croix.click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(fenetre(page).locator('[data-document][data-genre="balance"]').filter({ hasText: 'balance-mai.xlsx' })).toHaveCount(0);
  await expect(fenetre(page).locator('[data-role="manque"]')).toContainText('balance à fin mai');
  await fermerFenetre(page);
  await expect(caseDe(page, 'Produit 1', 5)).toHaveAttribute('data-etat', 'a-saisir');
  await expect(caseDe(page, 'Produit 1', 5)).toContainText('à saisir');
  await expect(ligne(page, 'Produit 1')).toBeVisible();   // la ligne ne disparaît pas
  expect([...faux.fichiers.keys()].filter((k) => k.endsWith('.xlsx') && k.includes('/documents/')).length).toBe(2);   // jamais détruit : les deux balances sont toujours rangées
  await capturer(page, '8.2-apres-retrait');
});

test('8.3 retrait et correction : une case corrigée à la main garde sa correction quand le document est retiré', async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  const champ = caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]');
  await champ.fill('1 234');
  await champ.press('Enter');
  await expect(caseDe(page, 'Produit 1')).toContainText('1 234');
  await ouvrirDocuments(page);
  await fenetre(page).locator('[data-document]').filter({ hasText: 'balance-fevrier.xlsx' }).locator('[data-action="retirer-document"]').click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(fenetre(page).locator('[data-document]').filter({ hasText: 'balance-fevrier.xlsx' })).toHaveCount(0);
  await fermerFenetre(page);
  expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('1234');
  await expect(caseDe(page, 'Produit 1')).not.toHaveAttribute('data-etat', 'a-saisir');
  await capturer(page, '8.3-correction-gardee');
});

test('8.4 doublon : deux balances de la même période, « Lequel garder ? » avec les totaux ; « Garder celui-ci » met l\'autre de côté', async ({ page }) => {
  await ouvrir(page, { preparer: async (faux, depose) => { await depose('balance', 'balance-fevrier-v2.xlsx', B_FEVRIER_BIS(), 2); } });
  await ouvrirDocuments(page);
  const cadre = fenetre(page).locator('[data-role="doublon"]');
  await expect(cadre).toContainText('Doublon : deux balances de février. Lequel garder ?');
  await expect(cadre.locator('.previsionnel-document')).toHaveCount(2);
  await expect(cadre).toContainText('balance-fevrier.xlsx');
  await expect(cadre).toContainText('balance-fevrier-v2.xlsx');
  await expect(cadre).toContainText('charges');
  await expect(cadre).toContainText('de produits');
  await capturer(page, '8.4-doublon');
  await cadre.locator('[data-document]').filter({ hasText: 'balance-fevrier-v2.xlsx' }).locator('[data-action="garder-celui-ci"]').click();
  await expect(fenetre(page).locator('[data-role="doublon"]')).toHaveCount(0);
  expect((await appels(page, 'previsionnel_choisir_doublon')).length).toBe(1);
  await expect(fenetre(page).locator('[data-role="utilises"]')).toContainText('balance-fevrier-v2.xlsx');
  await expect(fenetre(page).locator('[data-role="utilises"]')).not.toContainText('balance-fevrier.xlsx');
  await fermerFenetre(page);
  expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('1450');   // (9 500 − 150) − 7 900, sur la balance gardée
});

test('8.4 doublon : le même fichier déposé deux fois est signalé (fichier identique)', async ({ page }) => {
  await ouvrir(page, { preparer: async (faux, depose) => { await depose('bulletin', 'bulletin-1.pdf', pdfFictif(1), 2); await depose('bulletin', 'bulletin-1 (1).pdf', pdfFictif(1), 2); } });
  await ouvrirDocuments(page);
  const cadre = fenetre(page).locator('[data-role="doublon"]');
  await expect(cadre).toContainText('Doublon : deux bulletins de paie de février');
  await expect(cadre.locator('[data-action="garder-celui-ci"]')).toHaveCount(2);
});

test('8.5 mauvais mois : une balance d\'un autre mois est gardée mais pas utilisée, avec le mois de sa période', async ({ page }) => {
  await ouvrir(page, { preparer: async (faux, depose) => { await depose('balance', 'balance-mars.xlsx', B_MARS(), 2); } });
  await ouvrirDocuments(page);
  const cadre = fenetre(page).locator('[data-role="autre-mois"]');
  await expect(cadre).toContainText('Mauvais mois : ce document est de mars. Il n’est pas utilisé.');
  await expect(cadre).toContainText('balance-mars.xlsx');
  await expect(cadre).toContainText('pas utilisé');
  await capturer(page, '8.5-mauvais-mois');
  await fermerFenetre(page);
  expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('950');   // le chiffre vient des balances de janvier et de février, jamais de mars (celle de mars donnerait 1 150)
});

test('8.6 panneau : un clic sur un chiffre ouvre son document à droite, le calcul écrit au-dessus, la ligne éclairée avec ▶', async ({ page }) => {
  await ouvrir(page);
  await expect(tout(page).locator('[data-role="panneau-document"]')).toHaveCount(0);
  await caseDe(page, 'Produit 1').locator('[data-action="ouvrir-origine"]').click();
  const panneau = tout(page).locator('[data-role="panneau-document"]');
  await expect(panneau).toBeVisible();
  await expect(panneau.locator('[data-role="panneau-titre"]')).toHaveText('Balance fin février · compte 700000');
  await expect(panneau.locator('[data-role="panneau-phrase"]')).toContainText('950 € = 8 850 € (fin février, surligné) − 7 900 € (fin janvier)');
  await expect(panneau.locator('[data-role="balance-comptes"] tr.previsionnel-eclairee')).toContainText('700000');
  await expect(ligne(page, 'Produit 1')).toHaveClass(/previsionnel-eclairee/);
  await expect(ligne(page, 'Produit 1').locator('.previsionnel-libelle')).toContainText('▶');
  await expect(caseDe(page, 'Produit 1')).toHaveClass(/previsionnel-case-eclairee/);
  await expect(tout(page).locator('table[data-role="feuille"] tr.previsionnel-eclairee')).toHaveCount(1);
  await capturer(page, '8.6-panneau-balance');
  await panneau.locator('[data-action="fermer-panneau"]').click();
  await expect(tout(page).locator('[data-role="panneau-document"]')).toHaveCount(0);
  await expect(tout(page).locator('table[data-role="feuille"] tr.previsionnel-eclairee')).toHaveCount(0);
});

test('8.6 panneau : une case saisie à la main ou sans document le dit (jamais un panneau vide) ; un chiffre corrigé dit « Corrigé à la main »', async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  const champ = caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]');
  await champ.fill('1 000');
  await champ.press('Enter');
  await caseDe(page, 'Produit 1').locator('[data-action="ouvrir-origine"]').click();
  const panneau = tout(page).locator('[data-role="panneau-document"]');
  await expect(panneau.locator('[data-role="panneau-phrase"]')).toContainText('Corrigé à la main : 1 000 €');
  await expect(panneau.locator('[data-role="balance-comptes"]')).toBeVisible();
  // L'historique de la case reste accessible, par la fenêtre du crayon.
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  await expect(caseDe(page, 'Produit 1').locator('[data-action="ouvrir-historique"]')).toBeVisible();
});

test('8.7 flèches : « ‹ Document 3 sur N › » change de pièce (et la ligne éclairée), « ‹ Page 1 sur 2 › » change de page ; les deux sont distinctes', async ({ page }) => {
  await ouvrir(page, { preparer: async (faux, depose) => { await depose('bulletin', 'bulletin-1.pdf', pdfFictif(2), 2); await depose('bulletin', 'bulletin-2.pdf', pdfFictif(3), 2); } });
  await ouvrirDocuments(page);
  await fenetre(page).locator('[data-action="ouvrir-document"]').filter({ hasText: 'bulletin-1.pdf' }).click();
  const panneau = tout(page).locator('[data-role="panneau-document"]');
  await expect(panneau.locator('[data-role="panneau-position"]')).toHaveText('Document 3 sur 4');   // balances d'abord, puis les bulletins
  await expect(panneau.locator('[data-role="panneau-titre"]')).toHaveText('Bulletin de paie · bulletin-1.pdf');
  await expect(panneau.locator('[data-role="numero-page"]')).toHaveText('Page 1 sur 2');
  await expect(panneau.locator('canvas.pdf-page').first()).toBeVisible();
  await expect.poll(() => panneau.locator('canvas.pdf-page').first().evaluate((c) => c.width), { message: 'la page du PDF est dessinée' }).toBeGreaterThan(100);
  await page.waitForTimeout(400);
  await capturer(page, '8.7-panneau-pdf');
  await panneau.locator('[data-action="page-suivante"]').click();
  await expect(panneau.locator('[data-role="numero-page"]')).toHaveText('Page 2 sur 2');
  await expect(panneau.locator('[data-role="panneau-position"]')).toHaveText('Document 3 sur 4');   // la page change, pas le document
  await panneau.locator('[data-action="document-suivant"]').click();
  await expect(panneau.locator('[data-role="panneau-position"]')).toHaveText('Document 4 sur 4');
  await expect(panneau.locator('[data-role="panneau-titre"]')).toHaveText('Bulletin de paie · bulletin-2.pdf');
  await expect(panneau.locator('[data-role="numero-page"]')).toHaveText('Page 1 sur 3');
  await expect(panneau.locator('[data-action="document-suivant"]')).toBeDisabled();
  await panneau.locator('[data-action="document-precedent"]').click();
  await panneau.locator('[data-action="document-precedent"]').click();
  await expect(panneau.locator('[data-role="panneau-position"]')).toHaveText('Document 2 sur 4');
  await expect(panneau.locator('[data-role="balance-comptes"], [data-etat="excel-sans-apercu"]')).toBeVisible();
  const eclairees = tout(page).locator('table[data-role="feuille"] tr.previsionnel-eclairee');
  expect(await eclairees.count(), 'la balance ouverte éclaire les lignes qu\'elle remplit').toBeGreaterThan(0);
  await expect(eclairees.first()).toContainText('▶');
  const lus = await appels(page, 'previsionnel_lire_document');
  expect(lus.length).toBeGreaterThanOrEqual(2);   // le PDF n'est obtenu que par l'action (jamais par un lien)
  expect(await page.evaluate(() => window.__appels.filter((a) => /signed|sign|storage/i.test(a.chemin)).length)).toBe(0);
});

test('8.7 poignée : on la glisse (largeur gardée), les flèches la bougent, le tableau garde 30 % au moins', async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 'Produit 1').locator('[data-action="ouvrir-origine"]').click();
  const poignee = tout(page).locator('[data-role="separateur"]');
  await expect(poignee).toHaveAttribute('role', 'separator');
  const avant = Number(await poignee.getAttribute('aria-valuenow'));
  await poignee.focus();
  await page.keyboard.press('ArrowRight');
  expect(Number(await poignee.getAttribute('aria-valuenow'))).toBe(avant + 2);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  expect(Number(await poignee.getAttribute('aria-valuenow'))).toBe(avant - 4);
  const boite = await poignee.boundingBox();
  const duo = await tout(page).locator('[data-role="duo"]').boundingBox();
  await page.mouse.move(boite.x + 6, boite.y + 40);
  await page.mouse.down();
  await page.mouse.move(duo.x + 5, boite.y + 40, { steps: 6 });   // tout à gauche : borné à 30 %
  await page.mouse.up();
  expect(Number(await poignee.getAttribute('aria-valuenow'))).toBe(30);
  expect(await page.evaluate(() => localStorage.getItem('previsionnel.partTableau'))).toBe('30');
});

for (const choix of ['garder', 'nouveau']) test(`8.8 redépôt : un autre chiffre sur une case corrigée à la main pose la question ; sans réponse la correction reste ; la réponse « ${choix === 'garder' ? 'Garder la correction' : 'Prendre le nouveau chiffre'} » s'applique`, async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 'Produit 1').locator('[data-action="corriger"]').click();
  const champ = caseDe(page, 'Produit 1').locator('input[data-saisie="montant"]');
  await champ.fill('800');
  await champ.press('Enter');
  await expect(caseDe(page, 'Produit 1')).toContainText('800');
  await ouvrirDocuments(page);
  await fenetre(page).locator('[data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  await ajout.locator('input[data-champ="documents-previsionnel"]').setInputFiles([{ name: 'Balance fevrier v2.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: B_FEVRIER_BIS() }]);
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  await fenetre(page).locator('[data-document]').filter({ hasText: 'Balance fevrier v2.xlsx' }).locator('[data-action="garder-celui-ci"]').click();
  await fermerFenetre(page);
  const q = tout(page).locator('[data-role="questions-redepot"]');
  await expect(q).toContainText('Un nouveau document donne un autre chiffre');
  await expect(q).toContainText('Nouvelle balance');
  await expect(q).toContainText('Garder la correction (800 €)');
  expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('800');   // sans réponse, la correction reste
  await capturer(page, '8.8-redepot');
  if (choix === 'garder') {
    await q.locator('[data-action="garder-correction"]').click();
    await expect(tout(page).locator('[data-role="questions-redepot"]')).toHaveCount(0);
    expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('800');
    expect((await appels(page, 'previsionnel_repondre_question')).at(-1).reponse).toEqual({ choix: 'garder' });
  } else {
    await q.locator('[data-action="prendre-nouveau"]').click();
    await expect(tout(page).locator('[data-role="questions-redepot"]')).toHaveCount(0);
    expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).toContain('1450');   // 9 350 € de cumul fin février moins 7 900 € fin janvier
    expect(sansEspaces(await caseDe(page, 'Produit 1').innerText())).not.toContain('800');
    expect((await appels(page, 'previsionnel_repondre_question')).at(-1).reponse).toEqual({ choix: 'nouveau_chiffre' });
  }
});

test('8.9 mois validé : ajouter ou retirer demande « Rouvrir le mois » ; refuser ne change rien', async ({ page }) => {
  const faux = await ouvrir(page);
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 2 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await expect(tout(page).locator('[data-action="rouvrir-mois"]')).toBeVisible();
  await ouvrirDocuments(page);
  await fenetre(page).locator('[data-action="ajouter-documents"]').click();
  const question = page.locator('.dialogue').last();
  await expect(question.locator('h2')).toHaveText('Février 2026 est déjà validé');
  await expect(question).toContainText('Pour ajouter ou retirer un document, il faut d’abord rouvrir le mois.');
  await capturer(page, '8.9-mois-valide');
  await question.getByRole('button', { name: 'Annuler' }).click();
  expect((await appels(page, 'previsionnel_rouvrir_mois')).length).toBe(0);
  await expect(page.locator('.dialogue')).toHaveCount(1);
  await fenetre(page).locator('[data-document]').filter({ hasText: 'balance-fevrier.xlsx' }).locator('[data-action="retirer-document"]').click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Retirer', exact: true }).click();
  const encore = page.locator('.dialogue').last();
  await expect(encore.locator('h2')).toHaveText('Février 2026 est déjà validé');
  await encore.getByRole('button', { name: 'Rouvrir le mois' }).click();
  await expect.poll(async () => (await appels(page, 'previsionnel_rouvrir_mois')).length).toBe(1);
  await expect(fenetre(page).locator('[data-document]').filter({ hasText: 'balance-fevrier.xlsx' })).toHaveCount(0);
});

test('8.9 le mois d\'APRÈS est validé : retirer la balance de février dit « Mars 2026 est déjà validé » et ne modifie qu\'après « Modifier quand même »', async ({ page }) => {
  const faux = await ouvrir(page);
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 3 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await ouvrirDocuments(page);
  const rangee = () => fenetre(page).locator('div.previsionnel-document').filter({ hasText: 'balance-fevrier.xlsx' });
  await rangee().locator('[data-action="retirer-document"]').click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Retirer', exact: true }).click();
  const question = page.locator('.dialogue').last();
  await expect(question.locator('h2')).toHaveText('Mars 2026 est déjà validé');
  await question.getByRole('button', { name: 'Annuler' }).click();
  await expect(rangee()).toHaveCount(1);   // renoncer ne change rien
  await rangee().locator('[data-action="retirer-document"]').click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Retirer', exact: true }).click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Modifier quand même' }).click();
  await expect(rangee()).toHaveCount(0);
});
