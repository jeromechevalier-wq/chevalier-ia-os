// La mémoire des catégories (190, 24/12/2026) : les liens donnés à l'étoile (MC-1), la porte du serveur (MC-2), une base sans 190 (MC-3). Données INVENTÉES. La base : outils/base/tests/190_memoire_categories.sql.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liensDesCategories, categoriesParEndroit, MOTS_HABITUDE, categorieDeduite } from '../js/modules/achatsfactures/categories-logique.js';
import { creerDonneesCategories, COLONNES_CATEGORIES_FACTURE, COLONNES_CATEGORIES_RETENUES } from '../js/modules/achatsfactures/categories-donnees.js';
import { creerEtoilesLiens, doitDemander } from '../js/modules/regles/etoile-lien.js';
import { MOTS_LIEN_CATEGORIE_ARTICLE, TEXTES_LIEN_IA } from '../js/modules/regles/textes.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';
import { validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, REFUS_CATEGORIES } from '../functions/src/base/achats-base.js';

const L = (n, o = {}) => ({ endroit: `ligne:l${n}`, ligne_id: `l${n}`, designation: `Article ${n}`, cle: `c:r ${n}`, etat: 'herite', categorie: 'fournitures', categorie_sans_clic: 'fournitures', lien_id: null, lien_categorie: null, mode_ia: null, validations_de_suite: 0, retenable: true, ...o });

describe('MC-1 les liens donnés à l’étoile', () => {
  test('un lien par ligne, jamais pour un bon ni toute la facture ; ses propres phrases', () => {
    const liens = liensDesCategories([{ endroit: 'facture', ligne_id: null }, { endroit: 'bon:8812', ligne_id: null }, L(1, { lien_id: 'x', lien_categorie: 'outils', mode_ia: 'auto', validations_de_suite: '2' }), L(2, { designation: null, retenable: false })]);
    assert.deepEqual(liens.map((l) => [l.endroit, l.lien_id, l.choix_id, l.mode_ia, l.validations_de_suite, l.retenable]), [['ligne:l1', 'x', 'outils', 'auto', 2, true], ['ligne:l2', null, null, null, 0, false]]);
    assert.equal(liens[0].mots, MOTS_LIEN_CATEGORIE_ARTICLE);
    assert.equal(doitDemander({ ...liens[0], mode_ia: 'manuel', validations_de_suite: 3 }, 'outils'), true);
    assert.equal(doitDemander({ ...liens[0], mode_ia: 'manuel', validations_de_suite: 3 }, 'materiaux'), false);
  });
  test('l’automatique dit vrai ; les deux autres choix gardent leur phrase ; la question dit le nombre', () => {
    assert.match(MOTS_LIEN_CATEGORIE_ARTICLE.choix.auto, /quand l’automatique des catégories sera installé/);
    assert.deepEqual([MOTS_LIEN_CATEGORIE_ARTICLE.choix.manuel, MOTS_LIEN_CATEGORIE_ARTICLE.choix.sans_ia], [TEXTES_LIEN_IA.choix.manuel, TEXTES_LIEN_IA.choix.sans_ia]);
    assert.equal(MOTS_LIEN_CATEGORIE_ARTICLE.question('x', 3), 'Validé 3 fois de suite pour cet article. Toujours automatiquement ?');
    assert.equal(MOTS_HABITUDE.sousLaLigne('Matériaux', 'Fournitures'), 'D’habitude : Matériaux. Sans clic, la ligne reste en Fournitures.');
    assert.equal(MOTS_HABITUDE.sousLaLigne('Matériaux', null), 'D’habitude : Matériaux. Sans clic, la ligne reste à choisir.');
  });
  test('232 la catégorie déduite du compte (proposée sans lien) dit « suggéré » ; une habitude (un lien) garde « d’habitude » ; base sans 232 : jamais « suggéré »', () => {
    assert.equal(MOTS_HABITUDE.marqueListeSuggere, '(suggéré)');
    assert.equal(MOTS_HABITUDE.sousLaLigneSuggere('Matériaux', 'Fournitures'), 'Suggéré : Matériaux. Sans clic, la ligne reste en Fournitures.');
    assert.equal(MOTS_HABITUDE.sousLaLigneSuggere('Matériaux', null), 'Suggéré : Matériaux. Sans clic, la ligne reste à choisir.');
    const rangees = [
      { endroit: 'facture', ligne_id: null, bon_numero: null, etat: 'a_choisir', categorie: null },
      { endroit: 'bon:1', ligne_id: null, bon_numero: '1', etat: 'propose', categorie: 'materiaux' },   // toutes ses lignes : la même catégorie déduite
      { endroit: 'bon:2', ligne_id: null, bon_numero: '2', etat: 'propose', categorie: 'outils' },      // une habitude
      { endroit: 'bon:3', ligne_id: null, bon_numero: '3', etat: 'valide', categorie: 'engins' },
      L(1, { bon_numero: '1', etat: 'a_choisir', raison: 'au_dessus' }), L(2, { bon_numero: '1', etat: 'a_choisir', raison: 'au_dessus' }),
      L(3, { bon_numero: '2', etat: 'a_choisir', raison: 'au_dessus', lien_id: 'x', lien_categorie: 'outils' }),
      L(4, { bon_numero: '3', etat: 'propose', categorie: 'materiaux' }),                                  // déduite : pas de lien
      L(5, { bon_numero: '3', etat: 'propose', categorie: 'outils', lien_id: 'y', lien_categorie: 'outils' }),
      L(6, { bon_numero: '3', etat: 'herite', categorie: 'engins' }),
    ];
    assert.deepEqual(['facture', 'bon:1', 'bon:2', 'bon:3', 'ligne:l1', 'ligne:l4', 'ligne:l5', 'ligne:l6', 'ligne:inconnue'].map((e) => categorieDeduite(rangees, e)),
      [false, true, false, false, false, true, false, false, false]);
    assert.equal(categorieDeduite([{ endroit: 'facture', ligne_id: null, etat: 'propose', categorie: 'materiaux' }, L(1, { etat: 'a_choisir' })], 'facture'), true);
    assert.equal(categorieDeduite([{ endroit: 'facture', ligne_id: null, etat: 'propose', categorie: 'materiaux' }, L(1, { etat: 'a_choisir', lien_id: 'x', lien_categorie: 'materiaux' })], 'facture'), false);
    assert.equal(categorieDeduite(null, 'facture'), false);
  });
  test('un réglage choisi avant le premier choix : le lien qui naît le prend, avec le mode vu', async () => {
    const regles = [];
    const etoiles = creerEtoilesLiens({ regler: async (...a) => { regles.push(a); } });
    etoiles.mettre(liensDesCategories([L(1, { lien_id: 'neuf', lien_categorie: 'materiaux', mode_ia: 'manuel' })]));
    assert.equal(await etoiles.apresChoix([{ endroit: 'ligne:l1', choixId: 'materiaux' }]), false); // rien n'attendait : rien n'est réglé
    assert.deepEqual(regles, []);
  });
});

describe('MC-2 la porte', () => {
  const U = (n) => `dddddddd-0000-4000-8000-00000000000${n}`;
  const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
    cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const fn = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
  const FONCTIONS = [fn('regler_mode_categorie', ['p_id', 'p_mode', 'p_mode_vu'], ['uuid', 'text', 'text']), fn('supprimer_lien_categorie', ['p_id'], ['uuid'])];
  function monter({ fonctions = FONCTIONS, refuse = null } = {}) {
    const appels = [];
    const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, estCompteAutorise: async () => true, comptesEssai: ['titulaire@exemple.fr'], ouvrirConnexion: async () => ({ liberer() {}, async interroger(sql, valeurs) {
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      const f = /"(regler_mode_categorie|supprimer_lien_categorie)"/.exec(sql)?.[1];
      if (!f) return { rows: [] };
      appels.push([f, valeurs]);
      if (refuse) throw Object.assign(new Error('texte interne'), { code: 'P0001', detail: refuse });
      return { rows: [{ valeur: U(1) }] };
    } }) });
    return { appels, service };
  }
  const ECRAN = { voie: 'navigateur', email: 'personne@exemple.fr' };
  const CORPS = { regler_mode_categorie: { action: 'regler_mode_categorie', id: U(1), mode: 'auto', mode_vu: 'manuel' }, supprimer_lien_categorie: { action: 'supprimer_lien_categorie', id: U(1) } };
  const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
  test('les deux gestes, par tout compte à l’écran', async () => {
    const { appels, service } = monter();
    for (const corps of Object.values(CORPS)) assert.deepEqual(await service.executer(ECRAN, corps), { ok: true, lien_id: U(1) });
    assert.deepEqual(appels[0][1].slice(0, 3), [U(1), 'auto', 'manuel']);
  });
  test('jamais n8n ni l’assistant ; refus en français ; base sans 190 : « pas encore installée »', async () => {
    for (const corps of Object.values(CORPS)) {
      for (const qui of [{ voie: 'n8n' }, { voie: 'assistant', email: 'titulaire@exemple.fr' }]) {
        const x = monter();
        assert.equal((await refus(x.service.executer(qui, corps)))?.statut, 403, `${corps.action} ${qui.voie}`);
        assert.equal(x.appels.length, 0);
      }
      assert.match((await refus(monter({ fonctions: [] }).service.executer(ECRAN, corps))).message, /pas encore install/);
      for (const [detail, [statut, phrase]] of Object.entries(REFUS_CATEGORIES)) {
        const e = await refus(monter({ refuse: detail }).service.executer(ECRAN, corps));
        assert.deepEqual([e.statut, e.message], [statut, phrase], `${corps.action} ${detail}`);
      }
      assert.ok(ACTIONS_PAR_LA_PORTE[corps.action] === corps.action && ACTIONS_PORTE_SEULEMENT.includes(corps.action));
    }
    assert.match(REFUS_CATEGORIES.a_change[1], /^Ce réglage vient de changer/);
  });
  test('les vues se lisent à l’écran seulement ; les tables jamais ; l’apprentissage ne s’appelle pas par n8n', () => {
    for (const v of ['v_categories_facture', 'v_carnet_categories']) assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v) && !LECTURES_ASSISTANT.includes(v), v);
    for (const t of ['carnet_categories', 'carnet_categories_verdicts']) assert.ok(LECTURES_INTERDITES_N8N.includes(t) && !LECTURES_NAVIGATEUR.includes(t), t);
    for (const f of ['regler_mode_categorie', 'supprimer_lien_categorie', 'retenir_categorie_du_geste', 'carnet_categories_retenir', 'carnet_categories_noter', 'categories_de_facture']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
  });
});

describe('MC-3 une base sans 190', () => {
  const client = (lire) => ({ client: { lire }, actions: { appelerActionMetier: async () => ({ ok: true }) } });
  const absente = async () => { throw Object.assign(new Error('Table ou vue inconnue.'), { code: 'relation_inconnue', statut: 404, status: 404 }); };
  test('la fiche et les Réglages : rien, sans erreur ; une panne : rien dans la fiche, une erreur dans les Réglages', async () => {
    const sans = creerDonneesCategories(client(absente));
    assert.deepEqual([await sans.lireCategoriesFacture('f'), await sans.lireCategoriesRetenues()], [null, null]);
    const panne = creerDonneesCategories(client(async () => { throw new Error('panne'); }));
    assert.equal(await panne.lireCategoriesFacture('f'), null);
    await assert.rejects(panne.lireCategoriesRetenues(), /panne/);
    assert.equal(await creerDonneesCategories(client(async () => ({ lignes: [], tronque: true }))).lireCategoriesFacture('f'), null);
    assert.deepEqual([liensDesCategories(null), categoriesParEndroit(null)], [null, null]);
  });
  test('les colonnes lues existent dans la migration', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/190_memoire_categories.sql', import.meta.url), 'utf8');
    const vue = (nom) => new RegExp(`create or replace view public\\.${nom} [\\s\\S]*?;\\n`).exec(sql)[0];
    for (const c of COLONNES_CATEGORIES_FACTURE) assert.match(vue('v_categories_facture'), new RegExp(`\\b${c}\\b`), c);
    for (const c of COLONNES_CATEGORIES_RETENUES) assert.match(vue('v_carnet_categories'), new RegExp(`\\b${c}\\b`), c);
  });
});
