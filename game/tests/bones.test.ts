/**
 * Every animation, bone by bone, on the real Blender bodies: Arjun with every animation the model studio offers, the
 * other bodies with the everyday moves. What is measured and the limits: see boneHarness.ts.
 */
import { afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import { ANIMS } from "../src/studio/anims";
import { CORE, arjun, jerkStats, others, setupBodies, suite } from "./boneHarness";

setupBodies();
suite(arjun, ANIMS);
for (const o of others) suite(o, ANIMS.filter((a) => CORE.has(a.id)));

afterAll(() => {
  if (!process.env.BONE_STATS) return;
  const rows = [...jerkStats].sort((a, b) => b[1].v - a[1].v);
  writeFileSync(process.env.BONE_STATS, rows.map(([k, v]) => `${k}\t${v.v.toFixed(1)}\t${v.bone}\t${v.t.toFixed(2)}`).join("\n"));
});
