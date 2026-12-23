// Contrôles 1 (22/12/2026) : « obligatoire ou non », dans la liste des factures (page à vues, colonnes « Contrôles » et « Détail des contrôles »). Ordinateur seulement.
// CO-1 : une information obligatoire qui manque est un point ORANGE ; CO-12 et CO-17 : une facture pas lue n'est plus un point, sa case dit « – ⓘ » avec la phrase du problème ;
// CO-8 / CO-13 : une facture où seul l'IBAN est gris (information pas obligatoire) est verte. Captures en mode clair ET sombre dans
// captures/achatsfactures-controles-obligatoires/ (non commitées). Faux réseau : _faux-reseau-factures.js ; aucune donnée réelle.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau, LIGNES_TABLE } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-controles-obligatoires/', import.meta.url));

/** Les factures d'essai, plus une facture dont le TTC n'est pas lu (« ttc1 ») et une facture verte sans IBAN (« vert1 »), d'un fournisseur à part. */
const factures = () => {
  const lignes = LIGNES_TABLE();
  const modele = lignes.find((l) => l.id === 'a12');
  const autre = { ...modele, iban_normalise: null, fournisseur: 'Menuiserie Exemple', fournisseur_siren: '500000047', lignes_etat: 'lues', lignes_somme_ht: 100,
    extraction: { ...modele.extraction, iban: null, fournisseur: { ...modele.extraction.fournisseur, nom: 'Menuiserie Exemple', siret: '50000004700018', siren: '500000047' } } };
  lignes.push({ ...autre, id: 'vert1', numero: 'ME-1', numero_normalise: 'ME-1', extraction: { ...autre.extraction, numero: 'ME-1' } });
  lignes.push({ ...autre, id: 'ttc1', numero: 'ME-2', numero_normalise: 'ME-2', montant_ttc: null, extraction: { ...autre.extraction, numero: 'ME-2', montant_ttc: null } });
  return lignes;
};

async function ouvrir(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'ENTREPRISE TEST', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await poserFauxReseau(page, { factures: factures(), nbLignes: { a1: 3, a12: 1, vert1: 1, ttc1: 1 },
    agences: [{ id: 'ag-me', fournisseur_id: 'fo-me', siret: '50000004700018', nom_agence: 'Agence 1', ville: null, actif: true, fusionne_dans: null }] }); // B1a : l'agence est obligatoire, ici proposée par le SIRET
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
}
/** La même zone, en mode clair puis sombre (règle du 02/12/2026 : lisible dans les deux). */
async function deuxCaptures(page, zone, nom) {
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    // La liste peut se redessiner une fois (lecture des analyses, puis des lignes) : on réessaie, comme achatsfactures-non-facture.spec.js.
    await expect(async () => {
      await zone.scrollIntoViewIfNeeded({ timeout: 2000 });
      await zone.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, animations: 'disabled', timeout: 3000 });
    }).toPass({ timeout: 15000 });
  }
}

test('CO-e2e-1 TTC non lu : point ORANGE « À vérifier · Total de la facture : HT, TVA ou TTC non lu : obligatoire » (CO-1)', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="ttc1"]');
  await expect(ligne).toBeVisible();
  const detail = ligne.locator('td[data-role="pourquoi"] .pourquoi-ligne').first();
  await expect(detail).toHaveAttribute('data-niveau', 'orange');
  await expect(detail).toContainText('À vérifier · Total de la facture : HT, TVA ou TTC non lu : obligatoire');
  await deuxCaptures(page, ligne, 'CO1-ttc-non-lu-orange');
});

test('CO-e2e-2 facture pas lue : aucun point, la case dit « – ⓘ » et sa bulle donne la phrase du problème, « Facture non analysée » (CO-12, CO-17 ; relecture Fable)', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="a4"]');
  await expect(ligne).toBeVisible();
  const detail = ligne.locator('td[data-role="pourquoi"]');
  await expect(detail.locator('.pourquoi-ligne')).toHaveCount(0);
  await expect(detail.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(detail.locator('button[data-role="info"]')).toHaveAttribute('aria-label', /Facture non analysée/); // « Facture pas encore lue » : seulement pendant la lecture différée
  await deuxCaptures(page, ligne, 'CO12-pas-lue-gris');
});

test('CO-e2e-3 seul l’IBAN est gris (information pas obligatoire) : facture verte, aucun point (CO-8, CO-13)', async ({ page }) => {
  await ouvrir(page);
  const ligne = page.locator('tr[data-facture="vert1"]');
  await expect(ligne).toBeVisible();
  await expect(ligne.locator('td[data-role="pourquoi"] .pourquoi-ligne')).toHaveCount(0);
  await expect(ligne.locator('td[data-role="pourquoi"] button[data-role="info"]')).not.toHaveAttribute('aria-label', /pas encore lue|recharge la page/);
  await expect(ligne).not.toContainText('Rien de spécial');
  await deuxCaptures(page, ligne, 'CO13-iban-gris-vert');
});
