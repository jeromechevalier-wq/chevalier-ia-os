// Colonne « Total dépensé » de l'écran Fournisseurs (liste #/achatsfournisseurs/liste). Un test par point (le nom commence par son numéro), une capture par point.
//  TO1 la colonne : montants HT des factures acceptées, avoirs déduits, euros ; sous l'en-tête « 12 derniers mois » (la période par défaut, expliquée dans le ⓘ) ; la liste s'affiche d'abord (« … » pendant la lecture) ;
//  TO2 tri par l'en-tête (plus grand d'abord, puis l'inverse), le tri d'avant inchangé tant qu'on ne clique pas ; TO3 la période du filtre (« du … au … ») recalcule les totaux et se lit sous l'en-tête ;
//  TO4 donnée manquante : fournisseur sans facture « 0,00 € », montant manquant « – ⓘ » ; TO4b lecture en échec : « – ⓘ » et bouton « Réessayer » ; TO4c plafond de pages ; TO3b période à l'envers ;
//  la ligne ne disparaît jamais ; TO5 le fichier exporté porte la colonne (total sur la première ligne d'IBAN seulement).
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { IBAN, IBAN2 } from '../fixtures/achats/fournisseurs.js';
import { AN, AVANT, colonneCout, libelleCout } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}TO-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';

const fourn = (id, nom, siren, iban) => ({ fournisseur_id: id, siren, nom, iban, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
const facture = (id, fournisseur, date, montant) => ({ facture_id: id, fournisseur_id: fournisseur, date_ref: date, montant_ht: montant });

/** Quatre fournisseurs : Aciers (1 000 + 250,50 - un avoir de 100 = 1 150,50 €), Béton (40 € en 2025 + 60 € en 2026), Chaux (aucune facture : 0 €), Dalle (un montant illisible). */
function jeu(x = {}) {
  return {
    file: [fourn('f-aciers', 'Aciers Exemple', '900000001', IBAN), fourn('f-beton', 'Béton Démo', '900000002', IBAN2), fourn('f-chaux', 'Chaux Seule', '900000003', IBAN), fourn('f-dalle', 'Dalle Fictive', '900000004', IBAN2)],
    confirmations: [],
    fournisseurs: [['f-aciers', 'Aciers Exemple', '900000001'], ['f-beton', 'Béton Démo', '900000002'], ['f-chaux', 'Chaux Seule', '900000003'], ['f-dalle', 'Dalle Fictive', '900000004']]
      .map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })),
    factures: [facture('1', 'f-aciers', '2026-01-10', 1000), facture('2', 'f-aciers', '2026-03-05', '250.50'), facture('3', 'f-aciers', '2026-03-06', -100),
      facture('4', 'f-beton', '2025-11-01', 40), facture('5', 'f-beton', '2026-06-30', 60), facture('6', 'f-dalle', '2026-02-02', null)],
    ...x,
  };
}

/** `mode` : 'ok' | 'panne' (la vue des factures répond 500) | 'retenue' (elle ne répond qu'après `window.__libererFactures()`) | 'trop' (elle répond toujours 1 000 lignes : plafond de 20 pages). */
async function poserBase(page, donnees = jeu(), mode = 'ok') {
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+01:00')); // « aujourd'hui » : les 12 derniers mois glissants vont du 06/12/2025 au 06/12/2026
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m]) => {
    const etat = JSON.parse(JSON.stringify(d));
    let liberer = () => {};
    const barriere = new Promise((r) => { liberer = r; });
    window.__libererFactures = () => liberer();
    window.__lectures = {};
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url) => {
        const u = new URL(url);
        const vue = u.pathname.replace('/rest/v1/', '');
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket-1');
        if (u.pathname.startsWith('/rest/v1/')) window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        if (u.pathname === '/rest/v1/factures') return liste(factsDe(etat.file));
        if (u.pathname === '/rest/v1/ibans_confirmes') return liste(etat.confirmations);
        if (u.pathname === '/rest/v1/fournisseurs') return liste(etat.fournisseurs);
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste([]);
        if (u.pathname === '/rest/v1/factures') return liste([]);
        if (u.pathname === '/rest/v1/ibans_faux') return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
        if (u.pathname === '/rest/v1/v_td_fournisseurs_factures') {
          if (m === 'panne') return rep(500, { message: 'panne simulée' });
          if (m === 'retenue') await barriere;
          if (m === 'trop') return rep(200, Array.from({ length: 1000 }, (_, i) => ({ facture_id: `x${i}`, fournisseur_id: 'f-aciers', date_ref: '2026-01-01', montant_ht: 1 })), { 'Content-Range': '0-999/50000' });
          return liste(etat.factures);
        }
        return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
      },
    };
  }, [donnees, mode]);
}
const ouvrir = async (page) => { await connecter(page, undefined, { route: ROUTE }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const celluleDe = (page, cle) => page.locator(`tr.ligne-liste[data-cle="${cle}"] td.col-total`);
const noms = (page) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]').allTextContents();
const espaces = (t) => t.replace(/[\s ]+/g, ' ');
const sousTitre = (page) => page.locator('th[data-colonne="total"] [data-role="total-sous-titre"]');

test('TO1 la colonne « Total dépensé » montre la somme HT des factures acceptées, avoirs retirés, en euros ; la liste s’affiche d’abord (« … ») ; « 12 derniers mois » sous l’en-tête (le défaut)', async ({ page }, info) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  const entete = page.locator('th[data-colonne="total"]');
  await expect(entete).toContainText('Total dépensé');
  await expect(sousTitre(page)).toHaveText('12 derniers mois');
  await expect(page.locator('th[data-colonne="total"] button[data-role="info"] [role="tooltip"]')).toContainText('Les factures non reliées à une fiche fournisseur ne sont pas comptées');
  await expect(page.locator('th[data-colonne="total"] button[data-role="info"] [role="tooltip"]')).toContainText('Par défaut : les 12 derniers mois ; choisis « Toutes les factures » ou des dates dans l’entonnoir');
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-lecture"]')).toHaveText('…'); // la liste est là, la vue n'a pas répondu
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await page.evaluate(() => window.__libererFactures());
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  await expect(celluleDe(page, 'f-beton').locator('[data-role="total-montant"]')).toBeVisible();
  expect(espaces(await celluleDe(page, 'f-aciers').innerText())).toBe('1 150,50 €'); // 1 000 + 250,50 - 100 (l'avoir)
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('60,00 €'); // la facture de 40 € de novembre 2025 a plus de 12 mois : hors fenêtre par défaut
  await expect(page.locator('[data-role="total-lecture"]')).toHaveCount(0);
  // l'ordre des colonnes : Factures, puis Total dépensé, puis Coût de la hausse
  expect(await page.locator('thead th[data-colonne]').evaluateAll((e) => e.map((x) => x.dataset.colonne))).toEqual(['fournisseur', 'iban', 'factures', 'total', colonneCout(AN), colonneCout(AVANT), 'negociation', 'nouvelles']);
  await capturer(page, info, '1-colonne-total');
});

test('TO2 le clic sur l’en-tête trie du plus grand total au plus petit, le second clic inverse ; le tri d’avant est inchangé tant qu’on ne clique pas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  const avant = await noms(page);
  expect(avant.length).toBe(4);
  await expect(page.locator('th[data-colonne="total"]')).toHaveAttribute('aria-sort', 'none');
  await page.locator('[data-tri="total"]').click();
  await expect(page.locator('th[data-colonne="total"]')).toHaveAttribute('aria-sort', 'descending');
  // Dalle (montant illisible) est toujours en dernier ; Chaux (0 €) est un vrai zéro et passe après Béton.
  expect(await noms(page)).toEqual(['Aciers Exemple', 'Béton Démo', 'Chaux Seule', 'Dalle Fictive']);
  await capturer(page, info, '2-tri-decroissant');
  await page.locator('[data-tri="total"]').click();
  await expect(page.locator('th[data-colonne="total"]')).toHaveAttribute('aria-sort', 'ascending');
  expect(await noms(page)).toEqual(['Chaux Seule', 'Béton Démo', 'Aciers Exemple', 'Dalle Fictive']);
});

test('TO3 la période du groupe « Total dépensé : période des factures » (du … au …) recalcule les totaux et s’écrit sous l’en-tête', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  const lecturesAvant = await page.evaluate(() => window.__lectures.v_td_fournisseurs_factures);
  await page.locator('[data-action="filtrer-colonne"][data-colonne="total"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('[data-groupe="total"]')).toBeVisible();
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeDe"]').fill('2026-03-05');
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeA"]').fill('2026-12-06');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('du 05/03/2026 au 06/12/2026');
  expect(espaces(await celluleDe(page, 'f-aciers').innerText())).toBe('150,50 €'); // 250,50 - 100 : la facture de janvier est avant la période
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('60,00 €'); // celle de novembre 2025 aussi
  expect(espaces(await celluleDe(page, 'f-chaux').innerText())).toBe('0,00 €');
  await expect(page.getByText('Total dépensé : depuis le 05/03/2026')).toBeVisible();
  expect(await page.evaluate(() => window.__lectures.v_td_fournisseurs_factures)).toBe(lecturesAvant); // la période ne relit rien
  await capturer(page, info, '3-periode');
});

test('TO3b période à l’envers : l’avertissement du groupe s’affiche et chaque total est « – ⓘ » (jamais un 0,00 € trompeur) ; les lignes restent', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  await page.locator('[data-action="filtrer-colonne"][data-colonne="total"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeDe"]').fill('2026-06-01');
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeA"]').fill('2026-01-01');
  await expect(fenetre.locator('[data-role="periode-inversee"]')).toContainText('La date de début est après la date de fin');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('td.col-total [data-role="donnee-manquante"]')).toHaveCount(4);
  await expect(celluleDe(page, 'f-aciers').locator('button[data-role="info"] [role="tooltip"]')).toHaveText('La date de début est après la date de fin : le total ne peut pas être calculé.');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
});

test('TO4 donnée manquante : « 0,00 € » sans facture, « – ⓘ » et sa raison quand une facture n’a pas de montant ; aucune ligne ne disparaît', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  expect(espaces(await celluleDe(page, 'f-chaux').innerText())).toBe('0,00 €');
  const dalle = celluleDe(page, 'f-dalle').locator('[data-role="donnee-manquante"]');
  await expect(dalle).toHaveText('–', { useInnerText: true });
  await expect(dalle.locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Montant manquant sur une facture : corrige-le dans la facture.');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await capturer(page, info, '4-montant-illisible');
});

test('TO4b lecture des factures en échec : chaque case dit « – ⓘ » « Montants non lus : réessaie. », un bouton « Réessayer » relance la lecture, la liste reste entière, l’export part avec la colonne vide', async ({ page }, info) => {
  await poserBase(page, jeu(), 'panne');
  await ouvrir(page);
  await expect(page.locator('td.col-total [data-role="donnee-manquante"]')).toHaveCount(4);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  const manques = page.locator('td.col-total [data-role="donnee-manquante"]');
  for (let i = 0; i < 4; i += 1) await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Montants non lus : réessaie.');
  await capturer(page, info, '4-montants-non-lus');
  await expect(page.locator('[data-action="reessayer-total"]')).toBeVisible();
  expect(await page.evaluate(() => window.__lectures.v_td_fournisseurs_factures)).toBe(1);
  await page.locator('[data-action="reessayer-total"]').click();
  await expect.poll(() => page.evaluate(() => window.__lectures.v_td_fournisseurs_factures)).toBe(2);
  await expect(page.locator('td.col-total [data-role="donnee-manquante"]')).toHaveCount(4); // la panne persiste : les cases restent « – ⓘ »
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  expect(contenu).toContain('Total dépensé HT (€)');
  expect(contenu).toMatch(/Aciers Exemple;[^\r\n]*Total dépensé : pas disponible pour l’instant/);
});

test('TO4c plafond de pages atteint : « – ⓘ » « Trop de factures pour calculer le total (plus de 20 000). » sans « réessaie » et sans bouton Réessayer', async ({ page }) => {
  await poserBase(page, jeu(), 'trop');
  await ouvrir(page);
  await expect(page.locator('td.col-total [data-role="donnee-manquante"]')).toHaveCount(4);
  await expect(celluleDe(page, 'f-aciers').locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Trop de factures pour calculer le total (plus de 20 000).');
  await expect(page.locator('[data-action="reessayer-total"]')).toHaveCount(0);
});

test('TO5 « Exporter » grisé pendant la lecture (infobulle : « Le total dépensé est en cours de lecture… »), puis le fichier porte la colonne « Total dépensé HT (€) » (montant exact des 12 derniers mois, période écrite dans « Remarque »)', async ({ page }) => {
  await poserBase(page, jeu(), 'retenue');
  await ouvrir(page);
  const bouton = page.locator('[data-action="exporter-fournisseurs"]');
  await expect(bouton).toBeDisabled();
  await expect(bouton).toHaveAttribute('title', /Le total dépensé est en cours de lecture/);
  await page.evaluate(() => window.__libererFactures());
  await expect(bouton).toBeEnabled();
  const attente = page.waitForEvent('download');
  await bouton.click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  expect(contenu).toContain(`Dernière facture;Total dépensé HT (€);${libelleCout(AN)} (€)`);
  expect(contenu).toMatch(/Aciers Exemple;[^\r\n]*;1150,50;/);
  expect(contenu).toMatch(/Chaux Seule;[^\r\n]*;0,00;/);
  expect(contenu).toMatch(/Béton Démo;[^\r\n]*;60,00;[^\r\n]*Total dépensé : factures des 12 derniers mois/); // même période que l'écran
  expect(contenu).toMatch(/Dalle Fictive;[^\r\n]*Total dépensé : pas disponible pour l’instant/);
  expect(contenu).not.toMatch(/FR\d\d|DE\d\d|NL\d\d|BE\d\d/);
});

const ouvrirFiltreTotal = async (page) => {
  await page.locator('[data-action="filtrer-colonne"][data-colonne="total"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('[data-groupe="total"]')).toBeVisible();
  return fenetre;
};

test('TO6 par défaut le total porte sur les 12 derniers mois glissants ; l’entonnoir propose « 12 derniers mois » (coché) et « Toutes les factures » ; aucune pastille tant qu’on ne choisit rien', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-beton').locator('[data-role="total-montant"]')).toBeVisible();
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('60,00 €');
  await expect(sousTitre(page)).toHaveText('12 derniers mois');
  await expect(page.locator('.pastilles-actives .pastille')).toHaveCount(0);
  const fenetre = await ouvrirFiltreTotal(page);
  await expect(fenetre.locator('input[data-mode="defaut"]')).toBeChecked();
  await expect(fenetre.locator('input[data-mode="toutes"]')).not.toBeChecked();
  await capturer(page, info, '6-entonnoir-defaut');
});

test('TO7 « Toutes les factures » (choix explicite) compte sans limite de date : sous-titre « toutes les factures », pastille, Béton passe à 100,00 € ; retirer la pastille revient aux 12 derniers mois', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  const fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('input[data-mode="toutes"]').check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('toutes les factures');
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('100,00 €');
  await expect(page.getByText('Total dépensé : toutes les factures')).toBeVisible();
  await capturer(page, info, '7-toutes-les-factures');
  await page.getByRole('button', { name: 'Retirer le filtre : Total dépensé : toutes les factures' }).click();
  await expect(sousTitre(page)).toHaveText('12 derniers mois');
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('60,00 €');
});

test('TO8 des dates choisies remplacent le défaut ; revenir à « 12 derniers mois » dans l’entonnoir efface les dates', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  let fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeDe"]').fill('2025-10-01');
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeA"]').fill('2025-12-31');
  await expect(fenetre.locator('input[data-mode="dates"]')).toBeChecked();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('du 01/10/2025 au 31/12/2025');
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('40,00 €');
  fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('input[data-mode="defaut"]').check();
  await expect(fenetre.locator('[data-groupe="total"] input[data-cle="periodeDe"]')).toHaveValue('');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('12 derniers mois');
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('60,00 €');
});

test('TO9 facture sans date lisible : non comptée dans la période, la ligne reste avec « 0,00 € » et un ⓘ qui le dit ; « Toutes les factures » la compte ; le fichier le dit dans « Remarque »', async ({ page }, info) => {
  const donnees = jeu();
  donnees.factures.push(facture('7', 'f-chaux', null, 75));
  await poserBase(page, donnees);
  await ouvrir(page);
  const chaux = celluleDe(page, 'f-chaux');
  await expect(chaux.locator('[data-role="total-sans-date"]')).toBeVisible();
  expect(espaces(await chaux.locator('[data-role="total-montant"]').innerText())).toBe('0,00 €');
  await expect(chaux.locator('[data-role="total-sans-date"] [role="tooltip"]')).toContainText('1 facture de ce fournisseur sans date lisible n’est pas comptée dans cette période');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await capturer(page, info, '9-facture-sans-date');
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  expect(contenu).toMatch(/Chaux Seule;[^\r\n]*;0,00;[^\r\n]*1 facture sans date lisible non comptée/);
  const fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('input[data-mode="toutes"]').check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('toutes les factures');
  expect(espaces(await chaux.innerText())).toBe('75,00 €');
  await expect(chaux.locator('[data-role="total-sans-date"]')).toHaveCount(0);
});

test('TO8b dates posées puis « Toutes les factures » : le choix tient (sous-titre « toutes les factures », pas de retour aux 12 mois)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  let fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeDe"]').fill('2025-10-01');
  await fenetre.locator('[data-groupe="total"] input[data-cle="periodeA"]').fill('2025-12-31');
  await fenetre.locator('input[data-mode="toutes"]').check();
  await expect(fenetre.locator('input[data-mode="toutes"]')).toBeChecked();
  await expect(fenetre.locator('[data-groupe="total"] input[data-cle="periodeA"]')).toHaveValue('');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('toutes les factures');
  expect(espaces(await celluleDe(page, 'f-beton').innerText())).toBe('100,00 €');
});

test('TO10 l’export suit la période de l’écran : « Toutes les factures » exporte 100,00 € pour Béton, sans remarque de période', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(celluleDe(page, 'f-aciers').locator('[data-role="total-montant"]')).toBeVisible();
  const fenetre = await ouvrirFiltreTotal(page);
  await fenetre.locator('input[data-mode="toutes"]').check();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('toutes les factures');
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-fournisseurs"]').click();
  const contenu = await readFile(await (await attente).path(), 'utf8');
  expect(contenu).toMatch(/Béton Démo;[^\r\n]*;100,00;/);
  expect(contenu).not.toMatch(/factures des 12 derniers mois/);
});

test('PR1 menu « Période » du groupe « Du / Au » : « Mois précédent » remplit les deux dates ; modifier une date à la main repasse sur « Personnalisé » ; « Tout effacer » remet à zéro', async ({ page }, info) => {
  await poserBase(page); // aujourd'hui = dimanche 06/12/2026
  await ouvrir(page);
  await page.locator('[data-action="filtrer-colonne"][data-colonne="total"]').click();
  const fenetre = page.getByRole('dialog');
  const groupe = fenetre.locator('[data-groupe="total"]');
  const menu = groupe.locator('[data-role="periode-prete"]');
  await expect(menu.locator('option')).toHaveText(['Personnalisé', 'Aujourd’hui', 'Hier', 'Semaine courante', 'Semaine précédente', 'Mois courant', 'Mois précédent', '12 derniers mois', 'Année courante']);
  await expect(menu).toHaveValue('personnalise');
  await menu.selectOption('semaine'); // dimanche : la semaine finit ce jour-là
  await expect(groupe.locator('input[data-cle="periodeDe"]')).toHaveValue('2026-11-30');
  await expect(groupe.locator('input[data-cle="periodeA"]')).toHaveValue('2026-12-06');
  await menu.selectOption('mois_precedent');
  await expect(groupe.locator('input[data-cle="periodeDe"]')).toHaveValue('2026-11-01');
  await expect(groupe.locator('input[data-cle="periodeA"]')).toHaveValue('2026-11-30');
  await capturer(page, info, 'PR1-menu-periode');
  await groupe.locator('input[data-cle="periodeDe"]').fill('2026-11-05');
  await expect(menu).toHaveValue('personnalise');
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(sousTitre(page)).toHaveText('du 05/11/2026 au 30/11/2026');
  await page.locator('[data-action="filtrer-colonne"][data-colonne="total"]').click();
  await expect(page.getByRole('dialog').locator('[data-groupe="total"] input[data-cle="periodeDe"]')).toHaveValue('2026-11-05');
  await page.getByRole('dialog').getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(sousTitre(page)).not.toHaveText('du 05/11/2026 au 30/11/2026');
});
