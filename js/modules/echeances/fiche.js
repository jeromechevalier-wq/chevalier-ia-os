// Module Échéances : la fiche d'une échéance (onglet). Résumé, détails, fichiers, historique ; une fiche remplacée se lit sans gestes.
import { h, icone, remplir, dialogue, confirmer, toast } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { creerZonePdf } from '../achatscommun/pdf-lecteur.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { donnees, messageRefus } from './donnees.js';
import { dateFr, lireDateFr, rappelTexte, nomConcerne, fichiersTexte } from './logique.js';
import { pastille, chargement, carteErreur, carteAcces, champ, toastAnnuler, direErreur } from './commun.js';
import { fenetreEcheance, champDate, choixRappel, envoyerFichiers } from './fenetres.js';
import { octetsDeBase64 } from './fichiers.js';
import { ligneEcheance, lireFavoris } from './favoris.js';

export function rendreFiche(conteneur, { id, poste = null }) {
  let vivant = true;
  let numero = 0;
  let zonePdf = null;
  let adressePdf = null; // l'adresse temporaire du PDF ouvert
  let fiche = null;
  let sante = false;
  const page = h('div', { class: 'page page-echeance', dataset: { module: 'echeances' } });
  remplir(conteneur, page);

  async function charger() {
    const n = ++numero;
    if (!fiche) remplir(page, chargement());
    let lue; let catalogue = null;
    try {
      const etat = (await verifierAcces()).etat;
      if (!vivant || n !== numero) return;
      if (etat !== 'connecte') { remplir(page, carteAcces(etat, () => charger())); return; }
      [lue, catalogue] = await Promise.all([donnees.fiche(id), donnees.catalogue().catch(() => null)]);
    } catch (e) {
      if (vivant && n === numero) remplir(page, carteErreur(e, e?.codeServeur === 'fiche_introuvable' ? 'Cette échéance n’existe pas.' : 'Cette échéance n’a pas pu être lue.', charger));
      return;
    }
    if (!vivant || n !== numero) return;
    fiche = lue;
    lireFavoris();
    const famille = catalogue?.familles.find((f) => f.id === lue.famille.id);
    sante = !famille || Boolean(famille.sans_note); // catalogue illisible : on ne sait pas si c'est de la santé, la note est cachée
    poste?.nommer?.(lue.document.nom);
    dessiner();
  }

  const geste = async (travail) => { try { await travail(); } catch (e) { direErreur(e); } if (vivant) await charger(); };

  /** Modifier un champ : une petite fenêtre, le refus sous le champ. */
  async function modifier(titre, contenu, lireChamps) {
    const c = champ(null, contenu, { role: 'modification' });
    const r = await dialogue({ titre, classe: 'dialogue-formulaire', contenu: c.element, boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      const champs = lireChamps(c);
      if (!champs) return false;
      try { await donnees.modifier(fiche.id, champs); } catch (e) { c.dire(messageRefus(e)); return false; }
      return true;
    } }] });
    if (r === 'ok' && vivant) await charger();
  }
  function modifierDate() {
    const date = champDate(fiche.date_fin ?? '');
    const sans = h('input', { type: 'checkbox', checked: fiche.sans_fin, onchange: () => { date.disabled = sans.checked; } });
    date.disabled = fiche.sans_fin;
    void modifier('Date de fin', h('div', { class: 'pile' }, date, h('label', { class: 'case' }, sans, 'Sans date de fin')), (c) => {
      const d = lireDateFr(date.value);
      if (!sans.checked && !d) { c.dire(d === null ? 'Cette date n’est pas valide (jj/mm/aaaa).' : 'Donne une date de fin, ou coche « sans fin ».'); return null; }
      return { date_fin: sans.checked ? null : d, sans_fin: sans.checked };
    });
  }
  function modifierRappel() {
    const s = choixRappel(fiche.rappel_jours, 'Choisir…');
    void modifier('Rappel', s, () => (s.value === '' ? null : { rappel_jours: Number(s.value) }));
  }
  function modifierNote() {
    const t = h('textarea', { class: 'champ', maxlength: '300', rows: '3', 'aria-label': 'Note' }, fiche.note ?? '');
    void modifier('Note', t, () => ({ note: t.value.trim() || null }));
  }

  /** Ferme le lecteur et rend l'adresse temporaire du PDF (aussi quand l'écran est quitté). */
  function libererPdf() {
    zonePdf?.arreter();
    zonePdf = null;
    if (adressePdf) URL.revokeObjectURL(adressePdf);
    adressePdf = null;
  }

  async function ouvrirPdf(f) {
    let url = null;
    try {
      const r = await donnees.lireFichier(f.id);
      if (!vivant) return;
      libererPdf();
      url = adressePdf = URL.createObjectURL(new Blob([octetsDeBase64(r.contenu)], { type: 'application/pdf' }));
    } catch (e) { direErreur(e); return; }
    zonePdf = creerZonePdf({ chemin: f.id, lienPdf: async () => url, nom: { zone: 'Document en PDF', page: 'du document' }, pageEntiere: true });
    await dialogue({ titre: f.nom, classe: 'dialogue-formulaire dialogue-pdf-echeance', contenu: zonePdf.element, boutons: [{ libelle: 'Fermer', valeur: null }] });
    if (adressePdf === url) libererPdf();
  }

  async function retirer() {
    if (!(await confirmer('Retirer cette échéance ?', 'Elle sort des listes ; rien n’est supprimé.', { libelleOk: 'Retirer' }))) return;
    try { await donnees.retirer(fiche.id); } catch (e) { direErreur(e); return; }
    toastAnnuler('Retirée', () => donnees.remettre(fiche.id), () => { if (vivant) void charger(); });
    if (vivant) await charger();
  }

  const crayon = (libelle, action) => h('button', { type: 'button', class: 'af-crayon af-stylo', 'aria-label': `Modifier : ${libelle}`, title: 'Modifier', dataset: { action: `modifier-${libelle.toLowerCase().replace(/\s+/g, '-')}` }, onclick: action }, icone('pencil', { taille: 14 }));
  const avecCrayon = (valeur, outil) => (outil ? h('span', { class: 'af-valeur-stylo' }, h('span', {}, valeur), outil) : valeur);
  const lienOr = (action, icon, texte, surClic) => h('button', { type: 'button', occupe: false, class: 'ech-lien ech-lien-or', dataset: { action }, onclick: surClic }, icon ? icone(icon, { taille: 14 }) : null, texte);
  function bloc(cle, titre, corps) {
    const b = creerBlocRepliable({ ecran: 'fiche-echeance', cle, titre, ouvertParDefaut: true, role: `fiche-bloc-${cle}`, classe: 'ff-bloc' });
    b.mettre({ corps });
    return b.element;
  }
  const entetesSimples = (textes) => h('thead', {}, h('tr', {}, textes.map((t) => h('th', {}, t ? h('span', { class: 'ech-th' }, t) : h('span', { class: 'sr-only' }, 'Retirer')))));

  function dessiner() {
    const lecteur = compteLecteur();
    const retiree = fiche.etat === 'retiree';
    const remplacee = fiche.etat === 'remplacee';
    const agir = !lecteur && !retiree && !remplacee;
    const presents = fiche.fichiers.filter((f) => !f.retire);
    const ajoutFichier = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true',
      onchange: async (e) => { const choisis = [...e.target.files]; e.target.value = ''; await envoyerFichiers(fiche.id, choisis); if (vivant) await charger(); } });

    const lignes = [
      { cle: 'date_fin', libelle: 'Date de fin', valeur: avecCrayon(fiche.sans_fin ? 'Sans fin' : dateFr(fiche.date_fin), agir ? crayon('Date de fin', modifierDate) : null) },
      { cle: 'afaire', libelle: 'À faire', valeur: pastille(fiche) },
      { cle: 'rappel', libelle: 'Rappel', valeur: avecCrayon(rappelTexte(fiche.rappel_jours), agir ? crayon('Rappel', modifierRappel) : null) },
      ...(sante ? [] : [{ cle: 'note', libelle: 'Note', valeur: avecCrayon(fiche.note || 'Aucune', agir ? crayon('Note', modifierNote) : null) }]),
      { cle: 'famille', libelle: 'Famille', valeur: fiche.famille.nom, cadenas: 'La famille vient du document de l’échéance.' },
      { cle: 'concerne', libelle: 'Concerne', valeur: nomConcerne(fiche.concerne), cadenas: 'Ce que concerne une échéance ne change pas : retire-la et ajoutes-en une autre.' },
    ];
    const details = ['famille', 'concerne'];
    const entete = () => h('header', { class: 'ff-tete' }, h('span', { class: 'ech-fiche-icone', 'aria-hidden': 'true' }, icone('file-text', { taille: 24 })),
      h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, fiche.document.nom), h('p', { class: 'aide' }, `Fiche échéance · ${nomConcerne(fiche.concerne)}`),
        fiche.test ? h('p', { class: 'af-etiquettes' }, etiquetteTest()) : null),
      h('span', { class: 'ech-tete-etoile' }, ligneEcheance.etoile(fiche)));

    const fichiers = bloc('fichiers', `Fichiers (${presents.length})`, [
      presents.length ? h('table', { class: 'tableau' }, entetesSimples(['Fichier', 'Ajouté le', '']),
        h('tbody', {}, presents.map((f) => h('tr', { dataset: { fichier: f.id } },
          h('td', {}, h('button', { type: 'button', occupe: false, class: 'ech-lien', dataset: { action: 'ouvrir-fichier' }, onclick: () => ouvrirPdf(f) }, f.nom)),
          h('td', {}, dateFr(f.ajoute_le)),
          h('td', {}, agir ? h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Retirer le fichier ${f.nom}`, dataset: { action: 'retirer-fichier' }, onclick: async () => {
            try { await donnees.retirerFichier(f.id); } catch (e) { direErreur(e); return; }
            toastAnnuler('Retiré', () => donnees.remettreFichier(f.id), () => { if (vivant) void charger(); });
            if (vivant) await charger();
          } }, icone('x', { taille: 14 })) : null))))) : h('p', { class: 'aide' }, 'Aucun fichier.'),
      agir ? h('p', {}, lienOr('ajouter-fichier', 'plus', 'Ajouter', () => ajoutFichier.click()), ajoutFichier) : null,
      agir && sante ? h('p', { class: 'aide' }, 'Ne dépose jamais un document médical : seulement l’attestation remise à l’employeur.') : null]);

    const historique = bloc('historique', `Historique (${fiche.historique.length})`, fiche.historique.length
      ? h('table', { class: 'tableau' }, entetesSimples(['Date de fin', 'Fichiers', 'Remplacé le']),
        h('tbody', {}, fiche.historique.map((x) => h('tr', { class: 'ligne-ouvrable', onclick: () => naviguer(`echeances/fiche/${x.id}`) },
          h('td', {}, h('a', { href: lien(`echeances/fiche/${x.id}`) }, x.date_fin ? dateFr(x.date_fin) : 'Sans fin')), h('td', {}, fichiersTexte(x.nb_fichiers)), h('td', {}, dateFr(x.remplace_le))))))
      : h('p', { class: 'aide' }, 'Aucune échéance avant celle-ci.'));

    // Le gabarit commun des fiches : Résumé et Détails côte à côte, puis les blocs à toute largeur.
    const gabarit = creerFiche({ lignes, note: '', disposition: {
      ecran: 'fiche-echeance', uneColonne: true, ouverts: true, entete, bandeau: null,
      groupes: [{ cle: 'resume', titre: 'Résumé', lignes: lignes.map((l) => l.cle).filter((c) => !details.includes(c)) }, { cle: 'details', titre: 'Détails', lignes: details }],
      haut: remplacee ? [h('p', { class: 'aide', role: 'status', dataset: { role: 'remplacee' } }, 'Cette échéance a été remplacée : elle se lit seulement.')] : [],
      gauche: [], bas: [fichiers, historique],
    } });
    if (!lecteur && !remplacee) {
      gabarit.element.querySelector('[data-bloc="resume"] [data-role="bloc-corps"]').append(h('div', { class: 'ech-actions' }, retiree
        ? lienOr('remettre', 'refresh-cw', 'Remettre', () => geste(() => donnees.remettre(fiche.id)))
        : [lienOr('renouveler', 'refresh-cw', 'Renouveler', async () => {
          const neuf = await fenetreEcheance({ renouveler: fiche });
          if (neuf && vivant) naviguer(`echeances/fiche/${neuf}`);
        }), lienOr('retirer', 'archive', 'Retirer', retirer)]));
    }
    remplir(page, gabarit.element);
  }

  void charger();
  return () => { vivant = false; libererPdf(); };
}
