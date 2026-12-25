// Trésorerie A (16/12/2026) : le bloc Trésorerie du menu en 3 rubriques titrées, « Échéancier » et la page « Solde à venir » (`#/tresorerie/prevision`), mise en page « graphique d'abord »
// (dessins 2 à 4 validés par Jérôme). Un test par critère du brief (le nom commence par A<n>), une capture par critère visible. Ordinateur seulement. Aucun réseau réel : la porte est le faux réseau
// de tests/e2e/_tresorerie-faux.js (réponse de la prévision fabriquée par le VRAI code du serveur). Captures dans tests/e2e/captures/tresorerie-solde-a-venir/ (jamais commitées). « Aujourd'hui » = 15/12/2026.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, previsionDe } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-solde-a-venir/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const page$ = (page) => page.locator('[data-module="tresorerie"][data-ecran="solde"]');
const zone = (page) => page$(page).locator('[data-role="prevision"]');
const bloc = (page) => page.locator('.menu .menu-groupe[data-bloc="comptabilite"]');
const n = (texte) => String(texte).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

const SAISIE = (montant = 10000000) => ({ montant, date: '2026-12-08', saisi_jour: '2026-12-08' });
/** Le jeu du dessin 4 de la PR 6 (100,00 € partout). */
const JEU_4 = () => [
  ligne({ nom: 'Société A', numero: 'F-1', montant_signe: -10000, date_echeance: '2026-12-05', date_saisie: '2026-12-05', regle_le: '2026-12-10' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-1', montant_signe: 10000, date_echeance: '2026-12-06', date_saisie: '2026-12-06', regle_le: '2026-12-11' }),
  ligne({ nom: 'Société B', numero: 'F-2', montant_signe: -10000, date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
  ligne({ nom: 'Société F', sens: 'client', numero: 'FC-2', montant_signe: 10000, date_echeance: '2026-12-29', date_saisie: '2026-12-29' }),
];
/** Le jeu du dessin 7 de la PR 6 : 100 000,00 € sur le compte, une semaine sous zéro (la semaine du 21/12). */
const JEU_7 = () => [
  ligne({ nom: 'Société B', numero: 'F-10', montant_signe: -2000000, date_echeance: '2026-12-02', date_saisie: '2026-12-02' }),
  ligne({ nom: 'Société C', numero: 'F-11', montant_signe: -5000000, date_echeance: '2026-12-18', date_saisie: '2026-12-18' }),
  ligne({ nom: 'Société D', numero: 'F-12', montant_signe: -5000000, date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-12', montant_signe: 7700000, date_echeance: '2026-12-30', date_saisie: '2026-12-30' }),
  ligne({ nom: 'Société G', numero: 'F-13', montant_signe: -1500000, date_echeance: '2027-01-05', date_saisie: '2027-01-05' }),
];
/** Fin du mois sous zéro (les tuiles « Solde aujourd'hui » ça passe et « Fin du mois » manque, comme le dessin 2). */
const JEU_MANQUE = () => [
  ligne({ nom: 'Société C', numero: 'F-21', montant_signe: -15000000, date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
  ...JEU_4(),
];

async function ouvrir(page, { route = 'tresorerie/prevision', lignes = JEU_7(), saisie = SAISIE(), sombre = false, hauteur = 800, largeur = 1280, modules = ['tresorerie'], compte = JEROME, extra = {}, attendre = true, ...options } = {}) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules, ...extra } });
  await poserFauxTresorerie(page, { lignes, prevision: previsionDe(lignes, { saisie }), ...options });
  await connecter(page, compte, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  if (attendre) await expect(page.locator('[data-role="prevision"] [data-role="bloc-saisie"], [data-module="tresorerie"] [data-etat="erreur"], [data-module="tresorerie"] [data-role="tresorerie-acces"], [data-module="tresorerie"] [data-role="corps"] table').first()).toBeVisible();
}
const graphiquePret = (page) => expect(zone(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
async function menuElargi(page, elargi = true) {
  const replie = (await page.locator('.coquille[data-menu="replie"]').count()) > 0;
  if (elargi && replie) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  if (!elargi && !replie) await page.locator('[data-role="bascule-menu"]').first().click();
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', elargi ? 'elargi' : 'replie');
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector(".zone").getBoundingClientRect().left - document.querySelector(".menu").getBoundingClientRect().right))).toBeLessThan(1); // le glissement est fini
}

// ————— A1 menu déplié —————
test('A1 menu déplié : le bloc Trésorerie montre « Suivre l’argent » puis Échéancier et Historique (H1, 17/12/2026), « Prévoir » puis Solde à venir, « Références » puis Sociétés et Dépenses qui reviennent', async ({ page }) => {
  await ouvrir(page);
  await menuElargi(page, true);
  await expect(bloc(page).locator('.menu-titre-rubrique')).toHaveText(['Suivre l’argent', 'Prévoir', 'Références']);
  await expect(bloc(page).locator('.menu-titre-rubrique').first()).toBeVisible();
  expect(await bloc(page).locator('.menu-titre-rubrique').first().evaluate((e) => getComputedStyle(e).textTransform), 'petites capitales comme les Achats').toBe('uppercase');
  await expect(bloc(page).locator('.menu-entree > .menu-texte')).toHaveText(['Échéancier', 'Historique', 'Solde à venir', 'Sociétés', 'Dépenses qui reviennent']);
  const ordre = await bloc(page).locator('.menu-section').evaluateAll((s) => s.map((x) => [x.dataset.rubrique, [...x.querySelectorAll('.menu-entree')].map((a) => a.dataset.chemin)]));
  expect(ordre).toEqual([['Suivre l’argent', ['tresorerie/tableau', 'tresorerie/historique']], ['Prévoir', ['tresorerie/prevision']], ['Références', ['tresorerie/societes', 'tresorerie/repetitions']]]);
  await expect(bloc(page)).not.toContainText(/Prévision|Tableau des factures/);
  await page.waitForTimeout(500);   // le graphique suit la nouvelle largeur de la page (menu élargi)
  await capturer(page, 'A1-menu-deplie-clair');
});

// ————— A2 menu masqué —————
test('A2 menu masqué : survoler « Comptabilité » montre les 5 mêmes entrées, avec leurs titres, par-dessus la page', async ({ page }) => {
  await ouvrir(page);
  await menuElargi(page, false);
  await page.mouse.move(700, 400);
  await expect(bloc(page)).toBeHidden();
  await page.locator('.menu-module[data-colonne-module="comptabilite"]').hover();
  const entrees = bloc(page).locator('a.menu-entree');
  await expect(entrees).toHaveCount(5);   // H1 (17/12/2026) : + « Historique »
  for (const e of await entrees.all()) await expect(e).toBeVisible();
  await expect(entrees.locator('.menu-texte')).toHaveText(['Échéancier', 'Historique', 'Solde à venir', 'Sociétés', 'Dépenses qui reviennent']);
  for (const t of await bloc(page).locator('.menu-titre-rubrique').all()) await expect(t).toBeVisible();
  await capturer(page, 'A2-menu-replie-clair');
});

// ————— A3 chaque entrée s'allume seule —————
test('A3 chaque entrée s’allume seule sur sa page ; une adresse inconnue revient au tableau et allume « Échéancier »', async ({ page }) => {
  await ouvrir(page, { route: 'tresorerie/tableau' });
  const allumees = () => bloc(page).locator('a.menu-entree.actif').evaluateAll((a) => a.map((x) => x.dataset.chemin));
  for (const route of ['tresorerie/tableau', 'tresorerie/prevision', 'tresorerie/societes', 'tresorerie/repetitions']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
    await expect(page.locator(`[data-module="tresorerie"][data-ecran="${{ 'tresorerie/tableau': 'tableau', 'tresorerie/prevision': 'solde', 'tresorerie/societes': 'societes', 'tresorerie/repetitions': 'repetitions' }[route]}"]`)).toBeVisible();
    await expect.poll(allumees, route).toEqual([route]);
  }
  await page.evaluate(() => { location.hash = '#/tresorerie/xyz'; });
  await expect(page).toHaveURL(/#\/tresorerie\/tableau$/);
  await expect.poll(allumees).toEqual(['tresorerie/tableau']);
});

// ————— A4 un compte sans le droit —————
for (const route of ['tresorerie/prevision', 'tresorerie/tableau']) {
  test(`A4 un compte hors comptes_tresorerie, adresse tapée à la main (${route}) : ni bloc, ni entrée, ni titre de rubrique Trésorerie, aucune lecture de la prévision`, async ({ page }) => {
    await ouvrir(page, { route, modules: ['tresorerie', 'achatsfactures'], compte: CHARLES, extra: { comptes_tresorerie: [] }, attendre: false });
    await expect(page.locator('[data-role="page-introuvable"]')).toBeVisible();   // l'adresse tapée à la main mène à « Page introuvable »
    await menuElargi(page, true);
    await expect(bloc(page)).toHaveCount(0);
    await expect(page.locator('.menu a.menu-entree[data-chemin^="tresorerie/"]')).toHaveCount(0);
    await expect(page.locator('.menu .menu-titre-rubrique', { hasText: /Suivre l’argent|Prévoir/ })).toHaveCount(0);
    await expect(page.locator('[data-module="tresorerie"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__lecturesPrevision ?? 0), 'aucun appel à tresorerie_lire_prevision').toBe(0);
    expect(await page.evaluate(() => window.__lectures)).toBe(0);
    if (route === 'tresorerie/prevision') await capturer(page, 'A4-compte-sans-droit-clair');
  });
}

// ————— A6 la page « Solde à venir » —————
test('A6 « Solde à venir » : bande du solde en haut, 3 tuiles, alerte et graphique visibles sans défiler à 1280 × 800, « Voir le détail du calcul ▸ » replié', async ({ page }) => {
  await ouvrir(page);
  await menuElargi(page, true); // l'état du premier lancement ; la mesure est refaite menu masqué à la fin
  await graphiquePret(page);
  await expect(page$(page).getByRole('heading', { level: 1 })).toHaveText('Solde à venir');
  await expect(page$(page).locator('[data-role="excel"]')).toBeVisible();
  await expect(page$(page).locator('[data-role="ajouter"]')).toHaveText('Ajouter');   // PR C : le même « + Ajouter ▾ » que l'Échéancier
  expect(n(await zone(page).locator('[data-role="bande-solde"]').innerText())).toBe('Solde banque : 100 000,00 € saisi le 08/12/26');
  await expect(zone(page).locator('[data-role="ouvrir-saisie"]')).toHaveText('Saisir le solde');
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveCount(0);
  await expect(zone(page).locator('[data-tuile]')).toHaveCount(3);
  // Les chiffres des tuiles sont ceux de la porte (aucun calcul dans l'écran) : on les relit dans la réponse du faux réseau.
  const prev = previsionDe(JEU_7(), { saisie: SAISIE() });
  const eur = (c) => `${c < 0 ? '-' : ''}${(Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €`;
  const mot = (c) => (c < 0 ? 'manque' : 'ça passe');
  expect((await zone(page).locator('[data-tuile]').allInnerTexts()).map((t) => n(t).split(' Clic')[0])).toEqual([
    // « Fin du mois » : le mois finit à 57 000 € mais le compte passe à −20 000 € le 22/12 : la pastille orange le dit (graphique « plus bas / plus haut », G6).
    n(`Solde aujourd’hui ${mot(prev.solde_calcule)} ${eur(prev.solde_calcule)}`), n(`Encore à payer d’ici fin du mois ${eur(-prev.a_payer_fin_mois)}`), n(`Fin du mois ⚠ passe à −20 000,00 € le 22/12 ${eur(prev.va_rester)}`)]);
  await expect(zone(page).locator('[data-tuile] .tresorerie-tuile-clic')).toHaveText(Array(3).fill('Clic : voir les lignes'));
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveText('Semaine du 21/12 : le compte passe à −20 000,00 €');
  await expect(zone(page).locator('[data-role="legende-barres"]')).toContainText('Vert au-dessus de 0 €, jaune en dessous. Clique sur une barre');
  const voir = zone(page).locator('[data-role="voir-calcul"]');
  await expect(voir).toHaveText('Voir le détail du calcul');   // la flèche ▸ / ▾ est celle du bloc repliable commun (js/os/bloc-repliable.js)
  await expect(voir).toHaveAttribute('aria-expanded', 'false');
  await expect(zone(page).locator('[data-role="calcul-repliable"]')).toHaveAttribute('data-ouvert', '0');
  await expect(zone(page).locator('[data-role="bloc-calcul"]')).toBeHidden();
  // Ordre vertical du dessin 2 et « sans défiler » : bande < tuiles < alerte < graphique < légende < « Voir le détail du calcul » < pastilles des semaines, le bouton au-dessus de 800 px.
  const y = await page.evaluate(() => {
    const b = (s) => document.querySelector(`[data-ecran="solde"] ${s}`).getBoundingClientRect();
    return { bande: b('[data-role="bloc-saisie"]').top, tuiles: b('[data-role="tuiles"]').top, alerte: b('[data-role="phrase-trou"]').top, graphique: b('[data-role="graphique"]').bottom, legende: b('[data-role="legende-barres"]').bottom, voir: b('[data-role="voir-calcul"]').bottom, pastilles: b('[data-role="semaines"]').top, phrase: b('[data-role="date-solde"]').top, defile: document.scrollingElement.scrollTop };
  });
  expect(y.bande).toBeLessThan(y.tuiles);
  expect(y.tuiles).toBeLessThan(y.alerte);
  expect(y.alerte).toBeLessThan(y.graphique);
  expect(y.graphique, 'graphique entier visible à 800 px de haut').toBeLessThanOrEqual(800);
  expect(y.legende, 'légende visible à 800 px de haut').toBeLessThanOrEqual(800);
  expect(y.legende).toBeLessThan(y.voir);
  expect(y.voir, '« Voir le détail du calcul » visible sans défiler à 800 px de haut').toBeLessThanOrEqual(800);
  expect(y.defile).toBe(0);
  expect(y.voir, 'les pastilles des semaines viennent après « Voir le détail du calcul »').toBeLessThan(y.pastilles);
  expect(y.voir, 'la phrase « Part du solde calculé… » aussi').toBeLessThan(y.phrase);
  await capturer(page, 'A6-solde-a-venir-clair');
  await menuElargi(page, false);
  await expect.poll(() => voir.evaluate((e) => e.getBoundingClientRect().bottom), { message: 'menu masqué : « Voir le détail du calcul » visible sans défiler à 800 px de haut' }).toBeLessThanOrEqual(800);
});

// ————— A7 saisir le solde —————
test('A7 « Saisir le solde » ouvre la saisie dans la bande ; « Fermer ▴ » referme sans rien enregistrer ; enregistrer relit la page et la bande dit le nouveau montant et sa date', async ({ page }) => {
  const lignes = JEU_4();
  await ouvrir(page, { lignes, saisie: SAISIE(10000), previsionApres: previsionDe(lignes, { saisie: { montant: 125000, date: '2026-12-15', saisi_jour: '2026-12-15' } }) });
  const ouvrirSaisie = zone(page).locator('[data-role="ouvrir-saisie"]');
  await expect(ouvrirSaisie).toHaveAttribute('aria-expanded', 'false');
  await ouvrirSaisie.click();
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toBeFocused();
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveValue('100,00');
  await expect(zone(page).locator('[data-role="saisie-date-solde"]'), 'la date est celle du jour, en lecture seule (17/12/2026)').toHaveValue('15/12/2026');
  await expect(zone(page).locator('[data-role="enregistrer-solde"]')).toHaveText('Enregistrer le solde');
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toHaveText('Dernière saisie : le 08/12/26 (solde lu à la banque le 08/12/26, 100,00 €).');
  const fermer = zone(page).locator('[data-role="fermer-saisie"]');
  await expect(fermer).toHaveText('Fermer ▴');
  await expect(fermer).toHaveAttribute('aria-expanded', 'true');
  await graphiquePret(page);   // la bande ouverte redessine la page : la capture attend le graphique
  await capturer(page, 'A7-saisie-ouverte-clair');
  await zone(page).locator('[data-role="saisie-solde"]').fill('999');
  await fermer.click();
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__saisies ?? []), 'Fermer n’enregistre rien').toEqual([]);
  await expect(zone(page).locator('[data-role="bande-solde"]')).toContainText('100,00 €');
  await zone(page).locator('[data-role="ouvrir-saisie"]').click();
  await expect(zone(page).locator('[data-role="saisie-solde"]'), 'ce qui avait été tapé puis fermé est oublié').toHaveValue('100,00');
  await zone(page).locator('[data-role="saisie-solde"]').fill('1 250,00');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect.poll(() => page.evaluate(() => window.__saisies ?? [])).toEqual([{ montant: 125000, date: '2026-12-15' }]);
  await expect.poll(async () => n(await zone(page).locator('[data-role="bande-solde"]').innerText())).toBe('Solde banque : 1 250,00 € saisi le 15/12/26');
  expect(await page.evaluate(() => window.__lecturesPrevision)).toBe(2);
});

// ————— A8 le détail du calcul —————
test('A8 « Voir le détail du calcul ▸ » ouvre les lignes calculées avec les mêmes chiffres, leurs ⓘ et les 3 phrases d’aide ; un second clic referme', async ({ page }) => {
  const lignes = [...JEU_4(), ligne({ nom: 'Société L', numero: 'F-9', montant_signe: -5000, date_echeance: null, date_saisie: null }), ligne({ nom: 'Société N', sens: 'client', numero: 'FC-8', montant_signe: 7000, date_echeance: null, date_saisie: null })];
  const prev = previsionDe(lignes, { saisie: SAISIE(10000) });
  await ouvrir(page, { lignes, saisie: SAISIE(10000) });
  const voir = zone(page).locator('[data-role="voir-calcul"]');
  await voir.click();
  await expect(voir).toHaveAttribute('aria-expanded', 'true');
  await expect(voir).toHaveText('Voir le détail du calcul');
  await expect(zone(page).locator('[data-role="calcul-repliable"]')).toHaveAttribute('data-ouvert', '1');
  await expect(voir).toBeFocused();
  const calcul = zone(page).locator('[data-role="bloc-calcul"]');
  await expect(calcul).toBeVisible();
  const eur = (c) => (Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 });
  const attendu = {
    paye: prev.paye_depuis ? `-${eur(prev.paye_depuis)}` : '0,00', recu: prev.recu_depuis ? `+${eur(prev.recu_depuis)}` : '0,00', 'solde-calcule': `${prev.solde_calcule < 0 ? '-' : ''}${eur(prev.solde_calcule)}`,
    'a-payer': `-${eur(prev.a_payer_fin_mois)}`, 'a-recevoir': `+${eur(prev.a_recevoir_fin_mois)}`, 'va-rester': `${prev.va_rester < 0 ? '-' : ''}${eur(prev.va_rester)}`,
  };
  for (const [role, texte] of Object.entries(attendu)) expect(n(await calcul.locator(`td[data-role="${role}"]`).innerText()), role).toBe(n(texte));
  await expect(calcul.locator('th')).toHaveText(['Payé depuis cette saisie', 'Encaissé depuis cette saisie', 'Solde calculé aujourd’hui', 'Encore à payer d’ici la fin du mois', 'Encore à encaisser d’ici la fin du mois', 'Va rester à la fin du mois']);
  await expect(calcul.locator('[data-role="sans-date"]')).toContainText('dont 1 ligne sans date, comptée à payer');
  await expect(calcul.locator('[data-role="sans-date"] [data-role="info"]')).toBeVisible();
  await expect(calcul.locator('[data-role="dont-en-retard"]')).toBeVisible();
  await expect(calcul.locator('[data-role="recevoir-sans-date"]')).toContainText('1 ligne à encaisser sans date, non comptée');
  await expect(calcul.locator('[data-role="recevoir-sans-date"] [data-role="info"]')).toBeVisible();
  await expect(calcul.locator('p.tresorerie-aide')).toHaveText(['jaune : on écrit dedans. gris : se calcule tout seul.', 'Quand on retape le solde de la banque, le calcul repart de ce nouveau chiffre. Les anciennes saisies sont gardées.', 'Clique sur un montant calculé pour voir ses lignes.']);
  await calcul.scrollIntoViewIfNeeded();
  await capturer(page, 'A8-detail-du-calcul-clair');
  // Ouvrir la saisie APRÈS le détail redessine la page : le détail reste ouvert.
  await zone(page).locator('[data-role="ouvrir-saisie"]').click();
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toBeVisible();
  await expect(calcul).toBeVisible();
  await expect(voir).toHaveAttribute('aria-expanded', 'true');
  await voir.click();
  await expect(calcul).toBeHidden();
  await expect(voir).toHaveAttribute('aria-expanded', 'false');
});

// ————— A9 les lignes d'un chiffre —————
test('A9 un clic sur une tuile, un montant du détail ou une barre montre ses lignes ; un clic sur une ligne ouvre « Modifier une facture » ; après l’enregistrement, les chiffres sont relus', async ({ page }) => {
  const avant = [...JEU_7(), ...JEU_4().filter((l) => l.regle_le)];   // + les 2 factures réglées depuis la saisie du jeu du dessin 4 (Société A payée, Société E encaissée)
  const apres = avant.map((l) => (l.numero === 'F-12' ? { ...l, date_echeance: '2027-02-15', date_saisie: '2027-02-15' } : l));
  await ouvrir(page, { lignes: avant, previsionApres: previsionDe(apres, { saisie: SAISIE() }) });
  await graphiquePret(page);
  const detail = zone(page).locator('[data-role="detail"]');
  await zone(page).locator('button[data-tuile="a-payer"]').click();
  await expect(zone(page).locator('button[data-tuile="a-payer"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(detail.locator('h3')).toHaveText('Encore à payer d’ici la fin du mois (3)');
  await zone(page).locator('button[data-tuile="fin"]').click();
  await expect(detail.locator('h3')).toHaveText('Encore à payer et à encaisser d’ici la fin du mois (4)');
  await zone(page).locator('button[data-tuile="fin"]').click();
  await expect(detail, 'un second clic sur la tuile referme').toHaveCount(0);
  await zone(page).locator('button[data-tuile="solde"]').click();
  await expect(detail.locator('h3')).toHaveText('Payé et encaissé depuis cette saisie (2)');
  await expect(detail.locator('[data-role="ouvrir-ligne"]')).toHaveText(['Société A', 'Société E']);
  await zone(page).locator('[data-role="voir-calcul"]').click();
  await zone(page).locator('[data-role="voir-a-payer"]').click();
  await expect(detail.locator('h3')).toHaveText('Encore à payer d’ici la fin du mois (3)');
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await expect(detail.locator('h3')).toHaveText('Factures de la semaine du 21/12 (1)');
  await capturer(page, 'A9-lignes-d-une-barre-clair');
  await detail.locator('[data-role="ouvrir-ligne"]').click();
  await expect(page.locator('.dialogue-tresorerie')).toContainText('Société D');
  await page.locator('.dialogue-tresorerie [data-action="date"]').click();
  await page.locator('.dialogue-tresorerie [data-role="saisie-date"]').fill('2027-02-15');
  await page.locator('.dialogue-tresorerie').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.dialogue-tresorerie')).toHaveCount(0);
  await expect(detail.locator('h3')).toHaveText('Factures de la semaine du 21/12 (0)');   // relu : la facture a quitté la semaine
  expect(await page.evaluate(() => window.__lecturesPrevision)).toBe(2);
  // « + Ajouter ▾ › Un décaissement » ouvre la fenêtre d'ajout (PR C : le même bouton que l'Échéancier, en haut de la page).
  await page$(page).locator('[data-role="ajouter"]').click();
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: 'décaissement' }).click();
  await expect(page.locator('.dialogue-tresorerie')).toBeVisible();
});

// ————— A10 aucun solde, erreur —————
test('A10 aucun solde saisi : « Solde banque : – ⓘ » avec « Saisir le solde », tuiles « – ⓘ », la phrase à la place du graphique', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: null });
  const bande = zone(page).locator('[data-role="bande-solde"]');
  await expect(bande).toContainText('Solde banque :');
  await expect(bande.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(bande.locator('[data-role="bulle-info"]')).toHaveText('Tape le solde lu à la banque.');
  await expect(zone(page).locator('[data-role="ouvrir-saisie"]')).toHaveText('Saisir le solde');
  for (const t of ['solde', 'fin']) {
    await expect(zone(page).locator(`[data-tuile="${t}"] [data-role="donnee-manquante"]`), t).toBeVisible();
    await expect(zone(page).locator(`[data-tuile="${t}"]`), `${t} : rien à ouvrir`).not.toHaveJSProperty('tagName', 'BUTTON');
  }
  await expect(zone(page).locator('button[data-tuile="a-payer"] [data-role="montant-tuile"]')).toHaveText(/^-/);
  await expect(zone(page).locator('[data-role="graphique"]')).toHaveCount(0);
  await expect(zone(page).locator('[data-role="graphique-vide"]')).toContainText('Tape le solde lu à la banque.');
  await capturer(page, 'A10-sans-solde-clair');
});

test('A10 erreur de lecture : le message d’aujourd’hui et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusPrevision: { statut: 503, code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.' } });
  await expect(zone(page).locator('[data-etat="erreur"]')).toContainText('La base a un souci, réessaie dans un instant.');
  await expect(zone(page).locator('[data-action="reessayer"]')).toBeVisible();
  await expect(page$(page).getByRole('heading', { level: 1 })).toHaveText('Solde à venir');
});

// ————— A11 les noms —————
// Le titre de l'onglet du NAVIGATEUR est le nom de l'espace (js/os/shell.js, nommerOnglet), jamais le nom d'un écran : on vérifie le nom de l'entrée allumée (celui que prend le poste,
// posteDeRoute : test unitaire A3 de tests/menu-metiers.test.js) et le titre de la page.
test('A11 sur le tableau, l’entrée allumée dit « Échéancier » ; sur la page, l’entrée allumée et le titre disent « Solde à venir »', async ({ page }) => {
  await ouvrir(page, { route: 'tresorerie/tableau' });
  const allumee = bloc(page).locator('a.menu-entree.actif');
  await expect(allumee).toHaveAttribute('data-nom', 'Échéancier');
  await page.evaluate(() => { location.hash = '#/tresorerie/prevision'; });
  await expect(page$(page)).toBeVisible();
  await expect(allumee).toHaveAttribute('data-nom', 'Solde à venir');
  await expect(page$(page).getByRole('heading', { level: 1 })).toHaveText('Solde à venir');
});

// ————— A12 Ctrl+P —————
for (const sombre of [true, false]) {
  test(`A12 Ctrl+P sur « Solde à venir » (${sombre ? 'depuis le sombre' : 'depuis le clair'}) : le graphique n’est pas vide sur le papier, la page s’imprime avec le titre « Solde à venir », le détail du calcul compris (même replié), sans boutons`, async ({ page }) => {
    await ouvrir(page, { sombre });
    await graphiquePret(page);
    // Juste après `beforeprint` (ce que fait le navigateur à Ctrl+P), le canvas du graphique est relu : le MÊME canvas (instance mise à jour, pas recréée) et une image non vide.
    const lu = await page.evaluate(async () => {
      const toile = () => document.querySelector('[data-ecran="solde"] [data-role="graphique"] canvas');
      const avant = toile();
      window.dispatchEvent(new Event('beforeprint'));
      await Promise.resolve();   // l'observateur du thème (une micro-tâche) passe ici, avant que la page ne soit figée
      const c = toile();
      if (!c) return { meme: false, pixels: 0 };
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let pixels = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) pixels += 1;
      return { meme: c === avant, pixels, theme: document.documentElement.dataset.theme };
    });
    expect(lu.meme, 'le graphique n’est pas recréé').toBe(true);
    expect(lu.pixels, 'le graphique imprimé n’est pas vide').toBeGreaterThan(2000);
    expect(lu.theme).toBe('clair');
    await expect(page.locator('body')).toHaveClass(/impression-tresorerie/);
    await page.emulateMedia({ media: 'print', colorScheme: 'light' });
    await expect(page$(page).locator('[data-role="titre-impression"]')).toHaveText('Trésorerie : Solde à venir, le 15/12/26');
    await expect(page$(page).locator('[data-role="titre-impression"]')).toBeVisible();
    await expect(zone(page).locator('[data-role="bloc-calcul"]')).toBeVisible();
    await expect(page$(page).locator('.tresorerie-tete')).toBeHidden();
    await expect(zone(page).locator('[data-role="voir-calcul"]')).toBeHidden();
    await expect(zone(page).locator('[data-role="ouvrir-saisie"]')).toBeHidden();
    await expect(page.locator('.menu-nav')).toBeHidden();
    await capturer(page, `A12-impression-${sombre ? 'depuis-sombre' : 'depuis-clair'}`);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('body')).not.toHaveClass(/impression-tresorerie/);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(sombre ? 'sombre' : 'clair');
  });
}

// ————— A13 thèmes clair et sombre —————
for (const sombre of [false, true]) {
  test(`A13 thème ${sombre ? 'sombre' : 'clair'} : la page « Solde à venir » se lit (bande, tuiles, mots, alerte, légende, détail)`, async ({ page }) => {
    await ouvrir(page, { sombre, lignes: JEU_MANQUE(), saisie: SAISIE(5000000) });
    await graphiquePret(page);
    await zone(page).locator('[data-role="voir-calcul"]').click();
    const contraste = await page.evaluate((fondDepart) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
      const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const mesure = (sel) => {
        const el = document.querySelector(`[data-ecran="solde"] ${sel}`);
        if (!el) return 0;
        let fond = fondDepart;
        const pile = []; for (let x = el; x; x = x.parentElement) pile.push(x);
        for (const x of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(x).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); }
        const [hi, lo] = [lum(rvba(getComputedStyle(el).color)), lum(fond)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      };
      return Object.fromEntries(['[data-role="bande-solde"]', '[data-tuile="solde"] [data-role="montant-tuile"]', '[data-tuile="fin"] [data-role="montant-tuile"]', '[data-tuile="solde"] [data-role="mot-tuile"]',
        '[data-tuile="fin"] [data-role="mot-tuile"]', '[data-tuile="a-payer"] .tresorerie-tuile-titre', '[data-role="phrase-trou"]', '[data-role="legende-barres"]', '[data-role="voir-calcul"]', 'td[data-role="solde-calcule"]'].map((s) => [s, mesure(s)]));
    }, sombre ? [0, 0, 0] : [255, 255, 255]);
    for (const [selecteur, valeur] of Object.entries(contraste)) expect(valeur, `contraste de ${selecteur}`).toBeGreaterThan(4.5);
    await expect(zone(page).locator('[data-tuile="solde"] [data-role="mot-tuile"]')).toHaveText('ça passe');
    await expect(zone(page).locator('[data-tuile="fin"] [data-role="mot-tuile"]')).toHaveText('manque');
    await page.evaluate(() => { document.scrollingElement.scrollTop = 0; document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
    await capturer(page, `A13-solde-a-venir-${sombre ? 'sombre' : 'clair'}`);
  });
}

// ————— A14 les mots —————
test('A14 sur « Solde à venir », aucun « Prévision » ni « recevoir » dans le texte de la page (détail ouvert, saisie ouverte, lignes ouvertes compris)', async ({ page }) => {
  const lignes = [...JEU_7(), ligne({ nom: 'Société N', sens: 'client', numero: 'FC-8', montant_signe: 7000, date_echeance: null, date_saisie: null })];
  await ouvrir(page, { lignes });
  await graphiquePret(page);
  await zone(page).locator('[data-role="ouvrir-saisie"]').click();
  await zone(page).locator('[data-role="voir-calcul"]').click();
  await zone(page).locator('[data-barre="semaine-2026-12-28"]').click();
  await expect(zone(page).locator('[data-role="detail"]')).toBeVisible();
  const texte = await page$(page).innerText();
  expect(texte).not.toMatch(/pr[ée]vision/i);
  expect(texte).not.toMatch(/recevoir|reçu|reçoit/i);
  expect(texte).toContain('Encaissé depuis cette saisie');
  expect(texte).toContain('Encore à encaisser d’ici la fin du mois');
  expect(texte).not.toMatch(/Chevalier|Jérôme|Jerome|Charles|\bCRM\b/i);
  const axe = n(await zone(page).locator('[data-role="graphique"]').getAttribute('aria-label'));
  expect(axe).not.toMatch(/recevoir|reçoit/i);
});

// ————— PR C, C14 : la même barre que l'Échéancier —————
test('C14 « Solde à venir » a le même « ⬇ <fichier>.xlsx » et le même « + Ajouter ▾ » que l\'Échéancier ; un ajout relit la page', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await expect(page$(page).getByRole('heading', { level: 1 })).toHaveText('Solde à venir');
  await expect(page$(page).locator('[data-role="excel"]')).toHaveText(/^\s*\d{4}-\d{2}-\d{2} tresorerie\.xlsx\s*$/);
  const lectures = await page.evaluate(() => window.__lecturesPrevision);
  await page$(page).locator('[data-role="ajouter"]').click();
  await expect(page.locator('#menu-ajouter [role="menuitem"]')).toHaveText(['↘ Un décaissement', '↗ Un encaissement']);
  await capturer(page, 'C14-menu-ajouter-clair');
  await page.locator('#menu-ajouter [role="menuitem"]').filter({ hasText: 'décaissement' }).click();
  const f = page.locator('.dialogue-tresorerie');
  await f.locator('[data-role="saisie-avec-qui"]').fill('Fiche neuve');
  await f.locator('[data-role="creer"]').click();
  await f.locator('[data-role="creation-type"] label', { hasText: 'Organisme' }).click();   // D2c : un type est obligatoire
  await f.locator('[data-role="saisie-montant"]').fill('100');
  await f.locator('[data-role="saisie-echeance"]').fill('2026-12-31');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window.__ecritures ?? []).map((x) => x.nom))).toContain('tresorerie_ajouter_mouvement');
  await expect.poll(() => page.evaluate(() => window.__lecturesPrevision)).toBe(lectures + 1);   // la page relit la prévision
});

// ————— G1 à G10 (16/12/2026 soir) : graphique « Le solde, du plus bas au plus haut » (dessins solde-plus-bas-plus-haut 2 à 5 validés par Jérôme). Captures à 900 px de large. —————
// Le jeu : celui du dessin 7 (100 000 € ; −20 000 € en retard et −50 000 € le 18/12 ; −50 000 € le 22/12 ; +77 000 € le 30/12 ; −15 000 € le 05/01, la dernière facture) et un loyer qui revient
// chaque mois (−1 000 € le 20/01, le 20/02 et le 20/03 : le 20/03 est après la fin du graphique).
const JEU_G = () => [
  ...JEU_7(),
  ...['2027-01-20', '2027-02-20', '2027-03-20'].map((d, i) => ligne({ nom: 'Société L', numero: `LOYER-${i + 1}`, origine: 'repetition', montant_signe: -100000, date_echeance: d, date_saisie: d })),
];
const blocGraphique = (page) => zone(page).locator('[data-role="bloc-semaines"]');
const capturerG = async (page, nom) => { await blocGraphique(page).scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await blocGraphique(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const choisir = async (page, vue) => {
  await zone(page).locator(`[data-role="choix-barres"] [data-vue="${vue}"]`).click();
  await expect(zone(page).locator(`[data-role="choix-barres"] [data-vue="${vue}"]`)).toHaveAttribute('aria-pressed', 'true');
  await graphiquePret(page);
};
const nbBarres = async (page) => n(await zone(page).locator('[data-role="graphique"]').getAttribute('aria-label')).split(' ; ').length;

test('G1 « Barres : Jour · Semaine · Mois », « Semaine » choisie à l’ouverture ; le choix change la taille des barres (91 jours, 14 semaines, 4 mois)', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G(), largeur: 900, hauteur: 1000 });
  await graphiquePret(page);
  const choix = zone(page).locator('[data-role="choix-barres"]');
  await expect(choix).toContainText('Barres :');
  await expect(choix.locator('.bascule-vue')).toHaveText(['Jour', 'Semaine', 'Mois']);
  await expect(choix.locator('[data-vue="semaine"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await nbBarres(page)).toBe(14);
  await capturerG(page, 'G1-semaine');
  await choisir(page, 'jour');
  expect(await nbBarres(page)).toBe(91);
  await capturerG(page, 'G1-jour');
  await choisir(page, 'mois');
  expect(await nbBarres(page)).toBe(4);
  await expect(zone(page).locator('[data-role="semaines"] button')).toHaveCount(4);
  await capturerG(page, 'G1-mois');
});

test('G2 chaque barre va du plus bas au plus haut, petits traits début / fin ; jaune sous 0 €, vert au-dessus ; la règle du pire et la légende sont écrites sous le graphique', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="regle-calcul"]')).toContainText('Règle de calcul. Dans une même journée, on ne connaît pas l’heure des mouvements.');
  await expect(zone(page).locator('[data-role="regle-calcul"]')).toContainText('Le plus bas = solde du matin − paiements du jour. Le plus haut = solde du matin + encaissements du jour.');
  // L'aide « Une barre = … » et la longue légende sont dans le ⓘ commun près des boutons (relecture du 16/12) ; la légende courte reste sous le graphique.
  await expect(zone(page).locator('[data-role="choix-barres"] [data-role="aide-barres"]')).toContainText('Une barre = un jour, une semaine ou un mois. Par défaut : Semaine.');
  await expect(zone(page).locator('[data-role="choix-barres"] [data-role="aide-barres"]')).toContainText('Petit trait à gauche : solde au début. Petit trait à droite : solde à la fin.');
  await expect(zone(page).locator('[data-role="legende-barres"]')).toHaveText('Vert au-dessus de 0 €, jaune en dessous. Clique sur une barre pour voir ses factures.');
  const couleurs = await zone(page).locator('[data-role="graphique"]').evaluate((racine) => {
    const canvas = racine.querySelector('canvas');
    const boite = canvas.getBoundingClientRect();
    const r = canvas.width / boite.width;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    const s = getComputedStyle(document.documentElement);
    const css = (nom) => { const e = document.createElement('i'); e.style.color = s.getPropertyValue(nom); document.body.append(e); const v = getComputedStyle(e).color.match(/\d+/g).slice(0, 3).join(','); e.remove(); return v; };
    const vus = new Set();
    const x = 84 + 1.5 * ((boite.width - 108) / 14);   // la semaine du 21/12 : de −20 000,00 € à 30 000,00 €
    for (let y = 30; y < boite.height - 36; y += 1) vus.add([...c.getImageData(Math.round(x * r), Math.round(y * r), 1, 1).data.slice(0, 3)].join(','));
    return { ok: css('--succes'), retard: css('--attention'), vus: [...vus] };
  });
  expect(couleurs.vus).toContain(couleurs.ok);
  expect(couleurs.vus).toContain(couleurs.retard);
});

test('G4 au survol, la bulle dit « date · plus bas X · fin Y », puis les paiements avec le vrai nom de la société', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G(), largeur: 900, hauteur: 1000 });
  await graphiquePret(page);
  await choisir(page, 'jour');
  await blocGraphique(page).scrollIntoViewIfNeeded();
  // La bulle d'ECharts (le graphique commun) : on la montre sur la barre du 22/12 (8e jour depuis le 15/12) comme le fait le survol de la souris.
  await zone(page).locator('[data-role="graphique"]').evaluate(async (racine) => {
    const echarts = await import('/assets/vendor/echarts/echarts.esm.min.js');
    echarts.getInstanceByDom(racine).dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: 7 });
  });
  const bulle = zone(page).locator('[data-role="graphique"] div').filter({ hasText: 'plus bas' }).last();
  await expect(bulle).toBeVisible();
  const texte = n(await bulle.innerText());
  expect(texte).toContain('22/12 · plus bas −20 000,00 € · fin −20 000,00 €');
  expect(texte).toContain('Paiements :');
  expect(texte).toContain('Société D · F-12 · −50 000,00 €');
  await capturerG(page, 'G4-bulle-jour');
});

test('G5 la phrase rouge suit la taille des barres ; elle n’apparaît pas si le compte ne passe jamais sous zéro', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  const phrase = zone(page).locator('[data-role="phrase-trou"]');
  await expect(phrase).toHaveText('Semaine du 21/12 : le compte passe à −20 000,00 €');
  await choisir(page, 'jour');
  await expect(phrase).toHaveText('Le 22/12 : le compte passe à −20 000,00 €');
  await choisir(page, 'mois');
  await expect(phrase).toHaveText('Décembre : le compte passe à −20 000,00 €');
});
test('G5 le compte ne passe jamais sous zéro : pas de phrase rouge, quelle que soit la taille des barres', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4() });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveCount(0);
  await choisir(page, 'jour');
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveCount(0);
});

test('G6 case « Fin du mois » : « ⚠ passe à −20 000 € le 22/12 » quand le compte passe sous zéro avant la fin du mois ; sinon « ça passe »', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  const mot = zone(page).locator('[data-tuile="fin"] [data-role="mot-tuile"]');
  await expect(mot).toHaveText('⚠ passe à −20 000,00 € le 22/12');
  await expect(mot).toHaveClass(/tresorerie-tuile-mot-alerte/);
});
test('G6 le compte reste au-dessus de zéro tout le mois : « ça passe »', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4() });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-tuile="fin"] [data-role="mot-tuile"]')).toHaveText('ça passe');
});

test('G7 le trait pointillé et la phrase grise « Après le JJ/MM : seulement les dépenses qui reviennent » à la dernière facture connue ; rien si on ne peut pas la calculer', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="derniere-facture"]')).toContainText('Après le 05/01 : seulement les dépenses qui reviennent');
  // Les dépenses qui reviennent ne sont créées en base que jusqu'au 28/02 (1er du mois + 3 mois − 1 jour, migration 084) ; le graphique va jusqu'au 15/03 : second trait et sa phrase.
  await expect(zone(page).locator('[data-role="fin-repetitions"]')).toHaveText('┊ Après le 28/02 : les dépenses qui reviennent ne sont pas encore comptées.');
});
test('G7 seulement des dépenses qui reviennent (aucune facture datée) : ni trait ni phrase', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G().filter((l) => l.origine === 'repetition') });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="derniere-facture"]')).toHaveCount(0);
});

test('G8 sous le titre « Le solde, du plus bas au plus haut » : « sur 3 mois, du 15/12 au 15/03 »', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  await expect(blocGraphique(page).locator('h2')).toHaveText('Le solde, du plus bas au plus haut');
  await expect(zone(page).locator('[data-role="duree"]')).toHaveText('sur 3 mois, du 15/12 au 15/03');
});

for (const sombre of [false, true]) {
  test(`G9 Ctrl+P en vue « Jour » (${sombre ? 'depuis le sombre' : 'depuis le clair'}) : le graphique imprimé n’est pas vide, la phrase de la dernière facture et la durée restent, les boutons « Jour · Semaine · Mois » disparaissent`, async ({ page }) => {
    await ouvrir(page, { lignes: JEU_G(), sombre, largeur: 900, hauteur: 1000 });
    await graphiquePret(page);
    if (sombre) await capturerG(page, 'G9-sombre');
    await choisir(page, 'jour');
    const lu = await page.evaluate(async () => {
      window.dispatchEvent(new Event('beforeprint'));
      await Promise.resolve();
      const c = document.querySelector('[data-ecran="solde"] [data-role="graphique"] canvas');
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let p = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) p += 1;
      // Comme G2 : la couleur des barres sur le papier (thème clair imposé) : on cherche le vert et le rouge du thème parmi les pixels du canvas.
      const s = getComputedStyle(document.documentElement);
      const css = (nom) => { const e = document.createElement('i'); e.style.color = s.getPropertyValue(nom); document.body.append(e); const v = getComputedStyle(e).color.match(/\d+/g).slice(0, 3).join(','); e.remove(); return v; };
      const vus = new Set(); for (let i = 0; i < d.length; i += 4 * 7) vus.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
      return { pixels: p, vert: vus.has(css('--succes')), rouge: vus.has(css('--attention')) };
    });
    expect(lu.pixels).toBeGreaterThan(2000);
    expect(lu.vert, 'barres vertes imprimées').toBe(true);
    expect(lu.rouge, 'barres jaunes imprimées').toBe(true);
    await page.emulateMedia({ media: 'print', colorScheme: 'light' });
    await expect(zone(page).locator('[data-role="choix-barres"]')).toBeHidden();
    await expect(zone(page).locator('[data-role="duree"]')).toBeVisible();
    await expect(zone(page).locator('[data-role="derniere-facture"]')).toBeVisible();
    if (!sombre) await capturer(page, 'G9-impression');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  });
}

test('G10 rien ne se perd : clic sur une barre (ses factures), « Voir le détail du calcul », pastilles, saisie du solde, tuiles et Excel ; aucun mouvement = barres plates sans phrase rouge', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_G() });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="voir-calcul"]')).toBeVisible();
  await expect(zone(page).locator('[data-role="ouvrir-saisie"]')).toBeVisible();
  await expect(zone(page).locator('button[data-tuile]')).toHaveCount(3);
  await expect(page$(page).locator('[data-role="excel"]')).toBeVisible();
  await choisir(page, 'mois');
  await zone(page).locator('[data-barre="mois-2027-01-01"]').click();
  await expect(zone(page).locator('[data-role="detail"] h3')).toHaveText('Factures de janvier (2)');
  await choisir(page, 'semaine');
  await expect(zone(page).locator('[data-role="detail"]'), 'changer la taille des barres ferme le détail d’une barre').toHaveCount(0);
});
test('G10 cas vide : aucun mouvement, des barres plates au niveau du solde, sans phrase rouge', async ({ page }) => {
  await ouvrir(page, { lignes: [] });
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveCount(0);
  const puces = (await zone(page).locator('[data-role="semaines"] button').allInnerTexts()).map(n);
  expect(puces).toHaveLength(14);
  expect(puces.every((t) => t.endsWith('plus bas 100 000,00 € · fin 100 000,00 €'))).toBe(true);
});
