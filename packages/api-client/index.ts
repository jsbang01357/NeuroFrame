import { createClient } from '@supabase/supabase-js';
import type { Store } from '../schemas';
import { parseStore } from '../schemas/validation';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const supabase = url && key ? createClient(url, key) : null;
export async function loadCloud(): Promise<Store|null> {
  if (!supabase) throw new Error('클라우드 연결 준비 중입니다. 기기 저장 모드를 이용해주세요.');
  const {data,error}=await supabase.rpc('load_neuroframe');
  if(error)throw error;
  return data ? parseStore(data) : null;
}
export async function saveCloud(store: Store) {
  if(!supabase)throw new Error('클라우드가 연결되지 않았어요.');
  const {error}=await supabase.rpc('save_neuroframe',{payload:store});
  if(error)throw error;
}
export async function deleteAccount() {
  if(!supabase)throw new Error('클라우드가 연결되지 않았어요.');
  const {error}=await supabase.rpc('delete_neuroframe_account');
  if(error)throw error;
  await supabase.auth.signOut();
}
