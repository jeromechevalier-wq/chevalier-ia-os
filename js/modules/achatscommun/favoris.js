// Favoris (étoiles, par personne) : la logique PURE commune aux modules Achats (23/12/2026). Aucun import, aucun réseau, aucun écran.
// Elle vivait en deux copies (Factures, Chantiers) ; ces deux fichiers la réexportent. La lecture partagée et l'étoile à dessiner sont dans favoris-partages.js.
// Chaque clic ne touche QUE sa clé ; l'étoile change tout de suite ; la réponse du serveur ne fixe que cette clé ;
// un échec n'annule que cette clé (jamais une « photo » entière recollée après coup : deux clics qui se croisent ne s'écrasent pas).
// Règle d'affichage : les favoris EN HAUT, un trait fin, puis tous les autres. Jamais de favori choisi tout seul par l'appli.
// Genres : « chantier » (clé = identifiant), « entreprise » (clé = SIREN : toutes les agences du fournisseur), « article » (article de fournisseur) et « article_interne »
// (clé = identifiant ; migration 174). Module Échéances (migration 216) : « echeance » (la ligne : document puis cible, sans tirets), « echeance_salarie », « echeance_objet ».
// Le genre « agence » d'avant est ignoré à la lecture.
/** Le filtre « Mes favoris » des listes (critère `favoris: 'oui'`, adresse `favoris=oui`). */
export const LIBELLE_MES_FAVORIS = 'Mes favoris seulement';
export const pastilleMesFavoris = (c) => (c?.favoris === 'oui' ? [{ cle: 'favoris', valeur: 'oui', libelle: 'Mes favoris' }] : []);

/** Un nom comparé : sans casse ni accents. */
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

export const GENRE_CHANTIER = 'chantier';
export const GENRE_ENTREPRISE = 'entreprise';
export const GENRE_ARTICLE = 'article';
export const GENRE_ARTICLE_INTERNE = 'article_interne';
export const GENRE_ECHEANCE = 'echeance';
export const GENRE_ECHEANCE_SALARIE = 'echeance_salarie';
export const GENRE_ECHEANCE_OBJET = 'echeance_objet';
export const GENRES = Object.freeze([GENRE_CHANTIER, GENRE_ENTREPRISE, GENRE_ARTICLE, GENRE_ARTICLE_INTERNE, GENRE_ECHEANCE, GENRE_ECHEANCE_SALARIE, GENRE_ECHEANCE_OBJET]);
export const MESSAGE_ERREUR_FAVORI = 'Impossible d’enregistrer ton favori. Réessaie.';
/** Base sans la migration 174 : elle ne connaît pas encore les favoris d'articles (chantiers et fournisseurs marchent). */
export const MESSAGE_FAVORI_PAS_INSTALLE = 'Les favoris d’articles seront disponibles après la mise à jour de la base.';
/** Base sans la migration 216 : elle ne connaît pas encore les favoris des Échéances. */
export const MESSAGE_FAVORI_ECHEANCES_PAS_INSTALLE = 'Les favoris des échéances seront disponibles après la mise à jour de la base.';
export const messageFavori = (e, genre = '') => (e?.detail !== 'favori_genre_inconnu' ? MESSAGE_ERREUR_FAVORI
  : String(genre).startsWith(GENRE_ECHEANCE) ? MESSAGE_FAVORI_ECHEANCES_PAS_INSTALLE : MESSAGE_FAVORI_PAS_INSTALLE);
export const LIBELLE_METTRE_FAVORI = 'Mettre en favori';
export const LIBELLE_RETIRER_FAVORI = 'Retirer des favoris';

/** SIREN (9 premiers chiffres) d'un SIRET de 14 chiffres ; null si le SIRET est absent ou mal formé. C'est la clé du favori « entreprise ». */
export const sirenDeSiret = (siret) => (siret && /^\d{14}$/.test(siret.trim()) ? siret.trim().slice(0, 9) : null);

/** Clé du favori « entreprise » d'une facture : le SIREN du SIRET de son agence, sinon le SIREN lu sur la facture (9 chiffres) ; null si aucun des deux. */
export const cleEntreprise = (siret, siren) => sirenDeSiret(siret) ?? (siren && /^\d{9}$/.test(siren.trim()) ? siren.trim() : null);

export const cleDeFavori = (genre, cle) => `${genre}:${cle}`;
export const ensembleDeFavoris = (liste) => new Set(liste.map((f) => cleDeFavori(f.genre, f.cle)));

/** Nom accessible de l'étoile : l'action qu'un clic fera. */
export const libelleEtoile = (actif) => (actif ? LIBELLE_RETIRER_FAVORI : LIBELLE_METTRE_FAVORI);

/** Favoris lus dans la réponse de la base : seulement les genres connus avec une clé texte (le reste est ignoré). Une réponse qui n'est pas une liste donne une liste vide. */
export const favorisDeReponse = (reponse) => (Array.isArray(reponse) ? reponse.filter((f) => f && GENRES.includes(f.genre) && typeof f.cle === 'string' && f.cle) : []);

const comparer = (a, b) => normaliser(a).localeCompare(normaliser(b), 'fr');

/**
 * Une liste de choix, favoris EN HAUT : l'ordre reçu est gardé dans chaque groupe. Chaque favori porte `favori: true` ; le dernier porte aussi `finFavoris: true` s'il reste d'autres
 * choix dessous (le trait fin). Aucun favori : la liste reçue, telle quelle.
 */
export function favorisEnTete(liste, estFavori) {
  const favoris = liste.filter((x) => estFavori(x));
  if (!favoris.length) return liste;
  const autres = liste.filter((x) => !estFavori(x));
  return [...favoris.map((x, i) => ({ ...x, favori: true, finFavoris: i === favoris.length - 1 && autres.length > 0 })), ...autres];
}

/** Sépare une liste de textes en favoris (triés) et autres (triés), sans casse ni accents. Aucun favori : `favoris` est vide et la liste reste celle d'avant. */
export function ordonnerAvecFavoris(valeurs, estFavori) {
  const tries = [...valeurs].sort(comparer);
  return { favoris: tries.filter(estFavori), autres: tries.filter((v) => !estFavori(v)) };
}

/** Nom affiché (sans casse ni accents) -> clés de favori. Une paire sans clé (facture sans agence, « Sans chantier ») est ignorée : pas d'étoile. Plusieurs clés pour un même nom : l'étoile les prend alors toutes. */
export function clesParNom(paires) {
  const m = new Map();
  for (const { nom, cle } of paires) {
    if (!nom || !nom.trim() || !cle) continue;
    const k = normaliser(nom);
    const l = m.get(k) ?? [];
    if (!l.includes(cle)) l.push(cle);
    m.set(k, l);
  }
  return m;
}

/** Clés à basculer quand on clique l'étoile d'un nom : s'il est en favori, on retire celles qui le sont ; sinon on les met toutes. */
export const clesABasculer = (cles, estFavori) => (cles.some(estFavori) ? cles.filter(estFavori) : cles);

/**
 * Magasin des favoris de la personne. `appel(genre, cle)` met ou retire côté serveur et renvoie l'état APRÈS (true = en favori).
 */
export function creerMagasinFavoris(appel) {
  let favoris = new Set();
  let erreur = null;
  let ecouteurs = [];
  const emettre = () => { for (const f of ecouteurs) f(); };
  const fixer = (k, actif) => { favoris = actif ? new Set(favoris).add(k) : new Set([...favoris].filter((x) => x !== k)); };
  let enCours = {}; // clés dont un clic attend encore la réponse (la lecture initiale ne les écrase pas)
  return {
    lire: () => favoris,
    lireErreur: () => erreur,
    est: (genre, cle) => favoris.has(cleDeFavori(genre, cle)),
    abonner(f) { ecouteurs = [...ecouteurs, f]; return () => { ecouteurs = ecouteurs.filter((x) => x !== f); }; },
    /** Lecture initiale : remplace tout SAUF les clés dont un clic attend encore sa réponse. */
    charger(liste) {
      const pendantes = Object.keys(enCours);
      favoris = new Set([...ensembleDeFavoris(liste)].filter((k) => !pendantes.includes(k)).concat(pendantes.filter((k) => favoris.has(k))));
      emettre();
    },
    /** Un autre magasin a enregistré ce favori : on recopie l'état, sans rien envoyer. */
    noter(genre, cle, actif) { fixer(cleDeFavori(genre, cle), actif === true); emettre(); },
    effacerErreur() { if (erreur) { erreur = null; emettre(); } },
    async basculer(genre, cle) {
      const k = cleDeFavori(genre, cle);
      const etait = favoris.has(k);
      erreur = null;
      enCours = { ...enCours, [k]: (enCours[k] ?? 0) + 1 };
      fixer(k, !etait); emettre();
      try {
        const apres = await appel(genre, cle);
        fixer(k, apres);
      } catch (e) {
        fixer(k, etait);
        erreur = { genre, message: messageFavori(e, genre) };
      }
      const reste = (enCours[k] ?? 1) - 1;
      enCours = reste <= 0 ? Object.fromEntries(Object.entries(enCours).filter(([c]) => c !== k)) : { ...enCours, [k]: reste };
      emettre();
    },
  };
}

/** Branche une liste de filtres sur le magasin : `genre` + table nom -> clés. `peut` dit si une valeur a une étoile ; `erreur` est le message court d'un enregistrement raté. */
export function favorisDeListe(genre, cles, magasin) {
  const clesDe = (o) => cles.get(normaliser(o)) ?? [];
  const estCle = (c) => magasin.est(genre, c);
  return {
    peut: (o) => clesDe(o).length > 0,
    est: (o) => clesDe(o).some(estCle),
    basculer: (o) => { for (const c of clesABasculer(clesDe(o), estCle)) void magasin.basculer(genre, c); },
  };
}
