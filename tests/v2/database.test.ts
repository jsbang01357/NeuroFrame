import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { emptyStore } from '../../packages/schemas';
const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
test('PostgreSQL schema, authenticated roundtrip, atomic rollback and cross-user isolation',async()=>{
 const db=new PGlite();
 try {
 await db.exec(`create schema auth;create role anon nologin;create role authenticated nologin;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into auth.users values('${a}'),('${b}');`);
 await db.exec(readFileSync('supabase/migrations/202609060001_neuroframe.sql','utf8'));
 await db.exec(`set role anon;`);
 await assert.rejects(()=>db.query('select public.load_neuroframe()'));
 await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${a}',false);`);
 const store={...emptyStore(),profile:{id:a,timezone:'Asia/Seoul',consent:true},events:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',type:'caffeine',value:120,occurredAt:'2026-09-06T00:00:00Z'}]};
 await db.query('select save_neuroframe($1::jsonb)',[JSON.stringify(store)]);
 const roundtrip=await db.query<{data:typeof store}>('select load_neuroframe() as data');assert.equal(roundtrip.rows[0].data.events[0].value,120);
 await db.exec(`select set_config('request.jwt.claim.sub','${b}',false);`);
 const hidden=await db.query('select * from profiles');assert.equal(hidden.rows.length,0);
 const hiddenEvents=await db.query('select * from context_events');assert.equal(hiddenEvents.rows.length,0);
 await assert.rejects(()=>db.query('insert into context_events(user_id,data) values($1,$2)',[a,'{}']));
 await assert.rejects(()=>db.query('select save_neuroframe($1::jsonb)',[JSON.stringify({...store,profile:{id:b,consent:false}})]));
 assert.equal((await db.query('select * from profiles')).rows.length,0,'profile insert is rolled back when event collision fails');
 const fresh={...emptyStore(),profile:{id:b,consent:false}};await db.query('select save_neuroframe($1::jsonb)',[JSON.stringify(fresh)]);
 await db.query('select delete_neuroframe_account()');
 await db.exec(`reset role;`);
 assert.equal((await db.query('select * from auth.users where id=$1',[b])).rows.length,0);
 assert.equal((await db.query('select * from profiles where id=$1',[b])).rows.length,0);
 assert.equal((await db.query('select * from profiles where id=$1',[a])).rows.length,1);
 } finally {await db.close()}
});
