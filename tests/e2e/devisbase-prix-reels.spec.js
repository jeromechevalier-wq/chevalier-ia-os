// Devis 0.2.0, PR 5-2 (28/11/2026) : bloc « Prix d'achat réels » de la fiche article (lier un article à des articles internes des Achats, quantité, délier),
// badge « Hausse » (fiche et liste du Catalogue), export des liens. Même simulation que devisbase-ecriture.spec.js : fausse fonction `devisBase` par page.route
// (protocole « callable », préparation CORS), module allumé par le champ `modules`, badge par `window.__accesBase`. La fausse fonction garde un état (articles,
// liens, `modifieLe` qui avance à chaque écriture) et rend les VRAIS textes du service. Elle ne calcule NI écart NI alerte : chaque scénario donne les nombres
// et le booléen `alerte` que le vrai service rendrait (le calcul est verrouillé par S21 et S17.40 et suivants).
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase/ (jamais commitées), nommées avec le projet.
// Données fictives : « Ciment gris » vendu au kg, fiche à 100 € ; article interne « Ciment 25 kg » (sac).
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, estTelephone, allerA, ouvrirSectionReglages, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, creer } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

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
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

// Textes du service (functions/src/base/devis-base.js).
const MESSAGE_CONFLIT = 'Cet article a été modifié entre-temps : recharge-le.';
const MESSAGE_INTROUVABLE = 'Article introuvable.';
const MESSAGE_QUANTITE_POSITIVE = 'La quantité doit être plus grande que 0.';
const MESSAGE_LIEN_DOUBLON = 'Cet article interne est déjà lié à cet article. Change sa quantité au lieu de le lier deux fois.';
const MESSAGE_ARTICLE_LIE = 'Cet article est lié à des articles internes (prix d\'achat réels) : retire d\'abord ses liens.';
const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'kg', 't', 'l', 'lot', 'forfait', 'h', 'jour', 'ens', 'paire', 'semaine', 'mois'];
/** Les seules actions que l'écran a le droit d'envoyer (E14, PR 5-2 comprise). */
const ACTIONS_APPELEES = ['lister_articles', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart',
  'lire_article', 'lister_unites', 'creer_article', 'modifier_article', 'activer_article',
  'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens'];
const verifierActions = (appels) => { for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action); };

const REFS = [
  { id: 'r-ciment', nom: 'Ciment 25 kg', uniteReference: 'sac', actif: true },
  { id: 'r-sable', nom: 'Sable 35 kg', uniteReference: 'sac', actif: true },
  { id: 'r-vieux', nom: 'Ancien ciment', uniteReference: 'sac', actif: false },
];
/** Prix réel que le VRAI service rendrait (jamais calculé ici). */
const RESUME_HAUSSE = { dernierPrix: 115, derniereDate: '2026-11-12', dernierFournisseur: 'Fournisseur Essai', ecartFichePct: 15, nbReferences: 1, nbLignes: 2, nbLignes6Mois: 2,
  premiereDate6Mois: '2026-06-12', premierPrix6Mois: 100, prixMin6Mois: 100, prixMoyen6Mois: 107.5, variation6MoisPct: 15, alerte: true };
const LIGNES_HAUSSE = [
  { datePrix: '2026-11-12', fournisseur: 'Fournisseur Essai', nomAgence: 'Agence Nord', articleInterne: 'Ciment 25 kg', uniteReference: 'sac', quantite: 1, referenceFournisseur: 'REF-1', designationFournisseur: 'Ciment gris 25 kg', prixUniteReference: 115, prixUniteVente: 115 },
  { datePrix: '2026-06-12', fournisseur: 'Fournisseur Essai', nomAgence: 'Agence Nord', articleInterne: 'Ciment 25 kg', uniteReference: 'sac', quantite: 1, referenceFournisseur: 'REF-1', designationFournisseur: 'Ciment gris 25 kg', prixUniteReference: 100, prixUniteVente: 100 },
];
const prixReelDe = (r) => (r ? { dernierPrix: r.dernierPrix, derniereDate: r.derniereDate, dernierFournisseur: r.dernierFournisseur, ecartFichePct: r.ecartFichePct, variation6MoisPct: r.variation6MoisPct,
  premierPrix6Mois: r.premierPrix6Mois, premiereDate6Mois: r.premiereDate6Mois, nbReferences: r.nbReferences, nbLignes: r.nbLignes, alerte: r.alerte } : null);

const CIMENT = { id: 'a1', libelle: 'Ciment gris', unite: 'kg', prixAchat: '100.00', code: 'CIM-1', tauxTva: '20.00', type: 'type01', prixVenteForce: null, marge: '20.00',
  reference: '', marque: '', familleId: 'u-famille-1', urlSource: null, actif: true, creeLe: '2026-11-01T09:00:00.000Z', modifieLe: '2026-11-01T09:00:00.000Z' };
const PRISE = { ...CIMENT, id: 'a2', libelle: 'Prise double', unite: 'u', code: 'PR-01' };

/**
 * Faux service avec état. `liens` = { articleId: [{ referenceId, quantite }] } ; `prix` = { articleId: { resume, lignes } } (ce que le vrai service rendrait quand
 * l'article a des liens) ; `forcer(corps, etat)` : réponse imposée. Rend { appels, etat }.
 */
async function simulerServeur(page, { articles = [CIMENT, PRISE], liens = {}, prix = {}, forcer = null, retard = null } = {}) {
  const appels = [];
  let horloge = 0;
  const date = () => new Date(Date.UTC(2026, 10, 28, 10, 0, 0, ++horloge)).toISOString();
  const premiers = FAMILLES_PAR_DEFAUT.filter((f) => !f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: null, type: VERS_BASE[typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)], actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const sous = FAMILLES_PAR_DEFAUT.filter((f) => f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: `u-${f.parentId}`, type: null, actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const etat = { familles: [...premiers, ...sous], articles: articles.map((a) => ({ ...a })), liens: Object.fromEntries(Object.entries(liens).map(([k, v]) => [k, v.map((l) => ({ ...l }))])) };
  const typeDe = (fid) => { const f = etat.familles.find((x) => x.id === fid); if (!f) return null; const haut = f.parentId ? etat.familles.find((x) => x.id === f.parentId) : f; return haut?.type ?? null; };
  const refus = (erreurs, code) => ok({ ok: false, ...(code ? { code } : {}), erreurs });
  const resumeDe = (a) => ((etat.liens[a.id] ?? []).length ? (prix[a.id]?.resume ?? null) : null);
  const rendu = (a) => ({ ...a, prixVente: 120, margeAppliquee: 20, prixReel: prixReelDe(resumeDe(a)) });
  const complet = (a) => ({
    ok: true, article: rendu(a),
    liens: (etat.liens[a.id] ?? []).map((l) => { const r = REFS.find((x) => x.id === l.referenceId); return { referenceId: l.referenceId, nom: r.nom, uniteReference: r.uniteReference, referenceActive: r.actif, quantite: l.quantite, modifieLe: a.modifieLe }; }),
    resume: resumeDe(a), lignes: resumeDe(a) ? (prix[a.id]?.lignes ?? []) : [],
  });
  await page.route('**/devisBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const ms = retard?.(c);
    if (ms) await new Promise((r) => { setTimeout(r, ms); });
    const special = forcer?.(c, etat);
    if (special) return route.fulfill(special);
    if (c.action === 'lister_familles') return route.fulfill(ok({ ok: true, familles: etat.familles }));
    if (c.action === 'lister_articles') return route.fulfill(ok({ ok: true, articles: etat.articles.map(rendu), total: etat.articles.length }));
    if (c.action === 'lister_unites') return route.fulfill(ok({ ok: true, unites: UNITES }));
    if (c.action === 'lister_references') {
      const q = String(c.recherche ?? '').toLowerCase();
      return route.fulfill(ok({ ok: true, references: REFS.filter((r) => r.actif && r.nom.toLowerCase().includes(q)).map(({ id, nom, uniteReference, actif }) => ({ id, nom, uniteReference, actif })) }));
    }
    if (c.action === 'lister_liens') {
      const tous = etat.articles.flatMap((a) => (etat.liens[a.id] ?? []).map((l) => ({ article: a.libelle, codeArticle: a.code, articleInterne: REFS.find((r) => r.id === l.referenceId).nom,
        uniteReference: 'sac', quantite: l.quantite, dernierPrix: resumeDe(a)?.dernierPrix ?? null, derniereDate: resumeDe(a)?.derniereDate ?? null })));
      return route.fulfill(ok({ ok: true, liens: tous.slice(c.decalage ?? 0, (c.decalage ?? 0) + (c.limite ?? 500)), total: tous.length }));
    }
    const a = etat.articles.find((x) => x.id === (c.id ?? c.articleId));
    if (!a) return route.fulfill(refus({ general: MESSAGE_INTROUVABLE }, 'introuvable'));
    if (c.action === 'lire_article') return route.fulfill(ok({ ok: true, article: rendu(a) }));
    if (c.action === 'lire_prix_reel') return route.fulfill(ok(complet(a)));
    if (c.attendu !== a.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT }, 'conflit'));
    const liste = (etat.liens[a.id] ??= []);
    if (c.action === 'modifier_article') {
      if (c.patch?.familleId !== undefined && typeDe(c.patch.familleId) === 'texte' && liste.length) return route.fulfill(refus({ familleId: MESSAGE_ARTICLE_LIE }));
      Object.assign(a, c.patch, { modifieLe: date() });
      return route.fulfill(ok({ ok: true, article: rendu(a) }));
    }
    if (c.action === 'activer_article') { Object.assign(a, { actif: c.actif, modifieLe: date() }); return route.fulfill(ok({ ok: true, article: rendu(a) })); }
    const quantite = c.quantite === undefined ? 1 : Number(String(c.quantite).replace(',', '.'));
    if (['lier_reference', 'modifier_lien'].includes(c.action) && !(quantite > 0)) return route.fulfill(refus({ quantite: MESSAGE_QUANTITE_POSITIVE }));
    if (c.action === 'lier_reference') {
      if (liste.some((l) => l.referenceId === c.referenceId)) return route.fulfill(refus({ referenceId: MESSAGE_LIEN_DOUBLON }));
      liste.push({ referenceId: c.referenceId, quantite });
    } else if (c.action === 'modifier_lien') liste.find((l) => l.referenceId === c.referenceId).quantite = quantite;
    else if (c.action === 'delier_reference') etat.liens[a.id] = liste.filter((l) => l.referenceId !== c.referenceId);
    else return route.fulfill(erreurServeur(400, 'INVALID_ARGUMENT', 'Demande invalide.'));
    a.modifieLe = date();
    return route.fulfill(ok(complet(a)));
  });
  return { appels, etat };
}

async function poserBadge(page) {
  await page.addInitScript(() => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }; });
}
async function ouvrirCatalogue(page) {
  await semerModules(['devisbase']);
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await expect(page.locator('.page-devisbase [data-etat="chargement"]')).toHaveCount(0);
}
const fiche = (page) => page.locator('.devisbase-dialogue-fiche');
const bloc = (page) => fiche(page).locator('[data-zone="prix-reels"]');
const ligneLien = (page, ref) => bloc(page).locator(`li.devisbase-lien[data-reference="${ref}"]`);
/** Ouvre « Modifier l'article » par sa ligne et attend le bloc chargé. */
async function ouvrirFiche(page, libelle) {
  await page.locator('.tableau-catalogue-base tbody tr').filter({ hasText: libelle }).first().click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await expect(bloc(page).getByText('Chargement des prix réels…')).toHaveCount(0);
}
const toast = (page, texte) => page.locator('.toast').filter({ hasText: texte });

// ---------------------------------------------------------------- R10 : bloc vide, lié sans facture, où il ne paraît pas

test('R10 article sans lien : bloc « Prix d’achat réels » replié, cas vide et « Lier un article interne » ; aucun bloc dans « Ajouter un article » ni pour un texte', async ({ page }, info) => {
  const TEXTE = { ...CIMENT, id: 'a3', libelle: 'Conditions générales', type: 'texte', unite: null, prixAchat: null, code: 'TXT-1' };
  const { appels } = await simulerServeur(page, { articles: [CIMENT, TEXTE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await expect(bloc(page)).toBeVisible();
  await expect(bloc(page)).not.toHaveAttribute('open', '');
  await bloc(page).locator('summary').first().click();
  await expect(bloc(page).locator('[data-etat="sans-lien"]')).toHaveText('Aucun article interne lié. Lie cet article à un article interne des Achats pour voir son prix d’achat réel.');
  await expect(bloc(page).locator('[data-action="lier-reference"]')).toHaveText('Lier un article interne');
  await expect(bloc(page)).toContainText('Les liens s’enregistrent tout de suite. Les autres champs, avec Enregistrer.');
  await expect(fiche(page).locator('[data-role="badge-hausse"]')).toHaveCount(0);
  if (estTelephone(page)) expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R10-bloc-vide');
  expect(appels.filter((x) => x.action === 'lire_prix_reel')).toEqual([{ action: 'lire_prix_reel', id: 'a1' }]);
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toHaveCount(0);
  await ouvrirFiche(page, 'Conditions générales');
  await expect(bloc(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await creer(page, 'Article');
  await expect(fiche(page).getByRole('heading', { name: 'Ajouter un article' })).toBeVisible();
  await expect(bloc(page)).toHaveCount(0);
  expect(appels.filter((x) => x.action === 'lire_prix_reel').map((x) => x.id)).toEqual(['a1']);
  verifierActions(appels);
});

test('R10 article lié sans facture : « Pas encore de facture qui compte… » et « — » ; article interne désactivé dans les Achats : mention discrète', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }, { referenceId: 'r-vieux', quantite: 25 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await expect(bloc(page)).toHaveAttribute('open', '');
  await expect(bloc(page).locator('[data-etat="sans-facture"]')).toHaveText('Pas encore de facture qui compte pour cet article.');
  await expect(bloc(page).locator('[data-valeur="dernier-prix"]')).toHaveText('—');
  await expect(ligneLien(page, 'r-vieux')).toContainText('(désactivé dans les Achats)');
  await expect(ligneLien(page, 'r-ciment')).not.toContainText('désactivé');
  await capturer(page, info, 'R10-lie-sans-facture');
  verifierActions(appels);
});

// ---------------------------------------------------------------- R11 : lier depuis la fiche

test('R11 « Lier un article interne » : recherche (déjà liés grisés, aucun résultat), clic → lier_reference exact, le bloc se redessine ; Entrée ne ferme pas la fiche', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-sable', quantite: 35 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await bloc(page).locator('[data-action="lier-reference"]').click();
  const recherche = bloc(page).locator('[data-champ="recherche-reference"]');
  await expect(recherche).toBeFocused();
  await expect(bloc(page).locator('[data-action="choisir-reference"]')).toHaveCount(2);
  await expect(bloc(page).locator('[data-reference="r-sable"][data-action="choisir-reference"]')).toBeDisabled();
  await recherche.fill('zzz');
  await expect(bloc(page).locator('[data-etat="aucune-reference"]')).toHaveText('Aucun article interne de ce nom. Un article de fournisseur doit d’abord être rapproché dans Achats > Articles.');
  await capturer(page, info, 'R11-aucun-resultat');
  await recherche.fill('cim');
  await recherche.press('Enter');
  await expect(fiche(page)).toBeVisible();
  const choix = bloc(page).locator('[data-reference="r-ciment"][data-action="choisir-reference"]');
  await expect(choix).toHaveText('Ciment 25 kg · sac');
  expect(appels.filter((x) => x.action === 'lister_references').at(-1)).toEqual({ action: 'lister_references', recherche: 'cim' });
  await capturer(page, info, 'R11-recherche-ouverte');
  const attendu = etat.articles[0].modifieLe;
  await choix.click();
  await expect(ligneLien(page, 'r-ciment')).toBeVisible();
  expect(appels.find((x) => x.action === 'lier_reference')).toEqual({ action: 'lier_reference', articleId: 'a1', referenceId: 'r-ciment', quantite: '1', attendu });
  await expect(ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]')).toHaveValue('1');
  await expect(bloc(page).locator('[data-zone="recherche-reference"]')).toBeHidden();
  expect(appels.filter((x) => x.action === 'modifier_article')).toEqual([]);
  if (estTelephone(page)) expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R11-apres-lier');
  verifierActions(appels);
});

// ---------------------------------------------------------------- R12, R13 : résumé, détail, badge

test('R12 R13 résumé tel que rendu (115,00 €, +15 %, date, fournisseur), détail déplié, badge « Hausse +15 % » dans la fiche et dans la liste', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 1 }] }, prix: { a1: { resume: RESUME_HAUSSE, lignes: LIGNES_HAUSSE } } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const cellule = page.locator('.tableau-catalogue-base tbody tr').filter({ hasText: 'Ciment gris' }).locator('[data-colonne="prixAchat"]');
  const badgeListe = cellule.locator('[data-role="badge-hausse"]');
  await expect(badgeListe).toHaveText('Hausse +15 %');
  await expect(badgeListe).toHaveAttribute('aria-label', /^Hausse \+15 %\. \+15 % en 6 mois : 100,00\s€ le 12\/06\/2026, 115,00\s€ le 12\/11\/2026\.$/);
  await expect(page.locator('.tableau-catalogue-base tbody tr').filter({ hasText: 'Prise double' }).locator('[data-role="badge-hausse"]')).toHaveCount(0);
  await capturer(page, info, 'R13-badge-liste');
  await ouvrirFiche(page, 'Ciment gris');
  await expect(bloc(page).locator('[data-valeur="dernier-prix"]')).toHaveText(/^115,00\s€ \/ kg le 12\/11\/2026 · Fournisseur Essai$/);
  await expect(bloc(page).locator('[data-valeur="ecart-fiche"]')).toHaveText('Écart avec la fiche : +15 %');
  await expect(bloc(page).locator('[data-valeur="variation"]')).toHaveText('+15 % en 6 mois');
  await expect(bloc(page).locator('[data-zone="resume-prix"] [data-role="badge-hausse"]')).toHaveText('Hausse +15 %');
  await expect(fiche(page).locator('[data-bloc="prixAchat"] [data-role="badge-hausse"]')).toHaveAttribute('title', /^\+15 % en 6 mois : 100,00\s€ le 12\/06\/2026, 115,00\s€ le 12\/11\/2026\.$/);
  await capturer(page, info, 'R12-resume');
  await bloc(page).locator('[data-action="voir-factures"]').click();
  await expect(bloc(page).locator('[data-action="voir-factures"]')).toHaveText('Voir les 2 dernières factures');
  await expect(bloc(page).locator('.devisbase-ligne-prix')).toHaveCount(2);
  await expect(bloc(page).locator('.devisbase-ligne-prix').first()).toContainText('Fournisseur Essai · Agence Nord');
  await bloc(page).locator('[data-action="voir-factures"]').scrollIntoViewIfNeeded();
  if (estTelephone(page)) expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'R12-detail');
  // L'alerte ne bloque rien : Enregistrer suit les champs, comme sans badge.
  await fiche(page).locator('[data-champ="marge"]').fill('25');
  await expect(fiche(page).locator('[data-action="enregistrer-article"]')).toBeEnabled();
  verifierActions(appels);
});

test('R12 R13 l\'écran ne recalcule rien : écart rendu à 3 % affiché « +3 % » ; alerte fausse avec une hausse de 50 % → aucun badge ; prixReel null → aucun badge', async ({ page }) => {
  const incoherent = { ...RESUME_HAUSSE, ecartFichePct: 3, variation6MoisPct: 50, alerte: false };
  await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 1 }] }, prix: { a1: { resume: incoherent, lignes: LIGNES_HAUSSE } } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await expect(page.locator('.tableau-catalogue-base [data-role="badge-hausse"]')).toHaveCount(0);
  await ouvrirFiche(page, 'Ciment gris');
  await expect(bloc(page).locator('[data-valeur="ecart-fiche"]')).toHaveText('Écart avec la fiche : +3 %');
  await expect(bloc(page).locator('[data-valeur="variation"]')).toHaveText('+50 % en 6 mois');
  await expect(fiche(page).locator('[data-role="badge-hausse"]')).toHaveCount(0);
});

// ---------------------------------------------------------------- R4 : quantité, délier, annuler

test('R4 quantité : Entrée puis perte du focus = un seul modifier_lien ; « 25 » → « 25,000 » = aucun appel ; la fiche reste ouverte', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 1 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const q = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await expect(ligneLien(page, 'r-ciment')).toContainText('Combien de kg dans 1 sac (exemple : 25 kg dans 1 sac).');
  await q.fill('25');
  await q.press('Enter');
  await expect(fiche(page)).toBeVisible();
  await q.blur();
  await expect(ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]')).toHaveValue('25');
  expect(appels.filter((x) => x.action === 'modifier_lien')).toHaveLength(1);
  expect(appels.filter((x) => x.action === 'modifier_lien')[0]).toMatchObject({ articleId: 'a1', referenceId: 'r-ciment', quantite: '25' });
  const q2 = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await q2.fill('25,000');
  await q2.press('Enter');
  await q2.blur();
  await page.waitForTimeout(300);
  expect(appels.filter((x) => x.action === 'modifier_lien')).toHaveLength(1);
  expect(appels.filter((x) => x.action === 'modifier_article')).toEqual([]);
  await capturer(page, info, 'R4-ligne-lien');
  verifierActions(appels);
});

test('R4 délier : confirmation (Annuler de la confirmation = aucun appel), « Délier », toast « Lien retiré · Annuler » ; Annuler relie avec la même quantité et l\'attendu courant', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const croix = ligneLien(page, 'r-ciment').locator('[data-action="delier-reference"]');
  await expect(croix).toHaveAttribute('aria-label', 'Délier : Ciment 25 kg');
  await croix.click();
  const confirmation = page.getByRole('dialog').filter({ hasText: 'Délier cet article interne ?' });
  await expect(confirmation).toContainText('« Ciment 25 kg » ne donnera plus de prix d’achat réel à cet article. L’article interne reste dans les Achats.');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  expect(appels.filter((x) => x.action === 'delier_reference')).toEqual([]);
  await expect(fiche(page)).toBeVisible();
  await croix.click();
  await page.getByRole('dialog').filter({ hasText: 'Délier cet article interne ?' }).getByRole('button', { name: 'Délier' }).click();
  await expect(toast(page, 'Lien retiré')).toBeVisible();
  await expect(ligneLien(page, 'r-ciment')).toHaveCount(0);
  await expect(fiche(page)).toBeVisible();
  await capturer(page, info, 'R4-toast-annulation');
  const attenduCourant = etat.articles[0].modifieLe;
  await toast(page, 'Lien retiré').getByRole('button', { name: 'Annuler' }).click();
  await expect(ligneLien(page, 'r-ciment')).toBeVisible();
  expect(appels.filter((x) => x.action === 'lier_reference')).toEqual([{ action: 'lier_reference', articleId: 'a1', referenceId: 'r-ciment', quantite: '25', attendu: attenduCourant }]);
  verifierActions(appels);
});

// ---------------------------------------------------------------- R9 : attendu frais, conflit

test('R9 gestes rapides : lier puis changer la quantité partent chacun avec l\'attendu rendu par le précédent ; Enregistrer ensuite aussi ; conflit → « Recharger la fiche »', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { retard: (c) => (c.action === 'lier_reference' ? 400 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await bloc(page).locator('summary').first().click();
  await bloc(page).locator('[data-action="lier-reference"]').click();
  await bloc(page).locator('[data-reference="r-ciment"][data-action="choisir-reference"]').click();
  await fiche(page).locator('[data-champ="marge"]').fill('30');
  await fiche(page).locator('[data-action="enregistrer-article"]').click();
  await expect(fiche(page)).toHaveCount(0);
  const lier = appels.find((x) => x.action === 'lier_reference');
  const modif = appels.find((x) => x.action === 'modifier_article');
  expect(lier.attendu).toBe('2026-11-01T09:00:00.000Z');
  expect(modif.attendu).not.toBe(lier.attendu); // l'attendu rendu par lier_reference
  expect(modif.patch).toEqual({ marge: '30' });
  // Conflit : un autre poste a modifié l'article.
  await ouvrirFiche(page, 'Ciment gris');
  etat.articles[0].modifieLe = '2026-11-28T11:00:00.000Z';
  const q = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await q.fill('25');
  await q.press('Enter');
  await expect(fiche(page).locator('[data-erreur="general"]')).toHaveText(MESSAGE_CONFLIT);
  await expect(fiche(page).locator('[data-action="recharger-fiche"]')).toBeVisible();
  await capturer(page, info, 'R9-conflit');
  await fiche(page).locator('[data-action="recharger-fiche"]').click();
  await expect(ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]')).toHaveValue('1');
  expect(appels.filter((x) => x.action === 'lire_prix_reel').length).toBeGreaterThanOrEqual(3);
  verifierActions(appels);
});

// ---------------------------------------------------------------- R14 : refus et pannes

test('R14 refus sous le bon champ (quantité 0) et dans le bloc (doublon) ; panne pendant un geste → message, la liste d\'avant reste ; prix réels illisibles à l\'ouverture → le reste de la fiche marche', ATTENDUES, async ({ page }, info) => {
  let panne = false;
  let lectureEnPanne = false;
  const { appels } = await simulerServeur(page, {
    liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }] },
    forcer: (c) => {
      if (panne && c.action === 'modifier_lien') return erreurServeur(503, 'UNAVAILABLE', 'x');
      if (lectureEnPanne && c.action === 'lire_prix_reel') return erreurServeur(503, 'UNAVAILABLE', 'x');
      if (c.action === 'lier_reference') return ok({ ok: false, erreurs: { referenceId: MESSAGE_LIEN_DOUBLON } });
      return null;
    },
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const q = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await q.fill('0');
  await q.press('Enter');
  await expect(ligneLien(page, 'r-ciment').locator('[data-erreur="quantite"]')).toHaveText(MESSAGE_QUANTITE_POSITIVE);
  await expect(q).toHaveClass(/invalide/);
  await expect(q).toHaveValue('0');
  await capturer(page, info, 'R14-refus-quantite');
  await bloc(page).locator('[data-action="lier-reference"]').click();
  await bloc(page).locator('[data-reference="r-sable"][data-action="choisir-reference"]').click();
  await expect(bloc(page).locator('[data-erreur="prix-reels"]')).toHaveText(MESSAGE_LIEN_DOUBLON);
  panne = true;
  await q.fill('30');
  await q.press('Enter');
  await expect(bloc(page).locator('[data-erreur="prix-reels"]')).toHaveText(MESSAGE_SOUCI);
  await expect(ligneLien(page, 'r-ciment')).toBeVisible();
  await expect(fiche(page)).toBeVisible();
  await capturer(page, info, 'R14-souci');
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toHaveCount(0);
  lectureEnPanne = true;
  await page.locator('.tableau-catalogue-base tbody tr').filter({ hasText: 'Ciment gris' }).click();
  await expect(bloc(page).locator('[data-erreur="prix-reels"]')).toHaveText('Les prix réels ne se chargent pas.');
  await fiche(page).locator('[data-champ="marge"]').fill('25');
  await expect(fiche(page).locator('[data-action="enregistrer-article"]')).toBeEnabled();
  verifierActions(appels);
});

// ---------------------------------------------------------------- R8 : un article lié ne devient pas texte

test('R8 un article lié ne passe pas dans « Textes » : le refus du service sous Famille, la fiche reste ouverte, les liens restent', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const textes = etat.familles.find((f) => f.type === 'texte');
  const entree = fiche(page).locator('#fiche-familleId');
  await entree.click();
  await entree.fill(textes.nom);
  await fiche(page).getByRole('option', { name: textes.nom, exact: true }).click();
  await fiche(page).locator('[data-action="enregistrer-article"]').click();
  await expect(fiche(page).locator('[data-erreur="familleId"]')).toHaveText(MESSAGE_ARTICLE_LIE);
  await expect(fiche(page)).toBeVisible();
  expect(etat.liens.a1).toHaveLength(1);
  await capturer(page, info, 'R8-refus-texte');
  verifierActions(appels);
});

// ---------------------------------------------------------------- R15 : export des liens

test('R15 « Télécharger les liens » : catalogue-liens-AAAA-MM-JJ.csv, une ligne par lien, aucun identifiant', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }] }, prix: { a1: { resume: RESUME_HAUSSE, lignes: [] } } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Devis 0.2.0');
  const section = page.locator('#reglages-export-devisbase');
  await expect(section.locator('[data-action="exporter-liens"]')).toHaveText('Télécharger les liens');
  await section.scrollIntoViewIfNeeded();
  await capturer(page, info, 'R15-sauvegarde');
  const [dl] = await Promise.all([page.waitForEvent('download'), section.locator('[data-action="exporter-liens"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/^catalogue-liens-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = readFileSync(await dl.path(), 'utf8').replace(/^\ufeff/, '');
  expect(contenu.split('\r\n')[1]).toBe('Ciment gris;CIM-1;Ciment 25 kg;sac;25;115,00;12/11/2026');
  expect(contenu).not.toMatch(/a1|r-ciment/);
  expect(appels.filter((x) => x.action === 'lister_liens')).toEqual([{ action: 'lister_liens', limite: 500, decalage: 0 }]);
  verifierActions(appels);
});

// ---------------------------------------------------------------- corrections après relecture Fable (PR 793)

test('R11 double clic sur un résultat (réponse lente) : un seul lier_reference, aucun message d\'erreur', async ({ page }) => {
  const { appels } = await simulerServeur(page, { retard: (c) => (c.action === 'lier_reference' ? 400 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await bloc(page).locator('summary').first().click();
  await bloc(page).locator('[data-action="lier-reference"]').click();
  await bloc(page).locator('[data-reference="r-ciment"][data-action="choisir-reference"]').dblclick();
  await expect(ligneLien(page, 'r-ciment')).toBeVisible();
  await page.waitForTimeout(600);
  expect(appels.filter((x) => x.action === 'lier_reference')).toHaveLength(1);
  await expect(bloc(page).locator('[data-erreur="prix-reels"]')).toHaveText('');
  verifierActions(appels);
});

test('R4 délier un article interne désactivé dans les Achats : la confirmation dit qu\'on ne pourra pas le relier, le toast n\'a pas « Annuler »', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-vieux', quantite: 25 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await ligneLien(page, 'r-vieux').locator('[data-action="delier-reference"]').click();
  const confirmation = page.getByRole('dialog').filter({ hasText: 'Délier cet article interne ?' });
  await expect(confirmation).toContainText('Tu ne pourras pas le relier : cet article interne est désactivé dans les Achats.');
  await capturer(page, info, 'R4-delier-sans-retour');
  await confirmation.getByRole('button', { name: 'Délier' }).click();
  await expect(toast(page, 'Lien retiré')).toBeVisible();
  await expect(toast(page, 'Lien retiré').getByRole('button', { name: 'Annuler' })).toHaveCount(0);
  expect(appels.filter((x) => x.action === 'delier_reference')).toHaveLength(1);
  verifierActions(appels);
});

test('R9 lier (réponse lente) puis changer la quantité d\'un autre lien sans attendre : le second part avec l\'attendu rendu par le premier, aucun conflit', async ({ page }) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-sable', quantite: 35 }] }, retard: (c) => (c.action === 'lier_reference' ? 400 : 0) });
  const reponses = [];
  page.on('response', async (r) => { if (r.url().includes('devisBase') && r.request().method() === 'POST') reponses.push(await r.json().catch(() => null)); });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  await bloc(page).locator('[data-action="lier-reference"]').click();
  await bloc(page).locator('[data-reference="r-ciment"][data-action="choisir-reference"]').click();
  const q = ligneLien(page, 'r-sable').locator('[data-champ="quantite"]');
  await q.fill('30');
  await q.press('Enter');
  await expect(ligneLien(page, 'r-ciment')).toBeVisible();
  await expect(ligneLien(page, 'r-sable').locator('[data-champ="quantite"]')).toHaveValue('30');
  const lier = appels.find((x) => x.action === 'lier_reference');
  const modif = appels.find((x) => x.action === 'modifier_lien');
  expect(modif.attendu).not.toBe(lier.attendu);
  expect(reponses.some((r) => r?.result?.code === 'conflit')).toBe(false);
  verifierActions(appels);
});

test('R9 la fiche ne se ferme pas pendant un geste de lien : Échap pendant un modifier_lien lent reste sans effet, le refus s\'affiche sous Quantité, puis Échap ferme', async ({ page }) => {
  const { appels } = await simulerServeur(page, { liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }] }, retard: (c) => (c.action === 'modifier_lien' ? 400 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const q = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await q.fill('0');
  await q.press('Enter');
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toBeVisible();
  await expect(ligneLien(page, 'r-ciment').locator('[data-erreur="quantite"]')).toHaveText(MESSAGE_QUANTITE_POSITIVE);
  await expect(fiche(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toHaveCount(0);
  verifierActions(appels);
});

test('R9 une quantité en cours de frappe survit à la réponse du geste d\'un autre lien : rien de partiel n\'est envoyé, puis la saisie finie part une fois', async ({ page }) => {
  const { appels } = await simulerServeur(page, {
    liens: { a1: [{ referenceId: 'r-ciment', quantite: 25 }, { referenceId: 'r-sable', quantite: 35 }] },
    retard: (c) => (c.action === 'modifier_lien' && c.referenceId === 'r-ciment' ? 800 : 0),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirFiche(page, 'Ciment gris');
  const premier = ligneLien(page, 'r-ciment').locator('[data-champ="quantite"]');
  await premier.fill('30');
  await premier.press('Enter');
  const second = ligneLien(page, 'r-sable').locator('[data-champ="quantite"]');
  await second.fill('4'); // « 40 » en cours de frappe
  await expect(premier).toHaveValue('30');
  await page.waitForResponse((r) => r.url().includes('devisBase') && r.request().postDataJSON()?.data?.referenceId === 'r-ciment');
  await page.waitForTimeout(300);
  expect(appels.filter((x) => x.referenceId === 'r-sable')).toEqual([]);
  await expect(second).toHaveValue('4');
  await expect(second).toBeFocused();
  await second.press('End');
  await page.keyboard.type('0');
  await second.press('Enter');
  await expect.poll(() => appels.filter((x) => x.referenceId === 'r-sable').map((x) => x.quantite)).toEqual(['40']);
  await expect(second).toHaveValue('40');
  verifierActions(appels);
});
