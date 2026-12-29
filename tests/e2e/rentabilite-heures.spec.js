// « Heures de la semaine » (L2-B) : L2-B7 à B24 à l'écran. Aucun réseau réel : _faux-rentabilite.js (mêmes règles que la base : coût figé à la saisie), données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, jour, exporterDepuisReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, ID, venduLe, facture, CHANTIERS, OUVRIERS, SEMAINE, saisie, idDe, idPersonne, couleurTheme } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
// La semaine du jour, recalculée ici (les fichiers de js/ ne s'importent pas dans un essai à l'écran).
const enDate = (iso) => new Date(`${iso}T00:00:00Z`);
const decaler = (iso, n) => { const d = enDate(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lundiDe = (iso) => decaler(iso, -((enDate(iso).getUTCDay() + 6) % 7));
const titreSemaine = (lundi) => {
  const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const [a, b] = [lundi, decaler(lundi, 6)].map((x) => ({ j: Number(x.slice(8)), m: mois[Number(x.slice(5, 7)) - 1], a: x.slice(0, 4) }));
  return `Semaine du ${a.a !== b.a ? `${a.j} ${a.m} ${a.a}` : a.m !== b.m ? `${a.j} ${a.m}` : a.j} au ${b.j} ${b.m} ${b.a}`;
};
const LUNDI = lundiDe(jour(0));
const AVANT = decaler(LUNDI, -7);
const chantiers = (x = {}) => CHANTIERS().map((c) => ({ ...c, ...(c.chantier === 'Chantier B' ? { statut: 'en_cours', statut_fr: 'En cours' } : {}), ...(x[c.chantier] ?? {}) }));
test.use({ viewport: { width: 1400, height: 900 } });

async function ouvrir(page, options = {}, { route = 'rentabilite/heures' } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await poserFauxRentabilite(page, { ouvriers: OUVRIERS(), heures: SEMAINE(LUNDI), chantiers: chantiers(), ...options });
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const r = (page, role) => page.locator(`[data-role="${role}"]`);
const ligne = (page, p, c) => page.locator(`tr[data-personne="${idPersonne(p)}"][data-chantier="${idDe(c)}"]`);
const caseDe = (page, p, c, n) => ligne(page, p, c).locator(`input[data-jour="${decaler(LUNDI, n)}"]`);
const bouton = (page) => page.locator('[data-action="enregistrer-semaine"]');
const envois = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/enregistrer_heures_semaine').map((a) => a.corps));
const choisir = (page, role, texte) => page.locator(`[data-role="${role}"]`).filter({ hasText: texte }).click();

test('L2-B7, B8, B10 et B22 l’onglet, la semaine, la grille du dessin (98 h, 3 884,00 €), sans défilement horizontal ni rouge', async ({ page }) => {
  await ouvrir(page, {}, { route: 'rentabilite/liste' });
  await page.locator('[data-onglet="heures"]').click();
  await expect(page).toHaveURL(/#\/rentabilite\/heures$/);
  await expect(r(page, 'semaine')).toHaveText(titreSemaine(LUNDI));
  await expect(page.locator('[data-onglet="heures"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('tr[data-ligne]')).toHaveCount(5);
  await expect(r(page, 'total-heures')).toHaveText('98 h');
  await expect(r(page, 'total-cout')).toHaveText('3 884,00 €');
  await expect(ligne(page, 1, 1).locator('[data-role="personne"]')).toContainText('38,00 € de l\'heure');
  await expect(ligne(page, 1, 2).locator('[data-role="personne"]')).toHaveText('');
  await expect(bouton(page)).toBeDisabled();
  expect(await page.evaluate(() => { const z = document.querySelector('.rentabilite-grille').parentElement; return z.scrollWidth <= z.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })).toBe(true);
  const places = () => page.locator('.rentabilite-grille thead th').evaluateAll((els) => els.map((e) => [Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().width)]));
  const avant = await places();
  await caseDe(page, 1, 1, 4).click();
  await caseDe(page, 1, 1, 4).fill('7,25');
  expect(await places()).toEqual(avant);
  await caseDe(page, 1, 1, 4).fill('');
  await page.mouse.click(5, 5);
  await capturer(page, '3-grille');
  const rouges = await page.locator('.page-rentabilite, .page-rentabilite *').evaluateAll((els) => els.filter((e) => e.checkVisibility()).flatMap((e) => { // sans erreur à l'écran : rien de visible en rouge
    const s = getComputedStyle(e);
    return ['color', 'backgroundColor', 'borderTopColor'].map((p) => s[p]).filter((c) => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && Number(m[1]) > 140 && Number(m[2]) < 160 && Number(m[3]) < 160 && Number(m[1]) - Number(m[2]) > 60 && Number(m[1]) - Number(m[3]) > 60; });
  }));
  expect(rouges).toEqual([]);
  await page.locator('[data-action="semaine-avant"]').click();
  await expect(r(page, 'semaine')).toHaveText(titreSemaine(AVANT));
  await expect(r(page, 'semaine-vide')).toHaveText('Aucune heure saisie cette semaine.');
  await capturer(page, '9-semaine-vide');
  await page.locator('[data-action="semaine-apres"]').click();
  await expect(r(page, 'total-heures')).toHaveText('98 h');
});

test('L2-B7 mode relié : ni onglet ni écran, l’adresse renvoie à la liste', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  await expect(page).toHaveURL(/#\/rentabilite\/liste$/);
  await expect(page.locator('[data-role="chantiers"]')).toBeVisible();
  await expect(page.locator('[data-onglet="heures"]')).toHaveCount(0);
});

test('L2-B9 et B14 R8 à l’écran : 8 h à 38,00 € font 304,00 € avant et après ; après le changement de taux, la case garde son coût et la neuve prend 40,00 ; seules les cases changées partent', async ({ page }) => {
  await ouvrir(page, { heures: [saisie(1, 1, decaler(LUNDI, 1), 2, 38)] });
  await caseDe(page, 1, 1, 0).fill('8');
  await expect(ligne(page, 1, 1).locator('[data-role="cout-ligne"]')).toHaveText('380,00 €');
  await expect(bouton(page)).toBeEnabled();
  await bouton(page).click();
  await expect(r(page, 'enregistre-a')).toContainText('Enregistré à ');
  await expect(ligne(page, 1, 1).locator('[data-role="cout-ligne"]')).toHaveText('380,00 €');
  await expect(bouton(page)).toBeDisabled();
  expect((await envois(page))[0]).toEqual({ lundi: LUNDI, cases: [{ personne_id: idPersonne(1), chantier_id: idDe(1), jour: LUNDI, heures: 8 }] });
  await page.evaluate(() => { window.__faux.ouvriers.find((o) => o.nom === 'Ouvrier A').taux_ht = 40; });
  await page.locator('[data-action="semaine-avant"]').click();
  await page.locator('[data-action="semaine-apres"]').click();
  await expect(ligne(page, 1, 1).locator('[data-role="cout-ligne"]')).toHaveText('380,00 €'); // 304 + 76 gardés
  await caseDe(page, 1, 1, 2).fill('8');
  await expect(ligne(page, 1, 1).locator('[data-role="cout-ligne"]')).toHaveText('700,00 €'); // + 320
  await caseDe(page, 1, 1, 1).fill('');
  await bouton(page).click();
  await expect(bouton(page)).toBeDisabled();
  expect((await envois(page)).at(-1).cases.map((c) => [c.jour, c.heures])).toEqual([[decaler(LUNDI, 1), 0], [decaler(LUNDI, 2), 8]]);
});

test('L2-B14 enregistrer puis retaper : la grille redevient saisissable', async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 1, 1, 4).fill('6');
  await bouton(page).click();
  await expect(r(page, 'enregistre-a')).toContainText('Enregistré à ');
  await expect(caseDe(page, 1, 1, 4)).toBeEditable();
  await caseDe(page, 1, 1, 4).fill('7');
  await expect(bouton(page)).toBeEnabled();
  await bouton(page).click();
  await expect.poll(async () => (await envois(page)).length).toBe(2);
  await expect(caseDe(page, 1, 1, 4)).toHaveValue('7');
});

test('L2-B14 pendant l’envoi la grille est figée : rien de tapé ne peut se perdre', async ({ page }) => {
  await ouvrir(page, { attenteHeures: 1500 });
  await caseDe(page, 1, 1, 4).fill('6');
  await bouton(page).click();
  await expect(caseDe(page, 1, 1, 5)).not.toBeEditable();
  await expect(page.locator('[data-role="rentabilite-heures-zone"]')).toHaveAttribute('inert', '');
  await expect(r(page, 'enregistre-a')).toContainText('Enregistré à ');
  await expect(caseDe(page, 1, 1, 5)).toBeEditable();
  await expect(page.locator('[data-role="rentabilite-heures-zone"]')).not.toHaveAttribute('inert', '');
});

test('L2-B13 « 7,5 » et « 7.25 » acceptés ; « 25 », « 7,1 », « abc » entourés de rouge et « Enregistrer » grisé ; Entrée passe à la case suivante', async ({ page }) => {
  await ouvrir(page);
  for (const v of ['7,5', '7.25']) {
    await caseDe(page, 1, 1, 4).fill(v);
    await expect(r(page, 'saisie-invalide')).toBeHidden();
    await expect(bouton(page)).toBeEnabled();
  }
  for (const v of ['25', '7,1', 'abc']) {
    await caseDe(page, 1, 1, 4).fill(v);
    await expect(caseDe(page, 1, 1, 4)).toHaveClass(/rentabilite-case-refusee/);
    await expect(caseDe(page, 1, 1, 4)).toHaveCSS('border-top-color', await couleurTheme(page, '--retard'));
    await expect(r(page, 'saisie-invalide')).toHaveCSS('color', await couleurTheme(page, '--retard'));
    await expect(r(page, 'saisie-invalide')).toHaveText('Les heures d\'un jour vont de 0 à 24, par quart d\'heure.');
    await expect(bouton(page)).toBeDisabled();
  }
  await capturer(page, '4-case-refusee');
  await caseDe(page, 1, 1, 4).press('Enter');
  await expect(caseDe(page, 1, 1, 5)).toBeFocused();
});

test('L2-B11 la personne sans taux est grisée dans le choix, avec sa bulle et le lien vers les Réglages', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="ajouter-personne"]').click();
  const d = page.locator('[data-role="entree-personne"]').filter({ hasText: 'Ouvrier D' });
  await expect(d).toBeDisabled();
  await expect(d).toContainText('Pas de taux');
  await expect(r(page, 'sans-taux').locator('.bulle-info')).toHaveText('Pas de taux : les heures de cette personne ne peuvent pas être saisies. Donne-lui un taux dans les Réglages.');
  await r(page, 'sans-taux').locator('.bouton-info').click();
  await capturer(page, '5-personne-sans-taux');
  await r(page, 'sans-taux').getByRole('link', { name: 'Ouvrir les Réglages' }).click();
  await expect(page).toHaveURL(/#\/reglages\/rentabilite\/reglages-rentabilite-taux$/);
  await expect(page.locator('#reglages-rentabilite-taux')).toBeVisible();
});

test('L2-B12 chantiers fermés jamais proposés ; une ligne sur un chantier terminé depuis est en lecture ; une paire présente n’est pas reproposée', async ({ page }) => {
  await ouvrir(page, { chantiers: chantiers({ 'Chantier C': { statut: 'termine', statut_fr: 'Terminé' } }) });
  await expect(ligne(page, 3, 3).locator('[data-role="mention"]')).toHaveText('terminé');
  for (const champ of await ligne(page, 3, 3).locator('input').all()) await expect(champ).not.toBeEditable();
  await page.locator('[data-action="ajouter-chantier"]').click();
  await choisir(page, 'entree-personne', 'Ouvrier A');
  const textes = await page.locator('[data-role="entree-chantier"]').allInnerTexts();
  expect(textes.map((t) => t.split(' ·')[0].trim())).toEqual(['Chantier D', 'Chantier E']);
  await choisir(page, 'entree-chantier', 'Chantier D');
  await expect(ligne(page, 1, 4)).toBeVisible();
});

test('L2-B15 refus du serveur : la phrase en rouge, la saisie reste à l’écran', ATTENDUES, async ({ page }) => {
  const message = 'Ce chantier est terminé : il ne reçoit plus d\'heures.';
  await ouvrir(page, { refusHeures: { statut: 409, code: 'chantier_termine', message } });
  await caseDe(page, 1, 1, 4).fill('6');
  await bouton(page).click();
  await expect(r(page, 'refus')).toHaveText(message);
  await expect(r(page, 'refus')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await expect(caseDe(page, 1, 1, 4)).toHaveValue('6');
  await expect(bouton(page)).toBeEnabled();
  await capturer(page, '6-refus-serveur');
});

test('L2-B16 changer de semaine ou quitter avec des heures non enregistrées demande confirmation', async ({ page }) => {
  await ouvrir(page);
  await caseDe(page, 1, 1, 4).fill('6');
  await page.locator('[data-action="semaine-avant"]').click();
  const fenetre = page.getByRole('dialog', { name: 'Heures non enregistrées' });
  await expect(fenetre.getByRole('button')).toContainText(['Annuler', 'Ne pas enregistrer', 'Enregistrer']);
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(r(page, 'semaine')).toHaveText(titreSemaine(LUNDI));
  await expect(caseDe(page, 1, 1, 4)).toHaveValue('6');
  await page.locator('[data-onglet="en-cours"]').click();
  const sortie = page.getByRole('dialog', { name: 'Quitter sans enregistrer ?' });
  await sortie.getByRole('button', { name: 'Rester' }).click();
  await expect(page).toHaveURL(/#\/rentabilite\/heures$/);
  await page.locator('[data-action="semaine-avant"]').click();
  await fenetre.getByRole('button', { name: 'Ne pas enregistrer' }).click();
  await expect(r(page, 'semaine')).toHaveText(titreSemaine(AVANT));
  expect(await envois(page)).toHaveLength(0);
});

test('L2-B17 « Recopier la semaine d’avant » remplit sans envoyer ; grisé avec sa raison ; lignes non recopiées dites', async ({ page }) => {
  await ouvrir(page, { heures: SEMAINE(AVANT), chantiers: chantiers({ 'Chantier C': { statut: 'suspendu', statut_fr: 'Suspendu' } }) });
  const recopier = page.locator('[data-action="recopier"]');
  await expect(recopier).toBeEnabled();
  await recopier.click();
  await expect(r(page, 'non-recopiees')).toHaveText('2 lignes non recopiées : chantier terminé ou personne sans taux.');
  await expect(r(page, 'total-heures')).toHaveText('55 h');
  await expect(bouton(page)).toBeEnabled();
  await expect(recopier).toBeDisabled();
  await expect(recopier).toHaveAttribute('title', 'Cette semaine a déjà des heures.');
  expect(await envois(page)).toHaveLength(0);
});

test('L2-B17 et B21 rien la semaine d’avant : grisé avec sa raison ; aucun salarié : la phrase', async ({ page }) => {
  await ouvrir(page, { heures: [] });
  await expect(page.locator('[data-action="recopier"]')).toBeDisabled();
  await expect(page.locator('[data-action="recopier"]')).toHaveAttribute('title', 'Aucune heure la semaine d\'avant.');
  await expect(r(page, 'semaine-vide')).toBeVisible();
  await page.evaluate(() => { window.__faux.ouvriers = []; });
  await page.locator('[data-action="semaine-avant"]').click();
  await expect(page.locator('[data-etat="aucun-salarie"]')).toContainText('Aucune personne à qui donner des heures. Ajoute-les dans les Réglages.');
  await capturer(page, '9-aucun-salarie');
});

test('L2-B21 lecture en panne : la phrase et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['heures'] });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Les heures n\'ont pas pu être lues.');
  await capturer(page, '10-grille-panne');
  await page.evaluate(() => { window.__faux.panne = []; });
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(r(page, 'total-heures')).toHaveText('98 h');
});

test('L2-B21 base sans la migration 208 : la phrase', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { sansHeures: true });
  await expect(page.locator('[data-etat="pas-installe"]')).toHaveText('Les heures ne sont pas encore installées dans cet espace.');
});

test('L2-B24 sauvegarde (Réglages) : toutes les heures enregistrées, une ligne par case, fichier daté', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-action="exporter-heures"]')).toHaveCount(0); // lot C : plus de bouton sur la semaine
  const fichier = await exporterDepuisReglages(page, 'Chantier', 'exporter-toutes-heures');
  expect(fichier.suggestedFilename()).toMatch(/\.csv$/);
  expect(readFileSync(await fichier.path(), 'utf8').trim().split('\r\n').length).toBeGreaterThanOrEqual(1 + SEMAINE(LUNDI).length);
});

test('L2-B21 base sans la migration 208 : liste et fiche disent « – ⓘ », jamais 0,00 € comme compté', ATTENDUES, async ({ page }) => {
  const phrase = 'Les heures ne se saisissent pas encore ici : la main-d\'œuvre n\'est pas comptée.';
  await ouvrir(page, { sansHeures: true }, { route: 'rentabilite/liste' });
  await expect(r(page, 'avis-main-oeuvre')).toHaveText(phrase);
  for (const role of ['main-oeuvre', 'total-main-oeuvre']) {
    const cases = page.locator(`[data-role="chantiers"] td[data-role="${role}"]`);
    await expect(cases.first().locator('[data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(cases.filter({ hasText: '0,00' })).toHaveCount(0);
  }
  await page.evaluate((id) => { window.location.hash = `#/rentabilite/chantier/${id}`; }, idDe(1));
  const carte = page.locator('[data-chiffre="main-oeuvre"]');
  await expect(carte.locator('.bulle-info')).toHaveText(phrase);
  await expect(carte).not.toContainText('0,00');
});

test('L2-B18 R10 la fiche : une ligne par personne ; le clic montre ses jours, même de plus de trois mois', async ({ page }) => {
  const vieux = decaler(LUNDI, -140);
  // Des chiffres qui s'accordent : 19,5 h à 38,00 € = 741,00 € ; marge = 48 000 − 14 250 − 741.
  const ici = { chantier_id: ID };
  await ouvrir(page, {
    heures: [saisie(1, 1, vieux, 7.5, 38, ici), saisie(1, 1, LUNDI, 8, 38, ici), saisie(2, 1, LUNDI, 4, 38, ici)], chantiers: null, vendus: [venduLe(1, 48000)],
    factures: [facture(9, { montant_ht: 9500 }), facture(5, { montant_ht: 4750, categories: ['sous_traitants'], sous_traitance_ht: 4750 })],
    chiffres: { main_oeuvre_ht: 741, heures: 19.5, marge_ht: 33009, marge_pct: 68.8 },
  }, { route: `rentabilite/chantier/${ID}` });
  const bloc = r(page, 'bloc-main-oeuvre');
  await expect(bloc.locator('tr[data-personne]')).toHaveCount(2);
  const a = bloc.locator(`tr[data-personne="${idPersonne(1)}"]`);
  await expect(a.locator('td')).toContainText(['Ouvrier A', '15,5 h', '589,00 €']);
  await expect(bloc).toContainText('Un clic sur une personne montre ses heures jour par jour.');
  await a.click();
  await expect(bloc.locator('tr[data-jour]')).toHaveCount(2);
  await expect(bloc.locator('tr[data-jour]').last()).toContainText(vieux.split('-').reverse().join('/'));
  await expect(page.locator('[data-chiffre="main-oeuvre"]')).toContainText('741,00');
  await expect(page.locator('[data-chiffre="marge"]')).toContainText('33 009,00'.replace(' ', '\u202f'));
  await bloc.scrollIntoViewIfNeeded();
  await capturer(page, '7-fiche-personne-depliee');
  await a.click();
  await expect(bloc.locator('tr[data-jour]')).toHaveCount(0);
});

test('L2-B21 la fiche : heures en panne « Réessayer » ; base sans 208 : la phrase', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['heures'] }, { route: `rentabilite/chantier/${idDe(1)}` });
  const bloc = r(page, 'bloc-main-oeuvre');
  await expect(bloc.locator('[data-etat="erreur"]')).toContainText('Pas disponible pour l\'instant');
  await page.evaluate(() => { window.__faux.panne = []; window.__faux.sansHeures = true; });
  await bloc.getByRole('button', { name: 'Réessayer' }).click();
  await expect(bloc.locator('[data-etat="pas-installe"]')).toHaveText('Les heures ne sont pas encore installées dans cet espace.');
});
