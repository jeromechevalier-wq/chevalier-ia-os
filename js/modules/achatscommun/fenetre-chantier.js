// Fenêtre d'un chantier (création ou modification) du module Achats « Chantiers » (24/11/2026, PR 6) : le formulaire, et en modification les chiffres du budget
// (budget, accepté, en attente, reste, part du budget) tels que la base les donne. Aucun appel réseau ici : `enregistrer(champs)` est donné par l'écran et LÈVE une erreur
// (message du serveur, tel quel) si l'écriture est refusée : la fenêtre reste alors ouverte avec ce message.
// Le code (CH-0001…) ne se modifie jamais après la création (A40, décision de Jérôme du 29/11/2026 : « une clé vue par le client ») : en modification la case est grise,
// en lecture seule, et le navigateur n'envoie jamais de code. À la création, il reste saisissable et facultatif (vide = la base l'attribue) : décision prise seul,
// à confirmer par Jérôme (on ne perd pas une fonctionnalité sans son oui). La date de fin réelle est remplie par la base (« terminé ») et seulement affichée.
import { h, dialogue, champIntelligent, valeurManquante } from '../../os/ui.js';
import { fournirClients } from './clients-chantiers.js';
import { bulleCadenas } from './cadenas.js';
import { champClientFige } from './chantier-client.js';
import { PHRASE_CODE_CHANTIER, LIBELLE_CODE_CREATION } from './cles-metier.js';
import { lireMontant, montantPourChamp, PHRASE_RELIE_VENDU, PHRASE_MODE_ILLISIBLE, PHRASE_MONTANT_INVALIDE } from './vendu-chantier.js';
import { CHAMPS_VIDES, STATUTS_CHANTIER, champsDepuis, verifierChantier, dateFr, lignesChiffres, lignesChiffresAbsentes, largeurBarre, libelleNiveau, libelleStatutChantier, MESSAGE_ERREUR_PAR_DEFAUT, BULLE_INFO_LOGICIEL, vientDeLaBas } from './chantiers-logique.js';
import { BULLE_NOM_LOGICIEL } from './chantier-entete.js';

/**
 * Bloc des chiffres du budget (modification seulement). `chiffres` : la ligne de la vue de la base pour ce chantier, ou null ; `disponible` : la lecture des chiffres a réussi.
 * Règle du 02/12/2026 : une valeur qui manque s'écrit « – » suivi du ⓘ commun (la bulle dit pourquoi) ; le bloc ne disparaît jamais quand la lecture a réussi (ligne absente :
 * les cinq lignes en « – »). Lecture en panne : la phrase du bloc reste (message d'erreur d'un bloc, hors règle).
 */
export function blocChiffres({ chiffres, disponible }) {
  const dd = (l) => h('div', { class: 'chantier-chiffre', dataset: { chiffre: l.id } }, h('dt', {}, l.libelle), h('dd', {}, l.manque ? valeurManquante(l.manque, l.libelle) : l.valeur));
  const lignes = lignesChiffres(chiffres);
  if (!lignes) {
    if (!disponible) return h('p', { class: 'aide', role: 'status', dataset: { role: 'chantier-chiffres', etat: 'indisponible' } }, 'Les chiffres du budget ne sont pas disponibles pour l’instant. Tu peux quand même modifier le chantier.');
    return h('section', { class: 'chantier-chiffres', dataset: { role: 'chantier-chiffres', etat: 'absent' }, 'aria-label': 'Chiffres du budget' },
      h('dl', { class: 'chantier-chiffres-liste' }, lignesChiffresAbsentes().map(dd)));
  }
  const largeur = largeurBarre(chiffres);
  return h('section', { class: 'chantier-chiffres', dataset: { role: 'chantier-chiffres', etat: 'ok', niveau: chiffres.niveau ?? '' }, 'aria-label': 'Chiffres du budget' },
    h('dl', { class: 'chantier-chiffres-liste' }, lignes.map(dd)),
    largeur === null ? null : h('div', { class: 'chantier-barre', role: 'img', 'aria-label': `${lignes.find((l) => l.id === 'pct').valeur} du budget compté` }, h('span', { class: `chantier-barre-remplie niveau-${chiffres.niveau ?? 'ok'}`, style: { width: `${largeur}%` } })),
    // Q65 (relecture Fable de la PR 894) : l'absence de budget n'est dite qu'une fois, sur la ligne « Budget HT » ; pas de phrase de niveau qui la répète.
    libelleNiveau(chiffres.niveau) && chiffres.niveau !== 'budget_non_renseigne' && chiffres.budget_renseigne ? h('p', { class: 'aide', dataset: { role: 'niveau-budget' } }, libelleNiveau(chiffres.niveau)) : null);
}

/**
 * Ouvre la fenêtre. `chantier` : null = création. Renvoie une promesse : true si le chantier a été enregistré, sinon false (fermée).
 * `chantiers` (A42) : les chantiers déjà chargés par l'écran ; leurs clients sont proposés dans le champ « Client » dès 3 lettres (aucune lecture en plus).
 * `sansChiffres` : n'affiche pas le bloc des chiffres (ils sont sur la fiche de l'onglet du chantier) ; sans coque d'onglets, la fenêtre garde son bloc comme avant (repli : rien ne se perd).
 * `vendu` (L6, rentabilité montée) : null = pas de case « Vendu HT » ; sinon { mode: 'autonome' | 'relie' | null, initial, lu }. Case grisée avec sa raison quand le vendu ne se change pas ici ;
 * `enregistrer(champs, montant)` reçoit alors `montant` null (rien à envoyer), sinon le nombre tapé (0 = non renseigné).
 * `caseClient` (preparerCaseClient, chantier-client.js) : la case « Client » reliée aux personnes et organisations ; `enregistrer(champs, montant, liaison)` reçoit alors `liaison` = { champs, nom } (champs vide : rien sur le client).
 * @param {{ chantier: object | null, chiffres?: object | null, chiffresDisponibles?: boolean, chantiers?: object[], vendu?: object | null, enregistrer: (champs: object, montant: number | null) => Promise<void>, sansChiffres?: boolean }} p
 */
export async function fenetreChantier({ chantier, chiffres = null, chiffresDisponibles = false, chantiers = [], vendu = null, enregistrer, sansChiffres = false, caseClient = null }) {
  const creation = chantier === null;
  const c = { ...(creation ? CHAMPS_VIDES : champsDepuis(chantier)) };
  let enCours = false;
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'chantier-erreur' } });
  const probleme = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'chantier-probleme' } });
  let bouton = null;
  // « Vendu HT » : ni en mode relié, ni mode illisible, ni si le montant actuel n'a pas pu être lu (on n'écrase jamais ce qu'on n'a pas vu).
  const venduFige = !vendu ? null : vendu.mode === 'relie' ? PHRASE_RELIE_VENDU : vendu.mode === null ? PHRASE_MODE_ILLISIBLE : vendu.lu === false ? 'Le vendu n’a pas pu être lu : réessaie dans un instant.' : null;
  let texteVendu = vendu ? montantPourChamp(Number(vendu.initial) > 0 ? vendu.initial : null) : '';
  const montantSaisi = () => (!vendu || venduFige ? null : texteVendu.trim() === '' ? 0 : lireMontant(texteVendu));
  const venduInvalide = () => Boolean(vendu) && !venduFige && montantSaisi() === null;
  // Le statut d'un chantier relié vient du logiciel de chantier : il se montre, il ne se change pas ici.
  const statutDeLaBas = !creation && chantier.vient_de === 'logiciel';
  const nomDeLaBas = !creation && chantier.nom_de_la_bas === true; // 221 : le nom aussi
  // 223 : client, adresse et dates reçus : case grisée. Leur forme (longueur, ordre des dates) ne bloque pas l'enregistrement du reste.
  const deLaBas = (cle) => !creation && vientDeLaBas(chantier, cle);
  const fige = (cle) => (deLaBas(cle) ? { disabled: true, class: 'champ champ-fige' } : {});
  const aideDeLaBas = (cle) => (deLaBas(cle) ? h('span', { class: 'aide', dataset: { role: `aide-${cle}` } }, BULLE_INFO_LOGICIEL) : null);
  const aVerifier = () => ({ ...c, ...(deLaBas('client') ? { client: '' } : {}), ...(deLaBas('adresse') ? { adresse: '' } : {}),
    ...(deLaBas('date_debut') && deLaBas('date_fin_prevue') ? { date_debut: '', date_fin_prevue: '' } : {}) });

  // A42 : le client est un champ qui propose les clients déjà écrits sur les autres chantiers (dès 3 lettres) ; un nouveau nom se tape librement.
  const champClient = () => {
    if (caseClient?.element) return h('div', { class: 'bloc-champ', dataset: { role: 'client-fiche' } }, h('span', { class: 'etiquette' }, 'Client'), caseClient.element,
      deLaBas('client') ? h('span', { class: 'aide', dataset: { role: 'aide-client' } }, 'Le nom affiché vient du logiciel de chantier : ici tu ne choisis que la fiche (téléphone, e-mail).') : null);
    if (caseClient?.fige) return champClientFige(c.client, caseClient.raison);
    if (deLaBas('client')) return champClientFige(c.client, BULLE_INFO_LOGICIEL);
    const ci = champIntelligent({ etiquette: 'Client', libre: true, texteInitial: c.client, fournir: fournirClients(chantiers),
      surSaisie: (t) => { c.client = t; erreur.hidden = true; maj(); },
      surChoix: (el) => { c.client = el ? el.libelle : ci.entree.value; erreur.hidden = true; maj(); } });
    ci.entree.dataset.champ = 'client';
    return h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Client'), ci.element);
  };

  const maj = () => {
    const p = verifierChantier(aVerifier(), creation) || (venduInvalide() ? PHRASE_MONTANT_INVALIDE : null);
    // Le message de forme ne s'affiche qu'une fois le nom saisi (un champ vide n'est pas une faute) ; un montant mal écrit se dit tout de suite.
    const montrer = Boolean(p) && (c.nom.trim() !== '' || venduInvalide());
    probleme.hidden = !montrer;
    probleme.textContent = montrer ? p : '';
    if (bouton) {
      const bloque = enCours || Boolean(p);
      bouton.disabled = bloque;
      bouton.classList.toggle('bouton-principal', !bloque);
      bouton.classList.toggle('bouton-secondaire', bloque);
    }
  };
  const saisie = (cle) => (e) => { c[cle] = e.target.value; erreur.hidden = true; maj(); };
  const champ = (cle, etiquette, attrs = {}, obligatoire = false) => h('label', { class: 'bloc-champ' },
    h('span', { class: 'etiquette' }, etiquette, obligatoire ? h('span', { class: 'obligatoire' }, ' *') : null),
    h('input', { class: 'champ', type: 'text', autocomplete: 'off', value: c[cle], dataset: { champ: cle }, oninput: saisie(cle), ...attrs }));

  // A40 : à la création, le code se tape (facultatif ; vide = attribué par la base). En modification : en gris et en lecture seule, avec le cadenas commun des Achats
  // et sa phrase ; jamais relié à la saisie (le navigateur n'envoie jamais de code).
  const champCode = creation ? champ('code', LIBELLE_CODE_CREATION, { placeholder: 'Attribué automatiquement (CH-0001…)' }) : h('div', { class: 'bloc-champ', dataset: { role: 'chantier-code' } },
    h('span', { class: 'etiquette' }, h('span', { id: 'chantier-code-etiquette' }, 'Code'), ' ', bulleCadenas(PHRASE_CODE_CHANTIER, 'Code', 'code')),
    h('input', { class: 'champ champ-fige', type: 'text', readOnly: true, 'aria-readonly': 'true', 'aria-labelledby': 'chantier-code-etiquette',
      value: chantier.code ?? '', dataset: { champ: 'code', fige: 'oui' } }));

  const champVendu = !vendu ? null : h('label', { class: 'bloc-champ', dataset: { role: 'chantier-vendu' } },
    h('span', { class: 'etiquette' }, 'Vendu HT (€)'),
    h('input', { class: `champ${venduFige ? ' champ-fige' : ''}`, type: 'text', inputMode: 'decimal', autocomplete: 'off', value: texteVendu, placeholder: 'Facultatif', disabled: Boolean(venduFige), dataset: { champ: 'vendu_ht' },
      oninput: (e) => { texteVendu = e.target.value; erreur.hidden = true; maj(); } }),
    h('span', { class: 'aide', dataset: { role: 'aide-vendu' } }, venduFige ?? 'Le prix vendu au client. Le budget, lui, est ton budget d’achats.'));

  // Un statut inconnu garde son option : sans elle, le menu montrerait le premier choix à la place de la valeur gardée.
  const statuts = STATUTS_CHANTIER.some((s) => s.id === c.statut) ? STATUTS_CHANTIER : [...STATUTS_CHANTIER, { id: c.statut, libelle: libelleStatutChantier(c.statut) }];
  const statut = h('select', { class: 'champ', disabled: statutDeLaBas, dataset: { champ: 'statut' }, onchange: saisie('statut') },
    statuts.map((s) => h('option', { value: s.id, selected: s.id === c.statut }, s.libelle)));

  const formulaire = h('form', { class: 'formulaire-chantier', dataset: { role: 'formulaire-chantier' }, onsubmit: (e) => { e.preventDefault(); bouton?.click(); } },
    creation || sansChiffres ? null : blocChiffres({ chiffres, disponible: chiffresDisponibles }), // `sansChiffres` : avec les onglets, les chiffres sont sur la fiche du chantier (dessin D1 du 05/12/2026)
    champ('nom', 'Nom du chantier', nomDeLaBas ? { disabled: true, class: 'champ champ-fige' } : {}, true),
    nomDeLaBas ? h('span', { class: 'aide', dataset: { role: 'aide-nom' } }, BULLE_NOM_LOGICIEL) : null,
    h('div', { class: 'groupe-deux' },
      champCode,
      h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Statut'), statut,
        statutDeLaBas ? h('span', { class: 'aide', dataset: { role: 'aide-statut' } }, 'Le statut vient du logiciel de chantier : il se change là-bas.') : null)),
    champClient(),
    champ('adresse', 'Adresse', fige('adresse')),
    aideDeLaBas('adresse'),
    champ('budget_ht', 'Budget HT (€)', { inputMode: 'decimal', placeholder: 'Facultatif' }),
    champVendu,
    h('div', { class: 'groupe-deux' },
      h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Date de début'), h('input', { class: 'champ', type: 'date', value: c.date_debut, dataset: { champ: 'date_debut' }, oninput: saisie('date_debut'), ...fige('date_debut') }), aideDeLaBas('date_debut')),
      h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Date de fin prévue'), h('input', { class: 'champ', type: 'date', value: c.date_fin_prevue, dataset: { champ: 'date_fin_prevue' }, oninput: saisie('date_fin_prevue'), ...fige('date_fin_prevue') }), aideDeLaBas('date_fin_prevue'))),
    !creation && chantier.date_fin_reelle ? h('p', { class: 'aide' }, `Fin réelle : ${dateFr(chantier.date_fin_reelle)} (remplie automatiquement quand le chantier passe à « Terminé »).`) : null,
    probleme, erreur);

  const r = await dialogue({
    titre: creation ? 'Nouveau chantier' : 'Modifier le chantier',
    classe: 'dialogue-formulaire dialogue-chantier',
    contenu: formulaire,
    peutFermer: () => !enCours,
    boutons: [
      { libelle: 'Annuler', valeur: false },
      {
        libelle: creation ? 'Créer le chantier' : 'Enregistrer', valeur: true, style: 'principal',
        avantFermeture: async () => {
          if (enCours || verifierChantier(aVerifier(), creation) || venduInvalide()) return false;
          enCours = true; erreur.hidden = true; maj();
          try {
            let liaison = null;
            if (caseClient?.element) {
              liaison = await caseClient.resoudre();
              if (!liaison) return false; // nom déjà pris : à trancher sous la case
            }
            await enregistrer(liaison && creation ? { ...c, client: liaison.nom ?? '' } : { ...c }, montantSaisi(), liaison);
            return true;
          } catch (e) {
            erreur.textContent = e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT;
            erreur.hidden = false;
            return false;
          } finally { enCours = false; maj(); }
        },
      },
    ],
    auMontage: ({ boutons }) => { bouton = boutons[1]; bouton.dataset.action = 'enregistrer-chantier'; maj(); },
  });
  return r === true;
}
