// MCP1-D (19/12/2026), règle I6 : un outil d'ÉCRITURE rend l'ÉTAT FINAL (etatFinal), relu par le serveur dans la base après l'écriture. Quatre outils : choisir_agence_facture_achat (à la place de valider_facture_achat, retiré le 23/12/2026),
// relier_facture_achat_chantier, corriger_facture_achat, affecter_lignes_facture_achat ; les onze autres outils d'écriture sur les factures d'achat ne changent pas.
// Faux `pg` en mémoire (tests/_achats-essai.js), jeu inventé (« Chantier A », « Fournisseur A »), adresses en exemple.test, aucun prénom. Préfixe des critères : D.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import * as ACHATS from '../functions/src/mcp/outils/achats.js';
import { OUTILS_ETAT_FINAL, CLES_ETAT_FINAL, PHRASE_ETAT_FINAL, MESSAGE_ETAT_FINAL_ILLISIBLE, MESSAGE_ETAT_FINAL_ILLISIBLE_SANS_GARANTIE, etatFinalDe } from '../functions/src/mcp/outils/etat-final.js';
import { COLONNES_AFFECTATION_ENDROITS, COLONNES_AFFECTATION_LIGNES, MESSAGES_AFFECTATION_ASSISTANT, AVERTISSEMENT } from '../functions/src/base/assistant-achats.js';
import { SQL_INTERRUPTEUR, SQL_VERROU_FICHE, SQL_POINTS_ACQUITTES } from '../functions/src/base/compter-facture.js';
import { service, fausseBase, donneesDeBase, EMAIL, INTRUS, FONCTIONS, F1, F2, F3, CH_OUVERT, AG_ACTIVE, id } from './_achats-essai.js';

const { choisir_agence_facture_achat, relier_facture_achat_chantier, corriger_facture_achat, affecter_lignes_facture_achat, lister_factures_achat, OUTILS_ACHATS } = ACHATS;
const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const AVANT = JSON.parse(lire('tests/fixtures/mcp-ecritures-avant-i6.json'));
const TROIS = Object.keys(AVANT.trois); // les outils d'avant I6 ; choisir_agence_facture_achat (145) est né avec son état final
const QUINZE = [...Object.keys(AVANT.onze), ...TROIS, 'choisir_agence_facture_achat'];
const MOTIF = 'Vérifié avec le fournisseur par téléphone';
const ctx = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const sans = (r, ...cles) => Object.fromEntries(Object.entries(r).filter(([k]) => !cles.includes(k)));

/** Une base où l'interrupteur « contrôles passés » est allumé (145) ; F1 est lue et tous ses contrôles sont verts ou acquittés : factures_compter la fait compter. */
const fonction = (nom, noms = [], types = []) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const F145 = [...FONCTIONS, fonction('factures_compter', ['p_facture_id', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid']), fonction('sans_validation_actif'), fonction('assignations_ouvertes', ['p_facture_id'], ['uuid'])];
const VUES145 = { v_factures_points_acquittes: ['id', 'facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'cree_le', 'cree_par', 'par_ou'],
  v_factures_comptage: ['facture_id', 'comptee', 'comptee_le', 'comptee_par', 'assignations_ouvertes'] };
function baseAllumee(donnees = donneesDeBase()) {
  donnees.v_factures_comptage = [];
  return fausseBase({ donnees, fonctions: F145, colonnesEnPlus: VUES145, panne: (sql, valeurs) => {
    if (sql === SQL_INTERRUPTEUR) return { rows: [{ actif: true }] };
    if (sql === SQL_VERROU_FICHE) return { rows: [{ la: 1 }] };
    if (sql === SQL_POINTS_ACQUITTES || /^rollback to /.test(sql)) return { rows: [] };
    if (!/"factures_compter"/.test(sql)) return null;
    Object.assign(donnees.factures.find((x) => x.id === valeurs[0]), { statut: 'acceptee', etablissement_id: valeurs[1] });
    return { rows: [{ valeur: { comptee: true, deja: true, raison: null } }] };
  } });
}

/** La facture de la liste, telle que lister_factures_achat la rend (pour comparer : l'état final EST ce que la liste rend, rien de plus). */
async function dansLaListe(s, factureId) {
  const r = await lister_factures_achat.executer(ctx(s, {}));
  return r.factures.find((f) => f.id === factureId);
}

// ————— affectation : le jeu minimal d'AF6 (une facture à trois lignes, deux bons) —————
const CH_A = id(7201), CH_B = id(7202);
const fid = (n) => id(7000 + n);
const lid = (f, n) => id(7100 + f * 10 + n);
const refusBase = (detail) => Object.assign(new Error(`refus (${detail})`), { code: 'P0001', detail });
function baseAffectation({ rpc = null, panneLecture = false } = {}) {
  const d = donneesDeBase();
  d.chantiers = [
    { id: CH_A, nom: 'Chantier A', client: 'Client A', adresse: '1 rue Essai', statut: 'en_cours', code: 'A', archive: false },
    { id: CH_B, nom: 'Chantier B', client: 'Client B', adresse: '2 rue Essai', statut: 'en_cours', code: 'B', archive: false },
  ];
  d.factures = [{ id: fid(1), fournisseur: 'Fournisseur A', numero: 'FA-1', date_facture: '2026-12-01', montant_ht: 300, montant_tva: 60, montant_ttc: 360, statut: 'acceptee', archivee_le: null,
    type_document: 'facture', chantier_id: CH_A, extraction: { bons: [], lignes_lues: [100, 100, 100] }, created_at: '2026-12-01T10:00:00Z' }];
  d.lignes_facture = [1, 2, 3].map((n) => ({ id: lid(1, n), facture_id: fid(1), position: n, reference_fournisseur: null, designation: `Article ${n}`, quantite: 10, unite: 'u', prix_unitaire_ht: 10, remise_pct: null, montant_ht: 100, taux_tva: 20 }));
  d.v_affectation_endroits = [];
  // deux lignes encore « à choisir », une posée sur le chantier B
  d.v_affectation_lignes = [1, 2, 3].map((n) => ({ facture_id: fid(1), rangee: 'ligne', ligne_id: lid(1, n), position: n, bon_numero: null, montant_ht: 100, quantite: 10, ou: n === 3 ? 'chantier' : 'a_choisir',
    chantier_id: n === 3 ? CH_B : null, part_quantite: 10, part_montant_ht: 100, ou_vient_de: n === 3 ? 'ligne' : 'rien', ou_ordre: n === 3 ? '5' : null, partage_a_revoir: false, categorie: null, categorie_vient_de: 'rien', categorie_utile: true }));
  const ARGS = ['p_facture_id', 'p_question', 'p_niveau', 'p_bon_numero', 'p_ligne_id', 'p_ligne_position', 'p_reponse', 'p_chantier_id', 'p_categorie', 'p_parts', 'p_ordre_vu', 'p_chantier_id_vu', 'p_qui', 'p_qui_id'];
  const TYPES = ['uuid', 'text', 'text', 'text', 'uuid', 'integer', 'text', 'uuid', 'text', 'jsonb', 'bigint', 'uuid', 'text', 'uuid'];
  const appels = [];
  const b = fausseBase({
    donnees: d, colonnesEnPlus: { v_affectation_endroits: [...COLONNES_AFFECTATION_ENDROITS], v_affectation_lignes: [...COLONNES_AFFECTATION_LIGNES] },
    fonctions: [...FONCTIONS, { nom: 'affecter_facture', ensemble: false, composite: false, vide: false, noms: ARGS, modes: [], types: TYPES }],
    panne: (sql, valeurs) => {
      if (sql.includes('affectation_achats()')) return { rows: [{ ok: true }] };
      if (panneLecture && appels.length && /from public\."factures"/.test(sql)) throw new Error('base en panne');
      const m = sql.match(/^select (?:\* from )?public\."affecter_facture"\((.*)\)/s);
      if (!m) return null;
      const args = Object.fromEntries([...m[1].matchAll(/"(\w+)" => \$(\d+)/g)].map(([, k, n]) => [k, valeurs[Number(n) - 1]]));
      appels.push(args);
      if (rpc) { const r = rpc(args, appels.length); if (r) return r; }
      return { rows: [{ valeur: { resultat: 'ecrit', ordre: String(10 + appels.length), reponse: args.p_reponse } }] };
    },
  });
  b.appels = appels;
  return b;
}
const geste = (x = {}) => ({ question: 'ou', niveau: 'facture', reponse: 'chantier', chantierId: CH_B, ...x });

describe('MCP1-D : état final après écriture (I6)', () => {
  test('D1 le tableau « rend / ne rend pas l’état final » des 15 outils d’écriture sur les factures d’achat', () => {
    assert.equal(QUINZE.length, 15);
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    for (const n of QUINZE) assert.ok(noms.includes(n), `${n} existe dans le catalogue`);
    const tableau = Object.fromEntries(QUINZE.map((n) => [n, ACHATS[n].description.includes(PHRASE_ETAT_FINAL) ? 'rend etatFinal' : 'ne rend pas']));
    assert.deepEqual(tableau, {
      ajouter_facture_achat: 'ne rend pas', refuser_facture_achat: 'ne rend pas', rejeter_facture_achat: 'ne rend pas', annuler_rejet_facture_achat: 'ne rend pas',
      marquer_test_facture_achat: 'ne rend pas', demarquer_test_facture_achat: 'ne rend pas', mettre_a_negocier_facture_achat: 'ne rend pas', accepter_prix_facture_achat: 'ne rend pas',
      corriger_ligne_facture_achat: 'ne rend pas', ajouter_ligne_facture_achat: 'ne rend pas', remettre_valeur_lue_facture_achat: 'ne rend pas',
      choisir_agence_facture_achat: 'rend etatFinal', relier_facture_achat_chantier: 'rend etatFinal', corriger_facture_achat: 'rend etatFinal', affecter_lignes_facture_achat: 'rend etatFinal',
    });
    assert.deepEqual([...OUTILS_ETAT_FINAL].sort(), ['affecter_lignes_facture_achat', 'choisir_agence_facture_achat', 'corriger_facture_achat', 'relier_facture_achat_chantier']);
    // ce que rendaient déjà les trois outils d'avant (relevé du code d'origine) : D ne fait que compléter
    assert.deepEqual([...TROIS, 'choisir_agence_facture_achat'].sort(), [...OUTILS_ETAT_FINAL].sort());
  });

  test('D2a choisir_agence_facture_achat rend l’état final : ce que la liste rend pour cette facture, relu après l’écriture', async () => {
    const e = service({ base: baseAllumee() });
    const r = await choisir_agence_facture_achat.executer(ctx(e.s, { factureId: F2, agenceId: AG_ACTIVE }));
    assert.deepEqual(Object.keys(r.etatFinal), [...CLES_ETAT_FINAL]);
    assert.equal(r.etatFinal.statut, 'acceptee');
    const liste = await dansLaListe(e.s, F2);
    for (const c of ['id', 'statut', 'etatAffiche', 'fournisseur', 'numero', 'typeDocument', 'montantTtc', 'chantier']) assert.deepEqual(r.etatFinal[c], liste[c], c);
    assert.deepEqual([r.etatFinal.fournisseur, r.etatFinal.numero, r.etatFinal.montantTtc], ['Bois Essai', 'FB-2', 60]);
    assert.equal(r.avertissement, AVERTISSEMENT, 'texte venu de PDF de fournisseurs : l’avertissement accompagne la réponse');
    assert.match(r.etatFinal.adresse_ecran, /^#\/achatsfactures\/liste\?.*statut=acceptee/);
    assert.ok(!/controles=/.test(r.etatFinal.adresse_ecran), 'le MCP n’écrit jamais controles= dans l’adresse');
  });

  test('D2b relier_facture_achat_chantier rend l’état final avec le chantier relié', async () => {
    const e = service();
    const r = await relier_facture_achat_chantier.executer(ctx(e.s, { factureId: F2, chantierId: CH_OUVERT }));
    assert.deepEqual(r.etatFinal.chantier, { id: CH_OUVERT, nom: 'Maison Dupont' });
    assert.deepEqual([r.etatFinal.id, r.etatFinal.statut, r.etatFinal.fournisseur, r.etatFinal.numero, r.etatFinal.montantTtc], [F2, 'acceptee', 'Bois Essai', 'FB-2', 60]);
    assert.deepEqual(r.chantier, { id: CH_OUVERT, nom: 'Maison Dupont' }, 'le champ d’avant reste');
    const liste = await dansLaListe(e.s, F2);
    assert.deepEqual(r.etatFinal.chantier, liste.chantier);
  });

  test('D2c corriger_facture_achat : l’état final montre le champ corrigé, relu APRÈS la correction (jamais la valeur envoyée) ; un avoir dit son type', async () => {
    const fonctions = [...FONCTIONS, { nom: 'corriger_champ', ensemble: false, composite: false, vide: false, noms: ['p_facture_id', 'p_champ', 'p_valeur', 'p_motif_type', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'text', 'text', 'text', 'uuid'] }];
    // la « base » écrit une valeur DIFFÉRENTE de celle envoyée : l'assistant doit voir CE qui est dans la table
    const cas = [['montant_ttc', 700, 'montant_ttc', 777, 'montantTtc'], ['montant_ht', 100, 'montant_ht', 555, 'montantHt'], ['montant_tva', 20, 'montant_tva', 33, 'montantTva'],
      ['date_facture', '2026-11-01', 'date_facture', '2026-11-02', 'dateFacture'], ['type_document', 'avoir', 'type_document', 'avoir', 'typeDocument'], ['fournisseur', 'Autre', 'fournisseur', 'Fournisseur lu', 'fournisseur']];
    for (const [champ, envoye, colonne, ecrit, cle] of cas) {
      const donnees = donneesDeBase();
      const panne = (sql, valeurs) => {
        if (!/public\."corriger_champ"/.test(sql)) return null;
        donnees.factures.find((f) => f.id === valeurs[0])[colonne] = ecrit;
        return { rows: [{ valeur: { ok: true, avertissements: [], lignes_touchees: 0 } }] };
      };
      const e = service({ base: fausseBase({ donnees, fonctions, panne }) });
      const r = await corriger_facture_achat.executer(ctx(e.s, { factureId: F1, champ, valeur: envoye }));
      assert.equal(r.etatFinal[cle], ecrit, champ);
      assert.equal(r.etatFinal.id, F1);
      assert.ok('dateFacture' in r.etatFinal && 'montantHt' in r.etatFinal && 'montantTva' in r.etatFinal, 'les champs de l’en-tête corrigeable sont tous rendus');
      assert.equal(r.ok, true);
      assert.ok(r.avertissement, 'l’avertissement d’avant reste');
    }
    // un avoir : le type est rendu à côté du montant (jamais un TTC positif sans son type)
    const d = donneesDeBase();
    d.factures.find((f) => f.id === F2).type_document = 'avoir';
    const r = await relier_facture_achat_chantier.executer(ctx(service({ base: fausseBase({ donnees: d }) }).s, { factureId: F2, chantierId: CH_OUVERT }));
    assert.equal(r.etatFinal.typeDocument, 'avoir');
  });

  test('D2d affecter_lignes_facture_achat : cadre chantier et lignes encore « à choisir », sans la phrase « relis… »', async () => {
    const b = baseAffectation();
    const e = service({ base: b });
    const r = await affecter_lignes_facture_achat.executer(ctx(e.s, { factureId: fid(1), gestes: [geste({ niveau: 'bon', bonNumero: 'BL-1' })] }));
    assert.deepEqual([r.ok, r.partiel, r.ecrits], [true, false, 1]);
    assert.deepEqual(r.etatFinal.chantier, { id: CH_A, nom: 'Chantier A' });
    assert.deepEqual(r.etatFinal.reste, { ouAChoisir: 2, categoriesAChoisir: 3 }, 'deux lignes restent « à choisir », trois sans catégorie (lues dans la base, pas calculées ici)');
    assert.deepEqual([r.etatFinal.id, r.etatFinal.statut, r.etatFinal.montantTtc], [fid(1), 'acceptee', 360]);
    assert.doesNotMatch(r.message, /[Rr]elis/);
    assert.equal(r.message, '1 geste enregistré sur 1.');
    assert.equal(r.etatFinal.typeDocument, 'facture');
  });

  test('D2e affecter, cas partiel : le 2e geste est refusé, l’état final est relu quand même, plus de « relis »', async () => {
    const b = baseAffectation({ rpc: (args, n) => { if (n === 2) throw refusBase('facture_archivee'); return null; } });
    const r = await affecter_lignes_facture_achat.executer(ctx(service({ base: b }).s, { factureId: fid(1), gestes: [geste(), geste({ niveau: 'bon', bonNumero: 'BL-1' }), geste({ niveau: 'bon', bonNumero: 'BL-2' })] }));
    assert.deepEqual([r.ok, r.partiel, r.ecrits], [false, true, 1]);
    assert.deepEqual(r.resultats.map((x) => x.etat), ['ecrit', 'refuse', 'pas_tente']);
    assert.ok(r.etatFinal && r.etatFinal.id === fid(1) && r.etatFinal.reste.ouAChoisir === 2);
    assert.doesNotMatch(r.message, /[Rr]elis/);
    assert.match(r.message, /1 geste enregistré avant le refus/);
    // aucun geste enregistré : l'état est rendu aussi (rien n'a changé)
    const b0 = baseAffectation({ rpc: () => { throw refusBase('facture_archivee'); } });
    const r0 = await affecter_lignes_facture_achat.executer(ctx(service({ base: b0 }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.deepEqual([r0.ok, r0.partiel, r0.ecrits], [false, false, 0]);
    assert.ok(r0.etatFinal);
    assert.doesNotMatch(r0.message, /[Rr]elis/);
  });

  test('D2f affecter, cas incertain (base en panne au geste) : la phrase d’avant (« relis avec lire_affectation_facture_achat ») reste, etatFinal est rendu s’il est relu ; relecture en panne : message neutre', async () => {
    const incertain = () => { throw new Error('connexion perdue'); };
    const b = baseAffectation({ rpc: incertain });
    const r = await affecter_lignes_facture_achat.executer(ctx(service({ base: b }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.equal(r.resultats[0].etat, 'incertain');
    assert.ok(r.etatFinal, 'la base répond à la relecture');
    assert.equal(r.resultats[0].phrase, MESSAGES_AFFECTATION_ASSISTANT.incertain);
    assert.match(r.message, /Relis avec lire_affectation_facture_achat/, 'le cadre et les compteurs ne disent pas si le geste est passé : « relis » reste');
    // relecture en panne aussi : message neutre, jamais « l'écriture est faite »
    const bp = baseAffectation({ rpc: incertain, panneLecture: true });
    const rp = await affecter_lignes_facture_achat.executer(ctx(service({ base: bp }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.equal(rp.etatFinal, null);
    assert.equal(rp.etatFinalMessage, MESSAGE_ETAT_FINAL_ILLISIBLE_SANS_GARANTIE);
    assert.doesNotMatch(rp.etatFinalMessage, /écriture est faite/);
    assert.match(rp.message, /Relis avec lire_affectation_facture_achat/);
    assert.equal(rp.resultats[0].phrase, MESSAGES_AFFECTATION_ASSISTANT.incertain);
  });

  test('D2f2 affecter, 0 geste écrit + relecture en échec : aucune phrase ne dit que l’écriture est faite', async () => {
    const b = baseAffectation({ rpc: () => { throw refusBase('facture_archivee'); }, panneLecture: true });
    const r = await affecter_lignes_facture_achat.executer(ctx(service({ base: b }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.deepEqual([r.ok, r.ecrits, r.etatFinal], [false, 0, null]);
    assert.equal(r.etatFinalMessage, MESSAGE_ETAT_FINAL_ILLISIBLE_SANS_GARANTIE);
    assert.notEqual(r.etatFinalMessage, MESSAGE_ETAT_FINAL_ILLISIBLE);
    assert.doesNotMatch(JSON.stringify(r), /écriture est faite/);
    // choisir l'agence, relier, corriger : l'écriture est bien faite quand on arrive à la relecture, le message le dit (D2g)
  });

  test('D2g relecture impossible après une écriture réussie : l’écriture reste vraie, etatFinal est null et le dit (jamais un état inventé)', async () => {
    const donnees = donneesDeBase();
    let ecrit = false;
    const panne = (sql) => {
      if (/public\."relier_facture_chantier"/.test(sql)) { ecrit = true; return null; }
      if (ecrit && /from public\."factures"/.test(sql)) throw new Error('base en panne');
      return null;
    };
    const e = service({ base: fausseBase({ donnees, panne }) });
    const r = await relier_facture_achat_chantier.executer(ctx(e.s, { factureId: F2, chantierId: CH_OUVERT }));
    assert.equal(r.ok, true);
    assert.equal(r.etatFinal, null);
    assert.equal(r.etatFinalMessage, MESSAGE_ETAT_FINAL_ILLISIBLE);
    assert.equal(r.statut, 'acceptee', 'le statut d’avant reste (valeur de repli)');
    assert.equal(donnees.factures.find((f) => f.id === F2).chantier_id, CH_OUVERT, 'l’écriture est faite');
  });

  test('D2h une facture de test le dit dans l’état final (test: true), sinon la clé est absente ; l’état inconnu garde son explication', () => {
    const f = { id: F1, statut: 'acceptee', etatAffiche: '–', etatExplication: 'raison', fournisseur: 'Fournisseur A', numero: 'N1', montantTtc: 100, chantier: null, test: true };
    assert.equal(etatFinalDe(f, '#/x').test, true);
    assert.equal(etatFinalDe(f, '#/x').etatExplication, 'raison');
    assert.ok(!('test' in etatFinalDe({ ...f, test: undefined }, '#/x')));
    assert.deepEqual(Object.keys(etatFinalDe({ ...f, test: undefined, etatExplication: undefined }, '#/x')), [...CLES_ETAT_FINAL]);
    assert.deepEqual(etatFinalDe(null, '#/x').etatAffiche, '–');
  });

  test('D3 les champs d’avant sont inchangés : seul etatFinal (ou etatFinalMessage) s’ajoute', async () => {
    const e = service();
    const r = await relier_facture_achat_chantier.executer(ctx(e.s, { factureId: F2, chantierId: CH_OUVERT }));
    assert.equal(r.avertissement, AVERTISSEMENT);
    assert.deepEqual(sans(r, 'etatFinal', 'avertissement'), { ok: true, factureId: F2, statut: 'acceptee', chantier: { id: CH_OUVERT, nom: 'Maison Dupont' } });
    const b = baseAffectation();
    const a = await affecter_lignes_facture_achat.executer(ctx(service({ base: b }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.deepEqual(Object.keys(a).sort(), ['avertissement', 'ecrits', 'etatFinal', 'message', 'ok', 'partiel', 'resultats']);
    for (const n of TROIS) assert.deepEqual(Object.keys(ACHATS[n].schema), AVANT.trois[n].cles, `${n} : schéma d’entrée inchangé`);
  });

  test('D4 les erreurs d’avant sont inchangées : un refus lève la même erreur, sans etatFinal, et ne lit rien de plus', async () => {
    const e = service();
    await assert.rejects(relier_facture_achat_chantier.executer(ctx(e.s, { factureId: F1, chantierId: CH_OUVERT })), { code: 'liaison_facture_non_acceptee' });
    await assert.rejects(relier_facture_achat_chantier.executer(ctx(e.s, { factureId: id(999), chantierId: CH_OUVERT })), { code: 'introuvable' });
    // choisir l'agence avec des points à vérifier : refus, rien n'est écrit ni relu
    const e2 = service({ base: baseAllumee() });
    await assert.rejects(choisir_agence_facture_achat.executer(ctx(e2.s, { factureId: F1, agenceId: AG_ACTIVE })), { code: 'controles' });
    assert.ok(!e2.base.sqls().some((q) => /factures_compter|relire_etat_final/.test(q)), 'rien n’est écrit');
    // un refus de la base à un geste d'affectation : le refus reste dans resultats (code et phrase d'avant)
    const b = baseAffectation({ rpc: () => { throw refusBase('a_change'); } });
    const r = await affecter_lignes_facture_achat.executer(ctx(service({ base: b }).s, { factureId: fid(1), gestes: [geste()] }));
    assert.deepEqual([r.resultats[0].etat, r.resultats[0].code], ['refuse', 'a_change']);
    assert.equal(r.resultats[0].suite, MESSAGES_AFFECTATION_ASSISTANT.a_change_suite, 'ici « relis » reste : il faut l’ordre vu pour recommencer');
    assert.match(r.message, /Relis avec lire_affectation_facture_achat, puis recommence ce geste/, 'et le message le redit');
  });

  test('D5 garde : les onze autres outils d’écriture sont inchangés (description, clés du schéma, profils) et ne rendent pas etatFinal', async () => {
    for (const [nom, avant] of Object.entries(AVANT.onze)) {
      const o = ACHATS[nom];
      assert.equal(createHash('sha256').update(o.description).digest('hex'), avant.sha, `${nom} : description inchangée`);
      assert.deepEqual(Object.keys(o.schema), avant.cles, `${nom} : clés inchangées`);
      assert.equal(createHash('sha256').update(JSON.stringify(z.toJSONSchema(z.strictObject(o.schema)))).digest('hex'), avant.schemaSha, `${nom} : schéma complet (types, textes) inchangé`);
      assert.deepEqual(o.profils, avant.profils, `${nom} : profils inchangés`);
    }
    // à l'exécution : refuser, rejeter et marquer test ne rendent pas etatFinal
    const e = service();
    const r1 = await ACHATS.refuser_facture_achat.executer(ctx(e.s, { factureId: F1, motif: MOTIF }));
    assert.ok(!('etatFinal' in r1));
    const e2 = service();
    const r2 = await ACHATS.rejeter_facture_achat.executer(ctx(e2.s, { factureId: F1, motifType: 'doublon' })).catch((x) => x);
    assert.ok(!r2 || !('etatFinal' in r2));
    // le service : seules ces quatre méthodes relisent l'état final
    const src = lire('functions/src/base/assistant-achats.js');
    assert.equal((src.match(/await relireEtatFinal\(/g) ?? []).length, 4, 'choisir l’agence (145, PR B2), relier, corriger, affecter');
  });

  test('D6 droits d’avant : un compte sans droit est refusé AVANT toute lecture ; un compte autorisé en lecture seule n’a pas ces outils ; profils inchangés', async () => {
    for (const n of OUTILS_ETAT_FINAL) {
      assert.deepEqual(ACHATS[n].profils, ['ecriture', 'complet'], n);
      assert.equal(ACHATS[n].stricte, true, n);
    }
    const e = service({ comptes: [INTRUS] });
    for (const [o, args] of [[choisir_agence_facture_achat, { factureId: F1, agenceId: AG_ACTIVE }], [relier_facture_achat_chantier, { factureId: F2, chantierId: CH_OUVERT }],
      [corriger_facture_achat, { factureId: F1, champ: 'montant_ht', valeur: 1 }], [affecter_lignes_facture_achat, { factureId: fid(1), gestes: [geste()] }]]) {
      await assert.rejects(o.executer(ctx(e.s, args)), { code: 'acces_refuse' }, o.nom);
    }
    assert.equal(e.base.journal.length, 0, 'aucune requête vers la base');
    // un réglage inconnu reste refusé (schéma strict)
    for (const n of OUTILS_ETAT_FINAL) assert.equal(z.strictObject(ACHATS[n].schema).safeParse({ etatFinal: true }).success, false, n);
  });

  test('D7 poids : au plus 400 caractères ajoutés à chaque description (une seule phrase, la même), etatFinal léger, aucun outil de plus', async () => {
    assert.ok(PHRASE_ETAT_FINAL.length <= 400, `phrase de ${PHRASE_ETAT_FINAL.length} caractères`);
    for (const n of OUTILS_ETAT_FINAL) {
      const d = ACHATS[n].description;
      assert.equal(d.split(PHRASE_ETAT_FINAL).length - 1, 1, `${n} : la phrase partagée, une fois`);
      if (TROIS.includes(n)) assert.ok(d.length - AVANT.trois[n].longueurAvant <= 400, `${n} : ${d.length - AVANT.trois[n].longueurAvant} caractères ajoutés`);
    }
    assert.equal(OUTILS_ACHATS.length, new Set(OUTILS_ACHATS.map((o) => o.nom)).size);
    const e = service();
    const r = await relier_facture_achat_chantier.executer(ctx(e.s, { factureId: F2, chantierId: CH_OUVERT }));
    assert.ok(JSON.stringify(r.etatFinal).length <= 1500, 'etatFinal ≤ 1 500 caractères');
  });

  test('D8 le module est pur : etat-final.js n’importe ni base/, ni partage/, ni coeur/ (mcp/ est copié chez les clients)', () => {
    const src = lire('functions/src/mcp/outils/etat-final.js');
    assert.ok(!/^\s*import /m.test(src), 'aucun import');
    assert.ok(!/(base|partage|coeur)\//.test(src.replace(/\/\/.*$/gm, '')));
    assert.ok(lire('scripts/preparer-fonctions.js').includes('mcp'), 'la copie chez les clients prend le dossier mcp/');
  });
});
