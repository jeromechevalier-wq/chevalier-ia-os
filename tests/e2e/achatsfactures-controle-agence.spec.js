// B1a (22/12/2026) : « Agence du fournisseur non choisie : obligatoire », sur la fiche et dans la liste des factures. Ordinateur seulement. Un test par critère.
// Faux réseau : _faux-affectation.js (fiche) et _faux-reseau-factures.js (liste) ; données inventées : « Fournisseur A », « Agence 1 », 100 €. Le calcul : tests/achatsfactures-controle-agence.test.js.
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { factures, ouvrirFiche, ronds } from './_faux-affectation.js';
import { FICHE, poserFauxReseau, LIGNES_TABLE } from './_faux-reseau-factures.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const SIREN_A = '500000005';
const FICHES = [{ id: 'fo-a', siren: SIREN_A, nom: 'Fournisseur A', statut: 'actif' }];
// Sans SIRET ni ville : aucune agence n'est proposée d'après la facture.
const AGENCES = [1, 2].map((n) => ({ id: `ag-${n}`, fournisseur_id: 'fo-a', siret: null, nom_agence: `Agence ${n}`, ville: null, actif: true, fusionne_dans: null }));
const PHRASE = 'Agence du fournisseur non choisie : obligatoire';
const BULLE = 'Cette facture ne compte pas dans les prix et les budgets tant que l’agence du fournisseur n’est pas choisie. Choisis-la dans la case « Agence » de « La facture ».';

const nombre = (page) => ronds(page).locator('[data-rond="controles"] [data-role="nombre-controles"]');
const ligneAgence = (page) => page.locator('[data-bloc="controles"] li.controle', { hasText: 'Agence du fournisseur' });
const ouvrir = async (page, id = 'af1', options = {}) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await ouvrirFiche(page, id, { agences: AGENCES, fiches: FICHES, ...options });
};
const ouvrirCarte = async (page) => {
  if (await page.locator('[data-bloc="controles"]').count() === 0) await ronds(page).locator('[data-rond="controles"]').click();
  await expect(page.locator('[data-bloc="controles"]')).toBeVisible();
};

test('AG-1 AG-2 sans agence : point orange avec sa phrase et sa bulle, « 1 à vérifier » ; choisir dans la case « Agence » : vert, « 0 à vérifier », sans recharger ni écrire', async ({ page }) => {
  await ouvrir(page);
  await expect(nombre(page)).toHaveText(/^\s*1 à vérifier$/);
  await expect(ligneAgence(page)).toHaveAttribute('data-etat', 'alerte');
  await expect(ligneAgence(page).locator('.controle-phrase')).toContainText(PHRASE);
  await expect(ligneAgence(page).locator('.bulle-info')).toHaveText(BULLE);
  // « Ta décision » : ni « Enregistrer l'agence malgré les alertes », ni motif (il ne débloquerait rien) ; « Enregistrer l'agence » est grisé et la phrase dit de choisir l'agence.
  const decision = page.locator('[data-bloc="decision"]');
  await expect(decision.locator('[data-action="accepter"]')).toHaveText(/^\s*Enregistrer l’agence\s*$/);
  await expect(decision.locator('[data-action="accepter"]')).toBeDisabled();
  await expect(decision.locator('[data-role="aide-accepter"]')).toBeVisible();
  await expect(decision.locator('[data-role="alertes-decision"], [data-champ="motif-acceptation"]')).toHaveCount(0);
  const champ = page.locator('[data-bloc="champs"]').getByRole('combobox', { name: 'Agence du fournisseur' });
  await champ.click();
  await page.getByRole('option', { name: /Agence 1/ }).first().click();
  await expect(ligneAgence(page)).toHaveAttribute('data-etat', 'ok');
  await expect(ligneAgence(page).locator('.controle-phrase')).toHaveText('Agence : Fournisseur A · Agence 1');
  await expect(nombre(page)).toHaveText('0 à vérifier');
  await expect(decision.locator('[data-action="accepter"]')).toBeEnabled();
  // La carte ouverte reste à sa place, une seule fois ; les boutons des étapes marchent toujours.
  await expect(page.locator('[data-bloc="controles"]')).toHaveCount(1);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/') && /agence|accepter/.test(a.chemin)).length)).toBe(0);
  await ronds(page).locator('[data-rond="controles"]').click();
  await expect(page.locator('[data-bloc="controles"]')).toHaveCount(0);
});

test('AG-3 agence proposée d’après la facture (une seule agence) : ligne verte, aucun point', async ({ page }) => {
  await ouvrir(page, 'af1', { agences: [AGENCES[0]] });
  await expect(nombre(page)).toHaveText('0 à vérifier');
  await ouvrirCarte(page);
  await expect(ligneAgence(page).locator('.controle-phrase')).toHaveText('Agence : Fournisseur A · Agence 1');
});

test('AG1a AG-10 SIRET lu à la clé fausse, une seule agence (au SIRET différent) : case « Agence » remplie, ligne « Agence » verte ; « SIRET … invalide » reste rouge', async ({ page }) => {
  const f = factures().find((x) => x.id === 'af3'); // 100 € HT
  const juste = f.extraction.fournisseur.siret;
  const faux = juste.slice(0, 13) + String((+juste[13] + 1) % 10);
  await ouvrir(page, 'af3', { agences: [{ ...AGENCES[0], siret: juste }], factures: [{ ...f, extraction: { ...f.extraction, fournisseur: { ...f.extraction.fournisseur, siret: faux, siren: null } } }] });
  await expect(page.locator('[data-bloc="champs"]').getByRole('combobox', { name: 'Agence du fournisseur' })).toHaveValue(/Agence 1/);
  await ouvrirCarte(page);
  await expect(ligneAgence(page)).toHaveAttribute('data-etat', 'ok');
  const siret = page.locator('[data-bloc="controles"] li.controle', { hasText: 'SIRET du fournisseur' });
  await expect(siret).toHaveAttribute('data-etat', 'anomalie');
  await expect(siret).toContainText(`SIRET ${faux} invalide`);
});

test('AG-7 facture rejetée ou qui compte, sans agence : aucune ligne « Agence du fournisseur », aucun point', async ({ page }) => {
  await ouvrir(page, 'af5');
  await ouvrirCarte(page);
  await expect(page.locator('[data-bloc="controles"] li.controle').first()).toBeVisible();
  await expect(ligneAgence(page)).toHaveCount(0);
});

/** La liste (page à vues, colonne « Détail des contrôles ») : « sans1 » sans agence, « avec1 » avec son agence en base. */
async function ouvrirListe(page, options = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  const lignes = LIGNES_TABLE();
  const modele = factures().find((f) => f.id === 'af1');
  const base = { ...lignes.find((l) => l.id === 'a12'), fournisseur: 'Fournisseur A', fournisseur_siren: SIREN_A, iban_normalise: null, lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100, montant_tva: 20, montant_ttc: 120 };
  const extraction = { ...base.extraction, iban: null, montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur: { ...modele.extraction.fournisseur, nom: 'Fournisseur A' } };
  lignes.push({ ...base, id: 'sans1', numero: 'FA-1', numero_normalise: 'FA-1', date_facture: '2026-11-03', extraction: { ...extraction, numero: 'FA-1', date_facture: '2026-11-03' } });
  lignes.push({ ...base, id: 'avec1', numero: 'FA-2', numero_normalise: 'FA-2', date_facture: '2026-11-19', etablissement_id: 'ag-2', extraction: { ...extraction, numero: 'FA-2', date_facture: '2026-11-19' } });
  await poserFauxReseau(page, { factures: lignes, nbLignes: { sans1: 1, avec1: 1 }, agences: AGENCES, fiches: FICHES, ...options });
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
}

test('AG-5 la liste : le point « Agence » de la facture sans agence, rien pour celle qui en a une ; les agences lues une seule fois', async ({ page }) => {
  await ouvrirListe(page);
  const detail = page.locator('tr[data-facture="sans1"] td[data-role="pourquoi"]');
  await expect(detail.locator('.pourquoi-ligne', { hasText: PHRASE })).toHaveAttribute('data-niveau', 'orange');
  await expect(page.locator('tr[data-facture="avec1"]')).toBeVisible();
  await expect(page.locator('tr[data-facture="avec1"] td[data-role="pourquoi"]')).not.toContainText('Agence du fournisseur');
  const lectures = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/etablissements_fournisseur').length);
  const listes = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.select === 'id,extraction').length);
  expect(lectures).toBeLessThanOrEqual(listes);
});
