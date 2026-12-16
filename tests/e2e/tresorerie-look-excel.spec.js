// Trésorerie, look « façon Excel » (16/12/2026, dessins validés par Jérôme : la feuille en 8 pages et la version A « Excel intégré » des boutons et onglets). Un test par décision (nom : L<n>,
// numéro de la décision du 16/12 dans specs/tresorerie-dgconcept/decisions.md), et les captures de preuve (ordinateur 1440 × 900 et portable 1280 × 800, clair et sombre ; filtre ; cadre défilé).
// Ordinateur seulement (pas de version téléphone). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js. Données inventées. Captures dans tests/e2e/captures/tresorerie-look/
// (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES, previsionDe } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-look/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const capturer = async (page, nom) => { await page.waitForTimeout(150); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const rangees = (page) => page.locator('tr[data-echeance]');
const numeros = (page) => page.locator('td[data-role="numero-ligne"]').allInnerTexts();

/** Le jeu du dessin + un nom très long, une ligne payée le 12/11, et assez de lignes pour remplir l'écran. */
const JEU = () => [
  ...LIGNES(),
  ligne({ nom: 'Entreprise de terrassement et de travaux publics du Haut-Var', numero: 'TP-1', date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
  ligne({ nom: 'Société K', numero: 'FA-611', date_echeance: '2026-12-10', date_saisie: '2026-12-10', regle_le: '2026-12-12', moyen: 'prelevement' }),
  ...Array.from({ length: 16 }, (_, i) => ligne({ nom: `Société ${String.fromCharCode(76 + (i % 14))}${i >= 14 ? ' bis' : ''}`, numero: `FA-${700 + i}`, date_echeance: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}`, date_saisie: `2026-12-${String(16 + (i % 14)).padStart(2, '0')}`, moyen: i % 3 ? 'virement' : 'prelevement' })),
];

async function ouvrir(page, { largeur = 1280, hauteur = 800, theme = 'sombre', lignes = JEU(), ...options } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes, ...options });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}
/** PR C : la liste « <vue> ▾ » remplace les 8 boutons de filtre. */
async function choisirVue(page, nom) {
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${nom}`) }).first().click();
  await expect(page.locator('[data-action="ouvrir-vues"]')).toContainText(nom);
}
const releveFenetre = (page) => page.evaluate(() => {
  const c = document.querySelector('.feuille-excel-cadre');
  const b = (sel) => document.querySelector(sel)?.getBoundingClientRect();
  return {
    defileEnTravers: c.scrollWidth > c.clientWidth + 1, hauteurFenetre: window.innerHeight, pageEnTravers: document.documentElement.scrollWidth > window.innerWidth,
    barre: b('.page-tresorerie .tresorerie-barre'), legende: b('[data-role="legende"]'), cadre: c.getBoundingClientRect(), onglets: b('[data-role="onglets-barre"]'), etat: b('[data-role="barre-etat"]'), outils: b('.page-tresorerie .page-actions'), fenetre: b('[data-role="fenetre"]'),
    nom: document.querySelector('th[data-colonne="nom"]').getBoundingClientRect().width,
  };
});

test('L1 colonne figée visible : fond teinté (voile par-dessus la couleur de la ligne), trait épais de 3 px, ombre seulement une fois défilé', async ({ page }) => {
  await ouvrir(page, { largeur: 900 });
  const nom = page.locator('tr[data-echeance] td.feuille-excel-figee').first();
  expect(await nom.evaluate((td) => getComputedStyle(td).backgroundImage), 'voile teinté sur la colonne figée').toMatch(/linear-gradient/);
  expect(await page.locator('tr[data-echeance] td[data-role="date"]').first().evaluate((td) => getComputedStyle(td).backgroundImage), 'pas de voile ailleurs').toBe('none');
  expect(await nom.evaluate((td) => getComputedStyle(td, '::before').width)).toBe('3px');
  expect(await nom.evaluate((td) => getComputedStyle(td, '::before').boxShadow), 'pas d\'ombre tant que le cadre n\'a pas défilé').toBe('none');
  await page.evaluate(() => { const c = document.querySelector('.feuille-excel-cadre'); c.scrollLeft = c.scrollWidth; });
  await expect(page.locator('.feuille-excel-cadre')).toHaveClass(/feuille-excel-cadre--defile/);
  expect(await nom.evaluate((td) => getComputedStyle(td, '::before').boxShadow), 'ombre douce une fois défilé').not.toBe('none');
  await capturer(page, 'L1-cadre-defile-ombre-900-sombre');
});

test('L2 numéros de ligne comme Excel : 1 à N ; un filtre garde les numéros d\'origine (ils sautent, en bleu) ; « À payer en retard » et « Sans date » ont leur propre numérotation', async ({ page }) => {
  await ouvrir(page);
  const n = await rangees(page).count();
  expect(await numeros(page)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
  await expect(page.locator('table.feuille-excel')).not.toHaveClass(/feuille-excel--numeros-filtres/);
  const noir = await page.locator('td[data-role="numero-ligne"]').first().evaluate((td) => getComputedStyle(td).color);
  // Vue « À payer en décembre 26 » : les numéros d'origine restent, ils sautent et passent en bleu.
  await choisirVue(page, 'À payer en décembre 26');
  const apres = (await numeros(page)).map(Number);
  expect(apres.length).toBeLessThan(n);
  expect(apres.some((x, i) => i > 0 && x - apres[i - 1] > 1), 'les numéros sautent').toBe(true);
  await expect(page.locator('table.feuille-excel')).toHaveClass(/feuille-excel--numeros-filtres/);
  const bleu = await page.locator('td[data-role="numero-ligne"]').first().evaluate((td) => getComputedStyle(td).color);
  expect(bleu, 'en bleu tant que le filtre est actif').toBe('rgb(31, 95, 191)');
  expect(bleu).not.toBe(noir);
  // « Tout » : 1 à N, plus de bleu.
  await choisirVue(page, 'Tout');
  expect(await numeros(page)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
  // Filtre « RÉGLÉ PAR » : pareil.
  await page.locator('[data-role="entonnoir"]').click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « PREL », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'PREL' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(page.locator('[data-role="fenetre-colonne"]')).toHaveCount(0);
  const prel = (await numeros(page)).map(Number);
  expect(prel.length).toBeLessThan(n);
  expect(prel[0]).toBeGreaterThan(1);
  await expect(page.locator('table.feuille-excel')).toHaveClass(/feuille-excel--numeros-filtres/);
  await capturer(page, 'L2-filtre-numeros-bleus-1280-sombre');
  if (await page.locator('[data-role="filtres-groupes"]').count() && !(await page.locator('[data-role="liste-filtres"]').count())) await page.locator('[data-role="filtres-groupes"]').click();   // A14 : pastilles regroupées en « N filtres ▾ » quand elles ne tiennent pas au bout de la rangée
  await page.locator('[data-role="pastille-par"]').click();
  // Vue « À payer en retard » : sa propre numérotation de 1 à N, en noir.
  await choisirVue(page, 'À payer en retard');
  const retard = await numeros(page);
  expect(retard).toEqual(Array.from({ length: retard.length }, (_, i) => String(i + 1)));
  await expect(page.locator('table.feuille-excel')).not.toHaveClass(/feuille-excel--numeros-filtres/);
  // La colonne des numéros est figée à l'extrême gauche (à côté de la colonne des noms).
  const [num, nom, cadre] = await page.evaluate(() => [document.querySelector('td[data-role="numero-ligne"]'), document.querySelector('td.feuille-excel-figee'), document.querySelector('.feuille-excel-cadre')].map((e) => e.getBoundingClientRect().left));
  expect(Math.abs(num - cadre)).toBeLessThanOrEqual(2);
  expect(nom).toBeGreaterThan(num + 20);
});

for (const [largeur, hauteur] of [[1280, 800], [1440, 900]]) {
  test(`L3 + L8 à ${largeur} × ${hauteur} : tout tient sans défilement en travers, la colonne des noms est étroite, et toute la fenêtre (barre « Filtrer », feuille, onglets, barre d'état) tient à l'écran`, async ({ page }) => {
    await ouvrir(page, { largeur, hauteur });
    const r = await releveFenetre(page);
    expect(r.defileEnTravers, 'aucun défilement en travers dans la feuille').toBe(false);
    expect(r.pageEnTravers, 'la page ne défile pas en travers').toBe(false);
    expect(r.nom, 'la 1re colonne est plus étroite qu\'avant (240 px)').toBeLessThanOrEqual(180);
    expect(r.etat.bottom, 'la barre d\'état est visible sans faire défiler la page').toBeLessThanOrEqual(r.hauteurFenetre);
    expect(r.onglets.bottom).toBeLessThanOrEqual(r.etat.top + 1);
    // Ordre (PR C, dessin « écran complet ») : la barre des listes (recherche, Filtres ; dessous, pastilles et légende), puis la fenêtre (feuille, onglets collés dessous, barre d'état tout en bas) ; les boutons
    // d'action (« ⬇ <fichier> », « + Ajouter ▾ ») au-dessus, hors de la fenêtre.
    // La légende est sur la ligne des pastilles, sous la recherche (hauteur fixe : un filtre ne fait pas bouger la feuille).
    expect(r.legende.top).toBeGreaterThanOrEqual(r.barre.top);
    expect(r.barre.bottom).toBeLessThanOrEqual(r.fenetre.top + 1);
    expect(Math.abs(r.cadre.bottom - r.onglets.top)).toBeLessThanOrEqual(2);
    expect(r.outils.bottom).toBeLessThan(r.fenetre.top);
    // Un nom trop long : sur 2 lignes au plus, coupé avec « … », le nom entier au survol.
    const long = page.locator('[data-role="lien-societe"]', { hasText: 'Entreprise de terrassement' });
    await expect(long).toHaveAttribute('title', 'Entreprise de terrassement et de travaux publics du Haut-Var');
    const lignesTexte = await long.evaluate((b) => Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)));
    expect(lignesTexte).toBeLessThanOrEqual(2);
    for (const theme of ['sombre', 'clair']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await capturer(page, `L3-ecran-${largeur}x${hauteur}-${theme}`);
    }
  });
}

test('L4 « ÉTAT » et « RÉGLÉ LE » réunis à l\'écran (« PAYÉ le 03/12/26 », « IMPAYÉ » sans date) ; l\'impression garde 2 colonnes', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('tr[data-echeance]', { hasText: 'FA-404' }).locator('td[data-role="etat"]')).toContainText('PAYÉ le 03/12/26');
  await expect(page.locator('th[data-colonne="regleLe"]')).toBeHidden();
  await expect(page.locator('th[data-colonne="etatRegle"]')).toHaveText('ÉTAT');
  await page.locator('button[data-mois="2026-09"]').click();
  await expect(page.locator('tr[data-etat="impaye"] td[data-role="etat"]').first()).toHaveText('IMPAYÉ');
  await page.locator('button[data-mois="2026-12"]').click();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; document.body.classList.add('impression-tresorerie'); });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('th[data-colonne="etat"]')).toBeVisible();
  await expect(page.locator('th[data-colonne="regleLe"]')).toBeVisible();
  await expect(page.locator('tr[data-echeance]', { hasText: 'FA-404' }).locator('td[data-role="regle-le-imprime"]')).toHaveText('03/12/26');
  await expect(page.locator('tr[data-echeance]', { hasText: 'FA-404' }).locator('td[data-role="etat-imprime"]')).toHaveText('PAYÉ');
  await capturer(page, 'L4-impression-clair');
});

// PR C (16/12/2026) : l'onglet PRÉVISION est retiré du tableau (la page « Solde à venir » a son adresse et son entrée de menu, PR A) ; les onglets des mois restent dessous, au même dessin.
test('L10 plus d\'onglet PRÉVISION : le dernier onglet est un mois ; les onglets restent dessous, au même dessin', async ({ page }) => {
  const lignes = JEU();
  await ouvrir(page, { lignes, prevision: previsionDe(lignes, { saisie: null }) });
  await expect(page.locator('[data-role="onglet-prevision"]')).toHaveCount(0);
  await expect(page.locator('[data-role="onglets"] button').last()).toHaveAttribute('data-mois', /^\d{4}-\d{2}$/);
  await expect(page.locator('[data-role="onglets-barre"]')).toBeVisible();
  await capturer(page, 'L10-onglets-1280-sombre');
});

test('L5 + L9 « RÉGLÉ PAR » : bouton carré ▾ bien visible dans l\'en-tête ; filtre actif = entonnoir + en-tête teinté + étiquette « Réglé par : VIR ✕ » sous la recherche (le ✕ enlève le filtre)', async ({ page }) => {
  await ouvrir(page);
  const th = page.locator('th[data-colonne="par"]');
  await expect(th).toContainText('RÉGLÉ PAR');
  const bouton = th.locator('[data-role="entonnoir"]');
  const boite = await bouton.boundingBox();
  expect(boite.width).toBeGreaterThanOrEqual(16);
  expect(Math.abs(boite.width - boite.height)).toBeLessThanOrEqual(1);   // carré
  expect(await bouton.evaluate((b) => getComputedStyle(b).borderTopStyle)).toBe('solid');
  const fondAvant = await th.evaluate((e) => getComputedStyle(e).backgroundColor);
  await bouton.click();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="tout-selectionner"]').uncheck();   // A14 : la fenêtre commune (toutes les valeurs cochées au départ) : on garde la seule « VIR », puis « OK »
  await page.locator('[data-role="fenetre-colonne"]').locator('label', { hasText: 'VIR' }).locator('input').check();
  await page.locator('[data-role="fenetre-colonne"]').locator('[data-role="ok-filtre-colonne"]').click();
  await expect(page.locator('[data-role="fenetre-colonne"]')).toHaveCount(0);
  await expect(th).toHaveClass(/feuille-excel-th-filtre--actif/);
  expect(await th.evaluate((e) => getComputedStyle(e).backgroundColor), 'en-tête teinté').not.toBe(fondAvant);
  await expect(bouton).toHaveAttribute('aria-label', /filtre actif/);
  const pastille = page.locator('[data-role="zone-pastilles"] [data-role="pastille-par"]');
  if (await page.locator('[data-role="filtres-groupes"]').count() && !(await page.locator('[data-role="liste-filtres"]').count())) await page.locator('[data-role="filtres-groupes"]').click();   // A14 : pastilles regroupées en « N filtres ▾ » quand elles ne tiennent pas au bout de la rangée
  await expect(pastille).toHaveText(/Réglé par : VIR/);
  await capturer(page, 'L9-filtre-regle-par-1280-sombre');
  await pastille.click();
  await expect(pastille).toHaveCount(0);
  await expect(th).not.toHaveClass(/feuille-excel-th-filtre--actif/);
});

test('L6 la légende des couleurs est au-dessus de la feuille, chaque couleur avec son mot', async ({ page }) => {
  await ouvrir(page);
  const legende = page.locator('[data-role="legende"]');
  await expect(legende.locator('li')).toHaveText(['IMPAYÉ (date passée)', 'à payer', 'PAYÉ / ENCAISSÉ', 'à encaisser', 'DÉLÉGATION']);
  const [l, f] = await Promise.all([legende.boundingBox(), page.locator('[data-role="fenetre"]').boundingBox()]);
  expect(l.y + l.height).toBeLessThanOrEqual(f.y);
  // Les pastilles ont les mêmes fonds que les lignes.
  const memes = await page.evaluate(() => ['paye', 'a_recevoir', 'delegation'].map((e) => getComputedStyle(document.querySelector(`.tresorerie-legende-${e}`)).backgroundColor === getComputedStyle(document.querySelector(`tr[data-etat="${e}"] td[data-role="montant"]`)).backgroundColor));
  expect(memes).toEqual([true, true, true]);
});

test('L7 case manquante : « – » seul, le ⓘ apparaît au survol de la case et reste atteignable au clavier ; ailleurs (Sociétés), le ⓘ ne change pas', async ({ page }) => {
  await ouvrir(page, { societes: [{ id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0, derniere_activite: null }], fournisseursLibres: [] });
  const caseH = page.locator('tr[data-echeance]', { hasText: 'Société H' }).locator('td[data-role="echeance"]');
  const info = caseH.locator('.bouton-info');
  await page.mouse.move(5, 5);
  expect(await info.evaluate((b) => getComputedStyle(b).opacity)).toBe('0');
  await expect(caseH).toContainText('–');
  await caseH.hover();
  await expect.poll(() => info.evaluate((b) => getComputedStyle(b).opacity)).toBe('1');
  await page.mouse.move(5, 5);
  await info.focus();
  await expect.poll(() => info.evaluate((b) => getComputedStyle(b).opacity)).toBe('1');
  await expect(caseH.locator('[data-role="bulle-info"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/tresorerie/societes'; });   // PR C : le lien « Sociétés » du titre est retiré (il est dans le menu de gauche, PR A)
  await expect(page.locator('table.feuille-excel tr[data-societe]').first()).toBeVisible();
  await expect(page.locator('table.feuille-excel')).toHaveCount(1);
  await expect(page.locator('table.feuille-excel')).not.toHaveClass(/feuille-excel--info-au-survol/);
  await expect(page.locator('table.feuille-excel tr[data-societe] [data-role="donnee-manquante"] .bouton-info').first()).toHaveCSS('opacity', '1');   // « – ⓘ » commun, inchangé
});

test('L8 version A : plus de bandeau rouge ; les retards : un rond rouge sur « À payer en retard » dans la liste des vues (PR C) ; « Délégation » cliquable dans la barre d\'état', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-role="bandeau"]')).toHaveCount(0);
  await page.locator('[data-action="ouvrir-vues"]').click();
  const rond = page.locator('#menu-vues [data-vue="en_retard"] [data-role="rond"]');
  await expect(rond).toHaveText(/\d+/);
  // Le rouge des retards est celui du thème (--retard).
  expect(await rond.evaluate((e) => { const t = document.createElement('i'); t.style.backgroundColor = 'var(--retard)'; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return getComputedStyle(e).backgroundColor === c; })).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-role="barre-etat"] [data-role="lien-retirees"]')).toBeVisible();
  await expect(page.locator('[data-role="barre-etat"] [data-role="nb-lignes"]')).toHaveText(/\d+ factures/);
  await page.locator('[data-role="barre-etat"] [data-role="total-delegation"]').click();
  await expect(page.locator('[data-action="ouvrir-vues"]')).toContainText('Délégation (payée par les clients)');
  await expect(page.locator('[data-role="nb-lignes"]')).toHaveText(/1 sur \d+ factures/);
  // Les flèches ‹ › des onglets font défiler la bande.
  const bande = page.locator('[data-role="onglets"]');
  await bande.evaluate((b) => { b.scrollLeft = 0; });
  const avant = await bande.evaluate((b) => b.scrollLeft);
  const peut = await bande.evaluate((b) => b.scrollWidth > b.clientWidth + 1);
  await page.locator('[data-role="onglets-droite"]').click();
  if (peut) await expect.poll(() => bande.evaluate((b) => b.scrollLeft)).toBeGreaterThan(avant);
  await expect(page.locator('[data-role="onglets"] button').last()).toHaveAttribute('data-mois', /^\d{4}-\d{2}$/);   // PR C : plus d'onglet PRÉVISION au bout des mois
});
