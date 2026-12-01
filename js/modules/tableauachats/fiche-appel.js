// Module Achats « Tableau de bord 2 » : la fiche « Préparer l'appel » à IMPRIMER (négociation des hausses, partie 1, PR B2, 01/12/2026, dessin v2 diapo 5 validé par Jérôme).
// Route tableauachats/appel/<fournisseur_id> (un nouvel onglet depuis le bouton « Préparer l'appel » de la fiche du fournisseur). Une page pour le fournisseur au téléphone : ses agences (avec « téléphone
// inconnu » tant que la base n'a aucun numéro), les articles à négocier (dernier prix daté, prix moyen sur N mois, « moins cher ailleurs » écrit avec une lettre, quantités sur un an, surcoût en deux montants),
// la légende des AUTRES fournisseurs, une case « Résultat » à remplir au stylo (deux choix : un prix obtenu, ou refusé), ce qui est déjà négocié chez lui et des lignes pour les notes.
// AUCUN calcul ici : les chiffres viennent de la base (achatscommun/negociation-fournisseur-donnees.js), les mots de achatscommun/negociation-fournisseur.js. Lecture seule : aucune écriture.
// Impression : la feuille de style commune (achatscommun.css, @media print) cache le menu et la barre du haut et passe la page en noir sur blanc.
import { h, vider } from '../../os/ui.js';
import { feuilleCommune } from '../achatscommun/fenetre-iban.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { lireFicheAppel } from '../achatscommun/negociation-fournisseur-donnees.js';
import { TEXTES, modeleAppel, enteteMoyen } from '../achatscommun/negociation-fournisseur.js';
import { celluleRaison, legendeCadre } from '../achatscommun/negociation-fournisseur-vue.js';

const sous = (t) => (t ? h('span', { class: 'nf-sous' }, t) : null);

function ligneAppel(r) {
  const mc = r.moinsCher;
  const moyenIdentique = mc.dernier.texte === mc.moyen.texte && !mc.dernier.raison;
  const montant = (cle, libelle) => {
    const m = r.surcout[cle];
    return h('div', { class: `nf-an nf-an-${cle}`, dataset: { role: `appel-surcout-${cle}` } }, m.montant ? h('span', { class: 'nf-chiffre' }, m.montant) : celluleRaison(m.raison, 'surcout-raison'), sous(libelle));
  };
  const reference = r.reference ? `réf. ${r.reference}` : 'sans référence';
  return [
    h('tr', { class: 'nf-appel-article', dataset: { role: 'appel-ligne', decision: r.id } },
      h('th', { scope: 'row', class: 'nf-article' }, h('span', { class: 'nf-nom' }, r.nom), sous(`${reference}${r.unite ? ` · prix par ${r.unite}` : ''}`)),
      h('td', { class: 'nf-droite', dataset: { role: 'appel-dernier-prix' } }, r.dernier.prix ?? h('span', { class: 'nf-raison' }, 'prix inconnu'), sous(r.dernier.quand)),
      h('td', { class: 'nf-droite', dataset: { role: 'appel-prix-moyen' } }, r.moyen.prix ?? h('span', { class: 'nf-raison' }, r.moyen.manque)),
      h('td', { class: 'nf-droite', dataset: { role: 'appel-moins-cher' } }, mc.dernier.raison ? celluleRaison(mc.dernier.texte, 'moins-cher-raison') : mc.dernier.texte, moyenIdentique ? null : sous(`moyen : ${mc.moyen.texte}`)),
      h('td', { class: 'nf-droite', dataset: { role: 'appel-quantite' } }, r.quantiteAn ?? h('span', { class: 'nf-raison' }, 'quantité inconnue')),
      h('td', { class: 'nf-droite' }, montant('dernier', 'dernier prix'), montant('moyen', 'prix moyen'))),
    h('tr', { class: 'nf-appel-resultat', dataset: { role: 'appel-resultat' } },
      h('td', { colSpan: 6 }, 'Résultat : prix obtenu ', h('span', { class: 'nf-trait', 'aria-hidden': 'true' }), ' € ', h('span', { class: 'nf-case', 'aria-hidden': 'true' }), ' Refusé')),
  ];
}

function contenu(m, mois) {
  const agences = m.agences === null ? h('p', { class: 'nf-raison', dataset: { role: 'appel-agences-manque' } }, 'Les agences n’ont pas pu être lues.')
    : m.agences.length === 0 ? h('p', { class: 'nf-raison', dataset: { role: 'appel-agences-manque' } }, 'Aucune agence enregistrée pour ce fournisseur.')
      : h('ul', { class: 'nf-agences', dataset: { role: 'appel-agences' } }, m.agences.map((a) => h('li', {}, h('span', { 'aria-hidden': 'true' }, '☎ '), h('strong', {}, a.libelle), ' : ', a.telephone)));
  return [
    h('header', { class: 'nf-appel-tete' },
      h('div', {}, h('h1', { dataset: { role: 'appel-titre' } }, `${TEXTES.titreAppel} · ${m.nom}`), h('p', { class: 'aide' }, m.siren ? `SIREN ${m.siren}` : 'SIREN inconnu')),
      h('p', { class: 'aide nf-imprime', dataset: { role: 'appel-date' } }, `Imprimé le ${m.imprimeLe}`)),
    agences,
    m.nbANegocier === 0
      ? h('p', { class: 'nf-vide', dataset: { role: 'appel-vide' } }, TEXTES.videAppel)
      : [
        h('p', { class: 'nf-appel-resume', dataset: { role: 'appel-resume' } }, m.resume, h('span', { class: 'aide' }, ' (prix hors taxes)')),
        legendeCadre(m.legendeAutres, { titre: m.lettresFiables ? `Les autres fournisseurs possibles, classés par dépense sur ${mois} mois :` : 'Les autres fournisseurs possibles, classés par ordre alphabétique :', fiables: m.lettresFiables, mois, role: 'appel-legende' }),
        h('div', { class: 'cs-defile' }, h('table', { class: 'nf-table nf-table-appel', dataset: { role: 'appel-table' } },
          h('thead', {}, h('tr', {},
            h('th', { scope: 'col' }, 'Article'), h('th', { scope: 'col', class: 'nf-droite' }, 'Dernier prix'), h('th', { scope: 'col', class: 'nf-droite' }, enteteMoyen(m.mois)),
            h('th', { scope: 'col', class: 'nf-droite' }, 'Moins cher ailleurs'), h('th', { scope: 'col', class: 'nf-droite' }, 'Quantités sur un an'), h('th', { scope: 'col', class: 'nf-droite' }, 'Surcoût sur un an'))),
          h('tbody', {}, m.aNegocier.flatMap(ligneAppel)))),
        h('p', { class: 'aide', dataset: { role: 'appel-calculs' } }, m.phraseCalculs),
      ],
    m.dejaNegocie ? h('p', { class: 'nf-deja', dataset: { role: 'appel-deja-negocie' } }, h('strong', {}, 'Déjà négocié chez ce fournisseur : '), m.dejaNegocie.lignes.join(' ; '),
      m.dejaNegocie.economies ? ` · économies ${m.dejaNegocie.economies}.` : '.') : null,
    h('div', { class: 'nf-notes', dataset: { role: 'appel-notes' } }, h('p', {}, TEXTES.notesAppel), h('div', { class: 'nf-ligne-note' }), h('div', { class: 'nf-ligne-note' })),
    h('p', { class: 'aide', dataset: { role: 'appel-apres' } }, TEXTES.apresAppel),
  ];
}

/**
 * Monte la fiche d'appel dans `conteneur`. `lire(fournisseurId)` : lireFicheAppel (remplaçable par les tests). Rend la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée).
 * Quatre cas : lecture, erreur (« Réessayer »), fournisseur sans article à négocier (phrase), fiche complète.
 */
export function rendreFicheAppel(conteneur, fournisseurId, { lire = lireFicheAppel, maintenant = () => new Date() } = {}) {
  feuilleCommune();
  let vivant = true;
  let numero = 0;
  const zone = h('div', { class: 'nf-appel-corps', dataset: { role: 'appel-zone' } });
  const barre = h('div', { class: 'nf-appel-barre', dataset: { role: 'appel-barre' } },
    h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'imprimer-appel' }, onclick: () => globalThis.print?.() }, TEXTES.imprimer),
    h('span', { class: 'aide' }, 'La fiche s’imprime en noir sur blanc, sans le menu.'));
  vider(conteneur);
  conteneur.append(h('div', { class: 'page nf-appel', dataset: { module: 'achats', role: 'fiche-appel' } }, barre, zone));
  async function charger() {
    const mien = ++numero;
    zone.replaceChildren(h('p', { class: 'nf-lecture', role: 'status', dataset: { role: 'appel-lecture' } }, 'Préparation de la fiche…'));
    let r = null;
    try { r = await lire(fournisseurId); } catch (e) { console.warn('Fiche d’appel : lecture impossible', e?.code ?? e?.message); }
    if (!vivant || mien !== numero) return;
    if (!r) {
      zone.replaceChildren(h('p', { class: 'cs-erreur', role: 'status', dataset: { role: 'appel-erreur' } }, TEXTES.erreurAppel, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-appel' }, onclick: () => { void charger(); } }, TEXTES.reessayer)));
      return;
    }
    try {
      const m = modeleAppel({ fournisseurId, lignes: r.lignes, totaux: r.totaux, calculs: r.calculs, fournisseurDe: r.fournisseurDe ?? null, lettres: r.lettres, lettresFiables: r.lettresFiables, fournisseur: r.fournisseur, agences: r.agences, maintenant: maintenant() });
      m.agences = r.agences === null ? null : m.agences;
      zone.replaceChildren(...contenu(m, r.mois ?? periodeAchats()).flat().filter(Boolean));
    } catch (e) { // filet (relecture Fable de la PR 899, mineur 12) : jamais une feuille à moitié dessinée
      console.warn('Fiche d’appel : dessin impossible', e?.message);
      zone.replaceChildren(h('p', { class: 'cs-erreur', role: 'status', dataset: { role: 'appel-erreur' } }, TEXTES.indisponible, ' ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-appel' }, onclick: () => { void charger(); } }, TEXTES.reessayer)));
    }
  }
  void charger();
  return () => { vivant = false; numero += 1; };
}
