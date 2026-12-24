// H1 (17/12/2026) : les MOTS de l'écran « Historique » de la Trésorerie (js/modules/tresorerie/logique-historique.js). Pur : aucun réseau, aucune horloge. Données inventées (« Société A », 100 €, exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canalHistorique, quiHistorique, motsHistorique, montantSigne, surQuoi, texteRechercheHistorique,
  typesDe, FILTRES_HISTORIQUE, LOGICIEL, erreurHistorique, BULLES_HISTORIQUE, TYPES_CHANGEMENT,
} from '../js/modules/tresorerie/logique-historique.js';
import { resumeHistorique } from '../js/modules/tresorerie/logique-fenetres.js';
import * as LH from '../js/modules/tresorerie/logique-historique.js';
import { readFileSync } from 'node:fs';
import { messageErreur } from '../js/modules/tresorerie/logique.js';

const ligne = (sur = {}) => ({
  id: 'h1', ordre: '1', quand: '2026-12-17 16:05', qui: 'gestion@exemple.test', par_ou: 'ecran', action: 'creer_ligne', avant: null, apres: null, objet: 'ligne',
  societe: 'Société A', numero: 'F-2026-100', montant: 10000, signe: -1, origine: 'saisie', retiree: false, echeance_ouvrir: 'e1', defait: false, defaisable: false, raison: 'pas_ici', defait_de: null, ...sur,
});

describe('H1-4 Qui : l\'adresse et le canal', () => {
  test('H1-4 canal : Appli, Assistant, Automatique, Installation, sinon rien', () => {
    assert.equal(canalHistorique('ecran'), 'Appli');
    assert.equal(canalHistorique('assistant'), 'Assistant');
    assert.equal(canalHistorique('base'), 'Automatique');
    assert.equal(canalHistorique('robot:echeances'), 'Automatique');
    assert.equal(canalHistorique('n8n'), 'Automatique');
    assert.equal(canalHistorique('migration'), 'Installation');
    assert.equal(canalHistorique(''), null);
    assert.equal(canalHistorique(null), null);
  });
  test('H1-15 un geste du logiciel n\'a pas de personne (l\'écran montre « – » + ⓘ)', () => {
    assert.deepEqual(quiHistorique(ligne()), { personne: 'gestion@exemple.test', canal: 'Appli' });
    assert.deepEqual(quiHistorique(ligne({ qui: 'base', par_ou: 'base' })), { personne: null, canal: 'Automatique' });
  });
});

describe('H1-4 la phrase est celle de la fenêtre « Modifier une facture »', () => {
  test('H1-4 même phrase que resumeHistorique pour chaque geste', () => {
    for (const x of [ligne(), ligne({ action: 'regler', apres: { regle_le: '2026-12-17', moyen: 'virement' } }), ligne({ action: 'urgent', apres: { urgent: true } }), ligne({ action: 'inconnue' })]) {
      assert.equal(motsHistorique(x).phrase, resumeHistorique(x));
    }
    assert.equal(motsHistorique(ligne({ action: 'inconnue' })).phrase, 'Modifiée');
  });
  test('H1-8 « Défait : … » dit ce qui a été défait ; un changement défait est barré', () => {
    assert.equal(motsHistorique(ligne({ action: 'defaire', defait_de: { action: 'urgent', avant: { urgent: false }, apres: { urgent: true } } })).phrase, `Défait : ${resumeHistorique({ action: 'urgent', apres: { urgent: true } })}`);
    assert.equal(motsHistorique(ligne({ action: 'defaire' })).phrase, resumeHistorique({ action: 'defaire' }));
    assert.equal(motsHistorique(ligne({ defait: true })).barre, true);
    assert.equal(motsHistorique(ligne()).barre, false);
  });
  test('H1-4 deux phrases neuves (entrées sans ligne) : solde et date de départ', () => {
    assert.equal(resumeHistorique({ action: 'solde', apres: { date_solde: '2026-12-17' } }), 'Solde de la banque saisi au 17/12');
    assert.equal(resumeHistorique({ action: 'regler_depart', apres: { depart_le: '2026-12-01' } }), 'Date de départ du tableau : 01/12');
  });
});

describe('H1-3 / H1-15 Sur quoi', () => {
  test('H1-3 une ligne de 100 € : « Société A », « F-2026-100 · -100,00 € », ouvre la ligne', () => {
    assert.deepEqual(surQuoi(ligne()), { nom: { texte: 'Société A' }, details: [{ texte: 'F-2026-100' }, { texte: '-100,00 €' }], ouvrir: 'ligne' });
    assert.equal(montantSigne({ montant: 10000, signe: 1 }), '+100,00 €');
    assert.equal(montantSigne({ montant: null, signe: 1 }), null);
  });
  test('H1-17 une ligne retirée ouvre « Lignes retirées » ; sans échéance : pas de clic', () => {
    assert.equal(surQuoi(ligne({ retiree: true })).ouvrir, 'retirees');
    assert.equal(surQuoi(ligne({ echeance_ouvrir: null })).ouvrir, null);
  });
  test('H1-15 valeurs manquantes : la bonne bulle, la ligne reste', () => {
    const sansNumero = surQuoi(ligne({ numero: null }));
    assert.deepEqual(sansNumero.details[0], { manque: 'Aucun numéro de facture n’a été saisi sur cette ligne.', nom: 'N° de facture' });
    const achats = surQuoi(ligne({ origine: 'achats', numero: null, montant: null, societe: 'Société A' }));
    assert.equal(achats.details[0].manque, 'La facture n’a pas pu être lue. À compléter dans les Achats.');
    assert.equal(achats.details[1].manque, BULLES_HISTORIQUE.nonLue);
    assert.equal(surQuoi(ligne({ montant: null })).details[1].manque, 'Le montant n’est pas encore connu : il est à confirmer sur la ligne.');
    assert.equal(surQuoi(ligne({ societe: null })).nom.manque, 'Société non renseignée.');
    assert.equal(surQuoi(ligne({ origine: null, societe: null, numero: null, montant: null })).nom.manque, 'La ligne de ce changement n’a pas été retrouvée.');
    // Une facture des Achats non lue (ni société, ni numéro, ni montant) : la bulle « nonLue » partout, jamais « ligne introuvable » (relecture Opus du 17/12).
    const nonLue = surQuoi(ligne({ origine: 'achats', societe: null, numero: null, montant: null }));
    assert.deepEqual([nonLue.nom.manque, nonLue.details[0].manque, nonLue.details[1].manque], [BULLES_HISTORIQUE.nonLue, BULLES_HISTORIQUE.nonLue, BULLES_HISTORIQUE.nonLue]);
    // Une ligne saisie dont tout manque : les bulles de chaque case, pas « introuvable ».
    assert.equal(surQuoi(ligne({ societe: null, numero: null, montant: null })).nom.manque, 'Société non renseignée.');
  });
  test('H1-4 solde, société, dépense qui revient, réglage', () => {
    assert.deepEqual(surQuoi({ objet: 'solde', montant: 100000 }), { nom: { texte: 'Solde de la banque' }, details: [{ texte: '1\u00a0000,00 €' }], ouvrir: null });
    assert.deepEqual(surQuoi({ objet: 'societe', societe: 'Société A' }), { nom: { texte: 'Société A' }, details: [], ouvrir: null });
    assert.deepEqual(surQuoi({ objet: 'repetition', societe: 'Société A' }).ouvrir, null);
    assert.deepEqual(surQuoi({ objet: 'reglage' }), { nom: { texte: 'Réglage du tableau' }, details: [], ouvrir: null });
  });
  test('H1-12 la recherche lit la société, le numéro, la phrase et l\'adresse', () => {
    const t = texteRechercheHistorique(ligne());
    for (const mot of ['Société A', 'F-2026-100', 'Ligne créée', 'gestion@exemple.test']) assert.ok(t.includes(mot), mot);
  });
});

// 22/12/2026 (décision du propriétaire : « l'historique montre ce qui s'est passé ») : plus de « Défaire » dans l'historique de la Trésorerie. Les anciens tests H1-5 à H1-9
// (phrase de confirmation, bulles du ⓘ de la colonne « Défaire », refus « Rien n'a été défait ») sont remplacés par ceux-ci ; la porte tresorerie_defaire reste testée côté serveur.
describe('H5 aucun texte de l\'historique de la Trésorerie ne promet un « Défaire »', () => {
  test('H5 les fonctions de « Défaire » n\'existent plus ; aucune bulle ne dit « défais-le » ni « ne se défait pas d\'ici »', () => {
    for (const nom of ['phraseDefaireHistorique', 'bulleNonDefaisableHistorique', 'refusDefaireHistorique']) assert.equal(LH[nom], undefined, nom);
    for (const texte of Object.values(BULLES_HISTORIQUE)) assert.doesNotMatch(String(texte), /d[ée]fai|d[ée]fais/i, texte);
  });
  test('H5 l\'écran Historique et la fenêtre d\'une ligne n\'appellent plus la porte de « Défaire »', () => {
    for (const f of ['../js/modules/tresorerie/ecran-historique.js', '../js/modules/tresorerie/fenetres.js', '../js/modules/tresorerie/donnees.js', '../js/modules/tresorerie/logique-fenetres.js']) {
      const source = readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      assert.doesNotMatch(source, /tresorerie_defaire|donnees\.defaire|data-role="defaire"|role: 'defaire'|undo-2/, f);
    }
  });
  test('H4 un changement défait reste dans l\'historique : barré, et la ligne « Défait : … » dit ce qui a été défait', () => {
    assert.equal(motsHistorique(ligne({ defait: true })).barre, true);
    assert.equal(motsHistorique(ligne({ action: 'defaire', defait_de: { action: 'urgent', avant: { urgent: false }, apres: { urgent: true } } })).phrase.startsWith('Défait : '), true);
  });
});

describe('H1-13 filtres : « Type de changement » et « Qui »', () => {
  test('H1-13 chaque entrée a au moins un type ; une action inconnue va dans « Autres » ; un geste du logiciel est aussi « Automatique »', () => {
    assert.deepEqual(typesDe(ligne()), ['ajouts']);
    assert.deepEqual(typesDe(ligne({ action: 'solde' })), ['autres']);
    assert.deepEqual(typesDe(ligne({ action: 'action_future' })), ['autres']);
    assert.deepEqual(typesDe(ligne({ action: 'date_lue', par_ou: 'base', qui: 'base' })), ['dates', 'automatique']);
    assert.equal(TYPES_CHANGEMENT.length, 8);
  });
  test('H1-13 « Qui » : les adresses chargées, triées, plus « Le logiciel »', () => {
    const [, qui] = FILTRES_HISTORIQUE;
    const entrees = [ligne({ qui: 'direction@exemple.test' }), ligne(), ligne({ qui: 'base', par_ou: 'base' })];
    assert.deepEqual(qui.options(entrees).map((o) => o.libelle), ['direction@exemple.test', 'gestion@exemple.test', 'Le logiciel']);
    assert.equal(qui.garde(ligne({ qui: 'base', par_ou: 'base' }), [LOGICIEL]), true);
    assert.equal(qui.garde(ligne(), [LOGICIEL]), false);
  });
});

describe('H1-16 / H1-23 erreurs de lecture', () => {
  test('H1-23 porte absente (404 action_inconnue) : texte « pas encore installé », sans « Réessayer »', () => {
    const r = erreurHistorique({ code: 'refus', statut: 404, codeServeur: 'action_inconnue', message: 'x' }, messageErreur);
    assert.deepEqual(r, { texte: 'L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.', reessayer: false, acces: false });
  });
  test('H1-16 reconnexion → écran d\'accès ; droits refusés → texte connu sans « Réessayer » ; panne réseau → texte du gabarit (null)', () => {
    assert.equal(erreurHistorique({ code: 'reconnexion', statut: 401 }, messageErreur).acces, true);
    const droits = erreurHistorique({ code: 'refus', statut: 403, codeServeur: 'tresorerie_droit_refuse', message: 'x' }, messageErreur);
    assert.equal(droits.reessayer, false);
    assert.ok(droits.texte.length > 0);
    assert.equal(erreurHistorique({ code: 'reseau', message: 'Failed to fetch' }, messageErreur), null);
  });
});

describe('T60 (199) le montant payé dans l\'historique', () => {
  const plat = (s) => s.replace(/[\u202f\u00a0]/g, ' ');
  test('C13 « Marquée payée » dit le montant quand il est noté ; sinon la phrase d\'avant', () => {
    assert.equal(plat(resumeHistorique({ action: 'regler', apres: { regle_le: '2026-12-10', moyen: null, montant_regle: 1200 } })), 'Marquée payée le 10/12/26 : 1 200,00 €');
    assert.equal(resumeHistorique({ action: 'regler', apres: { regle_le: '2026-12-10' } }), 'Marquée payée le 10/12/26');
  });
  test('C13 « Montant payé noté » : type Paiements et Automatique ; « corrigée après » se trouve par la recherche', () => {
    const e = ligne({ action: 'figer_montant', qui: 'robot:routine', par_ou: 'robot:routine', apres: { montant_regle: 1100, avoir_regle: false, corrigee_apres: true } });
    assert.equal(plat(motsHistorique(e).phrase), 'Montant payé noté : 1 100,00 € ⚠ facture corrigée après le paiement');
    assert.deepEqual(typesDe(e), ['paiements', 'automatique']);
    assert.ok(texteRechercheHistorique(e).includes('corrigée après'));
    assert.ok(!texteRechercheHistorique({ ...e, apres: { montant_regle: 1100, corrigee_apres: false } }).includes('corrigée après'));
  });
});
