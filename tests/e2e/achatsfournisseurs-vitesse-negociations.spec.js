// Vitesse de l'écran « Négociations d'un fournisseur » (28/12/2026) : on arrive par l'adresse `liste/negociations/<fournisseur>` ; la liste cachée ne lit rien de ses à-côtés, les lectures de la négociation
// partent tout de suite, le tableau s'affiche avant les montants qui complètent. Un test par critère (le nom commence par son numéro). Faux réseau inventé, ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, jour } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { poserBase, jeu, ROUTE, NOM_A, discussion, etatHausse, cadre } from './_faux-reseau-fiche-negociation.js';

const DOSSIER = fileURLToPath(new URL('./captures/vitesse-negociations/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const ADRESSE = `${ROUTE}/negociations/f-a`;

const donnees = () => jeu({
  aDecider: ['art-new'], haussesEtat: [etatHausse('art-new')], articlesFournisseur: [{ id: 'art-new', fournisseur_id: 'f-a', designation: 'Tuile rouge', reference: 'TR1', unite: 'u' }],
  contacts: [], journal: [], discussions: [discussion(), discussion({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', etat: 'a_negocier', contacte_le: null })],
});

/** `retenir` : des clés « vue » ou « vue?texte contenu dans select » dont les lectures attendent `window.__lacher(cle)`. */
async function preparer(page, retenir = [], modes = {}) {
  await poserFauxCarnets(page, carnetsSimples({ par: {}, sab: {} }));
  await poserBase(page, donnees(), modes);
  await page.addInitScript((cles) => {
    const attentes = new Map(cles.map((c) => { let lacher; const p = new Promise((r) => { lacher = r; }); return [c, { p, lacher }]; }));
    window.__lacher = (c) => { attentes.get(c)?.lacher(); attentes.delete(c); };
    const acces = window.__accesBase;
    const fetchImpl = acces.fetchImpl;
    window.__parties = [];
    acces.fetchImpl = async (url, init) => {
      const u = new URL(url);
      const vue = u.pathname.replace('/rest/v1/', '');
      const select = u.searchParams.get('select') ?? '';
      if (u.pathname.startsWith('/rest/v1/')) window.__parties.push({ vue, select, fournisseur: u.searchParams.has('fournisseur_id'), article: u.searchParams.has('article_fournisseur_id'), notes: (u.searchParams.get('type') ?? '').includes('suivi') });
      const cle = [...attentes.keys()].find((k) => k === vue || k === `${vue}?${select}`);
      if (cle) await attentes.get(cle).p;
      return fetchImpl(url, init);
    };
  }, retenir);
}
const parties = (page) => page.evaluate(() => window.__parties);
const ecran = (page) => cadre(page).locator('[data-role="ecran-negociation"]');
/**
 * Les lectures qui ne servent qu'à la liste (cachée) : totaux dépensés, coûts, poids, historique de TOUS (statuts de la liste et cartes), coûts récents et avoirs de tous. Le chiffre du menu, lui,
 * lit les états de toutes les négociations sur CHAQUE écran (accueil compris) : il n'est pas compté.
 */
const propresALaListe = (l) => l.filter((x) => (x.vue === 'v_td_fournisseurs_factures' && x.select === 'facture_id,fournisseur_id,date_ref,montant_ht')
  || x.vue === 'v_carnets_hausses_fournisseurs' || x.vue === 'v_td_articles_poids' || (x.vue === 'v_journal_negociation' && !x.article && x.notes)
  || (['v_carnets_negociations', 'v_avoirs_envisageables'].includes(x.vue) && !x.fournisseur)).map((x) => x.vue);
const calme = async (page) => { let avant = -1; for (;;) { const n = (await parties(page)).length; if (n === avant) return n; avant = n; await page.waitForTimeout(700); } };

test('1. arrivée directe : rien de la liste cachée n’est lu ; de retour sur la liste, tout est lu et affiché', async ({ page }) => {
  await preparer(page);
  await connecter(page, undefined, { route: ADRESSE });
  await expect(ecran(page)).toBeVisible();
  const aLAffichage = (await parties(page)).length;
  const total = await calme(page);
  console.log(`LECTURES au tableau : ${aLAffichage} ; en tout : ${total}`);
  expect(propresALaListe(await parties(page))).toEqual([]);
  await capture(page, 'apres-1-arrivee-directe');
  await page.locator('[data-action="retour-liste"]').click();
  await expect(page.locator('.kanban, .tableau-fournisseurs').first()).toBeVisible();
  await expect.poll(async () => [...new Set(propresALaListe(await parties(page)))]).toEqual(expect.arrayContaining(['v_td_fournisseurs_factures', 'v_carnets_hausses_fournisseurs', 'v_td_articles_poids', 'v_journal_negociation']));
  await expect(page.locator('[data-action="exporter-fournisseurs"]')).toHaveCount(0); // lot C : l'export est dans les Réglages
  await capture(page, 'apres-2-retour-liste');
});

test('1. au retour, la liste est la même qu’ouverte normalement : texte, cartes et boutons grisés', async ({ page }) => {
  await preparer(page);
  await connecter(page, undefined, { route: ADRESSE });
  await expect(ecran(page)).toBeVisible();
  await page.locator('[data-action="retour-liste"]').click();
  await calme(page);
  const photo = () => page.locator('.page-fournisseurs').evaluate((p) => ({ texte: p.innerText, grises: [...p.querySelectorAll('button:disabled')].map((b) => b.textContent.trim()) }));
  const auRetour = await photo();
  await page.reload();
  await expect(page.locator('.kanban, .tableau-fournisseurs').first()).toBeVisible();
  await calme(page);
  expect(auRetour).toEqual(await photo());
});

test('1. adresse d’une fiche, liste lente, entrée du menu avant qu’elle arrive : la liste se dessine et ses lectures partent', async ({ page }) => {
  await preparer(page, ['fournisseurs?id,siren,nom']);
  await connecter(page, undefined, { route: `${ROUTE}/f-a` });
  await expect(page.locator('[data-etat="chargement"]')).toBeVisible();
  await page.locator(`a[href="#/${ROUTE}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`#/${ROUTE}$`));
  await page.evaluate(() => window.__lacher('fournisseurs?id,siren,nom'));
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await expect.poll(async () => propresALaListe(await parties(page))).toContain('v_td_fournisseurs_factures');
});

test('2. les lectures de la négociation partent sans attendre la liste ni la fiche ; la liste qui arrive après ne recrée pas le cadre', async ({ page }) => {
  await preparer(page, ['fournisseurs?id,siren,nom', 'etablissements_fournisseur']);
  await connecter(page, undefined, { route: ADRESSE });
  // La liste ET la fiche sont retenues (agences) : la négociation se lit déjà.
  await expect.poll(async () => (await parties(page)).filter((x) => ['v_negociations', 'v_discussions', 'v_contacts_fournisseur'].includes(x.vue)).length).toBeGreaterThanOrEqual(3);
  await expect(ecran(page)).toHaveCount(0);
  await page.evaluate(() => window.__lacher('etablissements_fournisseur'));
  await expect(ecran(page)).toBeVisible(); // la liste (fournisseurs de la liste) est toujours retenue
  await expect(page.locator('.tableau-fournisseurs, .kanban')).toHaveCount(0);
  const recherche = cadre(page).locator('[data-role="recherche-article"]');
  await recherche.fill('Sab');
  await page.evaluate(() => { document.querySelector('[data-role="negociation-fiche"]').marque = true; window.__lacher('fournisseurs?id,siren,nom'); });
  await expect(page.locator('[data-role="phrase-suite"]')).toHaveCount(1);
  await expect(recherche).toHaveValue('Sab');
  await expect(recherche).toBeFocused();
  expect(await page.evaluate(() => document.querySelector('[data-role="negociation-fiche"]').marque)).toBe(true);
  expect(await page.evaluate(() => window.__parties.filter((x) => x.vue === 'v_negociations' && x.fournisseur).length)).toBe(1);
});

test('3. le tableau avant les montants : « … » (ni panne ni vide), boutons qui attendent, saisie et onglet gardés au second affichage', async ({ page }) => {
  await preparer(page, ['v_carnets_hausses', 'v_negociations_totaux', 'v_td_fournisseurs_factures']);
  await connecter(page, undefined, { route: ADRESSE });
  await expect(ecran(page)).toBeVisible();
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'en-cours');
  await cadre(page).locator('[data-onglet="a-decider"]').first().click();
  await expect(cadre(page).locator('[data-action="negocier-hausse"]').first()).toBeDisabled();
  await expect(cadre(page).locator('[data-action="accepter-hausse"]').first()).toBeDisabled();
  await expect(cadre(page).locator('[data-role="enjeu-lecture"]')).toBeVisible();
  await expect(cadre(page).locator('[data-role="chiffre-lecture"]')).toBeVisible();
  await expect(cadre(page).locator('[data-role="carnets-panne"]')).toHaveCount(0);
  const recherche = cadre(page).locator('[data-role="recherche-article"]');
  await recherche.fill('Tuile');
  await capture(page, 'apres-3-montants-en-lecture');
  await cadre(page).locator('[data-action="contacter-groupe"]').click();
  await page.locator('[data-role="repli-pour-toi"] summary').click();
  await expect(page.locator('[data-action="copier-pour-moi"]')).toBeDisabled();
  await page.evaluate(() => { for (const c of ['v_carnets_hausses', 'v_negociations_totaux', 'v_td_fournisseurs_factures']) window.__lacher(c); });
  await expect(page.locator('[data-action="copier-pour-moi"]')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(cadre(page).locator('[data-action="negocier-hausse"]').first()).toBeEnabled();
  await expect(cadre(page).locator('[data-role="enjeu-lecture"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'a-decider');
  await expect(recherche).toHaveValue('Tuile');
  await capture(page, 'apres-4-complet');
});

test('1. retour du navigateur avant que la liste soit là : la liste arrive quand même avec toutes ses lectures', async ({ page }) => {
  await preparer(page, ['fournisseurs?id,siren,nom']);
  await connecter(page, undefined, { route: ADRESSE });
  await expect(ecran(page)).toBeVisible();
  await page.locator('[data-action="retour-liste"]').click();
  await expect(cadre(page)).toHaveCount(0);
  await expect(page.locator('[data-etat="chargement"]')).toBeVisible();
  await page.evaluate(() => window.__lacher('fournisseurs?id,siren,nom'));
  await expect(page.locator('.kanban, .tableau-fournisseurs').first()).toBeVisible();
  await expect.poll(async () => propresALaListe(await parties(page))).toContain('v_carnets_hausses_fournisseurs');
});

test('2. fournisseur inconnu : l’avis et la liste, comme avant', async ({ page }) => {
  await preparer(page);
  await connecter(page, undefined, { route: `${ROUTE}/negociations/f-inconnu`, attendreAccueil: false });
  await expect(page.locator('.toasts')).toContainText('Ce fournisseur est introuvable');
  await expect(page.locator('.kanban, .tableau-fournisseurs').first()).toBeVisible();
  await expect(cadre(page)).toHaveCount(0);
  await expect.poll(async () => propresALaListe(await parties(page))).toContain('v_carnets_hausses_fournisseurs');
});

test('2. négociations en panne : le cadre le dit, avec « Réessayer » ; liste en panne : l’écran d’erreur', async ({ page }) => {
  await preparer(page, [], { negociations: 'panne' });
  await connecter(page, undefined, { route: ADRESSE });
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toBeVisible();
  await page.evaluate(() => { window.__mode.negociations = undefined; });
  await cadre(page).locator('[data-action="reessayer-negociation"]').click();
  await expect(ecran(page)).toBeVisible();
});
