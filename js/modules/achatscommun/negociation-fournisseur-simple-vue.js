// Code partagé des modules Achats (fiche fournisseur, négociation simplifiée, PR N3, 11/12/2026) : l'AFFICHAGE du corps du cadre « Négociations chez ce fournisseur » d'après les dessins
// validés « parcours complet » (étapes 1 à 8) : la phrase du coût des hausses, « Contacter le fournisseur » (contacts, « Pour toi seulement », message à copier), « En cours » (une ligne par
// article, les plus en retard d'abord), « Nouvelle hausse » (Négocier / Accepter), la note d'appel toujours ouverte (une note, un prix par article), le résumé après « Enregistrer »,
// « Négociations terminées » et « Historique ». Étape 4 des hausses (22/12/2026) : « Avoir demandé » et « Enjeu par an (estimation) » viennent des carnets de la base (negociation-carnets-ecran.js), la
// date et le prix de référence se règlent sous chaque article du message (reglage-reference.js). Aucun calcul : la date de relance vient de la porte (`a_relancer_le`), les chiffres de la base, les mots de negociation-fournisseur-simple.js.
// L'état (brouillon de la note et des prix, panneau ouvert, bandeau « C'est noté ») vit ici, par fournisseur : le cadre peut se redessiner sans rien perdre ; un brouillon n'est effacé
// qu'après un enregistrement réussi. Une écriture grise ses boutons dès le clic et jusqu'à la réponse de la porte (un double clic n'envoie qu'UN appel).
import { h, valeurManquante, toast, confirmer, icone, iconeInfo } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { prixParUnite, libelleUniteAchat } from './unite-achat.js';
import { formater, nombre } from './formats-prix.js';
import { RAISONS_MONTANT, quantiteAn, negociationDArticle } from './hausse-an.js';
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
  actionDuMoment, etapesNegociation, filArticle, scoreNegociation, texteGagne, libelleBouton,
} from './negociation-fournisseur-ecran.js';

const bouton = (classe, action, contenu, onclick, plus = {}) => h('button', { type: 'button', class: `bouton ${classe} bouton-petit`, dataset: { action }, onclick, ...plus }, contenu);
const prixEuro = (n) => formater(n, 'prix');
/** « 25,00 € → 30,00 € / lot » : l'ancien prix sans unité, le nouveau avec ; un prix qui manque devient « – ⓘ » avec sa raison. */
function flechePrix({ ancien, nouveau, unite, bulleAncien = TEXTES_SIMPLE.bulleAncienInconnu, bulleNouveau = TEXTES_SIMPLE.bulleNouveauInconnu }) {
  return h('span', { dataset: { role: 'prix-fleche' } },
    ancien !== null && ancien !== undefined ? prixEuro(ancien) : valeurManquante(bulleAncien, 'Prix d’avant'),
    ' → ', nouveau !== null && nouveau !== undefined ? prixParUnite(nouveau, unite) : valeurManquante(bulleNouveau, 'Prix actuel'));
}

/**
 * Crée le corps du cadre d'UN fournisseur. `ctx` : { fournisseurId, gestes (ou null : lecture seule), vivant(), repeindre() (redessine le cadre sur place), recharger({silencieux}) (relit),
 * surGeste(), changer(t) (fenêtre « Changer le prix »), terminees ({ ouvert }), historiqueEtat ({ ouvert }), aides: { blocTerminees, tiroir, celluleRaison, contenuBulle, estInformation } }.
 * Rend { rendre(r, { modele, lignes, terminees }) → { enfants, resume } }.
 */
export function creerCorpsSimple(ctx) {
  const { fournisseurId, nomFournisseur: nomDonne = '', gestes, vivant, repeindre, recharger, surGeste, aides } = ctx;
  const brouillon = { note: '', prix: new Map() }; // gardé par fournisseur jusqu'à un enregistrement réussi
  const ui = {
    ouvert: false, // le panneau « Contacter le fournisseur »
    ajout: false, edition: null, saisie: { nom: '', telephone: '', email: '', principal: false }, saisieEdition: null, erreurContact: '', // la saisie d'un contact vit ici, à chaque frappe (ajout ET modification)
    message: null, // { cle, phase: 'preparation' | 'pret', texte, articles }
    copie: null, // { appelId, ids } : le bandeau « C'est noté » (avec « Annuler » seulement s'il y a un appelId)
    copieImpossible: false, resume: null, erreurAppel: '',
    envoi: { appel: false, copie: false, annul: false, contact: false, hausse: new Set() },
    reglageEteint: null, // la base n'a pas la porte du réglage (156) : la phrase à dire, toutes les cases éteintes
    perime: null, // une référence enregistrée mais l'écran pas relu : la lecture affichée n'est plus bonne à copier
    filsOuverts: new Set(), // l'état des tiroirs vit ici : le cadre se redessine sans rien perdre
  };
  const reglages = new Map(); // décision → { cle, champs } : les cases « Date » et « Prix de référence », gardées d'un dessin à l'autre
  let rendu = null; // la dernière lecture dessinée (pour le message et le bouton « Enregistrer »)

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

  async function enregistrerAppel(rangees, nomFournisseur) {
    const corps = corpsAppel({ fournisseurId, note: brouillon.note, rangees, saisies: brouillon.prix });
    const rep = await ecrire('appel', async () => {
      ui.erreurAppel = '';
      try { return await gestes.noterAppel(corps); } catch (e) { ui.erreurAppel = e?.message || 'L’appel n’a pas pu être enregistré.'; return null; } // la phrase de la porte reste au-dessus du bouton ; note et prix restent remplis
    });
    if (!rep || !vivant()) return;
    brouillon.note = ''; brouillon.prix = new Map();
    ui.copie = null; ui.copieImpossible = false; ui.erreurAppel = '';
    ui.resume = resumeAppel(rep, rangees, nomFournisseur);
    const ferme = (rep.articles ?? []).some((a) => a.ferme);
    if (ferme) { if (ctx.terminees) ctx.terminees.ouvert = true; if (ctx.historiqueEtat) ctx.historiqueEtat.ouvert = true; } // comme l'ancien cadre : on voit où la négociation est allée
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
      const corps = { ...vu, decision };
      await gestes.deciderHausse(corps);
      ui.envoi.hausse.delete(x.articleId);
      await apres(decision === 'a_negocier' ? 'Négociation ouverte.' : 'Nouveau prix accepté.', { recompter: true });
    } catch (e) {
      ui.envoi.hausse.delete(x.articleId);
      toast(e?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
      if (vivant()) repeindre();
      if (decision === 'a_negocier' && CODES_ECRAN_PERIME.includes(e?.code)) await recharger({ silencieux: true }); // le prix a changé : l'écran est relu
    }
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
    const formulaire = h('form', { class: 'nf-contact-form', dataset: { role: 'contact-formulaire' }, onsubmit: (ev) => { ev.preventDefault(); void surEnregistrer({ nom: nom.value, telephone: tel.value, email: mail.value, principal: principal?.checked === true }); } },
      nom, tel, mail, principal ? h('label', { class: 'nf-sous' }, principal, ' ', TEXTES_SIMPLE.principal) : null,
      h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'contact-annuler', TEXTES_SIMPLE.annuler, surAnnuler, { disabled: ui.envoi.contact }),
        h('button', { type: 'submit', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'contact-enregistrer' }, disabled: ui.envoi.contact }, 'Enregistrer')));
    formulaire.noValidate = true; // C6 : la porte contrôle l'adresse et dit pourquoi, pas une bulle du navigateur
    return formulaire;
  }
  function blocContacts(r) {
    const m = modeleContacts(r.contacts);
    const titre = h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.contactsTitre);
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
              if (await ecrireContact(() => gestes.modifierContact({ id: c.id, champs }), 'Contact enregistré.')) { ui.edition = null; ui.saisieEdition = null; }
            } }));
      }
      const tel = c.telephone ? (lienTel(c.telephone) ? h('a', { class: 'ct-lien', href: lienTel(c.telephone), dataset: { role: 'contact-tel' } }, c.telephone) : h('span', { dataset: { role: 'contact-tel' } }, c.telephone)) : null;
      const mail = c.email ? (lienMail(c.email) ? h('a', { class: 'ct-lien', href: lienMail(c.email), dataset: { role: 'contact-email' } }, c.email) : h('span', { dataset: { role: 'contact-email' } }, c.email)) : null;
      return h('li', { class: 'nf-contact-ligne', dataset: { role: 'contact', contact: c.id } },
        c.principal ? h('span', { class: 'ct-pastille ct-pastille-acceptee', dataset: { role: 'contact-principal' } }, `★ ${TEXTES_SIMPLE.principal}`) : null,
        h('b', {}, c.nom ?? 'Sans nom'), tel ? [' · ', tel] : null, mail ? [' · ', mail] : null,
        mail ? [' ', h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-copier-email' }, onclick: async () => { try { await navigator.clipboard.writeText(c.email); toast('Adresse copiée.'); } catch { toast(TEXTES_SIMPLE.copieImpossible, { type: 'erreur' }); } } }, TEXTES_SIMPLE.copierEmail)] : null,
        gestes ? h('span', { class: 'nf-contact-actions' },
          h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-modifier' }, onclick: () => { ui.edition = c.id; ui.saisieEdition = { nom: c.nom ?? '', telephone: c.telephone ?? '', email: c.email ?? '' }; ui.ajout = false; ui.erreurContact = ''; repeindre(); } }, 'Modifier'),
          !c.principal ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-rendre-principal' }, disabled: ui.envoi.contact, onclick: () => ecrireContact(() => gestes.modifierContact({ id: c.id, champs: { principal: true } }), 'Contact principal changé.') }, TEXTES_SIMPLE.rendrePrincipal) : null,
          h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-retirer' }, disabled: ui.envoi.contact, onclick: async () => {
            if (!(await confirmer('Retirer ce contact ?', `${c.nom ?? 'Ce contact'} ne sera plus proposé pour ce fournisseur. Tu confirmes ?`, { libelleOk: 'Retirer', danger: true }))) return;
            if (!(await ecrireContact(() => gestes.retirerContact({ id: c.id }), null))) return; // refusé : la phrase de la porte est dite, pas de « Contact retiré »
            toast('Contact retiré.', { duree: 8000, action: { libelle: 'Annuler', surClic: () => { void gestes.remettreContact({ id: c.id }).then(() => apres('Contact remis.')).catch((e) => toast(e?.message || 'Le contact n’a pas pu être remis.', { type: 'erreur' })); } } });
          } }, 'Retirer')) : null);
    };
    return h('div', { class: 'nf-contacts', dataset: { role: 'contacts' } }, titre,
      m.contacts.length ? h('ul', { class: 'nf-contacts-liste' }, m.contacts.map(carte)) : h('p', { dataset: { role: 'contacts-vide' } }, TEXTES_SIMPLE.aucunContact),
      ui.erreurContact ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'contact-erreur' } }, ui.erreurContact) : null,
      gestes ? (ui.ajout
        ? formulaireContact({ etat: ui.saisie, avecPrincipal: m.contacts.length > 0, surAnnuler: () => { ui.ajout = false; ui.erreurContact = ''; repeindre(); },
          surEnregistrer: async (s) => {
            const corps = corpsAjoutContact(fournisseurId, s);
            if (!corps) { ui.erreurContact = 'Donne au moins un nom, un téléphone ou un e-mail.'; repeindre(); return; }
            if (await ecrireContact(() => gestes.ajouterContact(corps), 'Contact ajouté.')) { ui.ajout = false; ui.saisie = { nom: '', telephone: '', email: '', principal: false }; }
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
  function blocPourToi(r, modele, enCours) {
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
      h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.pourToi),
      h('p', { dataset: { role: 'pour-toi-avoir' } }, `${TEXTES_CARNETS_ECRAN.avoir} : `, avoir.texte === null ? valeurManquante(avoir.raison, TEXTES_CARNETS_ECRAN.avoir)
        : [h('strong', {}, avoir.texte), avoir.sans ? ` · ${avoir.sans} sans calcul` : null, enCours.length ? [' ', detailAvoir(r, enCours)] : null]),
      moinsCher.length ? h('ul', { class: 'nf-encart-articles' }, moinsCher) : null,
      phraseNegociees(modele) ? h('p', { class: 'cs-note', dataset: { role: 'pour-toi-deja' } }, `Déjà négocié chez ce fournisseur : ${phraseNegociees(modele)}`) : null,
      autres.length ? h('ul', { class: 'nf-encart-articles', dataset: { role: 'pour-toi-autres' } }, autres.map((a) => h('li', {}, h('b', {}, a.nom), ' : ', a.depense ? `${a.depense}${modele.periode ? ` sur ${modele.periode} mois` : ''}` : a.nonLue ? 'dépense non lue' : 'aucune dépense'))) : null,
      bouton('bouton-secondaire', 'copier-pour-moi', [icone('copy', { taille: 16 }), TEXTES_SIMPLE.copierPourMoi], async () => { try { await navigator.clipboard.writeText(texte()); toast('Copié.'); } catch { toast(TEXTES_SIMPLE.copieImpossible, { type: 'erreur' }); } }));
  }

  // ---------------------------------------------------------------- le message à envoyer
  /** Le texte du message pour les articles cochés (vide si aucun). */
  // NGmsg (19/12/2026) : l'avoir du message est CELUI de « Avoir possible » du bloc « Pour toi seulement » : le même `modeleAvoirs` (vue v_avoirs_envisageables), ici pour les seuls articles cochés.
  const modeleAvoirsDe = (articles) => modeleAvoirs(articles.map((a) => ({ id: a.id, nom: a.nom })), rendu?.r?.avoirs);
  const texteDeArticles = (choisis, entreprise) => texteContactGroupe(choisis.map((a) => ({ id: a.id, ligne: ligneContact(a.ligne, a.d), hausse: a.hausse, factures: a.factures })), { entreprise, avoirs: modeleAvoirsDe(choisis) });
  const cochesDe = (o) => o.articles.filter((a) => o.coches.has(a.id));
  /**
   * Le message des articles cochés : { texte, notes }. Dès qu'un article a un carnet : le nouveau message (`messageCarnets`), et `notes` dit ce qui est à vérifier avant « Copier ». Aucun carnet
   * (négociations d'avant le nouveau calcul, base pas à jour, lecture en panne) : le message d'avant, jamais une zone vide.
   */
  function messageDesCoches(o) {
    const choisis = cochesDe(o), carnets = rendu?.r?.carnets;
    if (!choisis.length) return { texte: '', notes: [] };
    if (!choisis.some((a) => aUnCarnet(carnets, a.id))) return { texte: texteDeArticles(choisis, o.entreprise), notes: carnets?.lecture === 'ok' ? choisis.map((a) => ({ id: a.id, texte: `${a.nom} : ${TEXTES_CARNETS_ECRAN.ancienCalcul}` })) : [] };
    const m = messageCarnets(choisis.map((a) => { const carnet = carnets.parDecision.get(String(a.id)) ?? null; return { id: a.id, ligne: ligneContact(a.ligne, a.d), carnet, lignes: carnets.lignes.get(String(carnet?.carnet_id)) ?? [] }; }),
      { entreprise: o.entreprise, numeros: new Map([...carnets.factures].map(([id, f]) => [id, f.numero])) });
    const nomDe = new Map(choisis.map((a) => [a.id, a.nom]));
    return { texte: m.texte, notes: m.aVerifier.map((v) => ({ id: v.id, texte: `${nomDe.get(v.id)} : ${v.raison === 'sans_montant' ? TEXTES_CARNETS_ECRAN.montantInconnu : TEXTES_CARNETS_ECRAN.detailIncomplet}` })) };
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
    ui.message = { cle, phase: 'pret', articles: lus, coches: new Set(lus.map((a) => a.id)), entreprise, texte: '', fichiers: null, telechargements: new Set() }; // le texte est composé au dessin (`suivreTexte`)
    // La base a-t-elle la porte du réglage (156) ? Une lecture seule, une fois : sinon les cases s'éteignent (`guetter`) avant que la personne y tape.
    if (!ui.reglageEteint && !ui.porteVue && rendu?.r?.carnets?.lecture === 'ok' && !compteLecteur()) { ui.porteVue = true; void guetter((c) => gestes.suggerer(c))({ article_fournisseur_id: lus[0].articleId }).catch(() => {}); }
    void lireFichiers(ui.message); // la liste des factures se remplit toute seule : le message et « Copier » n'attendent pas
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
        h('p', { class: 'aide' }, TEXTES_FACTURES_CITEES.titre),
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
    suivreTexte(o);
    const zone = h('textarea', { class: 'champ ct-texte-suggere', rows: Math.min(18, Math.max(6, o.texte.split('\n').length + 1)), 'aria-label': TEXTES_SIMPLE.messageTitre, dataset: { role: 'texte-contact' } });
    zone.value = o.texte;
    zone.addEventListener('input', () => { o.texte = zone.value; o.retouche = true; });
    if (ui.copieImpossible) queueMicrotask(() => { if (zone.isConnected) { zone.focus(); zone.select(); } });
    const nbCoches = cochesDe(o).length;
    const copier = bouton('bouton-secondaire', 'copier-texte', [icone('copy', { taille: 16 }), 'Copier'], () => { void copierMessage(); });
    majCopier = () => {
      const reference = raisonCopierEteint(o, r);
      copier.disabled = ui.envoi.copie || nbCoches === 0 || r.journal?.appelDisponible !== true || Boolean(reference);
      copier.title = nbCoches === 0 ? 'Coche au moins un article.' : r.journal?.appelDisponible !== true ? TEXTES_SIMPLE.pasDisponible : reference ?? '';
    };
    const { notes } = messageDesCoches(o);
    const avoirsEcran = modeleAvoirsDe(o.articles);
    const cases = h('ul', { class: 'nf-encart-articles nf-encart-coches', dataset: { role: 'articles-contactes' } }, o.articles.map((a) => {
      const c = h('input', { type: 'checkbox', disabled: ui.envoi.copie, dataset: { role: 'case-article' } });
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
    majCopier();
    const noteContact = ui.copie ? h('p', { class: 'nf-bilan', role: 'status', dataset: { role: 'copie-notee' } }, TEXTES_SIMPLE.contacteNote, ' ',
      ui.copie.appelId ? bouton('bouton-secondaire', 'annuler-copie', TEXTES_SIMPLE.annuler, () => { void annulerCopie(); }, { disabled: ui.envoi.annul }) : null) : null;
    return h('div', { class: 'nf-message', dataset: { role: 'message' } },
      titreMessage, cases, zone,
      o.retouche ? h('p', { class: 'cs-note', dataset: { role: 'texte-retouche' } }, 'Tu as retouché le texte : il ne suit plus les cases cochées, ni les dates et les prix de référence. ',
        bouton('bouton-secondaire', 'recalculer-texte', 'Refaire le texte', () => { o.retouche = false; repeindre(); })) : null,
      notes.length ? h('div', { class: 'nf-a-verifier', role: 'note', dataset: { role: 'message-a-verifier' } }, notes.map((n) => h('p', { dataset: { decision: n.id } }, '⚠ ', n.texte))) : null,
      h('div', { dataset: { role: 'copier-message' } }, copier),
      ui.copieImpossible ? h('div', { dataset: { role: 'copie-impossible-bloc' } }, h('p', { class: 'cs-note', role: 'status', dataset: { role: 'copie-impossible' } }, TEXTES_SIMPLE.copieImpossible),
        bouton('bouton-principal', 'copie-faite', TEXTES_SIMPLE.jaiCopie, () => { void noterCopie(o.articles.filter((a) => o.coches.has(a.id)).map((a) => a.id)); }, { disabled: ui.envoi.copie || nbCoches === 0 })) : null,
      noteContact, blocFactures(o));
  }

  // ---------------------------------------------------------------- les lignes
  /** L'enjeu par an d'une hausse à décider : { montant, court, explication } ou { raison }, lu dans la base (170 : depuis le prix d'avant la hausse). */
  const perduDe = (annuels) => (id) => { const e = enjeuADecider(annuels, id); return e.valeur !== null ? { montant: e.valeur, court: e.court, explication: e.aCote } : { raison: e.raison }; };
  /** « Avoir demandé : 200,00 € » et « Enjeu par an (estimation) : ≈ 660 € ⓘ » d'un article en négociation, lus dans son carnet ; inconnu : « – ⓘ » avec la raison, jamais 0. */
  function montantsArticle(r, x) {
    const partie = (role, titre, m) => h('span', { dataset: { role, decision: x.id } }, m.valeur !== null && m.texte === TEXTES_CARNETS_ECRAN.pasDAvoir ? m.texte : [`${titre} : `, m.texte === null ? valeurManquante(m.raison, titre) : h('strong', {}, m.texte)],
      m.texte !== null && m.aCote ? [' ', iconeInfo(m.aCote, titre, { garderLignes: true })] : null);
    return h('div', { class: 'nf-carte-montants' }, partie('avoir-article', TEXTES_CARNETS_ECRAN.avoir, avoirDe(r.carnets, x.id)), partie('enjeu-article', TEXTES_CARNETS_ECRAN.enjeu, enjeuDe(r.carnets, x.id)), detailEnCours(r, x));
  }
  /** « +12 % » (rouge dès 5 %, avec un mot pour le lecteur d'écran) ; un prix qui manque : « – ⓘ » avec sa raison. */
  function cellulePourcent(avant, nouveau) {
    const t = textePourcent(pourcentHausse(avant, nouveau));
    if (!t) return valeurManquante(avant === null || avant === undefined ? TEXTES_SIMPLE.bulleAncienInconnu : TEXTES_SIMPLE.bulleNouveauInconnu, 'Pourcentage de hausse');
    return h('span', { class: `nf-pct${t.fort ? ' nf-pct-fort' : ''}`, title: t.fort ? TEXTES_ECRAN.hausseForte : null, dataset: { role: 'pourcent', fort: t.fort ? '1' : '0' } }, t.texte, t.fort ? h('span', { class: 'sr-only' }, ` (${TEXTES_ECRAN.hausseForte})`) : null);
  }
  /** Le détail d'un article en cours, dans un ⓘ : dernier prix, depuis quand, note, facture d'origine (22/12/2026 : ni prix moyen, ni moins cher ailleurs, ni surcoût sur un an). */
  function detailEnCours(r, x) {
    const reliee = r.carnets?.parDecision?.get(String(x.id))?.facture_id ?? null; // la facture du carnet ; sans carnet, celle de la négociation
    const facture = reliee ? { id: reliee, numero: r.carnets.factures.get(String(reliee))?.numero ?? null } : x.d?.facture_origine_id ? { id: x.d.facture_origine_id, numero: x.d.facture_origine_numero } : null;
    const note = x.d ? noteSuiviVisible(x.d) : null;
    return boutonVoirCalcul({ role: 'voir-detail-article', lien: TEXTES_SIMPLE.detail, contenu: [
      h('p', { class: 'cs-bulle-titre' }, x.nom),
      h('p', { class: 'nf-fait' }, 'Dernier prix ', x.r.dernier.prix ?? valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix'), x.r.dernier.prix && x.r.dernier.quand ? ` (${x.r.dernier.quand})` : null),
      x.r.depuis ? h('p', { class: 'nf-fait' }, x.r.depuis) : null,
      note ? h('p', { class: 'nf-note', dataset: { role: 'note-suivi' } }, `Note : ${note}`) : null,
      facture ? h('p', { class: 'nf-fait' }, `Facture n° ${numeroFacture(facture.numero)}`, ' · ', h('a', { class: 'ct-lien', href: lien(`achatsfactures/examiner/${facture.id}`), dataset: { role: 'ouvrir-facture' } }, 'Ouvrir la facture')) : null,
    ] });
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
  /** Un article en négociation : sa ligne de titre (nom, prix, %, pastille « à relancer »), ses deux montants, « détail » et son fil daté. `ex` : { a (état de l'article), maintenant, majFils }. */
  function carteArticle(x, r, ex) {
    const { a, maintenant, majFils } = ex;
    const journalLu = r.journal?.lu === true && r.journal.tronque !== true;
    const evenements = evenementsDeDecision(r.journal?.evenements, x.id);
    const facture = x.d?.facture_origine_id ? { id: x.d.facture_origine_id, numero: numeroFacture(x.d.facture_origine_numero) } : null;
    const decideLe = x.d?.decide_le ?? x.r.depuisLe;
    const dessinerFil = () => htmlFil(filArticle({ a, decideLe, facture, evenements: journalLu ? evenements : null, prixTape: lirePrixSaisi(brouillon.prix.get(x.id) ?? '').prix !== undefined, maintenant }), x.id);
    let fil = dessinerFil();
    majFils.push(() => { const neuf = dessinerFil(); fil.replaceWith(neuf); fil = neuf; });
    const relance = x.aRelancer === true ? h('span', { class: 'nf-relancer', dataset: { role: 'a-relancer' } }, `${TEXTES_SIMPLE.aRelancer} (${x.inactivite.jours} j)`) : null; // la pastille du Kanban
    const inconnu = x.aRelancer === null ? valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'Sans nouvelles depuis') : null;
    const carte = h('li', { class: 'nf-ligne-article nf-carte', dataset: { role: 'ligne-en-cours', decision: x.id, article: x.articleId ?? '', relancer: x.aRelancer === true ? '1' : '' } },
      h('div', { class: 'nf-carte-titre' },
        h('div', { class: 'nf-carte-gauche' }, h('b', { class: 'nf-nom' }, x.nom), ' ', flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite }), ' ', cellulePourcent(x.ancien, x.nouveau),
          relance ? [' ', relance] : null, inconnu ? [' ', inconnu] : null)),
      montantsArticle(r, x),
      fil);
    return carte;
  }
  /** Une ligne du tableau « À décider » : article, prix avant → après, %, enjeu par an, « Négocier » et « Accepter ». */
  function ligneNouvelle(x) {
    const grise = !gestes || !x.etat || ui.envoi.hausse.has(x.articleId);
    const raison = !x.etat ? TEXTES_SIMPLE.pasDisponible : null;
    const avant = x.obtenu !== null ? x.obtenu : x.ancien;
    return h('tr', { class: 'nf-ligne-tableau', dataset: { role: 'ligne-nouvelle-hausse', article: x.articleId } },
      h('td', { class: 'nf-col-nom' }, h('b', { class: 'nf-nom' }, x.nom)),
      h('td', { class: 'nf-col-prix' }, x.obtenu !== null ? h('span', { dataset: { role: 'obtenu-facture' } }, `obtenu ${prixParUnite(x.obtenu, x.unite)} → facturé `, x.nouveau !== null ? prixEuro(x.nouveau) : valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Prix facturé'))
        : flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite })),
      h('td', { class: 'nf-col-pct' }, cellulePourcent(avant, x.nouveau)),
      h('td', { class: 'nf-col-perdu', dataset: { role: 'hausse-article', article: x.articleId } },
        x.perdu?.montant !== undefined && x.perdu.montant !== null ? [h('strong', {}, texteEnjeu(x.perdu.montant)), calculEnjeu(x.perdu)] : valeurManquante(x.perdu?.raison || TEXTES_SIMPLE.bulleNouveauInconnu, TEXTES_CARNETS_ECRAN.enjeu)),
      h('td', { class: 'nf-col-actions' },
        bouton('bouton-principal', 'negocier-hausse', TEXTES_SIMPLE.negocier, () => { void decider(x, 'a_negocier'); }, { disabled: grise, title: raison }),
        ' ', bouton('bouton-secondaire', 'accepter-hausse', TEXTES_SIMPLE.accepter, () => { void decider(x, 'acceptee'); }, { disabled: grise, title: raison })));
  }
  const tableauHausses = (lignes, role) => h('table', { class: 'nf-tableau', dataset: { role } },
    h('thead', {}, h('tr', {}, h('th', {}, TEXTES_ECRAN.colArticle), h('th', {}, TEXTES_ECRAN.colPrix), h('th', {}, TEXTES_ECRAN.colPct), h('th', { class: 'nf-col-perdu' }, TEXTES_ECRAN.colPerdu), h('th', {}, h('span', { class: 'sr-only' }, 'Gestes')))),
    h('tbody', {}, lignes.map(ligneNouvelle)));

  // ---------------------------------------------------------------- la note d'appel, le score
  function blocNote(r, enCours, appelDisponible, nomFournisseur, { majFils, details }) {
    const rangees = enCours.map((x) => ({ id: x.id, nom: x.nom }));
    const un = enCours.length === 1;
    const note = h('textarea', { class: 'champ', rows: 3, 'aria-label': TEXTES_SIMPLE.noteQuestion, dataset: { role: 'note-appel' } });
    note.value = brouillon.note;
    const valider = bouton('bouton-principal', 'enregistrer-appel', libelleBouton(rangees, brouillon.prix), () => { void enregistrerAppel(rangees, nomFournisseur); });
    const raison = h('p', { class: 'cs-note', role: 'status', dataset: { role: 'raison-enregistrer' } });
    const zoneAvert = h('div', { dataset: { role: 'avertissements-appel' } });
    const zoneScore = h('div', { class: 'nf-score-zone', dataset: { role: 'score-zone' } });
    /** Les trois cases « Avant / Il voulait / Tu obtiens » d'un article dont un prix valide est tapé : un aperçu (le chiffre définitif est calculé à l'enregistrement). */
    const scoreHtml = (x, tape) => {
      const quantite = details ? quantiteAn(String(x.articleId), negociationDArticle(details.negos, String(x.articleId)), details) : { raison: RAISONS_MONTANT.nonLu };
      const s = scoreNegociation({ avant: x.ancien, voulait: x.nouveau, tape, quantite });
      const gagne = texteGagne(s);
      return h('div', { class: 'nf-score', dataset: { role: 'score-ligne', decision: x.id } },
        un ? null : h('p', { class: 'nf-legende-titre' }, x.nom),
        h('div', { class: 'nf-score-cases' },
          h('div', { class: 'nf-score-case', dataset: { role: 'score-avant' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.avant), h('strong', {}, s.avant !== null ? prixEuro(s.avant) : valeurManquante(TEXTES_SIMPLE.bulleAncienInconnu, 'Prix d’avant'))),
          h('div', { class: 'nf-score-case', dataset: { role: 'score-voulait' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.voulait), h('strong', {}, s.voulait !== null ? prixEuro(s.voulait) : valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Prix actuel'))),
          h('div', { class: 'nf-score-case nf-score-obtient', dataset: { role: 'score-obtient' } }, h('span', { class: 'nf-sous' }, TEXTES_ECRAN.obtient), h('strong', {}, prixEuro(tape)),
            h('span', { class: 'nf-sous', dataset: { role: 'score-gagne' } }, gagne ?? valeurManquante(s.raisonGagne, 'Gagné par an'), gagne ? [' ', iconeInfo(s.bulleGagne, 'Gagné par an')] : null))));
    };
    const majEtat = () => {
      const e = etatEnregistrer({ note: brouillon.note, rangees, saisies: brouillon.prix, envoi: ui.envoi.appel, disponible: Boolean(gestes) && appelDisponible });
      valider.disabled = !e.actif || ui.envoi.appel;
      valider.title = e.raison || '';
      valider.textContent = libelleBouton(rangees, brouillon.prix);
      raison.textContent = e.raison;
      zoneAvert.replaceChildren(...avertissementsPrix(rangees, brouillon.prix).map((a) => h('p', { class: 'nf-avertissement', role: 'note', dataset: { role: 'avertissement-prix', decision: a.id } },
        '⚠ En enregistrant, la négociation du ', h('strong', {}, a.nom), ' sera fermée à ', h('strong', {}, a.prixTexte), '. Il ne sera plus dans tes négociations.')));
      zoneScore.replaceChildren(...enCours.flatMap((x) => { const p = lirePrixSaisi(brouillon.prix.get(x.id) ?? ''); return p.prix === undefined ? [] : [scoreHtml(x, p.prix)]; }));
      for (const maj of majFils) maj(); // la ligne du jour du fil dit « Sa réponse » dès qu'un prix est tapé
    };
    note.addEventListener('input', () => { brouillon.note = note.value; majEtat(); });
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

  // ---------------------------------------------------------------- l'historique : un tiroir toujours là, replié, avec son nombre
  function blocHistorique(r) {
    const tiroir = (titre, corps) => aides.tiroir({ classe: 'nf-historique', role: 'negociation-historique', titre, etat: ctx.historiqueEtat }, corps);
    if (!r.journal?.lu) return tiroir(TEXTES_SIMPLE.historique, h('p', { dataset: { role: 'historique-non-lu' } }, valeurManquante(TEXTES_ECRAN.historiqueNonLu, TEXTES_SIMPLE.historique)));
    const lignes = historiqueParAppel(r.journal.evenements, r.lignes);
    const titre = `${TEXTES_SIMPLE.historique} (${lignes.length})`;
    if (!lignes.length) return tiroir(titre, h('p', { class: 'nf-vide', dataset: { role: 'historique-vide' } }, TEXTES_ECRAN.historiqueVide));
    const visibles = lignes.slice(0, 3), autres = lignes.slice(3);
    const item = (e) => h('li', { dataset: { role: 'historique-ligne', type: e.type } }, e.quand ? `${e.quand} · ` : '', e.auteur ? `${e.auteur} : ` : '', e.phrase);
    return tiroir(titre, [h('ul', { class: 'nf-historique-liste' }, visibles.map(item)),
      autres.length ? h('details', { class: 'nf-historique-suite', dataset: { role: 'historique-suite' } }, h('summary', {}, TEXTES_SIMPLE.voirAutres(autres.length)), h('ul', { class: 'nf-historique-liste' }, autres.map(item))) : null,
      r.journal.tronque ? h('p', { class: 'cs-note', dataset: { role: 'historique-tronque' } }, 'Seuls les événements les plus récents sont affichés.') : null]);
  }

  // ---------------------------------------------------------------- le haut de l'écran : deux cases de deux montants, trois étapes, « À faire maintenant »
  /** Une case : un montant depuis la date de référence (ou le 1er janvier) et l'enjeu par an. `t` : { montant, enjeu } (`totauxEnCours`, `totauxADecider`) ; `manque` : la raison quand rien n'a pu être compté. */
  /** Le calcul de l'enjeu, écrit sous le montant (« 2,00 € de plus × 150 palettes ») ; un clic le raconte en entier, sur place, une phrase par ligne (enjeu-mots.js). Pas de ⓘ de plus (peu de ⓘ à l'écran). */
  function calculEnjeu({ court, explication }) {
    return court === null ? h('span', { class: 'nf-calcul-enjeu nf-sous' }, 'pas plus cher qu’avant')
      : h('details', { class: 'nf-calcul-enjeu nf-sous', dataset: { role: 'calcul-enjeu' } }, h('summary', { title: 'Voir le calcul' }, court), explication.split('\n').map((l) => h('p', {}, l)));
  }
  function caseChiffre({ cle, titre, t, ligne, phrase, phraseEnjeu, role, manque = null }) {
    const valeurDe = (m, nom) => (manque || m.texte === null ? valeurManquante(manque ?? m.raison, nom) : [h('strong', {}, m.texte), m.sans ? h('span', { class: 'nf-sans-calcul' }, ` · ${m.sans} sans calcul`) : null]);
    return h('div', { class: `nf-chiffre-case nf-chiffre-case-${cle}`, dataset: { role } },
      h('p', { class: 'nf-chiffre-titre' }, titre), h('p', { class: 'nf-chiffre-gros' }, valeurDe(t.montant, titre)),
      h('p', { class: 'nf-chiffre-enjeu', dataset: { role: 'chiffre-enjeu' } }, h('span', { class: 'nf-chiffre-titre' }, `${TEXTES_CARNETS_ECRAN.enjeu} : `), valeurDe(t.enjeu, TEXTES_CARNETS_ECRAN.enjeu),),
      h('p', { class: 'nf-chiffre-ligne nf-sous' }, ligne ?? '', manque ? null : [' ', iconeInfo(`${titre} : ${bulleTotal(phrase, t.montant)}\n${TEXTES_CARNETS_ECRAN.enjeu} : ${bulleTotal(phraseEnjeu, t.enjeu)}`, titre, { garderLignes: true })]));
  }
  function barreEtapes(etapes) {
    return h('ol', { class: 'nf-etapes', dataset: { role: 'etapes' } }, etapes.map((e) => {
      const ligne = e.ligne !== null && e.ligne !== undefined ? e.ligne : valeurManquante(e.manque, e.titre);
      return h('li', { class: `nf-etape nf-etape-${e.etat}`, dataset: { role: 'etape', numero: String(e.numero), etat: e.etat } },
        h('span', { class: 'nf-etape-rond', 'aria-hidden': 'true' }, String(e.numero)),
        h('span', { class: 'nf-etape-titre' }, e.titre, e.mot ? h('span', { class: 'sr-only' }, ` (${e.mot})`) : null),
        h('span', { class: 'nf-etape-ligne nf-sous' }, ligne));
    }));
  }
  function bandeauAction(action) {
    const faire = {
      // Les trois gestes défilent de la même façon (NGmsg.13) : le haut de la cible se pose SOUS le bandeau fixe de la page (marge `scroll-margin-top` de css/achatscommun.css), jamais dessous.
      contacter: () => { ui.ouvert = true; repeindre(); queueMicrotask(() => racine?.querySelector('[data-role="encart-contact"]')?.scrollIntoView?.({ block: 'start' })); },
      commencer: () => { const cible = racine?.querySelector('[data-role="a-decider-tableau"]'); cible?.scrollIntoView?.({ block: 'start' }); racine?.querySelector('[data-action="negocier-hausse"]:not([disabled])')?.focus({ preventScroll: true }); },
      noter: () => { const zone = racine?.querySelector('[data-role="note-appel"]'); zone?.scrollIntoView?.({ block: 'start' }); zone?.focus({ preventScroll: true }); },
    };
    return h('div', { class: `nf-bandeau nf-bandeau-${action.cle}`, dataset: { role: 'a-faire', action: action.cle } },
      h('span', { class: 'nf-bandeau-icone', 'aria-hidden': 'true' }, action.cle === 'rien' ? '✓' : '👉'),
      h('div', { class: 'nf-bandeau-texte' },
        h('p', { class: 'nf-bandeau-phrase' }, action.cle === 'inconnu' ? [TEXTES_ECRAN.faireMaintenant, valeurManquante(action.ligneManque, 'À faire maintenant')] : action.phrase),
        action.ligne || (action.ligneManque && action.cle !== 'inconnu') ? h('p', { class: 'nf-bandeau-ligne nf-sous' }, action.ligne, action.ligneManque && action.cle !== 'inconnu' ? [' ', valeurManquante(action.ligneManque, 'À relancer le')] : null) : null),
      action.bouton ? bouton('bouton-principal', `faire-${action.bouton.geste}`, action.bouton.libelle, faire[action.bouton.geste]) : null);
  }

  // ---------------------------------------------------------------- le tout
  let racine = null; // le cadre dessiné en dernier (pour « Commencer ↓ » et « Noter sa réponse ↓ »)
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
    const appelDisponible = r.journal?.appelDisponible === true;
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
    const etapes = etapesNegociation({ articles: etats, decider: resumeDecider, action });
    const aDecider = statuts?.a_decider?.length ?? 0;
    // Rien en cours, et on le SAIT (les statuts ont été lus) : ni hausse à décider ni négociation.
    const rien = Boolean(r.hausse) && !aDecider && modele.nbANegocier === 0;
    const histo = blocHistorique(r);
    const majFils = [];
    const enfants = [];
    if (ui.resume) {
      enfants.push(h('div', { class: 'nf-bilan', role: 'status', dataset: { role: 'resume-appel' } },
        h('p', {}, TEXTES_SIMPLE.enregistre, ' ', ui.resume.phrases.join(' ')),
        ui.resume.plusRien ? h('p', { dataset: { role: 'plus-rien' } }, ui.resume.texteRien) : null));
    }
    // 1. les deux cases ; 2. les trois étapes ; 3. « À faire maintenant »
    enfants.push(h('div', { class: 'nf-chiffres', dataset: { role: 'deux-chiffres' } },
      caseChiffre({ cle: 'cours', titre: TEXTES_CARNETS_ECRAN.titreCours, t: totalCours, ligne: ligneChiffreCours(etats), phrase: TEXTES_CARNETS_ECRAN.bulleAvoir, phraseEnjeu: TEXTES_CARNETS_ECRAN.bulleEnjeuCours, role: 'chiffre-en-cours' }),
      caseChiffre({ cle: 'autres', titre: TEXTES_CARNETS_ECRAN.titreADecider(r.annuels?.depuis), t: totalADecider, ligne: r.hausse ? ligneChiffreAutres(aDecider) : null, phrase: TEXTES_CARNETS_ECRAN.bulleCout, phraseEnjeu: TEXTES_CARNETS_ECRAN.bulleEnjeuDecider,
        role: 'chiffre-a-decider', manque: r.hausse ? null : TEXTES_ECRAN.statutsNonLus })));
    if (r.carnets?.lecture === 'panne' || r.annuels?.lecture === 'panne' || r.annuels?.enjeux?.lecture === 'panne') enfants.push(h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'carnets-panne' } }, MOTS_COUT_HAUSSES.lecture_impossible, ' ',
      bouton('bouton-secondaire', 'reessayer-carnets', TEXTES_FACTURES_CITEES.reessayer, async () => { if (!(await recharger({ silencieux: true })) && vivant()) toast(MOTS_COUT_HAUSSES.lecture_impossible, { type: 'erreur' }); })));
    if (rien && !ui.resume?.plusRien) enfants.push(h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES_SIMPLE.vide));
    enfants.push(barreEtapes(etapes), bandeauAction(action));
    // 4. « En négociation (N) » : le bouton « Contacter le fournisseur » est TOUJOURS là (même sans article : on peut appeler pour autre chose). Il ouvre contacts, « Pour toi seulement » et le message.
    const jauneContact = action.cle === 'contacter' || action.cle === 'relancer';
    const panneau = ui.ouvert ? h('div', { class: 'nf-encart', dataset: { role: 'encart-contact' } }, [blocContacts(r), ...(rien ? [] : [blocPourToi(r, modele, enCours), blocMessage(r, articlesDuMessage(enCours), nom)])]) : null;
    const cartes = enCours.map((x, i) => carteArticle(x, r, { a: etats[i], maintenant, majFils }));
    enfants.push(h('div', { class: 'nf-section nf-en-negociation', dataset: { role: 'en-cours' } },
      h('div', { class: 'nf-section-tete' }, h('p', { class: 'nf-section-titre', dataset: { role: 'titre-en-negociation' } }, `${TEXTES_ECRAN.titreEnCours} (${enCours.length})`),
        bouton(jauneContact ? 'bouton-principal' : 'bouton-secondaire', 'contacter-groupe', TEXTES_SIMPLE.contacter, () => { ui.ouvert = !ui.ouvert; repeindre(); }, { 'aria-expanded': String(ui.ouvert) })),
      ...montantsChanges(r.carnets, enCours.map((x) => x.id)).map((t) => h('p', { class: 'nf-avertissement', role: 'note', dataset: { role: 'montant-change' } }, '⚠ ', t)),
      panneau,
      enCours.length ? h('ul', { class: 'nf-lignes-articles' }, cartes) : h('p', { class: 'nf-vide', dataset: { role: 'en-cours-vide' } }, TEXTES_ECRAN.aucunArticleCadre),
      enCours.length ? blocNote(r, enCours, appelDisponible, nom, { majFils, details }) : null));
    // 5. « À décider (N) · triées par enjeu par an » : un seul tableau, les plus grosses en haut
    if (nouvelles.length) {
      enfants.push(h('div', { class: 'nf-section nf-a-decider', dataset: { role: 'nouvelles-hausses' } },
        h('p', { class: 'nf-section-titre', dataset: { role: 'titre-a-decider' } }, `${TEXTES_ECRAN.titreADecider} (${nouvelles.length}) · ${TEXTES_ECRAN.triADecider}`),
        h('div', { dataset: { role: 'a-decider-tableau' } }, tableauHausses(resumeDecider.lignes, 'tableau-a-decider'))));
    } else if (!r.hausse && !rien) {
      enfants.push(h('p', { class: 'nf-a-decider', dataset: { role: 'a-decider' } }, 'Hausses à décider : ', valeurManquante(TEXTES_ECRAN.statutsNonLus, 'Hausses à décider')));
    } else {
      enfants.push(h('div', { class: 'nf-section nf-a-decider', dataset: { role: 'nouvelles-hausses-vide' } }, h('p', { class: 'nf-section-titre' }, `${TEXTES_ECRAN.titreADecider} (0)`), h('p', { class: 'nf-vide', dataset: { role: 'aucune-hausse' } }, TEXTES_ECRAN.aucuneHausseCadre)));
    }
    enfants.push(h('div', { class: 'nf-tiroirs' }, aides.blocTerminees(terminees, modele, { etat: ctx.terminees, surChanger: gestes ? ctx.changer : null }), histo));
    const aRelancer = enCours.filter((e) => e.aRelancer === true).length;
    const resume = rien ? (terminees.length ? `aucune en cours · ${terminees.length} terminée${terminees.length > 1 ? 's' : ''}` : 'aucune négociation')
      : [enCours.length ? `${enCours.length} en cours` : null, aRelancer ? `${aRelancer} à relancer` : null, aDecider ? `${aDecider} à décider` : null].filter(Boolean).join(' · ') || 'aucune en cours';
    racine = h('div', { class: 'nf-ecran', dataset: { role: 'ecran-negociation' } }, enfants);
    return { enfants: [racine], resume, rien, carte: { nbEnCours: enCours.length, chiffres: chiffresCarte({ lu: Boolean(r.hausse), enCours: totalCours, aDecider: totalADecider }) } }; // `carte` : ce que résume la carte « Négociations » de la fiche fournisseur (20/12/2026)
  }
  return { rendre, etat: ui, brouillon, dernier: () => rendu };
}
