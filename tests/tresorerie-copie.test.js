// Module Trésorerie, PR 8 : la COPIE DE NUIT (functions/src/base/tresorerie-copie.js + la voie `robot_copie` de porte-base.js). Faux PostgreSQL, aucun réseau, aucun OneDrive.
// Ce qu'on prouve : le badge du robot est LIMITÉ (il ne peut appeler que les deux actions de la copie ; l'écran, l'assistant, n8n et les autres voies ne peuvent pas les appeler),
// le fichier rendu est celui du bouton « Excel » (lecture seule, même état), le nom `AAAA-MM-JJ tresorerie.xlsx`, le résultat noté par une liste fermée, le contrôle des 36 heures,
// le journal sans montant ni nom. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €). Préfixe T-PR8.S.
import { test, describe } from 'node:test';
import { PHRASE_ROTATION } from '../functions/src/base/tresorerie-sauvegarde-rotation.js';
import assert from 'node:assert/strict';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { creerServiceTresorerie, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, SQL_ECHEANCES, SQL_COPIE, copieDeLigne, CODES_ECHEC_COPIE } from '../functions/src/base/tresorerie-base.js';
import { SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import {
  creerServiceCopieTresorerie, ligneDeJournalCopie, SQL_ENTRER_COPIE, SQL_NOTER_COPIE, SQL_ENTRER_PONT, SQL_ETAT_COPIE, SQL_REMISE,
  MESSAGE_ALERTE_COPIE_ECHEC, MESSAGE_ALERTE_COPIE_ABSENTE, MESSAGE_ALERTE_COPIE_CONTROLE, MESSAGE_ALERTE_COPIE_LIMITE, MESSAGE_REMISE, MAX_REMISES_PAR_JOUR, DELAI_ALERTE_SECONDES, ACTIONS_COPIE,
} from '../functions/src/base/tresorerie-copie.js';
import { TYPE_XLSX } from '../functions/src/base/tresorerie-excel.js';
import { principal as creerAlerte, politiqueAttendue, filtreEchec, filtreAbsente, filtreControle, filtreLimite, nomAlerte } from '../scripts/maison/alerte-copie-tresorerie.js';
import { readFileSync } from 'node:fs';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CLE_COPIE = 'c'.repeat(64);
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const ADRESSE = 'alice@exemple.test';
const JETONS = { [ADRESSE]: { email: ADRESSE, email_verified: true, role: 'authenticated', espace_base: ESPACE } };
const ROBOT = { voie: 'robot_copie', utilisateur: 'robot:copie' };
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/100|Société|exemple|mdp-essai/.test(String(e.message));

let n = 0;
const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01', montant_signe: '-1000.00',
    avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null, urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
const RESUME = { solde_saisi: '100000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '0.00', recu_depuis: '0.00', solde_calcule: '100000.00', a_payer_fin_mois: '1000.00', nb_sans_date: 0, a_recevoir_fin_mois: '0.00', dont_en_retard: '0.00', va_rester: '99000.00' };
const SEMAINES = [{ rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '1000.00', a_recevoir: '0.00', solde_fin: '99000.00' }];

/** Faux `pg` : note chaque requête et la transaction qui la porte. */
/** `erreurSur` : la requête qui échoue ; `erreur` : l'erreur lancée (par défaut une coupure 57P01 avec des détails qui ne doivent jamais sortir). `refusRemise` : la base refuse la remise (borne du jour). `sansPrevision` : la vue de la prévision ne répond pas. */
function fausseBase({ aujourdhui = '2026-12-15', erreurSur = null, erreur = null, etat = null, copie = null, ouvrirErreur = null, refusRemise = false, sansPrevision = false } = {}) {
  const journal = [];
  const ouvrir = async () => {
    if (ouvrirErreur) throw ouvrirErreur;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (erreurSur === sql) { if (erreur) throw erreur; const e = new Error('détail interne 100,00 € Société A'); e.code = '57P01'; throw e; }
        if (sql === SQL_REMISE) {
          if (refusRemise) throw Object.assign(new Error('Trop de remises du fichier aujourd\'hui.'), { code: 'P0001', detail: 'copie_limite' });
          return { rows: [{ remise: { n: 1, max: valeurs[0], jour: aujourdhui } }] };
        }
        if (sql === SQL_ENTRER_COPIE || sql === SQL_ENTRER_PONT || sql === SQL_ACCES) return { rows: [{ qui: 'x', ouvert: true }] };
        if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
        if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
        if (sql === SQL_ECHEANCES) return { rows: [ligne()] };
        if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };   // 199 pas installée : aucune alerte
        if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };   // 200 pas installée : aucune alerte
        if (sql === SQL_PREVISION) return { rows: sansPrevision ? [] : [RESUME] };
        if (sql === SQL_PREVISION_SEMAINES) return { rows: SEMAINES };
        if (sql === SQL_PREVISION_LIGNES) return { rows: [] };
        if (sql === SQL_NOTER_COPIE) return { rows: [{ resultat: { id: 'x', jour: aujourdhui, reussie: valeurs[0] } }] };
        if (sql === SQL_ETAT_COPIE) return { rows: etat ? [etat] : [] };
        if (sql === SQL_COPIE) return { rows: copie ? [copie] : [] };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, sqls: () => journal.map((j) => j.sql) };
}
function service({ base = fausseBase(), configuration = async () => CONFIG } = {}) {
  const evenements = [];
  const s = creerServiceCopieTresorerie({ lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e), maintenant: () => 1_800_000_000_000 });
  return { s, base, evenements };
}

describe('T-PR8.S1 le fichier du robot', () => {
  test('T-PR8.S1 le robot reçoit le fichier du jour : nom « AAAA-MM-JJ tresorerie.xlsx », type xlsx, base64 d\'un vrai classeur, date', async () => {
    const p = service();
    const r = await p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' });
    assert.equal(r.ok, true);
    assert.equal(r.nom, '2026-12-15 tresorerie.xlsx');
    assert.equal(r.mime, TYPE_XLSX);
    assert.equal(r.date, '2026-12-15');
    assert.equal(r.nb_mois, 12);
    assert.deepEqual(Object.keys(r).sort(), ['contenu', 'date', 'mime', 'nb_mois', 'nom', 'ok']);
    const cl = ouvrirClasseur(Buffer.from(r.contenu, 'base64'));
    assert.deepEqual(cl.feuilles.map((f) => f.nom).slice(-2), ['Décembre 2026', 'Solde à venir']);
  });
  test('T-PR8.S1 lecture seule, un seul état (repeatable read), porte d\'entrée de la copie avant les lectures, aucune écriture', async () => {
    const p = service();
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' });
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin isolation level repeatable read read only').length, 1);
    assert.equal(sqls.filter((x) => x === 'begin read only').length, 0);
    assert.equal(sqls.filter((x) => x === 'begin').length, 1, 'une seule transaction d\'écriture : la remise comptée');
    assert.ok(sqls.indexOf(SQL_REMISE) < sqls.indexOf(SQL_ENTRER_COPIE), 'la remise est comptée AVANT toute lecture');
    assert.ok(sqls.indexOf(SQL_ENTRER_COPIE) < sqls.indexOf(SQL_AUJOURDHUI));
    assert.ok(!sqls.includes(SQL_NOTER_COPIE), 'rendre le fichier ne note rien');
    for (const q of sqls) assert.doesNotMatch(q, /\b(insert|update|delete|truncate)\b/i, q);
    const cfg = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(cfg.valeurs[1], 'robot:copie');
    assert.equal(cfg.valeurs[4], 'robot:copie');
  });
  test('T-PR8.S1 une panne de la base : erreur claire sans détail (ni montant ni nom), la transaction est refermée', async () => {
    const p = service({ base: fausseBase({ erreurSur: SQL_ECHEANCES }) });
    await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' }), (e) => e.statut >= 500 && !/100|Société|exemple/.test(String(e.message)));
    assert.ok(p.base.sqls().includes('rollback'));
    assert.ok(!JSON.stringify(p.evenements).match(/100|Société/), 'le journal ne reçoit aucun montant ni nom');
  });
  test('T-PR8.S1 configuration absente : 503 sans ouvrir la base', async () => {
    const p = service({ configuration: async () => { throw new ConfigurationAbsente('x'); } });
    await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' }), (e) => e.statut === 503);
    assert.equal(p.base.journal.length, 0);
  });
});

describe('T-PR8.S1 bis les garde-fous de la remise du fichier', () => {
  test('T-PR8.S1 une prévision absente : erreur 500, AUCUN fichier (jamais un classeur à moitié vide qui aurait l\'air d\'une copie réussie)', async () => {
    const p = service({ base: fausseBase({ sansPrevision: true }) });
    await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' }), refuse(500, 'erreur_base'));
    assert.ok(!p.base.sqls().includes(SQL_NOTER_COPIE));
  });
  test('T-PR8.S1 chaque remise est comptée, avec la borne par jour donnée à la base, et laisse UNE ligne d\'information au message fixe (sans donnée)', async () => {
    const p = service();
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' });
    assert.deepEqual(p.base.journal.find((j) => j.sql === SQL_REMISE).valeurs, [MAX_REMISES_PAR_JOUR]);
    const l = p.evenements.filter((e) => e.message === MESSAGE_REMISE);
    assert.equal(l.length, 1);
    assert.equal(l[0].severity, 'INFO');
    assert.ok(!p.evenements.some((e) => e.severity === 'ERROR'));
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCopie).join('\n'), /100|Société|xlsx|base64/);
  });
  test('T-PR8.S1 au-delà de la borne du jour : 429 en français, aucun fichier lu, UNE ligne en ERREUR au message de l\'alerte « trop de remises »', async () => {
    const p = service({ base: fausseBase({ refusRemise: true }) });
    await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' }), (e) => e.statut === 429 && /Trop de remises/.test(e.message) && !/100|Société/.test(e.message));
    assert.ok(!p.base.sqls().includes(SQL_AUJOURDHUI), 'aucune lecture de la trésorerie');
    const alertes = p.evenements.filter((e) => e.severity === 'ERROR');
    assert.equal(alertes.length, 1);
    assert.equal(alertes[0].message, MESSAGE_ALERTE_COPIE_LIMITE);
    assert.ok(!p.evenements.some((e) => e.message === MESSAGE_REMISE), 'pas de ligne de remise pour une remise refusée');
  });
  test('T-PR8.S1 la borne est raisonnable (quelques remises par jour) et les quatre messages d\'alerte sont fixes et différents', () => {
    assert.ok(MAX_REMISES_PAR_JOUR >= 3 && MAX_REMISES_PAR_JOUR <= 12);
    const ms = [MESSAGE_ALERTE_COPIE_ECHEC, MESSAGE_ALERTE_COPIE_ABSENTE, MESSAGE_ALERTE_COPIE_CONTROLE, MESSAGE_ALERTE_COPIE_LIMITE];
    for (const m of ms) assert.match(m, /^[a-z0-9 :]+$/);
    assert.equal(new Set(ms).size, 4);
  });
});

describe('T-PR8.S2 noter le résultat de la copie', () => {
  test('T-PR8.S2 une copie réussie : code « ok » écrit par la fonction de la base, aucune alerte', async () => {
    const p = service();
    const r = await p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: true });
    assert.deepEqual(r, { ok: true, reussie: true, jour: '2026-12-15' });
    const w = p.base.journal.find((j) => j.sql === SQL_NOTER_COPIE);
    assert.deepEqual(w.valeurs, [true, 'ok']);
    assert.equal(p.base.sqls().filter((x) => x === 'begin').length, 1);
    assert.ok(!p.evenements.some((e) => e.severity === 'ERROR'));
  });
  for (const code of CODES_ECHEC_COPIE) {
    test(`T-PR8.S2 un échec « ${code} » : noté avec sa cause, UNE ligne d'alerte en ERREUR au message fixe`, async () => {
      const p = service();
      const r = await p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: false, code });
      assert.equal(r.reussie, false);
      assert.deepEqual(p.base.journal.find((j) => j.sql === SQL_NOTER_COPIE).valeurs, [false, code]);
      const alertes = p.evenements.filter((e) => e.severity === 'ERROR');
      assert.equal(alertes.length, 1);
      assert.equal(alertes[0].message, MESSAGE_ALERTE_COPIE_ECHEC);
    });
  }
  test('T-PR8.S2 une cause inconnue ou libre devient « autre » (jamais un texte libre dans la base) ; un code sur une réussite est refusé', async () => {
    const p = service();
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: false, code: 'le dossier de Société A est introuvable, 100 €' });
    assert.deepEqual(p.base.journal.find((j) => j.sql === SQL_NOTER_COPIE).valeurs, [false, 'autre']);
    await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: true, code: 'connexion' }), refuse(400, 'demande_invalide'));
  });
  test('T-PR8.S2 formes refusées avant la base : « reussie » absent ou en texte, clé inconnue, identité ou espace dans la demande, tableau', async () => {
    for (const d of [{}, { reussie: 'oui' }, { reussie: 1 }, { reussie: true, espace: 'autre' }, { reussie: true, utilisateur: 'x' }, { reussie: false, contenu: 'abc' }]) {
      const p = service();
      await assert.rejects(p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', ...d }), refuse(400, 'demande_invalide'), JSON.stringify(d));
      assert.equal(p.base.journal.length, 0);
    }
    await assert.rejects(service().s.executer(ROBOT, [{ action: 'tresorerie_copie_noter', reussie: true }]), (e) => e.statut === 404 || e.statut === 400);
    await assert.rejects(service().s.executer(ROBOT, { action: 'tresorerie_copie_fichier', reussie: true }), refuse(400, 'demande_invalide'));
  });
  test('T-PR8.S2 le journal du serveur ne reçoit ni montant, ni nom, ni contenu', async () => {
    const p = service();
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_fichier' });
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: false, code: 'acces_refuse' });
    const texte = p.evenements.map(ligneDeJournalCopie).join('\n');
    assert.doesNotMatch(texte, /100|Société|exemple|xlsx|contenu|base64/);
    assert.match(texte, /acces_refuse/);
  });
});

describe('T-PR8.S3 qui peut appeler le robot : un badge limité', () => {
  for (const voie of ['navigateur', 'n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine']) {
    for (const action of ACTIONS_COPIE) {
      test(`T-PR8.S3 la voie « ${voie} » ne peut pas appeler « ${action} » : refus avant la base`, async () => {
        const p = service();
        await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action, reussie: true }), refuse(403, 'voie_refusee'));
        assert.equal(p.base.journal.length, 0);
      });
    }
  }
  test('T-PR8.S3 un essai à blanc est refusé', async () => {
    const p = service();
    await assert.rejects(p.s.executer({ ...ROBOT, aBlanc: true }, { action: 'tresorerie_copie_fichier' }), refuse(400, 'demande_invalide'));
    assert.equal(p.base.journal.length, 0);
  });
});

// ————— Par la porte HTTP —————
function requete(methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  return { method: methode, originalUrl: url, url, headers: h, body: corps, get: (nom) => h[nom.toLowerCase()] };
}
function reponse() {
  return {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; },
    end() { return this; },
    json() { return typeof this.corps === 'string' ? JSON.parse(this.corps) : this.corps; },
  };
}
function porte({ cleCopie = async () => CLE_COPIE, avecLecteur = true } = {}) {
  const base = fausseBase({ copie: { derniere_jour: '2026-12-14', derniere_quand: '2026-12-14 02:10', echec_jour: null, echec_quand: null, echec_code: null, echec_apres_reussie: false, nb_copies: 3 } });
  const lire = async () => CONFIG;
  const robot = creerServiceCopieTresorerie({ lireConfiguration: lire, ouvrirConnexion: base.ouvrir, journal: () => {}, maintenant: () => 1_800_000_000_000 });
  const ecran = creerServiceTresorerie({ lireConfiguration: lire, ouvrirConnexion: base.ouvrir, comptesTresorerie: [ADRESSE], comptesTitulaires: [], journal: () => {} });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: lire, lireCleN8n: async () => CLE_N8N, ...(avecLecteur ? { lireCleCopie: cleCopie } : {}),
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => email === ADRESSE, ouvrirConnexion: base.ouvrir, stockage: { ecrire: async () => {}, lire: async () => null },
    servicesEcran: [ecran], servicesRobot: [robot], originesParDefaut: () => [ORIGINE],
  });
  return { gestionnaire, base };
}
async function appeler(p, methode, url, opts) {
  const res = reponse();
  await p.gestionnaire(requete(methode, url, opts), res);
  return res;
}
const COPIE = { 'X-Porte-Cle-Copie': CLE_COPIE };
const NAV = { Authorization: `Bearer ${ADRESSE}`, Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('T-PR8.S4 la porte HTTP et le badge du robot', () => {
  test('T-PR8.S4 le robot, avec sa clé, reçoit le fichier par l\'action de la copie', async () => {
    const p = porte();
    const r = await appeler(p, 'POST', '/action/tresorerie_copie_fichier', { entetes: COPIE, corps: {} });
    assert.equal(r.statut, 200);
    assert.equal(r.json().nom, '2026-12-15 tresorerie.xlsx');
  });
  test('T-PR8.S4 le robot, avec sa clé, note un résultat', async () => {
    const p = porte();
    const r = await appeler(p, 'POST', '/action/tresorerie_copie_noter', { entetes: COPIE, corps: { reussie: false, code: 'connexion' } });
    assert.equal(r.statut, 200);
    assert.equal(r.json().reussie, false);
  });
  for (const [qui, entetes] of [['l\'écran', NAV], ['n8n', N8N]]) {
    for (const action of ACTIONS_COPIE) {
      test(`T-PR8.S4 ${qui} ne peut pas appeler « ${action} » : 403 voie_refusee, base jamais ouverte`, async () => {
        const p = porte();
        const r = await appeler(p, 'POST', `/action/${action}`, { entetes, corps: { reussie: true } });
        assert.equal(r.statut, 403);
        assert.equal(r.json().code, 'voie_refusee');
        assert.equal(p.base.journal.length, 0);
      });
    }
  }
  test('T-PR8.S4 le robot ne peut appeler AUCUNE autre action (lecture du tableau, écriture, Excel de l\'écran)', async () => {
    const p = porte();
    for (const action of ['tresorerie_lire_tableau', 'tresorerie_regler', 'tresorerie_exporter_excel', 'tresorerie_lire_copie', 'tresorerie_saisir_solde']) {
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: COPIE, corps: {} });
      assert.equal(r.statut, 403, action);
      assert.equal(r.json().code, 'voie_refusee', action);
    }
    assert.equal(p.base.journal.length, 0);
  });
  test('T-PR8.S4 le robot ne peut lire ni écrire une table ou une fonction, ni signer un lien', async () => {
    const p = porte();
    for (const [methode, url] of [['GET', '/rest/v1/tresorerie_echeances'], ['POST', '/rest/v1/tresorerie_copies'], ['PATCH', '/rest/v1/tresorerie_lignes'], ['POST', '/rest/v1/rpc/tresorerie_noter_copie'], ['POST', '/rest/v1/rpc/tresorerie_entrer_copie'], ['GET', '/rest/v1/factures'], ['POST', '/storage/v1/object/sign/courrier/a.pdf']]) {
      const r = await appeler(p, methode, url, { entetes: COPIE, corps: {} });
      assert.equal(r.statut, 403, `${methode} ${url}`);
    }
    assert.equal(p.base.journal.length, 0);
  });
  test('T-PR8.S4 mauvaise clé, clé de n8n dans l\'en-tête du robot, deux badges à la fois : 401, rien n\'est ouvert', async () => {
    const p = porte();
    for (const entetes of [{ 'X-Porte-Cle-Copie': 'x'.repeat(64) }, { 'X-Porte-Cle-Copie': CLE_N8N }, { ...COPIE, ...N8N }, { ...COPIE, ...NAV }, { 'X-Porte-Cle-Copie': '' }]) {
      const r = await appeler(p, 'POST', '/action/tresorerie_copie_fichier', { entetes, corps: {} });
      assert.equal(r.statut, 401, JSON.stringify(Object.keys(entetes)));
    }
    assert.equal(p.base.journal.length, 0);
  });
  test('T-PR8.S4 la clé de la copie n\'ouvre pas la voie de n8n : l\'en-tête de n8n avec la clé du robot est refusé', async () => {
    const p = porte();
    const r = await appeler(p, 'POST', '/action/tresorerie_lire_tableau', { entetes: { 'X-Porte-Cle': CLE_COPIE }, corps: {} });
    assert.equal(r.statut, 401);
    assert.equal(p.base.journal.length, 0);
  });
  test('T-PR8.S4 secret du robot absent ou illisible : 401 ; sans lecteur de clé, la voie n\'existe pas', async () => {
    for (const p of [porte({ cleCopie: async () => { throw new ConfigurationAbsente('absente'); } }), porte({ avecLecteur: false })]) {
      const r = await appeler(p, 'POST', '/action/tresorerie_copie_fichier', { entetes: COPIE, corps: {} });
      assert.equal(r.statut, 401);
      assert.equal(p.base.journal.length, 0);
    }
  });
  test('T-PR8.S4 l\'écran lit la dernière copie : jours et quand en texte, cause en code ; le robot ne le peut pas (test plus haut)', async () => {
    const p = porte();
    const r = await appeler(p, 'POST', '/action/tresorerie_lire_copie', { entetes: NAV, corps: {} });
    assert.equal(r.statut, 200);
    // T1b : la réponse dit aussi le dossier des copies (null : réglage absent dans cet essai) et la phrase de rotation, écrite par le serveur.
    assert.deepEqual(r.json(), { ok: true, derniere: { jour: '2026-12-14', quand: '2026-12-14 02:10' }, echec: null, nb_copies: 3, dossier: null, rotation: PHRASE_ROTATION });
    assert.ok(p.base.sqls().includes(SQL_COPIE));
    assert.ok(p.base.sqls().includes('begin read only'));
  });
});

describe('T-PR8.S5 ce que lit l\'écran (copieDeLigne)', () => {
  test('T-PR8.S5 aucune ligne : jamais faite', () => {
    assert.deepEqual(copieDeLigne(null), { derniere: null, echec: null, nb_copies: 0 });
    assert.deepEqual(copieDeLigne({ derniere_jour: null, echec_jour: null, nb_copies: 0 }), { derniere: null, echec: null, nb_copies: 0 });
  });
  test('T-PR8.S5 un échec après une réussite, une cause inconnue devient « autre », une date illisible vaut absente', () => {
    const r = copieDeLigne({ derniere_jour: '2026-12-10', derniere_quand: '2026-12-10 02:00', echec_jour: '2026-12-11', echec_quand: '2026-12-11 02:00', echec_code: 'texte libre 100 €', echec_apres_reussie: true, nb_copies: '2' });
    assert.deepEqual(r, { derniere: { jour: '2026-12-10', quand: '2026-12-10 02:00' }, echec: { jour: '2026-12-11', quand: '2026-12-11 02:00', code: 'autre', en_cours: true }, nb_copies: 2 });
    assert.equal(copieDeLigne({ derniere_jour: 'hier', nb_copies: 1 }).derniere, null);
  });
});

describe('T-PR8.S6 le contrôle des 36 heures', () => {
  const etat = (sur) => ({ derniere_jour: '2026-12-14', echec_apres_reussie: false, secondes_depuis_reussie: '3600', nb_copies: 5, ...sur });
  const jouer = async (e) => { const p = service({ base: fausseBase({ etat: e }) }); const r = await p.s.controle(); return { r, p }; };
  test('T-PR8.S6 une copie récente : « ok », aucune ligne en erreur ; lecture seule par la voie neutre « routine »', async () => {
    const { r, p } = await jouer(etat());
    assert.equal(r.motif, 'ok');
    assert.ok(!p.evenements.some((e) => e.severity === 'ERROR'));
    assert.equal(p.base.sqls().filter((x) => x === 'begin read only').length, 1);
    const cfg = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(cfg.valeurs[1], 'robot:routine');
  });
  test('T-PR8.S6 pile 36 h : pas d\'alerte ; 36 h et 1 seconde : alerte en erreur au message fixe, avec les heures', async () => {
    assert.equal((await jouer(etat({ secondes_depuis_reussie: String(DELAI_ALERTE_SECONDES) }))).r.motif, 'ok');
    const { r, p } = await jouer(etat({ secondes_depuis_reussie: String(DELAI_ALERTE_SECONDES + 1) }));
    assert.equal(r.motif, 'trop_ancienne');
    const e = p.evenements.filter((x) => x.severity === 'ERROR');
    assert.equal(e.length, 1);
    assert.equal(e[0].message, MESSAGE_ALERTE_COPIE_ABSENTE);
    assert.equal(e[0].heures, 36);
  });
  test('T-PR8.S6 des copies tentées mais aucune réussie : alerte ; aucune copie jamais tentée : pas d\'alerte (le client n\'a pas encore branché son dossier)', async () => {
    const a = await jouer(etat({ derniere_jour: null, secondes_depuis_reussie: null, secondes_depuis_premiere: String(DELAI_ALERTE_SECONDES + 1), nb_copies: 2 }));
    assert.equal(a.r.motif, 'jamais_reussie');
    assert.equal(a.p.evenements.filter((x) => x.severity === 'ERROR').length, 1);
    assert.equal(a.p.evenements.filter((x) => x.severity === 'ERROR')[0].message, MESSAGE_ALERTE_COPIE_ABSENTE);
    const recent = await jouer(etat({ derniere_jour: null, secondes_depuis_reussie: null, secondes_depuis_premiere: '7200', nb_copies: 1 }));
    assert.equal(recent.r.motif, 'premiere_copie_attendue');
    assert.ok(!recent.p.evenements.some((x) => x.severity === 'ERROR'), 'un premier essai raté du jour a déjà son alerte d\'échec');
    const b = await jouer(etat({ derniere_jour: null, secondes_depuis_reussie: null, nb_copies: 0 }));
    assert.equal(b.r.motif, 'aucune_copie_tentee');
    assert.ok(!b.p.evenements.some((x) => x.severity === 'ERROR'));
  });
  test('T-PR8.S6 vue vide (accès refusé par la base) : erreur « contrôle impossible » à part, jamais la fausse alerte « copie absente »', async () => {
    const { r, p } = await jouer(null);
    assert.equal(r.motif, 'acces_refuse');
    assert.ok(p.evenements.every((x) => x.message !== MESSAGE_ALERTE_COPIE_ABSENTE));
    assert.deepEqual(p.evenements.filter((x) => x.severity === 'ERROR').map((x) => x.message), [MESSAGE_ALERTE_COPIE_CONTROLE]);
  });
  test('T-PR8.S6 sans configuration : « pas branchée » sans bruit ; configuration illisible : avertissement', async () => {
    assert.deepEqual(await service({ configuration: async () => { throw new ConfigurationAbsente('x'); } }).s.controle(), { motif: 'pas_branchee' });
    const p = service({ configuration: async () => { throw new Error('illisible'); } });
    assert.equal((await p.s.controle()).motif, 'configuration_illisible');
  });
  test('T-PR8.S6 la migration absente (table 42P01, fonction 42883) : « pas installé », AUCUNE ligne en erreur ni en avertissement', async () => {
    for (const code of ['42P01', '42883']) {
      const p = service({ base: fausseBase({ erreurSur: SQL_ETAT_COPIE, erreur: Object.assign(new Error('relation absente'), { code }) }) });
      assert.deepEqual(await p.s.controle(), { motif: 'pas_installe' }, code);
      assert.ok(!p.evenements.some((x) => x.severity === 'ERROR' || x.severity === 'WARNING'), code);
    }
  });
  test('T-PR8.S6 une vraie panne ou une base injoignable : le contrôle est IMPOSSIBLE = UNE ligne en ERREUR au message « contrôle impossible » (jamais silencieux)', async () => {
    const p1 = service({ base: fausseBase({ erreurSur: SQL_ETAT_COPIE }) });
    assert.equal((await p1.s.controle()).motif, 'panne');
    assert.deepEqual(p1.evenements.filter((x) => x.severity === 'ERROR').map((x) => x.message), [MESSAGE_ALERTE_COPIE_CONTROLE]);
    const p2 = service({ base: fausseBase({ ouvrirErreur: new ErreurConnexionBase('08006') }) });
    assert.equal((await p2.s.controle()).motif, 'base_injoignable');
    assert.deepEqual(p2.evenements.filter((x) => x.severity === 'ERROR').map((x) => x.message), [MESSAGE_ALERTE_COPIE_CONTROLE]);
    assert.doesNotMatch(p1.evenements.map(ligneDeJournalCopie).join('\n'), /100|Société/);
  });
});

describe('T-PR8.S7 l\'alerte e-mail (script de création, jamais lancé ici)', () => {
  test('T-PR8.S7 essai à blanc sans écriture, puis un canal et UNE politique sur les quatre lignes exactes du serveur', async () => {
    const ecrits = [];
    const requete = async ({ methode, url, corps }) => {
      if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
      if (methode === 'GET') return { statut: 200, json: {} };
      ecrits.push(corps);
      return { statut: 200, json: { name: 'projects/p/notificationChannels/1' } };
    };
    const args = ['--projet', 'projet-essai', '--espace', 'esp-a', '--courriel', 'a@exemple.test'];
    const options = { lireJeton: () => 'j', requete, afficher: () => {} };
    assert.equal(await creerAlerte(args, options), 'essai');
    assert.equal(ecrits.length, 0);
    assert.equal(await creerAlerte([...args, '--oui'], options), 'ecrit');
    assert.deepEqual(ecrits[1].conditions.map((c) => c.conditionMatchedLog.filter), [filtreEchec(), filtreAbsente(), filtreControle(), filtreLimite()]);
    assert.equal(filtreEchec(), `jsonPayload.message="${MESSAGE_ALERTE_COPIE_ECHEC}"`);
    assert.equal(filtreAbsente(), `jsonPayload.message="${MESSAGE_ALERTE_COPIE_ABSENTE}"`);
    assert.equal(filtreControle(), `jsonPayload.message="${MESSAGE_ALERTE_COPIE_CONTROLE}"`);
    assert.equal(filtreLimite(), `jsonPayload.message="${MESSAGE_ALERTE_COPIE_LIMITE}"`);
    assert.deepEqual(ecrits[1].notificationChannels, ['projects/p/notificationChannels/1']);
    assert.equal(ecrits[1].displayName, nomAlerte('esp-a'));
  });
  test('T-PR8.S7 une alerte qui existe déjà : rien n\'est écrit', async () => {
    const requete = async ({ url }) => {
      if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
      return { statut: 200, json: { alertPolicies: [{ displayName: nomAlerte('esp-a') }] } };
    };
    assert.equal(await creerAlerte(['--projet', 'projet-essai', '--espace', 'esp-a', '--courriel', 'a@exemple.test', '--oui'], { lireJeton: () => 'j', requete, afficher: () => {} }), 'rien');
  });
  test('T-PR8.S7 la politique attendue : rythme limité, fermeture automatique, aucune adresse ni projet dans le texte du dépôt', () => {
    const p = politiqueAttendue({ espace: 'esp-a', canal: 'c' });
    assert.equal(p.combiner, 'OR');
    assert.ok(p.alertStrategy.notificationRateLimit.period);
    const source = readFileSync(new URL('../scripts/maison/alerte-copie-tresorerie.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /@|chevalier-ia-os/i);
  });
  test('T-PR8.S7 le serveur n\'écrit qu\'une ligne par événement : un échec noté par le robot = UNE ligne en ERREUR au message de l\'alerte', async () => {
    const p = service();
    await p.s.executer(ROBOT, { action: 'tresorerie_copie_noter', reussie: false, code: 'connexion' });
    assert.equal(p.evenements.filter((e) => e.message === MESSAGE_ALERTE_COPIE_ECHEC).length, 1);
    const ligne = JSON.parse(ligneDeJournalCopie(p.evenements.find((e) => e.message === MESSAGE_ALERTE_COPIE_ECHEC)));
    assert.equal(ligne.severity, 'ERROR');
  });
});
