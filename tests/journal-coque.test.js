// Journal commun dans la coque (11/11/2026) : l'écran et `executer` ont quitté js/modules/crm/ pour js/os/, sans changer les collections
// (crm_audit, crm_audit_avant) ni le format des lignes. `journal-donnees.js` importe Firebase depuis gstatic (inimportable par Node) : ce sont
// donc des tests de SOURCE ; le vrai lot (émulateur) est couvert par tests/e2e/journal-coque.spec.js. Le nom de chaque test commence par son numéro.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansCommentaires = (t) => t.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const occurrences = (texte, motif) => texte.split(motif).length - 1;
const donnees = lire('js/os/journal-donnees.js');
const code = sansCommentaires(donnees);
/** Fichiers .js d'un dossier, récursivement. */
function fichiers(dossier) {
  return readdirSync(join(RACINE, dossier)).flatMap((n) => {
    const c = `${dossier}/${n}`;
    return statSync(join(RACINE, c)).isDirectory() ? fichiers(c) : c.endsWith('.js') ? [c] : [];
  });
}

describe('journal commun : écriture (A1, A2)', () => {
  test('A1 executer de la coque : un seul lot par tranche, la donnée + sa ligne crm_audit + sa copie crm_audit_avant, mêmes règles pures qu’avant', () => {
    assert.match(code, /export async function executer\(ecritures, outil = 'ecran'\)/);
    assert.ok(code.includes('L.construireAudit(ecritures, avants,'), 'les lignes d’audit viennent de construireAudit (partagé avec le serveur MCP)');
    assert.ok(code.includes('L.ecrireParLots(ecritures.length, ACTIONS_PAR_LOT,'), 'écriture par lots, comme avant');
    // Trois lots dans le fichier : celui d'executer (un par tranche), celui de modifierAvecLigneJournal (27/11/2026, nom et logo d'une maison : la donnée, sa ligne
    // et sa copie dans le MÊME lot ; les règles refusent la modification sans sa ligne) et celui de remplacerAvecLigneJournal (30/11/2026, A7, identité légale :
    // le document entier, sa ligne et sa copie dans le MÊME lot). Aucun autre.
    assert.equal(occurrences(code, 'writeBatch(db)'), 3, 'un lot atomique par tranche (executer) + un lot pour modifierAvecLigneJournal + un lot pour remplacerAvecLigneJournal');
    assert.equal(occurrences(code, 'lot.commit()'), 3);
    assert.match(code, /export async function remplacerAvecLigneJournal\(\{ ref, donnees, idLigne, ligne, copie \}\) \{\s+const lot = writeBatch\(db\);\s+lot\.set\(ref, donnees\);\s+lot\.set\(doc\(db, chemin\('crm_audit'\), idLigne\), \{ \.\.\.ligne, date: serverTimestamp\(\) \}\);\s+lot\.set\(doc\(db, chemin\('crm_audit_avant'\), idLigne\), copie\);\s+await lot\.commit\(\);\s+\}/, 'identité légale : le document entier, sa ligne et sa copie dans le même lot');
    assert.match(code, /export async function modifierAvecLigneJournal\(\{ ref, patch, idLigne, ligne, copie \}\) \{\s+const lot = writeBatch\(db\);\s+lot\.update\(ref, patch\);\s+lot\.set\(doc\(db, chemin\('crm_audit'\), idLigne\), \{ \.\.\.ligne, date: serverTimestamp\(\) \}\);\s+lot\.set\(doc\(db, chemin\('crm_audit_avant'\), idLigne\), copie\);\s+await lot\.commit\(\);\s+\}/, 'la donnée, sa ligne et sa copie dans le même lot, création seulement dans le journal');
    assert.ok(/ecrireDansLot\(lot, ecritures\[k\]\);\s*audit\[k\]\.forEach\(\(a\) => ecrireDansLot\(lot, a\)\);/.test(code), 'la donnée et ses lignes d’audit entrent dans le MÊME lot');
    assert.ok(code.includes("chemin('crm_audit')") && code.includes("chemin('crm_audit_avant')"), 'collections inchangées');
    assert.doesNotMatch(code, /['"]journal_audit|['"]audit['"]/, 'aucun nouveau nom de collection');
    assert.equal(occurrences(code, 'export const ACTIONS_PAR_LOT = 130;'), 1);
  });
  test('A1 les écritures signent avec le compte du journal et horodatent avec l’heure du serveur', () => {
    assert.match(code, /for \(const champ of e\.horodater \|\| \[\]\) marques\[champ\] = serverTimestamp\(\);/);
    assert.match(code, /for \(const champ of e\.signer \|\| \[\]\) marques\[champ\] = compte\?\.email \|\| '';/);
    assert.ok(code.includes('acteur: compte?.email'));
  });
  test('A2 un lot suivant qui échoue laisse la ligne « Échec » du Journal (même texte, même statut qu’avant)', () => {
    assert.match(code, /action: 'echec', statut: 'echec'/);
    assert.ok(code.includes('Opération arrêtée en cours de route : ${faites} éléments sur ${ecritures.length} ont été traités. Recommence-la pour la terminer.'));
    assert.ok(code.includes('jeton: L.CANAL_ECRAN, via: L.CANAL_ECRAN'));
  });
  test('A1 executer refuse d’écrire quand le journal n’est pas démarré (aucune écriture sans compte)', () => {
    assert.ok(code.includes("throw new Error('Le journal n’est pas démarré.')"));
    assert.ok(code.indexOf('Le journal n’est pas démarré.') < code.indexOf('await lireAvants(ecritures)'), 'la vérification passe avant toute lecture ou écriture');
    assert.match(code, /export function demarrerJournal\(compteConnecte, base = ''\)/);
    assert.match(code, /export function arreterJournal\(\)/);
  });
  test('A1 deuxième base (clients) : le chemin vient de demarrerJournal(compte, base), jamais d’un nom de collection en dur', () => {
    assert.ok(code.includes('cheminBase = normaliserBase(base);'));
    assert.doesNotMatch(code, /\bcollection\(db,\s*(?!chemin\()\S/);
    assert.doesNotMatch(code, /\bdoc\(db,\s*(?!chemin\()\S/);
  });
  test('A1 lecture : tri sur le seul champ date, aucune condition (règle D4), copie avant/après lue par identifiant', () => {
    const debut = donnees.indexOf('export async function lireJournal');
    const bloc = donnees.slice(debut, donnees.indexOf('\n}\n', debut));
    assert.ok(debut > 0 && /orderBy\('date', 'desc'\)/.test(bloc));
    assert.doesNotMatch(bloc, /\bwhere\s*\(/);
    assert.match(donnees, /export async function lireCopieJournal\(idLigne\)/);
  });
});

describe('journal commun : branchement des modules (A1, A6)', () => {
  test('A6 le CRM ré-exporte executer, lireJournal et lireCopieJournal de la coque : plus aucune copie locale', () => {
    const crm = lire('js/modules/crm/donnees.js');
    assert.ok(crm.includes("import { executer, lireJournal, lireCopieJournal } from '../../os/journal-donnees.js';"));
    assert.ok(crm.includes('export { executer, lireJournal, lireCopieJournal };'));
    for (const n of ['function executer(', 'function ecrireDansLot(', 'function lireAvants(', 'const ACTIONS_PAR_LOT', 'function lireJournal(', 'function lireCopieJournal(', 'writeBatch(']) {
      assert.ok(!crm.includes(n), `crm/donnees.js ne contient plus ${n}`);
    }
    assert.equal(occurrences(sansCommentaires(crm), 'await executer('), 23, 'les 23 appels internes passent toujours par executer (dont « J’ai relancé » de l’Accueil)');
  });
  test('A6 Devis et Projets écrivent toujours par CRM.executer, donc par le même journal', () => {
    for (const f of ['js/modules/devis/donnees.js', 'js/modules/projets/donnees.js']) assert.ok(/CRM\.executer\(/.test(lire(f)), f);
  });
  test('A6 aucun autre fichier n’écrit dans crm_audit : la coque est la seule porte', () => {
    for (const f of fichiers('js')) {
      if (f === 'js/os/journal-donnees.js') continue;
      const t = sansCommentaires(lire(f));
      assert.ok(!/chemin\('crm_audit'\)|chemin\('crm_audit_avant'\)/.test(t), `${f} lit ou écrit le journal sans passer par js/os/journal-donnees.js`);
    }
  });
});

describe('journal commun : écran et routes (A3, A4, A5)', () => {
  test('A5 js/modules/crm/journal.js n’existe plus ; plus aucun import ne le cite', () => {
    assert.ok(!existsSync(join(RACINE, 'js/modules/crm/journal.js')));
    assert.ok(existsSync(join(RACINE, 'js/os/journal.js')));
    for (const f of fichiers('js')) assert.ok(!/modules\/crm\/journal/.test(lire(f)), f);
  });
  test('A5 oublierFiltresJournal est appelée à la déconnexion, chez Jérôme (main.js) et chez un client (espace.js), par le nouveau chemin', () => {
    for (const f of ['js/main.js', 'js/os/espace.js']) assert.match(lire(f), /import\('(\.\/os|\.)\/journal\.js'\)\.then\(\(m\) => m\.oublierFiltresJournal\(\)\)/, f);
    assert.match(lire('js/os/journal.js'), /export function oublierFiltresJournal\(\)/);
  });
  test('A1 la coque démarre le journal AVANT le socle et les modules, et l’arrête APRÈS eux (Jérôme et client)', () => {
    for (const f of ['js/main.js', 'js/os/espace-modules.js']) {
      const t = lire(f);
      assert.equal(occurrences(t, 'demarrerJournal('), 1, f);
      assert.equal(occurrences(t, 'arreterJournal()'), 1, f);
      assert.ok(t.indexOf('demarrerJournal(') < t.indexOf('demarrerSocle('), `${f} : le journal démarre avant le socle`);
      assert.ok(t.indexOf('demarrerSocle(') < t.indexOf('api.demarrer('), `${f} : le socle démarre avant les modules`);
      assert.ok(t.indexOf('arreterSocle()') < t.indexOf('arreterJournal()'), `${f} : le journal s’arrête après le socle`);
    }
    assert.match(lire('js/main.js'), /demarrerJournal\(compteDemarrage, ''\)/);
    assert.match(lire('js/os/espace-modules.js'), /demarrerJournal\(compte, base\)/);
  });
  test('A3 la route #/crm/journal est toujours servie par le module Affaires et affiche l’écran de la coque', () => {
    const index = (lire('js/modules/crm/index.js') + lire('js/modules/crm/ecrans.js'));
    assert.ok(index.includes("import { rendreJournal } from '../../os/journal.js';"));
    assert.match(index, /journal: \(conteneur\) => rendreJournal\(conteneur\)/);
  });
  test('A4 la route #/journal est servie par la coque (Jérôme, portail, client) sans passer par un module', () => {
    const main = lire('js/main.js');
    assert.match(main, /segs\[0\] === 'journal' && segs\.length === 1/);
    assert.match(main, /segs\[0\] !== 'reglages' && !\(segs\[0\] === 'journal' && segs\.length === 1\)/, 'le portail laisse passer la route journal comme Réglages');
    assert.ok(main.includes('rendreJournal(coquille.contenu)'));
    const espace = lire('js/os/espace-modules.js');
    assert.match(espace, /segs\[0\] === 'journal' && segs\.length === 1/);
    assert.ok(espace.indexOf("segs[0] === 'journal'") < espace.indexOf('ecranSocleDeRoute(segs)'), 'servie avant le socle et avant les modules');
    assert.ok(espace.includes("route === 'journal' ? route : routeModernisee(route)"), 'l’ancienne redirection journal -> automatisations ne touche plus la route seule');
  });
  test('A4 l’entrée « Voir le journal des modifications » apparaît dès qu’un module est actif et mène à #/journal (maison d’un client : titulaire seul, tests/maison-pages-techniques.test.js)', () => {
    const shell = lire('js/os/shell.js');
    assert.match(shell, /idsModules\.length && !\(racineDeJerome && pagesTechniquesCachees\(compte\)\) \? \[\{ libelle: 'Voir le journal des modifications', icone: 'history', action: allerDepuisMenu\('journal'\) \}\] : \[\]/);
    assert.ok(!shell.includes("allerDepuisMenu('crm/journal')"));
    assert.ok(!lire('js/modules/mcp/ecran.js').includes("lien('crm/journal')"));
    assert.ok(!lire('js/modules/mcp/ecran.js').includes("actifs.includes('affaires')"), 'le lien du Journal ne dépend plus du module Affaires');
    assert.equal(occurrences(lire('js/modules/mcp/ecran.js'), "lien('journal')"), 2);
  });
  test('A3 l’écran garde ses textes : journal vide, lecture impossible, chargement des lignes plus anciennes', () => {
    const t = lire('js/os/journal.js');
    assert.ok(t.includes('Le journal est vide : rien n’a encore été écrit.'));
    assert.ok(t.includes('Le journal n’a pas pu être lu. Vérifie ta connexion, puis clique sur « Actualiser ».'));
    assert.ok(t.includes('Charger les lignes plus anciennes'));
    assert.ok(t.includes("export function rendreJournal(conteneur)"));
  });
  test('A1 point d’accroche pour les modules : declarerLibellesJournal({ collection: [singulier, pluriel] }), sans que la coque connaisse un module', () => {
    const t = lire('js/os/journal.js');
    assert.match(t, /export function declarerLibellesJournal\(table\)/);
    assert.ok(!/reseauxsociaux|veille_/.test(t), 'aucun nom de module dans la coque');
  });
});

// ———————————————————— Limite 9 du mode SQL (30/11/2026) : sources du journal rangées ailleurs que dans Firestore (js/os/sources-journal.js, pur)
import { creerLecteurJournal, declarerSourceJournal, oublierSourcesJournal, sourcesJournal, msLigne } from '../js/os/sources-journal.js';
import { grouperJournal, filtrerJournal } from '../js/modules/crm/logique.js';

/** Fausse source paginée : `lignes` déjà triées du plus récent au plus ancien ; `panne` : lève à l'appel n°… */
function fausseSource(lignes, { panne = () => false } = {}) {
  const appels = [];
  return {
    appels,
    async lire({ curseur, taille }) {
      appels.push({ curseur, taille });
      if (panne(appels.length)) throw new Error('base injoignable');
      const debut = curseur ?? 0;
      const page = lignes.slice(debut, debut + taille);
      return { lignes: page, curseur: debut + page.length, fini: debut + page.length >= lignes.length };
    },
  };
}
const t = (minute) => new Date(Date.UTC(2026, 10, 29, 9, minute));
const fb = (n, minute, extra = {}) => ({ id: `fb-${n}`, operationId: `op-fb-${n}`, date: { seconds: t(minute).getTime() / 1000, nanoseconds: 0 }, via: 'ecran', acteur: 'lea@exemple.fr', collection: 'crm_affaires', action: 'modifier', ...extra });
const sq = (n, minute, extra = {}) => ({ id: `base-${n}`, operationId: `base-op-${n}`, date: t(minute), via: 'mcp', acteur: 'lea@exemple.fr', collection: 'articles_vente', action: 'modifier', copie: { avant: {}, apres: {} }, ...extra });

describe('journal : fusion des sources (limite 9)', () => {
  test('9-5 fusion et curseurs : Firebase et base mêlés dans l’ordre des dates, y compris après « Charger plus » ; chaque source garde son curseur', async () => {
    const firestore = fausseSource([fb(1, 59), fb(2, 50), fb(3, 40), fb(4, 30), fb(5, 20)]);
    const base = fausseSource([sq(1, 55), sq(2, 45), sq(3, 35), sq(4, 10)]);
    const lecteur = creerLecteurJournal({ lireFirestore: firestore.lire, autres: [{ nom: 'base', ...base }], taille: 2 });
    await lecteur.charger(true);
    // Firestore : 59, 50 ; base : 55, 45. Borne = max(50, 45) = 50 : la ligne de 45 attend (une ligne Firebase entre 50 et 45 n'est pas encore lue).
    const minutes = () => grouperJournal(lecteur.lignes()).map((o) => new Date(o.date).getUTCMinutes());
    assert.deepEqual(minutes(), [59, 55, 50]);
    assert.equal(lecteur.fini(), false);
    await lecteur.charger(false); // seule la source qui borne (Firestore) avance
    assert.deepEqual(firestore.appels.map((a) => a.curseur), [null, 2]);
    assert.deepEqual(base.appels.map((a) => a.curseur), [null]);
    assert.deepEqual(minutes(), [59, 55, 50, 45]); // Firestore : 40, 30 lus ; borne = max(30, 45) = 45
    await lecteur.charger(false);
    assert.deepEqual(base.appels.map((a) => a.curseur), [null, 2]);
    assert.deepEqual(minutes(), [59, 55, 50, 45, 40, 35, 30]);
    while (!lecteur.fini()) await lecteur.charger(false);
    assert.deepEqual(minutes(), [59, 55, 50, 45, 40, 35, 30, 20, 10]);
    assert.equal(lecteur.total(), 9);
    // les filtres (canal, depuis, texte) s'appliquent aux deux sources
    const ops = grouperJournal(lecteur.lignes());
    assert.deepEqual(filtrerJournal(ops, { canaux: ['mcp'] }).map((o) => o.operationId), ['base-op-1', 'base-op-2', 'base-op-3', 'base-op-4']);
    assert.deepEqual(filtrerJournal(ops, { canaux: ['ecran'] }).length, 5);
    assert.deepEqual(filtrerJournal(ops, { texte: 'articles_vente' }).length, 4);
    // Actualiser : tout recommence au début, chaque source depuis son premier curseur
    await lecteur.charger(true);
    assert.equal(firestore.appels.at(-1).curseur, null);
    assert.equal(base.appels.at(-1).curseur, null);
  });
  test('9-5 dates : Timestamp Firestore, Date, nombre et texte lus en millisecondes', () => {
    const ms = t(5).getTime();
    for (const date of [{ seconds: ms / 1000, nanoseconds: 0 }, { toMillis: () => ms }, new Date(ms), ms, new Date(ms).toISOString()]) assert.equal(msLigne({ date }), ms);
    assert.equal(msLigne({}), 0);
  });
  test('9-6 source en panne : les lignes de Firebase s’affichent quand même, avec l’avis de la source ; une panne de Firestore reste une erreur de l’écran', async () => {
    const firestore = fausseSource([fb(1, 59), fb(2, 50)]);
    const base = fausseSource([sq(1, 55)], { panne: () => true });
    const lecteur = creerLecteurJournal({ lireFirestore: firestore.lire, autres: [{ nom: 'base', ...base, avisErreur: 'Le journal du catalogue n’a pas pu être lu' }], taille: 5 });
    await lecteur.charger(true);
    assert.deepEqual(lecteur.lignes().map((l) => l.id), ['fb-1', 'fb-2']);
    assert.deepEqual(lecteur.avis(), ['Le journal du catalogue n’a pas pu être lu']);
    assert.equal(lecteur.fini(), true);
    // Actualiser retente la source
    await lecteur.charger(true);
    assert.equal(base.appels.length, 2);
    const enPanne = creerLecteurJournal({ lireFirestore: async () => { throw new Error('hors ligne'); }, autres: [{ nom: 'base', ...fausseSource([sq(1, 55)]) }] });
    await assert.rejects(enPanne.charger(true), /hors ligne/);
  });
  test('9-12 sans source déclarée : une seule lecture de Firestore par page, mêmes lignes, même curseur, même fin qu’avant', async () => {
    oublierSourcesJournal();
    assert.deepEqual(sourcesJournal(), []);
    const firestore = fausseSource([fb(1, 59), fb(2, 50), fb(3, 40)]);
    const lecteur = creerLecteurJournal({ lireFirestore: firestore.lire, taille: 2 });
    await lecteur.charger(true);
    assert.deepEqual(lecteur.lignes().map((l) => l.id), ['fb-1', 'fb-2'], 'rien n’est caché sans autre source');
    await lecteur.charger(false);
    assert.deepEqual(lecteur.lignes().map((l) => l.id), ['fb-1', 'fb-2', 'fb-3']);
    assert.equal(lecteur.fini(), true);
    assert.deepEqual(firestore.appels, [{ curseur: null, taille: 2 }, { curseur: 2, taille: 2 }]);
    assert.deepEqual(lecteur.avis(), []);
  });
  test('9-5 lignes() rend les lignes triées du plus récent au plus ancien, sources mêlées (sans dépendre du tri de l\'écran)', async () => {
    const lecteur = creerLecteurJournal({ lireFirestore: fausseSource([fb(1, 59), fb(2, 40)]).lire, autres: [{ nom: 'base', ...fausseSource([sq(1, 50), sq(2, 30)]) }], taille: 5 });
    await lecteur.charger(true);
    assert.deepEqual(lecteur.lignes().map((l) => l.id), ['fb-1', 'base-1', 'fb-2', 'base-2']);
  });
  test('9-12 déclaration : une source se déclare et se retire ; oublierFiltresJournal oublie aussi les sources (déconnexion) ; la coque ne cite aucun module', () => {
    const retirer = declarerSourceJournal('essai', { lire: async () => ({ lignes: [], fini: true }) });
    assert.deepEqual(sourcesJournal().map((s) => s.nom), ['essai']);
    retirer();
    assert.deepEqual(sourcesJournal(), []);
    assert.throws(() => declarerSourceJournal('', {}), /mal déclarée/);
    const ecran = lire('js/os/journal.js');
    assert.match(ecran, /export function oublierFiltresJournal\(\) \{ criteres = \{ \.\.\.CRITERES_VIDES \}; oublierSourcesJournal\(\); \}/);
    // Fable (PR 874) : à la déconnexion, les sources sont oubliées tout de suite (appel direct, pas dans un import() asynchrone).
    for (const f of ['js/main.js', 'js/os/espace.js']) {
      const t = lire(f);
      assert.match(t, /^import \{ oublierSourcesJournal \} from '\.\/(os\/)?sources-journal\.js';$/m, f);
      assert.match(t, /^\s+oublierSourcesJournal\(\); /m, f);
    }
    assert.match(ecran, /if \(ligne\.copie\) \{ remplir\(corps, tableauDifferences\(ligne\.copie\)\); return; \}/, 'une ligne qui porte sa copie ne lit pas Firestore');
    for (const f of ['js/os/sources-journal.js', 'js/os/journal.js']) assert.ok(!/devis|articles_vente|devisBase/.test(sansCommentaires(lire(f))), `${f} : aucun nom de module`);
  });
  test('9-12 mode Firebase : Devis ne déclare la source du journal que dans la branche « base » (demarrerCatalogueBase) et la retire à l’arrêt', () => {
    const d = lire('js/modules/devis/donnees.js');
    const corps = d.slice(d.indexOf('function demarrerCatalogueBase()'), d.indexOf('const viaBase'));
    assert.match(corps, /declarerJournalBase\(\);/);
    assert.equal(occurrences(sansCommentaires(d), 'declarerJournalBase();'), 1, 'un seul appel, dans la branche base');
    assert.match(d, /if \(sourceCatalogue\(\) === SOURCE_BASE\)[^\n]*demarrerCatalogueBase\(\)/);
    assert.match(d, /retraitJournalBase\?\.\(\);\s+retraitJournalBase = null;/);
  });
});
