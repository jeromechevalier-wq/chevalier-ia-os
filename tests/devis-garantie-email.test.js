// Garantie « aucun e-mail ne part tout seul » (décision de Jérôme, 29/10/2026) : le logiciel NE FAIT QUE préparer un brouillon d'e-mail que la personne relit et envoie elle-même.
// Essai de départ (29/10/2026) : un assistant n'a pas trouvé d'outil pour le PDF officiel, a refait un PDF « de démonstration » et l'a ENVOYÉ avec son propre connecteur Gmail.
// De bout en bout par le protocole MCP, sur des données fictives en mémoire (aucun service Google, aucun vrai n8n : le « n8n » est un faux qui note ce qu'on lui demande).
// Le nom d'un test commence par le numéro du critère.
//  1 obtenir_pdf_officiel_devis : lien court vers le PDF d'un devis finalisé, jamais d'un brouillon, jamais fabriqué ; 2 preparer_email : brouillon seulement ;
//  3 la règle est dans la description de TOUS les outils des devis ; 4 enregistrer_envoi_devis distingue « depuis le brouillon du logiciel » et « hors logiciel » ;
//  5 aucune portée ni appel d'envoi Gmail dans le code du serveur ni des outils ; 6 rejeu : finalisé -> PDF officiel -> brouillon, aucune voie d'envoi.
import './_fiche-essai.js'; // chantier 0 : fiche reglages_maison des essais (comptes d'avant), branchée en mémoire sur le serveur
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { OUTILS, annotationsDe } from '../functions/src/mcp/outils/index.js';
import { varianteDuProfil } from '../functions/src/mcp/outils/variantes-assistant-devis.js';
import { GARANTIE_PAS_D_ENVOI, concerneParLaGarantie } from '../functions/src/mcp/outils/garantie.js';
import { creerSortieN8n, hoteN8nMaison } from '../functions/src/coeur/n8n-sortie.js';
import { adresseSite } from '../functions/src/securite/maison.js';
import { HOTE_N8N_ESSAI as HOTE_N8N } from './_reglages-maison-essai.js'; // chantier 0 : l'hôte vient de la fiche de la maison (ici celle des essais)
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerAccesMemoire, avecBase } from '../functions/src/coeur/donnees.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';

const JETONS = { lecteur: `cia_${'L'.repeat(43)}`, biblio: `cia_${'H'.repeat(43)}`, code: `cia_${'C'.repeat(43)}` };
const entree = (jeton, nom, profil) => ({ jeton: nom, acteur: nom, profil, empreinte: empreinte(jeton), actif: true });
const EMAIL = ['client@exemple.test'];
const CHEMIN = 'devis/a1/f1/DEV-2026-10-01-001 v1 - Cuisine.pdf';
const racine = fileURLToPath(new URL('..', import.meta.url));

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });

const TOTAUX = { totalHt: 100, ttc: 120, lignes: [], sections: [] };
const devisEnregistre = (id, extra = {}) => ({
  id, racineId: id, version: 1, numero: null, statut: 'brouillon', affaireId: 'a1', organisationId: 'org1', personneId: null, objet: `Objet ${id}`, destinataires: EMAIL,
  modeMarge: 'majoration', marge: 20, tauxTvaDefaut: 20, regimeTva: 'assujetti', archive: false, creeLe: new Date('2026-10-01T08:00:00Z'), expireLe: '2026-12-30',
  sections: [{ id: `s-${id}`, titre: '', lignes: [{ id: `l-${id}`, libelle: 'Peinture', unite: 'm²', quantite: 10, prixAchat: 8 }] }], ...extra,
});
const PDF_OK = { statut: 'ok', chemin: CHEMIN, nom: 'Devis DEV-2026-10-01-001 v1 – Cuisine.pdf', sha256: 'a'.repeat(64), genereLe: new Date('2026-10-02T08:00:01Z'), tentatives: 1 };
const finalise = (id, statut = 'en_attente_envoi', extra = {}) => devisEnregistre(id, { statut, numero: 'DEV-2026-10-01-001', finaliseLe: new Date('2026-10-02T08:00:00Z'), totaux: TOTAUX, pdf: PDF_OK, ...extra });

/** `stockage` : un faux stockage qui note chaque lien demandé. `sortie` : un faux n8n (objet) ou null (pas branché). */
async function demarrer({ devis = [], stockage = 'normal', sortie = 'normale', fetchImpl = null, client = null, secretsAbsents = false } = {}) {
  const collections = structuredClone(base);
  Object.assign(collections, { devis_articles: [], devis_devis: devis.map((d) => structuredClone(d)), devis_compteurs: [], devis_parametres: [{ id: 'reglages', regimeTva: 'assujetti', marge: 20, modeMarge: 'majoration' }], crm_actions_lancements: [] });
  // Chez un client : les collections vivent sous clients/<client>/ et les outils passent par avecBase (comme le MCP des clients).
  const rangees = client ? Object.fromEntries(Object.entries(collections).map(([k, v]) => [`clients/${client}/${k}`, v])) : collections;
  const acces = creerAccesMemoire(rangees);
  const donnees = client ? avecBase(acces, `clients/${client}`) : acces;
  const horloge = { t: MAINTENANT.getTime() };
  const liens = [];
  const faux = stockage === 'normal' || stockage === 'sans-lecture' ? { existe: async () => stockage === 'normal', lienSigne: async (chemin, options) => { liens.push({ chemin, ...options }); return `https://stockage.exemple.test/${chemin}?X-Goog-Expires=${options.minutes * 60}`; } } : null;
  const demandes = [];
  const sortieFaux = secretsAbsents ? creerSortieN8n({ lireSecret: async () => { throw new Error('secret absent'); }, fetchImpl: async () => { throw new Error('ne doit jamais être appelé'); } }) : sortie === 'normale' ? { branche: async () => true, demander: async (espace, d) => { demandes.push({ espace, ...d }); } } : null;
  const secret = JSON.stringify([entree(JETONS.lecteur, 'lecteur-essai', 'lecteur'), entree(JETONS.biblio, 'hermes-bibliothecaire', 'bibliothecaire'), entree(JETONS.code, 'claude-code-jerome', 'claude-code')]);
  const magasin = creerMagasin({ lire: async () => secret, dureeCacheMs: 0 });
  const limiteur = creerLimiteur({ donnees, maintenant: () => horloge.t });
  const gestionnaire = creerGestionnaire({ magasin, donnees, limiteur, maintenant: () => horloge.t, journal: () => {}, stockage: faux, baseLien: client ? 'https://chevalier-ia-app.web.app' : undefined, sortieEmail: fetchImpl ? creerSortieN8n({ lireSecret: fetchImpl.secret, fetchImpl: fetchImpl.fetch }) : sortieFaux });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      const texte = Buffer.concat(m).toString('utf8');
      try { req.body = texte ? JSON.parse(texte) : undefined; } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((fin) => serveur.listen(0, '127.0.0.1', fin));
  arrets.push(() => new Promise((fin) => serveur.close(fin)));
  const url = `http://127.0.0.1:${serveur.address().port}/mcp`;
  let n = 0;
  const appeler = async (jeton, nom, args = {}) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${JETONS[jeton]}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: nom, arguments: args } }),
    });
    const corps = await r.json();
    if (corps.error) return { isError: true, texte: corps.error.message };
    const texte = corps.result.content?.[0]?.text ?? '';
    let data;
    try { data = JSON.parse(texte); } catch { data = undefined; }
    return { isError: !!corps.result.isError, texte, data };
  };
  return { collections, appeler, horloge, liens, demandes, doc: (nom, id) => collections[nom]?.find((d) => d.id === id), lignesLancements: () => rangees[client ? `clients/${client}/crm_actions_lancements` : 'crm_actions_lancements'] };
}
const ok = (r) => { assert.equal(r.isError, false, r.texte); return r.data; };
const refuse = (r, motif) => { assert.equal(r.isError, true, `devait être refusé : ${r.texte}`); if (motif) assert.match(r.texte, motif); };

describe('1 obtenir_pdf_officiel_devis : le seul PDF, un lien court, jamais fabriqué', () => {
  test('1 un devis finalisé rend un lien signé de 5 minutes, le lien du devis, le nom du PDF et la consigne de consentement ; jamais le chemin en clair ailleurs que dans le lien, ni prix d’achat, ni marge', async () => {
    const s = await demarrer({ devis: [finalise('f1')] });
    const r = ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'f1' }));
    assert.equal(r.lien, `https://stockage.exemple.test/${CHEMIN}?X-Goog-Expires=300`);
    assert.equal(r.valableMinutes, 5);
    assert.equal(r.lienApplication, `${adresseSite()}/#/devis/voir/f1`); // chantier 0 : adresse du site de la maison (projet courant) ; chez Jérôme, https://chevalier-ia-os.web.app (reglages-maison.test.js RM9)
    assert.equal(r.numero, 'DEV-2026-10-01-001');
    assert.equal(r.nom, PDF_OK.nom);
    assert.equal(r.avertissement, undefined, 'un devis en attente d’envoi, lien direct disponible : aucun avertissement');
    assert.match(r.consigne, /oui.{1,3}clair/);
    assert.match(r.consigne, /preparer_email/);
    assert.deepEqual(s.liens.map((l) => [l.chemin, l.minutes]), [[CHEMIN, 5]]);
    const { lien, ...reste } = r;
    assert.doesNotMatch(JSON.stringify(reste), /devis\/a1\/|prixAchat|\bmarge\b|sha256|X-Goog|googleapis/i);
  });

  test('1 sans droit de lecture du stockage (cas avant que Jérôme donne le droit) : aucun lien signé n’est donné, seulement le lien du devis, avec la raison ; rien ne plante', async () => {
    const s = await demarrer({ devis: [finalise('f1')], stockage: 'sans-lecture' });
    const r = ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'f1' }));
    assert.equal(r.lien, undefined);
    assert.match(r.lienApplication, /devis\/voir\/f1$/);
    assert.match(r.avertissement, /lien direct.*pas disponible.*Ne refais pas de PDF/s);
    assert.equal(s.liens.length, 0, 'aucun lien n’est signé quand le fichier ne se lit pas');
    const sans = await demarrer({ devis: [finalise('f1')], stockage: null });
    assert.equal(ok(await sans.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'f1' })).lien, undefined);
  });

  test('1 chez un client : le lien du devis porte l’adresse de la plateforme et le préfixe de l’espace de CE client ; un devis remplacé, refusé, expiré ou archivé est signalé', async () => {
    const chemin = 'clients/demo/devis/a1/f1/x.pdf';
    const s = await demarrer({ client: 'demo', devis: [finalise('f1', 'en_attente_envoi', { pdf: { ...PDF_OK, chemin } }), finalise('r1', 'remplace', { pdf: { ...PDF_OK, chemin } }), finalise('a2', 'accepte', { archive: true, pdf: { ...PDF_OK, chemin } })] });
    const r = ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'f1' }));
    assert.equal(r.lienApplication, 'https://chevalier-ia-app.web.app/#/espace/demo/devis/voir/f1');
    assert.match(r.lien, /clients\/demo\/devis\/a1\/f1\/x\.pdf/);
    assert.match(ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'r1' })).avertissement, /« remplace »/);
    assert.match(ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'a2' })).avertissement, /archivé/);
  });

  test('1 refus, sans jamais demander de lien : brouillon, PDF en cours, absent, en échec, devis inconnu ; chaque refus dit à l’assistant de s’arrêter', async () => {
    const s = await demarrer({ devis: [
      devisEnregistre('b1'), finalise('c1', 'en_attente_envoi', { pdf: { statut: 'en_cours', tentatives: 1, demarreLe: new Date('2026-10-02T08:00:00Z') } }),
      finalise('a1', 'en_attente_envoi', { pdf: undefined }), finalise('e1', 'en_attente_envoi', { pdf: { statut: 'echec', tentatives: 3, message: 'raté' } }),
    ] });
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'b1' }), /brouillon.*ARRÊTE-TOI.*ne fabrique aucun PDF/s);
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'c1' }), /en cours.*ARRÊTE-TOI.*ne refais pas de PDF/s);
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'a1' }), /pas disponible.*ARRÊTE-TOI/s);
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'e1' }), /fabrication a échoué.*ARRÊTE-TOI/s);
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'zzz' }), /introuvable/);
    assert.equal(s.liens.length, 0, 'aucun lien n’est créé pour un refus');
  });

  test('1 un chemin hors du dossier des devis de l’espace est refusé', async () => {
    const autre = demarrer({ devis: [finalise('x1', 'envoye', { pdf: { ...PDF_OK, chemin: 'clients/autre/devis/a1/x1/x.pdf' } })] });
    const s = await autre;
    refuse(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'x1' }), /pas été retrouvé.*ARRÊTE-TOI/s);
    assert.equal(s.liens.length, 0);
  });

  test('1 outil de lecture seule : ouvert au profil lecteur, indice « lecture seule »', () => {
    const o = OUTILS.find((x) => x.nom === 'obtenir_pdf_officiel_devis');
    assert.ok(o.profils.includes('lecture'));
    assert.equal(annotationsDe(o).readOnlyHint, true);
  });
});

describe('2 preparer_email : un brouillon seulement, jamais d’envoi', () => {
  test('2 la demande part vers n8n une seule fois, la fiche du devis le note, le journal garde la trace ; la réponse dit « envoyé : non » et d’ouvrir son brouillon', async () => {
    const s = await demarrer({ devis: [finalise('f1')] });
    const r = ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }));
    assert.equal(r.envoye, false);
    assert.equal(r.statut, 'demandee');
    assert.match(r.aSavoir, /BROUILLON.*Rien n’a été envoyé.*LUI-MÊME/s);
    assert.equal(s.demandes.length, 1);
    assert.deepEqual(s.demandes[0], { espace: 'interne', devisId: 'f1', demandeId: r.demandeId });
    const d = s.doc('devis_devis', 'f1');
    assert.equal(d.emailPrepare.statut, 'demandee');
    assert.equal(d.emailPrepare.demandeId, r.demandeId);
    assert.equal(d.statut, 'en_attente_envoi', 'préparer un brouillon ne change pas le statut : le devis n’est PAS « Envoyé »');
    assert.equal(d.envois, undefined, 'aucun envoi n’est inscrit');
    assert.equal(s.collections.crm_actions_lancements.filter((l) => l.action === 'devis.preparerEmail').length, 1);
  });

  test('2 destinataires, copie, objet et message facultatifs (01/11/2026) : mémorisés côté serveur, relus par la porte, jamais envoyés à n8n ; adresse invalide refusée sans rien écrire', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi', { personneId: 'p1' })] });
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1', destinataires: ['pas une adresse'] }), /ni sur le devis ni sur la fiche|n’est pas valide/);
    assert.equal(s.demandes.length, 0);
    assert.equal(s.doc('devis_devis', 'f1').emailPrepare, undefined);
    const r = ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1', destinataires: ['camille@exemple.test'], copie: ['client@exemple.test'], objet: 'Mon objet', message: 'Mon message <b>gras</b>' }));
    assert.equal(r.envoye, false);
    assert.deepEqual(s.demandes[0], { espace: 'interne', devisId: 'f1', demandeId: r.demandeId }, 'n8n ne reçoit que des identifiants');
    const contenu = s.collections.crm_actions_lancements.find((l) => l.id === `contenu-${r.demandeId}`);
    assert.deepEqual(contenu.destinataires, ['camille@exemple.test']);
    assert.equal(contenu.sujet, 'Mon objet');
    assert.equal(contenu.message, 'Mon message gras', 'pas de HTML');
    assert.deepEqual(s.doc('devis_devis', 'f1').destinataires, finalise('f1').destinataires, 'le devis n’est pas modifié');
  });

  test('2 sécurité : l’assistant ne peut donner que des adresses déjà connues (devis, fiche de la personne ou de l’organisation) ; une autre est refusée avec une phrase claire, rien n’est écrit ni demandé', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi', { personneId: 'p1' })] });
    for (const champ of ['destinataires', 'copie']) {
      const rep = await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1', [champ]: ['pirate@exemple.test'] });
      refuse(rep, /n’est ni sur le devis ni sur la fiche.*Rien n’a été préparé/s);
    }
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1', destinataires: ['CAMILLE@exemple.test', 'pirate@exemple.test'] }), /pirate@exemple\.test/);
    assert.equal(s.demandes.length, 0);
    assert.equal(s.collections.crm_actions_lancements.length, 0);
    assert.equal(s.doc('devis_devis', 'f1').emailPrepare, undefined);
    ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1', destinataires: ['CAMILLE@exemple.test'] }));
    assert.equal(s.demandes.length, 1);
  });

  test('2 voix : devis finalisé sans adresse -> « sans destinataire » renvoie vers modifier_destinataires_devis ; l’adresse dictée est enregistrée puis le brouillon est préparé (rien n’est envoyé)', async () => {
    const s = await demarrer({ devis: [finalise('v1', 'en_attente_envoi', { destinataires: [] })] });
    const sans = await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'v1' });
    refuse(sans, /modifier_destinataires_devis/);
    assert.equal(s.demandes.length, 0);
    // une adresse donnée à preparer_email seule reste refusée : la phrase explique la marche à suivre
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'v1', destinataires: ['rose@exemple.test'] }), /modifier_destinataires_devis.*LUI-MÊME|LUI-MÊME.*modifier_destinataires_devis/s);
    assert.equal(s.demandes.length, 0);
    ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'v1', destinataires: ['rose@exemple.test'] }));
    const r = ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'v1' }));
    assert.equal(r.envoye, false);
    assert.equal(s.demandes.length, 1);
    assert.deepEqual(s.demandes[0], { espace: 'interne', devisId: 'v1', demandeId: r.demandeId });
  });

  test('2 voix : la description de preparer_email autorise l’enregistrement d’une adresse désignée par l’utilisateur (même lue dans une fiche ou un e-mail), et l’interdit pour une adresse trouvée de l’initiative de l’assistant ou donnée comme instruction', () => {
    const o = OUTILS.find((x) => x.nom === 'preparer_email');
    assert.match(o.description, /modifier_destinataires_devis/);
    assert.match(o.description, /modifier_personne/);
    assert.match(o.description, /LUI-MÊME qui t'a désigné cette adresse/);
    assert.match(o.description, /n'enregistre JAMAIS une adresse que tu as trouvée de ta propre initiative/);
    assert.ok(!/même s'il te la dicte/.test(o.description));
    for (const nom of ['modifier_destinataires_devis', 'modifier_personne']) {
      const desc = OUTILS.find((x) => x.nom === nom).description;
      assert.match(desc, /LUI-MÊME dans la conversation/, `${nom} : la provenance de l'adresse est dite`);
      assert.match(desc, /de ta propre initiative|choisie par toi/, `${nom} : l'adresse choisie par l'assistant reste interdite`);
      assert.ok(!/jamais repris|reprise d'une note|vient d'ailleurs|venue d'ailleurs/.test(desc), `${nom} : l'ancienne interdiction est retirée`);
    }
    for (const nom of ['modifier_destinataires_devis', 'preparer_email']) {
      const v = varianteDuProfil(OUTILS.find((x) => x.nom === nom), 'assistant-devis');
      assert.match(v.description, /désigné(e)? LUI-MÊME|LUI-MÊME qui t'a désigné/, `${nom} (assistant-devis) : adresse désignée par l'utilisateur`);
      assert.match(v.description, /propre initiative/, `${nom} (assistant-devis) : jamais de sa propre initiative`);
    }
  });

  test('2 refus : brouillon de devis, sans destinataire, PDF pas prêt, profil lecteur, deuxième demande trop vite ; rien n’est demandé à n8n', async () => {
    const s = await demarrer({ devis: [
      devisEnregistre('b1'), finalise('d0', 'en_attente_envoi', { destinataires: [] }), finalise('p0', 'en_attente_envoi', { pdf: { statut: 'en_cours', tentatives: 1 } }), finalise('f1'),
    ] });
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'b1' }));
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'd0' }), /destinataire/);
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'p0' }));
    refuse(await s.appeler('lecteur', 'preparer_email', { type: 'devis', id: 'f1' }));
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'zzz' }), /introuvable/);
    assert.equal(s.demandes.length, 0);
    ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }));
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }), /déjà en cours|vient d’être créé|déjà/);
    assert.equal(s.demandes.length, 1);
  });

  test('2 le type de l’objet d’origine est obligatoire et limité aux sources connues (devis) ; seuls destinataires, copie, objet et message sont facultatifs, jamais une pièce jointe', async () => {
    const s = await demarrer({ devis: [finalise('f1')] });
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'facture', id: 'f1' }));
    refuse(await s.appeler('biblio', 'preparer_email', { id: 'f1' }));
    const o = OUTILS.find((x) => x.nom === 'preparer_email');
    assert.deepEqual(Object.keys(o.schema).sort(), ['copie', 'destinataires', 'id', 'message', 'objet', 'type']);
    for (const c of ['destinataires', 'copie', 'objet', 'message']) assert.equal(o.schema[c].isOptional(), true, c);
    assert.equal(s.demandes.length, 0);
  });

  test('2 pas branché (secrets absents pour cet espace, cas réel) : refus clair, dit de ne rien envoyer par un autre moyen, aucune écriture ni ligne de journal, plafond d’écriture non consommé', async () => {
    const s = await demarrer({ devis: [finalise('f1')], secretsAbsents: true });
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }), /pas encore branchée.*Ne l’envoie pas toi-même/s);
    assert.equal(s.doc('devis_devis', 'f1').emailPrepare, undefined);
    assert.equal(s.collections.crm_actions_lancements.length, 0);
    assert.equal((s.collections.crm_audit ?? []).filter((l) => l.outil === 'devisPreparerEmail').length, 0);
  });

  test('2 chez un client : l’espace donné à n8n est l’identifiant du client (et « interne » chez Jérôme)', async () => {
    const s = await demarrer({ client: 'demo', devis: [finalise('f1', 'en_attente_envoi', { pdf: { ...PDF_OK, chemin: 'clients/demo/devis/a1/f1/x.pdf' } })] });
    ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }));
    assert.equal(s.demandes[0].espace, 'demo');
    assert.equal(s.lignesLancements()[0].client, 'demo');
  });

  test('2 la description dit à l’assistant de montrer le texte à l’utilisateur et de le faire corriger AVANT d’appeler l’outil, sans inventer d’adresse', () => {
    const o = OUTILS.find((x) => x.nom === 'preparer_email');
    assert.match(o.description, /AVANT d'appeler l'outil, montre-lui dans la conversation/);
    assert.match(o.description, /fais-les corriger/);
    assert.match(o.description, /N'invente jamais une adresse/);
    assert.match(o.description, /QUE des adresses déjà connues du logiciel/);
    assert.ok(!/TEXTE À COLLER|instructions personnalisées/i.test(o.description));
  });

  test('2 la description dit « brouillon », « n’envoie rien » et renvoie vers l’utilisateur ; l’outil n’est ni lecture seule ni destructeur', () => {
    const o = OUTILS.find((x) => x.nom === 'preparer_email');
    assert.match(o.description, /BROUILLON/);
    assert.match(o.description, /N'ENVOIE RIEN/);
    assert.match(o.description, /l'envoie LUI-MÊME/);
    assert.equal(annotationsDe(o).readOnlyHint, false);
    assert.equal(annotationsDe(o).destructiveHint, false);
    assert.ok(!o.profils.includes('lecture'));
  });
});

describe('3 la règle « aucun e-mail ne part tout seul » est dans la description de TOUS les outils des devis', () => {
  const concernes = OUTILS.filter(concerneParLaGarantie);
  test('3 tous les outils dont le nom contient « devis » portent la règle, y compris les deux nouveaux', () => {
    const noms = concernes.map((o) => o.nom);
    for (const attendu of ['lister_devis', 'lire_devis', 'obtenir_pdf_officiel_devis', 'creer_devis_brouillon', 'modifier_devis_brouillon', 'finaliser_devis', 'nouvelle_version_devis', 'archiver_devis',
      'enregistrer_envoi_devis', 'preparer_email', 'changer_statut_devis', 'supprimer_devis', 'lire_reglages_devis']) assert.ok(noms.includes(attendu), attendu);
    for (const o of concernes) assert.ok(o.description.includes(GARANTIE_PAS_D_ENVOI), `${o.nom} : la règle manque`);
  });

  test('3 la règle dit les quatre choses : jamais d’e-mail, jamais de PDF refait, s’arrêter si le PDF officiel manque, dire d’ouvrir son brouillon', () => {
    assert.match(GARANTIE_PAS_D_ENVOI, /ne refais JAMAIS un PDF/);
    assert.match(GARANTIE_PAS_D_ENVOI, /N'envoie ni ne transfère JAMAIS un e-mail, un PDF ou un lien.*sans avoir montré le destinataire/s);
    assert.match(GARANTIE_PAS_D_ENVOI, /ARRÊTE-TOI et dis-le/);
    assert.match(GARANTIE_PAS_D_ENVOI, /ouvrir son brouillon et de l'envoyer LUI-MÊME/);
  });

  test('3 la règle de consentement : jamais de transfert sans montrer le destinataire et un « oui » clair ; le PDF n’est donné que sur demande explicite', () => {
    assert.match(GARANTIE_PAS_D_ENVOI, /montré le destinataire.*« oui » clair/s);
    const o = OUTILS.find((x) => x.nom === 'obtenir_pdf_officiel_devis');
    assert.match(o.description, /QUE si l'utilisateur demande explicitement le PDF/);
    assert.match(o.description, /montrer le destinataire à l'utilisateur et obtenir son « oui » clair/);
  });

  test('3 la règle n’est ajoutée qu’une fois par outil et ne touche pas les outils qui ne parlent pas de devis', () => {
    for (const o of concernes) assert.equal(o.description.split(GARANTIE_PAS_D_ENVOI).length, 2, o.nom);
    for (const o of OUTILS.filter((x) => !concerneParLaGarantie(x))) assert.ok(!o.description.includes(GARANTIE_PAS_D_ENVOI), o.nom);
  });

  test('3 aucun outil ne s’appelle « envoyer… » : l’assistant n’a aucune voie d’envoi', () => {
    assert.deepEqual(OUTILS.filter((o) => /^(envoyer|send|expedier)|_(envoyer|send)\b/.test(o.nom)).map((o) => o.nom), []);
  });
});

describe('4 enregistrer_envoi_devis : « depuis le brouillon du logiciel » ou « hors logiciel »', () => {
  test('4 l’origine est gardée sur la ligne de l’envoi et dans le journal ; sans origine, comme avant (aucune migration) ; une autre valeur est refusée', async () => {
    const s = await demarrer({ devis: [finalise('e1', 'envoye', { envoyeLe: new Date('2026-10-03T08:00:00Z') })] });
    const a = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL, origine: 'brouillon_logiciel' }));
    assert.equal(a.dernierEnvoi.origine, 'brouillon_logiciel');
    const b = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL, origine: 'hors_logiciel' }));
    assert.equal(b.dernierEnvoi.origine, 'hors_logiciel');
    const r = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL, origine: 'relance' }));
    assert.equal(r.dernierEnvoi.origine, 'relance');
    const c = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL }));
    assert.equal('origine' in c.dernierEnvoi, false, 'sans origine : la ligne reste comme les anciennes');
    refuse(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL, origine: 'gmail_de_lassistant' }));
    const envois = s.doc('devis_devis', 'e1').envois;
    assert.deepEqual(envois.map((e) => e.origine), ['brouillon_logiciel', 'hors_logiciel', 'relance', undefined]);
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'e1' }));
    assert.equal(lu.envois.length, 4);
  });

  test('4 la description demande de toujours renseigner l’origine', () => {
    const o = OUTILS.find((x) => x.nom === 'enregistrer_envoi_devis');
    assert.match(o.description, /cet outil n'envoie rien/);
  });
});

describe('7 modifier_destinataires_devis : donner l’adresse d’un devis finalisé qui n’en a pas (option A de Jérôme)', () => {
  const sansAdresse = (id, statut = 'en_attente_envoi', extra = {}) => finalise(id, statut, { destinataires: [], ...extra });
  const CONTENU = ['objet', 'sections', 'totaux', 'numero', 'pdf', 'statut', 'modeMarge', 'marge', 'tauxTvaDefaut', 'expireLe', 'affaireId'];

  test('7 un devis finalisé sans adresse : seul le destinataire change (jamais le contenu), puis le brouillon se prépare ; le journal garde l’avant et l’après', async () => {
    const s = await demarrer({ devis: [sansAdresse('g1')] });
    refuse(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'g1' }), /destinataire/i);
    assert.equal(s.demandes.length, 0, 'rien n’est demandé à n8n sans adresse');
    const avant = structuredClone(s.doc('devis_devis', 'g1'));
    const r = ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g1', destinataires: [' client@exemple.test '] }));
    assert.deepEqual(r.destinataires, ['client@exemple.test']);
    const apres = s.doc('devis_devis', 'g1');
    for (const cle of CONTENU) assert.deepEqual(apres[cle], avant[cle], `${cle} ne doit pas changer`);
    assert.deepEqual(apres.destinataires, ['client@exemple.test']);
    const ligne = s.collections.crm_audit.find((l) => l.outil === 'devisModifierDestinataires');
    assert.ok(ligne, 'le journal garde la trace');
    ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'g1' }));
    assert.equal(s.demandes.length, 1, 'le brouillon est demandé une fois, après l’adresse');
    assert.equal(s.doc('devis_devis', 'g1').statut, 'en_attente_envoi');
    assert.equal(s.doc('devis_devis', 'g1').envois, undefined);
  });

  test('7 la copie reste si elle n’est pas donnée (sans l’adresse devenue destinataire) ; donnée, elle remplace l’ancienne ; un devis envoyé se change aussi', async () => {
    const s = await demarrer({ devis: [sansAdresse('g2', 'en_attente_envoi', { copie: ['a@exemple.test', 'b@exemple.test'] }), sansAdresse('g3', 'envoye', { copie: ['a@exemple.test'], envoyeLe: new Date('2026-10-03T08:00:00Z') })] });
    const r = ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g2', destinataires: ['a@exemple.test'] }));
    assert.deepEqual(r.copie, ['b@exemple.test']);
    const r2 = ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g2', destinataires: ['c@exemple.test'], copie: [] }));
    assert.deepEqual(r2.copie, []);
    // Le devis est finalisé : le journal ne le défait pas (on rappelle l'outil avec l'ancienne adresse).
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r2.operationId, apercu: false }), /ne se défait pas|figé|finalis/i);
    assert.deepEqual(s.doc('devis_devis', 'g2').destinataires, ['c@exemple.test']);
    ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g3', destinataires: ['z@exemple.test'] }));
    assert.deepEqual(s.doc('devis_devis', 'g3').destinataires, ['z@exemple.test']);
    assert.equal(s.doc('devis_devis', 'g3').statut, 'envoye');
  });

  test('7 une copie déjà enregistrée n’est pas revalidée quand on ne la change pas (accent, forme objet) ; un brouillon à copie douteuse reçoit le message du brouillon', async () => {
    const s = await demarrer({ devis: [sansAdresse('h1', 'en_attente_envoi', { copie: ['josé@exemple.test', { email: 'o@exemple.test' }] }), devisEnregistre('h2', { destinataires: [], copie: ['pas une adresse'] })] });
    const r = ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'h1', destinataires: ['client@exemple.test'] }));
    assert.deepEqual(r.copie, ['josé@exemple.test', 'o@exemple.test']);
    refuse(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'h2', destinataires: ['client@exemple.test'] }), /brouillon/);
  });

  test('7 refus, rien n’est écrit : brouillon de devis, signé, refusé, remplacé, adresse invalide, aucune adresse, devis inconnu, profil lecteur', async () => {
    const s = await demarrer({ devis: [devisEnregistre('b1', { destinataires: [] }), sansAdresse('g4', 'accepte'), sansAdresse('g5', 'refuse'), sansAdresse('g6', 'remplace'), sansAdresse('g7')] });
    for (const id of ['b1', 'g4', 'g5', 'g6']) {
      refuse(await s.appeler('biblio', 'modifier_destinataires_devis', { id, destinataires: ['client@exemple.test'] }));
      assert.deepEqual(s.doc('devis_devis', id).destinataires, [], id);
    }
    for (const destinataires of [['pas une adresse'], ['a@b'], ['x@exemple.test\nBcc: y@exemple.test'], []]) refuse(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g7', destinataires }));
    refuse(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'introuvable', destinataires: ['client@exemple.test'] }));
    refuse(await s.appeler('lecteur', 'modifier_destinataires_devis', { id: 'g7', destinataires: ['client@exemple.test'] }));
    assert.deepEqual(s.doc('devis_devis', 'g7').destinataires, []);
    assert.equal(s.collections.crm_audit.filter((l) => l.outil === 'devisModifierDestinataires').length, 0);
  });

  test('7 chez un client : même outil, dans l’espace du client', async () => {
    const s = await demarrer({ client: 'demo', devis: [sansAdresse('g8')] });
    ok(await s.appeler('biblio', 'modifier_destinataires_devis', { id: 'g8', destinataires: ['client@exemple.test'] }));
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'g8' }));
    assert.deepEqual(lu.destinataires ?? lu.devis?.destinataires, ['client@exemple.test']);
  });

  test('7 l’outil porte la règle, ne demande pas d’inventer l’adresse, n’est pas en lecture seule, et rien dans l’outil n’envoie', () => {
    const o = OUTILS.find((x) => x.nom === 'modifier_destinataires_devis');
    assert.ok(o.description.includes(GARANTIE_PAS_D_ENVOI));
    assert.match(o.description, /n'en invente jamais/);
    assert.equal(annotationsDe(o).readOnlyHint, false);
  });

  test('7 l’écran : une seule fenêtre à quatre champs, aucune écriture dans le devis, la demande part par le serveur avec seulement les champs changés', () => {
    const ecran = readFileSync(join(racine, 'js/modules/devis/email-preparer-ecran.js'), 'utf8');
    assert.match(ecran, /D\.preparerEmailDevis\(devisId, P\.saisieModifiee\(depart, etat\)\)/);
    assert.ok(!/D\.modifierDestinataires/.test(ecran));
    assert.match(ecran, /P\.ajouterAdresse\(/);
  });
});

describe('5 aucune portée ni appel d’envoi Gmail dans le code du serveur ni des outils', () => {
  // Dossiers du code qui tourne (serveur de Jérôme, serveur des clients, navigateur, scripts). Les copies générées (partage/, serveur/) et node_modules sont ignorées.
  const DOSSIERS = ['functions/src', 'functions-plateforme/src', 'js', 'scripts', 'outils'];
  const IGNORES = new Set(['node_modules', 'partage', 'serveur', '.git']);
  const fichiers = (dossier) => {
    const sortie = [];
    let noms;
    try { noms = readdirSync(join(racine, dossier)); } catch { return sortie; }
    for (const nom of noms) {
      if (IGNORES.has(nom)) continue;
      const chemin = `${dossier}/${nom}`;
      const st = statSync(join(racine, chemin));
      if (st.isDirectory()) sortie.push(...fichiers(chemin));
      else if (/\.(js|mjs|cjs|json)$/.test(nom)) sortie.push(chemin);
    }
    return sortie;
  };
  // Portées OAuth qui permettent d'ENVOYER ou de modifier le courrier, adresses de l'API Gmail, et les noms des appels d'envoi.
  const ENVOI_GMAIL = /gmail\.send|gmail\.modify|gmail\.compose|auth\/gmail\.|mail\.google\.com\/?['"`]|gmail\.googleapis\.com|googleapis\.com\/gmail|users\/me\/(messages|drafts)|messages\.send|drafts\.send|\bsendMail\b|nodemailer|smtp(?:\.|:)|@sendgrid|mailgun/i;

  test('5 aucun fichier du serveur, des outils, du navigateur ni des scripts ne cite une portée ou une adresse d’envoi de courrier', () => {
    const trouves = [];
    for (const dossier of DOSSIERS) for (const f of fichiers(dossier)) if (ENVOI_GMAIL.test(readFileSync(join(racine, f), 'utf8'))) trouves.push(f);
    // Seule exception (28/11/2026, brief A4) : les robots GitHub envoient leur e-mail récapitulatif à Jérôme depuis la boîte de Charles, par SMTP.
    // Un seul fichier envoie (commun/courriel.js), un robot par fichier le charge (demo-vocal/robot.js ; conformite/robot.js, A63 du 30/11/2026), plus le paquet
    // des robots ; rien côté devis ni serveur.
    const ROBOTS = ['scripts/robots/commun/courriel.js', 'scripts/robots/demo-vocal/robot.js', 'scripts/robots/conformite/robot.js', 'scripts/robots/package-lock.json', 'scripts/robots/package.json'];
    // Seconde exception (12/12/2026, Trésorerie PR 9) : l'e-mail du lundi de la Trésorerie, envoyé par UN seul fichier, aux seules personnes autorisées à voir la trésorerie (voir le test dédié plus bas).
    // Le même fichier, et lui seul, sert aussi le rappel des Échéances (26/12/2026) et l'e-mail qu'une personne envoie par « Envoyer » à l'écran (27/12/2026, base/courriel-app.js) : la liste ne s'allonge pas.
    const TRESORERIE = ['functions/src/base/tresorerie-courriel-envoi.js'];
    assert.deepEqual(trouves.filter((f) => !ROBOTS.includes(f) && !TRESORERIE.includes(f)), [], `à vérifier : ${trouves.join(', ')}`);
    assert.ok(!/gmail/i.test(ROBOTS.slice(0, 3).map((f) => readFileSync(join(racine, f), 'utf8')).join('\n')), 'les robots n\'utilisent pas l\'API Gmail');
    assert.ok(!/googleapis/i.test(ROBOTS.slice(0, 2).map((f) => readFileSync(join(racine, f), 'utf8')).join('\n')));
    // Conditions de l'exception : un seul destinataire (Jérôme), aucune copie, expéditeur = boîte de Charles (réglage SMTP), signé Charles.
    const courriel = readFileSync(join(racine, 'scripts/robots/commun/courriel.js'), 'utf8');
    const appels = [...courriel.matchAll(/sendMail\(\{([\s\S]*?)\}\);/g)];
    assert.equal(appels.length, 1, 'un seul sendMail');
    const cles = [...appels[0][1].matchAll(/^\s*(\w+)\s*[:,]/gm)].map((m) => m[1]);
    assert.deepEqual(cles, ['from', 'to', 'subject', 'text', 'html', 'attachments']);
    for (const f of fichiers('scripts/robots')) assert.ok(!/\b(cc|bcc|replyTo|reply_to)\s*:/i.test(readFileSync(join(racine, f), 'utf8')), `${f} : copie ou réponse à`);
    for (const dossier of ['demo-vocal', 'conformite']) {
      const robot = readFileSync(join(racine, `scripts/robots/${dossier}/robot.js`), 'utf8');
      assert.equal((robot.match(/envoyerCourriel\(/g) || []).length, 1, `${dossier} : un seul envoi`);
      assert.match(robot, /envoyerCourriel\(\{[^}]*\ba: secrets\.RECAP_DESTINATAIRE\b/);
      assert.match(readFileSync(join(racine, `scripts/robots/${dossier}/rapport.js`), 'utf8'), /Charles, assistant personnel de Jérôme Chevalier/);
    }
  });

  test('5 e-mail du lundi de la Trésorerie, rappel des Échéances, e-mail envoyé depuis l\'écran : UN seul fichier envoie, un seul sendMail, sans copie cachée ni adresse de réponse, nodemailer chargé à l\'exécution', () => {
    const envoi = readFileSync(join(racine, 'functions/src/base/tresorerie-courriel-envoi.js'), 'utf8');
    const appels = [...envoi.matchAll(/sendMail\(\{([\s\S]*?)\}\);/g)];
    assert.equal(appels.length, 1, 'un seul sendMail');
    assert.equal((envoi.match(/\bsendMail\b/g) || []).length, 1, 'le mot n\'est écrit qu\'une fois, même en commentaire');
    assert.ok(!/\bbcc\b|replyTo|reply_to|\bsender\b|\bheaders\b|\benvelope\b/i.test(envoi), 'aucune copie cachée, aucune adresse de réponse, aucun en-tête libre');
    // Les seules clés de l'e-mail fabriqué, pour les trois usages : l'expéditeur vient du réglage lu dans le secret, jamais d'un argument.
    const cles = [...appels[0][1].matchAll(/^\s*(\w+)\s*[:,]/gm)].map((m) => m[1]);
    assert.deepEqual(cles, ['from', 'to', 'cc', 'subject', 'text', 'html', 'attachments', 'messageId']);
    assert.match(appels[0][1], /^\s*from: r\.de,$/m);
    // Le service de l'écran reçoit l'envoi par injection : il ne cite ni la bibliothèque, ni le protocole d'envoi suivi d'un point ou de deux-points.
    for (const f of ['functions/src/base/courriel-app.js', 'functions/src/base/courriel-usages.js', 'functions/src/base/courriel-usage-essai.js', 'functions/src/base/courriel-reglage.js']) {
      assert.ok(!ENVOI_GMAIL.test(readFileSync(join(racine, f), 'utf8')), `${f} : ne parle à aucun serveur d'envoi`);
    }
    assert.match(envoi, /import\('nodemailer'\)/);
    assert.ok(!/^import .*nodemailer/m.test(envoi), 'chargé à l\'exécution seulement');
    for (const f of fichiers('functions/src')) if (f !== 'functions/src/base/tresorerie-courriel-envoi.js') assert.ok(!/\bsendMail\b|nodemailer/i.test(readFileSync(join(racine, f), 'utf8')), `${f} : un seul fichier envoie`);
  });

  test('5 le seul POST vers n8n part de coeur/n8n-sortie.js et le corps est fixe : action, espace, devisId, demandeId (aucun contenu d’e-mail)', async () => {
    const source = readFileSync(join(racine, 'functions/src/coeur/n8n-sortie.js'), 'utf8');
    assert.match(source, /JSON\.stringify\(\{ action: ACTION_N8N, espace, devisId, demandeId \}\)/);
    assert.equal(await hoteN8nMaison(), HOTE_N8N, 'hôte accepté = celui de la fiche reglages_maison/maison');
  });

  test('5 les secrets lus pour la préparation sont ceux du brouillon (adresse du webhook et clé), aucun identifiant de messagerie', () => {
    const sortie = readFileSync(join(racine, 'functions/src/coeur/n8n-sortie.js'), 'utf8');
    assert.match(sortie, /N8N_DEVIS_EMAIL_URL/);
    assert.match(sortie, /N8N_DEVIS_EMAIL_SECRET/);
    assert.doesNotMatch(sortie, /\b(GMAIL|SMTP|MAIL_PASS)\w*/);
  });
});

describe('6 rejeu : devis finalisé -> PDF officiel -> brouillon d’e-mail, aucune voie d’envoi', () => {
  test('6 le scénario de l’essai du 29/10/2026 : le PDF officiel est trouvé (pas refait), le brouillon est demandé, le devis reste « Finalisé », et le SEUL appel sortant est la demande de brouillon à n8n', async () => {
    const appelsSortants = [];
    const fetchImpl = {
      secret: async (nom) => (nom.startsWith('N8N_DEVIS_EMAIL_URL') ? `https://${HOTE_N8N}/webhook/devis-email-essai` : 'cle-essai-longue-et-aleatoire'),
      fetch: async (url, options) => { appelsSortants.push({ url, options }); return { ok: true, status: 200 }; },
    };
    const s = await demarrer({ devis: [finalise('f1')], fetchImpl });
    const pdf = ok(await s.appeler('lecteur', 'obtenir_pdf_officiel_devis', { id: 'f1' }));
    assert.match(pdf.lien, /^https:\/\/stockage\.exemple\.test\//);
    assert.equal(pdf.lienApplication, `${adresseSite()}/#/devis/voir/f1`);
    const prep = ok(await s.appeler('biblio', 'preparer_email', { type: 'devis', id: 'f1' }));
    assert.equal(prep.envoye, false);
    assert.equal(appelsSortants.length, 1, 'une seule demande sortante');
    const [{ url, options }] = appelsSortants;
    assert.equal(new URL(url).hostname, HOTE_N8N);
    assert.equal(options.method, 'POST');
    assert.deepEqual(Object.keys(JSON.parse(options.body)).sort(), ['action', 'demandeId', 'devisId', 'espace']);
    assert.equal(JSON.parse(options.body).action, 'devis.preparerEmail');
    assert.doesNotMatch(options.body, /@|client@exemple|DEV-2026/, 'ni adresse e-mail, ni numéro, ni texte du message dans la demande');
    const d = s.doc('devis_devis', 'f1');
    assert.equal(d.statut, 'en_attente_envoi', 'toujours « Finalisé » : rien n’est parti');
    assert.equal(d.envois, undefined);
    assert.equal(d.envoyeLe, undefined);
    // La seule suite possible vient de l'humain : « Devis envoyé » + trace de l'origine.
    ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'marquer_envoye' }));
    const trace = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'f1', destinataires: EMAIL, origine: 'brouillon_logiciel' }));
    assert.equal(trace.dernierEnvoi.origine, 'brouillon_logiciel');
    assert.equal(appelsSortants.length, 1, 'enregistrer l’envoi n’appelle rien non plus');
  });
});
