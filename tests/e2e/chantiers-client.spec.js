// Le client d'un chantier = une fiche du répertoire : le bloc « Client » de la fiche chantier et la case des fenêtres (brief CL-C, critères CLC-1 à CLC-17, un test par critère).
// Faux réseau : celui de Factures + chantiers, vue v_chantiers_fiche_client et répertoire (fonction `crmsqlBase`) tenus ICI, dans Node. Noms inventés, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, montrerEntree, creer as nouveau } from './outils.js';
import { CHANTIERS as CHANTIERS_AFFECTATION, ouvrirFiche, ouvrirEtape, caseFacture } from './_faux-affectation.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { ETIQUETTES_ESSAI } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/chantiers-client/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const TYPES = Object.fromEntries(ETIQUETTES_ESSAI().map((t) => [t.code, t]));
const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const O1 = UUID(1); const O2 = UUID(2); const P1 = UUID(11); const P2 = UUID(12); const P3 = UUID(13);

const fiche = (genre, id, nom, type, plus = {}) => ({ genre, id, nom, telephone: null, email: null, archivee: false, organisation: null, type: TYPES[type], modifie_le: '2026-12-01T10:00:00Z', ...plus });
const MONDE = () => ({
  fiches: {
    [O1]: fiche('organisation', O1, 'Entreprise Essai A', 'client_entreprise', { telephone: '04 00 00 00 01', email: 'contact@essai-a.example' }),
    [O2]: fiche('organisation', O2, 'Entreprise Essai B', 'client_entreprise'),
    [P1]: fiche('personne', P1, 'Contact Essai Un', 'salarie', { organisation: { id: O1 }, telephone: '06 00 00 00 11', email: 'un@essai-a.example' }),
    [P2]: fiche('personne', P2, 'Particulier Essai', 'client_particulier', { telephone: '06 00 00 00 12' }),
    [P3]: fiche('personne', P3, 'Contact Essai Deux', 'salarie', { organisation: { id: O1 } }),
  },
  chantiers: [
    { id: 'c1', nom: 'Villa Orvaline', code: 'CH-0001', client: 'Entreprise Essai A', statut: 'en_cours', archive: false, adresse: null, budget_ht: 100, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
    { id: 'c2', nom: 'Atelier Essai', code: 'CH-0002', client: 'Nom écrit à la main', statut: 'en_cours', archive: false, adresse: null, budget_ht: 100, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
    { id: 'c3', nom: 'Hangar Essai', code: 'CH-0003', client: null, statut: 'en_cours', archive: false, adresse: null, budget_ht: 100, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
    { id: 'c4', nom: 'Maison Essai', code: 'CH-0004', client: 'Entreprise Essai A', statut: 'en_cours', archive: false, adresse: null, budget_ht: 100, date_debut: null, date_fin_prevue: null, date_fin_reelle: null },
  ],
  liens: { c1: { organisation_id: O1, contact_personne_id: P1 }, c4: { organisation_id: O1 } },
  actions: [], crmsql: [], vue: 'lue', refus: {}, lireEnPanne: false, doublon: null, lecteur: false,
});

/** La ligne de v_chantiers_fiche_client d'un chantier relié. */
function ligneVue(m, id) {
  const l = m.liens[id];
  if (!l) return null;
  const cle = l.organisation_id ?? l.personne_id;
  const f = m.fiches[cle];
  const c = l.contact_personne_id ? m.fiches[l.contact_personne_id] : null;
  const parti = c && c.organisation?.id !== cle;
  return { chantier_id: id, organisation_id: l.organisation_id ?? null, personne_id: l.personne_id ?? null, contact_personne_id: l.contact_personne_id ?? null, genre: f.genre, nom: f.nom, telephone: f.telephone, email: f.email, archivee: f.archivee,
    contact_nom: c && !parti ? c.nom : null, contact_telephone: c && !parti ? c.telephone : null, contact_email: c && !parti ? c.email : null, contact_archive: c ? c.archivee : null };
}

function repertoire(m, d) {
  m.crmsql.push(d);
  const erreur = (code, message, plus = {}) => ({ statut: 400, corps: { error: { status: 'FAILED_PRECONDITION', message, details: { code, ...plus } } } });
  const ok = (r) => ({ statut: 200, corps: { result: r } });
  if (d.action === 'choix_avec_qui') {
    const t = String(d.texte ?? '').toLowerCase();
    const liste = Object.values(m.fiches).filter((f) => !f.archivee && (!t || f.nom.toLowerCase().includes(t)) && (!d.etiquette_code || f.type.code === d.etiquette_code) && (!d.organisation_id || f.organisation?.id === d.organisation_id));
    const rendre = (genre) => liste.filter((f) => f.genre === genre).map((f) => ({ id: f.id, nom: f.nom, type: f.type, organisation: null }));
    return ok({ ok: true, fournisseurs: [], organisations: rendre('organisation'), personnes: rendre('personne'), etiquettes: ETIQUETTES_ESSAI(), plus: {} });
  }
  if (d.action === 'lire_fiche') {
    const f = m.fiches[d.id];
    return m.lireEnPanne || !f ? erreur('fiche_introuvable', 'Fiche introuvable.') : ok({ ok: true, fiche: { ...f, etiquettes: [f.type] } });
  }
  if (d.action === 'creer_personne' || d.action === 'creer_organisation') {
    if (m.doublon && !d.confirmer_doublon) return erreur('doublon_nom', 'Ce nom existe déjà.', { fiche_existante: m.doublon });
    const id = UUID(100 + Object.keys(m.fiches).length);
    const type = d.etiquettes[0].replace(/^et-/, '');
    m.fiches[id] = fiche(d.action === 'creer_personne' ? 'personne' : 'organisation', id, d.nom, type, { organisation: d.organisation_id ? { id: d.organisation_id } : null });
    return ok({ ok: true, id, fiche: { ...m.fiches[id], etiquettes: [TYPES[type]] } });
  }
  if (d.action === 'modifier_fiche') {
    if (m.refus.modifier_fiche) { const r = m.refus.modifier_fiche; delete m.refus.modifier_fiche; return erreur(r.code, r.message); }
    const f = m.fiches[d.id];
    if (d.modifie_le !== f.modifie_le) return erreur('modifie_entre_temps', 'La fiche a changé.');
    Object.assign(f, d.champs, { modifie_le: `${f.modifie_le}x` });
    return ok({ ok: true });
  }
  return erreur('action_inconnue', 'inconnue');
}

function action(m, nom, corps) {
  m.actions.push({ nom, corps });
  if (m.refus[nom]) return { statut: 400, corps: { ok: false, code: m.refus[nom].code, erreur: m.refus[nom].message } };
  if (nom === 'creer_chantier') {
    const id = `c${m.chantiers.length + 1}`;
    m.chantiers.push({ id, code: `CH-000${m.chantiers.length + 1}`, client: null, adresse: null, archive: false, statut: 'en_preparation', budget_ht: 0, ...corps });
    return { statut: 200, corps: { ok: true, chantier_id: id } };
  }
  if (nom === 'modifier_chantier') {
    const c = m.chantiers.find((x) => x.id === corps.id);
    const { champs } = corps;
    const l = { ...(m.liens[c.id] ?? {}) };
    for (const k of ['organisation_id', 'personne_id']) {
      if (!(k in champs)) continue;
      delete l.organisation_id; delete l.personne_id; delete l.contact_personne_id;
      if (champs[k]) { l[k] = champs[k]; c.client = m.fiches[champs[k]].nom; } else c.client = null;
    }
    if ('contact_personne_id' in champs) l.contact_personne_id = champs.contact_personne_id;
    if (l.organisation_id || l.personne_id) m.liens[c.id] = l; else delete m.liens[c.id];
    for (const [k, v] of Object.entries(champs)) if (!k.endsWith('_id')) c[k] = v;
  }
  return { statut: 200, corps: { ok: true } };
}

async function demarrer(page, { route = 'achatschantiers/chantier/c1', preparer = () => {}, theme = 'light' } = {}) {
  const m = MONDE();
  preparer(m);
  await page.emulateMedia({ colorScheme: theme });
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.route('**/crmsqlBase', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const d = r.request().postDataJSON()?.data ?? {};
    if (m.retard && d.action === 'lire_fiche') await new Promise((ok) => { setTimeout(ok, m.retard); });
    const x = repertoire(m, d);
    return r.fulfill({ status: x.statut, headers: CORS, contentType: 'application/json', body: JSON.stringify(x.corps) });
  });
  await page.exposeFunction('__chantiers', () => m.chantiers);
  await page.exposeFunction('__vueClient', (id) => ({ etat: m.vue, lignes: [ligneVue(m, id)].filter(Boolean) }));
  await page.exposeFunction('__action', (nom, corps) => action(m, nom, corps));
  await page.addInitScript(() => {
    const f = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/chantiers') return liste(await window.__chantiers());
      if (u.pathname === '/rest/v1/v_td_chantiers') return liste([]);
      if (u.pathname === '/rest/v1/v_td_factures') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/v_chantiers_fiche_client') {
        const r = await window.__vueClient((u.searchParams.get('chantier_id') ?? '').slice(3));
        if (r.etat === 'absente') return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        return r.etat === 'panne' ? rep({ code: 'panne', message: 'Panne.' }, 500) : liste(r.lignes);
      }
      const geste = /^\/action\/(modifier_chantier|creer_chantier)$/.exec(u.pathname);
      if (geste) { const x = await window.__action(geste[1], JSON.parse(init.body)); return rep(x.corps, x.statut); }
      return f(url, init);
    };
  });
  await connecter(page, undefined, { route });
  return m;
}

const bloc = (page) => page.locator('[data-role="fiche-bloc-client"]');
const ligne = (page, cle) => bloc(page).locator(`.af-fiche-ligne[data-ligne="${cle}"]`);
const stylo = (page, cle) => bloc(page).locator(`[data-action="modifier-champ"][data-champ="${cle}"]`);
const enregistrer = (page) => page.locator('[data-action="enregistrer-fiche"]');
const saisie = (page) => page.locator('[data-role="saisie-avec-qui"]');
const option = (page, nom) => page.locator('[data-role="option-avec-qui"]', { hasText: nom });
/** Taper puis refermer la liste (elle couvre les boutons), comme un clic à côté. */
const taper = async (page, texte) => { await saisie(page).fill(texte); await saisie(page).press('Escape'); };
const ferme = (page) => expect(saisie(page)).toHaveCount(0);
const refusAttendus = () => test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux répertoire refuse exprès (erreur 400)' });
const ecritures = (m) => m.crmsql.filter((d) => /^(creer|modifier)_/.test(d.action));
const creer = async (page, nom, type) => {
  await saisie(page).fill(nom);
  await page.locator('[data-role="creer"]').click();
  await page.locator(`[data-role="creation-type"] label[data-valeur="${type}"]`).click();
};
async function pret(page) { await expect(bloc(page)).toBeVisible(); }

for (const theme of ['light', 'dark']) {
  test(`CLC-1 le bloc « Client » entre le résumé et les détails, avec ses liens (${theme})`, async ({ page }) => {
    await demarrer(page, { theme });
    await pret(page);
    await expect(page.locator('[data-role^="fiche-bloc-"]')).toHaveCount(3);
    await expect(page.locator('[data-role^="fiche-bloc-"]').nth(1)).toHaveAttribute('data-role', 'fiche-bloc-client');
    await expect(ligne(page, 'client')).toContainText('Entreprise Essai A');
    await expect(ligne(page, 'client')).toContainText('Organisation');
    await expect(ligne(page, 'client-tel').locator('a')).toHaveAttribute('href', 'tel:0400000001');
    await expect(ligne(page, 'client-mail').locator('a')).toHaveAttribute('href', 'mailto:contact@essai-a.example');
    await expect(ligne(page, 'contact')).toContainText('Contact Essai Un');
    await expect(ligne(page, 'contact-tel')).toContainText('06 00 00 00 11');
    await expect(page.locator('[data-role="fiche-bloc-details"] [data-ligne="client"]')).toHaveCount(0);
    await capture(page, `CLC-1-${theme}`);
  });
}

test('CLC-2 choisir une fiche existante n’écrit que sa clé', async ({ page }) => {
  const m = await demarrer(page);
  await pret(page);
  await stylo(page, 'client').click();
  await saisie(page).fill('Essai B');
  await option(page, 'Entreprise Essai B').click();
  expect(m.actions).toEqual([]);
  await enregistrer(page).click();
  await expect(ligne(page, 'client')).toContainText('Entreprise Essai B');
  expect(m.actions).toEqual([{ nom: 'modifier_chantier', corps: { id: 'c1', champs: { organisation_id: O2 } } }]);
  await expect(stylo(page, 'client')).toBeFocused();
  await capture(page, 'CLC-2');
});

test('CLC-3 « + Créer » : rien avant « Enregistrer », la bonne action selon le type, un seul « Annuler »', async ({ page }) => {
  const m = await demarrer(page, { route: 'achatschantiers/chantier/c3' });
  await pret(page);
  await stylo(page, 'client').click();
  await creer(page, 'Nouveau Particulier', 'client_particulier');
  await expect(page.locator('[data-role="creation-annuler"]')).toHaveCount(0);
  await expect(bloc(page).getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(1);
  expect(ecritures(m)).toEqual([]);
  await capture(page, 'CLC-3');
  await enregistrer(page).click();
  await ferme(page);
  await expect(ligne(page, 'client')).toContainText('Nouveau Particulier');
  expect(ecritures(m).map((d) => [d.action, d.nom])).toEqual([['creer_personne', 'Nouveau Particulier']]);
  expect(Object.keys(m.actions[0].corps.champs)).toEqual(['personne_id']);
});

test('CLC-4 nom déjà pris : « Utiliser celle-ci » ou « Créer quand même »', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page, { route: 'achatschantiers/chantier/c3', preparer: (x) => { x.doublon = { genre: 'organisation', id: O1, nom: 'Entreprise Essai A' }; } });
  await pret(page);
  await stylo(page, 'client').click();
  await creer(page, 'Entreprise Essai A bis', 'client_entreprise');
  await enregistrer(page).click();
  await expect(page.locator('[data-role="doublon"]')).toBeVisible();
  expect(m.actions).toEqual([]);
  await capture(page, 'CLC-4');
  await page.locator('[data-role="utiliser-celle-ci"]').click();
  await expect(saisie(page)).toHaveValue('Entreprise Essai A');
  await enregistrer(page).click();
  await ferme(page);
  await expect(ligne(page, 'client')).toContainText('Entreprise Essai A');
  expect(m.actions.at(-1).corps.champs).toEqual({ organisation_id: O1 });
  // l'autre bouton
  await stylo(page, 'client').click();
  await creer(page, 'Entreprise Essai A ter', 'client_entreprise');
  await enregistrer(page).click();
  await page.locator('[data-role="creer-quand-meme"]').click();
  await ferme(page);
  await expect(ligne(page, 'client')).toContainText('Entreprise Essai A ter');
  expect(m.crmsql.filter((d) => d.action === 'creer_organisation').at(-1).confirmer_doublon).toBe(true);
});

test('CLC-5 nom écrit à la main : « Relier à une fiche » prérempli, puis le bouton disparaît', async ({ page }) => {
  const m = await demarrer(page, { route: 'achatschantiers/chantier/c2' });
  await pret(page);
  await expect(stylo(page, 'client')).toHaveCount(0);
  const relier = page.locator('[data-action="relier-fiche"]');
  await capture(page, 'CLC-5-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture(page, 'CLC-5-dark');
  await relier.click();
  await expect(saisie(page)).toHaveValue('Nom écrit à la main');
  await expect(relier).toBeDisabled();
  await page.locator('[data-action="annuler-fiche"]').click();
  expect(m.actions).toEqual([]);
  await relier.click();
  await saisie(page).fill('Particulier');
  await option(page, 'Particulier Essai').click();
  await enregistrer(page).click();
  await expect(ligne(page, 'client')).toContainText('Particulier Essai');
  await expect(relier).toHaveCount(0);
  await expect(ligne(page, 'contact')).toContainText('–');
  await expect(stylo(page, 'contact')).toHaveCount(0);
});

test('CLC-6 téléphone et e-mail : modifier_fiche avec modifie_le, un seul champ, vu sur l’autre chantier', async ({ page }) => {
  const m = await demarrer(page);
  await pret(page);
  await stylo(page, 'client-tel').click();
  await expect(page.locator('[data-role="aide-client-tel"]')).toHaveText('Vaut pour tous les chantiers de ce client.');
  const champ = page.locator('input[data-champ="client-tel"]');
  await expect(champ).toHaveValue('04 00 00 00 01');
  await capture(page, 'CLC-6');
  await champ.fill('04 00 00 00 99');
  await champ.press('Enter');
  await expect(ligne(page, 'client-tel')).toContainText('04 00 00 00 99');
  expect(ecritures(m)).toEqual([{ action: 'modifier_fiche', genre: 'organisation', id: O1, champs: { telephone: '04 00 00 00 99' }, modifie_le: '2026-12-01T10:00:00Z' }]);
  expect(m.actions).toEqual([]);
  await page.evaluate(() => { location.hash = '#/achatschantiers/chantier/c4'; });
  await expect(ligne(page, 'client-tel')).toContainText('04 00 00 00 99');
});

test('CLC-7 contact : choisi, créé, retiré, liste limitée, effacé si le client change', async ({ page }) => {
  const m = await demarrer(page);
  await pret(page);
  await stylo(page, 'contact').click();
  await saisie(page).fill('');
  await saisie(page).click();
  await saisie(page).fill('Essai');
  await expect(option(page, 'Contact Essai Deux')).toBeVisible();
  await expect(option(page, 'Particulier Essai')).toHaveCount(0);
  await option(page, 'Contact Essai Deux').click();
  await enregistrer(page).click();
  await ferme(page);
  await expect(ligne(page, 'contact')).toContainText('Contact Essai Deux');
  expect(m.actions.at(-1).corps.champs).toEqual({ contact_personne_id: P3 });
  await stylo(page, 'contact').click();
  await creer(page, 'Contact Neuf', 'salarie');
  await enregistrer(page).click();
  await ferme(page);
  await expect(ligne(page, 'contact')).toContainText('Contact Neuf');
  expect(m.crmsql.filter((d) => d.action === 'creer_personne').at(-1).organisation_id).toBe(O1);
  await stylo(page, 'contact').click();
  await taper(page, '');
  await page.locator('[data-action="enregistrer-fiche"]').click();
  await ferme(page);
  await expect(ligne(page, 'contact-tel')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ contact_personne_id: null });
  await stylo(page, 'client').click();
  await saisie(page).fill('Essai B');
  await option(page, 'Entreprise Essai B').click();
  await enregistrer(page).click();
  await ferme(page);
  await expect(ligne(page, 'client')).toContainText('Entreprise Essai B');
  await expect(ligne(page, 'contact')).not.toContainText('Contact Essai');
});

test('CLC-8 « modifié ailleurs » : la saisie est gardée et la nouvelle valeur montrée', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page);
  await pret(page);
  await stylo(page, 'client-mail').click();
  const champ = page.locator('input[data-champ="client-mail"]');
  await champ.fill('moi@essai-a.example');
  Object.assign(m.fiches[O1], { email: 'ailleurs@essai-a.example', modifie_le: '2026-12-02T10:00:00Z' });
  await enregistrer(page).click();
  await expect(bloc(page)).toContainText('ailleurs@essai-a.example');
  await expect(champ).toHaveValue('moi@essai-a.example');
  await capture(page, 'CLC-8');
  await enregistrer(page).click();
  await expect(ligne(page, 'client-mail')).toContainText('moi@essai-a.example');
});

test('CLC-9 chaque cas : sans client, fiche archivée, contact parti, vue en panne, archivé, lecteur', async ({ page }) => {
  const m = await demarrer(page, { route: 'achatschantiers/chantier/c3' });
  await pret(page);
  await expect(stylo(page, 'client')).toHaveCount(1);
  await expect(page.locator('[data-action="relier-fiche"]')).toHaveCount(0);
  await expect(ligne(page, 'client-tel')).toContainText('–');
  await capture(page, 'CLC-9-sans-client');
  const aller = async (id) => { await page.evaluate((x) => { location.hash = `#/achatschantiers/chantier/${x}`; }, id); await pret(page); };
  m.fiches[O1].archivee = true;
  await aller('c1');
  await expect(ligne(page, 'client')).toContainText('fiche archivée');
  await expect(bloc(page).locator('[data-action="modifier-champ"]')).toHaveCount(1);
  await capture(page, 'CLC-9-archivee');
  m.fiches[O1].archivee = false;
  m.fiches[P1].organisation = { id: O2 };
  await aller('c4');
  m.liens.c1 = { organisation_id: O1, contact_personne_id: P1 };
  await aller('c1');
  await expect(ligne(page, 'contact')).toContainText('–');
  await expect(page.locator('[data-action="retirer-contact"]')).toBeVisible();
  await bloc(page).screenshot({ path: `${DOSSIER}CLC-9-contact-parti.png` });
  await page.locator('[data-action="retirer-contact"]').click();
  await expect(page.locator('[data-action="retirer-contact"]')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ contact_personne_id: null });
  m.vue = 'panne';
  const avant = m.crmsql.length;
  for (const id of ['c2', 'c1']) {
    await aller(id);
    await expect(bloc(page)).toContainText('Les coordonnées du client n’ont pas pu être lues. Réessaie.');
    await expect(bloc(page).locator('[data-action="modifier-champ"], [data-action="relier-fiche"]')).toHaveCount(0);
  }
  await capture(page, 'CLC-9-panne');
  m.vue = 'lue';
  m.chantiers[0].archive = true;
  await aller('c2');
  await aller('c1');
  await expect(bloc(page).locator('[data-action="modifier-champ"], [data-action="relier-fiche"]')).toHaveCount(0);
  expect(m.crmsql.length).toBe(avant);
});

test('CLC-10 vue absente (base sans 213) : la page d’avant, aucun appel au répertoire', async ({ page }) => {
  const m = await demarrer(page, { preparer: (x) => { x.vue = 'absente'; } });
  await expect(page.locator('[data-role="fiche-bloc-details"] [data-ligne="client"]')).toContainText('Entreprise Essai A');
  await expect(bloc(page)).toHaveCount(0);
  await page.locator('[data-role="fiche-bloc-details"] [data-champ="client"][data-action="modifier-champ"]').click();
  await expect(page.locator('.page-fiche-chantier .champ-intelligent input')).toBeVisible();
  await capture(page, 'CLC-10');
  expect(m.crmsql).toEqual([]);
});

async function ouvrirCreation(page) {
  await montrerEntree(page, 'achatschantiers/liste');
  await page.locator('.menu a.menu-entree[data-chemin="achatschantiers/liste"]').click();
  await nouveau(page, 'Chantier');
  await expect(page.locator('[data-role="formulaire-chantier"]')).toBeVisible();
}
const principal = (page) => page.locator('[data-action="enregistrer-chantier"]');

test('CLC-11 grande fenêtre de création : fiche, chantier, lien ; sans client, un seul appel', async ({ page }) => {
  const m = await demarrer(page);
  await ouvrirCreation(page);
  await page.locator('[data-champ="nom"]').fill('Chantier neuf');
  await creer(page, 'Client Neuf', 'client_entreprise');
  expect(ecritures(m)).toEqual([]);
  await capture(page, 'CLC-11');
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(ecritures(m).map((d) => d.action)).toEqual(['creer_organisation']);
  expect(m.actions.map((a) => a.nom)).toEqual(['creer_chantier', 'modifier_chantier']);
  expect(m.actions[0].corps.client).toBe('Client Neuf');
  expect(Object.keys(m.actions[1].corps.champs)).toEqual(['organisation_id']);
  await ouvrirCreation(page);
  await page.locator('[data-champ="nom"]').fill('Sans client');
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.slice(2).map((a) => a.nom)).toEqual(['creer_chantier']);
});

async function ouvrirModifier(page, id) {
  await page.evaluate(() => { window.__chantiersAncienne = true; location.hash = '#/reglages'; }); // la fenêtre « Modifier » ne sert plus que là où l'onglet du chantier ne peut pas s'ouvrir
  await montrerEntree(page, 'achatschantiers/liste');
  await page.locator('.menu a.menu-entree[data-chemin="achatschantiers/liste"]').click();
  await page.locator(`[data-chantier="${id}"] .carte-titre, [data-chantier="${id}"] .cellule-nom`).first().click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toBeVisible();
}

test('CLC-12 « Modifier » : case inchangée, choisie, vidée ; `client` ne part jamais sur un chantier relié', async ({ page }) => {
  const m = await demarrer(page);
  await ouvrirModifier(page, 'c1');
  await expect(saisie(page)).toHaveValue('Entreprise Essai A');
  await page.locator('[data-champ="nom"]').fill('Villa renommée');
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ nom: 'Villa renommée' });
  await ouvrirModifier(page, 'c1');
  await saisie(page).fill('Essai B');
  await option(page, 'Entreprise Essai B').click();
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ organisation_id: O2 });
  await ouvrirModifier(page, 'c1');
  await taper(page, '');
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ organisation_id: null });
  await ouvrirModifier(page, 'c2');
  await taper(page, '');
  await principal(page).click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.at(-1).corps.champs).toEqual({ client: null });
  m.vue = 'panne';
  await ouvrirModifier(page, 'c4');
  await expect(page.locator('[data-role="client-fige"] input')).toHaveAttribute('readonly', '');
  await capture(page, 'CLC-12-panne');
});

test('CLC-13 fenêtre ouverte depuis une facture : création et lien, le chantier créé reste choisi', async ({ page }) => {
  const m = MONDE();
  await page.route('**/crmsqlBase', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const x = repertoire(m, r.request().postDataJSON()?.data ?? {});
    return r.fulfill({ status: x.statut, headers: CORS, contentType: 'application/json', body: JSON.stringify(x.corps) });
  });
  await ouvrirFiche(page, 'af1', { chantiers: CHANTIERS_AFFECTATION });
  await page.evaluate(() => {
    const f = window.__accesBase.fetchImpl;
    window.__vues = 0;
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      if (new URL(url).pathname === '/action/modifier_chantier') {
        window.__appels.push({ chemin: '/action/modifier_chantier', corps: JSON.parse(init.body) });
        return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (new URL(url).pathname !== '/rest/v1/v_chantiers_fiche_client') return f(url, init);
      window.__vues += 1;
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    };
  });
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await page.locator('[data-role="menu-case"] [data-role="creer-chantier"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="nom"]').fill('Depuis la facture');
  await creer(page, 'Client Facture', 'client_particulier');
  await capture(page, 'CLC-13');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(caseFacture(page)).toContainText('Depuis la facture');
  expect(ecritures(m).map((d) => d.action)).toEqual(['creer_personne']);
  const actions = await page.evaluate(() => window.__appels.filter((a) => /(creer|modifier)_chantier$/.test(a.chemin)).map((a) => [a.chemin, a.corps]));
  expect(actions.map((a) => a[0])).toEqual(['/action/creer_chantier', '/action/modifier_chantier']);
  expect(actions[0][1].client).toBe('Client Facture');
  expect(Object.keys(actions[1][1].champs)).toEqual(['personne_id']);
});

test('CLC-14 les erreurs : phrase sous la saisie, fiche gardée, jamais un second chantier', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page, { route: 'achatschantiers/chantier/c3' });
  await pret(page);
  m.refus.modifier_chantier = { code: 'refus_essai', message: 'La base refuse.' };
  await stylo(page, 'client').click();
  await creer(page, 'Gardée Essai', 'client_entreprise');
  await enregistrer(page).click();
  await expect(bloc(page)).toContainText('La fiche est créée, mais pas reliée : La base a refusé la demande.');
  await enregistrer(page).click();
  expect(m.crmsql.filter((d) => d.action === 'creer_organisation')).toHaveLength(1);
  await page.locator('[data-action="annuler-fiche"]').click();
  await saisie(page).waitFor({ state: 'detached' });
  // un e-mail refusé
  await page.evaluate(() => { location.hash = '#/achatschantiers/chantier/c1'; });
  await stylo(page, 'client-mail').click();
  m.refus.modifier_fiche = { code: 'email_invalide', message: 'Cette adresse n’est pas valide.' };
  await page.locator('input[data-champ="client-mail"]').fill('faux');
  await enregistrer(page).click();
  await expect(bloc(page)).toContainText('Cette adresse n’est pas valide.');
  await capture(page, 'CLC-14');
  await page.locator('[data-action="annuler-fiche"]').click();
  // lecture ratée à l'ouverture : un message, pas de saisie
  m.lireEnPanne = true;
  await stylo(page, 'client-tel').click();
  await expect(page.locator('[data-erreur="action"]')).toContainText('La fiche n’a pas pu être lue.');
  await expect(page.locator('input[data-champ="client-tel"]')).toHaveCount(0);
  m.lireEnPanne = false;
  // texte tapé sans choisir
  await stylo(page, 'client').click();
  await taper(page, 'zzz');
  await enregistrer(page).click();
  await expect(bloc(page)).toContainText('Choisis une fiche dans la liste');
  await page.locator('[data-action="annuler-fiche"]').click();
  // grande fenêtre : chantier créé, lien refusé
  await ouvrirCreation(page);
  await page.locator('[data-champ="nom"]').fill('Créé quand même');
  await saisie(page).fill('Essai B');
  await option(page, 'Entreprise Essai B').click();
  const avant = m.actions.filter((a) => a.nom === 'creer_chantier').length;
  await principal(page).click();
  await expect(page.locator('.toast-erreur')).toContainText('Chantier créé. Le client n’a pas pu être relié : La base a refusé la demande.');
  await capture(page, 'CLC-14-non-relie');
  expect(m.actions.filter((a) => a.nom === 'creer_chantier').length).toBe(avant + 1);
});

test('CLC-16 la liste déroulante n’est pas coupée dans le bloc', async ({ page }) => {
  await demarrer(page);
  await pret(page);
  await stylo(page, 'contact').click();
  await saisie(page).fill('Essai');
  const dernier = page.locator('[data-role="option-avec-qui"]').last();
  await expect(dernier).toBeVisible();
  expect(await dernier.evaluate((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await capture(page, 'CLC-16');
});

test('CLC-17 « Enregistrer » sans rien toucher n’envoie rien ; vider une case remplie retire', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page);
  await pret(page);
  const sansRien = async (cle) => {
    await stylo(page, cle).click();
    await enregistrer(page).click();
    await expect(saisie(page)).toHaveCount(0);
    expect(m.actions).toEqual([]);
    expect(ecritures(m)).toEqual([]);
  };
  const aller = async (id) => { await page.evaluate((x) => { location.hash = `#/achatschantiers/chantier/${x}`; }, id); await pret(page); };
  await sansRien('client');
  await sansRien('contact');
  // fiche archivée, puis illisible
  m.fiches[O1].archivee = true;
  await aller('c4');
  await sansRien('client');
  m.fiches[O1].archivee = false;
  m.lireEnPanne = true;
  await aller('c1');
  await sansRien('client');
  await sansRien('contact');
  m.lireEnPanne = false;
  // nom écrit à la main
  await aller('c2');
  await page.locator('[data-action="relier-fiche"]').click();
  await saisie(page).fill('autre chose');
  await taper(page, 'Nom écrit à la main');
  await enregistrer(page).click();
  await expect(saisie(page)).toHaveCount(0);
  expect(m.actions).toEqual([]);
  // contact parti
  m.fiches[P1].organisation = { id: O2 };
  await aller('c1');
  await sansRien('contact');
  // vider une case remplie retire
  await stylo(page, 'client').click();
  await taper(page, '');
  await enregistrer(page).click();
  await expect(page.locator('[data-role="saisie-avec-qui"]')).toHaveCount(0);
  expect(m.actions).toEqual([{ nom: 'modifier_chantier', corps: { id: 'c1', champs: { organisation_id: null } } }]);
});

test('CLC-18 téléphone ou e-mail inchangé : aucun appel d’écriture', async ({ page }) => {
  const m = await demarrer(page);
  await pret(page);
  for (const cle of ['client-tel', 'client-mail', 'contact-tel']) {
    await stylo(page, cle).click();
    await enregistrer(page).click();
    await expect(page.locator(`input[data-champ="${cle}"]`)).toHaveCount(0);
  }
  expect(ecritures(m)).toEqual([]);
});

test('CLC-19 un refus qui fait relire la fiche se lit sous la saisie ; en haut seulement quand la ligne n’a plus de stylo', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page);
  await pret(page);
  m.refus.modifier_chantier = { code: 'organisation_introuvable', message: 'x' };
  await stylo(page, 'client').click();
  await saisie(page).fill('Essai B');
  await option(page, 'Entreprise Essai B').click();
  await enregistrer(page).click();
  await expect(bloc(page).locator('.af-fiche-ligne[data-ligne="client"] [data-role="stylo-saisie"]')).toBeVisible();
  await expect(bloc(page)).toContainText('La base a refusé la demande.');
  await expect(page.locator('[data-erreur="action"]')).toBeHidden();
  await capture(page, 'CLC-19-sous-la-saisie');
  await page.locator('[data-action="annuler-fiche"]').click();
  // La fiche est archivée pendant la saisie du téléphone : la ligne n'a plus de stylo, il ne reste que le haut de la page.
  await stylo(page, 'client-tel').click();
  await page.locator('input[data-champ="client-tel"]').fill('04 00 00 00 55');
  m.fiches[O1].archivee = true;
  m.refus.modifier_fiche = { code: 'fiche_archivee', message: 'Cette fiche est archivée.' };
  await enregistrer(page).click();
  await expect(page.locator('[data-erreur="action"]')).toHaveText('Cette fiche est archivée.');
  await capture(page, 'CLC-19-ecart-en-haut');
});

test('CLC-20 une seule saisie pendant la lecture d’ouverture ; double clic sur « Retirer ce contact » : une demande', async ({ page }) => {
  const m = await demarrer(page, { preparer: (x) => { x.fiches[P1].organisation = { id: O2 }; } });
  await pret(page);
  await page.locator('[data-action="retirer-contact"]').dblclick();
  await expect(page.locator('[data-action="retirer-contact"]')).toHaveCount(0);
  expect(m.actions).toHaveLength(1);
  m.retard = 1500;
  await stylo(page, 'client-tel').click();
  await expect(stylo(page, 'client')).toBeDisabled();
  await expect(page.locator('[data-action="modifier-champ"][data-champ="nom"]')).toBeDisabled();
  await expect(page.locator('input[data-champ="client-tel"]')).toBeVisible();
});

test('CLC-21 « Créer quand même » depuis les deux fenêtres ; le refus de la personne d’ailleurs ne s’empile pas', async ({ page }) => {
  refusAttendus();
  const m = await demarrer(page, { preparer: (x) => { x.doublon = { genre: 'organisation', id: O2, nom: 'Entreprise Essai B' }; } });
  await ouvrirCreation(page);
  await page.locator('[data-champ="nom"]').fill('Chantier doublon');
  await creer(page, 'Doublon Un', 'client_entreprise');
  await principal(page).click();
  await capture(page, 'CLC-21-fenetre');
  await page.locator('[data-role="creer-quand-meme"]').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.actions.map((a) => a.nom)).toEqual(['creer_chantier', 'modifier_chantier']);
  await ouvrirModifier(page, 'c3');
  await creer(page, 'Doublon Deux', 'client_entreprise');
  await principal(page).click();
  await page.locator('[data-role="creer-quand-meme"]').click();
  await expect(page.locator('[data-role="formulaire-chantier"]')).toHaveCount(0);
  expect(m.crmsql.filter((d) => d.action === 'creer_organisation' && d.confirmer_doublon)).toHaveLength(2);
  m.doublon = { genre: 'personne', id: P2, nom: 'Particulier Essai' };
  await page.evaluate(() => { location.hash = '#/achatschantiers/chantier/c4'; });
  await stylo(page, 'contact').click();
  await creer(page, 'Particulier Essai bis', 'salarie');
  await enregistrer(page).click();
  await page.locator('[data-role="utiliser-celle-ci"]').click();
  await page.locator('[data-role="utiliser-celle-ci"]').click();
  await expect(page.locator('[data-role="doublon"] .erreur')).toHaveCount(1);
});
