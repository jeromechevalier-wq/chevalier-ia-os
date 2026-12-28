// CRM racine, maison d'origine et maisons à part (js/main.js, « oublier les filtres » à la fermeture de session) : les fichiers d'un module que la session
// n'a pas ne sont jamais demandés au retour sur la page de connexion, et les filtres de ses modules présents sont toujours oubliés.
// Le pendant de tests/e2e/espace-oublis.spec.js (page d'un client de la plateforme).
// Pour voir l'appel sans toucher à l'appli, chaque fonction « oublier » est marquée à la volée dans le fichier servi (globalThis.__oublis).
import { test, expect, connecter, connecterCompte, attendreCalme, choisirDansMenuUtilisateur, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const HOTE = new URL(FIRESTORE).host;
/** nom -> [fichier qui garde les filtres, début de sa fonction « oublier »] */
const OUBLIS = {
  historique: ['modules/crm/activites.js', 'export function oublierFiltresHistorique() {'],
  veille: ['modules/veille/ecran.js', 'export function oublierFiltresVeille() {'],
  reseauxsociaux: ['modules/reseauxsociaux/index.js', 'export async function oublierFiltres() {'],
  rdv: ['modules/rdv/index.js', 'export async function oublierFiltres() {'],
  automatisations: ['modules/automatisations/ecran.js', 'export function oublierFiltresAutomatisations() {'],
  pilotage: ['modules/pilotage/ecran.js', 'export function oublierFiltresPilotage() {'],
};
const TOUS = Object.keys(OUBLIS);
/** `modules` = champ du réglage de la maison (absent : maison d'origine, tout est monté). */
const MAISONS = {
  'sans réglage': { oublis: TOUS },
  'achats seuls': { modules: ['achatsfactures'], oublis: [] },
  affaires: { modules: ['affaires'], oublis: ['historique'] },
  'veille seule': { modules: ['veille'], oublis: ['veille'] },
  'devis seul': { modules: ['devis'], oublis: ['historique'] },
  complet: { modules: ['affaires', 'veille', 'reseauxsociaux', 'rdv', 'automatisations', 'pilotage'], oublis: TOUS },
};
/** Fichiers propres à un module absent (dossier entier ; pour l'historique, le seul fichier : d'autres écrans se servent du reste du CRM). */
const interdits = (oublis) => Object.entries(OUBLIS).filter(([nom]) => !oublis.includes(nom))
  .map(([nom, [fichier]]) => (nom === 'historique' ? `/js/${fichier}` : `/js/modules/${nom}/`));

const semer = (champs) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, ...champs } });

/** Espion des « oublier », page de connexion puis connexion du titulaire : la session est posée et le journal des oublis est vide. */
async function ouvrirSession(page, oublisAttendus) {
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
  const enTrop = () => demandes.filter((p) => interdits(oublisAttendus).some((i) => p.startsWith(i)));
  const oublis = () => page.evaluate(() => [...new Set(globalThis.__oublis || [])].sort());

  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
  await page.evaluate(() => { globalThis.__oublis = []; });
  return { enTrop, oublis };
}

for (const [nom, cas] of Object.entries(MAISONS)) {
  test(`maison « ${nom} » : à la déconnexion, seuls les filtres de ses modules sont oubliés, aucun fichier d'un autre module n'est demandé`, async ({ page }) => {
    if (cas.modules) await semer({ modules: cas.modules });
    const { enTrop, oublis } = await ouvrirSession(page, cas.oublis);
    await choisirDansMenuUtilisateur(page, 'Se déconnecter');
    await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
    await expect.poll(oublis).toEqual([...cas.oublis].sort());
    await attendreCalme(page);
    expect(enTrop(), 'fichiers d’un module que cette maison n’a pas').toEqual([]);
  });
}

test('passage direct à un compte qui a moins de modules : les filtres de la session quittée sont bien oubliés', async ({ page }) => {
  await semer({ modules: ['affaires', 'veille'], modules_jerome_seul: ['veille'] });
  const { oublis } = await ouvrirSession(page, ['historique', 'veille']);
  await connecterCompte(page, CHARLES);
  await expect.poll(oublis).toEqual(['historique', 'veille']);
});
