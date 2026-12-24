// « Devis, un seul module », PR 3 (30/11/2026) : les écrans du Catalogue de Devis 0.1 suivent la source des données de l'espace (champ `source_devis` de
// reglages_maison/ecran). En mode SQL, le Catalogue, la fenêtre Composition et Réglages > Familles d'articles lisent et écrivent la base par la porte `devisBase`
// (adaptateur js/modules/devis/adaptateur-base.js) ; en mode Firebase, rien ne change. Même simulation que tests/e2e/devisbase-ecriture.spec.js : fausse fonction
// `devisBase` par page.route (protocole « callable », préparation CORS comprise), fiche semée dans l'émulateur, badge par le crochet `window.__accesBase`.
// La fausse porte garde un état (familles avec `cleDepart`, articles, composants, `modifieLe` qui avance à chaque écriture), rend les VRAIS textes du serveur
// (recopiés de functions/src/base/devis-base.js), refuse un `attendu` périmé et note chaque demande reçue.
// Un test par critère (le nom commence par « SC » + son numéro). Captures dans tests/e2e/captures/devis-catalogue-sql/ (jamais commitées), nommées avec le projet.
// Données fictives : « Prise double », 100 € d'achat, marge 20 → 120,00 €.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import {
  test, expect, connecter, attendreCalme, estTelephone, ecrireDocument, lireDocument, listerDocuments, allerA, ouvrirSectionReglages,
  JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, montrerEntree,
} from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

// Familles de départ de Devis 0.1 (fichier pur) : Playwright ne charge pas les modules du navigateur, on l'évalue sans ses « export ».
const SOURCE_FAMILLES = readFileSync(new URL('../../js/modules/devis/familles.js', import.meta.url), 'utf8').replace(/^export /gm, '');
// eslint-disable-next-line no-new-func
const { FAMILLES_PAR_DEFAUT, typeDeFamille } = new Function(`${SOURCE_FAMILLES}\nreturn { FAMILLES_PAR_DEFAUT, typeDeFamille };`)();
const VERS_BASE = { fourniture: 'type01', main_oeuvre: 'type02', ouvrage: 'compose', sous_traitance: 'type03', materiel: 'type04', divers: 'type05', texte: 'texte' };
// Les seules actions que l'écran a le droit d'envoyer : la liste figée de js/modules/devisbase/donnees.js, LUE dans son texte (ce fichier importe Firebase).
const BLOC_ACTIONS = /export const ACTIONS_APPELEES = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(readFileSync(new URL('../../js/modules/devisbase/donnees.js', import.meta.url), 'utf8'));
const ACTIONS_APPELEES = [...BLOC_ACTIONS[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
// Messages de l'écran (js/modules/devisbase/logique.js, js/modules/devis/bordereau.js, js/modules/devis/adaptateur-base.js), recopiés.
const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
const MESSAGE_NON_BRANCHE = 'Le catalogue n\'est pas encore branché sur cet espace.';
const ERREUR_LECTURE = 'La liste n’a pas pu être mise à jour. La dernière version reste affichée : vérifie ta connexion puis recharge la page.';
const ERREUR_ECRITURE = 'Enregistrement impossible : ton compte n’a peut-être que le droit de lire cet espace, ou la connexion est coupée. Réessaie dans un instant, ou demande à un éditeur de l’espace.';
const MESSAGE_PORTE_ORDRE = 'L’ordre des composants ne peut pas encore être changé dans la base : rien n’a été changé. Ajoute les nouveaux composants à la fin.';

// Textes du service (functions/src/base/devis-base.js : MESSAGES_CONFLIT, refus d'unité, contrainte de code unique ; js/modules/devisbase/logique.js : MESSAGE_ETEINT).
const MESSAGE_CONFLIT = 'Cet article a été modifié entre-temps : recharge-le.';
const MESSAGE_INTROUVABLE = 'Article introuvable.';
const MESSAGE_CONFLIT_FAMILLE = 'Cette famille a été modifiée entre-temps : recharge-la.';
const MESSAGE_FAMILLE_INTROUVABLE = 'Cette famille est introuvable.';
const MESSAGE_ETEINT = 'Devis 0.2.0 n\'est pas allumé dans cet espace.';
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'kg', 't', 'l', 'lot', 'forfait', 'h', 'jour', 'ens', 'paire', 'semaine', 'mois'];
const NORMALISEES = { 'm²': 'm2', 'm³': 'm3', L: 'l', ensemble: 'ens' }; // normaliser_unite_vente (outils/base/migrations/014_catalogue_vente.sql)
const refusUnite = (u) => `L'unité « ${u} » n'est pas dans la liste. Unités permises : ${UNITES.join(', ')}.`;
const refusCode = (c) => `Le code « ${c} » est déjà utilisé par un article actif.`;

const DOSSIER = fileURLToPath(new URL('./captures/devis-catalogue-sql/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
/** Fiche SQL (mode SQL) et fiche Firebase (la même sans le champ de la source). */
const FICHE_SQL = { ...ECRAN_PARCOURS, modules: ['devis'], source_devis: 'sql' };
const FICHE_FIREBASE = { ...ECRAN_PARCOURS, modules: ['devis'] };
const semerFiche = (fiche) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche });
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const ok = (donnees) => ({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
const erreurServeur = (status, code, message) => ({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: code, message } }) });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'la fausse porte répond une erreur, ou l\'adaptateur ne se charge pas' } };
/** « 120,00 € » du navigateur (espace insécable avant €). */
const eur = (texte) => new RegExp(`^${texte}\\s€$`);

const DEPART = '2026-11-28T09:00:00.000Z';
const famillesDepart = () => FAMILLES_PAR_DEFAUT.map((f) => ({
  id: `u-${f.id}`, nom: f.nom, parentId: f.parentId ? `u-${f.parentId}` : null, type: f.parentId ? null : VERS_BASE[typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)], cleDepart: f.id, actif: true, modifieLe: DEPART,
}));
/** Un article sous la forme du service (prix en texte, comme PostgreSQL). */
const articleBase = (id, x = {}) => ({
  id, libelle: `Article ${id}`, code: '', unite: 'u', prixAchat: '100.00', tauxTva: null, type: 'type01', prixVenteForce: null, marge: null,
  reference: '', marque: '', familleId: 'u-famille-1-8', urlSource: null, actif: true, creeLe: DEPART, modifieLe: '2026-11-28T09:00:00.001Z', ...x,
});
const PRISE = articleBase('a1', { libelle: 'Prise double', code: 'PR-01' });
const CABLE = articleBase('a2', { libelle: 'Câble souple', code: 'CA-02', unite: 'm2' });
const GAINE = articleBase('a3', { libelle: 'Gaine', code: 'GA-03', unite: 'm' });
const OUVRAGE = articleBase('o1', { libelle: 'Pose de prises', code: 'OP-01', type: 'compose', prixAchat: null, familleId: 'u-famille-3' });
const CATALOGUE = [PRISE, CABLE, GAINE, OUVRAGE];
const COMPOSANTS = { o1: [{ composantId: 'a1', quantite: '2', ordre: 1 }, { composantId: 'a2', quantite: '1', ordre: 2 }] };

/**
 * Fausse porte `devisBase` avec état. `forcer(corps, etat)` : réponse imposée (refus, panne), sinon la règle normale du service.
 * Rend { appels, etat, ecritures() }.
 */
async function simulerPorte(page, { articles = CATALOGUE, composants = COMPOSANTS, familles = null, forcer = null } = {}) {
  const appels = [];
  let horloge = 100;
  const date = () => new Date(Date.UTC(2026, 10, 30, 10, 0, 0, ++horloge)).toISOString();
  const etat = { familles: familles ?? famillesDepart(), articles: articles.map((a) => ({ ...a })), composants: structuredClone(composants) };
  const typeDe = (fid) => { const f = etat.familles.find((x) => x.id === fid); if (!f) return null; const haut = f.parentId ? etat.familles.find((x) => x.id === f.parentId) : f; return haut?.type ?? null; };
  const refus = (erreurs, code) => ok({ ok: false, ...(code ? { code } : {}), erreurs });
  const art = (id) => etat.articles.find((x) => x.id === id);
  const ouvrage = (a) => ({ ok: true, article: { ...a }, composants: (etat.composants[a.id] ?? []).map((c) => ({ ...c })), calcul: {} });
  await page.route('**/devisBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const special = forcer?.(c, etat);
    if (special) return route.fulfill(special);
    switch (c.action) {
      case 'lister_familles': return route.fulfill(ok({ ok: true, familles: etat.familles.map((f) => ({ ...f })) }));
      case 'lister_articles': {
        const debut = c.decalage ?? 0;
        return route.fulfill(ok({ ok: true, articles: etat.articles.slice(debut, debut + (c.limite ?? 500)).map((a) => ({ ...a })), total: etat.articles.length }));
      }
      case 'poser_familles_depart':
        if (!etat.familles.length) etat.familles = famillesDepart().map((f) => ({ ...f, modifieLe: date() }));
        return route.fulfill(ok({ ok: true, familles: etat.familles }));
      case 'creer_famille': {
        const f = { id: `u-libre-${horloge}`, nom: c.nom, parentId: c.parentId || null, type: null, cleDepart: null, actif: true, modifieLe: date() };
        etat.familles.push(f);
        return route.fulfill(ok({ ok: true, famille: { ...f } }));
      }
      case 'renommer_famille': case 'activer_famille': {
        const f = etat.familles.find((x) => x.id === c.id);
        if (!f) return route.fulfill(refus({ general: MESSAGE_FAMILLE_INTROUVABLE }, 'introuvable'));
        if (c.attendu !== f.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT_FAMILLE }, 'conflit'));
        Object.assign(f, c.action === 'renommer_famille' ? { nom: c.nom } : { actif: c.actif }, { modifieLe: date() });
        return route.fulfill(ok({ ok: true, famille: { ...f } }));
      }
      case 'creer_article': {
        const s = c.article ?? {};
        const type = s.type ?? typeDe(s.familleId);
        const unite = NORMALISEES[s.unite] ?? s.unite ?? 'u';
        if (type !== 'texte' && !UNITES.includes(unite)) return route.fulfill(refus({ unite: refusUnite(s.unite) }));
        if (s.code && etat.articles.some((x) => x.actif && x.code === s.code)) return route.fulfill(refus({ code: refusCode(s.code) }));
        const a = articleBase(`n${horloge}`, { ...s, unite, type, prixAchat: s.prixAchat === undefined ? null : String(s.prixAchat), creeLe: date(), modifieLe: date() });
        etat.articles.push(a);
        return route.fulfill(ok({ ok: true, article: { ...a } }));
      }
      default: break;
    }
    const cible = art(c.id ?? c.articleComposeId);
    if (!cible) return route.fulfill(refus({ general: MESSAGE_INTROUVABLE }, 'introuvable'));
    if (c.action === 'lire_ouvrage') return route.fulfill(ok(ouvrage(cible)));
    if (c.attendu !== cible.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT }, 'conflit'));
    if (c.action === 'modifier_article') { Object.assign(cible, c.patch, { modifieLe: date() }); return route.fulfill(ok({ ok: true, article: { ...cible } })); }
    if (c.action === 'activer_article') { Object.assign(cible, { actif: c.actif, modifieLe: date() }); return route.fulfill(ok({ ok: true, article: { ...cible } })); }
    if (['ajouter_composant', 'modifier_composant', 'retirer_composant'].includes(c.action)) {
      const liste = etat.composants[cible.id] ??= [];
      if (c.action === 'ajouter_composant') liste.push({ composantId: c.composantId, quantite: c.quantite, ordre: liste.length + 1 });
      if (c.action === 'modifier_composant') liste.find((x) => x.composantId === c.composantId).quantite = c.quantite;
      if (c.action === 'retirer_composant') liste.splice(liste.findIndex((x) => x.composantId === c.composantId), 1);
      cible.modifieLe = date();
      return route.fulfill(ok(ouvrage(cible)));
    }
    return route.fulfill(erreurServeur(400, 'INVALID_ARGUMENT', 'Demande invalide.'));
  });
  const LECTURES = ['lister_familles', 'lister_articles', 'lire_ouvrage'];
  return { appels, etat, ecritures: () => appels.filter((a) => !LECTURES.includes(a.action)) };
}

/** Badge simulé (mêmes mentions que le vrai), posé AVANT le chargement de la page. */
async function poserBadge(page, espace = 'espace-essai') {
  await page.addInitScript((e) => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: e } }; }, espace);
}
/** Fiche semée, badge posé, connexion sur le Catalogue de 0.1 (dans une maison à `modules`, l'accueil du CRM n'existe pas : on n'attend pas ses objectifs). */
async function ouvrirCatalogue(page, { fiche = FICHE_SQL, email = JEROME, badge = true } = {}) {
  await semerFiche(fiche);
  if (badge) await poserBadge(page);
  await connecter(page, email, { attendreAccueil: false, route: 'devis/bordereau' });
  await expect(page.locator('.page-devis')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Catalogue');
  await expect(page.locator('.page-devis .chargement')).toHaveCount(0);
  await attendreCalme(page);
}
const ligne = (page, id) => page.locator(`.ligne-article[data-id="${id}"]`);
const dialogue = (page) => page.getByRole('dialog').last();
async function ouvrirMenu(page) {
  if (estTelephone(page) && !(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
}
async function fermerMenu(page) {
  if (estTelephone(page) && (await page.locator('.coquille.menu-ouvert').count())) await page.keyboard.press('Escape');
}
/** Toutes les actions reçues sont dans ACTIONS_APPELEES, et rien n'a été créé ni changé dans Firestore (catalogue et familles de 0.1). */
async function verifierRienDansFirestore(appels) {
  expect(ACTIONS_APPELEES.length).toBeGreaterThan(10);
  for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action);
  expect(await listerDocuments('devis_articles')).toEqual([]);
  expect(await lireDocument('devis_parametres/familles')).toBeNull();
}

// ---------------------------------------------------------------- SC7 et SC8 : lecture

test('SC7 fiche SQL, titulaire : le Catalogue de 0.1 montre les articles de la porte (120,00 €, m², ouvrage calculé, « — » en Utilisation) ; menu « Catalogue », jamais « Devis 0.2.0 »', async ({ page }, info) => {
  const { appels } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('.page-devis .tableau-articles thead th')).toContainText(['Libellé', 'Famille', 'Code', 'Unité', 'Prix d’achat HT', 'Prix de vente HT', 'TVA', 'Utilisation', 'État']);
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  await expect(ligne(page, 'a1').locator('[data-colonne="libelle"]')).toHaveText('Prise double');
  await expect(ligne(page, 'a1').locator('[data-colonne="prixVente"]')).toHaveText(eur('120,00'));
  await expect(ligne(page, 'a1').locator('[data-colonne="famille"]')).toHaveText('Fournitures › Électricité');
  await expect(ligne(page, 'a2').locator('[data-colonne="unite"]')).toHaveText('m²');
  // Ouvrage : 2 × 100 + 1 × 100 = 300 € de déboursé sec, 360,00 € de vente à 20 %.
  await expect(ligne(page, 'o1').locator('[data-colonne="prixAchat"]')).toHaveText(eur('300,00'));
  await expect(ligne(page, 'o1').locator('[data-colonne="prixVente"]')).toHaveText(eur('360,00'));
  await expect(ligne(page, 'a1').locator('[data-colonne="usage"]')).toHaveText('—');
  await capturer(page, info, 'SC7-catalogue-sql');
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-entree[data-chemin^="devis/"]').first()).toBeVisible();
  await expect(page.locator('.menu .menu-entree[data-chemin^="devisbase"]')).toHaveCount(0);
  await expect(page.locator('.menu')).not.toContainText('Devis 0.2.0');
  await fermerMenu(page);
  await page.locator('[data-action="retour-devis"]').click();
  await expect(page).toHaveURL(/#\/devis\/liste$/);
  await page.locator('[data-action="ouvrir-bordereau"]').click();
  await expect(page).toHaveURL(/#\/devis\/bordereau$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  await verifierRienDansFirestore(appels);
});

test('SC8 fiche « comme l\'espace pilote » (5 modules Achats + devis, maison neutre), compte non titulaire : Catalogue par le menu, même liste, modification par la porte', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page);
  await semerFiche({ ...ECRAN_PARCOURS, configuration_crm: 'neutre', modules: [...ACHATS, 'devis'], source_devis: 'sql' });
  await poserBadge(page);
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  await ouvrirMenu(page);
  const entree = page.locator('.menu .menu-entree[data-chemin="devis/liste"]');
  await expect(entree).toHaveCount(1);
  await expect(page.locator('.menu .menu-entree[data-chemin^="devisbase"]')).toHaveCount(0);
  await montrerEntree(page, 'devis/liste');
  await entree.click();
  await fermerMenu(page);
  await expect(page).toHaveURL(/#\/devis\/liste$/);
  await page.locator('[data-action="ouvrir-bordereau"]').click();
  await expect(page).toHaveURL(/#\/devis\/bordereau$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  await expect(ligne(page, 'a1').locator('[data-colonne="prixVente"]')).toHaveText(eur('120,00'));
  await attendreCalme(page);
  await capturer(page, info, 'SC8-espace-comme-le-pilote');
  const cellule = ligne(page, 'a3').locator('[data-colonne="libelle"]');
  await cellule.locator('button').click();
  await cellule.locator('input').fill('Gaine annelée');
  await cellule.locator('input').press('Enter');
  await expect(ligne(page, 'a3').locator('[data-colonne="libelle"]')).toHaveText('Gaine annelée');
  expect(ecritures()).toEqual([{ action: 'modifier_article', id: 'a3', patch: { libelle: 'Gaine annelée' }, attendu: GAINE.modifieLe }]);
  await verifierRienDansFirestore(appels);
});

// ---------------------------------------------------------------- SC9 à SC13 : écritures

test('SC9 modifier un libellé sur place : UNE demande modifier_article (patch = le libellé seul, attendu lu) ; modifié entre-temps : le texte du serveur sous la case, la case reste ouverte', async ({ page }, info) => {
  const { appels, etat, ecritures } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  const cellule = ligne(page, 'a1').locator('[data-colonne="libelle"]');
  await cellule.locator('button').click();
  await cellule.locator('input').fill('Prise double 16 A');
  await cellule.locator('input').press('Enter');
  await expect(cellule).toHaveText('Prise double 16 A');
  expect(ecritures()).toEqual([{ action: 'modifier_article', id: 'a1', patch: { libelle: 'Prise double 16 A' }, attendu: PRISE.modifieLe }]);
  await attendreCalme(page);
  // La porte avance le modifieLe dans le dos de l'écran (un autre poste a modifié l'article).
  etat.articles.find((a) => a.id === 'a1').modifieLe = '2026-12-01T08:00:00.000Z';
  await cellule.locator('button').click();
  await cellule.locator('input').fill('Prise double 20 A');
  await cellule.locator('input').press('Enter');
  await expect(cellule.locator('[data-erreur="libelle"]')).toContainText(MESSAGE_CONFLIT);
  await expect(cellule.locator('input')).toBeVisible();
  expect(ecritures()).toHaveLength(2);
  await capturer(page, info, 'SC9-modifie-entre-temps');
  await verifierRienDansFirestore(appels);
});

/** « + Article » : la fenêtre de 0.1. */
async function ouvrirAjout(page) {
  await page.locator('.page-devis [data-action="nouvel-article"]').click();
  await expect(dialogue(page)).toContainText('Ajouter un article');
}
async function choisirFamille(page, recherche, chemin) {
  const entree = dialogue(page).locator('#article-familleId');
  await entree.click();
  await entree.fill(recherche);
  await dialogue(page).getByRole('option', { name: chemin, exact: true }).click();
  await expect(entree).toHaveValue(chemin);
}

test('SC10 « Ajouter un article » : famille en uuid de la base, unité telle que tapée, type en code de la base ; un code déjà pris est refusé avant tout envoi', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  // Code déjà pris : le refus de 0.1, rien ne part.
  await ouvrirAjout(page);
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Prise double bis');
  await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
  await dialogue(page).getByRole('textbox', { name: /Code/ }).fill('PR-01');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialogue(page).locator('[data-erreur="code"]')).toContainText('déjà utilisé');
  expect(ecritures()).toEqual([]);
  await dialogue(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Création : Fournitures › Électricité (trois sous-familles portent ce nom), m², 100 €.
  await ouvrirAjout(page);
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Plaque de plâtre');
  await choisirFamille(page, 'Électricité', 'Fournitures › Électricité');
  await dialogue(page).locator('#article-unite').selectOption('m²');
  await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const [creation] = ecritures();
  expect(creation.action).toBe('creer_article');
  expect(creation.article.familleId).toBe('u-famille-1-8');
  expect(creation.article.unite).toBe('m²');
  if ('type' in creation.article) expect(creation.article.type).toBe('type01');
  expect(creation.article.prixAchat).toBe(100);
  const nouvelle = page.locator('.ligne-article', { hasText: 'Plaque de plâtre' });
  await expect(nouvelle.locator('[data-colonne="prixVente"]')).toHaveText(eur('120,00'));
  await expect(nouvelle.locator('[data-colonne="unite"]')).toHaveText('m²');
  await capturer(page, info, 'SC10-article-cree');
  await verifierRienDansFirestore(appels);
});

test('SC11 fenêtre Composition : retirer, changer une quantité, ajouter → trois gestes dans l\'ordre avec l\'« attendu » rendu ; changer l\'ordre : refus, rien n\'est écrit', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  await ligne(page, 'o1').locator('[data-action="composer"]').click();
  const d = dialogue(page);
  await expect(d).toContainText('Composition : Pose de prises');
  await expect(d.locator('.composant')).toHaveCount(2);
  // Retirer le câble, passer la prise à 3, ajouter la gaine.
  await d.locator('.composant[data-article-id="a2"] [data-action="retirer-composant"]').click();
  await d.locator('.composant[data-article-id="a1"] [data-champ="quantite-composant"]').fill('3');
  await d.locator('[data-champ="recherche-composant"]').fill('Gaine');
  await d.locator('.resultat-composant[data-article-id="a3"]').click();
  await expect(d.locator('.composant')).toHaveCount(2);
  await capturer(page, info, 'SC11-composition');
  await d.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const gestes = ecritures();
  expect(gestes.map((g) => [g.action, g.composantId])).toEqual([['retirer_composant', 'a2'], ['modifier_composant', 'a1'], ['ajouter_composant', 'a3']]);
  expect(gestes[0].attendu).toBe(OUVRAGE.modifieLe);
  expect(gestes[1].attendu).not.toBe(gestes[0].attendu);
  expect(gestes[2].attendu).not.toBe(gestes[1].attendu);
  expect(gestes[1].quantite).toBe('3');
  // 3 × 100 + 1 × 100 = 400 € de déboursé sec, 480,00 € de vente.
  await expect(ligne(page, 'o1').locator('[data-colonne="prixVente"]')).toHaveText(eur('480,00'));
  // Changer l'ordre (Monter) : porte manquante, message dans la fenêtre, aucune écriture.
  const avant = ecritures().length;
  await ligne(page, 'o1').locator('[data-action="composer"]').click();
  await dialogue(page).getByRole('button', { name: 'Monter : Gaine' }).click();
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialogue(page).locator('[data-erreur="composants"]')).toHaveText(MESSAGE_PORTE_ORDRE);
  await expect(dialogue(page)).toBeVisible();
  expect(ecritures()).toHaveLength(avant);
  await capturer(page, info, 'SC11-ordre-refuse');
  await dialogue(page).getByRole('button', { name: 'Annuler' }).click();
  await verifierRienDansFirestore(appels);
});

test('SC12 Désactiver puis « Annuler » : activer_article faux puis vrai, chacun avec son « attendu » ; entre les deux, l\'article est dans « Désactivés seulement »', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  await ligne(page, 'a3').locator('[data-action="desactiver"]').click();
  await dialogue(page).getByRole('button', { name: 'Désactiver' }).click();
  await expect(page.locator('.toast')).toContainText('Article désactivé');
  await expect(ligne(page, 'a3')).toHaveCount(0);
  await page.locator('[data-action="filtres"]').click();
  await dialogue(page).getByRole('checkbox', { name: 'Désactivés seulement' }).check();
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(ligne(page, 'a3')).toBeVisible();
  await expect(ligne(page, 'a3')).toContainText('Désactivé');
  await capturer(page, info, 'SC12-desactive');
  await page.locator('.toast [data-action="toast-action"]').click();
  await expect(ligne(page, 'a3')).toHaveCount(0);
  const [faux, vrai] = ecritures();
  expect(faux).toEqual({ action: 'activer_article', id: 'a3', actif: false, attendu: GAINE.modifieLe });
  expect(vrai.action).toBe('activer_article');
  expect(vrai.actif).toBe(true);
  expect(vrai.attendu).not.toBe(GAINE.modifieLe);
  expect(ecritures()).toHaveLength(2);
  await verifierRienDansFirestore(appels);
});

test('SC13 Réglages > Devis > Familles d\'articles : ajouter une sous-famille (parent en uuid), la renommer (attendu), la désactiver ; rien dans Firestore', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  await page.evaluate(() => { location.hash = '#/reglages/devis'; });
  await expect(page.locator('#reglages-familles')).toBeVisible();
  await attendreCalme(page);
  const groupe = page.locator('#reglages-familles [data-groupe="famille-1"]');
  await groupe.locator('[data-champ="nouvelle-sous-famille"]').fill('Domotique');
  await groupe.locator('[data-action="ajouter-sous-famille"]').click();
  await expect(page.locator('.toast', { hasText: 'Sous-famille « Domotique » ajoutée' })).toBeVisible();
  const creation = ecritures().find((e) => e.action === 'creer_famille');
  expect(creation).toEqual({ action: 'creer_famille', nom: 'Domotique', parentId: 'u-famille-1' });
  const nouvelle = groupe.locator('.ligne-reglage', { has: page.locator('input[aria-label="Renommer la sous-famille Domotique"]') });
  await expect(nouvelle).toHaveCount(1);
  const champ = nouvelle.locator('input');
  await champ.fill('Domotique et alarmes');
  await champ.press('Enter');
  await expect(page.locator('.toast', { hasText: 'Sous-famille renommée' })).toBeVisible();
  const renommage = ecritures().find((e) => e.action === 'renommer_famille');
  expect(renommage.nom).toBe('Domotique et alarmes');
  expect(renommage.id).toMatch(/^u-libre-/);
  expect(typeof renommage.attendu).toBe('string');
  expect(renommage.attendu.length).toBeGreaterThan(0);
  await attendreCalme(page);
  // Comme en 0.1, la ligne n'est pas redessinée après un renommage (son libellé d'accessibilité garde l'ancien nom) : on la retrouve par son identifiant.
  const ligneRenommee = groupe.locator(`.ligne-reglage[data-famille="${renommage.id}"]`);
  await expect(ligneRenommee.locator('input')).toHaveValue('Domotique et alarmes');
  await ligneRenommee.locator('[data-action="desactiver-famille"]').click();
  await dialogue(page).getByRole('button', { name: 'Désactiver' }).click();
  await expect(page.locator('.toast', { hasText: 'désactivée' })).toBeVisible();
  await expect.poll(() => ecritures().filter((e) => e.action === 'activer_famille').length).toBe(1);
  expect(ecritures().find((e) => e.action === 'activer_famille')).toMatchObject({ id: renommage.id, actif: false });
  await capturer(page, info, 'SC13-familles');
  await verifierRienDansFirestore(appels);
});

// ---------------------------------------------------------------- SC14 et SC15 : cas vide, cas d'erreur

test('SC14 cas vide : porte sans article ni famille → le « catalogue vide » de 0.1, les sept familles de départ ; « Ajouter un article » pose d\'abord les familles de départ', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page, { articles: [], composants: {}, familles: [] });
  await ouvrirCatalogue(page);
  await expect(page.locator('.page-devis .etat-vide')).toContainText('Aucun article. Un article est une ligne de ton catalogue de prix');
  await expect(page.locator('.page-devis .etat-vide [data-action="nouvel-article-vide"]')).toBeVisible();
  await capturer(page, info, 'SC14-catalogue-vide');
  await page.locator('[data-action="filtres"]').click();
  for (const n of [1, 2, 3, 4, 5, 6, 7]) await expect(dialogue(page).locator(`[data-cle="familles"][data-valeur="famille-${n}"]`)).toHaveCount(1);
  await dialogue(page).getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.page-devis .etat-vide [data-action="nouvel-article-vide"]').click();
  await expect(dialogue(page)).toContainText('Ajouter un article');
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Prise double');
  await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(ecritures().map((e) => e.action)).toEqual(['poser_familles_depart', 'creer_article']);
  expect(ecritures()[1].article.familleId).toBe('u-famille-1');
  await expect(page.locator('.ligne-article', { hasText: 'Prise double' }).locator('[data-colonne="prixVente"]')).toHaveText(eur('120,00'));
  await verifierRienDansFirestore(appels);
});

// ---------------------------------------------------------------- Corrections après la relecture de la PR 866 (le nom commence par le numéro du point)

const MESSAGE_OUVRAGE_CREE_INCOMPLET = 'L’article a bien été créé, mais sa composition n’est pas complète : ouvre-le depuis la liste (« Composition ») pour la compléter.';

test('1 « Ajouter un article » d\'un ouvrage dont un composant est refusé : la fenêtre se ferme (jamais un second ouvrage), le message dit de le compléter depuis la liste', async ({ page }, info) => {
  const { appels, ecritures } = await simulerPorte(page, {
    forcer: (c) => (c.action === 'ajouter_composant' && c.composantId === 'a2' ? ok({ ok: false, code: 'conflit', erreurs: { general: MESSAGE_CONFLIT } }) : null),
  });
  await ouvrirCatalogue(page);
  await ouvrirAjout(page);
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Pose de câbles');
  await choisirFamille(page, 'Ouvrages', 'Ouvrages');
  const recherche = dialogue(page).getByRole('searchbox', { name: 'Ajouter un composant' });
  for (const [mot, id] of [['Prise', 'a1'], ['Câble', 'a2']]) {
    await recherche.fill(mot);
    await dialogue(page).locator(`.resultat-composant[data-article-id="${id}"]`).click();
  }
  await expect(dialogue(page).locator('.composant')).toHaveCount(2);
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const toast = page.locator('.toast').filter({ hasText: MESSAGE_OUVRAGE_CREE_INCOMPLET });
  await expect(toast).toBeVisible();
  await expect(toast).toContainText(MESSAGE_CONFLIT);
  await expect(page.locator('.toast').filter({ hasText: 'Article ajouté' })).toHaveCount(0);
  expect(ecritures().map((e) => [e.action, e.composantId ?? null])).toEqual([['creer_article', null], ['ajouter_composant', 'a1'], ['ajouter_composant', 'a2']]);
  // L'ouvrage est dans la liste, avec le seul composant écrit.
  const cree = page.locator('.ligne-article', { hasText: 'Pose de câbles' });
  await expect(cree).toHaveCount(1);
  await capturer(page, info, '1-ouvrage-cree-incomplet');
  await verifierRienDansFirestore(appels);
});

/** Requêtes d'écriture du navigateur vers Firestore qui parlent de `devis_articles` (canal d'écriture ou commit). */
function compterEcrituresFirestore(page) {
  const vues = [];
  page.on('request', (r) => {
    const url = r.url();
    if (r.method() !== 'POST' || !(/\/Write\/|:commit/.test(url))) return;
    if ((r.postData() ?? '').includes('devis_articles')) vues.push(url);
  });
  return vues;
}

test('SC15 cas d\'erreur : porte en panne, espace pas branché, panne après chargement, adaptateur introuvable ; jamais de repli sur Firebase', ATTENDUES, async ({ page }, info) => {
  // (a) Porte en 503 dès le chargement.
  let panne = 'unavailable';
  const { appels } = await simulerPorte(page, {
    forcer: () => {
      if (panne === 'unavailable') return erreurServeur(503, 'UNAVAILABLE', 'pg: la base dort');
      if (panne === 'eteint') return erreurServeur(403, 'PERMISSION_DENIED', MESSAGE_ETEINT);
      return null;
    },
  });
  const ecrituresFirestore = compterEcrituresFirestore(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('[data-erreur="lecture"]')).toHaveText(MESSAGE_SOUCI);
  await ouvrirAjout(page);
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Prise double');
  await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialogue(page).locator('[data-erreur]').filter({ hasText: /./ }).first()).toBeVisible();
  await expect(dialogue(page)).toBeVisible();
  expect(appels.some((a) => a.action === 'creer_article' || a.action === 'poser_familles_depart')).toBe(true); // la tentative est allée jusqu'à la porte
  await capturer(page, info, 'SC15-base-en-panne');
  await dialogue(page).getByRole('button', { name: 'Annuler' }).click();
  // (b) Espace pas branché : le message du serveur parle de « Devis 0.2.0 » ; l'écran dit « pas encore branché ».
  panne = 'eteint';
  await page.reload();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await expect(page.locator('.page-devis')).toBeVisible();
  await expect(page.locator('[data-erreur="lecture"]')).toHaveText(MESSAGE_NON_BRANCHE);
  await expect(page.locator('body')).not.toContainText('0.2.0');
  await capturer(page, info, 'SC15-pas-branche');
  // (c) Chargement réussi, puis la porte tombe et le signal change : la liste reste affichée, l'avis apparaît.
  panne = null;
  await page.reload();
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  await expect(page.locator('[data-erreur="lecture"]')).toBeHidden();
  await attendreCalme(page);
  panne = 'unavailable';
  let n = 0;
  await expect(async () => {
    n += 1;
    await ecrireDocument('devisbase_signaux/espace-essai', { compteur: n });
    await expect(page.locator('[data-erreur="lecture"]')).toHaveText(MESSAGE_SOUCI, { timeout: 2500 });
  }).toPass({ timeout: 20_000 });
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  expect(ecrituresFirestore).toEqual([]);
  await verifierRienDansFirestore(appels);
});

test('SC15 (d) l\'adaptateur ne se charge pas : avis de 0.1, « + Article » montre l\'erreur d\'écriture de 0.1, rien dans Firestore', ATTENDUES, async ({ page }) => {
  const { appels } = await simulerPorte(page);
  await page.route('**/js/modules/devis/adaptateur-base.js', (r) => r.abort());
  const ecrituresFirestore = compterEcrituresFirestore(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('[data-erreur="lecture"]')).toHaveText(ERREUR_LECTURE);
  await ouvrirAjout(page);
  await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Prise double');
  await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialogue(page).locator('[data-erreur="general"]')).toHaveText(ERREUR_ECRITURE);
  expect(ecrituresFirestore).toEqual([]);
  expect(appels).toEqual([]);
  await verifierRienDansFirestore(appels);
});

// ---------------------------------------------------------------- SC16 : mode Firebase, rien ne change

/** Écoute posée AVANT le chargement : requêtes vers la porte, vers l'adaptateur, vers le dossier de devisbase. */
function ecouterRequetes(page) {
  const vues = { porte: 0, adaptateur: 0, devisbase: 0 };
  page.on('request', (r) => {
    const url = r.url();
    if (/\/devisBase(\?|$)/.test(url)) vues.porte += 1;
    if (url.includes('/js/modules/devis/adaptateur-base.js')) vues.adaptateur += 1;
    if (url.includes('/js/modules/devisbase/')) vues.devisbase += 1;
  });
  return vues;
}

const FICHES_FIREBASE = [
  ['fiche Firebase', FICHE_FIREBASE],
  ['source « SQL » en majuscules', { ...ECRAN_PARCOURS, modules: ['devis'], source_devis: 'SQL' }],
  ['CRM de Jérôme, sans champ modules', { ...ECRAN_PARCOURS, source_devis: 'sql' }],
];
for (const [nom, fiche] of FICHES_FIREBASE) {
  test(`SC16 mode Firebase, ${nom} : rien ne change ; l'ancien drapeau du navigateur ne sert plus à rien`, async ({ page }) => {
    await simulerPorte(page);
    await poserBadge(page);
    await page.addInitScript(() => { try { localStorage.setItem('devis.sourceCatalogue', 'base'); } catch { /* stockage indisponible */ } });
    const vues = ecouterRequetes(page);
    await semerFiche(fiche);
    await connecter(page, JEROME, { attendreAccueil: false, route: 'devis/bordereau' });
    await expect(page.locator('.page-devis')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
    await attendreCalme(page);
    await ouvrirAjout(page);
    await dialogue(page).getByRole('textbox', { name: 'Libellé' }).fill('Prise double');
    await dialogue(page).getByRole('textbox', { name: /Prix d’achat/ }).fill('100');
    await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.ligne-article', { hasText: 'Prise double' }).locator('[data-colonne="prixVente"]')).toHaveText(eur('120,00'));
    await expect.poll(async () => (await listerDocuments('devis_articles')).map((a) => a.libelle)).toEqual(['Prise double']);
    expect(vues).toEqual({ porte: 0, adaptateur: 0, devisbase: 0 });
    // L'avis de lecture garde le texte exact de 0.1 (aucun parcours ne le provoque : on le pose, puis on fait redessiner l'écran par la recherche).
    await page.evaluate(async () => { const D = await import('/js/modules/devis/donnees.js'); D.etat.erreurLecture = true; });
    const recherche = page.getByRole('searchbox').first();
    await recherche.fill('P');
    await recherche.fill('');
    await expect(page.locator('[data-erreur="lecture"]')).toHaveText(ERREUR_LECTURE);
    await page.evaluate(async () => { const D = await import('/js/modules/devis/donnees.js'); D.etat.erreurLecture = false; });
  });
}

test('SC16 contre-épreuve : en fiche SQL, la même écoute voit la porte, l\'adaptateur et le dossier de devisbase (le compteur n\'est pas aveugle)', async ({ page }) => {
  await simulerPorte(page);
  const vues = ecouterRequetes(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('.ligne-article')).toHaveCount(4);
  expect(vues.porte).toBeGreaterThan(0);
  expect(vues.adaptateur).toBeGreaterThan(0);
  expect(vues.devisbase).toBeGreaterThan(0);
});

// ---------------------------------------------------------------- SC17 : le reste du module reste sur Firebase

test('SC17 fiche SQL : la liste des devis et les réglages restent sur Firebase ; le signal de la base recharge le Catalogue en direct', async ({ page }) => {
  const { appels, etat } = await simulerPorte(page);
  await ouvrirCatalogue(page);
  // (a) La liste des devis s'ouvre avec son cas vide.
  await page.evaluate(() => { location.hash = '#/devis/liste'; });
  await expect(page.getByRole('heading', { name: 'Devis', level: 1 })).toBeVisible();
  await expect(page.locator('.etat-vide').first()).toBeVisible();
  // (b) Réglages > Devis > Général : la marge passe de 20 à 30, écrite dans Firestore ; le Catalogue suit (130,00 €).
  await page.evaluate(() => { location.hash = '#/reglages/devis'; });
  await expect(page.locator('#devis-marge')).toHaveValue('20');
  await page.locator('#devis-marge').fill('30');
  await page.locator('[data-action="enregistrer-reglages-devis"]').click();
  await expect(page.locator('.toast')).toContainText('Réglages des devis enregistrés');
  await expect.poll(async () => (await lireDocument('devis_parametres/reglages'))?.marge).toBe(30);
  await page.evaluate(() => { location.hash = '#/devis/bordereau'; });
  await expect(ligne(page, 'a1').locator('[data-colonne="prixVente"]')).toHaveText(eur('130,00'));
  // (c) En direct : un article de plus dans la base, puis le signal → il apparaît sans recharger la page.
  await attendreCalme(page);
  etat.articles.push(articleBase('a9', { libelle: 'Interrupteur va-et-vient', code: 'IN-09' }));
  let n = 0;
  await expect(async () => {
    n += 1;
    await ecrireDocument('devisbase_signaux/espace-essai', { compteur: n });
    await expect(ligne(page, 'a9')).toBeVisible({ timeout: 2500 });
  }).toPass({ timeout: 20_000 });
  expect(await listerDocuments('devis_articles')).toEqual([]);
  for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action);
});
