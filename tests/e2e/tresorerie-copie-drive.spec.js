// Module Trésorerie, T1b : la section « Sauvegarde » (Réglages > Trésorerie) dit où sont les copies de nuit : le lien « Ouvrir le dossier des copies » quand le dossier est branché, sinon
// « Dossier des copies : – ⓘ » avec la bulle qui dit pourquoi ; sous la date, la phrase de rotation (écrite par le serveur, avec 4 h 45). L'aperçu de l'e-mail du lundi montre le même bloc que l'e-mail.
// Un test par critère (T1.E1), captures en thème clair ET sombre, ordinateur seulement (1280 px). Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js. Aucun dessin n'existe pour
// cette section (écarts : aucun dessin à comparer). Captures dans tests/e2e/captures/tresorerie-copie-drive/ (jamais commitées), rognées à 900 px sans la barre latérale. Identifiants inventés.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';
import { PHRASE_ROTATION } from '../../functions/src/base/tresorerie-sauvegarde-rotation.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-copie-drive/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const LIEN = 'https://drive.google.com/drive/folders/dossier-essai-0001';
const BRANCHEE = { derniere: { jour: '2026-12-14', quand: '2026-12-14 04:46' }, echec: null, nb_copies: 3, dossier: LIEN, rotation: PHRASE_ROTATION };
const PAS_BRANCHEE = { derniere: null, echec: null, nb_copies: 0, dossier: null, rotation: PHRASE_ROTATION };

async function ouvrir(page, { sombre = false, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route: 'reglages' });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Trésorerie');
}
/** Capture de 900 px de large qui commence au bord gauche de l'élément (la barre latérale est rognée). */
async function capturer(page, element, nom) {
  await element.scrollIntoViewIfNeeded();
  const b = await element.boundingBox();
  const x = Math.max(0, Math.floor(b.x) - 16);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: Math.min(900, 1280 - x), height: 900 } });
}

for (const sombre of [false, true]) {
  const theme = sombre ? 'sombre' : 'clair';
  test(`T1.E1 (${theme}) dossier branché : lien « Ouvrir le dossier des copies » (nouvel onglet) et phrase de rotation sous la date`, async ({ page }) => {
    await ouvrir(page, { sombre, copie: BRANCHEE });
    const section = page.locator('#reglages-export-tresorerie');
    await expect(section.locator('[data-role="copie-derniere"]')).toHaveText('Copie de secours : faite le 14/12/26 à 04:46');
    await expect(section.locator('[data-role="copie-rotation"]')).toHaveText('Une copie chaque nuit vers 4 h 45 ; on garde les 15 dernières nuits, les 8 derniers lundis et le 1er des 12 derniers mois.');
    const lien = section.locator('[data-role="copie-dossier-lien"]');
    await expect(lien).toHaveText('Ouvrir le dossier des copies');
    await expect(lien).toHaveAttribute('href', LIEN);
    await expect(lien).toHaveAttribute('target', '_blank');
    await expect(lien).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(section.locator('[data-role="copie-dossier"]')).toHaveAttribute('data-etat', 'branche');
    // L'ordre : la date, la rotation juste dessous, puis le dernier échec et le dossier.
    const roles = await section.locator('[data-role^="copie-"]:not([data-role="copie-dossier-lien"])').evaluateAll((els) => els.map((e) => e.dataset.role));
    // Dossier branché : la phrase « doit être rangée dans le dossier de l'entreprise » est retirée (la rotation la dit déjà).
    expect(roles).toEqual(['copie-derniere', 'copie-rotation', 'copie-echec', 'copie-dossier']);
    await capturer(page, section, `T1.E1-dossier-branche-${theme}`);
  });

  test(`T1.E1 (${theme}) dossier pas branché : « Dossier des copies : – ⓘ », la bulle dit pourquoi ; la ligne « jamais faite » reste`, async ({ page }) => {
    await ouvrir(page, { sombre, copie: PAS_BRANCHEE });
    const section = page.locator('#reglages-export-tresorerie');
    const dossier = section.locator('[data-role="copie-dossier"]');
    await expect(dossier).toContainText('Dossier des copies : –');
    await expect(dossier).toHaveAttribute('data-etat', 'absent');
    await expect(section.locator('[data-role="copie-dossier-lien"]')).toHaveCount(0);
    await expect(section.locator('[data-role="copie-derniere"]')).toContainText('Copie de secours : jamais faite');
    await expect(section.locator('[data-role="copie-rotation"]')).toContainText('4 h 45');
    await expect(section.locator('[data-role="copie-aide"]')).toContainText('Cette copie n’est pas encore en service.');
    await dossier.locator('.bouton-info').click();
    await expect(page.getByText('Le dossier de copie n’est pas encore branché : la copie partira chaque nuit dès qu’il le sera. L’accès au dossier se donne à part, par le propriétaire du dossier.').first()).toBeVisible();
    await capturer(page, section, `T1.E1-dossier-pas-branche-${theme}`);
  });

  test(`T1.E1 (${theme}) l'aperçu de l'e-mail du lundi montre le bloc « Copie de secours » de l'e-mail`, async ({ page }) => {
    await ouvrir(page, { sombre, sauvegardeApercu: { lien: LIEN, derniere_jour: '2026-12-14', lue: true } });
    await page.locator('#reglages-courriel-tresorerie [data-action="apercu-courriel"]').click();
    const bloc = page.locator('[data-role="apercu-sauvegarde"]');
    await expect(bloc).toContainText('Copie de secours (un fichier Excel chaque nuit vers 4 h 45, gardé 15 nuits, 8 lundis et 12 mois) : ouvrir le dossier');
    await expect(bloc).toContainText('Dernière copie réussie : 14/12/2026');
    await expect(bloc.locator('a')).toHaveAttribute('href', LIEN);
    await capturer(page, page.locator('.dialogue-tresorerie'), `T1.E1-apercu-courriel-${theme}`);
  });
}

test('T1.E1 lecture impossible : « Dossier des copies : – ⓘ » et « Garde des copies : – ⓘ », chacun avec sa bulle, jamais une ligne qui disparaît', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
  await ouvrir(page, { refusCopie: { statut: 503, code: 'base_injoignable', message: 'La base a un souci.' } });
  const section = page.locator('#reglages-export-tresorerie');
  await expect(section.locator('[data-role="copie-dossier"]')).toContainText('Dossier des copies : –');
  await expect(section.locator('[data-role="copie-rotation"]')).toContainText('Garde des copies : –');
  await section.locator('[data-role="copie-rotation"] .bouton-info').click();
  await expect(page.getByText('Combien de copies sont gardées n’a pas pu être lu. Réessaie dans un instant.').first()).toBeVisible();
  await capturer(page, section, 'T1.E1-lecture-impossible-clair');
});
