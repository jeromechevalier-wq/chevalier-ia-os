// « + Facture » et ajouter_facture_achat par notre moteur (07/12/2026) : rangement immédiat, lecture en arrière-plan, même fichier jamais deux fois, appels coupés notés.
// Faux `pg`, faux stockage, faux réseau : aucune base réelle, aucun appel d'IA. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { creerServiceAjout, referenceAjout, ORIGINE_AJOUT_DIRECT } from '../functions/src/base/ajout-facture.js';
import { validerConfiguration, creerStockageGcs } from '../functions/src/base/porte-base.js';
import { lireFacture, JETONS_SORTIE_MAX, ERREUR_REPONSE_COUPEE, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES } from '../functions/src/base/lecture-factures/moteur.js';
import { creerClientIA } from '../functions/src/base/lecture-factures/client-ia.js';
import { DELAIS_IA_ROUTINE, BUDGET_ROUTINE_MS, DELAI_ESSAI_MINUTES } from '../functions/src/base/lecture-courrier.js';
import { creerActions } from '../js/os/actions-metier.js';
import { envoyerFacture } from '../js/modules/achatsfactures/upload.js';
import { pastillesCarte } from '../js/modules/achatsfactures/logique.js';
import { creerAssistantAchats } from '../functions/src/base/assistant-achats.js';
import { pdf } from './_pdf-essai.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
const ID = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 0x20), Buffer.from('\n%%EOF\n')]);
const APPELANT = { voie: 'navigateur', email: 'lea@exemple.test' };
const demande = (octets = PDF) => ({ action: 'achats_ajouter_facture', nom: 'facture.pdf', contenu: octets.toString('base64') });

function monter({ moteur = 'notre_code', cle = 'cle-fausse' } = {}) {
  const fichiers = new Map();
  const scans = [];
  const stockage = {
    async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
    async memeContenu(b, prefixe, contenu) { return [...fichiers].filter(([n, c]) => n.startsWith(prefixe) && c.equals(contenu)).map(([n]) => n); },
  };
  const cx = {
    async interroger(sql, v = []) {
      if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur }] };
      if (sql.startsWith('insert into public.factures_scans')) {
        const s = { id: `s${scans.length + 1}`, facture_id: ID(scans.length + 1), cree_le: '2026-12-07T10:00:00Z', source_nom: v[0], source_ref: v[1], fichier_path: v[2], piece_jointe: v[3], erreur: v[4] };
        scans.push(s); return { rows: [s] };
      }
      if (sql.includes('s.source_ref = $2')) return { rows: scans.filter((s) => s.source_nom === v[0] && s.source_ref === v[1]) };
      if (sql.includes('s.fichier_path = any')) return { rows: scans.filter((s) => v[0].includes(s.fichier_path)) };
      return { rows: [] };
    },
    liberer() {},
  };
  const service = creerServiceAjout({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => cx, stockage, lireSecret: async () => cle });
  return { service, fichiers, scans, stockage, cx };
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

  test('le même fichier arrivé par une AUTRE voie (n8n, Courrier) : refusé, avec ou sans notre moteur', async () => {
    for (const moteur of ['notre_code', 'n8n']) {
      const m = monter({ moteur });
      m.fichiers.set('factures/ancien/chemin.pdf', PDF);
      m.scans.push({ id: 's0', facture_id: 'f0', source_nom: 'n8n', source_ref: 'x', fichier_path: 'ancien/chemin.pdf', cree_le: '2026-12-01T00:00:00Z' });
      const r = await m.service.executer(APPELANT, demande());
      assert.deepEqual([r.doublon, r.facture_id, m.scans.length], [true, 'f0', 1], moteur);
    }
  });

  test('interrupteur « n8n » ou clé absente : réponse « n8n », rien n\'est écrit', async () => {
    for (const options of [{ moteur: 'n8n' }, { cle: '' }]) {
      const m = monter(options);
      assert.deepEqual(await m.service.executer(APPELANT, demande()), { ok: true, moteur: 'n8n' });
      assert.deepEqual([m.scans.length, m.fichiers.size], [0, 0]);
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
    const pire = DELAIS_IA_ROUTINE.controle + 20_000 + Math.max(DELAIS_IA_ROUTINE.principal + DELAIS_IA_ROUTINE.secours, DELAIS_IA_ROUTINE.seul);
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
  const actions = (porte) => { const appels = []; return { appels, deposerFacture: async (c) => { appels.push(['porte', c.nom]); return porte; }, ajouterFacture: async () => { appels.push(['n8n']); return { ok: true, facture_id: 'n1' }; } }; };

  test('notre moteur : n8n n\'est pas appelé, la lecture est annoncée en attente', async () => {
    const a = actions({ ok: true, moteur: 'notre_code', facture_id: 'f1' });
    const r = await envoyerFacture(f(), { actions: a });
    assert.deepEqual([r.factureId, r.lectureEnAttente, a.appels], ['f1', true, [['porte', 'facture.pdf']]]);
  });

  test('doublon dit par la porte : erreur « déjà ajoutée », n8n pas appelé', async () => {
    const a = actions({ ok: true, doublon: true, facture_id: '00000000-0000-4000-8000-000000000001', cree_le: null });
    await assert.rejects(envoyerFacture(f(), { actions: a }), (e) => e.code === 'doublon' && e.factureId.endsWith('001'));
    assert.equal(a.appels.length, 1);
  });

  test('espace n8n, ou porte sans ce geste : l\'ancien chemin', async () => {
    for (const porte of [{ ok: true, moteur: 'n8n' }, null]) {
      const a = actions(porte);
      assert.equal((await envoyerFacture(f(), { actions: a })).factureId, 'n1');
      assert.deepEqual(a.appels.map((x) => x[0]), ['porte', 'n8n']);
    }
  });

  test('base Supabase : la porte n\'est jamais appelée ; porte ancienne (action inconnue) : null', async () => {
    const creer = (adresseBase, action) => creerActions({ lireConnexion: () => ({ adresseBase, webhooks: {} }), demanderTicket: async () => 't', action });
    assert.equal(await creer('https://x.supabase.co', async () => { throw new Error('jamais'); }).deposerFacture({}), null);
    assert.equal(await creer('https://base.exemple.test', async () => { const e = new Error('Action inconnue.'); e.code = 'action_inconnue'; throw e; }).deposerFacture({}), null);
  });

  test('une facture pas encore lue est « Lecture en attente », pas « Lecture impossible »', () => {
    assert.deepEqual(pastillesCarte({ statut: 'a_valider', extraction_erreur: 'lecture non branchée' }).map((p) => p.libelle), ['Lecture en attente']);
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

  test('espace n8n : sans adresse réglée, le lien est refusé comme avant', async () => {
    await assert.rejects(assistant(monter({ moteur: 'n8n' })).verifierAjout({ email: 'lea@exemple.test' }), (e) => e.code === 'adresse');
  });
});
