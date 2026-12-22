// Règle « interim » (22/12/2026) : les blocs « une personne, une semaine » d'une facture d'intérim, à l'écran : tableau des lignes, étape « Chantiers », et la phrase d'un bloc douteux.
// Aucun réseau réel (faux réseau : _faux-affectation.js) ; tout est INVENTÉ (personnes, chantiers, 100 € par ligne). « avant » = la même facture sans blocs rangés, comme les lectures d'avant la règle.
// Captures dans tests/e2e/captures/achatsfactures-interim/ (non commitées), 900 px de large, la barre latérale rognée.
import { fileURLToPath } from 'node:url';
import { test, expect, attendreCalme } from './outils.js';
import { factures, LIGNES, ouvrirFiche, etape, ouvrirEtape } from './_faux-affectation.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-interim/', import.meta.url));
async function capturer(page, nom, cible) {
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  await page.setViewportSize({ width: x + 900, height: 900 });
  await attendreCalme(page, 300, 4000);
  await cible.evaluate((el) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: 'start' }); });
  await attendreCalme(page, 200, 2000);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}

const bloc = (interimaire, semaine, premiere_ligne, derniere_ligne, chantier) => ({ type: 'INT', numero: `${semaine} ${interimaire}`, date: null, commande: null, ...(chantier ? { chantier } : {}), premiere_ligne, derniere_ligne,
  interimaire, qualification: 'COFFREUR N2 COEF 185', semaine, contrat: '0001', heures: 10, total_ht: (derniere_ligne - premiere_ligne + 1) * 100 });
const BLOCS = [bloc('DUPONT MARTIN', '2026.10', 1, 4, 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01'), bloc('DUPONT MARTIN', '2026.11', 5, 8, 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01'), bloc('DURAND LUC', '2026.11', 9, 13, null)];
const LIBELLES = ['Hrs normales (02-06/03)', 'Prime de trajet', 'Indemnité repas', 'Prime outillage'];
const lignes = LIGNES.af1.map((l, i) => ({ ...l, reference_fournisseur: null, designation: LIBELLES[i % 4], quantite: 10, unite: null, prix_unitaire_ht: 10 }));
const options = (bons, avertissements = []) => ({ bons, lignes: { ...LIGNES, af1: lignes },
  factures: factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, lecture: 'ia', regle_fournisseur: bons.length ? 'interim' : null, bons, avertissements } } : f)) });

test('I11-e2e-0 avant : sans blocs rangés, une liste de lignes sans personne ni semaine', async ({ page }) => {
  await ouvrirFiche(page, 'af1', options([]));
  const carte = page.locator('[data-bloc="lignes"]');
  await expect(carte).toContainText('Hrs normales (02-06/03)');
  await expect(carte).not.toContainText('DUPONT MARTIN');
  await capturer(page, 'I11-avant-lignes', carte);
  await ouvrirEtape(page);
  await expect(etape(page).locator('tr[data-role="bon"]')).toHaveCount(0);
  await capturer(page, 'I11-avant-chantiers', etape(page));
});

test('I11-e2e-1 tableau des lignes : un titre par bloc, la personne, la semaine, le chantier imprimé ; jamais « BL n° »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', options(BLOCS));
  const carte = page.locator('[data-bloc="lignes"]');
  await expect(carte).toContainText('DUPONT MARTIN · semaine 2026.10 · Chantier : RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01');
  await expect(carte).toContainText('DUPONT MARTIN · semaine 2026.11');
  await expect(carte).toContainText('DURAND LUC · semaine 2026.11');
  await expect(carte).not.toContainText('BL n°');
  await capturer(page, 'I11-apres-lignes', carte);
});

test('I11-e2e-2 étape « Chantiers » : une rangée par bloc, même titre, le chantier reste à choisir (rien n\'est choisi d\'office)', async ({ page }) => {
  await ouvrirFiche(page, 'af1', options(BLOCS));
  await ouvrirEtape(page);
  const rangees = etape(page).locator('tr[data-role="bon"]');
  await expect(rangees).toHaveCount(3);
  await expect(rangees.first()).toContainText('DUPONT MARTIN · semaine 2026.10');
  await expect(rangees.last()).toContainText('DURAND LUC · semaine 2026.11');
  await expect(rangees.last()).not.toContainText('Chantier :');
  await expect(etape(page)).not.toContainText('BL n°');
  await expect(rangees.first().locator('[data-role="case-ou"]')).toContainText(/choisir/i);
  await capturer(page, 'I11-apres-chantiers', etape(page));
});

test('I13-e2e-1 blocs non rangés : la phrase est écrite dans les contrôles de la fiche', async ({ page }) => {
  await ouvrirFiche(page, 'af1', options([], ['blocs_incoherents']));
  await expect(page.locator('[data-role="examiner"]')).toContainText('blocs de la facture non rangés');
  await capturer(page, 'I13-phrase', page.getByText('blocs de la facture non rangés').first());
});
