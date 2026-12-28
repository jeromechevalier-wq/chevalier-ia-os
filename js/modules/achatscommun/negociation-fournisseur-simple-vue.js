// Code partagé des modules Achats (N2, 24/12/2026, spec « liste à onglets » validée) : l'AFFICHAGE du corps du cadre « Négociations chez ce fournisseur » : la ligne du haut (compteur, « Contacter le
// fournisseur »), quatre onglets (À décider, En cours, Terminées, Historique) avec un tableau chacun, la fiche d'un article en volet, et les fenêtres « Contacter » (« À : »,
// message à copier, factures, puis « Pour toi seulement » et les contacts repliés) et « Noter un appel » (une note, un prix par article). Plus de ronds, de bandeau ni de tiroirs. « Avoir demandé » et « Enjeu par an (estimation) » viennent des carnets de la base
// E5 (27/12/2026) : quand la boîte d'envoi de l'espace est branchée, la brique e-mail du socle (js/os/email-brique.js, chargée à la demande) est posée DANS la fenêtre « Contacter », sous les cases :
// « Envoyer » part de la boîte de l'entreprise et note le contact ; pas branchée ou en panne : la fenêtre d'avant, avec « Copier », et un « Envoyer » qui dit pourquoi l'e-mail ne peut pas partir. Les mots et les règles pures : negociation-envoi-email.js.
// (negociation-carnets-ecran.js), la date et le prix de référence se règlent sous chaque article du message (reglage-reference.js). Aucun calcul : la date de relance vient de la porte (`a_relancer_le`),
// les chiffres de la base, les mots de negociation-fournisseur-simple.js ; la partie pure des onglets est dans negociation-onglets.js, le volet dans negociation-volet.js.
// L'état (brouillon de la note et des prix, panneau ouvert, bandeau « C'est noté ») vit ici, par fournisseur : le cadre peut se redessiner sans rien perdre ; un brouillon n'est effacé
// qu'après un enregistrement réussi. Une écriture grise ses boutons dès le clic et jusqu'à la réponse de la porte (un double clic n'envoie qu'UN appel).
import { h, valeurManquante, toast, confirmer, icone, iconeInfo, dialogue } from '../../os/ui.js';
import { lien, remplacerAdresse } from '../../os/router.js';
import { barreOnglets } from '../../os/onglets.js';
import { champRecherche, phraseListe } from '../crm/barre-liste.js';
import { MOTS_EFFACER, construirePhrase, flecheTri } from './vues-communes.js';
import { ONGLETS_NEGOCIATION, TEXTES_ONGLETS, ongletValide, ongletEtJaune, phraseCompteur, dansChoix, correspond, trierLignes, basculerTri } from './negociation-onglets.js';
import { ouvrirVolet, retenirFocus } from './negociation-volet.js';
import { evidenceDemandee, prendreContacter } from './negociation-evidence.js';
import { adresseNegociationsFournisseur } from './onglet-fournisseur-liens.js';
import { adresseArticleSeul } from './onglet-article-liens.js';
import { NEGOCIATION_TERMINEE } from './negociations.js';
import { jourParis } from './qui-quand.js';
import { TEXTES_TERMINEES } from './negociation-fournisseur.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { prixParUnite, libelleUniteAchat } from './unite-achat.js';
import { formater, nombre } from './formats-prix.js';
import { phraseNegociees } from './negociation-fournisseur.js';
import { texteContactGroupe, texteAppel } from './negociation-fournisseur-contact.js';
import { classerArticle, detailEcran } from './negociation-message.js';
import { TEXTES_FACTURES_CITEES, facturesCitees, libelleFacture, nomFichier } from './factures-citees.js';
import { telechargerBlob } from './telecharger-csv.js';
import { ligneContact } from './negociation-fournisseur-suivi.js';
import { modeleAvoirs } from './negociation-fournisseur-avoir.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { messageCarnets, quantiteDite } from './negociation-message-carnets.js';
import { reglageReference } from './reglage-reference.js';
import { compteLecteur } from './compte-lecteur.js';
import * as compteCourant from './compte-lecteur.js'; // E5 : `emailCompte` lu par l'espace de noms, pour qu'un module de rôle plus ancien (sans cette fonction) ne casse pas l'écran
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import {
  USAGE_HAUSSE, TEXTES_ENVOI, MAX_ARTICLES_ENVOI, objetHausse, nomAgence, agenceCommune, ordonnerContacts, destinataireDeDepart, suggestionsAdresses, adresseConnue, corpsGarderContact, cibleEnvoi,
  piecesDesFactures, envoiDe,
} from './negociation-envoi-email.js';
import { jourCourt } from './jour-court.js';
import { MOTS_COUT_HAUSSES } from './cout-hausses-mots.js';
import {
  TEXTES_CARNETS_ECRAN, texteMontant, texteEnjeu, avoirDe, enjeuDe, enjeuADecider, totauxEnCours, totauxADecider, chiffresCarte, bulleTotal, achatsComptes, aUnCarnet, facturesDuCarnet, montantsChanges, raisonLecture,
} from './negociation-carnets-ecran.js';
import { prixEnvoye } from './qui-quand.js';
import { noteSuiviVisible, numeroFacture } from './a-negocier.js';
import { fenetreOuvrirNegociation, messageOuverture, CODES_ECRAN_PERIME } from './fenetre-ouvrir-negociation.js';
import {
  TEXTES_SIMPLE, modeleContacts, lienTel, lienMail, corpsAjoutContact, champsModifContact, lignesEnCours, lignesNouvellesHausses, nomsDesArticles, articlesDuMessage,
  avertissementsPrix, etatEnregistrer, corpsAppel, resumeAppel, historiqueParAppel, evenementsDeDecision, lirePrixSaisi,
} from './negociation-fournisseur-simple.js';
import {
  TEXTES_ECRAN, ligneChiffreCours, ligneChiffreAutres, etatArticle, pourcentHausse, textePourcent, resumerADecider,
  actionDuMoment, filArticle, scoreNegociation, libelleBouton, jjmm,
} from './negociation-fournisseur-ecran.js';

const bouton = (classe, action, contenu, onclick, plus = {}) => h('button', { type: 'button', class: `bouton ${classe} bouton-petit`, dataset: { action }, onclick, ...plus }, contenu);
const prixEuro = (n) => formater(n, 'prix');
/** Ce qui se lit encore après l'affichage du tableau : ni panne, ni vide. */
export const TEXTES_LECTURE = Object.freeze({
  montant: 'Lecture du montant…',
  gestes: 'Lecture des montants en cours : le bouton s’allume dans un instant.',
  depense: 'dépense en cours de lecture…',
});
/** « 25,00 € → 30,00 € / lot » : l'ancien prix sans unité, le nouveau avec ; un prix qui manque devient « – ⓘ » avec sa raison. */
function flechePrix({ ancien, nouveau, unite, bulleAncien = TEXTES_SIMPLE.bulleAncienInconnu, bulleNouveau = TEXTES_SIMPLE.bulleNouveauInconnu }) {
  return h('span', { dataset: { role: 'prix-fleche' } },
    ancien !== null && ancien !== undefined ? prixEuro(ancien) : valeurManquante(bulleAncien, 'Prix d’avant'),
    ' → ', nouveau !== null && nouveau !== undefined ? prixParUnite(nouveau, unite) : valeurManquante(bulleNouveau, 'Prix actuel'));
}

/**
 * Crée le corps du cadre d'UN fournisseur. `ctx` : { fournisseurId, gestes (ou null : lecture seule), vivant(), repeindre() (redessine le cadre sur place), recharger({silencieux}) (relit),
 * surGeste(), changer(t) (fenêtre « Changer le prix »), onglet (celui de l'adresse, ou null), aides: { faitsTerminee, celluleRaison, contenuBulle, estInformation } }.
 * Rend { rendre(r, { modele, lignes, terminees }) → { enfants, resume, rien, carte }, choisirOnglet(o), fermerTout() }.
 */
export function creerCorpsSimple(ctx) {
  const { fournisseurId, nomFournisseur: nomDonne = '', gestes, vivant, repeindre, recharger, surGeste, aides } = ctx;
  const brouillon = { notes: new Map(), prix: new Map() }; // gardé par fournisseur jusqu'à un enregistrement réussi ; une note PAR FENÊTRE (un article, ou « Noter un appel »), jamais reportée sur un autre article
  const lireNote = (cle, rangees) => { const n = brouillon.notes.get(cle); return n && n.ids.some((id) => rangees.some((x) => x.id === id)) ? n.texte : ''; };
  const ui = {
    onglet: ongletValide(ctx.onglet), defaut: null, // l'onglet de l'adresse (null : l'onglet par défaut, figé au premier dessin)
    recherche: '', choix: 'tout', tri: {}, // la liste de l'onglet : recherche, choix de « En cours », tri par onglet
    fenetres: {}, volet: null, preselection: null, // fenêtres « Contacter » / « Noter un appel » ouvertes, fiche d'article ouverte
    ajout: false, edition: null, saisie: { nom: '', telephone: '', email: '', principal: false }, saisieEdition: null, erreurContact: '', // la saisie d'un contact vit ici, à chaque frappe (ajout ET modification)
    replis: new Set(), // les blocs repliés de la fenêtre « Contacter » que la personne a ouverts (oubliés à la prochaine ouverture)
    message: null, // { cle, phase: 'preparation' | 'pret', texte, articles }
    copie: null, // { appelId, ids } : le bandeau « C'est noté » (avec « Annuler » seulement s'il y a un appelId)
    copieImpossible: false, resume: null, erreurAppel: '',
    boite: null, // E5 : la boîte d'envoi, lue à chaque ouverture de « Contacter » : { sorte: 'lecture' | 'branchee' | 'pas_branchee' | 'indisponible' | 'absente', … }
    envoye: null, // E5 : l'e-mail parti de cette fenêtre : { ids, a, partiLe, metier, remis }
    agencesFournisseur: null, // E5 : les agences du fournisseur, pour lier un contact à l'une d'elles (lues à l'ouverture ; null : pas lues)
    envoi: { appel: false, copie: false, annul: false, contact: false, hausse: new Set() },
    reglageEteint: null, // la base n'a pas la porte du réglage (156) : la phrase à dire, toutes les cases éteintes
    perime: null, // une référence enregistrée mais l'écran pas relu : la lecture affichée n'est plus bonne à copier
    filsOuverts: new Set(), // l'état des tiroirs vit ici : le cadre se redessine sans rien perdre
  };
  const reglages = new Map(); // décision → { cle, champs } : les cases « Date » et « Prix de référence », gardées d'un dessin à l'autre
  let rendu = null; // la dernière lecture dessinée (pour le message et le bouton « Enregistrer »)
  let vue = null; // ce que l'écran montre (articles, états, jaune) : lu par les tableaux, les fenêtres et le volet

  // ---------------------------------------------------------------- les écritures
  async function apres(message, { type = 'info', recompter = false } = {}) {
    if (message) toast(message, { type });
    surGeste?.({ recompter });
    if (!(await recharger({ silencieux: true })) && vivant()) toast('La liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' });
  }
  async function ecrire(cle, faire) {
    if (ui.envoi[cle]) return null;
    ui.envoi[cle] = true;
    if (cle !== 'appel') ui.resume = null; // toute autre écriture efface le résumé de l'appel d'avant
    repeindre();
    try { return await faire(); } finally { ui.envoi[cle] = false; if (vivant()) repeindre(); }
  }

  async function enregistrerAppel(rangees, nomFournisseur, cle) {
    const corps = corpsAppel({ fournisseurId, note: lireNote(cle, rangees), rangees, saisies: brouillon.prix });
    const rep = await ecrire('appel', async () => {
      ui.erreurAppel = '';
      try { return await gestes.noterAppel(corps); } catch (e) { ui.erreurAppel = e?.message || 'L’appel n’a pas pu être enregistré.'; return null; } // la phrase de la porte reste au-dessus du bouton ; note et prix restent remplis
    });
    if (!rep || !vivant()) return;
    brouillon.notes.delete(cle); for (const x of rangees) brouillon.prix.delete(x.id); // le prix tapé pour un autre article (hors de cette fenêtre) reste
    ui.copie = null; ui.copieImpossible = false; ui.erreurAppel = '';
    ui.resume = resumeAppel(rep, rangees, nomFournisseur);
    const ferme = (rep.articles ?? []).some((a) => a.ferme);
    ui.fenetres.noter?.fermer();
    if (ferme) montrerOnglet('terminees'); // on voit où la négociation est allée
    repeindre(); // tout de suite : le brouillon est vide, un second clic sur « Enregistrer » ne renvoie rien
    await apres(null, { recompter: ferme });
  }

  async function copierMessage() {
    const o = ui.message;
    const choisis = o ? o.articles.filter((a) => o.coches.has(a.id)) : [];
    if (!o || o.phase !== 'pret' || !choisis.length || ui.envoi.copie || raisonCopierEteint(o, rendu?.r)) return;
    try { await navigator.clipboard.writeText(o.texte); ui.copieImpossible = false; } catch { ui.copieImpossible = true; repeindre(); return; }
    await noterCopie(choisis.map((a) => a.id));
  }
  /** Le message est copié (ou la personne dit « je l'ai copié ») : les contacts sont notés par UN appel de la porte, qui rend l'appel_id de cet envoi. */
  async function noterCopie(ids) {
    if (ui.envoi.copie) return;
    const rep = await ecrire('copie', async () => {
      try { return await gestes.noterContactsGroupes({ decision_ids: ids }); } catch (e) { toast(e?.message || 'Le contact n’a pas pu être noté.', { type: 'erreur' }); return null; }
    });
    if (!rep || !vivant()) return;
    if (rep.appel_id) ui.copie = { appelId: rep.appel_id, ids };
    else if (!ui.copie) ui.copie = { appelId: null, ids }; // sans appel_id : on garde le bandeau d'avant (son « Annuler » ne disparaît pas)
    ui.copieImpossible = false;
    ui.resume = null;
    await apres(null);
  }
  async function annulerCopie() {
    const c = ui.copie;
    if (!c?.appelId) return;
    const rep = await ecrire('annul', async () => {
      try { return await gestes.annulerContactsGroupes({ decision_ids: c.ids, appel_id: c.appelId }); } catch (e) { toast(e?.message || 'L’annulation n’a pas pu être faite.', { type: 'erreur' }); return null; }
    });
    if (rep === null || !vivant()) return;
    ui.copie = null;
    await apres('Contact annulé.');
  }

  async function decider(x, decision) {
    if (!x.etat || ui.envoi.hausse.has(x.articleId)) return;
    ui.resume = null;
    ui.envoi.hausse.add(x.articleId);
    repeindre();
    const liberer = () => { ui.envoi.hausse.delete(x.articleId); if (vivant()) repeindre(); };
    try {
      const vu = { article_fournisseur_id: x.etat.article_fournisseur_id, date_prix_dernier: x.etat.date_dernier, prix_dernier: prixEnvoye(x.etat.prix_dernier) };
      if (decision === 'a_negocier') {
        const r = await fenetreOuvrirNegociation({ articleId: x.articleId, cible: vu, nom: x.reference ? `${x.nom} (réf. ${x.reference})` : x.nom, fournisseur: nomDonne || rendu?.r?.nom || '', terminee: x.terminee, suggerer: gestes.suggerer, ouvrir: gestes.ouvrir, vivant });
        if (r === null) { liberer(); return; }
        if (r.ok === false) throw r.erreur;
        if (r.ok) {
          ui.envoi.hausse.delete(x.articleId);
          await apres(messageOuverture(r.resultat), { recompter: true });
          return;
        }
        // Base pas encore à jour : le geste d'avant, sans fenêtre.
      }
      const corps = { ...vu, decision, ...(decision === 'acceptee' && x.etat.decision === 'a_negocier' && x.etat.decision_id ? { negociation_vue: x.etat.decision_id } : {}) };
      await gestes.deciderHausse(corps);
      ui.envoi.hausse.delete(x.articleId);
      await apres(decision === 'a_negocier' ? 'Négociation ouverte.' : 'Nouveau prix accepté.', { recompter: true });
    } catch (e) {
      ui.envoi.hausse.delete(x.articleId);
      toast(e?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
      if (vivant()) repeindre();
      if ((decision === 'a_negocier' && CODES_ECRAN_PERIME.includes(e?.code)) || e?.code === 'negociation_ouverte') await recharger({ silencieux: true }); // le prix a changé, ou une négociation a été ouverte : l'écran est relu
    }
  }

  // ---------------------------------------------------------------- E5 : l'e-mail envoyé depuis la fenêtre « Contacter »
  /** La boîte d'envoi de l'espace, lue à chaque ouverture de la fenêtre (une lecture, rien n'est écrit). Serveur sans cette porte : `absente`, la fenêtre d'avant sans un mot de plus. */
  async function lireBoite() {
    const jeton = { sorte: 'lecture' };
    ui.boite = jeton;
    let suite = { sorte: 'absente' };
    if (typeof gestes?.courrielEtat === 'function') {
      const [logique, brique, lu] = await Promise.allSettled([import('../../os/email-logique.js'), import('../../os/email-brique.js'), gestes.courrielEtat()]);
      const L = logique.status === 'fulfilled' ? logique.value : null;
      if (L && brique.status === 'fulfilled') {
        const pasBranchee = { sorte: 'pas_branchee', phrase: L.T.pasBranche, brancher: L.T.brancher };
        if (lu.status === 'fulfilled') {
          const e = L.lireEtat(lu.value);
          suite = !e.branche ? pasBranchee : e.restant !== null && e.restant <= 0 ? { sorte: 'pas_branchee', phrase: L.lireRefus('plafond').texte }
            : { sorte: 'branchee', reponse: lu.value, creer: brique.value.creerBriqueEmail };
        } else {
          const e = lu.reason;
          suite = e?.codeServeur === 'pas_branche' ? pasBranchee : e?.statut === 404 || e?.codeServeur === 'action_inconnue' ? { sorte: 'absente' } : { sorte: 'indisponible', phrase: TEXTES_ENVOI.indisponible };
        }
      }
    }
    if (ui.boite !== jeton) return;
    ui.boite = suite;
    if (vivant()) repeindre();
  }
  /** Les agences du fournisseur (pour le choix « Agence » d'un contact) : lues une fois par ouverture ; illisibles : pas de choix, rien d'autre ne change. */
  async function lireAgencesDuFournisseur() {
    if (typeof gestes?.lireAgencesFournisseur !== 'function' || rendu?.r?.contacts?.avecAgence !== true) return;
    try { ui.agencesFournisseur = await gestes.lireAgencesFournisseur(fournisseurId); } catch (e) { console.warn('Négociations : agences du fournisseur illisibles', e?.code ?? e?.message); ui.agencesFournisseur = []; }
    if (vivant()) repeindre();
  }
  /** L'agence de chaque facture citée par le message (une lecture pour tous les articles) : `o.agences` (Map), ou null si illisible : l'ordre des contacts d'avant. */
  async function lireAgences(o) {
    if (typeof gestes?.lireAgencesFactures !== 'function' || rendu?.r?.contacts?.avecAgence !== true) return;
    const ids = [...facturesDesArticles(o.articles), ...facturesDAvant(o.articles.filter((a) => !aUnCarnet(rendu?.r?.carnets, a.id)))].map((f) => f.factureId).filter((id, i, t) => id && t.indexOf(id) === i);
    if (!ids.length) return;
    try { o.agences = await gestes.lireAgencesFactures(ids); } catch (e) { console.warn('Négociations : agences des factures illisibles', e?.code ?? e?.message); o.agences = null; }
    if (vivant() && ui.message === o) repeindre();
  }
  /** L'agence commune des factures citées par les articles cochés (null : inconnue, ou plusieurs agences). */
  const agenceDesCoches = () => { const o = ui.message; return o?.phase === 'pret' && o.agences ? agenceCommune(facturesDesArticles(cochesDe(o)), o.agences) : null; };
  /** Les contacts dans l'ordre de la fenêtre : ceux de l'agence des factures citées, puis ceux du fournisseur sans agence, puis les autres agences ; agence inconnue : l'ordre d'avant. */
  const contactsOrdonnes = (contacts) => ordonnerContacts(contacts, agenceDesCoches()?.id ?? null);
  /** Un compte qui écrit (jamais un compte lecteur, jamais un cadre en lecture seule) : lui seul voit la brique, et lui seul fait lire la boîte d'envoi. */
  const peutEnvoyer = () => Boolean(vue?.ecriture) && !compteLecteur();
  /** Vrai quand la brique e-mail remplace « À : », la zone de texte, « Copier » et la liste des factures. */
  const avecBrique = () => peutEnvoyer() && ui.boite?.sorte === 'branchee' && ui.message?.phase === 'pret';
  /** Ce qui empêche « Envoyer » (dit sous le bouton) : aucune case, trop d'articles, le contact qui ne peut pas être noté, une référence en cours de saisie. */
  function empechementEnvoi(o) {
    const n = cochesDe(o).length;
    return n === 0 ? TEXTES_ENVOI.cocher : n > MAX_ARTICLES_ENVOI ? TEXTES_ENVOI.tropDArticles : rendu?.r?.journal?.appelDisponible !== true ? TEXTES_SIMPLE.pasDisponible : raisonCopierEteint(o, rendu?.r);
  }
  /** L'envoi de la brique est-il en cours ? Tant qu'il l'est, rien ne ferme la fenêtre « Contacter ». */
  const envoiEnCours = () => Boolean(ui.message?.brique?.brique.occupe());
  /** Les cases des articles ne bougent ni pendant une copie ou un envoi, ni après un e-mail parti. */
  const casesFigees = (o) => ui.envoi.copie || Boolean(ui.envoye) || Boolean(o.brique?.brique.occupe() || o.brique?.brique.resultat());
  /** Appelé par la brique dès le clic sur « Envoyer », puis à la fin : les cases, la croix et « Fermer » suivent sans redessiner la fenêtre. */
  function figerPendantEnvoi(o) {
    const f = ui.fenetres.contacter;
    if (!f || ui.message !== o) return;
    for (const c of f.zone.querySelectorAll('[data-role="case-article"]')) c.disabled = casesFigees(o);
    for (const b of f.boutonsFermer) b.disabled = envoiEnCours();
  }
  /** La brique e-mail de CETTE ouverture de la fenêtre : créée une fois, puis reposée à chaque dessin (ses champs gardent ce que la personne a tapé). */
  function creerBrique(o) {
    const contacts = () => contactsOrdonnes(modeleContacts(rendu?.r?.contacts).contacts);
    const options = {
      usage: USAGE_HAUSSE,
      aideAdresse: TEXTES_ENVOI.aideAdresse,
      surOccupe: () => figerPendantEnvoi(o),
      get cible() { return cibleEnvoi(fournisseurId, cochesDe(o).map((a) => a.id)); }, // lue au moment de l'envoi : les cases cochées à cet instant
      depart: () => { const m = messageDesCoches(o); return { a: destinataireDeDepart(contacts()), objet: objetHausse(m.total), message: o.retouche ? o.texte : m.texte }; },
      suggestions: () => suggestionsAdresses(contacts()),
      piecesProposees: () => (o.fichiers ? piecesDesFactures(facturesDesArticles(cochesDe(o)), {
        chemins: (id) => { const connue = cheminConnu(id); if (connue) return connue.chemin ?? null; if (o.fichiers.etat === 'lecture') return undefined; return o.fichiers.chemins.get(id) ?? null; },
        nom: (f) => libelleFacture(f), voir: (f, chemin) => voirFacture(chemin), telecharger: (f, chemin) => telechargerFacture(o, f, chemin),
      }) : []),
      empechement: () => empechementEnvoi(o),
      copier: async (valeurs) => {
        const raison = empechementEnvoi(o);
        if (raison) { toast(raison, { type: 'erreur' }); return; }
        o.texte = valeurs.message;
        await copierMessage();
      },
      proposerContact: (adresse) => {
        const r = rendu?.r;
        if (!r || adresseConnue(adresse, modeleContacts(r.contacts).contacts)) return null;
        const agence = r.contacts?.avecAgence === true ? agenceDesCoches() : null;
        return { nom: vue?.nom || nomDonne || null, agence: agence ? (agence.ville || agence.nom || null) : null, garder: async () => {
          // Base sans le lien contact → agence : le contact est gardé pour le fournisseur seul, sans erreur à l'écran.
          try { await gestes.ajouterContact(corpsGarderContact(fournisseurId, adresse, agence)); } catch (e) { if (!agence || e?.code !== 'pas_installe') throw e; await gestes.ajouterContact(corpsGarderContact(fournisseurId, adresse, null)); }
          void apres(null);
        } };
      },
      apresEnvoi: (resultat) => {
        ui.envoye = { ids: cochesDe(o).map((a) => a.id), a: resultat.a ?? [], partiLe: resultat.parti_le ?? null, metier: resultat.metier ?? 'aucun', remis: false };
        ui.copie = null; ui.copieImpossible = false; ui.resume = null;
        void apres(null); // la ligne passe à « Réponse attendue » : la liste est relue, la fenêtre reste ouverte
      },
      donnees: { etat: async () => ui.boite?.reponse, envoyer: (demande) => gestes.courrielEnvoyer(demande) },
      fermer: () => ui.fenetres.contacter?.fermer(),
    };
    const element = ui.boite.creer(options);
    element.querySelector('[data-champ="message-email"]')?.addEventListener('input', (ev) => { o.texte = ev.target.value; o.retouche = true; if (o.noteRetouche) o.noteRetouche.hidden = false; });
    return element;
  }
  /** La référence (`appel_id`) du contact noté par l'e-mail de cette fenêtre, retrouvée dans le journal relu ; introuvable : null (le dernier contact du jour est alors annulé). */
  function referenceEnvoi(e) {
    const r = rendu?.r;
    const trouve = (r?.journal?.evenements ?? []).find((ev) => ev?.type === 'contact' && e.ids.includes(ev.decision_id) && e.partiLe && envoiDe(r.envois, ev)?.partiLe === e.partiLe);
    return trouve?.appel_id ?? null;
  }
  /** « Remettre à "À contacter" » après un e-mail parti : une confirmation (l'e-mail ne se rattrape pas), puis le contact est annulé par la porte d'avant. */
  async function remettreAContacter() {
    const e = ui.envoye;
    if (!e || e.remis || ui.envoi.annul) return;
    if (!(await confirmer(TEXTES_ENVOI.remettreTitre, TEXTES_ENVOI.remettreTexte, { libelleOk: TEXTES_ENVOI.remettreOk }))) return;
    const reference = referenceEnvoi(e);
    const rep = await ecrire('annul', async () => {
      try { return await gestes.annulerContactsGroupes({ decision_ids: e.ids, ...(reference ? { appel_id: reference } : {}) }); } catch (err) { toast(err?.message || 'La ligne n’a pas pu être remise à « À contacter ».', { type: 'erreur' }); return null; }
    });
    if (rep === null || !vivant()) return;
    e.remis = true;
    await apres(null);
  }

  // ---------------------------------------------------------------- les contacts
  async function ecrireContact(faire, message) {
    if (ui.envoi.contact) return false;
    ui.envoi.contact = true; ui.erreurContact = ''; ui.resume = null;
    repeindre();
    try { await faire(); } catch (e) { ui.erreurContact = e?.message || 'Le contact n’a pas pu être enregistré.'; ui.envoi.contact = false; if (vivant()) repeindre(); return false; }
    ui.envoi.contact = false;
    await apres(message);
    return true;
  }
  /** Le formulaire d'un contact. `etat` : { nom, telephone, email, principal } (dans `ui`) : chaque frappe y est écrite, le formulaire peut se redessiner sans rien perdre ; sans contrôle du navigateur (la porte dit pourquoi elle refuse). */
  function formulaireContact({ etat, surEnregistrer, surAnnuler, avecPrincipal }) {
    const ligne = (cle, libelle, type = 'text') => {
      const c = h('input', { class: 'champ', type, 'aria-label': libelle, placeholder: libelle, dataset: { champ: `contact-${cle}` } });
      c.value = etat[cle] ?? '';
      c.addEventListener('input', () => { etat[cle] = c.value; });
      return c;
    };
    const nom = ligne('nom', 'Nom'), tel = ligne('telephone', 'Téléphone', 'tel'), mail = ligne('email', 'E-mail', 'email');
    const principal = avecPrincipal ? h('input', { type: 'checkbox', dataset: { champ: 'contact-principal' } }) : null;
    if (principal) { principal.checked = etat.principal === true; principal.addEventListener('change', () => { etat.principal = principal.checked; }); }
    // E5 : l'agence du contact (base avec le lien contact → agence, et au moins une agence connue) ; « Aucune agence » : un contact du fournisseur entier.
    const choix = rendu?.r?.contacts?.avecAgence === true ? [...(ui.agencesFournisseur ?? [])] : [];
    if (etat.etablissement_id && !choix.some((a) => a.id === etat.etablissement_id)) choix.push({ id: etat.etablissement_id, nom: etat.agenceNom ?? null, ville: etat.agenceVille ?? null }); // une agence qui n'est plus proposée reste lisible
    const agence = choix.length ? h('select', { class: 'champ', 'aria-label': TEXTES_ENVOI.agence, dataset: { champ: 'contact-agence' } },
      h('option', { value: '' }, TEXTES_ENVOI.sansAgence), choix.map((a) => h('option', { value: a.id }, nomAgence(a) || TEXTES_ENVOI.agence))) : null;
    if (agence) { agence.value = etat.etablissement_id ?? ''; agence.addEventListener('change', () => { etat.etablissement_id = agence.value; }); }
    const formulaire = h('form', { class: 'nf-contact-form', dataset: { role: 'contact-formulaire' }, onsubmit: (ev) => { ev.preventDefault(); void surEnregistrer({ nom: nom.value, telephone: tel.value, email: mail.value, principal: principal?.checked === true, ...(agence ? { etablissement_id: agence.value } : {}) }); } },
      nom, tel, mail, agence, principal ? h('label', { class: 'nf-sous' }, principal, ' ', TEXTES_SIMPLE.principal) : null,
      h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'contact-annuler', TEXTES_SIMPLE.annuler, surAnnuler, { disabled: ui.envoi.contact }),
        h('button', { type: 'submit', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'contact-enregistrer' }, disabled: ui.envoi.contact }, 'Enregistrer')));
    formulaire.noValidate = true; // C6 : la porte contrôle l'adresse et dit pourquoi, pas une bulle du navigateur
    return formulaire;
  }
  /** « À : » en tête de la fenêtre « Contacter » : le contact principal, sinon le premier de la liste (parcours hausse → message, 27/12/2026). Tous les gestes restent dans « Tous les contacts ». */
  function ligneDestinataire(m) {
    const agence = agenceDesCoches();
    const c = !m.lu ? null : agence ? contactsOrdonnes(m.contacts)[0] ?? null : m.contacts.find((x) => x.principal) ?? m.contacts[0];
    const morceaux = [];
    if (c) {
      if (c.principal) morceaux.push(h('span', { class: 'ct-pastille ct-pastille-acceptee' }, `★ ${TEXTES_SIMPLE.principal}`));
      morceaux.push(h('b', {}, c.nom ?? 'Sans nom'));
      if (c.email) morceaux.push(' · ', lienMail(c.email) ? h('a', { class: 'ct-lien', href: lienMail(c.email), dataset: { role: 'a-email' } }, c.email) : h('span', { dataset: { role: 'a-email' } }, c.email));
      if (c.telephone) morceaux.push(' · ', lienTel(c.telephone) ? h('a', { class: 'ct-lien', href: lienTel(c.telephone), dataset: { role: 'a-tel' } }, c.telephone) : h('span', { dataset: { role: 'a-tel' } }, c.telephone));
      if (!c.email) morceaux.push(' · ', valeurManquante('Pas d’adresse e-mail pour ce contact.', 'E-mail'));
    }
    return h('div', { class: 'nf-contact-ligne', dataset: { role: 'destinataire' } }, h('span', { class: 'nf-sous' }, 'À :'), c ? morceaux : valeurManquante(m.raison, 'Contacts'));
  }
  /** Un bloc replié de la fenêtre : il garde son état tant que la fenêtre est ouverte, même quand elle se redessine. */
  function repli(cle, titre, contenu) {
    const d = h('details', { class: 'nf-repli', open: ui.replis.has(cle), dataset: { role: `repli-${cle}` } }, h('summary', {}, titre), contenu);
    d.addEventListener('toggle', () => { if (d.open) ui.replis.add(cle); else ui.replis.delete(cle); });
    return d;
  }
  /** La fenêtre « Contacter », de haut en bas : à qui, le message et ses factures, puis le reste replié. Sans aucun contact : la liste (et son formulaire) reste en haut. */
  function contenuContacter(r, modele, enCours, rien, nom) {
    if (rien) return [blocContacts(r)];
    const m = modeleContacts(r.contacts);
    const illisible = r.contacts?.lecture === 'absente' ? TEXTES_SIMPLE.pasDisponible : TEXTES_SIMPLE.contactsIllisibles;
    const vide = m.lu && !m.contacts.length;
    const message = blocMessage(r, articlesDuMessage(enCours), nom); // d'abord : c'est lui qui prépare le message, donc qui sait si la brique e-mail est posée
    // E5 : avec la brique, « À » est dans la brique (adresses modifiables) ; les contacts et tous leurs gestes restent dans « Tous les contacts », même vide (pour en ajouter un).
    if (avecBrique()) return [message, repli('pour-toi', TEXTES_SIMPLE.pourToi, blocPourToi(r, modele, enCours, { sansTitre: true })), repli('contacts', 'Tous les contacts', blocContacts(r, { sansTitre: true }))];
    return [
      vide ? blocContacts(r) : ligneDestinataire({ ...m, raison: illisible }),
      message,
      repli('pour-toi', TEXTES_SIMPLE.pourToi, blocPourToi(r, modele, enCours, { sansTitre: true })),
      vide || !m.lu ? null : repli('contacts', 'Tous les contacts', blocContacts(r, { sansTitre: true })),
    ];
  }
  function blocContacts(r, { sansTitre = false } = {}) {
    const m = modeleContacts(r.contacts);
    const titre = sansTitre ? null : h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.contactsTitre);
    if (!m.lu) {
      const absente = r.contacts?.lecture === 'absente';
      return h('div', { class: 'nf-contacts', dataset: { role: 'contacts' } }, titre, h('p', { dataset: { role: 'contacts-illisibles' } }, valeurManquante(absente ? TEXTES_SIMPLE.pasDisponible : TEXTES_SIMPLE.contactsIllisibles, 'Contacts')));
    }
    const carte = (c) => {
      if (ui.edition === c.id) {
        return h('li', { class: 'nf-contact-ligne', dataset: { role: 'contact', contact: c.id } },
          formulaireContact({ etat: ui.saisieEdition, avecPrincipal: false, surAnnuler: () => { ui.edition = null; ui.saisieEdition = null; ui.erreurContact = ''; repeindre(); },
            surEnregistrer: async (s) => {
              const champs = champsModifContact(c, s);
              if (!champs) { ui.edition = null; ui.saisieEdition = null; repeindre(); return; }
              if (await ecrireContact(() => gestes.modifierContact({ id: c.id, champs }), 'Contact enregistré.')) { ui.edition = null; ui.saisieEdition = null; repeindre(); } // le formulaire se ferme dans la fenêtre
            } }));
      }
      const tel = c.telephone ? (lienTel(c.telephone) ? h('a', { class: 'ct-lien', href: lienTel(c.telephone), dataset: { role: 'contact-tel' } }, c.telephone) : h('span', { dataset: { role: 'contact-tel' } }, c.telephone)) : null;
      const mail = c.email ? (lienMail(c.email) ? h('a', { class: 'ct-lien', href: lienMail(c.email), dataset: { role: 'contact-email' } }, c.email) : h('span', { dataset: { role: 'contact-email' } }, c.email)) : null;
      return h('li', { class: 'nf-contact-ligne', dataset: { role: 'contact', contact: c.id } },
        c.principal ? h('span', { class: 'ct-pastille ct-pastille-acceptee', dataset: { role: 'contact-principal' } }, `★ ${TEXTES_SIMPLE.principal}`) : null,
        h('b', {}, c.nom ?? 'Sans nom'),
        c.etablissement_id && nomAgence({ nom: c.agenceNom, ville: c.agenceVille }) ? h('span', { class: 'nf-sous', dataset: { role: 'contact-agence' } }, nomAgence({ nom: c.agenceNom, ville: c.agenceVille })) : null,
        tel ? [' · ', tel] : null, mail ? [' · ', mail] : null,
        mail ? [' ', h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-copier-email' }, onclick: async () => { try { await navigator.clipboard.writeText(c.email); toast('Adresse copiée.'); } catch { toast(TEXTES_SIMPLE.copieImpossible, { type: 'erreur' }); } } }, TEXTES_SIMPLE.copierEmail)] : null,
        gestes && !compteLecteur() ? h('span', { class: 'nf-contact-actions' },
          h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-modifier' }, onclick: () => { ui.edition = c.id; ui.saisieEdition = { nom: c.nom ?? '', telephone: c.telephone ?? '', email: c.email ?? '', ...('etablissement_id' in c ? { etablissement_id: c.etablissement_id ?? '', agenceNom: c.agenceNom, agenceVille: c.agenceVille } : {}) }; ui.ajout = false; ui.erreurContact = ''; repeindre(); } }, 'Modifier'),
          !c.principal ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-rendre-principal' }, disabled: ui.envoi.contact, onclick: () => ecrireContact(() => gestes.modifierContact({ id: c.id, champs: { principal: true } }), 'Contact principal changé.') }, TEXTES_SIMPLE.rendrePrincipal) : null,
          h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-retirer' }, disabled: ui.envoi.contact, onclick: async () => {
            if (!(await confirmer('Retirer ce contact ?', `${c.nom ?? 'Ce contact'} ne sera plus proposé pour ce fournisseur. Tu confirmes ?`, { libelleOk: 'Retirer', danger: true }))) return;
            if (!(await ecrireContact(() => gestes.retirerContact({ id: c.id }), null))) return; // refusé : la phrase de la porte est dite, pas de « Contact retiré »
            toast('Contact retiré.', { duree: 8000, action: { libelle: 'Annuler', surClic: () => { void gestes.remettreContact({ id: c.id }).then(() => apres('Contact remis.')).catch((e) => toast(e?.message || 'Le contact n’a pas pu être remis.', { type: 'erreur' })); } } });
          } }, 'Retirer')) : null);
    };
    return h('div', { class: 'nf-contacts', dataset: { role: 'contacts' } }, titre,
      m.contacts.length ? h('ul', { class: 'nf-contacts-liste' }, contactsOrdonnes(m.contacts).map(carte)) : h('p', { dataset: { role: 'contacts-vide' } }, TEXTES_SIMPLE.aucunContact),
      ui.erreurContact ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'contact-erreur' } }, ui.erreurContact) : null,
      gestes && !compteLecteur() ? (ui.ajout
        ? formulaireContact({ etat: ui.saisie, avecPrincipal: m.contacts.length > 0, surAnnuler: () => { ui.ajout = false; ui.erreurContact = ''; repeindre(); },
          surEnregistrer: async (s) => {
            const corps = corpsAjoutContact(fournisseurId, s);
            if (corps && s.etablissement_id) corps.etablissement_id = s.etablissement_id; // E5 : le contact d'une agence
            if (!corps) { ui.erreurContact = 'Donne au moins un nom, un téléphone ou un e-mail.'; repeindre(); return; }
            if (await ecrireContact(() => gestes.ajouterContact(corps), 'Contact ajouté.')) { ui.ajout = false; ui.saisie = { nom: '', telephone: '', email: '', principal: false }; repeindre(); }
          } })
        : bouton('bouton-secondaire', 'contact-ajouter', TEXTES_SIMPLE.ajouterContact, () => { ui.ajout = true; ui.edition = null; ui.erreurContact = ''; repeindre(); })) : null);
  }

  // ---------------------------------------------------------------- « Pour toi seulement »
  /** Le ⓘ d'« Avoir demandé » : article par article, chaque achat compté, tel que la base l'a rangé (écart × quantité = montant). */
  function detailAvoir(r, enCours) {
    const lignes = enCours.flatMap((x) => {
      const m = avoirDe(r.carnets, x.id), c = r.carnets.parDecision.get(String(x.id));
      return [h('p', { class: 'nf-fait', dataset: { role: 'avoir-de-l-article', decision: x.id } }, h('b', {}, x.nom), ` : ${m.texte ?? m.raison}`),
        ...achatsComptes(r.carnets, x.id).map((a) => h('p', { class: 'nf-ligne', dataset: { role: 'ligne-avoir' } },
          `${jourCourt(a.date_achat)} · ${numeroFacture(r.carnets.factures.get(String(a.facture_id))?.numero)} : ${quantiteDite(nombre(a.quantite), c.unite_normalisee)} × ${nombre(a.ecart_unitaire) === null ? 'écart inconnu' : formater(a.ecart_unitaire, 'prix4').replace(/^-/, '−')} = ${nombre(a.montant) === null ? 'montant inconnu' : texteMontant(nombre(a.montant))}`))];
    });
    return boutonVoirCalcul({ role: 'voir-calcul-avoir', contenu: [h('p', { class: 'cs-note' }, TEXTES_CARNETS_ECRAN.bulleAvoir), ...lignes] });
  }
  function blocPourToi(r, modele, enCours, { sansTitre = false } = {}) {
    const avoir = totauxEnCours(r.carnets, enCours.map((x) => x.id)).montant;
    // Une cause = UN seul « – ⓘ » : quand tous les articles manquent pour la même raison, une seule ligne le dit ; sinon une ligne par article.
    const mcs = enCours.map((x) => x.r.moinsCher.dernier);
    const memeManque = mcs.length > 1 && mcs.every((m) => m.raison && m.texte === mcs[0].texte && !aides.estInformation(m.texte));
    const moinsCher = memeManque
      ? [h('li', { dataset: { role: 'pour-toi-moins-cher-tous' } }, 'Moins cher ailleurs : ', aides.celluleRaison(mcs[0].texte, 'moins-cher-raison', 'Moins cher ailleurs'))]
      : enCours.map((x) => {
        const mc = x.r.moinsCher.dernier;
        return h('li', { dataset: { role: 'pour-toi-moins-cher', decision: x.id } }, h('b', {}, x.nom), ' : moins cher ailleurs : ',
          mc.raison ? aides.celluleRaison(mc.texte, 'moins-cher-raison', 'Moins cher ailleurs') : mc.texte);
      });
    const autres = modele.autres ?? [];
    const texte = () => texteAppel(modele, { nom: r.nom, montantsDe: (id) => ({ avoir: avoirDe(r.carnets, id), enjeu: enjeuDe(r.carnets, id) }) });
    return h('div', { class: 'nf-pour-toi', dataset: { role: 'pour-toi' } },
      sansTitre ? null : h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.pourToi),
      h('p', { dataset: { role: 'pour-toi-avoir' } }, `${TEXTES_CARNETS_ECRAN.avoir} : `, avoir.texte === null ? valeurManquante(avoir.raison, TEXTES_CARNETS_ECRAN.avoir)
        : [h('strong', {}, avoir.texte), avoir.sans ? ` · ${avoir.sans} sans calcul` : null, enCours.length ? [' ', detailAvoir(r, enCours)] : null]),
      moinsCher.length ? h('ul', { class: 'nf-encart-articles' }, moinsCher) : null,
      phraseNegociees(modele) ? h('p', { class: 'cs-note', dataset: { role: 'pour-toi-deja' } }, `Déjà négocié chez ce fournisseur : ${phraseNegociees(modele)}`) : null,
      autres.length ? h('ul', { class: 'nf-encart-articles', dataset: { role: 'pour-toi-autres' } }, autres.map((a) => h('li', {}, h('b', {}, a.nom), ' : ', r.attente?.lettres ? h('span', { role: 'status', dataset: { role: 'depense-lecture' } }, TEXTES_LECTURE.depense) : a.depense ? `${a.depense}${modele.periode ? ` sur ${modele.periode} mois` : ''}` : a.nonLue ? 'dépense non lue' : 'aucune dépense'))) : null,
      // La fiche copiée dit les dépenses des autres fournisseurs : pas avant qu'elles soient lues.
      bouton('bouton-secondaire', 'copier-pour-moi', [icone('copy', { taille: 16 }), TEXTES_SIMPLE.copierPourMoi], async () => { try { await navigator.clipboard.writeText(texte()); toast('Copié.'); } catch { toast(TEXTES_SIMPLE.copieImpossible, { type: 'erreur' }); } },
        r.attente?.lettres ? { disabled: true, title: TEXTES_LECTURE.depense } : {}));
  }

  // ---------------------------------------------------------------- le message à envoyer
  /** Le texte du message pour les articles cochés (vide si aucun). */
  // NGmsg (19/12/2026) : l'avoir du message est CELUI de « Avoir possible » du bloc « Pour toi seulement » : le même `modeleAvoirs` (vue v_avoirs_envisageables), ici pour les seuls articles cochés.
  const modeleAvoirsDe = (articles) => modeleAvoirs(articles.map((a) => ({ id: a.id, nom: a.nom })), rendu?.r?.avoirs);
  const texteDeArticles = (choisis, entreprise) => texteContactGroupe(choisis.map((a) => ({ id: a.id, ligne: ligneContact(a.ligne, a.d), hausse: a.hausse, factures: a.factures })), { entreprise, avoirs: modeleAvoirsDe(choisis) });
  const cochesDe = (o) => o.articles.filter((a) => o.coches.has(a.id));
  /**
   * Le message des articles cochés : { texte, notes, total } (`total` : la somme des avoirs demandés quand elle est connue, pour l'objet de l'e-mail ; sinon null). Dès qu'un article a un carnet : le nouveau message (`messageCarnets`), et `notes` dit ce qui est à vérifier avant « Copier ». Aucun carnet
   * (négociations d'avant le nouveau calcul, base pas à jour, lecture en panne) : le message d'avant, jamais une zone vide.
   */
  function messageDesCoches(o) {
    const choisis = cochesDe(o), carnets = rendu?.r?.carnets;
    if (!choisis.length) return { texte: '', notes: [], total: null };
    if (!choisis.some((a) => aUnCarnet(carnets, a.id))) return { texte: texteDeArticles(choisis, o.entreprise), total: null, notes: carnets?.lecture === 'ok' ? choisis.map((a) => ({ id: a.id, texte: `${a.nom} : ${TEXTES_CARNETS_ECRAN.ancienCalcul}` })) : [] };
    const m = messageCarnets(choisis.map((a) => { const carnet = carnets.parDecision.get(String(a.id)) ?? null; return { id: a.id, ligne: ligneContact(a.ligne, a.d), carnet, lignes: carnets.lignes.get(String(carnet?.carnet_id)) ?? [] }; }),
      { entreprise: o.entreprise, numeros: new Map([...carnets.factures].map(([id, f]) => [id, f.numero])) });
    const nomDe = new Map(choisis.map((a) => [a.id, a.nom]));
    return { texte: m.texte, total: m.total, notes: m.aVerifier.map((v) => ({ id: v.id, texte: `${nomDe.get(v.id)} : ${v.raison === 'sans_montant' ? TEXTES_CARNETS_ECRAN.montantInconnu : TEXTES_CARNETS_ECRAN.detailIncomplet}` })) };
  }
  /** Le texte suit les cases, les dates et les prix de référence, sauf s'il a été retouché à la main. */
  const suivreTexte = (o) => { if (!o.retouche) o.texte = messageDesCoches(o).texte; };
  /** Pourquoi « Copier » est éteint à cause des références (rien d'autre), ou null. */
  const raisonCopierEteint = (o, r) => (ui.perime && ui.perime === r ? 'La liste n’a pas pu être relue : actualise la page.'
    : o.articles?.some((a) => reglages.get(a.id)?.champs.occupe()) ? 'Confirme ou annule d’abord la nouvelle référence.' : null);
  let majCopier = () => {}; // allume ou éteint « Copier » SUR PLACE pendant qu'une date ou un prix se tape

  // ---------------------------------------------------------------- la date et le prix de référence d'un article (étape 4 des hausses)
  /** Base sans la porte du réglage : toutes les cases s'éteignent d'un coup. */
  const guetter = (faire) => async (corps) => {
    try { return await faire(corps); } catch (e) {
      if (e?.code === 'pas_installe' && !ui.reglageEteint) { ui.reglageEteint = e.message; queueMicrotask(() => { if (vivant()) repeindre(); }); }
      throw e;
    }
  };
  function reglageDe(a, r) {
    const carnet = r.carnets?.parDecision?.get(String(a.id)) ?? null;
    const eteint = !gestes || compteLecteur() ? 'Lecture seule : la référence se règle avec un compte qui peut modifier.' : r.carnets?.lecture === 'absente' ? MOTS_COUT_HAUSSES.pas_installe : raisonLecture(r.carnets) ?? ui.reglageEteint;
    const cle = JSON.stringify([eteint, carnet?.carnet_id, carnet?.date_reference, carnet?.prix_reference, carnet?.origine_reference, carnet?.facture_id]);
    const deja = reglages.get(a.id);
    if (deja && (deja.cle === cle || deja.champs.occupe())) return deja.champs.racine;
    const champs = reglageReference({ decisionId: a.id, articleId: a.articleId, nom: a.nom, carnet, eteint, suggerer: guetter((c) => gestes.suggerer(c)), surEtat: () => majCopier(),
      enregistrer: guetter(async (corps) => {
        await gestes.reglerReference(corps);
        if (!vivant()) return;
        toast('Référence enregistrée.');
        surGeste?.({ recompter: false });
        const avant = rendu?.r;
        if (!(await recharger({ silencieux: true }))) { ui.perime = avant; if (vivant()) toast('La liste n’a pas pu être relue : actualise la page pour la voir à jour.', { type: 'erreur' }); }
        reglages.delete(a.id); // les cases repartent de ce que la base vient de ranger
        if (vivant()) repeindre();
      }) });
    reglages.set(a.id, { cle, champs });
    return champs.racine;
  }
  async function preparerMessage(cle, articles, nomEntreprise) {
    const [entreprise, lus] = await Promise.all([nomEntreprise(), Promise.all(articles.map(async (a) => {
      const [agence, hausse] = await Promise.all([gestes.lireAgence(a.d.facture_origine_id), a.d.facture_origine_id ? null : gestes.lireHausse(a.ligne.article_fournisseur_id)]);
      return { id: a.id, nom: a.nom, articleId: a.articleId, ligne: a.ligne, d: a.d, agence, hausse };
    }))]).catch(() => [null, null]);
    if (ui.message?.cle !== cle || !vivant()) return;
    if (!lus) { ui.message = { cle, phase: 'echec', texte: '', articles: [], coches: new Set() }; repeindre(); return; } // « pas disponible » : jamais une zone vide
    // Les factures « avant » et « après » : UNE seule lecture pour tous les articles en hausse (jamais une par article, jamais au rendu).
    const factures = await (gestes.lireFactures?.(lus.filter((a) => a.hausse).map((a) => ({ articleId: a.ligne.article_fournisseur_id, hausse: a.hausse }))) ?? new Map()).catch(() => new Map());
    if (ui.message?.cle !== cle || !vivant()) return;
    for (const a of lus) a.factures = factures.get(String(a.ligne.article_fournisseur_id)) ?? { avant: null, apres: null };
    ui.message = { cle, phase: 'pret', articles: lus, coches: new Set(lus.filter((a) => !ui.preselection || ui.preselection.includes(a.id)).map((a) => a.id)), entreprise, texte: '', fichiers: null, telechargements: new Set() }; // le texte est composé au dessin (`suivreTexte`)
    // La base a-t-elle la porte du réglage (156) ? Une lecture seule, une fois : sinon les cases s'éteignent (`guetter`) avant que la personne y tape.
    if (!ui.reglageEteint && !ui.porteVue && rendu?.r?.carnets?.lecture === 'ok' && !compteLecteur()) { ui.porteVue = true; void guetter((c) => gestes.suggerer(c))({ article_fournisseur_id: lus[0].articleId }).catch(() => {}); }
    void lireFichiers(ui.message); // la liste des factures se remplit toute seule : le message et « Copier » n'attendent pas
    void lireAgences(ui.message); // E5 : l'agence des factures citées range les contacts ; illisible : l'ordre d'avant
    repeindre();
  }

  // ---------------------------------------------------------------- « Factures citées dans ce message » (22/12/2026)
  /**
   * Les factures citées par ces articles : « avant » et « après », la facture d'origine quand c'est elle que le message cite, et les factures de l'avoir quand il est affiché (lignes brutes de la
   * lecture : `modeleAvoirs` ne garde pas leur identifiant).
   */
  function facturesDesArticles(articles) {
    const carnets = rendu?.r?.carnets;
    const avec = articles.filter((a) => aUnCarnet(carnets, a.id));
    // Le nouveau message ne cite que les achats des carnets et la facture du prix de référence ; sans aucun carnet, les factures du message d'avant.
    return avec.length ? facturesCitees(avec.flatMap((a) => facturesDuCarnet(carnets, a.id))) : facturesDAvant(articles);
  }
  function facturesDAvant(articles) {
    const avoirs = modeleAvoirsDe(articles);
    const lignesAvoir = rendu?.r?.avoirs?.lignes ?? [];
    return facturesCitees(articles.flatMap((a) => [
      a.factures?.avant, a.factures?.apres,
      classerArticle({ id: a.id, ligne: ligneContact(a.ligne, a.d), hausse: a.hausse, factures: a.factures }, avoirs).origine
        ? { factureId: a.d.facture_origine_id, numero: a.d.facture_origine_numero, date: a.d.facture_origine_date } : null,
      ...(avoirs.parDecision.get(a.id)?.pourquoi ? [] : lignesAvoir.filter((l) => l.decision_id === a.id && l.ligne_id).map((l) => ({ factureId: l.facture_id, numero: l.numero, date: l.date_facture }))),
    ]));
  }
  let majFactures = () => {}; // redessine la liste SUR PLACE (le reste du message, et la frappe en cours, ne bougent pas)
  /** UNE lecture groupée des chemins, pour TOUS les articles du message (cocher ou décocher ne relit rien). `o.fichiers` : { etat: 'lecture' | 'ok' | 'echec', chemins, demandes }. */
  async function lireFichiers(o) {
    // Les factures des carnets ont déjà leur fichier (lu avec elles) ; il reste celles du message d'avant, pour les articles sans carnet.
    const connues = rendu?.r?.carnets?.factures;
    const demandes = [...facturesDesArticles(o.articles), ...facturesDAvant(o.articles.filter((a) => !aUnCarnet(rendu?.r?.carnets, a.id)))].map((f) => f.factureId).filter((id, i, t) => id && !connues?.has(id) && t.indexOf(id) === i);
    o.fichiers = { etat: 'lecture', chemins: new Map(), demandes: new Set(demandes) };
    majFactures();
    if (!demandes.length) { o.fichiers.etat = 'ok'; majFactures(); return; }
    try { o.fichiers.chemins = await gestes.lireFichiersFactures(demandes); o.fichiers.etat = 'ok'; } catch (e) { console.warn('Négociations : fichiers des factures illisibles', e?.code ?? e?.message); o.fichiers.etat = 'echec'; }
    if (vivant() && ui.message === o) majFactures();
  }
  async function telechargerFacture(o, f, chemin) {
    if (o.telechargements.has(f.factureId)) return;
    o.telechargements.add(f.factureId); // le bouton cliqué est « occupé » par h() (il rend sa promesse) ; cette liste garde éteint un bouton redessiné entre-temps
    try { const blob = await gestes.lireFichierFacture(chemin); telechargerBlob(nomFichier(f, { chemin, type: blob?.type }), blob); } catch (e) { toast(e?.message || TEXTES_FACTURES_CITEES.echec, { type: 'erreur' }); }
    o.telechargements.delete(f.factureId);
    if (vivant() && ui.message === o) majFactures();
  }
  /** « voir » : le PDF s'ouvre dans un nouvel onglet, comme une pièce du Courrier. L'onglet est ouvert AU CLIC, puis rempli : sinon le navigateur le bloque. */
  async function voirFacture(chemin) {
    const onglet = window.open('', '_blank');
    try {
      const adresse = await gestes.lienFichierFacture(chemin);
      if (onglet) { onglet.opener = null; onglet.location.href = adresse; } else window.open(adresse, '_blank', 'noopener');
    } catch (e) { onglet?.close(); toast(e?.message || TEXTES_FACTURES_CITEES.echecOuverture, { type: 'erreur' }); }
  }
  const cheminConnu = (id) => rendu?.r?.carnets?.factures?.get(String(id));
  /** Ce qui est à droite d'une facture : « ↓ télécharger », ou « – ⓘ » et sa raison. */
  function fichierDeFacture(o, f) {
    const { etat, chemins, demandes } = o.fichiers;
    const nom = `Fichier de la facture ${numeroFacture(f.numero)}`;
    if (!f.factureId) return valeurManquante(TEXTES_FACTURES_CITEES.sansFichier, nom);
    const connue = cheminConnu(f.factureId);
    if (!connue && etat === 'lecture') return h('span', { class: 'aide', dataset: { role: 'fichier-recherche' } }, TEXTES_FACTURES_CITEES.recherche);
    if (!connue && (etat === 'echec' || !demandes.has(f.factureId))) return valeurManquante(TEXTES_FACTURES_CITEES.illisible, nom);
    const chemin = connue ? connue.chemin : chemins.get(f.factureId);
    if (!chemin) return valeurManquante(TEXTES_FACTURES_CITEES.sansFichier, nom);
    return h('button', { type: 'button', class: 'ct-lien', disabled: o.telechargements.has(f.factureId), 'aria-label': `${TEXTES_FACTURES_CITEES.telecharger} la facture ${numeroFacture(f.numero)}`,
      dataset: { action: 'telecharger-facture', facture: f.factureId }, onclick: () => telechargerFacture(o, f, chemin) }, TEXTES_FACTURES_CITEES.telecharger);
  }
  /** La liste, sous « Copier » : elle suit les cases cochées (jamais le texte retouché à la main) ; aucune facture citée : rien. */
  function blocFactures(o) {
    const bloc = h('div', { class: 'nf-factures', dataset: { role: 'factures-citees' } });
    majFactures = () => {
      const actif = bloc.contains(document.activeElement) ? document.activeElement.dataset.facture : null;
      const factures = o.fichiers ? facturesDesArticles(o.articles.filter((a) => o.coches.has(a.id))) : [];
      const aRelire = o.fichiers && o.fichiers.etat !== 'lecture' && factures.some((f) => f.factureId && !cheminConnu(f.factureId) && (o.fichiers.etat === 'echec' || !o.fichiers.demandes.has(f.factureId)));
      bloc.hidden = !factures.length;
      bloc.replaceChildren(...(factures.length ? [
        h('p', { class: 'aide' }, `${TEXTES_FACTURES_CITEES.titre} (${factures.length})`),
        h('ul', { class: 'nf-factures-liste' }, factures.map((f) => h('li', { dataset: { role: 'facture-citee', facture: f.factureId ?? '' } }, h('span', {}, libelleFacture(f)), fichierDeFacture(o, f)))),
        ...(aRelire ? [h('div', {}, bouton('bouton-secondaire', 'reessayer-fichiers', TEXTES_FACTURES_CITEES.reessayer, () => { void lireFichiers(o); }))] : []),
      ] : []));
      if (actif) [...bloc.querySelectorAll('[data-action="telecharger-facture"]')].find((b) => b.dataset.facture === actif)?.focus({ preventScroll: true });
    };
    majFactures();
    return bloc;
  }
  function blocMessage(r, articles, nomFournisseur) {
    const titreMessage = h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre);
    if (!gestes) return h('div', { class: 'nf-message', dataset: { role: 'message' } }, titreMessage,
      articles.length ? h('ul', { class: 'nf-encart-articles nf-encart-coches', dataset: { role: 'articles-contactes' } }, articles.map((a) => h('li', { dataset: { decision: a.id } }, h('b', {}, a.nom), reglageDe(a, r)))) : null, h('p', { dataset: { role: 'message-indisponible' } }, valeurManquante('Pas disponible ici : ce cadre est en lecture seule.', 'Message')));
    if (r.discussions?.lecture !== 'ok') return h('div', { class: 'nf-message', dataset: { role: 'message' } }, titreMessage, h('p', { dataset: { role: 'message-indisponible' } }, valeurManquante('Pas disponible pour l’instant : les négociations en cours n’ont pas pu être lues.', 'Message')));
    if (!articles.length) return h('div', { class: 'nf-message', dataset: { role: 'message' } }, h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre), h('p', { class: 'nf-vide', dataset: { role: 'message-vide' } }, TEXTES_SIMPLE.messageSansHausse));
    const cle = articles.map((a) => a.id).join('|');
    if (ui.message?.cle !== cle) {
      ui.message = { cle, phase: 'preparation', texte: '', articles: [] };
      const noms = articles;
      queueMicrotask(() => { void preparerMessage(cle, noms, () => gestes.lireNomEntreprise()); });
    }
    const o = ui.message;
    if (o.phase === 'echec') return h('div', { class: 'nf-message', dataset: { role: 'message' } }, titreMessage, h('p', { dataset: { role: 'message-indisponible' } }, valeurManquante('Pas disponible pour l’instant : le message n’a pas pu être préparé.', 'Message')));
    if (o.phase === 'preparation') return h('div', { class: 'nf-message', dataset: { role: 'message' } }, h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre), h('p', { class: 'nf-lecture', role: 'status' }, 'Préparation du message…'));
    // E5 : la boîte d'envoi se lit en même temps que le message se prépare ; on n'affiche la fenêtre qu'une fois qu'on sait laquelle (brique ou « Copier »), pour qu'elle ne change pas sous la souris.
    if (ui.boite?.sorte === 'lecture') return h('div', { class: 'nf-message', dataset: { role: 'message' } }, h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre), h('p', { class: 'nf-lecture', role: 'status' }, 'Préparation du message…'));
    suivreTexte(o);
    const zone = h('textarea', { class: 'champ ct-texte-suggere', rows: Math.min(18, Math.max(6, o.texte.split('\n').length + 1)), 'aria-label': TEXTES_SIMPLE.messageTitre, dataset: { role: 'texte-contact' } });
    zone.value = o.texte;
    zone.addEventListener('input', () => { o.texte = zone.value; o.retouche = true; });
    if (ui.copieImpossible) queueMicrotask(() => { if (zone.isConnected) { zone.focus(); zone.select(); } });
    const nbCoches = cochesDe(o).length;
    const copier = bouton(ui.copieImpossible ? 'bouton-secondaire' : 'bouton-principal', 'copier-texte', [icone('copy', { taille: 16 }), 'Copier'], () => { void copierMessage(); });
    majCopier = () => {
      const reference = raisonCopierEteint(o, r);
      copier.disabled = ui.envoi.copie || nbCoches === 0 || r.journal?.appelDisponible !== true || Boolean(reference);
      copier.title = nbCoches === 0 ? 'Coche au moins un article.' : r.journal?.appelDisponible !== true ? TEXTES_SIMPLE.pasDisponible : reference ?? '';
    };
    const { notes } = messageDesCoches(o);
    const avoirsEcran = modeleAvoirsDe(o.articles);
    const cases = h('ul', { class: 'nf-encart-articles nf-encart-coches', dataset: { role: 'articles-contactes' } }, o.articles.map((a) => {
      const c = h('input', { type: 'checkbox', disabled: casesFigees(o), dataset: { role: 'case-article' } }); // après un e-mail parti, la fenêtre montre ce qui est parti : les cases ne bougent plus
      c.checked = o.coches.has(a.id);
      c.addEventListener('change', () => {
        if (c.checked) o.coches.add(a.id); else o.coches.delete(a.id);
        // Le texte suit au dessin (`suivreTexte`) ; retouché à la main, il n'est jamais écrasé : l'avertissement dit comment le refaire.
        ui.copieImpossible = false; repeindre();
      });
      // Sous chaque case : la référence du fournisseur et l'avoir demandé ; une donnée manquante reste visible (« – » suivi d'un ⓘ qui dit pourquoi).
      const parCarnet = r.carnets?.lecture === 'ok' ? avoirDe(r.carnets, a.id) : null; // base pas à jour ou lecture en panne : l'avoir du message d'avant
      const d = detailEcran({ id: a.id, ligne: ligneContact(a.ligne, a.d), hausse: a.hausse, factures: a.factures }, avoirsEcran);
      return h('li', { dataset: { decision: a.id } }, h('label', {}, c, ' ', h('b', {}, a.nom)),
        h('span', { class: 'nf-message-detail', dataset: { role: 'detail-message-article' } },
          ' · Réf. ', d.reference ?? valeurManquante(d.refPourquoi, 'Référence'),
          parCarnet ? (parCarnet.valeur !== null && parCarnet.valeur <= 0 ? ` · ${parCarnet.texte}` : [' · Avoir ', parCarnet.texte ?? valeurManquante(parCarnet.raison, 'Avoir')])
            : [' · Avoir ', d.avoir.texte ?? valeurManquante(d.avoir.pourquoi, 'Avoir')],
          d.factureManque && !aUnCarnet(r.carnets, a.id) ? [' · ', valeurManquante(d.factureManque, 'Facture'), ' Facture non retrouvée'] : null),
        c.checked ? reglageDe(a, r) : null);
    }));
    const brique = avecBrique();
    if (brique) {
      // E5 : la brique e-mail remplace la zone de texte, « Copier » et la liste des factures ; elle relit son départ (objet, message, pièces, « À ») à chaque dessin, sans écraser un champ retouché.
      o.brique ??= creerBrique(o);
      majCopier = () => o.brique.brique.rafraichir();
      majFactures = () => o.brique.brique.rafraichir();
    }
    majCopier();
    const noteContact = ui.copie ? h('p', { class: 'nf-bilan', role: 'status', dataset: { role: 'copie-notee' } }, TEXTES_SIMPLE.contacteNote, ' ',
      ui.copie.appelId ? bouton('bouton-secondaire', 'annuler-copie', TEXTES_SIMPLE.annuler, () => { void annulerCopie(); }, { disabled: ui.envoi.annul }) : null) : null;
    const aVerifier = notes.length ? h('div', { class: 'nf-a-verifier', role: 'note', dataset: { role: 'message-a-verifier' } }, notes.map((n) => h('p', { dataset: { decision: n.id } }, '⚠ ', n.texte))) : null;
    const copieImpossible = () => (ui.copieImpossible ? h('div', { dataset: { role: 'copie-impossible-bloc' } }, h('p', { class: 'cs-note', role: 'status', dataset: { role: 'copie-impossible' } }, TEXTES_SIMPLE.copieImpossible),
      bouton('bouton-principal', 'copie-faite', TEXTES_SIMPLE.jaiCopie, () => { void noterCopie(o.articles.filter((a) => o.coches.has(a.id)).map((a) => a.id)); }, { disabled: ui.envoi.copie || nbCoches === 0 })) : null);
    if (brique) {
      // « Refaire le texte » : la note apparaît dès la première frappe dans le message (sans redessiner : la frappe continue), et disparaît quand le texte est refait.
      o.noteRetouche = h('p', { class: 'cs-note', hidden: !o.retouche || Boolean(ui.envoye), dataset: { role: 'texte-retouche' } }, 'Tu as retouché le texte : il ne suit plus les cases cochées, ni les dates et les prix de référence. ',
        bouton('bouton-secondaire', 'recalculer-texte', 'Refaire le texte', () => { o.retouche = false; o.brique.brique.rafraichir({ refaire: true }); repeindre(); }));
      const e = ui.envoye;
      const suite = !e ? null : e.remis ? h('p', { class: 'nf-sous', role: 'status', dataset: { role: 'remis-a-contacter' } }, TEXTES_ENVOI.remis)
        : e.metier === 'refuse' ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'contact-non-note' } }, TEXTES_ENVOI.contactRefuse)
        : e.metier === 'fait' ? h('p', { class: 'nf-sous', dataset: { role: 'apres-envoi' } }, h('button', { type: 'button', class: 'ct-lien', disabled: ui.envoi.annul, dataset: { action: 'remettre-a-contacter' }, onclick: () => remettreAContacter() }, TEXTES_ENVOI.remettre)) : null;
      return h('div', { class: 'nf-message nf-message-email', dataset: { role: 'message', envoi: 'brique' } },
        titreMessage, cases, e ? null : aVerifier, o.brique, o.noteRetouche, e ? null : copieImpossible(), e ? null : noteContact, suite);
    }
    // E5 : la boîte d'envoi n'est pas branchée (ou son état ne se lit pas) : tout le parcours d'avant, « Copier » en jaune, et une phrase qui le dit ; un titulaire a le lien vers le réglage.
    const b = peutEnvoyer() ? ui.boite : null;
    const phraseBoite = b?.phrase ? h('p', { class: 'aide', dataset: { role: 'envoi-indisponible', sorte: b.sorte } }, b.phrase,
      b.brancher && estCompteTitulaire(compteCourant.emailCompte?.() ?? '') ? [' ', h('a', { class: 'ct-lien', href: lien('reglages/espace/reglages-boite-envoi'), dataset: { action: 'brancher-boite-email' } }, b.brancher)] : null) : null;
    // « Envoyer » reste là même quand l'envoi ne peut pas marcher (décision du 28/12) : le clic dit en rouge que rien n'est parti, et pourquoi. Aucun appel au serveur.
    const essayerEnvoi = b?.phrase ? bouton('bouton-secondaire', 'envoyer-email', TEXTES_ENVOI.envoyer, () => { o.envoiRefuse = true; repeindre(); }) : null;
    const refusEnvoi = essayerEnvoi && o.envoiRefuse ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'envoi-refuse' } },
      [TEXTES_ENVOI.pasParti, b.phrase, b.sorte === 'pas_branchee' && b.brancher ? TEXTES_ENVOI.aLaMain : null].filter(Boolean).join(' ')) : null;
    return h('div', { class: 'nf-message', dataset: { role: 'message' } },
      titreMessage, cases, zone,
      o.retouche ? h('p', { class: 'cs-note', dataset: { role: 'texte-retouche' } }, 'Tu as retouché le texte : il ne suit plus les cases cochées, ni les dates et les prix de référence. ',
        bouton('bouton-secondaire', 'recalculer-texte', 'Refaire le texte', () => { o.retouche = false; repeindre(); })) : null,
      notes.length ? h('div', { class: 'nf-a-verifier', role: 'note', dataset: { role: 'message-a-verifier' } }, notes.map((n) => h('p', { dataset: { decision: n.id } }, '⚠ ', n.texte))) : null,
      h('div', { dataset: { role: 'copier-message' } }, essayerEnvoi, copier), refusEnvoi,
      ui.copieImpossible ? h('div', { dataset: { role: 'copie-impossible-bloc' } }, h('p', { class: 'cs-note', role: 'status', dataset: { role: 'copie-impossible' } }, TEXTES_SIMPLE.copieImpossible),
        bouton('bouton-principal', 'copie-faite', TEXTES_SIMPLE.jaiCopie, () => { void noterCopie(o.articles.filter((a) => o.coches.has(a.id)).map((a) => a.id)); }, { disabled: ui.envoi.copie || nbCoches === 0 })) : null,
      noteContact, blocFactures(o), phraseBoite);
  }

  // ---------------------------------------------------------------- les lignes
  /** L'enjeu par an d'une hausse à décider : { montant, court, explication } ou { raison }, lu dans la base (170 : depuis le prix d'avant la hausse). */
  const perduDe = (annuels) => (id) => { const e = enjeuADecider(annuels, id); return e.valeur !== null ? { montant: e.valeur, court: e.court, explication: e.aCote } : { raison: e.raison }; };
  /** Le calcul de l'enjeu, écrit sous le montant (« 2,00 € de plus × 150 palettes ») ; un clic le raconte en entier, sur place, une phrase par ligne (enjeu-mots.js). Pas de ⓘ de plus (peu de ⓘ à l'écran). */
  function calculEnjeu({ court, explication }) {
    return court === null ? h('span', { class: 'nf-calcul-enjeu nf-sous' }, 'pas plus cher qu’avant')
      : h('details', { class: 'nf-calcul-enjeu nf-sous', dataset: { role: 'calcul-enjeu' } }, h('summary', { title: 'Voir le calcul' }, court), explication.split('\n').map((l) => h('p', {}, l)));
  }
  /** « +12 % » (orange dès 5 %, avec un mot pour le lecteur d'écran) ; un prix qui manque : « – ⓘ » avec sa raison. */
  function cellulePourcent(avant, nouveau) {
    const t = textePourcent(pourcentHausse(avant, nouveau));
    if (!t) return valeurManquante(avant === null || avant === undefined ? TEXTES_SIMPLE.bulleAncienInconnu : TEXTES_SIMPLE.bulleNouveauInconnu, 'Pourcentage de hausse');
    return h('span', { class: `nf-pct${t.fort ? ' nf-pct-fort' : ''}`, title: t.fort ? TEXTES_ECRAN.hausseForte : null, dataset: { role: 'pourcent', fort: t.fort ? '1' : '0' } }, t.texte, t.fort ? h('span', { class: 'sr-only' }, ` (${TEXTES_ECRAN.hausseForte})`) : null);
  }
  /** Le détail d'un article en cours, dans son volet : dernier prix, depuis quand, note, facture d'origine (22/12/2026 : ni prix moyen, ni moins cher ailleurs, ni surcoût sur un an). */
  function detailEnCours(r, x) {
    const reliee = r.carnets?.parDecision?.get(String(x.id))?.facture_id ?? null; // la facture du carnet ; sans carnet, celle de la négociation
    const facture = reliee ? { id: reliee, numero: r.carnets.factures.get(String(reliee))?.numero ?? null } : x.d?.facture_origine_id ? { id: x.d.facture_origine_id, numero: x.d.facture_origine_numero } : null;
    const note = x.d ? noteSuiviVisible(x.d) : null;
    return [
      h('p', { class: 'nf-fait' }, 'Dernier prix ', x.r.dernier.prix ?? valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix'), x.r.dernier.prix && x.r.dernier.quand ? ` (${x.r.dernier.quand})` : null),
      x.r.depuis ? h('p', { class: 'nf-fait' }, x.r.depuis) : null,
      note ? h('p', { class: 'nf-note', dataset: { role: 'note-suivi' } }, `Note : ${note}`) : null,
      facture ? h('p', { class: 'nf-fait' }, `Facture n° ${numeroFacture(facture.numero)}`, ' · ', h('a', { class: 'ct-lien', href: lien(`achatsfactures/examiner/${facture.id}`), dataset: { role: 'ouvrir-facture' } }, 'Ouvrir la facture')) : null,
    ];
  }
  /** Le fil daté d'un article (une ligne par événement, la plus ancienne en haut ; « voir les N plus anciennes » en HTML natif). */
  function htmlFil(fil, decisionId) {
    const partie = (p) => (p.manque ? valeurManquante(p.manque, p.nom ?? '')
      : p.lien ? h('a', { class: 'ct-lien', href: lien(`achatsfactures/examiner/${p.lien}`), dataset: { role: 'ouvrir-facture-fil' } }, p.t)
        : h('span', { class: `${p.gras ? 'nf-fil-gras ' : ''}${p.alerte ? 'nf-fil-alerte' : ''}`.trim() || null }, p.t));
    const item = (l) => h('li', { class: `nf-fil-ligne nf-fil-${l.type}`, dataset: { role: 'fil-ligne', type: l.type } },
      h('span', { class: 'nf-fil-point', 'aria-hidden': 'true' }), h('span', { class: 'nf-fil-quand' }, l.quand), h('span', { class: 'nf-fil-texte' }, l.parts.map(partie)));
    let anciennes = null;
    if (fil.anciennes.length) {
      anciennes = h('details', { class: 'nf-fil-anciennes', open: ui.filsOuverts.has(String(decisionId)), dataset: { role: 'fil-anciennes' } },
        h('summary', {}, `▸ ${TEXTES_ECRAN.voirAnciennes(fil.anciennes.length)}`), h('ul', { class: 'nf-fil-liste' }, fil.anciennes.map(item)));
      anciennes.addEventListener('toggle', () => { if (anciennes.open) ui.filsOuverts.add(String(decisionId)); else ui.filsOuverts.delete(String(decisionId)); });
    }
    return h('div', { class: 'nf-fil', dataset: { role: 'fil', decision: String(decisionId) } }, anciennes, h('ul', { class: 'nf-fil-liste' }, fil.visibles.map(item)));
  }
  // ---------------------------------------------------------------- la note d'appel, le score
  function blocNote(r, enCours, appelDisponible, nomFournisseur, { cle }) {
    const rangees = enCours.map((x) => ({ id: x.id, nom: x.nom }));
    const un = enCours.length === 1;
    const note = h('textarea', { class: 'champ', rows: 3, 'aria-label': TEXTES_SIMPLE.noteQuestion, dataset: { role: 'note-appel' } });
    note.value = lireNote(cle, rangees);
    const valider = bouton('bouton-principal', 'enregistrer-appel', libelleBouton(rangees, brouillon.prix), () => { void enregistrerAppel(rangees, nomFournisseur, cle); });
    const raison = h('p', { class: 'cs-note', role: 'status', dataset: { role: 'raison-enregistrer' } });
    const zoneAvert = h('div', { dataset: { role: 'avertissements-appel' } });
    const zoneScore = h('div', { class: 'nf-score-zone', dataset: { role: 'score-zone' } });
    /** Les trois cases « Avant / Il voulait / Tu obtiens » d'un article dont un prix valide est tapé : un aperçu (le chiffre définitif est calculé à l'enregistrement). */
    const scoreHtml = (x, tape) => {
      const s = scoreNegociation({ avant: x.ancien, voulait: x.nouveau, tape });
      return h('div', { class: 'nf-score', dataset: { role: 'score-ligne', decision: x.id } },
        un ? null : h('p', { class: 'nf-legende-titre' }, x.nom),
        h('div', { class: 'nf-score-cases' },
          h('div', { class: 'nf-score-case', dataset: { role: 'score-avant' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.avant), h('strong', {}, s.avant !== null ? prixEuro(s.avant) : valeurManquante(TEXTES_SIMPLE.bulleAncienInconnu, 'Prix d’avant'))),
          h('div', { class: 'nf-score-case', dataset: { role: 'score-voulait' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.voulait), h('strong', {}, s.voulait !== null ? prixEuro(s.voulait) : valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Prix actuel'))),
          h('div', { class: 'nf-score-case nf-score-obtient', dataset: { role: 'score-obtient' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.obtient), h('strong', {}, prixEuro(tape)))));
    };
    const majEtat = () => {
      const e = etatEnregistrer({ note: lireNote(cle, rangees), rangees, saisies: brouillon.prix, envoi: ui.envoi.appel, disponible: Boolean(gestes) && appelDisponible });
      valider.disabled = !e.actif || ui.envoi.appel;
      valider.title = e.raison || '';
      valider.textContent = libelleBouton(rangees, brouillon.prix);
      raison.textContent = e.raison;
      zoneAvert.replaceChildren(...avertissementsPrix(rangees, brouillon.prix).map((a) => h('p', { class: 'nf-avertissement', role: 'note', dataset: { role: 'avertissement-prix', decision: a.id } },
        '⚠ En enregistrant, la négociation du ', h('strong', {}, a.nom), ' sera fermée à ', h('strong', {}, a.prixTexte), '. Il ne sera plus dans tes négociations.')));
      zoneScore.replaceChildren(...enCours.flatMap((x) => { const p = lirePrixSaisi(brouillon.prix.get(x.id) ?? ''); return p.prix === undefined ? [] : [scoreHtml(x, p.prix)]; }));
    };
    note.addEventListener('input', () => { brouillon.notes.set(cle, { texte: note.value, ids: rangees.map((x) => x.id) }); majEtat(); });
    const ligne = (x) => {
      const champ = h('input', { class: 'champ nf-prix-champ', type: 'text', inputMode: 'decimal', 'aria-label': `Prix pour ${x.nom}`, dataset: { role: 'prix-article', decision: x.id } });
      champ.value = brouillon.prix.get(x.id) ?? '';
      champ.addEventListener('input', () => { brouillon.prix.set(x.id, champ.value); majEtat(); });
      const paye = x.paye !== null && x.paye !== undefined
        ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'prix-paye', decision: x.id }, onclick: () => { champ.value = String(x.paye).replace('.', ','); brouillon.prix.set(x.id, champ.value); majEtat(); } }, `(payé : ${prixEuro(x.paye)})`)
        : h('span', { dataset: { role: 'paye-inconnu' } }, '(payé : ', valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix payé'), ')');
      return h('li', { class: 'nf-prix-ligne', dataset: { role: 'ligne-prix', decision: x.id } }, h('b', { class: 'nf-prix-nom' }, x.nom), ' ', champ, ` € ${x.unite ? `/ ${libelleUniteAchat(x.unite)}` : ''} `, paye);
    };
    const bloc = h('div', { class: 'nf-note-appel', dataset: { role: 'note-appel-bloc', un: un ? '1' : '0' } },
      h('div', { class: 'nf-note-col-note' }, h('label', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.noteQuestion), note),
      h('div', { class: 'nf-note-col-prix' }, h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.prixQuestion), h('ul', { class: 'nf-prix-liste' }, enCours.map(ligne))),
      h('p', { class: 'cs-note nf-note-aide', dataset: { role: 'aide-prix' } }, TEXTES_SIMPLE.aidePrix),
      zoneAvert,
      ui.erreurAppel ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'erreur-appel' } }, ui.erreurAppel) : null,
      h('div', { class: 'nf-encart-actions' }, valider), raison, zoneScore);
    majEtat();
    return bloc;
  }

  // ---------------------------------------------------------------- les en-têtes, la recherche, les choix
  const texteOuNul = (v) => (v === null || v === undefined || v === '' ? null : String(v));
  function enTete(onglet, colonne) {
    const [col, titre, depart = 'desc', classe = null] = colonne;
    if (col === null) return h('th', {}, h('span', { class: 'sr-only' }, titre));
    const t = ui.tri[onglet], actif = t?.col === col;
    return h('th', { class: classe, 'aria-sort': actif ? (t.sens === 'asc' ? 'ascending' : 'descending') : null },
      h('button', { type: 'button', class: 'nf-tri', dataset: { action: 'trier', col }, onclick: () => { ui.tri[onglet] = basculerTri(ui.tri[onglet], col, depart); repeindre(); } },
        titre, actif ? h('span', { 'aria-hidden': 'true' }, ` ${flecheTri(t.sens)}`) : null));
  }
  const tableau = (onglet, role, colonnes, rangees) => h('div', { class: 'zone-tableau nf-zone-tableau' },
    h('table', { class: 'nf-tableau', dataset: { role } }, h('thead', {}, h('tr', {}, colonnes.map((c) => enTete(onglet, c)))), h('tbody', {}, rangees)));
  /** Un clic sur la ligne ouvre la fiche de l'article (les boutons, liens, ⓘ et détails de la ligne gardent leur geste). */
  const surLigne = (cle) => (e) => { if (!e.target.closest('button, a, input, label, summary, details, [data-role="donnee-manquante"]')) ouvrirFiche(cle); };
  const celluleNom = (nom, cle, ...plus) => h('td', { class: 'nf-col-nom' }, h('button', { type: 'button', class: 'nf-nom nf-nom-lien', dataset: { action: 'ouvrir-fiche-article' }, onclick: () => ouvrirFiche(cle) }, nom), plus);
  /** « – ⓘ » quand le montant manque (la raison dans la bulle). */
  const montant = (m, titre) => (m.valeur !== null && m.texte === TEXTES_CARNETS_ECRAN.pasDAvoir ? m.texte : m.texte === null ? valeurManquante(m.raison, titre) : h('strong', {}, m.texte));
  const bulleMontant = (m, titre) => (m.texte !== null && m.aCote ? [' ', iconeInfo(m.aCote, titre, { garderLignes: true })] : null);

  // ---------------------------------------------------------------- les gestes d'une ligne (les mêmes dans son volet)
  function gestesDecider(x, jaune) {
    if (!vue.ecriture) return [];
    // Coûts de l'année encore en lecture : les lignes vont se ranger autrement, aucun clic avant (jamais un bouton qui glisse sous la souris).
    const attente = Boolean(vue.r.attente?.annuels);
    const grise = !x.etat || attente || ui.envoi.hausse.has(x.articleId);
    const raison = !x.etat ? TEXTES_SIMPLE.pasDisponible : attente ? TEXTES_LECTURE.gestes : null;
    return [bouton(jaune ? 'bouton-principal' : 'bouton-secondaire', 'negocier-hausse', TEXTES_SIMPLE.negocier, () => { void decider(x, 'a_negocier'); }, { disabled: grise, title: raison }),
      bouton('bouton-secondaire', 'accepter-hausse', TEXTES_SIMPLE.accepter, () => { void decider(x, 'acceptee'); }, { disabled: grise, title: raison })];
  }
  function gestesCours(x, etat) {
    if (!vue.ecriture) return [];
    if (etat.contacte !== true) return [bouton('bouton-secondaire', 'contacter-ligne', TEXTES_ONGLETS.contacter, () => ouvrirContacter([x.id]))];
    return [bouton('bouton-secondaire', 'relancer-ligne', TEXTES_ONGLETS.relancerGeste, () => ouvrirContacter([x.id])),
      bouton('bouton-secondaire', 'noter-ligne', TEXTES_ONGLETS.noterReponse, () => ouvrirNoter([x.id]))];
  }
  function gestesTerminee(t) {
    if (!vue.ecriture) return [];
    return [t.modifiable ? bouton('bouton-secondaire', 'changer-resultat', TEXTES_TERMINEES.changer, () => ctx.changer(t), { 'data-decision': t.id }) : null,
      t.correctionBloquee ? h('span', { class: 'nf-sous', dataset: { role: 'correction-impossible' } }, `${TEXTES_TERMINEES.changer} : `, valeurManquante(t.correctionBloquee, TEXTES_TERMINEES.changer)) : null].filter(Boolean);
  }

  // ---------------------------------------------------------------- les quatre tableaux
  /** Ce qui est à dire quand la recherche ou un choix ne trouve rien (cas « rien trouvé » commun). */
  function rienTrouve(effacerChoix) {
    const filtres = effacerChoix ? [{ texte: TEXTES_ONGLETS.choix[ui.choix], cle: 'choix', valeur: ui.choix }] : [];
    const phrase = construirePhrase({ nom: { un: 'article', plusieurs: 'articles' }, nombre: 0, tri: { libelle: '', sens: 'asc' }, texteVue: '', filtres, recherche: ui.recherche, lignesVue: 1 });
    return h('div', { dataset: { role: 'rien-trouve' } }, phraseListe(phrase, { motsBouton: MOTS_EFFACER, surRetirer: () => { ui.choix = 'tout'; repeindre(); },
      surBouton: (b) => { if (b !== 'filtre') ui.recherche = ''; if (b !== 'recherche') ui.choix = 'tout'; repeindre(); } }));
  }
  const prixDecider = (x) => (x.obtenu !== null ? h('span', { dataset: { role: 'obtenu-facture' } }, `obtenu ${prixParUnite(x.obtenu, x.unite)} → facturé `, x.nouveau !== null ? prixEuro(x.nouveau) : valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Prix facturé'))
    : flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite }));
  const avantDecider = (x) => (x.obtenu !== null ? x.obtenu : x.ancien);
  const enLecture = (role, classe = 'nf-sous') => h('span', { class: classe, role: 'status', title: TEXTES_LECTURE.montant, dataset: { role } }, '…');
  const enjeuCellule = (x) => (vue.r.attente?.annuels ? enLecture('enjeu-lecture') : x.perdu?.montant !== undefined && x.perdu.montant !== null ? [h('strong', {}, texteEnjeu(x.perdu.montant)), calculEnjeu(x.perdu)] : valeurManquante(x.perdu?.raison || TEXTES_SIMPLE.bulleNouveauInconnu, TEXTES_CARNETS_ECRAN.enjeu));
  function tableDecider() {
    const colonnes = [['nom', TEXTES_ECRAN.colArticle, 'asc'], ['prix', TEXTES_ECRAN.colPrix], ['pct', TEXTES_ECRAN.colPct], ['enjeu', TEXTES_ECRAN.colPerdu, 'desc', 'nf-col-perdu'], [null, 'Gestes']];
    const valeur = (x, col) => (col === 'nom' ? x.nom : col === 'prix' ? x.nouveau : col === 'pct' ? pourcentHausse(avantDecider(x), x.nouveau) : x.perdu?.montant ?? null);
    const lignes = trierLignes(vue.hausses.filter((x) => correspond(x.nom, ui.recherche)), ui.tri['a-decider'], valeur);
    if (!lignes.length) return rienTrouve(false);
    return h('div', { dataset: { role: 'a-decider-tableau' } }, tableau('a-decider', 'tableau-a-decider', colonnes, lignes.map((x) => h('tr', { class: 'nf-ligne-tableau', onclick: surLigne({ type: 'decider', id: x.articleId }), dataset: { role: 'ligne-nouvelle-hausse', article: x.articleId } },
      celluleNom(x.nom, { type: 'decider', id: x.articleId }),
      h('td', { class: 'nf-col-prix' }, prixDecider(x)),
      h('td', { class: 'nf-col-pct' }, cellulePourcent(avantDecider(x), x.nouveau)),
      h('td', { class: 'nf-col-perdu', dataset: { role: 'hausse-article', article: x.articleId } }, enjeuCellule(x)),
      h('td', { class: 'nf-col-actions' }, gestesDecider(x, vue.jaune === 'negocier' && x.articleId === vue.premiereHausse))))));
  }

  /** « À contacter », « Réponse attendue · N j » ou « ⚠ À relancer · N j », puis la dernière nouvelle et la date de relance. */
  function ouOnEnEst(x, etat) {
    const jours = etat.nouvelleJours ?? etat.jours;
    const avecJours = (t) => (jours === null ? t : `${t} · ${jours} j`);
    const pastille = etat.contacte === null ? valeurManquante(TEXTES_ECRAN.discussionsNonLues, 'Où on en est')
      : etat.contacte === false ? h('span', { class: 'nf-etat nf-etat-contacter', dataset: { role: 'etat-article', etat: 'a-contacter' } }, TEXTES_ONGLETS.aContacter)
        : etat.aRelancer === true ? h('span', { class: 'nf-etat nf-relancer', dataset: { role: 'a-relancer', etat: 'relancer' } }, avecJours(TEXTES_ONGLETS.relancer))
          : h('span', { class: 'nf-etat nf-etat-attendue', dataset: { role: 'etat-article', etat: 'attendue' } }, avecJours(TEXTES_ONGLETS.attendue));
    const decide = x.d?.decide_le ?? x.r.depuisLe;
    const sous = etat.contacte === false ? (decide ? `Mise « À négocier » le ${jjmm(jourParis(decide))}` : null)
      : [etat.nouvelleJour ? `Dernière nouvelle le ${jjmm(etat.nouvelleJour)}` : null, etat.aRelancer !== true && etat.relanceLe ? `à relancer le ${jjmm(etat.relanceLe)}` : null].filter(Boolean).join(' · ');
    return [pastille, sous ? h('span', { class: 'nf-sous' }, sous) : null,
      etat.aRelancer === null ? h('span', { class: 'nf-sous' }, valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'Sans nouvelles depuis')) : null];
  }
  function tableCours() {
    const { r, enCours, etatDe } = vue;
    const colonnes = [['nom', TEXTES_ECRAN.colArticle, 'asc'], ['prix', TEXTES_ECRAN.colPrix], ['pct', TEXTES_ECRAN.colPct], ['avoir', TEXTES_CARNETS_ECRAN.avoir, 'desc', 'nf-col-perdu'],
      ['enjeu', TEXTES_CARNETS_ECRAN.enjeu, 'desc', 'nf-col-perdu'], ['etat', 'Où on en est'], [null, 'Gestes']];
    const valeur = (x, col) => (col === 'nom' ? x.nom : col === 'prix' ? x.nouveau : col === 'pct' ? pourcentHausse(x.ancien, x.nouveau) : col === 'avoir' ? avoirDe(r.carnets, x.id).valeur
      : col === 'enjeu' ? enjeuDe(r.carnets, x.id).valeur : etatDe.get(x.id).nouvelleJours ?? etatDe.get(x.id).jours);
    const lignes = trierLignes(enCours.filter((x) => correspond(x.nom, ui.recherche) && dansChoix(etatDe.get(x.id), ui.choix)), ui.tri['en-cours'], valeur);
    if (!lignes.length) return rienTrouve(ui.choix !== 'tout');
    return tableau('en-cours', 'tableau-en-cours', colonnes, lignes.map((x) => {
      const etat = etatDe.get(x.id), cle = { type: 'cours', id: x.id };
      const avoir = avoirDe(r.carnets, x.id), enjeu = enjeuDe(r.carnets, x.id);
      return h('tr', { class: 'nf-ligne-tableau', onclick: surLigne(cle), dataset: { role: 'ligne-en-cours', decision: x.id, article: x.articleId ?? '', relancer: x.aRelancer === true ? '1' : '' } },
        celluleNom(x.nom, cle),
        h('td', { class: 'nf-col-prix' }, flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite })),
        h('td', { class: 'nf-col-pct' }, cellulePourcent(x.ancien, x.nouveau)),
        h('td', { class: 'nf-col-perdu', dataset: { role: 'avoir-article', decision: x.id } }, montant(avoir, TEXTES_CARNETS_ECRAN.avoir), bulleMontant(avoir, TEXTES_CARNETS_ECRAN.avoir)),
        h('td', { class: 'nf-col-perdu', dataset: { role: 'enjeu-article', decision: x.id } }, montant(enjeu, TEXTES_CARNETS_ECRAN.enjeu), bulleMontant(enjeu, TEXTES_CARNETS_ECRAN.enjeu)),
        h('td', {}, ouOnEnEst(x, etat)),
        h('td', { class: 'nf-col-actions' }, gestesCours(x, etat)));
    }));
  }

  /** Les trois prix d'une négociation terminée : ce qui n'est pas lu est « – ⓘ ». */
  function chiffresTerminee(t) {
    const d = t.discussion, l = t.ligne;
    const avant = nombre(d?.prix_reference_garde), voulait = nombre(l.prix_avant) ?? nombre(d?.prix_decision);
    const obtenu = t.resultat === 'obtenu' ? nombre(l.prix_obtenu) : null;
    return {
      avant: { v: avant, n: avant === null ? valeurManquante(TEXTES_ONGLETS.sansPrix, 'Avant') : prixEuro(avant) },
      voulait: { v: voulait, n: voulait === null ? valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Il voulait') : prixEuro(voulait) },
      obtenu: { v: obtenu, n: obtenu === null ? valeurManquante(t.manque ?? t.phrase, 'Tu as obtenu') : prixParUnite(obtenu, l.unite_prix) },
    };
  }
  function tableTerminees() {
    const colonnes = [['nom', TEXTES_ECRAN.colArticle, 'asc'], ['avant', TEXTES_ECRAN.avant], ['voulait', TEXTES_ECRAN.voulait], ['obtenu', 'Tu as obtenu'], ['date', 'Terminée le'], [null, 'Gestes']];
    const valeur = (t, col) => (col === 'nom' ? t.nom : col === 'date' ? texteOuNul(t.ligne.saisi_le ?? t.ligne.fin_le) : chiffresTerminee(t)[col].v);
    const lignes = trierLignes(vue.terminees.filter((t) => correspond(t.nom, ui.recherche)), ui.tri.terminees, valeur);
    if (!lignes.length) return rienTrouve(false);
    return tableau('terminees', 'tableau-terminees', colonnes, lignes.map((t) => {
      const c = chiffresTerminee(t), cle = { type: 'terminee', id: t.id };
      return h('tr', { class: 'nf-ligne-tableau nf-terminee', onclick: surLigne(cle), dataset: { role: 'negociation-terminee', decision: t.id } },
        celluleNom(t.nom, cle, h('span', { class: 'ct-pastille ct-pastille-acceptee', dataset: { role: 'pastille-terminee' } }, NEGOCIATION_TERMINEE)),
        h('td', {}, c.avant.n), h('td', {}, c.voulait.n), h('td', { dataset: { role: 'prix-obtenu' } }, c.obtenu.n),
        h('td', {}, t.quand || valeurManquante('Date du résultat non lue.', 'Terminée le')),
        h('td', { class: 'nf-col-actions' }, gestesTerminee(t)));
    }));
  }
  function contenuHistorique() {
    const { r } = vue;
    if (!r.journal?.lu) return h('p', { dataset: { role: 'historique-non-lu' } }, valeurManquante(TEXTES_ECRAN.historiqueNonLu, TEXTES_SIMPLE.historique));
    if (!vue.historique.length) return h('p', { class: 'nf-vide', dataset: { role: 'historique-vide' } }, TEXTES_ECRAN.historiqueVide);
    const colonnes = [['quand', 'Quand'], ['qui', 'Qui', 'asc'], ['quoi', 'Ce qui s’est passé', 'asc']];
    const valeur = (e, col) => (col === 'quand' ? texteOuNul(e.jour) : col === 'qui' ? texteOuNul(e.auteur) : e.phrase);
    return [tableau('historique', 'tableau-historique', colonnes, trierLignes(vue.historique, ui.tri.historique, valeur)
      .map((e) => h('tr', { dataset: { role: 'historique-ligne', type: e.type } }, h('td', {}, e.quand ?? ''), h('td', {}, e.auteur ?? ''), h('td', { class: 'nf-col-nom' }, e.phrase)))),
    r.journal.tronque ? h('p', { class: 'cs-note', dataset: { role: 'historique-tronque' } }, 'Seuls les événements les plus récents sont affichés.') : null];
  }

  // ---------------------------------------------------------------- le volet « fiche de l'article »
  const chiffreVolet = (titre, contenu, role) => h('div', { class: 'nf-volet-chiffre', dataset: { role } }, h('span', { class: 'nf-sous' }, titre), h('div', {}, contenu));
  const sectionVolet = (titre, role, ...contenu) => h('section', { dataset: { role } }, h('h3', { class: 'nf-volet-section' }, titre), contenu);
  const lienFiche = (articleId) => (articleId ? h('a', { class: 'ct-lien', href: lien(adresseArticleSeul(articleId)), dataset: { role: 'ouvrir-fiche-article' } }, 'Ouvrir la fiche de l’article →') : null);
  const aFaire = (boutons) => (boutons.length ? sectionVolet('À faire', 'volet-a-faire', h('div', { class: 'nf-volet-gestes' }, boutons)) : null);
  /** Ce que montre le volet de l'article `cle` : { titre, enfants }, ou null quand l'article n'est plus dans la liste. */
  function contenuVolet(cle) {
    const { r, enCours, etatDe, hausses, terminees } = vue;
    if (cle.type === 'cours') {
      const x = enCours.find((a) => a.id === cle.id);
      if (!x) return null;
      const etat = etatDe.get(x.id), evenements = evenementsDeDecision(r.journal?.evenements, x.id);
      const facture = x.d?.facture_origine_id ? { id: x.d.facture_origine_id, numero: numeroFacture(x.d.facture_origine_numero) } : null;
      const avoir = avoirDe(r.carnets, x.id), enjeu = enjeuDe(r.carnets, x.id);
      const fil = filArticle({ a: etat, decideLe: x.d?.decide_le ?? x.r.depuisLe, facture, evenements: r.journal?.lu === true && r.journal.tronque !== true ? evenements : null, prixTape: lirePrixSaisi(brouillon.prix.get(x.id) ?? '').prix !== undefined, maintenant: vue.maintenant, envois: r.envois ?? null });
      return { titre: x.nom, enfants: [
        h('p', {}, flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite }), ' · ', cellulePourcent(x.ancien, x.nouveau)),
        h('div', { class: 'nf-volet-chiffres' }, chiffreVolet(TEXTES_CARNETS_ECRAN.avoir, [montant(avoir, TEXTES_CARNETS_ECRAN.avoir), bulleMontant(avoir, TEXTES_CARNETS_ECRAN.avoir)], 'volet-avoir'),
          chiffreVolet(TEXTES_CARNETS_ECRAN.enjeu, [montant(enjeu, TEXTES_CARNETS_ECRAN.enjeu), bulleMontant(enjeu, TEXTES_CARNETS_ECRAN.enjeu)], 'volet-enjeu')),
        aFaire(gestesCours(x, etat)),
        sectionVolet('Ce qui s’est passé', 'volet-fil', htmlFil(fil, x.id)),
        sectionVolet('Détail', 'volet-detail', detailEnCours(r, x), lienFiche(x.articleId))] };
    }
    if (cle.type === 'decider') {
      const x = hausses.find((a) => a.articleId === cle.id);
      if (!x) return null;
      const dernier = nombre(x.etat?.prix_dernier);
      return { titre: x.nom, enfants: [
        h('p', {}, prixDecider(x), ' · ', cellulePourcent(avantDecider(x), x.nouveau)),
        h('div', { class: 'nf-volet-chiffres' }, chiffreVolet(TEXTES_CARNETS_ECRAN.enjeu, enjeuCellule(x), 'volet-enjeu')),
        aFaire(gestesDecider(x, vue.jaune === 'negocier' && x.articleId === vue.premiereHausse)),
        sectionVolet('Détail', 'volet-detail', h('p', { class: 'nf-fait' }, 'Dernier prix ', dernier === null ? valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix') : prixParUnite(dernier, x.unite), x.etat?.date_dernier ? ` (${jjmm(x.etat.date_dernier)})` : null), lienFiche(x.articleId))] };
    }
    const t = terminees.find((a) => a.id === cle.id);
    if (!t) return null;
    const c = chiffresTerminee(t);
    const passe = historiqueParAppel(evenementsDeDecision(r.journal?.evenements, t.id), r.lignes, r.envois ?? null);
    return { titre: t.nom, enfants: [
      h('p', {}, h('span', { class: 'ct-pastille ct-pastille-acceptee' }, NEGOCIATION_TERMINEE)),
      h('p', { dataset: { role: 'prix-retenu' } }, h('strong', {}, t.phrase), t.manque ? [' ', valeurManquante(t.manque, 'Prix retenu')] : null),
      h('div', { class: 'nf-volet-chiffres' }, chiffreVolet(TEXTES_ECRAN.voulait, c.voulait.n, 'volet-voulait'), chiffreVolet('Tu as obtenu', c.obtenu.n, 'volet-obtenu')),
      aFaire(gestesTerminee(t)),
      sectionVolet('Ce qui s’est passé', 'volet-fil', !r.journal?.lu ? h('p', {}, valeurManquante(TEXTES_ECRAN.historiqueNonLu, TEXTES_SIMPLE.historique))
        : passe.length ? h('ul', { class: 'nf-historique-liste' }, passe.map((e) => h('li', {}, e.quand ? `${e.quand} · ` : '', e.auteur ? `${e.auteur} : ` : '', e.phrase))) : h('p', { class: 'nf-vide' }, TEXTES_ECRAN.historiqueVide)),
      sectionVolet('Détail', 'volet-detail', aides.faitsTerminee(t), lienFiche(t.ligne.article_fournisseur_id))] };
  }
  function majVolet() {
    if (!ui.volet) return;
    const c = contenuVolet(ui.volet.cle);
    if (!c) { ui.volet.v.fermer(); return; }
    ui.volet.v.mettre(c.titre, ...c.enfants);
  }
  function ouvrirFiche(cle) {
    ui.volet?.v.fermer({ rendreFocus: false });
    const v = ouvrirVolet({ surFermeture: () => { if (ui.volet?.v === v) ui.volet = null; } });
    ui.volet = { cle, v };
    majVolet();
  }

  // ---------------------------------------------------------------- les fenêtres « Contacter » et « Noter un appel »
  function ouvrirFenetre(cle, titre, contenu) {
    if (ui.fenetres[cle]) return;
    ui.volet?.v.fermer({ rendreFocus: false });
    const zone = h('div', { class: 'nf-fenetre' });
    const retenue = () => cle === 'contacter' && envoiEnCours(); // pendant l'envoi : ni « Fermer », ni la croix, ni Échap, ni un clic à côté
    const f = { zone, boutonsFermer: [], fermer: () => {}, rafraichir: () => { const garde = retenirFocus(zone); zone.replaceChildren(...[contenu()].flat().filter(Boolean)); garde(); } };
    ui.fenetres[cle] = f;
    void dialogue({ titre, classe: 'nf-dialogue', contenu: zone, boutons: [{ libelle: 'Fermer', valeur: null, style: 'secondaire', avantFermeture: () => !retenue() }],
      peutFermer: () => !retenue(),
      // `f.fermer` (écran quitté, « Fermer » de la brique) ferme toujours : seuls les gestes sur la fenêtre sont retenus
      auMontage: ({ boite, boutons, fermer }) => { f.boutonsFermer = [boite.querySelector('.dialogue-tete .bouton-icone'), ...boutons]; f.fermer = () => fermer(null, true); f.rafraichir(); } }).then(() => { if (ui.fenetres[cle] === f) delete ui.fenetres[cle]; });
  }
  /** `ids` : les décisions cochées à l'ouverture (null : tous les articles en cours). */
  function ouvrirContacter(ids = null) {
    ui.preselection = ids;
    const o = ui.message;
    if (o?.phase === 'pret') {
      const voulus = new Set(o.articles.filter((a) => !ids || ids.includes(a.id)).map((a) => a.id));
      if (voulus.size !== o.coches.size || [...voulus].some((id) => !o.coches.has(id))) { o.coches = voulus; o.retouche = false; }
    }
    ui.ajout = false; ui.edition = null; ui.saisieEdition = null; ui.erreurContact = '';
    ui.replis.clear();
    // E5 : chaque ouverture relit la boîte d'envoi et repart d'une brique neuve (un e-mail parti de la fenêtre d'avant n'y reste pas).
    ui.envoye = null; ui.boite = null; ui.agencesFournisseur = null;
    if (ui.message) { ui.message.brique = null; ui.message.noteRetouche = null; }
    if (peutEnvoyer() && !vue.rien) { void lireBoite(); void lireAgencesDuFournisseur(); }
    const m = modeleContacts(vue.r.contacts);
    if (m.lu && !m.contacts.length && !vue.rien) ui.ajout = true; // personne à qui écrire : le formulaire est déjà ouvert, en haut
    ouvrirFenetre('contacter', `${TEXTES_ONGLETS.contacter} ${vue.nom || nomDonne || 'le fournisseur'}`.trim(), () => {
      const { r, modele, enCours, rien, nom } = vue;
      return h('div', { class: 'nf-encart', dataset: { role: 'encart-contact' } }, contenuContacter(r, modele, enCours, rien, nom));
    });
  }
  function ouvrirNoter(ids = null) {
    const seul = ids?.length === 1 ? vue.enCours.find((x) => x.id === ids[0]) : null;
    ui.erreurAppel = '';
    ouvrirFenetre('noter', seul ? `Sa réponse : ${seul.nom}` : TEXTES_ONGLETS.noterAppel, () => {
      const { r, enCours, nom } = vue;
      const choisis = enCours.filter((x) => !ids || ids.includes(x.id));
      return choisis.length ? blocNote(r, choisis, r.journal?.appelDisponible === true, nom, { cle: ids?.length === 1 ? String(ids[0]) : '*' }) : h('p', { class: 'nf-vide' }, TEXTES_ECRAN.aucunArticleCadre);
    });
  }
  function fermerTout() { for (const f of Object.values(ui.fenetres)) f.fermer(); ui.volet?.v.fermer({ rendreFocus: false }); }

  // ---------------------------------------------------------------- les onglets
  /** `onglet` de l'adresse (null : l'onglet par défaut). Ne redessine pas : l'appelant le fait. */
  function choisirOnglet(onglet) { ui.onglet = ongletValide(onglet); }
  function montrerOnglet(onglet) {
    ui.onglet = onglet;
    remplacerAdresse(`${adresseNegociationsFournisseur(fournisseurId)}/${onglet}`);
  }
  function barreDesOnglets(actif, infos) {
    const route = (o) => `${adresseNegociationsFournisseur(fournisseurId)}/${o}`;
    const barre = barreOnglets({ etiquette: TEXTES_ONGLETS.etiquette, classeBarre: 'nf-onglets', classeOnglet: 'nf-onglet', actif: route(actif), onglets: ONGLETS_NEGOCIATION.map((o) => ({ id: o, route: route(o), libelle: TEXTES_ONGLETS.libelles[o] })) });
    for (const o of ONGLETS_NEGOCIATION) {
      const a = barre.querySelector(`[data-onglet="${o}"]`), { nombre: n, sous } = infos[o];
      a.classList.toggle('actif', o === actif);
      const tete = h('span', { class: 'nf-onglet-tete' }, h('span', {}, a.textContent), n === null ? null : h('span', { class: `nf-onglet-nombre${vue.jaune && vue.ongletAgir === o ? ' nf-onglet-agir' : ''}`, dataset: { role: 'nombre-onglet' } }, ` (${n})`));
      a.replaceChildren(tete, h('span', { class: 'nf-onglet-sous', dataset: { role: 'sous-onglet' } }, sous ?? ' '));
      // Un onglet est un lien (retour arrière, rechargement) ; changer d'adresse remonterait la page (shell.js) : on la remet où elle était (règle du 23/12/2026 : un clic ne fait pas glisser la page).
      a.addEventListener('click', (e) => {
        if (o === actif || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const y = window.scrollY;
        window.addEventListener('hashchange', () => window.scrollTo(0, y), { once: true });
      });
    }
    return barre;
  }
  function barreDeListe(onglet) {
    const { champ, element } = champRecherche({ placeholder: TEXTES_ONGLETS.rechercher, valeur: ui.recherche, surSaisie: (v) => { ui.recherche = v; repeindre(); } });
    champ.dataset.role = 'recherche-article';
    const choix = onglet !== 'en-cours' ? null : h('div', { class: 'bascule-vues', role: 'group', 'aria-label': 'Où on en est' }, Object.entries(TEXTES_ONGLETS.choix).map(([id, libelle]) => h('button', {
      type: 'button', class: `bascule-vue${ui.choix === id ? ' actif' : ''}`, 'aria-pressed': String(ui.choix === id), dataset: { choix: id }, onclick: () => { ui.choix = id; repeindre(); } },
      `${libelle} (${vue.enCours.filter((x) => dansChoix(vue.etatDe.get(x.id), id)).length})`)));
    const noter = vue.ecriture && vue.enCours.length ? bouton(vue.jaune === 'noter' ? 'bouton-principal' : 'bouton-secondaire', 'noter-appel', TEXTES_ONGLETS.noterAppel, () => ouvrirNoter()) : null;
    return h('div', { class: 'nf-barre', dataset: { role: 'barre-liste' } }, onglet === 'historique' ? null : element, choix, h('span', { class: 'nf-barre-droite' }, noter));
  }

  /** La ligne de montants au-dessus d'un tableau (les anciennes deux cases) : avoir demandé ou coût de la hausse récente, puis l'enjeu par an, avec leurs ⓘ. */
  function ligneChiffres({ titre, t, ligne, phrase, phraseEnjeu, role, manque = null, attente = false }) {
    if (attente) return h('div', { class: 'nf-chiffres-ligne', dataset: { role } }, h('p', {}, h('span', { class: 'nf-chiffre-titre' }, `${titre} : `), enLecture('chiffre-lecture', '')), ligne ? h('p', { class: 'nf-sous' }, ligne) : null);
    const valeurDe = (m, nom) => (manque || m.texte === null ? valeurManquante(manque ?? m.raison, nom) : [h('strong', {}, m.texte), m.sans ? h('span', { class: 'nf-sans-calcul' }, ` · ${m.sans} sans calcul`) : null]);
    return h('div', { class: 'nf-chiffres-ligne', dataset: { role } },
      h('p', {}, h('span', { class: 'nf-chiffre-titre' }, `${titre} : `), valeurDe(t.montant, titre), h('span', { class: 'nf-chiffre-enjeu', dataset: { role: 'chiffre-enjeu' } }, ' · ', h('span', { class: 'nf-chiffre-titre' }, `${TEXTES_CARNETS_ECRAN.enjeu} : `), valeurDe(t.enjeu, TEXTES_CARNETS_ECRAN.enjeu)),
        manque ? null : [' ', iconeInfo(`${titre} : ${bulleTotal(phrase, t.montant)}\n${TEXTES_CARNETS_ECRAN.enjeu} : ${bulleTotal(phraseEnjeu, t.enjeu)}`, titre, { garderLignes: true })]),
      ligne ? h('p', { class: 'nf-sous' }, ligne) : null);
  }

  // ---------------------------------------------------------------- le tout
  /** Les cases « Date » et « Prix de référence » passent d'un dessin au suivant : pendant ce temps, leur sortie du focus n'est pas un geste de la personne. */
  function rendre(r, suite) {
    const cases = [...reglages.values()].map((x) => x.champs);
    cases.forEach((c) => c.suspendre(true));
    try { return composer(r, suite); } finally { cases.forEach((c) => c.suspendre(false)); }
  }
  function composer(r, { modele, lignes, terminees }) {
    rendu = { r, modele };
    const nom = r.nom || '';
    const maintenant = new Date();
    const details = r.hausse?.details ?? null;
    const statuts = r.hausse ? (r.hausse.ligne?.statuts ?? {}) : null; // un fournisseur sans aucun article n'a pas de ligne : « rien », pas « non lu »
    const enCours = lignesEnCours({ modele, lignes, discussions: r.discussions, details, evenementsDe: (id) => evenementsDeDecision(r.journal?.evenements, id), maintenant });
    const noms = nomsDesArticles(r.lignes, r.articlesADecider);
    const nouvelles = lignesNouvellesHausses({ statuts, hausseEtat: r.haussesEtat, lignes: r.lignes, noms, articles: r.articlesADecider, perduDe: perduDe(r.annuels) });
    const resumeDecider = r.hausse ? resumerADecider(nouvelles) : null;
    const contactesParStatut = r.hausse ? new Set((statuts?.en_negociation ?? []).map((a) => String(a.id))) : null;
    const etats = enCours.map((x) => etatArticle(x, { evenements: evenementsDeDecision(r.journal?.evenements, x.id), contactesParStatut, maintenant }));
    const totalCours = totauxEnCours(r.carnets, enCours.map((x) => x.id)), totalADecider = totauxADecider(r.annuels, nouvelles.map((x) => x.articleId));
    const action = actionDuMoment({ articles: etats, decider: resumeDecider });
    const { onglet: ongletAgir, jaune } = ongletEtJaune(action);
    const aDecider = statuts?.a_decider?.length ?? 0;
    // Rien en cours, et on le SAIT (les statuts ont été lus) : ni hausse à décider ni négociation.
    const rien = Boolean(r.hausse) && !aDecider && modele.nbANegocier === 0;
    const hausses = resumeDecider?.lignes ?? [];
    vue = {
      r, modele, nom, enCours, hausses, terminees, rien, jaune, ongletAgir, maintenant,
      ecriture: Boolean(gestes) && !compteLecteur(),
      premiereHausse: hausses.find((x) => x.etat)?.articleId ?? null,
      etatDe: new Map(enCours.map((x, i) => [x.id, etats[i]])),
      historique: r.journal?.lu ? historiqueParAppel(r.journal.evenements, r.lignes, r.envois ?? null) : [],
    };
    ui.defaut ??= ongletAgir;
    // Une ancienne adresse d'une négociation : son onglet s'ouvre, puis la ligne est mise en évidence.
    const demandee = evidenceDemandee();
    if (demandee) {
      const cible = enCours.some((x) => String(x.id) === demandee) ? 'en-cours' : terminees.some((t) => String(t.id) === demandee) ? 'terminees' : null;
      if (cible) { ui.recherche = ''; ui.choix = 'tout'; montrerOnglet(cible); }
    }
    const onglet = ui.onglet ?? ui.defaut;
    // Parcours « hausse → message » (27/12/2026) : on arrive d'une négociation qu'on vient d'ouvrir : « Contacter » s'ouvre, son article seul coché. Pas encore lue dans « En cours » : pas de fenêtre.
    const aContacter = prendreContacter(fournisseurId);
    const cible = aContacter ? enCours.find((x) => String(x.id) === aContacter) : null;
    if (cible) queueMicrotask(() => { if (vivant()) ouvrirContacter([cible.id]); });
    const aRelancer = etats.filter((e) => e.contacte === true && e.aRelancer === true).length;
    const enjeuTexte = (t) => (t.enjeu.texte === null ? null : `${t.enjeu.texte}${TEXTES_ECRAN.parAn}`);
    const infos = {
      'a-decider': { nombre: r.hausse ? nouvelles.length : null, sous: !r.hausse || r.attente?.annuels ? null : nouvelles.length ? enjeuTexte(totalADecider) : null },
      'en-cours': { nombre: enCours.length, sous: enCours.length ? [enjeuTexte(totalCours), aRelancer ? `${aRelancer} à relancer` : null].filter(Boolean).join(' · ') : null },
      terminees: { nombre: terminees.length, sous: null },
      historique: { nombre: r.journal?.lu ? vue.historique.length : null, sous: null },
    };

    const enfants = [];
    enfants.push(h('div', { class: 'nf-haut' },
      h('p', { dataset: { role: 'compteur-negociations' } }, phraseCompteur({ aDecider: r.hausse ? nouvelles.length : null, enCours: enCours.length, aRelancer, terminees: terminees.length })),
      bouton(jaune === 'contacter' ? 'bouton-principal' : 'bouton-secondaire', 'contacter-groupe', TEXTES_SIMPLE.contacter, () => ouvrirContacter())));
    if (ui.resume) {
      enfants.push(h('div', { class: 'nf-bilan', role: 'status', dataset: { role: 'resume-appel' } },
        h('p', {}, TEXTES_SIMPLE.enregistre, ' ', ui.resume.phrases.join(' ')),
        ui.resume.plusRien ? h('p', { dataset: { role: 'plus-rien' } }, ui.resume.texteRien) : null,
        h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'fermer-resume' }, onclick: () => { ui.resume = null; repeindre(); } }, TEXTES_ONGLETS.fermerResume)));
    }
    enfants.push(...montantsChanges(r.carnets, enCours.map((x) => x.id)).map((t) => h('p', { class: 'nf-avertissement', role: 'note', dataset: { role: 'montant-change' } }, '⚠ ', t)));
    if (r.carnets?.lecture === 'panne' || r.annuels?.lecture === 'panne' || r.annuels?.enjeux?.lecture === 'panne') enfants.push(h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'carnets-panne' } }, MOTS_COUT_HAUSSES.lecture_impossible, ' ',
      bouton('bouton-secondaire', 'reessayer-carnets', TEXTES_FACTURES_CITEES.reessayer, async () => { if (!(await recharger({ silencieux: true })) && vivant()) toast(MOTS_COUT_HAUSSES.lecture_impossible, { type: 'erreur' }); })));
    if (rien && !ui.resume?.plusRien) enfants.push(h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES_SIMPLE.vide));

    const contenu = [barreDeListe(onglet)];
    if (onglet === 'a-decider') {
      if (!r.hausse) contenu.push(h('p', { class: 'nf-a-decider', dataset: { role: 'a-decider' } }, 'Hausses à décider : ', valeurManquante(TEXTES_ECRAN.statutsNonLus, 'Hausses à décider')));
      else if (!nouvelles.length) contenu.push(h('div', { dataset: { role: 'nouvelles-hausses-vide' } }, h('p', { class: 'nf-vide', dataset: { role: 'aucune-hausse' } }, TEXTES_ECRAN.aucuneHausseCadre)));
      else contenu.push(h('div', { dataset: { role: 'nouvelles-hausses' } }, ligneChiffres({ titre: TEXTES_CARNETS_ECRAN.titreADecider, t: totalADecider, ligne: ligneChiffreAutres(aDecider), phrase: TEXTES_CARNETS_ECRAN.bulleCout, phraseEnjeu: TEXTES_CARNETS_ECRAN.bulleEnjeuDecider, role: 'chiffre-a-decider', attente: Boolean(r.attente?.annuels) }), tableDecider()));
    } else if (onglet === 'en-cours') {
      contenu.push(h('div', { dataset: { role: 'en-cours' } }, enCours.length
        ? [ligneChiffres({ titre: TEXTES_CARNETS_ECRAN.titreCours, t: totalCours, ligne: ligneChiffreCours(etats), phrase: TEXTES_CARNETS_ECRAN.bulleAvoir, phraseEnjeu: TEXTES_CARNETS_ECRAN.bulleEnjeuCours, role: 'chiffre-en-cours' }), tableCours()]
        : h('p', { class: 'nf-vide', dataset: { role: 'en-cours-vide' } }, TEXTES_ECRAN.aucunArticleCadre)));
    } else if (onglet === 'terminees') {
      contenu.push(h('div', { dataset: { role: 'negociations-terminees' } }, terminees.length ? tableTerminees() : h('p', { class: 'nf-vide', dataset: { role: 'terminees-vide' } }, TEXTES_TERMINEES.vide)));
    } else contenu.push(h('div', { dataset: { role: 'negociation-historique' } }, contenuHistorique()));
    enfants.push(barreDesOnglets(onglet, infos), h('div', { class: 'nf-onglet-contenu', dataset: { role: 'onglet-contenu', onglet } }, contenu));

    const aRelancerCarte = enCours.filter((e) => e.aRelancer === true).length;
    const resume = rien ? (terminees.length ? `aucune en cours · ${terminees.length} terminée${terminees.length > 1 ? 's' : ''}` : 'aucune négociation')
      : [enCours.length ? `${enCours.length} en cours` : null, aRelancerCarte ? `${aRelancerCarte} à relancer` : null, aDecider ? `${aDecider} à décider` : null].filter(Boolean).join(' · ') || 'aucune en cours';
    for (const f of Object.values(ui.fenetres)) f.rafraichir();
    majVolet();
    const racine = h('div', { class: 'nf-ecran', dataset: { role: 'ecran-negociation' } }, enfants);
    return { enfants: [racine], resume, rien, carte: { nbEnCours: enCours.length, chiffres: chiffresCarte({ lu: Boolean(r.hausse), enCours: totalCours, aDecider: totalADecider }) } }; // `carte` : ce que résume la carte « Négociations » de la fiche fournisseur (20/12/2026)
  }
  return { rendre, choisirOnglet, fermerTout, etat: ui, brouillon, dernier: () => rendu };
}
