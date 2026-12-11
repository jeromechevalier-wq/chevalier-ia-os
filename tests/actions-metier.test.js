// Actions métier (js/os/actions-metier.js) : faux n8n et faux tickets en mémoire, aucun réseau. Adresses et jetons : inventés (domaine réservé « .invalid »).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { creerActions, ErreurAction, messageServeur, CODES_A_RECHARGER, MESSAGE_REFUS_SERVEUR, MESSAGE_REPONSE_INATTENDUE, ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT, MESSAGE_PAS_CETTE_BASE } from '../js/os/actions-metier.js';
import { creerGestesIban, RAISON_SUPABASE } from '../js/modules/achatscommun/gestes-iban.js';
import { creerClient, ErreurBase } from '../js/os/supabase.js';
import { estConnexionSupabase } from '../js/os/base-reglages.js';

const H = (nom) => ['https', `://n8n-essai.invalid/${nom}`].join('');
const connexion = () => ({ adresseBase: 'x', clePublique: 'y', espace: 'essai', webhooks: { validation: H('v'), actions: H('a'), suggestions: H('s'), ajoutFacture: H('f') } });

function monter({ repondre, lireConnexion = connexion } = {}) {
  const appels = [];
  const tickets = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    appels.push({ url, init });
    const r = await repondre(appels.length, url, init);
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => { if (r.illisible) throw new Error('pas du JSON'); return r.corps; } };
  };
  const demanderTicket = async (usage) => { n += 1; tickets.push(usage); return `ticket-${n}`; };
  return { appels, tickets, a: creerActions({ lireConnexion, demanderTicket, fetchImpl }) };
}
const ok = { status: 200, corps: { ok: true, facture_id: 'f1' } };

describe('un ticket NEUF par appel, jamais le badge', () => {
  test('en-tête Authorization: Bearer <ticket>, bon webhook selon l’usage, corps sans identité ajoutée', async () => {
    const { appels, tickets, a } = monter({ repondre: () => ok });
    await a.appelerActionMetier('archiver', { facture_id: 'f1' });
    await a.validerFacture({ facture_id: 'f1', decision: 'accepter' });
    await a.demanderSuggestions();
    await a.ajouterFacture({ x: 1 });
    assert.deepEqual(tickets, ['actions', 'validation', 'suggestions', 'ajoutFacture']);
    assert.deepEqual(appels.map((c) => c.url), [H('a'), H('v'), H('s'), H('f')]);
    assert.deepEqual(appels.map((c) => c.init.headers.Authorization), ['Bearer ticket-1', 'Bearer ticket-2', 'Bearer ticket-3', 'Bearer ticket-4']);
    assert.deepEqual(JSON.parse(appels[0].init.body), { facture_id: 'f1', action: 'archiver' });
    assert.equal(appels[0].init.method, 'POST');
  });
  test('deux appels de suite : deux tickets différents (jamais réutilisé)', async () => {
    const { appels, a } = monter({ repondre: () => ok });
    await a.demanderSuggestions();
    await a.demanderSuggestions();
    assert.notEqual(appels[0].init.headers.Authorization, appels[1].init.headers.Authorization);
  });
});

describe('401 : un seul nouvel essai avec un ticket neuf', () => {
  test('401 puis succès : réussit, deux tickets', async () => {
    const { appels, tickets, a } = monter({ repondre: (n) => (n === 1 ? { status: 401, corps: {} } : ok) });
    assert.equal((await a.appelerActionMetier('archiver', {})).ok, true);
    assert.equal(tickets.length, 2);
    assert.equal(appels[1].init.headers.Authorization, 'Bearer ticket-2');
  });
  test('401 deux fois : erreur « refus_serveur », pas de troisième essai', async () => {
    const { appels, a } = monter({ repondre: () => ({ status: 401, corps: {} }) });
    await assert.rejects(a.appelerActionMetier('archiver', {}), (e) => e instanceof ErreurAction && e.code === 'refus_serveur' && e.message === MESSAGE_REFUS_SERVEUR);
    assert.equal(appels.length, 2);
  });
});

describe('erreurs en français', () => {
  test('redirections refusées ; une erreur de la demande de ticket (plafond par minute) sort en ErreurAction, rien n’est envoyé', async () => {
    const m = monter({ repondre: () => ok });
    await m.a.demanderSuggestions();
    assert.equal(m.appels[0].init.redirect, 'error');
    const appels = [];
    const a = creerActions({ lireConnexion: connexion, fetchImpl: async (...x) => { appels.push(x); return {}; }, demanderTicket: async () => { const e = new Error('Trop de demandes, réessaie dans une minute.'); e.code = 'refus'; e.detail = 'ticket_trop_de_demandes'; throw e; } });
    await assert.rejects(a.demanderSuggestions(), (e) => e instanceof ErreurAction && e.detail === 'ticket_trop_de_demandes' && /Trop de demandes/.test(e.message));
    assert.equal(appels.length, 0);
  });
  test('un 200 sans « ok: true » n’est pas un succès (corps vide, ok faux, texte illisible)', async () => {
    for (const rep of [{ status: 200, corps: {} }, { status: 200, corps: { ok: false } }, { status: 200, corps: { ok: 'true' } }, { status: 200, corps: null }, { status: 200, illisible: true }]) {
      const { a } = monter({ repondre: () => rep });
      await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.code === 'reponse_inattendue' && e.message === MESSAGE_REPONSE_INATTENDUE);
    }
  });
  test('erreur 4xx : le message du serveur est affiché tel quel, avec son code ; 409 aussi', async () => {
    for (const statut of [400, 409, 422]) {
      const { a } = monter({ repondre: () => ({ status: statut, corps: { erreur: 'Le chantier est terminé.', code: 'chantier_termine' } }) });
      await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.message === 'Le chantier est terminé.' && e.code === 'chantier_termine');
    }
  });
  test('erreur 500 : message générique (le texte du serveur n’est pas montré) ; « deja_traitee » a son message', async () => {
    const { a } = monter({ repondre: () => ({ status: 500, corps: { erreur: 'détail interne' } }) });
    await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.message === 'Une erreur est survenue, réessaie dans un instant.');
    assert.equal(messageServeur(409, { code: 'deja_traitee', erreur: 'autre' }), 'Cette facture a déjà été traitée.');
    assert.equal(messageServeur(400, null), 'Une erreur est survenue, réessaie dans un instant.');
  });
  test('réseau coupé : « Connexion impossible, réessaie. »', async () => {
    const { a } = monter({ repondre: () => new Error('coupé') });
    await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.code === 'reseau' && e.message === 'Connexion impossible, réessaie.');
  });
  test('codes qui demandent de relire les listes', () => {
    assert.ok(CODES_A_RECHARGER.has('chantier_termine'));
    assert.ok(CODES_A_RECHARGER.has('agence_inactive'));
    assert.ok(!CODES_A_RECHARGER.has('reseau'));
  });
});

describe('adresses des webhooks : réglées et en https, sinon rien ne part', () => {
  test('webhook non réglé : message qui dit où le régler, aucun ticket demandé, aucun envoi', async () => {
    const { appels, tickets, a } = monter({ repondre: () => ok, lireConnexion: () => ({ webhooks: { actions: '' } }) });
    await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.code === 'config' && /Connexion à la base/.test(e.message));
    assert.equal(appels.length + tickets.length, 0);
  });
  test('webhook non sécurisé (http, autre protocole, illisible) : refusé, le ticket ne part jamais', async () => {
    for (const mauvaise of ['http://n8n-essai.invalid/a', 'ftp://n8n-essai.invalid/a', 'n8n-essai.invalid/a', 'javascript:alert(1)']) {
      const { appels, tickets, a } = monter({ repondre: () => ok, lireConnexion: () => ({ webhooks: { actions: mauvaise } }) });
      await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.code === 'config', mauvaise);
      assert.equal(appels.length + tickets.length, 0, mauvaise);
    }
  });
  test('connexion non réglée : l’erreur de lireConnexion remonte', async () => {
    const { a } = monter({ repondre: () => ok, lireConnexion: () => { throw new Error('Connexion à la base non réglée'); } });
    await assert.rejects(a.appelerActionMetier('x', {}), /non réglée/);
  });
  test('usage inconnu refusé', async () => {
    const { a } = monter({ repondre: () => ok });
    await assert.rejects(a.appelerWebhook('kpi', {}), (e) => e.code === 'usage');
  });
  test('MODE_EMULATEURS : aucun appel réseau réel sans faux réseau explicite', async () => {
    const a = creerActions({ lireConnexion: connexion, demanderTicket: async () => 't', modeEmulateurs: true });
    await assert.rejects(a.appelerActionMetier('x', {}), (e) => e.code === 'mode_test');
  });
});

describe('envoi d’un fichier (FormData) : multipart, sans Content-Type posé à la main', () => {
  test('le corps FormData part tel quel, sans Content-Type, avec le ticket en Bearer ; un ticket neuf par appel', async () => {
    const { appels, tickets, a } = monter({ repondre: () => ok });
    const corps = new FormData();
    corps.append('fichier', new Blob(['%PDF-1.7 essai %%EOF'], { type: 'application/pdf' }), 'facture.pdf');
    await a.ajouterFacture(corps);
    await a.ajouterFacture(corps);
    assert.deepEqual(tickets, ['ajoutFacture', 'ajoutFacture']);
    assert.equal(appels[0].init.body, corps);
    assert.equal(Object.keys(appels[0].init.headers).some((k) => k.toLowerCase() === 'content-type'), false);
    assert.deepEqual(appels.map((c) => c.init.headers.Authorization), ['Bearer ticket-1', 'Bearer ticket-2']);
    assert.equal(appels[0].init.method, 'POST');
    assert.equal(appels[0].init.redirect, 'error');
  });
  test('un corps JSON ordinaire garde son Content-Type et part en texte', async () => {
    const { appels, a } = monter({ repondre: () => ok });
    await a.ajouterFacture({ x: 1 });
    assert.equal(appels[0].init.headers['Content-Type'], 'application/json');
    assert.equal(appels[0].init.body, JSON.stringify({ x: 1 }));
  });
  test('401 sur un envoi de fichier : un seul nouvel essai avec un ticket neuf, le même corps', async () => {
    const { appels, tickets, a } = monter({ repondre: (n) => (n === 1 ? { status: 401, corps: {} } : ok) });
    const corps = new FormData();
    corps.append('fichier', new Blob(['x']), 'f.pdf');
    await a.ajouterFacture(corps);
    assert.equal(tickets.length, 2);
    assert.equal(appels[1].init.body, corps);
    assert.equal(Object.keys(appels[1].init.headers).some((k) => k.toLowerCase() === 'content-type'), false);
  });
});

// ─── PR A6 (28/11/2026) : archiver et désarchiver par la PORTE derrière une base Cloud SQL ; par le webhook chez Jérôme (Supabase) ───
describe('A6 archiver et désarchiver : la porte (Cloud SQL) ou le webhook (Supabase)', () => {
  const PORTE = ['https', '://base-essai.invalid'].join('');
  const SUPA = ['https', '://xxxx.supabase.co'].join('');
  const cx = (adresseBase) => () => ({ adresseBase, clePublique: 'cle', espace: 'essai', webhooks: { actions: H('a'), validation: H('v'), suggestions: H('s'), ajoutFacture: H('f') } });
  /** Le vrai client (js/os/supabase.js) devant une fausse porte, et les actions branchées comme dans acces-base.js. */
  function monterPorte({ adresseBase = PORTE, repondre }) {
    const appels = [];
    const tickets = [];
    const fetchImpl = async (url, init) => {
      appels.push({ url, init });
      const r = await repondre(url, init);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.corps };
    };
    const lireConnexion = cx(adresseBase);
    const client = creerClient({ lireConnexion, obtenirBadge: async () => ({ jeton: 'badge-essai', claims: { role: 'authenticated', espace_base: 'essai' } }), fetchImpl });
    const a = creerActions({ lireConnexion, demanderTicket: async (u) => { tickets.push(u); return 'ticket-essai'; }, action: (nom, corps) => client.action(nom, corps), fetchImpl });
    return { a, appels, tickets };
  }

  test('A6-5 base Cloud SQL : archiver et désarchiver (et « Annuler ») partent vers /action/<nom> de la porte, avec le badge, sans ticket ni webhook, corps { facture_id } seulement', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('archiver', { facture_id: 'f1' });
    await a.appelerActionMetier('desarchiver', { facture_id: 'f1' });
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/archiver_facture`, `${PORTE}/action/desarchiver_facture`]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [{ facture_id: 'f1' }, { facture_id: 'f1' }]);
    assert.ok(appels.every((c) => c.init.method === 'POST' && c.init.headers.Authorization === 'Bearer badge-essai' && c.init.redirect === 'error'));
    assert.deepEqual(tickets, [], 'aucun ticket');
    // PR A1 : relier un chantier passe lui aussi par la porte (avant : webhook « actions » avec un ticket).
    await a.appelerActionMetier('relier_chantier', { facture_id: 'f1', chantier_id: 'c1' });
    assert.equal(appels.at(-1).url, `${PORTE}/action/relier_chantier`);
    assert.deepEqual(tickets, []);
    assert.deepEqual(Object.keys(ACTIONS_PAR_LA_PORTE), ['archiver', 'desarchiver', 'confirmer_iban', 'revoquer_iban', 'iban_faux', // + les gestes IBAN (PR A15-2, voir I16)
      'modifier_fournisseur', 'modifier_article_fournisseur', 'modifier_agence', 'ajouter_agence', 'creer_article_reference', 'renommer_reference', // + PR A18 (voir V5) ; 062 : nom court
      'rouvrir', 'relier_chantier', 'creer_agence', 'creer_chantier', 'modifier_chantier', // + PR A1 (voir A1-11)
      'valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement',
      'changer_chantier', // + A32
      'defaire_groupe', // + PR A43 b (voir A43b-3)
      'saisir_iban', 'creer_fournisseur', 'chercher_entreprise', // + A48 et A49 (voir A49-1)
      'annuler_refus_suggestion', // + A57
      'marquer_test_facture', 'demarquer_test_facture', // + A64 (voir A64-9)
      'marquer_sans_equivalent', // + A75
      'oublier_refus_suggestion', // + 040 (voir R12)
      'decider_hausse', // + 043 (voir H-A1)
      'regler_periode_achats', // + 044 (plan C8-2, voir C8-12)
      'regler_lecture_factures_moteur', // 058 : le réglage de la lecture des factures
      'noter_resultat_decision', // + 048 (voir NG-A1)
      'contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne', // + 051 (voir S9)
      'mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision', // + 052 + 053 (voir AN-A1)
      'corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables', // + M16 (074, 075) : corriger à la main ce qui a été lu
      'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur', // + 078 (N1)
      'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes', // + 079 (N2)
    ]); // + 052 + 053 (voir AN-A1)
  });

  test('A32-2 changer de chantier : /action/changer_chantier derrière une base Cloud SQL (même corps, aucun ticket) ; base Supabase : refusé sans rien envoyer', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('changer_chantier', { facture_id: 'f1', ancien_chantier_id: 'c1', chantier_id: 'c2' });
    assert.equal(appels.at(-1).url, `${PORTE}/action/changer_chantier`);
    assert.deepEqual(JSON.parse(appels.at(-1).init.body), { facture_id: 'f1', ancien_chantier_id: 'c1', chantier_id: 'c2' });
    assert.deepEqual(tickets, []);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(s.a.appelerActionMetier('changer_chantier', { facture_id: 'f1', chantier_id: 'c2' }),
      (e) => e instanceof ErreurAction && e.message === MESSAGE_PAS_CETTE_BASE && e.code === 'non_disponible');
    assert.deepEqual([s.appels.length, s.tickets.length], [0, 0], 'A32 : le comportement de n8n ne change pas (rien ne lui est envoyé)');
  });

  test('H-A1 décider d’une hausse (043) : /action/decider_hausse derrière une base Cloud SQL (corps inchangé, aucun ticket, decision_id rendu) ; refus prix_change avec sa phrase ; base Supabase : refusé sans rien envoyer', async () => {
    const corps = { article_fournisseur_id: 'a1', decision: 'a_negocier', date_prix_dernier: '2026-11-20', prix_dernier: 26.5 };
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true, decision_id: 'd1' } }) });
    assert.deepEqual(await a.appelerActionMetier('decider_hausse', corps), { ok: true, decision_id: 'd1' });
    assert.equal(appels.at(-1).url, `${PORTE}/action/decider_hausse`);
    assert.deepEqual(JSON.parse(appels.at(-1).init.body), corps);
    assert.deepEqual(tickets, []);
    const message = 'Le prix a changé depuis l’affichage : relis-le.';
    const r = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'prix_change', message } }) });
    await assert.rejects(r.a.appelerActionMetier('decider_hausse', corps), (e) => e instanceof ErreurAction && e.code === 'prix_change' && e.message === message);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(s.a.appelerActionMetier('decider_hausse', corps), (e) => e instanceof ErreurAction && e.code === 'non_disponible');
    assert.deepEqual([s.appels.length, s.tickets.length], [0, 0]);
  });

  test('S9 les trois actions de 051 (contester, noter le résultat, accepter le nouveau prix) : /action/<nom> derrière une base Cloud SQL (corps inchangé, aucun ticket, identifiant rendu) ; refus de la porte avec sa phrase ; base Supabase : refusé sans rien envoyer', async () => {
    const cas = [
      ['contester_prix_ligne', { ligne_id: 'l1', prix_facture: 100 }, { ok: true, contestation_id: 'c1' }],
      ['noter_resultat_contestation', { contestation_id: 'c1', resultat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis' }, { ok: true, resultat_id: 'r1' }],
      ['accepter_prix_ligne', { ligne_id: 'l1', prix_facture: 100 }, { ok: true, decision_id: 'd1' }],
    ];
    for (const [action, corps, rendu] of cas) {
      const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: rendu }) });
      assert.deepEqual(await a.appelerActionMetier(action, corps), rendu, action);
      assert.equal(appels.at(-1).url, `${PORTE}/action/${action}`);
      assert.deepEqual(JSON.parse(appels.at(-1).init.body), corps, action);
      assert.deepEqual(tickets, [], action);
      const message = 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.';
      const r = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'pas_de_depassement', message } }) });
      await assert.rejects(r.a.appelerActionMetier(action, corps), (e) => e instanceof ErreurAction && e.code === 'pas_de_depassement' && e.message === message, action);
      const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
      await assert.rejects(s.a.appelerActionMetier(action, corps), (e) => e instanceof ErreurAction && e.code === 'non_disponible', action);
      assert.deepEqual([s.appels.length, s.tickets.length], [0, 0], action);
    }
  });

  test('AN-A1 les gestes de 052 et 053 (mettre à négocier, noter le contact, noter le suivi) : /action/<nom> derrière une base Cloud SQL (corps inchangé, aucun ticket, decision_id rendu) ; refus de la porte avec sa phrase ; base Supabase : refusé sans rien envoyer', async () => {
    const cas = [
      ['mettre_a_negocier_ligne', { ligne_id: 'l1', prix_facture: 100 }, { ok: true, decision_id: 'd1' }],
      ['noter_contact_decision', { decision_id: 'd1' }, { ok: true, decision_id: 'd1' }],
      ['noter_suivi_decision', { decision_id: 'd1', note: '3 déc. e-mail envoyé' }, { ok: true, decision_id: 'd1' }], // 053 : la note de suivi seule
    ];
    for (const [action, corps, rendu] of cas) {
      const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: rendu }) });
      assert.deepEqual(await a.appelerActionMetier(action, corps), rendu, action);
      assert.equal(appels.at(-1).url, `${PORTE}/action/${action}`);
      assert.deepEqual(JSON.parse(appels.at(-1).init.body), corps, action);
      assert.deepEqual(tickets, [], action);
      const message = 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.';
      const r = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'pas_de_depassement', message } }) });
      await assert.rejects(r.a.appelerActionMetier(action, corps), (e) => e instanceof ErreurAction && e.code === 'pas_de_depassement' && e.message === message, action);
      const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
      await assert.rejects(s.a.appelerActionMetier(action, corps), (e) => e instanceof ErreurAction && e.code === 'non_disponible', action);
      assert.deepEqual([s.appels.length, s.tickets.length], [0, 0], action);
    }
  });

  test('NG-A1 noter le résultat d’une négociation (048) : /action/noter_resultat_decision derrière une base Cloud SQL (corps inchangé, aucun ticket, resultat_id rendu) ; refus decision_changee avec sa phrase ; base Supabase : refusé sans rien envoyer', async () => {
    const corps = { decision_id: 'd1', resultat: 'obtenu', prix_obtenu: 95, date_fin: '2027-03-31', note: 'Valable 3 mois' };
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true, resultat_id: 'r1' } }) });
    assert.deepEqual(await a.appelerActionMetier('noter_resultat_decision', corps), { ok: true, resultat_id: 'r1' });
    assert.equal(appels.at(-1).url, `${PORTE}/action/noter_resultat_decision`);
    assert.deepEqual(JSON.parse(appels.at(-1).init.body), corps);
    assert.deepEqual(tickets, []);
    const message = 'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.';
    const r = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'decision_changee', message } }) });
    await assert.rejects(r.a.appelerActionMetier('noter_resultat_decision', corps), (e) => e instanceof ErreurAction && e.code === 'decision_changee' && e.message === message);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(s.a.appelerActionMetier('noter_resultat_decision', corps), (e) => e instanceof ErreurAction && e.code === 'non_disponible');
    assert.deepEqual([s.appels.length, s.tickets.length], [0, 0]);
  });

  test('lecture des factures : /action/regler_lecture_factures_moteur derrière une base Cloud SQL (corps { moteur }) ; base Supabase : refusé sans rien envoyer', async () => {
    const appels = [];
    const mk = (adresseBase) => creerActions({ lireConnexion: () => ({ adresseBase }), demanderTicket: async () => 't', action: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } });
    await mk(['https:', '', 'base.exemple.test'].join('/')).appelerActionMetier('regler_lecture_factures_moteur', { moteur: 'notre_code' });
    assert.deepEqual(appels, [['regler_lecture_factures_moteur', { moteur: 'notre_code' }]]);
    await assert.rejects(mk(['https:', '', 'x.supabase.co'].join('/')).appelerActionMetier('regler_lecture_factures_moteur', { moteur: 'n8n' }), (e) => e.code === 'non_disponible');
    assert.equal(appels.length, 1);
  });

  test('C8-12 régler la période des Achats (044) : /action/regler_periode_achats derrière une base Cloud SQL (corps { periode_mois }, aucun ticket) ; base Supabase : refusé sans rien envoyer', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    assert.deepEqual(await a.appelerActionMetier('regler_periode_achats', { periode_mois: 24 }), { ok: true });
    assert.equal(appels.at(-1).url, `${PORTE}/action/regler_periode_achats`);
    assert.deepEqual(JSON.parse(appels.at(-1).init.body), { periode_mois: 24 });
    assert.deepEqual(tickets, []);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(s.a.appelerActionMetier('regler_periode_achats', { periode_mois: 12 }), (e) => e instanceof ErreurAction && e.code === 'non_disponible');
    assert.deepEqual([s.appels.length, s.tickets.length], [0, 0]);
  });

  test('A66-3 changer de chantier : le refus chantier_a_change de la porte arrive à l’écran avec son code et sa phrase', async () => {
    const message = 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.';
    const { a } = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'chantier_a_change', message } }) });
    await assert.rejects(a.appelerActionMetier('changer_chantier', { facture_id: 'f1', ancien_chantier_id: 'c1', chantier_id: 'c2' }),
      (e) => e instanceof ErreurAction && e.code === 'chantier_a_change' && e.message === message);
  });

  test('A43b-3 « défaire le groupe » : par la porte (base Cloud SQL), un seul appel /action/defaire_groupe ; base Supabase : refusé AVANT tout envoi (non_disponible), aucun ticket', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('defaire_groupe', { article_reference_id: 'r1', article_fournisseur_ids: ['a1', 'a2'] });
    assert.deepEqual(appels.map((c) => [c.url, JSON.parse(c.init.body)]), [[`${PORTE}/action/defaire_groupe`, { article_reference_id: 'r1', article_fournisseur_ids: ['a1', 'a2'] }]]);
    assert.deepEqual(tickets, []);
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('defaire_groupe'));
    const { a: supa, appels: rien, tickets: aucun } = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    await assert.rejects(supa.appelerActionMetier('defaire_groupe', { article_reference_id: 'r1', article_fournisseur_ids: ['a1', 'a2'] }), (e) => e instanceof ErreurAction && e.code === 'non_disponible');
    assert.deepEqual([rien.length, aucun.length], [0, 0]);
    // Le refus d'une dissociation qui laisserait 1 article : la phrase de la porte, telle quelle, avec son code.
    const message = 'Un groupe garde toujours au moins deux articles : celui-ci ne peut pas en sortir seul. Pour le sortir, défais tout le groupe d’abord (décoche tous ses articles, puis « Oui, défaire le groupe »), puis rapproche ses articles comme tu veux.';
    const { a: refus } = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'groupe_un_seul_article', message } }) });
    await assert.rejects(refus.appelerActionMetier('dissocier_rapprochement', { article_fournisseur_id: 'a1' }), (e) => e instanceof ErreurAction && e.code === 'groupe_un_seul_article' && e.message === message);
  });

  test('A49-1 saisir un IBAN, créer un fournisseur, chercher dans l’annuaire : par la porte (Cloud SQL) ; refusés sans rien envoyer chez Jérôme (Supabase) ; le SIREN en double garde l’identifiant de la fiche', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true, fournisseur_id: 'fo1', etat_iban: 'verifie' } }) });
    await a.appelerActionMetier('saisir_iban', { fournisseur_id: 'fo1', iban: 'FR7619901000010000000000113' });
    const r = await a.appelerActionMetier('creer_fournisseur', { siren: '123456782', nom: 'Matériaux Essai', verifie_au_telephone: true });
    await a.appelerActionMetier('chercher_entreprise', { numero: '123456782' });
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/saisir_iban`, `${PORTE}/action/creer_fournisseur`, `${PORTE}/action/chercher_entreprise`]);
    assert.equal(r.etat_iban, 'verifie');
    assert.deepEqual(tickets, []);
    const { a: supa, appels: rien } = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    for (const nom of ['saisir_iban', 'creer_fournisseur', 'chercher_entreprise']) {
      await assert.rejects(supa.appelerActionMetier(nom, {}), (e) => e instanceof ErreurAction && e.code === 'non_disponible' && e.message === MESSAGE_PAS_CETTE_BASE, nom);
    }
    assert.equal(rien.length, 0);
    const { a: double } = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'fournisseur_existe', message: 'Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.', details: 'fo-existant', hint: null } }) });
    await assert.rejects(double.appelerActionMetier('creer_fournisseur', { siren: '123456782', nom: 'X' }), (e) => e instanceof ErreurAction && e.code === 'fournisseur_existe' && e.detail === 'fo-existant');
  });

  test('A6-6 base Supabase (maison de Jérôme) : archiver et désarchiver partent vers le webhook « actions » avec un ticket, exactement comme avant ; la porte n’est jamais appelée', async () => {
    const { a, appels, tickets } = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('archiver', { facture_id: 'f1' });
    await a.appelerActionMetier('desarchiver', { facture_id: 'f1' });
    assert.deepEqual(appels.map((c) => c.url), [H('a'), H('a')]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [{ facture_id: 'f1', action: 'archiver' }, { facture_id: 'f1', action: 'desarchiver' }]);
    assert.deepEqual(appels.map((c) => c.init.headers.Authorization), ['Bearer ticket-essai', 'Bearer ticket-essai']);
    assert.deepEqual(tickets, ['actions', 'actions']);
    assert.ok(estConnexionSupabase({ adresseBase: SUPA }));
    assert.ok(!estConnexionSupabase({ adresseBase: PORTE }));
    assert.ok(!estConnexionSupabase({ adresseBase: ['https', '://supabase.co.pirate.invalid'].join('') }));
    assert.ok(!estConnexionSupabase({ adresseBase: 'pas une adresse' }));
    assert.ok(!estConnexionSupabase(null));
    // Le client lui-même refuse /action vers une base Supabase.
    const client = creerClient({ lireConnexion: cx(SUPA), obtenirBadge: async () => ({ jeton: 'j', claims: { role: 'authenticated', espace_base: 'essai' } }), fetchImpl: async () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(client.action('archiver_facture', { facture_id: 'f1' }), (e) => e instanceof ErreurBase && e.code === 'refus');
  });

  // PR A1 (29/11/2026) : les derniers gestes des Achats quittent n8n. Mêmes corps qu'avant ; seuls les noms changent à la porte (rouvrir → rouvrir_facture,
  // validerFacture → accepter_facture / refuser_facture, sans `decision`).
  const GESTES_A1 = [
    ['rouvrir', { facture_id: 'f1', motif: 'Erreur de chantier' }, 'rouvrir_facture'],
    ['relier_chantier', { facture_id: 'f1', chantier_id: 'c1' }, 'relier_chantier'],
    ['creer_agence', { nom_fournisseur: 'Matériaux Essai', siret: '12345678900011' }, 'creer_agence'],
    ['creer_chantier', { nom: 'Maison Essai', statut: 'en_cours' }, 'creer_chantier'],
    ['modifier_chantier', { id: 'c1', champs: { nom: 'Maison Essai 2' } }, 'modifier_chantier'],
    ['valider_rapprochement', { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 1 }, 'valider_rapprochement'],
    ['refuser_suggestion', { article_fournisseur_id: 'a1' }, 'refuser_suggestion'],
    ['reprendre_suggestion', { article_fournisseur_id: 'a1' }, 'reprendre_suggestion'],
    ['dissocier_rapprochement', { article_fournisseur_id: 'a1' }, 'dissocier_rapprochement'],
  ];
  test('A1-11 base Cloud SQL : accepter, refuser, rouvrir, relier, agence, chantier et les 4 gestes d’articles partent vers /action/<nom>, zéro appel aux webhooks validation et actions, aucun ticket', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: (url) => ({ status: 200, corps: url.endsWith('/creer_agence') ? { ok: true, agence_id: 'ag1', fournisseur_id: 'fo1', existait: false } : { ok: true } }) });
    for (const [nom, champs] of GESTES_A1) await a.appelerActionMetier(nom, champs);
    await a.validerFacture({ facture_id: 'f1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1', alertes: [{ code: 'x', niveau: 'orange', message: 'm' }], motif: 'Appel fait' });
    await a.validerFacture({ facture_id: 'f1', decision: 'refuser', motif: 'Doublon' });
    assert.deepEqual(appels.map((c) => c.url), [...GESTES_A1.map(([, , porte]) => `${PORTE}/action/${porte}`), `${PORTE}/action/accepter_facture`, `${PORTE}/action/refuser_facture`]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [...GESTES_A1.map(([, champs]) => champs),
      { facture_id: 'f1', chantier_id: null, etablissement_id: 'ag1', alertes: [{ code: 'x', niveau: 'orange', message: 'm' }], motif: 'Appel fait' },
      { facture_id: 'f1', motif: 'Doublon' }]);
    assert.ok(appels.every((c) => c.init.headers.Authorization === 'Bearer badge-essai'));
    assert.deepEqual(tickets, [], 'aucun ticket');
    assert.ok(!appels.some((c) => [H('v'), H('a')].includes(c.url)), 'aucun webhook validation ni actions');
    // La réponse de la porte arrive telle quelle (l'écran lit agence_id, chantier_id).
    assert.equal((await a.appelerActionMetier('creer_agence', { nom_fournisseur: 'X' })).agence_id, 'ag1');
    // Un refus de la porte : sa phrase et son code (deja_traitee relit la page ; CODES_A_RECHARGER inchangés).
    const { a: refus } = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'deja_traitee', message: 'Cette facture a déjà été traitée.' } }) });
    await assert.rejects(refus.validerFacture({ facture_id: 'f1', decision: 'refuser', motif: 'Doublon' }), (e) => e instanceof ErreurAction && e.code === 'deja_traitee' && e.message === 'Cette facture a déjà été traitée.');
    const { a: ferme } = monterPorte({ repondre: () => ({ status: 409, corps: { code: 'chantier_termine', message: 'Ce chantier est terminé : choisis un autre chantier.' } }) });
    await assert.rejects(ferme.validerFacture({ facture_id: 'f1', decision: 'accepter', etablissement_id: 'ag1', chantier_id: 'c1' }), (e) => CODES_A_RECHARGER.has(e.code));
    // Une décision inconnue ne part jamais.
    const { a: rien, appels: aucun } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await assert.rejects(rien.validerFacture({ facture_id: 'f1', decision: 'peut-etre' }), (e) => e instanceof ErreurAction && e.code === 'decision_inconnue');
    assert.equal(aucun.length, 0);
  });

  test('A1-12 base Supabase (maison de Jérôme) : les mêmes gestes partent vers les webhooks validation et actions avec un ticket, corps INCHANGÉS ; la porte n’est jamais appelée', async () => {
    const { a, appels, tickets } = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    for (const [nom, champs] of GESTES_A1) await a.appelerActionMetier(nom, champs);
    const corps = { facture_id: 'f1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1' };
    await a.validerFacture(corps);
    assert.deepEqual(appels.map((c) => c.url), [...GESTES_A1.map(() => H('a')), H('v')]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [...GESTES_A1.map(([nom, champs]) => ({ ...champs, action: nom })), corps]);
    assert.deepEqual(tickets, [...GESTES_A1.map(() => 'actions'), 'validation']);
    assert.ok(!appels.some((c) => c.url.startsWith(SUPA)), 'la porte n’est jamais appelée');
  });

  test('A57-5 retour en arrière après un refus : /action/annuler_refus_suggestion (Cloud SQL, corps tel quel) ; base Supabase : ancien geste reprendre_suggestion par le webhook, article seul', async () => {
    const corps = { article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: 0.5 };
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('annuler_refus_suggestion', corps);
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/annuler_refus_suggestion`]);
    assert.deepEqual(JSON.parse(appels[0].init.body), corps);
    assert.deepEqual(tickets, []);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    await s.a.appelerActionMetier('annuler_refus_suggestion', corps);
    assert.deepEqual(s.appels.map((c) => c.url), [H('a')]);
    assert.deepEqual(JSON.parse(s.appels[0].init.body), { article_fournisseur_id: 'a1', action: 'reprendre_suggestion' });
    assert.deepEqual(s.tickets, ['actions']);
  });

  test('A64-9 facture de test : /action/marquer_test_facture et /action/demarquer_test_facture (Cloud SQL, corps { facture_id }) ; base Supabase : refusé sans rien envoyer', async () => {
    for (const action of ['marquer_test_facture', 'demarquer_test_facture']) {
      const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
      await a.appelerActionMetier(action, { facture_id: 'f1' });
      assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/${action}`]);
      assert.deepEqual(JSON.parse(appels[0].init.body), { facture_id: 'f1' });
      assert.deepEqual(tickets, []);
      assert.ok(ACTIONS_PORTE_SEULEMENT.includes(action), action);
      const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
      await assert.rejects(s.a.appelerActionMetier(action, { facture_id: 'f1' }),
        (e) => e instanceof ErreurAction && e.message === MESSAGE_PAS_CETTE_BASE && e.code === 'non_disponible');
      assert.deepEqual([s.appels.length, s.tickets.length], [0, 0], 'A64 : le n8n d’une base Supabase ne reçoit rien');
    }
  });

  test('R12 « Autoriser l’IA à le reproposer » : /action/oublier_refus_suggestion (Cloud SQL, corps tel quel) ; base Supabase : non_disponible, aucun appel', async () => {
    const corps = { article_fournisseur_id: 'a1', article_reference_id: 'r1' };
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    await a.appelerActionMetier('oublier_refus_suggestion', corps);
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/oublier_refus_suggestion`]);
    assert.deepEqual(JSON.parse(appels[0].init.body), corps);
    assert.deepEqual(tickets, []);
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('oublier_refus_suggestion'));
    const s = monterPorte({ adresseBase: SUPA, repondre: () => { throw new Error('ne doit pas partir'); } });
    await assert.rejects(s.a.appelerActionMetier('oublier_refus_suggestion', corps),
      (e) => e instanceof ErreurAction && e.message === MESSAGE_PAS_CETTE_BASE && e.code === 'non_disponible');
    assert.deepEqual([s.appels.length, s.tickets.length], [0, 0]);
  });

  test('A75-4.2 « Sans équivalent » : /action/marquer_sans_equivalent (Cloud SQL, corps tel quel, réponse rendue) ; base Supabase : non_disponible, aucun appel', async () => {
    const REF = '00000000-0000-4000-8000-0000000000a7';
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true, article_reference_id: REF } }) });
    const r = await a.appelerActionMetier('marquer_sans_equivalent', { article_fournisseur_id: 'a1' });
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/marquer_sans_equivalent`]);
    assert.deepEqual(JSON.parse(appels[0].init.body), { article_fournisseur_id: 'a1' });
    assert.equal(r.article_reference_id, REF);
    assert.deepEqual(tickets, []);
    const s = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    await assert.rejects(s.a.appelerActionMetier('marquer_sans_equivalent', { article_fournisseur_id: 'a1' }),
      (e) => e instanceof ErreurAction && e.code === 'non_disponible' && e.message === 'Pas encore possible avec cette base.');
    assert.equal(s.appels.length, 0);
    assert.deepEqual(s.tickets, []);
  });

  test('A6-4 écran : le message traduit de la porte arrive TEL QUEL (avec son code) ; un 5xx garde le message général ; { ok: true } exigé pour un succès', async () => {
    const cas = [
      [409, 'archivage_deja_fait', 'Cette facture est déjà archivée.'],
      [409, 'archivage_facture_non_decidee', 'Une facture « à valider » ne s\'archive pas : accepte-la ou refuse-la d\'abord.'],
      [409, 'facture_non_archivee', 'Cette facture n\'est pas archivée.'],
      [404, 'facture_introuvable', 'Facture introuvable.'],
    ];
    for (const [status, code, message] of cas) {
      const { a } = monterPorte({ repondre: () => ({ status, corps: { code, message, details: null, hint: null } }) });
      await assert.rejects(a.appelerActionMetier('archiver', { facture_id: 'f1' }), (e) => e instanceof ErreurAction && e.message === message && e.code === code, code);
    }
    const { a: panne } = monterPorte({ repondre: () => ({ status: 500, corps: { code: 'erreur_base', message: 'texte qui ne doit pas sortir' } }) });
    await assert.rejects(panne.appelerActionMetier('archiver', { facture_id: 'f1' }), (e) => e instanceof ErreurAction && e.message === 'La base a un souci, réessaie dans un instant.');
    for (const corps of [{}, { ok: false }, { ok: 'true' }, null, []]) {
      const { a } = monterPorte({ repondre: () => ({ status: 200, corps }) });
      await assert.rejects(a.appelerActionMetier('desarchiver', { facture_id: 'f1' }), (e) => e instanceof ErreurAction && e.code === 'reponse_inattendue', JSON.stringify(corps));
    }
    // Badge refusé par la porte (401/403) : « Reconnecte-toi ».
    const { a: refuse } = monterPorte({ repondre: () => ({ status: 403, corps: { code: 'acces_refuse', message: 'Accès à la base refusé.' } }) });
    await assert.rejects(refuse.appelerActionMetier('archiver', { facture_id: 'f1' }), (e) => e instanceof ErreurAction && e.code === 'reconnexion');
  });

  // I16 (PR A15-2) : les gestes IBAN. Cloud SQL : la porte (iban_exact, iban_faux, iban_change), avec le badge, sans ticket ni webhook ni e-mail.
  // Supabase (maison de Jérôme) : les webhooks confirmer_iban / revoquer_iban, corps INCHANGÉS ; « L'IBAN est faux » d'un IBAN jamais vérifié : grisé, rien ne part.
  const CIBLE = { fournisseurId: 'fo1', nom: 'Fournisseur Exemple', siren: '500000005', iban: 'FR7630006000011234567890189', etat: { etat: 'a_verifier', code: 'nouveau', raison: null }, factureId: 'f1', verificationId: null };
  test('I16 Cloud SQL : « L’IBAN est exact » part vers /action/iban_exact (champ `reponse`), « L’IBAN est faux » vers /action/iban_faux, « Le fournisseur a changé d’IBAN » vers /action/iban_change', async () => {
    const { a, appels, tickets } = monterPorte({ repondre: () => ({ status: 200, corps: { ok: true } }) });
    const g = creerGestesIban({ actions: a, supabase: false });
    await g.exact(CIBLE, ' Standard du fournisseur, numéro connu ');
    await g.faux(CIBLE, 'Le fournisseur dit que ce compte n’est pas le sien');
    await g.change('v1', 'nouvelle banque annoncée');
    assert.deepEqual(appels.map((c) => c.url), [`${PORTE}/action/iban_exact`, `${PORTE}/action/iban_faux`, `${PORTE}/action/iban_change`]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [
      { fournisseur_id: 'fo1', iban: CIBLE.iban, facture_id: 'f1', reponse: 'Standard du fournisseur, numéro connu' },
      { fournisseur_id: 'fo1', iban: CIBLE.iban, reponse: 'Le fournisseur dit que ce compte n’est pas le sien', facture_id: 'f1' },
      { id: 'v1', motif: 'Le fournisseur a changé d’IBAN : nouvelle banque annoncée' },
    ]);
    assert.ok(appels.every((c) => c.init.headers.Authorization === 'Bearer badge-essai'));
    assert.deepEqual(tickets, [], 'aucun ticket, aucun webhook');
    assert.doesNotMatch(JSON.stringify(appels.map((c) => c.init.body)), /moyen_verification|courriel|email/);
  });
  test('I16 Supabase : webhooks `confirmer_iban` et `revoquer_iban`, corps inchangés ; `iban_faux` jamais envoyé ; « L’IBAN est faux » grisé pour un IBAN jamais vérifié', async () => {
    const { a, appels, tickets } = monterPorte({ adresseBase: SUPA, repondre: () => ({ status: 200, corps: { ok: true } }) });
    const g = creerGestesIban({ actions: a, supabase: true });
    await g.exact(CIBLE, 'Standard du fournisseur, numéro connu');
    await g.change('v1', 'nouvelle banque annoncée');
    await g.faux({ ...CIBLE, etat: { etat: 'verifie', code: 'ok', raison: null }, verificationId: 'v2' }, 'Compte fermé selon le fournisseur');
    assert.deepEqual(appels.map((c) => c.url), [H('a'), H('a'), H('a')]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [
      { fournisseur_id: 'fo1', iban: CIBLE.iban, facture_id: 'f1', moyen_verification: 'Standard du fournisseur, numéro connu', action: 'confirmer_iban' },
      { id: 'v1', motif: 'Le fournisseur a changé d’IBAN : nouvelle banque annoncée', action: 'revoquer_iban' },
      { id: 'v2', motif: 'IBAN faux : Compte fermé selon le fournisseur', action: 'revoquer_iban' },
    ]);
    assert.deepEqual(tickets, ['actions', 'actions', 'actions']);
    // IBAN jamais vérifié : rien ne part, la raison est dite.
    assert.equal(g.possibilites(CIBLE).faux.ok, false);
    assert.equal(g.possibilites(CIBLE).faux.raison, RAISON_SUPABASE);
    await assert.rejects(g.faux(CIBLE, 'Compte fermé selon le fournisseur'), (e) => e.message === RAISON_SUPABASE);
    await assert.rejects(a.appelerActionMetier('iban_faux', { fournisseur_id: 'fo1', iban: CIBLE.iban, reponse: 'abc' }), (e) => e instanceof ErreurAction && e.message === MESSAGE_PAS_CETTE_BASE);
    assert.equal(appels.length, 3, 'rien de plus n’est parti');
  });
});

// ─── PR A18 : fiches fournisseur et agence, articles de référence ───
describe('V5 A18 : les 5 actions par la porte (Cloud SQL) ; Supabase garde ses webhooks pour les articles de référence', () => {
  const PORTE = ['https', '://base-essai.invalid'].join('');
  const SUPA = ['https', '://abcdefghijklmnop.supabase.co'].join('');
  const cx = (adresseBase) => () => ({ adresseBase, clePublique: 'cle', espace: 'essai', webhooks: { actions: H('a'), validation: H('v'), suggestions: H('s'), ajoutFacture: H('f') } });
  function monter(adresseBase, repondre = () => ({ status: 200, corps: { ok: true } })) {
    const appels = [];
    const tickets = [];
    const fetchImpl = async (url, init) => {
      appels.push({ url, init });
      const r = await repondre(url, init);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.corps };
    };
    const lireConnexion = cx(adresseBase);
    const client = creerClient({ lireConnexion, obtenirBadge: async () => ({ jeton: 'badge-essai', claims: { role: 'authenticated', espace_base: 'essai' } }), fetchImpl });
    const a = creerActions({ lireConnexion, demanderTicket: async (u) => { tickets.push(u); return 'ticket-essai'; }, action: (nom, corps) => client.action(nom, corps), fetchImpl });
    return { a, appels, tickets };
  }
  const ID = '11111111-1111-4111-8111-111111111111';

  test('V5 Cloud SQL : modifier_fournisseur, modifier_agence, ajouter_agence, creer_article_reference, renommer_reference partent vers /action/<nom>, avec le badge, sans ticket', async () => {
    const { a, appels, tickets } = monter(PORTE, (url) => ({ status: 200, corps: url.endsWith('/creer_article_reference') ? { ok: true, article_reference_id: ID } : { ok: true } }));
    await a.appelerActionMetier('modifier_fournisseur', { id: ID, champs: { nom: 'Fournisseur Exemple' } });
    await a.appelerActionMetier('modifier_agence', { id: ID, champs: { ville: 'Ville Exemple' } });
    await a.appelerActionMetier('ajouter_agence', { fournisseur_id: ID, nom_agence: 'Agence Nord', ville: 'Ville Exemple' });
    const cree = await a.appelerActionMetier('creer_article_reference', { nom: 'Ciment', unite_reference: 'sac' });
    await a.appelerActionMetier('renommer_reference', { article_reference_id: ID, nom: 'Ciment gris' });
    assert.deepEqual(appels.map((c) => c.url), ['modifier_fournisseur', 'modifier_agence', 'ajouter_agence', 'creer_article_reference', 'renommer_reference'].map((n) => `${PORTE}/action/${n}`));
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [
      { id: ID, champs: { nom: 'Fournisseur Exemple' } },
      { id: ID, champs: { ville: 'Ville Exemple' } },
      { fournisseur_id: ID, nom_agence: 'Agence Nord', ville: 'Ville Exemple' },
      { nom: 'Ciment', unite_reference: 'sac' },
      { nom: 'Ciment gris', id: ID }, // `article_reference_id` devient `id` pour la porte
    ]);
    assert.equal(cree.article_reference_id, ID, 'l’identifiant créé revient à l’écran');
    assert.ok(appels.every((c) => c.init.headers.Authorization === 'Bearer badge-essai'));
    assert.deepEqual(tickets, []);
  });

  test('V5 refus de la porte : le message traduit arrive tel quel, avec son code (nom déjà pris, clé figée, e-mail invalide)', async () => {
    for (const [code, message] of [['nom_deja_pris', 'Ce nom est déjà pris par un autre article de référence.'], ['champ_non_modifiable', 'Ce champ ne change plus après sa création.'], ['email_invalide', 'Cette adresse e-mail n\'est pas valide.']]) {
      const { a } = monter(PORTE, () => ({ status: 409, corps: { code, message, details: null, hint: null } }));
      await assert.rejects(a.appelerActionMetier('renommer_reference', { article_reference_id: ID, nom: 'X' }), (e) => e instanceof ErreurAction && e.code === code && e.message === message, code);
    }
  });

  test('V10 Supabase : creer_article_reference et renommer_reference gardent le webhook « actions » et leurs corps ; les 3 fiches ne partent jamais (Pas encore possible avec cette base.)', async () => {
    const { a, appels, tickets } = monter(SUPA);
    await a.appelerActionMetier('creer_article_reference', { nom: 'Ciment', unite_reference: 'sac' });
    await a.appelerActionMetier('renommer_reference', { article_reference_id: ID, nom: 'Ciment gris' });
    assert.deepEqual(appels.map((c) => c.url), [H('a'), H('a')]);
    assert.deepEqual(appels.map((c) => JSON.parse(c.init.body)), [
      { nom: 'Ciment', unite_reference: 'sac', action: 'creer_article_reference' },
      { article_reference_id: ID, nom: 'Ciment gris', action: 'renommer_reference' },
    ]);
    assert.deepEqual(tickets, ['actions', 'actions']);
    for (const nom of ['modifier_fournisseur', 'modifier_agence', 'ajouter_agence']) {
      await assert.rejects(a.appelerActionMetier(nom, { id: ID, champs: { nom: 'x' } }), (e) => e instanceof ErreurAction && e.message === MESSAGE_PAS_CETTE_BASE && e.code === 'non_disponible', nom);
    }
    assert.equal(appels.length, 2, 'rien de plus n’est parti');
  });
});
