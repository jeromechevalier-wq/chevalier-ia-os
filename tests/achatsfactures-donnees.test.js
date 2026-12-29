// Module Achats « Factures » (25/11/2026, PR 8a) : couche de données avec un FAUX réseau (aucun appel réel) et verrous statiques du module.
// La couche lit avec le client de la base (colonnes nommées, tri obligatoire) et n'écrit que par les actions métier ; ces tests le verrouillent.
// Remplace les tests « repli avant la migration 011 » et « arrêt des tranches » de l'appli d'origine, sans objet ici : le client de la base fait lui-même le découpage en pages et dit `tronque`.
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, espion } from './_expect-achatsfactures.js';
import { PREFIXE_SIRET_EXCEPTION, saisieSansNumero } from '../js/modules/achatsfactures/controles.js';
import { valeursDeFiltre, filtrer, CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import {
  creerDonnees, fusionnerExtractions, rattacher, COLONNES_FACTURES, COLONNES_ANALYSES, COLONNES_CHANTIERS, COLONNES_AGENCES, COLONNES_LIGNES, PAQUET_LIGNES, TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, TABLE_LIGNES, TABLE_FICHES_FOURNISSEURS, COLONNES_FICHES_FOURNISSEURS, ficheDeFacture,
} from '../js/modules/achatsfactures/donnees.js';

/** Faux client : `reponses` donne, par table (et « analyses » pour la 2e lecture des factures), ce que `lire` rend ; tout est noté dans `appels`. */
function fauxClient(reponses = {}) {
  const appels = [];
  const lire = async (table, opts) => {
    appels.push({ table, ...opts });
    const cle = table === TABLE_FACTURES && opts.colonnes === COLONNES_ANALYSES ? 'analyses' : table;
    const r = reponses[cle];
    if (r instanceof Error) throw r;
    if (typeof r === 'function') return r(opts);
    return r ?? { lignes: [], tronque: false, message: '' };
  };
  const rpc = [];
  const appeler = async (nom, args) => { rpc.push([nom, args]); const r = reponses[`rpc:${nom}`]; if (r instanceof Error) throw r; return r; };
  return { client: { lire, appeler }, appels, rpc };
}
const ok = (lignes, extra = {}) => ({ lignes, tronque: false, message: '', ...extra });
const fact = (o = {}) => ({ id: 'f1', fournisseur: 'Point Q', statut: 'acceptee', chantier_id: null, etablissement_id: null, ...o });
const erreur = (code) => Object.assign(new Error('lecture'), { code });
const resultat = (promesse) => promesse.then(() => 'ok', (e) => e.code);

describe('lecture de la liste', () => {
  test('les saisies sans PDF sont lues pour la liste, jamais pour le seul ordre du navigateur (mêmes factures, même ordre)', async () => {
    const reponses = () => ({ factures: ok([fact({ id: 'f1', statut: 'a_valider', fichier_path: 'a.pdf', extraction_erreur: 'illisible' }), fact({ id: 'f2', statut: 'a_valider', fichier_path: null })]) });
    const lues = async (options) => {
      const { client, appels } = fauxClient(reponses());
      const r = await creerDonnees({ client, actions: {} }).chargerFactures(options);
      return { ids: r.liste.map((f) => f.id), saisies: appels.filter((a) => a.table === 'v_factures_a_reclamer').length };
    };
    expect(await lues()).toEqual({ ids: ['f1', 'f2'], saisies: 2 });
    expect(await lues({ ordreSeul: true })).toEqual({ ids: ['f1', 'f2'], saisies: 0 });
  });
  test('lit les factures, les chantiers et les agences par colonnes nommées, avec un tri, puis rattache le nom du chantier et le SIRET de l’agence', async () => {
    const { client, appels } = fauxClient({
      factures: ok([fact({ id: 'f1', chantier_id: 'c1', etablissement_id: 'e1' }), fact({ id: 'f2' })]),
      chantiers: ok([{ id: 'c1', nom: 'Villa' }]),
      etablissements_fournisseur: ok([{ id: 'e1', siret: '50000000500008' }]),
    });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    expect(r.complete).toBe(true); expect(r.analysesLues).toBe(true)
    expect(r.liste.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(r.liste[0].chantiers).toEqual({ nom: 'Villa' }); expect(r.liste[0].etablissements_fournisseur).toEqual({ siret: '50000000500008' })
    expect(r.liste[1].chantiers).toBeNull(); expect(r.liste[1].extraction).toBeNull()
    // 20/12/2026 : l'avancement (vue 204 depuis le 25/12/2026) est lu en même temps que les factures ; les factures restent la première lecture de table.
    const lectureFactures = appels.find((a) => a.table === TABLE_FACTURES);
    expect(lectureFactures.colonnes).toEqual(COLONNES_FACTURES); expect(lectureFactures.tri).toBeTruthy()
    expect(COLONNES_FACTURES).not.toContain('extraction'); expect(COLONNES_FACTURES).not.toContain('texte_brut')
    expect(appels.filter((a) => a.table === 'v_bl_factures_avancement')).toHaveLength(1) // 222 : la colonne « BL »
    expect(appels.map((a) => a.table).filter((t) => t !== 'v_factures_avancement_etape' && t !== 'v_bl_factures_avancement')).toEqual([TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, TABLE_FICHES_FOURNISSEURS, 'fournisseurs', 'articles_fournisseur', 'v_factures_test', 'v_corrections_facture', TABLE_FACTURES]) // 062 : le dictionnaire des noms courts (lecture tolérante) ; A64 : la vue des factures de test (036) ; M16 : les SIREN saisis à la main (lecture tolérante)
    expect(appels.every((a) => Array.isArray(a.tri) && a.tri.length > 0)).toBe(true)
    expect(appels.find((a) => a.table === TABLE_CHANTIERS).colonnes).toEqual(COLONNES_CHANTIERS); expect(appels.find((a) => a.table === TABLE_AGENCES).colonnes).toEqual(COLONNES_AGENCES)
    expect(appels.filter((a) => a.table === 'v_factures_avancement_etape')).toHaveLength(1)
    expect(appels.filter((a) => a.table === 'v_factures_avancement')).toHaveLength(0) // une seule lecture de l'avancement
  })
  test('avancement (vue 135) : LA règle du chiffre du menu ; vue absente ou fermée (404, 403) : repli sans erreur ; panne ou lecture coupée : la liste reste ouverte, « – ⓘ » (raison panne)', async () => {
    for (const codeServeur of ['relation_inconnue', 'lecture_refusee']) {
      const refus = Object.assign(new Error('refus'), { codeServeur });
      const { client } = fauxClient({ factures: ok([fact()]), v_factures_avancement_etape: refus, v_factures_avancement: refus });
      const r = await creerDonnees({ client, actions: {} }).chargerFactures();
      expect(r.avancementLu).toBe(false); expect(r.avancementEnPanne).toBe(false); expect(r.liste.map((f) => f.id)).toEqual(['f1']); expect(r.liste[0].avancement).toBeUndefined()
    }
    // Décision du 21/12/2026 : « la liste reste ouverte ».
    const panne = fauxClient({ factures: ok([fact({ id: 'f1' }), fact({ id: 'f2', statut: 'refusee' })]), v_factures_avancement_etape: Object.assign(new Error('délai'), { code: 'refus', codeServeur: 'delai_depasse' }) });
    const coupee = fauxClient({ factures: ok([fact()]), v_factures_avancement_etape: ok([], { tronque: true }) });
    for (const { client } of [panne, coupee]) {
      const r = await creerDonnees({ client, actions: {} }).chargerFactures();
      expect(r.avancementEnPanne).toBe(true); expect(r.avancementLu).toBe(false); expect(r.liste.length > 0).toBe(true)
      expect(r.liste[0].avancement.chantiers).toEqual({ pct: null, complet: false, raison: 'panne' }); expect(r.liste[0].avancement.categories).toEqual({ pct: null, complet: false, raison: 'panne' })
      expect(r.liste[0].avancement.etape).toEqual({ pct: null, complet: false, raison: 'panne' })
    }
    // Base sans 204 : les sommes de 135, sans clé `etape` (la colonne « Chantier » dit « pas encore disponible »).
    const sans204 = fauxClient({ factures: ok([fact()]), v_factures_avancement_etape: Object.assign(new Error('absente'), { statut: 404 }), v_factures_avancement: ok([{ facture_id: 'f1' }]) });
    const r = await creerDonnees({ client: sans204.client, actions: {} }).chargerFactures();
    expect(r.avancementLu).toBe(true); expect(r.liste[0].avancement.etape).toBeUndefined(); expect(r.liste[0].avancement.bl.raison).toBe('bons')
  })
  test('les analyses ne sont lues que pour les factures à valider, et rangées par identifiant', async () => {
    const { client, appels } = fauxClient({
      factures: ok([fact({ id: 'a', statut: 'a_valider' }), fact({ id: 'b' })]),
      analyses: ok([{ id: 'a', extraction: { numero: 'X' } }]),
    });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    const lecture = appels[appels.length - 1];
    expect(lecture.colonnes).toEqual(COLONNES_ANALYSES); expect(lecture.filtres).toEqual([['statut', 'eq', 'a_valider']])
    expect(r.liste[0].extraction.numero).toBe('X'); expect(r.liste[1].extraction).toBeNull()
  })
  test('lecture des analyses en échec ou incomplète : la liste reste, sans analyses, avec analysesLues faux', async () => {
    for (const analyses of [new Error('boum'), ok([], { tronque: true })]) {
      const { client } = fauxClient({ factures: ok([fact({ id: 'a', statut: 'a_valider' })]), analyses });
      const r = await creerDonnees({ client, actions: {} }).chargerFactures();
      expect(r.analysesLues).toBe(false); expect(r.liste).toHaveLength(1); expect(r.liste[0].extraction).toBeNull(); expect(r.complete).toBe(true)
    }
  })
  test('lecture tronquée : liste dite incomplète, avec le message du client', async () => {
    const { client } = fauxClient({ factures: ok([fact()], { tronque: true, message: 'Liste coupée à 20 000 lignes.' }) });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    expect(r.complete).toBe(false); expect(r.message).toContain('coupée')
  })
  test('lecture des factures ou des chantiers impossible : l’erreur est relancée (jamais une liste vide à tort)', async () => {
    expect(await resultat(creerDonnees({ client: fauxClient({ factures: erreur('x') }).client, actions: {} }).chargerFactures())).toBe('x')
    expect(await resultat(creerDonnees({ client: fauxClient({ factures: ok([fact()]), chantiers: erreur('y') }).client, actions: {} }).chargerFactures())).toBe('y')
  })
  test('les agences illisibles ne bloquent pas la liste (seulement les étoiles des fournisseurs)', async () => {
    const { client } = fauxClient({ factures: ok([fact({ etablissement_id: 'e1' })]), etablissements_fournisseur: new Error('refus') });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    expect(r.liste).toHaveLength(1); expect(r.liste[0].etablissements_fournisseur).toBeNull()
  })
  test('rattacher et fusionnerExtractions : fonctions pures', () => {
    expect(rattacher([fact({ chantier_id: 'zz' })], [], [])[0].chantiers).toBeNull()
    expect(fusionnerExtractions([{ id: 'a', extraction: null }, { id: 'b', extraction: null }], { a: { n: 1 } })[0].extraction).toEqual({ n: 1 })
    expect(fusionnerExtractions([{ id: 'b', extraction: null }], { a: { n: 1 } })[0].extraction).toBeNull()
  })
})

describe('nombre de lignes par facture à valider', () => {
  test('par paquets d’identifiants, pour les factures à valider seulement', async () => {
    const liste = [...Array.from({ length: PAQUET_LIGNES + 5 }, (_, i) => fact({ id: `a${i}`, statut: 'a_valider' })), fact({ id: 'dec', statut: 'acceptee' })];
    // Le faux réseau rend deux lignes pour la première facture de chaque paquet.
    const { client, appels } = fauxClient({ lignes_facture: (o) => { const id = o.filtres[0][2][0]; return ok([{ facture_id: id, position: 1 }, { facture_id: id, position: 2 }]); } });
    const n = await creerDonnees({ client, actions: {} }).chargerNombreLignes(liste);
    expect(appels).toHaveLength(2)
    expect(appels[0].table).toBe(TABLE_LIGNES); expect(appels[0].colonnes).toEqual(COLONNES_LIGNES); expect(appels[0].filtres[0].slice(0, 2)).toEqual(['facture_id', 'in'])
    expect(appels[0].filtres[0][2]).toHaveLength(PAQUET_LIGNES); expect(appels[1].filtres[0][2]).toHaveLength(5)
    expect(n.a0).toBe(2); expect(n[`a${PAQUET_LIGNES}`]).toBe(2); expect(n.dec).toBeUndefined()
  })
  test('lecture en échec ou incomplète : null (la pastille écarte le contrôle « Lignes »)', async () => {
    const liste = [fact({ id: 'a', statut: 'a_valider' })];
    expect(await creerDonnees({ client: fauxClient({ lignes_facture: new Error('x') }).client, actions: {} }).chargerNombreLignes(liste)).toBeNull()
    expect(await creerDonnees({ client: fauxClient({ lignes_facture: ok([], { tronque: true }) }).client, actions: {} }).chargerNombreLignes(liste)).toBeNull()
  })
  test('aucune facture à valider : aucune lecture', async () => {
    const { client, appels } = fauxClient();
    expect(await creerDonnees({ client, actions: {} }).chargerNombreLignes([fact()])).toEqual({})
    expect(appels).toHaveLength(0)
  })
})

describe('Plus d’IBAN confirmés ; favoris et actions', () => {
  test('12/12/2026 : plus aucune lecture d’IBAN confirmé, saisi ou faux ; l’IBAN d’une facture se lit avec la facture (colonne iban_normalise)', async () => {
    const d = creerDonnees({ client: fauxClient({}).client, actions: {} });
    for (const nom of ['chargerIbansConfirmes', 'chargerIbansFaux', 'chargerIbansSaisis']) expect(d[nom]).toBeUndefined();
    expect(COLONNES_FACTURES.includes('iban_normalise')).toBe(true);
    const source = readFileSync(new URL('../js/modules/achatsfactures/donnees.js', import.meta.url), 'utf8');
    expect(/ibans_confirmes|ibans_faux|ibans_saisis|TABLE_IBANS|COLONNES_IBANS/.test(source)).toBe(false);
  })
  test('favoris : lister_favoris_os (chantier et entreprise seulement) et basculer_favori_os (genre et clé tels quels, renvoie l’état après)', async () => {
    const { client, rpc } = fauxClient({
      'rpc:lister_favoris_os': [{ genre: 'entreprise', cle: '500000021' }, { genre: 'chantier', cle: 'abc' }, { genre: 'agence', cle: '5000000210001' }, { genre: 'autre', cle: 'x' }, { genre: 'entreprise', cle: 5 }],
      'rpc:basculer_favori_os': true,
    });
    const d = creerDonnees({ client, actions: {} });
    expect(await d.chargerFavoris()).toEqual([{ genre: 'entreprise', cle: '500000021' }, { genre: 'chantier', cle: 'abc' }])
    expect(await d.basculerFavori('entreprise', '500000021')).toBe(true)
    expect(rpc).toEqual([['lister_favoris_os', {}], ['basculer_favori_os', { p_genre: 'entreprise', p_cle: '500000021' }]])
    const retire = creerDonnees({ client: fauxClient({ 'rpc:basculer_favori_os': false }).client, actions: {} });
    expect(await retire.basculerFavori('chantier', 'abc')).toBe(false)
  })
  test('plus d’archivage : le client des données n’a ni archiver ni desarchiver (18/12/2026)', () => {
    const d = creerDonnees({ client: fauxClient().client, actions: {} });
    expect('archiver' in d).toBe(false); expect('desarchiver' in d).toBe(false)
  })
})

// ---------------------------------------------------------------- verrous du module (dépôt public, aucune écriture hors des actions métier)
const DOSSIER = new URL('../js/modules/achatsfactures/', import.meta.url);
const fichiers = readdirSync(DOSSIER).filter((f) => f.endsWith('.js'));
const code = Object.fromEntries(fichiers.map((f) => [f, readFileSync(new URL(f, DOSSIER), 'utf8')]));
const css = readFileSync(new URL('../css/achatsfactures.css', import.meta.url), 'utf8');
const sansCommentaires = (t) => t.replace(/^\s*\/\/.*$/gm, '');

describe('verrous du module', () => {
  test('le module a ses fichiers (logique, contrôles, pastilles, favoris, données, export, composants, écran, index)', () => {
    for (const f of ['logique', 'controles', 'pastilles', 'favoris', 'donnees', 'export-csv', 'export', 'composants', 'ecran', 'index']) expect(fichiers).toContain(`${f}.js`)
  })
  test('aucun appel réseau écrit dans le module (même en commentaire) et aucune adresse https', () => {
    for (const [nom, texte] of Object.entries(code)) {
      expect(/\bfetch\s*\(/.test(texte) ? `${nom} : fetch` : '').toBe('')
      expect(/XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(texte) ? `${nom} : réseau` : '').toBe('')
      expect(/https?:\/\//.test(texte) ? `${nom} : adresse` : '').toBe('')
    }
  })
  test('aucun mot interdit dans le code et le texte visible (noms de personnes ou d’outils)', () => {
    for (const [nom, texte] of Object.entries(code)) expect(/Jérôme|Chevalier|Charles|Claude Code/.test(texte) ? `${nom} : mot interdit` : '').toBe('')
  })
  test('aucun numéro d’entreprise (SIREN de 9 chiffres, SIRET de 14 chiffres) ni IBAN écrit en dur dans le module : l’identité de l’espace vient toujours de l’appelant', () => {
    for (const [nom, texte] of Object.entries(code)) {
      expect(/(?<![\d.])\d{9}(?![\d])|(?<![\d.])\d{14}(?![\d])/.test(texte.replaceAll(PREFIXE_SIRET_EXCEPTION, '')) ? `${nom} : numéro en dur` : '').toBe('')
      expect(/\bFR\d{2}\s?\d{4}/.test(texte) ? `${nom} : IBAN en dur` : '').toBe('')
    }
  })
  test('le module n’importe que la coque, son dossier, le code commun des Achats et la barre commune des listes', () => {
    for (const [nom, texte] of Object.entries(code)) {
      for (const m of texte.matchAll(/from '([^']+)'/g)) {
        const chemin = m[1];
        // A10 (22/12/2026) : + le composant partagé de l'étoile IA (js/modules/regles/), commun à toutes les règles de métier.
        const permis = chemin.startsWith('./') || chemin.startsWith('../../os/') || chemin.startsWith('../achatscommun/') || chemin === '../crm/barre-liste.js' || chemin === '../crm/recherche-texte.js' || chemin.startsWith('../regles/');
        // la comparaison commune des recherches (22/12/2026), fichier pur sans import.
        expect(permis ? '' : `${nom} importe ${chemin}`).toBe('')
      }
    }
  })
  test('les écritures passent seulement par les actions métier : aucune écriture directe, aucun appel de la base hors du fichier des données et de l’écran', () => {
    // Fichiers des données : donnees.js (liste), donnees-examiner.js (page Examiner), donnees-appli.js (application Factures, 27/11/2026), affectation-donnees.js (étape « Chantiers », AF3b, 16/12/2026), bl-donnees.js (étape « Bons de livraison », 23/12/2026), comptes-donnees.js (étape « Comptes », 23/12/2026), categories-donnees.js (mémoire des catégories, 24/12/2026). Aucun écran n'appelle une action lui-même.
    for (const [nom, texte] of Object.entries(code)) {
      expect(/\.(insert|update|delete|upsert)\s*\(/.test(sansCommentaires(texte)) ? `${nom} : écriture directe` : '').toBe('')
      if (nom !== 'donnees.js' && nom !== 'donnees-examiner.js' && nom !== 'donnees-appli.js' && nom !== 'affectation-donnees.js' && nom !== 'bl-donnees.js' && nom !== 'comptes-donnees.js' && nom !== 'categories-donnees.js') expect(/appelerActionMetier|\.appeler\(/.test(sansCommentaires(texte)) ? `${nom} : appel hors des données` : '').toBe('')
    }
  })
  test('la feuille de style n’a aucune couleur écrite en dur', () => {
    expect(/#[0-9a-fA-F]{3,8}\b/.test(css)).toBe(false)
    expect(/rgba?\(/.test(css)).toBe(false)
  })
  test('l’export CSV ne contient jamais de coordonnées bancaires', () => {
    expect(/iban/i.test(sansCommentaires(code['export-csv.js']))).toBe(false)
  })
  test('« Examiner » ouvre la page de la facture (étape 8b) et la création d’une facture est dans « + Nouveau », pas dans la barre', () => {
    expect(code['ecran.js']).toContain('achatsfactures/examiner/')
    expect(code['ecran.js']).not.toContain('ajouter-facture')
    expect(code['index.js']).toContain('ouvrirAjoutFacture')
    expect(sansCommentaires(code['ecran.js'])).not.toContain('Examiner (bientôt disponible)')
  })
})

// A38 (29/11/2026) : le filtre « Fournisseur » se regroupe par fiche fournisseur. Affichage et filtrage seulement : aucune écriture.
describe('A38-4 filtre « Fournisseur » par fiche fournisseur', () => {
  const FICHES = [{ id: 'fo1', siren: '500000005', nom: 'Béton X' }, { id: 'fo2', siren: '600000004', nom: 'Autre Fiche' }];
  const AGENCES = [{ id: 'e1', siret: '50000000500008', fournisseur_id: 'fo1' }, { id: 'e9', siret: null, fournisseur_id: 'fo2' }];
  test('A38-4 deux orthographes du même fournisseur (même SIREN, ou même fiche par l’agence) donnent UNE seule ligne, et cocher cette ligne montre les factures des deux orthographes', async () => {
    const { client, appels } = fauxClient({
      factures: ok([
        fact({ id: 'f1', fournisseur: 'BÉTON X', fournisseur_siren: '500000005' }),
        fact({ id: 'f2', fournisseur: 'Béton X SAS', fournisseur_siren: '500000005' }),
        fact({ id: 'f3', fournisseur: 'Beton-X', fournisseur_siren: null, etablissement_id: 'e1' }),
        fact({ id: 'f4', fournisseur: 'Sans Fiche SARL', fournisseur_siren: '999999999' }),
      ]),
      etablissements_fournisseur: ok(AGENCES),
      fournisseurs: ok(FICHES),
    });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    const lecture = appels.find((a) => a.table === TABLE_FICHES_FOURNISSEURS);
    expect(lecture.colonnes).toEqual(COLONNES_FICHES_FOURNISSEURS); expect(lecture.tri).toBeTruthy()
    expect(valeursDeFiltre(r.liste).fournisseurs).toEqual(['Béton X', 'Sans Fiche SARL'])
    expect(filtrer(r.liste, { ...CRITERES_VIDES, fournisseurs: ['Béton X'] }).map((f) => f.id)).toEqual(['f1', 'f2', 'f3'])
    // Rien n'est modifié : le nom lu sur chaque facture reste celui de la facture.
    expect(r.liste.map((f) => f.fournisseur)).toEqual(['BÉTON X', 'Béton X SAS', 'Beton-X', 'Sans Fiche SARL'])
  })
  test('A38-4 une facture sans fiche garde le nom lu sur la facture ; fiches illisibles = comportement d’avant', async () => {
    expect(ficheDeFacture(fact({ fournisseur_siren: '123456789' }), FICHES, AGENCES)).toBeNull()
    expect(ficheDeFacture(fact({ etablissement_id: 'e9' }), FICHES, AGENCES)).toEqual({ id: 'fo2', nom: 'Autre Fiche' })
    const { client } = fauxClient({ factures: ok([fact({ id: 'f1', fournisseur: 'BÉTON X', fournisseur_siren: '500000005' })]), fournisseurs: new Error('refus') });
    const r = await creerDonnees({ client, actions: {} }).chargerFactures();
    expect(r.liste[0].fiche_fournisseur).toBeNull()
    expect(valeursDeFiltre(r.liste).fournisseurs).toEqual(['BÉTON X'])
  })
})

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : T-PLAN (V3), le plan de lectures de la page d'une facture dit vrai.
// Un faux client en mémoire note chaque lecture. On rejoue EXACTEMENT ce que lance `lirePage` d'examiner.js (mêmes fonctions de données, même ordre de dépendances, caches
// vides) et on compare avec ce que joue le plan (js/modules/achatsfactures/lectures-page.js) : mêmes lectures (table + options normalisées par `cleDeLecture`), même nombre.
import { etapeSuivante, jouerPlan } from '../js/modules/achatsfactures/lectures-page.js';
import { creerDonneesExaminer, lireContenuFiche } from '../js/modules/achatsfactures/donnees-examiner.js';
import { lireHistoriqueFacture } from '../js/modules/achatsfactures/historique-facture.js';
import { creerDonneesAffectation } from '../js/modules/achatsfactures/affectation-donnees.js';
import { creerDonneesBl } from '../js/modules/achatsfactures/bl-donnees.js';
import { invaliderNomsCourts } from '../js/modules/achatscommun/noms-courts.js';
import { enDepassement as enDepassementPlan } from '../js/modules/achatscommun/contestations.js';
import { enDiscussion as enDiscussionPlan, petitsBandeaux as petitsPlan, bandeauxFacture as bandeauxPlan } from '../js/modules/achatscommun/a-negocier.js';
import { sirenDe as sirenPlan, tvaUeDe as tvaPlan } from '../js/modules/achatsfactures/controles.js';
import { cleDeLecture } from '../js/os/supabase.js';

const SIREN_ESSAI = '100000009';
/** Le jeu d'essai du plan : 3 factures (à valider avec dépassement, acceptée corrigée à la main avec TVA de l'UE seule, nom seul) ; chaque branche du plan est traversée. */
function tablesPlan() {
  const fa = { id: 'fa', statut: 'a_valider', fournisseur: 'Fournisseur Essai', fournisseur_siren: SIREN_ESSAI, chantier_id: 'c1', montant_ht: 100, montant_ttc: 120, extraction: { fournisseur: { siren: SIREN_ESSAI } } };
  const fb = { id: 'fb', statut: 'acceptee', fournisseur: 'Lieferant Test', fournisseur_siren: null, chantier_id: null, montant_ht: 100, montant_ttc: 119, extraction: { fournisseur: { tva_ue: 'DE123456789' } } };
  const fc = { id: 'fc', statut: 'a_valider', fournisseur: 'Artisan Sans Numero', fournisseur_siren: null, chantier_id: null, montant_ht: 100, montant_ttc: 120, extraction: { fournisseur: {} } };
  // Spec 10, PR 10d : une facture REJETÉE (la lecture de son rejet, `factures_rejets`, n'est faite que pour elle).
  const fd = { id: 'fd', statut: 'refusee', fournisseur: 'Artisan Rejete', fournisseur_siren: null, chantier_id: null, montant_ht: 100, montant_ttc: 120, extraction: { fournisseur: {} } };
  const voisines = [
    { id: 'va', statut: 'acceptee', fournisseur: 'Fournisseur Essai', fournisseur_siren: SIREN_ESSAI, montant_ht: 100, montant_ttc: 120 },
    { id: 'vb', statut: 'acceptee', fournisseur: 'Lieferant Test', fournisseur_siren: null, montant_ht: 100, montant_ttc: 119, extraction: { fournisseur: { tva_ue: 'DE123456789' } } },
    { id: 'vc', statut: 'a_valider', fournisseur: 'Artisan Sans Numero', fournisseur_siren: null, montant_ht: 100, montant_ttc: 120, extraction: { fournisseur: {} } },
  ];
  return { v_factures_meme_confirmees: [], // 198 : la vue installée, vide
    v_achats_supprimes: [], // 206 : la vue installée, vide
    factures_meme_refus: [], // A4 : les « Non » d'une facture sans numéro
   
    factures: [fa, fb, fc, fd, ...voisines],
    factures_etat_ia: [{ facture_id: 'fa', statut: 'a_valider', cases_attendues: 2, cases_decidees: 1, marquee_traitee: false }, { facture_id: 'fd', statut: 'refusee', cases_attendues: 2, cases_decidees: 0, marquee_traitee: false }],
    v_factures_comptage: [{ facture_id: 'fb', comptee: true, comptee_le: '2026-12-01T09:00:00Z' }], // A4 : données inventées
    v_agences_posees: [{ facture_id: 'fb', etablissement_id: 'e1', pose_par: 'essai@exemple.fr', pose_le: '2026-12-01T09:00:00Z' }], // 175
    factures_rejets: [{ facture_id: 'fd', motif_type: 'doublon', motif_refus: 'Doublon', original_id: 'fa', original_numero: 'F-1', rejetee_le: '2026-12-15T10:00:00Z', rejetee_par: 'essai@exemple.fr' }],
    v_factures_corrections_etat: [{ facture_id: 'fb', siren_saisi_a_la_main: null }],
    chantiers: [{ id: 'c1', nom: 'Chantier essai' }],
    etablissements_fournisseur: [{ id: 'e1', fournisseur_id: 'F1' }],
    fournisseurs: [{ id: 'F1', siren: SIREN_ESSAI, nom: 'Fournisseur Essai', nom_court: 'FE', essai: false }],
    articles_fournisseur: [{ id: 'a1', fournisseur_id: 'F1', nom_court: 'Art' }],
    v_factures_test: [{ facture_id: 'zz', marquee: true, par_fournisseur: false }],
    v_reprise_reouverture: [{ facture_id: 'fa' }],
    lignes_facture: [
      { id: 'l1', facture_id: 'fa', position: 1, article_fournisseur_id: 'a1' }, { id: 'l2', facture_id: 'fa', position: 2, article_fournisseur_id: null },
      { id: 'l3', facture_id: 'fb', position: 1, article_fournisseur_id: 'a1' }, { id: 'l4', facture_id: 'va', position: 1 }, { id: 'l5', facture_id: 'vb', position: 1 }, { id: 'l6', facture_id: 'vc', position: 1 },
    ],
    // PR 12c-2 : les repères (cadres du PDF) de la facture, lus avec la page.
    factures_reperes: [{ facture_id: 'fa', ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.100000', y: '0.200000', largeur: '0.500000', hauteur: '0.030000', archive_le: null }, { facture_id: 'fa', ligne_id: 'l2', nature: 'ligne', page: 1, x: '0.1', y: '0.3', largeur: '0.5', hauteur: '0.03', archive_le: '2026-12-01T10:00:00Z' }],
    v_articles_nature: [{ article_fournisseur_id: 'a1', nature: 'article' }],
    rapprochements_articles: [{ article_fournisseur_id: 'a1', article_reference_id: 'r1' }],
    articles_reference: [{ id: 'r1', nom: 'Article interne' }],
    v_factures_liens_articles: [{ facture_id: 'fa', raison: 'en_attente' }],
    v_ibans_reconnus: [{ id: 'i1', fournisseur_siren: SIREN_ESSAI, facture_id: 'va', iban: 'FR7600000000000000000000000' }, { id: 'i2', fournisseur_tva_ue: 'DE123456789', facture_id: 'vb' }],
    v_historique_facture: [{ facture_id: 'fa', quand: '2026-12-01T10:00:00Z', rang: 1 }, { facture_id: 'fb', quand: '2026-12-01T10:00:00Z', rang: 1 }],
    v_historique_facture_total: [{ facture_id: 'fa' }],
    v_affectation_endroits: [{ facture_id: 'fa', question: 'ou', niveau: 'facture', ligne_id: null }],
    v_chantiers_lus_bons: [{ facture_id: 'fa', bon_numero: '8812', chantier_lu: 'chantier A', chantier_propose_id: 'c1', source: 'nom', raison: null }], // AF5a (136)
    v_liens_ia_facture: [{ facture_id: 'fa', case_code: 'agence', endroit: 'facture', texte_lu: '04100 Valmoran', retenable: true }], // 178
    v_agences_lues_factures: [{ facture_id: 'fa', texte_lu: '04100 Valmoran', agence_proposee_id: 'e1', raison: null }], // 177
    v_bl_facture: [{ facture_id: 'fa', cites: 1, recus: 0 }], v_bl_rapprochement: [{ facture_id: 'fa', sens: 'cite_sans_recu', bon_numero: '8812' }, { facture_id: 'fa', sens: 'lie', bon_numero: '1001', bl_recu_id: 'bl1' }], // 157
    v_bl_endroits: [{ facture_id: 'fa', rangee: 'ligne', ligne_id: 'l1', position: 1, montant_ht: 100, numero: '8812' }, { facture_id: 'fb', rangee: 'toute_la_facture' }, { facture_id: 'fc', rangee: 'toute_la_facture' }], // 222
    v_bl_habitudes_facture: [{ facture_id: 'fa', ligne_id: 'l1', etat: 'premiere_fois' }], // 225
    v_bl_types: [{ bl_recu_id: 'bl1', type_bon: 'livraison' }], // 179
    v_bl_ecritures_main: [{ bl_recu_id: 'bl1', rang: 1, texte: 'Chantier essai' }], // 180
    v_chantiers_lus_factures: [{ facture_id: 'fa', chantier_lu: 'chantier A', chantier_propose_id: 'c1', source: 'nom', raison: null }], // 166
    v_affectation_lignes: [{ facture_id: 'fa', ligne_id: 'l1', rangee: 1, position: 1 }],
    v_lignes_prix_reference: [{ ligne_id: 'l1', facture_id: 'fa', position: 1, article_fournisseur_id: 'a1', fournisseur_id: 'F1', fournisseur: 'Fournisseur Essai', prix_reference: 90, prix_facture: 100, ecart_unitaire: 10, ecart_montant: 10, ecart_pct: 11 }],
    v_discussions: [
      { decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'en_discussion', facture_origine_id: 'zz' },
      { decision_id: 'd2', article_fournisseur_id: 'a9', etat: 'accord', facture_origine_id: 'fa' },
      { decision_id: 'd3', article_fournisseur_id: 'a8', etat: 'a_negocier', facture_origine_id: 'fb' },
    ],
    v_discussions_suivi: [{ decision_id: 'd1', note_suivi: 'Rappel', note_suivi_le: '2026-12-01', note_suivi_par: 'essai@exemple.fr' }],
    v_negociations: [{ decision_id: 'd2', fournisseur_id: 'F2', fournisseur: 'Autre' }],
    v_td_fournisseurs_factures: [{ facture_id: 'fa', fournisseur_id: 'F1', fournisseur: 'Fournisseur Essai', date_ref: '2026-12-01', montant_ht: 100 }],
    lignes_facture_detail: [{ id: 'l3', facture_id: 'fb', position: 1 }],
    v_corrections_facture: [{ facture_id: 'fb', quand: '2026-12-01T10:00:00Z', rang: 1 }],
    v_lignes_corrections_en_vigueur: [{ facture_id: 'fb', ligne_id: 'l3', champ: 'quantite', lot_id: 'lot1' }],
    v_factures_doublons_possibles: [{ facture_id: 'fb', autre_facture_id: 'vb' }],
    v_contestations: [{ contestation_id: 'k1', ligne_id: 'l3', facture_id: 'fb' }],
    v_factures_points_acquittes: [{ id: 'pa1', facture_id: 'fa', controle: 'lignes', etat_constate: 'alerte', constat: 'Essai' }], // 142 (Acquitter 2)
    v_bons_deja_factures: [{ facture_id: 'fa', bon_numero: '1001', bl_recu_id: 'bl1', autre_facture_id: 'fb', autre_facture_numero: 'FB-1' }], // 179
  };
}
function clientPlan(tables) {
  const appels = [];
  const passe = (l, [col, op, v]) => (op === 'eq' ? String(l[col]) === String(v) : op === 'neq' ? String(l[col]) !== String(v) : op === 'in' ? v.map(String).includes(String(l[col]))
    : op === 'is' ? (v === null ? l[col] == null : l[col] === v) : op === 'ilike' ? String(l[col] ?? '').toLowerCase() === String(v).toLowerCase() : false);
  const client = {
    cleBase: () => 'base-essai',
    async lire(t, o = {}) {
      appels.push(cleDeLecture(t, o));
      if (!tables[t]) throw Object.assign(new Error('relation inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
      let l = tables[t].filter((x) => (o.filtres ?? []).every((f) => passe(x, f)));
      if (o.tailleLot) l = l.slice(0, o.tailleLot);
      return { lignes: l.map((x) => Object.fromEntries(o.colonnes.map((c) => [c, x[c] ?? null]))), tronque: false, message: '' };
    },
  };
  return { client, appels };
}
/** Ce que lance `lirePage` (examiner.js), premier affichage, caches vides (`repriseFaite` faux) : rejoué ici avec les MÊMES fonctions de données. */
async function lecturesDeLaPage(client, factureId) {
  invaliderNomsCourts(client);
  const dn = creerDonneesExaminer({ client, actions: {} });
  const f = await dn.lireFacture(factureId);
  if (!f) return;
  const etatCorrection = f.etatCorrection ?? null;
  const historique = lireHistoriqueFacture(client, f.id).catch(() => null);
  const etape = creerDonneesAffectation({ client, actions: {} }).lireAffectation(f.id).catch(() => null);
  const prix = (async () => { // lirePrix d'examiner.js
    let de; try { de = { lignes: (await dn.lireDepassements(f.id)).lignes }; } catch (e) { de = { erreur: e }; }
    const depassements = de.erreur ? [] : de.lignes.map(enDepassementPlan).filter(Boolean);
    let discussions = [];
    if (depassements.length) { try { const r = await dn.lireDiscussions([...new Set(depassements.map((x) => x.article_fournisseur_id))]); if (!r.absente) discussions = r.lignes.map(enDiscussionPlan).filter(Boolean); } catch { /* panne */ } }
    let negociationsFacture = [];
    try {
      const r = await dn.lireDiscussionsDeFacture(f.id);
      if (!r.absente) {
        const discussionsFacture = r.lignes.map(enDiscussionPlan).filter(Boolean);
        const petits = petitsPlan(discussionsFacture, bandeauxPlan(depassements, discussions, f.id), []);
        if (petits.length) negociationsFacture = (await dn.lireNegociations(petits.map((x) => x.discussion.decision_id))).lignes;
      }
    } catch { /* panne */ }
    const presents = [...new Map([...depassements, ...negociationsFacture].filter((x) => x.fournisseur_id).map((x) => [x.fournisseur_id, { fournisseur_id: x.fournisseur_id, fournisseur: x.fournisseur }])).values()];
    if (presents.length) { try { await dn.lireLettres(presents); } catch { /* panne */ } }
  })();
  const siren = f.fournisseur_siren ?? sirenPlan(f.extraction);
  const [, me] = await Promise.allSettled([
    dn.listerLignes(f.id),
    siren ? dn.listerMemeFournisseur(siren, f.id) : tvaPlan(f.extraction) ? dn.listerMemeTvaUe(tvaPlan(f.extraction), f.fournisseur, f.id) : Promise.resolve([]),
    dn.listerChantiers(), dn.listerAgences(), dn.listerEssais(), dn.lireTestFacture(f.id),
    f.statut === 'a_valider' ? dn.lireReprise(f.id) : Promise.resolve(null),
    dn.lireNomsCourts(),
    etatCorrection ? dn.lireCorrectionsFacture({ id: f.id, etatCorrection }) : Promise.resolve(null),
    dn.lireNaturesLignes(f.id),
    dn.lireIbansReconnusAvecEtat(siren ? { siren } : tvaPlan(f.extraction) ? { tvaUe: tvaPlan(f.extraction) } : null),
    dn.lireEtatIa(f.id), f.statut === 'refusee' ? dn.lireRejet(f.id) : Promise.resolve(null), dn.lireReperes(f.id),
    f.statut !== 'refusee' ? dn.lireComptage(f.id) : Promise.resolve(null), dn.lirePointsAcquittes(f.id),
    f.statut !== 'refusee' ? dn.lireAgencePosee(f.id) : Promise.resolve(null),
    f.statut !== 'acceptee' ? dn.lireMemeConfirmee(f.id) : Promise.resolve(null), // 198 : le « Oui » en vigueur (examiner.js)
    f.statut === 'a_valider' ? dn.lireAgenceLue(f.id) : Promise.resolve(null), // 177
    creerDonneesBl({ client, actions: {} }).lireBons(f.id), // 157 : l'étape « Bons de livraison »
    f.statut !== 'refusee' ? dn.lireLiensAgence(f.id) : Promise.resolve(null), dn.lireBonsDejaFactures(f.id)]); // 178 : l'étoile de l'agence ; 175 ; A4 (22/12/2026) : « compte depuis le … » (vue 145), sauf une facture rejetée ; spec 10, PR 10d : l'état calculé, et le rejet d'une facture rejetée ; PR 12c-2 : les repères
  let voisinesLues = me.status === 'fulfilled' ? me.value : null;
  let testsLus = null; // comme examiner.js : la liste des factures de test, une seule lecture par chargement
  const lireTestsTous = () => (testsLus ??= dn.lireTestFacture(null));
  if (Array.isArray(voisinesLues) && voisinesLues.some((a) => a.statut === 'acceptee')) {
    const testsTous = await lireTestsTous().catch(() => null);
    if (testsTous?.has) voisinesLues = voisinesLues.map((a) => (testsTous.has(a.id) ? { ...a, test: true } : a));
  }
  await lireContenuFiche({ ...dn, lireTestFacture: (id) => (id === null ? lireTestsTous() : dn.lireTestFacture(id)) }, f, voisinesLues, me.status === 'rejected');
  // Contrôles 0 : fournisseur de 500 factures ou plus (voisines null, lecture réussie) : la lecture ciblée du « Doublon » (examiner.js).
  if (saisieSansNumero(f)) await dn.listerMemeSaisie(f).catch(() => null); // A4 : saisie sans PDF
  else if (me.status === 'fulfilled' && me.value === null) await dn.listerMemeCleDoublon(f).catch(() => null);
  await dn.listerMemeNumero(f).catch(() => null); // FOU1 : facture sans SIREN, les factures de l'espace au même numéro
  await creerDonnees({ client, actions: {} }).chargerSupprimes(); // 206 : « Supprimer » tout en bas de la page
  await Promise.all([historique, etape, prix]);
}
const compte = (cles) => { const m = new Map(); for (const k of cles) m.set(k, (m.get(k) ?? 0) + 1); return m; };
const tableDe = (cle) => JSON.parse(cle)[0];

describe('Contrôles 0 : le plan de la page lit aussi le « Doublon » ciblé d’un fournisseur de 500 factures ou plus', () => {
  const gros = () => {
    const t = tablesPlan();
    const histo = Array.from({ length: 600 }, (_, i) => ({ id: `g${i}`, statut: 'acceptee', fournisseur: 'Fournisseur Essai', fournisseur_siren: SIREN_ESSAI, numero: `H-${i}`, numero_normalise: `H-${i}`, montant_ht: 100, montant_ttc: 1000 + i }));
    // Données possibles en base (index unique SIREN + n° normalisé) : la jumelle « FA 100 » a la clé d'identité VIDE (numéro corrigé, 074) ; aucune autre facture ne porte « FA-100 ».
    const jumelle = { id: 'jumelle', statut: 'a_valider', fournisseur: 'Fournisseur Essai', fournisseur_siren: SIREN_ESSAI, numero: 'FA 100', numero_normalise: null, montant_ht: 100, montant_ttc: 120 };
    t.factures = [...t.factures.map((f) => (f.id === 'fa' ? { ...f, numero: 'FA-100', numero_normalise: 'FA-100' } : f)), ...histo, jumelle];
    return t;
  };
  test('CG-5 mêmes lectures pour la page et pour le plan, dont les DEUX lectures ciblées (SIREN + n° normalisé ; SIREN + clé vide)', async () => {
    const page = clientPlan(gros());
    await lecturesDeLaPage(page.client, 'fa');
    const plan = clientPlan(gros());
    const noms = new Set();
    const j = await jouerPlan(plan.client, 'fa', { etape: (fid, res) => { const d = etapeSuivante(fid, res); d.forEach((x) => noms.add(x.nom)); return d; } });
    const duPlan = j.lectures.map((l) => cleDeLecture(l.table, l.options));
    expect([...compte(duPlan)].sort()).toEqual([...compte(page.appels)].sort());
    expect(j.omises).toBe(0);
    expect(page.appels.filter((k) => k.includes('numero_normalise') && k.includes('FA-100')).length).toBe(1);
    expect(page.appels.filter((k) => k.includes('"numero_normalise","is.null"')).length).toBe(1);
    expect(noms.has('voisines_doublon') && noms.has('voisines_doublon_vides')).toBe(true);
    // la lecture « clé vide » rend bien la jumelle
    const vides = j.lectures.find((l) => (l.options.filtres ?? []).some(([c, op]) => c === 'numero_normalise' && op === 'is'));
    expect(vides.lignes.map((x) => x.id)).toContain('jumelle');
  });
  test('CG-7 moins de 500 factures : aucune lecture ciblée dans le plan', async () => {
    const { client } = clientPlan(tablesPlan());
    const j = await jouerPlan(client, 'fa');
    expect(j.lectures.some((l) => (l.options.filtres ?? []).some(([c]) => c === 'numero_normalise'))).toBe(false);
  });
});

describe('FOU1 : le plan de la page lit aussi les factures de même numéro d’une facture sans SIREN', () => {
  test('FO-15 clé et numéro affiché différents : deux lectures, les mêmes pour la page et pour le plan', async () => {
    const tables = () => { const t = tablesPlan(); t.factures = t.factures.map((f) => (f.id === 'fc' ? { ...f, numero: 'FA-129', numero_normalise: 'FA-100' } : f)); return t; };
    const page = clientPlan(tables());
    await lecturesDeLaPage(page.client, 'fc');
    const plan = clientPlan(tables());
    const j = await jouerPlan(plan.client, 'fc');
    expect([...compte(j.lectures.map((l) => cleDeLecture(l.table, l.options)))].sort()).toEqual([...compte(page.appels)].sort());
    for (const n of ['FA-100', 'FA-129']) expect(page.appels.filter((k) => k.includes('numero_normalise') && k.includes(n)).length).toBe(1);
  });
});

describe('A4 (196) : le plan de la page lit aussi ce qu’il faut à une saisie sans PDF', () => {
  test('A4-9 saisie sans PDF : « à réclamer », ses voisines et les « Non » ; les mêmes lectures pour la page et pour le plan', async () => {
    const tables = () => {
      const t = tablesPlan();
      t.factures = t.factures.map((f) => (f.id === 'fc' ? { ...f, statut: 'a_valider', numero: null, numero_normalise: null, extraction: null, extraction_erreur: null, montant_ttc: 120, date_facture: '2026-11-18' } : f));
      t.v_factures_a_reclamer = [{ facture_id: 'fc', a_reclamer: true }];
      return t;
    };
    const page = clientPlan(tables());
    await lecturesDeLaPage(page.client, 'fc');
    const plan = clientPlan(tables());
    const j = await jouerPlan(plan.client, 'fc');
    expect([...compte(j.lectures.map((l) => cleDeLecture(l.table, l.options)))].sort()).toEqual([...compte(page.appels)].sort());
    for (const n of ['v_factures_a_reclamer', 'factures_meme_refus', 'montant_ttc']) expect(page.appels.some((k) => k.includes(n))).toBe(true);
  });
});

describe('PERF1 · P5 T-PLAN (V3) : le plan de lectures de la page d’une facture dit vrai', () => {
  const vues = new Set();
  for (const [factureId, quoi] of [['fa', 'à valider, SIREN, dépassement de prix'], ['fb', 'acceptée, corrigée à la main, TVA de l’UE seule'], ['fc', 'nom seul'], ['fd', 'rejetée (spec 10, PR 10d : son rejet est lu)'], ['inconnue', 'introuvable']]) {
    test(`V3 ${quoi} : mêmes lectures (table, options, nombre) pour la page et pour le plan`, async () => {
      const page = clientPlan(tablesPlan());
      await lecturesDeLaPage(page.client, factureId);
      const plan = clientPlan(tablesPlan());
      const j = await jouerPlan(plan.client, factureId);
      const duPlan = j.lectures.map((l) => cleDeLecture(l.table, l.options));
      duPlan.forEach((k) => vues.add(tableDe(k)));
      expect([...compte(duPlan)].sort()).toEqual([...compte(page.appels)].sort());
      expect(j.omises).toBe(0);
      expect(j.facture).toBe(factureId === 'inconnue' ? 'introuvable' : 'ok');
    });
  }
  test('V3 chaque branche du plan est traversée par le jeu d’essai (une table du plan jamais demandée fait échouer le test)', async () => {
    const noms = new Set();
    for (const id of ['fa', 'fb', 'fc', 'fd']) {
      const R = new Map();
      const { client } = clientPlan(tablesPlan());
      await jouerPlan(client, id, { etape: (fid, res) => { for (const [k, v] of res) R.set(k, v); const d = etapeSuivante(fid, res); d.forEach((x) => noms.add(x.nom)); return d; } });
    }
    for (const n of ['facture', 'etat', 'chantier', 'voisines', 'voisines_nom', 'tests_voisines', 'contenu_0', 'tests_contenu', 'ibans', 'origines_0', 'tests_ibans', 'reprise', 'natures', 'rapprochements',
      'articles_reference', 'liens_articles', 'historique_total', 'affectation_endroits', 'discussions_articles', 'suivis_articles', 'negociations', 'lettres', 'corr_lignes', 'corr_vigueur',
      'corr_doublons', 'corr_suivis_lignes', 'noms_courts_0', 'noms_courts_1', 'etat_ia', 'rejet', 'comptage', 'points_acquittes', 'agence_lue', 'bl_compte', 'bl_rapprochement', 'bl_types_0', 'bl_ecritures_0', 'bons_deja', 'supprimes']) expect(noms.has(n)).toBe(true);
  });
  test('V3 deux descripteurs identiques (v_factures_test jusqu’à 2 fois) : UNE requête par jouerPlan, rendue autant de fois que le plan la compte', async () => {
    const { client, appels } = clientPlan(tablesPlan());
    const j = await jouerPlan(client, 'fa');
    const tous = cleDeLecture('v_factures_test', { colonnes: ['facture_id', 'marquee', 'par_fournisseur'], filtres: [], tri: ['facture_id'] });
    expect(appels.filter((k) => k === tous).length).toBe(1);
    expect(j.lectures.filter((l) => cleDeLecture(l.table, l.options) === tous).length).toBeGreaterThan(1);
  });
  test('V3 une lecture en échec est omise, et rien de ce qui en dépend n’est demandé (la page ne le ferait pas non plus)', async () => {
    const t = tablesPlan();
    delete t.v_articles_nature;
    const { client } = clientPlan(t);
    const j = await jouerPlan(client, 'fa');
    const tables = j.lectures.map((l) => l.table);
    expect(tables.includes('v_articles_nature')).toBe(false);
    expect(tables.includes('rapprochements_articles')).toBe(false);
    expect(j.omises).toBe(1);
  });
});
