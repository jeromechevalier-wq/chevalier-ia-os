// Fiche d'un chantier : le sous-onglet fixe « Fiche chantier » de l'onglet d'un chantier (gabarit « onglets à deux niveaux », rang 2 sur 4, dessins validés le 05/12/2026).
// De haut en bas : le titre et ses boutons (Favori, Modifier, « … »), la ligne des chiffres clés avec le niveau du budget en mots et la barre, puis deux colonnes : à gauche « Résumé » (l'argent) et
// « Détails » (l'identité du chantier), à droite « Factures reliées » (celles à valider d'abord) et « Dépenses, mois par mois » (replié, le total sur sa ligne sous le titre). « Modifier » ouvre la MÊME fenêtre qu'avant (fenetre.js).
// Route : achatschantiers/chantier/<id> (ecrans.js). Les factures s'ouvrent en sous-onglets de l'onglet du chantier (route achatsfactures/chantier/<id>/<facture>, montée par le module Factures).
// LECTURES : seulement par donnees.js (chantiers, chiffres de la vue v_td_chantiers, factures de la vue v_td_factures, favoris) ; ÉCRITURES : seulement par les actions métier qui existent (modifier,
// archiver, désarchiver), jamais de table ni de porte nouvelle. Les chiffres sont ceux de la base, jamais recalculés ici (voir fiche-logique.js pour la formule). Aucun appel réseau écrit ici.
// Les cas de l'écran : chargement, accès à la base à renouveler, lecture impossible (« Réessayer »), chantier introuvable (retiré), et la fiche. Une donnée manquante : « – » et le ⓘ qui dit pourquoi.
import { h, icone, iconeInfo, remplir, toast, confirmer, ouvrirMenu, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { lien, naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { CODES_A_RECHARGER } from '../../os/actions-metier.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { PHRASE_CODE_CHANTIER } from '../achatscommun/cles-metier.js';
import { initiales } from '../achatscommun/fiche-fournisseur-logique.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { varCouleur } from '../achatscommun/courbe-groupe.js';
import { posteDeChantier } from '../achatscommun/onglet-chantier-liens.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { demanderFiltreFactures, FILTRE_SANS_CHANTIER } from '../achatscommun/filtre-factures-demande.js';
import { creerDonnees } from './donnees.js';
import { noterFavori } from '../achatscommun/favoris-partages.js';
import { creerMagasinFavoris, GENRE_CHANTIER, LIBELLE_METTRE_FAVORI, LIBELLE_RETIRER_FAVORI } from './favoris.js';
import { fenetreChantier } from './fenetre.js';
import {
  actionArchivageChantier, annulerArchivage, archiverPuisRelire, dateFr, estArchive, euros, largeurBarre, libelleStatutChantier, textesArchivage, COULEUR_STATUT_CHANTIER,
  DUREE_ANNULATION, DUREE_MESSAGE, MESSAGE_REMIS,
} from './logique.js';
import {
  BULLES_FICHE, TEXTE_AUCUNE_FACTURE, TEXTE_AUCUNE_DEPENSE, TEXTE_FACTURES_ILLISIBLES, STATUT_A_VALIDER, depensesParMois, facturesReliees, hauteurBarre, legendeFournisseurs, libelleMois, lignesDetails,
  lignesResume, NOTE_RESUME, motNiveau, niveauMauvais, nomChantier, phraseNiveau, resumeFactures, texteResteSiAccepte, totalDepenses,
} from './fiche-logique.js';

const TITRE_DEPENSES = 'Dépenses, mois par mois';
export const ECRAN_FICHE_CHANTIER = 'fiche-chantier';
export const TEXTE_INTROUVABLE = 'Ce chantier est introuvable : il a peut-être été retiré.';
export const TEXTE_LECTURE_IMPOSSIBLE = 'Impossible de charger ce chantier. Vérifie ta connexion, puis réessaie.';
export const TEXTE_CHARGEMENT_FICHE = 'Chargement du chantier…';
export const MENTION_ARCHIVE = 'Chantier archivé : lecture seule, désarchive-le pour le modifier.'; // Q5 (06/12/2026)
const ROUTE_FACTURES = 'achatsfactures/liste';

/**
 * Monte la fiche dans `conteneur`. `chantierId` : l'identifiant lu dans l'adresse (déjà décodé par le routeur) ; `poste` : le contexte de l'onglet donné par la coque (ou null : la fiche marche sans,
 * le titre de l'onglet reste « Chantier » et les factures ne s'ouvrent pas en sous-onglets). Renvoie la fonction d'arrêt (une réponse tardive d'une fiche quittée est ignorée).
 */
export function rendreFicheChantier(conteneur, { chantierId, poste = null } = {}) {
  const id = String(chantierId);
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | introuvable | ok
  let etatAcces = 'chargement';
  let chantiers = [];
  let chantier = null;
  let chiffres = null; // Map (identifiant -> ligne de la vue des chiffres) ; null = lecture impossible
  let factures = null; // [{...}] ; null = lecture impossible ou incomplète
  let favorisDispo = false;
  let numeroLecture = 0;
  let nomPose = null;
  let occupe = false;
  let boutonFavori = null;
  const donnees = () => creerDonnees({ client: clientBase(), actions: actionsBase() });
  const favoris = creerMagasinFavoris(async (genre, cle) => noterFavori(genre, cle, await donnees().basculerFavori(genre, cle)));
  const corps = h('div', { class: 'fiche-chantier', dataset: { role: 'fiche-chantier-corps' } });
  const erreurAction = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'action' } });
  conteneur.replaceChildren(h('div', { class: 'page page-fiche-chantier', dataset: { role: 'onglet-chantier', module: 'achats' } }, erreurAction, corps));
  const montrerErreurAction = (message) => { erreurAction.textContent = message ?? ''; erreurAction.hidden = !message; };
  // Les factures s'ouvrent en sous-onglets seulement avec la coque d'onglets ET le module Factures dans le menu ; sinon les lignes ne s'ouvrent pas (repli : rien d'autre ne change).
  const sousOngletsPossibles = () => Boolean(poste?.ouvrirOnglet) && ongletsPossibles();

  /** Donne à l'onglet du haut le vrai nom du chantier (une seule fois par nom) ; une erreur de la coque ne gêne jamais l'écran. */
  function nommer(nom) {
    const n = typeof nom === 'string' ? nom.trim() : '';
    if (!n || n === nomPose || !poste?.nommer) return;
    try { poste.nommer(n); nomPose = n; } catch (e) { console.warn('Fiche chantier : titre non changé', e?.message); }
  }

  // ------------------------------------------------------------ lecture
  async function charger(silencieux = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque
    if (!silencieux) { etat = 'chargement'; dessiner(); }
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || numero !== numeroLecture) return;
    etatAcces = acces;
    if (acces !== 'connecte') { etat = 'acces'; dessiner(); return; }
    const d = donnees();
    const [c, ch, fa, fv] = await Promise.allSettled([d.chargerChantiers(), d.chargerChiffres(), d.chargerFacturesChantier(id), d.chargerFavoris()]);
    if (!vivant || numero !== numeroLecture) return;
    if (c.status !== 'fulfilled') {
      if (c.reason?.code === 'reconnexion') { etatAcces = 'reconnexion'; etat = 'acces'; dessiner(); return; }
      console.warn('Fiche chantier : lecture impossible', c.reason?.code ?? c.reason?.message);
      if (!silencieux || chantier === null) { etat = 'erreur'; dessiner(); }
      return;
    }
    chantiers = c.value.chantiers;
    chantier = chantiers.find((x) => String(x.id) === id) ?? null;
    // Relecture silencieuse : ce qui échoue garde ce qui était déjà affiché.
    if (ch.status === 'fulfilled') chiffres = ch.value.chiffres; else if (!silencieux) chiffres = null;
    if (fa.status === 'fulfilled' && !fa.value.tronque) factures = facturesReliees(fa.value.lignes); else if (!silencieux || fa.status === 'fulfilled') factures = null;
    if (fv.status === 'fulfilled') { favorisDispo = true; favoris.charger(fv.value); } else if (!silencieux) favorisDispo = false;
    etat = chantier ? 'ok' : 'introuvable';
    dessiner();
  }

  // ------------------------------------------------------------ dessin
  function bandeauChiffres(c, ligneChiffres) {
    const lignes = lignesResume(ligneChiffres, { disponible: chiffres !== null });
    const parId = Object.fromEntries(lignes.map((l) => [l.id, l]));
    const val = (l) => (l.manque ? valeurManquante(l.manque, l.libelle) : l.valeur);
    const reste = texteResteSiAccepte(ligneChiffres);
    const niveau = ligneChiffres?.budget_renseigne ? motNiveau(ligneChiffres.niveau) : '';
    const largeur = largeurBarre(ligneChiffres);
    const pastilleNiveau = niveau
      ? h('span', { class: `fc-niveau niveau-${ligneChiffres.niveau}`, title: phraseNiveau(ligneChiffres.niveau), dataset: { role: 'niveau-budget', niveau: ligneChiffres.niveau } }, niveau)
      : h('span', { class: 'fc-niveau-manque', dataset: { role: 'niveau-budget', niveau: 'manque' } }, 'Niveau : ', valeurManquante(ligneChiffres ? BULLES_FICHE.niveau : BULLES_FICHE.pasDisponible, 'Niveau du budget'));
    return h('section', { class: 'fc-bandeau', 'aria-label': 'Chiffres clés du budget', dataset: { role: 'chiffres-cles', niveau: ligneChiffres?.niveau ?? '' } },
      h('p', { class: 'fc-chiffres' },
        h('span', { dataset: { chiffre: 'budget' } }, h('b', {}, 'Budget'), ' ', val(parId.budget)), ' · ',
        h('span', { dataset: { chiffre: 'accepte' } }, h('b', {}, 'Compté'), ' ', val(parId.accepte)), ' · ',
        h('span', { dataset: { chiffre: 'attente' } }, h('b', {}, 'En attente'), ' ', val(parId.attente)), ' · ',
        h('span', { dataset: { chiffre: 'reste' } }, h('b', {}, 'Reste'), ' ', val(parId.reste), reste ? h('span', { class: 'aide' }, ` (${reste})`) : null), ' · ',
        h('span', { dataset: { chiffre: 'pct' } }, h('b', {}, val(parId.pct)))),
      h('div', { class: 'fc-niveau-ligne' }, pastilleNiveau),
      largeur === null ? null : h('div', { class: 'chantier-barre', role: 'img', 'aria-label': `${parId.pct.valeur} du budget compté` },
        h('span', { class: `chantier-barre-remplie niveau-${ligneChiffres.niveau ?? 'ok'}`, style: { width: `${largeur}%` } })));
  }

  function lignesDuResume(ligneChiffres) {
    const lignes = lignesResume(ligneChiffres, { disponible: chiffres !== null });
    const reste = texteResteSiAccepte(ligneChiffres);
    const niveau = ligneChiffres?.budget_renseigne ? motNiveau(ligneChiffres.niveau) : '';
    return lignes.map((l) => {
      let valeur = l.manque ? '—' : l.valeur;
      if (!l.manque && l.id === 'reste' && reste) valeur = h('span', {}, l.valeur, h('span', { class: 'aide fc-sous', dataset: { role: 'reste-si-accepte' } }, reste));
      if (!l.manque && l.id === 'pct' && niveau) valeur = h('span', { class: 'fc-pct' }, l.valeur, h('span', { class: `fc-niveau niveau-${ligneChiffres.niveau}`, title: phraseNiveau(ligneChiffres.niveau) }, niveau));
      return { cle: l.id, libelle: l.libelle, valeur, manque: l.manque };
    });
  }

  /** La légende (A, B, C classés par dépense), puis le tableau : « à valider » en premier. Un clic sur une ligne ouvre la facture en sous-onglet. */
  function tableauFactures(liste) {
    const { lettres, liste: legende } = legendeFournisseurs(liste);
    const lettre = (nom) => { const l = lettres.get(nom); return h('span', { class: 'fc-lettre', style: { '--fc-couleur': varCouleur(l?.rang ?? 0) }, 'aria-label': `Fournisseur ${l?.lettre ?? ''}`, dataset: { role: 'lettre' } }, l?.lettre ?? '?'); };
    const ouvrable = sousOngletsPossibles();
    const ouvrir = (f) => {
      try { poste.ouvrirOnglet(posteDeChantier(id, nomChantier(chantier), f.id)); } catch (e) { console.warn('Fiche chantier : facture non ouverte', e?.message); }
    };
    const surLigne = (f) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrir(f); };
    return [
      h('ul', { class: 'fc-legende', dataset: { role: 'legende-fournisseurs' } }, legende.map((l) => h('li', {}, lettre(l.nom), h('span', {}, l.nom), h('span', { class: 'aide' }, `· ${euros(l.depense)}`)))),
      h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau fc-table', dataset: { role: 'factures-reliees' } },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'N°'), h('th', { scope: 'col' }, 'Fourn.'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col', class: 'montant' }, 'HT'), h('th', { scope: 'col' }, 'Statut'))),
        h('tbody', {}, liste.map((f) => h('tr', {
          class: 'ligne-liste', dataset: { facture: f.id, statut: f.statut },
          ...(ouvrable ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${f.numero || ''}`.trim(), onclick: surLigne(f), onkeydown: surLigne(f) } : {}),
        },
        h('td', {}, f.numero || valeurManquante('Numéro non lu sur la facture : ouvre-la pour le vérifier.', 'Numéro')),
        h('td', {}, lettre(f.fournisseur)),
        h('td', {}, f.date ? dateFr(f.date) : valeurManquante('Date non lue sur la facture : ouvre-la pour la vérifier.', 'Date')),
        h('td', { class: 'montant' }, euros(f.montant)),
        h('td', {}, h('span', { class: 'pastille-statut', style: { '--couleur': f.statut === STATUT_A_VALIDER ? 'var(--accent)' : 'var(--succes)' } }, f.statut === STATUT_A_VALIDER ? 'À valider' : 'Comptée'))))))),
      h('p', { class: 'aide' }, '« À valider » en premier.', ouvrable ? ' Un clic ouvre la facture dans un sous-onglet.' : ''),
    ];
  }

  function lienSansChantier() {
    const ouvrir = (e) => {
      e.preventDefault();
      demanderFiltreFactures(FILTRE_SANS_CHANTIER); // Q6 (06/12/2026) : la liste s'ouvre avec le filtre « Chantier non affecté » (pastille effaçable, valeur dans « Filtres »)
      naviguer(ROUTE_FACTURES); // une PAGE : le menu = une page, aucun onglet n'est créé pour une liste (décision du 06/12/2026)
    };
    return h('a', { class: 'fc-lien', href: lien(ROUTE_FACTURES), dataset: { action: 'factures-sans-chantier' }, onclick: ouvrir }, 'Voir les factures sans chantier →');
  }

  function blocFactures() {
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_CHANTIER, cle: 'factures', titre: 'Factures reliées', ouvertParDefaut: true, role: 'bloc-factures-reliees', classe: 'ff-bloc' });
    const info = iconeInfo(`Les factures « à valider » et « comptées » reliées à ce chantier, « à valider » d’abord.${sousOngletsPossibles() ? ' Un clic ouvre la facture dans un sous-onglet.' : ''}`, 'Factures reliées');
    if (factures === null) {
      bloc.mettre({ info, resume: valeurManquante(BULLES_FICHE.factures, 'Factures reliées'), corps: [
        h('p', { class: 'aide', role: 'status', dataset: { role: 'factures-illisibles' } }, TEXTE_FACTURES_ILLISIBLES),
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-factures' }, onclick: () => charger(true) }, icone('refresh-cw', { taille: 14 }), 'Réessayer')] });
    } else if (factures.length === 0) {
      bloc.mettre({ info, resume: valeurManquante(BULLES_FICHE.aucuneFacture, 'Factures reliées'), corps: [
        h('p', { class: 'aide', dataset: { role: 'aucune-facture' } }, valeurManquante(BULLES_FICHE.aucuneFacture, 'Factures reliées'), ` ${TEXTE_AUCUNE_FACTURE}.`),
        lienSansChantier()] });
    } else {
      bloc.mettre({ info, resume: resumeFactures(factures), corps: tableauFactures(factures) });
    }
    return bloc.element;
  }

  // Le total est sur sa propre ligne sous le titre (css/achatschantiers.css), visible même replié : collé au titre, il passait pour un montant mensuel.
  const ligneTotal = (valeur) => h('span', { dataset: { role: 'total-depense' } }, 'Total dépensé : ', valeur);

  function blocDepenses() {
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_CHANTIER, cle: 'depenses', titre: TITRE_DEPENSES, ouvertParDefaut: false, role: 'bloc-depenses-par-mois', classe: 'ff-bloc' });
    const info = iconeInfo('Les factures qui comptent, hors taxes, par mois de facture. Une facture à valider n’est pas comptée. Les avoirs comptent en négatif.', TITRE_DEPENSES);
    if (factures === null) {
      bloc.mettre({ info, resume: ligneTotal(valeurManquante(BULLES_FICHE.factures, TITRE_DEPENSES)), corps: h('p', { class: 'aide', role: 'status' }, TEXTE_FACTURES_ILLISIBLES) });
      return bloc.element;
    }
    const mois = depensesParMois(factures);
    if (mois.length === 0) {
      bloc.mettre({ info, resume: ligneTotal(valeurManquante(BULLES_FICHE.aucuneDepense, TITRE_DEPENSES)), corps: h('p', { class: 'aide', dataset: { role: 'aucune-depense' } }, valeurManquante(BULLES_FICHE.aucuneDepense, TITRE_DEPENSES), ` ${TEXTE_AUCUNE_DEPENSE}.`) });
      return bloc.element;
    }
    const maximum = Math.max(...mois.map((m) => m.total));
    const deuxAnnees = new Set(mois.map((m) => m.mois.slice(0, 4))).size > 1;
    bloc.mettre({ info, resume: ligneTotal(euros(totalDepenses(factures))), corps: [
      h('div', { class: 'fc-barres', role: 'list', dataset: { role: 'depenses-par-mois' } }, mois.map((m) => h('div', { class: 'fc-barre-mois', role: 'listitem', dataset: { mois: m.mois, total: String(m.total) } },
        h('div', { class: 'fc-barre-colonne' }, h('span', { class: 'fc-barre-haut', style: { height: `${hauteurBarre(m.total, maximum)}%` } })),
        h('span', { class: 'fc-barre-mois-nom' }, libelleMois(m.mois, deuxAnnees)),
        h('span', { class: 'fc-barre-montant aide' }, m.vide ? '–' : euros(m.total))))),
      h('p', { class: 'aide' }, 'Factures qui comptent, HT, par mois de facture.')] });
    return bloc.element;
  }

  function entete(c, barre) {
    const entrees = [];
    const a = actionArchivageChantier(c);
    entrees.push({ libelle: a.libelle, icone: 'archive', action: () => { void archiver(); } });
    const menu = h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Plus d’actions', 'aria-haspopup': 'menu', disabled: occupe, dataset: { action: 'menu-fiche' },
      onclick: (e) => { ouvrirMenu(e.currentTarget, entrees); } }, icone('ellipsis', { taille: 20 }));
    return h('header', { class: 'ff-tete' },
      h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(nomChantier(c))),
      h('div', { class: 'ff-titre' },
        h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, nomChantier(c), ' ',
          h('span', { class: 'pastille-statut', style: { '--couleur': COULEUR_STATUT_CHANTIER[c.statut] ?? 'var(--texte2)' }, dataset: { role: 'statut-chantier' } }, libelleStatutChantier(c.statut)),
          estArchive(c) ? [' ', h('span', { class: 'pastille-etiquette', dataset: { role: 'chantier-archive' } }, 'Archivé')] : null),
        h('p', { class: 'aide' }, 'Fiche chantier', estArchive(c) ? h('span', { dataset: { role: 'mention-archive' } }, ` · ${MENTION_ARCHIVE}`) : null)),
      h('div', { class: 'ff-actions' }, barre, menu));
  }

  function boutonsLecture(c) {
    const favori = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'basculer-favori' }, onclick: () => favoris.basculer(GENRE_CHANTIER, c.id) });
    boutonFavori = favori;
    majFavori();
    // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
    const modifier = estArchive(c) ? null : h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'modifier-chantier' }, disabled: occupe, onclick: () => ouvrirFenetre(c) }, icone('pencil', { taille: 16 }), 'Modifier');
    return [favorisDispo ? favori : null, modifier].filter(Boolean);
  }
  function majFavori() {
    if (!boutonFavori || !chantier) return;
    const actif = favoris.est(GENRE_CHANTIER, chantier.id);
    boutonFavori.classList.toggle('est-favori', actif);
    boutonFavori.setAttribute('aria-pressed', actif ? 'true' : 'false');
    boutonFavori.title = actif ? LIBELLE_RETIRER_FAVORI : LIBELLE_METTRE_FAVORI;
    remplir(boutonFavori, icone('star', { taille: 16 }), 'Favori');
  }

  function dessiner() {
    if (!vivant) return;
    boutonFavori = null;
    if (etat === 'chargement') { remplir(corps, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTE_CHARGEMENT_FICHE))); return; }
    if (etat === 'acces') {
      remplir(corps, h('section', { class: 'carte-section', role: 'alert', dataset: { role: 'achats-etat', etat: etatAcces } }, h('p', { class: 'mon-espace-erreur' }, texteAcces(etatAcces)),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger(false) }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'erreur') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), TEXTE_LECTURE_IMPOSSIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger(false) }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'introuvable') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'chantier-introuvable' } }, h('p', {}, TEXTE_INTROUVABLE)));
      return;
    }
    const c = chantier;
    nommer(nomChantier(c));
    const ligneChiffres = chiffres?.get(c.id) ?? null;
    const fiche = creerFiche({
      lignes: [...lignesDuResume(ligneChiffres), ...lignesDetails(c).map((l) => (l.cle === 'code' && c.code ? { ...l, valeur: h('span', {}, c.code, ' ', bulleCadenas(PHRASE_CODE_CHANTIER, 'Code', 'code')) } : l))], // le code est gelé : cadenas, comme dans la fenêtre
      note: NOTE_RESUME,
      actionsLecture: boutonsLecture(c),
      disposition: {
        ecran: ECRAN_FICHE_CHANTIER,
        groupes: [
          { cle: 'resume', titre: 'Résumé · l’argent', lignes: ['budget', 'accepte', 'attente', 'reste', 'pct'] },
          { cle: 'details', titre: 'Détails', lignes: ['client', 'adresse', 'code', 'debut', 'fin-prevue', 'fin-reelle'] },
        ],
        entete: (barre) => entete(c, barre),
        bandeau: bandeauChiffres(c, ligneChiffres),
        gauche: [],
        droite: [blocFactures(), blocDepenses()],
      },
    });
    remplir(corps, fiche.element);
  }

  // ------------------------------------------------------------ actions
  async function ouvrirFenetre(c) {
    if (occupe) return;
    montrerErreurAction(null);
    let message = '';
    const ok = await fenetreChantier({
      chantier: c, chiffres: chiffres?.get(c.id) ?? null, chiffresDisponibles: chiffres !== null, chantiers, sansChiffres: true, // les chiffres sont sur la fiche (dessin validé)
      enregistrer: async (champs) => {
        try { message = (await donnees().enregistrerChantier(c, champs)) ? 'Chantier modifié' : 'Aucune modification'; } catch (e) {
          if (CODES_A_RECHARGER.has(e?.code)) void charger(true);
          throw e;
        }
      },
    });
    if (!ok || !vivant) return;
    toast(message, { duree: DUREE_MESSAGE });
    await charger(true);
  }

  /** Archiver (confirmation, puis « Annuler » pendant 8 s) ou désarchiver (direct) ; la fiche est relue après. */
  async function archiver() {
    if (occupe || !chantier) return;
    const c = chantier;
    const t = textesArchivage(nomChantier(c));
    montrerErreurAction(null);
    const relire = () => charger(true);
    if (!actionArchivageChantier(c).archive) {
      occupe = true; dessiner();
      try { await donnees().desarchiver(c.id); } catch (e) { montrerErreurAction(e instanceof Error && e.message ? e.message : 'Une erreur est survenue, réessaie dans un instant.'); occupe = false; await relire(); return; }
      occupe = false; await relire();
      if (vivant) toast(t.desarchive, { duree: DUREE_MESSAGE });
      return;
    }
    if (!(await confirmer(t.titre, t.message, { libelleOk: t.libelleOk }))) return;
    occupe = true; dessiner();
    const res = await archiverPuisRelire(() => donnees().archiver(c.id), relire);
    occupe = false;
    if (!vivant) return;
    dessiner();
    if (!res.ok) { montrerErreurAction(res.message); return; }
    toast(t.fait, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
      const r = await annulerArchivage(() => donnees().desarchiver(c.id), relire);
      if (vivant) toast(r.ok ? MESSAGE_REMIS : r.message, { type: r.ok ? 'info' : 'erreur', duree: r.ok ? DUREE_MESSAGE : 6000 });
    } } });
  }

  const arreterFavoris = favoris.abonner(() => { const e = favoris.lireErreur(); if (e) montrerErreurAction(e.message); majFavori(); });
  dessiner();
  void charger(false);
  return () => { vivant = false; arreterFavoris(); };
}
