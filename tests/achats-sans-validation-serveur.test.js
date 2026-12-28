// « Plus de validation », PR B2 (23/12/2026), côté serveur : la lecture de l'interrupteur par l'écran (action `comptage_interrupteur`), l'or du village et l'assistant (critères M2 à M6).
// Règle de tout le fichier : interrupteur ÉTEINT = les réponses d'avant. Faux pg en mémoire (_achats-essai.js), données inventées (exemple.test, factures de 100 €) ; aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceInterrupteurComptage, ACTION_INTERRUPTEUR } from '../functions/src/base/interrupteur-comptage.js';
import { construireHistoriqueAchats, SQL_COMPTAGES_DES_FACTURES } from '../functions/src/base/historique-achats.js';
import { creerVerificateurAchat } from '../functions/src/base/village-achats.js';
import { SQL_FOURNISSEUR_DE_L_AGENCE, SQL_INTERRUPTEUR, SQL_POINTS_ACQUITTES, SQL_VERROU_FICHE } from '../functions/src/base/compter-facture.js';
import { phraseControlesDAbord } from '../functions/src/base/assistant-achats.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { choisir_agence_facture_achat, changer_agence_facture_achat, OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, donneesDeBase, FONCTIONS, CONFIG, EMAIL, F1, F2, AG_ACTIVE, CH_OUVERT } from './_achats-essai.js';
import { controlerFacture, pointsAffiches } from '../js/modules/achatsfactures/controles.js';

const fonction = (nom, noms = [], types = []) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const F145 = [...FONCTIONS, fonction('factures_compter', ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid']), fonction('sans_validation_actif'), fonction('assignations_ouvertes', ['p_facture_id'], ['uuid'])];
const VUES = { v_factures_points_acquittes: ['id', 'facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'cree_le', 'cree_par', 'par_ou'],
  v_factures_comptage: ['facture_id', 'comptee', 'comptee_le', 'comptee_par', 'assignations_ouvertes'] };
/** Une base avec 145 : `allume` ; `compter` : ce que rend factures_compter ; les points acquittés viennent de `donnees.points`. */
function base({ allume = true, donnees = donneesDeBase(), compter = null } = {}) {
  donnees.v_factures_comptage ??= [];
  const b = fausseBase({ donnees, fonctions: F145, colonnesEnPlus: VUES, panne: (sql, valeurs) => {
    if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: allume }] };
    if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
    if (sql === SQL_FOURNISSEUR_DE_L_AGENCE) return { rows: [] };
    if (sql === SQL_POINTS_ACQUITTES) return { rows: donnees.points ?? [] };
    if (/"factures_compter"/.test(sql)) {
      const f = donnees.factures.find((x) => x.id === valeurs[0]);
      Object.assign(f, { statut: 'acceptee', etablissement_id: valeurs[1], decide_par: valeurs[2] });
      return { rows: [{ valeur: compter ?? { comptee: true, deja: false, raison: null } }] };
    }
    if (/^rollback to /.test(sql)) return { rows: [] };
    return null;
  } });
  return { ...b, comptages: () => b.journal.filter((j) => /"factures_compter"/.test(j.sql)), gestes: () => b.journal.filter((j) => /"(decider_facture|relier_facture_chantier|affecter_facture|factures_compter)"/.test(j.sql)) };
}
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };

describe('Lecture de l’interrupteur par l’écran (comptage_interrupteur)', () => {
  const creer = (b, plus = {}) => creerServiceInterrupteurComptage({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, ...plus });
  const ECRAN = { voie: 'navigateur', email: EMAIL };
  test('rend allumé, éteint, et « éteint » sur une base sans 145 ; transaction en lecture seule ; rien d’autre dans la réponse', async () => {
    for (const allume of [true, false]) {
      const b = base({ allume });
      assert.deepEqual(await creer(b).executer(ECRAN, { action: ACTION_INTERRUPTEUR }), { ok: true, allume });
      assert.ok(b.transactions.every((t) => t.lectureSeule));
    }
    assert.deepEqual(await creer(fausseBase()).executer(ECRAN, { action: ACTION_INTERRUPTEUR }), { ok: true, allume: false });
  });
  test('refusé hors de l’écran, sans adresse, avec un champ de plus ; une panne est une erreur (jamais « éteint »)', async () => {
    const s = creer(base());
    for (const [qui, demande, code] of [[{ voie: 'n8n' }, {}, 'voie_refusee'], [{ voie: 'assistant_claude', email: EMAIL }, {}, 'voie_refusee'], [{ voie: 'navigateur' }, {}, 'acces_refuse'], [ECRAN, { allume: true }, 'demande_invalide']]) {
      const e = await refus(s.executer(qui, { action: ACTION_INTERRUPTEUR, ...demande }));
      assert.ok(e instanceof ErreurPorte); assert.equal(e.code, code);
    }
    const e = await refus(creer({ ouvrir: async () => { throw new Error('texte interne'); } }).executer(ECRAN, { action: ACTION_INTERRUPTEUR }));
    assert.equal(e.statut, 503); assert.doesNotMatch(e.message, /interne/);
  });
  test('branché : écran seulement, lecture (les instantanés de l’écran restent) ; l’écran n’a aucun geste pour allumer', () => {
    assert.equal(creer(base()).ecranSeulement, true);
    assert.equal(creer(base()).prefixe, ACTION_INTERRUPTEUR);
    const lire = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(lire('../functions/src/index.js'), /serviceInterrupteurComptagePorte, serviceRattrapage/);
    assert.match(lire('../js/os/supabase.js'), /nom === 'comptage_interrupteur'/);
    assert.doesNotMatch(lire('../functions/src/base/interrupteur-comptage.js'), /insert|update |allumer\(/i);
  });
});

describe('Or du village (réponse du propriétaire du 23/12) : une personne, jamais l’automatique', () => {
  const quand = Date.parse('2026-12-23T10:00:00Z');
  const verifier = (b, email = EMAIL) => creerVerificateurAchat({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, maintenant: () => quand })(F2, email);
  const avec = (allume, decide_par) => { const d = donneesDeBase(); Object.assign(d.factures.find((f) => f.id === F2), { date_decision: '2026-12-23T09:59:00Z', decide_par }); return base({ allume, donnees: d }); };
  test('allumé : la personne qui a fait compter la facture gagne ; un robot, une autre personne ou personne : rien', async () => {
    assert.equal(await verifier(avec(true, EMAIL.toUpperCase())), 'acceptee');
    for (const qui of ['robot', 'autre@exemple.test', null, '']) assert.equal(await verifier(avec(true, qui)), 'autre', String(qui));
  });
  test('éteint (ou base sans 145) : comme avant, `decide_par` n’est ni lu ni regardé', async () => {
    const b = avec(false, 'autre@exemple.test');
    assert.equal(await verifier(b), 'acceptee');
    assert.ok(!b.sqls().some((s) => /from public\."factures"/.test(s) && /decide_par/.test(s)));
  });
});

describe('Assistant (M2 à M6)', () => {
  /** F1 toute verte : lignes lues, points qui restent acquittés un par un (le constat vient des fichiers de l'écran). */
  const lire = (e) => e.s.lireFacture({ email: EMAIL, factureId: F1 });

  test('M2 facture avec des points : refus avec la liste des points, aucun comptage ni autre geste', async () => {
    const b = base();
    const e = await refus(service({ base: b }).s.choisirAgenceFacture({ email: EMAIL, factureId: F1, agenceId: AG_ACTIVE }));
    assert.equal(e.code, 'controles');
    assert.ok(e.points.length > 0);
    for (const p of e.points) assert.ok(e.message.includes(p.message), p.code);
    assert.match(e.message, /^D’abord les contrôles/);
    assert.deepEqual(b.gestes(), []);
    assert.equal(b.donnees.factures.find((f) => f.id === F1).statut, 'a_valider');
  });

  test('M3 contrôles passés (la porte compte) : la facture compte, la réponse le dit', async () => {
    const d = donneesDeBase();
    // Déjà comptée ailleurs : la base répond sans recalcul ; ici on regarde la réponse de l'outil (le recalcul est prouvé par achats-compter-facture.test.js, C16).
    const b = base({ donnees: d, compter: { comptee: true, deja: true, raison: null } });
    const r = await service({ base: b }).s.choisirAgenceFacture({ email: EMAIL, factureId: F2, agenceId: AG_ACTIVE });
    assert.equal(r.comptee, true); assert.equal(r.deja, true);
    assert.match(r.aDire, /comptait déjà/);
    assert.equal(b.comptages().length, 1);
    assert.equal(b.comptages()[0].valeurs[2], EMAIL);
  });

  test('Éteint (ou base sans 145) : choisir_agence refuse clairement et n’accepte JAMAIS la facture, avec ou sans alerte ; rien n’est écrit', async () => {
    for (const avec145 of [true, false]) for (const factureId of [F1, F2]) {
      const b = avec145 ? base({ allume: false }) : fausseBase({ donnees: donneesDeBase() });
      const x = service({ base: b });
      const reserves = [];
      const e = await refus(x.s.choisirAgenceFacture({ email: EMAIL, factureId, agenceId: AG_ACTIVE, reserver: async (...a) => { reserves.push(a); } }));
      assert.equal(e.code, 'pas_allume');
      assert.match(e.message, /pas encore en service.*rien n'a été écrit.*« contrôles passés » ne sont pas allumés/);
      assert.deepEqual(b.journal.filter((j) => /"(decider_facture|factures_compter)"/.test(j.sql)), []);
      assert.deepEqual(reserves, []);
    }
  });

  test('M4 relier et affecter sur une facture jamais passée : refus nommé si allumé ; éteint, les réponses d’avant', async () => {
    const geste = { question: 'ou', niveau: 'facture', reponse: 'chantier', chantierId: CH_OUVERT };
    const b = base();
    const s = service({ base: b }).s;
    for (const p of [s.relierChantier({ email: EMAIL, factureId: F1, chantierId: CH_OUVERT }), s.affecterLignes({ email: EMAIL, factureId: F1, gestes: [geste] })]) {
      const e = await refus(p);
      assert.equal(e.code, 'controles_d_abord');
      assert.match(e.message, /^D'abord les contrôles : \d+ points? à vérifier : 1\. .* Corrige la facture ou acquitte chaque point \(avec l'accord de la personne\), puis recommence\.$/s);
    }
    assert.deepEqual(b.gestes(), []);
    const eteint = service({ base: base({ allume: false }) }).s;
    const avant = service({ base: fausseBase() }).s;
    const messages = async (x) => [(await refus(x.relierChantier({ email: EMAIL, factureId: F1, chantierId: CH_OUVERT }))).message, (await x.affecterLignes({ email: EMAIL, factureId: F1, gestes: [geste] })).resultats[0].etat];
    assert.deepEqual(await messages(eteint), await messages(avant));
    // Allumé, une facture qui compte se relie comme avant.
    assert.equal((await service({ base: base() }).s.relierChantier({ email: EMAIL, factureId: F2, chantierId: CH_OUVERT })).ok, true);
  });

  test('M5 lire et lister : les champs de la vue de la fiche, et les MÊMES points que l’écran ; éteint : la réponse d’avant, champ pour champ', async () => {
    const d = donneesDeBase();
    d.v_factures_comptage = [{ facture_id: F1, comptee: false, comptee_le: null, assignations_ouvertes: false }, { facture_id: F2, comptee: true, comptee_le: '2026-12-01T09:00:00Z', assignations_ouvertes: true }];
    const e = service({ base: base({ donnees: d }) });
    const r = await lire(e);
    assert.deepEqual([r.facture.comptee, r.facture.compteeLe, r.facture.assignationsOuvertes], [false, null, false]);
    const points = r.alertes.length;
    assert.ok(points > 0);
    assert.match(r.facture.pourquoiPasEncore, new RegExp(`^D'abord les contrôles : ${pointsAffiches(r.controles).length} point`));
    const l = await e.s.listerFactures({ email: EMAIL });
    const f2 = l.factures.find((f) => f.id === F2);
    assert.deepEqual([f2.comptee, f2.compteeLe, f2.assignationsOuvertes], [true, '2026-12-01T09:00:00Z', true]);
    const eteint = service({ base: base({ allume: false }) }).s;
    const avant = service({ base: fausseBase() }).s;
    assert.deepEqual(Object.keys((await eteint.lireFacture({ email: EMAIL, factureId: F1 })).facture), Object.keys((await avant.lireFacture({ email: EMAIL, factureId: F1 })).facture));
    assert.deepEqual(await eteint.listerFactures({ email: EMAIL }), await avant.listerFactures({ email: EMAIL }));
  });

  test('M6 mêmes profils que changer_agence (éditeur permis, lecteur refusé), strict, ni motif ni chantier ; l’ancien outil (accepter) n’existe plus', () => {
    assert.deepEqual(choisir_agence_facture_achat.profils, changer_agence_facture_achat.profils);
    assert.ok(!choisir_agence_facture_achat.profils.includes('lecture'));
    assert.equal(choisir_agence_facture_achat.stricte, true);
    assert.deepEqual(Object.keys(choisir_agence_facture_achat.schema), ['factureId', 'agenceId']);
    assert.doesNotMatch(choisir_agence_facture_achat.description, /ACCEPTE|à valider|malgré les alertes/); // M7, pour l'outil neuf
    assert.ok(OUTILS_ACHATS.includes(choisir_agence_facture_achat) && !OUTILS_ACHATS.some((o) => o.nom === 'valider_facture_achat'));
  });

  test('La phrase des outils : tout vert mais agence pas enregistrée ; facture pas encore lue', () => {
    const vert = [{ id: 'x', titre: 'T', etat: 'ok', phrase: 'p' }];
    assert.match(phraseControlesDAbord({ statut: 'a_valider', extraction: {} }, vert), /son agence n'est pas encore enregistrée/);
    const f = { statut: 'a_valider', extraction: null, extraction_erreur: null };
    assert.doesNotMatch(phraseControlesDAbord(f, controlerFacture(f, [], [], null)), /undefined|agence n'est pas encore enregistrée/);
  });
});

describe('Historique : chaque comptage a sa phrase', () => {
  const LIGNE = { cle: 'decision:d1', quand: '2026-12-23T09:00:00Z', jour: '2026-12-23', source: 'decision', action: 'accepter', facture_id: F1, par: EMAIL };
  test('la requête lit le journal général, bornée et sans valeur collée', () => {
    assert.match(SQL_COMPTAGES_DES_FACTURES, /journal_modifications/);
    assert.match(SQL_COMPTAGES_DES_FACTURES, /'comptage'/);
    assert.match(SQL_COMPTAGES_DES_FACTURES, /any\(\$1::uuid\[\]\) .*limit \d+$/);
  });
  test('une acceptation venue du comptage devient « compter », les autres restent « accepter » ; la phrase de l’écran', () => {
    const rows = [LIGNE, { ...LIGNE, cle: 'decision:d2' }];
    const lu = { aujourdhui: '2026-12-23', rows, decisions: [], corrections: [] };
    const actions = (r) => r.entrees.map((x) => x.action);
    assert.deepEqual(actions(construireHistoriqueAchats(lu)), ['accepter', 'accepter']);
    assert.deepEqual(actions(construireHistoriqueAchats({ ...lu, comptages: [{ decision_id: 'd2' }] })), ['accepter', 'compter']);
  });
});
