// Code commun des listes à « vues » (spec vues, listes et onglets, PR P2) : la phrase sous le titre, les cas « 0 ✓ », « au moins N », « rien trouvé », les mots des boutons
// et les textes de bulle communs à toutes les listes (Factures, puis Négociations et Hausses). Logique PURE : aucun import, aucun réseau, aucun écran ;
// la barre commune des listes (js/modules/crm/barre-liste.js, `phraseListe`) dessine ce que cette fonction décrit.

// Le pourcentage d'un rond, en euros : la même règle pour la fiche d'une facture, la liste des factures et le tableau de bord (rangée ici : fichier pur, déjà chargé au démarrage).
/**
 * LA règle : `nombre` morceaux, dont `reste` encore à faire ; `montants` d'entre eux ont un montant ; `total` et `fait` en centimes.
 * Pas de montant lu ou total pas positif : `pct` null (l'écran dit « – ⓘ ») ; plus rien à faire : 100 ; sinon arrondi EN DESSOUS, entre 0 et 99 (jamais 100 tant qu'il reste quelque chose).
 */
export function pourcentDeSommes({ nombre, reste, montants, total, fait }) {
  const aFaire = reste > 0;
  if (!(montants > 0) || !(total > 0)) return { pct: null, complet: nombre > 0 && !aFaire };
  if (!aFaire) return { pct: 100, complet: true };
  return { pct: Math.max(0, Math.min(99, Math.floor(((fait ?? 0) * 100) / total))), complet: false };
}

/** M6 : bulle de la phrase quand la lecture a été plafonnée. */
export const BULLE_LISTE_INCOMPLETE = 'Liste incomplète : les totaux et la recherche ne portent pas sur toutes les lignes.';
/** M9 : bulle d'une vue grisée dans le bouton « Vue ▾ ». */
export const BULLE_VUE_ILLISIBLE = 'Cette vue ne peut pas s’afficher pour le moment.';

/** Mots des boutons du cas « rien trouvé » : recherche seule, filtre seul, les deux. */
export const MOTS_EFFACER = Object.freeze({ recherche: 'Effacer la recherche', filtre: 'Enlever le filtre', tout: 'Tout effacer' });

/** Le nom du type de liste, au singulier et au pluriel (« facture », « factures »). 0 et 1 prennent le singulier, comme sur les dessins (« 0 facture »). */
export const accorder = (nom, n) => (n > 1 ? nom.plusieurs : nom.un);

/** Flèche du sens de tri : ↓ décroissant, ↑ croissant. */
export const flecheTri = (sens) => (sens === 'asc' ? '↑' : '↓');

const gras = (texte) => ({ texte, gras: true });
const simple = (texte) => ({ texte });

/**
 * Description de la phrase sous le titre d'une liste (le dessin la montre en un seul paragraphe).
 * Entrée : `nom` { un, plusieurs } ; `nombre` (lignes affichées, après vue, filtres ajoutés et recherche) ; `nombreTest` (dont de test) ; `tri` { libelle, sens } ;
 * `texteVue` (critères de la vue en toutes lettres) ; `filtres` [{ texte, cle, valeur }] (filtres ajoutés par la personne) ; `recherche` ; `complete` (lecture entière) ;
 * `lignesVue` (lignes de la vue avant filtres ajoutés et recherche) ; `baseVide` (la base n'a aucune ligne, lecture entière) ; `texteVideVue` ; `texteBaseVide`.
 * Sortie : { texte (le texte entier, sans le « ✕ » ni le ⓘ), parties [{ texte, gras? }, { filtre }, { info }], coche, bouton ('recherche' | 'filtre' | 'tout' | null) }.
 */
export function construirePhrase({
  nom, nombre, nombreTest = 0, tri, texteVue, filtres = [], recherche = '', complete = true, lignesVue = nombre, baseVide = false, texteVideVue = '', texteBaseVide = '',
}) {
  const termine = (parties, coche = false, bouton = null) => ({ texte: parties.map((p) => p.texte ?? '').join(''), parties, coche, bouton });
  const cherche = String(recherche ?? '').trim() !== '';
  const aFiltre = filtres.length > 0;

  // 1. La base n'a aucune ligne (lue en entier) : quelle que soit la vue.
  if (baseVide && complete) return termine([gras('0'), simple(' ✓ · '), simple(texteBaseVide)], true);

  const fin = () => {
    const parties = [simple(' · trié par '), gras(`${tri.libelle} ${flecheTri(tri.sens)}`), simple(' · vue : '), gras(texteVue)];
    if (aFiltre) {
      parties.push(simple(' + ton filtre : '));
      filtres.forEach((f, i) => {
        if (i > 0) parties.push(simple(' · '));
        parties.push({ texte: f.texte, gras: true, filtre: { cle: f.cle, valeur: f.valeur, texte: f.texte } });
      });
    }
    return parties;
  };

  // 2. Lecture plafonnée : jamais un total présenté comme complet, jamais de coche ni de texte de vue vide.
  if (!complete) return termine([simple('au moins '), gras(String(nombre)), simple(` ${accorder(nom, nombre)}`), { texte: '', info: BULLE_LISTE_INCOMPLETE }, ...fin()]);

  if (nombre === 0) {
    // 3. La vue elle-même n'a aucune ligne : « 0 ✓ » et la phrase de la vue.
    if (lignesVue === 0) return termine([gras('0'), simple(' ✓ · '), simple(texteVideVue)], true);
    // 4. La recherche ou un filtre ajouté ne trouve rien : pas de coche (rien n'est fini).
    const parties = [gras('0'), simple(` ${accorder(nom, 0)}`)];
    if (cherche) parties.push(simple(' pour « '), gras(String(recherche).trim()), simple(' »'));
    if (aFiltre) parties.push(simple(' avec ton filtre'));
    parties.push(simple(' dans cette vue.'));
    return termine(parties, false, cherche && aFiltre ? 'tout' : cherche ? 'recherche' : 'filtre');
  }

  // 5. Cas ordinaire.
  const parties = [gras(String(nombre)), simple(` ${accorder(nom, nombre)}`)];
  if (nombreTest > 0) parties.push(simple(' dont '), gras(String(nombreTest)), simple(' de test'));
  return termine([...parties, ...fin()]);
}

/** Le mot affiché de chaque classe du « Poids » (décision du 08/12/2026) : à l'écran et dans l'export « Fort », « Moyen », « Faible » ; la base, le serveur, les adresses et les vues
 *  enregistrées gardent A, B, C (les lettres A, B, C de l'écran désignent les fournisseurs). */
export const MOTS_POIDS = Object.freeze({ A: 'Fort', B: 'Moyen', C: 'Faible' });
