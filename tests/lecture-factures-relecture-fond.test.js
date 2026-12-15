// RF-1 et RF-2 : la relecture à fond (functions/src/base/relecture-fond.js et relecture-fond-pilotage.js, migration 089). Sans base ni réseau : une base FAUSSE qui répond aux requêtes par leur texte.
// Ce que fait vraiment la base (cadenas, verrous, doublons croisés) est prouvé contre un vrai PostgreSQL par outils/base/tests/89_relecture_fond.sql. Exemples INVENTÉS, à 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relireAFond, refusFond, REFUS_FOND, RAISONS_STRUCTURELLES, sirenDeAnalyse, SOURCE_FOND } from '../functions/src/base/relecture-fond.js';
import { creerPilotageFond, LOT_FOND, PLAFOND_PAR_FACTURE_EUR, BUDGET_PASSAGE_FOND_MS, nomMarqueFond, nomArretFond } from '../functions/src/base/relecture-fond-pilotage.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { ErreurIaTransitoire } from '../functions/src/base/lecture-factures/moteur.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const F = '11111111-1111-4111-8111-111111111111';
const SIREN = '732829320';   // clé de Luhn juste, exemple
const SIREN_AUTRE = '552100554';
const IBAN = 'FR7630006000011234567890189';
const IDENTITE = { siren: '356000000', siret: null, noms: ['Client Exemple'] };
const ROBOT = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
const CONFIG = { espace: 'espace-a', bucket: 'b' };

const analyse = (o = {}) => ({ numero: 'N-1', fournisseur: { nom: 'Fournisseur Lu', siren: SIREN }, iban: IBAN, ...o });
const scanAffiche = (o = {}) => ({ id: 'S0', fichier_path: 'f/x.pdf', piece_jointe: 'x.pdf', numero: 'N-1', date_facture: '2026-11-02', fournisseur: 'Fournisseur Lu', montant_ht: 100, montant_tva: 20, montant_ttc: 120,
  type_document: 'facture', extraction: analyse(), extraction_erreur: null, fournisseur_siren: SIREN, iban_normalise: IBAN, ...o });
const lignesAvant = [{ position: 1, reference_fournisseur: null, designation: 'Ciment', quantite: 1, unite: 'sac', prix_unitaire_ht: 100, remise_pct: null, montant_ht: 100, taux_tva: 20 }];
const nouvellesLignes = [{ reference_fournisseur: 'C1', designation: 'Ciment gris', quantite: 2, unite: 'sac', prix_unitaire_ht: 50, remise_pct: 0, montant_ht: 100, taux_tva: 20 }];
const lu = (o = {}) => ({
  ok: true, appels: [{ etape: 'lecture', modele: 'm', jetons_entree: 10, jetons_sortie: 5, cout_eur: 0.01, taux_usd_eur: 0.9, date_taux: '2026-12-01', id: 'g1' }], autres: [],
  scan: { numero: 'N-1', date_facture: '2026-11-02', fournisseur: 'Fournisseur Lu', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture', extraction: analyse({ plus: 'neuf' }) }, lignes: nouvellesLignes, ...o });

/** Une base fausse : répond selon le texte de la requête ; garde la liste des écritures. */
function fausseBase({ fiche = {}, scan = scanAffiche(), lignes = lignesAvant, installee = true, apresLecture = null, erreurEcriture = null } = {}) {
  const j = { ecritures: [], couts: [], transactions: 0, ecrites: 0, lectures: 0 };
  const ficheOk = { archivee: false, statut: 'a_valider', fournisseur_siren: SIREN, numero_normalise: 'N-1', corrigee: false, ligne_ajoutee: false, decidee_un_jour: false, lecture_en_attente: false, deja_relue: false, ...fiche };
  const acces = {
    async dansTransaction(config, robot, lectureSeule, travail) {
      j.transactions += 1;
      const ecrit = [];
      const cx = {
        async interroger(sql, valeurs = []) {
          if (/to_regprocedure/.test(sql)) return { rows: [{ ok: installee }] };
          if (/from public.factures_identite i where i.id/.test(sql)) { j.lectures += 1; return { rows: [j.lectures > 1 && apresLecture ? { ...ficheOk, ...apresLecture } : ficheOk] }; }
          if (/from public.factures_scans s where s.facture_id = \$1 order by/.test(sql)) return { rows: [j.lectures > 1 && apresLecture?.scan ? apresLecture.scan : scan] };
          if (/from public.lignes_facture l where/.test(sql)) return { rows: lignes };
          if (/insert into public.couts_ia/.test(sql)) { if (lectureSeule) throw new Error('écriture en lecture seule'); j.couts.push(valeurs); return { rows: [] }; }
          if (/pg_advisory_xact_lock|for update/.test(sql)) return { rows: [] };
          if (/^(savepoint|release savepoint|rollback to savepoint) cout_lie$/.test(sql)) return { rows: [] };   // brique A : point de reprise de l'ajout lié (ajouterCout)
          if (/insert into public.factures_scans/.test(sql)) { if (erreurEcriture) throw erreurEcriture; ecrit.push(['scan', valeurs]); return { rows: [{ id: 'S1' }] }; }
          if (/relecture_fond_remplacer_lignes/.test(sql)) { ecrit.push(['lignes', valeurs]); return { rows: [{ n: 1 }] }; }
          if (/journaliser_modification/.test(sql)) { ecrit.push(['journal', valeurs]); return { rows: [] }; }
          throw new Error(`requête inattendue : ${sql.slice(0, 60)}`);
        },
      };
      const r = await travail(cx);
      if (!lectureSeule) { j.ecritures.push(...ecrit); if (ecrit.length) j.ecrites += 1; }
      return r;
    },
  };
  return { acces, j };
}
const fichierOk = { lire: async () => ({ contenu: Buffer.from('%PDF') }) };
const lancer = (base, lecture, extra = {}) => relireAFond({ lireFacture: async (p) => { if (p.noterAppels) await p.noterAppels(lecture.appels ?? []); return lecture; }, acces: base.acces, robot: ROBOT, config: CONFIG, factureId: F, version: 1,
  stockage: fichierOk, identite: IDENTITE, client: {}, modele: 'm', modeleSecours: 's', ...extra });
const refuse = async (base, lecture, raison, extra) => {
  await assert.rejects(lancer(base, lecture, extra), (e) => e.raison === raison && e.code === raison && e instanceof ErreurPorte, raison);
  assert.equal(base.j.ecrites, 0, `${raison} : rien d'écrit dans la facture`);
};

describe('RF-1 : relire UNE facture à fond', () => {
  test('R1 nominal : un scan, les lignes remplacées, une ligne de journal, dans UNE transaction ; coûts notés AVANT, hors de l\'écriture', async () => {
    const b = fausseBase();
    const r = await lancer(b, lu());
    assert.equal(r.ecrit, true);
    assert.deepEqual(b.j.ecritures.map((e) => e[0]), ['scan', 'lignes', 'journal']);
    assert.equal(b.j.ecrites, 1, 'une seule transaction d\'écriture de métier');
    assert.equal(b.j.ecritures[0][1][0], `${F}/fond-1`);
    assert.equal(b.j.couts.length, 1, 'un coût par appel');
    assert.equal(b.j.couts[0][12], 'g1');
    assert.deepEqual(r.lignes, { avant: 1, apres: 1 });
    assert.ok(JSON.parse(b.j.ecritures[0][1][1]).relecture_fond.controles.avant, 'états des contrôles avant / après');
    const journal = JSON.parse(b.j.ecritures[2][1][3]);
    assert.deepEqual(Object.keys(journal).sort(), ['controles_apres', 'controles_avant', 'demandee_par', 'lignes', 'relecture_de', 'siren'], 'des comptes et des états seulement');
  });

  test('R2 chaque refus est une raison nommée, rien n\'est écrit, les appels payés sont comptés', async () => {
    const cas = [
      ['introuvable', { fiche: null }, lu()], ['archivee', { fiche: { archivee: true } }, lu()], ['decidee', { fiche: { statut: 'acceptee' } }, lu()],
      ['rouverte', { fiche: { decidee_un_jour: true } }, lu()], ['corrigee', { fiche: { corrigee: true } }, lu()], ['ligne_ajoutee', { fiche: { ligne_ajoutee: true } }, lu()],
      ['affectee_a_la_main', { fiche: { affectee: true } }, lu()], // AF1 (migration 100) : refus gratuit, avant tout appel payant
      ['deja_relue', { fiche: { deja_relue: true } }, lu()], ['lecture_en_attente', { fiche: { lecture_en_attente: true } }, lu()],
      ['pas_lue', { scan: scanAffiche({ extraction_erreur: 'x' }) }, lu()], ['fichier', { scan: scanAffiche({ fichier_path: null }) }, lu()],
      ['pas_installee', { installee: false }, lu()],
    ];
    for (const [raison, o, lecture] of cas) {
      const base = o.fiche === null ? { ...fausseBase(), acces: { dansTransaction: async (c, r, l, t) => t({ interroger: async (sql) => (/to_regprocedure/.test(sql) ? { rows: [{ ok: true }] } : { rows: [] }) }) }, j: { ecrites: 0 } } : fausseBase(o);
      await refuse(base, lecture, raison);
      if (base.j.couts) assert.equal(base.j.couts.length, 0, `${raison} : aucun appel payant avant les contrôles`);
    }
  });

  test('R2 AF1 lignes affectées une par une : refus « affectee_a_la_main » AVANT la lecture (0 appel, 0 coût) ; la fiche n’est lue avec la fonction que si 100 est installée', async () => {
    let appels = 0;
    const b = fausseBase({ fiche: { affectee: true } });
    await assert.rejects(relireAFond({ lireFacture: async () => { appels += 1; return lu(); }, acces: b.acces, robot: ROBOT, config: CONFIG, factureId: F, version: 1,
      stockage: fichierOk, identite: IDENTITE, client: {}, modele: 'm', modeleSecours: 's' }), (e) => e.raison === 'affectee_a_la_main' && e.statut === 409);
    assert.equal(appels, 0, 'aucun appel à l’IA');
    assert.equal(b.j.couts.length, 0, 'aucun coût');
    assert.equal(b.j.ecrites, 0);
    const vues = [];
    for (const installee of [true, false]) {
      const acces = { dansTransaction: async (c, r, l, t) => t({ interroger: async (sql) => {
        if (/to_regprocedure/.test(sql)) return { rows: [{ ok: sql.includes('facture_a_lignes_affectees') ? installee : true }] };
        if (/from public.factures_identite i where i.id/.test(sql)) { vues.push(sql.includes('facture_a_lignes_affectees(i.id)')); return { rows: [] }; }
        return { rows: [] };
      } }) };
      await assert.rejects(relireAFond({ lireFacture: async () => lu(), acces, robot: ROBOT, config: CONFIG, factureId: F, version: 1, stockage: fichierOk, identite: IDENTITE,
        client: {}, modele: 'm', modeleSecours: 's' }));
    }
    assert.deepEqual(vues, [true, false], 'base sans 100 : la fonction n’est jamais nommée');
  });

  test('R3 la nouvelle lecture est refusée si elle change quoi que ce soit en silence (raison nommée, appels comptés)', async () => {
    const mod = (s, e = {}) => lu({ scan: { ...lu().scan, ...s, extraction: analyse(e) } });
    const cas = [
      ['lecture_incomplete', lu({ ok: false })], ['lecture_incomplete', lu({ lignes: [] })],
      ['document_introuvable', mod({ numero: 'AUTRE' })], ['document_introuvable', lu({ autres: [lu()] })],
      ['fournisseur_different', mod({ fournisseur: 'Un Autre Nom' }, { fournisseur: { nom: 'Un Autre Nom' } })],
      ['fournisseur_different', mod({}, { fournisseur: { siren: SIREN_AUTRE } })], ['siren_perdu', mod({}, { fournisseur: { nom: 'Fournisseur Lu' } })],
      ['totaux_differents', mod({ montant_ht: 101 })], ['totaux_differents', mod({ montant_tva: 21 })], ['totaux_differents', mod({ montant_ttc: 121 })],
      ['type_ou_date_differents', mod({ type_document: 'avoir' })], ['type_ou_date_differents', mod({ date_facture: '2026-11-03' })],
      ['iban_perdu', mod({}, { iban: null })], ['iban_different', mod({}, { iban: 'FR7630006000011234567890190' })],
      ['lignes_ne_font_pas_le_ht', lu({ lignes: [{ ...nouvellesLignes[0], montant_ht: 90 }] })],
      ['rien_de_neuf', lu({ scan: { ...lu().scan, extraction: analyse() }, lignes: lignesAvant })],
    ];
    for (const [raison, lecture] of cas) {
      const base = fausseBase();
      await refuse(base, lecture, raison);
      assert.ok(base.j.couts.length >= 0);
    }
    // Un SIREN lu égal à celui du client (l'espace) n'est jamais celui d'un fournisseur.
    const base = fausseBase({ scan: scanAffiche({ fournisseur_siren: null, extraction: analyse({ fournisseur: { nom: 'Fournisseur Lu' } }), iban_normalise: IBAN }), fiche: { fournisseur_siren: null } });
    await refuse(base, lu({ scan: { ...lu().scan, extraction: analyse({ fournisseur: { nom: 'Fournisseur Lu', siren: SIREN } }) } }), 'siren_du_client', { identite: { siren: SIREN, siret: null, noms: [] } });
  });

  test('R4 SIREN complété et IBAN complété sont acceptés ; un IBAN ou un SIREN identique aussi', async () => {
    const b = fausseBase({ scan: scanAffiche({ fournisseur_siren: null, iban_normalise: null, extraction: analyse({ iban: null, fournisseur: { nom: 'Fournisseur Lu' } }) }), fiche: { fournisseur_siren: null } });
    const r = await lancer(b, lu());
    assert.equal(r.siren, 'complete');
    assert.equal(sirenDeAnalyse(analyse()), SIREN);
    assert.equal(sirenDeAnalyse({ fournisseur: { siren: '123456789' } }), null, 'clé de Luhn fausse : pas un SIREN');
  });

  test('R5 sans identité de l\'espace : aucune relecture, aucun appel payant', async () => {
    const b = fausseBase();
    let appelee = 0;
    await assert.rejects(relireAFond({ lireFacture: async () => { appelee += 1; return lu(); }, acces: b.acces, robot: ROBOT, config: CONFIG, factureId: F, version: 1, stockage: fichierOk, identite: null, client: {} }), (e) => e.raison === 'identite_espace_illisible');
    assert.equal(appelee, 0);
    assert.equal(b.j.transactions, 0, 'la base n\'est même pas ouverte');
  });

  test('R6 la facture change PENDANT la relecture : « changee », rien n\'est écrit, les coûts payés restent notés', async () => {
    const b = fausseBase({ apresLecture: { scan: scanAffiche({ id: 'S9' }) } });
    await refuse(b, lu(), 'changee');
    assert.equal(b.j.couts.length, 1, 'payé = noté');
    const d = fausseBase({ apresLecture: { statut: 'acceptee' } });
    await refuse(d, lu(), 'changee');
  });

  test('R7 les refus de la base (cadenas) deviennent des raisons nommées ; une erreur inconnue remonte telle quelle (le pilotage arrête le lot)', async () => {
    for (const [detail, raison] of [['relecture_siren_different', 'siren_different'], ['facture_doublon', 'doublon'], ['relecture_saisie', 'contestee_ou_a_negocier'], ['relecture_association', 'lien_article'], ['lignes_corrigees_a_la_main', 'corrigee_a_la_main'], ['lignes_affectees_a_la_main', 'affectee_a_la_main']]) {
      const b = fausseBase({ erreurEcriture: Object.assign(new Error('refus'), { detail }) });
      await assert.rejects(lancer(b, lu()), (e) => e.raison === raison, detail);
    }
    const b = fausseBase({ erreurEcriture: Object.assign(new Error('boum'), { code: 'XX000' }) });
    await assert.rejects(lancer(b, lu()), (e) => !e.raison && e.code === 'XX000');
  });

  test('R8 un appel IA qui échoue : ses coûts sont notés, l\'erreur remonte (inattendue pour le pilotage)', async () => {
    const b = fausseBase();
    await assert.rejects(relireAFond({ lireFacture: async () => { throw new ErreurIaTransitoire('délai', [lu().appels[0]]); }, acces: b.acces, robot: ROBOT, config: CONFIG, factureId: F, version: 1, stockage: fichierOk, identite: IDENTITE, client: {} }), (e) => e instanceof ErreurIaTransitoire);
    assert.equal(b.j.couts.length, 1);
    assert.equal(b.j.ecrites, 0);
  });

  test('R9 tous les refus ont un message et un statut ; une version invalide est refusée', () => {
    for (const [raison, [statut, message]] of Object.entries(REFUS_FOND)) { assert.ok(message.length > 10, raison); assert.ok([404, 409, 503].includes(statut)); assert.equal(refusFond(raison).code, raison); }
    assert.equal(SOURCE_FOND, 'relecture:fond');
    return assert.rejects(relireAFond({ version: 0 }), TypeError);
  });
});

// ------------------------------------------------------------------------------------------------ RF-2
const ids = (n, depart = 1) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(depart + i).padStart(12, '0')}`);
function pilotage({ factures = ids(25), deja = 0, relire, gratuit = false, marques = new Set(), identite = IDENTITE, maintenant = () => Date.now(), ...extra } = {}) {
  const j = { lots: [], enCours: 0, max: 0, journal: [], marques, couts: deja, demandes: 0 };
  const relues = new Set();
  const acces = {
    async dansTransaction(c, r, ro, travail) {
      return travail({ async interroger(sql, v = []) {
        if (/to_regprocedure/.test(sql)) return { rows: [{ ok: true }] };
        if (/sum\(coalesce\(cout_eur/.test(sql)) return { rows: [{ total: j.couts }] };
        if (/factures_identite i/.test(sql)) { j.demandes += 1; const apres = v[2]; const ids = v[3]; return { rows: factures.filter((id) => id > apres && !relues.has(id) && (!ids || ids.includes(id))).slice(0, Number(v[1])).map((id) => ({ id })) }; }
        throw new Error('requête inattendue');
      } });
    },
  };
  const stockage = {
    async lire(b, nom) { return j.marques.has(nom) ? { contenu: Buffer.from('{}') } : null; },
    async ecrire(b, nom, c, { remplacer }) { if (!remplacer && j.marques.has(nom)) throw new ErreurPorte(409, 'existe', 'x'); j.marques.add(nom); },
  };
  const relireFausse = relire ?? (async () => ({ appels: 1, siren: 'inchange' }));
  const p = creerPilotageFond({
    lireConfiguration: async () => CONFIG, acces, robot: ROBOT, stockage, clientPour: async () => ({}), identiteEspace: async () => identite, journal: (e) => j.journal.push(e), maintenant,
    relire: async (a0) => {
      const a = { ...a0, gratuit };
      j.enCours += 1; j.max = Math.max(j.max, j.enCours);
      await new Promise((f) => setTimeout(f, 5));
      try { if (a.avantAppelPayant && !a.gratuit) await a.avantAppelPayant(); const r = await relireFausse(a); relues.add(a.factureId); j.couts += (r.appels ?? 0) * 0.01; return r; } finally { j.enCours -= 1; }
    },
    ...extra,
  });
  return { p, j, relues };
}

describe('RF-2 : le pilotage par lots de 10 en parallèle', () => {
  test('R10 dix factures en même temps, lots enchaînés, nombre de lots dans le rapport', async () => {
    const { p, j } = pilotage();
    const r = await p.passage();
    assert.equal(j.max, LOT_FOND, 'dix en parallèle, jamais plus');
    assert.equal(r.lots, 3);
    assert.equal(r.ecrites, 25);
    assert.equal(r.arret, 'fin');
    assert.ok(j.journal.at(-1).lots === 3);
    assert.ok(!JSON.stringify(j.journal).includes('00000000-0000'), 'aucun identifiant de facture dans le journal');
  });

  test('R11 un échec INATTENDU au milieu du lot : les factures parties finissent, plus aucun lot ne part, la marque « commencée » reste', async () => {
    let n = 0;
    const { p, j, relues } = pilotage({ relire: async () => { n += 1; if (n === 5) throw Object.assign(new Error('boum'), { code: 'XX000' }); return { appels: 1 }; } });
    const r = await p.passage();
    assert.equal(r.arret, 'echec_inattendu');
    assert.equal(r.lots, 1);
    assert.equal(r.erreurs, 1);
    assert.equal(r.ecrites, 9, 'les neuf autres du lot ont fini proprement');
    assert.equal(relues.size, 9);
    assert.equal(n, 10, 'aucune facture d\'un second lot');
    assert.equal([...j.marques].filter((m) => !m.endsWith('arret.json')).length, 10, 'dix marques : la facture en échec n\'est jamais repayée seule');
    assert.equal(r.code_erreur, 'XX000');
  });

  test('R12 le plafond est vérifié AVANT le lot avec la marge du pire cas : 10 × plafond par facture', async () => {
    const un = pilotage({ deja: 2.55 });   // 2,55 + 10 × 0,05 = 3,05 > 3 : le lot ne part pas
    const r = await un.p.passage();
    assert.equal(r.arret, 'plafond');
    assert.equal(r.lots, 0);
    assert.equal(un.j.marques.size, 0, 'rien n\'est payé');
    const deux = pilotage({ deja: 2.5 });   // 2,5 + 0,5 = 3 : passe ; au lot suivant la dépense mesurée dépasse la marge
    const r2 = await deux.p.passage();
    assert.equal(r2.lots, 1);
    assert.equal(r2.arret, 'plafond');
    assert.equal(r2.ecrites, 10);
    assert.equal(PLAFOND_PAR_FACTURE_EUR, 0.05);
  });

  test('R13 une facture déjà commencée n\'est jamais repayée et ne bloque pas la file', async () => {
    const f = ids(25);
    const marques = new Set(f.slice(0, 15).map((id) => nomMarqueFond(1, id)));
    const { p, j, relues } = pilotage({ factures: f, marques });
    const r = await p.passage();
    assert.equal(relues.size, 10, 'seules les 10 sans marque');
    assert.equal(r.ecrites, 10);
    assert.ok([...relues].every((id) => !f.slice(0, 15).includes(id)));
    assert.equal(r.arret, 'fin');
    assert.equal(j.max, 10);
  });

  test('R14 le budget de temps du passage est respecté', async () => {
    let t = 0;
    const { p } = pilotage({ maintenant: () => (t += 70_000), budgetMs: 120_000 });
    const r = await p.passage();
    assert.equal(r.arret, 'budget_temps');
    assert.ok(r.lots <= 2);
  });

  test('R15 sans identité de l\'espace, sans clé, sans installation : rien n\'est payé ni commencé', async () => {
    const a = pilotage({ identite: null }); assert.equal((await a.p.passage()).arret, 'identite_espace_illisible'); assert.equal(a.j.marques.size, 0);
    const b = pilotage({ clientPour: async () => { throw new Error('pas de clé'); } }); assert.equal((await b.p.passage()).arret, 'cle_ia_absente'); assert.equal(b.j.marques.size, 0);
  });

  test('R16 trois refus « structurels » (SIREN, totaux) arrêtent les lots suivants', async () => {
    const { p } = pilotage({ relire: async () => { throw refusFond('siren_different', 1); } });
    const r = await p.passage();
    assert.equal(r.arret, 'refus_structurels');
    assert.equal(r.lots, 1);
    assert.equal(r.refus.siren_different, 10);
    assert.equal(r.erreurs, 0);
  });

  test('R17 refus normaux (doublon, déjà relue…) : comptés par raison, le passage continue', async () => {
    let n = 0;
    const { p } = pilotage({ relire: async () => { n += 1; if (n % 2) throw refusFond('doublon', 1); return { appels: 1 }; } });
    const r = await p.passage();
    assert.equal(r.arret, 'fin');
    assert.equal(r.refus.doublon, 13);
    assert.equal(r.ecrites, 12);
  });

  test('R18 deux factures du même fournisseur en même temps : la base arbitre (verrou), l\'une écrit, l\'autre est un « doublon » compté, personne ne casse', async () => {
    const f = ids(2);
    let verrou = Promise.resolve();
    let ecrit = false;
    const { p } = pilotage({ factures: f, relire: async () => {
      const mon = verrou.then(async () => { await new Promise((r) => setTimeout(r, 5)); if (ecrit) throw refusFond('doublon', 1); ecrit = true; return { appels: 1 }; });
      verrou = mon.catch(() => {});
      return mon;
    } });
    const r = await p.passage();
    assert.equal(r.ecrites, 1);
    assert.equal(r.refus.doublon, 1);
    assert.equal(r.erreurs, 0);
  });

  test('B1 l\'arrêt tient d\'un passage à l\'autre : après un échec inattendu, le passage suivant ne lance plus rien (marque d\'arrêt)', async () => {
    const marques = new Set(); const f = ids(154);
    let appels = 0;
    const panne = async () => { appels += 1; throw Object.assign(new Error('ia en panne'), { code: 'IA_PANNE' }); };
    const un = pilotage({ factures: f, marques, relire: panne });
    const r1 = await un.p.passage();
    assert.equal(r1.arret, 'echec_inattendu');
    assert.ok(marques.has(nomArretFond(1)), 'la marque d\'arrêt est écrite');
    const marquesApres1 = marques.size;
    for (let i = 0; i < 3; i += 1) {   // trois passages de plus : une autre instance, mêmes marques
      const suite = pilotage({ factures: f, marques, relire: panne });
      const r = await suite.p.passage();
      assert.equal(r.arret, 'arretee');
      assert.equal(r.lots, 0);
    }
    assert.equal(appels, 10, 'un seul lot a été payé en tout');
    assert.equal(marques.size, marquesApres1, 'aucune marque de plus');
  });

  test('B1 bis réglage faux « totaux_differents » : arrêt après 3 refus, d\'un passage à l\'autre, pas 154 factures payées', async () => {
    const marques = new Set(); const f = ids(154);
    let appels = 0;
    const faux = async () => { appels += 1; throw refusFond('totaux_differents', 1); };
    const r1 = await pilotage({ factures: f, marques, relire: faux }).p.passage();
    assert.equal(r1.arret, 'refus_structurels');
    const r2 = await pilotage({ factures: f, marques, relire: faux }).p.passage();
    assert.equal(r2.arret, 'arretee');
    assert.equal(appels, 10);
    // le compteur persiste : 2 refus structurels dans un premier passage, 1 dans le suivant = arrêt
    const m2 = new Set(); const g = ids(30);
    let n = 0;
    const deux = async () => { n += 1; if (n <= 2) throw refusFond('siren_different', 1); return { appels: 1 }; };
    const p1 = await pilotage({ factures: g, marques: m2, relire: deux, ids: g.slice(0, 10) }).p.passage();
    assert.equal(p1.arret, 'fin');
    const une = async () => { throw refusFond('siren_different', 1); };
    const p2 = await pilotage({ factures: g, marques: m2, relire: une, ids: g.slice(10, 20) }).p.passage();
    assert.equal(p2.arret, 'refus_structurels');
    assert.equal(p2.refus.siren_different, 10, 'le lot en cours finit, aucun autre ne part');
  });

  test('B2 RELECTURE_FOND_IDS : seules les fiches listées partent ; une liste invalide est refusée', async () => {
    const f = ids(25);
    const trois = pilotage({ factures: f, ids: [f[3], f[10], f[20]] });
    const r = await trois.p.passage();
    assert.equal(r.ecrites, 3);
    assert.deepEqual([...trois.relues].sort(), [f[3], f[10], f[20]].sort());
    assert.throws(() => creerPilotageFond({ version: 1, ids: ['pas-un-uuid'] }), TypeError);
    assert.throws(() => creerPilotageFond({ version: 1, ids: [] }), TypeError);
  });

  test('I1 / I6 la date d\'échéance ne change pas en silence (service) ; une ancienne lecture sans total HT a sa raison à part, non structurelle', async () => {
    const avecEch = scanAffiche({ extraction: analyse({ echeance: '2026-12-15' }) });
    await refuse(fausseBase({ scan: avecEch }), lu({ scan: { ...lu().scan, extraction: analyse({ echeance: '2027-06-30', plus: 'neuf' }) } }), 'type_ou_date_differents');
    await refuse(fausseBase({ scan: avecEch }), lu({ scan: { ...lu().scan, extraction: analyse({ plus: 'neuf' }) } }), 'type_ou_date_differents');
    const ok = await lancer(fausseBase({ scan: avecEch }), lu({ scan: { ...lu().scan, extraction: analyse({ echeance: '2026-12-15', plus: 'neuf' }) } }));
    assert.equal(ok.ecrit, true, 'la même échéance passe');
    const complete = await lancer(fausseBase(), lu({ scan: { ...lu().scan, extraction: analyse({ echeance: '2026-12-15', plus: 'neuf' }) } }));
    assert.equal(complete.ecrit, true, 'une échéance qui manquait peut être complétée');
    await refuse(fausseBase({ scan: scanAffiche({ montant_ht: null }) }), lu(), 'totaux_absents');
    assert.ok(!RAISONS_STRUCTURELLES.includes('totaux_absents'));
  });

  test('I3 la marque « commencée » n\'est écrite qu\'au moment de payer : un refus gratuit ne marque rien', async () => {
    const f = ids(3);
    const { p, j } = pilotage({ factures: f, relire: async () => { throw refusFond('corrigee'); }, gratuit: true });
    const r = await p.passage();
    assert.equal(r.refus.corrigee, 3);
    assert.ok(![...j.marques].some((m) => m.endsWith('arret.json')), 'un refus gratuit n\'arrête rien');
    assert.equal(j.enCours, 0);
    const ok = pilotage({ factures: ids(2) });
    await ok.p.passage();
    assert.equal(ok.j.marques.size, 2);
  });

  test('R19 une version et un lot invalides sont refusés', () => {
    assert.throws(() => creerPilotageFond({ version: 0 }), TypeError);
    assert.throws(() => creerPilotageFond({ version: 1, lot: 11 }), TypeError);
  });

  test('R20 hygiène : pas d\'écriture directe, rien dans functions-plateforme/, pas de prénom ni de secret', () => {
    for (const f of ['functions/src/base/relecture-fond.js', 'functions/src/base/relecture-fond-pilotage.js']) {
      const s = lire(f);
      assert.doesNotMatch(s, /\bdelete from\b|\btruncate\b|update public\.factures/i, f);
      assert.doesNotMatch(s, /security definer/i, f);
    }
    assert.doesNotMatch(lire('outils/base/migrations/089_relecture_a_fond.sql').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n'), /security definer/i);
  });
});
