// Code partagé des modules Achats. Réglages > Achats > « Noms du client sur les factures » (PR AL, 15/12/2026 ; dessin validé par Jérôme le 15/12/2026, 6 pages) :
// le nom légal de l'espace (lu dans Mon espace, lecture seule) et jusqu'à 10 « autres noms » (alias) sous lesquels le client est écrit sur ses factures.
// La liste vient de la mémoire de l'écran (`identiteEcranBrut()`, remplie à la connexion), le nom légal de `lireIdentiteLegale()`. La porte n'est interrogée que pour savoir
// si ce compte peut modifier (`alias_client_lire`) et pour écrire (`alias_client_ajouter`, `_modifier`, `_retirer`) : c'est le serveur qui contrôle la personne.
// Porte absente ou en panne : la liste et le nom légal restent, sans aucun bouton. Saisie, confirmation et erreurs DANS la carte (aucune fenêtre, aucun toast).
// Les textes sont rangés par code dans alias-saisie.js : l'écran choisit toujours son texte d'après le code, jamais d'après un message reçu.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { identiteEcranBrut, remplacerAliasEcran } from '../../os/comptes-maison.js';
import { verifierAlias, doublonDe, texteAlias, nomRange, sirenLisible, ALIAS_MAX, ALIAS_LONGUEUR_MAX, TEXTES_ALIAS } from './alias-saisie.js';

export const ID_SECTION_ALIAS = 'reglages-alias-client';
export const TITRE_ALIAS = 'Noms du client sur les factures';
export const AIDE_ALIAS = 'Le nom tel qu’il est écrit sur certaines factures. Une facture adressée à ce nom passera au vert.';
export const AIDE_SAISIE_ALIAS = 'Écris le nom exactement comme sur la facture (forme juridique comprise : SARL, SAS…). Majuscules, accents, espaces et tirets ne comptent pas. 120 caractères au plus.';
export const RAISON_LEGALE_VIDE = 'Non renseigné : remplis l’identité légale dans Réglages > Mon espace.';
export const RAISON_LEGALE_ILLISIBLE = 'Pas disponible pour l’instant : l’identité légale n’a pas pu être lue. Recharge la page dans un instant.';
export const TEXTE_AUCUN_ALIAS = 'Aucun autre nom déclaré.';

/** Les noms à montrer : les textes de la liste brute, rangés (une entrée mal formée n'est pas montrée). */
const nomsDe = (brut) => (Array.isArray(brut) ? brut.filter((n) => typeof n === 'string' && nomRange(n)).map(nomRange) : []);

async function porte(nom, corps = {}) {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  return a.clientBase().action(nom, corps);
}
const lireLegale = async () => (await import('../../os/identite-legale-donnees.js')).lireIdentiteLegale();

/** Ajoute la carte à `page` (tous les comptes ; boutons seulement si la porte dit « peut modifier »). `lecture` : compte lecteur (aucun bouton). Rend la section. */
export function reglagesAliasClient(page, { lecture = false } = {}, { lirePorte = porte, lireIdentite = lireLegale } = {}) {
  let brut = identiteEcranBrut()?.alias;   // la liste telle qu'elle est rangée : le compteur et le plafond de 10 la comptent ENTIÈRE, comme le serveur (relecture Fable 6)
  let liste = nomsDe(brut);
  const nombre = () => (Array.isArray(brut) ? brut.length : 0);
  let peut = false;
  let edition = null; // null | { mode: 'ajout' } | { mode: 'modif', index } | { mode: 'retrait', index }
  let saisie = '';
  let erreur = '';
  let envoi = false;

  const caseLegale = (role) => h('dd', { dataset: { role } }, 'Lecture…');
  const raison = caseLegale('raison-sociale');
  const siren = caseLegale('siren');
  const compteur = h('p', { class: 'alias-sous-titre', dataset: { role: 'alias-compteur' } });
  const zoneListe = h('div', { class: 'alias-liste', dataset: { role: 'alias-liste' } });
  // Raccourci court (« Noms du client ») : avec le titre entier, les quatre pastilles de Réglages > Achats passaient sur deux lignes à 1280 px (relecture Fable 5).
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_ALIAS, dataset: { raccourciTitre: 'Noms du client' } },
    h('h2', {}, icone('building-2', { taille: 18 }), TITRE_ALIAS),
    h('p', { class: 'aide' }, AIDE_ALIAS),
    h('p', { class: 'alias-sous-titre' }, 'Nom légal (lu dans Mon espace)'),
    h('dl', { class: 'alias-legal', dataset: { role: 'alias-legal' } }, h('dt', {}, 'Raison sociale'), raison, h('dt', {}, 'SIREN'), siren),
    h('p', { class: 'alias-lien' }, h('a', { href: lien('reglages/espace/reglages-identite-legale'), dataset: { role: 'alias-modifier-legal' } }, 'Modifier dans Mon espace ›')),
    compteur, zoneListe);
  page.append(sec);

  const remplirLegale = (dd, valeur, nom, raisonManque) => dd.replaceChildren(valeur ? valeur : valeurManquante(raisonManque, nom));
  lireIdentite().then((v) => {
    remplirLegale(raison, String(v?.raison_sociale ?? '').trim(), 'Raison sociale', RAISON_LEGALE_VIDE);
    remplirLegale(siren, sirenLisible(String(v?.siren ?? '').trim()), 'SIREN', RAISON_LEGALE_VIDE);
  }).catch(() => {
    remplirLegale(raison, '', 'Raison sociale', RAISON_LEGALE_ILLISIBLE);
    remplirLegale(siren, '', 'SIREN', RAISON_LEGALE_ILLISIBLE);
  });

  const ouvrir = (e) => { edition = e; erreur = ''; envoi = false; saisie = e.mode === 'modif' ? liste[e.index] : ''; dessiner(); };
  const fermer = () => { edition = null; erreur = ''; envoi = false; saisie = ''; dessiner(); };

  /** Envoie un geste à la porte ; succès : la liste rendue par la porte devient celle de l'écran ET de la mémoire (pastilles, Examiner). Échec : le texte du code, la saisie reste. */
  async function envoyer(action, corps) {
    envoi = true;
    dessiner();
    try {
      const r = await lirePorte(action, corps);
      if (!Array.isArray(r?.alias)) throw Object.assign(new Error('réponse sans liste'), { codeServeur: null });
      remplacerAliasEcran(r.alias);
      brut = r.alias;
      liste = nomsDe(r.alias);
      fermer();
    } catch (e) {
      const code = typeof e?.codeServeur === 'string' ? e.codeServeur : null;
      erreur = texteAlias(code, typeof e?.detail === 'string' ? e.detail : '');
      envoi = false;
      dessiner();
    }
  }
  function enregistrer() {
    if (envoi) return;
    const ancien = edition?.mode === 'modif' ? liste[edition.index] : null;
    const code = verifierAlias(saisie, { liste, ancien });
    if (code) { erreur = texteAlias(code, doublonDe(saisie, { liste, ancien }) ?? ''); dessiner(); return; }
    if (ancien !== null) envoyer('alias_client_modifier', { ancien, nom: saisie });
    else envoyer('alias_client_ajouter', { nom: saisie });
  }

  /** Le champ de saisie (ajout sous la liste, ou à la place d'une ligne en modification). */
  function formulaire() {
    const champ = h('input', { type: 'text', class: `champ alias-champ${erreur ? ' alias-champ-erreur' : ''}`, maxlength: String(ALIAS_LONGUEUR_MAX), autocomplete: 'off', spellcheck: 'false',
      'aria-label': edition.mode === 'modif' ? 'Modifier l’autre nom' : 'Nouvel autre nom', 'aria-invalid': erreur ? 'true' : null, dataset: { role: 'alias-champ' } });
    champ.value = saisie;
    const bouton = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-alias' }, disabled: envoi || !saisie.trim() }, '✓ Enregistrer');
    champ.addEventListener('input', () => { saisie = champ.value; bouton.disabled = envoi || !saisie.trim(); });
    champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); enregistrer(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); }
    });
    bouton.addEventListener('click', enregistrer);
    const bloc = h('div', { class: 'alias-saisie', dataset: { role: 'alias-saisie' } },
      champ,
      erreur ? h('p', { class: 'alias-erreur', role: 'alert', dataset: { role: 'alias-erreur' } }, erreur) : null,
      h('p', { class: 'aide' }, AIDE_SAISIE_ALIAS),
      h('div', { class: 'groupe-boutons' }, bouton,
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'annuler-alias' }, disabled: envoi, onclick: fermer }, 'Annuler')));
    queueMicrotask(() => { if (champ.isConnected) { champ.focus(); champ.setSelectionRange(champ.value.length, champ.value.length); } });
    return bloc;
  }

  function confirmation(index) {
    const nom = liste[index];
    return h('div', { class: 'alias-retrait', dataset: { role: 'alias-retrait' } },
      h('p', { class: 'alias-question' }, `Retirer « ${nom} » ?`),
      erreur ? h('p', { class: 'alias-erreur', role: 'alert', dataset: { role: 'alias-erreur' } }, erreur) : null,
      h('div', { class: 'groupe-boutons' },
        h('button', { type: 'button', class: 'bouton alias-bouton-retirer', dataset: { action: 'confirmer-retrait-alias' }, disabled: envoi, onclick: () => envoyer('alias_client_retirer', { nom }) }, 'Retirer'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'annuler-alias' }, disabled: envoi, onclick: fermer }, 'Annuler')));
  }

  function ligne(nom, index) {
    // Dessin, pages 4A et 5 : le crayon et la corbeille restent sur les AUTRES lignes pendant une saisie ou une confirmation ; un clic ferme ce qui est ouvert et ouvre le nouveau geste
    // (grisés seulement pendant un envoi).
    const boutons = peut && !lecture ? [
      h('button', { type: 'button', class: 'bouton-icone', title: 'Modifier', 'aria-label': `Modifier « ${nom} »`, disabled: envoi, dataset: { action: 'modifier-alias' }, onclick: () => ouvrir({ mode: 'modif', index }) }, icone('pencil', { taille: 16 })),
      h('button', { type: 'button', class: 'bouton-icone', title: 'Retirer', 'aria-label': `Retirer « ${nom} »`, disabled: envoi, dataset: { action: 'retirer-alias' }, onclick: () => ouvrir({ mode: 'retrait', index }) }, icone('trash-2', { taille: 16 })),
    ] : [];
    return h('div', { class: 'alias-ligne', dataset: { role: 'alias' } }, h('span', { class: 'alias-nom' }, nom), boutons.length ? h('span', { class: 'alias-gestes' }, ...boutons) : null);
  }

  function dessiner() {
    compteur.textContent = `Autres noms (${nombre()} sur ${ALIAS_MAX})`;
    const enfants = [];
    if (!liste.length) enfants.push(h('p', { class: 'alias-vide', dataset: { role: 'alias-vide' } }, TEXTE_AUCUN_ALIAS));
    liste.forEach((nom, i) => {
      if (edition?.mode === 'modif' && edition.index === i) enfants.push(formulaire());
      else if (edition?.mode === 'retrait' && edition.index === i) enfants.push(confirmation(i));
      else enfants.push(ligne(nom, i));
    });
    if (edition?.mode === 'ajout') enfants.push(formulaire());
    // « + Ajouter » caché seulement pendant un ajout ou une modification (dessin, page 4A) ; il reste pendant la confirmation d'un retrait (page 5).
    if (peut && !lecture && edition?.mode !== 'ajout' && edition?.mode !== 'modif') {
      const plein = nombre() >= ALIAS_MAX;
      enfants.push(h('div', { class: 'alias-ajouter' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'ajouter-alias' }, disabled: plein || envoi, onclick: () => ouvrir({ mode: 'ajout' }) }, '+ Ajouter un autre nom'),
        plein ? h('span', { class: 'aide', dataset: { role: 'alias-maximum' } }, TEXTES_ALIAS.alias_trop_nombreux) : null));
    }
    zoneListe.replaceChildren(...enfants);
  }

  dessiner();
  if (!lecture) {
    lirePorte('alias_client_lire', {}).then((r) => { peut = r?.peut_modifier === true; dessiner(); })
      .catch((e) => { console.warn('Achats : autres noms du client, droits illisibles', e?.codeServeur ?? e?.code); });
  }
  return sec;
}
