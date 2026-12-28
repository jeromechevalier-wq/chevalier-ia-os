// La fiche d'un bon de livraison (achatsfactures/bon/<id>, lot D3, dessin « fiche bon » validé le 27/12/2026) : la même disposition que la fiche d'une facture (le scan à gauche, les cartes à
// droite), avec ses briques communes (lecteur PDF, crayon, navigateur « ‹ 1 sur N › », alerte et gestes du doublon, bandeau « Rejeté »). Une seule lecture : la fonction bl_fiche de la base ;
// les écritures passent par les portes (corriger_bon, corriger_numero_bl, rejeter_bl, annuler_rejet_bl), puis la fiche est relue.
import { h, icone, remplir, toast, champIntelligent, valeurManquante, iconeInfo } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { chargement, carteErreur, etatVide } from '../../os/outils-ecran.js';
import { enteteListe } from '../crm/barre-liste.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { boutonCrayon, crayonGrise, gererTouches, morceauxValeurLue } from '../achatscommun/crayon.js';
import { navigateurDocuments } from '../achatscommun/navigateur-documents.js';
import { creerZonePdf } from './pdf-lecteur.js';
import { blAffichable, MOTS_BL } from './bl-logique.js';
import { creerDonnees } from './donnees.js';
import { DOSSIER_PDF } from './donnees-examiner.js';
import { listeAbsente } from './bons-logique.js';
import { adresseFacture } from './onglets-liens.js';
import { CLE_STOCKAGE, PART_DEFAUT } from './separateur.js';
import { DUREE_ANNULATION } from './logique.js';
import { bandeauRejet, titreBandeauRejet } from './fiche-rejetee-logique.js';
import { dateFr } from '../achatscommun/dates.js';
import { creerGestesDoublon } from './doublon-gestes.js';
import { lireListes, resultats, chantiersProposes } from './saisie-main.js';
import { agencesDuFournisseur, nomAgence, lireMontant } from './saisie-main-logique.js';
import { messageErreurRejet } from './rejet-logique.js';
import {
  CHAMPS_BON, TEXTES_FICHE_BON as T, TEXTES_DOUBLON_BON, adresseBon, affichage, bulleManque, commePiece, corpsGarderBon, corpsRejeterBon, morceauxFacture, origineDe, recuLe, voisinsBon,
} from './fiche-bon-logique.js';

const estInconnu = (e) => [e?.detail, e?.codeServeur].includes('bl_inconnu');

/** Monte la fiche dans `conteneur` ; rend la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). */
export function rendreFicheBon(conteneur, id) {
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | introuvable | pas-installe | ok
  let etatAcces = 'chargement';
  let fiche = null;
  let occupe = false;
  let edition = null; // { champ, valeur, choix }
  let erreurEdition = '';
  let erreurRejet = '';
  let listes = null;
  let zonePdf = null;
  let cheminPdf = null;
  let gauche = null;
  let numeroLecture = 0;

  const page = h('div', { class: 'page page-examiner page-bon', dataset: { module: 'achats', role: 'bon-fiche' } });
  conteneur.replaceChildren(page);

  const appeler = (nom, corps) => donnees.gesteBon(nom, corps);

  // ------------------------------------------------------------ lecture
  async function charger(silencieux = false) {
    const numero = ++numeroLecture;
    const perimee = () => !vivant || numero !== numeroLecture;
    const finir = (e) => { etat = e; dessiner(); };
    if (!silencieux) finir('chargement');
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return;
    etatAcces = acces;
    if (acces !== 'connecte') { finir('acces'); return; }
    let r;
    try { r = await donnees.lireFicheBon(id); } catch (e) {
      if (perimee()) return;
      if (listeAbsente(e)) { finir('pas-installe'); return; }
      if (estInconnu(e)) { finir('introuvable'); return; }
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; finir('acces'); return; }
      console.warn('Bon de livraison : fiche non lue', e?.code ?? e?.message);
      finir('erreur');
      return;
    }
    if (perimee()) return;
    if (!r?.champs) { finir('erreur'); return; }
    fiche = r;
    finir('ok');
  }

  // ------------------------------------------------------------ le doublon (les mêmes gestes que la facture, avec les mots et les portes du bon)
  const resume = (p) => [
    'N° ', p.numero || valeurManquante('Numéro non lu sur ce bon.', 'N°'),
    ' du ', p.date_facture ? dateFr(p.date_facture) : valeurManquante('Date non lue sur ce bon.', 'Date'),
    ', ', p.montant_ht === null ? valeurManquante('Montant non lu sur ce bon.', 'Montant HT') : `${affichage('montant_ht', p.montant_ht)} HT`,
  ];
  const vignette = (p, ordre) => toast('Bon rejeté', { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
    try { await appeler('annuler_rejet_bl', { bl_recu_id: p.id, ...(ordre ? { ordre_vu: ordre } : {}) }); } catch (e) {
      console.warn('Bon : annulation du rejet impossible', e?.code ?? e?.message);
      toast('Le rejet n’a pas pu être annulé. Ouvre le bon et réessaie.', { type: 'erreur', duree: 6000 });
      return;
    }
    toast('Remis en place');
    if (vivant) await charger(true);
  } } });
  let dernierRejet = null; // { piece, ordre } : ce que la porte vient de rejeter, pour « Annuler »
  const gestes = creerGestesDoublon({
    genre: {
      textes: TEXTES_DOUBLON_BON,
      comparer: false, // « Comparer les deux bons » demande de toucher à la coque des onglets : pas dans ce lot
      phraseRejeter: (p) => ['Rejeter le bon ', ...resume(p), ', comme doublon de l’autre bon ? '],
      phraseGarder: (p, autre) => ['Garder le bon ', ...resume(p), ' et rejeter l’autre (', ...resume(autre), ') comme doublon ? '],
      corpsRejeter: corpsRejeterBon,
      corpsGarder: corpsGarderBon,
    },
    d: () => (fiche ? { f: commePiece(fiche) } : null),
    occupe: () => occupe,
    poserOccupe: (v) => { occupe = v; },
    vivant: () => vivant,
    redessiner: () => dessiner(),
    relire: () => charger(true),
    donnees: () => ({ lireFacture: async (autreId) => {
      try { return commePiece(await donnees.lireFicheBon(autreId)); } catch (e) { if (estInconnu(e)) return null; throw e; }
    } }),
    ecrireRejet: async (corps) => {
      const r = await appeler('rejeter_bl', corps);
      dernierRejet = { id: corps.bl_recu_id, ordre: r?.ordre ?? null };
      return r;
    },
    suiteDuRejet: async (p) => { vignette(p, dernierRejet?.ordre); if (vivant) await charger(true); },
    apresGarder: (p, autre) => vignette(autre, dernierRejet?.ordre),
    lecteur: () => compteLecteur(),
  });

  async function annulerLeRejet() {
    if (occupe) return;
    occupe = true; erreurRejet = ''; dessiner();
    try { await appeler('annuler_rejet_bl', { bl_recu_id: fiche.bl_recu_id, ...(fiche.ordre_rejet ? { ordre_vu: Number(fiche.ordre_rejet) } : {}) }); } catch (e) {
      console.warn('Bon : annulation du rejet impossible', e?.code ?? e?.message);
      occupe = false; erreurRejet = messageErreurRejet(e, T.erreurGeste); dessiner();
      return;
    }
    await charger(true);
    occupe = false; dessiner();
  }

  // ------------------------------------------------------------ les corrections
  const valeurDepart = (champ) => {
    const v = fiche.champs[champ.cle];
    if (champ.saisie === 'montant') return v.valeur === null || v.valeur === undefined ? '' : String(v.valeur).replace('.', ',');
    if (champ.saisie === 'date') return String(v.valeur ?? '').slice(0, 10);
    if (champ.saisie === 'texte') return v.valeur ?? '';
    return v.id ?? '';
  };

  async function ouvrir(champ) {
    edition = { champ: champ.cle, valeur: valeurDepart(champ), neuf: true };
    erreurEdition = '';
    dessiner();
    if (!['fournisseur', 'agence', 'chantier'].includes(champ.saisie) || listes) return;
    try { listes = await lireListes(clientBase()); } catch (e) {
      console.warn('Bon : listes illisibles', e?.code ?? e?.message);
      erreurEdition = T.listesIllisibles;
    }
    if (vivant) dessiner();
  }
  const fermer = () => { edition = null; erreurEdition = ''; dessiner(); };

  /** Écrit une correction ou une remise ; la saisie reste ouverte avec la phrase de la porte si elle refuse. */
  async function ecrire(champ, { valeur = null, remettre = false } = {}) {
    if (occupe) return;
    occupe = true; erreurEdition = ''; dessiner();
    const vu = champ.cle === 'numero' ? fiche.ordre_numero : fiche.ordre_vu;
    const commun = { bl_recu_id: fiche.bl_recu_id, ...(vu ? { ordre_vu: Number(vu) } : {}), ...(remettre ? { remettre: true } : {}) };
    try {
      if (champ.cle === 'numero') await appeler('corriger_numero_bl', { ...commun, ...(remettre ? {} : { numero: valeur }) });
      else await appeler('corriger_bon', { ...commun, champ: champ.cle, ...(remettre ? {} : { valeur }) });
    } catch (e) {
      console.warn('Bon : correction refusée', e?.code ?? e?.message);
      occupe = false; erreurEdition = e instanceof Error && e.message ? e.message : T.erreurGeste; dessiner();
      return;
    }
    edition = null;
    await charger(true);
    occupe = false;
    if (vivant) dessiner();
  }

  function enregistrer(champ) {
    let v = String(edition?.valeur ?? '').trim();
    if (champ.saisie === 'montant') {
      const m = lireMontant(v);
      if (m.nombre === undefined || m.nombre < 0) { erreurEdition = T.montantIllisible; dessiner(); return undefined; }
      v = String(m.nombre);
    }
    if (!v) { erreurEdition = T.rien; dessiner(); return undefined; }
    return ecrire(champ, { valeur: v });
  }

  function entree(champ) {
    const commun = { class: 'champ corr-saisie', 'aria-label': champ.libelle, disabled: occupe, dataset: { saisie: champ.cle } };
    if (champ.saisie === 'texte' || champ.saisie === 'montant') {
      return h('input', { ...commun, type: 'text', inputmode: champ.saisie === 'montant' ? 'decimal' : null, maxlength: '80', value: edition.valeur, oninput: (e) => { edition.valeur = e.target.value; } });
    }
    if (champ.saisie === 'date') return h('input', { ...commun, type: 'date', value: edition.valeur, oninput: (e) => { edition.valeur = e.target.value; } });
    if (!listes) return h('p', { class: 'aide' }, erreurEdition ? '' : TEXTE_CHARGEMENT);
    if (champ.saisie === 'agence') {
      const fournisseurId = fiche.champs.fournisseur_id.id;
      if (!fournisseurId) return h('p', { class: 'aide' }, T.choisirDAbord);
      const s = h('select', { ...commun, onchange: (e) => { edition.valeur = e.target.value; } }, h('option', { value: '' }, 'Choisis l’agence'),
        agencesDuFournisseur(listes.agences, fournisseurId).map((a) => h('option', { value: a.id }, nomAgence(a))));
      s.value = edition.valeur;
      return s;
    }
    const options = champ.saisie === 'fournisseur' ? listes.fournisseurs : null;
    const choisi = champ.saisie === 'fournisseur'
      ? listes.fournisseurs.find((o) => String(o.id) === String(edition.valeur)) ?? null
      : (edition.valeur && String(edition.valeur) === String(fiche.champs.chantier_id.id) ? { id: edition.valeur, libelle: fiche.champs.chantier_id.valeur ?? '' } : null);
    return champIntelligent({
      etiquette: champ.libelle, placeholder: champ.saisie === 'fournisseur' ? 'Chercher un fournisseur' : 'Chercher un chantier', ouvrirAuFocus: true, valeur: choisi,
      fournir: (s) => (options ? resultats(options, s) : chantiersProposes(listes.chantiers, s)), messageVide: () => 'Aucun résultat',
      surChoix: (el) => { edition.valeur = el?.id ?? ''; },
    }).element;
  }

  function caseChamp(champ) {
    const c = fiche.champs[champ.cle];
    const montre = affichage(champ.cle, c.valeur);
    const raison = compteLecteur() ? T.lecteur : fiche.rejet ? T.rejeteNonModifiable : null;
    if (edition?.champ === champ.cle) {
      const o = origineDe(fiche, champ.cle);
      return h('div', { class: 'champ-lu en-saisie', dataset: { champ: champ.cle }, onkeydown: (e) => gererTouches(e, { enregistrer: () => enregistrer(champ), annuler: fermer }) },
        h('span', { class: 'etiquette' }, champ.libelle), entree(champ),
        o ? h('span', { class: 'corr-suggestion', dataset: { role: 'suggestion', pour: champ.cle } }, morceauxValeurLue({
          intro: o.intro, lu: o.valeur ? h('b', {}, o.valeur) : valeurManquante(bulleManque(champ.cle, fiche.saisi_main), o.intro),
          remettre: o.remettre ? { onclick: () => ecrire(champ, { remettre: true }) } : null,
        })) : null,
        erreurEdition ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'correction' } }, erreurEdition) : null,
        h('div', { class: 'corr-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe, dataset: { action: 'enregistrer-correction' }, onclick: () => enregistrer(champ) }, 'Enregistrer'),
          h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', disabled: occupe, dataset: { action: 'annuler-correction' }, onclick: fermer }, 'Annuler')));
    }
    return h('div', { class: 'champ-lu', dataset: { champ: champ.cle } }, h('span', { class: 'etiquette' }, champ.libelle),
      h('span', { class: 'corr-valeur' }, h('span', { class: 'valeur-lue' }, ouManque(montre || null, bulleManque(champ.cle, fiche.saisi_main), champ.libelle)),
        raison ? crayonGrise(raison, champ.libelle, { champ: champ.cle }) : boutonCrayon(champ.libelle, () => ouvrir(champ), { champ: champ.cle }, { occupe })));
  }

  // ------------------------------------------------------------ dessin
  function alerteDoublon() {
    const d = fiche.doublon;
    if (!d || fiche.rejet) return null;
    return h('div', { class: 'corr-attention', role: 'status', dataset: { role: 'alerte-doublon' } },
      h('p', {}, icone('triangle-alert', { taille: 16 }), h('span', {}, h('b', {}, 'Attention : '), T.alerteDoublon, ' ',
        h('a', { href: lien(adresseBon(d.autre_id)), dataset: { role: 'autre-bon' } }, T.autreBon))),
      gestes.rangee(d.autre_id));
  }

  function bandeauRejete() {
    if (!fiche.rejet) return null;
    const b = bandeauRejet({}, { motif_type: fiche.rejet.motif, original_id: fiche.rejet.original_id, original_numero: fiche.rejet.original_numero, rejetee_par: fiche.rejet.par, rejetee_le: fiche.rejet.le });
    const { suite } = titreBandeauRejet(b, dateFr);
    const raison = compteLecteur() ? T.lecteur : null;
    return h('section', { class: 'carte-section bandeau-rejet', dataset: { role: 'bandeau-rejet' } },
      h('p', { class: 'bandeau-rejet-titre', dataset: { role: 'rejet-titre' } }, icone('x', { taille: 16 }), h('b', {}, b.motif ? `${T.rejete} : ${b.motif}` : T.rejete), suite),
      b.original ? h('p', { dataset: { role: 'rejet-original' } }, `${T.original} `,
        h('a', { href: lien(adresseBon(b.original.id)), dataset: { action: 'ouvrir-original' } }, b.original.numero ? `bon ${b.original.numero}` : 'bon sans numéro', ' ', icone('external-link', { taille: 14 }))) : null,
      h('p', { dataset: { role: 'rejet-explication' } }, `${T.explication} `, b.phrase ?? valeurManquante(T.sansExplication, 'Explication')),
      erreurRejet ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'rejet' } }, erreurRejet) : null,
      h('div', { class: 'actions-decision' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe || Boolean(raison), dataset: { action: 'annuler-rejet' }, onclick: annulerLeRejet }, icone('rotate-ccw', { taille: 16 }), T.annulerRejet),
        raison ? iconeInfo(raison, T.annulerRejet) : null));
  }

  function carteFactures() {
    const liees = fiche.factures.filter((f) => f.sens === 'lie');
    const proposees = fiche.factures.filter((f) => f.sens === 'propose');
    const ligne = (f, avant) => {
      const m = morceauxFacture(f);
      return h('p', { dataset: { facture: f.facture_id, sens: f.sens } }, avant, 'Facture N° ', m.numero || valeurManquante('Numéro non lu sur cette facture', 'N°'),
        ' du ', m.date || valeurManquante('Date non lue sur cette facture', 'Date'), ' · ', m.ht ? `${m.ht} HT` : valeurManquante('Montant non lu sur cette facture', 'Total HT'),
        ' · ', h('a', { href: lien(adresseFacture(f.facture_id)), dataset: { action: 'ouvrir-facture' } }, T.ouvrirFacture));
    };
    let corps;
    if (fiche.rejet || !fiche.factures.length) corps = h('p', { class: 'aide', dataset: { etat: 'sans-facture' } }, T.pasDeFacture);
    else if (liees.length) corps = liees.map((f) => ligne(f, null));
    else corps = [h('p', { dataset: { etat: 'facture-proposee' } }, T.proposee), proposees.map((f) => ligne(f, null))];
    return h('section', { class: 'carte-section examiner-bloc', dataset: { bloc: 'facture' } }, h('h2', {}, T.saFacture), corps);
  }

  function panneau() {
    const d = fiche.doublon;
    return h('div', { class: 'examiner-panneau' },
      bandeauRejete(),
      // « Rejeter » en tête : un bon ne se rejette que comme doublon (la base refuse le reste) : montré seulement quand il est en double.
      d && !fiche.rejet ? h('div', { class: 'actions-decision' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe || compteLecteur(), dataset: { action: 'rejeter-bon' }, onclick: () => gestes.rejeter(d.autre_id) }, icone('x', { taille: 16 }), T.rejeter),
        compteLecteur() ? iconeInfo(T.lecteur, T.rejeter) : null) : null,
      h('section', { class: 'carte-section examiner-bloc', dataset: { bloc: 'champs' } }, h('h2', {}, T.leBon), alerteDoublon(),
        h('div', { class: 'champs-lus' }, CHAMPS_BON.map(caseChamp),
          h('div', { class: 'champ-lu', dataset: { champ: 'recu_le' } }, h('span', { class: 'etiquette' }, T.recuLe), h('span', { class: 'valeur-lue' }, ouManque(recuLe(fiche) || null, 'La date de réception n’est pas connue.', T.recuLe))))),
      carteFactures(),
      h('section', { class: 'carte-section examiner-bloc', dataset: { bloc: 'lignes' } }, h('h2', {}, T.lesLignes), h('p', { class: 'aide' }, T.aucuneLigne)));
  }

  function colonneGauche() {
    const chemin = fiche.fichier_path ?? null;
    if (gauche && cheminPdf === chemin) return gauche;
    zonePdf?.arreter(); zonePdf = null; cheminPdf = chemin;
    const lienPdf = (c) => clientBase().lienPdf(DOSSIER_PDF, c);
    const message = (titre, phrase, bouton = null) => h('div', { class: 'bon-sans-scan', dataset: { role: 'sans-scan' } }, h('p', {}, h('strong', {}, titre)), phrase ? h('p', { class: 'aide' }, phrase) : null, bouton);
    let contenu;
    if (!chemin) contenu = message(T.pasDeScan, fiche.saisi_main ? T.saisiMain : T.sansFichier);
    else if (!blAffichable(fiche)) {
      contenu = message(MOTS_BL.nAffichePas, '', h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'telecharger-bon' }, onclick: async () => {
        try { h('a', { href: await lienPdf(chemin), target: '_blank', rel: 'noopener', download: fiche.nom_fichier || 'bon-de-livraison' }).click(); } catch { toast(MOTS_BL.blIllisible, { type: 'erreur' }); }
      } }, MOTS_BL.telecharger));
    } else {
      zonePdf = creerZonePdf({ chemin, lienPdf, pageEntiere: true, nom: { zone: 'Bon de livraison en PDF', page: 'du bon de livraison' } });
      contenu = zonePdf.element;
    }
    gauche = h('div', { class: 'examiner-pdf' }, contenu);
    return gauche;
  }

  let navigation = null;
  function entete() {
    const v = voisinsBon(id);
    navigation?.arreter(); navigation = null;
    if (v) {
      navigation = navigateurDocuments({
        position: v.position, total: v.total,
        precedent: v.precedentId ? () => naviguer(adresseBon(v.precedentId)) : undefined,
        suivant: v.suivantId ? () => naviguer(adresseBon(v.suivantId)) : undefined,
      }, { enCours: () => occupe || edition !== null });
    }
    const retour = h('a', { class: 'bouton-icone retour-liste', href: lien('achatsfactures/bons'), 'aria-label': T.retour, dataset: { action: 'retour-liste' } }, icone('chevron-left', { taille: 18 }));
    const fournisseur = fiche?.champs.fournisseur_id.valeur;
    const numero = fiche?.champs.numero.valeur;
    return enteteListe({ titre: h('h1', {}, fournisseur || T.titreSansFournisseur), retour, actions: navigation ? [navigation.element] : [],
      compteur: fiche ? h('span', { class: 'compteur-liste', dataset: { role: 'bon-numero' } }, numero ? `N° ${numero}` : '') : null });
  }

  const part = () => { try { const n = Number(localStorage.getItem(CLE_STOCKAGE)); return n >= 30 && n <= 75 ? n : PART_DEFAUT; } catch { return PART_DEFAUT; } };

  function dessiner() {
    if (!vivant) return;
    if (etat !== 'ok') {
      const enPanne = (message, e) => { const c = carteErreur(null, message, () => charger()); c.dataset.etat = e; return c; };
      const corps = etat === 'chargement' ? chargement({ texte: etatAcces === 'chargement' ? TEXTE_CHARGEMENT : T.chargement })
        : etat === 'acces' ? enPanne(texteAcces(etatAcces), 'acces')
          : etat === 'erreur' ? enPanne(T.erreur, 'erreur')
            : etatVide(etat === 'pas-installe' ? T.pasInstalle : T.introuvable, { etat });
      const retour = h('a', { class: 'bouton-icone retour-liste', href: lien('achatsfactures/bons'), 'aria-label': T.retour, dataset: { action: 'retour-liste' } }, icone('chevron-left', { taille: 18 }));
      remplir(page, enteteListe({ titre: T.titreSansFournisseur, retour }), corps);
      gauche = null; zonePdf?.arreter(); zonePdf = null; cheminPdf = null;
      return;
    }
    const tete = entete();
    const pdf = colonneGauche();
    const grille = page.querySelector(':scope > .examiner');
    if (grille && pdf.parentElement === grille) {
      // Le scan reste en place (page, zoom) : seuls l'en-tête et la colonne de droite sont redessinés.
      page.querySelector(':scope > .page-tete').replaceWith(tete);
      grille.querySelector(':scope > .examiner-panneau').replaceWith(panneau());
    } else {
      remplir(page, tete, h('div', { class: 'examiner', style: { '--part-facture': `${part()}%` } }, pdf, h('div', { class: 'examiner-separateur separateur-fixe', 'aria-hidden': 'true' }), panneau()));
    }
    if (edition?.neuf) { edition.neuf = !listes && !['numero', 'date_bon', 'montant_ht'].includes(edition.champ); page.querySelector('.en-saisie input, .en-saisie select')?.focus(); }
  }

  void charger();
  return () => { vivant = false; zonePdf?.arreter(); navigation?.arreter(); gestes.arreter(); };
}
