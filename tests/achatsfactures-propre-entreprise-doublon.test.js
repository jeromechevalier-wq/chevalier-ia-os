// FOU1 (22/12/2026) : deux signaux de plus dans « Nos contrôles ». (A) le numéro du fournisseur est celui de l'entreprise qui reçoit les factures ; (B) une facture sans SIREN porte le même
// numéro et le même total qu'une autre facture de l'espace. Un test par critère (le nom commence par son numéro). La règle est dans controles.js ; la liste, la fiche (plan et page), le
// statut rangé, le calcul « compte » et l'assistant doivent rendre le même point. DÉPÔT PUBLIC : « Fournisseur A », factures de 100 €, numéros INVENTÉS (clé de Luhn juste).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  controlerFacture, controleSiret, controleDoublon, sirenPropreEntreprise, avecSirenAffiche, constatDe, synthese, alertesAffichees, CONTROLES_ACQUITTABLES, VERSION_REGLE,
  PHRASE_PROPRE_ENTREPRISE, PHRASE_INVERSION, PHRASE_FOURNISSEUR_ECARTE, PHRASE_PANNE, numerosSansSiren,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, passeLesControles, reunirMemesNumero, LIMITE_HISTORIQUE } from '../js/modules/achatsfactures/pastilles.js';
import { calculerPastillesListe, lignesDeStatut, statutPerime } from '../js/modules/achatsfactures/statut-controles.js';
import { creerDonnees } from '../js/modules/achatsfactures/donnees.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { jouerPlan, cleSimple } from '../js/modules/achatsfactures/lectures-page.js';
import { corpsRejet } from '../js/modules/achatsfactures/rejet-logique.js';
import { essayerDeCompter, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES } from '../functions/src/base/compter-facture.js';
import { construireCatalogue, SQL_CATALOGUE_RELATIONS } from '../functions/src/base/porte-requetes.js';
import { IDENT } from './_donnees-achatsfactures.js';
import { fausseBase, service, donneesDeBase, FONCTIONS, EMAIL, id } from './_achats-essai.js';

const A_TOI = 'Le fournisseur lu est ta propre entreprise : facture émise par toi ?';
const DOUBLON = 'Doublon possible : même numéro et même total que la facture de Fournisseur A';
const SIREN_A = '732829320';
const SIRET_A = '73282932000074';
const SIREN_B = '552100554';
const DEST = { nom: IDENT.nom, siren: IDENT.siren, siret: IDENT.siret, adresse: null };
/** Une facture de 100 € lue sans rien à redire ; `four` : le fournisseur lu (null : aucun numéro). */
const fac = (idf, { four = { siret: SIRET_A }, extr = {}, ...o } = {}) => {
  const siren = four?.siret ? four.siret.slice(0, 9) : four?.siren ?? null;
  const f = { id: idf, statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur A', fournisseur_siren: siren, numero: 'FA-100', numero_normalise: 'FA-100', date_facture: '2026-11-20',
    montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null, extraction_erreur: null, created_at: '2026-11-20T08:00:00Z', chantier_id: null, etablissement_id: null, date_decision: null, ...o };
  f.extraction = o.extraction !== undefined ? o.extraction : { numero: f.numero, date_facture: f.date_facture, montant_ht: f.montant_ht, montant_tva: f.montant_tva, montant_ttc: f.montant_ttc,
    fournisseur: { nom: f.fournisseur, siret: null, siren: null, ...(four ?? {}) }, destinataire: DEST, ...extr };
  return f;
};
const sansSiren = (idf, o = {}) => fac(idf, { four: null, fournisseur: 'Fournisseur B', ...o });
const UNE_LIGNE = [{ position: 1 }];
const tous = (f, { memes = [], identite = IDENT, ...options } = {}) => controlerFacture(f, memes, UNE_LIGNE, identite, options);
const ligne = (cs, quoi) => cs.find((c) => c.id === quoi);
const siretDe = (f, o) => ligne(tous(f, o), 'siret');
const doublonDe = (f, autres) => ligne(tous(f, { memesNumeroSansSiren: autres }), 'doublon');
const PROPRE = fac('propre', { four: { siret: IDENT.siret }, fournisseur: 'Autre nom lu' });
const nbLignes = (l) => Object.fromEntries(l.map((f) => [f.id, 1]));
const pastille = (l, idf, complete = true) => calculerPastilles(l, nbLignes(l), complete, true, IDENT)[idf];

describe('FOU1 A : le fournisseur lu est ta propre entreprise', () => {
  test('FO-1 même SIREN : orange, phrase exacte, compté dans « N à vérifier »', () => {
    assert.equal(PHRASE_PROPRE_ENTREPRISE, A_TOI);
    const cs = tous(fac('f', { four: { siren: IDENT.siren } }));
    assert.deepEqual([ligne(cs, 'siret').etat, ligne(cs, 'siret').phrase], ['alerte', A_TOI]);
    assert.equal(synthese(cs), '1 point à vérifier');
  });
  test('FO-2 SIRET dont les 9 premiers chiffres sont ceux de l’entreprise ; identité connue par son seul SIRET', () => {
    assert.deepEqual([siretDe(PROPRE).etat, siretDe(PROPRE).phrase], ['alerte', A_TOI]);
    const parSiret = { ...IDENT, siren: null };
    assert.equal(siretDe(PROPRE, { identite: parSiret }).phrase, A_TOI);
    assert.equal(sirenPropreEntreprise(IDENT.siren, parSiret), IDENT.siren);
  });
  test('FO-3 numéro tapé à la main : même résultat ; corrigé vers un autre numéro valide, le point disparaît', () => {
    const saisi = (f, siren, siret) => avecSirenAffiche(f, { siren_saisi_a_la_main: true, fournisseur_siren_affiche: siren, fournisseur_siret_affiche: siret });
    for (const siret of [null, IDENT.siret]) assert.deepEqual([siretDe(saisi(fac('f'), IDENT.siren, siret)).etat, siretDe(saisi(fac('f'), IDENT.siren, siret)).phrase], ['alerte', A_TOI]);
    const corrigee = saisi(PROPRE, SIREN_A, SIRET_A);
    assert.deepEqual([siretDe(corrigee).etat, siretDe(corrigee).phrase], ['ok', `SIRET saisi à la main : ${SIRET_A}`]);
  });
  test('FO-4 autre SIREN valide : ligne inchangée, même si c’est celui du destinataire LU', () => {
    const f = fac('f', { extr: { destinataire: { ...DEST, siren: SIREN_A, siret: SIRET_A } } });
    assert.deepEqual([siretDe(f).etat, siretDe(f).phrase], ['ok', `SIRET lu : ${SIRET_A}`]);
  });
  test('FO-5 identité absente ou illisible : aucune alerte ; controleSiret sans identité (relecture de fond) : résultat d’avant', () => {
    for (const identite of [null, { illisible: true }, { ...IDENT, illisible: true }, {}]) assert.equal(siretDe(PROPRE, { identite }).etat, 'ok');
    assert.deepEqual(controleSiret(PROPRE.extraction, false, PROPRE.fournisseur), { id: 'siret', titre: 'SIRET du fournisseur', etat: 'ok', phrase: `SIRET lu : ${IDENT.siret}` });
  });
  test('FO-6 déjà rouge : même phrase, un seul point ; déjà orange : la phrase s’ajoute après « ; »', () => {
    const avec = (code, o = {}) => fac('f', { four: { siret: IDENT.siret }, ...o, extr: { avertissements: [code] } });
    const ecarte = siretDe(fac('f', { four: { siret: IDENT.siret }, fournisseur: null, extr: { fournisseur: { nom: 'Nom lu', siret: IDENT.siret }, avertissements: ['fournisseur_est_le_client'] } }));
    assert.deepEqual([ecarte.etat, ecarte.phrase], ['anomalie', PHRASE_FOURNISSEUR_ECARTE]);
    const inverse = siretDe(avec('fournisseur_destinataire_inverses'));
    assert.deepEqual([inverse.etat, inverse.phrase], ['anomalie', `SIRET lu : ${IDENT.siret} ; ${PHRASE_INVERSION}`]);
    const invalide = siretDe(fac('f', { four: { siret: '98765432400018' } }));
    assert.deepEqual([invalide.etat, invalide.phrase], ['anomalie', 'SIRET 98765432400018 invalide']);
    for (const code of ['fournisseur_nom_du_client', 'identite_completee_par_image']) {
      const avant = controleSiret(avec(code).extraction, false, 'Fournisseur A');
      const c = siretDe(avec(code));
      assert.deepEqual([avant.etat, c.etat, c.phrase], ['alerte', 'alerte', `${avant.phrase} ; ${A_TOI}`]);
      assert.equal(tous(avec(code)).filter((x) => x.etat === 'alerte').length, 1);
    }
  });
  test('FO-7 le constat d’acquittement porte le SIREN en cause', () => {
    const constat = (siren) => constatDe(siretDe(fac('f', { four: { siren } }), { identite: { ...IDENT, siren, siret: null } })).constat;
    assert.equal(constat(IDENT.siren), `${A_TOI} · SIREN ${IDENT.siren}`);
    assert.notEqual(constat(IDENT.siren), constat(SIREN_A));
  });
});

describe('FOU1 B : doublon possible d’une facture sans SIREN', () => {
  test('FO-8 même numéro et même total qu’une facture avec SIREN : orange, phrase exacte, l’autre facture désignée', () => {
    const c = doublonDe(sansSiren('copie'), [fac('orig')]);
    assert.deepEqual([c.etat, c.phrase, c.autreId, c.suit], ['alerte', DOUBLON, 'orig', undefined]);
    assert.equal(doublonDe(sansSiren('copie'), [fac('orig', { fournisseur: ' ' })]).phrase, 'Doublon possible : même numéro et même total qu’une autre facture');
    // Le numéro AFFICHÉ (corrigé) de la facture regardée compte aussi ; pas encore lue : le résultat est gardé. L'autre facture est comparée par sa seule clé.
    assert.equal(doublonDe(sansSiren('copie', { numero_normalise: 'ANCIEN' }), [fac('orig')]).autreId, 'orig');
    assert.equal(doublonDe(sansSiren('copie', { extraction: null }), [fac('orig')]).autreId, 'orig');
    assert.equal(doublonDe(sansSiren('copie'), [fac('orig', { numero_normalise: null })]).suit, 'siret');
  });
  test('FO-9 les deux factures sans SIREN : signal sur chacune', () => {
    const l = [sansSiren('a'), sansSiren('b')];
    assert.deepEqual([doublonDe(l[0], [l[1]]).autreId, doublonDe(l[1], [l[0]]).autreId], ['b', 'a']);
    for (const k of ['a', 'b']) assert.ok(pastille(l, k).points.some((x) => /même numéro et même total que la facture de Fournisseur B/.test(x.message)));
  });
  test('FO-10 un centime d’écart : aucun signal ; HT absent d’un côté : les TTC ; jamais un HT comparé à un TTC', () => {
    assert.equal(doublonDe(sansSiren('c'), [fac('o', { montant_ht: 100.01 })]).suit, 'siret'); // TTC égaux : le HT décide
    assert.equal(doublonDe(sansSiren('c', { montant_ht: null }), [fac('o')]).autreId, 'o');
    assert.equal(doublonDe(sansSiren('c'), [fac('o', { montant_ht: null })]).autreId, 'o');
    assert.equal(doublonDe(sansSiren('c', { montant_ht: null }), [fac('o', { montant_ttc: 120.01 })]).suit, 'siret');
    assert.equal(doublonDe(sansSiren('c', { montant_ht: 120, montant_ttc: null }), [fac('o', { montant_ht: null, montant_ttc: 120 })]).suit, 'siret');
  });
  test('FO-11 numéro ou total absent : résultat d’avant', () => {
    for (const o of [{ numero: null, numero_normalise: null }, { montant_ht: null, montant_ttc: null }]) {
      const f = sansSiren('c', o);
      assert.deepEqual(numerosSansSiren(f), []);
      for (const autres of [[fac('o', o)], null]) assert.deepEqual(doublonDe(f, autres), doublonDe(f, undefined));
      assert.equal(doublonDe(f, null).suit, 'siret');
    }
  });
  test('FO-12 autre facture rejetée : aucun signal ; plusieurs possibles : celle qui compte, puis la plus ancienne, puis l’identifiant, quel que soit l’ordre', () => {
    assert.equal(doublonDe(sansSiren('c'), [fac('o', { statut: 'refusee' })]).suit, 'siret');
    const compte = fac('z', { statut: 'acceptee', date_facture: '2026-11-25' });
    const [vieille, jeune, sansDate] = [fac('y', { date_facture: '2026-11-01' }), fac('x', { date_facture: '2026-11-02' }), fac('a', { date_facture: null })];
    for (const l of [[compte, vieille, jeune], [jeune, vieille, compte]]) assert.equal(doublonDe(sansSiren('c'), l).autreId, 'z');
    for (const l of [[sansDate, jeune, vieille], [vieille, jeune, sansDate]]) assert.equal(doublonDe(sansSiren('c'), l).autreId, 'y');
    for (const l of [[fac('n'), fac('m')], [fac('m'), fac('n')]]) assert.equal(doublonDe(sansSiren('c'), l).autreId, 'm');
  });
  test('FO-13 lecture en échec, coupée ou liste incomplète : gris « panne », jamais vert ; option absente ou aucune autre facture : résultat d’avant', async () => {
    const c = doublonDe(sansSiren('c'), null);
    assert.deepEqual([c.etat, c.nonFait, c.phrase], ['indisponible', 'panne', PHRASE_PANNE]);
    assert.equal(reunirMemesNumero([Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => ({ id: i }))]), null);
    assert.equal(reunirMemesNumero([[], null]), null);
    assert.deepEqual(reunirMemesNumero([[{ id: 1 }], [{ id: 1 }, { id: 2 }]]), [{ id: 1 }, { id: 2 }]);
    const avant = controleDoublon(sansSiren('c'), []);
    assert.deepEqual(avant, { id: 'doublon', titre: 'Doublon', etat: 'indisponible', suit: 'siret', phrase: 'Non contrôlé : voir la ligne « SIRET du fournisseur »', phraseSeule: 'Non contrôlé : SIRET du fournisseur non lu ou invalide' });
    assert.deepEqual(controleDoublon(sansSiren('c'), [], []), avant);
    const gros = [sansSiren('c'), ...Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => fac(`g${i}`))];
    assert.equal(await fiche(gros).dn.listerMemeNumero(gros[0]), null);
    for (const [l, complete] of [[gros, true], [[sansSiren('c'), fac('o')], false]]) assert.ok(!pastille(l, 'c', complete).points.some((x) => /même numéro et même total/.test(x.message)));
  });
  test('FO-14 avec SIREN ou TVA de l’UE : l’option ne change rien, et rien n’est cherché', () => {
    for (const f of [fac('s'), fac('u', { four: { tva_ue: 'DE123456789' } })]) {
      assert.deepEqual(numerosSansSiren(f), []);
      for (const l of [[fac('o', { four: { siren: SIREN_B } })], null]) assert.deepEqual(tous(f, { memesNumeroSansSiren: l }), tous(f));
    }
  });
});

// ---------------------------------------------------------------- les appelants
/** Faux client du navigateur sur une liste de factures ; note les lectures de la table des factures. */
function client(factures) {
  const appels = [];
  const passe = (l, [col, op, v]) => (op === 'eq' ? String(l[col]) === String(v) : op === 'neq' ? String(l[col]) !== String(v) : op === 'in' ? v.includes(l[col]) : op === 'is' ? l[col] == null
    : op === 'ilike' ? String(l[col] ?? '').toLowerCase() === String(v).toLowerCase() : false);
  return { appels, cleBase: () => 'base-essai', appeler: async () => [],
    async lire(t, o = {}) {
      if (t === 'factures') appels.push(cleSimple(t, o));
      const source = t === 'factures' ? factures : t === 'lignes_facture' ? factures.map((f) => ({ facture_id: f.id, position: 1 })) : [];
      let l = source.filter((x) => (o.filtres ?? []).every((f) => passe(x, f)));
      const tronque = !!o.tailleLot && l.length > o.tailleLot;
      if (o.tailleLot) l = l.slice(0, o.tailleLot);
      return { lignes: l.map((x) => Object.fromEntries(o.colonnes.map((c) => [c, x[c] ?? null]))), tronque, message: '' };
    } };
}
const fiche = (factures) => { const c = client(factures); return { c, dn: creerDonneesExaminer({ client: c, actions: {} }) }; };
const parNumero = (appels) => appels.filter((k) => k.includes('"numero_normalise","eq"'));

describe('FO-15 le même point partout : liste, statut rangé, fiche, plan, « compte », assistant', () => {
  const [IDC, IDO] = [id(901), id(902)];
  const cas = {
    'FO-1': { f: { ...PROPRE, id: IDC }, autres: [], quoi: 'siret', phrase: A_TOI, attendu: `SIRET du fournisseur : ${A_TOI}` },
    'FO-8': { f: sansSiren(IDC), autres: [fac(IDO, { statut: 'acceptee' })], quoi: 'doublon', phrase: DOUBLON, attendu: DOUBLON },
  };
  for (const [nom, { f, autres, quoi, phrase, attendu }] of Object.entries(cas)) {
    const liste = [f, ...autres];
    test(`FO-15 ${nom} : liste et statut rangé`, async () => {
      assert.ok(pastille(liste, IDC).points.some((x) => x.message === attendu && !x.rouge));
      const r = await calculerPastillesListe(creerDonnees({ client: client(liste), actions: null }), IDENT);
      const l = lignesDeStatut(r.liste, r.pastilles).find((x) => x.facture_id === IDC);
      assert.ok(l.pastille.points.some((x) => x.message === attendu && !x.rouge));
      assert.ok(l.nb_a_verifier >= 1);
    });
    test(`FO-15 ${nom} : la fiche et le plan de la page, les mêmes requêtes`, async () => {
      const { c, dn } = fiche(liste);
      const memes = await dn.listerMemeNumero(f);
      const l = ligne(tous(f, { memesNumeroSansSiren: memes }), quoi);
      assert.deepEqual([l.etat, l.phrase], ['alerte', phrase]);
      const plan = client(liste);
      const j = await jouerPlan(plan, IDC);
      assert.deepEqual(parNumero(plan.appels), parNumero(c.appels));
      assert.equal(parNumero(plan.appels).length, quoi === 'doublon' ? 1 : 0);
      if (quoi === 'doublon') assert.deepEqual(j.lectures.find((x) => parNumero([cleSimple(x.table, x.options)]).length).lignes, memes);
    });
    test(`FO-15 ${nom} : l’assistant et le calcul « compte »`, async () => {
      const colonnesEnPlus = { v_factures_points_acquittes: ['facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id'] };
      const b = fausseBase({ donnees: { ...donneesDeBase(), factures: liste, lignes_facture: [{ id: id(990), facture_id: IDC, position: 1, designation: 'Ciment', quantite: 1, montant_ht: 100 }] }, colonnesEnPlus,
        panne: (sql) => (sql === SQL_INTERRUPTEUR ? { rows: [{ actif: true }] } : sql === SQL_VERROU_FICHE ? { rows: [{ la: 1 }] } : sql === SQL_POINTS_ACQUITTES ? { rows: [] } : null) });
      const { s } = service({ base: b, identite: async () => ({ fiche: { raison_sociale: IDENT.nom, siren: IDENT.siren }, ancien: null }) });
      const lu = ligne((await s.lireFacture({ email: EMAIL, factureId: IDC })).controles, quoi);
      assert.deepEqual([lu.etat, lu.phrase], ['alerte', phrase]);
      const cx = await b.ouvrir();
      const fonction = (nomF) => ({ nom: nomF, ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] });
      const cat = construireCatalogue((await cx.interroger(SQL_CATALOGUE_RELATIONS)).rows, [...FONCTIONS, fonction('factures_compter'), fonction('sans_validation_actif')]);
      const r = await essayerDeCompter(cx, cat, { factureId: IDC, agenceId: null, qui: EMAIL }, { contexte: s.contexteComptage });
      assert.equal(r.comptee, false);
      assert.ok(r.points?.some((x) => x.code === quoi && x.message === attendu), JSON.stringify(r));
    });
  }
  test('FO-13 l’assistant : 500 factures au même numéro → « non fait »', async () => {
    const donnees = { ...donneesDeBase(), factures: [sansSiren(IDC), ...Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => fac(id(2000 + i)))], lignes_facture: [] };
    const { s } = service({ base: fausseBase({ donnees }) });
    const c = ligne((await s.lireFacture({ email: EMAIL, factureId: IDC })).controles, 'doublon');
    assert.deepEqual([c.etat, c.nonFait], ['indisponible', 'panne']);
  });
});

describe('FOU1 suites : ranger, rejeter, version', () => {
  test('FO-16 « ta propre entreprise » ne passe pas les contrôles ; dans les alertes à motif et parmi les contrôles acquittables', () => {
    assert.equal(passeLesControles(tous(fac('f')), fac('f')), true);
    assert.equal(passeLesControles(tous(PROPRE), PROPRE), false);
    assert.deepEqual(alertesAffichees(tous(PROPRE)), [{ code: 'siret', niveau: 'orange', message: `SIRET du fournisseur : ${A_TOI}` }]);
    assert.ok(CONTROLES_ACQUITTABLES.includes('siret') && CONTROLES_ACQUITTABLES.includes('doublon'));
  });
  test('FO-17 rejet « Doublon » : l’autre facture part comme original ; « Ce n’est pas une facture » : sans original ; rejet annulé, le point revient', () => {
    const f = sansSiren('c');
    assert.equal(corpsRejet({ f, code: 'doublon', phrase: '', autreId: doublonDe(f, [fac('orig')]).autreId }).original_id, 'orig');
    assert.equal('original_id' in corpsRejet({ f: PROPRE, code: 'pas_une_facture', phrase: '' }), false);
    assert.equal(pastille([{ ...PROPRE, statut: 'refusee' }], 'propre').points, undefined);
    assert.ok(pastille([PROPRE], 'propre').points.some((x) => x.message.endsWith(A_TOI)));
  });
  test('FO-18 un statut rangé avec l’ancienne version est périmé', () => {
    const l = { facture_id: 'f', version_regle: VERSION_REGLE, demande_en_attente: false, calcule_le: '2026-01-01T00:00:00Z' };
    assert.equal(statutPerime(l), false);
    assert.equal(statutPerime({ ...l, version_regle: VERSION_REGLE - 1 }), true);
  });
});
