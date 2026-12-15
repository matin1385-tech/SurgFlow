import { Button, Modal, SegmentedControl, Slider, Stepper } from "glisse";
import { HOSPITAL_PRESETS, type ScenarioGenerationConfig } from "../types";

interface ScenarioBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ScenarioGenerationConfig;
  onChangeConfig: (next: ScenarioGenerationConfig) => void;
  onGenerate: (cfg: ScenarioGenerationConfig) => void;
  loading: boolean;
}

export function ScenarioBuilderModal({
  open,
  onOpenChange,
  config,
  onChangeConfig,
  onGenerate,
  loading,
}: ScenarioBuilderModalProps) {
  const activePreset =
    Object.entries(HOSPITAL_PRESETS).find(
      ([, p]) => p.num_ors === config.num_ors && p.num_cases === config.num_cases
    )?.[0] ?? "CUSTOM";

  const handlePresetChange = (key: string) => {
    const preset = HOSPITAL_PRESETS[key];
    if (preset) {
      onChangeConfig({ ...preset });
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} size="md">
      <Modal.Header>
        <Modal.Title>Hospital Scenario Builder</Modal.Title>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body>
        <div className="space-y-5 text-sm">
          {/* Scale Presets */}
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Hospital Scale Preset
            </div>
            <SegmentedControl
              aria-label="Hospital scale preset"
              value={activePreset === "CUSTOM" ? null : activePreset}
              onValueChange={handlePresetChange}
              items={[
                { value: "COMMUNITY", label: "6 ORs · 65" },
                { value: "REGIONAL", label: "10 ORs · 140" },
                { value: "ACADEMIC", label: "14 ORs · 220" },
                { value: "MEGA", label: "18 ORs · 300" },
              ]}
            />
          </div>

          {/* Core Volume Sliders */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Operating Rooms</span>
                <span className="font-mono font-bold text-sky-400">{config.num_ors} ORs</span>
              </div>
              <Slider
                aria-label="Operating Rooms"
                min={4}
                max={20}
                step={1}
                value={config.num_ors}
                onValueChange={(v) => onChangeConfig({ ...config, num_ors: v })}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Surgical Backlog Cases</span>
                <span className="font-mono font-bold text-sky-400">{config.num_cases} Cases</span>
              </div>
              <Slider
                aria-label="Surgical Backlog Cases"
                min={30}
                max={350}
                step={10}
                value={config.num_cases}
                onValueChange={(v) => onChangeConfig({ ...config, num_cases: v })}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Surgeons on Roster</span>
                <span className="font-mono font-bold text-emerald-400">{config.num_surgeons}</span>
              </div>
              <Slider
                aria-label="Surgeons on Roster"
                min={8}
                max={80}
                step={2}
                value={config.num_surgeons}
                onValueChange={(v) => onChangeConfig({ ...config, num_surgeons: v })}
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Anesthesiologists</span>
                <span className="font-mono font-bold text-emerald-400">
                  {config.num_anesthesiologists}
                </span>
              </div>
              <Slider
                aria-label="Anesthesiologists"
                min={3}
                max={24}
                step={1}
                value={config.num_anesthesiologists}
                onValueChange={(v) =>
                  onChangeConfig({ ...config, num_anesthesiologists: v })
                }
              />
            </div>
          </div>

          {/* Equipment & ICU Steppers */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <div className="text-xs text-slate-400">ICU Beds ({config.icu_bed_capacity})</div>
              <Stepper
                aria-label="ICU Beds"
                min={4}
                max={60}
                step={2}
                value={config.icu_bed_capacity}
                onValueChange={(v) => onChangeConfig({ ...config, icu_bed_capacity: v })}
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-slate-400">C-Arm ({config.c_arm_units})</div>
              <Stepper
                aria-label="C-Arm Units"
                min={1}
                max={15}
                step={1}
                value={config.c_arm_units}
                onValueChange={(v) => onChangeConfig({ ...config, c_arm_units: v })}
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-slate-400">Laparoscopy ({config.laparoscopy_units})</div>
              <Stepper
                aria-label="Laparoscopy Units"
                min={1}
                max={15}
                step={1}
                value={config.laparoscopy_units}
                onValueChange={(v) => onChangeConfig({ ...config, laparoscopy_units: v })}
              />
            </div>
            <div className="space-y-1">
              <div className="text-xs text-slate-400">Da Vinci ({config.da_vinci_units})</div>
              <Stepper
                aria-label="Da Vinci Robot Units"
                min={1}
                max={8}
                step={1}
                value={config.da_vinci_units}
                onValueChange={(v) => onChangeConfig({ ...config, da_vinci_units: v })}
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1 text-xs text-slate-400">
            <span>Deterministic Seed: <strong className="font-mono text-slate-200">{config.seed}</strong></span>
            <Button
              onClick={() =>
                onChangeConfig({
                  ...config,
                  seed: Math.floor(Math.random() * 9000) + 100,
                })
              }
            >
              Randomize Seed
            </Button>
          </div>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <Modal.Close>Cancel</Modal.Close>
        <Button
          variant="filled"
          loading={loading}
          onClick={() => {
            onGenerate(config);
            onOpenChange(false);
          }}
        >
          Generate &amp; Persist Scenario
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
