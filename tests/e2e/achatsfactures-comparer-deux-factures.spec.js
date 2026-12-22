// A21 (22/12/2026, dessin v3 validé) : « Comparer les deux factures » et les trois gestes sous l'alerte « Une facture de ce fournisseur porte déjà ce numéro ».
// Un test par critère du brief (le nom commence par son numéro). Ordinateur seulement. Faux réseau : _faux-reseau-factures-onglets.js, plus ici (script posé APRÈS lui) les vues de la
// correction à la main dont l'alerte a besoin (074) et les deux portes de l'acquittement (142). Données inventées (dépôt public) : « Point Q Matériaux », a1 et a14 au même numéro.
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
 * `retouches` : champs des factures ; `refusAcquittement` : la porte refuse ({ code, message }).
 */
async function demarrer(page, { route = 'achatsfactures/examiner/a1', doublons = [{ facture_id: 'a1', autre_facture_id: 'a14' }], retouches = {}, refusAcquittement = null } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, retouches: { a14: { numero: NUMERO, montant_ht: 80, date_facture: '2026-12-13' }, ...retouches } });
  await page.addInitScript(({ doublons: paires, siren, refus }) => {
    const base = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const pour = (l, u) => { const v = u.searchParams.get('facture_id'); return v?.startsWith('eq.') ? l.filter((x) => String(x.facture_id) === v.slice(3)) : l; };
    window.__faux.doublons = paires;
    window.__faux.refusAcquittement = refus;
    window.__faux.dejaAcquitte = false;
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/v_factures_corrections_etat') {
        return liste(pour(window.__faux.factures.map((f) => ({ facture_id: f.id, fournisseur_siren_affiche: f.fournisseur_siren ?? siren, fournisseur_siret_affiche: null, siren_saisi_a_la_main: false, nb_corrections_en_vigueur: 0, lecture_corrigee: false })), u));
      }
      if (u.pathname === '/rest/v1/v_factures_doublons_possibles') return liste(pour(window.__faux.doublons, u));
      if (u.pathname === '/action/acquitter_point_facture' || u.pathname === '/action/annuler_acquittement_point') {
        const corps = JSON.parse(init.body);
        window.__appels.push({ methode: 'POST', chemin: u.pathname, corps });
        for (const a of [...window.__faux.attentes]) if (a.chemin === u.pathname) await a.promesse;
        if (window.__faux.refusAcquittement) return rep({ ok: false, ...window.__faux.refusAcquittement }, 409);
        return rep(u.pathname.endsWith('acquitter_point_facture') ? { ok: true, id: '00000000-0000-4000-8000-000000000001', deja_acquitte: window.__faux.dejaAcquitte === true } : { ok: true, annule: true });
      }
      return base(url, init);
    };
  }, { doublons, siren: SIREN_PP, refus: refusAcquittement });
  await connecter(page, undefined, { route });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  if (doublons.some((p) => route.endsWith(`/${p.facture_id}`))) await expect(page.locator(ALERTE)).toBeVisible();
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

test('C1 les quatre boutons sous l’alerte, et seulement là : dans l’ordre et au style du dessin ; sans doublon, aucun bouton', async ({ page }) => {
  await demarrer(page);
  const alerte = page.locator(ALERTE);
  await expect(alerte.locator('[data-avertissement="doublon_possible"]')).toContainText('Attention : Une facture de ce fournisseur porte déjà ce numéro. Ouvrir l’autre facture');
  await expect(alerte.locator('[data-role="autre-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/a14$/);
  const libelles = await page.locator(`${GESTES} button`).evaluateAll((els) => els.map((e) => e.textContent.trim()));
  expect(libelles).toEqual(['Comparer les deux factures', 'Garder celle-ci', 'Rejeter celle-ci', 'Les deux comptent : acquitter']);
  await expect(bouton(page, 'comparer')).toHaveClass(/bouton-principal/);
  await expect(bouton(page, 'comparer').locator('svg')).toHaveCount(1); // ⇄
  await expect(bouton(page, 'garder')).toHaveClass(/corr-doublon-garder/);
  await expect(bouton(page, 'rejeter')).toHaveClass(/corr-doublon-rejeter/);
  for (const cle of ['comparer', 'garder', 'rejeter', 'les-deux']) await expect(bouton(page, cle)).toHaveClass(/bouton-petit/);
  // « Les deux comptent » est sur la ligne du dessous.
  const [b1, b4] = [await bouton(page, 'comparer').boundingBox(), await bouton(page, 'les-deux').boundingBox()];
  expect(b4.y).toBeGreaterThan(b1.y + b1.height - 1);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.id === 'eq.a14').length)).toBe(0); // C13 : rien n'est lu de l'autre à l'affichage
  await capturer(page, 'C1-alerte-quatre-boutons');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capturer(page, 'C1-alerte-quatre-boutons-sombre');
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
  await expect(page.locator(`${GESTES} button`)).toHaveCount(4); // la fiche de départ garde ses boutons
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
  await expect(page.locator(`${GESTES} button`)).toHaveCount(4);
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
  await expect(page.locator(`${GESTES} button`)).toHaveCount(4);
  // Une nouvelle comparaison depuis a1, puis la liste : rouverte depuis la liste = boutons revenus.
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1/a1'; });
  await expect(page.locator(`${GESTES} button`)).toHaveCount(4);
  await bouton(page, 'comparer').click();
  await page.locator(`${SOUS} [role="tab"]`).nth(2).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a14');
  await expect(page.locator(GESTES)).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('tr[data-facture="a14"]')).toBeVisible();
  await page.locator('tr[data-facture="a14"] td[data-role="date"]').click();
  await expect.poll(() => hash(page)).toMatch(/a14$/);
  await expect(page.locator(`${GESTES} button`)).toHaveCount(4);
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

test('C5 Garder celle-ci : confirmation d’un clic (les deux factures), l’autre est rejetée comme doublon par la porte, celle-ci reste ; l’alerte le dit', async ({ page }) => {
  await demarrer(page);
  await bouton(page, 'garder').click();
  await expect(dialogue(page)).toContainText('Garder la facture N° FA-2026-0412');
  await expect(dialogue(page)).toContainText('et rejeter l’autre (N° FA-2026-0412 du 13/12/2026, 80,00 € HT) comme doublon ? Tu pourras annuler le rejet.');
  await capturer(page, 'C5-confirmation', dialogue(page), 500);
  await dialogue(page).getByRole('button', { name: 'Oui, garder celle-ci' }).click();
  await expect.poll(() => appels(page, '/action/rejeter_facture')).toEqual([{ facture_id: 'a14', motif_type: 'doublon', phrase: null, original_id: 'a1', ancien_statut_vu: 'a_valider' }]);
  await expect(page.locator('.toast').filter({ hasText: 'rejetée' })).toBeVisible();
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a1').statut)).toBe('a_valider');
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture est déjà rejetée.');
  await expect(bouton(page, 'garder')).toBeDisabled();
  await capturer(page, 'C5-apres');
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

test('C7 Les deux comptent : acquitter : un clic, la porte range l’acquittement du point « Doublon », l’alerte s’éteint ; « Annuler » la rallume', async ({ page }) => {
  await demarrer(page);
  await bouton(page, 'les-deux').click();
  await expect.poll(() => appels(page, '/action/acquitter_point_facture')).toHaveLength(1);
  const [corps] = await appels(page, '/action/acquitter_point_facture');
  expect(corps).toMatchObject({ facture_id: 'a1', controle: 'doublon', autre_facture_id: 'a14' });
  expect(['alerte', 'anomalie']).toContain(corps.etat_constate);
  expect(corps.constat.length).toBeGreaterThan(0);
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toHaveCount(0);
  const vignette = page.locator('.toast').filter({ hasText: 'Alerte acquittée' });
  await expect(vignette).toBeVisible();
  expect(await page.evaluate(() => window.__faux.factures.filter((f) => ['a1', 'a14'].includes(f.id)).map((f) => f.statut))).toEqual(['a_valider', 'a_valider']);
  await capturer(page, 'C7-acquittee', page.locator('[data-bloc="champs"]'));
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  await expect.poll(() => appels(page, '/action/annuler_acquittement_point')).toEqual([{ facture_id: 'a1', controle: 'doublon' }]);
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toBeVisible();
});

test('C7 « Annuler » ne défait que l’acquittement posé par CE clic : un point déjà acquitté avant n’a pas de « Annuler »', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(() => { window.__faux.dejaAcquitte = true; });
  await bouton(page, 'les-deux').click();
  const vignette = page.locator('.toast').filter({ hasText: 'Alerte acquittée' });
  await expect(vignette).toBeVisible();
  await expect(vignette.getByRole('button', { name: 'Annuler' })).toHaveCount(0);
  expect(await appels(page, '/action/annuler_acquittement_point')).toEqual([]);
});

test('C8 l’autre facture a disparu ou est déjà rejetée : message court dans l’alerte, Comparer et le geste concerné grisés avec leur raison, aucun onglet vide', async ({ page }) => {
  await demarrer(page, { doublons: [{ facture_id: 'a1', autre_facture_id: 'a99' }] });
  await bouton(page, 'comparer').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture n’existe plus.');
  await expect(bouton(page, 'comparer')).toBeDisabled();
  await expect(bouton(page, 'garder')).toBeDisabled();
  await expect(bouton(page, 'les-deux')).toBeDisabled();
  await expect(bouton(page, 'rejeter')).toBeEnabled();
  expect(await hash(page)).toBe('#/achatsfactures/examiner/a1'); // aucun onglet ouvert
  await capturer(page, 'C8-autre-disparue');
});

test('C8 l’autre facture est déjà rejetée : lu au clic, « Garder » et « Comparer » grisés', async ({ page }) => {
  await demarrer(page, { retouches: { a14: { numero: NUMERO, montant_ht: 80, date_facture: '2026-12-13', statut: 'refusee' } } });
  await bouton(page, 'garder').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture est déjà rejetée.');
  await expect(dialogue(page)).toHaveCount(0);
  await expect(bouton(page, 'garder')).toBeDisabled();
  await expect(bouton(page, 'comparer')).toBeDisabled();
  await expect(bouton(page, 'les-deux')).toBeDisabled(); // l'autre rejetée : il n'y a plus deux factures qui comptent
  await expect(bouton(page, 'rejeter')).toBeEnabled();
  expect(await appels(page, '/action/rejeter_facture')).toEqual([]);
});

test('C9 compte en lecture seule : les trois gestes d’écriture grisés avec leur raison, « Comparer » reste', async ({ page }) => {
  // Le rôle est noté par la coque à chaque écran : on le change ici, puis un geste qui redessine la fiche sans changer d'adresse (« Comparer » avec une autre facture disparue).
  await demarrer(page, { doublons: [{ facture_id: 'a1', autre_facture_id: 'a99' }] });
  await expect(bouton(page, 'garder')).toBeEnabled();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await bouton(page, 'comparer').click();
  await expect(page.locator(`${GESTES} [data-role="etat-autre"]`)).toHaveText('L’autre facture n’existe plus.');
  for (const cle of ['garder', 'rejeter', 'les-deux']) await expect(bouton(page, cle)).toBeDisabled();
  await expect(page.locator(`${GESTES} .bulle-info`).filter({ hasText: 'Compte en lecture seule' })).toHaveCount(3);
  await capturer(page, 'C9-lecteur');
});

test('C9 refus et panne dits dans l’alerte, rien à moitié fait, un double clic n’écrit qu’une fois', async ({ page }) => {
  await demarrer(page, { refusAcquittement: { code: 'lecture_seule', message: 'Ton compte est en lecture seule : tu ne peux pas faire ce geste.' } });
  await bouton(page, 'les-deux').dblclick();
  await expect(page.locator(`${GESTES} [data-erreur="doublon"]`)).toHaveText('Ton compte est en lecture seule : tu ne peux pas faire ce geste.');
  expect(await appels(page, '/action/acquitter_point_facture')).toHaveLength(1);
  await expect(page.locator('[data-avertissement="doublon_possible"]')).toBeVisible(); // l'alerte reste : rien n'est acquitté à l'écran
  await expect(bouton(page, 'les-deux')).toBeEnabled();
  await capturer(page, 'C9-refus');
  // Un rejet refusé : jamais « rejetée » à l'écran.
  await page.evaluate(() => { window.__faux.refusRejet = { code: 'deja_traitee', message: 'Cette facture a déjà été traitée.' }; });
  await bouton(page, 'rejeter').click();
  await dialogue(page).getByRole('button', { name: 'Oui, rejeter celle-ci' }).click();
  await expect(page.locator(`${GESTES} [data-erreur="doublon"]`)).toContainText('Le rejet n’a pas pu être enregistré.');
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

test('C11 dans la fiche, les boutons ne sont que sous l’alerte : « Nos contrôles » garde sa ligne « Doublon » sans bouton', async ({ page }) => {
  await demarrer(page);
  await expect(page.locator('[data-action^="doublon-"]')).toHaveCount(4);
  await expect(page.locator(`${ALERTE} ${GESTES}`)).toHaveCount(1);
  await expect(page.locator('[data-controle="correction-doublon_possible"] button')).toHaveCount(0);
  await expect(page.locator('.liste-controles [data-action^="doublon-"]')).toHaveCount(0);
  await capturer(page, 'C11-liste-et-controles', page.locator('.liste-controles'));
});

test('C11 la liste des factures n’a aucun des quatre boutons', async ({ page }) => {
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
