// Vues des Factures, PR P3 : le menu et le chiffre du menu lisent la définition des vues (js/modules/achatsfactures/vues.js). Logique pure, sans serveur.
// Chaque test commence par le numéro de son critère d'acceptation (P3.1 à P3.8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blocsDuMenu } from '../js/os/registre.js';
import { VUE_A_VALIDER, VUES_FACTURES, VUE_PAR_DEFAUT, vueParId, appliquerVue, filtresBaseDeLaVue, vueDeAdresse, ANCIENNES_ADRESSES, vueDuCompteur } from '../js/modules/achatsfactures/vues.js';
import { criteresDuFiltre, filtreEncorePose, nombreAExaminer } from '../js/modules/achatsfactures/compteur-menu.js';
import { creerDonnees, TABLE_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { CRITERES_VIDES, filtrer } from '../js/modules/achatsfactures/logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const ACHATS = ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];
const entreesMenu = () => blocsDuMenu(ACHATS)[0].sections.flat();

/** Le contrôle du menu (P3.1) : renvoie la liste des écarts d'une entrée de menu qui porte `vue` avec la définition de la vue (vide = conforme). */
function controlerEntreeMenu(entree) {
  const v = vueParId(entree.vue);
  if (!v) return ['vue inconnue'];
  const ecarts = [];
  if (entree.libelle !== v.libelleMenu) ecarts.push('libellé');
  if ((entree.compteur?.cle ?? null) !== (v.compteur?.cle ?? null)) ecarts.push('compteur');
  if (vueDeAdresse(entree.chemin) !== entree.vue) ecarts.push('adresse');
  return ecarts;
}

// Un jeu de factures inventées.
const jeu = [
  { id: 'a1', statut: 'a_valider' },
  { id: 'a2', statut: 'a_valider' },
  { id: 'a3', statut: 'a_valider', test: true },
  { id: 'b1', statut: 'acceptee' },
  { id: 'b2', statut: 'acceptee', acceptee_malgre_alerte: true },
  { id: 'c1', statut: 'refusee' },
  { id: 'd1', statut: 'acceptee' },
  { id: 'd2', statut: 'refusee' },
];

/** Un faux client qui APPLIQUE les filtres eq, is et in. Base sans la vue 135 : la porte répond 404 `relation_inconnue` (seul cas, avec `lecture_refusee`, où le menu se replie). */
function clientQuiFiltre(lignes, tronque = false) {
  return { lire: async (table, { filtres = [] }) => {
    if (table === 'v_factures_avancement') throw Object.assign(new Error('Table ou vue inconnue.'), { statut: 404, codeServeur: 'relation_inconnue' });
    assert.equal(table, TABLE_FACTURES);
    const ok = (l) => filtres.every(([col, op, val]) => (op === 'eq' ? l[col] === val : op === 'is' ? (l[col] ?? null) === val : op === 'in' ? val.includes(l[col]) : false));
    return { lignes: lignes.filter(ok), tronque };
  } };
}

test('P3.1 chaque entrée de menu qui porte une vue a le libellé, le compteur et l’adresse de cette vue ; une entrée au mauvais libellé est refusée', () => {
  const avecVue = entreesMenu().filter((e) => e.vue);
  assert.deepEqual(avecVue.map((e) => e.vue), ['a-controler', 'toutes']);
  for (const e of avecVue) assert.deepEqual(controlerEntreeMenu(e), [], e.libelle);
  const fausse = { ...avecVue[0], libelle: 'Autre mot' };
  assert.deepEqual(controlerEntreeMenu(fausse), ['libellé']);
  assert.deepEqual(controlerEntreeMenu({ ...avecVue[0], compteur: undefined }), ['compteur']);
  assert.deepEqual(controlerEntreeMenu({ ...avecVue[1], chemin: 'achatsfactures/examiner/x' }), ['adresse']);
  assert.deepEqual(controlerEntreeMenu({ vue: 'zzz' }), ['vue inconnue']);
});

test('P3.2 toute vue à compteur est citée par une seule entrée du menu ; aucune clé du menu Factures n’est inconnue ; une vue sans compteur n’a pas de nombre au menu (D9)', () => {
  const entrees = entreesMenu().filter((e) => e.vue);
  for (const v of VUES_FACTURES.filter((x) => x.compteur)) {
    assert.equal(vueDuCompteur(v.compteur.cle), v);
    assert.equal(entrees.filter((e) => e.compteur?.cle === v.compteur.cle).length, 1, v.id);
  }
  for (const e of entrees.filter((x) => x.compteur)) assert.ok(vueDuCompteur(e.compteur.cle), e.compteur.cle);
  assert.equal(vueDuCompteur('achats.inconnu'), null);
  for (const e of entrees) if (!vueParId(e.vue).compteur) assert.equal(e.compteur, undefined, `${e.vue} : pas de nombre au menu`);
});

test('P3.3 le chiffre du menu = le nombre de lignes de la liste : base, menu et liste donnent 3 sur le même jeu', async () => {
  const vue = vueParId('a-controler');
  const base = await creerDonnees({ client: clientQuiFiltre(jeu), actions: {} }).compterFacturesAValider();
  const menu = nombreAExaminer(jeu, true);
  const liste = filtrer(appliquerVue(jeu, vue), CRITERES_VIDES).length;
  assert.equal(base, 3);
  assert.equal(menu, 3);
  assert.equal(liste, 3);
  assert.equal(nombreAExaminer(jeu, false), null, 'liste incomplète : null, jamais un faux nombre');
  assert.equal(await creerDonnees({ client: clientQuiFiltre(jeu, true), actions: {} }).compterFacturesAValider(), null, 'lecture tronquée : null');
  const pile = await creerDonnees({ client: clientQuiFiltre(jeu), actions: {} }).listerAValider();
  assert.deepEqual(pile.ids.sort(), ['a1', 'a2', 'a3']);
});

test('P3.4 une seule définition : plus de littéral « à valider » dans compteur-menu.js ni de filtre écrit en dur dans les deux fonctions de donnees.js', () => {
  assert.equal(sansComm(lire('js/modules/achatsfactures/compteur-menu.js')).includes("'a_valider'"), false);
  const d = sansComm(lire('js/modules/achatsfactures/donnees.js'));
  // PERF1 · P2 : le comptage vit dans compteur-menu.js (compterAExaminer), lu par l'écran ET par le serveur ; donnees.js le délègue.
  const c = sansComm(lire('js/modules/achatsfactures/compteur-menu.js'));
  const corpsDe = (texte, nom, fin) => { const debut = texte.indexOf(`async function ${nom}`); assert.ok(debut > 0, nom); return texte.slice(debut, texte.indexOf(fin, debut)); };
  for (const [nom, corps] of [['listerAValider', corpsDe(d, 'listerAValider', '\n  }')], ['compterAExaminer', corpsDe(c, 'compterAExaminer', '\n}')]]) {
    assert.equal(corps.includes("['statut', 'eq', 'a_valider']"), false, nom);
    assert.ok(corps.includes('filtresBaseDeLaVue'), nom);
  }
  assert.ok(corpsDe(d, 'compterFacturesAValider', '\n  }').includes('compterAExaminer('), 'compterFacturesAValider délègue à compterAExaminer');
  // 20/12/2026 : « Factures en cours » se lit sur l'avancement (la base ne sait pas la filtrer) ; la règle d'avant (« à valider ») vit à UN endroit, VUE_A_VALIDER.
  assert.equal(filtresBaseDeLaVue(vueParId('a-controler')), null);
  assert.deepEqual(filtresBaseDeLaVue(VUE_A_VALIDER), [['statut', 'eq', 'a_valider']]);
  assert.equal(vueParId('archivees'), null);
  assert.equal(filtresBaseDeLaVue(vueParId('acceptees-malgre-alerte')), null);
  assert.deepEqual(filtresBaseDeLaVue({ criteres: { statuts: ['acceptee', 'refusee'], malgreAlerte: null } }), [['statut', 'in', ['acceptee', 'refusee']]]);
  assert.equal(filtresBaseDeLaVue(null), null);
});

test('P3.5 compatibilité : criteresDuFiltre, filtreEncorePose et nombreAExaminer gardent leur comportement', () => {
  assert.deepEqual(criteresDuFiltre('a-examiner', CRITERES_VIDES), { ...CRITERES_VIDES, statuts: ['a_valider'] });
  assert.deepEqual(criteresDuFiltre('autre', CRITERES_VIDES), { ...CRITERES_VIDES });
  assert.equal(filtreEncorePose({ statuts: ['a_valider'] }), true);
  assert.equal(filtreEncorePose({ statuts: [] }), false);
  assert.equal(filtreEncorePose({ statuts: ['a_valider', 'acceptee'] }), false);
  assert.equal(filtreEncorePose({ statuts: ['acceptee'] }), false);
  assert.equal(filtreEncorePose(null), false);
});

test('P3.6 adresses : vueDeAdresse lit les anciennes et les nouvelles ; les anciennes sont gelées et toujours servies par index.js', () => {
  assert.equal(vueDeAdresse('achatsfactures/liste/a-examiner'), 'a-controler');
  assert.equal(vueDeAdresse('achatsfactures/liste'), 'toutes');
  assert.equal(vueDeAdresse('achatsfactures/dev/archivees'), null, '18/12/2026 : l’adresse de l’ancienne vue Archivées n’existe plus');
  assert.equal(vueDeAdresse('achatsfactures/dev'), VUE_PAR_DEFAUT);
  for (const r of ['achatsfactures/dev/zzz', 'achatsfactures/examiner/abc', '', 'autre/liste', undefined]) assert.equal(vueDeAdresse(r), null, String(r));
  assert.ok(Object.isFrozen(ANCIENNES_ADRESSES));
  for (const id of Object.values(ANCIENNES_ADRESSES)) assert.ok(vueParId(id));
  const index = sansComm((lire('js/modules/achatsfactures/index.js') + lire('js/modules/achatsfactures/ecrans.js')));
  assert.ok(/liste/.test(index) && /examiner/.test(index));
});

test('P3.7 le menu n’a pas changé à l’œil : les 4 rubriques et leurs 12 entrées (H2 : + Historique) (l’ancien écran Négociations gardé le temps des essais), le champ « vue » est le seul ajout', () => {
  const b = blocsDuMenu(ACHATS)[0];
  assert.deepEqual(b.titres, ['Contrôler ce qu’on paie', 'Surveiller les prix', 'Références', 'Pilotage']);
  const resume = (e) => ({ libelle: e.libelle, chemin: e.chemin ?? null, icone: e.icone, bientot: e.bientot === true, compteur: e.compteur ? { cle: e.compteur.cle, couleur: e.compteur.couleur, texte: e.compteur.texte } : null });
  assert.deepEqual(b.sections.flat().map(resume), [
    { libelle: 'Factures en cours', chemin: 'achatsfactures/liste/a-examiner', icone: 'file-text', bientot: false, compteur: { cle: 'achats.factures-a-examiner', couleur: 'jaune', texte: 'en cours' } },
    { libelle: 'Rapprochement BL', chemin: null, icone: 'arrow-right-left', bientot: true, compteur: null },
    { libelle: 'Rapprochement Factures', chemin: null, icone: 'arrow-right-left', bientot: true, compteur: null },
    { libelle: 'Rapprochement Comptes', chemin: null, icone: 'arrow-right-left', bientot: true, compteur: null },
    { libelle: 'Prix en hausse', chemin: 'tableauachats/prix-en-hausse', icone: 'arrow-up', bientot: false, compteur: { cle: 'achats.hausses-a-traiter', couleur: 'jaune', texte: 'hausses à décider' } },
    { libelle: 'Négociations', chemin: 'achatsfournisseurs/liste/negociations', icone: 'handshake', bientot: false, compteur: { cle: 'achats.negociations-fournisseurs', couleur: 'jaune', texte: 'fournisseurs avec une négociation en cours' } },
    { libelle: 'Articles à rapprocher', chemin: 'achatsarticles/liste/suggestions', icone: 'tag', bientot: false, compteur: { cle: 'achats.articles-suggestions', couleur: 'gris', texte: undefined } },
    { libelle: 'Fournisseurs', chemin: 'achatsfournisseurs/liste', icone: 'building-2', bientot: false, compteur: null },
    { libelle: 'Chantiers', chemin: 'achatschantiers/liste', icone: 'folder-kanban', bientot: false, compteur: null },
    { libelle: 'Articles', chemin: 'achatsarticles/liste', icone: 'tag', bientot: false, compteur: null },
    { libelle: 'Factures', chemin: 'achatsfactures/liste', icone: 'file-text', bientot: false, compteur: null },
    { libelle: 'Tableau de bord des achats', chemin: 'tableauachats/tableau', icone: 'chart-column', bientot: false, compteur: null },
    { libelle: 'Historique', chemin: 'achatsfactures/historique', icone: 'history', bientot: false, compteur: null },   // H2 (18/12/2026) : Pilotage, sous le tableau de bord
  ]);
  const avecChampEnPlus = b.sections.flat().filter((e) => e.vue).map((e) => e.libelle);
  assert.deepEqual(avecChampEnPlus, ['Factures en cours', 'Factures']);
});

test('P3.8 verrous statiques : registre.js sans import, vues.js n’importe que ses trois fichiers purs, rien de réseau ni de nom propre dans les fichiers de la PR', () => {
  assert.equal(/^\s*import\s/m.test(sansComm(lire('js/os/registre.js'))), false, 'registre.js est copié tel quel au serveur : aucun import');
  const imports = [...sansComm(lire('js/modules/achatsfactures/vues.js')).matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ['../achatscommun/mots-sans-validation.js', '../achatscommun/vues-communes.js', './logique.js']);
  assert.equal(/^\s*import\s|fetch\(/m.test(sansComm(lire('js/modules/achatscommun/mots-sans-validation.js'))), false, 'mots-sans-validation.js : des mots seulement, aucun import');
  for (const f of ['js/modules/achatsfactures/vues.js', 'js/modules/achatsfactures/compteur-menu.js', 'js/modules/achatsfactures/donnees.js']) {
    const code = sansComm(lire(f));
    assert.equal(/https?:\/\//.test(code), false, f);
    assert.equal(/Jérôme|Charles|Chevalier|Claude Code/.test(code), false, f);
    if (f.startsWith('js/')) assert.equal(/fetch\(/.test(code), false, f);
  }
});
