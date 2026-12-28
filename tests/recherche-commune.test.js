// Une seule comparaison pour toutes les recherches de l'appli (js/modules/crm/recherche-texte.js, 22/12/2026) : « XYZ », « X.Y.Z. », « X. Y. Z. » et « X Y Z » se trouvent entre eux.
// 1. la fonction ; 2. chaque liste, liste déroulante et filtre, dans les deux sens ; 3. le verrou : une recherche neuve qui compare sans elle fait échouer ce test. Noms inventés.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { correspondSaisie, exact } from '../js/modules/crm/recherche-texte.js';
import * as Echeances from '../js/modules/echeances/logique.js';
import { filtrer as filtrerVisites, FILTRES_VIDES as FILTRES_VISITES } from '../js/modules/visites/logique.js';
import { filtrerSalaries } from '../js/modules/echeances/salaries-logique.js';
import * as CRM from '../js/modules/crm/logique.js';
import { filtrerEntrees } from '../js/os/historique-gabarit-logique.js';
import * as Chantiers from '../js/modules/achatschantiers/logique.js';
import * as Factures from '../js/modules/achatsfactures/logique.js';
import * as Rentabilite from '../js/modules/rentabilite/liste-logique.js';
import { chercher as chercherEnvois } from '../js/modules/rentabilite/envoyer-logique.js';
import { filtrerOptions, decouperSurligne } from '../js/modules/achatsfactures/agences.js';
import { comptesDuMenu } from '../js/modules/achatsfactures/comptes-logique.js';
import { chantiersOuverts } from '../js/modules/achatsfactures/affectation-logique.js';
import { numeroCorrespond } from '../js/modules/achatsfactures/bl-logique.js';
import * as Fournisseurs from '../js/modules/achatsfournisseurs/logique.js';
import * as Articles from '../js/modules/achatsarticles/logique.js';
import { filtrerNegociations } from '../js/modules/tableauachats/negociations-logique.js';
import { correspond as articleNegocie } from '../js/modules/achatscommun/negociation-onglets.js';
import { correspond as prix } from '../js/modules/tableauachats/prix.js';
import { chercherFournisseurs } from '../js/modules/tableauachats/fournisseurs.js';
import { clientsSuggeres } from '../js/modules/achatscommun/clients-chantiers.js';
import { filtrer as filtrerVeille } from '../js/modules/veille/logique.js';
import { filtrerMots } from '../js/modules/devis/vocabulaire-plans.js';
import { rechercher as rechercherDevis } from '../js/modules/devis/liste.js';
import { filtrerArticles as catalogue } from '../js/modules/devis/articles.js';
import { rechercherFamilles } from '../js/modules/devis/selecteur-catalogue-logique.js';
import { groupesFamilles } from '../js/modules/devisbase/fiche-logique.js';
import { correspond as catalogueBase } from '../js/modules/devisbase/logique.js';
import { filtrerProjets } from '../js/modules/projets/logique.js';
import { filtrerRelations } from '../js/modules/reseauxsociaux/relations-logique.js';
import { filtrerIdees } from '../js/modules/reseauxsociaux/idees-logique.js';
import { filtrerPosts } from '../js/modules/reseauxsociaux/posts-logique.js';
import { filtrerSources } from '../js/modules/reseauxsociaux/inspirations-vue-logique.js';
import { correspond as courrier } from '../js/modules/courrier/logique.js';
import { filtrerRendezVous } from '../js/modules/rdv/logique.js';
import { ligneCorrespond } from '../js/modules/tresorerie/logique.js';
import { filtrerSocietes, filtrerRepetitions } from '../js/modules/tresorerie/logique-societes.js';
import { filtreTexte, NOMS_MAX } from '../functions/src/base/filtre-texte.js';
import { filtrer as filtrerBons, rangee as rangeeBon } from '../js/modules/achatsfactures/bons-logique.js';
// gabarit:debut recherche-import
import { filtrer as filtrerTemoin } from '../js/modules/temoin/logique.js';
// gabarit:recherche-import

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

describe('RC1 la fonction commune', () => {
  test('RC1.1 un sigle, écrit de quatre façons, se trouve dans les deux sens ; les débuts de saisie aussi', () => {
    for (const nom of ['XYZ Négoce', 'X.Y.Z. Négoce', 'X. Y. Z. Négoce', 'X Y Z Négoce', 'Ets X.Y.Z Négoce']) {
      for (const s of ['xyz', 'XYZ', 'x.y.z', 'X.Y.Z.', 'x. y. z.', 'x y z', 'xyz neg', 'x.y.z. n', 'negoce xyz', '']) assert.equal(correspondSaisie(s, [nom]), true, `${s} / ${nom}`);
      assert.equal(correspondSaisie('xyw', [nom]), false);
      assert.equal(correspondSaisie('xyz neg', [nom], { phrase: true }), true, nom);
    }
    assert.equal(correspondSaisie('xy', ['Lot X', 'Y Zone']), false, 'deux champs voisins ne font pas un sigle');
  });
  test('RC1.2 numéros, références, e-mails et montants : comparés comme ils sont écrits', () => {
    assert.equal(correspondSaisie('ab7', [exact('A.B7')]), false);
    assert.equal(correspondSaisie('a.b', [exact('AB-7')]), false);
    assert.equal(correspondSaisie('a.b7', [exact('A.B7')]), true);
    assert.equal(correspondSaisie('150', ['Lot 1.50']), false);
    assert.equal(correspondSaisie('1.50', ['Lot 150']), false);
    assert.equal(correspondSaisie('leabc', [exact('lea.b.c@exemple.fr')]), false);
    assert.equal(correspondSaisie('lea.b.c@ex', [exact('lea.b.c@exemple.fr')]), true);
    assert.equal(correspondSaisie('x.y.z. fa-12', ['XYZ', exact('FA-12')]), true, 'un sigle et un numéro ensemble');
  });
  test('RC1.3 options : phrase, bornes, ponctuation, sans espaces ; valeurs vides ignorées', () => {
    assert.equal(correspondSaisie('gris tuyau', ['Tuyau gris']), true);
    assert.equal(correspondSaisie('gris tuyau', ['Tuyau gris'], { phrase: true }), false);
    assert.equal(correspondSaisie('xyz ', ['X.Y.Z. Négoce'], { bornes: true }), true);
    assert.equal(correspondSaisie(' yz', ['X.Y.Z. Négoce'], { bornes: true }), false);
    assert.equal(correspondSaisie('saint-paul', ['Rue Saint Paul'], { separateurs: true }), true);
    assert.equal(correspondSaisie('ha10', ['Acier HA 10'], { colle: 'espaces' }), true);
    assert.equal(correspondSaisie('ha10', ['Acier HA 10']), false);
    assert.equal(correspondSaisie('œuvre', [null, undefined, '', exact(null), 'Gros oeuvre']), true);
    assert.equal(correspondSaisie("l'x(", ["l'x( y"]), true);
  });
  test('RC1.4 jamais moins de résultats : ce que la comparaison simple trouve reste trouvé', () => {
    const textes = ['Béton B.25 x 3', 'S.A.R.L. du Pré', "L'Atelier d'A. B.", 'Tuyau 1.50 m', 'a.b.c', 'M. Dupont', 'Lot n° 12.', '…', 'É. T. É.'];
    const simple = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (const t of textes) for (let i = 0; i < t.length; i += 1) for (let j = i + 1; j <= t.length; j += 1) {
      const s = t.slice(i, j);
      if (!s.trim()) continue;
      assert.ok(simple(t).includes(simple(s)));
      assert.equal(correspondSaisie(s, [t]), true, `${s} / ${t}`);
      assert.equal(correspondSaisie(s, [t], { phrase: true }), true, `${s} / ${t} (phrase)`);
    }
  });
});

// Chaque ligne : [nom, (nomDeLaChose, saisie) => trouvé ?].
const orga = (nom) => [{ id: 'o', nom }];
const chantier = (nom) => ({ id: 'c', nom: 'Villa', code: null, client: nom, adresse: null, statut: 'en_cours', archive: false });
const facture = (nom) => ({ id: 'f', fournisseur: nom, numero: '1', statut: 'a_valider' });
const articleAchat = (nom) => ({ fournisseur: nom, article: { id: 'a', designation: 'Sable' }, stats: {}, etat: 'a_rapprocher', reference: null });
const LISTES = [
  ['Personnes', (n, s) => CRM.filtrerPersonnes([{ id: 'p', nom: 'Léa', organisationId: 'o' }], { recherche: s }, { organisations: orga(n) }).length === 1],
  ['Organisations', (n, s) => CRM.filtrerOrganisations(orga(n), { recherche: s }).length === 1],
  ['Affaires', (n, s) => CRM.filtrerAffaires([{ id: 'a', titre: n, statut: 'ouverte' }], { recherche: s }).length === 1],
  ['Journal', (n, s) => CRM.filtrerJournal([{ acteur: n, lignes: [] }], { texte: s }).length === 1],
  ['Champs à suggestions', (n, s) => CRM.rechercherSuggestions(s, [{ id: 'x', libelle: n }]).resultats.length === 1],
  ['Échéances', (n, s) => Echeances.filtrer([{ document: { nom: 'Attestation' }, famille: { nom: 'Famille' }, concerne: { sorte: 'sous_traitant', nom: n }, date_fin: null, nb_fichiers: 0 }], Echeances.FILTRES_VIDES, s).length === 1],
  ['Salariés', (n, s) => filtrerSalaries([{ nom: n, poste: '', manquants: [], renouveler: [] }], {}, s).length === 1],
  ['Véhicules et matériel', (n, s) => Echeances.filtrerObjets([{ nom: n, plaque: null, type: 'engin', a_traiter: [] }], Echeances.FILTRES_MATERIEL_VIDES, s).length === 1],
  ['Visites', (n, s) => filtrerVisites([{ client_nom: n, adresse: null, numero: 1, auteur: '', nb_photos: 0, etat: 'a_relire' }], FILTRES_VISITES, s).length === 1],
  ['Projets', (n, s) => filtrerProjets([{ id: 'p', titre: n }], { recherche: s }).length === 1],
  ['Historiques', (n, s) => filtrerEntrees([{ n }], { recherche: s }, { texteRecherche: (e) => e.n }).length === 1],
  ['Chantiers (ancienne liste)', (n, s) => Chantiers.chantiersAffiches([chantier(n)], false, s).length === 1],
  ['Chantiers', (n, s) => Chantiers.filtrerChantiers([chantier(n)], { recherche: s }).length === 1],
  ['Chantiers, filtre Client', (n, s) => Chantiers.filtrerChantiers([chantier(n)], { client: s }).length === 1],
  ['Chantiers, filtre Nom', (n, s) => Chantiers.filtrerChantiers([{ ...chantier(null), nom: n }], { nom: s }).length === 1],
  ['Factures', (n, s) => Factures.filtrer([facture(n)], { recherche: s }).length === 1],
  ['Agences et chantiers d’une facture', (n, s) => filtrerOptions([{ id: 'x', libelle: n }], s).options.length === 1],
  ['Saisie à la main : fournisseur sous son nom court', (n, s) => filtrerOptions([{ id: 'x', libelle: 'Tiers', recherche: n }], s).options.length === 1],
  ['Rentabilité chantier', (n, s) => Rentabilite.filtrer([{ nom: n, code: '', client: '', statut: 'en_cours' }], { recherche: s }).length === 1],
  ['Rentabilité chantier, filtre Client', (n, s) => Rentabilite.filtrer([{ nom: 'Villa', code: '', client: n, statut: 'en_cours' }], { client: s }).length === 1],
  ['Envoyer les achats', (n, s) => chercherEnvois([{ fournisseur_nom: n }], s).length === 1],
  ['BL d’une ligne', (n, s) => numeroCorrespond(n, s)],
  ['Affectation : chantiers', (n, s) => chantiersOuverts([chantier(n)], s).length === 1],
  ['Comptes d’une facture', (n, s) => comptesDuMenu([{ id: 'c', numero: '601000', libelle: n, utile: true, archive: false }], { saisie: s }).utiles.length === 1],
  ['Clients proposés', (n, s) => clientsSuggeres([{ client: n }], s).length === 1 || n === s],
  ['Fournisseurs', (n, s) => Fournisseurs.correspondRechercheFournisseur({ nom: n, ibans: [] }, s)],
  ['Fournisseurs par article', (n, s) => Fournisseurs.articleTrouve({ nom: 'Tiers', ibans: [] }, s, [{ designation: n }]) === n],
  ['Articles', (n, s) => Articles.filtrerArticles([articleAchat(n)], { ...Articles.CRITERES_ARTICLES_VIDES, recherche: s }).length === 1],
  ['Articles, filtre Article', (n, s) => Articles.filtrerArticles([{ ...articleAchat('Tiers'), article: { designation: n } }], { ...Articles.CRITERES_ARTICLES_VIDES, article: s }).length === 1],
  ['Négociations d’un fournisseur', (n, s) => articleNegocie(n, s)],
  ['Négociations', (n, s) => filtrerNegociations([{ fournisseur: n, fournisseur_id: 'f', designation: 'Sable' }], { recherche: s }).length === 1],
  ['Prix et lignes', (n, s) => prix({ designation: 'Sable', reference_fournisseur: '', fournisseur: n }, s)],
  ['Tableau de bord, fournisseurs', (n, s) => chercherFournisseurs([{ nom: n, siren: '' }], s).length === 1],
  ['Veille', (n, s) => filtrerVeille([{ id: 'v', titre: n }], { texte: s }).length === 1],
  ['Mots appris', (n, s) => filtrerMots([{ expression: n }], {}, s).length === 1],
  ['Devis', (n, s) => rechercherDevis([{ id: 'd' }], s, () => ({ client: n })).length === 1],
  ['Catalogue', (n, s) => catalogue([{ id: 'a', libelle: n }], { recherche: s }).length === 1],
  ['Familles du catalogue', (n, s) => rechercherFamilles([{ id: 'f', nom: n }], s).length === 1],
  ['Familles (Devis 0.2.0)', (n, s) => groupesFamilles([{ id: 'f', nom: n }], s).length === 1],
  ['Catalogue (Devis 0.2.0)', (n, s) => catalogueBase({ libelle: n }, s)],
  ['Relations', (n, s) => filtrerRelations([{ personne: { nom: 'Léa' }, categories: [] }], { recherche: s }, () => n).length === 1],
  ['Idées de posts', (n, s) => filtrerIdees([{ etat: 'idee', angle: n }], { recherche: s }).length === 1],
  ['Posts', (n, s) => filtrerPosts([{ texte: n }], { recherche: s }).length === 1],
  ['Inspirations', (n, s) => filtrerSources([{ id: 's', nom: n }], [], [], { recherche: s }).length === 1],
  ['Courrier', (n, s) => courrier({ ligne: {}, expediteur: n }, s)],
  ['Rendez-vous', (n, s) => filtrerRendezVous([{ id: 'r', client: n }], { recherche: s }).length === 1],
  ['Trésorerie', (n, s) => ligneCorrespond({ nom: n }, s)],
  ['Trésorerie, sociétés', (n, s) => filtrerSocietes([{ nom: n }], { texte: s }).length === 1],
  ['Trésorerie, dépenses qui reviennent', (n, s) => filtrerRepetitions([{ societe_nom: n, arretee: false }], { texte: s }).length === 1],
  ['Bons de livraison', (n, s) => filtrerBons([rangeeBon({ bl_recu_id: 'b', fournisseur: n })], { recherche: s }).length === 1],
  ['Bons de livraison, filtre Fournisseur', (n, s) => filtrerBons([rangeeBon({ bl_recu_id: 'b', fournisseur: n })], { fournisseur: s }).length === 1],
  ['Bons de livraison, filtre Chantier', (n, s) => filtrerBons([rangeeBon({ bl_recu_id: 'b', chantier: n })], { chantier: s }).length === 1],
  // gabarit:debut recherche-liste
  ['Fiches témoin', (n, s) => filtrerTemoin([{ nom: n, jour: '2026-12-27', montant: 100, etat: 'a_faire' }], undefined, s).length === 1],
  // gabarit:recherche-liste
];

describe('RC2 chaque liste, dans les deux sens', () => {
  for (const [nom, trouve] of LISTES) test(`RC2 ${nom}`, () => {
    for (const n of ['X.Y.Z. Négoce', 'XYZ Négoce', 'X Y Z Négoce']) for (const s of ['xyz', 'X.Y.Z.', 'x. y. z.']) assert.equal(trouve(n, s), true, `« ${s} » doit trouver « ${n} »`);
    assert.equal(trouve('X.Y.Z. Négoce', 'xyw'), false);
  });
  test('RC2 le numéro d’une facture, le code d’un chantier, la référence d’un article : comme avant', () => {
    assert.equal(Factures.filtrer([{ ...facture('Tiers'), numero: 'A.B-7' }], { recherche: 'ab-7' }).length, 0);
    assert.equal(Factures.filtrer([{ ...facture('Tiers'), numero: 'A.B-7' }], { recherche: 'a.b-7' }).length, 1);
    assert.equal(Chantiers.filtrerChantiers([{ ...chantier(null), code: 'A.B' }], { recherche: 'ab' }).length, 0);
    assert.equal(catalogue([{ id: 'a', libelle: 'Ciment', reference: 'A.B' }], { recherche: 'ab' }).length, 0);
  });
  test('RC2 un sigle trouvé dans une liste d’agences ou de chantiers est surligné avec ses points', () => {
    assert.deepEqual(decouperSurligne('Ets X.Y.Z. Négoce', 'xyz'), [{ texte: 'Ets ', trouve: false }, { texte: 'X.Y.Z', trouve: true }, { texte: '. Négoce', trouve: false }]);
  });
});

describe('RC3 le filtre texte fait par la base', () => {
  const motif = (t) => `ilike.*${t}*`;
  const base = (noms) => { const appels = []; return { appels, lire: async (table, o) => { appels.push({ table, ...o }); return { lignes: noms.slice(o.decalage, o.decalage + o.limite).map((fournisseur) => ({ fournisseur })) }; } }; };
  test('RC3.1 un sigle : la base reçoit les noms exacts, ceux d’avant compris ; guillemets et barres échappés', async () => {
    const { lire: l } = base(['X.Y.Z. "Sud"', 'XYZ Toiture', 'Tiers', null, 'XYZ Toiture']);
    assert.deepEqual(await filtreTexte(l, 'factures', 'fournisseur', 'xyz', motif), ['fournisseur', 'in.("X.Y.Z. \\"Sud\\"","XYZ Toiture")']);
  });
  test('RC3.2 rien de plus à trouver, un numéro, ou trop de noms : le filtre d’avant', async () => {
    assert.deepEqual(await filtreTexte(base(['XYZ Toiture', 'Tiers']).lire, 'factures', 'fournisseur', 'xyz', motif), ['fournisseur', 'ilike.*xyz*']);
    const chiffres = base(['1.50']);
    assert.deepEqual(await filtreTexte(chiffres.lire, 'factures', 'fournisseur', '150', motif), ['fournisseur', 'ilike.*150*']);
    assert.equal(chiffres.appels.length, 0, 'aucune lecture pour un nombre');
    const trop = base(Array.from({ length: NOMS_MAX + 1 }, (_, i) => `X.Y.Z. ${i}`));
    assert.deepEqual(await filtreTexte(trop.lire, 'factures', 'fournisseur', 'xyz', motif), ['fournisseur', 'ilike.*xyz*']);
    assert.equal(trop.appels.length, 2, 'lue par paquets');
  });
});

// ————— Le verrou —————
const fichiers = (dossier) => (existsSync(join(RACINE, dossier)) ? readdirSync(join(RACINE, dossier), { withFileTypes: true }) : []).flatMap((d) => {
  const f = `${dossier}/${d.name}`;
  if (d.isDirectory()) return d.name === 'node_modules' ? [] : fichiers(f);
  return d.name.endsWith('.js') ? [f] : [];
});
const CODE = ['js', 'functions/src', 'functions-plateforme/src'].flatMap(fichiers);
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, '$1');

/** Les façons d'écrire une comparaison de recherche à la main. */
const FORMES_A_LA_MAIN = [
  /\.every\(\(?(m|mot|w|t)\)? => (?:[a-z][\w.]*|\w[\w.]*\([^=]*\))\.includes\(\1\)/, // mots.every((m) => texte.includes(m))
  /(?:norm\w*|sans(?:Accents?|Espaces|Points)|SANS_ACCENT|cle(?:Texte|Nom)?|nomSimple|plat|compacter|toLowerCase|toLocaleLowerCase)\([^;]*?\)\.(?:includes|indexOf|startsWith|search|match)\(/i, // sansAccents(nom).includes(q)
  /\b[a-z]\w*\.(?:includes|indexOf|startsWith|search)\((?:q|mot|motif|recherche|saisie|cherche|cherché|terme|aiguille|requete)(?:\)|\.)/, // texte.includes(q)
  /\bilike\b/, // un filtre texte fait par la base
];
/** Dossiers sans recherche tapée par quelqu'un : la lecture des documents (PDF, Excel, bulletins, balances) et les étiquettes des workflows. */
const HORS_RECHERCHE = ['functions/src/base/lecture-factures/', 'functions/src/excel-commun/', 'functions/src/previsionnel/', 'functions-plateforme/src/etiquettes.js'];
/** Les comparaisons qui restent, une à une, avec leur raison. `extrait` : un morceau de la ligne. En ajouter une demande une vraie raison ; une recherche de texte passe par correspondSaisie. */
const NUMERO = 'un numéro ou un code, comparé comme il est écrit';
const VILLE = 'pas une recherche : la ville est-elle déjà dans le nom affiché ?';
const MEME_NOM = 'pas une recherche : les factures du MÊME fournisseur (nom exact, sans la casse)';
const PORTE = 'la traduction de l’opérateur, pas une recherche';
const MOTIF = 'le motif d’avant, passé à filtreTexte (base/filtre-texte.js)';
const RANG = 'classement des résultats, sur les mêmes formesDeSaisie et sansPoints';
const PERMIS = [
  ['js/os/dictee.js', 'morceau.toLowerCase().startsWith(t.toLowerCase())', 'dictée : un morceau qui répète le précédent le remplace, pas une recherche'],
  ['js/modules/achatscommun/chantiers-logique.js', "includes(norm(ville))", VILLE],
  ['js/modules/achatscommun/chantiers-logique.js', "normaliser(x.code ?? '').includes(code)", NUMERO],
  ['js/modules/achatsfactures/agences.js', "includes(norm(ville))", VILLE],
  ['js/modules/tableauachats/fournisseurs.js', 'includes(normaliser(a.ville))', VILLE],
  ['js/modules/tableauachats/prix.js', 'includes(normaliser(v))', VILLE],
  ['js/modules/achatsfactures/controles.js', 'court.every((m) => long.includes(m))', 'contrôle du nom du destinataire, pas une recherche'],
  ['js/modules/achatsfactures/logique.js', "normaliser(f.numero ?? '').includes(normaliser(c.numero))", NUMERO],
  ['js/modules/achatsfournisseurs/logique.js', 'sansEspaces(i).includes(sansEspaces(recherche))', 'un IBAN, comparé sans ses espaces'],
  ['js/modules/achatsfournisseurs/logique.js', 'sansEspaces(x.iban).includes(iban)', 'un IBAN, comparé sans ses espaces'],
  ['js/modules/achatsfactures/donnees-examiner.js', "['fournisseur', 'ilike', String(nom)]", MEME_NOM],
  ['js/modules/achatsfactures/lectures-page.js', "['fournisseur', 'ilike', String(f.fournisseur)]", MEME_NOM],
  ['js/modules/courrier/logique.js', 'requis.every((m) => actifs.includes(m))', 'des modules allumés, pas du texte'],
  ['js/modules/devis/vocabulaire.js', 'mots.every((m) => motsRegle.includes(m))', 'le dictionnaire comprend une phrase, il ne cherche pas dans une liste'],
  ['js/modules/rdv/logique.js', 'includes(normaliserSms(mentionStop(parametres)))', 'la mention STOP est-elle déjà dans le SMS ?'],
  ['js/modules/crm/logique.js', 'norm.indexOf(mot)', 'le gras des lettres trouvées'],
  ['js/modules/crm/logique.js', 'nu.includes(mot)', 'le gras des lettres trouvées'],
  ['js/modules/crm/logique.js', 'mots.every((m) => botte.includes(m))', RANG],
  ['js/modules/crm/logique.js', 'mots.every((m) => lib.includes(m))', RANG],
  ['functions/src/base/recherche-achats.js', 'compacter(n).includes(compact)', NUMERO],
  ['functions/src/base/recherche-achats.js', 'compacter(n).startsWith(compact)', NUMERO],
  ['functions/src/base/recherche-achats.js', 'mots.every((m) => tout.includes(m))', RANG],
  ['functions/src/base/recherche-achats.js', 's.startsWith(q)', RANG],
  ['functions/src/base/filtre-texte.js', 'n.toLowerCase().includes(brut)', 'ce que la base trouverait seule'],
  ['functions/src/base/assistant-achats.js', 'const motifExact =', MEME_NOM],
  ['functions/src/base/assistant-achats.js', 'const motifNomExact =', MEME_NOM],
  ['functions/src/base/assistant-achats.js', 'const motifContient =', MOTIF],
  ['functions/src/base/devis-base.js', 'const motifContient =', MOTIF],
  ['functions/src/base/tiers-envoi.js', 'comptesTitulaires.map((c) => String(c).toLowerCase()).includes(qui)', 'pas une recherche : la personne est-elle un compte titulaire (adresse entière) ?'],
  ['js/os/supabase.js', "ilike: 'ilike'", PORTE],
  ['js/os/supabase.js', "op === 'ilike'", PORTE],
  ['functions/src/base/relecture-facture.js', 'court.every((m) => long.includes(m))', 'la même ligne de facture lue deux fois (deux libellés comparés), pas une recherche'],
  ['functions/src/base/compteurs-menu.js', "'ilike'", PORTE],
  ['functions/src/base/porte-requetes.js', "'ilike'", PORTE],
  ['functions/src/base/porte-requetes.js', 'includes(MIME_OBJET)', 'le type d’une réponse'],
].map(([fichier, extrait, raison]) => ({ fichier, extrait, raison }));
const estPermis = (f, ligne) => PERMIS.some((p) => p.fichier === f && ligne.includes(p.extrait));
/** Un filtre `ilike` « contient » doit passer par filtreTexte, jamais être posé seul. */
const MOTIF_SEUL = /'[\w]+', motifContient\(/;

/** Les fichiers qui offrent un champ de recherche ou une liste à saisie, et ce qui compare. Un champ neuf s'ajoute ICI : le nom de sa ligne dans LISTES, ou « = » puis ce qui compare. */
const CHAMPS = {
  'js/modules/achatsarticles/ecran.js': 'Articles',
  'js/modules/achatschantiers/ecran.js': 'Chantiers',
  'js/modules/achatscommun/creation-tiers.js': 'Clients proposés',
  'js/modules/achatscommun/fenetre-chantier.js': 'Clients proposés',
  'js/modules/achatscommun/fiche.js': 'Clients proposés',
  'js/modules/achatscommun/negociation-fournisseur-simple-vue.js': 'Négociations d’un fournisseur',
  'js/modules/achatscommun/nouveau-chantier.js': 'Clients proposés',
  'js/modules/achatsfactures/affectation-etape.js': 'Affectation : chantiers',
  'js/modules/achatsfactures/bl-etape.js': 'BL d’une ligne',
  'js/modules/achatsfactures/bl-habitudes-reglages.js': '= correspondSaisie',
  'js/modules/achatsfactures/bons-liste.js': 'Bons de livraison',
  'js/modules/achatsfactures/categories-reglages.js': '= correspondSaisie',
  'js/modules/achatsfactures/comptes-etape.js': 'Comptes d’une facture',
  'js/modules/achatsfactures/comptes-reglages.js': '= correspondSaisie',
  'js/modules/achatsfactures/ecran.js': 'Factures',
  'js/modules/achatsfactures/examiner.js': 'Agences et chantiers d’une facture',
  'js/modules/achatsfactures/fenetres.js': 'Agences et chantiers d’une facture',
  'js/modules/achatsfactures/fiche-bon.js': 'Saisie à la main : fournisseur sous son nom court', // fiche d'un bon : les mêmes listes et la même comparaison que la saisie à la main (resultats, chantiersProposes)
  'js/modules/achatsfactures/saisie-main.js': 'Saisie à la main : fournisseur sous son nom court', // fournisseur, agence et chantier : tous par filtrerOptions
  'js/modules/achatsfactures/personnes-lues.js': '=correspondSaisie dans le fichier', // « Qui est-ce ? » (220)
  'js/modules/achatsfournisseurs/ecran.js': 'Fournisseurs',
  'js/modules/courrier/ecran-liste.js': 'Courrier',
  'js/modules/crm/barre-liste.js': '=le composant, sans comparaison',
  'js/modules/crm/composants.js': 'Champs à suggestions',
  'js/modules/crm/filtres.js': 'Champs à suggestions',
  'js/modules/devis/bibliotheque.js': 'Catalogue',
  'js/modules/devis/bordereau.js': 'Catalogue',
  'js/modules/devis/champ-famille.js': '=correspondSaisie dans le fichier',
  'js/modules/devis/editeur-ecran.js': 'Champs à suggestions',
  'js/modules/devis/editeur-ouvrage.js': 'Catalogue',
  'js/modules/devis/liste-ecran.js': 'Devis',
  'js/modules/devis/saisie-adresses.js': '=la liste du navigateur (datalist) : il compare lui-même des adresses e-mail',
  'js/modules/devis/selecteur-catalogue.js': 'Catalogue',
  'js/modules/devis/vocabulaire-ecran.js': 'Mots appris',
  'js/modules/devisbase/composition-compose.js': '=la recherche approchée de la base (rechercher_articles, pg_trgm)',
  'js/modules/devisbase/ecran.js': 'Catalogue (Devis 0.2.0)',
  'js/modules/devisbase/fiche-article.js': 'Familles (Devis 0.2.0)',
  'js/modules/devisbase/prix-reels.js': '=lister_references, filtre fait par la base (filtreTexte)',
  'js/modules/echeances/ecran-liste.js': 'Échéances',
  'js/modules/echeances/ecran-materiel.js': 'Véhicules et matériel',
  'js/modules/echeances/fenetres.js': '=correspondSaisie dans le fichier',
  'js/modules/echeances/salaries.js': 'Salariés',
  'js/modules/pilotage/filtres-ecran.js': '=correspondSaisie dans le fichier',
  'js/modules/projets/projets.js': 'Projets',
  'js/modules/rdv/creation.js': 'Champs à suggestions',
  'js/modules/rdv/liste.js': 'Rendez-vous',
  'js/modules/regles/etoile-lien.js': '=un menu de trois réglages, sans recherche', // 23/12/2026 : l'étoile par texte lu
  'js/modules/regles/liste-choix.js': '=le composant, sans comparaison', // la liste de choix unique : chaque écran qui l'ouvre (`ouvrirListe(zone, …)`) compare, et reste vérifié ci-dessous
  'js/modules/rentabilite/envoyer.js': 'Envoyer les achats',
  'js/modules/rentabilite/liste.js': 'Rentabilité chantier',
  'js/modules/rentabilite/reglages-tiers.js': 'Rentabilité chantier',
  'js/modules/reseauxsociaux/idees-ecran.js': 'Idées de posts',
  'js/modules/reseauxsociaux/inspirations-ecran.js': 'Inspirations',
  'js/modules/reseauxsociaux/posts-ecran.js': 'Posts',
  'js/modules/reseauxsociaux/relations-ecran.js': 'Relations',
  'js/modules/tableauachats/composants.js': '=correspondSaisie dans le fichier',
  'js/modules/tableauachats/onglet-prix.js': 'Prix et lignes',
  'js/modules/tresorerie/ecran-repetitions.js': 'Trésorerie, dépenses qui reviennent',
  'js/modules/tresorerie/ecran-societes.js': 'Trésorerie, sociétés',
  'js/modules/tresorerie/ecran-tableau.js': 'Trésorerie',
  'js/modules/veille/ecran.js': 'Veille',
  'js/modules/visites/ecran-liste.js': 'Visites',
  'js/modules/visites/gestes.js': '=lister_clients (serveur) : la base compare par tresorerie_reprise_nom, sans accents, points ni espaces', // « Changer de client »
  'js/modules/visites/saisie.js': '=lister_clients (serveur) : la base compare par tresorerie_reprise_nom, sans accents, points ni espaces', // saisie sur téléphone : « Chez quel client ? »
  'js/os/feuille-excel.js': '=correspondSaisie dans le fichier',
  'js/os/historique-gabarit.js': 'Historiques',
  'js/os/journal.js': 'Journal',
  'js/os/liste-a-cases.js': '=correspondSaisie dans le fichier',
  'js/os/shell.js': '=la barre du haut (PR 1371)',
  'js/os/ui.js': '=le composant, sans comparaison',
  // gabarit:debut recherche-ecran
  'js/modules/temoin/ecran-liste.js': 'Fiches témoin',
  // gabarit:recherche-ecran
};

describe('RC4 le verrou', () => {
  test('RC4.1 aucune recherche ne compare à la main : tout passe par correspondSaisie', () => {
    const fautes = [];
    for (const f of CODE) {
      if (f === 'js/modules/crm/recherche-texte.js' || HORS_RECHERCHE.some((d) => f.startsWith(d))) continue;
      sansCommentaires(lire(f)).split('\n').forEach((ligne, i) => { if (MOTIF_SEUL.test(ligne) || (FORMES_A_LA_MAIN.some((r) => r.test(ligne)) && !estPermis(f, ligne))) fautes.push(`${f}:${i + 1} ${ligne.trim().slice(0, 200)}`); });
    }
    assert.deepEqual(fautes, [], 'Une recherche de texte passe par correspondSaisie (js/modules/crm/recherche-texte.js). Si ce n’est pas une recherche, ajoute la ligne à PERMIS avec sa raison.');
  });
  test('RC4.2 le verrou voit les anciennes écritures, et chaque exception sert encore', () => {
    for (const l of ['return mots.every((m) => texte.includes(m));', 'x.filter((c) => sansAccents(c.nom).includes(q))', 'if (normaliser(`${a} ${b}`).includes(article)) return', "o.toLocaleLowerCase('fr').includes(r)", 'return texte.includes(q);', "filtres.push(['nom', `ilike.*${t}*`])"]) assert.ok(FORMES_A_LA_MAIN.some((r) => r.test(l)), l);
    for (const p of PERMIS) assert.ok(p.raison && lire(p.fichier).includes(p.extrait), `exception à retirer : ${p.fichier} « ${p.extrait} »`);
  });
  test('RC4.3 chaque champ de recherche est connu', () => {
    const vus = CODE.filter((f) => f.startsWith('js/') && /type: 'search'|\bchamp(?:De)?Recherche\(|\bbarreListe\(|\bchampIntelligent\(|\bouvrirListe\(zone\b|h\('datalist'/.test(sansCommentaires(lire(f))));
    assert.deepEqual(vus.sort(), Object.keys(CHAMPS).sort(), 'Un écran offre une recherche neuve (ou n’en offre plus) : mets CHAMPS à jour et teste sa comparaison dans LISTES.');
    const noms = new Set(LISTES.map(([n]) => n));
    for (const [f, par] of Object.entries(CHAMPS)) assert.ok(par.startsWith('=') ? !par.includes('correspondSaisie dans') || /correspondSaisie\(/.test(lire(f)) : noms.has(par), `${f} : ${par}`);
  });
  test('RC4.4 le fichier commun est pur, copié au serveur, et une seule définition existe', () => {
    assert.doesNotMatch(lire('js/modules/crm/recherche-texte.js'), /^import /m);
    for (const f of CODE) if (f !== 'js/modules/crm/recherche-texte.js') assert.doesNotMatch(lire(f), /(?:function|const) (?:correspondSaisie|formesDeSaisie|sansPoints)\b/, f);
    assert.equal(lire('functions/partage/recherche-texte.js'), lire('js/modules/crm/recherche-texte.js'));
    assert.equal(lire('functions-plateforme/serveur/partage/recherche-texte.js'), lire('js/modules/crm/recherche-texte.js'));
  });
});
