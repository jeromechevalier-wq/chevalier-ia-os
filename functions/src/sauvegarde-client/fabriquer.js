// Fabrication de la sauvegarde complète du client (spec « sauvegardes et restauration », partie C, PR C1) :
//   Données AAAA-MM/  Factures.xlsx, Tables/*.csv (toutes les tables), Réglages/*.csv (Firestore), Liste des fichiers.csv
//   + la liste des fichiers du coffre (« Fichiers/ »), que le dépôt (PR C2) copiera.
// Appelé par depot.js (PR C2) : `ecrire(chemin, contenu)` est fourni par l'appelant.
// Tout est gardé en mémoire le temps de la fabrication : la mémoire de la future fonction (PR C2) se règle sur la taille réelle, à mesurer.
import { lireBase } from './base.js';
import { lireReglages } from './reglages.js';
import { fichierCsv, cellule } from './csv.js';
import { classeurFactures } from './classeur-factures.js';
import { sansSecrets } from './secrets.js';

export const DOSSIER_FICHIERS = 'Fichiers';
const COLONNE_CHEMIN = /(^|_)(chemin|path)$/;

export const moisDeParis = (date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(date);
const nomDeFichier = (nom) => String(nom).replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').slice(0, 120);
const lireJson = (t) => { try { return JSON.parse(t); } catch { return undefined; } };

/** Tous les textes d'une valeur, à toute profondeur. */
function* textes(v) {
  if (typeof v === 'string') yield v;
  else if (v && typeof v === 'object') for (const x of Object.values(v)) yield* textes(x);
}

/**
 * `interroger` : une connexion à la base ; `firestore` : SDK admin ; `stockage.lister()` → [{ nom, taille, empreinte }] (le coffre DU client, et lui seul).
 * Rend { dossier, tables: [{ nom, lignes }], reglages: [{ nom, documents }], fichiers: [{ nom, chemin, taille, empreinte }], absents, ecartes, nonClasses }.
 * Rien n'est écrit avant que la base, Firestore et la liste du coffre aient été lus en entier.
 */
export async function fabriquerSauvegarde({ interroger, espace, firestore, stockage, maintenant = new Date(), ecrire }) {
  const base = await lireBase(interroger, espace);
  const reglages = await lireReglages(firestore).catch((e) => { throw Object.assign(e, { categorie: 'firestore' }); });
  const coffre = [...await stockage.lister()].filter((f) => !f.nom.endsWith('/')).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const noms = new Set(coffre.map((f) => f.nom));
  const dossier = `Données ${moisDeParis(maintenant)}`;

  // Quel fichier va avec quelle ligne : tout texte égal au nom d'un fichier du coffre, quelle que soit la table (un module neuf suit tout seul).
  const liens = new Map();
  const absents = new Set();
  const noter = (valeur, table, id, colonne) => {
    const nom = valeur.startsWith('gs://') ? valeur.slice(valeur.indexOf('/', 5) + 1) : valeur;
    const present = noms.has(nom);
    if (!present && !(COLONNE_CHEMIN.test(colonne) && nom.includes('/'))) return;
    if (!present) absents.add(nom);
    if (!liens.has(nom)) liens.set(nom, []);
    liens.get(nom).push([table, id, colonne]);
  };

  const sorties = [];
  for (const t of base.tables) {
    const lignes = t.lignes.map((l) => {
      const id = l.id ?? t.clePrimaire.map((c) => l[c]).join(' / ');
      return t.colonnes.map((c) => {
        let v = l[c.nom];
        const json = c.json && v !== null ? lireJson(v) : undefined;
        if (json !== undefined) v = JSON.stringify(sansSecrets(json));
        if (v !== null) for (const x of textes(json === undefined ? v : sansSecrets(json))) noter(x, t.nom, id, c.nom);
        return cellule(v, c.nombre);
      });
    });
    sorties.push([`${dossier}/Tables/${nomDeFichier(t.nom)}.csv`, fichierCsv(t.colonnes.map((c) => c.nom), lignes)]);
  }

  for (const [nom, docs] of [...reglages.collections].sort(([a], [b]) => a.localeCompare(b))) {
    const champs = [...new Set(docs.flatMap((d) => Object.keys(d.donnees)))].sort();
    const lignes = docs.map((d) => {
      for (const champ of Object.keys(d.donnees)) for (const x of textes(d.donnees[champ])) noter(x, nom, d.chemin, champ);
      return [cellule(d.chemin), ...champs.map((c) => {
        const v = d.donnees[c];
        return v !== null && typeof v === 'object' ? cellule(JSON.stringify(v)) : cellule(v, typeof v === 'number');
      })];
    });
    sorties.push([`${dossier}/Réglages/${nomDeFichier(nom)}.csv`, fichierCsv(['chemin du document', ...champs], lignes)]);
  }

  const pdfs = new Map();
  for (const { facture_id: id, fichier_path: chemin } of base.pdfs) {
    const nom = noms.has(chemin) ? `${DOSSIER_FICHIERS}/${chemin}` : `${chemin} (fichier introuvable)`;
    if (!pdfs.has(id)) pdfs.set(id, new Set());
    pdfs.get(id).add(nom);
  }
  sorties.push([`${dossier}/Factures.xlsx`, classeurFactures(base.factures.map((f) => ({ ...f, fichiers: [...(pdfs.get(f.id) ?? [])] })))]);

  const listeDesFichiers = [...coffre.map((f) => f.nom), ...[...absents].sort()].flatMap((nom) => (liens.get(nom) ?? [['', '', '']])
    .map(([table, id, colonne]) => [`${DOSSIER_FICHIERS}/${nom}`, noms.has(nom) ? 'oui' : 'non', table, id, colonne].map((v) => cellule(v))));
  sorties.push([`${dossier}/Liste des fichiers.csv`, fichierCsv(['Fichier', 'Présent', 'Table ou réglage', 'Ligne', 'Colonne'], listeDesFichiers)]);

  for (const [chemin, contenu] of sorties) await ecrire(chemin, contenu);
  return {
    dossier,
    tables: base.tables.map((t) => ({ nom: t.nom, lignes: t.lignes.length })),
    reglages: [...reglages.collections].map(([nom, docs]) => ({ nom, documents: docs.length })),
    fichiers: coffre.map((f) => ({ ...f, chemin: `${DOSSIER_FICHIERS}/${f.nom}` })),
    absents: [...absents],
    ecartes: [...base.ecartees, ...reglages.ecartees],
    nonClasses: base.nonClassees,
  };
}
