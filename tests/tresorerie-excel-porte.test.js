// Module Trésorerie, PR 7 : la PORTE de l'Excel (action `tresorerie_exporter_excel`, functions/src/base/tresorerie-base.js). Faux PostgreSQL, faux jeton : aucune base réelle, aucun réseau.
// Ce qu'on prouve : la voie (navigateur seule), la personne (contrôlée côté serveur, avant la base), la lecture seule, le contenu rendu (base64 d'un vrai .xlsx relu avec le lecteur du
// Prévisionnel), les refus en français sans montant ni nom. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €). Préfixe T-PR7.P.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceTresorerie, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, SQL_ECHEANCES, ACTIONS_TRESORERIE, ACTIONS_LECTURE_TRESORERIE, LIGNES_MAX, LIGNES_EXCEL_MAX, OCTETS_EXCEL_MAX, lireDonneesExcel, fabriquerExcelDepuis,
} from '../functions/src/base/tresorerie-base.js';
import { SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import { TYPE_XLSX } from '../functions/src/base/tresorerie-excel.js';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';
import { lireZip } from '../functions/src/excel-commun/zip-classeur.js';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const ADRESSE = 'alice@exemple.test';
const INTRUS = 'intrus@exemple.test';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const DEMANDE = { action: 'tresorerie_exporter_excel' };
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple|mdp-essai/.test(String(e.message));

let n = 0;
const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01', montant_signe: '-100.00',
    avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
const RESUME = { solde_saisi: '100000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '0.00', recu_depuis: '0.00', solde_calcule: '100000.00', a_payer_fin_mois: '100.00', nb_sans_date: 0, a_recevoir_fin_mois: '0.00', dont_en_retard: '0.00', va_rester: '99900.00', fin_mois: '2026-12-31' };
const SEMAINES = [{ rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '100.00', a_recevoir: '0.00', solde_fin: '99900.00' }];

function fausseBase({ lignes = [ligne({ montant_signe: '-1000.00' })], resume = RESUME, ouvert = true, aujourdhui = '2026-12-15', erreurSur = null } = {}) {
  const journal = [];
  const liberes = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (erreurSur === sql) { const e = new Error('détail interne 100,00 € Société A'); e.code = '57P01'; throw e; }
      if (sql === SQL_ACCES) return { rows: [{ ouvert }] };
      if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
      if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
      if (sql === SQL_ECHEANCES) return { rows: lignes };
      if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };   // 199 pas installée : aucune alerte
      if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };   // 200 pas installée : aucune alerte
      if (sql === SQL_PREVISION) return { rows: resume ? [resume] : [] };
      if (sql === SQL_PREVISION_SEMAINES) return { rows: SEMAINES };
      if (sql === SQL_PREVISION_LIGNES) return { rows: [] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer(casse) { liberes.push(casse); },
  });
  return { ouvrir, journal, liberes, sqls: () => journal.map((j) => j.sql) };
}
function service({ base = fausseBase(), tresorerie = [ADRESSE], evenements = [] } = {}) {
  const s = creerServiceTresorerie({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: [], journal: (e) => evenements.push(e) });
  return { s, base, evenements };
}
const lire = (p, voie = NAV()) => p.s.executer(voie, DEMANDE);
const ouvrirFichier = (r) => ouvrirClasseur(Buffer.from(r.contenu, 'base64'));

describe('T-PR7.P1 ce que la porte rend', () => {
  test('T-PR7.P1 un .xlsx en base64, son nom, son type ; relu, il a les onglets de janvier à décembre et la Prévision', async () => {
    const r = await lire(service());
    assert.equal(r.ok, true);
    assert.equal(r.nom, '2026-12-15 tresorerie.xlsx');
    assert.equal(r.mime, TYPE_XLSX);
    assert.equal(r.nb_mois, 12);
    assert.ok(/^[A-Za-z0-9+/]+=*$/.test(r.contenu), 'base64 pur : jamais un lien');
    assert.ok(!/https?:/.test(JSON.stringify(r)), 'aucune adresse web dans la réponse');
    const cl = ouvrirFichier(r);
    assert.equal(cl.feuilles.length, 13);
    assert.deepEqual(cl.feuilles.map((f) => f.nom).slice(-2), ['Décembre 2026', 'Solde à venir']);
    assert.ok(lireZip(Buffer.from(r.contenu, 'base64')).entrees.length >= 6);
  });
  test('T-PR7.P1 le montant de la base (texte « -1000.00 ») arrive dans le fichier au centime', async () => {
    const r = await lire(service());
    const cl = ouvrirFichier(r);
    const dec = cl.feuilles.find((f) => f.nom === 'Décembre 2026');
    assert.match(cl.texte(dec.chemin), /<c r="E5"[^>]*><v>-1000\.00<\/v><\/c>/);
  });
  test('T-PR7.P1 la réponse ne contient que : ok, nom, mime, contenu, nb_mois', async () => {
    assert.deepEqual(Object.keys(await lire(service())).sort(), ['contenu', 'mime', 'nb_mois', 'nom', 'ok']);
  });
  test('T-PR7.P1 la même lecture que l\'écran : les lectures sont SQL_AUJOURDHUI, SQL_ECHEANCES puis les trois vues de la prévision, en lecture seule', async () => {
    const p = service();
    await lire(p);
    const metier = p.base.sqls().filter((q) => q === SQL_AUJOURDHUI || q === SQL_ECHEANCES || /tresorerie_v_/.test(q));
    assert.deepEqual(metier, [SQL_AUJOURDHUI, SQL_ECHEANCES, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE]);   // 199 : les écarts, dans la même transaction
    for (const q of metier) assert.doesNotMatch(q, /\b(insert|update|delete|truncate|drop|alter)\b/i, q);
    assert.equal(p.base.liberes.length, 1);
  });
  test('T-PR7.P1 aucune base : aucune ligne, aucun solde : le fichier s\'ouvre quand même (Aucune facture ; « – » pour le solde)', async () => {
    const r = await lire(service({ base: fausseBase({ lignes: [], resume: { ...RESUME, solde_saisi: null, date_solde: null, saisi_jour: null, paye_depuis: null, recu_depuis: null, solde_calcule: null, va_rester: null } }) }));
    assert.equal(r.ok, true);
    assert.equal(ouvrirFichier(r).feuilles.at(-1).nom, 'Solde à venir');
  });
});

describe('T-PR7.P2 qui a le droit', () => {
  test('T-PR7.P2 l\'action est une lecture de la porte, déclarée une seule fois', () => {
    assert.ok(ACTIONS_TRESORERIE.includes('tresorerie_exporter_excel'));
    assert.ok(ACTIONS_LECTURE_TRESORERIE.includes('tresorerie_exporter_excel'));
    assert.equal(ACTIONS_TRESORERIE.filter((a) => a === 'tresorerie_exporter_excel').length, 1);
  });
  test('T-PR7.P2 une personne absente des listes est refusée avant la base', async () => {
    const p = service();
    await assert.rejects(lire(p, NAV(INTRUS)), refuse(403, 'tresorerie_droit_refuse'));
    assert.equal(p.base.sqls().length, 0);
  });
  for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'routine']) {
    test(`T-PR7.P2 la voie « ${voie} » est refusée : jamais par n8n ni par un assistant`, async () => {
      const p = service({ tresorerie: [ADRESSE, 'n8n'] });
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, DEMANDE), refuse(403, 'voie_refusee'));
      assert.equal(p.base.sqls().length, 0);
    });
  }
  test('T-PR7.P2 la base qui ferme malgré la liste : 403 tresorerie_droit_refuse, aucun fichier', async () => {
    const p = service({ base: fausseBase({ ouvert: false }) });
    await assert.rejects(lire(p), refuse(403, 'tresorerie_droit_refuse'));
    assert.ok(!p.base.sqls().includes(SQL_ECHEANCES));
  });
  test('T-PR7.P2 un paramètre en trop est refusé (la porte ne prend aucun paramètre)', async () => {
    const p = service();
    await assert.rejects(p.s.executer(NAV(), { action: 'tresorerie_exporter_excel', mois: '2026-12' }), refuse(400, 'demande_invalide'));
    assert.equal(p.base.sqls().length, 0);
  });
});

describe('T-PR7.P2 l\'action est absente des listes de n8n, des assistants et du serveur MCP', () => {
  test('T-PR7.P2 aucun fichier de functions/src (hors la porte de la trésorerie et son fabricant) ne cite l\'action ; le service est « écran seulement »', () => {
    const racine = fileURLToPath(new URL('../functions/src/', import.meta.url));
    const fichiers = [];
    const parcourir = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const c = `${dir}${e.name}`; if (e.isDirectory()) parcourir(`${c}/`); else if (e.name.endsWith('.js')) fichiers.push(c); } };
    parcourir(racine);
    assert.ok(fichiers.length > 50, 'le parcours a trouvé les fichiers');
    const citent = fichiers.filter((f) => readFileSync(f, 'utf8').includes('tresorerie_exporter_excel')).map((f) => f.slice(racine.length)).sort();
    assert.deepEqual(citent, ['base/tresorerie-base.js', 'base/tresorerie-excel.js']);
    assert.equal(service().s.ecranSeulement, true);
  });
});

describe('T-PR7.P1 lectures cohérentes et journal des pannes', () => {
  test('T-PR7.P1 les cinq lectures se font dans UNE transaction en lecture seule à isolation « repeatable read » (même état de la base)', async () => {
    const p = service();
    await lire(p);
    assert.equal(p.base.sqls().filter((q) => q === 'begin isolation level repeatable read read only').length, 1);
    assert.equal(p.base.sqls().filter((q) => /^begin/.test(q)).length, 1);
  });
  test('T-PR7.P1 une autre lecture de la porte garde « begin read only » (seul l\'Excel change)', async () => {
    const p = service();
    await p.s.executer(NAV(), { action: 'tresorerie_lire_tableau' });
    assert.ok(p.base.sqls().includes('begin read only'));
    assert.ok(!p.base.sqls().some((q) => /repeatable/.test(q)));
  });
  test('T-PR7.P3 une panne de fabrication journalise le NOM de l\'erreur seulement (jamais son texte), et la réponse reste « erreur_base »', async () => {
    const evenements = [];
    const p = service({ base: fausseBase({ lignes: [null] }), evenements });
    await assert.rejects(lire(p), refuse(500, 'erreur_base'));
    const f = evenements.find((e) => e.evenement === 'tresorerie_fabrication');
    assert.ok(f, JSON.stringify(evenements));
    assert.equal(f.code, 'TypeError');
    assert.ok(!/Société|100/.test(JSON.stringify(evenements)));
  });
  test('T-PR7.P3 plus de 60 000 lignes placées dans les onglets (une impayée ancienne compte dans chaque mois) : « trop_de_lignes » avant de fabriquer', async () => {
    const lignes = Array.from({ length: 6000 }, (_, k) => ligne({ numero: `N-${k}`, date_echeance: '2026-01-05' }));
    const p = service({ base: fausseBase({ lignes }) });
    await assert.rejects(lire(p), refuse(500, 'trop_de_lignes'));
    assert.equal(LIGNES_EXCEL_MAX, 60_000);
  });
});

describe('T-PR7.P3 erreurs', () => {
  test('T-PR7.P3 une panne de base : message sans montant ni nom, base libérée', async () => {
    const p = service({ base: fausseBase({ erreurSur: SQL_ECHEANCES }) });
    await assert.rejects(lire(p), (e) => !/100|Société|exemple|mdp-essai/.test(String(e.message)) && e.statut >= 500);
    assert.equal(p.base.liberes.length, 1);
  });
  test('T-PR7.P3 la prévision sans ligne de résumé : erreur propre, jamais un fichier coupé', async () => {
    const p = service({ base: fausseBase({ resume: null }) });
    await assert.rejects(lire(p), (e) => e.statut === 500 && e.code === 'erreur_base');
  });
  test('T-PR7.P3 trop de lignes : « trop_de_lignes », jamais une coupe silencieuse', () => {
    const lu = { aujourdhui: '2026-12-15', rows: new Array(LIGNES_MAX + 1).fill(ligne()), resume: RESUME, semaines: SEMAINES, lignes: [] };
    assert.throws(() => fabriquerExcelDepuis(lu), (e) => e.code === 'trop_de_lignes' && e.statut === 500);
    assert.ok(OCTETS_EXCEL_MAX <= 12 * 1024 * 1024);
  });
  test('T-PR7.P3 une date du jour illisible : erreur propre', () => {
    assert.throws(() => fabriquerExcelDepuis({ aujourdhui: 'hier', rows: [], resume: RESUME, semaines: [], lignes: [] }), (e) => e.code === 'erreur_base');
  });
  test('T-PR7.P3 le journal du serveur ne reçoit ni montant ni nom ni contenu du fichier', async () => {
    const p = service();
    const r = await lire(p);
    assert.ok(p.evenements.length >= 1);
    for (const e of p.evenements) {
      assert.deepEqual(Object.keys(e).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), [], 'aucun champ en plus');
      for (const valeur of Object.values(e)) assert.ok(typeof valeur === 'string' || typeof valeur === 'number');
    }
    const texte = JSON.stringify(p.evenements);
    assert.ok(!texte.includes(r.contenu.slice(0, 40)) && !/Société|exemple\.test|F-\d|1000\.00|-100\.00/.test(texte), texte);
  });
});

describe('T-PR7.P4 prêt pour la copie de nuit (PR 8)', () => {
  test('T-PR7.P4 `lireDonneesExcel` puis `fabriquerExcelDepuis` rendent le même fichier que la porte (une seule fabrication)', async () => {
    const lignes = [ligne({ montant_signe: '-1000.00' })];
    const cx = await fausseBase({ lignes }).ouvrir();
    const lu = await lireDonneesExcel(cx);
    const direct = fabriquerExcelDepuis(lu);
    const parPorte = await lire(service({ base: fausseBase({ lignes }) }));
    assert.equal(direct.octets.toString('base64'), parPorte.contenu);
    assert.equal(direct.nom, parPorte.nom);
  });
});
