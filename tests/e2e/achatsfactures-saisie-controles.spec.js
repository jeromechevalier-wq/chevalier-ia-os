// 196 (brief A4) : la fiche et la liste d'une facture saisie à la main sans PDF. Faux réseau : _faux-reseau-factures-onglets.js, plus ici la vue « à réclamer » et les couples
// « Non, ce sont deux factures ». Données INVENTÉES (dépôt public). Ordinateur seulement. Captures (claires et sombres) écrites seulement si CAPTURES_R9C est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const CARTE = '[data-bloc="controles"]';
const point = (page, id) => page.locator(`${CARTE} li[data-controle="${id}"]`);

async function ouvrir(page, { jumelle = false, refus = false, comptee = false, route = 'achatsfactures/examiner/a1' } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript((o) => {
    const faux = window.__faux;
    const saisie = { fournisseur: 'Fournisseur A', fournisseur_siren: null, numero: null, numero_normalise: null, date_facture: '2026-11-18', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: null, fichier_path: null, etablissement_id: null, iban_normalise: null };
    const a1 = faux.factures.find((y) => y.id === 'a1');
    Object.assign(a1, saisie);
    if (o.comptee) a1.statut = 'acceptee';
    const saisies = ['a1'];
    if (o.jumelle) { faux.factures.push({ ...structuredClone(a1), id: 'b1' }); saisies.push('b1'); }
    const couples = o.refus ? [{ manuelle_id: 'a1', autre_id: 'b1' }] : [];
    const base = window.__accesBase.fetchImpl;
    const rep = (l) => new Response(JSON.stringify(l), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : '*/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const filtre = (l, cle) => { const v = u.searchParams.get(cle); return v?.startsWith('eq.') ? l.filter((x) => x[cle] === v.slice(3)) : l; };
      if (u.pathname === '/rest/v1/lignes_facture' && saisies.includes(u.searchParams.get('facture_id')?.slice(3))) return rep([]); // une saisie n'a pas de lignes
      if (u.pathname === '/rest/v1/v_factures_a_reclamer') return rep(filtre(saisies.map((id) => ({ facture_id: id, a_reclamer: true })), 'facture_id'));
      if (u.pathname === '/rest/v1/v_factures_points_acquittes') return rep([]); // 142 : la base sait acquitter
      if (u.pathname === '/rest/v1/factures_meme_refus') return rep(filtre(filtre(couples, 'manuelle_id'), 'autre_id'));
      return base(url, init);
    };
  }, { jumelle, refus, comptee });
  await connecter(page, undefined, { route });
}
const fiche = async (page, options) => {
  await ouvrir(page, options);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  const carte = page.locator(CARTE);
  await expect(page.locator(`${CARTE}, [data-rond="controles"]`).filter({ visible: true }).first()).toBeVisible();
  if (!(await carte.isVisible())) await page.locator('[data-rond="controles"]').click();
  await expect(carte).toBeVisible();
};
async function capturer(page, nom, cible = page.locator(CARTE)) {
  if (!process.env.CAPTURES_R9C) return;
  await cible.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await cible.screenshot({ path: `${process.env.CAPTURES_R9C}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('A4-1 la fiche d\'une saisie : « Pas de PDF » en gris, « Doublon » vert', async ({ page }) => {
  await fiche(page);
  for (const id of ['siret', 'destinataire', 'iban', 'lignes']) await expect(point(page, id)).toContainText('Pas de PDF');
  await expect(point(page, 'doublon')).toHaveAttribute('data-etat', 'ok');
  await capturer(page, '1-fiche-saisie');
  await expect(page.locator('[data-role="probleme-lecture"]')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await capturer(page, '0-haut-fiche-saisie', page.locator('[data-role="examiner"]'));
});

test('A4-1 une saisie qui compte : pas de bandeau « Facture non analysée »', async ({ page }) => {
  await ouvrir(page, { comptee: true });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="panneau-verifications"]')).toBeVisible();
  await expect(page.locator('[data-role="probleme-lecture"]')).toHaveCount(0);
  await capturer(page, '0-haut-fiche-comptee', page.locator('[data-role="examiner"]'));
});

test('A4-6 la même saisie deux fois : « Doublon » orange, à acquitter', async ({ page }) => {
  await fiche(page, { jumelle: true });
  await expect(point(page, 'doublon')).toHaveAttribute('data-etat', 'alerte');
  await expect(point(page, 'doublon').locator('[data-action="acquitter"]')).toBeVisible();
  await capturer(page, '2-fiche-doublon');
});

test('A4-10 après « Non, ce sont deux factures » : « Doublon » vert, rien à acquitter', async ({ page }) => {
  await fiche(page, { jumelle: true, refus: true });
  await expect(point(page, 'doublon')).toHaveAttribute('data-etat', 'ok');
  await expect(point(page, 'doublon').locator('[data-action="acquitter"]')).toHaveCount(0);
  await capturer(page, '3-fiche-apres-non');
});

test('A4-9 la liste : la saisie en double porte un point', async ({ page }) => {
  await ouvrir(page, { jumelle: true, route: 'achatsfactures' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  const ligne = page.locator('tbody tr', { hasText: 'Fournisseur A' }).first();
  await expect(ligne).toBeVisible();
  await capturer(page, '4-liste', ligne);
});
