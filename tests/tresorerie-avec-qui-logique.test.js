// Module Trésorerie, D2b (19/12/2026) : la logique pure de la case « Bénéficiaire / Payeur » (js/modules/tresorerie/logique-avec-qui.js), les textes, la bulle « saisi à la main » et le verrou du
// client du répertoire. Aucun réseau, aucune horloge. Tests TM.<n>. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ajoutPret, classerEchecAjout, corpsAjout, creationComplete, dateReelle, etiquetteParDefaut, ligneCreerVisible, ligneDeFiche, libelleAvecQui, pastillesDe, rangerChoix, texteAffiner, NOM_MAX,
} from '../js/modules/tresorerie/logique-avec-qui.js';
import { ACTIONS_AVEC_QUI, creerDonneesAvecQui } from '../js/modules/tresorerie/donnees-avec-qui.js';
import { actionsPossibles, gestesBarres, phraseConfirmation, TEXTES_AJOUT } from '../js/modules/tresorerie/logique-fenetres.js';
import { BULLES, bulleManquante, estMouvementSaisi } from '../js/modules/tresorerie/logique.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const et = (code, nom, couleur = '#8a9bb4') => ({ id: `et-${code}`, nom, couleur, code });
const REPONSE = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Fournisseur Essai A' }],
  organisations: [{ id: 'o2', nom: 'Zeta Essai', etiquettes: [et('tiers', 'Tiers'), et('client', 'Client'), et('tva', 'TVA')] }, { id: 'o1', nom: 'Alpha Essai', etiquettes: [] }],
  personnes: [{ id: 'p1', nom: 'Beta Essai', organisation: { id: 'o1', nom: 'Alpha Essai', archivee: false }, etiquettes: [et('salarie', 'Salarié')] }, { id: 'p2', nom: 'alpha essai', organisation: null, etiquettes: [] }],
  etiquettes: [et('tiers', 'Tiers'), et('client', 'Client')], plus: { fournisseurs: false, organisations: false, personnes: true },
});

describe('TM.1 la liste rangée', () => {
  test('TM.1 fournisseurs d\'abord, puis UN groupe de fiches (personnes et organisations mêlées) par nom simplifié, puis genre, puis identifiant', () => {
    const r = rangerChoix(REPONSE());
    assert.deepEqual(r.fournisseurs.map((l) => l.nom), ['Fournisseur Essai A']);
    assert.deepEqual(r.fiches.map((l) => `${l.genre}:${l.id}`), ['organisation:o1', 'personne:p2', 'personne:p1', 'organisation:o2']);   // « Alpha » ×2 (organisation avant personne), « Beta », « Zeta »
    assert.equal(r.plus.fiches, true);
    assert.equal(r.plus.fournisseurs, false);
  });
  test('TM.1 le survol : « Personne de <organisation> », « Organisation », « Personne », « Fournisseur des Achats »', () => {
    const r = rangerChoix(REPONSE());
    assert.equal(r.fiches.find((l) => l.id === 'p1').survol, 'Personne de Alpha Essai');
    assert.equal(r.fiches.find((l) => l.id === 'p2').survol, 'Personne');
    assert.equal(r.fiches.find((l) => l.id === 'o1').survol, 'Organisation');
    assert.equal(r.fournisseurs[0].survol, 'Fournisseur des Achats');
  });
  test('TM.1 une réponse illisible rend des listes vides, sans exception', () => {
    for (const x of [null, undefined, 3, 'x', {}, { fournisseurs: 'x', personnes: [null, { id: 3 }] }]) {
      const r = rangerChoix(x);
      assert.deepEqual([r.fournisseurs, r.fiches, r.etiquettes], [[], [], []]);
    }
  });
});

describe('TM.2 pastilles, « + Créer », étiquette proposée', () => {
  test('TM.2 deux pastilles au plus, puis « +N »', () => {
    const o = rangerChoix(REPONSE()).fiches.find((l) => l.id === 'o2');
    const p = pastillesDe(o.etiquettes);
    assert.equal(p.visibles.length, 2);
    assert.equal(p.reste, 1);
    assert.deepEqual(pastillesDe([]), { visibles: [], reste: 0 });
  });
  test('TM.2 « + Créer » : texte non vide et aucune ligne du même nom (simplifié) ; jamais pour un texte vide', () => {
    const r = rangerChoix(REPONSE());
    assert.equal(ligneCreerVisible('', r), false);
    assert.equal(ligneCreerVisible('   ', r), false);
    assert.equal(ligneCreerVisible('Nouveau', r), true);
    assert.equal(ligneCreerVisible('ALPHA ESSAI', r), false);
    assert.equal(ligneCreerVisible('Alpha', r), true);   // seulement le même nom EXACT (simplifié), pas un début de nom
    assert.equal(ligneCreerVisible('fournisseur essai a', r), false);
  });
  test('TM.2 l\'étiquette proposée suit le sens et se lit par son code ; à défaut la première ; aucune si l\'espace n\'en a pas', () => {
    const liste = [et('client', 'Cliente renommée'), et('tiers', 'Autre nom')];
    assert.equal(etiquetteParDefaut(liste, 'sortie').code, 'tiers');
    assert.equal(etiquetteParDefaut(liste, 'entree').code, 'client');
    assert.equal(etiquetteParDefaut([et('tva', 'TVA')], 'sortie').code, 'tva');
    assert.equal(etiquetteParDefaut([], 'sortie'), null);
  });
  test('TM.2 « Tape pour affiner » quand le serveur a coupé une liste', () => {
    assert.match(texteAffiner(rangerChoix(REPONSE())), /autres fiches/);
    assert.equal(texteAffiner(rangerChoix({ ...REPONSE(), plus: {} })), null);
    assert.match(texteAffiner(rangerChoix({ ...REPONSE(), plus: { fournisseurs: true } })), /fournisseurs/);
  });
});

describe('TM.3 prêt à enregistrer et corps envoyé', () => {
  const choix = { genre: 'organisation', id: 'o1' };
  const creation = { nom: 'Fiche Neuve', type: 'organisation', etiquetteId: 'et-tiers' };
  test('TM.3 prêt : une personne en face, un montant entier > 0, une échéance RÉELLE', () => {
    const base = { choix, creation: null, montant: 100, echeance: '2026-12-31' };
    assert.equal(ajoutPret(base), true);
    assert.equal(ajoutPret({ ...base, choix: null }), false);
    assert.equal(ajoutPret({ ...base, choix: null, creation }), true);
    assert.equal(ajoutPret({ ...base, montant: 0 }), false);
    assert.equal(ajoutPret({ ...base, montant: null }), false);
    assert.equal(ajoutPret({ ...base, montant: 1.5 }), false);
    assert.equal(ajoutPret({ ...base, echeance: '' }), false);
    assert.equal(ajoutPret({ ...base, echeance: '2026-02-30' }), false);
    assert.equal(dateReelle('2028-02-29'), true);
    assert.equal(dateReelle('2026-02-29'), false);
    assert.equal(dateReelle('31/12/2026'), false);
  });
  test('TM.3 un « + Créer » incomplet n\'est pas prêt (nom vide ou trop long, type inconnu, pas d\'étiquette)', () => {
    assert.equal(creationComplete(creation), true);
    assert.equal(creationComplete({ ...creation, nom: '  ' }), false);
    assert.equal(creationComplete({ ...creation, nom: 'x'.repeat(NOM_MAX + 1) }), false);
    assert.equal(creationComplete({ ...creation, type: 'societe' }), false);
    assert.equal(creationComplete({ ...creation, etiquetteId: '' }), false);
    assert.equal(creationComplete(null), false);
  });
  test('TM.3 le corps : le sens, UNE personne en face, des centimes entiers, l\'échéance ; rien d\'autre ; la confirmation seulement après « Créer quand même »', () => {
    assert.deepEqual(corpsAjout({ sens: 'sortie', choix, montant: 123456, echeance: '2026-12-31' }), { sens: 'sortie', avec_qui: { genre: 'organisation', id: 'o1' }, montant: 123456, echeance: '2026-12-31' });
    assert.deepEqual(corpsAjout({ sens: 'entree', creation: { ...creation, nom: '  Fiche Neuve ' }, montant: 5, echeance: '2027-01-01' }),
      { sens: 'entree', nouvelle_fiche: { genre: 'organisation', nom: 'Fiche Neuve', etiquette_id: 'et-tiers' }, montant: 5, echeance: '2027-01-01' });
    assert.equal(corpsAjout({ sens: 'sortie', creation, montant: 5, echeance: '2027-01-01', confirmerDoublon: true }).nouvelle_fiche.confirmer_doublon, true);
    const c = corpsAjout({ sens: 'sortie', choix, montant: 5, echeance: '2027-01-01' });
    for (const k of ['societe', 'societe_id', 'avoir', 'numero', 'date_piece', 'moyen', 'repetition', 'delegation', 'nouvelle_fiche']) assert.ok(!(k in c), k);
  });
  test('TM.3 les mots suivent le sens : Bénéficiaire (décaissement), Payeur (encaissement)', () => {
    assert.equal(libelleAvecQui('sortie'), 'Bénéficiaire');
    assert.equal(libelleAvecQui('entree'), 'Payeur');
  });
});

describe('TM.4 les échecs', () => {
  test('TM.4 nom déjà pris : doublon, avec la fiche existante si le serveur la donne (jamais un nom)', () => {
    assert.deepEqual(classerEchecAjout({ code: 'refus', codeServeur: 'doublon_nom', ficheExistante: { genre: 'organisation', id: 'x1' } }), { sorte: 'doublon', ficheExistante: { genre: 'organisation', id: 'x1' } });
    assert.deepEqual(classerEchecAjout({ code: 'refus', codeServeur: 'siren_en_double' }), { sorte: 'doublon', ficheExistante: null });
    assert.deepEqual(classerEchecAjout({ code: 'refus', codeServeur: 'doublon_nom', ficheExistante: { genre: 'fournisseur', id: 'x' } }), { sorte: 'doublon', ficheExistante: null });
  });
  test('TM.4 réponse perdue (réseau, réponse illisible) : « inconnu » ; un refus du serveur : « refus »', () => {
    assert.equal(classerEchecAjout({ code: 'reseau' }).sorte, 'inconnu');
    assert.equal(classerEchecAjout({ code: 'reponse' }).sorte, 'inconnu');
    assert.equal(classerEchecAjout({ code: 'refus', codeServeur: 'fiche_archivee' }).sorte, 'refus');
    assert.equal(classerEchecAjout(new Error('x')).sorte, 'refus');
    assert.equal(classerEchecAjout(null).sorte, 'refus');
  });
  test('TM.4 une fiche relue après un doublon : archivée ou illisible, on ne la propose pas', () => {
    assert.equal(ligneDeFiche({ genre: 'organisation', id: 'o1', nom: 'Alpha', archivee: true, etiquettes: [] }), null);
    assert.equal(ligneDeFiche({ genre: 'fournisseur', id: 'f', nom: 'A' }), null);
    assert.equal(ligneDeFiche(null), null);
    assert.equal(ligneDeFiche({ genre: 'organisation', id: 'o1', nom: 'Alpha', archivee: false, etiquettes: [et('tiers', 'Tiers')] }).cle, 'organisation:o1');
  });
});

describe('TM.5 le mouvement saisi à la main (dessins 15 et 16)', () => {
  const saisi = { origine: 'saisie', societe_id: null, nom: 'Fiche A', montant_signe: -100, sens: 'fournisseur' };
  test('TM.5 un mouvement saisi = origine « saisie » ET aucune société ; une ligne de l\'ancienne fenêtre (société) ou des Achats n\'en est pas un', () => {
    assert.equal(estMouvementSaisi(saisi), true);
    assert.equal(estMouvementSaisi({ ...saisi, societe_id: 's1' }), false);
    assert.equal(estMouvementSaisi({ ...saisi, origine: 'achats' }), false);
    assert.equal(estMouvementSaisi({ origine: 'saisie' }), false);   // sans la clé « societe_id », la ligne n'est pas jugée
    assert.equal(estMouvementSaisi(null), false);
  });
  test('TM.5 la bulle du numéro et de la date dit « saisi à la main, sans facture » ; les autres cases gardent la leur', () => {
    assert.equal(bulleManquante(saisi, 'numero'), BULLES.saisieMain);
    assert.equal(bulleManquante(saisi, 'date'), BULLES.saisieMain);
    assert.match(BULLES.saisieMain, /saisi à la main, sans facture/);
    assert.equal(bulleManquante(saisi, 'montant'), BULLES.montant);
    assert.equal(bulleManquante({ ...saisi, societe_id: 's1' }, 'numero'), BULLES.numero);
    assert.equal(bulleManquante({ origine: 'achats', societe_id: null }, 'numero'), BULLES.nonLue);
  });
  test('TM.5 les gestes barrés, dans l\'ordre du dessin 15 ; « Changer de payeur » pour un encaissement ; aucun hors mouvement saisi', () => {
    assert.deepEqual(gestesBarres(saisi), ['Changer de bénéficiaire', 'Avoir', 'N° / date de facture', 'Dépense qui revient', 'Relier']);
    assert.equal(gestesBarres({ ...saisi, montant_signe: 100 })[0], 'Changer de payeur');
    assert.deepEqual(gestesBarres({ ...saisi, societe_id: 's1' }), []);
  });
  test('TM.5 « Corriger une erreur » devient « Corriger le montant, l\'échéance ou le moyen » sur un mouvement saisi, et reste ailleurs', () => {
    const libelle = (e) => actionsPossibles(e).find((a) => a.id === 'corriger').libelle;
    assert.equal(libelle({ ...saisi, solde: false, nb_parts: 1 }), 'Corriger le montant, l’échéance ou le moyen');
    assert.equal(libelle({ ...saisi, societe_id: 's1', solde: false, nb_parts: 1 }), 'Corriger une erreur');
  });
  test('TM.5 la phrase de confirmation d\'un mouvement saisi ne parle ni de facture ni de numéro', () => {
    const [l1] = phraseConfirmation({ ...saisi, avoir: false, numero: null, montant: 10000, nb_parts: 1, solde: false }, 'retirer', { raison: 'essai' });
    const texte = l1.map((m) => (typeof m === 'string' ? m : (m.fort ?? m.barre ?? ''))).join('');
    assert.match(texte, /Fiche A, mouvement saisi à la main, /);
    assert.doesNotMatch(texte, /facture|sans numéro/);
  });
});

describe('TM.6 verrous', () => {
  test('TM.6 la Trésorerie n\'envoie au répertoire que « choix_avec_qui » et « lire_fiche » ; rien ne s\'y crée', async () => {
    assert.deepEqual([...ACTIONS_AVEC_QUI], ['choix_avec_qui', 'lire_fiche']);
    const vus = [];
    const d = creerDonneesAvecQui({ appeler: async (x) => { vus.push(x); return {}; } });
    await d.choisir('  Alpha  ');
    await d.choisir('');
    await d.lireFiche('organisation', 'o1');
    assert.deepEqual(vus, [{ action: 'choix_avec_qui', texte: 'Alpha' }, { action: 'choix_avec_qui' }, { action: 'lire_fiche', genre: 'organisation', id: 'o1' }]);
    const code = readFileSync(join(RACINE, 'js/modules/tresorerie/donnees-avec-qui.js'), 'utf8');
    assert.doesNotMatch(code, /creer_(personne|organisation)|modifier_fiche|archiver_fiche|poser_etiquettes/);
  });
  test('TM.6 les textes de la fenêtre d\'ajout : euros, pas de prénom, pas de ligne retirée (Q1, Q2, Q3)', () => {
    const tout = JSON.stringify(Object.values(TEXTES_AJOUT).map((v) => (typeof v === 'function' ? v('X') : v)));
    assert.doesNotMatch(tout, /\$|dollar/i);
    assert.equal(TEXTES_AJOUT.montant, 'Montant');
    assert.equal(TEXTES_AJOUT.echeance, 'Échéance');
    const fenetres = readFileSync(join(RACINE, 'js/modules/tresorerie/fenetres.js'), 'utf8');
    const ajout = fenetres.slice(fenetres.indexOf('export async function ouvrirFenetreAjouter'), fenetres.indexOf('// ————— Lignes retirées'));
    assert.doesNotMatch(ajout, /revient|delegation|délégation|societe|numero|date_piece|avoir|moyen/i);
  });
  test('TM.6 aucun fichier du module n\'écrit dans le répertoire ni n\'appelle une écriture n8n', () => {
    for (const f of readdirSync(join(RACINE, 'js/modules/tresorerie')).filter((x) => x.endsWith('.js'))) {
      const code = readFileSync(join(RACINE, 'js/modules/tresorerie', f), 'utf8');
      assert.doesNotMatch(code, /crmsqlBase|gstatic/, f);   // le mécanisme d'appel vit dans js/os/crmsql-appel.js
    }
  });
});
