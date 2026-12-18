-- 118-volume.sql : la MESURE avant l'installation de 118 (pas une migration). LECTURE SEULE, à jouer AVANT 118, UN PASSAGE PAR ESPACE qui a le module Achats.
-- La porte donne 10 secondes par requête et accepter_hausses est UNE requête qui relit v_hausses_etat une fois par article (jusqu'à 100) : si la lecture d'UN article dure plus de
-- 80 ms, un lot de 100 dépasserait 8 s (le plafond de 100 serait alors baissé dans une PR suivante). Le script pose l'espace donné en variable dans SA transaction (lecture seule,
-- annulée à la fin) et refuse de tourner sans lui :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/118-volume.sql
-- « -v porte=1 » (conseillé) : la mesure se fait sous le rôle porte, comme le vrai service. Un passage par espace.
-- Il rend le nombre d'articles en hausse « à décider », puis (ligne « Time: … ms » de \\timing) la durée de la lecture de v_hausses_etat pour UN de ces articles (la recherche de cet
-- article est comprise, donc le chiffre est un majorant) ; la durée d'un lot de 100 est environ 100 fois ce chiffre. Aucun nom, aucune valeur lue : des nombres seulement. Rien n'est écrit.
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
\timing on
select count(*) from public.v_hausses_etat e where e.article_fournisseur_id = (select x.article_fournisseur_id from public.v_hausses_etat x where x.en_hausse and x.a_traiter limit 1);
\timing off
rollback;
