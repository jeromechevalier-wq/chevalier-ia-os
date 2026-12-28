// E5 : le module « Échéances » par l'assistant. VRAI gestionnaire HTTP du MCP, VRAI service des Échéances et VRAIS gestes fermés ; fausse base, faux répertoire, faux Achats, faux jetons.
// La base elle-même (qui, par où) : outils/base/tester-echeances.mjs. Données inventées (« Salarié A », « Utilitaire 1 », « Sous-traitant A »).
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { OUTILS } from '../functions/src/mcp/outils/index.js';
import { OUTILS_ECHEANCES, MESSAGE_ECHEANCES_SOUCI, PHRASE_MEDICALE } from '../functions/src/mcp/outils/echeances.js';
import { creerGestesEcheances } from '../functions/src/base/echeances-assistant.js';
import { creerServiceEcheances } from '../functions/src/base/echeances-base.js';
import { ErreurCrmsqlBase } from '../functions/src/base/crmsql-base.js';
import { ficheRendue, MAX_FICHES } from '../functions/src/base/echeances-gestes.js';
import { annotationsDe } from '../functions/src/mcp/outils/index.js';
import { creerCrmsqlBase } from '../functions/src/base/crmsql-base.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { ErreurLimite } from '../functions/src/securite/limites.js';
import { jetonLienValide } from '../functions/src/base/porte-base.js';
import { creerGestionnaireDepot } from '../functions/src/coeur/depot-lien.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { lignesDeVue } from '../js/modules/echeances/vues-regles.js';
import { collections as baseDonnees, MAINTENANT } from './_donnees-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const QUI = 'bureau@exemple.test';
const TITULAIRE = 'titulaire@exemple.test';
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [FICHE, DOC, FAMILLE, PERSONNE, FOURNISSEUR, FICHIER, OBJET, TYPE_SALARIE, NEUF] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(u);
const CLE = 'k'.repeat(48);
const PDF = Buffer.from('%PDF-1.7\n' + 'A'.repeat(80));
const MOIS = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(MAINTENANT).slice(0, 7);

const etat = (plus = {}) => ({ id: FICHE, document_id: DOC, document_nom: 'Contrôle', duree_mois: 12, famille_id: FAMILLE, famille_nom: 'Véhicules', cible_sorte: 'vehicule_engin', cible_id: OBJET, cible_nom: 'Utilitaire 1',
  date_fin: `${MOIS}-28`, sans_fin: false, rappel_jours: 30, etat: 'bientot', jours: 10, a_traiter: true, nb_fichiers: 1, test: false, note: null, en_cours: true, ...plus });
const FICHES = [etat(), etat({ id: u(11), date_fin: '2031-01-31', etat: 'a_jour', a_traiter: false, cible_sorte: 'sous_traitant', cible_id: FOURNISSEUR, cible_nom: 'Sous-traitant A' }),
  etat({ id: u(12), date_fin: '2020-01-31', etat: 'expire', cible_sorte: 'entreprise', cible_id: null, cible_nom: null })];

/** Fausse base : répond aux requêtes du service ; note les fonctions d'écriture jouées, et si la transaction a été validée. */
function fausseBase({ documentActif = false, familleActive = false, fournisseurs = [{ id: FOURNISSEUR, nom: 'Sous-traitant A', detail: '111111111', sous_traitant: false }], salaries = [], erreur = null, fichierRetire = false, fiches = FICHES } = {}) {
  const sqls = [];
  const ecrits = [];
  const reglages = [];
  let enAttente = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      sqls.push(sql);
      if (sql.startsWith('select set_config')) reglages.push(valeurs);
      if (sql === 'commit') { ecrits.push(...enAttente); enAttente = []; return { rows: [] }; }
      if (sql === 'rollback') { enAttente = []; return { rows: [] }; }
      const rows = (r) => ({ rows: r });
      if (sql.includes('to_regprocedure(\'public.echeances_socle()\')')) return rows([{ installe: true }]);
      const fonction = /select public\.(echeances_[a-z_]+)\(/.exec(sql)?.[1];
      if (fonction) {
        if (fonction === 'echeances_listes_manquent') return rows([{ manquent: false }]);
        if (erreur && fonction === erreur.fonction) throw Object.assign(new Error('secret de la base'), { code: erreur.code ?? 'P0001', detail: erreur.detail });
        enAttente.push({ fonction, valeurs });
        return rows([{ r: { id: NEUF } }]);
      }
      if (sql.includes('from public.v_echeances_etats e where e.id')) return rows([etat({ id: valeurs[0] })]);
      if (sql.includes('from public.v_echeances_etats e where e.en_cours')) return rows(fiches);
      if (sql.includes('count(*)::int as n')) return rows([{ n: 1 }]);
      if (sql.includes('as aucune')) return rows([{ aucune: false }]);
      if (sql.includes('from public.echeances_familles f order by')) return rows([{ id: FAMILLE, nom: 'Véhicules', active: familleActive, fournie: true, code: null }]);
      if (sql.includes('from public.echeances_documents d order by')) return rows([{ id: DOC, famille_id: FAMILLE, nom: 'Contrôle', sorte: 'vehicule_engin', rappel_jours: 30, duree_mois: 12, actif: documentActif, fourni: true, attendu_pour_tous: false, nb_usages: 0 }]);
      if (sql.includes('from public.fournisseurs f where f.archive_le is null')) return rows(fournisseurs);
      if (sql.includes('select s.personne_id as id, s.nom, s.poste as detail')) return rows(salaries);
      if (sql.includes('from public.v_echeances_salaries s where')) return rows([{ personne_id: PERSONNE, nom: 'Salarié A', poste: null, dossier: null, nb_attendus: 1, nb_a_jour: 0, dossier: 'dossier-inventé' }]);
      if (sql.includes('select f.chemin, f.nom')) return rows([{ chemin: `echeances/${FICHE}/abc.pdf`, nom: 'attestation.pdf', retire: fichierRetire }]);
      return rows([]);
    },
    liberer() {},
  });
  return { ouvrir, sqls, ecrits, reglages, fonctions: () => ecrits.map((e) => e.fonction) };
}

function monter({ base = fausseBase(), modules = ['echeances'], reserves = [], crmsqlErreur = null, erreurStockage = false } = {}) {
  const depots = [];
  const appelsCrm = [];
  const appelsAchats = [];
  const allumes = [...modules];
  const reglage = async () => ({ etat: 'present', brut: allumes, jeromeSeul: reserves.length ? reserves : undefined });
  const service = creerServiceEcheances({
    lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'reserve-essai', cle_liens: CLE }),
    ouvrirConnexion: base.ouvrir,
    stockage: { async ecrire(b, nom) { if (erreurStockage) throw new Error('panne'); depots.push(nom); }, async lire() { return null; } },
    estCompteAutorise: async (e) => [QUI, TITULAIRE].includes(e),
    lireReglageModules: reglage,
    comptesTitulaires: [TITULAIRE],
    adresseBase: async () => 'https://porte.exemple.test/x',
    maintenant: () => MAINTENANT.getTime(),
  });
  const crmsql = { async executer(appelant, demande) {
    if (appelant.avantEcriture) await appelant.avantEcriture();
    appelsCrm.push(demande);
    if (demande.action === 'chercher_fiches') return { etiquettes: [{ id: TYPE_SALARIE, code: 'salarie' }] };
    if (crmsqlErreur) throw crmsqlErreur;
    return { id: NEUF };
  } };
  const achats = { async executer(appelant, demande) {
    if (appelant.avantEcriture) await appelant.avantEcriture();
    appelsAchats.push(demande);
    return demande.action === 'creer_fournisseur' ? { fournisseur_id: NEUF, agence_id: u(20) } : {};
  } };
  const gestes = creerGestesEcheances({ echeances: service, crmsql, achats, lireReglageModules: reglage, comptesTitulaires: [TITULAIRE] });
  return { base, service, gestes, depots, appelsCrm, appelsAchats, eteindre: () => allumes.splice(0) };
}

// ————— Le vrai gestionnaire HTTP —————
const STATIQUES = { lecture: 'A', ecriture: 'B', complet: 'C', n8n: 'D', 'claude-code': 'E' };
const jetonStatique = (profil) => `cia_${STATIQUES[profil].repeat(43)}`;
const OAUTH = { [`oa_${'1'.repeat(40)}`]: { email: QUI, profil: 'complet' }, [`oa_${'2'.repeat(40)}`]: { email: TITULAIRE, profil: 'complet' }, [`oa_${'3'.repeat(40)}`]: { email: QUI, profil: 'lecture' } };
const [BUREAU, CHEF, LECTEUR] = Object.keys(OAUTH);
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

async function demarrer({ ecran = { modules: ['echeances'] }, p = monter(), limiteur, gestes = p.gestes, limites } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(baseDonnees);
  if (ecran) collections.reglages_maison = [{ id: 'ecran', personnes: [], ...structuredClone(ecran) }];
  const donnees = creerAccesMemoire(collections);
  const entrees = Object.keys(STATIQUES).map((profil) => ({ jeton: `essai-${profil}`, acteur: `essai-${profil}`, profil: profil === 'n8n' || profil === 'claude-code' ? 'complet' : profil, empreinte: empreinte(jetonStatique(profil)), actif: true }));
  const magasin = creerMagasin({ lire: async () => JSON.stringify(entrees), dureeCacheMs: 0 });
  const oauth = { traiter: async () => false, verifierAcces: async (b) => (OAUTH[b] ? { jeton: `google_${b.slice(3, 9)}`, acteur: 'claude-ai-essai', ...OAUTH[b], ...(limites ? { limites } : {}), actif: true } : null) };
  const vrai = creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() });
  const reservations = [];
  const compte = { ...vrai, requete: (...a) => vrai.requete(...a), reserver: async (...a) => { reservations.push(a); return vrai.reserver(...a); }, suppressionsRestantes: (...a) => vrai.suppressionsRestantes(...a) };
  const gestionnaire = creerGestionnaire({
    magasin, donnees, oauth, limiteur: limiteur ?? compte, outilsEcheances: OUTILS_ECHEANCES, echeances: () => gestes, comptesTitulaires: [TITULAIRE], lienDepot: true,
    baseLien: 'https://site.exemple.test', maintenant: () => MAINTENANT.getTime(), journal: () => {},
  });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      try { req.body = JSON.parse(Buffer.concat(m).toString('utf8')); } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  let n = 0;
  const rpc = async (corps, bearer) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, ...corps }),
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const lister = async (bearer) => (await rpc({ method: 'tools/list' }, bearer)).result.tools.map((t) => t.name);
  const appeler = async (name, args = {}, bearer = BUREAU) => {
    const c = await rpc({ method: 'tools/call', params: { name, arguments: args } }, bearer);
    if (c.error) return { isError: true, texte: c.error.message };
    const texte = c.result.content?.[0]?.text ?? '';
    return { isError: !!c.result.isError, texte, r: c.result.isError ? null : JSON.parse(texte) };
  };
  return { ...p, lister, appeler, donnees, reservations };
}

const NOMS = OUTILS_ECHEANCES.map((o) => o.nom);
const nosOutils = (liste) => liste.filter((n) => NOMS.includes(n));
const ECRITURES = OUTILS_ECHEANCES.filter((o) => !o.profils.includes('lecture')).map((o) => o.nom);
/** Des arguments valables pour chaque outil d'écriture, sans « confirme ». */
const ARGS = {
  ajouter_echeance: { document_id: DOC, cible_id: OBJET, date_fin: '2027-06-30' },
  modifier_echeance: { fiche_id: FICHE, date_fin: '2027-06-30' },
  renouveler_echeance: { fiche_id: FICHE, date_fin: '2028-06-30' },
  retirer_echeance: { fiche_id: FICHE }, remettre_echeance: { fiche_id: FICHE },
  retirer_fichier_echeance: { fichier_id: FICHIER }, remettre_fichier_echeance: { fichier_id: FICHIER },
  demander_lien_depot_echeance: { fiche_id: FICHE },
  creer_famille_echeances: { nom: 'Famille A' },
  creer_document_echeances: { famille_id: FAMILLE, nom: 'Document A', sorte: 'salarie' },
  modifier_document_echeances: { document_id: DOC, rappel_jours: 45 },
  activer_echeances: { genre: 'document', id: DOC, actif: true },
  creer_materiel: { nom: 'Utilitaire 1', type: 'vehicule' },
  modifier_materiel: { objet_id: OBJET, actif: false },
  marquer_pas_concerne: { personne_id: PERSONNE, document_id: DOC },
  creer_salarie: { nom: 'Salarié A' },
  cocher_sous_traitant: { fournisseur_id: FOURNISSEUR },
  creer_sous_traitant: { nom: 'Entreprise B', siren: '222 222 222' },
};
const depotsDe = (s) => s.donnees.liste('mcp_codes').then((l) => l.filter((d) => d.genre === 'depot_echeance'));

describe('E5-1 les vues', () => {
  test('lister_echeances rend les lignes de l\'écran (même fichier) pour chaque vue, filtres compris', async () => {
    const s = await demarrer();
    for (const vue of ['toutes', 'a-traiter', 'expirees', 'ce-mois-ci', 'sous-traitants', 'entreprise', 'retirees', 'manquantes']) {
      const r = await s.appeler('lister_echeances', { vue });
      assert.equal(r.isError, false, r.texte);
      const attendu = lignesDeVue(vue, { fiches: FICHES.map(ficheRendue), manquants: [] }, MOIS);
      assert.deepEqual(r.r.lignes, attendu, vue);
    }
    assert.deepEqual((await s.appeler('lister_echeances', {})).r.lignes.map((l) => l.id), [FICHE, u(12)]);
    assert.deepEqual((await s.appeler('lister_echeances', { vue: 'ce-mois-ci' })).r.lignes.map((l) => l.id), [FICHE]);
    assert.deepEqual((await s.appeler('lister_echeances', { vue: 'toutes', concerne: 'sous-traitant', periode_du: '2030-01-01' })).r.lignes.map((l) => l.id), [u(11)]);
    const coupe = (await s.appeler('lister_echeances', { vue: 'toutes', par_page: 2 })).r;
    assert.equal(coupe.total, 3);
    assert.equal(coupe.reste, true);
    assert.match(coupe.coupe, /2 lignes sur 3/);
  });
});

describe('E5-2 sans « confirme »', () => {
  test('chaque outil d\'écriture rend un récapitulatif : rien d\'écrit, aucun lien, aucun plafond consommé', async () => {
    const s = await demarrer();
    assert.deepEqual(Object.keys(ARGS).sort(), [...ECRITURES].sort());
    for (const [nom, args] of Object.entries(ARGS)) {
      const r = await s.appeler(nom, args);
      assert.equal(r.isError, false, `${nom} ${r.texte}`);
      assert.equal(r.r.ecrit, false, nom);
      assert.ok(r.r.recapitulatif, `${nom} : récapitulatif`);
    }
    assert.deepEqual(s.base.fonctions(), [], 'aucune écriture validée');
    assert.equal(s.reservations.length, 0);
    assert.equal(s.appelsCrm.length + s.appelsAchats.length, 0);
    assert.equal((await depotsDe(s)).length, 0);
    assert.equal(s.depots.length, 0);
  });

  test('salarié, « pas concerné » et sous-traitants : aucune fonction d\'écriture appelée, même à blanc', async () => {
    const s = await demarrer();
    for (const nom of ['marquer_pas_concerne', 'creer_salarie', 'cocher_sous_traitant', 'creer_sous_traitant']) await s.appeler(nom, ARGS[nom]);
    assert.deepEqual(s.base.sqls.filter((q) => /select public\.echeances_(?!listes_manquent)/.test(q)), []);
  });

  test('l\'ajout annonce le document et la famille qui vont s\'allumer', async () => {
    const eteints = await demarrer();
    const recap = (await eteints.appeler('ajouter_echeance', ARGS.ajouter_echeance)).r;
    assert.deepEqual(recap.seraActive, { document: 'Contrôle', famille: 'Véhicules' });
    assert.doesNotMatch(recap.aFaire, /Contrôle|Véhicules/);
    const allumes = await demarrer({ p: monter({ base: fausseBase({ documentActif: true, familleActive: true }) }) });
    assert.equal((await allumes.appeler('ajouter_echeance', ARGS.ajouter_echeance)).r.seraActive, undefined);
  });

  test('renouveler sans date : la date proposée, aucun appel d\'écriture', async () => {
    const s = await demarrer();
    const r = await s.appeler('renouveler_echeance', { fiche_id: FICHE, confirme: true });
    assert.equal(r.r.ecrit, false);
    assert.equal(r.r.date_proposee, `${Number(MOIS.slice(0, 4)) + 1}-${MOIS.slice(5)}-28`);
    assert.deepEqual(s.base.fonctions(), []);
    assert.equal(s.reservations.length, 0);
  });
});

describe('E5-3 après accord', () => {
  test('la fiche est écrite, « qui » = l\'e-mail du jeton, « par où » = la voie de l\'assistant', async () => {
    const s = await demarrer();
    const r = await s.appeler('ajouter_echeance', { ...ARGS.ajouter_echeance, confirme: true });
    assert.equal(r.r.ecrit, true, r.texte);
    assert.equal(r.r.id, NEUF);
    assert.deepEqual(s.base.fonctions(), ['echeances_ajouter']);
    const poses = JSON.stringify(s.base.reglages);
    assert.ok(poses.includes(QUI) && poses.includes('assistant:claude'), poses);
    assert.equal(s.reservations.length, 1);
  });
});

describe('E5-4 rien ne se supprime', () => {
  test('aucun outil « supprimer » ; retirer puis remettre passent par les gestes de retrait', async () => {
    assert.deepEqual(NOMS.filter((n) => /supprim|effac/.test(n)), []);
    const s = await demarrer();
    for (const nom of ['retirer_echeance', 'remettre_echeance', 'retirer_fichier_echeance', 'remettre_fichier_echeance']) await s.appeler(nom, { ...ARGS[nom], confirme: true });
    assert.deepEqual(s.base.fonctions(), ['echeances_retirer', 'echeances_remettre', 'echeances_retirer_fichier', 'echeances_remettre_fichier']);
  });
});

describe('E5-5 santé et pannes', () => {
  test('une note refusée par la base : la phrase, à l\'ajout, à la correction et au renouvellement', async () => {
    for (const [nom, fonction] of [['ajouter_echeance', 'echeances_ajouter'], ['modifier_echeance', 'echeances_modifier'], ['renouveler_echeance', 'echeances_renouveler']]) {
      const s = await demarrer({ p: monter({ base: fausseBase({ erreur: { fonction, detail: 'note_interdite' } }) }) });
      const r = await s.appeler(nom, { ...ARGS[nom], note: 'x', confirme: true });
      assert.equal(r.isError, true);
      assert.match(r.texte, /Pas de note sur un document de santé/);
      assert.deepEqual(s.base.fonctions(), []);
    }
  });
  test('une panne inconnue : phrase fixe, rien de la base ne sort', async () => {
    const s = await demarrer({ gestes: { executer: async () => { throw new Error('secret de la base'); } } });
    const r = await s.appeler('lire_echeance', { fiche_id: FICHE });
    assert.equal(r.isError, true);
    assert.ok(r.texte.includes(MESSAGE_ECHEANCES_SOUCI));
    assert.doesNotMatch(r.texte, /secret/);
  });
});

describe('E5-6 jetons fixes et voies', () => {
  test('n8n, robots et jetons fixes de tout profil : aucun outil, appel forcé sans effet', async () => {
    const s = await demarrer();
    for (const profil of Object.keys(STATIQUES)) {
      assert.deepEqual(nosOutils(await s.lister(jetonStatique(profil))), [], profil);
      assert.equal((await s.appeler('retirer_echeance', { fiche_id: FICHE, confirme: true }, jetonStatique(profil))).isError, true);
    }
    assert.equal(s.base.sqls.length, 0);
  });
  test('une voie non permise est refusée avant toute lecture ; le lien est fermé à l\'écran', async () => {
    const p = monter();
    await assert.rejects(p.service.executer({ voie: 'n8n', email: QUI, profil: 'complet' }, { action: 'echeances_lien_fichier', fichier_id: FICHIER }), { code: 'voie_refusee' });
    await assert.rejects(p.service.executer({ voie: 'navigateur', email: QUI }, { action: 'echeances_lien_fichier', fichier_id: FICHIER }), { code: 'voie_refusee' });
    await assert.rejects(p.service.executer({ voie: 'assistant', email: QUI, profil: 'complet', aBlanc: true }, { action: 'echeances_lien_fichier', fichier_id: FICHIER }), { code: 'demande_invalide' });
    assert.equal(p.base.sqls.length, 0);
  });
});

describe('E5-7 profil « lecture » (connexion d\'essai)', () => {
  test('outils d\'écriture absents, appel forcé refusé, salarié et sous-traitant compris', async () => {
    const s = await demarrer();
    assert.deepEqual(nosOutils(await s.lister(LECTEUR)), NOMS.filter((n) => !ECRITURES.includes(n)));
    for (const nom of ECRITURES) assert.equal((await s.appeler(nom, { ...ARGS[nom], confirme: true }, LECTEUR)).isError, true, nom);
    assert.deepEqual(s.base.fonctions(), []);
    assert.equal(s.appelsCrm.length + s.appelsAchats.length, 0);
    assert.equal((await s.appeler('lister_echeances', {}, LECTEUR)).isError, false);
  });
  test('chaque geste fermé refuse le profil « lecture » et le module éteint ; aucun autre champ ne passe', async () => {
    const qui = { voie: 'assistant', email: QUI, profil: 'ecriture' };
    const gestes = (g, q) => [() => g.typeSalarie(q), () => g.creerPersonne(q, { nom: 'Salarié A', type: TYPE_SALARIE }), () => g.creerFournisseur(q, { siren: '222222222', nom: 'B' }),
      () => g.cocher(q, { id: FOURNISSEUR, sous_traitant: true }), () => g.exigerFournisseurs(q)];
    const eteint = monter({ modules: ['courrier'] });
    for (const g of gestes(eteint.gestes, qui)) await assert.rejects(g(), { code: 'module_eteint' });
    const p = monter();
    for (const g of gestes(p.gestes, { ...qui, profil: 'lecture' })) await assert.rejects(g(), { code: 'lecture_seule' });
    for (const g of gestes(p.gestes, { ...qui, email: 'inconnu@exemple.test' })) await assert.rejects(g(), { code: 'acces_refuse' });
    assert.equal(eteint.appelsCrm.length + eteint.appelsAchats.length + p.appelsCrm.length + p.appelsAchats.length, 0);
    await p.gestes.creerPersonne(qui, { nom: 'Salarié A', type: TYPE_SALARIE, note: 'x', email: 'a@b.fr' });
    await p.gestes.creerFournisseur(qui, { siren: '222222222', nom: 'B', iban: 'x', essai: true });
    await p.gestes.cocher(qui, { id: FOURNISSEUR, sous_traitant: true, champs: { nom: 'x' }, nom: 'x' });
    assert.deepEqual(p.appelsCrm, [{ action: 'creer_personne', nom: 'Salarié A', etiquettes: [TYPE_SALARIE], confirmer_doublon: false }]);
    assert.deepEqual(p.appelsAchats, [{ action: 'creer_fournisseur', siren: '222222222', nom: 'B' }, { action: 'modifier_fournisseur', id: FOURNISSEUR, champs: { sous_traitant: true } }]);
  });
});

describe('E5 plafonds et compte autorisé (vrais services)', () => {
  const qui = { voie: 'assistant', email: QUI, profil: 'ecriture' };
  /** Les VRAIS répertoire et Achats ; la base ne doit pas être ouverte par une demande refusée. */
  function vrais({ autorise }) {
    const ouvertures = [];
    const commun = { lireConfiguration: async () => ({ espace: 'esp-a' }), ouvrirConnexion: async () => { ouvertures.push(1); throw new Error('ouverte'); }, estCompteAutorise: async () => autorise };
    const p = monter();
    const gestes = creerGestesEcheances({ echeances: p.service, crmsql: creerCrmsqlBase(commun), achats: creerServiceAchatsBase(commun),
      lireReglageModules: async () => ({ etat: 'present', brut: ['echeances'] }), comptesTitulaires: [TITULAIRE] });
    const ecritures = (avant) => [() => gestes.creerPersonne(qui, { nom: 'Salarié A', type: TYPE_SALARIE }, avant), () => gestes.creerFournisseur(qui, { siren: '222222222', nom: 'Entreprise B' }, avant),
      () => gestes.cocher(qui, { id: FOURNISSEUR, sous_traitant: true }, avant)];
    return { ouvertures, ecritures };
  }
  test('compte non autorisé par le répertoire ou les Achats : refus, aucun plafond consommé, base non ouverte', async () => {
    const s = vrais({ autorise: false });
    let consommes = 0;
    for (const ecrit of s.ecritures(async () => { consommes += 1; })) await assert.rejects(ecrit(), { code: 'acces_refuse' });
    assert.equal(consommes, 0);
    assert.equal(s.ouvertures.length, 0);
  });
  test('plafond atteint : le vrai service s\'arrête avant d\'ouvrir la base', async () => {
    const s = vrais({ autorise: true });
    for (const ecrit of s.ecritures(async () => { throw new ErreurLimite('ecritures_heure', 1, 60); })) await assert.rejects(ecrit(), { name: 'ErreurLimite' });
    assert.equal(s.ouvertures.length, 0);
  });
  test('par l\'assistant, avec le vrai limiteur : la seconde écriture de l\'heure est refusée, rien de plus n\'est écrit', async () => {
    const s = await demarrer({ limites: { ecrituresParHeure: 1 } });
    assert.equal((await s.appeler('retirer_echeance', { fiche_id: FICHE, confirme: true })).isError, false);
    const r = await s.appeler('retirer_echeance', { fiche_id: FICHE, confirme: true });
    assert.equal(r.isError, true);
    assert.match(r.texte, /Plafond atteint/);
    assert.deepEqual(s.base.fonctions(), ['echeances_retirer']);
  });
});

describe('E5 salariés', () => {
  test('le champ « Dossier » ne sort par aucune réponse', async () => {
    const s = await demarrer();
    for (const r of [await s.appeler('lister_salaries_echeances', {}), await s.appeler('lire_dossier_salarie', { personne_id: PERSONNE })]) {
      assert.equal(r.isError, false, r.texte);
      assert.doesNotMatch(r.texte, /"dossier"|dossier-inventé/);
    }
  });

  test('creer_salarie : le nom et le type seuls ; un salarié qui ressemble arrête tout ; un homonyme du répertoire est montré', async () => {
    const s = await demarrer();
    const r = await s.appeler('creer_salarie', { nom: 'Salarié A', confirme: true });
    assert.equal(r.r.personne_id, NEUF, r.texte);
    assert.deepEqual(s.appelsCrm, [{ action: 'chercher_fiches', etiquette_code: 'salarie', limite: 1 }, { action: 'creer_personne', nom: 'Salarié A', etiquettes: [TYPE_SALARIE], confirmer_doublon: false }]);
    assert.equal(s.reservations.length, 1);
    assert.equal((await s.appeler('creer_salarie', { nom: 'Salarié A', note: 'x', confirme: true })).isError, true);
    const existe = await demarrer({ p: monter({ base: fausseBase({ salaries: [{ id: PERSONNE, nom: 'Salarié A', detail: null }] }) }) });
    const e = await existe.appeler('creer_salarie', { nom: 'Salarié A', confirme: true });
    assert.equal(e.r.ecrit, false);
    assert.equal(e.r.existants[0].id, PERSONNE);
    assert.equal(existe.appelsCrm.length, 0);
    const homonyme = await demarrer({ p: monter({ crmsqlErreur: new ErreurCrmsqlBase('doublon_nom', 'Une fiche porte déjà ce nom : c\'est peut-être la même.', { fiche_existante: { id: PERSONNE, nom: 'Salarié A' } }) }) });
    const h = await homonyme.appeler('creer_salarie', { nom: 'Salarié A', confirme: true });
    assert.equal(h.r.ecrit, false);
    assert.equal(h.r.existants[0].id, PERSONNE);
  });
});

describe('E5-8 sous-traitants', () => {
  test('un fournisseur existant (nom ou SIREN) est proposé : aucune seconde fiche, même avec creer_quand_meme pour le même SIREN', async () => {
    const s = await demarrer();
    for (const args of [{ nom: 'Sous-traitant A', siren: '222222222' }, { nom: 'Autre nom', siren: '111111111 00012', creer_quand_meme: true }]) {
      const r = await s.appeler('creer_sous_traitant', { ...args, confirme: true });
      assert.equal(r.r.ecrit, false, r.texte);
      assert.equal(r.r.existants[0].id, FOURNISSEUR);
    }
    assert.equal(s.appelsAchats.length, 0);
    assert.equal((await s.appeler('creer_sous_traitant', { nom: 'Entreprise B', confirme: true })).isError, true, 'sans SIREN');
  });
  test('neuf : créé puis coché ; cocher et lister', async () => {
    const s = await demarrer();
    const r = await s.appeler('creer_sous_traitant', { nom: 'Entreprise B', siren: '222 222 222', confirme: true });
    assert.equal(r.r.sous_traitant, true, r.texte);
    assert.deepEqual(s.appelsAchats.map((d) => d.action), ['creer_fournisseur', 'modifier_fournisseur']);
    await s.appeler('cocher_sous_traitant', { fournisseur_id: FOURNISSEUR, confirme: true });
    assert.deepEqual(s.appelsAchats[2], { action: 'modifier_fournisseur', id: FOURNISSEUR, champs: { sous_traitant: true } });
    assert.equal((await s.appeler('lister_sous_traitants', {})).r.echeances.total, 1);
  });
  test('lister_sous_traitants cherché par SIREN : les échéances du fournisseur trouvé sont rendues', async () => {
    const s = await demarrer({ p: monter({ base: fausseBase({ fournisseurs: [{ id: FOURNISSEUR, nom: 'Sous-traitant A', detail: '111111111', sous_traitant: true }] }) }) });
    const r = await s.appeler('lister_sous_traitants', { recherche: '111111111' });
    assert.equal(r.r.sous_traitants.total, 1, r.texte);
    assert.equal(r.r.echeances.total, 1, 'un fournisseur trouvé sans ses échéances ferait croire qu\'il n\'en a aucune');
  });
  test('lister_sous_traitants : la liste coupée par le serveur est dite, comme dans lister_echeances', async () => {
    const fiches = Array.from({ length: MAX_FICHES + 1 }, (_, i) => etat({ id: u(1000 + i) }));
    const s = await demarrer({ p: monter({ base: fausseBase({ fiches }) }) });
    assert.ok((await s.appeler('lister_echeances', {})).r.tronque);
    const r = await s.appeler('lister_sous_traitants', {});
    assert.ok(r.r.tronque, 'coupure silencieuse');
  });
  test('Achats réservés au titulaire : les deux outils absents et refusés pour un autre', async () => {
    const ecran = { modules: ['echeances', 'achatsfactures'], modules_jerome_seul: ['achatsfactures'], comptes_jerome_seul: [TITULAIRE] };
    const s = await demarrer({ ecran, p: monter({ modules: ecran.modules, reserves: ecran.modules_jerome_seul }) });
    const liste = nosOutils(await s.lister(BUREAU));
    assert.deepEqual(NOMS.filter((n) => !liste.includes(n)), ['cocher_sous_traitant', 'creer_sous_traitant']);
    assert.equal((await s.appeler('creer_sous_traitant', { ...ARGS.creer_sous_traitant, confirme: true })).isError, true);
    await assert.rejects(s.gestes.exigerFournisseurs({ voie: 'assistant', email: QUI, profil: 'complet' }), { code: 'achats_reserves' });
    assert.deepEqual(nosOutils(await s.lister(CHEF)), NOMS);
    assert.equal(s.appelsAchats.length, 0);
  });
});

describe('E5-9 module et plateforme', () => {
  test('éteint, réservé à un autre, ou champ « modules » absent : aucun outil', async () => {
    for (const ecran of [{ modules: [] }, { modules: ['courrier'] }, {}, { modules: ['echeances'], modules_jerome_seul: ['echeances'], comptes_jerome_seul: [TITULAIRE] }]) {
      const s = await demarrer({ ecran });
      assert.deepEqual(nosOutils(await s.lister(BUREAU)), [], JSON.stringify(ecran));
      assert.equal((await s.appeler('lister_echeances', {})).isError, true);
    }
    const absent = await demarrer({ ecran: {} });
    const reference = JSON.parse(readFileSync(new URL('./fixtures/tools-list-complet.json', import.meta.url), 'utf8')).map((t) => t.name);
    assert.deepEqual(await absent.lister(BUREAU), reference);
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsEcheances: OUTILS_ECHEANCES, reglage: { etat: 'present', brut: ['echeances'] } }).some((o) => NOMS.includes(o.nom)), false);
  });
  test('E5-12 le dossier mcp/ n\'importe rien de base/ ; les clients de la plateforme n\'ont aucun outil', () => {
    const code = readFileSync(new URL('../functions/src/mcp/outils/echeances.js', import.meta.url), 'utf8');
    assert.doesNotMatch(code, /from '[^']*base\//);
    assert.doesNotMatch(readFileSync(new URL('../functions/src/clients/gestionnaire.js', import.meta.url), 'utf8'), /echeances/i);
    assert.match(readFileSync(new URL('../scripts/preparer-fonctions.js', import.meta.url), 'utf8'), /copyFileSync\(join\(destination, 'echeances-regles\.js'\), join\(destinationServeur, 'partage', 'echeances-regles\.js'\)\);/);
  });
});

describe('E5-10 le lien d\'un fichier', () => {
  test('10 minutes, ce fichier seul, la ligne d\'ouverture validée ; la description dit que le lien suffit', async () => {
    const s = await demarrer();
    const r = await s.appeler('obtenir_fichier_echeance', { fichier_id: FICHIER });
    assert.equal(r.isError, false, r.texte);
    const url = new URL(r.r.lien);
    assert.equal(url.origin, 'https://porte.exemple.test');
    assert.equal(url.pathname, `/storage/v1/object/sign/echeances/${FICHE}/abc.pdf`);
    const t = Math.floor(MAINTENANT.getTime() / 1000);
    const jeton = url.searchParams.get('token');
    assert.equal(Number(jeton.split('.')[0]), t + 600);
    assert.equal(jetonLienValide(CLE, `echeances/${FICHE}/abc.pdf`, jeton, t), true);
    assert.equal(jetonLienValide(CLE, `echeances/${FICHE}/autre.pdf`, jeton, t), false);
    assert.deepEqual(s.base.fonctions(), ['echeances_noter_ouverture']);
    assert.match(OUTILS_ECHEANCES.find((o) => o.nom === 'obtenir_fichier_echeance').description, /quiconque a ce lien/);
  });
  test('la trace échoue : aucun lien', async () => {
    const s = await demarrer({ p: monter({ base: fausseBase({ erreur: { fonction: 'echeances_noter_ouverture', code: 'XX000' } }) }) });
    const r = await s.appeler('obtenir_fichier_echeance', { fichier_id: FICHIER });
    assert.equal(r.isError, true);
    assert.doesNotMatch(r.texte, /token|secret de la base/);
    assert.match(r.texte, /réessaie dans un instant/);
  });
  test('un fichier retiré : aucun lien, et la trace est annulée', async () => {
    const s = await demarrer({ p: monter({ base: fausseBase({ fichierRetire: true }) }) });
    const r = await s.appeler('obtenir_fichier_echeance', { fichier_id: FICHIER });
    assert.equal(r.isError, true);
    assert.doesNotMatch(r.texte, /token/);
    assert.deepEqual(s.base.fonctions(), []);
  });
  test('jamais annoncé « lecture seule » ni idempotent, mais ouvert au profil « lecture »', () => {
    const o = OUTILS_ECHEANCES.find((x) => x.nom === 'obtenir_fichier_echeance');
    assert.deepEqual(annotationsDe(o), { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    assert.doesNotMatch(o.description, /Lecture seule/);
    assert.ok(o.profils.includes('lecture'));
    assert.equal(annotationsDe(OUTILS_ECHEANCES.find((x) => x.nom === 'lire_echeance')).readOnlyHint, true);
  });
});

describe('E5-11 le lien de dépôt', () => {
  async function depot(s, { branche = true } = {}) {
    const journal = [];
    const gestionnaire = creerGestionnaireDepot({ donnees: () => s.donnees, stockage: null, journal: (e) => journal.push(e), maintenant: () => MAINTENANT.getTime(),
      ...(branche ? { deposerEcheance: (d) => s.gestes.deposer(d) } : {}) });
    const serveur = createServer((req, res) => {
      const m = [];
      req.on('data', (x) => m.push(x));
      req.on('end', () => { req.rawBody = Buffer.concat(m); gestionnaire(req, res); });
    });
    await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
    arrets.push(() => new Promise((ok) => serveur.close(ok)));
    const r = await s.appeler('demander_lien_depot_echeance', { fiche_id: FICHE, confirme: true });
    assert.equal(r.isError, false, r.texte);
    const adresse = `http://127.0.0.1:${serveur.address().port}${new URL(r.r.lien).pathname}`;
    const envoyer = async (octets) => { const x = await fetch(`${adresse}?nom=${encodeURIComponent('Salarié A.pdf')}`, { method: 'PUT', body: octets }); return { statut: x.status, corps: await x.json() }; };
    return { adresse, envoyer, journal };
  }

  test('page avec la mise en garde ; fichier refusé : lien rendu ; bon PDF : joint une seule fois, rien de saisi au journal', async () => {
    const s = await demarrer();
    const d = await depot(s);
    assert.ok(PHRASE_MEDICALE.length && (await (await fetch(d.adresse)).text()).includes('Ne dépose jamais un document médical'));
    assert.equal((await d.envoyer(Buffer.from('pas un pdf'))).statut, 400);
    const ok = await d.envoyer(PDF);
    assert.equal(ok.statut, 200, JSON.stringify(ok.corps));
    assert.equal((await d.envoyer(PDF)).statut, 404, 'usage unique');
    assert.deepEqual(s.base.fonctions(), ['echeances_ajouter_fichier']);
    assert.equal(s.depots.length, 1);
    assert.doesNotMatch(JSON.stringify(d.journal), /Salarié|exemple\.test|echeances\//);
    assert.equal(s.donnees && (await depotsDe(s)).length, 0);
  });

  test('module éteint après la remise du lien : rien n\'est joint', async () => {
    const s = await demarrer();
    const d = await depot(s);
    s.eteindre();
    const r = await d.envoyer(PDF);
    assert.equal(r.corps.ok, false, JSON.stringify(r.corps));
    assert.ok(r.statut >= 400);
    assert.deepEqual(s.base.fonctions(), []);
    assert.equal(s.depots.length, 0);
  });

  test('serveur sans le service (plateforme) : « plus valable », le lien n\'est pas consommé', async () => {
    const s = await demarrer();
    const d = await depot(s, { branche: false });
    assert.equal((await fetch(d.adresse)).status, 404);
    assert.equal((await d.envoyer(PDF)).statut, 404);
    assert.equal((await depotsDe(s)).length, 1);
  });
});
