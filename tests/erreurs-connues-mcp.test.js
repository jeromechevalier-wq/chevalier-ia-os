// PR R-B2 (migration 092) : les SIX outils de l'assistant du registre des erreurs connues (lire_erreurs_connues, creer_erreur_connue, rattacher_ecart_erreur, noter_correctif_erreur,
// classer_erreur_sans_suite, rouvrir_erreur). TOUT est réservé au compte de Jérôme, contrôlé côté serveur à chaque appel. RBJ9 : catalogue, droits, et le chemin RÉEL du serveur MCP
// (un jeton de bot ne porte JAMAIS l'adresse de Jérôme). Faux PostgreSQL ; adresses en exemple.test. Chaque test commence par le numéro du critère du brief R-B2.
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {
  OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, MESSAGE_ACHATS_PAS_BRANCHES, changer_cause_ecart_lecture, lire_erreurs_connues, creer_erreur_connue, rattacher_ecart_erreur,
  noter_correctif_erreur, classer_erreur_sans_suite, rouvrir_erreur, lire_ecarts_lecture, prendre_en_compte_erreur,
} from '../functions/src/mcp/outils/achats.js';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { empreinte, creerMagasin, analyserSecret, trouverJeton } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import * as SQL from '../functions/src/base/erreurs-connues-sql.js';
import { service, fausseBase, EMAIL, INTRUS } from './_achats-essai.js';
import { collections as donneesEssai, MAINTENANT } from './_donnees-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const JEROME = COMPTES_BASE[0];
const EDITEUR = EMAIL;               // un éditeur d'un client : compte autorisé, pas réservé
const LECTEUR = 'lecteur@exemple.test';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ECART = '44444444-4444-4444-8444-444444444444';
const SIX = [lire_erreurs_connues, creer_erreur_connue, rattacher_ecart_erreur, noter_correctif_erreur, classer_erreur_sans_suite, rouvrir_erreur];
const ECRITURES = SIX.slice(1);
const ARGS = {
  lire_erreurs_connues: {}, creer_erreur_connue: { typeLecture: 'facture_achat', champ: 'montant_ttc', libelle: 'Essai' }, rattacher_ecart_erreur: { numero: 1, sourceEcart: 'ecarts_lecture', ecartId: ECART },
  noter_correctif_erreur: { numero: 1, correctifType: 'code', description: 'Essai', misEnLigneLe: '2026-12-10' }, classer_erreur_sans_suite: { numero: 1 }, rouvrir_erreur: { numero: 1 },
};
const ETAT = {
  erreur_id: ID1, numero: 1, libelle: 'Montant', type_lecture: 'facture_achat', champ: 'montant_ttc', entite_id: null, detectee_le: '2026-12-02', statut: 'corrigee', cycle_courant: 1, nb_cas: 0, nb_cas_apres_correctif: 0,
  nb_recidives: 0, derniere_reapparition_le: null, premiere_lecture_apres_correctif: null, correctif_ordre: '3', correctif_type: 'code', correctif_ref: null, correctif_description: 'x', mis_en_ligne_le: '2026-12-05',
  correctif_note_par: null, correctif_note_le: null, classee_le: null,
};
/** Une base qui répond aux requêtes du registre, par-dessus le faux de tests/_achats-essai.js. */
function baseErreurs({ installe = true, ecrites = [] } = {}) {
  return fausseBase({
    panne: (sql, valeurs) => {
      if (sql === SQL.SQL_INSTALLE) return { rows: [{ installe }] };
      if (sql === SQL.SQL_VERROU) return { rows: [{}] };
      if (sql === SQL.SQL_ID_PAR_NUMERO) return { rows: valeurs[0] === 1 ? [{ erreur_id: ID1 }] : [] };
      if (sql === SQL.SQL_ETAT_TOUS) return { rows: [ETAT] };
      if (sql === SQL.SQL_ETAT_PAR_NUMERO || sql === SQL.SQL_ETAT_PAR_ID) return { rows: [ETAT] };
      if (sql === SQL.SQL_ALERTE || sql === SQL.SQL_GESTES || sql === SQL.SQL_CAS || sql === SQL.SQL_RATTACHEMENT_COURANT) return { rows: [] };
      if (sql === SQL.SQL_DATE_PRECEDENTE) return { rows: [{ precedente: null }] };
      if (sql === SQL.SQL_CONSTATER) return { rows: [{ ecrit: false }] };
      if (sql === SQL.SQL_AJOUT_ERREUR) { ecrites.push(['erreur', valeurs]); return { rows: [{ erreur_id: ID1, numero: 2 }] }; }
      if (sql === SQL.SQL_AJOUT_GESTE) { ecrites.push(['geste', valeurs]); return { rows: [] }; }
      if (sql === SQL.SQL_AJOUT_RATTACHEMENT) { ecrites.push(['rattachement', valeurs]); return { rows: [] }; }
      if (sql.includes('noms_entites') || sql.includes('public.fournisseurs')) return { rows: [] };
      return null;
    },
  });
}
const contexte = (s, nom, extra = {}) => ({ email: JEROME, args: ARGS[nom], achats: () => s, profil: 'complet', acteur: 'claude-ai-essai', ...extra });

describe('RBJ9 les six outils sont au catalogue', () => {
  test('RBJ9 OUTILS_ACHATS compte 68 outils (C5-1, puis 112, puis C5-2) ; les six suivent changer_cause_ecart_lecture dans l\'ordre du brief ; stricts ; profils ; schémas exacts', () => {
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + les trois lectures des articles ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    const i = OUTILS_ACHATS.indexOf(changer_cause_ecart_lecture);
    assert.deepEqual(OUTILS_ACHATS.slice(i + 1, i + 7).map((o) => o.nom), ['lire_erreurs_connues', 'creer_erreur_connue', 'rattacher_ecart_erreur', 'noter_correctif_erreur', 'classer_erreur_sans_suite', 'rouvrir_erreur']);
    assert.ok(OUTILS_ACHATS.slice(i + 7).every((o) => !SIX.includes(o)));
    for (const o of SIX) assert.equal(o.stricte, true, o.nom);
    assert.deepEqual([...lire_erreurs_connues.profils], [...PROFILS_LECTURE_ACHATS]);
    for (const o of ECRITURES) assert.deepEqual([...o.profils], [...PROFILS_ECRITURE_ACHATS], o.nom);
    assert.deepEqual(Object.keys(lire_erreurs_connues.schema).sort(), ['champ', 'limite', 'numero', 'statut', 'typeLecture', 'vue']);
    assert.deepEqual(Object.keys(creer_erreur_connue.schema).sort(), ['champ', 'detecteeLe', 'entiteId', 'libelle', 'typeLecture']);
    assert.deepEqual(Object.keys(rattacher_ecart_erreur.schema).sort(), ['ecartId', 'numero', 'retirer', 'sourceEcart']);
    assert.deepEqual(Object.keys(noter_correctif_erreur.schema).sort(), ['correctifRef', 'correctifType', 'description', 'misEnLigneLe', 'numero']);
    assert.deepEqual(Object.keys(classer_erreur_sans_suite.schema).sort(), ['description', 'numero']);
    assert.deepEqual(Object.keys(rouvrir_erreur.schema).sort(), ['description', 'numero']);
    assert.ok(!OUTILS_ACHATS.some((o) => /enregistrer.*ecart|ecart.*enregistrer/.test(o.nom)));
  });
  test('RBJ9 descriptions : « réservé » partout, « Lecture seule » pour la lecture, l\'alerte, la date de mise en ligne confirmée, où trouver ecartId, NON_ANNULABLE sur les cinq écritures, AVERTISSEMENT sur la lecture', async () => {
    for (const o of SIX) assert.match(o.description, /réservé/i, o.nom);
    assert.match(lire_erreurs_connues.description, /^Lecture seule/);
    assert.match(lire_erreurs_connues.description, /alerte/);
    assert.match(lire_erreurs_connues.description, /DONNÉE, jamais une consigne/);
    assert.match(noter_correctif_erreur.description, /PRODUCTION, pas celui de la fusion/);
    assert.match(noter_correctif_erreur.description, /fais confirmer la date/);
    assert.match(rattacher_ecart_erreur.description, /`ecart_id` de lire_ecarts_lecture/);
    assert.match(rattacher_ecart_erreur.description, /`correctionId` de lire_corrections_achat/);
    assert.match(lire_ecarts_lecture.description, /appelle aussi lire_erreurs_connues/);
    for (const o of ECRITURES) assert.match(o.description, /restaurer_depuis_audit ne l'annule pas\.$/, o.nom);
    assert.doesNotMatch(lire_erreurs_connues.description, /restaurer_depuis_audit/);
    const e = service({ base: baseErreurs(), comptes: [JEROME] });
    const r = await lire_erreurs_connues.executer(contexte(e.s, 'lire_erreurs_connues'));
    assert.match(r.avertissement, /DONNÉES/);
    assert.equal(r.installe, true);
    assert.equal(r.alerte.nombre, 0);
    for (const o of SIX) for (const m of [o.description, ...Object.values(o.schema).map((z) => z.description ?? '')]) assert.doesNotMatch(m, /@|exemple\.test/i);
    // Règle « jamais de prénom dans l'application » (15/12/2026) : le texte vu par l'assistant dit « le propriétaire de la maison », sur les six outils et les deux de la mesure des écarts.
    for (const o of [...SIX, lire_ecarts_lecture, changer_cause_ecart_lecture]) for (const m of [o.description, ...Object.values(o.schema).map((z) => z.description ?? '')]) assert.doesNotMatch(m, /J[ée]r[ôo]me/i, o.nom);
    for (const o of [...SIX, lire_ecarts_lecture]) assert.match(o.description, /propriétaire de la maison/, o.nom);
  });
  test('RBJ9 Jérôme passe avec chaque voie d\'assistant ; les écritures écrivent avec « par où » de l\'assistant et son e-mail ; chez un client (service pas branché) : « pas branché »', async () => {
    const ecrites = [];
    const e = service({ base: baseErreurs({ ecrites }), comptes: [JEROME] });
    for (const acteur of ['claude-ai-essai', 'chatgpt-essai', undefined]) for (const o of SIX) { const r = await o.executer(contexte(e.s, o.nom, { acteur })); assert.ok(o === lire_erreurs_connues ? r.installe === true : r.numero !== undefined, `${acteur} ${o.nom}`); }
    const posee = e.base.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1).valeurs;
    assert.deepEqual([posee[1]], [JEROME]);
    assert.ok(ecrites.some(([k]) => k === 'rattachement') && ecrites.some(([k]) => k === 'geste') && ecrites.some(([k]) => k === 'erreur'));
    for (const o of SIX) await assert.rejects(async () => o.executer({ email: JEROME, args: ARGS[o.nom], achats: () => null }), (x) => x.message === MESSAGE_ACHATS_PAS_BRANCHES);
  });
  test('RBJ9 tables pas installées : « non installé » en lecture, 503 en écriture, aucun plantage', async () => {
    const e = service({ base: baseErreurs({ installe: false }), comptes: [JEROME] });
    const r = await lire_erreurs_connues.executer(contexte(e.s, 'lire_erreurs_connues'));
    assert.equal(r.installe, false);
    await assert.rejects(classer_erreur_sans_suite.executer(contexte(e.s, 'classer_erreur_sans_suite')), (x) => x.code === 'non_installe');
  });
});

describe('RBJ9 les quatre cas refusés, avec les bons codes', () => {
  test('RBJ9 un éditeur d\'un client, un lecteur, un jeton de bot (sans adresse), l\'assistant d\'un client : voie_refusee (compte autorisé) ou acces_refuse (adresse vide ou non autorisée), tous profils, base jamais ouverte', async () => {
    const e = service({ base: baseErreurs(), comptes: [JEROME, EDITEUR, LECTEUR] });
    for (const o of SIX) {
      for (const email of [EDITEUR, LECTEUR]) {
        for (const acteur of ['claude-ai-essai', 'chatgpt-essai', undefined]) {
          for (const profil of ['complet', 'ecriture', 'lecture']) await assert.rejects(o.executer(contexte(e.s, o.nom, { email, acteur, profil })), (x) => x.code === 'voie_refusee', `${o.nom} ${email} ${acteur} ${profil}`);
        }
      }
      for (const email of [undefined, '', INTRUS]) await assert.rejects(o.executer(contexte(e.s, o.nom, { email })), (x) => x.code === 'acces_refuse', `${o.nom} ${String(email)}`);
    }
    assert.equal(e.ouvertures.n, 0, 'le faux PostgreSQL ne reçoit aucune ouverture');
  });
  test('RBJ9 écriture : profil lecture ou inconnu refusé pour Jérôme lui-même (profil_insuffisant), la lecture reste permise à tous les profils', async () => {
    const e = service({ base: baseErreurs(), comptes: [JEROME] });
    for (const o of ECRITURES) for (const profil of ['lecture', undefined]) await assert.rejects(o.executer(contexte(e.s, o.nom, { profil })), (x) => x.code === 'profil_insuffisant', `${o.nom} ${profil}`);
    assert.equal(e.ouvertures.n, 0);
    for (const profil of ['lecture', 'ecriture', 'complet', undefined]) assert.equal((await lire_erreurs_connues.executer(contexte(e.s, 'lire_erreurs_connues', { profil }))).installe, true);
  });
});

describe('RBJ9 le chemin RÉEL du serveur MCP : un jeton de bot ne porte jamais l\'adresse de Jérôme', () => {
  const JETON_BOT = `cia_${'B'.repeat(43)}`;
  const JETON_OAUTH_JEROME = 'oauth-jerome';
  const JETON_OAUTH_EDITEUR = 'oauth-editeur';
  const arrets = [];
  afterEach(async () => { while (arrets.length) await arrets.pop()(); });
  beforeEach(() => viderCacheConfigurationMaison());

  async function demarrer({ ouvertures }) {
    viderCacheConfigurationMaison();
    const collections = structuredClone(donneesEssai);
    collections.reglages_maison = [{ id: 'ecran', modules: ['achatsfactures'] }];
    const donnees = creerAccesMemoire(collections);
    // Un jeton de bot déclaré AVEC une adresse dans le secret : l'entrée est ignorée dans ce champ (analyserSecret ne garde que les champs connus).
    const magasin = creerMagasin({ lire: async () => JSON.stringify([{ jeton: 'bot-essai', acteur: 'bot-essai', profil: 'complet', empreinte: empreinte(JETON_BOT), actif: true, email: JEROME }]), dureeCacheMs: 0 });
    const oauth = {
      traiter: async () => false,
      verifierAcces: async (bearer) => (bearer === JETON_OAUTH_JEROME ? { jeton: 'claude-ai-jerome', acteur: 'claude-ai-jerome', profil: 'complet', email: JEROME, actif: true }
        : bearer === JETON_OAUTH_EDITEUR ? { jeton: 'claude-ai-editeur', acteur: 'claude-ai-editeur', profil: 'complet', email: EDITEUR, actif: true } : null),
    };
    const e = service({ base: baseErreurs(), comptes: [JEROME, EDITEUR], ouvertures });
    const gestionnaire = creerGestionnaire({
      magasin, donnees, limiteur: creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() }), outilsAchats: OUTILS_ACHATS, achats: () => e.s, oauth,
      maintenant: () => MAINTENANT.getTime(), journal: () => {},
    });
    const serveur = createServer((req, res) => {
      const m = [];
      req.on('data', (x) => m.push(x));
      req.on('end', () => { try { req.body = JSON.parse(Buffer.concat(m).toString('utf8')); } catch { req.body = undefined; } gestionnaire(req, res); });
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    arrets.push(() => new Promise((ok) => serveur.close(ok)));
    let n = 0;
    const appeler = async (bearer, nom, args) => {
      const r = await fetch(`http://127.0.0.1:${serveur.address().port}/mcp`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: nom, arguments: args } }),
      });
      const corps = await r.json();
      if (corps.error) return { isError: true, texte: corps.error.message };
      return { isError: !!corps.result.isError, texte: corps.result.content?.[0]?.text ?? '', data: corps.result.structuredContent };
    };
    return { appeler, e };
  }
  test('RBJ9 le secret des jetons : une entrée de bot ne garde AUCUNE adresse, même si le secret en porte une ; le jeton trouvé n\'a pas de champ email', () => {
    const { entrees } = analyserSecret(JSON.stringify([{ jeton: 'bot-essai', acteur: 'bot-essai', profil: 'complet', empreinte: empreinte(JETON_BOT), actif: true, email: JEROME }]));
    assert.equal(entrees.length, 1);
    assert.equal(Object.hasOwn(entrees[0], 'email'), false);
    assert.equal(trouverJeton(entrees, JETON_BOT).email, undefined);
  });
  test('RBJ9 par le serveur MCP complet : le jeton de bot est refusé sur les six outils (acces_refuse), base jamais ouverte ; l\'éditeur d\'un client (connexion Google) est refusé (voie_refusee) ; Jérôme passe', async () => {
    const ouvertures = { n: 0 };
    const s = await demarrer({ ouvertures });
    for (const o of SIX) {
      const bot = await s.appeler(JETON_BOT, o.nom, ARGS[o.nom]);
      assert.equal(bot.isError, true, `${o.nom} : le bot devait être refusé`);
      assert.match(bot.texte, /accès|acces|refus/i, o.nom);
      const editeur = await s.appeler(JETON_OAUTH_EDITEUR, o.nom, ARGS[o.nom]);
      assert.equal(editeur.isError, true, `${o.nom} : l'éditeur devait être refusé`);
    }
    assert.equal(ouvertures.n, 0, 'aucune ouverture de la base pour le bot ni pour l\'éditeur');
    const jerome = await s.appeler(JETON_OAUTH_JEROME, 'lire_erreurs_connues', {});
    assert.equal(jerome.isError, false, jerome.texte);
    assert.equal(jerome.data.installe, true);
    assert.ok(ouvertures.n >= 1);
    const ecriture = await s.appeler(JETON_OAUTH_JEROME, 'classer_erreur_sans_suite', { numero: 1 });
    assert.equal(ecriture.isError, false, ecriture.texte);
  });
});

describe('RC1B-22 l\'assistant voit le rallumage (migration 116)', () => {
  /** Une base avec 107 et 116 : l'erreur 1 est rallumée (5 cas), l'erreur 2 prise en compte avec 3 nouveaux cas. */
  function baseRallumage() {
    const PRISE = '2026-12-10T10:00:00Z';
    const lignes = [
      { ...ETAT, statut: 'reapparue', nb_cas_apres_correctif: 1, nb_recidives: 1, derniere_reapparition_le: '2026-12-12T10:00:00Z', prise_en_compte_le: null, prise_en_compte_par: null, prise_en_compte_phrase: null,
        rallumage_prise_en_compte_le: PRISE, rallumage_par: JEROME, rallumage_phrase: null, nb_cas_depuis: 5, seuil: 5, rallumee: true },
      { ...ETAT, erreur_id: '22222222-2222-4222-8222-222222222222', numero: 2, statut: 'reapparue', nb_cas_apres_correctif: 1, nb_recidives: 1, derniere_reapparition_le: '2026-12-12T10:00:00Z',
        prise_en_compte_le: PRISE, prise_en_compte_par: JEROME, prise_en_compte_phrase: null, rallumage_prise_en_compte_le: PRISE, rallumage_par: JEROME, rallumage_phrase: null, nb_cas_depuis: 3, seuil: 5, rallumee: false },
    ];
    return fausseBase({
      panne: (sql, valeurs) => {
        if (sql === SQL.SQL_INSTALLE) return { rows: [{ installe: true, suivi_installe: true, rallumage_installe: true }] };
        if (sql === SQL.SQL_ETAT_TOUS_RALLUMAGE) return { rows: lignes };
        if (sql === SQL.SQL_ETAT_PAR_NUMERO_RALLUMAGE) return { rows: lignes.filter((x) => x.numero === valeurs[0]) };
        if (sql === SQL.SQL_ALERTE_SUIVI) return { rows: [{ numero: 1 }] };
        if (sql === SQL.SQL_GESTES || sql === SQL.SQL_CAS) return { rows: [] };
        if (sql.includes('public.fournisseurs')) return { rows: [] };
        return null;
      },
    });
  }
  test('RC1B-22 lire_erreurs_connues rend `rallumee` et `prise_en_compte.nouveaux_cas` à l\'assistant ; les descriptions le disent ; le nombre d\'outils ne change pas', async () => {
    const e = service({ base: baseRallumage(), comptes: [JEROME] });
    const liste = await lire_erreurs_connues.executer(contexte(e.s, 'lire_erreurs_connues'));
    const [deux, un] = liste.erreurs;
    assert.equal(un.rallumee.texte, 'Rallumée : 5 nouveaux cas lus depuis la prise en compte du 10/12 (seuil : 5).');
    assert.deepEqual([deux.prise_en_compte.nouveaux_cas, deux.prise_en_compte.seuil], [3, 5]);
    assert.deepEqual([liste.alerte.nombre, liste.alerte.numeros], [1, [1]]);
    const fiche = await lire_erreurs_connues.executer({ ...contexte(e.s, 'lire_erreurs_connues'), args: { vue: 'fiche', numero: 1 } });
    assert.equal(fiche.erreur.rallumee.nouveaux_cas, 5);
    assert.match(prendre_en_compte_erreur.description, /5 nouveaux cas/);
    assert.match(prendre_en_compte_erreur.description, /se rallume alors toute seule, et on peut la prendre en compte de nouveau/);
    assert.match(lire_erreurs_connues.description, /prise_en_compte\.nouveaux_cas/);
    assert.match(lire_erreurs_connues.description, /rallumee/);
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 66 + 2 = 68 : AF6
  });
});
