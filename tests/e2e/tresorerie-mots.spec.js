// Trésorerie, PR E (16/12/2026) : les mots de Jérôme à l'écran (« À encaisser », « ENCAISSÉ », « encaissée en … »). Critère E1 du brief E ; E3 à E8 sont des tests node (tests/tresorerie-mots.test.js).
// E2 (la page « Solde à venir ») est passé dans la PR A. Ordinateur seulement. Aucun réseau réel (faux réseau de _tresorerie-faux.js), données inventées. Captures dans tests/e2e/captures/tresorerie-mots/
// (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-mots/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
/** Capture de 900 px de large qui commence au bord gauche de la page Trésorerie (la barre latérale est rognée). */
async function capturer(page, nom) {
  const b = await page.locator('.page-tresorerie').first().boundingBox();
  const x = Math.max(0, Math.floor(b.x) - 8);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: Math.min(900, 1280 - x), height: 900 } });
}

/** Le jeu habituel + une facture client de septembre encaissée le 04/12 (« ENCAISSÉ », « encaissée en déc. »). */
const JEU = () => [...LIGNES(), ligne({ nom: 'Société K', sens: 'client', numero: 'FC-9', montant_signe: 10000, date_echeance: '2026-09-20', date_saisie: '2026-09-20', regle_le: '2026-12-04' })];

test('E1 écran : barre d\'état « À encaisser : … », légende « à encaisser » et « PAYÉ / ENCAISSÉ », une ligne client payée dit « ENCAISSÉ » et « encaissée en déc. »', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: JEU() });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);

  // Décembre : la barre d'état et la légende.
  await expect(page.locator('[data-role="total-a-recevoir"]')).toHaveText(/^À encaisser : /);
  await expect(page.locator('[data-role="legende"] li')).toHaveText(['IMPAYÉ (date passée)', 'à payer', 'PAYÉ / ENCAISSÉ', 'à encaisser', 'DÉLÉGATION']);
  await expect(page.locator('tr[data-etat="a_recevoir"] [data-role="mot-etat"]').first()).toHaveText('à encaisser');
  await capturer(page, 'E1-decembre-a-encaisser');

  // Septembre : la facture client encaissée en décembre.
  await page.locator('[data-role="onglets"] button[data-mois="2026-09"]').click();
  const fc9 = page.locator('tr[data-echeance]', { hasText: 'FC-9' });
  await expect(fc9.locator('[data-role="mot-etat"]')).toHaveText('ENCAISSÉ');
  await expect(fc9.locator('[data-role="mention-etat"]')).toHaveText('encaissée en déc.');
  // Aucun ancien mot dans le tableau (identifiants intacts : `total-a-recevoir`, `data-etat="recu"`).
  await expect(fc9).toHaveAttribute('data-etat', 'recu');
  const texte = await page.locator('[data-role="fenetre"]').innerText();
  expect(texte).not.toMatch(/recevoir|REÇU|reçue en/i);
  await capturer(page, 'E1-septembre-encaisse');
});
