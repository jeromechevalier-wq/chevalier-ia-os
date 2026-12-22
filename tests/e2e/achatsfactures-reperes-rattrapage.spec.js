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
const lancerEssai = async (page) => { await section(page).locator('[data-action="essayer"]').click(); await expect(page.locator('[data-role="fenetre-essai"]')).toBeVisible(); };

test('12d.19 section visible pour le titulaire seul ; un autre compte ne la voit pas et ne pose aucune question', async ({ page }) => {
  await ouvrir(page, { titulaire: false });
  await expect(section(page)).toHaveCount(0);
  expect(await appels(page, 'etat')).toEqual([]);
});

test('12d.20 @smoke état : trois nombres, « – ⓘ » avant le recensement, ligne grise, aucun nom', async ({ page }, info) => {
  await ouvrir(page);
  await expect(section(page)).toBeVisible();
  await expect(section(page).locator('h2')).toContainText('Outils');
  await expect(section(page).locator('h3')).toHaveText('Surligner les anciennes factures');
  const etat = section(page).locator('[data-role="etat"]');
  await expect(etat).toContainText('0 facture a déjà ses repères · 279 n’en ont pas · images ou scans :');
  await expect(etat.locator('[data-role="donnee-manquante"]')).toContainText('–');
  await expect(section(page).locator('[data-role="trace"]')).toHaveText('Ajouté par la PR 12d · temporaire');
  await expect(section(page).locator('[data-action="essayer"]')).toHaveText('Essayer sur 10 factures');
  await capturer(page, info, 'etat');
});

test('12d.21 fenêtre de l’essai : les dix par numéro et date, estimation inconnue, aucune IA avant « Lancer l’essai »', async ({ page }, info) => {
  await ouvrir(page);
  await lancerEssai(page);
  const f = page.locator('[data-role="fenetre-essai"]');
  await expect(f).toContainText('L’essai porte sur 10 factures (6 PDF avec texte, 2 Factur-X, 2 scans).');
  await expect(f).toContainText('Les 2 scans sont lus avec l’IA : environ');
  await expect(f.locator('[data-role="donnee-manquante"]')).toContainText('–');   // avant le tout premier essai : coût inconnu
  await expect(f.locator('tbody tr')).toHaveCount(5);
  await expect(f).toContainText('A-10432');
  await expect(f).toContainText('12/12/2026');
  await expect(f).toContainText('Rien n’est envoyé à l’IA avant « Lancer l’essai ».');
  await page.screenshot({ path: `${DOSSIER}fenetre-essai-${info.project.name}.png` });
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await appels(page, 'traiter')).toEqual([]);      // rien n'est parti
  expect((await appels(page, 'preparer')).length).toBe(2); // seulement le recensement, par paquets
});

test('12d.21 estimation connue : « environ 0,04 € » ; sans scan : « l’essai se fait sans IA »', async ({ page }) => {
  await ouvrir(page, { estimation: 4 });
  await lancerEssai(page);
  await expect(page.locator('[data-role="fenetre-essai"]')).toContainText(/Les 2 scans sont lus avec l’IA : environ 0,04\s€/);
});
test('12d.21 sans scan parmi les fichiers regardés', async ({ page }) => {
  await ouvrir(page, { scans: 0 });
  await lancerEssai(page);
  await expect(page.locator('[data-role="fenetre-essai"]')).toContainText('Aucun scan parmi les 60 factures regardées : l’essai se fait sans IA.');
});

test('12d.22 la liste des dix reste affichée après l’essai, avec le lien vers chaque facture et le coût', async ({ page }, info) => {
  await ouvrir(page, { estimation: 4 });
  await lancerEssai(page);
  await page.getByRole('button', { name: 'Lancer l’essai', exact: true }).click();
  const bilan = section(page).locator('[data-role="bilan"]');
  await expect(bilan).toContainText('Essai terminé : 10 factures regardées. Coût de l’essai :');
  await expect(bilan).toContainText(/0,04\s€/);
  const lignes = section(page).locator('[data-role="liste-essai"] tbody tr');
  await expect(lignes).toHaveCount(10);
  await expect(section(page).locator('[data-role="cadres-essai"]')).toHaveText('Cadres : 6 lignes sur 12 sans cadre (50 %). Au-delà de 30 %, « Continuer sur les autres » s’arrêtera.');   // C5a.5
  await expect(lignes.first()).toContainText('A-10432');
  await expect(lignes.first()).toContainText('12 repères');
  await expect(lignes.first().locator('a')).toHaveText('Ouvrir la facture');
  await expect(lignes.first().locator('a')).toHaveAttribute('href', /#\/achatsfactures\/examiner\/00000000-0000-4000-8000-000000000010$/);
  expect((await appels(page, 'traiter')).every((c) => c.confirme === 'jeton-essai')).toBe(true);
  await expect(section(page).locator('[data-action="continuer"]')).toHaveCount(1);
  await expect(section(page).locator('.bouton-principal')).toHaveCount(1);   // un seul bouton jaune à la fois
  await capturer(page, info, 'liste-essai');
});

test('12d.23 « Effacer les repères de l’essai » : fenêtre, liste disparue, bouton « Essayer » revenu', async ({ page }) => {
  await ouvrir(page);
  await lancerEssai(page);
  await page.getByRole('button', { name: 'Lancer l’essai', exact: true }).click();
  await section(page).locator('[data-action="effacer"]').click();
  await expect(page.locator('.dialogue')).toContainText('Aucune facture n’est modifiée.');
  await expect(page.locator('.dialogue')).toContainText('Refaire l’essai relira les scans avec l’IA (nouveau coût).');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await appels(page, 'annuler_essai')).toEqual([]);
  await section(page).locator('[data-action="effacer"]').click();
  await page.getByRole('button', { name: 'Effacer', exact: true }).click();
  await expect(section(page).locator('[data-action="essayer"]')).toBeVisible();
  await expect(section(page).locator('[data-role="liste-essai"]')).toHaveCount(0);
  expect(await appels(page, 'annuler_essai')).toEqual([{ lot_id: '00000000-0000-4000-8000-000000000001' }]);
});

test('12d.23b essai arrêté : « Effacer les repères de l’essai » à côté de « Reprendre », puis retour au départ', async ({ page }) => {
  await ouvrir(page, { lent: true });
  await lancerEssai(page);
  await page.getByRole('button', { name: 'Lancer l’essai', exact: true }).click();
  await expect(section(page).locator('[data-role="progression"]')).toContainText('sur 10');
  await section(page).locator('[data-action="arreter"]').click();
  await expect(section(page).locator('[data-action="reprendre-essai"]')).toBeVisible();
  await expect(section(page).locator('[data-action="effacer"]')).toBeVisible();
  await expect(section(page).locator('.bouton-principal')).toHaveCount(1);   // « Reprendre » reste le seul bouton jaune
  await section(page).locator('[data-action="effacer"]').click();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await appels(page, 'annuler_essai')).toEqual([]);
  await section(page).locator('[data-action="effacer"]').click();
  await page.getByRole('button', { name: 'Effacer', exact: true }).click();
  await expect(section(page).locator('[data-action="essayer"]')).toBeVisible();
  await expect(section(page).locator('[data-action="reprendre-essai"]')).toHaveCount(0);
  expect(await appels(page, 'annuler_essai')).toEqual([{ lot_id: '00000000-0000-4000-8000-000000000001' }]);
});

test('12d.24 suite : absente avant l’essai ; « Lancer » grisé sans estimation, avec sa raison', async ({ page }, info) => {
  await ouvrir(page);
  await expect(section(page).locator('[data-action="continuer"]')).toHaveCount(0);
  await lancerEssai(page);
  await page.getByRole('button', { name: 'Lancer l’essai', exact: true }).click();
  await section(page).locator('[data-action="continuer"]').click();
  const f = page.locator('[data-role="fenetre-plan"]');
  await expect(f).toBeVisible();
  await expect(f).toContainText('10 factures avec texte : repérées sans IA.');
  await expect(f).toContainText('2 scans lus avec l’IA : environ');
  await expect(f.locator('[data-role="donnee-manquante"]')).toContainText('–');
  await expect(page.locator('[data-role="explication"]')).toContainText('Fais d’abord l’essai sur 10 factures');
  await expect(page.getByRole('button', { name: 'Lancer', exact: true })).toBeDisabled();
  await page.screenshot({ path: `${DOSSIER}plan-inconnu-${info.project.name}.png` });
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await appels(page, 'traiter')).toHaveLength(10);   // seulement l'essai : la suite n'a rien lancé
});

test('12d.24 suite : plan connu, barre, « Arrêter » puis « Reprendre », puis fin : message et disparition', async ({ page }, info) => {
  await ouvrir(page, { estimation: 4, estimationSuite: 8, lent: true });
  await lancerEssai(page);
  await page.getByRole('button', { name: 'Lancer l’essai', exact: true }).click();
  await expect(section(page).locator('[data-role="bilan"]')).toBeVisible();
  await section(page).locator('[data-action="continuer"]').click();
  const f = page.locator('[data-role="fenetre-plan"]');
  await expect(f).toContainText(/2 scans lus avec l’IA : environ 0,08\s€/);
  await expect(f).toContainText('Plafond du jour : 196 appels restants.');
  await page.screenshot({ path: `${DOSSIER}plan-connu-${info.project.name}.png` });
  await page.getByRole('button', { name: 'Lancer', exact: true }).click();
  await expect(section(page).locator('[data-role="progression"]')).toContainText('sur 12');
  await section(page).locator('[data-action="arreter"]').click();
  await expect(section(page).locator('[data-action="reprendre-suite"]')).toBeVisible();
  await expect(section(page).locator('[data-role="message"]')).toContainText('Arrêté.');
  await capturer(page, info, 'suite-arretee');
  await section(page).locator('[data-action="reprendre-suite"]').click();
  await expect(page.locator('#toasts')).toContainText('Rattrapage terminé : toutes les anciennes factures sont surlignables.');
  await expect(section(page)).toHaveCount(0);   // la section a disparu d'elle-même
});

for (const [nom, cas] of [['espace sans ancienne facture', { a_rattraper: 0 }], ['état en erreur', { panne: true }], ['migration 130 absente', { nonInstalle: true }], ['moteur n8n', { moteur: 'n8n' }]]) {
  test(`12d.25 disparition : ${nom} (la section n’est pas dans la page, ni titre, ni « – ⓘ »)`, async ({ page }, info) => {
    await ouvrir(page, cas);
    await expect(section(page)).toHaveCount(0);
    await expect(page.locator('.reglages-contenu')).not.toContainText('Surligner');
    await expect(page.locator('.reglages-contenu')).not.toContainText('Ajouté par la PR 12d');
    await expect(page.locator('#reglages-lecture-factures')).toBeAttached();   // le reste de la page est intact
    expect((await appels(page, 'etat')).length).toBeGreaterThan(0);
    if (cas.a_rattraper === 0) await capturer(page, info, 'sans-section');
  });
}

// ————— C5a (22/12/2026) : l'essai de dix scans et le plafond d'IA réglable par le titulaire —————
test('C5a.1 fenêtre de l’essai : dix scans lus avec l’IA, le plafond d’IA de l’espace rappelé, rien n’est envoyé avant « Lancer l’essai »', async ({ page }, info) => {
  await ouvrir(page, { dixScans: true, estimation: 2, plafond: 3 });
  await lancerEssai(page);
  const f = page.locator('[data-role="fenetre-essai"]');
  await expect(f).toContainText('L’essai porte sur 10 factures (0 PDF avec texte, 0 Factur-X, 10 scans).');
  await expect(f).toContainText(/Les 10 scans sont lus avec l’IA : environ 0,02\s€/);
  await expect(f.locator('[data-role="plafond-essai"]')).toContainText(/Plafond d’IA pour cet espace : 3,00\s€\. Au-delà de ce montant d’IA pour l’espace, le rattrapage s’arrête tout seul, sans rien perdre\./);
  await expect(f.locator('tbody tr')).toHaveCount(5);
  await page.screenshot({ path: `${DOSSIER}C5a-fenetre-essai-dix-scans-${info.project.name}.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await appels(page, 'traiter')).toEqual([]);
});

test('C5a.2 « Changer le plafond » : la ligne dit le plafond et la dépense, une saisie hors bornes est refusée sans appel, 3 € est enregistré puis relu', async ({ page }, info) => {
  await ouvrir(page);
  const ligne = section(page).locator('[data-role="plafond"]');
  await expect(ligne).toContainText(/Plafond d’IA pour cet espace : 1,00\s€ \(déjà dépensé : 0,00\s€\)/);
  await expect(section(page).locator('.bouton-principal')).toHaveCount(0);   // « Changer le plafond » n'est pas un bouton jaune
  await ligne.locator('[data-action="changer-plafond"]').click();
  const f = page.locator('[data-role="fenetre-plafond"]');
  await expect(f).toBeVisible();
  await f.locator('[data-role="saisie-plafond"]').fill('25');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(f.locator('[data-role="erreur-plafond"]')).toHaveText(/Écris un montant de 0,10\s€ à 10,00\s€, au centime près\./);
  expect(await appels(page, 'plafond')).toEqual([]);
  await f.locator('[data-role="saisie-plafond"]').fill('3');
  await expect(f.locator('[data-role="erreur-plafond"]')).toBeHidden();   // une nouvelle saisie efface l'ancien refus
  await page.screenshot({ path: `${DOSSIER}C5a-fenetre-plafond-${info.project.name}.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('#toasts')).toContainText(/Plafond enregistré : 3,00\s€\./);
  expect(await appels(page, 'plafond')).toEqual([{ plafond_eur: 3 }]);
  await expect(ligne).toContainText(/Plafond d’IA pour cet espace : 3,00\s€/);
  await capturer(page, info, 'C5a-plafond-3-euros');
});
