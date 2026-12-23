// B3 (22/12/2026) : « Contact du fournisseur (lu sur la facture) » en bas de la carte « La facture » (dessins validés du 22/12). Faux réseau, ordinateur seulement ; contacts d'exemple inventés.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = fileURLToPath(new URL('./captures/contact-lu/', import.meta.url));
/** La page entière (la carte « La facture » amenée à l'écran) ; `bulle` : survole l'ⓘ du contact pour montrer sa bulle. */
async function capture(page, nom, { bulle = false } = {}) {
  await page.locator('[data-role="contact-lu"]').scrollIntoViewIfNeeded();
  if (bulle) await page.locator('[data-role="contact-lu"] [data-role="bulle-info"]').locator('..').hover();
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
}
const CONTACT = { nom: 'Contact exemple', fonction: 'chargé de clientèle', telephone: '04 00 00 00 00', email: 'contact@exemple.test' };
const extractionDe = (id, plus) => ({ ...listeComplete().find((f) => f.id === id).extraction, ...plus });
const bloc = (page) => page.locator('[data-role="contact-lu"]');
const BOUTON = '+ Ajouter aux contacts du fournisseur';

/**
 * Ouvre la page d'une facture. `extraction` : ce qui est ajouté à l'extraction de la facture ; `contacts` : les contacts actifs du fournisseur (vue v_contacts_fournisseur) ;
 * `ajout` : réponse de la porte `ajouter_contact_fournisseur` ('ok', 'panne' (500), ou { code, message } : un refus 409) ; `attendreContacts` : la lecture des contacts attend `window.__contactsLacher()`.
 */
async function ouvrir(page, { id = 'a1', extraction = { contact_fournisseur: CONTACT }, contacts = [], ajout = 'ok', attendreContacts = false, retouche = {} } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { retouches: { [id]: { extraction: extractionDe(id, extraction), ...retouche } } });
  await page.addInitScript(({ contacts, ajout, attendreContacts }) => {
    const base = window.__accesBase.fetchImpl;
    const etat = { contacts: structuredClone(contacts), ajout, ajouts: [], lectures: 0 };
    window.__contactsFaux = etat;
    let lacher = () => {};
    const attente = attendreContacts ? new Promise((ok) => { lacher = ok; }) : null;
    window.__contactsLacher = () => lacher();
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/rest/v1/v_contacts_fournisseur') {
        etat.lectures += 1;
        if (attente) await attente;
        if (etat.contacts === 'panne') return rep({ message: 'panne' }, 500);
        return rep(etat.contacts, 200, { 'Content-Range': `0-${Math.max(0, etat.contacts.length - 1)}/${etat.contacts.length}` });
      }
      if (u.pathname === '/action/ajouter_contact_fournisseur') {
        const corps = JSON.parse(init.body);
        etat.ajouts.push(corps);
        if (etat.ajout === 'panne') return rep({ code: 'erreur_base', message: 'La base a un souci, réessaie dans un instant.' }, 500);
        if (etat.ajout && typeof etat.ajout === 'object') {
          const refus = etat.ajout;
          if (refus.code === 'contact_en_double') etat.contacts = [{ id: 'k1', fournisseur_id: corps.fournisseur_id, nom: 'Autre nom', telephone: corps.telephone, email: null, principal: true, cree_le: '2026-12-01T08:00:00Z' }];
          return rep(refus, 409);
        }
        if (Array.isArray(etat.contacts)) etat.contacts.push({ id: `k${etat.contacts.length + 1}`, fournisseur_id: corps.fournisseur_id, nom: corps.nom, telephone: corps.telephone, email: corps.email, principal: !etat.contacts.length, cree_le: new Date().toISOString() });
        return rep({ ok: true, contact_id: 'k-nouveau' });
      }
      return base(url, init);
    };
  }, { contacts, ajout, attendreContacts });
  await connecter(page, undefined, { route: `achatsfactures/examiner/${id}` });
  await expect(bloc(page)).toBeVisible();
}

test('K3.1 contact lu : nom en gras, fonction, téléphone, e-mail, en bas de la carte, toute la largeur, sans crayon ; bouton gris', async ({ page }) => {
  await ouvrir(page);
  await expect(bloc(page)).toContainText('Contact du fournisseur (lu sur la facture)');
  await expect(bloc(page).locator('[data-role="contact-lu-valeur"]')).toHaveText('Contact exemple, chargé de clientèle · 04 00 00 00 00 · contact@exemple.test');
  await expect(bloc(page).locator('b[data-role="contact-lu-nom"]')).toHaveText('Contact exemple');
  const bouton = bloc(page).getByRole('button', { name: BOUTON });
  await expect(bouton).toBeVisible();
  await expect(bouton).toHaveClass(/bouton-secondaire/);
  await expect(bouton).toHaveClass(/bouton-petit/);
  await expect(bloc(page).locator('[data-action^="corr"], .corr-crayon, button[aria-label*="Corriger"]')).toHaveCount(0);
  // En bas de la carte, sous la grille des champs, sur toute la largeur.
  const grille = await page.locator('[data-bloc="champs"] .champs-lus').boundingBox();
  const b = await bloc(page).boundingBox();
  expect(b.y).toBeGreaterThan(grille.y + grille.height - 1);
  expect(Math.abs(b.width - grille.width)).toBeLessThan(2);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await capture(page, 'K3.1-contact-lu-clair');
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await capture(page, 'K3.1-contact-lu-sombre');
});

test('K3.2 cherché, rien d’écrit : « – ⓘ » « Pas de contact écrit sur cette facture. », pas de bouton', async ({ page }) => {
  await ouvrir(page, { extraction: { contact_fournisseur: null } });
  await expect(bloc(page).locator('[data-role="donnee-manquante"]')).toBeVisible();
  await expect(bloc(page).locator('[data-role="bulle-info"]')).toHaveText('Pas de contact écrit sur cette facture.');
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  await capture(page, 'K3.2-pas-ecrit', { bulle: true });
});

test('K3.3 pas cherché (clé absente) : « – ⓘ » « Le contact n’a pas été cherché sur cette facture. »', async ({ page }) => {
  await ouvrir(page, { extraction: {} });
  await expect(bloc(page).locator('[data-role="bulle-info"]')).toHaveText('Le contact n’a pas été cherché sur cette facture.');
  await expect(bloc(page).getByRole('button')).toHaveCount(1); // seulement le ⓘ
  await capture(page, 'K3.3-pas-cherche', { bulle: true });
});

test('K4.2 et K4.3 clic : UNE action par la porte avec les valeurs lues (ni fonction ni principal), mention verte et « Contact ajouté. » ; l’extraction ne change pas', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => page.evaluate(() => window.__contactsFaux.lectures)).toBe(1);
  await bloc(page).getByRole('button', { name: BOUTON }).click();
  await expect(bloc(page).locator('[data-role="contact-lu-deja"]')).toHaveText('✓ Déjà dans les contacts du fournisseur');
  await expect(page.locator('#toasts')).toContainText('Contact ajouté.');
  const ajouts = await page.evaluate(() => window.__contactsFaux.ajouts);
  expect(ajouts).toEqual([{ fournisseur_id: 'fo1', nom: 'Contact exemple', telephone: '04 00 00 00 00', email: 'contact@exemple.test' }]);
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  // La liste des favoris se lit par une fonction de la base (POST), sans rien écrire : cet appel exact est permis, tout autre POST reste une écriture.
  const ecritures = await page.evaluate(() => window.__appels.filter((a) => a.methode !== 'GET' && a.chemin !== '/rest/v1/rpc/lister_favoris_os' && !a.chemin.startsWith('/storage/') && (a.chemin.startsWith('/rest/') || a.chemin.startsWith('/action/'))));
  expect(ecritures).toEqual([]);
  await capture(page, 'K4.3-ajoute');
});

test('K4.2 lecture des contacts en panne : le bouton s’affiche quand même', async ({ page }) => {
  await ouvrir(page, { contacts: 'panne' });
  await expect.poll(() => page.evaluate(() => window.__contactsFaux.lectures)).toBe(1);
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toBeVisible();
});

test('K4.4 déjà connu (même téléphone, écrit autrement) : pas de bouton, mention verte', async ({ page }) => {
  await ouvrir(page, { contacts: [{ id: 'k1', fournisseur_id: 'fo1', nom: 'Autre nom', telephone: '04.00.00.00.00', email: null, principal: true, cree_le: '2026-12-01T08:00:00Z' }] });
  await expect(bloc(page).locator('[data-role="contact-lu-deja"]')).toHaveText('✓ Déjà dans les contacts du fournisseur');
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  await capture(page, 'K4.4-deja-connu');
});

test('K4.5 panne de l’ajout : message rouge et « Réessayer », le contact reste affiché ; « Réessayer » rappelle la porte', async ({ page }) => {
  await ouvrir(page, { ajout: 'panne' });
  await bloc(page).getByRole('button', { name: BOUTON }).click();
  await expect(bloc(page).locator('[data-role="contact-lu-panne"]')).toHaveText('✕ Le contact n’a pas pu être ajouté. Rien n’est perdu : réessaie.');
  await expect(bloc(page).locator('[data-role="contact-lu-valeur"]')).toContainText('Contact exemple');
  await capture(page, 'K4.5-panne');
  await page.evaluate(() => { window.__contactsFaux.ajout = 'ok'; });
  await bloc(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(bloc(page).locator('[data-role="contact-lu-deja"]')).toBeVisible();
  expect(await page.evaluate(() => window.__contactsFaux.ajouts.length)).toBe(2);
});

test('K4.6 refus de la porte : sa phrase en rouge, sans « Réessayer » ; « contact_en_double » : on relit, mention verte', async ({ page }) => {
  await ouvrir(page, { ajout: { code: 'trop_de_contacts', message: 'Ce fournisseur a déjà 10 contacts : retire-en un avant d’en ajouter un autre.' } });
  await bloc(page).getByRole('button', { name: BOUTON }).click();
  await expect(bloc(page).locator('[data-role="contact-lu-refus"]')).toHaveText('Ce fournisseur a déjà 10 contacts : retire-en un avant d’en ajouter un autre.');
  await expect(bloc(page).getByRole('button', { name: 'Réessayer' })).toHaveCount(0);
  await capture(page, 'K4.6-refus');
});

test('K4.6 doublon refusé par la porte : relecture des contacts, mention verte', async ({ page }) => {
  await ouvrir(page, { ajout: { code: 'contact_en_double', message: 'Ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone.' } });
  await bloc(page).getByRole('button', { name: BOUTON }).click();
  await expect(bloc(page).locator('[data-role="contact-lu-deja"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__contactsFaux.lectures)).toBe(2);
});

test('K4.7 compte lecteur : contact affiché, aucun bouton', async ({ page }) => {
  await ouvrir(page, { attendreContacts: true });
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); window.__contactsLacher(); });
  await expect(bloc(page).locator('[data-role="contact-lu-valeur"]')).toContainText('Contact exemple');
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  await expect(bloc(page).locator('.contact-lu-actions')).toHaveCount(0);
  await capture(page, 'K4.7-lecteur');
});

test('K4.8 fournisseur pas encore reconnu : contact affiché, aucun bouton, un ⓘ dit pourquoi', async ({ page }) => {
  await ouvrir(page, { id: 'a12' });
  await expect(bloc(page).locator('[data-role="contact-lu-valeur"]')).toContainText('Contact exemple');
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  await expect(bloc(page).locator('[data-role="bulle-info"]')).toHaveText('Pour l’ajouter aux contacts, le fournisseur doit d’abord être reconnu.');
  expect(await page.evaluate(() => window.__contactsFaux.lectures)).toBe(0);
  await capture(page, 'K4.8-sans-fiche', { bulle: true });
});

test('K3.4 lecture pas finie : la bulle habituelle de la carte (la même que les autres champs), pas de bouton', async ({ page }) => {
  await ouvrir(page, { retouche: { extraction_erreur: 'lecture non branchée' } });
  // Facture arrivée il y a longtemps, lecture jamais rendue : « Pas lue » (lecturePasFinie), la même bulle que les champs vides de la carte.
  await expect(bloc(page).locator('[data-role="bulle-info"]')).toHaveText(/^Pas lue : la lecture automatique de cette facture n’a pas abouti/);
  await expect(bloc(page).getByRole('button', { name: BOUTON })).toHaveCount(0);
  expect(await page.evaluate(() => window.__contactsFaux.lectures)).toBe(0);
});
