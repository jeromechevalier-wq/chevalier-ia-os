// Magasin des « postes » de travail : logique pure, en mémoire, sans écran (spec vues-listes-onglets, O3, O4, O8, O10, O11).
// Un « poste » est le NOM DE CODE d'un onglet de travail (décision Q8) : à l'écran, le mot sera « Onglets ».
// Ne pas confondre avec `js/os/onglets.js`, qui sert la barre d'onglets d'un module : c'est autre chose.
// La coque (js/os/shell.js) crée un magasin par session et le branche sur la barre (js/os/barre-postes.js) par la logique de js/os/postes-coque.js (P5).
// Rien n'est gardé au rechargement (O12) et aucun état global de module : chaque magasin est indépendant.
// Les textes (titre, adresse) sont gardés tels quels, bruts : c'est l'écran qui les échappera.

const LIMITE_NOM = 12;

function erreur(message) {
  return new Error(`postes : ${message}`);
}

function texteNonVide(valeur, nom) {
  if (typeof valeur !== 'string' || valeur.trim() === '') throw erreur(`${nom} doit être un texte non vide`);
  return valeur;
}

function texte(valeur, nom) {
  if (typeof valeur !== 'string') throw erreur(`${nom} doit être un texte`);
  return valeur;
}

// Copie profonde d'un état « simple » (objets, listes, textes, nombres, booléens, null) ; tout le reste est refusé.
function copierEtat(valeur, chemin = 'etat', vus = []) {
  if (valeur === null || typeof valeur === 'string' || typeof valeur === 'boolean') return valeur;
  if (typeof valeur === 'number') {
    if (!Number.isFinite(valeur)) throw erreur(`${chemin} contient un nombre invalide`);
    return valeur;
  }
  if (typeof valeur !== 'object') throw erreur(`${chemin} contient une valeur non copiable (${typeof valeur})`);
  if (vus.includes(valeur)) throw erreur(`${chemin} contient une boucle`);
  const pile = vus.concat([valeur]);
  if (Array.isArray(valeur)) return valeur.map((v, i) => copierEtat(v, `${chemin}[${i}]`, pile));
  const proto = Object.getPrototypeOf(valeur);
  if (proto !== Object.prototype && proto !== null) throw erreur(`${chemin} n'est pas un objet simple`);
  const copie = {};
  for (const k of Object.keys(valeur)) copie[k] = copierEtat(valeur[k], `${chemin}.${k}`, pile);
  return copie;
}

function copierSous(s) {
  const c = { cle: s.cle, titre: s.titre, adresse: s.adresse };
  if (s.icone) c.icone = s.icone; // nom d'une icône de js/os/ui.js (facultatif)
  return c;
}

// Un poste à DEUX NIVEAUX (onglet principal = une chose parente ; dessous une rangée de sous-onglets : sa fiche d'abord, puis chaque élément ouvert) porte en plus
// `fiche` ({ titre, adresse }), `sous` (les éléments ouverts, dans l'ordre d'ouverture), `sousActif` (clé de l'élément affiché, null = la fiche) et `etiquette` (texte ou null).
// Un poste ordinaire n'a aucun de ces champs : sa copie est identique à celle d'avant.
// `famille` (onglets par famille, 06/12/2026) : la famille de travail du poste (« chantiers », « fournisseurs »…), recopiée seulement quand elle est posée.
function copierPoste(p) {
  const copie = { cle: p.cle, type: p.type, titre: p.titre, adresse: p.adresse, etat: copierEtat(p.etat) };
  if (p.famille) copie.famille = p.famille;
  if (p.fiche) {
    copie.fiche = { titre: p.fiche.titre, adresse: p.fiche.adresse, ...(p.fiche.icone ? { icone: p.fiche.icone } : {}) };
    copie.sous = p.sous.map(copierSous);
    if (p.volets?.length) copie.volets = p.volets.map(copierSous);
    copie.sousActif = p.sousActif;
    copie.etiquette = p.etiquette;
  }
  return copie;
}

// Texte d'identité d'une chose : même forme quel que soit l'écrit (casse, espaces, accents composés). Sert à la clé d'une chose connue seulement par son NOM
// (ex. un fournisseur lu sur une facture, sans fiche) : le module qui ouvre l'onglet et la coque qui lit l'adresse calculent la même clé.
export function normaliserIdentifiant(texte) {
  return String(texte ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Clé d'un poste de liste : un poste par type de liste.
export function cleDeListe(typeListe) {
  texteNonVide(typeListe, 'le type de liste');
  return `liste:${typeListe}`;
}

// Clé d'un poste de chose parente : un poste par chose. Une liste et une chose ne se confondent jamais (préfixes différents).
export function cleDeChose(typeChose, identifiant) {
  texteNonVide(typeChose, 'le type de chose');
  texteNonVide(identifiant, 'l\'identifiant de la chose');
  return `chose:${typeChose}:${identifiant}`;
}

// Nom raccourci à l'écran (O11) : 12 caractères au plus puis « … ». On compte des caractères (points de code, forme NFC).
// `limite` (facultative) : l'onglet « Résultats : point q » de la recherche globale en a une plus longue (dessin validé le 05/12/2026 : le texte s'y lit en entier).
export function nomAffiche(nom, limite = LIMITE_NOM) {
  texteNonVide(nom, 'le nom');
  const signes = Array.from(nom.normalize('NFC'));
  if (signes.length <= limite) return signes.join('');
  return `${signes.slice(0, limite).join('')}…`;
}

const familleValide = (famille) => {
  if (famille === undefined || famille === null) return null;
  return texteNonVide(famille, 'la famille');
};

export function creerMagasinPostes() {
  let postes = []; // dans l'ordre d'ouverture (gauche à droite)
  let cleActive = null; // null = aucun onglet actif : une PAGE est affichée (le menu ne crée jamais d'onglet de chose, décision du 06/12/2026 ; l'onglet principal fixe d'une liste, 16/12/2026, n'est pas rangé ici)
  // Mémoire de PAGE (06/12/2026) : l'état d'une page de liste (filtres, tri, vue, défilement…), rangé par clé de page, sans onglet. En mémoire seulement (O12).
  const pages = new Map();
  // Hauteur de défilement retenue (A13) : par poste, puis par adresse (la fiche et chaque sous-onglet ont la leur). Rangée à part de `etat` ; un poste fermé puis rouvert est un
  // nouvel objet, donc repart en haut. En mémoire seulement (O12).
  const hauteurs = new WeakMap();
  let derniere = null; // la dernière PAGE affichée (route relative) : où revenir quand on ferme le dernier onglet d'une famille

  const index = (cle) => postes.findIndex((p) => p.cle === cle);

  function ouvrir({ cle, type, titre, adresse, etat, famille } = {}) {
    texteNonVide(cle, 'la clé');
    texteNonVide(type, 'le type');
    texte(titre, 'le titre');
    texte(adresse, 'l\'adresse');
    const fam = familleValide(famille);
    const etatCopie = etat === undefined ? {} : copierEtat(etat); // toutes les vérifications avant toute écriture
    const i = index(cle);
    if (i >= 0) {
      // Retrouve le poste : état gardé conservé, titre et adresse mis à jour.
      postes[i].titre = titre;
      postes[i].adresse = adresse;
      cleActive = cle;
      return copierPoste(postes[i]);
    }
    const poste = { cle, type, titre, adresse, etat: etatCopie, ...(fam ? { famille: fam } : {}) };
    postes = postes.concat([poste]);
    cleActive = cle;
    return copierPoste(poste);
  }

  // Remplace UN poste (pas forcément l'actif) par un autre À LA MÊME PLACE de la barre (« Créer la fiche » : l'onglet du nom lu devient celui de la fiche créée). Le nouveau poste est actif et a un état vide.
  // Si la clé du nouveau existe déjà ailleurs : l'ancien disparaît et celui qui existe est retrouvé (jamais deux postes de même clé). Rend la copie du poste devenu actif.
  function remplacerEnPlace(cleAncienne, { cle, type, titre, adresse, famille } = {}) {
    texteNonVide(cle, 'la clé');
    texteNonVide(type, 'le type');
    texte(titre, 'le titre');
    texte(adresse, 'l\'adresse');
    const fam = familleValide(famille);
    const i = index(cleAncienne);
    if (i < 0) throw erreur(`poste inconnu : ${String(cleAncienne)}`);
    const iNouveau = index(cle);
    if (iNouveau >= 0 && iNouveau !== i) {
      postes[iNouveau].titre = titre;
      postes[iNouveau].adresse = adresse;
      postes = postes.filter((p) => p.cle !== cleAncienne);
    } else if (iNouveau === i) {
      postes[i].titre = titre;
      postes[i].adresse = adresse;
    } else {
      postes = postes.map((p, k) => (k === i ? { cle, type, titre, adresse, etat: {}, ...(fam ? { famille: fam } : {}) } : p));
    }
    if (fam) postes[index(cle)].famille = fam; // la famille suit le type du NOUVEAU poste (B2)
    cleActive = cle;
    return copierPoste(postes[index(cle)]);
  }

  // Remplace le poste ACTIF par une autre liste en gardant sa place (P5 : une adresse ouverte dans l'onglet en cours).
  //  - clé égale à celle du poste actif : seuls le titre et l'adresse changent, la place et l'état gardé sont conservés ;
  //  - la clé existe déjà sur un AUTRE poste : celui-ci devient actif et prend la nouvelle adresse et le nouveau titre (jamais deux postes de même clé), le poste actif d'avant reste tel quel ;
  //  - sinon : le poste actif devient ce nouveau poste, à la même place, avec un état vide (l'écran n'est pas le même).
  function remplacerActif({ cle, type, titre, adresse } = {}) {
    texteNonVide(cle, 'la clé');
    texteNonVide(type, 'le type');
    texte(titre, 'le titre');
    texte(adresse, 'l\'adresse');
    const iActif = cleActive === null ? -1 : index(cleActive);
    if (iActif < 0) throw erreur('aucun poste actif à remplacer');
    const iCle = index(cle);
    if (iCle >= 0) {
      postes[iCle].titre = titre;
      postes[iCle].adresse = adresse;
      cleActive = cle;
      return copierPoste(postes[iCle]);
    }
    postes = postes.map((p, i) => (i === iActif ? { cle, type, titre, adresse, etat: {} } : p));
    cleActive = cle;
    return copierPoste(postes[iActif]);
  }

  function trouver(cle) {
    const i = index(cle);
    return i < 0 ? null : copierPoste(postes[i]);
  }

  // Le plus à gauche si deux postes portent la même adresse (cas anormal, règle choisie).
  function trouverParAdresse(adresse) {
    if (typeof adresse !== 'string') return null;
    const p = postes.find((x) => x.adresse === adresse);
    return p ? copierPoste(p) : null;
  }

  function actif() {
    return cleActive === null ? null : trouver(cleActive);
  }

  // Sans argument : tous les postes (toutes familles). Avec une famille : seulement ses postes, dans l'ordre d'ouverture.
  function liste(famille) {
    if (famille === undefined) return postes.map(copierPoste);
    return postes.filter((p) => (p.famille ?? null) === famille).map(copierPoste);
  }

  // `activer(null)` : aucun onglet actif (une page est affichée) ; les onglets restent tous ouverts.
  function activer(cle) {
    if (cle === null) { cleActive = null; return true; }
    if (index(cle) < 0) return false;
    cleActive = cle;
    return true;
  }
  const aucunActif = () => activer(null);

  // « Tout fermer » : ferme tous les postes de la famille, sans toucher aux autres. Rend les clés fermées (dans l'ordre). L'actif fermé : plus aucun actif.
  function fermerFamille(famille) {
    const fermes = postes.filter((p) => (p.famille ?? null) === famille).map((p) => p.cle);
    if (fermes.length === 0) return [];
    postes = postes.filter((p) => !fermes.includes(p.cle));
    if (fermes.includes(cleActive)) cleActive = null;
    return fermes;
  }

  // Mémoire de page : même règle d'état que `garderEtat` (objet simple, copié ; une valeur refusée laisse l'ancien état).
  function garderPage(clePage, etat) {
    texteNonVide(clePage, 'la clé de page');
    if (etat === null || typeof etat !== 'object' || Array.isArray(etat)) throw erreur('l\'état doit être un objet');
    const copie = copierEtat(etat);
    pages.set(clePage, copie);
    return copierEtat(copie);
  }
  // L'état gardé d'une page, ou null (jamais `{}`).
  function lirePage(clePage) {
    const e = pages.get(clePage);
    return e && Object.keys(e).length > 0 ? copierEtat(e) : null;
  }
  function noterPage(route) { if (typeof route === 'string' && route !== '') derniere = route; }
  const dernierePage = () => derniere;

  function garderEtat(cle, etat) {
    const i = index(cle);
    if (i < 0) throw erreur(`poste inconnu : ${String(cle)}`);
    if (etat === null || typeof etat !== 'object' || Array.isArray(etat)) throw erreur('l\'état doit être un objet');
    postes[i].etat = copierEtat(etat); // en cas d'erreur, l'ancien état reste
    return copierPoste(postes[i]).etat;
  }

  function noterHauteur(cle, adresse, y, replis = null) {
    const p = postes[index(cle)];
    if (!p || typeof adresse !== 'string' || !Number.isFinite(y)) return;
    if (!hauteurs.has(p)) hauteurs.set(p, new Map());
    hauteurs.get(p).set(adresse, { y: Math.max(0, Math.round(y)), replis });
  }
  // La hauteur retenue de cette adresse dans ce poste, 0 (en haut) sinon.
  const lireHauteur = (cle, adresse) => hauteurs.get(postes[index(cle)])?.get(adresse)?.y ?? 0;
  // Ce qui était ouvert ou replié sur cette adresse (js/os/hauteur-retenue.js, noterReplis), null sinon.
  const lireReplis = (cle, adresse) => hauteurs.get(postes[index(cle)])?.get(adresse)?.replis ?? null;

  // P6 : un écran qui apprend le vrai nom de sa chose (le nom d'un fournisseur lu) change le titre du poste, sans toucher à sa place, à son état ni au poste actif.
  function renommer(cle, titre) {
    texteNonVide(titre, 'le titre');
    const i = index(cle);
    if (i < 0) throw erreur(`poste inconnu : ${String(cle)}`);
    postes[i].titre = titre;
    return copierPoste(postes[i]);
  }

  // ---- Deux niveaux : sous-onglets d'une chose parente (gabarit générique, rien ici ne parle de facture ni de fournisseur).
  const posteDeuxNiveaux = (cle) => {
    const i = index(cle);
    if (i < 0) throw erreur(`poste inconnu : ${String(cle)}`);
    return postes[i];
  };

  // Déclare (ou met à jour) la fiche du poste : le 1er sous-onglet, toujours présent, sans croix. `etiquette` : petit texte à côté du nom (ou null).
  function poserFiche(cle, { titre, adresse, etiquette = null, icone = null } = {}) {
    texteNonVide(titre, 'le titre de la fiche');
    texteNonVide(adresse, 'l\'adresse de la fiche');
    if (etiquette !== null) texte(etiquette, 'l\'étiquette');
    const p = posteDeuxNiveaux(cle);
    p.fiche = { titre, adresse, ...(icone ? { icone } : {}) };
    p.etiquette = etiquette === '' ? null : etiquette;
    if (!Array.isArray(p.sous)) p.sous = [];
    if (p.sousActif === undefined) p.sousActif = null;
    return copierPoste(p);
  }

  // Les VOLETS fixes d'une chose (L6, 25/12/2026) : des sous-onglets toujours là à côté de la fiche, sans croix, rangés avant les éléments. Ils ne se ferment pas et ne sont jamais
  // repris comme des éléments. `volets` : [{ cle, titre, adresse, icone? }] (liste vide : aucun volet, la copie du poste est celle d'avant).
  function poserVolets(cle, volets = []) {
    for (const v of volets) { texteNonVide(v?.cle, 'la clé du volet'); texte(v.titre, 'le titre du volet'); texteNonVide(v.adresse, 'l\'adresse du volet'); }
    const p = posteDeuxNiveaux(cle);
    if (!p.fiche) throw erreur('ce poste n\'a pas de sous-onglets');
    p.volets = volets.map(copierSous);
    return copierPoste(p);
  }
  const volet = (p, cleSous) => p.volets?.find((x) => x.cle === cleSous);

  // Affiche la fiche : le sous-onglet actif devient la fiche, l'adresse du poste (celle qu'ouvre son onglet du haut) aussi.
  function activerFiche(cle) {
    const p = posteDeuxNiveaux(cle);
    if (!p.fiche) throw erreur('ce poste n\'a pas de sous-onglets');
    p.sousActif = null;
    p.adresse = p.fiche.adresse;
    return copierPoste(p);
  }

  // Ouvre un élément en sous-onglet ou le retrouve (jamais deux sous-onglets de même clé : son titre et son adresse sont mis à jour), et l'active.
  function ouvrirSous(cle, { cle: cleSous, titre, adresse, icone = null } = {}) {
    texteNonVide(cleSous, 'la clé du sous-onglet');
    texte(titre, 'le titre du sous-onglet');
    texteNonVide(adresse, 'l\'adresse du sous-onglet');
    const p = posteDeuxNiveaux(cle);
    if (!p.fiche) throw erreur('ce poste n\'a pas de sous-onglets');
    const s = p.sous.find((x) => x.cle === cleSous);
    if (s) { s.titre = titre; s.adresse = adresse; if (icone) s.icone = icone; } else p.sous = p.sous.concat([{ cle: cleSous, titre, adresse, ...(icone ? { icone } : {}) }]);
    p.sousActif = cleSous;
    p.adresse = adresse;
    return copierPoste(p);
  }

  // Active un sous-onglet DÉJÀ ouvert sans toucher à son titre (retour du navigateur, clic sur une facture déjà ouverte). Rend false s'il n'existe pas.
  function activerSous(cle, cleSous) {
    const p = posteDeuxNiveaux(cle);
    const s = volet(p, cleSous) ?? p.sous?.find((x) => x.cle === cleSous);
    if (!s) return false;
    p.sousActif = cleSous;
    p.adresse = s.adresse;
    return true;
  }

  // Un élément qui apprend son vrai nom : titre changé, ni place ni sous-onglet actif touchés.
  function renommerSous(cle, cleSous, titre) {
    texteNonVide(titre, 'le titre');
    const p = posteDeuxNiveaux(cle);
    const s = p.sous?.find((x) => x.cle === cleSous);
    if (!s) throw erreur(`sous-onglet inconnu : ${String(cleSous)}`);
    s.titre = titre;
    return copierPoste(p);
  }

  // Où aller quand on ferme ce sous-onglet ? Un voisin (celui de gauche, sinon celui de droite), sinon la fiche. Sans toucher au magasin. Rend { adresse } ou null (sous-onglet inconnu).
  function cibleFermetureSous(cle, cleSous) {
    const p = posteDeuxNiveaux(cle);
    const i = p.sous?.findIndex((x) => x.cle === cleSous) ?? -1;
    if (i < 0) return null;
    const voisin = i > 0 ? p.sous[i - 1] : p.sous[i + 1];
    return { adresse: (voisin ?? p.fiche).adresse, cle: voisin ? voisin.cle : null };
  }

  // Ferme un sous-onglet, sans confirmation (décision de Jérôme, 05/12/2026). S'il était actif, le voisin (ou la fiche) devient actif. Rend { resultat: 'ferme' | 'inconnu', actif: sous-onglet actif ou null (la fiche) }.
  function fermerSous(cle, cleSous) {
    const p = posteDeuxNiveaux(cle);
    const i = p.sous?.findIndex((x) => x.cle === cleSous) ?? -1;
    if (i < 0) return { resultat: 'inconnu', actif: p.sousActif };
    const cible = p.sousActif === cleSous ? cibleFermetureSous(cle, cleSous) : null;
    hauteurs.get(p)?.delete(p.sous[i].adresse); // rouvert, il repart en haut
    p.sous = p.sous.filter((x) => x.cle !== cleSous);
    if (cible) { p.sousActif = cible.cle; p.adresse = cible.adresse; }
    return { resultat: 'ferme', actif: p.sousActif };
  }

  // Le poste (et son sous-onglet) qui porte cette adresse : { cle, cleSous } (cleSous null = la fiche), ou null. Les postes ordinaires ne sont pas concernés.
  function trouverSousParAdresse(adresse) {
    if (typeof adresse !== 'string') return null;
    for (const p of postes) {
      if (!p.fiche) continue;
      if (p.fiche.adresse === adresse) return { cle: p.cle, cleSous: null };
      const s = p.volets?.find((x) => x.adresse === adresse) ?? p.sous.find((x) => x.adresse === adresse);
      if (s) return { cle: p.cle, cleSous: s.cle };
    }
    return null;
  }

  // Résultat : { resultat: 'ferme' | 'inconnu', retourAccueil: boolean, actif: poste ou null }
  function fermer(cle) {
    const i = index(cle);
    if (i < 0) return { resultat: 'inconnu', retourAccueil: false, actif: actif() };
    const etaitActif = cleActive === cle;
    const famille = postes[i].famille ?? null;
    const memeFamille = postes.filter((p) => (p.famille ?? null) === famille);
    const j = memeFamille.findIndex((p) => p.cle === cle);
    const voisin = j > 0 ? memeFamille[j - 1] : memeFamille[j + 1]; // voisin de gauche, sinon de droite, DANS LA MÊME FAMILLE
    postes = postes.filter((p) => p.cle !== cle);
    if (postes.length === 0) {
      cleActive = null;
      return { resultat: 'ferme', retourAccueil: true, actif: null };
    }
    if (etaitActif) cleActive = voisin ? voisin.cle : null;
    return { resultat: 'ferme', retourAccueil: false, actif: actif() };
  }

  return { ouvrir, aucunActif, fermerFamille, garderPage, lirePage, noterPage, dernierePage, remplacerActif, remplacerEnPlace, trouver, trouverParAdresse, actif, liste, activer, garderEtat, renommer, fermer, poserFiche, poserVolets, activerFiche, ouvrirSous, activerSous, renommerSous, cibleFermetureSous, fermerSous, trouverSousParAdresse, noterHauteur, lireHauteur, lireReplis };
}
