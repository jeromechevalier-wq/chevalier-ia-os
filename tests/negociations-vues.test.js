// PR P7 (vues, listes et onglets) : la logique pure de la page à vues des Négociations, sans serveur ni navigateur.
// P7.1 les 4 vues ; P7.2 appliquerVue et « chiffre du menu = nombre de lignes » ; P7.3 textes et phrase ; P7.4 adresses et interrupteur ; P7.5 état de l'onglet ; P7.6 lien vers l'onglet du fournisseur ;
// P7.19 (node) interrupteur livré et crochet ; P7.22 verrous statiques. Les parcours à l'écran : tests/e2e/negociations-vues.spec.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  VUES_NEGOCIATIONS, VUE_PAR_DEFAUT, vueParId, appliquerVue, vueLisible, texteCriteres, phraseNegociations, adresseDeVue, vueDeSegments, NEGOCIATIONS_A_VUES, TEXTES_VIDE_VUE, TEXTE_BASE_VIDE, texteFiltreAjoute, filtresAjoutesEnListe,
} from '../js/modules/tableauachats/vues-negociations.js';
import { etatInitial, etatApresChangementDeVue, etatValide, etatDepartDuPoste, filtresAjoutesVides } from '../js/modules/tableauachats/etat-negociations.js';
import { compteursListe, CRITERES_VIDES, TRI_DEFAUT } from '../js/modules/tableauachats/negociations-logique.js';
import { ETATS_DISCUSSION, ETATS_DISCUSSION_A_TRAITER, ETATS_DISCUSSION_EN_COURS, LIBELLES_ETAT_DISCUSSION } from '../js/modules/achatscommun/negociations.js';
import { CLE_COMPTEUR_NEGOCIATIONS } from '../js/modules/achatscommun/periode-base.js';
import { adresseFournisseur, posteDeFournisseur, TYPE_POSTE_FOURNISSEUR } from '../js/modules/achatscommun/onglet-fournisseur-liens.js';
import * as liensFactures from '../js/modules/achatsfactures/onglets-liens.js';
import { posteDeLigne } from '../js/modules/achatsfactures/onglets-liens.js';
import { posteDeRoute } from '../js/os/postes-coque.js';
import { creerMagasinPostes, cleDeChose } from '../js/os/postes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const lienDe = (r) => `#/${r}`;

// Un jeu qui contient les CINQ états (noms et identifiants inventés).
const ligne = (id, etatDiscussion, etat) => ({ decision_id: id, etat_discussion: etatDiscussion, etat });
const JEU = [
  ligne('d1', 'a_negocier', 'a_negocier'),
  ligne('d2', 'a_negocier', 'a_negocier'), // une à négocier en retard (même état)
  ligne('d3', 'en_discussion', 'a_negocier'), // en discussion : v_negociations la dit encore « à négocier »
  ligne('d4', 'accord', 'negociee'),
  ligne('d5', 'refusee', 'refusee'),
  ligne('d6', 'terminee', 'terminee'),
];
const ids = (l) => l.map((x) => x.decision_id);

describe('P7.1 les 4 vues fournies', () => {
  test('P7.1 quatre vues dans l’ordre, mêmes champs que Factures, critères exacts, compteur seulement sur « À traiter »', () => {
    assert.deepEqual(VUES_NEGOCIATIONS.map((v) => v.id), ['a-traiter', 'en-cours', 'toutes', 'fermees']);
    assert.deepEqual(VUES_NEGOCIATIONS.map((v) => v.nom), ['À traiter', 'En cours', 'Toutes', 'Fermées']);
    for (const v of VUES_NEGOCIATIONS) { assert.equal(v.typeListe, 'negociation'); assert.equal(v.origine, 'fournie'); assert.equal(v.tri, null); }
    assert.deepEqual([...vueParId('a-traiter').criteres.etats], ['a_negocier', 'en_discussion']);
    assert.deepEqual([...vueParId('en-cours').criteres.etats], ['a_negocier', 'en_discussion', 'accord']);
    assert.deepEqual([...vueParId('toutes').criteres.etats], []);
    assert.deepEqual([...vueParId('fermees').criteres.etats], ['refusee', 'terminee']);
    assert.deepEqual([...vueParId('a-traiter').criteres.etats], [...ETATS_DISCUSSION_A_TRAITER]);
    assert.deepEqual([...vueParId('en-cours').criteres.etats], [...ETATS_DISCUSSION_EN_COURS]);
    assert.deepEqual(VUES_NEGOCIATIONS.map((v) => v.libelleMenu), ['Négociations', null, null, null]);
    assert.deepEqual(VUES_NEGOCIATIONS.map((v) => v.compteur?.cle ?? null), [CLE_COMPTEUR_NEGOCIATIONS, null, null, null]);
    assert.equal(VUE_PAR_DEFAUT, 'a-traiter');
  });
  test('P7.1 l’entrée « Négociations » du menu compte les fournisseurs ; la vue de l’ancien écran garde sa clé (registre.js)', () => {
    const reg = lire('js/os/registre.js');
    const m = reg.match(/chemin: 'achatsfournisseurs\/liste\/negociations'[^}]*compteur: \{ cle: '([^']+)'/); // 06/12/2026 : l'entrée « Négociations » ouvre la liste des fournisseurs filtrée
    assert.ok(m, 'entrée du menu introuvable');
    // 07/12/2026 : le menu compte les FOURNISSEURS ; l'ancien écran garde sa clé (les négociations à traiter).
    assert.equal(m[1], 'achats.negociations-fournisseurs');
    assert.equal(vueParId('a-traiter').compteur.cle, CLE_COMPTEUR_NEGOCIATIONS);
    assert.ok(!/negociations\/dev|negociations\/en-cours/.test(sansComm(reg)), 'le menu ne cite aucune adresse de la page à vues');
  });
  test('P7.1 ids sans « decision » ni « dev », tableau et vues gelés, vueParId inconnu = null', () => {
    for (const v of VUES_NEGOCIATIONS) { assert.ok(!['decision', 'dev'].includes(v.id)); assert.ok(Object.isFrozen(v)); assert.ok(Object.isFrozen(v.criteres)); assert.ok(Object.isFrozen(v.criteres.etats)); }
    assert.ok(Object.isFrozen(VUES_NEGOCIATIONS));
    assert.equal(vueParId('zzz'), null);
    assert.equal(vueParId(undefined), null);
  });
  test('P7.1 vueLisible : vrai pour les 4 ; faux pour un id vide, une clé inconnue, un état inconnu ; jamais d’exception', () => {
    for (const v of VUES_NEGOCIATIONS) assert.equal(vueLisible(v), true, v.id);
    assert.equal(vueLisible({ id: '', criteres: { etats: [] } }), false);
    assert.equal(vueLisible({ id: 'x', criteres: { etats: [], inconnu: 1 } }), false);
    assert.equal(vueLisible({ id: 'x', criteres: { etats: ['zzz'] } }), false);
    assert.equal(vueLisible({ id: 'x', criteres: { etats: 'a_negocier' } }), false);
    for (const x of [null, undefined, 3, 'x', [], {}, { id: 'x' }]) assert.equal(vueLisible(x), false);
  });
  test('P7.1 les mots des états viennent de LIBELLES_ETAT_DISCUSSION ; textes de vue vide', () => {
    const t = VUES_NEGOCIATIONS.map((v) => texteCriteres(v.criteres)).join(' | ');
    for (const e of ETATS_DISCUSSION) assert.ok(t.includes(LIBELLES_ETAT_DISCUSSION[e]), e);
    assert.equal(vueParId('a-traiter').texteVide, 'Rien à traiter : aucune négociation n’attend de réponse.');
    assert.equal(vueParId('en-cours').texteVide, 'Aucune négociation en cours.');
    assert.equal(vueParId('fermees').texteVide, 'Aucune négociation fermée.');
    assert.equal(vueParId('toutes').texteVide, TEXTE_BASE_VIDE);
    assert.equal(TEXTES_VIDE_VUE.toutes, 'Aucune négociation pour l’instant.');
  });
});

describe('P7.2 appliquerVue et le chiffre du menu', () => {
  test('P7.2 chaque vue prend ses états ; la liste reçue n’est pas modifiée', () => {
    const copie = JSON.stringify(JEU);
    assert.deepEqual(ids(appliquerVue(JEU, vueParId('a-traiter'))), ['d1', 'd2', 'd3']);
    assert.deepEqual(ids(appliquerVue(JEU, vueParId('en-cours'))), ['d1', 'd2', 'd3', 'd4']);
    assert.deepEqual(ids(appliquerVue(JEU, vueParId('toutes'))), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6']);
    assert.deepEqual(ids(appliquerVue(JEU, vueParId('fermees'))), ['d5', 'd6']);
    assert.equal(JSON.stringify(JEU), copie);
    assert.notEqual(appliquerVue(JEU, vueParId('toutes')), JEU, 'une copie');
  });
  test('P7.2 chiffre du menu = nombre de lignes de « À traiter » = compteursListe.aTraiter = lignes de v_negociations « à négocier » (règle de v_negociations_a_traiter)', () => {
    const n = appliquerVue(JEU, vueParId('a-traiter')).length;
    assert.equal(n, compteursListe(JEU).aTraiter);
    assert.equal(n, JEU.filter((l) => l.etat === 'a_negocier').length);
    assert.equal(n, 3);
  });
  test('P7.2 un état inconnu ne plante pas : une vue qui cite un état inconnu rend la liste vide ; une ligne d’état inconnu n’entre que dans « Toutes »', () => {
    assert.deepEqual(appliquerVue(JEU, { criteres: { etats: ['zzz'] } }), []);
    assert.deepEqual(appliquerVue(JEU, null), []);
    assert.deepEqual(appliquerVue(null, vueParId('toutes')), []);
    const avec = [...JEU, ligne('d7', 'etrange', 'a_negocier')];
    assert.equal(appliquerVue(avec, vueParId('a-traiter')).length, 3);
    assert.equal(appliquerVue(avec, vueParId('toutes')).length, 7);
  });
});

describe('P7.3 textes des critères et phrase', () => {
  const tri = { critere: 'en_jeu', sens: 'desc' };
  const base = { tri, filtresAjoutes: filtresAjoutesVides(), recherche: '', baseVide: false };
  const phrase = (o) => phraseNegociations({ vue: vueParId('a-traiter'), affichees: new Array(5).fill({}), lignesVue: 5, ...base, ...o });
  test('P7.3 texte des critères, chaînes exactes', () => {
    assert.equal(texteCriteres(vueParId('a-traiter').criteres), 'État = À négocier ou En négociation');
    assert.equal(texteCriteres(vueParId('en-cours').criteres), 'État = À négocier, En négociation ou Terminé');
    assert.equal(texteCriteres(vueParId('toutes').criteres), 'tous les états');
    assert.equal(texteCriteres(vueParId('fermees').criteres), 'État = Terminé');
  });
  test('P7.3 la phrase ordinaire, le singulier, le tri croissant, jamais « dont N de test »', () => {
    assert.equal(phrase({}).texte, '5 négociations · trié par Surcoût sur un an au dernier prix ↓ · vue : État = À négocier ou En négociation');
    assert.equal(phrase({ affichees: [{}], lignesVue: 1 }).texte, '1 négociation · trié par Surcoût sur un an au dernier prix ↓ · vue : État = À négocier ou En négociation');
    assert.match(phrase({ tri: { critere: 'depuis', sens: 'asc' } }).texte, /trié par Depuis ↑ ·/);
    assert.ok(!/test/.test(phrase({ affichees: [{ test: true }, {}] }).texte));
    assert.equal(phrase({}).coche, false);
  });
  test('P7.3 un filtre ajouté : « + ton filtre : Fournisseur = A, B » (lettres, jamais le nom), « Prix facturé = … » ; les autres gardent leurs mots', () => {
    const lettres = new Map([['f1', { lettre: 'A' }], ['f2', { lettre: 'B' }]]);
    const p = phrase({ lettres, filtresAjoutes: { ...filtresAjoutesVides(), fournisseurs: ['f2', 'f1'] } });
    assert.ok(p.texte.endsWith(' + ton filtre : Fournisseur = A, B'), p.texte);
    assert.ok(!/Exemple/.test(p.texte));
    const q = phrase({ lettres, filtresAjoutes: { ...filtresAjoutesVides(), avantDe: '10', avantA: '20' } });
    assert.ok(q.texte.includes('Prix facturé = de 10 € à 20 €'), q.texte);
    const r = phrase({ lettres, filtresAjoutes: { ...filtresAjoutesVides(), article: 'sable' } });
    assert.ok(r.texte.includes('Article fournisseur : contient « sable »'), r.texte);
    const e = phrase({ lettres, filtresAjoutes: { ...filtresAjoutesVides(), etats: ['terminee'] } });
    assert.ok(e.texte.includes('État = Terminé (remplacé)'), e.texte);
    assert.equal(texteFiltreAjoute({ libelle: 'Depuis : à partir du 01/01/2026' }), 'Depuis : à partir du 01/01/2026');
    assert.deepEqual(filtresAjoutesEnListe({ ...filtresAjoutesVides(), fournisseurs: ['f1'] }, lettres).map((f) => f.cle), ['fournisseurs']);
  });
  test('P7.3 la recherche n’est PAS dans la phrase ; « 0 ✓ » quand la vue est vide ; « 0 négociation pour « zzz » dans cette vue. » avec son bouton ; base vide', () => {
    assert.ok(!phrase({ recherche: 'sable' }).texte.includes('sable'));
    const vide = phrase({ affichees: [], lignesVue: 0 });
    assert.equal(vide.texte, '0 ✓ · Rien à traiter : aucune négociation n’attend de réponse.');
    assert.equal(vide.coche, true);
    const rien = phrase({ affichees: [], lignesVue: 5, recherche: 'zzz' });
    assert.equal(rien.texte, '0 négociation pour « zzz » dans cette vue.');
    assert.equal(rien.bouton, 'recherche');
    const f = phrase({ affichees: [], lignesVue: 5, filtresAjoutes: { ...filtresAjoutesVides(), etats: ['terminee'] } });
    assert.equal(f.texte, '0 négociation avec ton filtre dans cette vue.');
    assert.equal(f.bouton, 'filtre');
    assert.equal(phrase({ affichees: [], lignesVue: 5, recherche: 'zzz', filtresAjoutes: { ...filtresAjoutesVides(), etats: ['terminee'] } }).bouton, 'tout');
    const baseVide = phrase({ affichees: [], lignesVue: 0, baseVide: true });
    assert.equal(baseVide.texte, '0 ✓ · Aucune négociation pour l’instant.');
  });
});

describe('P7.4 adresses et interrupteur', () => {
  test('P7.4 adresseDeVue : canonique quand l’interrupteur est vrai, famille dev sinon', () => {
    assert.equal(adresseDeVue('a-traiter', true), 'tableauachats/negociations');
    for (const id of ['en-cours', 'toutes', 'fermees']) assert.equal(adresseDeVue(id, true), `tableauachats/negociations/${id}`);
    for (const v of VUES_NEGOCIATIONS) assert.equal(adresseDeVue(v.id, false), `tableauachats/negociations/dev/${v.id}`);
    assert.equal(adresseDeVue('fermees'), 'tableauachats/negociations/fermees', 'par défaut : l’interrupteur livré (allumé)');
  });
  test('P7.4 vueDeSegments, interrupteur faux : dev et dev/<vue> sont canoniques ; interrupteur vrai : ce sont des alias', () => {
    assert.deepEqual(vueDeSegments(['negociations', 'dev'], false), { vue: 'a-traiter', canonique: true, inconnue: false });
    assert.deepEqual(vueDeSegments(['negociations', 'dev', 'fermees'], false), { vue: 'fermees', canonique: true, inconnue: false });
    assert.deepEqual(vueDeSegments(['negociations', 'dev'], true), { vue: 'a-traiter', canonique: false, inconnue: false });
    assert.deepEqual(vueDeSegments(['negociations', 'dev', 'fermees'], true), { vue: 'fermees', canonique: false, inconnue: false });
    assert.deepEqual(vueDeSegments(['negociations', 'fermees'], true), { vue: 'fermees', canonique: true, inconnue: false });
    assert.deepEqual(vueDeSegments(['negociations'], true), { vue: 'a-traiter', canonique: true, inconnue: false });
  });
  test('P7.4 « a-traiter » est un alias de « negociations » (interrupteur vrai seulement)', () => {
    assert.deepEqual(vueDeSegments(['negociations', 'a-traiter'], true), { vue: 'a-traiter', canonique: false, inconnue: false });
  });
  test('P7.4 vue inconnue = vue par défaut + inconnue ; segment en trop = inconnue ; « decision » n’est jamais une vue', () => {
    assert.deepEqual(vueDeSegments(['negociations', 'zzz'], true), { vue: 'a-traiter', canonique: false, inconnue: true });
    assert.deepEqual(vueDeSegments(['negociations', 'dev', 'zzz'], false), { vue: 'a-traiter', canonique: false, inconnue: true });
    assert.equal(vueDeSegments(['negociations', 'dev', 'toutes', 'x'], false).inconnue, true);
    assert.equal(vueDeSegments(['negociations', 'fermees', 'x'], true).inconnue, true);
    assert.equal(vueDeSegments(['negociations', 'decision', 'd1'], true).inconnue, true);
    assert.equal(vueDeSegments(['negociations', 'decision'], true).inconnue, true);
  });
  test('P7.4 jamais d’exception pour un tableau vide, un non-tableau ou un segment vide', () => {
    for (const x of [[], null, undefined, 'negociations', 3, {}, [''], ['negociations', ''], ['negociations', 'dev', ''], ['negociations', null], ['negociations', 3]]) {
      for (const a of [true, false]) assert.doesNotThrow(() => vueDeSegments(x, a));
    }
    assert.equal(vueDeSegments(['negociations', 'dev', ''], false).inconnue, false);
  });
  test('P7.4 l’interrupteur est exporté et vaut true (allumé)', () => { assert.equal(NEGOCIATIONS_A_VUES, true); });
});

describe('P7.5 l’état de l’onglet', () => {
  test('P7.5 etatInitial, etatApresChangementDeVue (filtres et recherche retirés, tri gardé, copie)', () => {
    const e = etatInitial('fermees');
    assert.deepEqual(e, { typeListe: 'negociation', vue: 'fermees', filtresAjoutes: filtresAjoutesVides(), recherche: '', tri: { ...TRI_DEFAUT }, page: null, ligneOuverte: null });
    assert.equal(etatInitial('zzz').vue, 'a-traiter');
    const garde = { ...etatInitial('toutes'), recherche: 'sable', tri: { critere: 'depuis', sens: 'asc' }, filtresAjoutes: { ...filtresAjoutesVides(), fournisseurs: ['f1'] } };
    const copie = JSON.stringify(garde);
    const apres = etatApresChangementDeVue(garde, 'en-cours');
    assert.deepEqual(apres, { ...etatInitial('en-cours'), tri: { critere: 'depuis', sens: 'asc' } });
    assert.equal(JSON.stringify(garde), copie);
    assert.deepEqual(filtresAjoutesVides().fournisseurs, []);
    assert.notEqual(filtresAjoutesVides().fournisseurs, filtresAjoutesVides().fournisseurs);
  });
  test('P7.5 etatValide : vrai pour un état d’écran ; faux pour objet vide, clé en plus ou en moins, vue inconnue, filtre non texte, tri inconnu, sens inconnu, fonction, null, tableau ; ne lève jamais', () => {
    const bon = etatInitial('toutes');
    assert.equal(etatValide(bon), true);
    assert.equal(etatValide({ ...bon, recherche: 'x', tri: { critere: 'article', sens: 'asc' }, filtresAjoutes: { ...filtresAjoutesVides(), etats: ['terminee'], article: 'x' } }), true);
    const { page, ...sansPage } = bon;
    const mauvais = [{}, sansPage, { ...bon, en_plus: 1 }, { ...bon, vue: 'zzz' }, { ...bon, typeListe: 'facture' }, { ...bon, recherche: 3 },
      { ...bon, filtresAjoutes: { ...filtresAjoutesVides(), article: 3 } }, { ...bon, filtresAjoutes: { ...filtresAjoutesVides(), fournisseurs: [1] } }, { ...bon, filtresAjoutes: { ...filtresAjoutesVides(), etats: ['zzz'] } },
      { ...bon, filtresAjoutes: { article: '' } }, { ...bon, tri: { critere: 'zzz', sens: 'asc' } }, { ...bon, tri: { critere: 'article', sens: 'zzz' } }, { ...bon, tri: { critere: 'article', sens: 'asc', x: 1 } },
      { ...bon, page: 0 }, { ...bon, ligneOuverte: 3 }, { ...bon, surEtat: () => {} }, null, undefined, [], 'x', 3];
    for (const m of mauvais) assert.equal(etatValide(m), false, JSON.stringify(m));
    assert.equal(etatValide({ ...bon, recherche: () => {} }), false);
  });
  test('P7.5 etatDepartDuPoste : même vue = copie intégrale ; autre vue = sans filtres ni recherche, tri gardé ; invalide = null', () => {
    const garde = { ...etatInitial('fermees'), recherche: 'sable', tri: { critere: 'depuis', sens: 'asc' }, filtresAjoutes: { ...filtresAjoutesVides(), fournisseurs: ['f1'] } };
    const meme = etatDepartDuPoste(garde, 'fermees');
    assert.deepEqual(meme, garde);
    assert.notEqual(meme, garde);
    assert.notEqual(meme.filtresAjoutes, garde.filtresAjoutes);
    assert.deepEqual(etatDepartDuPoste(garde, 'a-traiter'), { ...etatInitial('a-traiter'), tri: { critere: 'depuis', sens: 'asc' } });
    for (const x of [null, undefined, {}, { ...garde, vue: 'zzz' }, 'x']) assert.equal(etatDepartDuPoste(x, 'a-traiter'), null);
  });
  test('P7.5 l’état passe JSON.stringify sans perte et est accepté par le magasin des postes (creerMagasinPostes : ouvrir puis garderEtat)', () => {
    const e = { ...etatInitial('en-cours'), recherche: 'sable', filtresAjoutes: { ...filtresAjoutesVides(), fournisseurs: ['f1'], etats: ['accord'] } };
    assert.deepEqual(JSON.parse(JSON.stringify(e)), e);
    const m = creerMagasinPostes();
    const cle = cleDeChose('liste', 'negociations');
    m.ouvrir({ cle, type: 'negociations', titre: 'Négociations', adresse: '#/tableauachats/negociations' });
    m.garderEtat(cle, e);
    assert.deepEqual(m.trouver(cle).etat, e);
    assert.throws(() => m.garderEtat(cle, { ...e, surEtat: () => {} }));
  });
});

describe('P7.6 le lien vers l’onglet du fournisseur', () => {
  test('P7.6 posteDeFournisseur : cle, type, titre (nom nettoyé, sinon « Fournisseur »), adresse', () => {
    assert.deepEqual(posteDeFournisseur('f-beton', 'Béton Exemple SARL'), { cle: cleDeChose('fournisseur', 'f-beton'), type: 'fournisseur', titre: 'Béton Exemple SARL', adresse: 'achatsfactures/fournisseur/f-beton' });
    assert.equal(posteDeFournisseur('f-beton', '  Béton Exemple  ').titre, 'Béton Exemple');
    for (const nom of ['', '   ', null, undefined, 3]) assert.equal(posteDeFournisseur('f1', nom).titre, 'Fournisseur');
    assert.equal(posteDeFournisseur('a b/c', 'x').adresse, 'achatsfactures/fournisseur/a%20b%2Fc');
    assert.equal(adresseFournisseur('a b/c'), 'achatsfactures/fournisseur/a%20b%2Fc');
    assert.equal(TYPE_POSTE_FOURNISSEUR, 'fournisseur');
    const html = posteDeFournisseur('f1', '<img src=x onerror=alert(1)>');
    assert.equal(html.titre, '<img src=x onerror=alert(1)>', 'texte brut, jamais interprété par ce fichier');
  });
  test('P7.6 aller-retour avec la coque (ids sans « / » : les identifiants sont des UUID, un « / » n’est pas géré)', () => {
    for (const id of ['f-beton', 'fo é 2', '100%']) {
      const route = decodeURIComponent(adresseFournisseur(id)); // le routeur décode l'adresse une fois avant la coque
      const p = posteDeRoute(route, { entrees: [], sousEntree: [], lienDe });
      assert.equal(p.cle, cleDeChose('fournisseur', id), id);
      assert.equal(p.type, 'fournisseur');
    }
  });
  test('P7.6 les exports de Factures sont les MÊMES fonctions que ceux du fichier commun ; une facture et une négociation donnent la même clé d’onglet (O4)', () => {
    assert.equal(liensFactures.adresseFournisseur, adresseFournisseur);
    assert.equal(liensFactures.TYPE_POSTE_FOURNISSEUR, TYPE_POSTE_FOURNISSEUR);
    const depuisFacture = posteDeLigne({ id: 'fa1', numero: 'FA-1', fiche_fournisseur: { id: 'f-beton', nom: 'Béton Exemple SARL' } });
    const depuisNegociation = posteDeFournisseur('f-beton', 'Béton Exemple SARL');
    assert.equal(depuisFacture.cle, depuisNegociation.cle);
    assert.equal(depuisFacture.type, depuisNegociation.type);
  });
});

describe('P7.19 (node) interrupteur livré et crochet', () => {
  test('P7.19 NEGOCIATIONS_A_VUES vaut true ; __negociationsVues n’est cité que dans le fichier commun, une fois, derrière MODE_EMULATEURS ; index.js ne cite ni firebase ni le crochet', () => {
    assert.equal(NEGOCIATIONS_A_VUES, true);
    const branche = sansComm(lire('js/modules/achatscommun/negociations-vues-branche.js'));
    assert.equal((branche.match(/__negociationsVues/g) ?? []).length, 1);
    assert.match(branche, /MODE_EMULATEURS && window\.__negociationsVues === true/);
    assert.ok(!/essai/i.test(lire('js/modules/achatscommun/negociations-vues-branche.js')), 'le mot « essai » est verrouillé ailleurs (A64-1)');
    const index = sansComm((lire('js/modules/tableauachats/index.js') + lire('js/modules/tableauachats/ecrans.js')));
    assert.ok(!/firebase/i.test(index) && !/__negociationsVues/.test(index));
    assert.match(index, /negociationsAVues\(NEGOCIATIONS_A_VUES\)/);
    const ecrans = [lire('js/modules/tableauachats/negociations.js'), ...VUES_FICHIERS.map(lire)].map(sansComm).join('\n');
    assert.ok(!/__negociationsVues/.test(ecrans), 'le choix est transmis à l’écran par option, jamais lu sur window');
  });
  test('P7.19 tableauachats/index.js passe `poste` à l’écran et lit le ctx de la coque ; les deux appelants de la coque le donnent', () => {
    const index = sansComm((lire('js/modules/tableauachats/index.js') + lire('js/modules/tableauachats/ecrans.js')));
    assert.match(index, /afficher\(conteneur, segs, ctx = \{\}\)/);
    assert.match(index, /ctx\?\.poste/);
    assert.match(sansComm(lire('js/main.js')), /poste/);
    assert.match(sansComm(lire('js/os/espace-modules.js')), /poste/);
  });
});

const NOUVEAUX = ['js/modules/tableauachats/vues-negociations.js', 'js/modules/tableauachats/etat-negociations.js', 'js/modules/achatscommun/onglet-fournisseur-liens.js'];
const VUES_FICHIERS = ['js/modules/tableauachats/vues-negociations.js', 'js/modules/tableauachats/etat-negociations.js'];

describe('P7.22 verrous statiques', () => {
  test('P7.22 aucun innerHTML, stockage, minuteur, document ni window dans les trois fichiers sans écran', () => {
    for (const f of NOUVEAUX) {
      const t = sansComm(lire(f));
      for (const mot of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'localStorage', 'sessionStorage', 'setTimeout', 'document', 'window']) assert.ok(!new RegExp(`\\b${mot}\\b`).test(t), `${f} : ${mot}`);
    }
  });
  test('P7.22 le fichier du crochet : aucun innerHTML ni stockage ; il n’importe rien de tableauachats (les modules Achats ne s’importent pas entre eux)', () => {
    const brut = lire('js/modules/achatscommun/negociations-vues-branche.js');
    const t = sansComm(brut);
    for (const mot of ['innerHTML', 'localStorage', 'sessionStorage', 'setTimeout', 'document']) assert.ok(!new RegExp(`\\b${mot}\\b`).test(t), mot);
    assert.ok(!/tableauachats/.test(t));
  });
  test('P7.22 aucune importation d’un autre module Achats (seuls achatscommun, la coque et ce module)', () => {
    for (const f of NOUVEAUX) {
      for (const m of sansComm(lire(f)).matchAll(/from '([^']+)'/g)) {
        const cible = m[1];
        assert.ok(!/achatsfactures|achatsfournisseurs|achatsarticles|achatschantiers/.test(cible), `${f} importe ${cible}`);
        if (f.includes('achatscommun')) assert.ok(!/tableauachats/.test(cible), `${f} importe ${cible}`);
      }
    }
  });
  test('P7.22 negociations.js : au plus 7 appels à valeurManquante( (verrou M12) et aucun appel réseau ni adresse https ; aucun prénom ni nom de client dans le code ajouté', () => {
    assert.equal((lire('js/modules/tableauachats/negociations.js').match(/valeurManquante\(/g) ?? []).length, 7, 'le verrou M12 de tableauachats-negociations.test.js compte exactement 7 appels');
    const neg = sansComm(lire('js/modules/tableauachats/negociations.js'));
    assert.ok(!/https?:\/\//.test(neg));
    for (const f of [...NOUVEAUX, 'js/modules/achatscommun/negociations-vues-branche.js']) assert.ok(!/Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/.test(sansComm(lire(f))), f);
  });
  test('P7.22 le menu ne change pas : registre.js ne cite ni negociations/dev ni negociations/en-cours', () => {
    assert.ok(!/negociations\/(dev|en-cours)/.test(sansComm(lire('js/os/registre.js'))));
  });
});
