// La fiche d'un bon de livraison (lot D3, achatsfactures/bon/<id>) : ouverture depuis la liste, crayons, doublon, rejet, sa facture, cas d'erreur.
// Faux réseau : _faux-reseau-factures-onglets.js, plus ici les fonctions bl_liste / bl_liste_doublons / bl_fiche et les portes. Données INVENTÉES (dépôt public). Ordinateur seulement.
// Captures écrites seulement si CAPTURES_BON est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const champs = (plus = {}) => ({
  fournisseur_id: { id: 'fo1', valeur: 'Fournisseur A', valeur_lue: 'Fournisseur A', origine: 'ia' },
  numero: { valeur: '10000123', valeur_lue: '10000123', origine: 'ia' },
  date_bon: { valeur: '2026-12-13', valeur_lue: '2026-12-13', origine: 'ia' },
  etablissement_id: { id: 'ag1', valeur: 'Agence Nord', valeur_lue: null, origine: 'ia' },
  chantier_id: { id: null, valeur: null, valeur_lue: null, origine: 'ia' },
  montant_ht: { valeur: 390, valeur_lue: null, origine: 'ia' },
  ...plus,
});
const fiche = (id, plus = {}) => ({ bl_recu_id: id, recu_le: '2026-12-14T08:00:00Z', saisi_main: false, fichier_path: `courrier/${id}`, nom_fichier: 'bon.pdf', type_mime: 'application/pdf',
  champs: champs(), factures: [], doublon: null, rejet: null, ordre_rejet: null, ordre_numero: 4, ordre_vu: null, ...plus });
const bon = (n, numero) => ({ bl_recu_id: `b${n}`, recu_le: `2027-01-0${n}T08:00:00Z`, numero, date_bon: `2027-01-0${n}`, a_fichier: true, saisi_main: false, fournisseur_id: 'fo1', fournisseur: 'Fournisseur A', agence: null, chantier_id: null,
  chantier: null, montant_ht: null, etat_facture: 'pas_arrivee', facture_id: null, facture_numero: null, nb_factures_liees: 0, nb_factures_a_valider: 0 });
const DOUBLE = { b1: fiche('b1', { doublon: { autre_id: 'b2', compte: true, autre_numero: '10000123' } }), b2: fiche('b2', { doublon: { autre_id: 'b1', compte: false, autre_numero: '10000123' } }) };

/** `o` : { fiches, statut (réponse de bl_fiche : 404, 500), refus ({ action: phrase }), theme, route } */
async function ouvrir(page, o = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page);
  await page.addInitScript(({ fiches, statut, refus, liste }) => {
    window.__bon = { fiches, statut, refus, gestes: [] };
    const base = window.__accesBase.fetchImpl;
    const rep = (c, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json', 'Content-Range': Array.isArray(c) ? `0-${Math.max(0, c.length - 1)}/${c.length}` : '0-0/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const e = window.__bon;
      if (u.pathname === '/rest/v1/rpc/bl_liste') return rep(liste);
      if (u.pathname === '/rest/v1/rpc/bl_liste_doublons') return rep([]);
      if (u.pathname === '/rest/v1/rpc/bl_fiche') {
        if (e.statut) return rep({ message: 'inconnu' }, e.statut);
        const f = e.fiches[JSON.parse(init.body).p_bl_recu_id];
        return f ? rep(f) : rep({ code: 'P0001', details: 'bl_inconnu', message: 'inconnu' }, 400);
      }
      const action = u.pathname.startsWith('/action/') ? u.pathname.slice(8) : null;
      if (action && ['corriger_bon', 'corriger_numero_bl', 'rejeter_bl', 'annuler_rejet_bl'].includes(action)) {
        const corps = JSON.parse(init.body);
        e.gestes.push({ ...corps, action });
        if (e.refus?.[action]) return rep({ code: 'a_change', message: e.refus[action] }, 409);
        const f = e.fiches[corps.bl_recu_id];
        if (action === 'corriger_bon' && corps.champ === 'montant_ht') {
          f.champs.montant_ht = corps.remettre ? { valeur: 390, valeur_lue: null, origine: 'ia' } : { valeur: Number(corps.valeur), valeur_lue: 390, origine: 'personne' };
          f.ordre_vu = (f.ordre_vu ?? 0) + 1;
        }
        if (action === 'rejeter_bl') {
          f.rejet = { motif: 'doublon', original_id: corps.original_id, original_numero: e.fiches[corps.original_id].champs.numero.valeur, par: 'test@exemple.example', le: '2026-12-27T10:00:00Z' };
          f.ordre_rejet = 7; f.doublon = null; e.fiches[corps.original_id].doublon = null;
        }
        if (action === 'annuler_rejet_bl') { f.rejet = null; f.ordre_rejet = 8; }
        return rep({ ok: true, resultat: 'ecrit', ordre: action === 'rejeter_bl' ? 7 : 8 });
      }
      return base(url, init);
    };
  }, { fiches: o.fiches ?? { b1: fiche('b1'), b2: fiche('b2') }, statut: o.statut ?? null, refus: o.refus ?? {}, liste: [bon(1, 'BL 1'), bon(2, 'BL 2')] });
  await connecter(page, undefined, { route: o.route ?? 'achatsfactures/bon/b1' });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, o.theme === 'clair' ? 'clair' : 'sombre');
  const ecran = o.route === 'achatsfactures/bons' ? 'bons-liste' : 'bon-fiche';
  await expect(page.locator(`[data-role="${ecran}"]`)).toBeVisible();
  await expect(page.locator(`[data-role="${ecran}"] [data-etat="chargement"]`)).toHaveCount(0);
}
async function capturer(page, nom) {
  if (!process.env.CAPTURES_BON) return;
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${process.env.CAPTURES_BON}/${nom}.png`, animations: 'disabled' });
}
const champ = (page, cle) => page.locator(`[data-bloc="champs"] .champ-lu[data-champ="${cle}"]`);
const gestes = (page) => page.evaluate(() => window.__bon.gestes);

test('F1 la liste ouvre la fiche ; « ‹ 1 sur 2 › » suit l’ordre de la liste ; le retour revient à la liste', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/bons' });
  await page.locator('table.tableau-bons tr[data-bon="b2"]').click();
  await expect(page).toHaveURL(/achatsfactures\/bon\/b2$/);
  await expect(page.locator('[data-role="de-nav-texte"]')).toHaveText('1 sur 2');
  await expect.poll(() => page.locator('a.menu-entree.actif').evaluateAll((a) => a.map((x) => x.dataset.chemin))).toEqual(['achatsfactures/bons']); // le menu reste sur « Bons de livraison »
  await expect(page.locator('.page-bon h1')).toHaveText('Fournisseur A');
  await expect(page.locator('[data-role="bon-numero"]')).toHaveText('N° 10000123');
  await page.locator('[data-action="nav-suivant"]').click();
  await expect(page).toHaveURL(/achatsfactures\/bon\/b1$/);
  await expect(page.locator('[data-role="de-nav-texte"]')).toHaveText('2 sur 2');
  await page.locator('[data-action="retour-liste"]').click();
  await expect(page).toHaveURL(/achatsfactures\/bons$/);
});

for (const theme of ['sombre', 'clair']) {
  test(`F7 la fiche avec son scan : les champs, « – ⓘ » quand rien, pas de facture, pas de ligne, aucun bouton « Rejeter » hors doublon (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    await expect(page.locator('.page-bon .examiner-pdf canvas').first()).toBeVisible();
    await expect(champ(page, 'montant_ht').locator('.valeur-lue')).toHaveText(/390,00/);
    await expect(champ(page, 'chantier_id').locator('[data-role="donnee-manquante"]')).toBeVisible();
    await expect(page.locator('[data-etat="sans-facture"]')).toHaveText('Pas encore de facture.');
    await expect(page.locator('[data-bloc="lignes"]')).toContainText('Aucune ligne lue sur ce bon.');
    await expect(page.locator('[data-action="rejeter-bon"]')).toHaveCount(0);
    await capturer(page, `F7-scan-${theme}`);
  });
}

test('F2 le crayon du montant : saisie illisible dite, écriture, valeur d’origine montrée, « Remettre cette valeur »', async ({ page }) => {
  await ouvrir(page);
  await champ(page, 'montant_ht').locator('[data-action="corriger"]').click();
  await champ(page, 'montant_ht').locator('input').fill('abc');
  await champ(page, 'montant_ht').locator('input').press('Enter');
  await expect(page.locator('[data-erreur="correction"]')).toHaveText(/montant hors taxes/);
  await champ(page, 'montant_ht').locator('input').fill('250,50');
  await champ(page, 'montant_ht').locator('input').press('Enter');
  await expect(champ(page, 'montant_ht').locator('.valeur-lue')).toHaveText(/250,50/);
  await champ(page, 'montant_ht').locator('[data-action="corriger"]').click();
  await expect(champ(page, 'montant_ht').locator('[data-role="suggestion"]')).toContainText(/Lu sur le bon : 390,00/);
  await capturer(page, 'F2-saisie-et-valeur-lue');
  await champ(page, 'montant_ht').locator('[data-action="remettre-valeur"]').click();
  await expect(champ(page, 'montant_ht').locator('.valeur-lue')).toHaveText(/390,00/);
  expect((await gestes(page)).map((g) => [g.action, g.champ, g.valeur ?? null, g.remettre ?? false])).toEqual([['corriger_bon', 'montant_ht', '250.5', false], ['corriger_bon', 'montant_ht', null, true]]);
});

test('F6 un refus de la porte reste sous la saisie ; le numéro part par sa porte avec ce que l’écran a vu', async ({ page }) => {
  await ouvrir(page, { refus: { corriger_numero_bl: 'Ce bon de livraison vient de changer : recharge la page.' } });
  await champ(page, 'numero').locator('[data-action="corriger"]').click();
  await champ(page, 'numero').locator('input').fill('10000124');
  await champ(page, 'numero').locator('[data-action="enregistrer-correction"]').click();
  await expect(page.locator('[data-erreur="correction"]')).toHaveText(/vient de changer/);
  expect((await gestes(page))[0]).toMatchObject({ action: 'corriger_numero_bl', numero: '10000124', ordre_vu: 4 });
});

for (const theme of ['sombre', 'clair']) {
  test(`F5 doublon : l’alerte et les deux boutons, confirmation, « Annuler » 8 s, bandeau « Rejeté » (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme, fiches: DOUBLE });
    const alerte = page.locator('[data-role="alerte-doublon"]');
    await expect(alerte).toContainText('Un bon de ce fournisseur porte déjà ce numéro.');
    await expect(alerte.locator('[data-action="doublon-comparer"]')).toHaveCount(0);
    await expect(alerte.locator('[data-action="doublon-garder"]')).toHaveText('Garder celui-ci');
    await expect(alerte.locator('[data-action="doublon-rejeter"]')).toHaveText('Rejeter celui-ci');
    await capturer(page, `F5-doublon-${theme}`);
    await page.locator('[data-action="rejeter-bon"]').click();
    const fenetre = page.getByRole('dialog');
    await expect(fenetre).toContainText(/Rejeter le bon N° 10000123 du 13\/12\/2026, 390,00.€ HT, comme doublon de l’autre bon/);
    await capturer(page, `F5-confirmation-${theme}`);
    await fenetre.getByRole('button', { name: 'Oui, rejeter celui-ci' }).click();
    await expect(page.locator('[data-role="bandeau-rejet"]')).toContainText(/Rejeté : Doublon, par .* le 27\/12\/2026/);
    await expect(page.locator('[data-action="ouvrir-original"]')).toHaveText(/bon 10000123/);
    await expect(champ(page, 'montant_ht').locator('[data-role="crayon-grise"]')).toBeVisible();
    await expect(page.locator('#toasts')).toContainText('Bon rejeté');
    await capturer(page, `F5-rejete-${theme}`);
    await page.locator('#toasts [data-action="toast-action"]').click();
    await expect(page.locator('[data-role="bandeau-rejet"]')).toHaveCount(0);
    expect(await gestes(page)).toMatchObject([{ action: 'rejeter_bl', bl_recu_id: 'b1', motif: 'doublon', original_id: 'b2' }, { action: 'annuler_rejet_bl', bl_recu_id: 'b1', ordre_vu: 7 }]);
  });
}

test('F5 « Garder celui-ci » rejette l’autre ; « Annuler le rejet » depuis le bandeau', async ({ page }) => {
  await ouvrir(page, { fiches: DOUBLE });
  await page.locator('[data-action="doublon-garder"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Oui, garder celui-ci' }).click();
  await expect(page.locator('[data-role="alerte-doublon"]')).toHaveCount(0);
  expect((await gestes(page))[0]).toMatchObject({ action: 'rejeter_bl', bl_recu_id: 'b2', original_id: 'b1' });
  await page.goto(page.url().replace('/bon/b1', '/bon/b2'));
  await page.locator('[data-action="annuler-rejet"]').click();
  await expect(page.locator('[data-role="bandeau-rejet"]')).toHaveCount(0);
});

test('F7 sa facture trouvée, ou seulement proposée ; bon saisi à la main sans scan', async ({ page }) => {
  const facture = (sens) => ({ sens, facture_id: 'a1', numero: 'FA-2026-0431', date_facture: '2026-12-20', montant_ht: 1240 });
  await ouvrir(page, { fiches: { b1: fiche('b1', { factures: [facture('lie')] }), b2: fiche('b2', { saisi_main: true, fichier_path: null, type_mime: null, factures: [facture('propose')] }) } });
  await expect(page.locator('[data-bloc="facture"] [data-sens="lie"]')).toContainText(/Facture N° FA-2026-0431 du 20\/12\/2026 · 1.240,00.€ HT · Ouvrir la facture/);
  await capturer(page, 'F7-facture-trouvee');
  await page.goto(page.url().replace('/bon/b1', '/bon/b2'));
  await expect(page.locator('[data-etat="facture-proposee"]')).toHaveText(/Une facture cite ce bon/);
  await expect(page.locator('[data-role="sans-scan"]')).toContainText('Ce bon a été saisi à la main.');
  await capturer(page, 'F7-saisi-facture-proposee');
  await page.locator('[data-action="ouvrir-facture"]').click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/a1$/);
});

test('F7 erreur avec « Réessayer » ; bon introuvable ; base sans la migration', async ({ page }) => {
  await ouvrir(page, { statut: 500 });
  await expect(page.locator('[data-role="bon-fiche"] [data-etat="erreur"]')).toContainText('Ce bon de livraison n’a pas pu être lu.');
  await capturer(page, 'F7-erreur');
  await page.evaluate(() => { window.__bon.statut = null; });
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('.page-bon h1')).toHaveText('Fournisseur A');
  await page.goto(page.url().replace('/bon/b1', '/bon/inconnu'));
  await expect(page.locator('[data-etat="introuvable"]')).toContainText('n’existe pas');
  await page.evaluate(() => { window.__bon.statut = 404; });
  await page.goto(page.url().replace('/bon/inconnu', '/bon/b1'));
  await expect(page.locator('[data-etat="pas-installe"]')).toContainText('pas encore installé');
  await capturer(page, 'F7-pas-installe');
});
