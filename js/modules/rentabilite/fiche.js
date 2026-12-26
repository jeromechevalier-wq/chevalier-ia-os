// La fiche « Rentabilité » d'un chantier : ses quatre chiffres (Vendu, Achats, Main-d'œuvre, Marge), ses factures avec leur catégorie, la main-d'œuvre (vide pour l'instant) et l'historique du vendu,
// avec le bouton « Modifier le vendu ». Route : rentabilite/chantier/<identifiant>. Mode relié à un logiciel de chantier : vendu et heures reçus (avec leur origine), pas de bouton « Modifier le vendu ».
// Trois lectures séparées (donnees.js) : les chiffres d'abord (sans eux, tout l'écran dit pourquoi), puis les factures et l'historique, chacun en panne tout seul.
import { h, icone, iconeInfo, remplir, toast, valeurManquante } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { titreOnglet } from '../../os/serveur.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { DUREE_MESSAGE, dateFr } from '../achatscommun/dates.js';
import { adresseFactureDeChantier } from '../achatscommun/onglet-chantier-liens.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { lesDeuxMontes } from '../achatscommun/module-voisin.js';
import { creerDonnees as creerDonneesChantier, avecStatutEnVigueur } from '../achatscommun/chantiers-donnees.js';
import { noterFavori } from '../achatscommun/favoris-partages.js';
import { creerMagasinFavoris, GENRE_CHANTIER } from '../achatscommun/favoris.js';
import { enteteChantier, creerStylosEntete, boutonFavori, majBoutonFavori, nomDeChantier } from '../achatscommun/chantier-entete.js';
import { enregistrerChampChantier, basculerArchive, ajouterFeuillesChantier } from '../achatscommun/chantier-gestes.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { fenetreVendu } from './fenetre.js';
import { BULLES, TEXTES, cartes, euros, heures, identifiantPossible, lignesAchats, lignesFactures, lignesHistorique, etatApresRetour, heuresFigees, titreNosFactures, totalAchats, totalDepuisRetour, nomChantier, nombre, sousTitre, totalQuiCompte } from './fiche-logique.js';

const SOUS_TITRE_VOLET = 'Rentabilité · tous les montants sont hors taxes';

/** Monte la fiche dans `conteneur` ; rend la fonction d'arrêt (une réponse tardive d'une fiche quittée est ignorée).
 *  `poste` : l'onglet du chantier donné par la coque. Avec lui et les deux modules montés, la fiche est le volet « Rentabilité » de l'onglet : en-tête commun, sans lien de retour.
 *  Sinon (rentabilité seule, ou pas d'onglets) : la page d'avant. */
export function rendreFiche(conteneur, { chantierId, poste = null }) {
  const id = String(chantierId ?? '');
  const titreAvant = document.title;
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | introuvable | pas-installe | ok
  let etatAcces = 'chargement';
  let chiffres = null;
  let vendu = null;
  // Un bloc : { etat: 'chargement' | 'erreur' | 'ok', lignes }
  let factures = { etat: 'chargement', lignes: null };
  let historique = { etat: 'chargement', lignes: null };
  let numeroLecture = 0;
  let personnes = { etat: 'chargement', lignes: null }; // mode autonome : une rangée par personne
  const jours = new Map(); // personne dépliée -> { etat, lignes }
  let source = null; // la rangée des achats du logiciel de chantier (null = nos factures, false = pas lue)
  let achats = { etat: 'chargement', lignes: null };
  let recues; // la rangée des heures reçues (null = chantier non relié, undefined = pas lue) ; en autonome : celles d'avant le retour
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const volet = Boolean(poste?.ouvrirOnglet) && lesDeuxMontes() && ongletsPossibles();
  // Volet d'onglet : le chantier (notre nom, le statut en vigueur, les favoris) pour l'en-tête commun ; undefined = pas lu (l'en-tête d'avant reste, sans geste).
  const chantiersDonnees = () => creerDonneesChantier({ client: clientBase(), actions: actionsBase() });
  const favoris = creerMagasinFavoris(async (genre, cle) => noterFavori(genre, cle, await chantiersDonnees().basculerFavori(genre, cle)));
  let chantier;
  let chantiers = [];
  let favorisDispo = false;
  let boutonEtoile = null;
  let occupe = false;
  let nomPose = null;
  const erreurAction = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'action' } });
  // La phrase n'est posée dans la page que s'il y a un refus à dire (aucun élément rouge dans l'écran le reste du temps).
  const montrerErreurAction = (m) => { erreurAction.textContent = m ?? ''; erreurAction.hidden = !m; if (m) corps.before(erreurAction); else erreurAction.remove(); };
  if (volet) ajouterFeuillesChantier();
  const corps = h('div', { class: 'rentabilite-corps', dataset: { role: 'rentabilite-corps' } });
  conteneur.replaceChildren(h('div', { class: 'page page-rentabilite', dataset: { role: 'rentabilite-fiche' } }, corps));

  /** Le chantier de l'en-tête commun : illisible = l'en-tête d'avant (sans les trois gestes). */
  async function lireEntete() {
    const d = chantiersDonnees();
    const [c, st, fv] = await Promise.allSettled([d.chargerChantiers(), d.chargerStatuts(), d.chargerFavoris()]);
    if (c.status !== 'fulfilled') { console.warn('Rentabilité : chantier non lu', c.reason?.code ?? c.reason?.message); return; }
    chantiers = avecStatutEnVigueur(c.value.chantiers, st.status === 'fulfilled' ? st.value : null);
    chantier = chantiers.find((x) => String(x.id) === id);
    favorisDispo = fv.status === 'fulfilled';
    if (favorisDispo) favoris.charger(fv.value);
    if (!vivant || !chantier) return;
    const n = nomDeChantier(chantier);
    if (n !== nomPose && poste.nommer) { try { poste.nommer(n); nomPose = n; } catch (e) { console.warn('Rentabilité : titre d’onglet non changé', e?.message); } }
  }

  // ------------------------------------------------------------ lectures
  const lireBloc = async (lecture, nom) => {
    try { return { etat: 'ok', lignes: await lecture(id) }; } catch (e) {
      console.warn(`Rentabilité : ${nom} non lu`, e?.code ?? e?.message);
      return { etat: 'erreur', lignes: null };
    }
  };

  /** `silencieux` : relecture après un geste, l'écran reste affiché jusqu'à la réponse. */
  async function charger(silencieux = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque
    const perimee = () => !vivant || numero !== numeroLecture;
    const finir = (e) => { etat = e; dessiner(); };
    if (!identifiantPossible(id)) { finir('introuvable'); return; }
    if (!silencieux) {
      factures = { etat: 'chargement', lignes: null };
      historique = { etat: 'chargement', lignes: null };
      achats = { etat: 'chargement', lignes: null };
      personnes = { etat: 'chargement', lignes: null };
      finir('chargement');
    }
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return;
    etatAcces = acces;
    if (acces !== 'connecte') { finir('acces'); return; }
    let lu;
    const enTete = volet ? lireEntete() : null; // lu à côté des chiffres
    try { lu = await donnees.lireChiffres(id); } catch (e) {
      if (perimee()) return;
      if (vueAbsenteDeLaBase(e)) { finir('pas-installe'); return; }
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; finir('acces'); return; }
      console.warn('Rentabilité : chiffres non lus', e?.code ?? e?.message);
      finir('erreur');
      return;
    }
    if (perimee()) return;
    ({ chiffres, vendu } = lu);
    await enTete;
    if (perimee()) return;
    recues = undefined;
    source = null;
    // Lue dans les deux modes : après un retour en autonome, les achats reçus restent.
    if (chiffres) {
      try { source = (await donnees.lireSourcesAchats(id))[0] ?? null; } catch (e) { source = false; console.warn('Rentabilité : source des achats non lue', e?.code ?? e?.message); }
    }
    // Lue dans les deux modes : après un retour en autonome, les heures reçues restent. En autonome, une base sans ces heures ne dit rien.
    if (chiffres) {
      try { recues = (await donnees.lireHeures(id))[0] ?? null; } catch (e) { if (chiffres.mode === 'relie' || !vueAbsenteDeLaBase(e)) console.warn('Rentabilité : heures reçues non lues', e?.code ?? e?.message); }
      if (perimee()) return;
    }
    finir(chiffres ? 'ok' : 'introuvable');
    if (!chiffres) return;
    await Promise.all([relireFactures(perimee), source ? relireAchats(perimee) : null, relireHistorique(perimee), chiffres.mode === 'relie' ? null : relirePersonnes(perimee)]);
  }

  async function relireFactures(perimee) {
    const r = await lireBloc(donnees.lireFactures, 'factures');
    if (perimee()) return;
    factures = r.etat === 'ok' ? { ...r, sansTotal: r.lignes.sansTotal === true } : r;
    dessiner();
  }
  async function relireAchats(perimee) {
    let r;
    try {
      const lu = await donnees.lireAchatsTiers(id);
      r = { etat: 'ok', lignes: lu.lignes, incomplet: lu.tronque ? lu.message : '' };
    } catch (e) {
      console.warn('Rentabilité : achats reçus non lus', e?.code ?? e?.message);
      r = { etat: 'erreur', lignes: null };
    }
    if (perimee()) return;
    achats = r;
    dessiner();
  }
  async function relirePersonnes(perimee) {
    let r;
    try { r = { etat: 'ok', lignes: await donnees.lirePersonnesDuChantier(id) }; } catch (e) {
      console.warn('Rentabilité : heures saisies non lues', e?.code ?? e?.message);
      r = { etat: vueAbsenteDeLaBase(e) ? 'absent' : 'erreur', lignes: null };
    }
    if (perimee()) return;
    personnes = r;
    dessiner();
  }
  /** Un clic sur une personne déplie (ou replie) ses jours, lus à ce moment-là. */
  async function deplier(personne) {
    if (jours.has(personne)) { jours.delete(personne); dessiner(); return; }
    const b = { etat: 'chargement', lignes: null };
    jours.set(personne, b);
    dessiner();
    try { b.lignes = (await donnees.lireJoursDePersonne(id, personne)).filter((x) => x.compte === true); b.etat = 'ok'; } catch (e) {
      console.warn('Rentabilité : jours non lus', e?.code ?? e?.message);
      b.etat = 'erreur';
    }
    if (jours.get(personne) === b) dessiner();
  }

  async function relireHistorique(perimee) {
    const r = await lireBloc(donnees.lireHistorique, 'historique du vendu');
    if (perimee()) return;
    historique = r;
    dessiner();
  }
  /** « Réessayer » d'un bloc : ce bloc seul. */
  const reessayerBloc = (relire) => () => {
    const numero = numeroLecture;
    return relire(() => !vivant || numero !== numeroLecture);
  };

  // ------------------------------------------------------------ dessin
  const boutonReessayer = (action, onclick) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action }, onclick }, icone('refresh-cw', { taille: 16 }), TEXTES.reessayer);

  const retour = () => h('a', { class: 'lien-retour rentabilite-retour', href: lien('rentabilite/liste'), dataset: { action: 'retour-liste' } }, icone('chevron-left', { taille: 16 }), 'Chantier');

  /** L'en-tête commun aux deux volets (achatscommun/chantier-entete.js) : mêmes gestes que sur « Fiche chantier ». */
  function enteteVolet(c) {
    const lecteur = compteLecteur();
    boutonEtoile = favorisDispo ? boutonFavori(favoris.est(GENRE_CHANTIER, c.id), () => favoris.basculer(GENRE_CHANTIER, c.id)) : null;
    return enteteChantier(c, { sousTitre: SOUS_TITRE_VOLET, barre: [boutonEtoile], occupe, lecteur, surArchiver: () => { void archiver(); }, stylos });
  }

  function entete(c) {
    if (volet && chantier) return enteteVolet(chantier);
    const sous = sousTitre(c);
    return h('header', { class: 'rentabilite-tete', dataset: { role: 'entete' } },
      volet ? null : retour(),
      h('h1', { dataset: { role: 'nom-chantier' } }, nomChantier(c)),
      c.statut_fr ? h('span', { class: 'rentabilite-pastille', dataset: { role: 'statut' } }, c.statut_fr) : null,
      sous ? h('span', { class: 'rentabilite-gris', dataset: { role: 'code-client' } }, sous) : null,
      c.archive === true ? h('span', { class: 'rentabilite-gris', dataset: { role: 'mention-archive' } }, TEXTES.archive) : null);
  }

  const figees = () => heuresFigees({ chiffres, recues, personnes: personnes.etat === 'ok' ? personnes.lignes : null });

  const blocCartes = () => h('section', { class: 'rentabilite-cartes', 'aria-label': 'Chiffres du chantier', dataset: { role: 'cartes' } },
    cartes({ chiffres, vendu, factures: factures.lignes, recues, achats: source, comptee: personnes.etat !== 'absent', figees: figees() }).map((k) => h('div', { class: `rentabilite-carte${k.id === 'marge' ? ' rentabilite-carte-marge' : ''}`, dataset: { chiffre: k.id, alerte: k.alerte ? 'oui' : 'non' } },
      h('div', { class: 'rentabilite-carte-tete' }, h('h2', { class: 'rentabilite-mot' }, k.mot),
        // Le stylo du « Vendu HT » (K15) : la même fenêtre et la même règle que le bouton « Modifier le vendu » du bas, qui reste.
        k.id === 'vendu' && venduModifiable() ? h('button', { occupe: false, type: 'button', class: 'bouton-icone rentabilite-stylo', 'aria-label': TEXTES.modifierVendu, title: TEXTES.modifierVendu, dataset: { action: 'stylo-vendu' }, onclick: modifierVendu }, icone('pencil', { taille: 14 })) : null),
      h('p', { class: 'rentabilite-valeur', dataset: { role: 'valeur' } }, k.manque ? valeurManquante(k.manque, k.mot) : h('span', { class: k.alerte ? 'rentabilite-surligne' : '' }, k.valeur)),
      k.detail ? h('p', { class: 'rentabilite-detail', dataset: { role: 'detail' } }, h('span', { class: k.alerte ? 'rentabilite-surligne' : '' }, k.detail)) : null,
      k.note ? h('p', { class: 'rentabilite-detail', dataset: { role: 'sans-cout' } }, k.note, ' ', iconeInfo(k.bulle, k.mot)) : null)));

  /** Un tableau : `colonnes` = [{ titre, montant }] ; sans rangée, la phrase `vide` dans le tableau, sous les en-têtes. */
  function tableau(role, colonnes, rangees, vide, pied = null) {
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau', dataset: { role } },
      h('thead', {}, h('tr', {}, colonnes.map((c) => h('th', { scope: 'col', class: c.montant ? 'montant' : '' }, c.titre || h('span', { class: 'sr-only' }, 'Remarque'))))),
      h('tbody', {}, rangees.length ? rangees : h('tr', {}, h('td', { colSpan: colonnes.length, class: 'rentabilite-gris', dataset: { role: `${role}-vide` } }, vide))),
      pied ? h('tfoot', {}, pied) : null));
  }

  function bloc(role, titre, contenu) {
    return h('section', { class: 'rentabilite-bloc', dataset: { role: `bloc-${role}` } }, h('h2', {}, titre), contenu);
  }
  /** Le contenu d'un bloc lu à part : chargement, en panne (« Réessayer »), ou ce que `dessin` rend. */
  function selonEtat(b, relire, dessin) {
    if (b.etat === 'absent') return h('p', { class: 'rentabilite-gris', role: 'status', dataset: { etat: 'pas-installe' } }, TEXTES.heuresPasInstallees);
    if (b.etat === 'chargement') return h('p', { class: 'rentabilite-gris', role: 'status', dataset: { etat: 'chargement' } }, TEXTES.chargementBloc);
    if (b.etat === 'erreur') return h('div', { class: 'rentabilite-panne', role: 'status', dataset: { etat: 'erreur' } }, h('p', {}, TEXTES.blocEnPanne), boutonReessayer('reessayer-bloc', reessayerBloc(relire)));
    return dessin(b.lignes);
  }

  const pastilleEtat = (compte) => h('span', { class: 'pastille-statut', style: { '--couleur': compte ? 'var(--succes)' : 'var(--accent)' }, dataset: { role: 'etat-facture' } }, compte ? TEXTES.comptee : TEXTES.aValider);

  function rangeeFacture(f) {
    const ouvrir = (e) => {
      if (e.type === 'click' ? e.target.closest('a, button') : (e.key !== 'Enter' || e.target !== e.currentTarget)) return;
      naviguer(adresseFactureDeChantier(id, f.id));
    };
    return h('tr', { class: `ligne-liste${f.compte ? '' : ' rentabilite-ne-compte-pas'}`, tabIndex: 0, 'aria-label': `Ouvrir la facture ${f.numero}`.trim(), dataset: { facture: f.id, compte: f.compte ? 'oui' : 'non' }, onclick: ouvrir, onkeydown: ouvrir },
      h('td', { class: 'rentabilite-date' }, f.date || valeurManquante(BULLES.sansDate, 'Date')),
      h('td', {}, h('span', { class: 'rentabilite-fort' }, f.fournisseur || valeurManquante(BULLES.sansFournisseur, 'Fournisseur')),
        h('span', { class: 'rentabilite-numero' }, f.numero || valeurManquante(BULLES.sansNumero, 'Numéro'))),
      h('td', { dataset: { role: 'categorie' } }, f.categories || valeurManquante(BULLES.sansCategorie, 'Catégorie')),
      h('td', { class: 'montant', dataset: { role: 'montant' } }, f.montant || valeurManquante(BULLES.pasDisponible, 'Part sur ce chantier')),
      h('td', { class: 'montant', dataset: { role: 'total-facture' } }, f.total || valeurManquante(f.totalManque, 'Total de la facture')),
      // Achats du logiciel de chantier : aucune de nos factures n'est « comptée », la colonne disparaît ; après un retour, chaque facture dit si elle compte.
      source?.nos_factures_depuis ? h('td', { dataset: { role: 'remarque' } }, pastilleRetour(etatApresRetour(f.compte, f.dateRef, source.nos_factures_depuis)))
        : source ? null : h('td', { dataset: { role: 'remarque' } }, pastilleEtat(f.compte), f.compte ? null : [' ', iconeInfo(BULLES.neComptePas, TEXTES.aValider)]));
  }

  const PASTILLES_RETOUR = { compte: ['compte', 'var(--succes)'], avant: ['avantRetour', 'var(--gris)'], a_valider: ['aValider', 'var(--accent)'] };
  const pastilleRetour = (etat) => h('span', { class: 'pastille-statut', style: { '--couleur': PASTILLES_RETOUR[etat][1] }, dataset: { role: 'etat-facture', etat } }, TEXTES[PASTILLES_RETOUR[etat][0]]);

  function tableauFactures(lignes) {
    // Un « total qui compte » seulement quand ce sont nos factures qui comptent (ni achats reçus, ni source non lue).
    const total = source === null ? totalQuiCompte(chiffres) : source?.nos_factures_depuis ? totalDepuisRetour(source) : null;
    const colonnes = [{ titre: 'Date' }, { titre: 'Fournisseur' }, { titre: 'Catégorie' }, { titre: 'Part sur ce chantier', montant: true }, { titre: 'Total de la facture', montant: true }, ...(source && !source.nos_factures_depuis ? [] : [{ titre: '' }])];
    return [source === false ? h('p', { class: 'rentabilite-gris', role: 'status', dataset: { role: 'source-inconnue' } }, TEXTES.sourceInconnue) : null,
      tableau('factures', colonnes,
      lignesFactures(lignes, { sansTotal: factures.sansTotal }).map(rangeeFacture), TEXTES.aucuneFacture,
      lignes.length && total ? h('tr', { dataset: { role: 'total-qui-compte' } }, h('td', { colSpan: 3 }, total.libelle),
        h('td', { class: 'montant' }, total.montant === null ? valeurManquante(BULLES.pasDisponible, 'Total') : euros(total.montant)), h('td', {}), h('td', {})) : null),
      lignes.length ? h('p', { class: 'rentabilite-gris' }, TEXTES.ordreFactures) : null];
  }

  function rangeeAchat(a) {
    return h('tr', { dataset: { achat: a.ref } },
      h('td', { class: 'rentabilite-date' }, a.date),
      h('td', {}, a.categorie || valeurManquante('Catégorie non renseignée dans le logiciel de chantier.', 'Catégorie')),
      h('td', {}, a.designation || valeurManquante('Désignation non renseignée dans le logiciel de chantier.', 'Désignation')),
      h('td', { class: 'montant' }, a.quantite || valeurManquante('Quantité non renseignée dans le logiciel de chantier.', 'Quantité')),
      h('td', { class: 'montant' }, a.unitaire || valeurManquante('Prix non renseigné dans le logiciel de chantier.', 'Prix unitaire')),
      h('td', { class: 'montant', dataset: { role: 'montant' } }, a.total));
  }
  function tableauAchats(lignes) {
    const total = totalAchats(chiffres, source);
    return [achats.incomplet ? h('p', { class: 'rentabilite-avis', role: 'status' }, `${TEXTES.achatsIncomplets}${achats.incomplet}`) : null,
      tableau('achats-tiers', [{ titre: 'Validé le' }, { titre: 'Catégorie' }, { titre: 'Désignation' }, { titre: 'Quantité', montant: true }, { titre: 'Prix unitaire', montant: true }, { titre: 'Total', montant: true }],
        lignesAchats(lignes).map(rangeeAchat), TEXTES.aucunAchat,
        lignes.length ? h('tr', { dataset: { role: 'total-achats' } }, h('td', { colSpan: 5 }, total.libelle), h('td', { class: 'montant' }, total.montant === null ? valeurManquante(BULLES.pasDisponible, 'Total') : euros(total.montant))) : null),
      lignes.length ? h('p', { class: 'rentabilite-gris' }, source.nos_factures_depuis ? TEXTES.achatsFiges : TEXTES.ordreAchats) : null];
  }

  const tableauVendu = (lignes) => tableau('historique', [{ titre: 'Depuis le' }, { titre: 'Montant', montant: true }, { titre: 'Origine' }],
    lignesHistorique(lignes).map((l) => h('tr', { class: l.enCours ? 'rentabilite-en-cours' : 'rentabilite-gris', dataset: { ordre: l.ordre, enCours: l.enCours ? 'oui' : 'non' } },
      h('td', {}, l.date), h('td', { class: 'montant' }, l.montant), h('td', {}, l.origine))), TEXTES.aucunVendu);

  const venduModifiable = () => chiffres.archive !== true && !compteLecteur() && chiffres.mode !== 'relie';
  function boutonVendu() {
    if (!venduModifiable()) return null;
    // occupe: false : le bouton ouvre une fenêtre et attend la personne (c'est la fenêtre qui travaille)
    return h('div', {}, h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'modifier-vendu' }, onclick: modifierVendu },
      icone('pencil', { taille: 16 }), nombre(chiffres.vendu_ht) === null ? TEXTES.saisirVendu : TEXTES.modifierVendu));
  }

  function etatPlein(role, message, action = null) {
    remplir(corps, h('div', { class: 'etat-vide carte-section', role: action ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message), action));
  }

  function dessiner() {
    if (!vivant) return;
    if (etat === 'chargement') { remplir(corps, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTES.chargement))); return; }
    if (etat === 'acces') { etatPlein('acces', texteAcces(etatAcces), boutonReessayer('reessayer', () => charger())); return; }
    if (etat === 'erreur') { etatPlein('erreur', TEXTES.erreur, boutonReessayer('reessayer', () => charger())); return; }
    if (etat === 'introuvable') { etatPlein('introuvable', TEXTES.introuvable); return; }
    if (etat === 'pas-installe') { etatPlein('pas-installe', TEXTES.pasInstalle); return; }
    document.title = titreOnglet(volet && chantier ? nomDeChantier(chantier) : nomChantier(chiffres));
    const relie = chiffres.mode === 'relie';
    remplir(corps, entete(chiffres), blocCartes(),
      source ? bloc('achats-tiers', TEXTES.achatsTiers, selonEtat(achats, relireAchats, tableauAchats)) : null,
      bloc('factures', source ? titreNosFactures(source) : TEXTES.factures, selonEtat(factures, relireFactures, tableauFactures)),
      h('div', { class: 'rentabilite-deux' },
        bloc('main-oeuvre', TEXTES.mainOeuvre, relie ? mainOeuvreRecue() : selonEtat(personnes, relirePersonnes, tableauPersonnes)),
        bloc('vendu', TEXTES.vendu, relie ? venduRecu() : [selonEtat(historique, relireHistorique, tableauVendu), boutonVendu()])));
  }

  function tableauPersonnes(lignes) {
    const rangees = lignes.flatMap((p) => {
      const pid = String(p.personne_id);
      const b = jours.get(pid);
      const ouvrir = (e) => { if (e.type === 'click' || (e.key === 'Enter' && e.target === e.currentTarget)) void deplier(pid); };
      const rangee = h('tr', { class: 'ligne-liste', tabIndex: 0, 'aria-expanded': String(Boolean(b)), dataset: { personne: pid }, onclick: ouvrir, onkeydown: ouvrir },
        h('td', { class: 'rentabilite-fort' }, icone(b ? 'chevron-down' : 'chevron-right', { taille: 14 }), ' ', p.personne),
        h('td', { class: 'montant' }, heures(nombre(p.heures) ?? 0)), h('td', { class: 'montant' }, euros(nombre(p.cout_ht) ?? 0)));
      if (!b) return [rangee];
      if (b.etat !== 'ok') return [rangee, h('tr', { class: 'rentabilite-jour' }, h('td', { colSpan: 3, role: 'status' }, b.etat === 'erreur' ? TEXTES.blocEnPanne : TEXTES.chargementBloc))];
      return [rangee, ...b.lignes.map((x) => h('tr', { class: 'rentabilite-jour', dataset: { jour: String(x.jour).slice(0, 10) } },
        h('td', {}, dateFr(String(x.jour).slice(0, 10))), h('td', { class: 'montant' }, heures(nombre(x.heures) ?? 0)), h('td', { class: 'montant' }, euros(nombre(x.cout_ht) ?? 0))))];
    });
    const avant = figees();
    if (avant) {
      rangees.push(h('tr', { dataset: { role: 'heures-avant-retour' } }, h('td', {}, TEXTES.avantLeRetour),
        h('td', { class: 'montant' }, heures(avant.heures)), h('td', { class: 'montant' }, euros(avant.cout))));
    }
    return [tableau('main-oeuvre', [{ titre: 'Personne' }, { titre: 'Heures', montant: true }, { titre: 'Coût', montant: true }], rangees, TEXTES.aucuneHeure),
      lignes.length ? h('p', { class: 'rentabilite-gris' }, TEXTES.clicPersonne) : null];
  }

  function mainOeuvreRecue() {
    if (recues === null) return h('p', { class: 'rentabilite-gris' }, BULLES.nonRelie);
    const n = nombre(chiffres.heures) ?? 0;
    return [h('p', { dataset: { role: 'heures-recues' } }, `${heures(n)} · ${euros(nombre(chiffres.main_oeuvre_ht) ?? 0)} · ${TEXTES.recu}`), h('p', { class: 'rentabilite-gris' }, TEXTES.detailPersonnes)];
  }

  /** Mode relié : le vendu se change là-bas ; les montants saisis ici avant restent lisibles, sans « en cours ». */
  function venduRecu() {
    const avant = historique.etat === 'ok' && !historique.lignes.length ? null
      : [h('p', { class: 'rentabilite-gris' }, TEXTES.venduAvant), selonEtat(historique, relireHistorique, (l) => tableauVendu(l.map((x) => ({ ...x, en_cours: false }))))];
    return [h('p', { dataset: { role: 'vendu-relie' } }, TEXTES.venduRelie), avant];
  }

  // ------------------------------------------------------------ geste
  /** Un stylo de l'en-tête (nom, statut) : seul ce champ part ; l'écran est relu après. */
  async function enregistrerChamp(saisie) {
    montrerErreurAction(null);
    const { refus } = await enregistrerChampChantier(chantier, saisie, { client: clientBase, actions: actionsBase });
    if (!vivant) return;
    await charger(true);
    if (vivant && refus) montrerErreurAction(refus);
  }
  const stylos = creerStylosEntete(enregistrerChamp);

  async function archiver() {
    if (occupe || !chantier) return;
    await basculerArchive(chantier, { client: clientBase, actions: actionsBase, vivant: () => vivant, relire: () => charger(true), erreur: montrerErreurAction,
      occuper: (v) => { occupe = v; if (v) dessiner(); }, redessiner: dessiner });
  }

  async function modifierVendu() {
    let message = '';
    let refuse = false;
    const fait = await fenetreVendu({ vendu: chiffres.vendu_ht, enregistrer: async (montant) => {
      try { message = (await donnees.changerVendu(id, montant))?.inchange === true ? TEXTES.venduInchange : TEXTES.venduEnregistre; } catch (e) { refuse = true; throw e; }
    } });
    if (!vivant) return;
    if (fait) toast(message, { duree: DUREE_MESSAGE });
    if (fait || refuse) await charger(true); // un refus veut souvent dire que le chantier a changé ailleurs : l'écran se relit aussi
  }

  const arreterFavoris = favoris.abonner(() => {
    const e = favoris.lireErreur();
    if (e) montrerErreurAction(e.message);
    if (boutonEtoile && chantier) majBoutonFavori(boutonEtoile, favoris.est(GENRE_CHANTIER, chantier.id));
  });
  void charger();
  return () => {
    vivant = false;
    arreterFavoris();
    document.title = titreOnglet(titreAvant);
  };
}
