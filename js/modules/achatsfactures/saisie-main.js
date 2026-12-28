// « Je n'ai pas encore la facture : la saisir à la main » (lien de la fenêtre d'ajout) : la fenêtre de la saisie sans PDF (spec facture-sans-pdf, brief A3, dessins du 24/12/2026).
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
import { GABARIT_FACTURE, PHRASES_SERVEUR, PHRASE_CALCULE, PHRASE_HT_CHANTIER, agencesDuFournisseur, montantAffiche, nomAgence, suivreMontant } from './saisie-main-logique.js';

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

export async function lireListes(client) {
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
export function resultats(options, saisie) {
  const r = filtrerOptions(options, saisie);
  return { resultats: r.options.map((o) => ({ ...o, segments: segments(o.libelle, saisie) })), tronque: r.tronque };
}
/** Les chantiers ouverts, favoris en haut (comme la fenêtre « Relier à un chantier »). */
export function chantiersProposes(chantiers, saisie) {
  const options = favorisEnTete(optionsChantiers(chantiers), (o) => estFavori(GENRE_CHANTIER, o.cleFavori));
  const r = filtrerOptions(options, saisie);
  return { resultats: favorisEnTete(r.options, (o) => o.favori === true).map((o) => ({ id: o.id, libelle: o.libelle, favori: o.favori, finFavoris: o.finFavoris, sousTitre: o.detail, segments: segments(o.libelle, saisie) })), tronque: r.tronque };
}

/**
 * La fenêtre de saisie à la main : le GABARIT commun à la facture (« Ajouter une facture fournisseur », par défaut) et au bon de livraison (saisie-bon-logique.js, 233).
 * `client` : lectures ; `donnees` : les données (l'écriture y est) ; `gabarit` : ce qui change d'une pièce à l'autre (titre, cases, règles, écriture ; voir GABARIT_FACTURE).
 * Rend { ok: true, resultat: { reponse, chantier } } après un enregistrement, sinon null.
 */
export function fenetreSaisieMain({ client, donnees, gabarit: g = GABARIT_FACTURE }) {
  const v = { fournisseurId: null, numero: '', date: '', ttc: '', ht: '', chantierId: null, agenceId: null, agenceObligatoire: false };
  const touches = new Set(); // on ne reproche une case vide ou fausse qu'après l'avoir quittée
  let listes = null;
  let chantierTape = ''; // texte tapé dans « Chantier » sans choix dans la liste
  let majBouton = () => {};
  const zone = h('div', { class: 'pile', dataset: { role: 'saisie-main' } });

  const note = (cle) => h('p', { class: 'saisie-alerte', role: 'status', id: `saisie-${cle}`, hidden: true, dataset: { alerte: cle } });
  const notes = { numero: note('numero'), date: note('date'), ttc: note('ttc'), ht: note('ht') };
  const entrees = {};
  const montants = { calculee: null, corrigees: new Set() }; // TTC et HT : quelle case est calculée (20 %)
  const calculs = Object.fromEntries(['ttc', 'ht'].map((cle) => [cle, h('p', { class: 'saisie-calcule', id: `saisie-calcul-${cle}`, hidden: true, dataset: { calcule: cle } }, PHRASE_CALCULE)]));
  const marqueHt = h('span', { class: 'saisie-marque' });
  const facultatif = () => h('span', { class: 'saisie-facultatif' }, ' (facultatif)');
  const estMontant = (cle) => cle === 'ttc' || cle === 'ht';

  function revoir() {
    for (const [cle, p] of Object.entries(calculs)) p.hidden = montants.calculee !== cle;
    const e = g.examiner(v);
    const textes = {
      numero: g.numero && touches.has('numero') ? e.erreurs.numero : null,
      date: touches.has('date') && !v.date ? g.phraseDate : null,
      ttc: touches.has('ttc') ? (e.erreurs.ttc ?? (!g.ttcObligatoire || v.ttc.trim() ? null : PHRASES_SERVEUR.montant_invalide)) : null,
      ht: e.htManquant ? PHRASE_HT_CHANTIER : (touches.has('ht') ? e.erreurs.ht : null),
    };
    for (const [cle, texte] of Object.entries(textes)) {
      notes[cle].replaceChildren(...(texte ? [icone('info', { taille: 14 }), ` ${texte}`] : []));
      notes[cle].hidden = !texte;
      entrees[cle]?.classList.toggle('saisie-a-voir', !!texte);
      entrees[cle]?.setAttribute('aria-invalid', String(!!texte));
    }
    remplir(marqueHt, g.htAvecChantier && v.chantierId ? ' *' : facultatif());
    majBouton();
  }

  const etiquette = (texte, suite, pour) => h('label', { class: 'etiquette', for: pour }, texte, suite);
  const bloc = (cle, ...contenu) => h('div', { class: 'bloc-champ', dataset: { bloc: cle } }, ...contenu);
  const taper = (cle, el) => {
    v[cle] = el.value;
    if (estMontant(cle)) {
      const autre = suivreMontant(v, montants, cle);
      if (autre) entrees[autre].value = v[autre];
    }
    revoir();
  };
  const saisie = (cle, type) => {
    const el = h('input', { class: 'champ', type, id: `case-${cle}`, autocomplete: 'off', inputmode: estMontant(cle) ? 'decimal' : null, maxlength: estMontant(cle) || type !== 'text' ? null : 80, 'aria-describedby': estMontant(cle) ? `saisie-calcul-${cle} saisie-${cle}` : `saisie-${cle}`, dataset: { champ: cle },
      oninput: () => taper(cle, el),
      onchange: () => { v[cle] = el.value; revoir(); },
      onblur: () => {
        touches.add(cle);
        if (estMontant(cle)) { el.value = montantAffiche(el.value); v[cle] = el.value; }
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
      surChoix: (el) => { v.chantierId = el?.id ?? null; chantierTape = ''; revoir(); },
      surSaisie: (texte) => { chantierTape = texte.trim(); revoir(); } });
    poserAgences();
    // Les cases, une seule fois ; l'ordre (et la case « numero ») vient du gabarit.
    const cases = {
      fournisseur: () => bloc('fournisseur', etiquette('Fournisseur', ' *', 'case-fournisseur'), fournisseur.element),
      numero: () => bloc('numero', etiquette(g.libelleNumero, ' *', 'case-numero'), saisie('numero', 'text'), notes.numero),
      date: () => bloc('date', etiquette(g.libelleDate, ' *', 'case-date'), saisie('date', 'date'), notes.date),
      agence: () => agence,
      ttc: () => bloc('ttc', etiquette('Montant TTC', g.ttcObligatoire ? ' *' : facultatif(), 'case-ttc'), saisie('ttc', 'text'), calculs.ttc, notes.ttc),
      ht: () => bloc('ht', etiquette('Montant HT', marqueHt, 'case-ht'), saisie('ht', 'text'), calculs.ht, notes.ht),
      chantier: () => bloc('chantier', etiquette('Chantier', facultatif(), 'case-chantier'), chantier.element),
    };
    remplir(zone, h('div', { class: 'grille-2 saisie-grille', dataset: { piece: g.piece } }, ...g.ordre.map((cle) => cases[cle]())));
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
    titre: g.titre, libelle: 'Enregistrer', classe: 'dialogue-formulaire dialogue-saisie-main',
    contenu: (maj) => { majBouton = maj; void charger(); return [zone]; },
    // Un chantier tapé mais pas choisi ne part pas : la pièce serait enregistrée sans lui, avec son nom encore à l'écran.
    pret: () => !!listes && !chantierTape && g.examiner(v).complet,
    executer: async () => ({ reponse: await g.enregistrer(donnees, g.corps(v)), chantier: !!v.chantierId }),
  });
}
