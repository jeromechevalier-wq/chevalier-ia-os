// Sauvegarde du client (spec « sauvegardes et restauration », partie C, PR C2) : le dépôt de chaque mois dans le Drive du client.
//   Sauvegarde Chevalier IA / Fichiers/…            chaque fichier une seule fois ; un fichier changé est déposé À CÔTÉ de l'ancien
//   Sauvegarde Chevalier IA / Données AAAA-MM/…     fabriqué par fabriquer.js (C1) ; « Liste des fichiers.csv » part en dernier : sa présence dit que les données sont entières
// La fonction passe toutes les heures et ne fait rien tant que le mois est fait. La vérité est le Drive : à chaque passage on relit ce qui y est, on n'ajoute que ce qui manque
// (reprise après un arrêt, aucun doublon). Rien n'est effacé ni réécrit. L'état gardé dans Firestore ne sert qu'à ne pas recommencer un mois fini et à alerter.
import { createHash } from 'node:crypto';
import { fabriquerSauvegarde, moisDeParis, DOSSIER_FICHIERS } from './fabriquer.js';
import { jetonDAcces, creerDrive, md5, ErreurDrive } from './drive.js';
import { SECRET_BASE, nomSecretReglage, nomSecretAccord, lireBaseSauvegarde, lireReglage, lireAccord, secretAbsent } from './branchement.js';

export const DOSSIER_RACINE = 'Sauvegarde Chevalier IA';
export const DOCUMENT_ETAT = 'sauvegarde_client/etat';
export const DELAI_FONCTION_SECONDES = 1800;
/** Au-delà, on s'arrête proprement : le passage suivant reprend (le dernier envoi a le temps de finir). */
export const BUDGET_MS = 1_100_000;
export const JOURS_DE_RETARD = 35;
export const SEUIL_REMPLISSAGE = 0.8;
/** Autant de passages ratés (réseau) ou coupés de suite avant d'alerter. */
export const ESSAIS_AVANT_ALERTE = 3;
export const MESSAGE_ALERTE_ECHEC = 'sauvegarde du client en échec';
export const MESSAGE_ALERTE_RETARD = 'sauvegarde du client sans réussite depuis plus de 35 jours';
export const MESSAGE_ALERTE_PLEIN = 'sauvegarde du client : Drive rempli à 80 % ou plus';
const JOUR_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Les collections racine d'un projet à plusieurs espaces (la plateforme des clients) : leur présence interdit la sauvegarde, qui lit tout le projet. */
export const COLLECTIONS_PARTAGEES = Object.freeze(['clients', 'marques']);

/** La marque courte d'un texte (les « propriétés » d'un fichier Drive sont limitées en longueur). */
export const marque = (t) => createHash('sha256').update(String(t)).digest('hex').slice(0, 40);

class AReprendre extends Error {}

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
          if (f.name.endsWith('/')) continue;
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

/** Le Drive vu comme une arborescence, à partir de ce qui y est déjà. */
async function ouvrirArbre(drive) {
  const dossiers = new Map();
  const fichiers = new Map(); // marque du chemin → marques des contenus entiers déjà là
  for (const f of await drive.lister()) {
    const p = f.appProperties ?? {};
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
    const id = await drive.creerDossier({ nom: chemin === '' ? DOSSIER_RACINE : chemin.slice(coupe + 1), parent, proprietes: { genre: 'dossier', chemin: cle } });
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
      await drive.creerFichier({ nom, parent, octets, proprietes: { genre: 'fichier', chemin: marque(chemin), contenu: marque(contenu), md5: md5(octets) } });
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
 * Tout est injecté : lireSecret, ouvrirConnexion(config), firestore, storage (Cloud Storage), coffreParDefaut() (ou null), fetch, maintenant, journal.
 * `passage()` rend { motif, … } et ne lève jamais.
 */
export function creerServiceSauvegardeClient({ lireSecret, ouvrirConnexion, firestore, storage, coffreParDefaut = () => null, fetch = globalThis.fetch, maintenant = Date.now, journal = () => {} }) {
  async function passage() {
    const debut = maintenant();
    const date = new Date(debut);
    const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    const dire = (motif, severity = 'INFO', plus = {}, message = `sauvegarde du client : ${motif}`) => {
      journal({ severity, message, evenement: 'sauvegarde_client', motif, dureeMs: maintenant() - debut, ...plus });
      return { motif, ...plus };
    };

    // a. Branchée ? Sans les trois secrets, rien n'est lu ni envoyé.
    let config;
    let reglage;
    let accord;
    try {
      config = lireBaseSauvegarde(await lireSecret(SECRET_BASE));
      reglage = lireReglage(await lireSecret(nomSecretReglage(config.espace)));
    } catch (e) {
      return secretAbsent(e) ? dire('pas_branchee') : dire('reglage_illisible', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);
    }
    if (!reglage) return dire('reglage_illisible', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);
    try {
      accord = lireAccord(await lireSecret(nomSecretAccord(config.espace)));
    } catch (e) {
      return secretAbsent(e) ? dire('sans_accord') : dire('accord_illisible', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);
    }
    if (!accord || accord.compte !== reglage.compte) return dire('sans_accord', 'WARNING');

    try {
      const ref = firestore.doc(DOCUMENT_ETAT);
      const etat = (await ref.get()).data() ?? {};
      const noter = (champs) => ref.set(champs, { merge: true });

      // Jamais dans un projet qui sert plusieurs espaces : Firestore et les fichiers y sont lus en entier.
      if (!config.seulEspace || (await firestore.listCollections()).some((c) => COLLECTIONS_PARTAGEES.includes(c.id))) return dire('projet_partage', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);

      // b. Trop vieux ? Une alerte par jour, même si les passages se terminent mal ou pas du tout.
      const reference = Date.parse(etat.reussie_le ?? accord.le);
      if (debut - reference > JOURS_DE_RETARD * JOUR_MS && !(debut - Date.parse(etat.retard_dit_le) < JOUR_MS)) {
        dire('retard', 'ERROR', {}, MESSAGE_ALERTE_RETARD);
        await noter({ retard_dit_le: date.toISOString() });
      }

      // c. Rien à faire ce mois-ci ? (`demande` : « à la demande », une date posée à la main fait repartir un envoi complet dans « Données AAAA-MM-JJ ».)
      const mois = moisDeParis(date);
      const demande = DATE.test(etat.demande ?? '') ? etat.demande : null;
      if (!demande && etat.mois_fait === mois) return dire('deja_fait');
      // Après un échec : un seul essai par jour (pas une alerte par heure). Un nouvel accord fait repartir tout de suite.
      if (debut - Date.parse(etat.echec_le) < JOUR_MS - 60_000 && !(Date.parse(accord.le) > Date.parse(etat.echec_le))) return dire('attente_apres_echec');
      const coupes = Number(etat.essais ?? 0);
      if (coupes >= ESSAIS_AVANT_ALERTE) dire('passages_coupes', 'ERROR', { essais: coupes }, MESSAGE_ALERTE_ECHEC);
      await noter({ essais: coupes + 1 });

      let envoyes = 0;
      let octets = 0;
      try {
        const jeton = await jetonDAcces({ fetch, clientId: reglage.clientId, clientSecret: reglage.clientSecret, refreshToken: accord.refreshToken });
        const drive = creerDrive({ fetch, jeton });
        const compte = await drive.compte();
        if (compte.email.toLowerCase() !== reglage.compte) throw new ErreurDrive('acces_refuse');
        const arbre = await ouvrirArbre(drive);
        await arbre.racine();
        const aTemps = () => { if (maintenant() - debut > BUDGET_MS) throw new AReprendre(); };
        const deposer = async (chemin, contenu, empreinte, nom) => {
          aTemps();
          await arbre.ajouter(chemin, contenu, empreinte, nom);
          envoyes += 1;
          octets += contenu.length;
        };

        const coffres = creerCoffres({ storage, coffres: [config.bucket, coffreParDefaut(), ...config.coffres].filter(Boolean), facultatif: coffreParDefaut() });
        const liste = await coffres.lister();

        // d. Les données, d'abord : une seule fabrication, « Liste des fichiers.csv » en dernier.
        const dossier = `Données ${demande ?? mois}`;
        if (!arbre.contient(`${dossier}/Liste des fichiers.csv`)) {
          const cx = await ouvrirConnexion(config);
          let casse = true;
          try {
            await fabriquerSauvegarde({
              interroger: cx.interroger, espace: config.espace, firestore, stockage: { lister: async () => liste }, maintenant: date,
              ecrire: async (chemin, contenu) => {
                const cible = `${dossier}${chemin.slice(chemin.indexOf('/'))}`;
                if (!arbre.contient(cible)) await deposer(cible, contenu, md5(contenu));
              },
            });
            casse = false;
          } finally {
            cx.liberer(casse);
          }
        }

        // e. Les fichiers : seulement les neufs et les changés. La place est vérifiée avant de commencer.
        const manquants = liste.filter((f) => !arbre.aCeContenu(`${DOSSIER_FICHIERS}/${f.nom}`, f.empreinte));
        const aEnvoyer = manquants.reduce((s, f) => s + f.taille, 0);
        if (compte.limite !== null && compte.occupe !== null && aEnvoyer > compte.limite - compte.occupe - octets) throw new ErreurDrive('drive_plein');
        for (const f of manquants) {
          aTemps();
          const chemin = `${DOSSIER_FICHIERS}/${f.nom}`;
          await deposer(chemin, await coffres.lire(f), f.empreinte, arbre.contient(chemin) ? nomDeVersion(chemin, jour) : undefined);
        }

        await noter({ mois_fait: mois, reussie_le: new Date(maintenant()).toISOString(), fichiers: liste.length, octets_envoyes: octets + Number(etat.octets_en_cours ?? 0), octets_en_cours: 0, essais: 0, reseau: 0, echec_le: null, demande: null });
        const apres = await drive.compte().catch(() => null);
        if (apres?.limite && apres.occupe !== null && apres.occupe / apres.limite >= SEUIL_REMPLISSAGE) dire('drive_presque_plein', 'ERROR', { pourcent: Math.floor((apres.occupe / apres.limite) * 100) }, MESSAGE_ALERTE_PLEIN);
        return dire('ok', 'INFO', { envoyes, octets });
      } catch (e) {
        const octetsEnCours = octets + Number(etat.octets_en_cours ?? 0);
        if (e instanceof AReprendre) { await noter({ essais: 0, reseau: 0, octets_en_cours: octetsEnCours }); return dire('a_reprendre', 'INFO', { envoyes, octets }); }
        const code = e instanceof ErreurDrive || e?.code === 'regles_a_rejouer' ? e.code : 'autre';
        // Réseau : on reprend à l'heure suivante, sans alerte, jusqu'au troisième passage raté de suite.
        const reseau = code === 'connexion' ? Number(etat.reseau ?? 0) + 1 : 0;
        if (code === 'connexion' && reseau < ESSAIS_AVANT_ALERTE) { await noter({ essais: 0, reseau, octets_en_cours: octetsEnCours }); return dire('a_reprendre', 'WARNING', { envoyes, code }); }
        await noter({ essais: 0, reseau: 0, octets_en_cours: octetsEnCours, echec_le: new Date(maintenant()).toISOString(), echec_code: code });
        return dire('echec', 'ERROR', { code, envoyes }, MESSAGE_ALERTE_ECHEC);
      }
    } catch {
      return dire('panne', 'ERROR', {}, MESSAGE_ALERTE_ECHEC);
    }
  }
  return { passage };
}
