// « Plus de validation », PR B3 (23/12/2026 ; dessin page 08) : la liste des factures quand l'interrupteur de l'espace est ALLUMÉ, et la preuve qu'éteint rien ne change (FS-24, FS-26).
// Ordinateur seulement. Données inventées (dépôt public) : _faux-reseau-factures-onglets.js ; l'interrupteur et la vue du comptage sont posés par-dessus.
// Captures de recette (claires et sombres) seulement si CAPTURES_B2 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument, URL_APP } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const fait = (id, pct) => ({ facture_id: id, rangees: 1, chantiers_reste: pct === 100 ? 0 : 1, chantiers_montants: 1, chantiers_total_ht: '100.00', chantiers_fait_ht: pct.toFixed(2),
  lignes: 1, categories_morceaux: 1, categories_reste: pct === 100 ? 0 : 1, categories_montants: 1, categories_total_ht: '100.00', categories_fait_ht: pct.toFixed(2) });
// a4 : pas encore de contrôles passés, mais déjà rangée à 100 % avant l'allumage. h1, h9 : finies ; h8 : à ranger. h2, h11, h12 : rejetées.
const AVANCEMENT = [fait('a1', 0), fait('a2', 0), fait('a3', 0), fait('a4', 100), fait('a5', 0), fait('a12', 0), fait('a13', 0), fait('a14', 0), fait('h1', 100), fait('h8', 40), fait('h9', 100)];
const EN_ATTENTE = ['a1', 'a12', 'a13', 'a14', 'a2', 'a3', 'a4', 'a5'];

async function ouvrir(page, { interrupteur = true, comptage = 'ok', route = 'achatsfactures/liste', dejaConnecte = false, ancienne = false } = {}) {
  await page.setViewportSize({ width: 1240, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, affectation: true });
  await page.addInitScript((o) => {
    window.__facturesVues = !o.ancienne; window.__facturesAncienne = o.ancienne; window.__faux.avancement = o.avancement; window.__lectures = [];
    window.__accesBase.interrupteurComptage = true; // ce faux réseau connaît l'action de lecture `comptage_interrupteur` (js/os/acces-base.js)
    const base = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, (corps.length ?? 1) - 1)}/${corps.length ?? 1}` } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/action/comptage_interrupteur') return o.interrupteur === 'absent' ? rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404) : rep({ ok: true, allume: o.interrupteur });
      if (u.pathname === '/rest/v1/v_factures_comptage') {
        window.__lectures.push(u.search);
        if (o.comptage === 'panne' && !u.search.includes('assignations_ouvertes')) return rep({ code: 'erreur_base', message: 'La base a un souci.' }, 503);
        return rep(window.__faux.factures.filter((f) => f.statut !== 'refusee').map((f) => ({ facture_id: f.id, comptee: f.statut === 'acceptee', comptee_le: f.statut === 'acceptee' ? '2025-02-10T08:00:00Z' : null,
          assignations_ouvertes: o.interrupteur !== true || f.statut === 'acceptee' })));
      }
      return base(url, init);
    };
  }, { interrupteur, comptage, ancienne, avancement: AVANCEMENT });
  if (dejaConnecte) await page.goto(`${URL_APP}#/${route}`); // un 2e onglet du même navigateur : la personne est déjà connectée
  else await connecter(page, undefined, { route });
  await expect(page.locator(ancienne ? 'article[data-facture]' : 'tbody tr[data-facture]').first()).toBeVisible();
}
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);
const ids = (page) => page.locator('tbody tr[data-facture]').evaluateAll((trs) => trs.map((tr) => tr.dataset.facture).sort());
const phrase = (page) => page.locator('[data-role="phrase-liste"]');
/** Tout ce que la page dit : le texte, et les noms lus à voix haute. */
const photo = (page) => page.locator('.page-achats-factures').evaluate((el) => [el.textContent, ...[...el.querySelectorAll('[aria-label], [title]')].map((x) => `${x.getAttribute('aria-label') ?? ''}|${x.getAttribute('title') ?? ''}`)].join('\n'));
const MOTS_INTERDITS = /Accept|Traitée|Rouvrir|\bvalider\b|À valider|Décidée|Refusée|Statut/i;
async function capturer(page, nom) {
  const dossier = process.env.CAPTURES_B2;
  if (!dossier) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((x) => { document.documentElement.dataset.theme = x; }, theme);
    await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${dossier}/${nom}-${theme}.png`, animations: 'disabled' });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

test('FS-24 allumé : coche verte pour une facture qui compte, « – ⓘ » dans Chantiers et Catégories sinon, « Rejetée » près du nom ; aucun mot de la validation', async ({ page }) => {
  await ouvrir(page);
  await expect(ligne(page, 'h1').locator('.pastille-controles')).toHaveAttribute('data-niveau', 'ok');
  await expect(ligne(page, 'h1').locator('.pastille-controles')).toHaveAttribute('aria-label', 'Contrôles passés : rien à vérifier');
  await expect(ligne(page, 'h2').locator('.pastille-controles')).toHaveAttribute('data-niveau', 'neutre');
  await expect(ligne(page, 'h2').locator('[data-role="rejetee"]')).toContainText('Rejetée');
  for (const c of ['chantiers', 'categories']) {
    const case_ = ligne(page, 'a4').locator(`[data-role="avancement-${c}"]`);
    await expect(case_).toHaveAttribute('data-ferme', 'oui');
    await expect(case_.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(ligne(page, 'h8').locator(`[data-role="avancement-${c}"]`)).toContainText('40 %');
  }
  expect(await photo(page)).not.toMatch(MOTS_INTERDITS);
  await capturer(page, 'FS-24-liste-allumee');
});

test('FS-24 allumé : la fenêtre « Filtres » dit « État » (3 cases) et « Contrôles passés le » ; le filtre marche et la phrase le dit', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="ouvrir-filtres"], [data-action="filtres"]').first().click();
  const boite = page.getByRole('dialog');
  const etat = boite.locator('[data-filtre="statuts"]');
  await expect(etat.locator('legend')).toHaveText('État');
  await expect(etat.locator('label.case')).toHaveText(['Contrôles à passer', 'Contrôles passés', 'Rejetée']);
  await expect(boite.getByText('Contrôles passés le', { exact: true })).toBeVisible();
  await expect(boite.locator('[data-groupe="controles"]')).toContainText('Contrôles');
  expect(await boite.textContent()).not.toMatch(MOTS_INTERDITS);
  await etat.scrollIntoViewIfNeeded();
  await capturer(page, 'FS-24-filtres-allumes');
  await etat.getByRole('checkbox', { name: 'Contrôles passés' }).check();
  await boite.getByRole('button', { name: 'Appliquer' }).click();
  expect(await ids(page)).toEqual(['h1', 'h8', 'h9']);
  await expect(phrase(page)).toContainText('État = Contrôles passés');
});

test('FS-24 allumé : l’ancienne adresse « statut=a_valider » ouvre « Contrôles à passer » ; la colonne à la demande « Contrôles passés le » montre la première date', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste?statut=a_valider' });
  await expect(phrase(page)).toContainText('État = Contrôles à passer');
  expect(await ids(page)).toEqual(EN_ATTENTE);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste?statut=acceptee'; });
  await expect.poll(() => ids(page)).toEqual(['h1', 'h8', 'h9']);
  await page.locator('[data-action="colonnes"]').click();
  const boite = page.getByRole('dialog');
  await boite.getByRole('checkbox', { name: 'Contrôles passés le' }).check();
  await boite.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('th[data-colonne="decision"]')).toContainText('Contrôles passés le');
  await expect(ligne(page, 'h1').locator('[data-role="decision"]')).toContainText('10/02/2025'); // la date où elle compte, pas celle de la dernière décision (03/03/2025)
  await capturer(page, 'FS-24-colonne-controles-passes-le');
});

test('FS-24 allumé : « Factures en cours » garde une facture déjà rangée qui ne compte pas encore ; le menu dit le même nombre', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste/a-examiner' });
  expect(await ids(page)).toEqual([...EN_ATTENTE, 'h8'].sort());
  await expect(page.locator('.menu [data-compteur="achats.factures-a-examiner"], .menu [data-cle="achats.factures-a-examiner"]').first()).toContainText('9');
});

test('FS-24 allumé, comptage illisible : la liste reste ouverte et la colonne dit « – ⓘ », jamais une autre date', async ({ page }) => {
  await ouvrir(page, { comptage: 'panne', route: 'achatsfactures/liste?statut=acceptee' });
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Contrôles passés le' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(ligne(page, 'h1').locator('[data-role="decision"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(ligne(page, 'h1').locator('[data-role="decision"]')).not.toContainText('2025');
});

test('FS-24 éteint : la liste et la fenêtre « Filtres » sont EXACTEMENT celles d’une porte sans l’interrupteur (mot pour mot), sans lecture du comptage de la liste', async ({ page }) => {
  const voir = async (p) => {
    const liste = await photo(p);
    await p.locator('[data-action="ouvrir-filtres"], [data-action="filtres"]').first().click();
    const boite = p.getByRole('dialog');
    await expect(boite).toBeVisible();
    return { liste, filtres: await boite.textContent() };
  };
  await ouvrir(page, { interrupteur: 'absent' });
  await page.waitForTimeout(1500);
  const avant = await voir(page);
  const autre = await page.context().newPage();
  await ouvrir(autre, { interrupteur: false, dejaConnecte: true });
  await autre.waitForTimeout(1500);
  await capturer(autre, 'FS-24-liste-eteinte');
  expect(await voir(autre)).toEqual(avant);
  expect(avant.filtres).toContain('Statut');
  expect(avant.filtres).toContain('À valider');
  expect(avant.filtres).toContain('Décidée le');
  expect((await autre.evaluate(() => window.__lectures)).filter((l) => l.includes('comptee_le'))).toEqual([]);
  await autre.close();
});

test('FS-26 allumé, ANCIENNE page de la liste (code en sommeil, crochet de test) : tous les mots d’avant, aucun mot neuf au milieu, et le comptage n’est pas lu', async ({ page }) => {
  await ouvrir(page, { ancienne: true });
  const verifier = async () => {
    const textes = await page.locator('main').evaluate((el) => [el.textContent, ...[...el.querySelectorAll('[aria-label], [title]')].map((x) => `${x.getAttribute('aria-label') ?? ''} ${x.getAttribute('title') ?? ''}`)].join(' '));
    expect(textes).not.toMatch(/Contrôles à passer|Contrôles passés|une fois les contrôles passés|D’abord les contrôles/);
    await expect(page.locator('main [data-ferme]')).toHaveCount(0);
    return textes;
  };
  expect(await verifier()).toMatch(/À valider.*Acceptées.*Refusées/s);
  await page.getByRole('button', { name: 'Liste', exact: true }).click(); // l'autre vue de l'ancienne page
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  expect(await verifier()).toMatch(/À valider/);
  expect((await page.evaluate(() => window.__lectures)).filter((l) => l.includes('comptee_le'))).toEqual([]);
  await capturer(page, 'FS-26-ancienne-liste-allumee');
});
