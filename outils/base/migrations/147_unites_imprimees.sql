-- 147 : TROIS ABRÉVIATIONS D'UNITÉ IMPRIMÉES RECONNUES PAR LA BASE (22/12/2026 ; après 095).
-- PAS ENCORE INSTALLÉE. MODIFIE DES DONNÉES EXISTANTES : OUI, seulement les colonnes CALCULÉES « unite_normalisee » (aucune valeur saisie ou lue ne change).
--
-- LE CONSTAT : une facture lue PAR LE CODE d'un fournisseur range l'unité telle qu'imprimée (« Piè », « Uni », « Kil ») ; normaliser_unite (002) ne les connaissait
-- pas : ces lignes avaient une unité « inconnue », alors que la lecture par l'IA rangeait la même ligne en « u ». Décision du propriétaire (22/12/2026) : « On peut
-- utiliser "unité" » : « pie » (pièce) = u. Décision prise seul (l'écran faisait déjà cette traduction à l'affichage, à confirmer par le propriétaire) : « uni » = u,
-- « kil » = kg. L'unité IMPRIMÉE reste rangée telle quelle (colonne « unite », jamais écrasée) : seule la forme normalisée, calculée, change.
--
-- CE QUE FAIT CE FICHIER :
--   1. normaliser_unite reconnaît en plus « pie » et « uni » (→ u) et « kil » (→ kg). Mêmes règles qu'avant : casse, accents, points et espaces ignorés (« Piè », « P.I.E. »).
--      Une forme seulement EN ENTIER : « pied », « pieds », « kilo » (déjà kg), « km », « kl », « unit », « 2 pc », « pc/m » ne changent pas de sens.
--   2. CONTRÔLE DES COLLISIONS, avant tout recalcul : un article fournisseur SANS référence est unique par (espace, fournisseur, désignation normalisée, unité normalisée)
--      (index articles_fournisseur_sans_reference_unique, 002). Si deux articles deviennent jumeaux (« VIS / Piè » et « VIS / u » chez le même fournisseur), la migration
--      NE FUSIONNE RIEN : elle s'arrête, tout est annulé, et le message liste les identifiants des articles concernés (on décidera). Aucun autre index unique ni aucune
--      contrainte d'exclusion ne porte « unite_normalisee » (contrôlé ici aussi : une nouvelle contrainte inconnue arrête la migration).
--   3. RECALCUL des colonnes calculées stockées « unite_normalisee » de articles_fournisseur, lignes_facture_lues et lignes_facture_corrigees, par
--      « alter column … set expression » (PostgreSQL 17) : la table est réécrite, la même expression est recalculée pour chaque ligne, AUCUN déclencheur ne part
--      (le verrou des lignes lues et celui des factures décidées ne s'appliquent pas à une réécriture de table) ; les index sont reconstruits.
-- NON CHANGÉ : liste_unites(), est_unite_connue() (elle lit normaliser_unite : « Piè » devient une unité connue, rien n'est refusé de plus), normaliser_unite_vente
-- (héritage normal : une unité de vente « pie » se range « u »), les carnets du coût des hausses (leur unité est recopiée au prochain « refaire » de l'article).
--
-- AVANT L'INSTALLATION : scripts/147-comptage.sql, espace par espace, en lecture seule (lignes et articles par valeur, liés ou non, collisions prévues).
-- APRÈS L'INSTALLATION, ÉTAPE OBLIGATOIRE (relecture Fable du 22/12/2026) : les carnets du coût des hausses (137) gardent une COPIE de l'unité normalisée
-- (carnets_hausses.unite_normalisee, carnets_hausses_lignes.unite_normalisee) que 147 ne recalcule pas : la vue v_carnets_hausses_ecarts montre alors des écarts
-- et des lignes restent en « autre_unite » jusqu'au refaire. Dans CHAQUE espace, rejouer
--   select public.carnets_passage_du_jour();
-- jusqu'à ce que  select count(*) from public.v_carnets_hausses_ecarts where sens <> 'date_trop_ancienne';  rende 0.
-- Demande PostgreSQL 17 ou plus (« alter column … set expression »).
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. Rejouable (create or replace ; contrôle ; recalcul sans effet la seconde fois).
-- Retour arrière : scripts/147-revenir.sql (remet la fonction de 002 et recalcule ; refuse s'il créait une collision).

-- Aucune ligne n'est écrite (pas de journal) : la personne de la séance (app.utilisateur) n'est pas posée ; un refus laisse donc la séance telle quelle.

do $$ begin
  if current_setting('server_version_num')::int < 170000 then
    raise exception '147 demande PostgreSQL 17 ou plus (alter column … set expression)';
  end if;
  if to_regprocedure('public.normaliser_unite(text)') is null or to_regprocedure('public.normaliser_texte(text)') is null
     or to_regclass('public.articles_fournisseur') is null or to_regclass('public.lignes_facture_lues') is null or to_regclass('public.lignes_facture_corrigees') is null
     or to_regclass('public.articles_fournisseur_sans_reference_unique') is null then
    raise exception '147 demande les migrations 002, 004 et 075 (normaliser_unite, articles fournisseur, lignes lues et corrigées)';
  end if;
end $$;

-- Tout ce qui suit est UN SEUL bloc (donc une seule transaction, même joué hors de l'installateur) : une collision annule aussi le remplacement de la fonction.
do $m147$
declare v_forcee boolean; v_liste text; v_autres text;
begin
  perform set_config('lock_timeout', '5s', true);
  -- ---------------------------------------------------------------- 1. La fonction (corps de 002 ; les lignes « 147 » sont ajoutées)
  execute $f$
create or replace function public.normaliser_unite(t text) returns text
language sql immutable parallel safe as $$
  select case
    when x in ('u', 'un', 'unite', 'unites', 'pce', 'pces', 'piece', 'pieces', 'pc', 'pcs', 'ea') then 'u'
    when x in ('pie', 'uni') then 'u'                                                         -- 147 : « Piè », « Uni » imprimés
    when x in ('m', 'metre', 'metres') then 'm'
    when x in ('ml', 'metrelineaire', 'metreslineaires') then 'ml'
    when x in ('m2', 'metrecarre', 'metrescarres') then 'm2'
    when x in ('m3', 'metrecube', 'metrescubes') then 'm3'
    when x in ('kg', 'kilo', 'kilos', 'kilogramme', 'kilogrammes') then 'kg'
    when x = 'kil' then 'kg'                                                                  -- 147 : « Kil » imprimé
    when x in ('t', 'tonne', 'tonnes') then 't'
    when x in ('l', 'litre', 'litres') then 'l'
    when x in ('sac', 'sacs') then 'sac'
    else x
  end
  from (select replace(public.normaliser_texte(replace(replace(coalesce(t, ''), '²', '2'), '³', '3')), ' ', '') as x) s
$$
$f$;

  -- ---------------------------------------------------------------- 2. Les collisions, AVANT tout recalcul
  -- Aucune autre contrainte unique ou d'exclusion ne doit porter « unite_normalisee » (elle ne serait pas contrôlée ici : arrêt).
  select string_agg(i.indexrelid::regclass::text, ', ') into v_autres
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) and a.attname = 'unite_normalisee'
   where (i.indisunique or i.indisexclusion)
     and i.indrelid in ('public.articles_fournisseur'::regclass, 'public.lignes_facture_lues'::regclass, 'public.lignes_facture_corrigees'::regclass)
     and i.indexrelid <> 'public.articles_fournisseur_sans_reference_unique'::regclass;
  if v_autres is not null then
    raise exception '147 : contrainte unique inattendue sur unite_normalisee (%) : contrôle de collision à écrire avant d''installer', v_autres;
  end if;
  -- Tous les espaces : la sécurité par ligne forcée est levée le temps de la lecture (comme espaces_connus, 050), puis remise ; l'espace est dans le regroupement.
  select c.relforcerowsecurity into v_forcee from pg_class c where c.oid = 'public.articles_fournisseur'::regclass;
  if v_forcee then alter table public.articles_fournisseur no force row level security; end if;
  select string_agg(format('%s (fournisseur %s) : %s', g.espace_id, g.fournisseur_id, g.ids), ' ; ' order by g.espace_id, g.fournisseur_id) into v_liste
    from (select a.espace_id, a.fournisseur_id, string_agg(a.id::text, ', ' order by a.id) as ids
            from public.articles_fournisseur a
           where a.reference_normalisee is null
           group by a.espace_id, a.fournisseur_id, a.designation_normalisee, public.normaliser_unite(a.unite)
          having count(*) > 1) g;
  if v_forcee then alter table public.articles_fournisseur force row level security; end if;
  if v_liste is not null then
    raise exception '147 : des articles fournisseur sans référence deviendraient jumeaux (même désignation, même unité normalisée) ; rien n''est fusionné ni installé. Articles : %', v_liste
      using errcode = 'P0001', detail = 'collision_unite_normalisee';
  end if;

  -- ---------------------------------------------------------------- 3. Le recalcul (même expression : chaque ligne est recalculée, sans déclencheur ; index reconstruits)
  alter table public.articles_fournisseur alter column unite_normalisee set expression as (public.normaliser_unite(unite));
  alter table public.lignes_facture_lues alter column unite_normalisee set expression as (public.normaliser_unite(unite));
  alter table public.lignes_facture_corrigees alter column unite_normalisee set expression as (public.normaliser_unite(unite));
end $m147$;
