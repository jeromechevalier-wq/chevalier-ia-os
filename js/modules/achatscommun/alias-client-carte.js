// Code partagé des modules Achats. Réglages > Achats > « Noms de l’entreprise sur les factures » (anciennement « Noms du client… ») (PR AL, 15/12/2026 ; dessin validé par Jérôme le 15/12/2026, 6 pages) :
// le nom légal de l'espace (lu dans Mon espace, lecture seule) et jusqu'à 10 « autres noms » (alias) sous lesquels le client est écrit sur ses factures.
// La liste vient de la mémoire de l'écran (`identiteEcranBrut()`, remplie à la connexion), le nom légal de `lireIdentiteLegale()`. La porte n'est interrogée que pour savoir
// si ce compte peut modifier (`alias_client_lire`) et pour écrire (`alias_client_ajouter`, `_modifier`, `_retirer`) : c'est le serveur qui contrôle la personne.
// Porte absente ou en panne : la liste et le nom légal restent, sans aucun bouton. Saisie, confirmation et erreurs DANS la carte (aucune fenêtre, aucun toast).
// Les textes sont rangés par code dans alias-saisie.js : l'écran choisit toujours son texte d'après le code, jamais d'après un message reçu.
// B7 (22/12/2026, dessin validé par le propriétaire) : même mise en page que « Noms de chantiers lus » : une table « Écrit sur la facture », « Retenu le » (date et origine :
// saisi à la main / depuis une facture), « Vu sur » (N factures), et la CORBEILLE commune (boutonCorbeille, avec confirmation dans la carte) ; plus de crayon ; plus de limite de 10 noms.
// Dates, origines et nombres de factures viennent de la porte (`alias_client_lire` avec `details: true`) ; absents ou illisibles : « – ⓘ » qui dit pourquoi.
import { h, icone, valeurManquante, boutonCorbeille } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { identiteEcranBrut, remplacerAliasEcran } from '../../os/comptes-maison.js';
import { verifierAlias, doublonDe, texteAlias, nomRange, sirenLisible, ALIAS_LONGUEUR_MAX } from './alias-saisie.js';

export const ID_SECTION_ALIAS = 'reglages-alias-client';
export const TITRE_ALIAS = 'Noms de l’entreprise sur les factures';   // B7 (relecture du 22/12) : un seul mot partout, « noms de l’entreprise »
export const AIDE_ALIAS = 'Le nom tel qu’il est écrit sur certaines factures. Une facture adressée à ce nom passera au vert.';
export const AIDE_SAISIE_ALIAS = 'Écris le nom exactement comme sur la facture (forme juridique comprise : SARL, SAS…). Majuscules, accents, espaces et tirets ne comptent pas. 120 caractères au plus.';
export const RAISON_LEGALE_VIDE = 'Non renseigné : remplis l’identité légale dans Réglages > Mon espace.';
export const RAISON_LEGALE_ILLISIBLE = 'Pas disponible pour l’instant : l’identité légale n’a pas pu être lue. Recharge la page dans un instant.';
export const TEXTE_AUCUN_ALIAS = 'Aucun autre nom déclaré.';
export const TEXTES_TABLE_ALIAS = Object.freeze({
  colEcrit: 'Écrit sur la facture',
  colRetenu: 'Retenu le',
  colVus: 'Vu sur',
  supprimer: 'Supprimer',
  main: 'saisi à la main',
  facture: 'accepté depuis une facture',   // A1 (22/12/2026) : bouton « Accepter ce nom » d'une facture
  ouvrirFacture: 'Ouvrir la facture',
  factureNonEnregistree: 'Facture d’origine non enregistrée.',
  factureIntrouvable: 'Facture d’origine introuvable.',
  factureOrigine: 'Facture d’origine',
  par: (compte) => `par ${compte}`,
  malgre: (libelle) => `malgré l’avertissement : ${libelle}`,
  dateNonEnregistree: 'Date non enregistrée.',
  detailsIndisponibles: 'Pas disponible pour l’instant : recharge la page dans un instant.',
});
/** A1 : le libellé court d'un avertissement passé (« malgré l'avertissement : … »), par risque (controles.js, RISQUES_NOM). Textes à remontrer au propriétaire (page 8). */
export const LIBELLES_AVERTISSEMENT = Object.freeze({
  adresse: 'adresse différente de Mon espace',
  marque: 'lecture peut-être inversée',
  forme: 'autre forme juridique',
  rouge: 'ni le nom ni l’adresse connus',
});
/** « 3 factures », « 1 facture », « 0 facture ». */
export const phraseFactures = (n) => { const k = Number.isFinite(Number(n)) ? Number(n) : 0; return `${k} facture${k > 1 ? 's' : ''}`; };
/** La date du jour où le nom a été retenu, JJ/MM/AAAA (null si elle est illisible). Même écriture que « Noms de chantiers lus ». */
export function jourRetenu(v) {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;
}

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
  let liste = nomsDe(identiteEcranBrut()?.alias);
  let peut = false;
  // B7 : null = pas encore lu (ou illisible) ; sinon { retenus: Map nom → { retenu_le, origine }, vus: { nom: n } | null }.
  let details = null;
  let edition = null; // null | { mode: 'ajout' } | { mode: 'retrait', index }
  let saisie = '';
  let erreur = '';
  let envoi = false;

  const caseLegale = (role) => h('dd', { dataset: { role } }, 'Lecture…');
  const raison = caseLegale('raison-sociale');
  const siren = caseLegale('siren');
  const compteur = h('p', { class: 'alias-sous-titre', dataset: { role: 'alias-compteur' } });
  const zoneListe = h('div', { class: 'alias-liste', dataset: { role: 'alias-liste' } });
  // Raccourci court (« Noms de l’entreprise ») : avec le titre entier, les quatre pastilles de Réglages > Achats passaient sur deux lignes à 1280 px (relecture Fable 5).
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_ALIAS, dataset: { raccourciTitre: 'Noms de l’entreprise' } },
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

  const ouvrir = (e) => { edition = e; erreur = ''; envoi = false; saisie = ''; dessiner(); };
  const fermer = () => { edition = null; erreur = ''; envoi = false; saisie = ''; dessiner(); };

  /** Envoie un geste à la porte ; succès : la liste rendue par la porte devient celle de l'écran ET de la mémoire (pastilles, Examiner). Échec : le texte du code, la saisie reste. */
  async function envoyer(action, corps) {
    envoi = true;
    dessiner();
    try {
      const r = await lirePorte(action, corps);
      if (!Array.isArray(r?.alias)) throw Object.assign(new Error('réponse sans liste'), { codeServeur: null });
      remplacerAliasEcran(r.alias);
      liste = nomsDe(r.alias);
      fermer();
      void lireDetails();
    } catch (e) {
      const code = typeof e?.codeServeur === 'string' ? e.codeServeur : null;
      erreur = texteAlias(code, typeof e?.detail === 'string' ? e.detail : '');
      envoi = false;
      dessiner();
    }
  }
  function enregistrer() {
    if (envoi) return;
    const code = verifierAlias(saisie, { liste });
    if (code) { erreur = texteAlias(code, doublonDe(saisie, { liste }) ?? ''); dessiner(); return; }
    envoyer('alias_client_ajouter', { nom: saisie });
  }

  /** Le champ de saisie (ajout, sous la liste). */
  function formulaire() {
    const champ = h('input', { type: 'text', class: `champ alias-champ${erreur ? ' alias-champ-erreur' : ''}`, maxlength: String(ALIAS_LONGUEUR_MAX), autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Nouvel autre nom', 'aria-invalid': erreur ? 'true' : null, dataset: { role: 'alias-champ' } });
    champ.value = saisie;
    const bouton = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-alias' }, disabled: envoi || !saisie.trim() }, '✓ Enregistrer');
    champ.addEventListener('input', () => { saisie = champ.value; bouton.disabled = envoi || !saisie.trim(); });
    champ.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); enregistrer(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!envoi) fermer(); } // pendant l'envoi, rien ne s'annule (comme le bouton « Annuler »)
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
      h('p', { class: 'alias-question' }, `Supprimer « ${nom} » ?`),
      erreur ? h('p', { class: 'alias-erreur', role: 'alert', dataset: { role: 'alias-erreur' } }, erreur) : null,
      h('div', { class: 'groupe-boutons' },
        h('button', { type: 'button', class: 'bouton alias-bouton-retirer', dataset: { action: 'confirmer-retrait-alias' }, disabled: envoi, onclick: () => envoyer('alias_client_retirer', { nom }) }, TEXTES_TABLE_ALIAS.supprimer),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'annuler-alias' }, disabled: envoi, onclick: fermer }, 'Annuler')));
  }

  const gestes = () => peut && !lecture;
  const pasDeDetails = () => TEXTES_TABLE_ALIAS.detailsIndisponibles;
  /**
   * « Retenu le » : la date et, dessous, l'origine ; un nom d'avant (sans date) : « – ⓘ Date non enregistrée. » et « saisi à la main » (seule façon d'ajouter un nom avant le 22/12/2026).
   * A1 : un nom accepté depuis une facture : « accepté depuis une facture » et le lien « Ouvrir la facture » (facture d'avant la PR : « – ⓘ Facture d'origine non enregistrée. » ;
   * facture supprimée : « – ⓘ Facture d'origine introuvable. ») ; dessous, « par <compte> » et, s'il y en a eu un, « malgré l'avertissement : … ».
   */
  function caseRetenu(nom) {
    if (!details || details.retenus === null) return valeurManquante(pasDeDetails(), TEXTES_TABLE_ALIAS.colRetenu);
    const r = details.retenus.get(nom);
    const jour = jourRetenu(r?.retenu_le);
    const T = TEXTES_TABLE_ALIAS;
    const parQui = typeof r?.par === 'string' && r.par ? T.par(r.par) : null;
    let origine;
    if (r?.origine === 'facture') {
      const facture = typeof r.facture_id !== 'string' || !r.facture_id ? valeurManquante(T.factureNonEnregistree, T.factureOrigine)
        : r.facture_existe === true ? h('a', { href: lien(`achatsfactures/examiner/${r.facture_id}`), dataset: { role: 'alias-ouvrir-facture' } }, T.ouvrirFacture)
          : valeurManquante(r.facture_existe === false ? T.factureIntrouvable : pasDeDetails(), T.factureOrigine);
      origine = [T.facture, ' · ', h('span', { dataset: { role: 'alias-facture' } }, facture)];
    } else origine = [T.main, ...(parQui ? [' · ', parQui] : [])];
    const malgre = r?.origine === 'facture' && LIBELLES_AVERTISSEMENT[r.avertissement] ? T.malgre(LIBELLES_AVERTISSEMENT[r.avertissement]) : null;
    return [jour ?? valeurManquante(T.dateNonEnregistree, T.colRetenu),
      h('small', { class: 'aide alias-origine', dataset: { role: 'alias-origine' } }, ...origine),
      r?.origine === 'facture' && (parQui || malgre) ? h('small', { class: 'aide alias-origine', dataset: { role: 'alias-par' } }, [parQui, malgre].filter(Boolean).join(' · ')) : null];
  }
  function caseVus(nom) {
    const n = details?.vus?.[nom];
    return Number.isFinite(n) ? phraseFactures(n) : valeurManquante(pasDeDetails(), TEXTES_TABLE_ALIAS.colVus);
  }

  function ligne(nom, index) {
    if (edition?.mode === 'retrait' && edition.index === index) return h('tr', { dataset: { role: 'alias-retrait-ligne' } }, h('td', { colspan: gestes() ? '4' : '3' }, confirmation(index)));
    // Dessin, page 5 (15/12) : la corbeille reste sur les AUTRES lignes pendant une saisie ou une confirmation ; un clic ferme ce qui est ouvert et ouvre le nouveau geste.
    return h('tr', { dataset: { role: 'alias' } },
      h('td', { class: 'alias-nom' }, nom),
      h('td', { dataset: { role: 'alias-retenu' } }, caseRetenu(nom)),
      h('td', { class: 'nombre', dataset: { role: 'alias-vus' } }, caseVus(nom)),
      gestes() ? h('td', {}, boutonCorbeille({ nom, action: 'retirer-alias', disabled: envoi, onclick: () => ouvrir({ mode: 'retrait', index }) })) : null);
  }

  function dessiner() {
    compteur.textContent = `Autres noms (${liste.length})`;
    const enfants = [];
    if (!liste.length) enfants.push(h('p', { class: 'alias-vide', dataset: { role: 'alias-vide' } }, TEXTE_AUCUN_ALIAS));
    else {
      const tete = h('tr', {}, h('th', { scope: 'col' }, TEXTES_TABLE_ALIAS.colEcrit), h('th', { scope: 'col' }, TEXTES_TABLE_ALIAS.colRetenu), h('th', { scope: 'col', class: 'nombre' }, TEXTES_TABLE_ALIAS.colVus),
        gestes() ? h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, TEXTES_TABLE_ALIAS.supprimer)) : null);
      enfants.push(h('table', { class: 'table-noms-retenus', dataset: { role: 'alias-table' } }, h('thead', {}, tete), h('tbody', {}, ...liste.map(ligne))));
    }
    if (edition?.mode === 'ajout') enfants.push(formulaire());
    // « + Ajouter » caché seulement pendant un ajout (dessin, page 4A) ; il reste pendant la confirmation d'une suppression (page 5). Plus de maximum (22/12/2026).
    if (gestes() && edition?.mode !== 'ajout') {
      enfants.push(h('div', { class: 'alias-ajouter' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'ajouter-alias' }, disabled: envoi, onclick: () => ouvrir({ mode: 'ajout' }) }, '+ Ajouter un autre nom')));
    }
    zoneListe.replaceChildren(...enfants);
  }

  /** B7 : dates, origines et nombres de factures (porte `alias_client_lire` avec `details`) ; la liste reçue est aussi celle de la porte. Échec : « – ⓘ », jamais d'erreur. */
  async function lireDetails() {
    try {
      const r = await lirePorte('alias_client_lire', { details: true });
      peut = r?.peut_modifier === true;
      // `retenus` null (journal illisible) : « – ⓘ Pas disponible pour l'instant… », jamais « Date non enregistrée » ni « saisi à la main » à tort (relecture Fable du 22/12).
      if (r && typeof r === 'object' && 'retenus' in r) {
        details = { retenus: Array.isArray(r.retenus) ? new Map(r.retenus.filter((x) => x && typeof x.nom === 'string').map((x) => [nomRange(x.nom), x])) : null, vus: r.vus && typeof r.vus === 'object' ? r.vus : null };
      }
    } catch (e) { console.warn('Achats : autres noms du client, droits illisibles', e?.codeServeur ?? e?.code); }
    dessiner();
  }

  dessiner();
  void lireDetails();   // aussi pour un compte en lecture seule : il voit les dates et les nombres, sans aucun bouton (relecture Fable du 22/12)
  return sec;
}
