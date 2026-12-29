// Fiche d'un rendez-vous : l'objet et l'adresse, le tableau « qui peut quand » (coche verte, croix rouge, point d'interrogation, triangle rouge), les bandeaux,
// les boutons (Confirmer, Proposer d'autres créneaux, Annuler, Prévenir de la pluie) et l'historique des SMS en bulles.
// Aucune règle métier ici (logique.js) ; les écritures sont dans donnees.js. Rien ne part par SMS tant que l'envoi n'est pas branché (PR 4) : les fenêtres de SMS gardent « Envoyer » grisé.
import { h, icone, remplir, dialogue, toast } from '../../os/ui.js';
import * as L from '../crm/logique.js';
import { naviguer } from '../../os/router.js';
import * as CRM from '../crm/donnees.js';
import { planifier, badgeTest, boutonArchiver, saisieEnCours } from '../crm/composants.js';
import * as D from './donnees.js';
import * as R from './logique.js';
import { bulleSms, compteurSms, infoTelephone } from './composants.js';
import { attendreContacts, creneauDepuisChamp, MESSAGE_ENVOI_NON_BRANCHE } from './creation.js';
import { chargement } from '../../os/outils-ecran.js';

const SYMBOLES = {
  oui: { icone: 'check', libelle: 'Peut' },
  non: { icone: 'x', libelle: 'Ne peut pas' },
  inconnu: { icone: 'circle-help', libelle: 'Pas de réponse' },
  incompris: { icone: 'triangle-alert', libelle: 'Réponse non comprise' },
  desinscrit: { icone: 'circle-x', libelle: 'Désinscrit (STOP)' },
};

/** Grosse coche verte, grosse croix rouge, point d'interrogation gris, triangle rouge (réponse non comprise) ou croix cerclée grise (désinscrit, STOP). */
export function symbole(nom) {
  const s = SYMBOLES[nom];
  return h('span', { class: `rdv-symbole rdv-symbole-${nom}`, role: 'img', 'aria-label': s.libelle, title: s.libelle, dataset: { symbole: nom } }, icone(s.icone, { taille: 28 }));
}

const ETATS_FICHE = { en_attente: 'En attente', a_valider: 'À valider', confirme: 'Confirmé', a_reprendre: 'À reprendre' };
const nomEtat = (r) => (r.annule ? 'Annulé' : ETATS_FICHE[r.etat || 'en_attente']);

/** Saisie de la réponse d'un participant par la professionnelle : une case par créneau, ou « Aucun créneau ne convient ». */
async function saisirReponse(rdv, participant) {
  const cases = (rdv.creneaux || []).map((c, i) => h('label', { class: 'rdv-case' }, h('input', { type: 'checkbox', value: String(i + 1), 'aria-label': R.libelleCreneau(i, c), checked: (participant.creneauxOk || []).includes(i + 1) }), R.libelleCreneau(i, c)));
  const aucun = h('label', { class: 'rdv-case' }, h('input', { type: 'checkbox', 'data-role': 'aucun', 'aria-label': 'Aucun créneau ne convient' }), 'Aucun créneau ne convient');
  aucun.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) cases.forEach((c) => { c.querySelector('input').checked = false; }); });
  cases.forEach((c) => c.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) aucun.querySelector('input').checked = false; }));
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  const r = await dialogue({
    titre: `Réponse de ${participant.nom || 'cette personne'}`, classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' },
      participant.reponse ? h('p', { class: 'aide' }, 'Sa réponse exacte : ', h('strong', {}, `« ${participant.reponse} »`)) : null,
      h('p', {}, 'Quels créneaux lui conviennent ?'), ...cases, aucun, erreur),
    boutons: [{ libelle: 'Annuler', valeur: false }, {
      libelle: 'Enregistrer sa réponse', valeur: true, style: 'principal',
      avantFermeture: async () => {
        const choisis = cases.map((c) => c.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
        if (!choisis.length && !aucun.querySelector('input').checked) { erreur.textContent = 'Coche au moins un créneau, ou « Aucun créneau ne convient ».'; return false; }
        // Les cases portent les dates d'ouverture de la fenêtre : si elles ont changé (nouvelle série ailleurs), on n'écrit rien et on le dit.
        if (String(D.rendezVous(rdv.id)?.creneaux) !== String(rdv.creneaux)) { toast('Le créneau a changé, choisis à nouveau.', { type: 'erreur' }); return true; }
        try { await D.saisirReponseParticipant(participant.id, choisis); toast('Réponse enregistrée'); return true; } catch (e) { console.warn(e); erreur.textContent = D.messageErreur(e, 'Enregistrement impossible, réessaie.'); return false; }
      },
    }],
  });
  return r === true;
}

/** Nouvelle série : 1 à 3 nouveaux créneaux ; l'historique des SMS est gardé. */
async function proposerAutresCreneaux(rdv) {
  const champs = [0, 1, 2].map((i) => h('input', { class: 'champ', type: 'datetime-local', 'aria-label': `Nouveau créneau ${i + 1}` }));
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  const r = await dialogue({
    titre: 'Proposer d’autres créneaux', classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' }, h('p', { class: 'aide' }, 'Les réponses de chacun repartent à zéro ; l’historique des SMS est gardé. Une réponse tardive à l’ancienne série ne compte pas.'),
      ...champs.map((c, i) => h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, `Créneau ${i + 1}`), c)), erreur),
    boutons: [{ libelle: 'Annuler', valeur: false }, {
      libelle: 'Enregistrer la nouvelle série', valeur: true, style: 'principal',
      avantFermeture: async () => {
        try { await D.nouvelleSerie(rdv.id, champs.map((c) => creneauDepuisChamp(c.value)).filter(Boolean)); toast('Nouvelle série enregistrée'); return true; } catch (e) { console.warn(e); erreur.textContent = D.messageErreur(e, 'Enregistrement impossible, réessaie.'); return false; }
      },
    }],
  });
  return r === true;
}

/**
 * Fenêtre de SMS écrit à la main (pluie ou annulation) : texte prérempli MODIFIABLE, compteur, « Envoyer ». Rien ne part sans ce clic.
 * « Envoyer » est grisé tant que le serveur ne dit pas que l'envoi des SMS est branché pour cet espace (phrase affichée dans ce cas). Rend 'envoye', 'sans' (annulé sans prévenir), ou une autre valeur si fermée.
 */
async function fenetreSmsManuel(rdv, type, { titre, bouton2 = null } = {}) {
  const champ = h('textarea', { class: 'champ rdv-champ-multiligne', rows: '5', 'aria-label': 'Texte du SMS' });
  champ.value = R.texteSmsManuel(type, rdv, D.parametres());
  const compteur = compteurSms(champ.value);
  champ.addEventListener('input', () => compteur.maj(champ.value));
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  // Archivé sans être annulé : le serveur refuse tout SMS écrit à la main (rdv-envoi.js) ; « Envoyer » reste grisé et la raison est dite avec ses mots.
  const refus = rdv.archive && !rdv.annule ? 'Ce rendez-vous est archivé.' : '';
  const phrase = h('p', { class: 'aide', dataset: { role: 'envoi-non-branche' } }, refus || MESSAGE_ENVOI_NON_BRANCHE);
  const boutons = [{ libelle: 'Fermer', valeur: false }];
  if (bouton2) boutons.push(bouton2);
  boutons.push({
    libelle: 'Envoyer', valeur: 'envoye', style: 'principal', desactive: true,
    avantFermeture: async () => {
      try {
        const r = await D.envoyerSmsManuel(rdv.id, type, champ.value);
        toast(R.phraseApresSmsManuel(r, type));
        return true;
      } catch (e) { console.warn(e); erreur.textContent = D.messageErreur(e, 'Envoi impossible, réessaie.'); return false; }
    },
  });
  // « Envoyer » suit la réponse du serveur (« l'envoi est branché ? ») même si elle arrive après l'ouverture de la fenêtre.
  let arret = () => {};
  const resultat = await dialogue({
    titre, classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' }, h('p', { class: 'aide' }, 'Ce texte est celui que recevront tous les participants. Tu peux le modifier : rien ne part sans ton clic sur « Envoyer ».'),
      champ, compteur.element, erreur, phrase),
    boutons,
    auMontage: ({ boutons: elements }) => {
      const envoyer = elements.at(-1);
      const maj = () => { const ok = !refus && D.envoiBranche() === true; envoyer.disabled = !ok; phrase.hidden = ok; };
      arret = D.surChangement(maj);
      maj();
    },
  });
  arret();
  return resultat;
}

async function annuler(rdv) {
  const r = await fenetreSmsManuel(rdv, 'annulation', {
    titre: 'Annuler le rendez-vous',
    bouton2: { libelle: 'Annuler sans prévenir', valeur: 'sans', style: 'danger', avantFermeture: async () => { try { await D.annulerRendezVous(rdv.id); toast('Rendez-vous annulé'); return true; } catch (e) { console.warn(e); toast(D.messageErreur(e, 'Annulation impossible'), { type: 'erreur' }); return false; } } },
  });
  if (r === 'sans' || r === 'envoye') naviguer('rdv/archives');
}

/** « 2026-11-17T10:00 » pour un champ date et heure, à l'heure de Paris (le contraire de creneauDepuisChamp). */
function champDepuisCreneau(iso) {
  const ms = R.enMs(iso);
  if (!Number.isFinite(ms)) return '';
  const p = R.partiesParis(ms);
  const z = (n) => String(n).padStart(2, '0');
  return `${p.annee}-${z(p.mois)}-${z(p.jour)}T${z(p.heure)}:${z(p.minute)}`;
}

/**
 * La saisie sur place d'une information du rendez-vous (C1, 29/12/2026 : un crayon par information, plus de fenêtre « Modifier le rendez-vous »).
 * `champ` : 'objet' | 'adresse' | 'participants' | 'creneaux'. L'objet et l'adresse se changent toujours ; participants et créneaux seulement avant le premier envoi (pas de crayon après).
 * Les autres informations partent telles qu'elles sont AUJOURD'HUI dans la base. `fermer(enregistre)` : la saisie est finie. Rend le bloc à poser à la place de la valeur.
 */
function saisieSurPlace(rdv, parts, champ, fermer) {
  const avantEnvoi = !rdv.envoiDemandeLe;
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  const aides = [];
  let corps;
  let lire; // () => ce qui change dans la cible de planModifierRendezVous
  if (champ === 'objet') {
    const objet = h('input', { class: 'champ', type: 'text', autocomplete: 'off', 'aria-label': 'Objet de la visite', value: rdv.objet || '' });
    corps = objet;
    lire = () => ({ objet: objet.value });
  } else if (champ === 'adresse') {
    const adresse = h('textarea', { class: 'champ rdv-champ-multiligne', rows: '3', 'aria-label': 'Adresse du rendez-vous' });
    adresse.value = rdv.adresse || '';
    corps = adresse;
    lire = () => ({ adresse: adresse.value });
  } else if (champ === 'participants') {
    const lignes = [];
    const zone = h('div', { class: 'pile rdv-participants' });
    const ajouter = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'ajouter-personne', onclick: () => { ligne({}); majAjout(); } }, icone('plus', { taille: 16 }), 'Ajouter une personne');
    const majAjout = () => { ajouter.disabled = lignes.length >= R.MAX_PARTICIPANTS; };
    function ligne(depart) {
      const nom = h('input', { class: 'champ', type: 'text', autocomplete: 'off', 'aria-label': 'Nom', value: depart.nom || '' });
      const tel = h('input', { class: 'champ', type: 'tel', autocomplete: 'off', 'aria-label': 'Téléphone mobile', placeholder: '06 00 00 00 00', value: depart.telephone ? R.afficherTelephone(depart.telephone) : '' });
      const role = h('select', { class: 'champ', 'aria-label': 'Rôle' }, h('option', { value: '' }, 'Rôle…'),
        [...new Set([...D.parametres().roles, depart.role].filter(Boolean))].map((r) => h('option', { value: r, selected: r === depart.role }, r)));
      if (depart.id) nom.readOnly = true; // le nom vient de la fiche Personne : il ne se change pas ici
      const contacte = !!depart.id && R.participantContacte(depart, D.messagesDe(rdv.id)); // il a déjà reçu un SMS : ni retrait, ni nouveau numéro
      if (contacte) tel.readOnly = true;
      const retirer = contacte ? null : h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Retirer ce participant', title: 'Retirer ce participant', onclick: () => { el.remove(); lignes.splice(lignes.indexOf(l), 1); majAjout(); } }, icone('trash-2', { taille: 16 }));
      const el = h('div', { class: 'rdv-ligne-participant', dataset: { role: 'participant' } },
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Nom'), nom), h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Téléphone'), tel),
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Rôle'), role), retirer);
      const l = { lire: () => ({ id: depart.id, personneId: depart.personneId || null, nom: nom.value, telephone: tel.value, role: role.value }) };
      lignes.push(l);
      zone.append(el);
    }
    parts.forEach((p) => ligne(p));
    majAjout();
    if (parts.some((p) => R.participantContacte(p, D.messagesDe(rdv.id)))) aides.push(h('p', { class: 'aide', dataset: { role: 'deja-contactes' } }, R.MESSAGE_PARTICIPANT_DEJA_CONTACTE));
    corps = h('div', { class: 'pile' }, zone, ajouter);
    lire = () => ({ participants: lignes.map((l) => l.lire()).map((x) => {
      const nom = L.nettoyerEspaces(x.nom);
      // Un nom tapé qui est exactement celui d'une fiche existante : on prend cette fiche (pas de doublon), comme à la création.
      const existante = !x.id && !x.personneId && nom ? L.trouverDoublonsPersonne(CRM.etat.personnes.filter((q) => !q.archive), { nom })[0] : null;
      return { ...x, nom: existante?.nom || nom, personneId: x.personneId || existante?.id || null };
    }) });
  } else {
    const champs = [0, 1, 2].map((i) => h('input', { class: 'champ', type: 'datetime-local', 'aria-label': `Créneau ${i + 1}`, value: champDepuisCreneau((rdv.creneaux || [])[i]) }));
    if (parts.some((p) => p.etatReponse && p.etatReponse !== 'attente')) aides.push(h('p', { class: 'aide', dataset: { role: 'reponses-a-zero' } }, R.MESSAGE_REPONSES_REMISES_A_ZERO));
    corps = h('div', { class: 'pile' }, champs.map((c, i) => h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, `Créneau ${i + 1}`), c)));
    lire = () => ({ creneaux: champs.map((c) => creneauDepuisChamp(c.value)).filter(Boolean) });
  }
  if (!avantEnvoi) aides.push(h('p', { class: 'aide' }, R.MESSAGE_PARTICIPANTS_APRES_ENVOI), h('p', { class: 'aide' }, R.MESSAGE_CRENEAUX_APRES_ENVOI),
    h('p', { class: 'aide', dataset: { role: 'ancien-texte' } }, 'Les personnes ont déjà reçu l’ancienne adresse et l’ancien objet : changer ici ne leur renvoie rien, et renvoyer un SMS garde l’ancien texte.'));
  let annulee = false;
  let enCours = false; // un double clic sur « Enregistrer » n'écrit qu'une fois
  const annuler = () => { if (enCours) return; annulee = true; fermer(false); };
  const enregistrer = async () => {
    if (enCours) return;
    enCours = true;
    valider.disabled = true;
    erreur.textContent = '';
    try {
      // Les contacts ne sont pas encore lus sur le serveur (connexion lente ou coupée) : on les attend, sinon un nom déjà connu créerait une seconde fiche.
      if (champ === 'participants' && !CRM.etat.personnesLues) {
        enCours = false; // « Annuler » reste possible pendant l'attente
        const lus = await attendreContacts();
        if (annulee || !bloc.isConnected) return; // saisie abandonnée ou page quittée pendant l'attente : rien n'est écrit
        if (!lus) { erreur.textContent = 'Enregistrement impossible. Vérifie ta connexion, puis réessaie.'; return; }
        enCours = true;
      }
      const courant = D.rendezVous(rdv.id) ?? rdv;
      await D.modifierRendezVous(rdv.id, { objet: courant.objet || '', adresse: courant.adresse || '', ...lire() });
      toast('Rendez-vous modifié');
      fermer(true);
    } catch (e) {
      console.warn(e);
      erreur.textContent = D.messageErreur(e, 'Enregistrement impossible, réessaie.');
    } finally { enCours = false; valider.disabled = false; }
  };
  const valider = h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-fiche' }, occupe: false, onclick: () => enregistrer() }, 'Enregistrer');
  const bloc = h('div', { class: 'pile rdv-saisie', dataset: { role: 'edition-rdv', champ }, 'data-saisie': '',
    onkeydown: (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); } else if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT') { e.preventDefault(); void enregistrer(); }
    } },
    corps, ...aides, erreur,
    h('div', { class: 'ligne-boutons' }, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-fiche' }, onclick: annuler }, 'Annuler'), valider));
  return bloc;
}

/** « Renvoyer le SMS » (C2) : demande confirmation, puis le serveur refait partir le SMS abandonné (mêmes mots, un seul participant). */
async function renvoyerLeSms(rdv, participant, bouton) {
  const ok = await dialogue({
    titre: 'Renvoyer le SMS ?',
    contenu: h('p', {}, `Le dernier SMS non parti pour ${participant.nom || 'cette personne'} sera renvoyé tel quel (mêmes mots). Les relances prévues ne changent pas.`),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Renvoyer le SMS', valeur: true, style: 'principal' }],
  });
  if (ok !== true) return;
  bouton.disabled = true;
  try {
    const r = await D.renvoyerSmsParticipant(rdv.id, participant.id);
    toast(r?.declenche ? 'SMS en cours d’envoi' : 'SMS enregistré : il partira dans quelques minutes');
  } catch (e) { console.warn(e); toast(D.messageErreur(e, 'Renvoi impossible'), { type: 'erreur' }); bouton.disabled = false; }
}

let confirmationEnCours = false;

/** Ce qui partira si on confirme le créneau `numero` (règles dans logique.js, `previsionConfirmation`) : calculé sur les participants et les réglages d'AUJOURD'HUI. */
const prevoir = (rdv, numero) => R.previsionConfirmation({ rdv, participants: D.participantsDe(rdv.id), parametres: D.parametres(), numero, maintenant: new Date().toISOString(), desinscrits: D.desinscrits() });

/** Le bloc « Ce qui va partir par SMS » des fenêtres de confirmation : une ligne par personne, l'aperçu du vrai SMS de confirmation, le nombre de SMS et le coût estimé. */
function blocPrevision(prev) {
  const jourRappel = prev.rappelLe ? `${R.formaterCreneauSms(prev.rappelLe).replace(/ \d{1,2}h(\d{2})?$/, '')} à ${R.formaterHeure(prev.rappelLe)}` : '';
  const ligne = (x) => {
    let quoi;
    if (x.statut === 'desinscrit') quoi = 'ne recevra rien : désinscrit (STOP)';
    else if (x.statut === 'sans-telephone') quoi = 'ne recevra rien : pas de téléphone';
    else if (x.statut === 'test-sans-numero') quoi = 'ne recevra rien : le numéro des SMS de test n’est pas réglé';
    else quoi = `SMS de confirmation maintenant${prev.test ? ` vers le numéro de test (${prev.numeroTest})` : ''}${prev.rappelLe ? `, rappel le ${jourRappel}` : ''}`;
    return h('li', { dataset: { participant: x.id, statut: x.statut } }, h('strong', {}, x.nom), x.telephone ? h('span', { class: 'rdv-prevision-tel' }, x.telephone) : null, h('span', { class: 'rdv-prevision-quoi' }, quoi));
  };
  const raison = prev.raisonAucun === 'test-sans-numero' ? 'le numéro des SMS de test n’est pas réglé (Réglages > Rendez-vous)' : 'aucun participant n’a de numéro joignable';
  return h('div', { class: 'rdv-prevision', dataset: { role: 'prevision' } },
    h('h3', { class: 'rdv-prevision-titre' }, 'Ce qui va partir par SMS'),
    prev.test ? h('p', { class: 'aide', dataset: { role: 'note-test' } }, prev.numeroTest ? `Rendez-vous de test : les SMS partent vers le numéro de test (${prev.numeroTest}), pas vers les participants.` : 'Rendez-vous de test : le numéro des SMS de test n’est pas réglé, donc aucun SMS ne partira.') : null,
    prev.personnes.length ? h('ul', { class: 'rdv-prevision-liste' }, prev.personnes.map(ligne)) : h('p', { class: 'aide' }, 'Aucun participant.'),
    prev.aucun
      ? h('p', { class: 'rdv-prevision-aucun', dataset: { role: 'aucun-sms' } }, `Aucun SMS ne partira : ${raison}. Tu peux quand même confirmer le créneau.`)
      : h('div', { class: 'rdv-prevision-apercu', dataset: { role: 'apercu-confirmation' } },
        h('p', { class: 'etiquette' }, 'SMS de confirmation (aperçu)'), h('pre', { class: 'rdv-prevision-texte' }, prev.confirmation.texte),
        h('p', { class: 'aide' }, `${R.libelleCompteur(prev.confirmation.texte)} par personne`),
        prev.confirmation.manque.length ? h('p', { class: 'erreur', dataset: { role: 'sms-incomplet' } }, `Ce SMS contient encore ${prev.confirmation.manque.map((m) => `{${m}}`).join(', ')} : complète tes réglages (Réglages > Rendez-vous) avant de confirmer.`) : null,
        h('p', { class: 'rdv-prevision-cout', dataset: { role: 'cout-sms' } }, `${prev.segments} SMS facturés au total (${prev.segmentsConfirmation} de confirmation${prev.rappelLe ? ` + ${prev.segmentsRappel} de rappel` : ''}) · ≈ ${R.formaterEuros(prev.cout)} · estimation basée sur les tarifs ClickSend au ${prev.tarifsAu}`)));
}
/**
 * Verdict de relecture avant d'écrire une confirmation ('ok', 'rendezvous' ou 'creneau', voir logique.js) : si la fiche a changé, un message le dit, la fiche est redessinée
 * (les boutons et les créneaux proposés repartent de l'état d'aujourd'hui, sans rouvrir la même fenêtre périmée) et rien n'est écrit. Rend true quand on refuse.
 */
function refuserSiChange(verdict, redessiner) {
  if (verdict === 'ok') return false;
  toast(verdict === 'rendezvous' ? 'Ce rendez-vous a changé : rien n’a été enregistré.' : 'Le créneau a changé, choisis à nouveau.', { type: 'erreur' });
  redessiner();
  return true;
}
/** Confirmer un créneau est un acte qui prévient tout le monde par SMS (PR 4) : une fenêtre demande confirmation, avec ce que disent les réponses. */
async function confirmerAvecFenetre(rdv, numero, bilan, bouton, redessiner = () => {}) {
  if (confirmationEnCours) return;
  const n = bilan.parCreneau[numero - 1];
  const dateAffichee = rdv.creneaux[numero - 1]; // la date telle qu'elle est montrée dans la fenêtre
  const ok = await dialogue({
    titre: `Confirmer le créneau ${numero} ?`,
    contenu: h('div', { class: 'pile' }, h('p', {}, R.libelleCreneau(numero - 1, rdv.creneaux[numero - 1])),
      h('p', { class: 'aide' }, `Il convient à ${n} ${n > 1 ? 'personnes' : 'personne'} sur ${bilan.total}. Une fois confirmé, tout le monde sera prévenu par SMS.`), blocPrevision(prevoir(rdv, numero))),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: `Confirmer le créneau ${numero}`, valeur: true, style: 'principal' }],
  });
  if (ok !== true) return;
  // La fiche a pu changer pendant que la fenêtre était ouverte : on relit avant d'écrire, comme pour le choix entre plusieurs créneaux.
  if (refuserSiChange(R.verdictCreneauUnique(D.rendezVous(rdv.id), D.participantsDe(rdv.id), numero, dateAffichee, new Date().toISOString()), redessiner)) return;
  confirmationEnCours = true;
  bouton.disabled = true;
  try { await D.confirmerCreneau(rdv.id, numero); toast(`Créneau ${numero} confirmé`); } catch (e) { console.warn(e); toast(D.messageErreur(e, 'Confirmation impossible'), { type: 'erreur' }); bouton.disabled = false; } finally { confirmationEnCours = false; }
}

/**
 * Plusieurs créneaux conviennent à tout le monde : la professionnelle choisit elle-même (aucun n'est coché d'office). Cette fenêtre est aussi la confirmation :
 * elle dit que tout le monde sera prévenu par SMS. Rien n'est écrit tant qu'aucun créneau n'est choisi.
 */
async function choisirEtConfirmer(rdv, numeros, bouton, redessiner = () => {}) {
  if (confirmationEnCours) return;
  const erreur = h('p', { class: 'erreur', role: 'alert' });
  const radios = numeros.map((n) => h('label', { class: 'rdv-case' }, h('input', { type: 'radio', name: 'rdv-creneau-a-confirmer', value: String(n), 'aria-label': R.libelleCreneau(n - 1, rdv.creneaux[n - 1]) }), R.libelleCreneau(n - 1, rdv.creneaux[n - 1])));
  const choisi = () => radios.map((l) => l.querySelector('input')).find((i) => i.checked)?.value;
  const zonePrevision = h('div', { dataset: { role: 'zone-prevision' } });
  const majPrevision = () => remplir(zonePrevision, choisi() ? blocPrevision(prevoir(rdv, Number(choisi()))) : h('p', { class: 'aide' }, 'Choisis un créneau : tu verras ici ce qui partira par SMS.')); // le rappel dépend du créneau choisi
  radios.forEach((l) => l.querySelector('input').addEventListener('change', () => { erreur.textContent = ''; majPrevision(); }));
  majPrevision();
  const affichees = Object.fromEntries(numeros.map((n) => [n, rdv.creneaux[n - 1]])); // les dates telles qu'elles sont montrées dans la fenêtre
  let verdict = 'ok';
  const numero = await dialogue({
    titre: 'Quel créneau confirmer ?', classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile', dataset: { role: 'choix-creneau' } }, h('p', {}, 'Ces créneaux conviennent à tout le monde. Choisis celui que tu confirmes.'), ...radios, erreur,
      h('p', { class: 'aide' }, 'Une fois confirmé, tout le monde sera prévenu par SMS.'), zonePrevision),
    boutons: [{ libelle: 'Annuler', valeur: null },
      { libelle: 'Confirmer ce créneau', valeur: () => Number(choisi()), style: 'principal', avantFermeture: () => {
        if (!choisi()) { erreur.textContent = 'Choisis un créneau pour continuer.'; return false; }
        // La fiche a pu changer pendant que la fenêtre était ouverte (réponse reçue, nouvelle série) : on relit avant d'écrire.
        const n = Number(choisi());
        verdict = R.verdictChoix(D.rendezVous(rdv.id), D.participantsDe(rdv.id), n, affichees[n], new Date().toISOString());
        return true;
      } }],
  });
  if (!numero) return;
  if (refuserSiChange(verdict, redessiner)) return;
  confirmationEnCours = true;
  bouton.disabled = true;
  try { await D.confirmerCreneau(rdv.id, numero); toast(`Créneau ${numero} confirmé`); } catch (e) { console.warn(e); toast(D.messageErreur(e, 'Confirmation impossible'), { type: 'erreur' }); bouton.disabled = false; } finally { confirmationEnCours = false; }
}

export function rendreFiche(conteneur, id) {
  const zone = h('div', { class: 'pile' });
  conteneur.append(h('div', { class: 'page page-rdv page-rdv-fiche' }, h('a', { class: 'lien-retour', href: '#/rdv/liste' }, icone('chevron-left', { taille: 16 }), 'Rendez-vous'), zone));

  let saisie = null; // { champ, element } : la seule saisie sur place ouverte ; le bloc garde ce qui est tapé quand la fiche est redessinée
  const viser = (selecteur) => zone.querySelector(selecteur)?.focus();
  function ouvrirSaisie(champ) {
    const r = D.rendezVous(id);
    if (!r || saisie) return;
    saisie = { champ, element: saisieSurPlace(r, D.participantsDe(id), champ, () => { saisie = null; rendre(); viser(`[data-action="modifier-champ"][data-champ="${champ}"]`); }) };
    rendre();
    saisie.element.querySelector('input:not([readonly]), textarea, select')?.focus();
  }
  const NOMS_CHAMPS = { objet: 'Objet de la visite', adresse: 'Adresse du rendez-vous', participants: 'Participants', creneaux: 'Créneaux' };
  const crayon = (champ) => h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Modifier : ${NOMS_CHAMPS[champ]}`, title: `Modifier : ${NOMS_CHAMPS[champ]}`,
    disabled: saisie !== null, dataset: { action: 'modifier-champ', champ }, onclick: () => ouvrirSaisie(champ) }, icone('pencil', { taille: 14 }));

  // `communs` : les numéros des créneaux (à venir) qui conviennent à tout le monde ; leur colonne est mise en évidence (en-tête, étiquette « Pour tous » et fond de colonne).
  function tableau(r, parts, ouvert, communs = []) {
    const estCommun = (i) => communs.includes(i + 1);
    const colonnes = (r.creneaux || []).map((c, i) => h('th', { scope: 'col', class: `rdv-col-creneau${estCommun(i) ? ' rdv-col-commun' : ''}`, dataset: { creneau: String(i + 1), ...(estCommun(i) ? { commun: 'oui' } : {}) } },
      h('span', { class: 'rdv-col-numero' }, `Créneau ${i + 1}`), h('span', { class: 'rdv-col-date' }, `${R.formaterJourLong(c)} à ${R.formaterHeure(c)}`), estCommun(i) ? h('span', { class: 'rdv-col-etiquette' }, 'Pour tous') : null));
    const groupe = h('colgroup', {}, h('col', { class: 'rdv-colonne-personne' }), (r.creneaux || []).map((_, i) => h('col', { class: `rdv-colonne-creneau${estCommun(i) ? ' rdv-col-commun' : ''}` })), h('col', { class: 'rdv-colonne-reponse' }));
    const lignes = parts.map((p) => {
      const desinscrit = p.desinscrit === true; // « Désinscrit (STOP) » prime sur tous les états de réponse
      const incompris = !desinscrit && p.etatReponse === 'incomprise';
      const sansCellules = incompris || desinscrit;
      return h('tr', { class: `rdv-ligne-reponse${incompris ? ' rdv-ligne-incomprise' : ''}${desinscrit ? ' rdv-ligne-desinscrit' : ''}`, dataset: { participant: p.id, ...(desinscrit ? { desinscrit: 'oui' } : {}) } },
        h('th', { scope: 'row', class: 'rdv-personne' },
          h('div', { class: 'rdv-personne-nom' }, h('span', {}, p.nom || 'Sans nom'), infoTelephone(p.telephone), incompris ? symbole('incompris') : null, desinscrit ? symbole('desinscrit') : null),
          desinscrit ? h('div', { class: 'aide', dataset: { role: 'desinscrit-texte' } }, 'Désinscrit (STOP) : ne reçoit plus de SMS') : null,
          p.role ? h('div', { class: 'aide rdv-personne-role' }, p.role) : null),
        (r.creneaux || []).map((_, i) => h('td', { class: 'rdv-cellule', dataset: { creneau: String(i + 1) } }, sansCellules ? null : symbole(R.symboleCellule(p, i)))),
        h('td', { class: 'rdv-sa-reponse' },
          p.reponse ? h('span', { class: 'rdv-reponse-texte', dataset: { role: 'reponse-exacte' } }, `« ${p.reponse} »`) : null,
          p.etatReponse === 'saisie' ? h('span', { class: 'aide', dataset: { role: 'saisie-par-toi' } }, 'Coché par toi') : null,
          ouvert ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'data-action': 'saisir-reponse', onclick: () => saisirReponse(r, p) },
            p.etatReponse === 'comprise' || p.etatReponse === 'saisie' ? 'Corriger' : 'Saisir sa réponse') : null,
          D.peutEcrire() && R.smsARenvoyer(r, p, D.messagesDe(r.id), { desinscrits: D.desinscrits() }) ? h('span', { class: 'rdv-sms-abandonne', dataset: { role: 'sms-abandonne' } }, h('span', { class: 'aide' }, 'Un SMS n’est pas parti.'),
            h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'data-action': 'renvoyer-sms', onclick: (e) => renvoyerLeSms(r, p, e.currentTarget) }, 'Renvoyer le SMS')) : null));
    });
    return h('div', { class: 'zone-tableau rdv-zone-tableau' }, h('table', { class: 'tableau tableau-rdv-reponses', dataset: { role: 'qui-peut-quand' } }, groupe,
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Participant'), colonnes, h('th', { scope: 'col' }, 'Sa réponse'))), h('tbody', {}, lignes)));
  }

  // Un SMS que « STOP » a empêché de partir (message d'état « bloque ») : une ligne d'information, jamais une bulle ni l'état brut.
  const smsBloque = (m) => h('div', { class: 'rdv-sms-bloque', dataset: { role: 'sms-bloque' } }, icone('circle-x', { taille: 16 }),
    h('span', {}, R.TEXTE_SMS_BLOQUE, [m.qui, R.formaterCreneau(m.creeLe)].filter(Boolean).length ? ` · ${[m.qui, R.formaterCreneau(m.creeLe)].filter(Boolean).join(' · ')}` : ''));

  const legende = () => h('ul', { class: 'rdv-legende', dataset: { role: 'legende' } }, ['oui', 'non', 'inconnu', 'incompris', 'desinscrit'].map((n) => h('li', {}, symbole(n), h('span', {}, SYMBOLES[n].libelle))));

  // SMS prévus mais pas encore partis (hors plage d'envoi, ou rendez-vous de test sans numéro de test) : on les montre et on dit pourquoi.
  function smsPrevus(r, parts) {
    const prevus = R.smsPrevus({ rdv: r, participants: parts, parametres: D.parametres(), messages: D.messagesDe(r.id), desinscrits: D.desinscrits(), maintenant: new Date().toISOString() });
    const phrases = R.phrasesSmsPrevus(prevus);
    if (!phrases.length) return null;
    return h('div', { class: 'rdv-sms-prevus', dataset: { role: 'sms-prevus' } },
      h('h3', {}, 'SMS prévus, pas encore partis'),
      h('ul', { class: 'rdv-sms-prevus-liste' }, prevus.groupes.map((g) => h('li', { dataset: { role: 'sms-prevu' } }, h('strong', {}, g.libelle), g.noms.length ? ` : ${g.noms.join(', ')}` : ''))),
      phrases.map((t) => h('p', { class: 'aide', dataset: { role: 'sms-prevus-raison' } }, t)));
  }

  function historique(r, parts) {
    const msgs = R.historiqueMessages(D.messagesDe(r.id), parts, r);
    if (!msgs.length) return h('p', { class: 'aide', dataset: { role: 'historique-vide' } }, 'Aucun SMS pour l’instant. Les SMS envoyés et reçus apparaîtront ici.');
    return h('div', { class: 'rdv-historique', dataset: { role: 'historique' } }, msgs.map((m) => m.etatEnvoi === 'bloque' ? smsBloque(m) : bulleSms({
      sens: m.sens === 'entrant' ? 'entrant' : 'sortant', texte: m.texte, qui: m.sens === 'entrant' ? m.qui : (m.destinataire || m.qui),
      heure: R.formaterCreneau(m.envoyeLe ?? m.recuLe ?? m.creeLe), caracteres: m.sens === 'entrant' ? null : (m.caracteres ?? R.compterSms(m.texte).caracteres), incomprise: m.sens === 'entrant' && m.comprise === false,
    })));
  }

  function rendre() {
    D.envoiBranche(); // la réponse du serveur (« l'envoi est branché ? ») arrive pendant qu'on lit la fiche : elle est connue quand on ouvre une fenêtre de SMS
    if (!(D.estPret() && CRM.estPret())) { remplir(zone, chargement({ forme: 'page' })); return; }
    const r = D.rendezVous(id);
    if (!r) { remplir(zone, h('div', { class: 'etat-vide' }, h('p', {}, 'Ce rendez-vous n’existe pas ou a été supprimé.'), h('a', { class: 'bouton bouton-secondaire', href: '#/rdv/liste' }, 'Retour aux rendez-vous'))); return; }
    const parts = D.participantsDe(id);
    const bilan = R.bilanReponses(parts, (r.creneaux || []).length || R.MAX_CRENEAUX);
    const etat = r.annule ? 'annule' : (r.etat || 'en_attente');
    const confirme = !r.annule && (r.etat === 'confirme' || !!r.creneauChoisi);
    const ouvert = R.estOuvert(r);
    const options = { creneaux: r.creneaux, maintenant: new Date().toISOString() };
    const bandeau = ouvert ? R.bandeauCreneau(bilan, options) : null;
    const choix = ouvert ? R.creneauxAConfirmer(bilan, options) : [];
    const propose = choix.length === 1 ? choix[0] : null; // un seul créneau à proposer : le bouton le nomme ; plusieurs créneaux communs : on choisit dans une fenêtre
    const modifiable = !r.annule && !r.archive;

    // La saisie n'a plus lieu d'être : rendez-vous fermé entre-temps, ou propositions parties pendant une saisie des participants ou des créneaux.
    if (saisie && (!ouvert || (r.envoiDemandeLe && ['participants', 'creneaux'].includes(saisie.champ)))) saisie = null;
    const archiver = r.annule ? null : boutonArchiver(r.archive, async () => { try { await D.archiver(r.id, !r.archive); toast(r.archive ? 'Rendez-vous désarchivé' : 'Rendez-vous archivé'); } catch (err) { console.warn(err); toast(D.messageErreur(err, 'Action impossible'), { type: 'erreur' }); } });
    const enSaisie = (champ) => (saisie?.champ === champ ? saisie.element : null);
    // Avant le premier envoi : participants et créneaux ont leur crayon ; ensuite, lecture seule (« Proposer d'autres créneaux » reste un bouton).
    const crayonsListes = ouvert && !r.envoiDemandeLe ? h('div', { class: 'ligne-boutons rdv-crayons' },
      h('span', {}, 'Participants', crayon('participants')), h('span', {}, 'Créneaux (1 à 3)', crayon('creneaux'))) : null;

    const boutons = [];
    const nonEnvoye = ouvert && !r.envoiDemandeLe && parts.length > 0;
    if (nonEnvoye) {
      // Pas encore envoyé : le bouton jaune est « Envoyer les propositions » (grisé tant que l'envoi n'est pas branché) ; « Confirmer » n'a aucun sens avant les premières réponses.
      const branche = D.envoiBranche() === true;
      boutons.push(h('button', { type: 'button', class: 'bouton bouton-principal', 'data-action': 'envoyer-propositions', disabled: !branche, title: branche ? '' : MESSAGE_ENVOI_NON_BRANCHE,
        onclick: async (e) => {
          const bouton = e.currentTarget; // `e.currentTarget` est vide après l'attente
          bouton.disabled = true;
          try { await D.envoyerPropositions(r.id); toast(R.phrasePropositionsEnvoyees(R.nombreDesinscrits(D.participantsDe(r.id), D.desinscrits()), D.participantsDe(r.id).length)); } catch (err) { console.warn(err); toast(D.messageErreur(err, 'Envoi impossible'), { type: 'erreur' }); bouton.disabled = false; }
        } }, 'Envoyer les propositions'));
      if (!branche) boutons.push(h('span', { class: 'aide', dataset: { role: 'envoi-non-branche' } }, MESSAGE_ENVOI_NON_BRANCHE));
    }
    if (ouvert && !nonEnvoye) {
      const plusieurs = choix.length > 1;
      boutons.push(h('button', { type: 'button', class: 'bouton bouton-principal', 'data-action': 'confirmer-creneau', disabled: !choix.length,
        title: choix.length ? '' : 'Aucun créneau à venir à confirmer pour l’instant', 'aria-describedby': choix.length ? undefined : 'rdv-raison-confirmer',
        onclick: (e) => (plusieurs ? choisirEtConfirmer(r, choix, e.currentTarget, rendre) : confirmerAvecFenetre(r, propose, bilan, e.currentTarget, rendre)) },
      propose ? `Confirmer le créneau ${propose}` : plusieurs ? 'Confirmer un créneau…' : 'Confirmer un créneau'));
      if (!choix.length) boutons.push(h('span', { id: 'rdv-raison-confirmer', class: 'aide', dataset: { role: 'raison-confirmer' } }, 'Aucun créneau à venir ne convient encore à quelqu’un : attends des réponses ou propose d’autres créneaux.'));
    }
    // Une phrase toujours visible sous le bouton jaune : ce qui partira par SMS si on confirme (jamais de surprise).
    const phraseConfirmer = ouvert && !nonEnvoye && choix.length ? R.phraseAvantConfirmer({ rdv: r, participants: parts, parametres: D.parametres(), numeros: choix, maintenant: options.maintenant, desinscrits: D.desinscrits() }) : '';
    if (modifiable) boutons.push(h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'autres-creneaux', onclick: () => proposerAutresCreneaux(r) }, 'Proposer d’autres créneaux'));
    if (confirme && !r.archive) boutons.push(h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'prevenir-pluie', onclick: () => fenetreSmsManuel(r, 'pluie', { titre: 'Prévenir de la pluie' }) }, 'Prévenir de la pluie'));
    if (!r.annule) boutons.push(h('button', { type: 'button', class: 'bouton rdv-bouton-danger', 'data-action': 'annuler-rdv', onclick: () => annuler(r) }, 'Annuler le rendez-vous'));

    remplir(zone,
      h('header', { class: 'page-tete' }, h('div', {}, h('h1', {}, [r.client || 'Rendez-vous', r.commune].filter(Boolean).join(' · '), badgeTest(r)),
        enSaisie('adresse') ?? h('p', { class: 'rdv-adresse', dataset: { role: 'adresse' } }, r.adresse || 'Pas d’adresse', ouvert ? crayon('adresse') : null),
        enSaisie('objet') ?? (r.objet || ouvert ? h('p', { class: 'aide', dataset: { role: 'objet' } }, r.objet || 'Pas d’objet', ouvert ? crayon('objet') : null) : null)),
      h('div', { class: 'page-actions' }, h('span', { class: `pastille-statut rdv-etat-${etat === 'annule' ? 'a_reprendre' : etat}`, dataset: { role: 'etat' } }, nomEtat(r)), archiver)),
      confirme ? h('div', { class: 'rdv-bandeau rdv-bandeau-confirme', dataset: { role: 'bandeau-confirme' } }, `Rendez-vous confirmé : ${R.formaterCreneau(r.creneauChoisi)}.`) : null,
      bilan.ambigus ? h('div', { class: 'rdv-bandeau rdv-bandeau-rouge', role: 'alert', dataset: { role: 'bandeau-numero-en-double' } }, icone('triangle-alert', { taille: 18 }), bilan.ambigus > 1 ? R.TEXTE_NUMEROS_EN_DOUBLE : R.TEXTE_NUMERO_EN_DOUBLE) : null,
      bilan.incomprises - bilan.ambigus > 0 ? h('div', { class: 'rdv-bandeau rdv-bandeau-rouge', role: 'alert', dataset: { role: 'bandeau-incompris' } }, icone('triangle-alert', { taille: 18 }), bilan.incomprises - bilan.ambigus > 1 ? R.TEXTE_REPONSES_INCOMPRISES : R.TEXTE_REPONSE_INCOMPRISE) : null,
      bilan.desinscrits ? h('div', { class: 'rdv-bandeau rdv-bandeau-rouge', role: 'alert', dataset: { role: 'bandeau-desinscrit' } }, icone('circle-x', { taille: 18 }), bilan.desinscrits > 1 ? R.TEXTE_DESINSCRITS : R.TEXTE_DESINSCRIT) : null,
      bandeau ? h('div', { class: 'rdv-bandeau rdv-bandeau-violet', role: 'status', dataset: { role: 'bandeau-creneau', type: bandeau.type } }, bandeau.texte) : null,
      h('section', { class: 'carte-section' }, h('h2', {}, 'Qui peut quand'), crayonsListes, enSaisie('participants'), enSaisie('creneaux'), parts.length ? tableau(r, parts, ouvert, ouvert ? R.creneauxCommunsAVenir(bilan, options) : []) : h('p', { class: 'aide' }, 'Aucun participant.'), legende()),
      h('div', { class: 'ligne-boutons rdv-boutons-fiche' }, boutons),
      phraseConfirmer ? h('p', { class: 'aide rdv-avant-confirmer', dataset: { role: 'avant-confirmer' } }, phraseConfirmer) : null,
      h('section', { class: 'carte-section' }, h('h2', {}, 'Historique des SMS'), smsPrevus(r, parts), historique(r, parts)));
  }

  const planifie = planifier(() => { if (!saisie || !saisieEnCours(zone)) rendre(); });
  rendre();
  const arrets = [D.surChangement(planifie), CRM.surChangement(planifie)];
  return () => arrets.forEach((f) => f());
}
