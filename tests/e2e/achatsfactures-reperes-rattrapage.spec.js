// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// PR 12d-2 : Réglages > Achats > « Outils » (rattrapage des repères). Faux réseau posé par `window.__accesBase` (émulateurs seulement) : actions SIMULÉES, jamais la vraie base, aucune IA, données INVENTÉES.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-reperes-rattrapage/', import.meta.url));
const capturer = (page, info, nom) => page.locator('.reglages-contenu').screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });

/**
 * `o` : a_rattraper, scans (dans l'essai), estimation (centimes, null = inconnue), panne (état en erreur), nonInstalle, moteur, lent (suite lente : pour « Arrêter »), titulaire.
 * La fausse porte suit le contrat du serveur : `etat`, `preparer` (deux paquets puis `pret`), `traiter` (un passage par appel, jeton obligatoire), `annuler_essai`.
 */
async function ouvrir(page, o = {}) {
  const opts = { a_rattraper: 279, scans: 2, estimation: null, panne: false, nonInstalle: false, moteur: 'notre_code', lent: false, plafond: 1, dixScans: false, ...o };
  if (opts.titulaire === false) await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, comptes_jerome_seul: [CHARLES], modules: ['achatsfactures'] } });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((c) => {
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    const S = { aRattraper: c.a_rattraper, avec: 0, essai: null, suite: null, paquets: 0, plan: { essai: false, suite: false }, plafond: c.plafond };
    const FINALES = ['trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'];
    const genres = c.dixScans ? Array(10).fill('pdf_scanne') : ['pdf_texte', 'facturx', 'pdf_texte', 'pdf_scanne', 'pdf_texte', 'pdf_texte', 'pdf_scanne', 'facturx', 'pdf_texte', 'pdf_texte'].map((g) => (g === 'pdf_scanne' && c.scans === 0 ? 'pdf_texte' : g));
    const factures = () => genres.map((genre, i) => ({ facture_id: `00000000-0000-4000-8000-0000000000${String(10 + i)}`, numero: `A-${10432 - i * 20}`, date: `2026-12-${String(12 - i).padStart(2, '0')}`, genre, issue: 'prevu', nb_reperes: null, cout_eur: null }));
    const lot = (l) => ({ total: l.factures.length, faits: l.factures.filter((f) => FINALES.includes(f.issue)).length, reste: l.factures.filter((f) => !FINALES.includes(f.issue)).length });
    const etat = () => {
      if (c.panne) return rep({ message: 'panne' }, 503);
      if (c.moteur !== 'notre_code') return rep({ ok: true, moteur: 'moteur_n8n' });
      if (c.nonInstalle) return rep({ ok: true, moteur: 'notre_code', non_installe: true });
      const essai = S.essai && !(S.suite && S.suite.plan_confirme) ? { lot_id: S.essai.lot_id, statut: S.essai.statut, factures: S.essai.factures, cout_eur: S.essai.factures.reduce((t, f) => t + (f.cout_eur ?? 0), 0), plan_appels: c.scans === 0 ? 0 : genres.filter((g) => g === 'pdf_scanne').length, plan_estimation_centimes: S.essai.coutConnu, jeton_plan: 'jeton-essai', lignes_mesurees: S.essai.statut === 'termine' ? 12 : 0, lignes_sans_cadre: S.essai.statut === 'termine' ? 6 : 0 } : null;
      const suite = S.suite ? { lot_id: S.suite.lot_id, total: S.suite.total, faits: S.suite.total - S.suite.reste, reste: S.suite.reste, cout_eur: 0, plan_appels: 2, plan_estimation_centimes: S.suite.estimation, jeton_plan: 'jeton-suite', plan_confirme: S.suite.plan_confirme } : null;
      return rep({ ok: true, moteur: 'notre_code', a_rattraper: S.suite ? S.suite.reste : S.aRattraper, avec_reperes: S.avec, sans_cadre_sur: 0, images: S.suite ? 2 : null, essai, suite, reste_aujourdhui: 196, cout_connu_eur: 0, plafond_ia_eur: S.plafond, plafond_ia_min_eur: 0.1, plafond_ia_max_eur: 10 });
    };
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (!chemin.startsWith('/action/')) return rep([]);
        const corps = JSON.parse(init.body || '{}');
        window.__appels.push({ chemin, corps });
        const nom = chemin.replace('/action/achats_reperes_lot_', '');
        if (chemin === '/action/achats_ajouter_facture') return rep({ ok: true, moteur: 'notre_code' });
        if (nom === 'etat') return etat();
        if (nom === 'preparer') {
          if (corps.etape === 'essai') {
            S.paquets += 1;
            if (S.paquets < 2) return rep({ ok: true, lot_id: '00000000-0000-4000-8000-000000000001', etape: 'essai', pret: false, vues: 25, restant: 254 });
            S.essai = { lot_id: '00000000-0000-4000-8000-000000000001', statut: 'prepare', factures: factures(), coutConnu: c.scans === 0 ? 0 : c.estimation };
            return rep({ ok: true, lot_id: S.essai.lot_id, etape: 'essai', pret: true, vues: 60, restant: 219, ...(c.scans === 0 ? { scans_dans_echantillon: 0 } : {}), plan: { genres: {}, appels: 0, estimation_centimes: c.estimation }, jeton_plan: 'jeton-essai' });
          }
          S.suite = { lot_id: '00000000-0000-4000-8000-000000000002', total: 12, reste: 12, estimation: c.estimationSuite ?? null, plan_confirme: false };
          return rep({ ok: true, lot_id: S.suite.lot_id, etape: 'suite', pret: true, vues: 12, restant: 0, plan: { genres: { pdf_texte: 8, facturx: 2, pdf_scanne: 2 }, appels: 2, estimation_centimes: S.suite.estimation }, jeton_plan: 'jeton-suite' });
        }
        if (nom === 'traiter') {
          if (c.lent) await new Promise((r) => setTimeout(r, 250));
          const ess = S.essai && corps.lot_id === S.essai.lot_id;
          const l = ess ? S.essai : S.suite;
          if (corps.confirme !== (ess ? 'jeton-essai' : 'jeton-suite')) return rep({ code: 'plan_change', message: 'Le plan a changé : relis-le et confirme de nouveau.' }, 409);
          if (ess) {
            const f = l.factures.find((x) => !FINALES.includes(x.issue));
            if (f) { f.issue = 'trouves'; f.nb_reperes = 12; f.cout_eur = f.genre === 'pdf_scanne' ? 0.02 : null; }
            const r = lot(l); l.statut = r.reste === 0 ? 'termine' : 'en_cours';
            if (r.reste === 0) { S.avec += 10; S.aRattraper -= 10; }
            return rep({ ok: true, lot_id: corps.lot_id, fait: true, issue: 'trouves', reste: r.reste, fini: r.reste === 0, plafond_atteint: false });
          }
          l.plan_confirme = true; l.reste -= 1; S.avec += 1;
          return rep({ ok: true, lot_id: corps.lot_id, fait: true, issue: 'trouves', reste: l.reste, fini: l.reste === 0, plafond_atteint: false });
        }
        if (nom === 'plafond') {
          const v = corps.plafond_eur;
          if (typeof v !== 'number' || v < 0.1 || v > 10) return rep({ code: 'plafond_invalide', message: 'Le plafond doit être un montant de 0,10 € à 10 €, au centime près.' }, 400);
          S.plafond = v; return rep({ ok: true, plafond_ia_eur: v, avant_eur: 1 });
        }
        if (nom === 'annuler_essai') { S.essai = null; S.suite = null; S.avec = 0; S.paquets = 0; return rep({ ok: true, lot_id: corps.lot_id, archives: 83, annules: 10 }); }
        return rep({ message: 'inconnu' }, 404);
      },
    };
  }, opts);
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const section = (page) => page.locator('#reglages-outils-reperes');
const appels = (page, nom) => page.evaluate((n) => window.__appels.filter((a) => a.chemin === `/action/achats_reperes_lot_${n}`).map((a) => a.corps), nom);

// 23/12/2026, décision du propriétaire : la carte « Outils » n'est plus dans la page ; le geste se fait par une commande (outils/base/cadres-scans-lot.mjs). Les parcours de la carte sont partis avec elle.
for (const [nom, cas] of [['titulaire, avec des factures à rattraper', {}], ['autre compte', { titulaire: false }]]) {
  test(`12d.25 @smoke la carte « Outils » n’est pas dans la page (${nom}), aucune question au serveur, le reste intact`, async ({ page }, info) => {
    await ouvrir(page, cas);
    await expect(page.locator('#reglages-lecture-factures')).toHaveCount(0);   // retirée aussi le 23/12/2026
    await expect(page.locator('#reglages-alias-client')).toBeAttached();
    await expect(section(page)).toHaveCount(0);
    await expect(page.locator('.reglages-contenu')).not.toContainText('Surligner');
    expect(await appels(page, 'etat')).toEqual([]);
    await capturer(page, info, cas.titulaire === false ? 'autre-compte' : 'sans-carte');
  });
}
