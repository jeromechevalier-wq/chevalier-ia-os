// PR P9 (vues, listes et onglets) : la logique pure de la page à vues de « Prix et hausses », sans serveur ni navigateur.
// P9.1 les 3 vues ; P9.2 idsDeLaVue ; P9.3 la phrase ; P9.4 adresses et interrupteur ; P9.5 l'état gardé ; P9.19 (node) interrupteur et crochet ; P9.22 verrous statiques.
// Les parcours à l'écran : tests/e2e/hausses-vues.spec.js. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  VUES_HAUSSES, VUE_PAR_DEFAUT, VUE_DE_L_ONGLET, vueParId, idsDeLaVue, vueLisible, texteCriteres, phraseHausses, adresseDeVue, vueDeSegments, HAUSSES_A_VUES, TRIS_HAUSSES, TEXTES_VIDE_VUE, etatLigneDeLaVue,
} from '../js/modules/tableauachats/vues-hausses.js';
import { etatInitial, etatApresChangementDeVue, etatValide, etatDepartDuPoste } from '../js/modules/tableauachats/etat-hausses.js';
import { MOTS_ETATS } from '../js/modules/tableauachats/etat-articles.js';
import { CLE_COMPTEUR_HAUSSES } from '../js/modules/tableauachats/compteur-hausses.js';
import { creerMagasinPostes } from '../js/os/postes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('P9.1 les 5 vues fournies', () => {
  test('P9.1 ordre, noms, critères, textes, compteur, gel', () => {
    assert.deepEqual(VUES_HAUSSES.map((v) => v.id), ['a-traiter', 'negociations', 'a-negocier', 'en-discussion', 'tous']);
    assert.deepEqual(VUES_HAUSSES.map((v) => v.nom), ['À décider', 'Négociations', 'À négocier', 'En discussion', 'Tous les prix']);
    assert.equal(VUES_HAUSSES[0].nom, MOTS_ETATS.a_traiter);
    assert.equal(VUES_HAUSSES[2].nom, MOTS_ETATS.a_negocier);
    for (const v of VUES_HAUSSES) { assert.equal(v.typeListe, 'hausse'); assert.equal(v.origine, 'fournie'); assert.equal(v.tri, null); assert.ok(Object.isFrozen(v)); assert.ok(!/dev|hausses/.test(v.id)); }
    assert.equal(texteCriteres('a-traiter'), 'hausses à décider (poids fort, sans décision à jour)');
    assert.equal(texteCriteres('a-negocier'), 'hausses à négocier (fournisseur pas encore contacté)');
    assert.equal(texteCriteres('en-discussion'), 'hausses en discussion (fournisseur contacté, réponse attendue)');
    assert.equal(texteCriteres('tous'), 'tous les prix');
    assert.equal(TEXTES_VIDE_VUE['a-traiter'], 'Rien à décider : aucune hausse n’attend de décision.');
    assert.equal(TEXTES_VIDE_VUE['a-negocier'], 'Aucune hausse à négocier.');
    assert.deepEqual(VUES_HAUSSES.map((v) => v.compteur?.cle ?? null), [CLE_COMPTEUR_HAUSSES, null, null, null, null]);
    const registre = lire('js/os/registre.js');
    assert.ok(registre.includes(`chemin: 'tableauachats/tableau/hausses', libelle: 'Hausses de prix'`));
    assert.ok(registre.includes(`cle: '${CLE_COMPTEUR_HAUSSES}'`));
    assert.ok(Object.isFrozen(VUES_HAUSSES));
    assert.equal(vueParId('zzz'), null);
    assert.equal(VUE_PAR_DEFAUT, 'a-traiter');
    assert.equal(VUE_DE_L_ONGLET, 'tous');
  });
  test('P9.1 vueLisible : jamais d’exception', () => {
    assert.equal(vueLisible('a-traiter', { aTraiter: null }), false);
    assert.equal(vueLisible('a-traiter', { aTraiter: new Set() }), true);
    assert.equal(vueLisible('a-negocier', { hausses: null }), false);
    assert.equal(vueLisible('a-negocier', { hausses: [] }), true);
    assert.equal(vueLisible('tous', null), true);
    for (const x of ['', 'zzz', null, undefined, {}]) assert.equal(vueLisible(x, null), false);
  });
});

describe('P9.2 idsDeLaVue', () => {
  const h = (id, x) => ({ article_fournisseur_id: id, en_hausse: true, a_traiter: false, decision: null, decision_id: null, ...x });
  const hausses = [h('a', { a_traiter: true }), h('b', { decision: 'a_negocier', decision_id: 'db' }), h('c', { decision: 'a_negocier', decision_id: 'dc' }), h('d', { decision: 'acceptee', decision_id: 'dd' }), h('f', { a_traiter: false })];
  const negociations = [{ article_fournisseur_id: 'c', decision_id: 'dc', etat_discussion: 'en_discussion', decide_le: '2026-01-01' }, { article_fournisseur_id: 'd', decision_id: 'dd', etat_discussion: 'accord', decide_le: '2026-01-01' }];
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const lectures = { aTraiter: new Set(['a', 'f']), hausses, negociations };
  test('P9.2 les trois vues sur un jeu à plusieurs états', () => {
    const avant = JSON.stringify([ids, hausses, negociations]);
    assert.deepEqual([...idsDeLaVue('a-traiter', ids, lectures)], ['a']);
    assert.deepEqual([...idsDeLaVue('a-negocier', ids, lectures)], ['b']);
    assert.deepEqual([...idsDeLaVue('en-discussion', ids, lectures)], ['c']); // 06/12/2026 : « En discussion » est une vue (l'état de la négociation, comme la colonne « État »)
    assert.equal(idsDeLaVue('tous', ids, lectures).size, 6);
    assert.equal(JSON.stringify([ids, hausses, negociations]), avant);
    assert.equal(idsDeLaVue('zzz', ids, lectures).size, 0);
    assert.equal(idsDeLaVue('a-traiter', ids, { aTraiter: null }).size, 0);
  });
  test('P9.2 chiffre du menu = articles de la vue', () => {
    const sansDecision = { aTraiter: new Set(['a', 'f']), hausses: [h('a', { a_traiter: true }), h('f', { a_traiter: true })], negociations: [] };
    assert.equal(idsDeLaVue('a-traiter', ids, sansDecision).size, sansDecision.aTraiter.size);
    sansDecision.hausses[1] = h('f', { a_traiter: false, decision: 'acceptee' });
    assert.equal(idsDeLaVue('a-traiter', ids, sansDecision).size, sansDecision.aTraiter.size - 1);
  });
});

describe('P9.3 la phrase', () => {
  const base = { vue: 'a-traiter', articles: 2, groupes: 1, tri: { critere: 'depense', sens: 'desc' }, filtresAjoutes: etatInitial().filtresAjoutes, recherche: '', lignesVue: 2 };
  const T = 'trié par Dépense ↓ · vue : hausses à décider (poids fort, sans décision à jour)';
  test('P9.3 chaînes exactes', () => {
    assert.equal(phraseHausses(base).texte, `2 articles fournisseurs dans 1 article interne · ${T}`);
    assert.equal(phraseHausses({ ...base, articles: 1 }).texte, `1 article fournisseur dans 1 article interne · ${T}`);
    assert.equal(phraseHausses({ ...base, articles: 3, groupes: 2 }).texte, `3 articles fournisseurs dans 2 articles internes · ${T}`);
    assert.match(phraseHausses({ ...base, tri: { critere: 'depense', sens: 'asc' } }).texte, /Dépense ↑/);
    const f = { ...base.filtresAjoutes, hausses: true, poids: ['A'] };
    assert.equal(phraseHausses({ ...base, filtresAjoutes: f }).texte, `2 articles fournisseurs dans 1 article interne · ${T} + ton filtre : Poids = Fort · Hausses seulement`);
    const g = { ...base.filtresAjoutes, fournisseurs: ['Aciers', 'Béton'], etat: 'a_rapprocher', discussion: true };
    assert.match(phraseHausses({ ...base, filtresAjoutes: g }).texte, /ton filtre : Fournisseur = Aciers, Béton · À rapprocher · En discussion$/);
    assert.equal(phraseHausses({ ...base, articles: 0, groupes: 0, lignesVue: 0 }).texte, '0 ✓ · Rien à décider : aucune hausse n’attend de décision.');
    const r = phraseHausses({ ...base, articles: 0, groupes: 0, recherche: 'zzz' });
    assert.equal(r.texte, '0 article fournisseur pour « zzz » dans cette vue.'); assert.equal(r.bouton, 'recherche');
    assert.equal(phraseHausses({ ...base, articles: 0, groupes: 0, filtresAjoutes: f }).texte, '0 article fournisseur avec ton filtre dans cette vue.');
    assert.equal(phraseHausses({ ...base, articles: 0, groupes: 0, filtresAjoutes: f }).bouton, 'filtre');
    assert.equal(phraseHausses({ ...base, articles: 0, groupes: 0, filtresAjoutes: f, recherche: 'zzz' }).bouton, 'tout');
    assert.equal(phraseHausses({ ...base, articles: 0, groupes: 0, lignesVue: 0, baseVide: true }).texte, '0 ✓ · Aucun achat sur cette sélection.');
    const p = phraseHausses({ ...base, articles: 12, groupes: 3, complete: false });
    assert.match(p.texte, /^au moins 12 articles fournisseurs dans 3 articles internes · /); assert.ok(p.parties.some((x) => x.info));
    for (const x of [phraseHausses(base), p]) { assert.doesNotMatch(x.texte, /de test|en hausse/); }
    assert.equal(phraseHausses({ ...base, recherche: 'abc' }).texte.includes('abc'), false);
  });
});

describe('P9.4 adresses', () => {
  test('P9.4 adresseDeVue et vueDeSegments', () => {
    assert.equal(adresseDeVue('a-traiter', true), 'tableauachats/tableau/hausses');
    assert.equal(adresseDeVue('tous', true), 'tableauachats/tableau/hausses/tous');
    assert.equal(adresseDeVue('a-negocier', false), 'tableauachats/tableau/hausses/dev/a-negocier');
    assert.deepEqual(vueDeSegments(['dev'], false), { vue: 'a-traiter', canonique: true, inconnue: false });
    assert.deepEqual(vueDeSegments(['dev'], true), { vue: 'a-traiter', canonique: false, inconnue: false });
    assert.deepEqual(vueDeSegments(['dev', 'tous'], false), { vue: 'tous', canonique: true, inconnue: false });
    assert.equal(vueDeSegments(['dev', 'tous'], true).canonique, false);
    assert.deepEqual(vueDeSegments(['tous'], true), { vue: 'tous', canonique: true, inconnue: false });
    assert.equal(vueDeSegments(['a-traiter'], true).canonique, false);
    assert.deepEqual(vueDeSegments([], true), { vue: 'a-traiter', canonique: true, inconnue: false });
    assert.equal(vueDeSegments(['zzz'], true).inconnue, true);
    assert.equal(vueDeSegments(['tous', 'x'], true).inconnue, true);
    for (const x of [[], null, undefined, 'x', [''], 12]) assert.doesNotThrow(() => vueDeSegments(x, true));
    assert.equal(HAUSSES_A_VUES, true);
  });
});

describe('P9.5 l’état gardé', () => {
  const plein = () => ({ ...etatInitial('tous'), recherche: 'rond', tri: { critere: 'ecart_pct', sens: 'asc' }, page: 2, ligneOuverte: 'ref:ref-rond', masques: { 'ref:ref-rond': ['art-rond'] }, filtresAjoutes: { fournisseurs: ['Aciers'], poids: ['A'], etat: 'suggere', hausses: true, discussion: false } });
  test('P9.5 initial, changement de vue, validité', () => {
    assert.equal(etatValide(etatInitial()), true);
    assert.equal(etatInitial('zzz').vue, 'a-traiter');
    const e = plein(); const avant = JSON.stringify(e);
    const c = etatApresChangementDeVue(e, 'a-negocier');
    assert.equal(JSON.stringify(e), avant);
    assert.deepEqual([c.vue, c.recherche, c.page, c.ligneOuverte, c.tri, c.masques, c.filtresAjoutes], ['a-negocier', '', 0, null, e.tri, e.masques, etatInitial().filtresAjoutes]);
    assert.notEqual(c.masques, e.masques);
    assert.equal(etatValide(plein()), true);
    const mauvais = [null, [], {}, 'x', () => {}, { ...plein(), extra: 1 }, { ...plein(), vue: 'zzz' }, { ...plein(), recherche: 3 }, { ...plein(), page: -1 }, { ...plein(), page: 1.5 }, { ...plein(), tri: { critere: 'zzz', sens: 'asc' } },
      { ...plein(), tri: { critere: 'depense', sens: 'haut' } }, { ...plein(), filtresAjoutes: { ...plein().filtresAjoutes, etat: 'zzz' } }, { ...plein(), filtresAjoutes: { ...plein().filtresAjoutes, poids: 'A' } },
      { ...plein(), masques: new Map() }, { ...plein(), masques: new Set() }, { ...plein(), masques: { x: () => {} } }, { ...plein(), ligneOuverte: 4 }];
    for (const m of mauvais) assert.equal(etatValide(m), false);
    const sans = plein(); delete sans.page; assert.equal(etatValide(sans), false);
  });
  test('P9.5 départ du poste', () => {
    const e = plein();
    assert.deepEqual(etatDepartDuPoste(e, 'tous'), e);
    assert.notEqual(etatDepartDuPoste(e, 'tous'), e);
    const autre = etatDepartDuPoste(e, 'a-traiter');
    assert.deepEqual([autre.vue, autre.recherche, autre.ligneOuverte, autre.tri], ['a-traiter', '', null, e.tri]);
    assert.deepEqual(etatDepartDuPoste(e, null), e);
    assert.deepEqual(etatDepartDuPoste(null, null), etatInitial('tous'));
    assert.equal(etatDepartDuPoste({ ...e, page: -3 }, 'tous'), null);
    assert.equal(etatDepartDuPoste(undefined, 'tous'), null);
  });
  test('P9.5 JSON sans perte et accepté par le magasin des postes', () => {
    const e = plein();
    assert.deepEqual(JSON.parse(JSON.stringify(e)), e);
    const m = creerMagasinPostes();
    const cle = 'liste:tableauachats/tableau/hausses';
    m.ouvrir({ cle, type: 'liste', titre: 'Hausses de prix', adresse: 'tableauachats/tableau/hausses' });
    m.garderEtat(cle, e);
    assert.deepEqual(m.etatsDe ? m.etatsDe(cle) : e, e);
  });
});

describe('P9.19 interrupteur livré et crochet (node)', () => {
  test('P9.19 allumé ; crochet unique derrière MODE_EMULATEURS ; index.js ne cite ni firebase ni le crochet', () => {
    assert.equal(HAUSSES_A_VUES, true);
    const branche = sansComm(lire('js/modules/achatscommun/hausses-vues-branche.js'));
    assert.equal(branche.match(/__haussesVues/g).length, 1);
    assert.match(branche, /MODE_EMULATEURS && window\.__haussesVues === true/);
    assert.doesNotMatch(lire('js/modules/achatscommun/hausses-vues-branche.js'), /essai/i);
    assert.doesNotMatch(branche, /tableauachats/);
    const index = sansComm((lire('js/modules/tableauachats/index.js') + lire('js/modules/tableauachats/ecrans.js')));
    assert.doesNotMatch(index, /firebase|__haussesVues/);
    assert.match(index, /vues: \{/);
    for (const f of readdirSyncJs()) if (f !== 'js/modules/achatscommun/hausses-vues-branche.js') assert.doesNotMatch(lire(f), /__haussesVues/);
  });
  test('P9.19 carte() sans `apres` garde sa ligne d’origine', () => {
    const c = lire('js/modules/tableauachats/composants.js');
    assert.ok(c.includes("h('h3', {}, titre, iconeInfo(aide, titre)), ...enfants);"));
    assert.match(c, /if \(apres\)/);
  });
  test('P9.19 les deux appelants de la coque passent `poste` (déjà acquis par P6)', () => {
    assert.match(lire('js/main.js'), /poste/);
    assert.match(lire('js/os/espace-modules.js'), /poste/);
  });
});

function readdirSyncJs() {
  const sortie = [];
  const marcher = (d) => { for (const e of readdirSyncAvecTypes(join(RACINE, d))) { const p = `${d}/${e.name}`; if (e.isDirectory()) marcher(p); else if (p.endsWith('.js')) sortie.push(p); } };
  marcher('js');
  return sortie;
}
const readdirSyncAvecTypes = (d) => readdirSync(d, { withFileTypes: true });

describe('P9.22 verrous statiques', () => {
  const AJOUTES = ['js/modules/tableauachats/vues-hausses.js', 'js/modules/tableauachats/etat-hausses.js'];
  test('P9.22 fichiers ajoutés : purs, sans stockage ni réseau, sans nom propre', () => {
    for (const f of AJOUTES) {
      const code = sansComm(lire(f));
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|localStorage|sessionStorage|setTimeout|\bdocument\b|\bwindow\b|firebase|fetch/);
      assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/);
      for (const m of code.matchAll(/from '([^']+)'/g)) assert.ok(/^\.\/|^\.\.\/achatscommun\//.test(m[1]), `${f} importe ${m[1]}`);
    }
    for (const f of [...AJOUTES, 'js/modules/achatscommun/hausses-vues-branche.js']) assert.doesNotMatch(lire(f), /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
    assert.doesNotMatch(sansComm(lire('js/modules/achatscommun/hausses-vues-branche.js')), /tableauachats/);
  });
  test('P9.22 le menu ne change pas ; index.js passe `vues`', () => {
    assert.doesNotMatch(lire('js/os/registre.js'), /hausses\/dev|hausses\/tous|hausses\/a-negocier/);
    assert.match((lire('js/modules/tableauachats/index.js') + lire('js/modules/tableauachats/ecrans.js')), /rendreEcran\(conteneur, \{ hausses: surHausses, surPremierNombre, vues: \{/);
  });
  test('P9.22 le tri : les paires cle / titre d’onglet-prix.js sont celles de TRIS_HAUSSES', () => {
    const t = lire('js/modules/tableauachats/onglet-prix.js');
    const bloc = t.slice(t.indexOf('const COLONNES = ['), t.indexOf('];', t.indexOf('const COLONNES = [')));
    const paires = [...bloc.matchAll(/cle: '(\w+)', titre: ([^,}]+)/g)].map((m) => [m[1], m[2].trim().replace(/^'|'$/g, '')]);
    assert.equal(paires.length, TRIS_HAUSSES.length);
    paires.forEach(([cle, titre], i) => { assert.equal(cle, TRIS_HAUSSES[i].cle); assert.equal(titre === 'TITRE_COLONNE_ETAT' ? 'État' : titre, TRIS_HAUSSES[i].titre); });
  });
  test('P9.22 onglet-prix.js garde les verrous N3-B', () => {
    const t = sansComm(lire('js/modules/tableauachats/onglet-prix.js'));
    assert.equal(t.match(/'–'/g).length, 1);
    assert.doesNotMatch(t, /'—'/);
    assert.equal(t.match(/badgeAvecBulle\('Peu de données', /g).length, 2);
    assert.doesNotMatch(t, /class: 'ta-neutre', title:/);
    assert.match(t, /remplir\(zonePastilles, \.\.\.boutonsEtat, infoEtats, poids\.element,/);
  });
});

describe('N19 la vue « Négociations » de la table', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const ligne = (id, o) => ({ article_fournisseur_id: id, en_hausse: true, a_traiter: false, decision: null, decision_id: null, ...o });
  const hausses = [
    ligne('a', { a_traiter: true }),
    ligne('b', { decision: 'a_negocier', decision_id: 'db' }),
    ligne('c', { decision: 'a_negocier', decision_id: 'dc' }),
    ligne('d', { decision: 'acceptee', decision_id: 'dd' }),
  ];
  const negociations = [{ article_fournisseur_id: 'c', decision_id: 'dc', etat_discussion: 'en_discussion', decide_le: '2026-01-01' }];
  const lectures = { aTraiter: new Set(['a']), hausses, negociations };
  test('N19 = exactement l’union de « À négocier » et « En discussion » ; les autres vues gardent leur état unique', () => {
    const union = [...idsDeLaVue('a-negocier', ids, lectures), ...idsDeLaVue('en-discussion', ids, lectures)].sort();
    assert.deepEqual([...idsDeLaVue('negociations', ids, lectures)].sort(), union);
    assert.deepEqual(union, ['b', 'c']);
    assert.equal(vueParId('a-negocier').criteres.etat, 'a_negocier');
    assert.equal(vueParId('en-discussion').criteres.etat, 'en_discussion');
    assert.equal(vueParId('negociations').libelleMenu, null);
    assert.equal(TEXTES_VIDE_VUE.negociations, 'Aucune négociation en cours.');
  });
  test('N19 lisible comme « À négocier » ; adresse propre', () => {
    assert.equal(vueLisible('negociations', { hausses: [] }), true);
    assert.equal(vueLisible('negociations', { hausses: null }), false);
    assert.equal(adresseDeVue('negociations', true), 'tableauachats/tableau/hausses/negociations');
  });
  test('N19 la pastille d’une ligne mêlée montre l’étape de négociation la plus urgente, la bulle détaille tout ; ailleurs, rien ne change', () => {
    const e = etatLigneDeLaVue('negociations', ['a', 'b', 'c'], hausses, negociations);
    assert.deepEqual([e.cle, e.libelle, e.plus, e.bulle], ['a_negocier', 'À négocier +2', 2, '1 à décider · 1 à négocier · 1 en discussion']);
    assert.equal(etatLigneDeLaVue('tous', ['a', 'b', 'c'], hausses, negociations).cle, 'a_traiter');
    assert.equal(etatLigneDeLaVue('negociations', ['a'], hausses, negociations).cle, 'a_traiter');
    assert.equal(etatLigneDeLaVue('negociations', [], hausses, negociations), null);
  });
});
