// Module Trésorerie (PR 4) : les fenêtres « Modifier une facture », « + Facture » et « Lignes retirées ». Aucune règle métier ici : chaque geste est UN appel à une porte du serveur (donnees.js),
// qui décide (signe, échéance remplacée, délégation, doublon, avertissements) et note qui a fait quoi. Une fenêtre qui écrit reste OUVERTE si le serveur refuse (fenetreAction) : la saisie est gardée.
// Les cases à écrire sont jaune clair avec un crayon ; les cases calculées restent grises. Une donnée manquante s'écrit « – » suivi d'un ⓘ qui dit pourquoi.
import { h, icone, dialogue, confirmer, toast, valeurManquante, vider, ouvrirMenu } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { moduleRetireAuCompte } from '../../os/comptes-maison.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { BULLES, bulleManquante, cleNom, dateCourte } from './logique.js';
import {
  MOYENS_CHOIX, libelleMoyen, REPETITIONS_CHOIX, TEXTES_FENETRES as T, actionsPossibles, comparerParts, dateHeure, datesDesParts, eurosChamp, eurosTexte, facturesDeSociete, libelleFacture, libellePar,
  messageEcriture, montantRetiree, parseEuros, partsEgales, phraseConfirmation, phrasesAvertissements, resumeHistorique, societesDuChoix, avoirSelonSens, sensPropose,
} from './logique-fenetres.js';
import { TEXTES_DOUBLONS as TD, casesDeCote, clePaire, texteRaison } from './logique-doublons.js';

export const champEcrire = (el) => { el.classList.add('tresorerie-case-ecrire'); return el; };
/** Des choix en pastilles (comme le dessin 5) : une seule valeur ; la pastille choisie s'allume. */
export function pastilles({ nom, options, valeur, role, surChoix }) {
  const groupe = h('div', { class: 'tresorerie-actions', role: 'radiogroup', dataset: { role } });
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
export const choix = (options, valeur, vide = null) => [...(vide ? [h('option', { value: '' }, vide)] : []), ...options.map((o) => h('option', { value: o.valeur, selected: o.valeur === valeur }, o.libelle))];

/** Dit les avertissements de la base (jamais bloquants) puis rend ce qui a été fait. */
export function direAvertissements(resultat) {
  for (const phrase of phrasesAvertissements(resultat)) toast(phrase, { type: 'info', duree: 6000 });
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
    etat.champs = e ? { montant: e.montant_piece ?? e.montant, numero: e.numero ?? '', date_piece: e.date_piece ?? '', date_echeance: e.date_echeance ?? '', moyen: e.moyen ?? '', avoir: e.avoir } : {};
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
      case 'corriger': return corrections(e).length ? {} : null;
      default: return {};
    }
  }
  /** Les champs réellement changés (liste de [clé, valeur envoyée, texte lisible]). */
  function corrections(e) {
    const c = etat.champs;
    const achats = e.origine === 'achats';
    const liste = [];
    if (!achats && Number.isInteger(c.montant) && c.montant !== (e.montant_piece ?? e.montant)) liste.push(['montant', c.montant, `montant ${eurosTexte(c.montant)}`]);
    if (!achats && (c.numero ?? '') !== (e.numero ?? '') && c.numero !== '') liste.push(['numero', c.numero, `numéro ${c.numero}`]);
    if (!achats && c.date_piece && c.date_piece !== e.date_piece) liste.push(['date_piece', c.date_piece, `date de la facture ${dateCourte(c.date_piece)}`]);
    if (!achats && c.avoir !== e.avoir) liste.push(['avoir', c.avoir, c.avoir ? 'avoir' : 'plus un avoir']);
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
    const s = h('select', { class: 'champ', dataset: { role: 'choix-societe' }, onchange: (ev) => { etat.cle = ev.target.value; etat.id = null; etat.action = null; initialiserChamps(); const dispo = pasPayees(); if (dispo.length === 1) { etat.id = dispo[0].echeance_id; initialiserChamps(); } dessiner(); } },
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

  const apercuFacture = (e) => h('dl', { class: 'tresorerie-apercu', dataset: { role: 'apercu' } },
    h('dt', {}, 'Montant'), h('dd', {}, Number.isInteger(e.montant) ? eurosTexte(e.montant) : valeurManquante(bulleManquante(e, 'montant'), 'Montant')),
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
    const c = etat.champs;
    const bloque = (el) => { if (achats) { el.disabled = true; el.classList.remove('tresorerie-case-ecrire'); } return el; };
    const saisir = (cle, el) => { el.addEventListener('input', () => { c[cle] = el.type === 'checkbox' ? el.checked : el.value; if (cle === 'montant') c.montant = parseEuros(el.value); majPhrase(); majBouton(); }); return el; };
    return h('div', { class: 'tresorerie-panneau', dataset: { role: 'corriger' } },
      // Achats retirés au compte (réservés au titulaire, `modules_jerome_seul`, 16/12/2026) : l'aide reste, sans lien vers un module que ce compte ne voit pas.
      achats ? h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-achats' } }, T.corrigerAchatsAide,
        ...(!moduleRetireAuCompte('achatsfactures') ? [' ', h('a', { href: lien('achatsfactures/liste'), dataset: { role: 'lien-achats' } }, T.corrigerAchats)] : [])) : null,
      e.nb_parts > 1 ? h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-parts' } }, T.partsDejaFaites) : null,
      rangee(T.montant, bloque(champEcrire(saisir('montant', h('input', { type: 'text', inputmode: 'decimal', class: 'champ', value: Number.isInteger(c.montant) ? eurosChamp(c.montant) : '', dataset: { role: 'saisie-montant' } }))))),
      rangee(T.numero, bloque(champEcrire(saisir('numero', h('input', { type: 'text', class: 'champ', maxlength: 100, value: c.numero ?? '', dataset: { role: 'saisie-numero' } }))))),
      rangee(T.dateFacture, bloque(champEcrire(saisir('date_piece', h('input', { type: 'date', class: 'champ', value: c.date_piece ?? '', dataset: { role: 'saisie-date-piece' } }))))),
      e.nb_parts > 1 || e.solde ? null : rangee(T.aPayerLe, champEcrire(saisir('date_echeance', h('input', { type: 'date', class: 'champ', value: c.date_echeance ?? '', dataset: { role: 'saisie-echeance' } })))),
      e.solde ? null : rangee(T.moyen, champEcrire(saisir('moyen', h('select', { class: 'champ', dataset: { role: 'saisie-moyen' } }, choix(MOYENS_CHOIX, c.moyen ?? '', T.sansMoyen))))),
      h('label', { class: 'tresorerie-case-a-cocher' }, bloque(saisir('avoir', h('input', { type: 'checkbox', checked: c.avoir === true, dataset: { role: 'saisie-avoir' } }))), T.avoir));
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

  // L'historique de la ligne : en mots, avec « Défaire » sur le dernier changement seulement.
  const zoneHistorique = h('details', { class: 'tresorerie-historique', dataset: { role: 'historique' } });
  async function chargerHistorique() {
    const e = courante();
    zoneHistorique.hidden = !e;
    if (!e || etat.histoPour === e.echeance_id) return;   // relue seulement quand la facture change (ou après un « Défaire »)
    etat.histoPour = e.echeance_id;
    zoneHistorique.replaceChildren(h('summary', {}, T.historique), h('p', { class: 'tresorerie-aide' }, T.chargement));
    try {
      const r = await donnees.lireHistorique(e.ligne_id);
      if (courante() !== e) return;
      etat.historique = r.entrees;
      zoneHistorique.replaceChildren(h('summary', {}, `${T.historique} (${r.entrees.length})`), r.entrees.length ? h('ul', { class: 'tresorerie-historique-liste' }, r.entrees.map((x) => h('li', { class: x.defait ? 'defait' : '', dataset: { historique: x.id } },
        h('span', { class: 'tresorerie-historique-texte' }, `${resumeHistorique(x)}${x.defait ? ` (${T.defait})` : ''}`),
        h('small', { class: 'tresorerie-historique-qui' }, `${dateHeure(x.quand)} · ${x.qui ?? ''} ${libellePar(x.par_ou)}`.trim()),
        x.defaisable ? h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'defaire' }, onclick: () => defaire(x) }, icone('undo-2', { taille: 14 }), T.defaire) : null))) : h('p', { class: 'tresorerie-aide' }, T.historiqueVide));
    } catch { zoneHistorique.replaceChildren(h('summary', {}, T.historique), h('p', { class: 'erreur' }, T.erreurLecture)); }
  }
  async function defaire(entree) {
    let r;
    try { r = await donnees.defaire(entree.id); } catch (err) { dire(messageEcriture(err)); return; }
    modifie = true;
    direAvertissements(r);
    try { await recharger(); } catch { dire(T.erreurLecture); }   // le changement est défait même si la relecture échoue : on le dit séparément
  }
  async function recharger() {
    const garde = etat.id;
    etat.histoPour = null;
    data = await donnees.lireFenetre({ echeanceId: garde });
    if (!courante()) etat.id = null;
    etat.action = null; initialiserChamps(); dessiner();
  }

  function dessiner() {
    const e = courante();
    vider(racine);
    racine.append(
      h('section', { class: 'tresorerie-question' }, h('h3', {}, `1. ${T.question1}`), selectSociete()),
      h('section', { class: 'tresorerie-question' }, h('h3', {}, `2. ${T.question2}`), selectFacture(), e ? apercuFacture(e) : null),
    );
    if (e) {
      racine.append(h('section', { class: 'tresorerie-question' }, h('h3', {}, `3. ${T.question3}`),
        h('div', { class: 'tresorerie-actions', role: 'radiogroup', 'aria-label': T.question3, dataset: { role: 'actions' } }, actionsPossibles(e).map((a) => h('label', { class: `tresorerie-action${etat.action === a.id ? ' choisie' : ''}`, dataset: { action: a.id } },
          h('input', { type: 'radio', name: 'tresorerie-action', value: a.id, checked: etat.action === a.id, onchange: () => { etat.action = a.id; etat.date = a.id === 'date' ? (e.date_echeance ?? data.aujourdhui) : (a.id === 'payer' && e.solde ? (e.regle_le ?? data.aujourdhui) : data.aujourdhui); if (a.id === 'payer') etat.moyen = e.moyen ?? ''; dessiner(); } }), a.libelle))),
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
 * `sens` (PR C) : « sortie » (décaissement) ou « entree » (encaissement), choisi au menu « + Ajouter ▾ ». Le sens choisi l'emporte TOUJOURS : choisir une société existante ne l'efface pas ; l'avoir
 * est déduit de (sens choisi, sens de la société) (`avoirSelonSens`) et une phrase grise dit ce qui sera enregistré, à la place de la case « C'est un avoir ». Sans `sens` (ancien appelant),
 * la fenêtre est celle d'avant (case « C'est un avoir »).
 */
export async function ouvrirFenetreAjouter({ donnees, surFait, sens = null }) {
  const avecSens = sens === 'sortie' || sens === 'entree';
  const titre = !avecSens ? T.titreAjouter : sens === 'sortie' ? T.titreDecaissement : T.titreEncaissement;
  // Les mots suivent le sens : « Un encaissement » dit « À encaisser le », « Réglé par », « Cet encaissement revient ? » (relecture Fable de la PR C).
  const entree = sens === 'entree';
  const mots = { date: entree ? T.aEncaisserLe : T.aPayerLe, moyen: entree ? T.reglePar : T.moyen, revient: entree ? T.revientEncaissement : T.revient };
  let data;
  try { data = await donnees.lireFenetre(); } catch (e) { await dialogue({ titre, contenu: h('p', { class: 'erreur', role: 'alert' }, T.erreurLecture), boutons: [{ libelle: T.fermer, valeur: true }] }); return; }
  const societes = societesDuChoix(data.societes, []).filter((s) => s.societe_id);
  const f = { cle: '', nouveau: false, nom: '', sens: avecSens ? sensPropose(sens) : 'fournisseur', numero: '', date_piece: '', montant: null, date_echeance: '', moyen: '', avoir: false, repetition: 'non', delegation: false };
  // La phrase grise (fenêtre à sens) : ce qui sera enregistré, selon la société choisie (ou le sens proposé pour une nouvelle société).
  const phraseSens = h('p', { class: 'tresorerie-aide tresorerie-phrase-sens', role: 'status', dataset: { role: 'phrase-sens' } });
  const majSens = () => {
    if (!avecSens) return;
    const r = avoirSelonSens(sens, f.sens);
    f.avoir = r.avoir;
    phraseSens.textContent = r.phrase;
    phraseSens.dataset.avoir = String(r.avoir);
  };
  const racine = h('div', { class: 'tresorerie-fenetre pile', dataset: { role: 'fenetre-ajouter' } });
  const alerteDoublon = h('div', { class: 'tresorerie-doublon', role: 'status', hidden: true, dataset: { role: 'doublon' } });
  let majBouton = () => {};
  const societeChoisie = () => societes.find((s) => s.societe_id === f.cle) ?? null;

  async function verifierDoublon() {
    alerteDoublon.hidden = true;
    const s = societeChoisie();
    const numero = f.numero.trim();
    if (f.repetition !== 'non' || !numero || (!s && !(f.nouveau && f.nom.trim()))) return;
    try {
      const r = await donnees.chercherDoublon({ societeId: s?.societe_id ?? null, nom: s?.nom ?? (f.nom.trim() || null), numero });
      if (!r.doublons.length) return;
      alerteDoublon.hidden = false;
      alerteDoublon.replaceChildren(icone('triangle-alert', { taille: 16 }), h('div', {}, h('strong', {}, T.doublonTitre),
        ...r.doublons.map((d) => h('p', {}, `Même société, même numéro${d.origine === 'achats' ? ', reçue par les Achats' : ''}${d.date_piece ? ` (facture du ${dateCourte(d.date_piece)})` : ''}${Number.isInteger(d.montant) ? `, ${eurosTexte(d.montant)}` : ''}.`))));
    } catch { /* la vérification ne bloque jamais */ }
  }

  const saisie = (cle, el, apres = null) => { el.addEventListener('input', () => { f[cle] = el.type === 'checkbox' ? el.checked : (cle === 'montant' ? parseEuros(el.value) : el.value); apres?.(); majBouton(); }); return champEcrire(el); };
  const zoneNouvelle = h('div', { class: 'tresorerie-nouvelle-societe pile', dataset: { role: 'nouvelle-societe' } });
  function dessinerNouvelle() {
    zoneNouvelle.hidden = !f.nouveau;
    zoneNouvelle.replaceChildren(...(f.nouveau ? [
      ligneChamp(T.nomSociete, saisie('nom', h('input', { type: 'text', class: 'champ', maxlength: 200, value: f.nom, dataset: { role: 'saisie-nom' } }))),
      h('h3', {}, 'C’est un… (demandé seulement pour une nouvelle société)'),
      pastilles({ nom: 'tresorerie-sens', options: [{ valeur: 'fournisseur', libelle: T.fournisseur }, { valeur: 'client', libelle: T.client }], valeur: f.sens, role: 'sens', surChoix: (v) => { f.sens = v; majSens(); } }),
    ] : []));
  }
  const selectSociete = champEcrire(h('select', { class: 'champ', dataset: { role: 'choix-societe' }, onchange: (ev) => {
    const v = ev.target.value;
    f.nouveau = v === '__nouvelle__';
    f.cle = f.nouveau ? '' : v;
    const s = societeChoisie();
    // Piège (relecture du 16/12) : le sens de la société existante remplace `f.sens`, mais le sens choisi au menu reste la règle : l'avoir est recalculé (`majSens`), jamais le menu oublié.
    if (s) f.sens = s.sens ?? 'fournisseur'; else if (avecSens) f.sens = sensPropose(sens);
    majSens(); dessinerNouvelle(); majBouton(); verifierDoublon();
  } }, h('option', { value: '' }, T.choisirSociete), societes.map((s) => h('option', { value: s.societe_id }, s.nom)), h('option', { value: '__nouvelle__' }, T.nouvelleSociete)));
  // 17/12/2026 (décision du fondateur) : plus de cadre « Famille » ni de case « Salaires » ici ; les deux se règlent sur la fiche de la société (Références › Sociétés). Rien n'est envoyé : la porte
  // laisse la fiche d'une société existante telle quelle et donne à une nouvelle société les valeurs par défaut (famille « normal », pas de salaires).
  const zoneRevient = h('div', { class: 'pile' });
  // Aucune société dans la base (cas vide) : « + Nouvelle société » est choisie d'office, ses cases sont ouvertes (PR C : c'est ici qu'on crée la première société).
  if (!societes.length) { f.nouveau = true; const sel = selectSociete.querySelector?.('select') ?? selectSociete; sel.value = '__nouvelle__'; }
  majSens(); dessinerNouvelle();

  // Les champs de la pièce : gardés en variables pour être cachés quand la dépense revient (17/12/2026) ; leur saisie reste dans `f` et réapparaît au retour à « Non ».
  const ligneNumero = ligneChamp(T.numero, saisie('numero', h('input', { type: 'text', class: 'champ', maxlength: 100, dataset: { role: 'saisie-numero' }, onchange: () => verifierDoublon() })));
  const ligneDatePiece = ligneChamp(T.dateFacture, saisie('date_piece', h('input', { type: 'date', class: 'champ', dataset: { role: 'saisie-date-piece' } })));
  const ligneEcheance = ligneChamp(mots.date, saisie('date_echeance', h('input', { type: 'date', class: 'champ', dataset: { role: 'saisie-echeance' } })));
  const libelleEcheance = ligneEcheance.querySelector('.tresorerie-champ-libelle');
  const caseEcheance = ligneEcheance.querySelector('input');
  // 17/12/2026 : « Payée par le client (délégation) », dans « Un décaissement » seulement, cachée (et sans effet) quand la dépense revient.
  const avecDelegation = sens === 'sortie';
  const caseDelegation = avecDelegation ? h('label', { class: 'tresorerie-case-a-cocher', dataset: { role: 'zone-delegation' } },
    h('input', { type: 'checkbox', dataset: { role: 'saisie-delegation' }, onchange: (ev) => { f.delegation = ev.target.checked; } }), T.delegationAjout) : null;
  function majRevient() {
    const revient = f.repetition !== 'non';
    ligneNumero.hidden = revient;
    ligneDatePiece.hidden = revient;
    if (caseDelegation) caseDelegation.hidden = revient;
    libelleEcheance.replaceChildren(...(revient ? [T.premiereEcheance, etoile()] : [mots.date]));
    if (revient) { caseEcheance.setAttribute('aria-required', 'true'); alerteDoublon.hidden = true; } else { caseEcheance.removeAttribute('aria-required'); verifierDoublon(); }
  }
  zoneRevient.append(h('h3', {}, mots.revient), pastilles({ nom: 'tresorerie-revient', options: REPETITIONS_CHOIX, valeur: f.repetition, role: 'revient', surChoix: (v) => { f.repetition = v; majRevient(); majBouton(); } }), h('p', { class: 'tresorerie-aide' }, T.revientAide));
  const caseMontant = saisie('montant', h('input', { type: 'text', inputmode: 'decimal', class: 'champ', placeholder: '0,00', 'aria-required': 'true', dataset: { role: 'saisie-montant' } }));
  selectSociete.setAttribute('aria-required', 'true');
  majRevient();

  racine.append(
    alerteDoublon,
    h('section', { class: 'tresorerie-question' }, h('h3', {}, T.societe, etoile()), selectSociete, zoneNouvelle),
    h('section', { class: 'tresorerie-bloc-neuf pile', dataset: { role: 'zone-revient' } }, zoneRevient),
    h('section', { class: 'tresorerie-question' },
      ligneNumero,
      ligneDatePiece,
      ligneChamp([T.montant, etoile()], caseMontant),
      ligneEcheance,
      ligneChamp(mots.moyen, saisie('moyen', h('select', { class: 'champ', dataset: { role: 'saisie-moyen' } }, choix(MOYENS_CHOIX, '', T.sansMoyen)))),
      caseDelegation,
      avecSens ? phraseSens : h('label', { class: 'tresorerie-case-a-cocher' }, saisie('avoir', h('input', { type: 'checkbox', dataset: { role: 'saisie-avoir' } })), T.avoir)),
    h('p', { class: 'tresorerie-aide tresorerie-obligatoire', dataset: { role: 'obligatoire' } }, T.obligatoire));

  const pret = () => (societeChoisie() !== null || (f.nouveau && f.nom.trim() !== '')) && Number.isInteger(f.montant) && f.montant > 0 && (f.repetition === 'non' || /^\d{4}-\d{2}-\d{2}$/.test(f.date_echeance));
  async function executer() {
    const s = societeChoisie();
    const revient = f.repetition !== 'non';   // la dépense revient : le numéro et la date de la pièce, cachés, ne partent pas (même s'ils avaient été tapés avant)
    const corps = {
      ...(s ? { societe_id: s.societe_id } : { societe: { nom: f.nom.trim(), sens: f.sens } }),
      montant: f.montant, avoir: f.avoir, repetition: f.repetition,
      ...(!revient && f.numero.trim() ? { numero: f.numero.trim() } : {}), ...(!revient && f.date_piece ? { date_piece: f.date_piece } : {}), ...(f.date_echeance ? { date_echeance: f.date_echeance } : {}), ...(f.moyen ? { moyen: f.moyen } : {}),
    };
    const r = await donnees.ajouter(corps);
    // La ligne est créée : la délégation est posée ensuite par la porte de « Modifier une facture » (aucune porte nouvelle). Son échec ne perd jamais la ligne : il est dit, la fenêtre se ferme.
    if (avecDelegation && f.delegation && !revient) {
      try {
        if (typeof r?.echeance_id !== 'string' || !r.echeance_id) throw new Error('echeance_id absent');
        const d = await donnees.delegation(r.echeance_id, true);
        return { ...r, avertissements: [...(r?.avertissements ?? []), ...(d?.avertissements ?? [])] };
      } catch { toast(T.delegationEchec, { type: 'erreur', duree: 10000 }); }
    }
    return r;
  }
  const resultat = await fenetreAction({
    titre, classe: 'dialogue-formulaire dialogue-tresorerie', libelle: T.enregistrer, libelleRetour: T.fermer,
    contenu: (maj) => { majBouton = maj; return racine; }, pret, executer, messageErreur: messageEcriture,
  });
  if (resultat?.resultat) { direAvertissements(resultat.resultat); surFait?.(resultat.resultat); }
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
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'remettre' }, onclick: async () => {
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
