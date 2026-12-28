// B6a (22/12/2026) : le LOT de « refaire les cadres » (functions/src/base/factures-reperes-refaire-lot.js), le lanceur sans écran (outils/base/refaire-cadres-lot.mjs) et les deux outils de
// l'assistant. Faux PostgreSQL en mémoire (tests/_refaire-cadres-base.js), exemples anonymes. MÉCANIQUE seulement : portée, ordre, pages, curseur, arrêts, rapport, droits des outils.
// Aucun test ne juge la place d'un cadre (règle du propriétaire du 22/12) : la liste des cadres du jour est donnée. Chaque test commence par le numéro du critère du brief B6a.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import {
  lirePortee, lireSuite, refaireLot, texteRapport, lireRapportEssai, lireRapportLot, totauxVides, PAGE_REFAIRE_MAX, PAGE_REFAIRE_ASSISTANT, BUDGET_REFAIRE_MS, IDS_REFAIRE_MAX, MESSAGE_PORTEE_VIDE,
} from '../functions/src/base/factures-reperes-refaire-lot.js';
import { creerServiceRefaireCadres, refaireCadresFacture, defaireCadresFacture, detailCadres, empreinteDetail, ACTION_REFAIRE_CADRES } from '../functions/src/base/factures-reperes-refaire.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, essayer_refaire_cadres_achat, lancer_refaire_cadres_achat, annuler_ordre_traitee_achat } from '../functions/src/mcp/outils/achats.js';
import { creerAssistantAchats } from '../functions/src/base/assistant-achats.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { fausseBase, cadre, pagesVides, CONFIG, stockageFaux, FOURNISSEUR, uuid } from './_refaire-cadres-base.js';
import { voieEcriture } from '../functions/src/base/factures-reperes-refaire.js';
import { ligneDefaire } from '../functions/src/base/factures-reperes-refaire-lot.js';
import { existsSync } from 'node:fs';

const ADMIN = 'administrateur@exemple.test';
const racine = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, racine), 'utf8');
const ecran = { voie: 'navigateur', email: ADMIN };
const demander = (o) => ({ action: ACTION_REFAIRE_CADRES, ...o });
const code = (c) => (e) => { assert.equal(e.code, c, `code attendu ${c}, reçu ${e.code}`); return true; };
function service(base, { liste = () => [cadre('ligne', 1), cadre('ligne', 2)], comptes = [ADMIN] } = {}) {
  return creerServiceRefaireCadres({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrirConnexion, stockage: stockageFaux, comptes, lirePositions: pagesVides, reperer: liste });
}

describe('B6a refaire les cadres : le lot, le lanceur et l\'assistant (mécanique seulement)', () => {
  test('A6 portée : une seule à la fois, identifiants valides ; le curseur se relit', () => {
    assert.deepEqual(lirePortee({ facture_id: uuid(1) }), { portee: { genre: 'facture', ids: [uuid(1)] } });
    assert.deepEqual(lirePortee({ ids: [uuid(2), uuid(1), uuid(2)] }), { portee: { genre: 'liste', ids: [uuid(2), uuid(1)] } });
    assert.deepEqual(lirePortee({ fournisseur_id: FOURNISSEUR }), { portee: { genre: 'fournisseur', fournisseur: FOURNISSEUR } });
    assert.deepEqual(lirePortee({ tout_l_espace: true }), { portee: { genre: 'espace' } });
    assert.equal(lirePortee({}).erreur, 'portee_absente');
    assert.equal(lirePortee({ facture_id: uuid(1), tout_l_espace: true }).erreur, 'une_seule_portee');
    assert.equal(lirePortee({ facture_id: 'pas-un-uuid' }).erreur, 'portee_invalide');
    assert.equal(lirePortee({ tout_l_espace: 'oui' }).erreur, 'portee_invalide');
    assert.equal(lirePortee({ ids: Array.from({ length: IDS_REFAIRE_MAX + 1 }, (_, i) => uuid(i + 1)) }).erreur, 'portee_invalide');
    assert.deepEqual(lireSuite(`2030-01-02|${uuid(3)}`), { suite: { date: '2030-01-02', id: uuid(3) } });
    assert.equal(lireSuite('2030-01-02').erreur, 'suite_invalide');
  });

  test('A6 fournisseur : par le SIREN de la fiche OU par la fiche reliée ; ordre stable (date décroissante puis identifiant)', async () => {
    const base = fausseBase();
    const a = base.ajouterFacture({ date: '2030-03-01', fournisseur_id: null });                    // retrouvée par son SIREN seul
    const b = base.ajouterFacture({ date: '2030-05-01', fournisseur_siren: null });                 // retrouvée par la fiche seule
    const c = base.ajouterFacture({ date: '2030-05-01' });
    base.ajouterFacture({ fournisseur_id: uuid(99), fournisseur_siren: '000000002' });             // un autre fournisseur
    const r = await service(base).executer(ecran, demander({ fournisseur_id: FOURNISSEUR }));
    assert.deepEqual(r.lignes.map((l) => l.facture_id), [b, c, a], 'même date : identifiant croissant ; puis la date plus ancienne');
    assert.equal(r.suite, null);
    assert.equal(r.reste, 0);
  });

  test('A6 pages de 25 au plus, curseur `suite` et `reste`, une facture après l\'autre, rien sauté ni lu deux fois', async () => {
    const base = fausseBase();
    const tous = Array.from({ length: 30 }, (_, i) => base.ajouterFacture({ date: `2030-01-${String((i % 9) + 1).padStart(2, '0')}` }));
    const s = service(base);
    const p1 = await s.executer(ecran, demander({ tout_l_espace: true }));
    assert.equal(p1.lignes.length, PAGE_REFAIRE_MAX);
    assert.equal(p1.reste, 5);
    assert.equal(typeof p1.suite, 'string');
    const p2 = await s.executer(ecran, demander({ tout_l_espace: true, suite: p1.suite }));
    assert.equal(p2.lignes.length, 5);
    assert.equal(p2.suite, null);
    const vus = [...p1.lignes, ...p2.lignes].map((l) => l.facture_id);
    assert.deepEqual([...vus].sort(), [...tous].sort());
    assert.equal(new Set(vus).size, 30);
    await assert.rejects(s.executer(ecran, demander({ tout_l_espace: true, suite: 'nimporte' })), code('demande_invalide'));
    // Jamais en parallèle : refaireLot attend chaque facture avant la suivante.
    let enCours = 0; let max = 0;
    await refaireLot({ choisir: async () => ({ ids: [uuid(1), uuid(2), uuid(3)], cles: [], suite: null, reste: 0 }),
      faire: async () => { enCours += 1; max = Math.max(max, enCours); await new Promise((r) => setTimeout(r, 2)); enCours -= 1; return { lecture: 'essai' }; } });
    assert.equal(max, 1);
  });

  test('A6 arrêt à la PREMIÈRE erreur inattendue (reprise sur cette facture) ; un refus ou un PDF sans positions est une ligne', async () => {
    const lignes = { [uuid(1)]: { lecture: 'pdf_sans_positions' }, [uuid(2)]: { lecture: 'essai_perime' } };
    const r = await refaireLot({
      choisir: async () => ({ ids: [uuid(1), uuid(2), uuid(3), uuid(4)], cles: ['a|1', 'b|2', 'c|3', 'd|4'], suite: 'd|4', reste: 7 }),
      faire: async (id) => { if (id === uuid(3)) throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); return lignes[id]; },
    });
    assert.equal(r.arret, 'erreur');
    assert.equal(r.code, 'ECONNRESET');
    assert.equal(r.reprendre_a, uuid(3));
    assert.equal(r.suite, 'b|2', 'le curseur repart juste avant la facture en erreur');
    assert.deepEqual(r.lignes.map((l) => l.lecture), ['pdf_sans_positions', 'essai_perime', 'erreur']);
    assert.deepEqual([r.totaux.sans_pdf_lisible, r.totaux.refusees, r.totaux.erreurs, r.totaux.factures_vues], [1, 1, 1, 3]);
    const vide = await refaireLot({ choisir: async () => ({ ids: [], suite: null, reste: 0 }), faire: async () => assert.fail('jamais') });
    assert.deepEqual([vide.arret, vide.phrase], ['vide', MESSAGE_PORTEE_VIDE]);
  });

  test('A11 le rapport : identifiants, mots, nombres, TOTAUX en dernier ; il sert d\'essai pour déplacer ou retirer', () => {
    const lignes = [{ facture_id: uuid(1), etat: 'a_traiter', lecture: 'essai', gagnes: 1, identiques: 2, deplaces_meme_rangee: 1, deplaces_autre_rangee: 1, perdus: 0, numero: 'aucun', avant: { ligne: 3, bl: 0, chantier: 0, facture: 0 } }];
    const texte = texteRapport({ essai: true, niveau: 'essai', portee: { genre: 'espace' }, lignes, totaux: totauxVides(), arret: 'fin' }, { le: '2030-01-01T00:00:00.000Z' });
    const o = JSON.parse(texte);
    assert.equal(Object.keys(o).at(-1), 'totaux');
    const { attendus } = lireRapportEssai(texte);
    assert.deepEqual(attendus.get(uuid(1)), { gagnes: 1, deplaces: 2, perdus: 0 });
    assert.ok(lireRapportEssai(texte.replace('"essai": true', '"essai": false')).erreur, 'un rapport d\'écriture n\'est pas un essai');
    assert.ok(lireRapportEssai('pas du json').erreur);
  });

  test('A11 le lanceur : mince, aucune clé d\'IA, refuse les mauvais arguments AVANT toute connexion', () => {
    const texte = lire('outils/base/refaire-cadres-lot.mjs');
    assert.ok(!/client-ia|reperes-ia|OPENROUTER|nomSecretLecture|clientPour/.test(texte), 'aucune IA');
    for (const option of ['--projet', '--espace', '--port', '--qui', '--rapport', '--ids', '--fournisseur', '--tout-l-espace', '--limite', '--pour-de-bon', '--confirmer', '--accepter-deplaces', '--accepter-perdus', '--essai']) {
      assert.ok(texte.includes(`'${option}'`), option);
    }
    const dossier = mkdtempSync(join(tmpdir(), 'refaire-cadres-'));
    const lancer = (...a) => spawnSync(process.execPath, [new URL('outils/base/refaire-cadres-lot.mjs', racine).pathname, ...a], { encoding: 'utf8', timeout: 20000 });
    const commun = ['--projet', 'projet-essai', '--espace', 'essai', '--port', '5999', '--qui', ADMIN, '--rapport', join(dossier, 'r.json')];
    const cas = [
      [[...commun], 'UNE portée'],
      [[...commun, '--tout-l-espace', '--fournisseur', FOURNISSEUR], 'UNE portée'],
      [[...commun, '--tout-l-espace', '--pour-de-bon'], '--confirmer'],
      [[...commun, '--tout-l-espace', '--accepter-deplaces'], 'avec --pour-de-bon'],
      [[...commun, '--tout-l-espace', '--pour-de-bon', '--confirmer', 'b', '--accepter-perdus'], 'exige --accepter-deplaces'],
      [[...commun, '--tout-l-espace', '--pour-de-bon', '--confirmer', 'b', '--accepter-deplaces'], 'exigent --essai'],
      [['--projet', 'projet-essai', '--espace', 'essai', '--port', '5999', '--qui', ADMIN, '--rapport', new URL('rapport.json', racine).pathname, '--tout-l-espace'], 'dans le dépôt'],
    ];
    for (const [a, attendu] of cas) {
      const r = lancer(...a);
      assert.equal(r.status, 2, `${a.join(' ')} : ${r.stderr}`);
      assert.ok(r.stderr.includes(attendu), `${attendu} / ${r.stderr}`);
    }
  });

  test('A12 l\'assistant : deux outils, sur le modèle de l\'ordre en bloc ; gratuit, « script » au-delà de quelques dizaines', async () => {
    const i = OUTILS_ACHATS.indexOf(annuler_ordre_traitee_achat);
    assert.deepEqual(OUTILS_ACHATS.slice(i + 1, i + 3).map((o) => o.nom), ['essayer_refaire_cadres_achat', 'lancer_refaire_cadres_achat']);
    assert.deepEqual(essayer_refaire_cadres_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(lancer_refaire_cadres_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    for (const o of [essayer_refaire_cadres_achat, lancer_refaire_cadres_achat]) {
      assert.equal(o.stricte, true);
      assert.match(o.description, /Gratuit/);
      assert.match(o.description, /aucune IA/);
      assert.match(o.description, /script/);
    }
    const s = z.strictObject(lancer_refaire_cadres_achat.schema);
    assert.equal(s.safeParse({ factureId: uuid(1) }).success, false, 'OUI obligatoire');
    assert.equal(s.safeParse({ factureId: uuid(1), confirmation: 'oui' }).success, false);
    assert.equal(s.safeParse({ factureId: uuid(1), confirmation: 'OUI', niveau: 'deplacer', deplacesAnnonces: 1, perdusAnnonces: 0 }).success, true);
    assert.equal(z.strictObject(essayer_refaire_cadres_achat.schema).safeParse({ toutLEspace: false }).success, false);
    for (const [v, ok] of [[true, true], [false, false], ["oui", false]]) assert.equal(z.strictObject(lancer_refaire_cadres_achat.schema).safeParse({ factureId: uuid(1), confirmation: "OUI", lignesSeulement: v }).success, ok);
    assert.equal(z.strictObject(essayer_refaire_cadres_achat.schema).safeParse({ factureId: uuid(1), lignesSeulement: true }).success, true);
    // Les outils passent la voie de l'assistant (d'après l'acteur vérifié), jamais celle des arguments.
    const appels = [];
    const faux = { essayerRefaireCadres: async (a) => { appels.push(['essayer', a]); return {}; }, lancerRefaireCadres: async (a) => { appels.push(['lancer', a]); return {}; } };
    const contexte = (args) => ({ achats: () => faux, email: ADMIN, acteur: 'claude-ai-essai', profil: 'complet', args, reserverEcriture: async () => {} });
    await essayer_refaire_cadres_achat.executer(contexte({ fournisseurId: FOURNISSEUR }));
    await lancer_refaire_cadres_achat.executer(contexte({ factureId: uuid(1), confirmation: 'OUI' }));
    assert.equal(appels[0][1].voie, 'assistant_claude');
    assert.equal(appels[0][1].fournisseurId, FOURNISSEUR);
    assert.equal(typeof appels[1][1].reserver, 'function');
  });

  test('A12 l\'assistant branché sur le même service : essai puis « ajouter » avec OUI ; « deplacer » une facture à la fois avec les nombres annoncés', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    base.poser(id, cadre('ligne', 1, { y: 0.2 }));
    const a = creerAssistantAchats({
      lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrirConnexion, estCompteAutorise: async () => true, lireConnexion: async () => null, lireAdresseN8n: async () => '',
      stockage: stockageFaux,
    });
    // Le service de l'assistant lit le PDF par défaut (lirePdf) : ici le faux PDF n'a aucun mot, donc « pdf_sans_positions » : la mécanique (droits, portée, OUI) suffit.
    const qui = { email: COMPTES_BASE[0], voie: 'assistant_claude', profil: 'complet' };
    const essai = await a.essayerRefaireCadres({ ...qui, factureId: id });
    assert.equal(essai.niveau, 'essai');
    assert.equal(essai.lignes[0].lecture, 'pdf_sans_positions');
    assert.match(essai.phrase, /Rien n'a été écrit/);
    await assert.rejects(a.lancerRefaireCadres({ ...qui, factureId: id }), code('confirmation_obligatoire'));
    await assert.rejects(a.lancerRefaireCadres({ ...qui, toutLEspace: true, niveau: 'deplacer', deplacesAnnonces: 1, perdusAnnonces: 0, confirmation: 'OUI' }), code('une_facture'));
    await assert.rejects(a.lancerRefaireCadres({ ...qui, factureId: id, niveau: 'tout', confirmation: 'OUI' }), code('attendu_obligatoire'));
    await assert.rejects(a.essayerRefaireCadres({ ...qui, email: 'autre@exemple.test', factureId: id }), code('reserve'));
    await assert.rejects(a.essayerRefaireCadres({ ...qui, voie: 'assistant', factureId: id }), code('voie_refusee'));
    // LS-3 : l'option traverse l'outil de l'assistant jusqu'à la porte, à l'essai comme au lancement, et la phrase le dit.
    assert.match((await a.essayerRefaireCadres({ ...qui, factureId: id, lignesSeulement: true })).phrase, /^Essai : cadres des LIGNES seulement\./);
    await assert.rejects(a.lancerRefaireCadres({ ...qui, factureId: id, lignesSeulement: true, niveau: 'tout', deplacesAnnonces: 0, perdusAnnonces: 0, confirmation: 'OUI' }), code('lignes_sans_tout'));
    const fait = await a.lancerRefaireCadres({ ...qui, factureId: id, confirmation: 'OUI' });
    assert.equal(fait.niveau, 'ajouter');
    assert.equal(base.actifs(id).length, 1, 'rien d\'écrit sans positions');
  });

  test('A12 les listes figées des outils sont tenues à jour (deux outils de plus)', () => {
    assert.ok(lire('tests/mcp-achats-contestations.test.js').includes("'essayer_refaire_cadres_achat', 'lancer_refaire_cadres_achat'"));
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code
  });
});

// Relecture Fable de la PR (22/12/2026) : historique et « défaire » un lot, lecture préalable sans supposition, budget de temps, détail cadre par cadre, lanceur.
describe('B6a refaire les cadres : historique, défaire, budget, détail (relecture)', () => {
  const geo = (c) => ({ nature: c.nature, page: c.page, x: c.x, y: c.y, largeur: c.largeur, hauteur: c.hauteur });
  const faire = (base, id, niveau, liste, plus = {}) => refaireCadresFacture({ acces: creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion }), config: CONFIG, stockage: stockageFaux,
    factureId: id, niveau, qui: ADMIN, parOu: 'script', lot: 'script:2030-01-01T00:00:00.000Z:0123abcd', lirePositions: pagesVides, reperer: () => liste, ...plus });

  test('R1 historique : la ligne écrite porte le lot et les identifiants posés / archivés ; « défaire » (essai puis pour de bon) remet les cadres comme avant', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 3 });
    base.poser(id, cadre('ligne', 1, { y: 0.2 }));
    base.poser(id, cadre('ligne', 2, { y: 0.4 }));
    const avant = base.actifs(id).map(geo);
    const essai = await faire(base, id, 'essai', [cadre('ligne', 1, { y: 0.21 }), cadre('ligne', 2, { y: 0.4 }), cadre('ligne', 3, { y: 0.6 })]);
    const ecrit = await faire(base, id, 'deplacer', [cadre('ligne', 1, { y: 0.21 }), cadre('ligne', 2, { y: 0.4 }), cadre('ligne', 3, { y: 0.6 })],
      { attendu: { gagnes: essai.gagnes, deplaces: 1, perdus: 0, empreinte: essai.empreinte } });
    assert.equal(ecrit.lecture, 'rangee');
    assert.equal(ecrit.poses.length, 2, 'le déplacé et le gagné');
    assert.equal(ecrit.archives_ids.length, 1, 'l\'ancien cadre du déplacé');
    const j = base.journal.at(-1);
    assert.deepEqual([j.apres.lot, j.apres.poses, j.apres.archives_ids], [ecrit.lot, ecrit.poses, ecrit.archives_ids]);
    // Le rapport du lancement sert à défaire.
    const rapport = texteRapport({ essai: false, niveau: 'deplacer', portee: { genre: 'facture' }, lot: ecrit.lot, lignes: [{ ...ecrit, facture_id: id }], totaux: totauxVides(), arret: 'fin' });
    const lu = lireRapportLot(rapport);
    assert.equal(lu.lot, ecrit.lot);
    assert.deepEqual(lu.factures, [{ facture_id: id, poses: ecrit.poses, archives_ids: ecrit.archives_ids }]);
    assert.ok(lireRapportLot(texteRapport({ essai: true, niveau: 'essai', portee: { genre: 'facture' }, lignes: [], totaux: totauxVides(), arret: 'fin' })).erreur, 'un essai ne se défait pas');
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion });
    const defaire = (ecrire) => defaireCadresFacture({ acces, config: CONFIG, factureId: id, poses: ecrit.poses, archivesIds: ecrit.archives_ids, ecrire, qui: ADMIN, parOu: 'script',
      lot: 'script:2030-01-02T00:00:00.000Z:89abcdef', lotDefait: ecrit.lot });
    const ecritures = base.ecritures.length;
    const e = await defaire(false);
    // Les cadres posés (2) et archivés (1) par le lot, comme avant ; ET les vrais nombres de l'écriture (22/12/2026) : les 3 cadres actifs archivés, 2 reposés (1 ancien + 1 recréé).
    assert.deepEqual([e.lecture, e.dont_poses_du_lot, e.dont_archives_du_lot], ['essai_defaire', 2, 1]);
    assert.deepEqual([e.a_archiver, e.a_reposer, e.recrees_a_l_identique], [3, 2, 1]);
    assert.equal(base.ecritures.length, ecritures, 'l\'essai de défaire n\'écrit rien');
    const d = await defaire(true);
    assert.equal(d.lecture, 'defaite');
    assert.deepEqual([d.archives, d.notes], [e.a_archiver, e.a_reposer], 'l\'écriture fait ce que l\'essai annonce');
    assert.deepEqual(base.actifs(id).map(geo).sort((a, b) => a.y - b.y), avant.sort((a, b) => a.y - b.y), 'les cadres sont comme avant le lot');
    assert.equal(base.journal.at(-1).apres.lot_defait, ecrit.lot);
    assert.equal(base.journal.at(-1).apres.quoi, 'cadres remis comme avant le lot');
    // Défaire une seconde fois : les cadres posés par le lot ne sont plus actifs : refusé, rien d'écrit.
    const n = base.ecritures.length;
    assert.equal((await defaire(true)).lecture, 'deja_change');
    assert.equal(base.ecritures.length, n);
  });

  test('R2 la lecture des autres numéros du fichier en panne : la facture n\'est PAS touchée, elle sort « non traitée » avec sa raison', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    base.panneAutres = true;
    let appelee = false;
    const r = await faire(base, id, 'ajouter', [cadre('ligne', 1)], { reperer: () => { appelee = true; return [cadre('ligne', 1)]; } });
    assert.deepEqual([r.lecture, r.raison], ['non_traitee', 'autres_numeros']);
    assert.equal(appelee, false, 'la règle n\'est jamais appelée avec une liste supposée vide');
    assert.deepEqual(base.ecritures, []);
    assert.deepEqual(base.actifs(id), []);
    const s = service(base);
    const page = await s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }));
    assert.equal(page.totaux.non_traitees, 1);
    assert.equal(page.arret, 'fin', 'une ligne « non traitée » n\'arrête pas le lot');
  });

  test('R3 budget de temps : au-delà, plus aucune facture n\'est commencée ; `suite` reprend juste après, rien sauté ni fait deux fois ; l\'assistant par pages de 10', async () => {
    assert.ok(BUDGET_REFAIRE_MS < 60000, 'la fonction est coupée à 60 s');
    let t = 0;
    const r = await refaireLot({ maintenant: () => t, budgetMs: 1000,
      choisir: async () => ({ ids: [uuid(1), uuid(2), uuid(3)], cles: ['2030-01-03|a', '2030-01-02|b', '2030-01-01|c'], suite: null, reste: 4 }),
      faire: async () => { t += 600; return { lecture: 'essai' }; } });
    assert.deepEqual([r.lignes.length, r.arret, r.coupe, r.suite, r.reste], [2, 'page', 'budget', '2030-01-02|b', 5]);
    // Branché sur le service : budget nul = une facture par appel ; tout est vu une fois.
    const base = fausseBase();
    const tous = Array.from({ length: 3 }, (_, i) => base.ajouterFacture({ date: `2030-01-0${i + 1}` }));
    const s = creerServiceRefaireCadres({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrirConnexion, stockage: stockageFaux, comptes: [ADMIN], lirePositions: pagesVides,
      reperer: () => [cadre('ligne', 1)], budgetMs: 0 });
    const vus = [];
    let suite;
    for (let i = 0; i < 5; i += 1) {
      const p = await s.executer(ecran, demander({ tout_l_espace: true, ...(suite ? { suite } : {}) }));
      vus.push(...p.lignes.map((l) => l.facture_id));
      suite = p.suite;
      if (!suite) break;
    }
    assert.deepEqual([...vus].sort(), [...tous].sort());
    // L'assistant : pages de 10.
    const b2 = fausseBase();
    for (let i = 0; i < 15; i += 1) b2.ajouterFacture();
    const r2 = await service(b2).executerAssistant({ voie: 'assistant_claude', email: ADMIN, profil: 'lecture' }, demander({ tout_l_espace: true }));
    assert.deepEqual([r2.lignes.length, r2.reste, PAGE_REFAIRE_ASSISTANT], [10, 5, 10]);
  });

  test('R4 l\'essai montre le cadre d\'avant et le cadre proposé (une facture) ; une empreinte différente à l\'écriture = « essai_perime », rien d\'écrit', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    base.poser(id, cadre('ligne', 1, { y: 0.2 }));
    base.poser(id, cadre('bl', 2, { y: 0.3 }));
    const liste = [cadre('ligne', 1, { y: 0.205 }), cadre('ligne', 2, { y: 0.5 })];
    const e = (await service(base, { liste: () => liste }).executer(ecran, demander({ facture_id: id }))).lignes[0];
    assert.deepEqual(e.detail.map((d) => [d.nature, d.position, d.classe]), [['bl', 2, 'perdu'], ['ligne', 1, 'deplace_meme_rangee'], ['ligne', 2, 'gagne']]);
    assert.deepEqual([e.detail[1].avant.y, e.detail[1].apres.y], [0.2, 0.205]);
    assert.equal(e.detail[0].apres, null);
    assert.ok(!JSON.stringify(e.detail).includes('L1'), 'aucun texte de la facture');
    assert.equal(e.empreinte, empreinteDetail(e.detail));
    assert.equal(empreinteDetail(detailCadres([], { hors: { gagnes: [], identiques: [], deplaces_meme_rangee: [], deplaces_autre_rangee: [], perdus: [] }, numero: { gagnes: [], identiques: [], deplaces_meme_rangee: [], deplaces_autre_rangee: [], perdus: [] } })).length, 16);
    // Une page entière : l'empreinte seulement (réponse courte).
    const page = (await service(base, { liste: () => liste }).executer(ecran, demander({ tout_l_espace: true }))).lignes[0];
    assert.equal(page.detail, undefined);
    assert.equal(page.empreinte, e.empreinte);
    const s = service(base, { liste: () => liste });
    const faux = await s.executer(ecran, demander({ facture_id: id, niveau: 'tout', attendu: { gagnes: 1, deplaces: 1, perdus: 1, empreinte: '0000000000000000' } }));
    assert.equal(faux.lignes[0].lecture, 'essai_perime');
    assert.deepEqual(base.ecritures, []);
    await assert.rejects(s.executer(ecran, demander({ facture_id: id, niveau: 'tout', attendu: { deplaces: 1, perdus: 1, empreinte: 'pas-une-empreinte' } })), code('attendu_obligatoire'));
    const bon = await s.executer(ecran, demander({ facture_id: id, niveau: 'tout', attendu: { gagnes: 1, deplaces: 1, perdus: 1, empreinte: e.empreinte } }));
    assert.equal(bon.lignes[0].lecture, 'rangee');
    // Le lot se reprend d'un appel à l'autre (pages suivantes) ; un lot mal formé est refusé.
    await assert.rejects(s.executer(ecran, demander({ facture_id: id, lot: 'nimporte' })), code('demande_invalide'));
    assert.equal((await s.executer(ecran, demander({ facture_id: id, lot: bon.lot }))).lot, bon.lot);
    // Le rapport d'essai garde l'empreinte pour le lanceur.
    const { attendus } = lireRapportEssai(texteRapport({ essai: true, niveau: 'essai', portee: { genre: 'facture' }, lignes: [{ ...e, facture_id: id }], totaux: totauxVides(), arret: 'fin' }));
    assert.equal(attendus.get(id).empreinte, e.empreinte);
  });

  test('R4 le lanceur : base d\'essai, administrateur seul, « défaire » ; refus AVANT toute connexion ; rapport au fil de l\'eau', () => {
    const texte = lire('outils/base/refaire-cadres-lot.mjs');
    for (const option of ['--environnement', '--defaire']) assert.ok(texte.includes(`'${option}'`), option);
    assert.match(texte, /nomsSecretsPorte\(environnement\)\.porte/);
    assert.match(texte, /finally \{\n {2}ecrireRapport\(\);/, 'le rapport s\'écrit aussi à l\'arrêt sur une erreur');
    assert.ok((texte.match(/ecrireRapport\(\);/g) ?? []).length >= 4, 'au départ, après chaque page ou facture, et à l\'arrêt');
    const dossier = mkdtempSync(join(tmpdir(), 'refaire-cadres-'));
    const lancer = (...a) => spawnSync(process.execPath, [new URL('outils/base/refaire-cadres-lot.mjs', racine).pathname, ...a], { encoding: 'utf8', timeout: 20000 });
    const commun = ['--projet', 'projet-essai', '--espace', 'essai', '--port', '5999', '--rapport', join(dossier, 'r.json')];
    const cas = [
      [[...commun, '--qui', ADMIN, '--tout-l-espace', '--environnement', 'preprod'], '--environnement'],
      [[...commun, '--qui', ADMIN, '--tout-l-espace'], 'réservé à l\'administrateur'],
      [[...commun, '--qui', ADMIN, '--defaire', join(dossier, 'x.json'), '--tout-l-espace'], 'UNE portée'],
      [[...commun, '--qui', ADMIN, '--defaire', join(dossier, 'x.json'), '--pour-de-bon', '--confirmer', 'b', '--accepter-deplaces', '--essai', join(dossier, 'e.json')], '--defaire ne se combine'],
    ];
    for (const [a, attendu] of cas) {
      const r = lancer(...a);
      assert.equal(r.status, 2, `${a.join(' ')} : ${r.stderr}`);
      assert.ok(r.stderr.includes(attendu), `${attendu} / ${r.stderr}`);
    }
  });
});

describe('Défaire : l\'essai dit la vérité ; le journal dit qui a lancé (premier usage réel, 22/12/2026)', () => {
  const LOT = 'script:2030-01-01T00:00:00.000Z:0123abcd';
  const faire = (base, id, niveau, liste, plus = {}) => refaireCadresFacture({ acces: creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion }), config: CONFIG, stockage: stockageFaux,
    factureId: id, niveau, qui: ADMIN, parOu: 'script', lot: LOT, lirePositions: pagesVides, reperer: () => liste, ...plus });
  const defaire = (base, id, ecrit, ecrire) => defaireCadresFacture({ acces: creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion }), config: CONFIG, factureId: id, poses: ecrit.poses,
    archivesIds: ecrit.archives_ids, ecrire, qui: ADMIN, parOu: 'script', lot: 'script:2030-01-02T00:00:00.000Z:89abcdef', lotDefait: ecrit.lot });

  test('DF2 essai du défaire = réel, lot « ajouter » (le cas mesuré : 1 cadre posé sur une facture qui en avait déjà) : mêmes nombres archivés et reposés', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 4 });
    for (const p of [1, 2, 3]) base.poser(id, cadre('ligne', p, { y: p / 10 }));
    const ecrit = await faire(base, id, 'ajouter', [1, 2, 3, 4].map((p) => cadre('ligne', p, { y: p / 10 })));
    assert.deepEqual([ecrit.lecture, ecrit.poses.length, ecrit.archives_ids.length], ['rangee', 1, 0]);
    const e = await defaire(base, id, ecrit, false);
    assert.deepEqual([e.lecture, e.a_archiver, e.a_reposer, e.dont_poses_du_lot, e.dont_archives_du_lot, e.recrees_a_l_identique], ['essai_defaire', 4, 3, 1, 0, 3]);
    assert.match(ligneDefaire(id, e), /à archiver 4 \(dont 1 posé\(s\) par le lot\) · à reposer en copie, nouveaux identifiants 3 \(dont 0 archivé\(s\) par le lot, 3 recréé\(s\) à l'identique\)/);
    const d = await defaire(base, id, ecrit, true);
    assert.deepEqual([d.lecture, d.archives, d.notes, d.a_archiver, d.a_reposer], ['defaite', 4, 3, 4, 3], 'mêmes nombres que l\'essai');
    assert.deepEqual([d.poses.length, d.archives_ids.length], [3, 4]);
    assert.equal(base.actifs(id).length, 3);
  });

  test('DF2 essai du défaire = réel même avec un cadre que la base ne repose pas (ligne d\'éco-contribution) : il n\'est pas compté dans « à reposer »', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 3, eco: [2] });
    base.poser(id, cadre('ligne', 1, { y: 0.1 }));
    base.poser(id, cadre('ligne', 2, { y: 0.2 }));   // un ancien cadre (lecture passée) sur la ligne d'éco-contribution
    const ecrit = await faire(base, id, 'ajouter', [cadre('ligne', 1, { y: 0.1 }), cadre('ligne', 3, { y: 0.3 })]);
    assert.equal(ecrit.poses.length, 1);
    const e = await defaire(base, id, ecrit, false);
    assert.deepEqual([e.a_archiver, e.a_reposer], [3, 1]);
    const d = await defaire(base, id, ecrit, true);
    assert.deepEqual([d.lecture, d.archives, d.notes], ['defaite', e.a_archiver, e.a_reposer]);
    // Un refus n'écrit rien et le dit : 0 archivé, 0 reposé.
    const n = base.ecritures.length;
    const r = await defaire(base, id, ecrit, true);
    assert.deepEqual([r.lecture, r.a_archiver, r.a_reposer], ['deja_change', 0, 0]);
    assert.equal(base.ecritures.length, n);
  });

  test('DF6 journal : la personne de --qui (qui ET lance_par), le canal (« script ») et le lot, sur refaire ET sur défaire ; plus « robot:lecture » à la place de la personne', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    base.poser(id, cadre('ligne', 1, { y: 0.1 }));
    const ecrit = await faire(base, id, 'ajouter', [cadre('ligne', 1, { y: 0.1 }), cadre('ligne', 2, { y: 0.2 })]);
    await defaire(base, id, ecrit, true);
    assert.equal(base.journal.length, 2);
    for (const [j, quoi] of [[base.journal[0], 'cadres refaits'], [base.journal[1], 'cadres remis comme avant le lot']]) {
      assert.equal(j.apres.quoi, quoi);
      assert.equal(j.qui, ADMIN, `${quoi} : qui = la personne`);
      assert.equal(j.utilisateur, ADMIN, `${quoi} : la base écrit au nom de la personne (qui du journal automatique, archive_par)`);
      assert.deepEqual([j.role, j.parOu], ['robot_lecture', 'robot:lecture'], `${quoi} : la voie technique reste celle de la lecture des factures (garde de la base)`);
      assert.equal(j.apres.lance_par, ADMIN);
      assert.equal(j.apres.demandee_par_ou, 'script');
    }
    assert.equal(base.journal[0].apres.lot, LOT);
    assert.deepEqual([base.journal[1].apres.lot, base.journal[1].apres.lot_defait], ['script:2030-01-02T00:00:00.000Z:89abcdef', LOT]);
    // L'écran et l'assistant : la personne contrôlée, comme avant.
    const b2 = fausseBase();
    const id2 = b2.ajouterFacture({ lignes: 1 });
    await creerServiceRefaireCadres({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b2.ouvrirConnexion, stockage: stockageFaux, comptes: [ADMIN], lirePositions: pagesVides,
      reperer: () => [cadre('ligne', 1)] }).executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_REFAIRE_CADRES, facture_id: id2, niveau: 'ajouter' });
    assert.deepEqual([b2.journal[0].qui, b2.journal[0].utilisateur, b2.journal[0].apres.lance_par, b2.journal[0].apres.demandee_par_ou], [ADMIN, ADMIN, ADMIN, 'ecran']);
  });

  test('DF6 sans e-mail de la personne, aucune écriture : voieEcriture refuse « robot:lecture », un texte vide, un nom sans @', async () => {
    assert.deepEqual({ ...voieEcriture(' Administrateur@Exemple.test ') }, { voie: 'robot_lecture', utilisateur: ADMIN });
    for (const q of ['robot:lecture', '', 'n8n', undefined, 'a@b']) assert.throws(() => voieEcriture(q), TypeError, String(q));
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 1 });
    await assert.rejects(faire(base, id, 'ajouter', [cadre('ligne', 1)], { qui: 'robot:lecture' }), TypeError);
    assert.deepEqual(base.ecritures, []);
    await assert.rejects(defaireCadresFacture({ acces: creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion }), config: CONFIG, factureId: id, poses: [], archivesIds: [], ecrire: true, qui: '' }), TypeError);
  });

  test('DF2 l\'aide (--help) dit en clair ce que fait « défaire » pour chaque niveau', () => {
    const r = spawnSync(process.execPath, [new URL('outils/base/refaire-cadres-lot.mjs', racine).pathname, '--help'], { encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, r.stderr);
    for (const morceau of ['ARCHIVE TOUS les cadres actifs', 'NOUVEAUX identifiants', 'lot « ajouter »', 'lot « deplacer »', 'lot « tout »', 'mêmes nombres que l\'écriture', 'qui = l\'e-mail donné par --qui'])
      assert.ok(r.stdout.includes(morceau), morceau);
  });

  test('DF7 plateforme clients : la porte « refaire les cadres » n\'y existe pas (pas de dossier base/), rien à aligner', () => {
    assert.equal(existsSync(new URL('functions-plateforme/src/base', racine)), false);
    assert.ok(lire('.github/A-FAIRE.md').length > 0);
  });
});
