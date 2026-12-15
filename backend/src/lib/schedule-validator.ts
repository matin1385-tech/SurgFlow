import type {
  ConstraintViolation,
  EquipmentType,
  Scenario,
  ScheduledCase,
  ValidationResult,
} from "@/lib/types";

/**
 * Synchronous O(N log N) hard-constraint validator for manual drag-and-drop Gantt overrides.
 * Mirrors worker-core/core/validator.py exactly.
 */
export function validateSchedule(
  scenario: Scenario,
  scheduledCases: ScheduledCase[]
): ValidationResult {
  const violations: ConstraintViolation[] = [];

  const orMap = new Map(scenario.resources.operating_rooms.map((r) => [r.id, r]));
  const surgMap = new Map(scenario.resources.surgeons.map((s) => [s.id, s]));
  const anesthMap = new Map(scenario.resources.anesthesiologists.map((a) => [a.id, a]));
  const equipCap = new Map(
    scenario.resources.equipment_pools.map((p) => [p.equipment_type, p.total_units])
  );
  const caseMap = new Map(scenario.cases.map((c) => [c.id, c]));

  const seenCases = new Set<string>();
  const byOr = new Map<string, ScheduledCase[]>();
  const bySurgeon = new Map<string, ScheduledCase[]>();
  const byAnesth = new Map<string, ScheduledCase[]>();
  const equipEvents = new Map<EquipmentType, Array<[number, number, string]>>();
  const icuEvents: Array<[number, number, string]> = [];

  for (const sc of scheduledCases) {
    if (seenCases.has(sc.case_id)) {
      violations.push({
        code: "DUPLICATE_CASE",
        severity: "HARD",
        message: `Case ${sc.case_id} is scheduled more than once.`,
        case_ids: [sc.case_id],
      });
      continue;
    }
    seenCases.add(sc.case_id);

    const surgicalCase = caseMap.get(sc.case_id);
    if (!surgicalCase) {
      violations.push({
        code: "UNKNOWN_CASE",
        severity: "HARD",
        message: `Case ${sc.case_id} does not exist in scenario.`,
        case_ids: [sc.case_id],
      });
      continue;
    }

    const room = orMap.get(sc.or_id);
    if (!room) {
      violations.push({
        code: "UNKNOWN_OR",
        severity: "HARD",
        message: `Case ${sc.case_id} assigned to unknown OR ${sc.or_id}.`,
        case_ids: [sc.case_id],
        resource_id: sc.or_id,
      });
      continue;
    }

    const surgeon = surgMap.get(sc.surgeon_id);
    if (!surgeon || sc.surgeon_id !== surgicalCase.surgeon_id) {
      violations.push({
        code: "SURGEON_MISMATCH",
        severity: "HARD",
        message: `Case ${sc.case_id} requires surgeon ${surgicalCase.surgeon_id}, got ${sc.surgeon_id}.`,
        case_ids: [sc.case_id],
        resource_id: sc.surgeon_id,
      });
      continue;
    }

    const anesth = anesthMap.get(sc.anesthesiologist_id);
    if (!anesth) {
      violations.push({
        code: "UNKNOWN_ANESTHESIOLOGIST",
        severity: "HARD",
        message: `Case ${sc.case_id} assigned to unknown anesthesiologist ${sc.anesthesiologist_id}.`,
        case_ids: [sc.case_id],
        resource_id: sc.anesthesiologist_id,
      });
      continue;
    }

    // 1. Specialty compatibility
    if (!room.specialties.includes(surgicalCase.specialty)) {
      violations.push({
        code: "OR_SPECIALTY_MISMATCH",
        severity: "HARD",
        message: `${sc.case_id} (${surgicalCase.specialty}) is incompatible with ${room.id} (${room.specialties.join(", ")}).`,
        case_ids: [sc.case_id],
        resource_id: room.id,
      });
    }

    // 2. Operating room hours
    const hardClose = room.close_time_min + room.max_overtime_min;
    if (sc.start_time_min < room.open_time_min) {
      violations.push({
        code: "OR_BEFORE_OPEN",
        severity: "HARD",
        message: `${sc.case_id} starts before ${room.id} opens.`,
        case_ids: [sc.case_id],
        resource_id: room.id,
      });
    }
    if (sc.end_time_min > hardClose) {
      violations.push({
        code: "OR_EXCEEDS_HARD_CLOSE",
        severity: "HARD",
        message: `${sc.case_id} exceeds ${room.id} maximum overtime ceiling.`,
        case_ids: [sc.case_id],
        resource_id: room.id,
      });
    }

    // 3. Surgeon shift bounds
    if (sc.start_time_min < surgeon.shift_start_min || sc.end_time_min > surgeon.shift_end_min) {
      violations.push({
        code: "SURGEON_SHIFT_VIOLATION",
        severity: "HARD",
        message: `${sc.case_id} falls outside ${surgeon.name}'s shift window.`,
        case_ids: [sc.case_id],
        resource_id: surgeon.id,
      });
    }

    // 4. Anesthesiologist shift bounds
    if (sc.start_time_min < anesth.shift_start_min || sc.end_time_min > anesth.shift_end_min) {
      violations.push({
        code: "ANESTH_SHIFT_VIOLATION",
        severity: "HARD",
        message: `${sc.case_id} falls outside ${anesth.name}'s shift window.`,
        case_ids: [sc.case_id],
        resource_id: anesth.id,
      });
    }

    // 5. Emergency arrival / max wait
    if (surgicalCase.arrival_time_min != null && sc.start_time_min < surgicalCase.arrival_time_min) {
      violations.push({
        code: "BEFORE_ARRIVAL",
        severity: "HARD",
        message: `${sc.case_id} starts before patient arrival time.`,
        case_ids: [sc.case_id],
      });
    }
    if (
      surgicalCase.arrival_time_min != null &&
      surgicalCase.max_wait_min != null &&
      sc.start_time_min > surgicalCase.arrival_time_min + surgicalCase.max_wait_min
    ) {
      violations.push({
        code: "EXCEEDS_MAX_WAIT",
        severity: "HARD",
        message: `Emergency ${sc.case_id} exceeds maximum wait time (${surgicalCase.max_wait_min}m).`,
        case_ids: [sc.case_id],
      });
    }

    const orList = byOr.get(sc.or_id) ?? [];
    orList.push(sc);
    byOr.set(sc.or_id, orList);

    const sList = bySurgeon.get(sc.surgeon_id) ?? [];
    sList.push(sc);
    bySurgeon.set(sc.surgeon_id, sList);

    const aList = byAnesth.get(sc.anesthesiologist_id) ?? [];
    aList.push(sc);
    byAnesth.set(sc.anesthesiologist_id, aList);

    for (const eq of surgicalCase.required_equipment) {
      const ev = equipEvents.get(eq) ?? [];
      ev.push([sc.start_time_min, 1, sc.case_id]);
      ev.push([sc.end_time_min, -1, sc.case_id]);
      equipEvents.set(eq, ev);
    }

    if (surgicalCase.requires_icu) {
      icuEvents.push([sc.end_time_min, 1, sc.case_id]);
      icuEvents.push([sc.end_time_min + scenario.resources.icu_stay_window_min, -1, sc.case_id]);
    }
  }

  // 6. OR no-overlap + turnover gap
  for (const [orId, items] of byOr.entries()) {
    const room = orMap.get(orId)!;
    const ordered = [...items].sort((a, b) => a.start_time_min - b.start_time_min || a.end_time_min - b.end_time_min);
    for (let i = 0; i < ordered.length - 1; i++) {
      const prev = ordered[i];
      const curr = ordered[i + 1];
      if (curr.start_time_min < prev.end_time_min + room.turnover_time_min) {
        violations.push({
          code: "OR_OVERLAP_OR_TURNOVER",
          severity: "HARD",
          message: `${orId}: ${curr.case_id} overlaps or violates ${room.turnover_time_min}m turnover after ${prev.case_id}.`,
          case_ids: [prev.case_id, curr.case_id],
          resource_id: orId,
        });
      }
    }
  }

  // 7. Surgeon no-overlap + buffer + daily max
  for (const [surgId, items] of bySurgeon.entries()) {
    const surg = surgMap.get(surgId)!;
    const ordered = [...items].sort((a, b) => a.start_time_min - b.start_time_min || a.end_time_min - b.end_time_min);
    const totalDur = ordered.reduce((acc, item) => acc + item.duration_min, 0);
    if (totalDur > surg.max_daily_minutes) {
      violations.push({
        code: "SURGEON_MAX_DAILY_HOURS",
        severity: "HARD",
        message: `${surg.name} scheduled for ${totalDur}m > max ${surg.max_daily_minutes}m.`,
        case_ids: ordered.map((x) => x.case_id),
        resource_id: surgId,
      });
    }
    for (let i = 0; i < ordered.length - 1; i++) {
      const prev = ordered[i];
      const curr = ordered[i + 1];
      if (curr.start_time_min < prev.end_time_min + surg.buffer_time_min) {
        violations.push({
          code: "SURGEON_OVERLAP_OR_BUFFER",
          severity: "HARD",
          message: `${surg.name} overlap/buffer conflict between ${prev.case_id} and ${curr.case_id}.`,
          case_ids: [prev.case_id, curr.case_id],
          resource_id: surgId,
        });
      }
    }
  }

  // 8. Anesthesiologist no-overlap + buffer + daily max
  for (const [anesthId, items] of byAnesth.entries()) {
    const anesth = anesthMap.get(anesthId)!;
    const ordered = [...items].sort((a, b) => a.start_time_min - b.start_time_min || a.end_time_min - b.end_time_min);
    const totalDur = ordered.reduce((acc, item) => acc + item.duration_min, 0);
    if (totalDur > anesth.max_daily_minutes) {
      violations.push({
        code: "ANESTH_MAX_DAILY_HOURS",
        severity: "HARD",
        message: `${anesth.name} scheduled for ${totalDur}m > max ${anesth.max_daily_minutes}m.`,
        case_ids: ordered.map((x) => x.case_id),
        resource_id: anesthId,
      });
    }
    for (let i = 0; i < ordered.length - 1; i++) {
      const prev = ordered[i];
      const curr = ordered[i + 1];
      if (curr.start_time_min < prev.end_time_min + anesth.buffer_time_min) {
        violations.push({
          code: "ANESTH_OVERLAP_OR_BUFFER",
          severity: "HARD",
          message: `${anesth.name} overlap/buffer conflict between ${prev.case_id} and ${curr.case_id}.`,
          case_ids: [prev.case_id, curr.case_id],
          resource_id: anesthId,
        });
      }
    }
  }

  // 9. Shared equipment capacity
  for (const [eqType, events] of equipEvents.entries()) {
    const cap = equipCap.get(eqType) ?? 0;
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const active = new Set<string>();
    for (const [t, delta, cid] of events) {
      if (delta > 0) {
        active.add(cid);
        if (active.size > cap) {
          violations.push({
            code: "EQUIPMENT_CAPACITY_EXCEEDED",
            severity: "HARD",
            message: `${eqType} demand (${active.size}) exceeds available units (${cap}) at t=${t}.`,
            case_ids: Array.from(active).sort(),
            resource_id: eqType,
          });
          break;
        }
      } else {
        active.delete(cid);
      }
    }
  }

  // 10. Post-op ICU cumulative capacity
  icuEvents.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const activeIcu = new Set<string>();
  const icuCap = scenario.resources.icu_bed_capacity;
  for (const [t, delta, cid] of icuEvents) {
    if (delta > 0) {
      activeIcu.add(cid);
      if (activeIcu.size > icuCap) {
        violations.push({
          code: "ICU_CAPACITY_EXCEEDED",
          severity: "HARD",
          message: `Post-op ICU bed demand (${activeIcu.size}) exceeds capacity (${icuCap}) at t=${t}.`,
          case_ids: Array.from(activeIcu).sort(),
          resource_id: "ICU",
        });
        break;
      }
    } else {
      activeIcu.delete(cid);
    }
  }

  return {
    is_valid: violations.length === 0,
    violations,
  };
}
