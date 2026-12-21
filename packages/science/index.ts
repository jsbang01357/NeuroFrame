import type { ContextEvent, DailyContext, FocusSession, Prediction, Profile } from '../schemas';
export const MODEL_VERSION = 'science-v0.2.0';
export const clamp = (n: number, min = 0, max = 100) => Math.min(max, Math.max(min, n));
export function caffeineRemaining(dose: number, elapsedHours: number, halfLife = 5): number {
  if (!Number.isFinite(dose) || dose < 0 || !Number.isFinite(elapsedHours) || halfLife <= 0) throw new Error('Invalid caffeine input');
  return elapsedHours < 0 ? 0 : dose * 2 ** (-elapsedHours / halfLife);
}
// Legacy reference: peak 10h after habitual wake, no daily min/max normalization.
export const circadian = (hoursSinceTypicalWake: number, shift = 0) => Math.cos(2 * Math.PI * (hoursSinceTypicalWake - 10 - shift) / 24);
export const sleepPressure = (hoursAwake: number) => clamp(hoursAwake / 16, 0, 1.2);
export function localDate(at: Date, timezone: string) { return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); }
export function localHour(at: Date, timezone: string) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  return Number(p.find(x => x.type === 'hour')?.value) + Number(p.find(x => x.type === 'minute')?.value) / 60;
}
export const clockHour = (s: string) => Number(s.split(':')[0]) + Number(s.split(':')[1]) / 60;
export function zonedISO(date: string, time: string, timezone: string) {
  const target = new Date(`${date}T${time}:00Z`);
  let result = new Date(target);
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' }).formatToParts(result);
    const get = (key: string) => parts.find(p => p.type === key)!.value;
    const represented = Date.parse(`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}Z`);
    result = new Date(result.getTime() + target.getTime() - represented);
  }
  if (localDate(result, timezone) !== date || Math.abs(localHour(result, timezone) - clockHour(time)) > 0.01) throw new Error('이 시간은 일광절약시간 변경으로 존재하지 않아요. 다른 시간을 선택해주세요.');
  return result.toISOString();
}
export function scoreAt(at: Date, profile: Profile, context: DailyContext|undefined, events: ContextEvent[]) {
  const hour = localHour(at, profile.timezone);
  const usualWake = clockHour(profile.typicalWakeTime);
  const awake = context ? (at.getTime() - Date.parse(context.wakeTime)) / 3600000 : (hour - usualWake + 24) % 24;
  const sleepHours = context ? context.sleepDurationMinutes / 60 : (usualWake - clockHour(profile.typicalSleepTime) + 24) % 24;
  const shift = profile.chronotype === 'early' ? -1.5 : profile.chronotype === 'late' ? 1.5 : 0;
  const circ = circadian(hour - usualWake, shift);
  const caffeine = events.filter(e => e.type === 'caffeine').reduce((sum, e) => sum + caffeineRemaining(e.value, (at.getTime() - Date.parse(e.occurredAt)) / 3600000), 0);
  const sensitivity = profile.caffeineSensitivity === 'high' ? 1.2 : profile.caffeineSensitivity === 'low' ? 0.8 : 1;
  const factors = [
    { key:'수면 시간', magnitude:-Math.max(0, 8 - sleepHours) * 6 },
    { key:'일주기 리듬', magnitude:circ * 16 },
    { key:'깨어 있던 시간', magnitude:-sleepPressure(awake) * 22 },
    { key:'카페인 추정 활성', magnitude:Math.min(8, caffeine / 25 * sensitivity) },
    { key:'오늘의 업무 부담', magnitude:-(context?.workload ?? 2) * 2 },
  ].map(f => ({ ...f, direction: f.magnitude >= 0 ? 'positive' as const : 'negative' as const }));
  // The additive score is a transparent, unvalidated heuristic, not a probability.
  return { score: Math.round(clamp(76 + factors.reduce((s, f) => s + f.magnitude, 0) - (awake < 0 ? 25 : 0))), factors, sleepHours, caffeine };
}
export function predict(profile: Profile, context: DailyContext|undefined, events: ContextEvent[], sessions: FocusSession[], now = new Date()): Prediction {
  const base = scoreAt(now, profile, context, events);
  const eligible = profile.consent ? sessions.filter(s => s.post && s.endedAt && Date.parse(s.endedAt) < now.getTime()) : [];
  const calibration = eligible.length >= 10 ? clamp(eligible.slice(-30).reduce((sum, s) => sum + ((s.focusOutcomeScore ?? 50) - s.prediction.focusReadiness), 0) / Math.min(30, eligible.length) * 0.2, -8, 8) : 0;
  const curve: Prediction['curve'] = [];
  const date = localDate(now, profile.timezone);
  // Absolute-time stepping handles DST and keeps candidate windows on this local day.
  const start = new Date(zonedISO(date, '00:00', profile.timezone));
  for (let i=0; i<100; i++) {
    const at = new Date(start.getTime() + i * 15 * 60000);
    if (localDate(at, profile.timezone) !== date) break;
    curve.push({ at:at.toISOString(), score:Math.round(clamp(scoreAt(at, profile, context, events).score + calibration)) });
  }
  const usualSleep = clockHour(profile.typicalSleepTime);
  const usualWake = clockHour(profile.typicalWakeTime);
  const awakeHour = (hour: number) => usualWake < usualSleep ? hour >= usualWake && hour < usualSleep : hour >= usualWake || hour < usualSleep;
  const candidates = curve.map((point, i) => {
    const slice = curve.slice(i, i+4);
    const end = new Date(Date.parse(point.at) + 3600000);
    return { start:point.at, end:end.toISOString(), score:Math.round(slice.reduce((s,p)=>s+p.score,0)/slice.length), valid:slice.length===4 && Date.parse(point.at)>=now.getTime() && localDate(end,profile.timezone)===date && [...slice.map(p=>new Date(p.at)),new Date(end.getTime()-1)].every(d=>awakeHour(localHour(d,profile.timezone))) };
  }).filter(w=>w.valid).sort((a,b)=>b.score-a.score);
  const bestWindows: Prediction['bestWindows'] = [];
  for (const candidate of candidates) { if (bestWindows.every(w=>Date.parse(candidate.start)>=Date.parse(w.end)||Date.parse(candidate.end)<=Date.parse(w.start))) bestWindows.push({start:candidate.start,end:candidate.end,score:candidate.score}); if(bestWindows.length===2)break; }
  return { id:crypto.randomUUID(), focusReadiness:Math.round(clamp(base.score+calibration)), confidence:context ? 0.3 : 0.15, recommendedSessionMinutes:base.score>=70?50:25, bestWindows, factors:base.factors, curve, modelVersion:eligible.length>=10?'calibration-v0.1.0':MODEL_VERSION, createdAt:now.toISOString(), context:{sleepHours:base.sleepHours,caffeineMg:base.caffeine,workload:context?.workload??2} };
}
