// Brique A (15/12/2026, migration 105) : le bloc « Historique » de la fiche d'une facture (dessin 01, partie 3) : l'arrivée, chaque lecture (par l'IA ou par notre code), le modèle,
// le coût de CETTE lecture, la ligne de total ; « – ⓘ » pour une donnée manquante ; cas vide, base sans la migration, panne. Un test par critère (nom commençant par son numéro).
// Aucun réseau réel : un faux réseau (window.__accesBase), réduit de celui de achatsfactures-corrections.spec.js (non modifié). Données inventées, dépôt public. Ordinateur seulement.
// Captures de recette (900 px, sans le menu, clair et sombre) écrites seulement si CAPTURES_BRIQUEA est donné, hors du dépôt.
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });
const factures = () => listeComplete().map((f) => {
  const { chantiers, etablissements_fournisseur, ...r } = f;
  return { ...r, chantier_id: null, etablissement_id: null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: null, email_message_id: null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null };
});
const LIGNES = [1, 2].map((p) => ({ id: `li${p}`, facture_id: 'a1', position: p, reference_fournisseur: `REF-${p}`, designation: `Article fictif ${p}`, quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20 }));

const annee = new Date().getFullYear();
const ev = (o = {}) => ({ facture_id: 'a1', quand: `${annee}-03-14T17:41:00Z`, genre: 'lecture', chemin: null, modeles: ['exemple/modele-a'], resultat: 'lue', raison: null, cout_eur: 0.012, nb_appels: 1, nb_appels_sans_cout: 0, cout_relie: true, document_suivant: false, rang: 2, ...o });
const arrivee = (o = {}) => ev({ genre: 'arrivee', chemin: 'courriel', modeles: null, resultat: null, cout_eur: null, nb_appels: 0, quand: `${annee}-03-14T17:40:00Z`, rang: 1, ...o });
const tot = (o = {}) => ({ facture_id: 'a1', cout_eur: 0.03, nb_appels: 2, nb_appels_sans_cout: 0, cout_non_relie_eur: 0, cout_ancien_circuit_eur: 0, nb_factures_meme_courriel: null, ...o });
/** Le cas du dessin : arrivée par courriel, une lecture en échec, puis une lecture réussie ; 2 lectures par l'IA, 0,03 €. */
const DESSIN = {
  evenements: [arrivee(), ev({ resultat: 'echec', raison: 'Lecture impossible : la réponse de l\'IA est illisible.', cout_eur: 0.01, quand: `${annee}-03-14T17:42:00Z`, rang: 2 }),
    ev({ quand: `${annee}-03-14T17:50:00Z`, rang: 3, cout_eur: 0.02, modeles: ['exemple/modele-a', 'exemple/modele-b'], nb_appels: 2 })],
  total: [tot()],
};

/** `options` : { evenements, total, absent (base sans 105), panne (500 à chaque lecture), panneApres (la n-ième lecture et les suivantes en panne) }. */
async function poser(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; });
  await page.addInitScript(({ liste, lignes, evenements, total, absent, panne, panneApres }) => {
    window.__appels = [];
    let lectures = 0;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const rangs = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const filtre = (l, u) => l.filter((x) => [...u.searchParams].every(([k, v]) => {
      if (['select', 'order', 'limit', 'offset'].includes(k) || !(k in x)) return true;
      if (v.startsWith('eq.')) return String(x[k]) === v.slice(3);
      if (v.startsWith('neq.')) return String(x[k]) !== v.slice(4);
      if (v.startsWith('in.')) return v.slice(4, -1).split(',').map((y) => y.replace(/"/g, '')).includes(String(x[k]));
      return true;
    }));
    const absente = () => rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const vue = u.pathname.replace('/rest/v1/', '');
      window.__appels.push({ chemin: u.pathname, order: u.searchParams.get('order') });
      if (vue === 'v_historique_facture' || vue === 'v_historique_facture_total') {
        if (absent) return absente();
        if (vue === 'v_historique_facture') lectures += 1;
        if (panne || (panneApres && lectures >= panneApres)) return rep({ message: 'panne (essai)' }, 500);
        return rangs(filtre(vue === 'v_historique_facture' ? evenements : total, u));
      }
      if (vue === 'factures') {
        const select = u.searchParams.get('select') ?? '';
        if (select === 'id,extraction') return rangs(liste.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        return rangs(filtre(liste, u).map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (vue === 'lignes_facture') return rangs(filtre(lignes, u));
      if (['chantiers', 'etablissements_fournisseur', 'fournisseurs', 'ibans_confirmes', 'v_discussions'].includes(vue)) return rangs([]);
      if (vue === 'rpc/lister_favoris_os') return rep([]);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return absente();
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { liste: factures(), lignes: LIGNES, evenements: [], total: [], absent: false, panne: false, panneApres: 0, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('%PDF-1.4\n%%EOF\n') }));
}

async function ouvrir(page, options) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poser(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page) => page.locator('[data-bloc="historique-facture"]');
const deplier = async (page) => { await bloc(page).locator('[data-action="basculer-bloc"]').click(); await expect(bloc(page)).toHaveAttribute('data-ouvert', '1'); };
async function capturer(page, nom) {
  const dossier = process.env.CAPTURES_BRIQUEA;
  if (!dossier) return;
  await bloc(page).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.mouse.move(0, 0);
  const r = await bloc(page).boundingBox();
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${dossier}/${nom}-${theme}.png`, clip: { x: Math.max(0, r.x - 20), y: Math.max(0, r.y - 20), width: 900, height: Math.min(900, r.height + 40) }, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
}

test('A.8 le bloc « Historique » est sous « Corrections », replié par défaut, avec le nombre d’événements et le total dans le résumé ; l’état ouvert est retenu', async ({ page }) => {
  await ouvrir(page, DESSIN);
  const b = bloc(page);
  await expect(b).toBeVisible();
  await expect(b).toHaveAttribute('data-ouvert', '0');
  await expect(b.locator('.bloc-repliable-titre')).toHaveText(/Historique/);
  await expect(b.locator('[data-role="historique-compte"]')).toHaveText('3');
  await expect(b.locator('[data-role="bloc-resume"]')).toHaveText(/2 lectures par l’IA · 0,03\s€/);
  // Dernier bloc du panneau : juste après « Corrections ».
  const ordre = await page.locator('[data-role="panneau-verifications"] > *').evaluateAll((l) => l.map((e) => e.dataset.bloc ?? e.dataset.role ?? e.tagName));
  expect(ordre[ordre.length - 1]).toBe('historique-facture');
  await capturer(page, 'A8-replie');
  await deplier(page);
  await page.reload();
  await expect(bloc(page)).toHaveAttribute('data-ouvert', '1');
  // Tri demandé à la base : le plus récent d'abord, rang pour départager.
  const appel = await page.evaluate(() => window.__appels.find((a) => a.chemin === '/rest/v1/v_historique_facture'));
  expect(appel.order).toBe('quand.desc,rang.desc');
});

test('A.9 chaque ligne : la date, ce qui s’est passé, le modèle et le coût de CETTE lecture, aligné à droite ; une ligne de total', async ({ page }) => {
  await ouvrir(page, DESSIN);
  await deplier(page);
  const lignes = bloc(page).locator('[data-role="historique-ligne"]');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.nth(0)).toContainText('14/03 18:50');
  await expect(lignes.nth(0)).toContainText('Lecture par l’IA : lue');
  await expect(lignes.nth(0).locator('[data-role="historique-modele"]')).toHaveText('Modèle : exemple/modele-a, puis exemple/modele-b');
  await expect(lignes.nth(0).locator('[data-role="historique-cout"]')).toHaveText(/0,02\s€/);
  await expect(lignes.nth(1)).toContainText('Lecture par l’IA : en échec (la réponse de l’IA était illisible)');
  await expect(lignes.nth(1).locator('[data-role="historique-resultat"]')).toHaveAttribute('data-etat', 'echec');
  await expect(lignes.nth(2)).toContainText('Arrivée par courriel');
  await expect(lignes.nth(2).locator('[data-role="historique-cout"]')).toHaveText('');
  await expect(lignes.nth(0).locator('.historique-facture-date')).toHaveAttribute('title', `14/03/${annee} à 18:50`);
  const total = bloc(page).locator('[data-role="historique-total"]');
  await expect(total).toContainText('2 lectures par l’IA');
  await expect(total).toContainText(/0,03\s€/);
  const aDroite = await lignes.nth(0).locator('[data-role="historique-cout"]').evaluate((e) => getComputedStyle(e).textAlign);
  expect(['end', 'right']).toContain(aDroite);
  await expect(bloc(page)).not.toContainText(/\bFrais\b|\bCharge\b/);
  await capturer(page, 'A9-ouvert');
});

test('A.10 donnée manquante : « – ⓘ » avec sa raison (M1 coût non relié, M2 modèle, M4 chemin inconnu, M3 prix partiel « au moins », M6 au total)', async ({ page }) => {
  await ouvrir(page, {
    evenements: [arrivee({ chemin: null }), ev({ cout_relie: false, cout_eur: null, nb_appels: 0, modeles: null, rang: 2 }),
      ev({ quand: `${annee}-03-15T09:00:00Z`, rang: 3, nb_appels: 3, nb_appels_sans_cout: 1, cout_eur: 0.032 })],
    total: [tot({ cout_eur: 0.08, cout_non_relie_eur: 0.05, nb_appels_sans_cout: 1 })],
  });
  await deplier(page);
  const lignes = bloc(page).locator('[data-role="historique-ligne"]');
  await expect(lignes.nth(0).locator('[data-role="historique-cout"]')).toContainText(/au moins 0,03\s€/);
  await expect(lignes.nth(0).locator('[data-role="historique-cout"] [data-role="info"]')).toHaveAttribute('aria-label', /Le prix de 1 appel n’est pas connu/);
  await expect(lignes.nth(1).locator('[data-role="historique-cout"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(lignes.nth(1).locator('[data-role="historique-cout"] [data-role="info"]')).toHaveAttribute('aria-label', /Aucun coût n’est relié à cette lecture : elle date d’avant le suivi lecture par lecture, ou l’IA n’a pas été appelée\./);
  await expect(lignes.nth(1).locator('[data-role="historique-modele"] [data-role="info"]')).toHaveAttribute('aria-label', /Le modèle n’est pas relié à cette lecture \(lecture ancienne\)/);
  await expect(lignes.nth(2).locator('[data-role="donnee-manquante"] [data-role="info"]')).toHaveAttribute('aria-label', /chemin d’arrivée n’a pas été noté/);
  await expect(bloc(page).locator('[data-role="historique-total"] [data-role="info"]')).toHaveAttribute('aria-label', /Comprend 0,05\s€ d’appels à l’IA/);
  await expect(bloc(page).locator('[data-role="historique-total"]')).toContainText(/au moins 0,08\s€/);
  await capturer(page, 'A10-donnee-manquante');
});

test('A.15 facture d’avant la migration : chaque lecture dit « compté dans le total », « Modèle : – » sans bulle, UN seul ⓘ dans tout le bloc (M9)', async ({ page }) => {
  await ouvrir(page, { evenements: [arrivee(), ev({ cout_relie: false, cout_eur: null, nb_appels: 0, modeles: null, rang: 2 }),
    ev({ genre: 'relecture_fond', cout_relie: false, cout_eur: null, nb_appels: 0, modeles: null, quand: `${annee}-03-16T09:00:00Z`, rang: 3 })],
    total: [tot({ cout_non_relie_eur: 0.03 })] });
  await deplier(page);
  await expect(bloc(page).locator('[data-role="historique-compte-dans-total"]')).toHaveCount(2);
  await expect(bloc(page).locator('[data-role="historique-compte-dans-total"]').first()).toHaveText('compté dans le total');
  // Une cause, un seul ⓘ : compté sur TOUT le bloc (lignes, sous-lignes Modèle, total).
  await expect(bloc(page).locator('[data-role="info"]')).toHaveCount(1);
  await expect(bloc(page).locator('[data-role="historique-total"] [data-role="info"]')).toHaveAttribute('aria-label', /pas réparti entre elles/);
  await expect(bloc(page).locator('[data-role="historique-modele"]').first()).toHaveText('Modèle : –');
  await capturer(page, 'A15-ancienne');
});

test('151 la relecture du dépôt : par notre code à 0 €, par l’IA « lue » avec modèle et coût (lecture payée), essai sans résultat', async ({ page }) => {
  await ouvrir(page, {
    evenements: [arrivee(), ev({ rang: 2, cout_eur: 0.01 }),
      ev({ genre: 'relecture_depot', resultat: 'par_code', modeles: null, cout_eur: 0, nb_appels: 0, quand: `${annee}-03-16T09:00:00Z`, rang: 3 }),
      ev({ genre: 'relecture_depot', resultat: 'lue', cout_eur: 0.0004, modeles: ['exemple/modele-d'], quand: `${annee}-03-17T09:00:00Z`, rang: 4 }),
      ev({ genre: 'essai_sans_resultat', resultat: 'sans_resultat_depot', cout_eur: 0.0004, modeles: ['exemple/modele-d'], quand: `${annee}-03-18T09:00:00Z`, rang: 5 })],
    total: [tot({ cout_eur: 0.0108, nb_appels: 3 })],
  });
  await deplier(page);
  const lignes = bloc(page).locator('[data-role="historique-ligne"]');
  await expect(lignes).toHaveCount(5);
  await expect(lignes.nth(0)).toContainText('Relecture du dépôt sans résultat');
  await expect(lignes.nth(1)).toContainText('Relecture du dépôt par l’IA : lue');
  await expect(lignes.nth(1).locator('[data-role="historique-modele"]')).toHaveText('Modèle : exemple/modele-d');
  await expect(lignes.nth(2)).toContainText('Relecture du dépôt par notre code, sans IA');
  await expect(lignes.nth(2).locator('[data-role="historique-cout"]')).toHaveText(/0\s€/);
  await expect(bloc(page).locator('[data-role="historique-total"]')).toContainText('3 lectures par l’IA');
  await capturer(page, '151-relecture-depot');
});

test('A.10 donnée manquante (suite) : M7 raison d’échec inconnue, M8 document suivant d’un PDF, M10 courriel partagé au total', async ({ page }) => {
  await ouvrir(page, {
    evenements: [arrivee(), ev({ resultat: 'echec', raison: 'erreur 500 interne', rang: 2 }),
      ev({ cout_relie: false, document_suivant: true, cout_eur: null, nb_appels: 0, quand: `${annee}-03-15T09:00:00Z`, rang: 3 })],
    total: [tot({ cout_eur: 0.03, cout_non_relie_eur: 0.02, cout_ancien_circuit_eur: 0.02, nb_factures_meme_courriel: 2 })],
  });
  await deplier(page);
  const lignes = bloc(page).locator('[data-role="historique-ligne"]');
  await expect(lignes.nth(0).locator('[data-role="historique-cout"] [data-role="info"]')).toHaveAttribute('aria-label', /vient d’un PDF de plusieurs factures/);
  await expect(lignes.nth(1)).toContainText('Lecture par l’IA : en échec');
  await expect(lignes.nth(1)).not.toContainText('erreur 500');
  await expect(lignes.nth(1).locator('.historique-facture-texte [data-role="info"]')).toHaveAttribute('aria-label', /La raison de l’échec n’a pas été notée en clair/);
  await expect(bloc(page).locator('[data-role="historique-total"] [data-role="info"]')).toHaveCount(1);
  await expect(bloc(page).locator('[data-role="historique-total"] [data-role="info"]')).toHaveAttribute('aria-label', /Comprend 0,02\s€ de lecture du courriel entier, partagé avec 2 factures/);
});

test('A.10 donnée manquante : M5 aucun prix connu au total → « – ⓘ » dans le total et dans le résumé', async ({ page }) => {
  await ouvrir(page, { evenements: [arrivee(), ev({ nb_appels: 2, nb_appels_sans_cout: 2, cout_eur: null })], total: [tot({ cout_eur: null, nb_appels_sans_cout: 2 })] });
  await expect(bloc(page).locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]')).toBeVisible();
  await deplier(page);
  const total = bloc(page).locator('[data-role="historique-total"]');
  await expect(total.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(total.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Aucun coût connu pour cette facture/);
  await expect(total).not.toContainText(/0,00|NaN/);
});

test('A.14 un profil qui n’est pas administrateur voit le coût : l’écran ne lit aucun rôle, un badge de simple membre de l’espace suffit', async ({ page }) => {
  await ouvrir(page, DESSIN);
  // Le badge du faux réseau est celui d'un simple membre (role « authenticated », aucune marque d'administration).
  const claims = await page.evaluate(() => window.__accesBase.claims);
  expect(Object.keys(claims).sort()).toEqual(['espace_base', 'role']);
  await expect(bloc(page).locator('[data-role="bloc-resume"]')).toHaveText(/0,03\s€/);
  await deplier(page);
  await expect(bloc(page).locator('[data-role="historique-ligne"]').nth(0).locator('[data-role="historique-cout"]')).toHaveText(/0,02\s€/);
});

test('A.12 cas vide : l’arrivée seule, « Aucune lecture par l’IA pour l’instant. », résumé « Aucune lecture »', async ({ page }) => {
  await ouvrir(page, { evenements: [arrivee({ chemin: 'depot' })], total: [] });
  await expect(bloc(page).locator('[data-role="bloc-resume"]')).toHaveText(/Aucune lecture$/);
  await deplier(page);
  await expect(bloc(page).locator('[data-role="historique-ligne"]')).toHaveCount(1);
  await expect(bloc(page)).toContainText('Arrivée par dépôt du fichier');
  await expect(bloc(page).locator('[data-role="historique-vide"]')).toHaveText('Aucune lecture par l’IA pour l’instant.');
  await expect(bloc(page).locator('[data-role="historique-total"]')).toHaveCount(0);
  await capturer(page, 'A12-vide');
});

test('A.12 cas d’erreur, base sans la migration : le bloc le dit, le résumé est « – ⓘ » ; la fiche s’affiche normalement', async ({ page }) => {
  await ouvrir(page, { absent: true });
  await expect(bloc(page).locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]')).toBeVisible();
  await deplier(page);
  await expect(bloc(page).locator('[data-role="historique-absent"]')).toHaveText('L’historique de la facture n’est pas encore installé dans la base de cette maison.');
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  await capturer(page, 'A12-absent');
});

test('A.12 cas d’erreur, panne de lecture : « recharge la page », la fiche s’affiche normalement', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await deplier(page);
  await expect(bloc(page).locator('[data-role="historique-panne"]')).toHaveText('L’historique de la facture n’a pas pu être lu : recharge la page.');
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await capturer(page, 'A12-panne');
});
