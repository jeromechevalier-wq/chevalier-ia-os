// Module Achats « Tableau de bord 2 » : onglet « Prix et hausses » : le tableau des articles achetés, une ligne par GROUPE (article interne ; un article sans groupe garde sa ligne),
// puis, au clic sur une ligne, à droite, la liste des articles du groupe et la courbe de leurs prix en base 100 (le même composant que la fenêtre « Groupe » des Articles,
// js/modules/achatscommun/courbe-groupe.js), et en dessous le détail des achats. D16 (30/11/2026) : plus de courbe par agence.
// Lecture seule, sauf la zone de décision des cartes en hausse (043, idée 13 : Acceptée, À négocier, Changer de fournisseur), écrite par hausses.js, le seul fichier qui écrit. Les chiffres viennent de prix.js (recalculés sur la sélection) ; cet écran ne propose aucune modification des rapprochements : ses cases masquent seulement une courbe.
import { h, remplir } from '../../os/ui.js';
import { carte, pagination, PAR_PAGE, alerte, filtresBarre } from './composants.js';
import { nbFiltresActifs, valeursDistinctes } from './filtrage.js';
import { formater } from './formats.js';
import { triSuivant } from './tri.js';
import { TRI_DEFAUT, TRI_GROUPES_DEFAUT, chiffresCarte, filtrerArticles, trierArticles, achatsDe, agenceDe, chantierDe, enHausse, evolutionArticles, filtrerGroupes, filtrerLignesPrix, groupesPrix, lettreArticle, pontDe, seriesGroupe, trierGroupes, variationNulle } from './prix.js';
import { fichierArticles } from './csv.js';
import { zoneDecision } from './hausses.js';
import { aNegocier, filtresBloquent } from './hausses-logique.js';
import { fenetre12Mois } from '../achatscommun/courbe-prix.js';
import { TEXTE_DECOCHER_CACHE, chiffresArticle, ligneReference, teteArticle, zoneCourbe } from '../achatscommun/courbe-groupe.js';

const COLONNES = [
  { cle: 'nom', titre: 'Article interne' }, { cle: 'depense', titre: 'Dépense', droite: true }, { cle: 'variation_pct', titre: 'Var.', droite: true },
];
export const AVERTISSEMENT_TRONQUE = 'Toutes les lignes d’achat n’ont pas pu être lues (les plus anciennes manquent) : les chiffres peuvent être incomplets.';
export const prixUnite = (v, unite) => (v === null ? '' : `${formater(v, 'prix')}${unite ? ` / ${unite}` : ''}`);
export const TEXTE_CHOISIR_LIGNE = 'Clique sur une ligne pour voir la courbe des prix de ses articles.';
const nbArticles = (g) => (g.sansGroupe ? `sans groupe${g.articles[0]?.fournisseur ? ` · ${g.articles[0].fournisseur}` : ''}` : `${g.articles.length} ${g.articles.length === 1 ? 'article' : 'articles'}`);

/** Variation du prix : une hausse est en rouge (elle coûte), une baisse en vert ; « — » si elle n'est pas calculable (une seule date d'achat). */
function variation(pct) {
  if (pct === null) return h('span', { class: 'ta-neutre', title: 'Variation non calculable : une seule date d’achat sur la sélection.' }, '—');
  if (variationNulle(pct)) return h('span', { class: 'ta-neutre' }, '= 0 %');
  return h('span', { class: pct > 0 ? 'ta-mauvais' : 'ta-bon' }, `${pct > 0 ? '▲ +' : '▼ −'}${formater(Math.abs(pct), 'pourcent1')}`);
}

/** `court` : dans une colonne déjà nommée « Rapprochement », le badge dit seulement « Validé » ou « Automatique ». */
export function badgeRapprochement(origine, court = false) {
  if (origine === 'valide') return h('span', { class: 'ta-badge ta-badge-valide', title: 'Cet article est relié à un article de référence, et ce lien a été validé.' }, court ? 'Validé' : 'Rapprochement validé');
  if (origine === 'automatique') return h('span', { class: 'ta-badge ta-badge-auto', title: 'Cet article est relié à un article de référence par un rapprochement automatique, pas encore confirmé.' }, court ? 'Automatique' : 'Rapprochement automatique');
  return null;
}
function signaux(a) {
  return h('span', { class: 'ta-badges' }, badgeRapprochement(a.origine_rapprochement),
    a.agences_differentes ? h('span', { class: 'ta-badge ta-badge-signal', title: `Acheté dans ${a.nb_agences} agences : le prix peut changer d’une agence à l’autre.` }, 'Agences différentes') : null,
    a.unites_differentes ? h('span', { class: 'ta-badge ta-badge-signal', title: 'Les factures n’écrivent pas toutes la même unité pour cet article : compare les prix avec prudence.' }, 'Unités différentes') : null,
    a.peu_de_donnees ? h('span', { class: 'ta-badge ta-badge-signal', title: 'Moins de 3 achats sur la sélection : la variation est peu fiable.' }, 'Peu de données') : null);
}

/**
 * Détail d'un groupe : à droite du tableau, le titre, la liste de ses articles (case qui masque la courbe, pastille, lettre, fournisseur, référence, chiffres) et la courbe ;
 * en dessous, les rapprochements automatiques proposés et le détail des achats (avec la lettre de l'article).
 */
function detail(ctx, g, donnees, lignes, masques, { surFermer, surMasquer, filtres, surDecision, surPerime }) {
  const trier = (liste) => liste.sort((x, y) => y.date_prix.localeCompare(x.date_prix) || x.ligne_id.localeCompare(y.ligne_id));
  const achats = trier(g.articles.flatMap((a) => achatsDe(lignes, a.article_fournisseur_id)));
  // 043 (relecture Fable) : avec les filtres par défaut, les cartes et la courbe lisent la MÊME fenêtre que la base (même jour il y a un an → aujourd'hui, fenetre12Mois),
  // pas la Période « 12 mois glissants » (qui commence au 1er du mois il y a 11 mois) : sinon une carte pouvait montrer une baisse sous des boutons de hausse.
  // Avec une autre Période ou un Chantier (on ne décide pas), rien ne change : la carte suit les filtres. Le détail des achats en dessous suit toujours les filtres.
  const pourCartes = filtresBloquent(filtres) ? achats
    : trier(g.articles.flatMap((a) => achatsDe(filtrerLignesPrix(donnees.lignes, { ...filtres, periode: undefined }), a.article_fournisseur_id)));
  const lettreDe = new Map(g.articles.map((a, i) => [a.article_fournisseur_id, lettreArticle(i)]));
  const series = seriesGroupe(pourCartes, g.articles);
  // Premier, Dernier et Variation des cartes = ceux de la courbe (même prix en unité de référence, même fenêtre de 12 mois).
  const fenetre = fenetre12Mois();
  const courbe = zoneCourbe({ charger: ctx.chargerEcharts });
  ctx.graphiques.push({ dispose: () => courbe.liberer() });
  const rapproche = g.articles.some((a) => a.rapproche);
  const ponts = g.articles.map((a) => pontDe(donnees.ponts, a.article_fournisseur_id)).filter((p) => p && !p.source_rapprochee);
  const titre = `${g.nom} · ${g.articles.length} ${g.articles.length === 1 ? 'article' : 'articles'}`;
  const chiffres = g.articles.map((a, i) => chiffresCarte(a, series[i], pourCartes, fenetre));
  const cartes = g.articles.map((a, i) => {
    const cache = masques.includes(a.article_fournisseur_id);
    const coche = h('input', { type: 'checkbox', checked: !cache, 'aria-label': `Montrer la courbe de ${lettreArticle(i)} : ${a.fournisseur}`, dataset: { role: 'masquer-courbe' },
      onchange: (e) => { carteLi.classList.toggle('cg-cache', !e.target.checked); surMasquer(a.article_fournisseur_id, !e.target.checked); courbe.dessiner(series, masquesActuels()); } });
    const carteLi = h('li', { class: `ta-prix-carte${cache ? ' cg-cache' : ''}`, dataset: { article: a.article_fournisseur_id } },
      h('label', { class: 'ta-prix-carte-tete' }, teteArticle({ coche, index: i, lettre: lettreArticle(i), fournisseur: a.fournisseur })),
      ligneReference(a.reference_fournisseur, a.designation),
      chiffresArticle(chiffres[i], { details: true }), signaux(a),
      // 043 (idée 13) : la décision sur la hausse, sous les pastilles (dessin validé). Rien si la base n'a pas l'article en hausse (ou pas la vue).
      zoneDecision({ articleId: a.article_fournisseur_id, carte: chiffres[i], hausses: donnees.hausses, filtres, surDecision, surPerime }));
    return carteLi;
  });
  const masquesActuels = () => g.articles.filter((a, i) => !cartes[i].querySelector('input').checked).map((a) => a.article_fournisseur_id);
  const panneau = h('section', { class: 'ta-prix-panneau', dataset: { role: 'detail-groupe', groupe: g.cle } },
    h('h3', { class: 'ta-prix-panneau-titre' }, titre),
    h('div', { class: 'ta-prix-panneau-corps' },
      h('div', { class: 'ta-prix-panneau-liste' }, h('ul', { class: 'ta-prix-cartes', 'aria-label': `Articles de ${g.nom}` }, cartes), h('p', { class: 'ta-sous' }, TEXTE_DECOCHER_CACHE)),
      courbe.racine));
  const dessous = h('div', { class: 'ta-prix-dessous', dataset: { role: 'detail-achats' } },
    ...ponts.map((pont) => h('p', { class: 'ta-prix-pont', role: 'note' }, h('strong', {}, 'Rapprochement automatique'), pont.applique ? '' : ' proposé (pas encore utilisé dans les prix)', ` : ${pont.designation ? `« ${pont.designation} » : ` : ''}${pont.motif ?? 'article relié à un article du même fournisseur'}${pont.reference_cible ? ` (réf. ${pont.reference_cible})` : ''}. À confirmer dans l’écran des articles.`)),
    h('p', { class: 'ta-note ta-note-plat' }, 'Courbe en base 100 sur les 12 derniers mois : le moins cher des premiers prix des articles cochés vaut 100 %. Passe la souris sur un point pour voir le vrai prix. Prix d’un jour = montant de la ligne divisé par la quantité, en unité de l’article interne quand l’article est rapproché ; plusieurs achats le même jour : prix moyen, pondéré par les quantités.'),
    h('div', { class: 'ta-defile' }, h('table', { class: 'ta-tableau', dataset: { role: 'achats-article' } },
      h('caption', { class: 'ta-legende' }, `Détail des achats (${achats.length})`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Art.'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Agence'), h('th', { scope: 'col', class: 'ta-droite' }, 'Quantité'), h('th', { scope: 'col', class: 'ta-droite' }, 'Prix net'), rapproche ? h('th', { scope: 'col', class: 'ta-droite' }, 'Prix en unité de référence') : null, h('th', { scope: 'col' }, 'Chantier'), h('th', { scope: 'col' }, 'Facture'))),
      h('tbody', {}, achats.map((l) => h('tr', {},
        h('td', { dataset: { libelle: 'Article' } }, h('span', { class: 'cg-lettre' }, lettreDe.get(l.article_fournisseur_id) ?? '')),
        h('td', { dataset: { libelle: 'Date' } }, formater(l.date_prix, 'date')), h('td', { dataset: { libelle: 'Agence' } }, agenceDe(l)),
        h('td', { class: 'ta-droite', dataset: { libelle: 'Quantité' } }, `${formater(l.quantite, 'decimal2')}${l.unite ? ` ${l.unite}` : ''}`),
        h('td', { class: 'ta-droite', dataset: { libelle: 'Prix net' } }, formater(l.montant_ht / l.quantite, 'prix')),
        rapproche ? h('td', { class: 'ta-droite', dataset: { libelle: 'Prix en unité de référence' } }, prixUnite(l.prix_unite_reference, l.unite_reference)) : null,
        h('td', { dataset: { libelle: 'Chantier' } }, chantierDe(l)), h('td', { dataset: { libelle: 'Facture' } }, l.numero || 'Sans numéro')))))),
    h('p', { class: 'ta-rappel' }, h('button', { type: 'button', class: 'ta-fb-bouton', onclick: surFermer }, 'Fermer le détail')));
  return { panneau, dessous, dessiner: () => courbe.dessiner(series, masques) };
}

/** L'onglet. `etat` : mémoire de l'onglet (recherche, tri, page, groupe ouvert, courbes masquées) gardée d'un redessin à l'autre. */
export function rendrePrix(ctx, donnees, filtres) {
  const etat = ctx.etatOnglet('prix', () => ({ recherche: '', locaux: {}, hausses: false, negocier: false, cacherPeu: false, tri: TRI_GROUPES_DEFAUT, page: 0, choisi: null, masques: {} }));
  if (!etat.masques) etat.masques = {};
  if (etat.tri && !COLONNES.some((c) => c.cle === etat.tri.cle)) etat.tri = TRI_GROUPES_DEFAUT;
  const lignes = filtrerLignesPrix(donnees.lignes, filtres);
  const tous = evolutionArticles(lignes, donnees.attributs);
  const sansArticle = lignes.filter((l) => !l.article_fournisseur_id).length;
  const filtreHaut = nbFiltresActifs(filtres) > 0, chantierFiltre = Boolean(filtres.chantier);
  const incomplet = donnees.tronque ? alerte(AVERTISSEMENT_TRONQUE) : null;
  const racine = h('div', { class: 'ta-grille', dataset: { onglet: 'prix' } });
  if (tous.length === 0) {
    ctx.exporter(null);
    remplir(racine, incomplet, carte({ titre: 'Prix et hausses', large: 'pleine' },
      h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tuile-vide' } }, `Aucun achat sur cette sélection.${chantierFiltre ? ' Élargis la période ou retire le filtre Chantier.' : filtreHaut ? ' Élargis la période.' : ''}`),
      sansArticle > 0 ? h('p', { class: 'ta-sous' }, `${sansArticle} ${sansArticle === 1 ? 'ligne de facture n’est reliée' : 'lignes de facture ne sont reliées'} à aucun article : elles ne peuvent pas être suivies ici.`) : null));
    return racine;
  }
  const tousGroupes = groupesPrix(tous);
  const nbHausses = tousGroupes.filter(enHausse).length;
  const zoneOutils = h('div', { class: 'ta-prix-outils' });
  const zoneTable = h('div', { class: 'ta-prix-table' });
  const zoneDetail = h('div', { class: 'ta-prix-detail' });
  const zoneDessous = h('div', { class: 'ta-prix-dessous-zone' });
  const champRecherche = h('input', { class: 'ta-fb-recherche ta-prix-recherche', type: 'search', placeholder: 'Recherche : article, référence, fournisseur', 'aria-label': 'Recherche dans les articles', value: etat.recherche, dataset: { role: 'recherche' },
    oninput: (e) => { etat.recherche = e.target.value; etat.page = 0; dessiner(false); } });
  const fournisseursChoisis = () => (etat.locaux.fournisseur && etat.locaux.fournisseur.type === 'liste' ? etat.locaux.fournisseur.choix : []);
  const baseFiltree = () => { const f = fournisseursChoisis(); return f.length ? evolutionArticles(filtrerLignesPrix(lignes, {}, { fournisseurs: f }), donnees.attributs) : tous; };
  const filtresLocaux = () => ({ recherche: etat.recherche, haussesSeulement: etat.hausses, cacherPeuDeDonnees: etat.cacherPeu });
  // 043 (idée 13, règle 4 du dessin) : la pastille « À négocier » ne garde que les lignes qui ont un article dont la décision en cours est « À négocier ».
  const negocies = () => aNegocier(donnees.hausses);
  const garderNegocies = (liste, cle) => { if (!etat.negocier) return liste; const n = negocies(); return liste.filter((x) => cle(x).some((id) => n.has(id))); };
  const calculer = () => trierGroupes(garderNegocies(filtrerGroupes(groupesPrix(baseFiltree()), filtresLocaux()), (g) => g.articles.map((a) => a.article_fournisseur_id)), etat.tri);
  const toutEffacer = () => { etat.recherche = ''; champRecherche.value = ''; etat.locaux = {}; etat.hausses = false; etat.negocier = false; etat.cacherPeu = false; dessiner(); };
  const puceNegocier = h('button', { type: 'button', class: 'ta-hausse-puce', dataset: { role: 'a-negocier' }, title: 'Ne garder que les articles dont la décision en cours est « À négocier »',
    onclick: () => { etat.negocier = !etat.negocier; etat.page = 0; dessiner(false); } });
  /** Le compteur suit les décisions prises sur les cartes sans redessiner la liste ; la pastille se cache s'il n'y a rien « À négocier » (et qu'elle n'est pas active). */
  function majPuce() {
    // Le compteur suit le filtre Fournisseur de l'onglet (relecture Fable) : seulement les articles « À négocier » encore dans la liste filtrée.
    const visibles = new Set(baseFiltree().map((a) => a.article_fournisseur_id));
    const n = [...negocies()].filter((id) => visibles.has(id)).length;
    puceNegocier.hidden = !(n > 0 || etat.negocier);
    puceNegocier.textContent = `☎ À négocier (${n})`;
    puceNegocier.setAttribute('aria-pressed', String(etat.negocier));
    puceNegocier.classList.toggle('ta-hausse-puce-active', etat.negocier);
  }
  const boutonTout = h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'tout-afficher' }, onclick: toutEffacer }, 'Tout afficher');
  function dessiner(refaireOutils = true) {
    const groupes = calculer();
    // Fable 6 : l'export garde ce qu'il exportait avant (un article par ligne, mêmes filtres, plus grosse dépense d'abord).
    ctx.exporter(fichierArticles(trierArticles(garderNegocies(filtrerArticles(baseFiltree(), filtresLocaux()), (a) => [a.article_fournisseur_id]), TRI_DEFAUT)));
    const pages = Math.max(1, Math.ceil(groupes.length / PAR_PAGE));
    etat.page = Math.min(etat.page, pages - 1);
    if (etat.choisi && !groupes.some((g) => g.cle === etat.choisi)) etat.choisi = null; // le détail se ferme si son groupe n'est plus dans la liste
    const filtreLocal = etat.recherche.trim() !== '' || fournisseursChoisis().length > 0 || etat.hausses || etat.negocier || etat.cacherPeu;
    majPuce();
    if (refaireOutils) {
      const defs = [{ id: 'fournisseur', libelle: 'Fournisseur', type: 'liste', options: valeursDistinctes(lignes.filter((l) => l.article_fournisseur_id).map((l) => l.fournisseur)) }];
      remplir(zoneOutils, champRecherche,
        filtresBarre({ defs, valeurs: etat.locaux, modifie: false, surReinit: () => {}, surChangement: (v) => { etat.locaux = v; etat.page = 0; dessiner(); }, sansRepli: true, etiquette: 'Filtre fournisseur' }),
        h('label', { class: 'ta-prix-case' }, h('input', { type: 'checkbox', checked: etat.hausses, dataset: { role: 'hausses' }, onchange: (e) => { etat.hausses = e.target.checked; etat.page = 0; dessiner(); } }), ' Hausses seulement'),
        // 043 : à côté de « Hausses seulement » (A87 n'avait pas encore fusionné sa rangée de pastilles) ; montrée dès qu'un article est « À négocier ».
        puceNegocier,
        h('label', { class: 'ta-prix-case' }, h('input', { type: 'checkbox', checked: etat.cacherPeu, dataset: { role: 'cacher-peu' }, onchange: (e) => { etat.cacherPeu = e.target.checked; etat.page = 0; dessiner(); } }), ' Cacher « peu de données »'),
        boutonTout);
    }
    boutonTout.style.display = filtreLocal ? '' : 'none';
    remplir(zoneTable, groupes.length === 0 ? h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tuile-vide' } }, 'Aucun article avec ces filtres.') : h('div', {},
      h('div', { class: 'ta-defile' }, h('table', { class: 'ta-tableau ta-prix-tableau', dataset: { role: 'articles' } },
        h('thead', {}, h('tr', {}, COLONNES.map((col) => h('th', { scope: 'col', class: col.droite ? 'ta-droite' : '', 'aria-sort': etat.tri.cle === col.cle ? (etat.tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
          h('button', { type: 'button', onclick: () => { etat.page = 0; etat.tri = triSuivant(etat.tri, col); dessiner(false); } }, `${col.titre}${etat.tri.cle === col.cle ? (etat.tri.sens === 'asc' ? ' ▲' : ' ▼') : ''}`))))),
        h('tbody', {}, groupes.slice(etat.page * PAR_PAGE, (etat.page + 1) * PAR_PAGE).map((g) => {
          const ouvert = g.cle === etat.choisi;
          return h('tr', { class: `ta-ligne-cliquable${ouvert ? ' ta-ligne-choisie' : ''}`, dataset: { groupe: g.cle }, onclick: () => { etat.choisi = ouvert ? null : g.cle; dessiner(false); if (etat.choisi) zoneDetail.scrollIntoView?.({ block: 'nearest' }); } },
            h('td', { class: 'ta-prix-designation', dataset: { libelle: 'Article interne' } }, h('button', { type: 'button', class: 'ta-lien-ligne', 'aria-expanded': String(ouvert), title: ouvert ? 'Fermer le détail' : 'Voir la courbe et le détail des achats' }, g.nom), h('small', { class: 'ta-prix-date' }, nbArticles(g))),
            h('td', { class: 'ta-droite', dataset: { libelle: 'Dépense' } }, formater(g.depense, 'euros0')),
            h('td', { class: 'ta-droite', dataset: { libelle: 'Var.' } }, variation(g.variation_pct)));
        })))),
      h('div', { class: 'ta-pied-tableau' }, h('span', {}, `${groupes.length} ${groupes.length === 1 ? 'ligne' : 'lignes'}${sansArticle > 0 ? ` · ${sansArticle} ${sansArticle === 1 ? 'ligne de facture sans article n’est pas comptée' : 'lignes de facture sans article ne sont pas comptées'}` : ''}`), pagination(etat.page, pages, (n) => { etat.page = n; dessiner(false); }))));
    // Le détail : les graphiques de l'ancien détail sont libérés avant d'en dessiner un nouveau.
    ctx.libererGraphiques();
    const groupe = etat.choisi ? groupes.find((g) => g.cle === etat.choisi) ?? null : null;
    if (!groupe) { remplir(zoneDetail, h('p', { class: 'ta-sous ta-prix-choisir', role: 'status' }, TEXTE_CHOISIR_LIGNE)); remplir(zoneDessous); return; }
    const masques = etat.masques[groupe.cle] ?? [];
    const d = detail(ctx, groupe, donnees, lignes, masques, {
      filtres, surDecision: majPuce,
      // Refus « le prix a changé » ou « plus en hausse » : la carte n'est plus à jour, on relit les prix (le groupe ouvert le reste).
      surPerime: () => ctx.relirePrix?.(),
      surFermer: () => { etat.choisi = null; dessiner(false); },
      surMasquer: (id, cache) => { const m = new Set(etat.masques[groupe.cle] ?? []); if (cache) m.add(id); else m.delete(id); etat.masques[groupe.cle] = [...m]; },
    });
    remplir(zoneDetail, d.panneau);
    remplir(zoneDessous, d.dessous);
    d.dessiner();
  }
  remplir(racine, incomplet, carte({ titre: 'Prix et hausses', aide: 'Une ligne par article interne (les articles rapprochés ensemble) ; un article sans groupe garde sa ligne. Factures acceptées seulement, hors avoirs. Premier et dernier prix net de la période choisie ; la variation les compare (pour un groupe : moyenne des variations de ses articles, pondérée par leur dépense). Clique sur une ligne pour voir la courbe de ses articles et le détail des achats. Dans le détail, les prix des cartes et la courbe portent sur les 12 derniers mois de la sélection.', large: 'pleine' },
    h('p', { class: 'ta-phrase', dataset: { role: 'resume' } }, `${tousGroupes.length} ${tousGroupes.length === 1 ? 'ligne' : 'lignes'} sur la sélection (articles internes et articles sans groupe), dont ${nbHausses} en hausse.`), zoneOutils,
    h('div', { class: 'ta-prix-corps' }, zoneTable, zoneDetail), zoneDessous));
  dessiner();
  return racine;
}
