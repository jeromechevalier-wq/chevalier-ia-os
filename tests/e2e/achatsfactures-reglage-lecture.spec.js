// Réglages > Achats > « Lecture des factures » (07/12/2026 ; carte RETIRÉE de la page le 23/12/2026). Faux réseau posé par `window.__accesBase` (émulateurs seulement) : jamais la vraie base.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE } from './_faux-base-articles.js';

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
const reglages = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/regler_lecture_factures_moteur').map((a) => a.corps));

// 23/12/2026, décision du propriétaire : la carte « Lecture des factures » n'est plus dans la page, sans remplacement (le serveur et la base restent). Les parcours de la carte sont partis avec elle.
for (const [nom, cas] of [['titulaire, ancienne lecture', {}], ['titulaire, notre lecture', { moteur: 'notre_code' }], ['autre compte', { titulaire: false }]]) {
  test(`L1 @smoke la carte « Lecture des factures » n’est pas dans la page (${nom}) : aucune question à la porte sur la lecture, le reste intact`, async ({ page }, info) => {
    await ouvrir(page, cas);
    await expect(page.locator('#reglages-alias-client')).toBeAttached();
    await expect(section(page)).toHaveCount(0);
    await expect(page.locator('.reglages-contenu h2', { hasText: 'Lecture des factures' })).toHaveCount(0);
    await expect(page.locator('.reglages-contenu')).not.toContainText('Ancienne lecture');
    expect(await reglages(page)).toEqual([]);
    expect(await page.evaluate(() => window.__appels.filter((a) => ['/action/achats_ajouter_facture', '/action/regler_lecture_factures_moteur'].includes(a.chemin)))).toEqual([]);
    await capturer(page, info, cas.titulaire === false ? 'autre-compte' : `sans-carte-${cas.moteur ?? 'n8n'}`);
  });
}
