// Module Trésorerie, PR 10 : la section « Reprise du classeur » (Réglages > Trésorerie). Un test par critère du brief 10 (nom : T-PR10.E<n>), une capture par état, en thème clair ET sombre.
// Ordinateur seulement (1280 px). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js. Le fichier de reprise est fabriqué par le VRAI moteur (functions/src/base/tresorerie-reprise.js)
// d'après un classeur INVENTÉ. Captures dans tests/e2e/captures/tresorerie-reprise/ (jamais commitées). Aucun dessin pour cette section (écarts : sans objet).
import { PRENOMS } from '../_prenoms-communs.js';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';
import * as R from '../../functions/src/base/tresorerie-reprise.js';
import { fabriquerClasseurEssai, serie as d, PLAN_ESSAI, entete } from '../_classeur-reprise.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-reprise/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const sombreDe = (s) => (s ? 'sombre' : 'clair');

const octets = fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(),
  ['Société A', 'FA-1', d('2026-01-02'), -100, d('2026-01-20'), null, null, 'VIR'],
  ['Société A', 'FA-2', d('2026-01-03'), -200, null, 'PAYE', d('2026-01-10'), 'VIR'],
  ['Société C', 'FC-1', d('2026-01-03'), 1000, d('2026-02-01')]] }]);
const LOT = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: '2026-12-15' }).lot;
const FICHIER = { name: 'reprise.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(LOT)) };
const PHRASE = R.phraseDeConfirmation(3);   // le nombre de lignes RÉELLEMENT nouvelles (celui de la base)
const ID = R.identifiantReprise(LOT.empreinte);
const APERCU = { a_blanc: true, lot: ID, nb: 3, nouvelles: 3, deja: 0, presentes: 0, societes_creees: 2, societes_sens_different: 0, conflits_sens: 0, retirees_annulation: 0, retirees_a_la_main: 0,
  totaux_nouvelles: { a_payer: 10000, a_recevoir: 100000, delegation: 0, nb_payees: 1 }, differences: [], details: [] };
const DEJA = { lot: 'a1a1a1a1a1a1', nb: 40, retirees: 0, quand: '2026-12-01 09:30', qui: 'titulaire@exemple.test', phrase_annulation: 'ANNULER LA REPRISE a1a1a1a1a1a1' };
const NOUVELLE = { lot: ID, nb: 3, retirees: 0, quand: '2026-12-15 10:00', qui: 'titulaire@exemple.test', phrase_annulation: `ANNULER LA REPRISE ${ID}` };
const REPRISE = (autre = {}) => ({ reprises: [], apercu: APERCU, phrase_confirmation: PHRASE, identifiant: ID, nouvelle: NOUVELLE, ...autre });

async function ouvrirSection(page, { sombre = false, reprise = REPRISE() } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), reprise });
  await connecter(page, JEROME, { route: 'reglages' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  const section = page.locator('#reglages-reprise-tresorerie');
  await expect(section).toBeVisible();
  return section;
}
const appelsReprise = (page) => page.evaluate(() => (window.__reprises ?? []).map((a) => ({ nom: a.nom, cles: Object.keys(a.corps ?? {}).sort() })));

for (const sombre of [false, true]) {
  test(`T-PR10.E1 (${sombreDe(sombre)}) cas vide : aucune reprise, le bouton « Vérifier » est grisé tant qu'aucun fichier n'est choisi`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre });
    await expect(section.locator('[data-role="reprise-vide"]')).toHaveText('Aucune reprise pour l’instant.');
    await expect(section.locator('[data-role="reprise-etat"]')).toHaveText('Aucun fichier choisi.');
    await expect(section.locator('[data-action="reprise-verifier"]')).toBeDisabled();
    expect(await appelsReprise(page)).toEqual([{ nom: 'tresorerie_reprise_lire', cles: [] }]);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR10.E1-cas-vide-${sombreDe(sombre)}`);
  });

  test(`T-PR10.E2 (${sombreDe(sombre)}) l'aperçu dit ce qui serait fait, n'écrit rien, et ne laisse reprendre qu'après la phrase recopiée EXACTEMENT`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre, reprise: REPRISE({ reprises: [DEJA] }) });
    await section.locator('[data-role="reprise-fichier"]').setInputFiles(FICHIER);
    await expect(section.locator('[data-role="reprise-etat"]')).toHaveText('Fichier choisi : 3 lignes.');
    await section.locator('[data-action="reprise-verifier"]').click();
    const fenetre = page.locator('.dialogue');
    await expect(fenetre).toContainText('3 lignes seraient reprises sur 3 lignes du fichier.');
    await expect(fenetre).toContainText(/À payer : 100,00.€ · À encaisser : 1.000,00.€/);
    await expect(fenetre).toContainText('1 ligne déjà payée');
    await expect(fenetre).toContainText('2 sociétés seraient créées.');
    await expect(fenetre.locator('[data-role="reprise-phrase-attendue"]')).toHaveText(PHRASE);
    const reprendre = fenetre.getByRole('button', { name: 'Reprendre' });
    await expect(reprendre).toBeDisabled();
    const champ = fenetre.locator('[data-role="reprise-phrase"]');
    await champ.fill(PHRASE.toLowerCase());
    await expect(reprendre).toBeDisabled();
    await champ.fill(`${PHRASE} !`);
    await expect(reprendre).toBeDisabled();
    await champ.fill(PHRASE.slice(0, -2));
    await expect(reprendre).toBeDisabled();
    await champ.fill(PHRASE);
    await expect(reprendre).toBeEnabled();
    expect((await appelsReprise(page)).map((a) => a.nom)).toEqual(['tresorerie_reprise_lire', 'tresorerie_reprise_apercu']);   // aucune écriture avant le clic
    await capturer(page, `T-PR10.E2-apercu-${sombreDe(sombre)}`);
  });
}

test('T-PR10.E3 reprendre : la phrase et le fichier partent au serveur, la liste montre la reprise, le fichier est vidé', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ reprises: [DEJA] }) });
  await section.locator('[data-role="reprise-fichier"]').setInputFiles(FICHIER);
  await section.locator('[data-action="reprise-verifier"]').click();
  const fenetre = page.locator('.dialogue');
  await fenetre.locator('[data-role="reprise-phrase"]').fill(PHRASE);
  await fenetre.getByRole('button', { name: 'Reprendre' }).click();
  await expect(page.locator('.dialogue')).toHaveCount(0);
  await expect(section.locator('[data-role="reprise-ligne"]')).toHaveCount(2);
  await expect(section.locator(`[data-role="reprise-ligne"][data-lot="${ID}"]`)).toContainText('15/12/2026 à 10:00 · 3 lignes · en place');
  await expect(section.locator('[data-role="reprise-etat"]')).toHaveText('Aucun fichier choisi.');
  await expect(section.locator('[data-action="reprise-verifier"]')).toBeDisabled();
  const envoi = await page.evaluate(() => window.__reprises.find((a) => a.nom === 'tresorerie_reprise_appliquer').corps);
  expect(envoi.confirmation).toBe(PHRASE);
  expect(envoi.lot.empreinte).toBe(LOT.empreinte);
  expect(envoi.lot.lignes).toHaveLength(3);
  expect(Object.keys(envoi).sort()).toEqual(['confirmation', 'lot']);
  await capturer(page, 'T-PR10.E3-reprise-faite-clair');
});

for (const sombre of [false, true]) {
  test(`T-PR10.E4 (${sombreDe(sombre)}) annuler une reprise : raison obligatoire, phrase à recopier, le serveur reçoit le lot, la raison et la phrase`, async ({ page }) => {
    const section = await ouvrirSection(page, { sombre, reprise: REPRISE({ reprises: [DEJA, { ...DEJA, lot: 'b2b2b2b2b2b2', retirees: 40, phrase_annulation: 'ANNULER LA REPRISE b2b2b2b2b2b2' }] }) });
    const lignes = section.locator('[data-role="reprise-ligne"]');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.nth(0)).toContainText('01/12/2026 à 09:30 · 40 lignes · en place');
    await expect(lignes.nth(1)).toContainText('annulée');
    await expect(lignes.nth(1).locator('[data-action="reprise-annuler"]')).toHaveCount(0);
    await lignes.nth(0).locator('[data-action="reprise-annuler"]').click();
    const fenetre = page.locator('.dialogue');
    const annuler = fenetre.getByRole('button', { name: 'Annuler cette reprise' });
    await expect(annuler).toBeDisabled();
    await fenetre.locator('[data-role="reprise-phrase"]').fill('ANNULER LA REPRISE a1a1a1a1a1a1');
    await expect(annuler).toBeDisabled();   // la phrase seule ne suffit pas : il faut dire pourquoi
    await fenetre.locator('[data-role="reprise-raison"]').fill('Mauvais classeur');
    await expect(annuler).toBeEnabled();
    await capturer(page, `T-PR10.E4-annulation-${sombreDe(sombre)}`);
    await annuler.click();
    await expect(page.locator('.dialogue')).toHaveCount(0);
    const envoi = await page.evaluate(() => window.__reprises.find((a) => a.nom === 'tresorerie_reprise_annuler').corps);
    expect(envoi).toEqual({ lot: 'a1a1a1a1a1a1', raison: 'Mauvais classeur', confirmation: 'ANNULER LA REPRISE a1a1a1a1a1a1' });
  });
}

test('T-PR10.E5 un fichier qui n\'est pas un fichier de reprise est refusé avec une phrase simple, sans appeler le serveur', async ({ page }) => {
  const section = await ouvrirSection(page);
  const erreur = section.locator('[data-role="reprise-fichier-erreur"]');
  for (const contenu of ['pas du json', '{"lignes": []}', JSON.stringify({ ...LOT, lignes: [] }), JSON.stringify([1, 2])]) {
    await section.locator('[data-role="reprise-fichier"]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(contenu) });
    await expect(erreur).toHaveText('Ce fichier n’est pas un fichier de reprise : refais-le avec le programme de lecture du classeur.');
    await expect(section.locator('[data-action="reprise-verifier"]')).toBeDisabled();
  }
  const trop = { ...LOT, lignes: Array.from({ length: 5001 }, () => LOT.lignes[0]) };
  await section.locator('[data-role="reprise-fichier"]').setInputFiles({ name: 'gros.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(trop)) });
  await expect(erreur).toHaveText('Ce fichier est trop gros pour une reprise : 5 000 lignes au plus.');
  expect((await appelsReprise(page)).map((a) => a.nom)).toEqual(['tresorerie_reprise_lire']);
  await section.scrollIntoViewIfNeeded();
  await expect(erreur).toBeVisible();
  await capturer(page, 'T-PR10.E5-fichier-refuse-clair');
});

test('T-PR10.E6 le serveur refuse la section (403) : la section dit qu\'elle est réservée et ne montre aucun bouton', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ refus: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } }) });
  await expect(section.locator('[data-role="reprise-reservee"]')).toHaveText('Cette section est réservée à la personne qui administre l’espace.');
  await expect(section.locator('button')).toHaveCount(0);
  await expect(section.locator('input')).toHaveCount(0);
  await section.scrollIntoViewIfNeeded();
  await capturer(page, 'T-PR10.E6-reservee-clair');
}, ATTENDUES);

test('T-PR10.E7 une autre erreur de lecture : « – ⓘ » dit pourquoi, la ligne ne disparaît pas ; un refus du serveur à la reprise est dit en français, sans détail', async ({ page }) => {
  const lecture = await ouvrirSection(page, { reprise: REPRISE({ refus: { statut: 500, code: 'erreur_base', message: 'Détail interne.' } }) });
  await expect(lecture.locator('[data-role="reprise-liste"]')).toContainText('–');
  await expect(lecture.locator('[data-role="reprise-liste"] .bouton-info')).toHaveCount(1);
  await lecture.locator('[data-role="reprise-liste"] .bouton-info').click();
  await expect(page.getByText('Les reprises déjà faites n’ont pas pu être lues. Réessaie dans un instant.').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Détail interne');
}, ATTENDUES);

test('T-PR10.E8 le serveur refuse la reprise (totaux faux) : la phrase du refus est dite, rien ne change, le fichier reste choisi', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ refusEcriture: { statut: 400, code: 'reprise_totaux', message: 'Détail interne.' } }) });
  await section.locator('[data-role="reprise-fichier"]').setInputFiles(FICHIER);
  await section.locator('[data-action="reprise-verifier"]').click();
  await page.locator('[data-role="reprise-phrase"]').fill(PHRASE);
  await page.locator('.dialogue').getByRole('button', { name: 'Reprendre' }).click();
  await expect(section.locator('[data-role="reprise-fichier-erreur"]')).toHaveText('Les totaux du fichier ne sont pas ceux de ses lignes : refais-le.');
  await expect(page.locator('body')).not.toContainText('Détail interne');
  await expect(section.locator('[data-role="reprise-etat"]')).toHaveText('Fichier choisi : 3 lignes.');
  await expect(section.locator('[data-role="reprise-ligne"]')).toHaveCount(0);
  await capturer(page, 'T-PR10.E8-refus-clair');
}, ATTENDUES);

test('T-PR10.E8 bis : annulation refusée par le serveur, la fenêtre reste ouverte avec la raison et la phrase', async ({ page }) => {
  await ouvrirSection(page, { reprise: REPRISE({ reprises: [DEJA], refusEcriture: { statut: 400, code: 'reprise_totaux', message: 'Détail interne.' } }) });
  await page.locator('[data-action="reprise-annuler"]').click();
  const fenetre = page.locator('.dialogue');
  await fenetre.locator('[data-role="reprise-phrase"]').fill(DEJA.phrase_annulation);
  await fenetre.locator('[data-role="reprise-raison"]').fill('Mauvais classeur');
  await fenetre.getByRole('button', { name: 'Annuler cette reprise' }).click();
  await expect(fenetre.locator('[data-role="reprise-erreur"]')).toBeVisible();
  await expect(fenetre.locator('[data-role="reprise-raison"]')).toHaveValue('Mauvais classeur');
  await expect(fenetre.locator('[data-role="reprise-phrase"]')).toHaveValue(DEJA.phrase_annulation);
  await expect(page.locator('body')).not.toContainText('Détail interne');
}, ATTENDUES);

test('T-PR10.E9 aucun prénom, aucun « CRM », aucun dollar ; la page tient en 1280 px ; la section ne fait que lire tant qu\'on n\'a rien confirmé', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ reprises: [DEJA] }) });
  const texte = await section.innerText();
  expect(texte).not.toMatch(PRENOMS);
  expect(texte).not.toMatch(/CRM|\$|dollar/);
  const l = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: window.innerWidth }));
  expect(l.page).toBeLessThanOrEqual(l.fenetre);
  expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  expect((await appelsReprise(page)).map((a) => a.nom)).toEqual(['tresorerie_reprise_lire']);
});

test('T-PR10.E10 l\'aperçu dit société, numéro et CE QUI DIFFÈRE (jamais un simple nombre), les lignes retirées par une annulation, et un conflit de sens', async ({ page }) => {
  const riche = { ...APERCU, nouvelles: 1, deja: 2, retirees_annulation: 1, conflits_sens: 1, societes_sens_different: 1,
    differences: [{ cle: 'ab'.repeat(16), societe: 'Société A', numero: 'FA-1', champs: [{ champ: 'montant', base: '100.00', fichier: '120.00' }] }],
    details: [{ genre: 'conflit_sens', societe: 'Société B', numero: 'FB-1', sens_fiche: 'client', sens_fichier: 'fournisseur' }, { genre: 'retiree_annulation', societe: 'Société C', numero: 'FC-1' }] };
  const section = await ouvrirSection(page, { reprise: REPRISE({ apercu: riche, phrase_confirmation: 'REPRENDRE 1 LIGNES' }) });
  await section.locator('[data-role="reprise-fichier"]').setInputFiles(FICHIER);
  await section.locator('[data-action="reprise-verifier"]').click();
  const fenetre = page.locator('.dialogue');
  const details = fenetre.locator('[data-role="reprise-details"] li');
  await expect(details).toHaveCount(3);
  await expect(details.nth(0)).toHaveText('Société A · FA-1 : montant 100,00 € dans l’application, 120,00 € dans le fichier (pas changé).');
  await expect(details.nth(1)).toHaveText('Société B · FB-1 : la fiche dit « client », le fichier dit « fournisseur » : ligne non reprise.');
  await expect(details.nth(2)).toContainText('Société C · FC-1 : retirée par une annulation de reprise. Pour la retrouver : « Remettre la ligne »');
  await expect(fenetre).toContainText('2 lignes déjà reprises : pas touchées');
  await expect(fenetre.locator('[data-role="reprise-phrase-attendue"]')).toHaveText('REPRENDRE 1 LIGNES');
  await capturer(page, 'T-PR10.E10-details-clair');
});

test('T-PR10.E11 une reprise sans date dans l\'historique : « – ⓘ » dit pourquoi, la ligne reste ; un titulaire absent de la liste de la base a un message clair', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ reprises: [{ ...DEJA, quand: null }] }) });
  const ligne = section.locator('[data-role="reprise-ligne"]');
  await expect(ligne).toHaveCount(1);
  await expect(ligne.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(ligne).toContainText('40 lignes · en place');
  await ligne.locator('.bouton-info').click();
  await expect(page.getByText('Date inconnue : cette reprise n’a pas de date dans l’historique.').first()).toBeVisible();
});

test('T-PR10.E12 un titulaire qui n\'est pas dans la liste des personnes de la base : le message le dit, la section reste là (ce n\'est pas « réservé »)', async ({ page }) => {
  const section = await ouvrirSection(page, { reprise: REPRISE({ refus: { statut: 403, code: 'reprise_acces_base', message: 'Détail interne.' } }) });
  await expect(section.locator('[data-role="reprise-acces-base"]')).toContainText('tu n’es pas dans la liste des personnes autorisées de la trésorerie');
  await expect(section.locator('[data-role="reprise-reservee"]')).toHaveCount(0);
  await expect(section.locator('[data-action="reprise-choisir"]')).toBeVisible();
}, ATTENDUES);

test('reprise : pendant la vérification, on ne peut ni changer de fichier ni relancer (le fichier vérifié est celui qui part)', async ({ page }) => {
  await page.addInitScript(() => {
    let acces;   // posé par le faux réseau : la vérification ne répond qu'au signal du test
    Object.defineProperty(window, '__accesBase', { configurable: true, get: () => acces, set: (v) => {
      const porte = v.fetchImpl;
      acces = { ...v, fetchImpl: async (url, init) => { if (String(url).endsWith('/tresorerie_reprise_apercu')) await new Promise((suite) => { window.__suite = suite; }); return porte(url, init); } };
    } });
  });
  const section = await ouvrirSection(page);
  await section.locator('[data-role="reprise-fichier"]').setInputFiles(FICHIER);
  await section.locator('[data-action="reprise-verifier"]').click();
  await expect.poll(() => page.evaluate(() => typeof window.__suite)).toBe('function');
  await expect(section.locator('[data-action="reprise-choisir"]')).toBeDisabled();
  await expect(section.locator('[data-action="reprise-verifier"]')).toBeDisabled();
  await page.evaluate(() => window.__suite());
  await page.locator('.dialogue').getByRole('button', { name: 'Fermer' }).last().click();
  await expect(section.locator('[data-action="reprise-choisir"]')).toBeEnabled();
  await expect(section.locator('[data-action="reprise-verifier"]')).toBeEnabled();
});

// Le fichier est choisi par son CHEMIN (comme dans le sélecteur du Mac) : le navigateur ne signale rien quand on rechoisit le fichier déjà retenu par le champ.
test('T-PR10.E13 après un fichier refusé, rechoisir le même fichier corrigé le relit', async ({ page }, testInfo) => {
  const section = await ouvrirSection(page);
  const champ = section.locator('[data-role="reprise-fichier"]');
  const etat = section.locator('[data-role="reprise-etat"]');
  const chemin = testInfo.outputPath('reprise.json');
  writeFileSync(chemin, 'pas un fichier de reprise');
  await champ.setInputFiles(chemin);
  await expect(section.locator('[data-role="reprise-fichier-erreur"]')).toContainText('n’est pas un fichier de reprise');
  writeFileSync(chemin, JSON.stringify(LOT));
  await champ.setInputFiles(chemin);
  await expect(etat).toHaveText('Fichier choisi : 3 lignes.');
  await expect(section.locator('[data-role="reprise-fichier-erreur"]')).toBeHidden();
  await expect(section.locator('[data-action="reprise-verifier"]')).toBeEnabled();
});
