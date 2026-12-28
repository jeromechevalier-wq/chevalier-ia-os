// A21 (22/12/2026, dessin v3 validé) : « Comparer les deux factures » et les deux gestes sous l'alerte « Une facture de ce fournisseur porte déjà ce numéro ».
// Un test par critère du brief (le nom commence par son numéro). Ordinateur seulement. Faux réseau : _faux-reseau-factures-onglets.js, plus ici (script posé APRÈS lui) les vues de la
// correction à la main dont l'alerte a besoin (074). Données inventées (dépôt public) : « Point Q Matériaux », a1 et a14 au même numéro.
// Captures de recette (900 px de large, sans le menu) écrites seulement si CAPTURES_A21 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau, SIREN_PP } from './_faux-reseau-factures-onglets.js';

const NUMERO = 'FA-2026-0412';
const ALERTE = '[data-role="avertissements-correction"]';
const GESTES = '[data-role="gestes-doublon"]';
const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const bouton = (page, cle) => page.locator(`${GESTES} [data-action="doublon-${cle}"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const sousActif = (page) => page.locator(`${SOUS} [role="tab"][aria-selected="true"]`);
const hash = (page) => page.evaluate(() => location.hash);
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c && a.methode === 'POST').map((a) => a.corps), chemin);
const dialogue = (page) => page.getByRole('dialog');

/**
 * Faux réseau + l'alerte : a14 porte le même numéro que a1 ; `doublons` = les paires de la vue v_factures_doublons_possibles (par défaut a1 → a14) ;
 * `retouches` : champs des factures. Comme la vraie vue (160, DBL1), une paire dont l'une des deux factures est rejetée n'est plus rendue ; `course` : la vue a été lue AVANT le rejet
 * de l'autre (l'alerte est affichée, le clic découvre le rejet). `memesLignes` : a14 porte les mêmes lignes que a1 (pour « Doublon probable »).
 */
async function demarrer(page, { route = 'achatsfactures/examiner/a1', doublons = [{ facture_id: 'a1', autre_facture_id: 'a14' }], retouches = {}, course = false, memesLignes = false, attendreAlerte = true, points = false } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, retouches: { a14: { numero: NUMERO, montant_ht: 80, date_facture: '2026-12-13' }, ...retouches } });
  await page.addInitScript(({ doublons: paires, siren, course: enCourse, memesLignes: memes, points: avecPoints }) => {
    const base = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const pour = (l, u) => { const v = u.searchParams.get('facture_id'); return v?.startsWith('eq.') ? l.filter((x) => String(x.facture_id) === v.slice(3)) : l; };
    window.__faux.doublons = paires;
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/v_factures_corrections_etat') {
        return liste(pour(window.__faux.factures.map((f) => ({ facture_id: f.id, fournisseur_siren_affiche: f.fournisseur_siren ?? siren, fournisseur_siret_affiche: null, siren_saisi_a_la_main: false, nb_corrections_en_vigueur: 0, lecture_corrigee: false })), u));
      }
      if (avecPoints && u.pathname === '/rest/v1/v_factures_points_acquittes') return liste(window.__faux.points ?? []);
      if (avecPoints && u.pathname === '/action/acquitter_point_facture') {
        window.__faux.points = [{ id: 'p1', ...JSON.parse(init.body), cree_le: new Date().toISOString(), cree_par: 'test', par_ou: 'ecran' }];
        return rep({ ok: true, deja: false });
      }
      if (u.pathname === '/rest/v1/v_factures_doublons_possibles') {
        const rejetee = (id) => window.__faux.factures.find((f) => f.id === id)?.statut === 'refusee';
        return liste(pour(window.__faux.doublons.filter((p) => enCourse || (!rejetee(p.facture_id) && !rejetee(p.autre_facture_id))), u));
      }
      if (memes && u.pathname === '/rest/v1/lignes_facture' && /\b(a1|a14)\b/.test(u.searchParams.get('facture_id') ?? '')) {
        const deA1 = await (await base(`${u.origin}/rest/v1/lignes_facture?facture_id=eq.a1`, { ...init, interne: true })).json();
        return liste(['a1', 'a14'].filter((id) => new RegExp(`\\b${id}\\b`).test(u.searchParams.get('facture_id'))).flatMap((id) => deA1.map((l) => ({ ...l, facture_id: id }))));
      }
      return base(url, init);
    };
  }, { doublons, siren: SIREN_PP, course, memesLignes, points });
  await connecter(page, undefined, { route });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  if (doublons.some((p) => route.endsWith(`/${p.facture_id}`)) && attendreAlerte) await expect(page.locator(ALERTE)).toBeVisible();
}

/** Capture de recette : 900 px de large à partir de la cible (le menu n'y est pas), si CAPTURES_A21 est donné. */
async function capturer(page, nom, cible = page.locator(ALERTE), hauteur = 700) {
  if (!process.env.CAPTURES_A21) return;
  const visible = cible.filter({ visible: true }).first(); // un sous-onglet caché garde sa page : on vise celle qu'on voit
  await visible.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.mouse.move(0, 0);
  const b = await visible.boundingBox();
  const menu = await page.locator('.menu').first().boundingBox().catch(() => null);
  const gauche = Math.max(menu ? menu.x + menu.width : 0, Math.min(b.x - 24, 1440 - 900));
  const haut = Math.max(0, Math.min(b.y - 120, 900 - hauteur));
  await page.screenshot({ path: `${process.env.CAPTURES_A21}/${nom}.png`, clip: { x: gauche, y: haut, width: 900, height: hauteur }, animations: 'disabled' });
}

test('C1 les trois boutons sous l’alerte : dans l’ordre et au style du dessin ; sans doublon, aucun bouton', async ({ page }) => {
  await demarrer(page);
  const alerte = page.locator(ALERTE);
  await expect(alerte.locator('[data-avertissement="doublon_possible"]')).toContainText('Attention : Une facture de ce fournisseur porte déjà ce numéro. Ouvrir l’autre facture');
  await expect(alerte.locator('[data-role="autre-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/a14$/);
  const libelles = await page.locator(`${GESTES} button`).evaluateAll((els) => els.map((e) => e.textContent.trim()));
  expect(libelles).toEqual(['Comparer les deux factures', 'Garder celle-ci', 'Rejeter celle-ci']);
  await expect(bouton(page, 'comparer')).toHaveClass(/bouton-principal/);
  await expect(bouton(page, 'comparer').locator('svg')).toHaveCount(1); // ⇄
  await expect(bouton(page, 'garder')).toHaveClass(/corr-doublon-garder/);
  await expect(bouton(page, 'rejeter')).toHaveClass(/corr-doublon-rejeter/);
  for (const cle of ['comparer', 'garder', 'rejeter']) await expect(bouton(page, cle)).toHaveClass(/bouton-petit/);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.id === 'eq.a14').length)).toBe(0); // C13 : rien n'est lu de l'autre à l'affichage
  await capturer(page, 'C1-alerte-trois-boutons');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capturer(page, 'C1-alerte-trois-boutons-sombre');
});

test('C1 sans doublon (la vue ne désigne aucune autre facture) : aucune alerte, aucun bouton', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await expect(page.locator(GESTES)).toHaveCount(0);
});

test('C2 Comparer ouvre les deux factures dans l’onglet du fournisseur, la regardée active, titres normaux', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/fournisseur/fo1/a1' });
  await bouton(page, 'comparer').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche fournisseur', NUMERO, expect.any(String)]);
  const noms = await sousNoms(page);
  expect(noms.slice(1).every((n) => n === NUMERO || n === 'Facture')).toBe(true); // titres normaux (« Facture » tant que l'autre n'a pas été regardée, puis son numéro)
  await expect(sousActif(page)).toContainText(NUMERO);
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1); // un seul onglet du haut : le fournisseur
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await capturer(page, 'C2-deux-onglets', page.locator(SOUS));
});

test('C3 rien n’est ajouté dans les onglets ; la fiche de départ GARDE ses boutons (la vue 074 est à sens unique) ; l’autre, ouverte par « Comparer », n’en a pas', async ({ page }) => {
  // Vue à sens unique (comme la vraie) : a1 → a14 ; a14 porte sa propre alerte vers une troisième facture (a5), pour vérifier qu'elle n'a pas de boutons quand « Comparer » l'ouvre.
  await demarrer(page, { route: 'achatsfactures/fournisseur/fo1/a1', doublons: [{ facture_id: 'a1', autre_facture_id: 'a14' }, { facture_id: 'a14', autre_facture_id: 'a5' }] });
  await bouton(page, 'comparer').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await expect(page.locator(ALERTE)).toBeVisible();
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3); // la fiche de départ garde ses boutons
  await capturer(page, 'C3-depart-garde-ses-boutons');
  // L'onglet de l'autre facture : l'alerte comme aujourd'hui (texte + lien), aucun bouton, aucun bandeau.
  await page.locator(`${SOUS} [role="tab"]`).nth(2).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(page.locator(`${ALERTE} [data-role="autre-facture"]`)).toBeVisible();
  await expect(page.locator(GESTES)).toHaveCount(0);
  await expect(page.locator('[data-action^="doublon-"]')).toHaveCount(0);
  await capturer(page, 'C3-onglet-normal');
  // Retour à l'onglet de départ par la barre : les boutons y sont toujours.
  await page.locator(`${SOUS} [role="tab"]`).nth(1).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3);
});

test('C3 la facture ouverte par « Comparer » retrouve ses boutons quand on y revient autrement : adresse tapée, puis rouverte depuis la liste', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/fournisseur/fo1/a1', doublons: [{ facture_id: 'a1', autre_facture_id: 'a14' }, { facture_id: 'a14', autre_facture_id: 'a5' }] });
  await bouton(page, 'comparer').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await page.locator(`${SOUS} [role="tab"]`).nth(2).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(page.locator(`${ALERTE} [data-role="autre-facture"]`)).toBeVisible();
  await expect(page.locator(GESTES)).toHaveCount(0);
  // Adresse tapée (même chemin que le lien « Ouvrir l'autre facture », la recherche ou « ‹ n sur N › ») : les boutons reviennent.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a14'; });
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3);
  // Une nouvelle comparaison depuis a1, puis la liste : rouverte depuis la liste = boutons revenus.
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1/a1'; });
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3);
  await bouton(page, 'comparer').click();
  await page.locator(`${SOUS} [role="tab"]`).nth(2).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(page.locator(GESTES)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('tr[data-facture="a14"]')).toBeVisible();
  await page.locator('tr[data-facture="a14"] td[data-role="date"]').click();
  await expect.poll(() => hash(page)).toMatch(/a14$/);
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3);
  await capturer(page, 'C3-rouverte-depuis-la-liste');
});

test('C4 Comparer ne crée jamais de doublon d’onglet : l’autre déjà ouverte, toujours deux sous-onglets de facture', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/fournisseur/fo1/a14' });
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1/a1'; });
  await expect(page.locator(ALERTE)).toBeVisible();
  await expect.poll(() => sousNoms(page)).toHaveLength(3);
  await bouton(page, 'comparer').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await page.waitForTimeout(300);
  expect(await sousNoms(page)).toHaveLength(3); // Fiche fournisseur + les deux factures, jamais une troisième
  await capturer(page, 'C4-pas-de-doublon', page.locator(SOUS));
});

test('C5 Garder celle-ci : confirmation d’un clic (les deux factures), l’autre est rejetée comme doublon par la porte, celle-ci reste ; l’alerte et ses boutons disparaissent (DBL1)', async ({ page }) => {
  await demarrer(page);
  await bouton(page, 'garder').click();
  await expect(dialogue(page)).toContainText('Garder la facture N° FA-2026-0412');
  await expect(dialogue(page)).toContainText('et rejeter l’autre (N° FA-2026-0412 du 13/12/2026, 80,00 € HT) comme doublon ? Tu pourras annuler le rejet.');
  await capturer(page, 'C5-confirmation', dialogue(page), 500);
  await dialogue(page).getByRole('button', { name: 'Oui, garder celle-ci' }).click();
  await expect.poll(() => appels(page, '/action/rejeter_facture')).toEqual([{ facture_id: 'a14', motif_type: 'doublon', phrase: null, original_id: 'a1', ancien_statut_vu: 'a_valider' }]);
  await expect(page.locator('.toast').filter({ hasText: 'rejetée' })).toBeVisible();
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('a_valider');
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toHaveCount(0);
  await expect(page.locator(GESTES)).toHaveCount(0);
  await capturer(page, 'C5-apres', page.locator('[data-bloc="champs"]'));
});

test('C6 Rejeter celle-ci : confirmation d’un clic, rejet par la porte (original = l’autre), vignette « Annuler » qui rend la facture', async ({ page }) => {
  await demarrer(page);
  await bouton(page, 'rejeter').click();
  await expect(dialogue(page)).toContainText('Rejeter la facture N° FA-2026-0412');
  await dialogue(page).getByRole('button', { name: 'Oui, rejeter celle-ci' }).click();
  await expect.poll(() => appels(page, '/action/rejeter_facture')).toEqual([{ facture_id: 'a1', motif_type: 'doublon', phrase: null, original_id: 'a14', ancien_statut_vu: 'a_valider' }]);
  const vignette = page.locator('.toast').filter({ hasText: 'rejetée' });
  await expect(vignette).toBeVisible();
  await capturer(page, 'C6-rejetee', vignette, 500);
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('a_valider'); // rien n'est supprimé
});

test('C7 A2-6 pas de bouton « Les deux comptent : acquitter » (décision du 22/12/2026, gardée par « Acquitter 2 ») : absent de la fiche, aucune ÉCRITURE d’acquittement', async ({ page }) => {
  await demarrer(page);
  await expect(page.locator(`${GESTES} button`)).toHaveCount(3);
  await expect(bouton(page, 'les-deux')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Les deux comptent/ })).toHaveCount(0);
  await expect(page.locator(ALERTE)).not.toContainText(/acquitter/i);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.methode !== 'GET' && /acquitte/.test(a.chemin)).length)).toBe(0);
});

test('C8 l’autre facture a disparu ou est déjà rejetée : message court dans l’alerte, Comparer et le geste concerné grisés avec leur raison, aucun onglet vide', async ({ page }) => {
  await demarrer(page, { doublons: [{ facture_id: 'a1', autre_facture_id: 'a99' }] });
  await bouton(page, 'comparer').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture n’existe plus.');
  await expect(bouton(page, 'comparer')).toBeDisabled();
  await expect(bouton(page, 'garder')).toBeDisabled();
  await expect(bouton(page, 'rejeter')).toBeEnabled();
  expect(await hash(page)).toBe('#/achatsfactures/examiner/a1'); // aucun onglet ouvert
  await capturer(page, 'C8-autre-disparue');
});

test('C8 l’autre facture est déjà rejetée : lu au clic, « Garder » et « Comparer » grisés', async ({ page }) => {
  await demarrer(page, { course: true, retouches: { a14: { numero: NUMERO, montant_ht: 80, date_facture: '2026-12-13', statut: 'refusee' } } });
  await bouton(page, 'garder').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture est déjà rejetée.');
  await expect(dialogue(page)).toHaveCount(0);
  await expect(bouton(page, 'garder')).toBeDisabled();
  await expect(bouton(page, 'comparer')).toBeDisabled();
  await expect(bouton(page, 'rejeter')).toBeEnabled();
  expect(await appels(page, '/action/rejeter_facture')).toEqual([]);
});

test('C9 compte en lecture seule : les deux gestes d’écriture grisés avec leur raison, « Comparer » reste', async ({ page }) => {
  // Le rôle est noté par la coque à chaque écran : on le change ici, puis un geste qui redessine la fiche sans changer d'adresse (« Comparer » avec une autre facture disparue).
  await demarrer(page, { doublons: [{ facture_id: 'a1', autre_facture_id: 'a99' }] });
  await expect(bouton(page, 'garder')).toBeEnabled();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await bouton(page, 'comparer').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture n’existe plus.');
  for (const cle of ['garder', 'rejeter']) await expect(bouton(page, cle)).toBeDisabled();
  await expect(page.locator(`${GESTES} .bulle-info`).filter({ hasText: 'Compte en lecture seule' })).toHaveCount(2);
  await capturer(page, 'C9-lecteur');
});

test('C9 refus et panne dits dans l’alerte, rien à moitié fait, un double clic n’écrit qu’une fois', async ({ page }) => {
  await demarrer(page);
  // Un rejet refusé par la porte : jamais « rejetée » à l'écran ; deux clics de suite sur « Oui » n'écrivent qu'une fois.
  await page.evaluate(() => { window.__faux.refusRejet = { code: 'deja_traitee', message: 'Cette facture a déjà été traitée.' }; });
  await bouton(page, 'rejeter').click();
  await dialogue(page).getByRole('button', { name: 'Oui, rejeter celle-ci' }).evaluate((b) => { b.click(); b.click(); });
  await expect(page.locator(`${GESTES} [data-erreur="doublon"]`)).toContainText('Le rejet n’a pas pu être enregistré.');
  expect(await appels(page, '/action/rejeter_facture')).toHaveLength(1);
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toBeVisible(); // l'alerte reste
  await expect(bouton(page, 'rejeter')).toBeEnabled();
  await capturer(page, 'C9-refus');
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('a_valider');
  await expect(page.locator('.toast').filter({ hasText: 'rejetée' })).toHaveCount(0);
});

test('C10 donnée manquante : l’autre facture sans numéro, date ni montant : la confirmation dit « – ⓘ » avec la raison', async ({ page }) => {
  await demarrer(page, { retouches: { a14: { numero: null, montant_ht: null, date_facture: null } } });
  await bouton(page, 'garder').click();
  const manque = dialogue(page).locator('[data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(3);
  await expect(dialogue(page).locator('.bulle-info').filter({ hasText: 'Montant non lu sur cette facture' })).toHaveCount(1);
  await capturer(page, 'C10-donnee-manquante', dialogue(page), 500);
});

test('C11 dans la fiche, « Garder » et « Rejeter » ne sont que sous l’alerte ; « Nos contrôles » a « Comparer » seul sur la ligne « Doublon » (28/12/2026)', async ({ page }) => {
  await demarrer(page);
  await expect(page.locator(`${ALERTE} ${GESTES}`)).toHaveCount(1);
  await expect(page.locator('[data-controle="correction-doublon_possible"] button')).toHaveCount(0);
  await expect(page.locator('.liste-controles [data-action^="doublon-"]')).toHaveText(['Comparer les deux factures']);
  await expect(page.locator(`[data-controle="doublon"] [data-action="doublon-comparer"]`)).toBeVisible();
  await expect(page.locator('[data-action="doublon-garder"], [data-action="doublon-rejeter"]')).toHaveCount(2);
  await capturer(page, 'C11-liste-et-controles', page.locator('.liste-controles'));
});

test('C11 la liste des factures n’a aucun des trois boutons', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('tr[data-facture="a1"]')).toBeVisible();
  await expect(page.locator('[data-action^="doublon-"]')).toHaveCount(0);
});

test('C12 inventaire intact : le lien « Ouvrir l’autre facture », le bouton « Rejeter la facture » et sa fenêtre à motifs restent', async ({ page }) => {
  await demarrer(page);
  await expect(page.locator(`${ALERTE} [data-role="autre-facture"]`)).toHaveText('Ouvrir l’autre facture');
  const rejeter = page.locator('[data-action="rejeter"]').first();
  await expect(rejeter).toBeVisible();
  await rejeter.click();
  await expect(dialogue(page)).toContainText('Pourquoi ?');
  await capturer(page, 'C12-inventaire', dialogue(page), 600);
});

// ---------- DBL1 (22/12/2026) : une copie rejetée ne compte plus. Captures : CAPTURES_A21, noms DBL1-n-…
const COPIE = { numero: NUMERO, montant_ht: 1284.5, montant_tva: 256.9, montant_ttc: 1541.4, date_facture: '2026-12-13' };

test('1 DBL1 fiche gardée dont la copie est rejetée : « Doublon probable (même contenu) » est vert ; avant le rejet il ne l’était pas', async ({ page }) => {
  await demarrer(page, { memesLignes: true, retouches: { a14: COPIE } });
  const ligne = page.locator('.liste-controles li').filter({ hasText: 'Doublon probable (même contenu)' });
  await expect(ligne).toContainText('Ressemble à la facture');
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'a14').statut = 'refusee'; location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('tr[data-facture="a1"]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; });
  await expect(ligne).toContainText('Aucune autre facture de ce fournisseur ne lui ressemble');
  await expect(ligne).not.toContainText('rejetée');
  await capturer(page, 'DBL1-1-fiche-gardee-controles', ligne);
});

test('2 DBL1 fiche gardée : plus d’alerte « porte déjà ce numéro » quand l’autre est rejetée', async ({ page }) => {
  await demarrer(page, { attendreAlerte: false, retouches: { a14: { ...COPIE, statut: 'refusee' } } });
  await expect(page.locator('.liste-controles')).toBeVisible();
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toHaveCount(0);
  await expect(page.locator(GESTES)).toHaveCount(0);
  await capturer(page, 'DBL1-2-fiche-gardee-sans-alerte', page.locator('[data-bloc="champs"]'));
});

test('3 DBL1 fiche rejetée : ni alerte ni boutons ; son bandeau de rejet (motif, facture d’origine) reste', async ({ page }) => {
  await demarrer(page, { retouches: { a14: COPIE } });
  await bouton(page, 'garder').click();
  await dialogue(page).getByRole('button', { name: 'Oui, garder celle-ci' }).click();
  await expect(page.locator(GESTES)).toHaveCount(0);
  await page.evaluate(() => { window.__faux.doublons = [{ facture_id: 'a14', autre_facture_id: 'a1' }]; location.hash = '#/achatsfactures/examiner/a14'; }); // la copie rejetée, sans clé, réclamerait
  const bandeau = page.locator('[data-role="bandeau-rejet"]').filter({ visible: true });
  await expect(bandeau.locator('[data-role="rejet-titre"]')).toContainText('Rejetée : Doublon');
  await expect(bandeau.locator('[data-role="rejet-original"]')).toBeVisible();
  await expect(bandeau.locator('[data-action="annuler-rejet"]')).toBeVisible();
  await expect(page.locator('[data-avertissement="doublon_possible"]').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator(GESTES).filter({ visible: true })).toHaveCount(0);
  await capturer(page, 'DBL1-3-fiche-rejetee', bandeau);
});

// ---------- 28/12/2026 : « Comparer » sur un soupçon de doublon (lignes de « Nos contrôles »). Captures : CAPTURES_A21, noms P-… ----------
const PROBABLE = { memesLignes: true, doublons: [], retouches: { a14: { ...COPIE, numero: 'FA-2026-0999' } } };
const ligneProbable = (page) => page.locator('[data-controle="doublon_contenu"]').filter({ visible: true });
const POINT = '[data-role="comparer-du-point"]';

test('P1 « Doublon probable » : « Comparer les deux factures » ouvre les deux sous-onglets voisins ; lien et gestes du point restent ; rien dans l’autre', async ({ page }) => {
  await demarrer(page, { ...PROBABLE, route: 'achatsfactures/fournisseur/fo1/a1', points: true });
  const ligne = ligneProbable(page);
  await expect(ligne).toContainText('Ressemble à la facture');
  await expect(ligne.locator('[data-role="autre-facture"]')).toBeVisible();
  await expect(ligne.locator('[data-action="acquitter"]')).toBeVisible();
  await expect(ligne.locator('[data-action="rejeter-depuis-le-point"]')).toBeVisible();
  await capturer(page, 'P1-ligne-doublon-probable', ligne, 500);
  await expect(ligne.locator(`${POINT} button`)).toHaveText(['Comparer les deux factures']); // ni « Garder » ni « Rejeter celle-ci » ici
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.id === 'eq.a14').length)).toBe(0);
  await ligne.locator('[data-action="doublon-comparer"]').click();
  await expect.poll(() => sousNoms(page)).toHaveLength(3);
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await capturer(page, 'P1-deux-sous-onglets', page.locator(SOUS));
  await page.locator(`${SOUS} [role="tab"]`).nth(2).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(ligneProbable(page).locator('[data-role="autre-facture"]')).toBeVisible();
  await expect(page.locator(POINT).filter({ visible: true })).toHaveCount(0);
});

test('P2 « Doublon probable » : l’autre rejetée ou introuvable entre-temps : la phrase est dite, « Comparer » grisé, aucun onglet ouvert', async ({ page }) => {
  for (const [geste, phrase] of [['rejetee', 'L’autre facture est déjà rejetée.'], ['disparue', 'L’autre facture n’existe plus.']]) {
    if (geste === 'rejetee') await demarrer(page, { ...PROBABLE });
    else { await page.reload(); await expect(ligneProbable(page)).toContainText('Ressemble à la facture'); }
    await expect(ligneProbable(page).locator('[data-action="doublon-comparer"]')).toBeEnabled();
    await page.evaluate((g) => {
      const l = window.__faux.factures;
      if (g === 'rejetee') l.find((f) => f.id === 'a14').statut = 'refusee'; else l.splice(l.findIndex((f) => f.id === 'a14'), 1);
    }, geste);
    await ligneProbable(page).locator('[data-action="doublon-comparer"]').click();
    await expect(ligneProbable(page).locator('[data-role="etat-autre"]')).toHaveText(phrase);
    await expect(ligneProbable(page).locator('[data-action="doublon-comparer"]')).toBeDisabled();
    expect(await hash(page)).toBe('#/achatsfactures/examiner/a1');
  }
});

test('P4 « Doublon probable » acquitté : plus de soupçon, plus de « Comparer » ; le lien reste', async ({ page }) => {
  await demarrer(page, { ...PROBABLE, points: true });
  const ligne = ligneProbable(page);
  await expect(ligne.locator('[data-action="doublon-comparer"]')).toBeVisible();
  await ligne.locator('[data-action="acquitter"]').click();
  await expect(ligne.locator('[data-role="acquittement"]')).toBeVisible();
  await expect(ligne.locator('[data-action="doublon-comparer"]')).toHaveCount(0);
  await expect(ligne.locator('[data-role="autre-facture"]')).toBeVisible();
});

test('P3 « Doublon probable » chez un fournisseur sans fiche : les deux sous-onglets sous le nom lu', async ({ page }) => {
  const SANS = { fournisseur: 'Atelier Fictif', fournisseur_siren: '600000006', fournisseur_siret: null, etablissement_id: null, extraction: null };
  await demarrer(page, { memesLignes: true, doublons: [], retouches: { a1: SANS, a14: { ...COPIE, numero: 'FA-2026-0999', ...SANS } } });
  await ligneProbable(page).locator('[data-action="doublon-comparer"]').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur-sans-fiche/Atelier%20Fictif/a1');
  await expect.poll(() => sousNoms(page)).toHaveLength(3);
  await expect(page.locator(`${BARRE} [role="tab"]`)).toHaveCount(1);
});
