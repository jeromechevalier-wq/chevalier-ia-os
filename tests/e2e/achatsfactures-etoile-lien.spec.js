// L'étoile PAR LIEN (23/12/2026, spec et maquette « essai C » validées par le propriétaire) sur les cases « Agence » et « Chantiers » de la fiche d'une facture. Un test par point (EL-E1…).
// Ordinateur seulement. Données INVENTÉES (dépôt public). Faux réseau : _faux-affectation.js, option `liensIa` (base AVEC la migration 178) ; sans l'option, l'écran d'avant.
// Captures (claires et sombres) seulement si CAPTURES_EL est donné (dossier hors du dépôt).
import { test, expect, attendreCalme, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, masquerMenu } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { factures, AGENCE, A, ouvrirFiche, etape, caseBon, ouvrirEtape, choisir, affectations } from './_faux-affectation.js';

const DOSSIER = process.env.CAPTURES_EL;
const SIREN = '900000001';
const FICHES = [{ id: '0000000a-0000-4000-8000-0000000000f1', nom: 'Fournisseur A', siren: SIREN, nom_court: null, statut: 'actif' }];
const AGENCES = [AGENCE('50000000500008'), { ...AGENCE('50000000500016'), id: 'ag2', nom_agence: 'Agence Sud' }];
const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'Arthur', chantier_propose_id: A, source: 'ecriture' },
  { bon_numero: '8813', chantier_lu: 'Arthur', chantier_propose_id: A, source: 'ecriture' },
  { bon_numero: '8817', chantier_lu: 'Lot Bruyère', chantier_propose_id: null, source: null, raison: 'inconnu' },
  { bon_numero: '8820', chantier_lu: 'DEPOT NORD', chantier_propose_id: null, source: null, raison: 'depot' }] };
const bon = (n, texte, plus = {}) => ({ case_code: 'chantier', endroit: `bon:${n}`, texte_lu: texte, ...plus });
const ARTHUR = (plus = {}) => ({ lien_id: 'lien-arthur', choix_id: A, mode_ia: 'manuel', validations_de_suite: 0, ...plus });
const liens = (arthur = {}, agence = {}) => ({ af1: [bon('8812', 'Arthur', ARTHUR(arthur)), bon('8813', 'Arthur', ARTHUR(arthur)), bon('8817', 'Lot Bruyère'), bon('8820', 'DEPOT NORD', { retenable: false }),
  ...(agence ? [{ case_code: 'agence', endroit: 'facture', texte_lu: '04100 Valmoran', ...agence }] : [])] });
const ouvrir = (page, o = {}) => ouvrirFiche(page, 'af1', { factures: factures().map((f) => ({ ...f, fournisseur_siren: SIREN })), fiches: FICHES, agences: AGENCES, propositions: LUS, reglesIa: { mode: 'sans_ia', modeAgence: 'sans_ia' },
  agencesPosees: true, liensIa: liens(), ...o });

const zone = (page) => page.locator('[data-bloc="champs"] [data-champ="agence"]');
const laCase = (page) => zone(page).locator('[data-role="case-agence"]');
const rang = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const etoile = (ou) => ou.locator('[data-role="etoile-lien"] [data-role="etoile-ia"]').first();
const menu = (page) => page.locator('[data-role="menu-case"]');
const reglages = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/regler_mode_choix_ia').map((a) => a.corps));
const regler = async (page, ou, mode) => { await etoile(ou).click(); await menu(page).locator(`[data-role="choix-etoile"][data-mode="${mode}"]`).click(); };
async function capturer(page, nom, cible) {
  if (!DOSSIER) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await cible.first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await attendreCalme(page, 200, 2000);
    await page.screenshot({ path: `${DOSSIER}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

// Une étoile par lien, pour tout l'espace : tout compte la règle. EL-E9 : une maison dont le titulaire est un autre compte.
const semerTitulaire = (titulaire) => semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, ...(titulaire ? {} : { comptes_jerome_seul: [CHARLES], modules: ['achatsfactures'] }) } });
test.beforeEach(() => semerTitulaire(true));
test.afterAll(() => semerTitulaire(true));

test('EL-E1 ordre case, coche, étoile ; bords gauches et étoiles alignés sur toutes les rangées ; sans coche, la case s’allonge jusqu’à l’étoile', async ({ page }) => {
  await ouvrir(page);
  await masquerMenu(page); // largeur de page d'avant : menu affiché à 1240 px, le chantier proposé est coupé
  await ouvrirEtape(page);
  const boites = async (r) => ({ laCase: await r.locator('[data-role="case-ou"]').first().boundingBox(), etoile: await r.locator('[data-role="etoile-lien"]').first().boundingBox(),
    coche: await r.locator('[data-action="valider-case"]').count() ? await r.locator('[data-action="valider-case"]').boundingBox() : null });
  const avec = await boites(rang(page, '8812'));
  expect(avec.coche.x).toBeGreaterThanOrEqual(avec.laCase.x + avec.laCase.width);
  expect(avec.etoile.x).toBeGreaterThanOrEqual(avec.coche.x + avec.coche.width);
  // Le chantier proposé se lit en entier : on valide ce qu'on a lu.
  expect(await caseBon(page, '8812').locator('.etape-case-texte').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  const sans = await boites(rang(page, '8817'));
  expect(sans.coche).toBeNull();
  expect(sans.laCase.width).toBeGreaterThan(avec.laCase.width + 20);
  for (const r of [rang(page, '8817'), rang(page, '8820'), rang(page, '8824'), etape(page).locator('[data-role="toute-la-facture"]')]) {
    const b = await boites(r);
    expect(Math.abs(b.laCase.x - avec.laCase.x)).toBeLessThan(1.5);
    expect(Math.abs(b.etoile.x - avec.etoile.x)).toBeLessThan(1.5);
  }
  const [c, k, e] = [await laCase(page).boundingBox(), await zone(page).locator('[data-action="valider-case"]').boundingBox(), await zone(page).locator('[data-role="etoile-lien"]').boundingBox()];
  expect(k.x).toBeGreaterThanOrEqual(c.x + c.width);
  expect(e.x).toBeGreaterThanOrEqual(k.x + k.width);
  // Une ligne détaillée garde les mêmes alignements.
  await rang(page, '8812').locator('[data-action="detailler"]').click();
  const ligne = await boites(etape(page).locator('tr.etape-ligne-case').first());
  expect(Math.abs(ligne.laCase.x - avec.laCase.x)).toBeLessThan(1.5);
  expect(Math.abs(ligne.etoile.x - avec.etoile.x)).toBeLessThan(1.5);
  await rang(page, '8812').locator('[data-action="detailler"]').click();
  await capturer(page, 'EL-E1-chantiers', etape(page));
  await capturer(page, 'EL-E1-agence', zone(page));
});

test('EL-E2 plus de réglage par fournisseur sur la fiche : ni ligne en tête de l’étape, ni étoile près du titre « Agence », et « sans IA » chez le fournisseur ne cache rien', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(page.locator('[data-role="reglage-ia"], .reglage-ia-ligne, .reglage-ia-case-titre')).toHaveCount(0);
  await expect(etape(page).locator('[data-role="resume-propositions"]')).toHaveText('5 bons · 2 propositions');
  await expect(caseBon(page, '8812')).toContainText('✨');
  await expect(laCase(page)).toContainText('✨');
  await expect(zone(page).locator('[data-role="texte-lu"]')).toContainText('lu : « 04100 Valmoran »');
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/regles_')).length)).toBe(0);
});

test('EL-E10 validées sans clic : bord plein, « validée automatiquement », étoile pleine, pas de coche ; la personne change le chantier et remet l’agence « À choisir »', async ({ page }) => {
  const AUTO = 'robot:regles';
  await ouvrir(page, { factures: factures().map((f) => ({ ...f, fournisseur_siren: SIREN, ...(f.id === 'af1' ? { etablissement_id: 'ag1' } : {}) })), agencesPosees: { af1: AUTO },
    liensIa: liens({ mode_ia: 'auto' }, { lien_id: 'lien-ag', choix_id: 'ag1', mode_ia: 'auto' }),
    endroits: ['8812', '8813'].map((n, i) => ({ facture_id: 'af1', question: 'ou', niveau: 'bon', bon_numero: n, ligne_id: null, ordre: i + 1, reponse: 'chantier', chantier_id: A, cree_par: AUTO, cree_le: '2026-12-23T10:00:00Z' })) });
  await ouvrirEtape(page);
  for (const ou of [zone(page), rang(page, '8812')]) {
    await expect(ou).toContainText('validée automatiquement');
    await expect(etoile(ou)).toHaveAttribute('data-aspect', 'pleine');
    await expect(ou.locator('[data-action="valider-case"]')).toHaveCount(0);
  }
  await expect(caseBon(page, '8812')).toContainText('✨');
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(0);
  await capturer(page, 'EL-E10-chantiers', etape(page));
  await capturer(page, 'EL-E10-agence', zone(page));
  await choisir(page, caseBon(page, '8812'), 'chantier B');
  await expect(rang(page, '8812')).toContainText('validée par toi');
  await expect(rang(page, '8813')).toContainText('validée automatiquement');
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'pleine'); // l'étoile et le lien ne changent pas seuls
  await laCase(page).click();
  await menu(page).locator('[data-role="entree-a_choisir"]').click();
  await expect(laCase(page)).not.toContainText('Agence Nord');
  expect(await reglages(page)).toEqual([]);
});

test('EL-E3 le menu : trois choix et leur phrase ; un choix s’enregistre pour ce texte, donc sur chaque bon qui le porte ; « sans IA » retire la proposition', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await etoile(rang(page, '8812')).click();
  await expect(menu(page)).toContainText('Pour ce texte lu, l’IA…');
  await expect(menu(page).locator('[data-role="choix-etoile"]')).toHaveCount(3);
  await expect(menu(page).locator('[data-role="choix-etoile"] .etape-menu-libelle')).toHaveText([/Valider automatiquement/, /Valider moi-même/, /Ne pas utiliser l’IA/]);
  await expect(menu(page).locator('[data-mode="auto"]')).toContainText('La prochaine fois, la case est remplie et validée sans toi.');
  await expect(menu(page).locator('[data-mode="manuel"]')).toHaveAttribute('aria-selected', 'true');
  await capturer(page, 'EL-E3-menu', rang(page, '8812'));
  await menu(page).locator('[data-mode="sans_ia"]').click();
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'grise');
  await expect(etoile(rang(page, '8813'))).toHaveAttribute('data-aspect', 'grise');
  await expect(caseBon(page, '8812')).toHaveText(/À choisir/);
  expect(await reglages(page)).toEqual([{ id: 'lien-arthur', mode: 'sans_ia', mode_vu: 'manuel' }]);
  await regler(page, rang(page, '8812'), 'auto');
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'pleine');
  await expect(caseBon(page, '8812')).toContainText('✨');
  await expect(rang(page, '8812').locator('[data-action="valider-case"]')).toBeVisible(); // la facture déjà là reste à valider : « la prochaine fois »
  expect(await affectations(page)).toEqual([]);
});

test('EL-E4 étoile pleine avant le premier choix : rien n’est enregistré sans choix ; le lien qui naît la prend', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await regler(page, rang(page, '8817'), 'auto');
  await expect(etoile(rang(page, '8817'))).toHaveAttribute('data-aspect', 'pleine');
  await expect(rang(page, '8817').locator('[data-role="etoile-en-attente"]')).toHaveText('Ton prochain choix sera retenu en automatique.');
  expect(await reglages(page)).toEqual([]);
  await capturer(page, 'EL-E4-avant-le-choix', rang(page, '8817'));
  await choisir(page, caseBon(page, '8817'), 'chantier B');
  await expect.poll(() => reglages(page)).toEqual([{ id: 'lien-chantier-bon:8817', mode: 'auto', mode_vu: 'manuel' }]);
  await expect(etoile(rang(page, '8817'))).toHaveAttribute('data-aspect', 'pleine');
  await expect(rang(page, '8817').locator('[data-role="etoile-en-attente"]')).toHaveCount(0);
  // L'agence, par la coche.
  await regler(page, zone(page), 'auto');
  await expect(zone(page).locator('[data-role="etoile-en-attente"]')).toBeVisible();
  await zone(page).locator('[data-action="valider-case"]').click();
  await expect.poll(async () => (await reglages(page)).at(-1)).toEqual({ id: 'lien-agence-facture', mode: 'auto', mode_vu: 'manuel' });
  await expect(etoile(zone(page))).toHaveAttribute('data-aspect', 'pleine');
});

test('EL-E5 après 3 validations de suite : la question, une seule fois ; « Non » ne la repose pas ; « Oui » remplit l’étoile ; jamais tout seul', async ({ page }) => {
  await ouvrir(page, { liensIa: liens({ validations_de_suite: 2 }) });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(0);
  await rang(page, '8812').locator('[data-action="valider-case"]').click();
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(1);
  await expect(rang(page, '8812').locator('[data-role="question-auto"]')).toHaveText('Toujours automatiquement pour « Arthur » ? Oui · Non');
  expect(await reglages(page)).toEqual([]);
  await capturer(page, 'EL-E5-question', rang(page, '8812'));
  await etape(page).locator('[data-action="auto-non"]').click();
  await expect(etape(page).locator('[data-role="question-auto"]')).toHaveCount(0);
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'pointilles');
  expect(await reglages(page)).toEqual([{ id: 'lien-arthur', mode: 'manuel', mode_vu: 'manuel' }]);
});
test('EL-E5b « Oui » (case « Agence »)', async ({ page }) => {
  await ouvrir(page, { liensIa: liens({}, { lien_id: 'lien-ag', choix_id: 'ag1', mode_ia: 'manuel', validations_de_suite: 3 }) });
  await zone(page).locator('[data-action="auto-oui"]').click();
  await expect(etoile(zone(page))).toHaveAttribute('data-aspect', 'pleine');
  await expect(zone(page).locator('[data-role="question-auto"]')).toHaveCount(0);
  expect(await reglages(page)).toEqual([{ id: 'lien-ag', mode: 'auto', mode_vu: 'manuel' }]);
});

test('EL-E6 rien de lu : étoile grise, sans menu, et la phrase ; « Dépôt » ne se retient pas', async ({ page }) => {
  await ouvrir(page, { liensIa: liens({}, null) });
  await ouvrirEtape(page);
  for (const r of [rang(page, '8824'), zone(page)]) {
    await expect(etoile(r)).toHaveAttribute('data-aspect', 'grise');
    await expect(r.locator('[data-role="etoile-lien"] button')).toHaveCount(0);
    await expect(r.locator('[data-role="rien-de-lu"]')).toHaveText('rien de lu sur la facture');
  }
  await expect(rang(page, '8820').locator('[data-role="etoile-lien"] button')).toHaveCount(0);
  await expect(rang(page, '8820').locator('[data-role="rien-de-lu"]')).toHaveCount(0);
});

test('EL-E7 un refus de la base est dit sous la case, l’étoile ne change pas', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await page.evaluate(() => { window.__faux.refusEtoile = { code: 'a_change', message: 'Ce réglage vient de changer : recharge la page.' }; });
  await regler(page, rang(page, '8812'), 'auto');
  await expect(rang(page, '8812').locator('[data-role="erreur-etoile"]')).toContainText('vient de changer');
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'pointilles');
});

test('EL-E8 base sans 178 : l’écran d’avant (réglage par fournisseur), sans étoile sur les cases', async ({ page }) => {
  await ouvrir(page, { liensIa: null, reglesIa: { mode: null } });
  await ouvrirEtape(page);
  await expect(page.locator('[data-role="etoile-lien"], [data-role="rien-de-lu"]')).toHaveCount(0);
  await expect(etape(page).locator('.reglage-ia-ligne')).toBeVisible();
});

test('EL-E9 un compte qui n’est pas le titulaire règle l’étoile et répond à la question, comme tout compte de l’espace', async ({ page }) => {
  await semerTitulaire(false);
  await ouvrir(page, { liensIa: liens({ validations_de_suite: 3 }) });
  await ouvrirEtape(page);
  await rang(page, '8812').locator('[data-action="valider-case"]').click();
  await etape(page).locator('[data-action="auto-oui"]').click();
  await expect(etoile(rang(page, '8812'))).toHaveAttribute('data-aspect', 'pleine');
  await regler(page, rang(page, '8812'), 'manuel');
  await expect(etoile(rang(page, '8813'))).toHaveAttribute('data-aspect', 'pointilles');
  expect((await reglages(page)).map((r) => [r.id, r.mode])).toEqual([['lien-arthur', 'auto'], ['lien-arthur', 'manuel']]);
});
