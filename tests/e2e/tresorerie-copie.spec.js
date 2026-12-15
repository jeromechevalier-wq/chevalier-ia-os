// Module Trésorerie, PR 8 : la ligne « copie de nuit » de la section « Sauvegarde » (Réglages > Trésorerie). Un test par critère du brief 08 (nom : T-PR8.E<n>), une capture par état, en thème clair
// ET sombre. Ordinateur seulement (1280 px). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js (action `tresorerie_lire_copie`). Aucun dessin n'existe pour cette ligne
// (écarts : aucun dessin à comparer). Captures dans tests/e2e/captures/tresorerie-copie/ (jamais commitées). Données inventées.
import { PRENOMS } from '../_prenoms-communs.js';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-copie/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const sombreDe = (s) => (s ? 'sombre' : 'clair');

async function ouvrirSauvegarde(page, { sombre = false, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route: 'reglages' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
  const section = page.locator('#reglages-export-tresorerie');
  await expect(section).toBeVisible();
  return section;
}
const lectures = (page) => page.evaluate(() => window.__lecturesCopie ?? 0);

for (const sombre of [false, true]) {
  test(`T-PR8.E1 (${sombreDe(sombre)}) aucune copie encore : « Copie de secours : jamais faite » + ⓘ qui dit pourquoi, « Dernier échec : aucun »`, async ({ page }) => {
    const section = await ouvrirSauvegarde(page, { sombre });
    const derniere = section.locator('[data-role="copie-derniere"]');
    await expect(derniere).toContainText('Copie de secours : jamais faite');
    await expect(section.locator('[data-role="copie-echec"]')).toHaveText('Dernier échec : aucun');
    await expect(section.locator('[data-role="copie-aide"]')).toContainText('Cette copie n’est pas encore en service.');
    const info = derniere.locator('.bouton-info');
    await expect(info).toHaveCount(1);
    await info.click();
    await expect(page.getByText('Aucune copie de secours n’a encore été faite', { exact: false }).first()).toBeVisible();
    expect(await lectures(page)).toBe(1);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR8.E1-jamais-faite-${sombreDe(sombre)}`);
  });

  test(`T-PR8.E2 (${sombreDe(sombre)}) une copie réussie : sa date et son heure ; aucun échec`, async ({ page }) => {
    const section = await ouvrirSauvegarde(page, { sombre, copie: { derniere: { jour: '2026-12-14', quand: '2026-12-14 02:10' }, echec: null, nb_copies: 3 } });
    await expect(section.locator('[data-role="copie-derniere"]')).toHaveText('Copie de secours : faite le 14/12/26 à 02:10');
    await expect(section.locator('[data-role="copie-echec"]')).toHaveText('Dernier échec : aucun');
    await expect(section.locator('[data-role="copie-aide"]')).not.toContainText('pas encore en service');
    await expect(section.locator('[data-role="copie-derniere"] .bouton-info')).toHaveCount(0);
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR8.E2-reussie-${sombreDe(sombre)}`);
  });

  test(`T-PR8.E3 (${sombreDe(sombre)}) un échec après une réussite : la date de l'échec et sa cause en français, la dernière réussite reste affichée`, async ({ page }) => {
    const section = await ouvrirSauvegarde(page, { sombre, copie: { derniere: { jour: '2026-12-10', quand: '2026-12-10 02:00' }, echec: { jour: '2026-12-11', quand: '2026-12-11 02:05', code: 'espace_plein', en_cours: true }, nb_copies: 2 } });
    await expect(section.locator('[data-role="copie-derniere"]')).toHaveText('Copie de secours : faite le 10/12/26 à 02:00');
    await expect(section.locator('[data-role="copie-echec"]')).toHaveText('Dernier échec : le 11/12/26 à 02:05 : il n’y a plus de place dans le dossier');
    await expect(section.locator('[data-role="copie-echec"]')).toHaveAttribute('data-etat', 'echec');
    await section.scrollIntoViewIfNeeded();
    await capturer(page, `T-PR8.E3-echec-${sombreDe(sombre)}`);
  });
}

const PHRASES = {
  acces_refuse: 'l’accès au dossier a été refusé', dossier_introuvable: 'le dossier est introuvable', espace_plein: 'il n’y a plus de place dans le dossier',
  connexion: 'la connexion au dossier a échoué', fichier_refuse: 'le dossier a refusé le fichier', autre: 'cause inconnue', inventee: 'cause inconnue',
};
const copieAvec = (code, enCours) => ({ derniere: { jour: '2026-12-12', quand: '2026-12-12 02:00' }, echec: { jour: '2026-12-11', quand: '2026-12-11 02:05', code, en_cours: enCours }, nb_copies: 2 });
for (const [code, phrase] of Object.entries(PHRASES)) {
  test(`T-PR8.E4 la cause « ${code} » se lit « ${phrase} » à l'écran (une cause inconnue dit « cause inconnue »)`, async ({ page }) => {
    const section = await ouvrirSauvegarde(page, { copie: copieAvec(code, true) });
    await expect(section.locator('[data-role="copie-echec"]')).toHaveText(`Dernier échec : le 11/12/26 à 02:05 : ${phrase}`);
  });
}
test('T-PR8.E4 un échec déjà réparé le dit : « (une copie a réussi depuis) »', async ({ page }) => {
  const section = await ouvrirSauvegarde(page, { copie: copieAvec('connexion', false) });
  await expect(section.locator('[data-role="copie-echec"]')).toHaveText('Dernier échec : le 11/12/26 à 02:05 : la connexion au dossier a échoué (une copie a réussi depuis)');
});

test('T-PR8.E5 le serveur refuse la lecture (403) : les deux lignes restent, « – ⓘ » dit pourquoi, la phrase de l\'erreur ne montre aucun détail', async ({ page }) => {
  const section = await ouvrirSauvegarde(page, { refusCopie: { statut: 403, code: 'tresorerie_droit_refuse', message: 'Droit refusé.' } });
  const derniere = section.locator('[data-role="copie-derniere"]');
  const echec = section.locator('[data-role="copie-echec"]');
  await expect(derniere).toContainText('–');
  await expect(derniere.locator('.bouton-info')).toHaveCount(1);
  await expect(echec).toContainText('Dernier échec : –');
  await expect(echec.locator('.bouton-info')).toHaveCount(1);
  await derniere.locator('.bouton-info').click();
  await expect(page.getByText('La date de la dernière copie n’a pas pu être lue. Réessaie dans un instant.').first()).toBeVisible();
  await expect(section.locator('[data-action="exporter-excel"]')).toBeEnabled();   // le reste de la section marche
  await capturer(page, 'T-PR8.E5-lecture-refusee-clair');
}, ATTENDUES);

test('T-PR8.E6 la lecture est seule (aucune écriture), une seule fois, par la bonne porte ; aucun prénom ni « CRM » ; la section tient en 1280 px', async ({ page }) => {
  const section = await ouvrirSauvegarde(page, { copie: { derniere: { jour: '2026-12-14', quand: '2026-12-14 02:10' }, echec: null, nb_copies: 1 } });
  expect(await lectures(page)).toBe(1);
  const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('copie')));
  expect(appels).toEqual([{ methode: 'POST', chemin: '/action/tresorerie_lire_copie', corps: {} }]);
  expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  const texte = await section.innerText();
  expect(texte).not.toMatch(PRENOMS);
  expect(texte).not.toMatch(/CRM/);
  const l = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: window.innerWidth }));
  expect(l.page).toBeLessThanOrEqual(l.fenetre);
});

// ————— Le titre du tableau dit la même chose que la section « Sauvegarde » (même lecture, même transaction) —————
async function ouvrirTableau(page, { sombre = false, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  await expect(page.locator('[data-role="corps"] table').first()).toBeVisible();
  return page.locator('[data-role="copie"]');
}
for (const sombre of [false, true]) {
  test(`T-PR8.E7 (${sombreDe(sombre)}) le titre du tableau dit la VRAIE date de la dernière copie (la même que la section « Sauvegarde »), jamais « jamais faite » à tort`, async ({ page }) => {
    const titre = await ouvrirTableau(page, { sombre, copie: { derniere: { jour: '2026-12-14', quand: '2026-12-14 02:10' }, echec: null, nb_copies: 3 } });
    await expect(titre).toHaveText('Copie de secours : faite le 14/12/26');
    await expect(titre.locator('.bouton-info')).toHaveCount(0);
    // Aucune lecture de plus : la date vient de la réponse du tableau (une seule requête, une seule transaction)
    expect(await page.evaluate(() => window.__lecturesCopie ?? 0)).toBe(0);
    await capturer(page, `T-PR8.E7-titre-date-${sombreDe(sombre)}`);
  });
}
test('T-PR8.E7 aucune copie tentée : « jamais faite » + ⓘ (le dossier n\'est pas encore branché)', async ({ page }) => {
  const a = await ouvrirTableau(page, { copie: { derniere: null, echec: null, nb_copies: 0 } });
  await expect(a).toContainText('Copie de secours : jamais faite');
  await expect(a.locator('.bouton-info')).toHaveCount(1);
  await capturer(page, 'T-PR8.E7-titre-jamais-clair');
});
test('T-PR8.E7 des copies tentées sans réussite : « aucune copie réussie » + ⓘ, jamais « jamais faite »', async ({ page }) => {
  const b = await ouvrirTableau(page, { copie: { derniere: null, echec: { jour: '2026-12-11', quand: '2026-12-11 02:05', code: 'connexion', en_cours: true }, nb_copies: 2 } });
  await expect(b).toContainText('aucune copie réussie');
  await expect(b).not.toContainText('jamais faite');
  await expect(b.locator('.bouton-info')).toHaveCount(1);
});
test('T-PR8.E7 copie non lue (le serveur ne l\'a pas rendue) : « – ⓘ » qui dit pourquoi, jamais « jamais faite »', async ({ page }) => {
  const c = await ouvrirTableau(page, { copieTableau: null });
  await expect(c).toContainText('Copie de secours : –');
  await expect(c).not.toContainText('jamais faite');
  await expect(c.locator('.bouton-info')).toHaveCount(1);
  await c.locator('.bouton-info').click();
  await expect(page.getByText('La date de la dernière copie n’a pas pu être lue.').first()).toBeVisible();
  await capturer(page, 'T-PR8.E7-titre-non-lue-clair');
});
