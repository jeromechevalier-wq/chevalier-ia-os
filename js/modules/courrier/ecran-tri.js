// Écran « Courrier » : le TRI d'une pièce (PR 8, spec §5.2, dessins v7-3, v7-4 et v7-5). C'est le gabarit « document → étiquettes » de la PR G branché sur le lecteur d'e-mail.
// Une seule pièce est montrée (celle de la ligne cliquée), affichée en entier sous les deux cadres (visionneuse.js) ; cliquer le nom d'une autre pièce du même e-mail ouvre son tri. « Valider » écrit le tri de CETTE pièce par la porte `courrier_trier` (le serveur choisit le rangement et le dit) ;
// l'écran ne décide rien : il affiche le texte et le lien rendus par Achats, ou « Rangé dans Sans suite ». Rien n'est écrit sans « Valider ».
import { h, remplir, vider, valeurManquante, iconeInfo } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { annoncerCompteur } from '../../os/badges.js';
import { verifierAcces } from '../../os/acces-base.js';
import { moduleRetireAuCompte } from '../../os/comptes-maison.js';
import { moduleDeLaRoute } from '../../os/maison-modules.js';
import { monterDocumentEtiquettes } from '../achatscommun/document-etiquettes.js';
import {
  TEXTES, ROUTE_TRI, ROUTE_LISTE, CLE_COMPTEUR_COURRIER, etiquettesActives, etiquettesPourPiece, texteCorrigerBloque, rangementDePiece, resultatDeReponse, actionSuivante,
  messageValidation, navigationCourrier, navigationApresTri, lignesDetail, pieceDeLigne, mentionPiece, regleDeProposition, motifAEnvoyer, MOTIF_MAX, TEXTES_MOTIF,
} from './logique.js';
import { lireEtat, journaliserEvenement } from './etat.js';
import { lecteurEmail, nomDePiece } from './lecteur.js';
import { zonePiece } from './visionneuse.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';

/** « (pièce 2 sur 2 de cet e-mail) » sous le nom de la pièce, dans le cadre de droite (dessin v7-4) ; rien pour un e-mail d'une seule pièce. */
function mentionDe(piece, pieces) {
  const m = mentionPiece(piece, pieces);
  return m ? h('p', { class: 'courrier-mention-piece', dataset: { role: 'mention-piece' } }, m) : null;
}
const versTri = (id) => naviguer(`${ROUTE_TRI}/${encodeURIComponent(id)}`);
/** Le lien rendu par Achats devient une adresse de l'application (préfixe d'espace compris) ; le gabarit ajoute lui-même la flèche. */
// Lien de rangement (« Voir la facture → ») : jamais vers un module retiré au compte ; Achats réservés au titulaire (`modules_jerome_seul`, 16/12/2026) = le texte « Rangé dans les Achats » reste, sans lien.
const lienVisible = (route) => !moduleRetireAuCompte(moduleDeLaRoute(route));
const lienResultat = (l) => (l && lienVisible(l.route) ? { libelle: l.libelle, href: lien(l.route) } : null);

/** La zone « Détail » (④) : repliée (HTML natif, sans script), des lignes de texte ; jamais le corps de l'e-mail. */
function zoneDetail(lignes) {
  const puce = (t) => h('li', {}, typeof t === 'string' ? t : (t.texte ? [t.texte, ' ', iconeInfo(t.manque, 'Règle')] : [t.avant, valeurManquante(t.manque, 'Règle')]));
  const liste = h('ul', { class: 'courrier-detail-liste' }, lignes.map(puce));
  const element = h('details', { class: 'courrier-detail', dataset: { role: 'detail' } }, h('summary', {}, TEXTES.detail), liste);
  return { element, mettreAJour: (nouvelles) => remplir(liste, nouvelles.map(puce)) };
}

/**
 * Monte l'écran de tri de la pièce `pieceId`. `donnees` (donnees.js), `modulesActifs` (étiquettes actives) et `carte` (étiquette → modules à allumer, lue dans le registre),
 * `verifier` (accès à la base), `annoncer` (compteur du menu), `maintenant` (tests). Rend la fonction d'arrêt.
 */
export function rendreTri(conteneur, pieceId, { donnees, modulesActifs = null, carte = {}, verifier = verifierAcces, annoncer = annoncerCompteur, maintenant = () => new Date() }) {
  const page = h('div', { class: 'page page-courrier page-courrier-tri', dataset: { module: 'courrier', ecran: 'tri' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let gabarit = null;
  let apercu = null; // la pièce jointe sous les deux cadres
  const demonter = () => { gabarit?.detruire(); gabarit = null; apercu?.arreter(); apercu = null; };

  async function charger({ forcer = false, messageInitial = null } = {}) {
    const n = ++numero;
    demonter();
    remplir(page, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (etat !== 'connecte') { const z = h('div', {}); remplir(page, z); dessinerAcces(z, etat, (f) => charger({ forcer: f })); return; }
    let piece; let liste; let etiquettes; let boites; let regles;
    try {
      etiquettes = await donnees.lireEtiquettes();
      [piece, liste, boites, regles] = await Promise.all([donnees.lirePiece(pieceId, etiquettes), donnees.lirePieces(etiquettes), donnees.lireBoites().catch(() => []), donnees.lireRegles().catch(() => null)]);
    } catch (e) {
      if (!vivant || n !== numero) return;
      console.warn('Courrier : lecture impossible', e?.message ?? e);
      remplir(page, zoneErreur(TEXTES.erreurChargement, () => charger(), TEXTES.reessayer));
      return;
    }
    if (!vivant || n !== numero) return;
    if (!piece) { remplir(page, zoneErreur(TEXTES.erreurChargement, () => charger(), TEXTES.reessayer)); return; }
    monter(piece, liste.pieces, etiquettes, boites, regles, messageInitial);
  }

  function monter(piece, pieces, etiquettes, boites, regles, messageInitial) {
    const actives = etiquettesActives(etiquettes, modulesActifs, carte);
    const possibles = etiquettesPourPiece(actives, piece.ligne);
    const menu = possibles.map((e) => ({ id: e.code, libelle: e.libelle }));
    // Le motif ne s'écrit que pour une étiquette qui reste dans le Courrier (« Sans suite »), jamais d'après son code.
    const resteAuCourrier = (code) => etiquettes.find((e) => e.code === code)?.module === 'courrier';
    const avecMotif = piece.motifPossible ? possibles.filter((e) => resteAuCourrier(e.code)).map((e) => e.code) : [];
    const libelleDe = (code) => etiquettes.find((e) => e.code === code)?.libelle ?? code;
    const adresseReception = boites.find((b) => b.boite_id && b.boite_id === piece.boiteId)?.adresse ?? null;
    const { recherche, tri } = lireEtat();
    const nav = navigationCourrier(pieces, piece.id, { recherche, tri });
    let navCourante = nav ? { ...nav, precedentId: nav.position > 1 ? nav.ids[nav.position - 2] : null, suivantId: nav.position < nav.total ? nav.ids[nav.position] : null } : null;
    const objetNavigation = () => (navCourante ? {
      position: navCourante.position, total: navCourante.total, precedentPossible: Boolean(navCourante.precedentId), suivantPossible: Boolean(navCourante.suivantId),
      precedent: () => navCourante.precedentId && versTri(navCourante.precedentId), suivant: () => navCourante.suivantId && versTri(navCourante.suivantId),
    } : null);
    const detail = zoneDetail(lignesDetail(piece, etiquettes, regles));
    const regle = regleDeProposition(piece.regleNumero, regles);
    const ouvrirLien = (chemin) => donnees.lienPiece(chemin);
    let triVu = piece.triId; // le tri que l'écran a sous les yeux : mis à jour dès que la porte répond (un second « Valider » porte le tri du premier)
    const rang = rangementDePiece(piece);
    const bloque = texteCorrigerBloque(piece);

    /** Après un tri réussi : le menu, le navigateur et le détail suivent (rien n'est relu ni affiché de plus). */
    function apresTri(etiquette, reponse) {
      donnees.compterAValider().then((n) => annoncer(CLE_COMPTEUR_COURRIER, n), () => {});
      if (navCourante) {
        const suite = navigationApresTri(navCourante, piece.id);
        navCourante = suite;
        gabarit?.actualiserNavigation(objetNavigation());
      }
      const synth = pieceDeLigne({ ...piece.ligne, tri_id: reponse?.tri_id ?? piece.triId ?? 'tri', tri_etiquette: etiquette, tri_le: maintenant().toISOString(), tri_par: null,
        tri_juste: typeof reponse?.juste === 'boolean' ? reponse.juste : null, tri_etiquette_proposee: piece.ligne.proposition ?? null, tri_motif: reponse?.motif ?? null, rangement_erreur: null }, etiquettes);
      detail.mettreAJour(lignesDetail(synth, etiquettes, regles));
      // La pastille du haut suit : « Rangé dans … » (texte court rendu par Achats, sinon « Rangé dans <étiquette> »).
      gabarit?.actualiserEtat({ libelle: reponse?.rangement?.texte_court ?? `Rangé dans ${libelleDe(etiquette)}`, classe: 'badge-succes' });
    }
    /** La seconde action de lecture : une seule, sans attendre sa fin, rien ne s'affiche (succès ou échec : critère 8.26). */
    function lancerSuite(reponse) {
      const suite = actionSuivante(reponse);
      if (!suite) return;
      Promise.resolve().then(() => donnees.lancerAction(suite.nom, suite.corps)).catch((e) => console.warn('Lecture de la facture : lancement en échec', e?.message ?? e));
    }
    /** Un refus ou un rangement en échec : l'écran se recharge à l'état réel (la pièce est peut-être triée par quelqu'un d'autre, ou son rangement a échoué). */
    function rechargerPlusTard(message = null) { Promise.resolve().then(() => { if (vivant) charger({ messageInitial: message }); }); }
    function erreurDe(e) {
      const message = messageValidation(e);
      if (e?.codeServeur === 'deja_trie' || message === TEXTES.dejaTriee) rechargerPlusTard(message);
      return Object.assign(new Error(message), { affichee: true });
    }

    async function valider(etiquette, saisie) {
      const motif = resteAuCourrier(etiquette) ? motifAEnvoyer(saisie) : null;
      let reponse;
      try { reponse = await donnees.trierPiece(piece.id, etiquette, triVu, motif); } catch (e) { throw erreurDe(e); }
      triVu = reponse?.tri_id ?? triVu;
      let resultat;
      try { resultat = resultatDeReponse(reponse, { etiquette, libelleEtiquette: libelleDe(etiquette) }); } catch (e) {
        if (e.rangementEchoue) { donnees.compterAValider().then((n) => annoncer(CLE_COMPTEUR_COURRIER, n), () => {}); rechargerPlusTard(null); }
        throw e;
      }
      apresTri(etiquette, reponse);
      lancerSuite(reponse);
      return { texte: resultat.texte, lien: lienResultat(resultat.lien), bloquerCorriger: resultat.bloquerCorriger };
    }
    async function reessayer() {
      let reponse;
      try { reponse = await donnees.reessayerRangement(triVu); } catch (e) { throw erreurDe(e); }
      let resultat;
      try { resultat = resultatDeReponse({ rangement: reponse?.rangement }, { etiquette: piece.triEtiquette, libelleEtiquette: libelleDe(piece.triEtiquette) }); } catch (e) {
        if (e.rangementEchoue) rechargerPlusTard(null);
        throw e;
      }
      apresTri(piece.triEtiquette, { tri_id: triVu, juste: piece.ligne.tri_juste, rangement: reponse?.rangement });
      lancerSuite({ rangement: reponse.rangement });
      return { texte: resultat.texte, lien: lienResultat(resultat.lien), bloquerCorriger: resultat.bloquerCorriger };
    }

    gabarit = monterDocumentEtiquettes(page, {
      titre: piece.objet ?? TEXTES.sansObjet,
      etat: piece.aValider ? { libelle: TEXTES.etatAValider, classe: 'badge-attention' } : { libelle: piece.etatTexte, classe: 'badge-succes' },
      retour: { href: lien(ROUTE_LISTE), libelle: TEXTES.retour },
      nomDocument: h('div', { class: 'courrier-nom-document' }, nomDePiece(piece, ouvrirLien), mentionDe(piece, pieces),
        piece.automatique ? h('small', { class: 'courrier-classe-auto', dataset: { role: 'classe-auto' } }, TEXTES.classeAuto) : null,
        piece.expediteurInconnu ? h('small', { class: 'courrier-classe-auto', dataset: { role: 'expediteur-inconnu' } }, TEXTES.expediteurInconnu) : null),
      lecteur: () => lecteurEmail({ piece, soeurs: pieces, adresseReception, ouvrirLien, afficherPiece: versTri }),
      texteErreur: TEXTES.erreurChargement,
      proposition: piece.propositionCode
        ? { etiquette: piece.propositionCode, libelle: piece.propositionLibelle, ...(regle.mots ? { raison: `d’après la règle : ${regle.mots}` } : { raisonManquante: { avant: 'd’après la règle : ', pourquoi: regle.manque, texte: regle.texte } }) }
        : { etiquette: null, raison: TEXTES.pasDeProposition2 },
      etiquettes: menu,
      rangement: rang ? { ...rang, lien: lienResultat(rang.lien) } : null,
      echecRangement: piece.rangementErreur ? { texte: TEXTES.rangementEchec(piece.rangementErreur, piece.triEtiquette) } : null,
      reessayer: piece.rangementErreur ? reessayer : undefined,
      corrigerBloque: bloque ? { texte: bloque } : null,
      messageInitial,
      detail: detail.element,
      valider,
      ...(avecMotif.length ? { champLibre: { etiquettes: avecMotif, ...TEXTES_MOTIF, longueurMax: MOTIF_MAX } } : {}),
      navigation: objetNavigation(),
      journaliser: journaliserEvenement,
    });
    apercu = zonePiece({ piece, pieces, ouvrirLien });
    if (apercu) page.append(apercu.element);
  }

  charger();
  return () => { vivant = false; numero += 1; demonter(); };
}
