// Acquitter 2 (22/12/2026) : un point acquitté est PASSÉ. La règle (controles.js : `acquittable`, `appliquerAcquittements`), et la parité entre la fiche, la liste, le statut rangé du serveur,
// le comptage et l'assistant. Un test par critère (AE-…, A2-…) ; les gestes à l'écran sont dans e2e/achatsfactures-points-acquittes.spec.js, la base dans outils/base/tests/142 et 145.
// DÉPÔT PUBLIC : « Fournisseur A », factures de 100 €, numéros INVENTÉS (clé de Luhn juste), adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  controlerFacture, constatDe, acquittable, appliquerAcquittements, indexerPointsAcquittes, indexerBonsAilleurs, normaliserConstat, synthese, pointsAffiches, alertesAffichees, texteAcquittes, CONTROLES_ACQUITTABLES,
  RAISON_ACQUITTEMENT_MAX, VERSION_REGLE,
} from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles, niveauPastille, passeLesControles, etatDePastille } from '../js/modules/achatsfactures/pastilles.js';
import { calculerPastillesListe, lignesDeStatut, statutPerime } from '../js/modules/achatsfactures/statut-controles.js';
import { creerDonnees, lirePointsAcquittesEspace } from '../js/modules/achatsfactures/donnees.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { pastillesFiltres, filtrer, pastillesCarte, CRITERES_VIDES, CHOIX_FILTRE_CONTROLES } from '../js/modules/achatsfactures/logique.js';
import { BULLE_TITRE_DESTINATAIRE } from '../js/modules/achatsfactures/nom-entreprise.js';
import { surveillerLectures } from '../functions/src/base/controles-factures.js';
import { essayerDeCompter, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES } from '../functions/src/base/compter-facture.js';
import { construireCatalogue, SQL_CATALOGUE_RELATIONS } from '../functions/src/base/porte-requetes.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { IDENT, IBAN_D, IBAN_E } from './_donnees-achatsfactures.js';
import { fausseBase, service, donneesDeBase, FONCTIONS, EMAIL, id } from './_achats-essai.js';

const lire = (c) => readFileSync(new URL(`../${c}`, import.meta.url), 'utf8');
const SIRET_A = '73282932000074';
const SIREN_A = SIRET_A.slice(0, 9);
const DEST = { nom: IDENT.nom, siren: IDENT.siren, siret: IDENT.siret, adresse: null };
const IDC = id(900);
/** Une facture de 100 € lue sans rien à redire. */
const fac = (idf = IDC, { four = { siret: SIRET_A }, extr = {}, ...o } = {}) => {
  const siren = four?.siret ? four.siret.slice(0, 9) : null;
  const f = { id: idf, statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur A', fournisseur_siren: siren, numero: `FA-${String(idf).slice(-3)}`, numero_normalise: `FA-${String(idf).slice(-3)}`,
    date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null, extraction_erreur: null, created_at: '2026-11-20T08:00:00Z',
    chantier_id: null, etablissement_id: null, date_decision: null, ...o };
  f.extraction = o.extraction !== undefined ? o.extraction : { numero: f.numero, date_facture: f.date_facture, montant_ht: f.montant_ht, montant_tva: f.montant_tva, montant_ttc: f.montant_ttc,
    fournisseur: { nom: f.fournisseur, siret: null, siren: null, ...(four ?? {}) }, destinataire: DEST, ...extr };
  return f;
};
const UNE_LIGNE = [{ position: 1 }];
const tous = (f, { memes = [], lignes = UNE_LIGNE, identite = IDENT, ...options } = {}) => controlerFacture(f, memes, lignes, identite, options);
const point = (cs, quoi) => cs.find((c) => c.id === quoi);
const allumes = (cs) => cs.filter((c) => c.etat === 'alerte' || c.etat === 'anomalie');
/** Ce que la base rend pour un point acquitté (vue des acquittements en vigueur). */
const acquit = (c, sur = {}) => ({ id: 'pa-1', facture_id: IDC, controle: c.id, ...constatDe(c), raison: null, cree_le: '2026-12-22T09:00:00Z', cree_par: 'gestion@exemple.test', par_ou: 'ecran', ...sur });
/** Acquitte tous les points de `f` : rend les contrôles recalculés et les lignes d'acquittement. */
const toutAcquitter = (f, o = {}) => { const pointsAcquittes = tous(f, o).filter(acquittable).map((c) => acquit(c, { facture_id: f.id })); return { pointsAcquittes, cs: tous(f, { ...o, pointsAcquittes }) }; };
const nbLignes = (l) => Object.fromEntries(l.map((f) => [f.id, 1]));
const pastille = (l, idf, points = null, bons = undefined) => calculerPastilles(l, nbLignes(l), true, true, IDENT, null, undefined, null, undefined, undefined, points && indexerPointsAcquittes(points), indexerBonsAilleurs(bons))[idf];
const ECART = (o = {}) => fac(IDC, { montant_ttc: 130, ...o });

describe('Acquitter 2 : quels points s’acquittent', () => {
  test('AE-1 chaque point orange ou rouge (information obligatoire manquante et IBAN compris) ; jamais un vert, un gris, une même cause, ni l’agence', () => {
    const cas = [ECART(), fac(IDC, { four: null, fournisseur: 'Fournisseur B' }), fac(IDC, { extr: { destinataire: null } }), fac(IDC, { date_facture: null, extr: { date_facture: null } }), fac(IDC, { lignes_somme_ht: 98, lignes_etat: 'somme_ecart' })];
    const vus = new Set();
    for (const f of cas) for (const c of tous(f)) {
      const allume = c.etat === 'alerte' || c.etat === 'anomalie';
      assert.equal(acquittable(c), allume, `${c.id} ${c.etat} ${c.phrase}`);
      if (allume) vus.add(c.id);
    }
    const iban = point(tous(fac(IDC, { iban_normalise: IBAN_E, extr: { iban: IBAN_E } }), { memes: [fac('a', { statut: 'acceptee', iban_normalise: IBAN_D }), fac('b', { statut: 'acceptee', iban_normalise: IBAN_D })] }), 'iban');
    assert.equal(iban.etat, 'alerte'); assert.equal(acquittable(iban), true);
    for (const x of ['totaux', 'siret', 'destinataire', 'numero_date', 'lignes']) assert.ok(vus.has(x), x);
    assert.equal(acquittable({ id: 'agence', titre: 'Agence', etat: 'alerte', phrase: 'Agence du fournisseur non choisie : obligatoire' }), false);
    assert.ok(!CONTROLES_ACQUITTABLES.includes('agence'));
    for (const c of [null, undefined, {}]) assert.equal(acquittable(c), false);
  });
  test('AE-20 doublon de même numéro, rouge et orange : pas acquittable ; une ligne glissée en base est ignorée partout', () => {
    for (const [statut, etat] of [['acceptee', 'anomalie'], ['a_valider', 'alerte']]) {
      const autre = fac('autre', { statut, numero: 'FA-900', numero_normalise: 'FA-900' });
      const f = fac(IDC, { numero: 'FA-900', numero_normalise: 'FA-900' });
      const c = point(tous(f, { memes: [autre] }), 'doublon');
      assert.deepEqual([c.etat, c.memeNumero, acquittable(c)], [etat, true, false]);
      const glissee = [acquit(c)];
      const apres = tous(f, { memes: [autre], pointsAcquittes: glissee });
      assert.deepEqual([point(apres, 'doublon').etat, point(apres, 'doublon').acquitte], [etat, undefined]);
      assert.equal(passeLesControles(apres, f), false);
      const p = pastille([f, autre], IDC, glissee);
      assert.equal(p.niveau, 'danger'); assert.equal(p.acquittes, undefined);
    }
  });
});

describe('Acquitter 2 : un point acquitté est passé', () => {
  test('AE-2 un point orange acquitté : vert, l’état d’origine gardé ; la synthèse perd un point et gagne « 1 point acquitté »', () => {
    const f = fac(IDC, { extr: { destinataire: null } });
    const avant = tous(f);
    const c = point(avant, 'destinataire');
    assert.equal(c.etat, 'alerte');
    const apres = tous(f, { pointsAcquittes: [acquit(c)] });
    const d = point(apres, 'destinataire');
    assert.deepEqual([d.etat, d.etatConstate, d.phrase, d.manque], ['ok', 'alerte', c.phrase, undefined]);
    assert.deepEqual(d.acquitte, { id: 'pa-1', le: '2026-12-22T09:00:00Z', par: 'gestion@exemple.test', parOu: 'ecran', raison: null });
    assert.equal(synthese(avant), '1 point à vérifier');
    assert.equal(pointsAffiches(apres).length, 0); assert.equal(alertesAffichees(apres).length, 0);
    assert.match(synthese(apres), /1 point acquitté$/); assert.doesNotMatch(synthese(apres), /à vérifier/);
    assert.deepEqual([texteAcquittes(1), texteAcquittes(2)], ['1 point acquitté', '2 points acquittés']);
  });
  test('AE-3 un point rouge acquitté : le même résultat ; « (dont 1 anomalie) » disparaît', () => {
    const f = ECART({ extr: { destinataire: null } });
    const avant = tous(f);
    assert.match(synthese(avant), /dont 1 anomalie/);
    const apres = tous(f, { pointsAcquittes: [acquit(point(avant, 'totaux'))] });
    assert.deepEqual([point(apres, 'totaux').etat, point(apres, 'totaux').etatConstate], ['ok', 'anomalie']);
    assert.doesNotMatch(synthese(apres), /anomalie/); assert.match(synthese(apres), /^1 point à vérifier.*1 point acquitté$/);
  });
  test('AE-7 constat changé (autre écart, autre facture en doublon, autre état) : le point se rallume et dit qu’il était acquitté', () => {
    const ancien = acquit(point(tous(ECART()), 'totaux'));
    const c = point(tous(ECART({ montant_ttc: 140 }), { pointsAcquittes: [ancien] }), 'totaux');
    assert.deepEqual([c.etat, c.acquitte, c.acquitteAutreConstat], ['anomalie', undefined, { le: '2026-12-22T09:00:00Z' }]);
    const sansNumero = fac(IDC, { numero: null, numero_normalise: null, extr: { numero: null } });
    const d = point(tous(sansNumero, { memes: [fac('j1')] }), 'doublon');
    const e = point(tous(sansNumero, { memes: [fac('j2', { numero: 'FA-j1', numero_normalise: 'FA-J1' })], pointsAcquittes: [acquit({ ...d, phrase: d.phrase })] }), 'doublon');
    assert.deepEqual([e.etat, !!e.acquitteAutreConstat], ['alerte', true], 'une autre facture : autre constat');
    const f = point(tous(ECART(), { pointsAcquittes: [{ ...ancien, etat_constate: 'alerte' }] }), 'totaux');
    assert.deepEqual([f.etat, !!f.acquitteAutreConstat], ['anomalie', true], 'un autre état : autre constat');
  });
  test('AE-8 constat identique après une relecture (mêmes valeurs, objets neufs) : reste vert', () => {
    const a = [acquit(point(tous(ECART()), 'totaux'))];
    assert.equal(point(tous(structuredClone(ECART()), { pointsAcquittes: a }), 'totaux').etat, 'ok');
  });
  test('AE-9 espaces ordinaire, insécable et fine insécable : le même constat, dans les deux sens', () => {
    const c = { id: 'lignes', titre: 'Lignes', etat: 'alerte', phrase: 'Somme des lignes : 1 234,56 €' };
    for (const e of ['\u00a0', '\u202f', '  ']) {
      const autre = { ...c, phrase: c.phrase.replace(/ /g, e) };
      assert.equal(appliquerAcquittements([autre], [acquit(c)])[0].etat, 'ok');
      assert.equal(appliquerAcquittements([c], [{ ...acquit(c), constat: autre.phrase }])[0].etat, 'ok');
      assert.equal(normaliserConstat(autre.phrase), normaliserConstat(c.phrase));
    }
  });
  test('AE-11 facture sans SIREN : le seul point « SIRET du fournisseur » acquitté suffit (le Doublon gris ne compte pas)', () => {
    const f = fac(IDC, { four: null, fournisseur: 'Fournisseur B' });
    const avant = tous(f, { memesNumeroSansSiren: [] });
    assert.deepEqual(allumes(avant).map((c) => c.id), ['siret']);
    const { cs } = toutAcquitter(f, { memesNumeroSansSiren: [] });
    assert.equal(niveauPastille(cs, f).niveau, 'ok'); assert.equal(passeLesControles(cs, f), true);
  });
  test('AE-12 pastille : tout acquitté = VERTE « 1 point acquitté » ; contrôle non fait = tiret gris ; un point encore allumé = orange, avec le nombre acquitté', () => {
    const f = ECART();
    const a = toutAcquitter(f).pointsAcquittes;
    const verte = pastille([f], IDC, a);
    assert.deepEqual([verte.niveau, verte.acquittes], ['ok', 1]); assert.match(verte.texte, /1 point acquitté/);
    assert.equal(etatDePastille(verte).etat, 'aucun');
    const nonFait = tous(f, { identite: { illisible: true }, pointsAcquittes: a });
    assert.equal(niveauPastille(nonFait, f).niveau, 'neutre'); assert.equal(passeLesControles(nonFait, f), false);
    const deux = ECART({ extr: { destinataire: null } });
    const p = pastille([deux], IDC, [acquit(point(tous(deux), 'totaux'))]);
    assert.deepEqual([p.niveau, p.rouge, p.acquittes], ['danger', false, 1]);
    assert.equal(pastille([f], IDC).acquittes, undefined, 'aucun acquittement : la pastille d’avant, sans champ de plus');
  });
  test('AE-13 filtre « Contrôles » : trois choix ; « Un point à vérifier » ne montre plus la facture toute acquittée, « Avec un point acquitté » la montre', () => {
    assert.deepEqual(CHOIX_FILTRE_CONTROLES.map((c) => (Array.isArray(c) ? c[1] : c.libelle)), ['Tous', 'Un point à vérifier', 'Aucun point', 'Avec un point acquitté']);
    const f = ECART(); const g = { ...ECART(), id: 'g' };
    const pastilles = { [f.id]: pastille([f], IDC, toutAcquitter(f).pointsAcquittes), g: pastille([g], 'g') };
    const garde = (controles) => filtrer([f, g], { ...CRITERES_VIDES, controles }, { pastilles }).map((x) => x.id);
    assert.deepEqual([garde('oui'), garde('non'), garde('acquitte')], [['g'], [IDC], [IDC]]);
    assert.ok(JSON.stringify(pastillesFiltres({ ...CRITERES_VIDES, controles: 'acquitte' }, String)).includes('avec un point acquitté'));
    assert.match(lire('js/modules/achatsfactures/adresse-schema.js'), /'oui', 'non', 'acquitte'/);
  });
  test('AE-15 « C’est bien une facture » : les contrôles normaux, précédés de la ligne verte « Document » ; le repère de la liste disparaît ; annulé, la ligne unique revient', () => {
    const f = fac(IDC, { four: null, type_document: null, fournisseur: null, numero: null, numero_normalise: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, lignes_etat: null, lignes_somme_ht: null,
      extraction: { fournisseur: null, destinataire: null, numero: null, montant_ht: null, montant_tva: null, montant_ttc: null } });
    const seul = tous(f, { lignes: [] });
    assert.deepEqual(seul.map((c) => [c.id, c.etat]), [['document', 'indisponible']]);
    assert.equal(acquittable(seul[0]), true);
    const a = [acquit(seul[0])];
    const cs = tous(f, { lignes: [], pointsAcquittes: a });
    assert.deepEqual([cs[0].id, cs[0].etat], ['document', 'ok']);
    assert.ok(cs.length >= 8); assert.equal(point(cs, 'totaux').etat, 'alerte', 'elle n’est pas verte pour autant');
    const p = calculerPastilles([f], {}, true, true, IDENT, null, undefined, null, undefined, undefined, indexerPointsAcquittes(a))[IDC];
    assert.equal(p.niveau, 'danger');
    assert.equal(p.documentAcquitte, true);
    const mots = (x) => pastillesCarte(f, x).map((m) => JSON.stringify(m)).join();
    assert.match(mots({}), /Pas une facture/); assert.doesNotMatch(mots({ documentAcquitte: true }), /Pas une facture/);
    assert.deepEqual(tous(f, { lignes: [], pointsAcquittes: [] }).map((c) => c.id), ['document']);
  });
  test('AE-16 IBAN différent acquitté : CETTE facture seulement ; un autre IBAN rallume', () => {
    const memes = [fac('a', { statut: 'acceptee', iban_normalise: IBAN_D }), fac('b', { statut: 'acceptee', iban_normalise: IBAN_D })];
    const f = fac(IDC, { iban_normalise: IBAN_E, extr: { iban: IBAN_E } });
    const g = { ...structuredClone(f), id: 'g', numero: 'FA-G', numero_normalise: 'FA-G' };
    const a = [acquit(point(tous(f, { memes }), 'iban'))];
    const liste = [f, g, ...memes];
    assert.equal(point(tous(f, { memes, pointsAcquittes: a }), 'iban').etat, 'ok');
    assert.equal(pastille(liste, IDC, a).niveau, 'ok'); assert.equal(pastille(liste, 'g', a).niveau, 'danger');
    const autre = fac(IDC, { iban_normalise: 'DE89370400440532013000', extr: { iban: 'DE89370400440532013000' } });
    assert.equal(point(tous(autre, { memes, pointsAcquittes: a }), 'iban').etat, 'alerte');
  });
  test('A2-3 facture « pas lue » avec un doublon allumé acquittable : l’acquittement compte ; la facture n’est pas verte', () => {
    const f = fac(IDC, { numero: null, numero_normalise: null, extraction: null, extraction_erreur: 'echec', lignes_etat: null });
    const memes = [fac('j1')];
    const avant = tous(f, { memes, lignes: [] });
    const c = point(avant, 'doublon');
    assert.equal(c.etat, 'alerte'); assert.equal(acquittable(c), true);
    const apres = tous(f, { memes, lignes: [], pointsAcquittes: [acquit(c)] });
    assert.equal(point(apres, 'doublon').etat, 'ok');
    assert.equal(niveauPastille(apres, f).niveau === 'ok', false); assert.equal(passeLesControles(apres, f), false);
  });
});

/* ------------------------------------------------------------------ La même réponse partout */
function clientDe(tables, { panne = null, sans142 = false } = {}) {
  const appels = [];
  return { appels, cleBase: () => 'base-essai', appeler: async () => [], async lire(t, o = {}) {
    appels.push(t);
    if (t === panne) throw Object.assign(new Error('panne'), { code: 'erreur_base' });
    if (t === 'v_factures_points_acquittes' && sans142) throw Object.assign(new Error('absente'), { statut: 404, code: 'relation_inconnue', codeServeur: 'relation_inconnue' });
    const lignes = (tables[t] ?? []).filter((l) => (o.filtres ?? []).every(([c, op, v]) => (op === 'eq' ? String(l[c]) === String(v) : true)));
    return { lignes, tronque: false, message: '' };
  } };
}
const SANS_NUMERO = () => fac(IDC, { numero: null, numero_normalise: null, extr: { numero: null } });
const J = (n, o = {}) => fac(`j${n}`, { numero: `FJ-${n}`, numero_normalise: `FJ-${n}`, ...o });

describe('Acquitter 2 : la fiche, la liste, le serveur, le comptage et l’assistant disent pareil', () => {
  test('AE-14 trois jumelles dans deux ordres : la même autre facture ; l’acquittement de la fiche éteint le point de la liste', () => {
    const f = SANS_NUMERO();
    for (const [trois, attendu] of [[[J(1), J(2), J(3)], 'j1'], [[J(1), J(2), J(3, { statut: 'acceptee' })], 'j3']]) {
      const a = point(tous(f, { memes: trois }), 'doublon');
      const b = point(tous(f, { memes: [...trois].reverse() }), 'doublon');
      assert.deepEqual([constatDe(a), a.autreId], [constatDe(b), attendu]);
      const points = tous(f, { memes: trois }).filter(acquittable).map((c) => acquit(c));
      for (const ordre of [[f, ...trois], [...trois].reverse().concat(f)]) assert.equal(pastille(ordre, IDC, points).niveau, 'ok');
    }
    const numero = fac(IDC, { numero: 'FJ-9', numero_normalise: 'FJ-9' });
    const memes = [J(1, { numero: 'FJ-9', numero_normalise: 'FJ-9' }), J(2, { numero: 'FJ-9', numero_normalise: 'FJ-9' })];
    assert.equal(point(tous(numero, { memes }), 'doublon').autreId, point(tous(numero, { memes: [...memes].reverse() }), 'doublon').autreId);
  });
  test('AE-14 chaque contrôle : le constat de la fiche (vraies lignes) est celui de la liste (lignes factices), donc le même vert', () => {
    const cas = { totaux: ECART(), siret: fac(IDC, { four: null, fournisseur: 'Fournisseur B' }), destinataire: fac(IDC, { extr: { destinataire: null } }), numero_date: fac(IDC, { date_facture: null, extr: { date_facture: null } }),
      lignes: fac(IDC, { lignes_somme_ht: 98, lignes_etat: 'somme_ecart' }) };
    for (const [quoi, f] of Object.entries(cas)) {
      const vraies = [{ position: 1, designation: 'Ciment', quantite: 1, prix_unitaire_ht: 98, montant_ht: 98 }];
      const cs = tous(f, { lignes: quoi === 'lignes' ? vraies : UNE_LIGNE, memesNumeroSansSiren: [] });
      assert.deepEqual(allumes(cs).map((c) => c.id), [quoi]);
      const points = cs.filter(acquittable).map((c) => acquit(c));
      assert.equal(pastille([f], IDC, points).niveau, 'ok', quoi);
    }
  });
  test('BL2-C3 « facturé deux fois ? » (179) : la liste dit comme la fiche ; vue absente ou aucun bon = la pastille d’avant ; en panne, plus de vert ; acquitté = vert', () => {
    const f = fac(IDC);
    const bons = [{ facture_id: IDC, bon_numero: '1001', bl_recu_id: 'bl1', autre_facture_id: id(903), autre_facture_numero: 'F-2' }];
    assert.equal(pastille([f], IDC).niveau, 'ok');
    assert.deepEqual(pastille([f], IDC, null, []), pastille([f], IDC));
    assert.notEqual(pastille([f], IDC, null, null).niveau, 'ok');
    assert.equal(pastille([f], IDC, null, bons).niveau, 'danger');
    const c = point(tous(f, { bonsAilleurs: bons }), 'bons_deja_factures');
    assert.equal(pastille([f], IDC, [acquit(c, { raison: 'Avoir reçu' })], bons).niveau, 'ok');
  });
  test('AE-14 mode strict (statut rangé) : le même vert ; la vue illisible arrête le calcul, rien rangé ; la vue absente (sans 142) = le calcul d’avant', async () => {
    const f = ECART();
    const points = toutAcquitter(f).pointsAcquittes;
    const tables = { factures: [f], lignes_facture: [{ facture_id: IDC, position: 1 }], v_factures_points_acquittes: points,
      etablissements_fournisseur: [{ id: 'ag1', fournisseur_id: 'fo1', siret: SIRET_A, nom_agence: 'Agence 1', ville: 'Ville', actif: true, fusionne_dans: null }], fournisseurs: [{ id: 'fo1', siren: SIREN_A, nom: 'Fournisseur A' }] };
    const calcul = (o) => calculerPastillesListe(creerDonnees({ client: clientDe(tables, o), actions: null }), IDENT, { strict: true });
    const vert = await calcul();
    assert.equal(vert.pastilles[IDC].niveau, 'ok');
    const rangee = lignesDeStatut(vert.liste ?? [f], vert.pastilles)[0];
    assert.equal(rangee.etat, 'aucun');
    for (const [o, attendu] of [[{ panne: 'v_factures_points_acquittes' }, ['v_factures_points_acquittes']], [{ sans142: true }, []]]) { // le serveur arrête dès qu'une panne est notée (test « A1-8 strict : dans le service »)
      const { client, pannes } = surveillerLectures(clientDe(tables, o));
      await calculerPastillesListe(creerDonnees({ client, actions: null }), IDENT, { strict: true });
      assert.deepEqual([...pannes], attendu);
    }
    assert.equal((await calcul({ sans142: true })).pastilles[IDC].niveau, 'danger');
    const ecran = await calculerPastillesListe(creerDonnees({ client: clientDe(tables, { panne: 'v_factures_points_acquittes' }), actions: null }), IDENT);
    assert.equal(ecran.pastilles[IDC].niveau, 'danger', 'à l’écran, une panne laisse les points allumés : jamais un faux vert');
  });
  test('AE-17 vue absente ou illisible : la lecture rend « pas lisible » sans erreur ; Supabase : aucune requête', async () => {
    const dn = (o) => creerDonneesExaminer({ client: clientDe({ v_factures_points_acquittes: [{ id: 'p', facture_id: IDC, controle: 'totaux' }] }, o), actions: {} });
    assert.equal((await dn().lirePointsAcquittes(IDC)).lisible, true);
    assert.deepEqual(await dn({ sans142: true }).lirePointsAcquittes(IDC), { liste: [], lisible: false });
    assert.deepEqual(await dn({ panne: 'v_factures_points_acquittes' }).lirePointsAcquittes(IDC), { liste: [], lisible: false });
    const s = { ...clientDe({}), estSupabase: () => true };
    assert.equal(await lirePointsAcquittesEspace(s), undefined); assert.equal(s.appels.length, 0);
  });
  test('AE-5 les gestes partent avec les clés de la porte ; la raison a 100 signes au plus, écran et base', async () => {
    const appels = [];
    const dn = creerDonneesExaminer({ client: clientDe({}), actions: { appelerActionMetier: async (...a) => { appels.push(a); return {}; } } });
    await dn.acquitterPoint({ facture_id: IDC, controle: 'totaux' }); await dn.annulerAcquittement(IDC, 'totaux');
    assert.deepEqual(appels, [['acquitter_point', { facture_id: IDC, controle: 'totaux' }], ['annuler_acquittement', { facture_id: IDC, controle: 'totaux' }]]);
    assert.equal(RAISON_ACQUITTEMENT_MAX, 100);
    assert.match(lire('js/modules/achatsfactures/points-acquittes.js'), /maxlength: RAISON_ACQUITTEMENT_MAX/);
    assert.match(lire('outils/base/tests/142_points_acquittes.sql'), /raison_trop_longue/);
  });

  const LIGNE = { id: id(990), facture_id: IDC, position: 1, designation: 'Ciment', quantite: 1, montant_ht: 100 };
  const COLONNES_VUE = ['id', 'facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'cree_le', 'cree_par', 'par_ou'];
  const essai = (factures, { points = [], panneVue = false, installe = true } = {}) => {
    const b = fausseBase({ donnees: { ...donneesDeBase(), factures, lignes_facture: [LIGNE] }, colonnesEnPlus: installe ? { v_factures_points_acquittes: COLONNES_VUE } : {},
      panne: (sql) => (sql === SQL_INTERRUPTEUR ? { rows: [{ actif: true }] } : sql === SQL_VERROU_FICHE ? { rows: [{ la: 1 }] } : /^(release |rollback to )?savepoint points_acquittes$/.test(sql) ? { rows: [] }
        : sql === SQL_POINTS_ACQUITTES ? (panneVue ? Object.assign(new Error('panne'), { code: '42501' }) : { rows: points }) : /"factures_compter"/.test(sql) ? { rows: [{ valeur: { comptee: true, deja: false, raison: null } }] } : null) });
    return { b, ...service({ base: b, identite: async () => ({ fiche: { raison_sociale: IDENT.nom, siren: IDENT.siren }, ancien: null }) }) };
  };
  test('A2-2 l’assistant (lecture) : « acquitté », qui, quand, raison ; les mêmes points que la fiche ; sans 142 ou en panne, les points restent allumés', async () => {
    const f = ECART();
    const points = toutAcquitter(f).pointsAcquittes.map((p) => ({ ...p, raison: 'Vu avec le fournisseur' }));
    const lu = async (o) => (await essai([f], o).s.lireFacture({ email: EMAIL, factureId: IDC })).controles;
    const vert = await lu({ points });
    const t = point(vert, 'totaux');
    assert.equal(t.etat, 'ok');
    assert.deepEqual(t.acquitte, { le: '2026-12-22T09:00:00Z', par: 'gestion@exemple.test', parOu: 'ecran', raison: 'Vu avec le fournisseur' });
    assert.deepEqual(allumes(vert).map((c) => c.id), ['agence'], 'reste la seule agence à choisir (jamais acquittable)');
    for (const o of [{ installe: false }, { panneVue: true }]) { const x = point(await lu(o), 'totaux'); assert.deepEqual([x.etat, x.acquitte], ['anomalie', undefined], JSON.stringify(o)); }
    assert.ok(!LECTURES_ASSISTANT.includes('v_factures_points_acquittes'));
  });
  test('A2-7 AE-14 doublon de FOU1 (sans SIREN, même numéro et même total) : acquittable ; la même autre facture sur la fiche, dans la liste et au comptage', async () => {
    const f = fac(IDC, { four: null, fournisseur: 'Fournisseur B', numero: 'FA-100', numero_normalise: 'FA-100' });
    const autres = [fac(id(902), { numero: 'FA-100', numero_normalise: 'FA-100' }), fac(id(901), { numero: 'FA-100', numero_normalise: 'FA-100', fournisseur: 'Fournisseur C' })];
    const cs = tous(f, { memesNumeroSansSiren: autres });
    const c = point(cs, 'doublon');
    assert.deepEqual([c.etat, c.memeNumero, acquittable(c), c.autreId], ['alerte', undefined, true, id(901)]);
    assert.deepEqual(allumes(cs).map((x) => x.id).sort(), ['doublon', 'siret'], 'AE-11 : deux points, chacun s’acquitte');
    const points = cs.filter(acquittable).map((x) => acquit(x));
    assert.equal(pastille([f, ...autres], IDC, points).niveau, 'ok');
    assert.equal(pastille([...autres, f], IDC, points).niveau, 'ok');
    const compter = async (acquittes) => {
    const { b, s } = essai([f, ...autres], { points: acquittes });
    const cx = await b.ouvrir();
    const fonction = (nom, noms = [], types = []) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
    const cat = construireCatalogue((await cx.interroger(SQL_CATALOGUE_RELATIONS)).rows, [...FONCTIONS, fonction('factures_compter', ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid']), fonction('sans_validation_actif')]);
    return essayerDeCompter(cx, cat, { factureId: IDC, agenceId: null, qui: EMAIL }, { contexte: s.contexteComptage });
    };
    const r = await compter(points);
    assert.equal(r.comptee, true, JSON.stringify(r));
    assert.equal((await compter([])).comptee, false, 'sans les acquittements : non');
  });
});

describe('Acquitter 2 : les gardes', () => {
  test('A2-1 rappel obligatoire : la bulle ⓘ du titre « Destinataire » explique les deux gestes', () => {
    assert.equal(BULLE_TITRE_DESTINATAIRE, 'Acquitter : c’est bon pour cette facture seulement. Accepter : c’est bon pour cette facture et pour toutes les suivantes.');
  });
  test('A2-5 n8n ne lit aucune des deux vues et n’acquitte pas', () => {
    for (const v of ['v_factures_points_acquittes', 'v_factures_points_acquittes_journal']) assert.ok(LECTURES_INTERDITES_N8N.includes(v), v);
    for (const r of ['factures_acquitter_point', 'factures_annuler_acquittement']) assert.ok(RPC_INTERDITES_N8N.includes(r), r);
    assert.ok(LECTURES_NAVIGATEUR.includes('v_factures_points_acquittes'));
  });
  test('AE-19 version 11 ; un statut rangé avec la version d’avant est périmé ; le motif « doublon » reste proposé pour un doublon acquitté ; le recalcul après un geste est dans 142', () => {
    assert.equal(VERSION_REGLE, 18);
    assert.equal(statutPerime({ etat: 'aucun', version_regle: 6 }), true);
    assert.match(lire('js/modules/achatsfactures/examiner.js'), /etatConstate \?\? /);
    assert.match(lire('outils/base/migrations/142_points_acquittes.sql'), /create trigger[^;]*factures_points_acquittes/i);
    for (const x of ['controles.js', 'pastilles.js', 'logique.js']) assert.doesNotMatch(lire(`js/modules/achatsfactures/${x}`), /from '\.\/points-acquittes\.js'/, x);
  });
});
