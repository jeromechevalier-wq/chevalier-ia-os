// Gabarit « fenêtre e-mail », PR E5 (27/12/2026) : la partie PURE de l'envoi d'une hausse depuis la fenêtre « Contacter » (sans navigateur, sans réseau) : l'objet, l'ordre des contacts
// par agence (critère 34b), l'agence commune des factures citées et le corps de « Garder » (34), les pièces proposées, et ce que le fil et l'historique disent d'un contact noté par un envoi (32, 33).
// Données inventées : adresses en « .test », montants de 100 € et plus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  USAGE_HAUSSE, TEXTES_ENVOI, MAX_ARTICLES_ENVOI, objetHausse, nomAgence, agenceCommune, ordonnerContacts, destinataireDeDepart, suggestionsAdresses, adresseConnue, corpsGarderContact, cibleEnvoi,
  piecesDesFactures, referencesDesContacts, envoisParReference, envoiDe,
} from '../js/modules/achatscommun/negociation-envoi-email.js';
import { historiqueParAppel, champsModifContact, modeleContacts } from '../js/modules/achatscommun/negociation-fournisseur-simple.js';
import { filArticle } from '../js/modules/achatscommun/negociation-fournisseur-ecran.js';
import { lireContactsFournisseur, lireEnvoisDesContacts } from '../js/modules/achatscommun/negociation-fournisseur-donnees.js';
import { lireAgencesFactures, lireAgencesFournisseur } from '../js/modules/achatscommun/negociation-fournisseur-gestes.js';
import { USAGES_COURRIEL } from '../functions/src/base/courriel-usages.js'; // d'abord le registre (comme le serveur), puis le fichier de l'usage
import { MAX_NEGOCIATIONS_COURRIEL } from '../functions/src/base/courriel-usage-hausse-fournisseur.js';

const usageHausseFournisseur = USAGES_COURRIEL.hausse_fournisseur;

const esp = (t) => String(t).replace(/[\u00a0\u202f]/g, ' ');
const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const C = (id, x = {}) => ({ id, nom: `Contact ${id}`, email: `${id}@exemple.test`, principal: false, etablissement_id: '', ...x });

test('30 (écran) l’objet : « Hausse de prix : demande d’avoir de 116,00 € HT » quand le total est connu, sinon « Hausse de prix » ; l’usage et la limite sont ceux du serveur', () => {
  assert.equal(esp(objetHausse(116)), 'Hausse de prix : demande d’avoir de 116,00 € HT');
  assert.equal(esp(objetHausse(1250.5)), 'Hausse de prix : demande d’avoir de 1 250,50 € HT');
  for (const sans of [null, undefined, 0, -12, Number.NaN, '116']) assert.equal(objetHausse(sans), 'Hausse de prix');
  assert.equal(USAGE_HAUSSE, usageHausseFournisseur.nom);
  assert.equal(MAX_ARTICLES_ENVOI, MAX_NEGOCIATIONS_COURRIEL);
  assert.equal(TEXTES_ENVOI.cocher, 'Coche au moins un article.');
  assert.equal(TEXTES_ENVOI.remettreTexte, 'L’e-mail est déjà parti, ceci ne le rattrape pas. La ligne repasse à « À contacter ».');
});

test('30 (écran) la cible : le fournisseur et les négociations cochées, triées et sans doublon ; le serveur l’accepte telle quelle', () => {
  const [a, b] = ['2b0e7a51-1c1c-4c1c-8c1c-000000000002', '2b0e7a51-1c1c-4c1c-8c1c-000000000001'];
  const four = '2b0e7a51-1c1c-4c1c-8c1c-0000000000ff';
  const cible = cibleEnvoi(four, [a, b, a]);
  assert.deepEqual(cible, { fournisseur_id: four, decision_ids: [b, a] });
  assert.deepEqual(usageHausseFournisseur.cible(cible), cible);
});

test('34b l’ordre des contacts : ceux de l’agence des factures citées, puis ceux du fournisseur sans agence, puis les autres agences ; agence inconnue : l’ordre d’avant', () => {
  const liste = [C('siege', { principal: true }), C('port', { etablissement_id: 'ag-2' }), C('centre', { etablissement_id: 'ag-1' }), C('centre2', { etablissement_id: 'ag-1', email: '' }), C('depot')];
  assert.deepEqual(ordonnerContacts(liste, 'ag-1').map((c) => c.id), ['centre', 'centre2', 'siege', 'depot', 'port']);
  assert.deepEqual(ordonnerContacts(liste, 'ag-2').map((c) => c.id), ['port', 'siege', 'depot', 'centre', 'centre2']);
  for (const inconnue of [null, undefined, '']) assert.deepEqual(ordonnerContacts(liste, inconnue).map((c) => c.id), liste.map((c) => c.id));
  assert.notEqual(ordonnerContacts(liste, null), liste, 'une nouvelle liste');
  assert.deepEqual(ordonnerContacts(null, 'ag-1'), []);
  // « À » : le premier qui a une adresse, dans cet ordre ; personne : vide.
  assert.deepEqual(destinataireDeDepart(ordonnerContacts([C('centre2', { etablissement_id: 'ag-1', email: '' }), C('siege')], 'ag-1')), ['siege@exemple.test']);
  assert.deepEqual(destinataireDeDepart(ordonnerContacts(liste, 'ag-1')), ['centre@exemple.test']);
  assert.deepEqual(destinataireDeDepart([C('x', { email: null })]), []);
  // Les suggestions de « À » : les adresses, sans doublon, dans le même ordre.
  assert.deepEqual(suggestionsAdresses(ordonnerContacts([...liste, C('double', { email: 'SIEGE@exemple.test' })], 'ag-1')), ['centre@exemple.test', 'siege@exemple.test', 'depot@exemple.test', 'port@exemple.test']);
});

test('34b le nom d’une agence, et le modèle des contacts garde l’agence quand la lecture la donne', () => {
  assert.equal(nomAgence({ nom: 'Agence du Centre', ville: 'Villeneuve' }), 'Agence du Centre (Villeneuve)');
  assert.equal(nomAgence({ nom: 'Villeneuve', ville: 'villeneuve' }), 'Villeneuve');
  assert.equal(nomAgence({ nom: null, ville: 'Villeneuve' }), 'Villeneuve');
  assert.equal(nomAgence({}), '');
  const avec = modeleContacts({ lecture: 'ok', lignes: [{ id: 'c1', fournisseur_id: 'f', nom: 'Contact', email: 'a@exemple.test', principal: true, etablissement_id: 'ag-1', agence_nom: 'Agence du Centre', agence_ville: 'Villeneuve', agence_active: true }] });
  assert.deepEqual([avec.contacts[0].etablissement_id, avec.contacts[0].agenceNom, avec.contacts[0].agenceVille], ['ag-1', 'Agence du Centre', 'Villeneuve']);
  const sans = modeleContacts({ lecture: 'ok', lignes: [{ id: 'c1', fournisseur_id: 'f', nom: 'Contact', email: 'a@exemple.test', principal: true }] });
  assert.equal('etablissement_id' in sans.contacts[0], false, 'base sans le lien : le contact d’avant, inchangé');
  // Modifier : l'agence n'est envoyée que si le formulaire la propose et qu'elle change ; « Aucune agence » retire le lien.
  assert.deepEqual(champsModifContact({ nom: 'A', etablissement_id: 'ag-1' }, { nom: 'A', telephone: '', email: '', etablissement_id: '' }), { etablissement_id: null });
  assert.deepEqual(champsModifContact({ nom: 'A', etablissement_id: '' }, { nom: 'A', telephone: '', email: '', etablissement_id: 'ag-2' }), { etablissement_id: 'ag-2' });
  assert.equal(champsModifContact({ nom: 'A', etablissement_id: 'ag-1' }, { nom: 'A', telephone: '', email: '', etablissement_id: 'ag-1' }), null);
  assert.equal(champsModifContact({ nom: 'A', etablissement_id: 'ag-1' }, { nom: 'A', telephone: '', email: '' }), null, 'formulaire sans le choix : l’agence n’est pas touchée');
});

test('34 « Garder » : l’agence seulement quand TOUTES les factures citées sont de la même ; une adresse déjà connue n’est pas proposée', () => {
  const agences = new Map([['f1', { id: 'ag-1', nom: 'Agence du Centre', ville: 'Villeneuve' }], ['f2', { id: 'ag-1', nom: 'Agence du Centre', ville: 'Villeneuve' }], ['f3', { id: 'ag-2', nom: 'Agence du Port', ville: 'Port-Vieux' }], ['f4', null]]);
  const F = (...ids) => ids.map((factureId) => ({ factureId }));
  assert.deepEqual(agenceCommune(F('f1', 'f2'), agences), { id: 'ag-1', nom: 'Agence du Centre', ville: 'Villeneuve' });
  for (const [quoi, factures] of [['deux agences', F('f1', 'f3')], ['une facture sans agence', F('f1', 'f4')], ['une facture pas lue', F('f1', 'f9')], ['aucune facture', []], ['la première sans agence', F('f4', 'f1')]]) assert.equal(agenceCommune(factures, agences), null, quoi);
  assert.equal(agenceCommune(F('f1'), null), null, 'agences illisibles');
  assert.deepEqual(corpsGarderContact('four', ' nouveau@exemple.test ', { id: 'ag-1' }), { fournisseur_id: 'four', email: 'nouveau@exemple.test', principal: false, etablissement_id: 'ag-1' });
  assert.deepEqual(corpsGarderContact('four', 'nouveau@exemple.test', null), { fournisseur_id: 'four', email: 'nouveau@exemple.test', principal: false });
  const contacts = [C('centre'), C('sans', { email: null })];
  assert.equal(adresseConnue('CENTRE@exemple.test', contacts), true);
  assert.equal(adresseConnue('nouveau@exemple.test', contacts), false);
  assert.equal(adresseConnue('nouveau@exemple.test', null), false);
});

test('30 (écran) les pièces proposées : une par facture citée ; sans fichier : dite, jamais envoyée ; chemin pas encore lu : pas encore proposée ; taille inconnue', async () => {
  const telecharges = [];
  const vus = [];
  const chemins = new Map([['f1', 'x/f1.pdf'], ['f2', null]]);
  const pieces = piecesDesFactures([{ factureId: 'f1', numero: 'FA-1' }, { factureId: 'f2', numero: 'FA-2' }, { factureId: 'f3', numero: 'FA-3' }, { factureId: null, numero: 'FA-4' }], {
    chemins: (id) => (chemins.has(id) ? chemins.get(id) : undefined), nom: (f) => `Facture ${f.numero}`, telecharger: (f, chemin) => { telecharges.push([f.factureId, chemin]); }, voir: (f, chemin) => { vus.push([f.factureId, chemin]); } });
  assert.deepEqual(pieces.map((p) => [p.id, p.nom, p.taille, p.sansFichier]), [['f1', 'Facture FA-1', null, false], ['f2', 'Facture FA-2', null, true], ['sans-2', 'Facture FA-4', null, true]]);
  assert.equal(typeof pieces[1].voir, 'undefined');
  pieces[0].voir(); pieces[0].telecharger();
  assert.deepEqual(vus, [['f1', 'x/f1.pdf']]); // « voir » ouvre
  assert.deepEqual(telecharges, [['f1', 'x/f1.pdf']]); // « ↓ télécharger » enregistre
  assert.doesNotMatch(JSON.stringify(pieces), /x\/f1\.pdf/, 'le chemin ne sort jamais de l’écran : la demande ne porte que l’identifiant');
  assert.deepEqual(piecesDesFactures(null, { chemins: () => null, nom: () => '', voir: () => {}, telecharger: () => {} }), []);
});

test('32 le fil d’un article : « (e-mail envoyé à …) » quand le contact vient d’un envoi, « (message copié) » sinon', () => {
  const envois = envoisParReference({ envois: [{ reference: 'AAAA-1', parti_le: `${jour(-2)}T10:00:00Z`, destinataires: ['centre@exemple.test', 'port@exemple.test'] }, { reference: 'aaaa-1', parti_le: 'x', destinataires: [] }, { reference: '' }, null] });
  assert.equal(envois.size, 1);
  assert.deepEqual(envois.get('aaaa-1'), { partiLe: `${jour(-2)}T10:00:00Z`, destinataires: 'centre@exemple.test, port@exemple.test' });
  assert.equal(envoisParReference(null).size, 0);
  assert.equal(envoisParReference({ envois: 'x' }).size, 0);
  const a = { contacte: true, jours: 2, aRelancer: false, relanceLe: jour(5) };
  const fil = (appel, e = envois) => JSON.stringify(filArticle({ a, decideLe: `${jour(-9)}T10:00:00Z`, evenements: [{ type: 'contact', ecrit_le: `${jour(-2)}T10:00:00Z`, appel_id: appel }], envois: e }));
  assert.match(fil('aaaa-1'), /\(e-mail envoyé à centre@exemple\.test, port@exemple\.test\)/);
  assert.doesNotMatch(fil('aaaa-1'), /message copié/);
  assert.match(fil('bbbb-2'), /\(message copié\)/);
  assert.doesNotMatch(fil('bbbb-2'), /e-mail envoyé/);
  assert.match(fil('aaaa-1', null), /\(message copié\)/, 'suivi illisible : comme avant');
  assert.doesNotMatch(fil(null), /message copié|e-mail envoyé/);
  assert.equal(envoiDe(envois, { appel_id: null }), null);
  assert.equal(envoiDe(null, { appel_id: 'aaaa-1' }), null);
});

test('33 l’historique : « E-mail envoyé à … » ; remis à « À contacter », la ligne RESTE et le dit ; un contact copié puis annulé disparaît toujours', () => {
  const envois = envoisParReference({ envois: [{ reference: 'ref-1', parti_le: `${jour(0)}T08:00:00Z`, destinataires: ['centre@exemple.test'] }] });
  const contact = { id: 'j1', decision_id: 'd1', article_fournisseur_id: 'a1', type: 'contact', ecrit_le: `${jour(0)}T08:00:00Z`, auteur: 'gestion@exemple.test', appel_id: 'ref-1' };
  const copie = { id: 'j2', decision_id: 'd2', article_fournisseur_id: 'a2', type: 'contact', ecrit_le: `${jour(0)}T08:05:00Z`, auteur: 'gestion@exemple.test', appel_id: 'ref-2' };
  const annule = (c, id) => ({ id, decision_id: c.decision_id, article_fournisseur_id: c.article_fournisseur_id, type: 'contact_annule', ecrit_le: `${jour(0)}T09:00:00Z`, auteur: 'gestion@exemple.test', annule_id: c.id });
  const phrases = (ev, e = envois) => historiqueParAppel(ev, [], e).map((x) => x.phrase);
  assert.deepEqual(phrases([contact, copie]), ['E-mail envoyé à centre@exemple.test : fournisseur contacté.', phrases([copie], null)[0]], 'le contact copié garde sa phrase d’avant');
  assert.doesNotMatch(phrases([copie], null)[0], /e-mail/i);
  assert.deepEqual(phrases([contact, annule(contact, 'j3')]), ['E-mail envoyé à centre@exemple.test, puis ligne remise à « À contacter ».']);
  assert.deepEqual(phrases([copie, annule(copie, 'j4')]), [], 'un message copié puis annulé : rien, comme avant');
  assert.deepEqual(phrases([contact, annule(contact, 'j3')], null), [], 'sans le suivi des envois : comme avant');
  assert.deepEqual(historiqueParAppel([contact], []).map((x) => x.phrase), phrases([contact], null), 'le troisième paramètre est facultatif');
});

test('32 les références demandées au serveur : celles des contacts, sans doublon, 200 au plus, les plus récentes d’abord ; rien à demander : aucun appel', async () => {
  const ev = [{ type: 'contact', appel_id: 'A', ecrit_le: '2026-12-01T10:00:00Z' }, { type: 'contact', appel_id: 'a', ecrit_le: '2026-12-02T10:00:00Z' }, { type: 'suivi', appel_id: 'S' }, { type: 'contact', appel_id: null }, { type: 'contact', appel_id: 'b', ecrit_le: '2026-12-03T10:00:00Z' }, null];
  assert.deepEqual(referencesDesContacts(ev), ['b', 'a']);
  assert.deepEqual(referencesDesContacts(ev, 1), ['b']);
  assert.deepEqual(referencesDesContacts(null), []);
  assert.equal(referencesDesContacts(Array.from({ length: 300 }, (_, i) => ({ type: 'contact', appel_id: `r${i}`, ecrit_le: '2026-12-01T10:00:00Z' }))).length, 200);
  const appels = [];
  const client = (reponse) => ({ action: async (nom, corps) => { appels.push([nom, corps]); if (reponse instanceof Error) throw reponse; return reponse; } });
  const lus = await lireEnvoisDesContacts(ev, client({ envois: [{ reference: 'b', parti_le: 'x', destinataires: ['centre@exemple.test'] }] }));
  assert.deepEqual(appels, [['courriel_suivi', { usage: 'hausse_fournisseur', references: ['b', 'a'] }]]);
  assert.deepEqual([...lus.keys()], ['b']);
  appels.length = 0;
  assert.equal((await lireEnvoisDesContacts([{ type: 'suivi', appel_id: 'S' }], client({}))).size, 0);
  assert.deepEqual(appels, [], 'aucun contact avec référence : aucun appel');
  assert.equal((await lireEnvoisDesContacts(ev, client(new Error('refus')))).size, 0, 'refus ou panne : rien, jamais d’erreur');
  assert.equal((await lireEnvoisDesContacts(ev, {})).size, 0, 'client sans porte : rien');
});

test('34b les contacts sont lus avec leur agence quand la vue existe ; base sans elle : la vue d’avant, sans agence ; panne des deux : « panne »', async () => {
  const lectures = [];
  const client = (vues) => ({ lire: async (vue, options) => { lectures.push([vue, options.colonnes.includes('etablissement_id')]); const r = vues[vue]; if (r instanceof Error) throw r; return r; } });
  const absente = Object.assign(new Error('absente'), { statut: 404 });
  const avec = await lireContactsFournisseur('f1', client({ v_contacts_fournisseur_agence: { lignes: [{ id: 'c1', etablissement_id: 'ag-1' }] } }));
  assert.deepEqual([avec.lecture, avec.avecAgence, avec.lignes.length], ['ok', true, 1]);
  assert.deepEqual(lectures, [['v_contacts_fournisseur_agence', true]]);
  lectures.length = 0;
  const sans = await lireContactsFournisseur('f1', client({ v_contacts_fournisseur_agence: absente, v_contacts_fournisseur: { lignes: [{ id: 'c1' }] } }));
  assert.deepEqual([sans.lecture, sans.avecAgence, sans.lignes.length], ['ok', false, 1]);
  assert.deepEqual(lectures, [['v_contacts_fournisseur_agence', true], ['v_contacts_fournisseur', false]]);
  assert.equal((await lireContactsFournisseur('f1', client({ v_contacts_fournisseur_agence: absente, v_contacts_fournisseur: absente }))).lecture, 'absente');
  assert.equal((await lireContactsFournisseur('f1', client({ v_contacts_fournisseur_agence: new Error('panne'), v_contacts_fournisseur: new Error('panne') }))).lecture, 'panne');
});

test('34 et 34b les agences : une lecture des factures citées et une des agences ; les agences actives du fournisseur ; une lecture incomplète lève', async () => {
  const lectures = [];
  const client = { lire: async (vue, options) => {
    lectures.push([vue, options.filtres]);
    if (vue === 'factures') return { lignes: [{ id: 'f1', etablissement_id: 'ag-1' }, { id: 'f2', etablissement_id: null }, { id: 'f3', etablissement_id: 'ag-9' }] };
    if (options.filtres[0][0] === 'fournisseur_id') return { lignes: [{ id: 'ag-1', nom_agence: 'Agence du Centre', ville: 'Villeneuve', actif: true }, { id: 'ag-3', nom_agence: 'Agence fermée', ville: 'Ailleurs', actif: false }] };
    return { lignes: [{ id: 'ag-1', nom_agence: 'Agence du Centre', ville: 'Villeneuve' }] };
  } };
  const agences = await lireAgencesFactures(['f1', 'f2', 'f1', null, 'f3'], client);
  assert.deepEqual([...agences], [['f1', { id: 'ag-1', nom: 'Agence du Centre', ville: 'Villeneuve' }], ['f2', null], ['f3', null]]);
  assert.deepEqual(lectures.map((l) => l[0]), ['factures', 'etablissements_fournisseur']);
  assert.deepEqual(lectures[0][1], [['id', 'in', ['f1', 'f2', 'f3']]]);
  lectures.length = 0;
  assert.equal((await lireAgencesFactures([], client)).size, 0);
  assert.deepEqual(lectures, [], 'aucune facture : aucune lecture');
  assert.deepEqual(await lireAgencesFournisseur('four', client), [{ id: 'ag-1', nom: 'Agence du Centre', ville: 'Villeneuve' }]);
  await assert.rejects(lireAgencesFactures(['f1'], { lire: async () => ({ lignes: [], tronque: true }) }));
  await assert.rejects(lireAgencesFournisseur('four', { lire: async () => { throw new Error('panne'); } }));
});
