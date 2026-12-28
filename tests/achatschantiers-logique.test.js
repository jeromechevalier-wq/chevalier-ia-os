// Module Achats « Chantiers » (24/11/2026, PR 6) : tests de la logique pure, des favoris, de l'export CSV et de la couche de données (faux réseau, aucun appel réel).
// La logique est recopiée de l'appli d'origine : ces cas sont le filet du portage (mêmes règles, mêmes messages).
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, espion } from './_expect-achatschantiers.js';
import * as L from '../js/modules/achatschantiers/logique.js';
import * as F from '../js/modules/achatschantiers/favoris.js';
import * as C from '../js/modules/achatschantiers/export-csv.js';
import { creerDonnees, COLONNES_CHANTIERS, TABLE_CHANTIERS, VUE_CHIFFRES } from '../js/modules/achatschantiers/donnees.js';

const ch = (o = {}) => ({ id: 'c1', nom: 'Villa Dupont', code: 'CH-1', client: 'Dupont', statut: 'en_cours', archive: false, adresse: '12 rue des Lilas, 83560 Vinon-sur-Verdon', budget_ht: 12500.5, date_debut: '2026-03-01', date_fin_prevue: '2026-09-30', date_fin_reelle: null, ...o });
const champs = (o = {}) => ({ ...L.CHAMPS_VIDES, ...o });

describe('formats', () => {
  test('normaliser : sans accents, sans casse, ligatures', () => {
    expect(L.normaliser('Électro Cœur')).toBe('electro coeur');
    expect(L.normaliser(null)).toBe('');
  });
  test('dateFr : une date sans heure n’est jamais décalée', () => {
    expect(L.dateFr('2026-03-01')).toBe('01/03/2026');
    expect(L.dateFr(null)).toBe('—');
  });
  test('euros : vide = tiret', () => {
    expect(L.euros(null)).toBe('—');
    expect(L.euros(100)).toMatch(/100,00/);
  });
  test('dateJourFichier : heure de Paris', () => {
    expect(L.dateJourFichier(new Date('2026-11-24T23:30:00Z'))).toBe('2026-11-25');
  });
});

describe('ville et libellé', () => {
  test('ville après le code postal', () => {
    expect(L.villeChantier('12 rue des Lilas, 83560 Vinon-sur-Verdon')).toBe('Vinon-sur-Verdon');
    expect(L.villeChantier('83560 Vinon Cedex 03')).toBe('Vinon');
  });
  test('sans code postal : dernier segment après une virgule, sauf s’il porte un chiffre', () => {
    expect(L.villeChantier('Quartier des Pins, Manosque')).toBe('Manosque');
    expect(L.villeChantier('Quartier des Pins, lot 4')).toBeNull();
    expect(L.villeChantier('Manosque')).toBeNull();
    expect(L.villeChantier(null)).toBeNull();
  });
  test('bâtiment, lot, zone, France ne sont pas une ville', () => {
    expect(L.villeChantier('rue X, Bât B')).toBeNull();
    expect(L.villeChantier('rue X, France')).toBeNull();
  });
  test('libelleChantier : « Nom · Ville » sauf si le nom contient déjà la ville', () => {
    expect(L.libelleChantier(ch())).toBe('Villa Dupont · Vinon-sur-Verdon');
    expect(L.libelleChantier(ch({ nom: 'Villa Vinon-sur-Verdon' }))).toBe('Villa Vinon-sur-Verdon');
    expect(L.libelleChantier(ch({ adresse: null }))).toBe('Villa Dupont');
  });
});

describe('formulaire', () => {
  test('lireBudget', () => {
    expect(L.lireBudget('')).toBeNull();
    expect(L.lireBudget('12 500,50')).toBe(12500.5);
    expect(L.lireBudget('12500.5')).toBe(12500.5);
    expect(Number.isNaN(L.lireBudget('abc'))).toBe(true);
    expect(Number.isNaN(L.lireBudget('-5'))).toBe(true);
    expect(Number.isNaN(L.lireBudget('1,234'))).toBe(true);
  });
  test('verifierChantier : messages', () => {
    expect(L.verifierChantier(champs(), true)).toBe('Le nom du chantier est obligatoire.');
    expect(L.verifierChantier(champs({ nom: 'A' }), true)).toBeNull();
    expect(L.verifierChantier(champs({ nom: 'A' }), false)).toBeNull(); // A40 : le code n'est jamais saisi, donc jamais contrôlé ici
    expect(L.verifierChantier(champs({ nom: 'x'.repeat(201) }), true)).toMatch(/trop long/);
    expect(L.verifierChantier(champs({ nom: 'A', budget_ht: 'zz' }), true)).toMatch(/budget/);
    expect(L.verifierChantier(champs({ nom: 'A', statut: 'nimporte' }), true)).toBe('Choisis le statut du chantier.');
    expect(L.verifierChantier(champs({ nom: 'A', date_debut: '2026-02-30' }), true)).toMatch(/début/);
    expect(L.verifierChantier(champs({ nom: 'A', date_fin_prevue: '2026-13-01' }), true)).toMatch(/fin prévue/);
    expect(L.verifierChantier(champs({ nom: 'A', date_debut: '2028-02-29' }), true)).toBeNull();
  });
  test('corpsCreationChantier : seulement les champs remplis, jamais date_fin_reelle', () => {
    expect(L.corpsCreationChantier(champs({ nom: ' A ' }))).toEqual({ nom: 'A', statut: 'en_preparation' });
    expect(L.corpsCreationChantier(champs({ nom: 'A', code: 'X', budget_ht: '10,5', date_debut: '2026-01-02' }))).toEqual({ nom: 'A', statut: 'en_preparation', code: 'X', budget_ht: 10.5, date_debut: '2026-01-02' });
  });
  test('A40-1 création : le code reste facultatif et saisissable (vide = la base l’attribue) ; sa longueur est contrôlée à la création seulement', () => {
    expect(L.corpsCreationChantier(champs({ nom: 'A', code: ' MON-CODE ' }))).toEqual({ nom: 'A', statut: 'en_preparation', code: 'MON-CODE' });
    expect(L.corpsCreationChantier(champs({ nom: 'A', code: '   ' }))).toEqual({ nom: 'A', statut: 'en_preparation' });
    expect(L.verifierChantier(champs({ nom: 'A', code: 'c'.repeat(41) }), true)).toMatch(/code est trop long/);
    expect(L.verifierChantier(champs({ nom: 'A', code: 'c'.repeat(41) }), false)).toBeNull();
  });
  test('A40-2 champsModifies : un code changé n’est jamais envoyé (seuls les autres champs partent)', () => {
    const c = ch();
    const f = L.champsDepuis(c);
    expect(L.champsModifies(c, { ...f, code: 'CH-9999' })).toEqual({});
    expect(L.champsModifies(c, { ...f, code: 'CH-9999', nom: 'Autre' })).toEqual({ nom: 'Autre' });
  });
  test('champsDepuis puis champsModifies : rien changé = objet vide', () => {
    const c = ch();
    expect(L.champsModifies(c, L.champsDepuis(c))).toEqual({});
  });
  test('champsModifies : seulement ce qui change, vidés = null, budget vidé = 0', () => {
    const c = ch();
    const f = L.champsDepuis(c);
    expect(L.champsModifies(c, { ...f, nom: 'Autre' })).toEqual({ nom: 'Autre' });
    expect(L.champsModifies(c, { ...f, client: '', adresse: '', date_debut: '' })).toEqual({ client: null, adresse: null, date_debut: null });
    expect(L.champsModifies(c, { ...f, budget_ht: '' })).toEqual({ budget_ht: 0 });
    expect(L.champsModifies(c, { ...f, statut: 'termine' })).toEqual({ statut: 'termine' });
  });
});

describe('vues, regroupement, totaux', () => {
  const liste = [ch({ id: 'a', nom: 'Zèbre' }), ch({ id: 'b', nom: 'alpha', archive: true }), ch({ id: 'c', nom: 'Beta', statut: 'termine', budget_ht: 0 })];
  test('chantiersAffiches : archives ou non, recherche sans accents, tri par nom', () => {
    expect(L.chantiersAffiches(liste, false, '').map((c) => c.id)).toEqual(['c', 'a']);
    expect(L.chantiersAffiches(liste, true, '').map((c) => c.id)).toEqual(['b']);
    expect(L.chantiersAffiches(liste, false, 'zebre').map((c) => c.id)).toEqual(['a']);
  });
  test('lireVueChantiers : seul « liste » se retient', () => {
    expect(L.lireVueChantiers('liste')).toBe('liste');
    expect(L.lireVueChantiers('archives')).toBe('kanban');
    expect(L.lireVueChantiers(null)).toBe('kanban');
  });
  test('chantiersDeVue et regrouperParStatut : quatre colonnes, archivés exclus', () => {
    expect(L.chantiersDeVue(liste, 'archives').length).toBe(1);
    expect(L.chantiersDeVue(liste, 'kanban').length).toBe(2);
    const g = L.regrouperParStatut(liste);
    expect(Object.keys(g)).toEqual(['en_preparation', 'en_cours', 'termine', 'suspendu']);
    expect(g.en_cours.map((c) => c.id)).toEqual(['a']);
    expect(g.suspendu).toEqual([]);
  });
  test('totalBudget : arrondi, 0 ne compte pas, aucun = null', () => {
    expect(L.totalBudget([ch({ budget_ht: 0.1 }), ch({ budget_ht: 0.2 })])).toBe(0.3);
    expect(L.totalBudget([ch({ budget_ht: 0 }), ch({ budget_ht: null })])).toBeNull();
  });
  test('Q65-2b texteTeteColonne : « budget non renseigné » au lieu d’un « — » muet, colonne vide sans total', () => {
    expect(L.texteTeteColonne(0, null)).toBe('0 chantier');
    expect(L.texteTeteColonne(1, null)).toBe('1 chantier · budget non renseigné');
    expect(L.texteTeteColonne(2, 100)).toMatch(/^2 chantiers · 100,00/);
  });
  test('compteur et actions du menu', () => {
    expect(L.texteCompteurChantiers(13, 13, false)).toBe('13 chantiers');
    expect(L.texteCompteurChantiers(13, 2, false)).toBe('2 sur 13 chantiers');
    expect(L.texteCompteurChantiers(2, 2, true)).toBe('2 chantiers archivés');
    expect(L.texteCompteurChantiers(1, 1, true)).toBe('1 chantier archivé');
    expect(L.actionsChantier(ch())).toEqual(['modifier', 'archiver']);
    expect(L.actionsChantier(ch({ archive: true }))).toEqual(['desarchiver']);
    expect(L.actionArchivageChantier(ch())).toEqual({ libelle: 'Archiver', archive: true });
    expect(L.actionArchivageChantier(ch({ archive: true }))).toEqual({ libelle: 'Désarchiver', archive: false });
  });
});

describe('filtres et tri', () => {
  const liste = [ch({ id: 'a', nom: 'B', client: 'Martin', statut: 'termine' }), ch({ id: 'b', nom: 'A', client: null, statut: 'en_cours' }), ch({ id: 'c', nom: 'C', client: 'Martin', statut: 'en_cours' })];
  test('filtrerChantiers : statut, client, recherche', () => {
    expect(L.filtrerChantiers(liste, { recherche: '', statuts: ['en_cours'], client: '' }).map((c) => c.id)).toEqual(['b', 'c']);
    expect(L.filtrerChantiers(liste, { recherche: '', statuts: [], client: 'mart' }).map((c) => c.id)).toEqual(['a', 'c']);
    expect(L.filtrerChantiers(liste, { recherche: 'A', statuts: [], client: '' }).length).toBeTruthy();
  });
  test('compte de filtres, pastilles, retrait', () => {
    const c = { recherche: '', statuts: ['termine'], client: 'Martin' };
    expect(L.nombreFiltresChantiers(c)).toBe(2);
    expect(L.criteresChantiersActifs(L.CRITERES_CHANTIERS_VIDES)).toBe(false);
    expect(L.criteresChantiersActifs({ ...L.CRITERES_CHANTIERS_VIDES, recherche: 'x' })).toBe(true);
    const p = L.pastillesChantiers(c);
    // A39 : les pastilles suivent l'ordre des colonnes (Client est sous la colonne Chantier, avant Statut).
    expect(p.map((x) => x.libelle)).toEqual(['Client : Martin', 'Statut : Terminé']);
    expect(L.retirerCritereChantier(c, p[1])).toEqual({ recherche: '', statuts: [], client: 'Martin' });
    expect(L.retirerCritereChantier(c, p[0])).toEqual({ recherche: '', statuts: ['termine'], client: '' });
  });
  test('A39-2-2 un filtre par colonne : code et chantier (contient), budget et part du budget (de … à …), début et fin prévue (du … au …), bornes comprises', () => {
    const l = [
      ch({ id: 'a', code: 'CH-1', nom: 'Villa Dupont', budget_ht: 100, date_debut: '2026-03-01', date_fin_prevue: '2026-09-30' }),
      ch({ id: 'b', code: 'CH-2', nom: 'Résidence Les Pins', adresse: '', budget_ht: 0, date_debut: '2026-05-10', date_fin_prevue: null }),
      ch({ id: 'c', code: 'XY-3', nom: 'Hangar', adresse: '', budget_ht: 250, date_debut: null, date_fin_prevue: '2026-12-01' }),
    ];
    const ids = (c, contexte) => L.filtrerChantiers(l, { ...L.CRITERES_CHANTIERS_VIDES, ...c }, contexte).map((x) => x.id);
    expect(ids({ code: 'ch-' })).toEqual(['a', 'b']);
    expect(ids({ nom: 'residence' })).toEqual(['b']);
    expect(ids({ nom: 'vinon' })).toEqual(['a']); // la ville affichée (« Nom · Ville ») compte
    expect(ids({ budgetDe: '100' })).toEqual(['a', 'c']); // budget à 0 = pas de budget : ne passe pas
    expect(ids({ budgetDe: '100', budgetA: '100' })).toEqual(['a']);
    expect(ids({ debutDu: '2026-03-01', debutAu: '2026-04-30' })).toEqual(['a']);
    expect(ids({ finAu: '2026-10-01' })).toEqual(['a']);
    const part = (x) => ({ a: 42.5, b: null, c: 95 })[x.id];
    expect(ids({ partDe: '90' }, { part })).toEqual(['c']);
    expect(ids({ partA: '50' }, { part })).toEqual(['a']);
    expect(ids({ partA: '50' })).toEqual([]); // chiffres illisibles : rien ne passe un filtre « Part du budget »
    const c = { ...L.CRITERES_CHANTIERS_VIDES, code: 'CH', budgetDe: '100,5', partA: '50', finDu: '2026-01-01' };
    expect(L.nombreFiltresChantiers(c)).toBe(4);
    expect(L.pastillesChantiers(c).map((x) => x.libelle.replace(/[  ]/g, ' '))).toEqual(['Code contient « CH »', 'Budget à partir de 100,50 €', 'Part du budget jusqu’à 50 %', 'Fin prévue depuis le 01/01/2026']);
    for (const col of ['code', 'budget', 'part', 'fin']) expect(L.colonneFiltreeChantier(c, col)).toBe(true);
    for (const col of ['nom', 'statut', 'debut']) expect(L.colonneFiltreeChantier(c, col)).toBe(false);
    expect(L.colonneFiltreeChantier({ ...L.CRITERES_CHANTIERS_VIDES, client: 'x' }, 'nom')).toBe(true); // Client est sous la colonne Chantier
    expect(L.pastillesChantiers(c).reduce((x, p) => L.retirerCritereChantier(x, p), c)).toEqual(L.CRITERES_CHANTIERS_VIDES);
    expect(L.nombreFiltresChantiers({ recherche: '', statuts: [], client: '' })).toBe(0); // ancienne forme des critères : rien ne casse
  });
  test('A39-2-3 chaque colonne se trie ; un second clic sur la même colonne inverse le sens ; « Part du budget » reste hors du menu', () => {
    expect(L.triApresClicColonneChantier({ critere: 'nom', sens: 'asc' }, 'nom')).toEqual({ critere: 'nom', sens: 'desc' });
    expect(L.triApresClicColonneChantier({ critere: 'nom', sens: 'desc' }, 'budget')).toEqual({ critere: 'budget', sens: 'desc' });
    expect(L.triApresClicColonneChantier({ critere: 'nom', sens: 'asc' }, 'code')).toEqual({ critere: 'code', sens: 'asc' });
    for (const col of ['code', 'nom', 'statut', 'budget', 'part', 'debut', 'fin']) expect(L.CRITERES_TRI_CHANTIERS.some((c) => c.id === col)).toBe(true);
    expect(L.CRITERES_TRI_CHANTIERS.find((c) => c.id === 'part').menu).toBe(false);
    const l = [ch({ id: 'a' }), ch({ id: 'b' }), ch({ id: 'c' })];
    const part = (x) => ({ a: 10, b: null, c: 80 })[x.id];
    expect(L.trierChantiers(l, { critere: 'part', sens: 'desc' }, { part }).map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(L.trierChantiers(l, { critere: 'part', sens: 'asc' }, { part }).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(L.lireTriChantiers('part:desc')).toEqual({ critere: 'part', sens: 'desc' });
  });
  test('lireTriChantiers', () => {
    expect(L.lireTriChantiers('budget:desc')).toEqual({ critere: 'budget', sens: 'desc' });
    expect(L.lireTriChantiers('zzz:asc')).toEqual(L.TRI_CHANTIERS_DEFAUT);
    expect(L.lireTriChantiers(null)).toEqual(L.TRI_CHANTIERS_DEFAUT);
    expect(L.lireTriChantiers('nom:bof')).toEqual(L.TRI_CHANTIERS_DEFAUT);
  });
  test('trierChantiers : nom, statut dans l’ordre métier, code avec nombres, vides en dernier dans les deux sens', () => {
    const ids = (l) => l.map((c) => c.id);
    expect(ids(L.trierChantiers(liste, { critere: 'nom', sens: 'asc' }))).toEqual(['b', 'a', 'c']);
    expect(ids(L.trierChantiers(liste, { critere: 'nom', sens: 'desc' }))).toEqual(['c', 'a', 'b']);
    expect(ids(L.trierChantiers(liste, { critere: 'statut', sens: 'asc' }))).toEqual(['b', 'c', 'a']);
    const codes = [ch({ id: '10', code: 'CH-10' }), ch({ id: '2', code: 'CH-2' }), ch({ id: 'v', code: '' })];
    expect(ids(L.trierChantiers(codes, { critere: 'code', sens: 'asc' }))).toEqual(['2', '10', 'v']);
    expect(ids(L.trierChantiers(codes, { critere: 'code', sens: 'desc' }))).toEqual(['10', '2', 'v']);
    const bud = [ch({ id: 'p', budget_ht: 5 }), ch({ id: 'z', budget_ht: 0 }), ch({ id: 'g', budget_ht: 50 })];
    expect(ids(L.trierChantiers(bud, { critere: 'budget', sens: 'desc' }))).toEqual(['g', 'p', 'z']);
    expect(ids(L.trierChantiers(bud, { critere: 'budget', sens: 'asc' }))).toEqual(['p', 'g', 'z']);
  });
});

describe('archivage', () => {
  test('textes', () => {
    const t = L.textesArchivage('Villa');
    expect(t.titre).toBe('Archiver ce chantier ?');
    expect(t.message).toMatch(/« Villa » ira dans les archives/);
    expect(L.textesArchivage('').message).toMatch(/^Il ira/);
  });
  test('archiverPuisRelire : succès annulable, relecture toujours faite', async () => {
    const relire = espion();
    expect(await L.archiverPuisRelire(async () => {}, relire)).toEqual({ ok: true, annulable: true });
    expect(relire).toHaveBeenCalledTimes(1);
  });
  test('archiverPuisRelire : refus du serveur, message gardé tel quel', async () => {
    const relire = espion();
    const r = await L.archiverPuisRelire(async () => { throw new Error('Refusé par le serveur'); }, relire);
    expect(r).toEqual({ ok: false, message: 'Refusé par le serveur' });
    expect(relire).toHaveBeenCalledTimes(1);
    const r2 = await L.archiverPuisRelire(async () => { throw 'x'; }, relire);
    expect(r2.message).toBe(L.MESSAGE_ERREUR_PAR_DEFAUT);
  });
  test('annulerArchivage', async () => {
    const relire = espion();
    expect(await L.annulerArchivage(async () => {}, relire)).toEqual({ ok: true });
    const r = await L.annulerArchivage(async () => { throw new Error('non'); }, relire);
    expect(r).toEqual({ ok: false, message: 'Impossible d’annuler : non' });
    expect(relire).toHaveBeenCalledTimes(1);
  });
});

describe('chiffres du budget', () => {
  const ligne = { chantier_id: 'c1', budget_ht: 1000, budget_renseigne: true, accepte_ht: 400, en_attente_ht: 100, reste_ht: 600, pct_budget_consomme: 40, niveau: 'ok' };
  test('niveau et pourcentage', () => {
    expect(L.libelleNiveau('depasse')).toBe('Budget dépassé');
    expect(L.libelleNiveau('inconnu')).toBe('');
    expect(L.textePourcentage(42.5)).toBe('42,5 %');
    expect(L.textePourcentage(null)).toBe('Pas disponible pour l’instant'); // Q65 : plus de « — » muet
    expect(L.textePourcentage(Number.NaN)).toBe('Pas disponible pour l’instant');
  });
  test('indexerChiffres ignore les lignes sans identifiant', () => {
    const m = L.indexerChiffres([ligne, { budget_ht: 1 }, null]);
    expect(m.size).toBe(1);
    expect(m.get('c1').accepte_ht).toBe(400);
    expect(L.indexerChiffres(undefined).size).toBe(0);
  });
  test('Q65-2a lignesChiffres : budget non renseigné = chaque ligne dit pourquoi (règle du 01/12/2026), pas de « 0 % »', () => {
    expect(L.lignesChiffres(null)).toBeNull();
    const sans = L.lignesChiffres({ ...ligne, budget_renseigne: false, budget_ht: 0, reste_ht: 0, pct_budget_consomme: null });
    expect(sans.map((x) => x.id)).toEqual(['budget', 'accepte', 'attente', 'reste', 'pct']); // aucune ligne ne disparaît
    expect(sans.find((x) => x.id === 'budget').valeur).toBe('Budget non renseigné');
    expect(sans.find((x) => x.id === 'reste').valeur).toBe('non calculable sans budget');
    expect(sans.find((x) => x.id === 'pct').valeur).toBe('non calculable sans budget');
    // Un nombre que la base ne donne pas : « Pas disponible pour l'instant » (Q65, relecture Fable de la PR 894).
    const trous = L.lignesChiffres({ ...ligne, accepte_ht: null, en_attente_ht: undefined, pct_budget_consomme: null });
    expect(trous.find((x) => x.id === 'accepte').valeur).toBe('Pas disponible pour l’instant');
    expect(trous.find((x) => x.id === 'attente').valeur).toBe('Pas disponible pour l’instant');
    expect(trous.find((x) => x.id === 'pct').valeur).toBe('Pas disponible pour l’instant');
    expect(L.lignesChiffres(ligne).find((x) => x.id === 'pct').valeur).toBe('40 %');
  });
  // N3-A (règle du 02/12/2026) : la vue montre « – » suivi du ⓘ ; `manque` porte le texte de la bulle (null quand la valeur est là).
  test('M6 lignesChiffres : chaque ligne sans valeur porte sa bulle (`manque`), une ligne avec valeur n’en a pas ; ligne de chiffres absente : cinq lignes « pas disponible »', () => {
    expect(L.lignesChiffres(ligne).map((x) => x.manque)).toEqual([null, null, null, null, null]);
    const sans = L.lignesChiffres({ ...ligne, budget_renseigne: false, budget_ht: 0, reste_ht: 0, pct_budget_consomme: null });
    expect(sans.map((x) => [x.id, x.manque])).toEqual([
      // Reste f de la PR 909 : dans la fenêtre, on est déjà dans la fiche : la bulle montre « le champ ci-dessous ».
      ['budget', 'Budget non renseigné : saisis-le dans le champ ci-dessous.'], ['accepte', null], ['attente', null],
      ['reste', 'Non calculable sans budget : saisis le budget dans le champ ci-dessous.'], ['pct', 'Non calculable sans budget : saisis le budget dans le champ ci-dessous.']]);
    expect(sans.some((x) => /fiche du chantier/.test(x.manque ?? ''))).toBe(false);
    const trous = L.lignesChiffres({ ...ligne, accepte_ht: null, pct_budget_consomme: null });
    const PAS_DISPO = 'Pas disponible pour l’instant : les chiffres de ce chantier n’ont pas pu être lus. Réessaie plus tard.';
    expect(trous.filter((x) => x.manque).map((x) => [x.id, x.manque])).toEqual([['accepte', PAS_DISPO], ['pct', PAS_DISPO]]);
    const absentes = L.lignesChiffresAbsentes();
    expect(absentes.map((x) => x.libelle)).toEqual(['Budget HT', 'Compté HT', 'En attente HT', 'Reste HT', 'Part du budget']);
    expect(absentes.every((x) => x.manque === PAS_DISPO)).toBe(true);
    for (const bulle of Object.values(L.BULLES_CHANTIER)) expect(bulle).toMatch(/^[A-ZÉ].+ : .+\.$/); // une bulle dit pourquoi, puis quoi faire
  });
  test('largeurBarre : bornée à 0-100, aucune sans budget', () => {
    expect(L.largeurBarre(ligne)).toBe(40);
    expect(L.largeurBarre({ ...ligne, pct_budget_consomme: 140 })).toBe(100);
    expect(L.largeurBarre({ ...ligne, pct_budget_consomme: -3 })).toBe(0);
    expect(L.largeurBarre({ ...ligne, budget_renseigne: false })).toBeNull();
    expect(L.largeurBarre(undefined)).toBeNull();
  });
});

describe('favoris', () => {
  test('favorisDeChantiers : seulement le genre chantier avec une clé texte', () => {
    const r = [{ genre: 'chantier', cle: 'c1' }, { genre: 'entreprise', cle: 'e1' }, { genre: 'chantier', cle: '' }, null, { genre: 'chantier', cle: 5 }];
    expect(F.favorisDeChantiers(r)).toEqual([{ genre: 'chantier', cle: 'c1' }]);
    expect(F.favorisDeChantiers({})).toEqual([]);
  });
  test('libellé de l’étoile = l’action du prochain clic', () => {
    expect(F.libelleEtoile(false)).toBe('Mettre en favori');
    expect(F.libelleEtoile(true)).toBe('Retirer des favoris');
  });
  test('basculer : étoile tout de suite, réponse du serveur fixe la clé', async () => {
    const m = F.creerMagasinFavoris(async () => true);
    const vus = [];
    m.abonner(() => vus.push(m.est('chantier', 'c1')));
    await m.basculer('chantier', 'c1');
    expect(vus[0]).toBe(true);
    expect(m.est('chantier', 'c1')).toBe(true);
  });
  test('basculer : un échec n’annule que sa clé et dit pourquoi', async () => {
    const m = F.creerMagasinFavoris(async (g, c) => { if (c === 'c2') throw new Error('x'); return true; });
    m.charger([{ genre: 'chantier', cle: 'c2' }]);
    await m.basculer('chantier', 'c1');
    await m.basculer('chantier', 'c2');
    expect(m.est('chantier', 'c1')).toBe(true);
    expect(m.est('chantier', 'c2')).toBe(true);
    expect(m.lireErreur().message).toBe(F.MESSAGE_ERREUR_FAVORI);
    m.effacerErreur();
    expect(m.lireErreur()).toBeNull();
  });
  test('charger n’écrase pas une clé dont le clic attend sa réponse', async () => {
    let fin; const attente = new Promise((r) => { fin = r; });
    const m = F.creerMagasinFavoris(() => attente);
    const p = m.basculer('chantier', 'c1');
    m.charger([]);
    expect(m.est('chantier', 'c1')).toBe(true);
    fin(true); await p;
    expect(m.est('chantier', 'c1')).toBe(true);
  });
  test('se désabonner', async () => {
    const m = F.creerMagasinFavoris(async () => true);
    const f = espion();
    const quitter = m.abonner(f);
    quitter();
    await m.basculer('chantier', 'c1');
    expect(f).toHaveBeenCalledTimes(0);
  });
});

describe('export CSV', () => {
  test('cellules : formules protégées, guillemets doublés, nombres à virgule', () => {
    expect(C.protegerFormule('=SOMME(A1)')).toBe('\'=SOMME(A1)');
    expect(C.protegerFormule('-5')).toBe('\'-5');
    expect(C.protegerFormule('Dupont')).toBe('Dupont');
    expect(C.formaterCellule('a;b')).toBe('"a;b"');
    expect(C.formaterCellule('dit "oui"')).toBe('"dit ""oui"""');
    expect(C.formaterCellule(-100)).toBe('-100,00');
    expect(C.formaterCellule(null)).toBe('');
    expect(C.formaterCellule(Number.NaN)).toBe('');
  });
  test('chantiersCsv : BOM, en-têtes, une ligne par chantier, fin de ligne Windows', () => {
    const t = C.chantiersCsv([ch({ adresse: 'rue; X', archive: true }), ch({ id: 'c2', code: null, client: null, budget_ht: null, date_debut: null, date_fin_prevue: null })]);
    expect(t.startsWith(C.BOM + 'Code;Nom;Client;Statut;Budget HT')).toBe(true);
    const lignes = t.split('\r\n');
    expect(lignes.length).toBe(4);
    expect(lignes[0].endsWith(';Archivé;Remarque')).toBe(true);
    expect(lignes[1]).toBe('CH-1;Villa Dupont;Dupont;En cours;12500,50;01/03/2026;30/09/2026;;"rue; X";Oui;');
    expect(lignes[2]).toBe(';Villa Dupont;;En cours;;;;;12 rue des Lilas, 83560 Vinon-sur-Verdon;Non;"Code non renseigné ; Budget non renseigné ; Date de début non renseignée ; Date de fin prévue non renseignée"');
  });
  // N3-A, cas 3 tranché par Jérôme (02/12/2026) : dans un fichier, la colonne de chiffres ou de dates reste VIDE et UNE colonne « Remarque », à la fin, dit pourquoi.
  test('M3x export des chantiers : colonnes de chiffres vides quand la valeur manque, la raison en toutes lettres dans « Remarque » (dernière colonne), jamais de texte dans « Budget HT »', () => {
    expect(C.ENTETES_CHANTIERS.at(-1)).toBe('Remarque');
    expect(C.ENTETES_CHANTIERS.filter((e) => e === 'Remarque').length).toBe(1);
    expect(C.remarqueChantier(ch())).toBe('');
    expect(C.remarqueChantier(ch({ budget_ht: 0 }))).toBe('Budget non renseigné'); // 0 = pas de budget, comme à l'écran
    expect(C.remarqueChantier(ch({ date_fin_reelle: null }))).toBe(''); // pas terminé : la date de fin réelle vide n'est pas un manque
    const ligne = C.chantiersCsv([ch({ budget_ht: 0, date_debut: null })]).split('\r\n')[1];
    // La remarque contient « ; » (le séparateur) : elle est entre guillemets, à la fin de la ligne ; les colonnes d'avant se lisent en coupant sur « ; ».
    expect(ligne.endsWith(';Non;"Budget non renseigné ; Date de début non renseignée"')).toBe(true);
    const cellules = ligne.split(';');
    const col = (nom) => cellules[C.ENTETES_CHANTIERS.indexOf(nom)];
    expect([col('Budget HT'), col('Date de début'), col('Date de fin prévue')]).toEqual(['', '', '30/09/2026']);
  });
  // Reste a de la PR 909 : une raison vide ne lève plus d'erreur en production (l'écran ne casse pas) ; repli sur « Raison non précisée. » + console.error.
  // Le repli lui-même est joué dans un vrai navigateur (tests/e2e/achatschantiers.spec.js, « R-a ») ; ici, le verrou sur le code et sur les appels du dépôt.
  test('M2 valeurManquante sans raison : repli « Raison non précisée. » et erreur dans la console, jamais d’exception ni de tiret seul ; aucun appel du dépôt ne passe une raison vide en dur', async () => {
    const { RAISON_NON_PRECISEE } = await import('../js/os/ui.js');
    expect(RAISON_NON_PRECISEE).toBe('Raison non précisée.');
    const ui = readFileSync(new URL('../js/os/ui.js', import.meta.url), 'utf8');
    const corps = ui.slice(ui.indexOf('export function valeurManquante('), ui.indexOf('\n}\n', ui.indexOf('export function valeurManquante(')));
    expect(corps.includes('throw')).toBe(false);
    expect(corps.includes('console.error(')).toBe(true);
    expect(corps.includes('raison = RAISON_NON_PRECISEE')).toBe(true);
    expect(corps.includes('iconeInfo(raison, nom)')).toBe(true); // le ⓘ est toujours là : jamais un tiret seul
    // Aucun appel du dépôt avec une raison vide écrite en dur ('' , "", ``, null, undefined), ni sans argument.
    const fichiers = [];
    const parcourir = (dossier) => { for (const e of readdirSync(dossier, { withFileTypes: true })) { const p = `${dossier}/${e.name}`; if (e.isDirectory()) parcourir(p); else if (p.endsWith('.js')) fichiers.push(p); } };
    parcourir(fileURLToPath(new URL('../js', import.meta.url)));
    let appels = 0;
    for (const f of fichiers) {
      const code = readFileSync(f, 'utf8');
      appels += (code.match(/valeurManquante\(/g) ?? []).length;
      expect(/valeurManquante\(\s*(?:''|""|``|null|undefined)?\s*[,)]/.test(code), `${f} : valeurManquante appelé avec une raison vide en dur`).toBe(false);
    }
    expect(appels > 5).toBe(true);
  });
  test('M11 la règle du 02/12/2026 (« – » suivi d’un ⓘ) est écrite dans docs/consignes-ui.md, avec le composant et les exceptions tranchées', () => {
    const doc = readFileSync(new URL('../docs/consignes-ui.md', import.meta.url), 'utf8');
    for (const phrase of ['« – » suivi d’un ⓘ', "`valeurManquante(pourquoi, nom)`", 'jamais de phrase dans la case', 'La ligne reste visible', 'colonne « Remarque »', '« Libellé : – ⓘ »', 'toujours en bas']) expect(doc.includes(phrase), phrase).toBe(true);
    expect(readFileSync(new URL('../wiki/consignes-ui.html', import.meta.url), 'utf8').includes('valeurManquante')).toBe(true); // wiki régénéré
  });
  test('M12 verrou : l’écran et la fenêtre des chantiers ne rendent plus une raison écrite dans une case, ni un tiret seul (liste blanche : le fichier d’export et la tête de colonne)', () => {
    const ecran = readFileSync(new URL('../js/modules/achatschantiers/ecran.js', import.meta.url), 'utf8');
    const fenetre = readFileSync(new URL('../js/modules/achatscommun/fenetre-chantier.js', import.meta.url), 'utf8');
    // Les textes « phrase » n'entrent plus dans l'écran (ils restent dans logique.js pour la tête de colonne du Kanban et dans export-csv.js pour la colonne « Remarque »).
    for (const nom of ['TEXTE_SANS_BUDGET', 'TEXTE_SANS_BUDGET_CALCUL', 'TEXTE_DATES_VIDES', 'TEXTE_DATE_VIDE', 'TEXTE_CODE_VIDE']) {
      expect(new RegExp(`\\b${nom}\\b`).test(ecran), `ecran.js : ${nom}`).toBe(false);
      expect(new RegExp(`\\b${nom}\\b`).test(fenetre), `fenetre.js : ${nom}`).toBe(false);
    }
    // TEXTE_PAS_DISPONIBLE ne sert plus qu'à reconnaître le cas (jamais rendu dans une case).
    expect(ecran.match(/TEXTE_PAS_DISPONIBLE/g).length).toBe(4);
    expect(/h\([^\n]*TEXTE_PAS_DISPONIBLE\.toLowerCase/.test(ecran)).toBe(false);
    for (const [nom, source] of [['ecran.js', ecran], ['fenetre.js', fenetre]]) {
      const code = source.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(/non renseign|non calculable|Aucune facture n’est encore rattachée/i.test(code), `${nom} : une phrase de donnée manquante est encore écrite dans le code`).toBe(false);
      expect(/'[—–]'/.test(code), `${nom} : un tiret seul (utiliser valeurManquante)`).toBe(false);
      expect(code.includes('valeurManquante('), nom).toBe(true);
    }
    expect(fenetre.includes('lignesChiffresAbsentes()')).toBe(true); // le bloc des chiffres ne disparaît plus quand la lecture a réussi
  });
  test('nom du fichier', () => {
    expect(C.nomFichierExport('2026-11-24')).toBe('chantiers-2026-11-24.csv');
  });
});

describe('données (faux réseau)', () => {
  const faux = () => {
    const client = { lire: espion(async () => ({ lignes: [ch()], tronque: false, message: '' })), appeler: espion(async () => []) };
    const actions = { appelerActionMetier: espion(async () => ({ ok: true })) };
    return { client, actions, d: creerDonnees({ client, actions }) };
  };
  test('lecture : table et colonnes nommées, tri obligatoire', async () => {
    const { client, d } = faux();
    const r = await d.chargerChantiers();
    expect(r.chantiers.length).toBe(1);
    expect(client.lire.appels[0]).toEqual([TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['nom', 'id'] }]);
    expect(COLONNES_CHANTIERS).not.toContain('*');
  });
  test('chiffres : lus dans la vue, indexés', async () => {
    const client = { lire: espion(async () => ({ lignes: [{ chantier_id: 'c1', budget_ht: 5 }], tronque: true, message: 'Plafond' })), appeler: espion() };
    const d = creerDonnees({ client, actions: {} });
    const r = await d.chargerChiffres();
    expect(client.lire.appels[0][0]).toBe(VUE_CHIFFRES);
    expect(r.chiffres.get('c1').budget_ht).toBe(5);
    expect(r.tronque).toBe(true);
    expect(r.message).toBe('Plafond');
  });
  test('favoris : par les deux fonctions de la base', async () => {
    const client = { lire: espion(), appeler: espion(async (nom) => (nom === 'lister_favoris_os' ? [{ genre: 'chantier', cle: 'c1' }, { genre: 'agence', cle: 'a' }] : true)) };
    const d = creerDonnees({ client, actions: {} });
    expect(await d.chargerFavoris()).toEqual([{ genre: 'chantier', cle: 'c1' }]);
    expect(await d.basculerFavori('chantier', 'c1')).toBe(true);
    expect(client.appeler.appels[1]).toEqual(['basculer_favori_os', { p_genre: 'chantier', p_cle: 'c1' }]);
  });
  test('création : action métier avec le corps à plat', async () => {
    const { actions, d } = faux();
    await d.creerChantier(champs({ nom: 'Neuf', budget_ht: '100' }));
    expect(actions.appelerActionMetier.appels[0]).toEqual(['creer_chantier', { nom: 'Neuf', statut: 'en_preparation', budget_ht: 100 }]);
  });
  test('modification : rien changé = rien envoyé ; sinon seulement le changement', async () => {
    const { actions, d } = faux();
    const c = ch();
    expect(await d.enregistrerChantier(c, L.champsDepuis(c))).toBe(false);
    expect(actions.appelerActionMetier.appels.length).toBe(0);
    expect(await d.enregistrerChantier(c, { ...L.champsDepuis(c), nom: 'Autre' })).toBe(true);
    expect(actions.appelerActionMetier.appels[0]).toEqual(['modifier_chantier', { id: 'c1', champs: { nom: 'Autre' } }]);
  });
  test('archiver et désarchiver', async () => {
    const { actions, d } = faux();
    await d.archiver('c1');
    await d.desarchiver('c1');
    expect(actions.appelerActionMetier.appels[0]).toEqual(['modifier_chantier', { id: 'c1', champs: { archive: true } }]);
    expect(actions.appelerActionMetier.appels[1]).toEqual(['modifier_chantier', { id: 'c1', champs: { archive: false } }]);
  });
  test('client et actions peuvent être donnés sous forme de fonction (pris au moment de l’appel)', async () => {
    const client = { lire: async () => ({ lignes: [], tronque: false, message: '' }), appeler: async () => [] };
    const d = creerDonnees({ client: () => client, actions: () => ({}) });
    expect((await d.chargerChantiers()).chantiers).toEqual([]);
  });
});

describe('verrous du module', () => {
  test('aucun appel réseau ni adresse https dans les fichiers du module', () => {
    for (const f of ['logique', 'favoris', 'export-csv', 'donnees', 'composants', 'fenetre', 'ecran', 'export', 'index']) {
      const t = readFileSync(new URL(`../js/modules/achatschantiers/${f}.js`, import.meta.url), 'utf8');
      if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(t)) throw new Error(`réseau dans ${f}.js`);
      if (/https?:\/\//.test(t)) throw new Error(`adresse dans ${f}.js`);
    }
  });
});

test('fin prévue avant le début : refusée par la fenêtre et par le stylo ; des dates déjà inversées ne bloquent pas un autre champ', async () => {
  const M = await import('../js/modules/achatscommun/chantiers-logique.js');
  const base = { ...M.CHAMPS_VIDES, nom: 'Chantier A', date_debut: '2026-12-10', date_fin_prevue: '2026-12-01' };
  for (const creation of [true, false]) expect(M.verifierChantier(base, creation)).toBe(M.MESSAGE_DATES_INVERSEES);
  expect(M.verifierChantier({ ...base, date_fin_prevue: '2026-12-10' }, true)).toBe(null);
  const ancien = { nom: 'Chantier A', statut: 'en_cours', date_debut: '2026-12-10', date_fin_prevue: '2026-12-01' };
  expect(M.saisieChamp(ancien, { nom: 'Chantier B' }).probleme).toBe(null);
  expect(M.saisieChamp(ancien, { date_debut: '2026-12-05' }).probleme).toBe(M.MESSAGE_DATES_INVERSEES);
});
