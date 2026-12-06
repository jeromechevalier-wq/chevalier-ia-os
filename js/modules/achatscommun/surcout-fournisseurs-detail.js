// Code partagé des modules Achats (idée 33, PR B, 01/12/2026) : les morceaux PURS de l'écran « surcoût par fournisseur » (aucune base, aucun DOM), testés par node :
// l'option du graphique « Payé en trop, mois par mois », les lettres et la légende de l'ⓘ, le tableau des totaux et le fichier « Exporter le détail (Excel) ».
// Pourquoi un fichier à part : csv.js et lettres.js ne sont jamais copiés vers le serveur ; surcout-fournisseurs.js (copié, partagé avec l'assistant) n'en importe aucun.
// AUCUN calcul métier : les montants viennent de la base (migration 049, sommes des chiffres de 047) ; on additionne seulement des chiffres déjà calculés pour l'axe.
import { eurosCalcul, quantiteCalcul, moisExacts, lireCalcul } from './calcul-surcout.js';
import { nombre, MOIS_COURTS } from './formats-prix.js';
import { lettresDuGroupe } from './lettres.js';
import { libelleMois, uniteCourte, montantsFournisseur, raisonsFournisseur, lireSurcoutFournisseur } from './surcout-fournisseurs.js';


export const TITRE_BLOC = 'Payé en trop, mois par mois';
/** Écart avec le dessin (n° 5 de la PR) : « au prix d'aujourd'hui » n'est vrai que du montant au dernier prix : on dit seulement par rapport à quoi. */
export const SOUS_TITRE_BLOC = 'par rapport au moins cher de chaque article';
export const SOUS_TITRE_COLONNE = 'dernier prix · prix moyen';
export const TEXTE_INFO_COLONNE = 'Ce que ce fournisseur coûte en plus sur un an, au même volume, par rapport au moins cher de chaque article : au dernier prix, puis au prix moyen.';
export const TEXTE_INDISPONIBLE = 'Le calcul n’est pas disponible pour l’instant.';
export const TEXTE_CALCUL_ILLISIBLE = 'Le calcul n’a pas pu être lu.';
export const TEXTE_LECTURE_CALCUL = 'Lecture du calcul…';
export const LEGENDE_DERNIER = 'au dernier prix';
export const LEGENDE_MOYEN = 'au prix moyen';
/** Le montant au dernier prix (exact) d'une ligne de la base : sert au tri et au filtre de la colonne ; null sans montant (cas F1 à F4). */
export const valeurSurcout = (ligne) => montantsFournisseur(ligne)?.dernier?.exact ?? null;

// ------------------------------------------------------------------ Le graphique
/** « mars », puis « (50 u.) » sur la ligne dessous quand le mois n'a qu'un article et qu'une unité ; avec l'année quand l'axe dépasse 12 mois. */
export function etiquetteMois(m, { avecAnnee = false } = {}) {
  const nom = libelleMois(m.mois, { avecAnnee });
  if (m.quantite === null || m.quantite === undefined) return nom;
  const unite = m.unite ? uniteCourte(m.unite) : 'u.';
  return `${nom}\n(${quantiteCalcul(m.quantite)}${unite ? ` ${unite}` : ''})`;
}
const texteBarre = (v) => (v ? eurosCalcul(v) : '');

/**
 * L'option ECharts du bloc : deux barres par mois (orange = au dernier prix, grise = au prix moyen), la valeur au-dessus de chaque barre (rien sur un mois à 0), le nom du
 * mois dessous. `axe` : de moisDuGraphique ; `c` : les couleurs lues dans le thème (le canvas ne lit pas le CSS) { dernier, moyen, texte, texte2, bordure, panneau }.
 * Fonction PURE (une donnée passée à setOption : aucune chaîne n'est exécutée).
 */
export function optionBarres(axe, c) {
  const avecAnnee = axe.length > 12;
  // Un axe long (plus de 6 mois) serait illisible en noms entiers : « sept. », « déc. », avec l'année au premier mois et à chaque janvier ; le nom entier reste dans l'infobulle.
  // N3-A (02/12/2026) : l'année passe SOUS le mois (« janv. » puis « 2026 »), en 4 chiffres pour ne pas la confondre avec une quantité : sur une seule ligne, « janv. 26 » est
  // plus large que « jan. 26 » et le graphique cachait cette étiquette sur un axe de 13 mois (les étiquettes qui se touchent sont masquées).
  const court = axe.length > 6;
  const libelleAxe = (m, i) => {
    if (!court) return etiquetteMois(m, { avecAnnee });
    // Les abréviations communes de formats-prix.js (« janv. », « févr. », « sept. ») : les mêmes que sur les autres axes, jamais un nom coupé à 3 lettres.
    const x = /^(\d{4})-(\d{2})/.exec(String(m.mois ?? ''));
    const abrege = (x && MOIS_COURTS[Number(x[2]) - 1]) || libelleMois(m.mois);
    const annee = x && (i === 0 || x[2] === '01') ? `\n${x[1]}` : '';
    const quantite = m.quantite === null || m.quantite === undefined ? '' : `\n${quantiteCalcul(m.quantite)}${m.unite ? ` ${uniteCourte(m.unite)}` : ''}`;
    return `${abrege}${annee}${quantite}`;
  };
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Deux étiquettes côte à côte se gêneraient : celle du dernier prix s'écrit vers la gauche de sa barre, celle du prix moyen vers la droite.
  const barre = (nom, cle, couleur, alignement) => ({
    name: nom, type: 'bar', barMaxWidth: 32, barGap: '8%', data: axe.map((m) => m[cle]), itemStyle: { color: couleur, borderRadius: [3, 3, 0, 0] },
    label: { show: true, position: 'top', align: alignement, color: couleur, fontWeight: 500, fontSize: 11, formatter: (p) => texteBarre(p.value) },
    labelLayout: { hideOverlap: true },
  });
  return {
    textStyle: { color: c.texte2 }, animationDuration: 300,
    grid: { left: 8, right: 8, top: 26, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis', confine: true, axisPointer: { type: 'shadow' }, textStyle: { color: c.texte }, backgroundColor: c.panneau, borderColor: c.bordure,
      formatter: (ps) => `<strong>${esc(libelleMois(axe[ps[0].dataIndex].mois, { avecAnnee: true }))}</strong><br/>${ps.map((p) => `${esc(p.seriesName)} : ${eurosCalcul(p.value || 0)}`).join('<br/>')}`,
    },
    xAxis: { type: 'category', data: axe.map(libelleAxe), axisTick: { show: false }, axisLine: { lineStyle: { color: c.bordure } }, axisLabel: { color: c.texte2, interval: 0, hideOverlap: true } },
    yAxis: { type: 'value', show: false, min: 0 },
    series: [barre(LEGENDE_DERNIER, 'dernier', c.dernier, 'right'), barre(LEGENDE_MOYEN, 'moyen', c.moyen, 'left')],
  };
}

// ------------------------------------------------------------------ Le tableau des totaux
/**
 * Le petit tableau sous le graphique (dessin, diapo 4) : { entete: 'Sur 9 mois', lignes: [{ cle, libelle, periode, an, arrondi, raison }] }. `periode` : le total exact des mois
 * couverts ; `an` : le montant sur un an (le MÊME chiffre que la colonne de la liste), `arrondi` pour l'afficher « ≈ 2 000 € » ; `raison` quand le montant manque ou vaut moins de 1 €
 * (la ligne reste et le dit). « (écart 10 € ) » seulement quand le fournisseur n'a qu'UN article plus cher (écart lu dans ses lignes de mois) ; sinon « (2 articles) ».
 */
export function totauxFournisseur(ligne, lignesMois, { periodeMois = null } = {}) {
  const f = lireSurcoutFournisseur(ligne);
  const m = montantsFournisseur(f);
  const r = raisonsFournisseur(f, { periodeMois });
  const mois = f?.mois ?? null;
  const ecartDe = (cle) => { const v = (lignesMois ?? []).map((l) => nombre(l[cle])).find((x) => x !== null); return v ?? null; };
  const suffixe = (n, cle) => (n === 1 && ecartDe(cle) !== null ? ` (écart ${eurosCalcul(ecartDe(cle))})` : n > 1 ? ` (${n} articles)` : '');
  const lignes = [
    { cle: 'dernier', libelle: `Au dernier prix${suffixe(f?.nbPlusChers ?? 0, 'ecart_unitaire')}`, montant: m?.dernier ?? null, periode: f?.surcoutPeriode ?? null, raison: r.dernier },
    { cle: 'moyen', libelle: `Au prix moyen${suffixe(f?.nbPlusChersMoyen ?? 0, 'ecart_unitaire_moyen')}`, montant: m?.moyen ?? null, periode: f?.surcoutPeriodeMoyen ?? null, raison: r.moyen },
  ].map((x) => ({ cle: x.cle, libelle: x.libelle, periode: x.montant ? x.periode : null, an: x.montant ? x.montant.exact : null, arrondi: x.montant ? x.montant.arrondi : null, raison: x.raison }));
  const nbMois = mois ?? f?.periode ?? periodeMois;
  return { entete: nbMois !== null && nbMois !== undefined ? `Sur ${moisExacts(nbMois)} mois` : 'Sur la période', mois, lignes };
}

/**
 * La phrase qui remplace le graphique quand AUCUN des deux montants n'existe (la ligne ne disparaît jamais, elle dit pourquoi) ; null quand au moins un montant existe.
 * F3 : aucun achat ; F2 : pas de comparaison ; F1 : jamais plus cher que le moins cher.
 */
export function phraseSansMontant(ligne, { periodeMois = null } = {}) {
  const f = lireSurcoutFournisseur(ligne);
  const m = montantsFournisseur(f);
  if (m && (m.dernier || m.moyen)) return null;
  if (!f) return `Aucun achat de ce fournisseur sur ${periodeMois ? `les ${periodeMois} derniers mois` : 'la période'}.`;
  if (f.nbArticlesCompares === 0) return 'Pas de comparaison possible : aucun article de ce fournisseur n’est comparé à celui d’un autre fournisseur.';
  const n = f.mois ?? f.periode ?? periodeMois;
  return `Sur ${n !== null && n !== undefined ? `${moisExacts(n)} mois` : 'la période'}, ce fournisseur n’a jamais été plus cher que le moins cher de chaque article.`;
}

// ------------------------------------------------------------------ Les lettres et la légende de l'ⓘ
/**
 * Les lettres des articles des groupes où le fournisseur est plus cher, LES MÊMES que sur la carte de Prix et hausses (lettresDuGroupe : A = l'article où l'on dépense le plus ;
 * un lien pas encore validé passe après, comme `onglet-prix.js`). `calculs` : lignes de v_hausses_calcul_surcout du fournisseur ; `cartes` : lignes de v_hausses_cartes des
 * groupes (dépense de la période) ; `articles` : lignes de v_td_prix_evolution des groupes (fournisseur, désignation, lien). Rend :
 *   noms : Map identifiant de l'article → lettre (à passer à etapesSurcoutFournisseur) ; articles : Map identifiant → désignation ;
 *   legendes : [{ groupe, nom, membres: [{ id, lettre, fournisseur, ceFournisseur }] }], un cadre par groupe.
 */
export function lettresDuDetail({ calculs = [], cartes = [], articles = [] } = {}) {
  const cs = (calculs ?? []).map((x) => lireCalcul(x)).filter(Boolean);
  const siens = new Set(cs.map((c) => String(c.id)));
  const groupes = [...new Set(cs.filter((c) => c.ecart !== null || c.ecartMoyen !== null).map((c) => c.groupe).filter((g) => g !== null && g !== undefined).map(String))];
  const noms = new Map();
  const designations = new Map();
  for (const a of articles ?? []) designations.set(String(a.article_fournisseur_id), String(a.designation || a.reference_fournisseur || a.libelle_reference || '').trim());
  const legendes = [];
  for (const g of groupes) {
    const membres = new Map(); // identifiant → { fournisseur, horsGroupe }
    for (const a of (articles ?? []).filter((x) => String(x.article_reference_id) === g)) membres.set(String(a.article_fournisseur_id), { fournisseur: a.fournisseur ?? '', horsGroupe: a.origine_rapprochement !== 'valide' });
    // Sécurité : les articles cités par les chiffres du calcul (le sien, le moins cher) sont toujours des membres, même si la vue des articles ne les rend pas.
    for (const c of cs.filter((x) => String(x.groupe) === g)) {
      if (!membres.has(String(c.id))) membres.set(String(c.id), { fournisseur: c.fournisseur, horsGroupe: false });
      if (c.moinsCherId && !membres.has(String(c.moinsCherId))) membres.set(String(c.moinsCherId), { fournisseur: c.fournisseurMoinsCher, horsGroupe: false });
      if (c.moinsCherMoyenId && !membres.has(String(c.moinsCherMoyenId))) membres.set(String(c.moinsCherMoyenId), { fournisseur: c.fournisseurMoinsCherMoyen, horsGroupe: false });
    }
    const lettres = lettresDuGroupe(
      [...membres].map(([id, a]) => ({ article_fournisseur_id: id, fournisseur: a.fournisseur, horsGroupe: a.horsGroupe })),
      (cartes ?? []).filter((x) => membres.has(String(x.article_fournisseur_id))).map((x) => ({ article_fournisseur_id: String(x.article_fournisseur_id), montant_ht: x.montant_periode, date_prix: null })),
      null,
    );
    const libelle = ((articles ?? []).find((x) => String(x.article_reference_id) === g)?.libelle_reference ?? '').trim();
    const liste = [...membres].map(([id, a]) => ({ id, lettre: lettres.get(id)?.lettre ?? '', rang: lettres.get(id)?.rang ?? 0, fournisseur: a.fournisseur, ceFournisseur: siens.has(id) }))
      .sort((x, y) => x.rang - y.rang);
    for (const x of liste) noms.set(x.id, x.lettre);
    const propre = cs.find((c) => String(c.groupe) === g);
    legendes.push({ groupe: g, nom: libelle || designations.get(String(propre?.id)) || 'Article interne', membres: liste.map(({ id, lettre, fournisseur, ceFournisseur }) => ({ id, lettre, fournisseur, ceFournisseur })) });
  }
  return { noms, articles: designations, legendes };
}
/** « Bloc béton 20 : A = Fournisseur Vert, B = Fournisseur Bleu (ce fournisseur), C = Fournisseur Rouge » */
export const texteLegende = (l) => `${l.nom} : ${l.membres.map((m) => `${m.lettre} = ${m.fournisseur || 'fournisseur sans nom'}${m.ceFournisseur ? ' (ce fournisseur)' : ''}`).join(', ')}`;

// ------------------------------------------------------------------ « Exporter le détail (Excel) »
export const ENTETES_DETAIL_FOURNISSEUR = Object.freeze(['Mois', 'Article fournisseur', 'Lettre', 'Quantité', 'Unité', 'Écart au dernier prix (€)', 'Payé en trop au dernier prix (€)',
  'Écart au prix moyen (€)', 'Payé en trop au prix moyen (€)', 'Moins cher au dernier prix (fournisseur)', 'Moins cher au prix moyen (fournisseur)', 'Remarque']);
/** Cas 3 tranché par Jérôme (02/12/2026) : dans un fichier, pas de texte dans une colonne de chiffres ; la raison d'un montant absent va dans « Remarque », en toutes lettres. */
export const TEXTE_MONTANT_NON_LU = 'pas disponible pour l’instant';
const remarque = (dernier, moyen) => [dernier ? `Au dernier prix : ${dernier}` : '', moyen ? `Au prix moyen : ${moyen}` : ''].filter(Boolean).join(' ; ');
const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** « surcout-fournisseur-bleu-2026-12-01.csv » : le nom du fournisseur en minuscules, sans accents, et la date. */
export const nomFichierDetail = (fournisseur, jour) => `surcout-${sansAccents(fournisseur).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fournisseur'}-${jour}.csv`;
const decimalesEcart = (v) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? 2 : 4);
const cellEcart = (v) => (v === null || v === undefined ? '' : { nombre: v, decimales: decimalesEcart(v) });
const absent = (v) => v === null || v === undefined;
/** « 0 € (le moins cher) », « 0 € (au prix du moins cher) » : une valeur CONNUE, zéro ; elle s'écrit 0 dans la colonne de chiffres (la remarque garde ses mots). */
const estZeroConnu = (texte) => /^0\s€/.test(String(texte ?? ''));
const cellMontant = (v, raison = '') => (absent(v) ? (estZeroConnu(raison) ? 0 : '') : v);
const raisonDe = (v, raison) => (absent(v) ? raison?.texte ?? TEXTE_MONTANT_NON_LU : '');

/**
 * Le fichier du détail (même contenu que l'ⓘ, sans rien de plus que ce qu'il montre) : { nom, entetes, lignes } à passer à construireCsv (csv.js). Une ligne par mois × article
 * (« 2026-06 ; Bloc béton 20 ; B ; 60 ; u ; 10,00 ; 600,00 ; 6,00 ; 360,00 ; Fournisseur Vert ; Fournisseur Vert ; (remarque) »), puis « Total sur 9 mois », une ligne par article
 * « Sur un an » (son montant exact sur un an, celui de la bulle de sa carte dans Prix et hausses) et « Sur un an » pour le fournisseur (le chiffre de la colonne).
 * `e` : le résultat de etapesSurcoutFournisseur ; `lettres` : Map identifiant → lettre ; `calculs` : lignes de v_hausses_calcul_surcout (pour le nom du moins cher).
 */
export function fichierDetailFournisseur({ fournisseur, e, lettres = new Map(), calculs = [], jour }) {
  const cs = new Map((calculs ?? []).map((x) => lireCalcul(x)).filter(Boolean).map((c) => [String(c.id), c]));
  const moinsCher = (id) => [cs.get(String(id))?.fournisseurMoinsCher ?? '', cs.get(String(id))?.fournisseurMoinsCherMoyen ?? ''];
  const lettreDe = (id) => lettres.get(String(id)) ?? '';
  const mois = e.totaux.mois;
  // Un montant qui MANQUE laisse sa colonne de chiffres VIDE (un zéro connu, « 0 € (le moins cher) », y écrit 0) ; la dernière colonne, « Remarque », dit pourquoi (la raison de l'article ou du total, les mêmes mots que l'écran).
  const raisonsDe = new Map(e.parArticle.map((p) => [String(p.id), p]));
  const raisonLigne = (v, id, cle) => (absent(v) ? raisonsDe.get(String(id))?.[cle] ?? TEXTE_MONTANT_NON_LU : '');
  const total = (libelle, champ) => [libelle, '', '', '', '', '', cellMontant(e.totaux.dernier[champ], e.totaux.dernier.raison?.texte), '', cellMontant(e.totaux.moyen[champ], e.totaux.moyen.raison?.texte), '', '',
    remarque(raisonDe(e.totaux.dernier[champ], e.totaux.dernier.raison), raisonDe(e.totaux.moyen[champ], e.totaux.moyen.raison))];
  const lignes = [
    ...e.lignesMois.map((l) => [l.mois, l.article, lettreDe(l.id), l.quantite === null ? '' : { nombre: l.quantite, decimales: 3 }, l.unite ?? '',
      cellEcart(l.ecart), cellMontant(l.surcout, raisonLigne(l.surcout, l.id, 'raisonDernier')), cellEcart(l.ecartMoyen), cellMontant(l.surcoutMoyen, raisonLigne(l.surcoutMoyen, l.id, 'raisonMoyen')), ...moinsCher(l.id),
      remarque(raisonLigne(l.surcout, l.id, 'raisonDernier'), raisonLigne(l.surcoutMoyen, l.id, 'raisonMoyen'))]),
    total(`Total sur ${mois !== null ? moisExacts(mois) : '?'} mois`, 'periode'),
    ...e.parArticle.map((p) => ['Sur un an', p.article, lettreDe(p.id), '', '', '', cellMontant(p.dernier, p.raisonDernier), '', cellMontant(p.moyen, p.raisonMoyen), ...moinsCher(p.id),
      remarque(absent(p.dernier) ? p.raisonDernier ?? TEXTE_MONTANT_NON_LU : '', absent(p.moyen) ? p.raisonMoyen ?? TEXTE_MONTANT_NON_LU : '')]),
    total('Sur un an (fournisseur)', 'an'),
  ];
  return { nom: nomFichierDetail(fournisseur, jour), entetes: [...ENTETES_DETAIL_FOURNISSEUR], lignes };
}
