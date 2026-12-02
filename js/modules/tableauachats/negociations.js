// Module Achats « Tableau de bord 2 » : l'écran « Négociations » (négociation des hausses, partie 1, PR B1, 01/12/2026, dessins v3b validés par Jérôme).
// Route tableauachats/negociations (entrée « Négociations » du menu, sous « Hausses de prix »). Une ligne par négociation (v_negociations, migration 048) : à négocier, négociée,
// terminée ou refusée. Les chiffres viennent de la base ; l'écran ne fait que filtrer, trier et mettre en mots (negociations-logique.js, testé par node).
// LECTURES : le client de la base. ÉCRITURE : une seule, « Noter le résultat de la négociation », par la porte noter_resultat_decision (fenetre-resultat.js).
// Règles de Jérôme : un tableau, pas de bouton de vue ni d'Archives (les lignes fermées se voient en cochant leurs états dans « Filtres »), les fournisseurs en lettres A, B, C…,
// 3 lignes au plus par cellule de texte (« voir tout » ouvre une ligne dessous), une donnée manquante est dite (« – » suivi d'un ⓘ dont la bulle dit pourquoi ; jamais une case vide ni une ligne cachée), desktop seulement.
import { h, icone, remplir, dialogue, iconeInfo, valeurManquante, toast, lirePreference, ecrirePreference } from '../../os/ui.js';
import { groupeContient, groupeIntervalle, amenerGroupe, entonnoirColonne } from '../../os/filtres-colonnes.js';
import { listeACases } from '../../os/liste-a-cases.js';
import { lien } from '../../os/router.js';
import { enteteListe, barreListe } from '../crm/barre-liste.js';
import { texteAcces } from '../achatscommun/etat.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { lettresFournisseurs } from '../achatscommun/lettres.js';
import { feuilleCommune } from '../achatscommun/fenetre-iban.js';
import { surPeriode } from '../achatscommun/periode.js';
import { lirePeriodeAchats, recompterHaussesATraiter, recompterNegociations } from '../achatscommun/periode-base.js';
import { LIBELLES_ETAT } from '../achatscommun/negociations.js';
import { factureDe, textesPrixContestation } from '../achatscommun/contestations.js';
import { fenetreResultatContestation } from '../achatscommun/contestations-fenetres.js';
import { dateJourFichier } from './filtrage.js';
import { lireEcranNegociations, verifierAccesNegociations } from './donnees.js';
import { ecrireResultat, ecrireResultatContestation, chargerMoi } from './hausses.js';
import { exporterFichier } from './export.js';
import { jjmm } from './hausses-logique.js';
import { fenetreResultatNegociation } from './fenetre-resultat.js';
import {
  TITRE, EXPLICATION, ROUTE_HAUSSES, TEXTES, TYPES, COLONNES, BULLES_NEGOCIATION, bulleEnJeu, bullePrixObtenu, CRITERES_TRI, CRITERES_VIDES, criteresDeDepart, criteresPoses, colonneFiltree, compteursListe, enJeuDe, etatsEnCours,
  fichierNegociations, filtrerNegociations, lettresSecours, legendeFournisseurs, libelleMoyenCourt, lireTri, moisDeLaListe, nombreFiltres, nomArticle, pastilleEtat, pastillesFiltres,
  aBoutonNoter, aLienChanger, estContestation, etatsDansLOrdre, libelleType, texteBoutonNoter, phraseFinNegociation, retirerCritere, sousPastille, texteCompteur, texteDepense, texteFermeesCachees, texteJours, textePied, textesPrixAvant, textesPrixObtenu, zeroEnJeu, texteLignesFermees, titreLegende, trierNegociations, triApresClic,
} from './negociations-logique.js';

const CLE_TRI = 'tri.negociations';
// Dessin v3b 5a : six états, les trois « en cours » d'abord, un trait, puis les trois fermés.
const NOTES_ETATS = Object.freeze([{ valeur: 'a_negocier', libelle: LIBELLES_ETAT.a_negocier }, { valeur: 'contestee', libelle: LIBELLES_ETAT.contestee }, { valeur: 'negociee', libelle: `${LIBELLES_ETAT.negociee} (en vigueur)` }, { separateur: true },
  { valeur: 'terminee', libelle: LIBELLES_ETAT.terminee }, { valeur: 'refusee', libelle: LIBELLES_ETAT.refusee }, { valeur: 'avoir_obtenu', libelle: LIBELLES_ETAT.avoir_obtenu }]);

/** « Trier par » : un menu et la flèche du sens (copie du composant des autres écrans, un module Achats n'importe pas le dossier d'un autre). */
function selecteurTri({ options, valeur, sens, surChangement }) {
  let etat = { critere: valeur, sens };
  const menu = h('select', { class: 'champ champ-tri', 'aria-label': 'Trier par', onchange: (e) => {
    const c = options.find((o) => o.id === e.target.value);
    etat = { critere: e.target.value, sens: c?.sens || 'asc' }; maj(etat.critere, etat.sens); surChangement({ ...etat });
  } });
  const fleche = h('button', { type: 'button', class: 'bouton-icone bouton-tri-sens', dataset: { action: 'inverser-tri' },
    onclick: () => { etat = { critere: etat.critere, sens: etat.sens === 'asc' ? 'desc' : 'asc' }; maj(etat.critere, etat.sens); surChangement({ ...etat }); } });
  function maj(critere, sensActuel) {
    etat = { critere, sens: sensActuel };
    remplir(menu, options.map((o) => h('option', { value: o.id, selected: o.id === critere }, `Trier par : ${o.libelle}`)));
    menu.value = critere;
    const t = sensActuel === 'asc' ? 'croissant' : 'décroissant';
    fleche.setAttribute('aria-label', `Sens du tri : ${t}. Inverser le sens`); fleche.title = `Sens du tri : ${t}`; fleche.dataset.sens = sensActuel;
    remplir(fleche, icone(sensActuel === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 16 }));
  }
  maj(valeur, sens);
  return { element: h('div', { class: 'selecteur-tri' }, menu, fleche), maj };
}

/** Fenêtre « Filtres » : un groupe par colonne, dans l'ordre des colonnes. Rend les nouveaux critères, ou null si on ferme sans choisir. */
async function fenetreFiltres(criteres, { groupe = null, legende = [] } = {}) {
  let brouillon = { ...CRITERES_VIDES, ...criteres, fournisseurs: [...(criteres.fournisseurs ?? [])], types: [...(criteres.types ?? [])], etats: [...(criteres.etats ?? [])] };
  const champ = (cle) => (v) => { brouillon = { ...brouillon, [cle]: v }; };
  const bornes = (de, a) => ({ de: x, a: y }) => { brouillon = { ...brouillon, [de]: x, [a]: y }; };
  // Les listes de cases sont redessinées à chaque changement : on garde les choix dans `brouillon` et on lit sa valeur courante.
  const fournisseurs = h('fieldset', { class: 'bloc-champ groupe-cases groupe-colonne', dataset: { groupe: 'fournisseur', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Fournisseur'),
    h('div', { class: 'cases' }, legende.map((f) => h('label', { class: 'case' },
      h('input', { type: 'checkbox', checked: brouillon.fournisseurs.includes(f.id), dataset: { cle: 'fournisseurs', valeur: f.id },
        onchange: (e) => { brouillon = { ...brouillon, fournisseurs: e.target.checked ? [...brouillon.fournisseurs.filter((v) => v !== f.id), f.id] : brouillon.fournisseurs.filter((v) => v !== f.id) }; } }), `${f.lettre} · ${f.nom}`))));
  const type = h('fieldset', { class: 'bloc-champ groupe-cases groupe-colonne', dataset: { groupe: 'type', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Type'),
    h('div', { class: 'cases' }, TYPES.map((t) => h('label', { class: 'case' },
      h('input', { type: 'checkbox', checked: brouillon.types.includes(t.id), dataset: { cle: 'types', valeur: t.id },
        onchange: (e) => { brouillon = { ...brouillon, types: e.target.checked ? [...brouillon.types.filter((v) => v !== t.id), t.id] : brouillon.types.filter((v) => v !== t.id) }; } }), t.libelle))));
  const etats = listeACases({ libelle: 'État', cle: 'etats', options: NOTES_ETATS, choisis: brouillon.etats, libelleTout: 'Tous les états', resume: (libelles, valeurs) => (etatsEnCours(valeurs) ? `En cours (${valeurs.length} choisis)` : null), surChange: (v) => { brouillon = { ...brouillon, etats: v }; } });
  const groupeEtat = h('fieldset', { class: 'bloc-champ groupe-cases groupe-colonne', dataset: { groupe: 'etat', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'État'), etats.element);
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeContient({ cle: 'article', libelle: 'Article', valeur: brouillon.article, surChange: champ('article') }),
    fournisseurs, type, groupeEtat,
    groupeIntervalle({ type: 'date', cle: 'depuis', libelle: 'Depuis', de: brouillon.depuisDu, a: brouillon.depuisAu, cles: { de: 'depuisDu', a: 'depuisAu' }, surChange: bornes('depuisDu', 'depuisAu') }),
    groupeIntervalle({ type: 'montant', cle: 'prix_avant', libelle: 'Prix avant', de: brouillon.avantDe, a: brouillon.avantA, cles: { de: 'avantDe', a: 'avantA' }, surChange: bornes('avantDe', 'avantA') }),
    groupeIntervalle({ type: 'montant', cle: 'prix_obtenu', libelle: 'Prix obtenu', de: brouillon.obtenuDe, a: brouillon.obtenuA, cles: { de: 'obtenuDe', a: 'obtenuA' }, surChange: bornes('obtenuDe', 'obtenuA') }),
    groupeIntervalle({ type: 'montant', cle: 'en_jeu', libelle: 'En jeu sur un an : au dernier prix', de: brouillon.jeuDe, a: brouillon.jeuA, cles: { de: 'jeuDe', a: 'jeuA' }, surChange: bornes('jeuDe', 'jeuA') }),
    groupeIntervalle({ type: 'montant', cle: 'en_jeu_moyen', libelle: 'En jeu sur un an : au prix moyen', de: brouillon.jeuMoyenDe, a: brouillon.jeuMoyenA, cles: { de: 'jeuMoyenDe', a: 'jeuMoyenA' }, surChange: bornes('jeuMoyenDe', 'jeuMoyenA') }));
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  if (r === 'effacer') return { ...CRITERES_VIDES, recherche: criteres.recherche };
  if (r === 'appliquer') return { ...brouillon, etats: etatsDansLOrdre(brouillon.etats) };
  return null;
}

/**
 * Monte l'écran dans `conteneur`. Renvoie la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 * `lire`, `verifier`, `ouvrirResultat` et `recompter` se remplacent dans les tests.
 */
export function rendreNegociations(conteneur, { lire = lireEcranNegociations, verifier = verifierAccesNegociations, ouvrirResultat = fenetreResultatNegociation, ouvrirResultatContestation = fenetreResultatContestation, recompter = null, lireLaPeriode = lirePeriodeAchats } = {}) {
  feuilleCommune(); // la pastille de la lettre du fournisseur (.cg-lettre) vit dans la feuille commune des Achats
  let vivant = true;
  let etatAcces = 'chargement'; // chargement | connecte | non-regle | reconnexion | illisible
  let lecture = 'chargement'; // chargement | ok | erreur
  let lignes = [];
  let lettres = new Map();
  let lettresSecoursActif = false;
  let contestationsIllisibles = false; // partie 2 : les négociations se lisent mais pas les contestations (l'écran le dit, jamais un tableau qui les oublie en silence)
  let moi = '';
  let criteres = criteresDeDepart();
  let tri = lireTri(lirePreference(CLE_TRI, ''));
  const ouverts = new Set(); // lignes (clé : la décision, ou « contestation:<id> ») dont « voir tout » est ouvert
  let numeroLecture = 0;
  let affiches = [];

  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite', dataset: { role: 'neg-compteur' } });
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-negociations' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const zone = h('div', { class: 'zone-affaires', dataset: { role: 'neg-zone' } });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const avis = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'neg-avis' } });
  const avisContestations = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'neg-avis-contestations' } }, TEXTES.contestationsIllisibles);
  const boutonFiltres = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'filtres' }, onclick: () => { void ouvrirFiltres(null); } });
  const majCompteFiltres = (n) => remplir(boutonFiltres, icone('funnel', { taille: 16 }), 'Filtres', n ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
  majCompteFiltres(0);
  const choixTri = selecteurTri({ options: CRITERES_TRI, valeur: tri.critere, sens: tri.sens, surChangement: (t) => changerTri(t) });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un article', libelleAria: 'Rechercher un article', valeur: criteres.recherche, surSaisie: (v) => { criteres = { ...criteres, recherche: v }; rendre(); } },
    elements: { filtres: boutonFiltres, pastilles: zonePastilles }, tri: choixTri.element,
  });
  barre.element.hidden = true;
  boutonExport.disabled = true;
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-tableauachats page-negociations', dataset: { module: 'achats', ecran: 'negociations' } },
    enteteListe({ titre: h('h1', {}, TITRE, iconeInfo(EXPLICATION, TITRE)), compteur, actions: [boutonExport] }),
    barre.element, avis, avisContestations, zone));

  const majChampRecherche = () => { if (barre.champ.value !== criteres.recherche) barre.champ.value = criteres.recherche; };
  function changerTri(t) { tri = { critere: t.critere, sens: t.sens }; ecrirePreference(CLE_TRI, `${tri.critere}:${tri.sens}`); rendre(); }
  async function ouvrirFiltres(groupe) {
    const r = await fenetreFiltres(criteres, { groupe: typeof groupe === 'string' ? groupe : null, legende: legendeFournisseurs(lignes, lettres) });
    if (r && vivant) { criteres = r; majChampRecherche(); rendre(); }
  }

  // ------------------------------------------------------------ lecture
  async function verifierPuisLire(forcer = false) {
    etatAcces = 'chargement'; lecture = 'chargement'; rendre();
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    etatAcces = etat;
    if (etat === 'connecte') await charger(false); else rendre();
  }
  /** Lit les négociations (obligatoire) et les dépenses des fournisseurs (facultatif : sans elles, les lettres suivent l'ordre alphabétique et l'écran le dit). */
  async function charger(silencieux) {
    const numero = ++numeroLecture;
    if (!silencieux) { lecture = 'chargement'; rendre(); }
    let reussi = true;
    try {
      const r = await lire();
      if (!vivant || numero !== numeroLecture) return true;
      try { await lireLaPeriode(); } catch (e) { console.warn('Négociations : période illisible (12 mois)', e?.code ?? e?.message); } // comme l'écran Prix et hausses : la période de l'espace avant les lettres
      contestationsIllisibles = r.contestations === null;
      lignes = [...r.negociations, ...(r.contestations ?? [])];
      if (r.contestations?.length && !moi) { try { moi = await chargerMoi(); } catch { moi = ''; } }
      lettresSecoursActif = r.factures === null;
      lettres = r.factures === null ? lettresSecours(lignes)
        : lettresFournisseurs(r.factures, fenetrePeriode(), lignes.map((l) => ({ fournisseur_id: l.fournisseur_id, fournisseur: l.fournisseur })).filter((p) => p.fournisseur_id));
      lecture = 'ok';
    } catch (e) {
      if (!vivant || numero !== numeroLecture) return true;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; rendre(); return false; }
      console.warn('Négociations : lecture impossible', e?.code ?? e?.message);
      reussi = false;
      if (!silencieux) lecture = 'erreur';
    }
    rendre();
    return reussi;
  }

  // ------------------------------------------------------------ dessin
  const lettreDe = (l) => lettres.get(l.fournisseur_id)?.lettre ?? '?';
  const basculer = (id) => { if (ouverts.has(id)) ouverts.delete(id); else ouverts.add(id); rendre(); };

  /**
   * Un texte de 3 lignes au plus (coupé par le navigateur avec « … »), puis « voir tout » SEULEMENT s'il est vraiment coupé : le lien est caché, puis montré par `mesurer()` après
   * l'affichage (scrollHeight > clientHeight), jamais d'après un nombre de caractères. La ligne ouverte garde « réduire ».
   */
  function texteCoupe(l, valeur, role, classe = '') {
    return h('div', { class: 'neg-texte', dataset: { coupe: '' } },
      h('div', { class: `neg-clamp ${classe}`.trim(), dataset: { role } }, valeur),
      h('button', { type: 'button', class: 'ta-lien neg-voir-tout', hidden: !ouverts.has(l.cle), dataset: { action: 'voir-tout', decision: l.cle }, onclick: () => basculer(l.cle) },
        ouverts.has(l.cle) ? TEXTES.reduire : TEXTES.voirTout));
  }
  /** Montre « voir tout » sous chaque texte réellement coupé (mesure après affichage). */
  function mesurer() {
    if (!vivant) return;
    for (const bloc of zone.querySelectorAll('[data-coupe]')) {
      const clamp = bloc.firstElementChild;
      const bouton = bloc.querySelector('.neg-voir-tout');
      if (!clamp || !bouton) continue;
      const id = bloc.closest('tr')?.dataset.decision;
      bouton.hidden = !((id && ouverts.has(id)) || clamp.scrollHeight > clamp.clientHeight + 1);
    }
  }
  const celluleJeu = (l, moyen) => {
    const e = enJeuDe(l, moyen);
    const base = { class: 'neg-droite', dataset: { libelle: moyen ? 'En jeu au prix moyen' : 'En jeu au dernier prix', role: moyen ? 'en-jeu-moyen' : 'en-jeu' } };
    if (e.montant) return h('td', { ...base, dataset: { ...base.dataset, genre: e.genre ?? '' } },
      h('span', { class: `neg-jeu neg-jeu-${e.genre}` }, e.montant), h('span', { class: 'neg-sous' }, e.genre === 'economies' ? 'économies' : 'surcoût'));
    // Sans montant (règle du 02/12/2026) : « – » suivi du ⓘ, la bulle dit la raison ENTIÈRE ; jamais de phrase dans la case. Une valeur connue (« moins de 1 € ») reste écrite.
    // « 0 € » est une valeur connue : elle reste écrite, et le ⓘ dit pourquoi elle vaut zéro (la parenthèse d'avant passe dans la bulle).
    const zero = zeroEnJeu(l, moyen);
    if (zero) return h('td', { ...base, dataset: { ...base.dataset, genre: 'zero' } }, h('span', { class: 'neg-jeu neg-zero', dataset: { role: moyen ? 'en-jeu-moyen-zero' : 'en-jeu-zero' } }, zero.texte, iconeInfo(zero.bulle, base.dataset.libelle)));
    const bulle = bulleEnJeu(l, moyen);
    return h('td', { ...base, dataset: { ...base.dataset, genre: 'manquant' } }, bulle ? valeurManquante(bulle, base.dataset.libelle) : texteCoupe(l, e.court ?? e.raison, moyen ? 'en-jeu-moyen-raison' : 'en-jeu-raison', 'neg-sous neg-raison'));
  };
  /** « Depuis » : la date, ou « – ⓘ ». */
  const depuisDe = (l) => (l.depuis ? jjmm(l.depuis) : valeurManquante(BULLES_NEGOCIATION.dateInconnue, 'Depuis'));
  /** Un prix de « Prix avant » : le montant, ou « – ⓘ » avec sa bulle (la ligne du prix reste à sa place). */
  const prixOuManque = (connu, texte, bulle, libelle, role) => (connu ? h('span', { class: 'neg-prix' }, texte) : h('span', { class: 'neg-prix', dataset: { role } }, valeurManquante(bulle, libelle)));
  /** « Prix obtenu » sans montant : « – ⓘ » si la valeur manque ; une information (« refusée : le prix reste 100,00 € », « avoir 40,00 € ») reste écrite dans la case. */
  const obtenuSansMontant = (l, obtenu) => { const bulle = bullePrixObtenu(l); return bulle ? valeurManquante(bulle, 'Prix obtenu') : texteCoupe(l, obtenu.raison, 'prix-obtenu-raison', 'neg-sous neg-raison'); };
  /** Partie 2 : « Noter le résultat de la contestation » (la fenêtre commune aux Factures), puis le nombre jaune du menu et la liste relue. */
  async function noterContestation(l) {
    const r = await ouvrirResultatContestation({ contestation: l.contestation, moi, ecrire: ecrireResultatContestation });
    if (!r?.ok || !vivant) return;
    toast('Résultat enregistré');
    void (recompter ?? (() => recompterNegociations()))();
    const ok = await charger(true);
    if (!ok && vivant) toast('Résultat enregistré, mais la liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
  }
  /** Une ligne de contestation (dessins v3b 2b et 6a) : les MÊMES 9 colonnes que les négociations. */
  function ligneContestation(l) {
    const c = l.contestation;
    const p = pastilleEtat(l);
    const sous = sousPastille(l);
    const px = textesPrixContestation(c);
    const obtenu = textesPrixObtenu(l);
    const tr = h('tr', { class: 'ligne-liste neg-ligne neg-ligne-contestation', dataset: { decision: l.cle, contestation: c.contestation_id, etat: l.etat, type: l.type } },
      h('td', { dataset: { libelle: 'Article', role: 'article' } }, texteCoupe(l, nomArticle(l), 'article-nom'), h('span', { class: 'neg-sous', dataset: { role: 'neg-facture' } }, factureDe(c))),
      h('td', { dataset: { libelle: 'Fournisseur', role: 'fournisseur' } }, h('span', { class: 'cg-lettre', title: l.fournisseur, dataset: { role: 'lettre' } }, lettreDe(l))),
      h('td', { dataset: { libelle: 'Type', role: 'type' } }, libelleType(l)),
      h('td', { dataset: { libelle: 'État', role: 'etat' } },
        h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'neg-pastille' } }, p.libelle),
        sous ? h('span', { class: 'neg-sous', dataset: { role: 'neg-sous-pastille' } }, sous.texte) : null,
        l.note ? texteCoupe(l, `Note : ${l.note}`, 'note', 'neg-sous neg-note') : null,
        aBoutonNoter(l) ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit neg-noter', dataset: { action: 'noter-resultat-contestation', contestation: c.contestation_id }, onclick: () => { void noterContestation(l); } }, icone('handshake', { taille: 16 }), texteBoutonNoter(l)) : null),
      h('td', { dataset: { libelle: 'Depuis', role: 'depuis' } }, depuisDe(l), l.jours_depuis !== null ? h('span', { class: 'neg-sous' }, texteJours(l.jours_depuis)) : null),
      h('td', { class: 'neg-droite', dataset: { libelle: 'Prix avant', role: 'prix-avant' } }, prixOuManque(c.prix_facture !== null, px.facture, BULLES_NEGOCIATION.prixFactureInconnu, 'Prix facturé', 'prix-facture-manquant'), h('span', { class: 'neg-sous' }, px.quandFacture),
        prixOuManque(c.prix_negocie !== null, px.negocie, BULLES_NEGOCIATION.prixNegocieInconnu, 'Prix négocié', 'prix-negocie-manquant'), h('span', { class: 'neg-sous' }, px.quandNegocie),
        px.ecart ? h('span', { class: `neg-sous neg-ecart ${px.ecart.fort ? 'ta-mauvais' : 'ta-neutre'}`, dataset: { role: 'neg-ecart', fort: String(px.ecart.fort) } }, px.ecart.texte) : null),
      h('td', { class: 'neg-droite', dataset: { libelle: 'Prix obtenu', role: 'prix-obtenu' } }, obtenuSansMontant(l, obtenu)),
      celluleJeu(l, false), celluleJeu(l, true));
    if (!ouverts.has(l.cle)) return [tr];
    const bloc = (titre, contenu, role) => h('div', { class: 'neg-detail-bloc', dataset: { role } }, h('p', { class: 'neg-detail-titre' }, titre), h('p', { class: 'neg-detail-texte' }, contenu));
    return [tr, h('tr', { class: 'neg-detail', dataset: { role: 'neg-detail', decision: l.cle } },
      h('td', { colspan: String(COLONNES.length), class: 'neg-detail-cellule' },
        bloc('Article (texte entier)', `${nomArticle(l)}${l.reference_fournisseur && l.designation ? ` · réf. ${l.reference_fournisseur}` : ''} · ${factureDe(c)}`, 'article-entier'),
        l.note ? bloc('Note de la contestation (texte entier)', l.note, 'note-entiere') : null,
        // Cas 5 tranché par Jérôme (02/12/2026) : la raison d'une case « – ⓘ » est dans sa bulle, plus dans la ligne ouverte ; une information écrite dans la case y reste en entier.
        bullePrixObtenu(l) ? null : bloc('Prix obtenu (texte entier)', obtenu.raison, 'obtenu-entier'),
        h('button', { type: 'button', class: 'ta-lien neg-voir-tout', dataset: { action: 'reduire', decision: l.cle }, onclick: () => { ouverts.delete(l.cle); rendre(); } }, TEXTES.reduire)))];
  }
  async function noter(l, corriger = false) {
    const initial = corriger && l.resultat ? { resultat: l.resultat, prix_obtenu: l.prix_obtenu, date_fin: '', note: l.note } : null;
    const r = await ouvrirResultat({ ligne: l, initial, ecrire: ecrireResultat });
    if (!r?.ok || !vivant) return;
    toast('Résultat enregistré');
    void (recompter ?? (() => Promise.all([recompterNegociations(), recompterHaussesATraiter()])))();
    const ok = await charger(true);
    if (!ok && vivant) toast('Résultat enregistré, mais la liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
  }
  function ligneDe(l) {
    if (estContestation(l)) return ligneContestation(l);
    const p = pastilleEtat(l);
    const sous = sousPastille(l);
    const fin = phraseFinNegociation(l);
    const avant = textesPrixAvant(l);
    const obtenu = textesPrixObtenu(l);
    const tr = h('tr', { class: `ligne-liste neg-ligne${l.en_retard && l.etat === 'a_negocier' ? ' neg-retard' : ''}`, dataset: { decision: l.decision_id, etat: l.etat, type: l.type } },
      h('td', { dataset: { libelle: 'Article', role: 'article' } }, texteCoupe(l, nomArticle(l), 'article-nom'), l.reference_fournisseur && l.designation ? h('span', { class: 'neg-sous' }, `réf. ${l.reference_fournisseur}`) : null),
      h('td', { dataset: { libelle: 'Fournisseur', role: 'fournisseur' } }, h('span', { class: 'cg-lettre', title: l.fournisseur, dataset: { role: 'lettre' } }, lettreDe(l))),
      h('td', { dataset: { libelle: 'Type', role: 'type' } }, libelleType(l)),
      h('td', { dataset: { libelle: 'État', role: 'etat' } },
        h('span', { class: `ta-hausse-pastille ${p.classe}`, dataset: { role: 'neg-pastille' } }, p.libelle),
        sous ? h('span', { class: `neg-sous${sous.retard ? ' neg-sous-retard' : ''}`, dataset: { role: 'neg-sous-pastille' } }, sous.texte) : null,
        fin ? h('span', { class: 'neg-sous', dataset: { role: 'neg-fin' } }, fin) : null,
        l.note ? texteCoupe(l, `Note : ${l.note}`, 'note', 'neg-sous neg-note') : null,
        aBoutonNoter(l) ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit neg-noter', dataset: { action: 'noter-resultat', decision: l.decision_id }, onclick: () => { void noter(l); } }, icone('handshake', { taille: 16 }), TEXTES.noter) : null,
        aLienChanger(l) ? h('button', { type: 'button', class: 'ta-lien neg-changer', dataset: { action: 'changer-resultat', decision: l.decision_id }, onclick: () => { void noter(l, true); } }, 'changer') : null),
      h('td', { dataset: { libelle: 'Depuis', role: 'depuis' } }, depuisDe(l), l.jours_depuis !== null ? h('span', { class: 'neg-sous' }, texteJours(l.jours_depuis)) : null),
      h('td', { class: 'neg-droite', dataset: { libelle: 'Prix avant', role: 'prix-avant' } }, prixOuManque(l.prix_avant !== null, avant.dernier, BULLES_NEGOCIATION.dernierPrixInconnu, 'Dernier prix', 'dernier-prix-manquant'), avant.quand ? h('span', { class: 'neg-sous' }, avant.quand) : null,
        avant.moyen ? [h('span', { class: 'neg-prix' }, avant.moyen), h('span', { class: 'neg-sous' }, avant.libelleMoyen)] : prixOuManque(false, '', BULLES_NEGOCIATION.prixMoyenInconnu, 'Prix moyen', 'prix-moyen-manquant')),
      h('td', { class: 'neg-droite', dataset: { libelle: 'Prix obtenu', role: 'prix-obtenu' } }, obtenu.montant ? [h('span', { class: 'neg-prix' }, obtenu.montant), obtenu.suite ? h('span', { class: 'neg-sous' }, obtenu.suite) : null] : obtenuSansMontant(l, obtenu)),
      celluleJeu(l, false), celluleJeu(l, true));
    if (!ouverts.has(l.cle)) return [tr];
    // La ligne ouverte (dessin v3b 3a) : le texte entier sur toute la largeur, sous un titre en petites capitales, puis « réduire ». Cas 5 tranché par Jérôme (02/12/2026) :
    // la raison d'une case « – ⓘ » est dans sa bulle, plus ici ; restent l'article, la note, et le texte entier d'une information écrite dans la case (jamais « – ⓘ »).
    const jeu = [[false, 'En jeu sur un an, au dernier prix'], [true, 'En jeu sur un an, au prix moyen']].map(([m, titre]) => ({ titre, e: enJeuDe(l, m), bulle: bulleEnJeu(l, m) ?? zeroEnJeu(l, m)?.bulle })).filter((x) => !x.e.montant && !x.bulle);
    const bloc = (titre, contenu, role) => h('div', { class: 'neg-detail-bloc', dataset: { role } }, h('p', { class: 'neg-detail-titre' }, titre), h('p', { class: 'neg-detail-texte' }, contenu));
    const detail = h('tr', { class: 'neg-detail', dataset: { role: 'neg-detail', decision: l.decision_id } },
      h('td', { colspan: String(COLONNES.length), class: 'neg-detail-cellule' },
        bloc('Article (texte entier)', `${nomArticle(l)}${l.reference_fournisseur && l.designation ? ` · réf. ${l.reference_fournisseur}` : ''}`, 'article-entier'),
        l.note ? bloc('Note de la négociation (texte entier)', l.note, 'note-entiere') : null,
        jeu.map((x) => bloc(`${x.titre} (texte entier)`, x.e.raison, 'jeu-entier')),
        !obtenu.montant && !bullePrixObtenu(l) ? bloc('Prix obtenu (texte entier)', obtenu.raison, 'obtenu-entier') : null,
        h('button', { type: 'button', class: 'ta-lien neg-voir-tout', dataset: { action: 'reduire', decision: l.decision_id }, onclick: () => { ouverts.delete(l.decision_id); rendre(); } }, TEXTES.reduire)));
    return [tr, detail];
  }
  const INFOS_COLONNES = Object.freeze({
    en_jeu: 'En jeu sur un an, au dernier prix payé avant la négociation : le surcoût qu’il reste à récupérer (orange : ligne pas encore négociée ou refusée), ou les économies déjà obtenues (vert : ligne négociée). Écart de prix × quantité achetée, ramené à un an.',
    en_jeu_moyen: 'Même calcul, au prix moyen payé sur la période de l’espace, figé le jour où le résultat est noté.',
  });
  function enteteColonne(c, groupeColonne) {
    const actif = tri.critere === c.id;
    const bouton = c.sansTri ? h('span', { class: 'tri tri-sans' }, c.libelle) : h('button', { type: 'button', class: 'tri', dataset: { tri: c.id }, onclick: () => changerTri(triApresClic(tri, c.id)) }, c.libelle, actif ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null);
    return h('th', { scope: 'col', class: c.droite ? 'neg-droite' : '', rowspan: groupeColonne ? undefined : '2', dataset: { colonne: c.id }, 'aria-sort': actif ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' }, bouton, INFOS_COLONNES[c.id] ? iconeInfo(INFOS_COLONNES[c.id], c.libelle) : null,
        entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonneFiltree(criteres, c.id), auClic: (colonne) => { void ouvrirFiltres(colonne); } })));
  }
  function tableau(liste) {
    const moisListe = moisDeLaListe(lignes);
    const jeu = COLONNES.filter((c) => c.groupe);
    const colonnesSimples = COLONNES.filter((c) => !c.groupe);
    const libelleMoyen = libelleMoyenCourt(moisListe);
    const colonnesJeu = jeu.map((c) => (c.id === 'en_jeu_moyen' ? { ...c, libelle: libelleMoyen.charAt(0).toUpperCase() + libelleMoyen.slice(1) } : c));
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-negociations', dataset: { role: 'tableau-negociations' } },
      h('thead', {},
        h('tr', {}, colonnesSimples.map((c) => enteteColonne(c, false)), h('th', { scope: 'colgroup', colspan: '2', class: 'neg-droite neg-tete-groupe' }, 'En jeu sur un an')),
        h('tr', {}, colonnesJeu.map((c) => enteteColonne(c, true)))),
      h('tbody', {}, liste.flatMap(ligneDe))));
  }
  function legende(liste) {
    const leg = legendeFournisseurs(liste, lettres);
    if (!leg.length) return null;
    return h('div', { class: 'neg-legende carte-section', dataset: { role: 'neg-legende' } }, h('p', { class: 'neg-legende-titre' }, titreLegende(surPeriode(), lettresSecoursActif)),
      leg.map((f) => h('div', { class: 'neg-legende-item', dataset: { lettre: f.lettre } }, h('span', { class: 'cg-lettre' }, f.lettre), h('span', { class: 'neg-legende-nom' }, f.nom),
        f.depense !== null && f.depense !== undefined ? h('span', { class: 'neg-legende-depense' }, texteDepense(f.depense)) : null)));
  }
  function dessinerAcces(etat) {
    const alerte = etat !== 'non-regle';
    remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
      h('p', { class: alerte ? 'mon-espace-erreur' : '' }, icone(etat === 'non-regle' ? 'link' : 'triangle-alert', { taille: 18 }), ' ', texteAcces(etat)),
      etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base')
        : h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void verifierPuisLire(etat === 'reconnexion'); } }, icone('refresh-cw', { taille: 16 }), etat === 'reconnexion' ? 'Revérifier' : 'Réessayer')));
  }
  function rendre() {
    if (!vivant) return;
    const pret = etatAcces === 'connecte' && lecture === 'ok';
    barre.element.hidden = !(pret && lignes.length > 0);
    avisContestations.hidden = !(pret && contestationsIllisibles);
    avis.hidden = !(pret && lettresSecoursActif);
    avis.textContent = pret && lettresSecoursActif ? TEXTES.lettresIllisibles : '';
    remplir(compteur, '');
    boutonExport.disabled = true;
    if (etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement')) { remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTES.chargement))); return; }
    if (etatAcces !== 'connecte') { dessinerAcces(etatAcces); return; }
    if (lecture === 'erreur') {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), ` ${TEXTES.erreur}`), h('p', { class: 'aide' }, TEXTES.erreurAide),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    remplir(compteur, texteCompteur(compteursListe(lignes)));
    if (lignes.length === 0) {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, TEXTES.vide), h('p', { class: 'aide' }, TEXTES.videAide),
        h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE_HAUSSES), dataset: { action: 'ouvrir-hausses' } }, icone('arrow-up', { taille: 16 }), TEXTES.videBouton)));
      return;
    }
    affiches = trierNegociations(filtrerNegociations(lignes, criteres, lettres), tri, lettres);
    majCompteFiltres(nombreFiltres(criteres));
    choixTri.maj(tri.critere, tri.sens);
    const retirer = (cle) => { criteres = retirerCritere(criteres, cle); rendre(); };
    remplir(zonePastilles,
      pastillesFiltres(criteres, lettres).map((p) => h('span', { class: 'pastille-filtre', dataset: { cle: p.cle } }, p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => retirer(p.cle) }, icone('x', { taille: 12 })))),
      criteresPoses(criteres) && nombreFiltres(criteres) + (String(criteres.recherche).trim() ? 1 : 0) > 1
        ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'tout-effacer' }, onclick: () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); } }, 'Tout effacer') : null);
    const fermees = texteLignesFermees(criteres, affiches.length);
    if (fermees) remplir(compteur, fermees);
    boutonExport.disabled = affiches.length === 0;
    boutonExport.title = affiches.length === 0 ? TEXTES.rienAExporter : 'Télécharger ce qui est affiché (fichier pour tableur)';
    if (affiches.length === 0) {
      const seulementEnCours = etatsEnCours(criteres.etats) && nombreFiltres(criteres) === 1 && String(criteres.recherche).trim() === '';
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', filtre: seulementEnCours ? 'en-cours' : 'recherche' } },
        h('p', {}, seulementEnCours ? TEXTES.rienEnCours : TEXTES.rechercheVide),
        seulementEnCours ? h('p', { class: 'aide', dataset: { role: 'neg-cachees' } }, texteFermeesCachees(lignes.length)) : null,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); } }, 'Tout effacer'),
        seulementEnCours ? null : h('p', { class: 'neg-pied', dataset: { role: 'neg-pied' } }, textePied(lignes.length, 0, criteres))));
      return;
    }
    remplir(zone, legende(affiches), tableau(affiches), h('p', { class: 'neg-pied', dataset: { role: 'neg-pied' } }, textePied(lignes.length, affiches.length, criteres)));
    mesurer();
  }

  function exporter() {
    if (affiches.length === 0) return;
    const ok = exporterFichier(fichierNegociations(affiches, lettres, dateJourFichier()));
    if (ok) toast('Export téléchargé');
  }

  const remesurer = () => mesurer();
  window.addEventListener('resize', remesurer);
  void document.fonts?.ready?.then(remesurer);
  rendre();
  void verifierPuisLire(false);
  return () => { vivant = false; window.removeEventListener('resize', remesurer); };
}
