// PR NGmsg (19/12/2026, dessins validés « NGmsg v2 ») : le message de négociation (fiche du fournisseur › « Message à envoyer ») : facture avant et après, référence, retour au prix d'avant,
// demande d'avoir ; plus le correctif du bouton « Commencer ↓ » (NGmsg.13 : la première ligne du tableau « À décider » n'est plus cachée sous le bandeau fixe).
// Réseau SIMULÉ (window.__accesBase), aucun appel réel ; fournisseur, articles, factures et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Captures : tests/e2e/captures/achatsfournisseurs-message-negociation/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour, basculerThemeParMenu } from './outils.js';
import { neg, jeu, poserBase, ouvrirFiche, cadre, discussion, etatHausse, NOM_A } from './_faux-reseau-fiche-negociation.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-message-negociation/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const esp = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
const capturer = async (page, nom) => { await page.waitForTimeout(400); await cadre(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const jjmmaaaa = (j) => `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}`;

const J_AVANT = () => jour(-60);
const J_APRES = () => jour(-20);
/** Un article en hausse : { id, nom, ref, avant, apres, qAvant, qApres, avoir, factures } ; les chiffres sont inventés comme ceux du dessin. */
const ARTICLES = [
  { k: 'a', nom: 'Enduit de façade gris 25 kg', ref: 'EF-2504', avant: 21.95, apres: 32.37, q: 40, numAvant: 'FA-2025-0412', numApres: 'FA-2026-0877', ecart: 10.42, total: 416.8 },
  { k: 'b', nom: 'Panneau isolant 120 × 40', ref: 'PI-120', avant: 30.79, apres: 34.7, q: 25, numAvant: 'FA-2026-0530', numApres: 'FA-2026-1204', ecart: 3.91, total: 97.75 },
  { k: 'c', nom: 'Tuile plate, nature', ref: 'TP-96', avant: 9.01, apres: 9.54, q: 120, numAvant: 'FA-2026-0545', numApres: 'FA-2026-1210', ecart: 0.53, total: 63.6 },
];
/** Le jeu : toutes les négociations « à négocier » de `articles`, leurs hausses, leurs deux factures (v_td_prix_lignes) et leurs avoirs (v_avoirs_envisageables, rang 1 + détail). */
function jeuMessage(articles = ARTICLES, { sansQuantiteApres = [], sansAvoir = [], sansRef = [] } = {}) {
  const base = jeu();
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null, quantite_periode: 100, quantite_an: 100 };
  const prixLignes = articles.flatMap((a) => [
    { ligne_id: `la-${a.k}`, facture_id: `fa-${a.k}`, numero: a.numAvant, date_prix: J_AVANT(), article_fournisseur_id: `art-${a.k}`, quantite: a.q, montant_ht: a.avant * a.q, prix_net: a.avant },
    { ligne_id: `lb-${a.k}`, facture_id: `fb-${a.k}`, numero: a.numApres, date_prix: J_APRES(), article_fournisseur_id: `art-${a.k}`, quantite: sansQuantiteApres.includes(a.k) ? null : a.q, montant_ht: a.apres * a.q, prix_net: a.apres },
  ]);
  const avoirs = articles.filter((a) => !sansAvoir.includes(a.k)).map((a) => ({ decision_id: `d-${a.k}`, fournisseur_id: 'f-a', unite_prix: 'unité', prix_reference: a.avant, depuis: J_APRES(), raison: null, total: a.total, nb_factures: 1, rang: 1,
    reference_source: 'enregistree', reference_date: J_AVANT(), reference_numero: null, ligne_id: `lb-${a.k}`, facture_id: `fb-${a.k}`, numero: a.numApres, date_facture: J_APRES(), prix_facture: a.apres, quantite: a.q, ecart_unitaire: a.ecart, montant: a.total }));
  return {
    ...base,
    negociations: articles.map((a) => neg({ decision_id: `d-${a.k}`, article_fournisseur_id: `art-${a.k}`, designation: a.nom, reference_fournisseur: sansRef.includes(a.k) ? null : a.ref, unite_prix: 'unité', depuis: jour(-1), jours_depuis: 1, prix_avant: a.apres, date_avant: jour(-1), prix_moyen_avant: a.apres, ...sans })),
    totaux: [], calculs: [], journal: [],
    discussions: articles.map((a) => discussion({ decision_id: `d-${a.k}`, article_fournisseur_id: `art-${a.k}`, etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-1)}T09:00:00Z`, prix_decision: a.apres })),
    aDecider: [], haussesEtat: articles.map((a) => etatHausse(`art-${a.k}`, { prix_premier: a.avant, prix_dernier: a.apres, date_premier: J_AVANT(), date_dernier: J_APRES(), variation_pct: Math.round(((a.apres - a.avant) / a.avant) * 1000) / 10, a_traiter: false, decision: 'a_negocier' })),
    articlesFournisseur: [], cartes: articles.map((a) => ({ article_fournisseur_id: `art-${a.k}`, quantite_periode: 100 })),
    prixLignes, avoirs,
    contacts: [{ id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` }],
  };
}
const ouvrir = async (page, donnees = jeuMessage(), modes = {}) => {
  await page.setViewportSize({ width: 1280, height: 1500 });
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  await cadre(page).locator('[data-action="contacter-groupe"]').click();
  await expect(cadre(page).locator('[data-role="texte-contact"]')).toBeVisible();
};
const zone = (page) => cadre(page).locator('[data-role="texte-contact"]');
const texte = async (page) => esp(await zone(page).inputValue());
const ligneCase = (page, k) => cadre(page).locator(`[data-role="articles-contactes"] li[data-decision="d-${k}"]`);

test('NGmsg-1 un seul article coché : désignation, référence, facture avant et après, « Soit … », retour au prix d’avant, demande d’avoir avec son calcul', async ({ page }) => {
  await ouvrir(page);
  await ligneCase(page, 'b').locator('[data-role="case-article"]').uncheck();
  await ligneCase(page, 'c').locator('[data-role="case-article"]').uncheck();
  await expect.poll(() => texte(page)).toContain('Nous avons relevé une hausse sur cet article :');
  const t = await texte(page);
  expect(t).toContain('Enduit de façade gris 25 kg (Réf. EF-2504)');
  expect(t).toContain(`• Facture avant : FA-2025-0412 du ${jjmmaaaa(J_AVANT())} · 21,95 € HT l’unité · 40 unités`);
  expect(t).toContain(`• Facture après : FA-2026-0877 du ${jjmmaaaa(J_APRES())} · 32,37 € HT l’unité · 40 unités`);
  expect(t).toContain('Soit +47,5 % (de 21,95 € à 32,37 € HT l’unité).');
  expect(t).toContain('Pouvons-nous revenir à 21,95 € HT l’unité ?');
  expect(t).toContain('Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse : 416,80 € HT (écart de 10,42 € × 40 unités) ?');
  expect(t).not.toMatch(/en parler|\bBL\b|bon de livraison/i);
  await capturer(page, 'NGmsg-1-un-article');
});

test('NGmsg-2 trois articles : un tableau aligné, une ligne de total, UNE demande de retour, UNE demande d’avoir ; le total est celui des avoirs écrits sous les cases ; décocher retire l’article et son avoir du total', async ({ page }) => {
  await ouvrir(page);
  const t = await texte(page);
  expect(t).toContain('Nous avons relevé une hausse sur ces articles :');
  const lignes = t.split('\n');
  const entete = lignes.find((l) => l.startsWith('Article (réf.)'));
  expect(entete).toBeTruthy();
  expect(lignes.find((l) => l.startsWith('Enduit')).indexOf('FA-2026-0877')).toBe(entete.indexOf('Facture après'));
  expect(t).toMatch(/Total de l’avoir demandé : 578,15 € HT/);
  expect(t.match(/Pouvons-nous revenir/g)).toHaveLength(1);
  expect(t).toContain('Pouvons-nous revenir, pour ces 3 articles, aux prix de la facture « avant » ?');
  expect(t.match(/Pouvez-vous établir un avoir/g)).toHaveLength(1);
  expect(t).toContain('Pouvez-vous établir un avoir de 578,15 € HT correspondant à l’écart facturé depuis la hausse ?');
  // Le même chiffre que sous les cases ; « Pour toi seulement » lit les carnets depuis le 22/12/2026 (même total partout : EN-5), et cette base n'en a pas : « – ⓘ », jamais un autre montant.
  const sousLesCases = await cadre(page).locator('[data-role="detail-message-article"]').allInnerTexts();
  expect(Math.round(sousLesCases.reduce((n, x) => n + Number(esp(x).match(/Avoir ([\d ]+,\d\d) €/)[1].replace(/ /g, '').replace(',', '.')), 0) * 100)).toBe(57815);
  await expect(cadre(page).locator('[data-role="pour-toi-avoir"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await capturer(page, 'NGmsg-2-tableau');
  // décocher : l'article sort du tableau, de la demande et du total ; recocher le remet
  await ligneCase(page, 'c').locator('[data-role="case-article"]').uncheck();
  await expect.poll(() => texte(page)).toContain('Total de l’avoir demandé : 514,55 € HT');
  const sans = await texte(page);
  expect(sans).not.toContain('Tuile plate');
  expect(sans).toContain('pour ces 2 articles');
  await ligneCase(page, 'c').locator('[data-role="case-article"]').check();
  await expect.poll(() => texte(page)).toContain('Total de l’avoir demandé : 578,15 € HT');
});

test('NGmsg-3 donnée manquante : « Réf. – ⓘ » et « Avoir – ⓘ » avec leur bulle, la ligne reste ; le message omet la référence sans trou et n’écrit aucun total', async ({ page }) => {
  await ouvrir(page, jeuMessage(ARTICLES, { sansQuantiteApres: ['c'], sansAvoir: ['c'], sansRef: ['b'] }));
  // l'écran : une ligne par article, avec « Réf. » et « Avoir »
  const lb = ligneCase(page, 'b');
  await expect(lb).toContainText('Panneau isolant 120 × 40');
  await expect(lb.locator('[data-role="detail-message-article"]')).toContainText(/Réf\.\s*–/);
  await expect(lb.locator('[data-role="donnee-manquante"]').first().locator('[role="tooltip"]')).toHaveText('Référence non lue sur la facture.');
  const lc = ligneCase(page, 'c');
  await expect(lc.locator('[data-role="detail-message-article"]')).toContainText(/Avoir\s*–/);
  await expect(lc.locator('[data-role="detail-message-article"] [data-role="donnee-manquante"]').last().locator('[role="tooltip"]')).toHaveText(/Quantité non lue sur la facture « après »/);
  await expect(ligneCase(page, 'a').locator('[data-role="detail-message-article"]')).toContainText('Réf. EF-2504');
  expect(esp(await ligneCase(page, 'a').locator('[data-role="detail-message-article"]').innerText())).toContain('Avoir 416,80 €');
  // le message
  const t = await texte(page);
  expect(t).toMatch(/^Panneau isolant 120 × 40\s+FA-2026-0530/m);
  expect(t).not.toMatch(/PI-120|Réf\. –|—/);
  expect(t).not.toMatch(/Total de l’avoir|avoir de \d/);
  expect(t).toContain('Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse ?');
  expect(t).toMatch(/Tuile plate, nature\s+FA-2026-0545/);
  await capturer(page, 'NGmsg-3-donnee-manquante');
  // le bloc privé lit les carnets (22/12/2026) : base sans carnets, il le dit
  await expect(cadre(page).locator('[data-role="pour-toi-avoir"] [data-role="donnee-manquante"] [role="tooltip"]')).toContainText('pas encore installé');
});

test('NGmsg-4 dix articles : le tableau reste lisible, la zone défile, rien n’est coupé dans le texte ; deux articles : le tableau dès le deuxième', async ({ page }) => {
  const dix = Array.from({ length: 10 }, (_, i) => ({ k: `x${i}`, nom: `Article de test ${i + 1}${i === 0 ? ' avec une désignation vraiment très longue pour le tableau' : ''}`, ref: `R-${i + 1}`, avant: 10, apres: 11, q: 5, numAvant: `FA-A${i}`, numApres: `FA-B${i}`, ecart: 1, total: 5 }));
  await ouvrir(page, jeuMessage(dix));
  const t = await texte(page);
  for (let i = 1; i <= 10; i += 1) expect(t).toContain(`Article de test ${i}`);
  expect(t).toContain('pour ces 10 articles');
  expect(t).toContain('Total de l’avoir demandé : 50,00 € HT');
  expect(t).toMatch(/Article de test 1 avec une dé…/);
  expect(await zone(page).evaluate((z) => z.scrollHeight > z.clientHeight)).toBe(true);
  await capturer(page, 'NGmsg-4-dix-articles');
});

test('NGmsg-5 aucune écriture, une seule lecture des factures pour tous les articles, jamais de bon de livraison ; le bloc « Pour toi seulement » garde sa ligne d’avoir (« Avoir demandé », 22/12/2026)', async ({ page }) => {
  await ouvrir(page);
  const lecturesFactures = await page.evaluate(() => window.__requetes.filter((r) => r.chemin === '/rest/v1/v_td_prix_lignes' && /date_prix/.test(r.requete.select ?? '') && /numero/.test(r.requete.select ?? '')).length);
  expect(lecturesFactures).toBe(1);
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual([]);
  const ecran = await cadre(page).innerText();
  expect(ecran).not.toMatch(/\bBL\b|bon de livraison/i);
  const interne = esp(await cadre(page).locator('[data-role="pour-toi"]').innerText());
  expect(interne).toMatch(/Avoir demandé :\s*–/);
  await zone(page).fill('Texte modifié à la main');
  await expect(zone(page)).toHaveValue('Texte modifié à la main');
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual([]);
});

test('NGmsg-6 facture « avant » introuvable : « – ⓘ Facture non retrouvée » sur la ligne, l’article sort du tableau mais sa demande de retour reste', async ({ page }) => {
  const donnees = jeuMessage();
  donnees.prixLignes = donnees.prixLignes.filter((l) => !(l.article_fournisseur_id === 'art-c' && l.date_prix === J_AVANT()));
  await ouvrir(page, donnees);
  await expect(ligneCase(page, 'c')).toContainText('Facture non retrouvée');
  await expect(ligneCase(page, 'c').locator('[data-role="detail-message-article"] [data-role="donnee-manquante"]').last().locator('[role="tooltip"]')).toContainText('Facture non retrouvée');
  const t = await texte(page);
  expect(t).not.toMatch(/^Tuile plate, nature\s+FA-/m);
  expect(t).toMatch(/• Tuile plate, nature \(Réf\. TP-96\) : de 9,01 € à 9,54 € HT l’unité/);
  expect(t).toContain('pour ces 3 articles, aux prix d’avant la hausse');
});

// ------------------------------------------------------------------ NGmsg.13 : « Commencer ↓ » ne cache plus la première hausse sous le bandeau fixe
const GROSSES = [['Béton prêt à l’emploi', 100, 110, 60], ['Parpaing plein 20', 50, 54, 100], ['Sable fin 0/4', 30, 33, 100], ['Gravier 6/10', 20, 21, 200], ['Cheville 8 mm', 10, 10.5, 200]];
function jeuDecider() {
  const base = jeu();
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null };
  const hausses = GROSSES.map(([nom, avant, apres, q], i) => ({ id: `art-h${i}`, nom, avant, apres, q }));
  return {
    ...base,
    negociations: [neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment 35 kg', unite_prix: 'sac', depuis: jour(-9), jours_depuis: 9, prix_avant: 112, date_avant: jour(-9), prix_moyen_avant: 104, quantite_periode: 110, quantite_an: 110, ...sans })],
    totaux: [], calculs: [], journal: [],
    discussions: [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-9)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })],
    aDecider: hausses.map((h) => h.id),
    haussesEtat: [etatHausse('art-cim', { prix_premier: 100, prix_dernier: 112, a_traiter: false, decision: 'a_negocier' }), ...hausses.map((h) => etatHausse(h.id, { prix_premier: h.avant, prix_dernier: h.apres }))],
    nomsHausses: Object.fromEntries(hausses.map((h) => [h.id, h.nom])),
    articlesFournisseur: hausses.map((h) => ({ id: h.id, fournisseur_id: 'f-a', designation: h.nom, unite: 'lot' })),
    cartes: [{ article_fournisseur_id: 'art-cim', quantite_periode: 110 }, ...hausses.map((h) => ({ article_fournisseur_id: h.id, quantite_periode: h.q }))],
    prixLignes: [{ date_prix: jour(-700) }],
    contacts: [{ id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` }],
  };
}
/** Le bas du bandeau fixe de la page (onglets) : tout ce qui est collé en haut de la fenêtre. */
const basDuBandeau = (page) => page.evaluate(() => {
  let bas = 0;
  for (const e of document.querySelectorAll('body *')) {
    const s = getComputedStyle(e);
    if ((s.position === 'sticky' || s.position === 'fixed') && e.getBoundingClientRect().height > 0) {
      const r = e.getBoundingClientRect();
      if (r.top <= 1 && r.bottom < window.innerHeight / 2 && r.width > window.innerWidth / 3) bas = Math.max(bas, r.bottom);
    }
  }
  return bas;
});
test('NGmsg-13 « Commencer ↓ » : la première ligne du tableau « À décider » est entièrement visible, jamais sous un bandeau fixe (fenêtre 1280 × 700)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await poserBase(page, jeuDecider());
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  await cadre(page).locator('[data-action="faire-commencer"]').click();
  await expect(cadre(page).locator('[data-action="negocier-hausse"]').first()).toBeFocused();
  await page.waitForTimeout(500);
  const premiere = cadre(page).locator('[data-role="ligne-nouvelle-hausse"]').first();
  const boite = await premiere.boundingBox();
  const bas = await basDuBandeau(page);
  // 20/12/2026 : le cadre vit dans l'écran Négociations du fournisseur, qui n'a pas de barre d'onglets fixe (page hors famille) : `bas` vaut 0 ici ; la règle reste « jamais sous un bandeau fixe ».
  expect(boite.y).toBeGreaterThanOrEqual(bas - 1); // pas cachée dessous
  expect(boite.y + boite.height).toBeLessThanOrEqual(700); // entièrement dans la fenêtre
  await page.screenshot({ path: `${DOSSIER}NGmsg-13-commencer.png`, animations: 'disabled' });
});

test('NGmsg-13b « Contacter » et « Noter sa réponse » posent aussi leur cible sous le bandeau fixe (un seul réglage de marge pour les trois gestes)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  const donnees = jeuDecider();
  donnees.aDecider = []; donnees.haussesEtat = donnees.haussesEtat.slice(0, 1);
  await poserBase(page, donnees);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  await cadre(page).locator('[data-action="faire-contacter"]').click();
  await expect(cadre(page).locator('[data-role="encart-contact"]')).toBeVisible();
  await page.waitForTimeout(500);
  const encart = await cadre(page).locator('[data-role="encart-contact"]').boundingBox();
  const bas = await basDuBandeau(page);
  expect(encart.y).toBeGreaterThanOrEqual(bas - 1);
  // la note d'appel (geste « Noter sa réponse ↓ ») : la même marge de défilement que l'encart, au moins aussi haute que le bandeau
  const marge = (role) => cadre(page).locator(`[data-role="${role}"]`).evaluate((e) => parseFloat(getComputedStyle(e).scrollMarginTop));
  const margeNote = await marge('note-appel');
  expect(margeNote).toBe(await marge('encart-contact'));
  expect(margeNote).toBeGreaterThanOrEqual(bas - 1);
});

// ------------------------------------------------------------------ « Factures citées dans ce message », « Copier » sous le message, bulle « détail » nettoyée (22/12/2026, dessins validés, pages 5 et 6)
const jjmmaa = (j) => `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(2, 4)}`;
/** Trois articles ; b et c ont la MÊME facture « après » (fb-b, numéro avec une barre oblique) ; la facture « avant » de c n'a pas de fichier. */
function jeuFactures() {
  const articles = ARTICLES.map((a) => (a.k === 'a' ? a : { ...a, numApres: 'FA 2026/1204' }));
  const d = jeuMessage(articles);
  for (const l of d.prixLignes) if (l.facture_id === 'fb-c') l.facture_id = 'fb-b';
  for (const l of d.avoirs) if (l.facture_id === 'fb-c') l.facture_id = 'fb-b';
  return { ...d, fichiers: { 'fa-a': 'essai/fa-a.pdf', 'fb-a': 'essai/fb-a.pdf', 'fa-b': 'essai/fa-b.pdf', 'fb-b': 'essai/fb-b.pdf', 'fa-c': null } };
}
const liste = (page) => cadre(page).locator('[data-role="factures-citees"]');
const citees = (page) => liste(page).locator('[data-role="facture-citee"]');
const citee = (page, id) => liste(page).locator(`[data-role="facture-citee"][data-facture="${id}"]`);
const lecturesChemins = (page) => page.evaluate(() => window.__requetes.filter((r) => r.chemin === '/rest/v1/factures' && r.requete.select === 'id,fichier_path').length);

test('4A-1 bulle « détail » : ni prix moyen, ni « Moins cher ailleurs », ni « Surcoût » ; « Dernier prix » et « Ouvrir la facture » toujours là', async ({ page }) => {
  const d = jeuFactures();
  Object.assign(d.discussions[0], { facture_origine_id: 'fb-a', facture_origine_numero: 'FA-2026-0877', facture_origine_date: J_APRES() });
  await ouvrir(page, d);
  const detail = cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-a"] [data-role="voir-detail-article"]');
  await detail.locator('summary').click();
  await expect(detail).toContainText(/Dernier prix\s+32,37/);
  await expect(detail.locator('[data-role="ouvrir-facture"]')).toHaveText('Ouvrir la facture');
  await expect(detail).not.toContainText(/prix moyen|moins cher ailleurs|surcoût/i);
  await capturer(page, '4A-1-bulle-detail');
});

test('4A-3 « Copier » est sous la zone de texte, la liste des factures dessous ; un clic note le contact par UN appel', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, jeuFactures());
  await expect(citees(page)).toHaveCount(5);
  const copier = cadre(page).locator('[data-action="copier-texte"]');
  const [z, c, l] = [await zone(page).boundingBox(), await copier.boundingBox(), await liste(page).boundingBox()];
  expect(c.y).toBeGreaterThanOrEqual(z.y + z.height);
  expect(l.y).toBeGreaterThanOrEqual(c.y + c.height);
  expect(c.width).toBeLessThan(200); // un bouton, pas une barre sur toute la largeur
  await copier.click();
  await expect(cadre(page).locator('[data-role="copie-notee"]')).toBeVisible();
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['noter_contacts_groupes']);
  await capturer(page, '4A-3-apres-copie');
});

test('4A-4, 4A-5, 4A-6 et 4A-9 la liste : sans doublon, par date ; décocher retire ses factures ; sans fichier : « – ⓘ » ; UNE lecture des chemins, jamais au rendu', async ({ page }) => {
  await ouvrir(page, jeuFactures());
  await expect(liste(page).locator('[data-action="telecharger-facture"]')).toHaveCount(4);
  await expect(liste(page)).toContainText('Factures citées dans ce message :');
  expect((await citees(page).locator('> span:first-child').allInnerTexts())).toEqual([
    `FA-2025-0412 du ${jjmmaa(J_AVANT())}`, `FA-2026-0530 du ${jjmmaa(J_AVANT())}`, `FA-2026-0545 du ${jjmmaa(J_AVANT())}`, `FA 2026/1204 du ${jjmmaa(J_APRES())}`, `FA-2026-0877 du ${jjmmaa(J_APRES())}`]);
  // 4A-6 : la facture sans fichier
  await expect(citee(page, 'fa-c').locator('[role="tooltip"]')).toHaveText('Pas de fichier pour cette facture');
  await expect(citee(page, 'fa-c').locator('[data-action="telecharger-facture"], a')).toHaveCount(0);
  await capturer(page, '4A-4-liste');
  await basculerThemeParMenu(page);
  await citee(page, 'fa-c').locator('[data-role="info"]').focus(); // la bulle de la facture sans fichier, dans l'autre thème
  await page.waitForTimeout(400);
  const b = await liste(page).boundingBox();
  await page.screenshot({ path: `${DOSSIER}4A-4-liste-autre-theme.png`, animations: 'disabled', fullPage: true, clip: { x: b.x - 20, y: b.y + await page.evaluate(() => window.scrollY) - 120, width: b.width + 40, height: b.height + 160 } });
  // 4A-5 : b décoché, sa facture « avant » sort, la facture partagée avec c reste ; c décoché aussi, elle sort
  await ligneCase(page, 'b').locator('[data-role="case-article"]').uncheck();
  await expect(citees(page)).toHaveCount(4);
  await expect(citee(page, 'fb-b')).toHaveCount(1);
  await ligneCase(page, 'c').locator('[data-role="case-article"]').uncheck();
  await expect(citees(page)).toHaveCount(2);
  await ligneCase(page, 'a').locator('[data-role="case-article"]').uncheck();
  await expect(liste(page)).toBeHidden(); // aucune facture citée : pas de bloc
  await ligneCase(page, 'b').locator('[data-role="case-article"]').check();
  await expect(citees(page)).toHaveCount(2);
  expect(await lecturesChemins(page)).toBe(1); // 4A-9
});

test('4A-7 « ↓ télécharger » : un seul lien demandé, au clic, et le fichier porte la date et le numéro nettoyé ; un échec est dit et la ligne reste', async ({ page }) => {
  await ouvrir(page, jeuFactures());
  const liens = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/storage/') && r.methode === 'POST').map((r) => r.chemin));
  const bouton = citee(page, 'fb-b').locator('[data-action="telecharger-facture"]');
  await expect(bouton).toHaveText('↓ télécharger');
  expect(await liens()).toEqual([]);
  const attente = page.waitForEvent('download');
  await bouton.click();
  expect((await attente).suggestedFilename()).toBe(`${J_APRES()}-FA-2026-1204.pdf`);
  expect(await liens()).toEqual(['/storage/v1/object/sign/factures/essai/fb-b.pdf']);
  await expect(bouton).toBeEnabled();
  await page.evaluate(() => { window.__mode.telechargement = 'panne'; });
  await bouton.click();
  await expect(page.locator('.toast', { hasText: 'Fichier introuvable.' })).toBeVisible();
  await expect(bouton).toBeEnabled();
});

test('4A-7 bis une facture rangée en image : le fichier téléchargé garde son extension', async ({ page }) => {
  const d = jeuFactures();
  await ouvrir(page, { ...d, fichiers: { ...d.fichiers, 'fb-b': 'essai/fb-b.jpg' } });
  const attente = page.waitForEvent('download');
  await citee(page, 'fb-b').locator('[data-action="telecharger-facture"]').click();
  expect((await attente).suggestedFilename()).toBe(`${J_APRES()}-FA-2026-1204.jpg`);
});

test('4A-8 la lecture des fichiers échoue : « – ⓘ » sur chaque ligne et « Réessayer » ; le message et « Copier » marchent ; « Réessayer » remplit la liste', async ({ page }) => {
  await ouvrir(page, jeuFactures(), { fichiers: 'panne' });
  await expect(citees(page).locator('[role="tooltip"]')).toHaveCount(5);
  await expect(citees(page).first().locator('[role="tooltip"]')).toHaveText('Pas disponible pour l’instant : les fichiers des factures n’ont pas pu être lus.');
  await expect(cadre(page).locator('[data-action="copier-texte"]')).toBeEnabled();
  expect(await texte(page)).toContain('Nous avons relevé une hausse sur ces articles :');
  await capturer(page, '4A-8-panne');
  await page.evaluate(() => { window.__mode.fichiers = null; });
  await liste(page).locator('[data-action="reessayer-fichiers"]').click();
  await expect(liste(page).locator('[data-action="telecharger-facture"]')).toHaveCount(4);
  await expect(liste(page).locator('[data-action="reessayer-fichiers"]')).toHaveCount(0);
});

test('4A-10 un article parti d’une facture : le message cite cette facture, la liste aussi ; texte retouché à la main : la liste suit toujours les cases', async ({ page }) => {
  const d = jeuFactures();
  Object.assign(d.discussions[0], { facture_origine_id: 'fb-a', facture_origine_numero: 'FA-2026-0877', facture_origine_date: J_APRES(), prix_facture_origine: 32.37, prix_reference_garde: 21.95 });
  await ouvrir(page, d);
  expect(await texte(page)).toContain('Votre facture FA-2026-0877');
  await expect(citee(page, 'fb-a').locator('[data-action="telecharger-facture"]')).toBeVisible();
  await expect(citee(page, 'fa-a')).toHaveCount(0); // sa facture « avant » n'est pas dans ce message
  await zone(page).fill('Bonjour, un texte à moi.');
  await ligneCase(page, 'a').locator('[data-role="case-article"]').uncheck();
  await expect(citee(page, 'fb-a')).toHaveCount(0);
  expect(await texte(page)).toBe('Bonjour, un texte à moi.');
});
