// Module Échéances : les trois tableaux lisibles de Réglages › Échéances › Sauvegarde (échéances, véhicules et matériel, salariés), sans aucun filtre d'écran.
// Ils reprennent les colonnes des listes (plus l'état de la fiche et « Actif ») : tout est dedans, retirées, remplacées, manquantes et désactivés compris. Lecture seule.
import { construireCsv } from '../../os/csv.js';
import { telechargerCsv } from '../../os/telecharger-csv.js';
import { toast } from '../../os/ui.js';
import { donnees } from './donnees.js';
import { TYPES_OBJETS, dateFr, moisCourant, lignesExport, texteAFaireObjet } from './logique.js';
import { ligneManquante } from './vues-regles.js';
import { lignesSalaries, lignesExportSalaries } from './salaries-logique.js';

export const TEXTE_TRONQUE = 'La liste est trop longue pour être lue en entier : le fichier est incomplet.';

const etatFiche = (f) => (f.manquant ? 'Manquante' : f.etat === 'retiree' ? 'Retirée' : f.etat === 'remplacee' ? 'Remplacée' : 'En cours');

export async function fichierEcheances({ lire = donnees.liste } = {}) {
  const r = await lire();
  const lignes = [...(r.fiches ?? []), ...(r.manquants ?? []).map(ligneManquante)];
  const x = lignesExport(lignes);
  return { nom: `echeances-${moisCourant()}.csv`, contenu: construireCsv([...x.entetes, 'État de la fiche'], x.lignes.map((l, i) => [...l, etatFiche(lignes[i])])), nombre: lignes.length, tronque: r.tronque === true };
}

export async function fichierMateriel({ lire = donnees.objets } = {}) {
  const r = await lire();
  const objets = r.objets ?? [];
  return {
    nom: 'vehicules-et-materiel.csv',
    contenu: construireCsv(['Nom', 'Type', 'Plaque', 'Prochaine échéance', 'À faire', 'Remarque', 'Actif'],
      objets.map((o) => [o.nom, TYPES_OBJETS[o.type], o.plaque ?? '', o.prochaine ? dateFr(o.prochaine.date_fin) : '', texteAFaireObjet(o), o.prochaine ? '' : 'Aucune échéance avec une date', o.actif ? 'Oui' : 'Non'])),
    nombre: objets.length, tronque: r.tronque === true,
  };
}

export async function fichierSalaries({ lire = donnees.salaries, lireListe = donnees.liste } = {}) {
  const [r, liste] = await Promise.all([lire(), lireListe()]);
  const x = lignesExportSalaries(lignesSalaries(r.salaries ?? [], liste.fiches ?? []));
  return { nom: 'salaries.csv', contenu: construireCsv(x.entetes, x.lignes), nombre: x.lignes.length, tronque: r.tronque === true || liste.tronque === true };
}

/** Lit puis télécharge un des trois fichiers. Renvoie true s'il est parti ; un échec de lecture est remis à `surErreur`. */
export async function exporterTableau(fabriquer, { telecharger = telechargerCsv, prevenir = toast, surErreur } = {}) {
  try {
    const { nom, contenu, nombre, tronque } = await fabriquer();
    if (!nombre) { prevenir('Rien à exporter'); return false; }
    telecharger(nom, contenu);
    prevenir(tronque ? `Fichier téléchargé. ${TEXTE_TRONQUE}` : 'Fichier téléchargé', tronque ? { type: 'erreur', duree: 8000 } : undefined);
    return true;
  } catch (e) {
    console.warn('Échéances : export impossible', e?.codeServeur ?? e?.message);
    surErreur?.(e);
    return false;
  }
}
