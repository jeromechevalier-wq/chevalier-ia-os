// « Heures de la semaine » (L2-B) : LOGIQUE PURE (aucun écran, aucun réseau). La semaine, les lignes de la grille (une personne sur un chantier), la lecture d'une saisie,
// les totaux, ce qui a changé, la recopie de la semaine d'avant. Une case enregistrée et inchangée garde le coût rangé par la base ; une case neuve ou changée est
// estimée au taux en cours, le temps de l'enregistrement : la grille est ensuite relue.
import { construireCsv } from '../achatscommun/csv.js';
import { dateFr } from '../achatscommun/dates.js';
import { euros, nombre } from './fiche-logique.js';

export const TEXTES_HEURES = Object.freeze({
  onglet: 'Heures de la semaine',
  precedente: 'Semaine précédente',
  suivante: 'Semaine suivante',
  recopier: 'Recopier la semaine d\'avant',
  dejaDesHeures: 'Cette semaine a déjà des heures.',
  avantVide: 'Aucune heure la semaine d\'avant.',
  enregistrer: 'Enregistrer la semaine',
  enregistreA: 'Enregistré à ',
  saisieInvalide: 'Les heures d\'un jour vont de 0 à 24, par quart d\'heure.',
  personne: 'Personne',
  chantier: 'Chantier',
  total: 'Total',
  cout: 'Coût',
  totalSemaine: 'Total de la semaine',
  ajouterChantier: '+ Ajouter un chantier à une personne',
  ajouterPersonne: '+ Ajouter une personne',
  rienAAjouter: 'Toutes les personnes sont déjà dans la grille.',
  aucunChantier: 'Aucun autre chantier ouvert.',
  personneDabord: 'Ajoute d\'abord une personne.',
  choisirPersonne: 'Choisir une personne',
  choisirChantier: 'Choisir un chantier',
  chercherPersonne: 'Chercher une personne',
  chercherChantier: 'Chercher un chantier',
  introuvable: 'Rien ne correspond.',
  pasDeTaux: 'Pas de taux',
  bulleSansTaux: 'Pas de taux : les heures de cette personne ne peuvent pas être saisies. Donne-lui un taux dans les Réglages.',
  ouvrirReglages: 'Ouvrir les Réglages',
  explication: 'Une ligne = une personne sur un chantier. Une case = les heures d\'un jour (par quart d\'heure : 7,5 ou 7,25). Les personnes sont celles du répertoire qui portent l\'étiquette « salarié ». Le coût = heures × taux de la personne, gardé tel quel au moment de la saisie.',
  semaineVide: 'Aucune heure saisie cette semaine.',
  aucunSalarie: 'Aucune personne à qui donner des heures. Ajoute-les dans les Réglages.',
  erreur: 'Les heures n\'ont pas pu être lues.',
  pasInstalle: 'Les heures ne sont pas encore installées dans cet espace.',
  quitter: 'Les heures de la semaine ne sont pas enregistrées.',
  changerTitre: 'Heures non enregistrées',
  changerTexte: 'Les heures de cette semaine ne sont pas enregistrées.',
  nonEnregistrer: 'Ne pas enregistrer',
  annuler: 'Annuler',
  exporte: 'Export téléchargé',
  rienAExporter: 'Rien d\'enregistré à exporter',
});

const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const enDate = (iso) => new Date(`${iso}T00:00:00Z`);
export const decaler = (iso, n) => { const d = enDate(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Le lundi de la semaine d'un jour « AAAA-MM-JJ ». */
export const lundiDe = (iso) => decaler(iso, -((enDate(iso).getUTCDay() + 6) % 7));
export const joursDe = (lundi) => JOURS.map((_, i) => decaler(lundi, i));
export const nomJour = (iso) => `${JOURS[(enDate(iso).getUTCDay() + 6) % 7]} ${Number(iso.slice(8))}`;
export const estFinDeSemaine = (iso) => [0, 6].includes(enDate(iso).getUTCDay());
export function titreSemaine(lundi) {
  const [a, b] = [lundi, decaler(lundi, 6)].map((x) => ({ j: Number(x.slice(8)), m: MOIS[Number(x.slice(5, 7)) - 1], a: x.slice(0, 4) }));
  const debut = a.a !== b.a ? `${a.j} ${a.m} ${a.a}` : a.m !== b.m ? `${a.j} ${a.m}` : `${a.j}`;
  return `Semaine du ${debut} au ${b.j} ${b.m} ${b.a}`;
}

/** « 8 », « 7,5 », « 7.25 » ; vide = 0. Lettres, plus de 24, pas un quart d'heure : null. */
export function lireSaisie(saisie) {
  const t = String(saisie ?? '').trim().replace(',', '.');
  if (t === '') return 0;
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return n <= 24 && Number.isInteger(n * 4) ? n : null;
}
export const heuresPourCase = (n) => (n ? String(n).replace('.', ',') : '');
export const tauxFr = (t) => `${euros(t)} de l'heure`;

export const cle = (personne_id, chantier_id) => `${personne_id}|${chantier_id}`;
export const nouvelleLigne = (personne_id, chantier_id, personne = '') => ({ cle: cle(personne_id, chantier_id), personne_id: String(personne_id), chantier_id: String(chantier_id), personne, enregistre: {}, saisie: {} });

/** La fiche d'une personne (vue `v_ouvriers`) : `taux` null = pas de taux. */
export const lireOuvrier = (o) => ({ id: String(o.personne_id), nom: String(o.nom ?? ''), taux: nombre(o.taux_ht) });

/** Un chantier de la grille : `ferme` = la mention (« terminé »…) s'il ne reçoit plus d'heures, sinon null. */
export function lireChantier(c) {
  const ferme = c.archive === true ? 'archivé' : c.statut === 'termine' ? 'terminé' : c.statut === 'suspendu' ? 'suspendu' : null;
  const nom = String(c.chantier ?? '').trim() || 'Chantier';
  return { id: String(c.chantier_id), nom, libelle: [nom, String(c.client ?? '').trim()].filter(Boolean).join(' · '), ferme };
}

const trierLignes = (lignes, nomDe) => [...lignes].sort((a, b) => nomDe(a).localeCompare(nomDe(b), 'fr', { numeric: true }) || a.personne_id.localeCompare(b.personne_id));

/** Les lignes d'une semaine à partir des cases de la base (`v_heures_saisies`), par personne ; dans une personne, l'ordre d'arrivée des chantiers. */
export function lignesDeLaSemaine(cases, jours) {
  const lignes = new Map();
  for (const c of cases) {
    const jour = String(c.jour).slice(0, 10);
    if (!jours.includes(jour)) continue;
    const k = cle(c.personne_id, c.chantier_id);
    if (!lignes.has(k)) lignes.set(k, nouvelleLigne(c.personne_id, c.chantier_id, String(c.personne ?? '')));
    const h = nombre(c.heures) ?? 0;
    lignes.get(k).enregistre[jour] = { heures: h, cout: nombre(c.cout_ht) };
    lignes.get(k).saisie[jour] = heuresPourCase(h);
  }
  return trierLignes(lignes.values(), (l) => l.personne);
}

/** Une ligne de plus : à la suite de celles de la même personne, sinon à la fin. */
export function inserer(lignes, ligne) {
  if (lignes.some((l) => l.cle === ligne.cle)) return lignes;
  const dernier = lignes.findLastIndex((l) => l.personne_id === ligne.personne_id);
  const i = dernier === -1 ? lignes.length : dernier + 1;
  return [...lignes.slice(0, i), ligne, ...lignes.slice(i)];
}

/** La case : sa valeur tapée (null = refusée), si elle diffère de la base, et son coût (null = pas calculable). */
export function etatCase(ligne, jour, taux) {
  const base = ligne.enregistre[jour];
  const valeur = lireSaisie(ligne.saisie[jour]);
  if (valeur === null) return { valeur: null, changee: true, cout: 0 };
  const changee = valeur !== (base?.heures ?? 0);
  const cout = !changee ? (base ? base.cout : 0) : valeur === 0 ? 0 : taux === null || taux === undefined ? null : Math.round(valeur * Math.round(taux * 100)) / 100;
  return { valeur, changee, cout };
}

/** Totaux par ligne, par jour et de la semaine (heures en nombre, coût au centime). Une case refusée ne compte pas. `tauxDe(personne_id)` : le taux en cours. */
export function totaux(lignes, jours, tauxDe) {
  const parJour = Object.fromEntries(jours.map((j) => [j, 0]));
  let heures = 0;
  let centimes = 0;
  const parLigne = lignes.map((l) => {
    let h = 0;
    let c = 0;
    for (const j of jours) {
      const e = etatCase(l, j, tauxDe(l.personne_id));
      if (e.valeur === null) continue;
      h += e.valeur;
      c += Math.round((e.cout ?? 0) * 100);
      parJour[j] += e.valeur;
    }
    heures += h;
    centimes += c;
    return { heures: h, cout: c / 100 };
  });
  return { parLigne, parJour, heures, cout: centimes / 100 };
}

/** Les seules cases changées, telles que le geste les attend (une case vidée part avec 0). */
export const casesChangees = (lignes, jours) => lignes.flatMap((l) => jours.map((jour) => ({ jour, e: etatCase(l, jour, null) }))
  .filter(({ e }) => e.changee && e.valeur !== null).map(({ jour, e }) => ({ personne_id: l.personne_id, chantier_id: l.chantier_id, jour, heures: e.valeur })));
export const aDesChangements = (lignes, jours) => lignes.some((l) => jours.some((j) => etatCase(l, j, null).changee));
export const aUneErreur = (lignes, jours) => lignes.some((l) => jours.some((j) => lireSaisie(l.saisie[j]) === null));
/** La semaine a des heures, enregistrées ou tapées. */
export const aDesHeures = (lignes, jours) => lignes.some((l) => jours.some((j) => (l.enregistre[j]?.heures ?? 0) > 0 || lireSaisie(l.saisie[j]) !== 0));

/** Recopie jour pour jour, sans enregistrer. `recopiable(ligne)` : chantier ouvert et personne avec un taux. Rend `{ lignes, laissees }`. */
export function recopier(lignes, avant, jours, recopiable) {
  let resultat = lignes;
  let laissees = 0;
  for (const source of avant) {
    if (!recopiable(source)) { laissees += 1; continue; }
    resultat = inserer(resultat, nouvelleLigne(source.personne_id, source.chantier_id, source.personne));
    const cible = resultat.find((l) => l.cle === source.cle);
    for (const jour of jours) {
      const h = source.enregistre[decaler(jour, -7)]?.heures ?? 0;
      if (h) cible.saisie[jour] = heuresPourCase(h);
    }
  }
  return { lignes: resultat, laissees };
}
export const phraseNonRecopiees = (n) => `${n} ligne${n > 1 ? 's non recopiées' : ' non recopiée'} : chantier terminé ou personne sans taux.`;

export const ENTETES_CSV_HEURES = Object.freeze(['Personne', 'Chantier', 'Jour', 'Heures', 'Coût HT']);
/** Une ligne par case enregistrée (ce qui est tapé et pas enregistré n'y est pas). */
export const heuresCsv = (lignes, jours, nomPersonne, nomChantier) => construireCsv([...ENTETES_CSV_HEURES], lignes.flatMap((l) => jours.filter((j) => (l.enregistre[j]?.heures ?? 0) > 0)
  .map((j) => [nomPersonne(l), nomChantier(l), dateFr(j), l.enregistre[j].heures, l.enregistre[j].cout])));
export const nomFichierHeures = (lundi) => `heures-semaine-du-${lundi}.csv`;
