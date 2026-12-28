// Module Échéances (E2) : la fiche d'un salarié (onglet) : résumé (poste, dossier, ce qui manque), puis un bloc par famille de documents.
import { h, icone, remplir, dialogue, toast } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { donnees, messageRefus } from './donnees.js';
import { dateFr } from './logique.js';
import { genreDossier, etatDocument, resumeFamille, partiesResume, initiales } from './salaries-logique.js';
import { chargement, carteErreur, carteAcces, champ, toastAnnuler, direErreur } from './commun.js';
import { fenetreEcheance } from './fenetres.js';
import { salarie as favoriSalarie, lireFavoris } from './favoris.js';

export function rendreFicheSalarie(conteneur, { id, poste: onglet = null }) {
  let vivant = true;
  let numero = 0;
  let salarie = null;
  const page = h('div', { class: 'page page-echeance page-salarie', dataset: { module: 'echeances' } });
  remplir(conteneur, page);

  async function charger() {
    const n = ++numero;
    if (!salarie) remplir(page, chargement());
    let lu;
    try {
      const etat = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (etat !== 'connecte') { remplir(page, carteAcces(etat, () => charger())); return; }
      lu = await donnees.dossierSalarie(id);
    } catch (e) {
      if (vivant && n === numero) remplir(page, carteErreur(e, e?.codeServeur === 'personne_introuvable' ? 'Ce salarié n’existe pas, ou il est archivé.' : 'La fiche de ce salarié n’a pas pu être lue.', charger));
      return;
    }
    if (!vivant || n !== numero) return;
    salarie = lu;
    lireFavoris();
    onglet?.nommer?.(lu.nom);
    dessiner();
  }

  /** Poste et Dossier : une petite fenêtre, le refus sous le champ. */
  async function modifier(cle, titre, max, controler) {
    const entree = h('input', { type: 'text', class: 'champ', maxlength: String(max), value: salarie[cle], 'aria-label': titre, autocomplete: 'off', dataset: { cle } });
    const c = champ(null, entree, { role: 'modification' });
    const r = await dialogue({ titre, classe: 'dialogue-formulaire', contenu: c.element, boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      const v = entree.value.trim();
      const refus = controler?.(v);
      if (refus) { c.dire(refus); return false; }
      try { await donnees.reglerDossier(id, { [cle]: v }); } catch (e) { c.dire(messageRefus(e)); return false; }
      return true;
    } }] });
    if (r === 'ok' && vivant) await charger();
  }
  const controlerDossier = (v) => (genreDossier(v) === null ? 'Donne un chemin d’ordinateur (C:\\…) ou une adresse web qui commence par https.' : null);

  async function ajouter(documentId = null) {
    const neuf = await fenetreEcheance({ prerempli: { documentId, cible: { id, nom: salarie.nom, sorte: 'salarie' } } });
    if (neuf && vivant) await charger();
  }
  async function pasConcerne(d) {
    try { await donnees.nonConcerne(d.id, id); } catch (e) { direErreur(e); return; }
    toastAnnuler('Pas concerné', () => donnees.remettreConcerne(d.id, id), () => { if (vivant) void charger(); });
    if (vivant) await charger();
  }
  async function remettre(d) {
    try { await donnees.remettreConcerne(d.id, id); } catch (e) { direErreur(e); return; }
    if (vivant) await charger();
  }

  const crayon = (cle, libelle, action) => h('button', { type: 'button', class: 'af-crayon af-stylo', 'aria-label': `Modifier : ${libelle}`, title: 'Modifier', dataset: { action: `modifier-${cle}` }, onclick: action }, icone('pencil', { taille: 14 }));
  const avecCrayon = (valeur, outil) => (outil ? h('span', { class: 'af-valeur-stylo' }, h('span', {}, valeur), outil) : valeur);
  const lienOr = (action, icon, texte, surClic) => h('button', { type: 'button', occupe: false, class: 'ech-lien ech-lien-or', dataset: { action }, onclick: surClic }, icon ? icone(icon, { taille: 14 }) : null, texte);
  const rien = (t) => h('span', { class: 'aide' }, t);

  function valeurDossier() {
    const d = salarie.dossier;
    const genre = genreDossier(d);
    if (genre === '') return rien('Aucun');
    if (genre === null) return h('span', { class: 'ech-dossier' }, d); // ni chemin ni https : montré tel quel, sans lien
    if (genre === 'lien') return h('a', { href: d, target: '_blank', rel: 'noopener noreferrer', class: 'ech-dossier' }, d);
    return h('span', { class: 'ech-dossier-chemin' }, h('span', { class: 'ech-dossier' }, d), lienOr('copier-chemin', 'copy', 'Copier le chemin', async () => {
      try { await navigator.clipboard.writeText(d); toast('Chemin copié.'); } catch { toast('La copie n’a pas marché : sélectionne le chemin et copie-le.', { type: 'erreur' }); }
    }));
  }

  function ligneDocument(d, lecteur) {
    const etat = etatDocument(d);
    const f = d.fiche;
    let date;
    if (etat === 'fiche') {
      date = f.a_traiter ? h('span', { class: `ech-pastille ech-${f.etat === 'expire' ? 'expire' : 'bientot'}`, dataset: { role: 'a-renouveler' } }, `${f.etat === 'expire' ? '⚠ ' : ''}${dateFr(f.date_fin)}`)
        : f.sans_fin ? rien('Sans fin') : dateFr(f.date_fin);
    } else date = etat === 'manque' ? h('span', { class: 'ech-pastille ech-manque' }, 'Manque') : rien(etat === 'pas-concerne' ? 'Pas concerné' : 'Aucune');
    let gestes = null;
    if (etat === 'fiche') gestes = h('a', { href: lien(`echeances/fiche/${f.id}`), class: 'ech-lien-or', dataset: { action: 'voir' } }, 'Voir');
    else if (!lecteur) {
      gestes = etat === 'pas-concerne' ? lienOr('remettre-concerne', null, 'Remettre', () => remettre(d))
        : h('span', { class: 'ech-depart-gestes' }, lienOr('ajouter-document', 'plus', 'Ajouter', () => ajouter(d.id)), lienOr('pas-concerne', null, 'Pas concerné', () => pasConcerne(d)));
    }
    return h('tr', { class: etat === 'pas-concerne' ? 'ech-eteint' : '', dataset: { document: d.id, etat } }, h('td', {}, d.nom), h('td', {}, date), h('td', {}, gestes));
  }

  function blocFamille(f, lecteur) {
    const b = creerBlocRepliable({ ecran: 'fiche-salarie', cle: f.id, titre: `${f.nom} (${f.documents.length})`, ouvertParDefaut: resumeFamille(f) !== 'à jour', role: 'famille-salarie', classe: 'ff-bloc' });
    const parties = partiesResume(f).flatMap((p, i) => [i ? ' · ' : '', p.manque ? h('span', { class: 'ech-texte-manque' }, p.texte) : p.texte]);
    b.mettre({ resume: parties.length ? parties : resumeFamille(f), corps: h('table', { class: 'tableau tableau-famille-salarie' },
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'ech-th' }, 'Document')), h('th', {}, h('span', { class: 'ech-th' }, 'Date de fin')), h('th', {}, h('span', { class: 'sr-only' }, 'Geste')))),
      h('tbody', {}, f.documents.map((d) => ligneDocument(d, lecteur)))) });
    return b.element;
  }

  function dessiner() {
    const lecteur = compteLecteur();
    const manque = salarie.familles.flatMap((f) => f.documents).filter((d) => etatDocument(d) === 'manque').length;
    const aRenouveler = salarie.familles.flatMap((f) => f.documents).filter((d) => d.fiche?.a_traiter);
    const renouveler = aRenouveler.length;
    const expire = aRenouveler.some((d) => d.fiche.etat === 'expire'); // un seul expiré suffit : la pastille du résumé est rouge
    const documents = (n) => `${n} document${n > 1 ? 's' : ''}`;
    const lignes = [
      { cle: 'poste', libelle: 'Poste', valeur: avecCrayon(salarie.poste || rien('Aucun'), lecteur ? null : crayon('poste', 'Poste', () => modifier('poste', 'Poste', 80))) },
      { cle: 'dossier', libelle: 'Dossier', valeur: avecCrayon(valeurDossier(), lecteur ? null : crayon('dossier', 'Dossier', () => modifier('dossier', 'Dossier', 500, controlerDossier))) },
      { cle: 'manque', libelle: 'Il manque', valeur: manque ? h('span', { class: 'ech-pastille ech-manque' }, documents(manque)) : 'Rien' },
      { cle: 'renouveler', libelle: 'À renouveler', valeur: renouveler ? h('span', { class: `ech-pastille ech-${expire ? 'expire' : 'bientot'}` }, documents(renouveler)) : 'Rien' },
    ];
    const entete = () => h('header', { class: 'ff-tete' }, h('span', { class: 'ech-fiche-icone ech-initiales', 'aria-hidden': 'true' }, initiales(salarie.nom)),
      h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, salarie.nom), h('p', { class: 'aide' }, 'Fiche salarié')),
      h('span', { class: 'ech-tete-etoile' }, favoriSalarie.etoile({ id, nom: salarie.nom })));
    const gabarit = creerFiche({ lignes, note: '', disposition: {
      ecran: 'fiche-salarie', uneColonne: true, ouverts: true, entete, bandeau: null, groupes: [{ cle: 'resume', titre: 'Résumé', lignes: lignes.map((l) => l.cle) }],
      haut: [], gauche: [], bas: salarie.familles.length ? salarie.familles.map((f) => blocFamille(f, lecteur)) : [h('p', { class: 'aide' }, 'Aucun document attendu pour ce salarié.')],
    } });
    if (!lecteur) gabarit.element.querySelector('[data-bloc="resume"] [data-role="bloc-corps"]').append(h('div', { class: 'ech-actions' }, lienOr('echeance-salarie', 'plus', 'Échéance', () => ajouter())));
    remplir(page, gabarit.element);
  }

  void charger();
  return () => { vivant = false; };
}
