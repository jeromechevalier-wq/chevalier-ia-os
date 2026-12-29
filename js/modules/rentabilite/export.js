// Module « Rentabilité chantier » : Réglages > Sauvegarde. Deux fichiers pour tableur, sans filtre d'écran : tous les chantiers avec leur marge (archivés compris) et toutes les heures enregistrées.
// Lecture seule. Les boutons « Exporter » des écrans « Chantier » et « Heures de la semaine » sont ici (lot C) ; une lecture incomplète est dite, jamais un fichier tronqué en silence.
import { h, icone, toast } from '../../os/ui.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { texteAcces } from '../achatscommun/etat.js';
import { construireCsv } from '../../os/csv.js';
import { telechargerCsv } from '../../os/telecharger-csv.js';
import { dateFr } from '../achatscommun/dates.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { ENTETES_CSV, rangee } from './liste-logique.js';
import { ENTETES_CSV_HEURES, lireChantier, lireOuvrier } from './heures-logique.js';
import { nombre } from './fiche-logique.js';

export const TEXTE_INCOMPLET = 'La lecture est incomplète : le fichier ne contient pas tout.';
export const TEXTE_PAS_INSTALLE = 'Ces données ne sont pas encore installées dans ta base.';
const TEXTE_ECHEC = 'Export impossible : vérifie ta connexion à la base, puis réessaie.';

const jourDeParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const lesDonnees = () => creerDonnees({ client: clientBase, actions: actionsBase });

/** Tous les chantiers, archivés compris, avec leur marge : les colonnes du tableau plus « Archivé ». { nom, contenu, nombre, incomplet }. Lève l'erreur de lecture. */
export async function fichierRentabilite({ donnees = lesDonnees(), jour = jourDeParis() } = {}) {
  const r = await donnees.lireChantiers();
  let mode = null;
  try { mode = await donnees.lireMode(); } catch (e) { console.warn('Rentabilité : mode non lu', e?.code ?? e?.message); }
  let relies = null;
  if (mode === 'relie' || r.lignes.some((c) => c.mode === 'relie')) {
    try { relies = new Set((await donnees.lireHeures()).map((x) => String(x.chantier_id))); } catch (e) { console.warn('Rentabilité : chantiers reliés non lus', e?.code ?? e?.message); }
  }
  const comptee = mode === 'autonome' ? await donnees.heuresInstallees() : true;
  const lignes = r.lignes.map((c) => {
    const x = rangee(c, { relies, comptee });
    return [x.code, x.nom, x.client, x.statutFr, x.vendu.n, x.achats.n, x.mainOeuvre.n, x.marge.n, x.margePct.n === null ? null : { nombre: x.margePct.n, decimales: 1 }, c.archive === true ? 'Oui' : 'Non'];
  });
  return { nom: `rentabilite-chantiers-${jour}.csv`, contenu: construireCsv([...ENTETES_CSV, 'Archivé'], lignes), nombre: lignes.length, incomplet: r.tronque === true };
}

/** Toutes les heures enregistrées (une ligne par jour, personne et chantier). { nom, contenu, nombre, incomplet }. Lève l'erreur de lecture. */
export async function fichierToutesLesHeures({ donnees = lesDonnees(), jour = jourDeParis() } = {}) {
  const [heures, personnes, chantiers] = await Promise.all([donnees.lireToutesLesHeures(), donnees.lireOuvriers(), donnees.lireChantiers()]);
  const noms = new Map(personnes.map(lireOuvrier).map((o) => [o.id, o.nom]));
  const libelles = new Map(chantiers.lignes.map(lireChantier).map((c) => [c.id, c.libelle]));
  const lignes = heures.lignes.filter((c) => (nombre(c.heures) ?? 0) > 0)
    .map((c) => ({ personne: noms.get(String(c.personne_id)) || String(c.personne ?? ''), chantier: libelles.get(String(c.chantier_id)) ?? 'Chantier', jour: String(c.jour).slice(0, 10), heures: nombre(c.heures), cout: nombre(c.cout_ht) }))
    .sort((a, b) => a.personne.localeCompare(b.personne, 'fr', { numeric: true }) || a.chantier.localeCompare(b.chantier, 'fr', { numeric: true }) || a.jour.localeCompare(b.jour));
  return {
    nom: `heures-${jour}.csv`, contenu: construireCsv([...ENTETES_CSV_HEURES], lignes.map((l) => [l.personne, l.chantier, dateFr(l.jour), l.heures, l.cout])),
    nombre: lignes.length, incomplet: heures.tronque === true || chantiers.tronque === true,
  };
}

/** Lit puis télécharge un des deux fichiers. Renvoie true s'il est parti ; ne lève jamais. `verifier` se remplace dans les tests. */
export async function exporterFichierRentabilite(fabriquer, { verifier = () => verifierAcces(), telecharger = telechargerCsv, prevenir = toast } = {}) {
  try {
    const { etat } = await verifier();
    if (etat !== 'connecte') { prevenir(texteAcces(etat), { type: 'erreur' }); return false; }
    const { nom, contenu, nombre: n, incomplet } = await fabriquer();
    if (!n && !incomplet) { prevenir('Rien à exporter'); return false; }
    telecharger(nom, contenu);
    prevenir(incomplet ? `Fichier téléchargé. ${TEXTE_INCOMPLET}` : 'Fichier téléchargé', incomplet ? { type: 'erreur', duree: 8000 } : undefined);
    return true;
  } catch (e) {
    console.warn('Export de la rentabilité impossible', e?.code ?? e?.codeServeur ?? e?.message);
    prevenir(vueAbsenteDeLaBase(e) ? TEXTE_PAS_INSTALLE : TEXTE_ECHEC, { type: 'erreur' });
    return false;
  }
}

export function reglagesExportRentabilite(page) {
  const bouton = (action, libelle, fabriquer) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action, lecteurPermis: '' }, onclick: () => exporterFichierRentabilite(fabriquer) },
    icone('download', { taille: 16 }), libelle);
  page.append(h('section', { class: 'carte-section', id: 'reglages-rentabilite-sauvegarde' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Des fichiers pour Excel : tous les chantiers avec leur marge (archivés compris) et toutes les heures enregistrées.'),
    h('div', { class: 'ligne-boutons' }, bouton('exporter-rentabilite', 'Exporter les chantiers', () => fichierRentabilite()), bouton('exporter-toutes-heures', 'Exporter les heures', () => fichierToutesLesHeures()))));
}
