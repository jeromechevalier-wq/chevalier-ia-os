// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// Réglages > Achats > « Outils » (PR 12d-2, dessins validés du 19/12/2026) : un bouton temporaire qui pose les repères de surlignage sur les ANCIENNES factures (celles lues avant la PR 12c-1), en deux temps :
// « Essayer sur 10 factures » (la liste reste affichée, un lien mène à chaque facture, « Effacer les repères de l'essai » défait tout), puis « Continuer sur les autres » (par lots, avec barre, arrêt et reprise).
// Montré au seul compte titulaire (comptes_jerome_seul) : ce fichier ne fait que MONTRER, le serveur est la barrière (cinq actions `achats_reperes_lot_*`, écran seulement ; la cinquième, `plafond`, C5a du 22/12/2026, règle le plafond d'argent de l'IA de l'espace). Les actions s'appellent par l'ACTION DIRECTE du client
// de base, jamais par `appelerActionMetier` (qui enverrait un nom inconnu à n8n). Aucune IA n'est appelée avant « Lancer » dans une fenêtre qui annonce le coût ; le serveur refuse de toute façon un appel que l'écran n'a pas montré.
// DISPARITION : la section est créée masquée ; elle n'est montrée que si le serveur dit qu'il reste des factures à rattraper (ou un essai à voir). Dans tous les autres cas (erreur de lecture, migration absente,
// moteur n8n, espace neuf, rattrapage fini) elle n'est PAS dans la page, sans « – ⓘ » ni message : exception voulue à la règle « donnée manquante » (décision du propriétaire du 19/12/2026).
import { h, icone, iconeInfo, toast, confirmer, dialogue } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import {
  TITRE_SECTION, TITRE_BLOC, LIGNE_TRACE, TEXTE_AIDE, TEXTE_FIN, BULLE_IMAGES, BULLE_COUT_ESSAI, BULLE_COUT_INCONNU, TEXTE_ARRET_MANUEL, TEXTE_EFFACER, LIBELLES_GENRE,
  sectionVisible, rattrapageFini, phraseEtat, phraseEssai, phraseSansScan, rangeesEssai, resultatLigne, coutEssai, avancementEssai, planSuite, avancementRecensement, decisionApresTraiter,
  eurosDepuisCentimes, dateFr, BULLE_PLAFOND, TEXTE_PLAFOND_AIDE, lignePlafond, bornesPlafond, lirePlafondSaisi, messagePlafondRefuse, phraseCadresEssai,
} from './reglage-outils-reperes-logique.js';

export const ID_SECTION_OUTILS = 'reglages-outils-reperes';
const PREFIXE = 'achats_reperes_lot_';
const VUES_ESSAI_MAX = 60;
const MESSAGE_PANNE = 'Le rattrapage n’a pas pu aller plus loin. Rien n’est perdu : « Reprendre » continue sans repayer une facture déjà faite.';

/** Appelle une action du service par l'action directe du client de base (jamais par n8n). */
async function appeler(nom, corps = {}) {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  return a.clientBase().action(`${PREFIXE}${nom}`, corps);
}
const messageDe = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_PANNE);
const nonVide = (x) => x !== null && x !== undefined;
const caseManquante = (bulle, nom) => h('span', { class: 'valeur-manquante', dataset: { role: 'donnee-manquante' } }, h('span', { 'aria-hidden': 'true' }, '–'), iconeInfo(bulle, nom));

/** Ajoute la section à `page` pour le compte titulaire (masquée tant que le serveur n'a pas dit qu'il y a quelque chose à rattraper). Rend la section, ou null. */
export function reglagesOutilsReperes(page, { compte } = {}) {
  if (!estCompteTitulaire(compte?.email)) return null;
  const corps = h('div', { class: 'outils-reperes-corps', dataset: { role: 'outils-corps' } });
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_OUTILS, hidden: true }, h('h2', {}, icone('wrench', { taille: 18 }), TITRE_SECTION), corps);
  page.append(sec);

  let etat = null;        // le dernier état rendu par le serveur
  let travail = null;     // { genre: 'recensement' | 'essai' | 'suite', fait, total, arret: bool, message: string|null }
  let vuesEssai = null;   // fichiers regardés pendant le recensement de l'essai (pour la phrase « aucun scan »)
  let genresSuite = null; // genres rendus par le recensement de la suite
  let message = null;     // ce que dit la section après un arrêt (garde-fou, erreur, plafond du jour, « Arrêter »)
  let retiree = false;

  const retirer = () => { retiree = true; sec.remove(); };

  /** Relit l'état et dessine. `apresTravail` : un message de fin est dit quand tout est rattrapé. */
  async function rafraichir({ apresTravail = false } = {}) {
    if (retiree) return;
    let r = null;
    try { r = await appeler('etat'); } catch (e) { console.warn('Achats : outils des repères, état illisible', e?.code ?? e?.message); }
    if (retiree) return;
    etat = r;
    if (!sectionVisible(etat)) {
      if (apresTravail && rattrapageFini(etat)) toast(TEXTE_FIN);
      retirer();
      return;
    }
    sec.hidden = false;
    dessiner();
  }

  // ————— les morceaux de dessin —————
  const titreBloc = () => h('h3', { class: 'outils-reperes-titre' }, TITRE_BLOC);
  const barre = (fait, total) => {
    const pct = total > 0 ? Math.min(100, Math.round((fait / total) * 100)) : 0;
    return h('div', { class: 'outils-reperes-barre', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(fait), dataset: { role: 'barre' } },
      h('span', { class: 'outils-reperes-barre-remplie', style: { width: `${pct}%` } }));
  };
  const bouton = (libelle, action, onclick, { principal = false, desactive = false } = {}) =>
    h('button', { type: 'button', class: `bouton ${principal ? 'bouton-principal' : 'bouton-secondaire'}`, disabled: desactive, occupe: false, dataset: { action }, onclick }, libelle);
  const lienFacture = (f) => h('a', { class: 'outils-reperes-lien', href: lien(`achatsfactures/examiner/${encodeURIComponent(f.facture_id)}`, ''), dataset: { action: 'ouvrir-facture' } }, 'Ouvrir la facture');

  function dessiner() {
    const suite = etat?.suite ?? null;
    const essai = etat?.essai ?? null;
    const enfants = [titreBloc()];
    const dit = (texte) => h('p', { class: 'outils-reperes-message', role: 'status', dataset: { role: 'message' } }, texte);
    if (travail) {
      const intitule = travail.genre === 'recensement' ? 'Je regarde les fichiers'
        : travail.genre === 'essai' ? 'Essai en cours' : 'En cours';
      enfants.push(h('div', { class: 'outils-reperes-ligne' },
        h('p', { dataset: { role: 'progression' } }, `${intitule} : ${travail.fait} sur ${travail.total}`),
        travail.genre !== 'recensement' && !travail.arret ? bouton('Arrêter', 'arreter', () => { travail.arret = true; dessiner(); }) : null), barre(travail.fait, travail.total));
    } else if (suite && suite.plan_confirme) {
      // La suite a démarré (plan accepté) : progression et reprise.
      const faits = Math.max(0, suite.total - suite.reste);
      enfants.push(h('p', { dataset: { role: 'progression' } }, `En cours : ${faits} sur ${suite.total}`), barre(faits, suite.total),
        h('div', { class: 'outils-reperes-ligne' }, dit(message || 'Arrêté.'), bouton('Reprendre', 'reprendre-suite', () => lancerTraitement('suite', suite), { principal: true })));
    } else if (essai && essai.statut === 'en_cours') {
      const { fait, total } = avancementEssai(essai);
      enfants.push(h('p', { dataset: { role: 'progression' } }, `Essai en cours : ${fait} sur ${total}`), barre(fait, total),
        h('div', { class: 'outils-reperes-ligne' }, dit(message || 'Arrêté.'), bouton('Reprendre', 'reprendre-essai', () => lancerTraitement('essai', essai), { principal: true }),
          bouton('Effacer les repères de l’essai', 'effacer', () => effacer(essai))));
    } else if (essai && essai.statut === 'termine') {
      if (message) enfants.push(dit(message));
      enfants.push(...vueEssaiTermine(essai, suite).filter(Boolean));
    } else {
      if (message) enfants.push(dit(message));
      enfants.push(...vueDepart(essai));
    }
    corps.replaceChildren(...enfants);
  }

  /** C5a : « Plafond d'IA pour cet espace : 3,00 € (déjà dépensé : 0,02 €) » et le bouton « Changer le plafond ». */
  function lignePlafondIa() {
    const l = lignePlafond(etat);
    return h('div', { class: 'outils-reperes-ligne', dataset: { role: 'plafond' } },
      h('p', {}, 'Plafond d’IA pour cet espace : ', l.plafond ?? caseManquante(BULLE_PLAFOND, 'plafond d’IA'), ` (déjà dépensé : ${l.depense ?? '0,00 €'})`),
      bouton('Changer le plafond', 'changer-plafond', () => changerPlafond()));
  }

  function vueDepart(essai) {
    const p = phraseEtat(etat);
    const ligne = h('p', { dataset: { role: 'etat' } }, p.avec, ' · ', p.sans, ' · ',
      p.images === null ? h('span', {}, 'images ou scans : ', caseManquante(BULLE_IMAGES, 'images ou scans')) : p.images);
    return [ligne, h('p', { class: 'aide', dataset: { role: 'aide' } }, TEXTE_AIDE),
      lignePlafondIa(),
      h('div', {}, bouton('Essayer sur 10 factures', 'essayer', () => essayer(essai))),
      h('p', { class: 'outils-reperes-trace', dataset: { role: 'trace' } }, LIGNE_TRACE)];
  }

  function vueEssaiTermine(essai, suite) {
    const cout = coutEssai(essai);
    const lignes = essai.factures.map((f) => {
      const r = resultatLigne(f);
      return h('tr', { dataset: { facture: f.facture_id } },
        h('td', {}, f.numero ?? '–'), h('td', {}, dateFr(f.date) ?? '–'), h('td', {}, LIBELLES_GENRE[f.genre] ?? f.genre),
        h('td', {}, r.texte, r.bulle ? ' ' : null, r.bulle ? iconeInfo(r.bulle, 'résultat') : null), h('td', { class: 'outils-reperes-col-lien' }, lienFacture(f)));
    });
    return [
      h('p', { dataset: { role: 'bilan' } }, `Essai terminé : ${essai.factures.length} factures regardées. Coût de l’essai : `, cout.inconnu ? caseManquante(BULLE_COUT_INCONNU, 'coût de l’essai') : (cout.eur ?? '0,00 €')),
      phraseCadresEssai(essai) ? h('p', { dataset: { role: 'cadres-essai' } }, phraseCadresEssai(essai)) : null,
      h('div', { class: 'outils-reperes-defile' }, h('table', { class: 'outils-reperes-table', dataset: { role: 'liste-essai' } },
        h('thead', {}, h('tr', {}, h('th', {}, 'Numéro'), h('th', {}, 'Date'), h('th', {}, 'Genre'), h('th', {}, 'Résultat'), h('th', {}, ''))), h('tbody', {}, ...lignes))),
      h('p', { class: 'aide' }, 'Un clic sur « Ouvrir la facture » mène à l’Examiner de cette facture : on clique une ligne et on voit le cadre jaune.'),
      lignePlafondIa(),
      h('div', { class: 'outils-reperes-boutons' },
        bouton('Continuer sur les autres', 'continuer', () => continuer(suite), { principal: true }),
        bouton('Effacer les repères de l’essai', 'effacer', () => effacer(essai))),
    ];
  }

  // ————— les boucles (appels au serveur, un passage à la fois) —————
  /** Recense les fichiers par paquets (le serveur ouvre au plus 25 fichiers par demande, code seul, aucune IA). Rend la dernière réponse (`pret`), ou null si on a arrêté. */
  async function recenser(etape) {
    travail = { genre: 'recensement', fait: 0, total: etape === 'essai' ? VUES_ESSAI_MAX : 0, arret: false };
    message = null;
    dessiner();
    let lot = null; let sansProgres = 0; let derniere = -1;
    for (;;) {
      const r = await appeler('preparer', { etape, ...(lot ? { lot_id: lot } : {}) });
      lot = r.lot_id;
      const av = avancementRecensement(r, etape, VUES_ESSAI_MAX);
      travail.fait = av.fait; travail.total = av.total; dessiner();
      if (r.pret) return r;
      sansProgres = av.fait === derniere ? sansProgres + 1 : 0; derniere = av.fait;
      if (sansProgres >= 3) throw new Error('Le recensement n’avance plus : réessaie dans un instant.');
    }
  }

  /** Traite les passages d'un lot, un par un, avec la barre ; s'arrête sur un garde-fou, une erreur, le plafond du jour ou « Arrêter ». */
  async function lancerTraitement(genre, lotEtat) {
    const total = genre === 'essai' ? avancementEssai(lotEtat).total : lotEtat.total;
    travail = { genre, fait: genre === 'essai' ? avancementEssai(lotEtat).fait : Math.max(0, lotEtat.total - lotEtat.reste), total, arret: false };
    message = null;
    dessiner();
    let sortie = null;
    try {
      for (;;) {
        if (travail.arret) { sortie = TEXTE_ARRET_MANUEL; break; }
        const r = await appeler('traiter', { lot_id: lotEtat.lot_id, confirme: lotEtat.jeton_plan });
        if (nonVide(r.reste)) { travail.fait = Math.max(0, travail.total - Number(r.reste)); dessiner(); }
        const d = decisionApresTraiter(r);
        if (d.suite === 'fini') break;
        if (d.suite === 'stop') { sortie = d.message; break; }
      }
    } catch (e) {
      sortie = messageDe(e);
    }
    travail = null;
    message = sortie;
    await rafraichir({ apresTravail: sortie === null });
    if (!retiree && sortie) { message = sortie; dessiner(); }
  }

  // ————— les gestes —————
  async function essayer(essaiConnu) {
    try {
      let lotEssai = essaiConnu && essaiConnu.statut === 'prepare' ? essaiConnu : null;
      if (!lotEssai) {
        const r = await recenser('essai');
        vuesEssai = r.scans_dans_echantillon === 0 ? Number(r.vues) : null;
        travail = null; dessiner();
        await rafraichir();
        lotEssai = etat?.essai ?? null;
      }
      if (retiree || !lotEssai || lotEssai.statut !== 'prepare') return;
      if (await fenetreEssai(lotEssai)) await lancerTraitement('essai', lotEssai);
    } catch (e) {
      travail = null;
      toast(messageDe(e), { type: 'erreur' });
      await rafraichir();
    }
  }

  async function continuer(suiteConnue) {
    try {
      let suite = suiteConnue && !suiteConnue.plan_confirme ? suiteConnue : null;
      if (!suite) {
        const r = await recenser('suite');
        genresSuite = r.plan?.genres ?? null;
        travail = null; dessiner();
        await rafraichir();
        suite = etat?.suite ?? null;
      }
      if (retiree || !suite || suite.plan_confirme) return;
      if (await fenetrePlan(suite)) await lancerTraitement('suite', suite);
    } catch (e) {
      travail = null;
      toast(messageDe(e), { type: 'erreur' });
      await rafraichir();
    }
  }

  async function effacer(essai) {
    if (!(await confirmer('Effacer les repères de l’essai', TEXTE_EFFACER, { libelleOk: 'Effacer' }))) return;
    try {
      await appeler('annuler_essai', { lot_id: essai.lot_id });
      vuesEssai = null;
      message = null;
      await rafraichir();
    } catch (e) {
      toast(messageDe(e), { type: 'erreur' });
    }
  }

  /** C5a : la fenêtre du plafond. Le serveur contrôle la personne (titulaire) et les bornes ; l'écran refuse d'avance une saisie hors bornes. */
  async function changerPlafond() {
    const bornes = bornesPlafond(etat);
    const champ = h('input', { type: 'text', class: 'champ', inputmode: 'decimal', id: 'outils-reperes-plafond', value: etat?.plafond_ia_eur != null ? String(etat.plafond_ia_eur).replace('.', ',') : '', dataset: { role: 'saisie-plafond' } });
    const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'erreur-plafond' } });
    champ.addEventListener('input', () => { erreur.hidden = true; });   // une nouvelle saisie efface l'ancien refus
    const contenu = h('div', { class: 'outils-reperes-fenetre', dataset: { role: 'fenetre-plafond' } },
      h('label', { for: 'outils-reperes-plafond' }, 'Plafond en euros'), champ, erreur,
      h('p', { class: 'aide' }, `${TEXTE_PLAFOND_AIDE} ${messagePlafondRefuse(bornes).replace('Écris un', 'Un')}`));
    let valeur = null;
    const ok = await dialogue({ titre: 'Plafond d’IA pour cet espace', classe: 'dialogue-outils-reperes', contenu,
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Enregistrer', valeur: true, style: 'principal', avantFermeture: () => {
        valeur = lirePlafondSaisi(champ.value, bornes);
        if (valeur === null) { erreur.textContent = messagePlafondRefuse(bornes); erreur.hidden = false; return false; }
        return true;
      } }] });
    if (ok !== true || valeur === null) return;
    try {
      await appeler('plafond', { plafond_eur: valeur });
      await rafraichir();
      toast(`Plafond enregistré : ${lignePlafond({ plafond_ia_eur: valeur }).plafond}.`);
    } catch (e) {
      toast(messageDe(e), { type: 'erreur' });
    }
  }

  // ————— les fenêtres —————
  function fenetreEssai(essai) {
    const c = avancementEssai(essai).total;
    const scans = essai.factures.filter((f) => f.genre === 'pdf_scanne').length;
    const estimation = eurosDepuisCentimes(essai.plan_estimation_centimes);
    const lignes = rangeesEssai(essai.factures).map(([g, d]) => h('tr', {},
      ...[g, d].flatMap((f) => (f ? [h('td', {}, f.numero ?? '–'), h('td', {}, dateFr(f.date) ?? '–'), h('td', {}, LIBELLES_GENRE[f.genre] ?? f.genre)] : [h('td'), h('td'), h('td')]))));
    const contenu = h('div', { class: 'outils-reperes-fenetre', dataset: { role: 'fenetre-essai' } },
      h('p', {}, phraseEssai(essai.factures)),
      scans > 0
        ? h('p', {}, `Les ${scans} ${scans === 1 ? 'scan est lu' : 'scans sont lus'} avec l’IA : environ `, estimation ?? caseManquante(BULLE_COUT_ESSAI, 'coût de l’essai'))
        : h('p', {}, phraseSansScan(vuesEssai)),
      h('table', { class: 'outils-reperes-table' }, h('thead', {}, h('tr', {}, ...['Numéro', 'Date', 'Genre', 'Numéro', 'Date', 'Genre'].map((t) => h('th', {}, t)))), h('tbody', {}, ...lignes)),
      scans > 0 ? h('p', { class: 'aide', dataset: { role: 'plafond-essai' } }, `Plafond d’IA pour cet espace : ${lignePlafond(etat).plafond ?? '1,00 €'}. ${TEXTE_PLAFOND_AIDE}`) : null,
      h('p', { class: 'aide' }, 'Rien n’est envoyé à l’IA avant « Lancer l’essai ».'));
    return dialogue({ titre: `Essayer sur ${c} factures`, classe: 'dialogue-outils-reperes', contenu,
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Lancer l’essai', valeur: true, style: 'principal' }] }).then((v) => v === true);
  }

  function fenetrePlan(suite) {
    const p = planSuite(suite, genresSuite);
    const r = Number(etat?.reste_aujourdhui ?? 0);
    const contenu = h('div', { class: 'outils-reperes-fenetre', dataset: { role: 'fenetre-plan' } },
      h('p', {}, `${p.sansIA} ${p.sansIA === 1 ? 'facture avec texte' : 'factures avec texte'} : ${p.sansIA === 1 ? 'repérée' : 'repérées'} sans IA.`),
      p.scans > 0
        ? h('p', {}, `${p.scans} ${p.scans === 1 ? 'scan lu' : 'scans lus'} avec l’IA : environ `, p.estimation ?? caseManquante(p.raison, 'coût de la suite'))
        : h('p', {}, 'Aucun scan à lire avec l’IA : tout se fait sans IA.'),
      p.scans > 0 ? h('p', { class: 'aide' }, `Plafond du jour : ${r} ${r === 1 ? 'appel restant' : 'appels restants'}. Si le plafond est atteint, le reste attend demain.`) : null,
      p.scans > 0 ? h('p', { class: 'aide', dataset: { role: 'plafond-suite' } }, `Plafond d’IA pour cet espace : ${lignePlafond(etat).plafond ?? '1,00 €'}. ${TEXTE_PLAFOND_AIDE}`) : null,
      p.inconnu ? h('p', { class: 'outils-reperes-explication', dataset: { role: 'explication' } }, p.raison) : null);
    return dialogue({ titre: 'Continuer sur les autres', classe: 'dialogue-outils-reperes', contenu,
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Lancer', valeur: true, style: 'principal', desactive: !p.peutLancer }] }).then((v) => v === true);
  }

  rafraichir();
  return sec;
}
