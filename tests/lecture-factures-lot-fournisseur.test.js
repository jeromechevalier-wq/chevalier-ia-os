// C3 (22/12/2026) : relire par le code les factures d'un fournisseur qui a sa règle, PUIS refaire leurs cadres (niveau « ajouter »), un lot de 10 au plus, une commande par lot.
// Critères C3-1 à C3-14 du brief. MÉCANIQUE seulement : lignes anonymes (« L1 », quantité 1, prix 100), lecture du PDF DONNÉE (fonction injectée) ; aucun test ne dit qu'un cadre
// « est au bon endroit » ni qu'une facture « est bien lue » (cela se juge sur les vraies factures, hors du dépôt).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { relireParCode } from '../functions/src/base/relecture-facture.js';
import {
  decouperEnLots, lotNumero, jugerRecul, ligneJuste, enchainerLot, lirePretes, texteRapportLot, resumeLot, manquesDeCadres, estEcoContribution,
  TAILLE_LOT, NIVEAU_CADRES_LOT, SQL_FACTURES_DU_LOT, SQL_HORS_LOT,
} from '../functions/src/base/lot-fournisseur.js';
import { CONFIG, JEROME, F1, F2, F3, ligne, facture, lecture, fauxMonde } from './faux-relecture-code.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(path.join(racine, f), 'utf8');
const ROBOT = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
const ROUTINE = { voie: 'routine', utilisateur: 'robot:routine' };
const id = (k) => `${String(k).padStart(8, '0')}-0000-4000-8000-000000000000`;
const IDS = (nb) => Array.from({ length: nb }, (_, i) => id(i + 1));

/** Un bilan de relireParCode (formes réelles) ; `prevue` : la fiche prévue de l'essai (avant / après). */
const bilan = (factureId, resultat, plus = {}) => ({ factureId, resultat, mots: resultat.split('+'), raisons: [], signalements: [], ecrit: !['identique', 'gardee'].includes(resultat), fiche: true,
  lignes: { avant: 1, apres: 1 }, liens: { reportes: 0, reliees: 0, articles_crees: 0, sans_article: 0 }, liens_a_refaire: false, ...plus });
const fiche = (avant, apres, { type = 'facture', typeApres = type, ht = 100 } = {}) => ({ avant: { entete: { montant_ht: ht, type_document: type }, lignes: avant },
  apres: { entete: { montant_ht: ht, type_document: typeApres }, lignes: apres } });
const cadres = (lecture, plus = {}) => ({ lecture, etat: 'a_valider', avant: { ligne: 1 }, gagnes: 0, identiques: 1, deplaces_meme_rangee: 0, deplaces_autre_rangee: 0, perdus: 0, ...plus });

describe('C3-1 : des lots de 10 factures au plus, d\'un seul fournisseur', () => {
  test('C3-1 un lot de plus de 10 factures est coupé en lots de 10', async () => {
    assert.equal(TAILLE_LOT, 10);
    const lots = decouperEnLots(IDS(23));
    assert.deepEqual(lots.map((l) => l.length), [10, 10, 3]);
    assert.deepEqual(lotNumero(IDS(23), 2).ids, IDS(23).slice(10, 20));
    assert.deepEqual([lotNumero(IDS(23), 3).total, lotNumero(IDS(23), 4).erreur, lotNumero([], 1).erreur, lotNumero(IDS(3), 0).erreur], [3, 'lot_absent', 'vide', 'numero_invalide']);
    assert.deepEqual(decouperEnLots(IDS(12), 50).map((l) => l.length), [10, 2], 'jamais plus de 10, même si on le demande');
    await assert.rejects(() => enchainerLot({ ids: IDS(11), relire: async () => {}, refaire: async () => {} }), /10 factures au plus/);
    // Le lanceur ne prend que les factures RATTACHÉES à une fiche fournisseur (les autres sont comptées, jamais prises).
    assert.match(SQL_FACTURES_DU_LOT, /i\.fournisseur_id is not null\) as rattachee/);
    assert.match(lire('outils/base/lot-fournisseur.mjs'), /filter\(\(r\) => r\.rattachee === true\)/);
  });
});

describe('C3-2 : essai par défaut ; l\'écriture exige la confirmation exacte', () => {
  test('C3-2 sans confirmation exacte rien n\'est écrit', async () => {
    const vus = [];
    const r = await enchainerLot({ ids: [F1, F2], relire: async (x, o) => { vus.push(['relire', o.essai]); return bilan(x, 'identique'); },
      refaire: async (x, o) => { vus.push(['cadres', o.niveau]); return cadres('essai'); } });
    assert.equal(r.essai, true);
    assert.deepEqual(vus, [['relire', true], ['relire', true], ['cadres', 'essai'], ['cadres', 'essai']], 'essai : rien n\'est demandé pour de bon');
    await assert.rejects(() => enchainerLot({ ids: [F1], essai: false, relire: async () => {}, refaire: async () => {} }), /exige le résultat de l'essai/);
    // Le lanceur : --pour-de-bon sans --confirmer ni --essai s'arrête AVANT toute connexion (aucun secret lu, aucune base ouverte).
    const p = spawnSync(process.execPath, [path.join(racine, 'outils/base/lot-fournisseur.mjs'), '--projet', 'projet-essai', '--espace', 'espace-essai', '--port', '5599', '--qui', JEROME,
      '--regle', 'simc', '--rapport', path.join(tmpdir(), 'r.json'), '--pour-de-bon'], { encoding: 'utf8', timeout: 20000 });
    assert.equal(p.status, 2);
    assert.match(p.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : --pour-de-bon exige --confirmer <nom exact de la base> et --essai/);
    const src = lire('outils/base/lot-fournisseur.mjs');
    assert.match(src, /if \(pourDeBon && confirmer !== config\.base\) arret\(1/, 'le nom exact de la base est contrôlé contre la configuration lue');
    assert.ok(src.indexOf('confirmer !== config.base') < src.indexOf('creerOuvreurCloudSql({'), 'contrôle avant la première connexion');
  });
});

describe('C3-3 : gratuit', () => {
  test('C3-3 un appel d\'IA arrête le lot et aucun fichier neuf n\'importe le client d\'IA', async () => {
    let appels = 0; const vus = [];
    const r = await enchainerLot({ ids: [F1, F2, F3], appelsIa: () => appels,
      relire: async (x) => { vus.push(x); if (x === F2) appels += 1; return bilan(x, 'identique'); }, refaire: async () => { vus.push('cadres'); return cadres('essai'); } });
    assert.deepEqual([r.arret, r.etape, vus], ['arret', 3, [F1, F2]], 'arrêt dès la facture où une IA a répondu ; aucun cadre');
    assert.equal(r.totaux.appels_ia, 1);
    assert.match(resumeLot(r).at(-1), /^LOT_ARRET étape 3 : un appel à une IA a été constaté/);
    for (const f of ['functions/src/base/lot-fournisseur.js', 'outils/base/lot-fournisseur.mjs', 'outils/base/lot-fournisseur.sh']) {
      const t = lire(f);
      assert.doesNotMatch(t, /openrouter|client-ia|lecture-ia|lire-ia|reperage-ia|nomSecretLecture|OPENROUTER/i, `${f} n'importe aucun client ni secret d'IA`);
    }
    const imports = [...lire('functions/src/base/lot-fournisseur.js').matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]).sort();
    assert.deepEqual(imports, ['./lecture-factures/eco-contribution.js', './porte-requetes.js', './relecture-facture.js'], 'la logique du lot n\'importe ni moteur, ni client d\'IA, ni base (faitLeHT : le même contrôle que la relecture)');
    // Le lanceur donne à la lecture une porte fermée (qui lève toujours) et compte toute lecture qui se dirait faite par une IA.
    assert.match(lire('outils/base/lot-fournisseur.mjs'), /completer: async \(\) => \{ throw new Error\('sans IA'\); \}/);
  });
});

describe('C3-4 : une ligne touchée par une personne', () => {
  const TOT = { montant_ht: 300, montant_tva: 60, montant_ttc: 360 };
  const f3 = (plus = {}) => facture({ lignes: [ligne(1), ligne(2), ligne(3)], affiche: { ...TOT, extraction: { lecture: 'code', lignes_lues: [100, 100, 100], fournisseur: { siren: '000000001' } } },
    touchees: { 2: 'reponse_ligne' }, ...plus });
  const relues = () => lecture({ scan: TOT, lignes: [ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3, { quantite: 2, prix: 50 })] });
  const lanceur = (m) => {
    const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
    return (factureId, { essai }) => relireParCode({ lireFacture: m.lireFacture, acces, robot: ROBOT, routine: ROUTINE, config: CONFIG, factureId, qui: JEROME, parOu: 'lot', stockage: m.stockage,
      versionRegles: 'v', ecrire: !essai, detail: essai });
  };
  test('C3-4 la ligne touchée est intacte et le doute ne remplace rien', async () => {
    const m = fauxMonde({ factures: { [F1]: f3() }, lu: { [F1]: relues() }, installee141: true });
    const relire = lanceur(m);
    const essai = await enchainerLot({ ids: [F1], relire, refaire: async () => cadres('essai') });
    assert.equal(essai.factures[0].prete, true, 'la relecture qui garde la ligne touchée est prête');
    const { pretes } = lirePretes(texteRapportLot(essai));
    const r = await enchainerLot({ ids: [F1], essai: false, pretes, relire, refaire: async () => cadres('rien_a_faire') });
    assert.equal(r.arret, 'fin');
    assert.equal(m.monde[F1].lignes[1].id, 'ligne-2', 'même identifiant : la ligne touchée n\'est ni remplacée ni archivée');
    assert.deepEqual(m.monde[F1].lignes.map((l) => l.id), ['neuve-1', 'ligne-2', 'neuve-3']);
    assert.equal(r.totaux.lignes_gardees, 1);
    // Le doute : la base ne retrouve pas la ligne touchée à coup sûr → AUCUNE ligne remplacée, la facture est gardée, le lot continue.
    const m2 = fauxMonde({ factures: { [F1]: f3() }, lu: { [F1]: relues() }, installee141: true,
      erreurRemplacer: Object.assign(new Error('introuvable'), { detail: 'ligne_touchee_introuvable', hint: 'jumelle' }) });
    const r2 = await enchainerLot({ ids: [F1], essai: false, pretes, relire: lanceur(m2), refaire: async () => cadres('rien_a_faire') });
    assert.equal(m2.ecritures.remplacements.length, 0, 'rien de remplacé');
    assert.deepEqual(m2.monde[F1].lignes.map((l) => l.id), ['ligne-1', 'ligne-2', 'ligne-3']);
    assert.equal(r2.factures[0].relecture.resultat, 'gardee');
    assert.equal(r2.arret, 'fin');
  });
});

describe('C3-5 : niveau « ajouter » seulement', () => {
  test('C3-5 le niveau ajouter ne touche aucun cadre existant', async () => {
    assert.equal(NIVEAU_CADRES_LOT, 'ajouter');
    const niveaux = [];
    const r = await enchainerLot({ ids: [F1], essai: false, pretes: new Map([[F1, 'lignes_remplacees']]),
      relire: async (x, o) => bilan(x, 'lignes_remplacees', o.essai ? { fiche_prevue: fiche([ligne(1)], [ligne(1)]) } : {}),
      refaire: async (x, o) => { niveaux.push(o.niveau); return cadres('rangee', { gagnes: 3, deplaces_meme_rangee: 1, deplaces_autre_rangee: 1, perdus: 2, notes: 3 }); } });
    assert.deepEqual(niveaux, ['ajouter'], 'jamais « deplacer » ni « tout » dans un lot');
    assert.deepEqual([r.totaux.gagnes, r.totaux.deplaces, r.totaux.perdus, r.totaux.cadres_ecrits], [3, 2, 2, 1], 'déplacés et perdus comptés, pas appliqués');
    assert.match(resumeLot(r).join('\n'), /aucun cadre existant n'a bougé/);
    // Le lanceur ne passe à refaireCadresFacture que le niveau reçu de l'enchaînement, sans attendu d'essai (« deplacer » / « tout » l'exigeraient).
    assert.doesNotMatch(lire('outils/base/lot-fournisseur.mjs'), /accepter-deplaces|'deplacer'|'tout'/);
  });
});

describe('C3-6 : le jugement « recul », par contenu', () => {
  test('C3-6 jugerRecul compare par contenu', () => {
    const L = (n, plus = {}) => ({ ...ligne(n), ...plus });
    // Une référence corrigée n'est pas un recul.
    assert.deepEqual(jugerRecul(fiche([L(1, { reference_fournisseur: 'AB1' })], [L(1, { reference_fournisseur: 'AB 1X' })])), { recul: false, raisons: [] });
    // Un champ qui devient vide n'est pas un recul quand l'ancienne valeur se retrouve dans une autre colonne.
    assert.equal(jugerRecul(fiche([L(1, { unite: 'SAC', designation: 'L1' })], [L(1, { unite: null, designation: 'L1 SAC' })])).recul, false);
    // … mais c'en est un quand elle ne se retrouve nulle part.
    assert.deepEqual(jugerRecul(fiche([L(1, { unite: 'KG' })], [L(1, { unite: null })])).raisons, ['champ_rempli_devenu_vide']);
    // Une valeur juste remplacée par une fausse.
    assert.ok(ligneJuste(L(1)));
    assert.deepEqual(jugerRecul(fiche([L(1)], [L(1, { quantite: 3 })])).raisons, ['ligne_juste_devenue_fausse']);
    // Mêmes quantité, prix et montant, une remise relevée en plus : aucune valeur rangée ne change, pas un recul par le calcul.
    assert.equal(jugerRecul(fiche([L(1)], [L(1, { remise_pct: 30 })])).recul, false);
    // La somme des lignes ≠ total HT (au-delà d'un centime par ligne plus un).
    assert.deepEqual(jugerRecul(fiche([L(1)], [L(1, { montant_ht: 99.95, prix: 99.95, prix_unitaire_ht: 99.95 })])).raisons, ['somme_differente_du_total']);
    // Un nombre de lignes différent dont la somme fait le total : pas un recul.
    assert.equal(jugerRecul(fiche([L(1)], [L(1, { montant_ht: 60, prix_unitaire_ht: 60 }), L(2, { montant_ht: 40, prix_unitaire_ht: 40 })])).recul, false);
    // Une ligne corrigée par une personne qui ne se retrouve pas à l'identique.
    assert.deepEqual(jugerRecul(fiche([L(1, { champs_corriges: ['quantite'] })], [L(1, { designation: 'autre' })])).raisons, ['ligne_touchee_changee']);
    // Relecture Fable : une ligne NÉGATIVE (remise, reprise) compte avec son signe, et 1 centime d'arrondi par ligne est toléré (même contrôle que la relecture).
    assert.equal(jugerRecul(fiche([L(1)], [L(1, { montant_ht: 120, prix_unitaire_ht: 120 }), L(2, { montant_ht: -20, prix_unitaire_ht: -20 })])).recul, false);
    assert.equal(jugerRecul(fiche([L(1)], [L(1, { montant_ht: 100.01, prix_unitaire_ht: 100.01 })])).recul, false);
    // Un NOMBRE vidé est toujours un recul, même si « 25 KG » traîne dans la désignation.
    assert.deepEqual(jugerRecul(fiche([L(1, { quantite: 2, prix_unitaire_ht: 50 })], [L(1, { quantite: null, prix_unitaire_ht: 50, designation: 'L1 25 KG' })])).raisons, ['champ_rempli_devenu_vide']);
    // Un texte retrouvé seulement en morceau de mot ne compte pas.
    assert.deepEqual(jugerRecul(fiche([L(1, { unite: 'SAC' })], [L(1, { unite: null, designation: 'L1 SACHET' })])).raisons, ['champ_rempli_devenu_vide']);
    // Toutes les lignes perdues ; des lignes sans total pour les juger.
    assert.ok(jugerRecul(fiche([L(1)], [])).raisons.includes('lignes_perdues'));
    assert.ok(jugerRecul(fiche([L(1)], [L(1)], { ht: null })).raisons.includes('total_absent'));
    // Une ligne sans les trois nombres ne se juge pas (ni juste ni fausse).
    assert.equal(ligneJuste(L(1, { quantite: null })), null);
  });
  test('C3-6 dans le lot : une facture en recul est mise de côté et n\'est pas écrite', async () => {
    const ecrits = [];
    const relire = async (x, o) => { if (!o.essai) ecrits.push(x); return bilan(x, 'lignes_remplacees', o.essai ? { fiche_prevue: fiche([ligne(1)], [{ ...ligne(1), quantite: 3 }]) } : {}); };
    const essai = await enchainerLot({ ids: [F1], relire, refaire: async () => cadres('essai') });
    assert.deepEqual([essai.factures[0].prete, essai.factures[0].reculs, essai.totaux.reculs], [false, ['ligne_juste_devenue_fausse'], 1]);
    const r = await enchainerLot({ ids: [F1], essai: false, pretes: new Map([[F1, 'lignes_remplacees']]), relire, refaire: async () => cadres('rien_a_faire') });
    assert.deepEqual([ecrits, r.factures[0].de_cote, r.totaux.de_cote], [[], 'recul', 1], 'l\'essai du jour redit « recul » : rien n\'est écrit');
    // Relecture Fable : une facture en recul à l'essai est rangée « de côté » dans le rapport ; à l'écriture, ni relecture ni cadre, jamais « rien à relire ».
    assert.equal(essai.factures[0].de_cote, 'recul');
    const { pretes, deCote } = lirePretes(texteRapportLot(essai));
    const faits = [];
    const r2 = await enchainerLot({ ids: [F1], essai: false, pretes, deCote, relire: async () => { faits.push('relire'); }, refaire: async () => { faits.push('cadres'); } });
    assert.deepEqual([faits, r2.factures[0].de_cote, r2.totaux.de_cote, r2.totaux.reculs, r2.totaux.rien_a_relire], [[], 'recul', 1, 1, 0]);
  });
});

describe('C3e : une référence qui était le numéro du bon n\'est pas un recul', () => {
  const VIDE = ['champ_rempli_devenu_vide'];
  const L = (n, plus = {}) => ({ ...ligne(n), ...plus });
  const bon = (numero, de = 1, a = de) => ({ numero, premiere_ligne: de, derniere_ligne: a });
  /** Une fiche d'une ligne (100 €) dont la référence `ref` est vidée ; `bons` : ceux de la nouvelle lecture. */
  const videe = (ref, bons, { avant = {}, apres = {} } = {}) => {
    const f = fiche([L(1, { reference_fournisseur: ref, ...avant })], [L(1, { reference_fournisseur: null, ...apres })]);
    return { avant: f.avant, apres: { ...f.apres, bons } };
  };
  const raisons = (...x) => jugerRecul(videe(...x)).raisons;

  test('RB-1 la référence vidée est le numéro du bon qui couvre la ligne : pas de recul', () => {
    assert.deepEqual(jugerRecul(videe('70001', [bon('70001')])), { recul: false, raisons: [] });
    assert.deepEqual(raisons('70001', [bon('70004', 2, 4), bon(70001, 1, 1)]), [], 'un numéro rangé en nombre, un autre bon plus loin');
  });
  test('RB-2 la référence vidée contient le numéro du bon et autre chose : recul (égalité stricte)', () => {
    assert.deepEqual(raisons('AB 800001P', [bon('800001P')]), VIDE);
    assert.deepEqual(raisons('800001p', [bon(' 800001P ')]), [], 'casse et espaces autour ne comptent pas');
  });
  test('RB-3 le bon qui couvre la ligne porte un autre numéro : recul', () => {
    assert.deepEqual(raisons('70001', [bon('70003')]), VIDE);
    // Le bon d'AVANT ne compte jamais : seule la nouvelle lecture dit où la valeur est passée.
    const f = videe('70001', [bon('70003')]);
    f.avant.bons = [bon('70001')];
    assert.deepEqual(jugerRecul(f).raisons, VIDE);
    // Le sens inverse (la référence contenue dans un numéro plus long) n'est pas prouvé.
    assert.deepEqual(raisons('70001', [bon('AB 70001')]), VIDE);
  });
  test('RB-4 le bon porte ce numéro mais couvre d\'autres lignes : recul', () => {
    assert.deepEqual(raisons('70001', [bon('70001', 2, 3)]), VIDE);
    assert.deepEqual(raisons('70001', [bon('70001', 1, 2), bon('70003', 1, 1)]), VIDE, 'deux bons sur la même ligne : le doute reste un recul');
  });
  test('RB-5 numéro de bon trop court ou collé dans un mot plus long : recul', () => {
    assert.deepEqual(raisons('603', [bon('603')]), VIDE);
    assert.deepEqual(raisons('X70001Y', [bon('70001')]), VIDE);
  });
  test('RB-6 bons absents ou incomplets : recul, sans plantage', () => {
    for (const bons of [undefined, null, [], 'texte', {}, [null], [{ numero: '70001' }], [{ numero: '70001', derniere_ligne: 1 }], [{ numero: '70001', premiere_ligne: null, derniere_ligne: 1 }],
      [{ numero: '70001', premiere_ligne: 1 }], [{ premiere_ligne: 1, derniere_ligne: 1 }], [bon('')]]) assert.deepEqual(raisons('70001', bons), VIDE, JSON.stringify(bons));
    assert.deepEqual(raisons('70001', [bon('70001', 0, 9)], { apres: { position: null } }), VIDE, 'une ligne sans position n\'est couverte par aucun bon');
  });
  test('RB-7 un nombre vidé, une désignation ou une unité vidée restent un recul', () => {
    assert.deepEqual(raisons('70001', [bon('70001')], { apres: { quantite: null } }), VIDE);
    assert.deepEqual(raisons('70001', [bon('70001')], { avant: { unite: '70001' }, apres: { unite: null } }), VIDE, 'la règle ne vaut que pour la référence');
    assert.deepEqual(raisons('70001', [bon('70001')], { avant: { designation: '70001' }, apres: { designation: null } }), VIDE);
  });
  test('RB-9 la référence vidée était le contrat du bloc (avec ou sans « Ctr: ») : pas de recul ; un autre contrat, un autre bloc, ou un contrat pas relu : recul', () => {
    const bloc = (contrat, de = 1, a = de) => ({ ...bon('2026.11 PERSONNE INVENTEE', de, a), type: 'INT', contrat });
    for (const ref of ['Ctr:0001', 'Ctr : 0001', '0001']) assert.deepEqual(raisons(ref, [bloc('0001')]), [], ref);
    for (const bons of [[bloc('0002')], [bloc('0001', 2, 3)], [bloc(null)], [bloc('')], [bloc('0001', 1, 2), bloc('0001')]]) assert.deepEqual(raisons('Ctr:0001', bons), VIDE, JSON.stringify(bons));
    assert.deepEqual([raisons('Ctr:12', [bloc('12')]), raisons('Ctr:0001 X', [bloc('0001')])], [VIDE, VIDE]);
    assert.deepEqual(raisons('Ctr:0001', [bloc('0001')], { avant: { unite: 'h' }, apres: { unite: null } }), VIDE, 'l\'unité perdue reste un recul');
  });
  test('RB-8 une ligne corrigée par une personne est jugée avant : inchangé', () => {
    assert.deepEqual(raisons('70001', [bon('70001')], { avant: { champs_corriges: ['reference_fournisseur'] } }), ['ligne_touchee_changee']);
  });
  test('RB-10 dans le lot, la facture sort prête et non de côté', async () => {
    const essai = async (bons) => {
      const f = videe('70001', bons);
      const r = await enchainerLot({ ids: [F1], relire: async (x) => bilan(x, 'lignes_remplacees', { fiche_prevue: f }), refaire: async () => cadres('essai') });
      const { pretes, deCote } = lirePretes(texteRapportLot(r));
      return [r.factures[0].prete, r.totaux.reculs, pretes.has(F1), deCote.has(F1)];
    };
    assert.deepEqual(await essai([bon('70001')]), [true, 0, true, false]);
    assert.deepEqual(await essai([bon('70003')]), [false, 1, false, true], 'un autre numéro : de côté, comme avant');
  });
  test('C3e cas vide et cas d\'erreur : le jugement d\'avant', async () => {
    const f = fiche([], [L(1)]);
    assert.deepEqual(jugerRecul({ avant: f.avant, apres: { ...f.apres, bons: [bon('70001')] } }), { recul: false, raisons: [] }, 'aucune ligne avant');
    const r = await enchainerLot({ ids: [F1], relire: async (x) => bilan(x, 'lignes_remplacees', { fiche_prevue: { avant: f.avant } }), refaire: async () => cadres('essai') });
    assert.deepEqual([r.factures[0].reculs, r.totaux.reculs], [undefined, 0], 'fiche sans « apres »');
  });
});

describe('C3-7 bis : un fournisseur donné par son identifiant', () => {
  test('C3-7 sans règle de lecture reconnue, ni relecture ni cadre', async () => {
    const vus = [];
    const r = await enchainerLot({ ids: [F1, F2], exigerRegle: true, relire: async (x) => bilan(x, 'lignes_remplacees', { fiche_prevue: { avant: fiche([ligne(1)], [ligne(1)]).avant,
      apres: { ...fiche([ligne(1)], [ligne(1)]).apres, regle_fournisseur: x === F1 ? 'regle-essai' : null } } }), refaire: async (x) => { vus.push(x); return cadres('essai'); } });
    assert.deepEqual([r.factures[0].prete, r.factures[1].prete, r.factures[1].de_cote, vus], [true, false, 'sans_regle', [F1]]);
    assert.equal(lirePretes(texteRapportLot(r)).deCote.get(F2), 'sans_regle');
    assert.match(lire('outils/base/lot-fournisseur.mjs'), /exigerRegle: fournisseur !== undefined/);
  });
});

describe('C3-7 : l\'ordre et les arrêts', () => {
  test('C3-7 relire puis refaire, arrêt à la première erreur', async () => {
    const vus = [];
    const r = await enchainerLot({ ids: [F1, F2, F3], relire: async (x) => { vus.push(`r${x[0]}`); if (x === F2) throw new ErreurPorte(409, 'facture_changee', 'x'); return bilan(x, 'identique'); },
      refaire: async (x) => { vus.push(`c${x[0]}`); return x === F3 ? cadres('pdf_sans_positions') : cadres('essai'); } });
    assert.deepEqual(vus, ['r1', 'r2', 'r3', 'c1', 'c2', 'c3'], 'toutes les relectures, PUIS tous les cadres ; un refus est une ligne, le lot continue');
    assert.deepEqual([r.arret, r.factures[1].refus, r.totaux.refus, r.totaux.cadres_sans_pdf], ['fin', 'facture_changee', 1, 1], 'un PDF sans positions est une ligne, pas une erreur');
    const vus2 = [];
    const r2 = await enchainerLot({ ids: [F1, F2, F3], relire: async (x) => { vus2.push(x); if (x === F2) throw new Error('panne'); return bilan(x, 'identique'); }, refaire: async () => { vus2.push('cadres'); } });
    assert.deepEqual([r2.arret, r2.etape, vus2], ['arret', 3, [F1, F2]], 'erreur inattendue : arrêt, aucun cadre');
    const r3 = await enchainerLot({ ids: [F1, F2], relire: async (x) => bilan(x, 'identique'), refaire: async (x) => { if (x === F1) throw new Error('panne'); return cadres('essai'); } });
    assert.deepEqual([r3.arret, r3.etape, r3.factures[1].cadres], ['arret', 4, undefined]);
    assert.match(resumeLot(r3).at(-1), /^LOT_ARRET étape 4 : /);
    // Une facture « identique » (déjà bien lue) n'est pas relue en écriture, mais ses cadres manquants se posent (F5).
    const faits = [];
    const r4 = await enchainerLot({ ids: [F1], essai: false, pretes: new Map(), relire: async () => { faits.push('relire'); }, refaire: async (x, o) => { faits.push(o.niveau); return cadres('rangee', { gagnes: 2 }); } });
    assert.deepEqual([faits, r4.totaux.rien_a_relire, r4.totaux.gagnes], [['ajouter'], 1, 2]);
  });
});

describe('C3-8 : rejouable', () => {
  test('C3-8 deuxième passage : rien à faire', async () => {
    const m = fauxMonde({ factures: { [F1]: facture() }, lu: { [F1]: lecture() } });
    const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
    const relire = (factureId, { essai }) => relireParCode({ lireFacture: m.lireFacture, acces, robot: ROBOT, routine: ROUTINE, config: CONFIG, factureId, qui: JEROME, parOu: 'lot',
      stockage: m.stockage, versionRegles: 'v', ecrire: !essai, detail: essai });
    const essai = await enchainerLot({ ids: [F1], relire, refaire: async () => cadres('essai', { a_ecrire: false }) });
    assert.equal(essai.factures[0].relecture.resultat, 'identique');
    const { pretes } = lirePretes(texteRapportLot(essai));
    assert.equal(pretes.size, 0, 'une facture déjà juste n\'est pas « prête » à relire');
    const avant = m.ecritures.fiches.length + m.ecritures.scans.length + m.ecritures.remplacements.length;
    const r = await enchainerLot({ ids: [F1], essai: false, pretes, relire, refaire: async () => cadres('rien_a_faire') });
    assert.deepEqual([r.totaux.ecrites, r.totaux.gagnes, r.totaux.cadres_rien_a_faire], [0, 0, 1]);
    assert.equal(m.ecritures.fiches.length + m.ecritures.scans.length + m.ecritures.remplacements.length, avant, 'aucune ligne de journal ni écriture');
  });
});

describe('C3-9 : les carnets des hausses', () => {
  test('C3-9 l\'échec du recalcul des carnets arrête le lot', async () => {
    const vus = [];
    const r = await enchainerLot({ ids: [F1, F2], essai: false, pretes: new Map([[F1, 'lignes_remplacees'], [F2, 'lignes_remplacees']]),
      relire: async (x, o) => { vus.push([x, o.essai]); return o.essai ? bilan(x, 'lignes_remplacees', { fiche_prevue: fiche([ligne(1)], [ligne(1)]) })
        : bilan(x, 'lignes_remplacees', { signalements: ['liens_a_refaire'], liens_a_refaire: true, liens_erreur: '40P01' }); },
      refaire: async () => { vus.push('cadres'); } });
    assert.deepEqual([r.arret, r.etape], ['arret', 3]);
    assert.match(r.raison, /carnets à refaire/);
    assert.deepEqual(vus, [[F1, true], [F1, false]], 'la facture suivante n\'est pas relue, aucun cadre n\'est posé');
    assert.equal(r.factures[0].relecture.liens_a_refaire, true, 'la marque reste sur la fiche (relireParCode la pose) et le rapport le dit');
    // Les écarts des carnets font partie du relevé avant / après (même valeur exigée).
    assert.match(lire('outils/base/lot-fournisseur.mjs'), /SQL_ECARTS_CARNETS/);
  });
});

describe('C3-10 : le rapport et le terminal', () => {
  test('C3-10 le rapport ne contient aucune donnée réelle', async () => {
    const r = await enchainerLot({ ids: [F1, F2], relire: async (x) => bilan(x, 'lignes_remplacees', {
      fiche_prevue: fiche([{ ...ligne(1), designation: 'LIBELLE-SECRET', reference_fournisseur: 'REF-SECRETE' }], [{ ...ligne(1), designation: 'LIBELLE-SECRET', reference_fournisseur: 'REF-SECRETE' }], { ht: 100 }) }),
      refaire: async () => cadres('essai', { a_ecrire: true, gagnes: 2, detail: [{ nature: 'ligne', position: 1, classe: 'gagne', avant: null, apres: { page: 1, x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.01 } }] }) });
    const texte = texteRapportLot(r, { lot: { regle: 'regle-essai', numero: 1, total: 1 }, versionRegles: 'abc123', commit: 'def456' });
    const json = JSON.parse(texte);
    // L'heure du rapport peut contenir « 100 » ou « 120 » (millisecondes) : elle seule est retirée, après contrôle que « le » n'est rien d'autre qu'une heure.
    assert.match(json.le, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.doesNotMatch(texte.replace(json.le, ''), /SECRET|N-1|Fournisseur essai|100|120/, 'ni libellé, ni référence, ni numéro, ni nom, ni montant');
    assert.match(json.resume.at(-1), /^LOT_OK regle-essai lot 1\/1 : ESSAI, 2 prête\(s\), 0 de côté, 4 cadre\(s\) à poser$/);
    assert.deepEqual(Object.keys(json.factures[0]).sort(), ['cadres', 'factureId', 'prete', 'relecture']);
    assert.deepEqual(Object.keys(json.factures[0].relecture).sort(), ['ecrit', 'lignes', 'lignes_gardees', 'raisons', 'resultat', 'signalements']);
    const arret = { essai: false, arret: 'arret', etape: 3, raison: 'erreur inattendue pendant la relecture', factures: [], totaux: r.totaux };
    assert.match(resumeLot(arret).at(-1), /^LOT_ARRET étape 3 : erreur inattendue pendant la relecture$/);
    // Un rapport d'essai arrêté ne sert jamais à écrire.
    assert.match(lirePretes(JSON.stringify({ quoi: 'lot fournisseur', essai: true, arret: 'arret', factures: [] })).erreur, /arrivé au bout/);
    assert.match(lirePretes('pas du json').erreur, /illisible/);
  });
});

describe('C3-11 : le script générique', () => {
  const SCRIPT = path.join(racine, 'outils/base/lot-fournisseur.sh');
  const lancer = (args, env = {}) => spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', timeout: 20000, env: { PATH: '/usr/bin:/bin', HOME: tmpdir(), ...env } });
  test('C3-11 le script générique n\'écrit aucune donnée réelle et rend le verrou', () => {
    const t = lire('outils/base/lot-fournisseur.sh');
    assert.doesNotMatch(t, /@[a-z0-9-]+\.[a-z]/i, 'aucune adresse');
    assert.doesNotMatch(t, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, 'aucun identifiant');
    assert.doesNotMatch(t, /scratchpad\/[a-z]|claude-\d+|chevalier-ia-|chevalier_ia_|BASE_ADMIN|PGPASSWORD|secrets versions access/, 'aucun chemin de session, aucun nom d\'espace, aucun secret lu');
    assert.doesNotMatch(t, /MIGRATION_141=/, 'la présence de 141 n\'est pas déclarée à la main');
    assert.match(lire('outils/base/lot-fournisseur.mjs'), /SQL_141_INSTALLEE/, 'elle est lue dans la base');
    assert.match(t, /trap fin EXIT/);
    const dossier = mkdtempSync(path.join(tmpdir(), 'lot-c3-'));
    const base = ['--espace', 'espaceessai', '--projet', 'projet-essai', '--instance', 'base', '--base', 'base_essai', '--racine', dossier, '--regle', 'regle-essai'];
    // Arguments manquants : dernière ligne LOT_ARRET étape 1.
    const p0 = lancer([]);
    assert.equal(p0.status, 1);
    assert.match(p0.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : donne --espace/);
    // Un outil manque (aucun gcloud ici) : arrêt, verrou RENDU.
    const p1 = lancer(base);
    assert.match(p1.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : (outil absent : (gcloud|cloud-sql-proxy|lsof|node)|--code : les dépendances|le code donné a des modifications locales)/);
    assert.equal(existsSync(path.join(dossier, '.verrou-lot')), false, 'verrou rendu après l\'erreur');
    // Un autre lot tourne (verrou tenu par un processus vivant) : arrêt, et ce verrou-là n'est PAS retiré.
    mkdirSync(path.join(dossier, '.verrou-lot'));
    writeFileSync(path.join(dossier, '.verrou-lot', 'pid'), `${process.pid}\n`);
    const p2 = lancer(base);
    assert.match(p2.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : (un autre lot tourne déjà|--code : les dépendances|le code donné a des modifications locales)/);
    assert.equal(readFileSync(path.join(dossier, '.verrou-lot', 'pid'), 'utf8').trim(), String(process.pid));
    // Une copie jetable de session ne sert jamais de code.
    const jetable = mkdtempSync(path.join(tmpdir(), 'scratchpad-'));
    const p3 = lancer([...base, '--code', jetable]);
    assert.match(p3.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : --code : une copie jetable/);
    assert.match(t, /\/private\/var\/folders\/\*/);
    // --ecrire exige un commit attendu (7 caractères hexadécimaux au moins) ; le code doit être sans modification locale.
    const p4 = lancer([...base, '--ecrire']);
    assert.match(p4.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : (--ecrire exige --commit-attendu|--code : les dépendances|le code donné a des modifications locales)/);
    const p5 = lancer([...base, '--commit-attendu', 'abc']);
    assert.match(p5.stdout.trim().split('\n').at(-1), /^LOT_ARRET étape 1 : (--commit-attendu : 7 caractères|--code : les dépendances)/);
    assert.match(t, /status --porcelain -- functions outils/);
    assert.ok(readdirSync(dossier).every((f) => !f.endsWith('.json')), 'aucun rapport sans lancement');
  });
});

describe('C3-12 : les avoirs', () => {
  test('C3-12 un avoir reste un avoir', () => {
    // Montants sans signe en base : un avoir relu, mêmes lignes, n'est pas un recul.
    assert.equal(jugerRecul(fiche([ligne(1)], [ligne(1)], { type: 'avoir' })).recul, false);
    // Un avoir qui deviendrait une facture : recul (jamais corrigé à la main ; la règle du fournisseur se corrige par sa propre PR).
    assert.deepEqual(jugerRecul(fiche([ligne(1)], [ligne(1)], { type: 'avoir', typeApres: 'facture' })).raisons, ['avoir_devenu_facture']);
    // Une facture lue en avoir par la nouvelle lecture : un changement de type que la relecture sait faire, pas un recul.
    assert.equal(jugerRecul(fiche([ligne(1)], [ligne(1)], { type: 'facture', typeApres: 'avoir' })).recul, false);
    // Un total d'avoir rangé en négatif reste comparé sans signe.
    assert.equal(jugerRecul(fiche([ligne(1)], [ligne(1)], { type: 'avoir', ht: -100 })).recul, false);
  });
});

describe('C3-13 : les éco-contributions', () => {
  test('C3-13 une éco-contribution n\'a jamais de cadre', () => {
    const lignes = [ligne(1), { ...ligne(2), designation: 'Eco-contribution' }, { ...ligne(3), designation: 'DEEE' }, { ...ligne(4), ajoutee_a_la_main: true }];
    assert.deepEqual(lignes.map(estEcoContribution), [false, true, true, false]);
    assert.deepEqual(manquesDeCadres({ lignes, positionsEncadrees: [1] }), { a_encadrer: 1, sans_cadre: 0 }, 'ni l\'éco-contribution ni la ligne ajoutée à la main ne comptent comme manques');
    assert.deepEqual(manquesDeCadres({ lignes, positionsEncadrees: [] }), { a_encadrer: 1, sans_cadre: 1 });
    // Les cadres eux-mêmes : refaireCadresFacture (appelé par le lot) ne pose jamais de cadre de ligne sur une éco-contribution (même motif).
    assert.match(lire('functions/src/base/factures-reperes-refaire.js'), /const pasEco = \(c\) => !\(c\.nature === 'ligne' && eco\.has/);
  });
});

describe('C3-14 : rien d\'autre ne change', () => {
  test('C3-14 rien d\'autre ne change', async () => {
    let releve = { factures: 5, scans: 7, decisions: 3, lignes: 20, empreinte_lignes: 'x', cadres: 12, ecarts_carnets: 0 };
    const ok = await enchainerLot({ ids: [F1], releverHorsLot: async () => releve, relire: async (x) => bilan(x, 'identique'), refaire: async () => cadres('essai') });
    assert.equal(ok.arret, 'fin');
    const ko = await enchainerLot({ ids: [F1], releverHorsLot: async () => ({ ...releve }), relire: async (x) => { releve = { ...releve, decisions: 4 }; return bilan(x, 'identique'); }, refaire: async () => cadres('essai') });
    assert.deepEqual([ko.arret, ko.etape, ko.raison], ['arret', 5, 'des données hors du lot ont changé']);
    for (const t of ['factures_identite', 'factures_scans', 'factures_decisions', 'lignes_facture_lues', 'factures_reperes']) assert.match(SQL_HORS_LOT, new RegExp(`public\\.${t}`));
    // Aucun test existant des cadres ni de la relecture par le code n'est modifié par cette PR (vérifié contre main par le garde-fou de la PR ; ici : ils existent toujours).
    for (const f of ['tests/achatsfactures-reperes-refaire-lot.test.js', 'tests/lecture-factures-relecture-code-lot.test.js', 'tests/lecture-factures-relecture-code.test.js']) assert.ok(existsSync(path.join(racine, f)));
  });
});
