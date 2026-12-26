// « Ajouter des factures » (spec saisie-factures, 25/12/2026) : un cadre où glisser PDF et photos, une ligne par fichier, envoi un par un, résultat ligne par ligne.
// Écrite avec `dialogue` (fenetreAction ne sait pas montrer un résultat par ligne). Aucune écriture ici : l'envoi passe par envoyerFacture (upload.js).
import { h, dialogue, confirmer, icone, remplir } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierFichierPdf, envoyerFacture, envoyerEnSerie, classerRefus, ErreurUpload, tailleLisibleMo, tropGros, FORMAT_REFUSE, FICHIERS_MAX, FICHIERS_MAX_N8N, TAILLE_MAX_OCTETS } from './upload.js';
import { ressemblePhoto, preparerPhoto, fichierDesPhotos, ordreNaturel } from './photos-factures.js';

const TITRE = 'Ajouter des factures';
const CASE = 'Les photos sont les pages d’une seule facture';

const empreinte = async (f) => [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((o) => o.toString(16).padStart(2, '0')).join('');

/**
 * Rend { ok: true, lignes: [{ resultat, test }] } quand tout est passé (la fenêtre se ferme), { main: true } pour la saisie à la main, sinon null.
 * `apresAjout(resultat)` : la marque « test » ; `surSerieFinie()` : la liste affichée se relit.
 */
export function fenetreDepot({ actions, lireFiche = null, allume = false, saisie = false, apresAjout, surSerieFinie = () => {} }) {
  let lignes = [];          // { cle, nom, genre: 'pdf' | 'photo' | 'autre', fichier, etat, photo, vignette, ton, texte… }
  let pages = false;        // la case « les photos sont les pages d'une seule facture »
  let phase = 'choix';      // choix | envoi | resultat
  let arretDemande = false;
  let maximum = FICHIERS_MAX;
  let moteurDemande = false;
  let ecartes = 0;
  let numero = 0;
  let ferme = false;
  let fermer = () => {};
  let pied = null;
  let file = Promise.resolve(); // les ajouts et les préparations, l'un après l'autre
  let enFile = 0;

  const entree = h('input', { type: 'file', multiple: true, hidden: true, accept: '.pdf,application/pdf,image/jpeg,image/png,.jpg,.jpeg,.png,.heic,.heif', 'aria-label': 'Choisir des factures', dataset: { champ: 'fichier-facture' },
    onchange: () => { const f = [...entree.files]; entree.value = ''; ajouter(f); } });
  const zone = h('button', { type: 'button', class: 'depot-zone', autofocus: true, dataset: { role: 'zone-depot' }, onclick: () => entree.click() });
  const porteUnFichier = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  zone.addEventListener('dragover', (e) => { if (!porteUnFichier(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; zone.toggleAttribute('data-survol', true); });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.removeAttribute('data-survol'); });
  zone.addEventListener('drop', (e) => { if (!porteUnFichier(e)) return; e.preventDefault(); e.stopPropagation(); zone.removeAttribute('data-survol'); ajouter([...e.dataTransfer.files]); });
  // Un fichier lâché à côté du cadre n'ouvre jamais le fichier à la place de l'appli.
  const aCote = (e) => { if (!porteUnFichier(e)) return; e.preventDefault(); if (e.type === 'dragover') e.dataTransfer.dropEffect = 'none'; };
  const avantDeQuitter = (e) => { e.preventDefault(); e.returnValue = ''; };

  const corps = h('div', { class: 'pile depot', dataset: { role: 'depot' } });
  const annonce = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });

  const photos = () => lignes.filter((l) => l.genre === 'photo' && l.etat !== 'refus');
  const groupees = () => pages && photos().length >= 2;
  /** Les factures à partir de lignes prêtes : une par PDF, une par photo, ou une seule pour toutes les photos (case cochée). */
  function factures(liste) {
    const groupe = pages ? liste.filter((l) => l.genre === 'photo').sort((a, b) => ordreNaturel(a.nom, b.nom)) : [];
    const unites = [];
    for (const l of liste) {
      if (groupe.length >= 2 && l.genre === 'photo') { if (!unites.some((u) => u.groupe)) unites.push({ groupe: true, lignes: groupe }); }
      else unites.push({ lignes: [l] });
    }
    return unites;
  }

  /** La question porte sur une empreinte qu'aucun fichier ne peut avoir : avec un vrai fichier déjà ajouté, la porte répondrait « doublon » sans dire le moteur (limite de 5 contournée). */
  async function savoirLeMoteur() {
    if (moteurDemande || typeof actions?.deposerFacture !== 'function') return;
    try {
      const r = await actions.deposerFacture({ taille: 1000, empreinte: '0'.repeat(64) });
      moteurDemande = true;
      if (r?.moteur !== 'notre_code') maximum = FICHIERS_MAX_N8N;
    } catch { /* on ne sait pas : 20 */ }
  }

  function ajouter(fichiers) {
    if (phase !== 'choix' || !fichiers.length) return;
    enFile += 1; // « Envoyer » reste éteint tant qu'un ajout attend ou se fait
    rendre();
    file = file.then(async () => {
      if (ferme || phase !== 'choix') return;
      if (lignes.length + fichiers.length > FICHIERS_MAX_N8N) await savoirLeMoteur();
      if (lignes.length > maximum) { ecartes += lignes.length - maximum; lignes.splice(maximum).forEach(oublier); }
      const nouvelles = [];
      for (const f of fichiers) {
        let cle = null;
        try { cle = await empreinte(f); } catch { /* illisible : sa ligne le dira */ }
        if (cle && lignes.some((l) => l.cle === cle)) continue; // le même fichier deux fois : compté une fois
        if (lignes.length >= maximum) { ecartes += 1; continue; }
        const l = { id: (numero += 1), cle, nom: f.name, fichier: f, genre: ressemblePhoto(f) ? 'photo' : /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? 'pdf' : 'autre', etat: 'preparation' };
        lignes.push(l); nouvelles.push(l);
      }
      rendre();
      for (const l of nouvelles) { if (ferme) return; await preparer(l); rendre(); }
    }).catch((e) => console.error(e)).finally(() => { enFile -= 1; rendre(); });
  }

  async function preparer(l) {
    try {
      if (l.genre === 'autre') throw new ErreurUpload(FORMAT_REFUSE, 'format');
      if (l.genre === 'pdf') {
        const m = await verifierFichierPdf(l.fichier);
        if (m) throw new ErreurUpload(m, tropGros(l.fichier.size) ? 'trop_gros' : 'pas_un_pdf');
      } else {
        l.photo = await preparerPhoto(l.fichier);
        l.vignette = URL.createObjectURL(new Blob([l.photo.page.jpeg], { type: 'image/jpeg' }));
      }
      l.etat = 'pret';
    } catch (e) {
      Object.assign(l, classerRefus(e.name === 'ErreurPhoto' ? new ErreurUpload(e.message, 'photo') : e), { avantEnvoi: true, reessayable: false });
    }
  }

  const oublier = (l) => { if (l.vignette) URL.revokeObjectURL(l.vignette); };
  function retirer(l) { lignes = lignes.filter((x) => x !== l); oublier(l); ecartes = 0; rendre(); zone.focus(); }

  function agrandir(l) {
    dialogue({ titre: l.nom, classe: 'dialogue-photo', contenu: h('img', { src: l.vignette, alt: `Photo ${l.nom}`, class: 'depot-grande' }), boutons: [{ libelle: 'Fermer', valeur: true, style: 'discret' }] });
  }

  async function lancer(aEnvoyer) {
    if (phase === 'envoi' || !aEnvoyer.length) return;
    const unites = factures(aEnvoyer);
    phase = 'envoi'; arretDemande = false;
    for (const l of aEnvoyer) Object.assign(l, { etat: 'attente', ton: null, texte: null });
    window.addEventListener('beforeunload', avantDeQuitter);
    rendre();
    try {
      await envoyerEnSerie(unites, {
        envoyer: async (u) => {
          let fichier = u.lignes[0].fichier;
          if (u.lignes[0].genre === 'photo') {
            try { fichier = await fichierDesPhotos(u.lignes.map((l) => l.photo)); } catch (e) { throw new ErreurUpload(e.message, 'photo'); }
          }
          return envoyerFacture(fichier, { actions, lireFiche });
        },
        apres: (u, resultat) => apresAjout(resultat),
        arretDemande: () => arretDemande,
        noter: (u, etat) => { for (const l of u.lignes) Object.assign(l, etat, { facture: u }); rendre(); },
      });
    } finally {
      window.removeEventListener('beforeunload', avantDeQuitter);
      phase = 'resultat';
      surSerieFinie();
    }
    if (lignes.every((l) => l.etat === 'ok')) {
      const faites = [...new Set(lignes.map((l) => l.facture))].map((u) => ({ resultat: u.lignes[0].resultat, test: u.lignes[0].test }));
      fermer({ ok: true, lignes: faites }, true);
      return;
    }
    rendre();
    pied.querySelector('button')?.focus();
  }

  function etatDeLigne(l) {
    if (l.etat === 'preparation') return [h('span', { class: 'depot-etat' }, 'Préparation…')];
    if (l.etat === 'envoi') return [h('span', { class: 'depot-etat' }, 'Envoi en cours…')];
    if (l.etat === 'attente') return [h('span', { class: 'depot-etat' }, 'En attente')];
    if (l.etat === 'ok') {
      const r = l.resultat;
      const mot = r.dejaConnue ? 'Déjà connue, lecture mise à jour' : !r.lectureReussie ? 'Ajoutée, lecture à compléter' : l.test === false ? 'Ajoutée, pas marquée test' : 'Ajoutée';
      return [h('span', { class: 'depot-etat depot-vert' }, `✓ ${mot}`)];
    }
    if (l.etat === 'refus') {
      const signe = { gris: 'info', orange: 'triangle-alert', rouge: 'circle-x' }[l.ton];
      return [h('span', { class: `depot-etat depot-${l.ton}`, dataset: { ton: l.ton } }, icone(signe, { taille: 14 }), ' ', l.texte,
        l.factureId ? [' · ', h('a', { href: lien(`achatsfactures/examiner/${encodeURIComponent(l.factureId)}`), target: '_blank', rel: 'noopener', dataset: { role: 'facture-existante', facture: l.factureId } }, 'Ouvrir')] : null)];
    }
    return [];
  }

  /** La petite image d'une photo, fabriquée une seule fois (un redessin ne la fait pas clignoter). */
  const miniature = (l) => (l.miniature ??= h('button', { type: 'button', class: 'depot-vignette', 'aria-label': `Agrandir ${l.nom}`, onclick: () => agrandir(l) }, h('img', { src: l.vignette, alt: '' })));

  function ligne(l, page) {
    const libelle = page ? `page ${page}` : l.genre === 'pdf' ? 'PDF' : l.genre === 'photo' ? 'photo' : '';
    return h('li', { class: 'depot-ligne', dataset: { role: 'ligne-depot', etat: l.etat, nom: l.nom } },
      l.genre === 'photo' ? (l.vignette ? miniature(l) : h('span', { class: 'depot-vignette', 'aria-hidden': 'true' })) : null,
      h('span', { class: 'depot-nom' }, l.nom),
      phase === 'choix' && l.etat === 'pret' ? h('span', { class: 'depot-etat' }, libelle) : etatDeLigne(l),
      phase === 'choix' ? h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Retirer ${l.nom}`, dataset: { action: 'retirer-fichier' }, onclick: () => retirer(l) }, icone('x', { taille: 16 })) : null);
  }

  function bouton(libelle, action, surClic, { principal = false, eteint = false } = {}) {
    return h('button', { type: 'button', class: `bouton ${principal && !eteint ? 'bouton-principal' : 'bouton-secondaire'}`, disabled: eteint, occupe: false, dataset: { action }, onclick: surClic }, libelle);
  }

  function rendre() {
    if (ferme) return;
    const groupe = groupees() ? photos().filter((l) => l.etat !== 'preparation').sort((a, b) => ordreNaturel(a.nom, b.nom)) : [];
    const ordre = groupe.length ? [...lignes.filter((l) => !groupe.includes(l)), ...groupe] : lignes;
    remplir(zone, lignes.length
      ? h('span', {}, 'Glisse d’autres fichiers ici ou clique')
      : [icone('upload', { taille: 28 }), h('strong', {}, 'Glisse tes factures ici'), h('span', {}, 'ou clique pour les choisir'),
        h('span', {}, `PDF ou photos · ${maximum} fichiers au plus · ${tailleLisibleMo(TAILLE_MAX_OCTETS)} par PDF`)]);
    zone.classList.toggle('depot-zone-reduite', lignes.length > 0);
    remplir(corps,
      phase === 'choix' ? zone : null,
      phase === 'choix' && !lignes.length ? h('p', { class: 'aide' }, `Elles arriveront dans ${allume ? 'la liste des factures' : '« Factures en cours »'} après lecture.`) : null,
      phase === 'choix' && !lignes.length && saisie ? h('button', { type: 'button', class: 'depot-lien', dataset: { action: 'saisir-a-la-main' }, onclick: () => versLaSaisie() }, 'Je n’ai pas encore la facture : la saisir à la main') : null,
      lignes.length ? h('ul', { class: 'depot-liste' }, ordre.map((l) => ligne(l, groupe.includes(l) ? groupe.indexOf(l) + 1 : 0))) : null,
      phase === 'choix' && ecartes ? h('p', { class: 'aide depot-trop', dataset: { role: 'trop-de-fichiers' } }, `${maximum} fichiers au plus par envoi : ${ecartes} ${ecartes > 1 ? 'fichiers n’ont pas été pris' : 'fichier n’a pas été pris'}.`) : null,
      phase === 'choix' && photos().length >= 2 ? h('label', { class: 'depot-case' }, h('input', { type: 'checkbox', checked: pages, dataset: { champ: 'une-seule-facture' }, onchange: (e) => { pages = e.target.checked; rendre(); corps.querySelector('[data-champ="une-seule-facture"]')?.focus(); } }), ' ', CASE) : null,
      phase === 'envoi' ? h('p', { class: 'aide' }, 'Garde cette fenêtre ouverte.') : null,
      phase === 'choix' && lignes.length && saisie ? h('button', { type: 'button', class: 'depot-lien', dataset: { action: 'saisir-a-la-main' }, onclick: () => versLaSaisie() }, 'Je n’ai pas encore la facture : la saisir à la main') : null);
    const faits = lignes.filter((l) => l.etat === 'ok').length;
    const refuses = lignes.filter((l) => l.etat === 'refus').length;
    annonce.textContent = phase === 'envoi' ? `Envoi : ${faits + refuses} sur ${lignes.length}` : phase === 'resultat' ? `${faits} ajoutées, ${refuses} non ajoutées` : '';
    const prets = lignes.filter((l) => l.etat === 'pret');
    const n = factures(prets).length;
    const aRefaire = lignes.filter((l) => l.etat === 'refus' && l.reessayable);
    if (phase === 'choix') {
      remplir(pied, bouton('Annuler', 'annuler', () => fermer(null)),
        bouton(n > 1 ? `Envoyer ${n} factures` : 'Envoyer', 'envoyer', () => lancer(lignes.filter((l) => l.etat === 'pret')), { principal: true, eteint: !n || enFile > 0 || lignes.some((l) => l.etat === 'preparation') }));
    } else if (phase === 'envoi') {
      remplir(pied, bouton('Annuler', 'annuler', null, { eteint: true }),
        bouton('Arrêter après ce fichier', 'arreter', () => { arretDemande = true; rendre(); }, { eteint: arretDemande }));
    } else {
      remplir(pied, bouton('Fermer', 'fermer', () => fermer(null, true)),
        aRefaire.length ? bouton(`Réessayer ${aRefaire.length} ${aRefaire.length > 1 ? 'fichiers' : 'fichier'}`, 'reessayer', () => lancer(lignes.filter((l) => l.etat === 'refus' && l.reessayable)), { principal: true }) : null);
    }
  }

  const aPerdre = () => phase === 'choix' && lignes.length > 0;
  let enQuestion = false;
  async function demanderDeFermer(valeur = null) {
    if (enQuestion) return;
    enQuestion = true;
    const oui = await confirmer('Fermer sans envoyer ?', 'Les fichiers choisis ne seront pas envoyés.', { libelleOk: 'Fermer sans envoyer' });
    enQuestion = false;
    if (oui) fermer(valeur, true);
  }
  function versLaSaisie() { if (aPerdre()) demanderDeFermer({ main: true }); else fermer({ main: true }, true); }

  window.addEventListener('dragover', aCote);
  window.addEventListener('drop', aCote);
  return dialogue({
    titre: TITRE, classe: 'dialogue-formulaire dialogue-depot', boutons: [], contenu: [corps, entree, annonce],
    peutFermer: () => {
      if (phase === 'envoi') return false;
      if (aPerdre()) { demanderDeFermer(); return false; }
      return true;
    },
    auMontage: (m) => {
      pied = m.boite.querySelector('.dialogue-pied');
      const voile = m.boite.parentElement;
      // Dès qu'un fichier est dans la liste, un clic à côté ne ferme plus.
      voile.addEventListener('mousedown', (e) => { if (e.target === voile && (lignes.length || phase !== 'choix')) e.stopImmediatePropagation(); }, { capture: true });
      fermer = m.fermer;
      rendre();
    },
  }).finally(() => { ferme = true; window.removeEventListener('dragover', aCote); window.removeEventListener('drop', aCote); window.removeEventListener('beforeunload', avantDeQuitter); lignes.forEach(oublier); });
}
