// Fiche d'un chantier : le sous-onglet fixe « Fiche chantier » de l'onglet d'un chantier (gabarit « onglets à deux niveaux », rang 2 sur 4, dessins validés le 05/12/2026).
// Entre « Résumé » et « Détails », quand la base le sait : le bloc « Client » (la fiche de la personne ou de l’organisation, bloc-client.js) ; sinon la ligne « Client » reste dans « Détails ».
// De haut en bas : le titre et ses boutons (Favori, « … »), la ligne des chiffres clés avec le niveau du budget en mots et la barre, puis deux colonnes : à gauche « Résumé » (l'argent) et
// « Détails » (l'identité du chantier), à droite « Factures reliées » (celles à valider d'abord) et « Dépenses, mois par mois » (replié, le total sur sa ligne sous le titre). Plus de bouton « Modifier » : un stylo par information (nom et statut dans le titre ; budget, client, adresse et dates sur leur ligne).
// Route : achatschantiers/chantier/<id> (ecrans.js). Les factures s'ouvrent en sous-onglets de l'onglet du chantier (route achatsfactures/chantier/<id>/<facture>, montée par le module Factures).
// LECTURES : seulement par donnees.js (chantiers, chiffres de la vue v_td_chantiers, factures de la vue v_td_factures, favoris) ; ÉCRITURES : seulement par les actions métier qui existent (modifier,
// archiver, désarchiver), jamais de table ni de porte nouvelle. Les chiffres sont ceux de la base, jamais recalculés ici (voir fiche-logique.js pour la formule). Aucun appel réseau écrit ici.
// Les cas de l'écran : chargement, accès à la base à renouveler, lecture impossible (« Réessayer »), chantier introuvable (retiré), et la fiche. Une donnée manquante : « – » et le ⓘ qui dit pourquoi.
import { h, icone, iconeInfo, remplir, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { lien, naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { PHRASE_CODE_CHANTIER } from '../achatscommun/cles-metier.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { varCouleur } from '../achatscommun/courbe-groupe.js';
import { posteDeChantier } from '../achatscommun/onglet-chantier-liens.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { demanderFiltreFactures, FILTRE_SANS_CHANTIER } from '../achatscommun/filtre-factures-demande.js';
import { creerDonnees, avecStatutEnVigueur } from './donnees.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { rentabiliteMontee } from '../achatscommun/module-voisin.js';
import { enregistrerChampChantier, basculerArchive } from '../achatscommun/chantier-gestes.js';
import { fournirClients } from '../achatscommun/clients-chantiers.js';
import { champsDepuis, vientDeLaBas, BULLE_INFO_LOGICIEL, BULLE_VIDE_LOGICIEL } from '../achatscommun/chantiers-logique.js';
import { lireFicheClient } from '../achatscommun/chantier-client.js';
import { creerBlocClient } from './bloc-client.js';
import { enteteChantier, creerStylosEntete, boutonFavori as creerBoutonFavori, majBoutonFavori, MENTION_ARCHIVE } from '../achatscommun/chantier-entete.js';
import { noterFavori } from '../achatscommun/favoris-partages.js';
import { creerMagasinFavoris, GENRE_CHANTIER } from './favoris.js';
import { dateFr, estArchive, euros, largeurBarre } from './logique.js';
import {
  BULLES_FICHE, TEXTE_AUCUNE_FACTURE, TEXTE_AUCUNE_DEPENSE, TEXTE_FACTURES_ILLISIBLES, STATUT_A_VALIDER, depensesParMois, facturesReliees, hauteurBarre, legendeFournisseurs, libelleMois, lignesDetails,
  lignesResume, NOTE_RESUME, motNiveau, nomChantier, phraseNiveau, resumeFactures, texteResteSiAccepte, totalDepenses,
} from './fiche-logique.js';

const TITRE_FACTURES = 'Parts de factures de ce chantier';
const TITRE_DEPENSES = 'Dépenses, mois par mois';
export const ECRAN_FICHE_CHANTIER = 'fiche-chantier';
export const TEXTE_INTROUVABLE = 'Ce chantier est introuvable : il a peut-être été retiré.';
export const TEXTE_LECTURE_IMPOSSIBLE = 'Impossible de charger ce chantier. Vérifie ta connexion, puis réessaie.';
export const TEXTE_CHARGEMENT_FICHE = 'Chargement du chantier…';
export { MENTION_ARCHIVE };
const ROUTE_FACTURES = 'achatsfactures/liste';
/** Les lignes du bloc « Client » (bloc-client.js) : elles ont leur propre saisie. */
const COLONNE_CLIENT = new Set(['client', 'client-tel', 'client-mail', 'contact', 'contact-tel', 'contact-mail']);
/** Les lignes à stylo : clé de la ligne → champ du chantier. */
const COLONNE_DE_LA_LIGNE = { budget: 'budget_ht', client: 'client', adresse: 'adresse', debut: 'date_debut', 'fin-prevue': 'date_fin_prevue' };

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
  let ficheClient = { etat: 'absente', ligne: null };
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
    // Le statut en vigueur (mode relié) n'est lu que si la rentabilité est montée ; illisible : notre statut reste, sans message.
    const [c, ch, fa, fv, st, cl] = await Promise.allSettled([d.chargerChantiers(), d.chargerChiffres(), d.chargerFacturesChantier(id), d.chargerFavoris(), rentabiliteMontee() ? d.chargerStatuts() : Promise.resolve(null), lireFicheClient(clientBase, id)]);
    if (!vivant || numero !== numeroLecture) return;
    if (c.status !== 'fulfilled') {
      if (c.reason?.code === 'reconnexion') { etatAcces = 'reconnexion'; etat = 'acces'; dessiner(); return; }
      console.warn('Fiche chantier : lecture impossible', c.reason?.code ?? c.reason?.message);
      if (!silencieux || chantier === null) { etat = 'erreur'; dessiner(); }
      return;
    }
    chantiers = avecStatutEnVigueur(c.value.chantiers, st.status === 'fulfilled' ? st.value : null);
    chantier = chantiers.find((x) => String(x.id) === id) ?? null;
    // Relecture silencieuse : ce qui échoue garde ce qui était déjà affiché.
    if (ch.status === 'fulfilled') chiffres = ch.value.chiffres; else if (!silencieux) chiffres = null;
    if (fa.status === 'fulfilled' && !fa.value.tronque) factures = facturesReliees(fa.value.lignes); else if (!silencieux || fa.status === 'fulfilled') factures = null;
    if (fv.status === 'fulfilled') { favorisDispo = true; favoris.charger(fv.value); } else if (!silencieux) favorisDispo = false;
    ficheClient = cl.status === 'fulfilled' ? cl.value : { etat: 'panne', ligne: null };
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
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'N°'), h('th', { scope: 'col' }, 'Fourn.'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col', class: 'montant' }, 'Part sur ce chantier'), h('th', { scope: 'col' }, 'Statut'))),
        h('tbody', {}, liste.map((f) => h('tr', {
          class: 'ligne-liste', dataset: { facture: f.id, statut: f.statut },
          ...(ouvrable ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${f.numero || ''}`.trim(), onclick: surLigne(f), onkeydown: surLigne(f) } : {}),
        },
        h('td', {}, f.numero || valeurManquante('Numéro non lu sur la facture : ouvre-la pour le vérifier.', 'Numéro')),
        h('td', {}, lettre(f.fournisseur)),
        h('td', {}, f.date ? dateFr(f.date) : valeurManquante('Date non lue sur la facture : ouvre-la pour la vérifier.', 'Date')),
        h('td', { class: 'montant' }, euros(f.montant), h('span', { class: 'aide fc-sous', dataset: { role: 'total-facture' } }, 'sur ', f.total === null ? valeurManquante('Total de la facture non lu : ouvre-la pour le vérifier.', 'Total de la facture') : euros(f.total))),
        h('td', {}, h('span', { class: 'pastille-statut', style: { '--couleur': f.statut === STATUT_A_VALIDER ? 'var(--accent)' : 'var(--succes)' } }, f.statut === STATUT_A_VALIDER ? 'À valider' : 'Comptée'))))))),
      h('p', { class: 'aide' }, 'Sous chaque part : le total HT de la facture. « À valider » en premier.', ouvrable ? ' Un clic ouvre la facture dans un sous-onglet.' : ''),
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
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_CHANTIER, cle: 'factures', titre: TITRE_FACTURES, ouvertParDefaut: true, role: 'bloc-factures-reliees', classe: 'ff-bloc' });
    const info = iconeInfo(`Les factures « à valider » et « comptées » reliées à ce chantier, « à valider » d’abord.${sousOngletsPossibles() ? ' Un clic ouvre la facture dans un sous-onglet.' : ''}`, TITRE_FACTURES);
    if (factures === null) {
      bloc.mettre({ info, resume: valeurManquante(BULLES_FICHE.factures, TITRE_FACTURES), corps: [
        h('p', { class: 'aide', role: 'status', dataset: { role: 'factures-illisibles' } }, TEXTE_FACTURES_ILLISIBLES),
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-factures' }, onclick: () => charger(true) }, icone('refresh-cw', { taille: 14 }), 'Réessayer')] });
    } else if (factures.length === 0) {
      bloc.mettre({ info, resume: valeurManquante(BULLES_FICHE.aucuneFacture, TITRE_FACTURES), corps: [
        h('p', { class: 'aide', dataset: { role: 'aucune-facture' } }, valeurManquante(BULLES_FICHE.aucuneFacture, TITRE_FACTURES), ` ${TEXTE_AUCUNE_FACTURE}.`),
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

  const entete = (c, barre) => enteteChantier(c, { sousTitre: 'Fiche chantier', barre, occupe, lecteur: compteLecteur(), surArchiver: () => { void archiver(); }, stylos });

  function boutonsLecture(c) {
    const favori = creerBoutonFavori(favoris.est(GENRE_CHANTIER, c.id), () => favoris.basculer(GENRE_CHANTIER, c.id));
    boutonFavori = favori;
    return favorisDispo ? [favori] : [];
  }
  function majFavori() {
    if (boutonFavori && chantier) majBoutonFavori(boutonFavori, favoris.est(GENRE_CHANTIER, chantier.id));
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
    const modifiable = !estArchive(c) && !compteLecteur();
    const focus = (cle) => corps.querySelector(`[data-action="modifier-champ"][data-champ="${cle}"]`)?.focus(); // le focus revient au stylo
    // Le bloc « Client » (base qui sait relier un chantier à une fiche) ; pendant une panne, tout y est en lecture seule.
    const bloc = ficheClient.etat === 'absente' ? null : creerBlocClient({
      chantier: c, lecture: ficheClient, modifiable: modifiable && ficheClient.etat === 'lue', client: clientBase, actions: actionsBase,
      relire: () => charger(true), erreur: (m) => { if (vivant) montrerErreurAction(m); }, focus, saisir: (cle) => { void ficheMontree?.modifierChamp(cle); }, occupe: () => occupe,
      direSousSaisie: async (cle, phrase) => {
        const f = ficheMontree;
        if (!vivant || !f || !(await f.modifierChamp(cle))) return false;
        f.montrerErreur(phrase);
        return true;
      },
    });
    const lignes = [...lignesDuResume(ligneChiffres), ...lignesDetails(c).filter((l) => !bloc || l.cle !== 'client').map((l) => (l.cle === 'code' && c.code ? { ...l, valeur: h('span', {}, c.code, ' ', bulleCadenas(PHRASE_CODE_CHANTIER, 'Code', 'code')) } : l))]; // le code est gelé : cadenas, comme dans la fenêtre
    if (bloc) lignes.push(...bloc.lignes);
    ficheMontree = null;
    const fiche = creerFiche({
      surDessin: () => stylos.repeindre(),
      lignes: modifiable ? lignes.map((l) => (bloc && COLONNE_CLIENT.has(l.cle) ? l : avecStylo(l, c))) : lignes,
      stylos: true,
      surEnregistrer: modifiable ? async (valeurs) => {
        const [[cle, texte]] = Object.entries(valeurs);
        if (bloc && COLONNE_CLIENT.has(cle)) return bloc.enregistrer(cle, texte);
        await enregistrerChamp({ [COLONNE_DE_LA_LIGNE[cle]]: texte });
        focus(cle);
        return true;
      } : null,
      note: NOTE_RESUME,
      actionsLecture: boutonsLecture(c),
      disposition: {
        ecran: ECRAN_FICHE_CHANTIER,
        groupes: [
          { cle: 'resume', titre: 'Résumé · l’argent', lignes: ['budget', 'accepte', 'attente', 'reste', 'pct'] },
          ...(bloc ? [{ cle: 'client', titre: 'Client', lignes: bloc.lignes.map((l) => l.cle), pied: bloc.pied }] : []),
          { cle: 'details', titre: 'Détails', lignes: [...(bloc ? [] : ['client']), 'adresse', 'code', 'debut', 'fin-prevue', 'fin-reelle'] },
        ],
        entete: (barre) => entete(c, barre),
        bandeau: bandeauChiffres(c, ligneChiffres),
        gauche: [],
        droite: [blocFactures(), blocDepenses()],
      },
    });
    remplir(corps, fiche.element);
    ficheMontree = fiche;
    stylos.repeindre();
  }

  // ------------------------------------------------------------ actions
  /** Un stylo enregistré : seul ce champ part ; la fiche est relue après. Un refus « changé ailleurs » se lit en haut de la fiche relue. */
  async function enregistrerChamp(saisie) {
    montrerErreurAction(null);
    const { refus } = await enregistrerChampChantier(chantier, saisie, { client: clientBase, actions: actionsBase });
    if (!vivant) return;
    await charger(true);
    if (vivant && refus) montrerErreurAction(refus);
  }
  // Une seule saisie à la fois : tant qu'une ligne est en saisie, les stylos du titre et « … » sont grisés, et inversement (un autre geste redessinerait l'écran et jetterait la saisie).
  let ficheMontree = null;
  const griserLignes = () => {
    for (const b of corps.querySelectorAll('.af-fiche-ligne button.af-stylo, button[data-action="relier-fiche"], button[data-action="retirer-contact"]')) b.disabled = occupe || stylos.enSaisie() || Boolean(ficheMontree?.enModification());
    // « Réessayer » (factures illisibles) redessine la fiche : grisé tant qu'une ligne est en saisie (la saisie du titre, elle, survit au dessin).
    for (const b of corps.querySelectorAll('button[data-action="reessayer-factures"]')) b.disabled = Boolean(ficheMontree?.enModification());
  };
  const stylos = creerStylosEntete(enregistrerChamp, { autreSaisie: () => Boolean(ficheMontree?.enModification()), surSaisie: griserLignes });

  /** La ligne avec son stylo ; la saisie part de la valeur du chantier. Une valeur manquante garde « – ⓘ » à côté de son stylo. */
  function avecStylo(l, c) {
    const colonne = COLONNE_DE_LA_LIGNE[l.cle];
    if (!colonne) return l;
    return {
      ...l, modifiable: true, saisie: champsDepuis(c)[colonne], valeur: l.valeur === '—' && l.manque ? valeurManquante(l.manque, l.libelle) : l.valeur,
      ...(vientDeLaBas(c, colonne) ? { desactive: BULLE_INFO_LOGICIEL, // 223 : stylo grisé, avec sa raison
        ...(champsDepuis(c)[colonne] ? {} : { valeur: valeurManquante(BULLE_VIDE_LOGICIEL, l.libelle) }) } : {}),
      ...(colonne === 'client' ? { suggestions: fournirClients(chantiers) } : {}),
      ...(colonne.startsWith('date_') ? { type: 'date' } : {}),
    };
  }

  /** Archiver ou désarchiver ; la fiche est relue après. */
  async function archiver() {
    if (occupe || !chantier) return;
    await basculerArchive(chantier, { client: clientBase, actions: actionsBase, vivant: () => vivant, relire: () => charger(true), erreur: montrerErreurAction,
      occuper: (v) => { occupe = v; if (v) dessiner(); }, redessiner: dessiner }); // libéré : la relecture redessine (jamais le menu d’avant, encore à jour de rien)
  }

  const arreterFavoris = favoris.abonner(() => { const e = favoris.lireErreur(); if (e) montrerErreurAction(e.message); majFavori(); });
  dessiner();
  void charger(false);
  return () => { vivant = false; arreterFavoris(); };
}
