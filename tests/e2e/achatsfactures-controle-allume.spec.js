// « Cette facture compte, mais un contrôle est allumé » (29/12/2026, dessin validé) : le bandeau de la fiche et le triangle de la liste. La règle : tests/achatsfactures-controle-allume.test.js.
// Faux réseau : _faux-reseau-factures-onglets.js. Données INVENTÉES (dépôt public). Captures écrites seulement si CAPTURES_BANDEAU est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument, attendreCalme, JEROME } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const CARTE = '[data-bloc="controles"]';
const point = (page, id) => page.locator(`${CARTE} li[data-controle="${id}"]`);
const bouton = (page, id, action = 'acquitter') => point(page, id).locator(`[data-action="${action}"]`);
const mention = (page, id) => point(page, id).locator('[data-role="acquittement-mention"]');
const synthese = (page) => page.locator(`${CARTE} [data-role="synthese"]`);
const gestes = (page) => page.evaluate(() => window.__gestesPoints);
const AUJ = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });

/** a1 : une facture de 100 € où tout est lu, sauf ce que `f` (champs) et `extr` (lecture) changent. `autres` : { id: { …champs, extr } }. */
const SAINE = { fournisseur: 'Fournisseur A', numero: 'FA-100', numero_normalise: 'FA-100', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null };
async function poser(page, { f = {}, extr = {}, autres = {}, points = [], sans142 = false, vueEnPanne = false, corrigeable = false, lignesDe = null, lignesEnPanne = false, affectation = false } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page, { toutesAValider: true, affectation });
  await page.addInitScript((o) => {
    const faux = window.__faux;
    const changer = (id, { extr = {}, ...champs }) => {
      let x = faux.factures.find((y) => y.id === id);
      if (!x) { x = structuredClone(faux.factures.find((y) => y.id === 'a1')); x.id = id; faux.factures.push(x); }
      Object.assign(x, champs);
      if (x.extraction) Object.assign(x.extraction, { numero: x.numero, date_facture: x.date_facture, montant_ht: x.montant_ht, montant_tva: x.montant_tva, montant_ttc: x.montant_ttc, ...extr, fournisseur: extr.fournisseur === undefined ? { ...x.extraction.fournisseur, nom: x.fournisseur } : extr.fournisseur });
    };
    changer('a1', { ...o.saine, ...o.f, extr: o.extr });
    for (const [id, c] of Object.entries(o.autres)) changer(id, { ...o.saine, ...c });
    faux.points = o.points; // la vue des acquittements en vigueur
    faux.lignesDe = o.lignesDe; faux.lignesEnPanne = o.lignesEnPanne;
    faux.refusPoint = false; faux.retardPoint = 0;
    window.__gestesPoints = [];
    window.__accesBase.claims = { ...window.__accesBase.claims, email: o.moi }; // « par toi »
    const base = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const absente = () => rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (o.corrigeable && u.pathname === '/rest/v1/v_factures_corrections_etat') return rep([{ facture_id: 'a1', siren_saisi_a_la_main: false, champs_corriges: null }]); // base à jour : les crayons marchent
      if (u.pathname === '/rest/v1/lignes_facture' && u.searchParams.get('facture_id')?.startsWith('in.')) { // la liste compte les lignes de plusieurs factures : une ligne chacune
        const l = u.searchParams.get('facture_id').slice(4, -1).split(',').map((id) => id.replaceAll('"', '')).flatMap((id) => (faux.lignesDe?.[id] ?? [{ position: 1, montant_ht: 100, taux_tva: 20 }]).map((x) => ({ facture_id: id, ...x })));
        if (faux.lignesEnPanne) return rep({ code: 'erreur_base', message: 'panne' }, 500);
        return rep(l, 200, { 'Content-Range': `0-${l.length - 1}/${l.length}` });
      }
      // Le faux réseau ne rend que les analyses à traiter : ici celles du statut demandé (la liste lit ensuite celles des factures qui comptent).
      if (u.pathname === '/rest/v1/factures' && u.searchParams.get('select') === 'id,extraction') {
        if (u.searchParams.get('statut') === 'eq.acceptee') { window.__lecturesComptees = (window.__lecturesComptees ?? 0) + 1; if (faux.analysesComptesEnPanne) return rep({ code: 'erreur_base', message: 'panne' }, 500); }
        if (u.searchParams.get('statut') === 'eq.a_valider' && faux.analysesEnPanne) return rep({ code: 'erreur_base', message: 'panne' }, 500);
        const l = faux.factures.filter((x) => `eq.${x.statut}` === u.searchParams.get('statut')).map((x) => ({ id: x.id, extraction: x.extraction }));
        return rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
      }
      if (u.pathname === '/rest/v1/v_ibans_reconnus') return rep([], 200, { 'Content-Range': '*/0' });
      if (u.pathname === '/rest/v1/v_factures_points_acquittes') {
        window.__lecturesPoints = (window.__lecturesPoints ?? 0) + 1;
        if (o.vueEnPanne) return rep({ code: 'erreur_base', message: 'panne' }, 500);
        if (o.sans142) return absente();
        const v = u.searchParams.get('facture_id');
        const l = v?.startsWith('eq.') ? faux.points.filter((x) => x.facture_id === v.slice(3)) : faux.points;
        return rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
      }
      if (/^\/action\/(acquitter_point_facture|annuler_acquittement_point)$/.test(u.pathname)) {
        const corps = JSON.parse(init.body);
        const nom = u.pathname.endsWith('acquitter_point_facture') ? 'acquitter_point' : 'annuler_acquittement';
        if (faux.retardPoint) await new Promise((ok) => { setTimeout(ok, faux.retardPoint); });
        if (faux.refusPoint) return rep({ code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' }, 500);
        window.__gestesPoints.push([nom, corps]);
        faux.points = faux.points.filter((x) => !(x.facture_id === corps.facture_id && x.controle === corps.controle));
        if (nom === 'acquitter_point') faux.points.push({ id: `p${window.__gestesPoints.length}`, ...corps, raison: corps.raison ?? null, autre_facture_id: corps.autre_facture_id ?? null, cree_le: new Date().toISOString(), cree_par: o.moi, par_ou: 'ecran' });
        return rep({ ok: true, deja: false });
      }
      return base(url, init);
    };
  }, { saine: SAINE, f, extr, autres, points, sans142, vueEnPanne, corrigeable, moi: JEROME, lignesDe, lignesEnPanne });
}
const BANDEAU = '[data-role="bandeau-controles"]';
const COMPTE = { statut: 'acceptee', date_decision: '2026-12-01T09:00:00Z' };
const ECART = { ...COMPTE, montant_ttc: 145 };
const ouvrir = async (page, options = {}) => {
  await poser(page, { affectation: true, ...options }); // avec la barre des étapes (« 1 · Contrôles »)
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-rond="controles"]').or(page.locator('[data-bloc="controles"]')).first()).toBeVisible();
};
const capturer = async (page, nom) => {
  if (!process.env.CAPTURES_BANDEAU) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${process.env.CAPTURES_BANDEAU}/${nom}-${theme}.png`, animations: 'disabled' });
  }
};

test('BC-1 bandeau rouge : titre, phrase, « Voir le contrôle » ouvre l’étape « Contrôles », « Rejeter la facture » ouvre la fenêtre', async ({ page }) => {
  await ouvrir(page, { f: ECART });
  const b = page.locator(BANDEAU);
  await expect(b).toHaveAttribute('data-niveau', 'rouge');
  await expect(b).toContainText('Cette facture compte, mais 1 contrôle est allumé.');
  await expect(b.locator('[data-role="point-allume"]')).toContainText('25,00');
  // La page s'ouvre sur « Contrôles » : on la ferme, puis le bandeau la rouvre.
  if (await page.locator('[data-bloc="controles"]').isVisible()) await page.locator('[data-rond="controles"]').click();
  await expect(page.locator('[data-bloc="controles"]')).toHaveCount(0);
  await capturer(page, 'BC-1-bandeau-rouge');
  await b.locator('[data-action="voir-controle"]').click();
  await expect(page.locator('[data-bloc="controles"]')).toBeVisible();
  await b.locator('[data-action="rejeter-bandeau"]').click();
  await expect(page.getByRole('dialog')).toContainText('Rejeter la facture');
});

test('BC-2 bandeau orange pour un point orange ; « Acquitter » le fait disparaître sans recharger, « Annuler » le remet', async ({ page }) => {
  await ouvrir(page, { f: COMPTE, extr: { destinataire: null } });
  await expect(page.locator(BANDEAU)).toHaveAttribute('data-niveau', 'orange');
  if (!(await page.locator('[data-bloc="controles"]').isVisible())) await page.locator(`${BANDEAU} [data-action="voir-controle"]`).click();
  await capturer(page, 'BC-2-bandeau-orange');
  await page.locator('[data-controle="destinataire"] [data-action="acquitter"]').click();
  await expect(page.locator(BANDEAU)).toHaveCount(0);
  await page.locator('[data-controle="destinataire"] [data-action="annuler-acquittement"]').click();
  await expect(page.locator(BANDEAU)).toBeVisible();
});

for (const [nom, options] of [['tout va bien', { f: COMPTE }], ['à traiter', { f: { montant_ttc: 145 } }], ['rejetée', { f: { montant_ttc: 145, statut: 'refusee', motif_refus: 'Erreur', date_decision: '2026-12-01T09:00:00Z' } }], ['pas lue', { f: { ...ECART, extraction: null } }]]) {
  test(`BC-3 aucun bandeau : ${nom}`, async ({ page }) => {
    await ouvrir(page, options);
    await expect(page.locator(BANDEAU)).toHaveCount(0);
  });
}

test('BC-4 compte lecteur : le bandeau, « Voir le contrôle », aucun bouton d’écriture', async ({ page }) => {
  await ouvrir(page, { f: ECART });
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await page.locator('[data-rond="controles"]').click(); // la fiche se redessine
  await expect(page.locator(`${BANDEAU} [data-action="voir-controle"]`)).toBeVisible();
  await expect(page.locator(`${BANDEAU} [data-action="rejeter-bandeau"]`)).toHaveCount(0);
});

const DEBOURS = { ...COMPTE, montant_ttc: 130, lignes_etat: 'somme_ecart', lignes_somme_ht: 110 };
test('BC-5 la liste : triangle sur la facture qui compte avec un écart, aucun sur une juste ni sur des débours hors total HT', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await poser(page, { f: ECART, autres: { b1: { ...COMPTE, numero: 'FA-101', numero_normalise: 'FA-101', montant_ht: 200, montant_tva: 40, montant_ttc: 240, lignes_somme_ht: 200 }, b2: { ...DEBOURS, numero: 'FA-102', numero_normalise: 'FA-102' } },
    lignesDe: { b1: [{ position: 1, montant_ht: 200, taux_tva: 20 }], b2: [{ position: 1, montant_ht: 100, taux_tva: 20, designation: 'Ciment' }, { position: 2, montant_ht: 10, taux_tva: 0, designation: 'Frais avancés' }] } });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  const pastille = (id) => page.locator(`tr[data-facture="${id}"] .pastille-controles`);
  await expect(pastille('a1')).toHaveClass(/pastille-danger-rouge/);
  await expect(pastille('b1')).not.toHaveClass(/pastille-danger/);
  await expect(pastille('b2')).not.toHaveClass(/pastille-danger/);
  await capturer(page, 'BC-5-liste');
});

test('BC-6 la liste, lignes illisibles : la liste s’affiche, aucun triangle sur les factures qui comptent', async ({ page }) => {
  await poser(page, { f: ECART, lignesEnPanne: true });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.locator('tr[data-facture="a1"] .pastille-controles')).not.toHaveClass(/pastille-danger/);
});

const revenir = async (page) => { // quitter la liste puis y revenir : elle s'affiche de mémoire et se relit en arrière-plan
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await expect(page.locator('tr[data-facture="a1"]')).toHaveCount(0);
  const avant = await page.evaluate(() => window.__lecturesPoints);
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect.poll(() => page.evaluate(() => window.__lecturesPoints)).toBeGreaterThan(avant);
  await attendreCalme(page);
};
const lecturesComptees = (page) => page.evaluate(() => window.__lecturesComptees ?? 0);

test('BC-11 la liste relue à l’identique : les factures qui comptent ne sont pas relues, le triangle reste ; des données changées : relues', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await poser(page, { f: ECART });
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  const pastille = page.locator('tr[data-facture="a1"] .pastille-controles');
  await expect(pastille).toHaveClass(/pastille-danger-rouge/);
  expect(await lecturesComptees(page)).toBe(1);
  await revenir(page);
  await expect(pastille).toHaveClass(/pastille-danger-rouge/);
  expect(await lecturesComptees(page)).toBe(1);
  await page.evaluate(() => { window.__faux.factures.find((x) => x.id === 'a1').numero = 'FA-999'; });
  await revenir(page);
  await expect.poll(() => lecturesComptees(page)).toBe(2);
});

for (const [nom, panne] of [['des factures qui comptent', 'analysesComptesEnPanne'], ['de la liste', 'analysesEnPanne']]) {
  test(`BC-12 analyses ${nom} devenues illisibles : l’ancien triangle disparaît`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await poser(page, { f: ECART });
    await connecter(page, undefined, { route: 'achatsfactures/liste' });
    const pastille = page.locator('tr[data-facture="a1"] .pastille-controles');
    await expect(pastille).toHaveClass(/pastille-danger-rouge/);
    await page.evaluate((p) => { window.__faux[p] = true; window.__faux.factures.find((x) => x.id === 'a1').numero = 'FA-999'; }, panne);
    await revenir(page);
    await expect(pastille).not.toHaveClass(/pastille-danger/);
  });
}
