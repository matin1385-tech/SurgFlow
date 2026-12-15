"""Independent hard-constraint validator for OR schedules."""

from __future__ import annotations

from collections import defaultdict

from core.models import (
    ConstraintViolation,
    EquipmentType,
    Scenario,
    ScheduledCase,
    ValidationResult,
)


def compute_peak_icu_usage(
    scenario: Scenario,
    scheduled_cases: list[ScheduledCase],
) -> int:
    """Compute peak concurrent post-op ICU bed occupancy across the scheduling horizon."""
    case_map = {c.id: c for c in scenario.cases}
    icu_window = scenario.resources.icu_stay_window_min
    events: list[tuple[int, int]] = []

    for sc in scheduled_cases:
        case = case_map.get(sc.case_id)
        if case and case.requires_icu:
            # Post-op ICU bed occupied from surgery completion through recovery window
            events.append((sc.end_time_min, 1))
            events.append((sc.end_time_min + icu_window, -1))

    # Process departures (-1) before arrivals (+1) at identical timestamps
    events.sort(key=lambda item: (item[0], item[1]))
    current = 0
    peak = 0
    for _, delta in events:
        current += delta
        if current > peak:
            peak = current
    return peak


def validate_schedule(
    scenario: Scenario,
    scheduled_cases: list[ScheduledCase],
    ignore_locked_overrun_bounds: bool = False,
) -> ValidationResult:
    """Verify all hard constraints on a proposed schedule.

    Checks:
    1. Valid entity references & no duplicate scheduled case IDs.
    2. OR specialty compatibility, open/close bounds, and no-overlap with turnover gap.
    3. Surgeon assignment consistency, shift window, max daily hours, and no-overlap with buffer.
    4. Anesthesiologist shift window, max daily hours, and no-overlap with buffer.
    5. Shared critical equipment cumulative unit capacity.
    6. Downstream post-op ICU bed cumulative capacity.
    7. Emergency arrival & max-wait window compliance.
    """
    violations: list[ConstraintViolation] = []

    or_map = scenario.resources.get_or_map()
    surg_map = scenario.resources.get_surgeon_map()
    anesth_map = scenario.resources.get_anesthesiologist_map()
    equip_cap = scenario.resources.get_equipment_capacity()
    case_map = {c.id: c for c in scenario.cases}

    seen_cases: set[str] = set()
    by_or: dict[str, list[ScheduledCase]] = defaultdict(list)
    by_surgeon: dict[str, list[ScheduledCase]] = defaultdict(list)
    by_anesth: dict[str, list[ScheduledCase]] = defaultdict(list)
    equip_events: dict[EquipmentType, list[tuple[int, int, str]]] = defaultdict(list)
    icu_events: list[tuple[int, int, str]] = []

    for sc in scheduled_cases:
        if sc.case_id in seen_cases:
            violations.append(
                ConstraintViolation(
                    code="DUPLICATE_CASE",
                    message=f"Case {sc.case_id} is scheduled more than once.",
                    case_ids=[sc.case_id],
                )
            )
            continue
        seen_cases.add(sc.case_id)

        case = case_map.get(sc.case_id)
        if case is None:
            violations.append(
                ConstraintViolation(
                    code="UNKNOWN_CASE",
                    message=f"Scheduled case {sc.case_id} does not exist in scenario.",
                    case_ids=[sc.case_id],
                )
            )
            continue

        room = or_map.get(sc.or_id)
        if room is None:
            violations.append(
                ConstraintViolation(
                    code="UNKNOWN_OR",
                    message=f"Case {sc.case_id} assigned to unknown OR {sc.or_id}.",
                    case_ids=[sc.case_id],
                    resource_id=sc.or_id,
                )
            )
            continue

        surgeon = surg_map.get(sc.surgeon_id)
        if surgeon is None or sc.surgeon_id != case.surgeon_id:
            violations.append(
                ConstraintViolation(
                    code="SURGEON_MISMATCH",
                    message=f"Case {sc.case_id} requires surgeon {case.surgeon_id}, got {sc.surgeon_id}.",
                    case_ids=[sc.case_id],
                    resource_id=sc.surgeon_id,
                )
            )
            continue

        anesth = anesth_map.get(sc.anesthesiologist_id)
        if anesth is None:
            violations.append(
                ConstraintViolation(
                    code="UNKNOWN_ANESTHESIOLOGIST",
                    message=f"Case {sc.case_id} assigned to unknown anesthesiologist {sc.anesthesiologist_id}.",
                    case_ids=[sc.case_id],
                    resource_id=sc.anesthesiologist_id,
                )
            )
            continue

        # 1. Specialty compatibility
        if case.specialty not in room.specialties:
            violations.append(
                ConstraintViolation(
                    code="OR_SPECIALTY_MISMATCH",
                    message=f"Case {sc.case_id} ({case.specialty.value}) is incompatible with {room.id}.",
                    case_ids=[sc.case_id],
                    resource_id=room.id,
                )
            )

        # 2. Operating room hours
        if sc.start_time_min < room.open_time_min:
            violations.append(
                ConstraintViolation(
                    code="OR_BEFORE_OPEN",
                    message=f"Case {sc.case_id} starts at {sc.start_time_min} before {room.id} opens ({room.open_time_min}).",
                    case_ids=[sc.case_id],
                    resource_id=room.id,
                )
            )
        if not (ignore_locked_overrun_bounds and sc.is_locked):
            if sc.end_time_min > room.hard_close_time_min:
                violations.append(
                    ConstraintViolation(
                        code="OR_EXCEEDS_HARD_CLOSE",
                        message=f"Case {sc.case_id} ends at {sc.end_time_min} after {room.id} hard close ({room.hard_close_time_min}).",
                        case_ids=[sc.case_id],
                        resource_id=room.id,
                    )
                )

        # 3. Surgeon shift bounds
        if sc.start_time_min < surgeon.shift_start_min:
            violations.append(
                ConstraintViolation(
                    code="SURGEON_SHIFT_START",
                    message=f"Case {sc.case_id} starts before {surgeon.id} shift ({surgeon.shift_start_min}).",
                    case_ids=[sc.case_id],
                    resource_id=surgeon.id,
                )
            )
        if not (ignore_locked_overrun_bounds and sc.is_locked):
            if sc.end_time_min > surgeon.shift_end_min:
                violations.append(
                    ConstraintViolation(
                        code="SURGEON_SHIFT_END",
                        message=f"Case {sc.case_id} ends after {surgeon.id} shift ({surgeon.shift_end_min}).",
                        case_ids=[sc.case_id],
                        resource_id=surgeon.id,
                    )
                )

        # 4. Anesthesiologist shift bounds
        if sc.start_time_min < anesth.shift_start_min:
            violations.append(
                ConstraintViolation(
                    code="ANESTH_SHIFT_START",
                    message=f"Case {sc.case_id} starts before {anesth.id} shift ({anesth.shift_start_min}).",
                    case_ids=[sc.case_id],
                    resource_id=anesth.id,
                )
            )
        if not (ignore_locked_overrun_bounds and sc.is_locked):
            if sc.end_time_min > anesth.shift_end_min:
                violations.append(
                    ConstraintViolation(
                        code="ANESTH_SHIFT_END",
                        message=f"Case {sc.case_id} ends after {anesth.id} shift ({anesth.shift_end_min}).",
                        case_ids=[sc.case_id],
                        resource_id=anesth.id,
                    )
                )

        # 5. Emergency arrival / max-wait bounds
        if case.arrival_time_min is not None and sc.start_time_min < case.arrival_time_min:
            violations.append(
                ConstraintViolation(
                    code="BEFORE_ARRIVAL",
                    message=f"Case {sc.case_id} starts at {sc.start_time_min} before arrival ({case.arrival_time_min}).",
                    case_ids=[sc.case_id],
                )
            )
        if case.arrival_time_min is not None and case.max_wait_min is not None:
            latest = case.arrival_time_min + case.max_wait_min
            if sc.start_time_min > latest:
                violations.append(
                    ConstraintViolation(
                        code="EXCEEDS_MAX_WAIT",
                        message=f"Emergency case {sc.case_id} starts at {sc.start_time_min}, exceeding max wait ({latest}).",
                        case_ids=[sc.case_id],
                    )
                )

        by_or[sc.or_id].append(sc)
        by_surgeon[sc.surgeon_id].append(sc)
        by_anesth[sc.anesthesiologist_id].append(sc)

        for eq in case.required_equipment:
            equip_events[eq].append((sc.start_time_min, 1, sc.case_id))
            equip_events[eq].append((sc.end_time_min, -1, sc.case_id))

        if case.requires_icu:
            icu_window = scenario.resources.icu_stay_window_min
            icu_events.append((sc.end_time_min, 1, sc.case_id))
            icu_events.append((sc.end_time_min + icu_window, -1, sc.case_id))

    # 6. OR no-overlap + mandatory turnover gap
    for or_id, items in by_or.items():
        room = or_map[or_id]
        ordered = sorted(items, key=lambda x: (x.start_time_min, x.end_time_min))
        for prev, curr in zip(ordered, ordered[1:]):
            required_start = prev.end_time_min + room.turnover_time_min
            if curr.start_time_min < required_start:
                violations.append(
                    ConstraintViolation(
                        code="OR_OVERLAP_OR_TURNOVER",
                        message=(
                            f"{or_id}: case {curr.case_id} starts at {curr.start_time_min}, "
                            f"violating turnover after {prev.case_id} (ends {prev.end_time_min} + {room.turnover_time_min}m)."
                        ),
                        case_ids=[prev.case_id, curr.case_id],
                        resource_id=or_id,
                    )
                )

    # 7. Surgeon no-overlap + buffer + max daily minutes
    for surg_id, items in by_surgeon.items():
        surgeon = surg_map[surg_id]
        ordered = sorted(items, key=lambda x: (x.start_time_min, x.end_time_min))
        total_min = sum(x.duration_min for x in ordered)
        locked_only_over = ignore_locked_overrun_bounds and all(x.is_locked for x in ordered)
        if not locked_only_over and total_min > surgeon.max_daily_minutes:
            violations.append(
                ConstraintViolation(
                    code="SURGEON_MAX_DAILY_HOURS",
                    message=f"{surg_id} scheduled for {total_min}m > max {surgeon.max_daily_minutes}m.",
                    case_ids=[x.case_id for x in ordered],
                    resource_id=surg_id,
                )
            )
        for prev, curr in zip(ordered, ordered[1:]):
            if curr.start_time_min < prev.end_time_min + surgeon.buffer_time_min:
                violations.append(
                    ConstraintViolation(
                        code="SURGEON_OVERLAP_OR_BUFFER",
                        message=(
                            f"{surg_id}: case {curr.case_id} starts at {curr.start_time_min}, "
                            f"violating buffer after {prev.case_id} (ends {prev.end_time_min} + {surgeon.buffer_time_min}m)."
                        ),
                        case_ids=[prev.case_id, curr.case_id],
                        resource_id=surg_id,
                    )
                )

    # 8. Anesthesiologist no-overlap + buffer + max daily minutes
    for anesth_id, items in by_anesth.items():
        anesth = anesth_map[anesth_id]
        ordered = sorted(items, key=lambda x: (x.start_time_min, x.end_time_min))
        total_min = sum(x.duration_min for x in ordered)
        locked_only_over = ignore_locked_overrun_bounds and all(x.is_locked for x in ordered)
        if not locked_only_over and total_min > anesth.max_daily_minutes:
            violations.append(
                ConstraintViolation(
                    code="ANESTH_MAX_DAILY_HOURS",
                    message=f"{anesth_id} scheduled for {total_min}m > max {anesth.max_daily_minutes}m.",
                    case_ids=[x.case_id for x in ordered],
                    resource_id=anesth_id,
                )
            )
        for prev, curr in zip(ordered, ordered[1:]):
            if curr.start_time_min < prev.end_time_min + anesth.buffer_time_min:
                violations.append(
                    ConstraintViolation(
                        code="ANESTH_OVERLAP_OR_BUFFER",
                        message=(
                            f"{anesth_id}: case {curr.case_id} starts at {curr.start_time_min}, "
                            f"violating buffer after {prev.case_id} (ends {prev.end_time_min} + {anesth.buffer_time_min}m)."
                        ),
                        case_ids=[prev.case_id, curr.case_id],
                        resource_id=anesth_id,
                    )
                )

    # 9. Shared equipment cumulative capacity
    for eq_type, events in equip_events.items():
        cap = equip_cap.get(eq_type, 0)
        events.sort(key=lambda e: (e[0], e[1]))
        active: set[str] = set()
        for t, delta, cid in events:
            if delta > 0:
                active.add(cid)
                if len(active) > cap:
                    violations.append(
                        ConstraintViolation(
                            code="EQUIPMENT_CAPACITY_EXCEEDED",
                            message=f"Equipment {eq_type.value} demand ({len(active)}) exceeds capacity ({cap}) at t={t}.",
                            case_ids=sorted(active),
                            resource_id=eq_type.value,
                        )
                    )
                    break
            else:
                active.discard(cid)

    # 10. Downstream post-op ICU bed cumulative capacity
    icu_cap = scenario.resources.icu_bed_capacity
    icu_events.sort(key=lambda e: (e[0], e[1]))
    active_icu: set[str] = set()
    for t, delta, cid in icu_events:
        if delta > 0:
            active_icu.add(cid)
            if len(active_icu) > icu_cap:
                violations.append(
                    ConstraintViolation(
                        code="ICU_CAPACITY_EXCEEDED",
                        message=f"Post-op ICU demand ({len(active_icu)}) exceeds capacity ({icu_cap}) at t={t}.",
                        case_ids=sorted(active_icu),
                        resource_id="ICU",
                    )
                )
                break
        else:
            active_icu.discard(cid)

    return ValidationResult(is_valid=len(violations) == 0, violations=violations)
