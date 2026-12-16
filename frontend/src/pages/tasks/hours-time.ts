export type When = {later:boolean; date:string; time:string; zone:string};
export const defaultZone='America/Mexico_City';
export const initialTiming:When={later:false,date:'',time:'',zone:defaultZone};

export function wallClock(instant:number,zone:string) {
  const parts=new Intl.DateTimeFormat('en-CA',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  }).formatToParts(instant);
  const get=(type:string)=>parts.find(p=>p.type===type)?.value;
  return {date:[get('year'),get('month'),get('day')].join('-'),time:[get('hour'),get('minute')].join(':')};
}

// Probe both sides of a possible clock change. A skipped or repeated minute
// cannot unambiguously describe an execution instant.
export function executionTime({date,time,zone}:When):string|null {
  const wall=Date.parse(date+'T'+time+':00Z');
  if(!Number.isFinite(wall))return null;
  const matches=new Set<number>();
  for(const sample of [wall-86400000,wall,wall+86400000]){
    const local=wallClock(sample,zone);
    const candidate=wall+sample-Date.parse(local.date+'T'+local.time+':00Z');
    if(!Number.isFinite(candidate))continue;
    const check=wallClock(candidate,zone);
    if(check.date===date&&check.time===time)matches.add(candidate);
  }
  return matches.size===1?new Date([...matches][0]).toISOString():null;
}

export function describeTiming(iso:string,zone:string,locale:string) {
  return new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(new Date(iso))+' · '+zone.replaceAll('_',' ');
}
