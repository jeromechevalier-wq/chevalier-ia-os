// Lecture et écriture d'un .xlsx (un zip) SANS dépendance : node:zlib seulement.
// Lecture par le répertoire central. Les entrées qu'on ne modifie pas sont recopiées OCTET POUR OCTET (en-tête local, données compressées, descripteur).
import { inflateRawSync, deflateRawSync, crc32 } from 'node:zlib';
import { ErreurPrevisionnel } from './erreurs.js';

export const LIMITES_ZIP = Object.freeze({ fichier: 10 * 1024 * 1024, entrees: 2000, decompresse: 60 * 1024 * 1024 });

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_FIN = 0x06054b50;
const SIG_ZIP64_LOCALISEUR = 0x07064b50;
const SIG_DESCRIPTEUR = 0x08074b50;

const refus = (code, message) => new ErreurPrevisionnel(code, message);

/** Nom d'entrée sûr : ni « .. » comme dossier, ni chemin absolu, ni octet nul. */
export function nomSur(nom) {
  if (!nom || nom.includes('\0')) return false;
  if (nom.startsWith('/') || nom.startsWith('\\') || /^[a-zA-Z]:/.test(nom)) return false;
  return !nom.split(/[\\/]/).some((p) => p === '..');
}

/** @returns {{ entrees: Array, octets: Uint8Array, lire(nom): Buffer|null, trouver(nom) }} */
export function lireZip(entree) {
  const octets = Buffer.isBuffer(entree) ? entree : Buffer.from(entree);
  if (octets.length > LIMITES_ZIP.fichier) throw refus('fichier_trop_gros', 'Ce fichier fait plus de 10 Mo : je ne l\'ouvre pas.');
  // Un classeur Excel protégé par un mot de passe n'est pas un zip : c'est un conteneur ancien (signature D0 CF 11 E0).
  if (octets.length >= 4 && octets.readUInt32BE(0) === 0xd0cf11e0) throw refus('chiffre', 'Ce classeur est protégé par un mot de passe (ou dans l\'ancien format .xls) : je ne peux pas l\'ouvrir.');
  if (octets.length < 22) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
  // Fin du répertoire central : on remonte depuis la fin (22 octets + commentaire de 65 535 au plus).
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 22 - 65535); i--) if (octets.readUInt32LE(i) === SIG_FIN) { fin = i; break; }
  if (fin < 0) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
  if (fin >= 20 && octets.readUInt32LE(fin - 20) === SIG_ZIP64_LOCALISEUR) throw refus('zip64', 'Ce fichier utilise un format de zip trop grand (ZIP64) : je ne l\'ouvre pas.');
  const nombre = octets.readUInt16LE(fin + 10);
  const tailleRep = octets.readUInt32LE(fin + 12);
  const debutRep = octets.readUInt32LE(fin + 16);
  if (nombre === 0xffff || tailleRep === 0xffffffff || debutRep === 0xffffffff) throw refus('zip64', 'Ce fichier utilise un format de zip trop grand (ZIP64) : je ne l\'ouvre pas.');
  if (nombre > LIMITES_ZIP.entrees) throw refus('trop_d_entrees', `Ce fichier contient trop d'éléments (${nombre}, maximum ${LIMITES_ZIP.entrees}) : je ne l'ouvre pas.`);
  if (debutRep + tailleRep > fin) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');

  const entrees = [];
  let p = debutRep;
  let total = 0;
  for (let k = 0; k < nombre; k++) {
    if (p + 46 > octets.length || octets.readUInt32LE(p) !== SIG_CENTRAL) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
    const flags = octets.readUInt16LE(p + 8);
    const methode = octets.readUInt16LE(p + 10);
    const crc = octets.readUInt32LE(p + 16);
    const tailleCompressee = octets.readUInt32LE(p + 20);
    const tailleReelle = octets.readUInt32LE(p + 24);
    const lNom = octets.readUInt16LE(p + 28);
    const lExtra = octets.readUInt16LE(p + 30);
    const lCommentaire = octets.readUInt16LE(p + 32);
    const decalageLocal = octets.readUInt32LE(p + 42);
    const nom = octets.subarray(p + 46, p + 46 + lNom).toString('utf8');
    const centralBrut = octets.subarray(p, p + 46 + lNom + lExtra + lCommentaire);
    if (flags & 0x1 || flags & 0x40 || methode === 99) throw refus('chiffre', 'Ce classeur est chiffré (protégé par un mot de passe) : je ne peux pas l\'ouvrir.');
    if (tailleCompressee === 0xffffffff || tailleReelle === 0xffffffff || decalageLocal === 0xffffffff) throw refus('zip64', 'Ce fichier utilise un format de zip trop grand (ZIP64) : je ne l\'ouvre pas.');
    if (!nomSur(nom)) throw refus('nom_dangereux', 'Ce fichier contient un élément au chemin dangereux : je ne l\'ouvre pas.');
    if (methode !== 0 && methode !== 8) throw refus('methode_inconnue', 'Ce fichier utilise une compression que je ne sais pas lire.');
    total += tailleReelle;
    if (total > LIMITES_ZIP.decompresse) throw refus('zip_bombe', 'Ce fichier devient beaucoup trop gros une fois ouvert (plus de 60 Mo) : je ne l\'ouvre pas.');
    // En-tête local : les longueurs du nom et de l'extra peuvent différer de celles du répertoire central.
    if (decalageLocal + 30 > octets.length || octets.readUInt32LE(decalageLocal) !== SIG_LOCAL) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
    const debutDonnees = decalageLocal + 30 + octets.readUInt16LE(decalageLocal + 26) + octets.readUInt16LE(decalageLocal + 28);
    const finDonnees = debutDonnees + tailleCompressee;
    if (finDonnees > octets.length) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
    let finRecord = finDonnees;
    if (flags & 0x8) finRecord += (finDonnees + 4 <= octets.length && octets.readUInt32LE(finDonnees) === SIG_DESCRIPTEUR) ? 16 : 12;
    if (finRecord > octets.length) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible.');
    entrees.push({
      nom, flags, methode, crc, tailleCompressee, tailleReelle,
      heure: octets.readUInt16LE(p + 12), date: octets.readUInt16LE(p + 14),
      debutLocal: decalageLocal, finLocal: finRecord,
      brutLocal: octets.subarray(decalageLocal, finRecord), // l'enregistrement local entier, recopié tel quel
      centralBrut,
      donnees: octets.subarray(debutDonnees, finDonnees),
    });
    p += 46 + lNom + lExtra + lCommentaire;
  }
  // Deux éléments ne partagent jamais les mêmes octets (sinon un petit fichier cacherait une bombe) et leurs tailles compressées tiennent dans le fichier.
  const parPosition = [...entrees].sort((a, b) => a.debutLocal - b.debutLocal);
  let sommeCompressee = 0;
  for (let k = 0; k < parPosition.length; k++) {
    sommeCompressee += parPosition[k].tailleCompressee;
    if (k > 0 && parPosition[k].debutLocal < parPosition[k - 1].finLocal) throw refus('zip_invalide', 'Ce fichier est abîmé : ses éléments se chevauchent, je ne l\'ouvre pas.');
  }
  if (sommeCompressee > octets.length) throw refus('zip_invalide', 'Ce fichier est abîmé : la taille de ses éléments dépasse celle du fichier.');
  const noms = new Set();
  for (const e of entrees) { if (noms.has(e.nom)) throw refus('zip_invalide', 'Ce fichier n\'est pas un classeur Excel (.xlsx) lisible (deux éléments portent le même nom).'); noms.add(e.nom); }

  let budget = LIMITES_ZIP.decompresse;
  const cache = new Map();
  function lire(nom) {
    const e = entrees.find((x) => x.nom === nom);
    if (!e) return null;
    if (cache.has(nom)) return cache.get(nom);
    let sortie;
    if (e.methode === 0) sortie = Buffer.from(e.donnees);
    else {
      try { sortie = inflateRawSync(e.donnees, { maxOutputLength: Math.max(1, Math.min(e.tailleReelle, budget)) }); }
      catch (err) {
        if (err && err.code === 'ERR_BUFFER_TOO_LARGE') throw refus('zip_bombe', 'Ce fichier devient beaucoup trop gros une fois ouvert : je ne l\'ouvre pas.');
        throw refus('zip_invalide', 'Ce fichier est abîmé : je n\'arrive pas à lire un de ses éléments.');
      }
    }
    if (sortie.length !== e.tailleReelle) throw refus('zip_invalide', 'Ce fichier est abîmé : la taille d\'un de ses éléments ne correspond pas.');
    if ((crc32(sortie) >>> 0) !== e.crc) throw refus('zip_invalide', 'Ce fichier est abîmé : la somme de contrôle d\'un de ses éléments ne correspond pas.');
    budget -= sortie.length;
    if (budget < 0) throw refus('zip_bombe', 'Ce fichier devient beaucoup trop gros une fois ouvert : je ne l\'ouvre pas.');
    cache.set(nom, sortie);
    return sortie;
  }
  return { entrees, octets, lire, trouver: (nom) => entrees.find((x) => x.nom === nom) ?? null };
}

/**
 * Écrit un zip. `elements` : { copie: entrée de lireZip } (recopiée octet pour octet) ou { nom, octets, modele? } (compressée ici ; date et heure du modèle si on le donne).
 */
export function ecrireZip(elements) {
  const morceaux = [];
  const centraux = [];
  let position = 0;
  for (const el of elements) {
    if (el.copie) {
      const e = el.copie;
      morceaux.push(e.brutLocal);
      const central = Buffer.from(e.centralBrut);
      central.writeUInt32LE(position, 42);
      centraux.push(central);
      position += e.brutLocal.length;
    } else {
      const nom = Buffer.from(el.nom, 'utf8');
      const donnees = Buffer.from(el.octets);
      const comp = deflateRawSync(donnees, { level: 6 });
      const heure = el.modele?.heure ?? 0;
      const date = el.modele?.date ?? 0x0021; // 1980-01-01
      const crc = crc32(donnees) >>> 0;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(SIG_LOCAL, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
      local.writeUInt16LE(heure, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(donnees.length, 22); local.writeUInt16LE(nom.length, 26); local.writeUInt16LE(0, 28);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(SIG_CENTRAL, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
      central.writeUInt16LE(heure, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
      central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(donnees.length, 24); central.writeUInt16LE(nom.length, 28);
      central.writeUInt32LE(position, 42);
      morceaux.push(local, nom, comp);
      centraux.push(Buffer.concat([central, nom]));
      position += 30 + nom.length + comp.length;
    }
  }
  const debutRep = position;
  const rep = Buffer.concat(centraux);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(SIG_FIN, 0); fin.writeUInt16LE(centraux.length, 8); fin.writeUInt16LE(centraux.length, 10);
  fin.writeUInt32LE(rep.length, 12); fin.writeUInt32LE(debutRep, 16);
  return Buffer.concat([...morceaux, rep, fin]);
}
