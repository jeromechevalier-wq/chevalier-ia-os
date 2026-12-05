// Fiche d'un article interne et article lu : les deux sous-onglets montés par le module Articles dans l'onglet d'un article (gabarit « onglets à deux niveaux », rang 3 sur 4, dessins validés le 05/12/2026).
//  - la FICHE (sous-onglet fixe « Fiche de l'article », route achatsarticles/article/<id>) : la phrase de conclusion, UN SEUL tableau de comparaison des fournisseurs (lettres A, B, C, moins cher, écart rouge
//    dès 5 %), puis « Résumé et détails » et la courbe des prix EN EUROS à l'unité ; un clic sur une ligne du tableau ouvre l'article lu en sous-onglet ; « Modifier » ouvre la MÊME fenêtre « Groupe » qu'avant ;
//  - l'ARTICLE LU (route achatsarticles/lu/<article interne>/<article du fournisseur>) : ce que le fournisseur a écrit sur ses factures (désignation, référence, unité, cadenas), son prix, et les factures où il
//    apparaît (quantité, chantier) ; un clic sur une facture l'ouvre en sous-onglet (monté par le module Factures).
// LECTURES : seulement par donnees.js (la liste des articles, les lignes d'achat de v_td_prix_lignes, le surcoût de v_hausses_cartes) ; AUCUNE écriture ici (« Modifier » ouvre la liste, qui porte la fenêtre).
// Les calculs sont dans fiche-article-logique.js. Les cas de chaque écran : chargement, accès à la base à renouveler, lecture impossible (« Réessayer »), article introuvable, et la fiche. Une donnée manquante : « – » et le ⓘ.
import { h, icone, iconeInfo, remplir, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { cleDeListe } from '../../os/postes.js';
import { lien, naviguer } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { varCouleur, zoneCourbe } from '../achatscommun/courbe-groupe.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { formater } from '../achatscommun/formats-prix.js';
import { libelleAchete, periodeAchats } from '../achatscommun/periode.js';
import { posteDeArticle, titreSousLu } from '../achatscommun/onglet-article-liens.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { lireDonnees, lireLignesFiche, lireSurcoutsArticles } from './donnees.js';
import { construireListe, statistiquesLignes } from './logique.js';
import { dateFr, nombreFr } from './formats.js';
import { ROUTE_LISTE } from './compteur-menu.js';
import {
  BULLES_FICHE_ARTICLE as BULLES, TEXTE_ARTICLE_INTROUVABLE, TEXTE_LECTURE_FICHE_IMPOSSIBLE, TEXTE_CHARGEMENT_FICHE, TEXTE_LU_INTROUVABLE,
  initialesArticle, lignesDeLu, modeleFiche, texteConclusion, totalQuantites,
} from './fiche-article-logique.js';

export const ECRAN_FICHE_ARTICLE = 'fiche-article';
export const ECRAN_ARTICLE_LU = 'article-lu';
/** L'adresse (sans « # ») qui ouvre la liste avec la fenêtre « Groupe » de cet article interne déjà ouverte (« Modifier » de la fiche). */
export const adresseModifierGroupe = (refId) => `${ROUTE_LISTE}/groupe/${encodeURIComponent(String(refId))}`;

const eurosPrix = (v) => formater(v, 'prix');
const euros0 = (v) => formater(v, 'euros0');
const pctFr = (v) => `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v)} %`;

/** La petite pastille ronde d'une lettre (A, B, C…), de la couleur de son rang ; la couleur n'est jamais seule : la lettre est écrite. */
export const pastilleLettre = (lettre, rang) => h('span', { class: 'fa-lettre', style: { '--fa-couleur': varCouleur(rang) }, 'aria-label': `Fournisseur ${lettre}`, dataset: { role: 'lettre', lettre } }, lettre);

/** Lecture complète d'un article interne : la liste, les lignes d'achat et le surcoût, l'une APRÈS l'autre (jamais toutes en même temps vers la base). Les lignes ou le surcoût illisibles ne bloquent pas la fiche. */
export async function chargerFiche(refId, { lire = () => lireDonnees(undefined, { avecPoids: false }), lireLignes = lireLignesFiche, lireSurcouts = lireSurcoutsArticles } = {}) {
  const d = await lire();
  const liste = construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), null);
  const ids = liste.filter((x) => x.reference?.id === refId && x.rapprochement?.valide_le).map((x) => x.article.id);
  let lignes = null;
  let surcouts = null;
  try { lignes = await lireLignes(ids); } catch (e) { console.warn('Fiche article : achats illisibles', e?.code ?? e?.message); }
  try { surcouts = ids.length > 1 ? await lireSurcouts(ids) : new Map(); } catch (e) { console.warn('Fiche article : surcoût illisible', e?.code ?? e?.message); }
  return { liste, lignes, surcouts };
}

/**
 * Monte la fiche ou l'article lu. `mode` : 'fiche' | 'lu' ; `articleId` : l'article du fournisseur (mode 'lu'). `poste` : le contexte de l'onglet donné par la coque (ou null : l'écran marche sans, les
 * lignes ne s'ouvrent pas en sous-onglets). Renvoie la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). `charger` se remplace dans les tests.
 */
function monter(conteneur, { refId, articleId = null, poste = null, mode, chargerDonnees = chargerFiche }) {
  const id = String(refId);
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | introuvable | ok
  let etatAcces = 'chargement';
  let lu = null; // { liste, lignes, surcouts }
  let modele = null;
  let numeroLecture = 0;
  let nomPose = null;
  let courbe = null;
  const corps = h('div', { class: mode === 'fiche' ? 'fiche-article' : 'fiche-article article-lu', dataset: { role: mode === 'fiche' ? 'fiche-article-corps' : 'article-lu-corps' } });
  conteneur.replaceChildren(h('div', { class: 'page page-fiche-article', dataset: { role: mode === 'fiche' ? 'onglet-article' : 'onglet-article-lu', module: 'achats' } }, corps));
  const sousOngletsPossibles = () => Boolean(poste?.ouvrirOnglet) && ongletsPossibles();

  /** Donne à l'onglet du haut le vrai nom de l'article interne (une seule fois par nom) ; au sous-onglet, son titre (« A · désignation »). Une erreur de la coque ne gêne jamais l'écran. */
  function nommer(nom, titreSous = null) {
    const n = typeof nom === 'string' ? nom.trim() : '';
    try { if (n && n !== nomPose && poste?.nommer) { poste.nommer(n); nomPose = n; } } catch (e) { console.warn('Fiche article : titre non changé', e?.message); }
    try { if (titreSous) poste?.nommerSous?.(titreSous); } catch (e) { console.warn('Fiche article : titre du sous-onglet non changé', e?.message); }
  }

  async function charger(silencieux = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque
    if (!silencieux) { etat = 'chargement'; dessiner(); }
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || numero !== numeroLecture) return;
    etatAcces = acces;
    if (acces !== 'connecte') { etat = 'acces'; dessiner(); return; }
    try {
      lu = await chargerDonnees(id);
    } catch (e) {
      if (!vivant || numero !== numeroLecture) return;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; etat = 'acces'; dessiner(); return; }
      console.warn('Fiche article : lecture impossible', e?.code ?? e?.message);
      if (!silencieux || modele === null) { etat = 'erreur'; dessiner(); }
      return;
    }
    if (!vivant || numero !== numeroLecture) return;
    modele = modeleFiche({ liste: lu.liste, refId: id, lignes: lu.lignes ?? [], surcouts: lu.surcouts, fenetre: fenetrePeriode(), periodeMois: periodeAchats() });
    etat = modele ? 'ok' : 'introuvable';
    dessiner();
  }

  // ------------------------------------------------------------ pièces communes
  const avatar = (nom) => h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initialesArticle(nom));

  function ouvrirDansOnglet(cible) {
    try { poste.ouvrirOnglet(posteDeArticle(id, modele.nom, cible)); } catch (e) { console.warn('Fiche article : onglet non ouvert', e?.message); }
  }
  const surLigne = (ouvrir) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrir(); };

  /** « Modifier » : la liste s'ouvre avec la fenêtre « Groupe » de cet article interne (la fenêtre est celle d'avant, avec toutes ses fonctions) ; la fiche se relit au retour. */
  function modifierGroupe() {
    const adresse = adresseModifierGroupe(id);
    try {
      if (poste?.ouvrirOnglet) { poste.ouvrirOnglet({ cle: cleDeListe(ROUTE_LISTE), type: ROUTE_LISTE, titre: 'Tous les articles', adresse }); return; }
    } catch (e) { console.warn('Fiche article : liste non ouverte', e?.message); }
    naviguer(adresse);
  }
  const boutonModifier = () => h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'modifier-groupe' }, onclick: modifierGroupe }, icone('pencil', { taille: 16 }), 'Modifier');

  // ------------------------------------------------------------ la fiche
  /** La phrase de conclusion (dessin B2), ou « – ⓘ » avec sa raison. */
  function conclusion() {
    const c = modele.conclusion;
    if (c.manque) return h('p', { class: 'fa-conclusion', dataset: { role: 'conclusion', manque: '1' } }, valeurManquante(BULLES.conclusion, 'Conclusion'), ' Pas assez de données pour comparer.');
    const rangDe = (l) => modele.membres.find((m) => m.lettre === l)?.rang ?? 0;
    const u = modele.unite ? ` / ${modele.unite}` : '';
    const morceaux = c.egal
      ? [`Les fournisseurs sont au même prix (${eurosPrix(c.prix)}${u}).`]
      : [pastilleLettre(c.lettre, rangDe(c.lettre)), ` est le moins cher (${eurosPrix(c.prix)}${u}).`,
        ...(c.total ? [` Au même volume, tu paies ≈ ${euros0(c.total)} de trop par an chez `, ...c.autres.flatMap((l, i) => [i > 0 ? ' et ' : '', pastilleLettre(l, rangDe(l))]), '.'] : [])];
    return h('p', { class: 'fa-conclusion', role: 'status', 'aria-label': texteConclusion(c, modele.unite), dataset: { role: 'conclusion' } }, ...morceaux);
  }

  const celluleEnTrop = (r) => {
    if (r.enTrop.manque) return valeurManquante(r.enTrop.lecture ? BULLES.surcoutNonLu : BULLES.surcout, 'En trop par an');
    return r.enTrop.valeur > 0 ? `≈ ${euros0(r.enTrop.valeur)}` : euros0(0);
  };
  const celluleEcart = (r) => {
    if (r.moinsCher) return h('span', { class: 'aide', dataset: { role: 'ecart', ecart: 'aucun' } }, '–');
    if (!r.ecart) return valeurManquante(BULLES.ecart, 'Écart');
    return h('span', { class: `fa-ecart${r.ecart.fort ? ' fa-ecart-fort' : ''}`, ...(r.ecart.fort ? { title: 'Écart fort : 5 % ou plus' } : {}), dataset: { role: 'ecart', fort: r.ecart.fort ? '1' : '0', pct: String(r.ecart.pct) } }, `+${eurosPrix(r.ecart.euros)} · +${pctFr(r.ecart.pct)}`);
  };

  /** UN SEUL tableau de comparaison des fournisseurs (D8) : lettre et nom, désignation, dernier prix, écart, dépensé sur la période, en trop par an. Un clic sur une ligne ouvre l'article lu. */
  function blocComparaison() {
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_ARTICLE, cle: 'comparaison', titre: 'Comparaison des fournisseurs', ouvertParDefaut: true, role: 'bloc-comparaison', classe: 'ff-bloc' });
    const ouvrable = Boolean(poste?.ouvrirOnglet);
    const info = iconeInfo(`Les fournisseurs de cet article, du plus gros au plus petit achat. Les prix sont ramenés à l’unité de l’article interne (${modele.unite || 'unité'}). L’écart passe en rouge dès 5 %.${ouvrable ? ' Un clic sur une ligne ouvre l’article lu.' : ''}`, 'Comparaison des fournisseurs');
    const lignes = modele.membres.map((r) => {
      const ouvrir = () => ouvrirDansOnglet({ lu: r.id });
      return h('tr', { class: 'ligne-liste', dataset: { membre: r.id, lettre: r.lettre, moinsCher: r.moinsCher ? '1' : '0' },
        ...(ouvrable ? { tabIndex: 0, 'aria-label': `Ouvrir l’article lu : ${r.designation}, ${r.fournisseur}`, onclick: surLigne(ouvrir), onkeydown: surLigne(ouvrir) } : {}) },
      h('td', {}, h('span', { class: 'fa-fournisseur' }, pastilleLettre(r.lettre, r.rang), h('span', {}, r.fournisseur), r.moinsCher ? h('span', { class: 'badge badge-succes', dataset: { role: 'moins-cher' } }, 'Le moins cher') : null)),
      h('td', {}, r.designation),
      h('td', { class: 'montant' }, r.prix === null ? valeurManquante(BULLES.prix, 'Dernier prix') : eurosPrix(r.prix)),
      h('td', { class: 'montant' }, celluleEcart(r)),
      h('td', { class: 'montant' }, r.depense === null ? valeurManquante(BULLES.depense, 'Dépensé') : euros0(r.depense)),
      h('td', { class: 'montant' }, celluleEnTrop(r)));
    });
    bloc.mettre({ info, corps: [
      h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau fa-table', dataset: { role: 'tableau-comparaison' } },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Fournisseur'), h('th', { scope: 'col' }, 'Désignation'), h('th', { scope: 'col', class: 'montant' }, 'Dernier prix'), h('th', { scope: 'col', class: 'montant' }, 'Écart'),
          h('th', { scope: 'col', class: 'montant' }, `Dépensé ${periodeAchats()} mois`), h('th', { scope: 'col', class: 'montant' }, 'En trop / an'))),
        h('tbody', {}, lignes))),
      h('p', { class: 'aide' }, ouvrable ? 'Un clic sur une ligne ouvre l’article lu du fournisseur.' : '')] });
    return bloc.element;
  }

  function lignesResume() {
    const r = modele.resume;
    const manque = (bulle) => ({ valeur: '—', manque: bulle });
    const lecture = lu.lignes === null;
    const lettreRang = (l) => modele.membres.find((m) => m.lettre === l)?.rang ?? 0;
    return [
      { cle: 'unite', libelle: 'Unité', valeur: modele.unite || '—', ...(modele.unite ? {} : { manque: 'Unité non renseignée sur l’article interne.' }) },
      { cle: 'groupe', libelle: 'Groupe', valeur: h('span', { class: 'badge badge-succes' }, `Groupe · ${r.groupe}`) },
      { cle: 'prix-moyen', libelle: `Prix moyen ${periodeAchats()} mois`, ...(r.prixMoyen === null ? manque(lecture ? BULLES.surcoutNonLu : BULLES.moyen) : { valeur: eurosPrix(r.prixMoyen) }) },
      { cle: 'plus-bas', libelle: 'Plus bas', ...(r.plusBas ? { valeur: h('span', {}, eurosPrix(r.plusBas.prix), ' ', pastilleLettre(r.plusBas.lettre, lettreRang(r.plusBas.lettre))) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'dernier', libelle: 'Dernier prix', ...(r.dernier ? { valeur: h('span', {}, eurosPrix(r.dernier.prix), ' ', pastilleLettre(r.dernier.lettre, lettreRang(r.dernier.lettre))) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'achete', libelle: libelleAchete(), ...(r.achete ? { valeur: h('span', {}, euros0(r.achete.montant), ' · ', h('span', { dataset: { role: 'quantite' } }, `${nombreFr(r.achete.quantite, 2)}${modele.unite ? ` ${modele.unite}` : ''}`)) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'surcout', libelle: 'Surcoût / an', ...(r.surcout === null ? manque(lu.surcouts === null ? BULLES.surcoutNonLu : BULLES.surcout) : { valeur: r.surcout > 0 ? `≈ ${euros0(r.surcout)} au dernier prix` : euros0(0) }) },
    ];
  }

  function dessinerFiche() {
    courbe?.liberer();
    courbe = zoneCourbe({ surReessayer: () => { void charger(true); }, enEuro: true });
    courbe.chargement();
    const fiche = creerFiche({
      lignes: lignesResume(),
      actionsLecture: [boutonModifier()],
      disposition: {
        ecran: ECRAN_FICHE_ARTICLE,
        groupes: [{ cle: 'resume', titre: 'Résumé et détails', lignes: ['unite', 'groupe', 'prix-moyen', 'plus-bas', 'dernier', 'achete', 'surcout'] }],
        entete: (barre) => h('header', { class: 'ff-tete' }, avatar(modele.nom),
          h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, modele.nom), h('p', { class: 'aide' }, 'Fiche de l’article · article interne')),
          h('div', { class: 'ff-actions' }, barre)),
        bandeau: h('div', { class: 'fa-haut' }, conclusion(), blocComparaison()),
        gauche: [],
        droite: [h('section', { class: 'ff-bloc fa-bloc-courbe', dataset: { role: 'bloc-courbe' } }, courbe.racine)],
      },
    });
    remplir(corps, fiche.element);
    if (lu.lignes === null) courbe.erreur(); else courbe.dessiner(modele.series, []);
    nommer(modele.nom);
  }

  // ------------------------------------------------------------ l'article lu
  function dessinerLu() {
    const m = modele.membres.find((x) => x.id === articleId);
    if (!m) { remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'lu-introuvable' } }, h('p', {}, TEXTE_LU_INTROUVABLE))); nommer(modele.nom); return; }
    const lignesLu = lignesDeLu(lu.lignes ?? [], articleId);
    const total = totalQuantites(lignesLu);
    const derniere = lignesLu[0] ?? null;
    const cadenas = (cle, libelle) => bulleCadenas(BULLES.referenceLue, libelle, cle);
    const ligne = (cle, libelle, valeur, cad = false) => h('div', { class: 'af-fiche-ligne', dataset: { ligne: cle } }, h('dt', {}, libelle),
      h('dd', { class: cad ? 'af-avec-cadenas' : null }, valeur === null || valeur === '' ? valeurManquante(`${libelle} non lu sur la facture.`, libelle) : h('span', { class: 'af-valeur' }, valeur), cad ? cadenas(cle, libelle) : null));
    const resume = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'resume', titre: 'Résumé', ouvertParDefaut: true, role: 'bloc-resume-lu', classe: 'ff-bloc' });
    resume.mettre({ corps: h('dl', { class: 'af-fiche-dl' },
      ligne('designation', 'Désignation', m.designation, true), ligne('reference', 'Référence', m.reference, true), ligne('unite', 'Unité', m.unite, true),
      ligne('fournisseur', 'Fournisseur', h('span', { class: 'fa-fournisseur' }, pastilleLettre(m.lettre, m.rang), h('span', {}, m.fournisseur))),
      ligne('article-interne', 'Article interne', `${modele.nom} · coef ${nombreFr(m.coefficient, 6)}`)) });
    const prix = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'prix', titre: 'Prix', ouvertParDefaut: true, role: 'bloc-prix-lu', classe: 'ff-bloc' });
    const plusCher = m.ecart && !m.moinsCher ? modele.membres.find((y) => y.moinsCher) : null;
    prix.mettre({ corps: [
      h('p', { dataset: { role: 'dernier-prix-lu' } }, h('b', {}, 'Dernier prix'), ' ', derniere ? `${eurosPrix(derniere.prix)} · le ${dateFr(derniere.date)}` : valeurManquante(BULLES.prix, 'Dernier prix')),
      m.moinsCher ? h('p', { class: 'aide', dataset: { role: 'ecart-lu' } }, 'C’est le moins cher du groupe.')
        : m.ecart && plusCher ? h('p', { class: 'aide', dataset: { role: 'ecart-lu' } }, `${eurosPrix(m.ecart.euros)} de plus que le moins cher (`, pastilleLettre(plusCher.lettre, plusCher.rang), `, ${eurosPrix(plusCher.prix)}).`)
          : h('p', { class: 'aide', dataset: { role: 'ecart-lu' } }, valeurManquante(BULLES.ecart, 'Écart'))] });
    const ouvrable = sousOngletsPossibles();
    const factures = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'factures', titre: 'Factures où il apparaît', ouvertParDefaut: true, role: 'bloc-factures-lu', classe: 'ff-bloc' });
    const infoFactures = iconeInfo(`Les achats de cet article sur les factures acceptées, du plus récent au plus ancien.${ouvrable ? ' Un clic ouvre la facture dans un sous-onglet.' : ''}`, 'Factures où il apparaît');
    if (lu.lignes === null) {
      factures.mettre({ info: infoFactures, resume: valeurManquante(BULLES.surcoutNonLu, 'Factures'), corps: h('p', { class: 'aide', role: 'status' }, 'Les achats n’ont pas pu être lus. Réessaie dans un instant.') });
    } else if (lignesLu.length === 0) {
      factures.mettre({ info: infoFactures, resume: valeurManquante(BULLES.depense, 'Factures'), corps: h('p', { class: 'aide', dataset: { role: 'aucune-facture-lu' } }, valeurManquante(BULLES.depense, 'Factures'), ' Aucun achat de cet article.') });
    } else {
      const surFacture = (l) => { if (!l.facture) return null; return () => { try { poste.ouvrirOnglet(posteDeArticle(id, modele.nom, { facture: l.facture })); } catch (e) { console.warn('Article lu : facture non ouverte', e?.message); } }; };
      factures.mettre({ info: infoFactures, resume: String(lignesLu.length), corps: [
        h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau fa-table', dataset: { role: 'factures-lu' } },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'N°'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col', class: 'montant' }, 'Qté'), h('th', { scope: 'col' }, 'Chantier'), h('th', { scope: 'col', class: 'montant' }, 'Prix HT'))),
          h('tbody', {}, lignesLu.map((l) => {
            const ouvrir = ouvrable ? surFacture(l) : null;
            return h('tr', { class: 'ligne-liste', dataset: { ligne: l.id, facture: l.facture ?? '' }, ...(ouvrir ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${l.numero || ''}`.trim(), onclick: surLigne(ouvrir), onkeydown: surLigne(ouvrir) } : {}) },
              h('td', {}, l.numero || valeurManquante('Numéro non lu sur la facture.', 'Numéro')),
              h('td', {}, dateFr(l.date)),
              h('td', { class: 'montant' }, l.quantite > 0 ? `${nombreFr(l.quantite, 3)}${l.unite ? ` ${l.unite}` : ''}` : valeurManquante(BULLES.quantite, 'Quantité')),
              h('td', { dataset: { role: 'chantier-ligne' } }, l.chantier || valeurManquante(BULLES.chantier, 'Chantier')),
              h('td', { class: 'montant' }, eurosPrix(l.prix)));
          })))),
        total ? h('p', { class: 'aide', dataset: { role: 'total-quantites' } }, `${nombreFr(total.total, 3)}${total.unite ? ` ${total.unite}` : ''} en tout.`) : null] });
    }
    const fiche = creerFiche({
      lignes: [],
      disposition: {
        ecran: ECRAN_ARTICLE_LU, groupes: [],
        entete: () => h('header', { class: 'ff-tete' }, avatar(`${m.lettre} ${m.designation}`),
          h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, pastilleLettre(m.lettre, m.rang), ' ', m.designation), h('p', { class: 'aide' }, `Article lu sur les factures de ${m.fournisseur}`)),
          h('div', { class: 'ff-actions' })),
        bandeau: null, gauche: [resume.element], droite: [prix.element, factures.element],
      },
    });
    remplir(corps, fiche.element);
    nommer(modele.nom, titreSousLu(m.lettre, m.designation));
  }

  function dessiner() {
    if (!vivant) return;
    if (etat === 'chargement') { remplir(corps, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTE_CHARGEMENT_FICHE))); return; }
    if (etat === 'acces') {
      remplir(corps, h('section', { class: 'carte-section', role: 'alert', dataset: { role: 'achats-etat', etat: etatAcces } }, h('p', { class: 'mon-espace-erreur' }, texteAcces(etatAcces)),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'erreur') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), TEXTE_LECTURE_FICHE_IMPOSSIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'introuvable') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'article-introuvable' } }, h('p', {}, TEXTE_ARTICLE_INTROUVABLE),
        h('a', { class: 'fc-lien', href: lien(ROUTE_LISTE), dataset: { action: 'vers-liste' } }, 'Voir tous les articles →')));
      return;
    }
    if (mode === 'fiche') dessinerFiche(); else dessinerLu();
  }

  dessiner();
  void charger(false);
  return () => { vivant = false; courbe?.liberer(); };
}

/** Le sous-onglet fixe « Fiche de l'article » (route achatsarticles/article/<id>). */
export const rendreFicheArticle = (conteneur, { refId, poste = null, chargerDonnees } = {}) => monter(conteneur, { refId, poste, mode: 'fiche', chargerDonnees });
/** Le sous-onglet d'un article lu (route achatsarticles/lu/<article interne>/<article du fournisseur>). */
export const rendreArticleLu = (conteneur, { refId, articleId, poste = null, chargerDonnees } = {}) => monter(conteneur, { refId, articleId: String(articleId), poste, mode: 'lu', chargerDonnees });
