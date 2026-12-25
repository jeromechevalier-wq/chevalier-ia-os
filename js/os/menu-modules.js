// Colonne des modules (disposition « façon Gmail » validée le 23/12/2026) : à l'extrême gauche, un bouton par module actif de l'espace avec son nom et un nombre jaune ;
// à côté, le menu du module affiché. Ici : les règles (pures) et le dessin d'un bouton ; la coque (shell.js) les monte et les branche.
import { h, icone } from './ui.js';
import { moduleDeRoute, ORDRE_COLONNE } from './registre.js';

/** Les blocs du menu dans l'ordre de la colonne : ORDRE_COLONNE d'abord, les autres ensuite dans l'ordre du registre. Un bloc sans entrée visible n'y est pas. */
export function blocsDeLaColonne(blocs) {
  const rang = (b) => { const i = ORDRE_COLONNE.indexOf(b.id); return i === -1 ? ORDRE_COLONNE.length : i; };
  return blocs.filter((b) => b.sections.length).sort((a, b) => rang(a) - rang(b));
}

/** Le bloc où l'on est : celui de l'entrée allumée, sinon celui du module qui sert l'adresse, sinon null (Réglages, Journal, Accueil d'une maison…). */
export function blocDeLaRoute(blocs, route, entreeAllumee = null) {
  const parEntree = entreeAllumee && blocs.find((b) => b.sections.some((s) => s.some((e) => e.chemin === entreeAllumee)));
  if (parEntree) return parEntree.id;
  const module = moduleDeRoute(String(route ?? '').split('/')[0]);
  return (module && blocs.find((b) => b.modules.includes(module.id))?.id) ?? null;
}

/** Le nombre d'un module = la somme de ses nombres « à faire » (compteurs jaunes, « à valider ») ; un nombre inconnu ne compte pas, un nombre gris n'est pas une chose à faire. */
export function totalAFaire(nombres) {
  return nombres.reduce((t, x) => (Number.isInteger(x.n) && x.n > 0 ? t + x.n : t), 0);
}
export const texteTotal = (n) => (n > 99 ? '99+' : String(n));
/** La phrase lue par les lecteurs d'écran : « 12 en cours, 3 hausses à décider ». */
export const phraseTotal = (nombres) => nombres.filter((x) => Number.isInteger(x.n) && x.n > 0).map((x) => `${x.n} ${x.texte ?? ''}`.trim()).join(', ');

/** Le « + Nouveau » du module affiché : ses propres créations s'il en déclare (`creationsDuModule` dans son index.js), sinon toutes celles de l'espace (l'ancien « + »). */
export function creationsDuBloc(bloc, apis, toutes) {
  // Deux modules d'un même bloc qui proposent la même création (même `id`) : une seule entrée, la première.
  const propres = (bloc?.modules ?? []).flatMap((id) => apis.get(id)?.creationsDuModule ?? []).filter((c, i, t) => c.id === undefined || t.findIndex((x) => x.id === c.id) === i);
  return propres.length ? propres : toutes;
}

/** Un bouton de la colonne. Rend { element, majNombre(nombres) }. L'adresse est posée par la coque (celle de la première entrée du module). */
export function boutonModule(bloc) {
  const nombre = h('span', { class: 'menu-module-nombre', hidden: true, 'aria-hidden': 'true', dataset: { role: 'nombre-module' } });
  const phrase = h('span', { class: 'sr-only' });
  const element = h('a', { class: 'menu-module', dataset: { colonneModule: bloc.id } },
    h('span', { class: 'menu-module-icone' }, icone(bloc.icone, { taille: 20 }), nombre),
    h('span', { class: 'menu-module-nom' }, bloc.nomColonne ?? bloc.libelle), phrase);
  return {
    element,
    majNombre(nombres) {
      const n = totalAFaire(nombres);
      nombre.hidden = n === 0;
      nombre.textContent = n ? texteTotal(n) : '';
      phrase.textContent = n ? ` ${phraseTotal(nombres)}` : '';
    },
  };
}
