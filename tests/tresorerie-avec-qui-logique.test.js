// Module Trésorerie, D2b (19/12/2026) : la logique pure de la case « Bénéficiaire / Payeur » (js/modules/tresorerie/logique-avec-qui.js), les textes, la bulle « saisi à la main » et le verrou du
// client du répertoire. Aucun réseau, aucune horloge. Tests TM.<n>. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ajoutPret, classerEchecAjout, corpsAjout, creationComplete, dateReelle, etiquetteDuType, ligneCreerVisible, ligneDeFiche, libelleAvecQui, phraseDuFiltre, rangerChoix, texteAffiner, typeParDefaut,
  NOM_DU_TYPE, NOM_MAX, TYPES_A_LA_CREATION, TYPES_DU_FILTRE, compteDuType,
} from '../js/modules/tresorerie/logique-avec-qui.js';
import { ACTIONS_AVEC_QUI, creerDonneesAvecQui } from '../js/modules/tresorerie/donnees-avec-qui.js';
import { actionsPossibles, gestesBarres, phraseConfirmation, TEXTES_AJOUT } from '../js/modules/tresorerie/logique-fenetres.js';
import { BULLES, bulleManquante, estMouvementSaisi } from '../js/modules/tresorerie/logique.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const et = (code, nom, couleur = '#8a9bb4') => ({ id: `et-${code}`, nom, couleur, code });
const REPONSE = () => ({
  fournisseurs: [{ id: 'f1', nom: 'Fournisseur Essai A' }],
  organisations: [{ id: 'o2', nom: 'Zeta Essai', etiquettes: [et('organisme', 'Organisme')], type: et('organisme', 'Organisme', '#b98ee0') }, { id: 'o1', nom: 'Alpha Essai', etiquettes: [], type: null }],
  personnes: [{ id: 'p1', nom: 'Beta Essai', organisation: { id: 'o1', nom: 'Alpha Essai', archivee: false }, etiquettes: [et('salarie', 'Salarié')], type: et('salarie', 'Salarié', '#ecbc06') },
    { id: 'p2', nom: 'alpha essai', organisation: null, etiquettes: [], type: et('client_particulier', 'Client particulier', '#3fbf7f') }],
  etiquettes: [et('fournisseur', 'Fournisseur', '#fd6455'), et('client_particulier', 'Client particulier'), et('client_entreprise', 'Client entreprise')], plus: { fournisseurs: false, organisations: false, personnes: true },
});

describe('TM.1 la liste rangée (D2c : UNE seule liste, un seul type par ligne)', () => {
  test('TM.1 une seule liste : fournisseurs des Achats, organisations et personnes mêlés, par nom simplifié, puis genre, puis identifiant', () => {
    const r = rangerChoix(REPONSE());
    assert.deepEqual(r.lignes.map((l) => `${l.genre}:${l.id}`), ['organisation:o1', 'personne:p2', 'personne:p1', 'fournisseur:f1', 'organisation:o2']);   // un seul classement par nom : « Alpha » ×2 (organisation avant personne), « Beta », « Fournisseur Essai A » (des Achats, mêlé aux autres), « Zeta »
    assert.equal(r.plus, true);
    assert.ok(!('fournisseurs' in r) && !('fiches' in r), 'plus de groupes');
  });
  test('TM.1 chaque ligne porte UN type (ou null : « – ⓘ ») ; un fournisseur des Achats est un « Fournisseur », teinte de l\'étiquette de l\'espace', () => {
    const r = rangerChoix(REPONSE());
    const l = (id) => r.lignes.find((x) => x.id === id);
    assert.deepEqual(l('f1').type, { code: 'fournisseur', nom: 'Fournisseur', couleur: '#fd6455' });
    assert.deepEqual(l('o2').type, { code: 'organisme', nom: 'Organisme', couleur: '#b98ee0' });
    assert.equal(l('p1').type.nom, 'Salarié');
    assert.equal(l('o1').type, null);
    for (const x of r.lignes) assert.ok(!('etiquettes' in x), 'plus de pastilles d\'étiquette');
  });
  test('TM.1 le survol : « Rattachée à <organisation> » ou le type ; le genre n\'est jamais dit', () => {
    const r = rangerChoix(REPONSE());
    assert.equal(r.lignes.find((l) => l.id === 'p1').survol, 'Rattachée à Alpha Essai');
    assert.equal(r.lignes.find((l) => l.id === 'p2').survol, 'Client particulier');
    assert.equal(r.lignes.find((l) => l.id === 'f1').survol, 'Fournisseur des Achats');
    assert.doesNotMatch(JSON.stringify(r.lignes.map((l) => l.survol)), /Personne|Organisation/);
  });
  test('TM.1 une réponse illisible rend une liste vide, sans exception ; un code de type inconnu n\'est pas un type', () => {
    for (const x of [null, undefined, 3, 'x', {}, { fournisseurs: 'x', personnes: [null, { id: 3 }] }]) {
      const r = rangerChoix(x);
      assert.deepEqual([r.lignes, r.etiquettes], [[], []]);
    }
    assert.equal(rangerChoix({ organisations: [{ id: 'o', nom: 'A', type: { code: 'tiers', nom: 'Tiers' } }] }).lignes[0].type, null);
  });
  test('TM.1 les cinq types, écrits une fois : l\'ordre de « + Créer » et l\'ordre du filtre (décisions 71 et 72), aucun « Autre »', () => {
    assert.deepEqual([...TYPES_A_LA_CREATION], ['client_particulier', 'client_entreprise', 'fournisseur', 'salarie', 'organisme']);
    assert.deepEqual([...TYPES_DU_FILTRE], ['fournisseur', 'organisme', 'client_particulier', 'client_entreprise', 'salarie']);
    assert.deepEqual(Object.keys(NOM_DU_TYPE).sort(), [...TYPES_A_LA_CREATION].sort());
    assert.deepEqual(TYPES_A_LA_CREATION.map((c) => NOM_DU_TYPE[c]), ['Client particulier', 'Client entreprise', 'Fournisseur', 'Salarié', 'Organisme']);
  });
});

describe('TM.2 « + Créer », filtre par type', () => {
  test('TM.2 « + Créer » : texte non vide et aucune ligne du même nom (simplifié) ; jamais pour un texte vide', () => {
    const r = rangerChoix(REPONSE());
    assert.equal(ligneCreerVisible('', r), false);
    assert.equal(ligneCreerVisible('   ', r), false);
    assert.equal(ligneCreerVisible('Nouveau', r), true);
    assert.equal(ligneCreerVisible('ALPHA ESSAI', r), false);
    assert.equal(ligneCreerVisible('Alpha', r), true);   // seulement le même nom EXACT (simplifié), pas un début de nom
    assert.equal(ligneCreerVisible('fournisseur essai a', r), false);
  });
  test('TM.2 le type proposé dans « + Créer » : celui du filtre actif, jamais un type préchoisi sans filtre ; l\'étiquette se retrouve par son CODE', () => {
    assert.equal(typeParDefaut(null), null);
    assert.equal(typeParDefaut('organisme'), 'organisme');
    assert.equal(typeParDefaut('tiers'), null);
    const r = rangerChoix(REPONSE());
    assert.equal(etiquetteDuType(r.etiquettes, 'fournisseur'), 'et-fournisseur');
    assert.equal(etiquetteDuType(r.etiquettes, 'organisme'), '');
  });
  test('TM.2 sous la liste : « 3 organismes. Taper un nom affine… » ; une seule : singulier ; liste coupée : sans décompte ; vide : « Aucun résultat pour… » ; sans filtre : rien', () => {
    const trois = { lignes: [1, 2, 3], plus: false };
    assert.equal(phraseDuFiltre('organisme', trois), '3 organismes. Taper un nom affine ensuite dans cette liste. Un clic sur « Tous » remet tout.');
    assert.equal(compteDuType('organisme', 1), '1 organisme');
    assert.equal(compteDuType('client_particulier', 2), '2 clients particuliers');
    assert.equal(compteDuType('salarie', 2), '2 salariés');
    assert.equal(phraseDuFiltre('fournisseur', { lignes: [1], plus: true }), 'Taper un nom affine ensuite dans cette liste. Un clic sur « Tous » remet tout.');
    assert.equal(phraseDuFiltre('salarie', { lignes: [], plus: false }), 'Aucun résultat pour « Salarié ». Tape un nom pour créer une fiche de ce type.');
    assert.equal(phraseDuFiltre(null, trois), null);
  });
  test('TM.2 « Tape pour affiner » quand le serveur a coupé une liste', () => {
    assert.match(texteAffiner(rangerChoix(REPONSE())), /autres fiches/);
    assert.equal(texteAffiner(rangerChoix({ ...REPONSE(), plus: {} })), null);
    assert.match(texteAffiner(rangerChoix({ ...REPONSE(), plus: { fournisseurs: true } })), /autres fiches/);
  });
});

describe('TM.3 prêt à enregistrer et corps envoyé', () => {
  const choix = { genre: 'organisation', id: 'o1' };
  const creation = { nom: 'Fiche Neuve', type: 'organisme', etiquetteId: 'et-organisme' };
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
  test('TM.3 un « + Créer » incomplet n\'est pas prêt (nom vide ou trop long, AUCUN type choisi, type inconnu, pas d\'étiquette)', () => {
    assert.equal(creationComplete(creation), true);
    assert.equal(creationComplete({ ...creation, nom: '  ' }), false);
    assert.equal(creationComplete({ ...creation, nom: 'x'.repeat(NOM_MAX + 1) }), false);
    assert.equal(creationComplete({ ...creation, type: null }), false);
    assert.equal(creationComplete({ ...creation, type: 'societe' }), false);
    assert.equal(creationComplete({ ...creation, type: 'tiers' }), false);
    assert.equal(creationComplete({ ...creation, etiquetteId: '' }), false);
    assert.equal(creationComplete(null), false);
  });
  test('TM.3 le corps : le sens, UNE personne en face, des centimes entiers, l\'échéance ; rien d\'autre ; la confirmation seulement après « Créer quand même »', () => {
    assert.deepEqual(corpsAjout({ sens: 'sortie', choix, montant: 123456, echeance: '2026-12-31' }), { sens: 'sortie', avec_qui: { genre: 'organisation', id: 'o1' }, montant: 123456, echeance: '2026-12-31' });
    assert.deepEqual(corpsAjout({ sens: 'entree', creation: { ...creation, nom: '  Fiche Neuve ' }, montant: 5, echeance: '2027-01-01' }),
      { sens: 'entree', nouvelle_fiche: { nom: 'Fiche Neuve', etiquette_id: 'et-organisme' }, montant: 5, echeance: '2027-01-01' });
    assert.ok(!('genre' in corpsAjout({ sens: 'entree', creation, montant: 5, echeance: '2027-01-01' }).nouvelle_fiche), 'jamais de genre : le serveur le déduit du type');
    assert.equal(corpsAjout({ sens: 'sortie', creation, montant: 5, echeance: '2027-01-01', confirmerDoublon: true }).nouvelle_fiche.confirmer_doublon, true);
    const c = corpsAjout({ sens: 'sortie', choix, montant: 5, echeance: '2027-01-01' });
    for (const k of ['societe', 'societe_id', 'avoir', 'numero', 'date_piece', 'moyen', 'repetition', 'delegation', 'nouvelle_fiche']) assert.ok(!(k in c), k);
  });
  test('(spec 2) « + Nouveau » : N° et date de facture envoyés seulement s\'ils sont remplis', () => {
    const base = { sens: 'sortie', choix: { genre: 'organisation', id: 'o1' }, montant: 5, echeance: '2027-01-01' };
    assert.ok(!['numero', 'date_piece'].some((cle) => Object.hasOwn(corpsAjout({ ...base, numero: '  ', datePiece: '' }), cle)));
    const plein = corpsAjout({ ...base, numero: ' F-9 ', datePiece: '2026-12-01' });
    assert.deepEqual([plein.numero, plein.date_piece], ['F-9', '2026-12-01']);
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
    assert.equal(ligneDeFiche({ genre: 'organisation', id: 'o1', nom: 'Alpha', archivee: false, etiquettes: [et('organisme', 'Organisme')], type: et('organisme', 'Organisme') }).cle, 'organisation:o1');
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
  test('TM.5 (spec 1) la bulle du numéro et de la date d\'un mouvement saisi est la bulle ordinaire ; les autres cases gardent la leur', () => {
    assert.equal(bulleManquante(saisi, 'numero'), BULLES.numero);
    assert.equal(bulleManquante(saisi, 'date'), BULLES.date);
    assert.equal(bulleManquante(saisi, 'montant'), BULLES.montant);
    assert.equal(bulleManquante({ ...saisi, societe_id: 's1' }, 'numero'), BULLES.numero);
    assert.equal(bulleManquante({ origine: 'achats', societe_id: null }, 'numero'), BULLES.nonLue);
  });
  test('TM.5 les gestes barrés, dans l\'ordre du dessin 15 ; « Changer de payeur » pour un encaissement ; aucun hors mouvement saisi', () => {
    assert.deepEqual(gestesBarres(saisi), ['Changer de bénéficiaire', 'Avoir', 'Dépense récurrente', 'Relier']);
    assert.equal(gestesBarres({ ...saisi, montant_signe: 100 })[0], 'Changer de payeur');
    assert.deepEqual(gestesBarres({ ...saisi, societe_id: 's1' }), []);
  });
  test('TM.5 (spec 1) le geste s\'appelle « Corriger une erreur » sur un mouvement saisi comme ailleurs', () => {
    const libelle = (e) => actionsPossibles(e).find((a) => a.id === 'corriger').libelle;
    assert.equal(libelle({ ...saisi, solde: false, nb_parts: 1 }), 'Corriger une erreur');
    assert.equal(libelle({ ...saisi, societe_id: 's1', solde: false, nb_parts: 1 }), 'Corriger une erreur');
  });
  test('TM.5 (spec 1) la phrase de confirmation d\'un mouvement saisi donne le numéro quand il y en a un ; sans numéro, ni « facture » ni « sans numéro »', () => {
    const [avec] = phraseConfirmation({ ...saisi, avoir: false, numero: 'F-9', montant: 10000, nb_parts: 1, solde: false }, 'retirer', { raison: 'essai' });
    assert.match(avec[0], /Fiche A, mouvement saisi à la main, facture F-9, /);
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
    await d.choisir('Beta', 'organisme');
    await d.choisir('', 'salarie');
    await d.lireFiche('organisation', 'o1');
    assert.deepEqual(vus, [{ action: 'choix_avec_qui', texte: 'Alpha' }, { action: 'choix_avec_qui' }, { action: 'choix_avec_qui', texte: 'Beta', etiquette_code: 'organisme' },
      { action: 'choix_avec_qui', etiquette_code: 'salarie' }, { action: 'lire_fiche', genre: 'organisation', id: 'o1' }]);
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
    assert.doesNotMatch(ajout, /revient|delegation|délégation|societe|avoir|moyen/i);   // le N° et la date de facture y sont, facultatifs (30/12/2026)
  });
  test('TM.6 aucun fichier du module n\'écrit dans le répertoire ni n\'appelle une écriture n8n', () => {
    for (const f of readdirSync(join(RACINE, 'js/modules/tresorerie')).filter((x) => x.endsWith('.js'))) {
      const code = readFileSync(join(RACINE, 'js/modules/tresorerie', f), 'utf8');
      assert.doesNotMatch(code, /crmsqlBase|gstatic/, f);   // le mécanisme d'appel vit dans js/os/crmsql-appel.js
    }
  });
});
