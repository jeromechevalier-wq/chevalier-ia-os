// Zone « Solde à venir » de la Trésorerie (PR 6, dessins 4 et 7 ; ex-« Prévision »). Mise en page « graphique d'abord » (16/12/2026, dessins 2 à 4 validés par Jérôme), de haut en bas :
// la bande du solde (« Solde banque : … saisi le … » et « Saisir le solde », qui ouvre DANS la bande la saisie du solde lu à la banque : seule case à écrire, jaune) ; trois tuiles cliquables
// (solde d'aujourd'hui, encore à payer, fin du mois, avec un mot à côté de la couleur) ; le compte semaine par semaine en grand, l'alerte rouge juste au-dessus ; juste dessous « Voir le détail du
// calcul ▸ » (le bloc repliable commun, js/os/bloc-repliable.js), replié à chaque ouverture, qui montre les cases calculées (grises, non modifiables) INCHANGÉES. Rien ne se perd (tableau de la page 4 du dessin). Le compte semaine par semaine : une barre « Aujourd'hui » (le solde calculé) puis une barre par semaine (ce qui restera sur
// le compte), verte si ça passe, rouge sous la ligne si l'argent manque, avec une phrase. TOUS les chiffres viennent de la porte `tresorerie_lire_prevision` (vues de la base) : l'écran ne fait
// aucune somme. Un clic sur un montant calculé ou sur une barre montre les lignes du chiffre ; un clic sur une ligne ouvre « Modifier une facture » (pour la décaler).
// Le graphique est celui de l'application (ECharts chargé à la demande, achatscommun/graphique.js). Une information absente s'écrit « – » suivi d'un ⓘ qui dit pourquoi (règle du 02/12/2026).
import { h, icone, iconeInfo, remplir, toast, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { graphique } from '../achatscommun/graphique.js';
import { basculeVues } from '../crm/barre-liste.js';
import { messageEcriture } from './logique-fenetres.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { BULLES, TEXTES, dateCourte, messageErreur } from './logique.js';
import {
  BULLES_PREVISION as B, TEXTES_PREVISION as T, TEXTES_BAS_HAUT as TB, VUES_BARRES, VUE_BARRES_DEFAUT, calculerJours, creuxDuMois, derniereFacture, descriptionBasHaut, finRepetitionsMontree, mouvementsConnus, phraseFinRepetitions, euros, lignesBulle,
  lireSolde, moins, optionBasHaut, phraseAlerte, phraseDerniereFacture, phraseDuree, plus, regrouper, signe, signeRond, texteCreux, titrePeriode,
} from './logique-prevision.js';

/** Le texte d'une bulle du graphique, échappé (les noms des sociétés viennent de la base : jamais lus comme du HTML). */
const echapper = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Les couleurs du graphique, lues dans le thème au moment de dessiner (le canvas ne lit pas le CSS) : aucune couleur écrite en dur. Une variable absente = null : on ne dessine pas le graphique (les pastilles restent). */
function couleursTheme() {
  const s = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const v = (nom) => (s ? (s.getPropertyValue(nom) || '').trim() : '');
  const c = { ok: v('--succes'), retard: v('--retard'), texte: v('--texte'), texte2: v('--texte2'), bordure: v('--bordure'), fond: v('--panneau') };
  return Object.values(c).every(Boolean) ? c : null;
}

/** « 2026-12-17 » → « 17/12/2026 » (la date du jour écrite en entier dans la case en lecture seule). */
const dateLongue = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? iso.split('-').reverse().join('/') : '');

/** Le thème affiché (clair / sombre) : sert à ne recolorer le graphique que s'il a vraiment changé. */
const themeActuel = () => document.documentElement.dataset.theme ?? '';

/**
 * Fabrique la zone « Solde à venir ». `donnees` (donnees.js) ; `ouvrirModifier({ echeanceId })` ouvre la fenêtre « Modifier une facture » (le tableau est relu après une écriture, par l'écran qui
 * l'appelle) ; `verifier(forcer)` relit l'accès. Rend { element, charger, arreter } : `charger()` lit la prévision (appelé à l'ouverture de l'onglet et après chaque écriture).
 */
export function creerPrevision({ donnees, ouvrirModifier, surLecture = null }) {
  const element = h('section', { class: 'tresorerie-prevision', dataset: { role: 'prevision' } });
  let vivant = true;
  let numero = 0;
  let rep = null;
  let cle = null;                 // ce qui est ouvert sous le graphique : { barre: 'semaine-1' } ou { rubrique: 'a_payer', titre } ; les lignes sont RECALCULÉES depuis la dernière lecture à chaque dessin
  let zoneDetail = null;
  let racineSemaines = null;
  let erreurSaisie = '';
  let saisieOuverte = false;      // la saisie du solde, ouverte dans la bande par « Saisir le solde » (fermée à l'ouverture de la page)
  // « Voir le détail du calcul » : le bloc repliable commun, créé une fois par zone (il garde son état quand l'écran se redessine) et replié à chaque ouverture de la page (dessin 2 ;
  // décision prise seul : `retenir: false`, la mémoire du navigateur ne rouvre pas le détail à la visite suivante).
  const blocCalcul = creerBlocRepliable({ ecran: 'tresorerie-solde-a-venir', cle: 'detail-calcul', titre: T.voirCalcul, role: 'calcul-repliable', classe: 'tresorerie-calcul-repli' });
  blocCalcul.replier({ retenir: false });
  const boutonCalcul = blocCalcul.element.querySelector('[data-action="basculer-bloc"]');
  if (boutonCalcul) boutonCalcul.dataset.role = 'voir-calcul';
  let derniereListe = null;        // les barres du graphique affiché (pour le recolorer sans le recréer)
  let vueBarres = VUE_BARRES_DEFAUT;   // « Barres : Jour · Semaine · Mois » : Semaine à chaque ouverture de la page (dessin 3)
  let jours = [];                  // les jours d'aujourd'hui à la fin de la durée, recalculés à chaque lecture (logique-prevision.js)
  let periodes = [];               // les barres de la vue choisie
  let repere = null;               // la date de la dernière facture connue (trait pointillé), ou null
  let repereRepetitions = null;    // le dernier jour où les dépenses qui reviennent sont déjà créées en base (second trait), ou null
  let themeDessine = themeActuel();
  let enCours = false;
  // Ce que la personne tape : gardé quand l'écran se redessine. La date n'est plus choisie (décision du 17/12/2026) : c'est toujours le jour même, car le calcul part du MOMENT de la
  // saisie (vue tresorerie_v_prevision), pas de la date écrite ; un solde d'un jour passé donnerait un résultat faux.
  const saisie = { montant: '', touche: false };
  // « Aujourd'hui » vient TOUJOURS du serveur (règle du module : aucune horloge dans l'écran, test T-PR3.37). La saisie ne se dessine qu'une fois la lecture reçue : la date est donc là.
  const dateDuJour = () => rep?.aujourdhui ?? '';
  let registre = [];
  const observateurs = [];

  // Le thème change (clair / sombre, et l'impression qui passe en clair) : le canvas ne lit pas le CSS. On met à jour l'instance ECharts EXISTANTE (setOption puis dessin immédiat) au lieu
  // de la recréer : recréée, elle se dessinerait après coup et Ctrl+P imprimerait un graphique vide. Rien ne bouge si le thème reste le même (l'impression en clair depuis le clair).
  function recolorer(entree, couleurs = couleursTheme()) {
    if (!couleurs || !derniereListe || !entree?.instance) return;
    try { entree.instance.setOption(optionBasHaut(derniereListe, couleurs, { repere, repereRepetitions, bulle: bulleHtml(couleurs) }), true); entree.instance.getZr().flush(); } catch { /* écran quitté */ }
  }
  const surTheme = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    const t = themeActuel();
    if (t === themeDessine) return;
    themeDessine = t;
    if (vivant && rep) registre.forEach((e) => recolorer(e));
  }) : null;
  surTheme?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const libererGraphique = () => { registre.forEach((e) => e.dispose()); registre = []; observateurs.splice(0).forEach((o) => o.disconnect()); };

  // ————— ① Ce que je tape —————
  const valeurSaisie = () => lireSolde(saisie.montant);
  const modifie = () => {
    const c = valeurSaisie();
    if (c === null || !dateDuJour()) return false;
    return saisie.touche || !rep.saisie || c !== rep.saisie.montant;   // une personne qui retape exactement le même solde est entendue (nouvelle lecture de la banque) ; l'ancien chiffre affiché à l'ouverture ne s'enregistre pas tout seul
  };
  function messagePourSaisie() {
    if (saisie.montant.trim() === '') return rep.saisie ? '' : T.montantVide;
    if (valeurSaisie() === null) return T.montantInvalide;
    return '';
  }
  async function enregistrer() {
    if (enCours || !modifie()) return;
    enCours = true;
    erreurSaisie = '';
    const envoye = saisie.montant;
    dessiner();
    try {
      await donnees.saisirSolde(valeurSaisie(), dateDuJour());   // toujours la date du jour
    } catch (e) {
      enCours = false;
      if (!vivant) return;
      erreurSaisie = messageEcriture(e);
      if (!saisieOuverte) toast(erreurSaisie, { type: 'erreur' });   // saisie refermée pendant l'envoi : sa phrase d'erreur n'a plus de place où s'écrire
      dessiner();   // la saisie reste dans les cases : rien n'est perdu
      return;
    }
    enCours = false;
    if (!vivant) return;
    toast(T.enregistre);
    cle = null;
    await charger({ envoye });
  }
  function initialiserSaisie() {
    saisie.montant = rep?.saisie ? euros(rep.saisie.montant) : '';
    saisie.touche = false;
  }

  function dessinerSaisie() {
    const message = messagePourSaisie();
    const champMontant = h('input', {
      type: 'text', inputmode: 'decimal', class: 'champ tresorerie-case-ecrire tresorerie-prevision-saisie', value: saisie.montant, placeholder: '0,00', autocomplete: 'off', 'aria-label': 'Solde lu à la banque, en euros',
      dataset: { role: 'saisie-solde' },
      oninput: (ev) => {
        saisie.montant = ev.target.value;
        saisie.touche = true;
        majBoutonEtMessage();
      },
      onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); enregistrer(); } },
    });
    // La date du jour, en lecture seule (case figée grise, pas de calendrier) : elle se lit, elle ne se change pas.
    const jour = dateDuJour();
    const champDate = h('input', {
      type: 'text', class: 'champ tresorerie-case-fige', value: dateLongue(jour), readOnly: true, 'aria-readonly': 'true', tabindex: '-1',
      'aria-label': 'Date du solde lu à la banque : aujourd’hui, non modifiable', dataset: { role: 'saisie-date-solde', jour },
    });
    const bouton = h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'enregistrer-solde' }, onclick: enregistrer }, enCours ? 'Enregistrement…' : T.enregistrer);
    const aide = h('p', { class: 'tresorerie-aide', dataset: { role: 'aide-saisie' }, role: 'status' }, message);
    function majBoutonEtMessage() {
      bouton.disabled = enCours || !modifie();
      bouton.setAttribute('aria-disabled', String(bouton.disabled));
      aide.textContent = messagePourSaisie();
    }
    majBoutonEtMessage();
    const derniere = rep.saisie
      ? h('p', { class: 'tresorerie-aide', dataset: { role: 'derniere-saisie' } }, `Dernière saisie : le ${dateCourte(rep.saisie.saisi_jour)} (solde lu à la banque le ${dateCourte(rep.saisie.date)}, ${euros(rep.saisie.montant)}\u00a0€).`)
      : null;
    return h('div', { class: 'tresorerie-bande-saisie', dataset: { role: 'saisie-ouverte' } },
      h('div', { class: 'tresorerie-saisie-ligne' },
        h('span', { class: 'tresorerie-saisie-etiquette' }, h('span', { class: 'tresorerie-saisie-libelle' }, T.soldeBanqueAujourdhui), iconeInfo(B.dateDuJour, 'Solde du jour', { roleTexte: 'bulle-date-du-jour' })),
        h('span', { class: 'tresorerie-champ-case' }, champDate),
        h('span', { class: 'tresorerie-champ-case' }, champMontant, icone('pencil', { taille: 14 })),
        h('span', { class: 'tresorerie-prevision-nature tresorerie-prevision-nature-ecrire' }, T.aTaper),
        bouton),
      aide, derniere,
      erreurSaisie ? h('p', { class: 'mon-espace-erreur', role: 'alert', dataset: { role: 'erreur-saisie' } }, icone('triangle-alert', { taille: 16 }), ' ', erreurSaisie) : null);
  }

  // ————— ③ La bande du solde (dessin 2 en haut ; dessin 3 : la saisie ouverte dans la bande) —————
  function basculerSaisie(ouvrir) {
    saisieOuverte = ouvrir;
    if (!ouvrir) { initialiserSaisie(); erreurSaisie = ''; }   // « Fermer » n'enregistre rien : ce qui était tapé est oublié
    dessiner();
    element.querySelector(ouvrir ? '[data-role="saisie-solde"]' : '[data-role="ouvrir-saisie"]')?.focus?.();
  }
  function dessinerBande() {
    const s = rep.saisie;
    const texte = h('p', { class: 'tresorerie-bande-texte', dataset: { role: 'bande-solde' } }, icone('euro', { taille: 16 }), ' ', T.soldeBande, ' ',
      s ? h('strong', {}, `${euros(s.montant)}\u00a0€`) : valeurManquante(B.aucunSolde, 'Solde banque'), s ? ` ${T.saisiLe} ${dateCourte(s.saisi_jour)}` : null);
    const bouton = h('button', {
      type: 'button', class: 'bouton bouton-petit bouton-secondaire', 'aria-expanded': String(saisieOuverte), dataset: { role: saisieOuverte ? 'fermer-saisie' : 'ouvrir-saisie' },
      onclick: () => basculerSaisie(!saisieOuverte),
    }, saisieOuverte ? `${T.fermer} ▴` : T.saisirSolde);
    return h('div', { class: 'tresorerie-bande', dataset: { role: 'bloc-saisie' } },
      h('div', { class: 'tresorerie-bande-ligne' }, texte, bouton),
      saisieOuverte ? dessinerSaisie() : null);
  }

  // ————— ② Les trois tuiles (dessin 2) : un clic montre les lignes du chiffre (les mêmes que la barre « Aujourd'hui » et les montants du détail) —————
  function tuile({ id, titre, valeur, texte, mot = false, rubriques, titreDetail, bulle = B.aucunSolde, alerte = null }) {
    const absent = !Number.isInteger(valeur);
    const listeConnue = rubriques.every((x) => idsDeRubrique(x) !== null);   // R1 : sans la liste des lignes, le chiffre reste mais la tuile ne s'ouvre pas
    const manque = !absent && mot && valeur < 0;
    // `alerte` (case « Fin du mois », dessin 2 n° 10) : le mois finit au-dessus de zéro mais le compte passe dessous avant ; la pastille orange le dit, avec le mot (jamais la couleur seule).
    // `alerte` undefined : le graphique n'est pas connu (serveur pas encore à jour) : on ne conclut pas « ça passe » (aucun mot, sauf « manque » qui vient du chiffre lui-même).
    const motAlerte = !manque && alerte;
    const motCouleur = !absent && mot && (manque || alerte !== undefined || id !== 'fin') ? h('span', { class: `tresorerie-tuile-mot${manque ? ' tresorerie-tuile-mot-manque' : ''}${motAlerte ? ' tresorerie-tuile-mot-alerte' : ''}`, dataset: { role: 'mot-tuile' } }, manque ? T.manque : (motAlerte || T.caPasse)) : null;
    const contenu = [
      h('span', { class: 'tresorerie-tuile-tete' }, h('span', { class: 'tresorerie-tuile-titre' }, titre), motCouleur),
      h('span', { class: 'tresorerie-tuile-montant', dataset: { role: 'montant-tuile' } }, absent ? valeurManquante(bulle, titre) : `${texte}\u00a0€`),
      absent ? null : h('span', { class: 'tresorerie-tuile-clic' }, T.clicTuile),
    ];
    const classe = `tresorerie-tuile${manque ? ' tresorerie-tuile-manque' : ''}${!absent && mot && !manque ? ' tresorerie-tuile-ok' : ''}`;
    if (absent || !listeConnue) return h('div', { class: classe, dataset: { tuile: id } }, ...(listeConnue ? contenu : contenu.slice(0, 2)));   // sans chiffre (ou sans liste) : rien à ouvrir
    const actif = cle?.tuile === id;
    return h('button', {
      type: 'button', class: `${classe}${actif ? ' actif' : ''}`, 'aria-pressed': String(actif), 'aria-label': `${titre} : ${texte}\u00a0€${motCouleur ? `, ${motCouleur.textContent}` : ''}. Voir les lignes`, dataset: { tuile: id },
      onclick: () => { cle = cle?.tuile === id ? null : { tuile: id, rubriques, titre: titreDetail }; majDetail(); montrerDetail(); },
    }, ...contenu);
  }
  function dessinerTuiles() {
    const r = rep;
    return h('div', { class: 'tresorerie-tuiles', role: 'group', 'aria-label': 'Le résumé du mois', dataset: { role: 'tuiles' } },
      tuile({ id: 'solde', titre: T.tuileSolde, valeur: r.solde_calcule, texte: euros(r.solde_calcule), mot: true, rubriques: ['paye', 'recu'], titreDetail: T.titreAujourdhui }),
      tuile({ id: 'a-payer', titre: T.tuileAPayer, valeur: r.a_payer_fin_mois, texte: moins(r.a_payer_fin_mois), rubriques: ['a_payer'], titreDetail: T.aPayer, bulle: B.aPayer }),
      tuile({ id: 'fin', titre: T.tuileFin, valeur: r.va_rester, texte: euros(r.va_rester), mot: true, rubriques: ['a_payer', 'a_recevoir'], titreDetail: T.titreFin, alerte: (() => { const c = creuxDuMois(jours, r.fin_mois); return c ? texteCreux(c) : c; })() }));
  }

  /** R1 (22/12/2026) : les identifiants d'une rubrique (paye, recu, a_payer, a_recevoir), ou null si la réponse ne les porte pas (serveur pas encore à jour, réponse d'avant) : jamais d'erreur. */
  const idsDeRubrique = (x) => (Array.isArray(rep?.rubriques?.[x]) ? rep.rubriques[x] : null);

  // ————— ④ Le détail du calcul, replié (dessin 3 en bas) : les cases calculées d'avant, inchangées —————
  const montrer = (rubrique, titre) => { cle = { rubrique, titre }; majDetail(); montrerDetail(); };
  /** Une ligne du tableau calculé : le libellé, la case grise (cliquable quand elle a des lignes), le mot « calculé » ; `manque` : la bulle du « – ⓘ » ; `sous` : une petite phrase sous la ligne. */
  function lignesCalculees({ role, libelle, valeur, texte, ids = null, titreDetail = libelle, manque = null, fort = false, sous = null }) {
    const absent = !Number.isInteger(valeur);
    const contenu = absent ? valeurManquante(manque ?? B.aucunSolde, libelle) : (ids ? h('button', { type: 'button', class: 'tresorerie-montant-clic', 'aria-label': `${libelle} : ${texte}. Voir les lignes`, dataset: { role: `voir-${role}` }, onclick: () => montrer(role.replace('-', '_'), titreDetail) }, texte) : texte);
    return [
      h('tr', { class: fort ? 'tresorerie-calcul-fort' : '', dataset: { ligne: role } },
        h('th', { scope: 'row' }, libelle),
        h('td', { class: 'tresorerie-calcul-case', dataset: { role } }, contenu),
        h('td', { class: 'tresorerie-prevision-nature' }, T.calcule)),
      sous && (!Array.isArray(sous) || sous.some(Boolean)) ? h('tr', { class: 'tresorerie-calcul-note' }, h('td', { colSpan: 3 }, sous)) : null,
    ];
  }
  function dessinerCalcul() {
    const r = rep;
    const sousSansDate = r.nb_sans_date > 0 ? h('small', { class: 'tresorerie-calcul-sous', dataset: { role: 'sans-date' } }, `dont ${r.nb_sans_date} ${r.nb_sans_date > 1 ? 'lignes sans date' : 'ligne sans date'}, comptée${r.nb_sans_date > 1 ? 's' : ''} à payer `, iconeInfo(B.sansDate, 'Lignes sans date')) : null;
    const n = r.nb_a_recevoir_sans_date ?? 0;
    const sousRetard = [
      Number.isInteger(r.dont_en_retard) ? h('small', { class: 'tresorerie-calcul-sous', dataset: { role: 'dont-en-retard' } }, `dont en retard : ${euros(r.dont_en_retard)}\u00a0€`) : null,
      n > 0 ? h('small', { class: 'tresorerie-calcul-sous', dataset: { role: 'recevoir-sans-date' } }, `${n} ${n > 1 ? 'lignes à encaisser sans date, non comptées' : 'ligne à encaisser sans date, non comptée'} `, iconeInfo(B.recevoirSansDate, 'Lignes à encaisser sans date')) : null,
    ];
    return h('div', { class: 'tresorerie-calcul-zone', dataset: { role: 'bloc-calcul' } },
      h('table', { class: 'tresorerie-calcul' }, h('tbody', {},
        ...lignesCalculees({ role: 'paye', libelle: T.paye, valeur: r.paye_depuis, texte: moins(r.paye_depuis), ids: idsDeRubrique('paye') }),
        ...lignesCalculees({ role: 'recu', libelle: T.recu, valeur: r.recu_depuis, texte: plus(r.recu_depuis), ids: idsDeRubrique('recu') }),
        ...lignesCalculees({ role: 'solde-calcule', libelle: T.soldeCalcule, valeur: r.solde_calcule, texte: euros(r.solde_calcule), fort: true }))),
      h('table', { class: 'tresorerie-calcul tresorerie-calcul-2', dataset: { role: 'calcul-fin-mois' } }, h('tbody', {},
        ...lignesCalculees({ role: 'a-payer', libelle: T.aPayer, valeur: r.a_payer_fin_mois, texte: moins(r.a_payer_fin_mois), ids: idsDeRubrique('a_payer'), sous: sousSansDate, manque: B.aPayer }),
        ...lignesCalculees({ role: 'a-recevoir', libelle: T.aRecevoir, valeur: r.a_recevoir_fin_mois, texte: plus(r.a_recevoir_fin_mois), ids: idsDeRubrique('a_recevoir'), sous: sousRetard }),
        ...lignesCalculees({ role: 'va-rester', libelle: T.vaRester, valeur: r.va_rester, texte: euros(r.va_rester), fort: true }))),
      h('p', { class: 'tresorerie-aide' }, T.legende), h('p', { class: 'tresorerie-aide' }, T.aide), h('p', { class: 'tresorerie-aide' }, T.voirLignes));
  }


  // ————— ③ Le compte semaine par semaine —————
  /** Ce qui est ouvert, recalculé depuis la lecture la plus récente (une facture décalée quitte sa semaine ; une barre qui n'existe plus ferme le détail). */
  function detailCourant() {
    if (!cle || !rep) return null;
    if (cle.rubrique) return idsDeRubrique(cle.rubrique) ? { titre: cle.titre, ids: idsDeRubrique(cle.rubrique) } : null;
    if (cle.tuile) return cle.rubriques.every((x) => idsDeRubrique(x)) ? { titre: cle.titre, ids: cle.rubriques.flatMap((x) => idsDeRubrique(x)) } : null;   // une tuile : les lignes de ses rubriques, jamais un calcul
    const p = periodes.find((x) => x.id === cle.barre);
    return p ? { titre: titrePeriode(p), ids: [...p.payer_ids, ...p.recevoir_ids] } : null;
  }
  function choisirBarre(id) {
    cle = cle?.barre === id ? null : { barre: id };   // un second clic sur la même barre referme
    majDetail();
  }
  /** La bulle au survol d'une barre (texte échappé ; couleurs du thème) : « 22/12 · plus bas … · fin … », puis paiements et encaissements, 3 au plus par sorte. */
  function bulleHtml(couleurs) {
    const couleur = { payer: couleurs.retard, recevoir: couleurs.ok };
    return (p) => lignesBulle(p, rep?.lignes ?? {}).map((l) => (l.sorte === 'tete'
      ? `<strong>${echapper(l.texte)}</strong>`
      : (l.texte === TB.paiements || l.texte === TB.encaissements ? `<span style="color:${couleur[l.sorte]};font-weight:600">${echapper(l.texte)}</span>` : echapper(l.texte)))).join('<br>');
  }
  function dessinerGraphique(liste) {
    const couleurs = couleursTheme();
    if (!couleurs) return null;   // pas de variable de thème : pas de graphique (les pastilles dessous donnent les mêmes chiffres)
    derniereListe = liste;
    themeDessine = themeActuel();
    const racine = graphique(registre, optionBasHaut(liste, couleurs, { repere, repereRepetitions, bulle: bulleHtml(couleurs) }), 232, descriptionBasHaut(liste));
    const entree = registre[registre.length - 1];
    const lier = () => {
      if (!entree.instance) return false;
      const maintenant = couleursTheme();   // le thème a changé pendant le chargement d'ECharts : on recolore tout de suite
      if (maintenant && JSON.stringify(maintenant) !== JSON.stringify(couleurs)) recolorer(entree, maintenant);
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
  /** « Barres : Jour · Semaine · Mois » : les boutons de vue communs (barre-liste.js). Changer de taille redessine le graphique, la phrase rouge et les pastilles ; le détail ouvert d'une barre se ferme. */
  function changerVue(v) {
    if (v === vueBarres) return;
    vueBarres = v;
    periodes = regrouper(jours, vueBarres);
    if (cle?.barre) cle = null;
    dessiner();
    element.querySelector(`[data-role="choix-barres"] [data-vue="${v}"]`)?.focus?.();
  }
  /** « Barres : Jour · Semaine · Mois » et le ⓘ commun qui explique la taille et la lecture d'une barre (relecture du 16/12 : l'aide et la longue légende quittent le cadre pour tenir à 1280 × 800). */
  function dessinerChoix() {
    const groupe = basculeVues({ vues: VUES_BARRES.map(([id, libelle]) => [id, libelle, null]), courante: vueBarres, surChangement: changerVue });
    groupe.setAttribute('aria-label', 'Taille des barres');
    return h('div', { class: 'tresorerie-barres-choix', dataset: { role: 'choix-barres' } },
      h('span', { class: 'tresorerie-barres-libelle' }, TB.barres), groupe, iconeInfo(`${TB.aideBarres} ${TB.legende}`, 'Barres', { roleTexte: 'aide-barres' }));
  }
  function dessinerSemaines() {
    const phrase = phraseAlerte(periodes);
    // Un solde est saisi mais la porte ne rend pas encore les mouvements (serveur pas encore mis à jour) : « – ⓘ » qui le dit, jamais un graphique faux.
    const pasEncore = !periodes.length && Number.isInteger(rep.solde_calcule) && !mouvementsConnus(rep);
    const cadre = periodes.length
      ? [phrase ? h('div', { class: 'tresorerie-bandeau', role: 'status', dataset: { role: 'phrase-trou' } }, icone('triangle-alert', { taille: 18 }), h('span', {}, phrase)) : null,
        dessinerGraphique(periodes),
        // Les deux traits pointillés et leurs phrases grises, sur une seule ligne (pour que la page tienne à 1280 × 800).
        repere || repereRepetitions ? h('p', { class: 'tresorerie-repere' },
          repere ? h('span', { dataset: { role: 'derniere-facture' } }, h('span', { 'aria-hidden': 'true' }, '┊ '), phraseDerniereFacture(repere)) : null,
          repereRepetitions ? h('span', { dataset: { role: 'fin-repetitions' } }, h('span', { 'aria-hidden': 'true' }, '┊ '), phraseFinRepetitions(repereRepetitions)) : null) : null,
        h('p', { class: 'tresorerie-aide', dataset: { role: 'legende-barres' } }, TB.legendeCourte, ' ', TB.clic),
        h('p', { class: 'tresorerie-regle', dataset: { role: 'regle-calcul' } }, h('strong', {}, TB.regleTitre), ' ', TB.regle)]
      : pasEncore
        ? [h('p', { class: 'tresorerie-graphique-vide', dataset: { role: 'graphique-vide' } }, valeurManquante(B.pasEncore, 'Graphique'), ' ', B.pasEncore)]
        : [h('p', { class: 'tresorerie-graphique-vide', dataset: { role: 'graphique-vide' } }, valeurManquante(B.graphique, 'Graphique'), ' ', B.aucunSolde)];
    racineSemaines = h('div', { class: 'tresorerie-bloc-prevision tresorerie-bloc-semaines', dataset: { role: 'bloc-semaines' } },
      h('div', { class: 'tresorerie-graphique-tete' },
        h('div', {}, h('h2', { class: 'tresorerie-prevision-titre' }, TB.titre),
          periodes.length ? h('p', { class: 'tresorerie-duree', dataset: { role: 'duree' } }, phraseDuree(rep.aujourdhui)) : null),
        periodes.length ? dessinerChoix() : null),
      ...cadre);
    return racineSemaines;
  }
  /** Sous « Voir le détail du calcul » : les pastilles des barres de la vue choisie (les mêmes chiffres que les barres, pour le clavier et les lecteurs d'écran ; en vue « Jour », seulement les jours où
   * l'argent bouge, et aujourd'hui) et la phrase sur la saisie. */
  function dessinerPastilles() {
    const liste = vueBarres === 'jour' ? periodes.filter((p) => p.rang === 0 || p.payer_ids.length || p.recevoir_ids.length) : periodes;
    if (!liste.length && !rep.saisie) return null;
    return h('div', { class: 'tresorerie-pied-semaines', dataset: { role: 'pied-semaines' } },
      liste.length ? h('div', { class: 'tresorerie-semaines', role: 'group', 'aria-label': 'Voir les factures d’une barre', dataset: { role: 'semaines' } },
          liste.map((p) => h('button', { type: 'button', class: `tresorerie-semaine${cle?.barre === p.id ? ' actif' : ''}`, 'aria-pressed': String(cle?.barre === p.id), dataset: { barre: p.id }, onclick: () => choisirBarre(p.id) },
            p.nom, h('small', {}, `plus bas ${signeRond(p.bas)} · fin ${signeRond(p.soir)}`)))) : null,
      rep.saisie ? h('p', { class: 'tresorerie-aide', dataset: { role: 'date-solde' } }, `Part du solde calculé d’aujourd’hui, à partir de la saisie du ${dateCourte(rep.saisie.saisi_jour)}. Une barre va du plus bas au plus haut du compte sur la période, en comptant ce qu’on paie et ce qu’on encaisse.`) : null);
  }

  // ————— Les lignes d'un chiffre ou d'une barre —————
  function dessinerDetail() {
    const detail = detailCourant();
    if (!detail) return null;
    const lignes = detail.ids.map((id) => rep.lignes?.[id]).filter(Boolean);
    const rangees = lignes.map((l) => h('li', { class: 'tresorerie-detail-ligne', dataset: { role: 'ligne-detail', echeance: l.echeance_id } },
      h('span', { class: 'tresorerie-detail-nom' },
        h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'ouvrir-ligne' }, 'aria-label': `Ouvrir la facture ${l.numero ?? ''} de ${l.nom ?? 'cette société'} pour la modifier`.replace('  ', ' '), onclick: () => ouvrirModifier({ echeanceId: l.echeance_id }) }, l.nom ?? 'Société'),
        l.nom ? null : valeurManquante(BULLES.nom, 'Société'), l.urgent ? h('small', { class: 'tresorerie-detail-mot' }, ' urgent') : null),
      h('span', { class: 'tresorerie-detail-numero' }, l.numero ?? valeurManquante(BULLES.numero, 'N° de facture')),
      h('span', { class: 'tresorerie-detail-date' }, l.date_echeance ? dateCourte(l.date_echeance) : valeurManquante(BULLES.echeance, 'Échéance'), l.en_retard ? h('small', { class: 'tresorerie-detail-mot tresorerie-detail-retard' }, ' en retard') : null, l.regle ? h('small', { class: 'tresorerie-detail-mot' }, l.montant > 0 ? ' encaissée' : ' payée') : null),
      h('span', { class: 'tresorerie-detail-montant' }, signe(l.montant))));
    return h('section', { class: 'tresorerie-detail', dataset: { role: 'detail' }, 'aria-label': detail.titre },
      h('div', { class: 'tresorerie-detail-tete' },
        h('h3', {}, `${detail.titre} (${lignes.length})`),
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'fermer-detail' }, onclick: () => { cle = null; majDetail(); } }, T.fermer)),
      lignes.length ? h('ul', { class: 'tresorerie-detail-liste' }, rangees) : h('p', { class: 'tresorerie-aide', dataset: { role: 'detail-vide' } }, T.rienDansLaListe));
  }
  /** Ne redessine QUE la section des lignes et l'état des pastilles : le graphique et la saisie en cours ne bougent pas, le focus reste sur le bouton cliqué. */
  function majDetail() {
    if (!vivant || !rep || !zoneDetail) return;
    if (cle && !detailCourant()) cle = null;
    remplir(zoneDetail, dessinerDetail());
    element.querySelectorAll('[data-barre]').forEach((b) => { const actif = cle?.barre === b.dataset.barre; b.classList.toggle('actif', actif); b.setAttribute('aria-pressed', String(actif)); });
    element.querySelectorAll('button[data-tuile]').forEach((b) => { const actif = cle?.tuile === b.dataset.tuile; b.classList.toggle('actif', actif); b.setAttribute('aria-pressed', String(actif)); });
  }
  /** Les lignes ouvertes depuis une tuile ou un montant du détail : amenées à l'écran si elles sont plus bas (le graphique, lui, ne bouge pas). */
  function montrerDetail() {
    const d = zoneDetail?.querySelector('[data-role="detail"]');
    if (d && typeof d.scrollIntoView === 'function') d.scrollIntoView({ block: 'nearest' });
  }

  function dessiner() {
    if (!vivant || !rep) return;
    libererGraphique();
    const avait = element.contains(document.activeElement) ? document.activeElement : null;
    const repere = avait?.dataset?.role ?? null;
    if (cle && !detailCourant()) cle = null;
    zoneDetail = h('div', { class: 'tresorerie-detail-zone' });
    blocCalcul.mettre({ corps: dessinerCalcul() });
    remplir(element, dessinerBande(), dessinerTuiles(), dessinerSemaines(), blocCalcul.element, dessinerPastilles(), zoneDetail);
    remplir(zoneDetail, dessinerDetail());
    if (repere && !['saisie-solde', 'saisie-date-solde'].includes(repere)) element.querySelector(`[data-role="${repere}"]`)?.focus?.();
  }

  /** Relit la prévision. La saisie en cours (ce que la personne a tapé) est gardée, sauf à la première lecture et après un enregistrement : la case reprend alors le solde enregistré, à moins
   * qu'un autre solde que celui parti (`envoye`) y ait été retapé entre-temps (« Fermer » oublie la frappe : `touche` retombe, la case reprend aussi le solde enregistré). */
  async function charger({ envoye = null } = {}) {
    const n = ++numero;
    if (!rep) remplir(element, zoneChargement(T.chargement));
    try {
      const r = await donnees.lirePrevision();
      if (!vivant || n !== numero) return;
      const premiere = rep === null;
      rep = r;
      jours = calculerJours(r);
      periodes = regrouper(jours, vueBarres);
      repere = derniereFacture(r);
      repereRepetitions = finRepetitionsMontree(r);
      if (premiere || (envoye !== null && (!saisie.touche || saisie.montant === envoye))) initialiserSaisie();
      surLecture?.(r);
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      rep = null;
      jours = []; periodes = []; repere = null; repereRepetitions = null;
      libererGraphique();
      if (m.acces) { dessinerAcces(element, 'reconnexion', () => charger()); return; }
      remplir(element, zoneErreur(m.texte, m.reessayer ? () => charger() : null, TEXTES.reessayer, m.code));
      return;
    }
    dessiner();
  }

  return { element, charger: () => charger(), arreter() { vivant = false; surTheme?.disconnect(); libererGraphique(); } };
}

