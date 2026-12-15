import { Button, Modal, SegmentedControl, Slider } from "glisse";
import type { SolverTuningConfig } from "../types";

interface SolverTuningModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SolverTuningConfig;
  onChangeConfig: (next: SolverTuningConfig) => void;
  onRunOptimize: (cfg: SolverTuningConfig) => void;
  canOptimize: boolean;
  loading: boolean;
}

const QUANTILE_MAP: Record<string, number | null> = {
  NOMINAL: null,
  P75: 0.75,
  P80: 0.8,
  P85: 0.85,
  P90: 0.9,
};

export function SolverTuningModal({
  open,
  onOpenChange,
  config,
  onChangeConfig,
  onRunOptimize,
  canOptimize,
  loading,
}: SolverTuningModalProps) {
  const currentQuantileKey =
    Object.entries(QUANTILE_MAP).find(([, v]) => v === config.duration_quantile)?.[0] ??
    "NOMINAL";

  const updateWeight = (
    key: keyof SolverTuningConfig["weights"],
    value: number
  ) => {
    onChangeConfig({
      ...config,
      weights: { ...config.weights, [key]: value },
    });
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} size="md">
      <Modal.Header>
        <Modal.Title>CP-SAT Multi-Objective Solver Tuning</Modal.Title>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body>
        <div className="space-y-5 text-sm">
          {/* Buffer Quantile */}
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Stochastic Duration Buffer (Log-Normal Quantile)
            </div>
            <SegmentedControl
              aria-label="Duration Buffer Quantile"
              value={currentQuantileKey}
              onValueChange={(k) =>
                onChangeConfig({ ...config, duration_quantile: QUANTILE_MAP[k] ?? null })
              }
              items={[
                { value: "NOMINAL", label: "Nominal" },
                { value: "P75", label: "P75" },
                { value: "P80", label: "P80" },
                { value: "P85", label: "P85" },
                { value: "P90", label: "P90" },
              ]}
            />
          </div>

          {/* Time Limit */}
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-300">CP-SAT Search Time Budget</span>
              <span className="font-mono font-bold text-sky-400">
                {config.time_limit_seconds}s
              </span>
            </div>
            <Slider
              aria-label="Solver Time Limit Seconds"
              min={5}
              max={45}
              step={5}
              value={config.time_limit_seconds}
              onValueChange={(v) =>
                onChangeConfig({ ...config, time_limit_seconds: v })
              }
            />
          </div>

          {/* Multi-Objective Penalty Weights */}
          <div className="space-y-3 border-t border-white/10 pt-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Objective Penalty Weights (Z = w1·Idle + w2·OT + w3·Unsched + w4·Dev)
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">w1 · OR Idle Time Weight</span>
                <span className="font-mono text-slate-200">{config.weights.w_idle}</span>
              </div>
              <Slider
                aria-label="OR Idle Weight"
                min={0}
                max={20}
                step={1}
                value={config.weights.w_idle}
                onValueChange={(v) => updateWeight("w_idle", v)}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">w2 · OR &amp; Staff Overtime Penalty</span>
                <span className="font-mono text-amber-300">{config.weights.w_overtime}</span>
              </div>
              <Slider
                aria-label="Overtime Penalty Weight"
                min={1}
                max={60}
                step={1}
                value={config.weights.w_overtime}
                onValueChange={(v) => updateWeight("w_overtime", v)}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">w3 · Unscheduled Priority Penalty</span>
                <span className="font-mono text-rose-300">{config.weights.w_unscheduled}</span>
              </div>
              <Slider
                aria-label="Unscheduled Priority Weight"
                min={50}
                max={500}
                step={25}
                value={config.weights.w_unscheduled}
                onValueChange={(v) => updateWeight("w_unscheduled", v)}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">w4 · Reschedule Deviation Stability</span>
                <span className="font-mono text-emerald-300">{config.weights.w_deviation}</span>
              </div>
              <Slider
                aria-label="Reschedule Deviation Weight"
                min={0}
                max={30}
                step={1}
                value={config.weights.w_deviation}
                onValueChange={(v) => updateWeight("w_deviation", v)}
              />
            </div>
          </div>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <Modal.Close>Close</Modal.Close>
        <Button
          variant="filled"
          disabled={!canOptimize}
          loading={loading}
          onClick={() => {
            onRunOptimize(config);
            onOpenChange(false);
          }}
        >
          Apply &amp; Run CP-SAT
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
