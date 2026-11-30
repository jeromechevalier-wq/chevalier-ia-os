// Limite 6 du mode SQL (30/11/2026) : en mode SQL (champ `source_devis: 'sql'` de reglages_maison/ecran), les sauvegardes JSON prennent le catalogue et ses
// familles dans la base (porte `devisBase`), plus dans la copie Firestore. Même simulation que tests/e2e/devis-catalogue-sql.spec.js : fausse fonction `devisBase`
// par page.route (lectures seulement), fiche semée dans l'émulateur, badge par le crochet `window.__accesBase`. Le fichier est lu par Playwright (`download`).
// Un test par critère (le nom commence par son numéro, 6-1 à 6-7). Captures dans tests/e2e/captures/devis-export-base/ (jamais commitées), nommées avec le projet.
// Données fictives : « Prise double », 100 € d'achat.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import {
  test, expect, connecter, attendreCalme, ecrireDocument, allerA, ouvrirSectionReglages, ouvrirMenuUtilisateur,
  JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS,
} from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/devis-export-base/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const FICHE_SQL = { ...ECRAN_PARCOURS, modules: ['devis'], source_devis: 'sql' };
const semerFiche = (fiche) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'la fausse porte répond une panne' } };
const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.'; // js/modules/devisbase/logique.js
const MESSAGE_INCOMPLET = 'Sauvegarde téléchargée, mais le catalogue dépasse 5 000 articles : il est incomplet.'; // js/modules/devis/export-base.js

const DEPART = '2026-11-28T09:00:00.000Z';
const FAMILLES = [
  { id: 'u-f1', nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'famille-1', actif: true, modifieLe: DEPART },
  { id: 'u-f18', nom: 'Électricité', parentId: 'u-f1', type: null, cleDepart: 'famille-1-8', actif: true, modifieLe: DEPART },
  { id: 'u-f3', nom: 'Ouvrages', parentId: null, type: 'compose', cleDepart: 'famille-3', actif: true, modifieLe: DEPART },
  { id: 'u-libre', nom: 'Rayon libre', parentId: 'u-f1', type: null, cleDepart: null, actif: true, modifieLe: DEPART },
];
const articleBase = (id, x = {}) => ({
  id, libelle: `Article ${id}`, code: '', unite: 'u', prixAchat: '100.00', tauxTva: null, type: 'type01', prixVenteForce: null, marge: null,
  reference: '', marque: '', familleId: 'u-f18', urlSource: null, actif: true, creeLe: DEPART, modifieLe: '2026-11-28T09:00:00.001Z', ...x,
});
const ARTICLES = [
  articleBase('a1', { libelle: 'Prise double', code: 'PR-01' }),
  articleBase('a2', { libelle: 'Câble souple', code: 'CA-02', unite: 'm2', familleId: 'u-libre', actif: false }),
  articleBase('o1', { libelle: 'Pose de prises', code: 'OP-01', type: 'compose', prixAchat: null, familleId: 'u-f3' }),
];
const COMPOSANTS = { o1: [{ composantId: 'a1', quantite: '2', ordre: 1 }, { composantId: 'a2', quantite: '1', ordre: 2 }] };

/** Fausse porte `devisBase`, lectures seulement. `panne` : après `apresAppels` appels de lecture, toute demande répond « unavailable » ; `total` : total annoncé. */
async function simulerPorte(page, { panneApres = null, total = null } = {}) {
  const appels = [];
  await page.route('**/devisBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    if (panneApres !== null && appels.length > panneApres()) return route.fulfill({ status: 503, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'indisponible' } }) });
    if (c.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles: FAMILLES }));
    if (c.action === 'lister_articles') {
      const debut = c.decalage ?? 0;
      if (total !== null) return route.fulfill(ok({ ok: true, articles: [articleBase(`x${debut}`)], total }));
      return route.fulfill(ok({ ok: true, articles: ARTICLES.slice(debut, debut + (c.limite ?? 500)), total: ARTICLES.length }));
    }
    if (c.action === 'lire_ouvrage') return route.fulfill(ok({ ok: true, article: ARTICLES.find((a) => a.id === c.id), composants: COMPOSANTS[c.id] ?? [], calcul: {} }));
    return route.fulfill(ok({ ok: false, erreurs: { general: 'Demande inattendue.' } }));
  });
  return { appels };
}
async function poserBadge(page) {
  await page.addInitScript(() => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }; });
}
/** Copie Firestore périmée (ce que les sauvegardes exportaient avant) : elle ne doit JAMAIS se retrouver dans le fichier. */
async function semerCopieFirestore() {
  await ecrireDocument('devis_articles/ancien', { libelle: 'Copie Firestore périmée', unite: 'u', prixAchat: 100, actif: true });
  await ecrireDocument('devis_parametres/familles', { liste: [{ id: 'famille-1', nom: 'Nom périmé', actif: true }] });
  await ecrireDocument('devis_parametres/reglages', { nomBordereau: 'Bordereau', marge: 25 });
}
async function ouvrirReglagesDevis(page, { fiche = FICHE_SQL } = {}) {
  await semerFiche(fiche);
  await poserBadge(page);
  await connecter(page, JEROME, { attendreAccueil: false, route: 'devis/bordereau' });
  await expect(page.locator('.page-devis')).toBeVisible();
  await expect(page.locator('.page-devis .chargement')).toHaveCount(0);
  await attendreCalme(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Devis');
  await expect(page.locator('#reglages-export-devis')).toBeVisible();
  await attendreCalme(page);
}
const boutonDevis = (page) => page.locator('#reglages-export-devis [data-action="exporter-devis"]');
async function telecharger(page, declencher) {
  const [dl] = await Promise.all([page.waitForEvent('download'), declencher()]);
  return { nom: dl.suggestedFilename(), json: JSON.parse(await readFile(await dl.path(), 'utf8')) };
}
/** Le contenu attendu du catalogue (critères 6-1 et 6-2), quel que soit le bouton. */
function verifierCatalogueDeLaBase(json) {
  const articles = json.collections.devis_articles;
  expect(articles.map((a) => a.id).sort()).toEqual(['a1', 'a2', 'o1']);
  const cable = articles.find((a) => a.id === 'a2');
  expect(cable).toMatchObject({ libelle: 'Câble souple', unite: 'm²', prixAchat: 100, type: 'fourniture', familleId: 'u-libre', actif: false });
  expect(articles.find((a) => a.id === 'o1')).toMatchObject({ type: 'ouvrage', familleId: 'famille-3', composants: [{ articleId: 'a1', quantite: 2 }, { articleId: 'a2', quantite: 1 }] });
  expect(articles.find((a) => a.id === 'a1')).toMatchObject({ libelle: 'Prise double', familleId: 'famille-1-8', actif: true });
  const params = json.collections.devis_parametres;
  expect(params.find((p) => p.id === 'reglages')).toMatchObject({ nomBordereau: 'Bordereau', marge: 25 });
  const familles = params.filter((p) => p.id === 'familles');
  expect(familles).toHaveLength(1);
  expect(familles[0].liste).toEqual([
    { id: 'famille-1', nom: 'Fournitures', actif: true },
    { id: 'famille-1-8', nom: 'Électricité', actif: true, parentId: 'famille-1' },
    { id: 'famille-3', nom: 'Ouvrages', actif: true },
    { id: 'u-libre', nom: 'Rayon libre', actif: true, parentId: 'famille-1' },
  ]);
}

test('6-1 6-2 6-5 mode SQL, Réglages > Devis > « Exporter mes données » : le fichier contient le catalogue et les familles de la base (désactivés et composition compris), mêmes clés qu\'en Firebase', async ({ page }, info) => {
  await simulerPorte(page);
  await semerCopieFirestore();
  await ouvrirReglagesDevis(page);
  await boutonDevis(page).scrollIntoViewIfNeeded();
  const { nom, json } = await telecharger(page, () => boutonDevis(page).click());
  expect(nom).toMatch(/^chevalier-ia-devis-\d{4}-\d{2}-\d{2}\.json$/);
  expect(Object.keys(json)).toEqual(['version', 'exporteLe', 'collections']);
  expect(Object.keys(json.collections).sort()).toEqual(['crm_evenements', 'crm_organisations', 'crm_personnes', 'devis_articles', 'devis_devis', 'devis_parametres', 'devis_usage_articles', 'devis_vocabulaire']);
  verifierCatalogueDeLaBase(json);
  await expect(page.locator('.toast').last()).toContainText('Sauvegarde téléchargée');
  await capturer(page, info, '6-1-sauvegarde-devis-sql');
});

test('6-3 mode SQL, menu du compte « Exporter mes données » (portail Devis) : même contenu', async ({ page }, info) => {
  await simulerPorte(page);
  await semerCopieFirestore();
  await semerFiche(FICHE_SQL);
  await poserBadge(page);
  await page.addInitScript(() => { window.__portailDevis = true; }); // portail débranché le 30/11/2026 : crochet de test (émulateurs seulement), le code gardé reste testé
  await connecter(page, JEROME, { attendreAccueil: false, route: 'portail-devis' });
  await expect(page.locator('.page-liste-devis')).toBeVisible();
  await attendreCalme(page);
  await ouvrirMenuUtilisateur(page);
  const { json } = await telecharger(page, () => page.locator('.menu-pop').getByRole('menuitem', { name: 'Exporter mes données', exact: true }).click());
  verifierCatalogueDeLaBase(json);
  await expect(page.locator('.toast').last()).toContainText('Sauvegarde téléchargée');
  await capturer(page, info, '6-3-menu-du-compte-sql');
});

test('6-4 mode SQL, export « Espace complet » (Réglages > Affaires et projets > Sauvegarde) : le catalogue et les familles viennent de la base', async ({ page }, info) => {
  await simulerPorte(page);
  await semerCopieFirestore();
  await ouvrirReglagesDevis(page, { fiche: { ...FICHE_SQL, modules: ['affaires', 'devis'] } });
  await ouvrirSectionReglages(page, 'Affaires et projets');
  const bouton = page.locator('#reglages-export [data-action="exporter-tout"]');
  await bouton.scrollIntoViewIfNeeded();
  const { nom, json } = await telecharger(page, () => bouton.click());
  expect(nom).toMatch(/^chevalier-ia-os-\d{4}-\d{2}-\d{2}\.json$/);
  expect(json.collections.crm_affaires).toBeDefined();
  verifierCatalogueDeLaBase(json);
  await capturer(page, info, '6-4-espace-complet-sql');
});

test('6-6 mode SQL, base en panne au moment de la sauvegarde : aucun fichier, « Export impossible » et la raison ; jamais le catalogue Firestore', async ({ page }, info) => {
  test.info().annotations.push(ATTENDUES.annotation);
  let enPanne = false;
  const { appels } = await simulerPorte(page, { panneApres: () => (enPanne ? 0 : Infinity) });
  await semerCopieFirestore();
  await ouvrirReglagesDevis(page);
  enPanne = true;
  const telechargements = [];
  page.on('download', (d) => telechargements.push(d));
  const avant = appels.length;
  await boutonDevis(page).scrollIntoViewIfNeeded();
  await boutonDevis(page).click();
  await expect(page.locator('.toast-erreur')).toContainText(`Export impossible : ${MESSAGE_SOUCI}`);
  expect(appels.length).toBeGreaterThan(avant); // la base a bien été appelée
  await page.waitForTimeout(500); // laisse à un téléchargement fautif le temps de partir
  expect(telechargements).toHaveLength(0);
  await capturer(page, info, '6-6-base-en-panne');
});

test('6-7 mode SQL, plus de 5 000 articles : le fichier part quand même, avec un message rouge « incomplet »', async ({ page }, info) => {
  await simulerPorte(page, { total: 1_000_000 });
  await ouvrirReglagesDevis(page);
  await boutonDevis(page).scrollIntoViewIfNeeded();
  const { json } = await telecharger(page, () => boutonDevis(page).click());
  expect(json.collections.devis_articles.length).toBeGreaterThan(0);
  await expect(page.locator('.toast-erreur')).toContainText(MESSAGE_INCOMPLET);
  await capturer(page, info, '6-7-incomplet');
});
