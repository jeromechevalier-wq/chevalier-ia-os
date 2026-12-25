// Bugs relevés aux essais à la souris du 25/12/2026 (bugs 1 et 3 ; les autres : ../achatsfactures-essais-souris.test.js). Faux réseau des onglets, données inventées.
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const capture = (page, nom) => (process.env.DOSSIER_CAPTURES ? page.screenshot({ path: `${process.env.DOSSIER_CAPTURES}/${nom}.png`, animations: 'disabled' }) : null);

test('bug 1 : fournisseur sans fiche, « Créer une agence » depuis la case « Agence » : l’agence est enregistrée et la facture compte, puis l’onglet devient celui de la fiche', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  // Facture saine du fournisseur inconnu : seule l’agence manque.
  const extraction = { date: '2026-11-20', iban: null, numero: 'FQ-100', echeance: null, total_ht: 137, total_ttc: 164.4, total_tva: 27.4, montant_ht: 137, montant_ttc: 164.4, montant_tva: 27.4, fournisseur: { nom: 'Ferronnerie du Verdon', siren: '500000021', siret: '50000002100005' }, destinataire: { nom: 'Entreprise Exemple', siren: '987654324' } };
  await poserFauxReseau(page, { toutesAValider: true, retouches: { a12: { extraction, fournisseur_siren: '500000021', montant_ttc: 164.4, montant_ht: 137 } } });
  await page.addInitScript(() => {
    window.__ordre = [];
    window.__accesBase.interrupteurComptage = true;
    const base = window.__accesBase.fetchImpl;
    const rep = (corps) => new Response(JSON.stringify(corps), { status: 200, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      if (u.pathname === '/rest/v1/lignes_facture') return rep([{ position: 1, designation: 'Article fictif', quantite: 1, unite: 'u', prix_unitaire_ht: 137, remise_pct: 0, montant_ht: 137, taux_tva: 20 }]);
      if (u.pathname === '/rest/v1/v_agences_posees') return rep([]); // base qui enregistre l’agence tout de suite (175)
      if (u.pathname === '/action/comptage_interrupteur') return rep({ ok: true, allume: true });
      if (u.pathname === '/action/poser_agence') {
        await new Promise((r) => { setTimeout(r, 1500); }); // l’écriture est plus lente que la relecture des fiches : c’est la course des essais
        window.__ordre.push('poser');
        Object.assign(window.__faux.factures.find((f) => f.id === corps.facture_id), { etablissement_id: corps.agence_id });
        return rep({ ok: true, agence_id: corps.agence_id });
      }
      if (u.pathname === '/action/choisir_agence_facture') {
        window.__ordre.push('choisir');
        Object.assign(window.__faux.factures.find((f) => f.id === corps.facture_id), { statut: 'acceptee', etablissement_id: corps.agence_id, date_decision: new Date().toISOString() });
        return rep({ ok: true, comptee: true, deja: false, raison: null, points: [], avertissements: [] });
      }
      return base(url, init);
    };
  });
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur-sans-fiche/Ferronnerie%20du%20Verdon/a12' });
  const caseAgence = page.locator('[data-bloc="champs"] [data-champ="agence"]');
  await caseAgence.locator('[data-role="case-agence"]').click();
  await page.locator('[data-role="creer-agence"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="nom_agence"]').fill('Agence Nord');
  await f.locator('[data-champ="ville"]').fill('Valmoran');
  await f.getByRole('button', { name: 'Créer l’agence' }).click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15000 }).toBe('#/achatsfactures/fournisseur/fo-nouveau/a12');
  expect(await page.evaluate(() => window.__ordre)).toEqual(['poser', 'choisir']);
  expect(await page.evaluate(() => window.__faux.factures.find((x) => x.id === 'a12').statut)).toBe('acceptee');
  await capture(page, 'bug1-facture-comptee');
});
