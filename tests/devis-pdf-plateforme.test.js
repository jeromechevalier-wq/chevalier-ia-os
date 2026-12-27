// D (plateforme clients) : le PDF des devis chez un client (functions-plateforme/src/devis-pdf.js) : déclencheur `devisPdfAuto`, appels `devisPdf` et `devisPdfLien`.
// `db` est une FAUSSE base (seules les fiches de membre et du client sont lues), l'accès aux données est en MÉMOIRE, le convertisseur et Cloud Storage sont FAUX :
// aucun émulateur, aucun réseau, aucun vrai Chromium. node --test.
import './_fiche-essai.js'; // chantier 0 : fiche reglages_maison des essais (comptes d'avant), branchée en mémoire sur le serveur
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe } from 'node:test';
import { creerAccesMemoire, avecBase } from '../functions/src/coeur/donnees.js';
import * as S from '../functions/src/coeur/devis.js';
import { lienStablePdf, LOGO_OCTETS_MAX } from '../functions/src/devis/pdf-service.js';
import { nouveauDevis } from '../functions/partage/devis.js';
import { EMETTEUR_ESSAI, completerPourFinaliser } from './jeu-finalisation.js';

process.env.GCLOUD_PROJECT = 'chevalier-ia-app'; // chantier 0 : adresses et réserve déduites du projet ; ici celui de la plateforme (tout est en mémoire), pour prouver qu'elles ne changent pas
const { fabriquerPdfClient, lienPdfClient, creerDeclencheurPdfClient, baseLienPlateforme } = await import('../functions-plateforme/src/devis-pdf.js');
const { Refus } = await import('../functions-plateforme/src/appels.js');
const { appelDocument } = await import('../functions-plateforme/src/documents.js');

const ALICE = 'alice@exemple.test'; // éditrice chez a (module devis actif)
const LEA = 'lea@exemple.test'; // lectrice chez a
const BOB = 'bob@exemple.test'; // éditeur chez b (module devis actif)
const ZOE = 'zoe@exemple.test'; // éditrice chez c (module devis INACTIF)
const MAINTENANT = new Date('2026-10-26T10:00:00Z');
const PRIX_ACHAT = 137.42; // valeur distinctive : elle ne doit apparaître nulle part dans le document du client

const FICHES = {
  'marques/a': { actif: true },
  'marques/b': { actif: true },
  'marques/c': { actif: true },
  'clients/a': { modules: { affaires: true, devis: true } },
  'clients/b': { modules: { affaires: true, devis: true } },
  'clients/c': { modules: { affaires: true } },
  [`clients/a/membres/${ALICE}`]: { role: 'editeur' },
  [`clients/a/membres/${LEA}`]: { role: 'lecteur' },
  [`clients/b/membres/${BOB}`]: { role: 'editeur' },
  [`clients/c/membres/${ZOE}`]: { role: 'editeur' },
};
/** Fausse base : compte les lectures de fiches (le déclencheur n'en fait aucune pour une simple modification de brouillon). */
function fauxDb() {
  const lectures = [];
  return { lectures, doc: (chemin) => ({ get: async () => { lectures.push(chemin); const f = FICHES[chemin]; return { exists: Boolean(f), get: (champ) => f?.[champ] }; } }) };
}
const auth = (email, verifie = true) => ({ uid: `uid-${email}`, token: { email, email_verified: verifie } });

async function monde({ finaliser = ['a', 'b'] } = {}) {
  const collections = {};
  for (const c of ['a', 'b', 'c']) {
    Object.assign(collections, {
      [`clients/${c}/devis_devis`]: [], [`clients/${c}/devis_compteurs`]: [], [`clients/${c}/crm_audit`]: [], [`clients/${c}/crm_audit_avant`]: [],
      [`clients/${c}/devis_parametres`]: [{ id: 'reglages', regimeTva: 'assujetti', entreprise: { ...EMETTEUR_ESSAI, nom: `Entreprise ${c}` } }],
      [`clients/${c}/crm_organisations`]: [{ id: 'org1', nom: 'Société Cliente Essai' }], [`clients/${c}/crm_personnes`]: [], [`clients/${c}/crm_affaires`]: [{ id: 'aff1', titre: 'Rénovation Essai', urlDossier: 'https://drive.google.com/drive/folders/DOSSIER_ESSAI', documents: [] }],
      [`clients/${c}/crm_evenements`]: [],
    });
    const d = nouveauDevis({ destinataires: [{ email: 'client@exemple.test' }], affaireId: 'aff1', organisationId: 'org1', objet: 'Cuisine' }, { id: `d-${c}`, maintenant: MAINTENANT, auteur: ALICE }, { marge: 20, margeDevis: 20 });
    collections[`clients/${c}/devis_devis`].push(completerPourFinaliser({ ...d, objet: 'Cuisine', sections: [{ id: 's1', titre: 'Travaux', lignes: [{ id: 'l1', libelle: 'Pose', unite: 'u', quantite: 2, prixAchat: PRIX_ACHAT }] }] }));
  }
  const brut = creerAccesMemoire(collections);
  const creerDonnees = (client) => avecBase(brut, `clients/${client}`);
  for (const c of finaliser) await S.finaliser({ donnees: creerDonnees(c), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: `d-${c}` });
  return { collections, creerDonnees, devis: (c) => collections[`clients/${c}/devis_devis`][0] };
}

function faux({ echec = false } = {}) {
  const vus = { html: [], envois: [], signes: [], options: [] };
  const objets = new Map();
  return {
    vus, objets,
    convertir: async (html) => { vus.html.push(html); if (echec) throw new Error('PDF : le navigateur n\'a pas pu démarrer.'); return { pdf: Buffer.from('%PDF-1.4 faux'), sha256: 'a'.repeat(64) }; },
    stockage: {
      envoyer: async (chemin, pdf) => { vus.envois.push(chemin); objets.set(chemin, pdf); },
      existe: async (chemin) => objets.has(chemin),
      lienSigne: async (chemin, o) => { vus.signes.push(chemin); vus.options.push(o); return `https://stockage.exemple.test/signe?o=${encodeURIComponent(chemin)}&m=${o.minutes}`; },
    },
  };
}
const evenement = (client, devisId, avant, apres) => ({ params: { client, devisId }, data: { before: { data: () => avant }, after: { data: () => apres } } });
const FINALISE = { statut: 'en_attente_envoi', pdf: null };
const declencheur = (m, f, db = fauxDb()) => creerDeclencheurPdfClient({ db, creerDonnees: m.creerDonnees, convertir: f.convertir, stockage: f.stockage, maintenant: () => MAINTENANT.getTime() });
const fabriquer = (m, f, email, donnees, extra = {}) => fabriquerPdfClient({ db: fauxDb(), auth: email === null ? null : auth(email, extra.verifie), donnees, convertir: f.convertir, stockage: extra.stockage === undefined ? f.stockage : extra.stockage, creerDonnees: m.creerDonnees, maintenant: () => MAINTENANT.getTime() });
const lire = (m, f, email, donnees, extra = {}) => lienPdfClient({ db: fauxDb(), auth: email === null ? null : auth(email), donnees, stockage: extra.stockage === undefined ? f.stockage : extra.stockage, creerDonnees: m.creerDonnees, maintenant: () => MAINTENANT.getTime() });
const refus = async (promesse, code) => assert.rejects(promesse, (e) => e instanceof Refus && (!code || e.code === code), `refus ${code ?? ''} attendu`);

describe('D1 déclencheur : fabrique chez un client dont le module devis est actif, ignore sinon', () => {
  test('D1 le passage brouillon -> finalisé chez a fabrique le PDF, rangé sous clients/a/devis/', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    const r = await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.deepEqual({ suite: r.suite, statut: r.statut }, { suite: 'traite', statut: 'ok' });
    assert.equal(f.vus.envois.length, 1);
    assert.match(f.vus.envois[0], /^clients\/a\/devis\//);
    assert.equal(m.devis('a').pdf.statut, 'ok');
    assert.match(m.devis('a').pdf.chemin, /^clients\/a\/devis\//);
  });
  test('15 le PDF fabriqué par le serveur imprime « Mon entreprise » enregistrée par l\'écran (reglages.entreprise) avec ses méthodes de paiement ; `emetteur` reste lu en repli', async () => {
    const m = await monde({ finaliser: [] });
    m.collections['clients/a/devis_parametres'][0] = { id: 'reglages', regimeTva: 'assujetti', entreprise: { ...EMETTEUR_ESSAI, nom: 'Entreprise Ecran', paiement: { modes: ['Carte bancaire', 'Virement'] } } };
    const f = faux();
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.equal(f.vus.html.length, 1);
    assert.match(f.vus.html[0], /Entreprise Ecran/);
    assert.match(f.vus.html[0], /<li>Carte bancaire<\/li><li>Virement<\/li>/);
    // Le devis peut choisir ses propres méthodes : elles passent avant celles de l'entreprise.
    m.devis('b').modesPaiement = ['Chèque'];
    const g = faux();
    await S.finaliser({ donnees: m.creerDonnees('b'), ctx: { acteur: BOB, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-b' });
    await declencheur(m, g)(evenement('b', 'd-b', { statut: 'brouillon' }, FINALISE));
    assert.match(g.vus.html[0], /Entreprise b/); // repli sur l'ancien nom `emetteur`
    assert.match(g.vus.html[0], /<li>Chèque<\/li>/);
  });
  test('2 chez un client, le PDF imprime la mention de TVA réduite seulement avec une ligne à 10 % ou 5,5 % (texte des réglages, sinon standard)', async () => {
    const fabrique = async (taux, reglage) => {
      const m = await monde({ finaliser: [] });
      if (taux !== undefined) m.devis('a').sections[0].lignes[0].tauxTva = taux;
      if (reglage !== undefined) m.collections['clients/a/devis_parametres'][0].mentionTvaReduite = reglage;
      const f = faux();
      await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
      await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
      return f.vus.html[0];
    };
    assert.ok(!(await fabrique(20)).includes('278-0 bis A'), 'ligne à 20 % : pas de mention');
    assert.ok((await fabrique(10)).includes('278-0 bis A'), 'ligne à 10 % : texte standard');
    assert.ok((await fabrique(5.5, '')).includes('278-0 bis A'), 'réglage vide : texte standard');
    const perso = await fabrique(10, 'Texte réduit de l’artisan');
    assert.ok(perso.includes('Texte réduit de l’artisan') && !perso.includes('278-0 bis A'));
  });
  test('Q10.5 chez un client : organisation + personne imprime « À l\'attention de » ; organisation seule, non', async () => {
    const m = await monde({ finaliser: [] });
    m.collections['clients/a/crm_personnes'].push({ id: 'p1', nom: 'Hélène d\'Estaing' });
    Object.assign(m.devis('a'), { personneId: 'p1' }); // organisation org1 déjà posée
    const f = faux();
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.match(f.vus.html[0].replace(/ /g, ' '), /<div class="nom">Société Cliente Essai<\/div><div>À l’attention de Hélène d&#39;Estaing<\/div>/);
    const g = faux();
    await S.finaliser({ donnees: m.creerDonnees('b'), ctx: { acteur: BOB, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-b' });
    await declencheur(m, g)(evenement('b', 'd-b', { statut: 'brouillon' }, FINALISE));
    assert.doesNotMatch(g.vus.html[0], /attention de/);
  });
  test('D1 un client sans le module devis est ignoré : rien fabriqué, rien écrit', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const r = await declencheur(m, f)(evenement('c', 'd-c', { statut: 'brouillon' }, FINALISE));
    assert.equal(r.suite, 'ignore');
    assert.equal(f.vus.envois.length, 0);
    assert.equal(f.vus.html.length, 0);
    assert.equal(m.devis('c').pdf, undefined);
  });
  test('D1 un client inconnu ou un identifiant invalide est ignoré, sans erreur', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    for (const client of ['inconnu', 'interne', '../a', 'A', '', undefined, 42]) {
      const r = await declencheur(m, f)(evenement(client, 'd-a', { statut: 'brouillon' }, FINALISE));
      assert.equal(r.suite, 'ignore', String(client));
    }
    assert.equal(f.vus.envois.length, 0);
  });
  test('D1 une simple modification de brouillon ne lit même pas la fiche du client (ordre : passage d\'abord, fiche ensuite)', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const db = fauxDb();
    const g = declencheur(m, f, db);
    assert.equal((await g(evenement('a', 'd-a', { statut: 'brouillon' }, { statut: 'brouillon', objet: 'x' }))).suite, 'ignore');
    assert.equal((await g(evenement('a', 'd-a', FINALISE, { ...FINALISE, pdf: { statut: 'ok' } }))).suite, 'ignore');
    assert.deepEqual(db.lectures, []);
    await g(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.deepEqual(db.lectures, ['marques/a', 'clients/a']); // client actif ? puis ses modules
  });
});

describe('D2 cloisonnement : un client ne touche jamais le PDF d\'un autre', () => {
  test('D2 l\'éditrice de a ne peut ni fabriquer ni lire le PDF de b, même en connaissant son devis', async () => {
    const m = await monde();
    const f = faux();
    await refus(fabriquer(m, f, ALICE, { client: 'b', devisId: 'd-b' }), 'permission-denied');
    await refus(lire(m, f, ALICE, { client: 'b', devisId: 'd-b' }), 'permission-denied');
    assert.equal(f.vus.envois.length, 0);
    assert.equal(f.vus.signes.length, 0);
  });
  test('D2 un devis d\'un client n\'est pas visible depuis l\'espace d\'un autre (même identifiant, autre client : introuvable)', async () => {
    const m = await monde();
    const f = faux();
    await refus(fabriquer(m, f, BOB, { client: 'b', devisId: 'd-a' }), 'not-found');
    await refus(lire(m, f, BOB, { client: 'b', devisId: 'd-a' }), 'not-found');
  });
  test('D2 un chemin de PDF qui sort du dossier du client n\'est jamais signé', async () => {
    const m = await monde();
    const f = faux();
    const ok = await lire(m, f, ALICE, { client: 'a', devisId: 'd-a' }).catch(() => null);
    assert.equal(ok, null); // PDF pas encore fabriqué : « pas prêt »
    await fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' });
    const bon = await lire(m, f, ALICE, { client: 'a', devisId: 'd-a' });
    assert.match(f.vus.signes[0], /^clients\/a\/devis\//);
    assert.equal(bon.expireDans, 300);
    m.devis('a').pdf.chemin = 'clients/b/devis/aff1/d-b/autre.pdf'; // devis falsifié : pointe vers le dossier de b
    await refus(lire(m, f, ALICE, { client: 'a', devisId: 'd-a' }), 'permission-denied');
    m.devis('a').pdf.chemin = 'devis/aff1/d-a/racine.pdf'; // ni vers la racine (dossier de Jérôme)
    await refus(lire(m, f, ALICE, { client: 'a', devisId: 'd-a' }), 'permission-denied');
    assert.equal(f.vus.signes.length, 1);
  });
});

describe('D3 qui peut quoi', () => {
  test('D3 une éditrice fabrique et lit ; une lectrice lit mais ne fabrique pas', async () => {
    const m = await monde();
    const f = faux();
    const r = await fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' });
    assert.equal(r.statut, 'ok');
    const l = await lire(m, f, LEA, { client: 'a', devisId: 'd-a' });
    assert.match(l.url, /^https:\/\/stockage\.exemple\.test\//);
    assert.equal(l.expireDans, 300);
    await refus(fabriquer(m, f, LEA, { client: 'a', devisId: 'd-a' }), 'permission-denied');
    await refus(fabriquer(m, f, LEA, { client: 'a', devisId: 'd-a', brouillon: true }), 'permission-denied');
  });
  test('D3 un non-membre, un compte non vérifié, un espace sans devis, un client invalide : refus, tous avec le même message neutre', async () => {
    const m = await monde();
    const f = faux();
    const messages = new Set();
    const noter = async (p) => { try { await p; assert.fail('refus attendu'); } catch (e) { assert.ok(e instanceof Refus); messages.add(`${e.code}|${e.message}`); } };
    await noter(fabriquer(m, f, 'inconnu@exemple.test', { client: 'a', devisId: 'd-a' }));
    await noter(lire(m, f, 'inconnu@exemple.test', { client: 'a', devisId: 'd-a' }));
    await noter(fabriquer(m, f, ZOE, { client: 'c', devisId: 'd-c' })); // module devis inactif
    await noter(lire(m, f, ZOE, { client: 'c', devisId: 'd-c' }));
    await noter(fabriquer(m, f, ALICE, { client: 'inexistant', devisId: 'x' }));
    await noter(fabriquer(m, f, ALICE, { client: 'interne', devisId: 'x' }));
    assert.deepEqual([...messages], ['permission-denied|Action non autorisée.']);
    await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' }, { verifie: false }), 'unauthenticated');
    await refus(fabriquer(m, f, null, { client: 'a', devisId: 'd-a' }), 'unauthenticated');
    await refus(fabriquer(m, f, ALICE, { client: '../a', devisId: 'd-a' }), 'invalid-argument');
    assert.equal(f.vus.envois.length, 0);
  });
  test('D3 demande invalide (identifiant manquant, avec « / », trop long, brouillon non booléen) et « PDF non configuré »', async () => {
    const m = await monde();
    const f = faux();
    for (const devisId of [undefined, '', 'a/b', 'x'.repeat(201), 12]) await refus(fabriquer(m, f, ALICE, { client: 'a', devisId }), 'invalid-argument');
    await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a', brouillon: 'oui' }), 'invalid-argument');
    await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' }, { stockage: null }), 'failed-precondition');
    await refus(lire(m, f, ALICE, { client: 'a', devisId: 'd-a' }, { stockage: null }), 'failed-precondition');
  });
  test('D3 (5) telecharger : passé à lienSigne chez les clients ; type invalide refusé (lien et fabrication) ; chemin hors du client refusé', async () => {
    const m = await monde();
    const f = faux();
    await fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' });
    await lire(m, f, ALICE, { client: 'a', devisId: 'd-a' });
    await lire(m, f, ALICE, { client: 'a', devisId: 'd-a', telecharger: true });
    assert.deepEqual(f.vus.options.map((o) => o.telecharger), [false, true]);
    for (const telecharger of ['oui', 1, null]) {
      await refus(lire(m, f, ALICE, { client: 'a', devisId: 'd-a', telecharger }), 'invalid-argument');
      await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a', telecharger }), 'invalid-argument');
    }
    assert.equal(f.vus.signes.length, 2);
    m.devis('a').pdf.chemin = 'clients/b/devis/aff1/d-b/autre.pdf';
    await refus(lire(m, f, ALICE, { client: 'a', devisId: 'd-a', telecharger: true }), 'permission-denied');
    assert.equal(f.vus.signes.length, 2);
  });
  test('D3 PDF brouillon à la demande : filigrane, nom fixe sous clients/a/, lien signé ; refusé pour un devis finalisé', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const r = await fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a', brouillon: true });
    assert.equal(r.statut, 'ok');
    assert.equal(r.lien, 'https://chevalier-ia-app.web.app/#/espace/a/devis/pdf/d-a/brouillon');
    assert.match(f.vus.envois[0], /^clients\/a\/devis\/aff1\/d-a\/brouillon\.pdf$/);
    const l = await lire(m, f, LEA, { client: 'a', devisId: 'd-a', brouillon: true });
    assert.match(decodeURIComponent(l.url), /clients\/a\/devis\/aff1\/d-a\/brouillon\.pdf/);
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a', brouillon: true }), 'failed-precondition');
  });
});

describe('D4 le document du client ne montre jamais prix d\'achat ni marge', () => {
  test('D4 ni le prix d\'achat, ni « marge », ni coefficient dans le HTML envoyé à Chromium', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    await fabriquer(m, f, BOB, { client: 'b', devisId: 'd-b', brouillon: true }); // le devis de b est encore un brouillon
    assert.equal(f.vus.html.length, 2);
    for (const html of f.vus.html) {
      assert.doesNotMatch(html, /137[.,]42/);
      assert.doesNotMatch(html, /prixAchat|prix d'achat|prix d’achat/i);
      assert.doesNotMatch(html, /marge|coefficient/i);
      assert.match(html, /Cuisine/);
    }
  });
});

describe('D5 un échec de fabrication ne touche jamais le devis', () => {
  test('D5 le déclencheur ne lève pas : pdf.statut = echec, le devis reste finalisé', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux({ echec: true });
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    const statutAvant = m.devis('a').statut;
    const r = await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.equal(r.suite, 'traite');
    assert.equal(m.devis('a').pdf.statut, 'echec');
    assert.ok(m.devis('a').pdf.message);
    assert.equal(m.devis('a').statut, statutAvant);
    assert.notEqual(m.devis('a').statut, 'brouillon');
    assert.equal(f.vus.envois.length, 0);
  });
  test('D5 même si la lecture de la fiche échoue : jamais d\'exception', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const db = { doc: () => ({ get: async () => { throw new Error('base indisponible'); } }) };
    const r = await creerDeclencheurPdfClient({ db, creerDonnees: m.creerDonnees, convertir: f.convertir, stockage: f.stockage })(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    assert.equal(r.suite, 'erreur');
  });
  test('D5 à la demande, l\'échec est un refus lisible (« internal »), le devis reste finalisé', async () => {
    const m = await monde();
    const f = faux({ echec: true });
    await refus(fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a' }), 'internal');
    assert.equal(m.devis('a').pdf.statut, 'echec');
    assert.notEqual(m.devis('a').statut, 'brouillon');
  });
});

describe('D6 adresse stable du PDF par client', () => {
  test('D6 lien = https://chevalier-ia-app.web.app/#/espace/a/devis/pdf/d1 (le hash porte le client), jamais …/espace/<client>/#/…', () => {
    const BASE_LIEN_PLATEFORME = baseLienPlateforme(); // chantier 0 : déduite du projet (ici celui de la plateforme)
    assert.equal(BASE_LIEN_PLATEFORME, 'https://chevalier-ia-app.web.app');
    assert.equal(lienStablePdf(BASE_LIEN_PLATEFORME, 'd1', false, 'espace/a'), 'https://chevalier-ia-app.web.app/#/espace/a/devis/pdf/d1');
    assert.equal(lienStablePdf(`${BASE_LIEN_PLATEFORME}/`, 'd1', true, 'espace/b'), 'https://chevalier-ia-app.web.app/#/espace/b/devis/pdf/d1/brouillon');
  });
  test('D6 chez Jérôme, le lien est strictement inchangé (sans préfixe)', () => {
    assert.equal(lienStablePdf('https://chevalier-ia-os.web.app', 'd1'), 'https://chevalier-ia-os.web.app/#/devis/pdf/d1');
    assert.equal(lienStablePdf('https://chevalier-ia-os.web.app/', 'd1', true), 'https://chevalier-ia-os.web.app/#/devis/pdf/d1/brouillon');
    assert.equal(lienStablePdf('https://chevalier-ia-os.web.app', 'd1', false, ''), 'https://chevalier-ia-os.web.app/#/devis/pdf/d1');
  });
  test('D6 chez les clients : PDF ok sur le devis, lien rendu au bon client, l\'affaire (et les documents déjà présents) strictement inchangée, aucun « Document joint »', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    m.collections['clients/a/crm_affaires'][0].documents.push({ libelle: 'Ancien devis.pdf', url: 'https://chevalier-ia-app.web.app/#/espace/a/devis/pdf/d-a' });
    await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
    await S.finaliser({ donnees: m.creerDonnees('b'), ctx: { acteur: BOB, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-b' });
    const avant = { a: structuredClone(m.collections['clients/a/crm_affaires'][0]), b: structuredClone(m.collections['clients/b/crm_affaires'][0]) };
    await declencheur(m, f)(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
    const ra = await fabriquer(m, f, BOB, { client: 'b', devisId: 'd-b' });
    assert.equal(ra.statut, 'ok');
    assert.equal(ra.lien, 'https://chevalier-ia-app.web.app/#/espace/b/devis/pdf/d-b');
    assert.deepEqual(Object.keys(ra).filter((k) => !['statut', 'lien', 'nom'].includes(k)), []);
    assert.equal(m.devis('a').pdf.statut, 'ok');
    assert.equal(m.devis('b').pdf.statut, 'ok');
    assert.match(m.devis('a').pdf.chemin, /^clients\/a\/devis\//);
    assert.match(m.devis('b').pdf.chemin, /^clients\/b\/devis\//);
    assert.deepEqual(m.collections['clients/a/crm_affaires'][0], avant.a);
    assert.deepEqual(m.collections['clients/b/crm_affaires'][0], avant.b);
    for (const c of ['a', 'b']) assert.ok(!m.collections[`clients/${c}/crm_evenements`].some((e) => e.type === 'document'));
  });
  test('D6 chez les clients : un PDF brouillon ne touche ni le champ pdf ni l\'affaire', async () => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const avantAffaire = structuredClone(m.collections['clients/a/crm_affaires'][0]);
    const avantDevis = structuredClone(m.devis('a'));
    const r = await fabriquer(m, f, ALICE, { client: 'a', devisId: 'd-a', brouillon: true });
    assert.equal(r.statut, 'ok');
    assert.deepEqual(m.collections['clients/a/crm_affaires'][0], avantAffaire);
    assert.deepEqual(m.devis('a'), avantDevis);
  });
});

describe('D7 branchement (lecture du code) : comptes, options, copie, secrets', () => {
  const lireFichier = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const index = lireFichier('functions-plateforme/src/index.js');
  // Jusqu'à la porte des workflows (qui, elle, déclare le secret n8n et est vérifiée dans porte-plateforme.test.js).
  const section = index.slice(index.indexOf('PDF des devis chez les clients'), index.indexOf('La porte des workflows n8n des clients'));
  test('D7 index.js exporte devisPdf, devisPdfLien et devisPdfAuto, avec le compte dédié et les options attendues', () => {
    for (const nom of ['devisPdf', 'devisPdfLien', 'devisPdfAuto']) assert.match(index, new RegExp(`export const ${nom} = `));
    assert.match(section, /const COMPTE_PDF = compteDeService\('devis-pdf'\);/); // B1 : adresse complète dans le projet courant ; valeurs exactes de chevalier-ia-os / -app : maison-comptes-de-service.test.js
    assert.match(section, /document: 'clients\/\{client\}\/devis_devis\/\{devisId\}', region: REGION, memory: '2GiB', timeoutSeconds: 540, concurrency: 1, maxInstances: 2, retry: false, serviceAccount: COMPTE_PDF/);
    assert.match(section, /OPTIONS_PDF = \{ region: REGION, memory: '2GiB', timeoutSeconds: 120, concurrency: 1, maxInstances: 2, serviceAccount: COMPTE_PDF \}/);
    assert.match(index, /const bucketMarques = \(\) => reserveParDefaut\(\);/); // chantier 0 : la réserve par défaut du projet (chez la plateforme : chevalier-ia-app.firebasestorage.app)
    assert.doesNotMatch(section, /compute@developer|appspot\.gserviceaccount|chevalier-ia-os/);
  });
  test('D7 aucun secret déclaré pour le PDF (un secret absent ferait échouer le déploiement de toutes les fonctions)', () => {
    assert.doesNotMatch(section.replace(/\/\/.*$/gm, ''), /secrets\s*:|defineSecret/);
  });
  test('D7 devis-pdf.js n\'importe ni pdf-appel.js ni stockage-projet.js (comptes de Jérôme)', () => {
    const code = lireFichier('functions-plateforme/src/devis-pdf.js').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /pdf-appel|stockage-projet|devis-appel|veille/);
  });
  test('D7 la copie vers functions-plateforme/serveur/ est nominative (pas de dossier entier)', () => {
    const script = lireFichier('scripts/preparer-fonctions.js');
    assert.match(script, /\['pdf-service\.js', 'pdf-declencheur\.js', 'chromium\.js', 'stockage\.js'\]/);
    assert.doesNotMatch(script.replace(/\/\/.*$/gm, ''), /'devis'\]|pdf-appel\.js'|stockage-projet\.js'/);
  });
});

// ---------------------------------------------------------------- R : fichiers de l'onglet « Documents » chez un client (documentDeposer, documentLien, documentSupprimer)
describe('R plateforme : fichiers déposés, rôles et cloisonnement entre clients', () => {
  const PDF = Buffer.from('%PDF-1.4\n%%EOF');
  const b64 = (b) => Buffer.from(b).toString('base64');
  function mondeDocs() {
    const collections = {};
    for (const c of ['a', 'b', 'c']) {
      Object.assign(collections, {
        [`clients/${c}/crm_affaires`]: [{ id: 'aff1', titre: 'A' }], [`clients/${c}/documents_stockes`]: [], [`clients/${c}/crm_audit`]: [], [`clients/${c}/crm_audit_avant`]: [], [`clients/${c}/crm_parametres`]: [],
      });
    }
    const brut = creerAccesMemoire(collections);
    const objets = new Map();
    const signes = [];
    const stockage = {
      deposer: async (chemin, octets, type) => { objets.set(chemin, type); },
      supprimer: async (chemin) => { objets.delete(chemin); },
      lienSigne: async (chemin, o) => { signes.push({ chemin, ...o }); return 'https://stockage.exemple.test/signe'; },
    };
    const appel = (operation, email, donnees, extra = {}) => appelDocument({
      operation, db: fauxDb(), auth: auth(email), donnees, stockage, creerDonnees: (client) => avecBase(brut, `clients/${client}`), maintenant: () => MAINTENANT.getTime(), ...extra,
    });
    return { collections, objets, signes, appel };
  }
  const depot = { client: 'a', affaireId: 'aff1', nom: 'Plan.pdf', contenuBase64: b64(PDF), typeMime: 'application/pdf' };

  test('R7 un éditeur dépose sous clients/<client>/documents/… ; un lecteur, un non-membre, un autre client, un non vérifié sont refusés avec le refus neutre', async () => {
    const m = mondeDocs();
    const r = await m.appel('deposer', ALICE, depot);
    const fiche = m.collections['clients/a/documents_stockes'].find((f) => f.id === r.id);
    assert.match(fiche.chemin, /^clients\/a\/documents\/affaire\/aff1\/[0-9a-f-]{36}-Plan\.pdf$/);
    assert.equal(fiche.creePar, ALICE);
    assert.ok(m.collections['clients/a/crm_audit'].some((l) => l.outil === 'documentDeposer'));
    for (const [email, donnees] of [[LEA, depot], [BOB, depot], [ZOE, depot], ['inconnu@exemple.test', depot]]) {
      await assert.rejects(() => m.appel('deposer', email, donnees), (e) => e instanceof Refus && e.message === 'Action non autorisée.', email);
    }
    await assert.rejects(() => appelDocument({ operation: 'deposer', db: fauxDb(), auth: auth(ALICE, false), donnees: depot, stockage: m.stockage }), (e) => e.code === 'unauthenticated');
    await assert.rejects(() => m.appel('deposer', ALICE, { ...depot, client: 'interne' }), (e) => e.message === 'Action non autorisée.');
    await assert.rejects(() => m.appel('deposer', ALICE, { ...depot, client: '../b' }), (e) => e.code === 'invalid-argument');
    assert.equal(m.collections['clients/b/documents_stockes'].length, 0);
    assert.equal(m.objets.size, 1);
  });

  test('R8 lien : éditeurs ET lecteurs lisent ; un autre client non ; une fiche pointant hors de clients/<client>/documents/ n’est jamais signée', async () => {
    const m = mondeDocs();
    const r = await m.appel('deposer', ALICE, depot);
    const l1 = await m.appel('lien', LEA, { client: 'a', documentId: r.id });
    assert.equal(l1.expireDans, 300);
    assert.match(m.signes[0].chemin, /^clients\/a\/documents\//);
    await m.appel('lien', ALICE, { client: 'a', documentId: r.id });
    await assert.rejects(() => m.appel('lien', BOB, { client: 'a', documentId: r.id }), (e) => e.message === 'Action non autorisée.');
    // chez b, une fiche inscrite à la main avec le chemin de a : jamais signée
    m.collections['clients/b/documents_stockes'].push({ id: 'piege', cibleType: 'affaire', cibleId: 'aff1', nom: 'x.pdf', chemin: m.collections['clients/a/documents_stockes'][0].chemin, supprimeLe: null });
    await assert.rejects(() => m.appel('lien', BOB, { client: 'b', documentId: 'piege' }), (e) => e.code === 'invalid-argument');
    await assert.rejects(() => m.appel('lien', BOB, { client: 'b', documentId: r.id }), (e) => e.code === 'not-found');
    assert.equal(m.signes.length, 2);
    // 7 parité : un texte est signé avec son charset
    const t = await m.appel('deposer', ALICE, { ...depot, nom: 'n.txt', typeMime: 'text/plain', contenuBase64: Buffer.from('dépôt', 'utf8').toString('base64') });
    await m.appel('lien', ALICE, { client: 'a', documentId: t.id });
    assert.equal(m.signes.at(-1).typeMime, 'text/plain; charset=utf-8');
  });

  test('R9 suppression : éditeurs seulement (un lecteur est refusé), corbeille logique, journal', async () => {
    const m = mondeDocs();
    const r = await m.appel('deposer', ALICE, depot);
    await assert.rejects(() => m.appel('supprimer', LEA, { client: 'a', documentId: r.id }), (e) => e.message === 'Action non autorisée.');
    assert.equal(m.collections['clients/a/documents_stockes'][0].supprimeLe, null);
    await m.appel('supprimer', ALICE, { client: 'a', documentId: r.id });
    assert.ok(m.collections['clients/a/documents_stockes'][0].supprimeLe);
    assert.equal(m.objets.size, 1);
    assert.ok(m.collections['clients/a/crm_audit'].some((l) => l.outil === 'documentSupprimer'));
  });

  test('R9b renommer : éditeurs seulement (lecteur, non-membre, autre client refusés), seule la fiche de CE client change, journal chez ce client', async () => {
    const m = mondeDocs();
    const r = await m.appel('deposer', ALICE, depot);
    for (const email of [LEA, BOB, ZOE, 'inconnu@exemple.test']) {
      await assert.rejects(() => m.appel('renommer', email, { client: 'a', documentId: r.id, nom: 'Nouveau.pdf' }), (e) => e instanceof Refus && e.message === 'Action non autorisée.', email);
    }
    assert.equal(m.collections['clients/a/documents_stockes'][0].nom, 'Plan.pdf');
    const ok = await m.appel('renommer', ALICE, { client: 'a', documentId: r.id, nom: 'Plan de masse.pdf' });
    assert.equal(ok.nom, 'Plan de masse.pdf');
    assert.equal(m.collections['clients/a/documents_stockes'][0].nom, 'Plan de masse.pdf');
    assert.ok(m.collections['clients/a/crm_audit'].some((l) => l.outil === 'documentRenommer'));
    await assert.rejects(() => m.appel('renommer', ALICE, { client: 'a', documentId: r.id, nom: 'Plan.png' }), (e) => e.code === 'invalid-argument');
    await assert.rejects(() => m.appel('renommer', BOB, { client: 'b', documentId: r.id, nom: 'x.pdf' }), (e) => e.code === 'not-found');
    assert.equal(m.collections['clients/b/documents_stockes'].length, 0);
  });

  test('R10 le dépôt exige un module Affaires ou Projets actif ; erreurs métier traduites en refus lisibles', async () => {
    const m = mondeDocs();
    FICHES['clients/c'] = { modules: { devis: true } };
    try {
      await assert.rejects(() => m.appel('deposer', ZOE, { ...depot, client: 'c' }), (e) => e.message === 'Action non autorisée.');
    } finally { FICHES['clients/c'] = { modules: { affaires: true } }; }
    await assert.rejects(() => m.appel('deposer', ALICE, { ...depot, nom: 'virus.exe' }), (e) => e instanceof Refus && e.code === 'invalid-argument' && /exe/.test(e.message));
    await assert.rejects(() => m.appel('deposer', ALICE, { ...depot, affaireId: 'inconnue' }), (e) => e.code === 'not-found');
    assert.equal(m.objets.size, 0);
  });
});

// ---------------------------------------------------------------- 3 Logo de l'espace dans le PDF (09/11/2026)
describe('3 logo de l’espace : le serveur le lit lui-même dans le stockage (jamais par l’adresse de la fiche)', () => {
  const BUCKET = 'bucket-essai.firebasestorage.app';
  const adresse = (chemin) => `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(chemin)}?alt=media`;
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 9)]);
  const avecLogo = async (logo, lireOctets) => {
    const m = await monde({ finaliser: [] });
    const f = faux();
    const lus = [];
    f.stockage.lire = async (chemin) => { lus.push(chemin); if (lireOctets instanceof Error) throw lireOctets; return lireOctets; };
    FICHES['marques/a'] = { actif: true, logo }; // le logo de l'espace vit dans la fiche de MARQUE (marques/<client>), comme l'écrit espace.js
    const brouillon = (extra = {}) => fabriquerPdfClient({ ...extra, db: fauxDb(), auth: auth(ALICE), donnees: { client: 'a', devisId: 'd-a', brouillon: true }, convertir: f.convertir, stockage: f.stockage, nomBucket: BUCKET, creerDonnees: m.creerDonnees, maintenant: () => MAINTENANT.getTime() });
    return { m, f, lus, brouillon };
  };
  const retirer = () => { FICHES['marques/a'] = { actif: true }; }; // client toujours actif, sans logo

  test('3 chez un client, le logo de l’espace est lu par son chemin marques/<client>/… et mis dans le PDF en data:image (écran = même document)', async () => {
    const { f, lus, brouillon } = await avecLogo(adresse('marques/a/logo-1700000000000.png'), PNG);
    try {
      const r = await brouillon();
      assert.equal(r.statut, 'ok');
      assert.equal(r.avertissement, undefined);
      assert.deepEqual(lus, ['marques/a/logo-1700000000000.png']);
      assert.match(f.vus.html[0], /<img class="logo-devis" src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="">/);
      assert.ok(!f.vus.html[0].includes('firebasestorage'), 'l’adresse https de la fiche n’est jamais écrite dans le document');
    } finally { retirer(); }
  });
  test('3 SSRF : une adresse hors de CE bucket, d’un autre client, avec « .. » ou sans https n’est jamais lue ; le PDF se fait sans logo, sans avertissement', async () => {
    for (const logo of ['https://evil.example/x.png', adresse('marques/b/logo-1.png'), adresse('marques/a/../b/logo.png'), `https://firebasestorage.googleapis.com/v0/b/autre-bucket/o/${encodeURIComponent('marques/a/l.png')}?alt=media`, 'http://169.254.169.254/latest', 'data:image/png;base64,AAAA', 42, null]) {
      const { f, lus, brouillon } = await avecLogo(logo, PNG);
      try {
        const r = await brouillon();
        assert.equal(r.statut, 'ok', String(logo));
        assert.deepEqual(lus, [], String(logo));
        assert.ok(!f.vus.html[0].includes('<img'), String(logo));
        assert.equal(r.avertissement, undefined, String(logo));
      } finally { retirer(); }
    }
  });
  test('3 logo trop lourd (> 2 Mo) : le PDF est fait SANS logo et la réponse porte un message clair (jamais un échec)', async () => {
    const { f, brouillon } = await avecLogo(adresse('marques/a/logo-1.png'), Buffer.concat([PNG, Buffer.alloc(LOGO_OCTETS_MAX)]));
    try {
      const r = await brouillon();
      assert.equal(r.statut, 'ok');
      assert.match(r.avertissement, /trop lourd.*sans logo/);
      assert.ok(!f.vus.html[0].includes('<img'));
    } finally { retirer(); }
  });
  test('3 logo d’un autre format (SVG) ou illisible (le stockage répond une erreur) : PDF sans logo + message, jamais d’échec', async () => {
    for (const [octets, motif] of [[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), /PNG, un JPG ou un WebP/], [new Error('Stockage : le fichier n\'a pas pu être lu.'), /n’a pas pu être lu/]]) {
      const { f, brouillon } = await avecLogo(adresse('marques/a/logo-1.png'), octets);
      try {
        const r = await brouillon();
        assert.equal(r.statut, 'ok');
        assert.match(r.avertissement, motif);
        assert.ok(!f.vus.html[0].includes('<img'));
      } finally { retirer(); }
    }
  });
  test('3 le PDF automatique (déclencheur à la finalisation) met aussi le logo de l’espace ; sans nom de bucket, pas de logo', async () => {
    for (const [nomBucket, attendu] of [[BUCKET, true], [null, false]]) {
      const { m, f } = await avecLogo(adresse('marques/a/logo-2.png'), PNG);
      try {
        await S.finaliser({ donnees: m.creerDonnees('a'), ctx: { acteur: ALICE, via: 'ecran', maintenant: MAINTENANT }, devisId: 'd-a' });
        await creerDeclencheurPdfClient({ db: fauxDb(), creerDonnees: m.creerDonnees, convertir: f.convertir, stockage: f.stockage, nomBucket, maintenant: () => MAINTENANT.getTime() })(evenement('a', 'd-a', { statut: 'brouillon' }, FINALISE));
        assert.equal(f.vus.html.length, 1);
        assert.equal(f.vus.html[0].includes('<img class="logo-devis" src="data:image/png;base64,'), attendu);
      } finally { retirer(); }
    }
  });
  test('3 chez Jérôme : aucun logo d’espace (décision prise seul) ; seul `emetteur.logo` en data:image est gardé, une adresse https est retirée', async () => {
    const { emetteurSansLogoExterne } = await import('../functions/src/devis/pdf-service.js');
    assert.equal(emetteurSansLogoExterne({ nom: 'A', logo: 'https://exemple.test/l.png' }).logo, undefined);
    assert.equal(emetteurSansLogoExterne({ nom: 'A', logo: 'data:image/png;base64,iVBORw0KGgo=' }).logo, 'data:image/png;base64,iVBORw0KGgo=');
    const appel = readFileSync(new URL('../functions/src/devis/pdf-appel.js', import.meta.url), 'utf8');
    assert.ok(!/lireLogo/.test(appel), 'pdf-appel.js (Jérôme) ne branche pas de logo d’espace');
    assert.match(readFileSync(new URL('../functions-plateforme/src/devis-pdf.js', import.meta.url), 'utf8'), /lireLogo: creerLireLogoEspace/);
    assert.match(readFileSync(new URL('../functions-plateforme/src/index.js', import.meta.url), 'utf8'), /nomBucket: bucketMarques\(\)/); // chantier 0 : la réserve par défaut du projet, lue à l'appel
  });
  test('M4 emetteurSansLogoExterne : une data: URL de plus de 1 500 000 caractères est retirée, le PDF se fait sans logo', async () => {
    const { emetteurSansLogoExterne, LOGO_TAILLE_MAX } = await import('../functions/src/devis/pdf-service.js');
    const prefixe = 'data:image/png;base64,';
    const pile = prefixe + 'A'.repeat(LOGO_TAILLE_MAX - prefixe.length);
    assert.equal(pile.length, 1_500_000);
    assert.equal(emetteurSansLogoExterne({ nom: 'A', logo: pile }).logo, pile, 'exactement au plafond : gardé');
    const trop = pile + 'A';
    assert.equal(trop.length, 1_500_001);
    const e = emetteurSansLogoExterne({ nom: 'A', logo: trop });
    assert.equal(e.logo, undefined);
    assert.equal(e.nom, 'A');
    // Le PDF : « Mon entreprise » avec un logo data: de 1 500 001 caractères → statut ok, aucune image.
    const m = await monde({ finaliser: [] });
    const f = faux();
    m.collections['clients/a/devis_parametres'][0] = { id: 'reglages', regimeTva: 'assujetti', entreprise: { ...EMETTEUR_ESSAI, nom: 'Entreprise Ecran', logo: trop } };
    const r = await fabriquerPdfClient({ db: fauxDb(), auth: auth(ALICE), donnees: { client: 'a', devisId: 'd-a', brouillon: true }, convertir: f.convertir, stockage: f.stockage, nomBucket: BUCKET, creerDonnees: m.creerDonnees, maintenant: () => MAINTENANT.getTime() });
    assert.equal(r.statut, 'ok');
    assert.ok(!f.vus.html[0].includes('<img class="logo-devis"'));
  });
  test('M4 un logo d’espace de la taille maximale acceptée par « Mon espace » (LOGO_OCTETS_MAX) passe dans le PDF, sans avertissement', async () => {
    const { f, brouillon } = await avecLogo(adresse('marques/a/logo-1.png'), Buffer.concat([PNG, Buffer.alloc(LOGO_OCTETS_MAX - PNG.length)]));
    try {
      const r = await brouillon();
      assert.equal(r.statut, 'ok');
      assert.equal(r.avertissement, undefined);
      assert.match(f.vus.html[0], /<img class="logo-devis" src="data:image\/png;base64,/);
    } finally { retirer(); }
  });
  test('3 trop lourd côté stockage (plus gros que le plafond) : message « trop lourd », PDF sans logo ; une lecture qui ne répond JAMAIS : « n’a pas pu être lu » au bout du délai, PDF sans logo, jamais un échec', async () => {
    // M1 : le VRAI `lire` de stockage.js (taille lue avant le téléchargement) lève l'erreur ; creerLireLogoEspace la traduit en « trop lourd ».
    const { creerStockage } = await import('../functions/src/devis/stockage.js');
    const bucket = { file: () => ({ getMetadata: async () => [{ size: 2 * 1024 * 1024 + 1 }], download: async () => { throw new Error('ne doit pas être téléchargé'); } }) };
    const vrai = creerStockage({ bucket });
    const a = await avecLogo(adresse('marques/a/logo-1.png'), PNG);
    a.f.stockage.lire = vrai.lire;
    try {
      const r = await a.brouillon();
      assert.equal(r.statut, 'ok');
      assert.match(r.avertissement, /trop lourd/);
      assert.ok(!a.f.vus.html[0].includes('<img class="logo-devis"'));
    } finally { retirer(); }
    const b = await avecLogo(adresse('marques/a/logo-1.png'), PNG);
    b.f.stockage.lire = () => new Promise(() => {}); // ne répond jamais
    try {
      const r = await b.brouillon({ delaiLogoMs: 40 });
      assert.equal(r.statut, 'ok');
      assert.match(r.avertissement, /n’a pas pu être lu/);
      assert.ok(!b.f.vus.html[0].includes('<img'));
    } finally { retirer(); }
  });
  test('3 pas de logo dans la fiche de marque : PDF sans logo et SANS message (le message n’existe que si un logo existait)', async () => {
    const { f, lus, brouillon } = await avecLogo(null, PNG);
    try {
      const r = await brouillon();
      assert.equal(r.statut, 'ok');
      assert.equal(r.avertissement, undefined);
      assert.deepEqual(lus, []);
      assert.ok(!f.vus.html[0].includes('<img'));
    } finally { retirer(); }
  });
  test('3 le PDF lit le MÊME document que « Mon espace » (marques/<client>) et le même plafond que l’envoi', async () => {
    const pdf = readFileSync(new URL('../functions-plateforme/src/devis-pdf.js', import.meta.url), 'utf8');
    const espace = readFileSync(new URL('../functions-plateforme/src/espace.js', import.meta.url), 'utf8');
    assert.match(pdf, /db\.doc\(`marques\/\$\{client\}`\)/);
    assert.match(espace, /db\.doc\(`marques\/\$\{client\}`\)/);
    assert.ok(!/db\.doc\(`clients\/\$\{client\}`\)\.get\(\)[\s\S]{0,120}\.get\('logo'\)/.test(pdf), 'le logo ne se lit jamais dans clients/<client>');
    const { OCTETS_LOGO } = await import('../functions-plateforme/src/espace.js');
    assert.equal(LOGO_OCTETS_MAX, OCTETS_LOGO, 'un logo accepté par « Mon espace » passe dans le PDF');
  });
});
