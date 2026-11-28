// Devis 0.2.0, bloc « Composants de l'ouvrage » de la fiche article (PR 3c-2, 28/11/2026). Forme de l'éditeur de Devis 0.1.0 (js/modules/devis/editeur-ouvrage.js)
// sans « Monter / Descendre » ni prix forcé : recherche d'un article à ajouter, liste des composants (quantité, total, retrait), résumé, alertes.
// Règle du 28/11/2026 (une porte par action) : AUCUN calcul de prix ici. Chaque geste part tout de suite au service devisBase (ajouter_composant,
// modifier_composant, retirer_composant), qui contrôle, enregistre et rend la composition et ses prix ; l'écran affiche ces nombres tels quels.
// Décision prise seul : un geste = un enregistrement (écart à la règle du 30/10/2026 « rien n'est écrit avant Enregistrer », voir la PR).
// Un seul geste à la fois (file) : chacun part avec l'`attendu` rendu par le précédent ; « Enregistrer » de la fiche attend la file (`attendre()`).
import { h, icone, remplir } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import * as D from './donnees.js';
import { classerErreurAppel, euros, nombreOuNull } from './logique.js';
import * as F from './fiche-logique.js';

/**
 * `ouvrageId` ; `depart` = { composants, calcul } de lire_ouvrage ; `obtenirArticles()` = les articles déjà chargés par l'écran (relus à chaque frappe) ;
 * `lireAttendu()` / `poserAttendu(v)` = l'« attendu » partagé avec la fiche ; `surCode(code)` = 'conflit' ou 'introuvable' (la fiche montre « Recharger la fiche » ou grise) ;
 * `surEcrit()` = après chaque geste réussi (relecture du Catalogue).
 * Rend { element, attendre(), occupe(), focusRecherche(), poser({ composants, calcul }), griser() } : `occupe()` est vrai tant qu'un geste est en route
 * (la fiche ne se ferme pas : son message doit pouvoir s'afficher ; même règle que le bloc « Prix d'achat réels » de la PR 5-2).
 */
export function blocComposition({ ouvrageId, depart = {}, obtenirArticles = () => [], lireAttendu, poserAttendu, surCode = () => {}, surEcrit = () => {} }) {
  let composants = [];
  let calcul = null;
  let grise = false;
  let file = Promise.resolve();
  let enRoute = 0;

  const recherche = h('input', {
    type: 'search', class: 'champ', autocomplete: 'off', 'aria-label': 'Ajouter un composant', placeholder: 'Chercher un article à ajouter', dataset: { champ: 'recherche-composant' },
    oninput: () => dessinerResultats(),
    onkeydown: (e) => { if (e.key === 'Enter') e.preventDefault(); }, // Entrée ne doit ni enregistrer ni fermer la fiche
  });
  const resultats = h('ul', { class: 'resultats-composants', role: 'listbox', 'aria-label': 'Articles trouvés', hidden: true });
  const erreurRecherche = h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'composantId' } });
  const zoneListe = h('div', { class: 'liste-composants' });
  const resume = h('dl', { class: 'resume-ouvrage', 'aria-live': 'polite', dataset: { zone: 'resume-ouvrage' } });
  const alertes = h('div', { class: 'devisbase-alertes-ouvrage', dataset: { zone: 'alertes-ouvrage' } });
  const general = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'composition' } });

  const element = h('section', { class: 'editeur-ouvrage devisbase-composition pile', 'aria-label': 'Composants de l’ouvrage', dataset: { zone: 'composition' } },
    h('div', { class: 'bloc-champ' }, h('p', { class: 'etiquette' }, 'Composants de l’ouvrage'), recherche, resultats, erreurRecherche),
    zoneListe, general, resume, alertes,
    h('p', { class: 'aide', dataset: { role: 'note-composants' } }, F.NOTE_COMPOSANTS));

  // ———————————————————— file des gestes
  /** Met `geste` dans la file : il part quand le précédent a répondu. Rend sa promesse (le résultat du geste). */
  function enchainer(geste) {
    enRoute += 1;
    const p = file.then(geste).finally(() => { enRoute -= 1; });
    file = p.catch(() => {});
    return p;
  }

  /** Réponse d'un geste : ok → nouvelle composition et nouvel attendu ; refus → message sous `champ` (ou général) ; rend true si ok. */
  function traiter(r, { quantite = null } = {}) {
    if (r?.ok === true) {
      if (r.article?.modifieLe) poserAttendu(r.article.modifieLe);
      poser(r);
      surEcrit();
      return true;
    }
    const e = r?.erreurs && typeof r.erreurs === 'object' ? r.erreurs : {};
    const autres = [];
    for (const [cle, m] of Object.entries(e)) {
      if (typeof m !== 'string' || !m.trim()) continue;
      if (cle === 'quantite' && quantite) { quantite.erreur.textContent = m; quantite.input.classList.add('invalide'); quantite.input.focus(); }
      else if (cle === 'composantId') { erreurRecherche.textContent = m; recherche.classList.add('invalide'); }
      else autres.push(m);
    }
    if (r?.code === 'conflit' && !autres.length) autres.push(F.MESSAGE_CONFLIT_ARTICLE);
    if (!autres.length && !Object.keys(e).length) autres.push('La base a refusé la demande.');
    general.textContent = autres.join(' ');
    if (r?.code === 'conflit' || r?.code === 'introuvable') {
      if (r.code === 'introuvable') griser();
      surCode(r.code);
    }
    return false;
  }
  function panne(e) {
    console.warn('Devis 0.2.0 : geste sur un ouvrage impossible', String(e?.code ?? 'inconnue').slice(0, 40));
    general.textContent = classerErreurAppel(e).message;
  }
  function effacerMessages() {
    general.textContent = '';
    erreurRecherche.textContent = '';
    recherche.classList.remove('invalide');
  }

  // ———————————————————— gestes
  function ajouter(composantId) {
    if (grise) return Promise.resolve(false);
    recherche.value = '';
    dessinerResultats();
    return enchainer(async () => {
      effacerMessages();
      try {
        const ok = traiter(await D.ajouterComposant(ouvrageId, composantId, '1', lireAttendu()));
        recherche.focus();
        return ok;
      } catch (e) { panne(e); return false; }
    });
  }

  /** Quantité : un seul appel pour Entrée puis perte du focus ; rien si la valeur n'a pas changé (« 2 » et « 2,000 » sont pareils). */
  function envoyerQuantite(c, champ) {
    if (grise || champ.enCours || F.memeQuantite(champ.input.value, c.quantite)) return Promise.resolve(false);
    champ.enCours = true;
    const saisie = champ.input.value;
    return enchainer(async () => {
      effacerMessages();
      champ.erreur.textContent = '';
      champ.input.classList.remove('invalide');
      try { return traiter(await D.modifierComposant(ouvrageId, c.composantId, saisie.trim(), lireAttendu()), { quantite: champ }); } catch (e) { panne(e); return false; } finally { champ.enCours = false; }
    });
  }

  /** Retirer : confirmation (règle « Destructif »), puis « Composant retiré · Annuler » 8 s ; Annuler rajoute le composant (en fin de liste), même quantité. */
  function retirer(c) {
    if (grise) return Promise.resolve(false);
    const nom = c.libelle || '(article introuvable)';
    const quantite = String(c.quantite ?? '1');
    return retirerAvecAnnulation({
      titre: 'Retirer ce composant ?', message: `« ${nom} » sort de l’ouvrage. Son article reste dans le catalogue.`, libelleOk: 'Retirer',
      faire: () => enchainer(async () => {
        effacerMessages();
        let r;
        try { r = await D.retirerComposant(ouvrageId, c.composantId, lireAttendu()); } catch (e) { panne(e); throw e; }
        if (!traiter(r)) throw new Error('refus');
      }),
      // L'attendu COURANT au moment du clic (un autre geste a pu passer entre-temps).
      defaire: () => enchainer(async () => {
        effacerMessages();
        if (!traiter(await D.ajouterComposant(ouvrageId, c.composantId, quantite, lireAttendu()))) throw new Error('refus');
      }),
      messageFait: 'Composant retiré',
      messageErreur: F.MESSAGE_ECHEC_RETRAIT,
    });
  }

  // ———————————————————— dessin
  function dessinerResultats() {
    const texte = recherche.value;
    const trouves = F.resultatsComposants(obtenirArticles(), texte, ouvrageId, composants.map((c) => c.composantId));
    if (!texte.trim()) { remplir(resultats); resultats.hidden = true; return; }
    resultats.hidden = false;
    remplir(resultats, ...(trouves.length
      ? trouves.map((a) => h('li', { role: 'option' }, h('button', { type: 'button', class: 'resultat-composant', dataset: { articleId: a.id, action: 'ajouter-composant' }, onclick: () => ajouter(a.id) },
        h('span', {}, a.libelle), h('span', { class: 'discret' }, F.detailResultat(a)))))
      : [h('li', { class: 'discret', role: 'option', 'aria-disabled': 'true', dataset: { vide: 'resultats' } }, F.MESSAGE_AUCUN_COMPOSANT_TROUVE)]));
  }

  function ligne(c) {
    const nom = c.libelle || '';
    const mention = F.mentionComposant(c);
    const input = h('input', {
      type: 'text', class: 'champ champ-quantite', inputmode: 'decimal', autocomplete: 'off', value: F.texteQuantite(c.quantite),
      'aria-label': `Quantité : ${nom || '(article introuvable)'}`, dataset: { champ: 'quantite-composant', composantId: c.composantId },
    });
    const champ = { input, erreur: h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'quantite' } }), enCours: false };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); envoyerQuantite(c, champ); } });
    input.addEventListener('blur', () => { envoyerQuantite(c, champ); });
    input.addEventListener('input', () => { champ.erreur.textContent = ''; input.classList.remove('invalide'); });
    return h('li', { class: 'composant', dataset: { composantId: c.composantId } },
      h('div', { class: 'composant-nom' }, h('span', {}, nom || '(article introuvable)'), mention && nom ? h('span', { class: 'erreur', dataset: { role: 'mention' } }, ` ${mention}`) : null),
      h('div', { class: 'composant-saisie' }, input, h('span', { class: 'discret' }, F.libelleUnite(c.unite)),
        h('span', { class: 'total-composant', dataset: { role: 'total' } }, euros(nombreOuNull(c.totalVente))),
        h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Retirer de l’ouvrage : ${nom || '(article introuvable)'}`, dataset: { action: 'retirer-composant' }, onclick: () => retirer(c) },
          icone('x', { taille: 16 }))),
      champ.erreur);
  }

  function dessiner() {
    remplir(zoneListe, composants.length
      ? h('ul', { class: 'composants' }, composants.map(ligne))
      : h('p', { class: 'discret composants-vide', dataset: { vide: 'composants' } }, F.MESSAGE_COMPOSANTS_VIDE));
    remplir(resume, ...F.lignesResume(calcul).flatMap(([cle, libelle, valeur]) => [h('dt', {}, libelle), h('dd', { dataset: { resume: cle } }, valeur)]));
    // Cas vide : seulement son texte (l'alerte « a besoin d'au moins un composant » ferait doublon).
    remplir(alertes, ...(composants.length ? (calcul?.alertes ?? []) : []).map((a) => h('p', { class: 'devisbase-alerte', dataset: { role: 'alerte' } }, a)));
    if (grise) appliquerGrise();
  }

  /** Nouvelle composition (réponse du service) ; le focus reste sur le même champ de quantité s'il y était. */
  function poser(r) {
    const actif = document.activeElement;
    const focusQuantite = element.contains(actif) && actif?.dataset?.champ === 'quantite-composant' ? actif.dataset.composantId : null;
    composants = Array.isArray(r?.composants) ? r.composants.filter((c) => c && typeof c.composantId === 'string') : [];
    calcul = r?.calcul ?? null;
    dessiner();
    dessinerResultats();
    if (focusQuantite) zoneListe.querySelector(`[data-champ="quantite-composant"][data-composant-id="${CSS.escape(focusQuantite)}"]`)?.focus();
  }

  function appliquerGrise() {
    element.classList.add('est-grise');
    element.setAttribute('aria-disabled', 'true');
    for (const el of element.querySelectorAll('input, button')) el.disabled = true;
  }
  function griser() { grise = true; appliquerGrise(); }

  poser(depart);
  return { element, attendre: () => file, occupe: () => enRoute > 0, focusRecherche: () => recherche.focus(), poser, griser };
}
