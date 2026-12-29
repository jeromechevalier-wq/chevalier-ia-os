// « + Facture » et ajouter_facture_achat par notre moteur (07/12/2026) : rangement immédiat, lecture en arrière-plan, même fichier jamais deux fois, appels coupés notés.
// Faux `pg`, faux stockage, faux réseau : aucune base réelle, aucun appel d'IA. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { creerServiceAjout, referenceAjout, ORIGINE_AJOUT_DIRECT } from '../functions/src/base/ajout-facture.js';
import { validerConfiguration, creerStockageGcs, creerGestionnaireBasePorte } from '../functions/src/base/porte-base.js';
import { lireFacture, JETONS_SORTIE_MAX, ERREUR_REPONSE_COUPEE, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from '../functions/src/base/lecture-factures/moteur.js';
import { creerClientIA } from '../functions/src/base/lecture-factures/client-ia.js';
import { creerServiceLecture, ATTENTES_ESSAIS_MINUTES, DELAIS_IA_ROUTINE, BUDGET_ROUTINE_MS, DELAI_ESSAI_MINUTES } from '../functions/src/base/lecture-courrier.js';
import { creerActions } from '../js/os/actions-metier.js';
import { envoyerFacture } from '../js/modules/achatsfactures/upload.js';
import { lecturePasFinie, marquerAttenteLecture, DELAI_LECTURE_DIFFEREE_MS } from '../js/modules/achatsfactures/logique.js';
import { recevoirPieceCourrier, MESSAGES_ACHATS_COURRIER } from '../functions/src/base/achats-pont-courrier.js';
import { creerAssistantAchats } from '../functions/src/base/assistant-achats.js';
import { pdf } from './_pdf-essai.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
const ID = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 0x20), Buffer.from('\n%%EOF\n')]);
const APPELANT = { voie: 'navigateur', email: 'lea@exemple.test' };
const demande = (octets = PDF) => ({ action: 'achats_ajouter_facture', nom: 'facture.pdf', contenu: octets.toString('base64') });

function monter({ moteur = 'notre_code', cle = 'cle-fausse', compte = { heure: 0, jour: 0 }, journal = [], lireSecret = async () => cle } = {}) {
  const fichiers = new Map();
  const scans = [];
  const stockage = {
    async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
    async memeEmpreinte(b, prefixe, { taille, empreinte }) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.length === taille && createHash('sha256').update(c).digest('hex') === empreinte).map(([n]) => n); },
    async memeContenu(b, prefixe, contenu) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.equals(contenu)).map(([n]) => n); },
  };
  const cx = {
    async interroger(sql, v = []) {
      if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur }] };
      if (sql.includes('count(*) filter')) return { rows: [compte] };
      if (sql.startsWith('insert into public.factures_scans')) {
        const s = { id: `s${scans.length + 1}`, facture_id: ID(scans.length + 1), cree_le: '2026-12-07T10:00:00Z', source_nom: v[0], source_ref: v[1], fichier_path: v[2], piece_jointe: v[3], erreur: v[4] };
        scans.push(s); return { rows: [s] };
      }
      if (sql.includes('s.source_ref = $2')) return { rows: scans.filter((s) => s.source_nom === v[0] && s.source_ref === v[1]) };
      if (sql.includes('s.fichier_path = any')) return { rows: scans.filter((s) => v[0].includes(s.fichier_path) && !(s.rejetee && sql.includes("r.statut = 'refusee'"))) };
      return { rows: [] };
    },
    liberer() {},
  };
  const service = creerServiceAjout({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => cx, stockage, lireSecret, journal: (e) => journal.push(e) });
  return { service, fichiers, scans, stockage, cx, journal };
}

describe('Ajout direct : rangé tout de suite, lu plus tard', () => {
  test('notre moteur : le fichier est rangé, la fiche créée avec le repère « lecture non branchée » (que la routine lit), aucun appel d\'IA', async () => {
    const m = monter();
    assert.deepEqual(await m.service.executer(APPELANT, demande()), { ok: true, moteur: 'notre_code', facture_id: ID(1), lecture: 'en_attente' });
    const ref = referenceAjout(PDF);
    assert.match(ref, new RegExp(`^${ORIGINE_AJOUT_DIRECT}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`));
    assert.deepEqual([m.scans[0].source_nom, m.scans[0].source_ref, m.scans[0].fichier_path, m.scans[0].erreur], ['courriel:courrier', ref, `courrier/${ref}`, 'lecture non branchée']);
    assert.ok(m.fichiers.has(`factures/courrier/${ref}`));
  });

  test('le même fichier deux fois : une seule fiche', async () => {
    const m = monter();
    await m.service.executer(APPELANT, demande());
    const r = await m.service.executer(APPELANT, demande());
    assert.deepEqual([r.doublon, r.facture_id, m.scans.length], [true, ID(1), 1]);
  });

  test('250 le même fichier renvoyé après un rejet : une facture neuve, avec sa propre référence et son fichier ; renvoyé encore, il la retrouve', async () => {
    const m = monter();
    await m.service.executer(APPELANT, demande());
    m.scans[0].rejetee = true;
    const question = { action: 'achats_ajouter_facture', taille: PDF.length, empreinte: createHash('sha256').update(PDF).digest('hex') };
    assert.equal((await m.service.executer(APPELANT, question)).doublon, undefined, 'la question d\'avant l\'envoi ne l\'arrête pas');
    const r = await m.service.executer(APPELANT, demande());
    assert.deepEqual([r.doublon, r.facture_id, m.scans.length], [undefined, ID(2), 2]);
    assert.notEqual(m.scans[1].source_ref, m.scans[0].source_ref);
    assert.equal(m.scans[1].fichier_path, `courrier/${m.scans[1].source_ref}`);
    assert.ok(m.fichiers.has(`factures/${m.scans[1].fichier_path}`));
    const encore = await m.service.executer(APPELANT, demande());
    assert.deepEqual([encore.doublon, encore.facture_id, m.scans.length], [true, ID(2), 2]);
  });

  test('le même fichier arrivé par une AUTRE voie (n8n, Courrier) : refusé, avec ou sans notre moteur', async () => {
    for (const moteur of ['notre_code', 'n8n']) {
      const m = monter({ moteur });
      m.fichiers.set('factures/ancien/chemin.pdf', PDF);
      m.scans.push({ id: 's0', facture_id: 'f0', source_nom: 'n8n', source_ref: 'x', fichier_path: 'ancien/chemin.pdf', cree_le: '2026-12-01T00:00:00Z' });
      const r = await m.service.executer(APPELANT, demande());
      assert.deepEqual([r.doublon, r.facture_id, m.scans.length], [true, 'f0', 1], moteur);
    }
  });

  test('ni le réglage de l’espace ni la clé d’IA ne sont regardés : la fiche est créée par notre code (26/12/2026)', async () => {
    for (const options of [{ moteur: 'n8n' }, { cle: '' }]) {
      const m = monter(options);
      const r = await m.service.executer(APPELANT, demande());
      assert.deepEqual([r.moteur, r.lecture, m.scans.length, m.fichiers.size], ['notre_code', 'en_attente', 1, 1]);
    }
  });

  test('refus : autre voie que l\'écran, pas un PDF, plus de 10 Mo, essai à blanc', async () => {
    const m = monter();
    for (const voie of ['n8n', 'assistant']) await assert.rejects(m.service.executer({ voie, email: APPELANT.email }, demande()), (e) => e.statut === 403);
    await assert.rejects(m.service.executer(APPELANT, demande(Buffer.alloc(500, 0x41))), (e) => e.code === 'pas_un_pdf');
    await assert.rejects(m.service.executer(APPELANT, demande(Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]))), (e) => e.code === 'trop_gros');
    await assert.rejects(m.service.executer({ ...APPELANT, aBlanc: true }, demande()), (e) => e.code === 'essai_a_blanc_impossible');
    assert.equal(m.scans.length, 0);
  });

  test('Cloud Storage : la comparaison se fait sur l\'empreinte MD5 des objets, sans rien télécharger', async () => {
    const md5 = createHash('md5').update(PDF).digest('base64');
    const stockage = creerStockageGcs({ obtenir: async () => ({ bucket: () => ({ getFiles: async () => [[{ name: 'factures/a.pdf', metadata: { md5Hash: md5 } }, { name: 'factures/b.pdf', metadata: { md5Hash: 'autre' } }]] }) }) });
    assert.deepEqual(await stockage.memeContenu('b', 'factures/', PDF), ['factures/a.pdf']);
  });
});

describe('Lecture en arrière-plan : délais, réponse coupée, appel coupé', () => {
  const fichier = () => ({ nom: 'facture.pdf', octets: new Uint8Array(pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR' })) });

  test('la routine tient dans les 540 s de la fonction, et un essai en cours n\'est pas redoublé', () => {
    const pire = DELAIS_IA_ROUTINE.controle + 20_000 + Math.max(DELAIS_IA_ROUTINE.principal + DELAIS_IA_ROUTINE.secours, DELAIS_IA_ROUTINE.seul) + DELAIS_IA_ROUTINE.numero;
    assert.ok(BUDGET_ROUTINE_MS + pire < 540_000);
    assert.ok(DELAI_ESSAI_MINUTES * 60_000 > pire);
  });

  test('un appel coupé pour délai a sa ligne de coût (coût inconnu)', async () => {
    const client = { completer: async () => { const e = new Error('délai'); e.name = 'TimeoutError'; throw e; } };
    await assert.rejects(lireFacture({ fichier: fichier(), client }), (e) => {
      assert.deepEqual(e.appels.map((a) => [a.modele, a.cout_eur, a.etape]), [[MODELE_LECTURE_FACTURES, null, 'lecture'], [MODELE_SECOURS_FACTURES, null, 'lecture_secours']]);
      return true;
    });
  });

  test('réponse coupée : le plafond de sortie est envoyé, rien n\'est rangé même si le morceau ressemble à du JSON', async () => {
    const vus = [];
    const client = { completer: async (a) => { vus.push(a.extra.max_tokens); return { texte: '{"fournisseur":"X","numero":"1","date":"2026-01-01","total_ttc":1,"lignes":[]}', tronquee: true }; } };
    const lu = await lireFacture({ fichier: fichier(), client });
    assert.deepEqual([lu.ok, lu.erreur, lu.appels.length, vus], [false, ERREUR_REPONSE_COUPEE, 2, [JETONS_SORTIE_MAX, JETONS_SORTIE_MAX]]);
    const ia = creerClientIA({ cle: 'cle-fausse', fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{' } }] }) }) });
    assert.equal((await ia.completer({ modele: 'm', messages: [] })).tronquee, true);
  });
});

describe('Écran « + Facture »', () => {
  const f = () => new File([PDF], 'facture.pdf', { type: 'application/pdf' });
  const actions = (porte) => { const appels = []; return { appels, deposerFacture: async (c) => { appels.push(['porte', c.contenu ? 'envoi' : 'question']); if (porte instanceof Error) throw porte; return porte; } }; };

  test('la question puis l\'envoi, la lecture est annoncée en attente', async () => {
    const a = actions({ ok: true, moteur: 'notre_code', facture_id: 'f1' });
    const r = await envoyerFacture(f(), { actions: a });
    assert.deepEqual([r.factureId, r.lectureEnAttente, a.appels], ['f1', true, [['porte', 'question'], ['porte', 'envoi']]]);
  });

  test('doublon dit par la porte : erreur « déjà ajoutée », le fichier n\'est pas envoyé', async () => {
    const a = actions({ ok: true, doublon: true, facture_id: '00000000-0000-4000-8000-000000000001', cree_le: null });
    await assert.rejects(envoyerFacture(f(), { actions: a }), (e) => e.code === 'doublon' && e.factureId.endsWith('001'));
    assert.equal(a.appels.length, 1);
  });

  test('porte sans ce geste (null) ou en panne : une erreur est montrée, rien n\'est envoyé ailleurs', async () => {
    await assert.rejects(envoyerFacture(f(), { actions: actions(null) }), (e) => e.message === 'L’ajout de facture n’est pas disponible sur cette base.');
    const a = actions(new Error('porte en panne'));
    await assert.rejects(envoyerFacture(f(), { actions: a }), (e) => e.message === 'porte en panne');
    assert.deepEqual(a.appels, [['porte', 'question'], ['porte', 'envoi']]);
  });

  test('base Supabase : la porte n\'est jamais appelée ; porte ancienne (action inconnue) : null', async () => {
    const creer = (adresseBase, action) => creerActions({ lireConnexion: () => ({ adresseBase, webhooks: {} }), demanderTicket: async () => 't', action });
    assert.equal(await creer('https://x.supabase.co', async () => { throw new Error('jamais'); }).deposerFacture({}), null);
    assert.equal(await creer('https://base.exemple.test', async () => { const e = new Error('Action inconnue.'); e.code = 'action_inconnue'; throw e; }).deposerFacture({}), null);
  });

  test('une facture ajoutée pas encore lue est « Lecture en cours », puis retardée après 15 minutes (plus de « une à deux minutes »)', () => {
    const f = { statut: 'a_valider', extraction_erreur: 'lecture non branchée', created_at: '2026-12-07T10:00:00Z' };
    const a = lecturePasFinie(f, Date.parse('2026-12-07T10:05:00Z'));
    const b = lecturePasFinie(f, Date.parse('2026-12-07T12:00:00Z'));
    assert.deepEqual([a.libelle, b.libelle], ['Lecture en cours', 'Lecture en cours']);
    assert.match(a.phrase, /une à deux minutes/);
    assert.match(b.phrase, /retardée/);
    assert.doesNotMatch(b.phrase, /minutes/);
    assert.ok(DELAI_LECTURE_DIFFEREE_MS > ATTENTES_ESSAIS_MINUTES.reduce((t, n) => t + n, 0) * 60_000);
  });
});

describe('Outil de l\'assistant (lien d\'envoi)', () => {
  const assistant = (m) => creerAssistantAchats({
    lireConfiguration: async () => CONFIG, estCompteAutorise: async () => true, lireConnexion: async () => null, lireAdresseN8n: async () => '',
    ouvrirConnexion: async () => m.cx, stockage: m.stockage, lireSecret: async () => 'cle-fausse', reseau: async () => { throw new Error('n8n ne doit pas être appelé'); },
  });

  test('notre moteur : lien donné sans adresse n8n, fichier rangé, lecture « en_attente » ; le même fichier ensuite = 409', async () => {
    const m = monter();
    const a = assistant(m);
    await a.verifierAjout({ email: 'lea@exemple.test' });
    const un = await a.deposerFacture({ octets: PDF, nom: 'f.pdf', email: 'lea@exemple.test' });
    assert.deepEqual([un.statut, un.corps.factureId, un.corps.lecture], [200, ID(1), 'en_attente']);
    const deux = await a.deposerFacture({ octets: PDF, nom: 'f.pdf', email: 'lea@exemple.test' });
    assert.deepEqual([deux.statut, deux.corps.factureId, m.scans.length], [409, ID(1), 1]);
  });

  test('un ancien réglage « n8n » : le lien est donné et le fichier rangé par notre code', async () => {
    const m = monter({ moteur: 'n8n' });
    await assistant(m).verifierAjout({ email: 'lea@exemple.test' });
    const r = await assistant(m).deposerFacture({ octets: PDF, nom: 'f.pdf', email: 'lea@exemple.test' });
    assert.deepEqual([r.statut, r.corps.lecture, m.scans.length], [200, 'en_attente', 1]);
  });
});

describe('Corrections après relecture', () => {
  const panne = async () => { throw new Error('liste impossible'); };
  const question = (octets = PDF) => ({ action: 'achats_ajouter_facture', taille: octets.length, empreinte: createHash('sha256').update(octets).digest('hex') });

  test('stockage qui échoue : « + Facture » et « Valider » du Courrier continuent', async () => {
    const m = monter();
    m.stockage.memeContenu = panne; m.stockage.memeEmpreinte = panne;
    assert.deepEqual(await m.service.executer(APPELANT, question()), { ok: true, moteur: 'notre_code' });
    assert.equal((await m.service.executer(APPELANT, demande())).lecture, 'en_attente');
    const stockage = { memeContenu: panne, lire: async () => ({ contenu: PDF, contentType: 'application/pdf' }), ecrire: async () => {} };
    const r = await recevoirPieceCourrier(m.cx, { stockage, bucket: 'b', etiquette: 'facture', piece: { id: ID(7), courriel_id: ID(8), type_mime: 'application/pdf', fichier_path: 'courrier/a/b' } });
    assert.equal(r.texte, MESSAGES_ACHATS_COURRIER.facture_rangee);
  });

  test('Courrier, même fichier déjà là : « Déjà dans Factures », rien de créé, pas de lecture à lancer', async () => {
    const m = monter();
    await m.service.executer(APPELANT, demande());
    const stockage = { ...m.stockage, lire: async () => ({ contenu: PDF, contentType: 'application/pdf' }) };
    const r = await recevoirPieceCourrier(m.cx, { stockage, bucket: 'reserve-essai', etiquette: 'facture', piece: { id: ID(7), courriel_id: ID(8), type_mime: 'application/pdf', fichier_path: 'courrier/a/b' } });
    assert.deepEqual([r.texte, r.fiche_id, r.action_suivante, m.scans.length], [MESSAGES_ACHATS_COURRIER.facture_deja_la, ID(1), null, 1]);
  });

  test('la question sans contenu : doublon reconnu à la taille et à l’empreinte, rien d’écrit', async () => {
    const m = monter({ moteur: 'n8n' });
    assert.deepEqual(await m.service.executer(APPELANT, question()), { ok: true, moteur: 'notre_code' });
    m.fichiers.set('factures/x.pdf', PDF);
    m.scans.push({ id: 's0', facture_id: ID(5), fichier_path: 'x.pdf', source_nom: 'n8n', source_ref: 'x' });
    assert.equal((await m.service.executer(APPELANT, question())).facture_id, ID(5));
    await assert.rejects(m.service.executer(APPELANT, { ...question(), empreinte: 'abc' }), (e) => e.code === 'demande_invalide');
  });

  test('fichier déjà rangé (409) : la fiche est créée ; deux envois au même instant (23505) : une seule fiche', async () => {
    const m = monter();
    const { ErreurPorte } = await import('../functions/src/base/porte-requetes.js');
    m.stockage.ecrire = async () => { throw new ErreurPorte(409, 'Duplicate', 'existe'); };
    assert.equal((await m.service.executer(APPELANT, demande())).lecture, 'en_attente');
    const c = monter();
    const brut = c.cx.interroger;
    c.cx.interroger = async (sql, v) => {
      if (sql.startsWith('insert into public.factures_scans')) { await brut(sql, v); const e = new Error('doublon'); e.code = '23505'; throw e; }
      return brut(sql, v);
    };
    const r = await c.service.executer(APPELANT, demande());
    assert.deepEqual([r.doublon, r.facture_id, c.scans.length], [true, ID(1), 1]);
  });

  test('plafond : 429 avec un message clair, rien de rangé', async () => {
    for (const compte of [{ heure: 60, jour: 60 }, { heure: 0, jour: 200 }]) {
      const m = monter({ compte });
      await assert.rejects(m.service.executer(APPELANT, demande()), (e) => e.statut === 429 && /par heure/.test(e.message));
      assert.deepEqual([m.scans.length, m.fichiers.size], [0, 0]);
    }
  });

  test('l’assistant garde sa voie (Claude, ChatGPT)', async () => {
    for (const [acteur, role] of [['claude-ai-x', 'assistant:claude'], ['chatgpt-x', 'assistant:chatgpt']]) {
      const m = monter();
      const vus = [];
      const brut = m.cx.interroger;
      m.cx.interroger = async (sql, v) => { vus.push(JSON.stringify(v ?? [])); return brut(sql, v); };
      const a = creerAssistantAchats({ lireConfiguration: async () => CONFIG, estCompteAutorise: async () => true, lireConnexion: async () => null, ouvrirConnexion: async () => m.cx, stockage: m.stockage, lireSecret: async () => 'cle-fausse' });
      assert.equal((await a.deposerFacture({ octets: PDF, nom: 'f.pdf', email: 'lea@exemple.test', acteur })).statut, 200);
      assert.ok(vus.some((v) => v.includes(role)), role);
    }
  });

  test('la route de la porte sert l’ajout à l’écran seulement', async () => {
    const m = monter();
    const porte = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'k'.repeat(40), ouvrirConnexion: async () => m.cx, stockage: m.stockage, estCompteAutorise: async () => true,
      verifierJeton: async () => ({ email: 'lea@exemple.test', email_verified: true, role: 'authenticated', espace_base: 'esp-a' }), serviceAjout: m.service,
    });
    const appeler = async (entetes) => {
      const rep = { code: 200, corps: null, set() { return this; }, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.corps = o; return this; }, send(o) { this.corps = typeof o === 'string' ? JSON.parse(o) : o; return this; }, end(o) { if (o) this.corps = JSON.parse(o); return this; } };
      const headers = Object.fromEntries(Object.entries(entetes));
      await porte({ method: 'POST', url: '/action/achats_ajouter_facture', originalUrl: '/action/achats_ajouter_facture', headers, get: (n) => headers[n.toLowerCase()], body: question() }, rep);
      return rep;
    };
    const ecran = await appeler({ authorization: 'Bearer jeton' });
    assert.deepEqual([ecran.code, ecran.corps.moteur], [200, 'notre_code']);
    assert.equal((await appeler({ 'x-porte-cle': 'k'.repeat(40) })).code, 403);
  });

  test('la routine lit un ajout direct, et note le coût du premier appel avant de lancer le secours', async () => {
    const m = monter();
    await m.service.executer(APPELANT, demande(Buffer.from(pdf({ texte: 'Facture FA-1 Fournisseur Exemple SARL Total TTC 120,00 EUR' }))));
    const ajout = m.scans[0];
    const octets = [...m.fichiers.values()][0];
    const couts = [];
    const lus = [];
    const cx = { liberer() {}, async interroger(sql, v = []) {
      if (sql.includes('order by s.rang limit $1')) return { rows: [{ id: ajout.id, facture_id: ajout.facture_id, fichier_path: ajout.fichier_path, piece_jointe: ajout.piece_jointe }] };
      if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
      if (sql.includes('statut_de_facture')) return { rows: [{ statut: 'a_valider' }] };
      if (sql.startsWith('insert into public.couts_ia')) couts.push(v[2]);
      if (sql.includes("'lecture:courrier', $1")) lus.push(v[0]);
      return { rows: [] };
    } };
    let notesAvantSecours = null;
    const client = { completer: async (a) => {
      if (a.modele === MODELE_SECOURS_FACTURES) notesAvantSecours = couts.length;
      return { texte: a.modele === MODELE_SECOURS_FACTURES ? '{"fournisseur":"X","numero":"1","date":"2026-01-01","total_ttc":1,"lignes":[]}' : 'illisible' };
    } };
    const s = creerServiceLecture({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: octets }) }, lireSecret: async () => 'x', creerClient: () => client });
    const bilan = await s.routine();
    assert.deepEqual([bilan.lus, notesAvantSecours, couts, lus], [1, 1, ['lecture', 'lecture_secours'], [`${ajout.id}/1`]]);
  });

  test('essais espacés : 8 minutes, 1 heure, 6 heures', () => assert.deepEqual([...ATTENTES_ESSAIS_MINUTES], [8, 60, 360]));

});

describe('Retrait de n8n (26/12/2026) : ce que l’écran dit d’une facture qui attend', () => {
  const facture = { id: 'f1', statut: 'a_valider', extraction_erreur: 'lecture non branchée', created_at: '2026-12-07T10:00:00Z' };

  test('RN8N-5 clé absente : la facture dit pourquoi elle attend', async () => {
    const r = await marquerAttenteLecture([facture], { etatLecture: async () => ({ en_attente: ['f1'], limite_atteinte: false, raison: 'cle_absente' }) });
    assert.equal(lecturePasFinie(r.liste[0]).phrase, 'La lecture attend : elle n’est pas réglée dans cet espace.');
  });

  test('RN8N-6 site de test : la facture qui attend le dit', async () => {
    const r = await marquerAttenteLecture([facture], { etatLecture: async () => ({ site_de_test: true }) });
    assert.equal(lecturePasFinie(r.liste[0]).phrase, 'La lecture ne tourne pas sur le site de test.');
  });
});
