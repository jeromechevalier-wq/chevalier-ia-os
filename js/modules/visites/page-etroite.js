// La page étroite (spec 2.2) : pendant la saisie seulement, largeur de l'appareil, thème clair, ni menu ni barre ; en quittant, tout revient comme avant.
// L'icône posée sur l'écran d'accueil depuis cette page ouvre la saisie (manifest-visites.webmanifest). Aucune autre page ne change.

export const VIEWPORT_ETROIT = 'width=device-width, initial-scale=1';

export function entrerPageEtroite() {
  const racine = document.documentElement;
  const poses = [];
  const poser = (selecteur, attribut, valeur) => {
    const el = document.querySelector(selecteur);
    if (!el) return;
    const avant = el.getAttribute(attribut);
    el.setAttribute(attribut, valeur);
    poses.push(() => el.setAttribute(attribut, avant));
  };
  poser('meta[name="viewport"]', 'content', VIEWPORT_ETROIT);
  poser('link[rel="manifest"]', 'href', 'manifest-visites.webmanifest');
  poser('meta[name="apple-mobile-web-app-title"]', 'content', 'Visites');
  const theme = racine.dataset.theme;
  racine.dataset.theme = 'clair';
  racine.classList.add('vis-saisie');
  const appli = document.getElementById('app');
  if (appli) appli.inert = true;
  const page = document.createElement('div');
  page.className = 'vis-s';
  document.body.append(page);
  // Clavier ouvert : la page prend la hauteur qui reste visible, le champ du bas reste au-dessus du clavier.
  const vue = window.visualViewport;
  const ajuster = () => { page.style.height = `${vue.height}px`; page.style.top = `${vue.offsetTop}px`; };
  if (vue) { vue.addEventListener('resize', ajuster); vue.addEventListener('scroll', ajuster); ajuster(); }
  return {
    page,
    sortir() {
      vue?.removeEventListener('resize', ajuster);
      vue?.removeEventListener('scroll', ajuster);
      page.remove();
      if (appli) appli.inert = false;
      racine.classList.remove('vis-saisie');
      racine.dataset.theme = theme ?? 'sombre';
      poses.forEach((f) => f());
    },
  };
}
