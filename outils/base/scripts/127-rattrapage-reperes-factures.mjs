// 127 : RATTRAPAGE DES REPÈRES des factures d'achat déjà lues (PR 12c-1). Réservé à l'administrateur : la porte refuse toute autre personne AVANT d'ouvrir la base.
// Les repères d'une facture (le cadre de chaque ligne, du numéro de BL et du chantier sur la page du PDF) sont rangés quand le PDF est lu. Les factures lues AVANT l'installation de la
// migration 127 n'en ont pas : ce script appelle l'action `achats_rattraper_reperes_factures`, UNE facture à la fois, qui relit le PDF par le code seul (aucune IA, aucun coût) et range les repères.
// Il ne change aucune ligne, aucun scan, aucun montant. Une facture sans PDF, sans ligne lue, ou dont le PDF ne donne aucun cadre sûr, est comptée « sans repère » (rien d'inventé).
//
// Ordre : installer 127 (avec l'accord du propriétaire), puis lancer ce script d'abord en ESSAI (par défaut, rien n'est écrit), puis avec --ecrire.
//   --essai      (par défaut) : dit combien de repères seraient rangés par facture ; n'écrit rien.
//   --ecrire     : range les repères (un repère identique n'est jamais réécrit).
//   --refaire    : avec --ecrire, archive les repères actifs de la facture et les range à nouveau (jamais de suppression).
//   --limite N   : au plus N factures (pour un premier passage).
// Utilisation (aucune valeur n'est écrite ici ni affichée par le script) :
//   PORTE_URL=<adresse de la porte de la maison> ORIGINE=<adresse du site de la maison> JETON_FICHIER=<fichier privé, droits 600, jeton de connexion de l'administrateur> \
//   node outils/base/scripts/127-rattrapage-reperes-factures.mjs [--ecrire] [--refaire] [--limite 50]
// Le script n'affiche que des nombres et des identifiants : jamais un nom de fichier, de fournisseur, un numéro de facture, un libellé ou un montant. Le jeton expire au bout d'une heure : le relire juste avant.
import fs from 'node:fs';

const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const ecrire = args.includes('--ecrire'), refaire = args.includes('--refaire');
if (refaire && !ecrire) { console.error('--refaire demande --ecrire.'); process.exit(2); }
const limite = option('--limite') === undefined ? Infinity : Number(option('--limite'));
if (!(limite > 0)) { console.error('--limite : un nombre de factures, par exemple 50.'); process.exit(2); }
const { PORTE_URL, ORIGINE, JETON_FICHIER } = process.env;
if (!PORTE_URL || !ORIGINE || !JETON_FICHIER) { console.error('Il manque PORTE_URL, ORIGINE ou JETON_FICHIER (voir l\'en-tête de ce fichier).'); process.exit(2); }
const jeton = fs.readFileSync(JETON_FICHIER, 'utf8').trim();
const entetes = { Authorization: `Bearer ${jeton}`, Origin: ORIGINE, 'Content-Type': 'application/json' };

async function action(nom, corps) {
  const r = await fetch(new URL(`/action/${nom}`, PORTE_URL), { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  const json = await r.json().catch(() => null);
  if (r.status === 409) return { lecture: 'facture_changee' };   // la facture a changé pendant la lecture : on la compte « à repasser » et on continue
  if (!r.ok) { console.error(`Refus (${r.status}) : ${json?.code ?? 'réponse illisible'}`); process.exit(1); }
  return json;
}

// Les identifiants des factures, par pages de 200 (lecture seule de la vue `factures`, uniquement la colonne `id`).
const ids = [];
for (let decalage = 0; ids.length < limite; decalage += 200) {
  const r = await fetch(new URL(`/rest/v1/factures?select=id&order=id&limit=200&offset=${decalage}`, PORTE_URL), { headers: entetes });
  if (!r.ok) { console.error(`Refus (${r.status}) à la lecture de la liste.`); process.exit(1); }
  const page = await r.json().catch(() => null);
  if (!Array.isArray(page) || !page.length) break;
  ids.push(...page.map((f) => f.id).filter((x) => typeof x === 'string'));
  if (page.length < 200) break;
}
const cibles = ids.slice(0, Number.isFinite(limite) ? limite : undefined);
console.log(`${cibles.length} facture(s) à regarder. Mode : ${ecrire ? (refaire ? 'ÉCRIRE et REFAIRE' : 'ÉCRIRE') : 'ESSAI (rien n\'est écrit)'}.`);

let reperes = 0, notes = 0, archives = 0, sans = 0, ignorees = 0, arepasser = 0;
for (const id of cibles) {
  const r = await action('achats_rattraper_reperes_factures', { action: 'achats_rattraper_reperes_factures', facture_id: id, essai: !ecrire, ...(refaire ? { refaire: true } : {}) });
  if (r.lecture === 'table_absente') { console.error('La table des repères n\'existe pas encore : installer la migration 127 d\'abord.'); process.exit(1); }
  if (r.lecture === 'moteur_n8n') { console.error('Cette maison lit ses factures avec n8n : aucun repère à ranger.'); process.exit(1); }
  if (r.lecture === 'facture_changee') { arepasser += 1; continue; }
  if (r.lecture === 'sans_scan' || r.lecture === 'sans_lignes') { ignorees += 1; continue; }
  reperes += r.reperes ?? 0; notes += r.notes ?? 0; archives += r.archives ?? 0;
  if (!(r.reperes > 0)) sans += 1;
  console.log(`${id} : ${r.lignes ?? 0} ligne(s), ${r.lignes_reperees ?? 0} sur ${r.lignes_attendues ?? 0} ligne(s) attendue(s) repérée(s) (hors éco-contributions), ${r.reperes ?? 0} repère(s) trouvé(s), lecture « ${r.lecture} »${ecrire ? `, ${r.notes ?? 0} rangé(s), ${r.archives ?? 0} archivé(s)` : ''}.`);
}
console.log(`Total : ${reperes} repère(s) trouvé(s), ${sans} facture(s) sans repère, ${ignorees} facture(s) sans PDF lu ou sans ligne, ${arepasser} facture(s) à repasser (changées pendant la lecture)${ecrire ? `, ${notes} rangé(s), ${archives} archivé(s)` : ' (essai : rien d\'écrit)'}.`);
