// Module « Visites » : ajouter depuis l'ordinateur (spec du 28/12/2026), sur le faux serveur. Un test nommé par le numéro du critère. Données inventées.
// Ne prouve ni la voix, ni une vraie position, ni le rangement en base. Captures dans CAPTURES_VISITES, sinon tests/e2e/captures/visites-ajouter/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxVisites, visite, uid, ELEMENTS, png } from './_faux-visites.js';

const DOSSIER = process.env.CAPTURES_VISITES || fileURLToPath(new URL('./captures/visites-ajouter/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
test.use({ viewport: { width: 1280, height: 900 } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const ILLISIBLE = 'Cette photo n’est pas lisible ici : choisis une photo JPEG ou PNG.';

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

async function ouvrir(page, options = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['visites'] } });
  const serveur = await poserFauxVisites(page, { visites: [visite(1, { client_nom: 'Société Exemple', numero: 2 })], ...options });
  await fausseDictee(page);
  await connecter(page, JEROME, { route: `visites/visite/${uid(1)}`, attendreAccueil: false });
  await expect(page.locator('[data-role="bloc"], [data-etat="vide"]').first()).toBeVisible();
  await attendreCalme(page);
  return serveur;
}
const champ = (page) => page.getByLabel('Ta remarque');
const fleche = (page) => page.getByRole('button', { name: 'Ranger le texte' });
const envois = (appels) => appels.filter((a) => a.action === 'envoyer');
const textes = (page) => page.locator('textarea.vis-texte');
const blocs = (page) => page.locator('[data-role="bloc"]');
const photos = (page) => page.locator('[data-role="blocs"] .vis-photo img');
const ranger = async (page, t) => { await champ(page).fill(t); await fleche(page).click(); };
const image = (n) => ({ name: `p${n}.png`, mimeType: 'image/png', buffer: Buffer.from(png(90 + n * 40, 130, 110, 400, 300), 'base64') });
const HEIC = { name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('pas une image') };
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const enBas = (page) => page.evaluate(() => { const r = document.querySelector('.page-visite .vis-s-bas').getBoundingClientRect(); return Math.round(window.innerHeight - r.bottom); });

test('VA-1 VA-12 le module en bas, collé à la fenêtre ; un seul bouton jaune ; les derniers blocs restent atteignables', async ({ page }) => {
  await ouvrir(page);
  await expect(champ(page)).toBeInViewport();
  expect(await enBas(page)).toBe(0);
  for (const nom of ['Ajouter', 'Dicter', 'Ranger le texte']) await expect(page.getByRole('button', { name: nom, exact: true })).toBeVisible();
  await expect(fleche(page)).toBeDisabled();
  const jaunes = () => page.evaluate(() => {
    const jaune = getComputedStyle(document.querySelector('[data-action="pdf"]')).backgroundColor;
    return [...document.querySelectorAll('.page-visite button')].filter((b) => getComputedStyle(b).backgroundColor === jaune).map((b) => b.getAttribute('aria-label') ?? b.textContent.trim());
  });
  expect(await jaunes()).toEqual(['Télécharger le PDF']);
  await expect(page.locator('.page-visite [aria-haspopup="menu"]:not([aria-label="Ajouter"])')).toHaveCount(0);
  await capturer(page, '1-fiche-sombre');
  await theme(page, 'clair');
  await capturer(page, '1-fiche-clair');
  await theme(page, 'sombre');
  await champ(page).fill('un texte');
  expect(await jaunes()).toEqual(['Télécharger le PDF', 'Ranger le texte']);
  await capturer(page, '1-texte-tape');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const dessous = await page.evaluate(() => [document.querySelector('[data-role="blocs"] > :last-child').getBoundingClientRect().bottom, document.querySelector('.page-visite .vis-s-bas').getBoundingClientRect().top]);
  expect(dessous[0]).toBeLessThanOrEqual(dessous[1]);
  await capturer(page, '1-tout-en-bas');
});

test('VA-1 une fiche courte : le module reste au bas de la fenêtre', async ({ page }) => {
  await ouvrir(page, { elements: [] });
  expect(await enBas(page)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
  await capturer(page, '1-fiche-vide');
});

test('VA-3 flèche : le texte apparaît dans le compte rendu sans recharger ; Entrée va à la ligne', async ({ page }) => {
  const { appels } = await ouvrir(page);
  await page.evaluate(() => { window.__pasRecharge = true; });
  await champ(page).fill('Première ligne');
  await champ(page).press('Enter');
  await champ(page).pressSequentially('Seconde ligne');
  expect(envois(appels)).toHaveLength(0);
  await fleche(page).click();
  await expect(blocs(page)).toHaveCount(3);
  await expect(textes(page).nth(2)).toHaveValue('Première ligne\nSeconde ligne');
  await expect(champ(page)).toHaveValue('');
  await expect(page.locator('[data-role="en-attente"]')).toBeHidden();
  expect(envois(appels)).toEqual([expect.objectContaining({ genre: 'texte', visite_id: uid(1), client_id: uid(701), demande_id: uid(501) })]);
  expect(await page.evaluate(() => window.__pasRecharge)).toBe(true);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('chevalier-os.visites.saisie.')))).toEqual([]);
  await capturer(page, '3-texte-range');
});

test('VA-4 VA-6 le même menu qu’au téléphone ; « Photo déjà prise » : plusieurs, réduites ; un fichier illisible est refusé, les autres partent', async ({ page }) => {
  const { appels } = await ouvrir(page);
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Prendre une photo', 'Photo déjà prise', 'Joindre la localisation']);
  await capturer(page, '4-menu-plus');
  const fenetre = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Photo déjà prise' }).click();
  const choix = await fenetre;
  expect(choix.isMultiple()).toBe(true);
  await choix.setFiles([image(1), HEIC, image(2)]);
  await expect(page.locator('.toast').filter({ hasText: ILLISIBLE })).toBeVisible();
  await expect(photos(page)).toHaveCount(7);
  await expect(page.locator('[data-role="en-attente"]')).toBeHidden();
  expect(envois(appels).map((e) => e.genre)).toEqual(['photo', 'photo']);
  expect(Buffer.from(envois(appels)[0].photo, 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  await capturer(page, '4-photos-ajoutees');
  // « Prendre une photo » : à l'ordinateur, la fenêtre des fichiers ; la photo choisie part comme les autres.
  await page.getByRole('button', { name: 'Ajouter' }).click();
  const prise = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Prendre une photo' }).click();
  await (await prise).setFiles([image(3)]);
  await expect(photos(page)).toHaveCount(8);
});

const glisser = (page, type, fichiers) => page.evaluate(({ type, fichiers }) => {
  const t = new DataTransfer();
  for (const f of fichiers) t.items.add(new File([Uint8Array.from(atob(f.b), (c) => c.charCodeAt(0))], f.nom, { type: f.type }));
  const e = new DragEvent(type, { dataTransfer: t, bubbles: true, cancelable: true });
  document.querySelector('.page-visite h1').dispatchEvent(e);
  return e.defaultPrevented;
}, { type, fichiers: fichiers.map((f) => ({ nom: f.name, type: f.mimeType, b: f.buffer.toString('base64') })) });

test('VA-5 glisser des photos sur la fiche : le cadre, puis les photos ; la page n’ouvre jamais l’image', async ({ page }) => {
  const { appels } = await ouvrir(page);
  await expect(page.locator('[data-role="depot"]')).toBeHidden();
  expect(await glisser(page, 'dragover', [image(1)])).toBe(true);
  await expect(page.locator('[data-role="depot"]')).toHaveText('Dépose tes photos ici');
  await page.screenshot({ path: join(DOSSIER, '5-depot.png') });
  await expect(page.locator('[data-role="depot"]')).toBeHidden(); // le geste s'arrête : le cadre s'en va
  await expect(champ(page)).toBeVisible();
  expect(await glisser(page, 'drop', [image(1), HEIC, image(2)])).toBe(true);
  await expect(photos(page)).toHaveCount(7);
  await expect(page.locator('.toast').filter({ hasText: ILLISIBLE })).toBeVisible();
  expect(envois(appels)).toHaveLength(2);
  await page.locator('[data-action="retour"]').click();
  await expect(page.locator('.page-visites')).toBeVisible();
  expect(await page.evaluate(() => { const t = new DataTransfer(); t.items.add(new File(['x'], 'x.png', { type: 'image/png' })); const e = new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; })).toBe(false); // écouteurs retirés
});

test('VA-7 micro : le dicté s’ajoute au texte tapé ; refusé ou absent, un message et on tape', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('Déjà tapé :');
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(champ(page)).toHaveAttribute('placeholder', 'Je t’écoute…');
  await page.evaluate(() => window.__parler('prévoir un volet'));
  await capturer(page, '7-dictee');
  await page.getByRole('button', { name: 'Arrêter et relire' }).click();
  await expect(champ(page)).toHaveValue('Déjà tapé : prévoir un volet');
  await page.getByRole('button', { name: 'Dicter' }).click();
  await page.evaluate(() => { window.__reco.onerror?.({ error: 'not-allowed' }); window.__reco.onend?.(); });
  await expect(page.locator('[data-role="message-dictee"]')).toHaveText('Le micro est bloqué : autorise-le dans les réglages.');
  await page.evaluate(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
  await page.getByRole('button', { name: 'Dicter' }).click();
  await expect(page.locator('[data-role="message-dictee"]')).toHaveText('La dictée n’existe pas dans ce navigateur : tape ton texte.');
  await expect(champ(page)).toBeEditable();
});

test('VA-8 localisation : une ligne sur la fiche', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 43.8, longitude: 5.8 });
  const { appels } = await ouvrir(page);
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await page.getByRole('menuitem', { name: 'Joindre la localisation' }).click();
  await expect(page.locator('.vis-localisation')).toHaveCount(2);
  await expect(page.locator('.vis-localisation').last()).toContainText(/Localisation, à \d\d h \d\d/);
  expect(envois(appels)[0]).toMatchObject({ genre: 'localisation', latitude: 43.8, longitude: 5.8 });
});

test('VA-8 position refusée : un message clair, rien ne part', async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok, ko) => ko({ code: 1 }); });
  const { appels } = await ouvrir(page);
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await page.getByRole('menuitem', { name: 'Joindre la localisation' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'La position est bloquée' })).toBeVisible();
  expect(envois(appels)).toHaveLength(0);
});

test('VA-9 réseau coupé : « pas parti » et « Réessayer », gardé après rechargement, puis parti sans doublon', ATTENDUES, async ({ page }) => {
  const { appels, etat } = await ouvrir(page);
  etat.panne.envoyer = true;
  await ranger(page, 'parti plus tard');
  await expect(page.locator('[data-role="pas-parti"]')).toContainText('pas parti');
  await champ(page).fill('à moitié tapé');
  await capturer(page, '9-pas-parti');
  await page.reload();
  await expect(champ(page)).toHaveValue('à moitié tapé');
  await expect(page.locator('[data-role="en-attente"] .vis-s-texte')).toHaveText(['parti plus tard']);
  delete etat.panne.envoyer;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('[data-role="en-attente"]')).toBeHidden();
  await expect(textes(page)).toHaveCount(3);
  expect(new Set(envois(appels).map((e) => e.element_id)).size).toBe(1);
  expect(etat.elements.filter((e) => e.texte === 'parti plus tard')).toHaveLength(1);
});

test('VA-10 PDF avec un texte pas rangé : pas de PDF, un message', async ({ page }) => {
  const { etat } = await ouvrir(page);
  await champ(page).fill('pas rangé');
  await page.locator('[data-action="pdf"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Range ta remarque avec la flèche, ou efface-la.' })).toBeVisible();
  await capturer(page, '10-pdf-texte-pas-range');
  expect(etat.pdf).toEqual([]);
  await champ(page).fill('');
  const attendu = page.waitForEvent('download');
  await page.locator('[data-action="pdf"]').click();
  await attendu;
});

test('VA-10 un envoi en route : le PDF l’attend', async ({ page }) => {
  const { etat } = await ouvrir(page, { retard: { envoyer: 1500 } });
  await ranger(page, 'en route');
  await expect(page.locator('[data-role="en-route"]')).toBeVisible();
  const attendu = page.waitForEvent('download');
  await page.locator('[data-action="pdf"]').click();
  expect(etat.pdf).toEqual([]);
  await attendu;
  expect(etat.elements.some((e) => e.texte === 'en route')).toBe(true);
  expect(etat.pdf).toHaveLength(1);
});

test('VA-10 un envoi pas parti : pas de PDF sans lui', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page);
  etat.panne.envoyer = true;
  await ranger(page, 'coincé');
  await expect(page.locator('[data-role="pas-parti"]')).toBeVisible();
  await page.locator('[data-action="pdf"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Un ajout n’est pas parti' })).toBeVisible();
  expect(etat.pdf).toEqual([]);
});

test('VA-11 un texte en cours de correction n’est pas perdu quand un ajout arrive', async ({ page }) => {
  const { appels } = await ouvrir(page, { retard: { envoyer: 800 } });
  await ranger(page, 'ajout qui arrive');
  const premier = textes(page).first();
  await premier.click();
  await premier.press('End');
  await page.keyboard.type(' En cours de frappe');
  await expect(textes(page)).toHaveCount(3);
  await expect(premier).toBeFocused();
  await expect(premier).toHaveValue(`${ELEMENTS()[3].texte} En cours de frappe`);
  expect(appels.filter((a) => a.action === 'corriger_texte')).toEqual([]);
  await page.keyboard.type('.');
  await page.locator('.page-visite h1').click();
  await expect.poll(() => appels.filter((a) => a.action === 'corriger_texte').map((a) => a.texte)).toEqual([`${ELEMENTS()[3].texte} En cours de frappe.`]);
});

test('VA-11 la fiche impossible à relire après un ajout : l’écran reste, un message', ATTENDUES, async ({ page }) => {
  const { etat } = await ouvrir(page);
  etat.panne.lire_visite = true;
  await ranger(page, 'enregistré quand même');
  await expect(page.locator('.toast').filter({ hasText: 'la fiche n’a pas pu être relue' })).toBeVisible();
  await expect(page.locator('[data-role="en-attente"]')).toContainText('enregistré quand même');
  await expect(textes(page)).toHaveCount(2);
});
