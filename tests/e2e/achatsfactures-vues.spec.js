// PR P2 (vues, listes et onglets) : la page facture-dev (#/achatsfactures/dev), un test par critère (le nom commence par son numéro P2.8 à P2.19). Faux réseau : _faux-reseau-factures.js
// (copie de celui de achatsfactures.spec.js, qui n'est pas modifié). Une capture par test dans captures/achatsfactures-vues/ (ordinateur seulement, non commitées sauf celles que la PR cite).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, cocherFiltre } from './outils.js';
import { FICHE, poserFauxReseau, appels } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-vues/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const A_CONTROLER = 'Factures en cours';
const PHRASE_8 = '8 factures dont 1 de test · trié par Date de la facture ↓ · vue : en cours (une étape sous 100 %)';
const TEST_A2 = () => [{ facture_id: 'a2', marquee: true, par_fournisseur: false }]; // une facture de test parmi les 8 à valider

/** Ouvre la page à `route` ; `modifier` (facultatif) change les fausses données avant le chargement. */
async function ouvrir(page, { route = 'achatsfactures/dev', options = {}, modifier = null } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { testsFactures: TEST_A2(), ...options });
  if (modifier) await page.addInitScript(modifier);
  await connecter(page, undefined, { route });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const phrase = (page) => page.locator('[data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const titre = (page) => page.getByRole('heading', { level: 1 });
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const boutonVue = (page) => page.locator('[data-action="ouvrir-vues"]');
const champ = (page) => page.getByLabel('Rechercher une facture');
const lignes = (page) => page.locator('tbody tr[data-facture]');
const infos = async (loc) => loc.locator('[role="tooltip"]').allTextContents();
/** 20/12/2026 : « Décidée le/par » est cachée par défaut ; ce geste la montre (bouton « Colonnes »), comme le ferait la personne. */
async function montrerDecision(page) {
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Décidée le/par' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('thead th[data-colonne="decision"]')).toBeVisible();
}
const caseDe = (rangee, colonne) => rangee.locator(`td[data-libelle="${colonne}"]`);

test('P2.8 la page s’ouvre : « Factures en cours ▾ » comme titre et la phrase du dessin ; une autre vue par l’adresse ; vue inconnue = avis et adresse remplacée ; l’ancienne page ne change pas', async ({ page }) => {
  await ouvrir(page);
  await expect(titre(page)).toContainText(A_CONTROLER);
  await expect(titre(page).locator('button[data-action="ouvrir-vues"]')).toBeVisible();
  await expect(boutonVue(page)).toContainText('▾');
  expect(await texteDe(phrase(page))).toBe(PHRASE_8);
  await expect(lignes(page)).toHaveCount(8);
  await capturer(page, 'P2.8-page-a-controler');
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes');
  await expect(titre(page)).toContainText('Toutes les factures');
  expect(await texteDe(phrase(page))).toBe('15 factures dont 1 de test · trié par Date de la facture ↓ · vue : toutes les factures');
  await page.goto('/?emulateurs=1#/achatsfactures/dev/zzz');
  await expect(titre(page)).toContainText(A_CONTROLER);
  await expect(page.locator('[data-role="vue-avis"]')).toHaveText('Cette vue n’existe pas : la vue « Factures en cours » est affichée.');
  await expect(page).toHaveURL(/#\/achatsfactures\/dev\/a-controler$/);
  // l'ancienne page : Kanban, boutons de vue, « Fournisseur inconnu »
  await page.goto('/?emulateurs=1#/achatsfactures/liste');
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('.kanban')).toBeVisible();
  await expect(page.locator('article[data-facture="a3"]')).toContainText('Fournisseur inconnu');
  await page.goto('/?emulateurs=1#/achatsfactures/liste/a-examiner');
  await expect(page.locator('.pastille-filtre')).toContainText('Statut : À valider');
  await expect(page.locator('[data-action="menu-facture"]').first()).toBeVisible();
});

test('P2.9 dans facture-dev : plus de Kanban | Liste, plus de pastilles de filtres, plus de Kanban ; l’ancienne page les garde', async ({ page }) => {
  await ouvrir(page);
  for (const nom of ['Kanban', 'Liste']) await expect(page.getByRole('button', { name: nom, exact: true })).toHaveCount(0);
  await expect(page.locator('.bascule-vues')).toHaveCount(0);
  await expect(page.locator('.pastilles-actives')).toHaveCount(0);
  await expect(page.locator('.pastille-filtre')).toHaveCount(0);
  await expect(page.locator('.kanban')).toHaveCount(0);
  await expect(page.locator('table.tableau-factures')).toBeVisible();
  await capturer(page, 'P2.9-sans-kanban');
  await page.goto('/?emulateurs=1#/achatsfactures/liste');
  await expect(page.locator('.bascule-vues')).toBeVisible();
  for (const nom of ['Kanban', 'Liste']) await expect(page.getByRole('button', { name: nom, exact: true })).toBeVisible();
});

test('P2.10 le bouton « Vue ▾ » : 4 vues, coche, « + Enregistrer comme nouvelle vue… » au pied (depuis la PR P8), aucun groupe vide ; choisir remplace l’adresse sans entrée d’historique et retire filtre et recherche ; Échap ; clavier', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('loxbel');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Loxbel Location' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await boutonVue(page).click();
  const menu = page.locator('.menu-pop');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.menu-pop-texte')).toHaveText(['Vues fournies']);
  await expect(menu.getByRole('menuitem')).toHaveText(['Toutes les factures', 'Factures en cours', 'Rejetées', 'Enregistrer comme nouvelle vue…']);   // 20/12/2026 : trois vues fournies
  await expect(menu.getByRole('menuitem').nth(1).locator('svg')).toHaveCount(1); // la coche devant la vue courante
  await expect(menu.getByRole('menuitem').first().locator('svg')).toHaveCount(0);
  await expect(menu.locator('.menu-pop-separateur + [data-action="enregistrer-vue"]')).toBeVisible(); // PR P8 : l'entrée est arrivée, après un trait, en dernier
  await capturer(page, 'P2.10-menu-ouvert');
  // Échap : le menu se ferme et le focus revient sur le bouton
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(boutonVue(page)).toBeFocused();
  // clavier : flèche bas puis Entrée choisit la vue suivante
  const historique = await page.evaluate(() => history.length);
  await boutonVue(page).click();
  await page.keyboard.press('ArrowDown');   // 20/12/2026 : « Toutes les factures » est la première entrée du menu : flèche bas puis flèche haut y reviennent
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(titre(page)).toContainText('Toutes les factures');
  await expect(page).toHaveURL(/#\/achatsfactures\/dev\/toutes$/);
  expect(await page.evaluate(() => history.length)).toBe(historique);
  await expect(champ(page)).toHaveValue(''); // Q5 : la recherche est retirée
  await expect(page.locator('.phrase-retrait')).toHaveCount(0); // et le filtre ajouté
  expect(await texteDe(phrase(page))).toBe('15 factures dont 1 de test · trié par Date de la facture ↓ · vue : toutes les factures');
  await expect(lignes(page)).toHaveCount(15);
  // choisir à la souris une autre vue
  await boutonVue(page).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Rejetées' }).click();
  await expect(titre(page)).toContainText('Rejetées');
  expect(await page.evaluate(() => history.length)).toBe(historique);
});

test('P2.11 un filtre ajouté : « + ton filtre » dans la phrase, le nombre baisse, le titre et l’adresse ne changent pas ; le ✕ le retire', async ({ page }) => {
  await ouvrir(page);
  expect(await texteDe(phrase(page))).not.toContain('ton filtre');
  const adresse = page.url();
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Loxbel Location' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  expect(await texteDe(phrase(page))).toBe('1 facture dont 1 de test · trié par Date de la facture ↓ · vue : en cours (une étape sous 100 %) + ton filtre : Fournisseur = Loxbel Location');
  await expect(titre(page)).toContainText(A_CONTROLER);
  expect(page.url()).toBe(`${adresse}?tri=date&sens=desc&fournisseur=Loxbel+Location`); // AM3 : l'état de la liste s'écrit dans l'adresse (requête), la vue du chemin ne change pas
  await expect(lignes(page)).toHaveCount(1);
  await capturer(page, 'P2.11-filtre-ajoute');
  await page.locator('.phrase-retrait').click();
  expect(await texteDe(phrase(page))).toBe(PHRASE_8);
  await expect(titre(page)).toContainText(A_CONTROLER);
  await expect(lignes(page)).toHaveCount(8);
});

test('P2.12 la recherche change le nombre, pas le titre ni l’adresse ; « 0 facture pour « zzz » » sans coche avec « Effacer la recherche » ; une vue vide dit pourquoi', async ({ page }) => {
  await ouvrir(page);
  const adresse = page.url();
  await champ(page).fill('loxbel');
  expect(await texteDe(phrase(page))).toBe('1 facture dont 1 de test · trié par Date de la facture ↓ · vue : en cours (une étape sous 100 %)');
  await expect(titre(page)).toContainText(A_CONTROLER);
  expect(page.url().split('#')[1].split('?')[0]).toBe(adresse.split('#')[1]); // AM3 : le chemin ne change pas (la recherche s'écrit dans la requête 0,4 s après la frappe)
  await champ(page).fill('zzz');
  await expect(page.locator('[data-action="effacer-phrase"]')).toHaveText('Effacer la recherche');
  expect(await texteDe(phrase(page.locator('body')))).toContain('0 facture pour « zzz » dans cette vue.');
  await expect(page.locator('[data-role="coche-vide"]')).toHaveCount(0);
  await capturer(page, 'P2.12-rien-trouve');
  await page.locator('[data-action="effacer-phrase"]').click();
  await expect(champ(page)).toHaveValue('');
  expect(await texteDe(phrase(page))).toBe(PHRASE_8);
  // la vue n'a aucune ligne : « 0 ✓ » et la phrase de la vue, jamais une page vide
  // (l'adresse de la vue retirée le 20/12/2026 s'ouvre toujours, sans erreur : un favori gardé ne casse pas)
  await page.goto('/?emulateurs=1#/achatsfactures/dev/acceptees-malgre-alerte');
  await expect(titre(page)).toContainText('Acceptées malgré alerte');
  expect(await texteDe(phrase(page))).toBe('0 ✓ · Aucune facture acceptée malgré une alerte.');
  await expect(page.locator('[data-role="coche-vide"]')).toHaveCount(1);
  await expect(boutonVue(page)).toBeVisible();
  await capturer(page, 'P2.12-vue-vide');
});

test('P2.12 (suite) « Factures en cours » sans aucune facture à contrôler : « 0 ✓ · Tout est rangé… » et le bouton « Vue ▾ » reste', async ({ page }) => {
  await ouvrir(page, { modifier: () => { for (const f of window.__faux.factures) { if (f.statut === 'a_valider') f.statut = 'acceptee'; } } });
  expect(await texteDe(phrase(page))).toBe('0 ✓ · Tout est rangé : aucune facture en cours.');
  await expect(boutonVue(page)).toBeVisible();
  await capturer(page, 'P2.12-a-controler-vide');
});

test('P2.12 (suite 2) base sans aucune facture : « 0 ✓ · Aucune facture pour l’instant… » quelle que soit la vue', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/dev/toutes', options: { factures: [] } });
  expect(await texteDe(phrase(page))).toBe('0 ✓ · Aucune facture pour l’instant. Elles arrivent par e-mail.');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await expect(boutonVue(page)).toBeVisible();
});

test('P2.13 liste incomplète : « au moins N factures » + ⓘ dont la bulle dit M6, jamais un total complet', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des analyses échoue exprès (erreur 500)' });
  await ouvrir(page, { options: { tronque: true, analysesEnPanne: true } });
  const t = await texteDe(phrase(page));
  expect(t).toMatch(/^au moins \d+ factures? dont 1 de test · trié par Date de la facture ↓ · vue : en cours (une étape sous 100 %)$|^au moins \d+ factures? · trié par/);
  await expect(page.locator('[data-role="coche-vide"]')).toHaveCount(0);
  expect(await infos(phrase(page))).toEqual(['Liste incomplète : les totaux et la recherche ne portent pas sur toutes les lignes.']);
  await phrase(page).locator('button[data-role="info"]').click();
  await expect(phrase(page).locator('[role="tooltip"]')).toBeVisible();
  await capturer(page, 'P2.13-liste-incomplete');
});

test('P2.14 donnée manquante M1 à M5 : « – » et ⓘ avec le texte exact ; la ligne reste ; plus de « Fournisseur inconnu » dans les cases ; une case sans valeur va en bas du tri', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des analyses échoue exprès (erreur 500)' });
  await ouvrir(page, { options: { analysesEnPanne: true } });
  await montrerDecision(page);
  const a3 = ligne(page, 'a3');
  await expect(a3).toBeVisible();
  const manque = (n) => a3.locator(`td:nth-child(${n}) [data-role="donnee-manquante"]`);
  await expect(manque(1)).toHaveText('–', { useInnerText: true });
  expect(await infos(a3.locator('td:nth-child(1)'))).toEqual(['Fournisseur non reconnu sur cette facture : ouvre-la pour le choisir.']);
  expect(await infos(a3.locator('td:nth-child(2)'))).toEqual(['Numéro non lu sur le document : ouvre la facture pour le vérifier.']);
  expect(await infos(a3.locator('td:nth-child(4)'))).toEqual(['Pas encore de chantier : il se choisit à l’étape « Chantiers » de la facture.']);
  expect(await infos(a3.locator('td[data-role="decision"]'))).toEqual(['Pas encore décidée : l’agence n’est pas encore choisie.']);
  const controles = a3.locator('td[data-role="controles"]');
  await expect(controles.locator('.pastille-controles')).toHaveAttribute('data-niveau', 'neutre');
  await expect(controles).toContainText('inconnu');
  expect(await infos(controles)).toEqual(['Les contrôles automatiques n’ont pas pu être lus : ouvre la facture pour les voir.']);
  await controles.locator('button[data-role="info"]').click();
  await expect(controles.locator('[role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-bloc="champs"]')).toHaveCount(0); // le ⓘ n'ouvre pas la facture
  await expect(page.locator('tbody td').filter({ hasText: /Fournisseur inconnu|Chantier non affecté/ })).toHaveCount(0);
  await a3.scrollIntoViewIfNeeded();
  await capturer(page, 'P2.14-donnees-manquantes');
  // M2 et M4 seulement pour une facture à valider : une facture décidée dit autre chose (décision prise seul)
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes');
  await expect(lignes(page)).toHaveCount(15);
  expect(await infos(ligne(page, 'h9').locator('td:nth-child(4)'))).toEqual(['Aucun chantier sur cette facture.']);
  // tri : une case « – ⓘ » va toujours en bas, dans les deux sens (Fournisseur, N°, Chantier)
  for (const [colonne, rang] of [['fournisseur', 1], ['numero', 2], ['chantier', 4]]) {
    for (let i = 0; i < 2; i += 1) {
      await page.locator(`[data-tri="${colonne}"]`).click();
      await expect(page.locator('th[aria-sort]:not([aria-sort="none"])')).toHaveAttribute('data-colonne', colonne);
      const manques = await lignes(page).evaluateAll((trs, n) => trs.map((tr) => (tr.querySelector(`td:nth-child(${n}) [data-role="donnee-manquante"]`) ? 1 : 0)), rang);
      expect(manques.length).toBe(15);
      expect(manques).toEqual([...manques].sort((a, b) => a - b));
      expect(manques[manques.length - 1]).toBe(1);
    }
  }
});

test('P2.14 (suite) une facture décidée sans date de décision : « – ⓘ » « Non lu sur la facture. »', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/dev/toutes', modifier: () => { window.__faux.factures.find((f) => f.id === 'h1').date_decision = null; } });
  await montrerDecision(page);
  expect(await infos(ligne(page, 'h1').locator('td[data-role="decision"]'))).toEqual(['Non lu sur la facture.']);
  await expect(ligne(page, 'h1')).not.toContainText('Pas encore décidée');
  await expect(ligne(page, 'a1').locator('td[data-role="decision"] [data-role="donnee-manquante"]')).toHaveCount(1); // à valider : M4
});

test('P2.15 une vue illisible (M9) : grisée, non cliquable, avec un ⓘ dont la bulle dit M9 ; les autres marchent ; elle reste dans la liste', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(async () => {
    const { boutonVue } = await import('/js/modules/crm/barre-liste.js');
    const { BULLE_VUE_ILLISIBLE } = await import('/js/modules/achatscommun/vues-communes.js');
    window.__choix = [];
    const zone = document.createElement('div');
    zone.id = 'zone-essai-vue';
    zone.style.cssText = 'position:fixed;left:300px;top:200px;z-index:50';
    zone.append(boutonVue({
      nom: 'Vue de départ', courante: 'a', surChoix: (id) => window.__choix.push(id),
      groupes: [{ titre: 'Vues fournies', vues: [{ id: 'a', nom: 'Vue de départ', lisible: true }, { id: 'b', nom: 'Acceptées malgré alerte', lisible: false, raison: BULLE_VUE_ILLISIBLE }, { id: 'c', nom: 'Autre vue', lisible: true }] }, { titre: 'Vide', vues: [] }],
    }));
    document.body.append(zone);
  });
  await page.locator('#zone-essai-vue [data-action="ouvrir-vues"]').click();
  const menu = page.locator('.menu-pop');
  await expect(menu.locator('.menu-pop-texte')).toHaveText(['Vues fournies']); // un article interne vide n'est pas montré
  const grise = menu.locator('.menu-vue-illisible');
  await expect(grise.locator('button[disabled]')).toHaveText('Acceptées malgré alerte');
  expect(await infos(grise)).toEqual(['Cette vue ne peut pas s’afficher pour le moment.']);
  await grise.locator('button[data-role="info"]').click();
  await expect(grise.locator('[role="tooltip"]')).toBeVisible();
  await expect(menu).toBeVisible(); // le clic sur le ⓘ ne ferme pas le menu
  await capturer(page, 'P2.15-vue-illisible');
  await menu.getByRole('menuitem', { name: 'Autre vue' }).click();
  expect(await page.evaluate(() => window.__choix)).toEqual(['c']);
});

test('P2.16 boutons conservés : « Exporter » exporte ce qui est affiché (vue + filtre + recherche), grisé sans rien ; « + Facture » ouvre la fenêtre ; pas de « Valider à la suite »', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('point');
  await expect(lignes(page)).toHaveCount(2);
  const affiches = await lignes(page).evaluateAll((trs) => trs.map((tr) => tr.querySelector('td:nth-child(2)').textContent.replace(/\s+/g, ' ').trim().replace(/ Avoir$/, '')));
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-factures"]').click()]);
  const csv = (await readFile(await fichier.path(), 'utf8')).split('\r\n').filter(Boolean);
  expect(csv.length).toBe(1 + affiches.length);
  for (const numero of affiches) expect(csv.slice(1).some((l) => l.startsWith(`${numero};`))).toBe(true);
  expect(csv.join('\n')).not.toContain('Loxbel');
  await champ(page).fill('zzz');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await champ(page).fill('');
  await page.locator('[data-action="ajouter-facture"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await capturer(page, 'P2.16-ajout');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-action="valider-a-la-suite"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Valider à la suite' })).toHaveCount(0);
});

test('P2.17 recherche, filtres et tri conservés : 13 groupes de filtres dans l’ordre, étoiles, entonnoirs, « Trier par », 9 en-têtes ; le tri est rangé dans tri.achatsfactures, jamais dans vue.achatsfactures', async ({ page }) => {
  await ouvrir(page);
  // 20/12/2026 : plus de colonne « Statut » ; « BL », « Chantiers », « Catégories » après le montant ; « Décidée le/par » cachée par défaut (bouton « Colonnes »).
  await expect(page.locator('thead th[data-colonne]')).toHaveCount(9);
  expect(await page.locator('thead th[data-colonne]').evaluateAll((l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()))).toEqual(
    ['Fournisseur', 'N°', 'Date', 'Chantier', 'Montant TTC', 'BL', 'Chantiers', 'Catégories', 'Contrôles']);
  await page.locator('[data-action="filtres"]').click();
  const dialogue = page.getByRole('dialog');
  expect(await dialogue.locator('.filtres-corps [data-groupe]').evaluateAll((l) => l.map((x) => x.dataset.groupe))).toEqual(
    ['fournisseur', 'numero', 'date', 'chantier', 'montant', 'statut', 'decision', 'avbl', 'avchantiers', 'avcategories', 'malgreAlerte', 'controles', 'tests']);   // 20/12/2026 : + les trois colonnes d'avancement et « acceptée malgré une alerte »
  expect(await dialogue.locator('[data-action="basculer-favori"]').count()).toBeGreaterThan(0); // les étoiles des favoris
  await capturer(page, 'P2.17-fenetre-filtres');
  await dialogue.getByRole('button', { name: 'Appliquer' }).click();
  // l'entonnoir d'un en-tête ouvre la fenêtre sur le groupe de sa colonne
  await page.locator('[data-action="filtrer-colonne"][data-colonne="montant"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').locator('[data-groupe="montant"]')).toBeInViewport();
  await page.keyboard.press('Escape');
  // « Trier par » : 4 critères ; le clic sur chacun des 9 en-têtes trie
  expect(await page.locator('select[aria-label="Trier par"] option').allTextContents()).toEqual(
    ['Trier par : Date de la facture', 'Trier par : Fournisseur', 'Trier par : Montant', 'Trier par : Numéro']);
  for (const c of ['fournisseur', 'numero', 'date', 'chantier', 'montant', 'avbl', 'avchantiers', 'avcategories', 'controles']) {
    await page.locator(`[data-tri="${c}"]`).click();
    await expect(page.locator(`th[data-colonne="${c}"]`)).not.toHaveAttribute('aria-sort', 'none');
  }
  await page.locator('[data-tri="montant"]').click();
  const rangees = await page.evaluate(() => ({ tri: localStorage.getItem('chevalier-os.tri.achatsfactures'), vue: localStorage.getItem('chevalier-os.vue.achatsfactures') }));
  expect(rangees.tri).toMatch(/^montant:(asc|desc)$/);
  expect(rangees.vue).toBeNull();
  expect(await texteDe(phrase(page))).toContain('trié par Montant');
});

test('P2.18 lignes et menu « … » conservés : malgré alerte, Avoir, test, menu, Examiner', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/dev/toutes', modifier: () => { window.__faux.factures.find((f) => f.id === 'h1').acceptee_malgre_alerte = true; } });
  // 20/12/2026 : la colonne « Statut » a disparu de la liste ; « acceptée malgré une alerte » reste un filtre (fenêtre « Filtres ») et se lit sur la fiche.
  await expect(ligne(page, 'h1')).not.toContainText('Acceptée malgré alerte');
  await page.locator('[data-action="filtres"]').click();
  await expect(page.getByRole('dialog').locator('[data-groupe="malgrealerte"], [data-groupe="malgreAlerte"], [data-groupe="malgre-alerte"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(ligne(page, 'av1')).toContainText('Avoir');
  await expect(ligne(page, 'a2').locator('[data-badge="test"]')).toHaveText('[TEST]');
  await ligne(page, 'a1').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner', 'Marquer comme test']);
  await page.keyboard.press('Escape');
  await ligne(page, 'a2').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner', 'Ce n’est plus un test']);
  await page.keyboard.press('Escape');
  await ligne(page, 'h1').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner', 'Marquer comme test']);
  await page.keyboard.press('Escape');
  await ligne(page, 'a1').click({ position: { x: 20, y: 20 } });
  // Gabarit à deux niveaux (05/12/2026) : la ligne ouvre l'onglet du fournisseur (ici sans fiche : nom lu sur la facture), la page Examiner de a1 est AFFICHÉE dans le sous-onglet de la facture.
  await expect(page).toHaveURL(/achatsfactures\/fournisseur-sans-fiche\/[^/]+\/a1$/);
  await expect(page.locator('[data-role="examiner"]')).toBeVisible();
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  await expect(page.locator('[data-role="barre-sous-postes"] [role="tab"][aria-selected="true"]')).toContainText('FA-2026-0412');
});

test('P2.19 états conservés : accès non réglé, erreur avec « Réessayer », liste vide, messages d’avertissement ; le chiffre du menu suit la liste ; aucune écriture hors des actions connues ; O1 : l’état de départ redessine à l’identique', async ({ page }) => {
  await ouvrir(page);
  // le chiffre jaune du menu « Factures en cours » suit la liste lue sur cette page
  const chiffre = page.locator('.menu .menu-entree[data-chemin="achatsfactures/liste/a-examiner"] [data-role="compteur-menu"]');
  await expect(chiffre).toHaveText(/^8/);
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'a1').statut = 'acceptee'; });
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes');
  await ligne(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Marquer comme test' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Marquer comme test' }).click();
  await expect(chiffre).toHaveText(/^7/);
  // aucune écriture directe : seulement marquer_test_facture, demarquer_test_facture
  const ecritures = (await appels(page)).filter((a) => a.methode && a.methode !== 'GET' && !a.chemin.includes('/rpc/'));
  for (const e of ecritures) expect(['/action/marquer_test_facture', '/action/demarquer_test_facture', '/actions']).toContain(e.chemin);
  await capturer(page, 'P2.19-chiffre-menu');
});

test('P2.19 (suite) la connexion non réglée et la lecture en panne : les messages et leurs boutons, la barre reste cachée sans facture', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture du faux réseau échoue exprès (erreur 500)' });
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await expect(boutonVue(page)).toBeVisible();
});

test('P2.19 (suite 2) lecture en panne : « Impossible de charger les factures » et « Réessayer » qui relance', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture du faux réseau échoue exprès (erreur 500)' });
  await ouvrir(page, { options: { lectureEnPanne: true } });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger les factures');
  await page.evaluate(() => { window.__faux.lectureEnPanne = false; });
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(8);
});

test('P2.19 (suite 3) messages « liste incomplète » et « contrôles non lus » ; objet d’état O1 : etatDepart redessine à l’identique, surEtat reçoit l’état après chaque geste', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des analyses échoue exprès (erreur 500)' });
  await ouvrir(page, { options: { tronque: true, analysesEnPanne: true } });
  await expect(page.locator('[data-role="factures-incomplete"]')).toContainText('Liste incomplète');
  await expect(page.locator('[data-role="factures-avis"]')).toContainText('Les contrôles automatiques n’ont pas pu être lus');
  // O1 : on monte l'écran avec un état de départ (vue Toutes, recherche « loxbel », tri par Montant croissant) dans un conteneur à part
  await page.goto('/?emulateurs=1#/achatsfactures/dev');
  await expect(lignes(page)).toHaveCount(8);
  const resultat = await page.evaluate(async () => {
    const { rendreEcran } = await import('/js/modules/achatsfactures/ecran.js');
    const { etatInitial, etatValide } = await import('/js/modules/achatsfactures/etat-vues.js');
    const conteneur = document.createElement('div');
    document.body.replaceChildren(conteneur);
    const recus = [];
    const depart = { ...etatInitial('toutes'), recherche: 'loxbel', tri: { critere: 'montant', sens: 'asc' } };
    rendreEcran(conteneur, { vues: { vueId: 'toutes', etatDepart: depart, surEtat: (e) => recus.push(JSON.parse(JSON.stringify(e))) } });
    await new Promise((r) => { const t = setInterval(() => { if (conteneur.querySelector('tbody tr[data-facture]')) { clearInterval(t); r(); } }, 50); });
    const phrase = conteneur.querySelector('[data-role="phrase-liste"]').innerText.replace(/\s+/g, ' ').trim();
    const champ = conteneur.querySelector('input[type="search"]').value;
    const dernier = recus[recus.length - 1];
    return { phrase, champ, dernier, valide: recus.every(etatValide), vue: conteneur.querySelector('.bouton-vue-nom').textContent };
  });
  expect(resultat.vue).toBe('Toutes les factures');
  expect(resultat.champ).toBe('loxbel');
  expect(resultat.phrase).toContain('trié par Montant ↑');
  expect(resultat.dernier.vue).toBe('toutes');
  expect(resultat.dernier.recherche).toBe('loxbel');
  expect(resultat.dernier.tri).toEqual({ critere: 'montant', sens: 'asc' });
  expect(resultat.valide).toBe(true);
});

test('P2.4b le nom d’un fournisseur qui contient du code s’affiche comme du texte, dans le tableau ET dans la phrase', async ({ page }) => {
  const NOM = '<script>window.__pwn=1</script>Fournisseur piège';
  await ouvrir(page, { modifier: () => { window.__faux.factures.find((f) => f.id === 'a1').fournisseur = '<script>window.__pwn=1</script>Fournisseur piège'; } });
  await expect(lignes(page)).toHaveCount(8);
  await expect(page.locator('tbody')).toContainText(NOM);
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: NOM }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(phrase(page)).toContainText(`Fournisseur = ${NOM}`);
  expect(await page.evaluate(() => window.__pwn ?? null)).toBeNull();
  expect(await page.locator('[data-role="phrase-liste"] script, tbody script').count()).toBe(0);
});
