// 142 (« Acquitter 1 : base et porte », 22/12/2026) : acquitter un point des contrôles d'une facture, et la fenêtre « Annuler », côté serveur. La base fait foi
// (outils/base/tests/142_points_acquittes.sql) ; ici, critère AB-8 : l'identité vient du jeton (jamais de la demande), n8n refusé AVANT la base, la forme contrôlée et mise au
// propre AVANT la base (même fonction que l'écran), réponses en liste blanche, journal du serveur sans constat ni raison, chaque refus en français, base sans 142 : « pas installé ».
// Faux pg, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_POINTS_ACQUITTES, MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE,
  reponsePointAcquitte, reponseAnnulationAcquittement,
} from '../functions/src/base/achats-base.js';
import {
  CONTROLES_ACQUITTABLES, ETATS_CONSTATES, normaliserConstat, normaliserRaison, constatDe, CONSTAT_MAX,
  controleIban, controleDestinataire, controleSiret, controleLignes, controleTotaux, controleDoublon, numeroNormalise,
} from '../js/modules/achatsfactures/controles.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
// 179 remplace la contrainte et les deux fonctions de 142 (+ « bons_deja_factures », explication obligatoire).
const MIGRATION = lire('outils/base/migrations/142_points_acquittes.sql') + lire('outils/base/migrations/179_bons_deja_factures.sql');

const F = '00000000-0000-4000-8000-000000000001';
const AUTRE = '00000000-0000-4000-8000-000000000002';
const ID = '00000000-0000-4000-8000-0000000000aa';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONC_ACQ = { nom: 'factures_acquitter_point', ensemble: false, composite: false, vide: false,
  noms: ['p_facture_id', 'p_controle', 'p_etat_constate', 'p_constat', 'p_autre_facture_id', 'p_raison'], modes: [], types: ['uuid', 'text', 'text', 'text', 'uuid', 'text'] };
const FONC_ANN = { nom: 'factures_annuler_acquittement', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_controle'], modes: [], types: ['uuid', 'text'] };
const SQL_FONCTIONS = /"(factures_acquitter_point|factures_annuler_acquittement)"/;

function base({ installe = true, refus = null, rendu = { id: ID, deja_acquitte: false } } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? [FONC_ACQ, FONC_ANN] : [] };
        if (SQL_FONCTIONS.test(sql)) {
          if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, appels: () => journal.filter((j) => SQL_FONCTIONS.test(j.sql)) };
}
const service = (b, notes = []) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, journal: (n) => notes.push(n) });
const ECRAN = { voie: 'navigateur', email: 'Personne@Exemple.test' };
const CLAUDE = { voie: 'assistant_claude', email: 'personne@exemple.test' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const CONSTAT = 'Somme des lignes ≠ total HT (écart 2,00 €)';
const ACQ = { action: 'acquitter_point_facture', facture_id: F, controle: 'lignes', etat_constate: 'alerte', constat: CONSTAT, raison: 'Avoir de 2 € attendu' };
const ANN = { action: 'annuler_acquittement_point', facture_id: F, controle: 'lignes' };

describe('AB-8 la porte : acquitter un point, annuler', () => {
  test('AB-8 les deux actions : une personne, faisables à blanc, fermées à n8n (fonctions et actions) ; porte seulement côté écran', () => {
    for (const a of ['acquitter_point_facture', 'annuler_acquittement_point']) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.ok(RPC_INTERDITES_N8N.includes(a) && !RPC_PERMISES_N8N.includes(a), a);
    }
    for (const f of ['factures_acquitter_point', 'factures_annuler_acquittement']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    assert.equal(ACTIONS_PAR_LA_PORTE.acquitter_point, 'acquitter_point_facture');
    assert.equal(ACTIONS_PAR_LA_PORTE.annuler_acquittement, 'annuler_acquittement_point');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('acquitter_point') && ACTIONS_PORTE_SEULEMENT.includes('annuler_acquittement'));
  });

  test('AB-8 n8n est refusé AVANT d\'ouvrir la base', async () => {
    for (const d of [ACQ, ANN]) {
      const b = base();
      const e = await refus(service(b).executer(N8N, d));
      assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('AB-8 l\'identité vient du jeton : une personne dans la demande est refusée (400), la base jamais ouverte ; sans e-mail : refusé', async () => {
    for (const intrus of [{ p_qui: 'autre@exemple.test' }, { qui: 'autre@exemple.test' }, { cree_par: 'autre@exemple.test' }, { par_ou: 'ecran' }]) {
      for (const d of [ACQ, ANN]) {
        const b = base();
        const e = await refus(service(b).executer(ECRAN, { ...d, ...intrus }));
        assert.deepEqual([e?.statut, e?.code], [400, 'demande_invalide'], JSON.stringify(intrus));
        assert.equal(b.ouvertures.n, 0);
      }
    }
    const b = base();
    const e = await refus(service(b).executer({ voie: 'navigateur' }, ACQ));
    assert.deepEqual([e.statut, e.code], [403, 'acces_refuse']);
    assert.equal(b.ouvertures.n, 0);
     // La transaction pose la personne DU JETON (en minuscules) et la voie de l'appelant (relecture Fable : constat 8).
    const poses = async (appelant) => {
      const b2 = base();
      await service(b2).executer(appelant, ACQ);
      return b2.journal.find((j) => /set_config\('app\.utilisateur'/.test(j.sql))?.valeurs ?? [];
    };
    const ecran = await poses(ECRAN);
    assert.ok(ecran.includes('personne@exemple.test') && ecran.includes('ecran'), JSON.stringify(ecran));
    assert.ok(!ecran.includes('Personne@Exemple.test'));
    const claude = await poses(CLAUDE);
    assert.ok(claude.includes('personne@exemple.test') && claude.includes('assistant:claude'), JSON.stringify(claude));
  });

  test('AB-8 une demande mal formée : 400, base jamais ouverte (forme, listes fermées, constat vide, raison trop longue, indisponible hors document)', async () => {
    const mauvaises = [
      [{ ...ACQ, facture_id: 'x' }, 'demande_invalide'], [{ ...ACQ, controle: 'montant' }, 'demande_invalide'], [{ ...ACQ, controle: undefined }, 'demande_invalide'],
      [{ ...ACQ, etat_constate: 'ok' }, 'demande_invalide'], [{ ...ACQ, constat: undefined }, 'demande_invalide'], [{ ...ACQ, constat: 12 }, 'demande_invalide'],
      [{ ...ACQ, constat: '   ' }, 'demande_invalide'], [{ ...ACQ, constat: 'a\u0000b' }, 'demande_invalide'], [{ ...ACQ, constat: 'a'.repeat(CONSTAT_MAX * 4 + 1) }, 'demande_invalide'],
      [{ ...ACQ, autre_facture_id: 'x' }, 'demande_invalide'], [{ ...ACQ, raison: 3 }, 'demande_invalide'], [{ ...ACQ, extra: 1 }, 'demande_invalide'],
      [{ ...ANN, controle: 'x' }, 'demande_invalide'], [{ ...ANN, raison: 'non' }, 'demande_invalide'], [{ ...ANN, facture_id: undefined }, 'demande_invalide'],
      [{ ...ACQ, constat: '\u0001\u0002' }, 'constat_invalide'],
      [{ ...ACQ, raison: 'r'.repeat(101) }, 'raison_trop_longue'],
      [{ ...ACQ, controle: 'totaux', etat_constate: 'indisponible' }, 'etat_invalide'],
      [{ ...ACQ, controle: 'doublon', autre_facture_id: F }, 'constat_invalide'],
      [{ ...ACQ, controle: 'bons_deja_factures', raison: undefined }, 'raison_obligatoire'], [{ ...ACQ, controle: 'bons_deja_factures', raison: '   ' }, 'raison_obligatoire'], // 179
    ];
    for (const [corps, code] of mauvaises) {
      const b = base();
      const e = await refus(service(b).executer(ECRAN, corps));
      assert.deepEqual([e?.statut, e?.code], [400, code], JSON.stringify(corps).slice(0, 120));
      assert.equal(b.ouvertures.n, 0);
    }
  });

  test('AB-8 un appel juste : arguments nommés SANS p_qui, constat et raison mis au propre par la MÊME fonction que l\'écran ; réponses en liste blanche', async () => {
    const b = base({ rendu: { id: ID.toUpperCase(), deja_acquitte: false, constat: 'jamais', raison: 'jamais' } });
    const r = await service(b).executer(ECRAN, { ...ACQ, constat: `  Somme des lignes ≠\n total HT   (écart 2,00 €) `, raison: '  Avoir   de 2 €\tattendu ' });
    assert.deepEqual(r, { ok: true, id: ID, deja_acquitte: false });
    const [appel] = b.appels();
    for (const nom of FONC_ACQ.noms) assert.match(appel.sql, new RegExp(`"${nom}" => `), nom);
    assert.doesNotMatch(appel.sql, /"p_qui"/);
    assert.ok(appel.valeurs.includes(CONSTAT), 'constat mis au propre');
    assert.ok(appel.valeurs.includes('Avoir de 2 € attendu'), 'raison mise au propre');
    assert.ok(appel.valeurs.includes(F) && appel.valeurs.includes('lignes') && appel.valeurs.includes('alerte'));
    // Raison vide ou absente : null ; autre facture vide : null.
    const b2 = base({ rendu: { id: ID, deja_acquitte: true } });
    assert.deepEqual(await service(b2).executer(CLAUDE, { ...ACQ, raison: '   ', autre_facture_id: '' }), { ok: true, id: ID, deja_acquitte: true });
    assert.ok(!b2.appels()[0].valeurs.includes('   ') && !b2.appels()[0].valeurs.includes(''));
    // Doublon : l'autre facture part à la base ; « document » indisponible : permis.
    const b3 = base();
    await service(b3).executer(ECRAN, { ...ACQ, controle: 'doublon', etat_constate: 'anomalie', autre_facture_id: AUTRE });
    assert.ok(b3.appels()[0].valeurs.includes(AUTRE));
    const b4 = base();
    await service(b4).executer(ECRAN, { ...ACQ, controle: 'document', etat_constate: 'indisponible', raison: undefined });
    assert.equal(b4.appels().length, 1);
    // Annuler.
    const b5 = base({ rendu: { id: ID, constat: 'jamais' } });
    assert.deepEqual(await service(b5).executer(ECRAN, ANN), { ok: true, id: ID });
    for (const nom of FONC_ANN.noms) assert.match(b5.appels()[0].sql, new RegExp(`"${nom}" => `), nom);
    // Liste blanche, cas pauvres.
    assert.deepEqual(reponsePointAcquitte(null), { ok: true });
    assert.deepEqual(reponsePointAcquitte({ id: 'x', deja_acquitte: 'oui' }), { ok: true, deja_acquitte: false });
    assert.deepEqual(reponseAnnulationAcquittement({ id: 'x', geste: 'annuler' }), { ok: true });
  });

  test('AB-8 le journal du serveur ne contient ni le constat ni la raison (action, statut, code, durée seulement)', async () => {
    const notes = [];
    await service(base(), notes).executer(ECRAN, ACQ);
    await refus(service(base({ refus: 'raison_trop_longue' }), notes).executer(ECRAN, ACQ));
    await refus(service(base(), notes).executer(ECRAN, { ...ACQ, raison: 'r'.repeat(101) }));
    assert.ok(notes.length >= 3);
    for (const n of notes) {
      const texte = JSON.stringify(n);
      assert.ok(!texte.includes('Somme des lignes') && !texte.includes('Avoir') && !texte.includes('rrrr'), texte);
      for (const k of Object.keys(n)) assert.ok(['action', 'statut', 'code', 'dureeMs'].includes(k), k);
    }
  });

  test('AB-8 chaque refus de la base : une phrase en français, jamais le texte interne ; chaque code existe dans la migration', async () => {
    for (const [code, [statut, message]] of Object.entries(REFUS_POINTS_ACQUITTES)) {
      for (const d of [ACQ, ANN]) {
        const e = await refus(service(base({ refus: code })).executer(ECRAN, d));
        assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], `${d.action} ${code}`);
        assert.ok(!e.message.includes('pg'), code);
      }
      assert.match(MIGRATION, new RegExp(`'${code}'`), `le code ${code} existe dans la migration`);
    }
    // Une erreur inconnue de la base : aucun texte brut ne sort.
    const e = await refus(service(base({ refus: 'code_inconnu_xyz' })).executer(ECRAN, ACQ));
    assert.ok(e && !String(e.message).includes('texte interne'), String(e?.message));
  });

  test('AB-8 base sans 142 : « pas encore installé », sans appel', async () => {
    for (const d of [ACQ, ANN]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code, e.message], [503, 'pas_installe', MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE]);
      assert.equal(b.appels().length, 0);
    }
  });

  test('AB-8 A2-5 les deux vues : jamais par n8n ; celle des points en vigueur ouverte à l\'écran (Acquitter 2), pas encore à l\'assistant ; le journal passe par le service de l\'historique ; la table jamais lue en direct', () => {
    for (const v of ['v_factures_points_acquittes', 'v_factures_points_acquittes_journal']) {
      assert.equal(LECTURES_NAVIGATEUR.includes(v), v === 'v_factures_points_acquittes', v);
      assert.ok(!LECTURES_ASSISTANT.includes(v), v);
      assert.ok(LECTURES_INTERDITES_N8N.includes(v), v);
      assert.match(MIGRATION, new RegExp(`view public\\.${v} with \\(security_invoker = true\\)`), v);
    }
    assert.ok(!LECTURES_NAVIGATEUR.includes('factures_points_acquittes') && !LECTURES_ASSISTANT.includes('factures_points_acquittes') && LECTURES_INTERDITES_N8N.includes('factures_points_acquittes'));
    assert.doesNotMatch(MIGRATION.replace(/--[^\n]*/g, ''), /security definer/i, 'aucune fonction « security definer » (hors commentaires)');
  });
});

describe('AB-8 la mise au propre commune (controles.js, copiée pour le serveur)', () => {
  test('constat : NFC, espaces ramenés à un seul, sans bord, coupé à 700 sans couper une lettre ; raison : vide = null', () => {
    assert.equal(normaliserConstat('  a \n\t b  '), 'a b');
    assert.equal(normaliserConstat('e\u0301'), '\u00e9');
    assert.equal(normaliserConstat(null), '');
    // Plus long que 700 : coupé ET marqué « … » (relecture Fable : jamais coupé sans le dire).
    assert.equal(Array.from(normaliserConstat('€'.repeat(800))).length, CONSTAT_MAX);
    assert.ok(normaliserConstat('€'.repeat(800)).endsWith('…'));
    assert.equal(normaliserConstat(`${'a'.repeat(699)} b`), `${'a'.repeat(699)}…`);
    assert.equal(normaliserConstat('a'.repeat(700)), 'a'.repeat(700));
    // U+0080 à U+009F retirés (la base peut les refuser).
    assert.equal(normaliserRaison('Vu\u0085 avec\u009f lui'), 'Vu avec lui');
    assert.equal(normaliserRaison('   '), null);
    assert.equal(normaliserRaison(' Vu  avec\nle fournisseur '), 'Vu avec le fournisseur');
    assert.deepEqual(constatDe({ etat: 'anomalie', phrase: ' N° F-1  déjà accepté ', autreFactureId: AUTRE }), { etat_constate: 'anomalie', constat: 'N° F-1 déjà accepté', autre_facture_id: AUTRE });
    assert.deepEqual(constatDe({ etat: 'alerte', phrase: 'x' }), { etat_constate: 'alerte', constat: 'x', autre_facture_id: null });
  });
  test('les listes fermées sont celles de la migration', () => {
    for (const c of CONTROLES_ACQUITTABLES) assert.match(MIGRATION, new RegExp(`''${c}''`), c);
    for (const e of ETATS_CONSTATES) assert.match(MIGRATION, new RegExp(`''${e}''`), e);
  });
});

// Relecture Fable du 22/12 (constat 1) : « l'alerte revient ». L'empreinte d'un point (constatDe) doit changer quand la VALEUR en cause change, même si la phrase affichée est fixe ;
// et rester la même quand rien ne change. Contrôle par contrôle (données inventées).
describe('AB-2 « l\'alerte revient » : l\'empreinte suit la valeur en cause, contrôle par contrôle', () => {
  const meme = (a, b) => JSON.stringify(constatDe(a)) === JSON.stringify(constatDe(b));
  const verifier = (nom, avant, pareil, change) => {
    assert.ok(['alerte', 'anomalie'].includes(avant.etat), `${nom} : le cas d'essai est bien un point allumé`);
    assert.ok(meme(avant, pareil), `${nom} : même valeur → reste acquitté`);
    assert.ok(!meme(avant, change), `${nom} : valeur changée → l'alerte revient`);
  };
  const S = '830825741';
  const IBAN = 'FR7630006000011234567890189';
  const IBAN2 = 'FR1420041010050500013M02606';
  const IBAN3 = 'FR7630004000031234567890143';
  const IBAN_FAUX = 'FR7630006000011234567890188';
  const IBAN_FAUX2 = 'FR7630006000011234567890187';
  const fac = (o = {}) => ({ id: 'f1', statut: 'a_valider', fournisseur_siren: S, iban_normalise: IBAN, date_facture: '2026-10-15', extraction: null, ...o });
  const acc = (o = {}) => ({ id: 'a1', statut: 'acceptee', fournisseur_siren: S, iban_normalise: IBAN2, date_facture: '2026-09-01', numero_normalise: 'A1', ...o });

  test('IBAN « différent » (phrase fixe) : un autre IBAN lu, ou un autre IBAN habituel, rallume le point, et la phrase affichée dit les nouveaux montants', () => {
    const a = controleIban(fac(), [acc()]);
    assert.equal(a.etat, 'alerte');
    verifier('iban différent', a, controleIban(fac(), [acc()]), controleIban(fac({ iban_normalise: IBAN3 }), [acc()]));
    assert.equal(controleIban(fac({ iban_normalise: IBAN3 }), [acc()]).phrase, a.phrase, 'la phrase affichée reste la même');
    assert.ok(!meme(a, controleIban(fac(), [acc({ iban_normalise: IBAN3 })])), 'autre IBAN habituel → revient');
  });
  test('IBAN « différent, vu une fois » : un autre IBAN lu rallume le point', () => {
    const voisines = (i) => [acc({ id: 'a1', numero_normalise: 'A1' }), acc({ id: 'a2', numero_normalise: 'A2', date_facture: '2026-09-15' }), acc({ id: 'a3', iban_normalise: i, numero_normalise: 'A3' })];
    const a = controleIban(fac(), voisines(IBAN));
    verifier('iban vu une fois', a, controleIban(fac(), voisines(IBAN)), controleIban(fac({ iban_normalise: IBAN3 }), voisines(IBAN3)));
  });
  test('IBAN invalide (phrase fixe) : un autre IBAN invalide rallume le point', () => {
    verifier('iban invalide', controleIban(fac({ iban_normalise: IBAN_FAUX }), [acc()]), controleIban(fac({ iban_normalise: IBAN_FAUX }), [acc()]), controleIban(fac({ iban_normalise: IBAN_FAUX2 }), [acc()]));
  });

  const IDENT = Object.freeze({ nom: 'Exemple', noms: ['SAS Exemple'], alias: [], siren: '900000001', siret: '90000000100010', adresseMots: [], adresses: [{ rue: '2 rue des essais', cp: '00000' }] });
  const BONNE = '2 rue des Essais 00000 Villetest';
  const dest = (d) => controleDestinataire({ destinataire: { nom: null, adresse: null, siren: null, siret: null, ...d } }, IDENT);
  test('Destinataire « autre forme juridique » (phrase fixe) : un autre nom lu rallume le point', () => {
    verifier('destinataire autre forme', dest({ nom: 'SCI Exemple' }), dest({ nom: 'SCI  Exemple' }), dest({ nom: 'SARL Exemple' }));
  });
  test('Destinataire « adresse sans nom » (phrase fixe) : une autre adresse lue (de la fiche) rallume le point', () => {
    verifier('destinataire adresse sans nom', dest({ adresse: BONNE }), dest({ adresse: BONNE }), dest({ adresse: '2 rue des Essais 00000 Autreville' }));
  });
  test('Destinataire « adresse, autre nom » (phrase fixe) : un autre nom lu rallume le point, et la phrase affichée dit les nouveaux montants', () => {
    const a = dest({ nom: 'Exemple Bâtiment', adresse: BONNE });
    const b = dest({ nom: 'Société Autre', adresse: BONNE });
    verifier('destinataire autre nom', a, dest({ nom: 'Exemple Bâtiment', adresse: BONNE }), b);
    assert.equal(a.phrase, b.phrase);
  });
  test('Destinataire « Adressée à … » et « Autre numéro » : la valeur est déjà dans la phrase', () => {
    verifier('destinataire adressée à', dest({ nom: 'Tout Autre' }), dest({ nom: 'Tout Autre' }), dest({ nom: 'Encore Autre' }));
    verifier('destinataire autre numéro', dest({ siren: '900000019' }), dest({ siren: '900000019' }), dest({ siren: '900000027' }));
  });

  test('SIRET « SIREN seul » (phrase fixe) : un autre SIREN rallume le point', () => {
    // Contrôles 1 (22/12/2026) : un SIREN valide seul est vert ; il reste orange « SIREN seul » quand il a été relu sur l'image (ou avec un doute sur les numéros).
    const x = (siren) => ({ avertissements: ['identite_completee_par_image'], fournisseur: { nom: 'Fournisseur A', siren, siret: '' } });
    verifier('siren seul', controleSiret(x(S)), controleSiret(x(S)), controleSiret(x('900000019')));
  });
  test('SIRET « fournisseur écarté » (phrase fixe) : un autre fournisseur lu rallume le point', () => {
    const x = (nom) => ({ avertissements: ['fournisseur_est_le_client'], fournisseur: { nom } });
    verifier('fournisseur écarté', controleSiret(x('Fournisseur A'), false, ''), controleSiret(x('Fournisseur A'), false, ''), controleSiret(x('Fournisseur B'), false, ''));
  });
  test('SIRET invalide : le numéro est déjà dans la phrase', () => {
    const x = (siret) => ({ fournisseur: { nom: 'Fournisseur A', siret } });
    verifier('siret invalide', controleSiret(x('83082574100011')), controleSiret(x('83082574100011')), controleSiret(x('83082574100012')));
  });

  test('Totaux : les montants sont dans la phrase', () => {
    verifier('totaux', controleTotaux({ total_ht: 100, total_tva: 20, total_ttc: 130 }), controleTotaux({ total_ht: 100, total_tva: 20, total_ttc: 130 }), controleTotaux({ total_ht: 100, total_tva: 20, total_ttc: 140 }));
  });
  test('Lignes : même écart mais d\'autres montants (lignes corrigées) rallume le point, et la phrase affichée dit les nouveaux montants', () => {
    const f = (somme, ht) => ({ lignes_etat: 'somme_ecart', lignes_somme_ht: somme, montant_ht: ht });
    const lignes = [{ montant_ht: 1 }];
    const a = controleLignes(f(98, 100), lignes);
    const b = controleLignes(f(198, 200), lignes);
    verifier('lignes', a, controleLignes(f(98, 100), lignes), b);
    assert.notEqual(a.phrase, b.phrase);
  });
  test('Doublon : l\'autre facture fait partie du constat', () => {
    const f = { id: 'f1', numero: 'F-1', fournisseur_siren: S, extraction: { numero: 'F-1' } };
    const autre = (id) => [{ id, numero: 'F-1', numero_normalise: numeroNormalise('F-1'), statut: 'acceptee', fournisseur_siren: S }];
    verifier('doublon', controleDoublon(f, autre('a1')), controleDoublon(f, autre('a1')), controleDoublon(f, autre('a2')));
  });
});
