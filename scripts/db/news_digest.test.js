// Тест миграции 0035_news_digest: таблицы под-проекта news-digest/.
// Служебные (как job_runs): RLS включён, политик нет, у anon/authenticated нет прав;
// плюс ограничения целостности (уникальный url, допустимые tier/label/importance, связь с историей).
// Всё внутри begin...rollback — продакшн не меняется.
const fs = require('fs'); const path = require('path');
const { Client } = require('pg');
const env = fs.readFileSync(path.join(__dirname,'..','..','.env'),'utf8');
const connStr = env.match(/^SUPABASE_DB_URL=(.+)$/m)[1].trim();

const EXPECTED = 12;

const SQL = `
begin;
set local statement_timeout='25s';
do $$
declare
  names text[]:='{}'; passed boolean[]:='{}'; infos text[]:='{}';
  t text; sid bigint; n int;
  procedure_ok boolean;
begin
  create temp table _tn(name text, passed boolean, info text) on commit drop;

  -- 1-3. Таблицы существуют, RLS включён, политик нет.
  foreach t in array array['news_items','news_stories','news_runs'] loop
    select count(*) into n from pg_class c join pg_namespace s on s.oid=c.relnamespace
      where s.nspname='public' and c.relname=t and c.relrowsecurity
        and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=t);
    names:=array_append(names, t||': exists, RLS on, no policies'); passed:=array_append(passed, n=1); infos:=array_append(infos, 'n='||n);
  end loop;

  -- 4-6. У anon/authenticated нет ни одной привилегии.
  foreach t in array array['news_items','news_stories','news_runs'] loop
    select count(*) into n from information_schema.role_table_grants
      where table_schema='public' and table_name=t and grantee in ('anon','authenticated');
    names:=array_append(names, t||': no grants to anon/authenticated'); passed:=array_append(passed, n=0); infos:=array_append(infos, 'grants='||n);
  end loop;

  -- 7. Запись и связь item -> story.
  insert into news_stories(title_ru, importance, label) values ('Тест', 3, 'trusted') returning id into sid;
  insert into news_items(source_id, url, title, tier, story_id) values ('test','https://t.io/a','A','trusted', sid);
  names:=array_append(names,'insert story + linked item'); passed:=array_append(passed,true); infos:=array_append(infos,'ok');

  -- 8. Дубль url отклоняется.
  begin
    insert into news_items(source_id, url, title, tier) values ('test2','https://t.io/a','A2','rumour');
    names:=array_append(names,'duplicate url rejected'); passed:=array_append(passed,false); infos:=array_append(infos,'НЕ отклонено');
  exception when unique_violation then
    names:=array_append(names,'duplicate url rejected'); passed:=array_append(passed,true); infos:=array_append(infos,'unique_violation');
  end;

  -- 9. Недопустимый tier отклоняется.
  begin
    insert into news_items(source_id, url, title, tier) values ('test','https://t.io/b','B','gossip');
    names:=array_append(names,'bad tier rejected'); passed:=array_append(passed,false); infos:=array_append(infos,'НЕ отклонено');
  exception when check_violation then
    names:=array_append(names,'bad tier rejected'); passed:=array_append(passed,true); infos:=array_append(infos,'check_violation');
  end;

  -- 10. Недопустимая метка отклоняется.
  begin
    insert into news_stories(title_ru, importance, label) values ('X', 3, 'maybe');
    names:=array_append(names,'bad label rejected'); passed:=array_append(passed,false); infos:=array_append(infos,'НЕ отклонено');
  exception when check_violation then
    names:=array_append(names,'bad label rejected'); passed:=array_append(passed,true); infos:=array_append(infos,'check_violation');
  end;

  -- 11. Важность вне 1..5 отклоняется.
  begin
    insert into news_stories(title_ru, importance, label) values ('X', 6, 'rumour');
    names:=array_append(names,'importance out of range rejected'); passed:=array_append(passed,false); infos:=array_append(infos,'НЕ отклонено');
  exception when check_violation then
    names:=array_append(names,'importance out of range rejected'); passed:=array_append(passed,true); infos:=array_append(infos,'check_violation');
  end;

  -- 12. Прогон: запись отчёта, недопустимый режим отклоняется.
  insert into news_runs(mode, ok, report) values ('collect', true, '{"sources":[]}'::jsonb);
  begin
    insert into news_runs(mode, ok, report) values ('weekly', true, '{}'::jsonb);
    procedure_ok := false;
  exception when check_violation then
    procedure_ok := true;
  end;
  names:=array_append(names,'news_runs insert + bad mode rejected'); passed:=array_append(passed,procedure_ok); infos:=array_append(infos, case when procedure_ok then 'ok' else 'режим не проверяется' end);

  insert into _tn select * from unnest(names,passed,infos);
end $$;
select name, passed, info from _tn order by name;
rollback;
`;

function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
function pickRows(res){ const arr=Array.isArray(res)?res:[res]; const r=arr.reverse().find(x=>x.rows&&x.rows.length); return r?r.rows:[]; }
async function killOrphans(){
  const c=new Client({connectionString:connStr,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:15000}); c.on('error',()=>{});
  try{await c.connect(); await c.query("select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and state like '%idle in transaction%' and pid<>pg_backend_pid()");}catch(_){}
  finally{try{await c.end();}catch(_){}}
}
async function once(){
  const c=new Client({connectionString:connStr,ssl:{rejectUnauthorized:false},connectionTimeoutMillis:20000,keepAlive:true}); c.on('error',()=>{});
  await c.connect();
  try{ return pickRows(await c.query(SQL)); } finally{ try{await c.end();}catch(_){} }
}
(async()=>{
  let rows;
  for(let a=1;a<=6;a++){
    try{ rows=await once(); break; }
    catch(e){
      console.error(`attempt ${a}/6: ${e.code||''} ${e.message}`);
      // Не транзиентная ошибка БД (например, таблицы ещё нет) — это FAIL теста, а не повод ретраить.
      if(e.code && e.code!=='57014'){ console.log('FAIL  схема — '+e.message); process.exit(1); }
      if(a===6){console.error('сдаюсь');process.exit(1);}
      await killOrphans(); await sleep(2000*a);
    }
  }
  let pass=0,fail=0;
  for(const r of rows){ const ok=r.passed===true; ok?pass++:fail++; console.log(`${ok?'PASS':'FAIL'}  ${r.name}  — ${r.info}`); }
  console.log(`\n=== ИТОГ: ${pass} PASS, ${fail} FAIL (строк ${rows.length}/${EXPECTED}) ===`);
  process.exit(fail===0&&rows.length===EXPECTED?0:1);
})();
