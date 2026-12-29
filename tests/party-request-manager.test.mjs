import assert from "node:assert/strict";
import test from "node:test";
import logic from "../plugins/party-request-manager/logic.js";

test("keeps concurrent rows without retaining applicant identifiers or inferring masked fields", () => {
  const rows = logic.snapshot([
    { characterId: "1311674501514855686", postId: 1, name: null, class: "chanter", level: 45 },
    { characterId: "1311674501514855687", postId: 1, name: null, class: "chanter", level: 45 },
    { name: "Guest", class: "future-class", level: 0, combatPower: -1 },
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { name: null, class: "chanter", level: 45, combatPower: null, deadline: null });
  assert.deepEqual(rows[2], { name: "Guest", class: null, level: null, combatPower: null, deadline: null });
});

test("class and role filters combine, with unknown CP last in both sort directions", () => {
  const rows = logic.snapshot([
    { name: "A", class: "templar", combatPower: 100 },
    { name: "B", class: "chanter", combatPower: 250 },
    { name: "C", class: "chanter" },
    { name: "D", class: "cleric", combatPower: 50 },
  ]);
  const names = (job, role, sort) => logic.visibleRows(rows, job, role, sort).map(({ name }) => name);
  assert.deepEqual(names("", "support", "desc"), ["B", "D", "C"]);
  assert.deepEqual(names("", "support", "asc"), ["D", "B", "C"]);
  assert.deepEqual(names("chanter", "support", ""), ["B", "C"]);
  assert.deepEqual(names("templar", "support", ""), []);
  assert.deepEqual(names("", "", ""), ["A", "B", "C", "D"]);
});

test("remaining time uses the SDK deadline, rounds up, and never becomes negative", () => {
  const deadline = 1798569540000;
  const [applicant, unknown] = logic.snapshot([{ deadline }, {}]);
  assert.equal(logic.remainingTime(applicant.deadline, deadline - 24_320), "25s left");
  assert.equal(logic.remainingTime(applicant.deadline, deadline - 1), "1s left");
  assert.equal(logic.remainingTime(applicant.deadline, deadline), "0s left");
  assert.equal(logic.remainingTime(applicant.deadline, deadline + 100), "0s left");
  assert.equal(logic.remainingTime(unknown.deadline, deadline), "Time unavailable");
});
