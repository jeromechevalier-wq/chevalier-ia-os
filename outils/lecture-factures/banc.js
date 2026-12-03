// Banc d'essai de la lecture des factures (PR 7a, critère 7a.4). Logique pure et testable ; le lanceur en ligne de commande est banc-essai.js.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { CONSIGNE_EXTRACTION, contenuAvecPdf, jsonDeReponse } from '../../functions/src/base/lecture-factures/client-ia.js';
import { analyserFichier, FORMATS } from '../../functions/src/base/lecture-factures/format.js';
import { texteEuros, dollarsEnEuros } from '../../functions/src/base/lecture-factures/conversion.js';

const CHAMPS = ['fournisseur', 'numero', 'date', 'total_ht', 'total_tva', 'total_ttc'];
const norm = (v) => (v === null || v === undefined ? null : typeof v === 'number' ? Math.round(v * 100) / 100 : String(v).trim().toLowerCase().replace(/\s+/g, ' '));

/** Champs justes (parmi ceux que la référence renseigne) et lignes justes (même désignation, ou même quantité et même total). */
export function comparer(lu, attendu) {
  if (!attendu) return { champs_justes: null, champs_total: null, lignes_justes: null, lignes_total: null };
  const presents = CHAMPS.filter((c) => attendu[c] !== undefined && attendu[c] !== null);
  const champs_justes = presents.filter((c) => norm(lu?.[c]) === norm(attendu[c])).length;
  const lignes = attendu.lignes ?? [];
  const lues = [...(lu?.lignes ?? [])];
  let lignes_justes = 0;
  for (const a of lignes) {
    const i = lues.findIndex((l) => (norm(l.designation) !== null && norm(l.designation) === norm(a.designation)) || (norm(l.quantite) === norm(a.quantite) && norm(l.total_ht) === norm(a.total_ht)));
    if (i >= 0) { lignes_justes++; lues.splice(i, 1); }
  }
  return { champs_justes, champs_total: presents.length, lignes_justes, lignes_total: lignes.length };
}

/** Lit un dossier de factures (PDF) et leurs références facultatives `<nom>.attendu.json`. */
export function lireDossier(dossier) {
  return readdirSync(dossier).filter((n) => /\.pdf$/i.test(n)).sort().map((nom) => {
    const ref = join(dossier, nom.replace(/\.pdf$/i, '.attendu.json'));
    return { nom, octets: new Uint8Array(readFileSync(join(dossier, nom))), attendu: existsSync(ref) ? JSON.parse(readFileSync(ref, 'utf8')) : null };
  });
}

/** Lance un candidat sur tous les fichiers. Rend une liste de résultats (une entrée par fichier). */
export async function essayerCandidat({ candidat, fichiers, client }) {
  const resultats = [];
  for (const f of fichiers) {
    const tri = await analyserFichier({ nom: f.nom, octets: f.octets });
    const r = { fichier: basename(f.nom), format: tri.format, temps_ms: null, cout_dollars: null, erreur: null, lu: null };
    if (tri.format !== FORMATS.PDF_TEXTE && tri.format !== FORMATS.PDF_SCANNE && tri.format !== FORMATS.FACTURX) {
      r.erreur = `non essayé (${tri.format})`;
    } else {
      try {
        const rep = await client.completer({
          modele: candidat.modele, moteurPdf: candidat.moteur_pdf ?? null,
          messages: [{ role: 'user', content: contenuAvecPdf({ consigne: CONSIGNE_EXTRACTION, nomFichier: f.nom, octets: f.octets }) }],
        });
        r.temps_ms = rep.duree_ms; r.cout_dollars = rep.cout_dollars;
        r.lu = jsonDeReponse(rep.texte);
        if (!r.lu) r.erreur = 'réponse illisible (pas du JSON)';
      } catch (e) { r.erreur = e.message; }
    }
    Object.assign(r, comparer(r.lu, f.attendu));
    resultats.push(r);
  }
  return resultats;
}

const secondes = (ms) => (ms === null ? '–' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);
const sur = (a, b) => (a === null ? '–' : `${a}/${b}`);

/** Le tableau d'UN candidat : une ligne par facture + une ligne de total (champs, lignes, temps, coût en euros). */
export function tableauCandidat(candidat, resultats) {
  const l = [`### ${candidat.libelle} (${candidat.modele})`, '', '| Facture | Format | Champs justes | Lignes justes | Temps | Coût |', '|---|---|---|---|---|---|'];
  let champs = 0; let champsT = 0; let lignes = 0; let lignesT = 0; let ms = 0; let dollars = 0; let coutsConnus = 0;
  for (const r of resultats) {
    l.push(`| ${r.fichier} | ${r.format} | ${r.erreur ? r.erreur : sur(r.champs_justes, r.champs_total)} | ${r.erreur ? '–' : sur(r.lignes_justes, r.lignes_total)} | ${secondes(r.temps_ms)} | ${texteEuros(r.cout_dollars)} |`);
    if (r.champs_justes !== null) { champs += r.champs_justes; champsT += r.champs_total; lignes += r.lignes_justes; lignesT += r.lignes_total; }
    if (r.temps_ms !== null) ms += r.temps_ms;
    if (r.cout_dollars !== null) { dollars += r.cout_dollars; coutsConnus++; }
  }
  // Coût total : jamais un total qui laisse croire que tout est compté (une facture sans coût connu n'est pas un coût nul).
  const coutTotal = coutsConnus ? `${texteEuros(dollars)}${coutsConnus < resultats.length ? ` — connu pour ${coutsConnus} factures sur ${resultats.length}` : ''}` : '–';
  l.push(`| **Total** | ${resultats.length} factures | ${sur(champsT ? champs : null, champsT)} | ${sur(lignesT ? lignes : null, lignesT)} | ${secondes(ms)} | ${coutTotal} |`);
  return l.join('\n');
}

/** Lance tous les candidats ; `ecrire` reçoit chaque tableau. Un candidat « à confirmer » est sauté en le disant. */
export async function lancerBanc({ candidats, fichiers, client, ecrire = console.log }) {
  const sortie = [];
  for (const c of candidats) {
    if (c.a_confirmer) { const t = `### ${c.libelle}\n\nSauté : identifiant du modèle à confirmer (réglage candidats.json).`; ecrire(t); sortie.push({ candidat: c, saute: true }); continue; }
    const resultats = await essayerCandidat({ candidat: c, fichiers, client });
    ecrire(tableauCandidat(c, resultats));
    sortie.push({ candidat: c, resultats });
  }
  return sortie;
}

export { dollarsEnEuros };
