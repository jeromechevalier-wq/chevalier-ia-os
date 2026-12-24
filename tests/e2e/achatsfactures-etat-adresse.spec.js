// AM3 (18/12/2026) : l'état de la liste des Factures (vue, tri, filtres, recherche) vit dans l'adresse du navigateur. Un test par critère (le nom commence par son numéro, 6 à 24 du brief),
// ordinateur seulement, une capture par test dans captures/achatsfactures-etat-adresse/ (non commitées). Faux réseau : _faux-reseau-factures-onglets.js (la liste livrée = la page à vues).
// Fournisseurs et factures inventés (tests/_donnees-achatsfactures.js). Aucune capture claire / sombre : l'écran ne change pas de couleur.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cocherFiltre } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-etat-adresse/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const hash = (page) => page.evaluate(() => location.hash);
const lignes = (page) => page.locator('tbody tr[data-facture]');
const phrase = (page) => page.locator('[data-role="phrase-liste"]');
const texteDe = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const champ = (page) => page.getByLabel('Rechercher une facture');
const ids = (page) => lignes(page).evaluateAll((els) => els.map((e) => e.dataset.facture));
const historique = (page) => page.evaluate(() => history.length);
const actifPoste = (page) => page.locator('[data-role="barre-postes"] [role="tab"][aria-selected="true"]');
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);

/** Connecte la personne de test directement sur `route` (adresse avec requête comprise) et attend la liste. `avant` : script d'initialisation (préférences…). */
async function ouvrir(page, route = 'achatsfactures/liste', { options = {}, avant = null, attendreLignes = true } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, ...options });
  if (avant) await page.addInitScript(avant);
  await connecter(page, undefined, { route });
  if (attendreLignes) await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
async function filtrerParFournisseur(page, nom) {
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: nom }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
}

test('6. alias + requête : liste/toutes?tri=montant&sens=desc est remplacée par l’adresse canonique EN GARDANT la requête ; la liste est triée par montant', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste/toutes?tri=montant&sens=desc');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc');
  expect(await texteDe(phrase(page))).toContain('trié par Montant ↓');
  expect((await ids(page))[0]).toBe('a1'); // 1 541,40 € : le plus grand
  await capture(page, '6-alias-avec-requete');
  await page.goto('/?emulateurs=1#/achatsfactures/liste/a-controler?tri=montant&sens=asc');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste/a-examiner?tri=montant&sens=asc');
  await page.goto('/?emulateurs=1#/achatsfactures/dev/toutes?statut=refusee');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/dev/toutes?tri=date&sens=desc&statut=refusee'.replace('dev/toutes', 'liste'));
  await expect(lignes(page)).toHaveCount(3);
});

test('7. préfixe client : une adresse espace/<client>/achatsfactures/liste?… se lit comme sans préfixe (la fonction du routeur est testée en unitaire ; ici, l’adresse nue du module marche encore avec requête)', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?statut=refusee&tri=montant&sens=asc');
  await expect(lignes(page)).toHaveCount(3);
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=asc&statut=refusee');
  await capture(page, '7-requete-lue');
});

test('8. gestes → adresse : trier, filtrer, chercher écrivent l’adresse ; history.length ne bouge jamais', async ({ page }) => {
  await ouvrir(page);
  expect(await hash(page)).toBe('#/achatsfactures/liste'); // état standard : adresse nue
  const avant = await historique(page);
  await page.locator('button.tri[data-tri="montant"]').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc');
  await filtrerParFournisseur(page, 'Loxbel Location');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc&fournisseur=Loxbel+Location');
  await champ(page).fill('l-88');
  await champ(page).press('Enter'); // Entrée : écriture immédiate
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc&fournisseur=Loxbel+Location&q=l-88');
  expect(await historique(page)).toBe(avant);
  await capture(page, '8-liste-filtree');
});

test('9. lien partagé reçu par quelqu’un d’autre (stockage du navigateur entièrement vidé) : mêmes lignes, même ordre, même phrase, même adresse, aucune préférence écrite', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=asc&statut=refusee&statut=acceptee');
  const lu = { ids: await ids(page), phrase: await texteDe(phrase(page)) };
  const adresse = await hash(page);
  await page.evaluate(() => localStorage.setItem('chevalier-os.tri.achatsfactures', 'fournisseur:desc')); // la préférence de la personne n'a aucun poids sur un lien
  // Navigateur « neuf » : on vide tout ce que le navigateur garde (stockages, connexion, cookies), puis on rouvre le lien et on se connecte comme une autre personne arrivant dessus.
  await page.evaluate(async () => {
    localStorage.clear(); sessionStorage.clear();
    await new Promise((ok) => { const q = indexedDB.deleteDatabase('firebaseLocalStorageDb'); q.onsuccess = ok; q.onerror = ok; q.onblocked = ok; });
  });
  await page.context().clearCookies();
  await page.goto('/?emulateurs=1&neuf=1#/'); // un vrai rechargement (la requête change), puis l'ouverture du lien
  await ouvrir(page, adresse.replace(/^#\//, ''));
  expect(await ids(page)).toEqual(lu.ids);
  expect(await texteDe(phrase(page))).toBe(lu.phrase);
  expect(await hash(page)).toBe(adresse);
  expect(await page.evaluate(() => localStorage.getItem('chevalier-os.tri.achatsfactures'))).toBeNull(); // le lien n'écrit rien dans les préférences
  await capture(page, '9-navigateur-neuf');
});

test('10. même fenêtre : coller une autre adresse de la même liste met l’écran à jour', async ({ page }) => {
  await ouvrir(page);
  await expect(lignes(page)).toHaveCount(14);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste?statut=refusee'; });
  await expect(lignes(page)).toHaveCount(3);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste?tri=montant&sens=desc'; });
  await expect(lignes(page)).toHaveCount(14);
  expect((await ids(page))[0]).toBe('a1');
  await capture(page, '10-meme-fenetre');
});

test('11. l’adresse l’emporte sur le tri préféré ; la préférence reste INCHANGÉE ; l’adresse nue (F5) revient au tri préféré et l’adresse le dit', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=desc', { avant: () => { if (!sessionStorage.getItem('__pref_posee')) { localStorage.setItem('chevalier-os.tri.achatsfactures', 'fournisseur:asc'); sessionStorage.setItem('__pref_posee', '1'); } } });
  expect(await texteDe(phrase(page))).toContain('trié par Montant ↓');
  expect(await page.evaluate(() => localStorage.getItem('chevalier-os.tri.achatsfactures'))).toBe('fournisseur:asc');
  await capture(page, '11-adresse-gagne');
  await page.evaluate(() => { history.replaceState(null, '', `${location.pathname}${location.search}#/achatsfactures/liste`); });
  await page.reload();
  await expect(lignes(page).first()).toBeVisible();
  expect(await texteDe(phrase(page))).toContain('trié par Fournisseur ↑');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=fournisseur&sens=asc');
  expect(await page.evaluate(() => localStorage.getItem('chevalier-os.tri.achatsfactures'))).toBe('fournisseur:asc');
});

test('12. rechargement (F5) d’une adresse avec requête : même liste (tri, filtres, recherche)', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=asc&statut=a_valider&q=point');
  const avant = { ids: await ids(page), phrase: await texteDe(phrase(page)) };
  expect(avant.ids.length).toBe(2);
  await page.reload();
  await expect(lignes(page).first()).toBeVisible();
  expect(await ids(page)).toEqual(avant.ids);
  expect(await texteDe(phrase(page))).toBe(avant.phrase);
  await expect(champ(page)).toHaveValue('point');
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=asc&statut=a_valider&q=point');
  await capture(page, '12-rechargement');
});

test('13. adresse partielle (sans tri) : liste filtrée, tri par défaut du logiciel, même si la préférence est un autre tri', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?statut=refusee', { avant: () => localStorage.setItem('chevalier-os.tri.achatsfactures', 'fournisseur:asc') });
  await expect(lignes(page)).toHaveCount(3);
  expect(await texteDe(phrase(page))).toContain('trié par Date de la facture ↓');
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&statut=refusee');
  await capture(page, '13-adresse-partielle');
});

test('14. Retour : liste filtrée et triée → clic sur une facture → Retour du navigateur → même liste, adresse comprise', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=desc&fournisseur=Point+Q+Mat%C3%A9riaux');
  const adresse = await hash(page);
  const avant = await ids(page);
  expect(avant.length).toBe(3);
  await lignes(page).first().locator('td[data-role="date"]').click();
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  expect(await hash(page)).toContain('/achatsfactures/fournisseur/');
  await page.goBack();
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe(adresse);
  expect(await ids(page)).toEqual(avant);
  await capture(page, '14-retour');
});

test('15. « Tout effacer » et « Effacer la recherche » de la phrase (cas « rien trouvé ») : l’adresse perd les réglages concernés, sans entrée d’historique', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=desc&statut=refusee&q=zzzintrouvable', { attendreLignes: false });
  await expect(page.locator('[data-action="effacer-phrase"]')).toHaveText('Tout effacer');
  const avant = await historique(page);
  await page.locator('[data-action="effacer-phrase"]').click();
  await expect(lignes(page)).toHaveCount(14);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc');
  expect(await historique(page)).toBe(avant);
  await champ(page).fill('zzzintrouvable');
  await expect(page.locator('[data-action="effacer-phrase"]')).toHaveText('Effacer la recherche');
  await capture(page, '15-rien-trouve');
  await page.locator('[data-action="effacer-phrase"]').click();
  await expect(champ(page)).toHaveValue('');
  await expect(lignes(page)).toHaveCount(14);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc');
  expect(await historique(page)).toBe(avant);
});

test('16. ✕ d’une pastille de la phrase et « Tout effacer » de la fenêtre Filtres : l’adresse suit', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?statut=refusee&statut=acceptee');
  await expect(lignes(page)).toHaveCount(6);
  await page.locator('.phrase-retrait').first().click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&statut=acceptee');
  await expect(lignes(page)).toHaveCount(3);
  await page.locator('[data-action="filtres"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tout effacer' }).click();
  const appliquer = page.getByRole('dialog').getByRole('button', { name: 'Appliquer' });
  if (await appliquer.isVisible()) await appliquer.click(); // selon l'écran, « Tout effacer » applique tout de suite ou attend « Appliquer »
  await expect(lignes(page)).toHaveCount(14);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await capture(page, '16-fenetre-filtres');
});

test('17. clic sur l’entrée de la liste (adresse NUE) alors que l’adresse porte des réglages : la liste garde son état, filtres non effacés', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=desc&statut=refusee');
  await expect(lignes(page)).toHaveCount(3);
  const lien = entree(page, 'achatsfactures/liste');
  await lien.click();
  await expect(lignes(page).first()).toBeVisible();
  await expect(lignes(page)).toHaveCount(3);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc&statut=refusee');
  await capture(page, '17-clic-entree-liste');
});

test('18. adresse invalide : liste normale, aucune erreur visible, aucune erreur de console (un seul avertissement)', async ({ page }) => {
  const erreurs = []; const avertissements = [];
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); if (m.type() === 'warning') avertissements.push(m.text()); });
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, 'achatsfactures/liste?tri=zzz&sens=haut&statut=inconnu&date_du=2026-02-30');
  await expect(lignes(page)).toHaveCount(14);
  await expect(page.locator('[role="alert"]:visible')).toHaveCount(0);
  expect(erreurs.filter((e) => !/favicon|net::ERR|Failed to load resource/i.test(e))).toEqual([]);
  expect(avertissements.some((a) => a.includes('réglages ignorés'))).toBe(true);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste'); // rien de valable : état standard, adresse nue
  await capture(page, '18-adresse-invalide');
});

test('19. liste vide filtrée : le message actuel, filtres retirables, adresse gardée', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?q=zzzintrouvable', { attendreLignes: false });
  await expect(page.locator('[data-action="effacer-phrase"]').first()).toBeVisible();
  await expect(lignes(page)).toHaveCount(0);
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&q=zzzintrouvable');
  await capture(page, '19-liste-vide-filtree');
  await page.locator('[data-action="effacer-phrase"]').first().click();
  await expect(lignes(page)).toHaveCount(14);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
});

test('20. base inaccessible (lecture impossible) : message actuel, l’adresse REÇUE n’est pas réécrite', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?tri=montant&sens=asc&statut=refusee', { avant: () => { window.__faux.factures = null; }, attendreLignes: false });
  await expect(page.getByText('Impossible de charger les factures')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=asc&statut=refusee');
  await capture(page, '20-base-inaccessible');
});

test('21. vue personnelle : un geste de tri écrit l’adresse de l’état (vue fournie de départ + tri), jamais un nom de vue', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste/a-examiner');
  await page.locator('button.tri[data-tri="fournisseur"]').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste/a-examiner?tri=fournisseur&sens=asc');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('.menu-pop')).toBeVisible();
  await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Toutes les factures', exact: true })).toBeVisible();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Toutes les factures', exact: true }).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=fournisseur&sens=asc'); // le tri est gardé d'une vue à l'autre
  expect(await hash(page)).not.toMatch(/vue=/);
  await capture(page, '21-vue-et-tri');
});

test('22. demande venue d’une fiche chantier (Q6) : adresse nue = la demande s’applique et s’écrit ; adresse avec requête = l’adresse gagne, la demande est oubliée', async ({ page }) => {
  await ouvrir(page, 'achatsfactures/liste?statut=refusee');
  const demande = await page.evaluate(async () => {
    const m = await import('/js/modules/achatscommun/filtre-factures-demande.js');
    m.demanderFiltreFactures({ chantiers: ['Chantier non affecté'] });
    return true;
  });
  expect(demande).toBe(true);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste?tri=montant&sens=desc'; });
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=montant&sens=desc'); // l'adresse a gagné : aucun filtre chantier
  await expect(page.locator('.phrase-retrait')).toHaveCount(0);
  const reste = await page.evaluate(async () => (await import('/js/modules/achatscommun/filtre-factures-demande.js')).prendreFiltreFacturesDemande());
  expect(reste).toBeNull(); // consommée et oubliée
  await page.evaluate(async () => {
    (await import('/js/modules/achatscommun/filtre-factures-demande.js')).demanderFiltreFactures({ chantiers: ['Chantier non affecté'] });
    location.hash = '#/achatsfactures/liste/a-examiner';
  });
  await expect(page.locator('.phrase-retrait').first()).toBeVisible();
  await expect.poll(() => hash(page)).toContain('chantier=Chantier+non+affect');
  await capture(page, '22-demande-q6');
});

test('23. recherche : « q » s’écrit après la dernière frappe, à la sortie du champ et à Entrée ; un clic sur une facture juste après la frappe garde le q et s’ouvre dans le BON onglet ; un clic sur un onglet juste après la frappe n’est pas perdu', async ({ page }) => {
  await ouvrir(page);
  await champ(page).pressSequentially('poi', { delay: 60 });
  expect(await hash(page)).toBe('#/achatsfactures/liste'); // pas encore : 0,4 s après la dernière frappe
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&q=poi');
  await champ(page).fill('point q');
  await page.locator('h1').first().click(); // sortie du champ (le titre ouvre le menu des vues)
  await expect.poll(() => hash(page), { timeout: 300 }).toContain('q=point+q');
  await page.keyboard.press('Escape'); // le menu des vues se referme : menu du module affiché, il est au-dessus de la case « Date » cliquée plus bas
  await expect(page.locator('#menu-vues')).toHaveCount(0);
  await champ(page).fill('point');
  await champ(page).press('Enter'); // Entrée : écriture immédiate
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&q=point');
  await champ(page).fill('point');
  await lignes(page).first().locator('td[data-role="date"]').click(); // clic juste après la frappe : l'écriture en attente part AVANT l'ouverture
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  await expect(actifPoste(page)).toHaveText('Point Q Maté…'); // la facture s'est ouverte dans le bon onglet (celui du fournisseur)
  await page.goBack();
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&q=point');
  await capture(page, '23-recherche');
  // Un clic sur l'onglet du fournisseur juste après une frappe : la barre d'onglets n'est pas reconstruite sous la souris (seule la requête change).
  await champ(page).fill('');
  await champ(page).pressSequentially('po', { delay: 30 });
  await page.locator('[data-role="barre-postes"] [role="tab"]').filter({ hasText: 'Point Q Maté…' }).click();
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  await expect(actifPoste(page)).toHaveText('Point Q Maté…');
});

test('24. l’écriture en attente est annulée quand l’écran est quitté : aucun replaceState d’adresse de la liste après, et la nouvelle page reste en place', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => {
    window.__ecritures = [];
    const origine = history.replaceState.bind(history);
    history.replaceState = (etat, titre, url) => { window.__ecritures.push(String(url)); return origine(etat, titre, url); };
  });
  await champ(page).pressSequentially('abc', { delay: 30 });
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await page.waitForTimeout(900); // bien plus que les 0,4 s de l'anti-rebond
  expect(await hash(page)).toBe('#/crm/accueil');
  const apres = await page.evaluate(() => window.__ecritures.filter((u) => u.includes('achatsfactures')));
  expect(apres).toEqual([]);
});
