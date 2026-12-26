// « + Nouveau › Article » du catalogue (25/12/2026) : la fiche « nouvel article », le même geste depuis le menu et depuis le catalogue (bouton du milieu, quand il est vide).
import { toast } from '../../os/ui.js';
import { direAjout } from '../../os/apres-creation.js';
import * as D from './donnees.js';
import { ouvrirFicheArticle, chargeurUnites } from './fiche-article.js';
import { classerErreurAppel, preparerArticle, preparerFamille } from './logique.js';

let ecouteurs = [];
/** Le catalogue affiché s'abonne : un article créé par le menu le relit. Rend la fonction pour se désabonner. */
export function surArticleCree(f, obtenirUnites = null) {
  ecouteurs = [...ecouteurs, f];
  unitesEcran = obtenirUnites; // les unités restent lues une fois par ouverture de l'écran, d'où que vienne la création
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); if (unitesEcran === obtenirUnites) unitesEcran = null; };
}
let unitesEcran = null;

let ouverte = false; // jamais deux fiches à la fois
export async function creerArticleCatalogue() {
  if (ouverte) return;
  ouverte = true;
  try {
    let lu;
    try { lu = await D.chargerTout(); } catch (e) { toast(classerErreurAppel(e).message, { type: 'erreur' }); return; }
    const familles = lu.familles.map(preparerFamille);
    const articles = lu.articles.map(preparerArticle);
    let cree = false;
    await ouvrirFicheArticle({ familles, obtenirUnites: unitesEcran ?? chargeurUnites(), obtenirArticles: () => articles, recharger: () => { cree = true; for (const f of ecouteurs) f(); } });
    if (cree) direAjout('Article ajouté', 'devisbase/catalogue');
  } finally { ouverte = false; }
}
