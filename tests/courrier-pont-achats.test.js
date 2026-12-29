// Courrier V1, PR 4 (03/12/2026) : le pont vers Achats (Facture, BL), « Réessayer », l'export. Critères 4.1 à 4.4, 4.8 à 4.11, 4.14, 4.16 à 4.19 de la spec.
// 4.5, 4.7, 4.12, 4.13, 4.15, 4.20 : sans test (décision de la spec : à regarder à l'écran, ou sans objet en V1). 4.6 : sans test non plus.
// Faux `pg` en mémoire (tests/faux-courrier.js, avec de VRAIS verrous et de VRAIS points de sauvegarde) et faux stockage : aucune base réelle, aucun réseau. Données INVENTÉES (exemple.test).
// La vraie base (droits, gardes, ajout seul, vues) : outils/base/tests/59_pont_achats_courrier.sql ; la concurrence réelle : outils/base/tester-porte.mjs (section C4).
// Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, DOSSIERS } from '../functions/src/base/porte-base.js';
import { cheminObjet } from '../functions/src/base/porte-requetes.js';
import { ACTIONS_COURRIER, EXPORT_LIGNES_MAX } from '../functions/src/base/courrier-actions.js';
import { APPELS_COURRIER_VERS_ACHATS, reponseAchatsValide, lienInterneValide, SOURCE_NOM_COURRIER } from '../functions/src/base/achats-pont-courrier.js';
import { MESSAGES_COURRIER } from '../functions/src/base/courrier-regles.js';
import { RACINE, fausseBase, fauxStockage, monterService, refus, CONFIG, CONFIG_B } from './faux-courrier.js';

const lire = (rel) => readFileSync(path.join(RACINE, rel), 'utf8');
const ESPACE = 'espace-a';
/** Un service, une base, un stockage et UNE pièce PDF prête à trier (le fichier est dans le faux stockage). */
function monter({ type = 'application/pdf', contenu = null, objet = 'Objet (inventé)' } = {}) {
  const base = fausseBase();
  const stockage = fauxStockage();
  const s = monterService({ base, stockage });
  const { courriel, pieces: [piece] } = base.poser(ESPACE, { objet, type, stockage });
  if (contenu) stockage.poser(base.etatDe(ESPACE).pieces.get(piece).fichier_path, contenu, type);
  return { ...s, base, stockage, courriel, piece, e: base.etatDe(ESPACE) };
}
const TEXTE_PDF = 'Achats ne lit pour l\'instant que les PDF : choisis une autre étiquette.';

describe('Courrier PR 4 : une pièce triée Facture est rangée par Achats', () => {
  test('4.1 trier Facture : un scan « courriel:courrier » (facture_id vide, lecture non branchée), la pièce recopiée dans `factures`, le texte et le lien rendus à l\'écran', async () => {
    const m = monter();
    const r = await m.trier(m.piece, 'facture');
    assert.equal(r.ok, true);
    assert.equal(m.e.scans.length, 1);
    const scan = m.e.scans[0];
    assert.deepEqual([scan.source_nom, scan.source_ref], ['courriel:courrier', `${m.courriel}/${m.piece}`]);
    assert.equal(scan.fichier_path, `courrier/${m.courriel}/${m.piece}`, 'chemin relatif au dossier `factures`, identifiants seulement');
    assert.equal(scan.piece_jointe, `${m.courriel}/${m.piece}`);
    assert.equal(scan.extraction_erreur, 'lecture non branchée');
    assert.deepEqual(r.rangement, {
      ok: true, cible_module: 'achats', id: scan.id, fiche_id: scan.facture_id, texte: 'Rangé dans Factures › À valider', texte_court: 'Rangé dans Factures',
      lien_libelle: 'Voir la facture →', lien_cible: `achatsfactures/examiner/${scan.facture_id}`, action_suivante: { nom: 'achats_lancer_lecture_courrier', fiche_id: scan.facture_id },
    });
    assert.equal(m.e.rangements.length, 1);
    assert.equal(m.e.rangements[0].erreur, null);
    assert.equal(m.e.rangements[0].tri_id, r.tri_id);
  });

  test('7b.13 (complément M-4) `action_suivante` de la réponse d\'Achats : { nom: achats_lancer_lecture_courrier, fiche_id } pour une facture rangée, vide pour un BL, rendu à l\'écran tel quel ; la porte n\'appelle jamais la lecture', async () => {
    const m = monter();
    const r = await m.trier(m.piece, 'facture');
    assert.ok(Object.hasOwn(r.rangement, 'action_suivante'));
    assert.deepEqual(r.rangement.action_suivante, { nom: 'achats_lancer_lecture_courrier', fiche_id: m.e.scans[0].facture_id });
    const bl = monter(); const rb = await bl.trier(bl.piece, 'bl');
    assert.equal(rb.rangement.action_suivante, null, 'le champ existe aussi pour un BL');
  });

  test('4.2 trier BL : une ligne dans achats_bl_recus (tous les types gardés), aucun scan, « Rangé comme BL » sans lien', async () => {
    const m = monter({ type: 'image/png', contenu: Buffer.from('\x89PNG essai (inventé)', 'latin1') });
    const r = await m.trier(m.piece, 'bl');
    assert.equal(m.e.scans.length, 0, 'un BL ne crée aucune facture');
    assert.equal(m.e.bls.length, 1);
    assert.deepEqual([m.e.bls[0].source_nom, m.e.bls[0].source_ref, m.e.bls[0].type_mime], ['courriel:courrier', `${m.courriel}/${m.piece}`, 'image/png']);
    assert.deepEqual([r.rangement.texte, r.rangement.texte_court, r.rangement.lien_libelle, r.rangement.lien_cible], ['Rangé comme BL', 'Rangé comme BL', null, null]);
    assert.equal(r.rangement.id, m.e.bls[0].id);
  });

  test('4.3 la même pièce reçue deux fois = un seul scan ; deux appels qui se croisent : le second est rattrapé (23505 sous point de sauvegarde), jamais « on conflict do nothing »', async () => {
    const m = monter();
    // Un échec de rangement (fichier introuvable), puis « Réessayer » après remise du fichier : UN scan, jamais deux.
    const chemin = m.e.pieces.get(m.piece).fichier_path;
    const copie = m.stockage.fichiers.get(chemin); m.stockage.fichiers.delete(chemin);
    const r1 = await m.trier(m.piece, 'facture');
    assert.equal(r1.rangement.ok, false);
    assert.equal(m.e.scans.length, 0);
    m.stockage.fichiers.set(chemin, copie);
    const r2 = await m.reessayer(r1.tri_id);
    assert.equal(r2.rangement.ok, true);
    assert.equal(m.e.scans.length, 1);
    // La course : un autre appel a inséré le même scan entre notre recherche et notre insertion.
    const n = monter();
    n.e.course = true;
    const r = await n.trier(n.piece, 'facture');
    assert.equal(r.rangement.ok, true, 'le doublon est rattrapé : le scan de l\'autre appel est rendu');
    assert.equal(n.e.scans.length, 1);
    assert.equal(r.rangement.id, n.e.scans[0].id);
    const code = lire('functions/src/base/achats-pont-courrier.js').replace(/\/\/.*$/gm, '');
    assert.ok(!/on conflict/i.test(code), 'jamais « on conflict » dans la porte d\'Achats (commentaires exceptés)');
    assert.match(code, /savepoint achats_pont/);
    assert.match(code, /23505/);
  });

  test('4.4 la copie : « courrier/<e-mail>/<pièce> » est écrit dans `factures` SANS remplacer ; un fichier déjà là (409) n\'est pas une erreur ; le fichier d\'origine n\'est jamais déplacé ni changé', async () => {
    const m = monter();
    const chemin = m.e.pieces.get(m.piece).fichier_path;
    await m.trier(m.piece, 'facture');
    const dest = `factures/courrier/${m.courriel}/${m.piece}`;
    assert.ok(m.stockage.fichiers.has(dest));
    assert.ok(m.stockage.fichiers.has(chemin), 'l\'original reste en place');
    assert.deepEqual(m.stockage.appels.find((a) => a[0] === 'ecrire'), ['ecrire', 'reserve-essai', dest, false]);
    assert.equal(m.stockage.fichiers.get(dest).contentType, 'application/pdf');
    // Déjà copié par un appel précédent : tout continue.
    const n = monter();
    n.stockage.poser(`factures/courrier/${n.courriel}/${n.piece}`, Buffer.from('%PDF-1.7 déjà là'));
    const r = await n.trier(n.piece, 'facture');
    assert.equal(r.rangement.ok, true);
    assert.equal(n.stockage.fichiers.get(`factures/courrier/${n.courriel}/${n.piece}`).contenu.toString(), '%PDF-1.7 déjà là', 'jamais écrasé');
  });
});

describe('Courrier PR 4 : liste fermée, voies, lectures', () => {
  test('4.8 la liste FERMÉE des actions du Courrier (5) et celle des lectures de l\'écran : aucune table courrier_*, factures_scans ni achats_bl_recus lue en direct', () => {
    assert.deepEqual([...ACTIONS_COURRIER].sort(), ['courrier_ajouter_regle', 'courrier_exporter', 'courrier_reessayer_rangement', 'courrier_retirer_regle', 'courrier_trier']);
    for (const liste of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) {
      assert.deepEqual(liste.filter((t) => /^courrier_/.test(t) || ['factures_scans', 'achats_bl_recus', 'courrier_rangements'].includes(t)), [], 'aucune table : des vues seulement');
    }
    for (const v of ['v_courrier', 'v_courrier_compteurs']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(!ACTIONS_COURRIER.some((a) => /etiquette|scan|bl_/.test(a)), 'aucune action d\'étiquette, de scan ni de BL');
  });

  test('4.10 Courrier n\'appelle qu\'UNE chose chez Achats : « recevoir » ; courrier-actions.js n\'écrit jamais lui-même dans factures_scans ni achats_bl_recus', () => {
    assert.deepEqual([...APPELS_COURRIER_VERS_ACHATS], ['recevoir']);
    const actions = lire('functions/src/base/courrier-actions.js');
    const imports = [...actions.matchAll(/import \{([^}]*)\} from '\.\/achats[^']*'/g)].map((x) => x[1].trim());
    assert.deepEqual(imports, ['recevoirPieceCourrier, reponseAchatsValide, ETIQUETTE_BL'], 'seul le pont est importé d\'Achats');
    assert.ok(!/factures_scans|achats_bl_recus|factures_identite/.test(actions.replace(/\/\/.*$/gm, '')), 'aucune requête de Courrier sur les tables d\'Achats');
    for (const f of ['courrier-base.js', 'courrier-regles.js', 'assistant-courrier.js']) assert.ok(!/achats-pont-courrier|factures_scans|achats_bl_recus/.test(lire(`functions/src/base/${f}`)), f);
  });

  test('4.11 aucune lecture de la facture n\'est lancée (ni appel réseau, ni n8n) ; les fichiers de l\'écran des Factures et de la porte `deposer` ne sont pas touchés par ce pont', async () => {
    const appels = []; const avant = globalThis.fetch;
    globalThis.fetch = (...a) => { appels.push(a); throw new Error('aucun appel réseau attendu'); };
    try { const m = monter(); await m.trier(m.piece, 'facture'); await m.trier(monter().piece, 'sans_suite').catch(() => {}); } finally { globalThis.fetch = avant; }
    assert.equal(appels.length, 0);
    assert.deepEqual([...DOSSIERS], ['factures', 'courrier']);
    for (const f of ['js/modules/achatsfactures']) for (const n of ['index.js', 'ecrans.js']) assert.ok(!/courrier/i.test(lire(`${f}/${n}`)), `l'écran des Factures ne connaît pas Courrier (${n})`);
  });
});

describe('Courrier PR 4 : échec, « Réessayer », verrous', () => {
  test('4.9 Achats échoue (fichier introuvable) : le tri est GARDÉ, le rangement écrit son erreur, l\'écran reçoit le texte ; aucun scan à moitié écrit', async () => {
    const m = monter();
    m.stockage.fichiers.clear();
    const r = await m.trier(m.piece, 'facture');
    assert.equal(r.ok, true, 'le tri a réussi');
    assert.equal(m.e.tris.length, 1);
    assert.equal(r.rangement.ok, false);
    assert.match(r.rangement.erreur, /introuvable/);
    assert.equal(m.e.scans.length, 0);
    assert.equal(m.e.rangements.length, 1);
    assert.equal(m.e.rangements[0].erreur, r.rangement.erreur);
    // L'erreur d'Achats ne montre jamais le texte brut de la base : un incident SQL inattendu rend le texte général.
    const n = monter();
    const brut = n.base.ouvrir;
    n.base.etatDe(ESPACE).scans.push = () => { throw Object.assign(new Error('relation « x » : détail technique'), { code: 'XX000' }); };
    const r2 = await n.trier(n.piece, 'facture');
    assert.equal(r2.rangement.ok, false);
    assert.equal(r2.rangement.erreur, MESSAGES_COURRIER.rangement_echoue);
    assert.ok(!/technique|relation/.test(r2.rangement.erreur));
    assert.ok(brut);
  });

  test('4.9 quater un rangement raté est dit au journal du serveur avec un code COURT (jamais le message) ; une étiquette inconnue pour Achats est refusée ; l\'export est lu en lecture seule', async () => {
    const m = monter();
    m.stockage.fichiers.clear();
    await m.trier(m.piece, 'facture');
    const ev = m.evenements.find((x) => x.code?.startsWith('rangement_echec:'));
    assert.ok(ev, JSON.stringify(m.evenements));
    assert.ok(ev.code.length <= 40 && !/ /.test(ev.code), ev.code);
    assert.equal(ev.statut, 'ok');
    const n = monter();
    n.base.etatDe(ESPACE).scans.push = () => { throw Object.assign(new Error('relation « x » : détail technique'), { code: '42P01' }); };
    await n.trier(n.piece, 'facture');
    assert.ok(n.evenements.some((x) => x.code === 'rangement_echec:42P01'), JSON.stringify(n.evenements));
    assert.ok(!n.evenements.some((x) => /technique|relation/.test(JSON.stringify(x))));
    const { recevoirPieceCourrier } = await import('../functions/src/base/achats-pont-courrier.js');
    await assert.rejects(recevoirPieceCourrier(null, { stockage: m.stockage, bucket: 'b', etiquette: 'autre', piece: {} }), (e) => e.code === 'piece_refusee');
    const x = monter(); await x.exporter();
    assert.ok(x.base.requetes.some((q) => q.sql === 'begin read only'), 'transaction en lecture seule');
  });

  test('4.9 bis « Réessayer » et un nouveau tri au même instant : le verrou de la pièce les range l\'un après l\'autre, jamais les deux gagnants ; refus avec le texte « triée par quelqu\'un d\'autre »', async () => {
    const m = monter();
    const chemin = m.e.pieces.get(m.piece).fichier_path;
    const copie = m.stockage.fichiers.get(chemin); m.stockage.fichiers.delete(chemin);
    const r1 = await m.trier(m.piece, 'facture');
    m.stockage.fichiers.set(chemin, copie);
    const issues = await Promise.allSettled([m.reessayer(r1.tri_id), m.trier(m.piece, 'sans_suite', r1.tri_id)]);
    const ok = issues.filter((i) => i.status === 'fulfilled');
    assert.equal(ok.length, 1, 'un seul des deux gagne');
    const perdu = issues.find((i) => i.status === 'rejected').reason;
    assert.equal(perdu.statut, 409);
    assert.ok([MESSAGES_COURRIER.deja_trie, MESSAGES_COURRIER.deja_rangee_facture].includes(perdu.message), perdu.message);
    // Un rangement réussi ne se refait pas : « Réessayer » sur un tri déjà rangé est refusé ; un tri qui n'est plus le dernier aussi.
    const m2 = monter();
    const t = await m2.trier(m2.piece, 'facture');
    assert.equal((await refus(m2.reessayer(t.tri_id))).message, MESSAGES_COURRIER.deja_trie);
    const m3 = monter();
    m3.stockage.fichiers.clear();
    const a = await m3.trier(m3.piece, 'facture');
    const b = await m3.trier(m3.piece, 'sans_suite', a.tri_id);
    assert.equal(b.ok, true);
    assert.equal((await refus(m3.reessayer(a.tri_id))).message, MESSAGES_COURRIER.deja_trie, 'ce tri n\'est plus le dernier');
    // La même suite de verrous que le tri (une pièce = un verrou).
    assert.match(lire('functions/src/base/courrier-actions.js'), /async function reessayer[\s\S]*?SQL_VERROU/);
  });

  test('4.9 ter une pièce déjà rangée ne se re-trie pas (D33) : texte de §9 selon Facture ou BL', async () => {
    const m = monter();
    const t = await m.trier(m.piece, 'facture');
    const e = await refus(m.trier(m.piece, 'sans_suite', t.tri_id));
    assert.deepEqual([e.statut, e.message], [409, 'Déjà rangée dans Achats : toute correction se fait dans Factures.']);
    const n = monter();
    const b = await n.trier(n.piece, 'bl');
    const e2 = await refus(n.trier(n.piece, 'facture', b.tri_id));
    assert.equal(e2.message, 'Déjà rangée dans les BL : si c\'est une facture, ajoute-la avec + Facture.');
    assert.equal(n.e.tris.length, 1, 'aucun tri de plus');
  });
});

describe('Courrier PR 4 : provenance, lien, types, bordereau', () => {
  test('4.14 Courrier n\'affiche qu\'une route INTERNE : une adresse web, « javascript: », un chemin qui sort sont refusés ; la réponse d\'Achats est contrôlée avant d\'être écrite', () => {
    for (const bon of ['achatsfactures/examiner/00000000-0000-4000-8000-000000000001', 'courrier/liste']) assert.equal(lienInterneValide(bon), true, bon);
    for (const mauvais of ['https://exemple.test/x', 'http://exemple.test', '//exemple.test/x', 'javascript:alert(1)', 'data:text/html,x', '../x', '/achatsfactures/x', 'achatsfactures/../x', 'achatsfactures', '', null, 12]) {
      assert.equal(lienInterneValide(mauvais), false, String(mauvais));
    }
    const ok = { texte: 'Rangé', texte_court: 'Rangé', lien_libelle: 'Voir', lien_cible: 'achatsfactures/examiner/x1' };
    assert.equal(reponseAchatsValide(ok), true);
    assert.equal(reponseAchatsValide({ ...ok, lien_cible: 'https://exemple.test' }), false);
    assert.equal(reponseAchatsValide({ ...ok, lien_libelle: null }), false, 'un lien sans libellé (ou l\'inverse) est refusé');
    assert.equal(reponseAchatsValide({ ...ok, lien_libelle: null, lien_cible: null }), true);
    assert.equal(reponseAchatsValide({ ...ok, texte: '' }), false);
    assert.equal(reponseAchatsValide(null), false);
  });

  test('4.16 le nom de la source est posé par la porte d\'Achats, jamais reçu : une demande qui en porte un est refusée ; la valeur est une constante', async () => {
    assert.equal(SOURCE_NOM_COURRIER, 'courriel:courrier');
    const m = monter();
    for (const extra of [{ source_nom: 'depot' }, { source_ref: 'x' }, { cible_module: 'achats' }, { lien_cible: 'https://exemple.test' }, { fichier_path: 'courrier/x' }]) {
      const e = await refus(m.service.executer(m.ecran(), { action: 'courrier_trier', piece_id: m.piece, etiquette: 'facture', ...extra }));
      assert.equal(e.code, 'demande_invalide', Object.keys(extra)[0]);
    }
    assert.equal(m.e.scans.length, 0);
    // Les valeurs de la ligne écrite viennent de la porte : la pièce porte un nom de source piégé, il est ignoré.
    const n = monter();
    n.e.pieces.get(n.piece).source_nom = 'depot';
    await n.trier(n.piece, 'facture');
    assert.equal(n.e.scans[0].source_nom, 'courriel:courrier');
    const code = lire('functions/src/base/achats-pont-courrier.js');
    assert.equal((code.match(/SOURCE_NOM_COURRIER/g) ?? []).length >= 4, true);
  });

  test('4.17 Facture : seulement le PDF (refus au texte de §9, tri gardé) ; « octet-stream » seulement s\'il commence par %PDF- ; BL : tous les types gardés ; le fichier recopié se sert par un lien signé du dossier `factures`', async () => {
    const png = monter({ type: 'image/png', contenu: Buffer.from('PNG essai (inventé)') });
    const r = await png.trier(png.piece, 'facture');
    assert.equal(r.ok, true);
    assert.deepEqual([r.rangement.ok, r.rangement.erreur], [false, TEXTE_PDF]);
    assert.equal(png.e.scans.length, 0);
    assert.equal(png.stockage.appels.filter((a) => a[0] === 'ecrire').length, 0, 'rien n\'est recopié pour un type refusé');
    const faux = monter({ type: 'application/octet-stream', contenu: Buffer.from('pas un pdf') });
    assert.equal((await faux.trier(faux.piece, 'facture')).rangement.erreur, TEXTE_PDF);
    const vrai = monter({ type: 'application/octet-stream', contenu: Buffer.from('%PDF-1.4 essai') });
    assert.equal((await vrai.trier(vrai.piece, 'facture')).rangement.ok, true);
    assert.equal(vrai.stockage.fichiers.get(`factures/courrier/${vrai.courriel}/${vrai.piece}`).contentType, 'application/pdf');
    const xml = monter({ type: 'application/xml', contenu: Buffer.from('<x/>') });
    assert.equal((await xml.trier(xml.piece, 'bl')).rangement.ok, true, 'un BL accepte tous les types gardés');
    // Le chemin recopié est une adresse valide de la porte pour un lien signé du dossier `factures`.
    assert.ok(DOSSIERS.includes('factures'));
    assert.equal(cheminObjet(['courrier', vrai.courriel, vrai.piece]), `courrier/${vrai.courriel}/${vrai.piece}`);
  });

  test('4.18 un bordereau (BL) est écrit SANS adresse d\'expéditeur ; un scan de Courrier n\'en porte pas non plus (D37)', async () => {
    const m = monter();
    await m.trier(m.piece, 'bl');
    assert.ok(!Object.keys(m.e.bls[0]).some((k) => /expediteur|email|adresse/.test(k)), Object.keys(m.e.bls[0]).join(','));
    const n = monter();
    await n.trier(n.piece, 'facture');
    assert.ok(!Object.keys(n.e.scans[0]).some((k) => /expediteur|email|adresse|courriel_id/.test(k)), Object.keys(n.e.scans[0]).join(','));
    const code = lire('functions/src/base/achats-pont-courrier.js').replace(/\/\/.*$/gm, '');
    assert.ok(!/expediteur|email_message_id|courriel_id\)? values/.test(code.match(/SQL_(SCAN|BL)_AJOUT[^;]*;/gs).join('')), 'les requêtes d\'écriture n\'ont aucune colonne d\'expéditeur');
  });
});

describe('Courrier PR 4 : l\'export', () => {
  async function jeu() {
    const m = monter({ objet: 'FA-1 (inventé)' });
    await m.ajouter('FA-', 'facture'); const r2 = await m.ajouter('ZZ-', 'bl'); await m.retirer(r2.regle_id);
    const t = await m.trier(m.piece, 'facture');
    m.base.poser(ESPACE, { objet: 'Sans pièce (inventé)', pieces: [] });
    return { m, t };
  }

  test('4.19 l\'export : une ligne par pièce (proposition, règle, étiquette proposée, tri, justesse, qui, quand, rangement), TOUTES les règles (retirée comprise) et leur journal, les e-mails sans pièce ; lecture seule', async () => {
    const { m } = await jeu();
    const avant = m.base.requetes.length;
    const x = await m.exporter();
    assert.equal(x.ok, true);
    assert.equal(x.pieces.length, 1);
    assert.deepEqual([x.pieces[0].etiquette_proposee, x.pieces[0].regle_numero, x.pieces[0].dernier_tri, x.pieces[0].justesse], ['facture', 1, 'facture', 'juste']);
    assert.equal(x.pieces[0].tri_par, 'lea@exemple.test');
    assert.equal(x.pieces[0].rangement.etat, 'range');
    assert.deepEqual(x.regles.map((r) => r.numero), [1, 2], 'la règle retirée y est');
    assert.deepEqual(x.journal_regles.map((j) => `${j.numero}:${j.geste}`).sort(), ['1:ajoutee', '2:ajoutee', '2:retiree']);
    assert.deepEqual(x.courriels_sans_piece.map((c) => c.objet), ['Sans pièce (inventé)']);
    assert.ok(!JSON.stringify(x).includes('@exemple.test/') && !/expediteur/.test(JSON.stringify(x)), 'aucune adresse d\'expéditeur');
    const requetes = m.base.requetes.slice(avant).map((q) => q.sql);
    assert.ok(requetes.every((q) => !/^\s*(insert|update|delete)/i.test(q)), 'aucune écriture');
    assert.ok(requetes.some((q) => q.startsWith('select v.piece_id')), 'lit la vue v_courrier');
    // Une pièce sans proposition triée = « sans_proposition » ; une pièce jamais triée n'a ni tri ni justesse.
    const n = monter();
    const b = n.base.poser(ESPACE, { stockage: n.stockage });
    await n.trier(n.piece, 'sans_suite');
    const y = await n.exporter();
    assert.equal(y.pieces.find((p) => p.piece_id === n.piece).justesse, 'sans_proposition');
    assert.equal(y.pieces.find((p) => p.piece_id === b.pieces[0]).justesse, null);
  });

  test('4.19 l\'export est servi à tout compte autorisé de l\'espace par l\'écran seulement, ne montre que SON espace, et sa taille est bornée (5 000 lignes par liste, la coupe est dite)', async () => {
    const { m } = await jeu();
    const autre = monterService({ base: m.base, config: CONFIG_B });
    const vide = await autre.exporter();
    assert.deepEqual([vide.pieces.length, vide.regles.length, vide.courriels_sans_piece.length], [0, 0, 0], 'l\'espace B ne voit rien de l\'espace A');
    for (const voie of ['n8n', 'assistant', 'robot_courrier', 'inconnue']) {
      const e = await refus(m.service.executer({ voie, email: 'lea@exemple.test' }, { action: 'courrier_exporter' }));
      assert.equal(e.code, 'voie_refusee', voie);
    }
    const e = await refus(m.service.executer(m.ecran(''), { action: 'courrier_exporter' }));
    assert.equal(e.code, 'acces_refuse');
    const e2 = await refus(m.service.executer(m.ecran(), { action: 'courrier_exporter', piece_id: m.piece }));
    assert.equal(e2.code, 'demande_invalide', 'aucun paramètre');
    assert.equal(CONFIG.espace, 'espace-a');
    // La borne : une pièce de plus que la limite → la liste est coupée et le dit.
    const gros = monter();
    for (let i = 0; i < EXPORT_LIGNES_MAX + 3; i += 1) gros.base.poser(ESPACE, {});
    const x = await gros.exporter();
    assert.equal(x.limite_par_liste, 5000);
    assert.equal(x.pieces.length, 5000);
    assert.deepEqual(x.coupe, { pieces: true, regles: false, journal_regles: false, courriels_sans_piece: false });
  });
});

// Bons en double, lot D1 : le même FICHIER reçu deux fois ne fait qu'un bon (spec « bons en double » §2.1, critères 1 et 2).
describe('Bons en double : le même fichier reçu deux fois', () => {
  const DEJA = 'Déjà dans les bons : rien n’a été créé en double';
  const PHOTO = Buffer.from('\x89PNG bon (inventé)', 'latin1');
  /** Un service dont le stockage sait comparer les contenus, comme le vrai. */
  function monterBons() {
    const m = monter({ type: 'image/png', contenu: PHOTO });
    m.stockage.memeContenu = async (bucket, prefixe, contenu) => [...m.stockage.fichiers].filter(([n, f]) => n.startsWith(prefixe) && f.contenu.equals(contenu)).map(([n]) => n);
    /** Une autre pièce, d'un autre e-mail, avec le même fichier (ou un autre). */
    m.autre = (contenu = PHOTO) => {
      const { pieces: [id] } = m.base.poser(ESPACE, { type: 'image/png', stockage: m.stockage });
      m.stockage.poser(m.e.pieces.get(id).fichier_path, contenu, 'image/png');
      return id;
    };
    return m;
  }
  /** La porte d'Achats appelée seule, dans sa transaction. */
  async function recevoir(m, pieceId, options = {}) {
    const { recevoirPieceCourrier } = await import('../functions/src/base/achats-pont-courrier.js');
    const p = m.e.pieces.get(pieceId);
    const cx = await m.base.ouvrir();
    await cx.interroger('begin');
    await cx.interroger('set local role porte');
    await cx.interroger("select set_config('app.espace_id', $1, true), set_config('app.utilisateur', $2, true)", [ESPACE, 'lea@exemple.test', null, null, 'ecran']);
    const r = await recevoirPieceCourrier(cx, { stockage: m.stockage, bucket: 'reserve-essai', etiquette: 'bl', piece: { id: p.id, courriel_id: p.courriel_id, nom_fichier: p.nom_fichier, type_mime: p.type_mime, fichier_path: p.fichier_path, recu_le: p.recu_le }, ...options });
    await cx.interroger(options.aBlanc ? 'rollback' : 'commit');
    cx.liberer();
    return r;
  }

  test('1a même fichier par deux e-mails : un seul bon, « Déjà dans les bons » ; un autre fichier fait un autre bon', async () => {
    const m = monterBons();
    const premier = await m.trier(m.piece, 'bl');
    const r = await m.trier(m.autre(), 'bl');
    assert.equal(m.e.bls.length, 1);
    assert.deepEqual([r.rangement.ok, r.rangement.id, r.rangement.texte, r.rangement.texte_court, r.rangement.lien_cible], [true, premier.rangement.id, DEJA, 'Déjà dans les bons', null]);
    assert.ok(reponseAchatsValide(r.rangement));
    await m.trier(m.autre(Buffer.from('autre photo (inventée)')), 'bl');
    assert.equal(m.e.bls.length, 2);
  });

  test('1c la même pièce rejouée : la réponse d\'avant, inchangée', async () => {
    const m = monterBons();
    await recevoir(m, m.piece);
    const r = await recevoir(m, m.piece);
    assert.equal(r.texte, 'Rangé comme BL');
    assert.equal(m.e.bls.length, 1);
  });

  test('2 même fichier, bon supprimé : le message « supprimé », rien de créé ; un exemplaire visible passe avant un exemplaire supprimé', async () => {
    const m = monterBons();
    const premier = await recevoir(m, m.piece);
    m.e.blSupprimes.add(premier.id);
    const r = await recevoir(m, m.autre());
    assert.equal(r.texte, 'Ce bon de livraison a été supprimé : remets-le depuis « Historique » des factures (bouton « Remettre »)');
    assert.equal(m.e.bls.length, 1);
    // Un double d'avant ce contrôle, resté visible : c'est lui qu'on désigne.
    m.e.bls.push({ id: '99999999-9999-4999-8999-999999999999', source_nom: SOURCE_NOM_COURRIER, source_ref: 'ancien', fichier_path: m.e.bls[0].fichier_path });
    const s = await recevoir(m, m.autre());
    assert.deepEqual([s.id, s.texte], ['99999999-9999-4999-8999-999999999999', DEJA]);
  });

  test('1d le même fichier déjà rangé comme facture, puis reçu comme bon : le bon est créé', async () => {
    const m = monterBons();
    const pdf = Buffer.from('%PDF-1.7 facture (inventée)');
    const facture = m.autre(pdf);
    m.e.pieces.get(facture).type_mime = 'application/pdf';
    await m.trier(facture, 'facture');
    const r = await m.trier(m.autre(pdf), 'bl');
    assert.equal(r.rangement.texte, 'Rangé comme BL');
    assert.equal(m.e.bls.length, 1);
  });

  test('1e stockage en panne : le bon est créé comme avant et l\'échec est au journal ; essai à blanc : rien d\'écrit, la même réponse', async () => {
    const m = monterBons();
    await recevoir(m, m.piece);
    const autre = m.autre();
    const avant = [...m.stockage.fichiers.keys()].sort();
    const blanc = await recevoir(m, autre, { aBlanc: true });
    assert.equal(blanc.texte, DEJA);
    assert.deepEqual([...m.stockage.fichiers.keys()].sort(), avant);
    assert.equal(m.e.bls.length, 1);
    m.stockage.memeContenu = async () => { throw Object.assign(new Error('détail'), { code: 503 }); };
    const lignes = []; const ecrire = process.stderr.write;
    process.stderr.write = (t) => { lignes.push(String(t)); return true; };
    try { assert.equal((await recevoir(m, autre)).texte, 'Rangé comme BL'); } finally { process.stderr.write = ecrire; }
    assert.equal(m.e.bls.length, 2);
    assert.equal(lignes.filter((l) => l.includes('stockage_illisible')).length, 1);
    assert.ok(!lignes.some((l) => l.includes('détail')), 'jamais le message');
  });
});

// 250 (décision du 29/12/2026) : le même PDF reçu par un autre e-mail après un rejet fait une facture neuve ; pas rejetée, on désigne celle qui existe.
describe('250 Courrier : un PDF renvoyé après un rejet', () => {
  const F1 = '00000000-0000-4000-8000-000000000001', F2 = '00000000-0000-4000-8000-000000000002';
  const piece = { id: '11111111-1111-4111-8111-111111111111', courriel_id: '22222222-2222-4222-8222-222222222222', nom_fichier: 'x.pdf', type_mime: 'application/pdf', fichier_path: 'courrier/a/b', recu_le: '2026-12-25T08:00:00Z' };
  const stockage = { lire: async () => ({ contenu: Buffer.from('%PDF-1.7 essai') }), ecrire: async () => {}, memeContenu: async () => ['factures/ancien.pdf'] };
  const cx = (rejetee, ecrits) => ({ async interroger(sql) {
    if (sql.startsWith('insert into public.factures_scans')) { ecrits.push(sql); return { rows: [{ id: 's2', facture_id: F2 }] }; }
    if (sql.includes('s.fichier_path = any')) return { rows: rejetee && sql.includes("r.statut = 'refusee'") ? [] : [{ id: 's1', facture_id: F1, supprimee: false }] };
    return { rows: [] };
  } });
  test('250-a rejetée : une fiche neuve ; pas rejetée : aucune seconde fiche', async () => {
    const { recevoirPieceCourrier } = await import('../functions/src/base/achats-pont-courrier.js');
    for (const [rejetee, fiche, n] of [[true, F2, 1], [false, F1, 0]]) {
      const ecrits = [];
      const r = await recevoirPieceCourrier(cx(rejetee, ecrits), { stockage, bucket: 'b', piece, etiquette: 'facture' });
      assert.deepEqual([r.fiche_id, ecrits.length], [fiche, n]);
    }
  });
});
