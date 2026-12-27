// Gabarit « fenêtre e-mail », PR E3 : le troisième usage du SEUL fichier d'envoi (functions/src/base/tresorerie-courriel-envoi.js) : l'e-mail qu'une personne envoie depuis l'écran.
// AUCUN e-mail ne part : la bibliothèque d'envoi est FAUSSE (injectée). Les deux robots (lundi, échéances) gardent leurs propres tests, inchangés : tests/tresorerie-courriel.test.js et tests/echeances-courriel.test.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { envoyerCourriel, ErreurEnvoi, PREFIXE_ID_APP, PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES, DELAIS_ENVOI, PIECES_MAX, CODES_ENVOI } from '../functions/src/base/tresorerie-courriel-envoi.js';

const BOITE = 'achats@entreprise-exemple.test';
const REGLAGE = { hote: 'envoi.hote-exemple.test', port: 587, utilisateur: BOITE, mot_de_passe: 'faux-mot-de-passe', de: `Achats Exemple <${BOITE}>` };
const ID = '0b9d4c1e-5a2f-4e3b-9c8d-7f6e5d4c3b2a';
const APP = (sur = {}) => ({ reglage: REGLAGE, a: ['commercial@exemple.test'], cc: [], objet: 'Essai', texte: 'Bonjour', prefixeId: PREFIXE_ID_APP, idUnique: ID, marque: 'espace-essai', ...sur });
function fausseBib(reponse = null) {
  const appels = [];
  return { appels, createTransport: (o) => ({ sendMail: async (m) => { appels.push({ o, m }); if (reponse instanceof Error) throw reponse; return reponse ?? { accepted: [...m.to, ...(m.cc ?? [])].map((x) => x.address), rejected: [] }; }, close() {} }) };
}
const refuse = (promesse, code, sansConnexion) => assert.rejects(promesse, (e) => { assert.ok(e instanceof ErreurEnvoi); assert.equal(e.code, code); if (sansConnexion !== undefined) assert.equal(e.sansConnexion, sansConnexion); return true; });

describe('E3 le fichier d’envoi, e-mail d’une personne (préfixe `courriel-app-`)', () => {
  test('l’identifiant du message porte le numéro de demande ENTIER : unique par e-mail (deux e-mails le même jour n’ont pas le même)', async () => {
    const bib = fausseBib();
    await envoyerCourriel(APP({ nodemailer: bib }));
    await envoyerCourriel(APP({ idUnique: 'ffffffff-5a2f-4e3b-9c8d-7f6e5d4c3b2a', jour: '2026-12-28', nodemailer: bib }));
    assert.deepEqual(bib.appels.map((x) => x.m.messageId), [`<courriel-app-${ID}-espaceessai@entreprise-exemple.test>`, '<courriel-app-ffffffff-5a2f-4e3b-9c8d-7f6e5d4c3b2a-espaceessai@entreprise-exemple.test>']);
    assert.equal(PREFIXE_ID_APP, 'courriel-app-');
    // Sans numéro, ou avec autre chose qu'un numéro de demande : refus avant toute connexion.
    for (const idUnique of [null, undefined, '', '2026-12-28', ID.toUpperCase(), `${ID}>\r\nBcc: x@exemple.test`, 12]) {
      const b = fausseBib();
      await refuse(envoyerCourriel(APP({ idUnique, nodemailer: b })), 'autre', true);
      assert.equal(b.appels.length, 0);
    }
  });
  test('plusieurs pièces jointes, dans l’ordre donné ; 10 au plus ; une pièce mal formée est refusée avant toute connexion', async () => {
    const bib = fausseBib();
    const pieces = [{ nom: 'a.pdf', contenu: Buffer.from('%PDF-a') }, { nom: 'b.png', contenu: Buffer.from('png') }, { nom: 'c.txt', contenu: Buffer.from('c') }];
    await envoyerCourriel(APP({ pieces, nodemailer: bib }));
    assert.deepEqual(bib.appels[0].m.attachments, pieces.map((p) => ({ filename: p.nom, content: p.contenu })));
    await envoyerCourriel(APP({ pieces: [], nodemailer: bib }));
    assert.equal(bib.appels[1].m.attachments, undefined);
    assert.equal(PIECES_MAX, 10);
    const dix = Array.from({ length: PIECES_MAX }, (_, i) => ({ nom: `f${i}.pdf`, contenu: Buffer.from('x') }));
    await envoyerCourriel(APP({ pieces: dix, nodemailer: bib }));
    assert.equal(bib.appels[2].m.attachments.length, 10);
    for (const mauvaises of [[...dix, dix[0]], [{ nom: 'a.pdf', contenu: 'texte' }], [{ nom: '', contenu: Buffer.from('x') }], [null], 'a.pdf', { nom: 'a.pdf', contenu: Buffer.from('x') }]) {
      await refuse(envoyerCourriel(APP({ pieces: mauvaises, nodemailer: bib })), 'autre', true);
    }
    await refuse(envoyerCourriel(APP({ piece: dix[0], pieces: dix, nodemailer: bib })), 'autre', true);
    assert.equal(bib.appels.length, 3);
  });
  test('`avecRefusees` : les adresses refusées par le serveur d’envoi sont rendues, seulement si elles sont dans la demande (jamais un texte de la bibliothèque)', async () => {
    const bib = fausseBib({ accepted: ['commercial@exemple.test'], rejected: ['INCONNU@exemple.test', { address: 'copie@exemple.test' }, 'texte libre du serveur', 'inconnu@exemple.test', null] });
    const r = await envoyerCourriel(APP({ a: ['commercial@exemple.test', 'inconnu@exemple.test'], cc: ['copie@exemple.test'], avecRefusees: true, nodemailer: bib }));
    assert.deepEqual(r, { acceptes: 1, rejetes: 5, refusees: ['inconnu@exemple.test', 'copie@exemple.test'] });
    // Sans le demander : la réponse des robots, inchangée.
    assert.deepEqual(await envoyerCourriel(APP({ nodemailer: fausseBib() })), { acceptes: 1, rejetes: 0 });
    // Personne n'a accepté : refus du serveur d'envoi.
    await refuse(envoyerCourriel(APP({ avecRefusees: true, nodemailer: fausseBib({ accepted: [], rejected: ['commercial@exemple.test'] }) })), 'smtp_refuse', false);
  });
  test('délais réglables par l’appelant : raccourcis seulement (jamais plus longs que ceux des robots, jamais sous 1 seconde, jamais autre chose qu’un entier)', async () => {
    const bib = fausseBib();
    const lus = async (delais) => { await envoyerCourriel(APP({ delais, nodemailer: bib })); const { o } = bib.appels.at(-1); return [o.connectionTimeout, o.greetingTimeout, o.socketTimeout]; };
    const robots = [DELAIS_ENVOI.connexion, DELAIS_ENVOI.accueil, DELAIS_ENVOI.inactivite];
    assert.deepEqual(robots, [20_000, 20_000, 120_000]);
    assert.deepEqual(await lus({ connexion: 10_000, accueil: 5_000, inactivite: 30_000 }), [10_000, 5_000, 30_000]);
    assert.deepEqual(await lus({ connexion: 10_000 }), [10_000, 20_000, 120_000]);
    for (const d of [null, {}, { connexion: 999, accueil: 0, inactivite: -1 }, { connexion: 20_001, accueil: 1e9, inactivite: 120_001 }, { connexion: '5000', accueil: 5000.5, inactivite: Infinity }, { connexion: NaN }]) assert.deepEqual(await lus(d), robots, JSON.stringify(d));
    assert.ok(Object.isFrozen(DELAIS_ENVOI));
  });
  test('avant ou pendant le contenu : `avantContenu` n’est vrai que si rien n’a pu partir ; `sansConnexion` seulement pour un refus fait ici', async () => {
    const e = (code, command, responseCode, plus = {}) => Object.assign(new Error('texte de la bibliothèque, jamais repris'), { code, command, responseCode, ...plus });
    const lu = async (erreur) => { try { await envoyerCourriel(APP({ nodemailer: fausseBib(erreur) })); } catch (x) { return [x.code, x.avantContenu, x.sansConnexion, x.message]; } return null; };
    for (const [erreur, attendu] of [
      [e('EDNS'), ['smtp_injoignable', true]], [e('ETLS'), ['smtp_injoignable', true]], [e('ECONNREFUSED'), ['smtp_injoignable', true]], [e('ENOTFOUND'), ['smtp_injoignable', true]],
      [e('ESOCKET', 'CONN', undefined, { originalCode: 'ECONNREFUSED' }), ['smtp_injoignable', true]], [e('ETIMEDOUT', 'CONN', undefined, { timeoutType: 'CONNECT_TIMEOUT' }), ['smtp_injoignable', true]],
      [e('ETIMEDOUT', 'CONN', undefined, { timeoutType: 'GREETING_TIMEOUT' }), ['smtp_injoignable', true]], [e('ETIMEDOUT', 'CONN', undefined, { timeoutType: 'UPGRADE_TIMEOUT' }), ['smtp_injoignable', true]],
      // La bibliothèque met « CONN » aussi sur une coupure ou un silence APRÈS le contenu : tout ce qui n'est pas certain est un doute.
      [e('ECONNECTION', 'CONN'), ['smtp_injoignable', false]], [e('ETIMEDOUT', 'CONN', undefined, { timeoutType: 'SOCKET_TIMEOUT' }), ['smtp_injoignable', false]], [e('ESOCKET', 'CONN'), ['smtp_injoignable', false]], [e('ECONNRESET', 'CONN'), ['smtp_injoignable', false]],
      [e('ETIMEDOUT', 'DATA'), ['smtp_injoignable', false]], [e('ETIMEDOUT'), ['smtp_injoignable', false]], [e('ESOCKET', 'MAIL FROM'), ['smtp_injoignable', false]], [e('ECONNRESET', 'RCPT TO'), ['smtp_injoignable', false]],
      [e('EAUTH', 'AUTH PLAIN'), ['smtp_refuse', true]], [e('EENVELOPE', 'RCPT TO'), ['smtp_refuse', false]], [e('EMESSAGE', 'DATA'), ['smtp_refuse', false]], [e(undefined, undefined, 552), ['smtp_refuse', false]],
      [e('EBIZARRE'), ['autre', false]], [new Error('inconnue'), ['autre', false]],
    ]) {
      const [code, avant, sans, message] = await lu(erreur);
      assert.deepEqual([code, avant, sans], [...attendu, false], `${erreur.code} ${erreur.command}`);
      assert.equal(message, code, 'le texte de la bibliothèque n’est jamais repris');
      assert.ok(CODES_ENVOI.includes(code));
    }
    // Refus faits ici, avant toute connexion : réglage illisible, adresse hors forme, bibliothèque absente.
    await refuse(envoyerCourriel(APP({ reglage: '{}', nodemailer: fausseBib() })), 'reglage_smtp', true);
    await refuse(envoyerCourriel(APP({ a: [], nodemailer: fausseBib() })), 'autre', true);
    await refuse(envoyerCourriel(APP({ a: ['Nom <a@exemple.test>'], nodemailer: fausseBib() })), 'autre', true);
    await refuse(envoyerCourriel(APP({ nodemailer: {} })), 'autre', true);
    await refuse(envoyerCourriel(APP({ prefixeId: 'autre-prefixe-', nodemailer: fausseBib() })), 'autre', true);
    assert.deepEqual([new ErreurEnvoi('smtp_refuse').avantContenu, new ErreurEnvoi('smtp_refuse').sansConnexion, new ErreurEnvoi('nimporte').code], [false, false, 'autre']);
  });
  test('l’e-mail fabriqué : expéditeur du réglage, « À » et « Cc » visibles sans doublon, texte seul, rien d’autre', async () => {
    const bib = fausseBib();
    await envoyerCourriel(APP({ a: ['commercial@exemple.test'], cc: ['Commercial@exemple.test', BOITE, BOITE.toUpperCase()], nodemailer: bib }));
    const { m, o } = bib.appels[0];
    assert.deepEqual(Object.keys(m), ['from', 'to', 'cc', 'subject', 'text', 'html', 'attachments', 'messageId']);
    assert.deepEqual([m.from, m.to, m.cc, m.subject, m.text, m.html, m.attachments], [REGLAGE.de, [{ address: 'commercial@exemple.test' }], [{ address: BOITE }], 'Essai', 'Bonjour', undefined, undefined]);
    assert.deepEqual([o.host, o.port, o.secure, o.requireTLS, o.logger, o.debug], [REGLAGE.hote, 587, false, true, false, false]);
  });
});

describe('E3 les deux robots ne changent pas', () => {
  test('un robot garde son identifiant par jour, sa pièce unique, ses délais et sa réponse { acceptes, rejetes }', async () => {
    for (const prefixeId of [PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES, undefined]) {
      const bib = fausseBib();
      const piece = { nom: 'tresorerie.pdf', contenu: Buffer.from('%PDF') };
      const r = await envoyerCourriel({ reglage: REGLAGE, a: ['personne@exemple.test'], cc: ['copie@exemple.test'], objet: 'Lundi', texte: 't', html: '<p>t</p>', jour: '2026-12-28', piece, prefixeId, marque: 'espace-essai', nodemailer: bib });
      assert.deepEqual(r, { acceptes: 2, rejetes: 0 });
      const { m, o } = bib.appels[0];
      assert.equal(m.messageId, `<${prefixeId ?? PREFIXE_ID_MESSAGE}2026-12-28-espaceessai@entreprise-exemple.test>`);
      assert.deepEqual(m.attachments, [{ filename: 'tresorerie.pdf', content: piece.contenu }]);
      assert.deepEqual([o.connectionTimeout, o.greetingTimeout, o.socketTimeout], [20_000, 20_000, 120_000]);
    }
  });
  test('un robot qui demanderait une option réservée à l’e-mail d’une personne est refusé, avant toute connexion', async () => {
    const ROBOT = { reglage: REGLAGE, a: ['personne@exemple.test'], objet: 'Lundi', texte: 't', jour: '2026-12-28' };
    for (const prefixeId of [PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES]) {
      for (const option of [{ idUnique: ID }, { pieces: [] }, { delais: { connexion: 5000 } }, { avecRefusees: true }]) {
        const bib = fausseBib();
        await refuse(envoyerCourriel({ ...ROBOT, prefixeId, ...option, nodemailer: bib }), 'autre', true);
        assert.equal(bib.appels.length, 0, JSON.stringify(option));
      }
    }
  });
});
