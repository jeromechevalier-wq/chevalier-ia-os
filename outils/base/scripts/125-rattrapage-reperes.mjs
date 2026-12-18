// 125 : RATTRAPAGE DES REPÈRES des documents déjà lus (PR 12b). Réservé aux titulaires : la porte refuse toute autre personne AVANT d'ouvrir la base.
// Les repères d'un document (le cadre du chiffre sur la page du PDF) sont rangés quand le PDF est lu. Les documents lus AVANT l'installation de la migration 125
// n'en ont pas : ce script relit chaque PDF actif, UN à la fois, et range les repères. Il ne change aucun montant, aucune valeur lue.
//
// Ordre : installer 125, puis lancer ce script d'abord en ESSAI (par défaut, rien n'est écrit), puis avec --ecrire.
//   --essai      (par défaut) : dit combien de repères seraient rangés par document ; n'écrit rien.
//   --ecrire     : range les repères manquants (un repère identique n'est jamais réécrit).
//   --refaire    : avec --ecrire, archive les repères actifs du document et les range à nouveau (jamais de suppression).
//   --annees 2025,2026 : années à parcourir (défaut : l'année en cours).
// Utilisation (aucune valeur n'est écrite ici ni affichée par le script) :
//   PORTE_URL=<adresse de la porte de la maison> ORIGINE=<adresse du site de la maison> JETON_FICHIER=<fichier privé, droits 600, jeton de connexion d'un titulaire> \
//   node outils/base/scripts/125-rattrapage-reperes.mjs [--ecrire] [--refaire] [--annees 2026]
// Le script n'affiche que des nombres et des identifiants : jamais un nom de fichier, un nom de personne ni un montant. Le jeton expire au bout d'une heure : le relire juste avant.
import fs from 'node:fs';

const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const ecrire = args.includes('--ecrire'), refaire = args.includes('--refaire');
if (refaire && !ecrire) { console.error('--refaire demande --ecrire.'); process.exit(2); }
const annees = (option('--annees') ?? String(new Date().getFullYear())).split(',').map(Number).filter(Number.isInteger);
if (!annees.length) { console.error('--annees : une liste d\'années, par exemple 2025,2026.'); process.exit(2); }
const { PORTE_URL, ORIGINE, JETON_FICHIER } = process.env;
if (!PORTE_URL || !ORIGINE || !JETON_FICHIER) { console.error('Il manque PORTE_URL, ORIGINE ou JETON_FICHIER (voir l\'en-tête de ce fichier).'); process.exit(2); }
const jeton = fs.readFileSync(JETON_FICHIER, 'utf8').trim();

async function action(nom, corps) {
  const r = await fetch(new URL(`/action/${nom}`, PORTE_URL), { method: 'POST', headers: { Authorization: `Bearer ${jeton}`, Origin: ORIGINE, 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  const json = await r.json().catch(() => null);
  if (!r.ok) { console.error(`Refus (${r.status}) : ${json?.code ?? 'réponse illisible'}`); process.exit(1); }
  return json;
}

// Les documents PDF actifs : on parcourt les douze mois de chaque année (un document apparaît dans son mois, et la balance aussi le mois d'après : doublons écartés par l'identifiant).
const vus = new Set();
const cibles = [];
for (const annee of annees) {
  for (let mois = 1; mois <= 12; mois += 1) {
    const etat = await action('previsionnel_lire_etat', { annee, mois });
    for (const d of etat.documents ?? []) {
      if (d.format !== 'pdf' || d.etat !== 'actif' || d.retire_le || vus.has(d.id)) continue;
      vus.add(d.id);
      cibles.push({ id: d.id, genre: d.genre });
    }
  }
}
console.log(`${cibles.length} document(s) PDF actif(s) à regarder (${annees.join(', ')}). Mode : ${ecrire ? (refaire ? 'ÉCRIRE et REFAIRE' : 'ÉCRIRE') : 'ESSAI (rien n\'est écrit)'}.`);

let reperes = 0, notes = 0, archives = 0, sans = 0;
for (const c of cibles) {
  const r = await action('previsionnel_rattraper_reperes', { document_id: c.id, essai: !ecrire, ...(refaire ? { refaire: true } : {}) });
  if (r.lecture === 'table_absente') { console.error('La table des repères n\'existe pas encore : installer la migration 125 d\'abord.'); process.exit(1); }
  reperes += r.reperes ?? 0; notes += r.notes ?? 0; archives += r.archives ?? 0;
  if (!(r.reperes > 0)) sans += 1;
  console.log(`${c.id} (${c.genre}) : ${r.reperes ?? 0} repère(s) trouvé(s), lecture « ${r.lecture} »${ecrire ? `, ${r.notes ?? 0} rangé(s), ${r.archives ?? 0} archivé(s)` : ''}.`);
}
console.log(`Total : ${reperes} repère(s) trouvé(s) dans ${cibles.length - sans} document(s), ${sans} document(s) sans repère${ecrire ? `, ${notes} rangé(s), ${archives} archivé(s)` : ' (essai : rien d\'écrit)'}.`);
