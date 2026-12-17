// H1 (17/12/2026) : les MOTS de l'écran « Historique » de la Trésorerie (js/modules/tresorerie/logique-historique.js). Pur : aucun réseau, aucune horloge. Données inventées (« Société A », 100 €, exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  canalHistorique, quiHistorique, motsHistorique, montantSigne, surQuoi, texteRechercheHistorique, phraseDefaireHistorique, bulleNonDefaisableHistorique, refusDefaireHistorique,
  typesDe, FILTRES_HISTORIQUE, LOGICIEL, erreurHistorique, BULLES_HISTORIQUE, TYPES_CHANGEMENT,
} from '../js/modules/tresorerie/logique-historique.js';
import { resumeHistorique } from '../js/modules/tresorerie/logique-fenetres.js';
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
    assert.deepEqual(surQuoi({ objet: 'solde', montant: 100000 }), { nom: { texte: 'Solde de la banque' }, details: [{ texte: '1\u202f000,00 €' }], ouvrir: null });
    assert.deepEqual(surQuoi({ objet: 'societe', societe: 'Société A' }), { nom: { texte: 'Société A' }, details: [], ouvrir: null });
    assert.deepEqual(surQuoi({ objet: 'repetition', societe: 'Société A' }).ouvrir, null);
    assert.deepEqual(surQuoi({ objet: 'reglage' }), { nom: { texte: 'Réglage du tableau' }, details: [], ouvrir: null });
  });
  test('H1-12 la recherche lit la société, le numéro, la phrase et l\'adresse', () => {
    const t = texteRechercheHistorique(ligne());
    for (const mot of ['Société A', 'F-2026-100', 'Ligne créée', 'gestion@exemple.test']) assert.ok(t.includes(mot), mot);
  });
});

describe('H1-5 / H1-6 / H1-7 / H1-8 / H1-9 Défaire', () => {
  test('H1-8 la phrase de confirmation saute ce qui manque', () => {
    const regle = ligne({ action: 'regler', apres: { regle_le: '2026-12-17', moyen: 'virement' } });
    assert.equal(phraseDefaireHistorique(regle), `Défaire : ${resumeHistorique(regle)}, Société A, F-2026-100, -100,00 € ?`);
    assert.equal(phraseDefaireHistorique(ligne({ action: 'urgent', apres: { urgent: true }, numero: null, montant: null })), `Défaire : ${resumeHistorique({ action: 'urgent', apres: { urgent: true } })}, Société A ?`);
  });
  test('H1-6 / H1-7 les bulles de la dernière colonne (textes du dessin 3)', () => {
    assert.equal(bulleNonDefaisableHistorique(ligne({ raison: 'plus_recent', action: 'regler' })), 'Un changement plus récent existe sur cette ligne : défais-le d’abord.');
    assert.equal(bulleNonDefaisableHistorique(ligne()), 'Ce changement ne se défait pas d’ici. Pour enlever la ligne, ouvre-la et choisis « Retirer ».');
    assert.equal(bulleNonDefaisableHistorique(ligne({ action: 'decouper' })), 'Ce changement ne se défait pas d’ici. Pour changer les parts, ouvre la ligne et choisis « Redécouper le reste ».');
    assert.equal(bulleNonDefaisableHistorique(ligne({ action: 'solde', objet: 'solde' })), 'Ce changement ne se défait pas d’ici. Il se corrige dans son écran.');
    assert.equal(bulleNonDefaisableHistorique(ligne({ action: 'defaire' })), 'Ce changement ne se défait pas d’ici. Pour revenir en arrière, refais le geste depuis l’Échéancier.');
    assert.equal(bulleNonDefaisableHistorique(ligne({ action: 'date_lue', qui: 'base', par_ou: 'base' })), 'Ce changement ne se défait pas d’ici. Il a été fait par le logiciel.');
    assert.equal(bulleNonDefaisableHistorique(ligne({ action: 'relier' })), 'Ce changement ne se défait pas d’ici.');
    assert.equal(bulleNonDefaisableHistorique(ligne({ defaisable: true, raison: null })), null);
    assert.equal(bulleNonDefaisableHistorique(ligne({ defait: true, raison: 'deja_defait' })), null);
  });
  test('H1-9 le refus : « Rien n’a été défait. » + la raison de la porte', () => {
    assert.equal(refusDefaireHistorique({ code: 'refus', codeServeur: 'defaire_impossible', message: 'Ce changement ne peut pas être défait.' }), 'Rien n’a été défait. Ce changement ne peut pas être défait.');
    assert.equal(refusDefaireHistorique({ code: 'reseau' }), 'Rien n’a été défait. Réessaie dans un instant.');
    assert.equal(refusDefaireHistorique({ code: 'refus', codeServeur: 'tresorerie_droit_refuse', message: 'x' }), 'Cet écran est réservé aux personnes autorisées.');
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
