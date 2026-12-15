// Module Trésorerie, PR 9 : la ROUTINE de l'e-mail du lundi. Toutes les heures (fonction planifiée), elle ne fait quelque chose que le jour et l'heure réglés : lit la trésorerie (UN seul état, lecture seule,
// identité du robot de lecture de la migration 085, aucune migration nouvelle), fabrique le contenu (tresorerie-courriel-contenu.js, mêmes chiffres que l'écran) et le classeur Excel (même fabricant que le bouton
// « Excel »), puis l'envoie (tresorerie-courriel-envoi.js, le seul fichier qui parle à un serveur d'envoi) aux personnes AUTORISÉES seulement.
// Règles : aucun destinataire autorisé = aucun envoi ; une adresse qui n'est ni dans comptes_tresorerie ni dans comptes_jerome_seul n'est jamais écrite ; le classeur (salaires) n'est joint que pour ces personnes,
// borné à 10 Mo (au-delà : e-mail sans pièce jointe, avec la phrase qui renvoie à l'écran) ; l'e-mail ne dépend d'aucun dossier du client. Échec : UNE ligne de journal en ERREUR au message fixe (alerte Google),
// jamais un montant, un nom, une adresse ni le texte d'une erreur. Tout est injecté : les tests tournent sans base ni réseau.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_COPIE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { listeDeComptes } from '../securite/reglages-maison.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { lireDonneesExcel, fabriquerExcelDepuis, ligneBrute, enCentimes, LIGNES_MAX, lireDerniereCopie } from './tresorerie-base.js';
import { etatSauvegarde } from './tresorerie-sauvegarde-nuit.js';
import { construirePrevision, LIGNES_PREVISION_MAX } from './tresorerie-prevision.js';
import { construireCourriel } from './tresorerie-courriel-contenu.js';
import { lireReglageEnvoi, CODES_ENVOI } from './tresorerie-courriel-envoi.js';

export const MESSAGE_ALERTE_COURRIEL = 'tresorerie courriel du lundi : echec';
export const MESSAGE_COURRIEL_ENVOYE = 'tresorerie courriel du lundi : envoye';
export const CODES_ECHEC_COURRIEL = Object.freeze([...CODES_ENVOI, 'lecture', 'reglages', 'non_autorises', 'pas_installe']);
export const JOUR_DEFAUT = 1;      // lundi
export const HEURE_DEFAUT = 7;
export const PIECE_MAX_OCTETS = 10 * 1024 * 1024;
export const ESSAIS_ENVOI = 3;
const ROBOT = Object.freeze({ voie: 'robot_copie', utilisateur: UTILISATEUR_ROBOT_COPIE });
const SQL_ENTRER_COPIE = 'select public.tresorerie_entrer_copie() as qui';
const CODES_SILENCE = new Set(['42883', '42P01', '3F000']);   // migration pas installée : la routine finit sans bruit
const JOURS = Object.freeze({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 });

/** Le nom du secret d'envoi : `<ESPACE>_TRESORERIE_SMTP` (jamais une valeur de la base). */
export const nomSecretEnvoi = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_TRESORERIE_SMTP`;

/** Une ligne du journal du serveur : liste blanche, codes et nombres seulement. */
export function ligneDeJournalCourriel(entree) {
  const ligne = { severity: entree?.severity === 'ERROR' ? 'ERROR' : (entree?.severity === 'WARNING' ? 'WARNING' : 'INFO') };
  if (typeof entree?.message === 'string') ligne.message = entree.message.slice(0, 120);
  for (const c of ['evenement', 'motif', 'code', 'dureeMs', 'destinataires', 'copies', 'refusees', 'nb_retard', 'piece', 'acceptes', 'rejetes']) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/** Les réglages de la fiche de la maison : mal formé = défaut (jamais un refus). `malForme` : un réglage de l'e-mail était mal formé (annoncé par l'alerte « reglages »). Liste `a` vide = aucun envoi.
 *  Le dimanche, les heures 2 et 3 sont refusées (changement d'heure : 2 h n'existe pas en mars, 3 h existe deux fois en octobre) : le défaut s'applique et le réglage est dit mal formé. */
export function lireParametres(fiche) {
  const entier = (v, min, max, defaut) => (Number.isInteger(v) && v >= min && v <= max ? v : defaut);
  let jour = entier(fiche?.tresorerie_courriel_jour, 1, 7, JOUR_DEFAUT);
  let heure = entier(fiche?.tresorerie_courriel_heure, 0, 23, HEURE_DEFAUT);
  let malForme = fiche?.tresorerie_courriel_mal_forme === true;
  if (jour === 7 && (heure === 2 || heure === 3)) { jour = JOUR_DEFAUT; heure = HEURE_DEFAUT; malForme = true; }
  return { a: [...(fiche?.tresorerie_courriel_a ?? [])], copie: [...(fiche?.tresorerie_courriel_copie ?? [])], jour, heure, malForme };
}

/** Le jour (1 = lundi … 7) et l'heure à Paris. */
export function momentParis(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { jour: JOURS[p.weekday] ?? 0, heure: Number(p.hour) };
}

/** Les adresses du réglage qui sont autorisées à voir la trésorerie (comptes_tresorerie ou comptes_jerome_seul) : { gardees, refusees (nombre) }. */
export async function adressesAutorisees(souhaitees, { comptesTresorerie, comptesTitulaires }) {
  const permis = new Set([...(await listeDeComptes(comptesTresorerie)), ...(await listeDeComptes(comptesTitulaires))].map((e) => String(e).trim().toLowerCase()));
  const gardees = [...new Set(souhaitees.map((e) => String(e).trim().toLowerCase()))].filter((e) => permis.has(e));
  return { gardees, refusees: souhaitees.length - souhaitees.filter((e) => permis.has(String(e).trim().toLowerCase())).length };
}

/**
 * L'état lu par l'écran (jamais une adresse ni un secret) : { destinataires, copie, refusees, jour, heure, envoi_branche }. `lireSecret(nom)` rend le texte ou lève.
 */
export async function etatCourriel({ fiche, comptesTresorerie, comptesTitulaires, lireSecret, espace }) {
  const p = lireParametres(fiche);
  const a = await adressesAutorisees(p.a, { comptesTresorerie, comptesTitulaires });
  const c = await adressesAutorisees(p.copie, { comptesTresorerie, comptesTitulaires });
  let branche = false;
  try { branche = lireReglageEnvoi(await lireSecret(nomSecretEnvoi(espace))) !== null; } catch { branche = false; }
  return { destinataires: a.gardees.length, copie: c.gardees.length, refusees: a.refusees + c.refusees, jour: p.jour, heure: p.heure, envoi_branche: branche };
}

/**
 * Fabrique le service. Injecté : lireConfiguration, ouvrirConnexion, lireReglages (la fiche), comptesTresorerie, comptesTitulaires, lireModulesActifs, lireSecret(nom), envoyer(args),
 * verrou { prendre(id) → vrai si pris, faux s'il existe déjà ; rendre(id) } (un par jour et par espace, hors base), adresseApp() (le lien de l'écran), maintenant (ms), dormir(ms), journal(evenement).
 * Rend `{ passage() }`. Règle : passé le test du jour et de l'heure, avec des adresses réglées, TOUTE sortie sans envoi (sauf « module éteint », voulu) est une alerte (`echec`).
 */
export function creerServiceCourriel({ pieceMaxOctets = PIECE_MAX_OCTETS, lireConfiguration, ouvrirConnexion, lireReglages, comptesTresorerie, comptesTitulaires, lireModulesActifs, lireSecret, envoyer, verrou = { prendre: async () => true, rendre: async () => {} }, adresseApp = () => '', maintenant = Date.now, dormir = (ms) => new Promise((f) => { setTimeout(f, ms); }), journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function passage() {
    const debut = maintenant();
    const dire = (motif, severity = 'INFO', plus = {}) => { journal({ severity, message: `tresorerie courriel du lundi : ${motif}`, evenement: 'tresorerie_courriel', motif, dureeMs: maintenant() - debut, ...plus }); return { motif, ...plus }; };
    const echec = (code, plus = {}) => { const c = CODES_ECHEC_COURRIEL.includes(code) ? code : 'autre'; journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COURRIEL, evenement: 'tresorerie_courriel', code: c, dureeMs: maintenant() - debut, ...plus }); return { motif: 'echec', code: c }; };

    let fiche;
    try { fiche = await lireReglages(); } catch { return dire('fiche_illisible', 'WARNING'); }
    const p = lireParametres(fiche);
    const m = momentParis(maintenant());
    if (m.jour !== p.jour || m.heure !== p.heure) return { motif: 'pas_l_heure' };   // 23 passages sur 24 : aucune ligne de journal
    if (p.malForme) return echec('reglages');
    if (p.a.length === 0) return dire('aucun_destinataire');   // réglage vide = aucun envoi, voulu
    let config;
    try { config = await lireConfiguration(); } catch (e) { return echec('reglages', { motif: e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible' }); }
    try { if (!(await lireModulesActifs()).includes('tresorerie')) return dire('module_eteint'); } catch { return echec('reglages', { motif: 'modules_illisibles' }); }
    let a;
    let c;
    try {
      a = await adressesAutorisees(p.a, { comptesTresorerie, comptesTitulaires });
      c = await adressesAutorisees(p.copie, { comptesTresorerie, comptesTitulaires });
    } catch { return echec('reglages', { motif: 'liste_illisible' }); }
    const refusees = a.refusees + c.refusees;
    if (a.gardees.length === 0) return echec('non_autorises', { refusees });

    let lu;
    try {
      // T1b : la date de la dernière copie réussie, dans la MÊME transaction (vue des copies, 085) ; une lecture impossible ne bloque pas l'e-mail (« – (pas pu être lue) »).
      lu = await acces.dansTransaction(config, ROBOT, true, async (cx) => { await cx.interroger(SQL_ENTRER_COPIE); const d = await lireDonneesExcel(cx); return { ...d, derniere: await lireDerniereCopie(cx) }; }, null, { repeatableRead: true });
    } catch (e) {
      if (e instanceof ConfigurationAbsente || CODES_SILENCE.has(e?.code)) return echec('pas_installe');
      return echec('lecture', { motif: e instanceof ErreurConnexionBase ? 'base_injoignable' : 'panne' });
    }
    let contenu;
    let piece = null;
    try {
      // Les mêmes contrôles que l'aperçu de l'écran (porte) : taille des lectures et date.
      if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw new Error('date');
      if (lu.rows.length > LIGNES_MAX || lu.lignes.length > LIGNES_PREVISION_MAX) throw new Error('trop_de_lignes');
      const prevision = construirePrevision({ aujourdhui: lu.aujourdhui, resume: lu.resume, semaines: lu.semaines, lignes: lu.lignes }, enCentimes);
      const lignes = lu.rows.map(ligneBrute);
      // Le classeur : le même fabricant que le bouton « Excel ». Trop gros ou impossible à fabriquer : l'e-mail part sans, avec la phrase qui renvoie à l'écran.
      try {
        const f = fabriquerExcelDepuis(lu);
        if (f.octets.length <= pieceMaxOctets) piece = { nom: f.nom, contenu: f.octets };
      } catch { piece = null; }
      // T1b : le lien du dossier des copies (fabriqué depuis le réglage, jamais un identifiant de fichier) et la dernière copie réussie ; réglage absent = « pas encore branchée ».
      const { lien: lienDossier } = await etatSauvegarde({ lireSecret, espace: config.espace });
      const sauvegarde = lienDossier ? { lien: lienDossier, derniere_jour: lu.derniere.jour, lue: lu.derniere.lue } : null;
      contenu = construireCourriel({ lignes, prevision, aujourdhui: lu.aujourdhui, lien: adresseApp(), piece: piece ? { nom: piece.nom } : null, sauvegarde });
    } catch { return echec('lecture', { motif: 'contenu' }); }

    let reglage = null;
    try { reglage = await lireSecret(nomSecretEnvoi(config.espace)); } catch { reglage = null; }
    if (lireReglageEnvoi(reglage) === null) return echec('reglage_smtp');

    // Un seul envoi par jour et par espace : le verrou est pris AVANT d'envoyer. Il n'est rendu que si rien n'a pu partir (échec avant l'envoi du contenu) ; dans le doute il reste, et l'alerte le dit.
    const idVerrou = `${nomPourNommer(String(config.espace))}_${lu.aujourdhui}`;
    let pris = false;
    try { pris = await verrou.prendre(idVerrou); } catch { return echec('reglages', { motif: 'verrou_illisible' }); }
    if (!pris) return dire('deja_envoye');
    let code = 'autre';
    let ok = false;
    for (let essai = 1; essai <= ESSAIS_ENVOI; essai += 1) {
      try {
        const r = await envoyer({ reglage, a: a.gardees, cc: c.gardees, objet: contenu.objet, texte: contenu.texte, html: contenu.html, jour: lu.aujourdhui, piece });
        const rejetes = Number.isInteger(r?.rejetes) ? r.rejetes : 0;
        dire('envoye', 'INFO', { message: MESSAGE_COURRIEL_ENVOYE, destinataires: a.gardees.length, copies: c.gardees.length, refusees, nb_retard: contenu.rubriques[0].nb, piece: piece ? 'jointe' : 'absente', acceptes: Number.isInteger(r?.acceptes) ? r.acceptes : 0, rejetes });
        if (rejetes > 0) return { ...echec('smtp_refuse', { rejetes, acceptes: r.acceptes }), motif: 'envoye_partiel' };   // une adresse n'a rien reçu : alerte
        ok = true;
        return { motif: 'envoye' };
      } catch (e) {
        code = CODES_ENVOI.includes(e?.code) ? e.code : 'autre';
        const avant = e?.avantContenu === true;
        if (!avant) break;   // le contenu a pu partir (ou refus définitif) : jamais de nouvel essai
        if (essai < ESSAIS_ENVOI) await dormir(2000 * essai);
        else { try { await verrou.rendre(idVerrou); } catch { /* le verrou reste : au pire un lundi manqué, jamais un double */ } }
      }
    }
    if (!ok && code === 'reglage_smtp') { try { await verrou.rendre(idVerrou); } catch { /* idem */ } }
    return echec(code, { destinataires: a.gardees.length });
  }

  return { passage };
}
