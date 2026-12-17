-- 116-volume.sql : la MESURE avant l'installation de 116 (pas une migration). LECTURE SEULE, à jouer AVANT 116, UN PASSAGE PAR ESPACE qui a 107.
-- La sécurité par ligne est forcée : sans espace posé, les vues ne rendent rien et la mesure dirait « 0 | 0 » à tort. Le script pose donc l'espace donné en variable, dans SA
-- transaction (lecture seule, annulée à la fin), et refuse de tourner sans lui :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/116-volume.sql
-- « -v porte=1 » (conseillé) : la mesure se fait sous le rôle porte, comme le vrai service (le compte doit pouvoir le prendre) ; sans lui, sous le compte qui joue le script.
-- Un passage par espace : relancer avec chaque espace qui a 107.
-- Il rend DEUX nombres, sans dépendre de la vue neuve de 116 : (1) les prises en compte EN VIGUEUR aujourd'hui (lignes de v_erreurs_connues_suivi, définition de 107) ;
-- (2) parmi elles, celles qui ont DÉJÀ au moins 5 cas comptés lus après elles : elles se rallumeront dès l'installation (attendu, à dire à Jérôme avant d'installer).
-- Même comptage que la vue de 116, écrit en clair : un cas = une ligne de v_erreurs_connues_cas de l'erreur qui compte dans le taux, lue strictement après la prise en compte.
-- Aucun nom, aucun libellé, aucune valeur lue dans la sortie : des nombres seulement. Rien n'est écrit (transaction en lecture seule, annulée à la fin).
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
    raise exception '116-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
  if to_regclass('public.v_erreurs_connues_suivi') is null or to_regclass('public.v_erreurs_connues_cas') is null then
    raise exception 'La migration 107 (et donc 092) n''est pas installée dans cette base : rien à mesurer.';
  end if;
end $$;
select count(*)::integer as prises_en_compte_en_vigueur,
       (count(*) filter (where (select count(*) from public.v_erreurs_connues_cas x
                                 where x.espace_id = s.espace_id and x.erreur_id = s.erreur_id and x.compte_dans_taux and x.lu_le > s.prise_en_compte_le) >= 5))::integer as se_rallumeront_a_l_installation
  from public.v_erreurs_connues_suivi s;
rollback;
