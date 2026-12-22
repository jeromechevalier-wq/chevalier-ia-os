// FOU1 (22/12/2026) : « Nos contrôles » de la fiche et la liste disent (A) que le fournisseur lu est ta propre entreprise, (B) qu'une facture sans SIREN a le même numéro et le même total qu'une
// autre. Un test par critère à l'écran (le nom commence par son numéro) ; la règle elle-même : tests/achatsfactures-propre-entreprise-doublon.test.js. Ordinateur seulement. Factures de 100 €
// et noms INVENTÉS (dépôt public). Captures de recette (900 px) seulement si CAPTURES_FOU1 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { rejeter } from './_rejet.js';

const SIREN_MOI = '987654324';
const A_TOI = 'Le fournisseur lu est ta propre entreprise : facture émise par toi ?';
const DOUBLON = 'Doublon possible : même numéro et même total que la facture de Fournisseur A';
const lue = (nom, siret) => ({ source: 'texte_openrouter', modele: 'test', fournisseur: { nom, siret, siren: siret ? siret.slice(0, 9) : null, adresse: null }, destinataire: { nom: 'ENTREPRISE TEST', siret: null, siren: SIREN_MOI, adresse: null },
  numero: 'FA-100', date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, devise: 'EUR', iban: null });
const facture = (nom, siret, o = {}) => ({ fournisseur: nom, fournisseur_siren: siret ? siret.slice(0, 9) : null, numero: 'FA-100', numero_normalise: 'FA-100', date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120,
  lignes_etat: 'non_lues', lignes_somme_ht: null, iban_normalise: null, extraction_erreur: null, extraction: lue(nom, siret), ...o });
// a1 : le fournisseur lu porte le SIRET de l'espace ; a4 : la copie sans SIREN de h1, qui compte.
const RETOUCHES = { a1: facture('Société lue', '98765432400019', { numero: 'V-7', numero_normalise: 'V-7' }), a4: facture('Fournisseur B', null), h1: facture('Fournisseur A', '73282932000074') };

async function demarrer(page, route) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'ENTREPRISE TEST', siren: SIREN_MOI, adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await poserFauxReseau(page, { toutesAValider: true, retouches: RETOUCHES });
  await connecter(page, undefined, { route });
}
const ligne = (page, id) => page.locator(`#nos-controles li[data-controle="${id}"]`);
async function capturer(page, nom, cible) {
  if (!process.env.CAPTURES_FOU1) return;
  await cible.scrollIntoViewIfNeeded();
  const b = await cible.boundingBox();
  await page.screenshot({ path: `${process.env.CAPTURES_FOU1}/${nom}.png`, animations: 'disabled', clip: { x: Math.max(0, Math.min(b.x - 16, 540)), y: Math.max(0, b.y - 16), width: 900, height: Math.min(b.height + 32, 900 - Math.max(0, b.y - 16)) } });
}

test('FO-1 fiche : « ta propre entreprise » en orange sur la ligne « SIRET du fournisseur » ; FO-17 rejet « Ce n’est pas une facture »', async ({ page }) => {
  await demarrer(page, 'achatsfactures/examiner/a1');
  await expect(ligne(page, 'siret')).toHaveAttribute('data-etat', 'alerte');
  await expect(ligne(page, 'siret').locator('.controle-phrase')).toHaveText(A_TOI);
  await capturer(page, 'A-propre-entreprise-apres', page.locator('#nos-controles'));
  const fenetre = await rejeter(page, { zone: page.locator('[data-bloc="decision"]'), motif: 'pas_une_facture', phrase: '', valider: false });
  await capturer(page, 'C-fenetre-rejet', fenetre);
  await fenetre.getByRole('button', { name: 'Rejeter la facture' }).click();
  await expect.poll(() => page.evaluate(() => window.__faux.rejetsRecus?.[0])).toMatchObject({ facture_id: 'a1', motif_type: 'pas_une_facture' });
});

test('FO-8 fiche : « même numéro et même total » en orange sur la ligne « Doublon » ; FO-17 rejet « Doublon » : l’autre facture part comme original', async ({ page }) => {
  await demarrer(page, 'achatsfactures/examiner/a4');
  await expect(ligne(page, 'doublon')).toHaveAttribute('data-etat', 'alerte');
  // Acquitter 2 (dessins pages 11 et 11b) : la phrase est suivie du lien vers l'autre facture.
  await expect(ligne(page, 'doublon').locator('.controle-phrase')).toHaveText(`${DOUBLON} Ouvrir l’autre facture`);
  await expect(ligne(page, 'doublon').locator('[data-role="autre-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/h1$/);
  await capturer(page, 'B-doublon-sans-siren-apres', page.locator('#nos-controles'));
  await rejeter(page, { zone: page.locator('[data-bloc="decision"]'), motif: 'doublon', phrase: '' });
  await expect.poll(() => page.evaluate(() => window.__faux.rejetsRecus?.[0])).toMatchObject({ facture_id: 'a4', motif_type: 'doublon', original_id: 'h1' });
});
