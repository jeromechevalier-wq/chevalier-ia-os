// L'aide de l'appli (25/12/2026), façon centre d'aide : un sommaire par module, puis des articles (étapes numérotées, une image par étape, encadrés « À savoir », articles liés).
// Rien n'est chargé avant l'ouverture : js/main.js importe ce fichier à la demande, et sa feuille de style est posée ici.
// Routes : #/aide, #/aide/<section>, #/aide/<article>.
import { h, icone, remplir } from '../os/ui.js';
import { lien } from '../os/router.js';
import { SECTIONS, IMAGES, articlesVisibles } from './articles.js';

function poserStyle() {
  if (document.querySelector('link[data-aide]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: new URL('../../css/aide.css', import.meta.url).href, dataset: { aide: '' } }));
}

/** « Clique sur **Envoyer**. » : les mots entre ** en gras. */
const riche = (texte) => String(texte).split('**').map((bout, i) => (i % 2 ? h('strong', {}, bout) : bout));

function image(nom, alt) {
  const [largeur, hauteur] = IMAGES[nom];
  return h('img', { class: 'aide-image', src: new URL(`../../assets/aide/${nom}.webp`, import.meta.url).href, width: largeur, height: hauteur, loading: 'lazy', alt });
}

function sommaire(articles, seule) {
  const sections = SECTIONS.filter((s) => (!seule || s.id === seule) && articles.some((a) => a.section === s.id));
  return [
    h('h1', {}, 'Aide'),
    seule ? h('p', {}, h('a', { href: lien('aide') }, 'Voir toute l’aide')) : null,
    h('div', { class: 'aide-sections' }, sections.map((s) => h('section', { class: 'aide-section', dataset: { section: s.id } },
      h('h2', {}, s.titre), h('p', {}, s.intro),
      h('ul', {}, articles.filter((a) => a.section === s.id).map((a) => h('li', {}, h('a', { href: lien(`aide/${a.id}`) }, a.titre))))))),
  ];
}

function article(a, articles) {
  const section = SECTIONS.find((s) => s.id === a.section);
  const titres = a.parties.map((p) => h('h2', { tabindex: '-1' }, p.titre));
  const lies = (a.lies ?? []).map((id) => articles.find((x) => x.id === id)).filter(Boolean);
  return [
    h('nav', { class: 'aide-chemin', 'aria-label': 'Chemin' }, h('a', { href: lien('aide') }, 'Aide'), ' › ', h('a', { href: lien(`aide/${section.id}`) }, section.titre)),
    h('h1', {}, a.titre),
    h('p', { class: 'aide-intro' }, riche(a.intro)),
    h('div', { class: 'aide-dans' }, h('p', {}, 'Dans cet article'),
      h('ul', {}, a.parties.map((p, i) => h('li', {}, h('button', { type: 'button', onclick: () => { titres[i].scrollIntoView({ block: 'start' }); titres[i].focus({ preventScroll: true }); } }, p.titre))))),
    ...a.parties.map((p, i) => h('section', { class: 'aide-partie' }, titres[i],
      h('ol', {}, p.etapes.map(([phrase, nom]) => h('li', {}, h('p', {}, riche(phrase)), nom ? image(nom, phrase.replaceAll('**', '')) : null))),
      p.savoir ? h('aside', { class: 'aide-savoir' }, icone('info', { taille: 18 }), h('p', {}, h('strong', {}, 'À savoir. '), riche(p.savoir))) : null)),
    lies.length ? h('section', { class: 'aide-lies' }, h('h2', {}, 'Articles liés'), h('ul', {}, lies.map((x) => h('li', {}, h('a', { href: lien(`aide/${x.id}`) }, x.titre))))) : null,
  ];
}

/** `cible` : la section ou l'article demandé ('' = tout le sommaire) ; `modules` : identifiants des modules de la personne (elle ne voit que leurs articles). */
export function monterAide(conteneur, { cible = '', modules = [] } = {}) {
  poserStyle();
  const articles = articlesVisibles(modules);
  const lu = articles.find((a) => a.id === cible);
  const section = SECTIONS.find((s) => s.id === cible && articles.some((a) => a.section === s.id));
  remplir(conteneur, h('div', { class: 'page aide-page', dataset: { role: 'aide', article: lu?.id ?? '' } }, lu ? article(lu, articles) : sommaire(articles, section?.id)));
  window.scrollTo(0, 0);
}
