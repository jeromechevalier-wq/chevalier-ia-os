// Réglages de l'espace > « Lecture IA » (PR R-C2, 16/12/2026) : l'écran « Taux de réussite de la lecture IA », visible pour le seul titulaire (Jérôme).
// Chargé à l'ouverture de la section (import() de js/os/reglages.js), jamais au démarrage. Ce fichier ne fait que MONTRER : le serveur contrôle l'identité à chaque appel
// (actions `ecarts_*` et `erreurs_*` de la porte, functions/src/base/ecarts-lecture.js et erreurs-connues.js). Données : uniquement `clientBase().action(nom, corps)`.
// Le chiffre affiché est celui du serveur (taux, niveau, compteurs, statut) : l'écran ne recalcule rien, l'assistant dit le même.
// Base Supabase (pas de porte) : « – ⓘ » et aucune requête. Aucun prénom, aucune lettre A/B/C : les vrais noms des fournisseurs, coupés « … », complets au survol.
// Onglets : un onglet = une adresse (reglages/lecture-ia ; « Règles de lecture » en reglages/lecture-ia/regles, PR R-D, chargé à son ouverture : js/os/lecture-ia-regles.js).
// Un onglet inconnu ouvre le premier.
import { h, icone, remplir, toast, dialogue, valeurManquante } from './ui.js';
import { lien } from './router.js';
import { barreOnglets } from './onglets.js';
import {
  TITRE, LEGENDE, PERIODES, POURQUOI, TEXTES, GESTES, ROUTE_FACTURE, texteTaux, repere, estManquant, couperNom, nomEntite, trierParFournisseur, jourMois, lireJourSaisi, jourSaisi,
  periodePour, texteSuivi, texteNonCompte, texteParOu, reference, texteStatut, lignesBandeau, frise, raisonPasPriseEnCompte, peutRouvrir,
} from './lecture-ia-logique.js';

const TYPE = 'facture_achat';
export const ID_SECTION = 'reglages-lecture-ia';
export const ONGLETS = Object.freeze([
  Object.freeze({ route: 'reglages/lecture-ia', libelle: 'Taux de réussite', id: 'taux' }),
  Object.freeze({ route: 'reglages/lecture-ia/regles', libelle: 'Règles de lecture', id: 'regles' }),
]);
/** L'onglet ouvert d'après l'adresse (`segs` : ['reglages', 'lecture-ia', <onglet>]) ; un onglet inconnu ouvre le premier. */
export const ongletActif = (segs) => ONGLETS.find((o) => o.id !== ONGLETS[0].id && Array.isArray(segs) && segs[2] === o.id) ?? ONGLETS[0];
const barre = (o) => barreOnglets({ onglets: ONGLETS, actif: o.route, etiquette: 'Onglets de la lecture IA' });

/** L'onglet « Règles de lecture » (PR R-D) : son code se charge à l'ouverture de l'onglet (import()), jamais avec la page. Échec : message + « Réessayer » qui relance le chargement. */
let essaisRegles = 0;
function sectionRegles(etat) {
  const zone = h('div', { dataset: { role: 'regles-zone' } });
  const sec = h('section', { class: 'carte-section li-section', id: ID_SECTION }, barre(ONGLETS[1]), zone);
  const vivant = () => etat.vivant !== false && sec.isConnected;
  const charger = () => {
    remplir(zone, h('p', { class: 'aide' }, 'Chargement…'));
    const n = essaisRegles++;   // une relance demande une adresse neuve : un chargement raté n'est jamais resservi
    import(n ? `./lecture-ia-regles.js?relu=${n}` : './lecture-ia-regles.js').then((m) => {
      if (etat.vivant !== false) remplir(zone, m.ongletRegles({ vivant }));
    }, (e) => {
      console.warn('Chargement des règles de lecture impossible', e?.message);
      if (etat.vivant !== false) {
        remplir(zone, h('div', { class: 'li-echec', dataset: { role: 'lecture-echec' } }, h('p', {}, 'Les règles de lecture n’ont pas pu être lues.'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: charger }, 'Réessayer')));
      }
    });
  };
  charger();
  return h('div', { class: 'li-racine' }, sec);
}

async function client() {
  const a = await import('./acces-base.js');
  await a.connexionPrete();
  return a.clientBase();
}
const appeler = async (nom, corps = {}) => (await client()).action(nom, corps);

/** « – ⓘ » avec la bulle du serveur (ou le texte donné). */
const manque = (v, nom = '', repli = '') => valeurManquante(estManquant(v) ? v.message : repli, nom);

/** Un groupe de boutons à choix unique (filtres, « Voir par », « Pourquoi »). */
function choix(options, actuel, surChoix, { role, etiquette }) {
  return h('div', { class: 'li-choix', role: 'group', 'aria-label': etiquette, dataset: { role } }, options.map((o) => h('button', {
    type: 'button', class: `li-choix-bouton${o.code === actuel ? ' actif' : ''}`, 'aria-pressed': String(o.code === actuel), dataset: { choix: String(o.code) },
    onclick: () => { if (o.code !== actuel) surChoix(o.code); },
  }, o.libelle)));
}

/** Une liste déroulante de filtre (dessin q2-2a : « 3 derniers mois ▾ »). */
function deroulant(options, actuel, surChoix, { role, etiquette }) {
  return h('select', { class: 'li-select', 'aria-label': etiquette, dataset: { role }, onchange: (e) => surChoix(e.target.value) },
    options.map((o) => h('option', { value: String(o.code), selected: String(o.code) === String(actuel) }, o.libelle)));
}

/** La pastille d'un repère : symbole + mot (la couleur n'est jamais seule). */
const pastille = (niveau) => { const r = repere(niveau); return r ? h('span', { class: `li-pastille ${r.classe}`, dataset: { niveau } }, `${r.symbole} ${r.mot}`) : null; };

/** La case « Réussite » d'une ligne du taux. */
function caseReussite(l) {
  if (estManquant(l.taux_reussite_pct)) {
    return h('span', { class: 'li-reussite', dataset: { role: 'reussite' } }, manque(l.taux_reussite_pct, 'Réussite'),
      l.taux_reussite_pct.raison === 'pas_assez_de_donnees' ? h('span', { class: 'aide li-pas-assez' }, ` ${TEXTES.pas_assez}`) : null);
  }
  return h('span', { class: 'li-reussite', dataset: { role: 'reussite' } }, texteTaux(l.taux_reussite_pct), ' ', pastille(l.niveau));
}

/**
 * La section « Lecture IA ». `ctx.segs` : l'adresse (3e segment = l'onglet). `etat.vivant` : faux quand on a quitté la page (plus rien ne s'affiche).
 */
export function sectionLectureIa(ctx, etat = { vivant: true, nettoyages: [] }) {
  if (ongletActif(ctx?.segs).id === 'regles') return sectionRegles(etat);
  const f = { mois: 3, pourquoi: 'ia_trompee', par: 'champ' };       // les filtres
  const d = { taux: null, registre: null, liste: null, fournisseurs: null }; // les dernières réponses du serveur
  let liste = null;     // { champ, libelleChamp, entite_id?, nomEntite?, suivi }
  let fiche = null;     // numéro de l'erreur ouverte
  const ouverts = new Map(); // ecart_id → 'acquitter:<geste>' | 'semblables' (ce qui est ouvert sous une carte)
  const enSuspens = new Set(); // écarts passés en « Autre » gardés en place (grisés) jusqu'à la sortie du champ « Précision » ou la prochaine relecture
  const gen = { tout: 0, liste: 0, fiche: 0 }; // une réponse qui n'est plus la dernière demandée est ignorée

  const zoneBandeau = h('div', { dataset: { role: 'bandeau-alerte' } });
  const zoneFiltres = h('div', { class: 'li-filtres' });
  const zoneRegistre = h('div', { class: 'li-bloc li-registre', dataset: { role: 'erreurs-connues' } });
  const zoneTableau = h('div', { class: 'li-tableau-zone', dataset: { role: 'tableau' } });
  const zoneListe = h('div', { class: 'li-liste', dataset: { role: 'liste-ecarts' } });
  const corps = h('div', { class: 'li-corps' }, zoneBandeau, zoneFiltres, zoneRegistre, zoneTableau, zoneListe);
  const panneau = h('aside', { class: 'li-fiche', dataset: { role: 'fiche-erreur' }, hidden: true, 'aria-label': 'Fiche de l’erreur connue' });
  const boutonActualiser = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'actualiser' }, onclick: () => toutLire() }, icone('refresh-cw', { taille: 16 }), 'Actualiser');
  const sec = h('section', { class: 'carte-section li-section', id: ID_SECTION },
    barre(ONGLETS[0]),
    h('div', { class: 'li-tete' }, h('h2', {}, icone('sparkles', { taille: 18 }), TITRE), boutonActualiser),
    corps);
  const racine = h('div', { class: 'li-racine' }, sec, panneau);
  etat.nettoyages?.push(() => panneau.remove());
  const vivant = () => etat.vivant !== false && racine.isConnected;

  // ---------------------------------------------------------------- lecture
  const periode = () => periodePour(f.mois);
  async function lireTaux() {
    return appeler('ecarts_lire', { type_lecture: TYPE, vue: 'taux', par: f.par === 'fournisseur' ? 'entite_champ' : 'champ', pourquoi: f.pourquoi, ...periode() });
  }
  async function lireRegistre() {
    try { return await appeler('erreurs_lire', { vue: 'liste', type_lecture: TYPE }); } catch (e) { return { echec: e }; }
  }
  async function lireListe() {
    if (!liste) return null;
    return appeler('ecarts_lire', { type_lecture: TYPE, vue: 'liste', pourquoi: f.pourquoi, champ: liste.champ, ...(liste.entite_id ? { entite_id: liste.entite_id } : {}), suivi: liste.suivi, ...periode() });
  }

  function echec(zone, e, relire) {
    remplir(zone, h('div', { class: 'li-echec', dataset: { role: 'lecture-echec' } },
      h('p', {}, TEXTES.lecture_impossible),
      e?.code === 'refus' && e.message ? h('p', { class: 'aide' }, e.message) : null,
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: relire }, 'Réessayer')));
  }

  async function toutLire() {
    const g = ++gen.tout;
    const dernier = () => vivant() && g === gen.tout;
    remplir(zoneTableau, h('p', { class: 'aide' }, 'Lecture…'));
    try {
      if ((await client()).estSupabase()) { if (dernier()) montrerSupabase(); return; }
    } catch (e) { if (dernier()) { echecGeneral(e); } return; }
    const [taux, registre] = await Promise.all([lireTaux().catch((e) => ({ echec: e })), lireRegistre()]);
    if (!dernier()) return;
    if (taux?.echec) { echecGeneral(taux.echec); return; }
    d.taux = taux;
    d.registre = registre;
    dessinerFiltres();
    dessinerRegistre();
    dessinerBandeau();
    dessinerTableau();
    await relireListe();
    if (fiche !== null) await ouvrirFiche(fiche);
  }
  function echecGeneral(e) {
    console.warn('Lecture IA : lecture impossible', e?.code ?? e?.message);
    remplir(zoneBandeau); remplir(zoneRegistre); remplir(zoneListe);
    dessinerFiltres();
    echec(zoneTableau, e, () => toutLire());
  }
  function montrerSupabase() {
    remplir(zoneBandeau); remplir(zoneFiltres); remplir(zoneRegistre); remplir(zoneListe);
    remplir(zoneTableau, h('p', { class: 'li-supabase', dataset: { role: 'supabase' } }, 'Taux de réussite : ', valeurManquante(TEXTES.supabase, 'Taux de réussite')));
    boutonActualiser.hidden = true;
  }
  async function relireListe() {
    const g = ++gen.liste;
    enSuspens.clear();
    if (!liste) { remplir(zoneListe); return; }
    try {
      const r = await lireListe();
      if (g !== gen.liste) return; // une demande plus récente est partie : cette réponse est périmée
      d.liste = r;
      if (vivant()) dessinerListe();
    } catch (e) {
      if (vivant() && g === gen.liste) echec(zoneListe, e, () => relireListe());
    }
  }
  async function relireRegistre() {
    d.registre = await lireRegistre();
    if (!vivant()) return;
    dessinerRegistre();
    dessinerBandeau();
  }

  // ---------------------------------------------------------------- filtres
  function dessinerFiltres() {
    remplir(zoneFiltres,
      h('div', { class: 'li-ligne-filtres' },
        h('span', { class: 'li-etiquette' }, 'Période'), deroulant(PERIODES.map((p) => ({ code: p.mois, libelle: p.libelle })), f.mois, (m) => { f.mois = Number(m); toutLire(); }, { role: 'filtre-periode', etiquette: 'Période' }),
        h('span', { class: 'li-etiquette' }, 'Lecture'), deroulant([{ code: TYPE, libelle: 'Factures' }], TYPE, () => {}, { role: 'filtre-lecture', etiquette: 'Lecture' }),
        h('span', { class: 'li-etiquette' }, 'Pourquoi'), deroulant(POURQUOI, f.pourquoi, (p) => { f.pourquoi = p; toutLire(); }, { role: 'filtre-pourquoi', etiquette: 'Pourquoi' })),
      h('div', { class: 'li-ligne-filtres' }, h('span', { class: 'li-etiquette' }, 'Voir par :'),
        choix([{ code: 'champ', libelle: 'Champ' }, { code: 'fournisseur', libelle: 'Fournisseur' }], f.par, (p) => { f.par = p; toutLire(); }, { role: 'voir-par', etiquette: 'Voir par' })));
  }

  // ---------------------------------------------------------------- bandeau rouge et erreurs connues
  const erreurs = () => (Array.isArray(d.registre?.erreurs) ? d.registre.erreurs : []);
  function dessinerBandeau() {
    const { lignes, autres } = lignesBandeau(d.registre?.alerte, erreurs());
    if (!lignes.length) { remplir(zoneBandeau); return; }
    remplir(zoneBandeau, h('div', { class: 'li-bandeau', role: 'alert' },
      lignes.map((l) => h('p', { dataset: { erreur: String(l.numero) } }, l.texte, ' ',
        h('button', { type: 'button', class: 'li-lien', dataset: { action: 'ouvrir-fiche' }, onclick: () => ouvrirFiche(l.numero) }, 'Ouvrir la fiche'))),
      autres ? h('p', {}, `et ${autres} autre${autres > 1 ? 's' : ''}`) : null));
  }
  function dessinerRegistre() {
    const r = d.registre;
    const nbRevenues = Array.isArray(r?.alerte?.numeros) ? r.alerte.numeros.length : 0;
    const titre = h('h3', {}, 'Erreurs connues', nbRevenues ? ` (${nbRevenues} ▲ revenue${nbRevenues > 1 ? 's' : ''})` : '');
    const ajouter = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-erreur' }, onclick: () => fenetreAjout() }, icone('plus', { taille: 16 }), 'Erreur connue');
    let contenu;
    if (r?.echec) contenu = h('p', { class: 'aide', dataset: { role: 'registre-echec' } }, r.echec?.code === 'refus' && r.echec.message ? r.echec.message : TEXTES.lecture_impossible);
    else if (r?.installe === false) contenu = h('p', { class: 'aide li-non-installe', dataset: { role: 'non-installe' } }, r.message);
    else if (!erreurs().length) contenu = h('p', { class: 'aide', dataset: { role: 'registre-vide' } }, TEXTES.aucune_erreur);
    else {
      contenu = h('ul', { class: 'li-erreurs' }, erreurs().map((e) => h('li', {},
        h('button', { type: 'button', class: 'li-erreur-ligne', dataset: { erreur: String(e.numero) }, onclick: () => ouvrirFiche(e.numero) },
          h('strong', {}, `E${e.numero}`), ` · ${e.libelle} · `, h('span', { class: `li-statut li-statut-${e.statut?.code}`, dataset: { role: 'statut' } }, texteStatut(e)),
          e.correctif && !estManquant(e.correctif) && typeof e.mis_en_ligne_le === 'string' ? ` · correctif du ${jourMois(e.mis_en_ligne_le)}` : ''))));
    }
    remplir(zoneRegistre, h('div', { class: 'li-bloc-tete' }, titre, r?.installe === false || r?.echec ? null : ajouter), contenu);
  }

  // ---------------------------------------------------------------- tableau
  function dessinerTableau() {
    const t = d.taux;
    if (t?.installe === false) { remplir(zoneTableau, h('p', { class: 'aide li-non-installe', dataset: { role: 'non-installe' } }, t.message)); return; }
    const parF = f.par === 'fournisseur';
    const lignes = parF ? trierParFournisseur(t?.taux ?? []) : (t?.taux ?? []);
    const toutZero = lignes.every((l) => !l.nb_ecarts);
    const ligne = (l) => {
      const connu = parF && !estManquant(l.entite) && l.entite?.id;
      const ouvrir = () => ouvrirListe({ champ: l.champ, libelleChamp: l.libelle, ...(connu ? { entite_id: l.entite.id, nomEntite: nomEntite(l.entite) ?? '' } : {}), ...(parF && !connu ? { inconnu: true } : {}) });
      const nom = parF ? nomEntite(l.entite) : null;
      return h('tr', { class: 'li-ligne', tabindex: '0', dataset: { champ: l.champ, ...(parF && l.entite?.id ? { entite: l.entite.id } : {}) }, onclick: ouvrir,
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(); } } },
      parF ? h('td', { class: 'li-col-nom', ...(nom ? { title: nom } : {}), dataset: { role: 'fournisseur' } },
        nom ? couperNom(nom) : manque(l.entite, 'Fournisseur', TEXTES.fournisseur_inconnu)) : null,
      h('td', {}, l.libelle),
      h('td', { class: 'li-nombre' }, String(l.nb_ecarts ?? 0)),
      h('td', { class: 'li-nombre' }, Number.isInteger(l.nb_lus) ? l.nb_lus.toLocaleString('fr-FR') : manque(null, 'Lus', 'Pas de total de lectures : ce type de lecture n’en déclare pas.')),
      h('td', {}, caseReussite(l)));
    };
    remplir(zoneTableau,
      h('table', { class: 'li-tableau', dataset: { par: f.par } },
        h('thead', {}, h('tr', {}, parF ? h('th', { class: 'li-col-nom' }, 'Fournisseur') : null, h('th', {}, 'Champ'), h('th', { class: 'li-nombre' }, 'Écarts'), h('th', { class: 'li-nombre' }, 'Lus'), h('th', {}, 'Réussite'))),
        h('tbody', {}, lignes.map(ligne))),
      !lignes.length && parF ? h('p', { class: 'aide' }, TEXTES.aucune_correction) : null,
      toutZero && lignes.length ? h('p', { class: 'aide', dataset: { role: 'aucune-correction' } }, TEXTES.aucune_correction) : null,
      h('p', { class: 'aide li-legende', dataset: { role: 'legende' } }, `Repères : ${LEGENDE}. Clic sur une ligne = la liste des écarts.`));
  }

  // ---------------------------------------------------------------- liste des écarts
  function ouvrirListe(cible) {
    liste = { ...cible, suivi: 'a_regarder' };
    ouverts.clear();
    remplir(zoneListe, h('p', { class: 'aide' }, 'Lecture…'));
    relireListe().then(() => zoneListe.scrollIntoView?.({ block: 'nearest' }));
  }
  const options = (v) => erreurs().filter((e) => e.type_lecture === TYPE && e.champ === v.champ).map((e) => {
    const autre = e.entite && e.entite.id && e.entite.id !== (estManquant(v.entite) ? null : v.entite?.id);
    return { numero: e.numero, libelle: `E${e.numero} · ${e.libelle}${autre ? ' (vise un autre fournisseur)' : ''}`, desactive: Boolean(autre) };
  });
  function selectRattacher(v, surChoix) {
    const opts = options(v);
    return h('select', { class: 'li-select', 'aria-label': 'Rattacher à une erreur connue', dataset: { role: 'rattacher' }, disabled: !opts.length,
      title: opts.length ? '' : 'Aucune erreur connue pour ce champ : crée-la avec « + Erreur connue ».',
      onchange: (e) => { const n = Number(e.target.value); if (n) surChoix(n); } },
    h('option', { value: '' }, opts.length ? 'Rattacher à E…' : 'Aucune erreur connue pour ce champ'),
    opts.map((o) => h('option', { value: String(o.numero), disabled: o.desactive }, o.libelle)));
  }
  async function geste(nom, corpsGeste, reussite) {
    try {
      const r = await appeler(nom, corpsGeste);
      if (reussite) toast(reussite);
      return r;
    } catch (e) {
      toast(e?.message || 'L’opération n’a pas pu être faite. Réessaie.', { type: 'erreur' });
      return null;
    }
  }
  async function rattacher(numero, ecarts) {
    let ok = 0;
    for (const v of ecarts) { // UN rattachement par appel (le serveur verrouille l'erreur puis l'écart)
      const r = await geste('erreurs_rattacher', { numero, source_ecart: v.source_ecart, ecart_id: v.ecart_id });
      if (!r) break;
      ok += 1;
    }
    if (ok) toast(`${ok} écart${ok > 1 ? 's' : ''} rattaché${ok > 1 ? 's' : ''} à E${numero}.`);
    await Promise.all([relireListe(), relireRegistre()]);
    if (fiche !== null) await ouvrirFiche(fiche);
  }

  function carte(v, tous) {
    const suivi = estManquant(v.suivi) ? null : v.suivi;
    const nom = nomEntite(v.entite);
    const lu = typeof v.lu_le === 'string' ? jourMois(v.lu_le) : null;
    const valeur = (x, vide) => (estManquant(x) ? manque(x, 'Valeur lue') : x === null || x === undefined || x === '' ? h('strong', {}, vide) : h('strong', {}, x));
    const ouvrirCarte = (cle) => { if (ouverts.get(v.ecart_id) === cle) ouverts.delete(v.ecart_id); else ouverts.set(v.ecart_id, cle); dessinerListe(); };
    // Pourquoi : bascule d'un clic ; « Autre » montre la précision (enregistrée à la sortie du champ).
    const relireTaux = () => lireTaux().then((t) => { d.taux = t; if (vivant()) dessinerTableau(); }, () => {});
    const changerCause = async (cause, precision) => {
      const r = await geste('ecarts_changer_cause', { source_ecart: v.source_ecart, ecart_id: v.ecart_id, cause, cause_attendue: v.cause, ...(precision ? { precision } : {}) });
      if (!r) return;
      if (cause === 'autre' && !precision && v.cause !== 'autre') {
        // « Autre » : la carte reste en place (grisée) pour qu'on tape la précision ; elle suit le filtre à la sortie du champ ou à la prochaine relecture.
        Object.assign(v, { cause: 'autre', precision_cause: null, compte_dans_taux: false, raison_non_comptee: 'cause_autre' });
        enSuspens.add(v.ecart_id);
        dessinerListe();
        zoneListe.querySelector(`.li-carte[data-ecart="${v.ecart_id}"] [data-role="precision"]`)?.focus();
        await relireTaux();
        return;
      }
      await Promise.all([relireListe(), relireTaux()]);
    };
    const precision = v.cause === 'autre' ? h('label', { class: 'li-precision' }, 'Précision : ', h('input', { type: 'text', maxlength: 200, value: v.precision_cause ?? '', dataset: { role: 'precision' },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
      onblur: (e) => {
        if (!e.target.isConnected) return; // la carte vient d'être redessinée : ce n'est pas une sortie du champ
        const t = e.target.value.trim();
        if (t !== (v.precision_cause ?? '')) changerCause('autre', t || null);
        else if (enSuspens.has(v.ecart_id)) relireListe();
      } })) : null;
    const pourquoi = h('div', { class: 'li-pourquoi' }, h('span', { class: 'li-etiquette' }, 'Pourquoi :'),
      choix([{ code: 'ia_trompee', libelle: 'L’IA s’est trompée' }, { code: 'autre', libelle: 'Autre' }], v.cause, (c) => changerCause(c, null), { role: 'pourquoi-ecart', etiquette: 'Pourquoi' }), precision);
    // Rattacher / semblables : seulement si l'écart n'est pas déjà rattaché.
    const rattache = suivi?.erreur_numero ?? null;
    const semblables = tous.filter((x) => x.ecart_id !== v.ecart_id && x.champ === v.champ && !estManquant(x.entite) && !estManquant(v.entite) && x.entite?.id === v.entite?.id
      && !(estManquant(x.suivi) ? null : x.suivi?.erreur_numero));
    const outils = rattache ? null : h('div', { class: 'li-outils' }, selectRattacher(v, (n) => rattacher(n, [v])),
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'semblables' }, 'aria-expanded': String(ouverts.get(v.ecart_id) === 'semblables'), onclick: () => ouvrirCarte('semblables') }, 'Écarts semblables'));
    let panneauSemblables = null;
    if (!rattache && ouverts.get(v.ecart_id) === 'semblables') {
      const cases = semblables.map((x) => ({ x, c: h('input', { type: 'checkbox', checked: true, dataset: { ecart: x.ecart_id } }) }));
      panneauSemblables = h('div', { class: 'li-sous-carte', dataset: { role: 'semblables' } },
        cases.length ? h('p', { class: 'aide' }, 'Même champ, même fournisseur :') : h('p', { class: 'aide' }, 'Aucun écart semblable dans cette liste.'),
        cases.map(({ x, c }) => h('label', { class: 'case' }, c, ` ${x.libelle_champ} · ${jourMois(typeof x.lu_le === 'string' ? x.lu_le : x.corrige_le) ?? '–'} · lu « ${estManquant(x.valeur_lue) ? '–' : x.valeur_lue ?? ''} » → « ${x.valeur_humaine ?? ''} »`)),
        h('div', { class: 'li-outils' }, selectRattacher(v, (n) => rattacher(n, [v, ...cases.filter(({ c }) => c.checked).map(({ x }) => x)]))));
    }
    // Acquitter (À regarder) ; Traités : le geste et « Remettre à regarder » ; rattaché : « Rattaché à E1 » + « Retirer ». Aucun bouton d'acquittement sur un écart rattaché.
    let suiviZone = null;
    if (rattache) {
      suiviZone = h('div', { class: 'li-suivi', dataset: { role: 'suivi' } }, h('span', { class: 'li-rattache' }, `Rattaché à E${rattache}`),
        h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'retirer' }, onclick: async () => {
          const r = await geste('erreurs_rattacher', { numero: rattache, source_ecart: v.source_ecart, ecart_id: v.ecart_id, retirer: true }, `Écart retiré de E${rattache}.`);
          if (r) { await Promise.all([relireListe(), relireRegistre()]); if (fiche !== null) await ouvrirFiche(fiche); }
        } }, 'Retirer'));
    } else if (suivi?.etat === 'traite') {
      suiviZone = h('div', { class: 'li-suivi', dataset: { role: 'suivi' } }, h('span', { class: 'li-traite' }, texteSuivi(suivi), suivi.phrase ? ` · « ${suivi.phrase} »` : ''),
        h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'remettre' }, onclick: async () => {
          if (await geste('ecarts_acquitter', { source_ecart: v.source_ecart, ecart_id: v.ecart_id, geste: 'remis_a_regarder' }, 'Écart remis à regarder.')) await relireListe();
        } }, 'Remettre à regarder'));
    } else if (suivi) {
      const ouvert = ouverts.get(v.ecart_id);
      const gesteOuvert = ouvert?.startsWith('acquitter:') ? ouvert.slice(10) : null;
      const champPhrase = h('input', { type: 'text', maxlength: 300, dataset: { role: 'phrase' }, 'aria-label': 'Une phrase (facultatif)' });
      suiviZone = h('div', { class: 'li-suivi', dataset: { role: 'suivi' } },
        h('div', { class: 'li-acquitter', role: 'group', 'aria-label': 'Acquitter' }, Object.entries(GESTES).map(([code, g]) => h('button', {
          type: 'button', class: `bouton bouton-secondaire bouton-petit${gesteOuvert === code ? ' actif' : ''}`, dataset: { geste: code }, 'aria-pressed': String(gesteOuvert === code),
          onclick: () => ouvrirCarte(`acquitter:${code}`) }, `${g.symbole} ${g.bouton}`))),
        gesteOuvert ? h('div', { class: 'li-sous-carte', dataset: { role: 'phrase-acquitter' } },
          h('label', {}, 'Une phrase ? (facultatif) ', champPhrase),
          h('div', { class: 'li-outils' },
            h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-acquittement' }, onclick: async () => {
              const phrase = champPhrase.value.trim();
              const r = await geste('ecarts_acquitter', { source_ecart: v.source_ecart, ecart_id: v.ecart_id, geste: gesteOuvert, ...(phrase ? { phrase } : {}) }, `Écart noté : ${GESTES[gesteOuvert].bouton}.`);
              if (r) { ouverts.delete(v.ecart_id); await relireListe(); }
            } }, 'Enregistrer'),
            h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-acquittement' }, onclick: () => ouvrirCarte(ouvert) }, 'Annuler'))) : null);
      if (gesteOuvert) setTimeout(() => champPhrase.focus(), 0);
    }
    const nonCompte = !v.compte_dans_taux ? texteNonCompte(v.raison_non_comptee) : null;
    const correction = [corrigeLe(v), texteParOu(v.par_ou)].filter(Boolean).join(' ');
    return h('article', { class: `li-carte${v.compte_dans_taux ? '' : ' li-grise'}`, dataset: { ecart: v.ecart_id, cause: v.cause, ...(enSuspens.has(v.ecart_id) ? { suspens: 'oui' } : {}) } },
      h('div', { class: 'li-carte-tete' },
        h('p', {}, h('strong', {}, v.libelle_champ), ' · facture de ', nom ? h('span', { title: nom }, couperNom(nom, 40)) : manque(v.entite, 'Fournisseur', TEXTES.fournisseur_inconnu), lu ? ` du ${lu}` : ''),
        v.ouvrir?.route ? h('a', { class: 'bouton bouton-secondaire bouton-petit', href: lien(v.ouvrir.route), dataset: { action: 'voir' } }, 'Voir ›') : null),
      h('p', {}, 'L’IA avait lu ', valeur(v.valeur_lue, '– (rien lu)'), ' → corrigé en ', valeur(v.valeur_humaine, '(vide)')),
      h('p', { class: 'aide' }, 'Lue par l’IA le ', lu ?? manque(v.lu_le, 'Date de lecture'), correction ? ` · ${correction}` : '', ' ', h('span', { class: 'li-ref', dataset: { role: 'ref' } }, reference(v.ecart_id))),
      nonCompte ? h('p', {}, h('span', { class: 'li-non-compte', dataset: { role: 'non-compte' } }, nonCompte)) : null,
      h('div', { class: 'li-pourquoi-ligne' }, pourquoi, outils), panneauSemblables, suiviZone);
  }
  const corrigeLe = (v) => { const j = jourMois(v.corrige_le); return j ? `corrigée le ${j}` : null; };

  function dessinerListe() {
    const r = d.liste;
    if (!liste || !r) { remplir(zoneListe); return; }
    const titre = h('h3', { dataset: { role: 'titre-liste' } }, `Les écarts · ${liste.libelleChamp}`, liste.entite_id ? ' · ' : '', liste.entite_id ? h('span', { title: liste.nomEntite }, couperNom(liste.nomEntite, 40)) : '',
      liste.inconnu ? ` · ${TEXTES.tous_fournisseurs_inconnu}` : '');
    if (r.installe === false) { remplir(zoneListe, titre, h('p', { class: 'aide li-non-installe' }, r.message)); return; }
    const c = r.compteurs;
    const vues = estManquant(c)
      ? h('p', { class: 'aide', dataset: { role: 'suivi-non-installe' } }, valeurManquante(c.message, 'Suivi'), ` ${c.message}`)
      : choix([{ code: 'a_regarder', libelle: `À regarder (${c.a_regarder})` }, { code: 'traites', libelle: `Traités (${c.traites})` }], liste.suivi,
        (s) => { liste.suivi = s; ouverts.clear(); relireListe(); }, { role: 'vue-suivi', etiquette: 'Écarts à regarder ou traités' });
    const ecarts = Array.isArray(r.ecarts) ? r.ecarts : [];
    const vide = r.suivi_installe === false ? TEXTES.aucune_correction : liste.suivi === 'traites' ? TEXTES.aucun_traite : TEXTES.rien_a_regarder;
    remplir(zoneListe,
      h('div', { class: 'li-bloc-tete' }, titre, h('button', { type: 'button', class: 'bouton bouton-discret', dataset: { action: 'fermer-liste' }, onclick: () => { liste = null; d.liste = null; remplir(zoneListe); } }, icone('x', { taille: 16 }), 'Fermer')),
      vues,
      ecarts.length ? ecarts.map((v) => carte(v, ecarts)) : h('p', { class: 'aide', dataset: { role: 'liste-vide' } }, vide),
      r.tronquee ? h('p', { class: 'aide', dataset: { role: 'liste-coupee' } }, TEXTES.liste_coupee) : null);
  }

  // ---------------------------------------------------------------- « + Erreur connue »
  async function fournisseursConnus() {
    if (d.fournisseurs) return d.fournisseurs;
    try {
      const t = await appeler('ecarts_lire', { type_lecture: TYPE, vue: 'taux', par: 'entite_champ', pourquoi: 'toutes', ...periodePour(12) });
      const vus = new Map();
      for (const l of t?.taux ?? []) { const n = nomEntite(l.entite); if (n && l.entite?.id) vus.set(l.entite.id, n); }
      d.fournisseurs = [...vus].map(([id, nom]) => ({ id, nom })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
    } catch { d.fournisseurs = []; }
    return d.fournisseurs;
  }
  async function fenetreAjout() {
    const champs = [];
    for (const l of d.taux?.taux ?? []) if (!champs.some((c) => c.champ === l.champ)) champs.push({ champ: l.champ, libelle: l.libelle });
    const fournisseurs = await fournisseursConnus();
    const aujourdhui = jourSaisi(new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }));
    const selChamp = h('select', { dataset: { role: 'champ' } }, champs.map((c) => h('option', { value: c.champ }, c.libelle)));
    const nom = h('input', { type: 'text', maxlength: 200, dataset: { role: 'nom' } });
    const selF = h('select', { dataset: { role: 'fournisseur' } }, h('option', { value: '' }, 'Tous les fournisseurs'), fournisseurs.map((x) => h('option', { value: x.id, title: x.nom }, couperNom(x.nom, 50))));
    const date = h('input', { type: 'text', value: aujourdhui, placeholder: 'jj/mm/aaaa', dataset: { role: 'detectee' } });
    const erreur = h('p', { class: 'li-erreur-champ', dataset: { role: 'erreur-formulaire' }, hidden: true });
    const dire = (t) => { erreur.textContent = t; erreur.hidden = false; return false; };
    const ligneF = (etiquette, champ) => h('label', { class: 'li-champ-form' }, h('span', {}, etiquette), champ);
    const r = await dialogue({
      titre: 'Nouvelle erreur connue',
      contenu: h('div', { class: 'li-form' }, ligneF('Champ', selChamp), ligneF('Nom de l’erreur', nom), ligneF('Fournisseur', selF), ligneF('Détectée le', date), erreur),
      boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: true, style: 'principal', avantFermeture: async () => {
        const libelle = nom.value.trim();
        if (!libelle) return dire('Donne un nom à l’erreur (1 à 200 caractères).');
        const jour = lireJourSaisi(date.value);
        if (jour === undefined) return dire('Date illisible : écris-la jj/mm/aaaa.');
        try {
          await appeler('erreurs_creer', { type_lecture: TYPE, champ: selChamp.value, libelle, ...(selF.value ? { entite_id: selF.value } : {}), ...(jour ? { detectee_le: jour } : {}) });
          return true;
        } catch (e) { return dire(e?.message || 'L’erreur n’a pas pu être enregistrée.'); }
      } }],
    });
    if (r) { toast('Erreur connue enregistrée.'); await relireRegistre(); if (liste) dessinerListe(); }
  }

  // ---------------------------------------------------------------- la fiche d'une erreur (panneau sur le côté)
  function fermerFiche() { fiche = null; panneau.hidden = true; remplir(panneau); }
  /** Les écarts du champ de l'erreur, tous suivis confondus, sur 12 mois : de quoi dire fournisseur, date et valeurs des écarts rattachés. */
  async function lireRattaches(e) {
    try {
      const r = await appeler('ecarts_lire', { type_lecture: TYPE, vue: 'liste', pourquoi: 'toutes', champ: e.champ, suivi: 'tous', ...(e.entite?.id ? { entite_id: e.entite.id } : {}), ...periodePour(12) });
      return { ecarts: new Map((Array.isArray(r?.ecarts) ? r.ecarts : []).map((v) => [v.ecart_id, v])) };
    } catch { return { echec: true, ecarts: new Map() }; }
  }
  async function ouvrirFiche(numero) {
    const g = ++gen.fiche;
    fiche = numero;
    panneau.hidden = false;
    if (!panneau.childElementCount) remplir(panneau, h('p', { class: 'aide' }, 'Lecture…'));
    let r;
    try { r = await appeler('erreurs_lire', { vue: 'fiche', numero }); } catch (e) {
      if (vivant() && fiche === numero) {
        remplir(panneau, h('div', { class: 'li-fiche-tete' }, h('h3', {}, `E${numero}`), boutonFermer()));
        const z = h('div', {});
        panneau.append(z);
        echec(z, e, () => ouvrirFiche(numero));
      }
      return;
    }
    if (!vivant() || fiche !== numero || g !== gen.fiche) return;
    const rattaches = r?.erreur && Array.isArray(r.ecarts) && r.ecarts.length ? await lireRattaches(r.erreur) : { ecarts: new Map() };
    if (!vivant() || fiche !== numero || g !== gen.fiche) return;
    dessinerFiche(r, rattaches);
  }
  const boutonFermer = () => h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Fermer la fiche', dataset: { action: 'fermer-fiche' }, onclick: fermerFiche }, icone('x'));
  function dessinerFiche(r, rattaches = { ecarts: new Map() }) {
    if (r?.installe === false) { remplir(panneau, h('div', { class: 'li-fiche-tete' }, h('h3', {}, 'Erreur connue'), boutonFermer()), h('p', { class: 'aide' }, r.message)); return; }
    const e = r.erreur;
    const zoneForm = h('div', { dataset: { role: 'fiche-formulaire' } });
    const fournisseur = e.entite ? (nomEntite(e.entite) ?? 'fournisseur sans nom') : 'tous fournisseurs';
    const revenue = e.statut?.code === 'reapparue';
    const correction = typeof e.mis_en_ligne_le === 'string' ? jourMois(e.mis_en_ligne_le) : null;
    const etapes = frise(r);
    const numero = e.numero;
    const apres = async (reponse, message) => {
      if (!reponse) return;
      toast(message);
      await Promise.all([relireRegistre(), ouvrirFiche(numero)]);
      if (liste) await relireListe();
    };
    const phraseFacultative = (titre, action, message) => {
      const champ = h('input', { type: 'text', maxlength: 300, dataset: { role: 'phrase' }, 'aria-label': 'Une phrase (facultatif)' });
      const err = h('p', { class: 'li-erreur-champ', dataset: { role: 'erreur-formulaire' }, hidden: true });
      remplir(zoneForm, h('div', { class: 'li-sous-carte' }, h('strong', {}, titre), h('label', {}, 'Une phrase ? (facultatif) ', champ), err,
        h('div', { class: 'li-outils' },
          h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-geste' }, onclick: async () => {
            const t = champ.value.trim();
            try { await apres(await appeler(action, { numero, ...(t ? { description: t } : {}) }), message); } catch (x) { err.textContent = x?.message || 'L’opération n’a pas pu être faite.'; err.hidden = false; }
          } }, 'Enregistrer'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: () => remplir(zoneForm) }, 'Annuler'))));
      setTimeout(() => champ.focus(), 0);
    };
    const formulaireCorrectif = (prerempli) => {
      let sorte = prerempli?.type ?? 'code';
      const sortes = h('div', {});
      const poserSortes = () => remplir(sortes, choix([{ code: 'code', libelle: 'Code' }, { code: 'regle_livre', libelle: 'Règle' }, { code: 'autre', libelle: 'Autre' }], sorte, (s) => { sorte = s; poserSortes(); }, { role: 'sorte', etiquette: 'Sorte' }));
      poserSortes();
      const ref = h('input', { type: 'text', maxlength: 80, value: prerempli?.ref ?? '', dataset: { role: 'reference' } });
      const quoi = h('input', { type: 'text', maxlength: 300, value: prerempli?.description ?? '', dataset: { role: 'description' } });
      const enLigne = h('input', { type: 'text', placeholder: 'jj/mm/aaaa', value: '', dataset: { role: 'en-ligne' } }); // VIDE par défaut, jamais la date du jour
      const err = h('p', { class: 'li-erreur-champ', dataset: { role: 'erreur-formulaire' }, hidden: true });
      const ligneF = (etiquette, champ, apresChamp = null) => h('label', { class: 'li-champ-form' }, h('span', {}, etiquette), champ, apresChamp);
      remplir(zoneForm, h('div', { class: 'li-sous-carte', dataset: { role: 'formulaire-correctif' } }, h('strong', {}, 'Noter un correctif'),
        h('div', { class: 'li-champ-form' }, h('span', {}, 'Sorte'), sortes), ligneF('Référence', ref), ligneF('Ce qui a changé', quoi), ligneF('En ligne le', enLigne, h('span', { class: 'aide' }, ' (vide : à taper)')),
        h('p', { class: 'aide' }, TEXTES.aide_en_ligne), err,
        h('div', { class: 'li-outils' },
          h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-correctif' }, onclick: async () => {
            const jour = lireJourSaisi(enLigne.value);
            const dire = (t) => { err.textContent = t; err.hidden = false; };
            if (jour === undefined) { dire('Date illisible : écris-la jj/mm/aaaa.'); return; }
            if (!quoi.value.trim()) { dire('Dis en une phrase ce qui a changé.'); return; }
            try {
              const rep = await appeler('erreurs_noter_correctif', { numero, correctif_type: sorte, description: quoi.value.trim(), ...(ref.value.trim() ? { correctif_ref: ref.value.trim() } : {}), ...(jour ? { mis_en_ligne_le: jour } : {}) });
              if (rep?.avertissement) toast(rep.avertissement);
              await apres(rep, 'Correctif noté.');
            } catch (x) { dire(x?.message || 'Le correctif n’a pas pu être noté.'); }
          } }, 'Enregistrer'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'annuler-correctif' }, onclick: () => remplir(zoneForm) }, 'Annuler'))));
    };
    const classee = e.statut?.code === 'classee_sans_suite';
    const raisonPec = raisonPasPriseEnCompte(e);
    const bouton = (libelle, action, surClic, raison = null) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action }, disabled: Boolean(raison), title: raison ?? '', onclick: surClic }, libelle);
    const ecarts = Array.isArray(r.ecarts) ? r.ecarts : [];
    const connus = rattaches.ecarts;
    remplir(panneau,
      h('div', { class: 'li-fiche-tete' }, h('h3', {}, `E${numero} · ${e.libelle}`), boutonFermer()),
      h('p', { class: 'aide' }, `Factures · champ ${e.libelle_champ} · `, h('span', { title: fournisseur }, couperNom(fournisseur, 40)), ' · ',
        h('span', { class: `li-statut li-statut-${e.statut?.code}`, dataset: { role: 'statut' } }, texteStatut(e))),
      revenue ? h('p', { class: 'li-bandeau', dataset: { role: 'bandeau-fiche' } }, `Cette erreur est revenue${correction ? ` après sa correction du ${correction}` : ''}`,
        e.prise_en_compte_le ? ` · prise en compte le ${jourMois(e.prise_en_compte_le)}` : '', '.') : null,
      h('ol', { class: 'li-frise', dataset: { role: 'frise' } }, etapes.map((x) => h('li', { dataset: { geste: x.geste } }, h('span', { class: 'li-frise-symbole', 'aria-hidden': 'true' }, x.symbole), ' ', x.texte,
        x.manque ? [' ', valeurManquante(x.manque, 'En ligne le')] : null,
        x.noterDate ? [' ', h('button', { type: 'button', class: 'bouton bouton-discret', dataset: { action: 'noter-date' }, onclick: () => formulaireCorrectif(estManquant(e.correctif) ? null : e.correctif) }, 'Noter la date')] : null))),
      h('div', { class: 'li-outils', dataset: { role: 'gestes-fiche' } },
        bouton('✓ Résolu', 'resolu', () => formulaireCorrectif(null), classee ? 'Cette erreur est ignorée : rouvre-la d’abord.' : null),
        bouton('– Ignoré', 'ignore', () => phraseFacultative('Ignorer cette erreur', 'erreurs_classer_sans_suite', 'Erreur ignorée.'), classee ? 'Déjà ignorée.' : null),
        bouton('◆ Pris en compte', 'pris-en-compte', () => phraseFacultative('Prendre en compte (pas de correctif pour l’instant)', 'erreurs_prendre_en_compte', 'Erreur prise en compte.'), raisonPec),
        peutRouvrir(e) ? bouton('↺ Rouvrir', 'rouvrir', () => phraseFacultative('Rouvrir cette erreur', 'erreurs_rouvrir', 'Erreur rouverte.')) : null),
      raisonPec ? h('p', { class: 'aide', dataset: { role: 'raison-pris-en-compte' } }, `« Pris en compte » : ${raisonPec}`) : null,
      zoneForm,
      h('h4', {}, `Écarts rattachés (${Number(e.nb_cas ?? ecarts.length)})`),
      ecarts.length ? h('ul', { class: 'li-rattaches' }, ecarts.map((c) => {
        const v = connus.get(c.ecart_id);
        const nom = v ? nomEntite(v.entite) : null;
        const jour = typeof c.lu_jour === 'string' ? jourMois(c.lu_jour) : null;
        // Absent de la lecture : « – ⓘ » avec la raison (celle du serveur si l'écart est introuvable).
        const raison = estManquant(c.lu_jour) ? c.lu_jour.message : rattaches.echec ? TEXTES.rattaches_illisibles : TEXTES.ecart_hors_lecture;
        return h('li', { dataset: { ecart: c.ecart_id } },
          v ? [nom ? h('span', { title: nom }, couperNom(nom, 30)) : manque(v.entite, 'Fournisseur', TEXTES.fournisseur_inconnu), ` · ${jour ?? jourMois(v.lu_le) ?? '–'}`,
            ` · lu « ${estManquant(v.valeur_lue) ? '–' : v.valeur_lue ?? ''} » → « ${v.valeur_humaine ?? ''} »`]
            : [jour ? `${jour} · ` : '', valeurManquante(raison, 'Écart rattaché')],
          c.objet_id ? [' · ', h('a', { href: lien(`${ROUTE_FACTURE}/${encodeURIComponent(c.objet_id)}`), dataset: { action: 'voir' } }, 'Voir')] : null,
          ' · ', h('button', { type: 'button', class: 'li-lien', dataset: { action: 'retirer' }, onclick: async () => {
            apres(await geste('erreurs_rattacher', { numero, source_ecart: c.source_ecart, ecart_id: c.ecart_id, retirer: true }), 'Écart retiré.');
          } }, 'Retirer'));
      })) : h('p', { class: 'aide' }, r.message ?? 'Aucun écart rattaché à cette erreur.'),
      r.ecarts_tronques ? h('p', { class: 'aide', dataset: { role: 'cas-coupes' } }, TEXTES.cas_coupes) : null);
  }

  toutLire();
  return racine;
}
