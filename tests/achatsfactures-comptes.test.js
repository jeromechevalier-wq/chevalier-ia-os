// L'étape « Comptes » (181, 23/12/2026) : l'affichage sans navigateur (CO-1…), la porte du serveur (CO-5…) et la passe automatique (CO-8). Données et numéros de compte INVENTÉS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTS_COMPTES, propositionsComptes, resteComptes, phraseResteComptes, pourcentageComptes, comptesDuMenu, corpsCompte, sousTitreCompte, liensDesComptes, lignesComptes, comptesCsv, phraseIncomplet, bornesPeriode, ENTETES_COMPTES, motEtatCompte, phraseDHabitude, marqueProposition, carnetRange } from '../js/modules/achatsfactures/comptes-logique.js';
import { MOTS_LIEN_COMPTE_ARTICLE } from '../js/modules/regles/textes.js';
import { creerDonneesComptes, COLONNES_CARNET, COLONNES_COMPTES_FACTURE } from '../js/modules/achatsfactures/comptes-donnees.js';
import { ETAPES_FACTURE } from '../js/modules/achatsfactures/memoire-pdf-onglet.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';
import { validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, REFUS_COMPTES } from '../functions/src/base/achats-base.js';
import { passerComptesAuto, SQL_COMPTES_AUTO, SQL_COMPTES_AUTO_INSTALLE } from '../functions/src/base/comptes-auto.js';

const F = (o = {}) => ({ endroit: 'facture', ligne_id: null, etat: 'propose', compte_id: 'a', confirme: false, source: 'habituel', categorie: 'materiaux', ...o });
const L = (n, o = {}) => ({ endroit: `ligne:${n}`, ligne_id: `l${n}`, designation: `Article ${n}`, montant_ht: '100.00', etat: 'herite', compte_id: 'a', confirme: false, ...o });
const COMPTES = [['a', '601000', 'Achats de matières', true], ['b', '606300', 'Petit équipement', true], ['c', '615000', 'Entretien', false], ['d', '609999', 'Ancien', true, true]].map(([id, numero, libelle, utile, archive = false]) => ({ id, numero, libelle, utile, archive }));

test('CO-1 ce qui reste, ce qui se valide, le pourcentage : une proposition ne compte jamais comme choisie', () => {
  const r = [L(1), F(), L(2, { etat: 'propose', compte_id: 'b' }), L(3, { etat: 'a_choisir', compte_id: null })];
  assert.deepEqual(propositionsComptes(r).map((x) => x.endroit), ['facture', 'ligne:2']);
  assert.equal(phraseResteComptes(resteComptes(r)), 'Reste : 1 ligne à choisir');
  assert.deepEqual(pourcentageComptes(r), { pct: 0, complet: false });
  const fait = [F({ etat: 'valide', confirme: true }), L(1, { confirme: true }), L(2, { confirme: true }), L(3, { etat: 'a_choisir', compte_id: null })];
  assert.deepEqual(pourcentageComptes(fait), { pct: 66, complet: false });
  assert.deepEqual(pourcentageComptes(fait.slice(0, 3)), { pct: 100, complet: true });
  // Facture « à choisir » : les lignes qui la suivent restent à choisir. Chaque ligne a le sien : la facture n'a rien à dire.
  assert.equal(resteComptes([F({ etat: 'a_choisir', compte_id: null }), L(1, { compte_id: null })]), 1);
  assert.deepEqual(pourcentageComptes([F({ etat: 'par_ligne', compte_id: null }), L(1, { etat: 'valide', confirme: true })]), { pct: 100, complet: true });
  // Cas vides : sans ligne lue ; montant illisible.
  assert.deepEqual([resteComptes([F({ etat: 'a_choisir', compte_id: null })]), pourcentageComptes([F()])], [1, { pct: 0, complet: false }]);
  assert.deepEqual(pourcentageComptes([F(), L(1, { montant_ht: null })]), { pct: null, complet: false });
});

test('CO-1b le pourcentage tombe juste : 29 € choisis sur 50 € font 58 %, pas 57 (29 centimes sur 50 aussi)', () => {
  const deux = (a, b) => [F({ etat: 'par_ligne', compte_id: null }), L(1, { montant_ht: a, confirme: true }), L(2, { montant_ht: b, etat: 'a_choisir', compte_id: null })];
  assert.deepEqual(pourcentageComptes(deux('29.00', '21.00')), { pct: 58, complet: false });
  assert.deepEqual(pourcentageComptes(deux('0.29', '0.21')), { pct: 58, complet: false });
  assert.deepEqual(pourcentageComptes(deux('-29.00', '-21.00')), { pct: 58, complet: false });
});

test('CO-2 la liste : la proposition, les utiles, les autres seulement demandés ou cherchés ; un compte retiré jamais', () => {
  const ids = (o) => { const m = comptesDuMenu(COMPTES, o); return [m.propose?.id ?? null, m.utiles.map((c) => c.id), m.autres.map((c) => c.id)]; };
  assert.deepEqual(ids({ proposeId: 'b' }), ['b', ['a'], []]);
  assert.deepEqual(ids({ tous: true }), [null, ['a', 'b'], ['c']]);
  assert.deepEqual(ids({ saisie: '615' }), [null, [], ['c']]);
  assert.deepEqual(ids({ saisie: 'equipement', proposeId: 'a' }), [null, ['b'], []]);
  assert.deepEqual(ids({ saisie: 'ancien' }), [null, [], []]);
});

test('CO-3 le geste envoyé porte ce que l’écran a vu ; les mots sous la case ; l’étoile est celle de l’article', () => {
  assert.deepEqual(corpsCompte('f', L(1, { ordre: '7' }), { reponse: 'compte', compteId: 'b' }), { facture_id: 'f', niveau: 'ligne', ligne_id: 'l1', reponse: 'compte', compte_id: 'b', ordre_vu: 7 });
  assert.deepEqual(corpsCompte('f', F(), { reponse: 'a_choisir' }), { facture_id: 'f', niveau: 'facture', ligne_id: null, reponse: 'a_choisir', compte_id: null, ordre_vu: null });
  assert.equal(sousTitreCompte(F()), 'Catégorie : Matériaux · d’après la catégorie');
  assert.equal(sousTitreCompte(L(1, { etat: 'a_choisir', raison: 'aucun' })), null);
  assert.deepEqual(liensDesComptes([F(), L(1, { lien_id: 'x', lien_compte_id: 'b', mode_ia: 'auto', retenable: true })]).map((l) => [l.endroit, l.texte_lu, l.choix_id, l.mode_ia]), [['facture', 'Compte de la facture', undefined, undefined], ['ligne:1', 'Article 1', 'b', 'auto']]); // 24/12/2026 (186) : la facture a son étoile
  assert.ok(ETAPES_FACTURE.includes('comptes'));
});

test('CO-4 le tableau : une rangée par facture et compte, au centime ; avoir en moins ; tests dehors ; ce qui manque est dit', () => {
  const m = (o) => ({ facture_id: 'f1', numero: 'F-1', date_facture: '2026-12-02', mois: '2026-12-01', type_document: 'facture', fournisseur: 'Fournisseur A', ou: 'stock', chantier_id: null, chantier_nom: null, categorie: 'materiaux',
    compte_id: 'a', compte_numero: '601000', compte_libelle: 'Achats', etat_compte: 'valide', montant_ht: '0.10', test: false, ...o });
  const tout = [m(), m({ montant_ht: '0.20' }), m({ compte_id: 'b', compte_numero: '606300' }), m({ facture_id: 'f2', type_document: 'avoir', montant_ht: '-100.00', etat_compte: 'propose' }), m({ facture_id: 'f3', test: true }), m({ montant_ht: null })];
  assert.deepEqual(lignesComptes(tout).map((x) => x.montant_ht), [0.3, 0.1, -100]);
  const csv = comptesCsv(tout);
  assert.ok(ENTETES_COMPTES.every((e) => csv.includes(e)) && /Avoir/.test(csv) && /Proposé, à valider/.test(csv) && /Stock/.test(csv));
  assert.match(phraseIncomplet(tout), /^1 facture avec/);
  assert.equal(phraseIncomplet([m()]), null);
  assert.deepEqual([bornesPeriode(2026, 12), bornesPeriode(2026, 9), bornesPeriode(2026)], [{ du: '2026-12-01', avant: '2027-01-01' }, { du: '2026-09-01', avant: '2026-10-01' }, { du: '2026-01-01', avant: '2027-01-01' }]);
});

describe('la porte', () => {
  const U = (n) => `dddddddd-0000-4000-8000-00000000000${n}`;
  const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
    cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const fn = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
  const FONCTIONS = [fn('affecter_compte', ['p_facture_id', 'p_niveau', 'p_ligne_id', 'p_reponse', 'p_compte_id', 'p_ordre_vu', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid', 'text', 'uuid', 'bigint', 'text', 'uuid']),
    fn('regler_mode_compte', ['p_id', 'p_mode', 'p_mode_vu'], ['uuid', 'text', 'text']), fn('supprimer_lien_compte', ['p_id'], ['uuid'])];
  function monter({ fonctions = FONCTIONS, refuse = null } = {}) {
    const appels = [];
    const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, estCompteAutorise: async () => true, comptesEssai: ['titulaire@exemple.fr'], ouvrirConnexion: async () => ({ liberer() {}, async interroger(sql, valeurs) {
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      const f = /"(affecter_compte|regler_mode_compte|supprimer_lien_compte)"/.exec(sql)?.[1];
      if (!f) return { rows: [] };
      appels.push([f, valeurs]);
      if (refuse) throw Object.assign(new Error('texte interne'), { code: 'P0001', detail: refuse });
      return { rows: [{ valeur: f === 'affecter_compte' ? { resultat: 'ecrit', ordre: 3, interne: 'jamais rendu' } : U(1) }] };
    } }) });
    return { appels, service };
  }
  const ECRAN = { voie: 'navigateur', email: 'lea@exemple.fr' };
  const CORPS = { affecter_compte: { action: 'affecter_compte', facture_id: U(1), niveau: 'ligne', ligne_id: U(2), reponse: 'compte', compte_id: U(3), ordre_vu: null }, regler_mode_compte: { action: 'regler_mode_compte', id: U(1), mode: 'auto', mode_vu: 'manuel' },
    supprimer_lien_compte: { action: 'supprimer_lien_compte', id: U(1) } };
  const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };

  test('CO-5 les trois gestes, par tout compte à l’écran ; la réponse ne porte que ce qui est prévu', async () => {
    const { appels, service } = monter();
    const r = await service.executer(ECRAN, CORPS.affecter_compte);
    assert.deepEqual([r.ok, r.resultat, r.ordre, 'interne' in r], [true, 'ecrit', 3, false]);
    assert.deepEqual(appels[0][1].slice(0, 7), [U(1), 'ligne', U(2), 'compte', U(3), null, 'lea@exemple.fr']);
    assert.deepEqual(await service.executer(ECRAN, CORPS.regler_mode_compte), { ok: true, lien_id: U(1) });
    assert.deepEqual(await service.executer(ECRAN, CORPS.supprimer_lien_compte), { ok: true, lien_id: U(1) });
  });
  test('CO-6 jamais n8n ni l’assistant ; refus en français ; base sans 181 : « pas encore installés »', async () => {
    for (const corps of Object.values(CORPS)) {
      for (const qui of [{ voie: 'n8n' }, { voie: 'assistant', email: 'titulaire@exemple.fr' }]) {
        const x = monter();
        assert.equal((await refus(x.service.executer(qui, corps)))?.statut, 403, `${corps.action} ${qui.voie}`);
        assert.equal(x.appels.length, 0);
      }
      assert.match((await refus(monter({ fonctions: [] }).service.executer(ECRAN, corps))).message, /pas encore install/);
      for (const [detail, [statut, phrase]] of Object.entries(REFUS_COMPTES)) {
        const e = await refus(monter({ refuse: detail }).service.executer(ECRAN, corps));
        assert.deepEqual([e.statut, e.message], [statut, phrase], `${corps.action} ${detail}`);
      }
      assert.ok(ACTIONS_PAR_LA_PORTE[corps.action] === corps.action && ACTIONS_PORTE_SEULEMENT.includes(corps.action));
    }
  });
  test('CO-7 les vues se lisent à l’écran seulement ; les tables jamais ; les fonctions du serveur ne s’appellent pas par n8n', () => {
    for (const v of ['v_comptes_facture', 'v_comptes_comptables', 'v_carnet_comptes', 'v_comptes_montants', 'v_comptes_revenir']) assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v) && !LECTURES_ASSISTANT.includes(v), v);
    for (const t of ['comptes_comptables', 'carnet_comptes', 'carnet_comptes_verdicts', 'comptes_factures']) assert.ok(LECTURES_INTERDITES_N8N.includes(t) && !LECTURES_NAVIGATEUR.includes(t), t);
    for (const f of ['affecter_compte', 'regler_mode_compte', 'supprimer_lien_compte', 'charger_comptes', 'valider_comptes_auto', 'carnet_noter_facture', 'carnet_oublier_article', 'carnet_oublier_facture']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
  });
});

test('CO-8 la passe automatique : la voie du robot, une borne, des nombres au journal ; sans 181 ou en panne, la routine continue', async () => {
  const robot = { voie: 'robot_regles', utilisateur: 'robot:regles' };
  const passer = async (interroger) => {
    const lignes = []; const vus = [];
    await passerComptesAuto({ config: {}, robot, journal: (l) => lignes.push(l), acces: { dansTransaction: async (_c, qui, lecture, f) => { vus.push([qui, lecture]); return f({ interroger: async (sql, v) => { vus.push([sql, v]); return interroger(sql); } }); } } });
    return { lignes, vus };
  };
  const ok = await passer((sql) => ({ rows: [sql === SQL_COMPTES_AUTO_INSTALLE ? { installe: true } : { r: { cases: 4, factures: 2, erreurs: 1 } }] }));
  assert.deepEqual(ok.vus, [[robot, false], [SQL_COMPTES_AUTO_INSTALLE, undefined], [SQL_COMPTES_AUTO, [100]]]);
  assert.deepEqual(ok.lignes.map((l) => [l.code, l.nombre]), [['comptes_poses', 4], ['factures_passees', 1]]);
  const sans = await passer(() => ({ rows: [{ installe: false }] }));
  assert.deepEqual([sans.vus.length, sans.lignes], [2, []]);
  const panne = await passer(() => { throw Object.assign(new Error('Fournisseur A : secret'), { code: '57014' }); });
  assert.deepEqual(panne.lignes, [{ action: 'comptes_auto', statut: 'erreur', code: 'base:57014' }]);
  assert.match(readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8'), /await passerComptesAuto\(/);
});

test('CO-9 lire : vue absente ou aucun compte = pas d’erreur ; panne ou lecture coupée = erreur', async () => {
  const donnees = (lire) => creerDonneesComptes({ client: { lire }, actions: {} });
  assert.equal((await donnees(async () => { throw Object.assign(new Error('x'), { statut: 404 }); }).lireComptesFacture('f')).absente, true);
  const vues = [];
  const vide = await donnees(async (v) => { vues.push(v); return { lignes: [] }; }).lireComptesFacture('f');
  assert.deepEqual([vide.absente, vide.comptes, vues], [false, [], ['v_comptes_comptables']]);
  await assert.rejects(donnees(async () => ({ lignes: [], tronque: true })).lireComptesFacture('f'));
  await assert.rejects(donnees(async () => { throw Object.assign(new Error('x'), { statut: 500 }); }).lireComptesFacture('f'));
  assert.equal(await donnees(async () => { throw Object.assign(new Error('x'), { statut: 404 }); }).lireCarnet(), null);
  const bornes = [];
  await donnees(async (_v, o) => { bornes.push(o.filtres[0][2]); return { lignes: [] }; }).lireMontants(2026);
  assert.deepEqual([bornes.length, bornes[0], bornes[11]], [12, '2026-01-01', '2026-12-01']);
});

test('248 C10 : « Revenir à la proposition » est lue à part : vue absente ou en panne → null (la liste d’avant), sans erreur ; sinon les endroits à oublier', async () => {
  const lire = (revenir) => creerDonneesComptes({ actions: {}, client: { lire: async (v) => {
    if (v === 'v_comptes_revenir') return revenir();
    return { lignes: v === 'v_comptes_comptables' ? COMPTES : [] };
  } } }).lireComptesFacture('f');
  const lever = (statut) => async () => { throw Object.assign(new Error('x'), { statut }); };
  for (const panne of [lever(404), lever(500), async () => ({ lignes: [], tronque: true })]) {
    const r = await lire(panne);
    assert.deepEqual([r.absente, r.revenir], [false, null]);
  }
  assert.deepEqual((await lire(async () => ({ lignes: [{ endroit: 'facture', revenir: false }, { endroit: 'ligne:a', revenir: true }] }))).revenir, ['ligne:a']);
  assert.equal(MOTS_COMPTES.revenir, '↺ Revenir à la proposition');
  assert.equal(corpsCompte('f', { ligne_id: 'a', ordre: 4 }, { reponse: 'revenir' }).reponse, 'revenir');
});

test('CO-10 aucun appel à une IA ni à un service extérieur dans le code des comptes', () => {
  for (const f of ['js/modules/achatsfactures/comptes-logique.js', 'js/modules/achatsfactures/comptes-donnees.js', 'js/modules/achatsfactures/comptes-etape.js', 'js/modules/achatsfactures/comptes-reglages.js', 'functions/src/base/comptes-auto.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /fetch\(|openrouter|https?:/i, f);
  }
});

// ------------------------------------------------------------ le lien « ce fournisseur → ce compte pour toute la facture » (24/12/2026, migration 186)
test('CF-1 la facture : sa clé d’attente et ses phrases ; les mots de la rangée ; « D’habitude » ; la rangée du carnet en tête', () => {
  const lie = (o) => F({ lien_id: 'r', lien_compte_id: 'a', mode_ia: 'manuel', validations_de_suite: 4, retenable: true, ...o });
  const [f, l] = liensDesComptes([lie(), L(1, { designation: 'toute-la-facture', retenable: true })]);
  assert.deepEqual([f.endroit, f.lien_id, f.choix_id, f.retenable, f.cle, l.cle, l.mots], ['facture', 'r', 'a', true, 'toute-la-facture', undefined, MOTS_LIEN_COMPTE_ARTICLE]);
  assert.equal(f.mots.question(f.texte_lu, 4), 'Validé 4 fois de suite pour ce fournisseur. Toujours automatiquement ?');
  const mot = (o) => motEtatCompte(lie(o), COMPTES, 'lea@exemple.fr');
  const parLea = { etat: 'valide', confirme: true, choisi_par: 'lea@exemple.fr', origine: 'personne' };
  assert.equal(mot({ source: 'fournisseur' }), 'proposé, à valider');
  assert.equal(marqueProposition('fournisseur'), '(toujours pour ce fournisseur)');
  assert.equal(sousTitreCompte(lie({ source: 'fournisseur' })), 'Catégorie : Matériaux');
  assert.equal(mot(parLea), 'choisi par toi · retenu pour ce fournisseur');
  assert.equal(mot({ ...parLea, choisi_par: 'marc.b@exemple.fr' }), 'choisi par Marc · retenu pour ce fournisseur');
  assert.equal(mot({ ...parLea, compte_id: 'b' }), 'choisi par toi');
  assert.equal(mot({ ...parLea, mode_ia: 'sans_ia' }), 'choisi par toi');
  assert.equal(mot({ ...parLea, origine: 'automatique', choisi_par: 'robot:regles' }), 'validée automatiquement');
  assert.equal(motEtatCompte(L(1, { etat: 'valide', origine: 'automatique' }), COMPTES), 'validée automatiquement');
  assert.equal(phraseDHabitude(lie({ ...parLea, compte_id: 'b' }), COMPTES), 'D’habitude : 601000 · Achats de matières');
  // Rien à rappeler : même compte, étoile grise, compte retiré, rien de choisi, pas de lien.
  for (const o of [parLea, { ...parLea, compte_id: 'b', mode_ia: 'sans_ia' }, { ...parLea, compte_id: 'b', lien_compte_id: 'd' }, {}, { ...parLea, compte_id: 'b', lien_id: null }]) assert.equal(phraseDHabitude(lie(o), COMPTES), null);
  const n = (id, four, designation) => ({ id, fournisseur_id: four, designation });
  assert.deepEqual(carnetRange([n(1, 'A', 'x'), n(2, 'A', 'z'), n(3, 'A', null), n(4, 'B', null), n(5, 'B', 'y')]).map((x) => x.id), [3, 1, 2, 4, 5]);
  assert.deepEqual(carnetRange([]), []);
});

test('CF2-1 après un remplacement (192) : « retenu pour ce fournisseur », plus de « D’habitude »', () => {
  const r = F({ etat: 'valide', confirme: true, source: null, compte_id: 'b', lien_id: 'r2', lien_compte_id: 'b', mode_ia: 'manuel', validations_de_suite: 0, retenable: true, choisi_par: 'lea@exemple.fr', origine: 'personne' });
  assert.deepEqual([motEtatCompte(r, COMPTES, 'lea@exemple.fr'), phraseDHabitude(r, COMPTES)], ['choisi par toi · retenu pour ce fournisseur', null]);
});

test('CF-2 la passe automatique, facture et lignes ensemble : la voie du robot, le nombre de cases au journal', async () => {
  const robot = { voie: 'robot_regles', utilisateur: 'robot:regles' };
  const lignes = []; const voies = [];
  await passerComptesAuto({ config: {}, robot, journal: (l) => lignes.push(l), acces: { dansTransaction: async (_c, qui, _l, f) => { voies.push(qui); return f({ interroger: async (sql) => ({ rows: [sql === SQL_COMPTES_AUTO_INSTALLE ? { installe: true } : { r: { cases: 2, factures: 1, erreurs: 0 } }] }) }); } } });
  assert.deepEqual([voies, lignes.map((l) => [l.code, l.nombre])], [[robot], [['comptes_poses', 2]]]);
});

test('CF-3 base avec 181 seule : aucune colonne de 186 n’est demandée ; l’étoile de la facture n’est pas réglable, les mots restent ceux d’avant', async () => {
  const sql = readFileSync(new URL('../outils/base/migrations/181_comptes_achats.sql', import.meta.url), 'utf8');
  const vue = (nom) => sql.slice(sql.indexOf(`create or replace view public.${nom} `), sql.indexOf(`comment on view public.${nom} `));
  for (const c of COLONNES_CARNET) assert.match(vue('v_carnet_comptes'), new RegExp(`\\b${c}\\b`), c);
  for (const c of COLONNES_COMPTES_FACTURE) assert.match(vue('v_comptes_facture'), new RegExp(`\\b${c}\\b`), c);
  const avant = F({ etat: 'valide', confirme: true, lien_id: null, lien_compte_id: null, mode_ia: null, validations_de_suite: 0, retenable: false, choisi_par: 'lea@exemple.fr', origine: 'personne' });
  const lu = await creerDonneesComptes({ client: { lire: async (v) => ({ lignes: v === 'v_comptes_comptables' ? COMPTES : [avant] }) }, actions: {} }).lireComptesFacture('f');
  assert.equal(liensDesComptes(lu.rangees)[0].retenable, false);
  assert.deepEqual([motEtatCompte(avant, lu.comptes, 'lea@exemple.fr'), phraseDHabitude(avant, lu.comptes)], ['choisi par toi', null]);
});
