// PR AL (relecture Fable 2, 15/12/2026) : la porte des « autres noms » du client contre l'ÉMULATEUR Firestore (SDK d'administration réel : `update` par chemin pointé, lot,
// garde `attendus`). Lancé par « npm test » (émulateurs) ; ignoré si l'émulateur n'est pas démarré. Projet de démonstration, données INVENTÉES.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import { getFirestore } from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import { creerAccesFirestore } from '../functions/src/coeur/donnees.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServiceAliasClient, ACTION_AJOUTER_ALIAS, ACTION_RETIRER_ALIAS } from '../functions/src/base/alias-client.js';

const emulateur = process.env.FIRESTORE_EMULATOR_HOST;
// Projet propre à ce fichier : les fichiers de test tournent en parallèle sur le même émulateur.
const PROJET = 'demo-chevalier-alias';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const TITULAIRE = 'titulaire@exemple.test';
const ECRAN = { voie: 'navigateur', email: TITULAIRE };
const FICHE = () => ({
  comptes_jerome_seul: [TITULAIRE], modules: ['achatsfactures'], source_donnees: { devis: 'firestore' },
  identite_destinataire: { nom: 'Société Exemple SARL', siren: '987654324', noms: ['EXEMPLE'], adresse_mots: ['rue exemple'], alias: ['STE EXEMPLE 04'] },
});

/** Fausse base PostgreSQL : aucun fournisseur (le sujet ici est Firestore). */
const ouvrirConnexion = async () => ({
  async interroger(sql) { return { rows: /a_nom_court/.test(sql) ? [{ a_nom_court: false }] : [] }; },
  liberer() {},
});

describe('AL.12 porte des alias sur Firestore (émulateur)', { skip: emulateur ? false : 'émulateur Firestore non démarré (lancer npm test)' }, () => {
  let app;
  let db;
  let donnees;
  const brut = async (nom, id) => { const d = await db.collection(nom).doc(id).get(); return d.exists ? d.data() : null; };
  const service = (extra = {}) => creerServiceAliasClient({
    donnees, lireConfiguration: async () => CONFIG, ouvrirConnexion, comptesTitulaires: [TITULAIRE], comptesJerome: [], ...extra,
  });

  before(() => {
    assert.ok(PROJET.startsWith('demo-'), 'projet de démonstration uniquement');
    app = initializeApp({ projectId: PROJET }, 'test-alias');
    db = getFirestore(app);
    donnees = creerAccesFirestore({ db });
  });
  after(async () => { await deleteApp(app); });
  beforeEach(async () => {
    for (const nom of ['reglages_maison', 'crm_audit', 'crm_audit_avant']) for (const d of (await db.collection(nom).get()).docs) await d.ref.delete();
  });

  test('AL.12 émulateur : un ajout ne change QUE identite_destinataire.alias ; les champs voisins (et ceux de identite_destinataire) restent ; journal dans le même lot', async () => {
    await db.collection('reglages_maison').doc('ecran').set(FICHE());
    const r = await service().executer(ECRAN, { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE MANOSQUE' });
    assert.deepEqual(r.alias, ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE']);
    const apres = FICHE();
    apres.identite_destinataire.alias = ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'];
    assert.deepEqual(await brut('reglages_maison', 'ecran'), apres);
    const audits = (await db.collection('crm_audit').get()).docs;
    assert.equal(audits.length, 1);
    assert.equal(audits[0].data().outil, 'alias_client_ajouter');
    assert.deepEqual((await brut('crm_audit_avant', audits[0].id)).avant, { alias: ['STE EXEMPLE 04'] });
  });

  test('MJ10 émulateur : ajouter, modifier et retirer un autre nom laissent `modules_jerome_seul` intact (fiche avant / après)', async () => {
    const fiche = { ...FICHE(), modules_jerome_seul: ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'] };
    await db.collection('reglages_maison').doc('ecran').set(fiche);
    await service().executer(ECRAN, { action: ACTION_AJOUTER_ALIAS, nom: 'EXEMPLE MANOSQUE' });
    await service().executer(ECRAN, { action: ACTION_RETIRER_ALIAS, nom: 'STE EXEMPLE 04' });
    const apres = await brut('reglages_maison', 'ecran');
    assert.deepEqual(apres.modules_jerome_seul, fiche.modules_jerome_seul);
    assert.deepEqual(apres.modules, fiche.modules);
    assert.deepEqual({ ...apres, identite_destinataire: { ...apres.identite_destinataire, alias: fiche.identite_destinataire.alias } }, fiche, 'seule la liste des autres noms a changé');
  });

  test('AL.12 émulateur : la fiche change entre la lecture et l\'écriture : 409 alias_liste_changee, rien d\'écrit (ni la fiche, ni le journal)', async () => {
    await db.collection('reglages_maison').doc('ecran').set(FICHE());
    const avecChangement = {
      ...donnees,
      async appliquer(ecritures, options) {
        await db.collection('reglages_maison').doc('ecran').update({ modules: ['achatsfactures', 'achatsarticles'] });   // un autre écran écrit entre-temps
        return donnees.appliquer(ecritures, options);
      },
    };
    await assert.rejects(service({ donnees: avecChangement }).executer(ECRAN, { action: ACTION_RETIRER_ALIAS, nom: 'STE EXEMPLE 04' }), (e) => e.statut === 409 && e.code === 'alias_liste_changee');
    const fiche = await brut('reglages_maison', 'ecran');
    assert.deepEqual(fiche.identite_destinataire.alias, ['STE EXEMPLE 04']);
    assert.deepEqual(fiche.modules, ['achatsfactures', 'achatsarticles']);
    assert.equal((await db.collection('crm_audit').get()).size, 0);
    assert.equal((await db.collection('crm_audit_avant').get()).size, 0);
  });

  test('AL.12 émulateur : fiche absente : créée avec le SEUL champ identite_destinataire.alias', async () => {
    const r = await service().executer(ECRAN, { action: ACTION_AJOUTER_ALIAS, nom: 'STE EXEMPLE 04' });
    assert.deepEqual(r.alias, ['STE EXEMPLE 04']);
    assert.deepEqual(await brut('reglages_maison', 'ecran'), { identite_destinataire: { alias: ['STE EXEMPLE 04'] } });
    assert.equal((await db.collection('crm_audit').get()).size, 1);
  });
});
