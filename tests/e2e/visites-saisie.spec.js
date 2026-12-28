// Module « Visites » : saisie sur téléphone et tablette, sur le faux serveur. Données inventées. Ne prouve ni la voix ni l'appareil photo d'un vrai appareil.
// Captures dans CAPTURES_VISITES, sinon tests/e2e/captures/visites-saisie/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxVisites, visite, uid, element, ELEMENTS, png } from './_faux-visites.js';

const DOSSIER = process.env.CAPTURES_VISITES || fileURLToPath(new URL('./captures/visites-saisie/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const AUJOURDHUI = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const CLIENTS = () => [
  { genre: 'organisation', id: uid(701), nom: 'Société Exemple', ville: 'Paris' },
  { genre: 'personne', id: uid(702), nom: 'Famille Exemple', ville: 'Ville' },
];
const DEMANDES = () => ({ [uid(701)]: [{ demande_id: uid(501), adresse: '12 rue des Lilas, 75000 Paris', etat: 'en_cours', nb_visites: 1 }] });

/** Fausse reconnaissance vocale : le test fait « parler » avec window.__parler('…'). */
const fausseDictee = (page) => page.addInitScript(() => {
  class R {
    start() { window.__reco = this; this.resultats = []; }
    stop() { setTimeout(() => this.onend?.(), 10); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = R;
  window.webkitSpeechRecognition = R;
  window.__parler = (t) => { window.__reco.resultats.push([{ transcript: t }]); window.__reco.onresult?.({ results: window.__reco.resultats }); };
});

async function ouvrir(page, { route = 'visites/saisie', modules = ['visites'], visites = [], clients = CLIENTS(), demandes = DEMANDES(), elements = [] } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  const serveur = await poserFauxVisites(page, { visites, clients, demandes, elements });
  await fausseDictee(page);
  await connecter(page, JEROME, { route, attendreAccueil: false });
  return serveur;
}
const ecran = (page, nom) => page.locator(`.vis-s [data-ecran="${nom}"]`);
const envois = (appels) => appels.filter((a) => a.action === 'envoyer');
const champ = (page) => page.getByLabel('Ta remarque');
const meta = (page) => page.locator('meta[name="viewport"]').getAttribute('content');
const sansDefilementHorizontal = async (page) => expect(await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])).toEqual([390, 390]);

test('VS-20 la page « Visites » : étroite, claire, sans menu ; en la quittant tout revient', async ({ page }) => {
  await ouvrir(page, { visites: [visite(1, { jour: AUJOURDHUI(), client_nom: 'Société Exemple', numero: 2, nb_photos: 5 })], elements: ELEMENTS() });
  await expect(ecran(page, 'accueil')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nouvelle visite' })).toBeVisible();
  await expect(page.locator('.vis-s [data-role="a-continuer"] button')).toContainText(['Société Exemple · visite n° 2']);
  await expect(page.locator('.vis-s [data-role="a-continuer"]')).toContainText('Commencée à 10 h 00 · 5 photos');
  expect(await meta(page)).toBe('width=device-width, initial-scale=1');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'clair');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest-visites.webmanifest');
  await sansDefilementHorizontal(page);
  await capturer(page, '0-accueil');
  await page.evaluate(() => { location.hash = '#/visites/liste'; });
  await expect(page.locator('.page-visites')).toBeVisible();
  await expect(page.locator('.vis-s')).toHaveCount(0);
  expect(await meta(page)).toBe('width=1280');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'sombre');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
});

test('VS-21 client, demande, texte, photo, position : la visite n’existe qu’au premier envoi', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 43.8, longitude: 5.8 });
  const { appels } = await ouvrir(page, { visites: [visite(1, { jour: '2026-12-01', client_id: uid(701), demande_id: uid(501), client_nom: 'Société Exemple' })] });
  await page.getByRole('button', { name: 'Nouvelle visite' }).click();
  await expect(ecran(page, 'client').getByRole('button', { name: /Société Exemple/ })).toContainText('Paris');
  await capturer(page, '1a-client');
  await page.getByRole('button', { name: /Société Exemple/ }).click();
  await expect(ecran(page, 'demande')).toContainText('Dernière visite le 01/12/2026 · ce sera la visite n° 2');
  await expect(ecran(page, 'demande')).toContainText('Nouvelle demande');
  await capturer(page, '2-demande');
  await page.getByRole('button', { name: /Même demande/ }).click();
  await expect(ecran(page, 'visite').getByRole('heading')).toHaveText('Société Exemple · visite n° 2');
  expect(envois(appels)).toHaveLength(0);
  const fleche = page.getByRole('button', { name: 'Ranger le texte' });
  await expect(fleche).toBeDisabled();

  await champ(page).fill('Le mur nord est humide.');
  await fleche.click();
  await expect(champ(page)).toHaveValue('');
  await expect.poll(() => envois(appels).length).toBe(1);
  expect(envois(appels)[0]).toMatchObject({ genre: 'texte', texte: 'Le mur nord est humide.', client_id: uid(701), demande_id: uid(501) });

  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Prendre une photo', 'Photo déjà prise', 'Joindre la localisation']);
  await capturer(page, '3c-menu-plus');
  await page.keyboard.press('Escape');
  const photo = (n) => ({ name: `p${n}.png`, mimeType: 'image/png', buffer: Buffer.from(png(120 + n * 20, 130, 110, 400, 300), 'base64') });
  await page.locator('input[data-photo="galerie"]').setInputFiles([photo(1), photo(2), photo(3), photo(4)]);
  await expect.poll(() => envois(appels).length).toBe(5);
  expect(envois(appels)[1].genre).toBe('photo');
  expect(Buffer.from(envois(appels)[1].photo, 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff])); // réduite et mise en JPEG dans l'appareil
  await expect(page.locator('input[data-photo="appareil"]')).toHaveAttribute('capture', 'environment');

  await page.getByRole('button', { name: 'Ajouter' }).click();
  await page.getByRole('menuitem', { name: 'Joindre la localisation' }).click();
  await expect.poll(() => envois(appels).length).toBe(6);
  expect(envois(appels)[5]).toMatchObject({ genre: 'localisation', latitude: 43.8, longitude: 5.8 });
  await expect(page.locator('[data-role="localisation"]')).toContainText('Ouvrir sur la carte');
  await expect(page.locator('.vis-s-photos img')).toHaveCount(4);
  await expect(page.locator('[data-role="pas-parti"]')).toHaveCount(0);
  await sansDefilementHorizontal(page);
  await expect(champ(page)).toBeInViewport();
  await capturer(page, '3d-compte-rendu');
});

test('VS-22 retour avant tout envoi : retour au choix du client, aucune visite', async ({ page }) => {
  const { appels } = await ouvrir(page);
  await page.getByRole('button', { name: 'Nouvelle visite' }).click();
  await page.getByRole('button', { name: /Famille Exemple/ }).click(); // aucune demande : on arrive tout droit au compte rendu
  await expect(ecran(page, 'visite').getByRole('heading')).toHaveText('Famille Exemple · visite n° 1');
  await page.getByRole('button', { name: 'Retour' }).click();
  await expect(ecran(page, 'client')).toBeVisible();
  await page.getByRole('button', { name: 'Retour' }).click();
  await expect(ecran(page, 'accueil')).toBeVisible();
  await expect(page.locator('[data-role="a-continuer"] button')).toHaveCount(0);
  expect(envois(appels)).toHaveLength(0);
});

test('VS-23 dictée : le carré laisse relire, la flèche arrête et range', async ({ page }) => {
  const { appels } = await ouvrir(page, { route: `visites/saisie/visite/${uid(1)}`, visites: [visite(1, { client_nom: 'Société Exemple', numero: 2 })], elements: ELEMENTS() });
  await expect(ecran(page, 'visite')).toContainText('mur nord');
  // Le champ est entier (il a la hauteur de son texte) et « Localisation » tient sur une ligne.
  expect(await champ(page).evaluate((e) => e.clientHeight >= e.scrollHeight && e.clientHeight > 20)).toBe(true);
  expect(await page.locator('[data-role="localisation"] strong').evaluate((e) => e.getClientRects().length === 1 && e.getBoundingClientRect().height < 30)).toBe(true);
  await capturer(page, '3a-au-repos');
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(champ(page)).toHaveAttribute('placeholder', 'Je t’écoute…');
  await capturer(page, '3b-pendant-la-dictee');
  await page.evaluate(() => window.__parler('la fenêtre est à remplacer'));
  await page.getByRole('button', { name: 'Arrêter et relire' }).click();
  await expect(champ(page)).toHaveValue('La fenêtre est à remplacer');
  expect(envois(appels)).toHaveLength(0);
  await page.getByRole('button', { name: 'Dicter' }).click();
  await page.evaluate(() => window.__parler('mesurer avant de commander'));
  await page.getByRole('button', { name: 'Ranger le texte' }).click();
  await expect.poll(() => envois(appels).map((e) => e.texte)).toEqual(['La fenêtre est à remplacer mesurer avant de commander']);
  await expect(champ(page)).toHaveValue('');
});

test('VS-24 dictée refusée ou muette : un message, le clavier marche', async ({ page }) => {
  await ouvrir(page, { route: `visites/saisie/visite/${uid(1)}`, visites: [visite(1)], elements: [] });
  await page.getByRole('button', { name: 'Dicter' }).click();
  await page.evaluate(() => { window.__reco.onerror?.({ error: 'not-allowed' }); window.__reco.onend?.(); });
  await expect(page.locator('[data-role="message-dictee"]')).toHaveText('Le micro est bloqué : autorise-le dans les réglages.');
  await champ(page).fill('tapé');
  await expect(page.getByRole('button', { name: 'Ranger le texte' })).toBeEnabled();
});

test('VS-25 réseau coupé : « pas parti » en rouge ; le texte à moitié tapé et ce qui attend survivent au rechargement, puis partent une seule fois', { annotation: { type: 'erreurs-reseau-attendues' } }, async ({ page }) => {
  const { appels, etat } = await ouvrir(page, { route: `visites/saisie/visite/${uid(1)}`, visites: [visite(1)], elements: [], });
  etat.panne.envoyer = true;
  await champ(page).fill('parti plus tard');
  await page.getByRole('button', { name: 'Ranger le texte' }).click();
  await expect(page.locator('[data-role="pas-parti"]')).toContainText('pas parti');
  await capturer(page, '4-pas-parti');
  await champ(page).fill('à moitié tapé');
  await page.reload();
  await expect(champ(page)).toHaveValue('à moitié tapé');
  await expect(page.locator('[data-role="pas-parti"]')).toBeVisible();
  delete etat.panne.envoyer;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('[data-role="pas-parti"]')).toHaveCount(0);
  expect(new Set(envois(appels).map((e) => e.element_id)).size).toBe(1);
  await expect(page.locator('.vis-s-texte')).toHaveText(['parti plus tard']);
});

test('VS-26 pas de réseau en arrivant : la phrase de la spec et « Réessayer »', { annotation: { type: 'erreurs-reseau-attendues' } }, async ({ page }) => {
  const { etat } = await ouvrir(page);
  etat.panne.lister_clients = true;
  await page.getByRole('button', { name: 'Nouvelle visite' }).click();
  await expect(ecran(page, 'client')).toContainText('Pas de réseau : la visite ne peut pas démarrer.');
  delete etat.panne.lister_clients;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('button', { name: /Famille Exemple/ })).toBeVisible();
});

test('VS-27 nouveau client : le nom suffit, et un nom déjà pris demande « c’est lui ? »', { annotation: { type: 'erreurs-reseau-attendues' } }, async ({ page }) => {
  const { appels, etat } = await ouvrir(page);
  await page.getByRole('button', { name: 'Nouvelle visite' }).click();
  await page.getByRole('button', { name: 'Nouveau client' }).click();
  await page.getByLabel('Nom', { exact: false }).fill('Famille Modèle');
  await expect(page.getByLabel('Particulier')).toBeChecked();
  await capturer(page, '1b-nouveau-client');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(ecran(page, 'visite').getByRole('heading')).toHaveText('Famille Modèle · visite n° 1');
  expect(etat.fiches.at(-1)).toMatchObject({ action: 'creer_personne', nom: 'Famille Modèle' });
  await page.evaluate(() => { location.hash = '#/visites/saisie/client'; });
  await page.getByRole('button', { name: 'Nouveau client' }).click();
  await page.getByLabel('Nom', { exact: false }).fill('Famille Exemple');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('dialog').last()).toContainText('Ce client existe déjà : c’est lui ?');
  await page.getByRole('button', { name: 'Oui, c’est lui' }).click();
  await expect(ecran(page, 'visite').getByRole('heading')).toHaveText('Famille Exemple · visite n° 1');
  expect(appels.filter((a) => a.action === 'envoyer')).toHaveLength(0);
});

test('VS-28 tablette : la même page, une colonne centrée de 760 au plus, 4 photos par ligne', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await ouvrir(page, { route: `visites/saisie/visite/${uid(1)}`, visites: [visite(1, { client_nom: 'Société Exemple', numero: 2 })],
    elements: [element(1, 'photo'), element(2, 'photo'), element(3, 'photo'), element(5, 'photo'), element(7, 'photo'), element(4, 'texte', { texte: 'Le mur nord est humide.' })] });
  await expect(page.locator('.vis-s-photos img')).toHaveCount(5);
  expect(await page.locator('.vis-s-colonne').first().evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(760);
  const hauts = await page.locator('.vis-s-photos > *').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().top));
  expect(hauts.filter((h) => h === hauts[0])).toHaveLength(4);
  await capturer(page, '5-tablette');
});

test('VS-29 module éteint : pas de page de saisie, aucun appel', async ({ page }) => {
  const { appels } = await ouvrir(page, { modules: ['devis'] });
  await attendreCalme(page);
  await expect(page.locator('.vis-s')).toHaveCount(0);
  expect(await meta(page)).toBe('width=1280');
  expect(appels).toEqual([]);
});

test('VS-30 première fois sur un téléphone : le bandeau propose « Nouvelle visite »', async ({ page }) => {
  await ouvrir(page, { route: 'visites/liste' });
  const entree = page.locator('.bandeau-ordinateur').getByRole('link', { name: 'Nouvelle visite' });
  await expect(entree).toBeVisible();
  await capturer(page, '6-bandeau');
  await entree.click();
  await expect(ecran(page, 'accueil')).toBeVisible();
  await expect(page.locator('.bandeau-ordinateur')).toBeHidden();
});

const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues' } };
const VISITE = () => ({ route: `visites/saisie/visite/${uid(1)}`, visites: [visite(1)], elements: [] });
const ranger = async (page, texte) => { await champ(page).fill(texte); await page.getByRole('button', { name: 'Ranger le texte' }).click(); };
const cles = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('chevalier-os.visites.saisie.')));

test('VS-31 l’appareil refuse de garder un envoi : un message le dit, rien ne disparaît', ATTENDUES, async ({ page }) => {
  await page.addInitScript(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('plein', 'QuotaExceededError'); }; });
  const { etat } = await ouvrir(page, VISITE());
  etat.panne.envoyer = true;
  await expect(page.locator('[data-role="non-garde"]')).toBeHidden();
  await ranger(page, 'à ne pas perdre');
  await expect(page.locator('[data-role="non-garde"]')).toContainText('refuse d’enregistrer');
  await expect(page.locator('.vis-s-texte')).toHaveText(['à ne pas perdre']);
  await capturer(page, '7-appareil-refuse');
});

test('VS-32 l’appareil refuse de garder le texte à moitié tapé : un message le dit', async ({ page }) => {
  await page.addInitScript(() => {
    const ecrire = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k.startsWith('chevalier-os.visites.')) throw new DOMException('plein', 'QuotaExceededError'); ecrire.call(this, k, v); };
  });
  await ouvrir(page, VISITE());
  await champ(page).fill('brouillon');
  await expect(page.locator('[data-role="non-garde"]')).toBeVisible();
});

test('VS-33 une erreur sans code ne bloque pas la file : les suivants partent, l’élément peut être abandonné', ATTENDUES, async ({ page, context }) => {
  const { etat } = await ouvrir(page, VISITE());
  await expect(champ(page)).toBeVisible(); // l'écran doit être chargé avant de couper le réseau (sinon, sur une machine lente, c'est lui qui ne se charge pas)
  // Vraie coupure : on attend, sans proposer d'abandonner.
  etat.panne.envoyer = true;
  await context.setOffline(true);
  await ranger(page, 'celui qui coince');
  await expect(page.locator('[data-role="pas-parti"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abandonner' })).toHaveCount(0);
  delete etat.panne.envoyer;
  etat.panneEnvoi = (c) => c.texte === 'celui qui coince';
  await context.setOffline(false);
  await ranger(page, 'le suivant');
  await expect.poll(() => etat.elements.map((e) => e.texte)).toEqual(['le suivant']);
  await capturer(page, '8-abandonner');
  await page.getByRole('button', { name: 'Abandonner' }).click();
  await expect(page.getByRole('dialog')).toContainText('ne sera jamais envoyé');
  await page.getByRole('dialog').getByRole('button', { name: 'Abandonner' }).click();
  await expect(page.locator('[data-role="pas-parti"]')).toHaveCount(0);
  await expect(page.locator('.vis-s-texte')).toHaveText(['le suivant']);
});

test('VS-34 le contexte a disparu : l’envoi part quand même ; sans aucun client connu, il reste visible', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page, VISITE());
  etat.panne.envoyer = true;
  await ranger(page, 'orphelin');
  await expect(page.locator('[data-role="pas-parti"]')).toBeVisible();
  await page.evaluate(() => { localStorage.clear(); location.hash = '#/visites/saisie'; });
  await page.evaluate(() => new Promise((ok, ko) => {
    const r = indexedDB.open('chevalier-os.visites', 1);
    r.onsuccess = () => {
      const t = r.result.transaction('envois', 'readwrite');
      const lus = t.objectStore('envois').getAll();
      lus.onsuccess = () => t.objectStore('envois').put({ element_id: '00000000-0000-4000-8000-000000000999', visite_id: '00000000-0000-4000-8000-000000000998', compte: lus.result[0].compte, genre: 'texte', texte: 'sans client', cree: 1 });
      t.oncomplete = ok;
      t.onerror = ko;
    };
  }));
  delete etat.panne.envoyer;
  await page.reload();
  await expect.poll(() => etat.elements.map((e) => e.texte)).toEqual(['orphelin']);
  // La page se met à jour quand l'envoi part.
  await expect(page.locator('[data-role="a-continuer"]')).not.toContainText('pas parti');
  const perdu = page.locator('[data-role="orphelin"]');
  await expect(perdu).toContainText('sans client');
  await capturer(page, '9-orphelin');
  await perdu.getByRole('button', { name: 'Abandonner' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Abandonner' }).click();
  await expect(perdu).toHaveCount(0);
});

test('VS-35 une fois tout parti, le nom du client ne reste pas dans l’appareil', async ({ page }) => {
  const { etat } = await ouvrir(page, VISITE());
  await ranger(page, 'parti');
  await expect.poll(() => etat.elements.length).toBe(1);
  await expect.poll(() => cles(page)).toEqual([]);
});
