import { describe, expect, it } from "vitest";
import { mergeMembership, mergeOperation, mergeOperations, missingOperations, type ReplicatedOperation } from "../../src/storage/tier2";

const set = (opId:string, deviceId:string, counter:number, field:string, value:unknown):ReplicatedOperation => ({opId,portfolioId:"group",entityId:"work",kind:"set",field,value,clock:{counter,deviceId}});

describe("Tier 2 replication rules", () => {
  it("merges independent edits and chooses the same field winner regardless of arrival order", () => {
    const operations=[set("a","device-a",2,"title","New title"),set("b","device-b",2,"description","A field recording")];
    const forward=mergeOperations(operations).get("work"); const reverse=mergeOperations([...operations].reverse()).get("work");
    expect(forward).toEqual(reverse); expect(forward?.fields).toEqual({title:"New title",description:"A field recording"});
    const conflict=mergeOperations([set("a","device-a",4,"title","A"),set("b","device-b",4,"title","B")]).get("work");
    expect(conflict?.fields.title).toBe("B"); expect(conflict?.conflicts?.title).toEqual(["A"]);
  });
  it("keeps deletions permanent when a stale peer reconnects", () => {
    const deleted=mergeOperation({id:"work",fields:{title:"Old"},clocks:{title:{counter:1,deviceId:"a"}}},{opId:"del",portfolioId:"group",entityId:"work",kind:"delete",clock:{counter:3,deviceId:"a"}});
    expect(mergeOperation(deleted,set("late","z",99,"title","resurrect"))).toMatchObject({deleted:true,fields:{}});
  });
  it("exchanges only missing journal entries and converges a 30 member operation set", () => {
    const ops=Array.from({length:30},(_,i)=>set(`op-${String(i).padStart(2,"0")}`,`member-${i}`,i+1,`field-${i}`,`value-${i}`));
    const complete=mergeOperations(ops); const partial=new Set(ops.slice(0,12).map(x=>x.opId));
    expect(missingOperations(partial,ops)).toHaveLength(18);
    expect(mergeOperations([...ops.slice(0,12),...missingOperations(partial,ops)]).get("work")).toEqual(complete.get("work"));
  });
  it("applies monotonic membership revisions and carries revocations forward", () => {
    const first=mergeMembership(undefined,{revision:1,ownerDeviceId:"owner",members:["owner","peer"],revoked:[],signature:"opaque"});
    const next=mergeMembership(first,{revision:2,ownerDeviceId:"owner",members:["owner","peer","new"],revoked:["peer"],signature:"opaque-2"});
    expect(next.members).toEqual(["new","owner"]); expect(mergeMembership(next,first)).toEqual(next);
  });
  it("rejects prototype-polluting replicated field names", () => {
    expect(() => mergeOperation(undefined, set("bad-1", "device-a", 1, "__proto__", { polluted: true }))).toThrow(/Invalid replicated field/);
    expect(() => mergeOperation(undefined, set("bad-2", "device-a", 1, "constructor", "bad"))).toThrow(/Invalid replicated field/);
    expect(() => mergeOperation(undefined, set("bad-3", "device-a", 1, "prototype", "bad"))).toThrow(/Invalid replicated field/);
  });
});
