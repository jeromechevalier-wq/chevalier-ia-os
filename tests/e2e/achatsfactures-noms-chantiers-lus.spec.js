// AF5a (20/12/2026, migration 136) puis L10 (22/12/2026, migration 158 : une écriture vaut pour SON fournisseur) : Réglages › Achats › « Noms de chantiers lus », la table des écritures de chantier retenues. Un test par critère (le nom commence par
// son numéro). Faux réseau posé par `window.__accesBase` (émulateurs seulement) : jamais la vraie base. Données inventées (dépôt public) : « chantier A », « chantier E ».
// Captures dans tests/e2e/captures/achatsfactures-noms-chantiers-lus/ (non commitées), 900 px de large, la barre latérale rognée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, attendreCalme } from './outils.js';
import { FICHE } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-noms-chantiers-lus/', import.meta.url));
const FA = 'aaaaaaaa-0000-4000-8000-00000000000f';
const FB = 'bbbbbbbb-0000-4000-8000-00000000000f';
const DE_A = { fournisseur_id: FA, fournisseur_nom: 'Fournisseur A' };
const DE_B = { fournisseur_id: FB, fournisseur_nom: 'Fournisseur B' };
const NOMS = [
  { id: '00000001-0000-4000-8000-00000000000e', ecrit: 'CHANTIER A - LOT 2', chantier_id: 'c1', chantier_nom: 'chantier A', chantier_ferme: false, retenu_le: '2026-12-02T09:30:00Z', nb_proposes: 3, ...DE_A },
  { id: '00000002-0000-4000-8000-00000000000e', ecrit: 'Résidence E (gros œuvre)', chantier_id: 'c5', chantier_nom: 'chantier E', chantier_ferme: true, retenu_le: '2026-12-10T15:00:00Z', nb_proposes: 1, ...DE_B },
  { id: '00000003-0000-4000-8000-00000000000e', ecrit: 'chant. B', chantier_id: 'c2', chantier_nom: 'chantier B', chantier_ferme: false, retenu_le: '2026-12-15T08:00:00Z', nb_proposes: 0, ...DE_A },
];
/** La même écriture chez deux fournisseurs, chacun son chantier (L10). */
const DEUX = [
  { ...NOMS[0], id: '00000021-0000-4000-8000-00000000000e', ecrit: 'Villa des Pins', nb_proposes: 2 },
  { ...NOMS[2], ...DE_B, id: '00000022-0000-4000-8000-00000000000e', ecrit: 'Villa des Pins', nb_proposes: 1 },
];

/** `noms` : les écritures retenues ; `absente` : base sans la migration 136 (404) ; `sans158` : base avec 136 mais sans 158 ; `courts` : les noms courts des fournisseurs ; `panne` : la lecture échoue ; `refus` : la porte refuse « Supprimer ». */
async function ouvrir(page, { noms = NOMS, absente = false, sans158 = false, courts = [], panne = false, refus = '' } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((o) => {
    let noms = o.noms;
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, (Array.isArray(corps) ? corps.length : 1) - 1)}/${Array.isArray(corps) ? corps.length : 0}` } });
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (chemin === '/rest/v1/fournisseurs') return rep(o.courts);
        if (chemin === '/rest/v1/v_noms_chantiers_lus_fournisseurs' || chemin === '/rest/v1/v_noms_chantiers_lus') {
          window.__appels.push({ chemin });
          if (o.absente || (o.sans158 && chemin.endsWith('_fournisseurs'))) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
          if (o.panne) return rep({ message: 'panne' }, 500);
          return rep(noms);
        }
        if (chemin === '/action/retirer_nom_chantier_lu') {
          const corps = JSON.parse(init.body);
          window.__appels.push({ chemin, corps });
          if (o.refus) return rep({ code: 'nom_introuvable', message: o.refus }, 404);
          noms = noms.filter((n) => n.id !== corps.id);
          return rep({ ok: true, nom_chantier_lu_id: corps.id });
        }
        if (!chemin.startsWith('/action/')) return rep([]);
        return rep({ message: 'inconnu' }, 404);
      },
    };
  }, { noms, absente, sans158, courts, panne, refus });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const section = (page) => page.locator('#reglages-noms-chantiers-lus');
const rangs = (page) => section(page).locator('[data-role="nom-lu"]');
const retraits = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/retirer_nom_chantier_lu').map((a) => a.corps));
/** Capture de la section seule, 900 px de large (la fenêtre est réglée pour que la section fasse cette largeur ; la barre latérale n'y est pas). */
async function capturer(page, nom) {
  for (let i = 0; i < 3; i += 1) {
    const l = Math.round((await section(page).boundingBox()).width);
    if (l === 900) break;
    await page.setViewportSize({ width: page.viewportSize().width + (900 - l), height: 900 });
    await attendreCalme(page, 200, 2000);
  }
  await section(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
}

test('C17 la table : Écrit sur le bon, Fournisseur, Chantier proposé (« (fermé) »), Retenu le, Proposé (N fois), Supprimer ; aucun ajout à la main', async ({ page }) => {
  await ouvrir(page);
  await expect(section(page).locator('h2')).toHaveText('Noms de chantiers lus');
  await expect(rangs(page)).toHaveCount(3);
  expect(await section(page).locator('thead th').allTextContents()).toEqual(['Écrit sur le bon', 'Fournisseur', 'Chantier proposé', 'Retenu le', 'Proposé', 'Supprimer']);
  await expect(section(page).locator('p.aide').first()).toHaveText('Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison, fournisseur par fournisseur. Quand un bon de ce fournisseur porte cette écriture, son chantier est proposé.');
  expect(await rangs(page).nth(0).locator('td').allTextContents()).toEqual(['CHANTIER A - LOT 2', 'Fournisseur A', 'chantier A', '02/12/2026', '3 fois', 'Supprimer']);
  expect(await rangs(page).nth(1).locator('td').allTextContents()).toEqual(['Résidence E (gros œuvre)', 'Fournisseur B', 'chantier E (fermé)', '10/12/2026', '1 fois', 'Supprimer']);
  await expect(rangs(page).nth(2).locator('[data-role="nom-lu-fois"]')).toHaveText('0 fois');
  // Pas d'ajout à la main : ni champ de saisie ni bouton « Ajouter ».
  await expect(section(page).locator('input, textarea, select')).toHaveCount(0);
  await expect(section(page).getByRole('button', { name: /ajouter/i })).toHaveCount(0);
  // Sa place : au-dessus de « Noms du client sur les factures » ; pas de raccourci de plus (les pastilles tiennent sur une ligne à 1280 px : test AL.1).
  const ordre = await page.locator('.reglages-sections').evaluate((z) => [...z.children].map((e) => e.id || e.tagName));
  expect(ordre[ordre.indexOf('reglages-noms-chantiers-lus') + 1]).toBe('reglages-alias-client');
  await expect(page.locator('.reglages-raccourci[data-vers="reglages-noms-chantiers-lus"]')).toHaveCount(0);
  await capturer(page, 'AF5a-reglages-table');
});

test('C18 « Supprimer » : confirmation, puis l’écriture quitte la table (action retirer_nom_chantier_lu, le seul identifiant) ; « Annuler » n’envoie rien ; un refus de la porte est dit', async ({ page }) => {
  await ouvrir(page);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await retraits(page)).toEqual([]);
  await expect(rangs(page)).toHaveCount(3);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(2);
  await expect(section(page)).not.toContainText('CHANTIER A - LOT 2');
  expect(await retraits(page)).toEqual([{ id: NOMS[0].id }]);
});

test('I8-e2e écriture apprise d’un bloc d’intérim : nom et adresse entiers (jusqu’à 200 caractères), la table ne déborde pas, et elle se supprime', async ({ page }) => {
  const adresse = 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01';
  const longue = `${`RESIDENCE INVENTEE BATIMENT C ${'AVENUE DU PORT 13000 '.repeat(9)}`.slice(0, 199)}9`;
  const noms = [adresse, longue].map((ecrit, i) => ({ ...NOMS[0], id: `0000001${i}-0000-4000-8000-00000000000e`, ecrit }));
  await ouvrir(page, { noms });
  await expect(rangs(page).nth(0).locator('[data-role="nom-lu-ecrit"]')).toHaveText(adresse);
  await expect(rangs(page).nth(1).locator('[data-role="nom-lu-ecrit"]')).toHaveText(longue);
  await capturer(page, 'I8-reglages-ecriture-interim');
  const deborde = await section(page).evaluate((s) => [...s.querySelectorAll('table, button')].some((e) => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1));
  expect(deborde).toBe(false);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  await expect(section(page)).not.toContainText(adresse);
  expect(await retraits(page)).toEqual([{ id: noms[0].id }]);
});

test('C18b un refus de la porte : sa phrase est dite, la table reste', async ({ page }) => {
  await ouvrir(page, { refus: 'Cette écriture n’existe plus.' });
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(section(page).locator('[data-role="noms-lus-erreur"]')).toHaveText('Cette écriture n’existe plus.');
  await expect(rangs(page)).toHaveCount(3);
});

test('C19 cas vide : « Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison. »', async ({ page }) => {
  await ouvrir(page, { noms: [] });
  await expect(section(page).locator('[data-role="noms-lus-vide"]')).toHaveText('Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison.');
  await expect(section(page).locator('table')).toHaveCount(0);
});

test('C20 base sans la migration 136 : pas de section, sans erreur', async ({ page }) => {
  await ouvrir(page, { absente: true });
  await expect.poll(() => page.evaluate(() => window.__appels.some((a) => a.chemin === '/rest/v1/v_noms_chantiers_lus') && window.__appels.some((a) => a.chemin === '/rest/v1/v_noms_chantiers_lus_fournisseurs'))).toBe(true);
  await expect(section(page)).toHaveCount(0);
  await expect(page.locator('.reglages-raccourci[data-vers="reglages-noms-chantiers-lus"]')).toHaveCount(0);
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
  await expect(page.locator('#toasts .toast, [role="alert"]:visible')).toHaveCount(0);
});

test('C20b lecture en panne : la section reste et dit « – ⓘ »', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await expect(section(page).locator('.valeur-manquante, [data-role="valeur-manquante"]').first()).toBeVisible();
  await expect(section(page).locator('table')).toHaveCount(0);
});

test('C21 compte lecteur : la table se lit, sans colonne ni bouton « Supprimer », et rien n’est envoyé à la porte', async ({ page }) => {
  await ouvrir(page);
  await expect(rangs(page)).toHaveCount(3);
  const r = await page.evaluate(async () => {
    const { reglagesNomsChantiersLus } = await import('/js/modules/achatsfactures/noms-chantiers-lus-carte.js');
    const zone = document.createElement('div');
    document.body.append(zone);
    const sec = reglagesNomsChantiersLus(zone, { lecture: true });
    await new Promise((f) => setTimeout(f, 500));
    return { rangs: sec.querySelectorAll('[data-role="nom-lu"]').length, boutons: sec.querySelectorAll('button').length, colonnes: [...sec.querySelectorAll('thead th')].map((t) => t.textContent) };
  });
  expect(r).toEqual({ rangs: 3, boutons: 0, colonnes: ['Écrit sur le bon', 'Fournisseur', 'Chantier proposé', 'Retenu le', 'Proposé'] });
  expect(await retraits(page)).toEqual([]);
});

test('NF-13 la même écriture sur deux rangs, « Fournisseur A » et « Fournisseur B », chacun son chantier ; nom court affiché, vrai nom au survol', async ({ page }) => {
  await ouvrir(page, { noms: DEUX, courts: [{ id: FB, siren: null, nom: 'Fournisseur B', nom_court: 'Four. B' }] });
  await expect(rangs(page)).toHaveCount(2);
  const cases = (i) => rangs(page).nth(i).locator('td').allTextContents();
  expect((await cases(0)).slice(0, 3)).toEqual(['Villa des Pins', 'Fournisseur A', 'chantier A']);
  expect((await cases(1)).slice(0, 3)).toEqual(['Villa des Pins', 'Four. B', 'chantier B']);
  await expect(rangs(page).nth(1).locator('[data-role="nom-lu-fournisseur"] [title]')).toHaveAttribute('title', 'Fournisseur B');
  await expect(rangs(page).nth(0).locator('[data-role="nom-lu-fournisseur"] [title]')).toHaveCount(0);
  // Un lecteur d'écran distingue les deux boutons « Supprimer ».
  await expect(section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Fournisseur A' })).toHaveCount(1);
  await expect(section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Four. B' })).toHaveCount(1);
  await capturer(page, 'NF-13-deux-fournisseurs');
});

test('NF-14 fournisseur non retrouvé : « – ⓘ » et sa bulle ; la ligne se supprime', async ({ page }) => {
  await ouvrir(page, { noms: [{ ...NOMS[0], fournisseur_id: null, fournisseur_nom: null, nb_proposes: 0 }, NOMS[1]] });
  const vide = rangs(page).nth(0).locator('[data-role="nom-lu-fournisseur"]');
  await expect(vide.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await capturer(page, 'NF-14-fournisseur-non-retrouve');
  await vide.getByRole('button').click();
  await expect(page.getByText('Fournisseur non retrouvé : cette écriture n’est plus proposée. Tu peux la supprimer.').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  expect(await retraits(page)).toEqual([{ id: NOMS[0].id }]);
});

test('NF-15 base sans 158 : la table d’avant, sans colonne « Fournisseur », sans erreur', async ({ page }) => {
  await ouvrir(page, { sans158: true });
  await expect(rangs(page)).toHaveCount(3);
  expect(await section(page).locator('thead th').allTextContents()).toEqual(['Écrit sur le bon', 'Chantier proposé', 'Retenu le', 'Proposé', 'Supprimer']);
  await expect(section(page).locator('p.aide').first()).toHaveText('Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison. Quand un bon porte une de ces écritures, son chantier est proposé.');
  await expect(section(page)).not.toContainText('Fournisseur');
  await expect(section(page).locator('[data-role="noms-lus-erreur"]')).toBeHidden();
});

test('NF-16 supprimer le rang de A : seul son identifiant part à la porte, le rang de B reste', async ({ page }) => {
  await ouvrir(page, { noms: DEUX });
  await section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Fournisseur A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  await expect(rangs(page).nth(0)).toContainText('Fournisseur B');
  expect(await retraits(page)).toEqual([{ id: DEUX[0].id }]);
});
