// L'écran « Bons de livraison » (235, achatsfactures/bons) : menu, liste, recherche, filtres, tri, ouverture de la facture, cas vide et cas d'erreur.
// Faux réseau : _faux-reseau-factures-onglets.js, plus ici la fonction /rest/v1/rpc/bl_liste et la porte /action/saisir_bon_main. Données INVENTÉES (dépôt public). Ordinateur seulement.
// Captures écrites seulement si CAPTURES_BON est donné (dossier hors du dépôt). Chaque titre commence par son critère (spec, §7).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const bon = (n, plus = {}) => ({ bl_recu_id: `b${n}`, recu_le: `2027-01-${String(n).padStart(2, '0')}T08:00:00Z`, numero: `BL 45${String(n).padStart(2, '0')}`, date_bon: `2027-01-${String(n).padStart(2, '0')}`, a_fichier: true, saisi_main: false,
  fournisseur_id: 'fo1', fournisseur: 'Point Q', agence: null, chantier_id: null, chantier: null, montant_ht: null, etat_facture: 'pas_arrivee', facture_id: null, facture_numero: null, nb_factures_liees: 0, nb_factures_a_valider: 0, ...plus });
const BONS = [
  bon(1),
  bon(2, { saisi_main: true, a_fichier: false, agence: 'Agence du Port', chantier_id: 'c1', chantier: 'Maison Exemple', montant_ht: 250, etat_facture: 'liee', facture_id: 'a1', facture_numero: 'FA-100', nb_factures_liees: 1 }),
  bon(3, { fournisseur: 'Négoce Exemple', etat_facture: 'a_valider', facture_id: 'a1', facture_numero: 'FA-100', nb_factures_a_valider: 1 }),
  bon(4, { numero: null, fournisseur: null, fournisseur_id: null, date_bon: null }),
  bon(5, { saisi_main: true, a_fichier: false, fournisseur: 'Négoce Exemple', montant_ht: 1200.5 }),
];
const lignes = (page) => page.locator('table.tableau-bons tbody tr');
const ligne = (page, id) => page.locator(`table.tableau-bons tr[data-bon="${id}"]`);
const ordre = (page) => lignes(page).evaluateAll((l) => l.map((x) => x.dataset.bon));
const compte = (page) => page.locator('[data-role="bons-compte"]');
const sain = (s) => s.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();

/** `o` : { bons, statut (réponse de la fonction : 404, 500), theme, doublons (réponse de bl_liste_doublons, 242 ; absente = base sans 242), statutDoublons } */
async function ouvrir(page, o = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page);
  await page.addInitScript(({ bons, statut, doublons, statutDoublons }) => {
    window.__bonsListe = { bons, statut, lectures: 0, saisis: [] };
    const base = window.__accesBase.fetchImpl;
    const rep = (c, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json', 'Content-Range': Array.isArray(c) ? `0-${Math.max(0, c.length - 1)}/${c.length}` : '0-0/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/rpc/bl_liste') {
        const e = window.__bonsListe;
        e.lectures += 1;
        if (e.statut) return rep({ message: 'inconnu' }, e.statut);
        return rep(e.bons);
      }
      if (u.pathname === '/rest/v1/rpc/bl_liste_doublons') return statutDoublons ? rep({ message: 'inconnu' }, statutDoublons) : rep(doublons);
      if (u.pathname === '/action/saisir_bon_main') {
        const e = window.__bonsListe;
        e.saisis.push(JSON.parse(init.body));
        e.bons = [{ ...e.bons[0], bl_recu_id: 'b-neuf', numero: 'BL 9999', recu_le: '2027-01-30T08:00:00Z', date_bon: '2027-01-30', saisi_main: true, a_fichier: false }, ...e.bons];
        return rep({ ok: true, bl_recu_id: 'b-neuf', avertissements: [] });
      }
      return base(url, init);
    };
  }, { bons: o.bons ?? BONS, statut: o.statut ?? null, doublons: o.doublons ?? [], statutDoublons: o.statutDoublons ?? (o.doublons ? null : 404) });
  await connecter(page, undefined, { route: 'achatsfactures/bons' });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, o.theme === 'clair' ? 'clair' : 'sombre');
  await expect(page.locator('[data-role="bons-liste"]')).toBeVisible();
  await expect(page.locator('[data-role="bons-zone"] [data-etat="chargement"]')).toHaveCount(0);
}
async function capturer(page, nom) {
  if (!process.env.CAPTURES_BON) return;
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${process.env.CAPTURES_BON}/${nom}.png`, animations: 'disabled' });
}

test('B1 le menu Achats a la rubrique « Livraisons », sous « Factures », avec « Bons de livraison » ; l’adresse allume la ligne et ouvre la liste', async ({ page }) => {
  await ouvrir(page);
  if ((await page.locator('.coquille[data-menu="replie"]').count()) > 0) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  const entree = page.locator('.menu .menu-section[data-rubrique="Livraisons"] a.menu-entree[data-chemin="achatsfactures/bons"]');
  await expect(entree).toHaveText('Bons de livraison');
  await expect.poll(() => page.locator('a.menu-entree.actif').evaluateAll((a) => a.map((x) => x.dataset.chemin))).toContain('achatsfactures/bons');
  expect(await page.locator('.menu .menu-section[data-rubrique]').evaluateAll((l) => l.map((x) => x.dataset.rubrique).filter((r) => ['Factures', 'Livraisons', 'Prix'].includes(r)))).toEqual(['Factures', 'Livraisons', 'Prix']);
  await expect(page.locator('.page-bons h1')).toHaveText('Bons de livraison');
  await capturer(page, 'B1-menu-et-liste');
});

for (const theme of ['sombre', 'clair']) {
  test(`B4 B5 B9 la liste : sept colonnes, une ligne par bon, « – ⓘ » avec sa raison, et une seule couleur, l’orange de « à valider » (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    expect(await page.locator('table.tableau-bons thead th').allTextContents()).toEqual(['Fournisseur', 'Numéro du bon', 'Date', 'Agence', 'Chantier', 'Montant HT', 'Facture']);
    await expect(lignes(page)).toHaveCount(5);
    await expect(compte(page)).toHaveText('5 bons');
    expect(await ordre(page)).toEqual(['b5', 'b3', 'b2', 'b1', 'b4']); // la date la plus récente d'abord, le bon sans date à la fin
    const cases = async (id) => (await ligne(page, id).locator('td').allInnerTexts()).map(sain);
    expect(await cases('b2')).toEqual(['Point Q', 'BL 4502', '02/01/2027', 'Agence du Port', 'Maison Exemple', '250,00 €', 'FA-100']);
    expect((await cases('b3')).slice(0, 3)).toEqual(['Négoce Exemple', 'BL 4503', '03/01/2027']);
    await expect(ligne(page, 'b3').locator('[data-role="facture-a-valider"]')).toHaveText('à valider');
    await expect(ligne(page, 'b3').locator('[data-role="facture-a-valider"]')).toHaveClass(/badge-attention/);
    await expect(ligne(page, 'b1').locator('[data-role="facture-pas-arrivee"]')).toHaveText('pas encore arrivée');
    await expect(page.locator('table.tableau-bons .badge')).toHaveCount(1); // couleur seulement s'il y a à faire
    await expect(page.locator('table.tableau-bons .badge-succes, table.tableau-bons .badge-retard')).toHaveCount(0);
    // Un bon scanné : ni agence, ni chantier, ni montant ; la bulle dit pourquoi.
    for (const [role, raison] of [['agence', /ne donne pas l’agence/], ['chantier', /ne donne pas le chantier/], ['montant-ht', /ne donne pas le montant/]]) {
      await expect(ligne(page, 'b1').locator(`td[data-role="${role}"] button`)).toHaveAttribute('aria-label', raison);
    }
    await expect(ligne(page, 'b4').locator('td[data-role="numero"] button')).toHaveAttribute('aria-label', /pas encore lu/);
    await expect(ligne(page, 'b5').locator('td[data-role="agence"] button')).toHaveAttribute('aria-label', /Aucune agence choisie/);
    expect(await page.evaluate(() => window.__bonsListe.lectures)).toBe(1);
    await capturer(page, `B4-liste-${theme}`);
  });
}

test('B6 la recherche et la fenêtre « Filtres » : une pastille par filtre, le compte suit, « Tout effacer » remet tout', async ({ page }) => {
  await ouvrir(page);
  const champ = page.locator('.page-bons input[type="search"]');
  await champ.fill('negoce');
  expect(await ordre(page)).toEqual(['b5', 'b3']);
  await expect(compte(page)).toHaveText('2 sur 5 bons');
  await champ.fill('rien de tel');
  await expect(page.locator('[data-etat="aucun-resultat"]')).toHaveText('Aucun bon de livraison ne correspond.');
  await champ.fill('');
  await page.locator('.page-bons [data-action="filtres"]').click();
  const fenetre = page.locator('.voile-dialogue .dialogue');
  await expect(fenetre.locator('h2')).toHaveText('Filtres');
  await fenetre.locator('[data-groupe="facture"] .liste-a-cases-bouton').click();
  await fenetre.locator('input[type="checkbox"][data-cle="etats"][data-valeur="a_valider"]').check();
  await capturer(page, 'B6-fenetre-filtres');
  await fenetre.locator('input[data-cle="fournisseur"]').fill('négoce');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  expect(await ordre(page)).toEqual(['b3']);
  await expect(page.locator('.pastilles-actives .pastille-filtre')).toHaveText(['Facture : À valider', 'Fournisseur : négoce']);
  await expect(page.locator('.page-bons [data-action="filtres"] .compteur-filtres')).toHaveText('2');
  await capturer(page, 'B6-filtres-poses');
  await page.locator('.pastilles-actives .pastille-retrait').first().click();
  expect(await ordre(page)).toEqual(['b5', 'b3']);
  await page.locator('.page-bons [data-action="filtres"]').click();
  await fenetre.locator('input[data-cle="du"]').fill('2027-01-04');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  expect(await ordre(page)).toEqual(['b5']);
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(lignes(page)).toHaveCount(5);
  await expect(page.locator('.pastilles-actives .pastille-filtre')).toHaveCount(0);
});

test('B7 « Trier par » : fournisseur, montant, facture (« à valider » en tête) ; la flèche inverse le sens', async ({ page }) => {
  await ouvrir(page);
  const tri = page.locator('.page-bons select.champ-tri');
  await tri.selectOption('facture');
  expect((await ordre(page))[0]).toBe('b3');
  await tri.selectOption('montant');
  expect((await ordre(page)).slice(0, 2)).toEqual(['b5', 'b2']);
  await tri.selectOption('fournisseur');
  expect(await ordre(page)).toEqual(['b5', 'b3', 'b2', 'b1', 'b4']);
  await page.locator('.page-bons [data-action="inverser-tri"]').click();
  expect(await ordre(page)).toEqual(['b2', 'b1', 'b5', 'b3', 'b4']); // le bon sans fournisseur reste à la fin
});

test('B10 un clic sur un bon ouvre sa fiche, avec ou sans facture (lot D3 ; avant : la facture, ou rien)', async ({ page }) => {
  await ouvrir(page);
  await expect(ligne(page, 'b1')).toHaveAttribute('aria-label', 'Ouvrir le bon BL 4501');
  await expect(ligne(page, 'b3')).toHaveAttribute('aria-label', 'Ouvrir le bon BL 4503');
  await ligne(page, 'b1').click();
  await expect(page).toHaveURL(/achatsfactures\/bon\/b1$/);
  await page.goBack();
  await ligne(page, 'b3').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/achatsfactures\/bon\/b3$/);
});

test('B11 cas vide : une phrase qui dit d’où viennent les bons, sans barre de liste', async ({ page }) => {
  await ouvrir(page, { bons: [] });
  await expect(page.locator('[data-role="bons-zone"] [data-etat="vide"]')).toHaveText(/Aucun bon de livraison pour l’instant\. Les bons reçus se rangent ici tout seuls/);
  await expect(page.locator('.page-bons input[type="search"]')).toBeHidden();
  await expect(compte(page)).toHaveText('');
  await capturer(page, 'B11-vide');
});

test('B11 cas d’erreur : « Réessayer » relit la liste ; base sans la migration : « pas encore installé »', async ({ page }) => {
  await ouvrir(page, { statut: 500 });
  const carte = page.locator('[data-role="bons-zone"] [data-etat="erreur"]');
  await expect(carte).toContainText('Les bons de livraison n’ont pas pu être lus.');
  await capturer(page, 'B11-erreur');
  await page.evaluate(() => { window.__bonsListe.statut = 404; });
  await carte.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('[data-role="bons-zone"] [data-etat="pas-installe"]')).toHaveText('Cet écran n’est pas encore installé ici.');
  await expect(page.locator('[data-role="bons-zone"] [data-action="reessayer"]')).toHaveCount(0);
});

test('B11 après une panne, « Réessayer » montre la liste dès que la lecture remarche', async ({ page }) => {
  await ouvrir(page, { statut: 500 });
  await page.evaluate(() => { window.__bonsListe.statut = null; });
  await page.locator('[data-role="bons-zone"] [data-etat="erreur"]').getByRole('button', { name: 'Réessayer' }).click();
  await expect(lignes(page)).toHaveCount(5);
  await expect(page.locator('.page-bons input[type="search"]')).toBeVisible();
});

test('B8 plus de 300 bons : 300 lignes dessinées, puis « Afficher 20 bons de plus »', async ({ page }) => {
  await ouvrir(page, { bons: Array.from({ length: 320 }, (_, i) => bon((i % 28) + 1, { bl_recu_id: `g${i}` })) });
  await expect(lignes(page)).toHaveCount(300);
  await expect(compte(page)).toHaveText('320 bons');
  await page.locator('[data-action="afficher-plus"]').click();
  await expect(lignes(page)).toHaveCount(320);
  await expect(page.locator('[data-action="afficher-plus"]')).toHaveCount(0);
});

test('B12 un bon saisi par « + Nouveau » pendant que la liste est ouverte : elle se relit et le montre', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Nouveau', exact: true }).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Bon de livraison', exact: true }).click();
  const fenetre = page.locator('.voile-dialogue .dialogue');
  await expect(fenetre.locator('h2')).toHaveText('Ajouter un bon de livraison');
  await expect(page.locator('[data-role="saisie-main"] [data-etat="chargement"]')).toHaveCount(0);
  await page.locator('#case-fournisseur').click();
  await fenetre.getByRole('option', { name: /Point Q/ }).first().click();
  await page.locator('#case-numero').fill('BL 9999');
  await page.locator('#case-date').fill('2027-01-30');
  await fenetre.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(ligne(page, 'b-neuf')).toBeVisible();
  await expect(compte(page)).toHaveText('6 bons');
  expect(await ordre(page)).toEqual(['b-neuf', 'b5', 'b3', 'b2', 'b1', 'b4']);
  expect(await page.evaluate(() => window.__bonsListe.lectures)).toBe(2);
  await capturer(page, 'B12-apres-saisie');
});

// Bons en double, lot D2 (242) : « Détail des contrôles » et « Rejeté ».
const DOUBLE = [bon(1, { numero: '10000123' }), bon(2, { numero: '10000123' }), bon(3, { etat_facture: 'a_valider', facture_id: 'a1', facture_numero: 'FA-100', nb_factures_a_valider: 1 })];
const EN_DOUBLE = [{ bl_recu_id: 'b1', doublon: 'a_verifier', rejete: false }, { bl_recu_id: 'b2', doublon: 'a_verifier', rejete: false }];
const UN_REJETE = [{ bl_recu_id: 'b2', doublon: null, rejete: true }];

for (const theme of ['sombre', 'clair']) {
  test(`D2-3 deux bons au même numéro : « Détail des contrôles » dit « Doublon possible » en orange sur les deux, sans bouton (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme, bons: DOUBLE, doublons: EN_DOUBLE });
    await expect(page.locator('table.tableau-bons thead th').last()).toHaveText('Détail des contrôles');
    for (const id of ['b1', 'b2']) await expect(ligne(page, id).locator('td[data-role="detail"]')).toHaveText(/À vérifier · Doublon possible : n° 10000123 aussi sur un autre bon/);
    await expect(ligne(page, 'b3').locator('td[data-role="detail"]')).toHaveText('–');
    await expect(page.locator('table.tableau-bons button:not([aria-label])')).toHaveCount(0);
    await capturer(page, `D2-doublon-${theme}`);
  });
  test(`D2-5 un bon rejeté : grisé, « Rejeté » à côté du fournisseur, « – » à la place de la facture ; l’autre redevient normal (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme, bons: DOUBLE, doublons: UN_REJETE });
    await expect(ligne(page, 'b2')).toHaveClass(/bon-rejete/);
    await expect(ligne(page, 'b2').locator('[data-role="rejete"]')).toHaveText('Rejeté');
    await expect(ligne(page, 'b2').locator('[data-role="rejete"]')).toHaveClass(/badge-retard/);
    await expect(ligne(page, 'b2').locator('td[data-role="facture"]')).toHaveText('–');
    await expect(ligne(page, 'b1').locator('td[data-role="detail"]')).toHaveText('–');
    await capturer(page, `D2-rejete-${theme}`);
  });
}

test('D2-10 base sans la 242 : la liste d’avant, sans la colonne ; vérification en panne : la liste reste et le dit', async ({ page }) => {
  await ouvrir(page, { bons: DOUBLE });
  await expect(page.locator('table.tableau-bons thead th')).toHaveCount(7);
  await expect(page.locator('[data-role="doublons-non-lus"]')).toHaveCount(0);
});

test('D2-10 vérification des doublons en erreur : la liste reste, une phrase le dit', async ({ page }) => {
  await ouvrir(page, { bons: DOUBLE, statutDoublons: 500 });
  await expect(lignes(page)).toHaveCount(3);
  await expect(page.locator('[data-role="doublons-non-lus"]')).toHaveText('Les bons en double n’ont pas pu être vérifiés.');
  await capturer(page, 'D2-doublons-non-lus');
});
