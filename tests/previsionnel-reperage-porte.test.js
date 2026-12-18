// Module Prévisionnel, PR 12 : l'action `previsionnel_reperer_document` par la porte (faux PostgreSQL en mémoire), de bout en bout : un vrai PDF fabriqué, la vraie lecture, les vrais droits. Données INVENTÉES, aucun réseau.
// Numéros = ceux du brief 12 : 12.1 bulletin, 12.2 balance, 12.9 scan, 12.10 excel inchangé, 12.11 droits et secret, 12.13 long.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel, ACTIONS_PREVISIONNEL } from '../functions/src/base/previsionnel-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { balancePdf } from './_previsionnel-balance-pdf.js';
import { pdfLibre } from './_previsionnel-reperage-pdf.js';
import { balance, HAUT } from './_previsionnel-balance.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const ADRESSE = 'personne@exemple.test';
const INTRUS = 'intrus@exemple.test';
const E = 100;
const F = fabriquerClasseur();
const b64 = (o) => Buffer.from(o).toString('base64');

function monter({ delaiReperageMs = undefined } = {}) {
  const base = fausseBase();
  const fichiers = new Map();
  const stockage = { async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); }, async lire(b, nom) { return fichiers.has(nom) ? { contenu: fichiers.get(nom), contentType: 'x' } : null; } };
  const journal = [];
  const secrets = [];
  const creerClient = () => ({ completer: async () => { throw new Error('aucun appel IA attendu'); } });
  const service = creerServicePrevisionnel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: [ADRESSE], comptesTitulaires: [], lireSecret: async (n) => { secrets.push(n); return 'cle-essai'; }, creerClient, creerClientBalance: creerClient, modele: 'm', modeleBalance: 'm', journal: (e) => journal.push(e), delaiReperageMs });
  const appeler = (action, demande = {}, email = ADRESSE) => service.executer({ voie: 'navigateur', email }, { ...demande, action });
  /** Remplace le contenu du PDF rangé (le dépôt a eu lieu avec un autre) : le repérage relit le fichier rangé. */
  const remplacerPdf = (octets) => { const cle = [...fichiers.keys()].filter((k) => /\.pdf$/i.test(k)).at(-1); assert.ok(cle, 'un PDF est rangé'); fichiers.set(cle, Buffer.from(octets)); };
  return { base, journal, secrets, appeler, remplacerPdf,
    fichier: () => appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(F.octets) }),
    deposer: (genre, octets, nom, mois = 1) => appeler('previsionnel_deposer_document', { genre, nom, contenu: b64(octets), annee: 2026, mois }),
    etat: (mois) => appeler('previsionnel_lire_etat', { annee: 2026, mois }) };
}
/** Un bulletin FICTIF : libellés et chiffres posés à des positions choisies (page de 595 × 842). */
const bulletinLibre = (brut = '2600.00', patronal = '880.00', { pages = 1, pageDuBrut = 0 } = {}) => pdfLibre(Array.from({ length: pages }, (_, p) => (p === pageDuBrut
  ? [{ x: 40, y: 780, t: 'PERIODE : 01/10/2026 AU 31/10/2026' }, { x: 40, y: 760, t: 'MATRICULE | 000099' }, { x: 40, y: 700, t: 'SALAIRE BRUT' }, { x: 300, y: 700, t: brut }, { x: 40, y: 680, t: 'TOTAL PATRONAL' }, { x: 300, y: 680, t: patronal }]
  : [{ x: 40, y: 780, t: `Page ${p + 1}` }])));
async function bulletinRelie(c, octets) {
  await c.fichier();
  const etat = await c.etat(10);
  const brut = etat.lignes.find((l) => l.libelle === 'Salarié 1').ligne_id, ch = etat.lignes.find((l) => l.libelle === 'Charge sociale 1').ligne_id;
  const d = await c.deposer('bulletin', octets, 'bulletin.pdf', 10);
  const q = (await c.etat(10)).questions.find((x) => x.type === 'matricule');
  await c.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut, ligne_charges_id: ch } });
  return { brut, ch, doc: d.document_id };
}
const reperer = (c, doc, ligne, mois, email) => c.appeler('previsionnel_reperer_document', { document_id: doc, ligne_id: ligne, mois }, email);
const rejette = async (promesse, statut, code) => {
  await assert.rejects(promesse, (e) => { assert.equal(e.statut, statut); assert.equal(e.code ?? e.message, code); return true; });
};

describe('PR 12 : la porte répond où est écrit le chiffre', () => {
  test('12.1 bulletin : brut et charges, une réponse de pure position (page à partir de 1, fractions), rien d\'écrit en base, aucune IA, aucun secret lu', async () => {
    const c = monter();
    const { brut, ch, doc } = await bulletinRelie(c, bulletinLibre());
    const avant = JSON.stringify((await c.appeler('previsionnel_exporter', {})).valeurs_lues);
    const r = await reperer(c, doc, brut, 10);
    assert.equal(r.statut, 'trouve');
    assert.equal(r.reperes.length, 1);
    const [x] = r.reperes;
    assert.deepEqual(Object.keys(x).sort(), ['h', 'l', 'page', 'role', 'x', 'y']);
    assert.equal(x.page, 1);
    assert.equal(x.role, 'brut');
    assert.ok(x.x > 0.45 && x.x < 0.55 && x.y > 0.14 && x.y < 0.2 && x.l > 0 && x.h > 0, JSON.stringify(x));
    const r2 = await reperer(c, doc, ch, 10);
    assert.equal(r2.statut, 'trouve');
    assert.equal(r2.reperes[0].role, 'charges');
    assert.ok(r2.reperes[0].y > x.y, 'les charges sont plus bas sur la page');
    assert.equal(JSON.stringify((await c.appeler('previsionnel_exporter', {})).valeurs_lues), avant, 'aucune écriture en base');
    assert.deepEqual(c.secrets, [], 'aucun secret lu');
  });

  test('12.13 un bulletin de 18 pages dont le brut est sur la dernière : le cadre est sur la page 18', async () => {
    const c = monter();
    const { brut, doc } = await bulletinRelie(c, bulletinLibre('2600.00', '880.00', { pages: 18, pageDuBrut: 17 }));
    const r = await reperer(c, doc, brut, 10);
    assert.equal(r.statut, 'trouve');
    assert.equal(r.reperes[0].page, 18);
  });

  test('12.13 un PDF de plus de 80 pages, ou trop long à lire (délai écourté) : « introuvable », jamais d\'erreur', async () => {
    const trop = monter();
    const t = await bulletinRelie(trop, bulletinLibre());
    trop.remplacerPdf(bulletinLibre('2600.00', '880.00', { pages: 81, pageDuBrut: 80 }));
    assert.deepEqual(await reperer(trop, t.doc, t.brut, 10), { statut: 'introuvable', reperes: [] }, 'plus de 80 pages : on ne lit pas');
    const lent = monter({ delaiReperageMs: 1 });
    const l = await bulletinRelie(lent, bulletinLibre());
    lent.remplacerPdf(bulletinLibre('2600.00', '880.00', { pages: 60, pageDuBrut: 59 }));
    assert.deepEqual(await reperer(lent, l.doc, l.brut, 10), { statut: 'introuvable', reperes: [] });
  });

  test('12.9 un bulletin scanné (aucun texte) : statut « scan », aucun cadre', async () => {
    const c = monter();
    const { brut, doc } = await bulletinRelie(c, bulletinLibre());
    c.remplacerPdf(pdfLibre([[]]));   // le document rangé n'a plus aucun texte : un scan
    assert.deepEqual(await reperer(c, doc, brut, 10), { statut: 'scan', reperes: [] });
  });

  test('12.11 droits : un compte sans droit est refusé AVANT la base ; un document sans rapport avec la case est « document_introuvable »', async () => {
    const c = monter();
    const { brut, doc } = await bulletinRelie(c, bulletinLibre());
    const ouvertures = c.base.ouvertures?.() ?? 0;
    await rejette(reperer(c, doc, brut, 10, INTRUS), 403, 'previsionnel_droit_refuse');
    assert.equal(c.base.ouvertures?.() ?? 0, ouvertures, 'la base n\'a pas été ouverte pour un intrus');
    await rejette(reperer(c, '11111111-1111-4111-8111-111111111111', brut, 10), 404, 'document_introuvable');
    await rejette(c.appeler('previsionnel_reperer_document', { document_id: doc, ligne_id: brut, mois: 'x' }), 400, 'demande_invalide');
    await rejette(c.appeler('previsionnel_reperer_document', { document_id: doc, ligne_id: brut }), 400, 'demande_invalide');
    // une autre ligne que celle du document : la valeur lue de la case ne vient pas de ce document
    const autre = (await c.etat(10)).lignes.find((l) => l.libelle === 'Salarié 2');
    await rejette(reperer(c, doc, autre.ligne_id, 10), 404, 'document_introuvable');
  });

  test('12.11 la réponse et le journal ne portent aucun texte du PDF', async () => {
    const c = monter();
    const { brut, doc } = await bulletinRelie(c, bulletinLibre());
    const r = await reperer(c, doc, brut, 10);
    const tout = JSON.stringify([r, c.journal]);
    for (const mot of ['SALAIRE', 'MATRICULE', '000099', 'PERIODE', '2600']) assert.ok(!tout.includes(mot), `« ${mot} » ne doit pas sortir`);
  });

  test('l\'action est déclarée (droits et voies : boucles de tests/_previsionnel-scenarios.js)', () => {
    assert.ok(ACTIONS_PREVISIONNEL.includes('previsionnel_reperer_document'));
  });
});

describe('PR 12 : la porte répond où est écrit le chiffre d\'une balance', () => {
  const LIGNES = [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]];
  const janvier = () => balancePdf({ lignes: LIGNES, tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: 'du 01/01/2026 au 31/01/2026' }).octets;

  test('12.2 balance PDF : le débit du compte de charges et le crédit du compte de produits sont cadrés, chacun sur sa colonne ; le solde non imprimé n\'a pas de cadre', async () => {
    const c = monter();
    await c.fichier();
    const d = await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    const e = await c.etat(1);
    const charge = e.lignes.find((l) => l.compte === '601000'), produit = e.lignes.find((l) => l.compte === '700000');
    const rc = await reperer(c, d.document_id, charge.ligne_id, 1);
    assert.equal(rc.statut, 'trouve');
    assert.deepEqual(rc.reperes.map((x) => x.role), ['debit', 'credit'], 'les deux cellules imprimées du compte (le solde n\'est pas imprimé)');
    const rp = await reperer(c, d.document_id, produit.ligne_id, 1);
    assert.equal(rp.statut, 'trouve');
    assert.deepEqual(rp.reperes.map((x) => x.role), ['debit', 'credit']);
    assert.ok(rc.reperes[1].x > rc.reperes[0].x, 'le crédit est à droite du débit');
    assert.ok(rc.reperes.every((x) => x.page >= 1));
  });

  const fevrier = () => balancePdf({ lignes: [['601000', 'Achats 1', 3400 * E, 200 * E], ['700000', 'Produit 1', 150 * E, 9000 * E]], tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: 'du 01/01/2026 au 28/02/2026' }).octets;

  test('12.2 le document du mois d\'avant (celui dont dépend la case) est accepté : cadres débit et crédit', async () => {
    const c = monter();
    await c.fichier();
    const jan = await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    await c.deposer('balance', fevrier(), 'balance-fevrier.pdf', 2);
    const produit = (await c.etat(2)).lignes.find((l) => l.compte === '700000');
    const r = await reperer(c, jan.document_id, produit.ligne_id, 2);
    assert.equal(r.statut, 'trouve');
    assert.deepEqual(r.reperes.map((x) => x.role), ['debit', 'credit']);
  });

  test('12.2 une valeur corrigée à la main : le repérage vise toujours la valeur LUE (cadres rendus comme avant)', async () => {
    const c = monter();
    await c.fichier();
    await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    const fev = await c.deposer('balance', fevrier(), 'balance-fevrier.pdf', 2);
    const produit = (await c.etat(2)).lignes.find((l) => l.compte === '700000');
    const avant = await reperer(c, fev.document_id, produit.ligne_id, 2);
    await c.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 2, montant: 123400, ancienne_vue: produit.cases[2].valeur });
    const o = await c.appeler('previsionnel_lire_origine_case', { ligne_id: produit.ligne_id, mois: 2 });
    assert.equal(o.corrigee, true);
    assert.deepEqual(await reperer(c, fev.document_id, produit.ligne_id, 2), avant);
    assert.equal(avant.statut, 'trouve');
  });

  test('12.10 une balance Excel : « introuvable » sans cadre, le tableau des comptes reste la seule vue', async () => {
    const c = monter();
    await c.fichier();
    const x = balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]] });
    const d = await c.deposer('balance', x, 'balance-janvier.xlsx', 1);
    const produit = (await c.etat(1)).lignes.find((l) => l.compte === '700000');
    assert.deepEqual(await reperer(c, d.document_id, produit.ligne_id, 1), { statut: 'introuvable', reperes: [] });
  });
});
