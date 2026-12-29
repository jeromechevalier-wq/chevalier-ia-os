// Réglages du CRM : étapes, phases, options, modèles d'affaires, offres, secteurs, sources, étiquettes, filtres enregistrés, début d'activité, Google Drive : sous-dossiers (si l'option est allumée ; le dossier parent est sous la case, dans les options), export.
import { h, icone, vider, remplir, toast, confirmer, demanderTexte, dialogue } from '../../os/ui.js';
import * as D from './donnees.js';
import * as PD from '../projets/donnees.js';
import { sectionsConfiguration } from './reglages-config.js';
import * as L from './logique.js';
import * as F from './filtres-enregistres-logique.js';
import { exporterToutesLesDonnees } from './export.js';
import { googleDisponible } from '../../os/google-picker.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import { nettoyerSousDossiers } from '../../os/google-drive.js';
import { TAILLE_DEFAUT_MO, TAILLE_MAX_REGLAGE_MO, TAILLE_MIN_MO, PLAFOND_APPEL_MO, validerReglageTaille } from './fichiers-regles.js';

function section(id, titre, nomIcone, aide) {
  return h('section', { class: 'carte-section', id },
    h('h2', {}, icone(nomIcone, { taille: 18 }), titre),
    aide ? h('p', { class: 'aide' }, aide) : null);
}

function boutonIcone(nom, libelle, onclick, disabled = false) {
  return h('button', { type: 'button', class: 'bouton-icone', 'aria-label': libelle, title: libelle, disabled, onclick }, icone(nom, { taille: 16 }));
}

function formulaireAjout(placeholder, libelleBouton, surAjout) {
  const champ = h('input', { type: 'text', class: 'champ', placeholder, 'aria-label': placeholder });
  let ajoutEnCours = false; // Entrée ou double clic pendant l'écriture ne doivent pas ajouter deux fois
  return h('form', { class: 'ligne-ajout', onsubmit: async (e) => {
    e.preventDefault();
    const tape = champ.value;
    const v = tape.trim();
    if (!v) { champ.focus(); return; }
    if (ajoutEnCours) return;
    ajoutEnCours = true;
    try { await surAjout(v); } finally { ajoutEnCours = false; }
    if (champ.value === tape) champ.value = ''; // la valeur suivante, tapée pendant l’écriture, reste
  } }, champ, h('button', { type: 'submit', class: 'bouton bouton-secondaire' }, icone('plus', { taille: 16 }), libelleBouton));
}

export function rendreReglagesCrm(page, ctx = {}) {
  // Sans le module Projets (client « affaires seules »), les réglages qui ne servent qu'aux projets sont cachés. Sans information (`actifs` absent), tout reste visible.
  const avecProjets = !Array.isArray(ctx.actifs) || ctx.actifs.includes('projets');
  const sOffres = section('reglages-offres', 'Offres', 'briefcase', 'Une offre archivée reste lisible sur les anciennes fiches.');
  const listeOffres = h('div', { class: 'liste-reglages' });
  sOffres.append(listeOffres, formulaireAjout('Nom de la nouvelle offre', 'Ajouter une offre', async (nom) => {
    const base = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'offre';
    let id = base;
    let n = 2;
    while (D.etat.offres.some((o) => o.id === id)) id = `${base}_${n++}`;
    await D.enregistrerOffres([...D.etat.offres, { id, nom, actif: true }]);
    toast(`Offre "${nom}" ajoutée`);
  }));

  const sSecteurs = section('reglages-secteurs', 'Secteurs', 'users');
  const listeSecteurs = h('div', { class: 'liste-reglages' });
  sSecteurs.append(listeSecteurs, formulaireAjout('Nouveau secteur', 'Ajouter', async (v) => {
    if (D.etat.secteurs.includes(v)) return;
    await D.enregistrerListes({ secteurs: [...D.etat.secteurs, v] });
  }));

  const sSources = section('reglages-sources', 'Sources', 'sparkles');
  const listeSources = h('div', { class: 'liste-reglages' });
  sSources.append(listeSources, formulaireAjout('Nouvelle source', 'Ajouter', async (v) => {
    if (D.etat.sources.some((x) => L.normaliserNom(x) === L.normaliserNom(v))) { toast(`La source « ${v} » existe déjà (la casse et les accents ne comptent pas).`, { type: 'erreur' }); return; }
    await D.enregistrerListes({ sources: [...D.etat.sources, v] });
  }));

  const sFiltres = section('reglages-filtres', 'Filtres enregistrés', 'bookmark', 'Tes filtres à toi (ils ne sont pas partagés avec l’équipe). Crée un filtre depuis une liste (Personnes, Organisations, Affaires, Projets) avec la liste « Filtre » ou le bouton « Enregistrer ce filtre » de la fenêtre Filtres.');
  const listeFiltres = h('div', { class: 'liste-reglages' });
  sFiltres.append(listeFiltres);

  const sEtiquettes = section('reglages-etiquettes', 'Étiquettes', 'tag', 'Elles se créent aussi à la volée depuis n’importe quel champ « Étiquettes ».');
  const listeEtiquettes = h('div', { class: 'liste-reglages' });
  sEtiquettes.append(listeEtiquettes, formulaireAjout('Nouvelle étiquette', 'Ajouter', async (v) => { await D.creerEtiquette(v); }));

  const sDebut = section('reglages-debut', 'Début d’activité', 'calendar', 'Le graphique du chiffre d’affaires part de ce mois et ne montre jamais les mois d’avant.');
  const debut = h('input', { type: 'month', class: 'champ champ-mois', 'aria-label': 'Mois de début d’activité',
    onchange: async (e) => {
      if (!/^\d{4}-\d{2}$/.test(e.target.value)) { e.target.value = D.etat.reglages.debutActivite; return; }
      await D.enregistrerReglages({ debutActivite: e.target.value });
      toast('Début d’activité enregistré');
    } });
  sDebut.append(debut);

  // Visible seulement si l'option « Créer un dossier dans Google Drive » est allumée : les sous-dossiers que « Créer un dossier dans Google Drive » crée dans chaque dossier de projet.
  const sProjets = section('reglages-projets', 'Dossiers de projets dans Google Drive', 'folder-plus', 'Les sous-dossiers créés dans chaque dossier. Le dossier parent se règle dans Options, sous la case.');
  const etatGoogle = h('p', { class: 'aide', 'data-role': 'etat-google' });
  const listeSousDossiers = h('div', { class: 'liste-reglages', 'data-role': 'sous-dossiers' });
  const enregistrerSousDossiers = async (noms) => {
    const { liste, erreur } = nettoyerSousDossiers(noms);
    if (erreur) { toast(erreur, { type: 'erreur' }); return false; }
    await D.enregistrerReglages({ sousDossiersDrive: liste });
    return true;
  };
  sProjets.append(
    etatGoogle,
    h('h3', { class: 'sous-titre' }, 'Sous-dossiers de chaque projet'),
    listeSousDossiers,
    formulaireAjout('Nouveau sous-dossier (ex. Contrat, Livrables)', 'Ajouter', async (v) => { await enregistrerSousDossiers([...(D.etat.reglages.sousDossiersDrive || []), v]); }));

  // Taille maximale d'un fichier de l'onglet « Documents » : réglage de l'espace, lu avec son défaut sans rien écrire ; seul un éditeur le change (les règles Firestore refusent un lecteur).
  const sFichiers = section('reglages-fichiers', 'Documents : taille des fichiers', 'file-text', `Taille maximale d’un fichier ajouté dans l’onglet Documents d’une affaire ou d’un projet (de ${TAILLE_MIN_MO} à ${TAILLE_MAX_REGLAGE_MO} Mo, ${TAILLE_DEFAUT_MO} par défaut).`);
  const champTaille = h('input', { type: 'text', inputmode: 'decimal', class: 'champ champ-court', 'aria-label': 'Taille maximale d’un fichier (Mo)', 'data-role': 'taille-max-fichier' });
  const aideTaille = h('p', { class: 'aide', 'data-role': 'aide-taille-fichier' });
  const erreurTaille = h('p', { class: 'erreur', role: 'alert', hidden: true, 'data-role': 'erreur-taille-fichier' });
  const valeurTaille = () => (typeof D.etat.reglages.tailleMaxFichierMo === 'number' ? D.etat.reglages.tailleMaxFichierMo : TAILLE_DEFAUT_MO);
  const majAideTaille = () => {
    aideTaille.textContent = valeurTaille() > PLAFOND_APPEL_MO ? `Pour l’instant, un fichier de plus de ${PLAFOND_APPEL_MO} Mo ne peut pas être envoyé : l’envoi direct n’est pas encore disponible. La limite appliquée est donc de ${PLAFOND_APPEL_MO} Mo.` : '';
  };
  const enregistrerTaille = async () => {
    const r = validerReglageTaille(champTaille.value);
    erreurTaille.hidden = r.ok;
    if (!r.ok) { erreurTaille.textContent = r.erreur; champTaille.setAttribute('aria-invalid', 'true'); return; }
    champTaille.removeAttribute('aria-invalid');
    if (r.valeur === valeurTaille()) { champTaille.value = String(r.valeur).replace('.', ','); return; }
    try {
      await D.enregistrerReglages({ tailleMaxFichierMo: r.valeur });
      toast('Taille maximale enregistrée');
    } catch (e) {
      console.warn(e);
      toast('Enregistrement impossible', { type: 'erreur' });
    }
  };
  champTaille.addEventListener('change', enregistrerTaille);
  champTaille.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); enregistrerTaille(); } });
  sFichiers.append(h('div', { class: 'ligne-ajout' }, champTaille, h('span', {}, 'Mo')), erreurTaille, aideTaille);

  const sExport = section('reglages-export', 'Sauvegarde', 'download', 'Télécharge toutes tes données (personnes, organisations, affaires, activités, notes, historique) dans un fichier.');
  const infoExport = h('p', { class: 'aide', 'data-role': 'dernier-export' });
  sExport.append(h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'exporter-tout', onclick: () => exporterToutesLesDonnees() }, icone('download', { taille: 16 }), 'Exporter mes données'), infoExport);

  // Date du dernier export des contacts : modifiable (reculer pour renvoyer des contacts, vider pour tout renvoyer).
  const dateContacts = h('input', { type: 'date', class: 'champ', 'aria-label': 'Date du dernier export des contacts', 'data-role': 'date-export-contacts',
    onchange: (e) => { if (!e.target.validity.badInput) enregistrerDateContacts(e.target.value); },
    // Vidée case après case, la date passe de « à moitié écrite » à « vide » sans « change » : on le voit à la touche d'effacement. Jamais sur un champ resté vide tout seul.
    onkeydown: (e) => { if ((e.key === 'Backspace' || e.key === 'Delete') && (e.target.value || e.target.validity.badInput)) dateEnCoursDEffacement = true; },
    onkeyup: (e) => { if (dateEnCoursDEffacement && !e.target.value && !e.target.validity.badInput) { dateEnCoursDEffacement = false; enregistrerDateContacts(''); } },
    onblur: (e) => {
      dateEnCoursDEffacement = false;
      if (e.target.validity.badInput) e.target.value = dateContactsEnregistree(); // quittée à moitié écrite : la date enregistrée revient
    } });
  let dateEnCoursDEffacement = false;
  const dateContactsEnregistree = () => {
    const d = L.versDate(D.etat.reglages.dernierExportContacts);
    return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
  };
  async function enregistrerDateContacts(valeur) {
    if (valeur === dateContactsEnregistree()) return;
    await D.enregistrerReglages({ dernierExportContacts: valeur ? new Date(`${valeur}T00:00:00`) : null });
    toast(valeur ? 'Date enregistrée' : 'Date effacée : le prochain export renverra tous les contacts');
  }
  const viderDateContacts = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'data-action': 'vider-date-export-contacts',
    onclick: async () => { await D.enregistrerReglages({ dernierExportContacts: null }); toast('Date effacée : le prochain export renverra tous les contacts'); } }, 'Tout renvoyer');
  sExport.append(
    h('label', { class: 'ligne-export-contacts' }, h('span', {}, 'Dernier export des contacts'), dateContacts, viderDateContacts),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'exporter-contacts', 'data-lecteur-permis': '', onclick: async () => (await import('./export-contacts.js')).ouvrirExportContacts() } /* à la demande : rien de plus au démarrage */, icone('download', { taille: 16 }), 'Exporter les contacts')),
    h('p', { class: 'aide' }, 'Des fiches de contact pour ton téléphone. « Seulement les modifications » envoie les contacts créés ou modifiés depuis cette date : recule-la pour en renvoyer plus, ou efface-la pour tout renvoyer.'));

  const config = sectionsConfiguration({ avecProjets });

  const sections = [...config.elements, sOffres, sSecteurs, sSources, sEtiquettes, sFiltres, sDebut, sProjets, sFichiers, sExport];
  page.append(...sections);

  function ligneOffre(o, i, liste) {
    const nom = h('input', { type: 'text', class: 'champ', value: o.nom, 'aria-label': `Nom de l'offre ${o.nom}`,
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!v) { e.target.value = o.nom; return; }
        D.enregistrerOffres(liste.map((x) => (x.id === o.id ? { ...x, nom: v } : x)));
      } });
    const deplacer = (j) => {
      const copie = [...liste];
      [copie[i], copie[j]] = [copie[j], copie[i]];
      D.enregistrerOffres(copie);
    };
    return h('div', { class: `ligne-reglage ${o.actif === false ? 'archivee' : ''}`, dataset: { offre: o.id } },
      nom,
      o.actif === false ? h('span', { class: 'badge' }, 'Archivée') : null,
      h('div', { class: 'groupe-boutons' },
        boutonIcone('arrow-up', 'Monter', () => deplacer(i - 1), i === 0),
        boutonIcone('arrow-down', 'Descendre', () => deplacer(i + 1), i === liste.length - 1),
        o.actif === false
          ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => D.enregistrerOffres(liste.map((x) => (x.id === o.id ? { ...x, actif: true } : x))) }, icone('archive-restore', { taille: 14 }), 'Réactiver')
          : h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => D.enregistrerOffres(liste.map((x) => (x.id === o.id ? { ...x, actif: false } : x))) }, icone('archive', { taille: 14 }), 'Archiver')));
  }

  function ligneValeur(cle, valeur, i, liste) {
    const champ = h('input', { type: 'text', class: 'champ', value: valeur, 'aria-label': `Renommer ${valeur}`,
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!v || liste.includes(v)) { e.target.value = valeur; return; }
        D.enregistrerListes({ [cle]: liste.map((x, j) => (j === i ? v : x)) });
      } });
    return h('div', { class: 'ligne-reglage' }, champ,
      h('div', { class: 'groupe-boutons' },
        boutonIcone('trash-2', `Retirer ${valeur}`, () => retirerAvecAnnulation({
          titre: 'Retirer de la liste', message: `"${valeur}" ne sera plus proposé. Les fiches existantes gardent leur valeur.`,
          faire: () => D.enregistrerListes({ [cle]: liste.filter((x) => x !== valeur) }), defaire: () => D.enregistrerListes({ [cle]: F.remettreALaPlace(D.etat[cle], valeur, i) }), messageFait: `« ${valeur} » retiré` }))));
  }

  function ligneSousDossier(nom, i, liste) {
    const champ = h('input', { type: 'text', class: 'champ', value: nom, 'aria-label': `Renommer le sous-dossier ${nom}`, maxlength: '200',
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!v) { e.target.value = nom; return; }
        enregistrerSousDossiers(liste.map((x, j) => (j === i ? v : x)));
      } });
    const deplacer = (j) => { const copie = [...liste]; [copie[i], copie[j]] = [copie[j], copie[i]]; enregistrerSousDossiers(copie); };
    return h('div', { class: 'ligne-reglage', dataset: { sousDossier: nom } }, champ,
      h('div', { class: 'groupe-boutons' },
        boutonIcone('arrow-up', 'Monter', () => deplacer(i - 1), i === 0),
        boutonIcone('arrow-down', 'Descendre', () => deplacer(i + 1), i === liste.length - 1),
        boutonIcone('trash-2', `Retirer ${nom}`, () => retirerAvecAnnulation({
          titre: 'Retirer ce sous-dossier ?', message: `« ${nom} » ne sera plus créé dans les prochains dossiers. Les dossiers déjà créés ne changent pas.`,
          faire: () => enregistrerSousDossiers(liste.filter((_, j) => j !== i)), defaire: () => enregistrerSousDossiers(F.remettreALaPlace(D.etat.reglages.sousDossiersDrive || [], nom, i)), messageFait: `« ${nom} » retiré` }))));
  }

  function ligneEtiquette(e, i, liste) {
    const nom = h('input', { type: 'text', class: 'champ', value: e.nom, 'aria-label': `Renommer l'étiquette ${e.nom}`,
      onchange: (ev) => {
        const v = ev.target.value.trim();
        if (!v) { ev.target.value = e.nom; return; }
        D.enregistrerEtiquettes(liste.map((x) => (x.id === e.id ? { ...x, nom: v } : x)));
      } });
    const couleur = h('input', { type: 'color', class: 'champ-couleur', value: e.couleur || '#b98ee0', 'aria-label': `Couleur de l'étiquette ${e.nom}`,
      onchange: (ev) => D.enregistrerEtiquettes(liste.map((x) => (x.id === e.id ? { ...x, couleur: ev.target.value } : x))) });
    return h('div', { class: 'ligne-reglage', dataset: { etiquette: e.id } }, couleur, nom,
      h('div', { class: 'groupe-boutons' },
        boutonIcone('trash-2', `Retirer ${e.nom}`, () => retirerAvecAnnulation({
          titre: 'Retirer l’étiquette', message: `« ${e.nom} » sera retirée de la liste. Les fiches qui l’utilisent n’affichent plus cette étiquette.`,
          faire: () => D.enregistrerEtiquettes(liste.filter((x) => x.id !== e.id)), defaire: () => D.enregistrerEtiquettes(F.remettreALaPlace(D.etat.etiquettes, e, i)), messageFait: `« ${e.nom} » retirée` }))));
  }

  function ligneFiltre(f) {
    return h('div', { class: 'ligne-reglage', dataset: { filtre: f.id } },
      h('span', { class: 'nom-filtre' }, icone('bookmark', { taille: 14 }), f.nom, h('span', { class: 'aide' }, ` · ${{ personnes: 'Personnes', organisations: 'Organisations', projets: 'Projets' }[f.liste] ?? 'Affaires'}`)),
      h('div', { class: 'groupe-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'renommer-filtre' }, onclick: async () => {
          await demanderTexte('Renommer le filtre', { libelle: 'Nom du filtre', valeur: f.nom, enregistrer: async (nom) => {
            const erreur = F.erreurNom(nom, F.filtresVisibles(D.etat.filtres, F.listeDuFiltre(f), D.compteCourant()?.email), f.id);
            if (erreur) { toast(erreur, { type: 'erreur' }); return false; }
            try { await D.enregistrerFiltres(F.renommerFiltre(D.etat.filtres, f.id, nom)); toast('Filtre renommé'); return true; } catch (e) { console.warn(e); toast('Enregistrement impossible', { type: 'erreur' }); return false; }
          } });
        } }, icone('pencil', { taille: 14 }), 'Renommer'),
        h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'supprimer-filtre' }, onclick: () => {
          const avant = D.etat.filtres;
          return retirerAvecAnnulation({ titre: 'Supprimer le filtre', message: F.messageSuppression(f.nom), libelleOk: 'Supprimer le filtre', danger: true,
            faire: () => D.enregistrerFiltres(avant.filter((x) => x.id !== f.id)), defaire: () => D.enregistrerFiltres(F.remettreALaPlace(D.etat.filtres, f, avant.findIndex((x) => x.id === f.id))), messageFait: 'Filtre supprimé' });
        } }, icone('trash-2', { taille: 14 }), 'Supprimer')));
  }

  function rafraichir() {
    // Chaque liste se réécrit en entier : tant que la base n’a pas répondu avec les réglages enregistrés, on ne peut rien toucher (même apparence), sinon le vide les remplacerait.
    sections.forEach((s) => { s.inert = !D.etat.parametresLus; });
    sProjets.hidden = !avecProjets || !D.etat.config.options.boutonsDepot;
    config.rafraichir();
    etatGoogle.textContent = googleDisponible() ? 'Google Drive est branché.' : 'Google Drive n’est pas encore branché : l’identifiant client Google manque (guide pas à pas : docs/google-drive.md). Les boutons Google restent cachés sur les fiches.';
    redessinerEnGardantLaCase(dessinerListes);
    if (document.activeElement !== champTaille) { champTaille.value = String(valeurTaille()).replace('.', ','); majAideTaille(); }
    if (document.activeElement !== debut) debut.value = D.etat.reglages.debutActivite || '';
    if (document.activeElement !== dateContacts) dateContacts.value = dateContactsEnregistree();
    infoExport.textContent = D.etat.reglages.dernierExport ? `Dernier export : ${L.formatDateHeure(D.etat.reglages.dernierExport)}` : 'Aucun export pour le moment.';
  }

  // Les listes se redessinent à chaque retour de la base : la case qui a le curseur le garde, avec ce qu'on est en train d'y taper.
  // (Les sections sont déplacées dans la page des Réglages par la coque : `page` ne les contient plus.)
  let enDessin = false;
  const listes = [listeSousDossiers, listeOffres, listeSecteurs, listeSources, listeEtiquettes];
  // Retirer du document une case en cours de frappe déclenche « change » : il écrirait la liste d’avant par-dessus la nouvelle. La frappe est reposée ensuite.
  for (const l of listes) l.addEventListener('change', (e) => { if (enDessin) e.stopPropagation(); }, true);
  function redessinerEnGardantLaCase(dessiner) {
    const actif = document.activeElement;
    const liste = listes.find((l) => l.contains(actif) && actif.matches('input'));
    const cases = () => [...liste.querySelectorAll('input')];
    const rang = liste ? cases().indexOf(actif) : -1;
    const tape = liste && actif.value !== actif.dataset.rendu ? actif.value : null;
    const selection = liste ? [actif.selectionStart, actif.selectionEnd] : null;
    enDessin = true;
    dessiner();
    for (const l of listes) for (const c of l.querySelectorAll('input')) c.dataset.rendu = c.value;
    enDessin = false;
    if (!liste) return;
    const meme = cases().find((c) => c.type === actif.type && c.getAttribute('aria-label') === actif.getAttribute('aria-label'));
    const enPlace = cases()[rang]; // ligne renommée (son libellé change) : la même place, si rien n’y est en attente
    const cible = meme ?? (tape === null || enPlace?.value === tape ? enPlace : null); // ligne disparue avec une frappe en cours : on ne la reporte pas sur une autre
    if (!cible) return;
    cible.focus({ preventScroll: true });
    if (tape !== null && cible.value !== tape) reposer(cible, tape);
    if (selection[0] !== null) cible.setSelectionRange(...selection);
  }

  /** Une valeur reposée par le code ne déclenche pas « change » en quittant la case : on le déclenche nous-mêmes. */
  function reposer(champ, valeur) {
    champ.value = valeur;
    let signale = false;
    champ.addEventListener('change', () => { signale = true; });
    champ.addEventListener('blur', () => { if (!signale && !enDessin && champ.value !== champ.dataset.rendu) champ.dispatchEvent(new Event('change')); }, { once: true });
  }

  function dessinerListes() {
    remplir(listeSousDossiers, ...(D.etat.reglages.sousDossiersDrive || []).map((nom, i, liste) => ligneSousDossier(nom, i, liste)));
    if (!(D.etat.reglages.sousDossiersDrive || []).length) listeSousDossiers.append(h('p', { class: 'vide-discret' }, 'Aucun sous-dossier : seul le dossier du projet est créé.'));
    remplir(listeOffres, ...D.etat.offres.map((o, i, l) => ligneOffre(o, i, l)));
    remplir(listeSecteurs, ...D.etat.secteurs.map((v, i, l) => ligneValeur('secteurs', v, i, l)));
    remplir(listeSources, ...D.etat.sources.map((v, i, l) => ligneValeur('sources', v, i, l)));
    remplir(listeEtiquettes, ...D.etat.etiquettes.map((e, i, l) => ligneEtiquette(e, i, l)));
    const mesFiltres = D.etat.filtres.filter((f) => F.estAMoi(f, D.compteCourant()?.email)); // un filtre est à la personne seule (29/11/2026) ; un ancien filtre sans propriétaire reste visible
    remplir(listeFiltres, ...mesFiltres.map(ligneFiltre));
    if (!mesFiltres.length) listeFiltres.append(h('p', { class: 'vide-discret' }, 'Aucun filtre enregistré.'));
  }
  rafraichir();
  const arrets = [D.surChangement(rafraichir), PD.surChangement(rafraichir)];
  return () => arrets.forEach((f) => f());
}
