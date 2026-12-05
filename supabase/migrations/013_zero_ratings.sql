begin;
alter table archive.reviews drop constraint reviews_overall_check,
  add constraint reviews_overall_check check (overall between 0 and 5 and mod(overall,0.5)=0);
alter table archive.scores drop constraint scores_score_check,
  add constraint scores_score_check check (score between 0 and 5 and mod(score,0.5)=0);
commit;
