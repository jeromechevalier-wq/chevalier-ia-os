// La liste de choix unique (23/12/2026, spec « Une seule liste de choix »), hors navigateur. Les critères LC-1 à LC-11, un test nommé par numéro :
//   LC-1 les quatre états ; LC-2 le petit texte sous la case ; LC-3 le gabarit est le seul (aucun écran branché ne refait sa liste) ; LC-4 l'automatique fait partie du gabarit ;
//   LC-5 la porte `poser_agence` ; LC-6 ses refus en français ; LC-7 base sans la migration 175 ; LC-8 qui a posé l'agence ; LC-9 les feuilles de style et les textes ;
//   LC-10 la porte `retirer_agence` (« À choisir ») ; LC-11 l'entrée « À choisir » du gabarit.
// La base : outils/base/tests/175_agence_enregistree_tout_de_suite.sql (LC-B1 à LC-B8) ; à l'écran : tests/e2e/achatsfactures-liste-de-choix.spec.js. Données inventées (exemple.fr).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { etatDeChoix, placerAChoisir } from '../js/modules/regles/liste-choix.js';
import { AUTO_DISPONIBLE } from '../js/modules/regles/etoile.js';
import { AUTEUR_AUTO, TEXTES_LISTE, MODES_ETOILE, NOMS_CASES } from '../js/modules/regles/textes.js';
import { auteurDeLAgence } from '../js/modules/achatsfactures/fiche-sans-rouvrir-logique.js';
import { MOTS_OU } from '../js/modules/achatsfactures/affectation-mots.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { UTILISATEUR_ROBOT_REGLES, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_POSER_AGENCE, MESSAGE_POSER_AGENCE_PAS_INSTALLE, reponseAgencePosee } from '../functions/src/base/achats-base.js';
import { SQL_FOURNISSEUR_DE_L_AGENCE } from '../functions/src/base/compter-facture.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
/** Le code sans ses commentaires. */
const code = (chemin) => lire(chemin).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const F = '00000000-0000-4000-8000-000000000001';
const A1 = '00000000-0000-4000-8000-000000000011';
const A2 = '00000000-0000-4000-8000-000000000012';

describe('LC-1 et LC-2 l’état d’une case', () => {
  test('LC-1 le choix enregistré passe avant la proposition ; « sans IA » ne propose rien ; réglage pas lu : comme « je valide moi-même »', () => {
    assert.equal(etatDeChoix(), 'a_choisir');
    for (const mode of ['manuel', 'auto', null]) assert.equal(etatDeChoix({ proposition: A1, mode }), 'propose', String(mode)); // « auto » pas encore validée par le moteur : encore une proposition
    assert.equal(etatDeChoix({ proposition: A1, mode: 'sans_ia' }), 'a_choisir');
    assert.equal(etatDeChoix({ valeur: A2, proposition: A1, auteur: 'essai@exemple.fr' }), 'valide');
    assert.equal(etatDeChoix({ valeur: A2, mode: 'sans_ia' }), 'valide');
  });
  test('LC-2 validée par le moteur : « auto » ; son auteur est celui que la base réserve à la voie du robot', () => {
    assert.equal(etatDeChoix({ valeur: A2, auteur: AUTEUR_AUTO }), 'auto');
    assert.equal(AUTEUR_AUTO, UTILISATEUR_ROBOT_REGLES);
  });
});

describe('LC-3 et LC-4 un seul gabarit', () => {
  test('LC-3 l’étape et la case « Agence » passent par le gabarit : plus de menu ni de champ écrits chez elles', () => {
    const etape = code('js/modules/achatsfactures/affectation-etape.js');
    const fiche = code('js/modules/achatsfactures/examiner.js');
    for (const c of [etape, fiche]) assert.match(c, /from '\.\.\/regles\/liste-choix\.js'/);
    for (const m of ["'etape-menu-entree'", "'etape-menu-liste'", "'etape-case-zone'", "role: 'listbox'"]) assert.ok(!etape.includes(m) || m === "'etape-menu-entree'", m); // l'entrée « Partager » du pied garde sa classe
    assert.ok(!/addEventListener\('pointerdown'/.test(etape), 'la fermeture au clic ailleurs est dans le gabarit');
    assert.ok(!/champAgence|enregistrer-agence|annuler-agence/.test(fiche), 'plus de champ, « Enregistrer » ni « Annuler » pour l’agence');
    assert.equal((etape.match(/ouvrirListe\(zone/g) ?? []).length, 3, 'chantiers, catégories et tâches (245)');
    assert.equal((fiche.match(/ouvrirListe\(zone/g) ?? []).length, 1);
  });
  test('LC-4 les trois réglages sont dans le gabarit ; l’automatique reste grisé dans le réglage PAR FOURNISSEUR (le moteur de 178 marche par lien)', () => {
    assert.deepEqual(MODES_ETOILE.map((m) => m.mode), ['auto', 'manuel', 'sans_ia']);
    assert.equal(AUTO_DISPONIBLE, false);
    assert.ok(!/AUTO_DISPONIBLE|autoDisponible/.test(code('js/modules/achatsfactures/examiner.js') + code('js/modules/achatsfactures/affectation-etape.js')), 'aucun écran ne décide');
    assert.ok(NOMS_CASES.agence && NOMS_CASES.chantier);
  });
});

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONCTION = { nom: 'poser_agence_facture', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_agence_vue', 'p_agence_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'uuid', 'uuid', 'text', 'uuid'] };
function base({ installe = true, refus = null, rendu = { ok: true, agence_id: A2, deja: false }, avant = null } = {}) {
  const appels = [];
  const ouvertures = { n: 0 };
  return { appels, ouvertures, ouvrir: async () => { ouvertures.n += 1; return { liberer() {}, async interroger(sql, valeurs) {
    if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
    if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONCTION] : [] };
    if (sql === SQL_FOURNISSEUR_DE_L_AGENCE) return { rows: avant ? [avant] : [] };
    if (!sql.includes('"poser_agence_facture"')) return { rows: [] };
    appels.push(valeurs);
    if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
    return { rows: [{ valeur: rendu }] };
  } }; } };
}
const service = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const POSER = { action: 'poser_agence', facture_id: F, agence_vue: A1, agence_id: A2 };

describe('LC-5 à LC-7 la porte poser_agence', () => {
  test('F1 (26/12/2026) l’agence d’un autre fournisseur (SIREN et nom différents) est refusée : rien n’est posé', async () => {
    const b = base({ avant: { fournisseur: 'Bois Exemple', fournisseur_siren: '900000001', etablissement_id: null, siren: '900000002', nom: 'Sable Fictif', siret: null } });
    const e = await refus(service(b).executer(ECRAN, POSER));
    assert.deepEqual([e?.statut, e?.code, b.appels.length], [409, 'agence_autre_fournisseur', 0]);
  });
  test('LC-5 l’action existe, faisable à blanc, fermée à n8n ; la vue se lit à l’écran seulement', async () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('poser_agence') && ACTIONS_ACHATSBASE_A_BLANC.includes('poser_agence'));
    assert.equal(ACTIONS_PAR_LA_PORTE.poser_agence, 'poser_agence');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('poser_agence'));
    for (const f of ['poser_agence_facture', 'poser_agence']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    assert.ok(LECTURES_NAVIGATEUR.includes('v_agences_posees') && LECTURES_INTERDITES_N8N.includes('v_agences_posees'));
    assert.ok(!LECTURES_ASSISTANT.includes('v_agences_posees'));
    const b = base();
    const e = await refus(service(b).executer({ voie: 'n8n' }, POSER));
    assert.equal(e.statut, 403);
    assert.equal(b.ouvertures.n, 0, 'n8n : refusé avant d’ouvrir la base');
  });
  test('LC-5 un appel juste : l’agence vue (aucune : null) et la personne ajoutée par le serveur ; réponse en liste blanche', async () => {
    const b = base({ rendu: { ok: true, agence_id: A2, deja: false, secret: 'non' } });
    const r = await service(b).executer(ECRAN, POSER);
    assert.deepEqual(r, { ok: true, agence_id: A2, deja: false });
    assert.ok(b.appels[0].includes(A1) && b.appels[0].includes(A2) && b.appels[0].includes('lea@exemple.fr'));
    const { agence_vue: _sans, ...sansVue } = POSER;
    await service(b).executer(ECRAN, sansVue);
    assert.ok(b.appels[1].includes(null));
    assert.deepEqual(reponseAgencePosee({ agence_id: 'pas un identifiant', deja: 1 }), { ok: true, deja: false });
  });
  test('LC-5 une demande mal formée est refusée avant d’ouvrir la base', async () => {
    for (const corps of [{ ...POSER, agence_id: null }, { ...POSER, agence_id: 'x' }, { ...POSER, facture_id: undefined }, { ...POSER, p_qui: 'autre@exemple.fr' }]) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.ok(e && e.statut === 400, JSON.stringify(corps));
      assert.equal(b.ouvertures.n, 0);
    }
  });
  test('LC-10 remettre « À choisir » : une action à part (même fonction, agence null), l’agence vue obligatoire, jamais n8n ; un agence_id oublié dans poser_agence ne vide rien', async () => {
    assert.ok(ACTIONS_ACHATSBASE.includes('retirer_agence') && ACTIONS_ACHATSBASE_A_BLANC.includes('retirer_agence') && ACTIONS_PORTE_SEULEMENT.includes('retirer_agence'));
    assert.ok(RPC_INTERDITES_N8N.includes('retirer_agence'));
    const corps = { action: 'retirer_agence', facture_id: F, agence_vue: A1 };
    const b = base({ rendu: { ok: true, agence_id: null, deja: false } });
    assert.deepEqual(await service(b).executer(ECRAN, corps), { ok: true, deja: false });
    assert.deepEqual([b.appels[0].includes(A1), b.appels[0].includes(null), b.appels[0].includes('lea@exemple.fr')], [true, true, true]);
    const { agence_id: _oubli, ...sansAgence } = POSER;
    for (const faux of [{ ...corps, agence_vue: null }, { ...corps, agence_id: A2 }, sansAgence]) {
      const c = base();
      assert.equal((await refus(service(c).executer(ECRAN, faux)))?.statut, 400, JSON.stringify(faux));
      assert.equal(c.ouvertures.n, 0);
    }
    assert.equal((await refus(service(base()).executer({ voie: 'n8n' }, corps))).statut, 403);
    const e = await refus(service(base({ refus: 'a_change' })).executer(ECRAN, corps));
    assert.deepEqual([e.statut, e.message], REFUS_POSER_AGENCE.a_change);
  });
  test('LC-6 chaque refus de la base : une phrase en français, jamais le texte interne ni le code seul', async () => {
    for (const [motif, [http, phrase]] of Object.entries(REFUS_POSER_AGENCE)) {
      const e = await refus(service(base({ refus: motif })).executer(ECRAN, POSER));
      assert.equal(e.statut, http, motif);
      assert.equal(e.message, phrase);
      assert.ok(!/pg|_/.test(e.message), motif);
      assert.ok(lire('outils/base/migrations/175_agence_enregistree_tout_de_suite.sql').includes(`detail = '${motif}'`), motif);
    }
  });
  test('LC-7 base sans 175 : « pas encore installé » ; l’écran le sait par la vue absente, et une panne n’est pas une absence', async () => {
    const e = await refus(service(base({ installe: false })).executer(ECRAN, POSER));
    assert.equal(e.code, 'pas_installe');
    assert.equal(e.message, MESSAGE_POSER_AGENCE_PAS_INSTALLE);
    const avec = (lire) => creerDonneesExaminer({ client: { cleBase: () => 'x', lire }, actions: {} });
    assert.deepEqual(await avec(async () => { throw Object.assign(new Error('non'), { statut: 404, codeServeur: 'relation_inconnue' }); }).lireAgencePosee(F), { etat: 'absente', ligne: null });
    assert.deepEqual(await avec(async () => { throw new Error('réseau'); }).lireAgencePosee(F), { etat: 'panne', ligne: null });
    const ligne = { facture_id: F, etablissement_id: A1, pose_par: 'lea@exemple.fr', pose_le: '2026-12-23T10:00:00Z' };
    assert.deepEqual(await avec(async () => ({ lignes: [ligne] })).lireAgencePosee(F), { etat: 'ok', ligne });
  });
});

describe('LC-8 et LC-9', () => {
  test('LC-8 qui a posé l’agence : la vue si elle parle de l’agence du moment ; sinon qui a décidé une facture qui compte ; sinon rien (jamais un auteur inventé)', () => {
    const posee = { etat: 'ok', ligne: { etablissement_id: A1, pose_par: 'lea@exemple.fr' } };
    assert.equal(auteurDeLAgence({ statut: 'a_valider', etablissement_id: A1 }, posee), 'lea@exemple.fr');
    assert.equal(auteurDeLAgence({ statut: 'a_valider', etablissement_id: A2 }, posee), null);
    assert.equal(auteurDeLAgence({ statut: 'a_valider', etablissement_id: A1 }, { etat: 'absente', ligne: null }), null);
    assert.equal(auteurDeLAgence({ statut: 'acceptee', etablissement_id: A2, decide_par: 'max@exemple.fr' }, posee), 'max@exemple.fr');
  });
  test('LC-11 l’entrée « À choisir » vient du gabarit : un seul libellé, une seule place (sous la proposition, avant le reste)', () => {
    assert.equal(TEXTES_LISTE.aChoisir, MOTS_OU.a_choisir);
    const roles = (l) => placerAChoisir(l, () => {}).map((e) => (e.separation ? '|' : e.creer ? '+' : e.role));
    const p = { role: 'entree-proposee' }; const x = { role: 'x' }; const fixe = { role: 'aucun', fixe: true }; const trait = { separation: true }; const plus = { creer: true };
    assert.deepEqual(roles([p, trait, x, plus]), ['entree-proposee', '|', 'entree-a_choisir', '|', 'x', '+']);
    assert.deepEqual(roles([p, plus]), ['entree-proposee', '|', 'entree-a_choisir', '+']);
    assert.deepEqual(roles([x]), ['entree-a_choisir', '|', 'x']);
    assert.deepEqual(roles([fixe, trait, x]), ['entree-a_choisir', 'aucun', '|', 'x']);
    // Agence et Chantiers passent par l'option commune ; aucun des deux n'écrit l'entrée lui-même.
    for (const f of ['examiner.js', 'affectation-etape.js']) { const s = code(`js/modules/achatsfactures/${f}`); assert.match(s, /\baChoisir\b/, f); assert.ok(!s.includes('entree-a_choisir'), f); }
  });
  test('LC-9 les règles des cases sont dans la feuille commune, une seule fois, et le gabarit n’écrit aucun texte en dur', () => {
    const commune = lire('css/achatscommun.css');
    const factures = lire('css/achatsfactures.css');
    for (const c of ['.etape-case {', '.etape-case-proposee {', '.etape-case-auto {', '.etape-menu {', '.coche-valider {']) { assert.equal(commune.split(`\n${c}`).length, 2, c); assert.ok(!factures.includes(`\n${c}`), c); }
    const chaines = [...code('js/modules/regles/liste-choix.js').matchAll(/'([^'\n]*)'/g)].map((m) => m[1]);
    for (const s of chaines) assert.ok(!/[’«»]|[éèêàùç].*\s|\s.*[éèêàùç]/.test(s), `texte en dur : « ${s} »`);
    assert.equal(TEXTES_LISTE.validerValeur('Agence A'), 'Valider : Agence A');
  });
});

describe('177 la mémoire des propositions, côté porte', () => {
  const L = 'dddddddd-0000-4000-8000-000000000001';
  const PROPOSEE = { ...FONCTION, nom: 'poser_agence_facture_proposee', noms: ['p_facture_id', 'p_agence_vue', 'p_agence_id', 'p_proposition', 'p_qui', 'p_qui_id'], types: ['uuid', 'uuid', 'uuid', 'text', 'text', 'uuid'] };
  const REGLER = { nom: 'regler_mode_choix_ia', ensemble: false, composite: false, vide: false, noms: ['p_id', 'p_mode', 'p_mode_vu'], modes: [], types: ['uuid', 'text', 'text'] };
  function base177({ fonctions = [FONCTION, PROPOSEE, REGLER], refuse = null } = {}) {
    const appels = [];
    return { appels, ouvrir: async () => ({ liberer() {}, async interroger(sql, valeurs) {
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      const f = /"(poser_agence_facture_proposee|poser_agence_facture|regler_mode_choix_ia)"/.exec(sql)?.[1];
      if (!f) return { rows: [] };
      appels.push([f, valeurs]);
      if (refuse) throw Object.assign(new Error('texte interne'), { code: 'P0001', detail: refuse });
      return { rows: [{ valeur: f === 'regler_mode_choix_ia' ? L : { ok: true, agence_id: A2, deja: false } }] };
    } }) };
  }
  const servir = (b) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, comptesEssai: ['titulaire@exemple.fr'] });
  const TITULAIRE = { voie: 'navigateur', email: 'Titulaire@exemple.fr' };
  const CORPS = { action: 'regler_mode_choix_ia', id: L, mode: 'sans_ia', mode_vu: 'manuel' };

  test('MC-10 l’agence proposée part à la nouvelle fonction ; base sans 177, ou rien de dit : l’ancienne', async () => {
    const b = base177();
    await servir(b).executer(ECRAN, { ...POSER, agence_proposee: 'aucune' });
    await servir(b).executer(ECRAN, POSER);
    assert.deepEqual(b.appels.map((a) => a[0]), ['poser_agence_facture_proposee', 'poser_agence_facture']);
    assert.ok(b.appels[0][1].includes('aucune') && !b.appels[1][1].includes('aucune'));
    const sans = base177({ fonctions: [FONCTION] });
    assert.deepEqual(await servir(sans).executer(ECRAN, { ...POSER, agence_proposee: A1 }), { ok: true, agence_id: A2, deja: false });
    assert.equal(sans.appels[0][0], 'poser_agence_facture');
  });
  test('MC-11 l’étoile d’un lien : tout compte de l’espace, à l’écran seulement ; refus en français ; base sans 177 : « pas encore installé »', async () => {
    const b = base177();
    assert.deepEqual(await servir(b).executer(TITULAIRE, CORPS), { ok: true, lien_id: L });
    assert.deepEqual(await servir(base177()).executer(ECRAN, CORPS), { ok: true, lien_id: L }, 'pas seulement le titulaire');
    assert.deepEqual(b.appels[0], ['regler_mode_choix_ia', [L, 'sans_ia', 'manuel']]);
    const auto = base177(); // 178 : « automatique » part à la base, qui décide
    assert.deepEqual(await servir(auto).executer(TITULAIRE, { ...CORPS, mode: 'auto' }), { ok: true, lien_id: L });
    assert.deepEqual(auto.appels[0], ['regler_mode_choix_ia', [L, 'auto', 'manuel']]);
    for (const qui of [{ voie: 'n8n' }, { voie: 'assistant', email: 'titulaire@exemple.fr' }]) {
      const x = base177();
      const e = await refus(servir(x).executer(qui, CORPS));
      assert.equal(e?.statut, 403, JSON.stringify(qui));
      assert.equal(x.appels.length, 0);
    }
    for (const [detail, statut] of [['a_change', 409], ['auto_indisponible', 409], ['nom_introuvable', 404]]) {
      const e = await refus(servir(base177({ refuse: detail })).executer(TITULAIRE, CORPS));
      assert.deepEqual([e.statut, e.code], [statut, detail]);
      assert.ok(!/texte interne/.test(e.message));
    }
    assert.match((await refus(servir(base177({ fonctions: [FONCTION] })).executer(TITULAIRE, CORPS))).message, /pas encore install/);
  });
  test('MC-12 jamais n8n ni l’assistant ; vues lues à l’écran', () => {
    for (const v of ['v_choix_ia_retenus', 'v_agences_lues_factures', 'v_liens_ia_facture']) assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v) && !LECTURES_ASSISTANT.includes(v), v);
    assert.ok(LECTURES_INTERDITES_N8N.includes('choix_ia_verdicts') && !LECTURES_NAVIGATEUR.includes('choix_ia_verdicts'));
    for (const f of ['regler_mode_choix_ia', 'poser_agence_facture_proposee']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
  });
});
