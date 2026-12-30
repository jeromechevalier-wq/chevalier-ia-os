// La « Note » d'une ligne de la Trésorerie (migration 252) : porte, lecture, écran (logique) et Excel. Faux PostgreSQL, aucune base réelle, aucun réseau. Données INVENTÉES.
// Les tests commencent par le numéro du critère de la recette (N1 à N8). La base elle-même est prouvée par outils/base/tests/252_tresorerie_note.sql.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceTresorerie, SQL_ACCES, SQL_AUJOURDHUI, SQL_DOUBLONS_INSTALLES, SQL_ECHEANCES, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, enCentimes, SQL_NOTES, SQL_NOTES_INSTALLEES, avecNotes } from '../functions/src/base/tresorerie-base.js';
import { fabriquerClasseurTresorerie } from '../functions/src/base/tresorerie-excel.js';
import { construireTableau } from '../functions/src/base/tresorerie-onglets.js';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';
import { construirePrevision } from '../functions/src/base/tresorerie-prevision.js';
import { ligneCorrespond, COLONNES_FILTRE } from '../js/modules/tresorerie/logique.js';
import { PARAM_COLONNE } from '../js/modules/tresorerie/adresse-schema.js';
import { resumeHistorique } from '../js/modules/tresorerie/logique-fenetres.js';
import { corpsAjout } from '../js/modules/tresorerie/logique-avec-qui.js';
import { colonnesVisibles } from '../js/modules/achatscommun/preferences-listes.js';

const ADRESSE = 'alice@exemple.test';
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const AUJ = '2026-12-15';
const brute = (sur = {}) => ({
  echeance_id: U2, ligne_id: U1, societe_id: U2, origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: 'F-1', date_piece: '2026-12-01',
  montant_signe: '-600.00', avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
  urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
});

function fausse({ installee = true, notes = [] } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_ACCES) return { rows: [{ ouvert: true }] };
      if (sql === SQL_DOUBLONS_INSTALLES) return { rows: [{ installee: true }] };
      if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui: AUJ }] };
      if (sql === SQL_ECHEANCES) return { rows: [brute()] };
      if (sql === SQL_ECARTS_INSTALLES || sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };
      if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee }] };
      if (sql === SQL_NOTES) return { rows: notes };
      if (/position\('note_trop_longue'/.test(sql)) return { rows: [{ installee }] };
      if (/tresorerie_echeances e where e\.ligne_id/.test(sql)) return { rows: [{ id: U2 }] };
      if (/^select exists \(select 1 from public\.tresorerie_lignes/.test(sql)) return { rows: [{ nouveau: false }] };
      return { rows: [{ r: { ok: true, id: U1, avertissements: [] } }] };
    },
    liberer() {},
  });
  return { ouvrir, journal, ecritures: (re) => journal.filter((j) => re.test(j.sql)) };
}
const CORRIGER = /^select public\.tresorerie_corriger_ligne\(/;
function service(base = fausse()) {
  const s = creerServiceTresorerie({ lireConfiguration: async () => ({ espace: 'espace-essai' }), ouvrirConnexion: base.ouvrir, comptesTresorerie: [ADRESSE], comptesTitulaires: [], journal: () => {} });
  return { base, executer: (d) => s.executer({ voie: 'navigateur', email: ADRESSE }, d) };
}
const corriger = (p, champs) => p.executer({ action: 'tresorerie_corriger_ligne', ligne_id: U1, champs });
const envoye = (base) => base.ecritures(CORRIGER).map((j) => JSON.parse(j.valeurs[1]));

describe('La note par la porte', () => {
  test('N1 note saisie (espaces retirés, sauts de ligne remplacés), puis relue : le tableau la rend', async () => {
    const p = service();
    await corriger(p, { note: '  Situation de chantier\nn° 5  ' });
    assert.deepEqual(envoye(p.base), [{ note: 'Situation de chantier n° 5' }]);
    const q = service(fausse({ notes: [{ ligne_id: U1, note: 'Situation de chantier n° 5' }] }));
    const t = await q.executer({ action: 'tresorerie_lire_tableau' });
    assert.equal(t.lignes[0].note, 'Situation de chantier n° 5');
  });
  test('N2 301 caractères : refus « note_trop_longue », la base n\'est pas touchée ; 300 passent (comptés en caractères)', async () => {
    const p = service();
    await assert.rejects(corriger(p, { note: 'é'.repeat(301) }), (e) => e.statut === 400 && e.code === 'note_trop_longue' && /trop longue/.test(e.message));
    assert.equal(p.base.journal.length, 0);
    await corriger(p, { note: '😀'.repeat(300) });
    assert.equal(envoye(p.base).length, 1);
  });
  test('N3 note vide ou faite d\'espaces : null ; une note qui n\'est pas un texte est refusée', async () => {
    const p = service();
    await corriger(p, { note: '   ' });
    await corriger(p, { note: null });
    assert.deepEqual(envoye(p.base), [{ note: null }, { note: null }]);
    await assert.rejects(corriger(p, { note: 12 }), (e) => e.statut === 400);
  });
  test('N1 « + Nouveau » avec une note : la ligne est créée puis la note posée par « Corriger », dans la même transaction ; sans note, aucun « Corriger »', async () => {
    for (const demande of [
      { action: 'tresorerie_ajouter_mouvement', sens: 'sortie', avec_qui: { genre: 'organisation', id: U2 }, montant: 10000, echeance: '2026-12-31' },
      { action: 'tresorerie_ajouter_ligne', societe_id: U2, numero: 'F-9', date_piece: AUJ, montant: 10000, date_echeance: '2026-12-31' },
    ]) {
      const p = service();
      await p.executer({ ...demande, note: 'Situation 5' });
      assert.deepEqual(envoye(p.base), [{ note: 'Situation 5' }], demande.action);
      assert.equal(p.base.journal.filter((j) => j.sql === 'commit').length, 1);
      assert.equal(p.base.journal.filter((j) => j.sql.startsWith('begin')).length, 1);
      const q = service();
      await q.executer(demande);
      assert.equal(envoye(q.base).length, 0, demande.action);
    }
  });
  test('N1 sans la migration 252 : lecture sans note et sans erreur ; écrire une note est refusé clairement (rien n\'est créé) ; le reste marche', async () => {
    const p = service(fausse({ installee: false }));
    const t = await p.executer({ action: 'tresorerie_lire_tableau' });
    assert.equal(t.lignes[0].note, null);
    assert.ok(!p.base.journal.some((j) => j.sql === SQL_NOTES), 'la colonne absente n\'est jamais lue');
    const refus = (e) => e.statut === 409 && e.code === 'note_pas_installee' && /pas encore installée/.test(e.message);
    await assert.rejects(corriger(p, { note: 'x' }), refus);
    await assert.rejects(p.executer({ action: 'tresorerie_ajouter_mouvement', sens: 'sortie', avec_qui: { genre: 'organisation', id: U2 }, montant: 10000, echeance: '2026-12-31', note: 'x' }), refus);
    await assert.rejects(p.executer({ action: 'tresorerie_ajouter_ligne', societe_id: U2, numero: 'F-9', date_piece: AUJ, montant: 10000, note: 'x' }), refus);
    assert.equal(p.base.ecritures(/select public\.tresorerie_(corriger_ligne|ajouter_)/).length, 0);
    await corriger(p, { montant: 20000 });
    assert.equal(envoye(p.base).length, 1);
  });
});

describe('La note à l\'écran et dans l\'Excel', () => {
  test('N4 la recherche trouve une ligne par sa seule note, sans accents ni casse', () => {
    const l = { nom: 'Société A', numero: 'F-1', note: 'Situation de chantier n° 5' };
    assert.equal(ligneCorrespond(l, 'SITUATION'), true);
    assert.equal(ligneCorrespond(l, 'chantier n'), true);
    assert.equal(ligneCorrespond({ ...l, note: null }, 'situation'), false);
  });
  test('N5 une ligne découpée en 6 montre la note sur les 6 parts', () => {
    const parts = Array.from({ length: 6 }, (_, i) => brute({ echeance_id: `e${i}`, montant_signe: -10000, rang: i + 1, nb_parts: 6, date_echeance: `2026-12-${20 + i}`, date_saisie: `2026-12-${20 + i}` }));
    const rows = avecNotes(parts, [{ ligne_id: U1, note: 'Partagée' }]);
    const t = construireTableau(rows.map((r) => ({ ...r, montant_signe: Number(r.montant_signe) })), { aujourdhui: AUJ, mois: '2026-12' });
    assert.deepEqual(t.lignes.map((l) => l.note), Array(6).fill('Partagée'));
  });
  test('N6 l\'export Excel a la colonne « NOTE » après « N° FACTURE », avec le texte', () => {
    const f = fabriquerClasseurTresorerie({ lignes: [brute({ montant_signe: -60000, note: '=Situation 5' })], prevision: previsionVide(), aujourdhui: AUJ });
    const cl = ouvrirClasseur(f.octets);
    const xml = cl.texte(cl.feuilles.find((x) => x.nom === 'Décembre 2026').chemin);
    const texte = (ref) => new RegExp(`<c r="${ref}"[^>]*><is><t[^>]*>([^<]*)</t>`).exec(xml)?.[1];
    assert.equal(texte('C4'), 'NOTE');
    assert.equal(texte('B4'), 'N° FACTURE');
    assert.equal(texte('D4'), 'DATE');
    assert.match(texte('C5'), /Situation 5$/);
    assert.ok(!/<f[\s>/]/.test(xml), 'jamais une formule');
  });
  test('N7 l\'Historique dit l\'ancienne et la nouvelle note', () => {
    assert.equal(resumeHistorique({ action: 'corriger', avant: { ligne: { note: 'Situation 4' } }, apres: { note: 'Situation 5' } }), 'Corrigée : note Situation 4 → Situation 5');
    assert.equal(resumeHistorique({ action: 'corriger', avant: { ligne: { note: null } }, apres: { note: 'Situation 5' } }), 'Corrigée : note – → Situation 5');
  });
  test('N1 la colonne : après « N° facture », dans l\'adresse, et ajoutée aux colonnes déjà mémorisées par une personne', () => {
    const ids = COLONNES_FILTRE.map((c) => c.id);
    assert.equal(ids[ids.indexOf('numero') + 1], 'note');
    assert.equal(PARAM_COLONNE.note, 'note');
    const avant = ids.filter((i) => i !== 'note');
    assert.deepEqual(colonnesVisibles(COLONNES_FILTRE, { colonnes: ['nom', 'numero', 'montant'], connues: avant }), ['nom', 'numero', 'note', 'montant']);
    assert.ok(!colonnesVisibles(COLONNES_FILTRE, { colonnes: ['nom', 'montant'], connues: ids }).includes('note'), 'masquée par la personne : elle le reste');
  });
  test('N3 « + Nouveau » : sans note, la demande ne porte pas la clé « note »', () => {
    const base = { sens: 'sortie', choix: { genre: 'organisation', id: U1 }, montant: 10000, echeance: AUJ };
    assert.ok(!Object.hasOwn(corpsAjout({ ...base, note: '  ' }), 'note'));
    assert.equal(corpsAjout({ ...base, note: ' Situation 5 ' }).note, 'Situation 5');
  });
});

describe('N° et date de facture d\'un mouvement saisi à la main', () => {
  test('(spec 5) le tableau, « Rechercher une ligne » et l\'export Excel montrent les valeurs saisies', () => {
    const saisi = brute({ societe_id: null, nom: 'Fiche A', numero: 'F-900', date_piece: '2026-12-01' });
    const t = construireTableau([{ ...saisi, montant_signe: -60000 }], { aujourdhui: AUJ, mois: '2026-12' });
    assert.deepEqual([t.lignes[0].numero, t.lignes[0].date_piece], ['F-900', '2026-12-01']);
    assert.ok(ligneCorrespond(t.lignes[0], 'F-900'));
    const cl = ouvrirClasseur(fabriquerClasseurTresorerie({ lignes: [saisi], prevision: previsionVide(), aujourdhui: AUJ }).octets);
    assert.match(cl.texte(cl.feuilles.find((x) => x.nom === 'Décembre 2026').chemin), /F-900/);
  });
});

function previsionVide() {
  const resume = { solde_saisi: null, date_solde: null, saisi_jour: null, paye_depuis: null, recu_depuis: null, solde_calcule: null, a_payer_fin_mois: '0.00', nb_sans_date: 0, a_recevoir_fin_mois: '0.00', dont_en_retard: '0.00', va_rester: null, fin_mois: '2026-12-31', fin_repetitions: '2027-02-28' };
  return construirePrevision({ aujourdhui: AUJ, resume, semaines: [], lignes: [] }, enCentimes);
}
