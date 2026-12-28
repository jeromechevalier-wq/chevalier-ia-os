// Code partagé des modules Achats (D16, 30/11/2026) : LA courbe des prix d'un groupe d'articles en base 100 et LES morceaux de la carte d'un article (pastille de couleur,
// lettre, chiffres), les mêmes dans la fenêtre « Groupe » des Articles et dans Statistiques > Prix et hausses. Aucune lecture ni écriture ici : les lignes d'achat sont données.
// Règles (courbe-prix.js) : une courbe par ARTICLE fournisseur, lettre A, B, C… dans l'ordre de la liste (dépense décroissante), 100 % = le moins cher des premiers prix
// des articles cochés sur la période de l'espace (12 ou 24 mois, plan C8) ; décocher un article retire sa courbe et recalcule le 100 tout de suite.
import { pastilleAVerifier } from './a-verifier.js';
import { h, remplir, iconeInfo, valeurManquante } from '../../os/ui.js';
import { graphique } from './graphique.js';
import { formater } from './formats-prix.js';
import { courbeGroupeOption, courbeEurosOption, enBase100, enEuros, fenetrePeriode } from './courbe-prix.js';
import { periodeAchats } from './periode.js';
import { BULLE_UNITE_NON_LUE, libelleUniteAchat } from './unite-achat.js';
import { feuilleCommune } from './feuille-commune.js';

/** Couleurs des lettres (variables de css/tokens.css, thème clair et sombre) : A orange, B vert, C violet, puis corail, gris lilas et la couleur des liens. */
export const VARIABLES_COULEURS = ['--attention', '--vert', '--violet-clair', '--corail', '--gris-lilas', '--lien'];
export const varCouleur = (i) => `var(${VARIABLES_COULEURS[i % VARIABLES_COULEURS.length]})`;
export const TEXTE_CHARGEMENT_PRIX = 'Chargement des prix…';
export const TEXTE_PRIX_INDISPONIBLES = 'Prix indisponibles pour l’instant';
/** Plan C8 : la période vient du réglage de l'espace (periode.js), jamais écrite en dur. */
export const texteAucunAchat = (m = periodeAchats()) => `Aucun achat sur les ${m} derniers mois`;
export const titreCourbe = (m = periodeAchats()) => `Prix sur ${m} mois, base 100`;
/** Titre de la courbe de la fiche d'un article (dessin B2, rang 3 des onglets) : en euros à l'unité, sans base 100. */
export const TITRE_COURBE_EUROS = 'Courbe des prix (en €)';
export const TEXTE_TOUT_DECOCHE = 'Coche un article pour voir sa courbe.';
export const TEXTE_DECOCHER_CACHE = 'Ici, décocher cache seulement la courbe.';

/** Couleur d'une lettre lue dans le thème (le canvas ne lit pas le CSS). */
function couleursDesLettres(series) {
  const s = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const lire = (nom) => (s ? (s.getPropertyValue(nom) || '').trim() : '') || '#b0aeb3';
  return Object.fromEntries(series.map((x) => [x.lettre, lire(VARIABLES_COULEURS[x.index % VARIABLES_COULEURS.length])]));
}
function couleursTheme() {
  const s = getComputedStyle(document.documentElement);
  const v = (n, d) => (s.getPropertyValue(n) || '').trim() || d;
  return { panneau: v('--panneau', '#29292c'), texte: v('--texte', '#ececee'), texte2: v('--texte2', '#b0aeb3'), bordure: v('--bordure', '#ffffff1a'), serie: v('--attention', '#f2b46b'), neutre: v('--texte2', '#b0aeb3') };
}

/** Tête de la carte d'un article : case (donnée par l'écran), pastille de couleur, lettre, fournisseur, puis ce que l'écran ajoute (villes, badges). */
export function teteArticle({ coche, index, lettre, fournisseur, apres = [] }) {
  feuilleCommune();
  return h('div', { class: 'cg-tete' }, coche,
    h('span', { class: 'cg-pastille', style: { background: varCouleur(index) }, 'aria-hidden': 'true' }),
    h('span', { class: 'cg-lettre', dataset: { role: 'lettre' } }, lettre),
    h('span', { class: 'cg-fournisseur' }, fournisseur, ...apres));
}

/** « Réf. CAR60 · « désignation » » (la désignation est omise quand `designation` est vide). */
export const ligneReference = (reference, designation) => h('span', { class: 'cg-ref' }, [reference ? `Réf. ${reference}` : 'Sans référence', designation ? `« ${designation} »` : null].filter(Boolean).join(' · '));

/** Même affichage que « Prix et hausses » (tableauachats/prix.js, SEUIL_AFFICHAGE_ZERO) : sous 0,05 %, « = 0 % » (affichage seulement : une hausse, même de 0,01 %, est signalée par la pastille, pas par ce texte). */
const variationNulle = (pct) => Math.abs(pct) < 0.05;
const texteVariation = (pct) => (variationNulle(pct) ? '= 0 %' : `${pct > 0 ? '+' : '−'}${formater(Math.abs(pct), 'pourcent1')}`);
/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : le texte de la bulle de chaque chiffre absent d'une carte d'article (les mêmes dans Prix et hausses et dans la fenêtre « Groupe »). */
export const BULLES_CHIFFRES = Object.freeze({
  aucunAchat: 'Aucun achat de cet article sur la période.',
  variationUneDate: 'Variation non calculable : une seule date d’achat.',
  variationSansAchat: 'Variation non calculable : aucun achat de cet article sur la période.',
  // La lecture des prix a échoué : « non lu » n'est pas « aucun achat » (relecture de la PR 910).
  nonLu: 'Pas disponible pour l’instant : les prix n’ont pas pu être lus.',
});
/**
 * Les quatre chiffres d'un article : Dépense (sur les lignes), Premier, Dernier et Variation (ceux de SA COURBE : même prix, même unité, « 3,10 €/kg »).
 * `a` : { depense, prix_premier, prix_dernier, variation_pct, unite } ; null = chiffres pas encore lus (« … »). `dernierDeSecours` : { prix, unite } montré dans
 * « Dernier » quand la courbe n'a pas de point (aucun achat sur la période, ou prix illisibles). `nonLu` : la lecture des prix a échoué ; chaque chiffre absent le dit
 * (« Pas disponible pour l'instant : les prix n'ont pas pu être lus. »), jamais « Aucun achat… », qui serait faux.
 */
export function chiffresArticle(a, { dernierDeSecours = null, details = false, nonLu = false } = {}) {
  // L'unité est un morceau à part : sur une carte étroite (téléphone), « /kg » passe à la ligne au lieu de toucher la colonne voisine.
  const absent = (x) => x === null || x === undefined;
  const manque = (bulle, libelle) => valeurManquante(nonLu ? BULLES_CHIFFRES.nonLu : bulle, libelle);
  const prixU = (x, unite, libelle = '') => (absent(x) ? manque(BULLES_CHIFFRES.aucunAchat, libelle) : [h('span', { class: 'cg-montant' }, formater(x, 'prix')), h('wbr'), libelleUniteAchat(unite) ? h('span', { class: 'cg-unite' }, ` / ${libelleUniteAchat(unite)}`) : iconeInfo(BULLE_UNITE_NON_LUE, `${libelle || 'Prix'} : unité`)]);
  // `details` (Statistiques) : sous chaque prix, sa date (« le 03/02/2026 ») ; sous la dépense, le nombre d'achats.
  const petit = (texte, role) => (details && texte ? h('small', { class: 'cg-detail', dataset: { role } }, texte) : null);
  const cellule = (titre, valeur, role, sous = null) => h('span', { class: 'cg-chiffre', dataset: { role } }, titre, h('b', {}, ...[valeur].flat()), sous);
  const secours = dernierDeSecours && dernierDeSecours.prix !== null && dernierDeSecours.prix !== undefined ? dernierDeSecours : null;
  if (!a) return h('div', { class: 'cg-chiffres', dataset: { role: 'chiffres' } }, cellule('Dépense', '…', 'depense'), cellule('Premier', '…', 'premier'), cellule('Dernier', secours ? prixU(secours.prix, secours.unite) : '…', 'dernier'), cellule('Variation', '…', 'variation'));
  const dernier = a.prix_dernier ?? null;
  return h('div', { class: 'cg-chiffres', dataset: { role: 'chiffres' } },
    cellule('Dépense', absent(a.depense) ? manque(BULLES_CHIFFRES.aucunAchat, 'Dépense') : formater(a.depense, 'euros0'), 'depense', petit(a.nb_achats ? `${a.nb_achats} ${a.nb_achats === 1 ? 'achat' : 'achats'}` : '', 'achats')),
    cellule('Premier', prixU(a.prix_premier, a.unite, 'Premier prix'), 'premier', petit(a.date_premier ? `le ${formater(a.date_premier, 'date')}` : '', 'date-premier')),
    cellule('Dernier', dernier !== null ? prixU(dernier, a.unite) : secours ? prixU(secours.prix, secours.unite) : manque(BULLES_CHIFFRES.aucunAchat, 'Dernier prix'), 'dernier', petit(dernier !== null && a.date_dernier ? `le ${formater(a.date_dernier, 'date')}` : '', 'date-dernier')),
    cellule('Variation', a.a_verifier ? pastilleAVerifier() : absent(a.variation_pct) ? manque(absent(a.prix_premier) && dernier === null ? BULLES_CHIFFRES.variationSansAchat : BULLES_CHIFFRES.variationUneDate, 'Variation') : texteVariation(a.variation_pct), 'variation'));
}

/**
 * La zone de la courbe : titre « Prix sur 24 mois, base 100 » (la période de l'espace), puis la courbe et sa note, ou l'un des états « Chargement des prix… », « Prix
 * indisponibles pour l'instant » (avec « Réessayer ») et « Aucun achat sur les 24 derniers mois ». `surReessayer` : relance la lecture (absent = pas de bouton).
 * `info` (plan C8, dessin validé point 3) : texte de l'icône ⓘ à côté du titre (les longues explications de « Prix et hausses ») ; absent = pas d'icône.
 * `noteDansInfo` (C9) : la phrase « 100 % = … » va dans l'icône ⓘ (avant `info`) au lieu d'être écrite sous la courbe.
 * Rend { racine, chargement(), erreur(), dessiner(series, masques), liberer() } ; `series` : celles de seriesGroupe (prix.js), dans l'ordre des lettres.
 */
export function zoneCourbe({ surReessayer = null, hauteur = 280, charger, info = '', noteDansInfo = false, enEuro = false, sansTitre = false } = {}) {
  feuilleCommune();
  const registre = [];
  const corps = h('div', { class: 'cg-courbe-corps', 'aria-live': 'polite' });
  // C9 (dessin validé par Jérôme le 30/11/2026, point 4) : `noteDansInfo` : la phrase « 100 % = A (…), le moins cher des premiers prix : … » passe dans l'icône ⓘ
  // du titre (fenêtre « Groupe » des Articles) au lieu d'être écrite sous la courbe ; l'icône n'apparaît que quand une courbe est dessinée (sinon `info` seul, ou rien).
  // Relecture Fable : l'icône n'est refaite que si son texte change (sinon une bulle ouverte reste ouverte ; une bulle ouverte remplacée est d'abord fermée : aucune écoute laissée au document), et la place est cachée vide.
  const placeInfo = noteDansInfo ? h('span', { class: 'cg-info', hidden: true }) : null;
  let texteInfo = null;
  const poserInfo = (note = '') => {
    if (!noteDansInfo) return;
    const texte = [note, info].filter(Boolean).join(' ');
    if (texte === texteInfo) return;
    const ancien = placeInfo.querySelector('.bouton-info');
    if (ancien?.classList.contains('ouvert')) ancien.dispatchEvent(new Event('blur')); // ferme l'ancienne bulle (retire son écoute du document)
    texteInfo = texte;
    placeInfo.hidden = !texte;
    remplir(placeInfo, texte ? iconeInfo(texte, 'courbe des prix', { roleTexte: note ? 'note-100' : 'info-courbe' }) : null);
  };
  const titre = h('span', { class: 'cg-titre-ligne' }, h('span', { class: 'etiquette cg-titre-section', dataset: { role: 'titre-courbe' } }, enEuro ? TITRE_COURBE_EUROS : titreCourbe()),
    placeInfo ?? (info ? iconeInfo(info, 'courbe des prix', { roleTexte: 'info-courbe' }) : null));
  poserInfo();
  // `sansTitre` (courbe en euros dans un bloc repliable qui a déjà son titre) : un seul titre ; la ligne « premier → dernier prix » est écrite HORS du bloc (tableau-groupe.js), pas sous la courbe.
  const racine = h('div', { class: 'cg-courbe', dataset: { role: 'courbe-groupe' } }, sansTitre ? null : titre, corps);
  let derniere = null;
  const liberer = () => { for (const g of registre.splice(0)) g.dispose(); };
  const etat = (nom, ...contenu) => { liberer(); derniere = null; corps.dataset.etat = nom; poserInfo(); remplir(corps, ...contenu); };
  // Courbe en euros à l'unité (fiche d'un article) : les vrais prix, un rond par achat ; aucun « 100 % ». Sans achat dans la fenêtre : « Aucun achat sur les N derniers mois ».
  function dessinerEuros(indexees, masques, fenetre, cle) {
    const e = enEuros(indexees, fenetre, masques);
    if (e.series.length === 0) {
      // Tout est décoché (ou masqué) alors qu'il y a des achats : on le dit, ce n'est pas « aucun achat ».
      const toutMasque = indexees.length > 0 && indexees.every((s) => masques.includes(s.id)) && enEuros(indexees, fenetre, []).series.length > 0;
      etat('vide', h('p', { class: 'aide cg-etat', role: 'status', dataset: { role: 'courbe-vide' } }, toutMasque ? TEXTE_TOUT_DECOCHE : texteAucunAchat())); derniere = cle; return;
    }
    liberer();
    corps.dataset.etat = 'courbe';
    poserInfo(`Prix en euros pour 1 ${libelleUniteAchat(e.series[0].unite) || 'unité'} de l’article, un point par jour d’achat.`);
    remplir(corps, graphique(registre, courbeEurosOption(e.series, couleursTheme(), couleursDesLettres(e.series), fenetre), hauteur,
      `Prix sur ${periodeAchats()} mois en euros : ${e.series.map((s) => `${s.lettre}, ${s.fournisseur}`).join(' ; ')}`, charger ? { charger } : {}),
    sansTitre ? null : h('p', { class: 'aide cg-note', dataset: { role: 'note-euros' } }, `Prix en € pour 1 ${libelleUniteAchat(e.series[0].unite) || 'unité'}, une ligne par lettre : ${e.series.map((s) => `${s.lettre} ${formater(s.points[0].prix, 'prix')} → ${formater(s.points[s.points.length - 1].prix, 'prix')}`).join(' · ')}`));
    corps.dataset.courbes = e.series.map((s) => s.lettre).join(',');
    corps.dataset.mode = 'euros';
    derniere = cle;
  }
  return {
    racine,
    liberer,
    chargement: () => etat('chargement', h('p', { class: 'aide cg-etat', role: 'status' }, h('span', { class: 'rond-chargement' }), TEXTE_CHARGEMENT_PRIX)),
    erreur: () => etat('erreur', h('p', { class: 'erreur cg-etat', role: 'alert' }, TEXTE_PRIX_INDISPONIBLES),
      surReessayer ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-prix' }, onclick: () => surReessayer() }, 'Réessayer') : null),
    /** Dessine (ou redessine si les cases ont changé) ; `masques` : identifiants des articles décochés. */
    dessiner(series, masques = []) {
      const fenetre = fenetrePeriode();
      const cle = JSON.stringify([series.map((s) => [s.id, s.unite, s.points.map((p) => [p.date, p.prix])]), [...masques].sort(), fenetre.du, fenetre.au]);
      if (cle === derniere && corps.dataset.etat !== 'chargement' && corps.dataset.etat !== 'erreur') return;
      const indexees = series.map((s, i) => ({ ...s, index: Number.isInteger(s.rang) ? s.rang : i })); // C12 : couleur = rang de la lettre (règle commune)
      if (enEuro) { dessinerEuros(indexees, masques, fenetre, cle); return; }
      const b = enBase100(indexees, fenetre, masques);
      if (b.base === null) {
        const toutDecoche = series.length > 0 && series.every((s) => masques.includes(s.id)) && enBase100(indexees, fenetre).base !== null;
        etat('vide', h('p', { class: 'aide cg-etat', role: 'status', dataset: { role: 'courbe-vide' } }, toutDecoche ? TEXTE_TOUT_DECOCHE : texteAucunAchat()));
        derniere = cle;
        return;
      }
      liberer();
      const titre = `Prix sur ${periodeAchats()} mois en base 100 : ${b.series.map((s) => `${s.lettre}, ${s.fournisseur}`).join(' ; ')}`;
      const option = courbeGroupeOption(b.series, couleursTheme(), couleursDesLettres(b.series), fenetre);
      const o = b.origine;
      corps.dataset.etat = 'courbe';
      const note = `100 % = ${o.lettre} (${o.fournisseur}), le moins cher des premiers prix : ${formater(b.base, 'prix')}${o.unite ? ` / ${libelleUniteAchat(o.unite)}` : ''} en ${formater(o.date, 'mois_court')}.`;
      poserInfo(note);
      remplir(corps, graphique(registre, option, hauteur, titre, charger ? { charger } : {}),
        noteDansInfo ? null : h('p', { class: 'aide cg-note', dataset: { role: 'note-100' } }, note));
      corps.dataset.base = String(Math.round(b.base * 10000) / 10000);
      corps.dataset.courbes = b.series.map((s) => s.lettre).join(',');
      derniere = cle;
    },
  };
}
