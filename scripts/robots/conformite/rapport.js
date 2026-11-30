// E-mail du robot mensuel de contrôle des espaces (A63, 30/11/2026) : PUR, aucun réseau. Envoyé à Jérôme depuis la boîte de Charles
// (commun/courriel.js, comme le robot de la démo). Libellés des statuts : LA table commune à l'écran Console > Conformité (conformite-statuts.js).
// Cet e-mail est privé : il nomme les espaces. Le journal public, lui, n'en nomme aucun.
import { statutAffiche, TITRES_ELEMENTS } from '../../../js/modules/console/conformite-statuts.js';
import { SAUVEGARDE_MAX_HEURES } from './regles.js';

export const OBJET_OK = 'Contrôle mensuel des espaces : OK';
export const OBJET_PROBLEME = 'Contrôle mensuel des espaces : PROBLÈME';
export const SIGNATURE = 'Charles, assistant personnel de Jérôme Chevalier';
export const PHRASE_LIMITES = 'Contrôle fait par GitHub en lecture seule : la liste des espaces, leurs modules, les sauvegardes des bases et l\'alerte des refus sont vérifiées ; « n8n écrit-il dans la base ? » (pas de clé n8n) et « la base refuse-t-elle l\'écriture ? » (aucun essai d\'écriture) ne le sont pas.';

export const echapper = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function dateParis(d) {
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}`;
}

const LIBELLE_GENRE = { os: 'CRM de Jérôme', immeuble: 'Immeuble', maison: 'Maison', appartement: 'Appartement' };
const LIBELLE_SAUVEGARDES = { ok: 'OK', defaut: 'Défaut', sans_base: 'Pas de base', injoignable: 'Injoignable' };
const COULEUR = { vert: '#1e7e34', rouge: '#b02a37', orange: '#b35c00', gris: '#666666' };

function libelleElement(element, valeur) {
  const v = valeur ?? { statut: 'non_verifie', defauts: [] };
  return statutAffiche(element, v.statut, v.defauts.length);
}

/**
 * resultat = { date, verdict, planOk, depotOk, codePlan, codeDepot, motifsPlan: [texte], resultats: [{ espace, n8n, base, alerte, sauvegardes }],
 *   lienPassage, declencheur }. Rend { objet, html, texte }. Tout texte est échappé dans le HTML.
 */
export function construireCourriel(r) {
  const objet = r.verdict === 'OK' ? OBJET_OK : OBJET_PROBLEME;
  const lignes = [];
  lignes.push(`${objet} (${dateParis(r.date)}, ${r.declencheur === 'mensuel' ? 'passage du mois' : 'lancement à la main'}).`);
  lignes.push('');
  lignes.push(PHRASE_LIMITES);
  lignes.push('');
  if (!r.planOk) lignes.push(`✗ Liste des espaces non reçue de la Console (${r.codePlan ?? 'erreur'}). Rien d'autre n'a pu être vérifié.`);
  else lignes.push(`✓ Liste des espaces reçue : ${r.resultats.length} espace(s).`);
  if (r.planOk) lignes.push(r.depotOk ? '✓ Résultat rangé dans Console > Conformité.' : `✗ Résultat NON rangé dans la Console (${r.codeDepot ?? 'erreur'}).`);
  for (const m of r.problemesPlan ?? []) lignes.push(`✗ ${m}`);
  for (const m of r.motifsPlan ?? []) lignes.push(`  · note de la Console : ${m}`);
  lignes.push('');
  for (const x of r.resultats) {
    const e = x.espace;
    lignes.push(`— ${e.genre === 'os' ? 'Chevalier IA OS' : e.id} (${LIBELLE_GENRE[e.genre] ?? e.genre}) : ${e.modules.length} module(s)${e.modules.length ? ` (${e.modules.join(', ')})` : ''}`);
    for (const nom of ['n8n', 'base', 'alerte']) {
      const a = libelleElement(nom, x[nom]);
      lignes.push(`    ${TITRES_ELEMENTS[nom]} : ${a.libelle}`);
      for (const d of (x[nom]?.defauts ?? [])) lignes.push(`      · ${d.element} : ${d.detail}`);
    }
    const s = x.sauvegardes;
    if (x.alerte?.statut === 'a_verifier') lignes.push('    (alerte « À vérifier » : à corriger, sans changer le verdict)');
    lignes.push(`    Sauvegardes de la base : ${LIBELLE_SAUVEGARDES[s.etat] ?? s.etat}${s.derniere ? ` (dernière réussie : ${dateParis(new Date(s.derniere))})` : ''}`);
    for (const p of s.points) lignes.push(`      · ${p}`);
  }
  lignes.push('');
  lignes.push(`Règle des sauvegardes : instance en marche, sauvegardes automatiques et restauration à la minute activées, dernière sauvegarde réussie de moins de ${SAUVEGARDE_MAX_HEURES} h.`);
  if (r.lienPassage) lignes.push(`Journal du passage : ${r.lienPassage}`);
  lignes.push('');
  lignes.push(SIGNATURE);
  const texte = lignes.join('\n');

  const cellule = (element, valeur) => {
    const a = libelleElement(element, valeur);
    const defauts = (valeur?.defauts ?? []).map((d) => `<br><small>${echapper(d.element)} : ${echapper(d.detail)}</small>`).join('');
    return `<td style="padding:4px 8px;border:1px solid #ddd;color:${COULEUR[a.couleur] ?? '#666'}">${echapper(a.libelle)}${defauts}</td>`;
  };
  const rangs = r.resultats.map((x) => {
    const e = x.espace;
    const s = x.sauvegardes;
    const points = s.points.map((p) => `<br><small>${echapper(p)}</small>`).join('');
    const couleurS = s.etat === 'ok' ? COULEUR.vert : s.etat === 'sans_base' ? COULEUR.gris : COULEUR.rouge;
    return `<tr><td style="padding:4px 8px;border:1px solid #ddd">${echapper(e.genre === 'os' ? 'Chevalier IA OS' : e.id)}<br><small>${echapper(LIBELLE_GENRE[e.genre] ?? e.genre)}</small></td>`
      + `<td style="padding:4px 8px;border:1px solid #ddd">${e.modules.length ? echapper(e.modules.join(', ')) : '—'}</td>`
      + `${cellule('n8n', x.n8n)}${cellule('base', x.base)}${cellule('alerte', x.alerte)}`
      + `<td style="padding:4px 8px;border:1px solid #ddd;color:${couleurS}">${echapper(LIBELLE_SAUVEGARDES[s.etat] ?? s.etat)}${s.derniere ? `<br><small>dernière : ${echapper(dateParis(new Date(s.derniere)))}</small>` : ''}${points}</td></tr>`;
  }).join('');
  const etat = [
    r.planOk ? `✓ Liste des espaces reçue : ${r.resultats.length} espace(s).` : `✗ Liste des espaces non reçue de la Console (${echapper(r.codePlan ?? 'erreur')}).`,
    r.planOk ? (r.depotOk ? '✓ Résultat rangé dans Console &gt; Conformité.' : `✗ Résultat NON rangé dans la Console (${echapper(r.codeDepot ?? 'erreur')}).`) : '',
    ...(r.problemesPlan ?? []).map((m) => `✗ ${echapper(m)}`),
  ].filter(Boolean).map((l) => `<p style="margin:4px 0">${l}</p>`).join('');
  const notes = (r.motifsPlan ?? []).map((m) => `<li>${echapper(m)}</li>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">
<p><strong>${echapper(objet)}</strong> (${echapper(dateParis(r.date))}, ${r.declencheur === 'mensuel' ? 'passage du mois' : 'lancement à la main'}).</p>
<p style="color:#555">${echapper(PHRASE_LIMITES)}</p>
${etat}
${notes ? `<p>Notes de la Console :</p><ul>${notes}</ul>` : ''}
${rangs ? `<table style="border-collapse:collapse;margin-top:8px"><tr>
<th style="padding:4px 8px;border:1px solid #ddd;text-align:left">Espace</th><th style="padding:4px 8px;border:1px solid #ddd;text-align:left">Modules</th>
<th style="padding:4px 8px;border:1px solid #ddd;text-align:left">${echapper(TITRES_ELEMENTS.n8n)}</th><th style="padding:4px 8px;border:1px solid #ddd;text-align:left">${echapper(TITRES_ELEMENTS.base)}</th>
<th style="padding:4px 8px;border:1px solid #ddd;text-align:left">${echapper(TITRES_ELEMENTS.alerte)}</th><th style="padding:4px 8px;border:1px solid #ddd;text-align:left">Sauvegardes</th></tr>${rangs}</table>` : ''}
<p style="color:#555">Règle des sauvegardes : instance en marche, sauvegardes automatiques et restauration à la minute activées, dernière sauvegarde réussie de moins de ${SAUVEGARDE_MAX_HEURES} h.</p>
${r.lienPassage ? `<p><a href="${echapper(r.lienPassage)}">Journal du passage</a></p>` : ''}
<p>${echapper(SIGNATURE)}</p>
</div>`;
  return { objet, html, texte };
}
