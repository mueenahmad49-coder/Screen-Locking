// A model observation is a signal, not proof of misconduct.
export const AI_LABELS = {
  MOBILE_PHONE:"Possible phone",
  BOOK_DETECTED:"Possible book",
  MULTIPLE_PERSONS:"Multiple persons detected",
  NO_PERSON:"No person detected",
} as const;
export type AIKind=keyof typeof AI_LABELS;
export const AI_POLICY_KEYS={MOBILE_PHONE:"mobile",BOOK_DETECTED:"book",MULTIPLE_PERSONS:"multiple",NO_PERSON:"absence"} as const;
export type AIFlags=Record<typeof AI_POLICY_KEYS[AIKind],boolean>;
export type FrameCounts={person_count:number;phone_count:number;book_count:number};
export type DetectionFrame=FrameCounts & {alerts:AIKind[];proof?:string};
export type TrackedIncident={kind:AIKind;eventId:string;proofs:string[]};
export const kinds=Object.keys(AI_LABELS) as AIKind[];
export function frameAlerts(c:FrameCounts):AIKind[]{
  const alerts:AIKind[]=[];
  if(c.person_count===0)alerts.push("NO_PERSON");
  if(c.person_count>1)alerts.push("MULTIPLE_PERSONS");
  if(c.phone_count>0)alerts.push("MOBILE_PHONE");
  if(c.book_count>0)alerts.push("BOOK_DETECTED");
  return alerts;
}
type State={streak:number;clear:number;latched:boolean;proofs:string[];id?:string};
export class AITracker {
  private state=new Map<AIKind,State>();
  constructor(private newId:()=>string=()=>crypto.randomUUID()){}
  private get(kind:AIKind):State{
    let s=this.state.get(kind);
    if(!s){s={streak:0,clear:0,latched:false,proofs:[]};this.state.set(kind,s);}
    return s;
  }
  // A paused or failed camera/model sample is never treated as absence.
  interrupt(){for(const s of this.state.values()){s.streak=0;s.clear=0;s.proofs=[];}}
  observe(frame:DetectionFrame,flags:AIFlags):TrackedIncident[]{
    const out:TrackedIncident[]=[];
    for(const kind of kinds){
      if(!flags[AI_POLICY_KEYS[kind]])continue;
      const s=this.get(kind);
      if(!frame.alerts.includes(kind)){
        s.streak=0;s.proofs=[];s.clear++;
        if(s.clear>=3){s.latched=false;s.id=undefined;}
        continue;
      }
      s.clear=0;
      if(s.latched)continue;
      const required=kind==="NO_PERSON"?4:3;
      s.streak++;
      if(frame.proof){s.proofs.push(frame.proof);s.proofs=s.proofs.slice(-required);}
      if(s.streak>=required){
        s.id??=this.newId();
        out.push({kind,eventId:s.id,proofs:[...s.proofs]});
      }
    }
    return out;
  }
  acknowledge(kind:AIKind){const s=this.get(kind);s.latched=true;s.streak=0;s.proofs=[];}
}
