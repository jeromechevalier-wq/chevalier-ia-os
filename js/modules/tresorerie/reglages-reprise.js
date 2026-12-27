// Module Trésorerie, PR 10 : la section « Reprise du classeur » de Réglages > Trésorerie. Réservée à la personne qui administre l'espace (le SERVEUR refuse les autres : la section le dit
// et ne montre rien). Quatre gestes : choisir le fichier, l'aperçu (rien d'écrit), reprendre (phrase à recopier), annuler une reprise (raison + phrase). Ordinateur seulement.
import { h, icone, dialogue, toast, valeurManquante } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { ajouterFeuille } from './feuille.js';
import { TEXTES_REPRISE as T, messageReprise, reserveeAuTitulaire, lireFichierReprise, phrasesApercu, detailsApercu, apercuValide, reprisesValides, phraseTapee, libelleReprise, OCTETS_FICHIER_MAX } from './logique-reprise.js';

/**
 * La fenêtre de confirmation : la phrase du serveur, un champ, un bouton grisé tant que la phrase n'est pas recopiée. Rend la phrase tapée, ou null.
 * `envoyer(saisie)` (facultatif) : fait avant la fermeture ; refusé, la phrase du refus est dite dans la fenêtre, qui garde ce qui est tapé.
 */
async function confirmerParPhrase({ titre, aide, details = [], phrase, libellePhrase, libelleBouton, champRaison = false, classeBouton = 'principal', envoyer = null }) {
  const champ = h('input', { type: 'text', class: 'champ', autocomplete: 'off', spellcheck: 'false', dataset: { role: 'reprise-phrase' }, 'aria-label': libellePhrase });
  const raison = champRaison ? h('input', { type: 'text', class: 'champ', maxlength: '500', autocomplete: 'off', dataset: { role: 'reprise-raison' }, 'aria-label': T.raison }) : null;
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'reprise-erreur' } });
  const contenu = h('div', { class: 'pile' }, h('p', { class: 'aide' }, aide),
    ...(details.length ? [h('ul', { class: 'aide tresorerie-reprise-details', dataset: { role: 'reprise-details' } }, ...details.map((t) => h('li', {}, t)))] : []),
    ...(raison ? [h('label', {}, T.raison, raison)] : []),
    h('p', {}, libellePhrase), h('p', { class: 'tresorerie-reprise-phrase', dataset: { role: 'reprise-phrase-attendue' } }, h('strong', {}, phrase)), champ, erreur);
  let bouton = null;
  let enCours = false;
  const maj = () => { if (bouton) bouton.disabled = enCours || !phraseTapee(champ.value, phrase) || (raison !== null && raison.value.trim() === ''); };
  const saisies = () => ({ saisie: champ.value, raison: raison?.value ?? '' });
  const tenter = async () => {
    if (enCours) return false;
    enCours = true; erreur.hidden = true; maj();
    try { await envoyer(saisies()); return true; } catch (e) { erreur.textContent = messageReprise(e); erreur.hidden = false; return false; } finally { enCours = false; maj(); }
  };
  champ.addEventListener('input', maj);
  raison?.addEventListener('input', maj);
  const r = await dialogue({ titre, classe: 'dialogue-formulaire dialogue-tresorerie', contenu, peutFermer: () => !enCours,
    auMontage: ({ boutons }) => { bouton = boutons.at(-1); maj(); },
    boutons: [{ libelle: T.fermer, valeur: null }, { libelle: libelleBouton, valeur: saisies, style: classeBouton, desactive: true, avantFermeture: envoyer && tenter }] });
  return r;
}

export function reglagesReprise(page, { donnees = creerDonnees({ client: clientBase }), verifier = () => verifierAcces(), lireTexte = (fichier) => fichier.text() } = {}) {
  ajouterFeuille();
  let lot = null;
  const etat = h('p', { class: 'aide', dataset: { role: 'reprise-etat' } }, T.aucunFichier);
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'reprise-fichier-erreur' } });
  const fichier = h('input', { type: 'file', accept: '.json,application/json', hidden: true, dataset: { role: 'reprise-fichier' } });
  const choisir = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reprise-choisir' }, onclick: () => fichier.click() }, icone('upload', { taille: 16 }), ' ', T.choisir);
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: true, dataset: { action: 'reprise-verifier' }, onclick: () => apercu() }, icone('eye', { taille: 16 }), ' ', T.verifier);
  const liste = h('div', { class: 'pile', dataset: { role: 'reprise-liste' } }, h('p', { class: 'aide' }, T.lecture));
  const section = h('section', { class: 'carte-section tresorerie-reprise', id: 'reglages-reprise-tresorerie', dataset: { role: 'reprise' } },
    h('h2', {}, icone('upload', { taille: 18 }), T.titre), h('p', { class: 'aide' }, T.aide),
    h('div', { class: 'ligne-boutons' }, choisir, bouton, fichier), etat, erreur, h('h3', {}, T.reprises), liste);
  page.append(section);

  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };

  fichier.addEventListener('change', async () => {
    dire(null); lot = null; bouton.disabled = true;
    const f = fichier.files?.[0];
    fichier.value = '';   // le champ ne retient rien : rechoisir le même fichier, corrigé, le relit
    if (!f) { etat.textContent = T.aucunFichier; return; }
    if (f.size > OCTETS_FICHIER_MAX) { etat.textContent = T.aucunFichier; dire(T.fichierTropGros); return; }
    const lu = lireFichierReprise(await lireTexte(f));
    if (lu.erreur) { etat.textContent = T.aucunFichier; dire(lu.erreur); return; }
    lot = lu.lot;
    etat.textContent = `Fichier choisi : ${lot.lignes.length} ${lot.lignes.length > 1 ? 'lignes' : 'ligne'}.`;
    bouton.disabled = false;
  });

  async function apercu() {
    dire(null);
    if (!lot) return;
    let rep;
    choisir.disabled = true; bouton.disabled = true;   // le fichier vérifié est celui qui partira ; pas de seconde vérification par-dessus
    try { rep = await donnees.apercuReprise(lot); } catch (e) { dire(messageReprise(e)); return; } finally { choisir.disabled = false; bouton.disabled = false; }
    const phrases = apercuValide(rep) ? phrasesApercu(rep) : null;
    if (!phrases) { dire(T.fichierIllisible); return; }
    const r = await confirmerParPhrase({ titre: T.titreApercu, aide: [T.rienEcrit, ...phrases].join(' '), details: detailsApercu(rep), phrase: rep.phrase_confirmation, libellePhrase: T.phrase, libelleBouton: T.reprendre });
    if (!r) return;
    try { await donnees.appliquerReprise(lot, r.saisie); } catch (e) { dire(messageReprise(e)); return; }
    toast(T.faite, { type: 'succes' });
    lot = null; fichier.value = ''; bouton.disabled = true; etat.textContent = T.aucunFichier;
    await charger();
  }

  async function annuler(r) {
    await confirmerParPhrase({ titre: T.titreAnnulation, aide: T.aideAnnulation, phrase: r.phrase_annulation, libellePhrase: T.phraseAnnulation, libelleBouton: T.annuler, champRaison: true, classeBouton: 'danger',
      envoyer: async ({ saisie, raison }) => {
        await donnees.annulerReprise(r.lot, raison.trim(), saisie);
        toast(T.annulee, { type: 'succes' });
        charger();
      } });
  }

  async function charger() {
    let rep = null;
    try {
      if ((await verifier()).etat !== 'connecte') { liste.replaceChildren(valeurManquante(T.nonConnectee, T.titre)); return; }
      rep = await donnees.lireReprises();
    } catch (e) {
      if (reserveeAuTitulaire(e)) { section.replaceChildren(h('h2', {}, icone('upload', { taille: 18 }), T.titre), h('p', { class: 'aide', dataset: { role: 'reprise-reservee' } }, T.reservee)); return; }
      if (e?.codeServeur === 'reprise_acces_base') { liste.replaceChildren(h('p', { class: 'erreur', dataset: { role: 'reprise-acces-base' } }, messageReprise(e))); return; }
      console.warn('Reprise du classeur : lecture impossible', e?.codeServeur ?? e?.code ?? e?.message);
    }
    if (!reprisesValides(rep)) { liste.replaceChildren(valeurManquante(T.illisible, T.titre)); return; }
    if (rep.reprises.length === 0) { liste.replaceChildren(h('p', { class: 'aide', dataset: { role: 'reprise-vide' } }, T.aucuneReprise)); return; }
    liste.replaceChildren(...rep.reprises.map((r) => {
      const l = libelleReprise(r);
      return h('div', { class: 'ligne-boutons tresorerie-reprise-ligne', dataset: { role: 'reprise-ligne', lot: r.lot } },
        h('span', {}, ...(l.quand ? [l.quand] : [valeurManquante(T.dateInconnue, T.titre)]), ` · ${l.nb} · ${l.etat}`),
        ...(l.annulable ? [h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reprise-annuler' }, onclick: () => annuler(r) }, T.annuler)] : []));
    }));
  }
  charger();
}
