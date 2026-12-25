// La fiche « Rentabilité » d'un chantier : ses quatre chiffres (Vendu, Achats, Main-d'œuvre, Marge), ses factures avec leur catégorie, la main-d'œuvre (vide pour l'instant) et l'historique du vendu,
// avec le bouton « Modifier le vendu ». Route : rentabilite/chantier/<identifiant>. Mode autonome seulement : un espace relié à un logiciel de chantier ne voit que l'en-tête et une phrase.
// Trois lectures séparées (donnees.js) : les chiffres d'abord (sans eux, tout l'écran dit pourquoi), puis les factures et l'historique, chacun en panne tout seul.
import { h, icone, iconeInfo, remplir, toast, valeurManquante } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { titreOnglet } from '../../os/serveur.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { adresseFactureDeChantier } from '../achatscommun/onglet-chantier-liens.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { fenetreVendu } from './fenetre.js';
import { BULLES, MAIN_OEUVRE_COMPTEE, TEXTES, cartes, euros, identifiantPossible, lignesFactures, lignesHistorique, nomChantier, nombre, sousTitre, totalQuiCompte } from './fiche-logique.js';

/** Monte la fiche dans `conteneur` ; rend la fonction d'arrêt (une réponse tardive d'une fiche quittée est ignorée). */
export function rendreFiche(conteneur, { chantierId }) {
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
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const corps = h('div', { class: 'rentabilite-corps', dataset: { role: 'rentabilite-corps' } });
  conteneur.replaceChildren(h('div', { class: 'page page-rentabilite', dataset: { role: 'rentabilite-fiche' } }, corps));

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
      finir('chargement');
    }
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return;
    etatAcces = acces;
    if (acces !== 'connecte') { finir('acces'); return; }
    let lu;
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
    finir(chiffres ? 'ok' : 'introuvable');
    if (!chiffres || chiffres.mode === 'relie') return;
    await Promise.all([relireFactures(perimee), relireHistorique(perimee)]);
  }

  async function relireFactures(perimee) {
    const r = await lireBloc(donnees.lireFactures, 'factures');
    if (perimee()) return;
    factures = r;
    dessiner();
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

  const retour = () => h('a', { class: 'lien-retour rentabilite-retour', href: lien('rentabilite/liste'), dataset: { action: 'retour-liste' } }, icone('chevron-left', { taille: 16 }), 'Rentabilité chantier');

  function entete(c) {
    const sous = sousTitre(c);
    return h('header', { class: 'rentabilite-tete', dataset: { role: 'entete' } },
      retour(),
      h('h1', { dataset: { role: 'nom-chantier' } }, nomChantier(c)),
      c.statut_fr ? h('span', { class: 'rentabilite-pastille', dataset: { role: 'statut' } }, c.statut_fr) : null,
      sous ? h('span', { class: 'rentabilite-gris', dataset: { role: 'code-client' } }, sous) : null,
      c.archive === true ? h('span', { class: 'rentabilite-gris', dataset: { role: 'mention-archive' } }, TEXTES.archive) : null);
  }

  const blocCartes = () => h('section', { class: 'rentabilite-cartes', 'aria-label': 'Chiffres du chantier', dataset: { role: 'cartes' } },
    cartes({ chiffres, vendu, factures: factures.lignes }).map((k) => h('div', { class: `rentabilite-carte${k.id === 'marge' ? ' rentabilite-carte-marge' : ''}`, dataset: { chiffre: k.id, alerte: k.alerte ? 'oui' : 'non' } },
      h('h2', { class: 'rentabilite-mot' }, k.mot),
      h('p', { class: 'rentabilite-valeur', dataset: { role: 'valeur' } }, k.manque ? valeurManquante(k.manque, k.mot) : h('span', { class: k.alerte ? 'rentabilite-surligne' : '' }, k.valeur)),
      k.detail ? h('p', { class: 'rentabilite-detail', dataset: { role: 'detail' } }, h('span', { class: k.alerte ? 'rentabilite-surligne' : '' }, k.detail)) : null)));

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
    if (b.etat === 'chargement') return h('p', { class: 'rentabilite-gris', role: 'status', dataset: { etat: 'chargement' } }, TEXTES.chargementBloc);
    if (b.etat === 'erreur') return h('div', { class: 'rentabilite-panne', role: 'status', dataset: { etat: 'erreur' } }, h('p', {}, TEXTES.blocEnPanne), boutonReessayer('reessayer-bloc', reessayerBloc(relire)));
    return dessin(b.lignes);
  }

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
      h('td', { class: 'montant', dataset: { role: 'montant' } }, f.montant || valeurManquante(BULLES.pasDisponible, 'Montant')),
      h('td', { dataset: { role: 'remarque' } }, f.compte ? null : [TEXTES.neComptePas, ' ', iconeInfo(BULLES.neComptePas, TEXTES.neComptePas)]));
  }

  function tableauFactures(lignes) {
    const total = totalQuiCompte(chiffres);
    return tableau('factures', [{ titre: 'Date' }, { titre: 'Fournisseur' }, { titre: 'Catégorie' }, { titre: 'Montant sur ce chantier', montant: true }, { titre: '' }],
      lignesFactures(lignes).map(rangeeFacture), TEXTES.aucuneFacture,
      lignes.length ? h('tr', { dataset: { role: 'total-qui-compte' } }, h('td', { colSpan: 3 }, total.libelle),
        h('td', { class: 'montant' }, total.montant === null ? valeurManquante(BULLES.pasDisponible, 'Total') : euros(total.montant)), h('td', {})) : null);
  }

  const tableauVendu = (lignes) => tableau('historique', [{ titre: 'Depuis le' }, { titre: 'Montant', montant: true }, { titre: 'Origine' }],
    lignesHistorique(lignes).map((l) => h('tr', { class: l.enCours ? 'rentabilite-en-cours' : 'rentabilite-gris', dataset: { ordre: l.ordre, enCours: l.enCours ? 'oui' : 'non' } },
      h('td', {}, l.date), h('td', { class: 'montant' }, l.montant), h('td', {}, l.origine))), TEXTES.aucunVendu);

  function boutonVendu() {
    if (chiffres.archive === true || compteLecteur()) return null;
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
    document.title = titreOnglet(nomChantier(chiffres));
    if (chiffres.mode === 'relie') { remplir(corps, entete(chiffres), h('p', { class: 'carte-section', role: 'status', dataset: { role: 'mode-relie' } }, TEXTES.relie)); return; }
    remplir(corps, entete(chiffres), blocCartes(),
      MAIN_OEUVRE_COMPTEE ? null : h('p', { class: 'rentabilite-avis', dataset: { role: 'avis-main-oeuvre' } }, TEXTES.mainOeuvreNonComptee),
      bloc('factures', TEXTES.factures, selonEtat(factures, relireFactures, tableauFactures)),
      h('div', { class: 'rentabilite-deux' },
        bloc('main-oeuvre', TEXTES.mainOeuvre, tableau('main-oeuvre', [{ titre: 'Personne' }, { titre: 'Heures', montant: true }, { titre: 'Coût', montant: true }], [], TEXTES.aucuneHeure)),
        bloc('vendu', TEXTES.vendu, [selonEtat(historique, relireHistorique, tableauVendu), boutonVendu()])));
  }

  // ------------------------------------------------------------ geste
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

  void charger();
  return () => {
    vivant = false;
    document.title = titreOnglet(titreAvant);
  };
}
