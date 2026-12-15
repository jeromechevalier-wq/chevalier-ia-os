// Réglages > Achats > « Lecture des factures » (07/12/2026). Un test par comportement. Faux réseau posé par `window.__accesBase` (émulateurs seulement) : jamais la vraie base.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE, https } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-reglage-lecture/', import.meta.url));
const capturer = (page, info, nom) => page.locator('.reglages-contenu').screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });

/** `cle` faux : la clé de l'espace manque, la porte répond « n8n » même interrupteur posé. */
async function ouvrir(page, { moteur = 'n8n', cle = true, refus = '', panne = false, adresseBase, titulaire = true } = {}) {
  // Compte non titulaire : une maison qui allume les factures pour tous, et dont le titulaire est un autre compte.
  if (!titulaire) await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, comptes_jerome_seul: [CHARLES], modules: ['achatsfactures'] } });
  await ecrireDocument('base_parametres/connexion', FICHE(adresseBase));
  await page.addInitScript((o) => {
    let moteur = o.moteur;
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (!chemin.startsWith('/action/')) return rep([]);
        const corps = JSON.parse(init.body);
        window.__appels.push({ chemin, corps });
        if (chemin === '/action/achats_ajouter_facture') return o.panne ? rep({ message: 'panne' }, 503) : rep({ ok: true, moteur: o.cle ? moteur : 'n8n' });
        if (chemin === '/action/regler_lecture_factures_moteur') {
          if (o.refus) return rep({ code: 'moteur_lecture_reserve', message: o.refus }, 403);
          moteur = corps.moteur;
          return rep({ ok: true });
        }
        return rep({ message: 'inconnu' }, 404);
      },
    };
  }, { moteur, cle, refus, panne });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const section = (page) => page.locator('#reglages-lecture-factures');
const etat = (page) => section(page).locator('[data-role="lecture-etat"]');
const bouton = (page) => section(page).locator('[data-action="basculer-lecture"]');
const reglages = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/regler_lecture_factures_moteur').map((a) => a.corps));
const confirmer = (page) => page.getByRole('button', { name: 'Basculer', exact: true }).click();

test('L1 @smoke état « Ancienne lecture », bascule confirmée vers « Notre lecture », puis retour', async ({ page }, info) => {
  await ouvrir(page);
  await expect(etat(page)).toHaveText('Ancienne lecture');
  await capturer(page, info, 'L1-ancienne');
  await bouton(page).click();
  await confirmer(page);
  await expect(etat(page)).toHaveText('Notre lecture');
  await expect(bouton(page)).toHaveText('Revenir à l’ancienne lecture');
  await capturer(page, info, 'L1-notre');
  await bouton(page).click();
  await confirmer(page);
  await expect(etat(page)).toHaveText('Ancienne lecture');
  expect(await reglages(page)).toEqual([{ moteur: 'notre_code' }, { moteur: 'n8n' }]);
});

test('L2 « Annuler » à la confirmation : rien n’est envoyé', async ({ page }) => {
  await ouvrir(page);
  await bouton(page).click();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(etat(page)).toHaveText('Ancienne lecture');
  expect(await reglages(page)).toEqual([]);
});

test('L3 refus 403 : le message du serveur est dit, l’état ne change pas', async ({ page }, info) => {
  await ouvrir(page, { refus: 'Ce réglage est réservé.' });
  await bouton(page).click();
  await confirmer(page);
  await expect(page.locator('#toasts')).toContainText('Ce réglage est réservé.');
  await expect(etat(page)).toHaveText('Ancienne lecture');
  await expect(bouton(page)).toBeEnabled();
  await capturer(page, info, 'L3-refus');
});

test('L4 état illisible : « – » avec son ⓘ, aucun bouton', async ({ page }, info) => {
  await ouvrir(page, { panne: true });
  await expect(etat(page).locator('[data-role="donnee-manquante"]')).toContainText('–');
  await expect(bouton(page)).toBeHidden();
  await capturer(page, info, 'L4-illisible');
});

test('L5 notre lecture pas disponible : dit clairement, avec de quoi annuler', async ({ page }, info) => {
  await ouvrir(page, { cle: false });
  await bouton(page).click();
  await confirmer(page);
  await expect(section(page).locator('[data-role="lecture-note"]')).toContainText('l’ancienne lecture reste utilisée');
  await expect(etat(page)).toHaveText('Ancienne lecture');
  await expect(bouton(page)).toHaveText('Revenir à l’ancienne lecture');
  await capturer(page, info, 'L5-pas-disponible');
});

test('L6 un autre compte que le titulaire : pas de section, aucune question à la porte sur la lecture', async ({ page }) => {
  await ouvrir(page, { titulaire: false });
  await expect(section(page)).toHaveCount(0);
  // PR AL : la carte « Noms du client sur les factures », voisine, demande seulement si ce compte peut modifier (`alias_client_lire`) ; rien sur la lecture des factures.
  await expect(page.locator('#reglages-alias-client')).toBeAttached();
  expect(await page.evaluate(() => window.__appels.filter((a) => !a.chemin.startsWith('/action/alias_client_')))).toEqual([]);
});

test('L7 base Supabase : pas de section', async ({ page }) => {
  await ouvrir(page, { adresseBase: https('essai.supabase.co') });
  await expect(section(page)).toHaveCount(0);
});
