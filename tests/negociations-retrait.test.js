// N5 (11/12/2026) : l'ancien écran « Négociations » et les deux vues « Négociations » (Prix en hausse, Articles) sont retirés ; leurs fonctions vivent ailleurs.
// Ce fichier prouve : N5-08 (aucun mot « refus » dans les textes d'une négociation), N5-09 (aucun fichier n'importe un fichier retiré), N5-10 (assistant), et l'ancienne adresse d'une décision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIBELLES_RESULTAT, LIBELLES_RESULTAT_DISCUSSION, LIBELLES_ETAT_DISCUSSION } from '../js/modules/achatscommun/negociations.js';
import { TEXTES } from '../js/modules/achatscommun/a-negocier.js';
import { bilanEnvois } from '../js/modules/achatscommun/negociation-fournisseur-contact.js';
import { VUES_HAUSSES, vueParId, vueDeSegments, AVIS_VUE_RETIREE, estVueRetiree } from '../js/modules/tableauachats/vues-hausses.js';
import { etatDepartDuPoste, etatInitial } from '../js/modules/tableauachats/etat-hausses.js';
import { demanderEvidence, appliquerEvidence, evidenceDemandee, oublierEvidence, poserAvisListe, prendreAvisListe, AVIS_DECISION_INTROUVABLE } from '../js/modules/achatscommun/negociation-evidence.js';
import { decisionDuLien } from '../js/modules/tableauachats/negociations-logique.js';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(racine, f), 'utf8');
const RETIRES = ['js/modules/tableauachats/negociations.js', 'js/modules/tableauachats/vues-negociations.js', 'js/modules/tableauachats/etat-negociations.js', 'js/modules/achatscommun/negociations-vues-branche.js', 'js/modules/achatscommun/fenetre-contact.js'];
function fichiersJs(dossier, sortie = []) {
  for (const n of readdirSync(dossier)) {
    const p = join(dossier, n);
    if (statSync(p).isDirectory()) { if (n !== 'node_modules') fichiersJs(p, sortie); } else if (n.endsWith('.js')) sortie.push(p);
  }
  return sortie;
}

test('N5-09 les fichiers retirés n’existent plus et aucun fichier (importation statique, dynamique, liste de préchargement) ne les cite', () => {
  for (const f of RETIRES) assert.equal(existsSync(join(racine, f)), false, f);
  const tous = [...fichiersJs(join(racine, 'js')), ...fichiersJs(join(racine, 'tests')).filter((p) => !p.includes('/captures/')), ...fichiersJs(join(racine, 'functions/src'))];
  for (const p of tous) {
    if (p.endsWith('negociations-retrait.test.js')) continue;
    const t = readFileSync(p, 'utf8');
    const citations = [...t.matchAll(/(?:from|import\(|import)\s*['"](\.[^'"]+)['"]/g)].map((m) => resolve(dirname(p), m[1]));
    for (const f of RETIRES) {
      assert.ok(!citations.includes(join(racine, f)), `${p.replace(racine, '')} importe ${f}`);
      assert.ok(!t.includes(`'${f}'`), `${p.replace(racine, '')} cite ${f}`);
    }
  }
});

test('N5-08 aucun mot « refus », « Refusé » ou « Le fournisseur refuse » dans les textes visibles d’une négociation', () => {
  const textes = [...Object.values(LIBELLES_RESULTAT), ...Object.values(LIBELLES_RESULTAT_DISCUSSION), ...Object.values(LIBELLES_ETAT_DISCUSSION), ...Object.entries(TEXTES).filter(([k]) => k !== 'pasBloquee').map(([, v]) => v)].filter((x) => typeof x === 'string');
  for (const t of textes) assert.doesNotMatch(t, /refus/i, t);
  assert.doesNotMatch(bilanEnvois(4, [{ nom: 'Sable', raison: 'déjà noté' }]), /refus/i);
});

test('N5-04 la vue « Négociations » de Prix en hausse n’existe plus ; les autres restent ; une vue disparue ouvre « À décider » avec l’avis', () => {
  assert.deepEqual(VUES_HAUSSES.map((v) => v.nom), ['À décider', 'À négocier', 'En discussion', 'Tous les prix']);
  assert.equal(vueParId('negociations'), null);
  assert.equal(estVueRetiree('negociations'), true);
  const r = vueDeSegments(['negociations']);
  assert.equal(r.inconnue, true);
  assert.equal(r.retiree, true);
  assert.equal(r.vue, 'a-traiter'); // « À décider » (identifiant historique de la vue par défaut)
  assert.equal(AVIS_VUE_RETIREE, 'Cette vue n’existe plus : les négociations sont dans le menu Négociations.');
});

test('N5-03 l’ancienne adresse d’une décision : lue dans l’adresse ; ligne en évidence ; avis de la liste', () => {
  assert.equal(decisionDuLien(['negociations', 'decision', 'abc%2Fd']), 'abc%2Fd');
  assert.equal(decisionDuLien(['negociations']), '');
  const ligne = (id) => ({ dataset: { decision: id }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, scrollIntoView() { this.defile = true; } });
  const a = ligne('1'), b = ligne('2');
  const racineFausse = { querySelector: () => null, querySelectorAll: () => [a, b] };
  demanderEvidence('2', 1000);
  assert.equal(appliquerEvidence(racineFausse, 2000), true);
  assert.equal(b.dataset.evidence, '1');
  assert.equal(a.dataset.evidence, undefined);
  assert.equal(b.defile, true);
  assert.equal(appliquerEvidence(racineFausse, 2000), false); // une seule fois
  demanderEvidence('9', 1000);
  assert.equal(appliquerEvidence(racineFausse, 2000), false); // ligne introuvable
  oublierEvidence();
  demanderEvidence('1', 1000);
  assert.equal(appliquerEvidence(racineFausse, 1000 + 60000), false); // trop tard : oubliée
  poserAvisListe(AVIS_DECISION_INTROUVABLE);
  assert.equal(prendreAvisListe(), 'Cette négociation n’a pas été retrouvée : voici la liste des négociations.');
  assert.equal(prendreAvisListe(), null);
});

test('N5-01 le menu n’a plus l’ancien écran ; l’écran « Négociations » (Kanban) et son compteur restent', () => {
  const reg = lire('js/os/registre.js');
  assert.ok(!reg.includes('Négociations (ancien écran)'));
  assert.ok(!reg.includes("chemin: 'tableauachats/negociations'"));
  assert.ok(reg.includes("chemin: 'achatsfournisseurs/liste/negociations'"));
  assert.ok(!lire('js/modules/tableauachats/index.js').includes('negociations-a-traiter'));
});

test('N5-02/N5-06 (40-7, 20/12/2026) les anciennes adresses mènent à la liste ou aux négociations du fournisseur, jamais à une page vide', () => {
  const ec = lire('js/modules/tableauachats/ecrans.js');
  assert.match(ec, /ROUTE_LISTE_NEGOCIATIONS = 'achatsfournisseurs\/liste\/negociations'/);
  assert.match(ec, /adresseNegociationsFournisseur\(fournisseurId\)/);
  assert.match(lire('js/modules/achatsarticles/ecrans.js'), /adresseNegociationsFournisseur\(segs\.slice\(2\)/);
  assert.match(lire('js/modules/achatsarticles/ecrans.js'), /segs\[1\] === 'negociations'/);
});

test('N5-07 le bandeau « plus cher » mène aux négociations du fournisseur (20/12/2026 : là où l’on contacte et décide ; avant : sa fiche)', () => {
  const b = lire('js/modules/achatsfactures/bandeau-prix.js');
  assert.ok(!b.includes("lien('tableauachats/negociations')"));
  assert.match(b, /lien\(adresseNegociationsFournisseur\(fournisseurId \|\| fournisseurFacture\)\)/);
  assert.equal(TEXTES.negociationsFournisseur, 'Négociations de ce fournisseur →');
  assert.equal(TEXTES.ficheFournisseur, 'Fiche du fournisseur');
  assert.equal(TEXTES.misDeCote, 'Mis de côté : tu contacteras le fournisseur depuis ses négociations.');
});

test('N5-10 l’assistant dit « Achats > Négociations »', () => {
  const t = lire('functions/src/mcp/outils/achats.js');
  assert.ok(t.includes('(Achats > Négociations)'));
  assert.ok(!t.includes('Tableau de bord > Négociations'));
});

test('N5-11 un état gardé depuis l\u2019ancienne vue « Négociations » de Prix en hausse s\u2019ouvre sur « À décider » (jamais une vue vide), l\u2019avis étant dit par l\u2019écran', () => {
  const garde = { ...etatInitial(), vue: 'negociations' };
  assert.ok(estVueRetiree('negociations'));
  const e = etatDepartDuPoste(garde, null);
  assert.ok(e && e.vue === 'a-traiter', 'état rouvert sur « À décider »');
  assert.equal(etatDepartDuPoste(garde, 'a-traiter')?.vue, 'a-traiter');
});

// 24/12/2026 (liste à onglets) : plus de tiroir des négociations terminées ; l'écran lit la décision demandée, ouvre son onglet, puis la ligne est mise en évidence.
test('N5-12 la mise en évidence marche aussi sur une négociation terminée : la demande est lisible avant (pour ouvrir son onglet), puis la ligne est marquée', () => {
  const ligne = { dataset: { decision: 'd9' }, setAttribute() {}, scrollIntoView() {} };
  const racine = { querySelector() {}, querySelectorAll: (sel) => (sel.includes('negociation-terminee') ? [ligne] : []) };
  demanderEvidence('d9');
  assert.equal(evidenceDemandee(), 'd9', 'l’écran sait quel onglet ouvrir');
  assert.equal(appliquerEvidence(racine), true);
  assert.equal(ligne.dataset.evidence, '1');
  assert.equal(evidenceDemandee(), null, 'la demande est oubliée');
});
