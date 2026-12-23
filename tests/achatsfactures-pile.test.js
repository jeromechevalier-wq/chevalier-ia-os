// Module Achats « Factures » : la lecture des factures à valider (« ‹ N sur M › » de la fiche) avec un FAUX client (aucun réseau), et le retrait de la pile « Valider à la suite ».
import { test, describe } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { expect } from './_expect-achatsfactures.js';
import { creerDonnees, COLONNES_PILE, TABLE_FACTURES } from '../js/modules/achatsfactures/donnees.js';

describe('lecture des factures à valider', () => {
  test('P1 une seule lecture, colonnes nommées, filtre « à valider », tri par date d’arrivée croissante', async () => {
    const appels = [];
    const client = { lire: async (table, opts) => { appels.push({ table, ...opts }); return { lignes: [{ id: 'x', statut: 'a_valider' }, { id: 'z', statut: 'acceptee' }], tronque: false }; } };
    const r = await creerDonnees({ client, actions: {} }).listerAValider();
    expect(r).toEqual({ ids: ['x'], complete: true });
    expect(appels).toHaveLength(1);
    expect(appels[0].table).toBe(TABLE_FACTURES);
    expect(appels[0].colonnes).toEqual(COLONNES_PILE);
    expect(appels[0].filtres).toEqual([['statut', 'eq', 'a_valider']]); // 18/12/2026 : plus d'archivage, plus de filtre sur archivee_le
    expect(appels[0].tri).toEqual([{ col: 'created_at', asc: true }, 'id']);
  });

});

// « Valider à la suite », le tableau de bord, les réglages des factures et l'ancienne page (Kanban) : retirés le 23/12/2026 (revue du code périmé, M3 et M4).
describe('D pile et ancienne page retirées (23/12/2026)', () => {
  const lire = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
  test('D1 les fichiers ne sont plus dans l’appli ; leurs adresses ouvrent la liste ; plus aucun interrupteur ni crochet', () => {
    for (const f of ['pile', 'appli', 'volet']) {
      expect(existsSync(new URL(`../js/modules/achatsfactures/${f}.js`, import.meta.url))).toBe(false);
      expect(existsSync(new URL(`../outils/a-retirer/js/modules/achatsfactures/${f}.js.to-be-removed`, import.meta.url))).toBe(true); // gardé, jamais effacé
    }
    const ecrans = lire('modules/achatsfactures/ecrans.js');
    expect(ecrans.includes("const ANCIENNES_PAGES = ['pile', 'tableau', 'reglages'];")).toBe(true);
    expect(/ANCIENNES_PAGES\.includes\(segs\[0\]\)\) \{ naviguer\('achatsfactures\/liste', \{ remplacer: true \}\)/.test(ecrans)).toBe(true);
    const tout = [ecrans, lire('modules/achatsfactures/ecran.js'), lire('modules/achatsfactures/vues.js'), lire('os/registre.js')].join('\n');
    expect(/__pileFactures|__facturesAncienne|PILE_FACTURES_ACTIVE|VUES_APPLI_FACTURES_BRANCHEES|LISTE_FACTURES_A_VUES|rendreKanban|valider-a-la-suite/.test(tout)).toBe(false);
  });
});

// Repris de achatsfactures-outils-reperes-logique.test.js (parti avec les deux cartes de Réglages, 23/12/2026) : ce qui reste vrai dans l'appli.
describe('Réglages des Achats sans les cartes « Lecture des factures » et « Outils »', () => {
  const lire = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
  test('12d.27 les deux cartes ne sont plus branchées, la carte des noms de l’entreprise reste, la lecture d’état du serveur reste permise', () => {
    const ecrans = lire('modules/achatsfactures/ecrans.js');
    expect(/reglage-outils-reperes|reglagesOutilsReperes|reglage-lecture|reglagesLectureFactures/.test(ecrans)).toBe(false);
    expect(/reglagesAliasClient\(page, ctx\);/.test(ecrans)).toBe(true);
    expect(/nom === 'achats_reperes_lot_etat'/.test(lire('os/supabase.js'))).toBe(true);
  });
});
