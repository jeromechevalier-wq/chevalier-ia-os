// Revenir sur un onglet retrouve l'écran tel qu'il a été quitté (demande du propriétaire, 23/12/2026) : hauteur, parties ouvertes ou repliées, données à jour. Un test par critère (OR1…).
// Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js). Noms inventés.
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const sousOnglets = (page) => page.locator('[data-role="barre-sous-postes"] [role="tab"]:visible');
const principal = (page) => page.locator('[data-role="onglets-principaux"] [role="tab"]').filter({ hasText: 'Factures' });
const y = (page) => page.evaluate(() => Math.round(window.scrollY));
const defiler = async (page, cible) => { await page.evaluate((c) => window.scrollTo(0, c), cible); await expect.poll(() => y(page)).toBe(cible); };
const proche = (page, cible) => expect.poll(async () => Math.abs((await y(page)) - cible), { timeout: 8000 }).toBeLessThanOrEqual(5);
const attendreFacture = (page) => expect(page.locator('[data-action="accepter"]')).toBeVisible();
const lignesFiche = (page) => page.locator('[data-role="factures-fournisseur"] tr[data-facture]');

/** `enPlus` factures inventées du fournisseur de la fiche, pour que « Voir toutes » existe et que la page défile. */
async function demarrer(page, enPlus = 0) {
  await page.setViewportSize({ width: 1280, height: 500 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript((n) => {
    window.__facturesVues = true;
    window.__ajouterFactures = (combien, prefixe) => { const m = window.__faux.factures.find((f) => f.id === 'a1'); for (let i = 1; i <= combien; i += 1) window.__faux.factures.push({ ...structuredClone(m), id: `${prefixe}${i}`, numero: `${prefixe}-${i}`, statut: 'acceptee' }); };
    window.__ajouterFactures(n, 'plus');
  }, enPlus);
  await connecter(page);
}
async function versLaFiche(page) {
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await expect(lignesFiche(page).first()).toBeVisible();
}

test('OR1 fiche fournisseur descendue, « Voir toutes » ouvert : une facture ouverte puis un clic sur « Fiche fournisseur » retrouvent la même hauteur et toutes les lignes', async ({ page }) => {
  await demarrer(page, 20);
  await versLaFiche(page);
  await expect(lignesFiche(page)).toHaveCount(10);
  await page.locator('[data-action="voir-toutes-factures"]').click();
  await expect.poll(() => lignesFiche(page).count()).toBeGreaterThan(20);
  const nombre = await lignesFiche(page).count();
  const bas = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - 30);
  expect(bas).toBeGreaterThan(300);
  await defiler(page, bas);
  await lignesFiche(page).nth(nombre - 3).locator('td[data-role="date"]').click();
  await attendreFacture(page).catch(() => {}); // une facture acceptée n'a pas ce bouton : l'onglet actif suffit
  await expect(sousOnglets(page)).toHaveCount(2);
  await expect.poll(() => y(page)).toBe(0); // la facture, jamais vue, s'ouvre en haut
  await sousOnglets(page).first().click();
  await expect(lignesFiche(page)).toHaveCount(nombre);
  await proche(page, bas);
});

test('OR2 liste des factures descendue : une facture ouverte puis un clic sur « Factures » rendent la hauteur ; le menu, lui, ouvre la liste en haut', async ({ page }) => {
  await demarrer(page, 20);
  const menu = page.locator('.menu a.menu-entree[data-chemin="achatsfactures/liste"]');
  await menu.click();
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await defiler(page, 260);
  await page.locator('tbody tr[data-facture="a1"] td[data-role="date"]').evaluate((e) => e.click()); // un clic qui ne fait pas défiler la page
  await attendreFacture(page);
  await principal(page).click();
  await expect(page.locator('tbody tr[data-facture]').first()).toBeAttached();
  await proche(page, 260);
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await expect(lignesFiche(page).first()).toBeVisible();
  await menu.click();
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(await y(page)).toBe(0);
});

test('OR3 des données changées entre-temps : la fiche montre la nouvelle facture sans remonter en haut', async ({ page }) => {
  await demarrer(page, 5);
  await versLaFiche(page);
  const avant = await lignesFiche(page).count();
  expect(avant).toBeLessThan(10);
  const bas = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight - 40);
  await defiler(page, bas);
  await lignesFiche(page).last().locator('td[data-role="date"]').click();
  await expect(sousOnglets(page)).toHaveCount(2);
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"]')).toHaveCount(0);
  await page.evaluate(() => window.__ajouterFactures(1, 'neuve'));
  await sousOnglets(page).first().click();
  await expect(page.locator('tr[data-facture="neuve1"]')).toBeAttached();
  await proche(page, bas);
});

test('OR4 les tiroirs et les replis (aide de la coque) : l’état noté est remis une seule fois, une bulle de calcul n’est jamais rouverte, un geste arrête tout', async ({ page }) => {
  await demarrer(page);
  const r = await page.evaluate(async () => {
    const { noterReplis, rendreReplis } = await import('/js/os/hauteur-retenue.js');
    const html = '<details data-role="a"><summary>Historique (3)</summary>x</details><details class="cs-calcul" data-role="bulle"><summary>i</summary>y</details><button data-deplier="g1" aria-expanded="false">g1</button>';
    const zone = document.createElement('div');
    document.body.append(zone);
    let clics = 0;
    const dessiner = (texte) => { zone.innerHTML = texte; zone.querySelector('button').onclick = (e) => { clics += 1; e.currentTarget.setAttribute('aria-expanded', String(e.currentTarget.getAttribute('aria-expanded') !== 'true')); }; };
    const lire = () => [zone.children[0].open, zone.children[1].open, zone.children[2].getAttribute('aria-expanded')];
    const souffle = () => new Promise((f) => setTimeout(f, 50));
    dessiner(html);
    zone.children[0].open = true; zone.children[1].open = true; zone.children[2].click();
    const notes = noterReplis(zone);
    clics = 0; zone.replaceChildren();
    rendreReplis(notes, zone);
    dessiner(html.replace('(3)', '(4)'));
    await souffle();
    const rendu = lire(); const clicsRendus = clics;
    dessiner(html); await souffle();
    const ensuite = lire(); // un redessin plus tard : l'écran décide, rien n'est rejoué
    zone.replaceChildren();
    rendreReplis(notes, zone);
    window.dispatchEvent(new Event('pointerdown'));
    dessiner(html); await souffle();
    const apresGeste = lire();
    // Écran quitté avant l'arrivée du contenu : ce qui n'a pas été retrouvé reste connu (la coque le garde) ; une fois retrouvé, il ne reste rien.
    zone.replaceChildren();
    const attente = rendreReplis(notes, zone);
    const restantsAvant = attente.restants().etats.size;
    dessiner(html); await souffle();
    const restantsApres = attente.restants().etats.size;
    attente.arreter();
    zone.remove();
    return { rendu, clicsRendus, ensuite, apresGeste, restantsAvant, restantsApres };
  });
  expect(r).toEqual({ rendu: [true, false, 'true'], clicsRendus: 1, ensuite: [false, false, 'false'], apresGeste: [false, false, 'false'], restantsAvant: 2, restantsApres: 0 });
});
