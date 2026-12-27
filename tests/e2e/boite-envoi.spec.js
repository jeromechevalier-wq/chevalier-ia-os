// Réglages > Mon espace : le bloc « Boîte d'envoi des e-mails » (gabarit « fenêtre e-mail », E4), sur un FAUX serveur des actions `courriel_*` (crochet de test `window.__accesBase`).
// Aucune vraie base, aucun e-mail, aucune connexion ; adresses et mot de passe inventés. Captures seulement si CAPTURES_BOITE_ENVOI donne un dossier (jamais commitées).
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, ecrireDocument, JEROME, CHARLES } from './outils.js';

const DOSSIER = process.env.CAPTURES_BOITE_ENVOI || '';
const capturer = async (page, nom) => { if (!DOSSIER) return; await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const BOITE = 'achats@exemple.test';
const MOT_DE_PASSE = 'faux-mot-de-passe-INVENTE';
test.use({ viewport: { width: 1440, height: 900 } });

/** `options` : { etat: { branche, de, branche_le }, refus: { '<action>': { statut, code, message } }, essai: 'parti' | 'plafond' | 'echec' | 'incertain', sansService }. */
async function poserFauxBoite(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
  await page.addInitScript(({ o }) => {
    window.__faux = o;
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = async (adresse, init = {}) => {
      const u = new URL(adresse);
      const corps = init.body ? JSON.parse(init.body) : undefined;
      const nom = /^\/action\/(courriel_[a-z_]+)$/.exec(u.pathname)?.[1];
      if (!nom || o.sansService) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
      window.__appels.push({ action: nom, corps });
      const r = o.refus?.[nom];
      if (r) return rep({ code: r.code, message: r.message }, r.statut);
      if (nom === 'courriel_etat' && o.sansEtat) throw new TypeError('réseau coupé');
      if (nom === 'courriel_etat') return rep({ ok: true, branche: o.etat.branche, de: o.etat.de, restant_aujourd_hui: o.etat.branche ? 50 : null, ...(corps?.reglage === true ? { branche_le: o.etat.branche_le, type: o.etat.type, numero: o.etat.numero } : {}) });
      if (nom === 'courriel_regler') { if (o.perdue !== 'avant') o.etat = { branche: true, de: corps.adresse, branche_le: '2026-12-27T10:15:00.000Z', type: corps.type, numero: corps.numero }; if (o.perdue) { if (o.etatIllisible) o.sansEtat = true; throw new TypeError('réponse perdue'); } return rep({ ok: true, ...o.etat, essai: o.essai }); }
      if (nom === 'courriel_debrancher') { o.etat = { branche: false, de: null, branche_le: null }; return rep({ ok: true, ...o.etat }); }
      return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { o: { etat: { branche: false, de: null, branche_le: null }, refus: {}, essai: 'parti', sansService: false, ...options } });
}
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.action === a).map((x) => x.corps), action);

async function ouvrir(page, options = {}, compte = JEROME) {
  await poserFauxBoite(page, options);
  await connecter(page, compte, { route: 'reglages', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('#reglages-theme')).toBeVisible();
  await attendreCalme(page);
  const bloc = page.locator('[data-role="boite-envoi"]');
  return { bloc, etat: bloc.locator('[data-role="etat-boite"]'), type: bloc.getByLabel('Type de boîte'), numero: bloc.locator('[data-cle="numero-serveur"]'), adresse: bloc.locator('[data-cle="adresse-boite"]'),
    motDePasse: bloc.locator('[data-cle="mot-de-passe-boite"]'), tester: bloc.getByRole('button', { name: 'Tester et enregistrer' }), debrancher: bloc.getByRole('button', { name: 'Débrancher' }) };
}
const cadrer = async (b) => { await b.bloc.evaluate((el) => el.scrollIntoView({ block: 'center' })); };

test('E4-1 pas branchée : le bloc dit « Pas encore branchée. », propose les trois types de boîte, le numéro du serveur seulement pour E-mail Pro et Exchange, un mot de passe masqué et vide', async ({ page }) => {
  const b = await ouvrir(page);
  await expect(b.bloc).toBeVisible();
  await expect(b.bloc.getByRole('button', { name: 'Boîte d’envoi des e-mails' })).toBeVisible();
  await expect(b.etat).toHaveText('Pas encore branchée.');
  await expect(b.bloc.locator('[data-role="bloc-resume"]')).toContainText('pas encore branchée');
  await expect(b.type.locator('option')).toHaveText(['OVH : MX Plan ou Zimbra', 'OVH : E-mail Pro', 'OVH : Exchange']);
  await expect(b.numero).toBeHidden();
  await b.type.selectOption({ label: 'OVH : E-mail Pro' });
  await expect(b.numero).toBeVisible();
  await b.type.selectOption({ label: 'OVH : Exchange' });
  await expect(b.numero).toBeVisible();
  await b.type.selectOption({ label: 'OVH : MX Plan ou Zimbra' });
  await expect(b.numero).toBeHidden();
  await expect(b.motDePasse).toHaveAttribute('type', 'password');
  await expect(b.motDePasse).toHaveAttribute('autocomplete', 'new-password');
  await expect(b.motDePasse).toHaveValue('');
  await expect(b.debrancher).toBeHidden();
  await expect(b.bloc.locator('.bouton-principal')).toHaveCount(1);   // un seul bouton jaune dans le bloc
  await expect(b.bloc.locator('input[type="text"]:visible, input[type="url"]:visible')).toHaveCount(0);   // aucun champ libre pour un serveur
  expect(await appels(page, 'courriel_etat')).toEqual([{ reglage: true }]);
  // Placé après les cartes de l'espace, avant « Mon accueil ».
  await expect(page.locator('#reglages-theme ~ [data-role="boite-envoi-zone"] ~ #reglages-accueil')).toHaveCount(1);
  await cadrer(b);
  await capturer(page, 'E4-1-pas-branchee');
  // Rien d'écrit : aucun appel ne part.
  await b.tester.click();
  await expect(b.bloc.locator('[data-erreur="adresse-boite"]')).toHaveText('Écris l’adresse e-mail complète de la boîte.');
  await expect(b.bloc.locator('[data-erreur="mot-de-passe-boite"]')).toHaveText('Écris le mot de passe de la boîte.');
  expect(await appels(page, 'courriel_regler')).toEqual([]);
});

test('E4-2 « Tester et enregistrer » : la demande porte le type, l’adresse et le mot de passe (aucun serveur) ; la boîte devient « Branchée : …, depuis le … » ; le mot de passe est vidé et n’est écrit nulle part', async ({ page }) => {
  const b = await ouvrir(page);
  await b.adresse.fill(BOITE);
  await b.motDePasse.fill(MOT_DE_PASSE);
  await cadrer(b);
  await capturer(page, 'E4-2-formulaire-rempli');
  await b.tester.click();
  await expect(b.etat).toHaveText(`Branchée : ${BOITE}, depuis le 27/12/2026`);
  await expect(b.etat).toHaveAttribute('data-etat', 'branchee');
  await expect(b.bloc.locator('[data-role="bloc-resume"]')).toContainText('branchée');
  expect(await appels(page, 'courriel_regler')).toEqual([{ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE }]);
  await expect(b.motDePasse).toHaveValue('');
  await expect(page.locator('.toast').filter({ hasText: `Boîte branchée. Un e-mail d’essai vient de partir à ${BOITE}.` })).toBeVisible();
  await expect(b.debrancher).toBeVisible();
  await expect(b.bloc.locator('[data-role="essai-boite"]')).toBeHidden();
  // Le mot de passe n'est nulle part dans la page (texte, valeurs des champs, attributs) ni dans la mémoire du navigateur.
  const traces = await page.evaluate(() => [document.documentElement.outerHTML, [...document.querySelectorAll('input, textarea')].map((c) => c.value).join('\n'), JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join('\n'));
  expect(traces).not.toContain(MOT_DE_PASSE);
  await cadrer(b);
  await capturer(page, 'E4-3-branchee');
});

test('E4-3 E-mail Pro : le numéro du serveur part avec la demande ; sans numéro, rien ne part', async ({ page }) => {
  const b = await ouvrir(page);
  await b.type.selectOption({ label: 'OVH : E-mail Pro' });
  await b.adresse.fill(BOITE);
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(b.bloc.locator('[data-erreur="numero-serveur"]')).toHaveText('Écris le numéro du serveur (un nombre).');
  expect(await appels(page, 'courriel_regler')).toEqual([]);
  await b.numero.fill('3');
  await b.tester.click();
  await expect(b.etat).toContainText(`Branchée : ${BOITE}`);
  expect(await appels(page, 'courriel_regler')).toEqual([{ type: 'ovh_pro', numero: '3', adresse: BOITE, mot_de_passe: MOT_DE_PASSE }]);
});

test('E4-4 déjà branchée : l’état est écrit, le mot de passe n’est pas pré-rempli ; « Débrancher » demande confirmation puis la boîte redevient « Pas encore branchée. »', async ({ page }) => {
  const b = await ouvrir(page, { etat: { branche: true, de: BOITE, branche_le: '2026-12-20T08:00:00.000Z' } });
  await expect(b.etat).toHaveText(`Branchée : ${BOITE}, depuis le 20/12/2026`);
  await expect(b.motDePasse).toHaveValue('');
  await expect(b.adresse).toHaveValue('');
  await b.debrancher.click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Débrancher la boîte d’envoi ?');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  expect(await appels(page, 'courriel_debrancher')).toEqual([]);
  await expect(b.etat).toContainText('Branchée');
  await b.debrancher.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Débrancher' }).click();
  await expect(b.etat).toHaveText('Pas encore branchée.');
  await expect(b.debrancher).toBeHidden();
  expect(await appels(page, 'courriel_debrancher')).toEqual([{}]);
  await expect(page.locator('.toast').filter({ hasText: 'Boîte débranchée.' })).toBeVisible();
});

test('E4-5 refus : OVH refuse le mot de passe → la phrase sous le champ, rien n’est branché, le champ est vidé ; droit manquant → « Pas possible pour l’instant. »', async ({ page }) => {
  const b = await ouvrir(page, { refus: { courriel_regler: { statut: 409, code: 'boite_refusee', message: 'OVH refuse cette adresse ou ce mot de passe. Rien n’a été enregistré.' } } });
  await b.adresse.fill(BOITE);
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(b.bloc.locator('[data-erreur="mot-de-passe-boite"]')).toHaveText('OVH refuse cette adresse ou ce mot de passe. Rien n’a été enregistré.');
  await expect(b.etat).toHaveText('Pas encore branchée.');
  await expect(b.motDePasse).toHaveValue('');
  await expect(b.adresse).toHaveValue(BOITE);   // l'adresse reste : seule la faute est à corriger
  await cadrer(b);
  await capturer(page, 'E4-4-refus');
  await page.evaluate(() => { window.__faux.refus.courriel_regler = { statut: 409, code: 'pas_possible', message: 'Pas possible pour l’instant.' }; });
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(page.locator('.toast-erreur').filter({ hasText: 'Pas possible pour l’instant.' })).toBeVisible();
  await expect(b.bloc.locator('[data-erreur="mot-de-passe-boite"]')).toBeHidden();
  await expect(b.etat).toHaveText('Pas encore branchée.');
  await expect(b.motDePasse).toHaveValue('');
  // Base sans la migration 231 : l'écran dit que ce n'est pas installé.
  await page.evaluate(() => { window.__faux.refus.courriel_regler = { statut: 409, code: 'pas_installe', message: '' }; });
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(page.locator('.toast-erreur').filter({ hasText: 'L’envoi d’e-mails n’est pas encore installé dans cet espace. Rien n’a été enregistré.' })).toBeVisible();
  await expect(b.etat).toHaveText('Pas encore branchée.');
});

test('E4-6 la boîte est branchée mais l’e-mail d’essai n’est pas parti : une phrase orange le dit, la boîte reste branchée', async ({ page }) => {
  const b = await ouvrir(page, { essai: 'plafond' });
  await b.adresse.fill(BOITE);
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(b.etat).toContainText(`Branchée : ${BOITE}`);
  await expect(b.bloc.locator('[data-role="essai-boite"]')).toHaveText('La boîte est branchée. L’e-mail d’essai n’est pas parti : le maximum d’e-mails du jour est atteint.');
});

test('E4-7 compte non titulaire : le bloc est absent, et rien n’est demandé au serveur ; espace sans ce service : le bloc reste caché', async ({ page }) => {
  await ouvrir(page, {}, CHARLES);
  await expect(page.locator('[data-role="boite-envoi-zone"]')).toHaveCount(0);
  await expect(page.locator('[data-role="boite-envoi"]')).toHaveCount(0);
  await expect(page.getByText('Boîte d’envoi des e-mails')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels)).toEqual([]);
});

test('E4-8 espace sans ce service (porte plus ancienne) : le bloc reste caché pour le titulaire', async ({ page }) => {
  const b = await ouvrir(page, { sansService: true });
  await expect(page.locator('[data-role="boite-envoi-zone"]')).toHaveCount(1);
  await expect(b.bloc).toBeHidden();
});

test('E4-9 déjà branchée : « Type de boîte » et le numéro du serveur réaffichent le choix enregistré, à l’ouverture comme après « Tester et enregistrer »', async ({ page }) => {
  const b = await ouvrir(page, { etat: { branche: true, de: BOITE, branche_le: '2026-12-20T08:00:00.000Z', type: 'ovh_exchange', numero: '5' } });
  await expect(b.type).toHaveValue('ovh_exchange');
  await expect(b.numero).toBeVisible();
  await expect(b.numero).toHaveValue('5');
  await b.type.selectOption('ovh_pro');
  await b.numero.fill('3');
  await b.adresse.fill(BOITE);
  await b.motDePasse.fill(MOT_DE_PASSE);
  await b.tester.click();
  await expect(b.motDePasse).toHaveValue('');
  await expect(b.type).toHaveValue('ovh_pro');
  await expect(b.numero).toHaveValue('3');
  await cadrer(b);
  await capturer(page, 'E4-9-type-reaffiche');
});

test('E4-10 la réponse se perd pendant « Tester et enregistrer » : jamais « Rien n’a été enregistré », l’état est relu', async ({ page }) => {
  const b = await ouvrir(page, { perdue: 'apres' });
  const envoyer = async () => { await b.adresse.fill(BOITE); await b.motDePasse.fill(MOT_DE_PASSE); await b.tester.click(); };
  const message = page.locator('.toast-erreur').filter({ hasText: 'La réponse du serveur ne nous est pas arrivée : on ne sait pas si la boîte a été enregistrée.' });
  // Le serveur a enregistré : l'état relu le montre.
  await envoyer();
  await expect(message).toContainText('L’état vient d’être relu');
  await expect(b.etat).toContainText(`Branchée : ${BOITE}`);
  await expect(b.motDePasse).toHaveValue('');
  await expect(page.locator('.toast').filter({ hasText: 'Rien n’a été enregistré' })).toHaveCount(0);
  expect(await appels(page, 'courriel_regler')).toHaveLength(1);
  expect(await appels(page, 'courriel_etat')).toHaveLength(2);
  // Panne du serveur (500) et état illisible ensuite : le message le dit, sans rien affirmer.
  await message.getByRole('button', { name: 'Fermer' }).click();
  await page.evaluate(() => { window.__faux.refus.courriel_regler = { statut: 500, code: 'erreur_interne', message: '' }; window.__faux.sansEtat = true; });
  await envoyer();
  await expect(message).toContainText('L’état n’a pas pu être relu');
  await expect(page.locator('.toast').filter({ hasText: 'Rien n’a été enregistré' })).toHaveCount(0);
  await expect(b.motDePasse).toHaveValue('');
});
