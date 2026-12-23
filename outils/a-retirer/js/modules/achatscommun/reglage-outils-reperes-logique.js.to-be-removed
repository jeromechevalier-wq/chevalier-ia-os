// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// Réglages > Achats > « Outils » (PR 12d-2) : la LOGIQUE PURE de la section de rattrapage des repères (textes, nombres, décisions de la boucle). Aucun accès au document : testée sous Node.
// Le serveur décide (`achats_reperes_lot_*`), l'écran ne recalcule rien : il met en forme ce que le serveur rend et dit quand une donnée manque.

export const TITRE_SECTION = 'Outils';
export const TITRE_BLOC = 'Surligner les anciennes factures';
export const LIGNE_TRACE = 'Ajouté par la PR 12d · temporaire';
export const TEXTE_AIDE = 'Le surlignage montre, sur le PDF, où est écrite chaque ligne. Les factures reçues maintenant l’ont déjà. Cet outil rattrape les anciennes.';
export const TEXTE_FIN = 'Rattrapage terminé : toutes les anciennes factures sont surlignables.';
export const BULLE_IMAGES = 'Inconnu pour l’instant : il faut ouvrir chaque fichier pour le savoir. Le nombre s’affiche après « Continuer sur les autres ».';
export const BULLE_COUT_ESSAI = 'Pas assez de données : aucun appel de ce type n’a encore été noté. L’essai donnera le coût réel.';
export const BULLE_COUT_SUITE = 'Pas assez de données : aucun appel de ce type n’a encore été noté. Fais d’abord l’essai sur 10 factures : il donnera le coût réel.';
export const BULLE_AUCUN_CADRE = 'Aucun cadre sûr : la ligne est lue, mais je ne sais pas où elle est écrite sur la page.';
export const BULLE_IMAGE_NON_LUE = 'Cette facture est une photo : l’application ne sait pas la lire, donc elle n’a pas de ligne à encadrer.';
export const BULLE_COUT_INCONNU = 'Le service d’IA n’a pas renvoyé le coût de cet appel.';
export const TEXTE_ERREUR_FACTURE = 'Une facture n’a pas pu être traitée : j’ai arrêté. Rien n’est perdu. « Reprendre » continue sans repayer une facture déjà faite.';
export const TEXTE_PLAFOND_JOUR = 'Arrêté : le plafond du jour est atteint, reprise demain.';
export const TEXTE_ARRET_MANUEL = 'Arrêté. Rien n’est perdu : « Reprendre » continue sans repayer une facture déjà faite.';
export const TEXTE_EFFACER = 'Les repères posés par l’essai seront retirés. Aucune facture n’est modifiée. Refaire l’essai relira les scans avec l’IA (nouveau coût).';
export const FINALES = Object.freeze(['trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon']);
export const LIBELLES_GENRE = Object.freeze({ pdf_texte: 'PDF', facturx: 'Factur-X', pdf_scanne: 'Scan', image: 'Image', sans_pdf: 'Sans PDF', illisible: 'Illisible' });

const entier = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.trunc(Number(v))) : 0);
const nombreOuNul = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pluriel = (n, un, plusieurs) => (n === 1 || n === 0 ? un : plusieurs);
const FORMAT_EUROS = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 3 });

/** Un montant en euros (nombre d'euros) : « 0,05 € ». Nul ou illisible : null (l'écran écrit alors « – » et son ⓘ). */
export function euros(valeur) {
  const v = nombreOuNul(valeur);
  return v === null || v < 0 ? null : FORMAT_EUROS.format(v);
}
/** Une estimation du serveur (en CENTIMES) : « 0,04 € », ou null si elle est inconnue. */
export const eurosDepuisCentimes = (centimes) => { const c = nombreOuNul(centimes); return c === null ? null : euros(c / 100); };

/** « 2026-12-12 » : « 12/12/2026 ». Tout autre texte : null. */
export function dateFr(texte) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(texte ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** La section est-elle dans la page ? Le serveur décide (`a_rattraper`) ; l'écran ne recalcule rien. Tout doute (état absent, moteur n8n, migration absente) : non. */
export function sectionVisible(etat) {
  if (!etat || typeof etat !== 'object' || etat.ok !== true) return false;
  if (etat.moteur !== 'notre_code' || etat.non_installe === true) return false;
  const reste = entier(etat.a_rattraper);
  return reste > 0 || Boolean(etat.essai) || (Boolean(etat.suite) && entier(etat.suite.reste) > 0);
}
/** Rattrapage fini : plus rien à rattraper et aucun essai à voir ou à effacer (le message de fin puis la disparition). */
export const rattrapageFini = (etat) => Boolean(etat) && etat.ok === true && etat.moteur === 'notre_code' && etat.non_installe !== true && entier(etat.a_rattraper) === 0 && !etat.essai;

/** Les trois nombres de l'état : { avec, sans, images } ; `images` null tant que le recensement de la suite n'est pas fait. */
export function nombresEtat(etat) {
  return { avec: entier(etat?.avec_reperes), sans: entier(etat?.a_rattraper), images: etat?.images === null || etat?.images === undefined ? null : entier(etat.images) };
}
/** Les trois morceaux de la phrase d'état. `images` null : le morceau est « images ou scans : » suivi de « – ⓘ » (écrit par l'écran). */
export function phraseEtat(etat) {
  const { avec, sans, images } = nombresEtat(etat);
  return {
    avec: `${avec} ${pluriel(avec, 'facture a déjà ses repères', 'factures ont déjà leurs repères')}`,
    sans: `${sans} ${pluriel(sans, 'n’en a pas', 'n’en ont pas')}`,
    images: images === null ? null : `${images} ${pluriel(images, 'est une image ou un scan', 'sont des images ou des scans')}`,
  };
}

/** Compte les genres de la liste de l'essai : { pdf_texte, facturx, scans, autres, total }. */
export function compterGenres(factures) {
  const c = { pdf_texte: 0, facturx: 0, scans: 0, autres: 0, total: 0 };
  for (const f of Array.isArray(factures) ? factures : []) {
    c.total += 1;
    if (f?.genre === 'pdf_texte') c.pdf_texte += 1;
    else if (f?.genre === 'facturx') c.facturx += 1;
    else if (f?.genre === 'pdf_scanne') c.scans += 1;
    else c.autres += 1;
  }
  return c;
}
/** « L'essai porte sur 10 factures (6 PDF avec texte, 2 Factur-X, 2 scans). » */
export function phraseEssai(factures) {
  const c = compterGenres(factures);
  const morceaux = [`${c.pdf_texte} PDF avec texte`, `${c.facturx} Factur-X`, `${c.scans} ${pluriel(c.scans, 'scan', 'scans')}`];
  if (c.autres > 0) morceaux.push(`${c.autres} ${pluriel(c.autres, 'autre', 'autres')}`);
  return `L’essai porte sur ${c.total} ${pluriel(c.total, 'facture', 'factures')} (${morceaux.join(', ')}).`;
}
/** La phrase « sans scan » de la fenêtre de l'essai. `vues` : le nombre de fichiers regardés (inconnu : null). */
export const phraseSansScan = (vues) => (entier(vues) > 0 ? `Aucun scan parmi les ${entier(vues)} factures regardées : l’essai se fait sans IA.` : 'Aucun scan dans l’essai : l’essai se fait sans IA.');

/** L'essai en rangées de deux colonnes de cinq (comme le dessin) : [[gauche, droite], …]. */
export function rangeesEssai(factures) {
  const liste = Array.isArray(factures) ? factures : [];
  const moitie = Math.ceil(liste.length / 2);
  return Array.from({ length: moitie }, (_, i) => [liste[i] ?? null, liste[i + moitie] ?? null]);
}

/** Ce que dit la colonne « Résultat » : { texte, bulle|null }. Jamais un nom de fichier ni de fournisseur. */
export function resultatLigne(f) {
  const nb = entier(f?.nb_reperes);
  switch (f?.issue) {
    case 'trouves': return nb > 0 ? { texte: `${nb} ${pluriel(nb, 'repère', 'repères')}`, bulle: null } : { texte: 'repères déjà posés', bulle: null };
    case 'aucun_cadre': case 'ia_sans_cadre': return { texte: 'aucun repère trouvé', bulle: BULLE_AUCUN_CADRE };
    case 'image_non_lue': return { texte: 'image non lue', bulle: BULLE_IMAGE_NON_LUE };
    case 'sans_pdf': return { texte: 'sans PDF', bulle: null };
    case 'illisible': return { texte: 'illisible', bulle: null };
    case 'abandon': return { texte: 'abandonnée après deux essais', bulle: null };
    case 'erreur': return { texte: 'à reprendre', bulle: null };
    default: return { texte: 'en attente', bulle: null };
  }
}

/** Le coût de l'essai : { eur: '0,05 €' | null, inconnu: bool }. Inconnu = un scan a été lu et son coût n'est pas noté. */
export function coutEssai(essai) {
  const lus = (essai?.factures ?? []).filter((f) => f?.genre === 'pdf_scanne' && FINALES.includes(f?.issue) && f?.issue !== 'abandon');
  if (lus.some((f) => nombreOuNul(f.cout_eur) === null)) return { eur: null, inconnu: true };
  return { eur: euros(essai?.cout_eur ?? 0), inconnu: false };
}

/** Le nombre de factures faites et le total d'un essai, lus dans la liste rendue par le serveur. */
export function avancementEssai(essai) {
  const liste = Array.isArray(essai?.factures) ? essai.factures : [];
  return { fait: liste.filter((f) => FINALES.includes(f?.issue)).length, total: liste.length };
}

/** La fenêtre du plan de la suite : { sansIA, scans, estimation (texte ou null), peutLancer, raison|null }. `genres` : les genres rendus par `preparer` (facultatif). */
export function planSuite(suite, genres = null) {
  const total = entier(suite?.total);
  const scans = entier(suite?.plan_appels);
  const sansIA = genres && typeof genres === 'object' ? entier(genres.pdf_texte) + entier(genres.facturx) : Math.max(0, total - scans);
  const estimation = scans > 0 ? eurosDepuisCentimes(suite?.plan_estimation_centimes) : null;
  const inconnu = scans > 0 && estimation === null;
  return { sansIA, scans, estimation, peutLancer: !inconnu, inconnu, raison: inconnu ? BULLE_COUT_SUITE : null };
}

/** C5a (22/12/2026) : le plafond d'argent de l'IA pour l'espace, réglable par le titulaire. Bornes par défaut (le serveur les rend aussi dans l'état et contrôle de son côté). */
export const PLAFOND_MIN_EUR = 0.1;
export const PLAFOND_MAX_EUR = 10;
export const BULLE_PLAFOND = 'Plafond illisible pour l’instant : les scans s’arrêtent par prudence. Réessaie dans un instant.';
/** C5a (relecture) : le taux de cadres de l'essai, dit dans le bilan (l'essai mesure, il ne s'arrête pas à 30 %). « 6 lignes sur 12 sans cadre », « toutes les lignes ont leur cadre », ou null (rien mesuré). */
export function phraseCadresEssai(essai) {
  const lignes = entier(essai?.lignes_mesurees);
  const sans = Math.min(lignes, entier(essai?.lignes_sans_cadre));
  if (lignes === 0) return null;
  if (sans === 0) return `Cadres : les ${lignes} lignes mesurées ont leur cadre.`;
  return `Cadres : ${sans} ${pluriel(sans, 'ligne', 'lignes')} sur ${lignes} sans cadre (${Math.round((sans * 100) / lignes)} %). Au-delà de 30 %, « Continuer sur les autres » s’arrêtera.`;
}
export const TEXTE_PLAFOND_AIDE = 'Au-delà de ce montant d’IA pour l’espace, le rattrapage s’arrête tout seul, sans rien perdre.';
/** La ligne du plafond : { plafond: '3,00 €' | null, depense: '0,02 €' | null }. `plafond` null : l'écran écrit « – ⓘ ». */
export function lignePlafond(etat) {
  return { plafond: euros(etat?.plafond_ia_eur), depense: euros(etat?.cout_connu_eur ?? 0) };
}
/** Les bornes du plafond, lues dans l'état (le serveur fait foi), sinon celles par défaut. */
export function bornesPlafond(etat) {
  const min = nombreOuNul(etat?.plafond_ia_min_eur);
  const max = nombreOuNul(etat?.plafond_ia_max_eur);
  return { min: min !== null && min > 0 ? min : PLAFOND_MIN_EUR, max: max !== null && max > 0 ? max : PLAFOND_MAX_EUR };
}
/** Le texte saisi (« 3 », « 2,5 », « 2,50 € ») en euros, ou null s'il n'est pas un montant au centime entre les bornes. */
export function lirePlafondSaisi(texte, { min = PLAFOND_MIN_EUR, max = PLAFOND_MAX_EUR } = {}) {
  const t = String(texte ?? '').replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) && v >= min - 1e-9 && v <= max + 1e-9 ? Math.round(v * 100) / 100 : null;
}
/** Le message d'une saisie refusée : « Écris un montant de 0,10 € à 10,00 €, au centime près. » */
export const messagePlafondRefuse = ({ min = PLAFOND_MIN_EUR, max = PLAFOND_MAX_EUR } = {}) => `Écris un montant de ${euros(min)} à ${euros(max)}, au centime près.`;

/** Le suivi d'un recensement : { fait, total } d'après la réponse de `preparer` (l'essai s'arrête à 60 fichiers). */
export function avancementRecensement(reponse, etape, vuesMax = 60) {
  const vues = entier(reponse?.vues);
  const total = vues + entier(reponse?.restant);
  return { fait: vues, total: etape === 'essai' ? Math.min(vuesMax, Math.max(vues, total)) : Math.max(vues, total) };
}

/**
 * Que faire après UNE réponse de `traiter` ? { suite: 'continuer' | 'fini' | 'stop', message|null }.
 * Garde-fous : un arrêt du serveur (coût de l'IA, repères non retrouvés, plafond d'argent, IA refusée, coût non rangé), la moindre erreur de facture, le plafond du jour, une clé absente.
 */
export function decisionApresTraiter(r) {
  if (!r || typeof r !== 'object') return { suite: 'stop', message: TEXTE_ERREUR_FACTURE };
  if (r.arret) return { suite: 'stop', message: String(r.message || 'Arrêté. Rien n’est perdu.') };
  if (r.ia_non_reglee) return { suite: 'stop', message: String(r.message || 'La clé de l’IA de cet espace n’est pas réglée : les scans attendent.') };
  if (r.cout_inconnu) return { suite: 'stop', message: String(r.message || BULLE_COUT_SUITE) };
  if (r.fait === true && (r.issue === 'erreur' || r.issue === 'abandon')) return { suite: 'stop', message: TEXTE_ERREUR_FACTURE };
  if (r.fini === true) return { suite: 'fini', message: null };
  if (r.plafond_atteint === true && r.fait !== true) return { suite: 'stop', message: TEXTE_PLAFOND_JOUR };
  if (r.fait !== true) return { suite: 'stop', message: r.deja_en_cours ? 'Une facture est déjà en cours de lecture : réessaie dans un instant.' : TEXTE_ERREUR_FACTURE };
  return { suite: 'continuer', message: null };
}
