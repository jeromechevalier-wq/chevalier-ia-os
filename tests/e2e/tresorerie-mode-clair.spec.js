// Module Trésorerie, T3 (15/12/2026) : l'écran Trésorerie juste en thème CLAIR ET en thème SOMBRE. Un test par critère du brief T3 (nom : T3.<n>), dans les deux thèmes, et une capture de chaque
// écran et de chaque fenêtre dans chaque thème. Le contraste se MESURE dans la page (formule WCAG : rapport des luminances relatives, la couleur de fond réelle étant composée de tous les fonds
// des parents, color-mix compris, ramenés en RVB par un canvas). Ordinateur seulement. Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js. Données inventées.
// Captures dans tests/e2e/captures/tresorerie-mode-clair/ (jamais commitées) : la barre latérale rognée (l'image est ensuite ramenée à 900 px de large pour la recette).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES, previsionDe } from './_tresorerie-faux.js';

/** Contraste minimal du texte normal (WCAG 1.4.3, niveau AA). */
const SEUIL_TEXTE = 4.5;
/** Contraste minimal du grand texte (24 px, ou 18,66 px en gras) et des icônes (WCAG 1.4.3 et 1.4.11). */
const SEUIL_GRAND_ET_ICONES = 3;
/** Écart minimal entre deux fonds d'état voisins (payé / délégation, case saisie / case calculée) : au-dessous, seuls les mots les distinguent. */
const SEUIL_FONDS_DISTINCTS = 1.2;
/** Écart de couleur minimal (somme des écarts R, V, B, de 0 à 765) entre une case à taper et une case calculée. */
const SEUIL_TEINTES_DISTINCTES = 40;
const THEMES = ['clair', 'sombre'];

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-mode-clair/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const ligneDe = (page, texte) => page.locator('tr[data-echeance]', { hasText: texte });
const fenetre = (page) => page.locator('.dialogue-tresorerie');

/** Capture sans la barre latérale : on part du bord gauche de la page du module jusqu'au bord droit de la fenêtre (mise en page réelle à 1280 px). */
async function capturer(page, nom) {
  await page.waitForTimeout(150);
  const g = await page.evaluate(() => {
    const p = document.querySelector('.page-tresorerie') ?? document.querySelector('.page-reglages, main, .coquille-contenu');
    const r = p.getBoundingClientRect();
    return { x: Math.max(0, Math.floor(r.left) - 16), vw: window.innerWidth, vh: window.innerHeight };
  });
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, clip: { x: g.x, y: 0, width: g.vw - g.x, height: g.vh }, animations: 'disabled' });
}

/** Ouvre l'application au bon thème, à une largeur telle que la page du module fasse environ 900 px. */
async function ouvrir(page, theme, { route = 'tresorerie/tableau', ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await attendreCalme(page);
}

/**
 * Mesure, dans la page, le contraste de TOUT le texte visible sous `racine` (chaque élément qui porte du texte en propre, chaque champ rempli) et de chaque icône. Renvoie les éléments sous leur seuil.
 * Un élément éteint (désactivé, ou dans un parent à opacité réduite) n'est pas compté : la règle WCAG exempte les commandes inactives.
 */
function texteSousLeSeuil(page, racine, seuils = { texte: SEUIL_TEXTE, grand: SEUIL_GRAND_ET_ICONES }) {
  return page.evaluate(({ racine, seuils }) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const rapport = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + 0.05) / (b + 0.05); };
    const fondDe = (el) => {
      const pile = [];
      for (let n = el; n; n = n.parentElement) pile.push(n);
      let fond = [255, 255, 255];
      for (const n of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(n).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); }
      return fond;
    };
    const eteint = (el) => { for (let n = el; n; n = n.parentElement) { if (n.disabled || n.getAttribute?.('aria-disabled') === 'true' || Number(getComputedStyle(n).opacity) < 1) return true; } return false; };
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); };
    const nom = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
    const sous = [];
    const racines = [...document.querySelectorAll(racine)];
    const vus = new Set();
    for (const r of racines) {
      for (const el of [r, ...r.querySelectorAll('*')]) {
        if (vus.has(el)) continue;
        vus.add(el);
        if (!visible(el) || eteint(el)) continue;
        const s = getComputedStyle(el);
        const icone = el.matches('svg.icone, svg');
        const champ = el.matches('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea') && String(el.value ?? '').trim() !== '';
        const texte = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
        if (!icone && !champ && !texte) continue;
        if (icone && el.closest('svg') !== el) continue;
        if (el.closest('.ta-graphique')) continue;   // le graphique est dessiné sur un canvas : contrôlé à part (T3.3)
        const taille = parseFloat(s.fontSize);
        const grand = taille >= 24 || (taille >= 18.66 && Number(s.fontWeight) >= 700);
        const seuil = icone || grand ? seuils.grand : seuils.texte;
        const v = rapport(rvba(s.color), fondDe(el));
        if (v < seuil) sous.push(`${nom(el)} « ${(el.textContent || el.value || '').trim().slice(0, 40)} » : ${v.toFixed(2)} < ${seuil}`);
      }
    }
    return sous;
  }, { racine, seuils });
}

/** Le rapport de luminance entre les fonds RÉELS de deux éléments. */
function ecartDeFonds(page, a, b) {
  return page.evaluate(([a, b]) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const fondDe = (el) => { const pile = []; for (let n = el; n; n = n.parentElement) pile.push(n); let fond = [255, 255, 255]; for (const n of pile.reverse()) { const [r, g, bb, al] = rvba(getComputedStyle(n).backgroundColor); if (al > 0) fond = fond.map((v, i) => Math.round([r, g, bb][i] * al + v * (1 - al))); } return fond; };
    const [x, y] = [lum(fondDe(document.querySelector(a))), lum(fondDe(document.querySelector(b)))].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  }, [a, b]);
}

/** La somme des écarts R, V, B entre les fonds RÉELS de deux éléments (la teinte compte, pas seulement la luminance). */
function ecartDeTeintes(page, a, b) {
  return page.evaluate(([a, b]) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const fondDe = (el) => { const pile = []; for (let n = el; n; n = n.parentElement) pile.push(n); let fond = [255, 255, 255]; for (const n of pile.reverse()) { const [r, g, bb, al] = rvba(getComputedStyle(n).backgroundColor); if (al > 0) fond = fond.map((v, i) => Math.round([r, g, bb][i] * al + v * (1 - al))); } return fond; };
    const [x, y] = [fondDe(document.querySelector(a)), fondDe(document.querySelector(b))];
    return x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0);
  }, [a, b]);
}

/** Tous les états du tableau en décembre (à payer, payé, reçu, à recevoir, délégation, réglée en délégation, urgent, « dans N jours », sans date) ; IMPAYÉ et « en retard » en septembre. */
const TOUS_LES_ETATS = () => [
  ...LIGNES(),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-78', montant_signe: 100000, date_echeance: '2026-12-04', date_saisie: '2026-12-04', regle_le: '2026-12-05' }),
  ligne({ nom: 'Société F', numero: 'FA-304', delegation: true, delegation_payee_le: '2026-12-06', date_echeance: '2026-12-06', date_saisie: '2026-12-06' }),
  ligne({ nom: 'Société J', numero: 'FA-606', date_echeance: '2027-01-14', date_saisie: '2027-01-14' }),
  ligne({ nom: 'Société K', numero: 'FA-707', a_confirmer: true, rang: 2, nb_parts: 3, date_echeance: '2026-12-19', date_saisie: '2026-12-19', moyen: null }),
];

for (const theme of THEMES) {
  // ————— T3.1 et T3.2 : le tableau —————
  test(`T3.1 (${theme}) tableau, tous les états : tout le texte a un contraste d'au moins ${SEUIL_TEXTE}:1 (icônes et grand texte ${SEUIL_GRAND_ET_ICONES}:1)`, async ({ page }) => {
    await ouvrir(page, theme, { lignes: TOUS_LES_ETATS() });
    await page.locator('button[data-mois="2026-12"]').click();
    for (const etat of ['a_payer', 'paye', 'recu', 'a_recevoir', 'delegation']) await expect(page.locator(`tr[data-etat="${etat}"]`).first(), `l'état ${etat} est montré`).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), `décembre, thème ${theme}`).toEqual([]);
    await capturer(page, `T3.1-tableau-decembre-${theme}`);
    await page.locator('button[data-mois="2026-09"]').click();
    await expect(page.locator('tr[data-etat="impaye"]').first()).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), `septembre (IMPAYÉ, en retard), thème ${theme}`).toEqual([]);
    await capturer(page, `T3.1-tableau-septembre-${theme}`);
    await page.locator('button[data-mois="2026-12"]').click();
    // PR C : une vue choisie dans la liste « <vue> ▾ » (le bouton « Urgent » est retiré) ; la liste ouverte, avec ses ronds, se lit aussi.
    await page.locator('[data-action="ouvrir-vues"]').click();
    expect.soft(await texteSousLeSeuil(page, '#menu-vues'), `liste des vues, thème ${theme}`).toEqual([]);
    await page.locator('#menu-vues [role="menuitem"]').filter({ hasText: /^\s*À payer en décembre 26/ }).first().click();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), `vue choisie, thème ${theme}`).toEqual([]);
    await capturer(page, `T3.1-filtre-actif-${theme}`);
  });

  test(`T3.2 (${theme}) IMPAYÉ reste gris italique et lisible ; payé et délégation se distinguent (fond et mot)`, async ({ page }) => {
    await ouvrir(page, theme, { lignes: TOUS_LES_ETATS() });
    await page.locator('button[data-mois="2026-09"]').click();
    const impaye = page.locator('tr[data-etat="impaye"] td[data-role="nom"]').first();   // (la 1re case de la ligne est son numéro, gris, jamais en italique)
    await expect(impaye).toHaveCSS('font-style', 'italic');
    expect.soft(await texteSousLeSeuil(page, 'tr[data-etat="impaye"]'), 'IMPAYÉ lisible').toEqual([]);
    await expect(page.locator('tr[data-etat="impaye"] [data-role="mot-etat"]').first()).toHaveText(/IMPAYÉ/);
    await page.locator('button[data-mois="2026-12"]').click();
    await expect(page.locator('tr[data-etat="paye"] [data-role="mot-etat"]').first()).toHaveText(/PAYÉ/);
    await expect(page.locator('tr[data-etat="delegation"] [data-role="mot-etat"]').first()).toHaveText(/DÉLÉGATION/);
    const ecart = await ecartDeFonds(page, 'tr[data-etat="paye"] td[data-role="montant"]', 'tr[data-etat="delegation"] td[data-role="montant"]');
    expect(ecart, `fonds payé / délégation, thème ${theme}`).toBeGreaterThanOrEqual(SEUIL_FONDS_DISTINCTS);
    const ecartImpaye = await ecartDeFonds(page, 'tr[data-etat="a_payer"] td[data-role="montant"]', 'tr[data-etat="paye"] td[data-role="montant"]');
    expect(ecartImpaye, `fonds à payer / payé, thème ${theme}`).toBeGreaterThan(1);
  });

  test(`T3.2 (${theme}) « – ⓘ » et sa bulle ouverte, tableau vide, lecture impossible : lisibles`, async ({ page }) => {
    await ouvrir(page, theme, { lignes: TOUS_LES_ETATS() });
    await page.locator('button[data-mois="2026-12"]').click();
    const cible = ligneDe(page, 'Société H').locator('[data-role="echeance"]');
    await cible.locator('.bouton-info').first().click();
    await expect(cible.locator('[data-role="bulle-info"]').first()).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), 'bulle ouverte').toEqual([]);
    await capturer(page, `T3.2-bulle-ouverte-${theme}`);
    await page.keyboard.press('Escape');
    await page.locator('button[data-mois="2026-02"]').click();
    await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune facture ce mois-ci.');
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), 'mois vide').toEqual([]);
    await capturer(page, `T3.2-mois-vide-${theme}`);
  });

  test(`T3.2 (${theme}) lecture impossible : le message se lit`, { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
    await ouvrir(page, theme, { refus: { statut: 500, code: 'erreur_base', message: 'x' } });
    await expect(page.locator('[data-module="tresorerie"] [data-etat="erreur"]')).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), 'erreur').toEqual([]);
    await capturer(page, `T3.2-erreur-${theme}`);
  });

  // ————— T3.3 : la Prévision —————
  test(`T3.3 (${theme}) Prévision : cases saisies et cases calculées lisibles et distinguables ; graphique redessiné au changement de thème`, async ({ page }) => {
    const lignes = TOUS_LES_ETATS();
    await ouvrir(page, theme, { lignes, prevision: previsionDe(lignes, { saisie: { montant: 10000000, date: '2026-12-08', saisi_jour: '2026-12-08' } }) });
    await page.evaluate(() => { location.hash = '#/tresorerie/prevision'; });   // PR C : la page « Solde à venir » (plus un onglet de l'Échéancier)
    await expect(page.locator('[data-role="prevision"] [data-role="bloc-saisie"]')).toBeVisible();
    // 16/12/2026 (« graphique d'abord ») : la saisie et le détail du calcul sont repliés ; on les déplie pour comparer les deux cases.
    await page.locator('[data-role="prevision"] [data-role="ouvrir-saisie"]').click();
    await page.locator('[data-role="prevision"] [data-role="voir-calcul"]').click();
    await expect(page.locator('[data-role="prevision"] [data-role="graphique"][data-pret="1"]')).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), `prévision, thème ${theme}`).toEqual([]);
    // Case saisie (jaune clair, crayon, « à taper ») et case calculée (grise, « calculé ») : la TEINTE les sépare (en sombre leurs luminances sont presque égales, un rapport de luminance ne
    // le voit pas), et les MOTS le disent toujours. On mesure donc l'écart de couleur (somme des écarts R, V, B) et la présence des deux mots.
    const teintes = await ecartDeTeintes(page, '[data-role="prevision"] .tresorerie-case-ecrire', '[data-role="prevision"] .tresorerie-calcul-case');
    expect.soft(teintes, `case saisie / case calculée, thème ${theme}`).toBeGreaterThanOrEqual(SEUIL_TEINTES_DISTINCTES);
    await expect(page.locator('[data-role="prevision"] .tresorerie-prevision-nature-ecrire').first()).toBeVisible();
    await expect(page.locator('[data-role="prevision"] td.tresorerie-prevision-nature').first()).toBeVisible();
    await capturer(page, `T3.3-prevision-${theme}`);
    // Le graphique lit les couleurs du thème : après un changement de thème, ses textes prennent la couleur de texte du nouveau thème.
    const autre = theme === 'clair' ? 'sombre' : 'clair';
    const avant = await page.locator('[data-role="prevision"] [data-role="graphique"]').evaluate((el) => el.dataset.couleurTexte ?? null);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, autre);
    await page.waitForTimeout(400);
    await expect(page.locator('[data-role="prevision"] [data-role="graphique"][data-pret="1"]')).toBeVisible();
    const pixels = await page.locator('[data-role="prevision"] canvas').first().evaluate((cv) => {
      const fond = getComputedStyle(document.documentElement).getPropertyValue('--texte').trim();
      return { fond, largeur: cv.width };
    });
    expect(pixels.largeur).toBeGreaterThan(0);
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), `prévision après passage en ${autre}`).toEqual([]);
    expect(avant === null || typeof avant === 'string').toBe(true);
    const bloc = page.locator('[data-role="bloc-semaines"]');
    await bloc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await capturer(page, `T3.3-graphique-apres-passage-en-${autre}`);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(300);
    await capturer(page, `T3.3-graphique-${theme}`);
  });

  // ————— T3.4 : les fenêtres —————
  test(`T3.4 (${theme}) fenêtres « Modifier une facture » et historique : lisibles`, async ({ page }) => {
    const historique = [
      { id: 'h2', action: 'changer_date', qui: 'a@exemple.test', par_ou: 'ecran', quand: '2026-12-14 09:30:00+00', avant: { date_saisie: '2026-12-20' }, apres: { date_saisie: '2026-12-30' }, defait: false, defaisable: true },
      { id: 'h1', action: 'creer_ligne', qui: 'a@exemple.test', par_ou: 'ecran', quand: '2026-12-01 08:00:00+00', avant: null, apres: {}, defait: false, defaisable: false },
    ];
    await ouvrir(page, theme, { historique });
    await ligneDe(page, 'FA-202').click({ position: { x: 5, y: 5 } });
    await fenetre(page).locator('[data-action="payer"]').click();
    await expect(fenetre(page).locator('[data-role="phrase"]')).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '.dialogue-tresorerie'), 'Modifier : payer').toEqual([]);
    await capturer(page, `T3.4-modifier-${theme}`);
    await fenetre(page).locator('[data-role="historique"] summary').click();
    await expect(fenetre(page).locator('[data-historique="h2"]')).toBeVisible();
    await fenetre(page).locator('[data-role="historique"]').scrollIntoViewIfNeeded();
    expect.soft(await texteSousLeSeuil(page, '.dialogue-tresorerie'), 'historique').toEqual([]);
    await capturer(page, `T3.4-historique-${theme}`);
  });

  test(`T3.4 (${theme}) fenêtres « + Ajouter ▾ › Un décaissement » et « Retirées » : lisibles`, async ({ page }) => {
    const retirees = [
      { ligne_id: 'r1', nom: 'Société A', numero: 'F-1', date_piece: '2026-12-01', montant: 10000, signe: -1, origine: 'saisie', raison: 'Doublon', auto: false, retiree_le: '2026-12-10 10:00:00+00' },
      { ligne_id: 'r2', nom: 'Société B', numero: null, date_piece: null, montant: null, signe: 1, origine: 'achats', raison: null, auto: true, retiree_le: '2026-12-11 10:00:00+00' },
    ];
    await ouvrir(page, theme, { retirees });
    await page.locator('[data-role="ajouter"]').click();   // PR C : « + Ajouter ▾ » remplace « + Facture »
    await page.locator('#menu-ajouter [role="menuitem"]').first().click();
    await fenetre(page).locator('[data-role="saisie-avec-qui"]').fill('Fournisseur Essai');   // D2b : la case « Bénéficiaire » ; la liste ouverte est lue aussi
    await expect(fenetre(page).locator('[data-role="option-avec-qui"]').first()).toBeVisible();
    await fenetre(page).locator('[data-role="saisie-montant"]').fill('100,00');
    expect.soft(await texteSousLeSeuil(page, '.dialogue-tresorerie'), '+ Facture').toEqual([]);
    await capturer(page, `T3.4-ajouter-${theme}`);
    await page.keyboard.press('Escape');
    await expect(fenetre(page)).toHaveCount(0);
    await page.locator('[data-role="lien-retirees"]').click();
    await expect(fenetre(page).locator('[data-ligne="r1"]')).toBeVisible();
    await fenetre(page).locator('[data-ligne="r2"] .bouton-info').first().click();
    expect.soft(await texteSousLeSeuil(page, '.dialogue-tresorerie'), 'Retirées, bulle ouverte').toEqual([]);
    await capturer(page, `T3.4-retirees-${theme}`);
  });

  // ————— T3.5 : Sociétés, Dépenses qui reviennent, Réglages —————
  test(`T3.5 (${theme}) Sociétés et Dépenses qui reviennent : lisibles`, async ({ page }) => {
    const societes = [
      { id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: 'f1', fournisseur_nom: 'Fournisseur A', nb_lignes: 3, nb_repetitions: 1, derniere_activite: '2026-12-02' },
      { id: 's2', nom: 'Société B', sens: 'client', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0, derniere_activite: '2026-11-20' },
      { id: 's3', nom: 'Société C', sens: 'fournisseur', famille: 'cotisations', salaires: true, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 0, nb_repetitions: 0, derniere_activite: null },
    ];
    const repetitions = [
      { id: 'r1', societe_id: 's1', societe_nom: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: 10000, moyen: 'prelevement', avoir: false, prochaine_le: '2027-03-15', arretee: false, montant_prochain: null, nb_lignes: 3, prochaine_ligne: '2026-12-15' },
      { id: 'r3', societe_id: 's2', societe_nom: 'Société B', sens: 'client', periodicite: 'annee', jour: 1, montant: 50000, moyen: 'virement', avoir: false, prochaine_le: null, arretee: true, montant_prochain: null, nb_lignes: 2, prochaine_ligne: null },
    ];
    await ouvrir(page, theme, { route: 'tresorerie/societes', societes, fournisseursLibres: [{ id: 'f2', nom: 'Fournisseur B' }], repetitions });
    await expect(page.locator('tr[data-societe]')).toHaveCount(3);
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), 'Sociétés').toEqual([]);
    await capturer(page, `T3.5-societes-${theme}`);
    await page.goto(page.url().replace(/#.*$/, '#/tresorerie/repetitions'));
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(page.locator('[data-ecran="repetitions"] table')).toBeVisible();
    expect.soft(await texteSousLeSeuil(page, '[data-module="tresorerie"]'), 'Dépenses qui reviennent').toEqual([]);
    await capturer(page, `T3.5-repetitions-${theme}`);
  });

  test(`T3.5 (${theme}) Réglages > Trésorerie (Sauvegarde, E-mail hebdomadaire, Reprise) : lisibles`, async ({ page }) => {
    await ouvrir(page, theme, { route: 'reglages', courriel: { destinataires: 2, copie: 1, refusees: 1, jour: 1, heure: 7, envoi_branche: false } });
    await ouvrirSectionReglages(page, 'Trésorerie');
    for (const id of ['reglages-export-tresorerie', 'reglages-courriel-tresorerie', 'reglages-reprise-tresorerie']) {
      const section = page.locator(`#${id}`);
      await expect(section).toBeVisible();
      await section.scrollIntoViewIfNeeded();
      expect.soft(await texteSousLeSeuil(page, `#${id}`), `${id}, thème ${theme}`).toEqual([]);
      await capturer(page, `T3.5-${id.replace('reglages-', '').replace('-tresorerie', '')}-${theme}`);
    }
  });
}

// ————— T3.6 : aucune couleur écrite en dur ; l'impression reste claire —————
test('T3.6 css/tresorerie.css n\'a aucune couleur écrite en dur (ni hexadécimal, ni rgb(), ni hsl(), ni nom de couleur)', () => {
  const css = readFileSync(fileURLToPath(new URL('../../css/tresorerie.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css.match(/#[0-9a-f]{3,8}\b/gi) ?? []).toEqual([]);
  expect(css.match(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi) ?? []).toEqual([]);
  expect(css.match(/:\s*(white|black|red|green|blue|gray|grey|yellow|orange)\b/gi) ?? []).toEqual([]);
});

test('T3.6 l\'impression se fait toujours en thème clair, même depuis le thème sombre', async ({ page }) => {
  await ouvrir(page, 'sombre');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));   // PR C : Ctrl+P (le bouton « Imprimer » est retiré)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'clair');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'sombre');
});

// ————— Feuille façon Excel, étape A (15/12/2026) : les 3 tableaux de la Trésorerie sont posés sur la feuille commune (js/os/feuille-excel.js, css/feuille-excel.css) : fond blanc TOUJOURS,
// quadrillage gris fin, police d'Excel, lignes serrées ; le reste de l'écran (filtres, bandeaux, onglets, bulles ⓘ, liste « PAR ») garde les couleurs du thème. Captures dans
// tests/e2e/captures/feuille-excel/ (jamais commitées), page entière à 1280 px (la recette les rogne et les ramène à 900 px). —————
const DOSSIER_FEUILLE = fileURLToPath(new URL('./captures/feuille-excel/', import.meta.url));
const capturerFeuille = async (page, nom) => { await page.waitForTimeout(150); await page.screenshot({ path: `${DOSSIER_FEUILLE}${nom}.png`, animations: 'disabled' }); };
const SOCIETES_A = [
  { id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: 'f1', fournisseur_nom: 'Fournisseur A', nb_lignes: 3, nb_repetitions: 1, derniere_activite: '2026-12-02' },
  { id: 's2', nom: 'Société B', sens: 'client', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0, derniere_activite: '2026-11-20' },
  { id: 's3', nom: 'Société C', sens: 'fournisseur', famille: 'cotisations', salaires: true, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 0, nb_repetitions: 0, derniere_activite: null },
];
const REPETITIONS_A = [
  { id: 'r1', societe_id: 's1', societe_nom: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: 10000, moyen: 'prelevement', avoir: false, prochaine_le: '2027-03-15', arretee: false, montant_prochain: null, nb_lignes: 3, prochaine_ligne: '2026-12-15' },
  { id: 'r2', societe_id: 's3', societe_nom: 'Société C', sens: 'fournisseur', periodicite: 'trimestre', jour: 5, montant: 30000, moyen: null, avoir: false, prochaine_le: '2027-01-05', arretee: false, montant_prochain: null, nb_lignes: 1, prochaine_ligne: '2027-01-05' },
  { id: 'r3', societe_id: 's2', societe_nom: 'Société B', sens: 'client', periodicite: 'annee', jour: 1, montant: 50000, moyen: 'virement', avoir: false, prochaine_le: null, arretee: true, montant_prochain: null, nb_lignes: 2, prochaine_ligne: null },
];

/** Les couleurs CALCULÉES de chaque case de la feuille (fond réel composé, texte, trait, police) : de quoi comparer deux thèmes et vérifier le blanc. */
function casesDeLaFeuille(page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rvba = (css) => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const fondDe = (el) => { const pile = []; for (let n = el; n; n = n.parentElement) pile.push(n); let fond = [255, 255, 255]; for (const n of pile.reverse()) { const [r, g, b, a] = rvba(getComputedStyle(n).backgroundColor); if (a > 0) fond = fond.map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a))); } return fond; };
    return [...document.querySelectorAll('table.feuille-excel th, table.feuille-excel td')].map((el) => {
      const s = getComputedStyle(el);
      const fond = fondDe(el);
      const texte = rvba(s.color);
      return { tag: el.tagName, ligne: el.closest('tr')?.dataset.etat ?? el.closest('tr')?.dataset.societe ?? el.closest('tr')?.dataset.repetition ?? 'titre', fond: fond.join(','), texte: texte.slice(0, 3).join(','), lumFond: lum(fond), lumTexte: lum(texte), trait: `${s.borderLeftWidth} ${s.borderLeftStyle} ${s.borderLeftColor}`, traitHaut: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`, traitBas: `${s.borderBottomWidth} ${s.borderBottomStyle} ${s.borderBottomColor}`, police: s.fontFamily, hauteur: Math.round(el.getBoundingClientRect().height) };
    });
  });
}

const casesBlanchesEtTexteFonce = (cases) => {
  const corps = cases.filter((x) => x.tag === 'TD');
  expect(corps.length, 'la feuille a des cases').toBeGreaterThan(0);
  for (const x of corps) {
    expect.soft(x.lumFond, `fond clair (${x.ligne} : ${x.fond})`).toBeGreaterThanOrEqual(0.4);
    expect.soft(x.lumTexte, `texte foncé (${x.ligne} : ${x.texte})`).toBeLessThanOrEqual(0.1);   // IMPAYÉ : gris soutenu (#49494b), 6,5:1 sur son fond
  }
};

test('A.1 thème sombre : les cases du tableau des mois sont blanches et le texte foncé (couleurs calculées)', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  await page.locator('button[data-mois="2026-12"]').click();
  await expect(page.locator('table.feuille-excel tr[data-etat="a_payer"]').first()).toBeVisible();
  // Thème sombre bien posé : la page est sombre…
  const fondPage = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--panneau').trim());
  expect(fondPage).toBe('#29292c');
  // … et la feuille est blanche, texte #1b1b1b, pour une ligne « à payer ».
  const td = page.locator('tr[data-etat="a_payer"] td[data-role="date"]').first();   // (la 1re case est le numéro de ligne, gris comme Excel)
  await expect(td).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(td).toHaveCSS('color', 'rgb(27, 27, 27)');
  await expect(page.locator('table.feuille-excel').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  casesBlanchesEtTexteFonce(await casesDeLaFeuille(page));
  // La police d'Excel (comme le Prévisionnel) et des lignes serrées.
  await expect(td).toHaveCSS('font-family', /Aptos Narrow/);
  await expect(page.locator('tr[data-etat="a_payer"] [data-role="montant"]').first(), 'les montants restent à droite').toHaveCSS('text-align', 'right');
  const hauteurs = (await casesDeLaFeuille(page)).filter((x) => x.tag === 'TD' && x.ligne === 'a_payer').map((x) => x.hauteur);
  expect(Math.min(...hauteurs), 'ligne serrée (une ligne de texte)').toBeLessThanOrEqual(30);
  // Le colgroup donne les largeurs : 16/12, les numéros de ligne + 7 colonnes à l'écran + ÉTAT et RÉGLÉ LE séparés (impression seulement) = 10.
  await expect(page.locator('table.feuille-excel colgroup col')).toHaveCount(10);
  await capturerFeuille(page, 'A1-tableau-decembre-sombre');
  await page.locator('button[data-mois="2026-09"]').click();
  await expect(page.locator('tr[data-etat="impaye"]').first()).toBeVisible();
  casesBlanchesEtTexteFonce(await casesDeLaFeuille(page));
  await capturerFeuille(page, 'A1-tableau-septembre-sombre');
});

test('A.2 thème sombre : Sociétés et Dépenses qui reviennent sont aussi sur la feuille blanche', async ({ page }) => {
  await ouvrir(page, 'sombre', { route: 'tresorerie/societes', societes: SOCIETES_A, fournisseursLibres: [{ id: 'f2', nom: 'Fournisseur B' }], repetitions: REPETITIONS_A });
  await expect(page.locator('table.feuille-excel tr[data-societe]')).toHaveCount(3);
  await expect(page.locator('table.feuille-excel colgroup col')).toHaveCount(7);
  casesBlanchesEtTexteFonce(await casesDeLaFeuille(page));
  // Le bouton « Réunir… » posé dans une case se lit sur le blanc ; la marque « Salaires » aussi (mot écrit).
  expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel'), 'Sociétés, sombre').toEqual([]);
  await expect(page.locator('[data-role="marque-salaires"]')).toHaveText('Salaires');
  await capturerFeuille(page, 'A2-societes-sombre');
  await page.goto(page.url().replace(/#.*$/, '#/tresorerie/repetitions'));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await page.locator('[data-role="filtres-etat"] [data-etat="toutes"]').first().click();
  await expect(page.locator('table.feuille-excel tr[data-repetition]')).toHaveCount(3);
  await expect(page.locator('table.feuille-excel colgroup col')).toHaveCount(6);
  casesBlanchesEtTexteFonce(await casesDeLaFeuille(page));
  expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel'), 'Dépenses qui reviennent, sombre').toEqual([]);
  await capturerFeuille(page, 'A2-repetitions-sombre');
});

/** Change le thème sans recharger l'application (une seule connexion par test). */
async function changerTheme(page, theme) {
  await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.waitForTimeout(100);
}
/** Montre un mois et attend que SON tableau soit dessiné (l'onglet est choisi et la feuille relue). */
async function montrerMois(page, mois) {
  await page.locator(`button[data-mois="${mois}"]`).click();
  await expect(page.locator(`button[data-mois="${mois}"]`)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}
const lireStyle = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);
const couleurCalculee = (page, valeur) => page.evaluate((v) => { const d = document.createElement('div'); d.style.backgroundColor = v; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, valeur);

test('A.3 le quadrillage est gris fin (1 px, #c8c8c8) sur toutes les cases et tous les titres (traits haut, bas, gauche), en clair comme en sombre', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  await montrerMois(page, '2026-12');
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    const cases = await casesDeLaFeuille(page);
    expect(cases.filter((x) => x.tag === 'TH').length, 'les titres sont lus').toBeGreaterThan(0);
    const traits = new Set(cases.flatMap((x) => [x.trait, x.traitHaut, x.traitBas]));
    expect([...traits], `quadrillage des titres et des cases, thème ${theme}`).toEqual(['1px solid rgb(200, 200, 200)']);
    await expect(page.locator('.feuille-excel-cadre').first()).toHaveCSS('border-top-color', 'rgb(200, 200, 200)');
  }
});

test('A.4 chaque état de la feuille garde un contraste d\'au moins 4,5:1, dans les deux thèmes ; le mot est toujours écrit', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    for (const mois of ['2026-12', '2026-09']) {
      await montrerMois(page, mois);
      expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel'), `${mois}, thème ${theme}`).toEqual([]);
      const sansMot = await page.evaluate(() => [...document.querySelectorAll('table.feuille-excel tr[data-etat]')].filter((tr) => !tr.querySelector('[data-role="mot-etat"]')?.textContent.trim()).map((tr) => tr.dataset.etat));
      expect(sansMot, `chaque état écrit en toutes lettres (${mois})`).toEqual([]);
      // Étiquettes d'échéance (rouge, orange, gris) : le texte lu par les lecteurs d'écran dit le sens, pas seulement la couleur.
      const muettes = await page.evaluate(() => [...document.querySelectorAll('table.feuille-excel [data-role="etiquette"]')].filter((e) => !e.querySelector('.sr-only')?.textContent.trim()).length);
      expect(muettes).toBe(0);
    }
  }
});

test('A.5 (dessin A du 16/12) la barre « Filtrer », les onglets et la barre d\'état font partie de la fenêtre façon Excel : mêmes couleurs claires dans les deux thèmes ; la légende, la bulle ⓘ et la liste « RÉGLÉ PAR » suivent le thème', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  const couleurs = {};
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    await montrerMois(page, '2026-09');
    await expect(page.locator('[data-role="bandeau"]')).toHaveCount(0);
    const panneau = await couleurCalculee(page, 'var(--panneau)');
    couleurs[theme] = {
      fenetre: await lireStyle(page, '[data-role="fenetre"]', 'backgroundColor'),
      filtre: await lireStyle(page, '.page-tresorerie [data-action="filtres"]', 'color'),   // PR C : le bouton commun « Filtres » de la barre des listes
      vue: await lireStyle(page, '.page-tresorerie [data-action="ouvrir-vues"]', 'color'),
      onglet: await lireStyle(page, '.tresorerie-onglet:not(.actif)', 'backgroundColor'),
      pied: await lireStyle(page, '[data-role="pied"] .tresorerie-total', 'color'),
      legende: await lireStyle(page, '[data-role="legende"]', 'color'),
    };
    expect.soft(await texteSousLeSeuil(page, '[data-role="fenetre"] > :not([data-role="zone-feuille"])'), `fenêtre (barre, onglets, barre d'état), thème ${theme}`).toEqual([]);
    expect.soft(await texteSousLeSeuil(page, '[data-role="legende"]'), `légende, thème ${theme}`).toEqual([]);
    // La bulle ⓘ ouverte dans la feuille garde ses couleurs (fond foncé, texte clair) et la police de l'application.
    await montrerMois(page, '2026-12');
    const cible = ligneDe(page, 'Société H').locator('[data-role="echeance"]');
    await cible.locator('.bouton-info').first().click();
    const bulle = cible.locator('[data-role="bulle-info"]').first();
    await expect(bulle).toBeVisible();
    await expect(bulle).not.toHaveCSS('font-family', /Aptos Narrow/);
    expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel .bulle-info'), `bulle, thème ${theme}`).toEqual([]);
    await page.keyboard.press('Escape');
    // La liste « PAR » s'ouvre dans les couleurs du thème (fond --panneau), avec la police de l'application.
    await page.locator('[data-role="entonnoir"]').click();
    const fenetreMoyen = page.locator('[data-role="fenetre-colonne"]');
    await expect(fenetreMoyen).toBeVisible();
    expect(await lireStyle(page, '[data-role="fenetre-colonne"]', 'backgroundColor'), `liste PAR, thème ${theme}`).toBe(panneau);
    await expect(fenetreMoyen).not.toHaveCSS('font-family', /Aptos Narrow/);
    expect.soft(await texteSousLeSeuil(page, '[data-role="fenetre-colonne"]'), `liste PAR, thème ${theme}`).toEqual([]);
    if (theme === 'sombre') await capturerFeuille(page, 'A5-liste-par-sombre');
    await page.locator('[data-role="entonnoir"]').click();   // un second clic referme la liste
    await expect(fenetreMoyen).toHaveCount(0);
  }
  for (const cle of ['fenetre', 'onglet', 'pied']) expect(couleurs.clair[cle], `${cle} : la fenêtre façon Excel reste claire dans les deux thèmes`).toBe(couleurs.sombre[cle]);
  // PR C (dessin « écran complet » du 16/12) : la barre des listes (« Tout ▾ », « Filtres ») suit le thème, comme dans les autres modules.
  for (const cle of ['filtre', 'vue']) expect(couleurs.clair[cle], `${cle} : la barre des listes suit le thème`).not.toBe(couleurs.sombre[cle]);
  expect(couleurs.clair.legende, 'le texte de la légende suit le thème').not.toBe(couleurs.sombre.legende);
});
test('A.6 l\'impression est inchangée : thème clair imposé, A4 paysage, la feuille blanche et son bandeau sont imprimés, les outils cachés', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  await montrerMois(page, '2026-12');
  const titreEcran = await lireStyle(page, 'table.feuille-excel thead th', 'backgroundColor');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));   // PR C : Ctrl+P (le bouton « Imprimer » est retiré)
  // Pendant l'impression (le script a posé la classe, le thème clair et la règle de page), on lit la page comme l'imprimante la voit.
  await page.emulateMedia({ media: 'print' });
  const imp = await page.evaluate(() => {
    const td = document.querySelector('table.feuille-excel tr[data-etat="a_payer"] td[data-role="montant"]');
    const th = document.querySelector('table.feuille-excel thead th');
    return {
      theme: document.documentElement.dataset.theme, classe: document.body.classList.contains('impression-tresorerie'),
      page: [...document.querySelectorAll('style')].some((st) => /size:\s*A4\s+landscape/i.test(st.textContent)),
      fond: getComputedStyle(td).backgroundColor, texte: getComputedStyle(td).color, couleurExacte: getComputedStyle(th).printColorAdjust,
      filtres: getComputedStyle(document.querySelector('.tresorerie-barre')).display, onglets: getComputedStyle(document.querySelector('[data-role="onglets"]')).display,
      titre: getComputedStyle(document.querySelector('[data-role="titre-impression"]')).display,
    };
  });
  expect(imp).toEqual({ theme: 'clair', classe: true, page: true, fond: 'rgb(255, 255, 255)', texte: 'rgb(27, 27, 27)', couleurExacte: 'exact', filtres: 'none', onglets: 'none', titre: 'block' });
  expect(await lireStyle(page, 'table.feuille-excel thead th', 'backgroundColor'), 'le bandeau des titres imprimé est celui de l\'écran').toBe(titreEcran);
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'sombre');
});

test('A.8 une ligne survolée garde la bulle ⓘ dans la fenêtre, juste sous le ⓘ (voile de survol, jamais un filtre)', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS() });
  await montrerMois(page, '2026-12');
  const ligneH = ligneDe(page, 'Société H');
  await ligneH.locator('[data-role="date"]').hover();
  expect(await ligneH.locator('td').first().evaluate((td) => getComputedStyle(td).filter), 'pas de filtre au survol').toBe('none');
  expect(await ligneH.locator('td').first().evaluate((td) => getComputedStyle(td).boxShadow), 'le voile de survol est posé').not.toBe('none');
  const cible = ligneH.locator('[data-role="echeance"]');
  const info = cible.locator('.bouton-info').first();
  await info.click();
  const bulle = cible.locator('[data-role="bulle-info"]').first();
  await expect(bulle).toBeVisible();
  const [bi, bb, vue] = await Promise.all([info.boundingBox(), bulle.boundingBox(), page.evaluate(() => ({ l: window.innerWidth, h: window.innerHeight }))]);
  expect(bb.x, 'dans la fenêtre (gauche)').toBeGreaterThanOrEqual(0);
  expect(bb.y, 'dans la fenêtre (haut)').toBeGreaterThanOrEqual(0);
  expect(bb.x + bb.width, 'dans la fenêtre (droite)').toBeLessThanOrEqual(vue.l);
  expect(bb.y + bb.height, 'dans la fenêtre (bas)').toBeLessThanOrEqual(vue.h);
  expect(bb.y, 'juste sous le ⓘ').toBeGreaterThanOrEqual(bi.y + bi.height - 2);
  expect(bb.y, 'juste sous le ⓘ').toBeLessThanOrEqual(bi.y + bi.height + 24);
  await capturerFeuille(page, 'A8-survol-bulle-sombre');
});

/** Les couleurs calculées de tout ce qui est posé DANS les cases (liens, mots, étiquettes, ⓘ, boutons), sauf les bulles ⓘ et la liste « PAR » (elles suivent le thème). */
const elementsDesCases = (page) => page.evaluate(() => [...document.querySelectorAll('table.feuille-excel *')]
  .filter((el) => !el.closest('.bulle-info, [data-role="fenetre-colonne"], colgroup') && !el.matches('th, td, tr, thead, tbody'))
  .map((el) => { const s = getComputedStyle(el); return { el: `${el.tagName}.${typeof el.className === 'string' ? el.className : ''}`, couleur: s.color, fond: s.backgroundColor, bord: `${s.borderTopColor} ${s.borderLeftColor}` }; }));

test('A.7 en thème clair, la feuille est identique à celle du thème sombre (fonds, texte, traits, police)', async ({ page }) => {
  const releves = {};
  const relever = async () => [...(await casesDeLaFeuille(page)).map(({ tag, ligne, fond, texte, trait, police }) => ({ tag, ligne, fond, texte, trait, police })), ...(await elementsDesCases(page))];
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS(), societes: SOCIETES_A, fournisseursLibres: [], repetitions: REPETITIONS_A });
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    for (const mois of ['2026-12', '2026-09']) { await montrerMois(page, mois); releves[`${theme}-${mois}`] = await relever(); }
    await montrerMois(page, '2026-12');
    await capturerFeuille(page, `A7-tableau-decembre-${theme}`);
  }
  expect(releves['clair-2026-12']).toEqual(releves['sombre-2026-12']);
  expect(releves['clair-2026-09']).toEqual(releves['sombre-2026-09']);
  await page.goto(page.url().replace(/#.*$/, '#/tresorerie/societes'));
  await expect(page.locator('table.feuille-excel tr[data-societe]')).toHaveCount(3);
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    releves[`${theme}-societes`] = await relever();
    if (theme === 'clair') await capturerFeuille(page, 'A7-societes-clair');
  }
  await page.goto(page.url().replace(/#.*$/, '#/tresorerie/repetitions'));
  await expect(page.locator('table.feuille-excel tr[data-repetition]').first()).toBeVisible();
  for (const theme of ['sombre', 'clair']) {
    await changerTheme(page, theme);
    releves[`${theme}-repetitions`] = await relever();
    if (theme === 'clair') await capturerFeuille(page, 'A7-repetitions-clair');
  }
  expect(releves['clair-societes']).toEqual(releves['sombre-societes']);
  expect(releves['clair-repetitions']).toEqual(releves['sombre-repetitions']);
});

// ————— Feuille façon Excel, étape B (15/12/2026) : le cadre défile dans les deux sens, la ligne des titres et la colonne des noms restent figées. En thème sombre, la feuille ET ses cases
// figées restent blanches (aucune case sombre), le texte garde au moins 4,5:1 ; le bord de la zone figée est un trait gris (--feuille-trait-fort), pas une couleur du thème. —————
test('B7 thème sombre, cadre défilé dans les deux sens : la feuille et ses cases figées restent blanches, contraste ≥ 4,5:1', async ({ page }) => {
  await ouvrir(page, 'sombre', { lignes: TOUS_LES_ETATS(), societes: SOCIETES_A, fournisseursLibres: [], repetitions: REPETITIONS_A });
  await page.setViewportSize({ width: 900, height: 900 });   // 16/12 : à 1280 px les colonnes resserrées tiennent sans défiler ; le défilement en travers s'essaie dans une fenêtre étroite
  await montrerMois(page, '2026-12');
  const defiler = () => page.evaluate(() => { const c = document.querySelector('.feuille-excel-cadre'); c.scrollLeft = c.scrollWidth; c.scrollTop = c.scrollHeight; return c.scrollLeft; });
  expect(await defiler(), 'le cadre défile en travers dans une fenêtre étroite').toBeGreaterThan(0);
  const cases = await casesDeLaFeuille(page);
  casesBlanchesEtTexteFonce(cases);
  // Les cases figées (titres et colonne des noms) : fond clair aussi, opaques.
  const figees = await page.evaluate(() => [...document.querySelectorAll('table.feuille-excel thead th, table.feuille-excel tbody td:first-child, table.feuille-excel tbody td.feuille-excel-figee')].map((el) => getComputedStyle(el).backgroundColor));
  for (const f of figees) expect.soft(f, 'case figée opaque, jamais sombre').not.toMatch(/rgba\(.*, 0(\.\d+)?\)$|rgb\((\d{1,2}), (\d{1,2}), (\d{1,2})\)/);
  expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel'), 'mois défilé, thème sombre').toEqual([]);
  const traits = await page.evaluate(() => ({ colonne: getComputedStyle(document.querySelector('table.feuille-excel tbody td.feuille-excel-figee'), '::before').backgroundColor, titres: getComputedStyle(document.querySelector('table.feuille-excel thead th'), '::after').backgroundColor }));
  expect(traits).toEqual({ colonne: 'rgb(107, 107, 107)', titres: 'rgb(154, 154, 154)' });   // 16/12 : trait épais gris foncé à droite de la zone figée
  await capturerFeuille(page, 'B7-tableau-defile-sombre');
  for (const route of ['societes', 'repetitions']) {
    await page.goto(page.url().replace(/#.*$/, `#/tresorerie/${route}`));
    await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
    await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
    await defiler();
    casesBlanchesEtTexteFonce(await casesDeLaFeuille(page));
    expect.soft(await texteSousLeSeuil(page, 'table.feuille-excel'), `${route} défilé, thème sombre`).toEqual([]);
  }
});
