// Module « Échéances » (E1-A) : le service des portes `echeances_*` devant une fausse base et un faux stockage (E1A-S1 à S7). La vraie base est jouée par
// outils/base/tester-echeances.mjs. Données inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  creerServiceEcheances, creerGardeFournisseurs, ACTIONS_ECHEANCES, ACTIONS_ECHEANCES_A_BLANC, ACTIONS_ECHEANCES_REFUSEES_A_BLANC, FORMES_ECHEANCES, TAILLE_MAX_FICHIER,
} from '../functions/src/base/echeances-base.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { REFUS_BASE_ECHEANCES } from '../functions/src/base/echeances-erreurs.js';

const ID = '00000000-0000-4000-8000-0000000000e1';
const QUI = 'bureau@exemple.fr';
const NAV = { voie: 'navigateur', email: QUI };
const ASSISTANT = { voie: 'assistant', email: QUI, profil: 'ecriture' };
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(91, 65)]);   // 100 octets

/** `repondre(sql, valeurs)` rend les lignes (ou lève) ; le reste (rôle, réglages de la transaction) rend vide. */
function monter({ repondre = () => null, modules = ['echeances'], reglage, stockage, comptes = [QUI], installe = true, reserves = [], titulaires = [], courrielBranche } = {}) {
  const sqls = [];
  const journal = [];
  const depots = [];
  let ouvertures = 0;
  const reserve = stockage ?? {
    async ecrire(bucket, nom, contenu) { depots.push({ bucket, nom, contenu }); },
    async lire() { return { contenu: PDF, contentType: 'application/pdf' }; },
  };
  const service = creerServiceEcheances({
    lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'reserve-essai' }),
    ouvrirConnexion: async () => {
      ouvertures += 1;
      return {
        async interroger(sql, valeurs) {
          sqls.push(sql);
          if (sql.includes('to_regprocedure(\'public.echeances_socle()\')')) return { rows: [{ installe }] };
          return { rows: (await repondre(sql, valeurs)) ?? [] };
        },
        liberer() {},
      };
    },
    stockage: reserve,
    estCompteAutorise: async (e) => comptes.includes(e),
    lireReglageModules: async () => reglage ?? { etat: 'present', brut: modules },
    modulesActifs: (brut) => brut,
    modulesReserves: () => reserves,
    comptesTitulaires: titulaires,
    journal: (e) => journal.push(e),
    ...(courrielBranche ? { courrielBranche } : {}),
  });
  return { service, sqls, journal, depots, ouvertures: () => ouvertures };
}

const refus = async (promesse) => {
  try { await promesse; } catch (e) { return [e.statut, e.code, e.message]; }
  return assert.fail('un refus était attendu');
};

describe('E1A-S1 ce qui est refusé avant la base (A19)', () => {
  test('n8n, les robots et une voie inconnue : 403, base jamais ouverte', async () => {
    const p = monter();
    for (const voie of ['n8n', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'robot_copie', undefined]) {
      assert.equal((await refus(p.service.executer({ voie, email: QUI }, { action: 'echeances_compteur' })))[0], 403, String(voie));
    }
    assert.equal(p.ouvertures(), 0);
  });

  test('clé inconnue, type faux, date impossible : demande_invalide ; action inconnue : 404', async () => {
    const p = monter();
    for (const demande of [
      { action: 'echeances_lire_liste', espace: 'esp-b' },
      { action: 'echeances_lire_fiche', fiche_id: 'un' },
      { action: 'echeances_lire_liste', confirme: true },
      { action: 'echeances_ajouter', document_id: ID, date_fin: '2027-02-30' },
      { action: 'echeances_ajouter', document_id: ID, confirme: 'oui' },
      { action: 'echeances_chercher_cible', sorte: 'autre' },
    ]) assert.deepEqual((await refus(p.service.executer(NAV, demande))).slice(0, 2), [400, 'demande_invalide'], JSON.stringify(demande));
    assert.equal((await refus(p.service.executer(NAV, { action: 'echeances_effacer' })))[0], 404);
    assert.equal(p.ouvertures(), 0);
  });

  test('module éteint : 403 ; réglage illisible : 503 ; base jamais ouverte', async () => {
    const eteint = monter({ modules: ['achatsfactures'] });
    assert.deepEqual(await refus(eteint.service.executer(NAV, { action: 'echeances_compteur' })), [403, 'module_eteint', 'Le module Échéances n\'est pas allumé dans cet espace.']);
    const panne = monter({ reglage: { etat: 'indisponible' } });
    assert.equal((await refus(panne.service.executer(NAV, { action: 'echeances_compteur' })))[0], 503);
    assert.equal(eteint.ouvertures() + panne.ouvertures(), 0);
  });

  test('module réservé au titulaire : éteint pour un autre compte (écran et assistant), ouvert pour le titulaire', async () => {
    const autre = monter({ reserves: ['echeances'], titulaires: ['titulaire@exemple.fr'] });
    for (const appelant of [NAV, ASSISTANT]) assert.deepEqual((await refus(autre.service.executer(appelant, { action: 'echeances_compteur' }))).slice(0, 2), [403, 'module_eteint']);
    assert.equal(autre.ouvertures(), 0);
    const titulaire = monter({ reserves: ['echeances'], titulaires: [QUI], repondre: (sql) => (sql.includes('count(*)') ? [{ n: 0 }] : [{ aucune: true }]) });
    assert.deepEqual(await titulaire.service.executer(NAV, { action: 'echeances_compteur' }), { a_traiter: 0, aucune_fiche: true });
  });

  test('base sans la migration 211 : 503 avec sa phrase, jamais 500', async () => {
    const p = monter({ installe: false });
    assert.deepEqual(await refus(p.service.executer(NAV, { action: 'echeances_compteur' })), [503, 'non_installe', 'Les échéances ne sont pas encore installées dans cet espace (migration 211).']);
    const q = monter({ repondre: (sql) => { if (sql.includes('v_echeances_etats')) throw Object.assign(new Error('x'), { code: '42P01' }); return []; } });
    assert.equal((await refus(q.service.executer(NAV, { action: 'echeances_compteur' })))[0], 503);
  });
});

describe('E1A-S2 sans « confirme », rien n\'est écrit (A20)', () => {
  const repondre = (sql) => (sql.includes('echeances_creer_famille') ? [{ r: { id: ID } }] : []);
  test('sans confirme : récapitulatif et transaction annulée ; avec : écrit et validé', async () => {
    const sans = monter({ repondre });
    assert.deepEqual(await sans.service.executer(NAV, { action: 'echeances_creer_famille', nom: 'Famille A' }), { ecrit: false, recapitulatif: { famille: 'Famille A' } });
    assert.ok(sans.sqls.includes('rollback') && !sans.sqls.includes('commit'));
    const avec = monter({ repondre });
    assert.deepEqual(await avec.service.executer(NAV, { action: 'echeances_creer_famille', nom: 'Famille A', confirme: true }), { ecrit: true, id: ID });
    assert.ok(avec.sqls.includes('commit'));
  });

  test('l\'essai à blanc est classé : ni ouverture de fichier ni dépôt', () => {
    assert.deepEqual([...ACTIONS_ECHEANCES_A_BLANC, ...ACTIONS_ECHEANCES_REFUSEES_A_BLANC].sort(), [...ACTIONS_ECHEANCES].sort());
    assert.deepEqual(Object.keys(FORMES_ECHEANCES).sort(), [...ACTIONS_ECHEANCES].sort());
  });
});

describe('E1A-S3 l\'assistant (A21)', () => {
  test('profil lecture (ou sans profil) : aucune écriture ; la lecture reste possible', async () => {
    const p = monter({ repondre: (sql) => (sql.includes('count(*)') ? [{ n: 0 }] : sql.includes('aucune') ? [{ aucune: true }] : []) });
    for (const profil of ['lecture', undefined]) {
      assert.deepEqual(await refus(p.service.executer({ ...ASSISTANT, profil }, { action: 'echeances_retirer', fiche_id: ID, confirme: true })), [403, 'lecture_seule', 'Ton accès est en lecture seule.']);
      assert.equal((await refus(p.service.executer({ ...ASSISTANT, profil }, { action: 'echeances_retirer', fiche_id: ID, profil: 'complet' })))[1], 'lecture_seule');
    }
    assert.equal(p.ouvertures(), 0);
    assert.deepEqual(await p.service.executer({ ...ASSISTANT, profil: 'lecture' }, { action: 'echeances_compteur' }), { a_traiter: 0, aucune_fiche: true });
  });

  test('le réglage de l\'e-mail et l\'export restent à l\'écran ; compte inconnu refusé', async () => {
    const p = monter();
    assert.deepEqual(await refus(p.service.executer(ASSISTANT, { action: 'echeances_regler_courriel', actif: true, adresses: [QUI] })), [403, 'reglage_par_ecran', 'Ce réglage se change à l\'écran.']);
    assert.equal((await refus(p.service.executer(ASSISTANT, { action: 'echeances_exporter' })))[0], 403);
    assert.equal((await refus(p.service.executer({ ...ASSISTANT, email: 'inconnu@exemple.fr' }, { action: 'echeances_compteur' })))[0], 403);
    assert.equal(p.ouvertures(), 0);
  });
});

describe('E4-9 la lecture des réglages de l\'e-mail', () => {
  const repondre = (sql) => (sql.includes('echeances_reglages') ? [{ courriel_actif: true, courriel_adresses: [QUI] }] : sql.includes('echeances_envois') ? [{ dernier: null }] : []);
  test('« branché » vient du branchement : vrai, faux, en panne ; du secret, un booléen seulement ; rien au journal', async () => {
    for (const [courrielBranche, attendu] of [[async () => true, true], [async () => false, false], [async () => 'ESPA_SECRET', false], [async () => { throw new Error('absent'); }, false], [undefined, false]]) {
      const p = monter({ repondre, courrielBranche });
      const r = await p.service.executer(NAV, { action: 'echeances_lire_reglages' });
      assert.equal(r.branche, attendu);
      assert.doesNotMatch(JSON.stringify(r), /SMTP|SECRET|mot_de_passe/i);
      assert.doesNotMatch(JSON.stringify(p.journal), /SMTP|SECRET|mot_de_passe|exemple\.fr/i);
    }
  });
});

describe('E1A-S4 les fichiers (A22)', () => {
  const repondre = (sql) => (sql.includes('echeances_ajouter_fichier') ? [{ r: { id: ID } }] : []);
  const joindre = (p, octets, plus = {}) => p.service.executer(NAV, { action: 'echeances_joindre_fichier', fiche_id: ID, nom: '../Attestation Salarié A.pdf', contenu: octets.toString('base64'), ...plus });

  test('un PDF de 100 octets est rangé sous l\'identifiant de la fiche, jamais sous son nom ; sans confirme, rien n\'est rangé', async () => {
    const sans = monter({ repondre });
    assert.equal((await joindre(sans, PDF)).ecrit, false);
    assert.equal(sans.depots.length, 0);
    const avec = monter({ repondre });
    assert.deepEqual(await joindre(avec, PDF, { confirme: true }), { ecrit: true, fichier_id: ID });
    assert.equal(avec.depots.length, 1);
    assert.match(avec.depots[0].nom, new RegExp(`^echeances/${ID}/[0-9a-f]{64}\\.pdf$`));
  });

  test('pas un PDF, ou trop gros : 400, base jamais ouverte', async () => {
    const p = monter({ repondre });
    assert.deepEqual((await refus(joindre(p, Buffer.from('bonjour, ceci n\'est pas un PDF'), { confirme: true }))).slice(0, 2), [400, 'fichier_refuse']);
    assert.deepEqual((await refus(joindre(p, Buffer.concat([PDF, Buffer.alloc(TAILLE_MAX_FICHIER)]), { confirme: true }))).slice(0, 2), [400, 'fichier_trop_gros']);
    assert.equal(p.ouvertures(), 0);
  });

  test('stockage en panne : 503, aucune ligne de fichier validée', async () => {
    const p = monter({ repondre, stockage: { async ecrire() { throw new Error('panne'); } } });
    assert.deepEqual((await refus(joindre(p, PDF, { confirme: true }))).slice(0, 2), [503, 'stockage_en_panne']);
    assert.ok(!p.sqls.includes('commit'));
  });
});

describe('E1A-S5 la trace d\'ouverture passe avant le contenu (A23)', () => {
  const repondre = (sql) => (sql.includes('echeances_noter_ouverture') ? [{ r: { id: ID } }] : sql.includes('f.chemin') ? [{ chemin: 'echeances/x/y.pdf', nom: 'piece.pdf' }] : []);
  test('la trace est validée avant la lecture du stockage', async () => {
    let valideeALaLecture = false;
    const p = monter({ repondre, stockage: { async lire() { valideeALaLecture = p.sqls.includes('commit'); return { contenu: PDF }; } } });
    assert.deepEqual(await p.service.executer(NAV, { action: 'echeances_lire_fichier', fichier_id: ID }), { nom: 'piece.pdf', contenu: PDF.toString('base64') });
    assert.equal(valideeALaLecture, true);
    assert.ok(!p.sqls.includes('begin read only'), 'jamais classée comme une lecture');
  });

  test('l\'écriture de la trace échoue : le contenu n\'est pas rendu, le stockage n\'est pas lu', async () => {
    let lu = false;
    const p = monter({ repondre: (sql) => { if (sql === 'commit') throw new Error('panne'); return repondre(sql); }, stockage: { async lire() { lu = true; return { contenu: PDF }; } } });
    await refus(p.service.executer(NAV, { action: 'echeances_lire_fichier', fichier_id: ID }));
    assert.equal(lu, false);
  });
});

describe('E1A-S6 journal et phrases (A24)', () => {
  test('le journal du serveur ne porte aucune valeur', async () => {
    const p = monter({ repondre: (sql) => (sql.includes('echeances_creer_famille') ? [{ r: { id: ID } }] : []) });
    await p.service.executer(NAV, { action: 'echeances_creer_famille', nom: 'Famille secrète', confirme: true });
    await refus(p.service.executer(NAV, { action: 'Famille secrète' }));
    for (const e of p.journal) assert.deepEqual(Object.keys(e).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), []);
    assert.ok(!JSON.stringify(p.journal).includes('secrète') && !JSON.stringify(p.journal).includes(QUI));
  });

  test('chaque refus levé par la migration 211 a sa phrase', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/211_echeances.sql', import.meta.url), 'utf8');
    const details = new Set([...sql.matchAll(/(?:echeances_refus\(|raise exception '(?:Échéances|Accès refusé|Cette table)[^\n]*detail = )'([a-z_]+)'/g)].map((m) => m[1]));
    assert.ok(details.size > 30, `${details.size} refus trouvés`);
    assert.deepEqual([...details].filter((d) => !Object.hasOwn(REFUS_BASE_ECHEANCES, d)), []);
  });

  test('une contrainte de la base (caractère de contrôle) : 400, jamais 500', async () => {
    const p = monter({ repondre: (sql) => { if (sql.includes('echeances_creer_famille')) throw Object.assign(new Error('x'), { code: '23514' }); return []; } });
    assert.deepEqual((await refus(p.service.executer(NAV, { action: 'echeances_creer_famille', nom: 'a', confirme: true }))).slice(0, 2), [400, 'demande_invalide']);
  });

  test('un refus de la base rend sa phrase, sans le texte de la base', async () => {
    const p = monter({ repondre: (sql) => { if (sql.includes('echeances_retirer(')) throw Object.assign(new Error('Salarié A'), { code: 'P0001', detail: 'derniere_famille' }); return []; } });
    assert.deepEqual(await refus(p.service.executer(NAV, { action: 'echeances_retirer', fiche_id: ID, confirme: true })), [409, 'derniere_famille', 'Garde au moins une famille active.']);
  });
});

describe('E1A-S7 la recherche avant création (A25)', () => {
  test('« sous-traitant a » trouve le fournisseur non coché, sans tenir compte des accents ni des majuscules', async () => {
    const p = monter({ repondre: (sql) => (sql.includes('archive_le is not null') ? [{ nom: 'Ancien Fournisseur' }] : sql.includes('from public.fournisseurs f') ? [{ id: ID, nom: 'Sous-Traitant Á', detail: null, sous_traitant: false }, { id: ID, nom: 'Fournisseur B', detail: null, sous_traitant: false }] : []) });
    assert.deepEqual(await p.service.executer(NAV, { action: 'echeances_chercher_cible', sorte: 'sous_traitant', texte: 'sous-traitant a' }), { archives: [], cibles: [{ id: ID, nom: 'Sous-Traitant Á', detail: null, sous_traitant: false }] });
  });
  test('archivés : seuls les noms qui correspondent au texte, pour l’écran seulement ; limite large pour l’écran seulement', async () => {
    const lignes = Array.from({ length: 150 }, (_, i) => ({ id: ID, nom: `Fournisseur ${i}`, detail: null, sous_traitant: false }));
    const p = monter({ repondre: (sql) => (sql.includes('archive_le is not null') ? [{ nom: 'Ancien Fournisseur' }, { nom: 'Autre Maison' }] : sql.includes('from public.fournisseurs f') ? lignes : []) });
    const demande = (texte) => ({ action: 'echeances_chercher_cible', sorte: 'sous_traitant', texte });
    assert.deepEqual((await p.service.executer(NAV, demande('ancien'))).archives, ['Ancien Fournisseur']);
    assert.deepEqual((await p.service.executer(NAV, demande(''))).archives, []);
    assert.equal((await p.service.executer(NAV, demande(''))).cibles.length, 150);
    const assistant = await p.service.executer({ voie: 'assistant', email: QUI, profil: 'lecture' }, demande(''));
    assert.deepEqual([Object.keys(assistant), assistant.cibles.length], [['cibles'], 100]);
    // E5 : les gestes de l'assistant qui retrouvent un fournisseur par son identifiant demandent la liste entière (sans les archivés).
    const entiere = await p.service.executer({ voie: 'assistant', email: QUI, profil: 'lecture' }, { ...demande(''), tous: true });
    assert.deepEqual([Object.keys(entiere), entiere.cibles.length], [['cibles'], 150]);
  });
});

describe('Relecture 1532 : nom exact et Achats réservés au titulaire', () => {
  test('le nom exact passe avant la coupe à 100 (fournisseurs, et archivés)', async () => {
    const noms = [...Array.from({ length: 150 }, (_, i) => `Maison Zed ${i}`), 'Zed'];
    const p = monter({ repondre: (sql) => (sql.includes('from public.fournisseurs f') ? noms.map((nom) => ({ id: ID, nom, detail: null, sous_traitant: false })) : []) });
    const demande = { action: 'echeances_chercher_cible', sorte: 'sous_traitant', texte: 'zed' };
    const assistant = await p.service.executer({ voie: 'assistant', email: QUI, profil: 'lecture' }, demande);
    assert.deepEqual([assistant.cibles.length, assistant.cibles[0].nom], [100, 'Zed']);
    const ecran = await p.service.executer(NAV, demande);
    assert.deepEqual([ecran.archives.length, ecran.archives[0]], [100, 'Zed']);
  });

  const DEMANDES = [{ action: 'echeances_chercher_cible', sorte: 'sous_traitant', texte: 'a' }, { action: 'echeances_alerte_fournisseur', fournisseur_id: ID, avec_fiches: true }];

  test('Achats réservés : liste, archivés et alerte refusés à un autre compte (écran et assistant), base jamais ouverte', async () => {
    const autre = monter({ modules: ['echeances', 'achatsfactures'], reserves: ['achatsfactures'], titulaires: ['titulaire@exemple.fr'] });
    for (const appelant of [NAV, ASSISTANT]) for (const d of DEMANDES) assert.deepEqual((await refus(autre.service.executer(appelant, d))).slice(0, 2), [403, 'achats_reserves']);
    assert.equal(autre.ouvertures(), 0);
    const titulaire = monter({ reserves: ['achatsfactures'], titulaires: [QUI], repondre: (sql) => (sql.includes('from public.fournisseurs') ? [{ sous_traitant: true }] : []) });
    await titulaire.service.executer(NAV, DEMANDES[0]);
  });

  test('Achats réservés : créer un fournisseur et cocher « Sous-traitant » refusés côté Achats à un autre compte', async () => {
    let ouvertures = 0;
    const garde = creerGardeFournisseurs({ lireReglageModules: async () => ({ etat: 'present' }), modulesReserves: () => ['achatsfactures'], comptesTitulaires: ['titulaire@exemple.fr'] });
    const achats = (fournisseursFermes) => creerServiceAchatsBase({
      lireConfiguration: async () => ({ espace: 'esp-a' }), fournisseursFermes,
      ouvrirConnexion: async () => { ouvertures += 1; return { interroger: async () => ({ rows: [] }), liberer() {} }; },
    });
    const gestes = [{ action: 'creer_fournisseur', siren: '500000005', nom: 'Essai' }, { action: 'modifier_fournisseur', id: ID, champs: { sous_traitant: true } }];
    for (const g of gestes) assert.deepEqual((await refus(achats(garde).executer(NAV, g))).slice(0, 2), [403, 'achats_reserves'], g.action);
    const panne = async () => { throw new Error('x'); };
    assert.equal((await refus(achats(panne).executer(NAV, gestes[1])))[0], 503);
    assert.equal(ouvertures, 0);
    assert.equal(await garde('titulaire@exemple.fr'), false);
  });
});
