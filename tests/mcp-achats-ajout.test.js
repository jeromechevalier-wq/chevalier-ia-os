// Achats par l'assistant, étape D (26/11/2026) : ajouter une facture d'achat en PDF par un LIEN D'ENVOI (outil ajouter_facture_achat, puis page /depot/<lien>
// servie par depotdocument : functions/src/coeur/depot-lien.js, genre « depot_achat »), le fichier est rangé par NOTRE code et lu en arrière-plan (26/12/2026 : plus jamais de n8n).
// Tout en mémoire : faux `pg`, faux stockage, données fictives ; adresses en exemple.test.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { z } from 'zod';
import { creerGestionnaireDepot, emettreLienDepot, DUREE_DEPOT_MS } from '../functions/src/coeur/depot-lien.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { ajouter_facture_achat, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { annotationsDe } from '../functions/src/mcp/outils/index.js';
import { createHash } from 'node:crypto';
import { creerAssistantAchats, MESSAGE_ACCES_REFUSE, MESSAGE_PAS_BRANCHEE, MESSAGE_AJOUTEE_A_LIRE } from '../functions/src/base/assistant-achats.js';
import { ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
import { pdfEssai, EMAIL, CONFIG, id } from './_achats-essai.js';

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
const FACTURE = id(77);
const BASE_LIEN = 'https://site-essai.web.app/depot';

/** Le service des achats avec une fausse base (les scans en mémoire) et un faux stockage. Tout appel réseau (n8n) est une erreur. */
function service({ journal = [], comptes = [EMAIL], config = async () => CONFIG, panne = null } = {}) {
  const fichiers = new Map();
  const scans = [];
  const ouvertures = { n: 0 };
  const stockage = {
    async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
    async memeEmpreinte(b, prefixe, { taille, empreinte }) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.length === taille && createHash('sha256').update(c).digest('hex') === empreinte).map(([n]) => n); },
    async memeContenu(b, prefixe, contenu) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.equals(contenu)).map(([n]) => n); },
  };
  const cx = {
    async interroger(sql, v = []) {
      panne?.(sql);
      if (sql.includes('count(*) filter')) return { rows: [{ heure: 0, jour: 0 }] };
      if (sql.startsWith('insert into public.factures_scans')) {
        const sc = { id: `s${scans.length + 1}`, facture_id: id(77 + scans.length), cree_le: '2026-11-20T10:00:00Z', source_nom: v[0], source_ref: v[1], fichier_path: v[2] };
        scans.push(sc); return { rows: [sc] };
      }
      if (sql.includes('s.source_ref = $2')) return { rows: scans.filter((x) => x.source_nom === v[0] && x.source_ref === v[1]) };
      if (sql.includes('s.fichier_path = any')) return { rows: scans.filter((x) => v[0].includes(x.fichier_path)) };
      return { rows: [] };
    },
    liberer() {},
  };
  const s = creerAssistantAchats({
    lireConfiguration: config, ouvrirConnexion: async () => { ouvertures.n += 1; return cx; }, stockage,
    estCompteAutorise: async (email) => comptes.includes(email), lireConnexion: async () => null,
    reseau: async () => { throw new Error('aucun appel réseau attendu'); }, maintenant: () => 1_800_000_000_000, journal: (e) => journal.push(e),
  });
  return { s, fichiers, scans, ouvertures };
}

/**
 * Le lien est demandé par l'OUTIL (comme le fait l'assistant), le fichier arrive sur un vrai serveur HTTP (comme la commande curl rendue).
 * `achats` : options du service ci-dessus ; `brancher` : faux = depotdocument sans deposerAchat (plateforme des clients).
 */
async function demarrer({ achats = {}, brancher = true, journalDepot = [] } = {}) {
  const collections = structuredClone(base);
  const donnees = creerAccesMemoire(collections);
  const horloge = { t: MAINTENANT.getTime() };
  const journal = [];
  const e = service({ journal, ...achats });
  const stockage = { deposer: async () => { throw new Error('jamais pour un achat'); }, supprimer: async () => {} };
  const gestionnaire = creerGestionnaireDepot({ donnees: () => donnees, stockage, journal: (x) => journalDepot.push(x), maintenant: () => horloge.t, ...(brancher ? { deposerAchat: (d) => e.s.deposerFacture(d) } : {}) });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => { req.rawBody = Buffer.concat(m); gestionnaire(req, res); });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  const racine = `http://127.0.0.1:${serveur.address().port}`;
  let reservees = 0;
  const contexte = (args = {}, extra = {}) => ({
    email: EMAIL, args, achats: () => e.s, donnees, lienDepot: BASE_LIEN, acteur: 'assistant-essai', jeton: 'jeton-essai', maintenant: new Date(horloge.t),
    reserverEcriture: async () => { reservees += 1; }, ...extra,
  });
  const demanderLien = async (args, extra) => ajouter_facture_achat.executer(contexte(args, extra));
  const jetonDe = (r) => r.lien.slice(BASE_LIEN.length + 1);
  const envoyer = async (jeton, octets, nom = 'facture.pdf') => {
    const r = await fetch(`${racine}/depot/${jeton}?nom=${encodeURIComponent(nom)}`, { method: 'PUT', body: octets, headers: { 'Content-Type': 'application/pdf' } });
    return { statut: r.status, corps: await r.json().catch(() => null) };
  };
  return { e, collections, donnees, horloge, journal, journalDepot, demanderLien, jetonDe, envoyer, racine, reservees: () => reservees, page: (j) => fetch(`${racine}/depot/${j}`) };
}
const liens = (s) => (s.collections.mcp_codes ?? []).filter((d) => d.genre === 'depot_achat');

describe('Achats par l’assistant : ajouter une facture en PDF (lien d’envoi)', () => {
  test('D1 lien d’envoi : forme, durée, usage unique', async () => {
    const s = await demarrer();
    const r = await s.demanderLien({ nom: 'facture fournisseur.pdf' });
    assert.ok(r.lien.startsWith(`${BASE_LIEN}/`));
    assert.match(s.jetonDe(r), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(r.valableMinutes, 10);
    assert.equal(r.tailleMaxMo, 10);
    assert.equal(r.usageUnique, true);
    assert.match(r.commandeAvecTerminal, /curl .*-X PUT .*application\/pdf.*facture%20fournisseur\.pdf/);
    assert.ok(r.etapeSuivante.includes('lister_factures_achat'));
    assert.match(r.etapeSuivante, /une facture déjà comptée ou refusée|sur une facture déjà comptée ou refusée/); // C-9
    assert.equal(s.reservees(), 1, 'un lien compte comme une écriture');
    // le lien garde le compte vérifié (minuscules) et PAS de fiche cible ; rien d'autre n'est créé tant qu'aucun fichier n'arrive
    const [l] = liens(s);
    assert.deepEqual(Object.keys(l).filter((k) => k !== 'id').sort(), ['acteur', 'email', 'genre', 'jetonMcp', 'valideJusqua']);
    assert.equal(l.email, EMAIL);
    assert.equal(l.valideJusqua, s.horloge.t + DUREE_DEPOT_MS);
    assert.equal(s.e.scans.length, 0);
    // la page s'affiche (PDF seulement, texte des achats) sans consommer le lien
    const page = await s.page(s.jetonDe(r));
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /accept="application\/pdf,\.pdf"/);
    assert.match(html, /Le PDF sera ajouté aux factures à valider/);
    assert.ok(!/crm/i.test(html));
    assert.equal(liens(s).length, 1);
    // un envoi : le lien est consommé ; le second reçoit « plus valable »
    assert.equal((await s.envoyer(s.jetonDe(r), pdfEssai())).statut, 200);
    assert.equal((await s.envoyer(s.jetonDe(r), pdfEssai())).statut, 404);
    // périmé au bout de 10 minutes
    const r2 = await s.demanderLien();
    s.horloge.t += DUREE_DEPOT_MS + 1;
    assert.equal((await s.envoyer(s.jetonDe(r2), pdfEssai())).statut, 404);
    // schéma : nom avec .pdf seulement, rien d'autre
    const schema = z.strictObject(ajouter_facture_achat.schema);
    assert.equal(schema.safeParse({ nom: 'photo.jpg' }).success, false);
    assert.equal(schema.safeParse({ email: 'autre@exemple.test' }).success, false);
    assert.deepEqual(ajouter_facture_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(annotationsDe(ajouter_facture_achat).readOnlyHint, false);
  });

  test('D2 PDF déposé : rangé et fiche créée par notre code, lu plus tard', async () => {
    const s = await demarrer();
    const pdf = pdfEssai(5000);
    const rep = await s.envoyer(s.jetonDe(await s.demanderLien()), pdf, 'Facture N°12 (copie).pdf');
    assert.equal(rep.statut, 200, JSON.stringify(rep.corps));
    assert.deepEqual(rep.corps, { ok: true, factureId: FACTURE, lecture: 'en_attente', message: MESSAGE_AJOUTEE_A_LIRE });
    assert.equal(s.e.scans.length, 1);
    assert.deepEqual([...s.e.fichiers.values()], [pdf]);
    assert.equal(liens(s).length, 0, 'lien consommé');
  });

  test('D3 PDF trop gros : message clair, rien n’est rangé, le lien est rendu', async () => {
    const s = await demarrer();
    const r = await s.demanderLien();
    const rep = await s.envoyer(s.jetonDe(r), pdfEssai(10 * 1024 * 1024 + 1));
    assert.equal(rep.statut, 413);
    assert.equal(rep.corps.erreur, 'Ce PDF est trop gros (maximum 10 Mo). Réduis-le ou scanne-le en moins haute qualité.');
    assert.equal(s.e.fichiers.size, 0);
    assert.equal(liens(s).length, 1, 'lien rendu');
    assert.equal((await s.envoyer(s.jetonDe(r), pdfEssai())).statut, 200, 'un nouvel essai passe');
  });

  test('D4 PDF en double : message clair avec la fiche, une seule fiche', async () => {
    const s = await demarrer();
    assert.equal((await s.envoyer(s.jetonDe(await s.demanderLien()), pdfEssai())).statut, 200);
    const rep = await s.envoyer(s.jetonDe(await s.demanderLien()), pdfEssai());
    assert.equal(rep.statut, 409);
    assert.match(rep.corps.erreur, /déjà été ajoutée le 20\/11\/2026/);
    assert.equal(rep.corps.factureId, FACTURE);
    assert.equal(s.e.scans.length, 1);
    assert.equal(liens(s).length, 0, 'consommé');
  });

  test('D5 pas un vrai PDF', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(4000, 1)]);
    const html = Buffer.from(`<html>${' '.repeat(4000)}</html>`);
    const sansFin = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(4000, 0x20)]);
    const minuscule = Buffer.from('%PDF-1.7\n%%EOF');
    for (const [nom, octets] of [['image', png], ['html', html], ['sans fin', sansFin], ['trop petit', minuscule]]) {
      const s = await demarrer();
      const r = await s.demanderLien();
      const rep = await s.envoyer(s.jetonDe(r), octets, `${nom}.pdf`);
      assert.equal(rep.statut, 422, nom);
      assert.equal(rep.corps.ok, false);
      assert.equal(s.e.fichiers.size, 0, nom);
      assert.equal(liens(s).length, 1, `${nom} : lien rendu`);
    }
    // cas vide : 0 octet
    const s = await demarrer();
    const vide = await s.envoyer(s.jetonDe(await s.demanderLien()), Buffer.alloc(0));
    assert.equal(vide.statut, 400);
    assert.equal(vide.corps.erreur, 'Le fichier est vide ou n\'a pas été reçu.');
  });

  test('D6 lien périmé ou déjà servi', async () => {
    const s = await demarrer();
    const j = s.jetonDe(await s.demanderLien());
    const statuts = (await Promise.all([s.envoyer(j, pdfEssai()), s.envoyer(j, pdfEssai())])).map((r) => r.statut).sort();
    assert.deepEqual(statuts, [200, 404], 'un seul passe');
    assert.equal(s.e.scans.length, 1);
    assert.equal((await s.envoyer('A'.repeat(43), pdfEssai())).statut, 404, 'lien inconnu');
    assert.equal((await s.page('A'.repeat(43))).status, 404);
  });

  test('D7 base en panne au dépôt : rien de créé, le lien est rendu', async () => {
    const s = await demarrer({ achats: { panne: () => { throw new Error('coupure'); } } });
    const rep = await s.envoyer(s.jetonDe(await s.demanderLien()), pdfEssai());
    assert.equal(rep.statut, 503);
    assert.ok(!rep.corps.ok);
    assert.equal(s.e.scans.length, 0);
    assert.equal(liens(s).length, 1, 'lien rendu');
  });

  test('D8 compte retiré : refus au dépôt', async () => {
    const comptes = [EMAIL];
    const s = await demarrer({ achats: { comptes } });
    const j = s.jetonDe(await s.demanderLien());
    comptes.length = 0; // le compte est retiré de comptes_autorises entre le lien et l'envoi
    const rep = await s.envoyer(j, pdfEssai());
    assert.equal(rep.statut, 403);
    assert.equal(rep.corps.erreur, 'Accès refusé.');
    assert.equal(s.e.ouvertures.n, 0, 'base jamais ouverte');
    assert.equal(s.e.fichiers.size, 0);
    // la demande du lien elle-même est refusée pour un compte non autorisé ou sans e-mail
    const s2 = await demarrer({ achats: { comptes: [] } });
    await assert.rejects(s2.demanderLien(), { message: MESSAGE_ACCES_REFUSE });
    await assert.rejects(s2.demanderLien({}, { email: undefined }), { message: MESSAGE_ACCES_REFUSE });
    assert.equal(liens(s2).length, 0);
    assert.equal(s2.reservees(), 0);
  });

  test('D10 journal propre', async () => {
    const journalDepot = [];
    const s = await demarrer({ journalDepot });
    const r = await s.demanderLien({ nom: 'secret-fournisseur.pdf' });
    await s.envoyer(s.jetonDe(r), pdfEssai(), 'secret-fournisseur.pdf');
    const texte = JSON.stringify([s.journal, journalDepot]);
    assert.ok(s.journal.length > 0 && journalDepot.length > 0);
    for (const interdit of [s.jetonDe(r), 'secret-fournisseur', EMAIL, '%PDF', 'https://']) assert.ok(!texte.includes(interdit), interdit);
  });

  test('D11 ancien dépôt inchangé', async () => {
    // un lien de document (affaire) marche comme avant, même avec le service des achats branché
    const collections = structuredClone(base);
    const donnees = creerAccesMemoire(collections);
    const objets = new Map();
    let appelsAchat = 0;
    const g = creerGestionnaireDepot({
      donnees: () => donnees, stockage: { deposer: async (c, o) => { objets.set(c, o); }, supprimer: async () => {} }, maintenant: () => MAINTENANT.getTime(),
      deposerAchat: async () => { appelsAchat += 1; return { statut: 200, corps: {} }; },
    });
    const serveur = createServer((req, res) => { const m = []; req.on('data', (x) => m.push(x)); req.on('end', () => { req.rawBody = Buffer.concat(m); g(req, res); }); });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    arrets.push(() => new Promise((ok) => serveur.close(ok)));
    const jeton = await emettreLienDepot({ donnees, cibleType: 'affaire', cibleId: 'a1', acteur: 'assistant-essai', maintenant: MAINTENANT.getTime() });
    const page = await (await fetch(`http://127.0.0.1:${serveur.address().port}/depot/${jeton}`)).text();
    assert.match(page, /onglet « Documents »/);
    assert.ok(!page.includes('accept="application/pdf'));
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/depot/${jeton}?nom=piece.pdf`, { method: 'PUT', body: pdfEssai() });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).affaireId, 'a1');
    assert.equal(objets.size, 1);
    assert.equal(appelsAchat, 0);
    // sans deposerAchat (plateforme des clients) : un lien d'achat répond « plus valable », page comprise, et n'est pas consommé pour rien
    const s = await demarrer({ brancher: false });
    const j = s.jetonDe(await s.demanderLien());
    assert.equal((await s.page(j)).status, 404);
    const rep = await s.envoyer(j, pdfEssai());
    assert.equal(rep.statut, 404);
    assert.match(rep.corps.erreur, /n'est plus valable/);
    assert.equal(s.e.fichiers.size, 0);
    // genre inconnu ou lien d'achat sans compte : refusés à la création
    await assert.rejects(emettreLienDepot({ donnees, genre: 'autre', acteur: 'x', maintenant: 0 }));
    await assert.rejects(emettreLienDepot({ donnees, genre: 'depot_achat', acteur: 'x', maintenant: 0 }));
    // un serveur sans lien d'envoi : l'outil le dit
    await assert.rejects(s.demanderLien({}, { lienDepot: null }), /lien d'envoi n'existe pas/);
  });

  test('D12 base pas branchée : pas de lien ; aucune adresse d’automatisation n’est demandée', async () => {
    const pasBranchee = await demarrer({ achats: { config: async () => { throw new ConfigurationAbsente('absent'); } } });
    await assert.rejects(pasBranchee.demanderLien(), { message: MESSAGE_PAS_BRANCHEE });
    assert.equal(liens(pasBranchee).length, 0);
    assert.equal(pasBranchee.reservees(), 0);
  });
});
