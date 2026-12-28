// Liste « Rentabilité chantier » : LOGIQUE PURE (aucun écran, aucun réseau). Vendu, achats, marge, marge % et « marge_etat » de chaque chantier sont ceux de la base, jamais recalculés.
// LES SEULES SOMMES FAITES PAR L'ÉCRAN sont celles de la ligne « Total » (fonction `total`), sur les chantiers affichés, en centimes entiers : vendus renseignés, achats, main-d'œuvre (quand elle
// sera comptée), marge des seuls chantiers dont la marge se calcule (marge_etat « ok »), et le pourcentage de cette marge sur le vendu de ces mêmes chantiers.
import { BULLES, MAIN_OEUVRE_COMPTEE, MARGE_CACHEE_SANS_COUT, euros, nombre, nomChantier, pourcent, sousTitre } from './fiche-logique.js';
import { construireCsv } from '../achatscommun/csv.js';
import { chantierCorrespond, clientCorrespond } from '../achatscommun/clients-chantiers.js';

export const STATUTS = Object.freeze([
  Object.freeze({ id: 'en_preparation', libelle: 'En préparation' }),
  Object.freeze({ id: 'en_cours', libelle: 'En cours' }),
  Object.freeze({ id: 'suspendu', libelle: 'Suspendu' }),
  Object.freeze({ id: 'termine', libelle: 'Terminé' }),
]);
export const ONGLETS = Object.freeze([Object.freeze({ id: 'en-cours', libelle: 'En cours' }), Object.freeze({ id: 'termines', libelle: 'Terminés' })]);
export const TRIS = Object.freeze([
  Object.freeze({ id: 'marge', libelle: 'Marge' }),
  Object.freeze({ id: 'marge_pct', libelle: 'Marge %' }),
  Object.freeze({ id: 'vendu', libelle: 'Vendu' }),
  Object.freeze({ id: 'achats', libelle: 'Achats' }),
  Object.freeze({ id: 'chantier', libelle: 'Chantier' }),
  Object.freeze({ id: 'code', libelle: 'Code' }),
]);
export const CRITERES_VIDES = Object.freeze({ recherche: '', statuts: Object.freeze([]), client: '' });

export const TEXTES_LISTE = Object.freeze({
  titre: 'Chantier',
  sousTitre: 'Tous les montants sont hors taxes',
  recherche: 'Rechercher un chantier, un client…',
  chargement: 'Chargement des chantiers…',
  erreur: 'Les chantiers n\'ont pas pu être lus.',
  vide: 'Aucun chantier pour l\'instant. Crée le premier avec « + Nouveau », à gauche.',
  videLecteur: 'Aucun chantier pour l\'instant.', // un compte lecteur ne crée pas de chantier
  videOnglet: Object.freeze({ 'en-cours': 'Aucun chantier en cours.', termines: 'Aucun chantier terminé.' }), // sans recherche ni filtre
  aucunResultat: 'Aucun chantier ne correspond.',
  incomplete: 'Liste incomplète : ',
  videRelie: 'Aucun chantier pour l\'instant. Ils viennent du logiciel de chantier : relie-les dans les Réglages.',
  aideCreation: 'Le chantier sera créé « En préparation ». Tu saisis ensuite son vendu dans sa fiche.',
  cree: 'Chantier créé',
  rienAExporter: 'Rien à exporter',
  exporte: 'Export téléchargé',
});

export const bulleMargeTotal = (n, m) => `La marge du total compte seulement les chantiers dont la marge se calcule (${n} sur ${m}).`;

const texte = (v) => (typeof v === 'string' ? v.trim() : '');

/** La valeur d'un montant de la base : { n } ou { manque: la bulle du « – ⓘ » }. */
const lu = (n) => (n === null ? { n: null, manque: BULLES.pasDisponible } : { n, manque: null });
const absent = (manque) => ({ n: null, manque });

/** Un chantier prêt à afficher, trier et exporter. */
export function rangee(c, { comptee = MAIN_OEUVRE_COMPTEE, relies = null } = {}) {
  const relie = c.mode === 'relie';
  // `relies` : les identifiants des chantiers reliés (mode relié) ; null = pas lu, on ne dit rien.
  const nonRelie = relie && relies !== null && !relies.has(String(c.chantier_id));
  const sansVendu = c.marge_etat === 'vendu_absent';
  const sansCout = c.marge_etat === 'aucun_cout' && MARGE_CACHEE_SANS_COUT;
  const bulleVendu = nonRelie ? BULLES.nonRelie : relie ? BULLES.venduAbsentRelie : BULLES.venduAbsent;
  const bulleMarge = sansVendu ? bulleVendu : sansCout ? BULLES.aucunCout : null;
  const marge = bulleMarge ? absent(bulleMarge) : lu(nombre(c.marge_ht));
  return {
    id: String(c.chantier_id),
    nom: nomChantier(c),
    code: texte(c.code),
    client: texte(c.client),
    sous: sousTitre(c),
    statut: c.statut,
    statutFr: texte(c.statut_fr),
    etat: c.marge_etat,
    vendu: sansVendu ? absent(bulleVendu) : lu(nombre(c.vendu_ht)),
    achats: lu(nombre(c.achats_ht)),
    mainOeuvre: nonRelie ? absent(BULLES.nonRelie) : comptee || relie ? lu(nombre(c.main_oeuvre_ht)) : absent(BULLES.mainOeuvre),
    marge,
    margePct: bulleMarge ? absent(bulleMarge) : lu(nombre(c.marge_pct)),
    alerte: marge.n !== null && marge.n < 0,
  };
}

/** Les chantiers d'un onglet. Un chantier archivé n'est dans aucun ; « En cours » = tout statut autre que « terminé ». */
export const chantiersDeLOnglet = (lignes, onglet) => lignes.filter((c) => c.archive !== true && (c.statut === 'termine') === (onglet === 'termines'));
export const compteursOnglets = (lignes) => Object.fromEntries(ONGLETS.map((o) => [o.id, chantiersDeLOnglet(lignes, o.id).length]));
export const ongletValide = (v) => (ONGLETS.some((o) => o.id === v) ? v : 'en-cours');

export function filtrer(rangees, { recherche = '', statuts = [], client = '' } = {}) {
  return rangees.filter((r) => chantierCorrespond(recherche, r)
    && (!statuts.length || statuts.includes(r.statut))
    && clientCorrespond(client, r.client));
}

const CLES_TRI = { marge: (r) => r.marge.n, marge_pct: (r) => r.margePct.n, vendu: (r) => r.vendu.n, achats: (r) => r.achats.n, chantier: (r) => r.nom, code: (r) => r.code || null };

/** Tri : une valeur « – » se range toujours à la fin, dans les deux sens ; à égalité, par code puis identifiant. */
export function trier(rangees, { critere = 'marge', sens = 'asc' } = {}) {
  const cle = CLES_TRI[critere] ?? CLES_TRI.marge;
  const comparer = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' }));
  const egalite = (a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }) || a.id.localeCompare(b.id);
  return [...rangees].sort((a, b) => {
    const x = cle(a);
    const y = cle(b);
    if (x === null || y === null) return x === y ? egalite(a, b) : x === null ? 1 : -1;
    return (sens === 'desc' ? -comparer(x, y) : comparer(x, y)) || egalite(a, b);
  });
}

/** « marge:asc » gardé dans les préférences ; illisible = la marge la plus basse d'abord. */
export function lireTri(v) {
  const [critere, sens] = String(v ?? '').split(':');
  return TRIS.some((t) => t.id === critere) && (sens === 'asc' || sens === 'desc') ? { critere, sens } : { critere: 'marge', sens: 'asc' };
}

export const libelleTotal = (n) => `Total · ${n} chantier${n > 1 ? 's' : ''}`;

const centimes = (n) => Math.round(n * 100);
const somme = (valeurs) => valeurs.reduce((s, n) => s + centimes(n), 0) / 100;
/** Somme d'une colonne : les vendus non renseignés sont laissés de côté ; un chiffre illisible rend le total indisponible (jamais un total silencieusement faux). */
function sommeDe(valeurs) {
  if (valeurs.some((v) => v.manque === BULLES.pasDisponible)) return absent(BULLES.pasDisponible);
  const connus = valeurs.filter((v) => v.n !== null).map((v) => v.n);
  return connus.length || !valeurs.length ? lu(somme(connus)) : absent(valeurs[0].manque);
}

/** La ligne « Total » des chantiers affichés. */
export function total(rangees, { comptee = MAIN_OEUVRE_COMPTEE } = {}) {
  const calculables = rangees.filter((r) => r.etat === 'ok' && r.marge.n !== null && r.vendu.n !== null);
  const marge = somme(calculables.map((r) => r.marge.n));
  const vendu = somme(calculables.map((r) => r.vendu.n));
  const note = bulleMargeTotal(calculables.length, rangees.length);
  return {
    libelle: libelleTotal(rangees.length),
    vendu: sommeDe(rangees.map((r) => r.vendu)),
    achats: sommeDe(rangees.map((r) => r.achats)),
    mainOeuvre: comptee ? sommeDe(rangees.map((r) => r.mainOeuvre)) : absent(BULLES.mainOeuvre),
    marge: calculables.length ? lu(marge) : absent(note),
    margePct: calculables.length && vendu !== 0 ? lu((centimes(marge) * 100) / centimes(vendu)) : absent(note), // multiplier avant de diviser (demi exact)
    note: calculables.length && calculables.length < rangees.length ? note : null,
    alerte: calculables.length > 0 && marge < 0,
  };
}

export const montant = (v) => (v.n === null ? null : euros(v.n));
export const part = (v) => (v.n === null ? null : pourcent(v.n));

export const ENTETES_CSV = Object.freeze(['Code', 'Chantier', 'Client', 'Statut', 'Vendu HT', 'Achats HT', 'Main-d\'œuvre HT', 'Marge HT', 'Marge %']);
/** Les chantiers affichés, dans l'ordre affiché ; une valeur « – » à l'écran = cellule vide, jamais 0. */
export const chantiersCsv = (rangees) => construireCsv([...ENTETES_CSV], rangees.map((r) => [
  r.code, r.nom, r.client, r.statutFr, r.vendu.n, r.achats.n, r.mainOeuvre.n, r.marge.n, r.margePct.n === null ? null : { nombre: r.margePct.n, decimales: 1 },
]));
export const nomFichierCsv = (jour) => `rentabilite-chantiers-${jour}.csv`;
