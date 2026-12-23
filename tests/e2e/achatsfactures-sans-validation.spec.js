// « Plus de validation », PR B2 (23/12/2026 ; dessins pages 02, 04 et 07) : la fiche d'une facture quand l'interrupteur de l'espace est ALLUMÉ, et la preuve qu'éteint rien ne change.
// Un test par critère (FS-20…). Ordinateur seulement. Données INVENTÉES (dépôt public) : « Fournisseur A », « Agence Nord ». La fausse porte (interrupteur, choisir_agence_facture,
// points acquittés) est posée par-dessus _faux-affectation.js ; elle refuse tant que `window.__faux.reste` n'est pas vide, comme la vraie (tests/achats-compter-facture.test.js).
// Captures de recette (claires et sombres) seulement si CAPTURES_B2 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument, JEROME, URL_APP } from './outils.js';
import { rejeter } from './_rejet.js';
import { FICHE, factures, poserFauxReseau, ronds, AGENCE } from './_faux-affectation.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const SIRET = '50000000500008';
const DEUX_AGENCES = [AGENCE(SIRET), { ...AGENCE(SIRET), id: 'ag2', nom_agence: 'Agence Sud' }];
const totalFaux = () => factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, montant_ttc: Number(f.extraction.montant_ttc) + 10 } } : f));
const PHRASE_FERMEE = 'D’abord les contrôles : 1 point à vérifier dans l’étape « Contrôles ».';
const memeTexte = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, '[’\']'));

/** `interrupteur` : true, false, 'absent' (porte plus ancienne) ou 'panne'. `reste` : ce que la base trouve encore à vérifier, hors agence (vidé par un acquittement). */
async function ouvrir(page, id, { interrupteur = true, reste = [], nomDifferent = false, dejaConnecte = false, etapesAbsentes = false, ...options } = {}) {
  await page.setViewportSize({ width: 1240, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE);
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page, options);
  await page.addInitScript((o) => {
    const faux = window.__faux;
    Object.assign(faux, { interrupteur: o.interrupteur, reste: o.reste, points: [], comptees: {} });
    window.__or = [];
    window.addEventListener('bonne-nouvelle', (e) => window.__or.push(e.detail?.source));
    window.__accesBase.interrupteurComptage = true; // ce faux réseau connaît l'action de lecture `comptage_interrupteur` (js/os/acces-base.js)
    const base = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, (corps.length ?? 1) - 1)}/${corps.length ?? 1}` } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      const noter = () => window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      if (u.pathname === '/action/comptage_interrupteur') {
        noter();
        if (faux.interrupteur === 'absent') return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        if (faux.interrupteur === 'panne') return rep({ code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' }, 503);
        return rep({ ok: true, allume: faux.interrupteur });
      }
      if (o.etapesAbsentes && u.pathname.startsWith('/rest/v1/v_affectation_')) return rep({ code: 'PGRST205', message: 'absente' }, 404);
      if (u.pathname === '/rest/v1/v_factures_points_acquittes') return rep(faux.points);
      if (u.pathname === '/rest/v1/v_factures_comptage') {
        const id = u.searchParams.get('facture_id')?.slice(3);
        const f = faux.factures.find((x) => x.id === id);
        return rep(faux.comptees[id] ? [faux.comptees[id]] : f && f.statut !== 'refusee' ? [{ facture_id: id, comptee: f.statut === 'acceptee', comptee_le: f.statut === 'acceptee' ? f.date_decision : null, comptee_par: null }] : []);
      }
      if (u.pathname === '/action/rejeter_facture' || u.pathname === '/action/annuler_rejet_facture') { // la porte du rejet (113) en petit : l'état d'avant revient à l'annulation
        noter();
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (u.pathname === '/action/rejeter_facture') Object.assign(f, { avant_rejet: f.statut, statut: 'refusee', motif_refus: corps.phrase, date_decision: new Date().toISOString(), decide_par: o.moi });
        else Object.assign(f, { statut: f.avant_rejet, motif_refus: null, date_decision: null, decide_par: null });
        return rep({ ok: true, statut: f.statut });
      }
      if (u.pathname === '/action/acquitter_point_facture') {
        noter();
        faux.points.push({ id: 'p1', ...corps, raison: corps.raison ?? null, autre_facture_id: null, cree_le: new Date().toISOString(), cree_par: o.moi, cree_par_id: null });
        faux.reste = [];
        return rep({ ok: true, deja: false });
      }
      if (u.pathname === '/action/choisir_agence_facture') {
        noter();
        if (faux.interrupteur !== true) return rep({ ok: true, comptee: false, raison: 'pas_allume', message: 'Pas allumé.', points: [], avertissements: [] });
        if (faux.reste.length) return rep({ ok: true, comptee: false, raison: 'controles', message: 'D’abord les contrôles : 1 point à vérifier dans l’étape « Contrôles ».', points: faux.reste, avertissements: [] });
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        Object.assign(f, { statut: 'acceptee', etablissement_id: corps.agence_id, date_decision: new Date().toISOString(), decide_par: o.moi });
        faux.comptees[f.id] = { facture_id: f.id, comptee: true, comptee_le: new Date().toISOString(), comptee_par: o.moi };
        return rep({ ok: true, comptee: true, deja: false, raison: null, points: [], avertissements: o.nomDifferent ? [{ code: 'nom_fournisseur', message: 'Nom différent.' }] : [] });
      }
      return base(url, init);
    };
  }, { interrupteur, reste, moi: JEROME, nomDifferent, etapesAbsentes });
  if (dejaConnecte) await page.goto(`${URL_APP}#/achatsfactures/examiner/${id}`); // un 2e onglet du même navigateur : la personne est déjà connectée
  else await connecter(page, undefined, { route: `achatsfactures/examiner/${id}` });
  await expect(page.locator('[data-role="examiner"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const RESTE = [{ controle: 'totaux', phrase: 'Total' }];
const bouton = (page, quoi) => ronds(page).locator(`[data-rond="${quoi}"]`);
const nombre = (page) => bouton(page, 'controles').locator('[data-role="nombre-controles"]');
const caseAgence = (page) => page.locator('[data-bloc="champs"] [data-champ="agence"]');
/** La phrase du comptage est dans la carte « Nos contrôles » (page 02) : on l'ouvre si elle est rangée. */
const ouvrirCarte = async (page) => { if (await page.locator('[data-bloc="controles"]').count() === 0) await bouton(page, 'controles').click(); };
const phrase = (page) => page.locator('[data-role="phrase-comptage"]');
const choix = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/choisir_agence_facture').map((a) => a.corps));
const or = (page) => page.evaluate(() => window.__or.filter((t) => t === 'facture-validee').length);
// 23/12/2026 (liste de choix unique, dessin validé) : la coche verte « Valider » et « à valider » sont les mots de la case « Agence » : elle est mise à part.
const texteFiche = (page) => page.locator('[data-role="examiner"]').evaluate((vrai) => { const el = vrai.cloneNode(true); el.querySelector('[data-champ="agence"]')?.remove(); return [el.textContent, ...[...el.querySelectorAll('[aria-label], [title]')].map((x) => `${x.getAttribute('aria-label') ?? ''} ${x.getAttribute('title') ?? ''}`)].join(' '); });
const MOTS_INTERDITS = /Ta décision|\bAccepter|Traitée|Rouvrir|\bvalider\b|À valider|malgré les alertes/i;
async function capturer(page, nom) {
  const dossier = process.env.CAPTURES_B2;
  if (!dossier) return;
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
    await page.waitForTimeout(500); // les couleurs changent en douceur
    await page.screenshot({ path: `${dossier}/${nom}-${theme}.png` });
  }
}
async function choisirAgence(page, nom) {
  await caseAgence(page).locator('[data-role="case-agence"]').click();
  await page.getByRole('option', { name: nom }).first().click();
}
async function acquitterTotal(page) {
  const li = page.locator('[data-bloc="controles"] li[data-controle="totaux"]');
  await li.locator('[data-action="acquitter"]').click();
}

test('FS-20 FS-21 allumé, un point à vérifier : pas de « Ta décision », le nombre dans la phrase, étapes 2 à 4 grises avec leur bulle ; un clic n’y fait rien', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: totalFaux(), agences: [AGENCE(SIRET)], reste: RESTE });
  await expect(nombre(page)).toHaveText(/1 à vérifier/);
  await expect(phrase(page)).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets : 1 point à vérifier.');
  await expect(page.locator('[data-action="accepter"], [data-champ="motif-acceptation"], [data-role="alertes-decision"]')).toHaveCount(0);
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(1); // le rejet reste
  for (const quoi of ['bons', 'chantiers', 'categories']) {
    await expect(bouton(page, quoi)).toHaveAttribute('data-ferme', 'oui');
    await expect(bouton(page, quoi)).toHaveAttribute('aria-disabled', 'true');
    await expect(bouton(page, quoi).locator('[data-role="bulle-info"]')).toHaveText(memeTexte(PHRASE_FERMEE));
  }
  await bouton(page, 'chantiers').click({ position: { x: 20, y: 10 } });
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="controles"]')).toBeVisible();
  expect(await texteFiche(page)).not.toMatch(MOTS_INTERDITS); // FS-26
  expect(await choix(page)).toEqual([]); // rien n'est compté à l'ouverture
  await capturer(page, 'FS-21-allume-un-point');
});

// Base SANS la migration 175 (l'agence ne s'enregistre pas avant la fin des contrôles) : le comportement d'avant ; avec 175 : achatsfactures-liste-de-choix.spec.js.
test('FS-22 bis agence choisie AVANT le dernier point : la porte refuse, l’agence reste à l’écran « pas encore enregistrée » ; le dernier point acquitté, la facture compte et les étapes s’ouvrent', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: totalFaux(), agences: DEUX_AGENCES.map((a) => ({ ...a, siret: null })), reste: RESTE });
  await expect(nombre(page)).toHaveText(/2 à vérifier/);
  await choisirAgence(page, /Agence Sud/);
  await expect(caseAgence(page).locator('[data-erreur="agence"]')).toContainText('D’abord les contrôles');
  await expect(caseAgence(page).locator('[data-role="agence-en-attente"]')).toBeVisible();
  await expect(nombre(page)).toHaveText(/1 à vérifier/);
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'af1').etablissement_id)).toBeNull(); // la base ne l'a PAS gardée
  expect(await or(page)).toBe(0);
  await capturer(page, 'FS-22bis-agence-en-attente');
  await acquitterTotal(page);
  await expect(page.locator('.toast').filter({ hasText: 'Contrôles passés : la facture compte' })).toBeVisible();
  await expect(phrase(page)).toContainText('Cette facture compte dans les prix et les budgets depuis le');
  await expect(bouton(page, 'chantiers')).not.toHaveAttribute('data-ferme', 'oui');
  await bouton(page, 'chantiers').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  expect(await choix(page)).toEqual([{ facture_id: 'af1', agence_id: 'ag2' }, { facture_id: 'af1', agence_id: 'ag2' }]);
  expect(await or(page)).toBe(1); // la personne a choisi l'agence : une seule fois
  await capturer(page, 'FS-22-facture-qui-compte');
});

test('FS-22 l’agence est le dernier point : la choisir fait compter la facture sans recharger ; les pièces du village une fois', async ({ page }) => {
  await ouvrir(page, 'af1', { agences: DEUX_AGENCES.map((a) => ({ ...a, siret: null })), nomDifferent: true });
  await expect(nombre(page)).toHaveText(/1 à vérifier/);
  await page.evaluate(() => { window.__meme = true; });
  await choisirAgence(page, /Agence Nord/);
  await expect(phrase(page)).toContainText('depuis le');
  await expect(nombre(page)).toHaveText('0 relevé'); // le mot de la facture qui compte
  await expect(caseAgence(page).locator('[data-role="agence-nom-different"]')).toBeVisible(); // avertissement, jamais bloquant
  expect(await page.evaluate(() => window.__meme)).toBe(true);
  expect(await or(page)).toBe(1);
});

// 23/12/2026 : base AVEC la migration 175. L'agence s'enregistre tout de suite même s'il reste un point à vérifier ; la facture ne compte qu'une fois ce point passé.
test('LC-E12 interrupteur allumé, base avec 175 : la coche verte enregistre l’agence tout de suite ; la facture ne compte pas tant qu’un point reste à vérifier', async ({ page }) => {
  await ouvrir(page, 'af1', { agences: DEUX_AGENCES, factures: totalFaux(), reste: ['total'], agencesPosees: true });
  await caseAgence(page).locator('[data-action="valider-case"]').click();
  await expect(caseAgence(page).locator('[data-role="case-agence"]')).toHaveAttribute('data-style', 'ici');
  const appels = await page.evaluate(() => window.__appels.map((a) => a.chemin));
  expect(appels.filter((c) => c === '/action/poser_agence')).toHaveLength(1);
  expect(appels.filter((c) => c === '/action/choisir_agence_facture')).toHaveLength(0);
  expect(await page.evaluate(() => { const f = window.__faux.factures.find((x) => x.id === 'af1'); return [f.statut, f.etablissement_id]; })).toEqual(['a_valider', 'ag1']);
});

test('FS-22 agence seulement proposée : le dernier point acquitté n’écrit RIEN ; la fiche demande de valider l’agence ; la coche verte la fait compter, avec les pièces', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: totalFaux(), agences: [AGENCE(SIRET)], reste: RESTE });
  await acquitterTotal(page);
  await expect(nombre(page)).toHaveText('0 à vérifier');
  await expect(caseAgence(page).locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(caseAgence(page).locator('[data-role="etiquette-etat"]')).toHaveText('à valider');
  await expect(bouton(page, 'chantiers').locator('[data-role="bulle-info"]')).toContainText('valide l’agence');
  await page.waitForTimeout(600); // rien ne part tout seul
  expect(await choix(page)).toEqual([]);
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'af1').etablissement_id)).toBeNull();
  expect(await or(page)).toBe(0);
  // Ouvrir la liste puis la fermer n'est pas un choix : toujours rien.
  await caseAgence(page).locator('[data-role="case-agence"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-role="menu-case"]')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await choix(page)).toEqual([]);
  // Le geste sur elle : la coche verte.
  await caseAgence(page).locator('[data-action="valider-case"]').click();
  await expect(phrase(page)).toContainText('depuis le');
  expect(await choix(page)).toEqual([{ facture_id: 'af1', agence_id: 'ag1' }]);
  expect(await or(page)).toBe(1);
});

test('Tout est vert, agence seulement proposée : rien n’est compté à l’ouverture ; les étapes disent de valider l’agence', async ({ page }) => {
  await ouvrir(page, 'af1', { agences: [AGENCE(SIRET)] });
  await expect(nombre(page)).toHaveText('0 à vérifier');
  await ouvrirCarte(page);
  await expect(phrase(page)).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets.');
  await expect(caseAgence(page).locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(bouton(page, 'chantiers').locator('[data-role="bulle-info"]')).toContainText('valide l’agence');
  expect(await choix(page)).toEqual([]);
  await capturer(page, 'FS-22-agence-proposee');
});

test('FS-26 allumé, facture qui compte puis facture rejetée : aucun des mots retirés ; les étapes restent ouvertes', async ({ page }) => {
  await ouvrir(page, 'af5', { agences: [AGENCE(SIRET)] });
  await expect(bouton(page, 'chantiers')).not.toHaveAttribute('data-ferme', 'oui');
  expect(await texteFiche(page)).not.toMatch(MOTS_INTERDITS);
  await page.goto(page.url().replace('af5', 'af4'));
  await expect(page.locator('[data-role="statut"]')).toHaveText('Rejetée');
  expect(await texteFiche(page)).not.toMatch(MOTS_INTERDITS);
});

// ------------------------------------------------------------------ le REJET reste (rappel du propriétaire, 23/12/2026) : seul « Accepter » disparaît
const boutonRejet = (page) => ronds(page).locator('[data-action="rejeter"]');
async function rejetVisible(page) { // un seul bouton, à droite de la ligne des étapes, visible sans défiler et cliquable
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(1);
  await expect(boutonRejet(page)).toHaveText('Rejeter la facture');
  await expect(boutonRejet(page)).toBeInViewport({ ratio: 1 });
  await expect(boutonRejet(page)).toBeEnabled();
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
}
test('FS-25 allumé : « Rejeter la facture » reste à droite des étapes (à contrôler, puis qui compte) ; le rejet part, « Annuler le rejet » prend sa place et remet « Contrôles à passer »', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: totalFaux(), agences: [AGENCE(SIRET)], reste: RESTE });
  await rejetVisible(page);
  await rejeter(page, { motif: 'erreur', phrase: 'Montant faux pour le test.' });
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'af1').statut)).toBe('refusee');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto(`${URL_APP}#/achatsfactures/examiner/af1`);
  await expect(page.locator('[data-role="statut"]')).toHaveText('Rejetée');
  const annuler = ronds(page).locator('[data-action="annuler-rejet"]');
  await expect(annuler).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-action="rejeter"]')).toHaveCount(0);
  await capturer(page, 'FS-25-rejetee');
  await annuler.click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="phrase-annulation"]').fill('Rejetée par erreur.');
  await fenetre.getByRole('button', { name: 'Annuler le rejet' }).click();
  await expect(phrase(page)).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets : 1 point à vérifier.');
  await expect(bouton(page, 'chantiers')).toHaveAttribute('data-ferme', 'oui');
  await rejetVisible(page); // elle peut être rejetée de nouveau
  expect(await choix(page)).toEqual([]);
  expect(await texteFiche(page)).not.toMatch(MOTS_INTERDITS);
});
test('FS-25 allumé, rejet annulé d’une facture toute verte dont l’agence est seulement proposée : elle revient à « Contrôles à passer », rien n’est écrit', async ({ page }) => {
  await ouvrir(page, 'af1', { agences: [AGENCE(SIRET)] });
  await rejeter(page, { motif: 'erreur', phrase: 'Rejetée pour le test.' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto(`${URL_APP}#/achatsfactures/examiner/af1`);
  await ronds(page).locator('[data-action="annuler-rejet"]').click();
  await page.getByRole('dialog').locator('[data-champ="phrase-annulation"]').fill('Rejetée par erreur.');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler le rejet' }).click();
  await expect(caseAgence(page).locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await choix(page)).toEqual([]);
  await rejetVisible(page);
});
test('FS-25 allumé, facture qui compte : « Rejeter la facture » est au même endroit et part par la porte', async ({ page }) => {
  await ouvrir(page, 'af5', { agences: [AGENCE(SIRET)] });
  await rejetVisible(page);
  await rejeter(page, { motif: 'erreur', phrase: 'Facture payée deux fois.' });
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'af5').statut)).toBe('refusee');
});
test('FS-25 allumé, ligne des étapes illisible : « Rejeter » reste en haut de la fiche, visible sans défiler', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: totalFaux(), agences: [AGENCE(SIRET)], reste: RESTE, etapesAbsentes: true });
  const b = page.locator('[data-action="rejeter"]');
  await expect(b).toHaveCount(1);
  await expect(b).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-action="accepter"]')).toHaveCount(0);
  await capturer(page, 'FS-25-rejeter-sans-les-etapes');
});

// ------------------------------------------------------------------ ÉTEINT = identique
const photo = (page) => page.locator('[data-role="examiner"]').evaluate((el) => el.innerHTML.replace(/\b(id|for|aria-describedby|aria-controls|aria-labelledby|anchor-name|style)="[^"]*"/g, '').replace(/blob:[^"]*/g, ''));
for (const id of ['af1', 'af5', 'af4']) {
  test(`FS-23 éteint : la fiche ${id} est EXACTEMENT celle d’une porte sans l’interrupteur (même contenu, mot pour mot)`, async ({ page }) => {
    await ouvrir(page, id, { interrupteur: 'absent', factures: totalFaux(), agences: [AGENCE(SIRET)] });
    await expect(ronds(page)).toBeVisible();
    await page.waitForTimeout(1500); // la page se pose (le PDF, les cartes) : Firestore garde une connexion ouverte, « networkidle » n'arrive jamais
    const avant = await photo(page);
    const autre = await page.context().newPage(); // un onglet neuf : aucune mémoire de la première fiche
    await ouvrir(autre, id, { interrupteur: false, dejaConnecte: true, factures: totalFaux(), agences: [AGENCE(SIRET)] });
    await expect(ronds(autre)).toBeVisible();
    await expect.poll(() => photo(autre)).toBe(avant);
    await expect(autre.locator('[data-ferme]')).toHaveCount(0);
    if (id === 'af1') {
      await expect(autre.locator('[data-role="pas-allume"]')).toHaveText('Cette facture ne peut pas encore compter : les « contrôles passés » ne sont pas allumés dans cet espace.');
      await expect(autre.locator('[data-action="accepter"]')).toHaveCount(0);
      await expect(phrase(autre)).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets.');
      await capturer(autre, 'FS-23-eteint');
    }
    await autre.close();
  });
}

test('Interrupteur illisible (panne) : la fiche d’avant, et « – ⓘ » à la place de la phrase du comptage', async ({ page }) => {
  await ouvrir(page, 'af5', { interrupteur: 'panne', agences: [AGENCE(SIRET)] });
  await ouvrirCarte(page);
  await expect(phrase(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(page.locator('[data-ferme]')).toHaveCount(0);
});

test('EL-E11 allumé, contrôles passés, agence posée par l’automatique : la facture ne compte pas seule ; la coche de la case la fait compter', async ({ page }) => {
  await ouvrir(page, 'af1', { factures: factures().map((f) => (f.id === 'af1' ? { ...f, etablissement_id: 'ag1' } : f)), agences: [AGENCE(SIRET)], agencesPosees: { af1: 'robot:regles' } });
  await expect(caseAgence(page)).toContainText('validée automatiquement');
  expect(await choix(page)).toEqual([]);
  await caseAgence(page).locator('[data-action="valider-case"]').click();
  await expect.poll(() => choix(page)).toHaveLength(1);
  await expect(caseAgence(page).locator('[data-action="valider-case"]')).toHaveCount(0);
});
