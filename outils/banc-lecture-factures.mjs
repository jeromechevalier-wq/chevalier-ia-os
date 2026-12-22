#!/usr/bin/env node
// BANC D'ESSAI de la lecture automatique des factures d'achat : rejoue le VRAI moteur (functions/src/base/lecture-factures/moteur.js) et les VRAIS contrôles
// (js/modules/achatsfactures/controles.js) sur un PDF, étape par étape, et cherche les FAILLES avant qu'elles n'arrivent chez un client.
// AUCUNE écriture : ni base, ni stockage, ni fichier (le banc ne fait que LIRE le PDF donné et AFFICHER). La clé de l'IA vient UNIQUEMENT de la variable d'environnement
// OPENROUTER_API_KEY : jamais lue dans un fichier, jamais affichée. Mode d'emploi : docs/banc-essai-lecture.md.
//   node outils/banc-lecture-factures.mjs <fichier.pdf|dossier> [--espace-nom "Nom" ...] [--espace-alias "Alias" ...] [--espace-siren 123456782] [--espace-siret 12345678200010]
//        [--sans-ia] [--json] [--rejoue reponses.json]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { analyserFichier, FORMATS } from '../functions/src/base/lecture-factures/format.js';
import { lireFacture, memeNom } from '../functions/src/base/lecture-factures/moteur.js';
import { dollarsEnEuros, texteEuros } from '../functions/src/base/lecture-factures/conversion.js';
import { creerClientIA } from '../functions/src/base/lecture-factures/client-ia.js';
import { regleDuFournisseur } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { aliasSur } from '../js/modules/achatscommun/identite-destinataire.js';
import { controlerFacture, synthese, sirenDe, normaliserIban, numeroNormalise, ibanValide, luhnValide } from '../js/modules/achatsfactures/controles.js';

/** Le point d'entrée du moteur, le MÊME que celui du chemin de production (functions/src/base/lecture-courrier.js) : un test le verrouille. */
export const POINT_ENTREE_LECTURE = lireFacture;

const arrondi = (n) => Math.round(n * 100) / 100;
const euros = (n) => (n === null || n === undefined ? '–' : `${String(arrondi(n).toFixed(2)).replace('.', ',')} €`);
const chiffres = (v) => String(v ?? '').replace(/\D/g, '');
const normalise = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ------------------------------------------------------------------------------------------------ arguments
export const AIDE = `Banc d'essai de la lecture des factures (aucune écriture nulle part).

  node outils/banc-lecture-factures.mjs <fichier.pdf | dossier> [options]

Options
  --espace-nom "Nom"      nom de l'entreprise qui REÇOIT les factures (le client ; à répéter si plusieurs noms)
  --espace-alias "Alias"  un nom sous lequel le client est écrit sur ses factures sans être son nom légal (facultatif ; à répéter)
  --espace-siren 123456782   son SIREN (9 chiffres)       --espace-siret 12345678200010   son SIRET (14 chiffres)
  --sans-ia               aucune lecture par l'IA, aucun appel payant : seulement le tri du format, le texte et ce qu'on voit dedans
  --rejoue reponses.json  rejoue des réponses d'IA déjà enregistrées (un tableau JSON) au lieu d'appeler l'IA : aucune clé, aucun coût
  --json                  tout le rapport en JSON (pour garder ou comparer)

La clé de l'IA : variable d'environnement OPENROUTER_API_KEY seulement (jamais lue dans un fichier, jamais affichée).
Exemple : OPENROUTER_API_KEY=... node outils/banc-lecture-factures.mjs ~/Bureau/facture.pdf --espace-nom "Mon Entreprise" --espace-siren 123456782`;

/** Lit la ligne de commande. Rend { cible, espace, sansIa, json, rejoue, aide, erreur }. */
export function lireArguments(argv) {
  const r = { cible: null, noms: [], alias: [], siren: null, siret: null, sansIa: false, json: false, rejoue: null, aide: false, erreur: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const valeur = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) { r.erreur = `L'option ${a} attend une valeur.`; return null; } return v; };
    if (a === '--sans-ia') r.sansIa = true;
    else if (a === '--json') r.json = true;
    else if (a === '--aide' || a === '--help' || a === '-h') r.aide = true;
    else if (a === '--espace-nom') { const v = valeur(); if (v) r.noms.push(v); }
    else if (a === '--espace-alias') { const v = valeur(); if (v) r.alias.push(v); }
    else if (a === '--espace-siren') r.siren = valeur();
    else if (a === '--espace-siret') r.siret = valeur();
    else if (a === '--rejoue') r.rejoue = valeur();
    else if (a.startsWith('--')) r.erreur = `Option inconnue : ${a}`;
    else if (r.cible === null) r.cible = a;
    else r.erreur = `Un seul fichier ou dossier à la fois (reçu aussi : ${a}).`;
  }
  const espace = r.noms.length || r.alias.length || r.siren || r.siret ? { noms: r.noms, alias: r.alias.filter(aliasSur), siren: r.siren ?? undefined, siret: r.siret ?? undefined } : null;
  return { cible: r.cible, espace, sansIa: r.sansIa, json: r.json, rejoue: r.rejoue, aide: r.aide, erreur: r.erreur };
}

// ------------------------------------------------------------------------------------------------ clients IA
/** Enregistre chaque appel (ce que l'IA a reçu, ce qu'elle a répondu) autour d'un vrai client ou d'un faux. */
export function enregistreur(client) {
  const appels = [];
  return {
    appels,
    async completer(d) {
      const contenu = d.messages?.[0]?.content;
      const consigne = Array.isArray(contenu) ? (contenu.find((c) => c.type === 'text')?.text ?? '') : String(contenu ?? '');
      const piece = Array.isArray(contenu) ? contenu.find((c) => c.type === 'file')?.file : null;
      const ligne = {
        modele: d.modele, moteur_pdf: d.moteurPdf ?? null, consigne, fichier_joint: piece ? { nom: piece.filename, octets_base64: String(piece.file_data ?? '').length } : null,
        id: null, reponse_brute: null, jetons_entree: null, jetons_sortie: null, cout_dollars: null, tronquee: false, erreur: null,
      };
      appels.push(ligne);
      try {
        const rep = await client.completer(d);
        Object.assign(ligne, { id: rep.id ?? null, reponse_brute: rep.texte ?? '', jetons_entree: rep.jetons_entree ?? null, jetons_sortie: rep.jetons_sortie ?? null, cout_dollars: rep.cout_dollars ?? null, tronquee: rep.tronquee === true });
        return rep;
      } catch (e) { ligne.erreur = String(e?.message ?? e).slice(0, 200); throw e; }
    },
  };
}
/** Pas d'IA : tout appel échoue, la lecture dit « lecture IA non faite ». */
export const clientSansIa = () => ({ async completer() { throw Object.assign(new Error('Lecture par l\'IA désactivée (--sans-ia).'), { sansIa: true }); } });
/** Rejoue des réponses figées, dans l'ordre (objet = JSON, texte = tel quel, Error = échec). Aucun réseau, aucun coût. */
export function clientRejoue(reponses) {
  let n = 0;
  return { async completer(d) {
    const r = reponses[n++];
    if (r === undefined) throw new Error(`Réponse rejouée manquante pour l'appel n° ${n} (le fichier de réponses en contient ${reponses.length}).`);
    if (r instanceof Error) throw r;
    return { texte: typeof r === 'string' ? r : JSON.stringify(r), cout_dollars: null, jetons_entree: null, jetons_sortie: null, id: `rejoue-${n}`, modele: d.modele, duree_ms: 0 };
  } };
}

// ------------------------------------------------------------------------------------------------ ce que le texte contient
const MOTIF_IBAN = /\b[A-Z]{2}\d{2}(?:[ .|-]?[A-Z0-9]){11,30}\b/g;
const MOTIF_NUMERO_SIREN = /(siret|siren|rcs|r\.c\.s)[^0-9]{0,25}((?:\d[ .|]?){9,14})/gi;
const MOTIF_BL = /\b(?:bon(?:s)?\s+de\s+livraison|b\.?\s?l\.?)\s*(?:n[°o]?\s*|num[ée]ro\s*)?:?\s*([A-Z0-9][A-Z0-9/-]{3,})/gi;
const MOTIF_REMISE_AVANT = /\b(?:remise|rabais|ristourne)\b((?:(?!tva|taux|t\.v\.a)[^\n%]){0,40}?)(\d{1,2}(?:[.,]\d{1,2})?)\s*%/gi;
const MOTIF_REMISE_APRES = /(\d{1,2}(?:[.,]\d{1,2})?)[ \t]*%[ \t]*(?:de[ \t]+)?(?:remise|rabais|ristourne)/gi;

/** Le plus long début valide d'un candidat : un IBAN suivi de « BIC … » ou d'un mot en majuscules sur la même ligne n'est pas perdu. */
function ibanDe(candidat) {
  if (!candidat) return null;
  for (let n = Math.min(34, candidat.length); n >= 15; n--) if (ibanValide(candidat.slice(0, n))) return candidat.slice(0, n);
  return candidat.startsWith('FR') && candidat.length >= 27 ? candidat.slice(0, 27) : null;
}

/** Ce que le TEXTE du PDF contient : IBAN, numéros de bon de livraison, remises en %, SIREN/SIRET, et si le nom du client y figure. Sans appel : pur. */
export function observerTexte(texte, espace = null) {
  const t = String(texte ?? '');
  const ibans = [...new Set([...t.matchAll(MOTIF_IBAN)].map((m) => ibanDe(normaliserIban(m[0]))).filter(Boolean))];
  const motIban = /\biban\b/i.test(t);
  const bons = [...new Set([...t.matchAll(MOTIF_BL)].map((m) => m[1].replace(/[-/]+$/, '')).filter((x) => /\d/.test(x) && !/^\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$/.test(x)))];
  const remises = [...new Set([...[...t.matchAll(MOTIF_REMISE_AVANT)].map((m) => m[2]), ...[...t.matchAll(MOTIF_REMISE_APRES)].map((m) => m[1])].map((v) => Number(v.replace(',', '.'))).filter((n) => n > 0 && n <= 100))];
  const sirens = [];
  for (const m of t.matchAll(MOTIF_NUMERO_SIREN)) {
    const d = chiffres(m[2]); if (d.length < 9) continue;
    const siren = d.slice(0, 9);
    if (luhnValide(siren) && !sirens.some((s) => s.siren === siren)) sirens.push({ siren, siret: d.length >= 14 ? d.slice(0, 14) : null });
  }
  const nomsEspace = (espace?.noms ?? []).filter(Boolean);
  const nomDuClientDansLeTexte = nomsEspace.filter((n) => normalise(t).includes(normalise(n)));
  return { ibans, mot_iban: motIban, bons_de_livraison: bons, remises_pct: remises, sirens, nom_du_client_dans_le_texte: nomDuClientDansLeTexte };
}

/** Le montant s'écrit-il quelque part dans le texte (séparateurs de milliers et virgule ignorés) ? */
function montantDansTexte(texte, n) {
  if (n === null || n === undefined) return true;
  const t = String(texte).replace(/(\d)[  |.](?=\d{3}(?!\d))/g, '$1').replace(/,/g, '.');
  const s = Math.abs(n).toFixed(2);
  return new RegExp(`(?<![\\d.])${s.replace('.', '\\.')}(?!\\d)`).test(t) || (Number.isInteger(Math.abs(n)) && new RegExp(`(?<![\\d.])${Math.abs(n)}(?:\\.0+)?(?!\\d)`).test(t));
}

// ------------------------------------------------------------------------------------------------ failles
const F = (gravite, code, texte) => ({ gravite, code, texte });

/**
 * Les anomalies VISIBLES, sans IA : on compare ce que le moteur a lu avec ce que le texte du PDF contient et avec l'identité de l'espace.
 * `lecture` = résultat de lireFacture (ok, scan, lignes, avertissements, appels) ou null ; `obs` = observerTexte ; `controles` = ceux de controles.js ; `pasDeTexte` = PDF scanné.
 */
export function detecterFailles({ lecture, obs, texte, controles = [], espace = null, tri = null, pasDeTexte = false }) {
  const f = [];
  if (!lecture?.ok) {
    if (/^Relevé de factures/.test(lecture?.erreur ?? '')) f.push(F('info', 'releve', `${lecture.erreur} (le moteur l'écarte : ce n'est pas une anomalie).`));
    else if (lecture?.erreur) f.push(F('grave', 'lecture_ratee', `La lecture a échoué : ${lecture.erreur}`));
    else f.push(F('info', 'lecture_non_faite', 'Pas de lecture par l\'IA (mode --sans-ia, ou erreur d\'appel) : seules les observations sur le texte sont possibles.'));
  }
  if (pasDeTexte) f.push(F('info', 'pdf_sans_texte', 'PDF scanné (aucun texte extractible) : les comparaisons avec le texte ne sont pas possibles ; seul l\'avis de l\'IA fait foi.'));
  if (obs?.mot_iban && !obs.ibans.length) f.push(F('info', 'iban_mot_sans_valeur', 'Le mot « IBAN » est dans le texte mais aucune suite ressemblant à un IBAN valide : peut-être coupé ou masqué.'));
  if (!lecture?.ok) {
    // Sans lecture : on dit seulement ce que le texte contient et que la lecture devra retrouver.
    if (obs?.ibans.length) f.push(F('info', 'iban_dans_le_texte', `Le texte contient un IBAN (${obs.ibans.map(masquerIban).join(', ')}) : la lecture devra le retrouver.`));
    if (obs?.bons_de_livraison.length) f.push(F('info', 'bl_dans_le_texte', `Le texte contient ${obs.bons_de_livraison.length} numéro(s) de bon de livraison (${obs.bons_de_livraison.slice(0, 5).join(', ')}).`));
    if (obs?.remises_pct.length) f.push(F('info', 'remise_dans_le_texte', `Le texte contient une remise de ${obs.remises_pct.join(' %, ')} %.`));
    return f;
  }
  const { scan, lignes } = lecture;
  const ex = scan.extraction;
  const dest = ex.destinataire ?? {};
  const noms = (espace?.noms ?? []).filter(Boolean);
  const sirenEspace = chiffres(espace?.siren) || chiffres(espace?.siret).slice(0, 9);
  // 1. Fournisseur
  if (ex.fournisseur_ecarte) {
    const e = ex.fournisseur_ecarte;
    f.push(F(ex.fournisseur.siret ? 'grave' : 'attention', 'fournisseur_nom_du_client',
      `Le moteur a lu « ${e.nom} » comme fournisseur : c'est le nom du CLIENT. Le garde-fou l'a écarté${ex.fournisseur.siret ? ` mais a gardé le SIRET ${ex.fournisseur.siret} : le nom du client et le numéro du vendeur ont été mélangés, le nom du vendeur (peut-être un logo image) n'a pas été lu` : ''}.`));
  } else if (!scan.fournisseur) {
    f.push(F('grave', 'fournisseur_vide', 'Aucun nom de fournisseur lu.'));
  } else if (noms.some((n) => memeNom(scan.fournisseur, n)) || (dest.nom && memeNom(scan.fournisseur, dest.nom))) {
    f.push(F('grave', 'fournisseur_egal_client', `Le fournisseur lu (« ${scan.fournisseur} ») est le nom du client / du destinataire.`));
  }
  if (ex.fournisseur_doute) f.push(F('attention', 'fournisseur_doute', `Le moteur doute du fournisseur (${ex.fournisseur_doute}).`));
  const sirenFournisseur = chiffres(ex.fournisseur.siren) || chiffres(ex.fournisseur.siret).slice(0, 9);
  if (sirenFournisseur && sirenEspace && sirenFournisseur === sirenEspace) f.push(F('grave', 'siren_fournisseur_egal_client', `Le SIREN du fournisseur (${sirenFournisseur}) est celui du client.`));
  if (!ex.fournisseur.siret && !ex.fournisseur.siren) f.push(F('attention', 'fournisseur_sans_numero', 'Aucun SIRET ni SIREN de fournisseur lu : impossible de reconnaître le fournisseur d\'une facture à l\'autre.'));
  // 2. SIREN du vendeur et nom lu
  if (sirenFournisseur && obs && !pasDeTexte) {
    if (obs.sirens.length && !obs.sirens.some((s) => s.siren === sirenFournisseur)) {
      f.push(F('attention', 'siren_vendeur_absent_du_texte', `Le SIREN du fournisseur lu (${sirenFournisseur}) n'est pas parmi ceux du texte (${obs.sirens.map((s) => s.siren).join(', ')}).`));
    }
    if (ex.fournisseur_ecarte && obs.sirens.some((s) => s.siren === sirenFournisseur) && obs.nom_du_client_dans_le_texte.length) {
      f.push(F('info', 'nom_lu_pas_celui_du_siren', `Le nom du client (« ${obs.nom_du_client_dans_le_texte[0]} ») est dans le texte ; le SIREN ${sirenFournisseur} est celui d'un autre : le nom lu ne correspond pas à ce SIREN.`));
    }
  }
  if (obs && !pasDeTexte) {
    const autres = obs.sirens.filter((s) => s.siren !== sirenEspace && s.siren !== sirenFournisseur && s.siren !== chiffres(dest.siren));
    if (autres.length) f.push(F('info', 'autres_siren_dans_le_texte', `Le texte contient d'autres SIREN que celui du fournisseur lu : ${autres.map((s) => s.siren).join(', ')} (affactureur, groupe, transporteur ?).`));
  }
  // 3. Destinataire
  if (!dest.nom && !dest.siren && !dest.siret && !dest.adresse) f.push(F('grave', 'destinataire_vide', 'Destinataire non lu (ni nom, ni adresse, ni SIREN).'));
  const cd = controles.find((c) => c.id === 'destinataire');
  // Contrôles 1 (22/12/2026) : « Destinataire non lu » est un orange « obligatoire » ; un gris ne vient plus que d'un réglage vide ou d'une panne (marque nonFait).
  if (cd && cd.etat === 'indisponible' && !cd.nonFait && !/identité|SIREN à renseigner/.test(cd.phrase ?? '')) {
    f.push(F('grave', 'controle_destinataire_muet', `Le contrôle « Destinataire » est resté gris (« ${cd.phrase} ») : aucune alerte n'est levée alors que la lecture n'a pas trouvé le destinataire.`));
  }
  if (cd && cd.etat === 'indisponible' && (cd.nonFait === 'reglage' || cd.nonFait === 'panne' || /SIREN à renseigner|illisible/.test(cd.phrase ?? ''))) f.push(F('info', 'espace_non_renseigne', 'L\'identité de l\'espace n\'est pas donnée au banc (--espace-nom, --espace-siren) : le contrôle « Destinataire » ne peut pas juger.'));
  // 4. IBAN
  if (obs && !pasDeTexte) {
    if (!ex.iban && obs.ibans.length) f.push(F('grave', 'iban_non_lu', `Le texte contient un IBAN (${obs.ibans.map(masquerIban).join(', ')}) mais la lecture n'en a retenu aucun.`));
    else if (ex.iban && obs.ibans.length && !obs.ibans.includes(normaliserIban(ex.iban))) f.push(F('attention', 'iban_different_du_texte', 'L\'IBAN lu n\'est pas celui que contient le texte du PDF.'));
    else if (ex.iban && !obs.ibans.length && !obs.mot_iban && lecture.format !== FORMATS.FACTURX && ex.lecture !== 'xml') f.push(F('info', 'iban_absent_du_texte', 'L\'IBAN lu ne se retrouve pas dans le texte du PDF (lu sur une image, ou dans le XML intégré, ou à comparer avec le PDF).'));
  }
  // 5. Bons de livraison
  const textesLignes = lignes.map((l) => `${l.reference_fournisseur ?? ''} ${l.designation}`).join(' ');
  const blLus = Array.isArray(ex.bons) ? ex.bons.map((b) => String(b.numero)) : [];
  const blManquants = (obs?.bons_de_livraison ?? []).filter((b) => !blLus.includes(b) && !textesLignes.includes(b));
  if (blManquants.length) f.push(F('attention', 'bl_non_lus', `${blManquants.length} numéro(s) de bon de livraison dans le texte (${blManquants.slice(0, 5).join(', ')}${blManquants.length > 5 ? '…' : ''}), aucun dans la lecture (le moteur rattache un bon aux lignes quand il est cité en tête d'un bloc de lignes, ou par la règle propre à un fournisseur connu).`));
  // 6. Remises
  const remisesLues = lignes.filter((l) => (l.remise_pct ?? 0) > 0 || (l.montant_ht ?? 0) < 0).length;
  if (obs?.remises_pct.length && !remisesLues) f.push(F('attention', 'remise_non_lue', `Une remise de ${obs.remises_pct.join(' %, ')} % est écrite dans le texte : à vérifier qu'elle est prise en compte (aucune ligne lue ne porte de remise).`));
  // Tolérance : un prix unitaire arrondi au centime, multiplié par une grande quantité, s'écarte de plusieurs centimes sans aucune remise.
  const impliquees = lignes.filter((l) => l.quantite !== null && l.prix_unitaire_ht !== null && l.montant_ht !== null && Math.abs(Math.abs(l.quantite * l.prix_unitaire_ht) - Math.abs(l.montant_ht)) > Math.max(0.05, Math.abs(l.quantite) * 0.005 + 0.01));
  if (impliquees.length) {
    const l = impliquees[0];
    f.push(F('attention', 'prix_x_quantite_different', `${impliquees.length} ligne(s) où quantité × prix ≠ montant (ex. « ${String(l.designation).slice(0, 40)} » : ${l.quantite} × ${euros(l.prix_unitaire_ht)} ≠ ${euros(l.montant_ht)}) : peut-être une remise appliquée mais non lue : à vérifier sur le PDF.`));
  }
  // 7. Totaux
  const { montant_ht: ht, montant_tva: tva, montant_ttc: ttc } = scan;
  if (ht !== null && tva !== null && ttc !== null && Math.abs(ht + tva - ttc) > 0.05) f.push(F('grave', 'totaux_incoherents', `HT ${euros(ht)} + TVA ${euros(tva)} = ${euros(ht + tva)}, mais le TTC lu est ${euros(ttc)}.`));
  if (ht === null || ttc === null) f.push(F('attention', 'total_manquant', `Total non lu (HT : ${euros(ht)}, TTC : ${euros(ttc)}).`));
  if (!lignes.length) f.push(F('attention', 'aucune_ligne', 'Aucune ligne lue.'));
  else if (ht !== null) {
    const somme = lignes.reduce((t, l) => t + (l.montant_ht ?? 0), 0);
    if (Math.abs(Math.abs(somme) - Math.abs(ht)) > 0.05) f.push(F('grave', 'somme_lignes_differente', `La somme des lignes (${euros(somme)}) n'est pas le total HT (${euros(ht)}).`));
  }
  if (!pasDeTexte && texte) {
    if (ttc !== null && !montantDansTexte(texte, ttc)) f.push(F('attention', 'ttc_absent_du_texte', `Le TTC lu (${euros(ttc)}) ne s'écrit nulle part dans le texte du PDF.`));
    if (scan.numero && !normalise(texte).replace(/ /g, '').includes(normalise(scan.numero).replace(/ /g, ''))) f.push(F('attention', 'numero_absent_du_texte', `Le numéro de facture lu (« ${scan.numero} ») ne se retrouve pas dans le texte du PDF.`));
  }
  // 8. Ce que le moteur dit lui-même, et le mode de lecture
  const avert = lecture.avertissements ?? [];
  if (avert.length) f.push(F('info', 'avertissements_du_moteur', `Le moteur a signalé : ${avert.join(', ')}.`));
  if (lecture.secours) f.push(F('info', 'modele_de_secours', 'Le modèle principal n\'a pas suffi : le modèle de secours (plus cher) a lu la facture.'));
  if (tri?.images === true && !ex.fournisseur.siret && !ex.fournisseur.siren) f.push(F('attention', 'entete_image', 'La première page porte une image (logo ?) et aucun numéro de fournisseur n\'a été lu : l\'en-tête du vendeur est peut-être une image.'));
  if ((lecture.autres ?? []).length) f.push(F('info', 'plusieurs_documents', `Le PDF contient ${1 + lecture.autres.length} documents : le banc n'en montre que le premier.`));
  const ordre = { grave: 0, attention: 1, info: 2 };
  return f.sort((a, b) => ordre[a.gravite] - ordre[b.gravite]);
}
const masquerIban = (i) => `${i.slice(0, 4)}…${i.slice(-4)}`;

// ------------------------------------------------------------------------------------------------ une facture
const identiteDe = (espace) => (espace && (espace.siren || espace.siret) ? { nom: espace.noms?.[0] ?? null, noms: espace.noms ?? [], alias: (espace.alias ?? []).filter(aliasSur), siren: chiffres(espace.siren) || chiffres(espace.siret).slice(0, 9), siret: chiffres(espace.siret) || null, adresseMots: [] } : null);

/** Les contrôles de controles.js sur la lecture (même assemblage que l'écran, sans autre facture du même fournisseur). */
function controlesDe(lecture, espace) {
  const { scan, lignes } = lecture;
  const x = scan.extraction;
  const somme = lignes.reduce((t, l) => t + (l.montant_ht ?? 0), 0);
  const ecart = scan.montant_ht !== null && lignes.length && Math.abs(Math.abs(somme) - Math.abs(scan.montant_ht)) > 0.05;
  const f = {
    id: 'banc', statut: 'a_valider', extraction: x, type_document: scan.type_document, fournisseur: scan.fournisseur, numero: scan.numero, date_facture: scan.date_facture,
    montant_ht: scan.montant_ht, montant_tva: scan.montant_tva, montant_ttc: scan.montant_ttc, fournisseur_siren: sirenDe(x), iban_normalise: normaliserIban(x.iban),
    numero_normalise: numeroNormalise(scan.numero), lignes_etat: !lignes.length ? 'non_lues' : ecart ? 'somme_ecart' : 'lues', lignes_somme_ht: lignes.length ? arrondi(somme) : null,
  };
  const controles = controlerFacture(f, [], lignes, identiteDe(espace));
  return { controles, synthese: synthese(controles) };
}

/**
 * Essaie UNE facture. `client` : le client IA (vrai, faux ou rejoué) ; `sansIa` : aucun appel. Rend le rapport complet (JSON simple). N'écrit rien.
 */
export async function essayerFacture({ nom, octets, espace = null, client, sansIa = false }) {
  const rapport = { fichier: nom, octets: octets.byteLength, format: null, texte_extrait: null, observations_texte: null, ia: { mode: sansIa ? 'sans_ia' : 'ia', appels: [], nombre_appels: 0, cout_eur: null, cout_complet: true }, lecture: null, erreur_appel_ia: null, controles: [], synthese: null, failles: [] };
  // Un alias est un nom du client pour le moteur (jamais pris pour un fournisseur), comme sur le serveur ; le contrôle « Destinataire » garde les alias à part.
  const espaceMoteur = espace ? { ...espace, noms: [...(espace.noms ?? []), ...(espace.alias ?? [])] } : null;
  const tri = await analyserFichier({ nom, octets });
  const texte = (tri.rangs ?? []).map((p) => p.join('\n')).join('\n') || tri.texte || '';
  rapport.format = { format: tri.format, raison: tri.raison ?? null, pages: tri.pages ?? null, image_en_premiere_page: tri.images ?? null, texte_extractible: texte.length, regle_fournisseur_reconnue: tri.format === FORMATS.PDF_TEXTE ? (regleDuFournisseur({ texte })?.id ?? null) : null };
  rapport.texte_extrait = texte;
  rapport.observations_texte = observerTexte(texte, espaceMoteur);
  const rec = enregistreur(sansIa ? clientSansIa() : client);
  const signaux = [];
  let lecture = null;
  try {
    lecture = await lireFacture({ fichier: { nom, octets }, client: rec, espace: espaceMoteur, signaler: (code) => signaux.push(code) });
  } catch (e) {
    rapport.erreur_appel_ia = e?.sansIa || /désactivée/.test(e?.message ?? '') ? 'Lecture par l\'IA non faite (--sans-ia).' : `Appel à l'IA échoué : ${String(e?.message ?? e).slice(0, 200)}${e?.statut ? ` (code ${e.statut})` : ''}`;
  }
  if (sansIa) rec.appels.length = 0;   // les appels refusés d'avance ne sont pas de vrais appels
  // Rapprochement par IDENTIFIANT d'appel (un appel en échec n'a pas de ligne de coût : une position ne conviendrait pas).
  const tracesMoteur = lecture?.appels ?? [];
  rapport.ia.appels = rec.appels.map((a) => ({ ...a, etape: (a.id ? tracesMoteur.find((t) => t.id === a.id)?.etape : null) ?? null, cout_eur: typeof a.cout_dollars === 'number' ? dollarsEnEuros(a.cout_dollars) : null }));
  rapport.ia.cout_dollars = rapport.ia.appels.some((a) => typeof a.cout_dollars === 'number') ? rapport.ia.appels.reduce((t, a) => t + (a.cout_dollars ?? 0), 0) : null;
  rapport.signaux_moteur = signaux;
  rapport.ia.nombre_appels = rec.appels.length;
  const couts = rapport.ia.appels.map((a) => a.cout_eur);
  rapport.ia.cout_complet = couts.every((c) => c !== null);
  rapport.ia.cout_eur = couts.some((c) => c !== null) ? couts.reduce((t, c) => t + (c ?? 0), 0) : null;
  if (lecture) {
    rapport.lecture = { ok: lecture.ok, erreur: lecture.erreur ?? null, format: lecture.format, scan: lecture.scan ?? null, lignes: lecture.lignes ?? [], autres_documents: (lecture.autres ?? []).length, avertissements: lecture.avertissements ?? [], secours: lecture.secours ?? false, regle_fournisseur: lecture.regle_fournisseur ?? null };
    if (lecture.ok) {
      try { const c = controlesDe(lecture, espace); rapport.controles = c.controles; rapport.synthese = c.synthese; } catch (e) { rapport.synthese = `Contrôles impossibles : ${e.message}`; }
    }
  }
  rapport.failles = detecterFailles({ lecture, obs: rapport.observations_texte, texte, controles: rapport.controles, espace: espaceMoteur, tri, pasDeTexte: tri.format === FORMATS.PDF_SCANNE });
  if (signaux.length) rapport.failles.push(F('info', 'signaux_du_moteur', `Le moteur a signalé : ${signaux.join(', ')}.`));
  if (rapport.erreur_appel_ia && !sansIa) rapport.failles.unshift(F('grave', 'appel_ia_echoue', rapport.erreur_appel_ia));
  return rapport;
}

// ------------------------------------------------------------------------------------------------ affichage
const LIBELLE_FORMAT = { pdf_texte: 'PDF avec texte', pdf_scanne: 'PDF scanné (images, peu ou pas de texte)', facturx: 'Factur-X (XML intégré)', non_lu_v1: 'non lu en V1', type_non_enregistre: 'type de fichier non reconnu', pdf_illisible: 'PDF illisible', xml_refuse: 'XML refusé' };
const ETIQUETTE = { grave: 'GRAVE    ', attention: 'ATTENTION ', info: 'info      ' };
const couper = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}… (${t.length - n} caractères de plus ; voir --json)` : t; };
const val = (v) => (v === null || v === undefined || v === '' ? '–' : String(v));

/** Le rapport d'UNE facture, en français simple. */
export function rendreTexte(r) {
  const o = [];
  const titre = (t) => { o.push('', `--- ${t} ---`); };
  o.push('='.repeat(78), `FACTURE : ${r.fichier}  (${r.octets} octets)`, '='.repeat(78));
  titre('1. Le format du fichier et le texte extrait');
  o.push(`Format : ${LIBELLE_FORMAT[r.format.format] ?? r.format.format}${r.format.pages ? `, ${r.format.pages} page(s)` : ''}`, `Raison : ${val(r.format.raison)}`);
  if (r.format.image_en_premiere_page !== null) o.push(`Image en première page (logo, en-tête ?) : ${r.format.image_en_premiere_page ? 'oui' : 'non'}`);
  if (r.format.regle_fournisseur_reconnue) o.push(`Règle propre à un fournisseur reconnue : ${r.format.regle_fournisseur_reconnue} (lecture par code, sans IA, quand c'est possible)`);
  o.push(`Texte extrait (${r.format.texte_extractible} caractères) :`, couper(r.texte_extrait || '(aucun texte)', 3000));
  const ot = r.observations_texte;
  o.push('Ce que le texte contient :', `  IBAN : ${ot.ibans.length ? ot.ibans.map(masquerIban).join(', ') : (ot.mot_iban ? 'le mot IBAN, mais pas de valeur valide' : 'aucun')}`,
    `  Bons de livraison : ${ot.bons_de_livraison.length ? ot.bons_de_livraison.slice(0, 8).join(', ') : 'aucun'}`, `  Remise(s) en % : ${ot.remises_pct.length ? ot.remises_pct.join(' %, ') + ' %' : 'aucune'}`,
    `  SIREN / SIRET écrits : ${ot.sirens.length ? ot.sirens.map((s) => s.siret ?? s.siren).join(', ') : 'aucun'}`);
  titre('2. Ce que l\'IA a reçu et ce qu\'elle a répondu');
  if (r.ia.mode === 'sans_ia') o.push('Mode --sans-ia : aucun appel à l\'IA.');
  else if (!r.ia.appels.length) o.push('Aucun appel à l\'IA n\'a été nécessaire (ou possible).');
  r.ia.appels.forEach((a, i) => {
    o.push(`Appel ${i + 1}${a.etape ? ` (étape « ${a.etape} »)` : ''} : modèle ${a.modele}, lecture du PDF par « ${a.moteur_pdf ?? '?'} »`,
      `  Reçu : consigne de ${a.consigne.length} caractères + le PDF joint${a.fichier_joint ? ` (${a.fichier_joint.nom})` : ''}. Début de la consigne : « ${a.consigne.slice(0, 160).replace(/\n/g, ' ')}… »`);
    if (a.erreur) o.push(`  ERREUR : ${a.erreur}`);
    else o.push('  Réponse brute (JSON) :', ...couper(a.reponse_brute, 6000).split('\n').map((l) => `    ${l}`), a.tronquee ? '  (réponse COUPÉE par le plafond de sortie)' : '');
  });
  o.push(`Appels : ${r.ia.nombre_appels}. Coût : ${r.ia.cout_dollars === null ? (r.ia.nombre_appels ? 'inconnu' : '0 €') : `${texteEuros(r.ia.cout_dollars)}${r.ia.cout_complet ? '' : ' (au moins : un appel sans coût connu)'}`}`);
  if (r.erreur_appel_ia) o.push(r.erreur_appel_ia);
  titre('3. La lecture, après mise en forme');
  if (!r.lecture) o.push('Pas de lecture.');
  else if (!r.lecture.ok) o.push(`Lecture ratée : ${r.lecture.erreur}`);
  else {
    const s = r.lecture.scan; const x = s.extraction; const d = x.destinataire;
    o.push(`Type : ${s.type_document}   Lue par : ${x.lecture}${r.lecture.secours ? ' (modèle de secours)' : ''}${r.lecture.regle_fournisseur ? `, règle ${r.lecture.regle_fournisseur}` : ''}`,
      `Fournisseur : ${val(x.fournisseur.nom)}   SIRET : ${val(x.fournisseur.siret)}   SIREN : ${val(x.fournisseur.siren)}`, `  adresse : ${val(x.fournisseur.adresse)}`);
    if (x.fournisseur_ecarte) o.push(`  ÉCARTÉ par le garde-fou : « ${x.fournisseur_ecarte.nom} » (SIRET ${val(x.fournisseur_ecarte.siret)}) était le nom du client`);
    if (x.fournisseur_doute) o.push(`  Doute : ${x.fournisseur_doute}`);
    o.push(`Client / destinataire : ${val(d.nom)}   SIREN : ${val(d.siren)}   SIRET : ${val(d.siret)}`, `  adresse : ${val(d.adresse)}`,
      `N° ${val(s.numero)}   date ${val(s.date_facture)}   échéance ${val(x.echeance)}   IBAN : ${x.iban ? masquerIban(normaliserIban(x.iban)) : '–'}`,
      `Totaux : HT ${euros(s.montant_ht)}   TVA ${euros(s.montant_tva)}   TTC ${euros(s.montant_ttc)}`);
    const bons = Array.isArray(x.bons) ? x.bons : [];
    o.push(`${r.lecture.lignes.length} ligne(s) :`, '  n° | référence | désignation | quantité | prix HT | remise % | montant HT | BL');
    r.lecture.lignes.forEach((l, i) => {
      const bl = bons.find((b) => i + 1 >= b.premiere_ligne && i + 1 <= b.derniere_ligne)?.numero;
      o.push(`  ${i + 1} | ${val(l.reference_fournisseur)} | ${String(l.designation).slice(0, 50)} | ${val(l.quantite)} ${l.unite ?? ''} | ${euros(l.prix_unitaire_ht)} | ${val(l.remise_pct)} | ${euros(l.montant_ht)} | ${val(bl)}`);
    });
    if (r.lecture.autres_documents) o.push(`(le PDF contient ${r.lecture.autres_documents} autre(s) document(s) non montrés ici)`);
    o.push(`Avertissements du moteur : ${r.lecture.avertissements.length ? r.lecture.avertissements.join(', ') : 'aucun'}`);
  }
  titre('4. Les contrôles de l\'écran (controles.js)');
  if (!r.controles.length) o.push('Pas de contrôle (lecture absente ou ratée).');
  for (const c of r.controles) o.push(`  [${c.etat}] ${c.titre} : ${c.phrase}`);
  if (r.synthese) o.push(`Synthèse : ${r.synthese}`);
  titre('5. FAILLES POSSIBLES');
  if (!r.failles.length) o.push('Aucune faille visible par le banc (cela ne prouve pas que la lecture est juste : comparer avec le PDF).');
  for (const x of r.failles) o.push(`  ${ETIQUETTE[x.gravite]} ${x.texte}`);
  return o.join('\n');
}

/** Tableau récapitulatif (une ligne par PDF). */
export function rendreRecapitulatif(rapports) {
  const col = (s, n) => String(s ?? '').slice(0, n).padEnd(n);
  const lignes = ['', '='.repeat(78), 'RÉCAPITULATIF', '='.repeat(78), `${col('Fichier', 28)} ${col('Fournisseur lu', 22)} ${col('Lignes', 6)} ${col('IBAN', 5)} ${col('Graves', 6)} ${col('Attention', 9)}`];
  for (const r of rapports) {
    const x = r.lecture?.scan?.extraction;
    lignes.push(`${col(r.fichier, 28)} ${col(x ? (x.fournisseur.nom ?? '(vide)') : (r.lecture ? 'lecture ratée' : 'non lue'), 22)} ${col(r.lecture?.lignes?.length ?? '–', 6)} ${col(x ? (x.iban ? 'oui' : 'non') : '–', 5)} ${col(r.failles.filter((f) => f.gravite === 'grave').length, 6)} ${col(r.failles.filter((f) => f.gravite === 'attention').length, 9)}`);
  }

  const dollars = rapports.reduce((t, r) => t + (r.ia.cout_dollars ?? 0), 0);
  lignes.push(`Appels à l'IA : ${rapports.reduce((t, r) => t + r.ia.nombre_appels, 0)}   Coût connu : ${rapports.some((r) => r.ia.cout_dollars !== null) ? texteEuros(dollars) : 'inconnu'}`);
  return lignes.join('\n');
}

// ------------------------------------------------------------------------------------------------ programme
const fichiersDe = (cible) => {
  const s = statSync(cible);
  if (!s.isDirectory()) return [cible];
  return readdirSync(cible).filter((n) => /\.pdf$/i.test(n)).sort().map((n) => join(cible, n));
};

/** Remplace la clé (et chaque ligne de la clé, si elle en a plusieurs) par *** dans un texte : aucune sortie ne montre la clé, même citée dans un message d'erreur. */
export function masquer(texte, cle) {
  const secrets = [cle, ...String(cle ?? '').split(/\r?\n/)].map((x) => String(x ?? '').trim()).filter((x) => x.length >= 6);
  return secrets.sort((a, b) => b.length - a.length).reduce((t, x) => t.split(x).join('***'), String(texte));
}

/** Le programme. `env`, `fetchImpl`, `sortie` sont injectables (tests). Rend le code de sortie. */
export async function main(argv, { env = process.env, fetchImpl = globalThis.fetch, sortie: sortieBrute = (t) => process.stdout.write(`${t}\n`), erreur: erreurBrute = (t) => process.stderr.write(`${t}\n`) } = {}) {
  const cleSecrete = env.OPENROUTER_API_KEY;
  const sortie = (t) => sortieBrute(masquer(t, cleSecrete));
  const erreur = (t) => erreurBrute(masquer(t, cleSecrete));
  const a = lireArguments(argv);
  if (a.aide || (!a.cible && !a.erreur)) { sortie(AIDE); return a.aide ? 0 : 2; }
  if (a.erreur) { erreur(`${a.erreur}\n\n${AIDE}`); return 2; }
  let fichiers;
  try { fichiers = fichiersDe(resolve(a.cible)); } catch { erreur(`Fichier ou dossier introuvable : ${a.cible}`); return 2; }
  if (!fichiers.length) { erreur(`Aucun PDF dans ${a.cible}.`); return 2; }
  let client = null;
  if (!a.sansIa) {
    if (a.rejoue) {
      try { client = clientRejoue(JSON.parse(readFileSync(resolve(a.rejoue), 'utf8'))); } catch (e) { erreur(`Fichier de réponses illisible (${a.rejoue}) : ${e.message}`); return 2; }
    } else {
      const cle = cleSecrete;
      if (!cle) {
        erreur(['Pas de clé pour l\'IA : la variable d\'environnement OPENROUTER_API_KEY est absente.', 'Que faire (au choix) :',
          '  - lancer sans appel payant : ajouter --sans-ia (tri du format, texte, observations) ;', '  - rejouer des réponses déjà enregistrées : --rejoue reponses.json ;',
          '  - ou donner la clé pour cette commande seulement : OPENROUTER_API_KEY=... node outils/banc-lecture-factures.mjs <fichier.pdf>  (la clé n\'est jamais lue dans un fichier ni affichée).'].join('\n'));
        return 2;
      }
      client = creerClientIA({ cle, fetchImpl });
    }
  }
  const rapports = [];
  for (const chemin of fichiers) {
    const octets = new Uint8Array(readFileSync(chemin));
    // Un faux client rejoué est partagé entre les fichiers : il sert ses réponses dans l'ordre, fichier après fichier.
    const r = await essayerFacture({ nom: basename(chemin), octets, espace: a.espace, client, sansIa: a.sansIa });
    rapports.push(r);
    if (!a.json) sortie(rendreTexte(r));
  }
  if (a.json) sortie(JSON.stringify(rapports.length === 1 ? rapports[0] : rapports, null, 2));
  else if (rapports.length > 1) sortie(rendreRecapitulatif(rapports));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${masquer(`Le banc s'est arrêté : ${String(e?.message ?? e)}`, process.env.OPENROUTER_API_KEY)}\n`); process.exitCode = 1; });
}
