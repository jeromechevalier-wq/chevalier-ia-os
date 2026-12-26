// Les fonctions dont le CORPS est propre à chaque base, exprès : une base rejouée et une base neuve n'ont pas le même md5 pour elles (tester-renommage.mjs,
// tester-tresorerie-rejeu.mjs ; même règle que tester-espace-partout.mjs). sans_validation_actif (182) : l'interrupteur « contrôles passés », allumé sur une base neuve,
// éteint sur une base qui avait déjà des factures. Les trois autres (104, 114, 139) : créées une seule fois avec l'heure d'installation de leur base.
// Seul leur md5 est masqué : le reste de leur ligne reste comparé, et ce que le md5 ne dit plus est vérifié à part (ecartsDeCorps).
const DATES_D_INSTALLATION = ['r1_installee_le', 'liens_arrivee_installee_le', 'bl_lecture_depuis'];
const CORPS_PROPRE = ['sans_validation_actif', ...DATES_D_INSTALLATION];

export const sansCorpsPropre = (empreinte) => empreinte.replace(new RegExp(`^(\\s*fonction\\|(?:${CORPS_PROPRE.join('|')})\\(\\)\\|.*?\\|md5=)[0-9a-f]+`, 'gm'), '$1---');

// Rend la liste des anomalies (vide : tout va bien) d'une base. « sql » : (base, requête) → texte. « interrupteur » : 't' ou 'f', la réponse attendue.
// Une fonction de date présente a pour corps « select '<date et heure>'::timestamptz », et rien d'autre.
export function ecartsDeCorps(sql, base, interrupteur) {
  const ecarts = DATES_D_INSTALLATION.filter((f) => sql(base,
    `select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = '${f}' and prosrc ~ $x$^\\s*select\\s+'\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d(\\.\\d+)?[+-]\\d\\d(:\\d\\d)?'::timestamptz\\s*;?\\s*$$x$`) !== '1')
    .map((f) => `${f} : absente ou d'une autre forme`);
  const reponse = sql(base, 'select public.sans_validation_actif()');
  if (reponse !== interrupteur) ecarts.push(`sans_validation_actif() : attendu ${interrupteur}, trouvé ${reponse}`);
  return ecarts;
}
