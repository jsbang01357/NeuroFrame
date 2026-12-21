import type { FocusSession, PostSurvey } from '../schemas';
import { clamp } from '../science';
export function outcome(planned: number, actual: number, interruptions: number, post: PostSurvey) {
  if (!Number.isFinite(planned) || planned<=0 || !Number.isFinite(actual) || actual<0 || interruptions<0 || !Number.isInteger(interruptions) || post.subjectiveFocus<1 || post.subjectiveFocus>10 || !['none','partial','complete'].includes(post.goalCompletion)) throw new Error('Invalid outcome');
  const completion = clamp(actual/planned,0,1);
  const goal = {none:0,partial:0.5,complete:1}[post.goalCompletion];
  const met = Number(post.subjectiveFocus>=7) + Number(goal===1) + Number(completion>=0.8);
  return { focusSuccess:met>=2, focusOutcomeScore:Math.round(40*post.subjectiveFocus/10+30*goal+20*completion+10*Math.max(0,1-interruptions*0.2)) };
}
export function elapsedMs(session: FocusSession, now = Date.now()) {
  return Math.max(0, session.accumulatedMs + (session.runningSince===null ? 0 : Math.max(0, now-session.runningSince)));
}
export function finish(session: FocusSession, now = Date.now()): FocusSession {
  const elapsed = elapsedMs(session,now);
  const completed = elapsed>=session.plannedMinutes*60000;
  return {...session, endedAt:new Date(now).toISOString(),actualMinutes:elapsed/60000,accumulatedMs:elapsed,runningSince:null,completed,earlyTermination:!completed,events:[...session.events,{type:completed?'end':'early_termination',at:new Date(now).toISOString()}]};
}
export function reactionMetrics(trials: number[]) {
  if(!trials.length||trials.some(t=>!Number.isFinite(t)||t<0))throw new Error('Invalid trials');
  const sorted=[...trials].sort((a,b)=>a-b), n=sorted.length, mean=trials.reduce((a,b)=>a+b,0)/n;
  return {medianRT:n%2?sorted[Math.floor(n/2)]:(sorted[n/2-1]+sorted[n/2])/2,rtSD:Math.sqrt(trials.reduce((s,t)=>s+(t-mean)**2,0)/n),slowResponses:trials.filter(t=>t>500).length};
}
export function sleepInsight(sessions: FocusSession[]) {
  const rows=sessions.filter(s=>s.post&&typeof s.focusSuccess==='boolean');
  const rested=rows.filter(s=>s.prediction.context.sleepHours>=7),short=rows.filter(s=>s.prediction.context.sleepHours<7);
  if(rested.length<5||short.length<5)return {ready:false,n:rows.length,rested:rested.length,short:short.length,effect:0};
  const rate=(s:FocusSession[])=>s.filter(x=>x.focusSuccess).length/s.length;
  return {ready:true,n:rows.length,rested:rested.length,short:short.length,effect:Math.round((rate(rested)-rate(short))*100)};
}
