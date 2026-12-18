// Code partagé des modules Achats (fiche fournisseur, négociation simplifiée, PR N3, 11/12/2026) : l'AFFICHAGE du corps du cadre « Négociations chez ce fournisseur » d'après les dessins
// validés « parcours complet » (étapes 1 à 8) : la phrase du coût des hausses, « Contacter le fournisseur » (contacts, « Pour toi seulement », message à copier), « En cours » (une ligne par
// article, les plus en retard d'abord), « Nouvelle hausse » (Négocier / Accepter), la note d'appel toujours ouverte (une note, un prix par article), le résumé après « Enregistrer »,
// « Négociations terminées » et « Historique ». Aucun calcul : la date de relance vient de la porte (`a_relancer_le`), les chiffres de la base, les mots de negociation-fournisseur-simple.js.
// L'état (brouillon de la note et des prix, panneau ouvert, bandeau « C'est noté ») vit ici, par fournisseur : le cadre peut se redessiner sans rien perdre ; un brouillon n'est effacé
// qu'après un enregistrement réussi. Une écriture grise ses boutons dès le clic et jusqu'à la réponse de la porte (un double clic n'envoie qu'UN appel).
import { h, valeurManquante, toast, confirmer, icone, iconeInfo } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from './negociations.js';
import { prixParUnite, libelleUniteAchat } from './unite-achat.js';
import { formater } from './formats-prix.js';
import { hausseFournisseur, hausseArticle, celluleHausse, LIBELLE_HAUSSE, bulleHausse, RAISONS_MONTANT, raisonHausse } from './hausse-an.js';
import { TEXTES, libelleMoyenTexte, phraseNegociees, bullesSurcout } from './negociation-fournisseur.js';
import { texteContactGroupe, texteAppel } from './negociation-fournisseur-contact.js';
import { ligneContact } from './negociation-fournisseur-suivi.js';
import { chiffreAvoir, modeleAvoirs } from './negociation-fournisseur-avoir.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { prixEnvoye } from './qui-quand.js';
import { noteSuiviVisible, numeroFacture, TITRE_REMPLACER, PHRASE_REMPLACEMENT } from './a-negocier.js';
import {
  TEXTES_SIMPLE, montantPhrase, modeleContacts, lienTel, lienMail, corpsAjoutContact, champsModifContact, lignesEnCours, lignesNouvellesHausses, nomsDesArticles, articlesDuMessage,
  avertissementsPrix, etatEnregistrer, corpsAppel, resumeAppel, historiqueParAppel, evenementsDeDecision,
} from './negociation-fournisseur-simple.js';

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
 * surGeste(), changer(t) (fenêtre « Changer le prix »), terminees ({ ouvert }), historiqueEtat ({ ouvert }), aides: { blocTerminees, tiroir, infoBulle, comparaison } }.
 * Rend { rendre(r, { modele, lignes, terminees }) → { enfants, resume } }.
 */
export function creerCorpsSimple(ctx) {
  const { fournisseurId, gestes, vivant, repeindre, recharger, surGeste, aides } = ctx;
  const brouillon = { note: '', prix: new Map() }; // gardé par fournisseur jusqu'à un enregistrement réussi
  const ui = {
    ouvert: false, // le panneau « Contacter le fournisseur »
    ajout: false, edition: null, saisie: { nom: '', telephone: '', email: '', principal: false }, saisieEdition: null, erreurContact: '', // la saisie d'un contact vit ici, à chaque frappe (ajout ET modification)
    message: null, // { cle, phase: 'preparation' | 'pret', texte, articles }
    copie: null, // { appelId, ids } : le bandeau « C'est noté » (avec « Annuler » seulement s'il y a un appelId)
    copieImpossible: false, resume: null, erreurAppel: '',
    envoi: { appel: false, copie: false, annul: false, contact: false, hausse: new Set() },
  };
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
    if (!o || o.phase !== 'pret' || !choisis.length || ui.envoi.copie) return;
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
    if (decision === 'a_negocier' && x.remplace && !(await confirmer(TITRE_REMPLACER, PHRASE_REMPLACEMENT, { libelleOk: TEXTES_SIMPLE.negocier }))) return;
    ui.resume = null;
    ui.envoi.hausse.add(x.articleId);
    repeindre();
    try {
      const corps = { article_fournisseur_id: x.etat.article_fournisseur_id, decision, date_prix_dernier: x.etat.date_dernier, prix_dernier: prixEnvoye(x.etat.prix_dernier) };
      await gestes.deciderHausse(corps);
      ui.envoi.hausse.delete(x.articleId);
      await apres(decision === 'a_negocier' ? 'Négociation ouverte.' : 'Nouveau prix accepté.', { recompter: true });
    } catch (e) {
      ui.envoi.hausse.delete(x.articleId);
      toast(e?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
      if (vivant()) repeindre();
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
          !c.principal ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'contact-rendre-principal' }, disabled: ui.envoi.contact, onclick: () => { void ecrireContact(() => gestes.modifierContact({ id: c.id, champs: { principal: true } }), 'Contact principal changé.'); } }, TEXTES_SIMPLE.rendrePrincipal) : null,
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
  /** Le ⓘ du surcoût (gardé de l'ancien cadre) : le calcul au dernier prix et au prix moyen, ligne par ligne. */
  const detailSurcout = (modele) => {
    const calculs = bullesSurcout(modele);
    return boutonVoirCalcul({ role: 'voir-calcul-surcout', contenu: [h('p', { class: 'cs-note' }, TEXTES.introSurcout), ...aides.contenuBulle(calculs.dernier, 'surcout-dernier'), ...aides.contenuBulle(calculs.moyen, 'surcout-moyen')] });
  };
  function blocPourToi(r, modele, enCours) {
    const avoir = chiffreAvoir(modeleAvoirs(modele.aNegocier, r.avoirs));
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
    const sc = modele.surcout;
    const memeRaisonSurcout = !sc.dernier && !sc.moyen && sc.raisonDernier && sc.raisonDernier === sc.raisonMoyen;
    const surcout = modele.surcout.dernier ?? null;
    const autres = modele.autres ?? [];
    const texte = () => texteAppel(modele, { nom: r.nom });
    return h('div', { class: 'nf-pour-toi', dataset: { role: 'pour-toi' } },
      h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.pourToi),
      h('p', { dataset: { role: 'pour-toi-avoir' } }, 'Avoir possible : ', avoir.valeur, avoir.info ? [' ', avoir.info] : null),
      memeRaisonSurcout
        ? h('p', { dataset: { role: 'pour-toi-surcout' } }, 'Surcoût sur un an : ', valeurManquante(sc.raisonDernier ?? TEXTES.sansRaison, 'Surcoût sur un an'))
        : h('p', { dataset: { role: 'pour-toi-surcout' } }, 'Surcoût sur un an : ', surcout ?? valeurManquante(sc.raisonDernier ?? TEXTES.sansRaison, 'Surcoût sur un an'), ` (${libelleMoyenTexte(modele.mois)} : `, sc.moyen ?? valeurManquante(sc.raisonMoyen ?? TEXTES.sansRaison, 'Surcoût au prix moyen'), ')',
          surcout || sc.moyen ? [' ', detailSurcout(modele)] : null),
      moinsCher.length ? h('ul', { class: 'nf-encart-articles' }, moinsCher) : null,
      phraseNegociees(modele) ? h('p', { class: 'cs-note', dataset: { role: 'pour-toi-deja' } }, `Déjà négocié chez ce fournisseur : ${phraseNegociees(modele)}`) : null,
      autres.length ? h('ul', { class: 'nf-encart-articles', dataset: { role: 'pour-toi-autres' } }, autres.map((a) => h('li', {}, h('b', {}, a.nom), ' : ', a.depense ? `${a.depense}${modele.periode ? ` sur ${modele.periode} mois` : ''}` : a.nonLue ? 'dépense non lue' : 'aucune dépense'))) : null,
      bouton('bouton-secondaire', 'copier-pour-moi', [icone('copy', { taille: 16 }), TEXTES_SIMPLE.copierPourMoi], async () => { try { await navigator.clipboard.writeText(texte()); toast('Copié.'); } catch { toast(TEXTES_SIMPLE.copieImpossible, { type: 'erreur' }); } }));
  }

  // ---------------------------------------------------------------- le message à envoyer
  /** Le texte du message pour les articles cochés (vide si aucun). */
  const texteDesCoches = (o) => {
    const choisis = o.articles.filter((a) => o.coches.has(a.id));
    return choisis.length ? texteContactGroupe(choisis.map((a) => ({ ligne: ligneContact(a.ligne, a.d), hausse: a.hausse })), { entreprise: o.entreprise }) : '';
  };
  async function preparerMessage(cle, articles, nomEntreprise) {
    const [entreprise, lus] = await Promise.all([nomEntreprise(), Promise.all(articles.map(async (a) => {
      const [agence, hausse] = await Promise.all([gestes.lireAgence(a.d.facture_origine_id), a.d.facture_origine_id ? null : gestes.lireHausse(a.ligne.article_fournisseur_id)]);
      return { id: a.id, nom: a.nom, ligne: a.ligne, d: a.d, agence, hausse };
    }))]).catch(() => [null, null]);
    if (ui.message?.cle !== cle || !vivant()) return;
    if (!lus) { ui.message = { cle, phase: 'echec', texte: '', articles: [], coches: new Set() }; repeindre(); return; } // « pas disponible » : jamais une zone vide
    ui.message = { cle, phase: 'pret', articles: lus, coches: new Set(lus.map((a) => a.id)), entreprise, texte: texteContactGroupe(lus.map((a) => ({ ligne: ligneContact(a.ligne, a.d), hausse: a.hausse })), { entreprise }) };
    repeindre();
  }
  function blocMessage(r, articles, nomFournisseur) {
    const titreMessage = h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre);
    if (!gestes) return h('div', { class: 'nf-message', dataset: { role: 'message' } }, titreMessage, h('p', { dataset: { role: 'message-indisponible' } }, valeurManquante('Pas disponible ici : ce cadre est en lecture seule.', 'Message')));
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
    const zone = h('textarea', { class: 'champ ct-texte-suggere', rows: Math.min(18, Math.max(6, o.texte.split('\n').length + 1)), 'aria-label': TEXTES_SIMPLE.messageTitre, dataset: { role: 'texte-contact' } });
    zone.value = o.texte;
    zone.addEventListener('input', () => { o.texte = zone.value; o.retouche = true; });
    if (ui.copieImpossible) queueMicrotask(() => { if (zone.isConnected) { zone.focus(); zone.select(); } });
    const nbCoches = o.articles.filter((a) => o.coches.has(a.id)).length;
    const copier = bouton('bouton-secondaire', 'copier-texte', [icone('copy', { taille: 16 }), 'Copier'], () => { void copierMessage(); }, { disabled: !gestes || ui.envoi.copie || nbCoches === 0 || r.journal?.appelDisponible !== true, title: nbCoches === 0 ? 'Coche au moins un article.' : r.journal?.appelDisponible !== true ? TEXTES_SIMPLE.pasDisponible : null });
    const cases = h('ul', { class: 'nf-encart-articles nf-encart-coches', dataset: { role: 'articles-contactes' } }, o.articles.map((a) => {
      const c = h('input', { type: 'checkbox', disabled: ui.envoi.copie, dataset: { role: 'case-article' } });
      c.checked = o.coches.has(a.id);
      c.addEventListener('change', () => {
        if (c.checked) o.coches.add(a.id); else o.coches.delete(a.id);
        if (!o.retouche) o.texte = texteDesCoches(o); // un texte retouché à la main n'est jamais écrasé : l'avertissement dit comment le refaire
        ui.copieImpossible = false; repeindre();
      });
      return h('li', { dataset: { decision: a.id } }, h('label', {}, c, ' ', h('b', {}, a.nom)));
    }));
    const noteContact = ui.copie ? h('p', { class: 'nf-bilan', role: 'status', dataset: { role: 'copie-notee' } }, TEXTES_SIMPLE.contacteNote, ' ',
      ui.copie.appelId ? bouton('bouton-secondaire', 'annuler-copie', TEXTES_SIMPLE.annuler, () => { void annulerCopie(); }, { disabled: ui.envoi.annul }) : null) : null;
    return h('div', { class: 'nf-message', dataset: { role: 'message' } },
      h('div', { class: 'nf-encart-tete' }, h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.messageTitre), copier),
      cases, zone,
      o.retouche ? h('p', { class: 'cs-note', dataset: { role: 'texte-retouche' } }, 'Tu as retouché le texte : il ne suit plus les cases cochées. ',
        bouton('bouton-secondaire', 'recalculer-texte', 'Refaire le texte', () => { o.texte = texteDesCoches(o); o.retouche = false; repeindre(); })) : null,
      ui.copieImpossible ? h('div', { dataset: { role: 'copie-impossible-bloc' } }, h('p', { class: 'cs-note', role: 'status', dataset: { role: 'copie-impossible' } }, TEXTES_SIMPLE.copieImpossible),
        bouton('bouton-principal', 'copie-faite', TEXTES_SIMPLE.jaiCopie, () => { void noterCopie(o.articles.filter((a) => o.coches.has(a.id)).map((a) => a.id)); }, { disabled: ui.envoi.copie || nbCoches === 0 })) : null,
      noteContact);
  }

  // ---------------------------------------------------------------- les lignes
  /** « Hausse sur un an : ≈ 100 € » d'un article (la même case que sa carte de Prix en hausse) ; sans la lecture des statuts : rien (le cadre le dit déjà en haut). */
  function hausseDeLArticle(r, articleId, decisionId = null) {
    if (!r.hausse || !articleId) return null;
    const statut = Object.entries(r.hausse.ligne?.statuts ?? {}).find(([, l]) => l.some((a) => String(a.id) === String(articleId)))?.[0];
    return h('span', { class: 'nf-sous', dataset: { role: 'hausse-article', article: String(articleId), ...(decisionId ? { decision: String(decisionId) } : {}) } }, `${LIBELLE_HAUSSE} : `, celluleHausse(hausseArticle(statut, articleId, r.hausse.details)));
  }
  /** Le détail d'un article en cours, dans un ⓘ : dernier prix, moins cher ailleurs, note, origine. */
  function detailEnCours(x, modele, r) {
    const note = x.d ? noteSuiviVisible(x.d) : null;
    return boutonVoirCalcul({ role: 'voir-detail-article', lien: TEXTES_SIMPLE.detail, contenu: [
      h('p', { class: 'cs-bulle-titre' }, x.nom),
      h('p', { class: 'nf-fait' }, 'Dernier prix ', x.r.dernier.prix ?? valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix'), x.r.dernier.prix && x.r.dernier.quand ? ` (${x.r.dernier.quand})` : null),
      h('p', { class: 'nf-fait' }, `${libelleMoyenTexte(modele.mois)} : `, x.r.moyen.prix ?? valeurManquante('Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.', 'Prix moyen')),
      ...aides.comparaison(x.r, { dejaDit: false }),
      x.r.depuis ? h('p', { class: 'nf-fait' }, x.r.depuis) : null,
      note ? h('p', { class: 'nf-note', dataset: { role: 'note-suivi' } }, `Note : ${note}`) : null,
      x.d?.facture_origine_id ? h('p', { class: 'nf-fait' }, `Facture n° ${numeroFacture(x.d.facture_origine_numero)}`, ' · ', h('a', { class: 'ct-lien', href: lien(`achatsfactures/examiner/${x.d.facture_origine_id}`), dataset: { role: 'ouvrir-facture' } }, 'Ouvrir la facture')) : null,
    ] });
  }
  function ligneEnCours(x, modele, r) {
    const relance = x.aRelancer === true ? h('span', { class: 'nf-relancer', dataset: { role: 'a-relancer' } }, `${TEXTES_SIMPLE.aRelancer} (${x.inactivite.jours} j)`) : null; // la pastille du Kanban
    const inconnu = x.aRelancer === null ? valeurManquante(BULLE_SANS_NOUVELLES_ILLISIBLE, 'Sans nouvelles depuis') : null;
    return h('li', { class: 'nf-ligne-article', dataset: { role: 'ligne-en-cours', decision: x.id, article: x.articleId ?? '', relancer: x.aRelancer === true ? '1' : '' } },
      h('b', { class: 'nf-nom' }, x.nom), ' · ', flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite }),
      ' · ', h('span', { dataset: { role: 'contacte' } }, r.discussions?.lecture !== 'ok' ? ['contact : ', valeurManquante('Pas disponible pour l’instant : les négociations en cours n’ont pas pu être lues.', 'Date du contact')]
        : x.contacte === TEXTES_SIMPLE.pasContacte ? x.contacte : `contacté ${x.contacte}`),
      relance ? [' ', relance] : null, inconnu ? [' ', inconnu] : null, ' ', detailEnCours(x, modele, r),
      x.note && noteSuiviVisible(x.d) ? h('span', { class: 'nf-note nf-sous', title: x.note, dataset: { role: 'note-suivi-ligne' } }, ` Note : ${x.note}`) : null,
      hausseDeLArticle(r, x.articleId, x.id) ? [' ', hausseDeLArticle(r, x.articleId, x.id)] : null);
  }
  function ligneNouvelle(x, r) {
    const grise = !gestes || !x.etat || ui.envoi.hausse.has(x.articleId);
    const raison = !x.etat ? TEXTES_SIMPLE.pasDisponible : null;
    return h('li', { class: 'nf-ligne-article', dataset: { role: 'ligne-nouvelle-hausse', article: x.articleId } },
      h('b', { class: 'nf-nom' }, x.nom), ' · ',
      x.obtenu !== null ? h('span', { dataset: { role: 'obtenu-facture' } }, `obtenu ${prixParUnite(x.obtenu, x.unite)} → facturé `, x.nouveau !== null ? prixEuro(x.nouveau) : valeurManquante(TEXTES_SIMPLE.bulleNouveauInconnu, 'Prix facturé'))
        : flechePrix({ ancien: x.ancien, nouveau: x.nouveau, unite: x.unite }),
      ' · ', h('span', { dataset: { role: 'nouvelle-hausse' } }, TEXTES_SIMPLE.nouvelleHausse), ' ',
      bouton('bouton-principal', 'negocier-hausse', TEXTES_SIMPLE.negocier, () => { void decider(x, 'a_negocier'); }, { disabled: grise, title: raison }),
      ' ', bouton('bouton-secondaire', 'accepter-hausse', TEXTES_SIMPLE.accepter, () => { void decider(x, 'acceptee'); }, { disabled: grise, title: raison }),
      hausseDeLArticle(r, x.articleId) ? [' ', hausseDeLArticle(r, x.articleId)] : null);
  }

  // ---------------------------------------------------------------- la note d'appel
  function blocNote(r, enCours, appelDisponible, nomFournisseur) {
    const rangees = enCours.map((x) => ({ id: x.id, nom: x.nom }));
    const note = h('textarea', { class: 'champ', rows: 3, 'aria-label': TEXTES_SIMPLE.noteQuestion, dataset: { role: 'note-appel' } });
    note.value = brouillon.note;
    const valider = bouton('bouton-principal', 'enregistrer-appel', ui.envoi.appel ? TEXTES_SIMPLE.enregistrement : TEXTES_SIMPLE.enregistrer, () => { void enregistrerAppel(rangees, nomFournisseur); });
    const raison = h('p', { class: 'cs-note', role: 'status', dataset: { role: 'raison-enregistrer' } });
    const zoneAvert = h('div', { dataset: { role: 'avertissements-appel' } });
    const majEtat = () => {
      const e = etatEnregistrer({ note: brouillon.note, rangees, saisies: brouillon.prix, envoi: ui.envoi.appel, disponible: Boolean(gestes) && appelDisponible });
      valider.disabled = !e.actif || ui.envoi.appel;
      valider.title = e.raison || '';
      raison.textContent = e.raison;
      zoneAvert.replaceChildren(...avertissementsPrix(rangees, brouillon.prix).map((a) => h('p', { class: 'nf-avertissement', role: 'note', dataset: { role: 'avertissement-prix', decision: a.id } },
        '⚠ En enregistrant, la négociation du ', h('strong', {}, a.nom), ' sera fermée à ', h('strong', {}, a.prixTexte), '. Il ne sera plus dans tes négociations.')));
    };
    note.addEventListener('input', () => { brouillon.note = note.value; majEtat(); });
    const ligne = (x) => {
      const champ = h('input', { class: 'champ nf-prix-champ', type: 'text', inputMode: 'decimal', 'aria-label': `Prix pour ${x.nom}`, dataset: { role: 'prix-article', decision: x.id } });
      champ.value = brouillon.prix.get(x.id) ?? '';
      champ.addEventListener('input', () => { brouillon.prix.set(x.id, champ.value); majEtat(); });
      const paye = x.paye !== null && x.paye !== undefined
        ? h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'prix-paye', decision: x.id }, onclick: () => { champ.value = String(x.paye).replace('.', ','); brouillon.prix.set(x.id, champ.value); majEtat(); } }, `(payé : ${prixEuro(x.paye)})`)
        : h('span', { dataset: { role: 'paye-inconnu' } }, '(payé : ', valeurManquante(TEXTES_SIMPLE.bullePayeInconnu, 'Dernier prix payé'), ')');
      return h('li', { class: 'nf-prix-ligne', dataset: { role: 'ligne-prix', decision: x.id } }, h('b', {}, x.nom), ' ', champ, ` € ${x.unite ? `/ ${libelleUniteAchat(x.unite)}` : ''} `, paye);
    };
    const bloc = h('div', { class: 'nf-note-appel', dataset: { role: 'note-appel-bloc' } },
      h('label', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.noteQuestion), note,
      h('p', { class: 'nf-legende-titre' }, TEXTES_SIMPLE.prixQuestion), h('ul', { class: 'nf-prix-liste' }, enCours.map(ligne)),
      h('p', { class: 'cs-note', dataset: { role: 'aide-prix' } }, TEXTES_SIMPLE.aidePrix),
      zoneAvert,
      ui.erreurAppel ? h('p', { class: 'cs-erreur', role: 'alert', dataset: { role: 'erreur-appel' } }, ui.erreurAppel) : null,
      h('div', { class: 'nf-encart-actions' }, valider), raison);
    majEtat();
    return bloc;
  }

  // ---------------------------------------------------------------- l'historique, une ligne par appel
  function blocHistorique(r) {
    if (!r.journal?.lu) return null;
    const lignes = historiqueParAppel(r.journal.evenements, r.lignes);
    if (!lignes.length) return null;
    const visibles = lignes.slice(0, 3), autres = lignes.slice(3);
    const item = (e) => h('li', { dataset: { role: 'historique-ligne', type: e.type } }, e.quand ? `${e.quand} · ` : '', e.auteur ? `${e.auteur} : ` : '', e.phrase);
    const corps = [h('ul', { class: 'nf-historique-liste' }, visibles.map(item)),
      autres.length ? h('details', { class: 'nf-historique-suite', dataset: { role: 'historique-suite' } }, h('summary', {}, TEXTES_SIMPLE.voirAutres(autres.length)), h('ul', { class: 'nf-historique-liste' }, autres.map(item))) : null,
      r.journal.tronque ? h('p', { class: 'cs-note', dataset: { role: 'historique-tronque' } }, 'Seuls les événements les plus récents sont affichés.') : null];
    return aides.tiroir({ classe: 'nf-historique', role: 'negociation-historique', titre: `${TEXTES_SIMPLE.historique} (${lignes.length})`, etat: ctx.historiqueEtat }, corps);
  }

  // ---------------------------------------------------------------- le tout
  function rendre(r, { modele, lignes, terminees }) {
    const nom = r.nom || '';
    const appelDisponible = r.journal?.appelDisponible === true;
    const details = r.hausse?.details ?? null;
    const enCours = lignesEnCours({ modele, lignes, discussions: r.discussions, details, evenementsDe: (id) => evenementsDeDecision(r.journal?.evenements, id) });
    const noms = nomsDesArticles(r.lignes, r.articlesADecider);
    const nouvelles = lignesNouvellesHausses({ statuts: r.hausse?.ligne?.statuts, hausseEtat: r.haussesEtat, lignes: r.lignes, noms, articles: r.articlesADecider });
    const x = r.hausse ? hausseFournisseur(r.hausse.ligne, r.hausse.details) : { total: null, sansCalcul: 0, raisons: [RAISONS_MONTANT.nonLu] };
    const aDecider = r.hausse?.ligne?.statuts?.a_decider?.length ?? 0;
    // Rien en cours, et on le SAIT (les statuts ont été lus) : ni hausse à décider ni négociation.
    const rien = Boolean(r.hausse) && !aDecider && modele.nbANegocier === 0;
    const histo = blocHistorique(r);
    const enfants = [];
    if (ui.resume) {
      enfants.push(h('div', { class: 'nf-bilan', role: 'status', dataset: { role: 'resume-appel' } },
        h('p', {}, TEXTES_SIMPLE.enregistre, ' ', ui.resume.phrases.join(' ')),
        ui.resume.plusRien ? h('p', { dataset: { role: 'plus-rien' } }, ui.resume.texteRien) : null));
    }
    if (rien && !ui.resume?.plusRien) {
      enfants.push(h('p', { class: 'nf-vide', dataset: { role: 'negociation-vide' } }, TEXTES_SIMPLE.vide));
    } else if (!rien) {
      enfants.push(h('p', { class: 'nf-phrase', dataset: { role: 'phrase-hausse' } },
        x.total === null ? [`${TEXTES_SIMPLE.hausseIllisible} `, iconeInfo(raisonHausse(x), 'Hausse sur un an')]
          : [`${TEXTES_SIMPLE.phraseDebut}${montantPhrase(x.total)}${TEXTES_SIMPLE.phraseFin}`, x.sansCalcul ? ` · ${x.sansCalcul} sans calcul` : '', ' ', iconeInfo(bulleHausse(x), 'Hausse sur un an')])); // comme le Kanban
    }
    // « Contacter le fournisseur » : TOUJOURS là (même sans hausse ni négociation : on peut appeler pour autre chose). Il ouvre les contacts (liste, ajouter, modifier, retirer) ;
    // « Pour toi seulement » et le message ne viennent que s'il y a quelque chose à négocier ou à décider.
    enfants.push(bouton('bouton-principal', 'contacter-groupe', TEXTES_SIMPLE.contacter, () => { ui.ouvert = !ui.ouvert; repeindre(); }, { 'aria-expanded': String(ui.ouvert) }));
    if (ui.ouvert) {
      const panneau = [blocContacts(r)];
      if (!rien) { panneau.push(blocPourToi(r, modele, enCours)); panneau.push(blocMessage(r, articlesDuMessage(enCours), nom)); }
      enfants.push(h('div', { class: 'nf-encart', dataset: { role: 'encart-contact' } }, panneau));
    }
    if (enCours.length) {
      enfants.push(h('div', { class: 'nf-section', dataset: { role: 'en-cours' } }, h('p', { class: 'nf-legende-titre' }, `${TEXTES_SIMPLE.enCours} (${enCours.length})`),
        h('ul', { class: 'nf-lignes-articles' }, enCours.map((e) => ligneEnCours(e, modele, r))),
        blocNote(r, enCours, appelDisponible, nom)));
    }
    if (nouvelles.length) {
      enfants.push(h('div', { class: 'nf-section', dataset: { role: 'nouvelles-hausses' } }, h('p', { class: 'nf-legende-titre' }, `Nouvelles hausses (${nouvelles.length})`), h('ul', { class: 'nf-lignes-articles' }, nouvelles.map((n) => ligneNouvelle(n, r)))));
    } else if (!r.hausse && !rien) {
      enfants.push(h('p', { class: 'nf-a-decider', dataset: { role: 'a-decider' } }, 'Hausses à décider : ', valeurManquante('Pas disponible pour l’instant : les hausses à décider n’ont pas pu être comptées.', 'Hausses à décider')));
    }
    enfants.push(h('div', { class: 'nf-tiroirs' }, aides.blocTerminees(terminees, modele, { etat: ctx.terminees, surChanger: gestes ? ctx.changer : null }), histo));
    const aRelancer = enCours.filter((e) => e.aRelancer === true).length;
    const resume = rien ? (terminees.length ? `aucune en cours · ${terminees.length} terminée${terminees.length > 1 ? 's' : ''}` : 'aucune négociation')
      : [enCours.length ? `${enCours.length} en cours` : null, aRelancer ? `${aRelancer} à relancer` : null, aDecider ? `${aDecider} à décider` : null].filter(Boolean).join(' · ') || 'aucune en cours';
    rendu = { r, modele };
    return { enfants, resume, rien };
  }
  return { rendre, etat: ui, brouillon, dernier: () => rendu };
}
