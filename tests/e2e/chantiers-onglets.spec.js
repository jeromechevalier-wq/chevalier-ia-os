// PR « Chantiers sur les onglets à deux niveaux » (rang 2 sur 4, 05/12/2026) : un clic sur une ligne de la liste Chantiers (ou sur une carte du Kanban) ouvre l'onglet du chantier, avec la fiche
// (chiffres clés, Résumé, Détails, Factures reliées, Dépenses par mois) dans le sous-onglet « Fiche chantier » ; une facture reliée s'ouvre en sous-onglet. Un test par critère (le nom commence par
// son numéro A1 à A10), ordinateur seulement, UNE capture par critère dans captures/chantiers-onglets/. Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js) + les chantiers, leurs
// chiffres (vue v_td_chantiers) et leurs factures (vue v_td_factures) servis ici. Noms inventés ; aucun prénom, aucune vraie donnée. L'exemple chiffré est celui de 100 € : budget 100 €, 60 € acceptés,
// une facture de 10 € à valider (reste 40 €, part 60 %).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, montrerEntree } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { premiereLigneVisible, premiereLigneSousLesOnglets } from './_premiere-ligne.js';

const DOSSIER = fileURLToPath(new URL('./captures/chantiers-onglets/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const hash = (page) => page.evaluate(() => location.hash);
const carte = (page, id) => page.locator(`article.carte-affaire[data-chantier="${id}"]`);
const ligne = (page, id) => page.locator(`tr.ligne-liste[data-chantier="${id}"]`);
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu, son état est gardé dans la mémoire de page.
const ongletListe = (page) => entree(page, 'achatschantiers/liste');
const lectures = (page, chemin) => page.evaluate((c) => window.__appelsChantiers.filter((a) => a === c).length, chemin);

const CHANTIER = 'Villa Orvaline';
const TITRE_CHANTIER = 'Villa Orvali…'; // le titre de l'onglet est raccourci à 12 caractères (le nom entier est dans son title)
const FICHE_CH = '[data-role="onglet-chantier"]';

/** Les chantiers : c1 (budget 100 €, dans le budget), c2 (sans budget ni facture), c3 (budget dépassé), c4 (archivé). */
const CHANTIERS = [
  { id: 'c1', nom: CHANTIER, code: 'CH-0001', client: 'Client fictif', statut: 'en_cours', archive: false, adresse: '1 rue des essais 75000 Valmoran', budget_ht: 100, date_debut: '2026-03-01', date_fin_prevue: '2026-12-31', date_fin_reelle: null },
  { id: 'c2', nom: 'Atelier Sans Budget', code: 'CH-0002', client: null, statut: 'en_preparation', archive: false, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
  { id: 'c3', nom: 'Résidence Dépassée', code: 'CH-0003', client: 'Autre client', statut: 'en_cours', archive: false, adresse: 'Quartier des Pins', budget_ht: 50, date_debut: '2026-01-10', date_fin_prevue: '2026-11-30', date_fin_reelle: null },
  { id: 'c4', nom: 'Ancien hangar', code: 'CH-0004', client: null, statut: 'suspendu', archive: true, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
];
/** La vue des chiffres (v_td_chantiers) : c1 = l'exemple à 100 € ; c3 dépasse son budget (55 € sur 50 €, 110 %). */
const CHIFFRES = [
  { chantier_id: 'c1', budget_ht: 100, budget_renseigne: true, accepte_ht: 60, en_attente_ht: 10, reste_ht: 40, pct_budget_consomme: 60, niveau: 'ok' },
  { chantier_id: 'c2', budget_ht: 0, budget_renseigne: false, accepte_ht: 0, en_attente_ht: 0, reste_ht: 0, pct_budget_consomme: null, niveau: 'budget_non_renseigne' },
  { chantier_id: 'c3', budget_ht: 50, budget_renseigne: true, accepte_ht: 55, en_attente_ht: 0, reste_ht: -5, pct_budget_consomme: 110, niveau: 'depasse' },
  { chantier_id: 'c4', budget_ht: 0, budget_renseigne: false, accepte_ht: 0, en_attente_ht: 0, reste_ht: 0, pct_budget_consomme: null, niveau: 'budget_non_renseigne' },
];
/** La vue des factures (v_td_factures) : a1 (10 €, à valider), h9 (40 €) et h1 (20 €) acceptées sur c1 ; c3 en a une de 55 €. Les identifiants sont ceux du faux réseau de Factures (leurs pages s'ouvrent). */
const FACTURES = [
  { facture_id: 'a1', chantier_id: 'c1', numero: 'FA-2026-0412', fournisseur_affiche: 'Point Q Matériaux', statut: 'a_valider', montant_ht: 10, date_facture: '2026-11-20', date_ref: '2026-11-20', mois: '2026-11-01' },
  { facture_id: 'h9', chantier_id: 'c1', numero: 'FA-2026-0300', fournisseur_affiche: 'Point Q Matériaux', statut: 'acceptee', montant_ht: 40, date_facture: '2026-10-22', date_ref: '2026-10-22', mois: '2026-10-01' },
  { facture_id: 'h1', chantier_id: 'c1', numero: 'BD-55102', fournisseur_affiche: 'Bricolo Dépôt', statut: 'acceptee', montant_ht: 20, date_facture: '2026-09-12', date_ref: '2026-09-12', mois: '2026-09-01' },
  { facture_id: 'h8', chantier_id: 'c3', numero: 'FQ-099', fournisseur_affiche: 'Ferronnerie du Verdon', statut: 'acceptee', montant_ht: 55, date_facture: '2026-10-21', date_ref: '2026-10-21', mois: '2026-10-01' },
];

/**
 * Connecte la personne sur l'Accueil avec le faux réseau de Factures + les chantiers, leurs chiffres et leurs factures. `ancienne` : le crochet des émulateurs qui rejoue l'ancienne façon
 * (un clic de ligne ouvre la fenêtre « Modifier », A9). `route` : l'adresse de départ. `options` : { chiffresEnPanne, facturesEnPanne, sansChantiers }.
 */
async function demarrer(page, { ancienne = false, route, chiffresEnPanne = false, facturesEnPanne = false, a1Reliee = false, chiffres = CHIFFRES, parts = null } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ chantiers, chiffres, factures, ancienne: a, chiffresEnPanne: cp, facturesEnPanne: fp, a1Reliee: ra, parts: pa }) => {
    if (a) window.__chantiersAncienne = true;
    window.__chantiersFaux = structuredClone(chantiers);
    window.__chiffresFaux = chiffres;
    window.__facturesFaux = factures;
    window.__pannes = { chiffres: cp, factures: fp };
    window.__appelsChantiers = [];
    window.__favorisFaux = [];
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/factures' && ra) { // la facture a1 est reliée au chantier c1 (la lecture rend le nom du chantier, comme la vraie jointure)
        const r = await f(url, init);
        const lignes = await r.clone().json();
        return rep(lignes.map((x) => (x.id === 'a1' ? { ...x, chantier_id: 'c1', chantiers: { nom: 'Villa Orvaline' } } : x)), 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
      }
      if (u.pathname === '/rest/v1/chantiers') { window.__appelsChantiers.push('chantiers'); if (window.__lenteurChantiers) await new Promise((r) => setTimeout(r, window.__lenteurChantiers)); return liste(window.__chantiersFaux); } // `__lenteurChantiers` : relecture lente (Q5b)
      if (u.pathname === '/rest/v1/v_td_chantiers') { window.__appelsChantiers.push('chiffres'); return window.__pannes.chiffres ? rep({ message: 'panne' }, 500) : liste(window.__chiffresFaux); }
      // AF2 (migration 103) : la vue par endroit, seulement si le test en pose (`parts`) ; sinon elle manque (404 du faux réseau de Factures) et la fiche se replie sur v_td_factures.
      if (u.pathname === '/rest/v1/v_td_factures_chantiers' && pa) {
        window.__appelsChantiers.push('parts');
        const ch = u.searchParams.get('chantier_id');
        return liste(pa.filter((x) => !ch || `eq.${x.chantier_id}` === ch));
      }
      if (u.pathname === '/rest/v1/v_td_factures') {
        window.__appelsChantiers.push('factures');
        if (window.__pannes.factures) return rep({ message: 'panne' }, 500);
        const ch = u.searchParams.get('chantier_id');
        const st = u.searchParams.get('statut');
        const statuts = st?.startsWith('in.(') ? st.slice(4, -1).split(',').map((x) => x.replaceAll('"', '')) : null;
        return liste(window.__facturesFaux.filter((x) => (!ch || `eq.${x.chantier_id}` === ch) && (!statuts || statuts.includes(x.statut))));
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep(window.__favorisFaux);
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        const corps = JSON.parse(init.body);
        const i = window.__favorisFaux.findIndex((x) => x.cle === corps.p_cle);
        if (i >= 0) window.__favorisFaux.splice(i, 1); else window.__favorisFaux.push({ genre: corps.p_genre, cle: corps.p_cle });
        return rep(i < 0);
      }
      if (u.pathname === '/action/modifier_chantier' && init.method === 'POST') { // la porte : seuls les champs changés arrivent
        const corps = JSON.parse(init.body);
        window.__appels.push({ methode: 'POST', chemin: u.pathname, corps });
        Object.assign(window.__chantiersFaux.find((x) => x.id === corps.id), corps.champs);
        return rep({ ok: true });
      }
      return f(url, init);
    };
  }, { chantiers: CHANTIERS, chiffres, factures: FACTURES, ancienne, chiffresEnPanne, facturesEnPanne, a1Reliee, parts });
  await connecter(page, undefined, route ? { route } : undefined);
}
async function versLaListe(page) {
  const lien = entree(page, 'achatschantiers/liste');
  const href = await lien.getAttribute('href');
  await montrerEntree(page, 'achatschantiers/liste');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator('article.carte-affaire, tr.ligne-liste').first()).toBeVisible();
}
async function enVueListe(page) {
  await page.locator('[data-vue="liste"]').click();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
}
async function attendreFiche(page, nom = TITRE_CHANTIER) {
  await expect(actif(page)).toHaveText(nom);
  await expect(page.locator(`${FICHE_CH} [data-role="fiche"]`)).toBeVisible();
}
/** Cadre étroit : la barre d'onglets et le haut de la fiche. */
const capturerHaut = async (page, nom, hauteur = 560) => capture(page, nom, { clip: { x: 0, y: 0, width: 1280, height: hauteur } });
const ouvrirBloc = async (page, role) => {
  const bouton = page.locator(`[data-role="${role}"] [data-action="basculer-bloc"]`);
  if ((await bouton.getAttribute('aria-expanded')) !== 'true') await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
};

test('A1 clic de ligne ou de carte ouvre l’onglet du chantier, un seul par chantier', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  // l'étoile (un bouton de la carte) n'ouvre rien
  await carte(page, 'c1').locator('[data-action="basculer-favori"]').click();
  expect(await noms(page)).toEqual([]);
  // un clic sur la carte (Kanban)
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_CHANTIER]);
  await expect(actif(page)).toHaveAttribute('title', CHANTIER);
  expect(await sousNoms(page)).toEqual(['Fiche chantier']);
  expect(await hash(page)).toBe('#/achatschantiers/chantier/c1');
  await expect(page.locator('.page-chantiers')).toHaveCount(0); // la liste n'est plus montée derrière
  await capturerHaut(page, 'A1-onglet-chantier-ordinateur');
  // un clic sur une ligne (Liste), depuis l'autre vue : pas de doublon
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await enVueListe(page);
  await ligne(page, 'c1').locator('td').nth(3).click();
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_CHANTIER]);
  // Entrée sur la ligne ; le menu « … » et l'étoile de la ligne n'ouvrent rien
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await expect(ligne(page, 'c2')).toBeVisible();
  await ligne(page, 'c2').locator('[data-action="basculer-favori"]').click();
  await expect(ligne(page, 'c2').locator('[data-action="basculer-favori"]')).toHaveClass(/est-favori/); // l'étoile a fini (elle reprend le focus après sa relecture)
  expect(await noms(page)).toEqual([TITRE_CHANTIER]);
  await ligne(page, 'c2').focus();
  await page.keyboard.press('Enter');
  await expect(actif(page)).toHaveAttribute('title', 'Atelier Sans Budget');
  expect(await noms(page)).toEqual([TITRE_CHANTIER, 'Atelier Sans…']);
  // un chantier archivé ouvre sa fiche en lecture seule (Q5, 06/12/2026 : avant, il n'ouvrait rien) ; le détail est dans le test Q5
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await page.locator('[data-vue="archives"]').click();
  await ligne(page, 'c4').locator('td').nth(3).click();
  await expect(actif(page)).toHaveAttribute('title', 'Ancien hangar');
  expect(await noms(page)).toEqual([TITRE_CHANTIER, 'Atelier Sans…', 'Ancien hanga…']);
});

test('A2 la fiche chantier montre chiffres clés, niveau, Résumé, Détails, factures reliées, dépenses par mois', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  await expect(fiche.locator('[data-role="fiche-titre"]')).toContainText(CHANTIER);
  // D1 : les chiffres clés, le niveau en mots, la barre
  const cles = fiche.locator('[data-role="chiffres-cles"]');
  await expect(cles).toContainText('Budget');
  await expect(cles.locator('[data-chiffre="budget"]')).toContainText('100');
  await expect(cles.locator('[data-chiffre="accepte"]')).toContainText('60');
  await expect(cles.locator('[data-chiffre="attente"]')).toContainText('10');
  await expect(cles.locator('[data-chiffre="reste"]')).toContainText('40');
  await expect(cles.locator('[data-chiffre="pct"]')).toContainText('60');
  await expect(cles.locator('[data-role="niveau-budget"]')).toHaveText('Dans le budget');
  await expect(cles.locator('.chantier-barre')).toBeVisible();
  // D2 : Résumé (l'argent) et Détails (l'identité) ; D3 : Factures reliées ; D4 : Dépenses par mois, replié
  await expect(fiche.locator('[data-role="fiche-bloc-resume"]')).toContainText('Résumé');
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('Détails');
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('Client fictif');
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('1 rue des essais');
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('CH-0001');
  const factures = fiche.locator('[data-role="bloc-factures-reliees"]');
  await expect(factures).toContainText('Parts de factures de ce chantier'); // L6 : nouveau titre du bloc
  await expect(factures.locator('[data-role="bloc-resume"]')).toContainText(/3 · dont 1 à valider \(10,00\s€\)/);
  const lignes = factures.locator('tbody tr[data-facture]');
  await expect(lignes).toHaveCount(3);
  await expect(lignes.first()).toHaveAttribute('data-facture', 'a1'); // « à valider » en tête
  await expect(lignes.first()).toHaveAttribute('data-statut', 'a_valider');
  const depenses = fiche.locator('[data-role="bloc-depenses-par-mois"]');
  await expect(depenses.locator('[data-action="basculer-bloc"]')).toHaveAttribute('aria-expanded', 'false'); // replié
  await expect(depenses.locator('[data-action="basculer-bloc"]')).toHaveText('Dépenses, mois par mois');
  await expect(depenses.locator('[data-role="total-depense"]')).toHaveText(/^Total dépensé : 60,00\s€$/);
  await expect(depenses.locator('[data-role="total-depense"]')).toBeVisible(); // visible même replié
  const [basTitre, hautTotal] = await depenses.evaluate((b) => [b.querySelector('[data-action="basculer-bloc"]').getBoundingClientRect().bottom, b.querySelector('[data-role="total-depense"]').getBoundingClientRect().top]);
  expect(hautTotal).toBeGreaterThanOrEqual(basTitre); // sur sa propre ligne, sous le titre
  // l'ordre : chiffres clés, puis les blocs
  const ordre = await fiche.evaluate((racine) => {
    const y = (s) => racine.querySelector(s).getBoundingClientRect().top;
    return [y('[data-role="chiffres-cles"]'), y('[data-role="fiche-bloc-resume"]'), y('[data-role="bloc-factures-reliees"]')];
  });
  expect(ordre[0]).toBeLessThan(ordre[1]);
  expect(ordre[0]).toBeLessThan(ordre[2]);
  await capture(page, 'A2-fiche-chantier-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await ouvrirBloc(page, 'bloc-depenses-par-mois');
  const mois = depenses.locator('[data-role="depenses-par-mois"] [data-mois]');
  await expect(mois).toHaveCount(2); // oct. et sept. (la facture à valider n'est pas comptée)
  await expect(depenses.locator('[data-mois="2026-09"]')).toHaveAttribute('data-total', '20');
  await expect(depenses.locator('[data-mois="2026-10"]')).toHaveAttribute('data-total', '40');
  await depenses.scrollIntoViewIfNeeded();
  await capture(page, 'A2b-fiche-depenses-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
});

test('A2 (suite) avec un bandeau fixé en haut, l’en-tête des tableaux ne recouvre pas la première ligne', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const bloc = page.locator(`${FICHE_CH} [data-role="bloc-factures-reliees"]`);
  await expect(bloc.locator('tbody tr[data-facture]')).toHaveCount(3);
  await premiereLigneVisible(page, bloc.locator('table'), 'fiche chantier, Factures reliées');
});

test('A3 données manquantes : « – ⓘ » avec la bulle, les blocs gardent leur place et leur texte', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c2').locator('.carte-titre').click();
  await attendreFiche(page, 'Atelier Sans…');
  const fiche = page.locator(FICHE_CH);
  const cles = fiche.locator('[data-role="chiffres-cles"]');
  await expect(cles.locator('[data-chiffre="budget"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(cles.locator('[data-chiffre="reste"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(cles.locator('[data-chiffre="pct"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(cles.locator('[data-role="niveau-budget"] [data-role="donnee-manquante"]')).toBeVisible();
  await cles.locator('[data-chiffre="budget"] [data-role="donnee-manquante"]').click(); // la bulle dit pourquoi
  await expect(page.getByText('Budget non renseigné : saisis-le avec son stylo.').first()).toBeVisible();
  await capturerHaut(page, 'A3-donnee-manquante-ordinateur', 620);
  await page.keyboard.press('Escape');
  // aucune facture : le bloc reste, avec sa phrase ; aucune dépense : idem
  const factures = fiche.locator('[data-role="bloc-factures-reliees"]');
  await expect(factures).toBeVisible();
  await expect(factures.locator('[data-role="aucune-facture"]')).toContainText('Aucune facture reliée à ce chantier');
  await expect(factures.locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]')).toBeVisible();
  await ouvrirBloc(page, 'bloc-depenses-par-mois');
  await expect(fiche.locator('[data-role="aucune-depense"]')).toContainText('Aucune dépense comptée sur ce chantier');
  // détails : client, adresse, dates manquants -> « — » et la bulle (la ligne reste)
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('Client');
  await expect(fiche.locator('[data-role="fiche-bloc-details"] [data-role="donnee-manquante"]').first()).toBeVisible();
});

test('A3 (suite) cas d’erreur : factures illisibles dites avec « Réessayer » ; chiffres illisibles : « pas disponible », la fiche reste', async ({ page }) => {
  await demarrer(page, { facturesEnPanne: true, chiffresEnPanne: true });
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  await expect(fiche.locator('[data-role="factures-illisibles"]')).toContainText('Les factures n’ont pas pu être lues.');
  await expect(fiche.locator('[data-action="reessayer-factures"]')).toBeVisible();
  await expect(fiche.locator('[data-role="chiffres-cles"] [data-chiffre="accepte"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(fiche.locator('[data-role="fiche-bloc-details"]')).toContainText('Client fictif'); // l'identité vient de la table, pas de la vue en panne
  await page.evaluate(() => { window.__pannes.factures = false; });
  await fiche.locator('[data-action="reessayer-factures"]').click();
  await expect(fiche.locator('[data-role="bloc-factures-reliees"] tbody tr[data-facture]')).toHaveCount(3);
});

test('A3 (suite) chantier introuvable : la fiche le dit, la liste reste là', async ({ page }) => {
  await demarrer(page, { route: 'achatschantiers/chantier/inconnu' });
  await expect(page.locator('[data-role="chantier-introuvable"]')).toContainText('Ce chantier est introuvable');
  await expect(actif(page)).toHaveText('Chantier');
  await versLaListe(page);
});

test('A4 les chiffres de la fiche suivent la formule de la liste (exemple à 100 €)', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await enVueListe(page);
  // la liste : budget 100 €, part 60 %
  await expect(ligne(page, 'c1').locator('[data-role="budget"]')).toContainText(/100,00\s€/);
  await expect(ligne(page, 'c1').locator('[data-role="part"]')).toContainText('60');
  await ligne(page, 'c1').locator('td').nth(3).click();
  await attendreFiche(page);
  const resume = page.locator(`${FICHE_CH} [data-role="fiche-bloc-resume"]`);
  const texte = (await resume.innerText()).replace(/[  ]/g, ' ');
  expect(texte).toMatch(/Compté[\s\S]*60,00 €/);
  expect(texte).toMatch(/En attente[\s\S]*10,00 €/);
  expect(texte).toMatch(/Reste[\s\S]*40,00 €/);
  expect(texte).toMatch(/30,00 € si l’attente est comptée/); // 40 − 10
  expect(texte).toMatch(/60 ?%/);
  await expect(page.locator(`${FICHE_CH} [data-role="bloc-factures-reliees"] [data-role="bloc-resume"]`)).toContainText(/3 · dont 1 à valider \(10,00\s€\)/);
  await capture(page, 'A4-chiffres-exemple-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 520 } });
});

test('A5 une facture reliée s’ouvre en sous-onglet partagé', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const ligneFacture = page.locator(`${FICHE_CH} tbody tr[data-facture="a1"]`);
  await ligneFacture.locator('td').nth(2).click();
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible(); // la page Examiner du module Factures
  expect(await sousNoms(page)).toEqual(['Fiche chantier', 'FA-2026-0412']);
  expect(await noms(page)).toEqual([TITRE_CHANTIER]); // pas de second onglet
  expect(await hash(page)).toBe('#/achatsfactures/chantier/c1/a1');
  await capturerHaut(page, 'A5-sous-onglet-facture-ordinateur', 640);
  // retour à la fiche par le premier sous-onglet, puis la MÊME facture : toujours un seul sous-onglet de facture
  await page.locator(`${SOUS} [role="tab"]`).first().click();
  await expect(page.locator(`${FICHE_CH} [data-role="fiche"]`)).toBeVisible();
  await page.locator(`${FICHE_CH} tbody tr[data-facture="a1"]`).locator('td').nth(2).click();
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  expect(await sousNoms(page)).toEqual(['Fiche chantier', 'FA-2026-0412']);
  // une seconde facture : deux sous-onglets ; la croix de l'un ramène à la fiche
  await page.locator(`${SOUS} [role="tab"]`).first().click();
  await page.locator(`${FICHE_CH} tbody tr[data-facture="h9"]`).locator('td').nth(2).click();
  await expect(page.locator(`${SOUS} [role="tab"][aria-selected="true"]`)).toContainText('FA-2026-0300');
  expect(await sousNoms(page)).toEqual(['Fiche chantier', 'FA-2026-0412', 'FA-2026-0300']);
  await page.locator(`${SOUS} [data-role="fermer-sous-poste"]`).last().click(); // la croix du sous-onglet de la facture ouverte
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche chantier', 'FA-2026-0412']);
  expect(await noms(page)).toEqual([TITRE_CHANTIER]);
});

test('A6 le stylo du nom : la fiche et l’onglet se mettent à jour ; Archiver garde son geste', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  await expect(fiche.locator('[data-action="modifier-chantier"]')).toHaveCount(0);
  await fiche.locator('[data-action="modifier-champ"][data-champ="nom"]').click();
  await fiche.locator('input[data-champ="nom"]').fill('Villa Orvaline Sud');
  await page.screenshot({ path: `${DOSSIER}A6-modifier-ordinateur.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await fiche.locator('[data-action="enregistrer-fiche"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Chantier modifié' })).toBeVisible();
  await expect(fiche.locator('[data-role="fiche-titre"]')).toContainText('Villa Orvaline Sud');
  await expect(actif(page)).toHaveAttribute('title', 'Villa Orvaline Sud'); // le nom de l'onglet suit
  const envoyes = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/modifier_chantier').map((a) => a.corps));
  expect(envoyes).toEqual([{ id: 'c1', champs: { nom: 'Villa Orvaline Sud' } }]); // seul le champ changé part
  // Archiver : confirmation, puis « Annuler » pendant 8 s
  await fiche.locator('[data-action="menu-fiche"]').click();
  await page.getByRole('menuitem', { name: /Archiver/ }).click();
  await expect(page.locator('.voile-dialogue .dialogue')).toContainText(/Archiver/);
  await page.locator('.voile-dialogue .dialogue button.bouton-principal, .voile-dialogue .dialogue button[data-valeur="true"]').last().click();
  await expect(fiche.locator('[data-role="chantier-archive"]')).toBeVisible();
  await expect(page.locator('.toast').getByRole('button', { name: 'Annuler' })).toBeVisible();
  await page.locator('.toast').getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche.locator('[data-role="chantier-archive"]')).toHaveCount(0);
});

test('A6b « Réessayer » des factures est grisé pendant qu’une ligne est en saisie : ce qui est tapé reste', async ({ page }) => {
  await demarrer(page, { facturesEnPanne: true });
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  const reessayer = fiche.locator('[data-action="reessayer-factures"]');
  await expect(reessayer).toBeEnabled();
  await fiche.locator('[data-action="modifier-champ"][data-champ="client"]').click();
  await fiche.locator('input[data-champ="client"]').fill('Client en cours de frappe');
  await expect(reessayer).toBeDisabled();
  await capture(page, 'A6b-reessayer-grise-ordinateur');
  await expect(fiche.locator('input[data-champ="client"]')).toHaveValue('Client en cours de frappe');
  await fiche.locator('[data-action="annuler-fiche"]').click();
  await expect(reessayer).toBeEnabled();
});

test('A6c chantier au statut inconnu : le menu du stylo montre la valeur gardée, pas « En préparation »', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(() => { window.__chantiersFaux.find((x) => x.id === 'c1').statut = 'statut_inconnu'; });
  await versLaListe(page);
  await enVueListe(page);
  await ligne(page, 'c1').locator('td').nth(3).click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  await fiche.locator('[data-action="modifier-champ"][data-champ="statut"]').click();
  const menu = fiche.locator('select[data-champ="statut"]');
  await expect(menu).toHaveValue('statut_inconnu');
  await expect(menu.locator('option:checked')).toHaveText('statut_inconnu');
  await capture(page, 'A6c-statut-inconnu-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 640 } });
});

test('A7 la liste montre le niveau en mots à côté du pourcentage quand il est mauvais', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await enVueListe(page);
  await expect(ligne(page, 'c3').locator('[data-role="part"] [data-role="niveau-budget"]')).toHaveText('Budget dépassé');
  await expect(ligne(page, 'c3').locator('[data-role="part"]')).toContainText('110');
  await expect(ligne(page, 'c1').locator('[data-role="niveau-budget"]')).toHaveCount(0); // niveau « ok » : rien de plus
  await expect(ligne(page, 'c2').locator('[data-role="niveau-budget"]')).toHaveCount(0);
  await capture(page, 'A7-liste-niveau-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  // même mot sur la fiche
  await ligne(page, 'c3').locator('td').nth(3).click();
  await attendreFiche(page, 'Résidence Dé…');
  await expect(page.locator(`${FICHE_CH} [data-role="chiffres-cles"] [data-role="niveau-budget"]`)).toHaveText('Budget dépassé');
});

test('A8 le lien des factures sans chantier ouvre les factures', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c2').locator('.carte-titre').click();
  await attendreFiche(page, 'Atelier Sans…');
  const lien = page.locator(`${FICHE_CH} [data-action="factures-sans-chantier"]`);
  await expect(lien).toContainText('Voir les factures sans chantier');
  await capture(page, 'A8-sans-chantier-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 700 } });
  await lien.click();
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  await expect(actif(page)).toHaveCount(0); // une page : aucun onglet de liste
  expect(await hash(page)).toBe('#/achatsfactures/liste?tri=date&sens=desc&chantier=Chantier+non+affect%C3%A9'); // AM3 : le filtre demandé (Q6) s'écrit dans l'adresse de la liste
  expect(await noms(page)).toEqual([]); // la barre de la famille Fournisseurs : l'onglet du chantier y est CACHÉ, pas perdu
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await expect.poll(() => noms(page)).toContain('Atelier Sans…'); // de retour dans Chantiers : l'onglet du chantier est toujours là
});

// 22/12/2026 (relecture Fable de la PR 1311 : même ordre « réactiver puis relire » que la fiche facture) : pendant la relecture lente qui suit « Désarchiver »,
// le menu de la fiche ne propose jamais « Désarchiver » une seconde fois (état d'avant), et le geste ne part qu'une fois.
test('Q5b relecture lente après « Désarchiver » depuis la fiche : le menu ne repropose pas « Désarchiver » ; un seul geste envoyé', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.locator('[data-vue="archives"]').click();
  await ligne(page, 'c4').locator('td').nth(3).click();
  const fiche = page.locator(FICHE_CH);
  await expect(fiche.locator('[data-role="mention-archive"]')).toContainText('Chantier archivé');
  await page.evaluate(() => { window.__lenteurChantiers = 2500; });
  await fiche.locator('[data-action="menu-fiche"]').click();
  await page.getByRole('menuitem', { name: 'Désarchiver' }).click();
  await fiche.locator('[data-action="menu-fiche"]').click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  expect(await page.getByRole('menuitem').allInnerTexts()).not.toContain('Désarchiver');
  await page.keyboard.press('Escape');
  const gestes = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/modifier_chantier').map((a) => a.corps.champs));
  expect(gestes).toEqual([{ archive: false }]);
});

test('Q5 un chantier ARCHIVÉ s\'ouvre depuis les Archives : sa fiche dans l\'onglet, lecture seule, mention « Chantier archivé »', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.locator('[data-vue="archives"]').click();
  await expect(ligne(page, 'c4')).toBeVisible();
  await ligne(page, 'c4').locator('td').nth(3).click();
  await expect(actif(page)).toHaveAttribute('title', 'Ancien hangar');
  const fiche = page.locator(FICHE_CH);
  await expect(fiche.locator('[data-role="fiche"]')).toBeVisible();
  expect(await hash(page)).toBe('#/achatschantiers/chantier/c4');
  await expect(fiche.locator('[data-role="mention-archive"]')).toContainText('Chantier archivé');
  await expect(fiche.locator('[data-role="chantier-archive"]')).toBeVisible(); // la pastille « Archivé » reste
  await expect(fiche.locator('[data-action="modifier-champ"]')).toHaveCount(0); // lecture seule : aucun stylo
  await fiche.locator('[data-action="menu-fiche"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Désarchiver']); // seul geste possible
  await page.keyboard.press('Escape');
  await capture(page, 'Q5-chantier-archive-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 640 } });
  // Entrée sur la ligne d'une carte de la liste ouvre aussi (clavier)
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await page.locator('[data-vue="archives"]').click();
  await ligne(page, 'c4').focus();
  await page.keyboard.press('Enter');
  await expect(actif(page)).toHaveAttribute('title', 'Ancien hangar');
  expect(await noms(page)).toEqual(['Ancien hanga…']); // un seul onglet par chantier
});

test('Q6 « Voir les factures sans chantier » pose le filtre « Chantier non affecté » dans la liste : valeur dans « Filtres », pastille effaçable', async ({ page }) => {
  await demarrer(page, { a1Reliee: true });
  await versLaListe(page);
  await carte(page, 'c2').locator('.carte-titre').click();
  await attendreFiche(page, 'Atelier Sans…');
  await page.locator(`${FICHE_CH} [data-action="factures-sans-chantier"]`).click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  // le filtre est posé : la phrase de la liste le dit, la facture reliée (a1) n'y est plus, les autres y sont
  const phrase = page.locator('.zone-phrase');
  await expect(phrase).toContainText('Chantier non affecté');
  await expect(page.locator('tbody tr[data-facture="a1"]')).toHaveCount(0);
  await expect(page.locator('tbody tr[data-facture="a14"]')).toBeVisible();
  await capture(page, 'Q6-filtre-chantier-non-affecte-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  // la valeur est visible (cochée) dans la fenêtre « Filtres »
  await page.getByRole('button', { name: /Filtres/ }).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByLabel('Chantier non affecté')).toBeChecked();
  await page.keyboard.press('Escape');
  // la pastille s'efface : la facture reliée revient
  await phrase.getByRole('button', { name: /Chantier non affecté/ }).first().click();
  await expect(page.locator('tbody tr[data-facture="a1"]')).toBeVisible();
  await expect(phrase).not.toContainText('Chantier non affecté');
});

test('A9 repli sans coque et adresse du village inchangée', async ({ page }) => {
  await demarrer(page, { ancienne: true });
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  const fenetre = page.locator('.voile-dialogue .dialogue');
  await expect(fenetre).toContainText('Modifier le chantier');
  await expect(fenetre.locator('[data-role="chantier-chiffres"]')).toBeVisible(); // la fenêtre garde son bloc de chiffres
  expect(await noms(page)).toEqual([]); // aucun onglet de chantier
  await capture(page, 'A9-repli-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
  await page.keyboard.press('Escape');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
});

test('A9 (suite) l’adresse du village (liste/<id>) montre le seul chantier ; ni onglet piégé, ni onglet qui se rouvre', async ({ page }) => {
  await demarrer(page, { route: 'achatschantiers/liste/c1' });
  await expect(page.locator('tr.ligne-liste[data-chantier], article.carte-affaire[data-chantier]')).toHaveCount(1);
  await expect(page.locator('[data-chantier="c1"]').first()).toBeVisible();
  expect(await hash(page)).toBe('#/achatschantiers/liste/c1');
  await page.locator('[data-chantier="c1"]').first().click();
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_CHANTIER]);
  // le clic sur l'entrée de la liste au menu : la liste, pas la fiche
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await expect(page.locator('[data-chantier="c1"]').first()).toBeVisible();
  expect(await hash(page)).toMatch(/^#\/achatschantiers\/liste/);
  await onglets(page).filter({ hasText: TITRE_CHANTIER }).click();
  await attendreFiche(page);
  // la croix de l'onglet du chantier le ferme vraiment
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${CHANTIER}"]`).click();
  await expect(actif(page)).toHaveCount(0); // plus d'onglet : la dernière page affichée (la liste)
  await page.waitForTimeout(500);
  expect(await noms(page)).toEqual([]);
});

test('A9 (suite) état de la liste gardé : retour sur la liste, recherche et vue gardées, données relues', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await enVueListe(page);
  await page.getByLabel('Rechercher un chantier').fill('Villa');
  await expect(ligne(page, 'c3')).toHaveCount(0);
  const avant = await lectures(page, 'chantiers');
  await ligne(page, 'c1').locator('td').nth(3).click();
  await attendreFiche(page);
  await montrerEntree(page, 'achatschantiers/liste'); await ongletListe(page).click();
  await expect(ligne(page, 'c1')).toBeVisible();
  await expect(page.getByLabel('Rechercher un chantier')).toHaveValue('Villa'); // la recherche est gardée
  await expect(ligne(page, 'c3')).toHaveCount(0);
  await expect(page.locator('[data-vue="liste"]')).toHaveAttribute('aria-pressed', 'true'); // la vue aussi
  expect(await lectures(page, 'chantiers')).toBeGreaterThan(avant); // les données sont relues
});

test('A9 (suite) adresse de facture ouverte à froid : sous-onglets Fiche chantier + facture, onglet nommé d’après le chantier, la fiche s’ouvre, la croix ferme pour de bon', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/chantier/c1/a1', a1Reliee: true });
  await expect.poll(() => sousNoms(page)).toEqual(['Fiche chantier', 'FA-2026-0412']);
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible(); // la page Examiner de la facture
  await expect(actif(page)).toHaveAttribute('title', CHANTIER); // plus « Chantier » : le nom lu sur la facture
  expect(await hash(page)).toBe('#/achatsfactures/chantier/c1/a1');
  await page.locator(`${SOUS} [role="tab"]`).first().click(); // « Fiche chantier » : la fiche, pas un onglet piégé
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatschantiers/chantier/c1');
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${CHANTIER}"]`).click();
  await page.waitForTimeout(500);
  expect((await noms(page)).filter((n) => n === TITRE_CHANTIER)).toHaveLength(0); // fermé pour de bon : il ne se rouvre pas
});

test('A9 (suite) l’adresse achatsfactures/chantier/<id> sans facture mène à la fiche du chantier', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/chantier/c1' });
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatschantiers/chantier/c1');
});

test('A10 lisible en sombre et en clair', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await enVueListe(page);
  const theme = (nom) => page.evaluate((t) => { document.documentElement.dataset.theme = t; }, nom);
  const fonds = [];
  for (const nom of ['sombre', 'clair']) {
    await theme(nom);
    await expect(page.locator('html')).toHaveAttribute('data-theme', nom);
    await expect(ligne(page, 'c3').locator('[data-role="niveau-budget"]')).toBeVisible();
    fonds.push(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  }
  expect(fonds[0]).not.toBe(fonds[1]);
  await ligne(page, 'c3').locator('td').nth(3).click();
  await attendreFiche(page, 'Résidence Dé…');
  for (const nom of ['sombre', 'clair']) {
    await theme(nom);
    await expect(page.locator('html')).toHaveAttribute('data-theme', nom);
    await expect(page.locator(`${FICHE_CH} [data-role="chiffres-cles"] [data-role="niveau-budget"]`)).toBeVisible();
    await capture(page, `A10-${nom}-ordinateur`, { clip: { x: 0, y: 0, width: 1280, height: 640 } });
  }
});

// Menu de gauche allumé sur la chose parente (décision de Jérôme du 06/12/2026, Q4).
test('M2 l’onglet d’un chantier allume « Chantiers » au menu ; une facture ouverte dedans allume « Factures » (20/12/2026 : l’écran où l’on est)', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  await expect(entree(page, 'achatschantiers/liste')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/achatsfactures/chantier/c1/a1'; });
  await expect(page.locator('[data-action="rejeter"], [data-role="facture"]').first()).toBeVisible();
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatschantiers/liste')).not.toHaveAttribute('aria-current', 'page');
});

test('9 (A13) après défilement, fiche chantier : la première ligne des factures reliées reste entièrement visible sous les onglets collés', async ({ page }) => {
  await demarrer(page);
  await page.setViewportSize({ width: 1280, height: 360 });
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const bloc = page.locator(`${FICHE_CH} [data-role="bloc-factures-reliees"]`);
  await expect(bloc.locator('tbody tr[data-facture]')).toHaveCount(3);
  await premiereLigneSousLesOnglets(page, bloc.locator('table'), 'fiche chantier');
  await capture(page, 'A13-9-fiche-chantier', { clip: { x: 0, y: 0, width: 900, height: 700 } });
});

// AF2 (migration 103) : la fiche lit la PART du chantier d'une facture partagée (v_td_factures_chantiers). Facture inventée p4 de 100 € : 58 € sur ce chantier (le reste sur un autre chantier et en stock).
const PARTS_C1 = [
  { ...FACTURES[0] }, { ...FACTURES[1] },
  { facture_id: 'p4', chantier_id: 'c1', numero: 'FP-2026-0058', fournisseur_affiche: 'Bricolo Dépôt', statut: 'acceptee', montant_ht: 58, date_facture: '2026-09-12', date_ref: '2026-09-12', mois: '2026-09-01' },
];
const CHIFFRES_PARTS = CHIFFRES.map((x) => (x.chantier_id === 'c1' ? { ...x, accepte_ht: 98, reste_ht: 2, pct_budget_consomme: 98, niveau: 'a_surveiller' } : x));

test('AF2.19 fiche d’un chantier : une facture partagée montre la part du chantier (58 €), le total des mois égale « Accepté » du Résumé', async ({ page }) => {
  await demarrer(page, { parts: PARTS_C1, chiffres: CHIFFRES_PARTS });
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  const factures = fiche.locator('[data-role="bloc-factures-reliees"]');
  await expect(factures.locator('tbody tr[data-facture]')).toHaveCount(3);
  await expect(factures.locator('tbody tr[data-facture="p4"]')).toContainText(/58,00\s€/);
  const texte = (await fiche.locator('[data-role="fiche-bloc-resume"]').innerText()).replace(/[\u00a0\u202f]/g, ' ');
  expect(texte).toMatch(/Compté[\s\S]*98,00 €/);
  const depenses = fiche.locator('[data-role="bloc-depenses-par-mois"]');
  await expect(depenses.locator('[data-role="total-depense"]')).toHaveText(/^Total dépensé : 98,00\s€$/);
  await ouvrirBloc(page, 'bloc-depenses-par-mois');
  await expect(depenses.locator('[data-mois="2026-09"]')).toHaveAttribute('data-total', '58');
  expect(await lectures(page, 'parts')).toBeGreaterThan(0);
  expect(await lectures(page, 'factures')).toBe(0); // la vue d'avant n'est pas relue
  await capture(page, 'AF2-19-fiche-chantier-partagee', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
});

test('AF2.19 (suite) repli : base sans la nouvelle vue (404) : la fiche d’aujourd’hui, sans message d’erreur', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await carte(page, 'c1').locator('.carte-titre').click();
  await attendreFiche(page);
  const fiche = page.locator(FICHE_CH);
  const factures = fiche.locator('[data-role="bloc-factures-reliees"]');
  await expect(factures.locator('[data-role="bloc-resume"]')).toContainText(/3 · dont 1 à valider \(10,00\s€\)/);
  await expect(fiche.locator('[data-role="bloc-depenses-par-mois"] [data-role="total-depense"]')).toHaveText(/^Total dépensé : 60,00\s€$/);
  await expect(fiche).not.toContainText('n’ont pas pu être lues');
  expect(await lectures(page, 'factures')).toBeGreaterThan(0);
  await capture(page, 'AF2-19-repli', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
});
