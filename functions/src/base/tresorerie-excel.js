// Module Trésorerie, PR 7 : LE fabricant du fichier Excel (le seul). Utilisé par le bouton « Excel » de l'écran et par la section « Sauvegarde » (action `tresorerie_exporter_excel`) ; la copie de nuit
// vers OneDrive (PR 8) l'appellera telle quelle. FONCTION PURE : des lignes et une prévision en entrée, les octets d'un .xlsx en sortie ; aucune base, aucun réseau, aucune horloge (« aujourd'hui » est
// donné). Le classeur est fabriqué ICI à partir de rien (jamais le fichier du client) : un onglet par mois, de janvier de l'année en cours (sauvegarde complète : depuis le premier mois) au mois de la dernière échéance connue, puis « Solde à venir ».
// Des VALEURS, jamais de formule. Les lignes de chaque mois viennent de `construireTousLesMois` (tresorerie-onglets.js) : la même règle que l'écran, écrite une seule fois ; un test compare les deux.
// Aucune dépendance de plus : l'écrivain de zip et les outils XML sont ceux du noyau commun (functions/src/excel-commun/). Les textes (états, moyens, bulles) sont les mêmes que ceux de l'écran
// (js/modules/tresorerie/logique.js) : un test les compare mot pour mot, le serveur ne peut pas importer le dossier js/.
import { ecrireZip } from '../excel-commun/zip-classeur.js';
import { encoderTexte, encoderAttribut } from '../excel-commun/xml.js';
import { construireTousLesMois } from './tresorerie-onglets.js';

export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const NOM_ONGLET_PREVISION = 'Solde à venir';
/** Nom du fichier : « 2026-12-15 tresorerie.xlsx » (la date est celle de la base, heure de Paris). Le même nom pour la copie de nuit (PR 8). */
export const nomFichierExcel = (aujourdhui) => `${aujourdhui} tresorerie.xlsx`;
/** T1a : la sauvegarde complète porte un autre nom (on ne la confond pas avec le fichier du bouton « Excel »). */
export const nomFichierSauvegarde = (aujourdhui) => `${aujourdhui} tresorerie (sauvegarde complète).xlsx`;

// ————— Textes : les mêmes que l'écran —————
const MOIS_LONGS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const MOIS_ABREGES = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const MOT_ETAT = Object.freeze({ a_payer: 'à payer', impaye: 'IMPAYÉ', paye: 'PAYÉ', a_recevoir: 'à encaisser', recu: 'ENCAISSÉ', delegation: 'DÉLÉGATION', delegation_reglee: 'DÉLÉGATION' });
export const LIBELLES_MOYENS = Object.freeze({ virement: 'VIR', prelevement: 'PREL', cb: 'CB', cheque: 'CHQ', traite: 'TRAITE', non_renseigne: 'non renseigné' });
export const COLONNES = Object.freeze(['FOURN. / CLIENT', 'N° FACTURE', 'NOTE', 'DATE', 'MONTANT TTC', 'ÉCHÉANCE', 'ÉTAT', 'RÉGLÉ LE', 'RÉGLÉ PAR', 'REMARQUE']);   // « RÉGLÉ PAR » comme l'écran (16/12/2026, décision 5 du look façon Excel)
export const BULLES = Object.freeze({
  echeance: 'Pas de date de paiement. Ajoute-la avec « Changer la date ».',
  numero: 'Numéro de facture non renseigné.',
  date: 'Date de la facture non renseignée.',
  nonLue: 'La facture n’a pas pu être lue. À compléter dans les Achats.',
  montantAConfirmer: 'Repris de la fois d’avant. Corrige-le si besoin.',
  moyen: 'Moyen de paiement non renseigné.',
  dateAVerifier: 'Date lue à vérifier : elle semble éloignée de la date de la facture.',
  nom: 'Société non renseignée.',
  montant: 'Montant non renseigné.',
});
export const TEXTES = Object.freeze({
  aucuneFacture: 'Aucune facture ce mois-ci.',
  aPayer: 'À payer', aRecevoir: 'À encaisser', delegation: 'Délégation (payée par les clients)',
  aucunSolde: 'Tape le solde lu à la banque.',
  indisponible: 'Calcul indisponible.',
  illisible: 'Valeur illisible.',
  note: 'Ce sont des valeurs, sans formule : une modification faite dans ce fichier ne remonte pas dans l’application.',
});

const MOIS = /^(\d{4})-(\d{2})$/;
const libelleMois = (m) => { const x = MOIS.exec(String(m ?? '')); return x ? `${MOIS_LONGS[Number(x[2]) - 1]} ${x[1]}` : ''; };
const moisAbrege = (m) => { const x = MOIS.exec(String(m ?? '')); return x ? MOIS_ABREGES[Number(x[2]) - 1] : ''; };
const JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;
const dateCourte = (d) => { const x = JOUR.exec(String(d ?? '')); return x ? `${x[3]}/${x[2]}/${x[1].slice(2)}` : ''; };
const jourMois = (d) => { const x = JOUR.exec(String(d ?? '')); return x ? `${x[3]}/${x[2]}` : ''; };
const euros = (c) => `${Math.abs(c) % 100 === 0 ? (Math.abs(c) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) : (Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`.replace(/[  ]/g, ' ');

/** « 5 jours de retard », « à payer dans 4 jours » : la même phrase que l'écran lit à voix haute (logique.js, `etiquetteEcheance(...).lu`). */
export function etiquetteLue(etiquette) {
  if (!etiquette) return '';
  const n = etiquette.jours;
  const jours = `${n} ${n > 1 ? 'jours' : 'jour'}`;
  if (etiquette.type === 'retard') return `${jours} de retard`;
  if (etiquette.type === 'traite') { const verbe = etiquette.recevoir ? 'à encaisser' : 'à payer'; return n === 0 ? `lettre de change ${verbe} aujourd’hui` : `lettre de change ${verbe} dans ${jours}`; }
  return n === 0 ? 'à payer aujourd’hui' : `à payer dans ${jours}`;
}
/** « payée en déc. », « réglée par le client le 30/09 » (logique.js, `mentionEtat`). */
export function mentionEtat(l) {
  if (l.etat === 'delegation_reglee') return l.regle_le ? `réglée par le client le ${jourMois(l.regle_le)}` : '';
  if (!l.paye_en) return '';
  return `${l.etat === 'recu' ? 'encaissée' : 'payée'} en ${moisAbrege(l.paye_en)}`;
}
const bulleManquante = (l, cas) => (l.origine === 'achats' && ['nom', 'numero', 'date', 'montant'].includes(cas) ? BULLES.nonLue : BULLES[cas]);

// ————— Sécurité du texte —————
const CARACTERES_INTERDITS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;   // interdits en XML 1.0 (la tabulation, le saut de ligne et le retour chariot sont permis)
const TAILLE_MAX_TEXTE = 32_000;   // une case Excel : 32 767 caractères au plus
/**
 * Un texte écrit dans une case : jamais lu comme une formule. Un texte qui commence par =, +, -, @, une tabulation ou un retour chariot est précédé d'une apostrophe (même règle que les CSV du
 * dépôt, js/modules/achatscommun/csv.js) ; la case est en plus déclarée « texte » (inlineStr). Les caractères interdits en XML sont retirés.
 */
export function texteSur(valeur) {
  const t = String(valeur ?? '').replace(CARACTERES_INTERDITS, '').slice(0, TAILLE_MAX_TEXTE);
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
}

// ————— Les styles (fabriqués à la demande, dédoublonnés) —————
const FONTS = Object.freeze({
  normal: '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  gras: '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  italique: '<font><i/><sz val="11"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>',
  entete: '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
  titre: '<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>',
  note: '<font><i/><sz val="9"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>',
});
// Les couleurs des familles de l'écran (impayé gris, payé bleu, client vert, délégation bleu soutenu, en-tête orange, case à écrire jaune, case calculée grise).
const FONDS = Object.freeze({ entete: 'FFB45F06', impaye: 'FFD9D9D9', paye: 'FFD0E2F3', a_recevoir: 'FFD9EAD3', delegation: 'FF9FC5E8', saisie: 'FFFFF2CC', calcule: 'FFEDEDED' });
const FORMATS = Object.freeze({ general: 0, montant: 164, date: 165, solde: 166, entier: 1 });
const FORMATS_XML = '<numFmts count="3"><numFmt numFmtId="164" formatCode="+#,##0.00;\\-#,##0.00;0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yy"/><numFmt numFmtId="166" formatCode="#,##0.00;\\-#,##0.00;0.00"/></numFmts>';

function fabriquerStyles() {
  const polices = Object.keys(FONTS);
  const fonds = Object.keys(FONDS);
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const index = new Map();
  /** Un style : { police, fond, format, aligner, retour, bord }. Rend son numéro. */
  function xf({ police = 'normal', fond = null, format = 'general', aligner = null, retour = false, bord = false } = {}) {
    const cle = [police, fond, format, aligner, retour, bord].join('|');
    if (index.has(cle)) return index.get(cle);
    const fontId = polices.indexOf(police);
    const fillId = fond ? fonds.indexOf(fond) + 2 : 0;
    const align = aligner || retour ? `<alignment${aligner ? ` horizontal="${aligner}"` : ''} vertical="top"${retour ? ' wrapText="1"' : ''}/>` : '';
    const attrs = `numFmtId="${FORMATS[format]}" fontId="${fontId}" fillId="${fillId}" borderId="${bord ? 1 : 0}" xfId="0"${FORMATS[format] ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${bord ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1"' : ''}`;
    xfs.push(align ? `<xf ${attrs}>${align}</xf>` : `<xf ${attrs}/>`);
    index.set(cle, xfs.length - 1);
    return xfs.length - 1;
  }
  const xml = () => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + FORMATS_XML
    + `<fonts count="${polices.length}">${polices.map((p) => FONTS[p]).join('')}</fonts>`
    + `<fills count="${fonds.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fonds.map((f) => `<fill><patternFill patternType="solid"><fgColor rgb="${FONDS[f]}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>`
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return { xf, xml };
}

// ————— Les cases —————
const LETTRES = 'ABCDEFGHIJKLMN';
/** Texte : { t: 'texte', v }. Nombre en centimes (affiché en euros) : { t: 'montant', v: centimes }. Date : { t: 'date', v: 'AAAA-MM-JJ' }. Vide : null. */
const cTexte = (v, s) => ({ t: 'texte', v, s });
const cMontant = (v, s) => ({ t: 'montant', v, s });
const cDate = (v, s) => ({ t: 'date', v, s });

/** Centimes entiers → « -123.45 » sans aucun calcul en virgule flottante. */
const montantXml = (c) => { const a = Math.abs(c); return `${c < 0 ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`; };
/** « 2026-12-15 » → numéro de série Excel (jours depuis le 30/12/1899). */
const serie = (jour) => { const x = JOUR.exec(jour); return Math.round((Date.UTC(Number(x[1]), Number(x[2]) - 1, Number(x[3])) - Date.UTC(1899, 11, 30)) / 86_400_000); };

function celluleXml(ref, c) {
  if (!c) return '';
  const s = c.s ? ` s="${c.s}"` : '';
  if (c.t === 'montant' && Number.isInteger(c.v)) return `<c r="${ref}"${s}><v>${montantXml(c.v)}</v></c>`;
  if (c.t === 'date' && typeof c.v === 'string' && JOUR.test(c.v)) return `<c r="${ref}"${s}><v>${serie(c.v)}</v></c>`;
  // Un texte, ou une valeur qu'on ne sait pas lire (date illisible, montant qui n'est pas un entier) : jamais une case vide sans raison : la valeur brute en texte sûr, ou « – ».
  const brut = c.t === 'texte' ? c.v : (c.v === null || c.v === undefined || c.v === '' ? '–' : c.v);
  const t = texteSur(brut);
  return t === '' ? `<c r="${ref}"${s}/>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${encoderTexte(t)}</t></is></c>`;
}

/** Une feuille : `lignes` = tableau de tableaux de cases (une case par colonne, null = vide). `filtre` : { premiere, derniere } (numéros de ligne) pour le filtre automatique. */
function feuilleXml({ lignes, largeurs, gel = null, filtre = null, actif = false, hauteurs = {} }) {
  const rangees = lignes.map((cases, i) => {
    const n = i + 1;
    const h = hauteurs[n] ? ` ht="${hauteurs[n]}" customHeight="1"` : '';
    const contenu = cases.map((c, k) => celluleXml(`${LETTRES[k]}${n}`, c)).join('');
    return contenu ? `<row r="${n}"${h}>${contenu}</row>` : '';
  }).join('');
  const nbCol = Math.max(...lignes.map((l) => l.length), 1);
  const dernierRef = `${LETTRES[nbCol - 1]}${Math.max(lignes.length, 1)}`;
  const vue = `<sheetViews><sheetView workbookViewId="0"${actif ? ' tabSelected="1"' : ''}${gel ? `><pane ySplit="${gel}" topLeftCell="A${gel + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${gel + 1}" sqref="A${gel + 1}"/></sheetView>` : '/>'}</sheetViews>`;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<dimension ref="A1:${dernierRef}"/>`
    + vue
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + `<cols>${largeurs.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rangees}</sheetData>`
    + (filtre ? `<autoFilter ref="A${filtre.premiere}:${LETTRES[nbCol - 1]}${filtre.derniere}"/>` : '')
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
    + '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
    + '</worksheet>';
}

// ————— Un onglet de mois : le tableau de l'écran —————
const FOND_DE_L_ETAT = Object.freeze({ impaye: 'impaye', paye: 'paye', recu: 'paye', a_recevoir: 'a_recevoir', delegation: 'delegation', delegation_reglee: 'delegation' });

// 199 : les phrases de l'écart entre le montant payé et la facture, les MÊMES qu'à l'écran (js/modules/tresorerie/logique.js ; un test les compare).
const eurosExacts = (c) => `${(Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0 ]/g, '\u00a0')}\u00a0€`;
export function phraseEcartPaye(e, montantSigne) {
  if (e.facture === null) return '⚠ la facture n’a plus de montant dans les Achats';
  if (e.sens_change) return montantSigne > 0 ? '⚠ la facture est devenue une facture dans les Achats' : '⚠ la facture est devenue un avoir dans les Achats';
  if (e.parts > 1) return `⚠ parts : ${eurosExacts(e.total)} · facture à ${eurosExacts(e.facture)} : écart de ${eurosExacts(e.ecart)}`;
  return `⚠ facture à ${eurosExacts(e.facture)} : écart de ${eurosExacts(e.ecart)}`;
}

// 200 : la même facture sur deux lignes, les MÊMES phrases qu'à l'écran (js/modules/tresorerie/logique.js ; un test les compare).
const jourFr = (date) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
export function phraseMemePayee(m) {
  if (m.deux_payees) return '⚠ payée deux fois ?';
  const quand = m.role === 'gardee' ? jourFr(m.payee_le) : jourFr(m.echeance_gardee);
  return `⚠ même facture que la ligne ${m.role === 'gardee' ? 'payée' : 'à payer'}${quand ? ` le ${quand}` : ''} : ne pas payer deux fois`;
}

function remarquesDe(l) {
  const r = [];
  if (!l.nom) r.push(bulleManquante(l, 'nom'));
  if (!l.numero) r.push(bulleManquante(l, 'numero'));
  if (!l.date_piece) r.push(bulleManquante(l, 'date'));
  if (l.montant === null) r.push(bulleManquante(l, 'montant'));
  if (!l.echeance) r.push(BULLES.echeance);
  if (!l.moyen) r.push(BULLES.moyen);
  const mention = mentionEtat(l);
  if (mention) r.push(mention);
  const e = etiquetteLue(l.etiquette);
  if (e) r.push(e);
  if (l.urgent) r.push('urgent');
  if (l.a_confirmer) r.push(`montant à confirmer : ${BULLES.montantAConfirmer}`);
  if (l.date_a_verifier) r.push(BULLES.dateAVerifier);
  if (l.ecart_paye) r.push(phraseEcartPaye(l.ecart_paye, l.montant));
  if (l.meme_payee) r.push(phraseMemePayee(l.meme_payee));
  if (l.nb_parts > 1) r.push(`${l.rang} sur ${l.nb_parts}`);
  if (l.report) r.push('reportée d’un mois précédent');
  const illisible = (v) => v !== null && v !== undefined && v !== '' && !JOUR.test(String(v));
  if (illisible(l.date_piece) || illisible(l.echeance) || illisible(l.regle_le) || (l.montant !== null && l.montant !== undefined && !Number.isInteger(l.montant)) || (l.moyen && !Object.hasOwn(LIBELLES_MOYENS, l.moyen))) r.push(TEXTES.illisible);
  return r.join(' · ');
}

function ongletMois(m, { st, aujourdhui }) {
  const entete = st.xf({ police: 'entete', fond: 'entete', bord: true });
  const lignes = [
    [cTexte(`Trésorerie : ${libelleMois(m.mois)}`, st.xf({ police: 'titre' }))],
    [cTexte(`Fichier fabriqué par l’application le ${dateCourte(aujourdhui)}. ${TEXTES.note}`, st.xf({ police: 'note' }))],
    [],
    COLONNES.map((c) => cTexte(c, entete)),
  ];
  for (const l of m.lignes) {
    const fond = FOND_DE_L_ETAT[l.etat] ?? null;
    const police = l.etat === 'impaye' ? 'italique' : 'normal';
    const t = st.xf({ police, fond, bord: true });
    const manquant = (v) => (v ? cTexte(v, t) : cTexte('–', st.xf({ police, fond, bord: true, aligner: 'center' })));
    lignes.push([
      manquant(l.nom), manquant(l.numero), cTexte(l.note ?? '', st.xf({ police, fond, bord: true, retour: true })),
      l.date_piece ? cDate(l.date_piece, st.xf({ police, fond, bord: true, format: 'date', aligner: 'left' })) : manquant(null),
      l.montant === null ? manquant(null) : cMontant(l.montant, st.xf({ police, fond, bord: true, format: 'montant' })),
      l.echeance ? cDate(l.echeance, st.xf({ police, fond, bord: true, format: 'date', aligner: 'left' })) : manquant(null),
      cTexte(MOT_ETAT[l.etat] ?? '', t),
      l.regle_le ? cDate(l.regle_le, st.xf({ police, fond, bord: true, format: 'date', aligner: 'left' })) : cTexte('', t),
      l.moyen ? cTexte(Object.hasOwn(LIBELLES_MOYENS, l.moyen) ? LIBELLES_MOYENS[l.moyen] : String(l.moyen), t) : manquant(null),
      cTexte(remarquesDe(l), st.xf({ police, fond, bord: true, retour: true })),
    ]);
  }
  const derniere = lignes.length;
  if (!m.lignes.length) lignes.push([cTexte(TEXTES.aucuneFacture, st.xf({ police: 'italique' }))]);
  lignes.push([]);
  const etiquette = st.xf({ police: 'gras' });
  const total = st.xf({ police: 'gras', fond: 'calcule', bord: true, format: 'solde' });
  for (const [libelle, valeur] of [[TEXTES.aPayer, m.totaux.a_payer], [TEXTES.aRecevoir, m.totaux.a_recevoir], [TEXTES.delegation, m.totaux.delegation]]) lignes.push([cTexte(libelle, etiquette), null, null, null, cMontant(valeur, total)]);
  return { nom: libelleMois(m.mois), xml: (actif) => feuilleXml({ lignes, largeurs: [30, 16, 30, 11, 15, 12, 14, 11, 14, 60], gel: 4, filtre: m.lignes.length ? { premiere: 4, derniere } : null, actif }) };
}

// ————— L'onglet « Solde à venir » (ex-« Prévision ») —————
function ongletPrevision(prevision, { st, aujourdhui }) {
  const p = prevision;
  const saisie = p?.saisie ?? null;
  const entier = Number.isInteger;
  const entete = st.xf({ police: 'entete', fond: 'entete', bord: true });
  const etiquette = st.xf({ bord: true });
  const fort = st.xf({ police: 'gras', bord: true });
  const manquant = st.xf({ bord: true, fond: 'calcule', aligner: 'center' });
  const nature = (ecrire) => cTexte(ecrire ? 'à taper dans l’application' : 'calculé', st.xf({ police: 'note', bord: true }));
  const remarque = (t) => cTexte(t, st.xf({ police: 'note' }));
  /** Une ligne du premier bloc : libellé, montant (ou « – » et sa raison), nature. `signe` : -1 pour une somme qui sort. */
  const ligne = (libelle, centimes, { ecrire = false, signe = 1, gras = false, format = 'montant', pourquoi = '', depend = false } = {}) => {
    const brut = entier(centimes) ? (signe === 0 ? centimes : signe < 0 ? -Math.abs(centimes) : Math.abs(centimes)) : null;
    const fond = ecrire ? 'saisie' : 'calcule';
    return [cTexte(libelle, gras ? fort : etiquette), brut === null ? cTexte('–', manquant) : cMontant(brut, st.xf({ police: gras ? 'gras' : 'normal', fond, bord: true, format })), nature(ecrire), remarque(brut === null ? (pourquoi || (depend ? TEXTES.aucunSolde : TEXTES.indisponible)) : pourquoi)];
  };
  const sansSolde = !saisie;
  const lignes = [
    [cTexte('Trésorerie : Solde à venir', st.xf({ police: 'titre' }))],
    [cTexte(`Fichier fabriqué par l’application le ${dateCourte(aujourdhui)}. ${TEXTES.note}`, st.xf({ police: 'note' }))],
    [],
    [cTexte('Ligne', entete), cTexte('Montant (€)', entete), cTexte('Nature', entete), cTexte('REMARQUE', entete)],
  ];
  const libelleSaisie = saisie?.date ? `Solde lu à la banque, le ${dateCourte(saisie.date)}` : 'Solde lu à la banque';
  lignes.push(ligne(libelleSaisie, saisie ? saisie.montant : null, { ecrire: true, signe: 0, format: 'solde', depend: true }));
  lignes.push(ligne('Payé depuis cette saisie', sansSolde ? null : p.paye_depuis, { signe: -1, depend: true }));
  lignes.push(ligne('Encaissé depuis cette saisie', sansSolde ? null : p.recu_depuis, { signe: 1, depend: true }));
  lignes.push(ligne('Solde calculé aujourd’hui', sansSolde ? null : p.solde_calcule, { signe: 0, gras: true, format: 'solde', depend: true }));
  lignes.push(ligne('Encore à payer d’ici la fin du mois', p?.a_payer_fin_mois, { signe: -1, pourquoi: p?.nb_sans_date > 0 ? `dont ${p.nb_sans_date} ${p.nb_sans_date > 1 ? 'lignes sans date, comptées' : 'ligne sans date, comptée'} à payer` : '' }));
  const retard = entier(p?.dont_en_retard) && p.dont_en_retard > 0 ? `dont en retard : ${euros(p.dont_en_retard)}` : '';
  const sansDateARecevoir = p?.nb_a_recevoir_sans_date > 0 ? `${p.nb_a_recevoir_sans_date} ${p.nb_a_recevoir_sans_date > 1 ? 'lignes à encaisser sans date, non comptées' : 'ligne à encaisser sans date, non comptée'}` : '';
  lignes.push(ligne('Encore à encaisser d’ici la fin du mois', p?.a_recevoir_fin_mois, { signe: 1, pourquoi: [retard, sansDateARecevoir].filter(Boolean).join(' · ') }));
  lignes.push(ligne('Va rester à la fin du mois', sansSolde ? null : p.va_rester, { signe: 0, gras: true, format: 'solde', depend: true }));
  lignes.push([]);
  lignes.push([cTexte('Le compte semaine par semaine', st.xf({ police: 'gras' }))]);
  if (sansSolde || !p.semaines?.length) {
    lignes.push([cTexte('–', manquant), cTexte(sansSolde ? TEXTES.aucunSolde : TEXTES.indisponible, st.xf({ police: 'note' }))]);
  } else {
    lignes.push(['Semaine', 'Du', 'Au', 'À payer (€)', 'À encaisser (€)', 'Ce qui restera sur le compte (€)', 'REMARQUE'].map((c) => cTexte(c, entete)));
    const calcule = (format, police = 'normal') => st.xf({ police, fond: 'calcule', bord: true, format });
    lignes.push([cTexte('Aujourd’hui', etiquette), null, null, null, null, cMontant(p.solde_calcule, calcule('solde', 'gras')), remarque('le solde calculé')]);
    for (const s of p.semaines) {
      const manque = !entier(s.a_payer) || !entier(s.a_recevoir) || !entier(s.solde_fin) ? TEXTES.indisponible : (s.solde_fin < 0 ? `il manquera ${euros(-s.solde_fin)}` : '');
      lignes.push([
        cTexte(s.rang === 0 ? 'Cette semaine' : `Sem. du ${jourMois(s.debut)}`, etiquette),
        s.debut ? cDate(s.debut, st.xf({ bord: true, format: 'date', aligner: 'left' })) : null, s.fin ? cDate(s.fin, st.xf({ bord: true, format: 'date', aligner: 'left' })) : null,
        entier(s.a_payer) ? cMontant(s.a_payer === 0 ? 0 : -Math.abs(s.a_payer), calcule('montant')) : cTexte('–', manquant),
        entier(s.a_recevoir) ? cMontant(Math.abs(s.a_recevoir), calcule('montant')) : cTexte('–', manquant),
        entier(s.solde_fin) ? cMontant(s.solde_fin, calcule('solde', 'gras')) : cTexte('–', manquant),
        remarque(manque),
      ]);
    }
  }
  return { nom: NOM_ONGLET_PREVISION, xml: (actif) => feuilleXml({ lignes, largeurs: [42, 18, 24, 18, 18, 30, 40], gel: 4, actif }) };
}

// ————— T1a : les cinq onglets de la sauvegarde complète (après la Prévision) —————
export const ONGLETS_SAUVEGARDE = Object.freeze({ retirees: 'Retirées', historique: 'Historique', societes: 'Sociétés', repetitions: 'Dépenses récurrentes', soldes: 'Soldes saisis' });
/** 5000 → « 5 000 » (espace insécable entre les milliers : le nombre ne se coupe jamais en fin de ligne). */
const milliers = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const TEXTES_SAUVEGARDE = Object.freeze({
  vide: Object.freeze({ retirees: 'Aucune ligne retirée', historique: 'Aucun changement', societes: 'Aucune société', repetitions: 'Aucune dépense récurrente', soldes: 'Aucun solde saisi' }),
  /** Ce que compte la phrase de borne, onglet par onglet (un mot juste, accordé). */
  quoi: Object.freeze({ retirees: 'lignes retirées les plus récentes', historique: 'changements les plus récents', societes: 'sociétés les plus récentes',
    repetitions: 'dépenses récurrentes les plus récentes', soldes: 'soldes saisis les plus récents' }),
  /** La PREMIÈRE ligne d'un onglet coupé à sa borne : « Seulement les 5 000 changements les plus récents : … » (espaces insécables) ; jamais une coupe silencieuse. */
  tronque: (cle, n) => `Seulement les ${milliers(n)}\u00a0${TEXTES_SAUVEGARDE.quoi[cle]} : le reste est dans l’application`,
  oui: 'oui', non: 'non', vide_valeur: 'vide',
});
export const COLONNES_SAUVEGARDE = Object.freeze({
  retirees: Object.freeze(['FOURN. / CLIENT', 'N° FACTURE', 'NOTE', 'DATE', 'MONTANT TTC', 'RETIRÉE LE', 'RAISON', 'RETIRÉE AUTOMATIQUEMENT']),
  historique: Object.freeze(['QUAND', 'QUI', 'PAR OÙ', 'ACTION', 'SOCIÉTÉ', 'N° FACTURE', 'AVANT', 'APRÈS']),
  societes: Object.freeze(['SOCIÉTÉ', 'SENS', 'SALAIRES', 'FOURNISSEUR DES ACHATS', 'ARCHIVÉE LE']),
  repetitions: Object.freeze(['SOCIÉTÉ', 'SENS', 'REVIENT', 'JOUR', 'MONTANT', 'PROCHAIN MONTANT', 'MOYEN', 'AVOIR', 'PROCHAINE LIGNE LE', 'ARRÊTÉE LE', 'ARCHIVÉE LE']),
  soldes: Object.freeze(['DATE DU SOLDE', 'MONTANT', 'QUI', 'SAISI LE']),
});
// Les mots « en clair » de l'historique, écrits ICI pour le fichier (le serveur n'importe pas js/ ; l'écran a son propre résumé d'une ligne, ici chaque changement est écrit en entier).
export const ACTIONS_EN_CLAIR = Object.freeze({
  creer_societe: 'société créée', modifier_societe: 'société modifiée', creer_ligne: 'ligne créée', corriger: 'ligne corrigée', retirer: 'ligne retirée', remettre: 'ligne remise dans le tableau',
  regler: 'marquée payée', remettre_a_payer: 'remise à payer', changer_date: 'date de paiement changée', decouper: 'réparti en plusieurs échéances', redecouper: 'reste réparti en plusieurs échéances', urgent: 'marque « urgent »',
  delegation: 'délégation (le client paie)', delegation_payee: 'payée par le client', solde: 'solde lu à la banque', repetition: 'dépense récurrente créée', arreter_repetition: 'dépense récurrente arrêtée',
  defaire: 'changement défait', regler_depart: 'jour de départ réglé', retrait_auto: 'retirée automatiquement', remise_auto: 'remise automatiquement', date_lue: 'date lue sur la facture',
  fusionner_societes: 'sociétés réunies', modifier_repetition: 'dépense récurrente modifiée', generer_ligne: 'ligne créée à l’avance par une dépense récurrente', reprise: 'reprise du classeur',
  relier: 'reliée à la facture reçue par les Achats', pas_doublon: 'marquées : ce sont deux factures',   // T2 (migration 101)
  reporter: 'paiement reporté depuis la facture reçue en double',   // migration 200
  figer_montant: 'montant payé noté',   // 199
});
const PAR_OU_EN_CLAIR = Object.freeze({ ecran: 'à l’écran', assistant: 'par l’assistant', 'assistant:claude': 'par l’assistant', 'assistant:chatgpt': 'par l’assistant', migration: 'à l’installation', base: 'par la base' });
/** « ecran » → « à l’écran » ; « robot:… » et « n8n… » → « automatique » ; inconnu : écrit tel quel. */
export function parOuEnClair(p) {
  if (!p) return '';
  if (Object.hasOwn(PAR_OU_EN_CLAIR, p)) return PAR_OU_EN_CLAIR[p];
  if (String(p).startsWith('robot:')) return 'automatique';
  if (String(p).startsWith('n8n')) return 'automatique';
  return String(p);
}
export const actionEnClair = (a) => (a && Object.hasOwn(ACTIONS_EN_CLAIR, a) ? ACTIONS_EN_CLAIR[a] : String(a ?? ''));
export const NOMS_CHAMPS_EN_CLAIR = Object.freeze({
  note: 'note', montant_ttc: 'montant', montant: 'montant', montant_prochain: 'prochain montant', montant_piece: 'montant de la facture', numero: 'numéro', date_piece: 'date de la facture',
  societe: 'société', nom: 'nom', sens: 'sens', salaires: 'salaires', avoir: 'avoir', date_echeance: 'échéance', date_saisie: 'date à payer',
  date_lue: 'date lue', regle_le: 'payée le', moyen: 'moyen', urgent: 'urgent', a_confirmer: 'montant à confirmer', delegation: 'délégation', delegation_payee_le: 'payée par le client le',
  commentaire_retrait: 'raison du retrait', retrait_auto: 'retirée automatiquement', pont_fige: 'figée par une personne', periodicite: 'revient', jour: 'jour', prochaine_le: 'prochaine ligne le',
  montant_regle: 'montant payé', avoir_regle: 'avoir au paiement', corrigee_apres: 'facture corrigée après le paiement',
  arretee_le: 'arrêtée le', archive_le: 'archivée le', depart_le: 'jour de départ', date_solde: 'date du solde', rang: 'part', archive: 'archivée', coche_le: 'cochée le', coche_par: 'cochée par', ligne: 'ligne', origine: 'origine', lot: 'lot',
});
/** La « Famille » d'une société (Normal / Cotisations / TVA) n'est plus montrée nulle part (25/12/2026) : la base la garde, le fichier ne l'écrit plus. */
const CHAMPS_CACHES = new Set(['famille']);
/** Les identifiants techniques (« id », « …_id ») ne disent rien à une personne : ils ne sont pas écrits dans « Avant / Après ». */
const estIdentifiant = (k) => k === 'id' || k.endsWith('_id');
/** Seules les clés de DATE voient « AAAA-MM-JJ » écrit en JJ/MM/AAAA (un numéro de facture qui ressemble à une date reste tel quel). */
const estCleDate = (k) => k.startsWith('date') || k.endsWith('_le');
const MOYENS_EN_CLAIR = Object.freeze({ virement: 'virement', prelevement: 'prélèvement', cb: 'carte bancaire', cheque: 'chèque', traite: 'lettre de change' });
const SENS_EN_CLAIR = Object.freeze({ client: 'client', fournisseur: 'fournisseur' });
const PERIODICITES_EN_CLAIR = Object.freeze({ mois: 'chaque mois', trimestre: 'chaque trimestre', annee: 'chaque année' });
const CLES_MONTANT = new Set(['montant', 'montant_ttc', 'montant_prochain', 'montant_piece', 'montant_signe', 'montant_regle']);
const enClair = (dico, v) => (typeof v === 'string' && Object.hasOwn(dico, v) ? dico[v] : v);
const dateLongue = (d) => { const x = JOUR.exec(String(d ?? '')); return x ? `${x[3]}/${x[2]}/${x[1]}` : ''; };
const QUAND = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/;
const quandLong = (q) => { const x = QUAND.exec(String(q ?? '')); return x ? `${x[3]}/${x[2]}/${x[1]} ${x[4]}` : ''; };
const HORODATAGE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$/;
const PARIS_JOUR_HEURE = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Un horodatage de la base (« 2026-12-15T09:30:00+00:00 ») → « 15/12/2026 10:30 » (heure de Paris). Illisible : rendu tel quel. */
function horodatageLong(t) {
  if (!HORODATAGE.test(t)) return null;
  const d = new Date(t.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(PARIS_JOUR_HEURE.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}
/** Un montant du JSON de l'historique (nombre ou texte « 100.50 ») → « 100,50 € », « -1 000 € » (même écriture que les remarques du fichier). Illisible : null. */
function montantEnClair(v) {
  const t = typeof v === 'number' && Number.isFinite(v) ? String(v) : (typeof v === 'string' ? v.trim() : '');
  const m = /^(-?)(\d+)(?:\.(\d{1,2})\d*)?$/.exec(t);
  if (!m) return null;
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(c)) return null;
  return `${m[1] === '-' && c !== 0 ? '-' : ''}${euros(c)}`;
}
/** Une valeur du JSON « avant / après » → du texte lisible. `cle` : le nom du champ (dit comment lire la valeur). */
function valeurEnClair(cle, v) {
  if (v === null || v === undefined) return TEXTES_SAUVEGARDE.vide_valeur;
  if (typeof v === 'boolean') return v ? TEXTES_SAUVEGARDE.oui : TEXTES_SAUVEGARDE.non;
  if (CLES_MONTANT.has(cle)) { const e = montantEnClair(v); if (e !== null) return e; }
  if (Array.isArray(v) || typeof v === 'object') return `(${texteChangement(v)})`;
  if (typeof v === 'string') {
    if (JOUR.test(v) && estCleDate(cle)) return dateLongue(v);
    const h = horodatageLong(v);
    if (h) return h;
    if (cle === 'moyen') return enClair(MOYENS_EN_CLAIR, v);
    if (cle === 'sens') return enClair(SENS_EN_CLAIR, v);
    if (cle === 'periodicite') return enClair(PERIODICITES_EN_CLAIR, v);
    return v;
  }
  return String(v);
}
/**
 * Le JSON « avant » ou « après » d'un changement → « date à payer : 15/01/2027 ; payée : non ». Dates JJ/MM/AAAA, montants en euros, booléens oui / non, une clé inconnue écrite telle quelle.
 * Une liste (une facture en plusieurs échéances) : « 1) … | 2) … ». Rien : « – ».
 */
export function texteChangement(json) {
  if (json === null || json === undefined) return '–';
  if (Array.isArray(json)) return json.length ? json.map((x, i) => `${i + 1}) ${x !== null && typeof x === 'object' && !Array.isArray(x) ? texteChangement(x) : valeurEnClair('', x)}`).join(' | ') : '–';
  if (typeof json !== 'object') return valeurEnClair('', json);
  const champs = Object.keys(json).filter((k) => !estIdentifiant(k) && !CHAMPS_CACHES.has(k));
  if (!champs.length) return '–';
  return champs.map((k) => `${Object.hasOwn(NOMS_CHAMPS_EN_CLAIR, k) ? NOMS_CHAMPS_EN_CLAIR[k] : k} : ${valeurEnClair(k, json[k])}`).join(' ; ');
}

/** Un onglet de la sauvegarde : (première ligne « Seulement les N… » si coupé), titre, note, en-têtes, lignes (ou la phrase « Aucun… »). `cases(l)` : les cases d'une ligne. */
function ongletSauvegarde(cle, bloc, { st, aujourdhui, largeurs, cases }) {
  const entete = st.xf({ police: 'entete', fond: 'entete', bord: true });
  const lignes = [];
  if (bloc.tronque) lignes.push([cTexte(TEXTES_SAUVEGARDE.tronque(cle, bloc.max), st.xf({ police: 'gras' }))]);
  lignes.push([cTexte(`Trésorerie : ${ONGLETS_SAUVEGARDE[cle]}`, st.xf({ police: 'titre' }))]);
  lignes.push([cTexte(`Fichier fabriqué par l’application le ${dateCourte(aujourdhui)}. ${TEXTES.note}`, st.xf({ police: 'note' }))]);
  lignes.push([]);
  lignes.push(COLONNES_SAUVEGARDE[cle].map((c) => cTexte(c, entete)));
  const gel = lignes.length;
  const t = st.xf({ bord: true });
  const outils = {
    texte: (v) => cTexte(v === null || v === undefined || v === '' ? '–' : v, t),
    long: (v) => cTexte(v === null || v === undefined || v === '' ? '–' : v, st.xf({ bord: true, retour: true })),
    date: (v) => (v && JOUR.test(v) ? cDate(v, st.xf({ bord: true, format: 'date', aligner: 'left' })) : cTexte(v ? v : '–', t)),
    montant: (v) => (Number.isInteger(v) ? cMontant(v, st.xf({ bord: true, format: 'montant' })) : cTexte('–', t)),
    ouiNon: (v) => cTexte(v ? TEXTES_SAUVEGARDE.oui : TEXTES_SAUVEGARDE.non, t),
  };
  for (const l of bloc.lignes) lignes.push(cases(l, outils));
  const derniere = lignes.length;
  if (!bloc.lignes.length) lignes.push([cTexte(TEXTES_SAUVEGARDE.vide[cle], st.xf({ police: 'italique' }))]);
  return { nom: ONGLETS_SAUVEGARDE[cle], xml: (actif) => feuilleXml({ lignes, largeurs, gel, filtre: bloc.lignes.length ? { premiere: gel, derniere } : null, actif }) };
}
const collateur = new Intl.Collator('fr', { sensitivity: 'base' });
const parNom = (cle) => (a, b) => collateur.compare(a[cle] ?? '', b[cle] ?? '');
const blocVide = () => ({ lignes: [], tronque: false, max: 0 });
/** Les cinq onglets, dans cet ordre : Retirées, Historique, Sociétés, Dépenses récurrentes, Soldes saisis. */
function ongletsSauvegarde(c, ctx) {
  const b = (cle) => (c?.[cle] && Array.isArray(c[cle].lignes) ? c[cle] : blocVide());
  const trie = (cle, tri) => { const x = b(cle); return { ...x, lignes: [...x.lignes].sort(tri) }; };
  return [
    ongletSauvegarde('retirees', b('retirees'), { ...ctx, largeurs: [30, 16, 30, 11, 15, 12, 40, 14],
      cases: (l, o) => [o.texte(l.nom), o.texte(l.numero), o.long(l.note), o.date(l.date_piece), o.montant(l.montant), o.date(l.retiree_le), o.long(l.raison), o.ouiNon(l.auto)] }),
    ongletSauvegarde('historique', b('historique'), { ...ctx, largeurs: [17, 26, 15, 26, 26, 16, 50, 50],
      cases: (l, o) => [o.texte(quandLong(l.quand) || l.quand), o.texte(l.qui), o.texte(parOuEnClair(l.par_ou)), o.texte(actionEnClair(l.action)), o.texte(l.societe), o.texte(l.numero),
        o.long(texteChangement(l.avant)), o.long(texteChangement(l.apres))] }),
    ongletSauvegarde('societes', trie('societes', parNom('nom')), { ...ctx, largeurs: [30, 12, 10, 30, 12],
      cases: (l, o) => [o.texte(l.nom), o.texte(enClair(SENS_EN_CLAIR, l.sens)), o.ouiNon(l.salaires), o.texte(l.fournisseur), o.date(l.archivee_le)] }),
    ongletSauvegarde('repetitions', trie('repetitions', parNom('societe')), { ...ctx, largeurs: [30, 12, 16, 7, 14, 16, 16, 8, 14, 12, 12],
      cases: (l, o) => [o.texte(l.societe), o.texte(enClair(SENS_EN_CLAIR, l.sens)), o.texte(enClair(PERIODICITES_EN_CLAIR, l.periodicite)), o.texte(Number.isInteger(l.jour) ? String(l.jour) : null),
        o.montant(l.montant), l.montant_prochain === null ? o.texte(null) : o.montant(l.montant_prochain), o.texte(l.moyen ? enClair(MOYENS_EN_CLAIR, l.moyen) : null), o.ouiNon(l.avoir),
        o.date(l.prochaine_le), o.date(l.arretee_le), o.date(l.archivee_le)] }),
    ongletSauvegarde('soldes', b('soldes'), { ...ctx, largeurs: [14, 16, 30, 17],
      cases: (l, o) => [o.date(l.date_solde), o.montant(l.montant), o.texte(l.qui), o.texte(quandLong(l.saisi_le) || l.saisi_le)] }),
  ];
}

// ————— Le classeur —————
const EN_TETE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

/**
 * Fabrique le classeur. Entrées :
 *  - `lignes` : les lignes brutes de la vue des échéances (forme de `ligneBrute`, tresorerie-base.js) ;
 *  - `prevision` : la réponse de `construirePrevision` (tresorerie-prevision.js) ;
 *  - `aujourdhui` : « AAAA-MM-JJ » (date de Paris donnée par la base) ;
 *  - `complements` (T1a, facultatif) : la sauvegarde complète (forme de `complementsDepuis`, tresorerie-base.js) : cinq onglets de plus APRÈS la Prévision. Absent : EXACTEMENT le fichier d'avant.
 * Rend { octets (Buffer d'un .xlsx), onglets: [noms], nom (nom de fichier proposé), mois: nombre d'onglets de mois }. Même entrée = mêmes octets.
 */
export function fabriquerClasseurTresorerie({ lignes, prevision, aujourdhui, lignesMax = Infinity, complements = undefined }) {
  if (!JOUR.test(String(aujourdhui))) throw new Error('aujourd’hui : date attendue');
  const st = fabriquerStyles();
  const tous = construireTousLesMois(lignes, { aujourdhui });
  if (tous.mois.reduce((n, m) => n + m.lignes.length, 0) > lignesMax) throw Object.assign(new Error('trop_de_lignes'), { code: 'trop_de_lignes' });   // avant de fabriquer quoi que ce soit
  // La sauvegarde complète (`complements`) garde TOUS les mois : après le 1er janvier, une facture payée l'an passé ne serait dans aucun autre onglet. Le fichier « Excel » garde l'année en cours.
  const debutAnnee = `${aujourdhui.slice(0, 4)}-01`;
  let retenus = complements !== undefined && complements !== null ? tous.mois : tous.mois.filter((m) => m.mois >= debutAnnee);
  if (!retenus.length) retenus = tous.mois.filter((m) => m.mois === tous.mois_courant);
  const onglets = [...retenus.map((m) => ongletMois(m, { st, aujourdhui })), ongletPrevision(prevision, { st, aujourdhui })];
  if (complements !== undefined && complements !== null) onglets.push(...ongletsSauvegarde(complements, { st, aujourdhui }));
  const actif = Math.max(0, retenus.findIndex((m) => m.mois === tous.mois_courant));
  const nomsPris = new Set();
  for (const o of onglets) { if (nomsPris.has(o.nom.toLowerCase())) throw new Error('deux onglets du même nom'); nomsPris.add(o.nom.toLowerCase()); }

  const types = `${EN_TETE}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + onglets.map((_, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '</Types>';
  const racine = `${EN_TETE}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const classeur = `${EN_TETE}<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${actif}"/></bookViews><sheets>`
    + onglets.map((o, k) => `<sheet name="${encoderAttribut(o.nom)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('') + '</sheets></workbook>';
  const liens = `${EN_TETE}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + onglets.map((_, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${onglets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const feuilles = onglets.map((o, k) => ({ nom: `xl/worksheets/sheet${k + 1}.xml`, octets: Buffer.from(o.xml(k === actif), 'utf8') }));   // les feuilles d'abord : elles créent les styles
  const octets = ecrireZip([
    { nom: '[Content_Types].xml', octets: Buffer.from(types, 'utf8') },
    { nom: '_rels/.rels', octets: Buffer.from(racine, 'utf8') },
    { nom: 'xl/workbook.xml', octets: Buffer.from(classeur, 'utf8') },
    { nom: 'xl/_rels/workbook.xml.rels', octets: Buffer.from(liens, 'utf8') },
    { nom: 'xl/styles.xml', octets: Buffer.from(st.xml(), 'utf8') },
    ...feuilles,
  ]);
  return { octets, onglets: onglets.map((o) => o.nom), nom: complements !== undefined && complements !== null ? nomFichierSauvegarde(aujourdhui) : nomFichierExcel(aujourdhui), mois: retenus.length };
}
