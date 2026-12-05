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

function copierPoste(p) {
  return { cle: p.cle, type: p.type, titre: p.titre, adresse: p.adresse, etat: copierEtat(p.etat) };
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
export function nomAffiche(nom) {
  texteNonVide(nom, 'le nom');
  const signes = Array.from(nom.normalize('NFC'));
  if (signes.length <= LIMITE_NOM) return signes.join('');
  return `${signes.slice(0, LIMITE_NOM).join('')}…`;
}

export function creerMagasinPostes() {
  let postes = []; // dans l'ordre d'ouverture (gauche à droite)
  let cleActive = null;

  const index = (cle) => postes.findIndex((p) => p.cle === cle);

  function ouvrir({ cle, type, titre, adresse, etat } = {}) {
    texteNonVide(cle, 'la clé');
    texteNonVide(type, 'le type');
    texte(titre, 'le titre');
    texte(adresse, 'l\'adresse');
    const etatCopie = etat === undefined ? {} : copierEtat(etat); // toutes les vérifications avant toute écriture
    const i = index(cle);
    if (i >= 0) {
      // Retrouve le poste : état gardé conservé, titre et adresse mis à jour.
      postes[i].titre = titre;
      postes[i].adresse = adresse;
      cleActive = cle;
      return copierPoste(postes[i]);
    }
    const poste = { cle, type, titre, adresse, etat: etatCopie };
    postes = postes.concat([poste]);
    cleActive = cle;
    return copierPoste(poste);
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

  function liste() {
    return postes.map(copierPoste);
  }

  function activer(cle) {
    if (index(cle) < 0) return false;
    cleActive = cle;
    return true;
  }

  function garderEtat(cle, etat) {
    const i = index(cle);
    if (i < 0) throw erreur(`poste inconnu : ${String(cle)}`);
    if (etat === null || typeof etat !== 'object' || Array.isArray(etat)) throw erreur('l\'état doit être un objet');
    postes[i].etat = copierEtat(etat); // en cas d'erreur, l'ancien état reste
    return copierPoste(postes[i]).etat;
  }

  // P6 : un écran qui apprend le vrai nom de sa chose (le nom d'un fournisseur lu) change le titre du poste, sans toucher à sa place, à son état ni au poste actif.
  function renommer(cle, titre) {
    texteNonVide(titre, 'le titre');
    const i = index(cle);
    if (i < 0) throw erreur(`poste inconnu : ${String(cle)}`);
    postes[i].titre = titre;
    return copierPoste(postes[i]);
  }

  // Résultat : { resultat: 'ferme' | 'inconnu', retourAccueil: boolean, actif: poste ou null }
  function fermer(cle) {
    const i = index(cle);
    if (i < 0) return { resultat: 'inconnu', retourAccueil: false, actif: actif() };
    const etaitActif = cleActive === cle;
    postes = postes.filter((p) => p.cle !== cle);
    if (postes.length === 0) {
      cleActive = null;
      return { resultat: 'ferme', retourAccueil: true, actif: null };
    }
    if (etaitActif) cleActive = (i > 0 ? postes[i - 1] : postes[0]).cle; // voisin de gauche, sinon de droite
    return { resultat: 'ferme', retourAccueil: false, actif: actif() };
  }

  return { ouvrir, remplacerActif, trouver, trouverParAdresse, actif, liste, activer, garderEtat, renommer, fermer };
}
