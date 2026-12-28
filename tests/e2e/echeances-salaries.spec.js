// Module Échéances (E2) : « Salariés » et la fiche d'un salarié, sur le faux réseau, un test par critère (E2-1 à E2-9). Données inventées.
// Captures dans CAPTURES_ECHEANCES, sinon tests/e2e/captures/echeances/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxEcheances, appels, uid, CATALOGUE, CIBLES, FICHES, echeance } from './_faux-echeances.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = process.env.CAPTURES_ECHEANCES || fileURLToPath(new URL('./captures/echeances/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled', fullPage: true }); };
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
test.use({ viewport: { width: 1280, height: 800 } });

const A = uid(201);
const B = uid(204);
const C = uid(205);
const doc = (n, nom, x = {}) => ({ id: uid(150 + n), nom, sorte: 'salarie', rappel_jours: 60, duree_mois: null, actif: true, fourni: true, attendu_pour_tous: true, nb_usages: 0, ...x });
const catalogue = () => [...CATALOGUE(),
  { id: uid(11), nom: 'Arrivée', active: true, fournie: true, sans_note: false, documents: [doc(1, 'Contrat de travail'), doc(2, 'Carte professionnelle'), doc(3, 'Titre de séjour')] },
  { id: uid(12), nom: 'Santé', active: true, fournie: true, sans_note: true, documents: [doc(4, 'Visite de suivi')] },
  { id: uid(13), nom: 'Autorisations', active: true, fournie: true, sans_note: false, documents: [doc(5, 'Conduite d’engin', { attendu_pour_tous: false }), doc(6, 'Autorisation de conduite')] },
];
const SALARIES = () => [{ id: A, nom: 'Salarié A' }, { id: B, nom: 'Salarié B' }, { id: C, nom: 'Salarié C' }];
const fiches = () => [...FICHES(),
  echeance(11, 'Contrat de travail', { cible: B, sans_fin: true, jours: null }),
  echeance(12, 'Conduite d’engin', { cible: B, jours: 40, rappel_jours: 90 }),
  echeance(13, 'Visite de suivi', { cible: B, jours: 300, fichiers: [{ id: uid(551), nom: 'attestation.pdf', ajoute_le: '2026-12-01', retire: false }] }),
  ...['Contrat de travail', 'Carte professionnelle', 'Titre de séjour', 'Visite de suivi', 'Autorisation de conduite'].map((nom, i) => echeance(20 + i, nom, { cible: C, jours: 300 })),
];
const options = (x = {}) => ({ catalogue: catalogue(), fiches: fiches(), cibles: { ...CIBLES(), salarie: SALARIES() }, dossiers: { [B]: { poste: 'Cariste', dossier: 'C:\\Dossiers\\Personnel\\Salarie-B' }, [A]: { poste: 'Maçon', dossier: '' } }, ...x });

const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
/** Le faux répertoire (fonction appelable `crmsqlBase`). `doublon` : le premier essai d'un nom est refusé. */
async function fauxRepertoire(page, { doublon = false } = {}) {
  const recus = [];
  await page.route('**/crmsqlBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    recus.push(c);
    const ok = (result) => route.fulfill({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result }) });
    if (c.action === 'choix_avec_qui') return ok({ fournisseurs: [], organisations: [], personnes: [], etiquettes: [{ id: uid(900), nom: 'Salarié', code: 'salarie' }] });
    if (doublon && !c.confirmer_doublon) {
      return route.fulfill({ status: 409, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: 'ALREADY_EXISTS', message: 'Une fiche porte déjà ce nom : c\'est peut-être la même.', details: { code: 'doublon_nom' } } }) });
    }
    const id = uid(999);
    await page.evaluate((s) => window.__faux.cibles.salarie.push(s), { id, nom: c.nom });
    return ok({ id });
  });
  return recus;
}

async function ouvrir(page, route = 'echeances/salaries', opts = options(), repertoire = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['echeances'] } });
  await poserFauxPreferences(page);
  await poserFauxEcheances(page, opts);
  const recus = await fauxRepertoire(page, repertoire);
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  return recus;
}
const aller = async (page, route) => { await page.evaluate((r) => { location.hash = `#/${r}`; }, route); await attendreCalme(page); };
const lignes = (page) => page.locator('.tableau-salaries tbody tr');
const fenetre = (page) => page.getByRole('dialog').last();
const ligneDoc = (page, nom) => page.locator('.tableau-famille-salarie tbody tr', { hasText: nom });

test('E2-1 la liste « Salariés » : menu, colonnes, tri « ce qui manque », « 9 sur 12 », vues et adresse (clair et sombre)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.getByRole('link', { name: 'Salariés' }).first()).toBeVisible();
  await expect(lignes(page)).toHaveCount(3);
  await expect(lignes(page).first()).toContainText('Salarié A');
  await expect(lignes(page).first().locator('[data-colonne="ajour"]')).toHaveText('0 sur 5');
  await expect(lignes(page).nth(1).locator('[data-colonne="ajour"]')).toHaveText('2 sur 5');
  await expect(lignes(page).nth(1).locator('[data-colonne="renouveler"]')).toContainText('Conduite d’engin · ');
  await expect(lignes(page).nth(2).locator('[data-colonne="manque"]')).toHaveText('Rien');
  const pastille = lignes(page).first().locator('.ech-manque').first();
  await theme(page, 'clair');
  await expect(pastille).toHaveCSS('color', 'rgb(179, 38, 30)');
  await capturer(page, 'E2-1-salaries-clair');
  await theme(page, 'sombre');
  await expect(pastille).toHaveCSS('color', 'rgb(255, 143, 134)');
  await expect(lignes(page).nth(2).locator('[data-colonne="manque"] .ech-rien')).not.toHaveCSS('color', 'rgb(255, 143, 134)');
  await capturer(page, 'E2-1-salaries-sombre');
  await page.getByPlaceholder('Rechercher un salarié').fill('cariste');
  await expect(lignes(page)).toHaveCount(1);
  await expect(page).toHaveURL(/q=cariste/);
  await aller(page, 'echeances/salaries/renouveler');
  await expect(lignes(page)).toHaveCount(1);
});

test('une vue enregistrée des salariés ne range ni la recherche, ni le filtre « Salarié », ni « Poste »', async ({ page }) => {
  await ouvrir(page);
  await aller(page, 'echeances/salaries?salarie=Nomprive&poste=Posteprive&q=Motprive');
  await expect(page).toHaveURL(/salarie=Nomprive/);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Ma vue');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const ecrits = () => page.evaluate(() => window.__appelsPreferences.filter((a) => a.fonction === 'enregistrer_preference_personne').map((a) => a.corps.p_contenu));
  await expect.poll(async () => (await ecrits()).length).toBe(1);
  const [contenu] = await ecrits();
  expect(JSON.stringify(contenu)).not.toMatch(/Nomprive|Posteprive|Motprive/);
});

test('E2-1 « + Salarié » : le nom va au répertoire avec le type « Salarié », le poste au module ; même nom : « Créer quand même »', ATTENDUES, async ({ page }) => {
  const recus = await ouvrir(page, 'echeances/salaries', options(), { doublon: true });
  await expect(page.locator('[data-action="ajouter-salarie"]')).toHaveCount(0); // « + Nouveau » seule porte
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await page.getByRole('menuitem', { name: 'Salarié', exact: true }).click();
  await fenetre(page).getByLabel('Nom', { exact: true }).fill('Salarié D');
  await fenetre(page).getByLabel('Poste', { exact: true }).fill('Apprenti');
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(fenetre(page).locator('[data-erreur="nom"]')).toContainText('porte déjà ce nom');
  await expect(fenetre(page).locator('[data-erreur="nom"]')).not.toContainText('409');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await expect(fenetre(page).locator('[data-erreur="nom"]')).toHaveCSS('color', 'rgb(154, 83, 0)');
  await capturer(page, 'E2-1-doublon');
  await fenetre(page).getByRole('button', { name: 'Créer quand même' }).click();
  await expect(lignes(page)).toHaveCount(4);
  await expect(lignes(page).filter({ hasText: 'Salarié D' })).toContainText('Apprenti');
  const creation = recus.filter((c) => c.action === 'creer_personne');
  expect(Object.keys(creation[1]).sort()).toEqual(['action', 'confirmer_doublon', 'etiquettes', 'nom']);
  expect(creation[1].etiquettes).toEqual([uid(900)]);
  expect(await appels(page, 'regler_dossier')).toEqual([{ personne_id: uid(999), poste: 'Apprenti', confirme: true }]);
});

test('E2-2 compte lecteur : aucun bouton d’écriture, ni sur la liste ni sur la fiche', async ({ page }) => {
  await ouvrir(page);
  // Le rôle vient de la coque (`ctx.compte`) : on le note, puis on dessine les écrans dans une zone à part.
  const dessiner = (quoi, arg) => page.evaluate(async ([q, a]) => {
    (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' });
    const zone = document.createElement('div');
    zone.id = 'essai-lecteur';
    const hote = document.querySelector('.page-echeances-salaries, .page-salarie, #essai-lecteur').parentElement;
    hote.replaceChildren(zone);
    if (q === 'liste') (await import('/js/modules/echeances/salaries.js')).rendreSalaries(zone, {});
    else (await import('/js/modules/echeances/fiche-salarie.js')).rendreFicheSalarie(zone, { id: a });
  }, [quoi, arg]);
  await dessiner('liste');
  await expect(page.locator('#essai-lecteur .tableau-salaries tbody tr')).toHaveCount(3);
  await expect(page.locator('#essai-lecteur [data-action="ajouter-salarie"]')).toHaveCount(0);
  await dessiner('fiche', B);
  await expect(page.locator('#essai-lecteur [data-role="fiche-titre"]')).toHaveText('Salarié B');
  for (const a of ['modifier-poste', 'modifier-dossier', 'ajouter-document', 'pas-concerne', 'remettre-concerne', 'echeance-salarie']) await expect(page.locator(`[data-action="${a}"]`)).toHaveCount(0);
  await capturer(page, 'E2-2-lecteur');
});

/** Ce qui manque est en rouge (--retard) ; « Rien » reste gris. */
async function verifierRouge(page) {
  const couleur = (variable) => page.evaluate((v) => { const s = document.body.appendChild(document.createElement('span')); s.style.color = `var(${v})`; const c = getComputedStyle(s).color; s.remove(); return c; }, variable);
  const rouge = await couleur('--retard');
  await expect(page.locator('[data-bloc="resume"] .ech-bientot')).toHaveCSS('color', await couleur('--attention')); // « à renouveler » bientôt : orange
  await expect(ligneDoc(page, 'Conduite d’engin').locator('.ech-bientot')).toHaveCSS('color', await couleur('--attention'));
  for (const e of [ligneDoc(page, 'Titre de séjour').locator('.ech-manque'), page.locator('[data-bloc="resume"] .ech-manque'), page.locator('[data-role="bloc-resume"] .ech-texte-manque').first()]) await expect(e).toHaveCSS('color', rouge);
}

test('E2-5 E2-8 la fiche : blocs par famille, « Manque », « Pas concerné » (sort du total), « Remettre »', async ({ page }) => {
  await ouvrir(page, `echeances/salarie/${B}`);
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Salarié B');
  await expect(page.locator('[data-role="famille-salarie"] h3').first()).toHaveText('Arrivée (3)');
  await expect(page.locator('[data-role="famille-salarie"]').first().locator('[data-role="bloc-resume"]')).toContainText('2 manquent');
  await expect(page.locator('.menu-entree[aria-current]')).toHaveAttribute('data-chemin', 'echeances/salaries');
  await expect(ligneDoc(page, 'Contrat de travail')).toContainText('Sans fin');
  await verifierRouge(page);
  await capturer(page, 'E2-5-fiche-sombre');
  await theme(page, 'clair');
  await verifierRouge(page);
  await capturer(page, 'E2-5-fiche-clair');
  await ligneDoc(page, 'Titre de séjour').locator('[data-action="pas-concerne"]').click();
  await expect(ligneDoc(page, 'Titre de séjour')).toContainText('Pas concerné');
  await expect(page.locator('[data-role="famille-salarie"]').first().locator('[data-role="bloc-resume"]')).toContainText('1 manque');
  expect(await appels(page, 'poser_non_concerne')).toEqual([{ document_id: uid(153), cible_id: B, confirme: true }]);
  await capturer(page, 'E2-5-pas-concerne');
  await ligneDoc(page, 'Titre de séjour').locator('[data-action="remettre-concerne"]').click();
  await expect(ligneDoc(page, 'Titre de séjour')).toContainText('Manque');
});

test('E2-5 « + Ajouter » ouvre la fenêtre, document et salarié déjà choisis ; « + Échéance » ne propose que des documents de salarié', async ({ page }) => {
  await ouvrir(page, `echeances/salarie/${B}`);
  await ligneDoc(page, 'Carte professionnelle').locator('[data-action="ajouter-document"]').click();
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2031');
  await fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(ligneDoc(page, 'Carte professionnelle')).toContainText('31/12/2031');
  expect((await appels(page, 'ajouter'))[0]).toMatchObject({ document_id: uid(152), cible_id: B });
  await page.locator('[data-action="echeance-salarie"]').click();
  await fenetre(page).locator('[data-champ="document"] input[role="combobox"]').fill('a');
  await expect(page.getByRole('option', { name: /Assurance B|Attestation/ })).toHaveCount(0);
});

test('E2-3 Santé : ni note ni champ libre, la phrase sous le fichier ; E2-4 chaque ouverture passe par la trace', async ({ page }) => {
  await ouvrir(page, `echeances/salarie/${A}`);
  await ligneDoc(page, 'Visite de suivi').locator('[data-action="ajouter-document"]').click();
  await expect(fenetre(page).locator('[data-champ="note"]')).toBeHidden();
  await expect(fenetre(page).locator('[data-role="aide-sante"]')).toHaveText('Ne dépose jamais un document médical : seulement l’attestation remise à l’employeur.');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await capturer(page, 'E2-3-sante');
  await fenetre(page).getByRole('button', { name: 'Annuler' }).click();
  await aller(page, `echeances/fiche/${uid(413)}`);
  await expect(page.locator('body')).not.toContainText('Note');
  for (let i = 0; i < 2; i += 1) {
    await page.locator('[data-action="ouvrir-fichier"]').click();
    await fenetre(page).getByRole('button', { name: 'Fermer' }).last().click();
    await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  }
  expect(await appels(page, 'lire_fichier')).toHaveLength(2);
});

test('E2-6 le « Dossier » : chemin à copier, adresse web en lien, autre chose refusé', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, `echeances/salarie/${B}`);
  await page.locator('[data-action="copier-chemin"]').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('C:\\Dossiers\\Personnel\\Salarie-B');
  await page.locator('[data-action="modifier-dossier"]').click();
  await fenetre(page).getByLabel('Dossier').fill('javascript:alert(1)');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page).locator('[data-erreur="modification"]')).toContainText('chemin d’ordinateur');
  expect(await appels(page, 'regler_dossier')).toHaveLength(0);
  await fenetre(page).getByLabel('Dossier').fill(['https', '://exemple.test/dossier'].join(''));
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('a.ech-dossier')).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('[data-action="copier-chemin"]')).toHaveCount(0);
});

test('E2-7 salarié archivé (absent du serveur) : hors de la liste, sa fiche le dit', ATTENDUES, async ({ page }) => {
  await ouvrir(page, `echeances/salarie/${uid(777)}`);
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Ce salarié n’existe pas, ou il est archivé.');
});

test('E2-9 cas vide', async ({ page }) => {
  await ouvrir(page, 'echeances/salaries', options({ cibles: { ...CIBLES(), salarie: [] }, fiches: FICHES() }));
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun salarié pour l’instant. Ajoute le premier avec « + Salarié ».');
  await capturer(page, 'E2-9-vide');
});

test('E2-9 panne : la phrase et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, 'echeances/salaries', options({ panne: ['lire_salaries'] }));
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les salariés n’ont pas pu être lus.');
  await page.evaluate(() => { window.__faux.panne = []; });
  await page.locator('[data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(3);
});

test('E2-1 la fenêtre d’ajout crée un salarié au fil de l’eau', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/toutes');
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await page.getByRole('menuitem', { name: 'Échéance', exact: true }).click();
  await fenetre(page).locator('[data-champ="document"] input[role="combobox"]').fill('Carte professionnelle');
  await page.getByRole('option', { name: /Carte professionnelle/ }).first().click();
  await fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]').fill('Salarié E');
  await page.getByRole('option', { name: /Créer « Salarié E »/ }).click();
  await fenetre(page).getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('31/12/2031');
  await fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('.tableau-echeances')).toContainText('Salarié E');
});

test('liste des salariés vide : le bouton du milieu reste', async ({ page }) => {
  await ouvrir(page, 'echeances/salaries', options({ cibles: { ...CIBLES(), salarie: [] }, dossiers: {} }));
  await page.locator('[data-etat="vide"] [data-action="ajouter-salarie"]').click();
  await expect(fenetre(page).getByRole('heading', { name: 'Créer un salarié' })).toBeVisible();
});
