// Module Trésorerie (PR 6) : FORMATS, TEXTES et petites fonctions pures de la page « Solde à venir » (ex-onglet « Prévision », renommée le 16/12/2026) et de son graphique par semaine. AUCUNE règle de calcul : le solde calculé, ce qui reste à payer
// et à recevoir et le cumul par semaine sont calculés dans la base (vues de la migration 082) et rendus par la porte `tresorerie_lire_prevision` ; ici on les écrit et on les dessine.
// Logique pure : aucun import de réseau, aucune horloge (« aujourd'hui » vient du serveur).
import { jourMois } from './logique.js';

export const ACTION_LIRE_PREVISION = 'tresorerie_lire_prevision';
export const ACTION_SAISIR_SOLDE = 'tresorerie_saisir_solde';

export const TEXTES_PREVISION = Object.freeze({
  onglet: 'SOLDE À VENIR',   // l'onglet du tableau, jusqu'à son retrait (PR C)
  titrePage: 'Solde à venir',
  titreSaisie: 'Ce que je tape',
  titreCalcul: 'Ce que l’application calcule',
  titreSemaines: 'Le compte semaine par semaine',
  soldeBanque: 'Solde lu à la banque, le',
  aTaper: 'à taper',
  calcule: 'calculé',
  enregistrer: 'Enregistrer le solde',
  fermer: 'Fermer',
  chargement: 'Chargement du solde à venir…',
  paye: 'Payé depuis cette saisie',
  recu: 'Encaissé depuis cette saisie',
  soldeCalcule: 'Solde calculé aujourd’hui',
  aPayer: 'Encore à payer d’ici la fin du mois',
  aRecevoir: 'Encore à encaisser d’ici la fin du mois',
  vaRester: 'Va rester à la fin du mois',
  legende: 'jaune : on écrit dedans. gris : se calcule tout seul.',
  aide: 'Quand on retape le solde de la banque, le calcul repart de ce nouveau chiffre. Les anciennes saisies sont gardées.',
  aujourdhui: 'Aujourd’hui',
  cetteSemaine: 'Cette semaine',
  clic: 'Ou clique sur une semaine ci-dessous.',
  voirLignes: 'Clique sur un montant calculé pour voir ses lignes.',
  legendeBarres: 'Vert : ça passe. Rouge : il manquera de l’argent. Clique sur une barre pour voir ses factures.',   // dessin « graphique d'abord » 2 (16/12/2026)
  // Page « Solde à venir » (dessins « graphique d'abord » 2 et 3, 16/12/2026) : la bande du solde, les trois tuiles et le détail du calcul replié.
  soldeBande: 'Solde banque :',
  saisiLe: 'saisi le',
  saisirSolde: 'Saisir le solde',
  fermerSaisie: 'Fermer',
  voirCalcul: 'Voir le détail du calcul',
  tuileSolde: 'Solde aujourd’hui',
  tuileAPayer: 'Encore à payer d’ici fin du mois',
  tuileFin: 'Fin du mois',
  clicTuile: 'Clic : voir les lignes',
  caPasse: 'ça passe',
  manque: 'manque',
  titreAujourdhui: 'Payé et encaissé depuis cette saisie',
  titreFin: 'Encore à payer et à encaisser d’ici la fin du mois',
  rienDansLaListe: 'Aucune facture.',
  montantVide: 'Tape le montant lu à la banque.',
  montantInvalide: 'Ce n’est pas un montant : écris par exemple 1 250,00 (ou -300 si le compte est à découvert).',
  dateVide: 'Choisis la date du solde.',
  dateFuture: 'Cette date est dans le futur : le calcul repart tout de même de ce chiffre.',
  enregistre: 'Solde enregistré.',
});

/** Les bulles « – ⓘ » (règle du 02/12/2026 : une information absente dit pourquoi, la ligne ne disparaît jamais). */
export const BULLES_PREVISION = Object.freeze({
  aucunSolde: 'Tape le solde lu à la banque.',
  graphique: 'Tape le solde lu à la banque : sans lui, le compte semaine par semaine ne peut pas être calculé.',
  recevoirSansDate: 'Ces factures à encaisser n’ont pas de date d’encaissement : on ne sait pas quand l’argent arrive, elles ne sont donc pas comptées. Ajoute leur date avec « Changer la date ».',
  sansDate: 'Ces factures n’ont pas de date de paiement : elles sont comptées à payer tout de suite, jamais à encaisser. Ajoute leur date avec « Changer la date ».',
});

/** Centimes → « 1 234,56 » (valeur absolue, sans « € »). */
const fmt = (c) => (Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Euros pleins pour le graphique et les phrases (« 20 000 € », « 10,50 € » : les centimes ne s'écrivent que s'il y en a), avec des espaces simples (le canvas et les lecteurs d'écran les lisent mieux). */
export const eurosPleins = (c) => `${Math.abs(c) % 100 === 0 ? (Math.abs(c) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) : fmt(c)} €`.replace(/[\u00a0\u202f]/g, ' ');
/** Euros arrondis à l'euro, pour le graphique et ses pastilles (« 20 000 € ») : les centimes restent dans les cases et les lignes. */
export const eurosRonds = (c) => `${Math.round(Math.abs(c) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`.replace(/[\u00a0\u202f]/g, ' ');
/** Un solde : le signe « - » seulement s'il est négatif (« 100,00 », « -50,00 »). Rien si le chiffre manque. */
export const euros = (c) => (Number.isInteger(c) ? `${c < 0 ? '-' : ''}${fmt(c)}` : '');
/** Une somme à retirer du compte (« -100,00 ») ; zéro s'écrit « 0,00 » sans signe. */
export const moins = (c) => (Number.isInteger(c) ? (c === 0 ? '0,00' : `-${fmt(c)}`) : '');
/** Une somme à ajouter au compte (« +100,00 »). */
export const plus = (c) => (Number.isInteger(c) ? (c === 0 ? '0,00' : `+${fmt(c)}`) : '');
/** Un montant signé (une ligne : − à payer, + à recevoir). */
export const signe = (c) => (Number.isInteger(c) ? (c < 0 ? moins(-c) : plus(c)) : '');

/**
 * Ce que la personne a tapé → centimes entiers (négatif permis : compte à découvert). « 1 234,56 », « 100 », « -300,5 », « 100.50 ». Autre chose = null.
 */
export function lireSolde(texte) {
  const t = String(texte ?? '').replace(/[\s  €]/g, '').replace(',', '.').replace('−', '-');
  const m = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  return m[1] === '-' && c !== 0 ? -c : c;
}

/** « Sem. du 21/12 » ; la semaine en cours s'écrit « Cette semaine ». */
export const libelleSemaine = (s) => (s.rang === 0 ? TEXTES_PREVISION.cetteSemaine : `Sem. du ${jourMois(s.debut)}`);
/** Sous une barre : ce qu'on paie et ce qu'on encaisse cette semaine-là, chacun sur sa ligne (« paie 70 000 € » / « encaisse 77 000 € »), arrondis à l'euro ; ou « rien de prévu ». */
export function sousBarre(s) {
  const morceaux = [];
  if (s.a_payer > 0) morceaux.push(`paie ${eurosRonds(s.a_payer)}`);
  if (s.a_recevoir > 0) morceaux.push(`encaisse ${eurosRonds(s.a_recevoir)}`);
  return morceaux.length ? morceaux.join('\n') : 'rien de prévu';
}
/** La phrase rouge au-dessus du graphique : la première semaine sous zéro (« Semaine du 21/12 : il manquera 20 000 €. »), et combien d'autres suivent. Null s'il n'y en a pas. */
export function phraseTrou(prev) {
  const sous = (prev?.semaines ?? []).filter((s) => Number.isInteger(s.solde_fin) && s.solde_fin < 0);
  if (!sous.length) return null;
  const p = sous[0];
  const debut = p.rang === 0 ? 'Cette semaine' : `Semaine du ${jourMois(p.debut)}`;
  const suite = sous.length > 1 ? ` (${sous.length - 1} ${sous.length - 1 > 1 ? 'autres semaines sont' : 'autre semaine est'} aussi sous zéro)` : '';
  return `${debut} : il manquera ${eurosPleins(-p.solde_fin)}${suite}.`;
}
/** Le titre d'un détail : « Factures de la semaine du 21/12 », « Payé depuis cette saisie »… */
export const titreSemaine = (s) => (s.rang === 0 ? 'Factures de cette semaine (retards et lignes sans date comprises)' : `Factures de la semaine du ${jourMois(s.debut)}`);

/** Les barres du graphique : « Aujourd'hui » (le solde calculé), puis une barre par semaine (ce qui restera sur le compte). Rien sans solde calculé. */
export function barres(prev) {
  if (!prev || !Number.isInteger(prev.solde_calcule) || !prev.semaines?.length) return [];
  return [
    { id: 'aujourdhui', libelle: TEXTES_PREVISION.aujourdhui, sous: '', valeur: prev.solde_calcule },
    ...prev.semaines.filter((s) => Number.isInteger(s.solde_fin)).map((s) => ({ id: `semaine-${s.rang}`, rang: s.rang, libelle: libelleSemaine(s), sous: sousBarre(s), valeur: s.solde_fin })),
  ];
}

/** Titre lu à voix haute pour le graphique (le canvas n'est pas lu par les lecteurs d'écran) : une phrase par barre. */
export const descriptionGraphique = (liste) => `Ce qui restera sur le compte : ${liste.map((b) => `${b.libelle} ${b.valeur < 0 ? 'moins ' : ''}${eurosRonds(b.valeur)}`).join(', ')}.`;

/**
 * L'option ECharts. `couleurs` : { ok, retard, texte, texte2, bordure } lues dans le thème au moment de dessiner (le canvas ne lit pas le CSS). Vert = ça passe, rouge sous la ligne = il manquera
 * de l'argent ; le signe « - » et la phrase rouge portent aussi le sens (la couleur ne vient jamais seule). L'axe des semaines est en bas du cadre, la ligne du zéro est tracée à part.
 */
export function optionGraphique(liste, couleurs) {
  const montant = (v) => `${v < 0 ? '−' : ''}${eurosRonds(v)}`;
  const valeurs = liste.map((b) => b.valeur / 100);
  const haut = Math.max(0, ...valeurs);
  const bas = Math.min(0, ...valeurs);
  const marge = (haut - bas) * 0.2 || 1;   // de la place pour le montant écrit au bout de chaque barre
  return {
    animation: false,
    grid: { left: 12, right: 12, top: 34, bottom: 74, containLabel: false },
    xAxis: {
      type: 'category', triggerEvent: true, data: liste.map((b) => b.id),
      axisLine: { show: false, onZero: false }, axisTick: { show: false },
      axisLabel: { interval: 0, color: couleurs.texte2, fontSize: 12, lineHeight: 16, margin: 12, formatter: (id) => { const b = liste.find((x) => x.id === id); return b ? (b.sous ? `${b.libelle}\n${b.sous}` : b.libelle) : id; } },
    },
    yAxis: { type: 'value', show: false, min: bas < 0 ? bas - marge : 0, max: haut > 0 ? haut + marge : marge },
    series: [{
      type: 'bar', barMaxWidth: 70, cursor: 'pointer',
      data: liste.map((b) => ({ value: b.valeur / 100, id: b.id, itemStyle: { color: b.valeur < 0 ? couleurs.retard : couleurs.ok, borderRadius: b.valeur < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0] }, label: { position: b.valeur < 0 ? 'bottom' : 'top' } })),
      label: { show: true, position: 'top', color: couleurs.texte, fontWeight: 'bold', fontSize: 13, formatter: (p) => montant(Math.round(p.value * 100)) },
      markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: couleurs.texte2, type: 'solid', width: 1 }, data: [{ yAxis: 0 }] },
    }],
  };
}
