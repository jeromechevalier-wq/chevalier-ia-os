// Module Trésorerie, PR 9 : LE CONTENU de l'e-mail du lundi (fonctions pures : aucune base, aucun réseau, aucune horloge, aucun envoi). Le même contenu sert l'e-mail (HTML et texte) ET l'aperçu de l'écran
// (Réglages > Trésorerie > « E-mail du lundi ») : un seul endroit pour les règles. Les 6 rubriques sont les vues de la barre (À encaisser en retard, À payer en retard, À payer sous 7 jours, À encaisser sous 7 jours, Lettres de change à 30 jours, Sans date) :
// mêmes mots, mêmes lignes, mêmes nombres et mêmes totaux (en_retard et sans_date par `construireTableau`, le reste par `construireProchaines`) ; le solde est celui de la Prévision (`construirePrevision`). Chaque ligne est dans UNE seule rubrique, sauf une délégation sans date (aussi dans Sans date, comme dans la barre).
// L'e-mail contient TOUT, salaires compris (spec §10) : il ne part qu'à des personnes autorisées (tresorerie-courriel.js). Montants en euros, jamais de dollars. Un montant absent s'écrit « – montant à
// confirmer » et n'entre dans aucun total. Aucune image distante, aucun script ; tout texte inséré est échappé.
import { construireTableau, construireProchaines, sommeDelegation, nbFactures, JOURS_PROCHE, JOURS_LETTRE_A_VENIR } from './tresorerie-onglets.js';
import { PHRASE_ROTATION_COURTE } from './tresorerie-sauvegarde-rotation.js';
import { FORME_ID_DRIVE } from './tresorerie-sauvegarde-drive.js';

export const OBJET_COURRIEL = 'Trésorerie, les factures à ne pas oublier';
export const BOUTON_COURRIEL = 'Ouvrir la trésorerie';
export const PHRASE_SANS_SOLDE = 'Aucun solde tapé : tape le solde lu à la banque dans le Solde à venir.';
export const RAISON_SOLDE_ABSENT = 'pas assez de données : vérifie le solde tapé dans le Solde à venir';
export const TEXTE_MONTANT_ABSENT = '– montant à confirmer';
/** La pièce jointe (le classeur Excel) : jointe, ou absente parce que trop grosse / non fabriquée (le bouton de l'e-mail reste le recours). */
export const PIECE_ABSENTE = 'Le classeur Excel n\'a pas pu être joint à cet e-mail : télécharge-le depuis la trésorerie (Réglages, Sauvegarde).';
export const textePieceJointe = (nom) => `Le classeur Excel de la trésorerie est joint à cet e-mail (${nom}). Il contient des salaires : ne le transfère pas.`;
export const TEXTE_SOCIETE_ABSENTE = '– société non renseignée';
/** T1b : la copie de nuit vers le dossier Drive (avant le bouton). Le lien est fabriqué par le serveur depuis le réglage ; la date vient de la vue des copies (085). */
export const SAUVEGARDE_PAS_BRANCHEE = 'Copie de secours : pas encore branchée.';
export const SAUVEGARDE_DEBUT = `Copie de secours (${PHRASE_ROTATION_COURTE}) : `;
export const SAUVEGARDE_LIEN = 'ouvrir le dossier';
export const SAUVEGARDE_DERNIERE = 'Dernière copie réussie : ';
export const SAUVEGARDE_JAMAIS = 'jamais';
export const SAUVEGARDE_ILLISIBLE = '– (pas pu être lue)';
const PREFIXE_DOSSIER = 'https://drive.google.com/drive/folders/';
/** La forme STRICTE du lien (la même que l'écran) : le préfixe du dossier puis un identifiant Drive, rien d'autre. */
const lienStrict = (v) => typeof v === 'string' && v.startsWith(PREFIXE_DOSSIER) && FORME_ID_DRIVE.test(v.slice(PREFIXE_DOSSIER.length));

/** Les rubriques, dans l'ordre de l'e-mail. `vide` : la phrase écrite quand il n'y a rien (l'e-mail part même quand il n'y a rien). */
export const RUBRIQUES = Object.freeze([
  { id: 'a_encaisser_en_retard', titre: 'À encaisser en retard', vide: 'Rien à encaisser en retard' },
  { id: 'en_retard', titre: 'À payer en retard', vide: 'Rien à payer en retard' },
  { id: 'a_payer', titre: `À payer sous ${JOURS_PROCHE} jours`, vide: `Rien à payer sous ${JOURS_PROCHE} jours` },
  { id: 'a_recevoir', titre: `À encaisser sous ${JOURS_PROCHE} jours`, vide: `Rien à encaisser sous ${JOURS_PROCHE} jours` },
  { id: 'lettres', titre: `Lettres de change à ${JOURS_LETTRE_A_VENIR} jours`, vide: `Aucune lettre de change à ${JOURS_LETTRE_A_VENIR} jours` },
  { id: 'sans_date', titre: 'Sans date', vide: 'Aucune facture sans date' },
]);
const rubriqueDe = (id) => RUBRIQUES.find((r) => r.id === id);

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
/** Un montant en centimes → « 1 000,00 € » (jamais de dollars). */
export const euros = (centimes) => ((Number.isInteger(centimes) ? centimes : 0) / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** « JJ/MM » dans l'année d'aujourd'hui, « JJ/MM/AA » sinon (une facture de l'an dernier ne se lit pas comme de cette année). */
function dateCourte(date, aujourdhui) {
  const m = DATE.exec(String(date ?? ''));
  if (!m) return null;
  return String(aujourdhui ?? '').slice(0, 4) !== m[1] ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : `${m[3]}/${m[2]}`;
}
const dateLongue = (date) => { const m = DATE.exec(String(date ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

/**
 * Le bloc « Copie de secours » (e-mail ET aperçu de l'écran : un seul endroit). `s` : null (pas branchée) ou { lien, derniere_jour, lue } ; `lue: false` = la date n'a pas pu être lue.
 * Rend des lignes { texte, lien?, lienTexte? } : la première porte le lien du dossier, la seconde la date de la dernière copie réussie (JJ/MM/AAAA, « jamais » ou « – (pas pu être lue) »).
 */
export function lignesSauvegarde(s) {
  const lien = s && lienStrict(s.lien) ? s.lien : null;
  if (!lien) return [{ texte: SAUVEGARDE_PAS_BRANCHEE }];
  const jour = s.lue === false ? SAUVEGARDE_ILLISIBLE : (dateLongue(s.derniere_jour) || SAUVEGARDE_JAMAIS);
  return [{ texte: SAUVEGARDE_DEBUT, lien, lienTexte: SAUVEGARDE_LIEN }, { texte: `${SAUVEGARDE_DERNIERE}${jour}` }];
}
const somme = (lignes) => lignes.reduce((t, x) => t + (Number.isInteger(x.montant) ? x.montant : 0), 0);

/** Une ligne de l'écran → une ligne de l'e-mail (montant en valeur absolue, le côté se dit par un mot). */
function ligneDeCourriel(x, aujourdhui, coteParDefaut) {
  const cote = x.etat === 'a_recevoir' ? 'recevoir' : x.etat === 'delegation' ? 'delegation' : coteParDefaut ?? (Number.isInteger(x.montant) && x.montant > 0 ? 'recevoir' : 'payer');
  return {
    nom: typeof x.nom === 'string' && x.nom.trim() !== '' ? x.nom : null,
    numero: typeof x.numero === 'string' && x.numero.trim() !== '' ? x.numero : null,
    echeance: x.echeance ?? null,
    quand: x.echeance ? `prévue le ${dateCourte(x.echeance, aujourdhui)}` : 'sans date',
    montant: Number.isInteger(x.montant) ? Math.abs(x.montant) : null,
    cote,
    lettre: x.moyen === 'traite',
  };
}

/**
 * `construireCourriel({ lignes, prevision, aujourdhui, lien })` → { objet, aujourdhui, rubriques, delegation, solde, lien, texte, html }.
 *  - `lignes` : les lignes brutes (`ligneBrute`) de la vue des échéances ; `prevision` : la réponse de `construirePrevision` ; `aujourdhui` : « AAAA-MM-JJ » donné par la base ; `lien` : l'adresse de l'écran.
 */
export function construireCourriel({ lignes, prevision, aujourdhui, lien, piece = undefined, sauvegarde = undefined }) {
  const retard = construireTableau(lignes, { aujourdhui, vue: 'en_retard' });
  const sansDate = construireTableau(lignes, { aujourdhui, vue: 'sans_date' });
  const proches = construireProchaines(lignes, { aujourdhui });
  const rubrique = (id, brutes, cote, plus = {}) => {
    const mails = brutes.map((x) => ligneDeCourriel(x, aujourdhui, cote));
    return { id, titre: rubriqueDe(id).titre, vide: rubriqueDe(id).vide, nb: nbFactures(brutes), total: somme(mails), lignes: mails, ...plus };
  };
  // « Sans date » : EXACTEMENT la vue `sans_date` de la barre (délégations sans date comprises) : même nombre de factures, un seul montant « dont à payer ».
  const sansDateMails = sansDate.lignes.map((x) => ligneDeCourriel(x, aujourdhui, null));
  const sansDateRubrique = {
    id: 'sans_date', titre: rubriqueDe('sans_date').titre, vide: rubriqueDe('sans_date').vide, nb: sansDate.vues.sans_date.nb, total: sansDate.vues.sans_date.total, lignes: sansDateMails,
  };
  const lettres = rubrique('lettres', proches.lettres, null);
  lettres.totaux = { a_payer: somme(lettres.lignes.filter((l) => l.cote === 'payer')), a_recevoir: somme(lettres.lignes.filter((l) => l.cote === 'recevoir')) };
  lettres.total = lettres.totaux.a_payer;
  const rubriques = [
    rubrique('a_encaisser_en_retard', proches.a_encaisser_en_retard, 'recevoir'),
    // « En retard » : le nombre et le total du bandeau de l'écran (une facture coupée en parts ne compte qu'une fois).
    rubrique('en_retard', retard.lignes, 'payer', { nb: retard.bandeau.nb, total: retard.bandeau.total }),
    rubrique('a_payer', proches.a_payer, 'payer'),
    rubrique('a_recevoir', proches.a_recevoir, 'recevoir'),
    // Lettres de change : deux sens, jamais additionnés en un seul chiffre (à payer / à encaisser séparés) ; `total` = la part à payer, comme « dont à payer » de la barre.
    lettres,
    sansDateRubrique,
  ];
  // Délégation : seules les lignes FOURNISSEUR (même règle que le total de l'écran) ; total NET : un avoir se retire, une ligne client marquée délégation ne compte pas (16/12/2026).
  const delegationFournisseurs = proches.delegation.filter((x) => x.sens === 'fournisseur');
  const delegation = { nb: nbFactures(delegationFournisseurs), total: sommeDelegation(delegationFournisseurs) };
  const solde = prevision?.saisie
    ? { saisi: true, va_rester: prevision.va_rester ?? null, solde_calcule: prevision.solde_calcule ?? null, fin_mois: prevision.fin_mois ?? null }
    : { saisi: false, va_rester: null, solde_calcule: null, fin_mois: prevision?.fin_mois ?? null };
  // `piece` : { nom } si le classeur est joint ; null si absent (trop gros) ; undefined (aperçu) = rien n'est dit.
  const contenu = { objet: OBJET_COURRIEL, aujourdhui, rubriques, delegation, solde, lien: typeof lien === 'string' ? lien : '', piece: piece === undefined ? undefined : (piece === null ? null : { nom: String(piece.nom) }),
    // T1b : `sauvegarde` absent (undefined) = rien n'est dit ; null = « pas encore branchée » ; sinon le lien du dossier et la dernière copie réussie.
    sauvegarde: sauvegarde === undefined ? undefined : lignesSauvegarde(sauvegarde) };
  return { ...contenu, texte: texteDe(contenu), html: htmlDe(contenu) };
}

// ------------------------------------------------------------------ rendu

const echapper = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
const montantTexte = (centimes) => (centimes === null ? TEXTE_MONTANT_ABSENT : euros(centimes));
const MOT_COTE = Object.freeze({ payer: 'à payer', recevoir: 'à encaisser', delegation: 'délégation' });
/** « Société A, facture F1, prévue le 30/09 » : le côté (à payer, à recevoir) s'écrit quand il n'est pas évident (date à compléter, à recevoir). */
export const libelleLigne = (l, rubriqueId) => `${l.nom ?? TEXTE_SOCIETE_ABSENTE}${l.numero ? `, facture ${l.numero}` : ''}, ${l.quand}${rubriqueId === 'sans_date' || rubriqueId === 'a_recevoir' || rubriqueId === 'a_encaisser_en_retard' || rubriqueId === 'lettres' ? ` (${MOT_COTE[l.cote]})` : ''}${l.lettre && rubriqueId !== 'lettres' ? ' (lettre de change)' : ''}`;
export const montantLigne = montantTexte;

/** Le titre d'une rubrique avec son nombre et son total (« En retard : 8 factures, 100 € »). */
export function enteteRubrique(r) {
  if (r.nb === 0 && r.lignes.length === 0) return r.titre;
  if (r.id === 'sans_date') {
    return `${r.titre} : ${pluriel(r.nb, 'facture', 'factures')}, dont à payer ${euros(r.total)}`;
  }
  if (r.id === 'lettres') return `${r.titre} : ${pluriel(r.nb, 'facture', 'factures')}, à payer ${euros(r.totaux.a_payer)}, à encaisser ${euros(r.totaux.a_recevoir)}`;
  return `${r.titre} : ${pluriel(r.nb, 'facture', 'factures')}, ${euros(r.total)}`;
}
/** Les phrases du solde (la Prévision) : « – » et la raison quand aucun solde n'est tapé. */
export const phrasesSolde = (s) => (s.saisi
  ? [`Solde prévu à la fin du mois : ${s.va_rester === null ? `– (${RAISON_SOLDE_ABSENT})` : euros(s.va_rester)}`, `Solde calculé aujourd'hui : ${s.solde_calcule === null ? `– (${RAISON_SOLDE_ABSENT})` : euros(s.solde_calcule)}`]
  : [`Solde prévu : – (${PHRASE_SANS_SOLDE})`]);
export const phraseDelegation = (d) => `Délégation de paiement (payée par les clients) : ${pluriel(d.nb, 'facture', 'factures')}, ${euros(d.total)}. Elle n'est dans aucune rubrique à payer.`;

function texteDe(c) {
  const sortie = [c.objet, `Situation du ${dateLongue(c.aujourdhui)}`, ''];
  for (const r of c.rubriques) {
    sortie.push(enteteRubrique(r));
    if (r.lignes.length === 0) sortie.push(`  ${r.vide}`);
    for (const l of r.lignes) sortie.push(`  - ${libelleLigne(l, r.id)} : ${montantTexte(l.montant)}`);
    sortie.push('');
  }
  if (c.delegation.nb > 0) sortie.push(phraseDelegation(c.delegation), '');
  sortie.push(...phrasesSolde(c.solde), '');
  if (c.piece !== undefined) sortie.push(c.piece === null ? PIECE_ABSENTE : textePieceJointe(c.piece.nom), '');
  if (c.sauvegarde !== undefined) sortie.push(...c.sauvegarde.map((l) => (l.lien ? `${l.texte}${l.lienTexte} ${l.lien}` : l.texte)), '');
  if (c.lien) sortie.push(`${BOUTON_COURRIEL} : ${c.lien}`);
  return sortie.join('\n');
}

// Couleurs écrites en dur : un e-mail n'a pas les variables de l'application ; fond ET texte explicites pour que le message se lise dans un lecteur clair comme sombre. La couleur ne porte jamais seule le sens.
const FOND = '#ffffff';
const TEXTE = '#1f2328';
const DISCRET = '#59636e';
const FILET = '#d0d7de';
const ACCENT = '#f2c200';
const ROUGE = '#b42318';

function htmlDe(c) {
  const bloc = (r) => {
    const rouge = (r.id === 'en_retard' || r.id === 'a_encaisser_en_retard') && r.nb > 0;
    const titre = `<div style="font-weight:700;margin:20px 0 6px;color:${rouge ? ROUGE : TEXTE}">${rouge ? '&#9679; ' : ''}${echapper(enteteRubrique(r))}</div>`;
    if (r.lignes.length === 0) return `${titre}<div style="color:${DISCRET};padding:4px 0">${echapper(r.vide)}</div>`;
    const lignes = r.lignes.map((l) => `<tr><td style="padding:6px 0;border-bottom:1px solid ${FILET};color:${TEXTE}">${echapper(libelleLigne(l, r.id))}</td>`
      + `<td style="padding:6px 0 6px 12px;border-bottom:1px solid ${FILET};text-align:right;white-space:nowrap;color:${l.montant === null ? DISCRET : TEXTE}">${echapper(montantTexte(l.montant))}</td></tr>`).join('');
    return `${titre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${lignes}</table>`;
  };
  const solde = phrasesSolde(c.solde).map((p) => `<div style="padding:2px 0;color:${TEXTE}">${echapper(p)}</div>`).join('');
  const delegation = c.delegation.nb > 0 ? `<div style="margin-top:16px;color:${DISCRET};font-size:13px">${echapper(phraseDelegation(c.delegation))}</div>` : '';
  const pj = c.piece === undefined ? '' : `<div style="margin-top:14px;color:${DISCRET};font-size:13px">${echapper(c.piece === null ? PIECE_ABSENTE : textePieceJointe(c.piece.nom))}</div>`;
  const sauvegarde = c.sauvegarde === undefined ? '' : `<div style="margin-top:14px;color:${DISCRET};font-size:13px">${c.sauvegarde.map((l) => `<div style="padding:2px 0">${echapper(l.texte)}`
    + `${l.lien ? `<a href="${echapper(l.lien)}" style="color:${TEXTE};text-decoration:underline">${echapper(l.lienTexte)}</a>` : ''}</div>`).join('')}</div>`;
  const bouton = c.lien ? `<p style="margin:24px 0 0"><a href="${echapper(c.lien)}" style="display:inline-block;background:${ACCENT};color:#1f2328;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:6px">${echapper(BOUTON_COURRIEL)}</a></p>` : '';
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
    + `<title>${echapper(c.objet)}</title></head><body style="margin:0;padding:16px;background:${FOND};color:${TEXTE};font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.4">`
    + `<div style="max-width:640px;margin:0 auto"><h1 style="font-size:18px;margin:0 0 4px;color:${TEXTE}">${echapper(c.objet)}</h1>`
    + `<div style="color:${DISCRET};font-size:13px">Situation du ${echapper(dateLongue(c.aujourdhui))}</div>`
    + `${c.rubriques.map(bloc).join('')}${delegation}`
    + `<div style="margin-top:20px;padding-top:10px;border-top:2px solid ${FILET}">${solde}</div>${pj}${sauvegarde}${bouton}</div></body></html>`;
}
