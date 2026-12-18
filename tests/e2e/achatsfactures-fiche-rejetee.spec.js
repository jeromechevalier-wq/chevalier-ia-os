// Spec 10, PR 10d (17/12/2026) : l'étiquette d'état de la fiche (etatAffiche), la fiche d'une facture rejetée (bandeau rouge, cases grisées), la fenêtre « Annuler le rejet »
// et la fin d'« Archiver / Désarchiver » sur la fiche (critères C8 à C12, dessin 3 validé le 15/12/2026).
// Faux réseau : celui des onglets (_faux-reseau-factures-onglets.js), avec les vues `factures_etat_ia` (104) et `factures_rejets` (113) en petit. Données inventées (dépôt public) ; captures jamais commitées.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/achatsfactures-fiche-rejetee/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
/** Capture de 900 px de large, barre latérale rognée (ou d'un seul élément : la fenêtre). */
async function capturer(page, nom, element = null) {
  if (element) { await element.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); return; }
  const gauche = await page.evaluate(() => { const m = document.querySelector('.menu, nav.menu, #menu'); return m ? Math.round(m.getBoundingClientRect().right) : 0; });
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: gauche, y: 40, width: 900, height: 860 } });
}

const QUI = 'test@exemple.example';
/** Démarre sur la liste, prépare les fausses tables (`preparer` tourne dans la page), puis ouvre la fiche `id`. */
async function demarrer(page, id, preparer = null, arg = null, optionsReseau = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, ...optionsReseau });
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect.poll(() => page.evaluate(() => !!window.__faux)).toBe(true);
  if (preparer) await page.evaluate(preparer, arg);
  await aller(page, `achatsfactures/examiner/${id}`);
  await attendreFiche(page, id);
}
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
async function attendreFiche(page, id) {
  await expect(page).toHaveURL(new RegExp(`examiner/${id}$`));
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const decision = (page) => page.locator('[data-bloc="decision"]');
const etiquette = (page) => page.locator('.page-examiner [data-role="statut"]');
const bandeau = (page) => page.locator('[data-role="bandeau-rejet"]');
const uneCase = (page, cle) => page.locator(`[data-role="cases-rejetees"] [data-case="${cle}"]`);
const faux = (page, f, arg) => page.evaluate(f, arg);
const statut = (page, id) => page.evaluate((i) => window.__faux.factures.find((f) => f.id === i).statut, id);
/** h2 (rejetée) avec un auteur et, au besoin, une ligne de la vue des rejets. */
const rejetDe = (ligne) => ({ facture_id: 'h2', motif_type: null, motif_refus: null, original_id: null, original_numero: null, rejetee_le: '2026-12-15T10:12:00Z', rejetee_par: QUI, ...ligne });
const poserRejet = ({ ligne, facture }) => {
  Object.assign(window.__faux.factures.find((f) => f.id === 'h2'), { decide_par: 'test@exemple.example', ...(facture ?? {}) });
  if (ligne) window.__faux.rejets = [ligne];
};

test('C8 l’étiquette d’état en tête de la fiche est le mot de etatAffiche : À traiter, En cours, Traitée, Rejetée (elle remplace les deux anciens badges)', async ({ page }) => {
  await demarrer(page, 'a1', () => { window.__faux.etatsIa = { a14: { cases_decidees: 1 }, h1: { cases_decidees: 2 } }; });
  await expect(etiquette(page)).toHaveText('À traiter');
  await expect(etiquette(page)).toHaveClass(/badge-attention/);
  await capturer(page, 'C8-etat-a-traiter');
  await aller(page, 'achatsfactures/examiner/a14');
  await attendreFiche(page, 'a14');
  await expect(etiquette(page)).toHaveText('En cours');
  await expect(etiquette(page)).toHaveClass(/badge-info/);
  await capturer(page, 'C8-etat-en-cours');
  await aller(page, 'achatsfactures/examiner/h1');
  await attendreFiche(page, 'h1');
  await expect(etiquette(page)).toHaveText('Traitée');
  await expect(etiquette(page)).toHaveClass(/badge-succes/);
  // Le second badge (bloc « Décision ») dit le même mot, sans « malgré alerte ».
  await expect(decision(page).locator('[data-role="decision-prise"] .badge')).toHaveText('Traitée');
  await capturer(page, 'C8-etat-traitee');
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(etiquette(page)).toHaveText('Rejetée');
  await expect(etiquette(page)).toHaveClass(/badge-retard/);
  await capturer(page, 'C8-etat-rejetee');
  // Aucun des anciens mots dans l'en-tête ni dans la décision.
  for (const mot of ['À valider', 'Acceptée', 'Refusée']) await expect(page.locator('.page-examiner .compteur-liste, [data-bloc="decision"]').getByText(mot, { exact: true })).toHaveCount(0);
});

test('C8 repli : base sans la vue de l’état, ou lecture en panne : le mot tiré du statut seul (jamais « En cours », jamais une case vide)', async ({ page }) => {
  await demarrer(page, 'a14'); // vue absente (404) : a14 aurait une case décidée, on ne peut pas le savoir
  await expect(etiquette(page)).toHaveText('À traiter');
  await aller(page, 'achatsfactures/examiner/h1');
  await attendreFiche(page, 'h1');
  await expect(etiquette(page)).toHaveText('Traitée');
  await faux(page, () => { window.__faux.etatsIa = { a14: { cases_decidees: 1 } }; window.__faux.etatIaEnPanne = true; });
  await aller(page, 'achatsfactures/examiner/a14');
  await attendreFiche(page, 'a14');
  await expect(etiquette(page)).toHaveText('À traiter');
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(etiquette(page)).toHaveText('Rejetée');
  await capturer(page, 'C8-repli-vue-en-panne');
});

test('C9 doublon avec original : le bandeau rouge dit le motif, l’auteur, la date, l’original gardé (lien vers sa fiche) et « Explication : – ⓘ »', async ({ page }) => {
  await demarrer(page, 'h2', poserRejet, { ligne: rejetDe({ motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'h9', original_numero: 'FA-2026-0300' }) });
  await expect(bandeau(page).locator('[data-role="rejet-titre"]')).toHaveText(`Rejetée : Doublon, par Test le 15/12/2026.`);
  await expect(bandeau(page).locator('[data-role="rejet-titre"] svg')).toHaveCount(1); // la croix accompagne le mot (la couleur n'est jamais seule)
  const original = bandeau(page).locator('[data-role="rejet-original"]');
  await expect(original).toHaveText('Original gardé : facture FA-2026-0300');
  await expect(original.locator('a')).toHaveAttribute('href', /examiner\/h9$/);
  const explication = bandeau(page).locator('[data-role="rejet-explication"]');
  await expect(explication).toContainText('Explication : –');
  await expect(explication.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Aucune explication écrite au moment du rejet\./);
  await expect(bandeau(page).locator('[data-action="annuler-rejet"]')).toHaveText('Annuler le rejet');
  // Le bandeau est tout en haut de la colonne de droite, avant « La facture ».
  const hautBandeau = (await bandeau(page).boundingBox()).y;
  const hautFacture = (await page.locator('[data-bloc="champs"]').boundingBox()).y;
  expect(hautBandeau).toBeLessThan(hautFacture);
  await capturer(page, 'C9-doublon-avec-original');
  await capturer(page, 'C9-doublon-avec-original-colonne', decision(page));
  await original.locator('a').click();
  await attendreFiche(page, 'h9');
});

test('C9 ancien refus en texte libre (sans motif) : « Rejetée, par … le … » puis son texte en explication ; aucun motif deviné, pas d’« Original gardé »', async ({ page }) => {
  await demarrer(page, 'h2', poserRejet, { ligne: rejetDe({ motif_type: null, motif_refus: 'Doublon de la facture du mois dernier, vu avec le fournisseur.', rejetee_le: '2026-11-09T16:20:00Z' }) });
  await expect(bandeau(page).locator('[data-role="rejet-titre"]')).toHaveText(`Rejetée, par Test le 09/11/2026.`);
  await expect(bandeau(page).locator('[data-role="rejet-explication"]')).toHaveText('Explication : Doublon de la facture du mois dernier, vu avec le fournisseur.');
  await expect(bandeau(page).locator('[data-role="rejet-original"]')).toHaveCount(0);
  await expect(bandeau(page).locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await capturer(page, 'C9-ancien-refus');
  await capturer(page, 'C9-ancien-refus-colonne', decision(page));
  // La vue des rejets ne rend rien (base d'avant, lecture en panne) : la fiche lit la facture seule, de la même façon.
  await faux(page, () => { window.__faux.rejets = []; });
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreFiche(page, 'a1');
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(bandeau(page).locator('[data-role="rejet-titre"]')).toContainText(`Rejetée, par Test le `);
  await expect(bandeau(page).locator('[data-role="rejet-explication"]')).toHaveText('Explication : Doublon.');
});

test('C9 sans explication : « Explication : – ⓘ » et sa bulle ; avec une phrase : la phrase seule, sans le libellé du motif', async ({ page }) => {
  await demarrer(page, 'h2', poserRejet, { ligne: rejetDe({ motif_type: 'pas_une_facture', motif_refus: 'Ce n\'est pas une facture' }) });
  await expect(bandeau(page).locator('[data-role="rejet-titre"]')).toHaveText(`Rejetée : Ce n’est pas une facture, par Test le 15/12/2026.`);
  const explication = bandeau(page).locator('[data-role="rejet-explication"]');
  await expect(explication.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await explication.locator('[data-role="info"]').hover();
  await expect(explication.locator('.bulle-info')).toBeVisible();
  await expect(explication.locator('.bulle-info')).toHaveText('Aucune explication écrite au moment du rejet.');
  await expect(bandeau(page).locator('[data-role="rejet-original"]')).toHaveCount(0);
  await capturer(page, 'C9-sans-explication');
  await capturer(page, 'C9-sans-explication-colonne', decision(page));
  await faux(page, (l) => { window.__faux.rejets = [l]; }, rejetDe({ motif_type: 'fraude', motif_refus: 'Fraude : IBAN inconnu du fournisseur, facture de 100,00 €.' }));
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreFiche(page, 'a1');
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(bandeau(page).locator('[data-role="rejet-titre"]')).toHaveText(`Rejetée : Fraude, par Test le 15/12/2026.`);
  await expect(explication).toHaveText('Explication : IBAN inconnu du fournisseur, facture de 100,00 €.');
});

test('C10 les cases « Agence du fournisseur » et « Chantier » sont grisées, « non modifiable » : « – ⓘ » sans valeur, la valeur gardée sinon ; le reste de la fiche ne change pas', async ({ page }) => {
  await demarrer(page, 'h2', poserRejet, { ligne: rejetDe({ motif_type: 'erreur', motif_refus: 'Erreur : mauvais montant.' }) });
  for (const [cle, titre] of [['agence', 'Agence du fournisseur'], ['chantier', 'Chantier']]) {
    await expect(uneCase(page, cle).locator('h2')).toHaveText(`${titre} non modifiable`);
    await expect(uneCase(page, cle).locator('[data-role="non-modifiable"]')).toHaveText('non modifiable');
    await expect(uneCase(page, cle).locator('[data-role="valeur-gardee"] [data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(uneCase(page, cle).locator('[data-role="info"]')).toHaveAttribute('aria-label', /Facture rejetée : rien à affecter\. « Annuler le rejet » la remet dans la liste\./);
  }
  // Rien ne se saisit ni ne se décide dans ces cases ; le reste de la fiche est là, comme avant.
  await expect(decision(page).locator('input, select, textarea')).toHaveCount(0);
  await expect(decision(page).locator('[data-action="accepter"], [data-action="rejeter"], [data-action="rouvrir"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="champs"] h2')).toHaveText('La facture');
  await expect(page.getByRole('heading', { name: 'Nos contrôles' })).toBeVisible();
  await capturer(page, 'C10-cases-grisees-vides');
  await capturer(page, 'C10-cases-grisees-vides-colonne', decision(page));
  // Avec une agence et un chantier gardés (l'identité de la facture n'est pas touchée par le rejet) : la valeur, grisée.
  await faux(page, () => { Object.assign(window.__faux.factures.find((f) => f.id === 'h2'), { etablissement_id: 'ag1', chantier_id: 'c1' }); });
  await aller(page, 'achatsfactures/examiner/a1');
  await attendreFiche(page, 'a1');
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(uneCase(page, 'agence').locator('[data-role="valeur-gardee"]')).toContainText('Agence Nord');
  await expect(uneCase(page, 'chantier').locator('[data-role="valeur-gardee"]')).toContainText('Villa Orvaline');
  await expect(page.locator('[data-role="cases-rejetees"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(decision(page).locator('input, select, textarea')).toHaveCount(0);
  await capturer(page, 'C10-cases-grisees-valeurs');
  await capturer(page, 'C10-cases-grisees-valeurs-colonne', decision(page));
});

test('C11 la fenêtre « Annuler le rejet » : textes, phrase obligatoire, « Garder le rejet », erreurs dans la fenêtre, puis « Rejet annulé : la facture est « … » »', async ({ page }) => {
  await demarrer(page, 'h2', (ligne) => {
    Object.assign(window.__faux.factures.find((f) => f.id === 'h2'), { decide_par: 'test@exemple.example' });
    window.__faux.rejets = [ligne]; window.__faux.etatsIa = { h2: { cases_decidees: 1 } };
  }, rejetDe({ motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'h9', original_numero: 'FA-2026-0300' }));
  await bandeau(page).locator('[data-action="annuler-rejet"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Annuler le rejet');
  await expect(f.locator('[data-role="consigne-annulation"]')).toHaveText('La facture revient dans la liste : « À traiter », « En cours » ou « Traitée » selon ses cases (une facture dont l’agence était choisie peut revenir « Traitée »). Le rejet reste dans le journal.');
  await expect(f.locator('label.bloc-champ > span')).toHaveText('Pourquoi ? (de 3 à 500 caractères)');
  const valider = f.getByRole('button', { name: 'Annuler le rejet' });
  const garder = f.getByRole('button', { name: 'Garder le rejet' });
  await expect(valider).toBeDisabled();
  await expect(valider).toHaveClass(/bouton-principal/); // le bouton jaune
  await expect(garder).toBeEnabled();
  const champ = f.locator('[data-champ="phrase-annulation"]');
  await expect(champ).toHaveAttribute('maxlength', '500');
  await champ.fill('ab');
  await expect(valider).toBeDisabled();
  await champ.fill('Rejetée par erreur : ce n’était pas un doublon.');
  await expect(valider).toBeEnabled();
  await capturer(page, 'C11-fenetre-sombre', page.locator('.dialogue-annuler-rejet')); // thème par défaut : sombre
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'C11-fenetre-clair', page.locator('.dialogue-annuler-rejet'));
  await page.evaluate((t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, theme);
  // « Garder le rejet » : rien n'est écrit.
  await garder.click();
  await expect(f).toHaveCount(0);
  expect(await statut(page, 'h2')).toBe('refusee');
  expect(await faux(page, () => window.__faux.annulationsRecues ?? [])).toEqual([]);
  // La porte refuse : la fenêtre reste ouverte, message rouge, la saisie est gardée.
  await faux(page, () => { window.__faux.refusAnnulation = { code: 'decideur_manquant', message: 'Ce geste demande une personne connue de cet espace.' }; });
  await bandeau(page).locator('[data-action="annuler-rejet"]').click();
  await champ.fill('Rejetée par erreur : ce n’était pas un doublon.');
  await valider.click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le rejet n’a pas pu être annulé. Réessaie. Ce geste demande une personne connue de cet espace.');
  await expect(champ).toHaveValue('Rejetée par erreur : ce n’était pas un doublon.');
  await capturer(page, 'C11-fenetre-erreur', page.locator('.dialogue-annuler-rejet'));
  // La facture a changé entre-temps : « recharge la page ».
  await faux(page, () => { window.__faux.refusAnnulation = { code: 'facture_non_rejetee', message: 'Cette facture n’est pas rejetée : il n’y a rien à annuler.' }; });
  await valider.click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  expect(await statut(page, 'h2')).toBe('refusee');
  // Réussite : la fiche redevient celle d'une facture à traiter, avec son mot d'état relu (une case décidée : « En cours »).
  await faux(page, () => { window.__faux.refusAnnulation = null; });
  await valider.click();
  await expect(f).toHaveCount(0);
  await expect(page.locator('.toast').filter({ hasText: 'Rejet annulé' })).toHaveText('Rejet annulé : la facture est « En cours »');
  await expect(etiquette(page)).toHaveText('En cours');
  await expect(bandeau(page)).toHaveCount(0);
  await expect(page.locator('[data-role="cases-rejetees"]')).toHaveCount(0);
  expect(await statut(page, 'h2')).toBe('a_valider');
  expect(await faux(page, () => window.__faux.annulationsRecues)).toEqual([{ facture_id: 'h2', phrase: 'Rejetée par erreur : ce n’était pas un doublon.' }]);
  await capturer(page, 'C11-rejet-annule');
});

test('C11 l’agence ou le chantier d’avant n’est plus disponible : la phrase de la porte ; base sans l’état calculé : « À traiter »', async ({ page }) => {
  await demarrer(page, 'h2', (ligne) => { window.__faux.rejets = [ligne]; window.__faux.raisonAnnulation = 'agence_inactive'; }, rejetDe({ motif_type: 'erreur', motif_refus: 'Erreur : mauvais montant.' }));
  await bandeau(page).locator('[data-action="annuler-rejet"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="phrase-annulation"]').fill('Le montant était bon.');
  await f.getByRole('button', { name: 'Annuler le rejet' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Rejet annulé' })).toHaveText('Rejet annulé : l’agence ou le chantier d’avant n’est plus disponible, la facture est « À traiter ».');
  await expect(etiquette(page)).toHaveText('À traiter');
  await capturer(page, 'C11-rejet-annule-indisponible');
});

test('C12 plus d’« Archiver / Désarchiver » ni de « sors-la des archives » sur la fiche ; « Rouvrir » reste sur une facture à agence choisie, pas sur une rejetée', async ({ page }) => {
  await demarrer(page, 'h1'); // agence choisie
  await expect(decision(page).locator('[data-action="rouvrir"]')).toBeVisible();
  await expect(decision(page).locator('[data-action="rejeter"]')).toBeVisible();
  await expect(page.locator('.page-examiner [data-action="archiver"], .page-examiner [data-action="desarchiver"]')).toHaveCount(0);
  for (const mot of ['Archiver', 'Désarchiver', 'archives']) await expect(page.locator('.page-examiner').getByText(mot)).toHaveCount(0);
  await capturer(page, 'C12-fiche-agence-choisie');
  // Une facture rejetée (h2) : le bouton « Annuler le rejet » est là, ni « Rouvrir » ni mot d'archivage.
  await aller(page, 'achatsfactures/examiner/h2');
  await attendreFiche(page, 'h2');
  await expect(bandeau(page).locator('[data-action="annuler-rejet"]')).toBeEnabled();
  await expect(page.locator('.page-examiner [data-action="archiver"], .page-examiner [data-action="desarchiver"], .page-examiner [data-action="rouvrir"]')).toHaveCount(0);
  for (const mot of ['Archiver', 'Désarchiver', 'archives', 'Rouvrir la facture']) await expect(page.locator('.page-examiner').getByText(mot)).toHaveCount(0);
  expect((await faux(page, () => window.__appels)).filter((a) => /archiver/.test(a.chemin))).toEqual([]);
  await capturer(page, 'C12-fiche-rejetee');
});

// Relecture Fable de la PR 1231 (I2, 18/12/2026) : les deux correctifs de la relecture 1215 qui n'avaient pas de test.
test('C10b la case « Chantier » grisée lit la destination de l’étape « Chantiers » (Stock, plusieurs destinations), pas seulement l’identité', async ({ page }) => {
  const ligne = (ou, chantier_id, position) => ({ facture_id: 'h2', rangee: 'ligne', ligne_id: `h2-p${position}`, position, montant_ht: 50, quantite: 1, part_quantite: 1, part_montant_ht: 50, ou, chantier_id, ou_vient_de: 'ligne', ou_ordre: null, partage_a_revoir: false });
  await demarrer(page, 'h2', (l) => {
    Object.assign(window.__faux.factures.find((f) => f.id === 'h2'), { decide_par: 'test@exemple.example', chantier_id: null });
    window.__faux.rejets = [l.rejet];
    window.__faux.affectationDe = { h2: l.lignes };
  }, { rejet: rejetDe({ motif_type: 'erreur', motif_refus: 'Erreur : mauvais montant.' }), lignes: [ligne('stock', null, 1), ligne('chantier', 'c1', 2)] }, { affectation: true });
  const valeur = uneCase(page, 'chantier').locator('[data-role="valeur-gardee"]');
  await expect(valeur.locator('[data-role="destination-gardee"]')).toContainText('Stock');
  await expect(valeur.locator('[data-role="destination-gardee"]')).toContainText('Villa Orvaline');
  await expect(valeur.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
});

test('C10c l’étape « Chantiers » ne se lit pas (erreur de lecture) : la case « Chantier » grisée dit « – ⓘ » (chantier illisible), jamais « rien à affecter »', async ({ page }) => {
  await demarrer(page, 'h2', (l) => {
    Object.assign(window.__faux.factures.find((f) => f.id === 'h2'), { decide_par: 'test@exemple.example', chantier_id: null });
    window.__faux.rejets = [l];
    window.__faux.affectationDe = { h2: 'panne' };
  }, rejetDe({ motif_type: 'erreur', motif_refus: 'Erreur : mauvais montant.' }), { affectation: true });
  await expect(uneCase(page, 'chantier').locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(uneCase(page, 'chantier').locator('[data-role="info"]')).toHaveAttribute('aria-label', /Le chantier gardé n’a pas pu être lu/);
});
