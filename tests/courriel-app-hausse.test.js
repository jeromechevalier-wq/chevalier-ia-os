// Gabarit « fenêtre e-mail », PR E5 : l'usage « hausse_fournisseur » (functions/src/base/courriel-usage-hausse-fournisseur.js) et la lecture `courriel_suivi` du service d'écran `courriel_`.
// Un test par critère de la spec (§ 14) côté serveur : 30 (l'e-mail part et le contact est noté), 31 (une pièce d'un autre fournisseur ou d'un autre espace est refusée), 32 (le fil sait dire
// qu'un contact vient d'un e-mail parti). AUCUN e-mail ne part : la fonction d'envoi est FAUSSE, le secret est faux, la base est une fausse base en mémoire
// (le vrai PostgreSQL : outils/base/tester-courriel-app.mjs). Exemples inventés : adresses en « .test », aucun nom réel, montants à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServiceCourrielApp, ACTIONS_COURRIEL_APP } from '../functions/src/base/courriel-app.js';
import { MAX_REFERENCES_SUIVI } from '../functions/src/base/courriel-suivi.js';
import { USAGES_COURRIEL, usageValide } from '../functions/src/base/courriel-usages.js';
import { usageHausseFournisseur, nomPieceFacture, MAX_NEGOCIATIONS_COURRIEL } from '../functions/src/base/courriel-usage-hausse-fournisseur.js';
import { creerGardeAchats } from '../functions/src/base/echeances-base.js';

const RACINE = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, RACINE), 'utf8');
const QUI = 'achats@entreprise-exemple.test';
const BOITE = 'envoi@entreprise-exemple.test';
const SECRET = JSON.stringify({ hote: 'envoi.hote-exemple.test', port: 465, utilisateur: BOITE, mot_de_passe: 'faux-mot-de-passe-des-essais', de: `Achats Exemple <${BOITE}>` });
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const NAV = (email = QUI) => ({ voie: 'navigateur', email });
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F_A = id(1), F_B = id(2);                       // deux fournisseurs
const D1 = id(11), D2 = id(12), D_B = id(13), D_FINIE = id(14), D_ARCHIVEE = id(15);
const FA1 = id(21), FA2 = id(22), FA_B = id(23), FA_SANS_FICHIER = id(24), FA_AUTRE_ESPACE = id(25), FA_ARCHIVEE = id(26);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 32)]);
const code = (promesse, attendu, statut) => assert.rejects(promesse, (e) => { assert.equal(e.code, attendu, `${e.code} : ${e.message}`); if (statut) assert.equal(e.statut, statut); return true; });

/** Ce que la base de CET espace contient (la sécurité par ligne ne montre rien d'un autre espace : `FA_AUTRE_ESPACE` n'y est donc pas). */
const donnees = () => ({
  negociations: [
    { id: D1, fournisseur_id: F_A, decision: 'a_negocier', archive_le: null }, { id: D2, fournisseur_id: F_A, decision: 'a_negocier', archive_le: null },
    { id: D_B, fournisseur_id: F_B, decision: 'a_negocier', archive_le: null }, { id: D_FINIE, fournisseur_id: F_A, decision: 'acceptee', archive_le: null },
    { id: D_ARCHIVEE, fournisseur_id: F_A, decision: 'a_negocier', archive_le: '2026-12-01T08:00:00Z' },
  ],
  factures: [
    { id: FA1, fournisseur_id: F_A, numero: 'FA-2026-0412', fichier_path: 'espace-essai/fa1.pdf' }, { id: FA2, fournisseur_id: F_A, numero: 'FA/2026:0431', fichier_path: 'espace-essai/fa2.pdf' },
    { id: FA_B, fournisseur_id: F_B, numero: 'FB-1', fichier_path: 'espace-essai/fb.pdf' }, { id: FA_SANS_FICHIER, fournisseur_id: F_A, numero: 'FA-3', fichier_path: null },
    { id: FA_ARCHIVEE, fournisseur_id: F_A, numero: 'FA-4', fichier_path: 'espace-essai/fa4.pdf', archivee_le: '2026-12-01T08:00:00Z' },
  ],
});

/** Une FAUSSE base en mémoire : les trois fonctions de la migration 231, les lectures de l'usage, `noter_contacts_groupes`, la vue des envois ; de vraies transactions (un rollback défait tout). */
function fausseBase({ refusGeste = null, gesteSansReference = false, pasInstallee = false } = {}) {
  let etat = { ...donnees(), envois: [], contacts: [] };
  let sauvegarde = null;
  const requetes = [];
  async function interroger(sql, v = []) {
    requetes.push(sql);
    if (/^begin/.test(sql)) { sauvegarde = structuredClone(etat); return { rows: [] }; }
    if (sql === 'rollback') { etat = sauvegarde ?? etat; return { rows: [] }; }
    if (sql.includes('courriel_') && pasInstallee) throw Object.assign(new Error('relation inconnue'), { code: '42P01' });
    if (sql.includes('courriel_lire_etat')) return { rows: [{ r: { restant: 50 } }] };
    if (sql.includes('courriel_reserver')) {
      const [demande, usage, cible, destinataires, , factures] = v;
      const e = { id: randomUUID(), demande, usage, cible, destinataires, factures, issue: null };
      etat.envois.push(e);
      return { rows: [{ r: { resultat: 'reserve', envoi_id: e.id, etat: 'en_cours', restant: 49 } }] };
    }
    if (sql.includes('courriel_noter_issue')) {
      const [envoi, issue, codeIssue, partiLe, , gesteJoue, reference] = v;
      etat.envois.find((x) => x.id === envoi).issue = { issue, code: codeIssue, parti_le: partiLe, geste_joue: gesteJoue, reference };
      return { rows: [{ r: {} }] };
    }
    if (sql.includes('from public.decisions_hausses')) return { rows: etat.negociations.filter((n) => v[0].includes(n.id)) };
    if (sql.includes('from public.factures')) return { rows: etat.factures.filter((f) => v[0].includes(f.id) && f.fournisseur_id === v[1] && !(sql.includes('f.archivee_le is null') && f.archivee_le)) };
    if (sql.includes('public.noter_contacts_groupes(')) {
      if (refusGeste) throw Object.assign(new Error('refus'), { code: 'P0001', detail: refusGeste });
      const appel = gesteSansReference ? null : randomUUID();
      etat.contacts.push({ decisions: v[0], qui: v[1], appel });
      return { rows: [{ r: appel }] };
    }
    if (sql.includes('public.v_courriels_envois')) {
      return { rows: etat.envois.filter((e) => e.usage === v[0] && e.issue?.issue === 'parti' && v[1].includes(e.issue.reference)).map((e) => ({ reference: e.issue.reference, parti_le: new Date(e.issue.parti_le), destinataires: e.destinataires })) };
    }
    return { rows: [] };
  }
  return { ouvrir: async () => ({ interroger, liberer() {} }), requetes, envois: () => etat.envois, contacts: () => etat.contacts };
}

/** Le service, tout en faux. `achatsFermes` : la réponse de la garde des Achats (faux = ouvert), ou une fonction. */
function monter({ achatsFermes = false, sansGarde = false, ...o } = {}) {
  const base = fausseBase(o);
  const partis = [];
  const lus = [];
  const service = creerServiceCourrielApp({
    lireConfiguration: async () => CONFIG,
    ouvrirConnexion: base.ouvrir,
    lireSecret: async () => SECRET,
    stockage: { lire: async (bucket, chemin) => { lus.push([bucket, chemin]); return { contenu: PDF }; } },
    estCompteAutorise: async (e) => e === QUI,
    outilsUsages: sansGarde ? { estTitulaire: async () => true } : { estTitulaire: async () => false, achatsFermes: typeof achatsFermes === 'function' ? achatsFermes : async () => achatsFermes },
    envoyer: async (args) => { partis.push(args); return { acceptes: args.a.length + args.cc.length, rejetes: 0, refusees: [] }; },   // la FAUSSE fonction d'envoi : rien ne part
    journal: () => {},
  });
  const demande = (sur = {}) => ({ usage: 'hausse_fournisseur', cible: { fournisseur_id: F_A, decision_ids: [D2, D1] }, demande_id: randomUUID(), a: ['commercial@fournisseur-exemple.test'], cc: [], copie_a_moi: false,
    objet: 'Hausse de prix : demande d’avoir de 116,00 € HT', message: 'Bonjour,\nNous demandons un avoir de 116,00 € HT.\nCordialement', pieces_proposees: [], pieces_ajoutees: [], renvoyer: false, ...sur });
  const envoyer = (sur = {}, qui = NAV()) => service.executer(qui, { action: 'courriel_envoyer', ...demande(sur) });
  const suivi = (corps, qui = NAV()) => service.executer(qui, { action: 'courriel_suivi', ...corps });
  return { service, base, partis, lus, envoyer, suivi };
}

describe('E5 l’usage « hausse_fournisseur » : sa place dans la liste fermée, sa forme', () => {
  test('30 (serveur) l’usage est servi, dans un fichier à lui, avec une ligne dans le registre ; sa forme est valide et gelée', () => {
    assert.deepEqual(Object.keys(USAGES_COURRIEL), ['essai', 'hausse_fournisseur']);
    assert.equal(USAGES_COURRIEL.hausse_fournisseur, usageHausseFournisseur);
    assert.ok(Object.isFrozen(usageHausseFournisseur) && usageValide(usageHausseFournisseur));
    assert.deepEqual([usageHausseFournisseur.nom, typeof usageHausseFournisseur.controler, usageHausseFournisseur.piecesAjoutees, typeof usageHausseFournisseur.geste], ['hausse_fournisseur', 'function', true, 'function']);
    // L'usage n'écrit dans aucune table lui-même : des lectures, et LA fonction de la base que « Copier » joue déjà.
    const source = lire('functions/src/base/courriel-usage-hausse-fournisseur.js');
    assert.ok(!/\b(insert|update|delete)\b/i.test(source), 'aucune écriture directe');
    assert.match(source, /select public\.noter_contacts_groupes\(\$1::uuid\[\], \$2::text\)/);
    assert.ok(!/courriels_envois/.test(source), 'les tables d’envois ne sont écrites que par les fonctions de la base, jouées par le cœur');
  });
  test('30 (serveur) le sujet : un fournisseur et 1 à 50 négociations, rangés dans un ordre stable ; toute autre forme est refusée', () => {
    const c = usageHausseFournisseur.cible;
    assert.deepEqual(c({ decision_ids: [D2.toUpperCase(), D1], fournisseur_id: F_A.toUpperCase() }), { fournisseur_id: F_A, decision_ids: [D1, D2] });
    assert.deepEqual(JSON.stringify(c({ fournisseur_id: F_A, decision_ids: [D1, D2] })), JSON.stringify(c({ decision_ids: [D2, D1], fournisseur_id: F_A })), 'même sujet, même texte : la règle des 10 minutes compare ce texte');
    for (const mauvais of [null, [], {}, { fournisseur_id: F_A }, { decision_ids: [D1] }, { fournisseur_id: F_A, decision_ids: [] }, { fournisseur_id: F_A, decision_ids: [D1, D1] }, { fournisseur_id: F_A, decision_ids: [D1, D1.toUpperCase()] },
      { fournisseur_id: 'f-a', decision_ids: [D1] }, { fournisseur_id: F_A, decision_ids: ['../x'] }, { fournisseur_id: F_A, decision_ids: [D1], chemin: 'x' }, { fournisseur_id: F_A, decision_ids: D1 },
      { fournisseur_id: F_A, decision_ids: Array.from({ length: MAX_NEGOCIATIONS_COURRIEL + 1 }, (_, i) => id(1000 + i)) }]) assert.equal(c(mauvais), null, JSON.stringify(mauvais)?.slice(0, 80));
    assert.equal(c({ fournisseur_id: F_A, decision_ids: Array.from({ length: MAX_NEGOCIATIONS_COURRIEL }, (_, i) => id(1000 + i)) }).decision_ids.length, MAX_NEGOCIATIONS_COURRIEL);
  });
  test('30 (serveur) qui peut envoyer : les gardes des Achats (module allumé, Achats pas réservés à un autre) ; garde absente, en panne ou qui ne répond pas « faux » : refus AVANT la base et avant tout envoi', async () => {
    for (const [nom, o] of [['Achats fermés', { achatsFermes: true }], ['garde en panne', { achatsFermes: async () => { throw new Error('modules_illisibles'); } }], ['réponse floue', { achatsFermes: async () => undefined }], ['garde pas câblée', { sansGarde: true }]]) {
      const p = monter(o);
      await code(p.envoyer(), 'usage_refuse', 403);
      assert.deepEqual([p.base.requetes.length, p.partis.length], [0, 0], nom);
    }
    await code(monter().envoyer({}, NAV('inconnu@ailleurs-exemple.test')), 'acces_refuse', 403);
    // La garde elle-même : aucun module des Achats allumé = fermé ; Achats réservés = fermé pour un compte qui n'est pas titulaire ; réglage illisible = panne (donc refus).
    const garde = (reglage, { actifs = ['achatsfournisseurs'], reserves = [], titulaires = [] } = {}) => creerGardeAchats({ lireReglageModules: async () => reglage, modulesActifs: () => actifs, modulesReserves: () => reserves, comptesTitulaires: async () => titulaires });
    assert.equal(await garde({ etat: 'present', brut: {} })(QUI), false);
    assert.equal(await garde({ etat: 'present', brut: {} }, { actifs: ['crm', 'devis'] })(QUI), true, 'aucun module des Achats allumé');
    assert.equal(await garde({ etat: 'present', brut: {} }, { reserves: ['achatsfactures'] })(QUI), true, 'Achats réservés à un autre compte');
    assert.equal(await garde({ etat: 'present', brut: {} }, { reserves: ['achatsfactures'], titulaires: [QUI] })(QUI), false, 'le titulaire passe');
    assert.equal(await garde({ etat: 'absent' }, { actifs: [] })(QUI), false, 'maison sans réglage de modules : comme les gestes des Achats, seule la réserve compte');
    await assert.rejects(garde({ etat: 'indisponible' })(QUI), /modules_illisibles/);
    // Le câblage : un outil de plus dans `outilsUsages`, lu dans les mêmes réglages que les portes « Échéances ».
    assert.match(lire('functions/src/index.js'), /achatsFermes: \(qui\) => serviceEcheancesPorte\.achatsFermes\(qui\),/);
  });
});

describe('E5 critère 30 : « Envoyer » fait partir l’e-mail et note le contact', () => {
  test('30 (serveur) l’e-mail part UNE fois ; le contact est noté par `noter_contacts_groupes` dans la MÊME transaction que l’issue « parti » ; sa référence est rangée dans l’issue', async () => {
    const p = monter();
    const r = await p.envoyer();
    assert.deepEqual([r.etat, r.metier, r.refusees], ['parti', 'fait', []]);
    assert.equal(p.partis.length, 1);
    assert.deepEqual([p.partis[0].a, p.partis[0].objet], [['commercial@fournisseur-exemple.test'], 'Hausse de prix : demande d’avoir de 116,00 € HT']);
    assert.deepEqual(p.base.contacts().map((c) => [c.decisions, c.qui]), [[[D1, D2], QUI]], 'les négociations cochées, triées ; la personne est le compte vérifié');
    const e = p.base.envois()[0];
    assert.deepEqual([e.usage, JSON.parse(e.cible), e.issue.issue, e.issue.geste_joue, e.issue.reference], ['hausse_fournisseur', { fournisseur_id: F_A, decision_ids: [D1, D2] }, 'parti', true, p.base.contacts()[0].appel]);
    const fin = p.base.requetes.slice(p.base.requetes.lastIndexOf(p.base.requetes.findLast((s) => /^begin/.test(s))));
    assert.deepEqual(fin.filter((s) => /noter_contacts_groupes|noter_issue|^commit/.test(s)).map((s) => (/noter_contacts/.test(s) ? 'contact' : /noter_issue/.test(s) ? 'issue' : 'commit')), ['contact', 'issue', 'commit']);
  });
  test('30 (serveur) le contact du jour était déjà noté (la base ne rend pas de référence) : l’e-mail est parti, `metier: fait`, l’issue n’a pas de référence', async () => {
    const p = monter({ gesteSansReference: true });
    const r = await p.envoyer();
    assert.deepEqual([r.etat, r.metier, p.base.envois()[0].issue.reference, p.base.envois()[0].issue.geste_joue], ['parti', 'fait', null, true]);
  });
  test('30 (serveur) la base refuse le contact APRÈS le départ (négociation changée entre-temps) : l’écran reçoit `parti` et `metier: refuse`, aucun second envoi, aucun contact noté', async () => {
    const p = monter({ refusGeste: 'decision_changee' });
    const r = await p.envoyer();
    assert.deepEqual([r.etat, r.metier, p.partis.length, p.base.contacts().length], ['parti', 'refuse', 1, 0]);
    assert.deepEqual([p.base.envois()[0].issue.issue, p.base.envois()[0].issue.geste_joue, p.base.envois()[0].issue.reference], ['parti', false, null]);
  });
  test('30 (serveur) le sujet est contrôlé dans la base AVANT l’envoi : négociation d’un autre fournisseur, inconnue (autre espace), terminée ou archivée : `usage_refuse`, la réservation est annulée, rien ne part', async () => {
    for (const ids of [[D1, D_B], [D_B], [id(999)], [D1, D_FINIE], [D_ARCHIVEE]]) {
      const p = monter();
      await code(p.envoyer({ cible: { fournisseur_id: F_A, decision_ids: ids } }), 'usage_refuse', 403);
      assert.deepEqual([p.base.envois().length, p.partis.length, p.base.contacts().length], [0, 0, 0], ids.join(','));
    }
  });
});

describe('E5 critère 31 : les pièces jointes sont des factures de cet espace ET de ce fournisseur', () => {
  test('31 des factures du fournisseur : lues par le serveur dans la réserve, par le chemin rangé dans la base ; nommées d’après leur numéro', async () => {
    const p = monter();
    const r = await p.envoyer({ pieces_proposees: [FA2, FA1.toUpperCase()] });
    assert.equal(r.etat, 'parti');
    assert.deepEqual(p.lus, [['reserve-essai', 'factures/espace-essai/fa2.pdf'], ['reserve-essai', 'factures/espace-essai/fa1.pdf']]);
    assert.deepEqual(p.partis[0].pieces.map((x) => [x.nom, x.contenu.length]), [['Facture FA 2026 0431.pdf', PDF.length], ['Facture FA-2026-0412.pdf', PDF.length]]);
    assert.deepEqual(p.base.envois()[0].factures, [FA2, FA1]);
    assert.deepEqual([nomPieceFacture(null), nomPieceFacture('  '), nomPieceFacture('../../etc')], ['Facture.pdf', 'Facture.pdf', 'Facture .. .. etc.pdf']);
  });
  test('31 une facture d’un AUTRE fournisseur, d’un AUTRE espace (invisible ici), inconnue, sans fichier ou archivée : `piece_refusee` ; la réservation est annulée, rien n’est lu dans la réserve, rien ne part, aucun contact noté', async () => {
    for (const [nom, pieces] of [['autre fournisseur', [FA1, FA_B]], ['autre espace', [FA_AUTRE_ESPACE]], ['inconnue', [randomUUID()]], ['sans fichier', [FA_SANS_FICHIER]], ['archivée', [FA1, FA_ARCHIVEE]]]) {
      const p = monter();
      await code(p.envoyer({ pieces_proposees: pieces }), 'piece_refusee', 400);
      assert.deepEqual([p.base.envois().length, p.lus.length, p.partis.length, p.base.contacts().length], [0, 0, 0, 0], nom);
    }
  });
  test('31 jamais un chemin dans la demande : seul un identifiant de facture est accepté, et la lecture des factures filtre sur le fournisseur du sujet', async () => {
    const p = monter();
    await code(p.envoyer({ pieces_proposees: ['espace-essai/fb.pdf'] }), 'piece_refusee');
    await code(p.envoyer({ pieces_proposees: ['../../secret'] }), 'piece_refusee');
    assert.equal(p.lus.length, 0);
    assert.match(lire('functions/src/base/courriel-usage-hausse-fournisseur.js'), /from public\.factures f\n where f\.id = any\(\$1::uuid\[\]\) and f\.fournisseur_id = \$2::uuid/);
  });
});

describe('E5 critère 32 : `courriel_suivi`, la lecture qui dit quels contacts viennent d’un e-mail parti', () => {
  test('32 un contact noté par un envoi : sa référence rend la date et le destinataire ; un contact noté par « Copier » (aucun envoi) : rien', async () => {
    const p = monter();
    const r = await p.envoyer();
    const reference = p.base.contacts()[0].appel;
    const copie = randomUUID();   // la référence d'un contact noté par « Copier » : aucun envoi ne la porte
    assert.deepEqual(await p.suivi({ usage: 'hausse_fournisseur', references: [copie, reference.toUpperCase()] }), { envois: [{ reference, parti_le: r.parti_le, destinataires: ['commercial@fournisseur-exemple.test'] }] });
    assert.deepEqual(await p.suivi({ usage: 'hausse_fournisseur', references: [copie] }), { envois: [] });
    assert.deepEqual(await p.suivi({ usage: 'hausse_fournisseur', references: [] }), { envois: [] });
    // Un e-mail parti dont le contact a été refusé n'a pas de référence : il ne colore aucun contact.
    const refuse = monter({ refusGeste: 'decision_changee' });
    await refuse.envoyer();
    assert.deepEqual(await refuse.suivi({ usage: 'hausse_fournisseur', references: [randomUUID()] }), { envois: [] });
  });
  test('32 une lecture seule : transaction en lecture, la vue des envois, aucune fonction d’écriture ; base sans la migration 231 : aucune ligne, pas d’erreur', async () => {
    const p = monter();
    await p.envoyer();
    const avant = p.base.requetes.length;
    await p.suivi({ usage: 'hausse_fournisseur', references: [p.base.contacts()[0].appel] });
    const jouees = p.base.requetes.slice(avant);
    assert.match(jouees[0], /^begin.*read only/i);
    assert.ok(jouees.some((s) => /from public\.v_courriels_envois v/.test(s)) && !jouees.some((s) => /courriel_reserver|courriel_noter_issue|noter_contacts_groupes/.test(s)));
    assert.deepEqual(await monter({ pasInstallee: true }).suivi({ usage: 'hausse_fournisseur', references: [randomUUID()] }), { envois: [] });
  });
  test('32 mêmes gardes que l’envoi : écran seulement, compte autorisé, usage connu et permis à ce compte ; demande mal formée refusée avant la base', async () => {
    const p = monter();
    const references = [randomUUID()];
    for (const voie of ['assistant', 'n8n', 'routine', 'robot_courrier']) await code(p.service.executer({ voie, email: QUI }, { action: 'courriel_suivi', usage: 'hausse_fournisseur', references }), 'voie_refusee', 403);
    await code(p.suivi({ usage: 'hausse_fournisseur', references }, NAV('inconnu@ailleurs-exemple.test')), 'acces_refuse', 403);
    await code(p.suivi({ usage: 'inconnu', references }), 'usage_refuse', 403);
    await code(p.suivi({ references }), 'usage_refuse', 403);
    await code(p.suivi({ usage: 'essai', references }), 'usage_refuse', 403);   // l'essai est réservé aux titulaires
    await code(monter({ achatsFermes: true }).suivi({ usage: 'hausse_fournisseur', references }), 'usage_refuse', 403);
    for (const mauvaises of [undefined, 'x', [12], ['../x'], Array.from({ length: MAX_REFERENCES_SUIVI + 1 }, () => randomUUID())]) await code(p.suivi({ usage: 'hausse_fournisseur', references: mauvaises }), 'autre', 400);
    assert.equal(p.base.requetes.length, 0, 'aucun de ces refus ne touche la base');
    assert.ok(ACTIONS_COURRIEL_APP.includes('courriel_suivi'));
  });
  test('32 l’écran range `courriel_suivi` et `courriel_etat` parmi les lectures (jamais retenues comme une écriture en attente)', () => {
    assert.match(lire('js/os/supabase.js'), /nom === 'courriel_etat' \|\| nom === 'courriel_suivi'/);
  });
});
