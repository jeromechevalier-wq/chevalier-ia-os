// Module Trésorerie (PR 4) : les fenêtres « Modifier une facture », « + Facture » et « Lignes retirées ». Aucune règle métier ici : chaque geste est UN appel à une porte du serveur (donnees.js),
// qui décide (signe, échéance remplacée, délégation, doublon, avertissements) et note qui a fait quoi. Une fenêtre qui écrit reste OUVERTE si le serveur refuse (fenetreAction) : la saisie est gardée.
// Les cases à écrire sont jaune clair avec un crayon ; les cases calculées restent grises. Une donnée manquante s'écrit « – » suivi d'un ⓘ qui dit pourquoi.
import { h, icone, dialogue, confirmer, toast, valeurManquante, vider, ouvrirMenu } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { moduleRetireAuCompte } from '../../os/comptes-maison.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { BULLES, bulleManquante, cleNom, dateCourte, estMouvementSaisi, TEXTES_ECART, bandeauEcartPaye, jourLongEcart, TEXTES_MEME, bandeauMemePayee, phraseReportRefuse } from './logique.js';
import {
  MOYENS_CHOIX, libelleMoyen, TEXTES_FENETRES as T, TEXTES_AJOUT as TA, actionsPossibles, comparerParts, dateHeure, datesDesParts, eurosChamp, eurosTexte, facturesDeSociete, libelleFacture, libellePar,
  messageEcriture, montantRetiree, parseEuros, partsEgales, phraseConfirmation, phrasesAvertissements, resumeHistorique, societesDuChoix, gestesBarres, estEncaissement,
} from './logique-fenetres.js';
import { creerCaseFiche, pastilleDeType } from '../../os/case-fiche/case-fiche.js';
import { creerDonneesAvecQui } from './donnees-avec-qui.js';
import { ajoutPret, classerEchecAjout, corpsAjout, libelleAvecQui } from './logique-avec-qui.js';
import { TEXTES_DOUBLONS as TD, casesDeCote, clePaire, texteRaison } from './logique-doublons.js';

export const champEcrire = (el) => { el.classList.add('tresorerie-case-ecrire'); return el; };
/** Des choix en pastilles (comme le dessin 5) : une seule valeur ; la pastille choisie s'allume. */
export function pastilles({ nom, libelle = null, options, valeur, role, surChoix }) {
  const groupe = h('div', { class: 'tresorerie-actions', role: 'radiogroup', 'aria-label': libelle, dataset: { role } });
  for (const o of options) {
    const entree = h('input', { type: 'radio', name: nom, value: o.valeur, checked: o.valeur === valeur, onchange: () => { surChoix(o.valeur); for (const l of groupe.children) l.classList.toggle('choisie', l.dataset.valeur === o.valeur); } });
    groupe.append(h('label', { class: `tresorerie-action${o.valeur === valeur ? ' choisie' : ''}`, dataset: { valeur: o.valeur } }, entree, o.libelle));
  }
  return groupe;
}
/** Une ligne « libellé à gauche, case à écrire à droite » (dessin 5). */
export const ligneChamp = (libelle, ...contenu) => h('label', { class: 'tresorerie-champ tresorerie-champ-ligne' }, h('span', { class: 'tresorerie-champ-libelle' }, ...[libelle].flat()), h('span', { class: 'tresorerie-champ-case' }, ...contenu, icone('pencil', { taille: 14 })));
/** L'étoile d'un champ obligatoire (17/12/2026), expliquée par la ligne « * obligatoire » en bas de la fenêtre. */
const etoile = () => h('span', { class: 'tresorerie-etoile', dataset: { role: 'etoile' } }, ' *');
const rangee = (libelle, ...contenu) => h('label', { class: 'tresorerie-champ' }, h('span', { class: 'tresorerie-champ-libelle' }, libelle), ...contenu);
/** La « Note » (migration 252) : un petit champ d'UNE ligne et son compteur « n / 300 ». `surSaisie` reçoit le texte tapé. */
export const NOTE_MAX = 300;
export function champNote(valeur, surSaisie, libelle, poser = ligneChamp) {
  const compteur = h('small', { class: 'tresorerie-note-compteur', dataset: { role: 'compteur-note' } });
  const majCompteur = (t) => { compteur.textContent = `${[...t].length} / ${NOTE_MAX}`; };
  majCompteur(valeur);
  const entree = h('input', { type: 'text', class: 'champ', maxlength: NOTE_MAX, value: valeur, 'aria-label': libelle, dataset: { role: 'saisie-note' }, oninput: (ev) => { majCompteur(ev.target.value); surSaisie(ev.target.value); } });
  return h('div', { class: 'tresorerie-note-saisie' }, poser(libelle, champEcrire(entree)), compteur);
}
export const choix = (options, valeur, vide = null) => [...(vide ? [h('option', { value: '' }, vide)] : []), ...options.map((o) => h('option', { value: o.valeur, selected: o.valeur === valeur }, o.libelle))];

/** Dit les avertissements de la base (jamais bloquants) puis rend ce qui a été fait. */
export function direAvertissements(resultat) {
  for (const phrase of phrasesAvertissements(resultat)) toast(phrase, { type: 'info', duree: 6000 });
}

// ————— 200 : « Reporter le paiement ici » (le même bouton au tableau et dans la fenêtre) —————
const reportsEnCours = new Set();   // ligne gardée : un tableau redessiné pendant l'appel garde son bouton occupé
/** `ligne` : une ligne (ou échéance) GARDÉE, avec `meme_payee`. Un seul clic, sans confirmation ; `surFin(reussi)` relit l'écran dans les deux cas. */
export function boutonReporter(ligne, { donnees, surFin }) {
  const occupe = reportsEnCours.has(ligne.ligne_id);
  const b = h('button', { occupe: false, type: 'button', class: 'tresorerie-reporter', disabled: occupe, dataset: { role: 'reporter-paiement' }, onclick: async (ev) => {
    ev.stopPropagation();   // la ligne du tableau ouvre la fenêtre : pas ici
    if (reportsEnCours.has(ligne.ligne_id)) return;
    reportsEnCours.add(ligne.ligne_id);
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    b.textContent = TEXTES_MEME.enCours;
    let reussi = false;
    try {
      const res = await donnees.reporterPaiement(ligne.ligne_id, ligne.meme_payee.autre_ligne_id);
      reussi = true;
      toast(TEXTES_MEME.fait, { type: 'succes' });
      direAvertissements(res);
    } catch (e) {
      toast(h('span', {}, h('span', { class: 'tresorerie-signe feuille-excel-alerte' }, '⚠'), ` ${phraseReportRefuse(e, messageEcriture(e))}`), { type: 'attention', duree: 8000 });   // fond sombre, signe jaune, jamais rouge
    } finally {
      reportsEnCours.delete(ligne.ligne_id);
      surFin?.(reussi);
    }
  } }, occupe ? TEXTES_MEME.enCours : TEXTES_MEME.bouton);
  return b;
}

// ————— Modifier une facture —————
/**
 * @param {{ donnees: object, echeanceId?: string|null, societeCle?: string|null, surFait: Function }} p
 * `echeanceId` : la ligne cliquée dans le tableau (société ET facture choisies) ; `societeCle` : le nom de société cliqué (société choisie seulement).
 */
export async function ouvrirFenetreModifier({ donnees, echeanceId = null, societeCle = null, surFait }) {
  let data;
  try { data = await donnees.lireFenetre({ echeanceId }); } catch (e) { await dialogue({ titre: T.titreModifier, contenu: h('p', { class: 'erreur', role: 'alert' }, T.erreurLecture), boutons: [{ libelle: T.fermer, valeur: true }] }); return; }
  let modifie = false;
  const etat = { cle: societeCle ? cleNom(societeCle) : '', id: null, action: null, date: data.aujourdhui, moyen: '', nombre: 2, parts: [], raison: '', champs: {}, historique: null };
  const cliquee = data.echeances.find((e) => e.echeance_id === echeanceId) ?? null;
  if (cliquee) { etat.cle = cleNom(cliquee.nom); etat.id = cliquee.echeance_id; }
  else if (etat.cle) { const seules = data.echeances.filter((x) => cleNom(x.nom) === etat.cle && !x.solde); if (seules.length === 1) etat.id = seules[0].echeance_id; }   // une seule facture à payer : choisie d'office
  const courante = () => data.echeances.find((e) => e.echeance_id === etat.id) ?? null;
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: 'fenetre-modifier' } });
  let majBouton = () => {};
  let dire = () => {};

  /** Ce que les parts doivent totaliser : sur une facture déjà découpée, le RESTE à payer (somme des parts pas encore payées de la même ligne), jamais le montant de la seule part cliquée. */
  const referenceParts = (e) => {
    if (!e) return null;
    if (e.nb_parts <= 1) return e.montant;
    const restantes = data.echeances.filter((x) => x.ligne_id === e.ligne_id && x.regle_le === null);
    return restantes.length && restantes.every((x) => Number.isInteger(x.montant)) ? restantes.reduce((somme, x) => somme + x.montant, 0) : null;
  };
  const partsRestantes = (e) => data.echeances.filter((x) => x.ligne_id === e.ligne_id && x.regle_le === null).length;
  const lirePartsDefaut = () => {
    const e = courante();
    const total = referenceParts(e);
    const montants = partsEgales(total, etat.nombre);
    const dates = datesDesParts(e?.date_echeance ?? data.aujourdhui, etat.nombre);
    etat.parts = montants.map((m, i) => ({ date: dates[i], montant: m }));
  };
  const initialiserChamps = () => {
    const e = courante();
    etat.date = data.aujourdhui;
    etat.moyen = e?.moyen ?? '';
    etat.raison = '';
    etat.nombre = e && e.nb_parts > 1 ? Math.min(12, Math.max(2, partsRestantes(e))) : 2;
    etat.champs = e ? { montant: e.montant_piece ?? e.montant, numero: e.numero ?? '', date_piece: e.date_piece ?? '', date_echeance: e.date_echeance ?? '', moyen: e.moyen ?? '', avoir: e.avoir, note: e.note ?? '' } : {};
    lirePartsDefaut();
  };
  initialiserChamps();

  const pasPayees = () => facturesDeSociete(data.echeances, etat.cle, etat.id);

  // Ce que la fenêtre va envoyer, ou null si ce n'est pas prêt.
  function saisieValide() {
    const e = courante();
    if (!e || !etat.action) return null;
    switch (etat.action) {
      case 'payer': case 'delegation_payee': return etat.date ? {} : null;
      case 'date': return etat.date ? {} : null;
      case 'plusieurs': return etat.parts.length >= 2 && etat.parts.every((p) => Number.isInteger(p.montant) && p.montant > 0) ? {} : null;
      case 'retirer': return etat.raison.trim() ? {} : null;
      case 'corriger': return !montantIllisible(e) && !etat.champs.dateIncomplete && corrections(e).length ? {} : null;
      default: return {};
    }
  }
  /** Un montant tapé qu'on ne sait pas lire : rien ne s'enregistre (sinon les autres champs partaient et ce montant était perdu sans un mot). Case vide = montant laissé tel quel. */
  const montantIllisible = (e) => e.origine !== 'achats' && (etat.champs.montantTape ?? '').trim() !== '' && !Number.isInteger(etat.champs.montant);

  /** Les champs réellement changés (liste de [clé, valeur envoyée, texte lisible]). */
  function corrections(e) {
    const c = etat.champs;
    const achats = e.origine === 'achats';
    const saisi = estMouvementSaisi(e);   // D2b : le service refuse l'avoir sur un mouvement saisi à la main : on ne l'envoie jamais
    const liste = [];
    if (!achats && Number.isInteger(c.montant) && c.montant !== (e.montant_piece ?? e.montant)) liste.push(['montant', c.montant, `montant ${eurosTexte(c.montant)}`]);
    // N° et date de facture : sur toute ligne hors Achats ; les vider envoie null.
    const numero = (c.numero ?? '').trim();
    if (!achats && numero !== (e.numero ?? '')) liste.push(['numero', numero === '' ? null : numero, numero === '' ? 'numéro effacé' : `numéro ${numero}`]);
    // La note : sur toute ligne (des Achats, saisie, payée, en plusieurs parts) ; la vider envoie null.
    const note = (c.note ?? '').trim();
    if (note !== (e.note ?? '')) liste.push(['note', note === '' ? null : note, note === '' ? 'note effacée' : `note « ${note} »`]);
    const datePiece = c.date_piece ?? '';
    if (!achats && datePiece !== (e.date_piece ?? '')) liste.push(['date_piece', datePiece === '' ? null : datePiece, datePiece === '' ? 'date de la facture effacée' : `date de la facture ${dateCourte(datePiece)}`]);
    if (!achats && !saisi && c.avoir !== e.avoir) liste.push(['avoir', c.avoir, c.avoir ? 'avoir' : 'plus un avoir']);
    if (!e.solde && c.date_echeance && c.date_echeance !== e.date_echeance && e.nb_parts <= 1) liste.push(['date_echeance', c.date_echeance, `échéance ${dateCourte(c.date_echeance)}`]);
    if (!e.solde && (c.moyen ?? '') !== (e.moyen ?? '')) liste.push(['moyen', c.moyen === '' ? null : c.moyen, `moyen ${c.moyen ? libelleMoyen(c.moyen) : 'non précisé'}`]);
    return liste;
  }

  async function executer() {
    const e = courante();
    const { ligne_id: ligneId, echeance_id: id } = e;
    let r;
    switch (etat.action) {
      case 'payer': r = await donnees.regler(id, etat.date, etat.moyen || null); break;
      case 'remettre_a_payer': r = await donnees.remettreAPayer(id); break;
      case 'date': r = await donnees.changerDate(id, etat.date); break;
      case 'plusieurs': {
        const parts = etat.parts.map((p) => ({ ...(p.date ? { date: p.date } : {}), montant: p.montant }));
        r = e.nb_parts > 1 ? await donnees.redecouper(ligneId, parts) : await donnees.decouper(ligneId, parts);
        break;
      }
      case 'urgent': r = await donnees.marquerUrgent(ligneId, !e.urgent); break;
      case 'corriger': r = await donnees.corriger(ligneId, Object.fromEntries(corrections(e).map(([k, v]) => [k, v]))); break;
      case 'delegation': r = await donnees.delegation(id, true); break;
      case 'delegation_fin': r = await donnees.delegation(id, false); break;
      case 'delegation_payee': r = await donnees.delegationPayee(id, etat.date); break;
      case 'retirer': r = await donnees.retirer(ligneId, etat.raison.trim()); break;
      default: throw new Error(T.pasEnregistre);
    }
    modifie = true;
    return r;
  }

  // ————— Dessin de la fenêtre —————
  const selectSociete = () => {
    const societes = societesDuChoix(data.societes, data.echeances);
    if (!societes.length) return h('p', { class: 'tresorerie-aide', dataset: { role: 'aucune-societe' } }, T.aucuneSociete);
    const s = h('select', { class: 'champ', 'aria-label': 'Société', dataset: { role: 'choix-societe' }, onchange: (ev) => { etat.cle = ev.target.value; etat.id = null; etat.action = null; initialiserChamps(); const dispo = pasPayees(); if (dispo.length === 1) { etat.id = dispo[0].echeance_id; initialiserChamps(); } dessiner(); } },
      h('option', { value: '' }, T.choisirSociete), societes.map((x) => h('option', { value: x.cle, selected: x.cle === etat.cle }, x.nom)));
    return champEcrire(s);
  };
  // Les factures : une LISTE de choix (dessin 2), le libellé à gauche et le montant à droite ; une seule sélection.
  const selectFacture = () => {
    const dispo = pasPayees();
    if (!etat.cle) return h('p', { class: 'tresorerie-aide' }, T.choisirSociete);
    if (!dispo.length) return h('p', { class: 'tresorerie-aide', dataset: { role: 'rien-a-payer' } }, T.rienAPayer);
    return h('div', { class: 'tresorerie-factures', role: 'radiogroup', 'aria-label': T.question2, dataset: { role: 'choix-facture' } }, dispo.map((e) => h('label', { class: `tresorerie-facture${e.echeance_id === etat.id ? ' choisie' : ''}`, dataset: { echeance: e.echeance_id } },
      h('input', { type: 'radio', name: 'tresorerie-facture', value: e.echeance_id, checked: e.echeance_id === etat.id, onchange: () => { etat.id = e.echeance_id; etat.action = null; initialiserChamps(); dessiner(); } }),
      h('span', { class: 'tresorerie-facture-texte' }, libelleFacture(e)),
      h('span', { class: 'tresorerie-facture-montant' }, Number.isInteger(e.montant) ? eurosTexte(e.montant) : valeurManquante(bulleManquante(e, 'montant'), 'Montant')))));
  };

  // 199 : une échéance payée dont la facture dit autre chose : ce qui a été payé, puis la facture d'aujourd'hui (jamais le montant de la pièce à la place du montant payé).
  const montantsDeLApercu = (e) => (e.ecart_paye
    ? [h('dt', {}, TEXTES_ECART.montantPaye), h('dd', { dataset: { role: 'montant-paye' } }, h('strong', {}, eurosTexte(e.montant_paye)), ` le ${jourLongEcart(e.regle_le)}${e.moyen ? ` (${libelleMoyen(e.moyen).toLowerCase()})` : ''}`),
      h('dt', {}, TEXTES_ECART.factureAujourdhui), h('dd', { dataset: { role: 'facture-aujourdhui' } }, e.ecart_paye.facture === null ? TEXTES_ECART.sansMontant : eurosTexte(e.ecart_paye.facture),
        ...(!moduleRetireAuCompte('achatsfactures') ? [' ', h('a', { href: lien('achatsfactures/liste'), dataset: { role: 'lien-achats-ecart' } }, TEXTES_ECART.voir)] : []))]
    : [h('dt', {}, 'Montant'), h('dd', {}, Number.isInteger(e.montant) ? eurosTexte(e.montant) : valeurManquante(bulleManquante(e, 'montant'), 'Montant'))]);
  const bandeauEcart = (e) => {
    if (!e?.ecart_paye) return null;
    const { titre, suite } = bandeauEcartPaye(e.ecart_paye, e.montant_signe);
    return h('div', { class: 'tresorerie-ecart-bandeau feuille-excel-alerte', dataset: { role: 'bandeau-ecart' } }, h('strong', {}, titre), h('p', {}, suite));
  };
  // 200 : la même facture sur deux lignes, dont celle en trop est payée ; le bouton seulement sur la ligne gardée.
  const bandeauMeme = (e) => {
    if (!e?.meme_payee) return null;
    const { titre, suite } = bandeauMemePayee(e.meme_payee);
    const m = e.meme_payee;
    return h('div', { class: 'tresorerie-ecart-bandeau feuille-excel-alerte feuille-excel-fenetre', dataset: { role: 'bandeau-meme' } }, h('strong', {}, titre), h('p', {}, suite),
      m.role === 'gardee' && m.report_possible && !m.deux_payees ? boutonReporter(e, { donnees, surFin: (reussi) => {
        modifie = true;
        racine.closest('.dialogue')?.querySelector('.dialogue-tete .bouton-icone')?.click();   // la fenêtre montrait l'état d'avant : on la ferme, le tableau est relu
      } }) : null);
  };
  const apercuFacture = (e) => h('dl', { class: 'tresorerie-apercu', dataset: { role: 'apercu' } },
    ...montantsDeLApercu(e),
    ...(e.note ? [h('dt', {}, T.note), h('dd', { dataset: { role: 'note-apercu' } }, e.note)] : []),
    h('dt', {}, 'Facture du'), h('dd', {}, e.date_piece ? dateCourte(e.date_piece) : valeurManquante(bulleManquante(e, 'date'), 'Date')),
    h('dt', {}, 'À payer le'), h('dd', {}, e.date_echeance ? dateCourte(e.date_echeance) : valeurManquante(BULLES.echeance, 'Échéance')),
    h('dt', {}, 'Payée par'), h('dd', {}, e.moyen ? libelleMoyen(e.moyen) : valeurManquante(BULLES.moyen, 'Moyen')));

  const champDate = (cle, libelle) => champEcrire(h('input', { type: 'date', class: 'champ', value: etat[cle] ?? '', dataset: { role: `saisie-${cle}` }, oninput: (ev) => { etat[cle] = ev.target.value; majPhrase(); majBouton(); } }));

  function panneauAction(e) {
    const a = etat.action;
    if (a === 'payer' || a === 'delegation_payee') {
      return h('div', { class: 'tresorerie-panneau' }, rangee(a === 'payer' && e.montant_signe > 0 ? T.dateReception : T.datePaiement, champDate('date')),
        a === 'payer' ? rangee(T.moyen, champEcrire(h('select', { class: 'champ', dataset: { role: 'saisie-moyen' }, onchange: (ev) => { etat.moyen = ev.target.value; majPhrase(); } }, choix(MOYENS_CHOIX, etat.moyen, T.sansMoyen)))) : null);
    }
    if (a === 'date') return h('div', { class: 'tresorerie-panneau' }, rangee(T.nouvelleDate, champDate('date')));
    if (a === 'retirer') {
      return h('div', { class: 'tresorerie-panneau' }, rangee(T.motif, champEcrire(h('textarea', { class: 'champ', rows: 2, maxlength: 500, dataset: { role: 'saisie-raison' }, oninput: (ev) => { etat.raison = ev.target.value; majPhrase(); majBouton(); } }, etat.raison))), h('p', { class: 'tresorerie-aide' }, T.motifAide));
    }
    if (a === 'plusieurs') return panneauParts(e);
    if (a === 'corriger') return panneauCorriger(e);
    return null;
  }

  function panneauParts(e) {
    const zone = h('div', { class: 'tresorerie-parts-zone', dataset: { role: 'parts' } });
    const total = h('p', { class: 'tresorerie-aide', dataset: { role: 'total-parts' } });
    const majTotal = () => {
      const reference = referenceParts(e);
      const r = comparerParts(etat.parts.map((p) => p.montant), reference);
      total.textContent = r.total === null ? '' : `Total des ${etat.parts.length} paiements : ${eurosTexte(r.total)}${r.juste === true ? (e.nb_parts > 1 ? ' ✓ égal au reste à payer' : ' ✓ égal à la facture') : r.juste === false ? ` (${e.nb_parts > 1 ? 'reste à payer' : 'facture'} : ${eurosTexte(reference)}, écart ${eurosTexte(Math.abs(r.ecart))}) : tu peux quand même enregistrer` : ''}`;
      total.classList.toggle('tresorerie-aide-attention', r.juste === false);
    };
    const lignes = () => {
      zone.replaceChildren(...etat.parts.map((p, i) => h('div', { class: 'tresorerie-part', dataset: { part: String(i + 1) } },
        h('span', { class: 'tresorerie-part-numero' }, `Paiement ${i + 1}`),
        champEcrire(h('input', { type: 'date', class: 'champ', value: p.date ?? '', 'aria-label': `Date du paiement ${i + 1}`, oninput: (ev) => { p.date = ev.target.value || null; majPhrase(); } })),
        champEcrire(h('input', { type: 'text', inputmode: 'decimal', class: 'champ tresorerie-montant-champ', value: Number.isInteger(p.montant) ? eurosChamp(p.montant) : '', 'aria-label': `Montant du paiement ${i + 1}`,
          oninput: (ev) => { p.montant = parseEuros(ev.target.value); majTotal(); majPhrase(); majBouton(); } })))));
      majTotal();
    };
    lignes();
    const nombre = champEcrire(h('select', { class: 'champ champ-court', dataset: { role: 'saisie-nombre' }, onchange: (ev) => {
      etat.nombre = Number(ev.target.value); lirePartsDefaut(); lignes(); majPhrase(); majBouton();
    } }, [...Array(11).keys()].map((i) => h('option', { value: String(i + 2), selected: i + 2 === etat.nombre }, `${i + 2} fois`))));
    return h('div', { class: 'tresorerie-panneau' }, rangee(T.enCombien, nombre), zone, total);
  }

  function panneauCorriger(e) {
    const achats = e.origine === 'achats';
    const saisi = estMouvementSaisi(e);
    const c = etat.champs;
    const bloque = (el) => { if (achats) { el.disabled = true; el.classList.remove('tresorerie-case-ecrire'); } return el; };
    c.dateIncomplete = false;
    // Une date tapée à moitié (le navigateur la rend vide) n'est ni effacée ni enregistrée ; « keyup » car « input » ne part pas quand la case était déjà vide.
    const surDate = (el) => { const suivre = () => { c.dateIncomplete = el.validity.badInput; if (!c.dateIncomplete) c.date_piece = el.value; majPhrase(); majBouton(); }; el.addEventListener('input', suivre); el.addEventListener('keyup', suivre); return el; };
    const saisir = (cle, el) => { el.addEventListener('input', () => { c[cle] = el.type === 'checkbox' ? el.checked : el.value; if (cle === 'montant') { c.montantTape = el.value; c.montant = parseEuros(el.value); } majPhrase(); majBouton(); }); return el; };
    return h('div', { class: 'tresorerie-panneau', dataset: { role: 'corriger' } },
      // Achats retirés au compte (réservés au titulaire, `modules_jerome_seul`, 16/12/2026) : l'aide reste, sans lien vers un module que ce compte ne voit pas.
      achats ? h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-achats' } }, T.corrigerAchatsAide,
        ...(!moduleRetireAuCompte('achatsfactures') ? [' ', h('a', { href: lien('achatsfactures/liste'), dataset: { role: 'lien-achats' } }, T.corrigerAchats)] : [])) : null,
      e.nb_parts > 1 ? h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-parts' } }, T.partsDejaFaites) : null,
      rangee(T.montant, bloque(champEcrire(saisir('montant', h('input', { type: 'text', inputmode: 'decimal', class: 'champ', value: c.montantTape ?? (Number.isInteger(c.montant) ? eurosChamp(c.montant) : ''), dataset: { role: 'saisie-montant' } }))))),
      rangee(T.numero, bloque(champEcrire(saisir('numero', h('input', { type: 'text', class: 'champ', maxlength: 100, value: c.numero ?? '', dataset: { role: 'saisie-numero' } }))))),
      champNote(c.note ?? '', (v) => { c.note = v; majPhrase(); majBouton(); }, T.note, rangee),
      rangee(T.dateFacture, bloque(champEcrire(surDate(h('input', { type: 'date', class: 'champ', value: c.date_piece ?? '', dataset: { role: 'saisie-date-piece' } }))))),
      e.nb_parts > 1 || e.solde ? null : rangee(T.aPayerLe, champEcrire(saisir('date_echeance', h('input', { type: 'date', class: 'champ', value: c.date_echeance ?? '', dataset: { role: 'saisie-echeance' } })))),
      e.solde ? null : rangee(T.moyen, champEcrire(saisir('moyen', h('select', { class: 'champ', dataset: { role: 'saisie-moyen' } }, choix(MOYENS_CHOIX, c.moyen ?? '', T.sansMoyen))))),
      saisi ? null : h('label', { class: 'tresorerie-case-a-cocher' }, bloque(saisir('avoir', h('input', { type: 'checkbox', checked: c.avoir === true, dataset: { role: 'saisie-avoir' } }))), T.avoir));
  }

  const phrase = h('div', { class: 'tresorerie-phrase', dataset: { role: 'phrase' }, 'aria-live': 'polite' });
  function majPhrase() {
    const e = courante();
    if (!e || !etat.action) { phrase.replaceChildren(); phrase.hidden = true; return; }
    const saisie = { date: etat.date, moyen: etat.moyen, nombre: etat.nombre, parts: etat.parts, reste: e.nb_parts > 1 ? referenceParts(e) : null, raison: etat.raison.trim(), changements: corrections(e).map((x) => x[2]) };
    const [l1, l2] = phraseConfirmation(e, etat.action, saisie);
    const morceaux = (liste) => liste.map((m) => (typeof m === 'string' ? m : m.barre ? h('s', {}, m.barre) : h('strong', {}, m.fort)));
    phrase.hidden = false;
    phrase.replaceChildren(h('p', {}, ...morceaux(l1)), h('p', {}, ...morceaux(l2)));
  }

  // L'historique de la ligne : en mots, lecture seule (22/12/2026 : plus de « Défaire » dans un historique, décision du propriétaire).
  const zoneHistorique = h('details', { class: 'tresorerie-historique', dataset: { role: 'historique' } });
  async function chargerHistorique() {
    const e = courante();
    zoneHistorique.hidden = !e;
    if (!e || etat.histoPour === e.echeance_id) return;   // relue seulement quand la facture change (ou après un geste qui recharge la fenêtre)
    etat.histoPour = e.echeance_id;
    zoneHistorique.replaceChildren(h('summary', {}, T.historique), h('p', { class: 'tresorerie-aide' }, T.chargement));
    try {
      const r = await donnees.lireHistorique(e.ligne_id);
      if (courante() !== e) return;
      etat.historique = r.entrees;
      zoneHistorique.replaceChildren(h('summary', {}, `${T.historique} (${r.entrees.length})`), r.entrees.length ? h('ul', { class: 'tresorerie-historique-liste' }, r.entrees.map((x) => h('li', { class: x.defait ? 'defait' : '', dataset: { historique: x.id } },
        h('span', { class: 'tresorerie-historique-texte' }, `${resumeHistorique(x, estEncaissement(e))}${x.defait ? ` (${T.defait})` : ''}`),
        h('small', { class: 'tresorerie-historique-qui' }, `${dateHeure(x.quand)} · ${x.qui ?? ''} ${libellePar(x.par_ou)}`.trim())))) : h('p', { class: 'tresorerie-aide' }, T.historiqueVide));
    } catch { zoneHistorique.replaceChildren(h('summary', {}, T.historique), h('p', { class: 'erreur' }, T.erreurLecture)); }
  }

  function dessiner() {
    const e = courante();
    vider(racine);
    const bandeau = bandeauEcart(e);
    if (bandeau) racine.append(bandeau);
    const meme = bandeauMeme(e);
    if (meme) racine.append(meme);
    if (e && estMouvementSaisi(e)) {
      // D2b (dessin 15) : un mouvement saisi à la main n'a pas de société : la personne en face est montrée verrouillée (cadre gris, cadenas) ; le N° et la date de facture sont montrés en
      // gris (leur valeur, sinon « – ⓘ ») et se changent par « Corriger une erreur ». La liste des factures n'apparaît que s'il y en a plusieurs à payer pour ce nom.
      const dispo = pasPayees();
      racine.append(
        h('section', { class: 'tresorerie-question', dataset: { role: 'en-face' } }, h('h3', {}, estEncaissement(e) ? TA.payeur : TA.beneficiaire),
          h('div', { class: 'tresorerie-verrouille', dataset: { role: 'en-face-verrouille' } }, e.nom ? h('span', { class: 'tresorerie-verrouille-nom' }, e.nom) : valeurManquante(BULLES.nom, TA.beneficiaire),
            // D2c : le TYPE de la fiche, en lecture seule (il ne se change pas ici) ; « – ⓘ » avec sa raison quand la fiche n'en a pas.
            h('span', { class: 'tresorerie-type-lecture', title: TA.typeDeLaFiche, dataset: { role: 'type-fiche' } }, pastilleDeType(e.type ?? null, { raison: e.type_raison === 'ancien_modele' ? TA.sansTypeAncienModele : TA.sansType })), icone('lock', { taille: 14 })),
          h('p', { class: 'tresorerie-aide' }, TA.changerPersonne)),
        h('section', { class: 'tresorerie-question' },
          ...(dispo.length > 1 ? [h('h3', {}, T.question2), selectFacture()] : []),
          h('div', { class: 'tresorerie-champ tresorerie-champ-ligne' }, h('span', { class: 'tresorerie-champ-libelle' }, T.numero), h('span', { class: 'tresorerie-champ-case tresorerie-verrouille', dataset: { role: 'numero-verrouille' } }, e.numero ? e.numero : valeurManquante(bulleManquante(e, 'numero'), T.numero))),
          h('div', { class: 'tresorerie-champ tresorerie-champ-ligne' }, h('span', { class: 'tresorerie-champ-libelle' }, T.dateFacture), h('span', { class: 'tresorerie-champ-case tresorerie-verrouille', dataset: { role: 'date-verrouillee' } }, e.date_piece ? dateCourte(e.date_piece) : valeurManquante(bulleManquante(e, 'date'), T.dateFacture))),
          apercuFacture(e)));
    } else {
      racine.append(
        h('section', { class: 'tresorerie-question' }, h('h3', {}, `1. ${T.question1}`), selectSociete()),
        h('section', { class: 'tresorerie-question' }, h('h3', {}, `2. ${T.question2}`), selectFacture(), e ? apercuFacture(e) : null),
      );
    }
    if (e) {
      racine.append(h('section', { class: 'tresorerie-question' }, h('h3', {}, estMouvementSaisi(e) ? T.question3 : `3. ${T.question3}`),
        h('div', { class: 'tresorerie-actions', role: 'radiogroup', 'aria-label': T.question3, dataset: { role: 'actions' } }, actionsPossibles(e).map((a) => h('label', { class: `tresorerie-action${etat.action === a.id ? ' choisie' : ''}`, dataset: { action: a.id } },
          h('input', { type: 'radio', name: 'tresorerie-action', value: a.id, checked: etat.action === a.id, onchange: () => { etat.action = a.id; etat.date = a.id === 'date' ? (e.date_echeance ?? data.aujourdhui) : (a.id === 'payer' && e.solde ? (e.regle_le ?? data.aujourdhui) : data.aujourdhui); if (a.id === 'payer') etat.moyen = e.moyen ?? ''; dessiner(); } }), a.libelle))),
        // D2b (dessin 15) : les gestes pas encore possibles sur un mouvement saisi à la main restent VISIBLES, grisés et barrés, avec leur raison au survol (le service les refuse aussi).
        ...(gestesBarres(e).length ? [h('ul', { class: 'tresorerie-gestes-barres', dataset: { role: 'gestes-barres' } }, gestesBarres(e).map((g) => h('li', { class: 'tresorerie-geste-barre', title: TA.nonPropose, 'aria-disabled': 'true' }, g)))] : []),
        panneauAction(e)), phrase, zoneHistorique);
      majPhrase();
      chargerHistorique();
    }
    majBouton();
  }

  const resultat = await fenetreAction({
    titre: T.titreModifier, classe: 'dialogue-formulaire dialogue-tresorerie', libelle: T.enregistrer, libelleRetour: T.fermer,
    contenu: (maj, d) => { majBouton = maj; dire = d; dessiner(); return racine; },
    pret: () => saisieValide() !== null,
    executer,
    messageErreur: messageEcriture,
  });
  if (resultat?.resultat) direAvertissements(resultat.resultat);
  if (modifie || resultat) surFait?.(resultat?.resultat ?? null);
}

// ————— + Ajouter ▾ (Un décaissement / Un encaissement) —————
/** Le menu « + Ajouter ▾ » (décision du 16/12/2026 : un seul bouton jaune, les deux sens). */
export const TEXTES_AJOUTER = Object.freeze({ bouton: 'Ajouter', decaissement: '↘ Un décaissement', encaissement: '↗ Un encaissement', recherche: 'Rechercher une ligne' });
/** Le texte du survol tant que l'accès à la base n'est pas confirmé (le bouton est grisé). */
export const TEXTE_ATTENTE_BASE = 'En attente de la connexion à la base';
/**
 * Le bouton jaune « + Ajouter ▾ » de l'Échéancier et de « Solde à venir » (le même partout) : son menu « ↘ Un décaissement » / « ↗ Un encaissement » ouvre la fenêtre d'ajout dans ce sens.
 * Grisé (avec un survol qui dit pourquoi) tant que `activer(true)` n'a pas été appelé : la fenêtre lit la base dès le clic. `surFait` : après un ajout (la page relit ses chiffres).
 * Rend { element, activer }.
 */
export function boutonAjouter({ donnees, surFait }) {
  const ouvrir = (sens) => ouvrirFenetreAjouter({ donnees, sens, surFait });
  const b = h('button', { type: 'button', class: 'bouton bouton-principal', 'aria-haspopup': 'menu', 'aria-expanded': 'false', disabled: true, title: TEXTE_ATTENTE_BASE, dataset: { role: 'ajouter' },
    onclick: () => ouvrirMenu(b, [
      { libelle: TEXTES_AJOUTER.decaissement, action: () => ouvrir('sortie') },
      { libelle: TEXTES_AJOUTER.encaissement, action: () => ouvrir('entree') },
    ], { id: 'menu-ajouter' }) }, icone('plus', { taille: 16 }), TEXTES_AJOUTER.bouton, icone('chevron-down', { taille: 14 }));   // même forme que « Envoyer ▾ » de l'éditeur de devis
  const activer = (oui) => { b.disabled = !oui; if (oui) b.removeAttribute('title'); else b.title = TEXTE_ATTENTE_BASE; };
  return { element: b, activer };
}

/**
 * D2b (19/12/2026) : « Ajouter un décaissement » / « Ajouter un encaissement ». Trois choses obligatoires : le Bénéficiaire (ou le Payeur), le Montant, l'Échéance ; facultatifs : N° et date de facture (30/12/2026), note. La personne en face se
 * cherche dans la case (fournisseurs des Achats, fiches du base des fiches) ou se crée sur place (« + Créer »). Le sens est celui du menu « + Ajouter ▾ ». Un seul appel à la porte
 * la porte d’ajout du serveur (donnees.ajouterMouvement) : la base décide (signe, fiche archivée, doublon de nom, un seul « en face ») ; ici seulement la forme et les messages.
 * Plus de société, d'avoir, de moyen, de délégation ni de « dépense qui revient » (décisions 62 à 64 du 19/12/2026).
 */
export async function ouvrirFenetreAjouter({ donnees, surFait, sens = 'sortie', avecQui = null }) {
  const entree = sens === 'entree';
  const titre = entree ? T.titreEncaissement : T.titreDecaissement;
  const f = { montant: null, echeance: '', numero: '', datePiece: '', note: '', nomConfirme: null };   // nomConfirme : le nom pour lequel « Créer quand même » a été cliqué
  let majBouton = () => {};
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: 'fenetre-ajouter' } });
  const donneesQui = avecQui ?? creerDonneesAvecQui();
  const caseQui = creerCaseFiche({ libelle: libelleAvecQui(sens), donnees: donneesQui, surChange: () => majBouton() });
  const saisie = (cle, el) => { el.addEventListener('input', () => { f[cle] = cle === 'montant' ? parseEuros(el.value) : el.value; majBouton(); }); return champEcrire(el); };
  const caseMontant = saisie('montant', h('input', { type: 'text', inputmode: 'decimal', class: 'champ', placeholder: '0,00', 'aria-required': 'true', dataset: { role: 'saisie-montant' } }));
  const caseEcheance = saisie('echeance', h('input', { type: 'date', class: 'champ', 'aria-required': 'true', dataset: { role: 'saisie-echeance' } }));
  const caseNumero = saisie('numero', h('input', { type: 'text', class: 'champ', maxlength: 100, dataset: { role: 'saisie-numero' } }));
  const caseDatePiece = saisie('datePiece', h('input', { type: 'date', class: 'champ', dataset: { role: 'saisie-date-piece' } }));
  caseDatePiece.addEventListener('keyup', () => majBouton());   // une date tapée à moitié éteint « Enregistrer » (« input » ne part pas tant que la case reste vide)
  racine.append(
    h('section', { class: 'tresorerie-question' }, h('h3', {}, caseQui.libelle, etoile()), caseQui.element),
    h('section', { class: 'tresorerie-question' }, ligneChamp([TA.montant, etoile()], caseMontant), ligneChamp([TA.echeance, etoile()], caseEcheance), ligneChamp(T.numero, caseNumero), ligneChamp(T.dateFacture, caseDatePiece), champNote('', (v) => { f.note = v; }, T.note)),
    h('p', { class: 'tresorerie-aide tresorerie-obligatoire', dataset: { role: 'obligatoire' } }, T.obligatoire));

  const pret = () => !caseDatePiece.validity.badInput && ajoutPret({ choix: caseQui.etat.choix, creation: caseQui.etat.creation, montant: f.montant, echeance: f.echeance });
  let inconnu = false;   // la réponse d'un envoi s'est perdue : on ne sait pas si c'est enregistré
  async function executer() {
    const { choix: ch, creation } = caseQui.etat;
    return donnees.ajouterMouvement(corpsAjout({ sens, choix: ch, creation: ch ? null : creation, montant: f.montant, echeance: f.echeance, numero: f.numero, datePiece: f.datePiece, note: f.note, confirmerDoublon: creation?.nom.trim() === f.nomConfirme }));
  }
  // Un refus de nom déjà pris : la ligne « Une fiche porte déjà ce nom » avec ses deux boutons (rien n'est écrit) ; une réponse perdue : le tableau est relu et la fenêtre reste ouverte.
  const messageErreur = (e) => {
    const c = classerEchecAjout(e);
    if (c.sorte === 'doublon') {
      const nomRefuse = caseQui.etat.creation?.nom.trim() ?? null;
      caseQui.montrerDoublon({ ficheExistante: c.ficheExistante, creerQuandMeme: () => { f.nomConfirme = nomRefuse; racine.closest('.dialogue')?.querySelector('.dialogue-pied .bouton-principal')?.click(); } });
      return '';
    }
    if (c.sorte === 'inconnu') { inconnu = true; surFait?.(null); return TA.inconnuEnregistre; }
    return messageEcriture(e);
  };
  const resultat = await fenetreAction({
    titre, classe: 'dialogue-formulaire dialogue-tresorerie', libelle: T.enregistrer, libelleRetour: T.annuler,
    contenu: (maj) => { majBouton = maj; return racine; }, pret, executer, messageErreur,
  });
  if (resultat?.resultat) { direAvertissements(resultat.resultat); surFait?.(resultat.resultat); }
  return inconnu;
}

// ————— Lignes retirées —————
export async function ouvrirRetirees({ donnees, surFait }) {
  let modifie = false;
  const liste = h('div', { class: 'tresorerie-retirees', dataset: { role: 'retirees' } }, h('p', { class: 'tresorerie-aide' }, T.chargement));
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  async function charger() {
    try {
      const r = await donnees.lireRetirees();
      if (!r.lignes.length) { liste.replaceChildren(h('p', { class: 'etat-vide', role: 'status', dataset: { etat: 'vide' } }, T.retireesVide)); return; }
      liste.replaceChildren(h('ul', { class: 'tresorerie-retirees-liste' }, r.lignes.map((l) => {
        const m = montantRetiree(l);
        return h('li', { dataset: { ligne: l.ligne_id } },
          h('div', { class: 'tresorerie-retiree-texte' }, h('strong', {}, l.nom ?? valeurManquante(BULLES.nom, 'Société')), ' ', l.numero ?? valeurManquante(BULLES.numero, 'N° de facture'), ', ', l.date_piece ? `du ${dateCourte(l.date_piece)}` : valeurManquante(bulleManquante({ origine: l.origine }, 'date'), 'Date de la facture'),
            h('span', { class: 'tresorerie-retiree-montant' }, m ?? valeurManquante(bulleManquante({ origine: l.origine }, 'montant'), 'Montant'))),
          h('small', { class: 'tresorerie-aide' }, l.auto ? T.retireeAuto : (l.raison ?? '')),
          l.note ? h('small', { class: 'tresorerie-aide', dataset: { role: 'note-retiree' } }, `${T.note} : ${l.note}`) : null,
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', 'aria-label': [`${T.remettreLigne} :`, l.nom, l.numero, l.date_piece ? `du ${dateCourte(l.date_piece)}` : null, m].filter(Boolean).join(' '), dataset: { role: 'remettre' }, onclick: async () => {
            erreur.hidden = true;
            try { const res = await donnees.remettre(l.ligne_id); modifie = true; direAvertissements(res); await charger(); } catch (e) { erreur.textContent = messageEcriture(e); erreur.hidden = false; }
          } }, icone('rotate-ccw', { taille: 14 }), T.remettreLigne));
      })));
    } catch { liste.replaceChildren(h('p', { class: 'erreur', role: 'alert' }, T.erreurLecture)); }
  }
  charger();
  await dialogue({ titre: T.titreRetirees, classe: 'dialogue-formulaire dialogue-tresorerie', contenu: h('div', { class: 'pile' }, liste, erreur), boutons: [{ libelle: T.fermer, valeur: true }] });
  if (modifie) surFait?.(null);
}

// ————— T2 : les doublons possibles —————
/** Une case d'une ligne de paire : le texte, ou « – ⓘ » avec la bulle existante du module. */
const caseDoublon = (v, libelle) => (typeof v === 'string' ? v : valeurManquante(v.manque, libelle));
/** Une des deux lignes d'une paire (l'une SOUS l'autre dans la carte). */
function ligneDePaire(cote, role) {
  const c = casesDeCote(cote);
  return h('div', { class: 'tresorerie-doublon-ligne', dataset: { role } },
    h('span', { class: 'tresorerie-doublon-origine' }, c.origine),
    h('span', { class: 'tresorerie-doublon-texte' }, h('strong', {}, caseDoublon(c.nom, 'Société')), ' · ', caseDoublon(c.numero, 'N° de facture'), ' · ', caseDoublon(c.date, 'Date de la facture'), ' · ',
      h('span', { class: 'tresorerie-doublon-montant' }, caseDoublon(c.montant, 'Montant')), ' · ', caseDoublon(c.echeance, 'Échéance')));
}
/**
 * La fenêtre « Doublons possibles » : une carte par paire (la facture reçue par les Achats, puis l'autre ligne en dessous, la raison), deux boutons. Après chaque geste réussi, la paire disparaît
 * et `surFait` relit le tableau (et son bandeau). Un refus du serveur garde la fenêtre ouverte et dit la phrase de la liste fermée.
 */
export async function ouvrirDoublons({ donnees, surFait }) {
  const liste = h('div', { class: 'tresorerie-doublons', dataset: { role: 'doublons' } }, h('p', { class: 'tresorerie-aide' }, TD.chargement));
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  let paires = [];
  let plus = false;
  function dessinerListe() {
    if (!paires.length) { liste.replaceChildren(h('p', { class: 'etat-vide', role: 'status', dataset: { etat: 'vide' } }, TD.aucun)); return; }
    liste.replaceChildren(
      plus ? h('p', { class: 'tresorerie-aide', dataset: { role: 'doublons-plus' } }, TD.plus) : '',
      h('ul', { class: 'tresorerie-doublons-liste' }, paires.map((p) => h('li', { class: 'tresorerie-paire', dataset: { paire: clePaire(p) } },
        ligneDePaire(p.achats, 'ligne-achats'),
        ligneDePaire(p.autre, 'ligne-autre'),
        h('p', { class: 'tresorerie-doublon-raison', dataset: { role: 'raison' } }, `${TD.raison} : ${texteRaison(p.raison)}`),
        h('div', { class: 'tresorerie-doublon-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'relier' }, onclick: () => geste(p, 'relier') }, icone('link', { taille: 14 }), TD.relier),
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'deux-factures' }, onclick: () => geste(p, 'deux') }, TD.deuxFactures))))));
  }
  async function geste(p, quoi) {
    erreur.hidden = true;
    if (quoi === 'relier' && !(await confirmer(TD.confirmerTitre, TD.confirmer, { libelleOk: TD.confirmerOk }))) return;
    try {
      const res = quoi === 'relier' ? await donnees.relier(p.achats.ligne_id, p.autre.ligne_id) : await donnees.pasDoublon(p.achats.ligne_id, p.autre.ligne_id);
      direAvertissements(res);
      toast(quoi === 'relier' ? TD.relie : TD.separees, { type: 'succes' });
      surFait?.(null);
      await charger();   // relue après chaque geste : une ligne reliée peut faire partie d'autres paires, qui disparaissent aussi
    } catch (e) { erreur.textContent = messageEcriture(e); erreur.hidden = false; }
  }
  async function charger() {
    try {
      const r = await donnees.lireDoublons();
      paires = Array.isArray(r?.paires) ? r.paires : [];
      plus = r?.plus === true;
      dessinerListe();
    } catch { liste.replaceChildren(h('p', { class: 'erreur', role: 'alert' }, TD.bulleErreur)); }
  }
  charger();
  await dialogue({ titre: TD.titre, classe: 'dialogue-formulaire dialogue-tresorerie', contenu: h('div', { class: 'pile' }, liste, erreur), boutons: [{ libelle: TD.fermer, valeur: true }] });
}
