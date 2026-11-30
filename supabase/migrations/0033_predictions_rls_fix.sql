-- 0033_predictions_rls_fix.sql — две дыры в RLS predictions, найденные код-ревью 2026-11-30.
--
-- 1) Перенос прогноза в закрытую гонку. pred_update_own проверяла дедлайн только у СТАРОЙ строки
--    (USING), а WITH CHECK — лишь user_id. UPDATE ... set race_id = <закрытая гонка> по своему
--    открытому прогнозу проходил: участник получал прогноз «задним числом» на гонку, результат
--    которой уже известен (триггер validate_prediction проверяет только пул, admin-notify
--    срабатывает только на INSERT — правка прошла бы незаметно). Теперь дедлайн проверяется и
--    для НОВОГО race_id.
--
-- 2) Не-член лиги (регистрация открыта: signUp до redeem_invite). predicted_user_ids() —
--    security definer и обходит RLS, поэтому аккаунт без инвайта видел, кто уже голосовал.
--    Добавлена проверка is_member().
--    pred_select_after_deadline тоже была без is_member() (0006 её пропустила). Сейчас это не
--    эксплуатируется только косвенно: подзапрос к races сам под RLS races_select (is_member),
--    и не-член не видит гонку. Делаем проверку явной, чтобы защита не зависела от политики
--    соседней таблицы (проверено тестом rls.test.js 7a/7b до и после).

alter policy pred_update_own on public.predictions
  using (user_id = auth.uid()
         and exists (select 1 from public.races r
                     where r.id = race_id and now() <= r.deadline_utc))
  with check (user_id = auth.uid()
              and exists (select 1 from public.races r
                          where r.id = race_id and now() <= r.deadline_utc));

alter policy pred_select_after_deadline on public.predictions
  using (public.is_member()
         and exists (select 1 from public.races r
                     where r.id = race_id and now() > r.deadline_utc));

create or replace function public.predicted_user_ids(p_race_id bigint)
returns setof uuid
language sql security definer set search_path = public as $$
  select user_id from public.predictions
  where race_id = p_race_id and public.is_member();
$$;

-- create or replace сохраняет гранты, но повторяем отзыв (конвенция 0013) — на случай пересборки.
revoke execute on function public.predicted_user_ids(bigint) from public, anon;
grant execute on function public.predicted_user_ids(bigint) to authenticated;
