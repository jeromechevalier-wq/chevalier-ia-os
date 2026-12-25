// « Ajouter une facture » : les deux choix (« J'ai le PDF » / « Je la saisis à la main ») et la fenêtre de la saisie sans PDF (spec facture-sans-pdf, brief A3, dessins du 24/12/2026).
// L'écriture passe par la porte `saisir_facture_main` (couche des actions) ; la fenêtre reste ouverte si le serveur refuse (fenetreAction). Appelée par ajout-facture.js.
import { h, dialogue, champIntelligent, icone, remplir } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { vueAbsente } from '../achatscommun/periode-base.js';
import { attendreNomsCourts, nomFournisseurAffiche, texteRecherche } from '../achatscommun/noms-courts.js';
import { GENRE_CHANTIER, favorisEnTete } from '../achatscommun/favoris.js';
import { chargerFavoris, estFavori } from '../achatscommun/favoris-partages.js';
import { filtrerOptions, optionsChantiers, chantierAcceptable, decouperSurligne } from './agences.js';
import { TABLE_CHANTIERS, TABLE_AGENCES, COLONNES_CHANTIERS_EXAMINER, COLONNES_AGENCES_EXAMINER, VUE_A_RECLAMER } from './logique.js';
import { TABLE_FICHES_FOURNISSEURS, COLONNES_FICHES_FOURNISSEURS, sonderSaisieQuiCompte } from './donnees.js';
import { PHRASES_SERVEUR, PHRASE_HT_CHANTIER, agencesDuFournisseur, corpsSaisie, examinerSaisie, montantAffiche, nomAgence } from './saisie-main-logique.js';

export const PHRASE_LISTES_ILLISIBLES = 'Impossible de lire les fournisseurs et les chantiers. Rien n’est enregistré.';

/**
 * La base sait-elle enregistrer une facture à la main ET la faire compter ? Non : connexion Supabase, base sans la vue « à réclamer » (121) ou sans la migration 189
 * (ou serveur qui n'ouvre pas encore sa fonction à l'écran). Une panne passagère ne cache pas le choix.
 */
export async function saisiePossible(client) {
  if (!client || estBaseSupabase(client)) return false;
  const absent = (e) => vueAbsente(e) || ['fonction_inconnue', 'fonction_refusee'].includes(e?.codeServeur);
  try {
    await client.lire(VUE_A_RECLAMER, { colonnes: ['facture_id'], tri: ['facture_id'], pagesMax: 1 });
    await sonderSaisieQuiCompte(client);
    return true;
  } catch (e) { return !absent(e); }
}

/** Les deux choix. Rend 'pdf', 'main' ou null (croix, Échap). */
export function fenetreChoixAjout() {
  let fermer = () => {};
  const carte = (valeur, titre, phrase) => h('button', { type: 'button', class: 'carte-choix', autofocus: valeur === 'pdf' || null, dataset: { choix: valeur }, onclick: () => fermer(valeur) },
    h('strong', {}, titre), h('span', {}, phrase));
  return dialogue({
    titre: 'Ajouter une facture', classe: 'dialogue-formulaire dialogue-choix-facture', boutons: [],
    contenu: h('div', { class: 'grille-2' }, carte('pdf', 'J’ai le PDF', 'Tu envoies le PDF, il est lu.'), carte('main', 'Je la saisis à la main', 'Tu n’as pas encore la facture.')),
    auMontage: (m) => { fermer = m.fermer; },
  });
}

async function lireListes(client) {
  const [fo, ag, ch, noms] = await Promise.all([
    client.lire(TABLE_FICHES_FOURNISSEURS, { colonnes: COLONNES_FICHES_FOURNISSEURS, filtres: [['archive_le', 'is', null]], tri: ['id'] }),
    client.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES_EXAMINER, tri: ['id'] }),
    client.lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS_EXAMINER, tri: ['id'] }),
    attendreNomsCourts(client),
    chargerFavoris(),
  ]);
  if (fo.tronque || ag.tronque || ch.tronque) throw new Error(fo.message || ag.message || ch.message);
  const fournisseurs = fo.lignes.map((f) => { const libelle = nomFournisseurAffiche(f, noms); return { id: f.id, libelle, recherche: texteRecherche(f.nom, libelle) }; })
    .sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
  return { fournisseurs, agences: ag.lignes, chantiers: ch.lignes.filter(chantierAcceptable) };
}

const segments = (libelle, saisie) => decouperSurligne(libelle, saisie).map((s) => ({ texte: s.texte, fort: s.trouve }));
function resultats(options, saisie) {
  const r = filtrerOptions(options, saisie);
  return { resultats: r.options.map((o) => ({ ...o, segments: segments(o.libelle, saisie) })), tronque: r.tronque };
}
/** Les chantiers ouverts, favoris en haut (comme la fenêtre « Relier à un chantier »). */
function chantiersProposes(chantiers, saisie) {
  const options = favorisEnTete(optionsChantiers(chantiers), (o) => estFavori(GENRE_CHANTIER, o.cleFavori));
  const r = filtrerOptions(options, saisie);
  return { resultats: favorisEnTete(r.options, (o) => o.favori === true).map((o) => ({ id: o.id, libelle: o.libelle, favori: o.favori, finFavoris: o.finFavoris, sousTitre: o.detail, segments: segments(o.libelle, saisie) })), tronque: r.tronque };
}

/**
 * La fenêtre « Ajouter une facture fournisseur ». `client` : lectures ; `donnees` : les données des factures (l'écriture y est).
 * Rend { ok: true, resultat: { reponse, chantier } } après un enregistrement, sinon null.
 */
export function fenetreSaisieMain({ client, donnees }) {
  const v = { fournisseurId: null, date: '', ttc: '', ht: '', chantierId: null, agenceId: null, agenceObligatoire: false };
  const touches = new Set(); // on ne reproche une case vide ou fausse qu'après l'avoir quittée
  let listes = null;
  let majBouton = () => {};
  const zone = h('div', { class: 'pile', dataset: { role: 'saisie-main' } });

  const note = (cle) => h('p', { class: 'saisie-alerte', role: 'status', id: `saisie-${cle}`, hidden: true, dataset: { alerte: cle } });
  const notes = { date: note('date'), ttc: note('ttc'), ht: note('ht') };
  const entrees = {};
  const marqueHt = h('span', { class: 'saisie-marque' });

  function revoir() {
    const e = examinerSaisie(v);
    const textes = {
      date: touches.has('date') && !v.date ? PHRASES_SERVEUR.date_obligatoire : null,
      ttc: touches.has('ttc') ? (e.erreurs.ttc ?? (v.ttc.trim() ? null : PHRASES_SERVEUR.montant_invalide)) : null,
      ht: e.htManquant ? PHRASE_HT_CHANTIER : (touches.has('ht') ? e.erreurs.ht : null),
    };
    for (const [cle, texte] of Object.entries(textes)) {
      notes[cle].replaceChildren(...(texte ? [icone('info', { taille: 14 }), ` ${texte}`] : []));
      notes[cle].hidden = !texte;
      entrees[cle]?.classList.toggle('saisie-a-voir', !!texte);
      entrees[cle]?.setAttribute('aria-invalid', String(!!texte));
    }
    remplir(marqueHt, v.chantierId ? ' *' : h('span', { class: 'saisie-facultatif' }, ' (facultatif)'));
    majBouton();
  }

  const etiquette = (texte, suite, pour) => h('label', { class: 'etiquette', for: pour }, texte, suite);
  const bloc = (cle, ...contenu) => h('div', { class: 'bloc-champ', dataset: { bloc: cle } }, ...contenu);
  const saisie = (cle, type) => {
    const el = h('input', { class: 'champ', type, id: `case-${cle}`, autocomplete: 'off', inputmode: type === 'text' ? 'decimal' : null, 'aria-describedby': `saisie-${cle}`, dataset: { champ: cle },
      oninput: () => { v[cle] = el.value; revoir(); },
      onchange: () => { v[cle] = el.value; revoir(); },
      onblur: () => {
        touches.add(cle);
        if (type === 'text') { el.value = montantAffiche(el.value); v[cle] = el.value; }
        revoir();
      } });
    entrees[cle] = el;
    return el;
  };

  function formulaire() {
    const agence = bloc('agence');
    let champAgence = null;
    const poserAgences = () => {
      v.agenceId = null;
      const siennes = v.fournisseurId ? agencesDuFournisseur(listes.agences, v.fournisseurId) : [];
      v.agenceObligatoire = siennes.length > 1;
      agence.hidden = !v.agenceObligatoire;
      if (!v.agenceObligatoire) { champAgence = null; remplir(agence); return; }
      const options = siennes.map((a) => ({ id: a.id, libelle: nomAgence(a) })).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
      champAgence = champIntelligent({ etiquette: 'Agence', placeholder: 'Choisis l’agence', ouvrirAuFocus: true, id: 'case-agence', fournir: (s) => resultats(options, s),
        surChoix: (el) => { v.agenceId = el?.id ?? null; revoir(); } });
      remplir(agence, etiquette('Agence', ' *', 'case-agence'), champAgence.element);
    };
    const fournisseur = champIntelligent({ etiquette: 'Fournisseur', placeholder: 'Chercher un fournisseur', ouvrirAuFocus: true, id: 'case-fournisseur',
      fournir: (s) => resultats(listes.fournisseurs, s), messageVide: () => (listes.fournisseurs.length ? 'Aucun résultat' : 'Aucun fournisseur'),
      surChoix: (el) => { const id = el?.id ?? null; if (id === v.fournisseurId) return; v.fournisseurId = id; poserAgences(); revoir(); } });
    const chantier = champIntelligent({ etiquette: 'Chantier', placeholder: 'Aucun', ouvrirAuFocus: true, id: 'case-chantier',
      fournir: (s) => chantiersProposes(listes.chantiers, s), messageVide: () => 'Aucun chantier',
      surChoix: (el) => { v.chantierId = el?.id ?? null; revoir(); } });
    poserAgences();
    remplir(zone, h('div', { class: 'grille-2 saisie-grille' },
      bloc('fournisseur', etiquette('Fournisseur', ' *', 'case-fournisseur'), fournisseur.element),
      bloc('date', etiquette('Date de la facture', ' *', 'case-date'), saisie('date', 'date'), notes.date),
      agence,
      bloc('ttc', etiquette('Montant TTC', ' *', 'case-ttc'), saisie('ttc', 'text'), notes.ttc),
      bloc('ht', etiquette('Montant HT', marqueHt, 'case-ht'), saisie('ht', 'text'), notes.ht),
      bloc('chantier', etiquette('Chantier', h('span', { class: 'saisie-facultatif' }, ' (facultatif)'), 'case-chantier'), chantier.element)));
    revoir();
    // Le curseur dans « Fournisseur », liste refermée (elle s'ouvre au clic ou à la frappe).
    requestAnimationFrame(() => {
      const el = zone.querySelector('#case-fournisseur');
      if (!el?.isConnected) return;
      el.focus();
      if (el.getAttribute('aria-expanded') === 'true') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
  }

  async function charger() {
    remplir(zone, h('p', { class: 'aide', role: 'status', dataset: { etat: 'chargement' } }, 'Chargement…'));
    try { listes = await lireListes(client); } catch (e) {
      console.warn('Saisie à la main : listes illisibles', e?.code ?? e?.message);
      remplir(zone, h('p', { class: 'saisie-alerte', role: 'alert', dataset: { etat: 'listes-illisibles' } }, PHRASE_LISTES_ILLISIBLES),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, 'Réessayer'));
      return;
    }
    formulaire();
  }

  return fenetreAction({
    titre: 'Ajouter une facture fournisseur', libelle: 'Enregistrer', classe: 'dialogue-formulaire dialogue-saisie-main',
    contenu: (maj) => { majBouton = maj; void charger(); return [zone]; },
    pret: () => !!listes && examinerSaisie(v).complet,
    executer: async () => ({ reponse: await donnees.saisirFactureMain(corpsSaisie(v)), chantier: !!v.chantierId }),
  });
}
