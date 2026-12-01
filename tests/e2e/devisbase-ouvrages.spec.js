// Devis 0.2.0, PR 3c-2 (28/11/2026) : les ouvrages. Bloc « Composants de l'ouvrage » de la fiche article (recherche, liste, quantité, retrait, résumé, alertes),
// création d'un ouvrage puis réouverture de la fiche, conflits, pannes, Catalogue (prix d'achat calculé, badge « Prix incomplet »), téléphone.
// Même simulation que devisbase-ecriture.spec.js : fausse fonction `devisBase` par page.route (protocole « callable »), module allumé par le champ `modules`,
// badge par `window.__accesBase`. La fausse fonction garde un état (articles, composants, `modifieLe` qui avance à chaque écriture) et NE CALCULE PAS les prix :
// chaque scénario donne les nombres que le vrai service rendrait (table `PRIX`, par composition). O5 en donne exprès un faux (999,00 €) : l'écran ne calcule rien.
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/devisbase/ (jamais commitées), nommées avec le projet.
// Données fictives : « Prise double » (100 € d'achat, marge 20 → 120,00 €), « Prise simple » (50 € → 60,00 €), ouvrage « Pose de prises ».
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { test, expect, connecter, estTelephone, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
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
/** « 120,00 € » du navigateur (espace insécable fine avant €). */
const eur = (texte) => new RegExp(`^${texte.replace(',', ',')}\\s€$`);

// Textes du service (functions/src/base/devis-base.js et functions/partage/devis-ouvrages.js).
const MESSAGE_CONFLIT = 'Cet article a été modifié entre-temps : recharge-le.';
const MESSAGE_INTROUVABLE = 'Article introuvable.';
const MESSAGE_ETEINT = 'Devis 0.2.0 n\'est pas allumé dans cet espace.';
const MESSAGE_PAS_INSTALLE = 'Le catalogue n\'est pas encore installé dans la base.';
const ALERTE_VIDE = 'Un ouvrage a besoin d’au moins un composant : ajoute un article.';
const ALERTE_DESACTIVE = 'Composant « Prise étanche » : article désactivé. Il est compté pour 0 € : retire-le ou remplace-le.';
const REFUS_LUI_MEME = '« Pose de prises » ne peut pas se contenir lui-même.';
const REFUS_QUANTITE = 'Composant « Prise double » : la quantité doit être un nombre plus grand que 0 (exemple : 2,5).';
const REFUS_TYPE = 'Un ouvrage reste dans une famille de type Ouvrage. Pour en faire un article simple, crée un nouvel article.';
const UNITES = ['u', 'm', 'ml', 'm2', 'm3', 'kg', 't', 'l', 'lot', 'forfait', 'h', 'jour', 'ens', 'paire', 'semaine', 'mois'];
/** Les seules actions que l'écran a le droit d'envoyer (O14). */
const ACTIONS_APPELEES = ['lister_articles', 'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'poser_familles_depart',
  'lire_article', 'lister_unites', 'creer_article', 'modifier_article', 'activer_article', 'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant',
  'lire_prix_reel']; // fusion avec la PR 5-2 : « Modifier l'article » d'un article simple lit aussi le prix réel (jamais pour un ouvrage : O14)
const verifierActions = (appels) => { for (const a of appels) expect(ACTIONS_APPELEES).toContain(a.action); };

// Prix que le vrai service rendrait, par composition (« id:quantité » séparés par des virgules, dans l'ordre). Rien n'est calculé ici.
const PRIX = {
  '': { prixAchat: null, prixVente: null, margeBrute: null, tauxMarge: null, alertes: [ALERTE_VIDE], totaux: {} },
  'a1:1': { prixAchat: 100, prixVente: 120, margeBrute: 20, tauxMarge: 20, alertes: [], totaux: { a1: 120 } },
  'a1:2.5': { prixAchat: 250, prixVente: 300, margeBrute: 50, tauxMarge: 20, alertes: [], totaux: { a1: 300 } },
  'a1:1,a2:1': { prixAchat: 150, prixVente: 180, margeBrute: 30, tauxMarge: 20, alertes: [], totaux: { a1: 120, a2: 60 } },
  'a1:2.5,a2:1': { prixAchat: 300, prixVente: 360, margeBrute: 60, tauxMarge: 20, alertes: [], totaux: { a1: 300, a2: 60 } },
  'a2:1': { prixAchat: 50, prixVente: 60, margeBrute: 10, tauxMarge: 20, alertes: [], totaux: { a2: 60 } },
  'a1:1,a3:1': { prixAchat: 100, prixVente: 120, margeBrute: 20, tauxMarge: 20, alertes: [ALERTE_DESACTIVE], totaux: { a1: 120, a3: 0 } },
};

/**
 * Faux service avec état. `composants` = { articleComposeId: [{ composantId, quantite }] } ; `prix` = table des prix (PRIX par défaut) ;
 * `forcer(corps, etat)` : réponse imposée ; `retard(corps)` : ms d'attente. Rend { appels, etat }.
 */
async function simulerServeur(page, { articles = [], composants = {}, prix = PRIX, forcer = null, retard = null } = {}) {
  const appels = [];
  let horloge = 0;
  const date = () => new Date(Date.UTC(2026, 10, 28, 10, 0, 0, ++horloge)).toISOString();
  const premiers = FAMILLES_PAR_DEFAUT.filter((f) => !f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: null, type: VERS_BASE[typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)], cleDepart: f.id, actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const sous = FAMILLES_PAR_DEFAUT.filter((f) => f.parentId).map((f) => ({ id: `u-${f.id}`, nom: f.nom, parentId: `u-${f.parentId}`, type: null, cleDepart: f.id, actif: true, modifieLe: '2026-11-28T09:00:00.000Z' }));
  const etat = { familles: [...premiers, ...sous], articles: articles.map((a) => ({ ...a })), composants: Object.fromEntries(Object.entries(composants).map(([k, v]) => [k, v.map((c) => ({ ...c }))])) };
  const typeDe = (fid) => { const f = etat.familles.find((x) => x.id === fid); if (!f) return null; const haut = f.parentId ? etat.familles.find((x) => x.id === f.parentId) : f; return haut?.type ?? null; };
  const refus = (erreurs, code) => ok({ ok: false, ...(code ? { code } : {}), erreurs });
  const lignes = (id) => etat.composants[id] ?? [];
  const entree = (id) => prix[lignes(id).map((c) => `${c.composantId}:${c.quantite}`).join(',')] ?? { prixAchat: null, prixVente: null, margeBrute: null, tauxMarge: null, alertes: [], totaux: {} };
  const resume = (id) => { const { totaux, ...r } = entree(id); return { ...r, nombreComposants: lignes(id).length }; };
  const rendu = (a) => {
    if (a.type === 'compose') { const r = resume(a.id); return { ...a, prixAchat: null, prixVente: r.prixVente, margeAppliquee: null, composition: r }; }
    if (a.type === 'texte' || a.prixAchat === null) return { ...a, prixVente: null, margeAppliquee: null };
    return { ...a }; // prixVente donné par le scénario
  };
  const reponseCompose = (a) => {
    const e = entree(a.id);
    return ok({
      ok: true, article: rendu(a), calcul: resume(a.id),
      composants: lignes(a.id).map((c, i) => {
        const art = etat.articles.find((x) => x.id === c.composantId);
        return { composantId: c.composantId, libelle: art?.libelle ?? '', unite: art?.unite ?? '', type: art?.type ?? null, actif: art ? art.actif : false, quantite: c.quantite, ordre: i + 1,
          totalVente: e.totaux[c.composantId] ?? null, manquant: !art || !art.actif };
      }),
    });
  };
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
    if (c.action === 'creer_article') {
      const s = c.article ?? {};
      const type = typeDe(s.familleId) ?? null;
      const a = { id: `n${horloge}`, libelle: s.libelle.trim(), unite: s.unite, prixAchat: type === 'compose' ? null : (s.prixAchat || null), code: s.code, tauxTva: s.tauxTva || null, type, prixVenteForce: null,
        marge: s.marge || null, reference: s.reference, marque: s.marque, familleId: s.familleId || null, urlSource: s.urlSource || null, actif: true, creeLe: date(), modifieLe: date() };
      etat.articles.push(a);
      return route.fulfill(ok({ ok: true, article: rendu(a) }));
    }
    const a = etat.articles.find((x) => x.id === (c.articleComposeId ?? c.id));
    if (!a) return route.fulfill(refus({ general: MESSAGE_INTROUVABLE }, 'introuvable'));
    if (c.action === 'lire_article') return route.fulfill(ok({ ok: true, article: rendu(a) }));
    if (c.action === 'lire_ouvrage') return route.fulfill(reponseCompose(a));
    if (c.action === 'lire_prix_reel') return route.fulfill(ok({ ok: true, article: { ...rendu(a), prixReel: null }, liens: [], resume: null, lignes: [] })); // PR 5-2 : aucun lien
    if (c.attendu !== a.modifieLe) return route.fulfill(refus({ general: MESSAGE_CONFLIT }, 'conflit'));
    const q = (v) => Number(String(v).replace(',', '.'));
    if (c.action === 'ajouter_composant') { etat.composants[a.id] = [...lignes(a.id), { composantId: c.composantId, quantite: q(c.quantite) }]; a.modifieLe = date(); return route.fulfill(reponseCompose(a)); }
    if (c.action === 'modifier_composant') { lignes(a.id).find((x) => x.composantId === c.composantId).quantite = q(c.quantite); a.modifieLe = date(); return route.fulfill(reponseCompose(a)); }
    if (c.action === 'retirer_composant') { etat.composants[a.id] = lignes(a.id).filter((x) => x.composantId !== c.composantId); a.modifieLe = date(); return route.fulfill(reponseCompose(a)); }
    if (c.action === 'modifier_article') { Object.assign(a, c.patch, { modifieLe: date() }); return route.fulfill(ok({ ok: true, article: rendu(a) })); }
    return route.fulfill(erreurServeur(400, 'INVALID_ARGUMENT', 'Demande invalide.'));
  });
  return { appels, etat };
}

const base = { code: '', tauxTva: '20.00', prixVenteForce: null, reference: '', marque: '', urlSource: null, actif: true, creeLe: '2026-11-01T09:00:00.000Z', modifieLe: '2026-11-01T09:00:00.000Z' };
const PRISE = { ...base, id: 'a1', libelle: 'Prise double', unite: 'u', prixAchat: '100.00', marge: '20.00', prixVente: 120, margeAppliquee: 20, type: 'type01', familleId: 'u-famille-1-8' };
const SIMPLE = { ...base, id: 'a2', libelle: 'Prise simple', unite: 'u', prixAchat: '50.00', marge: '20.00', prixVente: 60, margeAppliquee: 20, type: 'type01', familleId: 'u-famille-1-8' };
const ETANCHE = { ...base, id: 'a3', libelle: 'Prise étanche', unite: 'u', prixAchat: '80.00', marge: '20.00', prixVente: 96, margeAppliquee: 20, type: 'type01', familleId: 'u-famille-1-8', actif: false };
const MENTION = { ...base, id: 't1', libelle: 'Prise : mention', unite: null, prixAchat: null, marge: null, type: 'texte', familleId: 'u-famille-6' };
const AUTRE_OUVRAGE = { ...base, id: 'o2', libelle: 'Prise en ouvrage', unite: 'u', prixAchat: null, marge: null, type: 'compose', familleId: 'u-famille-3' };
const OUVRAGE = { ...base, id: 'o1', libelle: 'Pose de prises', unite: 'u', prixAchat: null, marge: null, type: 'compose', familleId: 'u-famille-3', modifieLe: '2026-11-02T09:00:00.000Z' };
const CATALOGUE = [PRISE, SIMPLE, ETANCHE, MENTION, AUTRE_OUVRAGE, OUVRAGE];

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
const bloc = (page) => fiche(page).locator('[data-zone="composition"]');
const recherche = (page) => bloc(page).getByRole('searchbox', { name: 'Ajouter un composant' });
const quantite = (page, libelle) => bloc(page).getByRole('textbox', { name: `Quantité : ${libelle}` });
const resume = (page, cle) => bloc(page).locator(`[data-resume="${cle}"]`);
const enregistrer = (page) => fiche(page).locator('[data-action="enregistrer-article"]');
/** Ouvre la fiche d'un ouvrage par sa ligne du Catalogue. */
async function ouvrirOuvrage(page, id = 'o1') {
  await page.locator(`.tableau-catalogue-base tr[data-id="${id}"]`).click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await expect(bloc(page)).toBeVisible();
}
async function ajouterParRecherche(page, saisie, libelle) {
  await recherche(page).fill(saisie);
  await bloc(page).locator('[data-action="ajouter-composant"]').filter({ hasText: libelle }).click();
}

// ---------------------------------------------------------------- O1 : créer un ouvrage

test('O1 créer un ouvrage : Prix d\'achat et Marge cachés, aide sous Unité ; après Enregistrer, la fiche se rouvre en « Modifier l\'article » avec le bloc vide, toast, focus sur la recherche', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { articles: [PRISE] });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.page-devisbase [data-action="nouvel-article"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Ajouter un article' })).toBeVisible();
  await fiche(page).locator('[data-champ="libelle"]').fill('Pose de prises');
  const famille = fiche(page).locator('#fiche-familleId');
  await famille.click();
  await famille.fill('Ouvrages');
  await fiche(page).getByRole('option', { name: 'Ouvrages', exact: true }).click();
  await expect(fiche(page).locator('[data-bloc="prixAchat"]')).toBeHidden();
  await expect(fiche(page).locator('[data-bloc="marge"]')).toBeHidden();
  await expect(fiche(page).locator('[data-role="prix-vente"]')).toBeHidden();
  await expect(fiche(page).locator('[data-role="aide-composants"]')).toHaveText('Tu ajouteras ses composants juste après l’enregistrement.');
  await expect(enregistrer(page)).toBeEnabled();
  await capturer(page, info, 'O1-creation');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article ajouté' })).toBeVisible();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  await expect(bloc(page).locator('[data-vide="composants"]')).toHaveText('Aucun composant. Cherche un article ci-dessus : l’ouvrage se calcule avec ce que tu ajoutes.');
  for (const cle of ['prix-vente', 'debours', 'marge', 'taux']) await expect(resume(page, cle)).toHaveText('—');
  await expect(bloc(page).locator('[data-role="alerte"]')).toHaveCount(0); // cas vide : son texte seulement
  await expect(bloc(page).locator('[data-role="note-composants"]')).toHaveText('Les composants s’enregistrent tout de suite. Les autres champs, avec Enregistrer.');
  await expect(recherche(page)).toBeFocused();
  await expect(fiche(page).locator('[data-role="aide-composants"]')).toBeHidden();
  await capturer(page, info, 'O1-bloc-vide');
  const cree = appels.find((a) => a.action === 'creer_article');
  expect(cree.article).not.toHaveProperty('prixAchat');
  expect(cree.article).not.toHaveProperty('marge');
  expect(cree.article.familleId).toBe('u-famille-3');
  expect(appels.filter((a) => a.action === 'lire_ouvrage')).toHaveLength(1);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O2 : ajouter

test('O2 ajouter un composant : envoi exact, liste et résumé tels que rendus ; la recherche ne propose ni l\'ouvrage, ni un ouvrage, ni un texte, ni un désactivé, ni un composant déjà là ; Entrée ne ferme pas la fiche', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { articles: CATALOGUE });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  expect(appels.filter((a) => a.action === 'lire_article').at(-1)).toEqual({ action: 'lire_article', id: 'o1' });
  expect(appels.filter((a) => a.action === 'lire_ouvrage').at(-1)).toEqual({ action: 'lire_ouvrage', id: 'o1' });
  // Fusion avec la PR 5-2 : un ouvrage n'a pas de prix réel (bloc caché, aucune lecture).
  expect(appels.filter((a) => a.action === 'lire_prix_reel')).toHaveLength(0);
  await expect(page.locator('[data-zone="liens"]')).toBeHidden();
  await recherche(page).fill('Pr');
  const resultats = bloc(page).locator('[data-action="ajouter-composant"]');
  await expect(resultats).toHaveCount(2);
  await expect(resultats.nth(0)).toContainText('Prise double');
  await expect(resultats.nth(0)).toContainText(/u · 120,00\s€/);
  await expect(resultats.nth(1)).toContainText('Prise simple');
  await page.keyboard.press('Enter'); // dans la recherche : ni enregistrement ni fermeture
  await expect(fiche(page)).toBeVisible();
  await resultats.filter({ hasText: 'Prise double' }).click();
  await expect(quantite(page, 'Prise double')).toHaveValue('1');
  expect(appels.filter((a) => a.action === 'ajouter_composant')).toEqual([{ action: 'ajouter_composant', articleComposeId: 'o1', composantId: 'a1', quantite: '1', attendu: OUVRAGE.modifieLe }]);
  await expect(bloc(page).locator('li.composant[data-composant-id="a1"] [data-role="total"]')).toHaveText(eur('120,00'));
  await expect(resume(page, 'prix-vente')).toHaveText(eur('120,00'));
  await expect(resume(page, 'debours')).toHaveText(eur('100,00'));
  await expect(resume(page, 'marge')).toHaveText(eur('20,00'));
  await expect(resume(page, 'taux')).toHaveText(/^20\s%$/);
  await expect(recherche(page)).toHaveValue('');
  await capturer(page, info, 'O2-un-composant');
  await recherche(page).fill('Prise');
  await expect(resultats).toHaveCount(1);
  await expect(resultats).toContainText('Prise simple');
  await recherche(page).fill('zzz');
  await expect(bloc(page).locator('[data-vide="resultats"]')).toHaveText('Aucun article actif ne correspond (un ouvrage ne peut pas en contenir un autre).');
  expect(appels.filter((a) => a.action === 'modifier_article')).toHaveLength(0);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O3 : quantité

test('O3 quantité : « 2,5 » puis Entrée puis perte du focus = un seul modifier_composant avec le nouvel attendu ; « 2,500 » ne part pas ; la fiche reste ouverte', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] }, retard: (c) => (c.action === 'modifier_composant' ? 300 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  const attendu = etat.articles.find((a) => a.id === 'o1').modifieLe;
  await quantite(page, 'Prise double').fill('2,5');
  await quantite(page, 'Prise double').press('Enter');
  await quantite(page, 'Prise double').blur(); // pendant l'appel
  await expect(resume(page, 'prix-vente')).toHaveText(eur('300,00'));
  await expect(fiche(page)).toBeVisible();
  expect(appels.filter((a) => a.action === 'modifier_composant')).toEqual([{ action: 'modifier_composant', articleComposeId: 'o1', composantId: 'a1', quantite: '2,5', attendu }]);
  await quantite(page, 'Prise double').fill('2,500');
  await quantite(page, 'Prise double').press('Enter');
  await quantite(page, 'Prise double').blur();
  await page.waitForTimeout(400);
  expect(appels.filter((a) => a.action === 'modifier_composant')).toHaveLength(1);
  expect(appels.filter((a) => a.action === 'modifier_article')).toHaveLength(0);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O4 : retirer

test('O4 retirer : confirmation (Annuler = aucun appel), puis retirer_composant, ligne partie, toast « Composant retiré · Annuler » ; Annuler rajoute avec la même quantité et l\'attendu courant ; dernier retiré = cas vide', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 2.5 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  const croix = bloc(page).getByRole('button', { name: 'Retirer de l’ouvrage : Prise double' });
  await croix.click();
  let confirmation = page.getByRole('dialog', { name: 'Retirer ce composant ?' });
  await expect(confirmation).toContainText('Retirer ce composant ?');
  await expect(confirmation).toContainText('« Prise double » sort de l’ouvrage. Son article reste dans le catalogue.');
  await capturer(page, info, 'O4-confirmation');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  expect(appels.filter((a) => a.action === 'retirer_composant')).toHaveLength(0);
  await expect(quantite(page, 'Prise double')).toBeVisible();
  const attendu = etat.articles.find((a) => a.id === 'o1').modifieLe;
  await croix.click();
  confirmation = page.getByRole('dialog', { name: 'Retirer ce composant ?' });
  await confirmation.getByRole('button', { name: 'Retirer', exact: true }).click();
  const toastAnnuler = page.locator('.toast').filter({ hasText: 'Composant retiré' });
  await expect(toastAnnuler).toBeVisible();
  await expect(bloc(page).locator('[data-vide="composants"]')).toBeVisible();
  expect(appels.filter((a) => a.action === 'retirer_composant')).toEqual([{ action: 'retirer_composant', articleComposeId: 'o1', composantId: 'a1', attendu }]);
  await capturer(page, info, 'O4-toast');
  const attenduCourant = etat.articles.find((a) => a.id === 'o1').modifieLe;
  await toastAnnuler.locator('[data-action="toast-action"]').click();
  await expect(quantite(page, 'Prise double')).toHaveValue('2,5');
  expect(appels.filter((a) => a.action === 'ajouter_composant')).toEqual([{ action: 'ajouter_composant', articleComposeId: 'o1', composantId: 'a1', quantite: '2.5', attendu: attenduCourant }]);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O5 et O6 : prix rendus par le service, composant à problème

test('O5 l\'écran ne calcule rien : un faux 999,00 € du service s\'affiche tel quel dans le résumé et dans le Catalogue (prix d\'achat et de vente)', async ({ page }, info) => {
  const FAUX = { ...PRIX, 'a1:1': { prixAchat: 999, prixVente: 999, margeBrute: 0, tauxMarge: 0, alertes: [], totaux: { a1: 999 } } };
  const { appels } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] }, prix: FAUX });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const ligne = page.locator('.tableau-catalogue-base tr[data-id="o1"]');
  await expect(ligne.locator('[data-colonne="prixAchat"]')).toHaveText(eur('999,00'));
  await expect(ligne.locator('[data-colonne="prixAchat"]')).toHaveAttribute('title', 'Déboursé sec : la somme des coûts des composants');
  await expect(ligne.locator('[data-colonne="prixVente"]')).toHaveText(eur('999,00'));
  await expect(ligne.locator('[data-colonne="marge"]')).toHaveText('—');
  await expect(ligne.locator('[data-role="prix-incomplet"]')).toHaveCount(0);
  await capturer(page, info, 'O5-catalogue');
  await ouvrirOuvrage(page);
  await expect(resume(page, 'prix-vente')).toHaveText(eur('999,00'));
  await expect(resume(page, 'debours')).toHaveText(eur('999,00'));
  await expect(bloc(page).locator('li.composant[data-composant-id="a1"] [data-role="total"]')).toHaveText(eur('999,00'));
  await capturer(page, info, 'O5-resume');
  verifierActions(appels);
});

test('O6 composant désactivé : « (article désactivé) » en rouge, 0 €, l\'alerte de 0.1.0 sous le résumé ; badge « Prix incomplet » au Catalogue', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }, { composantId: 'a3', quantite: 1 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  const badge = page.locator('.tableau-catalogue-base tr[data-id="o1"] [data-role="prix-incomplet"]');
  await expect(badge).toHaveText('Prix incomplet');
  await expect(badge).toHaveAttribute('title', ALERTE_DESACTIVE);
  await expect(page.locator('.tableau-catalogue-base tr[data-id="o2"] [data-role="prix-incomplet"]')).toHaveAttribute('title', ALERTE_VIDE); // ouvrage vide
  await ouvrirOuvrage(page);
  const mention = bloc(page).locator('li.composant[data-composant-id="a3"] [data-role="mention"]');
  await expect(mention).toHaveText('(article désactivé)');
  await expect(mention).toHaveClass(/erreur/);
  await expect(bloc(page).locator('li.composant[data-composant-id="a3"] [data-role="total"]')).toHaveText(eur('0,00'));
  await expect(bloc(page).locator('[data-role="alerte"]')).toHaveText([ALERTE_DESACTIVE]);
  await expect(bloc(page).locator('li.composant[data-composant-id="a1"] [data-role="mention"]')).toHaveCount(0);
  await capturer(page, info, 'O6-alerte');
  verifierActions(appels);
});

// ---------------------------------------------------------------- O7 et O8 : refus

test('O7 refus du service à l\'ajout : message sous la recherche, la liste ne change pas', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE,
    forcer: (c) => (c.action === 'ajouter_composant' ? ok({ ok: false, erreurs: { composantId: REFUS_LUI_MEME } }) : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await ajouterParRecherche(page, 'Prise d', 'Prise double');
  await expect(bloc(page).locator('[data-erreur="composantId"]')).toHaveText(REFUS_LUI_MEME);
  await expect(bloc(page).locator('[data-vide="composants"]')).toBeVisible();
  await expect(fiche(page)).toBeVisible();
  await capturer(page, info, 'O7-refus');
  verifierActions(appels);
});

test('O8 quantité refusée : message sous le champ, la saisie reste, focus dessus', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] },
    forcer: (c) => (c.action === 'modifier_composant' ? ok({ ok: false, erreurs: { quantite: REFUS_QUANTITE } }) : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await quantite(page, 'Prise double').fill('0');
  await quantite(page, 'Prise double').press('Enter');
  const message = bloc(page).locator('li.composant[data-composant-id="a1"] [data-erreur="quantite"]');
  await expect(message).toHaveText(REFUS_QUANTITE);
  await expect(quantite(page, 'Prise double')).toHaveValue('0');
  await expect(quantite(page, 'Prise double')).toHaveClass(/invalide/);
  await expect(quantite(page, 'Prise double')).toBeFocused();
  await expect(fiche(page)).toBeVisible();
  await capturer(page, info, 'O8-refus');
  verifierActions(appels);
});

// ---------------------------------------------------------------- O10 : deux personnes en même temps, gestes rapides

test('O10 conflit : message et « Recharger la fiche », qui relit (lire_ouvrage) et remet tout', async ({ page }, info) => {
  const { appels, etat } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  // Quelqu'un d'autre ajoute « Prise simple » entre-temps.
  etat.composants.o1.push({ composantId: 'a2', quantite: 1 });
  etat.articles.find((a) => a.id === 'o1').modifieLe = '2026-11-28T11:00:00.000Z';
  await quantite(page, 'Prise double').fill('2,5');
  await quantite(page, 'Prise double').press('Enter');
  await expect(bloc(page).locator('[data-erreur="composition"]')).toHaveText(MESSAGE_CONFLIT);
  const recharger = fiche(page).locator('[data-action="recharger-fiche"]');
  await expect(recharger).toBeVisible();
  await capturer(page, info, 'O10-conflit');
  await recharger.click();
  await expect(quantite(page, 'Prise simple')).toBeVisible();
  // Relecture Fable : le message « modifié entre-temps » et le bouton « Recharger la fiche » disparaissent après le rechargement.
  await expect(bloc(page).locator('[data-erreur="composition"]')).toHaveText('');
  await expect(recharger).toBeHidden();
  await expect(quantite(page, 'Prise double')).toHaveValue('1');
  await expect(resume(page, 'prix-vente')).toHaveText(eur('180,00'));
  expect(appels.filter((a) => a.action === 'lire_ouvrage')).toHaveLength(2);
  // Le geste suivant part avec l'attendu relu.
  await quantite(page, 'Prise double').fill('2,5');
  await quantite(page, 'Prise double').press('Enter');
  await expect(resume(page, 'prix-vente')).toHaveText(eur('360,00'));
  expect(appels.filter((a) => a.action === 'modifier_composant').at(-1).attendu).toBe('2026-11-28T11:00:00.000Z');
  verifierActions(appels);
});

test('O10 deux gestes rapides partent chacun avec l\'attendu rendu par le précédent ; Enregistrer du libellé après un ajout part avec le nouvel attendu', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { articles: CATALOGUE, retard: (c) => (c.action === 'ajouter_composant' ? 400 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await ajouterParRecherche(page, 'Prise d', 'Prise double');
  await ajouterParRecherche(page, 'Prise s', 'Prise simple'); // avant la réponse du premier
  await expect(quantite(page, 'Prise simple')).toBeVisible();
  const ajouts = appels.filter((a) => a.action === 'ajouter_composant');
  expect(ajouts).toHaveLength(2);
  expect(ajouts[0].attendu).toBe(OUVRAGE.modifieLe);
  expect(ajouts[1].attendu).not.toBe(OUVRAGE.modifieLe);
  await expect(resume(page, 'prix-vente')).toHaveText(eur('180,00'));
  const apresAjouts = etat.articles.find((a) => a.id === 'o1').modifieLe;
  await fiche(page).locator('[data-champ="libelle"]').fill('Pose de prises doubles');
  await enregistrer(page).click();
  await expect(page.locator('.toast').filter({ hasText: 'Article enregistré' })).toBeVisible();
  expect(appels.filter((a) => a.action === 'modifier_article')).toEqual([{ action: 'modifier_article', id: 'o1', patch: { libelle: 'Pose de prises doubles' }, attendu: apresAjouts }]);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O11 : changer de type

test('O11 un ouvrage passé dans une famille Fournitures : le refus du serveur s\'affiche sous Famille, Prix d\'achat reste caché, la fiche reste ouverte', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE,
    forcer: (c) => (c.action === 'modifier_article' && c.patch?.familleId ? ok({ ok: false, erreurs: { familleId: REFUS_TYPE } }) : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  const famille = fiche(page).locator('#fiche-familleId');
  await famille.click();
  await famille.fill('Fournitures');
  await fiche(page).getByRole('option', { name: 'Fournitures', exact: true }).click();
  await expect(fiche(page).locator('[data-bloc="prixAchat"]')).toBeHidden();
  await enregistrer(page).click();
  await expect(fiche(page).locator('[data-erreur="familleId"]')).toHaveText(REFUS_TYPE);
  await expect(fiche(page)).toBeVisible();
  await expect(bloc(page)).toBeVisible();
  const envoi = appels.find((a) => a.action === 'modifier_article');
  expect(envoi.patch).toEqual({ familleId: 'u-famille-1' });
  await capturer(page, info, 'O11-refus-famille');
  verifierActions(appels);
});

// ---------------------------------------------------------------- O12 : pannes

test('O12 pannes pendant ajouter, modifier, retirer : le message de la table des erreurs dans le bloc, la liste reste celle d\'avant', ATTENDUES, async ({ page }, info) => {
  let mode = 'souci';
  const pannes = { souci: erreurServeur(503, 'UNAVAILABLE', 'x'), eteint: erreurServeur(403, 'PERMISSION_DENIED', MESSAGE_ETEINT), installe: erreurServeur(400, 'FAILED_PRECONDITION', MESSAGE_PAS_INSTALLE) };
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] },
    forcer: (c) => (['ajouter_composant', 'modifier_composant', 'retirer_composant'].includes(c.action) ? pannes[mode] : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  const message = bloc(page).locator('[data-erreur="composition"]');
  await ajouterParRecherche(page, 'Prise s', 'Prise simple');
  await expect(message).toHaveText('La base a un souci, réessaie dans un instant.');
  await expect(bloc(page).locator('li.composant')).toHaveCount(1);
  await capturer(page, info, 'O12-souci');
  mode = 'eteint';
  await quantite(page, 'Prise double').fill('3');
  await quantite(page, 'Prise double').press('Enter');
  await expect(message).toHaveText(MESSAGE_ETEINT);
  await expect(resume(page, 'prix-vente')).toHaveText(eur('120,00'));
  // La quantité remise à 1 (rien ne part) et le champ quitté : sur téléphone, le premier toucher ferme d'abord le clavier.
  await quantite(page, 'Prise double').fill('1');
  await quantite(page, 'Prise double').blur();
  mode = 'installe';
  await bloc(page).getByRole('button', { name: 'Retirer de l’ouvrage : Prise double' }).click();
  await page.getByRole('dialog', { name: 'Retirer ce composant ?' }).getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(message).toHaveText(MESSAGE_PAS_INSTALLE);
  await expect(page.locator('.toast').filter({ hasText: 'Le composant n’a pas pu être retiré.' })).toBeVisible();
  await expect(bloc(page).locator('li.composant')).toHaveCount(1);
  await expect(fiche(page)).toBeVisible();
  verifierActions(appels);
});

test('O12 ouvrage disparu pendant un geste : message, bloc grisé', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  etat.articles = etat.articles.filter((a) => a.id !== 'o1');
  await quantite(page, 'Prise double').fill('2');
  await quantite(page, 'Prise double').press('Enter');
  await expect(bloc(page).locator('[data-erreur="composition"]')).toHaveText(MESSAGE_INTROUVABLE);
  await expect(bloc(page)).toHaveClass(/est-grise/);
  await expect(recherche(page)).toBeDisabled();
  await expect(enregistrer(page)).toBeDisabled();
  verifierActions(appels);
});

// ---------------------------------------------------------------- O17 à O20 : corrections après relecture Fable

const SORTIES = [
  ['la croix', (page) => fiche(page).getByRole('button', { name: 'Fermer' }).click()],
  ['« Annuler »', (page) => fiche(page).getByRole('button', { name: 'Annuler', exact: true }).click()],
  ['Échap', (page) => page.keyboard.press('Escape')],
  ['un clic à côté', (page) => page.mouse.click(4, 4)],
];
for (const [nom, sortir] of SORTIES) {
  test(`O17 quantité tapée puis ${nom} (réponse lente) : un seul modifier_composant, la fiche se ferme toute seule après la réponse, sans second clic ; nouveau prix au Catalogue`, async ({ page }) => {
    test.skip(nom === 'un clic à côté' && estTelephone(page), 'sur téléphone, la fiche occupe tout l\'écran : pas de « à côté »');
    const { appels } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] }, retard: (c) => (c.action === 'modifier_composant' ? 300 : 0) });
    await poserBadge(page);
    await ouvrirCatalogue(page);
    await ouvrirOuvrage(page);
    await quantite(page, 'Prise double').fill('2,5');
    await sortir(page);
    await expect(fiche(page)).toBeHidden();
    expect(appels.filter((a) => a.action === 'modifier_composant')).toEqual([{ action: 'modifier_composant', articleComposeId: 'o1', composantId: 'a1', quantite: '2,5', attendu: OUVRAGE.modifieLe }]);
    await expect(page.locator('.tableau-catalogue-base tr[data-id="o1"] [data-colonne="prixVente"]')).toHaveText(eur('300,00'));
    verifierActions(appels);
  });
}

test('O17 quantité refusée à la fermeture : la fiche reste, le message est sous le champ ; Échap une seconde fois ferme sans renvoyer la même quantité', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] }, retard: (c) => (c.action === 'modifier_composant' ? 300 : 0),
    forcer: (c) => (c.action === 'modifier_composant' ? ok({ ok: false, erreurs: { quantite: REFUS_QUANTITE } }) : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await quantite(page, 'Prise double').fill('0');
  await page.keyboard.press('Escape');
  await expect(bloc(page).locator('[data-erreur="quantite"]')).toHaveText(REFUS_QUANTITE);
  await expect(fiche(page)).toBeVisible();
  await expect(quantite(page, 'Prise double')).toHaveValue('0');
  await capturer(page, info, 'O17-refus-a-la-fermeture');
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toBeHidden();
  expect(appels.filter((a) => a.action === 'modifier_composant')).toHaveLength(1);
});

test('O17 Échap pendant un ajout lent : la fiche reste, le refus s\'affiche sous la recherche ; puis Échap ferme', async ({ page }) => {
  const { appels } = await simulerServeur(page, {
    articles: CATALOGUE, retard: (c) => (c.action === 'ajouter_composant' ? 400 : 0),
    forcer: (c) => (c.action === 'ajouter_composant' ? ok({ ok: false, erreurs: { composantId: REFUS_LUI_MEME } }) : null),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await ajouterParRecherche(page, 'Prise d', 'Prise double');
  await page.keyboard.press('Escape'); // pendant l'appel
  await expect(bloc(page).locator('[data-erreur="composantId"]')).toHaveText(REFUS_LUI_MEME);
  await expect(fiche(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fiche(page)).toBeHidden();
  expect(appels.filter((a) => a.action === 'ajouter_composant')).toHaveLength(1);
});

test('O18 la réponse d\'un geste n\'efface pas la quantité en cours de frappe dans une autre ligne ; elle part ensuite avec l\'attendu rendu', async ({ page }) => {
  const { appels, etat } = await simulerServeur(page, {
    articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }, { composantId: 'a2', quantite: 1 }] }, retard: (c) => (c.action === 'modifier_composant' ? 400 : 0),
  });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await quantite(page, 'Prise double').fill('2,5');
  await quantite(page, 'Prise double').press('Enter');
  await quantite(page, 'Prise simple').fill('5'); // pendant l'appel de la ligne 1
  await expect(resume(page, 'prix-vente')).toHaveText(eur('360,00')); // la réponse de la ligne 1 est arrivée
  await expect(quantite(page, 'Prise simple')).toHaveValue('5');
  await expect(quantite(page, 'Prise simple')).toBeFocused();
  const apres = etat.articles.find((a) => a.id === 'o1').modifieLe;
  await quantite(page, 'Prise simple').blur();
  await expect.poll(() => appels.filter((a) => a.action === 'modifier_composant').length).toBe(2);
  expect(appels.filter((a) => a.action === 'modifier_composant')[1]).toEqual({ action: 'modifier_composant', articleComposeId: 'o1', composantId: 'a2', quantite: '5', attendu: apres });
});

test('O19 un article simple qui devient ouvrage : l\'avertissement (prix d\'achat effacé, sans retour) sous Unité, puis une confirmation ; « Annuler » n\'envoie rien', async ({ page }, info) => {
  const { appels } = await simulerServeur(page, { articles: CATALOGUE });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await page.locator('.tableau-catalogue-base tr[data-id="a2"]').click();
  await expect(fiche(page).getByRole('heading', { name: 'Modifier l’article' })).toBeVisible();
  const famille = fiche(page).locator('#fiche-familleId');
  await famille.click();
  await famille.fill('Ouvrages');
  await fiche(page).getByRole('option', { name: 'Ouvrages', exact: true }).click();
  await expect(fiche(page).locator('[data-role="aide-composants"]')).toHaveText(/^Cet article devient un ouvrage : son prix d’achat \(50,00\s€\) sera effacé, et il ne pourra plus redevenir un article simple\.$/);
  await capturer(page, info, 'O19-avertissement');
  await enregistrer(page).click();
  const confirmation = page.getByRole('dialog', { name: 'Transformer en ouvrage ?' });
  await expect(confirmation).toContainText('il ne pourra plus redevenir un article simple');
  await capturer(page, info, 'O19-confirmation');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(confirmation).toBeHidden();
  await expect(fiche(page)).toBeVisible();
  expect(appels.filter((a) => a.action === 'modifier_article')).toHaveLength(0);
  await enregistrer(page).click();
  await page.getByRole('dialog', { name: 'Transformer en ouvrage ?' }).getByRole('button', { name: 'Transformer en ouvrage' }).click();
  await expect.poll(() => appels.filter((a) => a.action === 'modifier_article').length).toBe(1);
  expect(appels.find((a) => a.action === 'modifier_article').patch).toEqual({ familleId: 'u-famille-3' });
  verifierActions(appels);
});

test('O20 double clic sur un résultat de recherche : un seul ajouter_composant ; double clic sur la croix d\'un composant : une seule confirmation, un seul retirer_composant', async ({ page }) => {
  const { appels } = await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a2', quantite: 1 }] }, retard: (c) => (c.action === 'ajouter_composant' ? 300 : 0) });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  await ouvrirOuvrage(page);
  await recherche(page).fill('Prise d');
  await bloc(page).locator('[data-action="ajouter-composant"]').filter({ hasText: 'Prise double' }).dblclick();
  await expect(quantite(page, 'Prise double')).toBeVisible();
  await page.waitForTimeout(400);
  expect(appels.filter((a) => a.action === 'ajouter_composant')).toHaveLength(1);
  await bloc(page).getByRole('button', { name: 'Retirer de l’ouvrage : Prise simple' }).dblclick();
  const confirmation = page.getByRole('dialog', { name: 'Retirer ce composant ?' });
  await expect(confirmation).toHaveCount(1);
  await confirmation.getByRole('button', { name: 'Retirer', exact: true }).click();
  await expect(quantite(page, 'Prise simple')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(appels.filter((a) => a.action === 'retirer_composant')).toHaveLength(1);
  verifierActions(appels);
});

// ---------------------------------------------------------------- O13 : téléphone

test('O13 téléphone : pas de défilement de côté, nom puis quantité puis total les uns sous les autres, boutons de 44 px, le tiroir du menu se referme', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'format téléphone seulement');
  await simulerServeur(page, { articles: CATALOGUE, composants: { o1: [{ composantId: 'a1', quantite: 1 }] } });
  await poserBadge(page);
  await ouvrirCatalogue(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await ouvrirOuvrage(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect(await fiche(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  const ligne = bloc(page).locator('li.composant[data-composant-id="a1"]');
  const nom = await ligne.locator('.composant-nom').boundingBox();
  const q = await quantite(page, 'Prise double').boundingBox();
  const total = await ligne.locator('[data-role="total"]').boundingBox();
  expect(q.y).toBeGreaterThanOrEqual(nom.y + nom.height - 1);
  expect(total.y).toBeGreaterThanOrEqual(q.y + q.height - 1);
  for (const b of await bloc(page).locator('[data-action="retirer-composant"]').all()) await expect.poll(async () => (await b.boundingBox()).height).toBeGreaterThanOrEqual(44); // après l'animation d'ouverture
  await recherche(page).fill('Prise');
  await expect(bloc(page).locator('[data-action="ajouter-composant"]')).toHaveCount(1); // « Prise simple »
  for (const b of await bloc(page).locator('[data-action="ajouter-composant"]').all()) await expect.poll(async () => (await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await fiche(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'O13-fiche-telephone');
  await fiche(page).getByRole('button', { name: 'Annuler' }).click();
  await expect(fiche(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(0);
});
