// Réglages › Achats : « Carnet des comptes » et « Comptes : tableau à télécharger » (23/12/2026, migration 181). Un test par point (CC-E1…). Données et numéros INVENTÉS (dépôt public).
// Captures (claires et sombres) seulement si CAPTURES_CO est donné (dossier hors du dépôt).
import { readFileSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, attendreCalme } from './outils.js';
import { FICHE } from './_faux-base-articles.js';
import { COMPTES, MATIERES, PETIT, poserFauxComptes } from './_faux-comptes.js';

const DOSSIER = process.env.CAPTURES_CO;
const lien = (i, plus) => ({ id: `0000000${i}-0000-4000-8000-0000000000ca`, fournisseur_id: 'aaaaaaaa-0000-4000-8000-00000000000f', fournisseur_nom: 'Fournisseur A', code: `R-${i}`, compte_archive: false, mode_ia: 'manuel',
  compte_numero: '601000', compte_libelle: 'Achats de matières', valides: 3, autres: 0, cree_le: '2026-12-02T09:30:00Z', ...plus });
const CARNET = [lien(1, { designation: 'Sac de mortier 25 kg', mode_ia: 'auto' }), lien(2, { designation: 'Disque à tronçonner 125 mm, lot de 10', compte_numero: '606300', compte_libelle: 'Petit équipement', autres: 3 }),
  lien(3, { designation: 'Bande adhésive', code: null, fournisseur_nom: 'Fournisseur B', fournisseur_id: 'bbbbbbbb-0000-4000-8000-00000000000f', compte_numero: '609999', compte_libelle: 'Ancien compte', compte_archive: true, valides: 0 })];
const annee = new Date().getFullYear();
const montant = (n, plus = {}) => ({ facture_id: `f${n}`, numero: `F-${n}`, date_facture: `${annee}-03-1${n}`, mois: `${annee}-03-01`, type_document: 'facture', fournisseur: 'Fournisseur A', ou: 'aucun', chantier_id: null, chantier_nom: null,
  categorie: 'materiaux', compte_id: MATIERES, compte_numero: '601000', compte_libelle: 'Achats de matières', etat_compte: 'valide', montant_ht: 100, test: false, position: 1, ligne_id: `l${n}`, ...plus });

async function ouvrir(page, plus = {}, { absente = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  if (!absente) await page.addInitScript(poserFauxComptes, { comptes: COMPTES, carnet: CARNET, montants: [], ...plus });
  await page.addInitScript(() => {
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, (Array.isArray(corps) ? corps.length : 1) - 1)}/${Array.isArray(corps) ? corps.length : 1}` } });
    window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' }, fetchImpl: async (url, init = {}) => {
      const u = new URL(url); const corps = init.body ? JSON.parse(init.body) : null;
      const r = window.__fauxComptes?.(u, corps);
      if (r) { window.__appels.push({ chemin: u.pathname, corps }); return rep(r.corps, r.statut); }
      if (/comptes/.test(u.pathname)) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      return u.pathname.startsWith('/action/') ? rep({ message: 'inconnu' }, 404) : rep([]);
    } };
  });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const carnet = (page) => page.locator('#reglages-carnet-comptes');
const tableau = (page) => page.locator('#reglages-tableau-comptes');
const rangs = (page) => carnet(page).locator('[data-role="lien-carnet"]');
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
async function capturer(page, nom, cible) {
  if (!DOSSIER) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await attendreCalme(page, 200, 2000);
    await cible.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('CC-E1 le carnet : fournisseur, code, article, compte et son étoile, validé, autre choix ; orange dès trois autres choix ; la recherche', async ({ page }) => {
  await ouvrir(page);
  await expect(rangs(page)).toHaveCount(3);
  expect(await carnet(page).locator('thead th').allTextContents()).toEqual(['Fournisseur', 'Code', 'Article', 'Compte', 'Validé', 'Autre choix', 'Supprimer']);
  await expect(rangs(page).nth(0)).toContainText('601000 · Achats de matières');
  await expect(rangs(page).nth(0).locator('[data-role="etoile-ia"]')).toHaveCount(1);
  await expect(rangs(page).nth(1)).toHaveClass(/lien-contredit/);
  await expect(rangs(page).nth(2)).toContainText('(retiré de la liste)');
  await capturer(page, 'CC-E1-carnet', carnet(page));
  await carnet(page).locator('[data-role="chercher-carnet"]').fill('6063');
  await expect(rangs(page)).toHaveCount(1);
  await expect(rangs(page)).toContainText('Disque à tronçonner');
});

test('CC-E2 régler l’étoile et supprimer un lien, après confirmation', async ({ page }) => {
  await ouvrir(page);
  await rangs(page).nth(0).locator('[data-role="etoile-ia"]').click();
  await page.locator('[data-role="choix-etoile"][data-mode="manuel"]').click();
  await expect.poll(() => appels(page, '/action/regler_mode_compte')).toEqual([{ id: CARNET[0].id, mode: 'manuel', mode_vu: 'auto' }]);
  await rangs(page).nth(2).locator('[data-action="supprimer-lien-compte"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(rangs(page)).toHaveCount(2);
  expect(await appels(page, '/action/supprimer_lien_compte')).toEqual([{ id: CARNET[2].id }]);
});

test('CC-E3 carnet vide : une phrase ; base sans la migration : rien ; refus : la phrase de la porte', async ({ page }) => {
  await ouvrir(page, { carnet: [] });
  await expect(carnet(page).locator('[data-role="carnet-vide"]')).toBeVisible();
});
test('CC-E3b base sans la migration : ni carnet ni tableau', async ({ page }) => {
  await ouvrir(page, {}, { absente: true });
  await expect(carnet(page)).toHaveCount(0);
  await expect(tableau(page)).toHaveCount(0);
});
test('CC-E3c suppression refusée : le lien reste, la phrase s’affiche', async ({ page }) => {
  await ouvrir(page, { refus: { code: 'nom_introuvable', message: 'Ce lien n’est plus dans le carnet. Recharge la page.' } });
  await rangs(page).nth(0).locator('[data-action="supprimer-lien-compte"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(carnet(page).locator('[data-role="carnet-erreur"]')).toHaveText('Ce lien n’est plus dans le carnet. Recharge la page.');
  await expect(rangs(page)).toHaveCount(3);
});

test('CC-E4 le tableau : un mois ou l’année ; une rangée par facture et compte ; l’avoir en moins ; ce qui reste à choisir est dit', async ({ page }) => {
  await ouvrir(page, { montants: [montant(1), montant(1, { ligne_id: 'l1b' }), montant(2, { type_document: 'avoir', montant_ht: -100, compte_id: PETIT, compte_numero: '606300', compte_libelle: 'Petit équipement' }),
    montant(3, { compte_id: null, compte_numero: null, compte_libelle: null, etat_compte: 'a_choisir' }), montant(4, { test: true })] });
  await tableau(page).locator('[data-role="comptes-mois"]').selectOption({ label: 'Mars' });
  const [fichier] = await Promise.all([page.waitForEvent('download'), tableau(page).locator('[data-action="telecharger-comptes"]').click()]);
  expect(fichier.suggestedFilename()).toBe(`comptes-achats-${annee}-03.csv`);
  const lignes = readFileSync(await fichier.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  expect(lignes).toHaveLength(4);
  expect(lignes[1]).toContain('200');
  expect(lignes[2]).toMatch(/Avoir.*606300.*-100/);
  expect(lignes[3]).toContain('À choisir');
  await expect(tableau(page).locator('[data-role="comptes-message"]')).toHaveText('1 facture avec un compte à valider ou à choisir : regarde la dernière colonne.');
  await capturer(page, 'CC-E4-tableau', tableau(page));
  await tableau(page).locator('[data-role="comptes-mois"]').selectOption({ label: 'Avril' });
  await tableau(page).locator('[data-action="telecharger-comptes"]').click();
  await expect(tableau(page).locator('[data-role="comptes-message"]')).toHaveText('Aucune facture sur cette période.');
});

// ------------------------------------------------------------ le lien « toute la facture » d'un fournisseur (24/12/2026, migration 186) : une rangée sans désignation dans la vue
const REGLE = lien(9, { designation: null, code: null, compte_numero: '613500', compte_libelle: 'Locations', valides: 4, autres: 3 });
const AVEC_REGLE = [CARNET[0], CARNET[1], REGLE, CARNET[2]];

test('CF-C1 « Toute la facture » en tête de son fournisseur, « — » en code, mise en avant ; orange dès trois autres choix ; la recherche la trouve', async ({ page }) => {
  await ouvrir(page, { carnet: AVEC_REGLE });
  await expect(rangs(page)).toHaveCount(4);
  expect(await rangs(page).evaluateAll((l) => l.map((x) => x.dataset.id))).toEqual([REGLE.id, CARNET[0].id, CARNET[1].id, CARNET[2].id]);
  const r = rangs(page).nth(0);
  expect((await r.locator('td').allInnerTexts()).slice(0, 3)).toEqual(['Fournisseur A', '—', 'Toute la facture']);
  await expect(r.locator('.carnet-toute-facture')).toHaveCSS('border-top-style', 'dashed');
  await expect(r).toHaveClass(/lien-contredit/);
  await expect(r.locator('[data-role="etoile-ia"]')).toHaveCount(1);
  await expect(carnet(page)).toContainText('ne change jamais tout seul');
  await capturer(page, 'CF-C1-carnet', carnet(page));
  for (const mot of ['toute la facture', '6135']) {
    await carnet(page).locator('[data-role="chercher-carnet"]').fill(mot);
    await expect(rangs(page)).toHaveCount(1);
  }
  await carnet(page).locator('[data-role="chercher-carnet"]').fill('fournisseur b');
  await expect(rangs(page)).toHaveCount(1);
  await expect(rangs(page).locator('.carnet-toute-facture')).toHaveCount(0);
});

test('CF-C2 « Supprimer » : la phrase du fournisseur, puis la rangée disparaît ; son étoile se règle comme les autres', async ({ page }) => {
  await ouvrir(page, { carnet: AVEC_REGLE });
  await rangs(page).nth(0).locator('[data-role="etoile-ia"]').click();
  await expect(page.locator('.menu-etoile-titre')).toHaveText(/^Les prochaines fois qu(e |’).+ t’envoie une facture, pour le compte de la facture :$/);
  await page.locator('[data-role="choix-etoile"][data-mode="auto"]').click();
  await expect.poll(() => appels(page, '/action/regler_mode_compte')).toEqual([{ id: REGLE.id, mode: 'auto', mode_vu: 'manuel' }]);
  await rangs(page).nth(0).getByRole('button', { name: 'Supprimer : Toute la facture, Fournisseur A' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ce compte ne sera plus proposé pour toutes les factures de ce fournisseur. Les factures déjà faites ne changent pas. Le prochain choix sera retenu de nouveau.');
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(rangs(page)).toHaveCount(3);
  expect(await appels(page, '/action/supprimer_lien_compte')).toEqual([{ id: REGLE.id }]);
});
