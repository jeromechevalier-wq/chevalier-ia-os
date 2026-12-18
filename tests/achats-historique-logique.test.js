// H2 (18/12/2026) : les mots de l'écran « Historique » des Achats (js/modules/achatsfactures/logique-historique.js), testés sans navigateur. Données INVENTÉES (Fournisseur A, FA-100, 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  motsHistorique, quiHistorique, surQuoi, montantAffiche, texteRechercheHistorique, phraseRemettreValeurLue, bulleNonDefaisableHistorique, refusDefaireHistorique, texteToastRejetAnnule,
  typesDe, FILTRES_HISTORIQUE_ACHATS, erreurHistorique, CHAMPS_FEMININS, BULLES_HISTORIQUE_ACHATS as B, TEXTES_HISTORIQUE_ACHATS as T, ACTION_HISTORIQUE_ACHATS, ROUTE_HISTORIQUE_ACHATS,
} from '../js/modules/achatsfactures/logique-historique.js';
import { ACTION_HISTORIQUE_ACHATS as ACTION_SERVEUR } from '../functions/src/base/historique-achats.js';
import { BULLE_NON_LU, BULLE_NON_CONSERVE, BULLE_AJOUTEE, CHAMPS_ENTETE, CHAMPS_LIGNE } from '../js/modules/achatsfactures/corrections-logique.js';
import { texteFinAnnulation } from '../js/modules/achatsfactures/fiche-rejetee-logique.js';
import * as G from '../js/os/historique-gabarit-logique.js';

const e = (sur = {}) => ({
  id: 'x', facture_trouvee: true, quand: '2026-12-18 10:00', qui: 'gestion@exemple.test', par_ou: 'ecran', source: 'decision', action: 'refuser', facture_id: 'f1', fournisseur: 'Fournisseur A', numero: 'FA-100', montant: 10000, avoir: false,
  champ: null, ligne_id: null, ligne_position: null, lot_id: null, valeur_lue: null, valeur: null, motif_type: null, motif: null, malgre_alerte: false, original_id: null, original_numero: null,
  question: null, niveau: null, bon_numero: null, reponse: null, chantier: null, categorie: null, parts: null, origine: null, defait: false, defaisable: false, raison: 'pas_ici', geste: null, ...sur,
});
const phrase = (sur) => motsHistorique(e(sur)).phrase;

describe('H2-3 les décisions', () => {
  test('H2-3 une facture rejetée : « Facture rejetée : <motif tel quel> » ; un doublon dont l\'original est connu ajoute son numéro', () => {
    assert.equal(phrase({ action: 'refuser', motif: 'Doublon : reçue deux fois' }), 'Facture rejetée : Doublon : reçue deux fois');
    assert.equal(phrase({ action: 'refuser', motif: 'Doublon', original_numero: 'FA-99' }), 'Facture rejetée : Doublon (original : facture FA-99)');
    assert.equal(phrase({ action: 'refuser', motif: 'Texte libre d\'un ancien refus' }), 'Facture rejetée : Texte libre d\'un ancien refus');
  });
  test('H2-3 « accepter » s\'écrit « Agence choisie » (jamais « acceptée ») ; malgré une alerte, avec son motif', () => {
    assert.equal(phrase({ action: 'accepter' }), 'Agence choisie');
    assert.equal(phrase({ action: 'accepter', malgre_alerte: true, motif: 'Fournisseur connu' }), 'Agence choisie malgré une alerte : Fournisseur connu');
  });
  test('H2-3 rouverte et rejet annulé : le motif ; sans motif, la phrase reste et la case motif dit « – ⓘ » (H2-15)', () => {
    assert.equal(phrase({ action: 'rouverte', motif: 'Erreur de lecture' }), 'Facture rouverte : Erreur de lecture');
    assert.equal(phrase({ action: 'rejet_annule', motif: 'Pas un doublon' }), 'Rejet annulé : Pas un doublon');
    const m = motsHistorique(e({ action: 'rouverte', motif: null }));
    assert.deepEqual([m.phrase, m.manque], ['Facture rouverte', { intro: ' : ', bulle: B.motif, nom: 'Motif' }]);
    assert.equal(B.motif, 'Aucun motif n’a été noté pour cette décision.');
  });
  test('H2-3 un changement défait est barré ; une action inconnue : « Modifiée »', () => {
    assert.equal(motsHistorique(e({ defait: true })).barre, true);
    assert.equal(motsHistorique(e()).barre, false);
    assert.equal(phrase({ action: 'inconnue' }), 'Modifiée');
  });
});

describe('H2-4 les corrections : les mots de l\'écran « Corrections »', () => {
  test('H2-4 « Total TTC corrigé : 205,00 € → 250,00 € » avec le libellé de la fiche', () => {
    assert.match(phrase({ action: 'correction', champ: 'montant_ttc', valeur_lue: '205', valeur: '250' }).replace(/\u202f|\u00a0/g, ' '), /^Total TTC corrigé : 205,00 € → 250,00 €$/);
  });
  test('H2-4 l\'accord : les champs féminins s\'écrivent « corrigée », une ligne dit sa position (« Ligne 3 · quantité corrigée : 2 → 3 »)', () => {
    assert.equal(phrase({ action: 'correction', champ: 'date_facture', valeur_lue: '2026-12-01', valeur: '2026-12-02' }), 'Date corrigée : 01/12/2026 → 02/12/2026');
    assert.equal(phrase({ action: 'correction', champ: 'ligne_quantite', ligne_id: 'L3', ligne_position: 3, valeur_lue: '2', valeur: '3' }), 'Ligne 3 · quantité corrigée : 2 → 3');
    assert.equal(phrase({ action: 'correction', champ: 'numero', valeur_lue: 'FA-1', valeur: 'FA-2' }), 'Numéro corrigé : FA-1 → FA-2');
    for (const c of CHAMPS_FEMININS) assert.ok(c in CHAMPS_ENTETE || c in CHAMPS_LIGNE, `${c} est un vrai champ`);
    assert.deepEqual([...CHAMPS_FEMININS].sort(), ['date_facture', 'ligne_designation', 'ligne_quantite', 'ligne_remise_pct', 'ligne_taux_tva', 'ligne_unite', 'montant_tva']);
  });
  test('H2-4 un champ effacé : « effacé » ; remis à la valeur lue ; ligne ajoutée à la main', () => {
    assert.equal(phrase({ action: 'correction', champ: 'numero', valeur_lue: 'FA-1', valeur: null }), 'Numéro corrigé : FA-1 → effacé');
    assert.equal(phrase({ action: 'retour_lue', champ: 'montant_ttc' }), 'Total TTC remis à la valeur lue');
    assert.equal(phrase({ action: 'ajout_ligne', champ: 'ligne_designation', ligne_id: 'L1', ligne_position: 4 }), 'Ligne ajoutée à la main');
  });
  test('H2-15 sans valeur lue : « valeur lue : – ⓘ » avec la bulle de l\'écran « Corrections » (non lu, non conservé avant, ligne ajoutée)', () => {
    const lue = (sur) => motsHistorique(e({ action: 'correction', champ: 'montant_ttc', valeur: '250', valeur_lue: null, ...sur })).manque;
    assert.deepEqual(lue({}), { intro: ' · valeur lue : ', bulle: BULLE_NON_LU, nom: 'Valeur lue' });
    assert.equal(lue({ par_ou: null }).bulle, BULLE_NON_CONSERVE);
    assert.equal(motsHistorique(e({ action: 'ajout_ligne', par_ou: 'ecran' })).manque, null);
    assert.equal(motsHistorique(e({ action: 'correction', champ: 'montant_ttc', valeur: '250', valeur_lue: '205' })).manque, null);
    assert.ok(BULLE_AJOUTEE && BULLE_NON_LU && BULLE_NON_CONSERVE);
  });
});

describe('H2-5 les affectations', () => {
  const aff = (sur) => phrase({ action: 'affecter', source: 'affectation', question: 'ou', ...sur });
  test('H2-5 « Où ? » : un chantier, le stock, aucun chantier, un partage', () => {
    assert.equal(aff({ reponse: 'chantier', chantier: 'Chantier 1' }), 'Affectée au chantier « Chantier 1 »');
    assert.equal(aff({ reponse: 'stock' }), 'Affectée au stock');
    assert.equal(aff({ reponse: 'aucun' }), 'Affectée à aucun chantier');
    assert.equal(aff({ reponse: 'partage', parts: 3 }), 'Partagée entre 3 chantiers');
  });
  test('H2-5 « Quoi ? » : la catégorie avec le mot de l\'écran des Achats ; suffixes bon, ligne, reprise du chantier ; reprises et remises à choisir', () => {
    assert.equal(aff({ question: 'quoi', reponse: 'categorie', categorie: 'materiaux' }), 'Catégorie : Matériaux');
    assert.equal(aff({ reponse: 'chantier', chantier: 'Chantier 1', niveau: 'bon', bon_numero: 'BL-7' }), 'Affectée au chantier « Chantier 1 » (bon BL-7)');
    assert.equal(aff({ reponse: 'stock', niveau: 'ligne', ligne_position: 2 }), 'Affectée au stock (ligne 2)');
    assert.equal(aff({ reponse: 'aucun', origine: 'cadre_chantier' }), 'Affectée à aucun chantier (reprise du chantier de la fiche)');
    assert.equal(aff({ reponse: 'comme_au_dessus', niveau: 'ligne', ligne_position: 3 }), 'Reprend l’affectation du dessus (ligne 3)');
    assert.equal(aff({ reponse: 'a_choisir' }), 'Remise à choisir');
  });
});

describe('H2-6 qui, sur quoi, montants', () => {
  test('H2-6 qui : l\'adresse e-mail et le canal ; le logiciel : pas de personne (l\'écran dit « – ⓘ »)', () => {
    assert.deepEqual(quiHistorique(e()), { personne: 'gestion@exemple.test', canal: 'Appli' });
    assert.deepEqual(quiHistorique(e({ qui: 'base', par_ou: 'base' })), { personne: null, canal: 'Automatique' });
    assert.equal(quiHistorique(e({ par_ou: 'assistant:claude' })).canal, 'Assistant');
    assert.equal(quiHistorique(e({ par_ou: 'migration', qui: 'migration' })).canal, 'Installation');
  });
  test('H2-6 le montant : « 250,00 € » ; un avoir « -100,00 € » avec le trait court U+002D (jamais le vrai signe moins) ; zéro sans signe', () => {
    const norm = (t) => t.replace(/[\u202f\u00a0]/g, ' ');
    assert.equal(norm(montantAffiche(e({ montant: 25000 }))), '250,00 €');
    const avoir = montantAffiche(e({ montant: 10000, avoir: true }));
    assert.equal(norm(avoir), '-100,00 €');
    assert.equal(avoir.charCodeAt(0), 0x2d, 'le trait court U+002D');
    assert.ok(!avoir.includes('\u2212'));
    assert.equal(norm(montantAffiche(e({ montant: 0, avoir: true }))), '0,00 €');
    assert.equal(montantAffiche(e({ montant: null })), null);
  });
  test('H2-6 sur quoi : le vrai nom du fournisseur en lien vers la fiche, dessous « numéro · montant »', () => {
    const s = surQuoi(e({ montant: 25000 }));
    assert.deepEqual([s.nom, s.ouvrir, s.details.length], [{ texte: 'Fournisseur A' }, 'facture', 2]);
    assert.deepEqual(s.details[0], { texte: 'FA-100' });
    assert.match(s.details[1].texte, /^250,00/);
  });
  test('H2-6 la recherche lit fournisseur, numéro, phrase, adresse e-mail et chantier', () => {
    const t = texteRechercheHistorique(e({ action: 'affecter', question: 'ou', reponse: 'chantier', chantier: 'Chantier 1' }));
    for (const x of ['Fournisseur A', 'FA-100', 'Affectée au chantier', 'gestion@exemple.test', 'Chantier 1']) assert.ok(t.includes(x), x);
  });
});

describe('H2-15 données manquantes : « – » + ⓘ, la ligne reste', () => {
  test('H2-15 fournisseur, numéro, montant manquants : la bulle « La facture n\'a pas pu être lue… », la ligne reste ; chantier introuvable', () => {
    const s = surQuoi(e({ fournisseur: null, numero: null, montant: null, facture_id: 'f1', action: 'accepter' }));
    assert.equal(s.nom.manque, 'La facture n’a pas pu être lue. À compléter dans la fiche de la facture.') ;
    assert.ok(s.details.every((d) => d.manque === B.facture));
    assert.equal(s.ouvrir, 'facture', 'la facture existe : le nom reste un lien vers sa fiche');
    const seul = surQuoi(e({ numero: null, fournisseur: 'Fournisseur A', montant: 100 }));
    assert.deepEqual([seul.nom, seul.details[0].manque, seul.details[0].nom], [{ texte: 'Fournisseur A' }, B.facture, 'Numéro']);
    const ch = surQuoi(e({ action: 'affecter', question: 'ou', reponse: 'chantier', chantier: null }));
    assert.equal(ch.details.at(-1).manque, 'Chantier introuvable : il a peut-être été retiré.');
  });
  test('H2-15 la facture n\'est plus lisible : nom « – ⓘ » « La facture de ce changement n\'a pas été retrouvée. », pas de lien', () => {
    const s = surQuoi(e({ facture_id: null, facture_trouvee: false, fournisseur: null, numero: null, montant: null }));
    assert.deepEqual([s.nom.manque, s.ouvrir, s.details], ['La facture de ce changement n’a pas été retrouvée.', null, []]);
    assert.equal(surQuoi(e({ facture_id: 'f9', facture_trouvee: false, fournisseur: null, numero: null, montant: null })).nom.manque, B.factureIntrouvable);
  });
});

describe('H2-7 « Défaire » : les bulles du ⓘ viennent du serveur', () => {
  test('H2-7 se défait ou est défait : pas de bulle', () => {
    assert.equal(bulleNonDefaisableHistorique(e({ defaisable: true, raison: null })), null);
    assert.equal(bulleNonDefaisableHistorique(e({ defait: true, raison: 'deja_defait' })), null);
  });
  test('H2-7 `remplacee` : la correction plus récente ; `pas_ici` + la suite selon l\'action', () => {
    assert.equal(bulleNonDefaisableHistorique(e({ action: 'correction', raison: 'remplacee' })), 'Une correction plus récente a remplacé celle-ci sur le même champ.');
    const ici = 'Ce changement ne se défait pas d’ici.';
    const b = (action, sur) => bulleNonDefaisableHistorique(e({ action, raison: 'pas_ici', ...sur }));
    assert.equal(b('accepter'), `${ici} Pour revenir en arrière, rouvre la facture dans sa fiche.`);
    assert.equal(b('rouverte'), `${ici} Pour décider à nouveau, ouvre la facture dans sa fiche.`);
    assert.equal(b('rejet_annule'), `${ici} Pour rejeter à nouveau, ouvre la facture dans sa fiche.`);
    assert.equal(b('affecter'), `${ici} Pour changer l’affectation, ouvre la facture, étape « Chantiers ».`);
    assert.equal(b('retour_lue'), `${ici} Pour corriger à nouveau, ouvre la facture dans sa fiche.`);
    assert.equal(b('ajout_ligne'), `${ici} Pour corriger à nouveau, ouvre la facture dans sa fiche.`);
    assert.equal(b('refuser', { par_ou: 'base' }), `${ici} Il a été fait par le logiciel.`);
    assert.equal(b('refuser'), ici);
  });
  test('H2-7 les raisons de la Trésorerie (`plus_recent`) ne sont jamais écrites pour les Achats', () => {
    const source = readFileSync(new URL('../js/modules/achatsfactures/logique-historique.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /plus_recent|défais-le d’abord/);
  });
});

describe('H2-8 à H2-10 les fenêtres de « Défaire »', () => {
  test('H2-9 la confirmation dit la valeur lue remise ; « aucune valeur lue » sans valeur ; « Cette ligne seulement. » dans un lot', () => {
    const n = (t) => t.replace(/[\u202f\u00a0]/g, ' ');
    assert.equal(n(phraseRemettreValeurLue(e({ action: 'correction', champ: 'montant_ttc', valeur_lue: '205', valeur: '250' }))),
      'Remettre la valeur lue : Total TTC, Fournisseur A, FA-100 ? La valeur lue sur la facture (205,00 €) sera remise ; la correction reste dans l’historique.');
    assert.match(phraseRemettreValeurLue(e({ action: 'correction', champ: 'numero', valeur_lue: null })), /\(aucune valeur lue\)/);
    assert.match(phraseRemettreValeurLue(e({ action: 'correction', champ: 'ligne_quantite', ligne_id: 'L1', ligne_position: 2, valeur_lue: '2', lot_id: 'LOT' })), /Ligne 2 · quantité, Fournisseur A, FA-100 \? .* Cette ligne seulement\.$/);
    assert.equal(T.titreRemettre, 'Remettre la valeur lue ?');
  });
  test('H2-10 le refus : « Rien n\'a été défait. » + la raison de la porte, sinon « Réessaie dans un instant. »', () => {
    assert.equal(refusDefaireHistorique({ code: 'refus', message: 'La facture a changé : recharge la page.' }), 'Rien n’a été défait. La facture a changé : recharge la page.');
    assert.equal(refusDefaireHistorique({ code: 'defaire_impossible', message: 'Cette correction a déjà été remplacée.' }), 'Rien n’a été défait. Cette correction a déjà été remplacée.');
    assert.equal(refusDefaireHistorique(new Error('boum')), 'Rien n’a été défait. Réessaie dans un instant.');
    assert.equal(refusDefaireHistorique({ code: 'reseau', message: 'Connexion impossible' }), 'Rien n’a été défait. Réessaie dans un instant.');
  });
  test('H2-8 le toast d\'une annulation de rejet : « Rejet annulé » sans raison (jamais « À traiter » à tort), la phrase de la porte avec une raison', () => {
    assert.equal(texteToastRejetAnnule({ retour: 'acceptee', raison: null }, texteFinAnnulation), 'Rejet annulé');
    assert.equal(texteToastRejetAnnule(null, texteFinAnnulation), 'Rejet annulé');
    assert.match(texteToastRejetAnnule({ retour: 'a_traiter', raison: 'agence_disparue' }, texteFinAnnulation), /^Rejet annulé : /);
  });
});

describe('H2-13 filtres', () => {
  test('H2-13 « Type de changement » : décisions, corrections, chantiers et catégories, automatique (canal Automatique ou Installation, quelle que soit l\'action)', () => {
    const [types] = FILTRES_HISTORIQUE_ACHATS;
    assert.deepEqual(types.options().map((o) => o.libelle), ['Décisions', 'Corrections', 'Chantiers et catégories', 'Automatique']);
    assert.deepEqual(typesDe(e({ action: 'rouverte' })), ['decisions']);
    assert.deepEqual(typesDe(e({ action: 'retour_lue' })), ['corrections']);
    assert.deepEqual(typesDe(e({ action: 'affecter' })), ['affectations']);
    assert.deepEqual(typesDe(e({ action: 'correction', par_ou: 'base' })), ['corrections', 'automatique']);
    assert.deepEqual(typesDe(e({ action: 'accepter', par_ou: 'migration' })), ['decisions', 'automatique']);
  });
  test('H2-13 « Qui » : les adresses chargées, triées, plus « Le logiciel »', () => {
    const qui = FILTRES_HISTORIQUE_ACHATS[1];
    const opt = qui.options([e({ qui: 'b@exemple.test' }), e({ qui: 'a@exemple.test' }), e({ qui: 'a@exemple.test' }), e({ qui: 'base', par_ou: 'base' })]);
    assert.deepEqual(opt.map((o) => o.libelle), ['a@exemple.test', 'b@exemple.test', 'Le logiciel']);
    assert.equal(qui.garde(e({ qui: 'base', par_ou: 'base' }), [opt.at(-1).valeur]), true);
    assert.equal(qui.garde(e({ qui: 'a@exemple.test' }), ['b@exemple.test']), false);
  });
});

describe('H2-27 erreurs de lecture', () => {
  test('H2-27 porte absente (404 action_inconnue) : le texte « pas encore installé », sans « Réessayer »', () => {
    assert.deepEqual(erreurHistorique({ statut: 404, codeServeur: 'action_inconnue' }), { texte: 'L’historique n’est pas encore installé sur le serveur de cette maison : il arrivera avec la prochaine mise à jour.', reessayer: false, acces: false });
    assert.equal(erreurHistorique({ statut: 500, codeServeur: 'erreur_base' }), null, 'une autre panne : le texte du gabarit avec « Réessayer »');
    assert.equal(erreurHistorique({ statut: 401 }).acces, true);
  });
  test('H2-18 l\'action et la route de l\'écran sont celles de la porte', () => {
    assert.equal(ACTION_HISTORIQUE_ACHATS, ACTION_SERVEUR);
    assert.equal(ROUTE_HISTORIQUE_ACHATS, 'achatsfactures/historique');
  });
});

describe('H2-11 et H2-25 gabarit : périodes, canal, jour du serveur', () => {
  test('H2-11 92 jours acceptés, 93 refusés ; le texte d\'aide dit « 92 jours d\'écart au plus »', () => {
    assert.equal(G.plageValide('2026-09-17', '2026-12-18'), true);
    assert.equal(G.plageValide('2026-09-16', '2026-12-18'), false);
    const gabarit = readFileSync(new URL('../js/os/historique-gabarit.js', import.meta.url), 'utf8');
    assert.match(gabarit, /datesInvalides: `Choisis une date « Du » puis une date « Au » \(\$\{G\.JOURS_MAX_HISTORIQUE\} jours d’écart au plus\)\.`/);
  });
  test('H2-11 une période gardée en mémoire qui dépasse 92 jours est ignorée (douze_mois, annee) ; les autres sont permises', () => {
    assert.equal(G.periodeGardeePermise('douze_mois'), false);
    assert.equal(G.periodeGardeePermise('annee'), false);
    for (const c of ['aujourdhui', 'hier', 'semaine', 'mois']) assert.equal(G.periodeGardeePermise(c), true, c);
  });
  test('H2-25 le jour du serveur → midi local de ce jour (à l\'abri des changements d\'heure) ; une date illisible : null', () => {
    const d = G.dateDuJour('2026-03-29');
    assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2026, 2, 29, 12]);
    assert.equal(G.dateDuJour('18/12/2026'), null);
    assert.equal(G.dateDuJour(undefined), null);
  });
});

describe('H2-26 aucun mot retiré le 12/12, aucun prénom, aucune règle pour le téléphone dans les fichiers neufs', () => {
  const racine = new URL('..', import.meta.url);
  const neufs = ['js/modules/achatsfactures/logique-historique.js', 'js/modules/achatsfactures/ecran-historique.js', 'js/modules/achatsfactures/etat-historique.js', 'functions/src/base/historique-achats.js', 'functions/src/base/historique-commun.js', 'outils/base/migrations/124_historique_index.sql'];
  test('H2-26 les mots retirés (même expression que tests/achatsfactures-rejet.test.js)', () => {
    const motsRetires = /\b(Accepter|accept[ée]e?s?|Refuser|refus[ée]e?s?|Archives?|Kanban|à valider)\b/i;
    for (const f of neufs) {
      const texte = readFileSync(new URL(f, racine), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      // Les valeurs techniques de la base (`accepter`, `refuser`, `refus`) restent écrites : seuls les MOTS affichés à l'écran sont interdits (dans une chaîne entre guillemets)
      const chaines = [...texte.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]).filter((c) => /\s/.test(c) && !/^(select|with|begin|from|case)/i.test(c));
      for (const c of chaines) assert.doesNotMatch(c, motsRetires, `${f} : « ${c} »`);
    }
  });
  test('H2-26 aucune règle CSS ni requête de média pour le téléphone dans les fichiers neufs ; aucun prénom', () => {
    for (const f of neufs) {
      const t = readFileSync(new URL(f, racine), 'utf8');
      assert.doesNotMatch(t, /@media|telephone|téléphone|mobile/i, f);
      if (f.startsWith('js/')) assert.doesNotMatch(t, /\b(Jérôme|Ingrid|Sandrine|Charles|Audrey)\b/, f);   // aucun prénom dans ce que l'application affiche (fichiers d'écran)
    }
    assert.ok(readdirSync(new URL('tests', racine)).length > 0);
  });
});
