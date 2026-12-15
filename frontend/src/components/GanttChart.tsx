import { useMemo, useRef, useState } from "react";
import { Button, Glass, SearchField, SegmentedControl, Spinner, Switch } from "glisse";
import { AlertOctagon, Lock, RotateCcw, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import {
  formatMinutes,
  type ConstraintViolation,
  type EquipmentType,
  type Scenario,
  type ScheduledCase,
  type Specialty,
} from "../types";
import { SectionHeading } from "./SectionHeading";

const TIMELINE_START = 420; // 07:00
const TIMELINE_END = 1230; // 20:30
const TIMELINE_SPAN = TIMELINE_END - TIMELINE_START;
const HOUR_TICKS = [420, 480, 540, 600, 660, 720, 780, 840, 900, 960, 1020, 1080, 1140, 1200];

const SPECIALTY_STYLES: Record<Specialty, string> = {
  GENERAL: "bg-sky-600/85 border-sky-300/70 hover:bg-sky-500/90",
  CARDIAC: "bg-rose-600/85 border-rose-300/70 hover:bg-rose-500/90",
  ORTHOPEDIC: "bg-amber-600/85 border-amber-300/70 hover:bg-amber-500/90",
  NEURO: "bg-violet-600/85 border-violet-300/70 hover:bg-violet-500/90",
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
  onSelectCase: (sc: ScheduledCase) => void;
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
  const [searchQuery, setSearchQuery] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState<string>("ALL");
  const [icuOnly, setIcuOnly] = useState(false);
  const [zoomMode, setZoomMode] = useState<string>("STANDARD");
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

  const matchesFilter = (sc: ScheduledCase): boolean => {
    const meta = caseMap.get(sc.case_id);
    const surgeon = surgeonMap.get(sc.surgeon_id);
    if (specialtyFilter !== "ALL" && meta && meta.specialty !== specialtyFilter) {
      return false;
    }
    if (icuOnly && !meta?.requires_icu) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${sc.case_id} ${sc.or_id} ${meta?.procedure_name ?? ""} ${surgeon?.name ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  if (!scenario) {
    return (
      <Glass variant="regular" style={{ borderRadius: 24, padding: 48 }}>
        <div className="flex flex-col items-center justify-center gap-2 text-center text-sm text-slate-400">
          <p className="font-medium text-slate-200">No Hospital Scenario Loaded</p>
          <p className="max-w-md text-xs">
            Open the Scenario Builder or click Generate Scenario to build a 6–18 OR hospital dataset, then run CP-SAT Optimization.
          </p>
        </div>
      </Glass>
    );
  }

  const rooms = scenario.resources.operating_rooms;
  const toPct = (min: number) =>
    Math.max(0, Math.min(100, ((min - TIMELINE_START) / TIMELINE_SPAN) * 100));

  const minWidthClass =
    zoomMode === "WIDE"
      ? "min-w-[1400px]"
      : zoomMode === "COMPACT"
        ? "min-w-[780px]"
        : "min-w-[1040px]";
  const rowHeightClass = zoomMode === "COMPACT" ? "h-16" : "h-20";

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
    <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-3 border-b border-white/10 pb-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <SectionHeading
            title="Interactive Operating Room Gantt Schedule"
            subtitle="Click any surgery block to inspect details · Drag horizontally or across ORs (5-min snap)"
            guideItems={[
              "Color coding: Blue = General, Rose = Cardiac, Amber = Orthopedic, Violet = Neuro, Bright Red = Priority-5 Emergency.",
              "Striped blocks immediately after each surgery show mandatory OR cleaning & sterilization turnover time.",
              "Amber shaded area past 17:30 represents OR overtime hours.",
              "Dragging a surgery triggers synchronous hard-constraint validation (OR specialty, turnover, staff shifts, equipment & ICU capacity).",
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            {isValidating ? (
              <span className="flex items-center gap-1.5 text-xs text-sky-300">
                <Spinner size="sm" />
                Validating...
              </span>
            ) : violations.length > 0 ? (
              <span className="flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-950/60 px-2.5 py-1 text-xs font-medium text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5" />
                {violations.length} Hard Violation{violations.length > 1 ? "s" : ""}
              </span>
            ) : scheduledCases.length > 0 ? (
              <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Zero Violations
              </span>
            ) : null}

            {hasManualEdits && (
              <Button size="sm" icon={<RotateCcw />} onClick={onRevertManualEdits}>
                Revert Edits
              </Button>
            )}
          </div>
        </div>

        {/* Interactive Filter Controls (Glisse native controls) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-52">
            <SearchField
              aria-label="Filter cases or surgeons"
              size="sm"
              placeholder="Search case, surgeon..."
              value={searchQuery}
              onValueChange={setSearchQuery}
            />
          </div>

          <SegmentedControl
            aria-label="Filter by specialty"
            size="sm"
            value={specialtyFilter}
            onValueChange={setSpecialtyFilter}
            items={[
              { value: "ALL", label: "All" },
              { value: "GENERAL", label: "Gen" },
              { value: "CARDIAC", label: "Card" },
              { value: "ORTHOPEDIC", label: "Ortho" },
              { value: "NEURO", label: "Neuro" },
            ]}
          />

          <SegmentedControl
            aria-label="Timeline zoom level"
            size="sm"
            value={zoomMode}
            onValueChange={setZoomMode}
            items={[
              { value: "COMPACT", label: "Compact" },
              { value: "STANDARD", label: "Std" },
              { value: "WIDE", label: "Wide" },
            ]}
          />

          <label className="ml-auto flex items-center gap-2 text-xs text-slate-300">
            <span>ICU Only</span>
            <Switch aria-label="Show ICU cases only" checked={icuOnly} onCheckedChange={setIcuOnly} />
          </label>
        </div>
      </div>

      {/* Hard Constraint Violation Alert Banner */}
      {violations.length > 0 && (
        <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5">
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
      <div className="mt-3 overflow-x-auto pb-1">
        <div className={minWidthClass}>
          {/* Time Axis */}
          <div className="mb-2 flex">
            <div className="w-40 shrink-0 pr-3 text-xs font-medium text-slate-400">
              Operating Room ({rooms.length})
            </div>
            <div className="relative h-6 flex-1 border-b border-white/10">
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
          <div className="space-y-2">
            {rooms.map((room) => {
              const roomCases = scheduledCases.filter((sc) => sc.or_id === room.id);
              const isDropTarget = dragHoverOrId === room.id;

              return (
                <div key={room.id} className="flex items-stretch">
                  {/* Y-axis label */}
                  <div className="flex w-40 shrink-0 flex-col justify-center pr-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold">{room.id}</span>
                      <span className="text-[10px] text-slate-400">
                        +{room.turnover_time_min}m
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {room.specialties.map((s) => (
                        <span
                          key={s}
                          className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-medium text-slate-300"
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
                    className={`relative ${rowHeightClass} flex-1 overflow-hidden rounded-xl border transition ${
                      isDropTarget
                        ? "border-sky-400 bg-sky-950/40"
                        : "border-white/10 bg-slate-950/55"
                    }`}
                  >
                    {HOUR_TICKS.map((tick) => (
                      <div
                        key={tick}
                        style={{ left: `${toPct(tick)}%` }}
                        className="pointer-events-none absolute inset-y-0 border-l border-white/5"
                      />
                    ))}

                    <div
                      style={{
                        left: `${stdClosePct}%`,
                        width: `${100 - stdClosePct}%`,
                      }}
                      className="pointer-events-none absolute inset-y-0 border-l border-dashed border-amber-400/60 bg-amber-500/10"
                    />

                    {roomCases.map((sc) => {
                      const caseMeta = caseMap.get(sc.case_id);
                      const surgeon = surgeonMap.get(sc.surgeon_id);
                      const leftPct = toPct(sc.start_time_min);
                      const widthPct = (sc.duration_min / TIMELINE_SPAN) * 100;
                      const turnoverWidthPct =
                        (room.turnover_time_min / TIMELINE_SPAN) * 100;

                      const isViolating = violatingCaseIds.has(sc.case_id);
                      const isEmergency =
                        caseMeta?.priority === 5 || sc.case_id.startsWith("EMERG");
                      const isMoved = movedCaseIds.has(sc.case_id);
                      const isAdded = addedCaseIds.has(sc.case_id);
                      const isSelected = selectedCaseId === sc.case_id;
                      const isFilteredOut = !matchesFilter(sc);

                      const baseColor = isEmergency
                        ? "bg-red-600/95 border-red-300"
                        : caseMeta
                          ? SPECIALTY_STYLES[caseMeta.specialty]
                          : "bg-slate-700 border-slate-500";

                      return (
                        <div key={sc.case_id}>
                          <div
                            style={{
                              left: `${leftPct + widthPct}%`,
                              width: `${turnoverWidthPct}%`,
                            }}
                            title={`Turnover / Sterilization (${room.turnover_time_min}m)`}
                            className={`turnover-stripes pointer-events-none absolute inset-y-2 rounded-r border border-l-0 border-white/15 ${
                              isFilteredOut ? "opacity-20" : ""
                            }`}
                          />

                          <div
                            draggable={!sc.is_locked}
                            onDragStart={(e) => handleDragStart(e, sc)}
                            onClick={() => onSelectCase(sc)}
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(widthPct, 2.2)}%`,
                            }}
                            title={`${sc.case_id} | ${caseMeta?.procedure_name ?? "Emergency"} | ${surgeon?.name ?? sc.surgeon_id} | ${formatMinutes(sc.start_time_min)}–${formatMinutes(sc.end_time_min)}`}
                            className={`animate-block-pop absolute inset-y-1.5 flex flex-col justify-between overflow-hidden rounded-lg border px-2 py-1 text-left text-white shadow-sm transition-all duration-200 hover:brightness-110 ${baseColor} ${
                              isFilteredOut ? "opacity-20" : "opacity-100"
                            } ${
                              sc.is_locked
                                ? "cursor-not-allowed"
                                : "cursor-grab active:cursor-grabbing"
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
                                  <span className="rounded bg-slate-950/55 px-1 font-semibold text-cyan-200">
                                    ICU
                                  </span>
                                )}
                                {caseMeta?.required_equipment.map((eq) => (
                                  <span
                                    key={eq}
                                    className="flex items-center gap-0.5 rounded bg-slate-950/55 px-1 text-amber-200"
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
    </Glass>
  );
}
