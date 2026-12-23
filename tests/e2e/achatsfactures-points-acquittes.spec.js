// Acquitter 2 (22/12/2026, dessins validés pages 01, 03, 05 à 07, 09 à 13 et 15) : « Acquitter » un point de « Nos contrôles », sur la fiche, dans la liste et dans l'Historique.
// Un test par critère du brief (le nom commence par son numéro). Ordinateur seulement. Faux réseau : _faux-reseau-factures-onglets.js, plus ici (script posé APRÈS lui) la vue des points
// acquittés (142) et les deux portes. Données INVENTÉES (dépôt public) : « Fournisseur A », factures de 100 €. La règle, elle, est testée dans tests/achatsfactures-points-acquittes.test.js.
// Captures de recette (900 px de large, sans le menu, claires ET sombres), prises dans l'étape « Contrôles » (AE-23), écrites seulement si CAPTURES_ACQ2 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { poserFauxHistoriqueAchats, acquittement, decision, quandParis } from './_historique-achats-faux.js';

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
async function poser(page, { f = {}, extr = {}, autres = {}, points = [], sans142 = false, vueEnPanne = false, corrigeable = false } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page, { toutesAValider: true });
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
        const l = u.searchParams.get('facture_id').slice(4, -1).split(',').map((id) => ({ facture_id: id.replaceAll('"', ''), position: 1 }));
        return rep(l, 200, { 'Content-Range': `0-${l.length - 1}/${l.length}` });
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
  }, { saine: SAINE, f, extr, autres, points, sans142, vueEnPanne, corrigeable, moi: JEROME });
}
const carteControles = async (page) => {
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  const carte = page.locator(CARTE);
  await expect(page.locator(`${CARTE}, [data-rond="controles"]`).filter({ visible: true }).first()).toBeVisible(); // la fiche est dessinée (la carte, ou le rond qui l'ouvre)
  if (!(await carte.isVisible())) await page.locator('[data-rond="controles"]').click();
  await expect(carte).toBeVisible();
};
async function ouvrir(page, options = {}) {
  await poser(page, options);
  await connecter(page, undefined, { route: `achatsfactures/examiner/${options.id ?? 'a1'}` });
  await carteControles(page);
  await page.evaluate(() => { window.__memePage = document.querySelector('[data-role="examiner"]'); window.__defilement = document.querySelector('[data-role="examiner"]')?.scrollTop; });
}
/** La page n'a été ni rechargée ni reconstruite. */
const memePage = (page) => page.evaluate(() => window.__memePage?.isConnected === true);

async function capturer(page, nom, cible = page.locator(CARTE), hauteur = 620, aDroite = false) {
  if (!process.env.CAPTURES_ACQ2) return;
  const c = cible.filter({ visible: true }).first();
  await c.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
  await page.mouse.move(0, 0);
  const b = await c.boundingBox();
  const menu = await page.locator('.menu').first().boundingBox({ timeout: 1000 }).catch(() => null);
  const x = aDroite ? 1440 - 900 : Math.max(menu ? menu.x + menu.width : 0, Math.min(b.x - 20, 1440 - 900));
  const avant = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${process.env.CAPTURES_ACQ2}/${nom}-${theme}.png`, clip: { x, y: Math.max(0, Math.min(b.y - 20, 900 - hauteur)), width: 900, height: hauteur }, animations: 'disabled' });
  }
  await page.evaluate((t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, avant);
}
const ROUGE = { f: { montant_ttc: 130 } };
const ORANGE = { extr: { destinataire: null } };
/** Un acquittement du point « Totaux » de ROUGE, comme la vue le rend ; `sur` : ce qui change. */
const POINT_TOTAUX = (sur = {}) => ({ id: 'p0', facture_id: 'a1', controle: 'totaux', etat_constate: 'anomalie', constat: 'à remplir', autre_facture_id: null, raison: null, cree_le: '2026-12-20T09:00:00Z', cree_par: 'compta@exemple.example', par_ou: 'ecran', ...sur });

test('AE-1 un bouton sur chaque point orange ou rouge, aucun ailleurs ; facture rejetée : aucun', async ({ page }) => {
  await ouvrir(page, { f: { montant_ttc: 130, date_facture: null, lignes_etat: 'somme_ecart', lignes_somme_ht: 98 }, ...ORANGE });
  const etats = await page.locator(`${CARTE} li[data-controle]`).evaluateAll((l) => l.map((e) => [e.dataset.controle, e.dataset.etat, !!e.querySelector('[data-action="acquitter"]')]));
  for (const [id, etat, a] of etats) expect(a, `${id} ${etat}`).toBe(etat === 'alerte' || etat === 'anomalie');
  expect(etats.filter((e) => e[2]).map((e) => e[0]).sort()).toEqual(['destinataire', 'lignes', 'numero_date', 'totaux']);
  await expect(bouton(page, 'totaux')).toHaveText('Acquitter');
  await capturer(page, 'AE-1-boutons');
});

test('AE-1 facture rejetée : ni bouton ni lien', async ({ page }) => {
  await ouvrir(page, { f: { montant_ttc: 130, statut: 'refusee', motif_refus: 'Erreur', date_decision: '2026-12-01T09:00:00Z' } });
  await expect(page.locator(`${CARTE} [data-action="acquitter"], ${CARTE} [data-action="annuler-acquittement"]`)).toHaveCount(0);
});

test('AE-2 un clic sur un point orange : la ligne passe au vert « acquittée », sans recharger ; la synthèse perd un point et gagne « 1 point acquitté »', async ({ page }) => {
  await ouvrir(page, ORANGE);
  await expect(synthese(page)).toContainText('1 point à vérifier');
  await expect(point(page, 'destinataire')).toHaveAttribute('data-etat', 'alerte');
  await capturer(page, 'AE-2a-orange');
  await bouton(page, 'destinataire').click();
  await expect(point(page, 'destinataire')).toHaveAttribute('data-etat', 'ok');
  await expect(point(page, 'destinataire')).toContainText('acquittée');
  await expect(synthese(page)).toContainText('1 point acquitté');
  await expect(synthese(page)).not.toContainText('à vérifier');
  expect(await memePage(page)).toBe(true);
  expect((await gestes(page)).length).toBe(1);
  await capturer(page, 'AE-2b-acquittee');
});

test('AE-3 un clic sur un point rouge : le même résultat, aucune fenêtre ; « (dont 1 anomalie) » disparaît', async ({ page }) => {
  await ouvrir(page, ROUGE);
  await expect(synthese(page)).toContainText('anomalie');
  await bouton(page, 'totaux').dblclick(); // un double clic n'écrit qu'une fois
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'ok');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(synthese(page)).not.toContainText('anomalie');
  const g = await gestes(page);
  expect(g.length).toBe(1);
  expect(g[0][0]).toBe('acquitter_point');
  expect(g[0][1]).toMatchObject({ facture_id: 'a1', controle: 'totaux', etat_constate: 'anomalie', raison: null });
  expect(Object.keys(g[0][1]).sort()).toEqual(['autre_facture_id', 'constat', 'controle', 'etat_constate', 'facture_id', 'raison']);
  await capturer(page, 'AE-3-rouge-acquitte');
});

test('AE-4 la mention : la date et la personne (« par toi », le compte, l’assistant) ; inconnues : « – ⓘ » et leur bulle', async ({ page }) => {
  await ouvrir(page, ROUGE);
  await bouton(page, 'totaux').click();
  await expect(mention(page, 'totaux')).toHaveText(`Acquittée le ${AUJ} par toi`);
  const relire = async (sur) => { await page.evaluate((s) => { Object.assign(window.__faux.points[0], s); location.hash = '#/achatsfactures/examiner/a14'; }, sur); await expect(page.locator('[data-role="examiner"]')).toContainText('FA-2026-0300'); await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; }); await expect(page.locator('[data-bloc="champs"]:visible')).toContainText('FA-100'); await carteControles(page); };
  await relire({ cree_par: 'compta@exemple.example', cree_le: '2026-12-20T09:00:00Z' });
  await expect(mention(page, 'totaux')).toHaveText('Acquittée le 20/12/2026 par compta@exemple.example');
  await relire({ par_ou: 'assistant' });
  await expect(mention(page, 'totaux')).toHaveText('Acquittée le 20/12/2026 par l’assistant de compta@exemple.example');
  await relire({ cree_par: null, cree_le: null, par_ou: 'ecran' });
  await expect(mention(page, 'totaux').locator('[data-role="donnee-manquante"]')).toHaveCount(2);
  await expect(mention(page, 'totaux')).toContainText('La personne qui a acquitté ce point n’est pas connue.');
  await capturer(page, 'AE-4-donnee-manquante');
});

test('AE-5 la raison : le champ s’ouvre après le clic et par le lien ; 100 signes au plus ; vide : rien d’écrit ; enregistrée : entre guillemets, le lien disparaît, les deux gestes gardés', async ({ page }) => {
  await ouvrir(page, ROUGE);
  await bouton(page, 'totaux').click();
  const champ = page.locator('[data-champ="raison-acquittement"]');
  await expect(champ).toBeFocused();
  await expect(champ).toHaveAttribute('placeholder', 'Raison (facultative)');
  await capturer(page, 'AE-5a-champ-raison');
  await champ.press('Enter'); // vide : rien de plus
  await expect(champ).toHaveCount(0);
  expect((await gestes(page)).length).toBe(1);
  await bouton(page, 'totaux', 'ajouter-raison').click();
  await expect(champ).toBeFocused();
  await champ.fill('');
  await champ.pressSequentially('é'.repeat(101));
  expect((await champ.inputValue()).length).toBe(100);
  await expect(point(page, 'totaux').locator('[data-role="raison-compteur"]')).toHaveText('100 / 100');
  await champ.fill('<b>Remise</b> vue avec le fournisseur');
  await bouton(page, 'totaux', 'enregistrer-raison').click();
  await expect(point(page, 'totaux').locator('[data-role="acquittement-raison"]')).toHaveText(' · « <b>Remise</b> vue avec le fournisseur »'); // en texte, jamais en HTML
  await expect(champ).toHaveCount(0);
  await expect(bouton(page, 'totaux', 'ajouter-raison')).toHaveCount(0);
  const g = await gestes(page);
  expect(g.map((x) => [x[0], x[1].raison])).toEqual([['acquitter_point', null], ['acquitter_point', '<b>Remise</b> vue avec le fournisseur']]);
  await capturer(page, 'AE-5b-raison');
});

test('AE-6 la vignette de 8 secondes : « Annuler » rallume le point et écrit une annulation ; elle disparaît ; le lien « Annuler l’acquittement » fait de même', async ({ page }) => {
  await ouvrir(page, ROUGE);
  await bouton(page, 'totaux').click();
  const vignette = page.locator('.toast:not(.sortie)').filter({ hasText: 'Point acquitté.' }); // sans celle qui s'efface déjà
  await expect(vignette).toBeVisible();
  await capturer(page, 'AE-6a-vignette', page.locator(CARTE), 880);
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(bouton(page, 'totaux')).toBeVisible();
  await expect(page.locator('[data-champ="raison-acquittement"]')).toHaveCount(0);
  expect((await gestes(page)).at(-1)).toEqual(['annuler_acquittement', { facture_id: 'a1', controle: 'totaux' }]);
  await bouton(page, 'totaux').click();
  await expect(vignette).toBeVisible();
  await expect(vignette).toHaveCount(0, { timeout: 12_000 });
  await capturer(page, 'AE-6b-lien-annuler');
  await bouton(page, 'totaux', 'annuler-acquittement').click();
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  expect((await gestes(page)).map((g) => g[0])).toEqual(['acquitter_point', 'annuler_acquittement', 'acquitter_point', 'annuler_acquittement']);
  expect(await memePage(page)).toBe(true);
});

test('AE-7 constat changé : le point se rallume, « Déjà acquittée le …, mais la valeur a changé » et « Acquitter » ; sur une facture qui compte, le bandeau « après coup »', async ({ page }) => {
  await ouvrir(page, { f: { montant_ttc: 130, statut: 'acceptee', date_decision: '2026-12-10T09:00:00Z' }, points: [POINT_TOTAUX({ constat: 'Un autre écart' })] });
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(point(page, 'totaux').locator('[data-role="deja-acquittee"]')).toHaveText('Déjà acquittée le 20/12/2026, mais la valeur a changé');
  await expect(bouton(page, 'totaux')).toBeVisible();
  await expect(page.locator('[data-role="point-apres-coup"]')).toHaveText('Un point est apparu après coup. La facture reste rangée et continue de compter. Corrige-la ou acquitte ce point.');
  await capturer(page, 'AE-7-rallume');
  await bouton(page, 'totaux').click();
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'ok');
  await expect(page.locator('[data-role="point-apres-coup"]')).toHaveCount(0);
});

test('AE-7 ancienne facture acceptée malgré une alerte, jamais acquittée : pas de bandeau', async ({ page }) => {
  await ouvrir(page, { f: { montant_ttc: 130, statut: 'acceptee', date_decision: '2026-12-10T09:00:00Z', acceptee_malgre_alerte: true } });
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(page.locator('[data-role="point-apres-coup"]')).toHaveCount(0);
});

test('AE-10 compte en lecture seule : ni bouton, ni lien, ni champ ; la mention reste lisible', async ({ page }) => {
  await ouvrir(page, { ...ROUGE, extr: { destinataire: null } });
  await bouton(page, 'totaux').click();
  await expect(mention(page, 'totaux')).toBeVisible();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await bouton(page, 'destinataire').click(); // un redessin prend le rôle en compte
  await expect(page.locator(`${CARTE} [data-action="acquitter"], ${CARTE} [data-action="annuler-acquittement"], ${CARTE} [data-action="ajouter-raison"], ${CARTE} [data-champ="raison-acquittement"]`)).toHaveCount(0);
  await expect(mention(page, 'totaux')).toContainText('Acquittée le');
  await capturer(page, 'AE-10-lecteur');
});

test('AE-15 « C’est bien une facture » : les contrôles normaux et la ligne verte « Document · acquittée » ; annuler remet la ligne unique', async ({ page }) => {
  await ouvrir(page, { id: 'a2', autres: { a2: { fournisseur: null, fournisseur_siren: null, numero: null, numero_normalise: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, lignes_etat: null, lignes_somme_ht: null,
    extr: { fournisseur: null, destinataire: null } } } });
  await expect(page.locator(`${CARTE} li[data-controle]`)).toHaveCount(1);
  await expect(bouton(page, 'document')).toHaveText('C’est bien une facture');
  await capturer(page, 'AE-15a-document');
  await bouton(page, 'document').click();
  await expect(point(page, 'document')).toHaveAttribute('data-etat', 'ok');
  await expect(mention(page, 'document')).toHaveText(`Déclaré « c’est bien une facture » le ${AUJ} par toi`);
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'alerte');
  await capturer(page, 'AE-15b-facture', page.locator(CARTE), 880);
  await page.locator('.toast').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator(`${CARTE} li[data-controle]`)).toHaveCount(1);
});

test('AE-16 IBAN différent : « Acquitter » à côté de « Je reconnais ce nouvel IBAN » ; un clic éteint le point de cette facture, aucun IBAN reconnu', async ({ page }) => {
  const D = 'FR7630006000011234567890189'; const E = 'FR1420041010050500013M02606';
  await ouvrir(page, { f: { iban_normalise: E }, extr: { iban: E }, autres: { g1: { numero: 'FA-1', numero_normalise: 'FA-1', montant_ttc: 121, statut: 'acceptee', iban_normalise: D, extr: { iban: D } }, g2: { numero: 'FA-2', numero_normalise: 'FA-2', montant_ttc: 122, statut: 'acceptee', iban_normalise: D, extr: { iban: D } } } });
  await expect(point(page, 'iban')).toHaveAttribute('data-etat', 'alerte');
  await expect(bouton(page, 'iban')).toBeVisible();
  await expect(point(page, 'iban').locator('[data-action="reconnaitre-iban"]')).toBeVisible();
  await capturer(page, 'AE-16a-iban');
  await bouton(page, 'iban').click();
  await expect(point(page, 'iban')).toHaveAttribute('data-etat', 'ok');
  expect((await gestes(page)).map((g) => g[1].controle)).toEqual(['iban']);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/reconnaitre_iban').length)).toBe(0);
  await capturer(page, 'AE-16b-iban-acquitte');
});

test('AE-17 vue absente (sans 142) ou en panne : aucun bouton, aucun message, les contrôles comme avant', async ({ page }) => {
  await ouvrir(page, { ...ROUGE, sans142: true });
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(page.locator(`${CARTE} [data-action="acquitter"]`)).toHaveCount(0);
  await expect(page.locator(`${CARTE} [role="alert"]`)).toHaveCount(0);
  await capturer(page, 'AE-17-sans-142');
});

test('AE-17 vue en panne : la même chose', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue des points acquittés échoue exprès (erreur 500)' });
  await ouvrir(page, { ...ROUGE, vueEnPanne: true });
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(page.locator(`${CARTE} [data-action="acquitter"], ${CARTE} [role="alert"]`)).toHaveCount(0);
});

test('AE-18 erreur d’écriture : la phrase sous le bouton, le point reste allumé ; un second essai marche', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la porte refuse exprès le geste (erreur 500)' });
  await ouvrir(page, ROUGE);
  await page.evaluate(() => { window.__faux.refusPoint = true; });
  await bouton(page, 'totaux').click();
  await expect(point(page, 'totaux').locator('[data-role="acquittement-erreur"]')).toHaveText('Impossible d’enregistrer. Réessaie.');
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'anomalie');
  await expect(page.locator('.toast').filter({ hasText: 'Point acquitté.' })).toHaveCount(0);
  await capturer(page, 'AE-18-erreur');
  await page.evaluate(() => { window.__faux.refusPoint = false; });
  await bouton(page, 'totaux').click();
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'ok');
  await expect(page.locator('[data-role="acquittement-erreur"]')).toHaveCount(0);
});

test('AE-20 doublon de même numéro : « Corriger le numéro » (le crayon) et « Rejeter la facture » (motif « Doublon », l’autre facture), pas d’« Acquitter », la bulle dit pourquoi', async ({ page }) => {
  await ouvrir(page, { corrigeable: true, autres: { g1: { statut: 'acceptee' } }, points: [POINT_TOTAUX({ controle: 'doublon', constat: 'N° FA-100 déjà porté par une facture qui compte', autre_facture_id: 'g1' })] });
  const p = point(page, 'doublon');
  await expect(p).toHaveAttribute('data-etat', 'anomalie');
  await expect(bouton(page, 'doublon')).toHaveCount(0);
  await expect(p.locator('[data-role="gestes-du-point"] button')).toHaveText([/^\s*Corriger le numéro$/, /^\s*Rejeter la facture$/]);
  await expect(p.locator('[data-role="autre-facture"]')).toHaveAttribute('href', /examiner\/g1$/);
  await expect(p).toContainText('Pas de bouton « Acquitter » ici : deux factures du même fournisseur avec le même numéro ne peuvent pas compter toutes les deux');
  await capturer(page, 'AE-20-meme-numero', page.locator(CARTE), 760);
  await bouton(page, 'doublon', 'rejeter-depuis-le-point').click();
  const d = page.getByRole('dialog');
  await expect(d).toBeVisible();
  await expect(d.locator('input[data-motif="doublon"]')).toBeChecked();
  await capturer(page, 'AE-20b-rejet-doublon', d, 760);
  await d.locator('.bouton-danger').click();
  await expect.poll(() => page.evaluate(() => window.__appels.find((a) => a.chemin === '/action/rejeter_facture')?.corps)).toMatchObject({ facture_id: 'a1', motif_type: 'doublon', original_id: 'g1' });
});

test('AE-20 « Corriger le numéro » ouvre le crayon du numéro', async ({ page }) => {
  await ouvrir(page, { corrigeable: true, autres: { g1: { statut: 'acceptee' } } });
  await bouton(page, 'doublon', 'corriger-numero-du-point').click();
  await expect(page.locator('[data-bloc="champs"] input:focus')).toHaveValue('FA-100');
});

test('AE-21 autre doublon (même contenu) : « Acquitter » et « Rejeter la facture » ; acquitté, la ligne est verte et rien d’autre n’est allumé', async ({ page }) => {
  await ouvrir(page, { f: { numero: null, numero_normalise: null }, extr: { numero: null }, autres: { g1: { numero: 'FA-1', numero_normalise: 'FA-1', statut: 'acceptee' } } });
  const p = point(page, 'doublon');
  await expect(p).toHaveAttribute('data-etat', 'alerte');
  await expect(p.locator('[data-role="gestes-du-point"] button')).toHaveText([/^\s*Acquitter$/, /^\s*Rejeter la facture$/]);
  await capturer(page, 'AE-21a-autre-doublon', page.locator(CARTE), 760);
  await bouton(page, 'doublon').click();
  await expect(p).toHaveAttribute('data-etat', 'ok');
  expect((await gestes(page))[0][1]).toMatchObject({ controle: 'doublon', autre_facture_id: 'g1' });
  await capturer(page, 'AE-21b-acquitte', page.locator(CARTE), 760);
});

test('A2-7 facture sans SIREN, même numéro et même total (FOU1) : deux points, « Acquitter » et « Rejeter la facture » sur le doublon ; les deux acquittés, plus rien à vérifier', async ({ page }) => {
  await ouvrir(page, { f: { fournisseur: 'Fournisseur B', fournisseur_siren: null }, extr: { fournisseur: { nom: 'Fournisseur B', siret: null, siren: null, adresse: null } }, autres: { g1: {} } });
  await expect(point(page, 'doublon').locator('[data-role="gestes-du-point"] button')).toHaveText([/^\s*Acquitter$/, /^\s*Rejeter la facture$/]);
  await capturer(page, 'A2-7-fou1');
  await bouton(page, 'doublon').click();
  await expect(point(page, 'doublon')).toHaveAttribute('data-etat', 'ok');
  await bouton(page, 'siret').click();
  await expect(point(page, 'siret')).toHaveAttribute('data-etat', 'ok');
  await expect(synthese(page)).toContainText('2 points acquittés');
});

test('A2-1 rappel obligatoire : la bulle ⓘ du titre « Destinataire » explique « Acquitter » et « Accepter »', async ({ page }) => {
  await ouvrir(page, { extr: { destinataire: { nom: 'ENTREPRISE AUTRE NOM', siret: null, siren: null, adresse: null } } });
  const info = point(page, 'destinataire').locator('b + [data-role="info"]');
  await expect(info).toHaveAttribute('aria-label', /Acquitter : c’est bon pour cette facture seulement\. Accepter : c’est bon pour cette facture et pour toutes les suivantes\./);
  await info.click();
  await capturer(page, 'A2-1-bulle-destinataire');
});

test('AE-19 un doublon acquitté reste proposé comme motif de rejet', async ({ page }) => {
  await ouvrir(page, { f: { numero: null, numero_normalise: null }, extr: { numero: null }, autres: { g1: { numero: 'FA-1', numero_normalise: 'FA-1', statut: 'acceptee' } } });
  await bouton(page, 'doublon').click();
  await expect(point(page, 'doublon')).toHaveAttribute('data-etat', 'ok');
  await page.locator('[data-action="rejeter"]:visible').first().click();
  const d = page.getByRole('dialog');
  await d.locator('input[data-motif="doublon"]').check();
  await d.locator('.bouton-danger').click();
  await expect.poll(() => page.evaluate(() => window.__appels.find((a) => a.chemin === '/action/rejeter_facture')?.corps)).toMatchObject({ motif_type: 'doublon', original_id: 'g1' }); // l'autre facture reste connue
});

// ————— La liste —————
async function ouvrirListe(page, options) {
  await poser(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('tr[data-facture="a1"]')).toBeVisible();
}
const pastilleDe = (page, id) => page.locator(`tr[data-facture="${id}"] .pastille-controles`);
test('AE-12 et AE-13 la liste : tout acquitté = pastille verte « 1 point acquitté » ; le filtre « Avec un point acquitté » la montre et tient dans l’adresse', async ({ page }) => {
  await ouvrirListe(page, { ...ROUGE, autres: { g1: { numero: 'FA-2', numero_normalise: 'FA-2', montant_ttc: 131, date_facture: '2026-11-02' } } });
  await expect(pastilleDe(page, 'a1')).toHaveAttribute('data-niveau', 'danger');
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; });
  await carteControles(page);
  await bouton(page, 'totaux').click();
  await expect(point(page, 'totaux')).toHaveAttribute('data-etat', 'ok');
  await page.evaluate(() => { location.hash = '#/achatsfactures/dev'; });
  await page.getByRole('button', { name: 'Colonnes' }).click();
  await page.getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture="a1"] [data-role="points-acquittes"]')).toContainText('1 point acquitté');
  await expect(pastilleDe(page, 'a1')).toHaveAttribute('data-niveau', 'ok');
  await expect(pastilleDe(page, 'a1')).toHaveAttribute('title', /1 point acquitté/);
  await capturer(page, 'AE-12-liste-verte', page.locator('table').first(), 500, true);
  await page.locator('[data-action="filtres"], button:has-text("Filtres")').first().click();
  const groupe = page.getByRole('dialog').locator('[data-groupe="controles"]');
  await expect(groupe.getByRole('radio')).toHaveCount(4);
  await groupe.getByRole('radio', { name: 'Avec un point acquitté' }).check();
  await groupe.scrollIntoViewIfNeeded();
  await capturer(page, 'AE-13a-filtre', groupe, 300);
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(1);
  await expect(page.locator('tr[data-facture="a1"]')).toBeVisible();
  await expect(page.locator('main')).toContainText('Contrôles = avec un point acquitté');
  expect(await page.evaluate(() => location.hash)).toContain('controles=acquitte');
  await capturer(page, 'AE-13b-filtree', page.locator('table').first(), 500, true);
});

// ————— L'Historique —————
async function historique(page, journal) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures'] } });
  await poserFauxHistoriqueAchats(page, { journal });
  await connecter(page, JEROME, { route: 'achatsfactures/historique' });
  await expect(page.locator('table.tableau-historique')).toBeVisible();
}
test('AH-1 AH-2 AH-4 AH-6 l’Historique : chaque geste avec qui, par où, quel point, quel constat, quelle raison ; l’annulation ; aucun bouton ; personne inconnue « – ⓘ »', async ({ page }) => {
  await historique(page, [acquittement({ quand: quandParis(0, '00:01'), raison: 'Remise en pied de page' }), acquittement({ quand: quandParis(0, '00:02'), par_ou: 'assistant', etat_constate: 'anomalie', controle: 'totaux', constat: 'HT + TVA ≠ TTC (écart 10,00 €)' }),
    acquittement({ quand: quandParis(0, '00:03'), geste: 'annuler' }), acquittement({ quand: quandParis(0, '00:04'), controle: 'document', etat_constate: 'indisponible', constat: 'x', qui: null }), decision({ quand: quandParis(0, '00:05'), decision: 'accepter' })]);
  const phrases = await page.locator('tr.historique-ligne [data-role="phrase"]').allInnerTexts();
  expect(phrases.map((t) => t.trim())).toEqual(['Agence choisie', 'Document : déclaré « c’est bien une facture »', 'Acquittement annulé · Lignes de la facture · À vérifier : « L’addition des lignes ne donne pas le total hors taxe (2,00 € de différence) »',
    'Point acquitté · Total de la facture · Anomalie : « HT + TVA ne donnent pas TTC (10,00 € de différence) »', 'Point acquitté · Lignes de la facture · À vérifier : « L’addition des lignes ne donne pas le total hors taxe (2,00 € de différence) » · raison : « Remise en pied de page »']);
  const lignes = page.locator('tr.historique-ligne').filter({ hasText: /acquitt|Document/i });
  await expect(lignes).toHaveCount(4);
  await expect(lignes.getByRole('button', { name: /Défaire|Annuler/ })).toHaveCount(0);
  await expect(lignes.first().locator('[data-role="personne"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await capturer(page, 'AH-1-historique', page.locator('table.tableau-historique'), 560);
});

test('MC-1 mots validés (23/12/2026) : les montants du bas sont cohérents, les lignes lues non : deux phrases sans contradiction ; aucun « ≠ » ni « écart » dans « Nos contrôles »', async ({ page }) => {
  await ouvrir(page, { f: { montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'somme_ecart', lignes_somme_ht: 90 }, extr: { montant_ht: 100, montant_tva: 20, montant_ttc: 120 } });
  await expect(point(page, 'totaux')).toContainText(/Les montants écrits en bas de la facture sont cohérents · Tout va bien.*Total hors taxe 100,00\s€ \+ TVA 20,00\s€ = total à payer 120,00\s€\./);
  await expect(point(page, 'lignes')).toContainText(/L’IA n’a sans doute pas lu toute la facture · À vérifier.*on trouve 90,00\s€\..*est 100,00\s€\. Il y a 10,00\s€ de différence/);
  await expect(page.locator(CARTE)).not.toContainText(/≠|écart/);
  await capturer(page, 'MC-1-lignes-en-ecart', undefined, 860);
});

test('MC-2 tout est juste', async ({ page }) => {
  await ouvrir(page, { f: { montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100 }, extr: { montant_ht: 100, montant_tva: 20, montant_ttc: 120 } });
  await expect(point(page, 'lignes')).toContainText(/L’IA a lu toute la facture · Tout va bien.*donne bien le total hors taxe écrit en bas : 100,00\s€\./);
  await capturer(page, 'MC-2-juste', undefined, 860);
});

test('MC-2b trop de lignes et total à payer faux ; le point s’acquitte comme avant', async ({ page }) => {
  await ouvrir(page, { f: { montant_ht: 100, montant_tva: 20, montant_ttc: 130, lignes_etat: 'somme_ecart', lignes_somme_ht: 115 }, extr: { montant_ht: 100, montant_tva: 20, montant_ttc: 130 } });
  await expect(point(page, 'lignes')).toContainText(/L’IA a sans doute mal lu la facture.*15,00\s€ de différence/);
  await expect(point(page, 'totaux')).toContainText(/ne sont pas cohérents · Anomalie/);
  await capturer(page, 'MC-2b-trop', undefined, 860);
  await bouton(page, 'lignes').click();
  await expect(point(page, 'lignes')).toHaveAttribute('data-etat', 'ok');
  await expect(point(page, 'lignes')).toContainText('acquittée');
});
