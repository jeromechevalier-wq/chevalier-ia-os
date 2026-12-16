// Migration 111 : la relecture d'identité (functions/src/base/relecture-identite.js) et son lot (relecture-identite-lot.js). Sans base ni réseau : une base FAUSSE qui répond aux requêtes par
// leur texte. Ce que fait vraiment la base (cadenas, doublon, recalage de la fiche, retour arrière) est prouvé contre un vrai PostgreSQL par outils/base/tests/111_relecture_identite.sql et
// outils/base/tester-lecture.mjs. Exemples INVENTÉS (SIREN à la clé de Luhn juste), à 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  relireIdentite, refusIdentite, REFUS_IDENTITE, siretContredit, AVERTISSEMENTS_DOUTEUX, ROBOT_IDENTITE, SOURCE_IDENTITE, WORKFLOW_IDENTITE, ajoutIdentite, memeNom, douteIdentite, sirensDuClient,
  sirenDejaConnu, numeroCompact, sansNumerosClient, SQL_SIREN_CONNU,
} from '../functions/src/base/relecture-identite.js';
import {
  relireIdentiteLot, lireIds, texteRapport, LOT_IDENTITE_MAX, COUT_INCONNU_EUR, PHRASE_ESSAI, PHRASE_VIDE, PHRASE_IDENTITE_ILLISIBLE, PHRASE_CLE_ABSENTE, SQL_DEPENSE_IDENTITE,
} from '../functions/src/base/relecture-identite-lot.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { ErreurIaTransitoire } from '../functions/src/base/lecture-factures/moteur.js';
import { oublierLienCouts } from '../functions/src/base/historique-facture.js';
import * as H from '../js/modules/achatsfactures/historique-facture-logique.js';
import { numeroNormalise } from '../functions/partage/achats-controles.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const F = '11111111-1111-4111-8111-111111111111';
const G = '22222222-2222-4222-8222-222222222222';
const SCAN0 = '33333333-3333-4333-8333-333333333333';
const SIREN = '732829320';   // clé de Luhn juste, exemple inventé
const SIRET = '73282932000074';
const SIREN_CLIENT = '552100554';
const SIRET_TIERS = '41000001200014';   // une entreprise TIERCE INVENTÉE (SIREN et SIRET à la clé de Luhn juste, même gabarit que tester-lecture.mjs), ni le client ni le fournisseur
const SIREN_DESTINATAIRE_LU = '404000002';   // un destinataire LU par l'IA, différent de l'espace (inventé, Luhn juste)
const IDENTITE = { siren: SIREN_CLIENT, siret: null, noms: ['Client Exemple'] };
const CONFIG = { espace: 'espace-a', bucket: 'b', instance: 'i', base: 'b' };
const QUI = 'personne@exemple.test';

const analyseAvant = (o = {}) => ({ numero: 'N-1', fournisseur: { nom: 'Fournisseur Exemple', adresse: '1 rue Inventée', siren: null, siret: null }, lecture: 'ia', avertissements: [], ...o });
const scanAffiche = (o = {}) => ({ id: SCAN0, fichier_path: 'f/x.pdf', piece_jointe: 'x.pdf', numero: 'N-1', date_facture: '2026-11-02', fournisseur: 'Fournisseur Exemple', montant_ht: 100, montant_tva: 20,
  montant_ttc: 120, type_document: 'facture', extraction: analyseAvant(), extraction_erreur: null, fournisseur_siren: null, ...o });
const analyseLue = (o = {}) => ({ numero: 'N-1', fournisseur: { nom: 'Fournisseur Exemple', adresse: 'Autre adresse lue', siren: SIREN, siret: SIRET, tva: 'FR32732829320' }, origine_identifiant: 'siret_texte',
  avertissements: [], destinataire: { nom: 'Client Exemple', siren: SIREN_CLIENT }, ...o });
const appel = (o = {}) => ({ etape: 'lecture', modele: 'm', jetons_entree: 10, jetons_sortie: 5, cout_eur: 0.0014, taux_usd_eur: 0.9, date_taux: '2026-12-01', id: 'gen-1', ...o });
const lu = (o = {}, ex = {}) => ({
  ok: true, appels: [appel()], autres: [],
  scan: { numero: 'N-1', date_facture: '2026-11-02', fournisseur: 'Fournisseur Exemple', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture', extraction: analyseLue(ex) },
  lignes: [], ...o,
});

/** Une base fausse : répond selon le texte de la requête ; garde la liste des écritures, des coûts, des transactions. */
function fausseBase({ fiche = {}, scan = scanAffiche(), installee = true, historique = true, autre = null, sirenApres = 'auto', apresLecture = null, erreurEcriture = null, connus = [] } = {}) {
  const j = { ecritures: [], couts: [], transactions: [], ecrites: 0, lectures: 0, roles: [], sirenConnu: [], autreFiche: [] };
  const ficheOk = { archivee: false, statut: 'a_valider', fournisseur_siren: null, fournisseur_id: null, numero_normalise: 'N-1', corrigee: false, identite_corrigee: false, decidee_un_jour: false,
    lecture_en_attente: false, cles_a_jour: true, ...fiche };
  const acces = {
    async dansTransaction(config, robot, lectureSeule, travail) {
      j.transactions.push(lectureSeule ? 'lecture' : 'ecriture');
      j.roles.push(robot);
      const ecrit = [];
      let dernierScan = null;
      const cx = {
        async interroger(sql, valeurs = []) {
          if (/to_regprocedure\('public.relecture_identite\(\)'\)/.test(sql)) return { rows: [{ ok: installee }] };
          if (/to_regprocedure\('public.historique_facture\(\)'\)/.test(sql)) return { rows: [{ ok: historique }] };
          if (/cross join lateral public.cles_lues_facture/.test(sql)) { j.lectures += 1; return { rows: fiche === null ? [] : [j.lectures > 1 && apresLecture ? { ...ficheOk, ...apresLecture } : ficheOk] }; }
          if (/from public.factures_scans s where s.facture_id = \$1 order by/.test(sql)) return { rows: [j.lectures > 1 && apresLecture?.scan ? apresLecture.scan : scan] };
          if (/i.id <> \$1 and i.fournisseur_siren/.test(sql)) { j.autreFiche.push(valeurs); return { rows: autre ? [{ id: autre }] : [] }; }
          if (/as nom_enregistre/.test(sql)) { if (!lectureSeule) throw new Error('SQL_SIREN_CONNU hors lecture seule'); j.sirenConnu.push(valeurs); return { rows: connus.map((n) => ({ nom_enregistre: n })) }; }
          if (/insert into public.couts_ia/.test(sql)) { if (lectureSeule) throw new Error('écriture en lecture seule'); j.couts.push({ sql, valeurs }); return { rows: [] }; }
          if (/pg_advisory_xact_lock|for update/.test(sql)) return { rows: [] };
          if (/^(savepoint|release savepoint|rollback to savepoint) cout_lie$/.test(sql)) return { rows: [] };
          if (/insert into public.factures_scans/.test(sql)) { if (lectureSeule) throw new Error('écriture en lecture seule'); if (erreurEcriture) throw erreurEcriture; dernierScan = JSON.parse(valeurs[1]); ecrit.push(['scan', valeurs]); return { rows: [{ id: 'S1' }] }; }
          if (/select fournisseur_siren from public.factures_identite where id/.test(sql)) return { rows: [{ fournisseur_siren: sirenApres === 'auto' ? dernierScan?.fournisseur?.siren ?? null : sirenApres }] };
          if (/journaliser_modification/.test(sql)) { ecrit.push(['journal', valeurs]); return { rows: [] }; }
          throw new Error(`requête inattendue : ${sql.slice(0, 80)}`);
        },
      };
      const r = await travail(cx);   // une erreur annule tout (rien n'est gardé)
      if (!lectureSeule) { j.ecritures.push(...ecrit); if (ecrit.length) j.ecrites += 1; }
      return r;
    },
  };
  return { acces, j };
}
const fichierOk = { lire: async () => ({ contenu: Buffer.from('%PDF') }) };
const moteur = (lecture, vu = {}) => async (p) => { vu.appels = (vu.appels ?? 0) + 1; vu.p = p; if (p.noterAppels) await p.noterAppels(lecture.appels ?? []); return lecture; };
const lancer = (base, lecture, extra = {}) => relireIdentite({ lireFacture: moteur(lecture), acces: base.acces, config: CONFIG, factureId: F, demandeePar: QUI, stockage: fichierOk, identite: IDENTITE,
  client: {}, modele: 'm', modeleSecours: 's', maintenant: () => Date.UTC(2026, 11, 16, 10), ...extra });
const refuse = async (base, lecture, raison, extra) => {
  await assert.rejects(lancer(base, lecture, extra), (e) => e.raison === raison && e.code === raison && e instanceof ErreurPorte, raison);
  assert.equal(base.j.ecrites, 0, `${raison} : rien d'écrit dans la facture`);
};

describe('111 : relire l\'identité d\'UNE facture', () => {
  test('4 nominal : un scan « relecture:identite » (copie du scan affiché + SIREN, SIRET, TVA), une ligne de journal, dans UNE transaction ; la fiche relue après', async () => {
    oublierLienCouts();
    const b = fausseBase();
    const r = await lancer(b, lu());
    assert.deepEqual(r, { ecrit: true, essai: false, siren: SIREN, siret: SIRET, origine: 'siret_texte', appels: 1 });
    assert.deepEqual(b.j.ecritures.map((e) => e[0]), ['scan', 'journal']);
    assert.equal(b.j.ecrites, 1, 'une seule transaction d\'écriture de métier');
    const [ref, ajout, scanId] = b.j.ecritures[0][1];
    assert.equal(ref, `${F}/${SCAN0}`, 'référence « <facture>/<scan affiché> »');
    assert.equal(scanId, SCAN0);
    const a = JSON.parse(ajout);
    assert.deepEqual(a.fournisseur, { nom: 'Fournisseur Exemple', adresse: '1 rue Inventée', siren: SIREN, siret: SIRET, tva: 'FR32732829320' }, 'jamais le nom ni l\'adresse lus');
    assert.equal(a.origine_identifiant, 'siret_texte');
    assert.deepEqual(Object.keys(a).sort(), ['fournisseur', 'origine_identifiant', 'relecture_identite']);
    assert.equal(a.relecture_identite.scan, SCAN0);
    assert.equal(a.relecture_identite.modele, 'm');
    const journal = b.j.ecritures[1][1];
    assert.equal(journal[1], 'robot:lecture', 'qui = le robot de lecture');
    assert.deepEqual(JSON.parse(journal[3]), { relecture_identite_de: F, siren: SIREN, origine: 'siret_texte', demandee_par: QUI, demandee_par_ou: 'lot' });
    assert.ok(b.j.roles.every((x) => x.voie === 'robot_lecture' && x.utilisateur === 'robot:lecture'), 'toujours la voie du robot de lecture');
    assert.equal(SOURCE_IDENTITE, 'relecture:identite');
  });

  test('4 la voie et la personne qui lance sont obligatoires (erreur AVANT tout appel)', async () => {
    const b = fausseBase();
    await assert.rejects(lancer(b, lu(), { demandeePar: '' }), TypeError);
    await assert.rejects(lancer(b, lu(), { robot: { voie: 'porte', utilisateur: 'x' } }), TypeError);
    assert.equal(b.j.transactions.length, 0);
  });

  test('4 (g) l\'ajout : TVA seulement si elle manquait, SIRET d\'une autre entreprise écarté, jamais tva_ue ni une clé à null pour l\'origine', () => {
    const avecTva = ajoutIdentite(analyseAvant({ fournisseur: { nom: 'A', tva: 'FR00000000000' } }), analyseLue(), { le: 'x', scan: SCAN0 });
    assert.equal(avecTva.fournisseur.tva, 'FR00000000000', 'l\'ancienne TVA reste');
    assert.equal(siretContredit(analyseLue({ fournisseur: { siren: SIREN, siret: '55210055400017' } })), true, 'SIRET d\'une autre entreprise : contradiction');
    assert.equal(siretContredit(analyseLue()), false);
    assert.equal(siretContredit(analyseLue({ fournisseur: { siret: '55210055400017' } })), false, 'SIRET seul : pas de contradiction');
    const sansOrigine = ajoutIdentite(analyseAvant(), analyseLue({ origine_identifiant: undefined, fournisseur: { siren: SIREN, tva_ue: 'DE123' } }), { le: 'x', scan: SCAN0 });
    assert.equal('origine_identifiant' in sansOrigine, false);
    assert.equal('tva_ue' in sansOrigine.fournisseur, false);
    assert.equal(sansOrigine.fournisseur.siret, null);
    assert.deepEqual(ajoutIdentite(analyseAvant({ fournisseur: null }), analyseLue(), { le: 'x', scan: SCAN0 }).fournisseur, { siren: SIREN, siret: SIRET, tva: 'FR32732829320' }, 'ancien fournisseur absent = objet vide');
  });

  test('4 (e bis) un nom « le même » : identique sans accents ni ponctuation, ou l\'un contient l\'autre (4 caractères au moins) ; nom enregistré vide : pas comparé', () => {
    assert.equal(memeNom('FOURNISSEUR ÉXEMPLE', 'Fournisseur Exemple'), true);
    assert.equal(memeNom('Fournisseur Exemple SAS', 'Fournisseur Exemple'), true);
    assert.equal(memeNom('ABC', 'ABC Matériaux'), false, 'moins de 4 caractères');
    assert.equal(memeNom('Un Autre Nom', 'Fournisseur Exemple'), false);
    assert.equal(memeNom('', 'Fournisseur Exemple'), false);
    assert.equal(memeNom('Un Autre Nom', ''), true);
    assert.equal(douteIdentite({ avertissements: ['identifiants_differents'] }), true);
    assert.equal(douteIdentite({ avertissements: ['identifiant_ambigu:123'] }), true);
    assert.equal(douteIdentite({ avertissements: ['lignes_lues_en_ttc'] }), false);
    assert.equal(douteIdentite({ inversion: { a: 1 } }), true);
    assert.deepEqual([...sirensDuClient({ siren: SIREN_CLIENT, siret: '35600000000048' }, { destinataire: { siret: '73282932000074' } })].sort(), ['356000000', SIREN_CLIENT, SIREN].sort());
  });

  test('6 chaque refus GRATUIT est une raison nommée : rien n\'est écrit, aucun appel payant', async () => {
    const cas = [
      ['pas_installee', { installee: false }], ['introuvable', { fiche: null }], ['archivee', { fiche: { archivee: true } }], ['decidee', { fiche: { statut: 'acceptee' } }],
      ['rouverte', { fiche: { decidee_un_jour: true } }], ['corrigee', { fiche: { corrigee: true } }], ['corrigee', { fiche: { identite_corrigee: true } }],
      ['cles', { fiche: { cles_a_jour: false } }], ['lecture_en_attente', { fiche: { lecture_en_attente: true } }],
      ['pas_lue', { scan: scanAffiche({ extraction_erreur: 'x' }) }], ['pas_lue', { scan: scanAffiche({ extraction: null }) }], ['fichier', { scan: scanAffiche({ fichier_path: null }) }],
      ['deja_identifiee', { fiche: { fournisseur_siren: SIREN } }], ['deja_identifiee', { scan: scanAffiche({ extraction: analyseAvant({ fournisseur: { nom: 'x', siret: '7328' } }) }) }],
      ['fournisseur_deja_choisi', { fiche: { fournisseur_id: G } }],
      ['fournisseur_ue', { scan: scanAffiche({ extraction: analyseAvant({ fournisseur: { nom: 'x', tva_ue: 'DE123456789' } }) }) }],
      ['identite_douteuse', { scan: scanAffiche({ extraction: analyseAvant({ inversion: { fournisseur_lu: {} } }) }) }],
      ['identite_douteuse', { scan: scanAffiche({ extraction: analyseAvant({ fournisseur_ecarte: { nom: 'x' } }) }) }],
      ['identite_douteuse', { scan: scanAffiche({ extraction: analyseAvant({ fournisseur_doute: 'fournisseur_incertain' }) }) }],
      ['totaux_absents', { scan: scanAffiche({ montant_ht: null }) }], ['totaux_absents', { fiche: { numero_normalise: null } }],
    ];
    for (const [raison, o] of cas) {
      const base = fausseBase(o);
      const vu = {};
      await assert.rejects(lancer(base, lu(), { lireFacture: moteur(lu(), vu) }), (e) => e.raison === raison && e.appels === 0, raison);
      assert.equal(vu.appels ?? 0, 0, `${raison} : aucun appel à l'IA`);
      assert.equal(base.j.couts.length, 0, `${raison} : aucun coût`);
      assert.equal(base.j.ecrites, 0, `${raison} : rien d'écrit`);
    }
    await refuse(fausseBase(), lu(), 'identite_espace_illisible', { identite: { siren: null } });
    await refuse(fausseBase(), lu(), 'fichier', { stockage: { lire: async () => null } });
  });

  test('6 chaque refus APRÈS la lecture : raison nommée, rien d\'écrit, le coût payé est noté', async () => {
    const mod = (s, ex) => lu({ scan: { ...lu().scan, ...s, extraction: analyseLue(ex) } });
    const cas = [
      ['lecture_ratee', lu({ ok: false })],
      ['document_introuvable', mod({ numero: 'AUTRE' }, { numero: 'AUTRE' })], ['document_introuvable', lu({ autres: [lu()] })],
      ['totaux_differents', mod({ montant_ht: 101 })], ['totaux_differents', mod({ montant_tva: 21 })], ['totaux_differents', mod({ montant_ttc: 121 })],
      ['totaux_differents', mod({ date_facture: '2026-11-03' })], ['totaux_differents', mod({ type_document: 'avoir' })],
      ['identite_douteuse', mod({}, { avertissements: ['identifiants_differents'] })], ['identite_douteuse', mod({}, { avertissements: ['identite_client_inconnue'] })],
      ['identite_douteuse', mod({}, { inversion: { fournisseur_lu: {} } })],
      ['siren_du_client', mod({}, { fournisseur: { nom: 'Fournisseur Exemple', siren: SIREN, siret: '55210055400017' } })],   // [Fable] SIRET et SIREN qui se contredisent : rien n'est écrit. (C) 16/12 : numéro du client retiré, refus siren_du_client
      ['identite_douteuse', mod({}, { fournisseur: { nom: 'Fournisseur Exemple', siren: SIREN, siret: SIRET_TIERS } })],   // (C) 16/12 : vraie contradiction entre deux numéros (SIRET d'une entreprise tierce) : toujours un refus
      ['fournisseur_ue', mod({}, { fournisseur: { nom: 'Fournisseur Exemple', tva_ue: 'DE123456789' } })],
      ['fournisseur_different', mod({ fournisseur: 'Un Autre Nom' }, { fournisseur: { nom: 'Un Autre Nom', siren: SIREN } })],
      ['rien_trouve', mod({}, { fournisseur: { nom: 'Fournisseur Exemple' } })], ['rien_trouve', mod({}, { fournisseur: { nom: 'Fournisseur Exemple', siren: '732829321' } })],
      ['siren_du_client', mod({}, { fournisseur: { nom: 'Fournisseur Exemple', siren: SIREN_CLIENT } })],
      ['siren_du_client', mod({}, { destinataire: { siren: SIREN } })],
    ];
    for (const a of AVERTISSEMENTS_DOUTEUX) cas.push(['identite_douteuse', mod({}, { avertissements: [a] })]);
    for (const [raison, lecture] of cas) {
      const base = fausseBase();
      await assert.rejects(lancer(base, lecture), (e) => e.raison === raison && e.appels === 1, raison);
      assert.equal(base.j.ecrites, 0, `${raison} : rien d'écrit`);
      assert.equal(base.j.couts.length, 1, `${raison} : le coût payé est noté`);
    }
    // Le SIREN du destinataire lu sur le SCAN AFFICHÉ protège aussi.
    const b = fausseBase({ scan: scanAffiche({ extraction: analyseAvant({ destinataire: { siret: SIRET } }) }) });
    await refuse(b, lu(), 'siren_du_client');
    for (const k of Object.keys(REFUS_IDENTITE)) assert.ok(refusIdentite(k).message, k);
  });

  test('3 doublon : lu en lecture seule AVANT l\'écriture, avec l\'id de l\'autre fiche ; refus du cadenas ; [Fable 3] fiche restée vide après l\'ajout = TOUT annulé', async () => {
    const b1 = fausseBase({ autre: G });
    await assert.rejects(lancer(b1, lu()), (e) => e.raison === 'doublon' && e.autre === G);
    assert.ok(!b1.j.transactions.slice(1).includes('ecriture') || b1.j.ecrites === 0);
    assert.equal(b1.j.ecrites, 0);
    const b2 = fausseBase({ erreurEcriture: Object.assign(new Error('x'), { detail: 'facture_doublon' }) });
    await refuse(b2, lu(), 'doublon');
    const b3 = fausseBase({ sirenApres: null });
    await refuse(b3, lu(), 'doublon');
    assert.equal(b3.j.ecritures.length, 0, 'ni le scan ni le journal ne sont gardés');
  });

  test('4 (h) l\'état a changé entre la lecture et l\'écriture : « changee » ; refus du cadenas sans changement : erreur INATTENDUE', async () => {
    await refuse(fausseBase({ apresLecture: { scan: scanAffiche({ id: 'S9' }) } }), lu(), 'changee');
    await refuse(fausseBase({ apresLecture: { statut: 'acceptee' } }), lu(), 'changee');
    await refuse(fausseBase({ apresLecture: { fournisseur_siren: SIREN } }), lu(), 'deja_identifiee');
    const b = fausseBase({ erreurEcriture: Object.assign(new Error('x'), { detail: 'relecture_refusee' }) });
    await assert.rejects(lancer(b, lu()), (e) => !e.raison && e.detail === 'relecture_refusee');
    assert.equal(b.j.ecrites, 0);
  });

  test('5 coûts : une ligne par appel AVANT l\'écriture, workflow « relecture-identite », lien vers le scan seulement pour de bon ; référence jamais fixe', async () => {
    oublierLienCouts();
    const b = fausseBase();
    await lancer(b, lu({ appels: [appel({ id: null }), appel({ id: null, etape: 'secours', cout_eur: null })] }));
    assert.equal(b.j.couts.length, 2);
    assert.match(b.j.couts[0].sql, /'relecture-identite'/);
    assert.equal(b.j.couts[0].valeurs[0], F, 'objet = la facture');
    assert.equal(b.j.couts[0].valeurs[3], 'manuel');
    assert.equal(b.j.couts[0].valeurs[12], `${F}/identite/2026-12-16T10:00:00.000Z/1-lecture`);
    assert.equal(b.j.couts[1].valeurs[12], `${F}/identite/2026-12-16T10:00:00.000Z/2-secours`);
    assert.equal(b.j.couts[0].valeurs[13], `${F}/${SCAN0}`, 'lien (105) = la référence du scan écrit');
    assert.ok(b.j.transactions.indexOf('ecriture') < b.j.transactions.lastIndexOf('ecriture'), 'coûts dans une transaction à part, avant celle du scan');
    // L'id rendu par le fournisseur d'IA sert de référence quand il existe.
    const c = fausseBase();
    await lancer(c, lu());
    assert.equal(c.j.couts[0].valeurs[12], 'gen-1');
    // Une erreur d'appel : les coûts déjà payés sont notés, l'erreur remonte telle quelle.
    const d = fausseBase();
    const err = Object.assign(new ErreurIaTransitoire('x'), { appels: [appel()] });
    await assert.rejects(lancer(d, lu(), { lireFacture: async () => { throw err; } }), (e) => e === err);
    assert.equal(d.j.couts.length, 1);
    assert.equal(WORKFLOW_IDENTITE, 'relecture-identite');
  });

  test('8 essai : la même chaîne jusqu\'à l\'ajout, AUCUNE transaction d\'écriture de métier ; doublon dit ; coûts payés notés SANS lien', async () => {
    oublierLienCouts();
    const b = fausseBase();
    const r = await lancer(b, lu(), { essai: true });
    assert.deepEqual(r, { ecrit: false, essai: true, siren: SIREN, siret: SIRET, origine: 'siret_texte', appels: 1 });
    assert.equal(b.j.ecritures.length, 0);
    assert.equal(b.j.couts.length, 1);
    assert.equal(b.j.couts[0].valeurs.length, 13, 'pas de lien en essai (le scan n\'existera jamais)');
    await assert.rejects(lancer(fausseBase({ autre: G }), lu(), { essai: true }), (e) => e.raison === 'doublon' && e.autre === G);
  });
});

describe('SI2 (16/12/2026) : trois assouplissements de la relecture d\'identité', () => {
  const autreNom = (ex = {}, s = {}) => lu({ scan: { ...lu().scan, fournisseur: 'Un Autre Nom Lu', ...s, extraction: analyseLue({ fournisseur: { nom: 'Un Autre Nom Lu', siren: SIREN, siret: SIRET }, ...ex }) } });
  const numeroLu = (numero, s = {}) => lu({ scan: { ...lu().scan, numero, ...s, extraction: analyseLue({ numero }) } });

  test('SI2-1 (A) nom relu différent, SIREN déjà sur une autre facture au même nom enregistré : écrit, marqué siren_deja_connu, nom et adresse d\'avant gardés, requête en lecture seule', async () => {
    oublierLienCouts();
    const b = fausseBase({ connus: ['FOURNISSEUR EXEMPLE'] });
    const r = await lancer(b, autreNom());
    assert.deepEqual(r, { ecrit: true, essai: false, siren: SIREN, siret: SIRET, origine: 'siret_texte', appels: 1, siren_deja_connu: true });
    assert.deepEqual(b.j.sirenConnu, [[F, SIREN]], 'la requête reçoit [facture, SIREN]');
    const a = JSON.parse(b.j.ecritures[0][1][1]);
    assert.equal(a.fournisseur.nom, 'Fournisseur Exemple', 'jamais le nom relu');
    assert.equal(a.fournisseur.adresse, '1 rue Inventée', 'jamais l\'adresse relue');
    assert.deepEqual(JSON.parse(b.j.ecritures[1][1][3]), { relecture_identite_de: F, siren: SIREN, origine: 'siret_texte', demandee_par: QUI, demandee_par_ou: 'lot', siren_deja_connu: true });
    // Nom relu VIDE ou absent : pas d'assouplissement (A), le refus d'avant reste, sans requête.
    for (const nom of ['', null]) {
      const v = fausseBase({ connus: ['Fournisseur Exemple'] });
      await refuse(v, lu({ scan: { ...lu().scan, fournisseur: nom, extraction: analyseLue({ fournisseur: { nom, siren: SIREN, siret: SIRET } }) } }), 'fournisseur_different');
      assert.equal(v.j.sirenConnu.length, 0, `nom relu ${JSON.stringify(nom)} : aucune requête SQL_SIREN_CONNU`);
    }
  });

  test('SI2-2 (A) SIREN jamais vu pour ce nom : fournisseur_different, rien d\'écrit (aucune autre facture, autre nom, nom enregistré vide)', async () => {
    for (const connus of [[], ['Un Troisième Nom'], [''], [null]]) {
      const b = fausseBase({ connus });
      await refuse(b, autreNom(), 'fournisseur_different');
      assert.equal(b.j.sirenConnu.length, 1, `requête envoyée (${JSON.stringify(connus)})`);
    }
  });

  test('SI2-3 (A) nom différent + SIREN du client, sans SIREN lisible, ou SIRET / SIREN qui se contredisent : fournisseur_different, la requête n\'est PAS envoyée', async () => {
    const cas = [
      autreNom({ fournisseur: { nom: 'Un Autre Nom Lu', siren: SIREN_CLIENT } }),
      autreNom({ fournisseur: { nom: 'Un Autre Nom Lu' } }),
      autreNom({ fournisseur: { nom: 'Un Autre Nom Lu', siren: SIREN, siret: SIRET_TIERS } }),
    ];
    for (const lecture of cas) {
      const b = fausseBase({ connus: ['Fournisseur Exemple'] });
      await refuse(b, lecture, 'fournisseur_different');
      assert.equal(b.j.sirenConnu.length, 0, 'aucune requête SQL_SIREN_CONNU');
    }
  });

  test('SI2-4 (A) les autres garde-fous restent : doublon ; essai (rien d\'écrit, marqué) ; essai sans SIREN en base = refus ; nom identique = aucune requête de plus', async () => {
    const b1 = fausseBase({ connus: ['Fournisseur Exemple'], autre: G });
    await assert.rejects(lancer(b1, autreNom()), (e) => e.raison === 'doublon' && e.autre === G);
    assert.equal(b1.j.ecrites, 0);
    oublierLienCouts();
    const b2 = fausseBase({ connus: ['Fournisseur Exemple'] });
    const r = await lancer(b2, autreNom(), { essai: true });
    assert.deepEqual(r, { ecrit: false, essai: true, siren: SIREN, siret: SIRET, origine: 'siret_texte', appels: 1, siren_deja_connu: true });
    assert.equal(b2.j.ecritures.length, 0, 'aucune écriture de métier');
    assert.equal(b2.j.couts.length, 1, 'coût noté');
    await refuse(fausseBase({ connus: [] }), autreNom(), 'fournisseur_different', { essai: true });
    const b3 = fausseBase({ connus: ['Fournisseur Exemple'] });
    const r3 = await lancer(b3, lu());
    assert.equal(b3.j.sirenConnu.length, 0, 'nom identique : aucune requête SQL_SIREN_CONNU');
    assert.equal('siren_deja_connu' in r3, false);
  });

  test('SI2-5 (A) sirenDejaConnu et le texte de SQL_SIREN_CONNU (le filtre réel est prouvé sur la vraie base, 111.4)', () => {
    assert.equal(sirenDejaConnu(['FOURNISSEUR ÉXEMPLE'], 'Fournisseur Exemple'), true, 'casse et accents');
    assert.equal(sirenDejaConnu(['Fournisseur Exemple SAS'], 'Fournisseur Exemple'), true, 'l\'un contient l\'autre');
    assert.equal(sirenDejaConnu(['Un Autre Nom'], 'Fournisseur Exemple'), false, 'autre nom');
    assert.equal(sirenDejaConnu([], 'Fournisseur Exemple'), false, 'liste vide');
    assert.equal(sirenDejaConnu(['Fournisseur Exemple'], ''), false, 'nom de la facture vide');
    assert.equal(sirenDejaConnu(['', null, ' - '], 'Fournisseur Exemple'), false, 'noms de la liste vides');
    for (const x of ['select distinct', 'statut_de_facture(i.id) <> \'refusee\'', 'i.archive_le is null', 'not i.test', 'i.id <> $1', 'order by x.rang desc limit 1']) assert.ok(SQL_SIREN_CONNU.includes(x), x);
    assert.ok(!SQL_SIREN_CONNU.includes('i.id <> $1 and i.fournisseur_siren'));
    assert.doesNotMatch(SQL_SIREN_CONNU, /\b(insert|update|delete)\b/i);
  });

  test('SI2-6 (B) numéro enregistré avec séparateurs, relu sans : le document est retrouvé, écrit', async () => {
    for (const [enregistre, relus] of [['606-98521', ['60698521']], ['154863-1', ['154863/1', '1548631']], ['119-10123066-017-0010', ['119101230660170010']]]) {
      for (const relu of relus) {
        const b = fausseBase({ fiche: { numero_normalise: enregistre } });
        const r = await lancer(b, numeroLu(relu));
        assert.equal(r.ecrit, true, `${enregistre} / ${relu}`);
      }
    }
  });

  test('SI2-7 (B) les garde-fous restent ; deux temps : le numéro exact passe avant la comparaison sans séparateurs', async () => {
    const fiche = { numero_normalise: '606-98521' };
    await refuse(fausseBase({ fiche }), numeroLu('60698521', { date_facture: '2026-11-03' }), 'totaux_differents');
    await refuse(fausseBase({ fiche }), lu({ ...numeroLu('60698521'), autres: [numeroLu('606.985.21')] }), 'document_introuvable');
    await refuse(fausseBase({ fiche }), numeroLu('60698522'), 'document_introuvable');
    const b = fausseBase({ fiche });
    await lancer(b, numeroLu('60698521'));
    assert.equal(b.j.autreFiche[0][2], '606-98521', 'le doublon est cherché avec numero_normalise d\'origine');
    // Deux temps : un document au numéro EXACT et un autre qui ne colle que sans séparateurs → le document exact est pris, comme aujourd'hui.
    const exact = fausseBase({ fiche: { numero_normalise: 'A-1-12' } });
    const r = await lancer(exact, lu({ ...numeroLu('A-1-12'), autres: [numeroLu('A-11-2')] }));
    assert.equal(r.ecrit, true);
    for (const vide of ['', null]) await refuse(fausseBase({ fiche: { numero_normalise: 'N-1' } }), lu({ scan: { ...lu().scan, numero: vide, extraction: analyseLue({ numero: vide }) } }), 'document_introuvable');
  });

  test('SI2-8 (B) numeroCompact ; numeroNormalise d\'origine inchangé', () => {
    for (const n of ['606 98521', '606-98521', '606/98521', '606.98521']) assert.equal(numeroCompact(n), '60698521', n);
    assert.equal(numeroCompact('0012-3'), '123');
    assert.equal(numeroCompact('a-1'), 'A1');
    assert.equal(numeroCompact(''), null);
    assert.equal(numeroCompact(null), null);
    assert.equal(numeroNormalise('606 98521'), '606-98521');
  });

  test('SI2-11 (C) relecture : option posée pour le moteur ; sansNumerosClient ; seuls les numéros CONNUS de l\'espace sont retirés avant de juger', async () => {
    const vu = {};
    await lancer(fausseBase(), lu(), { lireFacture: moteur(lu(), vu) });
    assert.equal(vu.p.espace.doutesSansNumerosClient, true);
    const connus = sirensDuClient(IDENTITE);
    const x = { fournisseur: { nom: 'A', siren: SIREN_CLIENT, siret: `${SIREN_CLIENT}00017` }, autre: 1 };
    const copie = structuredClone(x);
    assert.deepEqual(sansNumerosClient(x, connus), { fournisseur: { nom: 'A', siren: null, siret: null }, autre: 1 });
    assert.deepEqual(x, copie, 'l\'objet reçu n\'est pas modifié');
    assert.deepEqual(sansNumerosClient({ fournisseur: { siren: SIREN, siret: SIRET } }, connus), { fournisseur: { siren: SIREN, siret: SIRET } });
    const mod = (f, ex = {}) => lu({ scan: { ...lu().scan, extraction: analyseLue({ fournisseur: { nom: 'Fournisseur Exemple', ...f }, ...ex }) } });
    await refuse(fausseBase(), mod({ siren: SIREN, siret: '55210055400017' }), 'siren_du_client');
    await refuse(fausseBase(), mod({ siren: SIREN, siret: SIRET_TIERS }), 'identite_douteuse');
    const b = fausseBase();
    const r = await lancer(b, mod({ siren: SIREN_CLIENT, siret: SIRET }));
    assert.deepEqual([r.ecrit, r.siren, r.siret], [true, SIREN, SIRET], 'SIREN de l\'espace + SIRET du fournisseur : écrit, SIREN = 9 premiers chiffres du SIRET');
    // Le destinataire LU par l'IA n'est pas un numéro connu : il n'est pas retiré avant de juger.
    await refuse(fausseBase(), mod({ siren: SIREN_DESTINATAIRE_LU, siret: SIRET_TIERS }, { destinataire: { nom: 'Destinataire Lu', siren: SIREN_DESTINATAIRE_LU } }), 'identite_douteuse');
    const avecScan = fausseBase({ scan: scanAffiche({ extraction: analyseAvant({ destinataire: { siren: SIREN_DESTINATAIRE_LU } }) }) });
    await refuse(avecScan, mod({ siren: SIREN_DESTINATAIRE_LU, siret: SIRET_TIERS }), 'identite_douteuse');
  });

  test('SI2-12 (C) les avertissements restent des doutes ; une société étrangère reste refusée', async () => {
    const mod = (ex) => lu({ scan: { ...lu().scan, extraction: analyseLue(ex) } });
    for (const a of AVERTISSEMENTS_DOUTEUX) await refuse(fausseBase(), mod({ avertissements: [a] }), 'identite_douteuse');
    await refuse(fausseBase(), mod({ fournisseur: { nom: 'Fournisseur Exemple', tva_ue: 'DE123456789' } }), 'fournisseur_ue');
  });

  test('SI2-13 lecture normale inchangée : l\'option n\'est posée QUE par la relecture d\'identité et lue QUE par mettreEnForme', () => {
    const dossier = new URL('functions/src/', racine);
    const avec = readdirSync(dossier, { recursive: true }).filter((f) => String(f).endsWith('.js') && lire(`functions/src/${f}`).includes('doutesSansNumerosClient')).map(String).sort();
    assert.deepEqual(avec, ['base/lecture-factures/moteur.js', 'base/relecture-identite.js']);
    const m = lire('functions/src/base/lecture-factures/moteur.js');
    const lignes = m.split('\n').filter((l) => l.includes('doutesSansNumerosClient') && !/^\s*\/\//.test(l));
    assert.equal(lignes.length, 1, 'une seule ligne de code du moteur la lit');
    assert.match(lignes[0], /espace\?\.doutesSansNumerosClient === true/);
    const debut = m.indexOf('export function mettreEnForme'); const fin = m.indexOf('\nfunction sirenEcritSeul');
    assert.ok(m.indexOf('doutesSansNumerosClient') > debut && m.lastIndexOf('doutesSansNumerosClient') < fin, 'seulement dans mettreEnForme');
    const r = lire('functions/src/base/relecture-identite.js').split('\n').filter((l) => /doutesSansNumerosClient: true/.test(l) && !/^\s*\/\//.test(l));
    assert.equal(r.length, 1, 'une seule ligne de la relecture la pose');
  });
});

describe('111 : le lot (sans écran)', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const base = (o = {}) => {
    const vu = { relues: [], lignes: [] };
    let total = 0;
    return {
      vu,
      lot: (x = {}) => relireIdentiteLot({
        ids: ids(3), essai: false, plafondEur: 1, journal: (l) => vu.lignes.push(l), identiteEspace: async () => IDENTITE, clientPour: async () => ({}),
        depense: async () => total,
        relire: async ({ factureId }) => { vu.relues.push(factureId); total += o.cout ?? 0.0014; if (o.relire) return o.relire(factureId, vu.relues.length); return { ecrit: true, siren: SIREN }; },
        ...x,
      }),
    };
  };

  test('7 ids : un uuid par ligne, doublons retirés, 300 au plus ; une ligne fausse arrête tout', () => {
    assert.deepEqual(lireIds(`${F}\n\n${F.toUpperCase()}\n${G}\n`), { ids: [F, G] });
    assert.match(lireIds(`${F}\npas-un-id`).erreur, /rien n'a été lu/);
    assert.match(lireIds(ids(LOT_IDENTITE_MAX + 1).join('\n')).erreur, /300 au plus/);
    assert.equal(lireIds(ids(LOT_IDENTITE_MAX).join('\n')).ids.length, 300);
  });

  test('7 nominal : une facture après l\'autre, rapport id / résultat / SIREN / coût ; le terminal ne montre ni nom ni montant', async () => {
    const b = base();
    const r = await b.lot();
    assert.equal(r.arret, 'fin');
    assert.deepEqual(r.lignes.map((l) => l.resultat), ['ecrite', 'ecrite', 'ecrite']);
    assert.equal(r.lignes[0].cout_eur, 0.0014);
    assert.equal(r.totaux.ecrites, 3);
    assert.ok(b.vu.lignes.every((l) => !/Fournisseur Exemple/.test(l)));
    const t = texteRapport(r, { le: 'x' });
    assert.match(t, /POUR DE BON/);
    assert.match(t, /\| 00000000-0000-4000-8000-000000000001 \| ecrite \| 732829320 \| 0.0014 \|/);
    assert.match(t, /111-revenir-facture\.sql/);
  });

  test('7 cas vide, identité illisible, clé absente : arrêt AVANT toute facture', async () => {
    const vide = await base().lot({ ids: [] });
    assert.equal(vide.arret, 'vide');
    assert.equal(vide.phrase, PHRASE_VIDE);
    for (const [x, arret, phrase] of [[{ identiteEspace: async () => null }, 'identite_espace_illisible', PHRASE_IDENTITE_ILLISIBLE],
      [{ identiteEspace: async () => { throw new Error('x'); } }, 'identite_espace_illisible', PHRASE_IDENTITE_ILLISIBLE],
      [{ clientPour: async () => { throw new Error('clé vide'); } }, 'cle_absente', PHRASE_CLE_ABSENTE]]) {
      const b = base();
      const r = await b.lot(x);
      assert.equal(r.arret, arret);
      assert.equal(r.phrase, phrase);
      assert.equal(b.vu.relues.length, 0, 'aucune facture lue');
      assert.equal(r.totaux.non_lues, 3);
    }
    await assert.rejects(base().lot({ ids: ['x'] }), TypeError);
  });

  test('7 [Fable 6] plafond tenu par la BASE, relu avant chaque facture : un coût INCONNU compte 0,02 € et arrête le lot', async () => {
    // Coût inconnu : la base le compte COUT_INCONNU_EUR ; plafond 0,05 € : deux factures (0,04 €), la troisième ne part pas (0,04 + 0,02 > 0,05).
    const b = base({ cout: COUT_INCONNU_EUR });
    const r = await b.lot({ plafondEur: 0.05 });
    assert.equal(r.arret, 'plafond');
    assert.equal(b.vu.relues.length, 2);
    assert.deepEqual(r.lignes.map((l) => l.resultat), ['ecrite', 'ecrite', 'non_lue']);
    assert.equal(r.totaux.non_lues, 1);
    // Une dépense d'AVANT le lancement ne compte pas.
    let total = 5;
    const c = await relireIdentiteLot({ ids: ids(1), essai: false, plafondEur: 0.05, identiteEspace: async () => IDENTITE, clientPour: async () => ({}), depense: async () => total,
      relire: async () => { total += 0.001; return { ecrit: true, siren: SIREN }; } });
    assert.equal(c.arret, 'fin');
    assert.match(SQL_DEPENSE_IDENTITE, /coalesce\(cout_eur, \$1::numeric\)/);
    assert.match(SQL_DEPENSE_IDENTITE, /workflow = 'relecture-identite'/);
  });

  test('7 arrêts : 3 erreurs d\'appel d\'affilée, 3 refus structurels d\'affilée, la PREMIÈRE erreur inattendue', async () => {
    const appelKo = base({ relire: () => { throw new ErreurIaTransitoire('x'); } });
    const r1 = await appelKo.lot({ ids: ids(5) });
    assert.equal(r1.arret, 'erreurs_appel');
    assert.equal(appelKo.vu.relues.length, 3);
    assert.equal(r1.totaux.non_lues, 2);
    const struct = base({ relire: () => { throw refusIdentite('totaux_differents', 1); } });
    const r2 = await struct.lot({ ids: ids(5) });
    assert.equal(r2.arret, 'refus_structurels');
    assert.equal(struct.vu.relues.length, 3);
    // Un refus « ordinaire » entre deux remet le compte à zéro.
    const mele = base({ relire: (id, n) => { throw refusIdentite(n % 2 ? 'siren_du_client' : 'rien_trouve', 1); } });
    assert.equal((await mele.lot({ ids: ids(5) })).arret, 'fin');
    const inattendue = base({ relire: () => { throw Object.assign(new Error('x'), { code: '42P01' }); } });
    const r3 = await inattendue.lot({ ids: ids(5) });
    assert.equal(r3.arret, 'erreur_inattendue');
    assert.equal(inattendue.vu.relues.length, 1);
    assert.equal(r3.lignes[0].resultat, 'erreur_inattendue');
    // Un doublon garde l'id de l'autre fiche dans le rapport.
    const doublon = base({ relire: () => { throw refusIdentite('doublon', 1, { autre: G }); } });
    const r4 = await doublon.lot({ ids: ids(1) });
    assert.equal(r4.lignes[0].autre, G);
    assert.match(texteRapport(r4), new RegExp(`doublon \\(autre fiche ${G}\\)`));
  });

  test('8 [Fable 12] essai : le rapport le dit en tête ; « à écrire » au lieu de « écrite »', async () => {
    const b = base({ relire: () => ({ ecrit: false, siren: SIREN }) });
    const r = await b.lot({ essai: true });
    assert.equal(r.totaux.a_ecrire, 3);
    assert.ok(b.vu.lignes.includes(PHRASE_ESSAI));
    const t = texteRapport(r, { le: 'x' });
    assert.ok(t.split('\n').slice(0, 3).join('\n').includes(PHRASE_ESSAI));
    assert.match(t, /ESSAI \(rien n'a été écrit\)/);
  });

  test('7 le script est MINCE, sans valeur propre à un espace : arguments obligatoires, rapport hors du dépôt, --pour-de-bon exige --confirmer = la base lue', () => {
    const s = lire('outils/base/relire-identite-lot.mjs');
    for (const x of ['--projet', '--espace', '--port', '--ids', '--qui', '--rapport', '--plafond-eur', '--pour-de-bon', '--confirmer']) assert.ok(s.includes(`'${x}'`), x);
    assert.match(s, /confirmer !== config\.base/);
    assert.match(s, /lireIdentiteAchats\(donnees\)/);
    assert.match(s, /identiteDestinataire\(fiche, ancien\)/);
    assert.doesNotMatch(s, /chevalier-ia-[a-z0-9]+/, 'aucun projet écrit');
    assert.doesNotMatch(s, /from 'pg'|import\('pg'\)/, 'pg n\'est chargé que par cloudsql.js');
    assert.doesNotMatch(s, /relireIdentiteLot\([^)]*for \(/, 'aucune boucle de lot dans le script');
  });
});

describe('111 : l\'historique d\'une facture relue', () => {
  test('10 une ligne « Relecture du SIREN par l\'IA : lue », comptée parmi les lectures par l\'IA ; un essai payé sans résultat a sa phrase', () => {
    const ev = H.evenementsHistorique([{ genre: 'relecture_identite', resultat: 'lue', quand: '2026-12-16T10:00:00Z', modeles: ['m'], cout_eur: 0.0014, nb_appels: 1, nb_appels_sans_cout: 0, cout_relie: true, rang: 2 }]);
    assert.equal(ev.length, 1, 'le genre est connu (sinon la ligne serait invisible alors que son coût compte)');
    assert.equal(H.estLectureIa(ev[0]), true);
    const l = H.ligneHistorique(ev[0]);
    assert.equal(l.texte, 'Relecture du SIREN par l’IA : ');
    assert.equal(l.mot, 'lue');
    assert.equal(l.sousLigne, 'Modèle : m');
    const essai = H.ligneHistorique({ genre: 'essai_sans_resultat', resultat: 'sans_resultat_identite', modeles: [], coutRelie: true, nbAppels: 1, nbAppelsSansCout: 0, coutEur: 0.001 });
    assert.equal(essai.texte, 'Relecture du SIREN sans résultat');
    const v = lire('outils/base/migrations/111_relecture_identite.sql');   // 105 est installée : 111 refait sa vue
    assert.match(v, /when 'relecture:identite' then 'relecture_identite'/);
    assert.match(v, /'sans_resultat_identite'/);
  });

  test('11 pas de porte, pas d\'outil de l\'assistant, pas d\'écran : le service n\'est appelé que par le lot', () => {
    for (const f of ['functions/src/index.js', 'functions/src/base/porte-requetes.js', 'functions/src/mcp/outils/achats.js']) assert.doesNotMatch(lire(f), /relecture-identite/, f);
    assert.equal(ROBOT_IDENTITE.voie, 'robot_lecture');
  });
});
