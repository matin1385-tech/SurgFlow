import { useMemo, useRef, useState } from "react";
import { AlertOctagon, Lock, RotateCcw, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import {
  formatMinutes,
  type ConstraintViolation,
  type EquipmentType,
  type Scenario,
  type ScheduledCase,
  type Specialty,
} from "../types";

const TIMELINE_START = 420; // 07:00
const TIMELINE_END = 1230; // 20:30
const TIMELINE_SPAN = TIMELINE_END - TIMELINE_START;
const HOUR_TICKS = [420, 480, 540, 600, 660, 720, 780, 840, 900, 960, 1020, 1080, 1140, 1200];

const SPECIALTY_STYLES: Record<Specialty, string> = {
  GENERAL: "bg-sky-600/90 border-sky-400/70 hover:bg-sky-500/90",
  CARDIAC: "bg-rose-600/90 border-rose-400/70 hover:bg-rose-500/90",
  ORTHOPEDIC: "bg-amber-600/90 border-amber-400/70 hover:bg-amber-500/90",
  NEURO: "bg-violet-600/90 border-violet-400/70 hover:bg-violet-500/90",
};

const EQUIPMENT_SHORT: Record<EquipmentType, string> = {
  C_ARM: "C-ARM",
  LAPAROSCOPY_TOWER: "LAP",
  DA_VINCI_ROBOT: "ROBOT",
};

interface GanttChartProps {
  scenario: Scenario | null;
  scheduledCases: ScheduledCase[];
  violations: ConstraintViolation[];
  movedCaseIds: Set<string>;
  addedCaseIds: Set<string>;
  hasManualEdits: boolean;
  isValidating: boolean;
  onManualMove: (caseId: string, newOrId: string, newStartMin: number) => void;
  onRevertManualEdits: () => void;
  onSelectCase?: (sc: ScheduledCase) => void;
  selectedCaseId?: string | null;
}

export function GanttChart({
  scenario,
  scheduledCases,
  violations,
  movedCaseIds,
  addedCaseIds,
  hasManualEdits,
  isValidating,
  onManualMove,
  onRevertManualEdits,
  onSelectCase,
  selectedCaseId,
}: GanttChartProps) {
  const [draggingCaseId, setDraggingCaseId] = useState<string | null>(null);
  const [dragHoverOrId, setDragHoverOrId] = useState<string | null>(null);
  const dragOffsetRatioRef = useRef<number>(0);

  const violatingCaseIds = useMemo(() => {
    const ids = new Set<string>();
    for (const v of violations) {
      for (const cid of v.case_ids) ids.add(cid);
    }
    return ids;
  }, [violations]);

  const caseMap = useMemo(
    () => new Map(scenario?.cases.map((c) => [c.id, c]) ?? []),
    [scenario]
  );

  const surgeonMap = useMemo(
    () => new Map(scenario?.resources.surgeons.map((s) => [s.id, s]) ?? []),
    [scenario]
  );

  if (!scenario) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-sm text-slate-400">
        Generate a hospital scenario and run CP-SAT Optimization to populate the OR Gantt timeline.
      </div>
    );
  }

  const rooms = scenario.resources.operating_rooms;
  const toPct = (min: number) =>
    Math.max(0, Math.min(100, ((min - TIMELINE_START) / TIMELINE_SPAN) * 100));

  const handleDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    sc: ScheduledCase
  ) => {
    if (sc.is_locked) {
      e.preventDefault();
      return;
    }
    setDraggingCaseId(sc.case_id);
    const rect = e.currentTarget.getBoundingClientRect();
    dragOffsetRatioRef.current =
      rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0;
    e.dataTransfer.setData("text/plain", sc.case_id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleRowDrop = (
    e: React.DragEvent<HTMLDivElement>,
    targetOrId: string
  ) => {
    e.preventDefault();
    const caseId = e.dataTransfer.getData("text/plain") || draggingCaseId;
    setDraggingCaseId(null);
    setDragHoverOrId(null);
    if (!caseId) return;

    const sc = scheduledCases.find((item) => item.case_id === caseId);
    if (!sc || sc.is_locked) return;

    const trackRect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(trackRect.width, e.clientX - trackRect.left));
    const pointerMin = TIMELINE_START + (relX / trackRect.width) * TIMELINE_SPAN;
    const rawStart = pointerMin - dragOffsetRatioRef.current * sc.duration_min;
    const snappedStart = Math.max(
      TIMELINE_START,
      Math.min(TIMELINE_END - sc.duration_min, Math.round(rawStart / 5) * 5)
    );

    onManualMove(caseId, targetOrId, snappedStart);
  };

  const stdCloseMin = rooms[0]?.close_time_min ?? 1050;
  const stdClosePct = toPct(stdCloseMin);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/80 shadow-lg">
      {/* Header & Validation Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Interactive Operating Room Gantt Schedule
          </h2>
          <p className="text-xs text-slate-400">
            Drag any unlocked surgery horizontally or across ORs to test manual overrides (5-min snap, instant constraint check).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Specialty Legend */}
          <div className="hidden items-center gap-2 text-[11px] text-slate-300 xl:flex">
            {(["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"] as Specialty[]).map((spec) => (
              <span key={spec} className="flex items-center gap-1">
                <span className={`h-2.5 w-2.5 rounded-sm ${SPECIALTY_STYLES[spec].split(" ")[0]}`} />
                {spec}
              </span>
            ))}
          </div>

          {isValidating ? (
            <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-sky-300">
              Validating...
            </span>
          ) : violations.length > 0 ? (
            <span className="flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-950/70 px-2.5 py-1 text-xs font-medium text-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              {violations.length} Hard Violation{violations.length > 1 ? "s" : ""}
            </span>
          ) : scheduledCases.length > 0 ? (
            <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-950/50 px-2.5 py-1 text-xs font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zero Violations
            </span>
          ) : null}

          {hasManualEdits && (
            <button
              type="button"
              onClick={onRevertManualEdits}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Revert Edits
            </button>
          )}
        </div>
      </div>

      {/* Hard Constraint Violation Alert Banner */}
      {violations.length > 0 && (
        <div className="border-b border-rose-500/30 bg-rose-950/40 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
            <AlertOctagon className="h-4 w-4 shrink-0" />
            Hard Constraint Violations Detected (Manual Override)
          </div>
          <ul className="mt-1.5 space-y-1 text-xs text-rose-200/90">
            {violations.slice(0, 5).map((v, idx) => (
              <li key={`${v.code}-${idx}`} className="font-mono text-[11px]">
                [{v.code}] {v.message}
              </li>
            ))}
            {violations.length > 5 && (
              <li className="text-[11px] text-rose-300">
                + {violations.length - 5} more violations
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Gantt Grid */}
      <div className="overflow-x-auto p-4">
        <div className="min-w-[920px]">
          {/* Time Axis */}
          <div className="mb-2 flex">
            <div className="w-40 shrink-0 pr-3 text-xs font-medium text-slate-400">
              Operating Room
            </div>
            <div className="relative h-6 flex-1 border-b border-slate-800">
              {HOUR_TICKS.map((tick) => (
                <div
                  key={tick}
                  style={{ left: `${toPct(tick)}%` }}
                  className="absolute top-0 -translate-x-1/2 font-mono text-[10px] text-slate-400"
                >
                  {formatMinutes(tick)}
                </div>
              ))}
            </div>
          </div>

          {/* Room Rows */}
          <div className="space-y-2.5">
            {rooms.map((room) => {
              const roomCases = scheduledCases.filter((sc) => sc.or_id === room.id);
              const isDropTarget = dragHoverOrId === room.id;

              return (
                <div key={room.id} className="flex items-stretch">
                  {/* Y-axis label */}
                  <div className="flex w-40 shrink-0 flex-col justify-center pr-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-slate-100">
                        {room.id}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        +{room.turnover_time_min}m clean
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {room.specialties.map((s) => (
                        <span
                          key={s}
                          className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-medium text-slate-300"
                        >
                          {s.slice(0, 4)}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Timeline Track */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverOrId(room.id);
                    }}
                    onDragLeave={() => setDragHoverOrId(null)}
                    onDrop={(e) => handleRowDrop(e, room.id)}
                    className={`relative h-20 flex-1 overflow-hidden rounded-lg border transition ${
                      isDropTarget
                        ? "border-sky-400 bg-sky-950/30"
                        : "border-slate-800 bg-slate-950/70"
                    }`}
                  >
                    {/* Vertical hour gridlines */}
                    {HOUR_TICKS.map((tick) => (
                      <div
                        key={tick}
                        style={{ left: `${toPct(tick)}%` }}
                        className="pointer-events-none absolute inset-y-0 border-l border-slate-800/70"
                      />
                    ))}

                    {/* Overtime shading past standard close (17:30) */}
                    <div
                      style={{
                        left: `${stdClosePct}%`,
                        width: `${100 - stdClosePct}%`,
                      }}
                      className="pointer-events-none absolute inset-y-0 border-l border-dashed border-amber-500/60 bg-amber-950/15"
                    />

                    {/* Scheduled Case Blocks + Turnover Gaps */}
                    {roomCases.map((sc) => {
                      const caseMeta = caseMap.get(sc.case_id);
                      const surgeon = surgeonMap.get(sc.surgeon_id);
                      const leftPct = toPct(sc.start_time_min);
                      const widthPct = (sc.duration_min / TIMELINE_SPAN) * 100;
                      const turnoverWidthPct =
                        (room.turnover_time_min / TIMELINE_SPAN) * 100;

                      const isViolating = violatingCaseIds.has(sc.case_id);
                      const isEmergency = caseMeta?.priority === 5 || sc.case_id.startsWith("EMERG");
                      const isMoved = movedCaseIds.has(sc.case_id);
                      const isAdded = addedCaseIds.has(sc.case_id);
                      const isSelected = selectedCaseId === sc.case_id;

                      const baseColor = isEmergency
                        ? "bg-red-600 border-red-300"
                        : caseMeta
                          ? SPECIALTY_STYLES[caseMeta.specialty]
                          : "bg-slate-700 border-slate-500";

                      return (
                        <div key={sc.case_id}>
                          {/* Turnover cleaning block */}
                          <div
                            style={{
                              left: `${leftPct + widthPct}%`,
                              width: `${turnoverWidthPct}%`,
                            }}
                            title={`Turnover / Sterilization (${room.turnover_time_min}m)`}
                            className="turnover-stripes pointer-events-none absolute inset-y-2 rounded-r border border-l-0 border-slate-700/60"
                          />

                          {/* Surgery block */}
                          <div
                            draggable={!sc.is_locked}
                            onDragStart={(e) => handleDragStart(e, sc)}
                            onClick={() => onSelectCase?.(sc)}
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(widthPct, 2.2)}%`,
                            }}
                            title={`${sc.case_id} | ${caseMeta?.procedure_name ?? "Emergency"} | ${surgeon?.name ?? sc.surgeon_id} | ${formatMinutes(sc.start_time_min)}–${formatMinutes(sc.end_time_min)} (${sc.duration_min}m)`}
                            className={`absolute inset-y-1.5 flex flex-col justify-between overflow-hidden rounded-md border px-2 py-1 text-left text-white shadow transition ${baseColor} ${
                              sc.is_locked ? "cursor-not-allowed opacity-85" : "cursor-grab active:cursor-grabbing"
                            } ${
                              isViolating
                                ? "ring-2 ring-rose-400 ring-offset-1 ring-offset-slate-950"
                                : isAdded
                                  ? "ring-2 ring-emerald-300"
                                  : isMoved
                                    ? "ring-2 ring-amber-300"
                                    : isSelected
                                      ? "ring-2 ring-white"
                                      : ""
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-mono text-[10px] font-bold">
                                {sc.case_id}
                              </span>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {isEmergency && (
                                  <span className="rounded bg-white/25 px-1 text-[9px] font-bold">
                                    P5
                                  </span>
                                )}
                                {sc.is_locked && <Lock className="h-2.5 w-2.5 text-white/90" />}
                              </div>
                            </div>

                            <div className="truncate text-[10px] text-white/90">
                              {surgeon?.name ?? sc.surgeon_id}
                            </div>

                            <div className="flex items-center justify-between gap-1 text-[9px] text-white/80">
                              <span className="font-mono">
                                {formatMinutes(sc.start_time_min)}–{formatMinutes(sc.end_time_min)}
                              </span>
                              <div className="flex items-center gap-0.5">
                                {caseMeta?.requires_icu && (
                                  <span className="rounded bg-slate-950/50 px-1 font-semibold text-cyan-200">
                                    ICU
                                  </span>
                                )}
                                {caseMeta?.required_equipment.map((eq) => (
                                  <span
                                    key={eq}
                                    className="flex items-center gap-0.5 rounded bg-slate-950/50 px-1 text-amber-200"
                                  >
                                    <Wrench className="h-2 w-2" />
                                    {EQUIPMENT_SHORT[eq]}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
