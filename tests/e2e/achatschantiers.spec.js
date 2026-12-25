// Module Achats « Chantiers » (24/11/2026, PR 6) : un test par critère (le nom commence par son numéro). Aucun appel réseau réel : la base et le webhook sont un faux réseau
// posé par le crochet de test `window.__accesBase` (émulateurs seulement, voir js/os/acces-base.js), qui garde ses données en mémoire dans la page.
//  C1 Kanban (4 colonnes, totaux, part du budget) ; C2 vue Liste, recherche, tri, filtres ; C3 créer ; C4 modifier + chiffres du budget (seul le champ changé part) ;
//  C5 archiver (confirmation, « Annuler » 8 s), Archives, désarchiver ; C6 étoile (favori) ; C7 cas vide ; C8 cas d'erreur + « Réessayer » ; C9 export ;
//  C10 connexion non réglée ; C11 refus du serveur dans la fenêtre ; C12 Réglages > Achats > Sauvegarde des chantiers ; C13 pas de défilement horizontal.
// Captures dans tests/e2e/captures/achatschantiers/ (non commitées), une par état, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, attendreCalme, estTelephone, ouvrirSectionReglages, basculerThemeParMenu, cocherFiltre } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatschantiers/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });
const ROUTE = 'achatschantiers/liste';

const CHANTIERS = [
  { id: 'c1', nom: 'Villa Dupont', code: 'CH-0001', client: 'Dupont', statut: 'en_cours', archive: false, adresse: '12 rue des Lilas, 83560 Vinon-sur-Verdon', budget_ht: 100000, date_debut: '2026-03-01', date_fin_prevue: '2026-09-30', date_fin_reelle: null },
  { id: 'c2', nom: 'Atelier Martin', code: 'CH-0002', client: 'Martin', statut: 'en_preparation', archive: false, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
  { id: 'c3', nom: 'Résidence Les Pins', code: 'CH-0003', client: 'Durand', statut: 'termine', archive: false, adresse: 'Quartier des Pins, Manosque', budget_ht: 50000, date_debut: '2025-01-10', date_fin_prevue: '2025-06-30', date_fin_reelle: '2025-07-04' },
  { id: 'c4', nom: 'Ancien hangar', code: 'CH-0004', client: null, statut: 'suspendu', archive: true, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
];
const CHIFFRES = [
  { chantier_id: 'c1', budget_ht: 100000, budget_renseigne: true, accepte_ht: 42500, en_attente_ht: 10000, reste_ht: 57500, pct_budget_consomme: 42.5, niveau: 'ok' },
  { chantier_id: 'c2', budget_ht: 0, budget_renseigne: false, accepte_ht: 0, en_attente_ht: 0, reste_ht: 0, pct_budget_consomme: null, niveau: 'budget_non_renseigne' },
];

/**
 * Faux réseau + badge simulé, posés AVANT le chargement de la page. `options` : { chantiers, chiffres, favoris, lectureEnPanne, refus }.
 * Les appels reçus sont gardés dans window.__appels ; les données vivent dans window.__faux (les actions les modifient comme le ferait n8n).
 */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__chantiersAncienne = true; }); // ces tests décrivent la fenêtre « Modifier » (repli sans onglets)
  await page.addInitScript(({ chantiers, chiffres, favoris, lectureEnPanne, refus, chiffresEnPanne }) => {
    const faux = { chantiers: structuredClone(chantiers), chiffres, favoris: [...favoris], lectureEnPanne, refus, chiffresEnPanne };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      // PR A1 (29/11/2026) : les gestes des Achats passent par la porte (POST /action/<nom>, sans ticket ni webhook). Le faux réseau leur applique la règle de
      // l'ancien webhook (appel interne, jamais noté dans __appels) et rend un refus sous la forme de la porte ({ code, message }).
      const geste = /^\/action\/(refuser_facture|rejeter_facture|annuler_rejet_facture|rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.exec(u.pathname);
      if (geste && init.method === 'POST' && !init.interne) {
        const decision = { refuser_facture: 'refuser', rejeter_facture: 'refuser' }[geste[1]]; // spec 10 (PR 10c) : le rejet joue l'ancien refus ; son annulation, la réouverture
        const ancien = decision ? ['/validation', geste[1] === 'rejeter_facture' ? { facture_id: corps.facture_id, decision, motif: corps.phrase || corps.motif_type } : { ...corps, decision }]
          : ['/actions', geste[1] === 'annuler_rejet_facture' ? { facture_id: corps.facture_id, motif: corps.phrase, action: 'rouvrir' } : { ...corps, action: geste[1] === 'rouvrir_facture' ? 'rouvrir' : geste[1] }];
        const r = await fetchImpl(`${u.origin}${ancien[0]}`, { method: 'POST', body: JSON.stringify(ancien[1]), interne: true });
        if (r.ok) return r;
        const j = await r.json().catch(() => ({}));
        return rep({ code: j.code ?? 'refus_essai', message: j.erreur ?? j.message ?? (j.code === 'deja_traitee' ? 'Cette facture a déjà été traitée.' : 'Refusé.') }, r.status);
      }
      if (u.pathname === '/rest/v1/chantiers') {
        if (faux.lectureEnPanne) return rep({ message: 'panne' }, 500);
        if (faux.retardProchaineLecture) { // la PROCHAINE lecture garde l'état d'aujourd'hui et ne répond que quand le test la libère
          faux.retardProchaineLecture = false;
          const instantane = structuredClone(faux.chantiers);
          await new Promise((r) => { window.__liberer = r; });
          return rep(instantane, 200, { 'Content-Range': `0-${Math.max(0, instantane.length - 1)}/${instantane.length}` });
        }
        return rep(faux.chantiers, 200, { 'Content-Range': `0-${Math.max(0, faux.chantiers.length - 1)}/${faux.chantiers.length}` });
      }
      if (u.pathname === '/rest/v1/v_td_chantiers') {
        if (faux.chiffresEnPanne) return rep({ message: 'panne' }, 500);
      }
      if (u.pathname === '/rest/v1/v_td_chantiers') return rep(faux.chiffres, 200, { 'Content-Range': `0-${Math.max(0, faux.chiffres.length - 1)}/${faux.chiffres.length}` });
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep(faux.favoris);
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        const i = faux.favoris.findIndex((f) => f.genre === corps.p_genre && f.cle === corps.p_cle);
        if (i >= 0) { faux.favoris.splice(i, 1); return rep(false); }
        faux.favoris.push({ genre: corps.p_genre, cle: corps.p_cle });
        return rep(true);
      }
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      if (u.pathname === '/actions') {
        if (faux.refus) return rep({ ok: false, code: 'refus_essai', message: faux.refus }, 400);
        if (corps.action === 'creer_chantier') {
          const n = faux.chantiers.length + 1;
          faux.chantiers.push({ id: `c${n}`, code: corps.code ?? `CH-000${n}`, client: null, adresse: null, budget_ht: 0, date_debut: null, date_fin_prevue: null, date_fin_reelle: null, archive: false, ...corps });
          return rep({ ok: true, chantier_id: `c${n}` });
        }
        if (corps.action === 'modifier_chantier') {
          const c = faux.chantiers.find((x) => x.id === corps.id);
          Object.assign(c, corps.champs);
          return rep({ ok: true });
        }
      }
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { chantiers: CHANTIERS, chiffres: CHIFFRES, favoris: [], lectureEnPanne: false, refus: '', chiffresEnPanne: false, ...options });
}
const appels = (page) => page.evaluate(() => window.__appels);
/** PR A1 : les gestes partis par la porte (POST /action/<nom>), remis sous la forme de l'ancien webhook (`decision` ou `action` ajouté) pour comparer aux corps d'avant. */
const decisionsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/refuser_facture$/.test(a.chemin)).map((a) => ({ ...a.corps, decision: 'refuser' })));
const gestesPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.test(a.chemin))
  .map((a) => ({ ...a.corps, action: a.chemin === '/action/rouvrir_facture' ? 'rouvrir' : a.chemin.slice('/action/'.length) })));
/** PR A1 : les écritures des chantiers partent par la porte (/action/creer_chantier, /action/modifier_chantier), plus jamais par le webhook « actions ». */
const appelsActions = async (page) => { const w = (await appels(page)).filter((a) => a.chemin === '/actions'); if (w.length) throw new Error('A1-11 : appel au webhook « actions »'); return gestesPorte(page); };
async function ouvrir(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Chantiers', level: 1 })).toBeVisible();
}
const colonne = (page, statut) => page.locator(`[data-colonne="${statut}"]`);
const carte = (page, id) => page.locator(`article[data-chantier="${id}"]`);
const champ = (page, cle) => page.locator(`[data-role="formulaire-chantier"] [data-champ="${cle}"]`);

test('C1 le Kanban a les quatre colonnes avec leurs chantiers, les totaux de budget et la part du budget consommé', async ({ page }, info) => {
  await ouvrir(page);
  await expect(page.locator('[data-colonne]')).toHaveCount(4);
  await expect(colonne(page, 'en_cours').locator('article')).toHaveCount(1);
  await expect(colonne(page, 'en_preparation').locator('.colonne-totaux')).toHaveText('1 chantier · budget non renseigné'); // Q65-2b : plus de « — » muet
  await expect(colonne(page, 'en_cours').locator('.colonne-totaux')).toContainText('100 000,00');
  await expect(colonne(page, 'suspendu').locator('.colonne-vide')).toHaveText('Aucun chantier');
  await expect(carte(page, 'c1')).toContainText('Villa Dupont · Vinon-sur-Verdon');
  await expect(carte(page, 'c1').locator('[data-valeur="part-budget"]')).toContainText('42,5 % du budget');
  await expect(carte(page, 'c2').locator('[data-valeur="part-budget"]')).toHaveCount(0); // budget non renseigné : jamais « 0 % »
  await expect(carte(page, 'c4')).toHaveCount(0); // archivé : pas dans le Kanban
  await expect(page.locator('.compteur-liste')).toHaveText('3 chantiers');
  await capturer(page, info, 'C1-kanban');
});

test('C2 vue Liste : le tableau, la recherche sans accents, le tri par budget et le filtre par statut', async ({ page }, info) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-chantier]')).toHaveCount(3);
  await page.getByLabel('Rechercher un chantier').fill('residence');
  await expect(page.locator('tr[data-chantier]')).toHaveCount(1);
  await expect(page.locator('.compteur-liste')).toHaveText('1 sur 3 chantiers');
  await page.getByLabel('Rechercher un chantier').fill('');
  await page.getByLabel('Trier par').selectOption('budget');
  await expect(page.locator('tr[data-chantier]').first()).toHaveAttribute('data-chantier', 'c1'); // 100 000 d'abord, le budget vide en dernier
  await expect(page.locator('tr[data-chantier]').last()).toHaveAttribute('data-chantier', 'c2');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.locator('[data-cle="statuts"][data-valeur="termine"]'));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-chantier]')).toHaveCount(1);
  await expect(page.locator('.pastille-filtre')).toContainText('Statut : Terminé');
  await capturer(page, info, 'C2-liste-filtree');
});

test('C3 bis « + Chantier » : fenêtre ouverte, le bouton ne reste pas « occupé » (pas de faux « Pas de réponse »)', async ({ page }) => {
  await ouvrir(page);
  const bouton = page.locator('[data-action="nouveau-chantier"]');
  await bouton.click();
  await expect(champ(page, 'nom')).toBeVisible();
  await expect(bouton).not.toHaveAttribute('aria-busy', 'true');
  await expect(bouton).toBeEnabled();
});

test('A1-11 C3 « + Chantier » : le formulaire envoie les champs remplis à l\'action « creer_chantier », puis la liste est relue', async ({ page }, info) => {
  await ouvrir(page);
  await page.locator('[data-action="nouveau-chantier"]').click();
  await expect(page.locator('[data-action="enregistrer-chantier"]')).toBeDisabled(); // nom vide
  await champ(page, 'nom').fill('Maison Bernard');
  await champ(page, 'budget_ht').fill('12 500,50');
  await champ(page, 'client').fill('Bernard');
  await capturer(page, info, 'C3-nouveau');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier créé');
  await expect(page.locator('article[data-chantier="c5"]')).toContainText('Maison Bernard');
  expect(await appelsActions(page)).toEqual([{ nom: 'Maison Bernard', statut: 'en_preparation', client: 'Bernard', budget_ht: 12500.5, action: 'creer_chantier' }]);
});

// A42 (29/11/2026) : le champ « Client » propose, dès 3 lettres, les clients déjà écrits sur les autres chantiers (CONTIENT, accents et majuscules ignorés, sans doublons) ;
// un nouveau nom se tape librement. Les noms de clients sont inventés.
const CHANTIERS_A42 = [
  ...CHANTIERS,
  { ...CHANTIERS[1], id: 'c5', nom: 'Logements du Parc', code: 'CH-0005', client: 'Provence Habitat' },
  { ...CHANTIERS[1], id: 'c6', nom: 'Bureaux du Port', code: 'CH-0006', client: 'Société PROVENÇALE' },
  { ...CHANTIERS[1], id: 'c7', nom: 'Logements du Lac', code: 'CH-0007', client: 'provence habitat' },
];
const suggestionsClient = (page) => page.locator('[data-role="formulaire-chantier"] .suggestions:not([hidden]) [role="option"]');

test('A42-1 A42-2 « + Chantier » : sous 3 lettres aucune suggestion ; « pro » propose les deux clients existants une seule fois ; le choix est enregistré', async ({ page }, info) => {
  await ouvrir(page, { chantiers: CHANTIERS_A42 });
  await page.locator('[data-action="nouveau-chantier"]').click();
  await champ(page, 'nom').fill('Maison fictive');
  await champ(page, 'client').pressSequentially('pr');
  await expect(suggestionsClient(page)).toHaveCount(0);
  await champ(page, 'client').pressSequentially('o');
  await expect(suggestionsClient(page)).toHaveText(['Provence Habitat', 'Société PROVENÇALE']);
  await capturer(page, info, 'A42-suggestions-client');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await suggestionsClient(page).filter({ hasText: 'Société PROVENÇALE' }).click();
  await expect(champ(page, 'client')).toHaveValue('Société PROVENÇALE');
  await expect(suggestionsClient(page)).toHaveCount(0);
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier créé');
  expect(await appelsActions(page)).toEqual([{ nom: 'Maison fictive', statut: 'en_preparation', client: 'Société PROVENÇALE', action: 'creer_chantier' }]);
});

test('A42-3 « Modifier » : un nouveau nom de client tapé est enregistré tel quel, même quand des suggestions se sont affichées', async ({ page }, info) => {
  await ouvrir(page, { chantiers: CHANTIERS_A42 });
  await carte(page, 'c1').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(champ(page, 'client')).toHaveValue('Dupont');
  await champ(page, 'client').fill('Provence');
  await expect(suggestionsClient(page)).toHaveText(['Provence Habitat']); // « provencale » ne contient pas « provence »
  await champ(page, 'client').pressSequentially(' Rénovation fictive');
  await expect(suggestionsClient(page)).toHaveCount(0); // aucun client existant ne contient ce texte
  await capturer(page, info, 'A42-nouveau-client');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier modifié');
  expect(await appelsActions(page)).toEqual([{ id: 'c1', champs: { client: 'Provence Rénovation fictive' }, action: 'modifier_chantier' }]);
});

test('C4 modifier : les chiffres du budget (base) sont montrés, et seul le champ changé est envoyé', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'c1').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  const chiffres = page.locator('[data-role="chantier-chiffres"]');
  await expect(chiffres).toHaveAttribute('data-etat', 'ok');
  await expect(chiffres.locator('[data-chiffre="accepte"]')).toContainText('42 500,00');
  await expect(chiffres.locator('[data-chiffre="reste"]')).toContainText('57 500,00');
  await expect(chiffres.locator('[data-chiffre="pct"]')).toContainText('42,5 %');
  await capturer(page, info, 'C4-modifier');
  await champ(page, 'nom').fill('Villa Dupont (phase 2)');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier modifié');
  expect(await appelsActions(page)).toEqual([{ id: 'c1', champs: { nom: 'Villa Dupont (phase 2)' }, action: 'modifier_chantier' }]);
  await expect(carte(page, 'c1')).toContainText('Villa Dupont (phase 2)');
});

// A40 (décision de Jérôme du 29/11/2026) : le code d'un chantier est donné par la base et ne se modifie jamais ; la case est grise, en lecture seule.
const enGris = (loc) => loc.evaluate((e) => {
  const s = getComputedStyle(e);
  const nom = getComputedStyle(document.querySelector('[data-role="formulaire-chantier"] [data-champ="nom"]'));
  return s.color !== nom.color && s.backgroundColor !== nom.backgroundColor;
});
// Décision prise seul (à confirmer par Jérôme) : à la création, le code reste saisissable et facultatif ; seule la modification après création est interdite.
test('A40-3 création : la case Code est visible et saisissable (« Code (facultatif, ne pourra plus être changé) ») ; vide, aucun code n\'est envoyé', async ({ page }, info) => {
  await ouvrir(page);
  await page.locator('[data-action="nouveau-chantier"]').click();
  const code = champ(page, 'code');
  await expect(code).toBeVisible();
  await expect(code).toBeEditable();
  await expect(code).toHaveValue('');
  await expect(page.locator('[data-role="formulaire-chantier"] label:has([data-champ="code"]) .etiquette')).toContainText('Code (facultatif, ne pourra plus être changé)');
  await expect(page.locator('[data-role="chantier-code"]')).toHaveCount(0); // pas de case grise à la création
  await champ(page, 'nom').fill('Maison Code');
  await capturer(page, info, 'A40-3-creation-code');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier créé');
  expect(await appelsActions(page)).toEqual([{ nom: 'Maison Code', statut: 'en_preparation', action: 'creer_chantier' }]);
});

test('A40-3 bis création : un code tapé à la création est envoyé à creer_chantier', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="nouveau-chantier"]').click();
  await champ(page, 'nom').fill('Maison Code Choisi');
  await champ(page, 'code').fill(' MON-CODE ');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier créé');
  expect(await appelsActions(page)).toEqual([{ nom: 'Maison Code Choisi', statut: 'en_preparation', code: 'MON-CODE', action: 'creer_chantier' }]);
});

test('A40-4 modification : le code s\'affiche en gris, en lecture seule, et n\'est jamais envoyé', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'c1').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  const code = champ(page, 'code');
  await expect(code).toHaveValue('CH-0001');
  await expect(code).not.toBeEditable();
  expect(await enGris(code)).toBe(true);
  await capturer(page, info, 'A40-4-modification-code');
  // Même en forçant la valeur de la case (outil de développement), rien ne part : la case n'est reliée à aucune saisie.
  await code.evaluate((e) => { e.value = 'CH-9999'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await champ(page, 'client').fill('Dupont et fils');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Chantier modifié');
  expect(await appelsActions(page)).toEqual([{ id: 'c1', champs: { client: 'Dupont et fils' }, action: 'modifier_chantier' }]);
});

test('C4 un chantier dont la ligne de chiffres manque : le bloc des chiffres reste (cinq lignes « – ⓘ »), et rien n\'est envoyé si rien n\'a changé', async ({ page }) => {
  await ouvrir(page);
  await carte(page, 'c3').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(page.locator('[data-role="chantier-chiffres"]')).toHaveAttribute('data-etat', 'absent');
  await expect(page.locator('[data-role="chantier-chiffres"] [data-chiffre] [data-role="donnee-manquante"]')).toHaveCount(5);
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('.toast')).toContainText('Aucune modification');
  expect(await appelsActions(page)).toEqual([]);
});

test('C5 archiver : confirmation, puis « Annuler » ; le chantier passe dans Archives ; désarchiver le remet', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'c2').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await expect(page.getByRole('dialog')).toContainText('Archiver ce chantier ?');
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('.toast')).toContainText('Chantier archivé');
  await expect(carte(page, 'c2')).toHaveCount(0);
  await capturer(page, info, 'C5-archive-annuler');
  await page.locator('[data-action="toast-action"]').click(); // « Annuler »
  await expect(carte(page, 'c2')).toBeVisible();
  // Archiver pour de bon, puis le retrouver dans Archives et le désarchiver (sans confirmation).
  await carte(page, 'c2').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(carte(page, 'c2')).toHaveCount(0);
  await page.getByRole('button', { name: 'Archives' }).click();
  await expect(page.locator('.compteur-liste')).toHaveText('2 chantiers archivés');
  await expect(page.locator('tr[data-chantier="c4"]')).toBeVisible();
  await capturer(page, info, 'C5-archives');
  await page.locator('tr[data-chantier="c4"] [data-action="menu-chantier"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Désarchiver']); // un archivé ne se modifie pas
  await page.getByRole('menuitem', { name: 'Désarchiver' }).click();
  await expect(page.locator('.toast').last()).toContainText('Chantier désarchivé');
  await expect(page.locator('tr[data-chantier="c4"]')).toHaveCount(0);
  const actions = await appelsActions(page);
  expect(actions.map((a) => a.champs)).toEqual([{ archive: true }, { archive: false }, { archive: true }, { archive: false }]);
});

test('C6 l\'étoile met un chantier en favori tout de suite et le retient (genre « chantier » seulement)', async ({ page }, info) => {
  await ouvrir(page, { favoris: [{ genre: 'chantier', cle: 'c3' }, { genre: 'entreprise', cle: 'e9' }] });
  await expect(carte(page, 'c3').locator('.bouton-etoile')).toHaveClass(/est-favori/);
  await expect(carte(page, 'c1').locator('.bouton-etoile')).not.toHaveClass(/est-favori/);
  await carte(page, 'c1').locator('[data-action="basculer-favori"]').click();
  await expect(carte(page, 'c1').locator('.bouton-etoile')).toHaveClass(/est-favori/);
  await expect(carte(page, 'c1').locator('.bouton-etoile')).toHaveAttribute('aria-label', /Retirer .* des favoris/);
  const bascules = (await appels(page)).filter((a) => a.chemin === '/rest/v1/rpc/basculer_favori_os');
  expect(bascules.map((b) => b.corps)).toEqual([{ p_genre: 'chantier', p_cle: 'c1' }]);
  await capturer(page, info, 'C6-favori');
});

test('C7 cas vide : aucun chantier, le message et « + Chantier » actif ; export grisé', async ({ page }, info) => {
  await ouvrir(page, { chantiers: [] });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun chantier pour l’instant');
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeEnabled();
  await expect(page.locator('[data-action="exporter-chantiers"]')).toBeDisabled();
  await capturer(page, info, 'C7-vide');
});

test('C8 cas d\'erreur : la lecture des chantiers échoue ; message clair et « Réessayer » qui relance', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture du faux réseau échoue exprès (erreur 500)' });
  await ouvrir(page, { lectureEnPanne: true });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger les chantiers');
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeDisabled();
  await capturer(page, info, 'C8-erreur');
  await page.evaluate(() => { window.__faux.lectureEnPanne = false; });
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(carte(page, 'c1')).toBeVisible();
});

test('C9 export : le fichier part avec le nom du jour et ne contient que ce qui est affiché', async ({ page }) => {
  await ouvrir(page);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-chantiers"]').click()]);
  expect(fichier.suggestedFilename()).toMatch(/^chantiers-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await (await import('node:fs/promises')).readFile(await fichier.path(), 'utf8');
  expect(texte).toContain('Villa Dupont');
  expect(texte).toContain('Atelier Martin');
  expect(texte).not.toContain('Ancien hangar'); // archivé : pas dans la vue affichée
  expect(texte.split('\r\n')[0]).toContain('Code;Nom;Client;Statut;Budget HT');
  // N3-A, cas 3 tranché par Jérôme (02/12/2026) : valeur manquante = colonne vide, et la raison en toutes lettres dans la colonne « Remarque », la dernière.
  expect(texte.split('\r\n')[0].endsWith(';Archivé;Remarque')).toBe(true);
  const sansBudget = texte.split('\r\n').find((l) => l.includes('Atelier Martin'));
  expect(sansBudget).toBe('CH-0002;Atelier Martin;Martin;En préparation;;;;;;Non;"Budget non renseigné ; Date de début non renseignée ; Date de fin prévue non renseignée"');
  expect(texte.split('\r\n').find((l) => l.includes('Villa Dupont')).endsWith(';Non;')).toBe(true); // rien ne manque : remarque vide
});

test('C10 connexion non réglée : l\'écran le dit avec le lien vers Réglages (aucune lecture tentée)', async ({ page }, info) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('[data-role="achats-etat-texte"]')).toHaveText('Connexion à la base non réglée : Réglages > Connexion à la base');
  await expect(page.locator('[data-action="nouveau-chantier"]')).toBeDisabled();
  await capturer(page, info, 'C10-non-regle');
});

test('C11 le serveur refuse l\'écriture : son message est montré dans la fenêtre, qui reste ouverte', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux webhook refuse exprès (erreur 400)' });
  await ouvrir(page, { refus: 'Ce chantier existe déjà.' });
  await page.locator('[data-action="nouveau-chantier"]').click();
  await champ(page, 'nom').fill('Doublon');
  await page.locator('[data-action="enregistrer-chantier"]').click();
  await expect(page.locator('[data-role="chantier-erreur"]')).toBeVisible();
  await expect(page.locator('[data-role="chantier-erreur"]')).not.toBeEmpty();
  await expect(page.getByRole('dialog')).toBeVisible();
  await capturer(page, info, 'C11-refus');
});

test('C12 Réglages > Achats > Sauvegarde des chantiers : un bouton d\'export de toutes les données', async ({ page }, info) => {
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click(); // depuis le 26/11/2026, la sauvegarde de chaque module est repliée sous « Sauvegardes séparées »
  await expect(page.locator('#reglages-export-achatschantiers')).toBeVisible();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-chantiers-tous"]').click()]);
  expect(fichier.suggestedFilename()).toMatch(/^chantiers-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await (await import('node:fs/promises')).readFile(await fichier.path(), 'utf8');
  expect(texte).toContain('Ancien hangar'); // l'export des Réglages prend TOUT, archivés compris
  await capturer(page, info, 'C12-reglages');
});

test('C13 pas de défilement horizontal, dans les trois vues', async ({ page }) => {
  await ouvrir(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-chantier]').first()).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.getByRole('button', { name: 'Archives' }).click();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  // A39 partie 2 : au téléphone, les en-têtes restent (rangée de pastilles qui trient et filtrent), sans défilement horizontal de la page.
  if (estTelephone(page)) {
    await page.getByRole('button', { name: 'Liste' }).click();
    await expect(page.locator('.tableau-chantiers thead [data-tri="budget"]')).toBeVisible();
  }
});

async function modifierNom(page, id, nom) {
  await carte(page, id).locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await champ(page, 'nom').fill(nom);
  await page.locator('[data-action="enregistrer-chantier"]').click();
}

test('C14 une lecture lente et ancienne ne remplace pas une lecture plus récente (réponse tardive ignorée)', async ({ page }) => {
  await ouvrir(page);
  await expect(carte(page, 'c1')).toBeVisible(); // la première lecture est finie : le retard ne touchera que la relecture suivante
  await page.evaluate(() => { window.__faux.retardProchaineLecture = true; });
  await modifierNom(page, 'c1', 'Premier nom'); // sa relecture reste en attente, avec « Premier nom »
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Chantier modifié' })).toBeVisible();
  await page.waitForFunction(() => !document.querySelector('dialog[open], .dialogue-fond, [role="dialog"]'));
  await modifierNom(page, 'c1', 'Second nom'); // sa relecture répond tout de suite
  await expect(carte(page, 'c1')).toContainText('Second nom');
  await page.evaluate(() => window.__liberer()); // la vieille réponse arrive enfin
  await page.waitForTimeout(300);
  await expect(carte(page, 'c1')).toContainText('Second nom');
  await expect(carte(page, 'c1')).not.toContainText('Premier nom');
});

test('C15 relecture silencieuse : si la vue des chiffres échoue, les chiffres déjà affichés restent', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des chiffres échoue exprès (erreur 500)' });
  await ouvrir(page);
  await expect(carte(page, 'c1').locator('[data-valeur="part-budget"]')).toContainText('42,5 %');
  await page.evaluate(() => { window.__faux.chiffresEnPanne = true; });
  await modifierNom(page, 'c1', 'Nom bis');
  await expect(carte(page, 'c1')).toContainText('Nom bis');
  await expect(carte(page, 'c1').locator('[data-valeur="part-budget"]')).toContainText('42,5 %'); // gardés
  await carte(page, 'c1').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(page.locator('[data-role="chantier-chiffres"]')).toHaveAttribute('data-etat', 'ok');
});

// A36 (règle « fiche = vue table » de Jérôme du 29/11/2026) : en vue Liste, cliquer une ligne ouvre la même fiche qu'une carte du Kanban ;
// le menu « … » et l'étoile de la ligne ne l'ouvrent pas ; Entrée sur la ligne qui a le focus l'ouvre aussi ; un chantier archivé n'ouvre rien.
test('A36-1 vue Liste : un clic sur la ligne ouvre la fiche du chantier, un clic sur son menu ne l\'ouvre pas, Entrée l\'ouvre au clavier', async ({ page }, info) => {
  await ouvrir(page, { favoris: [] });
  await page.getByRole('button', { name: 'Liste' }).click();
  const ligne = page.locator('tr[data-chantier="c1"]');
  await expect(ligne).toBeVisible();
  await capturer(page, info, 'A36-1-liste');
  // Le menu de la ligne : ses actions, jamais la fiche.
  await ligne.locator('[data-action="menu-chantier"]').click();
  await expect(page.getByRole('menuitem', { name: 'Modifier' })).toBeVisible();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  // L'étoile non plus.
  await ligne.locator('[data-action="basculer-favori"]').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  // Un clic sur la ligne (le nom) : la même fiche que la carte du Kanban, avec ses chiffres.
  await ligne.locator('.cellule-nom').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toBeVisible();
  await expect(champ(page, 'nom')).toHaveValue('Villa Dupont');
  await expect(page.locator('[data-role="chantier-chiffres"]')).toHaveAttribute('data-etat', 'ok');
  await capturer(page, info, 'A36-1-fiche-depuis-liste');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  // Au clavier : Entrée sur la ligne qui a le focus.
  await page.locator('tr[data-chantier="c3"]').focus();
  await page.keyboard.press('Enter');
  await expect(champ(page, 'nom')).toHaveValue('Résidence Les Pins');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  // Archives : la ligne d'un chantier archivé n'ouvre rien (il ne se modifie pas).
  await page.getByRole('button', { name: 'Archives' }).click();
  await page.locator('tr[data-chantier="c4"] .cellule-nom').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(await appelsActions(page)).toEqual([]);
});

// ---------------------------------------------------------------- A39 partie 2 (30/11/2026) : l'écran Chantiers en « vue table », comme Factures (PR 829) :
// une ligne par chantier ; chaque colonne se filtre selon son type dans « Filtres » (un groupe par colonne, dans l'ordre des colonnes) ; l'entonnoir de l'en-tête ouvre
// son groupe et devient coloré quand la colonne est filtrée ; chaque colonne se trie (second clic : sens inverse) ; la ligne ouvre la fenêtre du chantier ;
// le filtre suit l'utilisateur d'une vue à l'autre (Kanban : colonnes exclues vides, « Cachées par le filtre Statut. »).
const entonnoir = (page, col) => page.locator(`[data-action="filtrer-colonne"][data-colonne="${col}"]`);
const fenetre = (page) => page.getByRole('dialog');
const appliquer = (page) => fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
const lignes = (page) => page.locator('tr[data-chantier]');
async function enListe(page) {
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(lignes(page)).toHaveCount(3);
}

test('A39-2-1 une ligne par chantier, avec une colonne par information', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  const colonnes = await page.locator('thead th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne));
  expect(colonnes).toEqual(['code', 'nom', 'statut', 'budget', 'part', 'debut', 'fin']);
  for (const col of colonnes) await expect(entonnoir(page, col)).toBeAttached();
  await expect(page.locator('tr[data-chantier="c1"] td.col-code')).toHaveText('CH-0001');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A39-2-1-une-ligne-par-chantier');
});

test('A39-2-2 « Filtres » : un groupe par colonne, dans l\'ordre, chacun du bon type ; l\'entonnoir ouvre son groupe et devient coloré', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await page.locator('[data-action="filtres"]').click();
  const groupes = await fenetre(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => `${e.dataset.groupe}:${e.dataset.type}`));
  expect(groupes).toEqual(['favoris:valeurs', 'code:contient', 'nom:contient', 'client:contient', 'statut:valeurs', 'budget:montant', 'part:montant', 'debut:date', 'fin:date']);
  await expect(fenetre(page).locator('[data-groupe="statut"] .liste-a-cases')).toHaveCount(1); // 4 valeurs (plus de 3) : liste déroulante à cases
  await expect(fenetre(page).locator('[data-groupe="statut"] input[type="checkbox"]')).toHaveCount(4);
  await expect(fenetre(page).locator('[data-groupe="part"] .filtre-unite').first()).toHaveText('%');
  await capturer(page, info, 'A39-2-2-filtres-par-colonne');
  await page.keyboard.press('Escape');
  await expect(fenetre(page)).toHaveCount(0);
  // Code : contient.
  await expect(entonnoir(page, 'code')).toHaveAttribute('data-filtree', 'non');
  await entonnoir(page, 'code').click();
  await expect(fenetre(page).getByLabel('Code : contient')).toBeFocused();
  await fenetre(page).getByLabel('Code : contient').fill('0003');
  await appliquer(page);
  await expect(lignes(page)).toHaveCount(1);
  await expect(entonnoir(page, 'code')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'code')).toHaveClass(/est-filtree/);
  await expect(page.locator('.pastille-filtre')).toContainText('Code contient « 0003 »');
  const fond = (col) => entonnoir(page, col).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('code')).not.toBe(await fond('nom'));
  await capturer(page, info, 'A39-2-2-entonnoir-colore');
  await page.locator('.pastille-filtre .pastille-retrait').first().click();
  await expect(lignes(page)).toHaveCount(3);
  // Budget HT : de … à ….
  await entonnoir(page, 'budget').click();
  await expect(fenetre(page).getByLabel('Budget HT : de')).toBeFocused();
  await fenetre(page).getByLabel('Budget HT : de').fill('60000');
  await appliquer(page);
  await expect(lignes(page)).toHaveCount(1);
  await expect(page.locator('tr[data-chantier="c1"]')).toHaveCount(1);
  // Part du budget : de … à … (en %) ; Début : du … au ….
  await entonnoir(page, 'part').click();
  await fenetre(page).getByLabel('Budget HT : de').fill('');
  await fenetre(page).getByLabel('Part du budget : de').fill('40');
  await fenetre(page).getByLabel('Début : du').fill('2026-01-01');
  await appliquer(page);
  await expect(lignes(page)).toHaveCount(1); // c1 : 42,5 %, commencé le 01/03/2026
  await expect(entonnoir(page, 'part')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'debut')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'budget')).toHaveAttribute('data-filtree', 'non');
});

test('A39-2-3 chaque colonne se trie par son en-tête ; un second clic inverse ; cliquer l\'entonnoir ne trie pas', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  for (const col of ['code', 'nom', 'statut', 'budget', 'part', 'debut', 'fin']) {
    await page.locator(`[data-tri="${col}"]`).click();
    await expect(page.locator(`th[data-colonne="${col}"]`)).not.toHaveAttribute('aria-sort', 'none');
    await expect(page.locator('th[aria-sort="ascending"], th[aria-sort="descending"]')).toHaveCount(1);
  }
  await page.locator('[data-tri="code"]').click();
  await expect(page.locator('th[data-colonne="code"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect(lignes(page).first()).toHaveAttribute('data-chantier', 'c1');
  await page.locator('[data-tri="code"]').click();
  await expect(page.locator('th[data-colonne="code"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(lignes(page).first()).toHaveAttribute('data-chantier', 'c3');
  await entonnoir(page, 'nom').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('th[data-colonne="code"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('th[data-colonne="nom"]')).toHaveAttribute('aria-sort', 'none');
  await capturer(page, info, 'A39-2-3-tri-colonne');
});

test('A39-2-4 la ligne ouvre la fenêtre du chantier', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await page.locator('tr[data-chantier="c3"] .cellule-nom').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toBeVisible();
  await expect(champ(page, 'nom')).toHaveValue('Résidence Les Pins');
  await capturer(page, info, 'A39-2-4-ligne-ouvre-chantier');
});

test('A39-2-6 le filtre suit d\'une vue à l\'autre ; au Kanban, les colonnes exclues restent, vides : « Cachées par le filtre Statut. »', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await entonnoir(page, 'statut').click();
  await cocherFiltre(fenetre(page).locator('[data-cle="statuts"][data-valeur="termine"]'));
  await appliquer(page);
  await expect(lignes(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Kanban' }).click();
  await expect(page.locator('[data-colonne]')).toHaveCount(4);
  await expect(colonne(page, 'termine').locator('article')).toHaveCount(1);
  for (const st of ['en_preparation', 'en_cours', 'suspendu']) await expect(colonne(page, st).locator('.colonne-vide')).toHaveText('Cachées par le filtre Statut.');
  await expect(colonne(page, 'termine').locator('[data-role="cachee-par-statut"]')).toHaveCount(0);
  await expect(page.locator('.pastille-filtre')).toContainText('Statut : Terminé');
  await capturer(page, info, 'A39-2-6-kanban-cachees-par-filtre');
  await page.getByRole('button', { name: 'Archives' }).click();
  await expect(page.locator('.pastille-filtre')).toContainText('Statut : Terminé');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(lignes(page)).toHaveCount(1);
  await expect(entonnoir(page, 'statut')).toHaveAttribute('data-filtree', 'oui');
});

// Q65 (suite de la relecture Fable de la PR 892, règle de Jérôme du 01/12/2026) puis N3-A (règle du 02/12/2026) : une donnée manquante ne cache jamais une ligne ;
// la case montre « – » suivi du ⓘ commun, et la bulle dit pourquoi (jamais de phrase dans la case, jamais un tiret seul). La vue des chiffres a TOUJOURS une ligne par
// chantier (jointure à gauche) : c5 a un budget et une ligne à 0 % (« 0 % du budget ») ; c6 a un budget mais sa ligne manque (cas anormal : « Pas disponible pour
// l'instant… ») ; c2 n'a ni budget ni dates ; c6 n'a ni code ni date de début.
const C5_ZERO = { id: 'c5', nom: 'Garage Essai', code: 'CH-0005', client: 'Essai', statut: 'en_cours', archive: false, adresse: null, budget_ht: 20000, date_debut: '2026-10-01', date_fin_prevue: null, date_fin_reelle: null };
const C6_SANS_LIGNE = { id: 'c6', nom: 'Remise Test', code: null, client: null, statut: 'en_cours', archive: false, adresse: null, budget_ht: 5000, date_debut: null, date_fin_prevue: '2027-01-31', date_fin_reelle: null };
const CHIFFRE_C5 = { chantier_id: 'c5', budget_ht: 20000, budget_renseigne: true, accepte_ht: 0, en_attente_ht: 0, reste_ht: 20000, pct_budget_consomme: 0, niveau: 'ok' };
const MANQUES = { chantiers: [...CHANTIERS, C5_ZERO, C6_SANS_LIGNE], chiffres: [...CHIFFRES, CHIFFRE_C5] };
const BULLES = {
  budget: 'Budget non renseigné : saisis-le dans la fiche du chantier.',
  calcul: 'Non calculable sans budget : saisis le budget dans la fiche du chantier.',
  // Reste f de la PR 909 : dans la FENÊTRE du chantier (on est déjà dans la fiche), la bulle montre le champ, sous le bloc des chiffres.
  budgetFenetre: 'Budget non renseigné : saisis-le dans le champ ci-dessous.',
  calculFenetre: 'Non calculable sans budget : saisis le budget dans le champ ci-dessous.',
  pasDispo: 'Pas disponible pour l’instant : les chiffres de ce chantier n’ont pas pu être lus. Réessaie plus tard.',
  date: 'Date non renseignée : saisis-la dans la fiche du chantier.',
  dates: 'Dates non renseignées : saisis-les dans la fiche du chantier.',
  code: 'Code non renseigné : saisis-le dans la fiche du chantier.',
};
const PHRASES_RETIREES = /non renseign|non calculable|pas disponible|Aucune facture/i;
const ligneListe = (page, id) => page.locator(`tr[data-chantier="${id}"]`);
/** La case montre « – » (seul texte visible) suivi du ⓘ commun, dont la bulle dit `bulle` ; `nombre` : combien de « – ⓘ » la case contient. */
async function attendreManque(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
const visible = (zone) => zone.evaluate((e) => e.innerText.replace(/\s+/g, ' ').trim());

test('M1 le composant « – ⓘ » : un tiret puis le ⓘ commun ; la bulle s’ouvre au survol, au clavier et au clic, Échap la ferme ; le clic n’ouvre pas la fiche', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  const manque = ligneListe(page, 'c2').locator('[data-role="budget"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveText('–', { useInnerText: true });
  await expect(manque.locator(':scope > span[aria-hidden="true"]')).toHaveText('–'); // le tiret n'est pas lu à voix haute : la raison est dans l'étiquette du bouton
  const bouton = manque.locator('button[data-role="info"]');
  const bulle = bouton.locator('[role="tooltip"]');
  await expect(bouton).toHaveClass(/bouton-info/); // le MÊME ⓘ que partout (iconeInfo)
  await expect(bouton).toHaveAttribute('aria-label', `Explication : Budget HT : ${BULLES.budget}`);
  await expect(bulle).toBeHidden();
  await bouton.hover();
  await expect(bulle).toBeVisible();
  await expect(bulle).toHaveText(BULLES.budget);
  await capturer(page, info, 'M1-bulle-ouverte-theme-de-depart');
  await page.mouse.move(2, 2);
  await expect(bulle).toBeHidden();
  await bouton.focus(); // au clavier
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  await bouton.click(); // au clic : la bulle, pas la fiche du chantier
  await expect(bulle).toBeVisible();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await basculerThemeParMenu(page);
  await page.evaluate(() => document.activeElement?.blur()); // le bouton du compte ne garde pas le focus (son infobulle ne doit pas entrer dans la capture)
  await bouton.hover();
  await expect(bulle).toBeVisible();
  await capturer(page, info, 'M1-bulle-ouverte-autre-theme');
});

// Reste a de la relecture de la PR 909 : une raison vide ne casse plus l'écran en production ; repli sur « Raison non précisée. » et une erreur dans la console.
test('R-a valeurManquante avec une raison vide : pas d’exception, « – » suivi du ⓘ dont la bulle dit « Raison non précisée. », et une erreur dans la console', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'valeurManquante écrit exprès une erreur quand la raison est vide' });
  await ouvrir(page);
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
  const rendus = await page.evaluate(async () => {
    const { valeurManquante } = await import(new URL('js/os/ui.js', document.baseURI).href);
    return ['', '   ', null, undefined].map((vide) => {
      const e = valeurManquante(vide, 'Budget');
      return { role: e.dataset.role, tiret: e.querySelector('span[aria-hidden="true"]').textContent, bulle: e.querySelector('button[data-role="info"] [role="tooltip"]')?.textContent ?? null, etiquette: e.querySelector('button[data-role="info"]')?.getAttribute('aria-label') ?? null };
    });
  });
  expect(rendus).toHaveLength(4);
  for (const r of rendus) expect(r).toEqual({ role: 'donnee-manquante', tiret: '–', bulle: 'Raison non précisée.', etiquette: 'Explication : Budget : Raison non précisée.' });
  await expect.poll(() => erreurs.filter((t) => /valeurManquante : une donnée manquante dit toujours pourquoi \(raison vide, case « Budget »\)/.test(t)).length).toBe(4);
});

test('M4 Liste, chantier sans budget : « Budget HT » et « Part du budget » montrent « – » et un ⓘ, la bulle dit la raison, la ligne reste, aucune phrase dans la case', async ({ page }, info) => {
  await ouvrir(page, MANQUES);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(lignes(page)).toHaveCount(5);
  await expect(ligneListe(page, 'c2')).toBeVisible();
  await attendreManque(ligneListe(page, 'c2').locator('[data-role="budget"]'), BULLES.budget);
  await attendreManque(ligneListe(page, 'c2').locator('[data-role="part"]'), BULLES.calcul);
  expect(await visible(ligneListe(page, 'c2'))).not.toMatch(PHRASES_RETIREES);
  await expect(ligneListe(page, 'c5').locator('[data-role="part"]')).toHaveText('0 %'); // une vraie valeur reste une valeur
  await expect(ligneListe(page, 'c1').locator('[data-role="part"]')).toHaveText('42,5 %');
  await expect(ligneListe(page, 'c1').locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await capturer(page, info, 'M4-liste-sans-budget');
});

test('M4-tri cas 11 : une case « – ⓘ » reste en bas dans les deux sens du tri ; la recherche ne lit pas le texte des bulles', async ({ page }) => {
  await ouvrir(page);
  await enListe(page);
  for (const col of ['budget', 'part', 'debut']) {
    const sens = [];
    for (let clic = 0; clic < 2; clic += 1) { // un clic trie, le second inverse : les lignes sans valeur restent en bas dans les deux sens
      await page.locator(`[data-tri="${col}"]`).click();
      await expect(page.locator(`th[data-colonne="${col}"]`)).not.toHaveAttribute('aria-sort', sens[0] ?? 'none');
      sens.push(await page.locator(`th[data-colonne="${col}"]`).getAttribute('aria-sort'));
      // Dans la colonne triée, plus aucune valeur après le premier « – ⓘ » (c2 : ni budget, ni dates ; c3 : pas de ligne de chiffres, donc pas de part).
      const manques = await lignes(page).evaluateAll((trs, role) => trs.map((tr) => Boolean(tr.querySelector(`td[data-role="${role}"] [data-role="donnee-manquante"]`))), col);
      expect(manques.length).toBe(3);
      expect(manques.includes(true), col).toBe(true);
      expect(manques.slice(manques.indexOf(true)).every(Boolean), `${col} ${sens.at(-1)} : ${manques}`).toBe(true);
    }
    expect([...sens].sort()).toEqual(['ascending', 'descending']);
  }
  await page.getByLabel('Rechercher un chantier').fill('saisis-le dans la fiche');
  await expect(lignes(page)).toHaveCount(0);
  await page.getByLabel('Rechercher un chantier').fill('non renseigné');
  await expect(lignes(page)).toHaveCount(0);
  await page.getByLabel('Rechercher un chantier').fill('atelier');
  await expect(lignes(page)).toHaveCount(1);
});

test('M5 Liste : dates et code manquants en « – ⓘ » avec leur bulle ; ligne de chiffres absente : « – ⓘ » (« Pas disponible pour l’instant… »)', async ({ page }, info) => {
  await ouvrir(page, MANQUES);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(lignes(page)).toHaveCount(5);
  await attendreManque(ligneListe(page, 'c2').locator('[data-role="debut"]'), BULLES.date);
  await attendreManque(ligneListe(page, 'c2').locator('[data-role="fin"]'), BULLES.date);
  await attendreManque(ligneListe(page, 'c5').locator('[data-role="fin"]'), BULLES.date);
  await expect(ligneListe(page, 'c5').locator('[data-role="debut"]')).toHaveText('01/10/2026');
  await attendreManque(ligneListe(page, 'c6').locator('td.col-code'), BULLES.code);
  await attendreManque(ligneListe(page, 'c6').locator('[data-role="part"]'), BULLES.pasDispo);
  for (const id of ['c2', 'c5', 'c6']) expect(await visible(ligneListe(page, id))).not.toMatch(PHRASES_RETIREES);
  await capturer(page, info, 'Q65-2b-liste');
});

test('M6 Q65-2a fenêtre d’un chantier sans budget : « Budget HT », « Reste HT » et « Part du budget » en « – ⓘ » ; le bloc des chiffres ne disparaît jamais', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'c2').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  const chiffres = page.locator('[data-role="chantier-chiffres"]');
  await expect(chiffres).toHaveAttribute('data-etat', 'ok');
  await expect(chiffres.locator('[data-chiffre]')).toHaveCount(5);
  await attendreManque(chiffres.locator('[data-chiffre="budget"] dd'), BULLES.budgetFenetre);
  await attendreManque(chiffres.locator('[data-chiffre="reste"] dd'), BULLES.calculFenetre);
  await attendreManque(chiffres.locator('[data-chiffre="pct"] dd'), BULLES.calculFenetre);
  expect(await chiffres.evaluate((e) => e.textContent)).not.toContain('fiche du chantier'); // R-f : la fenêtre ne renvoie pas vers elle-même
  await expect(page.locator('[data-role="formulaire-chantier"]').getByLabel('Budget HT (€)')).toBeVisible(); // le champ est bien sous le bloc
  await expect(chiffres.locator('[data-chiffre="accepte"] dd')).toContainText('0,00'); // une vraie valeur reste une valeur
  await expect(chiffres.locator('[data-role="donnee-manquante"]')).toHaveCount(3);
  await expect(chiffres.locator('[data-role="niveau-budget"]')).toHaveCount(0); // l'absence de budget n'est dite qu'une fois (pas de phrase de niveau qui la répète)
  expect(await visible(chiffres)).not.toMatch(PHRASES_RETIREES);
  await chiffres.locator('[data-chiffre="budget"] button[data-role="info"]').hover();
  await expect(chiffres.locator('[data-chiffre="budget"] [role="tooltip"]')).toBeVisible();
  await capturer(page, info, 'Q65-2a-fenetre-sans-budget');
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(chiffres).toHaveCount(0);
  // C10 : la ligne de chiffres manque alors que la lecture a réussi (c3) : plus de phrase « Aucune facture n'est encore rattachée… » (fausse), les cinq lignes restent en « – ⓘ ».
  await carte(page, 'c3').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(chiffres).toHaveAttribute('data-etat', 'absent');
  await expect(chiffres.locator('[data-chiffre]')).toHaveCount(5);
  for (const id of ['budget', 'accepte', 'attente', 'reste', 'pct']) await attendreManque(chiffres.locator(`[data-chiffre="${id}"] dd`), BULLES.pasDispo);
  expect(await visible(chiffres)).not.toMatch(PHRASES_RETIREES);
  await capturer(page, info, 'M6-fenetre-ligne-de-chiffres-absente');
});

test('M6 cas d’erreur : la lecture des chiffres échoue : la phrase du bloc reste (message d’erreur d’un bloc, hors règle), sans « – ⓘ »', async ({ page }) => {
  await ouvrir(page, { chiffresEnPanne: true });
  await carte(page, 'c1').locator('[data-action="menu-chantier"]').click();
  await page.getByRole('menuitem', { name: 'Modifier' }).click();
  const chiffres = page.locator('[data-role="chantier-chiffres"]');
  await expect(chiffres).toHaveAttribute('data-etat', 'indisponible');
  await expect(chiffres).toHaveText('Les chiffres du budget ne sont pas disponibles pour l’instant. Tu peux quand même modifier le chantier.');
});

test('M7 Q65-2b cartes du Kanban : « Libellé : – ⓘ » (Budget, Dates, Code, Part du budget) ; la tête de colonne garde sa phrase ; le ⓘ n’ouvre pas la fiche', async ({ page }, info) => {
  await ouvrir(page, MANQUES);
  await expect(colonne(page, 'en_preparation').locator('.colonne-totaux')).toHaveText('1 chantier · budget non renseigné'); // cas 2 tranché : hors règle, la phrase reste
  expect(await visible(carte(page, 'c2').locator('[data-role="budget"]'))).toBe('Budget : –');
  await attendreManque(carte(page, 'c2').locator('[data-role="budget"]'), BULLES.budget);
  expect(await visible(carte(page, 'c2').locator('[data-role="dates-vides"]'))).toBe('Dates : –');
  await attendreManque(carte(page, 'c2').locator('[data-role="dates-vides"]'), BULLES.dates);
  expect(await visible(carte(page, 'c2').locator('[data-role="code-client"]'))).toBe('CH-0002 · Martin');
  await expect(carte(page, 'c2').locator('[data-valeur="part-budget"]')).toHaveCount(0); // budget non renseigné : jamais « 0 % »
  await expect(carte(page, 'c5').locator('[data-valeur="part-budget"]')).toHaveText('0 % du budget');
  expect(await visible(carte(page, 'c5').locator('[data-role="dates"]'))).toBe('01/10/2026 → Fin : –'); // R-g : une seule date manque, le libellé est écrit devant
  await attendreManque(carte(page, 'c5').locator('[data-role="dates"]'), BULLES.date);
  expect(await visible(carte(page, 'c6').locator('[data-role="dates"]'))).toBe('Début : – → 31/01/2027');
  await attendreManque(carte(page, 'c6').locator('[data-role="dates"]'), BULLES.date);
  expect(await visible(carte(page, 'c6').locator('[data-role="part-raison"]'))).toBe('Part du budget : –');
  await attendreManque(carte(page, 'c6').locator('[data-role="part-raison"]'), BULLES.pasDispo);
  expect(await visible(carte(page, 'c6').locator('[data-role="code-client"]'))).toBe('Code : –');
  await attendreManque(carte(page, 'c6').locator('[data-role="code-client"]'), BULLES.code);
  await expect(carte(page, 'c1').locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  for (const id of ['c2', 'c5', 'c6']) expect(await visible(carte(page, id))).not.toMatch(PHRASES_RETIREES);
  // Le ⓘ d'une carte ouvre sa bulle, jamais la fiche du chantier.
  await carte(page, 'c2').locator('[data-role="budget"] button[data-role="info"]').click();
  await expect(carte(page, 'c2').locator('[data-role="budget"] [role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  await capturer(page, info, 'Q65-2b-kanban');
});

test('Q65-2c chiffres du budget illisibles : la part du budget reste, en « – ⓘ » (« Pas disponible pour l’instant… »), au lieu de disparaître', async ({ page }, info) => {
  await ouvrir(page, { chiffresEnPanne: true });
  expect(await visible(carte(page, 'c1').locator('[data-role="part-raison"]'))).toBe('Part du budget : –');
  await attendreManque(carte(page, 'c1').locator('[data-role="part-raison"]'), BULLES.pasDispo);
  await page.getByRole('button', { name: 'Liste' }).click();
  await attendreManque(page.locator('tr[data-chantier="c1"] [data-role="part"]'), BULLES.pasDispo);
  await attendreManque(page.locator('tr[data-chantier="c2"] [data-role="part"]'), BULLES.calcul);
  await capturer(page, info, 'Q65-2c-liste-chiffres-illisibles');
});
