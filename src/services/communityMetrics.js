import {supabase,isSupabaseConfigured} from './supabase.js';
const recorded=new Set();
export async function recordActivity(activity){
    if(!isSupabaseConfigured)return;
    try{
        const {data}=await supabase.auth.getSession();const user=data?.session?.user;if(!user)return;
        const key=`${user.id}:${new Date().toISOString().slice(0,10)}:${activity}`;if(recorded.has(key))return;
        const {error}=await supabase.from('community_activity').upsert({user_id:user.id,activity},{onConflict:'user_id,day,activity',ignoreDuplicates:true});
        if(!error)recorded.add(key);
    }catch{/* Measurement must never interrupt playing. */}
}
