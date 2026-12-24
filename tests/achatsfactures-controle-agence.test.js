// B1a (22/12/2026) : le contrôle « Agence du fournisseur », obligatoire. Un test par critère du brief (AG-1 à AG-8 bis), côté calcul (écran et serveur partagent les mêmes fichiers).
// L'écran est joué par tests/e2e/achatsfactures-controle-agence.spec.js. Données inventées, factures de 100 € ; aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  controlerFacture, controleAgence, synthese, pointsAffiches, alertesAffichees, CONTROLES_ACQUITTABLES, VERSION_REGLE, PHRASE_PANNE,
  PHRASE_AGENCE_MANQUANTE, BULLE_AGENCE_OBLIGATOIRE,
} from '../js/modules/achatsfactures/controles.js';
import { agenceRetenue, libelleAgence as libelleDesAgences } from '../js/modules/achatsfactures/agences.js';
import { libelleAgence } from '../js/modules/achatsfactures/logique.js';
import { niveauPastille, calculerPastilles, passeLesControles } from '../js/modules/achatsfactures/pastilles.js';
import { creerDonnees } from '../js/modules/achatsfactures/donnees.js';
import { calculerPastillesListe, ErreurLecturePartielle } from '../js/modules/achatsfactures/statut-controles.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { MESSAGES_PAS_COMPTEE, SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES } from '../functions/src/base/compter-facture.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { service as serviceAssistant, fausseBase, donneesDeBase, EMAIL, F1 } from './_achats-essai.js';
import { IDENT } from './_donnees-achatsfactures.js';

const SIRET = '50000000500008';
const SIREN = SIRET.slice(0, 9);
const DEST = { nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: IDENT.siren, adresse: null };
const FICHE_A = { id: 'fo1', nom: 'Fournisseur A', siren: SIREN };
const agence = (id, o = {}) => ({ id, fournisseur_id: 'fo1', siret: null, nom_agence: id, ville: null, actif: true, fusionne_dans: null, fournisseur: FICHE_A, ...o });
// Deux agences sans SIRET ni ville reconnue : aucune règle ne choisit à la place de la personne.
const AGENCES = [agence('Agence 1'), agence('Agence 2')];
/** Une facture à traiter où tout le reste est vert (SIREN lu sans SIRET : aucune agence n'est proposée). */
const saine = (o = {}, e = {}) => ({
  id: 'f1', statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur A', fournisseur_siren: SIREN, numero: 'F-100', numero_normalise: 'F-100', etablissement_id: null,
  date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null, extraction_erreur: null,
  extraction: { fournisseur: { nom: 'Fournisseur A', siret: null, siren: SIREN, adresse: null }, destinataire: DEST, numero: 'F-100', date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban: null, ...e },
  ...o,
});
const SANS_FOURNISSEUR = () => saine({ fournisseur_siren: null, fournisseur: null }, { fournisseur: null });
const tous = (f, options) => controlerFacture(f, [], [{ position: 1 }], IDENT, options);
const ligne = (c, id = 'agence') => c.find((x) => x.id === id);
const nombre = (f, options) => pointsAffiches(tous(f, options)).length;

describe('B1a : l’agence du fournisseur est obligatoire', () => {
  test('AG-1 facture à traiter sans agence : point orange, phrase et bulle exactes, compté une fois ; la facture n’est plus verte', () => {
    const f = saine();
    const c = tous(f, { agences: AGENCES });
    assert.deepEqual(ligne(c), { id: 'agence', titre: 'Agence du fournisseur', etat: 'alerte', manque: true, sansMotif: true, phrase: 'Agence du fournisseur non choisie : obligatoire',
      bulle: 'Cette facture ne compte pas dans les prix et les budgets tant que l’agence du fournisseur n’est pas choisie. Choisis-la dans la case « Agence » de « La facture ».' });
    assert.equal(ligne(c).phrase, PHRASE_AGENCE_MANQUANTE); assert.equal(ligne(c).bulle, BULLE_AGENCE_OBLIGATOIRE);
    assert.deepEqual(pointsAffiches(c).map((p) => [p.code, p.message]), [['agence', PHRASE_AGENCE_MANQUANTE]]);
    assert.equal(synthese(c), '1 point à vérifier');
    const p = niveauPastille(c, f);
    assert.equal(p.niveau, 'danger'); assert.equal(p.rouge, false); assert.match(p.texte, /Agence du fournisseur non choisie : obligatoire/);
    assert.equal(passeLesControles(c, f), false);
    // Sans l'option (outils qui ne lisent pas les agences) : comme avant, aucun contrôle de l'agence.
    assert.equal(ligne(tous(f)), undefined); assert.equal(niveauPastille(tous(f), f).niveau, 'ok');
  });
  test('AG-2 l’agence choisie par la personne : vert « Agence : <libellé> », un point de moins ; case vidée : le point revient', () => {
    const f = saine();
    const c = tous(f, { agences: AGENCES, agenceChoisie: 'Agence 1' });
    assert.deepEqual(ligne(c), { id: 'agence', titre: 'Agence du fournisseur', etat: 'ok', phrase: 'Agence : Fournisseur A · Agence 1' });
    assert.equal(nombre(f, { agences: AGENCES }) - nombre(f, { agences: AGENCES, agenceChoisie: 'Agence 1' }), 1);
    assert.equal(niveauPastille(c, f).niveau, 'ok');
    // La case vidée (null) l'emporte sur l'agence de la base : ce qui compte est ce que la personne voit.
    assert.equal(ligne(tous(saine({ etablissement_id: 'Agence 1' }), { agences: AGENCES, agenceChoisie: null })).manque, true);
    assert.equal(libelleDesAgences, libelleAgence, 'un seul libellé d’agence');
  });
  test('AG-3 agence en base ou présélectionnée (SIRET, ville, seule agence, dernière utilisée) : pas de point ; une agence en base qui n’existe plus : le point', () => {
    assert.equal(ligne(tous(saine({ etablissement_id: 'Agence 2' }), { agences: AGENCES })).etat, 'ok');
    assert.equal(ligne(tous(saine({ etablissement_id: 'disparue' }), { agences: AGENCES })).manque, true);
    assert.equal(agenceRetenue(saine({ etablissement_id: 'Agence 2' }), null), 'Agence 2');
    assert.equal(agenceRetenue(saine(), null), null);
    assert.equal(agenceRetenue(saine(), AGENCES, []), null);
    const parSiret = saine({}, { fournisseur: { nom: 'Fournisseur A', siret: SIRET, siren: SIREN, adresse: null } });
    assert.equal(agenceRetenue(parSiret, [...AGENCES, agence('Agence 3', { siret: SIRET })], []), 'Agence 3');
    const parVille = saine({}, { fournisseur: { nom: 'Fournisseur A', siret: null, siren: SIREN, adresse: '1 rue Inventée, 00000 Bourgneuf' } });
    assert.equal(agenceRetenue(parVille, [agence('Agence 1', { ville: 'Bourgneuf' }), agence('Agence 2')], []), 'Agence 1');
    assert.equal(agenceRetenue(saine(), [AGENCES[0]], []), 'Agence 1');
    assert.equal(agenceRetenue(saine(), AGENCES, [{ id: 'v', statut: 'acceptee', fournisseur_siren: SIREN, etablissement_id: 'Agence 2', date_decision: '2026-12-01' }]), 'Agence 2');
  });
  test('AG-4 agences illisibles : gris, jamais vert, jamais un point ; fournisseur non lu : même cause que le SIRET, un seul point ; pas lue et non-facture inchangées', () => {
    const panne = tous(saine(), { agences: null });
    assert.deepEqual([ligne(panne).etat, ligne(panne).nonFait, ligne(panne).phrase], ['indisponible', 'panne', PHRASE_PANNE]);
    assert.equal(pointsAffiches(panne).length, 0);
    assert.equal(niveauPastille(panne, saine()).niveau, 'neutre');
    // Même une agence déjà en base n'est pas verte quand les agences sont illisibles.
    assert.equal(ligne(tous(saine({ etablissement_id: 'Agence 1' }), { agences: null })).etat, 'indisponible');
    const sans = tous(SANS_FOURNISSEUR(), { agences: AGENCES });
    assert.deepEqual([ligne(sans).etat, ligne(sans).suit, ligne(sans).phrase], ['indisponible', 'siret', 'Non contrôlé : voir la ligne « SIRET du fournisseur »']);
    assert.deepEqual(pointsAffiches(sans).map((p) => p.code), ['siret'], 'un seul point pour une seule cause');
    // Fournisseur de l'Union européenne sans SIREN : la ligne SIRET n'est pas allumée, le point « Agence » vit seul.
    const ue = saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur A', siret: null, siren: null, adresse: null, tva_ue: 'PL1234567890' } });
    assert.deepEqual(pointsAffiches(tous(ue, { agences: AGENCES })).map((p) => p.code), ['agence']);
    const pasLue = tous(saine({ extraction: null }), { agences: AGENCES });
    assert.deepEqual([ligne(pasLue).etat, ligne(pasLue).nonFait], ['indisponible', 'pas_lue']);
    assert.equal(pointsAffiches(pasLue).length, 0);
    const vide = { id: 'n1', statut: 'a_valider', type_document: 'facture', lignes_etat: 'non_lues', extraction_erreur: null, extraction: { fournisseur: null } };
    const nonFacture = controlerFacture(vide, [], [], IDENT, { agences: AGENCES });
    assert.equal(nonFacture.length, 1); assert.equal(nonFacture[0].nonFacture, true);
  });
  test('AG-5 la liste : le point compte dans la pastille, même règle que la fiche (voisines comprises) ; les agences sont lues UNE fois par chargement', async () => {
    const f = saine();
    const nb = new Map([['f1', 1]]);
    const calc = (liste, agences) => calculerPastilles(liste, nb, true, true, IDENT, null, undefined, null, agences, agenceRetenue).f1;
    const avec = calc([f], AGENCES);
    assert.match(avec.texte, /Agence du fournisseur non choisie : obligatoire/);
    assert.doesNotMatch(calc([f]).texte, /Agence du fournisseur/, 'option absente : comme avant');
    // La dernière agence utilisée d'une voisine qui compte (règle 4) : `versLiee` garde etablissement_id.
    const voisine = { ...saine(), id: 'v1', statut: 'acceptee', numero: 'F-99', numero_normalise: 'F-99', etablissement_id: 'Agence 2', date_decision: '2026-12-01', extraction: null };
    assert.doesNotMatch(calc([f, voisine], AGENCES).texte, /Agence du fournisseur/);
    // chargerFactures rend les agences avec leur entreprise ; null si une lecture échoue ; une seule lecture.
    const lectures = [];
    const client = (panne) => ({ appeler: async () => [], lire: async (table) => {
      lectures.push(table);
      if (table === panne) throw Object.assign(new Error('panne'), { code: 'panne' });
      return { lignes: { factures: [f], etablissements_fournisseur: AGENCES.map(({ fournisseur, ...a }) => a), fournisseurs: [FICHE_A] }[table] ?? [], tronque: false, message: '' };
    } });
    const lue = await creerDonnees({ client: client(), actions: null }).chargerFactures();
    assert.deepEqual(lue.agences.map((a) => [a.id, a.nom_agence, a.fournisseur.nom]), [['Agence 1', 'Agence 1', 'Fournisseur A'], ['Agence 2', 'Agence 2', 'Fournisseur A']]);
    assert.equal(lectures.filter((t) => t === 'etablissements_fournisseur').length, 1);
    for (const panne of ['etablissements_fournisseur', 'fournisseurs']) assert.equal((await creerDonnees({ client: client(panne), actions: null }).chargerFactures()).agences, null, panne);
  });
  test('AG-C5 dépôt lu dans une autre ville que la seule agence : point « Agence » sur la fiche et dans la liste ; même ville : vert', () => {
    const agences = [agence('Agence 1', { ville: 'Bourgneuf' })];
    const cas = (ville) => { const f = saine(); return { ...f, extraction: { ...f.extraction, depot: { adresse: null, code_postal: '99200', ville } } }; };
    const fiche = (f) => tous(f, { agences, agenceChoisie: agenceRetenue(f, agences, []) });
    const liste = (f) => calculerPastilles([f], new Map([['f1', 1]]), true, true, IDENT, null, undefined, null, agences, agenceRetenue).f1.texte;
    assert.equal(ligne(fiche(cas('Bourgneuf'))).etat, 'ok');
    assert.doesNotMatch(liste(cas('Bourgneuf')), /Agence du fournisseur/);
    assert.deepEqual(pointsAffiches(fiche(cas('Val-des-Essais'))).map((p) => p.code), ['agence']);
    assert.match(liste(cas('Val-des-Essais')), /Agence du fournisseur non choisie : obligatoire/);
  });
  test('AG1a AG-10 SIRET lu à la clé fausse, une seule agence : « Agence » verte, « SIRET … invalide » reste rouge, la facture ne passe pas seule ; agences illisibles : gris', () => {
    const faux = SIRET.slice(0, 13) + String((+SIRET[13] + 1) % 10);
    const f = saine({}, { fournisseur: { nom: 'Fournisseur A', siret: faux, siren: null, adresse: null } });
    const agences = [agence('Agence 1', { siret: SIRET })];
    assert.equal(agenceRetenue(f, agences, []), 'Agence 1');
    const c = tous(f, { agences, agenceChoisie: agenceRetenue(f, agences, []) });
    assert.deepEqual([ligne(c).etat, ligne(c).phrase], ['ok', 'Agence : Fournisseur A · Agence 1']);
    assert.deepEqual([ligne(c, 'siret').etat, ligne(c, 'siret').phrase], ['anomalie', `SIRET ${faux} invalide`]);
    assert.deepEqual(pointsAffiches(c).map((p) => p.code), ['siret']);
    assert.equal(passeLesControles(c, f), false);
    assert.equal(ligne(tous(f, { agences: null })).etat, 'indisponible');
  });
  test('AG-6 l’agence ne s’acquitte pas : le seul moyen est de la choisir', () => {
    assert.ok(!CONTROLES_ACQUITTABLES.includes('agence'));
  });
  test('AG-7 facture décidée sans agence : aucune ligne, aucun point ; acceptée avec agence : la ligne verte', () => {
    for (const statut of ['acceptee', 'refusee']) for (const agences of [AGENCES, null, []]) assert.equal(controleAgence(saine({ statut }), agences), null, statut);
    assert.equal(controleAgence(saine({ statut: 'acceptee', etablissement_id: 'Agence 1' }), AGENCES).phrase, 'Agence : Fournisseur A · Agence 1');
    assert.equal(controleAgence(saine({ statut: 'refusee', etablissement_id: 'Agence 1' }), AGENCES), null);
  });
  test('AG-8 serveur : même point que l’écran, version 11 ; agences illisibles en calcul strict = arrêt, rien rangé', async () => {
    assert.equal(VERSION_REGLE, 14); // 14 : saisie sans PDF ; 7 : AG1a, un SIRET lu à la clé fausse ne bloque plus le choix de l'agence ; 8 : points acquittés ; 9 : DBL1, rejetée jamais comparée ; 10 : AG-C, aucune agence proposée si le dépôt lu est dans une autre ville ; 11 : hors du total HT, titre « pas une facture » ; 12 : mots des totaux et des lignes
    const client = (panne) => ({ appeler: async () => [], lire: async (table) => {
      if (table === panne) throw Object.assign(new Error('panne'), { code: 'panne' });
      return { lignes: { factures: [saine()], etablissements_fournisseur: AGENCES.map(({ fournisseur, ...a }) => a), fournisseurs: [FICHE_A], lignes_facture: [{ facture_id: 'f1', position: 1 }] }[table] ?? [], tronque: false, message: '' };
    } });
    const r = await calculerPastillesListe(creerDonnees({ client: client(), actions: null }), IDENT, { strict: true });
    assert.match(r.pastilles.f1.texte, /Agence du fournisseur non choisie : obligatoire/);
    await assert.rejects(calculerPastillesListe(creerDonnees({ client: client('etablissements_fournisseur'), actions: null }), IDENT, { strict: true }), (e) => e instanceof ErreurLecturePartielle);
    const sansStrict = await calculerPastillesListe(creerDonnees({ client: client('etablissements_fournisseur'), actions: null }), IDENT);
    assert.notEqual(sansStrict.pastilles.f1.niveau, 'ok');
  });
});

describe('AG-8 bis : faire compter une facture, et l’assistant', () => {
  const F = '00000000-0000-4000-8000-000000000001';
  const AG = '00000000-0000-4000-8000-0000000000a1';
  const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
    cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const fonction = (nom, noms = [], types = []) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
  const essayer = async (contexte) => {
    let comptages = 0;
    const interroger = async (sql) => {
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: ['facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id'].map((colonne) => ({ relation: 'v_factures_points_acquittes', colonne, type: 'text' })) };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [fonction('factures_compter', ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid']), fonction('sans_validation_actif'), fonction('assignations_ouvertes', ['p_facture_id'], ['uuid'])] };
      if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
      if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
      if (sql === SQL_POINTS_ACQUITTES) return { rows: [] };
      if (/"factures_compter"/.test(sql)) { comptages += 1; return { rows: [{ valeur: { comptee: true, deja: false, raison: null } }] }; }
      return { rows: [] };
    };
    const r = await creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => ({ interroger, liberer() {} }), estCompteAutorise: async () => true, journal: () => {},
      controlesFacture: { contexte: async () => contexte, lireIdentite: async () => ({}) } }).executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action: 'choisir_agence_facture', facture_id: F, agence_id: AG });
    return { r, comptages };
  };
  const contexte = (facture, plus = {}) => ({ facture, agence: agence(AG), test: false, identite: IDENT, ctx: { meme: [], lignes: [{ position: 1 }], ibansReconnus: [], contenu: { voisines: [], lignesVoisines: new Map(), lignes: [] } }, ...plus });
  test('AG-8 bis cinq cas : posée → compte ; proposée puis choisie → compte ; aucune → non ; illisible → non ; fournisseur non lu → non', async () => {
    const posee = await essayer(contexte(saine({ etablissement_id: AG })));
    assert.deepEqual([posee.r.comptee, posee.comptages], [true, 1]);
    const proposee = await essayer(contexte(saine()));
    assert.deepEqual([proposee.r.comptee, proposee.comptages], [true, 1]);
    const aucune = await essayer(contexte(saine(), { agence: null }));
    assert.deepEqual([aucune.r.comptee, aucune.r.raison, aucune.r.message, aucune.comptages], [false, 'agence_introuvable', MESSAGES_PAS_COMPTEE.agence_introuvable, 0]);
    const illisible = await essayer(contexte(saine(), { agence: undefined }));
    assert.deepEqual([illisible.r.comptee, illisible.r.raison, illisible.comptages], [false, 'controle_non_fait', 0]);
    const inconnu = await essayer(contexte(SANS_FOURNISSEUR()));
    assert.deepEqual([inconnu.r.comptee, inconnu.r.raison, inconnu.comptages], [false, 'controles', 0]);
  });
  test('AG-8 bis assistant : la fiche lue dit le même point que l’écran ; avec une agence proposée, aucun', async () => {
    const d = donneesDeBase();
    const lire = async (donnees) => (await serviceAssistant({ base: fausseBase({ donnees }) }).s.lireFacture({ email: EMAIL, factureId: F1 }));
    const point = (r) => r.controles.find((c) => c.id === 'agence');
    assert.equal(point(await lire(d)).etat, 'ok', 'le SIRET lu propose l’agence');
    // Deux agences sans SIRET ni ville : rien n'est proposé, le point est là, une seule fois.
    const sans = donneesDeBase();
    const facture = sans.factures.find((x) => x.id === F1);
    facture.fournisseur_siren = SIREN;
    facture.extraction = { ...facture.extraction, fournisseur: { nom: 'Fournisseur A', siret: null, siren: SIREN, adresse: null } };
    sans.fournisseurs[0].siren = SIREN;
    const modele = sans.etablissements_fournisseur[0];
    sans.etablissements_fournisseur = [1, 2].map((n) => ({ ...modele, id: `00000000-0000-4000-8000-00000000070${n}`, siret: null, ville: null, nom_agence: `Agence ${n}` }));
    const lue = await lire(sans);
    assert.deepEqual([point(lue).etat, point(lue).manque, point(lue).phrase], ['alerte', true, PHRASE_AGENCE_MANQUANTE]);
    assert.ok(!lue.alertes.some((a) => a.code === 'agence'), 'aucun motif demandé pour ce point');
    // Les appels du serveur passent l'agence (garde contre l'oubli).
    const texte = readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8');
    const appels = texte.match(/controlerFacture\([^\n]*\)/g) ?? [];
    assert.equal(appels.length, 1); // valider_facture_achat retiré (23/12/2026) ; l'autre appel (pointsAvantRangement) est sur plusieurs lignes
    for (const a of appels) assert.match(a, /agences: .*agenceChoisie: /);
  });
  test('AG-8 bis le point « Agence » ne demande JAMAIS de motif (un motif ne débloque pas « Accepter », seul le choix de l’agence le fait) mais reste compté', () => {
    const c = tous(saine(), { agences: AGENCES });
    assert.deepEqual(alertesAffichees(c), []);
    assert.deepEqual(pointsAffiches(c).map((p) => p.code), ['agence']);
    // Fournisseur de l'Union européenne sans SIREN (point « Agence » seul) : pareil. Un autre point, lui, demande toujours son motif.
    const ue = tous(saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur A', siret: null, siren: null, adresse: null, tva_ue: 'PL1234567890' } }), { agences: AGENCES });
    assert.deepEqual([alertesAffichees(ue).length, pointsAffiches(ue).length], [0, 1]);
    assert.deepEqual(alertesAffichees(tous(saine({ montant_ttc: null }, { montant_ttc: null }), { agences: AGENCES })).map((a) => a.code), ['totaux']);
    assert.ok(!alertesAffichees(tous(saine(), { agences: AGENCES, agenceChoisie: 'Agence 1' })).some((a) => a.code === 'agence'));
  });
});
