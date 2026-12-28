// Écran « Prévisionnel » (PR 6) : le tableau du fichier déposé, avec SES couleurs, en LECTURE SEULE (le crayon vient en PR 7, les documents en PR 8). Tout est lu par les actions `previsionnel_*` de la porte :
// l'écran ne calcule aucun montant, ne rapproche aucune ligne et n'invente aucun motif ; il dessine ce que le serveur rend (fonds, couleurs, gras, italique du fichier ; « – » + ⓘ avec le texte du serveur
// quand une case manque ; jamais une case vide ni une ligne qui disparaît). Ordinateur seulement : aucune version téléphone (le même tableau, rétréci).
import { h, icone, iconeInfo, remplir, vider, valeurManquante, toast, confirmer } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { feuilleExcel } from '../../os/feuille-excel.js';
import { boutonVue } from '../crm/barre-liste.js';
import { dessinerCadreRepliable } from '../achatscommun/cadre-repliable.js';
import { dessinerQuestionsMois, avertissementHorsTotal } from './questions-vue.js';
import { boutonCrayon } from '../achatscommun/crayon.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { ouvrirDepot } from './depot.js';
import { ouvrirDocuments } from './documents.js';
import { ouvrirAjoutDocuments } from './ajout-documents.js';
import { creerPanneau } from './panneau-document.js';
import { remplirSaisie, remplirHistorique } from './case-saisie.js';
import { cadreCorrections } from './corrections-liste.js';
import { enregistrerOctets, TYPE_XLSX } from './telecharger.js';
import { octetsDeBase64 } from './export-logique.js';
import {
  TEXTES, adresse, texteAutre, compterASaisir, construireRangees, estASaisir, largeursEnPourcent, messageAncienFichier, messageErreur, messageGeste, phraseCasesNonEcrites, montantCase, nomMois, phraseCaseRetouchee, styleDeCase, texteDonneesIA, titreMois, titreRecapitulatif, montantEuros,
  avertissementsValidation, dateServeur, jourMois, lireMontantSaisi, montantSaisie, nomCase, phraseChangement, titreMoisValide,
  CLE_PART, PART_TABLEAU_MAX, PART_TABLEAU_MIN, PAS_CLAVIER, bornerPartTableau, documentsNavigables, genreDe, lignesEclairees, lirePartMemorisee, partDepuisPosition, phraseCalcul, reperageSurligne, phraseRedepot, nbQuestionsAffichees, questionsRedepot, titrePanneau
} from './logique.js';

/** Pose des propriétés CSS (venues du fichier) sur un élément. */
const habiller = (el, css) => { Object.assign(el.style, css); return el; };

/** Télécharge un fichier rendu en base64 par le serveur (le navigateur le range sous son nom réel). */
const enregistrerFichier = ({ nom, contenu }) => enregistrerOctets(nom, octetsDeBase64(contenu), TYPE_XLSX);

/**
 * Monte l'écran dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
const TEXTE_NON_ENREGISTRE = 'Prévisionnel : le montant tapé n’a pas été enregistré.';

export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-previsionnel', dataset: { module: 'previsionnel', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let recapDeplie = false;
  let brouillon = {};            // PR 9 : les choix en cours dans le cadre (rôles, ligne d'un compte), gardés tant que la réponse n'est pas enregistrée
  let questionsDeplie = false;   // PR 9 : le cadre « N questions avant de valider le mois » est replié, comme sur le dessin B1
  let occupe = false;
  let edition = null;      // PR 7 : la case en cours de saisie { ligneId, mois, texte, initial, erreur, occupe }
  let historique = null;   // PR 7 : l'historique ouvert { ligneId, mois, etat, changements }
  let correctionsOuvertes = false;
  let panneau = null;      // PR 8 : le panneau à droite { ctl, genre: 'case' | 'document', ligneId, mois, docId, origine, jeton }
  let part = (() => { try { return lirePartMemorisee(globalThis.localStorage?.getItem(CLE_PART)); } catch { return lirePartMemorisee(null); } })();

  // ————— Le haut : titre (le mois, qui change), ligne d'état, boutons —————
  function titre() {
    if (!reponse || reponse.aucun_fichier) return h('h1', { class: 'titre-vue' }, 'Prévisionnel');
    const valides = new Set(reponse.mois_valides ?? []);
    const vues = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({ id: String(m), nom: `${nomMois(m).replace(/^./, (c) => c.toUpperCase())}${valides.has(m) ? ' · validé' : ''}` }));
    return boutonVue({ nom: titreMois(reponse.annee, reponse.mois), groupes: [{ titre: `Mois de ${reponse.annee}`, vues }], courante: String(reponse.mois), surChoix: (id) => choisirMois(Number(id)) });
  }

  function ligneEtat() {
    if (!reponse) return null;
    const n = compterASaisir(reponse);
    const bulle = h('span', { class: 'previsionnel-donnees-ia', dataset: { role: 'donnees-ia' } });
    const info = iconeInfo(texteDonneesIA(), TEXTES.donneesIA, { garderLignes: true, roleTexte: 'donnees-ia-bulle' });
    bulle.append(info, h('button', { type: 'button', class: 'previsionnel-lien-discret', onclick: () => info.click() }, TEXTES.donneesIA));
    const me = reponse.mois_etat ?? {};
    const valide = me.etat === 'valide';
    const derniere = reponse.corrections?.[0]?.quand;
    const apresValidation = derniere && me.valide_le && dateServeur(derniere) > dateServeur(me.valide_le);   // la date n'est dite que si la dernière correction est bien postérieure à la validation
    const quand = me.modifie_apres_validation && apresValidation ? jourMois(derniere) : '';
    // Mois validé : « ✓ Validé le 05/04 » ; modifié depuis : « ⚠ Modifié après validation le 10/12 · fichier à télécharger à nouveau » (jamais la couleur seule : mot et symbole).
    const etatMois = valide
      ? (me.modifie_apres_validation
        ? [h('span', { class: 'previsionnel-pastille', dataset: { role: 'modifie-apres-validation' } }, icone('triangle-alert', { taille: 14 }), ` ${TEXTES.modifieApresValidation}`), quand ? ` le ${quand}` : null, ` · ${TEXTES.fichierANouveau}`]
        : [icone('check', { taille: 14 }), ` Validé${jourMois(me.valide_le) ? ` le ${jourMois(me.valide_le)}` : ''}`])
      : (n ? [icone('triangle-alert', { taille: 14 }), ' ', h('strong', {}, String(n)), ` ${n > 1 ? 'cases' : 'case'} à saisir`] : ['rien à saisir ce mois']);
    return h('p', { class: 'previsionnel-etat aide', dataset: { role: 'etat', moisEtat: valide ? 'valide' : 'ouvert' } },
      'Prévisionnel · ', ...etatMois, reponse.avertissements?.includes('cases_non_ecrites') ? ` · ${TEXTES.casesNonEcrites}` : null, ' · ', bulle);
  }

  function boutons() {
    if (!reponse || reponse.aucun_fichier) return null;
    return h('div', { class: 'previsionnel-boutons', dataset: { role: 'boutons' } },
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'documents' }, onclick: ouvrirFenetreDocuments }, icone('plus', { taille: 16 }), TEXTES.documents),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'telecharger' }, title: 'Télécharger le fichier rempli', 'aria-label': `Télécharger ${reponse.fichier.nom}`, onclick: telecharger },
        icone('download', { taille: 16 }), reponse.fichier.nom),
      reponse.mois_etat?.etat === 'valide'
        ? h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'rouvrir-mois' }, disabled: occupe, onclick: rouvrir }, icone('refresh-cw', { taille: 16 }), TEXTES.rouvrir)
        : h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { action: 'valider-mois' }, disabled: occupe, onclick: valider }, icone('check', { taille: 16 }), TEXTES.valider));
  }

  // ————— Le récapitulatif des cases changées dans le fichier (UN cadre) —————
  const cadre = h('section', { class: 'cadre-suspects carte-section previsionnel-recap', dataset: { role: 'recapitulatif' }, hidden: true });
  const cadreQ = h('section', { class: 'cadre-suspects carte-section previsionnel-questions-mois', dataset: { role: 'questions-mois' }, hidden: true });
  function dessinerQuestions() {
    dessinerQuestionsMois(cadreQ, { rep: reponse, deplie: questionsDeplie, surBascule: () => { questionsDeplie = !questionsDeplie; dessinerQuestions(); }, occupe, surRepondre: repondreMois, brouillon, surBrouillon: (cle, v) => { brouillon[cle] = v; } });
  }
  function dessinerRecap() {
    const cases = reponse?.recapitulatif?.cases ?? [];
    cadre.hidden = !cases.length;
    if (!cases.length) { cadre.replaceChildren(); return; }
    const bouton = (c, libelle, rep) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', 'aria-label': `${libelle} : ${phraseCaseRetouchee(c, reponse.lignes)}`, dataset: { action: rep === 'c_est_bon' ? 'recap-ok' : 'recap-revenir', changement: c.changement_id }, disabled: occupe, onclick: () => repondre(c, rep) }, libelle);
    const lignes = cases.map((c) => h('li', { class: 'previsionnel-recap-ligne', dataset: { changement: c.changement_id } },
      h('span', { class: 'previsionnel-recap-texte' }, phraseCaseRetouchee(c, reponse.lignes)),
      h('span', { class: 'previsionnel-recap-reponses' }, bouton(c, 'C’est bon', 'c_est_bon'), bouton(c, 'Revenir à l’ancien', 'revenir'))));
    dessinerCadreRepliable(cadre, { texteResume: titreRecapitulatif(cases.length), deplie: recapDeplie, surBascule: () => { recapDeplie = !recapDeplie; dessinerRecap(); }, idListe: 'previsionnel-recap-liste', lignes: [...lignes, h('li', { class: 'aide' }, TEXTES.retouchesNonRepondues)] });
  }

  // ————— Le tableau —————
  function celluleMontant(l, m, styleCase, choisi) {
    const c = l.cases?.[m];
    const td = h('td', { class: `previsionnel-montant${choisi ? ' previsionnel-mois-choisi' : ''}`, dataset: { mois: String(m) } });
    habiller(td, styleCase);
    // PR 7 : un crayon sur chaque case du mois choisi qui a une ligne suivie en base (une ligne calculée ne se corrige pas : elle se recalcule).
    const peut = choisi && !l.calculee && !!l.ligne_id;
    if (peut && edition?.ligneId === l.ligne_id && edition.mois === m) {
      td.removeAttribute('style');   // la case en saisie n'a plus l'habillage du fichier (fond, police) : le champ se lit partout
      remplirSaisie(td, { libelle: l.libelle, mois: m, c, edition, enregistrer: () => suivre(() => enregistrer(l, c)), annuler: fermerSaisie, remettre: () => suivre(() => revenir(l, c)), historique: () => ouvrirHistorique(l, m, c) });
      return td;
    }
    const crayon = peut ? boutonCrayon(nomCase(l.libelle, m), () => ouvrirSaisie(l, c, m), { ligne: String(l.ligne) }, { occupe }) : null;
    const avecCrayon = (...contenu) => (crayon ? [h('span', { class: 'previsionnel-case' }, crayon, h('span', { class: 'previsionnel-case-valeur' }, ...contenu))] : contenu);
    if (peut && historique?.ligneId === l.ligne_id && historique.mois === m) {
      td.classList.add('previsionnel-ancre');
      remplirHistorique(td, { annee: reponse.annee, libelle: l.libelle, mois: m, c, etat: historique.etat, changements: historique.changements, fermer: fermerHistorique });
    }
    if (c && Number.isInteger(c.valeur)) {
      // PR 8 : un clic sur le chiffre ouvre le document d'où il vient, à droite (l'historique de la case reste dans la fenêtre du crayon).
      const chiffre = peut
        ? h('button', { type: 'button', class: 'previsionnel-chiffre', title: TEXTES.voirOrigine, 'aria-label': `${TEXTES.voirOrigine} : ${nomCase(l.libelle, m)}`, dataset: { action: 'ouvrir-origine' }, onclick: () => ouvrirPanneauCase(l, m) }, montantCase(c.valeur))
        : montantCase(c.valeur);
      if (peut && panneau?.genre === 'case' && panneau.ligneId === l.ligne_id && panneau.mois === m) td.classList.add('previsionnel-case-eclairee');
      td.prepend(...avecCrayon(chiffre));
      return td;
    }
    const motif = c?.manque?.motif ?? (c && c.valeur !== null && c.valeur !== undefined ? 'Cette valeur du fichier n’est pas un montant lisible.' : 'Aucun montant dans le fichier pour ce mois.');
    if (choisi && estASaisir(c)) {
      td.classList.add('previsionnel-a-saisir');
      td.dataset.etat = 'a-saisir';
      td.prepend(...avecCrayon(h('span', { class: 'previsionnel-a-saisir-mot' }, icone('triangle-alert', { taille: 13 }), ` ${TEXTES.aSaisir}`), iconeInfo(motif, l.libelle || 'Ligne')));
      return td;
    }
    td.dataset.etat = 'manque';
    td.prepend(...avecCrayon(valeurManquante(motif, `${l.libelle || 'Ligne'}, ${nomMois(m)}`)));
    return td;
  }

  function dessinerLigne(l, ctx, { enGroupe = false } = {}) {
    const { rep } = ctx;
    const tr = h('tr', { class: `previsionnel-ligne${l.calculee ? ' previsionnel-calculee' : ''}`, dataset: { ligne: String(l.ligne), ...(enGroupe ? { groupe: 'ouvert' } : {}) } });
    const aSaisir = !l.calculee && estASaisir(l.case);
    const eclairee = eclairees().has(l.ligne);
    if (eclairee) tr.classList.add('previsionnel-eclairee');
    // Toutes les colonnes du fichier, dans son ordre : libellé, compte, autres colonnes (texte du fichier, jamais corrigées ici) et mois (la case du mois choisi se corrige).
    for (const col of ctx.cols) {
      const st = styleDeCase(rep.styles[adresse(col.lettre, l.ligne)]);
      if (col.genre === 'libelle') {
        const lib = h('td', { class: 'previsionnel-libelle' }, eclairee ? h('span', { class: 'previsionnel-triangle', 'aria-hidden': 'true' }, '▶ ') : null, aSaisir ? [icone('triangle-alert', { taille: 13 }), ' '] : null, l.libelle || '');
        tr.append(habiller(lib, st));
      } else if (col.genre === 'compte') tr.append(habiller(h('td', { class: 'previsionnel-compte' }, l.compte || ''), st));
      else if (col.genre === 'mois') tr.append(celluleMontant(l, col.mois, st, col.mois === rep.mois));
      else {
        const c = l.autres?.[col.lettre];
        tr.append(habiller(h('td', { class: `previsionnel-autre${c && c.t === undefined ? ' previsionnel-montant' : ''}`, dataset: { colonne: col.lettre } }, texteAutre(c, rep.entete.textes[col.lettre])), st));
      }
    }
    return tr;
  }

  function ligneVide(n, ctx) {
    const { rep } = ctx;
    const tr = h('tr', { class: 'previsionnel-vide', 'aria-hidden': 'true', dataset: { ligne: String(n) } });
    for (const col of ctx.cols) tr.append(habiller(h('td', { class: col.genre === 'mois' && col.mois === rep.mois ? 'previsionnel-mois-choisi' : '' }), styleDeCase(rep.styles[adresse(col.lettre, n)])));
    return tr;
  }

  function ligneGroupe(g, ctx) {
    const { rep, colLib } = ctx;
    const ouvert = lireEtat().depliees.has(g.numero);
    const colonnes = ctx.cols.length;
    const n = g.lignes.length;
    const bouton = h('button', { type: 'button', class: 'previsionnel-groupe-bouton', 'aria-expanded': String(ouvert), dataset: { action: 'groupe', groupe: String(g.numero) },
      onclick: () => { const s = new Set(lireEtat().depliees); if (ouvert) s.delete(g.numero); else s.add(g.numero); poserEtat({ depliees: s }); dessiner(); } },
    h('span', { class: 'previsionnel-groupe-fleche', 'aria-hidden': 'true' }, ouvert ? '▾' : '▸'), ` ${n} ${n > 1 ? 'autres lignes' : 'autre ligne'} sans montant sur ces mois (${n > 1 ? 'elles restent' : 'elle reste'} dans le fichier)`);
    const tr = h('tr', { class: 'previsionnel-groupe', dataset: { groupe: ouvert ? 'ouvert' : 'ferme', nb: String(n) } }, habiller(h('td', { colSpan: colonnes }, bouton), { ...styleDeCase(rep.styles[adresse(colLib, g.lignes[0].ligne)]), fontStyle: 'italic' }));
    return [tr, ...(ouvert ? g.lignes.map((l) => dessinerLigne(l, ctx, { enGroupe: true })) : [])];
  }

  function dessinerTableau() {
    const rep = reponse;
    const colLib = rep.entete.colonne_libelle;
    const colCompte = rep.entete.colonne_compte && rep.entete.colonnes.includes(rep.entete.colonne_compte) ? rep.entete.colonne_compte : null;
    const parMois = new Map(rep.mois_affiches.map((m) => [rep.colonnes_mois[m], m]));
    const cols = rep.entete.colonnes.map((lettre) => ({ lettre, genre: lettre === colLib ? 'libelle' : lettre === colCompte ? 'compte' : parMois.has(lettre) ? 'mois' : 'autre', mois: parMois.get(lettre) ?? null }));
    const colonnes = cols.map((c) => c.lettre);
    const pourcents = largeursEnPourcent(colonnes, rep.largeurs);
    const ctx = { rep, colLib, colCompte, cols };
    const entete = cols.map((col) => {
      const estMois = col.genre === 'mois';
      const th = h('th', { scope: 'col', class: `${estMois || col.genre === 'autre' ? 'previsionnel-th-mois' : ''}${col.mois === rep.mois ? ' previsionnel-mois-choisi' : ''}`, dataset: col.mois ? { mois: String(col.mois) } : {} }, rep.entete.textes[col.lettre] ?? (estMois ? nomMois(col.mois) : ''));
      return habiller(th, styleDeCase(rep.styles[adresse(col.lettre, rep.entete.ligne)]));
    });
    const corps = [];
    for (const r of construireRangees(rep)) {
      if (r.genre === 'ligne') corps.push(dessinerLigne(r.ligne, ctx));
      else if (r.genre === 'vide') corps.push(ligneVide(r.numero, ctx));
      else corps.push(...ligneGroupe(r, ctx));
    }
    // Feuille façon Excel commune (PR C, 15/12/2026) : le cadre, la table, le colgroup et la ligne des titres viennent de js/os/feuille-excel.js ; le Prévisionnel garde SES cases (couleurs du
    // fichier, saisie au crayon) et son aspect d'avant (css/previsionnel.css, sous « .feuille-excel.previsionnel-feuille ») : rien à faire défiler de côté (pas de largeur minimale), pas de zone figée
    // du commun (l'en-tête reste collé sous la barre de la page, comme avant).
    const { element, table } = feuilleExcel({
      colonnes: pourcents.map((p, i) => ({ largeur: `${p}%`, th: entete[i] })),
      lignes: corps, classe: 'previsionnel-feuille', classeCadre: 'previsionnel-feuille-zone', figer: { titres: false, premiereColonne: false },
    });
    table.style.minWidth = '';   // largeur fixe, comme avant : les colonnes se resserrent, le cadre ne défile pas en travers
    Object.assign(table.dataset, { role: 'feuille', annee: String(rep.annee) });
    return element;
  }

  function dessinerVide() {
    return h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } },
      h('p', {}, TEXTES.aucunFichier),
      h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-fichier' }, onclick: deposer }, icone('upload', { taille: 16 }), TEXTES.ajouterFichier));
  }

  const entete = h('header', { class: 'page-tete previsionnel-tete' });
  const corps = h('div', { class: 'previsionnel-corps', dataset: { role: 'corps' } });
  page.append(entete, corps);

  function dessiner() {
    if (!vivant) return;
    const pasDeFichier = reponse?.aucun_fichier === true;
    remplir(entete, h('div', {}, titre(), pasDeFichier ? null : ligneEtat(), boutons()));
    if (pasDeFichier) { remplir(corps, dessinerVide()); return; }
    dessinerRecap();
    dessinerQuestions();
    const tableau = dessinerTableau();
    remplir(corps, cadre, cadreQ, avertissementHorsTotal(reponse), cadreQuestions(), panneau ? duo(tableau) : tableau, cadreCorrections(reponse, { ouvert: correctionsOuvertes, surBascule: (o) => { correctionsOuvertes = o; } }));
    if (edition && !edition.occupe) queueMicrotask(() => corps.querySelector('input[data-saisie="montant"]')?.focus({ preventScroll: true }));
  }

  // ————— Les gestes —————
  async function choisirMois(m) {
    if (!(await quitterSaisie())) return;
    edition = null; historique = null; fermerPanneau(false);
    poserEtat({ mois: m });
    lire();
  }

  // ————— Les documents du mois et le panneau à droite (PR 8) —————
  /** Les numéros de ligne éclairés dans le tableau : la ligne cliquée, ou celles que le document ouvert remplit. */
  function eclairees() {
    if (!panneau) return new Set();
    if (panneau.genre === 'case') { const l = reponse?.lignes.find((x) => x.ligne_id === panneau.ligneId); return new Set(l ? [l.ligne] : []); }
    return new Set(reponse ? lignesEclairees(reponse, panneau.docId) : []);
  }
  const documentCourant = () => (panneau?.genre === 'case' ? panneau.origine?.document ?? null : ((reponse?.documents ?? []).find((d) => d.id === panneau?.docId && d.etat !== 'retire') ?? null));   // tout document non retiré, navigable ou non

  /** Ce que le panneau montre, d'après l'état de l'écran. */
  function vueDuPanneau() {
    const doc = documentCourant();
    const liste = documentsNavigables(reponse ?? {});
    const idx = doc ? liste.findIndex((d) => d.id === doc.id) : -1;
    const position = idx >= 0 ? { n: idx + 1, total: liste.length } : null;
    if (panneau.genre === 'case') {
      const l = reponse.lignes.find((x) => x.ligne_id === panneau.ligneId);
      const o = panneau.origine;
      const dMois = reponse.mois;
      const titre = !doc ? `${l?.libelle || 'Ligne'} · ${nomMois(panneau.mois)}`
        : doc.genre === 'balance' ? titrePanneau({ genre: 'balance', mois: dMois }, { mois: dMois, compte: l?.compte })
          : `${genreDe(doc).nom} · ${l?.libelle || doc.nom} · ${nomMois(panneau.mois)} ${reponse.annee}`;
      const reperage = reperagePossible(doc, o) ? panneau.reperage ?? null : null;
      return { titre, phrase: o ? phraseCalcul(o, dMois, { surligne: reperageSurligne(reperage) }) : '', document: doc ? { ...doc, mois: dMois } : null, position, origine: o, mois: dMois, reperage };
    }
    return { titre: doc ? titrePanneau(doc, { mois: reponse.mois }) : TEXTES.panneauNavigation, phrase: '', document: doc, position, origine: null, mois: reponse.mois };
  }
  /** PR 12 : le surlignage ne vaut que pour la case ouverte d'un PDF (bulletin ou balance) d'où vient la valeur lue ; ni Excel, ni case saisie à la main, ni document ouvert par les flèches. */
  const reperagePossible = (doc, o) => !!(doc && o && o.source === 'document' && doc.format !== 'xlsx' && (doc.genre === 'bulletin' || doc.genre === 'balance') && o.document?.id === doc.id && Number.isInteger(o.valeur_lue));
  /** PR 12b : les cadres viennent AVEC la réponse de l'origine de la case (déjà rangés à la lecture du PDF) : rien à demander, aucune attente. Aucun cadre rangé : « ⓘ » seul, avec sa bulle. */
  function lancerReperage(p) {
    const o = p.origine;
    if (p.genre !== 'case' || !reperagePossible(o?.document, o)) { p.reperage = null; return; }
    const reperes = Array.isArray(o.reperes) ? o.reperes : [];
    p.reperage = { cle: `${o.document.id}|${p.ligneId}|${p.mois}|${o.valeur_lue}`, statut: reperes.length ? 'trouve' : (o.motif_reperes === 'scan' ? 'scan' : 'introuvable'), reperes, page: null };
  }
  function rafraichirPanneau() {
    if (!panneau || !reponse || reponse.aucun_fichier) return;
    panneau.ctl.afficher(vueDuPanneau());
  }
  function assurerPanneau(genre, champs) {
    if (!panneau) {
      const ctl = creerPanneau({ donnees, surFermer: () => fermerPanneau(true), surPrecedent: () => naviguerDocument(-1), surSuivant: () => naviguerDocument(1) });
      panneau = { ctl, genre, ligneId: null, mois: null, docId: null, origine: null, jeton: 0 };
    }
    Object.assign(panneau, { genre }, champs);
    return panneau;
  }
  async function ouvrirPanneauCase(l, m) {
    if (!(await quitterSaisie())) return;
    edition = null; historique = null;
    const p = assurerPanneau('case', { ligneId: l.ligne_id, mois: m, docId: null, origine: null, reperage: null });
    const jeton = ++p.jeton;
    dessiner(); rafraichirPanneau();
    let o;
    try { o = await donnees.lireOrigineCase({ ligneId: l.ligne_id, mois: m }); } catch (e) {
      if (!vivant || panneau !== p || p.jeton !== jeton) return;
      toast(messageGeste(e), { type: 'erreur' });
      return;
    }
    if (!vivant || panneau !== p || p.jeton !== jeton) return;
    p.origine = o;
    lancerReperage(p);
    rafraichirPanneau(); dessiner();
  }
  async function ouvrirPanneauDocument(docId) {
    if (!(await quitterSaisie())) return;
    edition = null; historique = null;
    const p = assurerPanneau('document', { ligneId: null, mois: null, docId, origine: null, reperage: null });
    p.jeton += 1;
    dessiner(); rafraichirPanneau();
  }
  function naviguerDocument(sens) {
    const doc = documentCourant();
    const liste = documentsNavigables(reponse ?? {});
    const suivant = liste[liste.findIndex((d) => d.id === doc?.id) + sens];
    if (suivant) ouvrirPanneauDocument(suivant.id);
  }
  function fermerPanneau(redessiner = true) {
    if (!panneau) return;
    panneau.ctl.arreter();
    panneau = null;
    if (redessiner) dessiner();
  }
  /** Après chaque lecture : un document retiré ne reste pas affiché ; une case ouverte relit son origine (ses chiffres ont pu changer). */
  function suivrePanneau() {
    if (!panneau) return;
    if (panneau.genre === 'document' && !documentCourant()) { fermerPanneau(false); return; }
    if (panneau.genre === 'case') {
      const l = reponse.lignes.find((x) => x.ligne_id === panneau.ligneId);
      if (!l) { fermerPanneau(false); return; }
      const p = panneau;
      const jeton = ++p.jeton;
      donnees.lireOrigineCase({ ligneId: p.ligneId, mois: p.mois }).then((o) => { if (vivant && panneau === p && p.jeton === jeton) { p.origine = o; lancerReperage(p); rafraichirPanneau(); } }, () => {});
    }
  }

  /** Le tableau et le panneau côte à côte, séparés par une poignée qu'on glisse (ou qu'on bouge aux flèches). */
  function duo(tableau) {
    const racine = h('div', { class: 'previsionnel-duo', style: { '--part-tableau': `${part}%` }, dataset: { role: 'duo' } });
    const poignee = h('div', { class: 'previsionnel-separateur', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': TEXTES.separateur, 'aria-valuemin': String(PART_TABLEAU_MIN), 'aria-valuemax': String(PART_TABLEAU_MAX), 'aria-valuenow': String(Math.round(part)), dataset: { role: 'separateur' } });
    const poser = (v, memoriser) => {
      part = bornerPartTableau(v, racine.getBoundingClientRect().width);
      racine.style.setProperty('--part-tableau', `${part}%`);
      poignee.setAttribute('aria-valuenow', String(Math.round(part)));
      if (memoriser) { try { globalThis.localStorage?.setItem(CLE_PART, String(part)); } catch { /* mémoire du navigateur indisponible : la largeur reste pour cette séance */ } }
    };
    poignee.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      poignee.setPointerCapture?.(e.pointerId);
      const bouge = (ev) => { const r = racine.getBoundingClientRect(); poser(partDepuisPosition(ev.clientX, r.left, r.width), false); };
      const fin = () => { poignee.removeEventListener('pointermove', bouge); poignee.removeEventListener('pointerup', fin); poignee.removeEventListener('pointercancel', fin); poser(part, true); };
      poignee.addEventListener('pointermove', bouge); poignee.addEventListener('pointerup', fin); poignee.addEventListener('pointercancel', fin);
    });
    poignee.addEventListener('keydown', (e) => {
      const pas = e.key === 'ArrowLeft' ? -PAS_CLAVIER : e.key === 'ArrowRight' ? PAS_CLAVIER : 0;
      if (!pas) return;
      e.preventDefault();   // la poignée prend la touche : le navigateur de pages ne la reçoit pas
      poser(part + pas, true);
    });
    racine.append(h('div', { class: 'previsionnel-duo-tableau' }, tableau), poignee, panneau.ctl.element);
    return racine;
  }

  // La fenêtre « Documents du mois » : sur un mois validé, ajouter ou retirer demande d'abord « Rouvrir le mois ».
  async function ouvrirFenetreDocuments() {
    if (!(await quitterSaisie())) return;
    if (!reponse || reponse.aucun_fichier) return;
    const assurerOuvert = async () => {
      if (reponse.mois_etat?.etat !== 'valide') return true;
      if (!(await confirmer(`${titreMois(reponse.annee, reponse.mois)} est déjà validé`, TEXTES.rouvrirPourDocuments, { libelleOk: TEXTES.rouvrirLeMois }))) return false;
      try { await donnees.rouvrirMois({ annee: reponse.annee, mois: reponse.mois }); } catch (e) { toast(messageGeste(e), { type: 'erreur' }); return false; }
      await lire(true);
      return true;
    };
    await ouvrirDocuments({
      rep: reponse,
      relire: async () => { await lire(true); return reponse; },
      donnees,
      assurerOuvert,
      ouvrirDocument: (d) => ouvrirPanneauDocument(d.id),
      ajouter: async () => {
        const r = await ouvrirAjoutDocuments({ rep: reponse, donnees });
        for (const n of r.notes ?? []) toast(n);
        if (r.ancien) await questionAncienFichier(r.ancien);
        return r.envoyes || !!r.ancien;
      },
    });
    await lire(true);
  }

  /** Les questions « un nouveau document donne un autre chiffre » : garder la correction à la main, ou prendre le nouveau chiffre. Sans réponse, la correction reste. */
  function cadreQuestions() {
    const qs = questionsRedepot(reponse);
    if (!qs.length) return null;
    return h('section', { class: 'cadre-suspects carte-section previsionnel-questions', dataset: { role: 'questions-redepot' } },
      h('p', { class: 'previsionnel-document-alerte' }, icone('triangle-alert', { taille: 14 }), ` ${TEXTES.titreQuestionsRedepot}`),
      ...qs.map((q) => h('div', { class: 'previsionnel-recap-ligne', dataset: { question: q.id } },
        h('span', { class: 'previsionnel-recap-texte' }, `${q.libelle} · ${nomMois(reponse.mois)} : ${phraseRedepot(q)}`),
        h('span', { class: 'previsionnel-recap-reponses' },
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: occupe, dataset: { action: 'garder-correction', question: q.id }, onclick: () => repondreRedepot(q, 'garder') }, TEXTES.garderCorrection),
          h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: occupe, dataset: { action: 'prendre-nouveau', question: q.id }, onclick: () => repondreRedepot(q, 'nouveau_chiffre') }, TEXTES.prendreNouveau)))));
  }
  /** PR 9 : une réponse du cadre des questions (oui / non, ligne d'un compte, rôles des rubriques) ; un mois validé demande d'abord la confirmation (le serveur la réclame avant d'écrire). */
  async function repondreMois(q, valeurReponse, confirme = false) {
    if (occupe) return;
    occupe = true; dessiner();
    let r;
    try { r = await donnees.repondreQuestion({ questionId: q.id, reponse: valeurReponse, confirme }); } catch (e) { occupe = false; if (vivant) { toast(messageGeste(e), { type: 'erreur' }); dessiner(); } return; }
    occupe = false;
    if (!vivant) return;
    if (r?.confirmation_requise) {
      dessiner();
      const rolesTousAutre = r.avertissements?.includes('roles_tous_autre');
      const mois = r.mois ?? [];   // les mois VALIDÉS que la réponse va toucher (pas le mois affiché)
      const titre = rolesTousAutre ? TEXTES.rolesTousAutreTitre : mois.length === 1 ? titreMoisValide(reponse.annee, mois[0]) : `${mois.map((m) => titreMois(reponse.annee, m)).join(' et ')} sont déjà validés`;
      const ok = await confirmer(titre, rolesTousAutre ? TEXTES.rolesTousAutre : TEXTES.documentMoisValide, { libelleOk: rolesTousAutre ? TEXTES.enregistrerQuandMeme : TEXTES.modifierQuandMeme });
      if (ok) return repondreMois(q, valeurReponse, true);
      return;
    }
    // Seul le choix de la question répondue s'oublie : ceux faits pour les autres questions restent.
    for (const cle of Object.keys(brouillon)) if (cle.endsWith(`:${q.id}`) || (q.type === 'roles' && cle.startsWith('role:'))) delete brouillon[cle];
    await lire(true);
  }
  async function repondreRedepot(q, choix, confirme = false) {
    if (occupe) return;
    occupe = true; dessiner();
    let r;
    try { r = await donnees.repondreQuestion({ questionId: q.id, reponse: { choix }, confirme }); } catch (e) { occupe = false; if (vivant) { toast(messageGeste(e), { type: 'erreur' }); dessiner(); } return; }
    occupe = false;
    if (!vivant) return;
    if (r?.confirmation_requise) {
      dessiner();
      if (await confirmer(titreMoisValide(reponse.annee, reponse.mois), phraseChangement(q.libelle, q.correction, q.nouveau), { libelleOk: TEXTES.modifierQuandMeme })) return repondreRedepot(q, choix, true);
      return;
    }
    await lire(true);
  }

  // ————— Corriger une case au crayon (PR 7) : le geste des Factures. Tout est écrit par les actions de la porte ; l'écran ne calcule rien. —————
  /**
   * La saisie en cours, avant tout autre geste de l'écran (25/12/2026) : le montant tapé est enregistré comme avec « Entrée ». Faux : elle reste ouverte (nombre illisible,
   * enregistrement refusé, « mois déjà validé » annulé) et le geste demandé ne se fait pas, pour ne rien perdre.
   */
  async function quitterSaisie() {
    const ed = edition;
    if (!ed) return true;
    const l = reponse?.lignes.find((x) => x.ligne_id === ed.ligneId);
    if (!ed.enCours && !l) return true;
    await (ed.enCours ?? suivre(() => enregistrer(l, l.cases?.[ed.mois])));   // déjà en route : on attend sa réponse, un refus ne se perd pas
    return edition !== ed && !!reponse;   // feuille illisible après l'écriture : le geste ne se fait pas
  }

  /** L'écriture de la case en saisie, gardée dans la saisie tant qu'elle dure (une seule à la fois). */
  function suivre(ecrire) {
    const ed = edition;
    if (!ed) return ecrire();
    ed.enCours ??= ecrire().finally(() => { ed.enCours = null; });
    return ed.enCours;
  }

  /** Un clic ailleurs enregistre. Les boutons et les liens ne passent pas par ici : chaque geste de l'écran appelle `quitterSaisie` lui-même (un redessin pendant le clic le ferait perdre). */
  let appuiDansSaisie = false;   // un texte sélectionné dans le champ et relâché dehors n'est pas un clic ailleurs
  const dansSaisie = (cible) => !!cible?.closest?.('td.previsionnel-en-saisie');
  const appui = (e) => { appuiDansSaisie = dansSaisie(e.target); };
  const clicAilleurs = (e) => {
    const depuisSaisie = appuiDansSaisie; appuiDansSaisie = false;
    if (!edition || depuisSaisie || dansSaisie(e.target) || e.target.closest?.('button, a, input, select, textarea, label, summary, [role="button"], [role="menu"], .voile-dialogue, .toast')) return;
    void quitterSaisie();
  };
  document.addEventListener('pointerdown', appui, true);
  document.addEventListener('click', clicAilleurs, true);

  /** L'écran est quitté (menu, onglet) avec un montant tapé : il part quand même ; ce qui n'a pas pu s'écrire est dit. */
  function enregistrerEnPartant() {
    const ed = edition;
    if (!ed || ed.occupe) return;
    const lu = lireMontantSaisi(ed.texte);
    const nouveau = lu.vide ? null : lu.centimes;
    if (!lu.erreur && nouveau === ed.initial) return;
    const perdu = () => toast(TEXTE_NON_ENREGISTRE, { type: 'erreur' });
    if (lu.erreur) { perdu(); return; }
    const c = reponse?.lignes.find((x) => x.ligne_id === ed.ligneId)?.cases?.[ed.mois];
    // La valeur lue tapée est un retour à la valeur lue, pas une correction à la main (comme dans `enregistrer`).
    if (nouveau !== null && nouveau === c?.valeur_lue && c.valeur !== c.valeur_lue) {
      donnees.revenirValeurLue({ ligneId: ed.ligneId, mois: ed.mois, confirme: false }).then((r) => { if (r?.confirmation_requise) perdu(); }, perdu);
      return;
    }
    donnees.changerMontant({ ligneId: ed.ligneId, mois: ed.mois, montant: nouveau, ancienneVue: ed.initial, confirme: false }).then((r) => { if (r?.confirmation_requise) perdu(); }, perdu);
  }

  async function ouvrirSaisie(ligne, avant, m) {
    if (!(await quitterSaisie())) return;
    const l = reponse?.lignes.find((x) => x.ligne_id === ligne.ligne_id) ?? ligne;   // relue après l'enregistrement
    const c = l.cases?.[m] ?? avant;
    historique = null;
    edition = { ligneId: l.ligne_id, mois: m, texte: montantSaisie(c?.valeur), initial: Number.isInteger(c?.valeur) ? c.valeur : null, erreur: '', occupe: false };
    dessiner();
  }
  function fermerSaisie() { edition = null; dessiner(); }

  /** Un mois déjà validé : on avertit sans bloquer (« Mars 2026 est déjà validé », UNE ligne, « Annuler » ou « Modifier quand même »). */
  const avertirMoisValide = (l, m, avant, apres) => confirmer(titreMoisValide(reponse.annee, m), phraseChangement(l?.libelle, avant, apres), { libelleOk: TEXTES.modifierQuandMeme });

  async function enregistrer(l, c, confirme = false) {
    const ed = edition;
    if (!ed || ed.occupe) return;
    const lu = lireMontantSaisi(ed.texte);
    if (lu.erreur) { ed.erreur = lu.erreur; dessiner(); return; }   // une erreur de format : rien n'est écrit, la saisie reste ouverte avec sa phrase
    const nouveau = lu.vide ? null : lu.centimes;
    if (nouveau === ed.initial) { fermerSaisie(); return; }
    if (nouveau !== null && nouveau === c?.valeur_lue && c.valeur !== c.valeur_lue) { fermerSaisie(); return revenir(l, c); }   // le montant saisi est la valeur lue : c'est un retour à la valeur lue, pas une correction
    ed.occupe = true; ed.erreur = ''; dessiner();
    let r;
    try { r = await donnees.changerMontant({ ligneId: ed.ligneId, mois: ed.mois, montant: nouveau, ancienneVue: ed.initial, confirme }); } catch (e) {
      if (!vivant) toast(TEXTE_NON_ENREGISTRE, { type: 'erreur' });
      if (!vivant || edition !== ed) return;
      ed.occupe = false; ed.erreur = messageGeste(e); dessiner();   // la saisie reste dans le champ
      return;
    }
    if (!vivant || edition !== ed) return;
    ed.occupe = false;
    if (r?.confirmation_requise) {
      const ok = await avertirMoisValide(l, ed.mois, ed.initial, nouveau);
      if (!vivant || edition !== ed) return;
      if (ok) return enregistrer(l, c, true);
      dessiner();
      return;
    }
    avertirEcriture(r);
    // 22/12/2026 (relecture Fable de la PR 1311) : la feuille est relue crayons grisés, la case garde sa saisie grisée jusqu'au nouveau montant.
    // Sinon un autre crayon ouvert pendant la relecture redessinait la feuille avec l'ANCIEN montant, et le crayon de la case le reprenait.
    ed.occupe = true; occupe = true; dessiner();
    try { await lire(true); } finally {
      occupe = false;
      if (edition === ed) edition = null;
      if (vivant && reponse) dessiner();   // lecture en échec : la phrase d'erreur de `lire` reste
    }
  }
  function avertirEcriture(r) {
    if (r?.avertissements?.includes('valeur_changee_entre_temps')) toast('Cette case avait changé entre-temps : ton montant l’a remplacée.');
    if (r?.avertissements?.includes('ligne_calculee')) toast('Cette ligne est un total calculé : son montant sera recalculé.');
  }

  /** Remettre la valeur lue : un changement de plus (rien ne s'efface). Mois validé : le même avertissement. */
  async function revenir(l, c, confirme = false) {
    if (occupe) return;
    const lue = Number.isInteger(c?.valeur_lue) ? c.valeur_lue : null;
    if (lue === null) return;
    occupe = true; if (edition) edition.occupe = true; dessiner();
    let r;
    try { r = await donnees.revenirValeurLue({ ligneId: l.ligne_id, mois: reponse.mois, confirme }); } catch (e) {
      occupe = false; if (edition) edition.occupe = false;
      if (!vivant) return;
      if (edition) edition.erreur = messageGeste(e); else toast(messageGeste(e), { type: 'erreur' });
      dessiner();
      return;
    }
    occupe = false; if (edition) edition.occupe = false;
    if (!vivant) return;
    if (r?.confirmation_requise) {
      dessiner();
      if (await avertirMoisValide(l, reponse.mois, Number.isInteger(c.valeur) ? c.valeur : null, lue)) return revenir(l, c, true);
      return;
    }
    edition = null; historique = null;
    await lire(true);
  }

  async function ouvrirHistorique(l, m, c) {
    if (!(await quitterSaisie())) return;
    edition = null;
    const h_ = { ligneId: l.ligne_id, mois: m, etat: 'charge', changements: [] };
    historique = h_;
    dessiner();
    try { h_.changements = (await donnees.lireHistoriqueCase({ ligneId: l.ligne_id, mois: m }))?.changements ?? []; h_.etat = 'ok'; } catch { h_.etat = 'erreur'; }
    if (vivant && historique === h_) dessiner();
  }
  function fermerHistorique() { historique = null; dessiner(); }

  // ————— Valider, rouvrir (PR 7) : on avertit, on ne bloque jamais —————
  async function valider() {
    if (occupe || !reponse || reponse.aucun_fichier) return;
    if (!(await quitterSaisie()) || occupe) return;
    const avert = avertissementsValidation({ aSaisir: compterASaisir(reponse), questions: nbQuestionsAffichees(reponse), nonRange: reponse.non_range });
    if (avert.length && !(await confirmer(`Valider ${titreMois(reponse.annee, reponse.mois)} ?`, avert.join(' '), { libelleOk: TEXTES.validerQuandMeme }))) return;
    occupe = true; dessiner();
    let r;
    try { r = await donnees.validerMois({ annee: reponse.annee, mois: reponse.mois }); } catch (e) {
      occupe = false;
      if (vivant) { toast(messageGeste(e), { type: 'erreur' }); dessiner(); }
      return;
    }
    occupe = false;
    if (!vivant) return;
    toast(`${titreMois(reponse.annee, reponse.mois)} est validé`);
    if (r?.avertissements?.includes('montant_non_range')) toast(TEXTES.montantNonRange, { type: 'erreur' });
    edition = null; historique = null;
    await lire(true);
  }
  async function rouvrir() {
    if (occupe || !reponse || reponse.aucun_fichier) return;
    if (!(await quitterSaisie()) || occupe) return;
    occupe = true; dessiner();
    try { await donnees.rouvrirMois({ annee: reponse.annee, mois: reponse.mois }); } catch (e) {
      occupe = false;
      if (vivant) { toast(messageGeste(e), { type: 'erreur' }); dessiner(); }
      return;
    }
    occupe = false;
    if (!vivant) return;
    await lire(true);
  }

  async function telecharger() {
    if (!(await quitterSaisie())) return;
    donnees.telecharger({ annee: reponse.annee }).then((r) => {
      if (r?.aucun_fichier || !r?.contenu) { toast('Aucun fichier à télécharger.', { type: 'erreur' }); return; }
      enregistrerFichier(r);
      const p = phraseCasesNonEcrites(r.cases_non_ecrites);
      if (p) toast(p, { type: 'erreur' });
    }, (e) => toast(messageGeste(e), { type: 'erreur' }));
  }

  /** « Ce fichier semble ancien » : Annuler (rien n'est déposé) ou Continuer quand même (redépôt avec `confirmer_ancien`). */
  async function questionAncienFichier(ancien) {
    const ok = await confirmer(TEXTES.fichierAncien, messageAncienFichier(ancien.mois, reponse?.fichier?.nom), { libelleOk: TEXTES.continuer });
    if (!ok || !vivant) return;
    try { await donnees.deposerFichier({ nom: ancien.nom, contenu: ancien.contenu, confirmerAncien: true }); } catch (e) { toast(messageGeste(e), { type: 'erreur' }); }
  }

  async function deposer() {
    if (!(await quitterSaisie())) return;
    const fait = await ouvrirDepot({ donnees });
    if (!fait || !vivant) return;
    if (fait.ancien) {
      await questionAncienFichier({ nom: fait.nom, contenu: fait.contenu, mois: fait.ancien.mois });
    } else if (fait.resultat?.deja_depose) toast(TEXTES.dejaDepose);
    await lire(true);
  }

  async function repondre(c, rep, confirme = false) {
    if (occupe) return;
    occupe = true; dessinerRecap();
    try {
      const r = await donnees.repondreRetouche({ changementId: c.changement_id, reponse: rep, confirme });
      if (r.confirmation_requise) {
        occupe = false;
        const l = reponse.lignes.find((x) => x.ligne_id === c.ligne_id);
        const revenir = rep === 'revenir';
        const ok = await confirmer(`${titreMois(reponse.annee, c.mois)} est déjà validé`, `${revenir ? 'Revenir à l’ancien' : 'Garder le nouveau chiffre'} : ${l?.libelle || 'Ligne'}, ${montantEuros(revenir ? c.nouvelle : c.ancienne)} → ${montantEuros(revenir ? c.ancienne : c.nouvelle)}`, { libelleOk: 'Modifier quand même' });
        if (ok) return repondre(c, rep, true);
        dessinerRecap();
        return;
      }
    } catch (e) { toast(messageGeste(e), { type: 'erreur' }); occupe = false; dessinerRecap(); return; }
    occupe = false;
    await lire(true);
  }

  // ————— La lecture —————
  async function lire(silencieux = false) {
    const n = ++numero;
    const { mois } = lireEtat();
    if (!reponse && !silencieux) remplir(corps, zoneChargement(TEXTES.chargement));
    let rep;
    try {
      rep = await donnees.lireEtat({ mois });
      if (!vivant || n !== numero) return;
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      reponse = null;
      if (m.acces) { dessinerAcces(corps, 'reconnexion', demarrer); return; }
      remplir(entete, h('div', {}, titre()));
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => demarrer(false) : null, TEXTES.reessayer, m.code));
      return;
    }
    reponse = rep;
    if (rep.mois) poserEtat({ mois: rep.mois });
    suivrePanneau();
    dessiner();
    rafraichirPanneau();
  }

  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(entete, h('div', {}, titre()));
    remplir(corps, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (etat !== 'connecte') { dessinerAcces(corps, etat, demarrer); return; }
    await lire();
  }

  demarrer(false);
  return () => { document.removeEventListener('pointerdown', appui, true); document.removeEventListener('click', clicAilleurs, true); enregistrerEnPartant(); vivant = false; panneau?.ctl.arreter(); panneau = null; };
}
