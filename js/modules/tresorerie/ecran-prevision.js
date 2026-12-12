// Onglet « PRÉVISION » de l'écran Trésorerie (PR 6, dessins 4 et 7). Deux cases bien séparées : ① ce que la personne tape (le solde lu à la banque, avec sa date : seule case à écrire, jaune) et
// ② ce que l'application calcule (grises, non modifiables). Dessous, le compte semaine par semaine : une barre « Aujourd'hui » (le solde calculé) puis une barre par semaine (ce qui restera sur
// le compte), verte si ça passe, rouge sous la ligne si l'argent manque, avec une phrase. TOUS les chiffres viennent de la porte `tresorerie_lire_prevision` (vues de la base) : l'écran ne fait
// aucune somme. Un clic sur un montant calculé ou sur une barre montre les lignes du chiffre ; un clic sur une ligne ouvre « Modifier une facture » (pour la décaler).
// Le graphique est celui de l'application (ECharts chargé à la demande, achatscommun/graphique.js). Une information absente s'écrit « – » suivi d'un ⓘ qui dit pourquoi (règle du 02/12/2026).
import { h, icone, iconeInfo, remplir, toast, valeurManquante } from '../../os/ui.js';
import { graphique } from '../achatscommun/graphique.js';
import { messageEcriture } from './logique-fenetres.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { BULLES, TEXTES, dateCourte, messageErreur } from './logique.js';
import {
  BULLES_PREVISION as B, TEXTES_PREVISION as T, barres, descriptionGraphique, euros, eurosPleins, lireSolde, moins, optionGraphique, phraseTrou, plus, signe, titreSemaine,
} from './logique-prevision.js';

/** Les couleurs du graphique, lues dans le thème au moment de dessiner (le canvas ne lit pas le CSS) : jamais écrites en dur ailleurs. */
function couleursTheme() {
  const s = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const v = (nom, defaut) => (s ? (s.getPropertyValue(nom) || '').trim() : '') || defaut;
  return { ok: v('--succes', '#1d7a4b'), retard: v('--retard', '#b3261e'), texte: v('--texte', '#29292c'), texte2: v('--texte2', '#69696d'), bordure: v('--bordure', '#0000001a') };
}

/**
 * Fabrique la zone « Prévision ». `donnees` (donnees.js) ; `ouvrirModifier({ echeanceId })` ouvre la fenêtre « Modifier une facture » (le tableau est relu après une écriture, par l'écran qui
 * l'appelle) ; `verifier(forcer)` relit l'accès. Rend { element, charger, arreter } : `charger()` lit la prévision (appelé à l'ouverture de l'onglet et après chaque écriture).
 */
export function creerPrevision({ donnees, ouvrirModifier }) {
  const element = h('section', { class: 'tresorerie-prevision', dataset: { role: 'prevision' } });
  let vivant = true;
  let numero = 0;
  let rep = null;
  let detail = null;              // { titre, ids } : les lignes d'un chiffre ou d'une barre
  let barreChoisie = null;        // id de la barre (« semaine-1 »…) dont le détail est ouvert
  let erreurSaisie = '';
  let enCours = false;
  const saisie = { montant: '', date: '', dateTouchee: false };   // ce que la personne tape : gardé quand l'écran se redessine
  let registre = [];
  const observateurs = [];

  const libererGraphique = () => { registre.forEach((e) => e.dispose()); registre = []; observateurs.splice(0).forEach((o) => o.disconnect()); };

  // ————— ① Ce que je tape —————
  const valeurSaisie = () => lireSolde(saisie.montant);
  const modifie = () => {
    const c = valeurSaisie();
    if (c === null || !saisie.date) return false;
    return !rep.saisie || c !== rep.saisie.montant || saisie.date !== rep.saisie.date;
  };
  function messagePourSaisie() {
    if (saisie.montant.trim() === '') return rep.saisie ? '' : T.montantVide;
    if (valeurSaisie() === null) return T.montantInvalide;
    if (!saisie.date) return T.dateVide;
    return '';
  }
  async function enregistrer() {
    if (enCours || !modifie()) return;
    enCours = true;
    erreurSaisie = '';
    dessiner();
    try {
      await donnees.saisirSolde(valeurSaisie(), saisie.date);
    } catch (e) {
      enCours = false;
      if (!vivant) return;
      erreurSaisie = messageEcriture(e);
      dessiner();   // la saisie reste dans les cases : rien n'est perdu
      return;
    }
    enCours = false;
    if (!vivant) return;
    toast(T.enregistre);
    detail = null;
    barreChoisie = null;
    await charger({ reinitialiser: true });
  }
  function initialiserSaisie() {
    saisie.montant = rep?.saisie ? euros(rep.saisie.montant) : '';
    saisie.date = rep?.saisie?.date ?? rep?.aujourdhui ?? '';
    saisie.dateTouchee = false;
  }

  function dessinerSaisie() {
    const message = messagePourSaisie();
    const futur = saisie.date && rep.aujourdhui && saisie.date > rep.aujourdhui;
    const champMontant = h('input', {
      type: 'text', inputmode: 'decimal', class: 'champ tresorerie-case-ecrire tresorerie-prevision-saisie', value: saisie.montant, placeholder: '0,00', autocomplete: 'off', 'aria-label': 'Solde lu à la banque, en euros',
      dataset: { role: 'saisie-solde' },
      oninput: (ev) => {
        saisie.montant = ev.target.value;
        if (!saisie.dateTouchee && rep?.aujourdhui) { saisie.date = rep.aujourdhui; const d = element.querySelector('[data-role="saisie-date-solde"]'); if (d) d.value = saisie.date; }   // une nouvelle lecture du solde est datée d'aujourd'hui, sauf si la personne choisit un autre jour
        majBoutonEtMessage();
      },
      onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); enregistrer(); } },
    });
    const champDate = h('input', {
      type: 'date', class: 'champ tresorerie-case-ecrire', value: saisie.date, 'aria-label': 'Date du solde lu à la banque', dataset: { role: 'saisie-date-solde' },
      oninput: (ev) => { saisie.date = ev.target.value; saisie.dateTouchee = true; majBoutonEtMessage(); },
    });
    const bouton = h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'enregistrer-solde' }, onclick: enregistrer }, enCours ? 'Enregistrement…' : T.enregistrer);
    const aide = h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-saisie' }, role: 'status' }, message);
    const futurMot = h('p', { class: 'tresorerie-aide tresorerie-aide-attention', dataset: { role: 'date-future' }, role: 'status' }, futur ? T.dateFuture : '');
    function majBoutonEtMessage() {
      bouton.disabled = enCours || !modifie();
      bouton.setAttribute('aria-disabled', String(bouton.disabled));
      aide.textContent = messagePourSaisie();
      futurMot.textContent = saisie.date && rep.aujourdhui && saisie.date > rep.aujourdhui ? T.dateFuture : '';
    }
    majBoutonEtMessage();
    const derniere = rep.saisie
      ? h('p', { class: 'tresorerie-aide', dataset: { role: 'derniere-saisie' } }, `Dernière saisie : le ${dateCourte(rep.saisie.saisi_jour)} (solde lu à la banque le ${dateCourte(rep.saisie.date)}, ${euros(rep.saisie.montant)} €).`)
      : null;
    return h('div', { class: 'tresorerie-bloc-prevision', dataset: { role: 'bloc-saisie' } },
      h('h2', { class: 'tresorerie-prevision-titre' }, h('span', { class: 'tresorerie-prevision-numero', 'aria-hidden': 'true' }, '1'), T.titreSaisie),
      h('div', { class: 'tresorerie-saisie-ligne' },
        h('span', { class: 'tresorerie-saisie-libelle' }, T.soldeBanque),
        h('span', { class: 'tresorerie-champ-case' }, champDate),
        h('span', { class: 'tresorerie-champ-case' }, champMontant, icone('pencil', { taille: 14 })),
        h('span', { class: 'tresorerie-prevision-nature tresorerie-prevision-nature-ecrire' }, T.aTaper),
        bouton),
      aide, futurMot, derniere,
      erreurSaisie ? h('p', { class: 'mon-espace-erreur', role: 'alert', dataset: { role: 'erreur-saisie' } }, icone('triangle-alert', { taille: 16 }), ' ', erreurSaisie) : null);
  }

  // ————— ② Ce que l'application calcule —————
  const montrer = (titre, ids) => { detail = { titre, ids }; barreChoisie = null; dessiner(); };
  /** Une ligne du tableau calculé : le libellé, la case grise (cliquable quand elle a des lignes), le mot « calculé » ; `manque` : la bulle du « – ⓘ » ; `sous` : une petite phrase sous la ligne. */
  function lignesCalculees({ role, libelle, valeur, texte, ids = null, titreDetail = libelle, manque = null, fort = false, sous = null }) {
    const absent = !Number.isInteger(valeur);
    const contenu = absent ? valeurManquante(manque ?? B.aucunSolde, libelle) : (ids ? h('button', { type: 'button', class: 'tresorerie-montant-clic', 'aria-label': `${libelle} : ${texte}. Voir les lignes`, dataset: { role: `voir-${role}` }, onclick: () => montrer(titreDetail, ids) }, texte) : texte);
    return [
      h('tr', { class: fort ? 'tresorerie-calcul-fort' : '', dataset: { ligne: role } },
        h('th', { scope: 'row' }, libelle),
        h('td', { class: 'tresorerie-calcul-case', dataset: { role } }, contenu),
        h('td', { class: 'tresorerie-prevision-nature' }, T.calcule)),
      sous ? h('tr', { class: 'tresorerie-calcul-note' }, h('td', { colSpan: 3 }, sous)) : null,
    ];
  }
  function dessinerCalcul() {
    const r = rep;
    const sousSansDate = h('small', { class: 'tresorerie-calcul-sous', dataset: { role: 'sans-date' } }, `dont ${r.nb_sans_date} ${r.nb_sans_date > 1 ? 'lignes sans date' : 'ligne sans date'}, comptée${r.nb_sans_date > 1 ? 's' : ''} à payer `, iconeInfo(B.sansDate, 'Lignes sans date'));
    const sousRetard = Number.isInteger(r.dont_en_retard) ? h('small', { class: 'tresorerie-calcul-sous', dataset: { role: 'dont-en-retard' } }, `dont en retard : ${euros(r.dont_en_retard)} €`) : null;
    return h('div', { class: 'tresorerie-bloc-prevision', dataset: { role: 'bloc-calcul' } },
      h('h2', { class: 'tresorerie-prevision-titre' }, h('span', { class: 'tresorerie-prevision-numero', 'aria-hidden': 'true' }, '2'), T.titreCalcul),
      h('table', { class: 'tresorerie-calcul' }, h('tbody', {},
        ...lignesCalculees({ role: 'paye', libelle: T.paye, valeur: r.paye_depuis, texte: moins(r.paye_depuis), ids: r.rubriques.paye }),
        ...lignesCalculees({ role: 'recu', libelle: T.recu, valeur: r.recu_depuis, texte: plus(r.recu_depuis), ids: r.rubriques.recu }),
        ...lignesCalculees({ role: 'solde-calcule', libelle: T.soldeCalcule, valeur: r.solde_calcule, texte: euros(r.solde_calcule), fort: true }))),
      h('table', { class: 'tresorerie-calcul tresorerie-calcul-2', dataset: { role: 'calcul-fin-mois' } }, h('tbody', {},
        ...lignesCalculees({ role: 'a-payer', libelle: T.aPayer, valeur: r.a_payer_fin_mois, texte: moins(r.a_payer_fin_mois), ids: r.rubriques.a_payer, sous: sousSansDate }),
        ...lignesCalculees({ role: 'a-recevoir', libelle: T.aRecevoir, valeur: r.a_recevoir_fin_mois, texte: plus(r.a_recevoir_fin_mois), ids: r.rubriques.a_recevoir, sous: sousRetard }),
        ...lignesCalculees({ role: 'va-rester', libelle: T.vaRester, valeur: r.va_rester, texte: euros(r.va_rester), fort: true }))),
      h('p', { class: 'tresorerie-aide' }, T.legende), h('p', { class: 'tresorerie-aide' }, T.aide), h('p', { class: 'tresorerie-aide' }, T.voirLignes));
  }

  // ————— ③ Le compte semaine par semaine —————
  const idsDeBarre = (id) => {
    if (id === 'aujourdhui') return { titre: `${T.paye} et ${T.recu.toLowerCase()}`, ids: [...rep.rubriques.paye, ...rep.rubriques.recu] };
    const s = rep.semaines.find((x) => `semaine-${x.rang}` === id);
    return s ? { titre: titreSemaine(s), ids: [...s.a_payer_ids, ...s.a_recevoir_ids] } : null;
  };
  function choisirBarre(id) {
    const d = idsDeBarre(id);
    if (!d) return;
    detail = d;
    barreChoisie = id;
    dessiner();
  }
  function dessinerGraphique(liste) {
    const racine = graphique(registre, optionGraphique(liste, couleursTheme()), 300, descriptionGraphique(liste));
    const entree = registre[registre.length - 1];
    const lier = () => {
      if (!entree.instance) return false;
      entree.instance.on('click', (p) => { const id = p.componentType === 'xAxis' ? p.value : p.data?.id; if (typeof id === 'string') choisirBarre(id); });
      return true;
    };
    if (!lier()) {
      const obs = new MutationObserver(() => { if (lier()) obs.disconnect(); });
      obs.observe(racine, { attributes: true, attributeFilter: ['data-pret'] });
      observateurs.push(obs);
    }
    return racine;
  }
  function dessinerSemaines() {
    const liste = barres(rep);
    const phrase = phraseTrou(rep);
    const cadre = liste.length
      ? [phrase ? h('div', { class: 'tresorerie-bandeau', role: 'alert', dataset: { role: 'phrase-trou' } }, icone('triangle-alert', { taille: 18 }), h('span', {}, phrase)) : null,
        dessinerGraphique(liste),
        h('div', { class: 'tresorerie-semaines', role: 'group', 'aria-label': 'Voir les factures d’une semaine', dataset: { role: 'semaines' } },
          liste.map((b) => h('button', { type: 'button', class: `tresorerie-semaine${barreChoisie === b.id ? ' actif' : ''}`, 'aria-pressed': String(barreChoisie === b.id), dataset: { barre: b.id }, onclick: () => (barreChoisie === b.id ? (detail = null, barreChoisie = null, dessiner()) : choisirBarre(b.id)) },
            b.libelle, h('small', {}, `${b.valeur < 0 ? '−' : ''}${eurosPleins(Math.abs(b.valeur))}`)))),
        h('p', { class: 'tresorerie-aide' }, T.clic)]
      : [h('p', { class: 'tresorerie-graphique-vide', dataset: { role: 'graphique-vide' } }, valeurManquante(B.graphique, 'Graphique'), ' ', B.aucunSolde)];
    return h('div', { class: 'tresorerie-bloc-prevision', dataset: { role: 'bloc-semaines' } },
      h('h2', { class: 'tresorerie-prevision-titre' }, h('span', { class: 'tresorerie-prevision-numero', 'aria-hidden': 'true' }, '3'), T.titreSemaines),
      rep.saisie ? h('p', { class: 'tresorerie-aide', dataset: { role: 'date-solde' } }, `Part du solde calculé d’aujourd’hui, à partir de la saisie du ${dateCourte(rep.saisie.saisi_jour)}. Une barre = ce qui restera sur le compte à la fin de la semaine, en comptant ce qu’on paie et ce qu’on reçoit.`) : null,
      ...cadre);
  }

  // ————— Les lignes d'un chiffre ou d'une barre —————
  function dessinerDetail() {
    if (!detail) return null;
    const lignes = detail.ids.map((id) => rep.lignes[id]).filter(Boolean);
    const rangees = lignes.map((l) => h('li', {},
      h('button', { type: 'button', class: 'tresorerie-detail-ligne', dataset: { role: 'ligne-detail', echeance: l.echeance_id }, onclick: () => ouvrirModifier({ echeanceId: l.echeance_id }) },
        h('span', { class: 'tresorerie-detail-nom' }, l.nom ?? valeurManquante(BULLES.nom, 'Société'), l.urgent ? h('small', { class: 'tresorerie-detail-mot' }, ' urgent') : null),
        h('span', { class: 'tresorerie-detail-numero' }, l.numero ?? valeurManquante(BULLES.numero, 'N° de facture')),
        h('span', { class: 'tresorerie-detail-date' }, l.date_echeance ? dateCourte(l.date_echeance) : valeurManquante(BULLES.echeance, 'Échéance'), l.en_retard ? h('small', { class: 'tresorerie-detail-mot tresorerie-detail-retard' }, ' en retard') : null, l.regle ? h('small', { class: 'tresorerie-detail-mot' }, l.montant > 0 ? ' reçue' : ' payée') : null),
        h('span', { class: 'tresorerie-detail-montant' }, signe(l.montant)))));
    return h('section', { class: 'tresorerie-detail', dataset: { role: 'detail' }, 'aria-label': detail.titre },
      h('div', { class: 'tresorerie-detail-tete' },
        h('h3', {}, `${detail.titre} (${lignes.length})`),
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'fermer-detail' }, onclick: () => { detail = null; barreChoisie = null; dessiner(); } }, T.fermer)),
      lignes.length ? h('ul', { class: 'tresorerie-detail-liste' }, rangees) : h('p', { class: 'tresorerie-aide', dataset: { role: 'detail-vide' } }, T.rienDansLaListe));
  }

  function dessiner() {
    if (!vivant || !rep) return;
    libererGraphique();
    remplir(element, dessinerSaisie(), dessinerCalcul(), dessinerSemaines(), dessinerDetail());
  }

  /** Relit la prévision. La saisie en cours (ce que la personne a tapé) est gardée, sauf à la première lecture et après un enregistrement (`reinitialiser`). */
  async function charger({ reinitialiser = false } = {}) {
    const n = ++numero;
    if (!rep) remplir(element, zoneChargement(T.chargement));
    try {
      const r = await donnees.lirePrevision();
      if (!vivant || n !== numero) return;
      const premiere = rep === null;
      rep = r;
      if (premiere || reinitialiser) initialiserSaisie();
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      rep = null;
      libererGraphique();
      if (m.acces) { dessinerAcces(element, 'reconnexion', () => charger()); return; }
      remplir(element, zoneErreur(m.texte, m.reessayer ? () => charger() : null, TEXTES.reessayer, m.code));
      return;
    }
    dessiner();
  }

  return { element, charger: () => charger(), arreter() { vivant = false; libererGraphique(); } };
}

