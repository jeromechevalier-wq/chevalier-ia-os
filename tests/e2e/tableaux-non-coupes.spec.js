// Aucun tableau coupé à droite (07/12/2026). Un test par point ; ordinateur seulement ; fenêtres de 1000x700 et 1280x800 ; valeurs longues inventées (dépôt public).
//  1 fiche d'une facture (onglet d'un fournisseur) : les 7 colonnes des lignes se lisent sans défiler ; 2 listes ; 3 secours : un tableau impossible à loger défile avec une barre visible.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, attendreCalme, creerPersonne, creerOrganisation, creerAffaire, creerProjet, masquerMenu } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/tableaux-non-coupes/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const TAILLES = [{ width: 1000, height: 700 }, { width: 1280, height: 800 }];
const LONG = 'Plaque de plâtre hydrofuge haute dureté pour locaux très humides, bords amincis, 2600 x 1200 x 13 mm';
const LIGNES = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: `PLQ-HYDRO-2600-${p}`, designation: LONG, quantite: 125, unite: 'plaque', prix_unitaire_ht: 1234.56, remise_pct: 12.5, montant_ht: 135000.45, taux_tva: 20 }));

/** Pour chaque tableau visible de la page : sa boîte ne défile pas et son dernier titre tient dans la boîte ET dans la fenêtre. */
async function aucunTableauCoupe(page) {
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#contenu table')].filter((t) => t.getClientRects().length).flatMap((table) => {
    let boite = table.parentElement;
    const nom = table.className;
    const derniere = table.querySelector('thead tr:last-child th:last-child') ?? table.querySelector('tr > :last-child');
    const droite = derniere.getBoundingClientRect().right;
    const fautes = boite.scrollWidth > boite.clientWidth + 1 ? [`${nom} défile (${boite.scrollWidth} pour ${boite.clientWidth})`] : [];
    for (; boite && boite !== document.body; boite = boite.parentElement) {
      if (getComputedStyle(boite).overflowX !== 'visible' && droite > boite.getBoundingClientRect().right + 1) fautes.push(`${nom} coupé par ${boite.className}`);
    }
    if (droite > document.documentElement.clientWidth + 1) fautes.push(`${nom} dépasse la fenêtre`);
    return fautes;
  }))).toEqual([]);
}

/** Le tableau défile dans son cadre : la dernière colonne se montre en entier en défilant, la page ne bouge pas. */
async function derniereColonneAtteinte(page) {
  const r = await page.locator('#contenu table:visible').first().evaluate((table) => {
    const cadre = table.closest('.zone-tableau');
    cadre.scrollLeft = cadre.scrollWidth;
    return { titre: table.querySelector('thead tr:last-child th:last-child').getBoundingClientRect().right, cadre: cadre.getBoundingClientRect().right, page: document.documentElement.scrollWidth, fenetre: window.innerWidth };
  });
  expect(r.titre).toBeLessThanOrEqual(r.cadre + 1);
  expect(r.cadre).toBeLessThanOrEqual(r.fenetre);
  expect(r.page).toBeLessThanOrEqual(r.fenetre);
}

for (const taille of TAILLES) {
  test(`1 fiche d’une facture à ${taille.width}x${taille.height} : toutes les colonnes des lignes se lisent, les nombres sur une ligne`, async ({ page }) => {
    await page.setViewportSize(taille);
    await ecrireDocument('base_parametres/connexion', FICHE());
    await poserFauxReseau(page, { lignesA1: LIGNES });
    await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1/a1' });
    const table = page.locator('table.tableau-lignes');
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await table.scrollIntoViewIfNeeded();
    await capture(page, `1-facture-${taille.width}`);
    await aucunTableauCoupe(page);
    // Un montant sur plusieurs lignes serait plus haut qu'une ligne de texte.
    // Les cases fautives sont décrites (texte et dimensions) pour être lues dans le journal GitHub.
    const fautives = await table.locator('tbody td.montant').evaluateAll((cases) => cases.flatMap((c) => {
      const r = document.createRange(); r.selectNodeContents(c);
      const rects = [...r.getClientRects()];
      if (new Set(rects.map((x) => Math.round(x.top))).size === 1) return [];
      const boite = c.closest('.zone-tableau');
      return [{ texte: c.textContent, classes: c.className, retourALaLigne: getComputedStyle(c).whiteSpace, largeur: c.getBoundingClientRect().width, hauteur: c.getBoundingClientRect().height,
        boite: `${boite.className} ${boite.scrollWidth}/${boite.clientWidth}`, rectangles: rects.map((x) => `haut ${x.top.toFixed(1)}, largeur ${x.width.toFixed(1)}`) }];
    }));
    expect(fautives, `Montants sur plusieurs lignes : ${JSON.stringify(fautives)}`).toEqual([]);
  });

  test(`2 listes à ${taille.width}x${taille.height} : la dernière colonne est entière (affaires, projets, personnes, organisations, factures)`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(taille);
    await ecrireDocument('base_parametres/connexion', FICHE());
    await poserFauxReseau(page, { toutesAValider: true });
    await creerOrganisation('o1', { nom: 'Société Méridionale de Rénovation et d’Étanchéité des Alpes', ville: 'Saint-Martin-de-Valmoran-les-Alpes', secteur: 'Travaux d’étanchéité', siteWeb: 'www.renovation-etancheite-alpes.example' });
    await creerPersonne('p1', { nom: 'Contact Responsable-Approvisionnements', organisationId: 'o1', ville: 'Saint-Martin-de-Valmoran-les-Alpes', emails: [{ valeur: 'responsable.approvisionnements@renovation-etancheite-alpes.example', libelle: 'travail' }], telephones: [{ valeur: '04 00 00 00 00', libelle: 'travail' }] });
    await creerAffaire('a1', { titre: LONG, montant: 12345678, organisationId: 'o1', personneId: 'p1' });
    await creerProjet('pr1', { titre: LONG, organisationId: 'o1', personneId: 'p1' });
    await connecter(page);
    for (const menu of ['elargi', 'replie']) {
      if (menu === 'replie') await masquerMenu(page);
      await expect(page.locator('.coquille')).toHaveAttribute('data-menu', menu);
      for (const [route, nom] of [['crm/affaires', 'affaires'], ['projets/projets', 'projets'], ['crm/personnes', 'personnes'], ['crm/organisations', 'organisations'], ['achatsfactures/liste', 'factures']]) {
        await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
        await attendreCalme(page);
        const enListe = page.locator('#contenu .bascule-vue[data-vue="liste"]');
        if (await enListe.count()) await enListe.first().click();
        await expect(page.locator('#contenu table tbody tr').first(), nom).toBeVisible();
        await attendreCalme(page);
        await capture(page, `2-${nom}-${taille.width}-${menu}`);
        // Fenêtre de 1000 px, menu affiché : les affaires (8 colonnes) et les factures ne tiennent plus ; le cadre du tableau défile jusqu'à la dernière colonne, jamais la page (règle du 08/12/2026).
        if (menu === 'elargi' && taille.width < 1280) await derniereColonneAtteinte(page);
        else await aucunTableauCoupe(page);
      }
    }
  });
}

// 4 : toute la largeur de l'écran, menu déplié et replié (précision du 07/12/2026).
for (const largeur of [1000, 1280, 1500, 1920]) {
  for (const menu of ['elargi', 'replie']) {
    test(`4 fiche d’une facture à ${largeur} px, menu ${menu} : petites marges, tableau entier, facture lisible`, async ({ page }) => {
      await page.setViewportSize({ width: largeur, height: largeur === 1000 ? 580 : 850 });
      await ecrireDocument('base_parametres/connexion', FICHE());
      await poserFauxReseau(page, { lignesA1: LIGNES, retouches: { a1: { extraction: { lignes_lues: LIGNES.map((l) => l.montant_ht), prix_catalogue: { 1: 1400.5, 2: 1400.5, 3: 1400.5 } } } } });
      await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1/a1' });
      await expect(page.locator('table.tableau-lignes tbody tr')).toHaveCount(3);
      const coquille = page.locator('.coquille');
      if (await coquille.getAttribute('data-menu') !== menu) await page.locator('[data-role="bascule-menu"]').first().click();
      await expect(coquille).toHaveAttribute('data-menu', menu);
      await attendreCalme(page);
      await page.locator('table.tableau-lignes').evaluate((t) => t.scrollIntoView({ block: 'center' }));
      await capture(page, `4-facture-${largeur}-${menu}`);
      await aucunTableauCoupe(page);
      const m = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const contenu = r('#contenu'); const grille = r('[data-role="examiner-grille"]'); const pdf = r('[data-role="colonne-pdf"]');
        return { gauche: grille.left - contenu.left, droite: contenu.right - grille.right, pdf: pdf.width };
      });
      expect(m.gauche).toBeLessThanOrEqual(20);
      expect(m.droite).toBeLessThanOrEqual(20);
      expect(m.pdf).toBeGreaterThanOrEqual(300);
    });
  }
}

test('3 secours : un tableau qui ne peut pas tenir défile avec une barre visible, sa boîte tient dans l’écran', async ({ page }) => {
  await page.setViewportSize(TAILLES[0]);
  await connecter(page);
  await page.evaluate(() => {
    const boite = document.createElement('div');
    boite.className = 'zone-tableau';
    boite.id = 'essai';
    const rang = (balise) => `<tr>${Array.from({ length: 30 }, (_, i) => `<${balise}>${balise === 'td' ? '1 234 567,89 €' : `Colonne ${i}`}</${balise}>`).join('')}</tr>`;
    boite.innerHTML = `<table class="tableau"><thead>${rang('th')}</thead><tbody>${rang('td').repeat(60)}</tbody></table>`;
    document.querySelector('#contenu').prepend(boite);
  });
  const boite = page.locator('#essai');
  await expect(boite).toHaveClass(/tableau-deborde/);
  const mesure = await boite.evaluate((b) => ({ hauteur: b.getBoundingClientRect().height, fenetre: innerHeight, barre: getComputedStyle(b, '::-webkit-scrollbar').height, page: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  expect(mesure.hauteur).toBeLessThan(mesure.fenetre);
  expect(mesure.barre).toBe('12px'); // barre stylée, donc permanente sur Mac (le navigateur de test cache toutes les barres : on lit le style)
  expect(mesure.page).toBeLessThanOrEqual(1);
  await capture(page, '3-secours-barre-visible');
});

// 5 : colonnes sans objet masquées et numéros de bons de livraison (07/12/2026).
const SIMPLES = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: p === 3 ? null : `REF-${p}`, designation: p === 3 ? 'FRAIS FIXE' : `Article fictif ${p}`, quantite: p === 3 ? null : 2, unite: 'u', prix_unitaire_ht: p === 3 ? null : 50, remise_pct: null, montant_ht: p === 3 ? 8 : 100, taux_tva: 20 }));
const LUES = SIMPLES.map((l) => l.montant_ht); // l'empreinte rangée à la lecture
const BONS = [{ type: 'BL', numero: '700101', date: '2026-01-08', commande: null, chantier: 'Villa Orvaline', premiere_ligne: 1, derniere_ligne: 1 }, { type: 'AV', numero: '700102', date: '2026-01-12', commande: null, chantier: null, premiere_ligne: 2, derniere_ligne: 2 }];
async function ouvrirA1(page, options) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1/a1' });
  await expect(page.locator('table.tableau-lignes tbody tr[data-ligne]')).toHaveCount(3);
}
// La dernière colonne (M16) porte le crayon et n'a pas de titre.
const colonnes = (page) => page.locator('table.tableau-lignes thead th:not(.corr-cellule)').allTextContents();

test('5 sans remise et avec un seul taux : ni « Remise » ni « TVA », le taux dit près du total ; les bons en intertitres', async ({ page }) => {
  await ouvrirA1(page, { lignesA1: SIMPLES, retouches: { a1: { extraction: { bons: BONS, lignes_lues: LUES, regle_fournisseur: 'simc' } } } });
  expect(await colonnes(page)).toEqual(['Réf.', 'Désignation', 'Qté', 'Prix unitaire HT', 'Total HT']);
  await expect(page.locator('[data-champ="tva"] .etiquette')).toHaveText('TVA (20 %)');
  await expect(page.locator('tr[data-role="bon"]')).toHaveText(['BL n° 700101 · 08/01 · Chantier : Villa Orvaline', 'Retour n° 700102 · 12/01', 'Autres lignes']);
  await expect(page.locator('[data-role="bl-non-releve"]')).toHaveCount(0);
  await page.locator('table.tableau-lignes').scrollIntoViewIfNeeded();
  await capture(page, '5-bons-et-colonnes-masquees');
});

test('5 deux taux et une remise : les colonnes reviennent ; bons pas relevés : « – » et son ⓘ, pour ce fournisseur seulement', async ({ page }) => {
  await ouvrirA1(page, { lignesA1: SIMPLES.map((l, i) => ({ ...l, remise_pct: i ? null : 5, taux_tva: i ? 20 : 10 })), retouches: { a1: { extraction: { regle_fournisseur: 'simc' } } } });
  expect(await colonnes(page)).toEqual(['Réf.', 'Désignation', 'Qté', 'Prix unitaire HT', 'Remise', 'Total HT', 'TVA']);
  await expect(page.locator('[data-champ="tva"] .etiquette')).toHaveText('TVA');
  await expect(page.locator('[data-role="bl-non-releve"]')).toContainText('Numéros de BL');
  await page.locator('[data-role="bl-non-releve"] button').click();
  await expect(page.getByText('Numéro de BL pas relevé lors de la lecture de cette facture')).toBeVisible();
});

test('5 la facture imprime les deux prix : « Prix un. » et « Prix net » comme sur le PDF, l’éco-contribution montre son montant unitaire, pas de remise calculée', async ({ page }) => {
  const lignes = SIMPLES.map((l, i) => (i === 1 ? { ...l, designation: 'ECO CONTRIBUTION', quantite: null, prix_unitaire_ht: null } : l));
  await ouvrirA1(page, { lignesA1: lignes, retouches: { a1: { extraction: { bons: BONS, lignes_lues: LUES, prix_catalogue: { 1: 62.5 }, eco_unitaires: { 2: 0.14 } } } } });
  expect(await colonnes(page)).toEqual(['Réf.', 'Désignation', 'Qté', 'Prix un. HT', 'Prix net HT', 'Total HT']);
  await expect(page.locator('tr[data-ligne="1"] td[data-role="prix-catalogue"]')).toHaveText(/62,50/);
  await expect(page.locator('tr[data-ligne="2"]')).toContainText('0,14');
  await aucunTableauCoupe(page);
  await page.locator('table.tableau-lignes').scrollIntoViewIfNeeded();
  await capture(page, '5-deux-prix');
});

// B5 (22/12/2026) : un fournisseur dont chaque rangée datée ouvre une livraison sans numéro imprimé, et dont les taxes gardent leur quantité et leur prix imprimés (valeurs inventées).
const LIVRAISONS = [{ type: 'LIV', numero: '08/01 - LIEU EXEMPLE', date: '2026-01-08', commande: null, chantier: 'LIEU EXEMPLE', libelle_chantier: 'Lieu', premiere_ligne: 1, derniere_ligne: 1 },
  { type: 'LIV', numero: '12/01 - AUTRE LIEU', date: '2026-01-12', commande: null, chantier: 'AUTRE LIEU', libelle_chantier: 'Lieu', premiere_ligne: 2, derniere_ligne: 2 }];
test('B5 livraisons sans numéro : « Livraison du jj/mm · Lieu : … » ; taxes : quantité et prix imprimés dans les cases Qté et Prix', async ({ page }) => {
  const lignes = SIMPLES.map((l, i) => (i === 2 ? { ...l, reference_fournisseur: 'TXEX', designation: 'TAXES ESSAI' } : l));
  await ouvrirA1(page, { lignesA1: lignes, retouches: { a1: { extraction: { bons: LIVRAISONS, lignes_lues: LUES, regle_fournisseur: 'durance', frais_imprimes: { 3: { quantite: 4, prix_unitaire_ht: 2 } } } } } });
  await expect(page.locator('tr[data-role="bon"]')).toHaveText(['Livraison du 08/01 · Lieu : LIEU EXEMPLE', 'Livraison du 12/01 · Lieu : AUTRE LIEU', 'Autres lignes']);
  await expect(page.locator('tr[data-ligne="3"] td[data-libelle="Qté"]')).toHaveText('4');
  await expect(page.locator('tr[data-ligne="3"] td[data-libelle="Prix unitaire HT"]')).toContainText('2,00');
  await aucunTableauCoupe(page);
  await page.locator('table.tableau-lignes').scrollIntoViewIfNeeded();
  await capture(page, 'B5-livraisons-et-taxes');
});

test('B5 une ligne de taxe SANS relevé imprimé s’affiche comme avant', async ({ page }) => {
  await ouvrirA1(page, { lignesA1: SIMPLES, retouches: { a1: { extraction: { bons: LIVRAISONS, lignes_lues: LUES, regle_fournisseur: 'durance' } } } });
  await expect(page.locator('tr[data-ligne="3"] td[data-libelle="Qté"]')).not.toHaveText('4');
  await expect(page.locator('tr[data-ligne="3"] td[data-libelle="Prix unitaire HT"]')).not.toContainText('2,00');
});

test('5 autre fournisseur : aucune ligne sur les bons', async ({ page }) => {
  await ouvrirA1(page, { lignesA1: SIMPLES });
  await expect(page.locator('[data-role="bl-non-releve"]')).toHaveCount(0);
  await expect(page.locator('tr[data-role="bon"]')).toHaveCount(0);
});
