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
  lirePortee, lireSuite, refaireLot, texteRapport, lireRapportEssai, totauxVides, PAGE_REFAIRE_MAX, IDS_REFAIRE_MAX, MESSAGE_PORTEE_VIDE,
} from '../functions/src/base/factures-reperes-refaire-lot.js';
import { creerServiceRefaireCadres, ACTION_REFAIRE_CADRES } from '../functions/src/base/factures-reperes-refaire.js';
import { OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, essayer_refaire_cadres_achat, lancer_refaire_cadres_achat, annuler_ordre_traitee_achat } from '../functions/src/mcp/outils/achats.js';
import { creerAssistantAchats } from '../functions/src/base/assistant-achats.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { fausseBase, cadre, pagesVides, CONFIG, stockageFaux, FOURNISSEUR, uuid } from './_refaire-cadres-base.js';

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
    const fait = await a.lancerRefaireCadres({ ...qui, factureId: id, confirmation: 'OUI' });
    assert.equal(fait.niveau, 'ajouter');
    assert.equal(base.actifs(id).length, 1, 'rien d\'écrit sans positions');
  });

  test('A12 les listes figées des outils sont tenues à jour (deux outils de plus)', () => {
    assert.ok(lire('tests/mcp-achats-contestations.test.js').includes("'essayer_refaire_cadres_achat', 'lancer_refaire_cadres_achat'"));
    assert.equal(OUTILS_ACHATS.length, 75);
  });
});
