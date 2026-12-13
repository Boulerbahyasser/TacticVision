import {expect,it} from "vitest";
import {assess,carrier,snapshot} from "../intelligence";
import {frame,player} from "./fixtures";

const f=frame(0,25,[player(1,10,20),player(2,30,20),player(3,20,20,{team:"B"}),player(4,40,40,{team:"B"})]);
const ps=snapshot(f,{});
it("detects an intercepted lane and finds a support run without editing observations",()=>{
  const r=assess(ps,1)!;
  expect(r.count).toBe(0);
  const target=r.runs[0].b;
  expect(assess(ps.map(p=>p.id===target.id?target:p),1)?.count).toBe(1);
  expect(ps[1].y).toBe(20);
});
it("ignores opponents beyond the receiver",()=>{
  expect(assess(ps.map(p=>p.id===3?{...p,x:35}:p),1)?.count).toBe(1);
});
it("abstains on ambiguous possession or inadequate coverage",()=>{
  const ball={id:-1,x:10,y:20,team:"ball" as const};
  expect(carrier(ps)).toBeUndefined();
  expect(carrier([...ps,ball])?.id).toBe(1);
  expect(carrier([...ps,ball,{...ps[2],x:11}])).toBeUndefined();
  expect(snapshot({...f,calibration_valid:false},{})).toEqual([]);
  expect(assess(snapshot(f,{3:"A"}),1)).toBeUndefined();
});
