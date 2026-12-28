// Plateforme clients : un client désactivé (fiche de marque inactive ou absente) est refusé par TOUTES les fonctions appelées depuis l'écran et par les tâches planifiées.
// `db` est une fausse base qui note chaque écriture : aucun émulateur, aucun réseau.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';

process.env.GCLOUD_PROJECT = 'demo-chevalier-ia-os';
const { transitionDevis, preparerEmailDevis, etatPreparerEmail } = await import('../functions-plateforme/src/devis.js');
const { fabriquerPdfClient, lienPdfClient, creerDeclencheurPdfClient } = await import('../functions-plateforme/src/devis-pdf.js');
const { appelDocument } = await import('../functions-plateforme/src/documents.js');
const { villageOrClient } = await import('../functions-plateforme/src/village.js');
const { deciderClient } = await import('../functions-plateforme/src/propositions.js');
const { envoyerRdv, etatRdv } = await import('../functions-plateforme/src/rdv.js');
const { rafraichir, renommer, copieHoraire, Refus } = await import('../functions-plateforme/src/appels.js');
const { verifierDeploiementClient } = await import('../functions-plateforme/src/deploiement.js');

const ALICE = 'alice@exemple.test';
const auth = { uid: 'uid-alice', token: { email: ALICE, email_verified: true } };
const MODULES = { affaires: true, projets: true, devis: true, rdv: true, automatisations: true };

/** Fausse base : `marque` = contenu de marques/a (null = fiche absente). `lus` et `ecrits` notent les chemins touchés. */
function base(marque) {
  const fiches = { 'clients/a': { modules: MODULES }, [`clients/a/membres/${ALICE}`]: { role: 'editeur' } };
  if (marque) fiches['marques/a'] = marque;
  const lus = [];
  const ecrits = [];
  const photo = (chemin) => ({ id: chemin.split('/').pop(), exists: Boolean(fiches[chemin]), get: (c) => fiches[chemin]?.[c], data: () => fiches[chemin] });
  const doc = (chemin) => {
    lus.push(chemin);
    return { path: chemin, id: chemin.split('/').pop(), get: async () => photo(chemin), set: async () => { ecrits.push(chemin); }, update: async () => { ecrits.push(chemin); } };
  };
  const collection = (chemin) => ({ doc: (id) => doc(`${chemin}/${id}`), get: async () => ({ docs: [] }), listDocuments: async () => (chemin === 'clients' ? [doc('clients/a')] : []) });
  return { db: { doc, collection, getAll: async (...refs) => refs.filter((r) => r.path).map((r) => photo(r.path)) }, lus, ecrits };
}

const DESACTIVE = { actif: false, nom: 'Espace essai' };
const d = (extra = {}) => ({ client: 'a', ...extra });

const APPELS = {
  ...Object.fromEntries(['finaliser', 'changerStatut', 'nouvelleVersion', 'archiver', 'supprimer', 'enregistrerEnvoi', 'modifierDestinataires', 'choisirAffaire', 'marquerTest', 'supprimerTests']
    .map((operation) => [`devis ${operation}`, (db) => transitionDevis({ db, auth, donnees: d({ devisId: 'x' }), operation })])),
  'préparer l’e-mail': (db) => preparerEmailDevis({ db, auth, donnees: d({ devisId: 'x' }), sortie: {} }),
  'état du bouton e-mail': (db) => etatPreparerEmail({ db, auth, donnees: d(), sortie: { branche: async () => true } }),
  'fabriquer le PDF': (db) => fabriquerPdfClient({ db, auth, donnees: d({ devisId: 'x' }), stockage: {} }),
  'lien du PDF': (db) => lienPdfClient({ db, auth, donnees: d({ devisId: 'x' }), stockage: {} }),
  ...Object.fromEntries(['deposer', 'lien', 'renommer', 'supprimer'].map((operation) => [`document ${operation}`, (db) => appelDocument({ operation, db, auth, donnees: d(), stockage: {} })])),
  'or du village': (db) => villageOrClient({ db, auth, donnees: d({ action: 'ramasser', objet: 'o-1' }) }),
  'décider une proposition': (db) => deciderClient({ db, auth, donnees: d({ id: 'p1', decision: 'valider' }) }),
  'envoyer un SMS': (db) => envoyerRdv({ db, auth, donnees: d({ action: 'sms' }), sortie: {} }),
  'état des SMS': (db) => etatRdv({ db, auth, donnees: d(), sortie: { brancheRdv: async () => true } }),
  'renommer une automatisation': (db) => renommer({ db, auth, donnees: d({ workflowId: 'wf1', libelle: 'Nom' }) }),
  'rafraîchir les automatisations': (db) => rafraichir({ db, n8n: {}, auth }),
  'page Déploiement': (db) => verifierDeploiementClient({ db, auth, donnees: d(), version: '1' }),
};

describe('CD-S plateforme : un client désactivé est refusé côté serveur', () => {
  for (const [nom, appeler] of Object.entries(APPELS)) {
    test(`CD-S ${nom} : refusé si le client est désactivé ou sans fiche de marque, sans rien écrire`, async () => {
      for (const marque of [DESACTIVE, null]) {
        const m = base(marque);
        await assert.rejects(appeler(m.db), (e) => e instanceof Refus && e.code === 'permission-denied' && e.message === 'Action non autorisée.');
        assert.deepEqual(m.ecrits, []);
      }
    });
  }

  test('CD-S actif : les mêmes contrôles laissent passer (page Déploiement, état des SMS et du bouton e-mail)', async () => {
    const m = base({ actif: true });
    assert.equal((await APPELS['page Déploiement'](m.db)).ok, true);
    assert.equal((await APPELS['état du bouton e-mail'](m.db)).branche, true);
    assert.ok(await APPELS['état des SMS'](m.db));
  });

  test('CD-S PDF automatique : rien n’est lu du devis ni fabriqué pour un client désactivé', async () => {
    const m = base(DESACTIVE);
    const declencheur = creerDeclencheurPdfClient({ db: m.db, convertir: () => { throw new Error('ne doit pas fabriquer'); }, stockage: {} });
    const photo = (statut) => ({ data: () => ({ statut }) });
    const r = await declencheur({ params: { client: 'a', devisId: 'x' }, data: { before: photo('brouillon'), after: photo('en_attente_envoi') } });
    assert.deepEqual(r, { suite: 'ignore' });
    assert.ok(!m.lus.some((c) => c.includes('devis_devis')));
  });

  test('CD-S copie horaire : un client désactivé n’est pas copié', async () => {
    const m = base(DESACTIVE);
    const r = await copieHoraire({ db: m.db, n8n: { workflows: async () => [] } });
    assert.deepEqual(r, { clients: {} });
    assert.ok(!m.ecrits.some((c) => c.startsWith('clients/a/')));
  });
});
