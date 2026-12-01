// Limite 9 du mode SQL (30/11/2026) : en mode SQL (champ `source_devis: 'sql'` de reglages_maison/ecran), l'écran Journal montre aussi le journal du catalogue
// de la base (porte `devisBase`, action lire_journal_catalogue), mêlé aux lignes de Firestore dans l'ordre des dates. Même simulation que
// tests/e2e/devis-catalogue-sql.spec.js : fausse fonction `devisBase` par page.route, fiche semée dans l'émulateur, badge par le crochet `window.__accesBase`.
// La fausse porte garde un état et écrit, à chaque modifier_article, la ligne que le déclencheur de la vraie base écrirait (avant / après à la forme rendue
// par le service). Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase-journal/ (jamais commitées), nommées avec le projet.
// Données fictives : « Prise double », 100 € d'achat.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, attendreCalme, ecrireDocument, allerA, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/devisbase-journal/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const FICHE_SQL = { ...ECRAN_PARCOURS, modules: ['devis'], source_devis: 'sql' };
const FICHE_FIREBASE = { ...ECRAN_PARCOURS, modules: ['devis'] };
const semerFiche = (fiche) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'la fausse porte répond une panne' } };
const BLOC_ACTIONS = /export const ACTIONS_APPELEES = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(readFileSync(new URL('../../js/modules/devisbase/donnees.js', import.meta.url), 'utf8'));
const ACTIONS_APPELEES = [...BLOC_ACTIONS[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const AVIS = 'Le journal du catalogue n’a pas pu être lu'; // js/modules/devis/journal-base.js (début de AVIS_JOURNAL_BASE)

const DEPART = '2026-11-28T09:00:00.000Z';
const FAMILLES = [
  { id: 'u-f1', nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'famille-1', actif: true, modifieLe: DEPART },
  { id: 'u-f18', nom: 'Électricité', parentId: 'u-f1', type: null, cleDepart: 'famille-1-8', actif: true, modifieLe: DEPART },
];
const PRISE = {
  id: '00000000-0000-4000-8000-0000000000a1', libelle: 'Prise double', code: 'PR-01', unite: 'u', prixAchat: '100.00', tauxTva: null, type: 'type01', prixVenteForce: null, marge: null,
  reference: '', marque: '', familleId: 'u-f18', urlSource: null, actif: true, creeLe: DEPART, modifieLe: '2026-11-28T09:00:00.001Z',
};
const EMAIL = JEROME;

/** Fausse porte. `journal` : lignes déjà dans la base (plus récentes d'abord) ; `panneJournal` : lire_journal_catalogue répond « unavailable ». */
async function simulerPorte(page, { journal = [], panneJournal = false } = {}) {
  const appels = [];
  let horloge = 100;
  let id = 100;
  const date = () => new Date(Date.UTC(2026, 10, 30, 10, 0, 0, ++horloge)).toISOString();
  const etat = { articles: [{ ...PRISE }], journal: journal.map((l) => ({ ...l })) };
  const copie = (a) => { const { prixVente, margeAppliquee, ...c } = a; return { ...c, prixAchat: a.prixAchat === null ? null : Number(a.prixAchat) }; };
  await page.route('**/devisBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    if (c.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles: FAMILLES }));
    if (c.action === 'lister_articles') return route.fulfill(ok({ ok: true, articles: etat.articles.map((a) => ({ ...a })), total: etat.articles.length }));
    if (c.action === 'lire_journal_catalogue') {
      if (panneJournal) return route.fulfill({ status: 503, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'indisponible' } }) });
      const lignes = etat.journal.filter((l) => !c.avant || l.quand < c.avant).slice(0, c.limite ?? 100);
      return route.fulfill(ok({ ok: true, lignes, fini: true, avant: null }));
    }
    if (c.action === 'modifier_article') {
      const a = etat.articles.find((x) => x.id === c.id);
      if (c.attendu !== a.modifieLe) return route.fulfill(ok({ ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } }));
      const avant = copie(a);
      const quand = date();
      Object.assign(a, c.patch, { modifieLe: quand });
      id += 1;
      etat.journal.unshift({ id: String(id), table: 'articles_vente', enregistrementId: a.id, action: 'update', qui: EMAIL, parOu: 'ecran', quand, avant, apres: copie(a) });
      return route.fulfill(ok({ ok: true, article: { ...a } }));
    }
    return route.fulfill(ok({ ok: false, erreurs: { general: 'Demande inattendue.' } }));
  });
  return { appels, etat };
}
async function poserBadge(page) {
  await page.addInitScript(() => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }; });
}
async function ouvrirCatalogue(page, fiche = FICHE_SQL) {
  await semerFiche(fiche);
  await poserBadge(page);
  await connecter(page, JEROME, { attendreAccueil: false, route: 'devis/bordereau' });
  await expect(page.locator('.page-devis')).toBeVisible();
  await expect(page.locator('.page-devis .chargement')).toHaveCount(0);
  await attendreCalme(page);
}
/** Une opération de Firestore (une personne créée à l'écran) plus ancienne que celles de la base. */
async function semerLigneFirestore() {
  await ecrireDocument('crm_audit/ligne-fb-1', {
    operationId: 'op-fb-1', ordre: 1, acteur: JEROME, jeton: 'ecran', via: 'ecran', outil: 'ecran', collection: 'crm_personnes', docId: 'personne-essai', action: 'creer',
    champsModifies: ['nom'], statut: 'succes', date: new Date(Date.UTC(2026, 10, 29, 8, 0, 0)),
  });
  await ecrireDocument('crm_audit_avant/ligne-fb-1', { avant: null, apres: { nom: 'Alice Exemple' } });
}
const lignes = (page) => page.locator('.tableau-journal tbody tr');
async function ouvrirJournal(page) {
  await allerA(page, 'Journal des modifications');
  await expect(page.getByRole('heading', { name: 'Journal des modifications' })).toBeVisible();
  await expect(page.locator('.page-journal .chargement')).toHaveCount(0);
}

test('9-1 9-2 mode SQL : après « Modifier » un article du Catalogue, le Journal montre l’opération (quand, qui, Appli, « Modification de 1 article du catalogue ») ; le détail montre Champ / Avant / Après aux noms de 0.1', async ({ page }, info) => {
  const { appels } = await simulerPorte(page);
  await semerLigneFirestore();
  await ouvrirCatalogue(page);
  const cellule = page.locator(`.ligne-article[data-id="${PRISE.id}"] [data-colonne="libelle"]`);
  await cellule.locator('button').click();
  await cellule.locator('input').fill('Prise double 16 A');
  await cellule.locator('input').press('Enter');
  await expect(cellule).toHaveText('Prise double 16 A');
  await attendreCalme(page);
  await ouvrirJournal(page);
  await expect(page.locator('[data-role="aide-source-journal"]')).toContainText('restaurer_article_vente');
  await expect(lignes(page)).toHaveCount(2);
  const sql = lignes(page).first();
  await expect(sql).toContainText('Modification de 1 article du catalogue');
  await expect(sql.locator('td').nth(2)).toHaveText('Appli');
  await expect(sql.locator('td').nth(1)).toContainText('Jérôme');
  await expect(sql.locator('td').nth(0)).toContainText('30/11/2026');
  await expect(sql).toHaveAttribute('data-operation', /^base-\d+-[0-9a-f]{8}$/);
  await expect(lignes(page).nth(1)).toContainText('Création de 1 personne'); // la ligne de Firestore, plus ancienne, après
  await capturer(page, info, '9-1-journal-sql');
  await sql.click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('Modification de 1 article du catalogue');
  await expect(d.locator('.journal-ligne summary')).toContainText('Modification · article du catalogue');
  await expect(d.locator('.journal-ligne summary code')).toHaveText('Prise double 16 A');
  const tableau = d.locator('.tableau-differences');
  await expect(tableau).toBeVisible();
  await expect(tableau.locator('tbody tr')).toHaveCount(1);
  await expect(tableau.locator('.diff-champ')).toHaveText('libelle');
  await expect(tableau.locator('.diff-avant')).toHaveText('Prise double');
  await expect(tableau.locator('.diff-apres')).toHaveText('Prise double 16 A');
  await capturer(page, info, '9-2-detail-operation-sql');
  for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action);
  expect(appels.filter((a) => a.action === 'lire_journal_catalogue')).toHaveLength(1);
});

test('9-2 prixAchat 100 → 120 (ligne écrite par l’assistant) : canal MCP, nombres de 0.1 dans le détail', async ({ page }, info) => {
  const avant = { ...PRISE, prixAchat: 100 };
  delete avant.modifieLe;
  await simulerPorte(page, { journal: [{ id: '50', table: 'articles_vente', enregistrementId: PRISE.id, action: 'update', qui: EMAIL, parOu: 'assistant:claude', quand: '2026-11-30T08:00:00.000Z', avant, apres: { ...avant, prixAchat: 120 } }] });
  await ouvrirCatalogue(page);
  await ouvrirJournal(page);
  await expect(lignes(page)).toHaveCount(1);
  await expect(lignes(page).first().locator('td').nth(2)).toHaveText('MCP');
  await lignes(page).first().click();
  const tableau = page.getByRole('dialog').locator('.tableau-differences');
  await expect(tableau.locator('.diff-champ')).toHaveText('prixAchat');
  await expect(tableau.locator('.diff-avant')).toHaveText('100');
  await expect(tableau.locator('.diff-apres')).toHaveText('120');
  await capturer(page, info, '9-2-prix-achat-mcp');
});

test('9-6 base injoignable : les lignes de Firestore s’affichent quand même, avec l’avis « Le journal du catalogue n’a pas pu être lu »', ATTENDUES, async ({ page }, info) => {
  await simulerPorte(page, { panneJournal: true });
  await semerLigneFirestore();
  await ouvrirCatalogue(page);
  await ouvrirJournal(page);
  await expect(page.locator('[data-role="avis-source-journal"]')).toContainText(AVIS);
  await expect(lignes(page)).toHaveCount(1);
  await expect(lignes(page).first()).toContainText('Création de 1 personne');
  await capturer(page, info, '9-6-base-injoignable');
});

test('9-12 mode Firebase : le Journal ne lit que Firestore, aucun appel à devisBase, ni avis ni phrase d’aide de la base', async ({ page }) => {
  const { appels } = await simulerPorte(page);
  await semerLigneFirestore();
  await ouvrirCatalogue(page, FICHE_FIREBASE);
  await ouvrirJournal(page);
  await expect(lignes(page)).toHaveCount(1);
  await expect(page.locator('[data-role="aide-source-journal"]')).toHaveCount(0);
  await expect(page.locator('[data-role="avis-source-journal"]')).toHaveCount(0);
  expect(appels).toEqual([]);
});
