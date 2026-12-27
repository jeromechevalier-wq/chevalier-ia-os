// N2 (24/12/2026) : l'écran Négociations d'un fournisseur en liste à onglets (spec validée). Un test par critère, nommé par son numéro, avec une capture.
// Réseau SIMULÉ, données et montants inventés. Ordinateur seulement. Captures : tests/e2e/captures/achatsfournisseurs-negociation-onglets/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { neg, jeu, poserBase, ouvrirFiche, cadre, discussion, etatHausse, ouvrirFicheSeule, NOM_A } from './_faux-reseau-fiche-negociation.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-negociation-onglets/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
// 5 grosses hausses (600, 400, 300, 200, 100 € par an) et 6 petites (45, 40, 40, 35, 30, 30 = 220) : de quoi vérifier qu'elles sont toutes dans le même tableau, triées.
const GROSSES = [['Béton prêt à l’emploi', 100, 110, 60], ['Parpaing plein 20', 50, 54, 100], ['Sable fin 0/4', 30, 33, 100], ['Gravier 6/10', 20, 21, 200], ['Cheville 8 mm', 10, 10.5, 200]];
const PETITES = [['Vis 4x40', 10, 10.5, 90], ['Joint silicone', 10, 10.4, 100], ['Colle carrelage', 10, 10.2, 200], ['Équerre 40', 10, 10.35, 100], ['Rondelle M8', 10, 10.3, 100], ['Manchon PVC', 10, 10.15, 200]];
function jeuNG(x = {}) {
  const base = jeu();
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null };
  const hausses = [...GROSSES, ...PETITES].map(([nom, avant, apres, q], i) => ({ id: `art-h${i}`, nom, avant, apres, q }));
  const haussesEtat = [etatHausse('art-cim', { prix_premier: 100, prix_dernier: 112, a_traiter: false, decision: 'a_negocier' }),
    ...hausses.map((h) => etatHausse(h.id, { prix_premier: h.avant, prix_dernier: h.apres }))];
  return {
    ...base,
    negociations: [neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment 35 kg', unite_prix: 'sac', depuis: jour(-9), jours_depuis: 9, prix_avant: 112, date_avant: jour(-9), prix_moyen_avant: 104, quantite_periode: 110, quantite_an: 110, ...sans })],
    totaux: [], calculs: [],
    journal: [
      { id: 'jc-1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact', ecrit_le: `${jour(-5)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false },
      { id: 'jn-1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'suivi', ecrit_le: `${jour(-3)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: 'Il doit rappeler', prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false },
    ],
    discussions: [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'en_discussion', contacte_le: `${jour(-5)}T09:00:00Z`, decide_le: `${jour(-9)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })],
    aDecider: hausses.map((h) => h.id), haussesEtat, nomsHausses: Object.fromEntries(hausses.map((h) => [h.id, h.nom])),
    articlesFournisseur: hausses.map((h) => ({ id: h.id, fournisseur_id: 'f-a', designation: h.nom, unite: 'lot' })),
    cartes: [{ article_fournisseur_id: 'art-cim', quantite_periode: 110 }, ...hausses.map((h) => ({ article_fournisseur_id: h.id, quantite_periode: h.q }))],
    prixLignes: [{ date_prix: jour(-700) }],
    contacts: [{ id: 'c1', fournisseur_id: 'f-a', nom: 'Contact Comptoir', telephone: '04 00 00 00 02', email: 'comptoir@exemple.test', principal: true, cree_le: `${jour(-20)}T09:00:00Z` }],
    ...x,
  };
}
// Étape 4 des hausses (22/12/2026) : les montants viennent des carnets de la base. Mêmes chiffres qu'avant pour l'enjeu : ciment (112 − 100) × 110 = 1 320 €, hausses à décider 600 + … + 30 = 1 820 €.
const carnetsNG = () => carnetsSimples({ cim: { reference: 100, dernier: 112, avant: 60, apres: 50 } },
  { annuels: Object.fromEntries([...GROSSES, ...PETITES].map(([, avant, apres, q], i) => [`art-h${i}`, { total: Math.round((apres - avant) * q * 50) / 100, enjeu: Math.round((apres - avant) * q * 100) / 100 }])) });
const ouvrir = async (page, donnees = jeuNG(), modes = {}) => {
  await poserFauxCarnets(page, carnetsNG());
  await poserBase(page, donnees, modes);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
};

const terminee = () => neg({ decision_id: 'd-fin', article_fournisseur_id: 'art-fin', designation: 'Treillis soudé', unite_prix: 'lot', etat: 'negociee', resultat: 'obtenu', prix_avant: 130, prix_obtenu: 120, economies_an: 200, saisi_le: `${jour(-2)}T09:00:00Z`, depuis: jour(-30), jours_depuis: 30, date_avant: jour(-30), prix_moyen_avant: 110, quantite_periode: 20, quantite_an: 20, surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null });
const complet = () => { const j = jeuNG(); return { ...j, negociations: [...j.negociations, terminee()], discussions: [...j.discussions, discussion({ decision_id: 'd-fin', article_fournisseur_id: 'art-fin', etat: 'negociee', contacte_le: `${jour(-4)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 130, prix_reference_garde: 115 })] }; };
const aller = async (page, onglet) => { await cadre(page).locator(`[data-onglet="${onglet}"]`).first().click(); await expect(cadre(page).locator(`[data-role="onglet-contenu"][data-onglet="${onglet}"]`)).toBeVisible(); };
const jaunes = (page) => cadre(page).locator('.bouton-principal:visible');
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const capturerDeuxThemes = async (page, nom) => { await theme(page, 'clair'); await capturer(page, `${nom}-clair`); await theme(page, 'sombre'); await capturer(page, `${nom}-sombre`); };
// Deux articles en cours (le ciment, et le béton dont on a décidé de négocier la hausse).
const BETON = 'Béton prêt à l’emploi';
const deux = () => {
  const j = complet();
  j.negociations.push(neg({ decision_id: 'd-bet', article_fournisseur_id: 'art-h0', designation: BETON, unite_prix: 'lot', depuis: jour(-2), jours_depuis: 2, prix_avant: 110, date_avant: jour(-2), prix_moyen_avant: 104, quantite_periode: 60, quantite_an: 60, surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null, reference_decision_id: null }));
  j.discussions.push(discussion({ decision_id: 'd-bet', article_fournisseur_id: 'art-h0', etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-2)}T09:00:00Z`, prix_decision: 110, prix_reference_garde: 100 }));
  j.aDecider = j.aDecider.filter((id) => id !== 'art-h0');
  return j;
};
// La note se prend sur un article déjà contacté : le béton l’est aussi.
const deuxContactes = () => {
  const j = deux();
  Object.assign(j.discussions.at(-1), { etat: 'en_discussion', contacte_le: `${jour(-1)}T09:00:00Z` });
  j.journal.push({ ...j.journal[0], id: 'jc-bet', decision_id: 'd-bet', article_fournisseur_id: 'art-h0', ecrit_le: `${jour(-1)}T09:00:00Z` });
  return j;
};
/** 27/12/2026 : « Tous les contacts » et « Pour toi seulement » sont repliés à l'ouverture de la fenêtre. */
const deplier = async (page) => { const fermes = page.locator('.nf-dialogue details.nf-repli:not([open]) > summary'); for (let reste = await fermes.count(); reste > 0; reste -= 1) await fermes.first().click(); };
const contacter = async (page) => { await cadre(page).locator('[data-action="contacter-groupe"]').click(); await expect(page.locator('[data-role="encart-contact"]')).toBeAttached(); await deplier(page); };
const fen = (page) => page.locator('[data-role="encart-contact"]');

test('N2-1 à N2-4 quatre onglets avec leur nombre, plus de ronds ni de bandeau, l’onglet et le bouton jaune de la chose à faire', async ({ page }) => {
  await ouvrir(page, complet());
  const c = cadre(page);
  await expect(c.locator('[data-role="etapes"], [data-role="a-faire"]')).toHaveCount(0);
  await expect(c).not.toContainText('À faire maintenant');
  await expect(c.locator('[data-role="nombre-onglet"]')).toHaveText([' (11)', ' (1)', ' (1)', /\(\d+\)/]);
  await expect(c.locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'a-decider');
  await expect(c.locator('.nf-onglet-agir')).toHaveCount(1);
  await expect(jaunes(page)).toHaveCount(1);
  await expect(jaunes(page)).toHaveAttribute('data-action', 'negocier-hausse');
  await capturer(page, 'n2-1-sans-ronds-ni-bandeau');
  await capturerDeuxThemes(page, 'n2-2-onglets');
  await capturer(page, 'n2-4-un-seul-jaune');
});

test('N2-5 l’onglet est dans l’adresse ; recharger et revenir en arrière le gardent', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await expect(page).toHaveURL(/negociations\/f-a\/en-cours$/);
  await aller(page, 'terminees');
  await page.goBack();
  await expect(cadre(page).locator('[data-role="onglet-contenu"]')).toHaveAttribute('data-onglet', 'en-cours');
  await capturer(page, 'n2-5-adresse-onglet');
});

test('N2-5 bis un clic sur un onglet ne fait pas remonter la page', async ({ page }) => {
  await ouvrir(page, complet());
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.evaluate(() => window.scrollTo(0, 100));
  const avant = await page.evaluate(() => Math.round(window.scrollY));
  expect(avant).toBeGreaterThan(50);
  await cadre(page).locator('[data-onglet="en-cours"]').first().evaluate((e) => e.click());
  await expect(page).toHaveURL(/\/en-cours$/);
  await page.waitForTimeout(300);
  expect(Math.abs((await page.evaluate(() => Math.round(window.scrollY))) - avant)).toBeLessThanOrEqual(2);
});

test('N2-7 « En cours » : colonnes, avoir demandé, pastille', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  const ligne = cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-cim"]');
  await expect(ligne).toContainText('Réponse attendue');
  await expect(ligne.locator('[data-role="avoir-article"]')).toContainText('600,00');
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"]')).toContainText('avoir demandé');
  await capturerDeuxThemes(page, 'n2-7-en-cours');
});

test('N2-8 deux articles en cours : « Relancer » d’une ligne coche ce seul article, le bouton du haut les coche tous', async ({ page }) => {
  await ouvrir(page, deux());
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-role="ligne-en-cours"][data-decision="d-cim"] [data-action="relancer-ligne"]').click();
  await expect(fen(page).locator('[data-role="case-article"]')).toHaveCount(2);
  await expect(fen(page).locator('[data-role="case-article"]:checked')).toHaveCount(1);
  await capturer(page, 'n2-8-une-ligne');
  await page.keyboard.press('Escape');
  await contacter(page);
  await expect(fen(page).locator('[data-role="case-article"]:checked')).toHaveCount(2);
  await capturer(page, 'n2-8-bouton-du-haut');
});

test('N2-9 a à e, fenêtre « Contacter » : contacts (ajouter, modifier, rendre principal, retirer et annuler), « Pour toi », message, référence, « Copier » puis « Annuler », factures citées', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, complet());
  await contacter(page);
  const contact = (nom) => fen(page).locator('[data-role="contact"]').filter({ hasText: nom });
  // a : ajouter, modifier, rendre principal
  await fen(page).locator('[data-action="contact-ajouter"]').click();
  await fen(page).locator('[data-champ="contact-nom"]').fill('Contact Livraisons');
  await fen(page).locator('[data-champ="contact-email"]').fill('livraisons@exemple.test');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  await expect(contact('Contact Livraisons')).toBeVisible();
  await expect(fen(page).locator('[data-role="contact-formulaire"]')).toHaveCount(0); // le formulaire se referme
  await contact('Contact Livraisons').locator('[data-action="contact-modifier"]').click();
  await fen(page).locator('[data-champ="contact-nom"]').fill('Contact Dépôt');
  await fen(page).locator('[data-champ="contact-telephone"]').fill('04 00 00 00 09');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  await expect(contact('Contact Dépôt')).toContainText('04 00 00 00 09');
  await expect(fen(page).locator('[data-role="contact-formulaire"]')).toHaveCount(0);
  await contact('Contact Dépôt').locator('[data-action="contact-rendre-principal"]').click();
  await expect(fen(page).locator('[data-role="contact"]').first()).toContainText('Contact Dépôt');
  // b : retirer (avec confirmation), puis annuler
  await contact('Contact Comptoir').locator('[data-action="contact-retirer"]').click();
  await page.locator('.dialogue:not(.nf-dialogue) button', { hasText: 'Retirer' }).click();
  await expect(contact('Contact Comptoir')).toHaveCount(0);
  await page.locator('[data-action="toast-action"]').click();
  await expect(contact('Contact Comptoir')).toBeVisible();
  expect(await page.evaluate(() => window.__actions.map((x) => x.action))).toEqual(expect.arrayContaining(['ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur']));
  // c : « Pour toi seulement », le message, la date et le prix de référence
  await expect(fen(page).locator('[data-role="repli-pour-toi"] > summary')).toHaveText('Pour toi seulement, jamais envoyé'); // 27/12/2026 : le titre est celui du bloc replié
  await expect(fen(page).locator('[data-role="texte-contact"]')).toHaveValue(/Ciment 35 kg/);
  await expect(fen(page).locator('input[data-champ="date-reference"][data-decision="d-cim"]')).toBeVisible();
  await expect(fen(page).locator('input[data-champ="prix-reference"][data-decision="d-cim"]')).toBeVisible();
  // e : les factures citées dans le message
  await expect(fen(page).locator('[data-role="facture-citee"]').first()).toBeVisible();
  await capturer(page, 'n2-9-contacter');
  // d : « Copier » note le contact, « Annuler » le retire
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toContainText('C’est noté');
  await capturer(page, 'n2-9-copie-notee');
  await fen(page).locator('[data-action="annuler-copie"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toHaveCount(0);
});

test('N2-10 bis une note par fenêtre d’article : ce qui est tapé pour un article ne suit jamais sur un autre', async ({ page }) => {
  await ouvrir(page, deuxContactes());
  await aller(page, 'en-cours');
  const noterLigne = (id) => cadre(page).locator(`[data-role="ligne-en-cours"][data-decision="${id}"] [data-action="noter-ligne"]`).click();
  const note = page.locator('[data-role="note-appel"]');
  await noterLigne('d-cim');
  await note.fill('Le ciment baisse lundi');
  await page.keyboard.press('Escape');
  await noterLigne('d-bet');
  await expect(note).toHaveValue('');
  await note.fill('Le béton, à revoir');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-action="noter-appel"]').click(); // l’appel pour tous les articles a sa propre note
  await expect(note).toHaveValue('');
  await page.keyboard.press('Escape');
  await noterLigne('d-cim');
  await expect(note).toHaveValue('Le ciment baisse lundi');
  await page.locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('Enregistré');
  const envoi = await page.evaluate(() => window.__actions.filter((x) => x.action === 'noter_appel_fournisseur').map((x) => JSON.stringify(x.corps)));
  expect(envoi).toHaveLength(1);
  expect(envoi[0]).toContain('Le ciment baisse lundi');
  expect(envoi[0]).not.toContain('béton, à revoir');
  await noterLigne('d-bet');
  await expect(note).toHaveValue('Le béton, à revoir');
});

test('N2-10 la note d’appel en fenêtre : saisie gardée à la fermeture ; N2-14 la fiche d’un article s’ouvre et se ferme par Échap', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="note-appel"]').fill('Il rappelle lundi');
  await page.locator('[data-role="prix-article"]').fill('104');
  await expect(page.locator('[data-action="enregistrer-appel"]')).toHaveText(/Fermer la négociation à 104,00/);
  await capturer(page, 'n2-10-noter-appel');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await expect(page.locator('[data-role="note-appel"]')).toHaveValue('Il rappelle lundi');
  await expect(page.locator('[data-role="prix-article"]')).toHaveValue('104');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-role="ligne-en-cours"] [data-action="ouvrir-fiche-article"]').click();
  const volet = page.locator('[data-role="volet-article"]');
  await expect(volet.locator('[data-role="fil"]')).toBeVisible();
  await expect(volet.locator('[data-role="volet-detail"]')).toContainText('Dernier prix');
  await capturer(page, 'n2-14-fiche-article');
  await page.keyboard.press('Escape');
  await expect(volet).toHaveCount(0);
});

test('N2-12, N2-13, N2-15 « Terminées », « Historique », recherche sans résultat', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'terminees');
  const ligne = cadre(page).locator('[data-role="negociation-terminee"]');
  await expect(ligne).toContainText('120,00');
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toHaveCount(0);
  await expect(ligne.locator('[data-action="changer-resultat"]')).toBeVisible();
  await capturer(page, 'n2-12-terminees');
  await aller(page, 'historique');
  await expect(cadre(page).locator('[data-role="historique-ligne"]')).not.toHaveCount(0);
  await capturer(page, 'n2-13-historique');
  await aller(page, 'a-decider');
  await cadre(page).locator('[data-role="recherche-article"]').fill('zzz');
  await expect(cadre(page).locator('[data-role="rien-trouve"]')).toContainText('0 article');
  await capturer(page, 'n2-15-rien-trouve');
});

// Couleur calculée d'un élément comparée aux variables du thème : « attention » (orange), jamais « danger » (rouge).
const couleurs = (loc) => loc.first().evaluate((e) => { const de = (v) => { const s = document.createElement('span'); s.style.color = `var(${v})`; e.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }; return { c: getComputedStyle(e).color, attention: de('--attention'), danger: de('--danger') }; });

test('N2-20 aucun rouge : « à relancer » et « hausse forte » sont orange, en clair comme en sombre', async ({ page }) => {
  const j = jeuNG();
  j.discussions = [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'en_discussion', contacte_le: `${jour(-20)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })];
  j.journal = [{ id: 'j1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact', ecrit_le: `${jour(-20)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false }];
  await ouvrir(page, j);
  for (const t of ['clair', 'sombre']) {
    await theme(page, t);
    for (const loc of [cadre(page).locator('[data-role="a-relancer"]'), cadre(page).locator('.nf-pct-fort')]) {
      const x = await couleurs(loc);
      expect(x.c, t).toBe(x.attention);
      const [r, v] = x.c.match(/\d+/g).map(Number);
      expect(v / r, `${t} ${x.c}`).toBeGreaterThan(0.4); // orange (le vert compte), pas rouge
    }
    await capturer(page, `n2-20-orange-${t}`);
  }
});

const NOM_V = 'Vis 4x40';
const autreContenu = (page) => cadre(page).locator('[data-role="onglet-contenu"]');

test('N2-3 à la relance : « En cours » s’ouvre et « Contacter » est le seul bouton jaune', async ({ page }) => {
  const j = jeuNG();
  j.discussions = [discussion({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'en_discussion', contacte_le: `${jour(-20)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 112, prix_reference_garde: 100 })];
  j.journal = [{ id: 'j1', decision_id: 'd-cim', article_fournisseur_id: 'art-cim', type: 'contact', ecrit_le: `${jour(-20)}T09:00:00Z`, auteur: 'gestion@exemple.fr', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, appel_id: null, annule_id: null, annule: false }];
  await ouvrir(page, j);
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'en-cours');
  await expect(cadre(page).locator('[data-role="a-relancer"]')).toContainText('⚠ À relancer');
  await expect(jaunes(page)).toHaveCount(1);
  await expect(jaunes(page)).toHaveText(/Contacter/);
  await capturer(page, 'n2-3-a-relancer');
});

test('N2-6 « À décider » : « Accepter » retire la seule ligne, « Négocier » la fait passer « En cours »', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'a-decider');
  const lignes = cadre(page).locator('[data-role="ligne-nouvelle-hausse"]');
  await lignes.filter({ hasText: NOM_V }).locator('[data-action="accepter-hausse"]').click();
  await expect(lignes).toHaveCount(10);
  await page.waitForTimeout(700); // l’écran est relu après le premier geste
  await page.evaluate(() => { window.__fausseProposition = undefined; }); // cet article n’a pas d’achats dans les faux carnets : sans proposition de référence
  await lignes.first().locator('[data-action="negocier-hausse"]').click(); // sans proposition de référence (fausse base), la négociation s’ouvre d’un geste
  await expect(lignes).toHaveCount(9);
  expect(await page.evaluate(() => window.__actions.map((x) => x.action).filter((x) => /hausse|negociation/.test(x)))).toEqual(['decider_hausse', 'decider_hausse']);
  await expect(cadre(page).locator('[data-onglet="en-cours"]').first()).toContainText('(2)');
});

test('N2-11 une note qui ferme : « ✓ Enregistré », « Terminées » ouvert, la ligne y est', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="prix-article"]').fill('104');
  await page.locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('Enregistré');
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'terminees');
  await expect(cadre(page).locator('[data-role="negociation-terminee"]').filter({ hasText: 'Ciment 35 kg' })).toBeVisible();
  await capturer(page, 'n2-11-apres-note');
});

test('N2-16 rien du tout : la phrase le dit, chaque onglet dit qu’il est vide', async ({ page }) => {
  await ouvrir(page, jeuNG({ negociations: [], discussions: [], journal: [], aDecider: [], haussesEtat: [], articlesFournisseur: [], cartes: [] }));
  await expect(cadre(page).locator('[data-role="negociation-vide"]')).toBeVisible();
  for (const [onglet, role] of [['a-decider', 'aucune-hausse'], ['en-cours', 'en-cours-vide'], ['terminees', 'terminees-vide'], ['historique', 'historique-vide']]) {
    await aller(page, onglet);
    await expect(cadre(page).locator(`[data-role="${role}"]`)).toBeVisible();
  }
  await capturer(page, 'n2-16-vide');
});

test('N2-17 a lecture impossible : la phrase et « Réessayer », qui relit', async ({ page }) => {
  await poserFauxCarnets(page, carnetsNG());
  await poserBase(page, complet(), { negociations: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toContainText('Les négociations n’ont pas pu être lues.');
  await capturer(page, 'n2-17a-lecture-impossible');
  await page.evaluate(() => { window.__mode.negociations = undefined; });
  await cadre(page).locator('[data-action="reessayer-negociation"]').click();
  await expect(cadre(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
});

test('N2-17 b montants non lus : « – ⓘ » et « Réessayer », les onglets restent', async ({ page }) => {
  await poserFauxCarnets(page, carnetsNG(), { panneDe: 'carnets_hausses_lignes' });
  await poserBase(page, complet());
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="carnets-panne"]')).toContainText('n’a pas pu être lu'.replace('’', '\''));
  await expect(cadre(page).locator('[data-action="reessayer-carnets"]')).toBeVisible();
  await aller(page, 'en-cours');
  await expect(cadre(page).locator('[data-role="chiffre-en-cours"] [data-role="donnee-manquante"]').first()).toBeVisible();
  await capturer(page, 'n2-17b-montants-non-lus');
});

test('N2-17 c hausses non lues : l’onglet « À décider » le dit, sans chiffre inventé', async ({ page }) => {
  await ouvrir(page, complet(), { aDecider: 'panne' });
  await aller(page, 'a-decider');
  await expect(cadre(page).locator('[data-role="a-decider"] [data-role="donnee-manquante"]')).toBeVisible();
  await expect(cadre(page).locator('[data-role="ligne-nouvelle-hausse"]')).toHaveCount(0);
  await capturer(page, 'n2-17c-hausses-non-lues');
});

test('N2-17 d un refus de la porte à la note : la phrase reste dans la fenêtre, la saisie et le bouton aussi', async ({ page }) => {
  await ouvrir(page, complet(), { refus: { noter_appel_fournisseur: { statut: 409, message: 'La négociation a changé.' } } });
  await aller(page, 'en-cours');
  await cadre(page).locator('[data-action="noter-appel"]').click();
  await page.locator('[data-role="note-appel"]').fill('Il baisse.');
  await page.locator('[data-action="enregistrer-appel"]').click();
  await expect(page.locator('.nf-dialogue [data-role="erreur-appel"]')).toContainText('La négociation a changé.');
  await expect(page.locator('[data-role="note-appel"]')).toHaveValue('Il baisse.');
  await expect(page.locator('[data-action="enregistrer-appel"]')).toBeEnabled();
  await capturer(page, 'n2-17d-refus');
});

test('N2-18 ancienne adresse d’une négociation terminée : son onglet, la ligne en évidence', async ({ page }) => {
  await ouvrir(page, complet());
  await page.evaluate(() => { window.location.hash = '#/tableauachats/negociations/decision/d-fin'; });
  await expect(autreContenu(page)).toHaveAttribute('data-onglet', 'terminees');
  await expect(cadre(page).locator('[data-role="negociation-terminee"][data-decision="d-fin"]')).toHaveAttribute('data-evidence', '1');
  await capturer(page, 'n2-18-ancienne-adresse');
});

test('N2-19 la carte « Négociations » de la fiche du fournisseur dit les mêmes mots qu’avant', async ({ page }) => {
  await poserFauxCarnets(page, carnetsNG());
  await poserBase(page, jeuNG());
  await ouvrirFicheSeule(page, NOM_A);
  await expect(page.locator('[data-role="carte-negociations"]')).toHaveAttribute('data-etat', 'ok');
  await expect(page.locator('[data-role="carte-negociations-phrase"]')).toContainText('1 en cours');
  await expect(page.locator('[data-role="carte-negociations-phrase"]')).toContainText('11 hausses à décider');
  await capturer(page, 'n2-19-carte-fiche');
});

test('N2-21 lecture seule : aucun bouton qui écrit sur les lignes ni « Noter un appel »', async ({ page }) => {
  // Le rôle « lecteur » est noté à chaque affichage de l'écran : le module du rôle est remplacé pour ce test.
  await page.route('**/js/modules/achatscommun/compte-lecteur.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'export function noterCompte() {} export const compteLecteur = () => true;' }));
  await ouvrir(page, complet());
  for (const onglet of ['en-cours', 'terminees', 'a-decider']) {
    await aller(page, onglet);
    await expect(cadre(page).locator('[data-action="noter-appel"], [data-action="negocier-hausse"], [data-action="accepter-hausse"], [data-action="relancer-ligne"], [data-action="noter-ligne"], [data-action="contacter-ligne"], [data-action="changer-resultat"]')).toHaveCount(0);
  }
  await capturer(page, 'n2-21-lecture-seule');
});

test('N2-22 aucun tableau coupé à 1280 de large, dans les quatre onglets, en clair et en sombre', async ({ page }) => {
  await ouvrir(page, complet());
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const t of ['clair', 'sombre']) {
    await theme(page, t);
    for (const onglet of ['a-decider', 'en-cours', 'terminees', 'historique']) {
      await aller(page, onglet);
      await page.waitForTimeout(150);
      expect(await cadre(page).locator('.zone-tableau').evaluateAll((l) => l.every((z) => z.scrollWidth <= z.clientWidth + 1)), `${onglet} ${t}`).toBe(true);
    }
    await aller(page, 'a-decider');
    await capturer(page, `n2-22-largeur-1280-${t}`);
  }
});

// A2h (25/12/2026) : plus d'« Économies obtenues » ni de « Gagné par an » sur cet écran.
const deuxTerminees = () => {
  const j = complet();
  j.negociations.push({ ...terminee(), decision_id: 'd-fin2', article_fournisseur_id: 'art-fin2', designation: 'Agglo creux', prix_avant: 220, prix_obtenu: 210, saisi_le: `${jour(-10)}T09:00:00Z` });
  j.discussions.push(discussion({ decision_id: 'd-fin2', article_fournisseur_id: 'art-fin2', etat: 'negociee', contacte_le: `${jour(-14)}T09:00:00Z`, decide_le: `${jour(-30)}T09:00:00Z`, prix_decision: 220, prix_reference_garde: 200 }));
  return j;
};
const lignesTerminees = (page) => cadre(page).locator('[data-role="negociation-terminee"]');
const ordre = (page) => lignesTerminees(page).evaluateAll((l) => l.map((x) => x.dataset.decision));

test('EO-E2 « Terminées » : les cinq colonnes et les gestes, aucun « Gagné par an », chaque en-tête trie', async ({ page }) => {
  await ouvrir(page, deuxTerminees());
  await aller(page, 'terminees');
  const table = cadre(page).locator('[data-role="negociations-terminees"] table');
  await expect(table.locator('thead th')).toHaveText([/^Article/, /^Avant/, /^Il voulait/, /^Tu as obtenu/, /^Terminée le/, /^Gestes/]);
  await expect(table).not.toContainText('Gagné');
  expect(await ordre(page)).toEqual(['d-fin', 'd-fin2']); // la plus récente en haut
  for (const col of ['nom', 'avant', 'voulait', 'obtenu', 'date']) {
    const bouton = table.locator(`[data-action="trier"][data-col="${col}"]`);
    await bouton.click();
    const premier = await ordre(page);
    await bouton.click();
    expect(await ordre(page), col).toEqual([...premier].reverse());
  }
  await capturer(page, 'eo-e2-terminees');
});

test('EO-E3 le volet d’une négociation terminée : « Il voulait » et « Tu as obtenu » seulement', async ({ page }) => {
  await ouvrir(page, complet());
  await aller(page, 'terminees');
  await lignesTerminees(page).locator('[data-action="ouvrir-fiche-article"]').click();
  const volet = page.locator('[data-role="volet-article"]');
  await expect(volet.locator('.nf-volet-chiffre')).toHaveCount(2);
  await expect(volet.locator('[data-role="volet-voulait"]')).toContainText('130,00');
  await expect(volet.locator('[data-role="volet-obtenu"]')).toContainText('120,00');
  await expect(volet.locator('[data-role="volet-gagne"]')).toHaveCount(0);
  await expect(volet).not.toContainText('Gagné par an');
  await capturer(page, 'eo-e3-volet');
});

test('EO-E4 le titre de l’onglet « Terminées (1) » : le nombre seul', async ({ page }) => {
  await ouvrir(page, complet());
  const onglet = cadre(page).locator('[data-onglet="terminees"]').first();
  await expect(onglet).toHaveText(/^\s*Terminées\s*\(1\)\s*$/);
  await expect(onglet).not.toContainText('gagné');
});

test('EO-E7 cas vide : la phrase d’aujourd’hui ; lecture en panne : le message d’aujourd’hui, aucun montant', async ({ page }) => {
  await ouvrir(page);
  await aller(page, 'terminees');
  await expect(cadre(page).locator('[data-role="terminees-vide"]')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Économies obtenues');
});

test('EO-E7 bis cas d’erreur : la lecture des négociations échoue', async ({ page }) => {
  await poserBase(page, complet(), { negociations: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toContainText('Les négociations n’ont pas pu être lues.');
  expect(await cadre(page).innerText()).not.toMatch(/\d\s*€|gagné|Économies/);
});
