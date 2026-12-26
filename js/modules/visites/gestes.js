// Module « Visites » : les gestes faits depuis le compte rendu (PR A2) : retirer une photo ou un bloc, « Changer de client » et « Changer de demande », ligne de localisation.
// Tout texte reçu est posé en TEXTE (h()), jamais en HTML. Rien n'est effacé : retirer cache l'élément dans la base.
import { h, icone, remplir, toast, dialogue, confirmer, ouvrirMenu } from '../../os/ui.js';
import { donnees, messageRefus } from './donnees.js';
import { heureFr, lienCarte, libelleDemande, libelleBloc } from './logique.js';

// ———————————————————— retirer

/** Confirme, puis retire les éléments un à un (dans l'ordre donné). `apres()` relit la visite, même après un échec en cours de route. */
async function retirer(elements, { titre, message }, apres) {
  if (!await confirmer(titre, message, { libelleOk: 'Retirer', danger: true })) return;
  try {
    for (const e of elements) await donnees.retirerElement(e.element_id);
  } catch (e) {
    toast(`Pas retiré. ${messageRefus(e)}`, { type: 'erreur', duree: 8000 });
  }
  await apres();
}

/** La petite croix d'une photo (visible au survol et au clavier). */
export const croixPhoto = (element, apres) => h('button', { type: 'button', class: 'bouton-icone vis-croix', title: 'Retirer la photo', 'aria-label': 'Retirer la photo', dataset: { action: 'retirer-photo' },
  onclick: () => { void retirer([element], { titre: 'Retirer cette photo ?', message: 'Elle ne sera plus dans le compte rendu. Elle reste gardée dans la base.' }, apres); } }, icone('x', { taille: 16 }));

/** Le « … » d'un bloc. Les photos partent avant le texte : un échec au milieu ne fait pas passer les photos restantes dans le bloc suivant. */
export function menuBloc(bloc, apres) {
  const bouton = h('button', { type: 'button', class: 'bouton-icone vis-bloc-plus', 'aria-label': 'Actions sur ce bloc', 'aria-haspopup': 'menu', dataset: { action: 'plus-bloc' },
    onclick: () => ouvrirMenu(bouton, [{ libelle: 'Retirer le bloc', icone: 'x', danger: true, action: () => {
      void retirer([...bloc.photos, ...(bloc.texte ? [bloc.texte] : [])], { titre: 'Retirer ce bloc ?', message: `${libelleBloc(bloc)} du compte rendu. Rien n’est effacé de la base.` }, apres);
    } }]) }, icone('ellipsis', { taille: 16 }));
  return bouton;
}

// ———————————————————— localisations (sous les blocs, jamais dans le PDF)

export const lignesLocalisation = (elements) => elements.filter((e) => e.genre === 'localisation').map((e) => {
  const lien = lienCarte(e.latitude, e.longitude);
  const heure = heureFr(e.le);
  return h('div', { class: 'carte-section vis-localisation', dataset: { role: 'localisation' } }, icone('map-pin', { taille: 16 }),
    h('span', {}, heure ? `Localisation, à ${heure}` : 'Localisation'),
    lien ? h('a', { href: lien, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir sur la carte') : null);
});

// ———————————————————— changer de client, changer de demande

/**
 * La petite fenêtre. `genre` : 'client' (on choisit d'abord un client déjà connu) ou 'demande' (celui de la visite). Puis une de ses demandes en cours, ou « Nouvelle demande ».
 * Aucune création de client ici. `apres()` relit la visite : le numéro est celui que rend la base.
 */
export function fenetreChanger(visite, genre, apres) {
  const changeClient = genre === 'client';
  let client = changeClient ? null : { genre: visite.client_genre, id: visite.client_id };
  let demande = null; // l'identifiant d'une demande en cours, ou 'nouvelle'
  const nouvelle = crypto.randomUUID(); // le même à chaque essai : un renvoi ne crée pas deux demandes
  let tourClients = 0;
  let tourDemandes = 0;
  let boutonOk = null;
  let boutonAnnuler = null;
  let enCours = false; // pendant l'envoi, la fenêtre ne se ferme pas
  let minuterie = null;
  const zoneClients = h('div', { class: 'vis-choix', dataset: { role: 'clients' } });
  const zoneDemandes = h('div', { class: 'vis-choix', dataset: { role: 'demandes' } });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'changer' } });
  const dire = (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; };
  const majBouton = () => { if (boutonOk) boutonOk.disabled = enCours || !(client && demande); if (boutonAnnuler) boutonAnnuler.disabled = enCours; };
  const option = (nom, valeur, texte, surChoix) => h('label', { class: 'case' }, h('input', { type: 'radio', name: nom, value: valeur, onchange: surChoix }), h('span', {}, texte));
  const reessayer = (message, relancer) => h('div', {}, h('p', { class: 'erreur', role: 'alert' }, message),
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer' }, onclick: relancer }, 'Réessayer'));

  async function lireDemandes() {
    const n = ++tourDemandes;
    demande = null;
    majBouton();
    remplir(zoneDemandes, h('p', { class: 'aide' }, 'Chargement…'));
    let r;
    try { r = await donnees.demandes(client.genre, client.id); }
    catch (e) { if (n === tourDemandes) remplir(zoneDemandes, reessayer(messageRefus(e), () => { void lireDemandes(); })); return; }
    if (n !== tourDemandes) return;
    const liste = r.demandes.filter((d) => d.demande_id !== visite.demande_id);
    remplir(zoneDemandes, h('p', { class: 'etiquette' }, 'Demande'),
      [...liste.map((d) => [d.demande_id, libelleDemande(d)]), ['nouvelle', 'Nouvelle demande']].map(([v, t]) => option('vis-demande', v, t, () => { demande = v; majBouton(); })));
  }

  async function lireClients(texte) {
    const n = ++tourClients;
    let r;
    try { r = await donnees.clients(texte); }
    catch (e) { if (n === tourClients) remplir(zoneClients, reessayer(messageRefus(e), () => { void lireClients(texte); })); return; }
    if (n !== tourClients) return;
    const liste = r.clients.filter((c) => c.id !== visite.client_id);
    // La liste change : le choix d'avant n'est plus à l'écran, il ne vaut plus.
    client = null;
    demande = null;
    tourDemandes += 1;
    remplir(zoneDemandes);
    majBouton();
    remplir(zoneClients, liste.length
      ? liste.map((c) => option('vis-client', c.id, c.nom, () => { client = { genre: c.genre, id: c.id }; void lireDemandes(); }))
      : h('p', { class: 'aide' }, 'Aucun client trouvé.'));
  }

  const chercher = h('input', { type: 'search', class: 'champ', maxlength: '100', 'aria-label': 'Chercher un client', placeholder: 'Chercher un client', autofocus: true,
    oninput: () => { clearTimeout(minuterie); minuterie = setTimeout(() => { void lireClients(chercher.value.trim()); }, 250); } });

  async function envoyer() {
    if (enCours) return false;
    dire(null);
    // Une nouvelle demande du MÊME client reprend l'adresse de la visite.
    const adresse = demande === 'nouvelle' && !changeClient ? visite.adresse : null;
    const envoi = { visite_id: visite.visite_id, client_genre: client.genre, client_id: client.id, demande_id: demande === 'nouvelle' ? nouvelle : demande, ...(adresse ? { adresse } : {}) };
    enCours = true;
    majBouton();
    try { await donnees.changerDemande(envoi); }
    catch (e) { dire(`Pas changé. ${messageRefus(e)}`); return false; }
    finally { enCours = false; majBouton(); }
    return true;
  }

  void dialogue({
    titre: changeClient ? 'Changer de client' : 'Changer de demande',
    classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' },
      changeClient ? [chercher, h('p', { class: 'etiquette' }, 'Client'), zoneClients] : h('p', {}, `Client : ${visite.client_nom}`),
      zoneDemandes, erreur),
    boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Changer', valeur: true, style: 'principal', desactive: true, avantFermeture: envoyer }],
    auMontage: ({ boutons }) => { [boutonAnnuler, boutonOk] = boutons; majBouton(); },
    peutFermer: () => !enCours,
  }).then((ok) => { clearTimeout(minuterie); if (ok === true) return apres(); return undefined; });
  if (changeClient) void lireClients('');
  else void lireDemandes();
}
