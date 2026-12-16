// Réglages de l'espace > « Lecture IA » > onglet « Règles de lecture » (PR R-D, 16/12/2026) : les règles de lecture propres à chaque fournisseur, en LECTURE SEULE.
// Version simple voulue par le propriétaire (16/12/2026) : les règles sont écrites dans le code (functions/src/base/lecture-factures/fournisseurs/, champ `regles`) ;
// scripts/fabriquer-regles-lecture.js en fait js/os/regles-lecture-donnees.js, que cet onglet charge (import(), aucun appel réseau à part). Ni porte de la base, ni outil d'assistant, ni écriture : rien ne se modifie ici
// (une nouvelle règle s'écrit par un codeur, avec ses tests). Chargé à l'ouverture de l'onglet (import()), jamais avec la page Réglages. Ordinateur seulement.
// Aucun prénom ; le vrai nom du fournisseur, coupé « … », complet au survol ; « – ⓘ » quand une donnée manque.
import { h, icone, remplir, valeurManquante } from './ui.js';
import { couperNom } from './lecture-ia-logique.js';

export const FICHIER_REGLES = './regles-lecture-donnees.js';

export const TEXTES_REGLES = Object.freeze({
  titre: 'Règles de lecture',
  intro: 'Ces règles sont écrites dans le code par un codeur, avec leurs tests. On ne les modifie pas ici.',
  memoire: 'Les autres noms du client et les articles déjà reliés ne sont pas des règles : ils se voient là où ils servent.',
  vide: 'Aucune règle de lecture écrite pour l’instant : la lecture est la même pour tous les fournisseurs.',
  echec: 'Les règles de lecture n’ont pas pu être lues.',
  date_inconnue: 'Date d’entrée dans le code non retrouvée dans l’historique.',
  sans_consigne: 'Aucune consigne propre à ce fournisseur : l’IA lit ses factures comme celles de tout le monde.',
  sans_reconnaissance: 'Aucun moyen de reconnaître ce fournisseur n’est écrit dans le code.',
  oui_code: '✓ oui',
  non_code: '– non (l’IA lit, avec la consigne ci-dessous)',
});

/** « 2026-12-07 » → « 07/12/2026 » ; autre chose → null. */
export function dateLisible(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** « 2 lignes », « 1 ligne ». */
export const nombreLignes = (n) => `${n} ligne${n > 1 ? 's' : ''}`;

/** Le contenu du fichier fabriqué → la liste des fournisseurs (une forme inattendue est une erreur : l'écran le dit, jamais une liste vide trompeuse). */
export function fournisseursDuFichier(donnees) {
  if (!donnees || !Array.isArray(donnees.fournisseurs)) throw new Error('regles-lecture-donnees.js : forme inattendue');
  return donnees.fournisseurs;
}

let relectures = 0;
/** Charge le fichier fabriqué. Une relecture (« Réessayer », « Actualiser ») demande une adresse neuve : un chargement raté n'est jamais resservi. */
export async function lireReglesLecture() {
  const n = relectures++;
  const m = await import(n ? `${FICHIER_REGLES}?relu=${n}` : FICHIER_REGLES);
  return fournisseursDuFichier(m.default);
}

/** « depuis le jj/mm/aaaa », ou « depuis le – ⓘ » quand la date n'a pas été retrouvée. */
function depuis(iso, nom) {
  const d = dateLisible(iso);
  return d ? h('span', { dataset: { role: 'depuis' } }, d) : valeurManquante(TEXTES_REGLES.date_inconnue, nom);
}

/** La carte d'un fournisseur. */
export function carteFournisseur(f) {
  const nom = String(f.nom ?? '');
  const regles = Array.isArray(f.regles) ? f.regles : [];
  const consigne = Array.isArray(f.consigne_ia) ? f.consigne_ia : [];
  const reconnu = Array.isArray(f.reconnu_par) ? f.reconnu_par : [];
  return h('article', { class: 'li-carte lr-carte', dataset: { role: 'carte-fournisseur', fournisseur: f.id ?? '' } },
    h('div', { class: 'li-carte-tete' },
      h('h3', { class: 'lr-nom' }, h('span', { title: nom, dataset: { role: 'nom-fournisseur' } }, couperNom(nom, 40))),
      h('span', { class: 'aide lr-depuis', dataset: { role: 'depuis-fournisseur' } }, 'depuis le ', depuis(f.depuis, `Depuis le (${nom})`))),
    h('p', { dataset: { role: 'reconnu-par' } }, h('span', { class: 'li-etiquette' }, 'Reconnu par : '),
      reconnu.length ? reconnu.join(' · ') : valeurManquante(TEXTES_REGLES.sans_reconnaissance, 'Reconnu par')),
    h('p', { dataset: { role: 'lecture-par-code', valeur: f.lecture_par_code ? 'oui' : 'non' } }, h('span', { class: 'li-etiquette' }, 'Lecture par le code, sans IA : '),
      f.lecture_par_code ? TEXTES_REGLES.oui_code : TEXTES_REGLES.non_code),
    h('table', { class: 'li-tableau lr-tableau', dataset: { role: 'tableau-regles' } },
      h('thead', {}, h('tr', {}, h('th', { class: 'lr-col-regle' }, 'Règle'), h('th', {}, 'Ce qu’elle fait'), h('th', { class: 'lr-col-date' }, 'Depuis le'))),
      h('tbody', {}, regles.map((r) => h('tr', { dataset: { regle: r.code ?? '' } },
        h('td', { class: 'lr-col-regle' }, r.nom || r.code || ''),
        h('td', {}, r.quoi ?? ''),
        h('td', { class: 'lr-col-date' }, depuis(r.depuis, `Depuis le (${r.nom || r.code || ''})`)))))),
    consigne.length
      ? h('details', { class: 'lr-consigne', dataset: { role: 'consigne-ia' } },
        h('summary', {}, `Consigne donnée à l’IA (${nombreLignes(consigne.length)})`),
        h('ul', {}, consigne.map((l) => h('li', {}, l))))
      : h('p', { dataset: { role: 'consigne-ia' } }, h('span', { class: 'li-etiquette' }, 'Consigne donnée à l’IA : '), valeurManquante(TEXTES_REGLES.sans_consigne, 'Consigne donnée à l’IA')));
}

/**
 * Le contenu de l'onglet (sous la barre d'onglets). `lire` : la lecture du fichier (remplaçable en test). `vivant()` : faux quand on a quitté la page.
 */
export function ongletRegles({ lire = lireReglesLecture, vivant = () => true } = {}) {
  const zone = h('div', { class: 'lr-liste', dataset: { role: 'regles-lecture' } });
  let gen = 0;
  const boutonActualiser = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'actualiser' }, onclick: () => charger() }, icone('refresh-cw', { taille: 16 }), 'Actualiser');
  async function charger() {
    const g = ++gen;
    remplir(zone, h('p', { class: 'aide' }, 'Lecture…'));
    let fournisseurs;
    try {
      fournisseurs = await lire();
    } catch (e) {
      console.warn('Règles de lecture : lecture impossible', e?.message);
      if (vivant() && g === gen) {
        remplir(zone, h('div', { class: 'li-echec', dataset: { role: 'lecture-echec' } }, h('p', {}, TEXTES_REGLES.echec),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, 'Réessayer')));
      }
      return;
    }
    if (!vivant() || g !== gen) return;
    const tries = [...fournisseurs].sort((a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr', { sensitivity: 'base' }));
    remplir(zone, tries.length ? tries.map(carteFournisseur) : h('p', { class: 'aide', dataset: { role: 'regles-vide' } }, TEXTES_REGLES.vide));
  }
  charger();
  return h('div', { class: 'lr-onglet' },
    h('div', { class: 'li-tete' }, h('h2', {}, icone('book-open', { taille: 18 }), TEXTES_REGLES.titre), boutonActualiser),
    h('p', { class: 'aide lr-intro', dataset: { role: 'intro' } }, TEXTES_REGLES.intro),
    h('p', { class: 'aide lr-intro', dataset: { role: 'memoire' } }, TEXTES_REGLES.memoire),
    zone);
}
