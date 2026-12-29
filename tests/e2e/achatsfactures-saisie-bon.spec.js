// « + Nouveau › Bon de livraison » (233) : la fenêtre de saisie commune avec la facture, au gabarit du bon. Faux réseau : _faux-reseau-factures-onglets.js, plus ici les portes
// /action/saisir_bon_main et /action/supprimer_bl. Données INVENTÉES (dépôt public). Ordinateur seulement. Captures écrites seulement si CAPTURES_BON est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, https, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const fenetre = (page) => page.locator('.voile-dialogue .dialogue');
const enregistrer = (page) => fenetre(page).getByRole('button', { name: 'Enregistrer' });
const appels = (page) => page.evaluate(() => window.__bons);
const NOUVEAU = '0b6f3c1e-2a4d-4c8e-9f10-1234567890b0';

/** `o` : { reponse, refus, supabase, theme, role } */
async function ouvrir(page, o = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ecrireDocument('base_parametres/connexion', o.supabase ? FICHE(https('essai.supabase.co')) : FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page);
  await page.addInitScript(({ opt, NOUVEAU }) => {
    const faux = window.__faux;
    window.__bons = [];
    window.__supprimes = [];
    window.__opt = opt;
    faux.fournisseurs.push({ id: 'fo2', siren: null, nom: 'Négoce Exemple', statut: 'actif' });
    faux.agences.push({ id: 'ag2', fournisseur_id: 'fo2', siret: null, nom_agence: 'Agence de Valmoran', ville: 'Valmoran', actif: true, fusionne_dans: null },
      { id: 'ag3', fournisseur_id: 'fo2', siret: null, nom_agence: 'Agence du Port', ville: 'Valmoran', actif: true, fusionne_dans: null });
    const base = window.__accesBase.fetchImpl;
    const rep = (c, statut = 200) => new Response(JSON.stringify(c), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/action/saisir_bon_main') {
        window.__bons.push(JSON.parse(init.body));
        await new Promise((ok) => { setTimeout(ok, 250); });
        if (window.__opt.refus) return rep({ ok: false, ...window.__opt.refus }, 409);
        return rep({ ok: true, bl_recu_id: NOUVEAU, avertissements: [], ...(window.__opt.reponse ?? {}) });
      }
      if (u.pathname === '/action/supprimer_bl') { window.__supprimes.push(JSON.parse(init.body)); return rep({ ok: true }); }
      return base(url, init);
    };
  }, { opt: o, NOUVEAU });
  await connecter(page, undefined, { route: 'achatsfactures' });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, o.theme === 'clair' ? 'clair' : 'sombre');
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
async function nouveauBon(page, o) {
  await ouvrir(page, o);
  await page.getByRole('button', { name: 'Nouveau', exact: true }).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Bon de livraison', exact: true }).click();
  await expect(fenetre(page).locator('h2')).toHaveText('Ajouter un bon de livraison');
  await expect(page.locator('[data-role="saisie-main"] [data-etat="chargement"]')).toHaveCount(0);
}
async function choisir(page, cle, nom) {
  await page.locator(`#case-${cle}`).click();
  await fenetre(page).getByRole('option', { name: nom }).first().click();
}
async function remplir(page, { fournisseur = 'Point Q', numero = 'BL 4521', date = '2027-01-15' } = {}) {
  await choisir(page, 'fournisseur', new RegExp(fournisseur));
  await page.locator('#case-numero').fill(numero);
  await page.locator('#case-date').fill(date);
}
async function capturer(page, nom) {
  if (!process.env.CAPTURES_BON) return;
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${process.env.CAPTURES_BON}/${nom}.png`, animations: 'disabled' });
}
const cases = (page) => page.locator('.saisie-grille > [data-bloc]:visible').evaluateAll((l) => l.map((x) => x.dataset.bloc));

test('A1 A2 « + Nouveau › Bon de livraison » est actif et ouvre la fenêtre : les cases dans l’ordre, « Enregistrer » avec fournisseur, numéro et date', async ({ page }) => {
  await nouveauBon(page);
  expect(await cases(page)).toEqual(['fournisseur', 'numero', 'date', 'chantier', 'ttc', 'ht']);
  await expect(fenetre(page).locator('[data-bloc="numero"] label')).toHaveText('Numéro du bon *');
  await expect(fenetre(page).locator('[data-bloc="date"] label')).toHaveText('Date du bon *');
  await expect(fenetre(page).locator('[data-bloc="ttc"] label')).toHaveText('Montant TTC (facultatif)');
  await expect(fenetre(page).locator('[data-bloc="ht"] label')).toHaveText('Montant HT (facultatif)');
  await capturer(page, '1-fenetre-vide');
  await expect(enregistrer(page)).toBeDisabled();
  await choisir(page, 'fournisseur', /Point Q/);
  await expect(enregistrer(page)).toBeDisabled();
  await page.locator('#case-numero').fill('BL 4521');
  await expect(enregistrer(page)).toBeDisabled();
  await page.locator('#case-date').fill('2027-01-15');
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, '2-pret-sans-montant');
  await page.keyboard.press('Escape');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([]);
});

test('A2 plusieurs agences : la case apparaît sous le fournisseur, obligatoire ; la date commence la rangée suivante', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page, { fournisseur: 'Négoce' });
  expect(await cases(page)).toEqual(['fournisseur', 'numero', 'agence', 'date', 'chantier', 'ttc', 'ht']);
  await expect(enregistrer(page)).toBeDisabled();
  await choisir(page, 'agence', /Agence du Port/);
  await expect(enregistrer(page)).toBeEnabled();
  const [agence, date, chantier] = await Promise.all(['agence', 'date', 'chantier'].map((c) => fenetre(page).locator(`[data-bloc="${c}"]`).boundingBox()));
  expect(date.y).toBeGreaterThan(agence.y);
  expect(Math.abs(date.x - agence.x)).toBeLessThan(2);
  expect(Math.abs(chantier.y - date.y)).toBeLessThan(2);
  await capturer(page, '3-plusieurs-agences');
  const boite = await fenetre(page).boundingBox();
  expect(boite.y + boite.height).toBeLessThanOrEqual(900);
});

test('A2 le numéro sans chiffre : la phrase orange sous la case, « Enregistrer » grisé, aucun rouge', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page, { numero: 'abc' });
  await page.locator('#case-numero').press('Tab');
  await expect(fenetre(page).locator('[data-alerte="numero"]')).toHaveText(/Écris le numéro du bon de livraison : au moins un chiffre, 80 caractères au plus\./);
  await expect(enregistrer(page)).toBeDisabled();
  const couleur = await fenetre(page).locator('[data-alerte="numero"]').evaluate((el) => getComputedStyle(el).color);
  const attention = await page.evaluate(() => { const t = document.createElement('i'); t.style.color = 'var(--attention)'; document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; });
  expect(couleur).toBe(attention);
  await capturer(page, '4-numero-refuse');
  await page.locator('#case-numero').fill('abc 12');
  await expect(fenetre(page).locator('[data-alerte="numero"]')).toBeHidden();
  await expect(enregistrer(page)).toBeEnabled();
});

test('A3 un seul montant tapé : l’autre se calcule à 20 % avec sa note ; les deux vides sont acceptés', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page);
  await page.locator('#case-ht').fill('1000');
  await expect(page.locator('#case-ttc')).toHaveValue(/1\s200,00\s€/);
  await expect(fenetre(page).locator('[data-calcule="ttc"]')).toHaveText('calculé avec une TVA à 20 %');
  await expect(fenetre(page).locator('[data-calcule="ht"]')).toBeHidden();
  await capturer(page, '5-montant-calcule');
  await page.locator('#case-ht').fill('');
  await expect(page.locator('#case-ttc')).toHaveValue('');
  await expect(enregistrer(page)).toBeEnabled();
  await choisir(page, 'chantier', /Villa Orvaline/);
  await expect(fenetre(page).locator('[data-bloc="ht"] label')).toHaveText('Montant HT (facultatif)');
  await expect(enregistrer(page)).toBeEnabled();
});

test('A4 les clés exactes, les montants en nombres, un seul appel après deux clics ; le message de fin', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page, { fournisseur: 'Négoce', numero: '  BL   4521 ' });
  await choisir(page, 'agence', /Agence du Port/);
  await choisir(page, 'chantier', /Villa Orvaline/);
  await page.locator('#case-ttc').fill('1200');
  await page.locator('#case-ttc').press('Tab');
  await enregistrer(page).dblclick();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([{ fournisseur_id: 'fo2', numero: 'BL 4521', date_bon: '2027-01-15', agence_id: 'ag3', chantier_id: 'c1', montant_ht: 1000, montant_ttc: 1200 }]);
  await expect(page.locator('.toast')).toContainText('Bon de livraison enregistré : il sera proposé sur la facture qui cite ce numéro.');
  await capturer(page, '6-message-de-fin');
});

test('A4 sans agence, chantier ni montant : l’appel ne porte que les trois clés', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page);
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect(await appels(page)).toEqual([{ fournisseur_id: 'fo1', numero: 'BL 4521', date_bon: '2027-01-15' }]);
});

test('A6 doublon : le bon est enregistré, le message l’avertit', async ({ page }) => {
  await nouveauBon(page, { reponse: { avertissements: ['doublon_probable'] } });
  await remplir(page);
  await enregistrer(page).click();
  await expect(page.locator('.toast')).toContainText('Un bon du même fournisseur porte déjà ce numéro : vérifie que ce n’est pas un doublon.');
});

test('A7 refus du serveur : sa phrase, la saisie gardée, la fenêtre ouverte', async ({ page }) => {
  await nouveauBon(page, { refus: { code: 'chantier_termine', message: 'Ce chantier est terminé : choisis un autre chantier.' } });
  await remplir(page);
  await enregistrer(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toHaveText('Ce chantier est terminé : choisis un autre chantier.');
  await expect(page.locator('#case-numero')).toHaveValue('BL 4521');
  await expect(page.locator('.toast')).toHaveCount(0);
  await capturer(page, '7-refus-serveur');
});

test('A9 « Annuler » dans le message de fin supprime le bon saisi (avec sa trace)', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page);
  await enregistrer(page).click();
  await page.locator('.toast [data-action="toast-action"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Bon de livraison supprimé.' })).toBeVisible();
  expect(await page.evaluate(() => window.__supprimes)).toEqual([{ bl_recu_id: NOUVEAU, raison: 'Saisie annulée' }]);
});

test('A1 connexion Supabase : pas de fenêtre, la phrase le dit', async ({ page }) => {
  await ouvrir(page, { supabase: true });
  await page.getByRole('button', { name: 'Nouveau', exact: true }).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Bon de livraison', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('La saisie d’un bon de livraison à la main n’est pas disponible sur cette base.');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
});

test('A2 thème clair', async ({ page }) => {
  await nouveauBon(page, { theme: 'clair' });
  await remplir(page);
  await page.locator('#case-ht').fill('1000');
  await capturer(page, '8-theme-clair');
  await expect(enregistrer(page)).toBeEnabled();
});

test('A6 un chantier tapé mais pas choisi dans la liste : rien n’est enregistré sans lui ; choisi ou effacé, on enregistre', async ({ page }) => {
  await nouveauBon(page);
  await remplir(page);
  await expect(enregistrer(page)).toBeEnabled();
  await page.locator('#case-chantier').fill('Villa');
  await page.locator('#case-numero').click();
  await expect(enregistrer(page)).toBeDisabled();
  await page.locator('#case-chantier').fill('');
  await expect(enregistrer(page)).toBeEnabled();
  await page.locator('#case-chantier').fill('zzz introuvable');
  await expect(enregistrer(page)).toBeDisabled();
  await fenetre(page).locator('[data-bloc="chantier"] .champ-intelligent input').fill('');
  await choisir(page, 'chantier', /./);
  await expect(enregistrer(page)).toBeEnabled();
  await enregistrer(page).click();
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
  expect((await appels(page))[0].chantier_id).toBeTruthy();
});
