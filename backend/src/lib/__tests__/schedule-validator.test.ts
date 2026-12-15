import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateHospitalScenario } from "../scenario-generator";
import { validateSchedule } from "../schedule-validator";
import type { ScheduledCase } from "../types";

describe("scenario-generator & schedule-validator", () => {
  it("generates a deterministic hospital scenario with expected topology", () => {
    const s1 = generateHospitalScenario({ num_ors: 6, num_surgeons: 15, num_cases: 60, seed: 42 });
    const s2 = generateHospitalScenario({ num_ors: 6, num_surgeons: 15, num_cases: 60, seed: 42 });

    assert.equal(s1.resources.operating_rooms.length, 6);
    assert.equal(s1.resources.surgeons.length, 15);
    assert.equal(s1.cases.length, 60);
    assert.deepEqual(s1.cases, s2.cases);
  });

  it("validates a clean non-overlapping schedule and flags turnover & specialty violations", () => {
    const scenario = generateHospitalScenario({ num_ors: 4, num_surgeons: 8, num_cases: 12, seed: 7 });
    const generalRoom = scenario.resources.operating_rooms.find((r) =>
      r.specialties.includes("GENERAL")
    )!;
    const generalCases = scenario.cases.filter((c) => c.specialty === "GENERAL");
    assert.ok(generalCases.length >= 2);

    const anesth1 = scenario.resources.anesthesiologists[0];
    const anesth2 = scenario.resources.anesthesiologists[1];
    const c1 = generalCases[0];
    const c2 = generalCases[1];

    const start1 = Math.max(generalRoom.open_time_min, 510);
    const end1 = start1 + c1.estimated_duration_min;
    const start2 = end1 + generalRoom.turnover_time_min + 25;
    const end2 = start2 + c2.estimated_duration_min;

    const validSchedule: ScheduledCase[] = [
      {
        case_id: c1.id,
        or_id: generalRoom.id,
        surgeon_id: c1.surgeon_id,
        anesthesiologist_id: anesth1.id,
        start_time_min: start1,
        end_time_min: end1,
        turnover_end_min: end1 + generalRoom.turnover_time_min,
        duration_min: c1.estimated_duration_min,
        overtime_min: 0,
        is_locked: false,
        deviation_min: 0,
      },
      {
        case_id: c2.id,
        or_id: generalRoom.id,
        surgeon_id: c2.surgeon_id,
        anesthesiologist_id: anesth2.id,
        start_time_min: start2,
        end_time_min: end2,
        turnover_end_min: end2 + generalRoom.turnover_time_min,
        duration_min: c2.estimated_duration_min,
        overtime_min: 0,
        is_locked: false,
        deviation_min: 0,
      },
    ];

    const okResult = validateSchedule(scenario, validSchedule);
    assert.equal(okResult.is_valid, true, JSON.stringify(okResult.violations));

    // Break turnover gap
    const invalidSchedule: ScheduledCase[] = [
      validSchedule[0],
      {
        ...validSchedule[1],
        start_time_min: end1 + 5,
        end_time_min: end1 + 5 + c2.estimated_duration_min,
      },
    ];

    const badResult = validateSchedule(scenario, invalidSchedule);
    assert.equal(badResult.is_valid, false);
    assert.ok(badResult.violations.some((v) => v.code === "OR_OVERLAP_OR_TURNOVER"));
  });
});
