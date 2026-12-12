// Module Trésorerie, PR 9 : la ROUTINE de l'e-mail du lundi (functions/src/base/tresorerie-courriel*.js). Faux PostgreSQL, faux envoi, aucun réseau, AUCUN e-mail réel, aucune adresse réelle.
// Ce qu'on prouve : rien ne part hors du jour et de l'heure réglés ; aucun destinataire autorisé = aucun envoi ; une adresse non autorisée n'est jamais écrite à personne ; la pièce jointe est bornée
// (repli sur l'e-mail sans pièce) ; la lecture est seule et sous l'identité du robot de lecture ; les échecs font UNE ligne de journal à message fixe, sans montant, nom ni adresse ; une réponse à
// l'e-mail est écartée du Courrier. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €). Préfixe T-PR9.S.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { SQL_ACCES, SQL_AUJOURDHUI, SQL_ECHEANCES } from '../functions/src/base/tresorerie-base.js';
import { SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import { creerServiceCourriel, ligneDeJournalCourriel, lireParametres, momentParis, adressesAutorisees, etatCourriel, nomSecretEnvoi, MESSAGE_ALERTE_COURRIEL, PIECE_MAX_OCTETS } from '../functions/src/base/tresorerie-courriel.js';
import { envoyerCourriel, lireReglageEnvoi, ErreurEnvoi, PREFIXE_ID_MESSAGE } from '../functions/src/base/tresorerie-courriel-envoi.js';
import { PREFIXES_ID_ECARTES } from '../functions/src/base/courrier-releve.js';
import { principal as creerAlerte, politiqueAttendue, filtreEchec, nomAlerte } from '../scripts/maison/alerte-courriel-tresorerie.js';

const ESPACE = 'espace-essai';
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const LUNDI_7H = Date.UTC(2026, 11, 14, 6, 5);   // lundi 14/12/2026, 7 h 05 à Paris
const REGLAGE = JSON.stringify({ hote: 'smtp.exemple.test', port: 587, utilisateur: 'assistant', mot_de_passe: 'mdp-secret-essai', de: 'Assistant <assistant@exemple.test>' });
const FICHE = { tresorerie_courriel_a: ['a@exemple.test', 'intrus@exemple.test'], tresorerie_courriel_copie: ['b@exemple.test'] };
const COMPTES = { comptesTresorerie: async () => ['a@exemple.test', 'b@exemple.test'], comptesTitulaires: async () => ['t@exemple.test'] };
const SQL_ENTRER_COPIE = 'select public.tresorerie_entrer_copie() as qui';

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
function fausseBase({ aujourdhui = '2026-12-15', erreurSur = null, erreur = null, ouvrirErreur = null, sansPrevision = false } = {}) {
  const journal = [];
  const ouvrir = async () => {
    if (ouvrirErreur) throw ouvrirErreur;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (erreurSur === sql) { if (erreur) throw erreur; const e = new Error('détail interne 100,00 € Société A'); e.code = '57P01'; throw e; }
        if (sql === SQL_ENTRER_COPIE || sql === SQL_ACCES) return { rows: [{ qui: 'x', ouvert: true }] };
        if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui }] };
        if (sql === SQL_ECHEANCES) return { rows: [ligne()] };
        if (sql === SQL_PREVISION) return { rows: sansPrevision ? [] : [RESUME] };
        if (sql === SQL_PREVISION_SEMAINES) return { rows: SEMAINES };
        if (sql === SQL_PREVISION_LIGNES) return { rows: [] };
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, sqls: () => journal.map((j) => j.sql) };
}

function service({ base = fausseBase(), fiche = FICHE, maintenant = LUNDI_7H, secret = REGLAGE, modules = ['tresorerie'], envoyer = null, pieceMaxOctets, comptes = COMPTES, configuration = async () => CONFIG } = {}) {
  const evenements = [];
  const envois = [];
  const s = creerServiceCourriel({
    pieceMaxOctets, lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, lireReglages: async () => fiche, ...comptes, lireModulesActifs: async () => modules,
    lireSecret: async () => { if (secret instanceof Error) throw secret; return secret; },
    envoyer: envoyer ?? (async (args) => { envois.push(args); return { acceptes: args.a.length }; }),
    adresseApp: () => 'https://site-essai.web.app/#/tresorerie/tableau', maintenant: () => maintenant, dormir: async () => {}, journal: (e) => evenements.push(e),
  });
  return { s, base, evenements, envois };
}
const erreurs = (p) => p.evenements.filter((e) => e.severity === 'ERROR');
const AUCUN_DETAIL = /100|1 000|Société|exemple\.test|mdp-|smtp\./i;

describe('T-PR9.S1 quand l\'e-mail part (ou non)', () => {
  test('T-PR9.S1 le lundi à l\'heure réglée : UN e-mail, aux seules personnes autorisées, la personne non autorisée est comptée sans être citée', async () => {
    const p = service();
    const r = await p.s.passage();
    assert.equal(r.motif, 'envoye');
    assert.equal(p.envois.length, 1);
    assert.deepEqual(p.envois[0].a, ['a@exemple.test']);
    assert.deepEqual(p.envois[0].cc, ['b@exemple.test']);
    assert.ok(!JSON.stringify(p.envois[0]).includes('intrus@'));
    const ligne = p.evenements.find((e) => e.motif === 'envoye');
    assert.equal(ligne.refusees, 1);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
  test('T-PR9.S1 l\'e-mail contient le contenu écrit par le serveur (objet, rubriques, bouton vers l\'écran) et le classeur Excel en pièce jointe', async () => {
    const p = service();
    await p.s.passage();
    const e = p.envois[0];
    assert.equal(e.objet, 'Trésorerie, les factures à ne pas oublier');
    assert.match(e.texte, /En retard/);
    assert.match(e.html, /site-essai\.web\.app\/#\/tresorerie\/tableau/);
    assert.equal(e.piece.nom, '2026-12-15 tresorerie.xlsx');
    assert.ok(Buffer.isBuffer(e.piece.contenu) && e.piece.contenu.length > 1000);
    assert.equal(e.piece.contenu.subarray(0, 2).toString(), 'PK', 'un vrai classeur (zip)');
    assert.match(e.texte, /joint à cet e-mail/);
  });
  test('T-PR9.S1 pas le bon jour ou pas la bonne heure : rien ne part, la base n\'est même pas ouverte, aucune ligne de journal', async () => {
    for (const quand of [Date.UTC(2026, 11, 15, 6, 5), Date.UTC(2026, 11, 14, 7, 5), Date.UTC(2026, 11, 14, 5, 5)]) {
      const p = service({ maintenant: quand });
      assert.equal((await p.s.passage()).motif, 'pas_l_heure');
      assert.equal(p.envois.length, 0); assert.equal(p.base.journal.length, 0); assert.equal(p.evenements.length, 0);
    }
  });
  test('T-PR9.S1 jour et heure sont des réglages : mardi 9 h se déclenche le mardi à 9 h de Paris, pas le lundi', async () => {
    const fiche = { ...FICHE, tresorerie_courriel_jour: 2, tresorerie_courriel_heure: 9 };
    assert.equal((await service({ fiche }).s.passage()).motif, 'pas_l_heure');
    const mardi9h = Date.UTC(2026, 11, 15, 8, 5);
    assert.equal((await service({ fiche, maintenant: mardi9h }).s.passage()).motif, 'envoye');
    assert.deepEqual(momentParis(mardi9h), { jour: 2, heure: 9 });
    assert.deepEqual(lireParametres({ tresorerie_courriel_jour: 9, tresorerie_courriel_heure: 'x' }), { a: [], copie: [], jour: 1, heure: 7 });
  });
  test('T-PR9.S1 réglage vide = aucun envoi, avec sa raison ; adresses toutes non autorisées = aucun envoi ; module éteint = aucun envoi', async () => {
    let p = service({ fiche: {} });
    assert.equal((await p.s.passage()).motif, 'aucun_destinataire'); assert.equal(p.envois.length, 0); assert.equal(p.base.journal.length, 0);
    p = service({ fiche: { tresorerie_courriel_a: ['intrus@exemple.test'] } });
    assert.equal((await p.s.passage()).motif, 'destinataires_non_autorises'); assert.equal(p.envois.length, 0);
    p = service({ modules: ['achats'] });
    assert.equal((await p.s.passage()).motif, 'module_eteint'); assert.equal(p.envois.length, 0); assert.equal(p.base.journal.length, 0);
  });
  test('T-PR9.S1 un titulaire (liste des comptes réservés) est aussi autorisé ; la comparaison ignore la casse et les espaces', async () => {
    const r = await adressesAutorisees([' T@Exemple.test ', 'a@exemple.test', 'x@exemple.test'], COMPTES);
    assert.deepEqual(r.gardees, ['t@exemple.test', 'a@exemple.test']);
    assert.equal(r.refusees, 1);
  });
});

describe('T-PR9.S2 la lecture', () => {
  test('T-PR9.S2 lecture seule sous l\'identité du robot de lecture, un seul état, aucune écriture', async () => {
    const p = service();
    await p.s.passage();
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin isolation level repeatable read read only').length, 1);
    assert.equal(sqls.filter((x) => x === 'begin').length, 0);
    for (const q of sqls) assert.doesNotMatch(q, /\b(insert|update|delete|truncate)\b/i, q);
    const cfg = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(cfg.valeurs[1], 'robot:copie');
  });
  test('T-PR9.S2 la base injoignable : UNE ligne ERREUR au message fixe, aucun envoi, aucun détail', async () => {
    const p = service({ base: fausseBase({ erreurSur: SQL_ECHEANCES }) });
    const r = await p.s.passage();
    assert.equal(r.motif, 'echec');
    assert.equal(p.envois.length, 0);
    assert.deepEqual(erreurs(p).map((e) => e.message), [MESSAGE_ALERTE_COURRIEL]);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
  test('T-PR9.S2 la migration pas installée : la routine finit sans bruit', async () => {
    const p = service({ base: fausseBase({ erreurSur: SQL_ENTRER_COPIE, erreur: Object.assign(new Error('fonction absente'), { code: '42883' }) }) });
    assert.equal((await p.s.passage()).motif, 'pas_installe');
    assert.equal(erreurs(p).length, 0);
  });
});

describe('T-PR9.S3 la pièce jointe bornée', () => {
  test('T-PR9.S3 un classeur plus gros que la borne : l\'e-mail part SANS pièce, avec la phrase de repli et le bouton', async () => {
    const p = service({ pieceMaxOctets: 10 });
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.equal(p.envois[0].piece, null);
    assert.match(p.envois[0].texte, /n'a pas pu être joint/);
    assert.match(p.envois[0].html, /Ouvrir la trésorerie/);
    assert.equal(PIECE_MAX_OCTETS, 10 * 1024 * 1024);
  });
});

describe('T-PR9.S4 les échecs d\'envoi', () => {
  test('T-PR9.S4 réglage d\'envoi absent ou incomplet : aucun essai, UNE ligne ERREUR « reglage_smtp »', async () => {
    for (const secret of [new Error('absent'), '{}', 'pas du json']) {
      const p = service({ secret });
      assert.equal((await p.s.passage()).code, 'reglage_smtp');
      assert.equal(p.envois.length, 0);
      assert.equal(erreurs(p).length, 1);
      assert.equal(erreurs(p)[0].code, 'reglage_smtp');
    }
  });
  test('T-PR9.S4 un serveur d\'envoi qui échoue : 3 essais, UNE seule ligne ERREUR, code fermé, rien d\'autre dans le journal', async () => {
    let essais = 0;
    const p = service({ envoyer: async () => { essais += 1; throw Object.assign(new ErreurEnvoi('smtp_injoignable'), { message: 'smtp.exemple.test 100 € Société A' }); } });
    const r = await p.s.passage();
    assert.equal(essais, 3);
    assert.equal(r.code, 'smtp_injoignable');
    assert.equal(erreurs(p).length, 1);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
  test('T-PR9.S4 un deuxième essai qui réussit : un seul e-mail parti, aucune ERREUR', async () => {
    let essais = 0; const partis = [];
    const p = service({ envoyer: async (a) => { essais += 1; if (essais === 1) throw new ErreurEnvoi('autre'); partis.push(a); return { acceptes: 1 }; } });
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.equal(partis.length, 1); assert.equal(erreurs(p).length, 0);
  });
  test('T-PR9.S4 un code inventé devient « autre » ; la ligne de journal ne garde que la liste blanche', () => {
    const l = JSON.parse(ligneDeJournalCourriel({ severity: 'ERROR', message: MESSAGE_ALERTE_COURRIEL, code: 'x'.repeat(100), montant: 100, nom: 'Société A', adresse: 'a@exemple.test' }));
    assert.deepEqual(Object.keys(l).sort(), ['code', 'message', 'severity']);
    assert.ok(l.code.length <= 40);
  });
});

describe('T-PR9.S5 l\'envoi lui-même (faux serveur d\'envoi)', () => {
  const faux = (sur = {}) => { const appels = []; return { appels, createTransport: (o) => ({ sendMail: async (m) => { appels.push({ o, m }); if (sur.erreur) throw sur.erreur; return { accepted: m.to }; }, close() {} }) }; };
  const base = { reglage: REGLAGE, a: ['a@exemple.test'], cc: [], objet: 'Objet', texte: 't', html: '<p>h</p>', jour: '2026-12-14' };
  test('T-PR9.S5 un seul sendMail, expéditeur du réglage, pas de copie cachée, identifiant de message marqué, pièce jointe sous son nom', async () => {
    const n = faux();
    await envoyerCourriel({ ...base, cc: ['b@exemple.test'], piece: { nom: 'x.xlsx', contenu: Buffer.from('PK') }, nodemailer: n });
    assert.equal(n.appels.length, 1);
    const { m, o } = n.appels[0];
    assert.equal(m.from, 'Assistant <assistant@exemple.test>');
    assert.deepEqual(m.to, ['a@exemple.test']); assert.deepEqual(m.cc, ['b@exemple.test']);
    assert.equal('bcc' in m, false);
    assert.match(m.messageId, new RegExp(`^<${PREFIXE_ID_MESSAGE}2026-12-14-[0-9a-f]{16}@exemple\\.test>$`));
    assert.deepEqual(m.attachments.map((x) => x.filename), ['x.xlsx']);
    assert.equal(o.requireTLS, true);
  });
  test('T-PR9.S5 une erreur de la bibliothèque devient un code fermé sans son texte ; adresse invalide ou liste vide refusées avant tout envoi', async () => {
    await assert.rejects(envoyerCourriel({ ...base, nodemailer: faux({ erreur: Object.assign(new Error('535 mdp-secret-essai'), { code: 'EAUTH' }) }) }), (e) => e.code === 'smtp_refuse' && !/mdp|535/.test(e.message));
    await assert.rejects(envoyerCourriel({ ...base, nodemailer: faux({ erreur: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }) }), (e) => e.code === 'smtp_injoignable');
    const n = faux();
    await assert.rejects(envoyerCourriel({ ...base, a: [], nodemailer: n }), ErreurEnvoi);
    await assert.rejects(envoyerCourriel({ ...base, a: ['pas une adresse'], nodemailer: n }), ErreurEnvoi);
    await assert.rejects(envoyerCourriel({ ...base, reglage: '{}', nodemailer: n }), (e) => e.code === 'reglage_smtp');
    assert.equal(n.appels.length, 0);
    assert.equal(lireReglageEnvoi(REGLAGE).port, 587);
    assert.equal(lireReglageEnvoi(JSON.stringify({ ...JSON.parse(REGLAGE), de: 'sans domaine' })), null);
  });
});

describe('T-PR9.S6 l\'état pour l\'écran, le Courrier, l\'alerte', () => {
  test('T-PR9.S6 l\'état ne rend que des nombres et un drapeau : jamais une adresse ni un secret', async () => {
    const e = await etatCourriel({ fiche: FICHE, ...COMPTES, lireSecret: async () => REGLAGE, espace: ESPACE });
    assert.deepEqual(e, { destinataires: 1, copie: 1, refusees: 1, jour: 1, heure: 7, envoi_branche: true });
    const sans = await etatCourriel({ fiche: {}, ...COMPTES, lireSecret: async () => { throw new Error('absent'); }, espace: ESPACE });
    assert.deepEqual(sans, { destinataires: 0, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: false });
    assert.equal(nomSecretEnvoi('mca-etancheite'), 'MCAETANCHEITE_TRESORERIE_SMTP');
  });
  test('T-PR9.S6 le Courrier écarte toute réponse qui cite un e-mail du lundi (marque partagée, prouvée dans le code de la relève)', () => {
    assert.deepEqual([...PREFIXES_ID_ECARTES], [PREFIXE_ID_MESSAGE]);
    const releve = readFileSync(new URL('../functions/src/base/courrier-releve.js', import.meta.url), 'utf8');
    assert.match(releve, /if \(courriel\.aEcarter\) \{ await tracer\('vu'\)/);
    assert.match(releve, /inReplyTo/);
  });
  test('T-PR9.S6 l\'alerte e-mail : essai à blanc sans écriture, puis un canal et UNE politique sur la ligne exacte du serveur ; aucune adresse dans le dépôt', async () => {
    const ecrits = [];
    const requete = async ({ methode, url, corps }) => {
      if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
      if (methode === 'GET') return { statut: 200, json: {} };
      ecrits.push(corps);
      return { statut: 200, json: { name: 'projects/p/notificationChannels/1' } };
    };
    const args = ['--projet', 'projet-essai', '--espace', 'esp-a', '--courriel', 'a@exemple.test'];
    const options = { lireJeton: () => 'j', requete, afficher: () => {} };
    assert.equal(await creerAlerte(args, options), 'essai'); assert.equal(ecrits.length, 0);
    assert.equal(await creerAlerte([...args, '--oui'], options), 'ecrit');
    assert.deepEqual(ecrits[1].conditions.map((c) => c.conditionMatchedLog.filter), [filtreEchec()]);
    assert.equal(filtreEchec(), `jsonPayload.message="${MESSAGE_ALERTE_COURRIEL}"`);
    assert.equal(ecrits[1].displayName, nomAlerte('esp-a'));
    assert.equal(politiqueAttendue({ espace: 'esp-a', canal: 'c' }).combiner, 'OR');
    assert.doesNotMatch(readFileSync(new URL('../scripts/maison/alerte-courriel-tresorerie.js', import.meta.url), 'utf8'), /@|chevalier-ia-os/i);
  });
});
