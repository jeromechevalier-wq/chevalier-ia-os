// 24/12/2026 : une seule étape « 3 · Chantier » dans la fiche d'une facture : le chantier puis la catégorie, au même endroit. Un test par critère (le nom commence par son numéro, EC-E1 à EC-E14).
// Aucun réseau réel : faux réseau de l'étape (_faux-affectation.js). Données inventées (dépôt public). Ordinateur seulement, 1 400 px de large (mesures EC-E9).
// Captures seulement si CAPTURES_DOSSIER est donné (jamais commitées).
import { test, expect, attendreCalme } from './outils.js';
import { factures, CHANTIERS, A, B, LIGNES, ouvrirFiche, ronds, etape, caseFacture, caseBon, quoiFacture, quoiBon, ouvrirEtape, choisir, affectations, suitLeDessus, ligneDuPdf, casesDeLigne } from './_faux-affectation.js';

const DOSSIER = process.env.CAPTURES_DOSSIER;
async function capturer(page, nom, { haut = null, hauteur = 900 } = {}) {
  if (!DOSSIER) return;
  await page.setViewportSize({ width: 1400, height: hauteur });
  if (haut) await haut.evaluate((el) => { el.style.scrollMarginTop = '190px'; el.scrollIntoView({ block: 'start' }); });
  await attendreCalme(page, 300, 4000);
  await page.screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled' });
}
const C = CHANTIERS[2].id;
const lien = (endroit, texte, o = {}) => ({ case_code: 'chantier', endroit, texte_lu: texte, ...o });
const LIENS = () => ({ af1: [lien('bon:8812', 'CHANTIER A'), lien('bon:8813', 'Dépôt', { retenable: false }), lien('bon:8817', 'chantier b')], af2: [] });
const PROPOSES = { af1: [{ bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: A, source: 'nom' }, { bon_numero: '8813', chantier_lu: 'Dépôt', chantier_propose_id: null, raison: 'depot' }] };
let ordre = 10;
const ou = (niveau, cle, reponse, o = {}) => ({ facture_id: 'af1', question: 'ou', niveau, bon_numero: niveau === 'bon' ? cle : null, ligne_id: niveau === 'ligne' ? cle : null, ordre: (ordre += 1), reponse, chantier_id: null, origine: 'personne', cree_par: 'personne@exemple.test', ...o });
const quoi = (niveau, cle, categorie, o = {}) => ({ ...ou(niveau, cle, 'categorie', o), question: 'quoi', categorie });
const deuxBons = () => factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, bons: f.extraction.bons.slice(0, 2) } } : f));

/** Ouvre la fiche à 1 400 px, puis l'étape. `liensIa` : la base avec une étoile par case. */
async function ouvrir(page, id = 'af1', o = {}) {
  await ouvrirFiche(page, id, { liensIa: LIENS(), agencesPosees: true, ...o });
  await page.setViewportSize({ width: 1400, height: 900 });
  await ouvrirEtape(page);
}
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const rangLigne = (page, id) => etape(page).locator(`tr[data-etape-cle="ligne:${id}"]`);
const detailler = (page, n) => rangBon(page, n).locator('[data-role="detailler"]').click();
const menu = (page) => page.locator('[data-role="menu-case"]');
const zoneGrisee = (page, endroit) => endroit.locator('.etape-zone-grisee');

test('EC-E1 la barre : Contrôles, Bons de livraison, « 3 · Chantier », Comptes ; plus aucun rond, titre ni bloc « Catégories »', async ({ page }) => {
  await ouvrir(page);
  await expect(ronds(page).locator('[data-rond]')).toHaveCount(4);
  expect(await ronds(page).locator('[data-rond]').evaluateAll((l) => l.map((e) => e.dataset.rond))).toEqual(['controles', 'bons', 'chantiers', 'comptes']);
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toHaveText(/^\s*3 · Chantier 0 %$/);
  await expect(ronds(page)).not.toContainText('Catégories');
  await expect(etape(page).locator('h2')).toHaveText('Les lignes · étape Chantier');
  await expect(etape(page).locator('[data-role="meme-endroit"]')).toHaveText('Chantier et catégorie au même endroit · 5 bons');
  await expect(etape(page)).not.toContainText('proposition'); // « N bons · M propositions » n'est plus dit par cette étape
  await expect(page.locator('[data-bloc="etape-categories"]')).toHaveCount(0);
});

test('EC-E2 à chaque endroit, le chantier au-dessus et la catégorie dessous ; la touche Tab suit cet ordre ; l’en-tête dit « Chantier · Catégorie »', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [ou('facture', null, 'chantier', { chantier_id: A })] });
  await detailler(page, '8812');
  // 27/12/2026 : l'étape n'ajoute aucune colonne : les titres sont ceux du tableau « Les lignes » (ceux du PDF), les cases disent leur nom (« Chantier », « Catégorie »).
  await expect(etape(page).locator('[data-role="titres-colonnes"]')).toHaveCount(0);
  await expect(etape(page).locator('table.tableau-lignes thead')).toContainText('Désignation');
  const endroits = [[caseFacture(page), quoiFacture(page)], [caseBon(page, '8812'), quoiBon(page, '8812')], [rangLigne(page, 'af1-l1').locator('[data-role="case-ou"]'), rangLigne(page, 'af1-l1').locator('[data-role="case-quoi"]')]];
  for (const [chantier, categorie] of endroits) {
    const [b1, b2] = [await chantier.boundingBox(), await categorie.boundingBox()];
    expect(b2.y).toBeGreaterThanOrEqual(b1.y + b1.height);
    expect(Math.abs(b1.x - b2.x)).toBeLessThan(1);
    await chantier.focus();
    // Entre les deux cases : au plus l'étoile du chantier, si elle se règle. La suivante est la catégorie du MÊME endroit.
    for (let i = 0; i < 2 && !(await categorie.evaluate((e) => e === document.activeElement)); i += 1) await page.keyboard.press('Tab');
    await expect(categorie).toBeFocused();
  }
  // Les mots sont à gauche des cases ; le bouton « Déplier » est sur la ligne du titre.
  const mots = await rangBon(page, '8812').locator('.etape-rangee-nom').evaluateAll((l) => l.map((e) => e.textContent));
  expect(mots).toEqual(['Chantier', 'Catégorie']);
  const [titre, detail, boite] = [await rangBon(page, '8812').locator('[data-role="titre-bon"]').boundingBox(), await rangBon(page, '8812').locator('[data-role="detailler"]').boundingBox(), await caseBon(page, '8812').boundingBox()];
  expect(Math.abs((titre.y + titre.height / 2) - (detail.y + detail.height / 2))).toBeLessThan(3);
  expect(detail.x + detail.width).toBeLessThanOrEqual(boite.x); // à gauche, à côté du titre ; les cases à droite
  await capturer(page, '04-bon-detaille', { haut: rangBon(page, '8812') });
});

test('EC-E3 pas de chantier : la catégorie est grisée, sa phrase se lit (survol et lecteur d’écran), un clic n’ouvre rien ; chantier proposé pas encore validé : l’autre phrase', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: deuxBons(), propositions: PROPOSES });
  await expect(quoiFacture(page)).toBeDisabled();
  await expect(quoiFacture(page)).toHaveText(/À choisir/);
  const facture = zoneGrisee(page, etape(page).locator('[data-role="toute-la-facture"]'));
  await expect(facture).toHaveAttribute('title', 'Choisis d\'abord le chantier.');
  await expect(facture.locator('.sr-only')).toHaveText('Choisis d\'abord le chantier.');
  await expect(etape(page).locator('[data-role="toute-la-facture"] [data-role="categorie-grisee"]')).toHaveText('grisée : choisis d\'abord le chantier');
  // La bulle se montre vraiment : sous la souris, l'élément touché est la zone qui porte la phrase (jamais le bouton désactivé, qui l'avalerait).
  await quoiFacture(page).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await attendreCalme(page, 200, 2000);
  const b = await quoiFacture(page).boundingBox();
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[title]')?.title, [b.x + b.width / 2, b.y + b.height / 2])).toBe('Choisis d\'abord le chantier.');
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(menu(page)).toHaveCount(0);
  // Un chantier proposé, pas encore validé.
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await expect(quoiBon(page, '8812')).toBeDisabled();
  await expect(zoneGrisee(page, rangBon(page, '8812'))).toHaveAttribute('title', 'Valide d\'abord le chantier proposé (coche verte).');
  await expect(rangBon(page, '8812').locator('[data-role="categorie-grisee"]')).toHaveText('grisée : valide d\'abord le chantier proposé');
  await quoiBon(page, '8812').click({ force: true });
  await expect(menu(page)).toHaveCount(0);
  await expect(zoneGrisee(page, rangBon(page, '8813'))).toHaveAttribute('title', 'Choisis d\'abord le chantier.');
  await capturer(page, '02-propose-grisee', { haut: etape(page), hauteur: 1100 });
  // La coche verte : la catégorie s'ouvre.
  await rangBon(page, '8812').locator('[data-action="valider-case"]').click();
  await expect(quoiBon(page, '8812')).toBeEnabled();
  expect(await affectations(page)).toHaveLength(1);
});

test('EC-E3b une case grisée qui a déjà une valeur l’affiche ; ligne partagée : grisée tant qu’une part est à choisir', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [quoi('bon', '8812', 'outils'), ou('ligne', 'af1-l4', 'partage', { parts: [{ ou: 'stock', quantite: 3 }, { ou: 'stock', quantite: 3 }] })] });
  await expect(quoiBon(page, '8812')).toHaveText(/Outils/);
  await expect(quoiBon(page, '8812')).toBeDisabled();
  await detailler(page, '8813');
  await expect(rangLigne(page, 'af1-l4').locator('[data-role="case-quoi"]')).toBeDisabled(); // son partage est à refaire
  await expect(zoneGrisee(page, rangLigne(page, 'af1-l4'))).toHaveAttribute('title', 'Choisis d\'abord le chantier.');
});

test('EC-E4 le chantier choisi, la catégorie s’ouvre ; « Matériaux » s’enregistre tout de suite, un seul appel, « validée par toi »', async ({ page }) => {
  await ouvrir(page);
  await choisir(page, caseBon(page, '8813'), 'chantier B');
  await expect(quoiBon(page, '8813')).toBeEnabled();
  await expect(rangBon(page, '8813').locator('.etape-zone-grisee')).toHaveCount(0);
  await choisir(page, quoiBon(page, '8813'), 'Matériaux');
  await expect(quoiBon(page, '8813')).toHaveText(/Matériaux/);
  await expect(rangBon(page, '8813').locator('[data-role="rangee-quoi"] [data-role="etiquette-etat"]')).toHaveText('validée par toi');
  const gestes = await affectations(page);
  expect(gestes.map((g) => [g.question, g.niveau, g.bon_numero, g.reponse, g.chantier_id ?? g.categorie, g.ordre_vu])).toEqual([['ou', 'bon', '8813', 'chantier', B, null], ['quoi', 'bon', '8813', 'categorie', 'materiaux', null]]);
  // Chaque question garde son ordre : changer encore les deux ne donne jamais « a changé ».
  await choisir(page, caseBon(page, '8813'), 'chantier C');
  await choisir(page, quoiBon(page, '8813'), 'Outils');
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveCount(0);
  await expect(quoiBon(page, '8813')).toHaveText(/Outils/);
});

test('EC-E5 changer le chantier d’un bon garde sa catégorie', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [ou('bon', '8812', 'chantier', { chantier_id: A }), quoi('bon', '8812', 'materiaux')] });
  await choisir(page, caseBon(page, '8812'), 'chantier C');
  await expect(caseBon(page, '8812')).toHaveText(/chantier C/);
  await expect(quoiBon(page, '8812')).toHaveText(/Matériaux/);
  await suitLeDessus(page, 'af1-l1'); // la ligne suit son bon : rien sous elle
  expect((await affectations(page)).map((g) => g.question)).toEqual(['ou']);
});

test('EC-E6 une ligne en « Autres » sous un bon « Matériaux » : le bon passe en « Fournitures », la ligne reste « Autres » ; elle seule montre sa liste, les autres disent « comme le bon »', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [ou('bon', '8812', 'chantier', { chantier_id: A }), quoi('bon', '8812', 'materiaux'), quoi('ligne', 'af1-l2', 'autres')] });
  const livraison = rangLigne(page, 'af1-l2');
  await expect(rangBon(page, '8812').locator('[data-role="lignes-differentes"]')).toHaveText(' · 1 ligne différente');
  await expect(livraison.locator('[data-role="case-quoi"]')).toHaveText(/Autres/);
  await expect(livraison.locator('[data-role="case-ou"]')).toHaveCount(0); // seulement la liste où elle diffère
  await expect(livraison.locator('[data-role="garde"]')).toHaveText('chantier A (comme le bon)');
  await expect(livraison.locator('[data-role="categorie-propre"]')).toHaveText('catégorie propre à cette ligne · validée par toi');
  await suitLeDessus(page, 'af1-l1');
  await suitLeDessus(page, 'af1-l3');
  await capturer(page, '03-ligne-differente', { haut: rangBon(page, '8812') });
  await choisir(page, quoiBon(page, '8812'), 'Fournitures');
  await expect(livraison.locator('[data-role="case-quoi"]')).toHaveText(/Autres/);
  await suitLeDessus(page, 'af1-l1');
  await expect(quoiBon(page, '8812')).toHaveText(/Fournitures/);
  await expect(etape(page).locator('tr[data-role="rang-etape"] [data-role="case-quoi"]')).toHaveCount(1);
  // « Déplier » : les deux cases de toutes les lignes du bon ; « Replier » les retire sans rien perdre.
  await detailler(page, '8812');
  for (const id of ['af1-l1', 'af1-l2', 'af1-l3']) await expect(rangLigne(page, id).locator('[data-role="case-ou"], [data-role="case-quoi"]')).toHaveCount(2);
  await detailler(page, '8812');
  await expect(livraison.locator('[data-role="case-quoi"]')).toHaveText(/Autres/);
  // « Comme le bon » : la ligne suit de nouveau.
  await choisir(page, livraison.locator('[data-role="case-quoi"]'), 'Comme le bon (Fournitures)');
  await suitLeDessus(page, 'af1-l2');
  await expect(rangBon(page, '8812').locator('[data-role="lignes-differentes"]')).toHaveCount(0);
  // Une ligne avec son propre CHANTIER montre seulement cette liste, et garde la catégorie du bon.
  await detailler(page, '8812');
  await choisir(page, rangLigne(page, 'af1-l3').locator('[data-role="case-ou"]'), 'Stock');
  await detailler(page, '8812');
  await expect(rangLigne(page, 'af1-l3').locator('[data-role="case-quoi"]')).toHaveCount(0);
  await expect(rangLigne(page, 'af1-l3').locator('[data-role="garde"]')).toHaveText('Fournitures (comme le bon)');
  await expect(rangLigne(page, 'af1-l3').locator('[data-role="chantier-propre"]')).toHaveText('chantier propre à cette ligne');
});

test('EC-E7 bon en « Aucun chantier » : pas de catégorie à choisir ; bon en « Stock » : catégorie à choisir', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: deuxBons(), endroits: [ou('bon', '8812', 'stock'), ou('bon', '8813', 'aucun')] });
  await expect(quoiBon(page, '8812')).toBeEnabled();
  await expect(quoiBon(page, '8812')).toHaveAttribute('data-style', 'afaire');
  await expect(quoiBon(page, '8813')).toBeDisabled();
  await expect(zoneGrisee(page, rangBon(page, '8813'))).toHaveAttribute('title', /^Sans catégorie : cette ligne va sur « Aucun chantier »/);
  await suitLeDessus(page, 'af1-l4');
  await expect(caseBon(page, '8813')).toHaveText(/Aucun chantier/);
  await capturer(page, '06-stock-et-aucun', { haut: rangBon(page, '8812'), hauteur: 1000 });
  await detailler(page, '8813');
  await expect(rangLigne(page, 'af1-l4').locator('[data-role="case-quoi"]')).toHaveCount(0);
  await expect(rangLigne(page, 'af1-l4').locator('[data-role="sans-categorie"] [data-role="bulle-info"]')).toHaveText(/^Sans catégorie/);
  await choisir(page, quoiBon(page, '8812'), 'Outils');
  await expect(quoiBon(page, '8812')).toHaveText(/Outils/);
});

test('EC-E8 le mot « tâche » n’est nulle part dans l’étape : ni texte, ni bulle, ni libellé lu à voix haute', async ({ page }) => {
  await ouvrir(page, 'af1', { propositions: PROPOSES, endroits: [ou('bon', '8813', 'chantier', { chantier_id: A })] });
  await detailler(page, '8813');
  await quoiBon(page, '8813').click();
  const tout = await page.locator('[data-role="etape-ronds"], [data-bloc="etape-chantiers"]').evaluateAll((l) => l.map((e) => `${e.textContent} ${[...e.querySelectorAll('*')].flatMap((x) => ['title', 'aria-label', 'placeholder', 'aria-description'].map((a) => x.getAttribute(a) ?? '')).join(' ')}`).join(' '));
  expect(tout).toContain('Catégorie');
  expect(tout).not.toMatch(/t[âa]che/i);
});

test('EC-E9 dans la fenêtre du dessin (1 401 px) : nom de la ligne 127 px au moins, PDF 516 px, cases 240 px (250 avec leurs marges) ; les colonnes sont celles du tableau « Les lignes » et rien ne glisse quand un texte change', async ({ page }) => {
  await ouvrir(page, 'af1', { propositions: PROPOSES });
  // La fenêtre du dessin : 1 401 px, menu ouvert, PDF de 516 px. Le PDF se règle aussi sur la HAUTEUR libre (« --pdf-utile »), qui peut changer un peu d'une machine à l'autre :
  // 988 px sur le Mac, quelques pixels d'écart ailleurs. La hauteur est donc ajustée jusqu'à la feuille du dessin (jamais de plus de 40 px), puis TOUT est mesuré là. Une fenêtre plus haute
  // agrandit le PDF et ramène le tableau à son plancher d'avant (507 px) : le nom garde alors 115 px, exactement comme avant le 24/12/2026 (218 + 78 + 96 = 250 + 56 + 86).
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'elargi'); // le menu du module est affiché d'office
  const pdf = page.locator('.pdf-zone canvas').first();
  // La feuille et, si la machine en dessine une, la barre de défilement qui prend sa place à côté.
  const largeurPdf = async () => (await pdf.boundingBox()).width + await page.locator('[data-role="pdf-defilement"]').first().evaluate((e) => e.offsetWidth - e.clientWidth - 2 * e.clientLeft);
  const colonnePdf = () => page.locator('.examiner-pdf').evaluate((e) => e.getBoundingClientRect().width);
  let hauteur = 988;
  for (let essai = 0; essai < 4; essai += 1) {
    await page.setViewportSize({ width: 1401, height: hauteur });
    await attendreCalme(page, 300, 4000);
    await expect(pdf).toBeVisible();
    const reste = 572 - await colonnePdf(); // la colonne qui porte cette feuille dans le dessin : 572 px, jamais plus large (1 px de hauteur = 0,71 px de largeur)
    if (reste >= 0 && reste < 0.72) break;
    hauteur += Math.floor(reste * 1.4142);
  }
  expect(Math.abs(hauteur - 988), `hauteur retenue : ${hauteur} px`).toBeLessThanOrEqual(40);
  // 27/12/2026 : plus de colonne « Chantier · Catégorie » : les colonnes sont celles du PDF (leur largeur suit leur contenu, comme à l'étape « Contrôles ») ; la zone des cases garde ses 240 px (les 250 d'avant, moins les marges de la cellule).
  const mesures = () => etape(page).evaluate((bloc) => { const w = (e) => Math.round(e.getBoundingClientRect().width); const colonnes = [...bloc.querySelectorAll('tr.etape-ligne[data-etape-cle="ligne:af1-l1"] > td')].map(w); return { nom: colonnes[1], colonnes, cases: w(bloc.querySelector('tr[data-bon="8812"] .etape-rangee-case')) }; });
  const m = await mesures();
  expect(m).toMatchObject({ cases: 240 });
  expect(m.nom).toBeGreaterThanOrEqual(127);
  expect(Math.abs(Math.round(await largeurPdf()) - 516), JSON.stringify({ hauteur, colonne: await colonnePdf(), feuille: (await pdf.boundingBox()).width, avecBarre: await largeurPdf() })).toBeLessThanOrEqual(1); // au pixel d'arrondi près
  // Dans la zone des cases : liste 162, coche 32, étoile 34 ; les bords gauches et les étoiles alignés, avec les cases des lignes.
  const bon = rangBon(page, '8812');
  const [liste, coche, etoile] = [await caseBon(page, '8812').boundingBox(), await bon.locator('.coche-valider').boundingBox(), await bon.locator('[data-role="etoile-lien"]').boundingBox()];
  expect([liste.width, coche.width, etoile.width].map(Math.round)).toEqual([162, 32, 34]);
  await detailler(page, '8812');
  const xs = await etape(page).locator('[data-role="case-ou"], [data-role="case-quoi"]').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(1);
  const etoiles = await etape(page).locator('[data-role="etoile-lien"], [data-role="etoile-categorie"]').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().right)));
  expect(new Set(etoiles).size).toBe(1);
  await page.setViewportSize({ width: 1401, height: hauteur });
  await attendreCalme(page, 300, 4000);
  await choisir(page, caseBon(page, '8812'), 'Stock');
  expect(await mesures()).toEqual(m);
  // Une fenêtre haute : jamais moins que les 115 px d'avant.
  await page.setViewportSize({ width: 1401, height: 1300 });
  await attendreCalme(page, 300, 4000);
  expect((await mesures()).nom).toBeGreaterThanOrEqual(115);
});

// CONNU (24/12/2026) : « 123 456,78 € » dépasse la place de sa colonne de 86 px de quelques pixels, sans être coupé ni toucher le texte voisin. La police n'est pas rétrécie ; la largeur est à décider.
test('EC-E9b un montant à cinq chiffres tient dans sa colonne ; à six chiffres il dépasse un peu, mais se lit en entier, sur une seule ligne, sans recouvrir le texte voisin', async ({ page }) => {
  const montants = [123456.78, 12345.67];
  await ouvrir(page, 'af2', { lignes: { ...LIGNES, af2: LIGNES.af2.map((l, i) => (i < 2 ? { ...l, montant_ht: montants[i], quantite: 1250 } : l)) } });
  await expect(etape(page).locator('tr[data-etape-cle="ligne:af2-l1"] > td.montant').nth(1)).toHaveText(/123\s?456,78/);
  // Le texte lui-même, mesuré : ce qui dépasse de la place utile (la case sans ses marges), et l'espace avant le texte de la case suivante.
  const mesurer = (id) => etape(page).locator(`tr[data-etape-cle="ligne:${id}"]`).evaluate((tr) => {
    const texte = (e) => { const t = document.createRange(); t.selectNodeContents(e); return t; };
    const [, qte, total, suite] = [...tr.children];
    const depasse = (td) => { const c = getComputedStyle(td); return Math.round((texte(td).getBoundingClientRect().width - (td.getBoundingClientRect().width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight))) * 10) / 10; };
    return { qte: depasse(qte), total: depasse(total), espace: Math.round(texte(suite).getBoundingClientRect().left - texte(total).getBoundingClientRect().right), lignes: new Set([...texte(total).getClientRects()].map((x) => Math.round(x.top))).size };
  });
  const [six, cinq] = [await mesurer('af2-l1'), await mesurer('af2-l2')];
  test.info().annotations.push({ type: 'mesures', description: JSON.stringify({ six, cinq }) });
  await capturer(page, '10-six-chiffres', { haut: etape(page) });
  expect(cinq.qte).toBeLessThanOrEqual(0);
  expect(cinq.total).toBeLessThanOrEqual(0);
  expect(cinq.lignes).toBe(1);
  expect(six.lignes).toBe(1);
  expect(six.espace, JSON.stringify({ six, cinq })).toBeGreaterThanOrEqual(0);
  if (process.env.MESURES) console.log('EC-E9b', JSON.stringify({ six, cinq }));
});

test('EC-E10 le rond : 0 % sans rien, toujours 0 % avec le chantier partout sans catégorie, puis « 100 % ✓ » ; « Aucun chantier » compte comme fait ; pas de montant : « – ⓘ »', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: deuxBons() });
  const rond = ronds(page).locator('[data-rond="chantiers"]');
  await expect(rond).toHaveText(/3 · Chantier 0 %$/);
  await capturer(page, '01-tout-a-choisir', { haut: etape(page), hauteur: 1100 });
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(rond).toHaveText(/3 · Chantier 0 %$/);
  await choisir(page, caseBon(page, '8813'), 'Aucun chantier'); // 2 lignes sur 13
  await expect(rond).toHaveText(/3 · Chantier 15 %$/);
  await choisir(page, quoiFacture(page), 'Matériaux');
  await expect(rond).toHaveText(/3 · Chantier 100 % ✓$/);
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveText('Tout est affecté ✓');
  await capturer(page, '07-tout-fait', { haut: ronds(page), hauteur: 1500 });
});

test('EC-E10b pas de montant lu : « – ⓘ » à côté du rond ; une facture sans ligne a son pourcentage dès que le chantier est choisi', async ({ page }) => {
  await ouvrir(page, 'af6');
  await expect(ronds(page).locator('.etape-rond-groupe', { has: page.locator('[data-rond="chantiers"]') }).locator('[data-role="bulle-info"]')).toHaveText(/^Pas de montant lu/);
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toHaveText(/3 · Chantier 0 %$/);
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-etat="lignes-vides"]')).toBeVisible();
  await expect(quoiFacture(page)).toBeDisabled();
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toHaveText(/100 % ✓$/);
  await expect(quoiFacture(page)).toBeEnabled(); // elle se choisit, mais ne compte pas
});

test('EC-E11 « Reste : N lignes à choisir » amène à la première case à faire (chantier, sinon catégorie) ; plus de « Suite » ni de « Retour »', async ({ page }) => {
  await ouvrir(page);
  const reste = ronds(page).locator('[data-role="reste"]');
  await expect(reste).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await reste.click();
  await expect(etape(page).locator('tr.etape-surligne')).toHaveCount(1);
  await expect(rangBon(page, '8812')).toHaveClass(/etape-surligne/);
  await expect(rangBon(page, '8812').locator('.etape-surligne-case')).toHaveAttribute('data-role', 'rangee-ou');
  await expect(rangBon(page, '8812')).toBeInViewport();
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(reste).toHaveText('Reste : chantier à choisir sur 13 lignes'); // il manque les catégories
  await reste.click();
  await expect(rangBon(page, '8812').locator('.etape-surligne-case')).toHaveAttribute('data-role', 'rangee-quoi');
  await expect(ronds(page).locator('[data-role="suite"], [data-role="retour"]')).toHaveCount(0);
  await choisir(page, quoiFacture(page), 'Outils');
  await expect(reste).toHaveCount(0);
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveText('Tout est affecté ✓');
});

test('EC-E11b la ligne a son propre chantier mais son bon n’en a pas : « Reste » détaille le bon et montre la catégorie de la ligne (celle du bon est grisée)', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [ou('ligne', 'af1-l1', 'chantier', { chantier_id: A })] });
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(ligneDuPdf(page, 'af1-l1')).toHaveClass(/etape-surligne/);
  await expect(rangLigne(page, 'af1-l1').locator('.etape-surligne-case [data-role="case-quoi"]')).toBeEnabled();
});

test('EC-E12 la première entrée dit ce que la case devient : « À choisir », « Comme la facture (…) », « Comme le bon (…) » ; chantier terminé barré, « terminé », sa bulle ; suspendu : « fermé »', async ({ page }) => {
  const chantiers = [...CHANTIERS, { ...CHANTIERS[4], id: '00000001-0000-4000-8000-0000000000f6', nom: 'chantier F', statut: 'suspendu' }];
  await ouvrir(page, 'af1', { chantiers, endroits: [ou('facture', null, 'chantier', { chantier_id: A }), quoi('facture', null, 'outils'), ou('bon', '8812', 'chantier', { chantier_id: B }), quoi('bon', '8812', 'materiaux')] });
  await detailler(page, '8812');
  await etape(page).locator('tr[data-groupe="autres"] [data-role="detailler"]').click();
  const premiere = async (boite) => { await boite.click(); const t = await menu(page).getByRole('option').first().innerText(); await page.keyboard.press('Escape'); return t.trim(); };
  const l1 = rangLigne(page, 'af1-l1');
  const l13 = rangLigne(page, 'af1-l13');
  expect(await premiere(caseFacture(page))).toBe('À choisir');
  expect(await premiere(quoiFacture(page))).toBe('À choisir');
  expect(await premiere(caseBon(page, '8812'))).toBe('Comme la facture (chantier A)');
  expect(await premiere(quoiBon(page, '8812'))).toBe('Comme la facture (Outils)');
  expect(await premiere(l1.locator('[data-role="case-ou"]'))).toBe('Comme le bon (chantier B)');
  expect(await premiere(l1.locator('[data-role="case-quoi"]'))).toBe('Comme le bon (Matériaux)');
  expect(await premiere(l13.locator('[data-role="case-ou"]'))).toBe('Comme la facture (chantier A)');
  expect(await premiere(l13.locator('[data-role="case-quoi"]'))).toBe('Comme la facture (Outils)');
  // Les chantiers fermés ; la recherche est en haut, dans la liste des chantiers seulement.
  await caseBon(page, '8812').click();
  await expect(menu(page).locator('[data-role="chercher-chantier"]')).toBeFocused();
  const fermes = menu(page).locator('[data-role="entree-fermee"]');
  await expect(fermes).toHaveText(['chantier E terminé', 'chantier F fermé']);
  await expect(fermes.nth(0).locator('s')).toHaveText('chantier E');
  await expect(fermes.nth(0).locator('[title]')).toHaveAttribute('title', 'Ce chantier est terminé : choisis un autre chantier.');
  await expect(fermes.nth(1).locator('[title]')).toHaveCount(0);
  for (const i of [0, 1]) await expect(fermes.nth(i)).toBeDisabled();
  await page.keyboard.press('Escape');
  await l1.locator('[data-role="case-quoi"]').click();
  await expect(menu(page).locator('input')).toHaveCount(0);
  await expect(menu(page).locator('[data-role="entree-categorie"]')).toHaveCount(8);
  await capturer(page, '05-liste-categorie', { hauteur: 1100 });
  await page.keyboard.press('Escape');
  // Vider la catégorie de toute la facture ; reprendre celle de la facture sur un bon.
  await choisir(page, quoiBon(page, '8812'), 'Comme la facture (Outils)');
  await expect(quoiBon(page, '8812')).toHaveAttribute('data-style', 'dessus');
  await choisir(page, quoiFacture(page), 'À choisir');
  await expect(quoiFacture(page)).toHaveAttribute('data-style', 'afaire');
  expect((await affectations(page)).map((g) => [g.question, g.niveau, g.reponse])).toEqual([['quoi', 'bon', 'comme_au_dessus'], ['quoi', 'facture', 'a_choisir']]);
});

test('EC-E13 une facture rangée avant ce changement montre les mêmes chantiers et les mêmes catégories', async ({ page }) => {
  await ouvrir(page, 'af1', { endroits: [ou('facture', null, 'chantier', { chantier_id: A }), quoi('facture', null, 'materiaux'), ou('bon', '8813', 'stock'), quoi('bon', '8817', 'engins'), ou('ligne', 'af1-l8', 'chantier', { chantier_id: C }), quoi('ligne', 'af1-l8', 'locations')] });
  await expect(caseFacture(page)).toHaveText(/chantier A/);
  await expect(quoiFacture(page)).toHaveText(/Matériaux/);
  // Les lignes qui suivent leur bon n'écrivent plus rien : la ligne du bon dit le chantier et la catégorie (27/12/2026).
  for (const id of ['af1-l1', 'af1-l4', 'af1-l6', 'af1-l13']) await suitLeDessus(page, id);
  await expect(caseBon(page, '8812')).toHaveText(/chantier A/);
  await expect(quoiBon(page, '8812')).toHaveText(/Matériaux/);
  await expect(caseBon(page, '8813')).toHaveText(/Stock/);
  await expect(quoiBon(page, '8813')).toHaveText(/Matériaux/);
  await expect(caseBon(page, '8817')).toHaveText(/chantier A/);
  await expect(quoiBon(page, '8817')).toHaveText(/Engins/);
  await expect(rangLigne(page, 'af1-l8').locator('[data-role="case-ou"]')).toHaveText(/chantier C/);
  await expect(rangLigne(page, 'af1-l8').locator('[data-role="case-quoi"]')).toHaveText(/Locations/);
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toHaveText(/100 % ✓$/);
  expect(await affectations(page)).toEqual([]);
});

test('EC-E13b facture sans bon : aucune ligne de titre ajoutée au tableau, les lignes suivent la facture, « Déplier » (à côté de « Toute la facture ») montre les deux cases', async ({ page }) => {
  await ouvrir(page, 'af2', { endroits: [{ ...ou('facture', null, 'chantier', { chantier_id: A }), facture_id: 'af2' }, { ...quoi('ligne', 'af2-l2', 'autres'), facture_id: 'af2' }] });
  await expect(etape(page).locator('[data-role="meme-endroit"]')).toHaveCount(0);
  await suitLeDessus(page, 'af2-l1');
  await expect(etape(page).locator('tr.ligne-bon')).toHaveCount(0);
  await expect(rangLigne(page, 'af2-l2').locator('[data-role="garde"]')).toHaveText('chantier A (comme la facture)');
  await capturer(page, '08-sans-bon', { haut: etape(page), hauteur: 1000 });
  await etape(page).locator('[data-role="toute-la-facture"] [data-role="detailler"]').click();
  await expect(etape(page).locator('tr[data-role="rang-etape"] [data-role="case-ou"]')).toHaveCount(13);
  await expect(etape(page).locator('tr[data-role="rang-etape"] [data-role="case-quoi"]')).toHaveCount(13);
});

test('EC-E14 un refus de la porte s’écrit en haut de l’étape, la case garde sa valeur ; facture rejetée et compte lecteur : tout se lit, rien ne se change', async ({ page }) => {
  const poses = (id) => [{ ...ou('facture', null, 'chantier', { chantier_id: A }), facture_id: id }, { ...quoi('facture', null, 'materiaux'), facture_id: id }];
  await ouvrir(page, 'af1', { endroits: [...poses('af1'), ...poses('af4')] });
  await page.evaluate(() => { window.__faux.refusAffectation = 'Cette facture vient de changer : recharge la page.'; });
  const refus = etape(page).locator('[data-role="erreur-affectation"]');
  await choisir(page, quoiFacture(page), 'Outils');
  await expect(refus).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(refus).toHaveAttribute('role', 'alert');
  expect((await refus.boundingBox()).y).toBeLessThan((await caseFacture(page).boundingBox()).y);
  await expect(quoiFacture(page)).toHaveText(/Matériaux/);
  await choisir(page, caseFacture(page), 'chantier B');
  await expect(refus).toHaveCount(1);
  await expect(caseFacture(page)).toHaveText(/chantier A/);
  await capturer(page, '11-refus');
  // Compte lecteur : les mêmes valeurs, aucune case ne s'ouvre.
  await page.evaluate(async () => { window.__faux.refusAffectation = null; (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await detailler(page, '8812'); // un redessin
  await expect(quoiFacture(page)).toHaveText(/Matériaux/);
  for (const boite of await etape(page).locator('[data-role="case-ou"], [data-role="case-quoi"]').all()) await expect(boite).toBeDisabled();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'admin' }); });
  // Rejetée : les valeurs se lisent, chaque case est désactivée.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af4'; });
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="affectation-bloquee"]')).toBeVisible();
  await expect(caseFacture(page)).toHaveText(/chantier A/);
  await expect(quoiFacture(page)).toHaveText(/Matériaux/);
  for (const boite of await etape(page).locator('[data-role="case-ou"], [data-role="case-quoi"]').all()) await expect(boite).toBeDisabled();
});

test('EC-E14b les lignes n’ont pas pu être lues : l’étape le dit et se fait sur toute la facture ; base sans les étoiles : la même étape avec le réglage par fournisseur', async ({ page }) => {
  await ouvrirFiche(page, 'af3', { liensIa: null, reglesIa: { mode: null } });
  await page.setViewportSize({ width: 1400, height: 900 });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="etoile-lien"], [data-role="etoile-categorie"]')).toHaveCount(0);
  await expect(etape(page).locator('[data-role="ligne-reglage-ia"]')).toBeVisible();
  await choisir(page, caseFacture(page), 'Stock');
  await choisir(page, quoiFacture(page), 'Autres');
  await expect(quoiFacture(page)).toHaveText(/Autres/);
  await expect(etape(page).locator('tr.etape-ligne')).toHaveCount(0);
});

test('EC-3 (écran) un onglet qui gardait l’étape « Catégories » rouvre l’étape Chantier, sans erreur', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await ouvrir(page);
  const ouverte = await page.evaluate(async () => {
    const { creerEtapeChantiers } = await import('/js/modules/achatsfactures/affectation-etape.js');
    const e = creerEtapeChantiers({ donnees: () => ({ lireAffectation: async () => ({ endroits: [], lignes: [], propositions: [], liens: [] }) }), redessiner: () => {}, memoire: { lire: () => 'categories', garder: () => {} } });
    await e.charger({ id: 'af1' });
    const r = [e.etapeOuverte(), e.ouverte()];
    e.arreter();
    return r;
  });
  expect(ouverte).toEqual(['chantiers', true]);
  expect(erreurs).toEqual([]);
});
