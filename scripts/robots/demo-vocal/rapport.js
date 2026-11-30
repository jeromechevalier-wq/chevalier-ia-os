// E-mail du robot « démo du devis vocal » (brief A4, §3.4 et C2 du 28/11/2026) : PUR, aucun réseau.
// Même plan que le modèle de la skill du Mac (modele-rapport.html), sans capture (contrôle sans navigateur) et sans aucune adresse en dur :
// les liens d'action viennent du secret facultatif OS_DEMO_VOCAL_LIENS ; absent, la piste est écrite sans lien.
export const OBJET_OK = 'Démo devis vocal : OK';
export const OBJET_PROBLEME = 'Démo devis vocal : PROBLÈME';
export const PHRASE_CONTROLE = 'Contrôle fait par GitHub sans navigateur : le serveur public, l\'anti-robot en place, le catalogue et la vraie chaîne n8n + modèle sont vérifiés ; l\'affichage du devis par la page et la fenêtre de l\'e-mail préparé ne le sont pas.';
export const PHRASE_ESSAI = 'Essai : seulement la page, le serveur public et le catalogue (aucun message à l\'assistant).';
export const PHRASE_NOUVELLE_TENTATIVE = 'Une coupure réseau a obligé à refaire un appel : si l\'assistant avait déjà reçu le message, une ligne a pu être créée deux fois dans sa conversation.';
export const SIGNATURE = 'Charles, assistant personnel de Jérôme Chevalier';

export const echapper = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const lienSur = (u) => {
  if (typeof u !== 'string') return null;
  try { return new URL(u).protocol === 'https:' ? u : null; } catch { return null; }
};

export function dateParis(d) {
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} à ${p.hour}:${p.minute}`;
}

const duree = (ms) => `${(Math.max(0, Number(ms) || 0) / 1000).toFixed(1).replace('.', ',')} s`;

/** Lit le secret facultatif des liens d'action (JSON { cloud_run, n8n, openrouter, site }). Illisible ou absent → {}. */
export function lireLiens(brut) {
  if (!brut) return {};
  try {
    const r = typeof brut === 'string' ? JSON.parse(brut) : brut;
    const out = {};
    for (const k of ['cloud_run', 'n8n', 'openrouter', 'site']) { const u = lienSur(r?.[k]); if (u) out[k] = u; }
    return out;
  } catch { return {}; }
}

/**
 * resultat = { date, metier, libelleMetier, acces, etapes: [{ libelle, fait, ok, ms, detail }], reponses: [texte],
 *   prochain, verdict: 'OK' | 'PROBLÈME', piste: { casse, piste, action, lien } | null, liens, lienPassage, essai, nouvelleTentative }
 * Rend { objet, html, texte }. Tout texte reçu (réponses de l'assistant, noms d'articles) est échappé.
 */
export function construireCourriel(r) {
  const ok = r.verdict === 'OK';
  const objet = ok ? OBJET_OK : OBJET_PROBLEME;
  const liens = r.liens || {};
  const metier = r.libelleMetier || r.metier;
  const phrase = r.essai ? PHRASE_ESSAI : PHRASE_CONTROLE;
  const passage = lienSur(r.lienPassage);
  const lienPiste = r.piste?.lien ? lienSur(liens[r.piste.lien]) : null;

  const lignes = r.etapes.map((e, i) => {
    const signe = !e.fait ? '–' : e.ok ? '✓' : '✗';
    const detail = !e.fait ? 'non faite' : [e.detail, duree(e.ms)].filter(Boolean).join(', ');
    return `<tr><td style="padding:4px 8px">${signe}</td><td style="padding:4px 8px">${i + 1}. ${echapper(e.libelle)}</td><td style="padding:4px 8px;color:#555">${echapper(detail)}</td></tr>`;
  }).join('\n    ');

  const bloc = !ok && r.piste ? `
  <div style="border-left:4px solid #c0392b;padding:8px 12px;background:#fdf0ee;margin:0 0 16px">
    <strong>Ce qui casse :</strong> ${echapper(r.piste.casse)}<br>
    <strong>Piste la plus probable :</strong> ${echapper(r.piste.piste)}<br>
    <strong>Ce que tu peux faire :</strong> ${lienPiste ? `<a href="${echapper(lienPiste)}">${echapper(r.piste.action)}</a>` : echapper(r.piste.action)}${passage ? `<br>
    <strong>Le passage sur GitHub :</strong> <a href="${echapper(passage)}">voir le passage</a>` : ''}
  </div>` : '';

  const reponses = (r.reponses || []).filter((x) => typeof x === 'string' && x.trim());
  const blocReponses = reponses.length ? `
  <p style="margin:16px 0 4px"><strong>Ce qu'a répondu l'assistant :</strong></p>
  ${reponses.map((x, i) => `<p style="margin:0 0 4px;color:#444">${i + 1}. « ${echapper(x)} »</p>`).join('\n  ')}` : '';

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:640px">
  <p style="margin:0 0 12px;font-size:13px;color:#666">${echapper(phrase)}</p>
  <p style="font-size:18px;margin:0 0 8px"><strong>${ok ? 'La démo devis vocal marche.' : 'La démo devis vocal a un problème.'}</strong></p>
  <p style="margin:0 0 16px">Passage du ${echapper(dateParis(r.date))} · métier testé : <strong>${echapper(metier)}</strong> · ${echapper(r.acces)}</p>
${bloc}
  <table style="border-collapse:collapse;width:100%;font-size:14px">
    ${lignes}
  </table>
${blocReponses}
${r.nouvelleTentative ? `  <p style="margin:12px 0 0;color:#8a5a00">${echapper(PHRASE_NOUVELLE_TENTATIVE)}</p>\n` : ''}  <p style="margin:16px 0 0;font-size:13px;color:#666">Prochain passage dans 15 jours, avec le métier : ${echapper(r.prochain)}.</p>
  <p style="margin:16px 0 0">${echapper(SIGNATURE)}</p>
</div>`;

  const texte = [
    phrase,
    '',
    ok ? 'La démo devis vocal marche.' : 'La démo devis vocal a un problème.',
    `Passage du ${dateParis(r.date)} · métier testé : ${metier} · ${r.acces}`,
    ...(!ok && r.piste ? ['', `Ce qui casse : ${r.piste.casse}`, `Piste la plus probable : ${r.piste.piste}`, `Ce que tu peux faire : ${r.piste.action}${lienPiste ? ` (${lienPiste})` : ''}`, ...(passage ? [`Le passage sur GitHub : ${passage}`] : [])] : []),
    '',
    ...r.etapes.map((e, i) => `${!e.fait ? '–' : e.ok ? '✓' : '✗'} ${i + 1}. ${e.libelle}${e.fait ? ` (${[e.detail, duree(e.ms)].filter(Boolean).join(', ')})` : ' (non faite)'}`),
    ...(reponses.length ? ['', 'Ce qu\'a répondu l\'assistant :', ...reponses.map((x, i) => `${i + 1}. « ${x} »`)] : []),
    ...(r.nouvelleTentative ? ['', PHRASE_NOUVELLE_TENTATIVE] : []),
    '',
    `Prochain passage dans 15 jours, avec le métier : ${r.prochain}.`,
    '',
    SIGNATURE,
  ].join('\n');

  return { objet, html, texte };
}
