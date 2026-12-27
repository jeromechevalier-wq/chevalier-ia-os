// Module témoin : logique pure des écrans (filtres, tri, saisie, adresse, sauvegarde). Sans navigateur ni réseau. Données inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/temoin/logique.js';
import { requeteDeEtat, etatDeRequete } from '../js/modules/temoin/adresse.js';
import { rassemblerFiches, NOM_FICHIER } from '../js/modules/temoin/export.js';

const f = (nom, jour, montant, etat = 'a_faire') => ({ id: nom, nom, jour, montant, etat });
const FICHES = [f('Atelier du bois', '2026-12-03', 1250.5), f('Bureau X.Y.Z. Négoce', '2026-12-20', 480, 'fait'), f('Chantier de la gare', '2026-11-15', 100), f('Dépôt nord', '2026-12-10', 3200, 'fait')];
const noms = (l) => l.map((x) => x.nom);

describe('témoin : filtres et recherche', () => {
  test('sans filtre ni recherche : tout', () => {
    assert.equal(L.filtrer(FICHES).length, 4);
    assert.equal(L.filtrer([]).length, 0);
  });
  test('la recherche compare comme partout : un sigle se trouve sans ses points, les accents ne comptent pas', () => {
    assert.deepEqual(noms(L.filtrer(FICHES, L.FILTRES_VIDES, 'xyz')), ['Bureau X.Y.Z. Négoce']);
    assert.deepEqual(noms(L.filtrer(FICHES, L.FILTRES_VIDES, 'depot')), ['Dépôt nord']);
    assert.deepEqual(L.filtrer(FICHES, L.FILTRES_VIDES, 'introuvable'), []);
  });
  test('filtres par colonne : nom, dates (bornes comprises), état ; ils se cumulent avec la recherche', () => {
    assert.deepEqual(noms(L.filtrer(FICHES, { ...L.FILTRES_VIDES, nom: 'gare' })), ['Chantier de la gare']);
    assert.deepEqual(noms(L.filtrer(FICHES, { ...L.FILTRES_VIDES, du: '2026-12-03', au: '2026-12-10' })), ['Atelier du bois', 'Dépôt nord']);
    assert.deepEqual(noms(L.filtrer(FICHES, { ...L.FILTRES_VIDES, au: '2026-11-30' })), ['Chantier de la gare']);
    assert.deepEqual(noms(L.filtrer(FICHES, { ...L.FILTRES_VIDES, etat: 'fait' })), ['Bureau X.Y.Z. Négoce', 'Dépôt nord']);
    assert.deepEqual(noms(L.filtrer(FICHES, { ...L.FILTRES_VIDES, etat: 'fait' }, 'nord')), ['Dépôt nord']);
  });
  test('une fiche sans date sort dès qu’une borne de date est posée', () => {
    const sans = [f('Sans date', null, 100)];
    assert.equal(L.filtrer(sans).length, 1);
    assert.equal(L.filtrer(sans, { ...L.FILTRES_VIDES, du: '2026-01-01' }).length, 0);
  });
  test('les colonnes filtrées et leur nombre (une colonne pour les deux bornes de date)', () => {
    assert.deepEqual(L.colonnesFiltrees(L.FILTRES_VIDES), []);
    assert.deepEqual(L.colonnesFiltrees({ nom: ' a ', du: '2026-01-01', au: '2026-02-01', etat: 'fait' }), ['nom', 'jour', 'etat']);
    assert.equal(L.nombreFiltres({ ...L.FILTRES_VIDES, au: '2026-02-01' }), 1);
    assert.equal(L.nombreFiltres({ ...L.FILTRES_VIDES, nom: '   ' }), 0);
  });
});

describe('témoin : tri', () => {
  test('départ : la date la plus récente en premier ; la liste reçue n’est pas modifiée', () => {
    const avant = noms(FICHES);
    assert.deepEqual(noms(L.trier(FICHES)), ['Bureau X.Y.Z. Négoce', 'Dépôt nord', 'Atelier du bois', 'Chantier de la gare']);
    assert.deepEqual(noms(FICHES), avant);
  });
  test('par nom, par montant (nombres, pas textes), par état ; critère inconnu : la date', () => {
    assert.deepEqual(noms(L.trier(FICHES, { critere: 'nom', sens: 'asc' })), ['Atelier du bois', 'Bureau X.Y.Z. Négoce', 'Chantier de la gare', 'Dépôt nord']);
    assert.deepEqual(L.trier(FICHES, { critere: 'montant', sens: 'asc' }).map((x) => x.montant), [100, 480, 1250.5, 3200]);
    assert.deepEqual(L.trier(FICHES, { critere: 'etat', sens: 'asc' }).map((x) => x.etat), ['a_faire', 'a_faire', 'fait', 'fait']);
    assert.deepEqual(noms(L.trier(FICHES, { critere: 'inconnu', sens: 'desc' })), noms(L.trier(FICHES)));
  });
  test('tri stable : à valeur égale, l’ordre reçu reste', () => {
    const egales = [f('B', '2026-01-01', 100), f('A', '2026-01-01', 100)];
    assert.deepEqual(noms(L.trier(egales, { critere: 'montant', sens: 'asc' })), ['B', 'A']);
  });
  test('clic sur un en-tête : une autre colonne commence par croissant, la même change de sens', () => {
    assert.deepEqual(L.triSuivant(L.TRI_DEPART, 'nom'), { critere: 'nom', sens: 'asc' });
    assert.deepEqual(L.triSuivant({ critere: 'nom', sens: 'asc' }, 'nom'), { critere: 'nom', sens: 'desc' });
    assert.deepEqual(L.triSuivant({ critere: 'nom', sens: 'desc' }, 'nom'), { critere: 'nom', sens: 'asc' });
  });
});

describe('témoin : saisie de la fenêtre', () => {
  test('date : jj/mm/aaaa → AAAA-MM-JJ ; vide ; une date qui n’existe pas est refusée', () => {
    assert.equal(L.lireJour('27/12/2026'), '2026-12-27');
    assert.equal(L.lireJour(' 1/2/2026 '), '2026-02-01');
    assert.equal(L.lireJour(''), '');
    for (const faux of ['31/02/2026', '2026-12-27', '12/2026', 'demain', '00/01/2026']) assert.equal(L.lireJour(faux), null, faux);
  });
  test('montant : virgule ou point, espaces, signe € ; vide ; un texte est refusé', () => {
    assert.equal(L.lireMontant('150,50'), 150.5);
    assert.equal(L.lireMontant('1 250.5 €'), 1250.5);
    assert.equal(L.lireMontant('100'), 100);
    assert.equal(L.lireMontant('  '), '');
    for (const faux of ['cent', '1,2,3', '12e3']) assert.equal(L.lireMontant(faux), null, faux);
  });
  test('saisie valide : les champs prêts pour la porte (nom sans espaces autour, jour AAAA-MM-JJ, montant en euros)', () => {
    assert.deepEqual(L.validerSaisie({ nom: '  Essai ', jour: '27/12/2026', montant: '150,50' }), { ok: true, champs: { nom: 'Essai', jour: '2026-12-27', montant: 150.5 } });
    assert.deepEqual(L.validerSaisie({ nom: 'Zéro', jour: '01/01/2026', montant: '0' }).champs.montant, 0);
  });
  test('saisie refusée : le premier champ en cause et sa phrase', () => {
    const cas = [
      [{ nom: '  ', jour: '27/12/2026', montant: '100' }, 'nom'],
      [{ nom: 'x'.repeat(L.NOM_MAX + 1), jour: '27/12/2026', montant: '100' }, 'nom'],
      [{ nom: 'A', jour: '', montant: '100' }, 'jour'],
      [{ nom: 'A', jour: '31/02/2026', montant: '100' }, 'jour'],
      [{ nom: 'A', jour: '27/12/2026', montant: '' }, 'montant'],
      [{ nom: 'A', jour: '27/12/2026', montant: 'cent' }, 'montant'],
      [{ nom: 'A', jour: '27/12/2026', montant: '-1' }, 'montant'],
      [{ nom: 'A', jour: '27/12/2026', montant: '1000000,01' }, 'montant'],
      [undefined, 'nom'],
    ];
    for (const [saisie, champ] of cas) {
      const r = L.validerSaisie(saisie);
      assert.equal(r.ok, false, JSON.stringify(saisie));
      assert.equal(r.champ, champ, JSON.stringify(saisie));
      assert.ok(r.texte.length > 5 && !/undefined|null|NaN/.test(r.texte));
    }
  });
  test('le bouton « Enregistrer » s’allume quand les trois champs ont quelque chose', () => {
    assert.equal(L.saisieRemplie({ nom: 'A', jour: '1', montant: '1' }), true);
    assert.equal(L.saisieRemplie({ nom: 'A', jour: ' ', montant: '1' }), false);
    assert.equal(L.saisieRemplie(), false);
  });
  test('phrases de compte : singulier, pluriel, zéro', () => {
    assert.equal(L.compteTexte(0), '0 fiche');
    assert.equal(L.compteTexte(1), '1 fiche');
    assert.equal(L.compteTexte(4), '4 fiches');
    assert.equal(L.piedTexte(0), '0 élément');
    assert.equal(L.piedTexte(1), '1 à 1 sur 1 élément');
    assert.equal(L.piedTexte(4), '1 à 4 sur 4 éléments');
  });
});

describe('témoin : l’état de la liste dans l’adresse', () => {
  test('état de départ : adresse nue ; il se relit tel quel', () => {
    assert.equal(requeteDeEtat({ filtres: { ...L.FILTRES_VIDES }, tri: { ...L.TRI_DEPART }, recherche: '' }), '');
    assert.deepEqual(etatDeRequete(''), { filtres: { ...L.FILTRES_VIDES }, tri: { ...L.TRI_DEPART }, recherche: '' });
  });
  test('aller-retour : filtres, tri et recherche reviennent identiques', () => {
    const etat = { filtres: { nom: 'gare', du: '2026-12-01', au: '2026-12-15', etat: 'fait' }, tri: { critere: 'montant', sens: 'asc' }, recherche: 'x.y.z' };
    assert.deepEqual(etatDeRequete(requeteDeEtat(etat)), etat);
  });
  test('une adresse trafiquée ne casse rien : valeur inconnue = valeur de départ', () => {
    const lu = etatDeRequete('tri=prix&sens=haut&etat=perdu&du=31-02&q=bois');
    assert.deepEqual(lu.tri, { ...L.TRI_DEPART });
    assert.equal(lu.filtres.etat, '');
    assert.equal(lu.filtres.du, '');
    assert.equal(lu.recherche, 'bois');
  });
});

describe('témoin : sauvegarde (Réglages)', () => {
  test('toutes les fiches lues, leurs cinq champs seulement, et la date de l’export', async () => {
    const sortie = await rassemblerFiches({ exporter: async () => [{ ...FICHES[0], interne: 'x' }] }, new Date('2026-12-27T10:00:00Z'));
    assert.deepEqual(sortie, { exporte_le: '2026-12-27T10:00:00.000Z', fiches: [{ id: 'Atelier du bois', nom: 'Atelier du bois', jour: '2026-12-03', montant: 1250.5, etat: 'a_faire' }] });
    assert.equal(NOM_FICHIER, 'fiches-temoin.json');
  });
  test('cas vide : un fichier avec une liste vide ; lecture en échec : rien n’est rendu', async () => {
    assert.deepEqual((await rassemblerFiches({ exporter: async () => [] })).fiches, []);
    await assert.rejects(rassemblerFiches({ exporter: async () => { throw new Error('panne'); } }), /panne/);
  });
});

describe('témoin : forme du module', () => {
  const DOSSIER = new URL('../js/modules/temoin/', import.meta.url);
  const lire = (nom) => readFileSync(new URL(nom, DOSSIER), 'utf8');
  const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  test('les fichiers attendus, et eux seuls', () => {
    assert.deepEqual(readdirSync(DOSSIER).sort(), ['adresse.js', 'deploiement.js', 'donnees.js', 'ecran-liste.js', 'ecrans.js', 'export.js', 'fenetre.js', 'fiche.js', 'filtres.js', 'index.js', 'logique.js', 'reglages.js']);
  });
  test('seul donnees.js parle à la base, par la porte, et seulement par les cinq actions `temoin_*`', () => {
    for (const nom of readdirSync(DOSSIER)) {
      const code = sansCommentaires(lire(nom));
      assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|httpsCallable|firebase-firestore|localStorage|sessionStorage/, nom);
      if (nom !== 'donnees.js') assert.doesNotMatch(code, /clientBase\(/, nom);
    }
    assert.match(lire('donnees.js'), /clientBase\(\)\.action\(`temoin_\$\{nom\}`, corps\)/);
    assert.deepEqual([...L.ACTIONS], ['lire_liste', 'lire_fiche', 'exporter', 'ajouter', 'retirer']);
    assert.match(lire('donnees.js'), /if \(!ACTIONS\.includes\(nom\)\) throw/);
  });
  test('une écriture part toujours avec `confirme: true`', () => {
    const code = lire('donnees.js');
    assert.match(code, /const ecrire = \(nom, corps\) => action\(nom, \{ \.\.\.corps, confirme: true \}\)/);
    assert.match(code, /ajouter: async \(champs\) => \(await ecrire\('ajouter'/);
    assert.match(code, /retirer: \(fiche_id\) => ecrire\('retirer'/);
  });
  test('ni PDF, ni photo, ni e-mail ; aucun bouton d’action dans la liste (« + Nouveau » est la seule porte)', () => {
    for (const nom of readdirSync(DOSSIER)) assert.doesNotMatch(sansCommentaires(lire(nom)), /pdf|photo|mailto|courriel|e-mail/i, nom);
    assert.doesNotMatch(lire('ecran-liste.js'), /bouton-principal/);
    assert.match(lire('index.js'), /export const creationsDuModule = actionsRapides/);
  });
  test('la feuille de style n’écrit ni couleur ni taille en dur : seulement des variables', () => {
    const css = readFileSync(new URL('../css/temoin.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(|\d(px|rem|em|pt)\b|@media/i);
    const jetons = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8');
    for (const [, v] of css.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(jetons.includes(`${v}:`), `variable inconnue de css/tokens.css : ${v}`);
  });
});
