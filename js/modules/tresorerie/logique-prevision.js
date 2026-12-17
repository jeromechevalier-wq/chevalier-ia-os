// Module Trésorerie (PR 6) : FORMATS, TEXTES et petites fonctions pures de la page « Solde à venir » (ex-onglet « Prévision », renommée le 16/12/2026) et de son graphique par semaine. AUCUNE règle de calcul : le solde calculé, ce qui reste à payer
// et à recevoir et le cumul par semaine sont calculés dans la base (vues de la migration 082) et rendus par la porte `tresorerie_lire_prevision` ; ici on les écrit et on les dessine.
// Logique pure : aucun import de réseau, aucune horloge (« aujourd'hui » vient du serveur).
import { jourMois } from './logique.js';

export const ACTION_LIRE_PREVISION = 'tresorerie_lire_prevision';
export const ACTION_SAISIR_SOLDE = 'tresorerie_saisir_solde';

export const TEXTES_PREVISION = Object.freeze({
  onglet: 'SOLDE À VENIR',   // l'onglet du tableau, jusqu'à son retrait (PR C)
  titrePage: 'Solde à venir',
  titreSemaines: 'Le compte semaine par semaine',
  soldeBanque: 'Solde lu à la banque, le',   // mot commun avec l'export Excel (la dernière saisie, d'un jour passé)
  soldeBanqueAujourdhui: 'Solde lu à la banque aujourd’hui, le',   // la saisie : toujours datée du jour (17/12/2026), la date ne se choisit plus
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
  enregistre: 'Solde enregistré.',
});

/** Les bulles « – ⓘ » (règle du 02/12/2026 : une information absente dit pourquoi, la ligne ne disparaît jamais). */
export const BULLES_PREVISION = Object.freeze({
  aucunSolde: 'Tape le solde lu à la banque.',
  // 17/12/2026 : le calcul (vue tresorerie_v_prevision) part du MOMENT de la saisie, pas de la date écrite : la date est donc toujours celle du jour, en lecture seule.
  dateDuJour: 'Tape le solde affiché par ta banque aujourd’hui. Le calcul part du moment où tu l’enregistres : un solde d’un autre jour donnerait un résultat faux.',
  aPayer: 'Le montant à payer d’ici la fin du mois n’a pas pu être calculé : recharge la page.',
  graphique: 'Tape le solde lu à la banque : sans lui, le compte semaine par semaine ne peut pas être calculé.',
  pasEncore: 'Graphique pas encore disponible : recharge la page dans quelques minutes.',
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

// ————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
// Graphique « Le solde, du plus bas au plus haut » (16/12/2026 soir, dessins solde-plus-bas-plus-haut 2 à 5 validés par Jérôme). Il REMPLACE à l'écran les barres de fin de semaine ci-dessus
// (gardées : leurs tests et la porte les rendent toujours). Fonctions PURES : la porte rend le solde calculé d'aujourd'hui et les mouvements pas encore réglés (`mouvements`, mêmes conditions que
// les semaines de la base) ; ici on les RANGE par jour (aucune nouvelle règle d'argent : la fin du mois retombe sur « Va rester à la fin du mois »).
// Règle du pire cas : on ne connaît pas l'heure des mouvements ; dans une journée, les paiements passent avant les encaissements. Plus bas = matin − paiements du jour ; plus haut = matin +
// encaissements du jour ; fin du jour = matin + encaissements − paiements. Une période (jour, semaine du lundi au dimanche, mois du calendrier) : plus bas = le plus bas de ses jours, plus haut =
// le plus haut, début = le premier matin, fin = le dernier soir. Durée fixe : 3 mois à partir d'aujourd'hui (« aujourd'hui » vient du serveur, comme le reste de la page).

export const DUREE_MOIS = 3;
export const VUES_BARRES = Object.freeze([['jour', 'Jour'], ['semaine', 'Semaine'], ['mois', 'Mois']]);
export const VUE_BARRES_DEFAUT = 'semaine';
export const TEXTES_BAS_HAUT = Object.freeze({
  titre: 'Le solde, du plus bas au plus haut',
  barres: 'Barres :',
  aideBarres: 'Une barre = un jour, une semaine ou un mois. Par défaut : Semaine.',
  regleTitre: 'Règle de calcul.',
  regle: 'Dans une même journée, on ne connaît pas l’heure des mouvements. On compte donc toujours le pire : les paiements du jour passent avant les encaissements. Le plus bas = solde du matin − paiements du jour. Le plus haut = solde du matin + encaissements du jour.',
  legende: 'Barre : du plus bas au plus haut de la période. Petit trait à gauche : solde au début. Petit trait à droite : solde à la fin. Vert au-dessus de 0 €, rouge en dessous.',
  legendeCourte: 'Vert au-dessus de 0 €, rouge en dessous.',
  clic: 'Clique sur une barre pour voir ses factures.',
  paiements: 'Paiements :',
  encaissements: 'Encaissements :',
});
const MAX_BULLE = 3;

// Les jours se comptent en nombres (jours depuis le 01/01/1970, Date.UTC) : aucun objet date, aucune horloge (règle des fichiers de logique du module).
const estJour = (j) => typeof j === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j);
const enNombre = (j) => Date.UTC(Number(j.slice(0, 4)), Number(j.slice(5, 7)) - 1, Number(j.slice(8, 10))) / 864e5;
/** Un nombre de jours → « AAAA-MM-JJ » (calendrier grégorien, calcul exact sans objet date). */
function enJour(z) {
  const n = z + 719468;
  const ere = Math.floor(n / 146097);
  const jde = n - ere * 146097;
  const ade = Math.floor((jde - Math.floor(jde / 1460) + Math.floor(jde / 36524) - Math.floor(jde / 146096)) / 365);
  const jda = jde - (365 * ade + Math.floor(ade / 4) - Math.floor(ade / 100));
  const mp = Math.floor((5 * jda + 2) / 153);
  const jour = jda - Math.floor((153 * mp + 2) / 5) + 1;
  const mois = mp < 10 ? mp + 3 : mp - 9;
  return `${ade + ere * 400 + (mois <= 2 ? 1 : 0)}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}
/** Le jour suivant (« 2026-12-31 » → « 2027-01-01 »). */
export const jourSuivant = (j) => enJour(enNombre(j) + 1);
/** Le lundi de la semaine d'un jour (les semaines vont du lundi au dimanche ; le 01/01/1970 était un jeudi). */
export const lundiDe = (j) => { const z = enNombre(j); return enJour(z - (((z + 3) % 7) + 7) % 7); };
/** Le dernier jour montré : le même jour, `mois` mois plus tard (le 31 d'un mois plus court devient son dernier jour). 16/12/2026 + 3 mois → 16/03/2027. */
export function finHorizon(aujourdhui, mois = DUREE_MOIS) {
  const [a, m, j] = aujourdhui.split('-').map(Number);
  const dernier = Number(enJour(Date.UTC(a, m - 1 + mois + 1, 0) / 864e5).slice(8));
  return enJour(Date.UTC(a, m - 1 + mois, Math.min(j, dernier)) / 864e5);
}
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const numeroMois = (j) => Number(j.slice(5, 7)) - 1;
const dernierDuMois = (j) => enJour(Date.UTC(Number(j.slice(0, 4)), numeroMois(j) + 1, 0) / 864e5);
/** Un montant signé, arrondi à l'euro, avec le vrai signe moins (« −20 000 € », « 57 000 € »). */
export const signeRond = (c) => `${c < 0 ? '−' : ''}${eurosRonds(c)}`;

/**
 * Les jours, d'aujourd'hui à la fin de la durée : [{ jour, matin, paiements, encaissements, bas, haut, soir, payer_ids, recevoir_ids }] (centimes). Rien sans solde calculé.
 * Aujourd'hui reçoit les retards (à payer et à encaisser) et les lignes à payer sans date, comme la semaine en cours ; une ligne à encaisser sans date n'est pas comptée.
 */
/** La porte rend-elle les mouvements ? Non tant que le serveur n'est pas à jour (champ absent) : on ne sait alors rien dire du graphique ni du creux du mois. */
export const mouvementsConnus = (prev) => Array.isArray(prev?.mouvements);
export function calculerJours(prev, { mois = DUREE_MOIS } = {}) {
  if (!prev || !Number.isInteger(prev.solde_calcule) || !estJour(prev.aujourdhui) || !mouvementsConnus(prev)) return [];
  const debut = prev.aujourdhui;
  const fin = finHorizon(debut, mois);
  const parJour = new Map();
  for (const m of prev.mouvements ?? []) {
    if (!Number.isInteger(m?.montant) || m.montant === 0) continue;
    if (!estJour(m.date) && m.montant > 0) continue;
    const j = !estJour(m.date) || m.date < debut ? debut : m.date;
    if (j > fin) continue;
    if (!parJour.has(j)) parJour.set(j, []);
    parJour.get(j).push(m);
  }
  const jours = [];
  let solde = prev.solde_calcule;
  for (let j = debut; j <= fin; j = jourSuivant(j)) {
    const du = parJour.get(j) ?? [];
    const paiements = du.filter((m) => m.montant < 0).reduce((s, m) => s - m.montant, 0);
    const encaissements = du.filter((m) => m.montant > 0).reduce((s, m) => s + m.montant, 0);
    const matin = solde;
    solde = matin + encaissements - paiements;
    jours.push({ jour: j, matin, paiements, encaissements, bas: matin - paiements, haut: matin + encaissements, soir: solde,
      payer_ids: du.filter((m) => m.montant < 0).map((m) => m.id), recevoir_ids: du.filter((m) => m.montant > 0).map((m) => m.id) });
  }
  return jours;
}

/** Le nom d'une période dans la phrase rouge et le titre de ses factures. */
function nomPeriode(p) {
  if (p.taille === 'jour') return p.rang === 0 ? 'Aujourd’hui' : `Le ${jourMois(p.debut)}`;
  if (p.taille === 'semaine') return p.rang === 0 ? 'Cette semaine' : `Semaine du ${jourMois(p.debut)}`;
  const nom = MOIS_LONG[numeroMois(p.debut)];
  return nom.charAt(0).toUpperCase() + nom.slice(1);
}
/** Sous la barre (axe du bas) : « 21/12 » ; pour un mois « déc. (dès le 16) » puis « fin 57 000 € ». */
function etiquette(p, premier, dernier) {
  if (p.taille !== 'mois') return jourMois(p.debut);
  const court = MOIS_COURT[numeroMois(p.debut)];
  const coupe = premier && p.debut.slice(8) !== '01' ? ` (dès le ${Number(p.debut.slice(8))})` : (dernier && p.fin !== dernierDuMois(p.fin) ? ` (au ${Number(p.fin.slice(8))})` : '');
  return `${court}${coupe}\nfin ${signeRond(p.soir)}`;
}

/** Les jours regroupés par `taille` ('jour' | 'semaine' | 'mois') : [{ id, taille, rang, debut, fin, matin, soir, bas, haut, jour_bas, paiements, encaissements, payer_ids, recevoir_ids, libelle, nom }]. */
export function regrouper(jours, taille = VUE_BARRES_DEFAUT) {
  const cle = taille === 'jour' ? (j) => j : taille === 'mois' ? (j) => j.slice(0, 7) : lundiDe;
  const groupes = [];
  for (const d of jours) {
    const k = cle(d.jour);
    if (!groupes.length || groupes[groupes.length - 1].k !== k) groupes.push({ k, jours: [] });
    groupes[groupes.length - 1].jours.push(d);
  }
  const periodes = groupes.map((g, rang) => {
    const premier = g.jours[0];
    const dernier = g.jours[g.jours.length - 1];
    const leBas = g.jours.reduce((a, d) => (d.bas < a.bas ? d : a), premier);
    return {
      id: `${taille}-${premier.jour}`, taille, rang, debut: premier.jour, fin: dernier.jour, matin: premier.matin, soir: dernier.soir,
      bas: leBas.bas, jour_bas: leBas.jour, haut: Math.max(...g.jours.map((d) => d.haut)),
      paiements: g.jours.reduce((s, d) => s + d.paiements, 0), encaissements: g.jours.reduce((s, d) => s + d.encaissements, 0),
      payer_ids: g.jours.flatMap((d) => d.payer_ids), recevoir_ids: g.jours.flatMap((d) => d.recevoir_ids),
    };
  });
  return periodes.map((p, i) => ({ ...p, nom: nomPeriode(p), libelle: etiquette(p, i === 0, i === periodes.length - 1) }));
}

/** Sous le titre : « sur 3 mois, du 16/12 au 16/03 ». */
export const phraseDuree = (aujourdhui, mois = DUREE_MOIS) => (estJour(aujourdhui) ? `sur ${mois} mois, du ${jourMois(aujourdhui)} au ${jourMois(finHorizon(aujourdhui, mois))}` : '');

/** La phrase rouge, qui suit la taille des barres : la première période dont le plus bas passe sous zéro (« Le 22/12 : le compte passe à −20 000 € »). Null si le compte ne passe jamais sous zéro. */
export function phraseAlerte(periodes) {
  const p = (periodes ?? []).find((x) => x.bas < 0);
  return p ? `${p.nom} : le compte passe à ${signeRond(p.bas)}` : null;
}

/** Case « Fin du mois » : le plus bas des jours jusqu'à la fin du mois. { montant, jour } s'il passe sous zéro, null s'il reste au-dessus (« ça passe »), undefined si on ne sait pas. */
export function creuxDuMois(jours, finMois) {
  const du = (jours ?? []).filter((d) => !finMois || d.jour <= finMois);
  if (!du.length) return undefined;   // aucun jour connu (serveur pas à jour, pas de solde) : on ne conclut ni « ça passe » ni « passe sous zéro »
  const leBas = du.reduce((a, d) => (d.bas < a.bas ? d : a), du[0]);
  return leBas.bas < 0 ? { montant: leBas.bas, jour: leBas.jour } : null;
}
/** La pastille orange de la case « Fin du mois » : « ⚠ passe à −20 000 € le 22/12 ». */
export const texteCreux = (c) => `⚠ passe à ${signeRond(c.montant)} le ${jourMois(c.jour)}`;

/**
 * La date de la dernière facture connue (une ligne qui ne vient pas d'une dépense qui revient), si elle tombe dans la durée montrée : après elle, seules les dépenses qui reviennent
 * font bouger le solde. Null si on ne peut pas la dire (aucune ligne datée, aucune ligne qui dise son origine, ou date hors du graphique).
 */
export function derniereFacture(prev, { mois = DUREE_MOIS } = {}) {
  if (!prev || !estJour(prev.aujourdhui)) return null;
  const dates = (prev.mouvements ?? []).filter((m) => m && m.repetition === false && estJour(m.date)).map((m) => m.date);
  if (!dates.length) return null;
  const d = dates.reduce((a, b) => (b > a ? b : a));
  if (d < prev.aujourdhui) return prev.aujourdhui;   // toutes les factures connues sont en retard : elles tombent aujourd'hui, le repère aussi
  return d < finHorizon(prev.aujourdhui, mois) ? d : null;
}
/**
 * Le dernier jour où les dépenses qui reviennent sont déjà créées en base (`fin_repetitions` de la porte, formule de la migration 084 : 1er du mois + 3 mois − 1 jour). Le graphique va plus loin
 * (aujourd'hui + 3 mois) : après ce jour, les dépenses qui reviennent ne sont pas encore comptées. Null si la porte ne le dit pas ou si ce jour n'est pas avant la fin du graphique.
 */
export function finRepetitionsMontree(prev, { mois = DUREE_MOIS } = {}) {
  const d = prev?.fin_repetitions;
  if (!estJour(d) || !estJour(prev.aujourdhui)) return null;
  return d >= prev.aujourdhui && d < finHorizon(prev.aujourdhui, mois) ? d : null;
}
export const phraseFinRepetitions = (d) => `Après le ${jourMois(d)} : les dépenses qui reviennent ne sont pas encore comptées.`;
export const phraseDerniereFacture = (d) => `Après le ${jourMois(d)} : seulement les dépenses qui reviennent (les factures ne sont pas encore arrivées).`;

/** Le titre des factures d'une barre : « Factures de la semaine du 21/12 », « Factures du 22/12 », « Factures de décembre » ; la première dit qu'elle reprend les retards et les lignes sans date. */
export function titrePeriode(p) {
  const suite = p.rang === 0 ? ' (retards et lignes sans date comprises)' : '';
  if (p.taille === 'jour') return p.rang === 0 ? `Factures d’aujourd’hui${suite}` : `Factures du ${jourMois(p.debut)}`;
  if (p.taille === 'semaine') return p.rang === 0 ? `Factures de cette semaine${suite}` : `Factures de la semaine du ${jourMois(p.debut)}`;
  return `Factures de ${MOIS_LONG[numeroMois(p.debut)]}${suite}`;
}

/** Une ligne de la bulle : « Société B · FA-202 · −30 000 € ». */
const ligneBulle = (l) => [l.nom ?? 'Société', l.numero, l.montant > 0 ? `+${signeRond(l.montant)}` : signeRond(l.montant)].filter(Boolean).join(' · ');
/**
 * La bulle d'une barre (lignes de TEXTE, jamais du HTML) : [{ texte, sorte: 'tete' | 'payer' | 'recevoir' | 'reste' }]. « 22/12 · plus bas −20 000 € · fin −5 000 € », puis « Paiements : » et
 * 3 lignes au plus (les plus gros montants d'abord), puis « + N autres » ; de même pour les encaissements. Les noms sont les vrais noms des sociétés.
 */
export function lignesBulle(p, lignes = {}) {
  const tete = p.taille === 'jour' ? jourMois(p.debut) : p.nom;
  const sortie = [{ texte: `${tete} · plus bas ${signeRond(p.bas)} · fin ${signeRond(p.soir)}`, sorte: 'tete' }];
  for (const [ids, titre, sorte] of [[p.payer_ids, TEXTES_BAS_HAUT.paiements, 'payer'], [p.recevoir_ids, TEXTES_BAS_HAUT.encaissements, 'recevoir']]) {
    const liste = ids.map((id) => lignes[id]).filter(Boolean).sort((a, b) => Math.abs(b.montant) - Math.abs(a.montant));
    if (!liste.length) continue;
    sortie.push({ texte: titre, sorte });
    for (const l of liste.slice(0, MAX_BULLE)) sortie.push({ texte: ligneBulle(l), sorte });
    if (liste.length > MAX_BULLE) sortie.push({ texte: `+ ${liste.length - MAX_BULLE} ${liste.length - MAX_BULLE > 1 ? 'autres' : 'autre'}`, sorte: 'reste' });
  }
  return sortie;
}

/** Le graphique lu à voix haute (le canvas n'est pas lu par les lecteurs d'écran). */
export const descriptionBasHaut = (periodes) => `${TEXTES_BAS_HAUT.titre} : ${periodes.map((p) => `${p.nom}, de ${signeRond(p.bas)} à ${signeRond(p.haut)}, fin ${signeRond(p.soir)}`).join(' ; ')}.`;

/**
 * Où poser la bulle d'une barre (pixels du graphique) : au-dessus du haut de la barre s'il y a la place ; sinon à droite de la barre (ou à gauche si elle déborde), toujours au-dessus de la ligne
 * 0 € (jamais sur le mot « plus bas » ni sur l'axe des dates ; ni sur les montants de l'axe, à gauche de `gaucheMin`, s'il y a la place). `place` : { x, large, haut, zero } ;
 * `taille` : { contentSize: [l, h], viewSize: [L, H] } (ECharts).
 */
export function placerBulle(place, point, taille, gaucheMin = 0) {
  const [l, h] = taille?.contentSize ?? [0, 0];
  const [L] = taille?.viewSize ?? [0, 0];
  if (!place) return point;
  const borne = (v, min, max) => Math.max(min, Math.min(max, v));
  const dessus = place.haut - h - 8;
  if (dessus >= 0) return [borne(place.x - l / 2, Math.min(gaucheMin, Math.max(0, L - l)), Math.max(0, L - l)), dessus];   // jamais sur les montants de l'axe (à gauche de `gaucheMin`) s'il y a la place
  const haut = borne(Math.min(place.zero, place.haut) - h - 4, 0, Infinity);
  const droite = place.x + place.large / 2 + 10;
  return [droite + l <= L ? droite : Math.max(0, place.x - place.large / 2 - 10 - l), haut];
}

/**
 * L'option ECharts du graphique « plus bas / plus haut » : une série « custom » (ECharts commun, aucune bibliothèque en plus) qui dessine, pour chaque période, la barre du plus bas au plus haut
 * (rouge sous 0 €, verte au-dessus), un petit trait à gauche (début) et à droite (fin). La ligne 0 € est tracée à part avec son mot ; `repere` (« AAAA-MM-JJ » ou null) : le trait pointillé de la
 * dernière facture connue. `couleurs` : { ok, retard, texte, texte2, bordure, fond } lues dans le thème (le canvas ne lit pas le CSS) ; `bulle(p)` : le contenu de la bulle au survol (HTML déjà
 * échappé, fabriqué par l'écran). Le mot (« plus bas −20 000 € ») accompagne toujours le rouge.
 */
export function optionBasHaut(periodes, couleurs, { repere = null, repereRepetitions = null, bulle = null } = {}) {
  const eur = (c) => c / 100;
  const creux = periodes.reduce((a, p) => (!a || p.bas < a.bas ? p : a), null);
  const indexCreux = creux && creux.bas < 0 ? periodes.indexOf(creux) : -1;
  const motCreux = indexCreux < 0 ? '' : `plus bas ${signeRond(creux.bas)}${creux.taille === 'jour' ? '' : ` (le ${jourMois(creux.jour_bas)})`}`;
  const indexDe = (d) => (d ? periodes.findIndex((p) => p.debut <= d && d <= p.fin) : -1);
  const traits = [[repere, 'dashed'], [repereRepetitions, 'dotted']].map(([d, type]) => [d, type, indexDe(d)]).filter(([, , i]) => i >= 0);
  // Où se dessine chaque barre (rempli par renderItem) : la bulle se place au-dessus du haut de la barre, sinon à côté, jamais sous la ligne 0 € (elle ne cache ni le mot « plus bas » ni l'axe).
  const places = [];
  const peu = periodes.length > 20;   // les barres d'un jour : on n'écrit que quelques dates sous l'axe
  const montrerDate = (i) => !peu || i === 0 || i === periodes.length - 1 || periodes[i].debut.slice(8) === '01';
  function dessinerBarre(params, api) {
    const i = api.value(0);
    const p = periodes[i];
    const [x] = api.coord([i, 0]);
    const y = (c) => api.coord([i, eur(c)])[1];
    const pas = api.size([1, 0])[0];
    const large = Math.max(2, p.taille === 'jour' ? pas : pas * 0.6);   // un jour : la barre prend tout le pas (une ligne continue, pas de pointillés)
    const trait = Math.max(3, Math.min(10, large * 0.35));
    const gauche = x - large / 2;
    const morceaux = [];
    const rect = (de, a, couleur) => {
      const y1 = y(a); const y2 = y(de);
      morceaux.push({ type: 'rect', shape: { x: gauche, y: Math.min(y1, y2), width: large, height: Math.max(2, Math.abs(y2 - y1)) }, style: { fill: couleur } });
    };
    if (p.haut > 0) rect(Math.max(p.bas, 0), p.haut, couleurs.ok);
    if (p.bas < 0) rect(p.bas, Math.min(p.haut, 0), couleurs.retard);
    if (p.haut === 0 && p.bas === 0) rect(0, 0, couleurs.texte2);
    const plat = p.taille === 'jour' && p.bas === p.haut;   // un jour sans mouvement : début = fin = la barre, les petits traits n'apprennent rien (et feraient un pointillé noir sur 91 barres)
    if (!plat) {
      morceaux.push({ type: 'line', shape: { x1: gauche - trait, y1: y(p.matin), x2: gauche, y2: y(p.matin) }, style: { stroke: couleurs.texte, lineWidth: 2 } });
      morceaux.push({ type: 'line', shape: { x1: gauche + large, y1: y(p.soir), x2: gauche + large + trait, y2: y(p.soir) }, style: { stroke: couleurs.texte, lineWidth: 2 } });
    }
    places[i] = { x, large, haut: y(p.haut), zero: y(0) };
    if (p.taille === 'jour' && i === 0) morceaux.push({ type: 'text', silent: true, style: { text: 'Aujourd’hui', x: gauche, y: y(p.haut) - 6, align: 'left', verticalAlign: 'bottom', fill: couleurs.texte, font: 'bold 12px sans-serif' } });
    if (i === indexCreux) {
      const aDroite = i < periodes.length / 2;   // le mot sous le bas de la barre, du côté où il y a de la place
      morceaux.push({ type: 'text', silent: true, style: { text: motCreux, x: aDroite ? gauche : gauche + large, y: y(p.bas) + 6, align: aDroite ? 'left' : 'right', verticalAlign: 'top', fill: couleurs.retard, font: 'bold 12px sans-serif' } });
    }
    return { type: 'group', children: morceaux };
  }
  return {
    animation: false,
    grid: { left: 84, right: 24, top: 24, bottom: periodes[0]?.taille === 'mois' ? 46 : 30, containLabel: false },
    tooltip: bulle ? {
      trigger: 'item', confine: true, backgroundColor: couleurs.fond, borderColor: couleurs.bordure, textStyle: { color: couleurs.texte, fontSize: 13 }, extraCssText: 'max-width: 360px; white-space: normal;',
      formatter: (q) => (Number.isInteger(q?.dataIndex) && periodes[q.dataIndex] ? bulle(periodes[q.dataIndex]) : ''),
      position: (point, q, dom, rect, taille) => placerBulle(places[q?.dataIndex], point, taille, 84),
    } : undefined,
    xAxis: {
      type: 'category', triggerEvent: true, data: periodes.map((p) => p.id),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { interval: (i) => montrerDate(i), hideOverlap: true, color: couleurs.texte2, fontSize: 12, lineHeight: 16, margin: 10, formatter: (id) => periodes.find((p) => p.id === id)?.libelle ?? '' },
    },
    yAxis: {
      type: 'value', scale: false, boundaryGap: [indexCreux >= 0 ? '25%' : '0%', '5%'],   // sous la barre la plus basse : la place du mot « plus bas … »   // l'axe garde 0 € et choisit des montants ronds (ECharts) ; il s'étend sous zéro quand une barre y descend
      axisLabel: { color: couleurs.texte2, fontSize: 12, formatter: (v) => signeRond(Math.round(v * 100)) },
      splitLine: { lineStyle: { color: couleurs.bordure } }, axisLine: { show: false }, axisTick: { show: false },
    },
    series: [{
      type: 'custom', cursor: 'pointer', renderItem: dessinerBarre, encode: { x: 0, y: [1, 2] },
      data: periodes.map((p, i) => ({ value: [i, eur(p.bas), eur(p.haut), eur(p.matin), eur(p.soir)], id: p.id })),
      markLine: {
        silent: true, symbol: 'none',
        data: [
          { yAxis: 0, lineStyle: { color: couleurs.texte, type: 'solid', width: 1.5 }, label: { show: true, position: 'end', formatter: '0 €', color: couleurs.texte, fontWeight: 'bold' } },
          ...traits.map(([d, type, i]) => ({ xAxis: periodes[i].id, lineStyle: { color: couleurs.texte2, type, width: 1 }, label: { show: true, position: 'end', formatter: jourMois(d), color: couleurs.texte, fontWeight: 'bold' } })),
        ],
      },
    }],
  };
}
