import type {FrameData, PitchPosition as Point, TeamId} from "@/types/tactical";

export type Marker = Point & {id:number; team:"A"|"B"|"ball"};
export const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y);
export function snapshot(f:FrameData, overrides:Record<number,TeamId>): Marker[] {
  if (!f.calibration_valid || (f.calibration_error ?? 0)>3) return [];
  const out:Marker[]=[];
  for(const p of f.players){
    const team=overrides[p.track_id] ?? p.team;
    if(p.observed && p.confidence>=0.35 && p.pitch_position && (team==="A"||team==="B"))
      out.push({...p.pitch_position,id:p.track_id,team});
  }
  if(f.ball?.observed && f.ball.pitch_position && f.ball.confidence>=0.25)
    out.push({...f.ball.pitch_position,id:-1,team:"ball"});
  return out.filter(p=>p.x>=0 && p.x<=105 && p.y>=0 && p.y<=68);
}

export function carrier(markers:Marker[]){
  const ball=markers.find(p=>p.team==="ball");
  if(!ball) return;
  const near=markers.filter(p=>p!==ball && distance(p,ball)<=2.5);
  return near.length===1 ? near[0] : undefined;
}

// Minimum clearance along the finite pass segment, including the receiver.
function clearance(a:Point,b:Point,p:Point){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return distance(p,{x:a.x+t*dx,y:a.y+t*dy});
}
export function assess(markers:Marker[],id?:number){
  const a=markers.find(p=>p.id===id && p.team!=="ball");
  if(!a) return;
  const own=markers.filter(p=>p.team===a.team);
  const rivals=markers.filter(p=>p.team!=="ball" && p.team!==a.team);
  if(own.length<2 || rivals.length<2) return;
  const nearest=(p:Point)=>Math.min(...rivals.map(r=>distance(p,r)));
  function lane(b:Marker){
    const metres=distance(a!,b);
    const gap=Math.min(...rivals.map(r=>clearance(a!,b,r)));
    const space=nearest(b);
    const open=gap>=1.5 && space>=3 && metres>=2;
    const score=Math.round(45*Math.min(1,gap/4)+35*Math.min(1,space/8)+20*Math.max(0,1-metres/45));
    return {b,metres,gap,space,open,score};
  }
  const lanes=own.filter(p=>p!==a).map(lane).sort((x,y)=>Number(y.open)-Number(x.open)||y.score-x.score);
  const local=(ps:Marker[])=>ps.filter(p=>distance(p,a)<=12).length;
  const span=(axis:"x"|"y")=>Math.max(...own.map(p=>p[axis]))-Math.min(...own.map(p=>p[axis]));
  const pressure=nearest(a);
  const count=lanes.filter(l=>l.open).length;
  const issue=pressure<3 ? "Close pressure" : local(own)<local(rivals) ? "Outnumbered within 12 m" : !count ? "No clear visible pass" : "";
  // Search short support runs for a receiver with a congested lane.
  const runs=lanes.filter(l=>!l.open).flatMap(l=>{
    const candidates=[];
    for(let i=0;i<16;i++){
      const b={...l.b,x:l.b.x+5*Math.cos(i*Math.PI/8),y:l.b.y+5*Math.sin(i*Math.PI/8)};
      if(b.x<0||b.x>105||b.y<0||b.y>68||own.some(p=>distance(p,b)<3)) continue;
      const next=lane(b);
      if(next.open && next.score>l.score) candidates.push({...next,gain:next.score-l.score});
    }
    return candidates.sort((x,y)=>y.gain-x.gain).slice(0,1);
  }).sort((x,y)=>y.gain-x.gain);
  return {a,lanes,pressure,count,issue,runs,width:span("y"),depth:span("x"),support:local(own),opposition:local(rivals)};
}
