// Écran « Prévisionnel » (PR 6) : le tableau du fichier déposé, avec SES couleurs, en LECTURE SEULE (le crayon vient en PR 7, les documents en PR 8). Tout est lu par les actions `previsionnel_*` de la porte :
// l'écran ne calcule aucun montant, ne rapproche aucune ligne et n'invente aucun motif ; il dessine ce que le serveur rend (fonds, couleurs, gras, italique du fichier ; « – » + ⓘ avec le texte du serveur
// quand une case manque ; jamais une case vide ni une ligne qui disparaît). Ordinateur seulement : aucune version téléphone (le même tableau, rétréci).
import { h, icone, iconeInfo, remplir, vider, valeurManquante, toast, confirmer } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { boutonVue } from '../crm/barre-liste.js';
import { dessinerCadreRepliable } from '../achatscommun/cadre-repliable.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { ouvrirDepot } from './depot.js';
import {
  TEXTES, adresse, compterASaisir, construireRangees, estASaisir, largeursEnPourcent, messageAncienFichier, messageErreur, messageGeste, phraseCasesNonEcrites, montantCase, nomMois, phraseCaseRetouchee, styleDeCase, texteDonneesIA, titreMois, titreRecapitulatif, montantEuros,
} from './logique.js';

/** Pose des propriétés CSS (venues du fichier) sur un élément. */
const habiller = (el, css) => { Object.assign(el.style, css); return el; };

/** Télécharge un fichier rendu en base64 par le serveur (le navigateur le range sous son nom réel). */
function enregistrerFichier({ nom, contenu }) {
  const octets = Uint8Array.from(atob(contenu), (c) => c.charCodeAt(0));
  const lien = h('a', { href: URL.createObjectURL(new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 30_000);
}

/**
 * Monte l'écran dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-previsionnel', dataset: { module: 'previsionnel', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let recapDeplie = false;
  let occupe = false;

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
    return h('p', { class: 'previsionnel-etat aide', dataset: { role: 'etat' } },
      'Prévisionnel · ', n ? [icone('triangle-alert', { taille: 14 }), ' ', h('strong', {}, String(n)), ` ${n > 1 ? 'cases' : 'case'} à saisir`] : 'rien à saisir ce mois', reponse.avertissements?.includes('cases_non_ecrites') ? ` · ${TEXTES.casesNonEcrites}` : null, ' · ', bulle);
  }

  function boutons() {
    if (!reponse || reponse.aucun_fichier) return null;
    return h('div', { class: 'previsionnel-boutons', dataset: { role: 'boutons' } },
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'deposer' }, onclick: deposer }, icone('upload', { taille: 16 }), TEXTES.deposerFichier),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'telecharger' }, title: 'Télécharger le fichier rempli', 'aria-label': `Télécharger ${reponse.fichier.nom}`, onclick: telecharger },
        icone('download', { taille: 16 }), reponse.fichier.nom));
  }

  // ————— Le récapitulatif des cases changées dans le fichier (UN cadre) —————
  const cadre = h('section', { class: 'cadre-suspects carte-section previsionnel-recap', dataset: { role: 'recapitulatif' }, hidden: true });
  function dessinerRecap() {
    const cases = reponse?.recapitulatif?.cases ?? [];
    cadre.hidden = !cases.length;
    if (!cases.length) { cadre.replaceChildren(); return; }
    const bouton = (c, libelle, rep) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: rep === 'c_est_bon' ? 'recap-ok' : 'recap-revenir', changement: c.changement_id }, disabled: occupe, onclick: () => repondre(c, rep) }, libelle);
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
    if (c && Number.isInteger(c.valeur)) { td.append(montantCase(c.valeur)); return td; }
    const motif = c?.manque?.motif ?? (c && c.valeur !== null && c.valeur !== undefined ? 'Cette valeur du fichier n’est pas un montant lisible.' : 'Aucun montant dans le fichier pour ce mois.');
    if (choisi && estASaisir(c)) {
      td.classList.add('previsionnel-a-saisir');
      td.dataset.etat = 'a-saisir';
      td.append(h('span', { class: 'previsionnel-a-saisir-mot' }, icone('triangle-alert', { taille: 13 }), ` ${TEXTES.aSaisir}`), iconeInfo(motif, l.libelle || 'Ligne'));
      return td;
    }
    td.dataset.etat = 'manque';
    td.append(valeurManquante(motif, `${l.libelle || 'Ligne'}, ${nomMois(m)}`));
    return td;
  }

  function dessinerLigne(l, ctx, { enGroupe = false } = {}) {
    const { rep, colLib, colCompte, colsMois } = ctx;
    const tr = h('tr', { class: `previsionnel-ligne${l.calculee ? ' previsionnel-calculee' : ''}`, dataset: { ligne: String(l.ligne), ...(enGroupe ? { groupe: 'ouvert' } : {}) } });
    const aSaisir = !l.calculee && estASaisir(l.case);
    const lib = h('td', { class: 'previsionnel-libelle' }, aSaisir ? [icone('triangle-alert', { taille: 13 }), ' '] : null, l.libelle || '');
    habiller(lib, styleDeCase(rep.styles[adresse(colLib, l.ligne)]));
    const cpt = h('td', { class: 'previsionnel-compte' }, l.compte || '');
    habiller(cpt, styleDeCase(rep.styles[adresse(colCompte, l.ligne)]));
    tr.append(lib);
    if (colCompte) tr.append(cpt);
    rep.mois_affiches.forEach((m, i) => tr.append(celluleMontant(l, m, styleDeCase(rep.styles[adresse(colsMois[i], l.ligne)]), m === rep.mois)));
    return tr;
  }

  function ligneVide(n, ctx) {
    const { rep, colLib, colCompte, colsMois } = ctx;
    const tr = h('tr', { class: 'previsionnel-vide', 'aria-hidden': 'true', dataset: { ligne: String(n) } });
    tr.append(habiller(h('td', {}), styleDeCase(rep.styles[adresse(colLib, n)])));
    if (colCompte) tr.append(habiller(h('td', {}), styleDeCase(rep.styles[adresse(colCompte, n)])));
    colsMois.forEach((c, i) => tr.append(habiller(h('td', { class: rep.mois_affiches[i] === rep.mois ? 'previsionnel-mois-choisi' : '' }), styleDeCase(rep.styles[adresse(c, n)]))));
    return tr;
  }

  function ligneGroupe(g, ctx) {
    const { rep, colLib } = ctx;
    const ouvert = lireEtat().depliees.has(g.numero);
    const colonnes = 1 + (ctx.colCompte ? 1 : 0) + rep.mois_affiches.length;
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
    const colsMois = rep.mois_affiches.map((m) => rep.colonnes_mois[m]);
    const colonnes = [colLib, ...(colCompte ? [colCompte] : []), ...colsMois];
    const pourcents = largeursEnPourcent(colonnes, rep.largeurs);
    const ctx = { rep, colLib, colCompte, colsMois };
    const entete = h('tr', {}, colonnes.map((c, i) => {
      const estMois = i >= colonnes.length - colsMois.length;
      const m = estMois ? rep.mois_affiches[i - (colonnes.length - colsMois.length)] : null;
      const th = h('th', { scope: 'col', class: `${estMois ? 'previsionnel-th-mois' : ''}${m === rep.mois ? ' previsionnel-mois-choisi' : ''}`, dataset: m ? { mois: String(m) } : {} }, rep.entete.textes[c] ?? (m ? nomMois(m) : ''));
      return habiller(th, styleDeCase(rep.styles[adresse(c, rep.entete.ligne)]));
    }));
    const corps = [];
    for (const r of construireRangees(rep)) {
      if (r.genre === 'ligne') corps.push(dessinerLigne(r.ligne, ctx));
      else if (r.genre === 'vide') corps.push(ligneVide(r.numero, ctx));
      else corps.push(...ligneGroupe(r, ctx));
    }
    return h('div', { class: 'previsionnel-feuille-zone' },
      h('table', { class: 'previsionnel-feuille', dataset: { role: 'feuille', annee: String(rep.annee) } },
        h('colgroup', {}, pourcents.map((p) => h('col', { style: { width: `${p}%` } }))), h('thead', {}, entete), h('tbody', {}, corps)));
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
    remplir(corps, cadre, dessinerTableau());
  }

  // ————— Les gestes —————
  function choisirMois(m) {
    poserEtat({ mois: m });
    lire();
  }

  function telecharger() {
    donnees.telecharger({ annee: reponse.annee }).then((r) => {
      if (r?.aucun_fichier || !r?.contenu) { toast('Aucun fichier à télécharger.', { type: 'erreur' }); return; }
      enregistrerFichier(r);
      const p = phraseCasesNonEcrites(r.cases_non_ecrites);
      if (p) toast(p, { type: 'erreur' });
    }, (e) => toast(messageGeste(e), { type: 'erreur' }));
  }

  async function deposer() {
    const fait = await ouvrirDepot({ donnees });
    if (!fait || !vivant) return;
    if (fait.ancien) {
      const ok = await confirmer(TEXTES.fichierAncien, messageAncienFichier(fait.ancien.mois, reponse?.fichier?.nom), { libelleOk: TEXTES.continuer });
      if (!ok) return;
      try { await donnees.deposerFichier({ nom: fait.nom, contenu: fait.contenu, confirmerAncien: true }); } catch (e) { toast(messageGeste(e), { type: 'erreur' }); return; }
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
    dessiner();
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
  return () => { vivant = false; };
}
