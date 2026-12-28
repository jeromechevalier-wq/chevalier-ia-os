// Fenêtres au clavier : « Entrée » valide sans rouvrir, « Tab » reste dans la fenêtre. Défauts trouvés le 27/12/2026 ; chaque test reproduit un cas réel.
import { test, expect, connecter, allerA, ouvrirSectionReglages, creerProjet, lireDocument, jour, JEROME } from './outils.js';

const dialogue = (page) => page.getByRole('dialog');

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

/** Attend un peu : la réouverture fautive arrivait juste après la fermeture. */
async function resteFermee(page) {
  await page.waitForTimeout(500);
  await expect(dialogue(page)).toHaveCount(0);
  await expect(page.locator('.menu-pop')).toHaveCount(0);
}

test('FC-1 Rendez-vous : « Entrée » dans « Ajouter un numéro » enregistre sans rouvrir la fenêtre', async ({ page }) => {
  // L'écran demande l'état du serveur des SMS : réponse simulée, aucun appel réseau.
  await page.route(/cloudfunctions\.net\/rdvEtat$/, (route) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, contentType: 'application/json', body: JSON.stringify({ result: {} }) }));
  await connecter(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Rendez-vous');
  const section = page.locator('#reglages-rdv-alertes');
  await section.getByRole('button', { name: 'Ajouter un numéro' }).focus();
  await page.keyboard.press('Enter');
  await dialogue(page).getByLabel('Nom (ex. Mon mobile, Collègue)').fill('Bureau');
  await dialogue(page).getByLabel('Numéro de mobile').fill('06 00 00 00 01');
  await page.keyboard.press('Enter');
  await expect(section.locator('.rdv-numero', { hasText: 'Bureau' })).toBeVisible();
  await resteFermee(page);
});

test('FC-2 Projets : « Entrée » dans « Abandonner la facture » ne rouvre ni la fenêtre ni le menu', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Projet essai', factures: [{ id: 'f1', libelle: 'Solde', montant: 700, dateEnvoi: jour(-5), datePaiement: null, statut: 'a_payer' }] });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  const menuFacture = page.locator('[data-facture="f1"] [data-action="menu-facture"]');
  await menuFacture.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Abandonner…' }).focus();
  await page.keyboard.press('Enter');
  await dialogue(page).getByLabel('Raison', { exact: true }).fill('Client injoignable');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lireDocument('projets_projets/pr1')).factures[0].statut).toBe('abandonnee');
  await resteFermee(page);
});

// Les fenêtres « Marquer payée » et « Envoyée au client » écrivent avant de se fermer : ce test garde qu'elles ne rouvrent rien.
test('FC-6 Projets : « Entrée » dans la date de « Marquer payée » encaisse sans rouvrir la fenêtre', async ({ page }) => {
  await creerProjet('pr1', { titre: 'Projet essai', factures: [{ id: 'f1', libelle: 'Solde', montant: 700, dateEnvoi: jour(-5), datePaiement: null, statut: 'a_payer' }] });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  await page.locator('[data-facture="f1"] [data-action="payer-facture"]').focus();
  await page.keyboard.press('Enter');
  await dialogue(page).getByLabel('Date du paiement').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lireDocument('projets_projets/pr1')).factures[0].statut).toBe('payee');
  await resteFermee(page);
});

test('FC-3 Mes tests : « Entrée » après la phrase supprime sans rouvrir la fenêtre', async ({ page }) => {
  const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const comptes = { devis: 1, taches: 0, projets: 0, activites: 0, notes: 0, evenements: 0, affaires: 0, personnes: 0, organisations: 0 };
  await page.route('**/modeTestSupprimer', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { apercu } = JSON.parse(route.request().postData()).data;
    const tests = apercu ? { apercu: true, total: 1, comptes, noms: ['devis_devis : « Essai »'], relies: [], nonRestaurables: 0, empreinte: 'E1' } : { supprime: true, total: 1 };
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ result: { ok: true, tests } }) });
  });
  await connecter(page, JEROME, { route: 'reglages/tests' });
  const bouton = page.locator('[data-action="supprimer-tests"]');
  await expect(bouton).toBeEnabled();
  await bouton.focus();
  await page.keyboard.press('Enter');
  await dialogue(page).getByLabel('Tape : supprimer mes tests').fill('supprimer mes tests');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast').first()).toContainText('supprimé');
  await resteFermee(page);
});

test('FC-4 « Tab » et « Maj + Tab » restent dans la fenêtre ouverte, sans aller sur la page derrière', async ({ page }) => {
  await connecter(page);
  await page.evaluate(async () => {
    const ui = await import('/js/os/ui.js');
    ui.dialogue({
      titre: 'Essai',
      contenu: ui.h('input', { type: 'text', 'aria-label': 'Nom' }),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Enregistrer', valeur: true, style: 'principal' }, { libelle: 'Grisé', valeur: 1, desactive: true }],
    });
  });
  const fermerX = dialogue(page).getByRole('button', { name: 'Fermer' });
  const dernier = dialogue(page).getByRole('button', { name: 'Enregistrer' });
  await expect(dialogue(page).getByLabel('Nom')).toBeFocused();
  await dernier.focus();
  await page.keyboard.press('Tab');
  await expect(fermerX).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dernier).toBeFocused();
  // Focus perdu (élément retiré, clic dans le vide) : « Tab » revient dans la fenêtre.
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Tab');
  await expect(fermerX).toBeFocused();
});

test('FC-5 fenêtre par-dessus une autre : « Tab » reste dans celle du dessus, et son menu garde ses flèches et « Tab »', async ({ page }) => {
  await connecter(page);
  await page.evaluate(async () => {
    const ui = await import('/js/os/ui.js');
    ui.dialogue({ titre: 'Dessous', contenu: 'a' });
    const ancre = ui.h('button', { type: 'button', onclick: () => ui.ouvrirMenu(ancre, [{ libelle: 'Un' }, { libelle: 'Deux' }]) }, 'Menu');
    ui.dialogue({ titre: 'Dessus', contenu: ancre });
  });
  const dessus = page.getByRole('dialog', { name: 'Dessus' });
  await dessus.getByRole('button', { name: 'OK' }).focus();
  await page.keyboard.press('Tab');
  await expect(dessus.getByRole('button', { name: 'Fermer' })).toBeFocused();
  await dessus.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Un' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menuitem', { name: 'Deux' })).toBeFocused();
});
