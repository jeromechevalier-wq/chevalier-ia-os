// Module Trésorerie, PR 9 : la ROUTINE de l'e-mail du lundi (functions/src/base/tresorerie-courriel*.js). Faux PostgreSQL, faux envoi, aucun réseau, AUCUN e-mail réel, aucune adresse réelle.
// Ce qu'on prouve : rien ne part hors du jour et de l'heure réglés ; aucun destinataire autorisé = aucun envoi ; une adresse non autorisée n'est jamais écrite à personne ; la pièce jointe est bornée
// (repli sur l'e-mail sans pièce) ; la lecture est seule et sous l'identité du robot de lecture ; les échecs font UNE ligne de journal à message fixe, sans montant, nom ni adresse ; une réponse à
// l'e-mail est écartée du Courrier. Données INVENTÉES (exemple.test, « Société A », 100 / 1 000 €). Préfixe T-PR9.S.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, SQL_NOTES_INSTALLEES, SQL_ECHEANCES } from '../functions/src/base/tresorerie-base.js';
import { SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import { traduire, estCourrielTresorerie, OBJET_ECARTE } from '../functions/src/base/courrier-releve.js';
import { OBJET_COURRIEL } from '../functions/src/base/tresorerie-courriel-contenu.js';
import { validerReglagesMaison } from '../functions/src/securite/reglages-maison.js';
import { readdirSync, statSync } from 'node:fs';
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
        if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
        if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };   // 199 pas installée : aucune alerte
        if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };   // 200 pas installée : aucune alerte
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

function service({ base = fausseBase(), fiche = FICHE, maintenant = LUNDI_7H, secret = REGLAGE, modules = ['tresorerie'], envoyer = null, pieceMaxOctets, comptes = COMPTES, configuration = async () => CONFIG, verrou = null } = {}) {
  const evenements = [];
  const envois = [];
  const pris = verrou ?? new Set();
  const s = creerServiceCourriel({
    pieceMaxOctets, lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, lireReglages: async () => fiche, ...comptes, lireModulesActifs: async () => modules,
    lireSecret: async () => { if (secret instanceof Error) throw secret; return secret; },
    envoyer: envoyer ?? (async (args) => { envois.push(args); return { acceptes: args.a.length + args.cc.length, rejetes: 0 }; }),
    verrou: { prendre: async (id) => { if (pris.has(id)) return false; pris.add(id); return true; }, rendre: async (id) => { pris.delete(id); } },
    adresseApp: () => 'https://site-essai.web.app/#/tresorerie/tableau', maintenant: () => maintenant, dormir: async () => {}, journal: (e) => evenements.push(e),
  });
  return { s, base, evenements, envois, pris };
}
const erreurs = (p) => p.evenements.filter((e) => e.severity === 'ERROR');
const AUCUN_DETAIL = /100|1 000|Société|exemple\.test|mdp-|smtp\./i;
const MARDI_9H = Date.UTC(2026, 11, 15, 8, 5);

describe('T-PR9.S1 les réglages', () => {
  test('T-PR9.S1 valeurs mal formées = défauts ; dimanche 2 h et 3 h refusés (changement d\'heure) ; liste absente = vide', () => {
    assert.deepEqual(lireParametres({ tresorerie_courriel_jour: 9, tresorerie_courriel_heure: 'x' }), { a: [], copie: [], jour: 1, heure: 7, malForme: false });
    for (const heure of [2, 3]) assert.deepEqual(lireParametres({ tresorerie_courriel_jour: 7, tresorerie_courriel_heure: heure, tresorerie_courriel_a: ['a@exemple.test'] }), { a: ['a@exemple.test'], copie: [], jour: 1, heure: 7, malForme: true });
    assert.equal(lireParametres({ tresorerie_courriel_jour: 7, tresorerie_courriel_heure: 4 }).heure, 4);
    assert.equal(lireParametres(null).a.length, 0);
  });
  test('T-PR9.S1 une adresse mal formée dans la fiche NE FERME PAS les accès de la maison : liste vide + signal (jamais d\'exception)', () => {
    const f = validerReglagesMaison({ comptes_autorises: ['a@exemple.test'], tresorerie_courriel_a: ['pas une adresse'], tresorerie_courriel_copie: 'x', tresorerie_courriel_jour: 12, tresorerie_courriel_heure: 7 });
    assert.deepEqual([...f.comptes_autorises], ['a@exemple.test']);
    assert.deepEqual([...f.tresorerie_courriel_a], []); assert.deepEqual([...f.tresorerie_courriel_copie], []);
    assert.equal(f.tresorerie_courriel_mal_forme, true);
    assert.equal('tresorerie_courriel_jour' in f, false);
    assert.equal(validerReglagesMaison({ tresorerie_courriel_a: ['A@Exemple.test'], tresorerie_courriel_jour: 2 }).tresorerie_courriel_mal_forme, undefined);
  });
  test('T-PR9.S1 un réglage mal formé le jour dit : UNE ligne ERREUR « reglages », aucun envoi', async () => {
    const p = service({ fiche: { ...FICHE, tresorerie_courriel_mal_forme: true } });
    assert.equal((await p.s.passage()).code, 'reglages');
    assert.equal(p.envois.length, 0); assert.equal(erreurs(p).length, 1);
  });
  test('T-PR9.S1 liste vide = aucun envoi, dit sans alerte', async () => {
    const p = service({ fiche: {} });
    assert.equal((await p.s.passage()).motif, 'aucun_destinataire');
    assert.equal(p.envois.length, 0); assert.equal(p.base.journal.length, 0); assert.equal(erreurs(p).length, 0);
  });
});

describe('T-PR9.S2 les personnes autorisées', () => {
  test('T-PR9.S2 une adresse non autorisée dans « à » ET dans la COPIE n\'est jamais écrite ; elle est comptée sans être citée', async () => {
    const p = service({ fiche: { tresorerie_courriel_a: ['a@exemple.test', 'intrus@exemple.test'], tresorerie_courriel_copie: ['b@exemple.test', 'intrus2@exemple.test'] } });
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.deepEqual(p.envois[0].a, ['a@exemple.test']); assert.deepEqual(p.envois[0].cc, ['b@exemple.test']);
    assert.ok(!JSON.stringify(p.envois[0]).includes('intrus'));
    assert.equal(p.evenements.find((e) => e.motif === 'envoye').refusees, 2);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), /intrus|@/);
  });
  test('T-PR9.S2 aucune adresse autorisée dans « à » : aucun envoi ET une alerte « non_autorises »', async () => {
    const p = service({ fiche: { tresorerie_courriel_a: ['intrus@exemple.test'] } });
    assert.equal((await p.s.passage()).code, 'non_autorises');
    assert.equal(p.envois.length, 0); assert.equal(erreurs(p).length, 1);
  });
  test('T-PR9.S2 un titulaire (comptes réservés) est autorisé ; casse et espaces ignorés', async () => {
    const r = await adressesAutorisees([' T@Exemple.test ', 'a@exemple.test', 'x@exemple.test'], COMPTES);
    assert.deepEqual(r.gardees, ['t@exemple.test', 'a@exemple.test']);
    assert.equal(r.refusees, 1);
  });
});

describe('T-PR9.S3 quand la routine ne fait rien (et quand elle alerte)', () => {
  test('T-PR9.S3 pas le bon jour ou la bonne heure : rien ne part, la base n\'est pas ouverte, aucune ligne de journal', async () => {
    for (const quand of [Date.UTC(2026, 11, 15, 6, 5), Date.UTC(2026, 11, 14, 7, 5), Date.UTC(2026, 11, 14, 5, 5)]) {
      const p = service({ maintenant: quand });
      assert.equal((await p.s.passage()).motif, 'pas_l_heure');
      assert.equal(p.envois.length, 0); assert.equal(p.base.journal.length, 0); assert.equal(p.evenements.length, 0);
    }
  });
  test('T-PR9.S3 le module éteint est voulu : aucun envoi, pas d\'alerte, base fermée', async () => {
    const p = service({ modules: ['achats'] });
    assert.equal((await p.s.passage()).motif, 'module_eteint');
    assert.equal(p.base.journal.length, 0); assert.equal(erreurs(p).length, 0);
  });
  test('T-PR9.S3 le jour dit, avec des adresses réglées : fiche des comptes, configuration, modules, migration absente = UNE alerte chacun (jamais un silence)', async () => {
    const cas = [
      ['liste des comptes illisible (= liste vide)', { comptes: { comptesTresorerie: async () => { throw new Error('x'); }, comptesTitulaires: async () => [] } }, 'non_autorises'],
      ['configuration illisible', { configuration: async () => { throw new Error('x'); } }, 'reglages'],
      ['migration absente', { base: fausseBase({ erreurSur: SQL_ENTRER_COPIE, erreur: Object.assign(new Error('absente'), { code: '42883' }) }) }, 'pas_installe'],
    ];
    for (const [nom, sur, code] of cas) {
      const p = service(sur);
      const r = await p.s.passage();
      assert.equal(r.code, code, nom); assert.equal(p.envois.length, 0, nom); assert.equal(erreurs(p).length, 1, nom);
    }
    const p = service({ fiche: { ...FICHE } });
    p.s = creerServiceCourriel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: p.base.ouvrir, lireReglages: async () => FICHE, ...COMPTES, lireModulesActifs: async () => { throw new Error('x'); }, lireSecret: async () => REGLAGE, envoyer: async () => ({}), maintenant: () => LUNDI_7H, journal: (e) => p.evenements.push(e) });
    assert.equal((await p.s.passage()).code, 'reglages');
  });
  test('T-PR9.S3 une fiche illisible : avertissement, pas d\'alerte (on ne sait pas si c\'est l\'heure)', async () => {
    const evenements = [];
    const s = creerServiceCourriel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => { throw new Error('jamais'); }, lireReglages: async () => { throw new Error('x'); }, ...COMPTES, lireModulesActifs: async () => [], lireSecret: async () => REGLAGE, envoyer: async () => ({}), maintenant: () => LUNDI_7H, journal: (e) => evenements.push(e) });
    assert.equal((await s.passage()).motif, 'fiche_illisible');
    assert.equal(evenements.filter((e) => e.severity === 'ERROR').length, 0);
  });
  test('T-PR9.S3 un état trop gros ou une date invalide : même contrôle que l\'aperçu, alerte « lecture »', async () => {
    const p = service({ base: fausseBase({ aujourdhui: 'demain' }) });
    assert.equal((await p.s.passage()).code, 'lecture');
    assert.equal(p.envois.length, 0);
  });
  test('T-PR9.S3 le jour et l\'heure sont des réglages ; l\'heure se lit à Paris, en hiver comme en été (lundi 7 h = 6 h ou 5 h UTC)', async () => {
    const fiche = { ...FICHE, tresorerie_courriel_jour: 2, tresorerie_courriel_heure: 9 };
    assert.equal((await service({ fiche }).s.passage()).motif, 'pas_l_heure');
    assert.equal((await service({ fiche, maintenant: MARDI_9H }).s.passage()).motif, 'envoye');
    assert.deepEqual(momentParis(MARDI_9H), { jour: 2, heure: 9 });
    assert.deepEqual(momentParis(Date.UTC(2026, 5, 15, 5, 5)), { jour: 1, heure: 7 });   // lundi 15/06/2026, heure d'été
    assert.deepEqual(momentParis(Date.UTC(2026, 5, 15, 6, 5)), { jour: 1, heure: 8 });
  });
});

describe('T-PR9.S3b la pièce jointe bornée', () => {
  test('T-PR9.S3b le classeur du jour est joint, un vrai zip', async () => {
    const p = service();
    await p.s.passage();
    const e = p.envois[0];
    assert.equal(e.piece.nom, '2026-12-15 tresorerie.xlsx');
    assert.equal(e.piece.contenu.subarray(0, 2).toString(), 'PK');
    assert.match(e.texte, /joint à cet e-mail/);
  });
  test('T-PR9.S3b plus gros que la borne : l\'e-mail part SANS pièce, avec la phrase de repli et le bouton', async () => {
    const p = service({ pieceMaxOctets: 10 });
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.equal(p.envois[0].piece, null);
    assert.match(p.envois[0].texte, /n'a pas pu être joint/); assert.match(p.envois[0].html, /Ouvrir la trésorerie/);
    assert.equal(PIECE_MAX_OCTETS, 10 * 1024 * 1024);
  });
});

describe('T-PR9.S4 le jour dit : UN envoi, jamais deux', () => {
  test('T-PR9.S4 un envoi avec le bon objet, les bons « à » et « cc », le contenu du serveur et le lien de l\'écran', async () => {
    const p = service();
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.equal(p.envois.length, 1);
    const e = p.envois[0];
    assert.deepEqual(e.a, ['a@exemple.test']); assert.deepEqual(e.cc, ['b@exemple.test']);
    assert.equal(e.objet, OBJET_COURRIEL); assert.match(e.texte, /À payer en retard/); assert.match(e.html, /site-essai\.web\.app\/#\/tresorerie\/tableau/);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
  test('T-PR9.S4 un deuxième passage le même jour (ordonnanceur en double) : le verrou du jour l\'arrête, un seul e-mail parti', async () => {
    const verrou = new Set();
    const p1 = service({ verrou }); const p2 = service({ verrou });
    assert.equal((await p1.s.passage()).motif, 'envoye');
    assert.equal((await p2.s.passage()).motif, 'deja_envoye');
    assert.equal(p1.envois.length + p2.envois.length, 1);
    assert.equal(erreurs(p2).length, 0);
  });
  test('T-PR9.S4 le verrou ne dépend que de l\'espace et du jour (jamais d\'une adresse ni d\'un montant)', async () => {
    const p = service();
    await p.s.passage();
    assert.deepEqual([...p.pris], ['espaceessai_2026-12-15']);
  });
  test('T-PR9.S4 des adresses rejetées par le serveur d\'envoi : l\'e-mail est noté partiel et alerté', async () => {
    const p = service({ envoyer: async () => ({ acceptes: 1, rejetes: 1 }) });
    const r = await p.s.passage();
    assert.equal(r.motif, 'envoye_partiel');
    assert.equal(erreurs(p).length, 1);
    assert.equal(p.evenements.find((e) => e.motif === 'envoye').rejetes, 1);
  });
});

describe('T-PR9.S5 les échecs d\'envoi', () => {
  test('T-PR9.S5 un échec AVANT l\'envoi du contenu : 3 essais, UNE seule ligne ERREUR, le verrou est rendu', async () => {
    let essais = 0;
    const p = service({ envoyer: async () => { essais += 1; throw new ErreurEnvoi('smtp_injoignable', true); } });
    const r = await p.s.passage();
    assert.equal(essais, 3); assert.equal(r.code, 'smtp_injoignable'); assert.equal(erreurs(p).length, 1);
    assert.equal(p.pris.size, 0);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
  test('T-PR9.S5 un échec PENDANT ou après l\'envoi du contenu : AUCUN nouvel essai (pas de double), le verrou reste, une alerte', async () => {
    let essais = 0;
    const p = service({ envoyer: async () => { essais += 1; throw new ErreurEnvoi('smtp_injoignable', false); } });
    assert.equal((await p.s.passage()).code, 'smtp_injoignable');
    assert.equal(essais, 1); assert.equal(p.pris.size, 1); assert.equal(erreurs(p).length, 1);
  });
  test('T-PR9.S5 un essai à moitié réussi : le 2e essai (après un échec avant contenu) réussit, un seul e-mail parti, aucune ERREUR', async () => {
    let essais = 0; const partis = [];
    const p = service({ envoyer: async (a) => { essais += 1; if (essais === 1) throw new ErreurEnvoi('smtp_injoignable', true); partis.push(a); return { acceptes: 1, rejetes: 0 }; } });
    assert.equal((await p.s.passage()).motif, 'envoye');
    assert.equal(partis.length, 1); assert.equal(erreurs(p).length, 0);
  });
  test('T-PR9.S5 la ligne de journal ne garde que la liste blanche et des codes courts', () => {
    const l = JSON.parse(ligneDeJournalCourriel({ severity: 'ERROR', message: MESSAGE_ALERTE_COURRIEL, code: 'x'.repeat(100), montant: 100, nom: 'Société A', adresse: 'a@exemple.test' }));
    assert.deepEqual(Object.keys(l).sort(), ['code', 'message', 'severity']);
    assert.ok(l.code.length <= 40);
  });
});

describe('T-PR9.S6 le réglage d\'envoi (secret)', () => {
  test('T-PR9.S6 secret absent ou incomplet : aucune connexion, UNE ligne ERREUR « reglage_smtp », aucun verrou gardé', async () => {
    for (const secret of [new Error('absent'), '{}', 'pas du json']) {
      const p = service({ secret });
      assert.equal((await p.s.passage()).code, 'reglage_smtp');
      assert.equal(p.envois.length, 0); assert.equal(erreurs(p).length, 1); assert.equal(p.pris.size, 0);
    }
  });
  test('T-PR9.S6 le nom du secret suit la règle des espaces ; un réglage valide se lit, un domaine absent est refusé', () => {
    assert.equal(nomSecretEnvoi('mca-etancheite'), 'MCAETANCHEITE_TRESORERIE_SMTP');
    assert.equal(lireReglageEnvoi(REGLAGE).port, 587);
    assert.equal(lireReglageEnvoi(JSON.stringify({ ...JSON.parse(REGLAGE), de: 'sans domaine' })), null);
  });
});

describe('T-PR9.S7 la lecture : seule, sous l\'identité du robot de lecture', () => {
  test('T-PR9.S7 un seul état (repeatable read, lecture seule), aucune écriture, identité robot:copie', async () => {
    const p = service();
    await p.s.passage();
    const sqls = p.base.sqls();
    assert.equal(sqls.filter((x) => x === 'begin isolation level repeatable read read only').length, 1);
    assert.equal(sqls.filter((x) => x === 'begin').length, 0);
    for (const q of sqls) assert.doesNotMatch(q, /\b(insert|update|delete|truncate)\b/i, q);
    assert.equal(p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs[1], 'robot:copie');
  });
  test('T-PR9.S7 la base injoignable : UNE ligne ERREUR au message fixe, aucun envoi, aucun détail', async () => {
    const p = service({ base: fausseBase({ erreurSur: SQL_ECHEANCES }) });
    assert.equal((await p.s.passage()).motif, 'echec');
    assert.equal(p.envois.length, 0);
    assert.deepEqual(erreurs(p).map((e) => e.message), [MESSAGE_ALERTE_COURRIEL]);
    assert.doesNotMatch(p.evenements.map(ligneDeJournalCourriel).join('\n'), AUCUN_DETAIL);
  });
});

describe('T-PR9.S8 les deux actions de l\'écran', () => {
  const NOMS = ['tresorerie_lire_courriel', 'tresorerie_apercu_courriel'];
  const fichiers = (d) => readdirSync(d).flatMap((n) => { const c = `${d}/${n}`; return n === 'node_modules' ? [] : statSync(c).isDirectory() ? fichiers(c) : /\.js$/.test(n) ? [c] : []; });
  test('T-PR9.S8 aucun outil MCP, aucune liste d\'assistant, aucun pont n8n ne cite ces deux actions (écran seulement)', () => {
    const racine = new URL('..', import.meta.url).pathname;
    const cites = fichiers(`${racine}functions/src`).filter((f) => NOMS.some((n) => readFileSync(f, 'utf8').includes(n))).map((f) => f.slice(racine.length));
    assert.deepEqual(cites, ['functions/src/base/tresorerie-base.js']);
  });
});

describe('T-PR9.S9 l\'envoi lui-même (faux serveur d\'envoi)', () => {
  const faux = (sur = {}) => { const appels = []; return { appels, createTransport: (o) => ({ sendMail: async (m) => { appels.push({ o, m }); if (sur.erreur) throw sur.erreur; return { accepted: m.to.map((x) => x.address), rejected: sur.rejected ?? [] }; }, close() {} }) }; };
  const base = { reglage: REGLAGE, a: ['a@exemple.test'], cc: [], objet: 'Objet', texte: 't', html: '<p>h</p>', jour: '2026-12-14' };
  test('T-PR9.S9 un seul sendMail, adresses en objets, expéditeur du réglage, pas de copie cachée, identifiant FIXE par jour, pièce jointe sous son nom, délai de 120 s', async () => {
    const n = faux();
    const r = await envoyerCourriel({ ...base, cc: ['b@exemple.test'], piece: { nom: 'x.xlsx', contenu: Buffer.from('PK') }, nodemailer: n });
    assert.deepEqual(r, { acceptes: 1, rejetes: 0 });
    const { m, o } = n.appels[0];
    assert.equal(n.appels.length, 1); assert.equal(m.from, 'Assistant <assistant@exemple.test>');
    assert.deepEqual(m.to, [{ address: 'a@exemple.test' }]); assert.deepEqual(m.cc, [{ address: 'b@exemple.test' }]);
    assert.equal('bcc' in m, false);
    assert.equal(m.messageId, `<${PREFIXE_ID_MESSAGE}2026-12-14@exemple.test>`);
    assert.deepEqual(m.attachments.map((x) => x.filename), ['x.xlsx']);
    assert.equal(o.requireTLS, true); assert.equal(o.socketTimeout, 120_000);
  });
  test('T-PR9.S9 une adresse déjà destinataire est retirée de la copie ; une adresse avec virgule, point-virgule, guillemet ou parenthèse est refusée avant tout envoi', async () => {
    const n = faux();
    await envoyerCourriel({ ...base, a: ['a@exemple.test'], cc: ['A@exemple.test', 'b@exemple.test'], nodemailer: n });
    assert.deepEqual(n.appels[0].m.cc, [{ address: 'b@exemple.test' }]);
    for (const mauvaise of ['a,b@exemple.test', 'a;b@exemple.test', '"a"@exemple.test', 'a(b)@exemple.test']) await assert.rejects(envoyerCourriel({ ...base, a: [mauvaise], nodemailer: n }), ErreurEnvoi, mauvaise);
    assert.equal(n.appels.length, 1);
  });
  test('T-PR9.S9 des adresses rejetées sont comptées (rejetes) ; une bibliothèque qui ne rend rien d\'accepté = refus', async () => {
    assert.deepEqual(await envoyerCourriel({ ...base, nodemailer: faux({ rejected: ['z@exemple.test'] }) }), { acceptes: 1, rejetes: 1 });
    const vide = { createTransport: () => ({ sendMail: async () => ({ accepted: [], rejected: ['a@exemple.test'] }), close() {} }) };
    await assert.rejects(envoyerCourriel({ ...base, nodemailer: vide }), (e) => e.code === 'smtp_refuse');
  });
  test('T-PR9.S9 les erreurs deviennent un code fermé sans leur texte ; « avant le contenu » seulement pour la connexion et la négociation, jamais pendant DATA', async () => {
    const essai = (c, commande, plus = {}) => envoyerCourriel({ ...base, nodemailer: faux({ erreur: Object.assign(new Error('535 mdp-secret-essai'), { code: c, command: commande, ...plus }) }) }).catch((e) => e);
    let e = await essai('EAUTH', 'AUTH PLAIN'); assert.equal(e.code, 'smtp_refuse'); assert.equal(e.avantContenu, true); assert.doesNotMatch(e.message, /mdp|535/);
    e = await essai('ESOCKET', 'CONN', { originalCode: 'ECONNREFUSED' }); assert.equal(e.code, 'smtp_injoignable'); assert.equal(e.avantContenu, true);
    e = await essai('ETIMEDOUT', 'CONN', { timeoutType: 'CONNECT_TIMEOUT' }); assert.equal(e.avantContenu, true);
    // La bibliothèque rend les mêmes codes et la même commande pour une coupure ou un silence APRÈS le contenu : dans le doute, pas « avant ».
    e = await essai('ECONNECTION', 'CONN'); assert.equal(e.code, 'smtp_injoignable'); assert.equal(e.avantContenu, false);
    e = await essai('ETIMEDOUT', 'CONN', { timeoutType: 'SOCKET_TIMEOUT' }); assert.equal(e.avantContenu, false);
    e = await essai('ETIMEDOUT', 'DATA'); assert.equal(e.code, 'smtp_injoignable'); assert.equal(e.avantContenu, false);
    e = await essai('ESOCKET', 'API'); assert.equal(e.avantContenu, false);
    e = await essai('EENVELOPE', 'RCPT TO'); assert.equal(e.code, 'smtp_refuse'); assert.equal(e.avantContenu, false);
  });
  test('T-PR9.S9 liste vide, réglage incomplet, pièce invalide : refusés avant tout envoi', async () => {
    const n = faux();
    await assert.rejects(envoyerCourriel({ ...base, a: [], nodemailer: n }), ErreurEnvoi);
    await assert.rejects(envoyerCourriel({ ...base, reglage: '{}', nodemailer: n }), (e) => e.code === 'reglage_smtp');
    await assert.rejects(envoyerCourriel({ ...base, piece: { nom: 'x' }, nodemailer: n }), ErreurEnvoi);
    assert.equal(n.appels.length, 0);
  });
  test('T-PR9.S9 un seul fichier envoie : seul index.js charge le fichier d\'envoi (import dynamique), un seul sendMail, to et cc viennent des arguments, ni bcc ni reply-to', () => {
    const racine = new URL('..', import.meta.url).pathname;
    const envoi = readFileSync(`${racine}functions/src/base/tresorerie-courriel-envoi.js`, 'utf8');
    assert.equal([...envoi.matchAll(/sendMail\(\{/g)].length, 1);
    assert.match(envoi, /to: a\.map\(/); assert.match(envoi, /cc: copies\.length/);
    assert.ok(!/\bbcc\b|replyTo/i.test(envoi));
    assert.match(envoi, /import\('nodemailer'\)/);
    const importeurs = readdirSync(`${racine}functions/src`, { recursive: true }).filter((f) => /\.js$/.test(f) && readFileSync(`${racine}functions/src/${f}`, 'utf8').includes("import('./base/tresorerie-courriel-envoi.js')"));
    assert.deepEqual(importeurs, ['index.js']);
  });
});

describe('T-PR9.S10 le Courrier écarte l\'e-mail du lundi, ses réponses et ses avis de non-remise', () => {
  const ID = `<${PREFIXE_ID_MESSAGE}2026-12-14@exemple.test>`;
  const entetes = (extra) => `From: ${extra.from ?? 'x@exemple.test'}\r\nTo: a@exemple.test\r\nDate: Mon, 14 Dec 2026 08:00:00 +0100\r\nSubject: ${extra.objet}\r\nMessage-ID: ${extra.id ?? '<autre@exemple.test>'}\r\n${extra.plus ?? ''}Content-Type: text/plain; charset=utf-8\r\n\r\n${extra.corps ?? 'Bonjour'}\r\n`;
  const lire = (src) => traduire(Buffer.from(src), { uid: 1, uidvalidity: 1, recuLe: new Date('2026-12-14T08:00:00Z'), adresseBoite: 'boite@exemple.test' });
  test('T-PR9.S10 une réponse (In-Reply-To / References) est écartée', async () => {
    assert.equal((await lire(entetes({ objet: 'Question sur ma facture', plus: `In-Reply-To: ${ID}\r\nReferences: ${ID}\r\n` }))).aEcarter, true);
  });
  test('T-PR9.S10 l\'e-mail du lundi lui-même (son identifiant) est écarté ; une réponse sans en-têtes mais avec l\'objet exact (RE:, TR:) aussi', async () => {
    assert.equal((await lire(entetes({ objet: 'Autre chose', id: ID }))).aEcarter, true);
    assert.equal((await lire(entetes({ objet: `RE: ${OBJET_COURRIEL}` }))).aEcarter, true);
    assert.equal((await lire(entetes({ objet: `TR : re: ${OBJET_COURRIEL}` }))).aEcarter, true);
    assert.equal(OBJET_ECARTE, OBJET_COURRIEL);
  });
  test('T-PR9.S10 un avis de non-remise qui cite l\'identifiant dans son corps est écarté', async () => {
    const avis = entetes({ objet: 'Undelivered Mail Returned to Sender', from: 'MAILER-DAEMON@exemple.test', corps: `Le message n'a pas pu être remis.\r\n\r\nMessage-ID: ${ID}\r\nSubject: ${OBJET_COURRIEL}` });
    assert.equal((await lire(avis)).aEcarter, true);
    assert.equal(estCourrielTresorerie({ source: Buffer.from(avis), tropLourd: true, objet: 'x' }), false, 'hors source brute (trop lourd) : seuls les en-têtes comptent');
  });
  test('T-PR9.S10 un e-mail normal n\'est PAS écarté (même s\'il parle de trésorerie)', async () => {
    assert.equal((await lire(entetes({ objet: 'Facture 123', corps: 'Voici ma facture de trésorerie' }))).aEcarter, false);
    assert.equal((await lire(entetes({ objet: 'Trésorerie : question', plus: 'In-Reply-To: <autre@exemple.test>\r\n' }))).aEcarter, false);
  });
  test('T-PR9.S10 la boucle de relève saute un message écarté sans le déposer', () => {
    assert.deepEqual([...PREFIXES_ID_ECARTES], [PREFIXE_ID_MESSAGE, 'echeances-semaine-']);
    assert.match(readFileSync(new URL('../functions/src/base/courrier-releve.js', import.meta.url), 'utf8'), /if \(courriel\.aEcarter\) \{ await tracer\('vu'\)/);
  });
});

describe('T-PR9.S11 l\'état de l\'écran et l\'alerte', () => {
  test('T-PR9.S11 l\'état ne rend que des nombres et un drapeau : jamais une adresse ni un secret', async () => {
    const e = await etatCourriel({ fiche: FICHE, ...COMPTES, lireSecret: async () => REGLAGE, espace: ESPACE });
    assert.deepEqual(e, { destinataires: 1, copie: 1, refusees: 1, jour: 1, heure: 7, envoi_branche: true });
    assert.deepEqual(await etatCourriel({ fiche: {}, ...COMPTES, lireSecret: async () => { throw new Error('absent'); }, espace: ESPACE }), { destinataires: 0, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: false });
  });
  test('T-PR9.S11 l\'alerte e-mail : essai à blanc sans écriture, puis un canal et UNE politique sur la ligne exacte du serveur ; aucune adresse dans le dépôt', async () => {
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
