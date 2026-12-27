// Module Trésorerie, PR 6 : l'onglet « PRÉVISION » (renommé « SOLDE À VENIR » le 16/12/2026, devenu la page « Solde à venir » avec la PR C ; solde saisi, solde calculé, graphique par semaine).
// 16/12/2026 (PR « Trésorerie A ») : la zone a la mise en page « graphique d'abord » (saisie dans la bande, détail du calcul replié). `ouvrir` DÉPLIE la saisie et le détail du calcul
// (`deplier`, vrai par défaut) : chaque critère de la PR 6 se vérifie inchangé, une fois déplié. Les critères de la nouvelle page : tests/e2e/tresorerie-solde-a-venir.spec.js. Un test par critère du brief (T-PR6.<n>, brief 06) et une capture par critère visible, à comparer
// aux dessins 4 (les deux cases) et 7 (le compte semaine par semaine). Ordinateur seulement. Aucun réseau réel : la porte est un faux réseau (tests/e2e/_tresorerie-faux.js) dont la réponse de la
// prévision est fabriquée par le VRAI code du serveur à partir de lignes brutes inventées. Captures dans tests/e2e/captures/tresorerie-prevision/ (jamais commitées). « Aujourd'hui » = 15/12/2026.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES, previsionDe, AUJOURDHUI } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-prevision/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const capturerBloc = async (page, nom) => { const bloc = zone(page).locator('[data-role="bloc-semaines"]'); await bloc.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await bloc.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const zone = (page) => page.locator('[data-role="prevision"]');
const calcule = (page, role) => zone(page).locator(`[data-role="${role}"]`).first();
const n = (texte) => String(texte).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();   // les espaces des nombres deviennent des espaces simples

const SAISIE = (montant = 10000000) => ({ montant, date: '2026-12-08', saisi_jour: '2026-12-08' });
/** Le jeu du dessin 4 : une facture payée et une somme reçue depuis la saisie, une facture à payer et une somme à recevoir d'ici la fin du mois (100,00 € chacune). */
const JEU_4 = () => [
  ligne({ nom: 'Société A', numero: 'F-1', montant_signe: -10000, date_echeance: '2026-12-05', date_saisie: '2026-12-05', regle_le: '2026-12-10' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-1', montant_signe: 10000, date_echeance: '2026-12-06', date_saisie: '2026-12-06', regle_le: '2026-12-11' }),
  ligne({ nom: 'Société B', numero: 'F-2', montant_signe: -10000, date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
  ligne({ nom: 'Société F', sens: 'client', numero: 'FC-2', montant_signe: 10000, date_echeance: '2026-12-29', date_saisie: '2026-12-29' }),
];
/** Le jeu du dessin 7 : 100 000,00 € sur le compte ; on paie 70 000,00 € cette semaine (dont 20 000,00 € en retard), 50 000,00 € la suivante, on reçoit 77 000,00 €, puis on paie 15 000,00 €. */
const JEU_7 = () => [
  ligne({ nom: 'Société B', numero: 'F-10', montant_signe: -2000000, date_echeance: '2026-12-02', date_saisie: '2026-12-02' }),
  ligne({ nom: 'Société C', numero: 'F-11', montant_signe: -5000000, date_echeance: '2026-12-18', date_saisie: '2026-12-18' }),
  ligne({ nom: 'Société D', numero: 'F-12', montant_signe: -5000000, date_echeance: '2026-12-22', date_saisie: '2026-12-22' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-12', montant_signe: 7700000, date_echeance: '2026-12-30', date_saisie: '2026-12-30' }),
  ligne({ nom: 'Société G', numero: 'F-13', montant_signe: -1500000, date_echeance: '2027-01-05', date_saisie: '2027-01-05' }),
];

/** Déplie la saisie du solde (« Saisir le solde ») et le détail du calcul (« Voir le détail du calcul ▸ ») s'ils sont repliés. */
async function deplier(page) {
  // La lecture peut être encore en cours (« Chargement… ») : on attend la bande (ou une erreur) avant de déplier.
  await zone(page).locator('[data-role="bloc-saisie"], [data-etat="erreur"], [data-role="tresorerie-acces"]').first().waitFor({ timeout: 10000 }).catch(() => {});
  const saisir = zone(page).locator('[data-role="ouvrir-saisie"]');
  if (await saisir.count()) await saisir.click();
  const calcul = zone(page).locator('[data-role="voir-calcul"]');
  if (await calcul.count() && (await calcul.getAttribute('aria-expanded')) === 'false') await calcul.click();
}

async function ouvrir(page, { lignes = JEU_7(), saisie = SAISIE(), sombre = false, onglet = true, deplie = true, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes, prevision: previsionDe(lignes, { saisie }), ...options });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');   // le thème de l'application (bouton de la coque)
  await expect(page.locator('[data-module="tresorerie"] [data-role="corps"] table, [data-module="tresorerie"] [data-etat="erreur"], [data-module="tresorerie"] [data-role="tresorerie-acces"]').first()).toBeVisible();
  if (onglet) {
    await allerAuSolde(page);
    await expect(page.locator('[data-role="prevision"] [data-role="bloc-saisie"], [data-role="prevision"] [data-etat="erreur"], [data-role="prevision"] [data-role="tresorerie-acces"], [data-role="prevision"] [data-etat="chargement"]').first()).toBeVisible();
    if (deplie && !options.previsionEnAttente) await deplier(page);
  }
}
/** PR C : l'onglet de la prévision est retiré de l'Échéancier ; la prévision est la page « Solde à venir » (PR A), à l'adresse #/tresorerie/prevision. */
async function allerAuSolde(page) {
  await page.evaluate(() => { location.hash = '#/tresorerie/prevision'; });
  await expect(page.locator('[data-ecran="solde"]')).toBeVisible();
}
/** Retour à l'Échéancier (avant : un clic sur l'onglet du mois courant). */
async function allerAuTableau(page) {
  await page.evaluate(() => { location.hash = '#/tresorerie/tableau'; });
}
const graphiquePret = (page) => expect(zone(page).locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
const ecrits = (page) => page.evaluate(() => window.__saisies ?? []);

// ————— T-PR6.1 l'onglet —————
// PR C (16/12/2026) : plus d'onglet au bout des mois ; la prévision a sa page (« Solde à venir », menu de gauche, PR A). Ce test prouvait que la prévision remplace le tableau et qu'on
// revient au tableau : il le prouve maintenant entre les deux pages.
test('T-PR6.1 la prévision n\'est plus un onglet de l\'Échéancier : c\'est la page « Solde à venir », sans le tableau ; l\'Échéancier se rouvre avec son tableau', async ({ page }) => {
  await ouvrir(page, { onglet: false });
  await expect(page.locator('[data-role="onglet-prevision"]')).toHaveCount(0);
  await allerAuSolde(page);
  await expect(zone(page).locator('[data-role="bloc-saisie"]')).toBeVisible();
  await deplier(page);
  await expect(zone(page).locator('[data-role="bloc-calcul"]')).toBeVisible();
  await expect(zone(page).locator('[data-role="bloc-semaines"]')).toBeVisible();
  await expect(page.locator('table.tableau-tresorerie')).toHaveCount(0);
  await allerAuTableau(page);
  await expect(page.locator('table.tableau-tresorerie')).toBeVisible();
  await expect(zone(page)).toHaveCount(0);
  await expect(page.locator('[data-role="excel"]')).toBeEnabled();   // PR 7 : l'export est prêt (plus grisé)
});

// ————— T-PR6.2 deux cases bien séparées —————
test('T-PR6.2 la case à taper est jaune avec son crayon et le mot « à taper » ; les cases calculées sont grises, sans champ, avec le mot « calculé »', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  const saisie = zone(page).locator('[data-role="bloc-saisie"]');
  await expect(saisie.locator('[data-role="saisie-solde"]')).toHaveClass(/tresorerie-case-ecrire/);
  await expect(saisie.locator('[data-role="saisie-date-solde"]'), '17/12/2026 : la date du jour est figée (grise), seule la case du montant est jaune').toHaveClass(/tresorerie-case-fige/);
  await expect(saisie.locator('[data-role="saisie-date-solde"]')).not.toHaveClass(/tresorerie-case-ecrire/);
  await expect(saisie.locator('.icone').first()).toBeVisible();
  await expect(saisie).toContainText('à taper');
  await expect(saisie.locator('input')).toHaveCount(2);
  const calcul = zone(page).locator('[data-role="bloc-calcul"]');
  await expect(calcul.locator('input, textarea, select, [contenteditable]')).toHaveCount(0);
  await expect(calcul.locator('td.tresorerie-prevision-nature')).toHaveText(Array(6).fill('calculé'));
  const fonds = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvb = (el) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = getComputedStyle(el).backgroundColor; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
    return { jaune: rvb(document.querySelector('[data-role="saisie-solde"]')), gris: rvb(document.querySelector('[data-role="solde-calcule"]')) };
  });
  expect(fonds.jaune, 'la case à taper n\'a pas le fond de la case calculée').not.toEqual(fonds.gris);
  expect(fonds.jaune[0] - fonds.jaune[2], 'la case à taper est jaune (plus de rouge que de bleu)').toBeGreaterThan(10);
  await capturer(page, 'P2-deux-cases-clair');
});

// ————— T-PR6.3 les chiffres du dessin 4 —————
test('T-PR6.3 les chiffres calculés (dessin 4, 100 € partout) : payé -100,00, reçu +100,00, solde 100,00, à payer -100,00, à recevoir +100,00, va rester 100,00', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  const attendu = { paye: '-100,00', recu: '+100,00', 'solde-calcule': '100,00', 'a-payer': '-100,00', 'a-recevoir': '+100,00', 'va-rester': '100,00' };
  for (const [role, texte] of Object.entries(attendu)) await expect(calcule(page, role), role).toHaveText(texte);
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveValue('100,00');
  await expect(zone(page).locator('[data-role="saisie-date-solde"]'), 'la case date dit toujours le jour même (17/12/2026)').toHaveValue('15/12/2026');
  await expect(zone(page).locator('[data-role="sans-date"]'), 'à zéro, « dont 0 ligne sans date » est masqué').toHaveCount(0);
  await expect(zone(page).locator('[data-role="recevoir-sans-date"]')).toHaveCount(0);
  await capturer(page, 'P3-chiffres-dessin-4-clair');
});

// ————— T-PR6.4 en retard, sans date —————
test('T-PR6.4 « dont en retard : X € » sous « à recevoir » et le nombre de lignes sans date sous « à payer », avec son ⓘ', async ({ page }) => {
  const lignes = [
    ...JEU_4(),
    ligne({ nom: 'Société K', sens: 'client', numero: 'FC-9', montant_signe: 25000, date_echeance: '2026-12-01', date_saisie: '2026-12-01' }),   // un client en retard
    ligne({ nom: 'Société L', numero: 'F-9', montant_signe: -5000, date_echeance: null, date_saisie: null }),
    ligne({ nom: 'Société M', numero: 'F-8', montant_signe: -5000, date_echeance: null, date_saisie: null }),
    ligne({ nom: 'Société N', sens: 'client', numero: 'FC-8', montant_signe: 7000, date_echeance: null, date_saisie: null }),   // à recevoir sans date : pas comptée
  ];
  await ouvrir(page, { lignes, saisie: SAISIE(10000) });
  await expect(calcule(page, 'dont-en-retard')).toHaveText('dont en retard : 250,00 €');
  await expect(calcule(page, 'sans-date')).toContainText('dont 2 lignes sans date, comptées à payer');
  await expect(calcule(page, 'sans-date').locator('[data-role="info"]')).toBeVisible();
  await expect(zone(page).locator('[data-role="recevoir-sans-date"]')).toContainText('1 ligne à encaisser sans date, non comptée');
  await expect(zone(page).locator('[data-role="recevoir-sans-date"] [data-role="info"]')).toBeVisible();
  await expect(calcule(page, 'a-payer')).toHaveText('-200,00');   // 100 + 50 + 50 : les deux sans date sont comptées à payer
  await expect(calcule(page, 'a-recevoir')).toHaveText('+350,00');   // 100 + 250 (en retard) ; la ligne à recevoir sans date n'y est pas
  await capturer(page, 'P4-en-retard-sans-date-clair');
});

// ————— T-PR6.5 la date de la saisie —————
test('T-PR6.5 la date de la dernière saisie est affichée dans la phrase « Dernière saisie » ; la case date, elle, dit le jour même (« Solde lu à la banque aujourd’hui, le », 17/12/2026)', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  await expect(zone(page).locator('.tresorerie-saisie-libelle')).toHaveText('Solde lu à la banque aujourd’hui, le');
  await expect(zone(page).locator('[data-role="saisie-date-solde"]')).toHaveValue('15/12/2026');
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toHaveText(/Dernière saisie : le 08\/12\/26 \(solde lu à la banque le 08\/12\/26, 100,00\u00a0€\)\./);
  await expect(zone(page).locator('[data-role="date-solde"]')).toContainText('saisie du 08/12/26');
});

// ————— T-PR6.6 taper le solde —————
test('T-PR6.6 taper un nouveau solde : envoyé en centimes entiers avec sa date, confirmé, la prévision est relue et la case montre le nouveau chiffre ; rien ne se modifie ni ne se supprime', async ({ page }) => {
  const lignes = JEU_4();
  await ouvrir(page, { lignes, saisie: SAISIE(10000), previsionApres: previsionDe(lignes, { saisie: { montant: 125000, date: '2026-12-15', saisi_jour: '2026-12-15' } }) });
  const bouton = zone(page).locator('[data-role="enregistrer-solde"]');
  await expect(bouton).toBeDisabled();
  await zone(page).locator('[data-role="saisie-solde"]').fill('1 250,00');
  await expect(bouton).toBeEnabled();
  await bouton.click();
  await expect(page.locator('.toast, [data-role="toast"]').filter({ hasText: 'Solde enregistré.' }).first()).toBeVisible();
  expect(await ecrits(page)).toEqual([{ montant: 125000, date: '2026-12-15' }]);
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toContainText('Dernière saisie : le 15/12/26');
  expect(n(await zone(page).locator('[data-role="saisie-solde"]').inputValue())).toBe('1 250,00');
  await expect(zone(page).locator('[data-role="saisie-date-solde"]')).toHaveValue('15/12/2026');
  await expect(bouton).toBeDisabled();
  expect(await page.evaluate(() => (window.__appels ?? []).filter((a) => /tresorerie_(modifier|retirer|supprimer|defaire)/.test(a.chemin)).length), 'aucune modification ni suppression d\'une saisie').toBe(0);
  await expect(zone(page).getByRole('button', { name: /supprimer|retirer|modifier la saisie/i })).toHaveCount(0);
  await capturer(page, 'P6-solde-enregistre-clair');
});

// 22/12/2026 (relecture Fable de la PR 1311 : même ordre « réactiver puis relire » que la fiche facture) : pendant la relecture lente qui suit « Enregistrer »,
// la case ne montre jamais l'ancien solde, ni pendant ni après.
test('T-PR6.6 relecture lente après « Enregistrer » : la case garde le solde tapé pendant la relecture, puis montre le solde enregistré', async ({ page }) => {
  const lignes = JEU_4();
  await ouvrir(page, { lignes, saisie: SAISIE(10000), previsionApres: previsionDe(lignes, { saisie: { montant: 125000, date: '2026-12-15', saisi_jour: '2026-12-15' } }) });
  await page.evaluate(() => { window.__lenteurPrevision = 2500; });
  const champ = zone(page).locator('[data-role="saisie-solde"]');
  await champ.fill('1 250,00');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect.poll(() => ecrits(page)).toEqual([{ montant: 125000, date: '2026-12-15' }]);
  expect(n(await champ.inputValue())).toBe('1 250,00');
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toContainText('Dernière saisie : le 15/12/26', { timeout: 15000 });
  expect(n(await champ.inputValue())).toBe('1 250,00');
});

for (const [quand, lenteur] of [['l\'envoi', { delaiEcriture: 1500 }], ['la relecture', { lenteur: 2500 }]]) {
  test(`T-PR6.6b un solde retapé pendant ${quand} n'est pas écrasé au retour : il reste dans la case, prêt à être enregistré`, async ({ page }) => {
    const lignes = JEU_4();
    await ouvrir(page, { lignes, saisie: SAISIE(10000), previsionApres: previsionDe(lignes, { saisie: { montant: 125000, date: '2026-12-15', saisi_jour: '2026-12-15' } }), ...lenteur });
    await page.evaluate((ms) => { window.__lenteurPrevision = ms; }, lenteur.lenteur ?? 0);
    const champ = zone(page).locator('[data-role="saisie-solde"]');
    await champ.fill('1 250,00');
    await zone(page).locator('[data-role="enregistrer-solde"]').click();
    await expect.poll(() => ecrits(page)).toEqual([{ montant: 125000, date: '2026-12-15' }]);
    await champ.fill('1 300,00');
    await expect(zone(page).locator('[data-role="derniere-saisie"]')).toContainText('Dernière saisie : le 15/12/26', { timeout: 15000 });
    await expect(champ).toHaveValue('1 300,00');
    await expect(zone(page).locator('[data-role="enregistrer-solde"]')).toBeEnabled();
  });
}

test('T-PR6.6c la saisie refermée pendant l\'enregistrement se rouvre sur le solde qui vient d\'être enregistré', async ({ page }) => {
  const lignes = JEU_4();
  await ouvrir(page, { lignes, saisie: SAISIE(10000), delaiEcriture: 1500, previsionApres: previsionDe(lignes, { saisie: { montant: 125000, date: '2026-12-15', saisi_jour: '2026-12-15' } }) });
  await zone(page).locator('[data-role="saisie-solde"]').fill('1 250,00');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await zone(page).locator('[data-role="fermer-saisie"]').click();
  await expect(zone(page).locator('[data-role="bande-solde"]')).toContainText('15/12/26', { timeout: 15000 });
  await zone(page).locator('[data-role="ouvrir-saisie"]').click();
  expect(n(await zone(page).locator('[data-role="saisie-solde"]').inputValue())).toBe('1 250,00');
});

test('T-PR6.6 un solde négatif (compte à découvert) est accepté ; le montant « -300,50 » part en -30050 centimes', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  await zone(page).locator('[data-role="saisie-solde"]').fill('-300,50');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect.poll(() => ecrits(page)).toEqual([{ montant: -30050, date: '2026-12-15' }]);
});

test('T-PR6.7 la date d\'une nouvelle saisie est toujours celle d\'aujourd\'hui (donnée par le serveur), en lecture seule : on ne peut pas en choisir une autre (17/12/2026)', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  const date = zone(page).locator('[data-role="saisie-date-solde"]');
  await expect(date).toHaveValue('15/12/2026');
  await expect(date).toHaveAttribute('data-jour', AUJOURDHUI);
  await expect(date).not.toBeEditable();
  await expect(date).toHaveAttribute('type', 'text');   // pas de calendrier qui s'ouvre
  await date.click({ force: true });
  await page.keyboard.type('2026-12-14');
  await expect(date).toHaveValue('15/12/2026');
  await zone(page).locator('[data-role="saisie-solde"]').fill('130');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect.poll(() => ecrits(page)).toEqual([{ montant: 13000, date: AUJOURDHUI }]);
});

// ————— T-PR6.8 avertir sans bloquer —————
test('T-PR6.8 un montant vide ou illisible : message et bouton grisé ; un montant lisible s\'enregistre à la date du jour (plus de date à choisir, donc plus de date dans le futur)', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: null });
  const champ = zone(page).locator('[data-role="saisie-solde"]');
  const bouton = zone(page).locator('[data-role="enregistrer-solde"]');
  const aide = zone(page).locator('[data-role="aide-saisie"]');
  await expect(aide).toHaveText('Tape le montant lu à la banque.');
  await expect(bouton).toBeDisabled();
  await champ.fill('abc');
  await expect(aide).toContainText('Ce n’est pas un montant');
  await expect(bouton).toBeDisabled();
  await champ.fill('1 000');
  await expect(aide).toHaveText('');
  await expect(bouton).toBeEnabled();
  await expect(zone(page).locator('[data-role="date-future"]')).toHaveCount(0);
  await bouton.click();
  await expect.poll(() => ecrits(page)).toEqual([{ montant: 100000, date: AUJOURDHUI }]);
});

// ————— T-PR6.9 erreurs de la saisie —————
test('T-PR6.9 une saisie qui échoue : « Rien n\'a été enregistré. » avec la raison, la fenêtre garde le montant tapé, rien n\'est relu comme enregistré', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000), refusSaisie: { statut: 400, code: 'montant_invalide', message: 'Le solde doit être un nombre.' } });
  await zone(page).locator('[data-role="saisie-solde"]').fill('900');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect(zone(page).locator('[data-role="erreur-saisie"]')).toHaveText('Rien n’a été enregistré. Le solde doit être un nombre.');
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveValue('900');
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toContainText('08/12/26');
  await capturer(page, 'P9-saisie-refusee-clair');
});

test('T-PR6.9 un compte non autorisé (403 tresorerie_droit_refuse) lit sa phrase en français, jamais « Réessaie dans un instant »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000), refusSaisie: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Cet écran est réservé aux personnes autorisées.' } });
  await zone(page).locator('[data-role="saisie-solde"]').fill('900');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await expect(zone(page).locator('[data-role="erreur-saisie"]')).toHaveText('Cet écran est réservé aux personnes autorisées.');
});

test('T-PR6.9b la saisie est refermée pendant l\'enregistrement, puis il est refusé : le refus est quand même dit', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000), delaiEcriture: 1500, refusSaisie: { statut: 400, code: 'montant_invalide', message: 'Le solde doit être un nombre.' } });
  await zone(page).locator('[data-role="saisie-solde"]').fill('900');
  await zone(page).locator('[data-role="enregistrer-solde"]').click();
  await zone(page).locator('[data-role="fermer-saisie"]').click();
  await expect(page.locator('.toast', { hasText: 'Rien n’a été enregistré. Le solde doit être un nombre.' })).toBeVisible();
});

// ————— T-PR6.10 sans solde saisi —————
test('T-PR6.10 aucun solde saisi : les cases qui en dépendent disent « – ⓘ Tape le solde lu à la banque. », à payer et à recevoir restent calculés, et à la place du graphique : la même phrase', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES(), saisie: null });
  for (const role of ['paye', 'recu', 'solde-calcule', 'va-rester']) {
    await expect(calcule(page, role).locator('[data-role="donnee-manquante"]'), role).toBeVisible();
    await expect(calcule(page, role).locator('[data-role="bulle-info"]'), role).toHaveText('Tape le solde lu à la banque.');
  }
  await expect(calcule(page, 'a-payer')).toHaveText(/^-/);
  await expect(calcule(page, 'a-recevoir')).toHaveText(/^\+/);
  await expect(zone(page).locator('[data-role="graphique"]')).toHaveCount(0);
  await expect(zone(page).locator('[data-role="graphique-vide"]')).toContainText('Tape le solde lu à la banque.');
  await expect(zone(page).locator('[data-role="graphique-vide"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(zone(page).locator('[data-role="saisie-solde"]')).toHaveValue('');
  await expect(zone(page).locator('[data-role="aide-saisie"]')).toHaveText('Tape le montant lu à la banque.');
  await expect(zone(page).locator('[data-role="derniere-saisie"]')).toHaveCount(0);
  await capturer(page, 'P10-sans-solde-clair');
});

for (const sombre of [false, true]) {
  test(`T-PR6.10 le « – ⓘ » sur une case grise reste lisible (couleur héritée de la case) en thème ${sombre ? 'sombre' : 'clair'}`, async ({ page }) => {
    await ouvrir(page, { lignes: LIGNES(), saisie: null, sombre });
    await expect(calcule(page, 'solde-calcule').locator('[data-role="donnee-manquante"]')).toBeVisible();
    const couleurs = await page.evaluate(() => {
      const c = document.querySelector('td[data-role="solde-calcule"]');
      return { cellule: getComputedStyle(c).color, tiret: getComputedStyle(c.querySelector('.valeur-manquante')).color, bouton: getComputedStyle(c.querySelector('.bouton-info')).color };
    });
    expect(couleurs.tiret).toBe(couleurs.cellule);
    expect(couleurs.bouton).toBe(couleurs.cellule);
    await capturer(page, `P10-sans-solde-${sombre ? 'sombre' : 'clair-ii'}`);
  });
}

// ————— T-PR6.11 le graphique —————
// 16/12/2026 soir : le graphique est devenu « Le solde, du plus bas au plus haut » (dessins solde-plus-bas-plus-haut 2 à 5) ; les critères T-PR6.11 sont gardés, lus sur les nouvelles barres
// (vue « Semaine », par défaut). Le jeu du dessin 7 : 100 000 € ; −20 000 € en retard et −50 000 € le 18/12 ; −50 000 € le 22/12 ; +77 000 € le 30/12 ; −15 000 € le 05/01.
test('T-PR6.11 le graphique du dessin 7 en barres « plus bas / plus haut » : une barre par semaine sur 3 mois ; phrase rouge sur la première semaine qui passe sous zéro ; les montants sont dans les pastilles et la phrase lue', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveText('Semaine du 21/12 : le compte passe à −20 000,00 €');
  const puces = (await zone(page).locator('[data-role="semaines"] button').allInnerTexts()).map(n);
  expect(puces).toHaveLength(14);
  expect(puces.slice(0, 5)).toEqual(['Cette semaine plus bas 30 000,00 € · fin 30 000,00 €', 'Semaine du 21/12 plus bas −20 000,00 € · fin −20 000,00 €', 'Semaine du 28/12 plus bas −20 000,00 € · fin 57 000,00 €', 'Semaine du 04/01 plus bas 42 000,00 € · fin 42 000,00 €', 'Semaine du 11/01 plus bas 42 000,00 € · fin 42 000,00 €']);
  const texte = n(await zone(page).locator('[data-role="graphique"]').getAttribute('aria-label'));
  expect(texte).toContain('Le solde, du plus bas au plus haut : Cette semaine, de 30 000,00 € à 100 000,00 €, fin 30 000,00 € ; Semaine du 21/12, de −20 000,00 € à 30 000,00 €, fin −20 000,00 €');
  await capturerBloc(page, 'P11-graphique-clair');
});

test('T-PR6.11 une barre verte au-dessus de la ligne, rouge en dessous : les couleurs du thème sont celles du dessin (vert ça passe, rouge il manquera)', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  const sondes = await zone(page).locator('[data-role="graphique"]').evaluate(async (racine) => {
    const canvas = racine.querySelector('canvas');
    const boite = canvas.getBoundingClientRect();
    const rapport = canvas.width / boite.width;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    const s = getComputedStyle(document.documentElement);
    const lire = (x, y) => [...c.getImageData(Math.round(x * rapport), Math.round(y * rapport), 1, 1).data.slice(0, 3)];
    const colonne = (i) => 84 + (i + 0.5) * ((boite.width - 108) / 14);   // la grille du graphique : 84 px à gauche (montants), 24 à droite, 14 semaines
    const parmi = (i) => { const vus = new Set(); for (let y = 30; y < boite.height - 36; y += 1) vus.add(lire(colonne(i), y).join(',')); return [...vus]; };
    // Le rouge d'une BARRE est une surface : à la même hauteur, 5 points sur 12 px. L'étiquette « plus bas … (le 22/12) », du même rouge, passe sous la 4e barre quand le menu est affiché : ses traits de lettres ne comptent pas.
    const enSurface = (i, rvb) => { for (let y = 30; y < boite.height - 36; y += 1) if ([-6, -3, 0, 3, 6].every((dx) => lire(colonne(i) + dx, y).join(',') === rvb)) return true; return false; };
    const css = (nom) => { const e = document.createElement('i'); e.style.color = s.getPropertyValue(nom); document.body.append(e); const rvb = getComputedStyle(e).color.match(/\d+/g).slice(0, 3).join(','); e.remove(); return rvb; };
    return { ok: css('--succes'), colonnes: [0, 1, 2, 3, 4].map(parmi), rouges: [0, 1, 2, 3, 4].map((i) => enSurface(i, css('--retard'))) };
  });
  const aVert = (i) => sondes.colonnes[i].includes(sondes.ok);
  const aRouge = (i) => sondes.rouges[i];
  expect([0, 3, 4].map(aVert)).toEqual([true, true, true]);
  expect([0, 3, 4].map(aRouge)).toEqual([false, false, false]);
  expect(aRouge(1), 'la semaine du 21/12 descend sous zéro : sa partie sous la ligne est rouge').toBe(true);
  expect(aVert(1), 'et sa partie au-dessus est verte').toBe(true);
});

// ————— T-PR6.12 les factures d'une semaine —————
test('T-PR6.12 un clic sur une semaine (sous le graphique) montre ses factures ; un second clic les referme ; Fermer aussi', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="detail"]')).toHaveCount(0);
  await zone(page).locator('[data-barre="semaine-2026-12-15"]').click();
  const detail = zone(page).locator('[data-role="detail"]');
  await expect(detail.locator('h3')).toHaveText(/Factures de cette semaine .* \(2\)/);
  await expect(detail.locator('[data-role="ligne-detail"]')).toHaveCount(2);
  await expect(detail.locator('[data-role="ligne-detail"]').nth(0)).toContainText('Société B');
  await expect(detail.locator('[data-role="ligne-detail"]').nth(0)).toContainText('en retard');
  await expect(detail.locator('[data-role="ligne-detail"]').nth(0)).toContainText('-20 000,00');
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await expect(detail.locator('h3')).toHaveText('Factures de la semaine du 21/12 (1)');
  await expect(detail.locator('[data-role="ligne-detail"]')).toHaveCount(1);
  await zone(page).locator('[data-barre="semaine-2026-12-28"]').click();
  await expect(detail.locator('[data-role="ligne-detail"]').first()).toContainText('+77 000,00');
  await capturerBloc(page, 'P12-factures-de-la-semaine-clair');
  await zone(page).locator('[data-barre="semaine-2026-12-28"]').click();
  await expect(detail).toHaveCount(0);
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await detail.locator('[data-role="fermer-detail"]').click();
  await expect(detail).toHaveCount(0);
});

test('T-PR6.12 un clic sur le NOM d\'une semaine dans le graphique ouvre ses factures (le graphique est cliquable)', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await zone(page).locator('[data-role="graphique"]').scrollIntoViewIfNeeded();
  const boite = await zone(page).locator('[data-role="graphique"]').boundingBox();
  const x = boite.x + 84 + (1 + 0.5) * ((boite.width - 108) / 14);   // la 2e colonne : la semaine du 21/12
  await page.mouse.click(x, boite.y + boite.height - 13);
  await expect(zone(page).locator('[data-role="detail"] h3')).toHaveText('Factures de la semaine du 21/12 (1)');
  await expect(zone(page).locator('[data-barre="semaine-2026-12-21"]')).toHaveAttribute('aria-pressed', 'true');
});

test('T-PR6.12 un clic sur une facture ouvre « Modifier une facture » sur cette facture (pour la décaler)', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await zone(page).locator('[data-role="ligne-detail"] [data-role="ouvrir-ligne"]').first().click();
  await expect(page.locator('.dialogue-tresorerie')).toBeVisible();
  await expect(page.locator('.dialogue-tresorerie')).toContainText('Société D');
});

test('T-PR6.12 le détail ouvert se met à jour après une écriture : je décale une facture, elle quitte la semaine, la semaine reste ouverte', async ({ page }) => {
  const avant = JEU_7();
  const apres = avant.map((l) => (l.numero === 'F-12' ? { ...l, date_echeance: '2027-02-15', date_saisie: '2027-02-15' } : l));   // « Société D » est décalée de la semaine du 21/12 à février
  await ouvrir(page, { lignes: avant, saisie: SAISIE(), previsionApres: previsionDe(apres, { saisie: SAISIE() }) });
  await graphiquePret(page);
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await expect(zone(page).locator('[data-role="detail"] h3')).toHaveText('Factures de la semaine du 21/12 (1)');
  await zone(page).locator('[data-role="ligne-detail"] [data-role="ouvrir-ligne"]').click();
  await page.locator('.dialogue-tresorerie [data-action="date"]').click();
  await page.locator('.dialogue-tresorerie [data-role="saisie-date"]').fill('2027-02-15');
  await page.locator('.dialogue-tresorerie').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.dialogue-tresorerie')).toHaveCount(0);
  await expect(zone(page).locator('[data-role="detail"] h3')).toHaveText('Factures de la semaine du 21/12 (0)');   // la semaine reste ouverte, la ligne en est partie
  await expect(zone(page).locator('[data-role="detail-vide"]')).toBeVisible();
  await expect(zone(page).locator('[data-role="ligne-detail"]')).toHaveCount(0);
  await expect(zone(page).locator('[data-barre="semaine-2026-12-21"]')).toHaveAttribute('aria-pressed', 'true');
});

test('T-PR6.12 un clic sur une pastille garde le focus sur elle, ne redessine pas le graphique, et la phrase rouge est annoncée en « status »', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await expect(zone(page).locator('[data-role="phrase-trou"]')).toHaveAttribute('role', 'status');
  const canvas = await zone(page).locator('[data-role="graphique"] canvas').elementHandle();
  await zone(page).locator('[data-barre="semaine-2026-12-28"]').click();
  await expect(zone(page).locator('[data-barre="semaine-2026-12-28"]')).toBeFocused();
  await expect(zone(page).locator('[data-barre="semaine-2026-12-28"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await canvas.evaluate((c) => c.isConnected), 'le graphique n\'est pas redessiné').toBe(true);
  await zone(page).locator('[data-barre="semaine-2026-12-28"]').click();
  await expect(zone(page).locator('[data-barre="semaine-2026-12-28"]')).toBeFocused();
  await expect(zone(page).locator('[data-barre="semaine-2026-12-28"]')).toHaveAttribute('aria-pressed', 'false');
});

test('T-PR6.11 un clic au MILIEU d\'une barre (la première, à mi-hauteur) ouvre ses lignes, pas seulement le nom en dessous', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await zone(page).locator('[data-role="graphique"]').scrollIntoViewIfNeeded();
  const boite = await zone(page).locator('[data-role="graphique"]').boundingBox();
  await page.mouse.click(boite.x + 84 + 0.5 * ((boite.width - 108) / 14), boite.y + 100);   // la première barre (30 000,00 € → 100 000,00 €), vers 50 000,00 €
  await expect(zone(page).locator('[data-barre="semaine-2026-12-15"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(zone(page).locator('[data-role="detail"]')).toBeVisible();
});

test('T-PR6.11 les deux sens la même semaine, avec des centimes : chacun sur sa ligne, montants arrondis à l\'euro sur le graphique et les pastilles', async ({ page }) => {
  const lignes = [
    ligne({ nom: 'Société B', numero: 'F-20', montant_signe: -105050, date_echeance: '2026-12-16', date_saisie: '2026-12-16' }),
    ligne({ nom: 'Société E', sens: 'client', numero: 'FC-20', montant_signe: 200000, date_echeance: '2026-12-17', date_saisie: '2026-12-17' }),
  ];
  await ouvrir(page, { lignes, saisie: SAISIE(10000000) });
  await graphiquePret(page);
  const puces = (await zone(page).locator('[data-role="semaines"] button').allInnerTexts()).map(n);
  expect(puces[0]).toContain('fin 100 949,50 €');   // 100 000 − 1 050,50 + 2 000 = 100 949,50 : arrondi
  expect(n(await zone(page).locator('[data-role="graphique"]').getAttribute('aria-label'))).toContain('fin 100 949,50 €');
  await capturerBloc(page, 'P11b-deux-sens-meme-semaine-clair');
});

// ————— T-PR6.13 les lignes d'un montant calculé —————
test('T-PR6.13 un clic sur un montant calculé montre ses lignes : payé depuis la saisie, reçu depuis la saisie, à payer, à recevoir', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  const detail = zone(page).locator('[data-role="detail"]');
  for (const [role, titre, nom] of [['paye', 'Payé depuis cette saisie (1)', 'Société A'], ['recu', 'Encaissé depuis cette saisie (1)', 'Société E'], ['a-payer', 'Encore à payer d’ici la fin du mois (1)', 'Société B'], ['a-recevoir', 'Encore à encaisser d’ici la fin du mois (1)', 'Société F']]) {
    await zone(page).locator(`[data-role="voir-${role}"]`).click();
    await expect(detail.locator('h3'), role).toHaveText(titre);
    await expect(detail.locator('[data-role="ligne-detail"]'), role).toContainText(nom);
  }
  await expect(detail.locator('[data-role="ligne-detail"]')).toContainText('+100,00');
  await capturer(page, 'P13-lignes-d-un-montant-clair');
  await expect(zone(page).locator('[data-role="voir-solde-calcule"]')).toHaveCount(0);
});

// ————— T-PR6.14 cohérence avec le tableau —————
test('T-PR6.14 les chiffres de la Prévision sont ceux du tableau : « Encore à payer » = À payer de l\'onglet du mois (lignes sans date comprises) ; les lignes d\'un chiffre s\'additionnent à ce chiffre', async ({ page }) => {
  const lignes = [...LIGNES(), ligne({ nom: 'Société L', numero: 'F-90', montant_signe: -5000, date_echeance: null, date_saisie: null }), ligne({ nom: 'Société N', sens: 'client', numero: 'FC-90', montant_signe: 7000, date_echeance: null, date_saisie: null })];
  await ouvrir(page, { lignes, saisie: SAISIE(), onglet: false });
  const euros = (t) => Number(n(t).replace(/[^\d,-]/g, '').replace(',', '.'));
  const totalOnglet = euros(await page.locator('[data-role="total-a-payer"] strong').textContent());
  const recevoirOnglet = euros(await page.locator('[data-role="total-a-recevoir"] strong').textContent());
  // PR C : le montant de « Sans date » se lit dans la liste des vues (« Tout ▾ ») ; il ne compte que la part à payer.
  await page.locator('[data-action="ouvrir-vues"]').click();
  const sansDate = euros(await page.locator('#menu-vues [data-vue="sans_date"] .menu-pop-nombre').textContent());
  await page.keyboard.press('Escape');
  expect(sansDate, 'la vue « Sans date » compte la ligne sans date').toBe(50);
  await allerAuSolde(page);
  await expect(zone(page).locator('[data-role="bloc-saisie"]')).toBeVisible();
  await deplier(page);
  const aPayer = Math.abs(euros(await calcule(page, 'a-payer').textContent()));
  expect(aPayer, 'à payer d\'ici la fin du mois = À payer de l\'onglet du mois (qui contient déjà les lignes sans date)').toBeCloseTo(totalOnglet, 2);
  expect(aPayer).toBeGreaterThan(sansDate);
  await expect(calcule(page, 'sans-date')).toContainText('dont 1 ligne sans date, comptée à payer');
  await zone(page).locator('[data-role="voir-a-payer"]').click();
  const montants = await zone(page).locator('[data-role="ligne-detail"] .tresorerie-detail-montant').allTextContents();
  expect(montants.length).toBeGreaterThan(1);
  expect(Math.abs(montants.reduce((t, m) => t + euros(m), 0)), 'les lignes du détail s\'additionnent au chiffre').toBeCloseTo(aPayer, 2);
  const aRecevoir = euros(await calcule(page, 'a-recevoir').textContent());
  // Écart voulu (spec §9) : le tableau range une ligne à recevoir sans date dans le mois courant, pas la prévision. L'écart est EXACTEMENT cette ligne (70 €), et la prévision le dit.
  expect(recevoirOnglet - aRecevoir, 'tableau − prévision = la ligne à recevoir sans date').toBeCloseTo(70, 2);
  await expect(zone(page).locator('[data-role="recevoir-sans-date"]')).toContainText('1 ligne à encaisser sans date, non comptée');
});

// ————— T-PR6.15 erreurs de lecture —————
test('T-PR6.15 la prévision ne se lit pas : message et « Réessayer », l\'Échéancier reste utilisable', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusPrevision: { statut: 503, code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.' } });
  await expect(zone(page).locator('[data-etat="erreur"]')).toContainText('La base a un souci, réessaie dans un instant.');
  await expect(zone(page).locator('[data-action="reessayer"]')).toBeVisible();
  await capturer(page, 'P15-erreur-de-lecture-clair');
  await allerAuTableau(page);
  await expect(page.locator('table.tableau-tresorerie')).toBeVisible();
});

test('T-PR6.15 un compte non autorisé (403) : sa phrase, sans bouton « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusPrevision: { statut: 403, code: 'tresorerie_droit_refuse', message: 'x' } });
  await expect(zone(page).locator('[data-etat="erreur"]')).toContainText('Cet écran est réservé aux personnes autorisées.');
  await expect(zone(page).locator('[data-action="reessayer"]')).toHaveCount(0);
});

test('T-PR6.15 un jeton périmé (401 sans code à nous) : l\'écran d\'accès « Revérifier », pas « Réessaie dans un instant » en boucle', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusPrevision: { statut: 401, code: 'acces_refuse', message: 'x' } });
  await expect(zone(page).locator('[data-role="tresorerie-acces"]')).toBeVisible();
  await expect(zone(page).getByRole('button', { name: 'Revérifier' })).toBeVisible();
});

test('T-PR6.15 la trésorerie n\'est pas installée : phrase claire', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusPrevision: { statut: 503, code: 'non_installe', message: 'x' } });
  await expect(zone(page).locator('[data-etat="erreur"]')).toContainText('n’est pas encore installée');
});

// ————— T-PR6.16 chargement —————
test('T-PR6.16 pendant la lecture : « Chargement de la prévision… » ; puis la prévision', async ({ page }) => {
  await ouvrir(page, { previsionEnAttente: true });
  await expect(zone(page).locator('[data-etat="chargement"]')).toContainText('Chargement du solde à venir…');
  await page.evaluate(() => window.__libererPrevision());
  await expect(zone(page).locator('[data-role="bloc-saisie"]')).toBeVisible();
});

test('T-PR6.16 la réponse tardive d\'un écran quitté est ignorée : on retourne à l\'Échéancier pendant la lecture, rien ne s\'affiche ni ne casse', async ({ page }) => {
  await ouvrir(page, { previsionEnAttente: true });
  await allerAuTableau(page);
  await expect(page.locator('table.tableau-tresorerie')).toBeVisible();
  await page.evaluate(() => window.__libererPrevision());
  await expect(zone(page)).toHaveCount(0);
  await expect(page.locator('table.tableau-tresorerie')).toBeVisible();
});

// ————— T-PR6.17 on y revient —————
test('T-PR6.17 on va aux Sociétés puis on revient (retour du navigateur) : la page « Solde à venir » est rouverte et la prévision est relue', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  const avant = await page.evaluate(() => window.__lecturesPrevision);
  expect(avant).toBe(1);
  await page.evaluate(() => { location.hash = '#/tresorerie/societes'; });   // PR C : plus de lien « Sociétés » dans le titre (menu de gauche, PR A)
  await expect(page.locator('[data-ecran="societes"]')).toBeVisible();
  await page.goBack();
  await expect(zone(page).locator('[data-role="bloc-semaines"]')).toBeVisible();   // 16/12/2026 : le détail du calcul est replié à chaque ouverture ; le compte semaine par semaine est toujours là
  await expect(page.locator('[data-ecran="solde"]')).toBeVisible();
  await graphiquePret(page);
  expect(await page.evaluate(() => window.__lecturesPrevision)).toBe(2);
});

// ————— T-PR6.18 thèmes —————
test('T-PR6.18 la prévision se lit en thème sombre (cases, graphique, phrase rouge, détail)', async ({ page }) => {
  await ouvrir(page, { sombre: true });
  await graphiquePret(page);
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  await expect(zone(page).locator('[data-role="detail"]')).toBeVisible();
  await capturerBloc(page, 'P18-prevision-sombre');
  const contraste = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const mesure = (sel) => {
      const el = document.querySelector(sel);
      let fond = [0, 0, 0];
      const pile = []; for (let x = el; x; x = x.parentElement) pile.push(x);
      for (const x of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(x).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); }
      const [hi, lo] = [lum(rvba(getComputedStyle(el).color)), lum(fond)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };
    return Object.fromEntries(['[data-role="solde-calcule"]', '[data-role="phrase-trou"]', '.tresorerie-prevision-nature-ecrire', '.tresorerie-detail-nom', '[data-role="saisie-solde"]'].map((s) => [s, mesure(s)]));
  });
  for (const [selecteur, valeur] of Object.entries(contraste)) expect(valeur, `contraste de ${selecteur}`).toBeGreaterThan(4.5);
});

test('T-PR6.18 la prévision se lit aussi en thème clair (contrastes)', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  const contraste = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const mesure = (sel) => {
      const el = document.querySelector(sel);
      let fond = [255, 255, 255];
      const pile = []; for (let x = el; x; x = x.parentElement) pile.push(x);
      for (const x of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(x).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); }
      const [hi, lo] = [lum(rvba(getComputedStyle(el).color)), lum(fond)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    };
    return Object.fromEntries(['[data-role="solde-calcule"]', '[data-role="phrase-trou"]', '.tresorerie-prevision-nature-ecrire', '[data-role="saisie-solde"]'].map((s) => [s, mesure(s)]));
  });
  for (const [selecteur, valeur] of Object.entries(contraste)) expect(valeur, `contraste de ${selecteur}`).toBeGreaterThan(4.5);
  await capturer(page, 'P18-prevision-clair');
});

// ————— T-PR6.19 mise en page —————
test('T-PR6.19 largeur 1280 : rien ne déborde de la page, le tableau des chiffres et la ligne de saisie restent dans leur cadre, l\'en-tête collant du tableau ne recouvre rien', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  const sortie = await page.evaluate(() => {
    const cadre = document.querySelector('[data-role="bloc-saisie"]').getBoundingClientRect();
    const horsCadre = [...document.querySelectorAll('[data-role="bloc-saisie"] > * , [data-role="bloc-saisie"] .tresorerie-saisie-ligne > *')].filter((e) => e.getBoundingClientRect().right > cadre.right + 1).length;
    return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, horsCadre };
  });
  expect(sortie.page).toBeLessThanOrEqual(0);
  expect(sortie.horsCadre).toBe(0);
});

test('T-PR6.19 les noms ne sont jamais écrits avec un prénom : aucun prénom, aucun « CRM » dans la zone', async ({ page }) => {
  await ouvrir(page);
  await graphiquePret(page);
  await zone(page).locator('[data-barre="semaine-2026-12-21"]').click();
  const texte = await zone(page).innerText();
  expect(texte).not.toMatch(/Chevalier|Jérôme|Jerome|Charles|\bCRM\b/i);
});

// ————— DS : la date du solde saisi est toujours celle du jour (décision du 17/12/2026) —————
// Le calcul (vue tresorerie_v_prevision) part du MOMENT de la saisie, pas de la date écrite : un solde daté d'un jour passé donnait un résultat faux. La case date est donc la date du jour,
// en lecture seule (grise, sans calendrier), et l'enregistrement envoie toujours cette date.
const capturerSaisie = async (page, nom) => { const bloc = zone(page).locator('[data-role="saisie-ouverte"]'); await bloc.scrollIntoViewIfNeeded(); await bloc.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
for (const sombre of [false, true]) {
  test(`DS1 la case date est en lecture seule et vaut le jour donné par le serveur ; « Enregistrer le solde » envoie la date du jour (thème ${sombre ? 'sombre' : 'clair'})`, async ({ page }) => {
    await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000), sombre });
    const date = zone(page).locator('[data-role="saisie-date-solde"]');
    await expect(zone(page).locator('.tresorerie-saisie-libelle')).toHaveText('Solde lu à la banque aujourd’hui, le');
    await expect(date).toHaveValue('15/12/2026');
    await expect(date).toHaveAttribute('data-jour', AUJOURDHUI);
    await expect(date).toHaveAttribute('readonly', '');
    await expect(date).toHaveAttribute('aria-readonly', 'true');
    await expect(date).not.toBeEditable();
    await expect(date).toHaveAttribute('type', 'text');   // pas de calendrier
    await expect(date).toHaveClass(/tresorerie-case-fige/);
    await expect(date).not.toHaveClass(/tresorerie-case-ecrire/);
    // la case figée n'a pas le fond jaune de la case à taper, et son texte se lit (contraste avec son fond)
    const fonds = await page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rvb = (coul) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = coul; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
      const d = document.querySelector('[data-role="saisie-date-solde"]');
      const m = document.querySelector('[data-role="saisie-solde"]');
      return { date: rvb(getComputedStyle(d).backgroundColor), texte: rvb(getComputedStyle(d).color), montant: rvb(getComputedStyle(m).backgroundColor) };
    });
    expect(fonds.date, 'la date figée n’a pas le fond jaune de la case à taper').not.toEqual(fonds.montant);
    const lum = ([r, v, b]) => 0.2126 * r + 0.7152 * v + 0.0722 * b;
    expect(Math.abs(lum(fonds.date) - lum(fonds.texte)), 'le texte de la date se détache de son fond').toBeGreaterThan(60);
    await capturerSaisie(page, `DS1-date-du-jour-${sombre ? 'sombre' : 'clair'}`);
    await zone(page).locator('[data-role="saisie-solde"]').fill('2 500,00');
    await zone(page).locator('[data-role="enregistrer-solde"]').click();
    await expect.poll(() => ecrits(page)).toEqual([{ montant: 250000, date: AUJOURDHUI }]);
  });
}

test('DS2 le ⓘ du libellé explique pourquoi la date est celle du jour (le calcul part du moment de l’enregistrement)', async ({ page }) => {
  await ouvrir(page, { lignes: JEU_4(), saisie: SAISIE(10000) });
  const etiquette = zone(page).locator('.tresorerie-saisie-etiquette');
  await expect(etiquette.locator('.bouton-info')).toHaveCount(1);
  await etiquette.locator('.bouton-info').click();
  const bulle = etiquette.locator('[data-role="bulle-date-du-jour"]');
  await expect(bulle).toBeVisible();
  await expect(bulle).toHaveText('Tape le solde affiché par ta banque aujourd’hui. Le calcul part du moment où tu l’enregistres : un solde d’un autre jour donnerait un résultat faux.');
  await expect(etiquette.locator('.bouton-info')).toHaveAttribute('aria-label', /Explication : Solde du jour : Tape le solde affiché par ta banque aujourd’hui/);
  await page.waitForTimeout(200);
  await capturer(page, 'DS2-bulle-date-du-jour-clair');
});

// ————— R1 (petites réparations, 22/12/2026) : l'erreur « Cannot read properties of undefined (reading 'paye') » à l'ouverture du Solde à venir —————
// Cause : l'écran lisait `rep.rubriques.paye` (et `rep.lignes[id]`) sans garde ; une réponse sans `rubriques` (serveur pas encore à jour, ou réponse d'avant) cassait tout l'écran.
// Réparation : la liste manque = pas de bouton « voir les lignes » (le chiffre reste affiché), jamais d'erreur. La réponse du faux serveur est celle du VRAI code, amputée de `rubriques` et `lignes`.
test('R1 le Solde à venir s’ouvre sans erreur quand la réponse n’a pas la liste des lignes (rubriques) : chiffres affichés, aucun bouton « voir les lignes »', async ({ page }) => {
  const complete = previsionDe(JEU_4(), { saisie: SAISIE(10000) });
  const { rubriques: _r, lignes: _l, ...sansListes } = complete;
  await ouvrir(page, { lignes: JEU_4(), prevision: sansListes });
  await expect(zone(page).locator('[data-role="bloc-calcul"]')).toBeVisible();
  await expect(calcule(page, 'paye')).toHaveText(/100,00/);
  await expect(calcule(page, 'recu')).toHaveText(/100,00/);
  await expect(zone(page).locator('[data-role^="voir-"]:not([data-role="voir-calcul"])')).toHaveCount(0);
  await expect(zone(page).locator('button.tresorerie-montant-clic')).toHaveCount(0);
  await expect(zone(page).locator('button[data-tuile]')).toHaveCount(0);   // les tuiles gardent leur chiffre mais ne s'ouvrent pas : pas de liste à montrer
  await expect(zone(page).locator('[data-tuile="solde"] [data-role="montant-tuile"]')).not.toHaveText('');
  await page.waitForTimeout(200);
  await capturer(page, 'R1-solde-sans-rubriques');
});
