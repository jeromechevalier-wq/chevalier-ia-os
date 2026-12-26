// 220 : les personnes des heures par la porte : la garde du module « rentabilite », le geste « dire qui est ce texte », les deux lectures gardées, les listes fermées de la porte.
// La règle de calcul est prouvée par la base (outils/base/tests/220_personne_lue_sur_bon.sql). Noms inventés seulement.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_NAVIGATEUR, RPC_INTERDITES_N8N, LECTURES_INTERDITES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_PERSONNE_LUE } from '../functions/src/base/achats-base.js';
import { creerGardePersonnes } from '../functions/src/base/echeances-base.js';
import { MESSAGE_PERSONNES_RESERVEES } from '../functions/src/base/achats-personnes.js';

const F = '00000000-0000-4000-8000-000000000001';
const LIEN = '00000000-0000-4000-8000-0000000000e1';
const CH = '00000000-0000-4000-8000-0000000000c1';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const VUES = ['v_personnes_lues_bons', 'v_personnes_lues_factures', 'v_personnes_heures', 'v_personnes_lues_retenues'];
const COLONNES = {
  v_personnes_lues_bons: ['facture_id', 'bon_numero', 'texte_lu', 'raison', 'lien_id', 'personne_source', 'personne_ref', 'personne_nom', 'candidats', 'chantier_propose_id', 'chantiers_du_jour'],
  v_personnes_lues_factures: ['facture_id', 'bon_numero', 'texte_lu', 'raison', 'lien_id', 'personne_source', 'personne_ref', 'personne_nom', 'candidats', 'chantier_propose_id', 'chantiers_du_jour'],
  v_personnes_heures: ['source', 'ref', 'nom'],
  v_personnes_lues_retenues: ['id', 'ecrit', 'fournisseur_id', 'fournisseur_nom', 'personne_source', 'personne_ref', 'personne_nom', 'mode_ia', 'retenu_le', 'nb_valides', 'nb_autres'],
};
const relations = (installe) => [
  ...(installe ? VUES.flatMap((v) => COLONNES[v].map((c) => ({ relation: v, colonne: c, type: c === 'facture_id' ? 'uuid' : 'text' }))) : []),
  ...(installe ? [{ relation: 'noms_chantiers_lus', colonne: 'personne_ref', type: 'text' }] : []),
];
const fonction = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONC = [
  fonction('dire_personne_lue', ['p_facture_id', 'p_endroit', 'p_source', 'p_ref', 'p_lien_vu'], ['uuid', 'text', 'text', 'text', 'uuid']),
  fonction('retirer_nom_chantier_lu', ['p_id'], ['uuid']),
  fonction('regler_mode_choix_ia', ['p_id', 'p_mode', 'p_mode_vu'], ['uuid', 'text', 'text']),
  fonction('relier_facture_chantier', ['p_facture_id', 'p_chantier_id', 'p_qui'], ['uuid', 'uuid', 'text']),
];
// Ce que la base rend en trop (heures, coût) ne doit jamais sortir : les réponses sont comparées à une liste fermée.
const BON = { facture_id: F, bon_numero: 'BL-1', texte_lu: 'PRIS PAR BRUNO', raison: 'personne_un_chantier', lien_id: LIEN, personne_source: 'tiers', personne_ref: 'p1', personne_nom: 'Bruno Lefèvre',
  candidats: [{ source: 'tiers', ref: 'p1', heures: 7.5 }], chantier_propose_id: CH, chantiers_du_jour: [CH], heures: 7.5, cout_ht: 100 };
const PERSONNE = { source: 'tiers', ref: 'p1', nom: 'Bruno Lefèvre', taux_ht: 100 };
const LIGNE_LIEN = { id: LIEN, ecrit: 'PRIS PAR BRUNO', fournisseur_id: CH, fournisseur_nom: 'Fournisseur A', personne_source: 'tiers', personne_ref: 'p1', personne_nom: 'Bruno Lefèvre',
  mode_ia: 'manuel', retenu_le: '2026-12-20', nb_valides: 1, nb_autres: 0, heures: 3 };

/** Faux pg. `installe` : la migration 220 ; `lienPersonne` : le lien visé désigne une personne ; `refus` : code P0001 levé par la fonction ; `vide` : les vues ne rendent rien. */
function base({ installe = true, lienPersonne = true, refus = null, vide = false } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: relations(installe) };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONC.filter((f) => installe || f.nom !== 'dire_personne_lue') };
      if (sql.startsWith('select case_code')) return { rows: [{ case_code: lienPersonne ? 'personne' : 'chantier' }] };
      if (/"(dire_personne_lue|retirer_nom_chantier_lu|regler_mode_choix_ia|relier_facture_chantier)"/.test(sql)) {
        if (refus) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail: refus });
        return { rows: [{ valeur: LIEN }] };
      }
      if (vide) return { rows: [] };
      if (sql.includes('v_personnes_lues_bons')) return { rows: [BON] };
      if (sql.includes('v_personnes_heures')) return { rows: [PERSONNE] };
      if (sql.includes('v_personnes_lues_retenues')) return { rows: [LIGNE_LIEN] };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, journal, appels: (nom) => journal.filter((j) => j.sql.includes(`"${nom}"`)), vues: () => journal.filter((j) => j.sql.includes('v_personnes_')) };
}
const ouvertes = async () => false;
const fermees = async () => true;
const illisible = async () => { throw new Error('modules_illisibles'); };
const service = (b, personnesFermees = ouvertes) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, personnesFermees });
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const ASSISTANT = { voie: 'assistant', email: 'lea@exemple.fr' };
const N8N = { voie: 'n8n' };
const refus = async (p) => { try { await p; } catch (e) { return [e.statut, e.code]; } return null; };
const DIRE = { action: 'dire_personne_lue', facture_id: F, endroit: 'bon:BL-1', source: 'tiers', ref: 'p1', lien_vu: null };
const LIRE = { action: 'personnes_lues_facture', facture_id: F };
const RETENUES = { action: 'personnes_lues_retenues' };

describe('220 la garde du module', () => {
  const garde = (etat, brut, jeromeSeul, titulaires = []) => creerGardePersonnes({ lireReglageModules: async () => ({ etat, brut, jeromeSeul }), comptesTitulaires: titulaires });
  test('R2-14 module éteint ou fiche absente : fermé ; allumé : ouvert ; réservé : le titulaire seul', async () => {
    assert.equal(await garde('present', ['achatsfactures'])('lea@exemple.fr'), true);
    assert.equal(await garde('absent', undefined)('lea@exemple.fr'), true);
    assert.equal(await garde('present', ['rentabilite', 'achatsfactures'])('lea@exemple.fr'), false);
    assert.equal(await garde('present', ['rentabilite', 'achatsfactures'], ['rentabilite'], ['lea@exemple.fr'])('lea@exemple.fr'), false);
    assert.equal(await garde('present', ['rentabilite', 'achatsfactures'], ['rentabilite'], ['lea@exemple.fr'])('max@exemple.fr'), true);
  });
  test('R2-20 liste des modules réservés mal formée : fermé pour tous, titulaire compris', async () => {
    for (const jeromeSeul of ['rentabilite', ['module-inconnu']]) {
      assert.equal(await garde('present', ['rentabilite', 'achatsfactures'], jeromeSeul, ['lea@exemple.fr'])('lea@exemple.fr'), true, JSON.stringify(jeromeSeul));
    }
  });
  test('R2-20 réglage illisible : la garde lève (jamais « ouvert »)', async () => {
    await assert.rejects(garde('indisponible')('lea@exemple.fr'));
  });
});

describe('220 la porte', () => {
  test('R2-20 les actions sont déclarées, jouables à blanc ; les listes de la porte sont verrouillées', () => {
    for (const a of ['dire_personne_lue', 'personnes_lues_facture', 'personnes_lues_retenues']) assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
    for (const v of VUES) {
      assert.ok(!LECTURES_NAVIGATEUR.includes(v), `${v} : jamais en lecture directe`);
      assert.ok(!LECTURES_ASSISTANT.includes(v), `${v} : jamais lue par l'assistant en direct`);
      assert.ok(LECTURES_INTERDITES_N8N.includes(v), `${v} : interdite à n8n`);
    }
    for (const f of ['dire_personne_lue', 'personnes_lues_de_facture', 'personne_chantiers_du_jour']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
    assert.ok(!RPC_NAVIGATEUR.includes('dire_personne_lue'));
  });

  test('R2-3 « dire » : écran seulement, arguments nommés, réponse en liste blanche ; refus de la base avec sa phrase', async () => {
    const b = base();
    assert.deepEqual(await service(b).executer(ECRAN, DIRE), { ok: true, lien_id: LIEN });
    assert.deepEqual(b.appels('dire_personne_lue')[0].valeurs, [F, 'bon:BL-1', 'tiers', 'p1', null]);
    assert.deepEqual(await refus(service(base()).executer(ASSISTANT, DIRE)), [403, 'reglage_par_ecran'], 'absent de l’assistant');
    for (const [code, [statut]] of Object.entries(REFUS_PERSONNE_LUE)) assert.deepEqual(await refus(service(base({ refus: code })).executer(ECRAN, DIRE)), [statut, code], code);
    assert.deepEqual(await refus(service(base({ installe: false })).executer(ECRAN, DIRE)), [503, 'pas_installe']);
  });

  test('R2-12 les réponses portent une liste fermée de clés : aucune heure, aucun coût, aucun taux', async () => {
    const r = await service(base()).executer(ECRAN, LIRE);
    assert.deepEqual(Object.keys(r), ['ok', 'personnes', 'bons']);
    assert.deepEqual(Object.keys(r.personnes[0]), ['source', 'ref', 'nom']);
    assert.deepEqual(Object.keys(r.bons[0]), ['bon', 'texte', 'raison', 'lien_id', 'personne', 'candidats', 'chantier_propose_id', 'chantiers_du_jour']);
    assert.deepEqual(Object.keys(r.bons[0].personne), ['source', 'ref', 'nom']);
    assert.deepEqual(Object.keys(r.bons[0].candidats[0]), ['source', 'ref']);
    const l = await service(base()).executer(ECRAN, RETENUES);
    assert.deepEqual(Object.keys(l.liens[0]), ['id', 'ecrit', 'fournisseur_id', 'fournisseur_nom', 'personne', 'mode_ia', 'retenu_le', 'nb_valides', 'nb_autres']);
    assert.ok(!JSON.stringify([r, l]).match(/heures|cout|taux|7\.5/));
  });

  test('R2-14 base sans la migration 220, ou rien à dire : la réponse ne porte aucune clé de personne', async () => {
    for (const b of [base({ installe: false }), base({ vide: true })]) {
      assert.deepEqual(await service(b).executer(ECRAN, LIRE), { ok: true });
      assert.deepEqual(await service(b).executer(ECRAN, RETENUES), { ok: true });
    }
  });

  test('R2-20 compte non ouvert (ou garde non branchée) : refus avec son code, sans ouvrir la base ; réglage illisible : panne 503', async () => {
    for (const garde of [fermees, null]) {
      for (const d of [DIRE, LIRE, RETENUES]) {
        const b = base();
        await assert.rejects(service(b, garde).executer(ECRAN, d), { code: 'personnes_reservees', statut: 403, message: MESSAGE_PERSONNES_RESERVEES });
        assert.equal(b.journal.length, 0, d.action);
      }
    }
    assert.deepEqual(await refus(service(base(), illisible).executer(ECRAN, LIRE)), [503, 'modules_illisibles']);
  });

  test('R2-20 retirer ou régler l’étoile d’un lien « personne » : la même réserve ; un lien de chantier ne change pas', async () => {
    const gestes = [{ action: 'retirer_nom_chantier_lu', id: LIEN }, { action: 'regler_mode_choix_ia', id: LIEN, mode: 'sans_ia', mode_vu: 'manuel' }];
    for (const d of gestes) {
      const b = base();
      assert.deepEqual(await refus(service(b, fermees).executer(ECRAN, d)), [403, 'personnes_reservees'], d.action);
      assert.equal(b.appels(d.action).length, 0);
      assert.deepEqual(await refus(service(base(), illisible).executer(ECRAN, d)), [503, 'modules_illisibles']);
      assert.equal(await refus(service(base()).executer(ECRAN, d)), null, 'ouvert : permis');
      assert.equal(await refus(service(base({ lienPersonne: false }), fermees).executer(ECRAN, d)), null, 'lien de chantier : comme avant');
      assert.equal(await refus(service(base({ installe: false }), fermees).executer(ECRAN, d)), null, 'sans 220 : comme avant');
    }
  });

  test('R2-19 n8n : lectures et geste refusés avec leur code, base jamais ouverte ; l’assistant lit, sans les Réglages', async () => {
    for (const d of [DIRE, LIRE, RETENUES]) {
      const b = base();
      const r = await refus(service(b).executer(N8N, d));
      assert.equal(r[0], 403, d.action);
      assert.equal(b.journal.length, 0);
    }
    assert.equal((await service(base()).executer(ASSISTANT, LIRE)).bons.length, 1);
    assert.deepEqual(await refus(service(base()).executer(ASSISTANT, RETENUES)), [403, 'reglage_par_ecran']);
  });

  test('R2-21 en choisissant un chantier, seul un compte qui voit la proposition la déclare vue (réglage posé par le serveur)', async () => {
    const d = { action: 'relier_chantier', facture_id: F, chantier_id: CH };
    const marque = (b) => b.journal.filter((j) => j.sql.includes('app.personnes_lues_vues')).length;
    for (const [garde, n] of [[ouvertes, 1], [fermees, 0], [illisible, 0], [null, 0]]) {
      const b = base();
      assert.equal(await refus(service(b, garde).executer(ECRAN, d)), null);
      assert.equal(marque(b), n);
    }
    const sans = base({ installe: false });
    await service(sans).executer(ECRAN, d);
    assert.equal(marque(sans), 0);
  });
});
