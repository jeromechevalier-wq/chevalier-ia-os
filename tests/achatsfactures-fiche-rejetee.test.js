// Spec 10, PR 10d (17/12/2026) : la logique de la fiche d'une facture rejetée et de l'étiquette d'état (fiche-rejetee-logique.js), les deux lectures neuves
// (état calculé, rejet) et un contrôle statique des mots. Données inventées (dépôt public), montants à 100 €.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { etatDeFiche, motEtatDeFiche, CLASSE_ETAT, bandeauRejet, titreBandeauRejet, texteOriginal, valeurCaseRejetee, phraseAnnulationValide, messageErreurAnnulation,
  texteFinAnnulation, ecritRejetAnnule, TEXTES_FICHE_REJETEE, TEXTE_ANNULATION_SANS_REPRISE } from '../js/modules/achatsfactures/fiche-rejetee-logique.js';
import { etatAffiche, ETATS_IA, RAISON_ETAT_INCONNU } from '../js/modules/achatsfactures/etat-ia.js';
import { TEXTES_REJET } from '../js/modules/achatsfactures/rejet-logique.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { VUE_ETAT_IA, COLONNES_ETAT_IA, VUE_REJETS, COLONNES_REJET, dateFr } from '../js/modules/achatsfactures/logique.js';
import * as decision from '../js/modules/achatsfactures/decision.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const ligne = (statut, attendues, decidees, marquee = false) => ({ statut, cases_attendues: attendues, cases_decidees: decidees, marquee_traitee: marquee });

describe('Fiche d’une facture : étiquette d’état, fiche rejetée, « Annuler le rejet » (spec 10, PR 10d)', () => {
  test('C8 l’étiquette d’état est le mot de etatAffiche : les 4 états, chacun avec sa couleur ET son mot', () => {
    const cas = [
      [{ statut: 'a_valider' }, ligne('a_valider', 2, 0), 'À traiter', 'badge-attention'],
      [{ statut: 'a_valider' }, ligne('a_valider', 2, 1), 'En cours', 'badge-info'],
      [{ statut: 'acceptee' }, ligne('acceptee', 2, 2), 'Traitée', 'badge-succes'],
      [{ statut: 'refusee' }, ligne('refusee', 2, 1), 'Rejetée', 'badge-retard'],
    ];
    for (const [f, etat, mot, classe] of cas) {
      assert.deepEqual(etatDeFiche(f, { installe: true, etat }), { mot, classe });
      assert.equal(mot, etatAffiche(etat, { installe: true }), 'le même mot que le moteur de règles');
      assert.equal(motEtatDeFiche(f, { installe: true, etat }), mot);
    }
    assert.deepEqual(Object.keys(CLASSE_ETAT), [...ETATS_IA], 'une couleur par état du moteur, aucune autre');
    assert.equal(etatDeFiche({ statut: 'a_valider' }, { installe: true, etat: ligne('a_valider', 2, 0, true) }).mot, 'Traitée', 'marquée par l’ordre en bloc');
  });

  test('C8 repli (base sans la vue, lecture en panne, ligne manquante) : le mot tiré du statut seul ; statut inconnu : « – » et sa raison', () => {
    for (const etatIa of [null, undefined, { installe: false, etat: null }, { installe: true, etat: null }]) {
      assert.equal(etatDeFiche({ statut: 'a_valider' }, etatIa).mot, 'À traiter');
      assert.equal(etatDeFiche({ statut: 'acceptee' }, etatIa).mot, 'Traitée');
      assert.equal(etatDeFiche({ statut: 'refusee' }, etatIa).mot, 'Rejetée');
    }
    assert.deepEqual(etatDeFiche({ statut: 'inconnu' }, null), { mot: '–', classe: '', explication: RAISON_ETAT_INCONNU });
    // Le statut de la facture LUE fait foi : après une écriture, une ligne d'état d'avant ne garde pas l'ancien mot.
    assert.equal(etatDeFiche({ statut: 'refusee' }, { installe: true, etat: ligne('acceptee', 2, 2) }).mot, 'Rejetée');
    assert.equal(etatDeFiche({ statut: 'a_valider' }, { installe: true, etat: ligne('refusee', 2, 1) }).mot, 'En cours');
  });

  test('C8 les deux lectures neuves : une ligne par facture ; base Supabase, vue absente ou panne : jamais d’erreur (repli)', async () => {
    const appels = [];
    const client = (tables) => ({ cleBase: () => 'base-essai', lire: async (t, o) => { appels.push([t, o]); if (!(t in tables)) throw Object.assign(new Error('inconnu'), { code: 'PGRST205' }); return { lignes: tables[t], tronque: false }; } });
    const etat = ligne('a_valider', 2, 1);
    const rejet = { facture_id: 'f1', motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'f0', original_numero: 'F-100' };
    const dn = creerDonneesExaminer({ client: client({ [VUE_ETAT_IA]: [etat], [VUE_REJETS]: [rejet] }), actions: {} });
    assert.deepEqual(await dn.lireEtatIa('f1'), { installe: true, etat });
    assert.deepEqual(await dn.lireRejet('f1'), rejet);
    assert.deepEqual(appels, [[VUE_ETAT_IA, { colonnes: COLONNES_ETAT_IA, filtres: [['facture_id', 'eq', 'f1']], tri: ['facture_id'] }], [VUE_REJETS, { colonnes: COLONNES_REJET, filtres: [['facture_id', 'eq', 'f1']], tri: ['facture_id'] }]]);
    const vide = creerDonneesExaminer({ client: client({ [VUE_ETAT_IA]: [], [VUE_REJETS]: [] }), actions: {} });
    assert.deepEqual(await vide.lireEtatIa('f1'), { installe: true, etat: null });
    assert.equal(await vide.lireRejet('f1'), null);
    const avertir = console.warn; console.warn = () => {};
    try {
      const absente = creerDonneesExaminer({ client: client({}), actions: {} });
      assert.deepEqual(await absente.lireEtatIa('f1'), { installe: false, etat: null });
      assert.equal(await absente.lireRejet('f1'), null);
    } finally { console.warn = avertir; }
  });

  test('C9 le bandeau : motif, auteur, date ; doublon avec son original ; phrase écrite ou absente', () => {
    const f = { statut: 'refusee', decide_par: 'autre@exemple.fr', date_decision: '2026-12-01T08:00:00Z', motif_refus: 'Doublon' };
    const doublon = bandeauRejet(f, { motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'f0', original_numero: '2026-117', rejetee_le: '2026-12-15', rejetee_par: 'essai@exemple.fr' });
    assert.deepEqual(doublon, { motif: 'Doublon', par: 'Essai', le: '2026-12-15', phrase: null, original: { id: 'f0', numero: '2026-117' } });
    assert.deepEqual(titreBandeauRejet(doublon, dateFr), { fort: 'Rejetée : Doublon', suite: ', par Essai le 15/12/2026.' });
    assert.equal(texteOriginal(doublon.original), 'facture 2026-117');
    assert.equal(texteOriginal({ id: 'f0', numero: null }), 'facture sans numéro');
    // Sans original gardé : pas de ligne « Original gardé ».
    assert.equal(bandeauRejet(f, { motif_type: 'doublon', motif_refus: 'Doublon', original_id: null }).original, null);
    // Un original ne vaut que pour le motif « Doublon ».
    assert.equal(bandeauRejet(f, { motif_type: 'erreur', motif_refus: 'Erreur : mauvais montant', original_id: 'f0' }).original, null);
    // La phrase : ce qui suit « <Libellé> : » (la base écrit l'apostrophe droite, l'écran la courbe).
    assert.equal(bandeauRejet(f, { motif_type: 'fraude', motif_refus: 'Fraude : IBAN inconnu' }).phrase, 'IBAN inconnu');
    assert.equal(bandeauRejet(f, { motif_type: 'pas_une_facture', motif_refus: 'Ce n\'est pas une facture : un relevé de compte' }).phrase, 'un relevé de compte');
    assert.equal(bandeauRejet(f, { motif_type: 'pas_une_facture', motif_refus: 'Ce n\'est pas une facture' }).phrase, null);
    assert.equal(bandeauRejet(f, { motif_type: 'pas_une_facture', motif_refus: 'Ce n’est pas une facture' }).motif, 'Ce n’est pas une facture');
    assert.equal(TEXTES_FICHE_REJETEE.sansExplication, 'Aucune explication écrite au moment du rejet.');
    assert.equal(TEXTES_FICHE_REJETEE.original, 'Original gardé :');
    assert.equal(TEXTES_FICHE_REJETEE.explication, 'Explication :');
  });

  test('C9 « par » montre le NOM, jamais l’adresse (relecture Fable 1215) : nom de l’espace s’il est connu, sinon le nom tiré de l’adresse', () => {
    const f = { statut: 'refusee', decide_par: 'marie.dupont@exemple.fr', date_decision: '2026-12-01T08:00:00Z', motif_refus: 'Doublon' };
    assert.equal(bandeauRejet(f, null).par, 'Marie');
    assert.equal(bandeauRejet(f, null, { nomDe: (a) => (a === 'marie.dupont@exemple.fr' ? 'Marie Dupont' : null) }).par, 'Marie Dupont');
    assert.equal(bandeauRejet(f, null, { nomDe: () => null }).par, 'Marie');
    assert.equal(bandeauRejet({ ...f, decide_par: 'n8n' }, null).par, 'n8n', 'une voie sans adresse reste telle quelle');
    for (const r of [null, { motif_type: 'doublon', motif_refus: 'Doublon', rejetee_par: 'x.y@exemple.fr' }]) assert.ok(!String(bandeauRejet(f, r).par).includes('@'));
  });

  test('C9 « non précisé » et vieux doublon sans original (relecture Fable 1215) : le bandeau tient debout, aucun original inventé', () => {
    const f = { statut: 'refusee', decide_par: 'essai@exemple.fr', date_decision: '2026-12-01T08:00:00Z', motif_refus: 'Doublon' };
    const vieux = bandeauRejet(f, { motif_type: 'doublon', motif_refus: 'Doublon', original_id: null, rejetee_le: '2026-12-01', rejetee_par: 'essai@exemple.fr' });
    assert.equal(vieux.motif, 'Doublon');
    assert.equal(vieux.original, null);
    assert.equal(vieux.phrase, null);
    assert.deepEqual(titreBandeauRejet(vieux, dateFr), { fort: 'Rejetée : Doublon', suite: ', par Essai le 01/12/2026.' });
    assert.equal(bandeauRejet(f, { motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'f0', original_numero: '  ' }).original.numero, null);
    assert.equal(texteOriginal({ id: 'f0', numero: null }), 'facture sans numéro');
    // 113 range les anciens refus sans motif sous « non_precise » : l'écran n'a pas ce motif, il n'en invente aucun (comme un ancien refus en texte libre).
    const np = bandeauRejet(f, { motif_type: 'non_precise', motif_refus: 'Rejet sans motif', original_id: 'f0', rejetee_par: 'essai@exemple.fr' });
    assert.equal(np.motif, null);
    assert.equal(np.original, null);
    assert.equal(np.phrase, 'Rejet sans motif');
    assert.equal(np.par, 'Essai');
    assert.deepEqual(titreBandeauRejet(np, () => '01/12/2026'), { fort: 'Rejetée', suite: ', par Essai le 01/12/2026.' });
  });

  test('C11 la fenêtre « Annuler le rejet » dit qu’une facture dont l’agence était choisie peut revenir « Traitée »', () => {
    assert.match(TEXTES_FICHE_REJETEE.consigneAnnulation, /« À traiter », « En cours » ou « Traitée »/);
    assert.match(TEXTES_FICHE_REJETEE.consigneAnnulation, /agence était choisie peut revenir « Traitée »/);
  });

  test('C9 ancien refus en texte libre (motif_type nul) : « Rejetée, par … le … », son texte en explication, aucun motif deviné', () => {
    const f = { statut: 'refusee', decide_par: 'essai@exemple.fr', date_decision: '2026-11-03T09:00:00Z', motif_refus: 'Doublon de la facture du mois dernier' };
    for (const rejet of [{ motif_type: null, motif_refus: 'Doublon de la facture du mois dernier', original_id: null, rejetee_le: '2026-11-03T09:00:00Z', rejetee_par: 'essai@exemple.fr' }, null]) {
      const b = bandeauRejet(f, rejet);
      assert.equal(b.motif, null, 'le mot « Doublon » du texte libre ne devient pas un motif');
      assert.equal(b.phrase, 'Doublon de la facture du mois dernier');
      assert.equal(b.original, null);
      assert.deepEqual(titreBandeauRejet(b, () => '03/11/2026'), { fort: 'Rejetée', suite: ', par Essai le 03/11/2026.' });
    }
    // Un motif inconnu de l'écran : pas de motif inventé non plus.
    assert.equal(bandeauRejet(f, { motif_type: 'autre_chose', motif_refus: 'Texte' }).motif, null);
    // Rien de lu (ni auteur, ni date, ni texte) : la phrase tient debout, l'explication manque.
    const nu = bandeauRejet({ statut: 'refusee' }, null);
    assert.deepEqual(titreBandeauRejet(nu, dateFr), { fort: 'Rejetée', suite: '.' });
    assert.equal(nu.phrase, null);
    assert.deepEqual(titreBandeauRejet({ ...nu, le: '2026-12-15' }, dateFr), { fort: 'Rejetée', suite: ', le 15/12/2026.' });
  });

  test('C10 les cases grisées : la valeur gardée, sinon « – » avec sa bulle (rien de gardé, ou gardé mais pas lu)', () => {
    assert.deepEqual(valeurCaseRejetee('ag1', 'Agence Nord', 'x'), { texte: 'Agence Nord' });
    assert.deepEqual(valeurCaseRejetee(null, null, 'x'), { manque: 'Facture rejetée : rien à affecter. « Annuler le rejet » la remet dans la liste.' });
    assert.deepEqual(valeurCaseRejetee('', 'Agence Nord', 'x'), { manque: TEXTES_FICHE_REJETEE.rienAAffecter });
    // Non lu n'est pas aucun : une agence gardée dont le nom n'a pas pu être lu ne dit pas « rien à affecter ».
    assert.deepEqual(valeurCaseRejetee('ag1', null, TEXTES_FICHE_REJETEE.agenceIllisible), { manque: 'L’agence gardée n’a pas pu être lue : recharge la page.' });
    assert.deepEqual(valeurCaseRejetee('c1', '  ', TEXTES_FICHE_REJETEE.chantierIllisible), { manque: 'Le chantier gardé n’a pas pu être lu : recharge la page.' });
    assert.equal(TEXTES_FICHE_REJETEE.nonModifiable, 'non modifiable');
    assert.equal(TEXTES_FICHE_REJETEE.agence, 'Agence du fournisseur');
    assert.equal(TEXTES_FICHE_REJETEE.chantier, 'Chantier');
  });

  test('C11 la fenêtre « Annuler le rejet » : textes, phrase de 3 à 500 caractères, message de fin et messages d’erreur', () => {
    const T = TEXTES_FICHE_REJETEE;
    assert.equal(T.titreAnnulation, 'Annuler le rejet');
    assert.equal(T.consigneAnnulation, 'La facture revient dans la liste : « À traiter », « En cours » ou « Traitée » selon ses cases (une facture dont l’agence était choisie peut revenir « Traitée »). Le rejet reste dans le journal.');
    assert.equal(T.pourquoi, 'Pourquoi ?');
    assert.equal(T.pourquoiAide, '(de 3 à 500 caractères)');
    assert.equal(T.garder, 'Garder le rejet');
    assert.equal(T.annuler, 'Annuler le rejet');
    for (const [p, ok] of [['', false], ['ab', false], ['  ab  ', false], ['abc', true], ['x'.repeat(500), true], ['x'.repeat(501), false], [null, false]]) assert.equal(phraseAnnulationValide(p), ok, String(p).slice(0, 8));
    // Le message de fin : le mot d'état relu ; une raison de la porte : la phrase « n'est plus disponible ».
    assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison: null }, 'En cours'), 'Rejet annulé : la facture est « En cours »');
    assert.equal(texteFinAnnulation({ ok: true, retour: 'acceptee', raison: null }, 'Traitée'), 'Rejet annulé : la facture est « Traitée »');
    assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison: null }, null), 'Rejet annulé : la facture est « À traiter »');
    assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison: null }, 'Rejetée'), 'Rejet annulé : la facture est « À traiter »', 'jamais « Rejetée » après une annulation réussie');
    assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison: 'agence_inactive' }, 'À traiter'), 'Rejet annulé : l’agence ou le chantier d’avant n’est plus disponible, la facture est « À traiter ».');
    assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison: 'reouverture' }, 'À traiter'), TEXTES_REJET.annulationReouverture);
    // Relecture Opus du 17/12 (constat 3) : « l'agence ou le chantier d'avant n'est plus disponible » seulement pour une raison d'agence ou de chantier (agence_*, chantier_*) ;
    // toute autre raison de la porte 113 : la facture est « À traiter », sans reprise de la décision d'avant.
    const indisponible = 'Rejet annulé : l’agence ou le chantier d’avant n’est plus disponible, la facture est « À traiter ».';
    for (const raison of ['agence_inactive', 'agence_introuvable', 'agence_obligatoire', 'chantier_archive', 'chantier_termine', 'chantier_suspendu', 'chantier_introuvable', 'chantier_ferme']) {
      assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison }, 'À traiter'), indisponible, raison);
    }
    const sansReprise = 'Rejet annulé : la facture est « À traiter » (elle n’a pas pu reprendre sa décision d’avant).';
    assert.equal(TEXTE_ANNULATION_SANS_REPRISE, sansReprise);
    for (const raison of ['iban_faux_ailleurs_non_confirme', 'doublon_deja_acceptee', 'refus_base', 'remise_impossible', 'autre_raison_inconnue']) {
      assert.equal(texteFinAnnulation({ ok: true, retour: 'a_traiter', raison }, 'En cours'), sansReprise, raison);
    }
    // Erreurs : la phrase générale (plus celle du serveur) ; la facture a bougé : « recharge la page ».
    assert.equal(messageErreurAnnulation(new Error('')), 'Le rejet n’a pas pu être annulé. Réessaie.');
    assert.equal(messageErreurAnnulation(Object.assign(new Error('Ce geste demande une personne.'), { code: 'qui_obligatoire' })), 'Le rejet n’a pas pu être annulé. Réessaie. Ce geste demande une personne.');
    assert.equal(messageErreurAnnulation(new Error('Une erreur est survenue.'), 'Une erreur est survenue.'), 'Le rejet n’a pas pu être annulé. Réessaie.');
    for (const code of ['a_change', 'facture_non_rejetee', 'deja_traitee', 'facture_introuvable']) assert.equal(messageErreurAnnulation(Object.assign(new Error('x'), { code })), 'Cette facture vient de changer : recharge la page.');
    assert.equal(messageErreurAnnulation(Object.assign(new Error('x'), { codeServeur: 'a_change' })), 'Cette facture vient de changer : recharge la page.');
  });

  test('C11 ce que la fiche montre tout de suite après l’annulation : le statut d’avant le rejet, d’après la réponse de la porte', () => {
    const f = { id: 'f1', statut: 'refusee', motif_refus: 'Doublon', etablissement_id: 'ag1', chantier_id: 'c1', chantiers: { nom: 'Chantier essai' }, decide_par: 'essai@exemple.fr', date_decision: '2026-12-15' };
    const remise = ecritRejetAnnule({ ok: true, retour: 'acceptee', raison: null }).corriger(f);
    assert.equal(remise.statut, 'acceptee'); assert.equal(remise.etablissement_id, 'ag1'); assert.equal(remise.chantier_id, 'c1'); assert.equal(remise.motif_refus, null);
    const aTraiter = ecritRejetAnnule({ ok: true, retour: 'a_traiter', raison: null }).corriger(f);
    assert.equal(aTraiter.statut, 'a_valider'); assert.equal(aTraiter.etablissement_id, 'ag1', 'l’identité gardée reste : la relecture dira le vrai'); assert.equal(aTraiter.date_decision, null);
    assert.equal(ecritRejetAnnule({ ok: true, retour: 'acceptee', raison: 'agence_inactive' }).corriger(f).statut, 'a_valider', 'une raison : la facture est à traiter');
    const rouverte = ecritRejetAnnule({ ok: true, retour: 'a_traiter', raison: 'reouverture' }).corriger(f);
    assert.equal(rouverte.statut, 'a_valider'); assert.equal(rouverte.etablissement_id, null); assert.equal(rouverte.chantier_id, null);
    for (const r of [{ retour: 'acceptee', raison: null }, { retour: 'a_traiter', raison: null }, { retour: 'a_traiter', raison: 'reouverture' }, null]) {
      const e = ecritRejetAnnule(r);
      assert.equal(e.attendu(e.corriger(f)), true); assert.equal(e.attendu(f), false, 'tant que la base rend encore « rejetée », la fiche relit');
    }
  });

  test('C12 plus d’« Archiver / Désarchiver » ni de « sors-la des archives » sur la fiche ; la logique n’a plus d’état « archivée »', () => {
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    for (const mot of ['Archiver', 'Désarchiver', 'archive-restore', 'actionArchivage', 'textesArchivage', 'ecritArchivage', 'PHRASE_ARCHIVEE', 'PHRASE_LIAISON_ARCHIVEE', '.archiver(', '.desarchiver(', 'des archives']) {
      assert.equal(examiner.includes(mot), false, `examiner.js ne contient plus « ${mot} »`);
    }
    const donnees = lire('js/modules/achatsfactures/donnees-examiner.js');
    assert.doesNotMatch(donnees, /appelerActionMetier\('(archiver|desarchiver)'/, 'la fiche n’appelle plus l’archivage');
    const texteDecision = lire('js/modules/achatsfactures/decision.js');
    assert.doesNotMatch(texteDecision, /'archivee'|PHRASE_ARCHIVEE|PHRASE_LIAISON_ARCHIVEE|[Ss]ors-la des archives/);
    for (const nom of ['PHRASE_ARCHIVEE', 'PHRASE_LIAISON_ARCHIVEE']) assert.equal(nom in decision, false);
    assert.equal(decision.offreRouverture({ statut: 'acceptee' }), 'bouton');
    assert.equal(decision.offreLiaison({ statut: 'acceptee', chantier_id: null }), 'bouton');
    assert.equal(decision.offreChangementChantier({ statut: 'acceptee', chantier_id: 'c1' }), 'bouton');
    // I17 : sur une facture rejetée, la fiche n'offre plus « Rouvrir la facture » : le bloc d'une rejetée n'a que « Annuler le rejet ».
    const i = examiner.indexOf('function blocRejetee');
    const blocRejetee = examiner.slice(i, examiner.indexOf('function blocDejaDecidee', i));
    assert.ok(i > 0 && blocRejetee.includes('annuler-rejet'));
    assert.doesNotMatch(blocRejetee, /rouvrir|Rouvrir/);
  });

  test('C13 aucun mot retiré (spec 10) ni prénom dans les textes neufs de la fiche rejetée', () => {
    const interdits = /(?<!\p{L})(Accepter|accepté(?:e)?s?|Refuser|refusé(?:e)?s?|Archiver|archivé(?:e)?s?|Archives|Kanban|Nouvelles factures|à valider)(?!\p{L})/u;
    assert.doesNotMatch(Object.values(TEXTES_FICHE_REJETEE).join(' | '), interdits);
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    const bloc = (debut, fin) => { const i = examiner.indexOf(debut); assert.ok(i >= 0, debut); return examiner.slice(i, examiner.indexOf(fin, i)); };
    for (const morceau of [bloc('function badgeEtat', 'function blocDejaDecidee'), bloc('async function annulerLeRejet', '// ---')]) assert.doesNotMatch(morceau.replace(/'refusee'/g, ''), interdits);
    assert.doesNotMatch(lire('js/modules/achatsfactures/fiche-rejetee-logique.js').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/'(acceptee|refusee|a_valider)'/g, ''), interdits);
    // Aucun prénom : seuls ces mots commencent par une majuscule dans les textes neufs. Le mot « CRM » n'y est pas.
    const textes = Object.values(TEXTES_FICHE_REJETEE).join(' ');
    assert.deepEqual([...new Set(textes.match(/(?<!\p{L})\p{Lu}\p{Ll}+/gu))].sort(), ['Agence', 'Annuler', 'Aucune', 'Chantier', 'En', 'Explication', 'Facture', 'Garder', 'La', 'Le', 'Original', 'Pourquoi', 'Rejetée', 'Réessaie', 'Traitée'].sort());
    assert.doesNotMatch(textes, /CRM/);
  });
});
