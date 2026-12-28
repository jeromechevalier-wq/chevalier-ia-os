// « + Facture » : les deux choix, puis « Je la saisis à la main » (facture sans PDF). Faux réseau : _faux-reseau-factures-onglets.js, plus ici la vue « à réclamer » et la porte
// /action/saisir_facture_main. Données INVENTÉES (dépôt public). Ordinateur seulement. Captures écrites seulement si CAPTURES_SM est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument, creer } from './outils.js';
import { FICHE, https, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const fenetre = (page) => page.locator('.voile-dialogue .dialogue');
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer' });
const appels = (page) => page.evaluate(() => window.__saisies);
const NOUVELLE = '0b6f3c1e-2a4d-4c8e-9f10-1234567890ab';

/** `o` : { vue (false : base sans 121), sans189 (refus du serveur à la sonde), reponse, refus, listesEnPanne, sansFournisseur, supabase, modeTest, theme } */
async function ouvrir(page, o = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ecrireDocument('base_parametres/connexion', o.supabase ? FICHE(https('essai.supabase.co')) : FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page);
  if (o.modeTest) await page.addInitScript(() => localStorage.setItem('chevalier-os.modeTest', '1'));
  await page.addInitScript(({ opt, NOUVELLE }) => {
    const faux = window.__faux;
    window.__saisies = [];
    window.__opt = opt;
    if (opt.sansFournisseur) faux.fournisseurs.length = 0;
    faux.fournisseurs.push(...(opt.sansFournisseur ? [] : [{ id: 'fo2', siren: null, nom: 'Négoce Exemple', statut: 'actif' }]));
    faux.agences.push({ id: 'ag2', fournisseur_id: 'fo2', siret: null, nom_agence: 'Agence de Valmoran', ville: 'Valmoran', actif: true, fusionne_dans: null },
      { id: 'ag3', fournisseur_id: 'fo2', siret: null, nom_agence: 'Agence du Port', ville: 'Valmoran', actif: true, fusionne_dans: null });
    faux.chantiers.push({ id: 'c2', nom: 'Chantier fini', client: null, adresse: null, statut: 'termine', code: 'CH-2', archive: false });
    const base = window.__accesBase.fetchImpl;
    const rep = (c, statut = 200) => new Response(JSON.stringify(c), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/v_factures_a_reclamer') return window.__opt.vue === false ? rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404) : rep([]);
      if (u.pathname === '/rest/v1/rpc/facture_meme_a_trancher') return window.__opt.sans189 ? rep({ code: window.__opt.sans189, message: 'Fonction.' }, window.__opt.sans189 === 'fonction_inconnue' ? 404 : 403) : rep(false);
      if (window.__opt.listesEnPanne && u.pathname === '/rest/v1/fournisseurs' && u.searchParams.get('archive_le')) return rep({ message: 'panne' }, 500);
      if (u.pathname === '/action/saisir_facture_main') {
        window.__saisies.push(JSON.parse(init.body));
        await new Promise((ok) => { setTimeout(ok, 250); });
        if (window.__opt.refus) return rep({ ok: false, ...window.__opt.refus }, 409);
        const corps = window.__saisies.at(-1);
        faux.factures.push({ ...faux.factures[0], id: NOUVELLE, numero: 'MAIN-1', fournisseur_id: corps.fournisseur_id, date_facture: corps.date_facture, montant_ttc: corps.montant_ttc, montant_ht: corps.montant_ht ?? null, montant_tva: null, siret_lu: null, etablissement_id: null, extraction: null, fichier_path: null });
        return rep({ ok: true, facture_id: NOUVELLE, avertissements: [], ...(window.__opt.reponse ?? { compte: true, raison: null, meme_possible: [] }) });
      }
      if (u.pathname === '/action/marquer_test_facture') { window.__marquees = [...(window.__marquees ?? []), JSON.parse(init.body)]; return rep({ ok: true }); }
      return base(url, init);
    };
  }, { opt: o, NOUVELLE });
  await connecter(page, undefined, { route: 'achatsfactures' });
  if (o.theme === 'clair') await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  else await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
const aLaMain = async (page, o) => {
  await ouvrir(page, o);
  await creer(page, 'Facture');
  await fenetre(page).locator('[data-action="saisir-a-la-main"]').click();
  await expect(page.locator('[data-role="saisie-main"] [data-etat="chargement"]')).toHaveCount(0);
};
async function choisir(page, cle, nom) {
  await page.locator(`#case-${cle}`).click();
  await fenetre(page).getByRole('option', { name: nom }).first().click();
}
async function remplir(page, { fournisseur = 'Point Q', date = '2027-01-15', ttc = '12000' } = {}) {
  await choisir(page, 'fournisseur', new RegExp(fournisseur));
  await page.locator('#case-date').fill(date);
  await page.locator('#case-ttc').fill(ttc);
  await page.locator('#case-ttc').press('Tab');
}
async function capturer(page, nom) {
  if (!process.env.CAPTURES_SM) return;
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${process.env.CAPTURES_SM}/${nom}.png`, animations: 'disabled' });
}
const cases = (page) => page.locator('.saisie-grille > [data-bloc]:visible').evaluateAll((l) => l.map((x) => x.dataset.bloc));

test('SM-C1 « + Facture » : le cadre s’ouvre directement, avec le lien de saisie à la main (mots exacts) ; Échap ferme sans rien faire', async ({ page }) => {
  await ouvrir(page);
  await creer(page, 'Facture');
  await expect(fenetre(page).locator('h2')).toHaveText('Ajouter des factures');
  await expect(fenetre(page).locator('[data-role="zone-depot"]')).toBeVisible();
  await expect(fenetre(page).locator('[data-action="saisir-a-la-main"]')).toHaveText('Je n’ai pas encore la facture : la saisir à la main');
  await capturer(page, '1-cadre');
  if (process.env.CAPTURES_AIDE) await fenetre(page).screenshot({ path: `${process.env.CAPTURES_AIDE}/facture-lien.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
});

test('SM-C2 « + Nouveau › Facture » ouvre la même fenêtre au cadre', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Nouveau', exact: true }).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Facture', exact: true }).click();
  await expect(fenetre(page).locator('[data-role="zone-depot"]')).toBeVisible();
});

test('SM-C3 le cadre est un bouton : il a le focus à l’ouverture et « Envoyer » est éteint', async ({ page }) => {
  await ouvrir(page);
  await creer(page, 'Facture');
  await expect(fenetre(page).locator('[data-role="zone-depot"]')).toBeFocused();
  const choix = page.waitForEvent('filechooser');
  // waitForEvent demande au navigateur d'intercepter la fenêtre de fichiers sans attendre sa réponse : sur une machine chargée, « Entrée » peut arriver avant. Cet aller-retour l'attend.
  await page.evaluate(() => 0);
  await page.keyboard.press('Enter');
  await choix;
  await expect(fenetre(page).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
});

for (const [nom, o] of [['base sans la saisie à la main', { vue: false }], ['base sans la 189', { sans189: 'fonction_inconnue' }], ['serveur pas encore à jour', { sans189: 'fonction_refusee' }], ['connexion Supabase', { supabase: true }]]) {
  test(`SM-C4 ${nom} : le cadre sans le lien de saisie`, async ({ page }) => {
    await ouvrir(page, o);
    await creer(page, 'Facture');
    await expect(fenetre(page).locator('[data-role="zone-depot"]')).toBeVisible();
    await expect(page.locator('[data-action="saisir-a-la-main"]')).toHaveCount(0);
  });
}

test('SM-C5 la fenêtre : les cases dans l’ordre, rien d’autre', async ({ page }) => {
  await aLaMain(page);
  await expect(fenetre(page).locator('h2')).toHaveText('Ajouter une facture fournisseur');
  expect(await cases(page)).toEqual(['fournisseur', 'date', 'ttc', 'ht', 'chantier']);
  await expect(fenetre(page).locator('input')).toHaveCount(5);
  await expect(enregistrer(page)).toBeDisabled();
  await remplir(page);
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, '2-une-agence-sans-chantier');
});

test('SM-C6 plusieurs agences : la case apparaît, obligatoire ; changer de fournisseur la vide', async ({ page }) => {
  await aLaMain(page);
  await remplir(page, { fournisseur: 'Négoce' });
  expect(await cases(page)).toEqual(['fournisseur', 'date', 'agence', 'ttc', 'ht', 'chantier']);
  await expect(enregistrer(page)).toBeDisabled();
  await choisir(page, 'agence', /Agence de Valmoran/);
  await expect(enregistrer(page)).toBeEnabled();
  await choisir(page, 'chantier', /Villa Orvaline/);
  await page.locator('#case-ht').fill('10000');
  await page.locator('#case-ht').press('Tab');
  await page.keyboard.press('Escape'); // Tab arrive sur « Chantier » : on referme sa liste avant la photo
  await capturer(page, '4-plusieurs-agences');
  const boite = await fenetre(page).boundingBox();
  expect(boite.y).toBeGreaterThanOrEqual(0);
  expect(boite.y + boite.height).toBeLessThanOrEqual(900);
  await choisir(page, 'fournisseur', /Point Q/);
  expect(await cases(page)).not.toContain('agence');
  await choisir(page, 'fournisseur', /Négoce/);
  await expect(page.locator('#case-agence')).toHaveValue('');
});

test('SM-C7 sans chantier : HT facultatif, vidé à la main, l’appel n’a pas de montant_ht', async ({ page }) => {
  await aLaMain(page);
  await expect(fenetre(page).locator('[data-bloc="ht"] label')).toHaveText('Montant HT (facultatif)');
  await remplir(page);
  await page.locator('#case-ht').fill('');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([{ fournisseur_id: 'fo1', date_facture: '2027-01-15', montant_ttc: 12000 }]);
});

test('SM-C8 chantier choisi et HT vide : étoile, phrase orange, « Enregistrer » grisé, aucun rouge', async ({ page }) => {
  await aLaMain(page);
  await remplir(page);
  await page.locator('#case-ht').fill('');
  await choisir(page, 'chantier', /Villa Orvaline/);
  await expect(fenetre(page).locator('[data-bloc="ht"] label')).toHaveText('Montant HT *');
  const alerte = fenetre(page).locator('[data-alerte="ht"]');
  await expect(alerte).toContainText('Donne le montant HT pour que la facture compte dans le chantier.');
  await expect(enregistrer(page)).toBeDisabled();
  const couleurs = await alerte.evaluate((el) => {
    const temoin = document.body.appendChild(document.createElement('i'));
    temoin.style.color = 'var(--retard)';
    const r = [getComputedStyle(el).color, getComputedStyle(temoin).color];
    temoin.remove();
    return r;
  });
  expect(couleurs[0]).not.toBe(couleurs[1]);
  await expect(page.locator('#case-ttc')).toHaveValue(/12\s000,00\s€/);
  await capturer(page, '3-chantier-ht-vide');
  await page.locator('#case-chantier').locator('..').getByRole('button', { name: 'Effacer' }).click();
  await expect(fenetre(page).locator('[data-bloc="ht"] label')).toHaveText('Montant HT (facultatif)');
  await expect(enregistrer(page)).toBeEnabled();
});

test('SM-C8 un chantier terminé n’est pas proposé', async ({ page }) => {
  await aLaMain(page);
  await page.locator('#case-chantier').click();
  await expect(fenetre(page).getByRole('option')).toHaveCount(1);
});

test('SM-C9 montants refusés : la phrase sous la case, aucun appel', async ({ page }) => {
  await aLaMain(page);
  await remplir(page, { ttc: '0' });
  await expect(fenetre(page).locator('[data-alerte="ttc"]')).toContainText('supérieur à zéro');
  await expect(enregistrer(page)).toBeDisabled();
  await page.locator('#case-ttc').fill('100');
  for (const [ht, phrase] of [['-1', 'ne peut pas être négatif'], ['100,005', 'au plus deux décimales'], ['200', 'ne peut pas dépasser']]) {
    await page.locator('#case-ht').fill(ht);
    await page.locator('#case-ht').press('Tab');
    await expect(fenetre(page).locator('[data-alerte="ht"]')).toContainText(phrase);
    await expect(enregistrer(page)).toBeDisabled();
  }
  expect(await appels(page)).toEqual([]);
});

test('SM-C10 les clés exactes, les montants en nombres, un seul appel après deux clics', async ({ page }) => {
  await aLaMain(page);
  await remplir(page, { fournisseur: 'Négoce' });
  await choisir(page, 'agence', /Agence du Port/);
  await choisir(page, 'chantier', /Villa Orvaline/);
  await page.locator('#case-ht').fill('10 000,00 €');
  await enregistrer(page).dblclick();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([{ fournisseur_id: 'fo2', date_facture: '2027-01-15', montant_ttc: 12000, montant_ht: 10000, chantier_id: 'c1', agence_id: 'ag3' }]);
  await expect(page.locator('.toast')).toContainText('elle compte dès maintenant dans son chantier.');
});

test('SM-C11 refus du serveur : sa phrase, la saisie gardée, la fenêtre ouverte', async ({ page }) => {
  await aLaMain(page, { refus: { code: 'chantier_termine', message: 'Ce chantier est terminé : choisis un autre chantier.' } });
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toHaveText('Ce chantier est terminé : choisis un autre chantier.');
  await expect(page.locator('#case-ttc')).toHaveValue(/12\s000,00\s€/);
  await expect(page.locator('.toast')).toHaveCount(0);
  await capturer(page, '5-refus-serveur');
});

for (const [nom, reponse, attendu] of [
  ['compte', { compte: true, raison: null, meme_possible: [] }, 'Facture enregistrée : elle compte dès maintenant.'],
  ['ne compte pas', { compte: false, raison: 'agence_a_choisir', message: 'Choisis son agence pour qu’elle compte.', meme_possible: [] }, 'Facture enregistrée, mais elle ne compte pas encore.'],
  ['base sans le comptage', {}, 'Facture enregistrée.'],
  ['doublon probable', { avertissements: ['doublon_probable'] }, 'vérifie que ce n’est pas un doublon.'],
  ['une facture reçue lui ressemble', { compte: false, raison: 'meme_facture_a_trancher', message: 'x', meme_possible: ['1b6f3c1e-2a4d-4c8e-9f10-1234567890ab'] }, 'Une facture reçue lui ressemble'],
]) {
  test(`SM-C12 succès, ${nom} : fenêtre fermée, liste relue, message`, async ({ page }) => {
    await aLaMain(page, { reponse });
    await remplir(page);
    const avant = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures').length);
    await enregistrer(page).click();
    await expect(page.locator('.voile-dialogue')).toHaveCount(0);
    await expect(page.locator('.toast')).toContainText(attendu);
    await expect.poll(() => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures').length)).toBeGreaterThan(avant);
    if (nom === 'compte') await capturer(page, '6-liste-message-de-fin');
  });
}

test('SM-FICHE après « Enregistrer », la fiche de la facture s’ouvre, le message reste ; au retour la liste garde son tri', async ({ page }) => {
  await ouvrir(page);
  const tri = page.locator('th[data-colonne="montant"]');
  await page.locator('[data-tri="montant"]').click();
  const sens = await tri.getAttribute('aria-sort');
  expect(sens).not.toBeNull();
  await creer(page, 'Facture');
  await fenetre(page).locator('[data-action="saisir-a-la-main"]').click();
  await remplir(page);
  await enregistrer(page).click();
  await expect(page).toHaveURL(new RegExp(`#/?achatsfactures/examiner/${NOUVELLE}`));
  await expect(page.locator('.toast')).toContainText('elle compte dès maintenant.');
  await expect(page.getByText('MAIN-1').first()).toBeVisible();
  await capturer(page, '10-fiche-apres-enregistrer');
  await page.goBack();
  await expect(tri).toHaveAttribute('aria-sort', sens);
});

test('SM-C13 mode test : la facture est marquée « test », le message le dit', async ({ page }) => {
  await aLaMain(page, { modeTest: true });
  await remplir(page);
  await enregistrer(page).click();
  await expect(page.locator('.toast')).toContainText('Facture de test enregistrée');
  expect(await page.evaluate(() => window.__marquees)).toHaveLength(1);
});

test('SM-C16 clavier : Tab suit les cases, Entrée sur « Enregistrer » envoie, Échap ferme', async ({ page }) => {
  await aLaMain(page);
  await expect(page.locator('#case-fournisseur')).toBeFocused();
  await remplir(page);
  await expect(page.locator('#case-ht')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#case-chantier')).toBeFocused();
  await page.keyboard.press('Escape'); // ferme la liste ouverte
  await enregistrer(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toHaveLength(1);
  await creer(page, 'Facture');
  await page.keyboard.press('Escape');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
});

test('SM-TVA4 un seul montant tapé : l’autre se calcule avec sa note, se corrige, se vide', async ({ page }) => {
  await aLaMain(page);
  const ttc = page.locator('#case-ttc');
  const ht = page.locator('#case-ht');
  const note = (cle) => fenetre(page).locator(`[data-calcule="${cle}"]`);
  await expect(note('ht')).toBeHidden();
  await remplir(page, { ttc: '1200' });
  await expect(ht).toHaveValue(/^1\s000,00\s€$/);
  await expect(note('ht')).toHaveText('calculé avec une TVA à 20 %');
  await expect(note('ttc')).toBeHidden();
  await page.keyboard.press('Tab'); // passer sur la case calculée sans la toucher la laisse calculée
  await expect(note('ht')).toBeVisible();
  await page.keyboard.press('Escape'); // la liste « Chantier » ouverte par Tab
  await capturer(page, '8-ht-calcule');
  await ht.fill('950');
  await expect(note('ht')).toBeHidden();
  await ttc.fill('2400');
  await expect(ht).toHaveValue(/^950,00\s€$/);
  await ht.fill('');
  await ttc.fill('');
  await ht.fill('1000');
  await expect(ttc).toHaveValue(/^1\s200,00\s€$/);
  await expect(note('ttc')).toBeVisible();
  await capturer(page, '9-ttc-calcule');
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([{ fournisseur_id: 'fo1', date_facture: '2027-01-15', montant_ttc: 1200, montant_ht: 1000 }]);
});

test('SM-C16 thème clair', async ({ page }) => {
  await aLaMain(page, { theme: 'clair' });
  await remplir(page);
  await choisir(page, 'chantier', /Villa Orvaline/);
  await capturer(page, '7-clair');
});

test('SM-C17 aucun fournisseur : « Aucun fournisseur », « Enregistrer » grisé', async ({ page }) => {
  await aLaMain(page, { sansFournisseur: true });
  await page.locator('#case-fournisseur').click();
  await expect(fenetre(page).locator('.suggestion-vide')).toHaveText('Aucun fournisseur');
  await expect(enregistrer(page)).toBeDisabled();
});

test('SM-C17 listes illisibles : la phrase et « Réessayer », rien d’enregistré', async ({ page }) => {
  await aLaMain(page, { listesEnPanne: true });
  await expect(fenetre(page)).toContainText('Impossible de lire les fournisseurs');
  await expect(enregistrer(page)).toBeDisabled();
  await page.evaluate(() => { window.__opt.listesEnPanne = false; });
  await fenetre(page).locator('[data-action="reessayer"]').click();
  await expect(page.locator('#case-fournisseur')).toBeVisible();
  expect(await appels(page)).toEqual([]);
});
