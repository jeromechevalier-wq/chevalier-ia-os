// H1 (17/12/2026) : l'écran « Historique » de la Trésorerie (gabarit commun js/os/historique-gabarit.js), dessins historique-3 (écran) et historique-5 (vide, erreur).
// Un test par critère visible du brief (H1-<n>) et une capture par critère, format ordinateur seulement. Aucun réseau réel : la porte `tresorerie_lire_historique_global` et « Défaire » sont
// servies par un moteur dans Node (tests/e2e/_tresorerie-faux.js, moteurHistorique) qui utilise les VRAIES fonctions du serveur. Dates au jour RÉEL du test (heure de Paris). Données inventées.
// Captures : dossier DOSSIER_CAPTURES (sinon tests/e2e/captures/tresorerie-historique/, jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES, entreeHistorique, quandParis, jourParis } from './_tresorerie-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/tresorerie-historique/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const ecran = (page) => page.locator('[data-module="tresorerie"][data-ecran="historique"]');
const lignes = (page) => ecran(page).locator('tr.historique-ligne');
const ligneDe = (page, id) => ecran(page).locator(`tr[data-historique="${id}"]`);
const compteur = (page) => ecran(page).locator('[data-role="compteur"]');
const lectures = (page) => page.evaluate(() => window.__lecturesHistorique ?? []);
// La phrase de la fenêtre « Modifier une facture » et le titre du jour, calculés DANS LA PAGE par le code de l'application (le même module que l'écran).
const resume = (page, e) => page.evaluate(async (x) => (await import('/js/modules/tresorerie/logique-fenetres.js')).resumeHistorique(x), e);
const titreDuJour = (page, j) => page.evaluate(async (x) => (await import('/js/os/historique-gabarit-logique.js')).titreJour(x), j);
const bloc = (page) => page.locator('.menu .menu-groupe[data-bloc="tresorerie"]');

/** Le jeu du dessin 3, aujourd'hui, du plus ancien au plus récent (l'ordre suit l'heure). L1 s'ouvre sur une vraie échéance du faux tableau. */
function jeu(echeance) {
  const L1 = { ligne_id: 'L1', echeance_ouvrir: echeance };
  const creer = entreeHistorique({ ...L1, quand: quandParis(0, '08:00') });
  const urgent = entreeHistorique({ ...L1, action: 'urgent', avant: { urgent: false }, apres: { urgent: true }, quand: quandParis(0, '09:00') });
  const regler = entreeHistorique({ ...L1, action: 'regler', apres: { regle_le: jourParis(0), moyen: 'virement' }, quand: quandParis(0, '10:00') });
  const sansNumero = entreeHistorique({ ligne_id: 'L2', societe: 'Société B', numero: null, quand: quandParis(0, '11:00') });
  const achats = entreeHistorique({ ligne_id: 'L3', action: 'retrait_auto', qui: 'base', par_ou: 'base', origine: 'achats', societe: 'Société C', numero: null, montant: null, quand: quandParis(0, '12:00') });
  const dateLue = entreeHistorique({ ...L1, action: 'date_lue', qui: 'base', par_ou: 'base', apres: { date_lue: jourParis(0) }, quand: quandParis(0, '13:00') });
  const retiree = entreeHistorique({ ligne_id: 'L4', action: 'retirer', qui: 'direction@exemple.test', societe: 'Société D', numero: 'F-2026-104', retiree: true, quand: quandParis(0, '14:00') });
  return { rows: [creer, urgent, regler, sansNumero, achats, dateLue, retiree], creer, urgent, regler, sansNumero, achats, dateLue, retiree };
}

async function ouvrir(page, options = {}, { sombre = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  if (sombre) await page.emulateMedia({ colorScheme: 'dark' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, options);
  await connecter(page, JEROME, { route: 'tresorerie/historique' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(ecran(page)).toBeVisible();
  await expect(ecran(page).locator('table.tableau-historique, .historique-vide, [data-role="tresorerie-acces"]').first()).toBeVisible();
  // Le thème : posé sur la page comme tresorerie-mode-clair.spec.js (l'application s'ouvre en sombre par défaut).
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
}
async function ouvrirJeu(page, plus = {}, mise = {}) {
  const lignesTableau = LIGNES();
  const j = jeu(lignesTableau[0].echeance_id);
  await ouvrir(page, { lignes: lignesTableau, historiqueGlobal: j.rows, ...plus }, mise);
  return j;
}

test('H1-1 le menu montre « Historique » dans « Suivre l’argent », juste sous « Échéancier » ; l’adresse allume « Historique »', async ({ page }) => {
  await ouvrirJeu(page);
  if ((await page.locator('.coquille[data-menu="replie"]').count()) > 0) await page.getByRole('button', { name: 'Élargir le menu' }).click();
  const ordre = await bloc(page).locator('.menu-section').evaluateAll((s) => s.map((x) => [x.dataset.rubrique, [...x.querySelectorAll('.menu-entree')].map((a) => a.dataset.chemin)]));
  expect(ordre[0]).toEqual(['Suivre l’argent', ['tresorerie/tableau', 'tresorerie/historique']]);
  await expect.poll(() => bloc(page).locator('a.menu-entree.actif').evaluateAll((a) => a.map((x) => x.dataset.chemin))).toEqual(['tresorerie/historique']);
  await capturer(page, 'H1-1-menu');
});

for (const sombre of [false, true]) {
  test(`H1-2 à l’ouverture : « Aujourd’hui », tous les changements du jour, le plus récent en haut, sous la ligne grise du jour (${sombre ? 'sombre' : 'clair'})`, async ({ page }) => {
    const j = await ouvrirJeu(page, {}, { sombre });
    await expect(ecran(page).locator('select').first()).toHaveValue('aujourdhui');
    const l = await lectures(page);
    expect(l[0]).toEqual({ du: jourParis(0), au: jourParis(0), limite: 100 });
    await expect(ecran(page).locator('tr.historique-jour')).toHaveCount(1);
    await expect(ecran(page).locator('tr.historique-jour')).toHaveText(await titreDuJour(page, jourParis(0)));
    await expect(lignes(page)).toHaveCount(7);
    expect(await lignes(page).evaluateAll((t) => t.map((x) => x.dataset.historique))).toEqual([...j.rows].reverse().map((r) => r.id));
    await expect(compteur(page)).toHaveText('7 changements');
    await capturer(page, `H1-2-ecran-${sombre ? 'sombre' : 'clair'}`);
  });
}

test('H1-3 une ligne de 100 € créée aujourd’hui apparaît en haut : « Ligne créée », « Société A », « F-2026-100 · -100,00 € »', async ({ page }) => {
  const creee = entreeHistorique({ quand: quandParis(0, '16:05') });
  await ouvrir(page, { historiqueGlobal: [creee] });
  const l = lignes(page).first();
  await expect(l.locator('[data-role="phrase"]')).toHaveText('Ligne créée');
  await expect(l.locator('[data-role="nom"]')).toHaveText('Société A');
  await expect(l.locator('[data-role="details"]')).toHaveText('F-2026-100 · -100,00 €');
  await expect(compteur(page)).toHaveText('1 changement');
  await expect(ecran(page).locator('[data-role="tout-charge"]')).toHaveText('Tout est chargé pour cette période (1 changement).');
  await capturer(page, 'H1-3-ligne-creee');
});

test('H1-4 chaque ligne : l’heure, l’e-mail, le canal dessous, sur quoi, et la même phrase que la fenêtre « Modifier une facture »', async ({ page }) => {
  const j = await ouvrirJeu(page);
  const l = ligneDe(page, j.regler.id);
  await expect(l.locator('[data-role="quand"]')).toHaveText('10:00');
  await expect(l.locator('[data-role="personne"]')).toHaveText('gestion@exemple.test');
  await expect(l.locator('[data-role="canal"]')).toHaveText('Appli');
  await expect(l.locator('[data-role="phrase"]')).toHaveText(await resume(page, j.regler));
  await expect(ligneDe(page, j.urgent.id).locator('[data-role="phrase"]')).toHaveText(await resume(page, j.urgent));
  await expect(ligneDe(page, j.dateLue.id).locator('[data-role="canal"]')).toHaveText('Automatique');
  await capturer(page, 'H1-4-colonnes');
});

test('H1-5 « Défaire » seulement sur le dernier changement non défait de chaque ligne (une date lue plus récente ne l’enlève pas)', async ({ page }) => {
  const j = await ouvrirJeu(page);
  const avecDefaire = await ecran(page).locator('tr.historique-ligne:has([data-role="defaire"])').evaluateAll((t) => t.map((x) => x.dataset.historique));
  expect(avecDefaire.sort()).toEqual([j.regler.id, j.retiree.id].sort());
  await expect(ligneDe(page, j.regler.id).locator('[data-role="defaire"]')).toHaveText('Défaire');
  await capturer(page, 'H1-5-defaire-visible');
});

test('H1-6 un changement plus ancien d’une ligne : ⓘ « Un changement plus récent existe sur cette ligne : défais-le d’abord. »', async ({ page }) => {
  const j = await ouvrirJeu(page);
  const info = ligneDe(page, j.urgent.id).locator('[data-role="action"] [data-role="info"]');
  await info.hover();
  await expect(info.locator('[data-role="bulle-info"]')).toBeVisible();
  await expect(info.locator('[data-role="bulle-info"]')).toHaveText('Un changement plus récent existe sur cette ligne : défais-le d’abord.');
  await capturer(page, 'H1-6-bulle-plus-recent');
});

test('H1-7 « Ligne créée » : ⓘ « … Pour enlever la ligne, ouvre-la et choisis « Retirer ». » ; un geste automatique : « … Il a été fait par le logiciel. »', async ({ page }) => {
  const j = await ouvrirJeu(page);
  await expect(ligneDe(page, j.achats.id).locator('[data-role="action"] [data-role="bulle-info"]')).toHaveText('Ce changement ne se défait pas d’ici. Il a été fait par le logiciel.', { useInnerText: false });
  const info = ligneDe(page, j.creer.id).locator('[data-role="action"] [data-role="info"]');
  await info.hover();
  await expect(info.locator('[data-role="bulle-info"]')).toHaveText('Ce changement ne se défait pas d’ici. Pour enlever la ligne, ouvre-la et choisis « Retirer ».');
  await capturer(page, 'H1-7-bulle-pas-ici');
});

test('H1-8 « Défaire » : confirmation qui redit la phrase, porte appelée avec l’id, liste relue : barré « défait », ligne « Défait : … », bouton sur le changement d’avant', async ({ page }) => {
  const j = await ouvrirJeu(page);
  await ligneDe(page, j.regler.id).locator('[data-role="defaire"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await expect(dlg).toContainText('Défaire ce changement ?');
  await expect(dlg).toContainText(`Défaire : ${await resume(page, j.regler)}, Société A, F-2026-100, -100,00 € ?`);
  await capturer(page, 'H1-8-confirmation');
  await dlg.locator('.dialogue-pied button', { hasText: 'Défaire' }).click();
  await expect(page.locator('.toast', { hasText: 'Changement défait' })).toBeVisible();
  expect(await page.evaluate(() => window.__defaires)).toEqual([{ historique_id: j.regler.id }]);
  await expect(lignes(page)).toHaveCount(8);
  const barree = ligneDe(page, j.regler.id);
  await expect(barree.locator('[data-role="phrase"] s')).toHaveText(await resume(page, j.regler));
  await expect(barree.locator('[data-role="defait"]')).toHaveText('défait');
  await expect(barree.locator('[data-role="action"] > *')).toHaveCount(0);
  await expect(lignes(page).first().locator('[data-role="phrase"]')).toHaveText(`Défait : ${await resume(page, j.regler)}`);
  await expect(ligneDe(page, j.urgent.id).locator('[data-role="defaire"]')).toBeVisible();
  await capturer(page, 'H1-8-apres');
});

test('H1-9 la porte refuse « Défaire » : « Rien n’a été défait. Ce changement ne peut pas être défait. », la liste est relue', ATTENDUES, async ({ page }) => {
  const j = await ouvrirJeu(page, { refusDefaireHistorique: { statut: 409, code: 'defaire_impossible', message: 'Ce changement ne peut pas être défait.' } });
  const avant = (await lectures(page)).length;
  await ligneDe(page, j.regler.id).locator('[data-role="defaire"]').click();
  await page.locator('.dialogue[role="dialog"] .dialogue-pied button', { hasText: 'Défaire' }).click();
  await expect(page.locator('.toast', { hasText: 'Rien n’a été défait. Ce changement ne peut pas être défait.' })).toBeVisible();
  await expect.poll(async () => (await lectures(page)).length).toBe(avant + 1);
  await expect(lignes(page)).toHaveCount(7);
  await capturer(page, 'H1-9-refus');
});

test('H1-10 le menu « Période » : les périodes habituelles ; « Semaine courante » relit du lundi au dimanche ; « Personnalisé » montre « Du » et « Au »', async ({ page }) => {
  await ouvrirJeu(page);
  const choix = ecran(page).locator('select').first();
  const valeurs = await choix.locator('option').evaluateAll((o) => o.map((x) => x.value));
  for (const v of ['aujourdhui', 'hier', 'semaine', 'mois', 'personnalise']) expect(valeurs).toContain(v);
  // H2 (décision 12, 92 jours) : « 12 derniers mois » et « Année courante » ne sont plus proposées ici.
  for (const v of ['douze_mois', 'annee']) expect(valeurs).not.toContain(v);
  await expect(ecran(page).locator('[data-role="historique-dates"]')).toBeHidden();
  await choix.selectOption('semaine');
  await expect.poll(async () => (await lectures(page)).length).toBe(2);
  const l = (await lectures(page))[1];
  const jours = (d) => Date.UTC(...d.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0))) / 86_400_000;
  expect(new Date(`${l.du}T12:00:00Z`).getUTCDay()).toBe(1);
  expect(jours(l.au) - jours(l.du)).toBe(6);
  expect(l.du <= jourParis(0) && jourParis(0) <= l.au).toBe(true);
  await choix.selectOption('personnalise');
  await expect(ecran(page).locator('[data-role="historique-dates"]')).toBeVisible();
  await expect(ecran(page).locator('[data-role="historique-du"]')).toHaveValue(l.du);
  await capturer(page, 'H1-10-periode');
});

test('H1-11 150 changements : « Charger les changements plus anciens » ajoute la suite sans doublon ; à la fin « Tout est chargé pour cette période (150 changements). »', async ({ page }) => {
  const rows = Array.from({ length: 150 }, (_, i) => entreeHistorique({ ligne_id: `M${i}`, quand: quandParis(0, `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`) }));
  await ouvrir(page, { historiqueGlobal: rows });
  await expect(lignes(page)).toHaveCount(100);
  await expect(compteur(page)).toHaveText('100 changements');
  await ecran(page).locator('[data-action="historique-plus"]').click();
  await expect(lignes(page)).toHaveCount(150);
  const l = await lectures(page);
  expect(l[1].avant).toBe(rows[50].ordre);
  const ids = await lignes(page).evaluateAll((t) => t.map((x) => x.dataset.historique));
  expect(new Set(ids).size).toBe(150);
  expect(ids).toEqual([...rows].reverse().map((r) => r.id));
  await expect(ecran(page).locator('[data-role="tout-charge"]')).toHaveText('Tout est chargé pour cette période (150 changements).');
  await ecran(page).locator('[data-role="tout-charge"]').scrollIntoViewIfNeeded();
  await capturer(page, 'H1-11-tout-charge');
});

test('H1-12 la recherche « Société A » ne garde que ses lignes ; le compteur dit « N changements sur M chargés »', async ({ page }) => {
  await ouvrirJeu(page);
  await ecran(page).locator('input[type="search"]').fill('Société A');
  await expect(lignes(page)).toHaveCount(4);
  await expect(compteur(page)).toHaveText('4 changements sur 7 chargés');
  await capturer(page, 'H1-12-recherche');
});

test('H1-13 « Filtres » : la fenêtre commune avec « Type de changement » et « Qui » ; un filtre actif en pastille ; la croix le retire', async ({ page }) => {
  const j = await ouvrirJeu(page);
  await ecran(page).locator('[data-action="filtres"]').click();
  const dlg = page.locator('.dialogue[role="dialog"]');
  await expect(dlg.locator('legend')).toHaveText(['Type de changement', 'Qui']);
  await dlg.locator('fieldset[data-groupe="types"] [data-action="ouvrir-liste-a-cases"]').click();
  await dlg.locator('fieldset[data-groupe="types"] label', { hasText: 'Paiements' }).locator('input').check();
  await dlg.locator('.dialogue-pied button', { hasText: 'Appliquer' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await expect(ligneDe(page, j.regler.id)).toBeVisible();
  const pastille = ecran(page).locator('.pastille-filtre', { hasText: 'Paiements' });
  await expect(pastille).toBeVisible();
  await expect(ecran(page).locator('[data-action="filtres"] .compteur-filtres')).toHaveText('1');
  await capturer(page, 'H1-13-filtres');
  await pastille.locator('.pastille-retrait').click();
  await expect(ecran(page).locator('.pastille-filtre')).toHaveCount(0);
  await expect(lignes(page)).toHaveCount(7);
});

test('H1-14 journée vide : « Rien n’a été changé aujourd’hui. » + « Voir la semaine courante », qui passe la période sur « Semaine courante »', async ({ page }) => {
  await ouvrir(page, { historiqueGlobal: [entreeHistorique({ quand: quandParis(9, '09:00') })] });
  const vide = ecran(page).locator('.historique-vide');
  await expect(vide).toContainText('Rien n’a été changé aujourd’hui.');
  await expect(compteur(page)).toHaveText('0 changement');
  await capturer(page, 'H1-14-vide');
  await vide.locator('button', { hasText: 'Voir la semaine courante' }).click();
  await expect(ecran(page).locator('select').first()).toHaveValue('semaine');
  await expect.poll(async () => (await lectures(page)).length).toBe(2);
});

test('H1-15 valeurs manquantes : « – » + ⓘ (numéro non saisi, facture des Achats non lue, geste du logiciel) ; la ligne reste', async ({ page }) => {
  const j = await ouvrirJeu(page);
  const bulles = (id) => ligneDe(page, id).locator('[data-role="donnee-manquante"] [data-role="bulle-info"]').allTextContents();
  expect(await bulles(j.sansNumero.id)).toEqual(['Aucun numéro de facture n’a été saisi sur cette ligne.']);
  expect(await bulles(j.achats.id)).toEqual(['Fait par le logiciel, pas par une personne.', 'La facture n’a pas pu être lue. À compléter dans les Achats.', 'La facture n’a pas pu être lue. À compléter dans les Achats.']);
  await expect(ligneDe(page, j.achats.id).locator('[data-role="canal"]')).toHaveText('Automatique');
  await capturer(page, 'H1-15-manquantes');
});

test('H1-16 une panne de lecture : texte et « Réessayer » qui relit ; un filtre sans résultat : « Rien à afficher avec ces filtres. Décoche un filtre. » + « Tout effacer »', ATTENDUES, async ({ page }) => {
  await ouvrirJeu(page, { refusHistorique: { statut: 500, code: 'erreur_base', message: 'Erreur.' } });
  const erreur = ecran(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('L’historique n’a pas pu être lu. Vérifie ta connexion, puis clique sur « Réessayer ».');
  await capturer(page, 'H1-16-erreur');
  await page.evaluate(() => { window.__historiqueRepare = true; });
  await erreur.locator('button', { hasText: 'Réessayer' }).click();
  await expect(lignes(page)).toHaveCount(7);
  await ecran(page).locator('input[type="search"]').fill('introuvable');
  const vide = ecran(page).locator('.historique-vide');
  await expect(vide).toContainText('Rien à afficher avec ces filtres. Décoche un filtre.');
  await capturer(page, 'H1-16-filtre-vide');
  await vide.locator('button', { hasText: 'Tout effacer' }).click();
  await expect(lignes(page)).toHaveCount(7);
  await expect(ecran(page).locator('input[type="search"]')).toHaveValue('');
});

test('H1-17 un clic sur « Société A » ouvre « Modifier une facture » ; une ligne retirée ouvre « Lignes retirées »', async ({ page }) => {
  const j = await ouvrirJeu(page);
  await ligneDe(page, j.regler.id).locator('[data-role="ouvrir"]').click();
  await expect(page.locator('.dialogue[role="dialog"]').getByRole('heading', { name: 'Modifier une facture' })).toBeVisible();
  await capturer(page, 'H1-17-ouvrir');
  await page.locator('.dialogue[role="dialog"] .dialogue-pied button', { hasText: 'Fermer' }).click();
  await expect(page.locator('.dialogue[role="dialog"]')).toHaveCount(0);
  await ligneDe(page, j.retiree.id).locator('[data-role="ouvrir"]').click();
  await expect(page.locator('.dialogue[role="dialog"]').getByRole('heading', { name: /Lignes retirées/ })).toBeVisible();
});

test('H1-23 porte absente (404 action_inconnue) : « L’historique n’est pas encore installé… », sans « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { porteHistoriqueAbsente: true });
  const erreur = ecran(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.');
  await expect(erreur.locator('button')).toHaveCount(0);
  await capturer(page, 'H1-23-porte-absente');
});
