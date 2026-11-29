// Code partagé des modules Achats (A49, 29/11/2026) : LA fenêtre « Nouveau fournisseur » (bouton jaune « + Fournisseur » de l'écran Fournisseurs et du volet Factures).
// Champs : SIREN ou SIRET (obligatoire, clé contrôlée), nom, agence (ville), e-mail et IBAN (facultatifs), puis la case « Je viens de le vérifier avec lui au téléphone ».
// Dès qu'un numéro valide est tapé, l'annuaire officiel est interrogé (par la porte) : le nom et la ville se pré-remplissent s'ils sont vides ; sans réponse, rien n'est bloqué.
// Règle commune des fenêtres qui écrivent : un refus du serveur est dit dans la fenêtre, qui reste ouverte avec la saisie. SIREN déjà connu : le message et « Ouvrir sa fiche ».
// Aucune écriture ici : les gestes sont donnés (nouveau-fournisseur.js).
import { h, dialogue } from '../../os/ui.js';
import { feuilleCommune, MESSAGE_PAR_DEFAUT } from './fenetre-iban.js';
import { TITRE_NOUVEAU, LIBELLE_CREER, LIBELLE_CASE, AIDE_CASE, LIMITE_TEXTE, chiffresDe, numeroValide, texteAnnuaire, verifierNouveauFournisseur } from './nouveau-fournisseur.js';

export const LIBELLE_OUVRIR_FICHE = 'Ouvrir sa fiche';
/** Fable PR 831 (règle « ne rien perdre ») : le formulaire d'avant reste ouvert aux fournisseurs sans SIREN et aux agences dont le nom n'est pas la ville. */
export const LIBELLE_SANS_SIREN = 'Fournisseur sans SIREN (étranger, particulier)';

/**
 * Ouvre la fenêtre. `gestes` : { chercher(numero), creer(v) } (nouveau-fournisseur.js, creerGestesFournisseur) ;
 * `ouvrirExistant(id)` (facultatif) : montre le fournisseur déjà connu (SIREN en double) ; sans lui, seul le message est dit.
 * `sansSiren()` (facultatif) : ferme la fenêtre et ouvre le formulaire d'avant (fournisseur sans SIREN, nom d'agence libre) ; sans lui, pas de lien.
 * Rend une promesse : la réponse de la base après un succès ({ fournisseur_id, agence_id, saisie_id, etat_iban } et les valeurs saisies sous `saisie`), null si on ferme sans créer.
 */
export function fenetreNouveauFournisseur({ gestes, ouvrirExistant = null, sansSiren = null }) {
  feuilleCommune();
  let occupe = false;
  let resultat = null;
  let bouton = null;
  let fermer = () => {};
  let dernierCherche = '';
  let numeroRecherche = 0;
  const prerempli = { nom: null, ville: null }; // ce que l'annuaire a mis : il peut le remplacer tant que la personne n'y a pas touché

  const champ = (cle, libelle, attrs = {}) => h('input', { type: 'text', class: 'champ', 'aria-label': libelle, autocomplete: 'off', spellcheck: false, dataset: { champ: cle }, ...attrs });
  const numero = champ('numero-fournisseur', 'SIREN ou SIRET', { inputMode: 'numeric', maxLength: 20, placeholder: '9 ou 14 chiffres' });
  const nom = champ('nom-fournisseur', 'Nom', { maxLength: LIMITE_TEXTE, placeholder: 'Nom de l’entreprise' });
  const ville = champ('ville-fournisseur', 'Agence (ville)', { maxLength: LIMITE_TEXTE, placeholder: 'Ville de l’agence' });
  const email = champ('email-fournisseur', 'E-mail', { type: 'email', maxLength: 300, placeholder: 'compta@fournisseur.fr' });
  const iban = champ('iban-fournisseur', 'IBAN', { maxLength: 42, placeholder: 'FR76 …', autocapitalize: 'characters' });
  const caseTel = h('input', { type: 'checkbox', dataset: { champ: 'verifie-telephone' } });
  const annuaire = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'annuaire' } });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fenetre' } });
  const dire = (m) => { erreur.replaceChildren(...(m == null || m === '' ? [] : [m].flat())); erreur.hidden = !m; };
  const bloc = (libelle, element, aide = null) => h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, libelle), element, aide ? h('span', { class: 'aide' }, aide) : null);

  /** L'annuaire, une fois par numéro valide ; une réponse plus ancienne qu'un autre numéro tapé est ignorée. */
  async function chercher() {
    const n = chiffresDe(numero.value);
    if (n === dernierCherche || !numeroValide(n)) return;
    dernierCherche = n;
    const moi = ++numeroRecherche;
    annuaire.hidden = false;
    annuaire.textContent = 'Recherche dans l’annuaire officiel…';
    let r = null;
    try { r = await gestes.chercher(n); } catch { r = null; }
    if (moi !== numeroRecherche) return;
    annuaire.textContent = texteAnnuaire(r);
    if (r?.trouve === true) {
      if (r.nom && (!nom.value.trim() || nom.value === prerempli.nom)) { nom.value = r.nom; prerempli.nom = r.nom; }
      if (r.ville && (!ville.value.trim() || ville.value === prerempli.ville)) { ville.value = r.ville; prerempli.ville = r.ville; }
    }
  }
  /** Le numéro a changé : ce que l'annuaire avait mis (et que la personne n'a pas retouché) est vidé, pour ne jamais garder le nom de l'entreprise A sur l'entreprise B. */
  function oublierPrerempli() {
    if (prerempli.nom != null && nom.value === prerempli.nom) nom.value = '';
    if (prerempli.ville != null && ville.value === prerempli.ville) ville.value = '';
    prerempli.nom = null; prerempli.ville = null;
    dernierCherche = '';
    numeroRecherche += 1; // une réponse encore en route pour l'ancien numéro est ignorée
    annuaire.hidden = true; annuaire.textContent = '';
  }
  numero.addEventListener('input', () => {
    dire(null); // un numéro corrigé efface l'ancien refus
    if (chiffresDe(numero.value) !== dernierCherche && (prerempli.nom != null || prerempli.ville != null || dernierCherche)) oublierPrerempli();
    void chercher();
  });

  const contenu = h('div', { class: 'pile fenetre-fournisseur', dataset: { role: 'fenetre-fournisseur' } },
    bloc('SIREN ou SIRET', numero), annuaire,
    bloc('Nom', nom), bloc('Agence (ville)', ville),
    bloc('E-mail (facultatif)', email), bloc('IBAN (facultatif)', iban),
    h('label', { class: 'case case-fournisseur' }, caseTel, h('span', {}, LIBELLE_CASE)),
    h('p', { class: 'aide', dataset: { role: 'aide-case' } }, AIDE_CASE),
    erreur,
    typeof sansSiren === 'function' ? h('p', { class: 'aide' }, h('button', { type: 'button', class: 'lien-sans-siren', dataset: { action: 'sans-siren' }, onclick: () => { if (occupe) return; fermer(null); sansSiren(); } }, LIBELLE_SANS_SIREN)) : null);

  const saisie = () => ({ numero: numero.value, nom: nom.value, ville: ville.value, email: email.value, iban: iban.value, verifie: caseTel.checked });

  async function creer() {
    if (occupe) return false;
    const v = saisie();
    const probleme = verifierNouveauFournisseur(v);
    if (probleme) { dire(probleme); return false; }
    occupe = true; dire(null); bouton.disabled = true;
    try {
      resultat = { ...(await gestes.creer(v)), saisie: v };
    } catch (e) {
      occupe = false; bouton.disabled = false;
      const message = e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT;
      if (e?.code === 'fournisseur_existe' && e.detail && typeof ouvrirExistant === 'function') {
        dire([message, ' ', h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'ouvrir-fiche-existante' }, onclick: () => { fermer(null); ouvrirExistant(e.detail); } }, LIBELLE_OUVRIR_FICHE)]);
      } else dire(message);
      return false;
    }
    return true;
  }

  const promesse = dialogue({
    titre: TITRE_NOUVEAU, classe: 'dialogue-formulaire dialogue-fournisseur', contenu,
    peutFermer: () => !occupe,
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: LIBELLE_CREER, valeur: 'ok', style: 'principal', avantFermeture: creer }],
    auMontage: ({ boutons, fermer: f }) => {
      fermer = f;
      bouton = boutons[1];
      bouton.dataset.action = 'creer-fournisseur';
      requestAnimationFrame(() => numero.focus());
    },
  });
  return promesse.then((v) => (v === 'ok' ? resultat : null));
}
