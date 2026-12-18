-- 118-volume.sql : la MESURE avant l'installation de 118 (pas une migration). LECTURE SEULE, à jouer AVANT 118, UN PASSAGE PAR ESPACE qui a le module Achats.
-- La porte donne 10 secondes par requête et accepter_hausses est UNE requête qui relit v_hausses_etat une fois par article (jusqu'à 25 : le plafond a été ramené de 100 à 25 le
-- 18/12/2026, car la lecture d'un article prenait 134 à 158 ms) : un lot de 25 doit rester sous 5 s. Le script pose l'espace donné en variable dans SA transaction (lecture seule,
-- annulée à la fin) et refuse de tourner sans lui :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/118-volume.sql
-- « -v porte=1 » (conseillé) : la mesure se fait sous le rôle porte, comme le vrai service. Un passage par espace.
-- Il rend le nombre d'articles en hausse « à décider », puis (message NOTICE) la durée totale et par article de la lecture de v_hausses_etat pour un lot réel de 25 articles au plus
-- (la durée compte une lecture de la vue pour choisir les articles, puis une lecture par clé pour chacun ; elle ne compte ni écritures, ni verrous, ni journal de decider_hausse, impossibles en lecture seule : le vrai lot sera un peu plus long ; avec moins de 25 hausses, multiplier la moyenne par 25). Aucun nom, aucune valeur lue : des nombres seulement. Rien n'est écrit.
\set ON_ERROR_STOP on
begin transaction read only;
\if :{?porte}
set local role porte;
\endif
\if :{?espace}
select set_config('app.espace_id', :'espace', true) as espace_pose;
\endif
do $$
begin
  if public.espace_courant() is null then
    raise exception '118-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
  if to_regclass('public.v_hausses_etat') is null then
    raise exception 'La vue v_hausses_etat n''est pas installée dans cette base : rien à mesurer.';
  end if;
end $$;
select count(*)::integer as nb_hausses_a_decider from public.v_hausses_etat e where e.en_hausse and e.a_traiter;
-- Un lot RÉEL : jusqu'à 25 articles distincts parmi ceux à décider (le plafond de 118), chacun relu dans v_hausses_etat par sa clé, comme le fait decider_hausse (la recherche de
-- l'article est comprise : le chiffre est un majorant). Rend le nombre d'articles mesurés, la durée totale et la durée moyenne par article, en millisecondes. Rien n'est écrit.
do $$
declare
  v_cle uuid; v_nb integer := 0; v_t0 timestamptz; v_n bigint;
begin
  v_t0 := clock_timestamp();
  for v_cle in select x.article_fournisseur_id from public.v_hausses_etat x where x.en_hausse and x.a_traiter limit 25 loop
    select count(*) into v_n from public.v_hausses_etat e where e.article_fournisseur_id = v_cle;
    v_nb := v_nb + 1;
  end loop;
  if v_nb = 0 then
    raise notice '118-volume : aucune hausse à décider, rien à mesurer.';
  else
    raise notice '118-volume : % articles lus en % ms au total, % ms par article en moyenne (cible : moins de 5000 ms pour 25)',
      v_nb, round(extract(epoch from clock_timestamp() - v_t0) * 1000), round(extract(epoch from clock_timestamp() - v_t0) * 1000 / v_nb);
  end if;
end $$;
rollback;
