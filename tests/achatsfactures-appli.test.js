// « L'application Factures » (27/11/2026, maquette v3) : logique pure (js/modules/achatsfactures/logique-appli.js), lectures et actions avec un FAUX client (donnees-appli.js),
// et verrous écrits : durées des animations (les mêmes dans le code et la feuille de style), écouteurs du clavier retirés à la sortie du plein écran, règle générale dans les consignes.
// Aucun réseau, aucune donnée réelle. L'écran lui-même est vu dans un navigateur : tests/e2e/achatsfactures-appli.spec.js (un test par critère).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  DUREES, COURBE_ENTREE, VUES_APPLI, JOURS_ALERTE_IBAN, initiales, masquerIban, ibanLisible, sirenFacture, jourParis, changementIbanRecent, changementDansConfirmations, fournisseursDuVolet, fournisseurDeFacture, etatFournisseurFacture, motifChangementIban, texteHistoriqueIban, MESSAGE_IBAN_RETIRE,
  verifierChantierFiche, verifierChantierCreation, corpsCreationChantier, STATUT_NOUVEAU_CHANTIER, champsChantierModifies, semaineIso, chiffresTableau, libelleMois, delaiLisible, bilanDuJour, texteBilan, correspond,
  preparerModeEmploi, plusSelonModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi, OBJET_DU_VOLET, titreAlerteIban, TITRE_ALERTE_IBAN,
} from '../js/modules/achatsfactures/logique-appli.js';
import { creerDonneesAppli } from '../js/modules/achatsfactures/donnees-appli.js';
import { possibilites, corpsExact, corpsFaux, messageApres, reponseMax, creerGestesIban, avecBouton, RAISON_DEJA_VERIFIE, RAISON_FACTURES_NON_LUES, PHRASE_IBAN, LIBELLE_FENETRE, LIBELLE_CHANGE, RAISON_SANS_FACTURE, RAISON_DEJA_FAUX, RAISON_INVALIDE, RAISON_AILLEURS, RAISON_SUPABASE, AVERTISSEMENT_CLE, AVERTISSEMENT_AILLEURS, MESSAGE_AVERTISSEMENT_NON_ACCEPTE } from '../js/modules/achatscommun/gestes-iban.js';
// Le TEST (pas l'écran) lit le module Chantiers : il vérifie que la copie de logique-appli.js reste identique à l'original.
import { verifierChantier as verifierChantierOrigine, corpsCreationChantier as corpsCreationOrigine } from '../js/modules/achatschantiers/logique.js';
import { PHRASE_CODE_CHANTIER } from '../js/modules/achatscommun/cles-metier.js';
import { AVERTISSEMENT_FACTURE_REFUSEE, AVERTISSEMENT_FAUX_AILLEURS, confirmationAilleurs, nomVerifieAilleurs } from '../js/modules/achatscommun/gestes-iban.js';
import { ibansDuFournisseur } from '../js/modules/achatscommun/fiche-fournisseur-logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const MAINTENANT = new Date('2026-11-27T10:00:00Z');
const IBAN_A = 'FR7630006000011234567890189';
const IBAN_B = 'FR1420041010050500013M02606';

describe('7 IBAN changé récemment (confirmations d\'IBAN existantes, aucune table nouvelle)', () => {
  const conf = (o) => ({ id: 'c1', fournisseur_id: 'fo1', siren: '500000005', iban: IBAN_A, confirme_le: '2026-06-01T08:00:00Z', revoque_le: null, motif_revocation: null, ...o });
  test('7 une confirmation active et ancienne : aucune alerte ; liste illisible (null) ou SIREN absent : jamais d\'alerte inventée', () => {
    assert.equal(changementIbanRecent([conf()], '500000005', MAINTENANT), null);
    assert.equal(changementIbanRecent(null, '500000005', MAINTENANT), null);
    assert.equal(changementIbanRecent([conf()], null, MAINTENANT), null);
  });
  test('7 une confirmation révoquée il y a moins de 60 jours : alerte avec la date et le motif ; plus ancienne : plus d\'alerte ; un autre SIREN ne compte pas', () => {
    const rev = conf({ revoque_le: '2026-11-20T09:00:00Z', motif_revocation: 'IBAN remplacé' });
    assert.deepEqual(changementIbanRecent([rev], '500000005', MAINTENANT), { date: '2026-11-20T09:00:00Z', motif: 'IBAN remplacé' });
    assert.equal(changementIbanRecent([conf({ revoque_le: '2026-08-01T09:00:00Z' })], '500000005', MAINTENANT), null);
    assert.equal(changementIbanRecent([rev], '500000021', MAINTENANT), null);
    assert.equal(JOURS_ALERTE_IBAN, 60);
  });
  test('7 un IBAN différent confirmé récemment après un premier IBAN : alerte ; le tout premier IBAN confirmé n\'est pas un changement', () => {
    const second = conf({ id: 'c2', iban: IBAN_B, confirme_le: '2026-11-25T09:00:00Z' });
    assert.deepEqual(changementIbanRecent([conf(), second], '500000005', MAINTENANT), { date: '2026-11-25T09:00:00Z', motif: '' });
    assert.equal(changementIbanRecent([conf({ confirme_le: '2026-11-25T09:00:00Z' })], '500000005', MAINTENANT), null);
  });
  test('C8 une révocation ne compte pas si le MÊME IBAN a une confirmation active plus récente (il a été reconfirmé) ; un autre IBAN reconfirmé ne l\'efface pas', () => {
    const rev = conf({ revoque_le: '2026-11-20T09:00:00Z', motif_revocation: 'Erreur de saisie' });
    const reconfirme = conf({ id: 'c2', confirme_le: '2026-11-21T09:00:00Z' });
    assert.equal(changementIbanRecent([rev, reconfirme], '500000005', MAINTENANT), null);
    assert.equal(changementDansConfirmations([rev, reconfirme], MAINTENANT), null);
    // Une confirmation active du même IBAN mais PLUS ANCIENNE que la confirmation révoquée ne l'efface pas ; ni celle d'un autre IBAN (qui est, elle, un changement).
    assert.deepEqual(changementDansConfirmations([conf({ confirme_le: '2026-07-01T08:00:00Z', revoque_le: '2026-11-20T09:00:00Z', motif_revocation: 'm' }), conf({ id: 'c0', confirme_le: '2026-01-01T08:00:00Z' })], MAINTENANT), { date: '2026-11-20T09:00:00Z', motif: 'm' });
    assert.deepEqual(changementDansConfirmations([rev, conf({ id: 'c3', iban: IBAN_B, confirme_le: '2026-11-22T09:00:00Z' })], MAINTENANT), { date: '2026-11-22T09:00:00Z', motif: '' });
  });
  test('C8 les confirmations d\'un fournisseur ne sont pas retriées par SIREN : un fournisseur sans SIREN (ou une confirmation rattachée par sa fiche seulement) garde son alerte', () => {
    const rev = conf({ siren: null, fournisseur_id: 'fo7', revoque_le: '2026-11-20T09:00:00Z', motif_revocation: 'm' });
    const [sansSiren] = fournisseursDuVolet({ fournisseurs: [{ id: 'fo7', siren: null, nom: 'Sans Siren' }], agences: [], ibans: [rev], factures: [] }, MAINTENANT);
    assert.deepEqual(sansSiren.changement, { date: '2026-11-20T09:00:00Z', motif: 'm' });
    const [autreSiren] = fournisseursDuVolet({ fournisseurs: [{ id: 'fo7', siren: '500000021', nom: 'Siren corrigé' }], agences: [], ibans: [conf({ fournisseur_id: 'fo7', revoque_le: '2026-11-20T09:00:00Z' })], factures: [] }, MAINTENANT);
    assert.equal(autreSiren.changement?.date, '2026-11-20T09:00:00Z');
    assert.equal(changementDansConfirmations(null, MAINTENANT), null);
  });
  test('C3 changement d\'IBAN signalé : le motif ne contient jamais l\'IBAN entier, seulement sa forme masquée ; sans IBAN annoncé, rien de plus', () => {
    const motif = motifChangementIban('FR48 1027 8000 0100 0200 0000 001');
    assert.equal(motif, 'signalé depuis la fiche du fournisseur. Nouvel IBAN annoncé : FR48 •••• 0001.'); // précédé de « Le fournisseur a changé d’IBAN : » (gestes-iban.js)
    assert.doesNotMatch(motif.replace(/\s/g, ''), /FR4810278000010002000000001/);
    assert.doesNotMatch(motif, /1027|8000|0200/);
    assert.equal(motifChangementIban(''), 'signalé depuis la fiche du fournisseur.');
    assert.equal(motifChangementIban(null), 'signalé depuis la fiche du fournisseur.');
    assert.equal(MESSAGE_IBAN_RETIRE, 'Ancien IBAN noté : le nouveau sera à vérifier à sa prochaine facture');
  });
});

describe('5, 6 et 8 fournisseurs du volet et fournisseur d\'une facture', () => {
  const lu = {
    fournisseurs: [{ id: 'fo2', siren: '500000021', nom: 'Zinc et Fer', statut: 'actif' }, { id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux', statut: 'actif' }],
    agences: [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }, { id: 'ag9', fournisseur_id: 'fo1', siret: null, nom_agence: 'Ancienne', ville: 'Valmoran', actif: false, fusionne_dans: 'ag1' }],
    ibans: [{ id: 'c1', fournisseur_id: 'fo1', siren: '500000005', iban: IBAN_A, confirme_le: '2026-06-01T08:00:00Z', revoque_le: null }],
    factures: [
      { id: 'a', fournisseur_siren: '500000005', date_facture: '2026-11-20', statut: 'a_valider', email_expediteur: null, iban_normalise: null },
      { id: 'b', fournisseur_siren: '500000005', date_facture: '2026-10-02', statut: 'acceptee', email_expediteur: 'compta@point-q.example', iban_normalise: IBAN_A },
    ],
  };
  test('A46-1 l’adresse d’une agence est celle lue sur sa facture la plus récente (analyse lue) ; sinon null', () => {
    const avec = { ...lu, factures: [...lu.factures,
      { id: 'c', fournisseur_siren: '500000005', etablissement_id: 'ag1', date_facture: '2026-11-21', statut: 'a_valider', extraction: { fournisseur: { adresse: ' 3 rue des essais\n75000 Valmoran ' } } },
      { id: 'd', fournisseur_siren: '500000005', etablissement_id: 'ag1', date_facture: '2026-09-01', statut: 'a_valider', extraction: { fournisseur: { adresse: 'Ancienne adresse' } } }] };
    const [pq] = fournisseursDuVolet(avec, MAINTENANT);
    assert.equal(pq.agences[0].adresseLue, '3 rue des essais, 75000 Valmoran');
    const [sans] = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(sans.agences[0].adresseLue, null);
    assert.equal(fournisseursDuVolet({ ...lu, factures: null }, MAINTENANT)[0].agences[0].adresseLue, null);
  });
  test('6 une fiche par fournisseur, triée par nom : agences (sans les fusionnées), IBAN confirmé, nombre de factures, dernière facture ; l’e-mail n’est JAMAIS repris d’une facture (PR A d’Achats, A.5)', () => {
    const [pq, zf] = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(pq.nom, 'Point Q Matériaux');
    assert.deepEqual(pq.agences.map((a) => a.id), ['ag1']);
    assert.equal(pq.iban, IBAN_A);
    assert.equal(pq.confirmation.id, 'c1');
    assert.equal(pq.nbFactures, 2);
    assert.equal(pq.derniere, '2026-11-20');
    assert.equal(pq.email, null, 'la facture « b » porte une adresse d’envoi : elle n’est plus prise comme e-mail du fournisseur');
    assert.equal(pq.changement, null);
    assert.equal(zf.nbFactures, 0);
    assert.equal(zf.iban, null);
    assert.equal(zf.confirmation, null);
  });
  test('6 lectures facultatives en échec : « non lu » au lieu d\'un chiffre inventé', () => {
    const [pq] = fournisseursDuVolet({ ...lu, ibans: null, factures: null }, MAINTENANT).filter((x) => x.id === 'fo1');
    assert.equal(pq.ibansLus, false);
    assert.equal(pq.nbFactures, null);
    assert.equal(pq.derniere, null);
    assert.equal(pq.changement, null);
  });
  test('6 sans confirmation, l\'IBAN montré est celui de la dernière facture acceptée (dit « jamais confirmé » par l\'écran)', () => {
    const [pq] = fournisseursDuVolet({ ...lu, ibans: [] }, MAINTENANT).filter((x) => x.id === 'fo1');
    assert.equal(pq.confirmation, null);
    assert.equal(pq.iban, IBAN_A);
  });
  test('C6 SIREN non lu : repli sur l\'agence reliée (agence → fournisseur), puis sur le nom exact ; sinon « non reconnu », jamais « nouveau » ; un SIREN lu mais inconnu ne se rattrape pas par le nom', () => {
    const liste = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, etablissement_id: 'ag1', fournisseur: 'Nom mal lu' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, fournisseur: ' point q MATERIAUX ' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: { fournisseur: { nom: 'Zinc et Fer', siret: null, siren: null } } }, liste).id, 'fo2');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Point Q' }, liste), null); // nom EXACT seulement
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999', fournisseur: 'Point Q Matériaux' }, liste), null); // même nom, autre SIREN : pas la même entreprise
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999', etablissement_id: 'ag1' }, liste).id, 'fo1'); // l'agence reliée fait foi
    const homonymes = [...liste, { ...liste[0], id: 'fo3', siren: '500000039' }];
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, fournisseur: liste[0].nom }, homonymes), null); // deux fournisseurs du même nom : on ne devine pas
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: '500000005' }, liste).etat, 'connu');
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: '999999999' }, liste), { etat: 'nouveau', fournisseur: null });
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Inconnu au bataillon' }, liste), { etat: 'non-reconnu', fournisseur: null });
    assert.equal(etatFournisseurFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Zinc et Fer' }, liste).fournisseur.id, 'fo2');
  });
  test('5 et 8 le fournisseur d\'une facture se trouve par son SIREN (colonne, sinon lecture automatique) ; SIREN inconnu, ou ni SIREN ni nom : null', () => {
    const liste = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '500000005' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: { fournisseur: { siret: '50000002100005' } } }, liste).id, 'fo2');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999' }, liste), null);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null }, liste), null);
    assert.equal(sirenFacture({ fournisseur_siren: '123456789' }), '123456789');
  });
  test('6 petits outils : initiales, IBAN masqué (jamais entier dans une liste), IBAN lisible, recherche sans accents', () => {
    assert.equal(initiales('Point Q Matériaux'), 'PM');
    assert.equal(initiales('Électricité du Sud'), 'ÉS');
    assert.equal(initiales(''), '?');
    assert.equal(masquerIban(IBAN_A), 'FR76 •••• 0189');
    assert.equal(masquerIban(null), '—');
    assert.equal(ibanLisible('fr76 3000 6000011234567890189'), 'FR76 3000 6000 0112 3456 7890 189');
    assert.equal(correspond('Électro Services', 'electro'), true);
    assert.equal(correspond('Électro Services', 'bois'), false);
  });
});

describe('6 fiche chantier : seulement ce qui a changé part au serveur', () => {
  const origine = { id: 'c1', nom: 'Villa Orvaline', code: 'CH-1', client: 'Client fictif', adresse: null };
  test('6 contrôle de forme (nom obligatoire, longueurs) et champs modifiés (un texte vidé = null) ; A40 : le code n\'est ni contrôlé ni envoyé', () => {
    assert.equal(verifierChantierFiche({ nom: ' ', code: 'CH-1', client: '', adresse: '' }), 'Le nom du chantier est obligatoire.');
    assert.equal(verifierChantierFiche({ nom: 'A', code: '', client: '', adresse: '' }), null);
    assert.match(verifierChantierFiche({ nom: 'x'.repeat(201), code: 'C', client: '', adresse: '' }), /trop long/);
    assert.equal(verifierChantierFiche({ nom: 'Villa', code: 'CH-1', client: '', adresse: '' }), null);
    assert.deepEqual(champsChantierModifies(origine, { nom: 'Villa Orvaline', code: 'CH-1', client: 'Client fictif', adresse: '' }), {});
    assert.deepEqual(champsChantierModifies(origine, { nom: ' Villa Neuve ', code: 'CH-1', client: '', adresse: '2 rue des essais' }), { nom: 'Villa Neuve', client: null, adresse: '2 rue des essais' });
    assert.deepEqual(champsChantierModifies(origine, { nom: 'Villa Orvaline', code: 'CH-2', client: 'Client fictif', adresse: '' }), {}, 'A40 : un code changé ne part jamais');
  });
});

describe('2 et 10 tableau de bord des factures et bilan de fin de pile', () => {
  const f = (o) => ({ fournisseur: 'Point Q Matériaux', statut: 'acceptee', montant_ttc: 120, type_document: 'facture', archivee_le: null, created_at: '2026-11-20T08:00:00Z', date_decision: '2026-11-22T08:00:00Z', ...o });
  const factures = [
    f({ id: 1 }), f({ id: 2, fournisseur: 'Zinc et Fer', montant_ttc: 1000, date_decision: '2026-11-27T09:00:00Z', created_at: '2026-11-26T09:00:00Z' }),
    f({ id: 3, statut: 'refusee', date_decision: '2026-11-27T09:30:00Z' }), f({ id: 4, statut: 'a_valider', date_decision: null }), f({ id: 5, statut: 'a_valider', date_decision: null, archivee_le: '2026-11-01T00:00:00Z' }),
    f({ id: 6, date_decision: '2026-10-30T08:00:00Z', montant_ttc: 999 }), f({ id: 7, type_document: 'avoir', montant_ttc: 20, date_decision: '2026-11-23T08:00:00Z' }),
  ];
  test('2 chiffres du mois : à valider (hors archives), validées, refusées, montant (avoir en négatif), délai moyen, top 3, quatre semaines', () => {
    const c = chiffresTableau(factures, MAINTENANT);
    assert.equal(c.mois, '2026-11');
    assert.equal(libelleMois(c.mois), 'Novembre 2026');
    assert.equal(c.aValider, 1);
    assert.equal(c.accepteesMois, 3);
    assert.equal(c.refuseesMois, 1);
    assert.equal(c.centimesMois, 12000 + 100000 - 2000);
    assert.deepEqual(c.top3, [{ nom: 'Zinc et Fer', centimes: 100000 }, { nom: 'Point Q Matériaux', centimes: 10000 }]);
    assert.deepEqual(c.semaines.map((s) => s.libelle), ['S45', 'S46', 'S47', 'S48']);
    assert.deepEqual(c.semaines.map((s) => s.centimes), [0, 0, 12000, 100000 - 2000]); // le 22/11 est un dimanche (S47), l'avoir du 23/11 un lundi (S48)
    assert.ok(Math.abs(c.delaiMoyenJours - (2 + 1 + 3) / 3) < 1e-9);
  });
  test('2 cas vide : tout à zéro, délai « — » (jamais un nombre inventé)', () => {
    const c = chiffresTableau([], MAINTENANT);
    assert.deepEqual([c.aValider, c.accepteesMois, c.refuseesMois, c.centimesMois, c.delaiMoyenJours, c.top3.length], [0, 0, 0, 0, null, 0]);
    assert.equal(delaiLisible(null), '—');
    assert.equal(delaiLisible(1.8), '1,8 jour');
    assert.equal(delaiLisible(2), '2 jours');
  });
  test('2 semaine ISO et jour de Paris', () => {
    assert.deepEqual(semaineIso('2026-11-27'), { annee: 2026, semaine: 48 });
    assert.deepEqual(semaineIso('2027-01-01'), { annee: 2026, semaine: 53 });
    assert.equal(jourParis('2026-11-27T23:30:00Z'), '2026-11-28');
    assert.equal(jourParis('2026-11-27'), '2026-11-27');
    assert.equal(jourParis(null), null);
  });
  test('10 bilan du jour : décisions du jour seulement, phrase au singulier et au pluriel, rien de traité', () => {
    const b = bilanDuJour(factures, MAINTENANT);
    assert.deepEqual(b, { acceptees: 1, refusees: 1, centimes: 100000 });
    assert.match(texteBilan(b), /^2 factures traitées aujourd’hui · 1 validée \(1[\s ]000,00[\s ]€\) · 1 refusée$/u);
    assert.equal(texteBilan({ acceptees: 0, refusees: 0, centimes: 0 }), 'Aucune facture traitée aujourd’hui.');
    assert.match(texteBilan({ acceptees: 2, refusees: 0, centimes: 24000 }, 'pendant cette séance'), /^2 factures traitées pendant cette séance · 2 validées/);
  });
});

describe('lectures et actions du volet (faux client : aucune table nouvelle, seulement des actions qui existent)', () => {
  function faux({ panne = [] } = {}) {
    const lectures = []; const appels = [];
    const tables = {
      fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux', statut: 'actif' }],
      etablissements_fournisseur: [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }],
      ibans_confirmes: [], ibans_faux: [], factures: [], chantiers: [{ id: 'c2', nom: 'Zed', archive: false }, { id: 'c1', nom: 'Alpha', archive: true }],
      articles_fournisseur: [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'R-1', designation: 'Ciment', unite: 'sac' }],
    };
    const client = { lire: async (table, options) => { lectures.push({ table, options }); if (panne.includes(table)) throw new Error('panne'); return { lignes: tables[table] ?? [], tronque: false, message: '' }; } };
    const actions = { appelerActionMetier: async (action, champs) => { appels.push({ action, champs }); return { ok: true, agence_id: 'ag2' }; } };
    return { d: creerDonneesAppli({ client, actions }), lectures, appels };
  }
  test('3 fournisseurs : tables déjà lues par les écrans Achats, colonnes nommées et tri ; agences, IBAN et factures facultatifs (échec = vide ou null)', async () => {
    const { d, lectures } = faux();
    const lu = await d.lireFournisseurs();
    assert.equal(lu.fournisseurs.length, 1);
    assert.equal(lu.agences.length, 1);
    assert.deepEqual(lu.ibans, []);
    for (const l of lectures) { assert.ok(Array.isArray(l.options.colonnes) && l.options.colonnes.length > 0 && !l.options.colonnes.includes('*'), l.table); assert.ok(l.options.tri?.length, l.table); }
    assert.deepEqual([...new Set(lectures.map((l) => l.table))].sort(), ['articles_fournisseur', 'chantiers', 'etablissements_fournisseur', 'factures', 'fournisseurs', 'ibans_confirmes', 'ibans_faux', 'ibans_saisis', 'v_corrections_facture', 'v_factures_test']); // + M16 : les SIREN saisis à la main (lecture tolérante) ; + 062 : le dictionnaire des noms courts (fournisseurs et articles_fournisseur, lecture tolérante) ; + A48 (028), + A64 (036 : factures de test)
    assert.deepEqual(lu.faux, []);
    const panne = await faux({ panne: ['ibans_confirmes', 'factures', 'ibans_faux'] }).d.lireFournisseurs();
    assert.equal(panne.ibans, null);
    assert.equal(panne.factures, null);
    assert.equal(panne.faux, null); // IBAN faux illisibles : la fiche dit « Non lu » (jamais un IBAN vert sur une lecture incomplète)
    await assert.rejects(() => faux({ panne: ['fournisseurs'] }).d.lireFournisseurs());
  });
  test('3 chantiers non archivés seulement ; articles avec le nom de leur fournisseur', async () => {
    const { d } = faux();
    assert.deepEqual((await d.lireChantiers()).map((c) => c.id), ['c2']);
    assert.deepEqual(await d.lireArticles(), [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'R-1', designation: 'Ciment', unite: 'sac', fournisseur: 'Point Q Matériaux' }]);
  });
  test('6, 7, 8 et PC2 écritures : `creer_agence`, `creer_chantier` (statut « en préparation », code vide non envoyé), « Le fournisseur a changé d’IBAN » (gestes communs, motif obligatoire), `modifier_chantier` (rien d\'envoyé si rien n\'a changé) ; jamais d\'identité dans le corps', async () => {
    const { d, appels } = faux();
    await d.creerFournisseur({ nom_fournisseur: ' Zinc et Fer ', siret: '500 000 021 00005', siren: '', nom_agence: 'Agence Sud', ville: 'Valmoran' });
    await d.creerChantier({ nom: ' Villa Fictive ', code: '', client: ' Client Fictif ', adresse: '' });
    await d.gestesIban().change('c1', ' IBAN remplacé depuis la fiche ');
    await assert.rejects(() => d.gestesIban().change('c1', 'x'), /au moins 3 caractères/);
    await assert.rejects(() => d.gestesIban().change('', 'motif correct'), /introuvable/);
    const origine = { id: 'c1', nom: 'Villa', code: 'CH-1', client: null, adresse: null };
    assert.equal(await d.enregistrerChantier(origine, { nom: 'Villa', code: 'CH-1', client: '', adresse: '' }), false);
    assert.equal(await d.enregistrerChantier(origine, { nom: 'Villa 2', code: 'CH-1', client: '', adresse: '' }), true);
    assert.deepEqual(appels, [
      { action: 'creer_agence', champs: { nom_fournisseur: 'Zinc et Fer', siret: '50000002100005', nom_agence: 'Agence Sud', ville: 'Valmoran' } },
      { action: 'creer_chantier', champs: { nom: 'Villa Fictive', statut: 'en_preparation', client: 'Client Fictif' } },
      { action: 'revoquer_iban', champs: { id: 'c1', motif: 'Le fournisseur a changé d’IBAN : IBAN remplacé depuis la fiche' } }, // la couche des actions l'envoie à la porte `iban_change` (Cloud SQL)
      { action: 'modifier_chantier', champs: { id: 'c1', champs: { nom: 'Villa 2' } } },
    ]);
    assert.doesNotMatch(JSON.stringify(appels), /email|uid|utilisateur/);
  });
});

describe('verrous écrits', () => {
  const css = lire('css/achatsfactures-appli.css');
  const appli = lire('js/modules/achatsfactures/appli.js');
  test('11 durées des animations : les mêmes dans le code (DUREES) et dans la feuille de style, celles de la maquette', () => {
    assert.deepEqual({ ...DUREES }, { tampon: 350, sortie: 700, passer: 550, entree: 450, annuler: 3200, pulse: 500, fin: 500 });
    assert.equal(COURBE_ENTREE, 'cubic-bezier(.2,.8,.2,1)');
    assert.match(css, /\.af-sort-valide \.af-tampon-v, \.af-sort-refuse \.af-tampon-r \{ animation: af-tampon \.35s ease forwards; \}/);
    assert.match(css, /@keyframes af-tampon \{ to \{ opacity: 1; transform: rotate\(-12deg\) scale\(1\); \} \}/);
    assert.match(css, /\.af-tampon \{[^}]*transform: rotate\(-12deg\) scale\(1\.6\)/);
    assert.match(css, /animation: af-sort-gauche \.7s ease forwards/);
    assert.match(css, /\.af-sort-passe \.af-carte \{ animation: af-sort-bas \.55s ease forwards; \}/);
    assert.match(css, /\.af-carte\.af-entre \{ animation: af-entre \.45s cubic-bezier\(\.2,\.8,\.2,1\); \}/);
    assert.match(css, /\.af-pastille\.af-pulse \{ animation: af-pulse \.5s ease; \}/);
    assert.match(css, /@keyframes af-pulse \{ 40% \{ transform: scale\(1\.18\); \} \}/);
    assert.match(css, /\.af-fin \{[^}]*animation: af-entre \.5s ease/);
  });
  test('11 animations réduites : la feuille les coupe et le code n\'attend pas', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation: none !important/);
    assert.match(lire('js/modules/achatsfactures/pile.js'), /if \(reduireAnimations\(\) \|\| !courant\) \{ puis\(\); return; \}/);
  });
  test('11 feuille de l\'appli : aucune couleur écrite en dur (seulement les variables des thèmes), aucune taille ni poids de texte en dur', () => {
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(css, /rgba?\(/);
    assert.doesNotMatch(css, /font-size: *\d+px|font-weight: *[5-9]00\b|font: *[^;}]*?\b\d+px\b/);
  });
  test('9 plein écran : chaque écouteur posé à l\'entrée du mode est retiré à la sortie, et l\'arrêt de l\'écran sort du mode', () => {
    for (const evenement of ['keydown', 'fullscreenchange']) {
      const poses = [...appli.matchAll(new RegExp(`document\\.addEventListener\\('${evenement}', (\\w+)(, true)?\\)`, 'g'))].map((m) => `${m[1]}${m[2] ?? ''}`);
      const retires = [...appli.matchAll(new RegExp(`document\\.removeEventListener\\('${evenement}', (\\w+)(, true)?\\)`, 'g'))].map((m) => `${m[1]}${m[2] ?? ''}`);
      assert.equal(poses.length, 1, evenement);
      assert.deepEqual(retires, poses, evenement);
    }
    assert.match(appli, /arrets\.push\(\(\) => \{ sortirFocus\(\{ sansFocus: true \}\); pile\.arreter\(\); volet\.arreter\(\); \}\);/);
    assert.doesNotMatch(appli, /window\.addEventListener/);
  });
  test('C1 double clic sur « Annuler » : le message fermé ne rejoue pas son action, et la pile garde les annulations en cours ; le bilan de la séance ne descend jamais sous zéro', () => {
    const pile = lire('js/modules/achatsfactures/pile.js');
    assert.match(lire('js/os/ui.js'), /let joue = false;[^\n]*\n  let ferme = false;/);
    assert.match(lire('js/os/ui.js'), /onclick: \(\) => \{ if \(joue\) return; joue = true; fermer\(\); action\.surClic\(\); \}/);
    assert.match(pile, /if \(annulations\.includes\(id\) \|\| !traitees\.has\(id\)\) return;\n    annulations\.push\(id\);/);
    assert.match(pile, /seance\.acceptees = Math\.max\(0, seance\.acceptees - 1\)/);
    assert.match(pile, /seance\.refusees = Math\.max\(0, seance\.refusees - 1\)/);
  });
  test('C5 volet : l\'écouteur de la touche Échap et le blocage du défilement posés à l\'ouverture sont retirés à la fermeture et à l\'arrêt de l\'écran', () => {
    const volet = lire('js/modules/achatsfactures/volet.js');
    assert.equal([...volet.matchAll(/document\.addEventListener\('keydown', surTouche, true\)/g)].length, 1);
    assert.match(volet, /const liberer = \(\) => \{ document\.removeEventListener\('keydown', surTouche, true\); document\.documentElement\.classList\.remove\(CLASSE_PAGE_FIGEE\); \};/);
    assert.match(volet, /remplir\(corps\);\n    liberer\(\);/);
    assert.match(volet, /arreter: \(\) => \{ vivant = false; ficheFournisseur\.liberer\(\); liberer\(\); \}/);
    assert.match(css, /html\.af-volet-ouvert \{ overflow: hidden; \}/);
    assert.match(css, /\.af-haut \{[^}]*padding-top: var\(--af-encoche\)/);
    assert.match(css, /--af-encoche: env\(safe-area-inset-top, 0px\)/);
  });
  test('1 routes de l\'appli et coque : pile, tableau, réglages ; la coque cache son menu sur ces trois écrans seulement', () => {
    assert.deepEqual([...VUES_APPLI], ['pile', 'tableau', 'reglages']);
    const coque = lire('js/os/shell.js');
    assert.match(coque, /export const PAGES_APPLICATION = \['achatsfactures\/pile', 'achatsfactures\/tableau', 'achatsfactures\/reglages'\];/);
    assert.match(coque, /coquille\.classList\.toggle\('mode-appli', modeAppli\);/);
    assert.match(lire('css/os.css'), /\.coquille\.mode-appli \.menu, \.coquille\.mode-appli \.barre-haut, \.coquille\.mode-appli \.voile-menu \{ display: none; \}/);
  });
  test('12 la règle générale des applications de module est écrite dans docs/consignes-ui.md', () => {
    const doc = lire('docs/consignes-ui.md');
    const debut = doc.indexOf('## Applications de module : le même haut de page partout (27/11/2026)');
    assert.ok(debut > 0, 'titre de la règle absent');
    const regle = doc.slice(debut, doc.indexOf('\n## ', debut + 5));
    assert.ok(/en haut à gauche[^\n]*🏠 › nom de l’appli/i.test(regle), 'maison › nom de l’appli, en haut à gauche');
    assert.ok(/en haut à droite[^\n]*icône statistiques[^\n]*roue dentée/i.test(regle), 'statistiques puis roue dentée, en haut à droite');
    assert.ok(regle.includes('ne montrent QUE cette appli'), 'menu et réglages : seulement cette appli');
  });
});

// PR 2b (27/11/2026) : le « + » et les champs cadenassés (avec leur phrase) sont lus dans le MODE D'EMPLOI de la base (migration 013) ; la base fait foi.
// Sans mode d'emploi (ancienne base, migrations pas appliquées, porte pas republiée : 403), l'écran reste exactement comme avant.
describe('Mode d’emploi de la base (PR 2b)', () => {
  const PHRASE = 'Phrase fictive du cadenas, écrite par la base.';
  const OBJETS = [{ objet: 'chantiers', creer: true, phrase_sans_creer: null }, { objet: 'fournisseurs', creer: false, phrase_sans_creer: 'Phrase fictive : on ne crée pas ici.' }];
  const CHAMPS = [
    { objet: 'chantiers', champ: 'nom', modifiable: 'non', phrase_cadenas: PHRASE, archive_le: null },
    { objet: 'chantiers', champ: 'code', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
    { objet: 'chantiers', champ: 'client', modifiable: 'non', phrase_cadenas: PHRASE, archive_le: '2026-11-27T00:00:00Z' }, // archivée : ignorée
    { objet: 'chantiers', champ: 'statut', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
  ];
  const LIGNES = [
    { cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: 'A', modifiable: true }, { cle: 'code', champBase: 'code', libelle: 'Code', valeur: 'B', modifiable: true },
    { cle: 'client', champBase: 'client', libelle: 'Client', valeur: 'C', modifiable: true }, { cle: 'statut', champBase: 'statut', libelle: 'Statut', valeur: 'D' },
    { cle: 'resume', libelle: 'Résumé', valeur: 'E' },
  ];

  test('MD2 la base fait foi : un champ « non » est fermé avec sa phrase ; « oui » ne rouvre jamais un champ que l’écran ne sait pas écrire ; le « + » suit la base', () => {
    const mode = preparerModeEmploi(OBJETS, CHAMPS);
    const l = lignesSelonModeEmploi(mode, 'chantiers', LIGNES);
    assert.deepEqual(l.map((x) => [x.cle, !!x.modifiable, x.cadenas ?? null]), [['nom', false, PHRASE], ['code', false, PHRASE_CODE_CHANTIER], ['client', true, null], ['statut', false, null], ['resume', false, null]]);
    assert.deepEqual(plusSelonModeEmploi(mode, 'fournisseurs', true), { montrer: false, phrase: 'Phrase fictive : on ne crée pas ici.' });
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', true), { montrer: true, phrase: null }, 'la base autorise, et l’écran a « + Chantier » (28/11/2026) : il apparaît');
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', false), { montrer: false, phrase: null }, 'une liste sans « + » à l’écran (Articles) : rien n’apparaît, même si la base autorise');
    assert.deepEqual(plusSelonModeEmploi(mode, 'articles_fournisseur', true), { montrer: true, phrase: null }, 'pas de ligne pour cette table : comme avant');
    assert.equal(OBJET_DU_VOLET.articles, 'articles_fournisseur');
  });

  test('MD3 sans mode d’emploi : les lignes et le « + » restent exactement comme avant', () => {
    for (const mode of [null, preparerModeEmploi([], []), preparerModeEmploi(null, null)]) {
      // A40 : seul le code d'un chantier change (figé dans l'écran, avec ou sans mode d'emploi) ; une liste sans code revient intacte (même objet).
      const sansCode = LIGNES.filter((l) => l.cle !== 'code');
      assert.equal(lignesSelonModeEmploi(mode, 'chantiers', sansCode), sansCode, 'même objet, rien de changé');
      assert.deepEqual(lignesSelonModeEmploi(mode, 'chantiers', LIGNES).map((l) => [l.cle, !!l.modifiable, l.cadenas ?? null]).find((x) => x[0] === 'code'), ['code', false, PHRASE_CODE_CHANTIER]);
      assert.deepEqual(plusSelonModeEmploi(mode, 'fournisseurs', true), { montrer: true, phrase: null });
    }
  });

  test('MD3 lecture : tables nommées, colonnes nommées, tables du volet seulement ; table absente, 403 « lecture refusée », tables vides ou lecture coupée = null, sans erreur', async () => {
    const lectures = [];
    const client = (comportement) => ({ lire: async (table, options) => { lectures.push({ table, options }); return comportement(table); } });
    const avec = creerDonneesAppli({ client: client((t) => ({ lignes: t === 'mode_emploi_objets' ? OBJETS : CHAMPS, tronque: false })), actions: {} });
    const mode = await avec.lireModeEmploi();
    assert.equal(mode.get('fournisseurs').creer, false);
    assert.deepEqual(lectures.map((x) => x.table).sort(), ['mode_emploi_champs', 'mode_emploi_objets']);
    for (const x of lectures) {
      assert.ok(x.options.colonnes.length && x.options.tri.length, 'colonnes et tri nommés');
      assert.deepEqual(x.options.filtres, [['objet', 'in', ['fournisseurs', 'chantiers', 'articles_fournisseur']]]);
    }
    const erreur = (statut) => Object.assign(new Error('refus'), { statut });
    for (const comportement of [() => { throw erreur(404); }, () => { throw erreur(403); }, () => ({ lignes: [], tronque: false }), () => ({ lignes: OBJETS, tronque: true })]) {
      assert.equal(await creerDonneesAppli({ client: client(comportement), actions: {} }).lireModeEmploi(), null);
    }
    // définitif (absent : 403, 404, vide) ou passager (réseau, lecture coupée : l'écran réessaiera à l'ouverture suivante)
    const essai = async (comportement) => creerDonneesAppli({ client: client(comportement), actions: {} }).lireModeEmploi({ essai: true });
    assert.deepEqual(await essai(() => { throw erreur(403); }), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => { throw erreur(404); }), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => ({ lignes: [], tronque: false })), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => { throw new Error('réseau'); }), { mode: null, definitif: false });
    assert.deepEqual(await essai(() => { throw erreur(401); }), { mode: null, definitif: false }, 'badge périmé : passager');
    assert.deepEqual(await essai(() => ({ lignes: OBJETS, tronque: true })), { mode: null, definitif: false });
  });

  test('MD2 « tant_que_vide » ouvert tant que la valeur est vide ; une saisie ne garde que les champs que la base laisse modifier (fiche ouverte avant l’arrivée du mode d’emploi)', () => {
    const mode = preparerModeEmploi(OBJETS, [...CHAMPS, { objet: 'chantiers', champ: 'adresse', modifiable: 'tant_que_vide', phrase_cadenas: PHRASE, archive_le: null }]);
    const lignes = [{ cle: 'adresse', champBase: 'adresse', libelle: 'Adresse', valeur: '—', modifiable: true }];
    assert.equal(lignesSelonModeEmploi(mode, 'chantiers', lignes)[0].modifiable, true, 'vide : se remplit');
    assert.deepEqual(lignesSelonModeEmploi(mode, 'chantiers', [{ ...lignes[0], valeur: '1 rue fictive' }]).map((l) => [l.modifiable, l.cadenas]), [[false, PHRASE]], 'rempli : cadenassé');
    assert.deepEqual(saisieSelonModeEmploi(mode, 'chantiers', LIGNES, { nom: 'Saisi', code: 'X', client: 'Y' }), { client: 'Y' }, 'le nom cadenassé et le code (A40) ne sont jamais envoyés');
    assert.deepEqual(saisieSelonModeEmploi(null, 'chantiers', LIGNES, { nom: 'Saisi', code: 'X' }), { nom: 'Saisi' }, 'sans mode d’emploi : comme avant, sauf le code (A40, figé dans l’écran)');
  });
});

// Bouton « + Chantier » du volet (28/11/2026) : la logique copiée du module Chantiers, et les verrous écrits du volet. L'écran est vu dans tests/e2e/achatsfactures-appli.spec.js (PC1 à PC5).
describe('« + Chantier » dans le volet (PC1 à PC5)', () => {
  const volet = lire('js/modules/achatsfactures/volet.js');
  const SAISIES = [
    { nom: ' Villa Fictive ', code: '', client: '', adresse: '' },
    { nom: 'Villa', code: ' CH-9 ', client: ' Client ', adresse: ' 1 rue Fictive ' },
    { nom: '   ', code: '', client: '', adresse: '' },
    { nom: 'x'.repeat(201), code: '', client: '', adresse: '' },
    { nom: 'Villa', code: 'c'.repeat(41), client: '', adresse: '' },
    { nom: 'Villa', code: '', client: 'k'.repeat(201), adresse: '' },
    { nom: 'Villa', code: '', client: '', adresse: 'a'.repeat(301) },
  ];
  const complet = (c) => ({ ...c, statut: 'en_preparation', budget_ht: '', date_debut: '', date_fin_prevue: '' });

  test('PC2 contrôle de création : le code peut rester vide (la base l’attribue), le nom est obligatoire ; identique au module Chantiers (verifierChantier(c, true))', () => {
    assert.equal(verifierChantierCreation({ nom: 'Villa', code: '', client: '', adresse: '' }), null);
    assert.match(verifierChantierCreation({ nom: ' ', code: '', client: '', adresse: '' }), /obligatoire/);
    assert.match(verifierChantierCreation({ nom: 'Villa', code: 'c'.repeat(41), client: '', adresse: '' }), /code est trop long/, 'A40 : le code se saisit à la création, sa longueur est contrôlée');
    for (const c of SAISIES) assert.equal(verifierChantierCreation(c), verifierChantierOrigine(complet(c), true), JSON.stringify(c).slice(0, 60));
  });

  test('PC2 corps de `creer_chantier` : statut « en préparation », seulement les champs remplis ; identique au module Chantiers', () => {
    assert.equal(STATUT_NOUVEAU_CHANTIER, 'en_preparation');
    assert.deepEqual(corpsCreationChantier({ nom: ' Villa ', code: '', client: '', adresse: '' }), { nom: 'Villa', statut: 'en_preparation' });
    assert.deepEqual(corpsCreationChantier({ nom: 'Villa', code: ' CH-9 ', client: '', adresse: '' }), { nom: 'Villa', statut: 'en_preparation', code: 'CH-9' }, 'A40 : le code tapé à la création part');
    for (const c of SAISIES.slice(0, 2)) assert.deepEqual(corpsCreationChantier(c), corpsCreationOrigine(complet(c)));
  });

  test('PC1 / V8 le « + » suit la liste active : « + Fournisseur », « + Chantier », « + Article » (A18 : un article de référence, par une fenêtre) ; vrai sans mode d’emploi ; la phrase de la base quand elle dit non', () => {
    assert.match(volet, /const PLUS = \{ fournisseurs: \['nouveau-fournisseur', 'Fournisseur'\], chantiers: \['nouveau-chantier', 'Chantier'\], articles: \['nouvel-article', 'Article interne'\] \};/);
    assert.match(volet, /plusSelonModeEmploi\(modeEmploi, OBJET_DU_VOLET\[quoi\], !!PLUS\[quoi\]\)/);
    assert.match(volet, /const sansPlus = \(quoi\) => \{ if \(!PLUS\[quoi\]\) return null;/);
    // A49 : « + Fournisseur » ouvre la fenêtre commune derrière la porte ; chez Supabase, le formulaire d'avant.
    assert.match(volet, /onclick: \(\) => \(onglet === 'articles' \? void nouvelArticle\(\) : onglet === 'fournisseurs' && peutModifierFiches\(\) \? void nouveauFournisseur\(\) : ouvrirNouveau\(null, onglet\)\)/);
    assert.doesNotMatch(volet, /appelerActionMetier/, 'aucune écriture directe dans le volet : tout passe par donnees-appli.js');
    const mode = preparerModeEmploi([{ objet: 'chantiers', creer: false, phrase_sans_creer: 'Phrase fictive.' }], []);
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', true), { montrer: false, phrase: 'Phrase fictive.' });
    assert.deepEqual(plusSelonModeEmploi(null, 'chantiers', true), { montrer: true, phrase: null });
  });

  test('PC3 après la création : la liste est relue, la fiche s’ouvre par `chantier_id`, l’application est prévenue', () => {
    const bloc = volet.slice(volet.indexOf('function dessinerNouveauChantier'), volet.indexOf('// ------------------------------------------------------------ ouverture, fermeture'));
    assert.match(bloc, /await donnees\(\)\.creerChantier\(v\)/);
    assert.match(bloc, /await charger\('chantiers', true\)/);
    assert.match(bloc, /String\(x\.id\) === String\(id\)/);
    assert.match(bloc, /surEcriture\(\);/);
    assert.ok(bloc.indexOf("charger('chantiers', true)") < bloc.indexOf('surEcriture()'));
    assert.match(volet, /cache\[quoi\] = \{ etat: 'chargement', lignes: avant, perime: false \};\n    if \(vue !== 'nouveau'\) dessiner\(\);/, 'PC6 : la relecture ne refait jamais le formulaire de création');
    assert.match(bloc, /jeton === jetonNouveau/, 'PC7 : la fin d’un envoi n’agit que sur son formulaire');
    assert.match(bloc, /lignes\.find\(\(x\) => x\.nom === v\.nom\)/, 'PC3 bis : sans chantier_id, par le nom exact');
  });

  test('PC5 cas vide : la phrase de la liste des chantiers parle du bouton « + Chantier »', () => {
    assert.match(volet, /chantiers: 'Aucun chantier pour l’instant\. Ajoute le premier avec le bouton « \+ Chantier »\.'/);
  });
});

describe('T1 alerte « IBAN changé récemment » cohérente avec le contrôle de la facture (essai réel du 28/11/2026)', () => {
  const fo = { confirmation: { iban: IBAN_B, confirme_le: '2026-11-25T09:00:00Z', revoque_le: null }, changement: { date: '2026-11-25T09:00:00Z', motif: '' } };
  test('T1 la facture porte l’IBAN confirmé à la main : le titre le dit et garde « Vérifie avant de payer »', () => {
    const attendu = 'IBAN changé récemment : cette facture porte l’IBAN vérifié à la main le 25/11/2026. Vérifie avant de payer.';
    assert.equal(titreAlerteIban({ iban_normalise: IBAN_B }, fo), attendu);
    assert.equal(titreAlerteIban({ iban_normalise: null, extraction: { iban: 'fr14 2004 1010 0505 0001 3m02 606' } }, fo), attendu);
  });
  test('T1 A confirmé depuis longtemps, B confirmé puis retiré, facture en A : alerte (révocation récente), jamais « nouvel » IBAN, rappel gardé', () => {
    const confs = [{ id: 'a', fournisseur_id: 'fo1', siren: '500000005', iban: IBAN_A, confirme_le: '2026-01-10T08:00:00Z', revoque_le: null, motif_revocation: null },
      { id: 'b', fournisseur_id: 'fo1', siren: '500000005', iban: IBAN_B, confirme_le: '2026-11-20T08:00:00Z', revoque_le: '2026-11-22T08:00:00Z', motif_revocation: 'Erreur' }];
    const [volet] = fournisseursDuVolet({ fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Fictif' }], ibans: confs, factures: [] }, MAINTENANT);
    assert.ok(volet.changement, 'la révocation récente de B donne bien l’alerte');
    const titre = titreAlerteIban({ iban_normalise: IBAN_A }, volet);
    assert.doesNotMatch(titre, /nouvel/i);
    assert.equal(titre, 'IBAN changé récemment : cette facture porte l’IBAN vérifié à la main le 10/01/2026. Vérifie avant de payer.');
  });
  test('T1 autre IBAN, aucun IBAN lu ou aucune confirmation active : le titre d’alerte habituel', () => {
    assert.equal(titreAlerteIban({ iban_normalise: IBAN_A }, fo), TITRE_ALERTE_IBAN);
    assert.equal(titreAlerteIban({ iban_normalise: null }, fo), TITRE_ALERTE_IBAN);
    assert.equal(titreAlerteIban({ iban_normalise: IBAN_B }, { ...fo, confirmation: null }), TITRE_ALERTE_IBAN);
    assert.equal(TITRE_ALERTE_IBAN, 'IBAN changé récemment : vérifie avant de payer');
  });
});

// PR A15-2 : la fiche fournisseur du volet (I13, I14) et le code commun des gestes IBAN (achatscommun/gestes-iban.js).
describe('I13 / I14 fiche fournisseur du volet : ses IBAN avec leur état', () => {
  const A = 'FR7630006000011234567890189';
  const B = 'FR1420041010050500013M02606';
  const fournisseurs = [{ id: 'fo1', siren: '500000005', nom: 'Fournisseur Exemple', statut: 'actif' }];
  const factures = [
    { id: 'fa1', fournisseur_siren: '500000005', iban_normalise: A, statut: 'acceptee', date_facture: '2026-11-01' },
    { id: 'fa2', fournisseur_siren: '500000005', iban_normalise: B, statut: 'a_valider', date_facture: '2026-11-20' },
    { id: 'fa3', fournisseur_siren: '500000005', iban_normalise: B, statut: 'refusee', date_facture: '2026-11-25' },
  ];
  const verif = { id: 'v1', fournisseur_id: 'fo1', siren: '500000005', iban: A, facture_id: 'fa1', confirme_le: '2026-11-02T10:00:00Z', revoque_le: null, motif_revocation: null };
  test('I13a. l’IBAN montré est le dernier vérifié ; l’autre IBAN est suspect, avec sa facture NON refusée la plus récente ; « + 1 autre »', () => {
    const [fo] = fournisseursDuVolet({ fournisseurs, ibans: [verif], faux: [], factures });
    assert.equal(fo.ibansLus, true);
    assert.equal(fo.montre.iban, A); assert.equal(fo.montre.etat, 'verifie'); assert.equal(fo.montre.verificationId, 'v1');
    assert.equal(fo.ibans.length, 2);
    const b = fo.ibans.find((x) => x.iban === B);
    assert.equal(b.etat, 'suspect'); assert.equal(b.factureId, 'fa2'); assert.equal(b.raison, 'Ce n’est pas l’IBAN vérifié de ce fournisseur');
    assert.deepEqual(fo.ibans.map((x) => x.etat), ['suspect', 'verifie']); // le plus à risque d'abord
  });
  test('I13b. sans vérification : l’IBAN montré est le plus récent vu, « IBAN à vérifier »', () => {
    const [fo] = fournisseursDuVolet({ fournisseurs, ibans: [], faux: [], factures: factures.slice(0, 1) });
    assert.equal(fo.montre.iban, A); assert.equal(fo.montre.etat, 'a_verifier'); assert.equal(fo.montre.factureId, 'fa1');
  });
  test('I13c. IBAN déclaré faux : « IBAN faux » ; vérifications OU IBAN faux illisibles : « Non lu » (jamais un IBAN vert sur une lecture incomplète)', () => {
    const declare = { id: 'd1', fournisseur_id: 'fo1', siren: '500000005', iban: B, declare_le: '2026-11-21T10:00:00Z', reponse: 'Compte fermé' };
    const [fo] = fournisseursDuVolet({ fournisseurs, ibans: [verif], faux: [declare], factures });
    assert.equal(fo.ibans.find((x) => x.iban === B).etat, 'faux');
    for (const lu of [{ ibans: null, faux: [] }, { ibans: [verif], faux: null }]) {
      const [x] = fournisseursDuVolet({ fournisseurs, factures, ...lu });
      assert.equal(x.ibansLus, false); assert.equal(x.montre, null); assert.deepEqual(x.ibans, []);
    }
  });
  test('I14a. après « Le fournisseur a changé d’IBAN » : l’IBAN devient « Ancien IBAN », plus aucune vérification active', () => {
    const retire = { ...verif, revoque_le: '2026-11-22T10:00:00Z', motif_revocation: 'Le fournisseur a changé d’IBAN : signalé depuis la fiche du fournisseur.' };
    const [fo] = fournisseursDuVolet({ fournisseurs, ibans: [retire], faux: [], factures: factures.slice(0, 1) });
    assert.equal(fo.confirmation, null);
    assert.equal(fo.montre.etat, 'ancien'); assert.match(fo.montre.raison, /^Le fournisseur a changé d’IBAN le 22\/11\/2026/);
  });
  test('I14b. historique de la fiche (relecture Fable PR 808) : le texte suit l’état donné par etatIban (ancien IBAN, IBAN faux, vérification annulée)', () => {
    const retire = (o) => ({ ...verif, revoque_le: '2026-11-22T10:00:00Z', ...o });
    assert.equal(texteHistoriqueIban(verif), 'vérifié le 02/11/2026');
    // Supabase (pas de colonne de type) : le début du motif.
    assert.equal(texteHistoriqueIban(retire({ motif_revocation: 'Le fournisseur a changé d’IBAN : signalé.' })), 'ancien IBAN depuis le 22/11/2026');
    assert.equal(texteHistoriqueIban(retire({ motif_revocation: 'IBAN faux : compte fermé' })), 'IBAN faux depuis le 22/11/2026');
    assert.equal(texteHistoriqueIban(retire({ motif_revocation: 'Erreur de saisie' })), 'vérification annulée le 22/11/2026');
    // Base de la porte (019) : la colonne de type.
    assert.equal(texteHistoriqueIban(retire({ motif_revocation_type: 'iban_change' })), 'ancien IBAN depuis le 22/11/2026');
    assert.equal(texteHistoriqueIban(retire({ motif_revocation_type: 'faux' })), 'IBAN faux depuis le 22/11/2026');
    assert.equal(texteHistoriqueIban(retire({ motif_revocation_type: '' })), 'vérification annulée le 22/11/2026');
  });
  test('I14d. un IBAN déclaré faux n’est pas un « IBAN changé » : pas d’alerte orange (Supabase : motif « IBAN faux : » ; porte : type faux)', () => {
    const retire = (o) => ({ ...verif, revoque_le: new Date(MAINTENANT.getTime() - 24 * 3600 * 1000).toISOString(), ...o });
    assert.equal(changementDansConfirmations([retire({ motif_revocation: 'IBAN faux : compte fermé' })], MAINTENANT), null);
    assert.equal(changementDansConfirmations([retire({ motif_revocation_type: 'faux' })], MAINTENANT), null);
    assert.notEqual(changementDansConfirmations([retire({ motif_revocation: 'Le fournisseur a changé d’IBAN : signalé.' })], MAINTENANT), null);
  });
  test('I14c. factures illisibles : « L’IBAN est exact » grisé avec un message juste (pas « facture refusée »)', () => {
    const [fo] = fournisseursDuVolet({ fournisseurs, ibans: [verif], faux: [], factures: null });
    const x = fo.ibans.find((l) => l.iban === A);
    assert.equal(x.facturesLues, false);
    const cible = { fournisseurId: 'fo1', iban: A, etat: { etat: 'a_verifier' }, factureId: null, facturesLues: false };
    assert.equal(possibilites(cible).exact.raison, RAISON_FACTURES_NON_LUES);
    assert.equal(possibilites({ ...cible, facturesLues: true }).exact.raison, RAISON_SANS_FACTURE);
  });
});

describe('gestes IBAN communs (achatscommun/gestes-iban.js)', () => {
  const cible = (o = {}) => ({ fournisseurId: 'fo1', nom: 'Fournisseur Exemple', siren: '500000005', iban: 'FR7630006000011234567890189', etat: { etat: 'a_verifier', code: 'a_verifier', raison: null }, factureId: 'fa1', verificationId: null, ...o });
  test('G1 possibilités : jamais un bouton voué au refus de la base, avec la raison', () => {
    assert.deepEqual(possibilites(cible()), { exact: { ok: true, raison: null }, faux: { ok: true, raison: null } });
    assert.equal(possibilites(cible({ factureId: null })).exact.raison, RAISON_SANS_FACTURE);
    assert.equal(possibilites(cible({ etat: { etat: 'faux', code: 'declare_faux', raison: 'x' } })).faux.raison, RAISON_DEJA_FAUX);
    // A31 : la clé fausse et « déjà vérifié ailleurs » ne grisent plus « L'IBAN est exact » (voir A31-1) ; un format impossible, si.
    assert.equal(possibilites(cible({ iban: 'FR76' })).exact.raison, RAISON_INVALIDE);
    assert.equal(possibilites(cible({ iban: 'FR76' })).faux.raison, RAISON_INVALIDE);
    assert.equal(RAISON_AILLEURS, 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose.');
    assert.equal(possibilites(cible(), { supabase: true }).faux.raison, RAISON_SUPABASE);
    assert.equal(possibilites(cible({ verificationId: 'v1' }), { supabase: true }).faux.ok, true);
  });
  test('G1b IBAN vérifié (relecture Fable PR 808) : le bouton est montré ; « L’IBAN est exact » grisé (« Cet IBAN est déjà vérifié. »), « L’IBAN est faux » actif, chez la porte comme chez Supabase', () => {
    assert.equal(avecBouton('verifie'), true); assert.equal(avecBouton('suspect'), true); assert.equal(avecBouton('a_verifier'), true);
    assert.equal(avecBouton('faux'), false); assert.equal(avecBouton('ancien'), false);
    const v = cible({ etat: { etat: 'verifie', code: 'verifie', raison: null }, verificationId: 'v1' });
    assert.deepEqual(possibilites(v), { exact: { ok: false, raison: RAISON_DEJA_VERIFIE }, faux: { ok: true, raison: null } });
    assert.deepEqual(possibilites(v, { supabase: true }), { exact: { ok: false, raison: 'Cet IBAN est déjà vérifié.' }, faux: { ok: true, raison: null } });
  });
  test('G2b raison de 500 caractères (relecture Fable PR 808) : coupée à 120 dans le début ; une réponse de 200 caractères part ; total ≤ 500 ; la fenêtre reçoit la vraie limite', async () => {
    const longue = cible({ etat: { etat: 'suspect', code: 'verification_annulee', raison: 'r'.repeat(500) } });
    const max = reponseMax(longue, 'exact');
    assert.ok(max >= 300, `il reste ${max} caractères`);
    const c = corpsExact(longue, 'x'.repeat(200));
    assert.ok(c.moyen_verification.length <= 500);
    assert.match(c.moyen_verification, /^IBAN suspect \(r{119}…\) : x{200}$/);
    assert.equal(corpsExact(longue, 'x'.repeat(max)).moyen_verification.length, 500);
    assert.throws(() => corpsExact(longue, 'x'.repeat(max + 1)), new RegExp(`${max} caractères au plus`));
    assert.equal(reponseMax(cible(), 'exact'), 500);
    assert.equal(reponseMax(cible(), 'faux'), 500);
    assert.equal(reponseMax(cible(), 'faux', { supabase: true }), 500 - 'IBAN faux : '.length);
    // Chez Supabase, « L'IBAN est faux » d'un IBAN vérifié : revoquer_iban avec le motif « IBAN faux : … ».
    const appels = [];
    const g = creerGestesIban({ actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } }, supabase: true });
    await g.faux(cible({ etat: { etat: 'verifie', code: 'verifie', raison: null }, verificationId: 'v1' }), 'Compte fermé, dit le fournisseur');
    assert.deepEqual(appels, [['revoquer_iban', { id: 'v1', motif: 'IBAN faux : Compte fermé, dit le fournisseur' }]]);
  });
  test('G2 corps : la réponse est obligatoire (3 à 500 caractères) ; un IBAN suspect garde sa raison devant la réponse', () => {
    assert.deepEqual(corpsExact(cible(), '  Standard, numéro connu  '), { fournisseur_id: 'fo1', iban: 'FR7630006000011234567890189', facture_id: 'fa1', moyen_verification: 'Standard, numéro connu' });
    assert.throws(() => corpsExact(cible(), 'ab'), /Qui as-tu appelé, et à quel numéro \? : écris au moins 3 caractères/);
    assert.throws(() => corpsFaux(cible(), 'x'.repeat(501)), /500 caractères au plus/);
    const s = corpsExact(cible({ etat: { etat: 'suspect', code: 'vu_ailleurs', raison: 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur' } }), 'Comptable du fournisseur');
    assert.equal(s.moyen_verification, 'IBAN suspect (Cet IBAN apparaît aussi sur la facture d’un autre fournisseur) : Comptable du fournisseur');
    assert.deepEqual(corpsFaux(cible({ factureId: null }), 'Le fournisseur dit que ce n’est pas son compte'), { fournisseur_id: 'fo1', iban: 'FR7630006000011234567890189', reponse: 'Le fournisseur dit que ce n’est pas son compte' });
  });
  // A31 (demande de Jérôme du 29/11/2026) : un IBAN suspect garde ses deux boutons ; « L'IBAN est exact » porte l'avertissement de sa raison.
  const CLE_FAUSSE = 'FR7630006000011234567890188';
  const suspectCle = () => cible({ iban: CLE_FAUSSE, etat: { etat: 'suspect', code: 'invalide', raison: 'Cet IBAN n’est pas valide : il a peut-être été mal lu' } });
  const suspectAilleurs = () => cible({ etat: { etat: 'suspect', code: 'verifie_ailleurs', raison: 'Cet IBAN est vérifié pour un autre fournisseur' } });
  test('A31-1 suspect par clé fausse : les deux boutons restent cliquables ; « L’IBAN est exact » porte l’avertissement de la clé de contrôle', () => {
    assert.deepEqual(possibilites(suspectCle()), { exact: { ok: true, raison: null, avertissements: [AVERTISSEMENT_CLE], alertes: ['cle_fausse'] }, faux: { ok: true, raison: null } });
    assert.equal(AVERTISSEMENT_CLE, 'La clé de contrôle de cet IBAN ne correspond pas : il a peut-être été mal lu. As-tu appelé le fournisseur pour en être sûr ?');
    // Chez Supabase (webhook sans drapeau) : « L'IBAN est exact » reste grisé, avec la raison.
    assert.deepEqual(possibilites(suspectCle(), { supabase: true }).exact, { ok: false, raison: RAISON_SUPABASE });
  });
  test('A31-1 suspect déjà vérifié ailleurs : les deux boutons restent cliquables ; « L’IBAN est exact » porte l’avertissement « déjà vérifié pour un autre fournisseur »', () => {
    assert.deepEqual(possibilites(suspectAilleurs()), { exact: { ok: true, raison: null, avertissements: [AVERTISSEMENT_AILLEURS], alertes: ['verifie_ailleurs'] }, faux: { ok: true, raison: null } });
    assert.equal(AVERTISSEMENT_AILLEURS, 'Cet IBAN est déjà vérifié pour un autre fournisseur : as-tu appelé le fournisseur pour en être sûr ?');
    // Les deux raisons à la fois : les deux avertissements.
    const deux = cible({ iban: CLE_FAUSSE, etat: { etat: 'suspect', code: 'verifie_ailleurs', raison: 'x' } });
    assert.deepEqual(possibilites(deux).exact.avertissements, [AVERTISSEMENT_AILLEURS, AVERTISSEMENT_CLE]);
    assert.deepEqual(possibilites(deux).exact.alertes, ['verifie_ailleurs', 'cle_fausse']);
    assert.deepEqual(corpsExact(deux, 'Standard', { malgreAlerte: true }).raisons_alerte, ['verifie_ailleurs', 'cle_fausse'], 'A31-2 : la liste des raisons montrées part avec le corps');
    // Les autres cas ne changent pas : facture manquante, IBAN faux, IBAN vérifié.
    assert.equal(possibilites(cible({ factureId: null, etat: suspectAilleurs().etat })).exact.raison, RAISON_SANS_FACTURE);
    assert.equal(possibilites(cible({ iban: CLE_FAUSSE, etat: { etat: 'faux', code: 'declare_faux', raison: 'x' } })).exact.raison, RAISON_DEJA_FAUX);
    assert.equal(possibilites(cible({ iban: CLE_FAUSSE, etat: { etat: 'faux', code: 'declare_faux', raison: 'x' } })).faux.raison, RAISON_DEJA_FAUX);
  });
  test('A31-2 sans « Confirmer » de l’avertissement, rien ne part ; avec, le corps porte malgre_alerte: true (et jamais pour un IBAN sans alerte)', async () => {
    assert.throws(() => corpsExact(suspectCle(), 'M. Martin au 04 00 00 00 00'), new RegExp(MESSAGE_AVERTISSEMENT_NON_ACCEPTE.replace(/[«»()?]/g, '.')));
    assert.throws(() => corpsExact(suspectAilleurs(), 'M. Martin au 04 00 00 00 00', { malgreAlerte: false }));
    const c = corpsExact(suspectCle(), 'M. Martin au 04 00 00 00 00', { malgreAlerte: true });
    assert.deepEqual(c, { fournisseur_id: 'fo1', iban: CLE_FAUSSE, facture_id: 'fa1', moyen_verification: 'IBAN suspect (Cet IBAN n’est pas valide : il a peut-être été mal lu) : M. Martin au 04 00 00 00 00', malgre_alerte: true, raisons_alerte: ['cle_fausse'] });
    assert.equal(corpsExact(suspectAilleurs(), 'Standard', { malgreAlerte: true }).malgre_alerte, true);
    assert.deepEqual(corpsExact(suspectAilleurs(), 'Standard', { malgreAlerte: true }).raisons_alerte, ['verifie_ailleurs']);
    assert.equal('malgre_alerte' in corpsExact(cible(), 'Standard', { malgreAlerte: true }), false, 'un IBAN sans alerte : corps inchangé');
    assert.equal('raisons_alerte' in corpsExact(cible(), 'Standard', { malgreAlerte: true }), false);
    const appels = [];
    const g = creerGestesIban({ actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } } });
    await assert.rejects(() => g.exact(suspectAilleurs(), 'Standard'), /Confirmer/);
    assert.equal(appels.length, 0, 'A31-2 : rien n’est écrit sans « Confirmer »');
    await g.exact(suspectAilleurs(), 'Standard du fournisseur', { malgreAlerte: true });
    assert.deepEqual(appels, [['confirmer_iban', { fournisseur_id: 'fo1', iban: 'FR7630006000011234567890189', facture_id: 'fa1', moyen_verification: 'IBAN suspect (Cet IBAN est vérifié pour un autre fournisseur) : Standard du fournisseur', malgre_alerte: true, raisons_alerte: ['verifie_ailleurs'] }]]);
    // Supabase : jamais de drapeau envoyé (bouton grisé, et le geste refuse).
    const s = creerGestesIban({ actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } }, supabase: true });
    await assert.rejects(() => s.exact(suspectAilleurs(), 'Standard', { malgreAlerte: true }), new RegExp(RAISON_SUPABASE.replace('.', '\\.')));
    assert.equal(appels.length, 1);
  });
  test('A31-4 « L’IBAN est faux » sur un IBAN suspect par clé fausse : la même question qu’aujourd’hui, le corps part sans drapeau', () => {
    assert.deepEqual(corpsFaux(suspectCle(), 'Le gérant dit que ce n’est pas son compte'), { fournisseur_id: 'fo1', iban: CLE_FAUSSE, facture_id: 'fa1', reponse: 'Le gérant dit que ce n’est pas son compte' });
    assert.throws(() => corpsFaux(cible({ iban: 'FR76' }), 'Raison'), new RegExp(RAISON_INVALIDE.replace(/[()]/g, '.')));
  });
  test('G3 les mots du lexique', () => {
    assert.equal(PHRASE_IBAN, 'L\'IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J\'ai vérifié / J\'ai appelé » (L\'IBAN est exact, L\'IBAN est faux, Le fournisseur a changé d\'IBAN).');
    assert.equal(LIBELLE_FENETRE, 'J’ai vérifié / J’ai appelé');
    assert.equal(LIBELLE_CHANGE, 'Le fournisseur a changé d’IBAN');
    assert.equal(messageApres({ geste: 'exact', resultat: { ok: true } }), 'IBAN vérifié');
    assert.equal(messageApres({ geste: 'exact', resultat: { ok: true, existait: true } }), 'Cet IBAN était déjà vérifié');
    assert.equal(messageApres({ geste: 'faux' }), 'IBAN faux : c’est noté');
  });
});

// ─── PR A18 (migration 021) : fiche fournisseur (nom, e-mail), agences, articles de référence ───
describe('V6 V7 V8 V10 A18 : logique et lectures des fiches modifiables', async () => {
  const L = await import('../js/modules/achatsfactures/logique-appli.js');
  test('V6 champsFournisseurModifies : seulement ce qui a changé ; l’e-mail compare la valeur SAISIE ; vidé = null ; contrôle du nom et de l’e-mail', () => {
    const fo = { id: 'fo1', nom: 'Point Q Matériaux', emailSaisi: null };
    assert.deepEqual(L.champsFournisseurModifies(fo, { nom: ' Point  Q Matériaux ', email: '' }), {}, 'rien n’a changé (espaces rangés)');
    assert.deepEqual(L.champsFournisseurModifies(fo, { nom: 'Point Q', email: 'compta@exemple.test' }), { nom: 'Point Q', email: 'compta@exemple.test' });
    assert.deepEqual(L.champsFournisseurModifies({ ...fo, emailSaisi: 'compta@exemple.test' }, { email: '' }), { email: null });
    assert.deepEqual(L.champsFournisseurModifies(fo, { email: 'compta@exemple.test' }), { email: 'compta@exemple.test' }, 'un champ cadenassé (absent de la saisie) n’est jamais envoyé');
    assert.equal(L.verifierFournisseurFiche({ nom: '  ', email: '' }), 'Le nom est obligatoire.');
    assert.equal(L.verifierFournisseurFiche({ nom: 'x'.repeat(201), email: '' }), 'Le nom est trop long (200 caractères au maximum).');
    assert.equal(L.verifierFournisseurFiche({ nom: 'Point Q', email: 'pas-une-adresse' }), 'Cette adresse e-mail n’est pas valide.');
    assert.equal(L.verifierFournisseurFiche({ nom: 'Point Q', email: 'compta@exemple.test' }), null);
  });
  test('V6 fournisseursDuVolet : seulement l’e-mail saisi (jamais celui d’une facture, A.5) ; emailsLus transmis', () => {
    const base = { fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q' }], agences: [], ibans: [], faux: [], factures: [{ id: 'f1', fournisseur_siren: '500000005', date_facture: '2026-11-01', email_expediteur: 'factures@pointq.exemple.test' }] };
    const [sans] = fournisseursDuVolet(base, MAINTENANT);
    assert.deepEqual([sans.emailSaisi, sans.emailFacture, sans.email, sans.emailsLus], [null, undefined, null, false]);
    const [avec] = fournisseursDuVolet({ ...base, emailsLus: true, fournisseurs: [{ ...base.fournisseurs[0], email: ' compta@exemple.test ' }] }, MAINTENANT);
    assert.deepEqual([avec.emailSaisi, avec.email, avec.emailsLus], ['compta@exemple.test', 'compta@exemple.test', true]);
  });
  test('V7 agences : contrôle (SIRET de 14 chiffres, du SIREN du fournisseur, refusé sans SIREN ; sans SIRET, le nom) ; seulement ce qui a changé ; le SIRET rempli ne part jamais', () => {
    const opt = { sirenFournisseur: '500000005' };
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '' }, opt), 'Sans SIRET, indique le nom de l’agence.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '123' }, opt), 'Le SIRET doit avoir 14 chiffres.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '50000002100005' }, opt), 'Le SIRET doit commencer par le SIREN du fournisseur.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '50000000500016' }, { sirenFournisseur: null }), 'Ce fournisseur n’a pas de SIREN connu : ajoute l’agence sans SIRET.');
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '500 000 005 00016' }, opt), null);
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '' }, { ...opt, siretSaisissable: false }), null, 'SIRET déjà rempli : l’agence reste identifiable');
    const a = { id: 'ag1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran' };
    assert.deepEqual(L.champsAgenceModifies(a, { nom_agence: 'Agence Nord', ville: ' Valmoran ', siret: '' }), {});
    assert.deepEqual(L.champsAgenceModifies(a, { nom_agence: 'Agence Nord-Est', ville: '', siret: '50000000500099' }), { nom_agence: 'Agence Nord-Est', ville: null }, 'le SIRET rempli ne part jamais');
    assert.deepEqual(L.champsAgenceModifies({ ...a, siret: null }, { nom_agence: 'Agence Nord', ville: 'Valmoran', siret: '500 000 005 00016' }), { siret: '50000000500016' });
    assert.deepEqual(L.corpsAjoutAgence('fo1', { nom_agence: ' Agence  Sud ', ville: '', siret: '' }), { fournisseur_id: 'fo1', nom_agence: 'Agence Sud' });
  });
  test('V8 articles de référence : mêmes textes que l’écran Articles ; nom déjà pris (sans accents ni majuscules) ; sa propre fiche ne compte pas', () => {
    const refs = [{ id: 'r1', nom: 'Ciment gris 35 kg' }, { id: 'r2', nom: 'Sable' }];
    assert.equal(L.verifierNouvelleReference({ nom: ' ', unite: 'sac' }, refs), 'Écris un nom pour l’article interne.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: ' ' }, refs), 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).');
    assert.equal(L.verifierNouvelleReference({ nom: 'CIMENT  gris 35 KG', unite: 'sac' }, refs), 'Ce nom est déjà pris par un autre article interne.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Ciment gris 35 kg' }, refs, 'r1'), null);
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: 't' }, refs), null);
  });
  test('V8 referenceExistaitDeja (relecture Fable PR 809) : identifiant déjà lu avant l’envoi, ou relu avec une autre unité = existait ; nouveau = non', () => {
    const avant = [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac' }];
    assert.equal(L.referenceExistaitDeja('r1', 'sac', avant, null), true);
    assert.equal(L.referenceExistaitDeja('r9', 't', avant, [...avant, { id: 'r9', nom: 'Gravier', unite_reference: 'kg' }]), true, 'créé ailleurs entre-temps avec une autre unité');
    assert.equal(L.referenceExistaitDeja('r9', ' T ', avant, [...avant, { id: 'r9', nom: 'Gravier', unite_reference: 't' }]), false);
    assert.equal(L.referenceExistaitDeja('r9', 't', avant, null), false, 'relecture impossible : on ne devine pas');
    assert.equal(L.referenceExistaitDeja(null, 't', avant, null), false);
  });
  function fauxClient({ supabase = false, emailAbsent = false } = {}) {
    const lectures = []; const appels = [];
    const tables = {
      fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q', statut: 'actif', email: 'compta@exemple.test' }],
      articles_reference: [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac', actif: true }],
    };
    const client = {
      estSupabase: () => supabase,
      lire: async (table, options) => {
        lectures.push({ table, colonnes: options.colonnes });
        if (emailAbsent && options.colonnes.includes('email')) throw Object.assign(new Error('Colonne inconnue'), { statut: 400 });
        return { lignes: (tables[table] ?? []).map((l) => Object.fromEntries(options.colonnes.map((c) => [c, l[c] ?? null]))), tronque: false };
      },
    };
    const actions = { appelerActionMetier: async (action, champs) => { appels.push({ action, champs }); return { ok: true, article_reference_id: 'r9', agence_id: 'ag9' }; } };
    return { d: creerDonneesAppli({ client, actions }), lectures, appels };
  }
  test('V10 e-mail lu à part : colonne absente (base sans 021) → la liste se lit quand même, emailsLus faux ; Supabase : jamais demandé', async () => {
    const ok = fauxClient();
    const lu = await ok.d.lireFournisseurs();
    assert.equal(lu.emailsLus, true);
    assert.equal(lu.fournisseurs[0].email, 'compta@exemple.test');
    const absent = fauxClient({ emailAbsent: true });
    const lu2 = await absent.d.lireFournisseurs();
    assert.equal(lu2.fournisseurs.length, 1, 'pas d’erreur');
    assert.equal(lu2.emailsLus, false);
    assert.ok(!Object.hasOwn(lu2.fournisseurs[0], 'email'));
    const supa = fauxClient({ supabase: true });
    const lu3 = await supa.d.lireFournisseurs();
    assert.equal(lu3.emailsLus, false);
    assert.ok(!supa.lectures.some((l) => l.colonnes.includes('email')), 'Supabase : colonne jamais demandée');
    assert.equal(supa.d.peutModifierFiches(), false);
    assert.equal(ok.d.peutModifierFiches(), true);
  });
  test('V6 V7 V8 écritures : seulement ce qui a changé, actions de la porte ; articles de référence : corps identiques à ceux de l’écran Articles', async () => {
    const { d, appels } = fauxClient();
    const fo = { id: 'fo1', nom: 'Point Q', emailSaisi: null };
    assert.equal(await d.enregistrerFournisseur(fo, { nom: 'Point Q', email: '' }), false);
    assert.equal(await d.enregistrerFournisseur(fo, { nom: 'Point Q', email: 'compta@exemple.test' }), true);
    assert.equal(await d.enregistrerAgence({ id: 'ag1', siret: '50000000500008', nom_agence: 'Nord', ville: 'Valmoran' }, { nom_agence: 'Nord', ville: 'Valmoran', siret: '' }), false);
    await d.enregistrerAgence({ id: 'ag1', siret: null, nom_agence: 'Nord', ville: 'Valmoran' }, { nom_agence: 'Nord', ville: 'Valmoran', siret: '50000000500016' });
    await d.ajouterAgence('fo1', { nom_agence: 'Sud', ville: 'Valmoran', siret: '' });
    await d.creerReference(' Gravier  fin ', ' t ');
    await d.renommerReference('r1', ' Ciment  gris ');
    assert.deepEqual(appels, [
      { action: 'modifier_fournisseur', champs: { id: 'fo1', champs: { email: 'compta@exemple.test' } } },
      { action: 'modifier_agence', champs: { id: 'ag1', champs: { siret: '50000000500016' } } },
      { action: 'ajouter_agence', champs: { fournisseur_id: 'fo1', nom_agence: 'Sud', ville: 'Valmoran' } },
      { action: 'creer_article_reference', champs: { nom: 'Gravier fin', unite_reference: 't' } },
      { action: 'renommer_reference', champs: { article_reference_id: 'r1', nom: 'Ciment gris' } },
    ]);
    assert.deepEqual(await d.lireReferences(), [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac', actif: true }]);
  });
});

describe('A48 volet : un IBAN saisi à la main (028)', () => {
  test('A48-3 la fiche montre l’IBAN saisi « IBAN à vérifier », marqué saisi à la main, vérifiable sans facture ; sans IBAN en cours, rien à montrer', () => {
    const SAISI = 'FR7619901000010000000000113';
    const lu = { fournisseurs: [{ id: 'fo9', siren: '123456782', nom: 'Matériaux Essai' }], agences: [], ibans: [], faux: [], factures: [], saisis: [{ id: 's1', fournisseur_id: 'fo9', siren: '123456782', iban: SAISI, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z' }] };
    const [fo] = fournisseursDuVolet(lu);
    assert.equal(fo.montre.iban, SAISI);
    assert.equal(fo.montre.etat, 'a_verifier');
    assert.equal(fo.montre.saisi, true);
    const p = possibilites({ fournisseurId: 'fo9', iban: SAISI, etat: { etat: 'a_verifier' }, factureId: null, saisi: true });
    assert.equal(p.exact.ok, true);
    const [sans] = fournisseursDuVolet({ ...lu, saisis: [] });
    assert.equal(sans.montre, null);
    const [illisibles] = fournisseursDuVolet({ ...lu, saisis: null });
    assert.equal(illisibles.montre, null, 'IBAN saisis illisibles : rien d’inventé');
  });
});

// A78 (037, 30/11/2026) : « L'IBAN est exact » sur un IBAN vu seulement sur une facture refusée de ce fournisseur. Règles pures (gestes-iban.js) et fiche (ibansDuFournisseur).
describe('A78-6 IBAN vu seulement sur une facture refusée : règles pures', () => {
  const A = 'FR7630006000011234567890189';
  const cible = (o = {}) => ({ fournisseurId: 'fo1', nom: 'Fournisseur Exemple', siren: '500000005', iban: A, etat: { etat: 'a_verifier', code: 'a_verifier', raison: null },
    factureId: null, verificationId: null, facturesLues: true, saisi: false, surRefusee: true, fauxAilleurs: false, nomAilleurs: null, ...o });
  test('A78-6 le texte de Jérôme, mot pour mot ; « exact » cliquable avec cet avertissement, code facture_refusee', () => {
    assert.equal(AVERTISSEMENT_FACTURE_REFUSEE, 'Cet IBAN vient seulement d’une facture refusée. Tu l’as vérifié par téléphone auprès du fournisseur ?');
    assert.deepEqual(possibilites(cible()).exact, { ok: true, raison: null, avertissements: [AVERTISSEMENT_FACTURE_REFUSEE], alertes: ['facture_refusee'] });
    assert.deepEqual(possibilites(cible()).faux, { ok: true, raison: null });
  });
  test('A78-6 corps : sans clé facture_id, malgre_alerte vrai, raisons_alerte [facture_refusee] ; sans l’avertissement accepté : refusé avant l’envoi', () => {
    const corps = corpsExact(cible(), 'M. Martin au 04 00 00 00 00', { malgreAlerte: true });
    assert.equal('facture_id' in corps, false);
    assert.deepEqual(corps, { fournisseur_id: 'fo1', iban: A, moyen_verification: 'M. Martin au 04 00 00 00 00', malgre_alerte: true, raisons_alerte: ['facture_refusee'] });
    assert.throws(() => corpsExact(cible(), 'M. Martin au 04 00 00 00 00'), { message: MESSAGE_AVERTISSEMENT_NON_ACCEPTE });
  });
  test('A78-6 Supabase : rien ne change (grisé, même phrase qu’avant)', () => {
    assert.deepEqual(possibilites(cible(), { supabase: true }).exact, { ok: false, raison: RAISON_SANS_FACTURE });
  });
  test('A78-6 déjà vérifié pour un autre fournisseur (décision de Jérôme du 30/11) : cliquable, seconde confirmation avec les deux noms, codes verifie_ailleurs + facture_refusee', () => {
    const c = cible({ etat: { etat: 'suspect', code: 'verifie_ailleurs', raison: 'Cet IBAN est vérifié pour un autre fournisseur' }, nomAilleurs: 'Négoce Témoin' });
    const p = possibilites(c).exact;
    assert.deepEqual(p, { ok: true, raison: null, avertissements: [AVERTISSEMENT_FACTURE_REFUSEE], alertes: ['verifie_ailleurs', 'facture_refusee'],
      confirmationForte: 'Cet IBAN est déjà vérifié pour Négoce Témoin. Tu as vérifié par téléphone que Fournisseur Exemple utilise bien ce compte ?' });
    assert.ok(!/confirm/i.test(p.confirmationForte));
    assert.equal(confirmationAilleurs(null, null), 'Cet IBAN est déjà vérifié pour un autre fournisseur. Tu as vérifié par téléphone que ce fournisseur utilise bien ce compte ?');
    assert.deepEqual(corpsExact(c, 'IBAN suspect : Mme Durand', { malgreAlerte: true }).raisons_alerte, ['verifie_ailleurs', 'facture_refusee']);
    // Avec une facture utilisable : comme avant (A31), l'avertissement d'avant, pas de seconde confirmation.
    assert.deepEqual(possibilites({ ...c, factureId: 'fa1' }).exact, { ok: true, raison: null, avertissements: [AVERTISSEMENT_AILLEURS], alertes: ['verifie_ailleurs'] });
  });
  test('A78-6 déclaré faux pour un autre SIREN : les deux avertissements ; clé fausse : cle_fausse puis facture_refusee', () => {
    assert.deepEqual(possibilites(cible({ fauxAilleurs: true })).exact.alertes, ['faux_ailleurs', 'facture_refusee']);
    assert.deepEqual(possibilites(cible({ fauxAilleurs: true })).exact.avertissements, [AVERTISSEMENT_FAUX_AILLEURS, AVERTISSEMENT_FACTURE_REFUSEE]);
    const cle = possibilites(cible({ iban: 'FR7630006000011234567890188', etat: { etat: 'suspect', code: 'invalide', raison: 'x' } })).exact;
    assert.deepEqual([cle.ok, cle.alertes, cle.avertissements], [true, ['cle_fausse', 'facture_refusee'], [AVERTISSEMENT_CLE, AVERTISSEMENT_FACTURE_REFUSEE]]);
  });
  test('A78-6 surRefusee avec une facture utilisable, IBAN saisi, ou factures illisibles : rien ne change (pas d’avertissement A78) ; sans surRefusee : grisé comme avant', () => {
    assert.deepEqual(possibilites(cible({ factureId: 'fa1' })).exact, { ok: true, raison: null });
    assert.deepEqual(possibilites(cible({ saisi: true })).exact, { ok: true, raison: null });
    assert.deepEqual(possibilites(cible({ facturesLues: false })).exact, { ok: false, raison: RAISON_FACTURES_NON_LUES });
    assert.deepEqual(possibilites(cible({ surRefusee: false })).exact, { ok: false, raison: RAISON_SANS_FACTURE });
    assert.deepEqual(possibilites(cible({ fauxAilleurs: true, surRefusee: false, factureId: 'fa1' })).exact, { ok: true, raison: null }, 'fauxAilleurs ne joue que sur le chemin A78');
  });
  test('A78-6 fiche : ibansDuFournisseur pose surRefusee (vrai : seulement des factures refusées ; faux : une refusée + une non refusée ; faux : aucune facture), fauxAilleurs et nomAilleurs', () => {
    const fo = { siren: '500000005' };
    const fa = (o) => ({ fournisseur_siren: '500000005', iban_normalise: A, date_facture: '2026-11-20', ...o });
    const lire = (factures, o = {}) => ibansDuFournisseur(fo, { mesVerifs: [], mesFaux: [], mesFactures: factures, toutesVerifs: [], tousFaux: [], toutesFactures: factures, ...o })[0];
    assert.deepEqual(Object.fromEntries(['surRefusee', 'fauxAilleurs', 'nomAilleurs', 'factureId'].map((k) => [k, lire([fa({ id: 'r1', statut: 'refusee' })])[k]])),
      { surRefusee: true, fauxAilleurs: false, nomAilleurs: null, factureId: null });
    assert.equal(lire([fa({ id: 'r1', statut: 'refusee' }), fa({ id: 'v1', statut: 'a_valider' })]).surRefusee, false);
    assert.equal(ibansDuFournisseur(fo, { mesVerifs: [], mesFaux: [], mesFactures: [], toutesVerifs: [], tousFaux: [], toutesFactures: [], mesSaisis: [{ iban: A, saisi_le: '2026-11-20' }] })[0].surRefusee, false);
    const fauxAutre = { iban: A, siren: '600000006', fournisseur_id: 'autre', declare_le: '2026-11-01T10:00:00Z' };
    assert.equal(lire([fa({ id: 'r1', statut: 'refusee' })], { tousFaux: [fauxAutre] }).fauxAilleurs, true);
    assert.equal(lire([fa({ id: 'r1', statut: 'refusee' })], { tousFaux: [{ ...fauxAutre, siren: '500000005' }] }).fauxAilleurs, false, 'déclaré faux ici : IBAN faux, pas « faux ailleurs »');
    const verifAutre = { id: 'v9', fournisseur_id: 'autre', siren: '600000006', iban: A, confirme_le: '2026-11-02T10:00:00Z', revoque_le: null };
    const l = lire([fa({ id: 'r1', statut: 'refusee' })], { toutesVerifs: [verifAutre], nomsFournisseurs: [{ id: 'autre', siren: '600000006', nom: 'Négoce Témoin' }] });
    assert.deepEqual([l.code, l.nomAilleurs], ['verifie_ailleurs', 'Négoce Témoin']);
    assert.equal(nomVerifieAilleurs(A, '500000005', [verifAutre, { ...verifAutre, id: 'v8', revoque_le: '2026-11-03T10:00:00Z', nom: 'Ancien' }], () => 'Négoce Témoin'), 'Négoce Témoin');
  });
});
