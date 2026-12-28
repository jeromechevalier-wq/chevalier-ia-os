// Page d'un client (js/os/espace.js, « oublier les filtres » à la déconnexion) : les fichiers d'un module que le client n'a pas ne sont jamais demandés,
// et les filtres de ses modules présents sont toujours oubliés. Émulateurs, règles de la plateforme.
// Pour voir l'appel sans toucher à l'appli, chaque fonction « oublier » est marquée à la volée dans le fichier servi (globalThis.__oublis).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, ecrireDocument, attendreCalme, connecterCompte, choisirDansMenuUtilisateur, PROJET, FIRESTORE, URL_APP } from './outils.js';

const ALICE = 'alice@exemple.test';
const BRUNO = 'bruno@exemple.test';
/** nom -> [fichier qui garde les filtres, début de sa fonction « oublier »] */
const OUBLIS = {
  historique: ['modules/crm/activites.js', 'export function oublierFiltresHistorique() {'],
  veille: ['modules/veille/ecran.js', 'export function oublierFiltresVeille() {'],
  reseauxsociaux: ['modules/reseauxsociaux/index.js', 'export async function oublierFiltres() {'],
  rdv: ['modules/rdv/index.js', 'export async function oublierFiltres() {'],
  automatisations: ['modules/automatisations/ecran.js', 'export function oublierFiltresAutomatisations() {'],
  pilotage: ['modules/pilotage/ecran.js', 'export function oublierFiltresPilotage() {'],
};
const CLIENTS = {
  sansmodule: { modules: {}, oublis: [] },
  affaires: { modules: { affaires: true }, oublis: ['historique'] },
  veilleseule: { modules: { veille: true }, oublis: ['veille'] },
  devisseul: { modules: { devis: true }, oublis: ['historique'] },
  complet: { modules: { affaires: true, veille: true, reseauxsociaux: true, rdv: true, automatisations: true, pilotage: true }, oublis: Object.keys(OUBLIS) },
};
/** Fichiers propres à un module que ce client n'a pas (dossier entier ; pour l'historique, le seul fichier : d'autres modules se servent du reste du CRM). */
function interdits({ oublis }) {
  return Object.entries(OUBLIS).filter(([nom]) => !oublis.includes(nom))
    .map(([nom, [fichier]]) => (nom === 'historique' ? `/js/${fichier}` : `/js/modules/${nom}/`));
}

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}

test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
test.afterAll(() => chargerRegles('firestore.rules'));

/** Fiches du client, espion des « oublier », puis page de connexion et connexion d'Alice : la page est posée et le journal des oublis est vide. */
async function ouvrirAvecAlice(page, client, cas) {
  await ecrireDocument(`marques/${client}`, { actif: true, nom: 'Client Exemple', couleur: '#336699', accueil: 'Bienvenue.' });
  await ecrireDocument(`clients/${client}`, { modules: cas.modules, equipe: [ALICE, BRUNO].map((email) => ({ email, role: 'editeur' })) });
  for (const email of [ALICE, BRUNO]) await ecrireDocument(`clients/${client}/membres/${email}`, { role: 'editeur' });
  for (const [nom, [fichier, debut]] of Object.entries(OUBLIS)) {
    await page.route((u) => u.pathname === `/js/${fichier}`, async (route) => {
      const reponse = await route.fetch();
      const source = await reponse.text();
      if (!source.includes(debut)) throw new Error(`Fonction « oublier » introuvable dans ${fichier}`);
      await route.fulfill({ response: reponse, body: source.replace(debut, `${debut} (globalThis.__oublis ||= []).push('${nom}');`) });
    });
  }
  const demandes = [];
  page.on('request', (r) => demandes.push(new URL(r.url()).pathname));
  const enTrop = () => demandes.filter((p) => interdits(cas).some((i) => p.startsWith(i)));
  const oublis = () => page.evaluate(() => [...new Set(globalThis.__oublis || [])].sort());
  const bouton = page.getByRole('button', { name: 'Se connecter avec Google' });

  // Page de connexion, personne de connecté : rien à oublier, rien d'un module à télécharger.
  await page.goto(`${URL_APP}#/espace/${client}`);
  await expect(bouton).toBeVisible();
  await attendreCalme(page);
  expect(demandes.filter((p) => Object.values(OUBLIS).some(([f]) => p === `/js/${f}`)), 'écrans demandés avant toute connexion').toEqual([]);

  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, ALICE);
  await expect(bouton).toHaveCount(0);
  await expect(page.locator('.coquille, .espace-pied').first()).toBeVisible();
  await attendreCalme(page);
  await page.evaluate(() => { globalThis.__oublis = []; });
  return { bouton, enTrop, oublis };
}

for (const [client, cas] of Object.entries(CLIENTS)) {
  test(`client « ${client} » : seuls les filtres de ses modules sont oubliés, aucun fichier d'un autre module n'est demandé`, async ({ page }) => {
    const { bouton, enTrop, oublis } = await ouvrirAvecAlice(page, client, cas);
    if (Object.keys(cas.modules).length) await choisirDansMenuUtilisateur(page, 'Se déconnecter');
    else await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(bouton).toBeVisible();
    await expect.poll(oublis).toEqual([...cas.oublis].sort());
    await attendreCalme(page);
    expect(enTrop(), 'fichiers d’un module que ce client n’a pas').toEqual([]);
  });
}

for (const [client, cas] of Object.entries(CLIENTS)) {
  test(`client « ${client} » : passer directement d'un compte à un autre, sans déconnexion, oublie les mêmes filtres`, async ({ page }) => {
    const { bouton, enTrop, oublis } = await ouvrirAvecAlice(page, client, cas);
    // La page de connexion ne doit jamais réapparaître : c'est bien un passage direct, sans état « déconnecté ».
    await page.evaluate(() => {
      new MutationObserver(() => { if (document.body.textContent.includes('Se connecter avec Google')) globalThis.__pageConnexion = true; })
        .observe(document.body, { childList: true, subtree: true });
    });
    await connecterCompte(page, BRUNO);
    await expect.poll(oublis).toEqual([...cas.oublis].sort());
    await expect(page.locator('.coquille, .espace-pied').first()).toBeVisible();
    if (!Object.keys(cas.modules).length) await expect(page.locator('.espace-pied').first()).toContainText(BRUNO);
    await attendreCalme(page);
    expect(await page.evaluate(() => !!globalThis.__pageConnexion), 'page de connexion réapparue').toBe(false);
    await expect(bouton).toHaveCount(0);
    expect(enTrop(), 'fichiers d’un module que ce client n’a pas').toEqual([]);
  });
}

// Les valeurs de départ d'un espace neuf s'écrivent une à une, en arrière-plan : on retient la première lecture, on se déconnecte, puis on la laisse passer.
// La suite ne doit ni viser la racine (le chemin de base est vidé à la déconnexion : « 403 » dans la console), ni écrire quoi que ce soit.
test('déconnexion pendant la pose des valeurs de départ : plus aucune lecture ni écriture, rien à la racine', async ({ page }) => {
  let liberer;
  const porte = new Promise((r) => { liberer = r; });
  let retenue = null;
  const apres = [];
  let deconnecte = false;
  page.on('request', (r) => { if (deconnecte && /documents:(batchGet|commit)/.test(r.url())) apres.push(r.postData()); });
  await page.route(/documents:batchGet/, async (route) => {
    if (!retenue && route.request().postData()?.includes('/crm_parametres/')) { retenue = route.request(); await porte; }
    await route.continue();
  });
  const { bouton } = await ouvrirAvecAlice(page, 'complet', CLIENTS.complet);
  await expect.poll(() => !!retenue).toBe(true);
  await choisirDansMenuUtilisateur(page, 'Se déconnecter');
  await expect(bouton).toBeVisible();
  deconnecte = true;
  const reponse = page.waitForResponse((r) => r.request() === retenue);
  liberer();
  await reponse;
  await page.waitForTimeout(1500); // laisser à la boucle le temps de continuer si elle n'était pas arrêtée
  expect(apres, 'lectures ou écritures après la déconnexion').toEqual([]);
});
