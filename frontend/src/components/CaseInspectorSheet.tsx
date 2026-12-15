import { Button, Sheet } from "glisse";
import { Timer } from "lucide-react";
import { formatMinutes, type Scenario, type ScheduledCase } from "../types";

interface CaseInspectorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenario: Scenario | null;
  scheduledCase: ScheduledCase | null;
  onSimulateOverrun: (caseId: string, overrunMin: number) => void;
}

export function CaseInspectorSheet({
  open,
  onOpenChange,
  scenario,
  scheduledCase,
  onSimulateOverrun,
}: CaseInspectorSheetProps) {
  if (!scenario || !scheduledCase) {
    return (
      <Sheet open={false} onOpenChange={onOpenChange} title="Case Inspector">
        <div />
      </Sheet>
    );
  }

  const surgicalCase = scenario.cases.find((c) => c.id === scheduledCase.case_id);
  const surgeon = scenario.resources.surgeons.find((s) => s.id === scheduledCase.surgeon_id);
  const anesth = scenario.resources.anesthesiologists.find(
    (a) => a.id === scheduledCase.anesthesiologist_id
  );
  const room = scenario.resources.operating_rooms.find((r) => r.id === scheduledCase.or_id);

  const medianMin = surgicalCase ? Math.exp(surgicalCase.duration_dist.mu) : scheduledCase.duration_min;
  const p80Min = surgicalCase
    ? Math.ceil(Math.exp(surgicalCase.duration_dist.mu + 0.8416 * surgicalCase.duration_dist.sigma))
    : scheduledCase.duration_min;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`${scheduledCase.case_id} — ${surgicalCase?.procedure_name ?? "Emergency Intervention"}`}
      closeButton
    >
      <div className="space-y-4 p-2 text-sm">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-[11px] text-slate-400">Operating Room</div>
            <div className="mt-1 font-mono text-base font-bold text-sky-300">
              {scheduledCase.or_id}
            </div>
            <div className="text-[11px] text-slate-400">
              Turnover: +{room?.turnover_time_min ?? 25}m
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-[11px] text-slate-400">Time Window</div>
            <div className="mt-1 font-mono text-base font-bold text-slate-100">
              {formatMinutes(scheduledCase.start_time_min)}–{formatMinutes(scheduledCase.end_time_min)}
            </div>
            <div className="text-[11px] text-slate-400">
              Planned: {scheduledCase.duration_min}m
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-[11px] text-slate-400">Clinical Acuity</div>
            <div className="mt-1 font-mono text-base font-bold text-rose-300">
              Priority {surgicalCase?.priority ?? 5}
            </div>
            <div className="text-[11px] text-slate-400">
              {surgicalCase?.specialty ?? "EMERGENCY"}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-[11px] text-slate-400">Stochastic Profile</div>
            <div className="mt-1 font-mono text-base font-bold text-violet-300">
              P80: {p80Min}m
            </div>
            <div className="text-[11px] text-slate-400">
              Median: {medianMin.toFixed(0)}m (σ={surgicalCase?.duration_dist.sigma.toFixed(2) ?? "0.30"})
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-1">
            <div>
              <span className="text-slate-400">Patient ID:</span>{" "}
              <span className="font-mono text-slate-100">{surgicalCase?.patient_id ?? "EMERG"}</span>
            </div>
            <div>
              <span className="text-slate-400">Assigned Surgeon:</span>{" "}
              <span className="font-medium text-slate-100">{surgeon?.name ?? scheduledCase.surgeon_id}</span>
            </div>
            <div>
              <span className="text-slate-400">Anesthesiologist:</span>{" "}
              <span className="font-medium text-slate-100">{anesth?.name ?? scheduledCase.anesthesiologist_id}</span>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs space-y-1">
            <div>
              <span className="text-slate-400">Post-Op ICU Bed:</span>{" "}
              <span className={surgicalCase?.requires_icu ? "font-semibold text-cyan-300" : "text-slate-300"}>
                {surgicalCase?.requires_icu ? "Required" : "Not Required"}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Shared Equipment:</span>{" "}
              <span className="font-mono text-amber-300">
                {surgicalCase?.required_equipment.length
                  ? surgicalCase.required_equipment.join(", ")
                  : "Standard Suite"}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Status Flags:</span>{" "}
              <span className="font-mono text-slate-200">
                {scheduledCase.is_locked ? "LOCKED" : "FLEXIBLE"}
                {scheduledCase.overtime_min > 0 ? ` · OT +${scheduledCase.overtime_min}m` : ""}
                {scheduledCase.deviation_min > 0 ? ` · Dev ${scheduledCase.deviation_min}m` : ""}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button
            destructive
            icon={<Timer />}
            onClick={() => {
              onSimulateOverrun(scheduledCase.case_id, 45);
              onOpenChange(false);
            }}
          >
            Inject +45m Overrun on This Case
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
