// PR R-A (migration 091) : la MESURE DES ÉCARTS de la lecture de l'IA, côté serveur (functions/src/base/ecarts-lecture.js) : les trois portes `ecarts_*`, leurs droits par voie, le taux, la liste,
// les cas « donnée manquante ». Faux PostgreSQL en mémoire, aucun réseau. Données INVENTÉES (exemple.test, identifiants fictifs). Les critères de la base (RA1 à RA4, RA7 à RA9, RA19, RA20)
// sont dans outils/base/tests/91_ecarts_lecture.sql. Chaque test commence par le numéro du critère du brief R-A.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { creerServiceEcarts, ACTION_ENREGISTRER, ACTION_CHANGER_CAUSE, ACTION_LIRE, ACTIONS_ECARTS, MESSAGES } from '../functions/src/base/ecarts-lecture.js';
import { DECLARATIONS, SQL_NOMS_FOURNISSEURS, SQL_NUMERATEUR, SQL_NUMERATEUR_PAR_ENTITE, SQL_LUS_ENTETE, SQL_LUS_LIGNES, SQL_LUS_ENTETE_PAR_ENTITE, SQL_LUS_LIGNES_PAR_ENTITE } from '../functions/src/base/ecarts-lecture-declarations.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const PROPRIETAIRE = 'proprietaire@exemple.test';   // le compte « réservé » de ces essais (la liste injectée remplace COMPTES_BASE)
const ALICE = 'alice@exemple.test';
const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const INCONNU = '99999999-9999-4999-8999-999999999999';
const FOURNISSEUR_A = '33333333-3333-4333-8333-333333333333';
const ECRAN = { voie: 'navigateur', email: PROPRIETAIRE };
const ECRAN_ALICE = { voie: 'navigateur', email: ALICE };
const N8N = { voie: 'n8n', email: 'n8n' };
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|alice|proprietaire|\bpg\b|relation/i.test(String(e.message));
const MAINTENANT = Date.UTC(2026, 11, 15, 11, 0, 0);

// Un type de lecture FICTIF (RA14) : il n'existe que dans ces essais, la base n'accepte que `facture_achat`.
const DECL_FICTIVE = Object.freeze({
  ...DECLARATIONS,
  courrier_essai: Object.freeze({ historique: 'propre', objet_type: 'document', champs: Object.freeze(['titre', 'date']), libelles_champs: Object.freeze({ titre: 'Titre', date: 'Date' }),
    ouvrir: Object.freeze({ route: 'ecran-essai/document', parametre: 'document', mise_en_evidence: 'champ' }) }),
  doc_essai: Object.freeze({ historique: 'propre', objet_type: 'document', champs: Object.freeze(['titre']), libelles_champs: Object.freeze({ titre: 'Titre' }),
    lus: Object.freeze({ entete: Object.freeze({ sql: 'select 7::integer as nb_lus /* essai entete */', sqlParEntite: 'select e as entite_id, 7::integer as nb_lus /* essai par entite */' }), de: () => 'entete' }) }),
});

/**
 * Faux `pg` : les écarts et les causes en mémoire (ajout seul), les réponses de comptage fixées par l'essai. Une requête inattendue LÈVE une erreur.
 * `numerateur`, `lusEntete`, `lusLignes` : lignes rendues ; `liste` : lignes de la vue ; `erreurSur` : un morceau de SQL dont la requête échoue avec `erreur`.
 */
function fausseBase({ noms = [], installe = true, ecarts = [], numerateur = [], numerateurParEntite = [], lusEntete = [{ nb_lus: 0 }], lusLignes = [{ nb_lus: 0 }], lusEnteteParEntite = [], lusLignesParEntite = [], liste = [], erreurSur = null, erreur = null } = {}) {
  const journal = [];
  const causes = [];
  const lignes = [...ecarts];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (erreurSur && sql.includes(erreurSur)) throw erreur ?? Object.assign(new Error('détail interne alice@exemple.test mdp-essai'), { code: '57P01' });
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}] };
      if (sql.startsWith('insert into public.ecarts_lecture')) { const id = `aaaaaaaa-aaaa-4aaa-8aaa-${String(lignes.length + 1).padStart(12, '0')}`; lignes.push({ id, valeurs }); return { rows: [{ id }] }; }
      if (sql.startsWith('insert into public.ecarts_causes')) { causes.push({ source: valeurs[0], id: valeurs[1], cause: valeurs[2], precision: valeurs[3] }); return { rows: [] }; }
      if (sql.startsWith('select v.cause, v.precision_cause from public.v_ecarts_lecture')) {
        const [source, id] = valeurs;
        const connu = lignes.some((l) => l.id === id) || id === E1 || id === E2;
        if (!connu) return { rows: [] };
        const c = causes.filter((x) => x.source === source && x.id === id).at(-1);
        return { rows: [{ cause: c?.cause ?? 'ia_trompee', precision_cause: c?.precision ?? null }] };
      }
      if (sql === SQL_NOMS_FOURNISSEURS) return { rows: noms };
      if (sql === SQL_NUMERATEUR) return { rows: numerateur };
      if (sql === SQL_NUMERATEUR_PAR_ENTITE) return { rows: numerateurParEntite };
      if (sql === SQL_LUS_ENTETE) return { rows: lusEntete };
      if (sql === SQL_LUS_LIGNES) return { rows: lusLignes };
      if (sql === SQL_LUS_ENTETE_PAR_ENTITE) return { rows: lusEnteteParEntite };
      if (sql === SQL_LUS_LIGNES_PAR_ENTITE) return { rows: lusLignesParEntite };
      if (sql.includes('/* essai entete */')) return { rows: [{ nb_lus: 7 }] };
      if (sql.startsWith('select v.ecart_id, v.source_ecart')) return { rows: liste };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const ouvertures = () => journal.filter((j) => /^begin/.test(j.sql)).length;
  return { ouvrir, journal, lignes, causes, sqls: () => journal.map((j) => j.sql), ouvertures };
}
function service({ base = fausseBase(), configuration = async () => CONFIG, declarations = DECL_FICTIVE, comptesJerome = [PROPRIETAIRE] } = {}) {
  const evenements = [];
  const s = creerServiceEcarts({ lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, comptesJerome, journal: (e) => evenements.push(e), maintenant: () => MAINTENANT, declarations });
  return { s, base, evenements };
}
const posee = (base) => base.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1).valeurs;
const ecartFictif = (sur = {}) => ({ type_lecture: 'courrier_essai', objet_type: 'document', objet_id: 'doc-1', champ: 'titre', valeur_lue_brute: 'Devis  ', valeur_humaine: 'Devis 12', lu_le: '2026-12-10T08:00:00Z', ...sur });

describe('RA5 la valeur lue est gardée telle quelle ; le caractère nul est refusé avant la base', () => {
  test('RA5 enregistrer garde la valeur brute et la valeur humaine octet pour octet (espaces de bord, retour à la ligne, accents, zéros de tête, chaîne vide) ; corrige_le ne vient pas de l\'appelant', async () => {
    for (const brute of ['  100,00 \n', '0012', '', ' ', 'café à 100 €', 'a\nb\r\nc', 'x'.repeat(4000)]) {
      const p = service();
      await p.s.enregistrer(ECRAN, ecartFictif({ valeur_lue_brute: brute, valeur_humaine: '120,00' }));
      assert.equal(p.base.lignes[0].valeurs[5], brute);
      assert.equal(p.base.lignes[0].valeurs[6], '120,00');
    }
    const p = service();
    await assert.rejects(p.s.executer(ECRAN, { action: ACTION_ENREGISTRER, ...ecartFictif({ corrige_le: '2026-12-11T08:00:00Z' }) }), refuse(400, 'demande_invalide'));   // clé inconnue : refusée avant la base ; aucune colonne corrige_le n'est écrite
    assert.ok(!p.base.sqls().some((q) => /corrige_le/.test(q)));
  });
  test('RA5 4 001 caractères, un texte avec le caractère nul, un lu_le absent, mal écrit ou impossible : 400, base jamais ouverte', async () => {
    const mauvais = {
      'valeur lue de 4 001 caractères': { valeur_lue_brute: 'x'.repeat(4001) }, 'valeur humaine de 4 001 caractères': { valeur_humaine: 'x'.repeat(4001) },
      'caractère nul dans la valeur lue': { valeur_lue_brute: 'a\u0000b' }, 'caractère nul dans la valeur humaine': { valeur_humaine: '\u0000' }, 'caractère nul dans l\'identifiant': { objet_id: 'a\u0000b' },
      'caractère nul dans la version': { version_lecture: 'v\u0000' }, 'caractère nul dans l\'entité': { entite_id: '\u0000' },
      'lu_le absent': { lu_le: undefined }, 'lu_le pas une date': { lu_le: 'hier' }, 'lu_le non texte': { lu_le: 1765000000000 },
      'objet vide': { objet_id: '' }, 'objet de 81 caractères': { objet_id: 'x'.repeat(81) }, 'objet avec espace de bord': { objet_id: ' doc' }, 'sous-objet vide': { sous_objet_id: '' },
      'version de 121 caractères': { version_lecture: 'x'.repeat(121) }, 'champ hors liste': { champ: 'inconnu' }, 'objet_type faux': { objet_type: 'facture' }, 'valeur non texte': { valeur_humaine: 12 },
    };
    for (const [nom, sur] of Object.entries(mauvais)) {
      const p = service();
      await assert.rejects(p.s.enregistrer(ECRAN, ecartFictif(sur)), refuse(400, 'demande_invalide'), nom);
      assert.equal(p.base.ouvertures(), 0, nom);
    }
    const p = service();
    await p.s.enregistrer(ECRAN, ecartFictif({ objet_id: 'x'.repeat(80), version_lecture: 'x'.repeat(120) }));
    assert.equal(p.base.lignes.length, 1);
  });
});

describe('RA6 le « pourquoi »', () => {
  test('RA6 changer_cause ajoute une ligne : ia_trompee → autre → ia_trompee = deux lignes, l\'ancienne reste ; même cause et même précision : inchangé, rien d\'écrit', async () => {
    const p = service();
    const a = await p.s.changerCause(ECRAN_ALICE, { source_ecart: 'factures_corrections', ecart_id: E1, cause: 'autre', precision: 'le fournisseur a changé son document', cause_attendue: 'ia_trompee' });
    assert.deepEqual([a.cause, a.precision_cause, a.ancienne_cause], ['autre', 'le fournisseur a changé son document', 'ia_trompee']);
    const same = await p.s.changerCause(ECRAN_ALICE, { source_ecart: 'factures_corrections', ecart_id: E1, cause: 'autre', precision: 'le fournisseur a changé son document', cause_attendue: 'autre' });
    assert.equal(same.inchange, true);
    assert.equal(p.base.causes.length, 1, 'rien d\'écrit pour le même changement');
    const autrePrecision = await p.s.changerCause(ECRAN_ALICE, { source_ecart: 'factures_corrections', ecart_id: E1, cause: 'autre', precision: 'autre mot', cause_attendue: 'autre' });
    assert.equal(autrePrecision.inchange, undefined);
    const b = await p.s.changerCause(ECRAN_ALICE, { source_ecart: 'factures_corrections', ecart_id: E1, cause: 'ia_trompee', cause_attendue: 'autre' });
    assert.equal(b.cause, 'ia_trompee');
    assert.deepEqual(p.base.causes.map((c) => c.cause), ['autre', 'autre', 'ia_trompee']);
    assert.equal(posee(p.base)[1], ALICE);
    assert.equal(p.base.sqls().at(-1), 'commit');
  });
  test('RA6 le verrou de l\'écart est pris AVANT de lire la cause actuelle (deux personnes au même instant : la seconde voit « a changé »)', async () => {
    const p = service();
    await p.s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' });
    const q = p.base.sqls();
    const verrou = q.findIndex((x) => x.includes('pg_advisory_xact_lock'));
    const courante = q.findIndex((x) => x.startsWith('select v.cause'));
    const ajout = q.findIndex((x) => x.startsWith('insert into public.ecarts_causes'));
    assert.ok(verrou > 0 && verrou < courante && courante < ajout);
  });
  test('RA6 cause_attendue périmée : 409 « a changé », la réponse porte cause_actuelle SEULE, rien n\'est écrit', async () => {
    const p = service();
    await assert.rejects(p.s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'ia_trompee', cause_attendue: 'autre' }), (e) => {
      assert.equal(e.statut, 409);
      assert.equal(e.code, 'a_change');
      assert.deepEqual(e.details, { cause_actuelle: 'ia_trompee' });
      assert.doesNotMatch(JSON.stringify(e.details) + e.message, /exemple|valeur/);
      return true;
    });
    assert.equal(p.base.causes.length, 0);
    assert.ok(p.base.sqls().includes('rollback'));
  });
  test('RA6 précision refusée avec ia_trompee, vide, de 201 caractères, avec un caractère de contrôle ou un espace de bord ; 200 acceptés ; cause ou source hors liste : 400 ; écart inconnu : 404', async () => {
    const p = service();
    const base = { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' };
    for (const [nom, sur] of Object.entries({
      'précision avec ia_trompee': { cause: 'ia_trompee', precision: 'x', cause_attendue: 'autre' }, 'précision vide': { precision: '' }, '201 caractères': { precision: 'x'.repeat(201) },
      'retour à la ligne': { precision: 'a\nb' }, 'espace de bord': { precision: ' x' }, 'caractère nul': { precision: 'a\u0000' }, 'précision non texte': { precision: 5 },
      'cause hors liste': { cause: 'peut-etre' }, 'cause attendue hors liste': { cause_attendue: 'x' }, 'source hors liste': { source_ecart: 'courrier' }, 'identifiant pas un uuid': { ecart_id: 'abc' },
    })) await assert.rejects(p.s.changerCause(ECRAN, { ...base, ...sur }), refuse(400, 'demande_invalide'), nom);
    assert.equal(p.base.ouvertures(), 0);
    await p.s.changerCause(ECRAN, { ...base, precision: 'x'.repeat(200) });
    await assert.rejects(p.s.changerCause(ECRAN, { ...base, ecart_id: INCONNU }), refuse(404, 'ecart_introuvable'));
  });
  test('RA6 enregistrer avec pourquoi = autre écrit aussi la première ligne de cause, dans la MÊME transaction ; par défaut ia_trompee : aucune ligne de cause', async () => {
    const p = service();
    const r = await p.s.enregistrer(ECRAN, ecartFictif({ pourquoi: 'autre', precision: 'document modifié' }));
    assert.equal(r.cause, 'autre');
    assert.deepEqual(p.base.causes.map((c) => [c.source, c.cause, c.precision]), [['ecarts_lecture', 'autre', 'document modifié']]);
    const q = p.base.sqls();
    assert.equal(q.filter((x) => x === 'commit').length, 1);
    assert.ok(q.findIndex((x) => x.startsWith('insert into public.ecarts_lecture')) < q.findIndex((x) => x.startsWith('insert into public.ecarts_causes')));
    const p2 = service();
    assert.equal((await p2.s.enregistrer(ECRAN, ecartFictif())).cause, 'ia_trompee');
    assert.equal(p2.base.causes.length, 0);
    await assert.rejects(p2.s.enregistrer(ECRAN, ecartFictif({ pourquoi: 'ia_trompee', precision: 'x' })), refuse(400, 'demande_invalide'));
  });
});

describe('RA10 le taux rendu par la porte', () => {
  test('RA10 une ligne par champ DÉCLARÉ, même à zéro écart ; 4 écarts sur 100 = 96,0 % de réussite, vert (R-C1) ; 3 sur 4 lectures : « pas assez de données » (jamais 0)', async () => {
    const base = fausseBase({ numerateur: [{ champ: 'montant_ttc', nb_ecarts: 4 }, { champ: 'montant_ht', nb_ecarts: 3 }, { champ: 'ligne_designation', nb_ecarts: 1 }], lusEntete: [{ nb_lus: 100 }], lusLignes: [{ nb_lus: 4 }] });
    const r = await service({ base }).s.lire(ECRAN, { type_lecture: 'facture_achat' });
    assert.equal(r.installe, true);
    assert.equal(r.taux.length, 16, 'une ligne par champ déclaré');
    const ligne = (c) => r.taux.find((l) => l.champ === c);
    assert.deepEqual([ligne('montant_ttc').nb_ecarts, ligne('montant_ttc').nb_lus, ligne('montant_ttc').taux_reussite_pct, ligne('montant_ttc').niveau], [4, 100, 96, 'vert']);
    assert.equal(ligne('montant_ht').niveau, 'vert');   // 3 écarts sur 100 : 97,0 % de réussite
    assert.deepEqual([ligne('numero').nb_ecarts, ligne('numero').taux_reussite_pct, ligne('numero').niveau], [0, 100, 'vert']);
    const court = ligne('ligne_designation');
    assert.equal(court.niveau, 'insuffisant');
    assert.deepEqual(court.taux_reussite_pct, { valeur: null, raison: 'pas_assez_de_donnees', message: MESSAGES.pas_assez_de_donnees });
    assert.equal(court.nb_ecarts, 1);
    assert.equal(ligne('ligne_unite').taux_reussite_pct.raison, 'pas_assez_de_donnees');
    assert.match(MESSAGES.pas_assez_de_donnees, /moins de 5 lectures/);
  });
  test('RA10 la période par défaut est celle des 3 derniers mois civils de Paris ; les dates passées sont envoyées à la base telles quelles ; au plus 24 mois', async () => {
    const base = fausseBase();
    const s = service({ base }).s;
    const r = await s.lire(ECRAN, { type_lecture: 'facture_achat' });
    assert.deepEqual([r.du, r.au], ['2026-09-30T22:00:00.000Z', '2026-12-31T23:00:00.000Z']);
    assert.deepEqual(base.journal.find((j) => j.sql === SQL_NUMERATEUR).valeurs, ['facture_achat', r.du, r.au]);
    assert.deepEqual(base.journal.find((j) => j.sql === SQL_LUS_ENTETE).valeurs, [r.du, r.au]);
    for (const sur of [{ du: '2026-12-01', au: '2026-11-01' }, { du: '2026-12-01', au: '2026-12-01' }, { du: 'hier' }, { du: '2020-01-01', au: '2026-12-01' }, { au: 5 }]) {
      await assert.rejects(s.lire(ECRAN, { type_lecture: 'facture_achat', ...sur }), refuse(400, 'demande_invalide'), JSON.stringify(sur));
    }
    assert.equal((await s.lire(ECRAN, { type_lecture: 'facture_achat', du: '2025-01-01', au: '2026-12-01' })).installe, true);
  });
  test('RA10 par fournisseur et champ : une ligne par fournisseur et par champ ; un document sans fournisseur reconnu porte « Fournisseur non reconnu »', async () => {
    const base = fausseBase({
      numerateurParEntite: [{ entite_id: FOURNISSEUR_A, champ: 'montant_ttc', nb_ecarts: 2 }, { entite_id: null, champ: 'montant_ttc', nb_ecarts: 1 }],
      lusEnteteParEntite: [{ entite_id: FOURNISSEUR_A, nb_lus: 50 }, { entite_id: null, nb_lus: 6 }], lusLignesParEntite: [{ entite_id: FOURNISSEUR_A, nb_lus: 200 }],
      noms: [{ entite_id: FOURNISSEUR_A, libelle: 'Fournisseur A' }],
    });
    const r = await service({ base }).s.lire(ECRAN, { type_lecture: 'facture_achat', par: 'entite_champ', champ: 'montant_ttc' });
    assert.equal(r.taux.length, 2);
    const a = r.taux.find((l) => l.entite.id === FOURNISSEUR_A);
    assert.deepEqual([a.nb_ecarts, a.nb_lus, a.taux_reussite_pct, a.niveau], [2, 50, 96, 'vert']);
    assert.deepEqual(a.entite, { id: FOURNISSEUR_A, libelle: 'Fournisseur A' });   // I5 : le nom court en plus de l'identifiant
    const inconnu = r.taux.find((l) => l.entite.raison);
    assert.deepEqual(inconnu.entite, { valeur: null, raison: 'entite_inconnue', message: MESSAGES.entite_inconnue });
    assert.equal(inconnu.niveau, 'rouge');   // 1 écart sur 6 : 83,3 % de réussite
    const seul = await service({ base }).s.lire(ECRAN, { type_lecture: 'facture_achat', par: 'entite_champ', champ: 'montant_ttc', entite_id: FOURNISSEUR_A });
    assert.equal(seul.taux.length, 1);
  });
  test('RA10 aucune lecture sur la période : chaque champ garde sa ligne, « pas assez de données » (jamais zéro ni ligne absente)', async () => {
    const r = await service({ base: fausseBase({ lusEntete: [{ nb_lus: 0 }], lusLignes: [{ nb_lus: 0 }] }) }).s.lire(ECRAN, { type_lecture: 'facture_achat' });
    assert.equal(r.taux.length, 16);
    assert.ok(r.taux.every((l) => l.niveau === 'insuffisant' && l.taux_reussite_pct.raison === 'pas_assez_de_donnees' && l.nb_ecarts === 0));
  });
});

describe('RA10 la liste des écarts', () => {
  const ligneVue = (sur = {}) => ({
    ecart_id: E1, source_ecart: 'factures_corrections', type_lecture: 'facture_achat', objet_type: 'facture', objet_id: FOURNISSEUR_A, sous_objet_id: null, champ: 'montant_ttc', valeur_lue_brute: '100,00', valeur_lue_connue: true,
    valeur_humaine: '120,00', entite_id: FOURNISSEUR_A, entite_libelle: 'Fournisseur A', lu_le: '2026-12-01T09:00:00Z', numero_lecture: 1, mode_lecture: 'ia', version_lecture: 'lecture:courrier · règle r1',
    corrige_par: ALICE, corrige_le: '2026-12-02T09:00:00Z', par_ou: 'ecran', genre: 'correction', motif_type: 'non_precise', en_vigueur: true, cause: 'ia_trompee', precision_cause: null, cause_automatique: false,
    facture_de_test: false, compte_dans_taux: true, raison_non_comptee: null, ...sur,
  });
  test('RA10 la valeur brute lue est rendue telle quelle (chaîne, jamais convertie) avec la date et le numéro de lecture, et de quoi ouvrir l\'objet', async () => {
    const r = await service({ base: fausseBase({ liste: [ligneVue()] }) }).s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste' });
    assert.equal(r.ecarts.length, 1);
    const e = r.ecarts[0];
    assert.deepEqual([e.valeur_lue, e.valeur_humaine, e.numero_lecture, e.lu_le, e.cause, e.compte_dans_taux], ['100,00', '120,00', 1, '2026-12-01T09:00:00.000Z', 'ia_trompee', true]);
    assert.deepEqual(e.ouvrir, { route: `achatsfactures/examiner/${FOURNISSEUR_A}`, champ: 'montant_ttc', sous_objet_id: null });   // R-C1 : la VRAIE adresse de l'écran
    assert.equal(e.libelle_champ, 'Montant TTC');
  });
  test('RA10 chaque « donnée manquante » est un objet { valeur: null, raison, message } ; l\'écart reste listé avec sa raison de ne pas être compté', async () => {
    const lignes = [
      ligneVue({ ecart_id: E1, valeur_lue_connue: false, valeur_lue_brute: null, raison_non_comptee: 'valeur_lue_inconnue', compte_dans_taux: false }),
      ligneVue({ ecart_id: E2, genre: 'ajout_ligne', champ: null, valeur_lue_connue: true, valeur_lue_brute: null, raison_non_comptee: 'ligne_ajoutee', compte_dans_taux: false, lu_le: null, entite_id: null, version_lecture: null, mode_lecture: null }),
    ];
    const r = await service({ base: fausseBase({ liste: lignes }) }).s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', pourquoi: 'toutes' });
    assert.deepEqual(r.ecarts[0].valeur_lue, { valeur: null, raison: 'valeur_lue_inconnue', message: MESSAGES.valeur_lue_inconnue });
    assert.equal(r.ecarts[0].raison_non_comptee, 'valeur_lue_inconnue');
    const b = r.ecarts[1];
    assert.equal(b.valeur_lue.raison, 'ligne_ajoutee');
    assert.equal(b.lu_le.raison, 'date_de_lecture_inconnue');
    assert.equal(b.entite.raison, 'entite_inconnue');
    assert.equal(b.version_lecture.raison, 'version_inconnue');
    assert.equal(b.mode_lecture.raison, 'mode_lecture_inconnu');
    for (const m of ['valeur_lue_inconnue', 'pas_assez_de_donnees', 'pas_de_total', 'entite_inconnue', 'date_de_lecture_inconnue', 'version_inconnue', 'mode_lecture_inconnu', 'ligne_ajoutee']) {
      assert.ok(MESSAGES[m].length > 10 && !/jérôme|alice|[0-9]{3}/i.test(MESSAGES[m].replace('5 lectures', '')), `${m} sans prénom ni valeur`);
    }
  });
  test('RA10 cas vide : liste vide et message ; limite de 200 ; filtres envoyés à la base ; pourquoi par défaut = ia_trompee', async () => {
    const base = fausseBase();
    const s = service({ base }).s;
    const r = await s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste' });
    assert.deepEqual([r.ecarts, r.message], [[], MESSAGES.aucun_ecart]);
    const v = base.journal.find((j) => j.sql.startsWith('select v.ecart_id')).valeurs;
    assert.deepEqual([v[3], v[4], v[5], v[6]], [null, null, 'ia_trompee', 200]);
    await s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', champ: 'montant_ht', entite_id: FOURNISSEUR_A, pourquoi: 'autre', limite: 50 });
    const w = base.journal.filter((j) => j.sql.startsWith('select v.ecart_id')).at(-1).valeurs;
    assert.deepEqual([w[3], w[4], w[5], w[6]], ['montant_ht', FOURNISSEUR_A, 'autre', 50]);
    for (const sur of [{ limite: 201 }, { limite: 0 }, { limite: 1.5 }, { vue: 'tout' }, { par: 'x' }, { pourquoi: 'x' }, { champ: 'inconnu' }, { type_lecture: 'nul' }]) {
      await assert.rejects(s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', ...sur }), (e) => e.statut === 400 || e.statut === 404, JSON.stringify(sur));
    }
  });
});

describe('RA10 corrections de relecture (I3, I4, minuscules)', () => {
  test('RA10 I3 le taux « par champ » avec un entite_id est refusé en 400 (jamais le taux de tous présenté comme celui d\'un seul), avant d\'ouvrir la base', async () => {
    const p = service();
    await assert.rejects(p.s.lire(ECRAN, { type_lecture: 'facture_achat', entite_id: FOURNISSEUR_A }), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.lire(ECRAN, { type_lecture: 'facture_achat', par: 'champ', entite_id: FOURNISSEUR_A }), refuse(400, 'demande_invalide'));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('RA13 I4 droits retirés (retour arrière, 42501) : « non installé » 503, en lecture comme en écriture, jamais « l\'écriture n\'a pas pu être faite »', async () => {
    const e = Object.assign(new Error('permission denied for table ecarts_lecture alice@exemple.test'), { code: '42501' });
    const p = service({ base: fausseBase({ erreurSur: 'select v.champ', erreur: e }) });
    await assert.rejects(p.s.lire(ECRAN, { type_lecture: 'facture_achat' }), refuse(503, 'non_installe'));
    const q = service({ base: fausseBase({ erreurSur: 'insert into public.ecarts_causes', erreur: e }) });
    await assert.rejects(q.s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }), refuse(503, 'non_installe'));
  });
  test('RA10 une liste qui atteint la limite le dit (tronquee) ; une liste plus courte non', async () => {
    const l = (n) => Array.from({ length: n }, (_, i) => ({ ecart_id: `e${i}`, source_ecart: 'ecarts_lecture', type_lecture: 'facture_achat', objet_type: 'facture', objet_id: 'f', champ: 'montant_ht', genre: 'correction', corrige_le: '2026-12-10T08:00:00Z', cause: 'ia_trompee' }));
    const r = await service({ base: fausseBase({ liste: l(2) }) }).s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', limite: 2 });
    assert.equal(r.tronquee, true);
    const c = await service({ base: fausseBase({ liste: l(1) }) }).s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste', limite: 2 });
    assert.equal(c.tronquee, false);
    assert.equal(c.ecarts[0].valeur_lue_connue, true);
  });
});

describe('RA12 qui peut quoi (un cas par ligne du tableau des droits)', () => {
  const lecture = { type_lecture: 'facture_achat' };
  test('RA12 lire : le compte réservé, à l\'écran ET par un assistant de TOUT profil, passe', async () => {
    for (const voie of ['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']) {
      for (const profil of [undefined, 'lecture', 'ecriture', 'complet']) {
        const p = service();
        assert.equal((await p.s.lire({ voie, email: PROPRIETAIRE, profil }, lecture)).installe, true, `${voie} ${profil}`);
        assert.ok(p.base.sqls().includes('begin read only'));
      }
    }
  });
  test('RA12 lire : un éditeur d\'un client, un lecteur, un jeton de bot, un assistant d\'un client : refusés CÔTÉ SERVEUR (écran ET assistant), base jamais ouverte', async () => {
    const intrus = [ALICE, 'editeur@exemple.test', 'lecteur@exemple.test', 'bot:jeton', '', 'proprietaire@exemple.test.evil', 'x'];
    for (const email of intrus) {
      for (const voie of ['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']) {
        for (const profil of ['lecture', 'ecriture', 'complet']) {
          const p = service();
          await assert.rejects(p.s.lire({ voie, email, profil }, lecture), refuse(403, 'voie_refusee'), `${email} ${voie} ${profil}`);
          assert.equal(p.base.journal.length, 0);
          assert.equal(p.base.ouvertures(), 0);
        }
      }
    }
  });
  test('RA12 lire : l\'adresse est comparée en minuscules et sans espaces de bord ; une liste de comptes illisible ou vide = personne', async () => {
    assert.equal((await service().s.lire({ voie: 'navigateur', email: '  Proprietaire@Exemple.test ' }, lecture)).installe, true);
    const casse = service({ comptesJerome: async () => { throw new Error('fiche illisible'); } });
    await assert.rejects(casse.s.lire(ECRAN, lecture), refuse(403, 'voie_refusee'));
    await assert.rejects(service({ comptesJerome: [] }).s.lire(ECRAN, lecture), refuse(403, 'voie_refusee'));
    assert.equal((await service({ comptesJerome: async () => [PROPRIETAIRE] }).s.lire(ECRAN, lecture)).installe, true);
  });
  test('RA12 enregistrer et changer le « pourquoi » : toute personne de l\'écran passe ; un assistant : profils ecriture et complet seulement ; le profil lecture ou sans profil est refusé', async () => {
    for (const email of [ALICE, PROPRIETAIRE]) {
      const p = service();
      await p.s.enregistrer({ voie: 'navigateur', email }, ecartFictif());
      await p.s.changerCause({ voie: 'navigateur', email }, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' });
      assert.equal(posee(p.base)[1], email);
    }
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      for (const profil of ['ecriture', 'complet']) {
        const p = service();
        await p.s.enregistrer({ voie, email: ALICE, profil }, ecartFictif());
        await p.s.changerCause({ voie, email: ALICE, profil }, { source_ecart: 'factures_corrections', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' });
        assert.equal(posee(p.base)[4], { assistant: 'assistant', assistant_claude: 'assistant:claude', assistant_chatgpt: 'assistant:chatgpt' }[voie]);
      }
      for (const profil of ['lecture', undefined, 'admin']) {
        const p = service();
        await assert.rejects(p.s.enregistrer({ voie, email: ALICE, profil }, ecartFictif()), refuse(403, 'profil_insuffisant'));
        await assert.rejects(p.s.changerCause({ voie, email: ALICE, profil }, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }), refuse(403, 'profil_insuffisant'));
        assert.equal(p.base.ouvertures(), 0);
      }
    }
  });
  test('RA12 n8n et les robots : refusés AVANT d\'ouvrir la base (le faux PostgreSQL ne reçoit aucune requête), pour les trois portes', async () => {
    for (const voie of ['n8n', 'robot_courrier', 'robot_lecture', 'robot_copie', 'robot_routine', 'robot_regles', 'indicateurs', undefined, '']) {
      const p = service();
      const appelant = { voie, email: PROPRIETAIRE, profil: 'complet' };
      await assert.rejects(p.s.lire(appelant, lecture), refuse(403, 'voie_refusee'), String(voie));
      await assert.rejects(p.s.enregistrer(appelant, ecartFictif()), refuse(403, 'voie_refusee'), String(voie));
      await assert.rejects(p.s.changerCause(appelant, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }), refuse(403, 'voie_refusee'), String(voie));
      assert.equal(p.base.journal.length, 0, String(voie));
    }
  });
  test('RA12 une voie écran sans adresse de personne (« robot:… », vide) ne peut rien écrire', async () => {
    const p = service();
    for (const email of ['', 'robot:lecture', 'n8n']) {
      await assert.rejects(p.s.enregistrer({ voie: 'navigateur', email }, ecartFictif()), refuse(403, 'voie_refusee'));
      await assert.rejects(p.s.changerCause({ voie: 'navigateur', email }, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }), refuse(403, 'voie_refusee'));
    }
    assert.equal(p.base.ouvertures(), 0);
  });
  test('RA12 executer : une action inconnue, une clé inconnue, un essai à blanc : 400 ; chaque appel est journalisé SANS donnée (ni e-mail, ni valeur lue)', async () => {
    const p = service();
    for (const demande of [{ action: 'ecarts_autre' }, { action: ACTION_LIRE, type_lecture: 'facture_achat', intrus: 1 }, null, 'texte', { action: ACTION_ENREGISTRER, ...ecartFictif(), corrige_le: 'x' }]) {
      await assert.rejects(p.s.executer(ECRAN, demande), refuse(400, 'demande_invalide'));
    }
    await assert.rejects(p.s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_LIRE, type_lecture: 'facture_achat' }), refuse(400, 'demande_invalide'));
    const r = await p.s.executer(ECRAN, { action: ACTION_ENREGISTRER, ...ecartFictif({ valeur_lue_brute: 'VALEUR-SECRETE' }) });
    assert.equal(r.ok, true);
    assert.ok(p.evenements.length >= 7);
    assert.doesNotMatch(JSON.stringify(p.evenements), /VALEUR-SECRETE|exemple\.test|mdp-essai/);
    assert.deepEqual(Object.keys(p.evenements.at(-1)).sort(), ['action', 'dureeMs', 'statut']);
  });
});

describe('RA13 sans les tables installées, rien ne plante', () => {
  test('RA13 lire : « non installé » ; enregistrer et changer la cause : 503 lisible, rien d\'écrit', async () => {
    const p = service({ base: fausseBase({ installe: false }) });
    const r = await p.s.lire(ECRAN, { type_lecture: 'facture_achat' });
    assert.deepEqual([r.installe, r.message], [false, MESSAGES.non_installe]);
    await assert.rejects(p.s.enregistrer(ECRAN, ecartFictif()), refuse(503, 'non_installe'));
    await assert.rejects(p.s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }), refuse(503, 'non_installe'));
    assert.equal(p.base.lignes.length + p.base.causes.length, 0);
  });
  test('RA13 une table absente signalée par la base (42P01) : même réponse, jamais le texte de pg', async () => {
    const e = Object.assign(new Error('relation "ecarts_lecture" n\'existe pas alice@exemple.test'), { code: '42P01' });
    const p = service({ base: fausseBase({ erreurSur: 'to_regclass', erreur: e }) });
    await assert.rejects(p.s.lire(ECRAN, { type_lecture: 'facture_achat' }), refuse(503, 'non_installe'));
    const q = service({ base: fausseBase({ erreurSur: 'select v.ecart_id', erreur: e }) });
    await assert.rejects(q.s.lire(ECRAN, { type_lecture: 'facture_achat', vue: 'liste' }), refuse(503, 'non_installe'));
  });
});

describe('RA14 un second type fictif marche sans toucher au code de facture_achat', () => {
  test('RA14 enregistrer, changer la cause et lire la liste d\'un type fictif ; facture_achat refusé à l\'enregistrement (type_a_son_historique)', async () => {
    const p = service();
    const e = await p.s.enregistrer(ECRAN, ecartFictif());
    assert.match(e.ecart_id, /^aaaaaaaa/);
    const c = await p.s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: e.ecart_id, cause: 'autre', precision: 'essai', cause_attendue: 'ia_trompee' });
    assert.equal(c.cause, 'autre');
    const l = await p.s.lire(ECRAN, { type_lecture: 'courrier_essai', vue: 'liste', pourquoi: 'toutes' });
    assert.equal(l.installe, true);
    await assert.rejects(p.s.enregistrer(ECRAN, { ...ecartFictif(), type_lecture: 'facture_achat', objet_type: 'facture', champ: 'montant_ttc' }), refuse(409, 'type_a_son_historique'));
    assert.equal(p.base.lignes.length, 1);
    await assert.rejects(p.s.enregistrer(ECRAN, ecartFictif({ type_lecture: 'inconnu' })), refuse(404, 'module_non_declare'));
  });
  test('RA14 sans dénominateur : chaque ligne du taux dit « Pas de total de lectures » (jamais un taux inventé) ; avec un dénominateur déclaré, il est utilisé', async () => {
    const p = service({ base: fausseBase({ numerateur: [{ champ: 'titre', nb_ecarts: 2 }] }) });
    const r = await p.s.lire(ECRAN, { type_lecture: 'courrier_essai' });
    assert.deepEqual(r.taux.map((l) => l.champ), ['titre', 'date']);
    for (const l of r.taux) {
      assert.deepEqual(l.taux_reussite_pct, { valeur: null, raison: 'pas_de_total', message: MESSAGES.pas_de_total });
      assert.equal(l.nb_lus, null);
    }
    assert.equal(r.taux[0].nb_ecarts, 2);
    const q = service({ base: fausseBase({ numerateur: [{ champ: 'titre', nb_ecarts: 1 }] }) });
    const t = await q.s.lire(ECRAN, { type_lecture: 'doc_essai' });
    assert.deepEqual([t.taux[0].nb_lus, t.taux[0].niveau], [7, 'rouge']);   // 1 écart sur 7 : 85,7 % de réussite
  });
  test('RA14 la déclaration de facture_achat est inchangée et gelée ; le code du service ne cite aucun type, champ ni écran de facture en dur', () => {
    assert.ok(Object.isFrozen(DECLARATIONS) && Object.isFrozen(DECLARATIONS.facture_achat) && Object.isFrozen(DECLARATIONS.facture_achat.champs));
    assert.equal(DECLARATIONS.facture_achat.historique, 'pont');
    const src = readFileSync(new URL('../functions/src/base/ecarts-lecture.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /facture_achat|achats-factures|montant_ttc|ligne_designation/);
  });
});

describe('RA15 aucun refus ne contient de texte de pg, d\'e-mail, de mot de passe ni de valeur lue', () => {
  test('RA15 chaque erreur de la base devient un refus lisible, sans détail technique', async () => {
    const cas = [
      [Object.assign(new Error('détail pg alice@exemple.test mdp-essai VALEUR-LUE'), { code: '57P01' }), 500, 'echec'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: '23514' }), 400, 'demande_invalide'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: 'P0001', detail: 'ecart_voie_refusee' }), 403, 'voie_refusee'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: 'P0001', detail: 'ecart_personne_obligatoire' }), 403, 'voie_refusee'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: 'P0001', detail: 'ecart_valeur_trop_longue' }), 400, 'demande_invalide'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: 'P0001', detail: 'ecart_introuvable' }), 404, 'ecart_introuvable'],
      [Object.assign(new Error('détail pg alice@exemple.test'), { code: '42P01' }), 503, 'non_installe'],
    ];
    for (const [erreur, statut, code] of cas) {
      for (const appel of [(s) => s.enregistrer(ECRAN, ecartFictif({ valeur_lue_brute: 'VALEUR-LUE' })), (s) => s.changerCause(ECRAN, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' })]) {
        const p = service({ base: fausseBase({ erreurSur: 'insert into public.ecarts', erreur }) });
        await assert.rejects(appel(p.s), (e) => {
          assert.equal(e.statut, statut);
          assert.equal(e.code, code);
          assert.doesNotMatch(`${e.message} ${JSON.stringify(e.details)}`, /exemple|mdp-essai|VALEUR-LUE|alice|\bpg\b|relation|détail/i);
          return true;
        });
      }
    }
  });
  test('RA15 base absente, base injoignable : 503 sans détail ; tous les MESSAGES sont sans adresse ni mot de passe', async () => {
    const absent = service({ configuration: async () => { throw new ConfigurationAbsente('secret manquant mdp-essai'); } });
    await assert.rejects(absent.s.lire(ECRAN, { type_lecture: 'facture_achat' }), refuse(503, 'porte_non_branchee'));
    assert.equal(absent.base.journal.length, 0);
    const coupee = service({ base: { ...fausseBase(), ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
    await assert.rejects(coupee.s.lire(ECRAN, { type_lecture: 'facture_achat' }), refuse(503, 'base_injoignable'));
    for (const m of Object.values(MESSAGES)) assert.doesNotMatch(m, /@|mdp|exemple|\bpg\b/i);
  });
});

// ———————————————— la porte HTTP (RA17) et le branchement
const reponse = () => ({
  statut: null, entetes: {}, corps: undefined,
  status(s) { this.statut = s; return this; },
  set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
  send(b) { this.corps = b; return this; }, end() { return this; },
  json() { return JSON.parse(this.corps); },
});
async function appelerHttp(g, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = reponse();
  await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
function porte({ base = fausseBase(), email = PROPRIETAIRE } = {}) {
  const s = creerServiceEcarts({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesJerome: [PROPRIETAIRE], declarations: DECL_FICTIVE, maintenant: () => MAINTENANT });
  return creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
    verifierJeton: async () => ({ email, email_verified: true, role: 'authenticated', espace_base: ESPACE }),
    estCompteAutorise: async () => true,
    servicesEcran: [s],
  });
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const ENTETE_N8N = { 'X-Porte-Cle': CLE_N8N };

describe('RA17 la porte HTTP : branchement, n8n refusé, noms jamais lisibles en direct', () => {
  test('RA17 les trois actions sont servies à l\'écran ; une action du même préfixe hors liste répond « Action inconnue » (404)', async () => {
    const base = fausseBase();
    const g = porte({ base });
    const lu = await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: NAV, corps: { type_lecture: 'facture_achat' } });
    assert.equal(lu.statut, 200);
    assert.equal(lu.json().ok, true);
    assert.equal(lu.json().taux.length, 16);
    const ecr = await appelerHttp(g, 'POST', `/action/${ACTION_ENREGISTRER}`, { entetes: NAV, corps: ecartFictif() });
    assert.equal(ecr.statut, 200);
    const cause = await appelerHttp(g, 'POST', `/action/${ACTION_CHANGER_CAUSE}`, { entetes: NAV, corps: { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' } });
    assert.equal(cause.statut, 200);
    for (const nom of ['ecarts_autre', 'ecarts_', 'ecarts_lire_tout', 'ecart_lire', 'v_ecarts_lecture']) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404, nom);
  });
  test('RA17 un compte autorisé par la porte mais pas réservé : lecture refusée (403) ; le refus « a changé » rend cause_actuelle dans la réponse', async () => {
    const g = porte({ email: ALICE });
    const lu = await appelerHttp(g, 'POST', `/action/${ACTION_LIRE}`, { entetes: NAV, corps: { type_lecture: 'facture_achat' } });
    assert.equal(lu.statut, 403);
    const h = porte();
    const r = await appelerHttp(h, 'POST', `/action/${ACTION_CHANGER_CAUSE}`, { entetes: NAV, corps: { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'ia_trompee', cause_attendue: 'autre' } });
    assert.equal(r.statut, 409);
    assert.deepEqual(r.json().details, { cause_actuelle: 'ia_trompee' });
  });
  test('RA17 n8n par la porte HTTP : les trois actions sont refusées (403), la base n\'est jamais ouverte', async () => {
    const base = fausseBase();
    const g = porte({ base });
    for (const [nom, corps] of [[ACTION_LIRE, { type_lecture: 'facture_achat' }], [ACTION_ENREGISTRER, ecartFictif()], [ACTION_CHANGER_CAUSE, { source_ecart: 'ecarts_lecture', ecart_id: E1, cause: 'autre', cause_attendue: 'ia_trompee' }]]) {
      const r = await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: ENTETE_N8N, corps });
      assert.equal(r.statut, 403, nom);
    }
    assert.equal(base.journal.length, 0);
  });
  test('RA17 une route table ou rpc sur ecarts_lecture, ecarts_causes et v_ecarts_lecture est refusée pour toute voie, base jamais ouverte', async () => {
    for (const [voie, entetes] of [['navigateur', NAV], ['n8n', ENTETE_N8N]]) {
      const base = fausseBase();
      const g = porte({ base });
      for (const nom of ['ecarts_lecture', 'ecarts_causes', 'v_ecarts_lecture']) {
        for (const methode of ['GET', 'POST', 'PATCH', 'DELETE']) {
          const r = await appelerHttp(g, methode, `/rest/v1/${nom}?select=id`, { entetes, corps: {} });
          assert.equal(r.statut, 403, `${voie} ${methode} ${nom}`);
          assert.equal(r.json().code, 'voie_refusee');
        }
        const rpc = await appelerHttp(g, 'POST', `/rest/v1/rpc/${nom}`, { entetes, corps: {} });
        assert.equal(rpc.statut, 403, `${voie} rpc ${nom}`);
      }
      assert.equal(base.ouvertures(), 0, voie);
    }
  });
  test('RA17 sans service branché, les trois actions répondent « Action inconnue » (404) : rien ne plante', async () => {
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: fausseBase().ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async () => true,
    });
    for (const nom of ACTIONS_ECARTS) assert.equal((await appelerHttp(g, 'POST', `/action/${nom}`, { entetes: NAV, corps: {} })).statut, 404);
  });
  test('RA17 l\'ensemble du service : quatre actions (acquitter : R-C1), gelées, préfixe « ecarts_ », écran seulement', () => {
    const s = service().s;
    assert.deepEqual([...s.actions], [ACTION_ENREGISTRER, ACTION_CHANGER_CAUSE, ACTION_LIRE, 'ecarts_acquitter']);
    assert.ok(Object.isFrozen(s.actions));
    assert.equal(s.prefixe, 'ecarts_');
    assert.equal(s.ecranSeulement, true);
  });
  test('RA17 absent chez les clients : aucun fichier de functions-plateforme n\'importe ecarts-lecture ; seuls index.js, assistant-achats.js et le service lui-même le citent', () => {
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
    const parcourir = (dossier) => readdirSync(dossier, { withFileTypes: true, recursive: true }).filter((f) => f.isFile() && f.name.endsWith('.js') && !f.parentPath.includes('node_modules')).map((f) => `${f.parentPath}/${f.name}`);
    for (const f of parcourir(new URL('../functions-plateforme', import.meta.url).pathname)) assert.doesNotMatch(readFileSync(f, 'utf8'), /ecarts-lecture/, f);
    const racine = new URL('../functions/src', import.meta.url).pathname;
    const citent = parcourir(racine).filter((f) => /ecarts-lecture/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(racine.length + 1)).sort();
    assert.deepEqual(citent, ['base/assistant-achats.js', 'base/ecarts-lecture.js', 'base/erreurs-connues.js', 'index.js']);
    const index = readFileSync(`${racine}/index.js`, 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceEcartsPorte/);
    assert.match(index, /comptesJerome: COMPTES_BASE/);
  });
  test('RA17 le service ne lit un rôle de personne nulle part côté serveur, et n\'ouvre jamais n8n', () => {
    const src = readFileSync(new URL('../functions/src/base/ecarts-lecture.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /estCompteAutorise|robot_|'n8n'.*dansTransaction/);
  });
});
