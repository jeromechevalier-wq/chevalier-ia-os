// Saisie des visites sur téléphone et tablette : la page « Visites », le choix du client et de la demande (dessins 0, 1a, 1b, 2).
// Seule exception à « pas de version téléphone » (décisions 6, 12, 42). Liste, correction et PDF restent sur ordinateur.
import { h, icone, remplir, dialogue, toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { chargerFeuille, chargement, carteErreur } from '../../os/outils-ecran.js';
import { creerDictee, ajouterDicte } from '../../os/dictee.js';
import { donnees, messageRefus } from './donnees.js';
import { dateFr, heureFr, contenuTexte } from './logique.js';
import { routeSaisie, aContinuer, estPasParti } from './saisie-logique.js';
import { creerClient, lireContexte, ecrireContexte, oublierContexte, listerContextes, enAttente, faireSuivre, surEnvoi, stockageRefuse } from './saisie-donnees.js';
import { avisNonGarde, abandonnerApresAccord } from './saisie-commun.js';
import { entrerPageEtroite } from './page-etroite.js';
import { rendreCompteRendu } from './saisie-visite.js';

export const PAS_DE_RESEAU = 'Pas de réseau : la visite ne peut pas démarrer. Prends tes photos avec l’appareil, tu les ajouteras après avec le « + ».';
const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

/** Rend { regler(segs), arreter() } ; null si l'adresse n'est pas une page de saisie. */
export function rendreSaisie(segs, { compte }) {
  if (!routeSaisie(segs)) return null;
  chargerFeuille('visites-saisie');
  chargerFeuille('visites-ajout'); // cartes et lignes d'envoi, partagées avec l'ordinateur
  const email = String(compte?.email ?? '').toLowerCase();
  const { page, sortir } = entrerPageEtroite();
  let tour = 0;
  let quitterEcran = null;
  let adresse = null;

  const aller = (chemin, options) => naviguer(`visites/saisie${chemin ? `/${chemin}` : ''}`, options);
  const retour = (surClic) => h('button', { type: 'button', class: 'vis-s-retour', 'aria-label': 'Retour', onclick: surClic }, icone('chevron-left', { taille: 26 }));

  /** La charpente commune : la barre du haut, puis le corps qui défile. */
  function charpente(nom, { titre, sousTitre = null, surRetour = null }) {
    const corps = h('div', { class: 'vis-s-colonne' });
    const h1 = h('h1', {}, titre);
    const tete = h('header', { class: 'vis-s-tete' }, h('div', { class: 'vis-s-colonne vis-s-tete-ligne' },
      surRetour ? retour(surRetour) : null, h('div', {}, h1, sousTitre === null ? null : h('p', {}, sousTitre))));
    const section = h('section', { class: 'vis-s-ecran', dataset: { ecran: nom } }, tete, h('div', { class: 'vis-s-corps' }, corps));
    remplir(page, section);
    return { section, corps, titre: h1 };
  }

  // ———————————————————— la page « Visites »

  function accueil(n) {
    const { section, corps } = charpente('accueil', { titre: 'Visites' });
    const liste = h('div', { class: 'vis-s-pile', dataset: { role: 'a-continuer' } });
    const avis = avisNonGarde();
    const perdus = h('div', { class: 'vis-s-pile' });
    remplir(corps, avis,
      h('button', { type: 'button', class: 'bouton bouton-principal vis-s-grand', onclick: () => aller('client') }, icone('plus', { taille: 22 }), 'Nouvelle visite'),
      perdus, liste);
    section.append(h('p', { class: 'vis-s-pied' }, 'Liste, corrections et PDF : sur l’ordinateur.'));

    async function lire() {
      remplir(liste, chargement());
      const jour = aujourdhui();
      let visites = [];
      let erreur = null;
      try { visites = await donnees.lister({ du: jour, au: jour }); } catch (e) { erreur = e; }
      const attente = await enAttente(email);
      avis.hidden = !stockageRefuse(email);
      // Les visites d'un autre jour sans rien à envoyer ni à relire sont effacées de l'appareil.
      const enCours = new Set(attente.map((a) => a.visite_id));
      for (const c of listerContextes(email)) if (c.jour !== jour && !c.texte?.trim() && !enCours.has(c.visite_id)) oublierContexte(email, c.visite_id);
      const toutes = aContinuer({ visites, contextes: listerContextes(email), attente, email, jour });
      const lignes = toutes.filter((l) => !l.orphelin);
      // L'heure du premier élément : lue visite par visite (celles du jour, en petit nombre).
      const heures = await Promise.all(lignes.map(async (l) => {
        if (l.neuve) return heureFr(l.commencee);
        if (l.commencee) return heureFr(l.commencee);
        try { return heureFr((await donnees.visite(l.visite_id)).elements[0]?.le); } catch { return ''; }
      }));
      if (n !== tour) return;
      remplir(perdus, toutes.filter((l) => l.orphelin).map((l) => {
        const envois = attente.filter((a) => a.visite_id === l.visite_id);
        return h('div', { class: 'vis-s-carte', dataset: { role: 'orphelin' } },
          h('strong', {}, 'Pas parti : le client de cet envoi n’est plus connu'),
          envois.map((e) => h('span', {}, e.genre === 'texte' ? e.texte : e.genre === 'photo' ? 'Une photo' : 'Une position')),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: async () => { if (await abandonnerApresAccord(envois)) void lire(); } }, 'Abandonner'));
      }));
      remplir(liste,
        lignes.length ? h('p', { class: 'vis-s-etiquette' }, 'À continuer (aujourd’hui)') : null,
        lignes.map((l, i) => h('button', { type: 'button', class: 'vis-s-carte vis-s-ligne', onclick: () => aller(`visite/${l.visite_id}`) },
          h('span', {}, h('strong', {}, `${l.client_nom} · visite n° ${l.numero}`),
            h('span', {}, [heures[i] ? `Commencée à ${heures[i]}` : null, contenuTexte(l) || null].filter(Boolean).join(' · ')),
            l.pasParti ? h('span', { class: 'vis-s-rouge' }, 'pas parti') : null),
          icone('chevron-right', { taille: 20 }))),
        erreur ? carteErreur(erreur, 'Pas de réseau : les visites du jour ne sont pas affichées.', () => { void lire(); }) : null);
    }
    // Un envoi qui part pendant qu'on est ici : la page est relue (une seule fois pour une rafale).
    let relecture = null;
    const desabonner = surEnvoi(({ type }) => { if (type !== 'parti') return; clearTimeout(relecture); relecture = setTimeout(() => { if (n === tour) void lire(); }, 400); });
    quitterEcran = () => { clearTimeout(relecture); desabonner(); };
    void lire().then(() => faireSuivre(email));
  }

  // ———————————————————— le client

  /** Le client est choisi : la demande (s'il en a une en cours), sinon droit au compte rendu. */
  function choisir(client) {
    aller(`demande/${client.genre}/${client.id}`);
  }

  function ecranClient(n) {
    const { corps } = charpente('client', { titre: 'Nouvelle visite', surRetour: () => aller('') });
    const liste = h('div', {});
    let numero = 0;
    let minuterie = null;
    const chercher = h('input', { type: 'search', class: 'champ', maxlength: '100', 'aria-label': 'Chercher un client', placeholder: 'Chercher un client',
      oninput: () => { clearTimeout(minuterie); minuterie = setTimeout(() => { void lire(); }, 250); } });
    remplir(corps, h('h2', {}, 'Chez quel client ?'), chercher, liste,
      h('button', { type: 'button', class: 'bouton bouton-secondaire vis-s-nouveau', onclick: () => nouveauClient(chercher.value.trim()) }, icone('plus', { taille: 18 }), 'Nouveau client'));

    async function lire() {
      const m = ++numero;
      const texte = chercher.value.trim();
      let r;
      try { r = await donnees.clients(texte); } catch (e) {
        if (n === tour && m === numero) remplir(liste, carteErreur(estPasParti(e) ? null : e, PAS_DE_RESEAU, () => { void lire(); }));
        return;
      }
      if (n !== tour || m !== numero) return;
      remplir(liste, r.clients.length
        ? [h('p', { class: 'vis-s-etiquette' }, texte ? 'Clients' : 'Derniers clients'), h('div', { class: 'vis-s-clients' }, r.clients.map((c) => h('button', { type: 'button', onclick: () => choisir(c) }, h('strong', {}, c.nom), h('span', {}, c.ville ?? '')))),
          r.tronque ? h('p', {}, 'Cherche pour voir les autres.') : null]
        : h('p', { class: 'vis-s-vide' }, texte ? 'Aucun client trouvé.' : 'Aucun client pour l’instant : crée le premier.'));
    }
    remplir(liste, chargement());
    void lire();
    quitterEcran = () => clearTimeout(minuterie);
  }

  function nouveauClient(nomTape) {
    let choisi = null;
    const champ = (libelle, attrs) => { const c = h('input', { class: 'champ', 'aria-label': libelle, ...attrs }); return [c, h('label', {}, h('span', { class: 'vis-s-etiquette' }, libelle), c)]; };
    const [nom, ligneNom] = champ('Nom *', { type: 'text', maxlength: '200', autofocus: true });
    nom.value = nomTape;
    const [telephone, ligneTel] = champ('Téléphone', { type: 'tel', maxlength: '40' });
    const [mail, ligneMail] = champ('E-mail', { type: 'email', maxlength: '200' });
    const [lieu, ligneLieu] = champ('Adresse', { type: 'text', maxlength: '500' });
    const type = (valeur, libelle, coche) => h('label', { class: 'case' }, h('input', { type: 'radio', name: 'vis-type', value: valeur, checked: coche }), h('span', {}, libelle));
    const particulier = type('particulier', 'Particulier', true);
    const entreprise = type('entreprise', 'Entreprise', false);
    const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
    const dire = (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; };

    async function creer(confirmer = false) {
      dire(null);
      if (!nom.value.trim()) { dire('Écris au moins le nom.'); return false; }
      const saisie = { entreprise: entreprise.querySelector('input').checked, nom: nom.value.trim(), telephone: telephone.value.trim(), email: mail.value.trim(), adresse: lieu.value.trim(), confirmer };
      try { choisi = await creerClient(saisie); return true; } catch (e) {
        const code = e?.details?.code;
        const deja = e?.details?.fiche_existante;
        if (code !== 'doublon_nom') { dire(estPasParti(e) ? 'Pas de réseau : le client n’est pas créé. Réessaie.' : e.message); return false; }
        const meme = await dialogue({
          titre: 'Ce client existe déjà : c’est lui ?',
          contenu: h('p', {}, deja?.nom ?? saisie.nom),
          boutons: [{ libelle: 'Non, c’est un autre', valeur: 'autre' }, { libelle: 'Oui, c’est lui', valeur: 'lui', style: 'principal' }],
        });
        if (meme === 'autre') return creer(true);
        if (meme !== 'lui' || !deja) return false;
        try {
          const fiche = (await donnees.client(deja.id)).clients.find((c) => c.genre === deja.genre);
          if (!fiche) { dire('Cette fiche existe mais n’est pas une fiche « client » : change son type sur l’ordinateur.'); return false; }
          choisi = fiche;
          return true;
        } catch (e2) { dire(messageRefus(e2)); return false; }
      }
    }

    void dialogue({
      titre: 'Nouveau client',
      classe: 'dialogue-formulaire vis-s-dialogue',
      contenu: h('div', { class: 'pile' }, ligneNom, h('div', { class: 'vis-s-types' }, particulier, entreprise),
        h('details', {}, h('summary', {}, 'Ajouter téléphone, e-mail, adresse (facultatif)'), h('div', { class: 'pile' }, ligneTel, ligneMail, ligneLieu)), erreur),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Continuer', valeur: true, style: 'principal', avantFermeture: () => creer() }],
    }).then((ok) => { if (ok === true && choisi) choisir(choisi); });
  }

  // ———————————————————— la demande

  /** Ouvre le compte rendu d'une visite neuve : rien n'est écrit dans la base avant le premier envoi. */
  function commencer(client, { demande_id = crypto.randomUUID(), adresse: lieu = null, numero = 1 } = {}, options) {
    const visite_id = crypto.randomUUID();
    ecrireContexte(email, { visite_id, client_genre: client.genre, client_id: client.id, client_nom: client.nom, demande_id, adresse: lieu, numero, jour: aujourdhui(), texte: '', neuve: true }); // neuve : la base ne la connaît pas encore
    aller(`visite/${visite_id}`, options);
  }

  function nouvelleDemande(client) {
    const champ = h('input', { class: 'champ', type: 'text', maxlength: '500', 'aria-label': 'Adresse des travaux (facultatif)' });
    let base = '';
    const dictee = creerDictee({ surTexte: (t) => { champ.value = ajouterDicte(base, t); }, surErreur: (m) => toast(m, { type: 'erreur', duree: 8000 }), surFin: () => micro.setAttribute('aria-pressed', 'false') });
    const micro = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-label': 'Dicter l’adresse', 'aria-pressed': 'false',
      onclick: () => { if (dictee.active) { void dictee.arreter(); return; } base = champ.value; if (dictee.demarrer()) micro.setAttribute('aria-pressed', 'true'); } }, icone('mic', { taille: 20 }));
    void dialogue({
      titre: 'Nouvelle demande',
      classe: 'dialogue-formulaire vis-s-dialogue',
      contenu: h('div', { class: 'pile' }, h('span', { class: 'vis-s-etiquette' }, 'Adresse des travaux (facultatif)'), h('div', { class: 'vis-s-adresse' }, champ, micro)),
      boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: 'Continuer', valeur: true, style: 'principal', avantFermeture: async () => { await dictee.arreter(); return true; } }],
    }).then((ok) => { dictee.abandonner(); if (ok === true) commencer(client, { adresse: champ.value.trim() || null }); });
  }

  function ecranDemande(n, { genre, id }) {
    const { corps, titre } = charpente('demande', { titre: 'Nouvelle visite', surRetour: () => aller('client') });
    async function lire() {
      remplir(corps, chargement());
      let client;
      let demandes;
      try {
        client = (await donnees.client(id)).clients.find((c) => c.genre === genre);
        if (client) demandes = (await donnees.demandes(genre, id)).demandes;
      } catch (e) {
        if (n === tour) remplir(corps, carteErreur(estPasParti(e) ? null : e, PAS_DE_RESEAU, () => { void lire(); }));
        return;
      }
      if (n !== tour) return;
      if (!client) { aller('client', { remplacer: true }); return; }
      if (!demandes.length) { commencer(client, {}, { remplacer: true }); return; }
      titre.textContent = client.nom;
      // La date de la dernière visite de chaque demande : une information en plus, qui ne bloque rien si elle manque.
      const dernieres = new Map();
      try {
        const r = await donnees.listerDuClient(client.nom.slice(0, 100));
        for (const v of r.visites) if (!dernieres.has(v.demande_id) || v.jour > dernieres.get(v.demande_id)) dernieres.set(v.demande_id, v.jour);
      } catch { /* sans la date */ }
      if (n !== tour) return;
      const carte = (nom, lignes, surClic) => h('button', { type: 'button', class: 'vis-s-carte', onclick: surClic }, h('strong', {}, nom), lignes.filter(Boolean).map((l) => h('span', {}, l)));
      remplir(corps, h('h2', {}, 'C’est pour quoi ?'),
        demandes.map((d) => carte('Même demande', [d.adresse || 'Demande sans adresse',
          `${dernieres.has(d.demande_id) ? `Dernière visite le ${dateFr(dernieres.get(d.demande_id))} · c` : 'C'}e sera la visite n° ${d.nb_visites + 1}`],
        () => commencer(client, { demande_id: d.demande_id, adresse: d.adresse, numero: d.nb_visites + 1 }))),
        carte('Nouvelle demande', ['Une autre adresse ou d’autres travaux'], () => nouvelleDemande(client)));
    }
    void lire();
  }

  // ———————————————————— l'aiguillage

  function regler(nouveaux) {
    const route = routeSaisie(nouveaux);
    if (!route) return false;
    const cle = nouveaux.join('/');
    if (cle === adresse) return true;
    adresse = cle;
    quitterEcran?.();
    quitterEcran = null;
    const n = ++tour;
    if (route.ecran === 'accueil') accueil(n);
    else if (route.ecran === 'client') ecranClient(n);
    else if (route.ecran === 'demande') ecranDemande(n, route);
    else {
      quitterEcran = rendreCompteRendu({ visiteId: route.visiteId, email, charpente, contexte: lireContexte(email, route.visiteId), versClient: () => aller('client'), versAccueil: () => aller('') });
    }
    return true;
  }

  // Sans adresse e-mail, rien ne pourrait être rangé à part pour ce compte : la saisie ne démarre pas.
  if (!email) {
    const { corps } = charpente('accueil', { titre: 'Visites' });
    remplir(corps, h('p', { role: 'alert' }, 'Ce compte n’a pas d’adresse e-mail : la saisie des visites n’est pas possible.'));
    return { regler: (s) => Boolean(routeSaisie(s)), arreter: sortir };
  }
  const reseau = () => { void faireSuivre(email); };
  window.addEventListener('online', reseau);
  regler(segs);
  return {
    regler,
    arreter() {
      tour += 1;
      window.removeEventListener('online', reseau);
      quitterEcran?.();
      sortir();
    },
  };
}
