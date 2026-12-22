-- 147 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- Remet normaliser_unite de 002 (sans « pie », « uni », « kil ») et recalcule les trois colonnes « unite_normalisee » (articles fournisseur, lignes lues, lignes corrigées).
-- Aucune valeur lue ou saisie ne change. Revenir ne peut pas créer de jumeaux : l'ancienne règle sépare ce que 147 réunissait, elle ne réunit rien.
-- Tout est dans UN bloc : rien n'est à moitié fait, même joué sans transaction ni ON_ERROR_STOP.
-- Pour tout remettre : migrations/147_unites_imprimees.sql (rejouable).
do $revenir$
begin
  if current_setting('server_version_num')::int < 170000 then
    raise exception '147-revenir demande PostgreSQL 17 ou plus (alter column … set expression)';
  end if;
  perform set_config('lock_timeout', '5s', true);
  execute $sql$
create or replace function public.normaliser_unite(t text) returns text
language sql immutable parallel safe as $$
  select case
    when x in ('u', 'un', 'unite', 'unites', 'pce', 'pces', 'piece', 'pieces', 'pc', 'pcs', 'ea') then 'u'
    when x in ('m', 'metre', 'metres') then 'm'
    when x in ('ml', 'metrelineaire', 'metreslineaires') then 'ml'
    when x in ('m2', 'metrecarre', 'metrescarres') then 'm2'
    when x in ('m3', 'metrecube', 'metrescubes') then 'm3'
    when x in ('kg', 'kilo', 'kilos', 'kilogramme', 'kilogrammes') then 'kg'
    when x in ('t', 'tonne', 'tonnes') then 't'
    when x in ('l', 'litre', 'litres') then 'l'
    when x in ('sac', 'sacs') then 'sac'
    else x
  end
  from (select replace(public.normaliser_texte(replace(replace(coalesce(t, ''), '²', '2'), '³', '3')), ' ', '') as x) s
$$
$sql$;
  alter table public.articles_fournisseur alter column unite_normalisee set expression as (public.normaliser_unite(unite));
  alter table public.lignes_facture_lues alter column unite_normalisee set expression as (public.normaliser_unite(unite));
  alter table public.lignes_facture_corrigees alter column unite_normalisee set expression as (public.normaliser_unite(unite));
end $revenir$;
