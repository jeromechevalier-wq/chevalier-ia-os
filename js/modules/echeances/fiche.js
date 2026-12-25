// Module Échéances : la fiche d'une échéance (onglet). Résumé, détails, fichiers, historique ; une fiche remplacée se lit sans gestes.
import { h, icone, remplir, dialogue, confirmer, toast } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { creerZonePdf } from '../achatscommun/pdf-lecteur.js';
import { donnees, messageRefus } from './donnees.js';
import { SORTES, dateFr, lireDateFr, rappelTexte, nomConcerne } from './logique.js';
import { pastille, marqueTest, chargement, carteErreur, carteAcces, champ, toastAnnuler, direErreur } from './commun.js';
import { fenetreEcheance, champDate, choixRappel, envoyerFichiers } from './fenetres.js';
import { octetsDeBase64 } from './fichiers.js';

export function rendreFiche(conteneur, { id, poste = null }) {
  let vivant = true;
  let numero = 0;
  let zonePdf = null;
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
    sante = Boolean(catalogue?.familles.find((f) => f.id === lue.famille.id)?.sans_note);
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

  async function ouvrirPdf(f) {
    let url = null;
    try {
      const r = await donnees.lireFichier(f.id);
      url = URL.createObjectURL(new Blob([octetsDeBase64(r.contenu)], { type: 'application/pdf' }));
    } catch (e) { direErreur(e); return; }
    if (!vivant) return;
    zonePdf = creerZonePdf({ chemin: f.id, lienPdf: async () => url, nom: { zone: 'Document en PDF', page: 'du document' }, pageEntiere: true });
    await dialogue({ titre: f.nom, classe: 'dialogue-formulaire dialogue-pdf-echeance', contenu: zonePdf.element, boutons: [{ libelle: 'Fermer', valeur: null }] });
    zonePdf.arreter();
    zonePdf = null;
    URL.revokeObjectURL(url);
  }

  async function retirer() {
    if (!(await confirmer('Retirer cette échéance ?', 'Elle sort des listes ; rien n’est supprimé.', { libelleOk: 'Retirer' }))) return;
    try { await donnees.retirer(fiche.id); } catch (e) { direErreur(e); return; }
    toastAnnuler('Retirée', () => donnees.remettre(fiche.id), () => { if (vivant) void charger(); });
    if (vivant) await charger();
  }

  const crayon = (libelle, action) => h('button', { type: 'button', class: 'bouton-icone ech-crayon', 'aria-label': `Modifier : ${libelle}`, title: 'Modifier', dataset: { action: `modifier-${libelle.toLowerCase().replace(/\s+/g, '-')}` }, onclick: action }, icone('pencil', { taille: 14 }));
  const ligne = (libelle, valeur, outil = null) => h('div', { class: 'ech-ligne', dataset: { ligne: libelle } }, h('span', { class: 'etiquette' }, libelle), h('span', { class: 'ech-valeur' }, valeur), outil);

  function dessiner() {
    const lecteur = compteLecteur();
    const retiree = fiche.etat === 'retiree';
    const remplacee = fiche.etat === 'remplacee';
    const agir = !lecteur && !retiree && !remplacee;
    const presents = fiche.fichiers.filter((f) => !f.retire);
    const ajoutFichier = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true',
      onchange: async (e) => { const choisis = [...e.target.files]; e.target.value = ''; await envoyerFichiers(fiche.id, choisis); if (vivant) await charger(); } });
    remplir(page,
      h('header', { class: 'ech-fiche-tete' }, h('span', { class: 'ech-fiche-icone' }, icone('file-text', { taille: 24 })),
        h('div', {}, h('h1', {}, fiche.document.nom, marqueTest(fiche)), h('p', { class: 'aide' }, `Fiche échéance · ${nomConcerne(fiche.concerne)}`))),
      remplacee ? h('p', { class: 'aide', role: 'status', dataset: { role: 'remplacee' } }, 'Cette échéance a été remplacée : elle se lit seulement.') : null,
      h('section', { class: 'carte-section', dataset: { bloc: 'resume' } }, h('h2', {}, 'Résumé'),
        ligne('Date de fin', fiche.sans_fin ? 'Sans fin' : dateFr(fiche.date_fin), agir ? crayon('Date de fin', modifierDate) : null),
        ligne('À faire', pastille(fiche)),
        ligne('Rappel', rappelTexte(fiche.rappel_jours), agir ? crayon('Rappel', modifierRappel) : null),
        sante ? null : ligne('Note', fiche.note || 'Aucune', agir ? crayon('Note', modifierNote) : null),
        lecteur || remplacee ? null : h('div', { class: 'ech-actions' }, retiree
          ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'remettre' }, onclick: () => geste(() => donnees.remettre(fiche.id)) }, 'Remettre')
          : [h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'renouveler' }, onclick: async () => {
            const neuf = await fenetreEcheance({ renouveler: fiche });
            if (neuf && vivant) naviguer(`echeances/fiche/${neuf}`);
          } }, 'Renouveler'), h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'retirer' }, onclick: retirer }, 'Retirer')])),
      h('section', { class: 'carte-section', dataset: { bloc: 'details' } }, h('h2', {}, 'Détails'),
        ligne('Famille', fiche.famille.nom),
        ligne('Concerne', [nomConcerne(fiche.concerne), fiche.concerne.sorte === 'entreprise' ? null : h('span', { class: 'aide' }, ` · ${SORTES[fiche.concerne.sorte]}`)],
          bulleCadenas('Ce que concerne une échéance ne change pas : retire-la et ajoutes-en une autre.', 'Concerne'))),
      h('section', { class: 'carte-section', dataset: { bloc: 'fichiers' } }, h('h2', {}, `Fichiers (${presents.length})`),
        presents.length ? h('table', { class: 'tableau' }, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'ech-th' }, 'Fichier')), h('th', {}, h('span', { class: 'ech-th' }, 'Ajouté le')), h('th', {}, h('span', { class: 'sr-only' }, 'Retirer')))),
          h('tbody', {}, presents.map((f) => h('tr', { dataset: { fichier: f.id } },
            h('td', {}, h('button', { type: 'button', class: 'ech-lien', dataset: { action: 'ouvrir-fichier' }, onclick: () => ouvrirPdf(f) }, f.nom)),
            h('td', {}, dateFr(f.ajoute_le)),
            h('td', {}, agir ? h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Retirer le fichier ${f.nom}`, dataset: { action: 'retirer-fichier' }, onclick: async () => {
              try { await donnees.retirerFichier(f.id); } catch (e) { direErreur(e); return; }
              toastAnnuler('Retiré', () => donnees.remettreFichier(f.id), () => { if (vivant) void charger(); });
              if (vivant) await charger();
            } }, icone('x', { taille: 14 })) : null))))) : h('p', { class: 'aide' }, 'Aucun fichier.'),
        agir ? [h('button', { type: 'button', class: 'ech-lien ech-lien-or', dataset: { action: 'ajouter-fichier' }, onclick: () => ajoutFichier.click() }, '+ Ajouter'), ajoutFichier,
          sante ? h('p', { class: 'aide' }, 'Ne dépose jamais un document médical : seulement l’attestation remise à l’employeur.') : null] : null),
      h('section', { class: 'carte-section', dataset: { bloc: 'historique' } }, h('h2', {}, `Historique (${fiche.historique.length})`),
        fiche.historique.length ? h('table', { class: 'tableau' }, h('thead', {}, h('tr', {}, ['Date de fin', 'Fichiers', 'Remplacé le'].map((t) => h('th', {}, h('span', { class: 'ech-th' }, t))))),
          h('tbody', {}, fiche.historique.map((x) => h('tr', { class: 'ligne-ouvrable', onclick: () => naviguer(`echeances/fiche/${x.id}`) },
            h('td', {}, h('a', { href: lien(`echeances/fiche/${x.id}`) }, x.date_fin ? dateFr(x.date_fin) : 'Sans fin')), h('td', {}, String(x.nb_fichiers)), h('td', {}, dateFr(x.remplace_le)))))) : h('p', { class: 'aide' }, 'Aucune échéance avant celle-ci.')));
  }

  void charger();
  return () => { vivant = false; zonePdf?.arreter(); };
}
