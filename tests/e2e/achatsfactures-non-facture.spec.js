// A13 (14/12/2026) : un document qui n'est clairement pas une facture (ni numéro, ni montant, ni fournisseur, aucune ligne) montre UNE ligne grise explicative avec son ⓘ,
// dans la liste (colonne « Détail des contrôles », pastille) et dans l'écran Examiner (« Nos contrôles »), sans alerte rouge ni orange ; il reste visible et traitable. Ordinateur seulement.
// Une capture par critère dans captures/achatsfactures-non-facture/ (non commitées). Faux réseau : _faux-reseau-factures.js ; aucune donnée réelle.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau, LIGNES_TABLE } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-non-facture/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const PHRASE = /ne semble pas être une facture/;

/** Les factures d'essai plus un document sans rien de facture. */
const avecDocument = () => {
  const lignes = LIGNES_TABLE();
  const modele = lignes.find((l) => l.id === 'h1');
  lignes.push({ ...modele, id: 'nf1', numero: null, numero_normalise: null, fournisseur: null, fournisseur_siren: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, type_document: 'facture', lignes_etat: 'non_lues', lignes_somme_ht: null,
    statut: 'a_valider', extraction_erreur: null, archivee_le: null, iban_normalise: null,
    extraction: { source: 'texte_openrouter', fournisseur: { nom: null, siret: null, siren: null, adresse: null }, destinataire: { nom: null }, numero: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, iban: null } });
  return lignes;
};

async function ouvrir(page, route) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { factures: avecDocument() });
  await connecter(page, undefined, { route });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('N-e2e-1 la liste : le document est présent, sa case « Détail des contrôles » est UNE ligne grise avec son ⓘ, aucune alerte', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/dev');
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  const ligne = page.locator('tr[data-facture="nf1"]');
  await expect(ligne).toBeVisible();
  const c = ligne.locator('td[data-role="pourquoi"]');
  await expect(c.locator('[data-role="non-facture"]')).toContainText(PHRASE);
  await expect(c.locator('[data-niveau]')).toHaveCount(0);
  await expect(c.locator('[data-role="info"], .info-bulle, button').first()).toBeVisible();
  await expect(async () => { await ligne.scrollIntoViewIfNeeded(); }).toPass(); // la liste peut se redessiner une fois : on réessaie
  await capturer(page, 'N1-liste');
});
