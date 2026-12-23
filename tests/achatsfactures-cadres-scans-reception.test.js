// T56 : les cadres jaunes d'un scan se posent seuls à la réception (functions/src/base/cadres-scans-reception.js, cadres-scans-marques.js). Critères RS-1 à RS-21.
// Rien de réel : fausse base, réserve de fichiers en mémoire, OCR et rangées de l'IA DONNÉS, aucun appel. La vraie requête et les vrais rôles : outils/base/tester-lecture.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SQL_LIGNES_POUR_REPERES } from '../functions/src/base/factures-reperes.js';
import { SQL_DEPENSE_CADRES, encadrerScan } from '../functions/src/base/cadres-scans-lot.js';
import { creerRoutineCadresScans, SQL_RECUES_SANS_CADRE, SQL_COUT_RECEPTION, SQL_DEPENSE_DU_MOIS, CADRES_RECEPTION_DEPUIS, ATTENTE_MS, ATTENTES_REFUS_MS, REFUS_DE_SUITE_MAX, ESSAIS_PANNE_MAX } from '../functions/src/base/cadres-scans-reception.js';
import { creerMarquesAppels, APPEL_EN_COURS_MS } from '../functions/src/base/cadres-scans-marques.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { fausseBase, cadre, CONFIG } from './_refaire-cadres-base.js';

const lireDepot = (f) => fs.readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
const euros = (n) => n.toFixed(2).replace('.', ',');
const MONTANTS = [600, 300];
/** Le mois civil d'un instant, à Paris (« 2026-12 »). */
const moisParis = (t) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(new Date(t));
const mot = (t, x, y) => ({ t, cadre: { x, y, l: 0.1, h: 0.015 } });
const OCR = async () => [[[mot('REF-1', 0.05, 0.5), mot(euros(600), 0.8, 0.5)], [{ t: euros(300), cadre: { x: 0.8, y: 0.254, l: 0.08, h: 0.012 } }]]];
const OCR_COMPLET = async () => [[[mot('REF-1', 0.05, 0.5), mot(euros(600), 0.8, 0.5)], [mot('REF-2', 0.05, 0.25), mot(euros(300), 0.8, 0.25)]]];
const RANGEES = [{ page: 1, box_2d: [500, 50, 515, 900], cellules: ['REF-1', euros(600)] }, { page: 1, box_2d: [250, 100, 270, 900], cellules: ['REF-2', euros(300)] }];

/** Tout un espace : base, réserve de fichiers, réglage du plafond, IA. `fichier(id)` = le contenu du fichier d'une facture (par défaut, propre à chacune). */
function monde({ plafond = 1, depense = 0, ocr = OCR, genre = 'pdf_scanne', erreurIA = null, cle = 'cle-inventee' } = {}) {
  const e = fausseBase();
  const m = { e, plafond, depense, ocr, genre, erreurIA, cle, couts: [], erreurCout: null, appels: 0, ocrs: 0, contenus: new Map(), reserve: new Map(), erreurEcrire: null, erreurLireMarque: null, heure: Date.parse('2026-12-28T10:00:00Z'), journal: [], pendantAppel: null, moisDepense: '2026-12', parametres: [], ordre: [] };
  const ouvrirConnexion = async () => {
    const cx = await e.ouvrirConnexion();
    const base = cx.interroger;
    cx.interroger = async (sql, v = []) => {
      if (sql === SQL_RECUES_SANS_CADRE) {
        assert.deepEqual([cx.role, cx.lectureSeule], ['robot_lecture', true]);
        m.parametres.push(v);
        const sans = (f) => f.lignes.some((l) => l.active && !e.actifs(f.id).some((c) => c.ligne_id === l.id && c.nature === 'ligne'));
        return { rows: [...e.factures.values()].filter((f) => f.statut !== 'refusee' && f.fichier_path && !v[2].includes(f.id) && sans(f)).slice(0, v[3]).map((f) => ({ id: f.id })) };
      }
      if (sql === SQL_COUT_RECEPTION) {
        assert.deepEqual([cx.role, cx.lectureSeule], ['robot_lecture', false]);
        if (m.erreurCout) throw m.erreurCout;
        if (m.couts.some((c) => c.ref === v[9])) throw Object.assign(new Error('double'), { code: '23505' });
        m.couts.push({ facture: v[0], cout: v[6], ref: v[9], mois: moisParis(m.heure) }); m.ordre.push('cout');
        return { rows: [] };
      }
      if (sql === SQL_DEPENSE_DU_MOIS) {
        assert.deepEqual([cx.role, cx.lectureSeule], ['porte', true], 'la date d\'un coût ne se lit pas sous le rôle de lecture');
        const mois = moisParis(v[1]);
        return { rows: [{ total: (mois === m.moisDepense ? m.depense : 0) + m.couts.filter((c) => c.mois === mois).reduce((t, c) => t + (c.cout ?? v[0]), 0) }] };
      }
      if (sql === SQL_DEPENSE_CADRES) return { rows: [{ total: m.depense + m.couts.reduce((t, c) => t + (c.cout ?? v[0]), 0) }] };
      if (/factures_noter_reperes\(\$1/.test(sql)) m.ordre.push('cadres');
      const r = await base(sql, v);
      return sql === SQL_LIGNES_POUR_REPERES ? { rows: r.rows.map((l) => ({ ...l, reference_fournisseur: `REF-${l.position}`, montant_ht: MONTANTS[l.position - 1] })) } : r;
    };
    return cx;
  };
  const stockage = {
    async lire(_b, nom) {
      if (nom.startsWith('lecture-factures/')) { if (m.erreurLireMarque?.test(nom)) throw new Error('réserve en panne'); return m.reserve.has(nom) ? { contenu: m.reserve.get(nom) } : null; }
      const f = [...e.factures.values()].find((x) => nom.endsWith(x.fichier_path));
      return { contenu: Buffer.from(m.contenus.get(f?.id) ?? `%PDF-1.4 ${nom}`) };
    },
    async ecrire(_b, nom, contenu, { remplacer } = {}) {
      if (m.erreurEcrire?.test(nom)) throw new Error('réserve en panne');
      if (!remplacer && m.reserve.has(nom)) throw new ErreurPorte(409, 'deja_la', 'déjà là');
      m.reserve.set(nom, contenu);
    },
  };
  m.stockage = stockage; m.ouvrirConnexion = ouvrirConnexion;
  const creerClient = () => ({ async completer(d) {
    m.appels += 1; m.ordre.push('appel');
    if (m.pendantAppel) await m.pendantAppel();
    if (m.erreurIA) throw m.erreurIA;
    const refus = m.refus?.(Buffer.from(/base64,([A-Za-z0-9+/=]+)/.exec(JSON.stringify(d.messages))[1], 'base64').toString());
    if (refus) throw refus;
    return { texte: JSON.stringify({ rangees: RANGEES }), modele: 'essai/vision', jetons_entree: 1, jetons_sortie: 1, id: `gen-${m.appels}`, cout_dollars: 0.02 };
  } });
  /** Une instance de la fonction (la mémoire repart à zéro à chaque nouvelle instance). */
  m.instance = () => creerRoutineCadresScans({ lireConfiguration: async () => CONFIG, ouvrirConnexion, stockage, lireSecret: async () => m.cle, creerClient, maintenant: () => m.heure, journal: (x) => m.journal.push(x),
    donnees: { document: async () => { if (m.plafond === 'panne') throw new Error('panne'); return { reperes_ia_plafond_eur: m.plafond }; } },
    lireOCR: async (...a) => { m.ocrs += 1; return m.ocr(...a); }, trier: async () => ({ genre: m.genre, tri: { pages: 1 } }) });
  m.routine = m.instance();
  m.passage = () => m.routine.passage();
  m.places = (id) => e.actifs(id).filter((c) => c.nature === 'ligne').map((c) => c.y).sort();
  return m;
}
const statut = (n) => Object.assign(new Error('refus'), { statut: n });

describe('à la réception', () => {
  test('RS-1 un scan reçu : l\'OCR, UN appel, le coût rangé avant les cadres, les cadres posés sans aucun clic, une ligne de journal au nom du robot ; ensuite plus rien', async () => {
    const m = monde(); const id = m.e.ajouterFacture();
    const r = await m.passage();
    assert.deepEqual([r.vues, r.posees, r.cadres >= 2, r.appels, m.appels, m.couts.length], [1, 1, true, 1, 1, 1]);
    assert.deepEqual(m.places(id), [0.25, 0.5]);
    assert.deepEqual(m.ordre, ['appel', 'cout', 'cadres']);
    assert.deepEqual([m.e.journal.length, m.e.journal[0].qui, m.e.journal[0].apres.demandee_par_ou], [1, 'robot:lecture', 'reception']);
    assert.equal((await m.passage()).motif, 'aucun_scan');
    assert.equal(m.appels, 1);
  });
  test('RS-2 l\'OCR suffit : aucun appel payant ; la clé absente n\'y change rien', async () => {
    const m = monde({ ocr: OCR_COMPLET, cle: '' }); const id = m.e.ajouterFacture();
    await m.passage();
    assert.deepEqual([m.places(id), m.appels, m.couts.length], [[0.25, 0.5], 0, 0]);
  });
  test('RS-3 plafond atteint (dépenses passées comprises) : les cadres de l\'OCR sont posés, aucun appel, la facture ne bouge pas ; plafond relevé : elle reprend seule, pour un seul appel', async () => {
    const m = monde({ depense: 0.95 }); const id = m.e.ajouterFacture();
    const avant = JSON.stringify(m.e.factures.get(id));
    const r = await m.passage();
    assert.deepEqual([r.arret, r.attendent, m.appels, m.places(id)], ['plafond', 1, 0, [0.5]]);
    assert.equal(JSON.stringify(m.e.factures.get(id)), avant);
    await m.passage();
    assert.equal(m.ocrs, 1, 'tant que le plafond est atteint, elle n\'est pas rouverte');
    m.plafond = 2;
    await m.instance().passage();   // même après un redémarrage
    assert.deepEqual([m.appels, m.places(id)], [1, [0.25, 0.5]]);
  });
  test('RS-4 le plafond est relu avant CHAQUE appel : la place d\'un seul appel, deux factures, un seul appel', async () => {
    const m = monde({ depense: 0.93 }); m.e.ajouterFacture(); m.e.ajouterFacture();
    const r = await m.passage();
    assert.deepEqual([m.appels, r.arret, r.attendent], [1, 'plafond', 1]);
  });
  test('RS-19 le plafond est PAR MOIS : la dépense des mois passés ne compte pas', async () => {
    const m = monde({ depense: 9 }); m.moisDepense = '2026-11'; const id = m.e.ajouterFacture();
    await m.passage();
    assert.deepEqual([m.appels, m.places(id)], [1, [0.25, 0.5]]);
  });
  test('RS-20 plafond du mois atteint : dit au journal, encore atteint le 31 à 23 h 30 à Paris ; à 0 h 30 le 1er (encore le 31 en heure universelle), la facture reprend seule, sans relever le plafond', async () => {
    const m = monde({ depense: 1 }); const id = m.e.ajouterFacture();
    await m.passage();
    assert.equal(m.journal.at(-1).arret, 'plafond_du_mois');
    m.heure = Date.parse('2026-12-31T22:30:00Z'); await m.passage();
    assert.deepEqual([m.appels, m.places(id)], [0, [0.5]]);
    m.heure = Date.parse('2026-12-31T23:30:00Z'); await m.passage();
    assert.deepEqual([m.appels, m.places(id)], [1, [0.25, 0.5]]);
  });
  test('RS-21 un fichier déjà payé ne l\'est jamais une seconde fois un autre mois : lu, il ressert ; issue inconnue, il n\'est pas rappelé', async () => {
    for (const erreurIA of [null, new Error('délai')]) {
      const m = monde({ erreurIA }); const a = m.e.ajouterFacture(); m.contenus.set(a, '%PDF meme');
      await m.passage();
      m.erreurIA = null; m.heure = Date.parse('2027-01-15T10:00:00Z');
      const b = m.e.ajouterFacture(); m.contenus.set(b, '%PDF meme');
      await m.instance().passage();
      assert.deepEqual([m.appels, m.couts.length, m.places(b)], [1, 1, erreurIA ? [0.5] : [0.25, 0.5]]);
    }
  });
  test('RS-5 réglage du plafond illisible, ou clé absente : aucun appel, les cadres de l\'OCR sont posés, la suite reprend seule', async () => {
    for (const [cassé, réparé, mot2] of [[{ plafond: 'panne' }, { plafond: 1 }, 'plafond_illisible'], [{ cle: '' }, { cle: 'cle-inventee' }, 'cle_ia_absente']]) {
      const m = monde(cassé); const id = m.e.ajouterFacture();
      assert.equal((await m.passage()).arret, mot2);
      assert.deepEqual([m.appels, m.places(id)], [0, [0.5]]);
      Object.assign(m, réparé); m.heure += ATTENTE_MS;
      await m.passage();
      assert.deepEqual([m.appels, m.places(id)], [1, [0.25, 0.5]]);
    }
  });
});

describe('jamais deux appels payants pour la même pièce', () => {
  test('RS-6 le même fichier reçu deux fois : un seul appel, les deux factures ont leurs cadres', async () => {
    const m = monde(); const a = m.e.ajouterFacture(); const b = m.e.ajouterFacture();
    m.contenus.set(a, '%PDF meme').set(b, '%PDF meme');
    await m.passage();
    assert.deepEqual([m.appels, m.couts.length, m.places(a), m.places(b)], [1, 1, [0.25, 0.5], [0.25, 0.5]]);
  });
  test('RS-7 délai dépassé (peut-être facturé) : compté au prix prudent, les cadres de l\'OCR posés, JAMAIS refait seul ; la commande d\'une personne le rattrape', async () => {
    const m = monde({ erreurIA: new Error('délai') }); const id = m.e.ajouterFacture();
    await m.passage();
    assert.deepEqual([m.appels, m.couts.length, m.couts[0].cout, m.places(id)], [1, 1, null, [0.5]]);
    assert.ok(m.journal.some((j) => j.code === 'ia_en_panne' && j.factureId === id), 'la facture à rattraper est nommée');
    m.erreurIA = null; m.heure += 24 * ATTENTE_MS;
    await m.instance().passage();
    assert.equal(m.appels, 1);
    const { creerAccesBase } = await import('../functions/src/base/porte-base.js');
    const r = await encadrerScan({ acces: creerAccesBase({ ouvrirConnexion: async () => { const cx = await m.ouvrirConnexion(); const f = cx.interroger; cx.interroger = (sql, v) => (/insert into public\.couts_ia/.test(sql) ? { rows: [] } : f(sql, v)); return cx; } }),
      config: CONFIG, stockage: m.stockage, factureId: id, mode: 'pour_de_bon', qui: 'personne@exemple.test', lot: 'script-essai', permis: async () => null, source: 'essai',
      client: { completer: async () => ({ texte: JSON.stringify({ rangees: RANGEES }), modele: 'essai/vision', id: 'gen-main', cout_dollars: 0.02 }) },
      marques: creerMarquesAppels({ stockage: m.stockage, bucket: CONFIG.bucket, maintenant: () => m.heure }), reprendrePerdus: true, lireOCR: OCR, trier: async () => ({ genre: 'pdf_scanne', tri: { pages: 1 } }) });
    assert.deepEqual([r.lecture, m.places(id)], ['rangee', [0.25, 0.5]], JSON.stringify(r));
  });
  test('RS-8 la fonction coupée en plein appel : la marque posée avant suffit, aucun second appel, ni tout de suite ni plus tard', async () => {
    const m = monde(); const id = m.e.ajouterFacture();
    let entre; const appelLance = new Promise((r) => { entre = r; });
    m.pendantAppel = () => { entre(); return new Promise(() => {}); };
    m.passage();   // ne finira jamais, comme une fonction tuée
    await appelLance;
    m.pendantAppel = null;
    assert.equal((await m.instance().passage()).arret, 'appel_en_cours');
    m.heure += ATTENTE_MS + APPEL_EN_COURS_MS;
    await m.instance().passage();
    assert.deepEqual([m.appels, m.places(id)], [1, [0.5]]);
    assert.deepEqual(m.couts.map((c) => c.cout), [null], 'l\'appel coupé, peut-être payé, est compté une fois au prix prudent');
    m.heure += ATTENTE_MS; await m.instance().passage();
    assert.deepEqual([m.appels, m.couts.length], [1, 1]);
  });
  test('RS-15 un 400 qui dure sur UNE facture (la plus ancienne) : les autres sont servies dans le même passage et les suivants, elle est reprise un nombre limité de fois, puis abandonnée et nommée', async () => {
    const m = monde(); const a = m.e.ajouterFacture(); const b = m.e.ajouterFacture();
    m.refus = (contenu) => (contenu.includes('REFUSE') ? statut(400) : null); m.contenus.set(a, '%PDF REFUSE');
    await m.passage();
    assert.deepEqual([m.places(a), m.places(b), m.appels], [[0.5], [0.25, 0.5], 2]);
    const c = m.e.ajouterFacture(); m.heure += ATTENTE_MS;
    await m.passage();
    assert.deepEqual([m.places(c), m.appels], [[0.25, 0.5], 4]);
    for (let i = 0; i < 24 * 10; i += 1) { m.heure += ATTENTE_MS; await (i % 7 ? m.routine : m.instance()).passage(); }
    assert.deepEqual([m.appels, m.couts.length], [ATTENTES_REFUS_MS.length + 1 + 2, 2], 'reprises comptées, rien de payé pour elle');
    assert.ok(m.journal.some((j) => j.code === 'refus_propre' && j.factureId === a));
  });
  test('RS-16 un refus d\'apparence générale (403) qui ne touche qu\'une facture : elle passe après les autres, ne les bloque pas, et finit abandonnée', async () => {
    const m = monde(); const a = m.e.ajouterFacture(); const b = m.e.ajouterFacture();
    m.refus = (contenu) => (contenu.includes('REFUSE') ? statut(403) : null); m.contenus.set(a, '%PDF REFUSE');
    await m.passage();
    assert.deepEqual(m.places(b), [0.5], 'général en apparence : plus d\'appel dans ce passage');
    m.heure += 2 * 60_000; await m.passage();
    assert.deepEqual(m.places(b), [0.25, 0.5], 'servie deux minutes après, pas une heure');
    for (let i = 0; i < 10; i += 1) { const x = m.e.ajouterFacture(); m.heure += 24 * ATTENTE_MS; await m.passage(); assert.deepEqual(m.places(x), [0.25, 0.5]); }
    assert.equal(m.appels - m.couts.length, 1 + ATTENTES_REFUS_MS.length + 1);
  });
  test('RS-17 l\'IA refuse tout (400 : réglage cassé) : peu d\'appels par passage, et tout reprend une fois réparé', async () => {
    const m = monde({ erreurIA: statut(400) }); const ids = Array.from({ length: 8 }, () => m.e.ajouterFacture());
    await m.passage();
    assert.equal(m.appels, REFUS_DE_SUITE_MAX);
    m.erreurIA = null; m.heure += ATTENTE_MS;
    await m.passage();
    for (const id of ids) assert.deepEqual(m.places(id), [0.25, 0.5]);
  });
  test('RS-18 coût payé mais pas rangé, puis redémarrage : le coût gardé dans la marque est rangé, une seule fois', async () => {
    const m = monde(); m.erreurCout = Object.assign(new Error('panne'), { code: 'ECONNRESET' }); const id = m.e.ajouterFacture();
    await m.passage();
    m.erreurCout = null; m.heure += ATTENTE_MS;
    await m.instance().passage();
    assert.deepEqual([m.appels, m.couts.length, m.couts[0]?.ref, m.places(id)], [1, 1, 'gen-1', [0.25, 0.5]]);
  });
  test('RS-9 refus net (crédit épuisé, trop de demandes) : rien n\'est compté, plus aucun appel dans ce passage, les suivantes ont leur OCR, celles qui n\'ont pas été appelées reprennent au passage suivant, la refusée une heure après', async () => {
    for (const s of [402, 429]) {
      const m = monde({ erreurIA: statut(s) }); const a = m.e.ajouterFacture(); const b = m.e.ajouterFacture();
      const r = await m.passage();
      assert.deepEqual([m.appels, m.couts.length, r.arret, m.places(a), m.places(b)], [1, 0, 'ia_refusee', [0.5], [0.5]]);
      m.erreurIA = null;
      await m.passage();
      assert.deepEqual([m.appels, m.places(a), m.places(b)], [2, [0.5], [0.25, 0.5]], 'jamais appelée : elle n\'attend pas une heure ; la refusée, si');
      m.heure += ATTENTE_MS;
      await m.passage();
      assert.deepEqual([m.appels, m.places(a), m.places(b)], [3, [0.25, 0.5], [0.25, 0.5]]);
    }
  });
  test('RS-10 la marque ne peut être ni lue ni posée : aucun appel', async () => {
    for (const panne of ['erreurEcrire', 'erreurLireMarque']) {
      const m = monde(); m[panne] = /\/appels\//; const id = m.e.ajouterFacture();
      assert.equal((await m.passage()).arret, 'marque_illisible');
      assert.deepEqual([m.appels, m.places(id)], [0, [0.5]]);
    }
  });
  test('RS-11 le coût payé ne se range pas : le passage s\'arrête, puis le coût est rangé une seule fois et les cadres sont posés sans repayer', async () => {
    const m = monde(); m.erreurCout = Object.assign(new Error('panne'), { code: 'ECONNRESET' });
    const a = m.e.ajouterFacture(); const b = m.e.ajouterFacture();
    assert.equal((await m.passage()).arret, 'erreur');
    assert.equal(m.appels, 1);
    m.erreurCout = null; m.heure += ATTENTE_MS;
    await m.passage();
    assert.deepEqual([m.appels, m.couts.length, new Set(m.couts.map((c) => c.ref)).size, m.places(a), m.places(b)], [2, 2, 2, [0.25, 0.5], [0.25, 0.5]]);
  });
});

describe('ce qui ne regarde pas la routine', () => {
  test('RS-12 PDF à texte, photo, facture déjà encadrée, rejetée, ou base vide : aucun appel ; une facture finie n\'est pas rouverte, même après un redémarrage', async () => {
    for (const genre of ['pdf_texte', 'image']) {
      const m = monde({ genre }); m.e.ajouterFacture();
      await m.passage(); await m.instance().passage();
      assert.deepEqual([m.appels, m.ocrs, m.reserve.size], [0, 0, 1]);
    }
    const m = monde();
    assert.equal((await m.passage()).motif, 'aucun_scan');
    m.e.ajouterFacture({ statut: 'refusee' });
    const f = m.e.ajouterFacture(); m.e.poser(f, cadre('ligne', 1)); m.e.poser(f, cadre('ligne', 2, { y: 0.6 }));
    assert.equal((await m.passage()).motif, 'aucun_scan');
    assert.equal(m.appels, 0);
  });
  test('RS-13 l\'OCR en panne : reprise toutes les heures, un nombre limité de fois, sans jamais bloquer les autres ni payer', async () => {
    const m = monde({ ocr: async () => { throw new Error('ocr'); } }); m.e.ajouterFacture(); m.e.ajouterFacture();
    for (let i = 0; i < ESSAIS_PANNE_MAX + 3; i += 1) { await m.passage(); m.heure += ATTENTE_MS; }
    assert.deepEqual([m.ocrs, m.appels], [2 * ESSAIS_PANNE_MAX, 0]);
  });
  test('RS-14 l\'existant n\'est pas payé d\'office, la lecture des factures n\'appelle pas la routine, la fonction est à part, absente chez les clients et dite', async () => {
    const m = monde(); m.e.ajouterFacture(); await m.passage();
    assert.equal(m.parametres[0][1], CADRES_RECEPTION_DEPUIS);
    assert.match(SQL_RECUES_SANS_CADRE, /lue_le >= \$2::timestamptz/);
    assert.match(SQL_COUT_RECEPTION, /'planifie'/);
    assert.ok(!lireDepot('functions/src/base/lecture-courrier.js').includes('cadres-scans-reception'));
    assert.match(lireDepot('functions/src/index.js'), /export const achatsCadresScansReception = onSchedule\(\s*\{[^}]*maxInstances: 1, concurrency: 1/);
    assert.match(lireDepot('.github/A-FAIRE.md'), /achatsCadresScansReception[^\n]*absent chez les clients/);
  });
});
