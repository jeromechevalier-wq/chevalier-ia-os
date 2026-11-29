// Devis 0.2.0, PR 3b-1 (28/11/2026) : Réglages > Devis 0.2.0 > « Familles d'articles » (familles de départ, + Famille, + Sous-famille, renommer, désactiver / réactiver)
// et la ligne d'aide du Catalogue vide sans famille. Même simulation que tests/e2e/devisbase-catalogue.spec.js (3a) : fausse fonction `devisBase` par page.route
// (protocole « callable », préparation CORS comprise), module allumé par le champ `modules` de reglages_maison/ecran, badge par le crochet `window.__accesBase`.
// La fausse fonction garde un petit état en mémoire (familles, articles, `modifieLe` qui avance à chaque écriture) et rend les VRAIS textes du serveur
// (erreursFamille et ERREUR_DERNIERE_FAMILLE de Devis 0.1.0, que le service réutilise ; messages des familles de départ et du conflit recopiés du service).
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase/ (jamais commitées), nommées avec le projet (ordinateur ou telephone).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, estTelephone, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { readFileSync } from 'node:fs';

// Les règles des familles de Devis 0.1.0 (js/modules/devis/familles.js, fichier pur sans import, celui que le service réutilise) : Playwright ne charge pas
// les modules du navigateur ; on lit le fichier et on l'évalue sans ses « export » pour simuler les VRAIS textes du serveur.
const SOURCE_FAMILLES = readFileSync(new URL('../../js/modules/devis/familles.js', import.meta.url), 'utf8').replace(/^export /gm, '');
// eslint-disable-next-line no-new-func
const { FAMILLES_PAR_DEFAUT, typeDeFamille, erreursFamille, ERREUR_DERNIERE_FAMILLE } = new Function(`${SOURCE_FAMILLES}\nreturn { FAMILLES_PAR_DEFAUT, typeDeFamille, erreursFamille, ERREUR_DERNIERE_FAMILLE };`)();
// PR 7a : le faux service parle en CODES de type, comme le vrai (types-base.js : versBase) ; les familles de départ de 0.1.0 donnent les anciens types.
const VERS_BASE = { fourniture: 'type01', main_oeuvre: 'type02', ouvrage: 'compose', sous_traitance: 'type03', materiel: 'type04', divers: 'type05', texte: 'texte' };

const DOSSIER = fileURLToPath(new URL('./captures/devisbase/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const erreurServeur = (status, code, message) => ({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: code, message } }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

// Textes du service (functions/src/base/devis-base.js) : ceux qui ne viennent pas de familles.js.
const MESSAGE_DEPART_NON_VIDE = 'Les familles de départ se posent seulement quand le catalogue n’a encore aucune famille.';
const MESSAGE_DEPART_DEJA = 'Les familles de départ sont déjà posées.';
const MESSAGE_CONFLIT = 'Cette famille a été modifiée entre-temps : recharge-la.';
/** Les seules actions que l'écran a le droit d'envoyer en 3b-1 (E14). */
const ACTIONS_APPELEES = ['lister_articles', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart'];
const verifierActions = (appels) => { for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action); };

/**
 * Faux service avec état. `depart` : familles de départ déjà posées. `forcer(corps)` : réponse imposée (refus, panne), sinon la règle normale.
 * Rend { appels, etat } ; `etat.familles` en forme du service (camelCase, parentId, type, cleDepart, actif, modifieLe).
 */
async function simulerServeur(page, { depart = false, articles = [], forcer = null } = {}) {
  const appels = [];
  let horloge = 0;
  const date = () => new Date(Date.UTC(2026, 10, 28, 10, 0, 0, horloge++)).toISOString();
  const etat = { familles: [], articles };
  const poser = () => {
    const premiers = FAMILLES_PAR_DEFAUT.filter((f) => !f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: null, type: VERS_BASE[typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)], cleDepart: f.id, actif: true, modifieLe: date() }));
    const sous = FAMILLES_PAR_DEFAUT.filter((f) => f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: `u-${f.parentId}`, type: null, cleDepart: f.id, actif: true, modifieLe: date() }));
    etat.familles = [...premiers, ...sous];
  };
  if (depart) poser();
  const triees = () => [...etat.familles].sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  const pourRegles = () => etat.familles.map((f) => ({ id: f.id, nom: f.nom, actif: f.actif, ...(f.parentId ? { parentId: f.parentId } : {}) }));
  const refus = (erreurs, code) => ok({ ok: false, ...(code ? { code } : {}), erreurs });
  const trouver = (id) => etat.familles.find((f) => f.id === id);
  await page.route('**/devisBase', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const special = forcer?.(c, etat);
    if (special) return route.fulfill(special);
    if (c.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles: triees() }));
    if (c.action === 'lister_articles') return route.fulfill(ok({ ok: true, articles: etat.articles, total: etat.articles.length }));
    if (c.action === 'poser_familles_depart') {
      if (etat.familles.length) return route.fulfill(refus({ general: MESSAGE_DEPART_NON_VIDE }));
      poser();
      return route.fulfill(ok({ ok: true, familles: triees() }));
    }
    if (c.action === 'creer_famille') {
      const e = erreursFamille(c.nom, pourRegles(), { parentId: c.parentId ?? '' });
      if (e) return route.fulfill(refus({ nom: e }));
      const f = { id: `n-${horloge}`, nom: c.nom.trim(), parentId: c.parentId ?? null, type: c.type ?? null, cleDepart: null, actif: true, modifieLe: date() };
      etat.familles.push(f);
      return route.fulfill(ok({ ok: true, famille: f }));
    }
    const f = trouver(c.id);
    if (!f) return route.fulfill(refus({ general: 'Cette famille est introuvable.' }, 'introuvable'));
    if (c.attendu !== f.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT }, 'conflit'));
    if (c.action === 'renommer_famille') {
      const e = erreursFamille(c.nom, pourRegles(), { sauf: f.id, parentId: f.parentId ?? '' });
      if (e) return route.fulfill(refus({ nom: e }));
      Object.assign(f, { nom: c.nom, modifieLe: date() });
      return route.fulfill(ok({ ok: true, famille: { ...f } }));
    }
    if (c.action === 'activer_famille') {
      if (c.actif === false && !f.parentId && f.actif && !etat.familles.some((x) => x.id !== f.id && !x.parentId && x.actif)) return route.fulfill(refus({ general: ERREUR_DERNIERE_FAMILLE }));
      Object.assign(f, { actif: c.actif, modifieLe: date() });
      return route.fulfill(ok({ ok: true, famille: { ...f } }));
    }
    return route.fulfill(erreurServeur(400, 'INVALID_ARGUMENT', 'Demande invalide.'));
  });
  return { appels, etat };
}
async function poserBadge(page, espace = 'espace-essai') {
  await page.addInitScript((e) => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: e } }; }, espace);
}
/** Maison où seul Devis 0.2.0 est allumé ; le titulaire arrive sur le Catalogue. */
async function ouvrirCatalogue(page) {
  await semerModules(['devisbase']);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
}
/** Réglages > Devis 0.2.0 > « Familles d'articles » (adresse directe de la section, comme le lien du Catalogue vide). */
async function ouvrirFamilles(page) {
  await page.evaluate(() => { location.hash = '#/reglages/devisbase/reglages-familles-devisbase'; });
  const section = page.locator('#reglages-familles-devisbase');
  await expect(section.locator('h2')).toHaveText('Familles d’articles');
  await expect(section.locator('[data-etat="chargement"]')).toHaveCount(0);
  return section;
}
const groupe = (section, cle) => section.locator(`[data-groupe="u-${cle}"]`);
const message = (section) => section.locator('[data-role="message-familles"]');

// ---------------------------------------------------------------- E11 : familles de départ

test('E11 catalogue sans famille : ligne d\'aide du Catalogue vers la section ; « Créer les familles de départ » pose 7 familles typées et leurs sous-familles ; le bouton disparaît', async ({ page }, info) => {
  const { appels } = await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const vide = page.locator('.page-devisbase [data-etat="vide"]');
  await expect(vide.locator('p').first()).toHaveText('Ton catalogue est vide pour l\'instant.');
  const aide = vide.locator('[data-role="aide-familles"]');
  await expect(aide).toContainText('Commence par ranger ton catalogue');
  await expect(page.locator('.page-devisbase [data-action="filtres"]')).toBeHidden();
  await capturer(page, info, 'E11-catalogue-sans-famille');
  await aide.getByRole('link', { name: 'Créer les familles de départ' }).click();
  await expect(page).toHaveURL(/#\/reglages\/devisbase\/reglages-familles-devisbase$/);
  const section = page.locator('#reglages-familles-devisbase');
  await expect(section.locator('[data-etat="vide"]')).toContainText('Ton catalogue n\'a encore aucune famille.');
  const bouton = section.locator('[data-action="poser-familles-depart"]');
  await expect(bouton).toHaveText('Créer les familles de départ');
  await expect(bouton).toHaveClass(/bouton-principal/);
  await expect(section.locator('[data-action="ouvrir-famille"]')).toBeVisible(); // « + Famille » aussi dans le cas vide
  await bouton.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E11-avant');
  const avant = appels.length;
  await bouton.click();
  await expect(page.locator('.toast').filter({ hasText: '7 familles et leurs sous-familles créées' })).toBeVisible();
  expect(appels.slice(avant).find((a) => a.action === 'poser_familles_depart')).toEqual({ action: 'poser_familles_depart' });
  await expect(section.locator('[data-action="poser-familles-depart"]')).toHaveCount(0);
  await expect(section.locator('.ligne-reglage[data-niveau="1"]')).toHaveCount(7);
  await expect(section.locator('.ligne-reglage[data-niveau="2"]')).toHaveCount(35);
  await expect(groupe(section, 'famille-1').locator('[data-role="type-famille"]')).toHaveText('type Fourniture');
  await expect(groupe(section, 'famille-6').locator('[data-role="type-famille"]')).toHaveText('type Texte');
  await expect(groupe(section, 'famille-1').locator('.ligne-reglage[data-niveau="2"]')).toHaveCount(9);
  await expect(groupe(section, 'famille-2').locator('.ligne-reglage[data-niveau="1"] input')).toHaveValue('Main d’œuvre');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await section.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E11-apres');
  verifierActions(appels);
});

test('E11 refus « déjà posées » (second appel simultané) : message au-dessus de la liste, qui reste après le rechargement', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, {
    forcer: (c, etat) => {
      if (c.action !== 'poser_familles_depart') return null;
      // L'autre appel est passé entre-temps : les familles existent, le service répond « déjà posées » (ou « seulement quand… »).
      etat.familles = [{ id: 'u-famille-1', nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'famille-1', actif: true, modifieLe: '2026-11-28T10:00:00.000Z' }];
      return ok({ ok: false, erreurs: { general: MESSAGE_DEPART_DEJA } });
    },
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  const lectures = () => appels.filter((a) => a.action === 'lister_familles').length;
  const avant = lectures();
  await section.locator('[data-action="poser-familles-depart"]').click();
  await expect(message(section)).toHaveText(MESSAGE_DEPART_DEJA);
  await expect.poll(lectures).toBeGreaterThan(avant);
  await expect(section.locator('.ligne-reglage[data-niveau="1"]')).toHaveCount(1); // la liste rechargée montre la famille posée par l'autre appel
  await expect(section.locator('[data-action="poser-familles-depart"]')).toHaveCount(0);
  await expect(message(section)).toHaveText(MESSAGE_DEPART_DEJA); // le message reste après le rechargement
  await expect(message(section)).toHaveAttribute('role', 'alert');
  await section.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E11-deja-posees');
  verifierActions(appels);
});

test('E11 panne pendant « Créer les familles de départ » : message de la table des erreurs, le bouton reste', ATTENDUES, async ({ page }) => {
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'poser_familles_depart' ? erreurServeur(400, 'FAILED_PRECONDITION', 'Le catalogue n\'est pas encore installé dans la base.') : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  await section.locator('[data-action="poser-familles-depart"]').click();
  await expect(message(section)).toHaveText('Le catalogue n\'est pas encore installé dans la base.');
  await expect(section.locator('[data-action="poser-familles-depart"]')).toBeEnabled();
  verifierActions(appels);
});

// ---------------------------------------------------------------- E12 : écrire les familles

test('E12 « + Famille » (nom et type) et « + Sous-famille » (parent, sans type) ; refus d\'un nom en double sous le groupe, saisie gardée', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { depart: true });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  // + Famille de premier niveau, avec un type.
  await section.locator('[data-action="ouvrir-famille"]').click();
  const formHaut = section.locator('[data-formulaire="__haut__"]');
  await expect(formHaut.locator('[data-action="enregistrer-famille"]')).toBeDisabled();
  await formHaut.locator('[data-champ="nouvelle-famille"]').fill('Location');
  await expect(formHaut.locator('[data-action="enregistrer-famille"]')).toHaveClass(/bouton-principal/);
  await formHaut.locator('[data-champ="type-famille"]').selectOption('type04');
  await formHaut.locator('[data-action="enregistrer-famille"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Famille « Location » ajoutée' })).toBeVisible();
  expect(appels.find((a) => a.action === 'creer_famille')).toEqual({ action: 'creer_famille', nom: 'Location', type: 'type04' });
  await expect.poll(() => section.locator('.ligne-reglage[data-niveau="1"] input').evaluateAll((els) => els.map((e) => e.value))).toContain('Location');
  await expect(section.locator('[data-formulaire="__haut__"]')).toHaveCount(0); // le formulaire se referme après l'ajout
  // + Sous-famille sous Fournitures (Entrée enregistre) : parentId, jamais de type.
  const fournitures = groupe(section, 'famille-1');
  await fournitures.locator('[data-action="ouvrir-sous-famille"]').click();
  await fournitures.locator('[data-champ="nouvelle-sous-famille"]').fill('Domotique');
  await fournitures.locator('[data-champ="nouvelle-sous-famille"]').press('Enter');
  await expect(page.locator('.toast').filter({ hasText: 'Sous-famille « Domotique » ajoutée' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'creer_famille')[1]).toEqual({ action: 'creer_famille', nom: 'Domotique', parentId: 'u-famille-1' });
  await expect(fournitures.locator('.ligne-reglage[data-niveau="2"]')).toHaveCount(10);
  await fournitures.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E12-section');
  // Refus : « Peinture » existe déjà sous Fournitures → le texte du serveur sous le groupe, la saisie reste.
  await fournitures.locator('[data-action="ouvrir-sous-famille"]').click();
  await fournitures.locator('[data-champ="nouvelle-sous-famille"]').fill('peinture');
  await fournitures.locator('[data-action="enregistrer-sous-famille"]').click();
  const erreur = fournitures.locator('[data-erreur="famille-u-famille-1"]');
  await expect(erreur).toHaveText('La famille « Peinture » existe déjà à cet endroit. Choisis un autre nom.');
  await expect(fournitures.locator('[data-champ="nouvelle-sous-famille"]')).toHaveValue('peinture');
  await capturer(page, info, 'E12-refus-nom');
  verifierActions(appels);
});

test('E12 renommer (Entrée puis sortie du champ = UN appel, avec attendu) ; désactiver juste après part avec le nouvel attendu ; « Annuler » 8 s réactive avec l\'attendu rendu par la désactivation', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { depart: true });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  const fournitures = groupe(section, 'famille-1');
  const ligne = fournitures.locator('.ligne-reglage[data-famille="u-famille-1-8"]'); // Électricité
  const attendu0 = etat.familles.find((f) => f.id === 'u-famille-1-8').modifieLe;
  const champ = ligne.locator('input');
  await champ.fill('Électricité générale');
  await champ.press('Enter');
  await expect(page.locator('.toast').filter({ hasText: 'Sous-famille renommée' })).toBeVisible();
  await section.locator('h2').click(); // sortie du champ après l'Entrée
  await page.waitForTimeout(500);
  const renommages = appels.filter((a) => a.action === 'renommer_famille');
  expect(renommages).toEqual([{ action: 'renommer_famille', id: 'u-famille-1-8', nom: 'Électricité générale', attendu: attendu0 }]);
  const attendu1 = etat.familles.find((f) => f.id === 'u-famille-1-8').modifieLe;
  expect(attendu1).not.toBe(attendu0);
  // Désactiver tout de suite : confirmation, puis « … désactivée · Annuler ».
  await fournitures.locator('.ligne-reglage[data-famille="u-famille-1-8"] [data-action="desactiver-famille"]').click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('« Électricité générale » ne sera plus proposée pour de nouveaux articles. Ses articles restent dans ton catalogue. Tu pourras la réactiver quand tu veux.');
  await dlg.getByRole('button', { name: 'Désactiver' }).click();
  const toastAnnuler = page.locator('.toast').filter({ hasText: '« Électricité générale » désactivée' });
  await expect(toastAnnuler).toBeVisible();
  const desact = appels.filter((a) => a.action === 'activer_famille');
  expect(desact).toEqual([{ action: 'activer_famille', id: 'u-famille-1-8', actif: false, attendu: attendu1 }]);
  await expect(fournitures.locator('.ligne-reglage[data-famille="u-famille-1-8"]')).toHaveClass(/archivee/);
  const attendu2 = etat.familles.find((f) => f.id === 'u-famille-1-8').modifieLe;
  await toastAnnuler.locator('[data-action="toast-action"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Remis en place' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'activer_famille')[1]).toEqual({ action: 'activer_famille', id: 'u-famille-1-8', actif: true, attendu: attendu2 });
  await expect(fournitures.locator('.ligne-reglage[data-famille="u-famille-1-8"]')).not.toHaveClass(/archivee/);
  // Réactiver depuis la ligne (sans confirmation) une famille désactivée.
  await fournitures.locator('.ligne-reglage[data-famille="u-famille-1-9"] [data-action="desactiver-famille"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Désactiver' }).click();
  await expect(fournitures.locator('.ligne-reglage[data-famille="u-famille-1-9"] [data-action="reactiver-famille"]')).toBeVisible();
  await fournitures.locator('.ligne-reglage[data-famille="u-famille-1-9"] [data-action="reactiver-famille"]').click();
  await expect(page.locator('.toast').filter({ hasText: '« Quincaillerie et visserie » réactivée' })).toBeVisible();
  // Une famille de premier niveau désactivée ne propose plus « + Sous-famille ».
  await groupe(section, 'famille-7').locator('.ligne-reglage[data-niveau="1"] [data-action="desactiver-famille"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Désactiver' }).click();
  await expect(groupe(section, 'famille-7').locator('[data-action="ouvrir-sous-famille"]')).toHaveCount(0);
  verifierActions(appels);
});

test('E12 refus « général » : dernière famille de premier niveau active, puis « modifiée entre-temps » (message sous le groupe, liste relue, Entrée renvoie avec le nouvel attendu)', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { depart: true });
  for (const f of etat.familles) if (!f.parentId && f.id !== 'u-famille-1') f.actif = false; // seule Fournitures reste active
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  const fournitures = groupe(section, 'famille-1');
  await fournitures.locator('.ligne-reglage[data-niveau="1"] [data-action="desactiver-famille"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Désactiver' }).click();
  await expect(fournitures.locator('[data-erreur="famille-u-famille-1"]')).toHaveText('Il en faut au moins une.');
  await expect(page.locator('.toast-erreur').filter({ hasText: 'La famille n’a pas pu être désactivée.' })).toBeVisible();
  await expect(fournitures.locator('.ligne-reglage[data-niveau="1"]')).not.toHaveClass(/archivee/);
  await fournitures.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E12-refus-derniere');
  // Conflit : une autre personne a modifié la sous-famille entre-temps → message du serveur sous le groupe, la saisie reste, la liste est relue.
  const peinture = etat.familles.find((x) => x.id === 'u-famille-1-5');
  peinture.modifieLe = '2026-11-28T11:00:00.000Z';
  const lectures = () => appels.filter((a) => a.action === 'lister_familles').length;
  const avant = lectures();
  const champ = fournitures.locator('.ligne-reglage[data-famille="u-famille-1-5"] input');
  await champ.fill('Peintures et vernis');
  await champ.press('Enter');
  await expect(fournitures.locator('[data-erreur="famille-u-famille-1"]')).toHaveText(MESSAGE_CONFLIT);
  await expect.poll(lectures).toBeGreaterThan(avant);
  await expect(champ).toHaveValue('Peintures et vernis');
  // Correction après relecture Fable : Entrée sur le même nom renvoie l'appel, avec le modifieLe relu.
  const renommages = () => appels.filter((a) => a.action === 'renommer_famille');
  const nb = renommages().length;
  await champ.press('Enter');
  await expect.poll(() => renommages().length).toBe(nb + 1);
  expect(renommages().at(-1).attendu).toBe('2026-11-28T11:00:00.000Z');
  await expect(page.locator('.toast').filter({ hasText: 'Sous-famille renommée' })).toBeVisible();
  verifierActions(appels);
});

test('E12 après une écriture, le chemin de famille de la liste des articles est à jour', async ({ page }) => {
  const articles = [{ id: 'a1', libelle: 'Prise double', unite: 'u', prixAchat: '100.00', code: '', tauxTva: '20.00', type: 'type01', prixVenteForce: null, marge: '20.00',
    reference: '', marque: '', familleId: 'u-famille-1-8', urlSource: null, actif: true, creeLe: '2026-11-01T09:00:00Z', modifieLe: '2026-11-01T09:00:00Z', prixVente: 120, margeAppliquee: 20 }];
  const { appels } = await simulerServeur(page, { depart: true, articles });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('tr[data-id="a1"] [data-colonne="famille"]')).toContainText('Fournitures › Électricité');
  await expect(page.locator('tr[data-id="a1"] [data-colonne="prixVente"]')).toHaveText(/120,00\s€/);
  const section = await ouvrirFamilles(page);
  const champ = groupe(section, 'famille-1').locator('.ligne-reglage[data-famille="u-famille-1-8"] input');
  await champ.fill('Électricité générale');
  await champ.press('Enter');
  await expect(page.locator('.toast').filter({ hasText: 'Sous-famille renommée' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/devisbase/catalogue'; });
  await expect(page.locator('tr[data-id="a1"] [data-colonne="famille"]')).toContainText('Fournitures › Électricité générale');
  verifierActions(appels);
});

test('E12 panne pendant un renommage : message de la table des erreurs sous le groupe, la saisie reste', ATTENDUES, async ({ page }) => {
  const { appels } = await simulerServeur(page, { depart: true, forcer: (c) => (c.action === 'renommer_famille' ? erreurServeur(503, 'UNAVAILABLE', 'x') : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  const champ = groupe(section, 'famille-2').locator('.ligne-reglage[data-niveau="1"] input');
  await champ.fill('Main d’œuvre du chantier');
  await champ.press('Enter');
  await expect(groupe(section, 'famille-2').locator('[data-erreur="famille-u-famille-2"]')).toHaveText('La base a un souci, réessaie dans un instant.');
  await expect(champ).toHaveValue('Main d’œuvre du chantier');
  // Correction après relecture Fable : un second Entrée sur le même nom réessaie (second appel), la sortie du champ n'en ajoute pas.
  const renommages = () => appels.filter((a) => a.action === 'renommer_famille').length;
  expect(renommages()).toBe(1);
  await champ.press('Enter');
  await expect.poll(renommages).toBe(2);
  await champ.blur();
  await page.waitForTimeout(300);
  expect(renommages()).toBe(2);
  verifierActions(appels);
});

// ---------------------------------------------------------------- E15 : téléphone

test('E15 téléphone : section lisible sans défilement de côté, boutons de 44 px, le tiroir du menu se referme', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'format téléphone seulement');
  await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const section = await ouvrirFamilles(page);
  const bouton = section.locator('[data-action="poser-familles-depart"]');
  expect((await bouton.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await bouton.click();
  await expect(section.locator('.ligne-reglage[data-niveau="1"]')).toHaveCount(7);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  const desactiver = groupe(section, 'famille-1').locator('.ligne-reglage[data-niveau="1"] [data-action="desactiver-famille"]');
  expect((await desactiver.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await groupe(section, 'famille-1').locator('[data-action="ouvrir-sous-famille"]').click();
  const form = groupe(section, 'famille-1').locator('[data-formulaire="u-famille-1"]');
  const champ = await form.locator('input').boundingBox();
  const enregistrer = await form.locator('[data-action="enregistrer-sous-famille"]').boundingBox();
  expect(enregistrer.height).toBeGreaterThanOrEqual(44);
  expect(enregistrer.y).toBeGreaterThanOrEqual(champ.y + champ.height - 1); // champs les uns sous les autres
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E15-telephone');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(0);
});
