// Module Rendez-vous, brief C (15/11/2026) : « Modifier le rendez-vous » (C1) et « Renvoyer le SMS » (C2) sur la fiche. Les fonctions du serveur sont simulées dans le navigateur (aucun SMS, aucun appel réel).
// Un test par point, nom commençant par C1 ou C2, une capture chacun dans tests/e2e/captures/rdv-modifier/ (jamais committée). Données fictives, dates fixes en hiver (Paris = UTC+1).
import { test, expect, connecter, allerA, listerDocuments, lireDocument, ecrireDocument, estTelephone } from './outils.js';

const CAPTURES = 'e2e/captures/rdv-modifier';
const capture = (page, nom) => page.screenshot({ path: `${CAPTURES}/${nom}${estTelephone(page) ? '-telephone' : ''}.png`, animations: 'disabled' });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const CRENEAUX = ['2031-02-18T09:00:00.000Z', '2031-02-19T13:00:00.000Z'];

async function simulerServeur(page, { reponseEnvoi = () => ({ result: { ok: true, declenche: true } }) } = {}) {
  const demandes = [];
  await page.route(/cloudfunctions\.net\/rdvEtat$/, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ result: { branche: true } }) });
  });
  await page.route(/cloudfunctions\.net\/rdvEnvoyer$/, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const demande = JSON.parse(route.request().postData() ?? '{}').data;
    demandes.push(demande);
    const r = reponseEnvoi(demande);
    if (r.erreur) return route.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: JSON.stringify({ error: { status: r.erreur.status, message: r.erreur.message } }) });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(r) });
  });
  return demandes;
}
test.beforeEach(async ({ context }) => {
  await context.route('https://apis.google.com/**', (route) => route.fulfill({ status: 200, body: '', headers: { 'Content-Type': 'text/javascript' } }));
  // Jamais d'appel réel au serveur : « branché ? » est simulé pour tous les tests (simulerServeur le remplace quand un test regarde les demandes).
  await context.route(/cloudfunctions\.net\/rdvEtat$/, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ result: { branche: true } }) });
  });
});

async function semer(extra = {}) {
  await ecrireDocument('rdv_rendezvous/r1', { client: 'M. Durand', objet: 'Visite avant terrassement', adresse: '12 rue des Lilas\n69000 Lyon', commune: 'Lyon', creneaux: CRENEAUX, etat: 'en_attente', creneauChoisi: null, archive: false, tour: 1, relancesFaites: 0, envoiDemandeLe: null, confirmeLe: null, annule: false, ...extra });
  await ecrireDocument('rdv_participants/p1', { rendezVousId: 'r1', personneId: null, nom: 'M. Durand', role: 'Client', telephone: '+33600000001', reponse: '', etatReponse: 'attente', creneauxOk: [] });
  await ecrireDocument('rdv_participants/p2', { rendezVousId: 'r1', personneId: null, nom: 'Terrassier', role: 'Terrassier', telephone: '+33600000002', reponse: '', etatReponse: 'attente', creneauxOk: [] });
}
const ouvrirFiche = async (page) => { await connecter(page); await allerA(page, 'Rendez-vous'); await page.locator('.carte-rdv').first().click(); await expect(page).toHaveURL(/#\/rdv\/liste\/r1$/); };
// 29/12/2026 : plus de fenêtre « Modifier le rendez-vous » ni de « … » : un crayon par information, saisie sur place.
const crayon = (page, champ) => page.locator(`[data-action="modifier-champ"][data-champ="${champ}"]`);
const saisieDe = (page) => page.locator('[data-role="edition-rdv"]');
const modifier = async (page, champ) => { await crayon(page, champ).click(); return saisieDe(page); };
const enregistrer = async (page) => { await saisieDe(page).getByRole('button', { name: 'Enregistrer' }).click(); await expect(saisieDe(page)).toHaveCount(0); };

test('C1 avant le premier envoi, les crayons changent l’objet, l’adresse, les participants (ajout, retrait, numéro) et les créneaux', async ({ page }) => {
  await semer();
  await ouvrirFiche(page);
  await expect(page.getByRole('button', { name: 'Actions du rendez-vous' })).toHaveCount(0);
  await expect(page.locator('[data-action="basculer-archive"]')).toHaveText('Archiver');
  await expect(page.locator('[data-action="modifier-champ"]')).toHaveCount(4);
  await capture(page, 'C1-fiche');
  await (await modifier(page, 'objet')).getByLabel('Objet de la visite').fill('Visite du terrain');
  await enregistrer(page);
  await (await modifier(page, 'adresse')).getByLabel('Adresse du rendez-vous').fill('3 impasse du Four\n38000 Grenoble');
  await enregistrer(page);
  let saisie = await modifier(page, 'participants');
  await saisie.locator('[data-role="participant"]').nth(1).getByLabel('Retirer ce participant').click();
  await saisie.getByRole('button', { name: 'Ajouter une personne' }).click();
  const nouvelle = saisie.locator('[data-role="participant"]').nth(1);
  await nouvelle.getByLabel('Nom', { exact: true }).fill('Mme Neuve');
  await nouvelle.getByLabel('Téléphone mobile').fill('06 00 00 00 09');
  await saisie.locator('[data-role="participant"]').nth(0).getByLabel('Téléphone mobile').fill('06 00 00 00 05');
  await capture(page, 'C1-saisie-participants');
  await enregistrer(page);
  saisie = await modifier(page, 'creneaux');
  await expect(saisie.getByLabel('Créneau 1')).toHaveValue('2031-02-18T10:00');
  await saisie.getByLabel('Créneau 2').fill('2031-03-04T14:30');
  await capture(page, 'C1-saisie-creneaux');
  await enregistrer(page);
  await expect.poll(async () => (await lireDocument('rdv_rendezvous/r1'))?.creneaux?.[1]).toBe('2031-03-04T13:30:00.000Z');
  const r = await lireDocument('rdv_rendezvous/r1');
  expect(r.objet).toBe('Visite du terrain');
  expect(r.commune).toBe('Grenoble');
  expect(r.creneaux).toHaveLength(2);
  const parts = (await listerDocuments('rdv_participants')).filter((p) => p.rendezVousId === 'r1');
  expect(parts.map((p) => p.nom).sort()).toEqual(['M. Durand', 'Mme Neuve']);
  expect(parts.find((p) => p.nom === 'M. Durand').telephone).toBe('+33600000005');
  expect(parts.find((p) => p.nom === 'Mme Neuve').telephone).toBe('+33600000009');
  await expect(page.locator('tr[data-participant]')).toHaveCount(2);
  await capture(page, 'C1-fiche-apres');
});

test('C1 les règles de la création s’appliquent : un numéro fixe est refusé avec une phrase, rien n’est écrit', async ({ page }) => {
  await semer();
  await ouvrirFiche(page);
  const saisie = await modifier(page, 'participants');
  await saisie.locator('[data-role="participant"]').nth(0).getByLabel('Téléphone mobile').fill('04 72 00 00 00');
  await saisie.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(saisie.locator('.erreur')).toContainText('Participant 1');
  await capture(page, 'C1-erreur');
  expect((await lireDocument('rdv_participants/p1')).telephone).toBe('+33600000001');
});

test('C1 un participant qui a déjà reçu un SMS ne se retire pas et garde son numéro ; la phrase le dit ; l\'avertissement sur les réponses est montré', async ({ page }) => {
  await semer();
  await ecrireDocument('rdv_participants/p1', { rendezVousId: 'r1', personneId: null, nom: 'M. Durand', role: 'Client', telephone: '+33600000001', reponse: '1', etatReponse: 'comprise', creneauxOk: [1] });
  await ecrireDocument('rdv_messages/m1', { rendezVousId: 'r1', participantId: 'p1', tour: 1, sens: 'sortant', numero: '+33600000001', texte: 'Bonjour', caracteres: 7, typeMessage: 'confiance', etatEnvoi: 'envoye' });
  await ouvrirFiche(page);
  let saisie = await modifier(page, 'participants');
  const ligne1 = saisie.locator('[data-role="participant"]').nth(0);
  await expect(ligne1.getByLabel('Téléphone mobile')).toHaveJSProperty('readOnly', true);
  await expect(ligne1.getByLabel('Retirer ce participant')).toHaveCount(0);
  await expect(saisie.locator('[data-role="participant"]').nth(1).getByLabel('Retirer ce participant')).toHaveCount(1);
  await expect(saisie.locator('[data-role="deja-contactes"]')).toContainText('déjà reçu des SMS');
  await capture(page, 'C1-deja-contacte');
  await saisie.getByRole('button', { name: 'Annuler' }).click();
  saisie = await modifier(page, 'creneaux');
  await expect(saisie.locator('[data-role="reponses-a-zero"]')).toContainText('repartent à zéro');
});

test('C1 après le premier envoi : crayons pour l’objet et l’adresse seulement ; les créneaux passent par « Proposer d’autres créneaux »', async ({ page }) => {
  await semer({ envoiDemandeLe: '2031-01-01T09:00:00.000Z' });
  await ouvrirFiche(page);
  await expect(crayon(page, 'participants')).toHaveCount(0);
  await expect(crayon(page, 'creneaux')).toHaveCount(0);
  const saisie = await modifier(page, 'objet');
  await expect(saisie).toContainText('Proposer d’autres créneaux');
  await expect(saisie.locator('[data-role="ancien-texte"]')).toContainText('ancienne adresse');
  await capture(page, 'C1-apres-envoi');
  await saisie.getByLabel('Objet de la visite').fill('Nouvel objet');
  await enregistrer(page);
  await expect.poll(async () => (await lireDocument('rdv_rendezvous/r1'))?.objet).toBe('Nouvel objet');
  expect((await lireDocument('rdv_rendezvous/r1')).creneaux).toEqual(CRENEAUX);
  await page.locator('[data-action="autres-creneaux"]').click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Enregistrer la nouvelle série' })).toBeVisible();
});

test('C1 aucun crayon sur un rendez-vous archivé, annulé ou confirmé ; « Désarchiver » avec le mot', async ({ page }) => {
  await semer({ archive: true });
  await connecter(page, undefined, { route: 'rdv/liste/r1' });
  await expect(page.locator('[data-action="basculer-archive"]')).toHaveText('Désarchiver');
  await expect(page.locator('[data-action="modifier-champ"]')).toHaveCount(0);
  await capture(page, 'C1-archive');
  await semer({ annule: true });
  await expect(page.locator('[data-action="basculer-archive"]')).toHaveCount(0);
  await expect(page.locator('[data-action="modifier-champ"]')).toHaveCount(0);
  await semer({ etat: 'confirme', creneauChoisi: CRENEAUX[0] });
  await expect(page.locator('[data-action="basculer-archive"]')).toHaveText('Archiver');
  await expect(page.locator('[data-action="modifier-champ"]')).toHaveCount(0);
});

const sms = (id, extra = {}) => ecrireDocument(`rdv_messages/${id}`, { rendezVousId: 'r1', participantId: 'p1', tour: 1, sens: 'sortant', numero: '+33600000001', texte: 'Quel créneau ?', caracteres: 14, typeMessage: 'creneaux', etatEnvoi: 'abandonne', envoyeLe: '2031-01-01T09:00:00.000Z', ...extra });

test('C2 « Renvoyer le SMS » apparaît seulement pour un participant dont un SMS est abandonné ; un clic confirmé envoie l’identifiant du rendez-vous et du participant (jamais le texte ni le numéro)', async ({ page }) => {
  const demandes = await simulerServeur(page);
  await semer({ envoiDemandeLe: '2031-01-01T08:00:00.000Z' });
  await sms('m1');
  await sms('m2', { participantId: 'p2', numero: '+33600000002', etatEnvoi: 'envoye' });
  await ouvrirFiche(page);
  await expect(page.locator('tr[data-participant="p1"] [data-action="renvoyer-sms"]')).toHaveCount(1);
  await expect(page.locator('tr[data-participant="p2"] [data-action="renvoyer-sms"]')).toHaveCount(0);
  await capture(page, 'C2-bouton');
  await page.locator('tr[data-participant="p1"] [data-action="renvoyer-sms"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Renvoyer le SMS' }).click();
  await expect.poll(() => demandes.length).toBe(1);
  expect(demandes[0]).toEqual({ action: 'renvoyer', rendezVousId: 'r1', participantId: 'p1' });
});

test('C2 cas d’erreur : le serveur refuse, la phrase du serveur est montrée et le bouton reste disponible', { annotation: { type: 'erreurs-reseau-attendues', description: 'Le serveur simulé répond 400 : le navigateur le note dans sa console, ce n’est pas une erreur de l’appli.' } }, async ({ page }) => {
  await simulerServeur(page, { reponseEnvoi: () => ({ erreur: { status: 'FAILED_PRECONDITION', message: 'Cette personne a répondu STOP : aucun SMS ne lui est envoyé.' } }) });
  await semer({ envoiDemandeLe: '2031-01-01T08:00:00.000Z' });
  await sms('m1');
  await ouvrirFiche(page);
  const bouton = page.locator('tr[data-participant="p1"] [data-action="renvoyer-sms"]');
  await bouton.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Renvoyer le SMS' }).click();
  await expect(page.locator('.toast, [role="status"], [role="alert"]').filter({ hasText: 'STOP' }).first()).toBeVisible();
  await expect(bouton).toBeEnabled();
  await capture(page, 'C2-erreur');
});

test('C2 pas de bouton si le SMS est seulement en échec ou réservé (réessayé tout seul), s’il est déjà renvoyé, ou sur un rendez-vous annulé', async ({ page }) => {
  await simulerServeur(page);
  await semer({ envoiDemandeLe: '2031-01-01T08:00:00.000Z' });
  await sms('m1', { etatEnvoi: 'echec' });
  await sms('m2', { etatEnvoi: 'reserve' });
  await sms('m3', { renvoyeLe: '2031-01-02T09:00:00.000Z' });
  await ouvrirFiche(page);
  await expect(page.locator('[data-action="renvoyer-sms"]')).toHaveCount(0);
  await sms('m3');
  await expect(page.locator('tr[data-participant="p1"] [data-action="renvoyer-sms"]')).toHaveCount(1);
  await semer({ envoiDemandeLe: '2031-01-01T08:00:00.000Z', annule: true, archive: true });
  await expect(page.locator('[data-action="renvoyer-sms"]')).toHaveCount(0);
});

/** La liste des contacts ne vient du serveur que lorsqu'on appelle window.__liberer() (connexion lente). */
async function retenirLesContacts(page) {
  await page.route((u) => u.pathname.endsWith('/js/modules/crm/donnees.js'), async (route) => {
    const reponse = await route.fetch();
    const avant = await reponse.text();
    const apres = avant.replace(/\bonSnapshot,(?=[^;]*firebase-firestore)/, 'onSnapshot as lireEnDirect,');
    if (apres === avant) throw new Error('détournement impossible');
    await route.fulfill({ response: reponse, body: `${apres}\nfunction onSnapshot(ref, ...suite) {\n  if (ref.path !== 'crm_personnes') return lireEnDirect(ref, ...suite);\n  let arret = null; window.__liberer = () => { arret = lireEnDirect(ref, ...suite); };\n  suite.find((f) => typeof f === 'function')({ docs: [], metadata: { fromCache: true } }); // le « rien » du cache\n  return () => arret?.();\n}\n` });
  });
}
async function ajouterPersonneConnue(page) {
  await semer();
  await ecrireDocument('crm_personnes/pers1', { nom: 'Mme Connue', telephones: [{ valeur: '06 00 00 00 09', type: 'perso' }], archive: false });
  await retenirLesContacts(page);
  await connecter(page, undefined, { route: 'rdv/liste/r1' }); // sans passer par l'accueil, qui attend les contacts
  const saisie = await modifier(page, 'participants');
  await saisie.getByRole('button', { name: 'Ajouter une personne' }).click();
  const nouvelle = saisie.locator('[data-role="participant"]').nth(2);
  await nouvelle.getByLabel('Nom', { exact: true }).fill('Mme Connue');
  await nouvelle.getByLabel('Téléphone mobile').fill('06 00 00 00 09');
  await page.waitForFunction(() => window.__liberer);
  return { saisie, relacher: () => page.evaluate(() => window.__liberer()) };
}

test('C1 « Enregistrer » avant la fin du chargement des contacts attend les fiches (aucune fiche en double)', async ({ page }) => {
  const { relacher, saisie } = await ajouterPersonneConnue(page);
  await saisie.getByRole('button', { name: 'Enregistrer' }).click();
  await page.waitForTimeout(800);
  await expect(saisie.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  expect(await listerDocuments('rdv_participants')).toHaveLength(2);
  await relacher();
  await expect(saisieDe(page)).toHaveCount(0);
  await expect.poll(async () => (await listerDocuments('rdv_participants')).find((p) => p.nom === 'Mme Connue')?.personneId).toBe('pers1');
  expect(await listerDocuments('crm_personnes')).toHaveLength(1);
});

test('C1 saisie annulée pendant l’attente des contacts : rien n’est écrit', async ({ page }) => {
  const { relacher, saisie } = await ajouterPersonneConnue(page);
  await saisie.getByRole('button', { name: 'Enregistrer' }).click();
  await saisie.getByRole('button', { name: 'Annuler' }).click();
  await expect(saisieDe(page)).toHaveCount(0);
  await relacher();
  await page.waitForTimeout(1500);
  expect(await listerDocuments('rdv_participants')).toHaveLength(2);
  expect(await listerDocuments('crm_personnes')).toHaveLength(1);
});
