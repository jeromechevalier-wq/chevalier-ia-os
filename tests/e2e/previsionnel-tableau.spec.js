// Module Prévisionnel, PR 6 : l'écran « Prévisionnel » (tableau du fichier déposé, LECTURE SEULE). Un test par critère du brief (le nom commence par P6.<n>) et une capture par critère visible, en thème sombre
// ET clair, à comparer aux dessins B1, B2, B5, B6, 5-ancien-fichier. Ordinateur seulement (pas de version téléphone). Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base
// (tests/e2e/_previsionnel-faux.js). Captures dans tests/e2e/captures/previsionnel/ (jamais commitées). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { fabriquerClasseur } from '../_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants } from '../../functions/src/previsionnel/index.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules, extra = {}) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules, ...extra } });
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};

async function ouvrir(page, options = {}, { modules = ['previsionnel'], compte = JEROME, extra = {}, route = 'previsionnel/tableau' } = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerModules(modules, extra);
  const faux = await poserFauxPrevisionnel(page, { email: compte, ...options });
  await connecter(page, compte, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('[data-module="previsionnel"] table[data-role="feuille"], [data-module="previsionnel"] [data-etat="vide"], [data-module="previsionnel"] [data-etat="erreur"], [data-module="previsionnel"] [data-role="previsionnel-acces"]').first()).toBeVisible();
  if (options.mois) { await tout(page).locator('[data-action="ouvrir-vues"]').click(); await page.locator('#menu-vues').getByText(new RegExp(`^${options.mois}`)).click(); await expect(page.getByRole('heading', { level: 1 })).toContainText(options.mois); }
  return faux;
}


const F = fabriquerClasseur();
const LU = lireClasseur(F.octets);
const hex = (rgb) => '#' + (rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();

test('6.1 menu et droits : entrée dans son propre bloc ; module non listé = aucune entrée', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('2026');
  await capturer(page, '6.1-menu');
});
test('6.1 menu et droits : sans le module dans « modules », aucune entrée', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(['achatsfactures']);
  await poserFauxPrevisionnel(page, { email: JEROME });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(0);
  await expect(tout(page)).toHaveCount(0);
});
test('6.1 menu et droits : un compte absent de la liste d\'affichage ne voit pas l\'entrée', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerModules(['previsionnel'], { comptes_previsionnel: [JEROME] });
  await poserFauxPrevisionnel(page, { email: CHARLES, comptes: [JEROME] });
  await connecter(page, CHARLES, { route: 'achatsfactures/liste' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="previsionnel/tableau"]')).toHaveCount(0);
});
test('6.1 menu et droits : un compte refusé par le serveur lit « Cet écran est réservé aux personnes autorisées. » (jamais « Reconnecte-toi »)', async ({ page }) => {
  await ouvrir(page, { comptes: [JEROME] }, { compte: CHARLES, extra: { comptes_previsionnel: [CHARLES] } });
  await expect(tout(page).locator('[data-etat="erreur"]')).toContainText('Cet écran est réservé aux personnes autorisées.');
  await expect(page.getByText('Reconnecte-toi')).toHaveCount(0);
  await expect(tout(page).locator('[data-action="reessayer"]')).toHaveCount(0);
  await capturer(page, '6.1-refuse');
});
test('6.1 erreurs : base non installée, dite en français', async ({ page }) => {
  await ouvrir(page, { refus: { statut: 503, code: 'non_installe', message: 'x' } });
  await expect(tout(page).locator('[data-etat="erreur"]')).toContainText('pas encore installé');
});

test('6.2 tableau et couleurs : les lignes du fichier dans l\'ordre, avec fond, couleur, gras du fichier', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars' });
  const feuille = tout(page).locator('table[data-role="feuille"]');
  await expect(feuille.locator('thead th[data-mois]')).toHaveCount(3);
  const numeros = await feuille.locator('tbody tr[data-ligne]').evaluateAll((trs) => trs.map((t) => Number(t.dataset.ligne)));
  expect(numeros).toEqual([...numeros].sort((a, b) => a - b));
  expect(numeros.length).toBeGreaterThan(100);
  // une case dont le fichier fixe un fond : celle-ci doit sortir avec exactement ce fond (et son gras)
  const [adresse, st] = Object.entries(LU.styles).find(([a, v]) => /^A\d+$/.test(a) && v.fond && Number(a.slice(1)) > 3 && v.gras);
  const td = feuille.locator(`tbody tr[data-ligne="${adresse.slice(1)}"] td.previsionnel-libelle`);
  const css = await td.evaluate((el) => ({ fond: getComputedStyle(el).backgroundColor, poids: Number(getComputedStyle(el).fontWeight) }));
  expect(hex(css.fond)).toBe(st.fond.toUpperCase());
  expect(css.poids).toBeGreaterThanOrEqual(600);
  await capturer(page, '6.2-tableau');
});

test('6.2 toutes les colonnes du fichier : les 12 mois et « Total » sont montrés, avec les chiffres du fichier ; seul le mois choisi se corrige', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars' });
  const feuille = tout(page).locator('table[data-role="feuille"]');
  const titres = await feuille.locator('thead th').allInnerTexts();
  expect(titres.length).toBe(await feuille.locator('colgroup col').count());
  expect(titres.map((t) => t.trim())).toContain('Total');
  expect(titres.length).toBeGreaterThanOrEqual(14);
  // la colonne Total (lue dans le fichier) porte un chiffre sur au moins une ligne ; les autres mois (hors des 3 montrés) aussi
  const totaux = await feuille.locator('tbody td.previsionnel-autre').allInnerTexts();
  expect(totaux.filter((t) => /\d/.test(t)).length).toBeGreaterThan(10);
  // seule la colonne du mois choisi a des crayons
  await expect(feuille.locator('td.previsionnel-autre .crayon')).toHaveCount(0);
  await capturer(page, '6.2-toutes-les-colonnes');
});

test('6.3 en-tête : il reste visible sous la barre quand on descend', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars' });
  const th = tout(page).locator('table[data-role="feuille"] thead th').first();
  await page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 200 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = 1500; window.scrollTo(0, 1500); });
  await expect(th).toBeInViewport();
  const haut = await th.evaluate((el) => el.getBoundingClientRect().top);
  expect(haut).toBeLessThan(140);
  await capturer(page, '6.3-entete');
});

test('6.4 à saisir : « ⚠ à saisir » en pointillés (lisible sans la couleur), ⚠ devant le libellé, jamais une case vide', async ({ page }) => {
  await ouvrir(page, { mois: 'Mai' });
  const cases = tout(page).locator('td[data-etat="a-saisir"]');
  expect(await cases.count()).toBeGreaterThan(0);
  await expect(cases.first()).toContainText('à saisir');
  expect(await cases.first().evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
  expect(await cases.first().evaluate((td) => !!td.closest('tr').querySelector('td.previsionnel-libelle svg'))).toBe(true);
  for (const td of await tout(page).locator('td[data-etat="manque"]').all()) expect((await td.textContent()).trim().length).toBeGreaterThan(0);
  await expect(tout(page).locator('[data-role="etat"]')).toContainText('cases à saisir');
  await capturer(page, '6.4-a-saisir');
});

test('6.5 lignes sans paie : regroupées en une ligne dépliable (fermée, puis ouverte) ; une ligne « à saisir » ne se replie jamais', async ({ page }) => {
  const transformer = (nom, r) => {
    if (nom !== 'previsionnel_lire_etat' || !r.lignes) return r;
    // fabrique un cas rare : 4 postes sans montant sur tous les mois et sans alerte (motif « mois_vide »)
    let k = 0;
    for (const l of r.lignes) if (!l.calculee && l.ligne_id && k < 4 && r.mois === 5) { k += 1; l.autres = {}; for (const m of r.mois_affiches) l.cases[m] = { valeur: null, origine: null, valeur_lue: null, nb_changements: 0, question_ouverte: false, manque: { code: 'mois_vide', motif: 'Aucun montant dans le fichier pour ce mois.' } }; l.case = l.cases[5]; }
    return r;
  };
  await ouvrir(page, { transformer, mois: 'Mai' });
  const groupe = tout(page).locator('tr.previsionnel-groupe');
  await expect(groupe).toHaveCount(1);
  await expect(groupe).toContainText('4 autres lignes sans montant sur ces mois');
  await expect(groupe).toHaveAttribute('data-groupe', 'ferme');
  await capturer(page, '6.5-groupe-ferme');
  await groupe.locator('button').click();
  await expect(tout(page).locator('tr.previsionnel-groupe')).toHaveAttribute('data-groupe', 'ouvert');
  await expect(tout(page).locator('tr[data-groupe="ouvert"]:not(.previsionnel-groupe)')).toHaveCount(4);
  await capturer(page, '6.5-groupe-ouvert');
  // les autres lignes (« à saisir ») restent toutes visibles
  expect(await tout(page).locator('td[data-etat="a-saisir"]').count()).toBeGreaterThan(50);
});

test('6.6 mois : « Février 2026 ▾ » change de mois ; l\'année vient du fichier', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues')).toBeVisible();
  await capturer(page, '6.6-menu-mois');
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Février 2026');
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin.endsWith('previsionnel_lire_etat')).at(-1).corps)).mois).toBe(2);
});

test('6.7 bouton fichier : le nom réel du fichier (deux noms différents), icône de téléchargement, le télécharge', async ({ page }) => {
  await ouvrir(page, { nom: 'previsionnel.xlsx' });
  const bouton = tout(page).locator('[data-action="telecharger"]');
  await expect(bouton).toContainText('previsionnel.xlsx');
  await expect(bouton.locator('svg')).toHaveCount(1);
  const [dl] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(dl.suggestedFilename()).toBe('previsionnel.xlsx');
});
test('6.7 bouton fichier : un autre nom de fichier déposé s\'affiche tel quel', async ({ page }) => {
  await ouvrir(page, { nom: 'PREVISIONNEL 2026.xlsx' });
  await expect(tout(page).locator('[data-action="telecharger"]')).toContainText('PREVISIONNEL 2026.xlsx');
  await capturer(page, '6.7-bouton-fichier');
});

test('6.8 sombre : le texte et le fond de la feuille restent ceux du fichier (texte foncé sur fonds clairs)', async ({ page }) => {
  await ouvrir(page, { mois: 'Mars' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  const c = await tout(page).locator('td.previsionnel-montant:not([data-etat])').first().evaluate((el) => ({ texte: getComputedStyle(el).color, fond: getComputedStyle(el.closest('table')).backgroundColor }));
  expect(lum(c.texte)).toBeLessThan(0.3);
  expect(lum(c.fond)).toBeGreaterThan(0.7);
  await capturer(page, '6.8-sombre');
});

test('6.9 ancien fichier : « Ce fichier semble ancien » (Annuler / Continuer quand même) ; Continuer redépose avec confirmer_ancien', async ({ page }) => {
  const lignes = LU.lignes.filter((l) => !l.calculee && l.valeurs?.[1] != null).map((l) => ({ ligne: l.ligne, montant: null }));
  const faux = await ouvrir(page);
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  // PR 8 : le fichier du prévisionnel se dépose par « + Documents » > « Ajouter des documents » (rôle « Fichier du prévisionnel »).
  await tout(page).locator('[data-action="documents"]').click();
  await page.locator('.dialogue [data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  await ajout.locator('[data-champ="documents-previsionnel"]').setInputFiles({ name: 'ancien.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(ecrireMontants(F.octets, 1, lignes, { ecraser: true }).octets) });
  await ajout.locator('[data-champ="role-document"]').selectOption('fichier');
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  const alerte = page.getByRole('dialog').filter({ hasText: 'Ce fichier semble ancien' });
  await expect(alerte).toContainText('Ce fichier semble ancien');
  await expect(alerte).toContainText('Le mois de janvier, déjà validé, n’y est pas. Ajoute plutôt la dernière version de previsionnel.xlsx.');
  await expect(alerte.getByRole('button', { name: 'Annuler' })).toBeVisible();
  await capturer(page, '6.9-ancien-fichier');
  await alerte.getByRole('button', { name: 'Continuer quand même' }).click();
  await expect(alerte).toBeHidden();
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin.endsWith('deposer_fichier')).at(-1).corps)).confirmer_ancien).toBe(true);
});
test('6.9 dépôt : un fichier qui n\'est pas Excel est refusé dans la fenêtre, qui reste ouverte (clair et sombre)', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('[data-action="documents"]').click();
  await page.locator('.dialogue [data-action="ajouter-documents"]').click();
  await page.locator('.dialogue').last().locator('[data-champ="documents-previsionnel"]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') });
  await expect(page.locator('[data-erreur="fichier"]')).toContainText('.xlsx');
  await expect(page.locator('.dialogue').last().getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await capturer(page, '6.9-depot-refuse');
});

async function deposerRetouche(page, faux) {
  const ligne = LU.lignes.filter((l) => !l.calculee && l.valeurs?.[3] != null).slice(0, 3);
  await faux.deposer(Buffer.from(ecrireMontants(F.octets, 3, ligne.map((l, i) => ({ ligne: l.ligne, montant: 777700 + i * 100 })), { ecraser: true }).octets));
  await page.reload();
  const recap = tout(page).locator('[data-role="recapitulatif"]');
  await expect(recap).toBeVisible();
  await recap.locator('button').first().click();
  return recap;
}
test('6.10 récapitulatif : UN cadre « 3 cases changées », avant → après ; sans réponse rien ne change ; « C\'est bon » puis « Revenir à l\'ancien » le vident', async ({ page }) => {
  const faux = await ouvrir(page);
  const recap = await deposerRetouche(page, faux);
  await expect(tout(page).locator('[data-role="recapitulatif"]')).toHaveCount(1);
  await expect(recap).toContainText('3 cases changées dans votre fichier');
  await expect(recap.locator('li[data-changement]')).toHaveCount(3);
  await expect(recap.locator('li[data-changement]').first()).toContainText('→');
  await expect(recap.locator('[data-action="recap-ok"]')).toHaveCount(3);
  await expect(recap.locator('[data-action="recap-revenir"]')).toHaveCount(3);
  await expect(recap).toContainText('Sans réponse, ton chiffre reste.');
  await capturer(page, '6.10-recapitulatif');
  await recap.locator('[data-action="recap-ok"]').first().click();
  await expect(recap.locator('li[data-changement]')).toHaveCount(2);
  await recap.locator('[data-action="recap-revenir"]').first().click();
  await expect(recap.locator('li[data-changement]')).toHaveCount(1);
  await recap.locator('[data-action="recap-ok"]').first().click();
  await expect(recap).toBeHidden();
});
test('6.10 récapitulatif : sur un mois validé, « Revenir à l\'ancien » demande confirmation', async ({ page }) => {
  const faux = await ouvrir(page);
  await faux.appeler('previsionnel_valider_mois', { annee: 2026, mois: 3 });
  const recap = await deposerRetouche(page, faux);
  await recap.locator('[data-action="recap-revenir"]').first().click();
  const alerte = page.getByRole('dialog');
  await expect(alerte).toContainText('Mars 2026 est déjà validé');
  await expect(alerte).toContainText('Revenir à l’ancien');
  await capturer(page, '6.10-mois-valide');
  await alerte.getByRole('button', { name: 'Annuler' }).click();
  await expect(recap.locator('li[data-changement]')).toHaveCount(3);
});

test('6.11 données et IA : le lien ouvre la bulle avec le texte exact', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('.previsionnel-lien-discret').click();
  const bulle = page.locator('.bulle-info').first();
  await expect(bulle).toBeVisible();
  await expect(bulle).toContainText('Envoyé à l’IA, seulement si notre lecture ne suffit pas');
  await expect(bulle).toContainText('Bulletin de paie : le mois et quelques montants (salaire brut, charges), sans aucun nom ni matricule.');
  await expect(bulle).toContainText('Jamais envoyé');
  await expect(bulle).toContainText('Les assistants (ChatGPT, Claude) n’y ont pas accès.');
  await capturer(page, '6.11-donnees-ia');
});

test('6.cas vide : aucun fichier déposé, une phrase et un bouton jaune', async ({ page }) => {
  await ouvrir(page, { classeur: null });
  await expect(tout(page).locator('[data-etat="vide"]')).toContainText('Aucun fichier Excel du prévisionnel');
  await expect(tout(page).locator('[data-action="ajouter-fichier"]')).toBeVisible();
  await capturer(page, '6.cas-vide');
});
