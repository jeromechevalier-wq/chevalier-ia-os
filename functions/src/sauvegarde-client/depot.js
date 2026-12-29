// Sauvegarde du client (spec « sauvegardes et restauration », partie C, PR C2) : le dépôt de chaque mois dans le Drive du client.
//   Sauvegarde Chevalier IA / Fichiers/…            chaque fichier une seule fois ; un fichier changé est déposé À CÔTÉ de l'ancien
//   Sauvegarde Chevalier IA / Données AAAA-MM/…     fabriqué par fabriquer.js (C1) ; « Liste des fichiers.csv » part en dernier : sa présence dit que les données sont entières
// Un passage par jour, la nuit, ne fait rien tant que le mois est fait. Un envoi pas fini reste « ouvert » : un second passage planifié, toutes les 10 minutes, le reprend (et sort tout de suite
// s'il n'y en a pas). Il est COUPÉ après 12 heures, ou après deux reprises de suite sans un fichier de plus, et repart le lendemain. Un verrou dans l'état empêche deux passages à la fois. La vérité est le Drive : à chaque passage on relit ce qui y est, on n'ajoute que ce qui manque
// (reprise après un arrêt, aucun doublon). Rien n'est effacé ni réécrit. L'état gardé dans Firestore ne sert qu'à ne pas recommencer un mois fini, à borner un envoi, à alerter et à
// ne pas redire au client. Le client reçoit par mois (courriel.js) : au plus une phrase de retard (cause technique, pas avant le 3e échec de suite), au plus un message qui lui demande un geste,
// et le « c'est fait ».
import { createHash } from 'node:crypto';
import { fabriquerSauvegarde, moisDeParis, DOSSIER_FICHIERS } from './fabriquer.js';
import { jetonDAcces, creerDrive, md5, ErreurDrive } from './drive.js';
import { composerCourriel } from './courriel.js';
import { nomSecretCourrielApp } from '../base/courriel-app.js';
import { SECRET_BASE, nomSecretReglage, nomSecretAccord, lireBaseSauvegarde, lireReglage, lireAccord, secretAbsent, secretInexistant } from './branchement.js';

export const DOSSIER_RACINE = 'Sauvegarde Chevalier IA';
export const nomDossierRacine = (espace) => `${DOSSIER_RACINE} (${espace})`;
/** Un fichier est lu entier en mémoire avant l'envoi : au-delà, il n'est pas lu, il est sauté et signalé. */
export const TAILLE_MAX_FICHIER = 200 * 1024 * 1024;
/** Les rangements techniques du coffre (marques de lecture, appels d'IA) : pas des fichiers du client. */
export const PREFIXES_TECHNIQUES = Object.freeze(['lecture-factures/', 'relecture-fond/']);
/** Les noms des fichiers sautés gardés dans l'état (jamais dans le journal). */
const SAUTES_GARDES = 50;
export const DOCUMENT_ETAT = 'sauvegarde_client/etat';
export const DELAI_FONCTION_SECONDES = 1800;
/** Au-delà, on s'arrête proprement : le passage suivant reprend (le dernier envoi a le temps de finir). */
export const BUDGET_MS = 1_100_000;
export const JOURS_DE_RETARD = 35;
export const SEUIL_REMPLISSAGE = 0.8;
/** Au-delà de ce remplissage APRÈS l'envoi, rien n'est envoyé (décision du 29/12/2026). */
export const SEUIL_ENVOI = 0.9;
/** Un envoi pas fini au bout de ce temps est coupé. */
export const DUREE_MAX_ENVOI_MS = 12 * 3_600_000;
/** Autant de reprises de suite sans un fichier de plus : l'envoi est coupé. */
export const REPRISES_SANS_PROGRES = 2;
/** Une alerte de retard et un essai d'e-mail par jour. */
const FREIN_MS = 12 * 3_600_000;
/** Après un échec ou un passage coupé net, pas de nouvel essai avant ce temps. Plus court que FREIN_MS : un envoi coupé au bout de 12 heures ne fait pas sauter la nuit suivante. */
const FREIN_APRES_ECHEC_MS = 6 * 3_600_000;
/** Le verrou d'un passage : un peu plus que la durée maximale de la fonction, pour qu'un passage tué ne bloque pas les suivants. */
export const VERROU_MS = (DELAI_FONCTION_SECONDES + 60) * 1000;
/** Les échecs où le client a un geste à faire : eux seuls lui sont expliqués. */
export const CAUSES_A_GESTE = Object.freeze(['drive_trop_plein', 'drive_plein', 'accord_retire', 'acces_refuse']);
/** Autant d'échecs techniques de suite avant de le dire au client, et autant de passages coupés net avant d'alerter. */
export const ESSAIS_AVANT_ALERTE = 3;
export const MESSAGE_ALERTE_ECHEC = 'sauvegarde du client en échec';
export const MESSAGE_ALERTE_RETARD = 'sauvegarde du client sans réussite depuis plus de 35 jours';
export const MESSAGE_ALERTE_PLEIN = 'sauvegarde du client : Drive rempli à 80 % ou plus';
export const MESSAGE_ALERTE_PAS_ENVOYEE = 'sauvegarde du client non envoyée : le Drive dépasserait 90 %';
export const MESSAGE_ALERTE_COURRIEL = 'sauvegarde du client : e-mail au client non envoyé';
/** Les champs de la ligne de journal que l'alerte reprend dans son e-mail (scripts/maison/alerte-sauvegarde-client.js). */
export const CHAMPS_PLACE = Object.freeze(['place_totale', 'place_prise', 'place_libre', 'sauvegarde', 'rempli_apres', 'a_liberer']);
const JOUR_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Les collections racine d'un projet à plusieurs espaces (la plateforme des clients) : leur présence interdit la sauvegarde, qui lit tout le projet. */
export const COLLECTIONS_PARTAGEES = Object.freeze(['clients', 'marques']);

/** La marque courte d'un texte (les « propriétés » d'un fichier Drive sont limitées en longueur). */
export const marque = (t) => createHash('sha256').update(String(t)).digest('hex').slice(0, 40);

class AReprendre extends Error {}

/** « 1,4 Go » : en unités de 1024, comme Google compte la place. */
export function tailleLisible(octets) {
  const unites = ['octets', 'Ko', 'Mo', 'Go', 'To'];
  let n = Math.max(0, octets);
  let i = 0;
  while (n >= 1024 && i < unites.length - 1) { n /= 1024; i += 1; }
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${unites[i]}`;
}

/** La place du Drive après un envoi de `aEnvoyer` octets : les champs de CHAMPS_PLACE si elle dépasserait le seuil, sinon null (aussi quand le Drive n'annonce pas de plafond). */
export function manqueDePlace({ limite, occupe }, aEnvoyer) {
  if (limite === null || occupe === null || aEnvoyer <= 0 || occupe + aEnvoyer <= limite * SEUIL_ENVOI) return null;
  return {
    place_totale: tailleLisible(limite),
    place_prise: tailleLisible(occupe),
    place_libre: tailleLisible(limite - occupe),
    sauvegarde: tailleLisible(aEnvoyer),
    rempli_apres: `${Math.ceil(((occupe + aEnvoyer) / limite) * 100)} %`,
    a_liberer: tailleLisible(Math.ceil(occupe + aEnvoyer - limite * SEUIL_ENVOI)),
  };
}

/** La catégorie d'un échec, liste fermée : base | coffre | firestore | drive. La première posée reste. Jamais de texte d'erreur. */
const ranger = (categorie) => (e) => { if (e && typeof e === 'object') e.categorie ??= categorie; throw e; };

/**
 * Les fichiers des coffres DU client : [{ nom, taille, empreinte, coffre, cheminCoffre }]. Deux coffres qui portent le même nom : le second est rangé sous « <coffre>/<nom> ».
 * `facultatif` : le coffre par défaut du projet, qui peut ne pas exister (404) ; toute autre panne arrête tout (jamais une sauvegarde qui oublie un coffre en silence).
 */
export function creerCoffres({ storage, coffres, facultatif = null }) {
  return {
    async lister() {
      const vus = new Map();
      for (const coffre of [...new Set(coffres)]) {
        let fichiers;
        try { [fichiers] = await storage.bucket(coffre).getFiles(); } catch (e) { if (e?.code === 404 && coffre === facultatif) continue; throw e; }
        for (const f of fichiers) {
          if (f.name.endsWith('/') || PREFIXES_TECHNIQUES.some((p) => f.name.startsWith(p))) continue;
          const nom = vus.has(f.name) ? `${coffre}/${f.name}` : f.name;
          const m = f.metadata ?? {};
          vus.set(nom, { nom, taille: Number(m.size ?? 0), empreinte: m.md5Hash ?? `${m.crc32c}:${m.size}`, coffre, cheminCoffre: f.name });
        }
      }
      return [...vus.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    },
    async lire(f) {
      const [octets] = await storage.bucket(f.coffre).file(f.cheminCoffre).download();
      return octets;
    },
  };
}

/** Le Drive vu comme une arborescence, à partir de ce qui y est déjà. Seul ce qui porte la marque de CE projet et de CET espace compte. */
async function ouvrirArbre(drive, { projet, espace }) {
  const origine = marque(`${projet}/${espace}`);
  const dossiers = new Map();
  const fichiers = new Map(); // marque du chemin → marques des contenus entiers déjà là
  for (const f of await drive.lister()) {
    const p = f.appProperties ?? {};
    if (p.origine !== origine) continue;
    if (p.genre === 'dossier') dossiers.set(p.chemin, f.id);
    else if (p.genre === 'fichier' && f.md5Checksum === p.md5) {
      if (!fichiers.has(p.chemin)) fichiers.set(p.chemin, new Set());
      fichiers.get(p.chemin).add(p.contenu);
    }
  }
  async function dossier(chemin) {
    const cle = marque(chemin);
    if (dossiers.has(cle)) return dossiers.get(cle);
    const coupe = chemin.lastIndexOf('/');
    const parent = chemin === '' ? null : await dossier(coupe < 0 ? '' : chemin.slice(0, coupe));
    const id = await drive.creerDossier({ nom: chemin === '' ? nomDossierRacine(espace) : chemin.slice(coupe + 1), parent, proprietes: { genre: 'dossier', chemin: cle, origine } });
    dossiers.set(cle, id);
    return id;
  }
  return {
    racine: () => dossier(''),
    contient: (chemin) => fichiers.has(marque(chemin)),
    aCeContenu: (chemin, contenu) => fichiers.get(marque(chemin))?.has(marque(contenu)) === true,
    async ajouter(chemin, octets, contenu, nom = chemin.slice(chemin.lastIndexOf('/') + 1)) {
      const coupe = chemin.lastIndexOf('/');
      const parent = await dossier(coupe < 0 ? '' : chemin.slice(0, coupe));
      await drive.creerFichier({ nom, parent, octets, proprietes: { genre: 'fichier', chemin: marque(chemin), contenu: marque(contenu), md5: md5(octets), origine } });
      if (!fichiers.has(marque(chemin))) fichiers.set(marque(chemin), new Set());
      fichiers.get(marque(chemin)).add(marque(contenu));
    },
  };
}

/** « a.pdf » changé → « a (version du 2027-02-01).pdf ». */
export function nomDeVersion(chemin, jour) {
  const nom = chemin.slice(chemin.lastIndexOf('/') + 1);
  const point = nom.lastIndexOf('.');
  return point > 0 ? `${nom.slice(0, point)} (version du ${jour})${nom.slice(point)}` : `${nom} (version du ${jour})`;
}

/**
 * Tout est injecté : projet, lireSecret, ouvrirConnexion(config), firestore, storage (Cloud Storage), coffreParDefaut() (ou null), fetch, maintenant, journal,
 * envoyer (le fichier d'envoi des e-mails ; absent : aucun e-mail au client).
 * `passage()` (la nuit) et `passage({ suite: true })` (toutes les 10 minutes : seulement un envoi ouvert) rendent { motif, … } et ne lèvent jamais.
 */
export function creerServiceSauvegardeClient({ projet, lireSecret, ouvrirConnexion, firestore, storage, coffreParDefaut = () => null, fetch = globalThis.fetch, maintenant = Date.now, journal = () => {}, envoyer = null }) {
  async function passage({ suite = false } = {}) {
    const debut = maintenant();
    const date = new Date(debut);
    const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    const dire = (motif, severity = 'INFO', plus = {}, message = `sauvegarde du client : ${motif}`, auJournal = {}) => {
      journal({ severity, message, evenement: 'sauvegarde_client', motif, dureeMs: maintenant() - debut, ...plus, ...auJournal });
      return { motif, ...plus };
    };

    // Firestore ne répond pas : seul le passage de nuit porte le texte d'alerte (le rapproché le répéterait toutes les 10 minutes).
    const panne = () => dire('panne', suite ? 'WARNING' : 'ERROR', {}, suite ? undefined : MESSAGE_ALERTE_ECHEC, { categorie: 'firestore' });

    // Le passage rapproché : une seule lecture, rien d'autre et aucune ligne de journal s'il n'y a pas d'envoi ouvert.
    let aSuivre = null;
    if (suite) {
      try { aSuivre = (await firestore.doc(DOCUMENT_ETAT).get()).data()?.envoi ?? null; } catch { return panne(); }
      if (!aSuivre?.debut) return { motif: 'rien_a_suivre' };
    }
    // Pas branchée en cours de route : le passage rapproché ne crie pas toutes les 10 minutes. Au bout de 12 heures, l'envoi est fermé et dit une fois.
    const arreter = async (motif, severity = 'INFO', message) => {
      if (!suite) return dire(motif, severity, {}, message);
      if (debut - Date.parse(aSuivre.debut) < DUREE_MAX_ENVOI_MS) return dire(motif);
      try { await firestore.doc(DOCUMENT_ETAT).set({ envoi: null }, { merge: true }); } catch { /* le passage suivant reprendra */ }
      return dire(motif, 'ERROR', {}, MESSAGE_ALERTE_ECHEC);
    };

    // a. Branchée ? Sans les trois secrets, rien n'est lu ni envoyé.
    let config;
    let reglage;
    let accord;
    try {
      config = lireBaseSauvegarde(await lireSecret(SECRET_BASE));
      reglage = lireReglage(await lireSecret(nomSecretReglage(config.espace)));
    } catch (e) {
      // Sans le secret de base, « pas le droit » veut aussi dire « pas créé ». La base lue, seul un secret vraiment absent se tait.
      const tu = config ? secretInexistant(e) : secretAbsent(e);
      return tu ? arreter('pas_branchee') : arreter('reglage_illisible', 'ERROR', MESSAGE_ALERTE_ECHEC);
    }
    if (!reglage) return arreter('reglage_illisible', 'ERROR', MESSAGE_ALERTE_ECHEC);
    try {
      accord = lireAccord(await lireSecret(nomSecretAccord(config.espace)));
    } catch (e) {
      return secretInexistant(e) ? arreter('sans_accord') : arreter('accord_illisible', 'ERROR', MESSAGE_ALERTE_ECHEC);
    }
    if (!accord || accord.compte !== reglage.compte) return arreter('sans_accord', 'WARNING');

    let verrou = null;
    try {
      const ref = firestore.doc(DOCUMENT_ETAT);
      // Jamais deux passages à la fois (celui de la nuit et le rapproché sont deux fonctions) : le verrou est pris d'un bloc, avant de lire l'état.
      const pris = await firestore.runTransaction(async (t) => {
        if (Date.parse((await t.get(ref)).data()?.verrou_jusqua) > maintenant()) return false;
        t.set(ref, { verrou_jusqua: new Date(maintenant() + VERROU_MS).toISOString() }, { merge: true });
        return true;
      });
      if (!pris) return dire('deja_en_cours');
      verrou = ref;
      const etat = (await ref.get()).data() ?? {};
      const noter = (champs) => ref.set(champs, { merge: true });

      // L'e-mail au client. `fait` : ce qui lui a été dit pour quel mois ; `attente` : un message pas encore parti (un essai par jour). Rien ici ne fait échouer le passage.
      let fait = etat.courriel_fait ?? null;
      let attente = etat.courriel_attente ?? null;
      const retenir = async (f, a) => { fait = f; attente = a; await noter({ courriel_fait: f, courriel_attente: a }); };
      const expedier = async () => {
        const m = attente;
        if (!envoyer || !m || debut - Date.parse(m.essaye_le) < FREIN_MS) return;
        const avant = fait;
        try {
          // Noté AVANT l'envoi : un passage coupé au mauvais moment ne fait pas partir le message deux fois.
          await retenir({ mois: m.mois, ok: m.ok, geste: m.geste === true }, null);
          let parti = false;
          try {
            const boite = await lireSecret(nomSecretCourrielApp(config.espace)).catch((e) => { throw Object.assign(e, { avantContenu: true }); });
            await envoyer({ reglage: boite, a: [reglage.compte], ...composerCourriel(m), jour, marque: `sauvegarde${m.ok ? 'faite' : (m.geste ? 'non' : 'retard')}${config.espace}` });
            parti = true;
            journal({ severity: 'INFO', message: 'sauvegarde du client : courriel_parti', evenement: 'sauvegarde_client', motif: 'courriel_parti' });
          } catch (e) {
            // Rien n'est parti à coup sûr : à refaire demain. Un doute : pas de second envoi.
            if (!parti && (e?.avantContenu || e?.sansConnexion)) await retenir(avant, { ...m, essaye_le: date.toISOString() });
            // L'alerte suit le texte de la ligne, quelle que soit sa gravité : les essais suivants en portent un autre.
            journal({ severity: m.essaye_le ? 'INFO' : 'ERROR', message: m.essaye_le ? 'sauvegarde du client : e-mail toujours en attente' : MESSAGE_ALERTE_COURRIEL, evenement: 'sauvegarde_client', motif: 'courriel_non_parti' });
          }
        } catch { journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COURRIEL, evenement: 'sauvegarde_client', motif: 'courriel_non_parti' }); }
      };
      const annoncer = async (message) => {
        const m = { mois: moisDeParis(date), ...message, geste: CAUSES_A_GESTE.includes(message.cause) };
        // Ce mois-ci : après « c'est fait », plus rien ; après un « pas fait », un « c'est fait » repart, et un message qui demande un geste passe après la phrase de retard.
        const couvert = (deja) => deja?.mois === m.mois && (deja.ok || (!m.ok && (deja.geste === true || !m.geste)));
        // Un message en attente n'est remplacé que par un message qui compte davantage.
        if (!envoyer || couvert(fait) || (!m.ok && attente?.mois === m.mois && (attente.ok || (attente.geste && !m.geste)))) return;
        const memeGenre = attente?.ok === m.ok && attente?.geste === m.geste && attente?.mois === m.mois;
        try { await retenir(fait, { ...m, ...(memeGenre && attente.essaye_le ? { essaye_le: attente.essaye_le } : {}) }); } catch { return; }
        await expedier();
      };
      // Une cause technique : le client ne reçoit que la phrase de retard, et pas avant le 3e échec de suite.
      const retardTechnique = async () => {
        const n = Number(etat.echecs_suite ?? 0) + 1;
        await noter({ echecs_suite: n });
        if (n >= ESSAIS_AVANT_ALERTE) await annoncer({ ok: false, cause: 'retard' });
      };

      // Couper : le propriétaire est alerté (le détail est dans la ligne de journal) ; nouvel essai la nuit suivante.
      const couper = async (coupure, plus = {}, auJournal = {}) => {
        const r = dire('echec', 'ERROR', { code: 'coupee', coupure, ...plus }, MESSAGE_ALERTE_ECHEC, auJournal);
        await noter({ envoi: null, essais: 0, echec_le: new Date(maintenant()).toISOString(), echec_code: `coupee_${coupure}` });
        await retardTechnique();
        return r;
      };

      // Jamais dans un projet qui sert plusieurs espaces : Firestore et les fichiers y sont lus en entier.
      if (!config.seulEspace || (await firestore.listCollections()).some((c) => COLLECTIONS_PARTAGEES.includes(c.id))) return dire('projet_partage', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);

      const ouvert = etat.envoi?.debut ? etat.envoi : null;
      if (suite && !ouvert) return { motif: 'rien_a_suivre' };

      // b. Trop vieux ? Une alerte par jour, même si les passages se terminent mal ou pas du tout.
      const reference = Date.parse(etat.reussie_le ?? accord.le);
      if (debut - reference > JOURS_DE_RETARD * JOUR_MS && !(debut - Date.parse(etat.retard_dit_le) < FREIN_MS)) {
        dire('retard', 'ERROR', {}, MESSAGE_ALERTE_RETARD);
        await noter({ retard_dit_le: date.toISOString() });
      }

      await expedier();
      if (ouvert && debut - Date.parse(ouvert.debut) >= DUREE_MAX_ENVOI_MS) return couper('douze_heures');

      // c. Rien à faire ce mois-ci ? (`demande` : « à la demande », une date posée à la main fait repartir un envoi complet dans « Données AAAA-MM-JJ ».)
      const mois = moisDeParis(date);
      const demande = DATE.test(etat.demande ?? '') ? etat.demande : null;
      if (!demande && !ouvert && etat.mois_fait === mois) return dire('deja_fait');
      // Après un échec : un seul essai par jour (pas une alerte par heure). Un nouvel accord fait repartir tout de suite.
      if (!ouvert && debut - Date.parse(etat.echec_le) < FREIN_APRES_ECHEC_MS && !(Date.parse(accord.le) > Date.parse(etat.echec_le))) return dire('attente_apres_echec');
      const coupes = Number(etat.essais ?? 0);
      // Passage coupé net (fonction tuée : `essais` n'a pas été remis à zéro) : même frein d'un essai par jour.
      if (coupes > 0 && debut - Date.parse(etat.commence_le) < FREIN_APRES_ECHEC_MS && !(Date.parse(accord.le) > Date.parse(etat.commence_le))) return dire('attente_apres_coupure');
      if (coupes >= ESSAIS_AVANT_ALERTE) dire('passages_coupes', 'ERROR', { essais: coupes }, MESSAGE_ALERTE_ECHEC);
      const envoi = ouvert ?? { debut: date.toISOString(), sans_progres: 0 };
      await noter({ essais: coupes + 1, commence_le: date.toISOString(), envoi });

      let envoyes = 0;
      let octets = 0;
      let categorie = 'drive';
      try {
        const jeton = await jetonDAcces({ fetch, clientId: reglage.clientId, clientSecret: reglage.clientSecret, refreshToken: accord.refreshToken });
        const drive = creerDrive({ fetch, jeton });
        const compte = await drive.compte();
        if (compte.email.toLowerCase() !== reglage.compte) throw new ErreurDrive('acces_refuse');
        const arbre = await ouvrirArbre(drive, { projet, espace: config.espace });
        const aTemps = () => { if (maintenant() - debut > BUDGET_MS || maintenant() - Date.parse(envoi.debut) >= DUREE_MAX_ENVOI_MS) throw new AReprendre(); };
        const deposer = async (chemin, contenu, empreinte, nom) => {
          aTemps();
          await arbre.ajouter(chemin, contenu, empreinte, nom);
          envoyes += 1;
          octets += contenu.length;
        };

        // Le coffre par défaut n'est facultatif que si le réglage ne le nomme pas : un coffre nommé et absent arrête tout.
        const parDefaut = coffreParDefaut();
        const nommes = [config.bucket, ...config.coffres];
        const coffres = creerCoffres({ storage, coffres: [config.bucket, parDefaut, ...config.coffres].filter(Boolean), facultatif: nommes.includes(parDefaut) ? null : parDefaut });
        categorie = 'coffre';
        const liste = await coffres.lister().catch(ranger('coffre'));
        categorie = 'drive';

        // d. Les données : une seule fabrication, gardée en mémoire (« Liste des fichiers.csv » en dernier). Rien ne part avant d'avoir compté la place.
        const donnees = [];
        const dossier = `Données ${demande ?? mois}`;
        if (!arbre.contient(`${dossier}/Liste des fichiers.csv`)) {
          categorie = 'base';
          const cx = await ouvrirConnexion(config);
          let casse = true;
          try {
            await fabriquerSauvegarde({
              interroger: (...a) => cx.interroger(...a).catch(ranger('base')), espace: config.espace, firestore, stockage: { lister: async () => liste }, maintenant: date,
              ecrire: async (chemin, contenu) => {
                const cible = `${dossier}${chemin.slice(chemin.indexOf('/'))}`;
                if (!arbre.contient(cible)) donnees.push([cible, contenu]);
              },
            });
            casse = false;
          } finally {
            cx.liberer(casse);
          }
          categorie = 'drive';
        }

        // e. La place : après l'envoi (données + fichiers neufs ou changés), le Drive ne doit pas dépasser 90 %. Sinon rien n'est envoyé, pas même le dossier.
        // L'alerte part une fois par sauvegarde bloquée (`plein_dit`) ; nouvel essai la nuit suivante (`echec_le`).
        // Un fichier fautif (trop gros, refusé par le Drive, illisible dans le coffre) est sauté et signalé : les suivants partent quand même.
        const manquants = liste.filter((f) => !arbre.aCeContenu(`${DOSSIER_FICHIERS}/${f.nom}`, f.empreinte));
        const aEnvoyer = manquants.reduce((s, f) => s + (f.taille > TAILLE_MAX_FICHIER ? 0 : f.taille), 0);
        const place = manqueDePlace(compte, donnees.reduce((s, [, contenu]) => s + contenu.length, aEnvoyer));
        if (place) {
          const quoi = demande ?? mois;
          const aDire = etat.plein_dit !== quoi;
          const r = dire('drive_trop_plein', aDire ? 'ERROR' : 'INFO', { code: 'drive_plein', envoyes: 0 }, aDire ? MESSAGE_ALERTE_PAS_ENVOYEE : undefined, place);
          categorie = 'firestore';
          await noter({ envoi: null, essais: 0, plein_dit: quoi, echec_le: new Date(maintenant()).toISOString(), echec_code: 'drive_trop_plein', echec_categorie: 'drive' });
          await annoncer({ ok: false, cause: 'drive_trop_plein', place });
          return r;
        }
        // f. L'envoi : les données d'abord, puis les fichiers.
        const racine = await arbre.racine();
        for (const [cible, contenu] of donnees) await deposer(cible, contenu, md5(contenu));
        const sautes = [];
        for (const f of manquants) {
          if (f.taille > TAILLE_MAX_FICHIER) { sautes.push({ nom: f.nom, cause: 'trop_gros' }); continue; }
          aTemps();
          const chemin = `${DOSSIER_FICHIERS}/${f.nom}`;
          try {
            await deposer(chemin, await coffres.lire(f).catch(ranger('coffre')), f.empreinte, arbre.contient(chemin) ? nomDeVersion(chemin, jour) : undefined);
          } catch (e) {
            // Réseau, accord retiré, Drive plein : ce n'est pas le fichier, le passage s'arrête.
            if (e?.categorie === 'coffre') sautes.push({ nom: f.nom, cause: 'coffre' });
            else if (e instanceof ErreurDrive && (e.code === 'autre' || e.code === 'acces_refuse')) sautes.push({ nom: f.nom, cause: 'drive' });
            else throw e;
          }
        }

        // Une demande posée pendant ce passage reste à faire.
        categorie = 'firestore';
        const demandeAuBout = (await ref.get()).data()?.demande;
        const bilan = { fichiers: liste.length, fichiers_sautes: sautes.slice(0, SAUTES_GARDES), octets_envoyes: octets + Number(etat.octets_en_cours ?? 0), octets_en_cours: 0, essais: 0, plein_dit: null, envoi: null };
        const refuse = sautes.find((x) => x.cause !== 'trop_gros');
        if (refuse) {
          // Refusé : le mois n'est pas fait, nouvel essai demain.
          await noter({ ...bilan, echec_le: new Date(maintenant()).toISOString(), echec_code: 'fichiers_sautes', echec_categorie: refuse.cause });
          await retardTechnique();
          return dire('incomplet', 'ERROR', { sautes: sautes.length, envoyes }, MESSAGE_ALERTE_ECHEC, { categorie: refuse.cause });
        }
        await noter({ ...bilan, mois_fait: mois, reussie_le: new Date(maintenant()).toISOString(), echec_le: null, echecs_suite: 0, ...(demandeAuBout === etat.demande ? { demande: null } : {}) });
        await annoncer({ ok: true, dossier: racine, sautes: sautes.length });
        categorie = 'drive';
        const apres = await drive.compte().catch(() => null);
        if (apres?.limite && apres.occupe !== null && apres.occupe / apres.limite >= SEUIL_REMPLISSAGE) dire('drive_presque_plein', 'ERROR', { pourcent: Math.floor((apres.occupe / apres.limite) * 100) }, MESSAGE_ALERTE_PLEIN);
        // Trop gros : réessayer n'y changerait rien. Le mois est fait, mais dit « incomplet ».
        if (sautes.length) return dire('incomplet', 'ERROR', { sautes: sautes.length, envoyes }, MESSAGE_ALERTE_ECHEC, { categorie: 'coffre' });
        return dire('ok', 'INFO', { envoyes, octets });
      } catch (e) {
        const octetsEnCours = octets + Number(etat.octets_en_cours ?? 0);
        const repris = e instanceof AReprendre;
        const code = repris ? null : (e instanceof ErreurDrive || e?.code === 'regles_a_rejouer' ? e.code : 'autre');
        const ou = e instanceof ErreurDrive ? 'drive' : (e?.categorie ?? categorie);
        // Pas fini (limite de temps) ou réseau : l'envoi reste ouvert pour le passage rapproché, sauf s'il doit être coupé.
        if (repris || code === 'connexion') {
          const sansProgres = envoyes > 0 ? 0 : Number(envoi.sans_progres ?? 0) + (ouvert ? 1 : 0);
          const coupure = sansProgres >= REPRISES_SANS_PROGRES ? 'sans_progres' : (maintenant() - Date.parse(envoi.debut) >= DUREE_MAX_ENVOI_MS ? 'douze_heures' : null);
          await noter({ essais: 0, octets_en_cours: octetsEnCours, envoi: { debut: envoi.debut, sans_progres: sansProgres } });
          if (coupure) return couper(coupure, { envoyes }, repris ? {} : { categorie: ou });
          return repris ? dire('a_reprendre', 'INFO', { envoyes, octets }) : dire('a_reprendre', 'WARNING', { envoyes, code }, undefined, { categorie: ou });
        }
        await noter({ envoi: null, essais: 0, octets_en_cours: octetsEnCours, echec_le: new Date(maintenant()).toISOString(), echec_code: code, echec_categorie: ou });
        if (CAUSES_A_GESTE.includes(code)) await annoncer({ ok: false, cause: code });
        else await retardTechnique();
        return dire('echec', 'ERROR', { code, envoyes }, MESSAGE_ALERTE_ECHEC, { categorie: ou });
      }
    } catch {
      return panne();
    } finally {
      try { await verrou?.set({ verrou_jusqua: null }, { merge: true }); } catch { /* le verrou expire tout seul */ }
    }
  }
  return { passage };
}
