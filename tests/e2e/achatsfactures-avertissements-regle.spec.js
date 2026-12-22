// A17 (règle d'un fournisseur de gros œuvre, 22/12/2026) : les deux avertissements donnés par la lecture d'une règle de fournisseur ont leur phrase dans « Détail des contrôles ».
// Avant ce changement, un code inconnu de l'écran était INVISIBLE : la capture « avant » est faite avec un code inconnu (exactement ce que l'écran d'avant montrait pour ces deux codes).
// Ordinateur seulement. Captures en mode clair ET sombre dans captures/achatsfactures-avertissements-regle/ (non commitées). Faux réseau : _faux-reseau-factures.js ; aucune donnée réelle.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau, LIGNES_TABLE } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-avertissements-regle/', import.meta.url));

/** Les factures d'essai, plus trois factures justes d'un fournisseur à part, chacune avec un avertissement de lecture : un code inconnu, puis les deux nouveaux. */
const factures = () => {
  const lignes = LIGNES_TABLE();
  const modele = lignes.find((l) => l.id === 'a12');
  const autre = { ...modele, iban_normalise: null, fournisseur: 'Maconnerie Exemple', fournisseur_siren: '500000047', lignes_etat: 'lues', lignes_somme_ht: 100,
    extraction: { ...modele.extraction, iban: null, lecture: 'ia', regle_fournisseur: 'exemple', fournisseur: { ...modele.extraction.fournisseur, nom: 'Maconnerie Exemple', siret: '50000004700018', siren: '500000047' } } };
  const avec = (id, numero, code) => ({ ...autre, id, numero, numero_normalise: numero, extraction: { ...autre.extraction, numero, avertissements: [code] } });
  lignes.push(avec('av0', 'ME-10', 'code_inconnu_essai'), avec('av1', 'ME-11', 'annulee_remplacee'), avec('av2', 'ME-12', 'relecture_scan_non_retenue'));
  return lignes;
};

async function ouvrir(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'ENTREPRISE TEST', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await poserFauxReseau(page, { factures: factures(), nbLignes: { a1: 3, a12: 1, av0: 1, av1: 1, av2: 1 } });
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
}
async function deuxCaptures(page, zone, nom) {
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(async () => {
      await zone.scrollIntoViewIfNeeded({ timeout: 2000 });
      await zone.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, animations: 'disabled', timeout: 3000 });
    }).toPass({ timeout: 15000 });
  }
}

test('A17-e2e-1 avant : un code inconnu de l\'écran ne dit rien (ce que l\'écran montrait pour ces deux codes)', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="av0"]');
  await expect(ligne).toBeVisible();
  await expect(ligne).not.toContainText('annulé et remplacé');
  await deuxCaptures(page, ligne, 'A17-avant-code-inconnu');
});

test('A17-e2e-2 « annulé et remplacé » : la phrase est écrite dans le détail des contrôles', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="av1"]');
  await expect(ligne).toBeVisible();
  await expect(ligne.locator('td[data-role="pourquoi"]')).toContainText('la facture porte la mention manuscrite « annulé et remplacé » : vérifier la version à garder');
  await deuxCaptures(page, ligne, 'A17-apres-annulee-remplacee');
});

test('A17-e2e-3 relecture non retenue : la phrase est écrite dans le détail des contrôles', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="av2"]');
  await expect(ligne).toBeVisible();
  await expect(ligne.locator('td[data-role="pourquoi"]')).toContainText('relecture avec la règle du fournisseur non retenue : la première lecture est gardée');
  await deuxCaptures(page, ligne, 'A17-apres-relecture-non-retenue');
});
