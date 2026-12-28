// Règle du propriétaire (23/12/2026), pour tous les écrans : cliquer un bouton ne remonte jamais la page ni un panneau ; et rien ne glisse sur le côté quand on choisit.
// La souris est utilisée pour de vrai (`page.mouse`) : c'est le bouton cliqué, qui a le focus, dont le retrait faisait remonter la page. Données inventées (dépôt public).
import { test, expect, attendreCalme, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { CHANTIERS, ouvrirFiche, ouvrirEtape, etape, choisir, caseBon } from './_faux-affectation.js';

const haut = (page) => page.evaluate(() => Math.round(window.scrollY));
const detailler = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="detailler"]`);
/** Place le bouton au milieu de l'écran, clique à la souris, et rend la position de la page avant et après. */
async function cliquer(page, bouton) {
  await bouton.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await attendreCalme(page, 200, 3000);
  const avant = await haut(page);
  const b = await bouton.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await attendreCalme(page, 300, 4000);
  return { avant, apres: await haut(page) };
}
const memePlace = ({ avant, apres }) => { expect(avant).toBeGreaterThan(100); expect(Math.abs(apres - avant), `${avant} → ${apres}`).toBeLessThanOrEqual(2); };

test('DG1 fiche d’une facture défilée : « Déplier » puis « Replier » d’un bon laissent la page où elle est', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  for (const [n, mot] of [['8812', /^Replier/], ['8820', /^Replier/], ['8820', /^Déplier/], ['8812', /^Déplier/]]) {
    memePlace(await cliquer(page, detailler(page, n)));
    await expect(detailler(page, n)).toHaveText(mot);
  }
});

const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: CHANTIERS[0].id, source: 'nom', raison: null },
  { bon_numero: '8813', chantier_lu: 'Résidence inconnue du bout de la très longue rue', chantier_propose_id: null, source: null, raison: 'inconnu' }] };
/** Bord gauche et largeur de tout ce qui se clique, et des titres de colonnes. */
const colonnes = (page, bloc) => page.locator(`[data-bloc="${bloc}"]`).evaluate((t) => Object.fromEntries([
  ...[...t.querySelectorAll('table.tableau-lignes thead th')].map((e, i) => [`titre ${i}`, e]),
  ...[...t.querySelectorAll('[data-role="case-ou"], [data-role="case-quoi"]')].map((e) => [`case ${e.dataset.cle}`, e]),
  ...[...t.querySelectorAll('[data-role="detailler"]')].map((e) => [`détail ${e.closest('tr').dataset.bon ?? ''}`, e]),
].map(([n, e]) => { const r = e.getBoundingClientRect(); return [n, [Math.round(r.left), Math.round(r.width)]]; })));

for (const largeur of [1240, 1600]) {
  test(`DG2 étape « Chantiers » (${largeur} px) : le texte lu reste à côté de la case dans tous les états et rien ne glisse sur le côté`, async ({ page }) => {
    await ouvrirFiche(page, 'af1', { propositions: LUS });
    await page.setViewportSize({ width: largeur, height: 900 });
    await ouvrirEtape(page);
    const lu = (n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="lu-sans-proposition"]`);
    const phrase = 'Lu sur le bon : « Résidence inconnue du bout de la très longue rue » (aucun chantier de ce nom)';
    await expect(lu('8813')).toHaveText(phrase);
    await attendreCalme(page, 300, 4000);
    const avant = await colonnes(page, 'etape-chantiers');
    if (process.env.CAPTURES_DG) await etape(page).screenshot({ path: `${process.env.CAPTURES_DG}/chantiers-${largeur}-avant.png` });
    for (const choix of ['Aucun chantier', 'chantier B']) {
      await choisir(page, caseBon(page, '8813'), choix);
      await expect(lu('8813')).toHaveText(phrase);
      await attendreCalme(page, 300, 4000);
      expect(await colonnes(page, 'etape-chantiers')).toEqual(avant);
    }
    // Un bon dont le nom lu EST un chantier : après un autre choix, le texte reste, sans parenthèse.
    await choisir(page, caseBon(page, '8812'), 'Aucun chantier');
    await expect(lu('8812')).toHaveText('Lu sur le bon : « CHANTIER A »');
    await cliquer(page, detailler(page, '8820'));
    await expect(detailler(page, '8820')).toHaveText(/^Replier/);
    if (process.env.CAPTURES_DG) await etape(page).screenshot({ path: `${process.env.CAPTURES_DG}/chantiers-${largeur}-apres.png` });
    // Liste de choix unique (23/12/2026) : la case du bon 8812, validée, prend la place de sa coche verte (elle s'élargit) ; elle ne se déplace pas, et rien d'autre ne bouge.
    const apres = await colonnes(page, 'etape-chantiers');
    const { 'case bon:8812': caseAvant, ...reste } = avant;
    expect(apres).toMatchObject(reste);
    expect(apres['case bon:8812'][0]).toBe(caseAvant[0]);
    expect(apres['case bon:8812'][1]).toBeGreaterThanOrEqual(caseAvant[1]);
  });
}

test('DG3 étape « Chantier », la catégorie : un choix ne déplace ni les colonnes ni les listes, et la page reste en place', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [{ facture_id: 'af1', question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ordre: 1, reponse: 'chantier', chantier_id: CHANTIERS[0].id, origine: 'personne' }] });
  await ouvrirEtape(page);
  const bloc = etape(page);
  await attendreCalme(page, 300, 4000);
  const avant = await colonnes(page, 'etape-chantiers');
  const cible = bloc.locator('tr[data-bon="8820"] [data-role="case-quoi"]');
  await cible.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await attendreCalme(page, 200, 3000);
  await cible.click();
  const entree = page.locator('.etape-menu .etape-menu-entree').last();
  await expect(entree).toBeVisible();
  await attendreCalme(page, 200, 3000); // la liste ouverte se montre en entier (elle peut faire défiler un peu)
  const y = await haut(page);
  const b = await entree.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(cible).toHaveAttribute('data-style', 'ici');
  await attendreCalme(page, 300, 4000);
  expect(await colonnes(page, 'etape-chantiers')).toEqual(avant);
  memePlace({ avant: y, apres: await haut(page) });
  // Après la mesure : une capture d'élément fait défiler la page.
  if (process.env.CAPTURES_DG) await bloc.screenshot({ path: `${process.env.CAPTURES_DG}/categories-apres.png` });
});

test('DG4 aide commune `remplir` : redessin en place, « Chargement » puis contenu, panneau qui défile ; un onglet ou un écran quitté ne garde rien', async ({ page }) => {
  await connecter(page);
  const r = await page.evaluate(async () => {
    const { h, remplir } = await import('/js/os/ui.js');
    const image = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 30))));
    const zone = h('div', {}); document.querySelector('#contenu').replaceChildren(zone);
    const lignes = (role) => Array.from({ length: 60 }, (_, i) => h('p', { style: { height: '60px' } }, h('button', { type: 'button', id: `b${i}`, role }, String(i))));
    const essai = async (role, etapes) => { remplir(zone, lignes(role)); window.scrollTo(0, 1500); document.querySelector('#b30').focus({ preventScroll: true }); await etapes(); await image(); return Math.round(window.scrollY); };
    const attente = () => h('div', { class: 'chargement', role: 'status' }, 'Chargement');
    const sorties = {};
    sorties.surPlace = await essai(null, () => remplir(zone, lignes()));
    sorties.chargement = await essai(null, async () => { remplir(zone, attente()); await image(); sorties.pendant = Math.round(window.scrollY); remplir(zone, lignes()); });
    // Le bouton cliqué est un onglet (ou un lien) : on change vraiment d'écran, l'aide ne garde rien.
    const { redessinSurPlace } = await import('/js/os/hauteur-retenue.js');
    await essai('tab', () => { sorties.onglet = redessinSurPlace(zone, [attente()]); });
    await essai(null, () => { sorties.bouton = redessinSurPlace(zone, lignes()); });
    sorties.quitte = await essai(null, async () => { remplir(zone, attente()); await image(); const neuf = h('div', {}, lignes()); zone.replaceWith(neuf); await image(); neuf.replaceWith(zone); });
    const panneau = h('div', { style: { height: '300px', overflow: 'auto' } }, h('div', {})); remplir(zone, panneau);
    const dedans = panneau.firstChild; remplir(dedans, lignes()); panneau.scrollTop = 900; document.querySelector('#b16').focus({ preventScroll: true }); remplir(dedans, lignes()); await image();
    sorties.panneau = panneau.scrollTop;
    return sorties;
  });
  expect(r).toMatchObject({ surPlace: 1500, chargement: 1500, onglet: false, bouton: true, panneau: 900 });
  expect(r.pendant).toBeLessThan(200); // la page est vraiment devenue courte pendant le chargement
  expect(r.quitte).toBeLessThan(200);
});

test('DG5 autre écran, « Tous les articles » : déplier puis replier une ligne laisse la page où elle est', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 420 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables: DONNEES() });
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  const triangle = page.locator('.tableau-arbre [data-deplier]').last();
  await expect(triangle).toBeVisible();
  for (const ouvert of ['true', 'false']) {
    memePlace(await cliquer(page, triangle));
    await expect(triangle).toHaveAttribute('aria-expanded', ouvert);
  }
});
