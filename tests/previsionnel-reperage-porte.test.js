// Module Prévisionnel, PR 12b : les repères du surlignage, NOTÉS À LA LECTURE du PDF (table `previsionnel_reperes`, migration 125) et lus au clic par `previsionnel_lire_origine_case`, par la porte
// (faux PostgreSQL en mémoire) : un vrai PDF fabriqué, la vraie lecture, les vrais droits. Données INVENTÉES, aucun réseau.
// Numéros = ceux du brief 12b : 12b.1 écriture bulletin, 12b.2 balance, 12b.3 instantané, 12b.6 un seul cadre, 12b.10 remplacement, 12b.11 droits et secret, 12b.13 rattrapage, 12b.15 long,
// 12b.17 base sans la migration, 12b.18 valeur corrigée, 12b.19 mois d'avant.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel, ACTIONS_PREVISIONNEL } from '../functions/src/base/previsionnel-base.js';
import { lireRangeesPdf } from '../functions/src/base/previsionnel-bulletins.js';
import { extrairePages } from '../functions/src/base/previsionnel-balance-pdf.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { lireBulletin } from '../functions/src/previsionnel/bulletin.js';
import { reperesBulletin } from '../functions/src/base/previsionnel-reperes.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { balancePdf } from './_previsionnel-balance-pdf.js';
import { pdfLibre } from './_previsionnel-reperage-pdf.js';
import { balance, HAUT } from './_previsionnel-balance.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const ADRESSE = 'personne@exemple.test';
const TITULAIRE = 'titulaire@exemple.test';
const INTRUS = 'intrus@exemple.test';
const E = 100;
const F = fabriquerClasseur();
const b64 = (o) => Buffer.from(o).toString('base64');

function monter({ migration125 = true, echecReperes = false } = {}) {
  const base = fausseBase({ migration125, echecReperes });
  const fichiers = new Map();
  let lectures = 0;
  const stockage = { async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); }, async lire(b, nom) { lectures += 1; return fichiers.has(nom) ? { contenu: fichiers.get(nom), contentType: 'x' } : null; } };
  const journal = [];
  const secrets = [];
  const creerClient = () => ({ completer: async () => { throw new Error('aucun appel IA attendu'); } });
  const service = creerServicePrevisionnel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: [ADRESSE], comptesTitulaires: [TITULAIRE], lireSecret: async (n) => { secrets.push(n); return 'cle-essai'; }, creerClient, creerClientBalance: creerClient, modele: 'm', modeleBalance: 'm', journal: (e) => journal.push(e) });
  const appeler = (action, demande = {}, email = ADRESSE) => service.executer({ voie: 'navigateur', email }, { ...demande, action });
  /** Remplace le contenu du PDF rangé (le dépôt a eu lieu avec un autre) : le rattrapage relit le fichier rangé. */
  const remplacerPdf = (octets) => { const cle = [...fichiers.keys()].filter((k) => /\.pdf$/i.test(k)).at(-1); assert.ok(cle, 'un PDF est rangé'); fichiers.set(cle, Buffer.from(octets)); };
  return { base, journal, secrets, appeler, remplacerPdf, service, lectures: () => lectures,
    fichier: () => appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(F.octets) }),
    deposer: (genre, octets, nom, mois = 1) => appeler('previsionnel_deposer_document', { genre, nom, contenu: b64(octets), annee: 2026, mois }),
    etat: (mois) => appeler('previsionnel_lire_etat', { annee: 2026, mois }),
    origine: (ligne, mois) => appeler('previsionnel_lire_origine_case', { ligne_id: ligne, mois }),
    actifs: () => base.etat().reperes.filter((r) => !r.archive_le) };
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
const rejette = async (promesse, statut, code) => {
  await assert.rejects(promesse, (e) => { assert.equal(e.statut, statut); assert.equal(e.code ?? e.message, code); return true; });
};
const CLES = ['h', 'l', 'page', 'role', 'x', 'y'];

describe('PR 12b : les repères d\'un bulletin sont notés à la lecture', () => {
  test('12b.1 écriture bulletin : deux repères (brut, charges) rangés dans la même lecture, une réponse de pure position au clic, aucune IA, aucun secret', async () => {
    const c = monter();
    const { brut, ch } = await bulletinRelie(c, bulletinLibre());
    const rangees = c.actifs();
    assert.deepEqual(rangees.map((r) => r.nature).sort(), ['brut', 'charges']);
    assert.ok(rangees.every((r) => r.cle === null && r.valeur_lue_id && r.page === 1), 'une valeur lue chacun, page 1');
    const lues = c.base.etat().valeursLues;
    assert.ok(rangees.every((r) => lues.some((v) => v.id === r.valeur_lue_id && v.document_id === r.document_id)), 'chaque repère vise la valeur lue de CE document');
    const o = await c.origine(brut, 10);
    assert.equal(o.reperes.length, 1, 'un clic sur le brut ne rend que le cadre du brut');
    const [x] = o.reperes;
    assert.deepEqual(Object.keys(x).sort(), CLES);
    assert.equal(x.role, 'brut');
    assert.ok(x.x > 0.45 && x.x < 0.55 && x.y > 0.14 && x.y < 0.2 && x.l > 0 && x.h > 0, JSON.stringify(x));
    const o2 = await c.origine(ch, 10);
    assert.deepEqual(o2.reperes.map((r) => r.role), ['charges'], 'et l\'inverse');
    assert.ok(o2.reperes[0].y > x.y, 'les charges sont plus bas sur la page');
    assert.deepEqual(c.secrets, [], 'aucun secret lu');
  });

  test('12b.1 une lecture refusée (matricule inconnu, aucune valeur lue) : aucun repère', async () => {
    const c = monter();
    await c.fichier();
    await c.deposer('bulletin', bulletinLibre(), 'bulletin.pdf', 10);
    assert.equal(c.actifs().length, 0);
  });

  test('12b.3 instantané : le clic n\'ouvre JAMAIS le fichier ; deux requêtes au plus pour les repères, quel que soit leur nombre', async () => {
    const c = monter();
    const { brut } = await bulletinRelie(c, bulletinLibre());
    const avant = c.lectures();
    const sqls = () => c.base.sqls().filter((q) => /previsionnel_reperes/.test(q)).length;
    const n0 = sqls();
    await c.origine(brut, 10);
    assert.equal(c.lectures(), avant, 'aucune lecture du fichier au clic');
    assert.ok(sqls() - n0 <= 2, `au plus deux requêtes pour les repères (${sqls() - n0})`);
  });

  test('12b.6 un seul cadre par chiffre : le même chiffre écrit deux fois sur la rangée retenue, ou sur une autre rangée : jamais deux cadres', async () => {
    const octets = pdfLibre([[{ x: 40, y: 700, t: 'SALAIRE BRUT' }, { x: 220, y: 700, t: '2600.00' }, { x: 300, y: 700, t: '2600.00' }]]);
    const e = await extrairePages(octets, { cadres: true, tronquer: true });
    const lecture = lireBulletin(e.pages.map((p) => p.map((r) => r.map((m) => m.t).join(' | '))));
    const lignes = reperesBulletin({ pages: e.pages, lecture, valeurs: [{ cle: 'salaire_brut', centimes: 260000, valeurLueId: '11111111-1111-4111-8111-111111111111' }] });
    assert.equal(lignes.length, 0, 'deux fois le même chiffre sur la rangée : aucun repère');
    const c = monter();
    const { brut } = await bulletinRelie(c, bulletinLibre());
    assert.equal(c.actifs().filter((r) => r.nature === 'brut').length, 1);
    assert.equal((await c.origine(brut, 10)).reperes.length, 1);
  });

  test('12b.9 aucun repère rangé pour la case : réponse « reperes: [] », jamais d\'erreur (le front dit « ⓘ » seul)', async () => {
    const c = monter();
    const { brut } = await bulletinRelie(c, bulletinLibre());
    c.base.etat().reperes.length = 0;
    const o = await c.origine(brut, 10);
    assert.deepEqual(o.reperes, []);
    assert.equal(o.source, 'document');
  });

  test('12b.15 un bulletin de 18 pages dont le brut est sur la dernière : le repère est sur la page 18 ; au-delà de 80 pages la lecture reste celle d\'avant', async () => {
    const c = monter();
    const { brut } = await bulletinRelie(c, bulletinLibre('2600.00', '880.00', { pages: 18, pageDuBrut: 17 }));
    assert.equal((await c.origine(brut, 10)).reperes[0].page, 18);
    const long = monter();
    await long.fichier();
    await assert.doesNotReject(long.deposer('bulletin', bulletinLibre('2600.00', '880.00', { pages: 90, pageDuBrut: 85 }), 'bulletin.pdf', 10), 'plus de 80 pages : aucune erreur nouvelle');
    assert.equal(long.actifs().length, 0, 'la page 86 n\'est pas lue : aucun repère');
    const milieu = monter();
    const m = await bulletinRelie(milieu, bulletinLibre('2600.00', '880.00', { pages: 90, pageDuBrut: 70 }));
    assert.equal((await milieu.origine(m.brut, 10)).reperes[0].page, 71, 'les 80 premières pages sont lues, comme avant');
  });

  test('une erreur d\'écriture des repères n\'annule jamais le dépôt (point de reprise) : le bulletin est lu, aucun repère, « ⓘ » seul', async () => {
    const c = monter({ echecReperes: true });
    const { brut } = await bulletinRelie(c, bulletinLibre());
    assert.equal(c.base.etat().reperes.length, 0);
    assert.ok(c.base.etat().valeursLues.length >= 2, 'les valeurs lues sont bien rangées');
    assert.deepEqual((await c.origine(brut, 10)).reperes, []);
  });

  test('12b.17 base arrêtée sans la migration 125 : dépôt et clic marchent, aucun repère, aucune erreur', async () => {
    const c = monter({ migration125: false });
    const { brut } = await bulletinRelie(c, bulletinLibre());
    assert.equal(c.base.etat().reperes.length, 0);
    assert.deepEqual((await c.origine(brut, 10)).reperes, []);
    await c.deposer('balance', balancePdf({ lignes: [['601000', 'Achats 1', 3000 * E, 200 * E]], tiers: [], pagesNb: 1, periode: 'du 01/01/2026 au 31/01/2026' }).octets, 'balance.pdf', 1);
    assert.equal(c.base.etat().reperes.length, 0);
  });

  test('12b.18 valeur corrigée à la main : le clic rend toujours le cadre de la valeur LUE', async () => {
    const c = monter();
    const { brut } = await bulletinRelie(c, bulletinLibre());
    const avant = (await c.origine(brut, 10)).reperes;
    await c.appeler('previsionnel_changer_montant', { ligne_id: brut, mois: 10, montant: 123400, ancienne_vue: 260000 });
    const o = await c.origine(brut, 10);
    assert.equal(o.corrigee, true);
    assert.deepEqual(o.reperes, avant);
    assert.equal(avant.length, 1);
  });

  test('12b.10 document retiré : le clic ne rend plus aucun cadre, les repères restent rangés (archivage, jamais de suppression)', async () => {
    const c = monter();
    const { brut, doc } = await bulletinRelie(c, bulletinLibre());
    await c.appeler('previsionnel_retirer_document', { document_id: doc, confirme: true });
    assert.deepEqual((await c.origine(brut, 10)).reperes, []);
    assert.equal(c.base.etat().reperes.length, 2, 'les repères du document retiré sont gardés');
  });

  test('le PDF lu par le bulletin donne EXACTEMENT le même texte qu\'avant (rangsDePage du lecteur commun)', async () => {
    for (const octets of [bulletinLibre(), bulletinLibre('2 600,00', '880,00', { pages: 3, pageDuBrut: 1 }), balancePdf({ pagesNb: 2 }).octets]) {
      const ancien = (await lirePdf(octets)).rangs;
      const nouveau = (await lireRangeesPdf(octets)).pages;
      assert.deepEqual(nouveau, ancien);
    }
  });
});

describe('PR 12b : les repères d\'une balance sont notés à la lecture', () => {
  const LIGNES = [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E], ['606000', 'Achats 2', 500 * E, 0]];
  const janvier = () => balancePdf({ lignes: LIGNES, tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: 'du 01/01/2026 au 31/01/2026' }).octets;
  const fevrier = () => balancePdf({ lignes: [['601000', 'Achats 1', 3400 * E, 200 * E], ['700000', 'Produit 1', 150 * E, 9000 * E]], tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: 'du 01/01/2026 au 28/02/2026' }).octets;

  test('12b.2 balance PDF : débit et crédit de chaque compte lu ; cellule à 0,00 jamais cadrée ; compte de tiers : aucun', async () => {
    const c = monter();
    await c.fichier();
    await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    const par = (cle) => c.actifs().filter((r) => r.cle === cle).map((r) => r.nature).sort();
    assert.deepEqual(par('601000'), ['credit', 'debit']);
    assert.deepEqual(par('700000'), ['credit', 'debit']);
    assert.deepEqual(par('606000'), ['debit'], 'le crédit à 0,00 n\'a pas de cadre');
    assert.equal(c.actifs().filter((r) => r.cle === '401000').length, 0);
    assert.ok(c.actifs().every((r) => r.valeur_lue_id === null && /^[67]/.test(r.cle)));
    const e = await c.etat(1);
    const charge = e.lignes.find((l) => l.compte === '601000');
    const o = await c.origine(charge.ligne_id, 1);
    assert.deepEqual(o.reperes.map((x) => x.role), ['debit', 'credit']);
    assert.ok(o.reperes[1].x > o.reperes[0].x, 'le crédit est à droite du débit');
    assert.ok(o.reperes.every((x) => Object.keys(x).sort().join() === CLES.join() && x.page >= 1));
  });

  test('12b.2 une balance Excel : aucun repère, le tableau des comptes reste la seule vue', async () => {
    const c = monter();
    await c.fichier();
    const x = balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]] });
    await c.deposer('balance', x, 'balance-janvier.xlsx', 1);
    assert.equal(c.base.etat().reperes.length, 0);
    const produit = (await c.etat(1)).lignes.find((l) => l.compte === '700000');
    assert.deepEqual((await c.origine(produit.ligne_id, 1)).reperes, []);
  });

  test('12b.19 document du mois d\'avant : seuls les cadres du document du mois sont rendus', async () => {
    const c = monter();
    await c.fichier();
    const jan = await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    const fev = await c.deposer('balance', fevrier(), 'balance-fevrier.pdf', 2);
    const produit = (await c.etat(2)).lignes.find((l) => l.compte === '700000');
    const o = await c.origine(produit.ligne_id, 2);
    assert.equal(o.document.id, fev.document_id);
    assert.equal(o.precedent.id, jan.document_id);
    assert.equal(o.reperes.length, c.actifs().filter((r) => r.document_id === fev.document_id && r.cle === '700000').length);
    assert.equal(o.reperes.length, 2);
    assert.notEqual(c.actifs().filter((r) => r.document_id === jan.document_id && r.cle === '700000').length, 0, 'ceux de janvier existent mais ne sont pas rendus');
  });

  test('12b.18 une case de balance corrigée à la main rend toujours les cadres de la valeur LUE', async () => {
    const c = monter();
    await c.fichier();
    await c.deposer('balance', janvier(), 'balance-janvier.pdf', 1);
    await c.deposer('balance', fevrier(), 'balance-fevrier.pdf', 2);
    const produit = (await c.etat(2)).lignes.find((l) => l.compte === '700000');
    const avant = (await c.origine(produit.ligne_id, 2)).reperes;
    await c.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 2, montant: 123400, ancienne_vue: produit.cases[2].valeur });
    const o = await c.origine(produit.ligne_id, 2);
    assert.equal(o.corrigee, true);
    assert.deepEqual(o.reperes, avant);
  });

  test('12b.3 le temps du clic ne dépend pas du nombre de repères : deux requêtes au plus, aucune lecture du fichier', async () => {
    const c = monter();
    await c.fichier();
    await c.deposer('balance', balancePdf({ lignes: [['601000', 'Achats 1', 3000 * E, 200 * E], ...Array.from({ length: 40 }, (_, i) => [`6${String(10000 + i)}`, `Achats ${i}`, (100 + i) * E, 0])], tiers: [], pagesNb: 3, periode: 'du 01/01/2026 au 31/01/2026' }).octets, 'balance-janvier.pdf', 1);
    assert.ok(c.actifs().length >= 40, 'beaucoup de repères rangés');
    const ligne = (await c.etat(1)).lignes.find((l) => l.compte === '601000');
    const avant = c.lectures(), n0 = c.base.sqls().filter((q) => /previsionnel_reperes/.test(q)).length;
    await c.origine(ligne.ligne_id, 1);
    assert.equal(c.lectures(), avant);
    assert.ok(c.base.sqls().filter((q) => /previsionnel_reperes/.test(q)).length - n0 <= 2);
  });
});

describe('PR 12b : le rattrapage des documents déjà lus', () => {
  const effacer = (c) => { c.base.etat().reperes.length = 0; };

  test('l\'action est déclarée ; l\'action de calcul au clic n\'existe plus', () => {
    assert.ok(ACTIONS_PREVISIONNEL.includes('previsionnel_rattraper_reperes'));
    assert.ok(!ACTIONS_PREVISIONNEL.includes('previsionnel_reperer_document'));
  });

  test('12b.13 bulletin : --essai n\'écrit rien, l\'écriture range les repères, un second passage ne change rien, refaire archive puis réécrit ; aucun montant ne change', async () => {
    const c = monter();
    const { doc } = await bulletinRelie(c, bulletinLibre());
    effacer(c);
    const valeurs = JSON.stringify(c.base.etat().valeursLues);
    const essai = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: true }, TITULAIRE);
    assert.deepEqual([essai.essai, essai.reperes, essai.lecture], [true, 2, 'essai']);
    assert.equal(c.base.etat().reperes.length, 0, 'l\'essai n\'écrit rien');
    const ecrit = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false }, TITULAIRE);
    assert.deepEqual([ecrit.notes, ecrit.archives], [2, 0]);
    assert.equal(c.actifs().length, 2);
    const encore = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false }, TITULAIRE);
    assert.deepEqual([encore.notes, encore.archives], [0, 0], 'un second passage ne change rien');
    const refait = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false, refaire: true }, TITULAIRE);
    assert.deepEqual([refait.notes, refait.archives], [2, 2]);
    assert.equal(c.actifs().length, 2);
    assert.equal(c.base.etat().reperes.length, 4, 'les anciens sont archivés, jamais supprimés');
    assert.equal(JSON.stringify(c.base.etat().valeursLues), valeurs, 'aucune valeur lue ne change');
  });

  test('12b.13 bulletin dont la relecture diffère de la valeur lue : aucun repère pour ce chiffre, l\'autre est rangé', async () => {
    const c = monter();
    const { doc } = await bulletinRelie(c, bulletinLibre());
    effacer(c);
    c.remplacerPdf(bulletinLibre('2700.00', '880.00'));
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false }, TITULAIRE);
    assert.equal(r.notes, 1);
    assert.deepEqual(c.actifs().map((x) => x.nature), ['charges']);
  });

  test('12b.13 balance : compte par compte avec les soldes gardés ; un compte qui diffère n\'a pas de repère', async () => {
    const c = monter();
    await c.fichier();
    const d = await c.deposer('balance', balancePdf({ lignes: [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]], tiers: [], pagesNb: 2, periode: 'du 01/01/2026 au 31/01/2026' }).octets, 'balance.pdf', 1);
    effacer(c);
    const s = c.base.etat().soldes.find((x) => x.compte === '601000');
    s.debit += 100;   // la base a gardé un autre débit que celui du PDF
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: d.document_id, essai: false }, TITULAIRE);
    assert.equal(r.notes, 2, 'seul le compte 700000 est rangé (débit et crédit)');
    assert.ok(c.actifs().every((x) => x.cle === '700000'));
  });

  test('12b.11 droits : titulaires seulement, refusé AVANT la base ; voie autre que le navigateur refusée ; la réponse et le journal ne portent aucun texte du PDF', async () => {
    const c = monter();
    const { doc } = await bulletinRelie(c, bulletinLibre());
    effacer(c);
    const ouvertures = c.base.ouvertures();
    await rejette(c.appeler('previsionnel_rattraper_reperes', { document_id: doc }, ADRESSE), 403, 'previsionnel_droit_refuse');
    await rejette(c.appeler('previsionnel_rattraper_reperes', { document_id: doc }, INTRUS), 403, 'previsionnel_droit_refuse');
    assert.equal(c.base.ouvertures(), ouvertures, 'la base n\'a pas été ouverte');
    await rejette(c.appeler('previsionnel_rattraper_reperes', { document_id: 'pas-un-uuid' }, TITULAIRE), 400, 'demande_invalide');
    await rejette(c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: 'oui' }, TITULAIRE), 400, 'demande_invalide');
    await rejette(c.appeler('previsionnel_rattraper_reperes', { document_id: '11111111-1111-4111-8111-111111111111' }, TITULAIRE), 404, 'document_introuvable');
    for (const voie of ['n8n', 'assistant:claude', 'assistant:chatgpt', 'robot']) await rejette(c.service.executer({ voie, email: TITULAIRE }, { action: 'previsionnel_rattraper_reperes', document_id: doc }), 403, 'voie_refusee');
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false }, TITULAIRE);
    const tout = JSON.stringify([r, c.journal]);
    for (const mot of ['SALAIRE', 'MATRICULE', '000099', 'PERIODE', '2600']) assert.ok(!tout.includes(mot), `« ${mot} » ne doit pas sortir`);
    assert.deepEqual(Object.keys(r).sort(), ['archives', 'document_id', 'essai', 'lecture', 'notes', 'ok', 'reperes']);
  });

  test('essai par défaut : un appel sans « essai » n\'écrit rien', async () => {
    const c = monter();
    const { doc } = await bulletinRelie(c, bulletinLibre());
    effacer(c);
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc }, TITULAIRE);
    assert.deepEqual([r.essai, r.lecture], [true, 'essai']);
    assert.equal(c.base.etat().reperes.length, 0);
  });

  test('refaire avec un PDF illisible ce jour-là : les cadres rangés restent', async () => {
    const c = monter();
    const { doc } = await bulletinRelie(c, bulletinLibre());
    c.remplacerPdf(pdfLibre([[{ x: 40, y: 700, t: 'RIEN' }]]));
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false, refaire: true }, TITULAIRE);
    assert.equal(r.archives, 0);
    assert.equal(c.actifs().length, 2);
  });

  test('12b.13 sans la migration 125 : le rattrapage ne fait rien et le dit', async () => {
    const c = monter({ migration125: false });
    const { doc } = await bulletinRelie(c, bulletinLibre());
    const r = await c.appeler('previsionnel_rattraper_reperes', { document_id: doc, essai: false }, TITULAIRE);
    assert.equal(r.lecture, 'table_absente');
  });
});
