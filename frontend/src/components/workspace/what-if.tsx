import {useEffect,useMemo,useRef,useState} from "react";
import {PitchSvg} from "@/components/pitch/pitch-svg";
import {assess,carrier,distance,snapshot,type Marker} from "@/lib/intelligence";
import type {FrameData,TacticalData,TeamId} from "@/types/tactical";

type Props={data:TacticalData; overrides:Record<number,TeamId>; colors:Record<"A"|"B",string>;
  time:number; select?:number; seek:(t:number)=>void; close:()=>void};

export function WhatIf(props:Props){
  const {data,overrides,time,close,seek}=props;
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    return ()=>d.close();
  },[]);
  const [initial]=useState(()=>data.frames.reduce((best,f,i)=>
    Math.abs(f.timestamp-time)<Math.abs(data.frames[best].timestamp-time)?i:best,0));
  const [index,setIndex]=useState(initial);
  const alerts=useMemo(()=>{
    const hits:{i:number;label:string}[]=[];
    let last=-Infinity;
    data.frames.forEach((f,i)=>{
      if(f.timestamp-last<1.5)return;
      const ps=snapshot(f,overrides);
      const review=assess(ps,carrier(ps)?.id);
      if(review?.issue){
        hits.push({i,label:f.timestamp.toFixed(1)+"s · #"+review.a.id+" "+review.issue});
        last=f.timestamp;
      }
    });
    return hits;
  },[data,overrides]);
  function jump(i:number){
    setIndex(i);
    seek(data.frames[i].timestamp);
  }
  return <dialog ref={dialog} onCancel={close} aria-label="What If" className="m-auto w-[96vw] max-w-7xl rounded-xl border border-line bg-bg p-4 text-fg backdrop:bg-black/80">
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">What If? <span className="text-sm text-accent">{data.frames[index].timestamp.toFixed(2)} s · {data.source==="demo"?"Demo":"Clip"}</span></h2>
      <button onClick={close} className="rounded-lg bg-elevated px-4 py-2">Close</button>
    </header>
    <Study key={index} {...props} frame={data.frames[index]} select={index===initial?props.select:undefined}/>
    <input className="w-full accent-green-400" aria-label="Review frame" type="range" min={0} max={data.frames.length-1} value={index} onChange={e=>jump(+e.target.value)}/>
    <div className="flex items-center gap-2 overflow-auto whitespace-nowrap py-2 text-xs">
      <strong>Clip alerts</strong>
      {alerts.map(h=><button key={h.i} className="rounded bg-elevated p-2 text-amber-300" onClick={()=>jump(h.i)}>{h.label}</button>)}
      {!alerts.length && <span>No alerts with a clear ball proximity signal.</span>}
    </div>
    <p className="text-xs text-muted">Edits reset on frame change or close. Only observed, classified players are included. Off-screen players and ball height are unknown.</p>
  </dialog>;
}

function Study({frame,overrides,colors,select}:Props & {frame:FrameData}){
  const original=useMemo(()=>snapshot(frame,overrides),[frame,overrides]);
  const [ps,set]=useState(original);
  const [chosen,choose]=useState<number|undefined>(select);
  const [zones,toggle]=useState(false);
  const drag=useRef<number|null>(null);
  const focus=ps.find(p=>p.id===chosen && p.team!=="ball")??carrier(ps);
  const r=assess(ps,focus?.id);
  const before=assess(original,focus?.id);
  const run=r?.runs[0];
  const pass=r?.lanes.find(l=>l.open);
  const modified=ps!==original;
  const confidence=frame.calibration_error!==null && frame.calibration_error<=1 && ps.length>=12?"Moderate":"Limited";
  function move(b:Marker){set(old=>old.map(p=>p.id===b.id?b:p));}
  const action="rounded-lg border border-line bg-elevated px-3 py-2 text-sm hover:border-accent";
  return <div className="my-3 grid items-center gap-4 lg:grid-cols-[1fr_320px]">
    <div>
      <PitchSvg className="max-h-[62vh] w-full touch-none select-none"
        onLostPointerCapture={()=>drag.current=null}
        onPointerMove={e=>{
          const p=ps.find(v=>v.id===drag.current);
          const matrix=e.currentTarget.getScreenCTM();
          if(!p||!matrix||!e.currentTarget.hasPointerCapture(e.pointerId))return;
          const q=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
          move({...p,x:Math.min(105,Math.max(0,q.x)),y:Math.min(68,Math.max(0,q.y))});
        }}>
        {zones && Array.from({length:35*23},(_,i)=>{
          const x=i%35*3,y=Math.floor(i/35)*68/23;
          const q={x:x+1.5,y:y+1.5};
          const nearest=(t:string)=>Math.min(...ps.filter(p=>p.team===t).map(p=>distance(p,q)));
          const a=nearest("A"),b=nearest("B");
          return Math.min(a,b)<12 && Math.abs(a-b)>1 && <rect key={i} x={x} y={y} width={3} height={68/23} fill={colors[a<b?"A":"B"]} opacity={0.28}/>;
        })}
        {r && <circle cx={r.a.x} cy={r.a.y} r={12} fill="#ffffff0a" stroke="white" strokeDasharray="1 1" strokeWidth={0.2}/>}
        {r?.lanes.map(l=><line key={l.b.id} x1={r.a.x} y1={r.a.y} x2={l.b.x} y2={l.b.y} stroke={l.open?"#86efac":"#fb7185"} strokeDasharray={l.open?undefined:"1 1"} strokeWidth={0.4}/>)}
        {modified && original.map(p=><circle key={p.id} cx={p.x} cy={p.y} r={1.6} fill="none" stroke="white" opacity={0.55} strokeWidth={0.3}/>)}
        {run && <circle cx={run.b.x} cy={run.b.y} r={2} fill="none" stroke="#fde047" strokeWidth={0.4} strokeDasharray=".6 .4"/>}
        {ps.map(p=><g key={p.id} className="cursor-grab" transform={"translate("+p.x+" "+p.y+")"}
          onPointerDown={e=>{
            if(!e.isPrimary)return;
            e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId);
            drag.current=p.id;
            choose(p.team==="ball"?undefined:p.id);
          }}>
          <circle r={p.team==="ball"?0.95:1.75} fill={p.team==="ball"?"white":colors[p.team]} stroke={p===focus?"#fde047":"#0b1120"} strokeWidth={p===focus?0.55:0.25}/>
          {p.team!=="ball" && <text y={0.55} fontSize={1.55} textAnchor="middle" fill="white" stroke="black" strokeWidth={0.25} paintOrder="stroke">{p.id}</text>}
        </g>)}
      </PitchSvg>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <button className={action} aria-pressed={zones} onClick={()=>toggle(!zones)}>Nearest-player zones {zones?"on":"off"}</button>
        <span className="text-green-300">Solid · open</span><span className="text-rose-300">Dashed · risky</span>
        {modified && <span>White rings · original</span>}
      </div>
    </div>
    <aside className="space-y-3 rounded-xl bg-panel p-4 text-sm">
      <div className="flex items-center justify-between"><strong>{modified?"Hypothetical":"Recorded frame"}</strong>
        <button className={action} onClick={()=>{set(original);choose(undefined);}}>Reset</button></div>
      <p className="text-muted">Select a passer or drag any marker. Drag the ball to reassess its nearest player.</p>
      {!ps.length ? <p>No usable positions. Try another frame with better calibration.</p> : !focus ? <p>Select a player to explore passing options.</p> : !r||!before ? <p>Need two visible players per team.</p> : <>
        <strong>Team {r.a.team} · #{r.a.id} {chosen===r.a.id?"(selected)":"(near ball)"}</strong>
        <p className="text-amber-300">{r.issue || "No immediate flag"}</p>
        <table className="w-full text-right text-xs tabular-nums">
          <thead><tr><th/><th>Original</th><th>Now</th></tr></thead>
          <tbody>{[
            ["Nearest rival",before.pressure.toFixed(1)+" m",r.pressure.toFixed(1)+" m"],
            ["Open passes",before.count,r.count],
            ["Within 12 m",before.support+"v"+before.opposition,r.support+"v"+r.opposition],
            ["Visible width",before.width.toFixed(1)+" m",r.width.toFixed(1)+" m"],
            ["Visible depth",before.depth.toFixed(1)+" m",r.depth.toFixed(1)+" m"]
          ].map(row=><tr key={row[0]} className="border-t border-line"><td className="py-1 text-left text-muted">{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td></tr>)}</tbody></table>
        {pass && <p className="text-green-300">Try #{pass.b.id} · {pass.metres.toFixed(1)} m pass with {pass.space.toFixed(1)} m to the nearest rival at reception.</p>}
        {run && <button className={action+" text-yellow-200"} onClick={()=>move(run.b)}>Move #{run.b.id} 5 m to the yellow ring to open a lane</button>}
        <details><summary className="cursor-pointer">Ranked passes</summary>
          {r.lanes.map(l=><p key={l.b.id}>#{l.b.id} · {l.metres.toFixed(1)} m · {l.open?"Open":"Risky"} · {l.score}/100</p>)}
          <p>Scores weight lane clearance (45%), receiver space (35%) and short distance (20%). Open passes require 1.5 m clearance, 3 m receiver space and 2 m length.</p>
        </details>
      </>}
      <p className="text-xs text-muted">{confidence} confidence · Static estimates from visible positions only. Assumes a ground pass.</p>
    </aside>
  </div>;
}
