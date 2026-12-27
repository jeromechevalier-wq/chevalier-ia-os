// Créer un chantier chez le logiciel de chantier : connecteur et service. Critères C2 à C16 du brief CREATION-CHANTIER (la base elle-même : outils/base/tests/219). Données inventées, aucun réseau.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceCreations, champsDemande } from '../functions/src/base/tiers-creation.js';
import { creerConnecteurCle } from '../functions/src/base/connecteurs/chantier-cle.js';
import { lireReglageTiers } from '../functions/src/base/tiers-copie.js';
import { creerTransport } from '../functions/src/base/tiers-outils.js';
import { fausseBase, service as copie, fauxLogiciel, chantierTiers, CONFIG, CLE, HOTE, ADRESSE, ECRAN, MAINTENANT, refus } from './_faux-tiers.js';

const ID = '11111111-2222-4333-8444-555555555555';
const NOM_LOGICIEL = 'LogicielInvente';
const REGLAGE = JSON.stringify({ connecteur: 'chantier_cle', adresse: ADRESSE, cle: CLE, nom: NOM_LOGICIEL });
const CHAMPS = { nom: 'Extension garage', client: 'Famille Exemple', adresse: '', date_debut: '2027-01-11', date_fin: '2027-02-26', vendu_ht: 1500, budget_ht: 900 };
const json = (o, statut = 200) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: statut });

/** La fausse base des gestes `creation_tiers_*` : une demande, son état. */
function base({ demande = null, sql219 = null } = {}) {
  const b = fausseBase();
  b.demande = demande;
  b.notes = [];
  b.enregistres = [];
  const ouvrir = b.ouvrir;
  b.ouvrir = async () => {
    const cx = await ouvrir();
    return {
      liberer: cx.liberer,
      async interroger(sql, v) {
        if (sql219 && /creation/.test(sql)) throw sql219;
        if (b.rangementRefuse && sql.includes('tiers_ranger_objets')) throw b.rangementRefuse;
        if (sql.includes('creation_tiers_partir')) {
          if (b.demande && !v[4]) throw Object.assign(new Error('Cette demande est déjà partie'), { code: 'P0001', detail: 'creation_deja_partie' });
          b.demande ??= { creation_id: v[0], ...JSON.parse(v[2]), etat: 'a_verifier', essais: 0, accepte: false, nb_vides: 0 };
          b.demande.essais += 1;
          return { rows: [{ essai: b.demande.essais }] };
        }
        if (sql.includes('creation_tiers_noter')) {
          const [, type, ref] = v;
          b.notes.push(type);
          if (type === 'accepte') Object.assign(b.demande, { accepte: true, ref_annoncee: ref });
          if (type === 'refuse') b.demande.etat = 'refuse';
          if (type === 'verification_vide') b.demande.nb_vides += 1;
          return { rows: [{ resultat: 'ok' }] };
        }
        if (sql.includes('creation_tiers_enregistrer')) {
          b.enregistres.push(v[1]);
          Object.assign(b.demande, { etat: 'cree', chantier_id: 'n-1', chantier_code: 'CH-0042' });
          return { rows: [{ id: 'n-1' }] };
        }
        if (sql.includes('rentabilite_mode() as mode')) return { rows: [{ mode: 'relie' }] };
        if (sql.includes('v_creations_tiers v where creation_id')) return { rows: b.demande ? [{ ...b.demande }] : [] };
        if (sql.includes('v_creations_tiers v where etat')) return { rows: b.demande?.etat === 'a_verifier' ? [{ ...b.demande }] : [] };
        return cx.interroger(sql, v);
      },
    };
  };
  return b;
}

/** Le faux logiciel : `creation` = ce que fait l'appel d'écriture ; le chantier est ajouté à la liste sauf `perdu: false`. */
function logiciel({ creation = 'ok', existants = [chantierTiers('c1', { external_id: 'un-autre' })], liste = null } = {}) {
  const chantiers = [...existants];
  const appels = [];
  const fetch = async (url, options) => {
    const nom = String(url).split('/').at(-1);
    const corps = JSON.parse(options.body);
    appels.push({ nom, corps });
    if (nom === 'create-chantier-external') {
      const ajouter = () => chantiers.push(chantierTiers('r-1', { chantier_nom: corps.nom, external_id: corps.external_id }));
      if (creation === 'refus') return json({ response: { success: false, error: `refus pour ${CLE} chez ${NOM_LOGICIEL}` } });
      if (creation === 'refus400') return json({ message: 'MISSING_DATA' }, 400);
      if (creation === 'vide') return json({ response: {} });
      if (creation === 'erreur500') return json('', 500);
      if (creation === 'coupure_apres') { ajouter(); throw new TypeError('coupure'); }
      if (creation === 'delai') throw Object.assign(new Error('delai'), { name: 'TimeoutError' });
      ajouter();
      return creation === 'racine' ? json({ success: true, chantier_id: 'r-1' }) : json({ status: 'success', response: { success: true, chantier_id: 'r-1' } });
    }
    if (liste) return liste(chantiers);
    return json({ status: 'success', chantiers: chantiers.slice(corps.offset, corps.offset + corps.limit) });
  };
  return { fetch, appels, chantiers, creations: () => appels.filter((a) => a.nom === 'create-chantier-external') };
}

function monter({ b = base(), l = logiciel(), titulaire = true, renvoiOuvert = false, secret = REGLAGE, connecteurs } = {}) {
  const journal = [];
  const s = creerServiceCreations({
    lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, lireSecret: async () => secret, lireModulesActifs: async () => ['rentabilite'],
    estCompteAutorise: async () => true, estTitulaire: async () => titulaire, fetch: l.fetch, attendre: async () => {}, maintenant: () => MAINTENANT, journal: (e) => journal.push(e), renvoiOuvert, ...(connecteurs ? { connecteurs } : {}),
  });
  const agir = (action, plus = {}) => s.executer(ECRAN, { action, id: ID, ...plus });
  return { s, b, l, journal, agir, envoyer: () => agir('creations_envoyer', { champs: CHAMPS }) };
}

describe('C2 à C6 l’envoi et la vérification', () => {
  test('C2 lire l’état et les homonymes n’écrit rien là-bas', async () => {
    const t = monter();
    const e = await t.agir('creations_etat');
    await t.agir('creations_homonymes', { nom: 'X' });
    assert.deepEqual([e.possible, e.nom_logiciel, t.l.appels.length], [true, NOM_LOGICIEL, 0]);
  });
  test('C3 succès : un appel avec les seuls champs prévus, puis relu et enregistré', async () => {
    for (const creation of ['ok', 'racine']) {
      const t = monter({ l: logiciel({ creation }) });
      assert.equal((await t.envoyer()).issue, 'accepte');
      assert.equal(t.b.enregistres.length, 0);
      const r = await t.agir('creations_verifier');
      assert.deepEqual([r.issue, r.demande.chantier, r.demande.code], ['cree', 'n-1', 'CH-0042']);
      const [c] = t.l.creations();
      const { api_token: cle, ...envoye } = c.corps;
      assert.equal(cle, CLE);
      assert.deepEqual(envoye, { nom: 'Extension garage', client: 'Famille Exemple', date_debut_estimee: '2027-01-11', date_fin_estimee: '2027-02-26', external_id: ID, montant_vendu: 1500 });
      assert.equal(Object.hasOwn(t.b.objets[0].lignes[0], 'external_id'), false);
      assert.equal(t.b.objets[0].complet, false);
    }
  });
  test('C4 refus lu là-bas : rien chez nous', async () => {
    for (const creation of ['refus', 'refus400']) {
      const t = monter({ l: logiciel({ creation }) });
      assert.equal((await t.envoyer()).issue, 'refuse');
      assert.deepEqual([t.b.notes, t.b.enregistres.length, t.l.creations().length], [['refuse'], 0, 1]);
    }
  });
  test('C4 un refus dont la liste ne se lit pas reste « à vérifier »', async () => {
    const t = monter({ l: logiciel({ creation: 'refus', liste: () => json('', 500) }) });
    assert.equal((await t.envoyer()).issue, 'a_verifier');
    assert.deepEqual(t.b.notes, ['sans_reponse']);
  });
  test('C4 un refus sur une liste sans identifiants externes reste « à vérifier »', async () => {
    const t = monter({ l: logiciel({ creation: 'refus', existants: [chantierTiers('c1')] }) });
    assert.equal((await t.envoyer()).issue, 'a_verifier');
    assert.deepEqual(t.b.notes, ['sans_reponse']);
  });
  test('C5 et C11 coupure, délai, 500, vide : UN seul appel de création, rien chez nous', async () => {
    for (const creation of ['coupure_apres', 'delai', 'erreur500', 'vide']) {
      const t = monter({ l: logiciel({ creation }) });
      assert.equal((await t.envoyer()).issue, 'a_verifier', creation);
      assert.deepEqual([t.l.creations().length, t.b.enregistres.length], [1, 0], creation);
    }
  });
  test('C11 la lecture de la copie, elle, retente toujours', async () => {
    let n = 0;
    const tr = creerTransport({ fetch: async () => { n += 1; return json('', 500); }, attendre: async () => {}, echeance: Date.now() + 10_000 });
    await refus(tr.appeler('x', ADRESSE, {}, {}));
    await refus(tr.appeler('x', ADRESSE, {}, {}, { unSeulEssai: true }));
    assert.equal(n, 4);
  });
  test('C6 réponse perdue puis retrouvé : rattaché, aucun second appel', async () => {
    const t = monter({ l: logiciel({ creation: 'coupure_apres' }) });
    await t.envoyer();
    assert.equal((await t.agir('creations_verifier')).issue, 'cree');
    assert.deepEqual([t.l.creations().length, t.b.enregistres], [1, ['r-1']]);
  });
  const noterRefuse = () => {
    const b = base();
    const ouvrir = b.ouvrir;
    b.ouvrir = async () => { const cx = await ouvrir(); return { liberer: cx.liberer, interroger: async (sql, v) => { if (sql.includes('creation_tiers_noter')) throw Object.assign(new Error('x'), { code: 'XX000' }); return cx.interroger(sql, v); } }; };
    return b;
  };
  const ligneEnvoi = (t) => { const e = t.b.echanges.at(-1); return [e.genre, e.resultat, e.raison ?? null]; };
  test('accepté mais « noter » échoue : la ligne d’historique est quand même refermée', async () => {
    const t = monter({ b: noterRefuse() });
    assert.equal((await t.envoyer()).issue, 'a_verifier');
    assert.deepEqual(ligneEnvoi(t), ['envoi', 'reussi', null]);
  });
  test('sans réponse et « noter » échoue : la ligne d’historique est quand même refermée en échec', async () => {
    const t = monter({ b: noterRefuse(), l: logiciel({ creation: 'delai' }) });
    assert.equal((await t.envoyer()).issue, 'a_verifier');
    assert.deepEqual(ligneEnvoi(t), ['envoi', 'echec', 'delai_depasse']);
  });
  test('l’envoi lève : la ligne d’historique est refermée en échec', async () => {
    const connecteurs = { chantier_cle: () => ({ creerChantier: async () => { throw new Error('boum'); } }) };
    const t = monter({ connecteurs });
    assert.equal((await t.envoyer()).issue, 'a_verifier');
    assert.deepEqual(ligneEnvoi(t), ['envoi', 'echec', 'autre']);
  });
  test('après « parti », une panne ne devient jamais un refus', async () => {
    const b = base();
    const ouvrir = b.ouvrir;
    b.ouvrir = async () => { const cx = await ouvrir(); return { liberer: cx.liberer, interroger: async (sql, v) => { if (sql.includes('creation_tiers_noter')) throw Object.assign(new Error('x'), { code: 'XX000' }); return cx.interroger(sql, v); } }; };
    assert.equal((await monter({ b }).envoyer()).issue, 'a_verifier');
  });
});

describe('C7 à C10 vérifications, renvoi, droits', () => {
  test('C7 « vide » ne compte que sur une liste lue en entier qui porte les identifiants externes', async () => {
    for (const [l, issue, notes] of [
      [logiciel({ creation: 'vide' }), 'absent', ['sans_reponse', 'verification_vide']],
      [logiciel({ creation: 'vide', existants: [chantierTiers('c1')] }), 'injoignable', ['sans_reponse']],
      [logiciel({ creation: 'vide', existants: [] }), 'injoignable', ['sans_reponse']],
      [logiciel({ creation: 'vide', liste: () => json('', 500) }), 'injoignable', ['sans_reponse']],
    ]) {
      const t = monter({ l });
      await t.envoyer();
      assert.equal((await t.agir('creations_verifier')).issue, issue);
      assert.deepEqual(t.b.notes, notes);
    }
  });
  test('B2 « Renvoyer » et « Abandonner » éteints tant que l’essai réel n’a pas eu lieu', async () => {
    const t = monter({ b: base({ demande: { creation_id: ID, ...CHAMPS, etat: 'a_verifier', essais: 1, accepte: false, nb_vides: 2 } }) });
    for (const action of ['creations_renvoyer', 'creations_abandonner']) assert.equal((await refus(t.agir(action))).code, 'renvoi_ferme');
    assert.equal((await t.agir('creations_etat')).demandes[0].renvoi_possible, false);
    assert.equal(t.l.appels.length, 0);
  });
  test('renvoi (ouvert) : revérifie d’abord ; trouvé, aucun second envoi ; absent, même identifiant', async () => {
    const demande = () => ({ creation_id: ID, ...CHAMPS, etat: 'a_verifier', essais: 1, accepte: false, nb_vides: 2 });
    const trouve = monter({ renvoiOuvert: true, b: base({ demande: demande() }), l: logiciel({ existants: [chantierTiers('r-9', { chantier_nom: 'extension  GARAGE', external_id: ID })] }) });
    assert.equal((await trouve.agir('creations_renvoyer')).issue, 'cree');
    assert.equal(trouve.l.creations().length, 0);
    const absent = monter({ renvoiOuvert: true, b: base({ demande: demande() }) });
    assert.equal((await absent.agir('creations_renvoyer')).issue, 'accepte');
    assert.deepEqual(absent.l.creations().map((c) => c.corps.external_id), [ID]);
  });
  test('retrouvé mais la base ne le range pas : la ligne d’historique est refermée en échec', async () => {
    for (const [erreur, raison] of [[Object.assign(new Error('refusé'), { code: 'P0001', detail: 'lignes_invalides' }), 'base'], [new Error('boum'), 'autre']]) {
      const t = monter({ l: logiciel({ creation: 'coupure_apres' }) });
      await t.envoyer();
      t.b.rangementRefuse = erreur;
      assert.equal((await t.agir('creations_verifier')).issue, 'a_verifier');
      const e = t.b.echanges.at(-1);
      assert.deepEqual([e.genre, e.resultat, e.raison, t.b.enregistres.length], ['verification', 'echec', raison, 0]);
    }
  });
  test('nom différent ou deux chantiers : on reste à vérifier', async () => {
    for (const [existants, issue] of [
      [[chantierTiers('a', { chantier_nom: 'Autre', external_id: ID })], 'nom_different'],
      [[chantierTiers('a', { external_id: ID }), chantierTiers('b', { external_id: ID })], 'doublon'],
    ]) {
      const t = monter({ b: base({ demande: { creation_id: ID, ...CHAMPS, etat: 'a_verifier', essais: 1, accepte: false, nb_vides: 0 } }), l: logiciel({ existants }) });
      assert.equal((await t.agir('creations_verifier')).issue, issue);
      assert.equal(t.b.enregistres.length, 0);
    }
  });
  test('9.3 le chantier annoncé sans notre identifiant n’est pas rattaché', async () => {
    const t = monter({ b: base({ demande: { creation_id: ID, ...CHAMPS, etat: 'a_verifier', essais: 1, accepte: true, ref_annoncee: 'r-7', nb_vides: 0 } }), l: logiciel({ existants: [chantierTiers('r-7', { chantier_nom: CHAMPS.nom })] }) });
    assert.equal((await t.agir('creations_verifier')).issue, 'autre_identifiant');
    assert.equal(t.b.enregistres.length, 0);
  });
  test('fermer à la main : aucun appel sortant, même sans clé', async () => {
    const t = monter({ secret: null, b: base({ demande: { creation_id: ID, ...CHAMPS, etat: 'a_verifier', essais: 1, accepte: false, nb_vides: 0 } }) });
    assert.equal((await t.agir('creations_fermer')).issue, 'ferme');
    assert.deepEqual([t.b.notes, t.l.appels.length], [['ferme_main'], 0]);
  });
  test('vérifier une demande jamais partie : rien n’est parti', async () => {
    assert.equal((await monter().agir('creations_verifier')).issue, 'pas_partie');
  });
  test('C8 la même demande deux fois : un seul appel', async () => {
    const t = monter({ l: logiciel({ creation: 'vide' }) });
    await t.envoyer();
    assert.equal((await refus(t.envoyer())).code, 'creation_deja_partie');
    assert.equal(t.l.creations().length, 1);
  });
  test('C9 non titulaire, n8n, robot, assistant : refusés avant toute lecture', async () => {
    const t = monter({ titulaire: false });
    for (const action of ['creations_etat', 'creations_homonymes', 'creations_envoyer']) assert.equal((await refus(t.agir(action))).code, 'creation_reservee');
    const u = monter();
    for (const voie of ['n8n', 'robot_tiers', 'assistant']) assert.equal((await refus(u.s.executer({ voie, email: ECRAN.email }, { action: 'creations_envoyer', id: ID, champs: CHAMPS }))).code, 'voie_refusee');
    assert.equal(t.l.appels.length + u.l.appels.length, 0);
  });
});

describe('C12 à C16 ce qui ne change pas, et les secrets', () => {
  test('C12 la copie range toujours ses chantiers quand la liste porte external_id', async () => {
    const c = copie({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1', { external_id: ID })] }) });
    await c.s.passage();
    assert.equal(Object.hasOwn(c.base.objets[0].lignes[0], 'external_id'), false);
  });
  test('C15 sans 219 : « pas installé » ; champs de forme fermée', async () => {
    const t = monter({ b: base({ sql219: Object.assign(new Error('x'), { code: '42P01' }) }) });
    assert.equal((await refus(t.agir('creations_etat'))).code, 'pas_installe');
    assert.equal((await refus(t.envoyer())).code, 'pas_installe');
    assert.equal(t.l.appels.length, 0);
    for (const faux of [{ ...CHAMPS, client: '' }, { ...CHAMPS, date_fin: '2027-01-01' }, { ...CHAMPS, date_debut: '2027-02-30' }, { ...CHAMPS, vendu_ht: -1 }]) assert.throws(() => champsDemande(faux));
  });
  test('C16 ni clé, ni adresse, ni nom du logiciel dans les journaux, la base et les réponses', async () => {
    const t = monter({ l: logiciel({ creation: 'refus' }) });
    const r = await t.envoyer();
    const tout = JSON.stringify([r, t.journal, t.b.echanges]);
    for (const secret of [CLE, HOTE, NOM_LOGICIEL]) assert.ok(!tout.includes(secret), secret);
    const commun = readFileSync(new URL('../functions/src/base/tiers-creation.js', import.meta.url), 'utf8');
    assert.doesNotMatch(commun, /get-[a-z]|create-[a-z]|chantier_id:|montant_vendu|lignes_heures|api_token/);
    assert.equal(lireReglageTiers(REGLAGE).nom, NOM_LOGICIEL);
    assert.equal(lireReglageTiers(JSON.stringify({ connecteur: 'chantier_cle', adresse: ADRESSE, cle: CLE, nom: 'a\nb' })).nom, undefined);
    assert.equal(typeof creerConnecteurCle({ adresse: ADRESSE, cle: CLE, appeler: async () => null }).creerChantier, 'function');
  });
});
