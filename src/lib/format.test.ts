import { test } from "node:test";
import assert from "node:assert/strict";
import { ago } from "./format.ts";

test("ago: segundos, minutos y horas", () => {
  const now = Date.UTC(2026, 9, 8, 12, 0, 0);
  assert.equal(ago(new Date(now - 5_000), now), "hace 5 s");
  assert.equal(ago(new Date(now - 3 * 60_000), now), "hace 3 min");
  assert.equal(ago(new Date(now - 2 * 3_600_000), now), "hace 2 h");
});
