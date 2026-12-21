// A64 (30/11/2026, décision de Jérôme) : les factures d'achat de TEST, côté écran. Logique pure et couche de données avec un FAUX client (aucun réseau).
// A64-1 et A64-14 (partie statique) : aucun mot « essai » affiché par les modules Achats, l'étiquette [TEST] est la même que celle des fiches, orange partout.
// A64-5 : filtre « Tests ». A64-6 : têtes de colonnes du Kanban. A64-10 : export. A64-12 : sans la vue (036 pas installée, Supabase) : rien, aucune erreur.
// Données inventées (dépôt public), exemples à 100 €.
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { expect } from './_expect-achatsfactures.js';
import {
  CRITERES_VIDES, OPTIONS_FILTRE_TESTS, testsCorrespond, libelleFiltreTests, filtrer, filtreTestsPose, nombreFiltres, pastillesFiltres, retirerCritere, totauxAvecTests, texteTeteTests, texteTete, criteresActifs, proposerFiltreTests,
} from '../js/modules/achatsfactures/logique.js';
import { creerDonnees, marquerTests, TABLE_FACTURES, COLONNES_ANALYSES } from '../js/modules/achatsfactures/donnees.js';
import { facturesCsv, ENTETES_FACTURES } from '../js/modules/achatsfactures/export-csv.js';
import { lireFacturesTest, VUE_FACTURES_TEST, COLONNES_FACTURES_TEST, LIBELLE_CASE_ESSAI, AIDE_ESSAI, BADGE_TEST } from '../js/modules/achatscommun/essai.js';
import * as CRM from '../js/modules/crm/logique.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
/** Espaces insécables (format des euros) → espaces simples, pour comparer. */
const n = (t) => (typeof t === 'string' ? t.replace(/[\u00a0\u202f]/g, ' ') : t);
const ok = (lignes, extra = {}) => ({ lignes, tronque: false, message: '', ...extra });
const fact = (o = {}) => ({ id: 'f1', fournisseur: 'Point Q', statut: 'acceptee', montant_ttc: 100, chantier_id: null, etablissement_id: null, ...o });

/** Faux client : par table, ce que `lire` rend (une Error est levée) ; `supabase` : base Supabase (aucune vue de test). */
function fauxClient(reponses = {}, { supabase = false } = {}) {
  const appels = [];
  const lireTable = async (table, opts) => {
    appels.push({ table, ...opts });
    const cle = table === TABLE_FACTURES && opts.colonnes === COLONNES_ANALYSES ? 'analyses' : table;
    const r = reponses[cle];
    if (r instanceof Error) throw r;
    return r ?? ok([]);
  };
  const client = { lire: lireTable, appeler: async () => null, ...(supabase ? { estSupabase: () => true } : {}) };
  return { client, appels };
}

describe('A64-5 filtre « Tests »', () => {
  const liste = [fact({ id: 'r1' }), fact({ id: 't1', test: true }), fact({ id: 't2', test: true, testParFournisseur: true })];
  test('A64-5 le groupe n’est proposé qu’avec une facture de test (ou un choix déjà posé), jamais sans la vue des tests', () => {
    expect(proposerFiltreTests(true, liste, CRITERES_VIDES)).toBe(true);
    expect(proposerFiltreTests(true, [fact()], CRITERES_VIDES)).toBe(false);
    expect(proposerFiltreTests(true, [fact()], { ...CRITERES_VIDES, tests: 'seulement' })).toBe(true);
    expect(proposerFiltreTests(false, liste, CRITERES_VIDES)).toBe(false);
  });
  test('A64-5 Tout / Sans les tests / Seulement les tests ; mêmes mots que les fiches du mode test', () => {
    expect(OPTIONS_FILTRE_TESTS.map((o) => o.libelle)).toEqual(['Tout', 'Sans les tests', 'Seulement les tests']);
    expect(CRITERES_VIDES.tests).toBe('');
    expect(filtrer(liste, { ...CRITERES_VIDES }).map((f) => f.id)).toEqual(['r1', 't1', 't2']);
    expect(filtrer(liste, { ...CRITERES_VIDES, tests: 'inclure' }).map((f) => f.id)).toEqual(['r1', 't1', 't2']);
    expect(filtrer(liste, { ...CRITERES_VIDES, tests: 'exclure' }).map((f) => f.id)).toEqual(['r1']);
    expect(filtrer(liste, { ...CRITERES_VIDES, tests: 'seulement' }).map((f) => f.id)).toEqual(['t1', 't2']);
  });
  test('A64-5 mêmes mots et même règle que le filtre « Tests » des fiches (recopiés : un module Achats n’importe aucun autre module)', () => {
    expect(OPTIONS_FILTRE_TESTS).toEqual(CRM.OPTIONS_FILTRE_TESTS);
    expect(BADGE_TEST).toBe(CRM.BADGE_TEST);
    for (const mode of ['', 'inclure', 'exclure', 'seulement', 'autre']) {
      for (const f of [{}, { test: true }, { test: false }, null]) expect(testsCorrespond(mode, f)).toBe(CRM.testsCorrespond(mode, f));
      expect(libelleFiltreTests(mode)).toBe(CRM.libelleFiltreTests(mode));
    }
  });
  test('A64-5 compté dans les filtres, pastille retirable, ET avec les autres filtres ; « Tout » ne compte pas', () => {
    expect(nombreFiltres({ ...CRITERES_VIDES, tests: '' })).toBe(0);
    expect(nombreFiltres({ ...CRITERES_VIDES, tests: 'inclure' })).toBe(0);
    expect(filtreTestsPose({ ...CRITERES_VIDES, tests: 'inclure' })).toBe(false);
    const c = { ...CRITERES_VIDES, tests: 'seulement', statuts: ['acceptee'] };
    expect(nombreFiltres(c)).toBe(2);
    expect(criteresActifs(c)).toBe(true);
    const p = pastillesFiltres(c, (d) => d).find((x) => x.cle === 'tests');
    expect(p.libelle).toBe('Tests : Seulement les tests');
    expect(retirerCritere(c, p).tests).toBe('');
    expect(filtrer([...liste, fact({ id: 't3', test: true, statut: 'refusee' })], c).map((f) => f.id)).toEqual(['t1', 't2']);
    // Un ancien filtre enregistré sans la clé « tests » se lit « Tout ».
    const { tests, ...ancien } = CRITERES_VIDES;
    expect(tests).toBe('');
    expect(filtrer(liste, ancien)).toHaveLength(3);
    expect(nombreFiltres(ancien)).toBe(0);
  });
});

describe('A64-6 têtes de colonnes du Kanban', () => {
  test('A64-6 1re ligne sans les tests ; 2e ligne seulement s’il y a des tests (« 2 factures » et 100,00 €)', () => {
    const t = totauxAvecTests([fact({ id: 'r', montant_ttc: 100 }), fact({ id: 'a', test: true, montant_ttc: 60 }), fact({ id: 'b', test: true, montant_ttc: 40 })]);
    expect(n(texteTete(t.principal))).toBe('1 facture · 100,00 €');
    expect(texteTeteTests(t.tests).nombre).toBe('2 factures');
    expect(n(texteTeteTests(t.tests).montant)).toBe('100,00 €');
    const sans = totauxAvecTests([fact({ id: 'r', montant_ttc: 100 })]);
    expect(sans.tests).toBeNull();
    expect(n(texteTete(sans.principal))).toBe('1 facture · 100,00 €');
    const unTest = totauxAvecTests([fact({ id: 'a', test: true, montant_ttc: 0 })]);
    expect(texteTete(unTest.principal)).toBe('0 facture');
    expect(texteTeteTests(unTest.tests)).toEqual({ nombre: '1 facture', montant: null });
  });
});

describe('A64-10 export', () => {
  test('A64-10 colonne « Test » en dernier : « Oui » pour une facture de test, vide sinon (17 colonnes)', () => {
    expect(ENTETES_FACTURES).toHaveLength(17);
    expect(ENTETES_FACTURES[16]).toBe('Test');
    const lignes = facturesCsv([fact({ id: 'r' }), fact({ id: 't', test: true }), fact({ id: 'p', test: true, testParFournisseur: true })]).split('\r\n');
    expect(lignes[1].split(';')).toHaveLength(17);
    expect(lignes[1].endsWith(';')).toBe(true);
    expect(lignes[2].endsWith(';Oui')).toBe(true);
    expect(lignes[3].endsWith(';Oui')).toBe(true);
  });
  test('A64-10 Sauvegarde : toutes les factures, colonne « Test » remplie depuis la vue des factures de test', async () => {
    const { client } = fauxClient({ factures: ok([fact({ id: 'r' }), fact({ id: 't' })]), v_factures_test: ok([{ facture_id: 't', marquee: true, par_fournisseur: false }]) });
    // Même chemin que la Sauvegarde (export.js : chargerFactures puis facturesCsv ; export.js charge la coque, pas lisible ici) : toutes les factures, colonne remplie.
    expect(lire('js/modules/achatsfactures/export.js')).toContain('contenu: facturesCsv(liste)');
    const { liste } = await creerDonnees({ client, actions: {} }).chargerFactures();
    const contenu = facturesCsv(liste);
    const lignes = contenu.split('\r\n');
    expect(lignes).toHaveLength(4); // en-têtes, 2 factures, fin
    expect(lignes.filter((l) => l.endsWith(';Oui'))).toHaveLength(1);
  });
});

describe('A64-12 lecture des factures de test', () => {
  test('A64-12 chargerFactures marque test et testParFournisseur, et dit testsLus', async () => {
    const { client, appels } = fauxClient({
      factures: ok([fact({ id: 'r' }), fact({ id: 'm' }), fact({ id: 'p' }), fact({ id: 'mp' })]),
      v_factures_test: ok([{ facture_id: 'm', marquee: true, par_fournisseur: false }, { facture_id: 'p', marquee: false, par_fournisseur: true },
        { facture_id: 'mp', marquee: true, par_fournisseur: true }]),
    });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    expect(r.testsLus).toBe(true);
    const par = Object.fromEntries(r.liste.map((f) => [f.id, f]));
    expect(par.r.test).toBe(undefined);
    expect(par.m.test).toBe(true); expect(par.m.testParFournisseur).toBe(undefined);
    expect(par.p.test).toBe(true); expect(par.p.testParFournisseur).toBe(true);
    // Marquée à la main ET d'un fournisseur de test (« + Facture » en mode test chez un fournisseur de test) : toujours pas démarquable (relecture Fable du 30/11).
    expect(par.mp.test).toBe(true); expect(par.mp.testParFournisseur).toBe(true);
    const vue = appels.find((a) => a.table === VUE_FACTURES_TEST);
    expect(vue.colonnes).toEqual(COLONNES_FACTURES_TEST);
    expect(vue.tri).toEqual(['facture_id']);
    expect(appels.some((a) => a.table === 'fournisseurs' && a.colonnes.includes('essai'))).toBe(false); // la vue suffit
  });
  test('A64-12 vue absente (036 pas installée), refus ou lecture coupée : la liste reste, testsLus faux, repli sur les fournisseurs de test (affichage seulement)', async () => {
    for (const vue of [new Error('relation absente'), ok([], { tronque: true })]) {
      const { client } = fauxClient({
        factures: ok([fact({ id: 'r', fournisseur_siren: '500000005' }), fact({ id: 'p', fournisseur_siren: '500000021' })]), v_factures_test: vue,
        fournisseurs: ok([{ id: 'fo', siren: '500000021', essai: true, nom: 'Fictif' }]),
      });
      const r = await creerDonnees({ client, actions: {} }).chargerFactures();
      expect(r.testsLus).toBe(false);
      expect(r.liste).toHaveLength(2);
      expect(r.liste.find((f) => f.id === 'p').test).toBe(true);
      expect(r.liste.find((f) => f.id === 'p').testParFournisseur).toBe(true);
      expect(r.liste.find((f) => f.id === 'r').test).toBe(undefined);
    }
  });
  test('A64-12 base Supabase : la vue n’est jamais lue, aucune erreur', async () => {
    const lus = [];
    const c = { estSupabase: () => true, lire: async (t) => { lus.push(t); return ok([]); } };
    expect(await lireFacturesTest(c)).toBeNull();
    expect(lus).toEqual([]);
    expect(await lireFacturesTest(null)).toBeNull();
  });
  test('A64-12 lireFacturesTest d’une seule facture (Examiner) : filtre sur son identifiant', async () => {
    const lus = [];
    const c = { lire: async (t, o) => { lus.push([t, o.filtres]); return ok([{ facture_id: 'm', marquee: true, par_fournisseur: false }]); } };
    const m = await lireFacturesTest(c, 'm');
    expect(m.get('m')).toEqual({ marquee: true, parFournisseur: false });
    expect(lus).toEqual([[VUE_FACTURES_TEST, [['facture_id', 'eq', 'm']]]]);
  });
  test('A64-12 marquerTests est pure : une facture sans repère reste la même', () => {
    const f = fact({ id: 'r' });
    expect(marquerTests([f], new Map())[0]).toBe(f);
    expect(marquerTests([f], null, null)[0]).toBe(f);
  });
  test('A64-3 marquerTest passe par la porte : marquer_test_facture ou demarquer_test_facture, corps { facture_id } seulement', async () => {
    const appels = [];
    const actions = { appelerActionMetier: async (a, corps) => { appels.push([a, corps]); return { ok: true }; } };
    const d = creerDonnees({ client: fauxClient().client, actions });
    await d.marquerTest('f1', true);
    await d.marquerTest('f1', false);
    expect(appels).toEqual([['marquer_test_facture', { facture_id: 'f1' }], ['demarquer_test_facture', { facture_id: 'f1' }]]);
  });
});

describe('A64 décision prise seul : la pile et le compteur du village comptent les tests', () => {
  test('A64 « Valider à la suite » et le compteur `factures_a_valider` gardent les factures de test (liste d’actions, comme « À faire ») ; la vue des tests n’est pas lue', async () => {
    const aValider = [fact({ id: 'r', statut: 'a_valider' }), fact({ id: 't', statut: 'a_valider' })];
    const { client, appels } = fauxClient({ factures: ok(aValider), v_factures_test: ok([{ facture_id: 't', marquee: true, par_fournisseur: false }]) });
    const d = creerDonnees({ client, actions: {} });
    expect(await d.compterFacturesAValider()).toBe(2);
    expect((await d.listerAValider()).ids).toEqual(['r', 't']);
    expect(appels.some((x) => x.table === VUE_FACTURES_TEST)).toBe(false);
  });
});

describe('A64-1 et A64-14 verrous statiques', () => {
  const fichiersAchats = () => readdirSync(new URL('../js/modules/', import.meta.url), { withFileTypes: true })
    .filter((d) => d.isDirectory() && (d.name.startsWith('achats') || d.name === 'tableauachats'))
    .flatMap((d) => readdirSync(new URL(`../js/modules/${d.name}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `js/modules/${d.name}/${f}`));
  /** Textes entre guillemets ou apostrophes typographiques d'un fichier, sans les commentaires. */
  const chaines = (texte) => {
    const sans = texte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    return [...sans.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]);
  };
  // Brique A (15/12/2026) : « essais » au sens de TENTATIVES de lecture (pas de facture de test) : la raison écrite par le serveur et sa phrase, fixées par le brief de l'historique.
  const ESSAIS_TENTATIVES = new Set(['Lecture impossible : trois essais sans résultat.', 'trois essais sans résultat, la lecture est abandonnée', 'Essai de lecture sans résultat']);
  test('A64-1 aucun mot « essai » affiché par les modules Achats (un seul mot : « test »)', () => {
    const fautes = [];
    for (const f of fichiersAchats()) {
      if (/reglage-outils-reperes/.test(f)) continue;   // PR 12d-2 (TEMPORAIRE) : là, « essai » veut dire « essai de rattrapage sur 10 factures » (mot des dessins validés), jamais une facture de test
      for (const c of chaines(lire(f))) {
        if (/\bESSAI\b|d’essai|d'essai|« essai »|\bessais?\b/.test(c) && /\s/.test(c) && !ESSAIS_TENTATIVES.has(c)) fautes.push(`${f} : ${c.slice(0, 80)}`);
      }
    }
    expect(fautes).toEqual([]);
    expect(LIBELLE_CASE_ESSAI).toBe('Fournisseur de test');
    expect(AIDE_ESSAI).toBe('Fournisseur fictif, pour les tests : son SIRET n’est pas cherché dans l’annuaire officiel. Ses factures sont des factures de test.');
    expect(lire('js/modules/achatscommun/fiche-fournisseur.js')).not.toContain('Fournisseur marqué'); // 20/12/2026 (40-6) : la case « Fournisseur de test » et son message ont quitté la fiche
  });
  test('A64-14 plus de classe badge-essai ni badge-test-orange dans js/ et css/ ; .badge-test aux couleurs du bandeau du mode test', () => {
    const tous = (dossier, ext) => readdirSync(new URL(`../${dossier}/`, import.meta.url), { recursive: true }).filter((f) => String(f).endsWith(ext)).map((f) => `${dossier}/${f}`);
    for (const f of [...tous('js', '.js'), ...tous('css', '.css')]) {
      expect(/badge-essai|badge-test-orange/.test(lire(f))).toBe(false);
    }
    const regle = lire('css/crm.css').split('\n').find((l) => l.startsWith('.badge-test {'));
    const bandeau = lire('css/os.css').split('\n').find((l) => l.startsWith('.bandeau-test {'));
    const fond = 'background: color-mix(in srgb, var(--attention) 38%, var(--panneau));';
    expect(regle).toContain(fond); expect(bandeau).toContain(fond);
    expect(regle).toContain('border: 1px solid var(--attention);');
  });
  test('A64-1 l’étiquette des Achats est la même que celle des fiches (classe, data-badge, titre, texte)', () => {
    const achats = lire('js/modules/achatscommun/essai.js');
    const crm = lire('js/modules/crm/composants.js');
    expect(achats).toContain("h('span', { class: 'badge-test', title: TITRE_ETIQUETTE_TEST, dataset: { badge: 'test' } }, BADGE_TEST)");
    expect(achats).toContain("export const TITRE_ETIQUETTE_TEST = 'Élément de test';");
    expect(crm).toContain("h('span', { class: 'badge-test', title: 'Élément de test', dataset: { badge: 'test' } }, L.BADGE_TEST)");
    expect(/etiquetteEssai|LIBELLE_ESSAI/.test(fichiersAchats().map(lire).join('\n'))).toBe(false);
  });
});
