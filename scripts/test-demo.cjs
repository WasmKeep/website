// The timing model of the "kill a server" drawing: node scripts/test-demo.cjs
"use strict";
const assert = require("node:assert");
const { waitAt } = require("../static/demo.js");

assert.deepEqual(waitAt(0), { phase: "lease", bars: [0, 0, 0], back: 0 });
assert.equal(waitAt(9.9).phase, "lease");
assert.equal(waitAt(10).phase, "certain");
// Nothing is taken over before the lease and the 5 s are over.
assert.deepEqual([waitAt(14.9).phase, waitAt(14.9).back], ["certain", 0]);
assert.equal(waitAt(15).phase, "restore");
assert.deepEqual([17, 19, 21].map((t) => waitAt(t).back), [1, 2, 3]);
assert.deepEqual(waitAt(60), { phase: "done", bars: [1, 1, 1], back: 3 });
console.log("demo timing model: passed");
