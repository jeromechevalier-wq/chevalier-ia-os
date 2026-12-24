// 198 (R9d) : « Ce sont deux factures différentes » sur la fiche de la facture reçue (dessin du 24/12/2026). Faux réseau des onglets ; données inventées (dépôt public) ;
// captures jamais commitées (DOSSIER_CAPTURES).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/achatsfactures-deux-factures/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });

const bandeau = (page) => page.locator('[data-role="bandeau-meme"]');
const fait = (page) => page.locator('[data-role="bandeau-meme-fait"]');
const bouton = (page) => bandeau(page).locator('[data-action="defaire-meme"]');
const couple = (autre) => ({ manuelle_id: 'a14', autre_id: autre, confirme_le: '2026-12-24', a_defaire: true, date_facture: '2026-11-12', montant_ht: 480, montant_ttc: 576 });

async function demarrer(page, id, preparer = null, arg = null) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect.poll(() => page.evaluate(() => !!window.__faux)).toBe(true);
  if (preparer) await page.evaluate(preparer, arg);
  await page.evaluate((r) => { location.hash = `#/${r}`; }, `achatsfactures/examiner/${id}`);
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const poser = ({ lignes, defaire, refus, panne, rejet }) => {
  if (lignes) window.__faux.memeConfirmees = lignes;
  if (defaire) window.__faux.defaire = defaire;
  if (refus) window.__faux.refusDefaire = refus;
  if (panne) window.__faux.defaireEnPanne = true;
  if (rejet) window.__faux.rejets = [{ facture_id: 'h2', motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'a14', original_numero: null, rejetee_le: '2026-12-24T10:00:00Z', rejetee_par: 'test@exemple.example' }];
};
/** Capture en clair puis en sombre (le thème de l'appli est porté par `data-theme`). */
async function capturer(page, nom) {
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { if (t === 'clair') document.documentElement.setAttribute('data-theme', 'clair'); else document.documentElement.removeAttribute('data-theme'); }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('R9d-E1 aucun bandeau sans « Oui » : base sans 198 (vue absente), ligne sans a_defaire ; la fiche se lit', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await demarrer(page, 'a1');
  await expect(bandeau(page)).toHaveCount(0);
  await expect(fait(page)).toHaveCount(0);
  await page.evaluate(poser, { lignes: [{ ...couple('a14'), a_defaire: false }] });
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/h1'; });
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(bandeau(page)).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('R9d-E2 facture reçue encore « Rejetée » : bandeau jaune au-dessus, « Voir la saisie » ; un clic : bandeau vert, les deux comptent', async ({ page }) => {
  await demarrer(page, 'h2', poser, { lignes: [couple('h2')], defaire: { recue_retour: 'acceptee', saisie_compte: true }, rejet: true });
  await expect(bandeau(page)).toContainText('Cette facture ne compte pas');
  await expect(bandeau(page)).toContainText(/Le 24\/12, tu as répondu « C’est la même facture » que celle saisie à la main : 480,00\s€ HT, datée du 12\/11\./);
  await expect(bandeau(page)).toContainText('Les deux compteront.');
  await expect(bandeau(page).locator('[data-action="voir-saisie"]')).toHaveAttribute('href', /examiner\/a14$/);
  await expect(page.locator('[data-role="bandeau-rejet"]')).toBeVisible(); // « Rejetée » et « Annuler le rejet » restent
  await capturer(page, 'E2-bandeau-rejetee');
  await bouton(page).click();
  await expect(fait(page)).toContainText('C’est fait : les deux factures comptent.');
  await expect(fait(page)).toContainText('La saisie à la main redevient « sans PDF ».');
  await expect(fait(page).locator('[data-action="voir-saisie"]')).toHaveAttribute('href', /examiner\/a14$/);
  await expect(bandeau(page)).toHaveCount(0);
  await expect(page.locator('[data-role="bandeau-rejet"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__faux.defairesRecus)).toEqual([{ manuelle_id: 'a14', autre_id: 'h2' }]);
  await capturer(page, 'E2-apres-le-clic');
});

test('R9d-E3 facture reçue déjà revenue « à traiter » ; bouton grisé pendant l’appel ; la saisie qui ne compte pas encore est dite, les montants remis aussi', async ({ page }) => {
  await demarrer(page, 'a1', poser, { lignes: [couple('a1')], defaire: { recue_retour: 'inchangee', saisie_compte: false, saisie_raison: 'agence_a_choisir', saisie_message: 'Choisis d’abord l’agence du fournisseur.', champs_remis: ['montant_ttc'] } });
  await expect(page.locator('[data-role="bandeau-rejet"]')).toHaveCount(0);
  await capturer(page, 'E3-bandeau-a-traiter');
  let lacher;
  await page.exposeFunction('__attendre', () => new Promise((r) => { lacher = r; }));
  await page.evaluate(() => { window.__faux.attentes.push({ chemin: '/action/defaire_meme_facture', promesse: window.__attendre() }); });
  await bouton(page).click();
  await expect(bouton(page)).toBeDisabled();
  await expect.poll(() => !!lacher).toBe(true);
  await page.evaluate(() => { window.__faux.attentes.length = 0; });
  lacher();
  await expect(fait(page)).toContainText('C’est fait : ce sont deux factures.');
  await expect(fait(page)).toContainText('La saisie ne compte pas encore : Choisis d’abord l’agence du fournisseur.');
  await expect(fait(page)).toContainText('Les montants de ta saisie sont revenus à ce que tu avais tapé.');
  await capturer(page, 'E3-saisie-pas-encore');
});

test('R9d-E4 refus de la porte : la phrase dans le bandeau, qui reste ; porte en panne : « Réessaie »', async ({ page }) => {
  const phrase = 'Depuis ta réponse, des lignes de cette facture ont été corrigées, affectées ou négociées à la main sur la saisie. Ce bouton ne sait pas les déplacer : il ne fait rien.';
  await demarrer(page, 'a1', poser, { lignes: [couple('a1')], refus: { code: 'travail_sur_les_lignes', message: phrase } });
  await bouton(page).click();
  await expect(bandeau(page).locator('[data-erreur="meme"]')).toContainText(phrase);
  await expect(bouton(page)).toBeEnabled();
  await expect(fait(page)).toHaveCount(0);
  await capturer(page, 'E4-refus');
  await page.evaluate(() => { window.__faux.refusDefaire = null; window.__faux.defaireEnPanne = true; });
  await bouton(page).click();
  await expect(bandeau(page).locator('[data-erreur="meme"]')).toContainText(/réessaie/i);
  await expect(bouton(page)).toBeEnabled();
});
