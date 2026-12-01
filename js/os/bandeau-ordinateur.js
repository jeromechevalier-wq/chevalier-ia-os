// Pas de version téléphone (décision du 01/12/2026) : sur un téléphone, l'appli montre la version ordinateur rétrécie (index.html : viewport de 1280 px),
// qu'on agrandit avec deux doigts. Ce bandeau fermable le rappelle. Même code chez Jérôme et chez les clients.
// Affiché seulement sur un écran tactile de petite taille (pointer: coarse ET plus petit côté de l'écran < 768 px), jamais selon la largeur de la fenêtre :
// une fenêtre étroite d'ordinateur ne le montre pas. La fermeture est retenue dans ce navigateur (localStorage), rien en base.

export const CLE_BANDEAU_ORDINATEUR = 'chevalier-os.bandeauOrdinateur';
export const TEXTE_BANDEAU_ORDINATEUR = 'Prévu pour un ordinateur : zoome avec deux doigts.';

export function estPetitEcranTactile(w = window) {
  try {
    return w.matchMedia('(pointer: coarse)').matches && Math.min(w.screen.width, w.screen.height) < 768;
  } catch (e) { return false; }
}

function dejaFerme() {
  try { return localStorage.getItem(CLE_BANDEAU_ORDINATEUR) === 'ferme'; } catch (e) { return false; }
}

function retenirFermeture() {
  try { localStorage.setItem(CLE_BANDEAU_ORDINATEUR, 'ferme'); } catch (e) { /* stockage illisible : le bandeau reviendra au prochain chargement */ }
}

export function afficherBandeauOrdinateur(doc = document) {
  if (!estPetitEcranTactile() || dejaFerme() || doc.querySelector('.bandeau-ordinateur')) return;
  const bandeau = doc.createElement('div');
  bandeau.className = 'bandeau-ordinateur';
  bandeau.setAttribute('role', 'status');
  const texte = doc.createElement('span');
  texte.className = 'bandeau-ordinateur-texte';
  texte.textContent = TEXTE_BANDEAU_ORDINATEUR;
  const croix = doc.createElement('button');
  croix.type = 'button';
  croix.className = 'bandeau-ordinateur-fermer';
  croix.setAttribute('aria-label', 'Fermer');
  croix.textContent = '×';
  croix.addEventListener('click', () => {
    retenirFermeture();
    bandeau.remove();
    doc.documentElement.classList.remove('avec-bandeau-ordinateur');
  });
  bandeau.append(texte, croix);
  doc.body.prepend(bandeau);
  doc.documentElement.classList.add('avec-bandeau-ordinateur'); // décale la page et le menu sous le bandeau : il ne recouvre aucun bouton
}
