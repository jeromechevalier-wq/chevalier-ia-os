// Devis 0.2.0, PR 3b-2 (28/11/2026) : fiche article (fenêtre « Ajouter un article » / « Modifier l'article »), bouton jaune « + Article », ligne cliquable,
// unités fermées, refus et pannes, « modifié entre-temps », Désactiver / Réactiver. Même simulation que tests/e2e/devisbase-catalogue.spec.js (3a) et
// devisbase-familles.spec.js (3b-1) : fausse fonction `devisBase` par page.route (protocole « callable », préparation CORS comprise), module allumé par le champ
// `modules` de reglages_maison/ecran, badge par le crochet `window.__accesBase`. La fausse fonction garde un petit état (articles, familles de départ, `modifieLe`
// qui avance à chaque écriture) et rend les VRAIS textes du serveur (recopiés de functions/src/base/devis-base.js).
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase/ (jamais commitées), nommées avec le projet (ordinateur ou telephone).
// Données fictives : « Prise double », 100 € d'achat, marge 20 → 120,00 €.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, estTelephone, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

// Familles de départ de Devis 0.1.0 (fichier pur, celui que le service réutilise) : Playwright ne charge pas les modules du navigateur, on l'évalue sans ses « export ».
const SOURCE_FAMILLES = readFileSync(new URL('../../js/modules/devis/familles.js', import.meta.url), 'utf8').replace(/^export /gm, '');
// eslint-disable-next-line no-new-func
const { FAMILLES_PAR_DEFAUT, typeDeFamille } = new Function(`${SOURCE_FAMILLES}\nreturn { FAMILLES_PAR_DEFAUT, typeDeFamille };`)();
// PR 7a : le faux service parle en CODES de type, comme le vrai (types-base.js : versBase) ; les familles de départ de 0.1.0 donnent les anciens types.
const VERS_BASE = { fourniture: 'type01', main_oeuvre: 'type02', ouvrage: 'compose', sous_traitance: 'type03', materiel: 'type04', divers: 'type05', texte: 'texte' };

const DOSSIER = fileURLToPath(new URL('./captures/devisbase/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const erreurServeur = (status, code, message) => ({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: code, message } }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
/** Vrai si l'élément est entièrement visible au-dessus du pied (collé en bas sur téléphone) de la fiche. */
const auDessusDuPied = async (page, el) => { const b = await el.boundingBox(); const p = await page.locator('.devisbase-dialogue-fiche .dialogue-pied').boundingBox(); return !!b && !!p && b.y >= 0 && b.y + b.height <= p.y + 1; };
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

// Textes du service (functions/src/base/devis-base.js).
const MESSAGE_CONFLIT = 'Cet article a été modifié entre-temps : recharge-le.';
const MESSAGE_INTROUVABLE = 'Article introuvable.';
const MESSAGE_ETEINT = 'Devis 0.2.0 n\'est pas allumé dans cet espace.';
const MESSAGE_PAS_INSTALLE = 'Le catalogue n\'est pas encore installé dans la base.';
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'kg', 't', 'l', 'lot', 'forfait', 'h', 'jour', 'ens', 'paire', 'semaine', 'mois'];
const refusUnite = (u) => `L'unité « ${u} » n'est pas dans la liste. Unités permises : ${UNITES.join(', ')}.`;
const refusCode = (c) => `Le code « ${c} » est déjà utilisé par un article actif.`;
/** Les seules actions que l'écran a le droit d'envoyer (E14). */
const ACTIONS_APPELEES = ['lister_articles', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart',
  'lire_article', 'lister_unites', 'creer_article', 'modifier_article', 'activer_article', 'lire_prix_reel']; // PR 5-2 : « Modifier l'article » lit aussi le prix réel
const verifierActions = (appels) => { for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action); };
const CHAMPS_ARTICLE = ['libelle', 'familleId', 'unite', 'prixAchat', 'marge', 'code', 'tauxTva', 'reference', 'marque', 'urlSource'];

/** Prix de vente comme le service : achat × (1 + marge), marge vide = 20 ; texte ou sans prix d'achat = null. */
function avecPrix(a) {
  const achat = a.prixAchat === null || a.prixAchat === '' || a.prixAchat === undefined ? null : Number(String(a.prixAchat).replace(',', '.'));
  if (a.type === 'texte' || achat === null) return { ...a, prixVente: null, margeAppliquee: null };
  const marge = a.marge === null || a.marge === '' || a.marge === undefined ? 20 : Number(String(a.marge).replace(',', '.'));
  return { ...a, prixVente: Math.round(achat * (100 + marge)) / 100, margeAppliquee: marge };
}

/**
 * Faux service avec état : familles de départ posées, `articles` (forme du service). `forcer(corps, etat)` : réponse imposée (refus, panne), sinon la règle normale.
 * Rend { appels, etat }.
 */
async function simulerServeur(page, { articles = [], forcer = null, retard = null } = {}) {
  const appels = [];
  let horloge = 0;
  const date = () => new Date(Date.UTC(2026, 10, 28, 10, 0, 0, ++horloge)).toISOString();
  const premiers = FAMILLES_PAR_DEFAUT.filter((f) => !f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: null, type: VERS_BASE[typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)], cleDepart: f.id, actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const sous = FAMILLES_PAR_DEFAUT.filter((f) => f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: `u-${f.parentId}`, type: null, cleDepart: f.id, actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const etat = { familles: [...premiers, ...sous], articles: articles.map((a) => ({ ...a })) };
  const typeDe = (fid) => { const f = etat.familles.find((x) => x.id === fid); if (!f) return null; const haut = f.parentId ? etat.familles.find((x) => x.id === f.parentId) : f; return haut?.type ?? null; };
  const refus = (erreurs, code) => ok({ ok: false, ...(code ? { code } : {}), erreurs });
  const rendu = (a) => avecPrix({ ...a });
  await page.route('**/devisBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const ms = retard?.(c); // `retard(corps)` : réponse lente (base qui se réveille), pour les gardes contre les doubles appels
    if (ms) await new Promise((r) => { setTimeout(r, ms); });
    const special = forcer?.(c, etat);
    if (special) return route.fulfill(special);
    if (c.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles: etat.familles }));
    if (c.action === 'lister_articles') return route.fulfill(ok({ ok: true, articles: etat.articles.map(rendu), total: etat.articles.length }));
    if (c.action === 'lister_unites') return route.fulfill(ok({ ok: true, unites: UNITES }));
    if (c.action === 'creer_article') {
      const s = c.article ?? {};
      const type = typeDe(s.familleId) ?? null;
      if (type !== 'texte' && !UNITES.includes(s.unite)) return route.fulfill(refus({ unite: refusUnite(s.unite) }));
      const a = { id: `n${horloge}`, libelle: s.libelle.trim(), unite: type === 'texte' ? null : s.unite, prixAchat: s.prixAchat || null, code: s.code, tauxTva: s.tauxTva || null, type, prixVenteForce: null,
        marge: s.marge || null, reference: s.reference, marque: s.marque, familleId: s.familleId || null, urlSource: s.urlSource || null, actif: true, creeLe: date(), modifieLe: date() };
      etat.articles.push(a);
      return route.fulfill(ok({ ok: true, article: rendu(a) }));
    }
    const a = etat.articles.find((x) => x.id === c.id);
    if (!a) return route.fulfill(refus({ general: MESSAGE_INTROUVABLE }, 'introuvable'));
    if (c.action === 'lire_article') return route.fulfill(ok({ ok: true, article: rendu(a) }));
    if (c.action === 'lire_prix_reel') return route.fulfill(ok({ ok: true, article: { ...rendu(a), prixReel: null }, liens: [], resume: null, lignes: [] })); // PR 5-2 : aucun lien
    if (c.attendu !== a.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT }, 'conflit'));
    if (c.action === 'modifier_article') { Object.assign(a, c.patch, { modifieLe: date() }); return route.fulfill(ok({ ok: true, article: rendu(a) })); }
    if (c.action === 'activer_article') {
      if (c.actif && a.code && etat.articles.some((x) => x.id !== a.id && x.actif && x.code === a.code)) return route.fulfill(refus({ code: refusCode(a.code) }));
      Object.assign(a, { actif: c.actif, modifieLe: date() });
      return route.fulfill(ok({ ok: true, article: rendu(a) }));
    }
    return route.fulfill(erreurServeur(400, 'INVALID_ARGUMENT', 'Demande invalide.'));
  });
  return { appels, etat };
}
const PRISE = { id: 'a1', libelle: 'Prise double', unite: 'u', prixAchat: '100.00', code: 'PR-01', tauxTva: '20.00', type: 'type01', prixVenteForce: null, marge: '20.00',
  reference: '', marque: '', familleId: 'u-famille-1-8', urlSource: null, actif: true, creeLe: '2026-11-01T09:00:00.000Z', modifieLe: '2026-11-01T09:00:00.000Z' };

async function poserBadge(page, espace = 'espace-essai') {
  await page.addInitScript((e) => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: e } }; }, espace);
}
/** Maison où seul Devis 0.2.0 est allumé ; le titulaire arrive sur le Catalogue, chargé. */
async function ouvrirCatalogue(page) {
  await semerModules(['devisbase']);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await expect(page.locator('.page-devisbase [data-etat="chargement"]')).toHaveCount(0);
}
const fiche = (page) => page.locator('.devisbase-dialogue-fiche');
const enregistrer = (page) => fiche(page).locator('[data-action="enregistrer-article"]');
const champ = (page, c) => fiche(page).locator(`[data-champ="${c}"]`).first();
const erreur = (page, c) => fiche(page).locator(`[data-erreur="${c}"]`);
/** « + Article », fenêtre ouverte et unités chargées. */
async function ouvrirAjout(page) {
  await page.locator('.page-devisbase [data-action="nouvel-article"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Ajouter un article' })).toBeVisible();
}
/** Choisit une famille dans le champ intelligent par son chemin exact. */
async function choisirFamille(page, recherche, chemin) {
  const entree = fiche(page).locator('#fiche-familleId');
  await entree.click();
  await entree.fill(recherche);
  await fiche(page).getByRole('option', { name: chemin, exact: true }).click();
  await expect(entree).toHaveValue(chemin);
}

// ---------------------------------------------------------------- E1 et E2 : créer

test('E1 un seul bouton plein « + Article » ; il ouvre « Ajouter un article » ; Enregistrer grisé tant que le libellé est vide, plein ensuite', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const pleins = page.locator('.page-devisbase .bouton-principal');
  await expect(pleins).toHaveCount(1);
  await expect(pleins).toHaveText('Article');
  await expect(pleins).toHaveAttribute('data-action', 'nouvel-article');
  await ouvrirAjout(page);
  await expect(enregistrer(page)).toBeDisabled();
  await expect(enregistrer(page)).not.toHaveClass(/bouton-principal/);
  await expect(fiche(page).locator('.bouton-principal')).toHaveCount(0);
  // Mots M1, M5, M6, M8 choisis par Jérôme le 29/11.
  await expect(fiche(page).locator('label[for="fiche-marge"]')).toHaveText('Marge');
  await expect(fiche(page).locator('#fiche-familleId')).toHaveAttribute('placeholder', 'Choisis une famille');
  await expect(fiche(page).locator('#fiche-tauxTva option').first()).toHaveText('Taux du devis');
  await expect(champ(page, 'urlSource')).toHaveAttribute('placeholder', 'Exemple : https://www.fournisseur.fr/produit');
  await capturer(page, info, 'E1-fenetre-vide');
  // Mot M7 : une recherche de famille sans résultat.
  await fiche(page).locator('#fiche-familleId').click();
  await fiche(page).locator('#fiche-familleId').fill('zzz');
  await expect(fiche(page).locator('.suggestion-vide')).toHaveText('Aucune famille de ce nom. Pour en créer une : Réglages > Familles d’articles.');
  await capturer(page, info, 'E1-famille-introuvable');
  await fiche(page).locator('#fiche-familleId').fill('');
  await champ(page, 'libelle').fill('P');
  await expect(enregistrer(page)).toBeEnabled();
  await expect(enregistrer(page)).toHaveClass(/bouton-principal/);
  await champ(page, 'libelle').fill('   ');
  await expect(enregistrer(page)).toBeDisabled();
  verifierActions(appels);
});

test('E2 créer « Prise double » (Fournitures › Électricité, u, 100 €, marge 20) : envoi exact, 120,00 € affiché avant d\'enregistrer, toast, ligne dans la liste', async ({ page }, info) => {
  const { appels } = await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Prise double');
  await choisirFamille(page, 'Électricité', 'Fournitures › Électricité');
  await expect(champ(page, 'unite')).toHaveValue('u');
  await champ(page, 'prixAchat').fill('100');
  await champ(page, 'marge').fill('20');
  await expect(fiche(page).locator('[data-role="prix-vente"]')).toHaveText(/^Prix de vente HT : 120,00\s€$/);
  await capturer(page, info, 'E2-fenetre-remplie');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article ajouté' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  const envoi = appels.find((a) => a.action === 'creer_article');
  expect(envoi).toEqual({ action: 'creer_article', article: { libelle: 'Prise double', familleId: 'u-famille-1-8', unite: 'u', prixAchat: '100', marge: '20', code: '', tauxTva: '', reference: '', marque: '', urlSource: '' } });
  for (const k of ['prixVenteForce', 'composants', 'actif', 'id', 'espace', 'type']) expect(envoi.article).not.toHaveProperty(k);
  expect(Object.keys(envoi.article).sort()).toEqual([...CHAMPS_ARTICLE].sort());
  const ligne = page.locator('.tableau-catalogue-base tbody tr').filter({ hasText: 'Prise double' });
  await expect(ligne).toHaveCount(1);
  await expect(ligne.locator('[data-colonne="prixVente"]')).toHaveText(/120,00\s€/);
  await expect(ligne.locator('[data-colonne="famille"]')).toContainText('Fournitures › Électricité');
  verifierActions(appels);
});

// ---------------------------------------------------------------- E3 : unités fermées

test('E3 le menu Unité montre exactement la liste de lister_unites (semaine et mois compris), jamais « Autre… » ; refus serveur sous Unité', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'creer_article' ? ok({ ok: false, erreurs: { unite: refusUnite('brouette') } }) : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  const valeurs = await champ(page, 'unite').locator('option').evaluateAll((els) => els.map((e) => e.value));
  expect(valeurs).toEqual(UNITES);
  const textes = await champ(page, 'unite').locator('option').evaluateAll((els) => els.map((e) => e.textContent));
  expect(textes).toContain('m²');
  expect(textes).toContain('m³');
  expect(textes).not.toContain('Autre…');
  expect(appels.filter((a) => a.action === 'lister_unites')).toEqual([{ action: 'lister_unites' }]);
  await champ(page, 'libelle').fill('Brouette de sable');
  await enregistrer(page).click();
  await expect(erreur(page, 'unite')).toHaveText(refusUnite('brouette'));
  await expect(champ(page, 'unite')).toHaveClass(/invalide/);
  await expect(fiche(page)).toBeVisible();
  await capturer(page, info, 'E3-refus-unite');
  // Une seconde fiche ne relit pas les unités (une fois par ouverture de l'écran).
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await ouvrirAjout(page);
  expect(appels.filter((a) => a.action === 'lister_unites')).toHaveLength(1);
  verifierActions(appels);
});

test('E3 lister_unites en échec : « Les unités ne se chargent pas. » dans la fenêtre, Enregistrer grisé', ATTENDUES, async ({ page }) => {
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'lister_unites' ? erreurServeur(503, 'UNAVAILABLE', 'x') : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await expect(erreur(page, 'general')).toHaveText('Les unités ne se chargent pas.');
  await champ(page, 'libelle').fill('Prise double');
  await expect(enregistrer(page)).toBeDisabled();
  expect(appels.some((a) => a.action === 'creer_article')).toBe(false);
  verifierActions(appels);
});

// ---------------------------------------------------------------- E4 et E5 : refus de saisie

test('E4 refus de saisie : chaque message sous son champ (« Plus… » déplié), `general` dans la zone générale, focus sur le premier champ en erreur, rien ne se ferme', async ({ page }, info) => {
  const erreurs = { libelle: 'Le libellé est trop long.', prixAchat: 'Le prix d’achat doit être un nombre en euros (exemple : 12,50).', tauxTva: 'Le taux de TVA va de 0 à 100.',
    urlSource: 'L’adresse de la page produit doit commencer par http:// ou https://.', general: 'Vérifie les champs en rouge.' };
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'creer_article' ? ok({ ok: false, erreurs }) : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Prise double');
  await champ(page, 'prixAchat').fill('cent');
  await champ(page, 'prixAchat').press('Enter'); // Entrée dans un champ enregistre
  await expect(erreur(page, 'libelle')).toHaveText(erreurs.libelle);
  await expect(erreur(page, 'prixAchat')).toHaveText(erreurs.prixAchat);
  await expect(erreur(page, 'tauxTva')).toHaveText(erreurs.tauxTva);
  await expect(erreur(page, 'urlSource')).toHaveText(erreurs.urlSource);
  await expect(erreur(page, 'urlSource')).toBeVisible(); // « Plus… » déplié
  await expect(fiche(page).locator('[data-action="plus-moins"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(erreur(page, 'general')).toHaveText(erreurs.general);
  await expect(champ(page, 'libelle')).toBeFocused();
  await expect(champ(page, 'libelle')).toHaveClass(/invalide/);
  await expect(fiche(page)).toBeVisible();
  expect(appels.filter((a) => a.action === 'creer_article')).toHaveLength(1);
  await capturer(page, info, 'E4-erreurs');
  verifierActions(appels);
});

test('E5 code en double : le message du serveur sous « Code »', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'creer_article' ? ok({ ok: false, erreurs: { code: refusCode('CAR-6060') } }) : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Carrelage 60 x 60');
  await champ(page, 'code').fill('CAR-6060');
  await enregistrer(page).click();
  await expect(erreur(page, 'code')).toHaveText('Le code « CAR-6060 » est déjà utilisé par un article actif.');
  await expect(champ(page, 'code')).toBeFocused();
  await capturer(page, info, 'E5-code-double');
  verifierActions(appels);
});

// ---------------------------------------------------------------- E6 : famille de type texte ou ouvrage

// PR 3c-2 : « Les ouvrages arrivent plus tard. » a disparu ; une famille de type ouvrage cache Prix d'achat HT et Marge et montre l'aide sous Unité (O1).
test('E6 famille « Textes » : Unité et Prix d\'achat cachés, envoi sans unité ni prix ; famille de type ouvrage : Prix d\'achat et Marge cachés, aide sous Unité, Enregistrer actif', async ({ page }, info) => {
  const { appels } = await simulerServeur(page);
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Mention de garantie');
  await choisirFamille(page, 'Ouvrages', 'Ouvrages');
  await expect(fiche(page).locator('[data-role="aide-composants"]')).toHaveText('Tu ajouteras ses composants juste après l’enregistrement.');
  await expect(fiche(page).locator('[data-bloc="prixAchat"]')).toBeHidden();
  await expect(fiche(page).locator('[data-bloc="marge"]')).toBeHidden();
  await expect(enregistrer(page)).toBeEnabled();
  await expect(fiche(page)).not.toContainText('Les ouvrages arrivent plus tard.');
  await capturer(page, info, 'E6-ouvrage');
  await choisirFamille(page, 'Textes', 'Textes');
  await expect(fiche(page).locator('[data-role="aide-composants"]')).toBeHidden();
  await expect(fiche(page).locator('[data-bloc="unite"]')).toBeHidden();
  await expect(fiche(page).locator('[data-bloc="prixAchat"]')).toBeHidden();
  await expect(fiche(page).locator('[data-role="prix-vente"]')).toBeHidden();
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, info, 'E6-texte');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article ajouté' })).toBeVisible();
  const envoi = appels.find((a) => a.action === 'creer_article');
  expect(envoi.article).not.toHaveProperty('unite');
  expect(envoi.article).not.toHaveProperty('prixAchat');
  expect(envoi.article).not.toHaveProperty('type');
  expect(envoi.article.familleId).toBe('u-famille-6');
  verifierActions(appels);
});

// ---------------------------------------------------------------- E7 et E8 : modifier

test('E7 clic sur une ligne (et Entrée au clavier) : lire_article puis « Modifier l\'article » prérempli ; Enregistrer grisé sans changement ; le prix seul part dans `patch`', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const ligne = page.locator('.tableau-catalogue-base tr[data-id="a1"]');
  await expect(ligne).toHaveAttribute('aria-label', 'Modifier l’article Prise double');
  // Au clavier : le focus sur la ligne, Entrée ouvre la fiche.
  await ligne.focus();
  await page.keyboard.press('Enter');
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'lire_article')).toEqual([{ action: 'lire_article', id: 'a1' }]);
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche(page)).toHaveCount(0);
  // À la souris.
  await ligne.click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await expect(champ(page, 'libelle')).toHaveValue('Prise double');
  await expect(fiche(page).locator('#fiche-familleId')).toHaveValue('Fournitures › Électricité');
  await expect(champ(page, 'unite')).toHaveValue('u');
  await expect(champ(page, 'prixAchat')).toHaveValue('100,00');
  await expect(champ(page, 'marge')).toHaveValue('20');
  await expect(champ(page, 'code')).toHaveValue('PR-01');
  await expect(fiche(page).locator('[data-role="prix-vente"]')).toHaveText(/120,00\s€$/);
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, info, 'E7-fiche-ouverte');
  const attendu = etat.articles[0].modifieLe;
  await champ(page, 'prixAchat').fill('110');
  await expect(fiche(page).locator('[data-role="prix-vente"]')).toHaveText(/132,00\s€$/);
  await expect(enregistrer(page)).toBeEnabled();
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article enregistré' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'modifier_article')).toEqual([{ action: 'modifier_article', id: 'a1', patch: { prixAchat: '110' }, attendu }]);
  await expect(ligne.locator('[data-colonne="prixVente"]')).toHaveText(/132,00\s€/);
  verifierActions(appels);
});

test('E7 article disparu à l\'ouverture : toast « Cet article n’existe plus. » et liste relue', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  etat.articles = [];
  const lectures = () => appels.filter((a) => a.action === 'lister_articles').length;
  const avant = lectures();
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Cet article n’existe plus.' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  await expect.poll(lectures).toBeGreaterThan(avant);
  await expect(page.locator('.tableau-catalogue-base tr[data-id="a1"]')).toHaveCount(0);
  verifierActions(appels);
});

test('E8 modifié entre-temps : message et « Recharger la fiche » ; le clic relit et remet les valeurs ; le nouvel Enregistrer part avec le nouvel attendu ; disparu : Enregistrer grisé', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  // Quelqu'un d'autre change l'article entre-temps.
  Object.assign(etat.articles[0], { prixAchat: '105.00', modifieLe: '2026-11-28T11:00:00.000Z' });
  await champ(page, 'marge').fill('30');
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText(MESSAGE_CONFLIT);
  const recharger = fiche(page).locator('[data-action="recharger-fiche"]');
  await expect(recharger).toBeVisible();
  await expect(recharger).toHaveText('Recharger la fiche');
  await expect(recharger).not.toHaveClass(/bouton-principal/);
  await expect(fiche(page).locator('[data-zone="conflit"]')).toHaveText(/Recharger reprend les valeurs enregistrées et efface ta saisie\./);
  await capturer(page, info, 'E8-conflit');
  await recharger.click();
  await expect(champ(page, 'prixAchat')).toHaveValue('105,00');
  await expect(champ(page, 'marge')).toHaveValue('20');
  await expect(fiche(page).locator('[data-zone="conflit"]')).toBeHidden();
  expect(appels.filter((a) => a.action === 'lire_article')).toHaveLength(2);
  await champ(page, 'marge').fill('30');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article enregistré' })).toBeVisible();
  const envois = appels.filter((a) => a.action === 'modifier_article');
  expect(envois.at(-1)).toEqual({ action: 'modifier_article', id: 'a1', patch: { marge: '30' }, attendu: '2026-11-28T11:00:00.000Z' });
  // Disparu pendant la saisie.
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  etat.articles = [];
  await champ(page, 'libelle').fill('Prise double blanche');
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText(MESSAGE_INTROUVABLE);
  await expect(enregistrer(page)).toBeDisabled();
  verifierActions(appels);
});

// ---------------------------------------------------------------- E9 : désactiver, réactiver

test('E9 Désactiver : phrase de 0.1.0, l\'article passe dans Archives ; « Annuler » 8 s le remet avec l\'attendu rendu ; Réactiver depuis Archives ; réactivation refusée sous « Code »', async ({ page }, info) => {
  const AUTRE = { ...PRISE, id: 'a2', libelle: 'Prise double ancienne', actif: false, modifieLe: '2026-11-02T09:00:00.000Z' };
  const { appels, etat } = await simulerServeur(page, { articles: [PRISE, AUTRE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  const desactiver = fiche(page).locator('[data-action="desactiver-article"]');
  await expect(desactiver).toHaveText('Désactiver');
  await expect(desactiver).not.toHaveClass(/bouton-principal|bouton-danger/);
  const attendu = etat.articles[0].modifieLe;
  await desactiver.click();
  const confirmation = page.getByRole('dialog').last();
  await expect(confirmation.getByRole('heading')).toHaveText('Désactiver « Prise double » ?'); // M9 (29/11)
  await expect(confirmation).toContainText('Un article ne se supprime jamais : il se désactive. Les devis déjà faits ne changent pas, et tu pourras le réactiver quand tu veux.');
  await capturer(page, info, 'E9-confirmation');
  await confirmation.getByRole('button', { name: 'Désactiver' }).click();
  const toastAnnuler = page.locator('.toast').filter({ hasText: 'Article désactivé' });
  await expect(toastAnnuler).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  expect(appels.filter((a) => a.action === 'activer_article')).toEqual([{ action: 'activer_article', id: 'a1', actif: false, attendu }]);
  await expect(page.locator('.tableau-catalogue-base tr[data-id="a1"]')).toHaveCount(0);
  await page.locator('.page-devisbase .bascule-vue[data-vue="archives"]').click();
  await expect(page.locator('.tableau-catalogue-base tr[data-id="a1"]')).toHaveCount(1);
  await capturer(page, info, 'E9-archives');
  const attenduRendu = etat.articles[0].modifieLe;
  await toastAnnuler.locator('[data-action="toast-action"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Remis en place' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'activer_article')[1]).toEqual({ action: 'activer_article', id: 'a1', actif: true, attendu: attenduRendu });
  await expect(page.locator('.tableau-catalogue-base tr[data-id="a1"]')).toHaveCount(0); // de retour dans la Liste
  // Réactiver depuis Archives : refusé, le code PR-01 est repris par l'article actif a1.
  await page.locator('.tableau-catalogue-base tr[data-id="a2"]').click();
  const reactiver = fiche(page).locator('[data-action="reactiver-article"]');
  await expect(reactiver).toHaveText('Réactiver');
  await reactiver.click();
  await expect(erreur(page, 'code')).toHaveText(refusCode('PR-01'));
  await expect(fiche(page)).toBeVisible();
  // Le code changé, la réactivation passe.
  etat.articles[1].code = 'PR-02';
  await reactiver.click();
  await expect(page.locator('.toast').filter({ hasText: 'Article réactivé' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  await expect(page.locator('.tableau-catalogue-base tr[data-id="a2"]')).toHaveCount(0); // a quitté les Archives
  verifierActions(appels);
});

// ---------------------------------------------------------------- E10 : pannes

test('E10 pannes pendant un enregistrement : le message de la table des erreurs dans la fenêtre, la saisie reste, rien ne se ferme', ATTENDUES, async ({ page }, info) => {
  let mode = 'souci';
  const pannes = { souci: erreurServeur(503, 'UNAVAILABLE', 'x'), eteint: erreurServeur(403, 'PERMISSION_DENIED', MESSAGE_ETEINT), installe: erreurServeur(400, 'FAILED_PRECONDITION', MESSAGE_PAS_INSTALLE) };
  const { appels } = await simulerServeur(page, { forcer: (c) => (c.action === 'creer_article' ? pannes[mode] : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Prise double');
  await champ(page, 'prixAchat').fill('100');
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText('La base a un souci, réessaie dans un instant.');
  await expect(fiche(page)).toBeVisible();
  await expect(champ(page, 'libelle')).toHaveValue('Prise double');
  await capturer(page, info, 'E10-souci');
  mode = 'eteint';
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText(MESSAGE_ETEINT);
  mode = 'installe';
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText(MESSAGE_PAS_INSTALLE);
  await expect(champ(page, 'prixAchat')).toHaveValue('100');
  expect(appels.filter((a) => a.action === 'creer_article')).toHaveLength(3);
  verifierActions(appels);
});

// ---------------------------------------------------------------- E15 : téléphone

test('E15 téléphone : fenêtre lisible sans défilement de côté, champs les uns sous les autres, boutons de 44 px, le tiroir du menu se referme', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'format téléphone seulement');
  await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect((await page.locator('.page-devisbase [data-action="nouvel-article"]').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await ouvrirAjout(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect(await fiche(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  const unite = await fiche(page).locator('[data-bloc="unite"]').boundingBox();
  const prix = await fiche(page).locator('[data-bloc="prixAchat"]').boundingBox();
  expect(prix.y).toBeGreaterThanOrEqual(unite.y + unite.height - 1);
  const marge = await fiche(page).locator('[data-bloc="marge"]').boundingBox();
  expect(marge.y).toBeGreaterThanOrEqual(prix.y + prix.height - 1);
  const code = await fiche(page).locator('[data-bloc="code"]').boundingBox();
  const tva = await fiche(page).locator('[data-bloc="tauxTva"]').boundingBox();
  expect(tva.y).toBeGreaterThanOrEqual(code.y + code.height - 1);
  // Mesure après l'animation d'ouverture de la fenêtre (elle grandit un instant).
  for (const b of await fiche(page).locator('.dialogue-pied .bouton').all()) await expect.poll(async () => (await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await fiche(page).locator('[data-action="plus-moins"]').click();
  expect(await fiche(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'E15-fiche-telephone');
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(0);
});

// ---------------------------------------------------------------- relecture Fable de la PR 791 : un seul appel à la fois, une seule fiche, messages visibles

test('E1 deux clics rapides sur + Article : une seule fenêtre, un seul lister_unites', async ({ page }) => {
  const { appels } = await simulerServeur(page, { retard: (c) => (c.action === 'lister_unites' ? 600 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const ajout = page.locator('.page-devisbase [data-action="nouvel-article"]');
  await ajout.click();
  await ajout.dispatchEvent('click');   // AM2 : le bouton est occupé (désactivé) dès le premier clic, le second n'arrive jamais (un vrai clic attendrait qu'il soit actif)
  await expect(fiche(page).getByRole('heading', { name: 'Ajouter un article' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(fiche(page)).toHaveCount(1);
  expect(appels.filter((a) => a.action === 'lister_unites')).toHaveLength(1);
  verifierActions(appels);
});

test('E7 double clic sur une ligne : une seule fiche, un seul lire_article', async ({ page }) => {
  const { appels } = await simulerServeur(page, { articles: [PRISE], retard: (c) => (c.action === 'lire_article' ? 400 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').dblclick();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(fiche(page)).toHaveCount(1);
  expect(appels.filter((a) => a.action === 'lire_article')).toHaveLength(1);
  verifierActions(appels);
});

test('E7 deux Entrée rapides et double clic sur Enregistrer : un seul modifier_article, bouton « Enregistrement… » grisé pendant l\'appel', async ({ page }) => {
  const { appels } = await simulerServeur(page, { articles: [PRISE], retard: (c) => (c.action === 'modifier_article' ? 600 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const ligne = page.locator('.tableau-catalogue-base tr[data-id="a1"]');
  const envois = () => appels.filter((a) => a.action === 'modifier_article').length;
  await ligne.click();
  await champ(page, 'prixAchat').fill('110');
  await champ(page, 'prixAchat').press('Enter');
  await champ(page, 'prixAchat').press('Enter');
  await expect(enregistrer(page)).toHaveText('Enregistrement…');
  await expect(enregistrer(page)).toBeDisabled();
  await expect(page.locator('.toast').filter({ hasText: 'Article enregistré' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  expect(envois()).toBe(1);
  await ligne.click();
  await champ(page, 'prixAchat').fill('120');
  await enregistrer(page).dblclick();
  await expect(fiche(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(envois()).toBe(2);
  verifierActions(appels);
});

test('E9 double clic sur Réactiver : un seul activer_article', async ({ page }) => {
  const ANCIEN = { ...PRISE, actif: false };
  const { appels } = await simulerServeur(page, { articles: [ANCIEN], retard: (c) => (c.action === 'activer_article' ? 600 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.page-devisbase .bascule-vue[data-vue="archives"]').click();
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await fiche(page).locator('[data-action="reactiver-article"]').dblclick();
  await expect(page.locator('.toast').filter({ hasText: 'Article réactivé' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(appels.filter((a) => a.action === 'activer_article')).toHaveLength(1);
  verifierActions(appels);
});

test('E9 désactivation refusée (conflit) : message du serveur dans la fiche, toast « L’article n’a pas pu être désactivé. », fiche ouverte', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  etat.articles[0].modifieLe = '2026-11-28T11:00:00.000Z'; // quelqu'un d'autre l'a changé
  await fiche(page).locator('[data-action="desactiver-article"]').click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Désactiver' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'L’article n’a pas pu être désactivé.' })).toBeVisible();
  await expect(fiche(page)).toBeVisible();
  await expect(erreur(page, 'general')).toHaveText(MESSAGE_CONFLIT);
  await expect(fiche(page).locator('[data-action="recharger-fiche"]')).toBeVisible();
  verifierActions(appels);
});

test('E10 Échap et Annuler pendant l\'enregistrement : la fenêtre reste, puis le message de panne s\'affiche et un second Enregistrer réussit', ATTENDUES, async ({ page }) => {
  let premier = true;
  const { appels } = await simulerServeur(page, {
    retard: (c) => (c.action === 'creer_article' ? 700 : 0),
    forcer: (c) => { if (c.action !== 'creer_article' || !premier) return null; premier = false; return erreurServeur(503, 'UNAVAILABLE', 'x'); },
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Prise double');
  await champ(page, 'prixAchat').fill('100');
  await enregistrer(page).click();
  await page.keyboard.press('Escape');
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche(page)).toBeVisible();
  await expect(erreur(page, 'general')).toHaveText('La base a un souci, réessaie dans un instant.');
  await expect(champ(page, 'libelle')).toHaveValue('Prise double');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article ajouté' })).toBeVisible();
  await expect(fiche(page)).toHaveCount(0);
  expect(appels.filter((a) => a.action === 'creer_article')).toHaveLength(2);
  verifierActions(appels);
});

test('E15 téléphone : avec « Plus… » déplié, le message général et « Recharger la fiche » restent à l\'écran', ATTENDUES, async ({ page }, info) => {
  test.skip(!estTelephone(page), 'format téléphone seulement');
  const { etat } = await simulerServeur(page, { articles: [PRISE], forcer: (c) => (c.action === 'creer_article' ? erreurServeur(503, 'UNAVAILABLE', 'x') : null) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await champ(page, 'libelle').fill('Prise double');
  await champ(page, 'prixAchat').fill('100');
  await fiche(page).locator('[data-action="plus-moins"]').click();
  await enregistrer(page).click();
  await expect(erreur(page, 'general')).toHaveText('La base a un souci, réessaie dans un instant.');
  await expect(erreur(page, 'general')).toBeInViewport();
  await expect.poll(() => auDessusDuPied(page, erreur(page, 'general'))).toBe(true);
  await capturer(page, info, 'E15-panne-visible');
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche(page)).toHaveCount(0);
  await page.locator('.tableau-catalogue-base tr[data-id="a1"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await fiche(page).locator('[data-action="plus-moins"]').click();
  etat.articles[0].modifieLe = '2026-11-28T11:00:00.000Z';
  await champ(page, 'marge').fill('30');
  await enregistrer(page).click();
  const recharger = fiche(page).locator('[data-action="recharger-fiche"]');
  await expect(recharger).toBeVisible();
  await expect(recharger).toBeInViewport();
  await expect.poll(() => auDessusDuPied(page, recharger)).toBe(true);
  await capturer(page, info, 'E15-conflit-visible');
});
