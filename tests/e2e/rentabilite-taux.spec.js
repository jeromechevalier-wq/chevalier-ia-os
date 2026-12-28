// Réglages « Personnes et taux horaires » (L2-B) : L2-B1 à B6, B21, B25. Aucun réseau réel : _faux-rentabilite.js et un faux `crmsqlBase`, données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, jour } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, OUVRIERS, ouvrier, couleurTheme } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom, o = {}) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled', ...o }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const SANS_TAUX = 'Pas de taux : les heures de cette personne ne peuvent pas être saisies. Donne-lui un taux.';
test.use({ viewport: { width: 1400, height: 900 } });

const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
/** Le faux répertoire : rend les appels reçus. `doublon` : la première création est refusée. */
async function fauxRepertoire(page, { doublon = false, jumelle = false } = {}) {
  const appels = [];
  const fiches = [{ id: 'p-paul', nom: 'Camille Exemple', code: 'client_particulier' }, { id: 'p-a', nom: 'Ouvrier A', code: 'salarie' }, { id: 'p-sans', nom: 'Dominique Essai', code: null }];
  if (jumelle) fiches.push({ id: 'p-bis', nom: 'Camille Exemple', code: 'salarie' });
  const etiquettes = [{ id: 'et-part', nom: 'Client particulier', code: 'client_particulier' }, { id: 'et-salarie', nom: 'Salarié', code: 'salarie' }];
  const personne = (f) => ({ id: f.id, nom: f.nom, type: etiquettes.find((e) => e.code === f.code) ?? null });
  await page.route('**/crmsqlBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const repondre = (status, corps) => route.fulfill({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify(corps) });
    if (c.action === 'choix_avec_qui') {
      const vues = fiches.filter((f) => !c.texte || f.nom.toLowerCase().includes(c.texte.toLowerCase()));
      return repondre(200, { result: { ok: true, etiquettes, organisations: [{ id: 'o1', nom: 'Société Exemple' }], personnes: vues.filter((f) => !c.etiquette_code || f.code === c.etiquette_code).map(personne) } });
    }
    if (c.action === 'lire_fiche') {
      const f = fiches.find((x) => x.id === c.id);
      return repondre(200, { result: { ok: true, fiche: { genre: 'personne', id: f.id, nom: f.nom, email: 'camille@exemple.test', telephone: '0600000000', ville: 'Paris', type: personne(f).type } } });
    }
    if (c.action === 'creer_personne' && doublon && !c.confirmer_doublon) return repondre(409, { error: { status: 'ALREADY_EXISTS', message: 'Une fiche porte déjà ce nom : c\'est peut-être la même.', details: { code: 'doublon_nom' } } });
    const nom = c.action === 'poser_etiquettes' ? fiches.find((f) => f.id === c.id).nom : c.nom;
    await page.evaluate((o) => { window.__faux.ouvriers.push(o); }, ouvrier(9, nom, null));
    const id = c.id ?? 'p-neuve';
    return repondre(200, { result: { ok: true, id, fiche: { genre: 'personne', id, nom } } });
  });
  return appels;
}

async function ouvrir(page, options = {}, { compte = JEROME } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await poserFauxRentabilite(page, { ouvriers: OUVRIERS(), ...options });
  await connecter(page, compte, { route: 'reglages/rentabilite', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const carte = (page) => page.locator('#reglages-rentabilite-taux');
const rangee = (page, nom) => carte(page).locator('tbody tr').filter({ hasText: nom });

test('L2-B1 et B2 mode autonome : la carte, ses cinq colonnes ; sans taux « – ⓘ », la bulle et « Donner un taux »', async ({ page }) => {
  await ouvrir(page);
  await expect(carte(page).getByRole('heading', { level: 2 })).toHaveText('Personnes et taux horaires');
  await expect(carte(page).locator('thead th')).toHaveText(['Personne', 'Taux horaire', 'Depuis le', 'Avant', 'Geste']);
  await expect(rangee(page, 'Ouvrier B').locator('[data-role="avant"]')).toContainText('36,00 € jusqu\'au 31/10/2026');
  const d = rangee(page, 'Ouvrier D');
  await expect(d.locator('[data-role="taux"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(d.locator('[data-role="taux"] .bulle-info')).toHaveText(SANS_TAUX);
  await expect(d.getByRole('button', { name: 'Donner un taux' })).toBeVisible();
  await expect(d.locator('[data-action="donner-taux"]')).toHaveAttribute('aria-label', 'Donner un taux : Ouvrier D'); // pilotabilité : un nom par ligne
  await d.locator('[data-role="taux"] .bouton-info').click();
  await carte(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(DOSSIER, '1-taux-sans-taux.png') });
});

test('L2-B1 mode relié : pas de carte', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  await expect(page.locator('#reglages-rentabilite-mode [data-mode="relie"]')).toHaveAttribute('aria-current', 'true');
  await expect(carte(page)).toBeHidden();
});

test('L2-B3 le stylo du taux, « Changer le taux » : 40,00, depuis aujourd’hui, avant 38,00 jusqu’à la veille ; la vue est relue ; même taux : « Rien n’a changé. »', async ({ page }) => {
  await ouvrir(page);
  // Le stylo est dans la case du taux ; « Donner un taux » reste en bouton jaune, sans stylo.
  await expect(rangee(page, 'Ouvrier A').locator('td.montant [data-action="changer-taux"].bouton-icone')).toBeVisible();
  await expect(rangee(page, 'Ouvrier A').getByRole('button', { name: 'Changer le taux' })).toHaveCount(0);
  await expect(rangee(page, 'Ouvrier D').locator('[data-action="donner-taux"]')).toHaveClass(/bouton-principal/);
  await expect(rangee(page, 'Ouvrier D').locator('[data-action="changer-taux"]')).toHaveCount(0);
  await capturer(page, '2-les-taux');
  await rangee(page, 'Ouvrier A').getByRole('button', { name: 'Modifier : taux horaire de Ouvrier A' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Changer le taux' });
  await expect(fenetre).toContainText('Un nouveau taux vaut pour les heures saisies ensuite');
  await fenetre.locator('[data-champ="taux"]').fill('0');
  await expect(fenetre.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await fenetre.locator('[data-champ="taux"]').fill('40,00');
  await capturer(page, '2-changer-le-taux');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre).toHaveCount(0);
  const fr = (j) => j.split('-').reverse().join('/');
  await expect(rangee(page, 'Ouvrier A').locator('[data-role="taux"]')).toHaveText('40,00 € de l\'heure');
  await expect(rangee(page, 'Ouvrier A').locator('[data-role="depuis"]')).toHaveText(fr(jour(0)));
  await expect(rangee(page, 'Ouvrier A').locator('[data-role="avant"]')).toHaveText(`38,00 € jusqu'au ${fr(jour(-1))}`);
  const appels = await page.evaluate(() => window.__appels);
  expect(appels.filter((a) => a.chemin === '/action/poser_taux_personne').map((a) => a.corps)).toEqual([{ personne_id: OUVRIERS()[1].personne_id, taux_ht: 40 }]);
  expect(appels.filter((a) => a.chemin === '/rest/v1/v_ouvriers')).toHaveLength(2);
  await rangee(page, 'Ouvrier A').getByRole('button', { name: 'Modifier : taux horaire de Ouvrier A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Rien n\'a changé.')).toBeVisible();
});

test('L2-B4 taux refusé par le serveur : la phrase en rouge dans la fenêtre, qui reste ouverte', ATTENDUES, async ({ page }) => {
  const message = 'Le taux horaire est un nombre plus grand que 0, au centime.';
  await ouvrir(page, { refusTaux: { statut: 400, code: 'taux_invalide', message } });
  await rangee(page, 'Ouvrier D').getByRole('button', { name: 'Donner un taux' }).click();
  const fenetre = page.getByRole('dialog', { name: 'Donner un taux' });
  await fenetre.locator('[data-champ="taux"]').fill('39');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre.getByRole('alert')).toHaveText(message);
  await expect(fenetre.getByRole('alert')).toHaveCSS('color', await couleurTheme(page, '--retard'));
});

const ouvrirAjout = async (page) => {
  await carte(page).locator('[data-action="ajouter-personne"]').click();
  return page.getByRole('dialog', { name: 'Ajouter une personne déjà en fiche' });
};

const choisir = async (fenetre, nom) => {
  await fenetre.locator('[data-role="saisie-avec-qui"]').fill(nom.slice(0, 5));
  await fenetre.locator('[data-role="option-avec-qui"]').filter({ hasText: nom }).first().click();
};
const ecritures = (appels) => appels.filter((a) => !['lire_fiche', 'choix_avec_qui'].includes(a.action));

test('L2-B5 et B25 « + Ajouter une personne déjà en fiche » : un client reste client, une deuxième fiche « salarié » est créée ; déjà salariée : rien à faire', async ({ page }) => {
  const appels = await fauxRepertoire(page);
  await ouvrir(page);
  const fenetre = await ouvrirAjout(page);
  const ajouter = fenetre.getByRole('button', { name: 'Ajouter', exact: true });
  await expect(ajouter).toBeDisabled();
  await fenetre.locator('[data-role="saisie-avec-qui"]').click();
  await expect(fenetre.locator('[data-role="option-avec-qui"]')).toHaveCount(3); // les personnes seulement
  await capturer(page, '3-ajouter-la-liste');
  await fenetre.locator('[data-role="option-avec-qui"]').filter({ hasText: 'Ouvrier A' }).click();
  await expect(fenetre.locator('[data-role="effet"]')).toHaveText('Cette personne est déjà salariée.');
  await expect(ajouter).toBeDisabled();
  await choisir(fenetre, 'Camille Exemple');
  await expect(fenetre.locator('[data-role="effet"]')).toHaveText('Sa fiche « Client particulier » reste telle quelle. Une deuxième fiche « Salarié » sera créée avec le même nom et les mêmes coordonnées.');
  await expect(ajouter).toBeEnabled();
  await capturer(page, '3-ajouter-fiche-choisie');
  await ajouter.click();
  await expect(fenetre).toHaveCount(0);
  await expect(rangee(page, 'Camille Exemple').getByRole('button', { name: 'Donner un taux' })).toBeVisible();
  expect(ecritures(appels)).toEqual([{ action: 'creer_personne', nom: 'Camille Exemple', email: 'camille@exemple.test', telephone: '0600000000', ville: 'Paris', etiquettes: ['et-salarie'], confirmer_doublon: true }]);
});

test('L2-B29 le geste refait : la fiche salariée de ce nom existe, rien n’est créé', async ({ page }) => {
  const appels = await fauxRepertoire(page, { jumelle: true });
  await ouvrir(page);
  const fenetre = await ouvrirAjout(page);
  await fenetre.locator('[data-role="saisie-avec-qui"]').fill('Camil');
  await fenetre.locator('[data-role="option-avec-qui"]').filter({ hasText: 'Client particulier' }).click(); // les deux « Camille Exemple » : on reprend le client
  await expect(fenetre.locator('[data-role="effet"]')).toHaveText('Une fiche « Salarié » à ce nom existe déjà : rien à ajouter.');
  await expect(fenetre.getByRole('button', { name: 'Ajouter', exact: true })).toBeDisabled();
  await capturer(page, '3-ajouter-jumelle');
  expect(ecritures(appels)).toEqual([]);
});

test('L2-B30 fiche sans type : elle reçoit « salarié », aucune fiche n’est créée', async ({ page }) => {
  const appels = await fauxRepertoire(page);
  await ouvrir(page);
  const fenetre = await ouvrirAjout(page);
  await choisir(fenetre, 'Dominique Essai');
  await fenetre.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(fenetre).toHaveCount(0);
  expect(ecritures(appels)).toEqual([{ action: 'poser_etiquettes', genre: 'personne', id: 'p-sans', etiquettes: ['et-salarie'] }]);
});

test('L2-B5 nom absent de la liste : « + Créer » ; doublon : la phrase et « Créer quand même »', ATTENDUES, async ({ page }) => {
  const appels = await fauxRepertoire(page, { doublon: true });
  await ouvrir(page);
  const fenetre = await ouvrirAjout(page);
  await fenetre.locator('[data-role="saisie-avec-qui"]').fill('Ouvrier E');
  await fenetre.locator('[data-role="creer"]').click();
  await capturer(page, '3-ajouter-creer');
  await fenetre.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(fenetre.locator('[data-role="doublon"]')).toContainText('Une fiche porte déjà ce nom');
  await fenetre.getByRole('button', { name: 'Créer quand même' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(rangee(page, 'Ouvrier E').getByRole('button', { name: 'Donner un taux' })).toBeVisible();
  expect(appels.at(-1)).toEqual({ action: 'creer_personne', nom: 'Ouvrier E', etiquettes: ['et-salarie'], confirmer_doublon: true });
});

test('L2-B6 compte lecteur : le tableau, aucun bouton', async ({ page }) => {
  await ouvrir(page);
  await expect(rangee(page, 'Ouvrier A')).toBeVisible();
  // La coque donne le rôle au module par `ctx.compte` et `ctx.lecture` : les Réglages du module sont rejoués à part, comme pour un lecteur.
  await page.evaluate(async () => {
    const zone = document.createElement('div'); zone.id = 'essai-lecteur'; document.body.append(zone);
    (await import('/js/modules/rentabilite/ecrans.js')).reglages(zone, { compte: { role: 'lecteur' }, lecture: true });
  });
  const lue = page.locator('#essai-lecteur #reglages-rentabilite-taux');
  await expect(lue.locator('tbody tr')).toHaveCount(4);
  await expect(lue.locator('[data-action="changer-taux"], [data-action="donner-taux"], [data-action="ajouter-personne"]')).toHaveCount(0);
});

test('L2-B21 aucune personne : la phrase', async ({ page }) => {
  await ouvrir(page, { ouvriers: [] });
  await expect(carte(page).locator('[data-etat="vide"]')).toHaveText('Aucune personne avec l\'étiquette « salarié » pour l\'instant. Ajoute la première avec « + Ajouter une personne déjà en fiche ».');
  await expect(carte(page).locator('[data-action="ajouter-personne"]')).toBeVisible();
  await capturer(page, '9-taux-vide');
});

test('L2-B21 lecture en panne : la phrase et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['ouvriers'] });
  await expect(carte(page).locator('[data-etat="erreur"]')).toContainText('Les personnes n\'ont pas pu être lues.');
  await capturer(page, '10-taux-panne');
  await page.evaluate(() => { window.__faux.panne = []; });
  await carte(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(rangee(page, 'Ouvrier A')).toBeVisible();
});

test('L2-B21 base sans la migration 208 : la phrase', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { sansHeures: true });
  await expect(carte(page).locator('[data-etat="pas-installe"]')).toHaveText('Les heures ne sont pas encore installées dans cet espace.');
});
