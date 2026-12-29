// Sauvegarde du client (spec « sauvegardes et restauration », PR C1) : la fabrication, sans base ni service. L'essai devant une base jetable :
// outils/base/tester-sauvegarde-client.mjs (pas joué par GitHub). Données inventées seulement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { nomSuspect, classerColonne, sansSecrets, collectionEcartee, champEcarte } from '../functions/src/sauvegarde-client/secrets.js';
import { fabriquerSauvegarde, moisDeParis } from '../functions/src/sauvegarde-client/fabriquer.js';
import { lireBase, SQL_FACTURES, SQL_PDF_DES_FACTURES } from '../functions/src/sauvegarde-client/base.js';
import { lireZip } from '../functions/src/excel-commun/zip-classeur.js';

test('C1-1 un nom qui ressemble à un jeton, une clé, un secret ou un mot de passe est écarté s’il n’est pas classé', () => {
  for (const n of ['jeton', 'refresh_token', 'refreshToken', 'client_secret', 'mot_de_passe', 'motDePasse', 'password', 'apiKey', 'cle_api', 'cle_privee', 'webhook_url', 'cookie']) {
    assert.equal(champEcarte(n), true, n);
    assert.equal(classerColonne('t', n), 'non_classee', n);
  }
  assert.equal(classerColonne('t', 'cle'), 'non_classee');
  for (const n of ['nom_secret', 'jetons_entree', 'article', 'article_cle_usage', 'siren', 'iban']) assert.equal(champEcarte(n), false, n);
  assert.equal(nomSuspect('cle'), false);
  assert.equal(nomSuspect('cle', true), true);
});

test('C1-2 les secrets sont écartés à toute profondeur, et les collections fermées ne sont pas lues', () => {
  assert.deepEqual(sansSecrets({ a: 1, b: [{ jeton: 'x', c: 2 }], d: { password: 'y' } }), { a: 1, b: [{ c: 2 }], d: {} });
  for (const c of ['mcp_oauth', 'mcp_codes', 'mcp_limites', 'plateforme_cles', 'mes_jetons']) assert.equal(collectionEcartee(c), true, c);
  for (const c of ['crm_personnes', 'devis_articles', 'documents_stockes']) assert.equal(collectionEcartee(c), false, c);
});

test('C1-3 aucune colonne des migrations au nom de secret sans classement', () => {
  const dossier = new URL('../outils/base/migrations/', import.meta.url);
  const nonClassees = new Set();
  for (const f of readdirSync(dossier).filter((x) => x.endsWith('.sql'))) {
    const sql = readFileSync(new URL(f, dossier), 'utf8').replace(/--.*$/gm, '');
    const blocs = [...sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\s*\);/gi)].map((m) => [m[1], m[2]]);
    const ajouts = [...sql.matchAll(/alter table (?:if exists )?(?:public\.)?(\w+)\s+add column (?:if not exists )?(\w+)\s/gi)].map((m) => [m[1], `\n${m[2]} x`]);
    for (const [table, corps] of [...blocs, ...ajouts]) {
      for (const m of corps.matchAll(/(?:^|\n|,)\s*(\w+)\s+(?:text|uuid|bytea|jsonb?|integer|bigint|boolean|x)\b/g)) {
        if (classerColonne(table, m[1]) === 'non_classee') nonClassees.add(`${table}.${m[1]}`);
      }
    }
  }
  assert.deepEqual([...nonClassees].sort(), [], 'classer chaque colonne dans functions/src/sauvegarde-client/secrets.js');
});

// Fausse base : répond au catalogue, aux tables et aux factures, et note les requêtes.
function fausseBase({ panne = false, oubliees = 0 } = {}) {
  const requetes = [];
  const col = (table, colonne, type = 'text', clePrimaire = false) => ({ table, colonne, type, cle_primaire: clePrimaire });
  const interroger = async (sql, valeurs) => {
    requetes.push([sql, valeurs]);
    if (sql.includes('from pg_policy')) return { rows: [{ n: oubliees }] };
    if (sql.includes('from pg_class c')) return { rows: [col('factures_identite', 'espace_id'), col('factures_identite', 'id', 'uuid', true), col('factures_identite', 'montant', 'numeric'),
      col('factures_identite', 'note'), col('factures_identite', 'jeton'), col('factures_identite', 'detail', 'jsonb'), col('factures_scans', 'espace_id'), col('factures_scans', 'id', 'uuid', true), col('factures_scans', 'fichier_path')] };
    if (sql.includes('as t where')) {
      if (panne) throw new Error('panne');
      return { rows: sql.includes('"factures_scans"') ? [{ id: 's1', fichier_path: 'factures/absent.pdf' }]
        : [{ id: 'f1', montant: '1234.5678', note: '=1+1', detail: '{"jeton":"SECRET","ok":"factures/a.pdf"}' }] };
    }
    if (sql.includes('v_factures_detail')) return { rows: [{ id: 'f1', fournisseur: 'Bois <Exemple> & Fils', numero: '00012', date_facture: '2026-12-15', type_document: 'avoir', montant_ht: '100.00', montant_tva: '20.00', montant_ttc: '120.00', chantier: null, statut: 'acceptée' }] };
    if (sql.includes('factures_pdf_joints')) return { rows: [{ facture_id: 'f1', fichier_path: 'factures/a.pdf' }] };
    return { rows: [] };
  };
  return { interroger, requetes };
}

const doc = (path, donnees, sous = []) => ({ path, get: async () => ({ exists: donnees !== null, data: () => donnees }), listCollections: async () => sous });
const collection = (path, docs) => ({ id: path.split('/').at(-1), path, listDocuments: async () => docs });
const firestore = {
  listCollections: async () => [
    collection('crm_personnes', [doc('crm_personnes/p1', { nom: 'Camille', solde: 1.5, cree: { toDate: () => new Date('2026-12-01T10:00:00Z') }, refreshToken: 'SECRET' })]),
    collection('village_utilisateurs', [doc('village_utilisateurs/u1', null, [collection('village_utilisateurs/u1/batiments', [doc('village_utilisateurs/u1/batiments/b1', { sorte: 'puits' })])])]),
    collection('mcp_oauth', [doc('mcp_oauth/x', { acces: 'SECRET' })]),
  ],
};
const stockage = { lister: async () => [{ nom: 'factures/a.pdf', taille: 3, empreinte: 'e1' }, { nom: 'logos/l.png', taille: 4, empreinte: 'e2' }] };

async function fabriquer(base = fausseBase()) {
  const sorties = new Map();
  const bilan = await fabriquerSauvegarde({ interroger: base.interroger, espace: 'espace-a', firestore, stockage, maintenant: new Date('2026-12-31T23:30:00Z'), ecrire: async (c, b) => { sorties.set(c, b); } });
  return { sorties, bilan, lire: (c) => sorties.get(`Données 2027-01/${c}`).toString('utf8'), base };
}

test('C1-4 le dossier du mois (heure de Paris) et ses fichiers', async () => {
  assert.equal(moisDeParis(new Date('2026-12-31T23:30:00Z')), '2027-01');
  const { sorties, bilan } = await fabriquer();
  assert.deepEqual([...sorties.keys()].map((c) => c.replace('Données 2027-01/', '')), ['Tables/factures_identite.csv', 'Tables/factures_scans.csv', 'Réglages/crm_personnes.csv',
    'Réglages/village_utilisateurs--batiments.csv', 'Factures.xlsx', 'Liste des fichiers.csv']);
  assert.deepEqual(bilan.fichiers.map((f) => f.chemin), ['Fichiers/factures/a.pdf', 'Fichiers/logos/l.png']);
  assert.deepEqual(bilan.absents, ['factures/absent.pdf']);
  assert.deepEqual(bilan.ecartes, ['factures_identite.jeton', 'mcp_oauth']);
});

test('C1-5 CSV pour Excel français, sans aucun secret', async () => {
  const { sorties, lire } = await fabriquer();
  assert.ok(lire('Tables/factures_identite.csv').startsWith('﻿espace_id;id;montant;note;detail\r\n'));
  assert.match(lire('Tables/factures_identite.csv'), /f1;1234,5678;'=1\+1;/);
  assert.match(lire('Réglages/crm_personnes.csv'), /chemin du document;cree;nom;solde\r\ncrm_personnes\/p1;2026-12-01T10:00:00\.000Z;Camille;1,5/);
  for (const [c, b] of sorties) if (c.endsWith('.csv')) assert.ok(!b.toString('utf8').includes('SECRET'), c);
});

test('C1-6 la liste des fichiers dit avec quelle ligne va chaque fichier, et lesquels manquent', async () => {
  const liste = (await fabriquer()).lire('Liste des fichiers.csv');
  assert.match(liste, /Fichiers\/factures\/a\.pdf;oui;factures_identite;f1;detail/);
  assert.match(liste, /Fichiers\/logos\/l\.png;oui;;;\r\n/);
  assert.match(liste, /Fichiers\/factures\/absent\.pdf;non;factures_scans;s1;fichier_path/);
});

test('C1-7 Factures.xlsx : lisible, dates et montants en nombres, nom du PDF', async () => {
  const zip = lireZip((await fabriquer()).sorties.get('Données 2027-01/Factures.xlsx'));
  const feuille = zip.lire('xl/worksheets/sheet1.xml').toString('utf8');
  assert.match(feuille, /<c r="A2" s="2"><v>46371<\/v>/);
  assert.match(feuille, /<c r="G2" s="3"><v>120<\/v>/);
  assert.match(feuille, /Bois &lt;Exemple&gt; &amp; Fils/);
  assert.match(feuille, /00012/);
  assert.match(feuille, /Fichiers\/factures\/a\.pdf/);
});

test('C1-8 la base est lue en lecture seule, rôle et espace posés ; une panne n’écrit rien', async () => {
  const { base } = await fabriquer();
  assert.deepEqual([0, 1, 3].map((i) => base.requetes[i][0].split(' ').slice(0, 3).join(' ')), ['begin isolation level', 'set local role', 'select set_config(\'app.espace_id\', $1,']);
  assert.match(base.requetes[2][0], /from pg_policy/);
  assert.equal(base.requetes.at(-1)[0], 'commit');
  for (const [s, v] of base.requetes.filter(([s]) => s.includes(' as t where'))) { assert.match(s, /where t\.espace_id = \$1/); assert.deepEqual(v, ['espace-a']); }
  await assert.rejects(lireBase(fausseBase().interroger, ''), /espace obligatoire/);
  const enPanne = fausseBase({ panne: true });
  const ecrits = [];
  await assert.rejects(fabriquerSauvegarde({ interroger: enPanne.interroger, espace: 'espace-a', firestore, stockage, ecrire: async (c) => ecrits.push(c) }), /panne/);
  assert.deepEqual(ecrits, []);
  assert.equal(enPanne.requetes.at(-1)[0], 'rollback');
});

test('C1-11 une règle d’accès qui cacherait une table à la sauvegarde arrête tout, avant la moindre lecture de table', async () => {
  const base = fausseBase({ oubliees: 1 });
  await assert.rejects(lireBase(base.interroger, 'espace-a'), { code: 'regles_a_rejouer' });
  assert.ok(!base.requetes.some(([s]) => s.includes(' as t')));
  assert.equal(base.requetes.at(-1)[0], 'rollback');
});

test('C1-10 les requêtes écrites à la main sont celles que la base d’essai joue avec le rôle de sauvegarde (241)', () => {
  const plat = (t) => t.replace(/\s+/g, ' ').trim();
  const essai = plat(readFileSync(new URL('../outils/base/tests/241_sauvegarde_factures.sql', import.meta.url), 'utf8'));
  for (const sql of [SQL_FACTURES, SQL_PDF_DES_FACTURES]) assert.ok(essai.includes(plat(sql)), 'recopier la requête de base.js dans le test 241');
});
