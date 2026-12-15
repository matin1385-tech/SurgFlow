import { useState } from "react";
import {
  Button,
  Checkbox,
  Glass,
  Input,
  SegmentedControl,
  Select,
  Stepper,
} from "glisse";
import { ArrowRight, Plus, Save, Trash2 } from "lucide-react";
import {
  formatMinutes,
  type Anesthesiologist,
  type EquipmentType,
  type OperatingRoom,
  type Scenario,
  type Specialty,
  type Surgeon,
} from "../types";

interface HospitalSetupPageProps {
  scenario: Scenario | null;
  hasUnsavedChanges: boolean;
  saving: boolean;
  onUpdateScenario: (next: Scenario) => void;
  onSaveScenario: () => void;
  onGoToBacklog: () => void;
}

const ALL_SPECIALTIES: Specialty[] = ["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"];

export function HospitalSetupPage({
  scenario,
  hasUnsavedChanges,
  saving,
  onUpdateScenario,
  onSaveScenario,
  onGoToBacklog,
}: HospitalSetupPageProps) {
  const [section, setSection] = useState<string>("ORS");

  // New OR form state
  const [orName, setOrName] = useState("");
  const [orSpecs, setOrSpecs] = useState<Specialty[]>(["GENERAL"]);
  const [orTurnover, setOrTurnover] = useState(25);
  const [orMaxOt, setOrMaxOt] = useState(180);

  // New Surgeon form state
  const [surgName, setSurgName] = useState("");
  const [surgSpec, setSurgSpec] = useState<Specialty>("GENERAL");
  const [surgMaxDaily, setSurgMaxDaily] = useState(480);
  const [surgBuffer, setSurgBuffer] = useState(15);

  // New Anesthesiologist form state
  const [anesthName, setAnesthName] = useState("");
  const [anesthMaxDaily, setAnesthMaxDaily] = useState(600);

  if (!scenario) {
    return (
      <Glass variant="regular" style={{ borderRadius: 24, padding: 36 }}>
        <p className="text-center text-sm text-slate-400">
          Start a custom hospital plan or load a scenario from the Scenarios page first.
        </p>
      </Glass>
    );
  }

  const toggleOrSpec = (spec: Specialty, checked: boolean) => {
    setOrSpecs((prev) => {
      if (checked) return prev.includes(spec) ? prev : [...prev, spec];
      const next = prev.filter((s) => s !== spec);
      return next.length ? next : prev;
    });
  };

  const addOperatingRoom = () => {
    const nextIdx = scenario.resources.operating_rooms.length + 1;
    const newRoom: OperatingRoom = {
      id: `OR-${nextIdx}`,
      name: orName.trim() || `Operating Room ${nextIdx}`,
      specialties: [...orSpecs],
      open_time_min: 450,
      close_time_min: 1050,
      max_overtime_min: orMaxOt,
      turnover_time_min: orTurnover,
    };
    onUpdateScenario({
      ...scenario,
      resources: {
        ...scenario.resources,
        operating_rooms: [...scenario.resources.operating_rooms, newRoom],
      },
    });
    setOrName("");
  };

  const removeOperatingRoom = (id: string) => {
    if (scenario.resources.operating_rooms.length <= 1) return;
    onUpdateScenario({
      ...scenario,
      resources: {
        ...scenario.resources,
        operating_rooms: scenario.resources.operating_rooms.filter((r) => r.id !== id),
      },
    });
  };

  const addSurgeon = () => {
    const nextIdx = scenario.resources.surgeons.length + 1;
    const newSurg: Surgeon = {
      id: `SURG-${String(nextIdx).padStart(2, "0")}`,
      name: surgName.trim() || `Dr. Surgeon ${nextIdx}`,
      specialty: surgSpec,
      shift_start_min: 450,
      shift_end_min: 1140,
      max_daily_minutes: surgMaxDaily,
      buffer_time_min: surgBuffer,
    };
    onUpdateScenario({
      ...scenario,
      resources: {
        ...scenario.resources,
        surgeons: [...scenario.resources.surgeons, newSurg],
      },
    });
    setSurgName("");
  };

  const removeSurgeon = (id: string) => {
    if (scenario.resources.surgeons.length <= 1) return;
    const remainingSurgeons = scenario.resources.surgeons.filter((s) => s.id !== id);
    const remainingCases = scenario.cases.filter((c) => c.surgeon_id !== id);
    onUpdateScenario({
      ...scenario,
      resources: { ...scenario.resources, surgeons: remainingSurgeons },
      cases: remainingCases,
    });
  };

  const addAnesthesiologist = () => {
    const nextIdx = scenario.resources.anesthesiologists.length + 1;
    const newAnesth: Anesthesiologist = {
      id: `ANES-${String(nextIdx).padStart(2, "0")}`,
      name: anesthName.trim() || `Dr. Anesth ${nextIdx}`,
      shift_start_min: 450,
      shift_end_min: 1200,
      max_daily_minutes: anesthMaxDaily,
      buffer_time_min: 10,
    };
    onUpdateScenario({
      ...scenario,
      resources: {
        ...scenario.resources,
        anesthesiologists: [...scenario.resources.anesthesiologists, newAnesth],
      },
    });
    setAnesthName("");
  };

  const removeAnesthesiologist = (id: string) => {
    if (scenario.resources.anesthesiologists.length <= 1) return;
    onUpdateScenario({
      ...scenario,
      resources: {
        ...scenario.resources,
        anesthesiologists: scenario.resources.anesthesiologists.filter((a) => a.id !== id),
      },
    });
  };

  const updateEquipmentPool = (eq: EquipmentType, units: number) => {
    const exists = scenario.resources.equipment_pools.some((p) => p.equipment_type === eq);
    const updatedPools = exists
      ? scenario.resources.equipment_pools.map((p) =>
          p.equipment_type === eq ? { ...p, total_units: units } : p
        )
      : [...scenario.resources.equipment_pools, { equipment_type: eq, total_units: units }];
    onUpdateScenario({
      ...scenario,
      resources: { ...scenario.resources, equipment_pools: updatedPools },
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & Section Switcher */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-[260px] flex-1">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Hospital Plan Name
            </div>
            <Input
              aria-label="Hospital Plan Name"
              size="md"
              value={scenario.name}
              onValueChange={(val) => onUpdateScenario({ ...scenario, name: val })}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="md"
              icon={<Save />}
              loading={saving}
              onClick={onSaveScenario}
            >
              {hasUnsavedChanges ? "Save Changes*" : "Saved"}
            </Button>
            <Button
              variant="filled"
              size="md"
              icon={<ArrowRight />}
              onClick={onGoToBacklog}
            >
              Next: Surgical Backlog ({scenario.cases.length})
            </Button>
          </div>
        </div>

        <div className="mt-4">
          <SegmentedControl
            aria-label="Hospital Resource Category"
            size="md"
            value={section}
            onValueChange={setSection}
            items={[
              { value: "ORS", label: `Operating Rooms (${scenario.resources.operating_rooms.length})` },
              { value: "SURGEONS", label: `Surgeons (${scenario.resources.surgeons.length})` },
              { value: "ANESTH", label: `Anesthesiologists (${scenario.resources.anesthesiologists.length})` },
              { value: "EQUIP", label: "Equipment & ICU" },
            ]}
          />
        </div>
      </Glass>

      {/* Operating Rooms Editor */}
      {section === "ORS" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="text-sm font-semibold">Add Operating Room</h3>
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <div className="mb-1 text-slate-400">Room Display Name</div>
                  <Input
                    aria-label="Operating room name"
                    placeholder="e.g. Hybrid Cardiac Suite"
                    value={orName}
                    onValueChange={setOrName}
                  />
                </div>
                <div>
                  <div className="mb-1.5 text-slate-400">Supported Specialties</div>
                  <div className="grid grid-cols-2 gap-2">
                    {ALL_SPECIALTIES.map((sp) => (
                      <label key={sp} className="flex items-center gap-2 text-slate-200">
                        <Checkbox
                          checked={orSpecs.includes(sp)}
                          onCheckedChange={(chk) => toggleOrSpec(sp, chk)}
                        />
                        <span>{sp}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 text-slate-400">Turnover ({orTurnover}m)</div>
                    <Stepper
                      aria-label="Turnover minutes"
                      min={10}
                      max={60}
                      step={5}
                      value={orTurnover}
                      onValueChange={setOrTurnover}
                    />
                  </div>
                  <div>
                    <div className="mb-1 text-slate-400">Max OT ({orMaxOt}m)</div>
                    <Stepper
                      aria-label="Max overtime minutes"
                      min={0}
                      max={300}
                      step={30}
                      value={orMaxOt}
                      onValueChange={setOrMaxOt}
                    />
                  </div>
                </div>
                <Button
                  variant="filled"
                  icon={<Plus />}
                  style={{ width: "100%" }}
                  onClick={addOperatingRoom}
                >
                  Add Operating Room
                </Button>
              </div>
            </Glass>
          </div>

          <div className="lg:col-span-8">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="mb-3 text-sm font-semibold">Configured Operating Rooms</h3>
              <div className="space-y-2">
                {scenario.resources.operating_rooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-sky-300">{r.id}</span>{" "}
                      <span className="font-medium">{r.name}</span>
                      <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-400">
                        <span>
                          Hours: {formatMinutes(r.open_time_min)}–{formatMinutes(r.close_time_min)} (+{r.max_overtime_min}m OT)
                        </span>
                        <span>· Turnover: {r.turnover_time_min}m</span>
                        <span>· [{r.specialties.join(", ")}]</span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      destructive
                      icon={<Trash2 />}
                      aria-label={`Remove ${r.id}`}
                      disabled={scenario.resources.operating_rooms.length <= 1}
                      onClick={() => removeOperatingRoom(r.id)}
                    />
                  </div>
                ))}
              </div>
            </Glass>
          </div>
        </div>
      )}

      {/* Surgeons Editor */}
      {section === "SURGEONS" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="text-sm font-semibold">Add Surgeon</h3>
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <div className="mb-1 text-slate-400">Surgeon Name</div>
                  <Input
                    aria-label="Surgeon name"
                    placeholder="e.g. Dr. Rezaei"
                    value={surgName}
                    onValueChange={setSurgName}
                  />
                </div>
                <div>
                  <div className="mb-1 text-slate-400">Specialty</div>
                  <Select
                    aria-label="Surgeon specialty"
                    value={surgSpec}
                    onValueChange={(v) => setSurgSpec(v as Specialty)}
                    items={ALL_SPECIALTIES.map((s) => ({ value: s, label: s }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 text-slate-400">Max Daily ({surgMaxDaily}m)</div>
                    <Stepper
                      aria-label="Surgeon max daily minutes"
                      min={180}
                      max={720}
                      step={60}
                      value={surgMaxDaily}
                      onValueChange={setSurgMaxDaily}
                    />
                  </div>
                  <div>
                    <div className="mb-1 text-slate-400">Buffer ({surgBuffer}m)</div>
                    <Stepper
                      aria-label="Surgeon buffer minutes"
                      min={0}
                      max={45}
                      step={5}
                      value={surgBuffer}
                      onValueChange={setSurgBuffer}
                    />
                  </div>
                </div>
                <Button
                  variant="filled"
                  icon={<Plus />}
                  style={{ width: "100%" }}
                  onClick={addSurgeon}
                >
                  Add Surgeon
                </Button>
              </div>
            </Glass>
          </div>

          <div className="lg:col-span-8">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="mb-3 text-sm font-semibold">Active Surgical Roster</h3>
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {scenario.resources.surgeons.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-emerald-300">{s.id}</span>{" "}
                      <span className="font-medium">{s.name}</span>{" "}
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
                        {s.specialty}
                      </span>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        Shift: {formatMinutes(s.shift_start_min)}–{formatMinutes(s.shift_end_min)} · Max {s.max_daily_minutes}m · Buffer {s.buffer_time_min}m
                      </div>
                    </div>
                    <Button
                      size="sm"
                      destructive
                      icon={<Trash2 />}
                      aria-label={`Remove ${s.name}`}
                      disabled={scenario.resources.surgeons.length <= 1}
                      onClick={() => removeSurgeon(s.id)}
                    />
                  </div>
                ))}
              </div>
            </Glass>
          </div>
        </div>
      )}

      {/* Anesthesiologists Editor */}
      {section === "ANESTH" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="text-sm font-semibold">Add Anesthesiologist</h3>
              <div className="mt-3 space-y-3 text-xs">
                <div>
                  <div className="mb-1 text-slate-400">Full Name</div>
                  <Input
                    aria-label="Anesthesiologist name"
                    placeholder="e.g. Dr. Karimi"
                    value={anesthName}
                    onValueChange={setAnesthName}
                  />
                </div>
                <div>
                  <div className="mb-1 text-slate-400">Max Daily ({anesthMaxDaily}m)</div>
                  <Stepper
                    aria-label="Anesthesiologist max daily minutes"
                    min={240}
                    max={720}
                    step={60}
                    value={anesthMaxDaily}
                    onValueChange={setAnesthMaxDaily}
                  />
                </div>
                <Button
                  variant="filled"
                  icon={<Plus />}
                  style={{ width: "100%" }}
                  onClick={addAnesthesiologist}
                >
                  Add Anesthesiologist
                </Button>
              </div>
            </Glass>
          </div>

          <div className="lg:col-span-8">
            <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
              <h3 className="mb-3 text-sm font-semibold">Anesthesiology Team</h3>
              <div className="space-y-2">
                {scenario.resources.anesthesiologists.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-indigo-300">{a.id}</span>{" "}
                      <span className="font-medium">{a.name}</span>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        Shift: {formatMinutes(a.shift_start_min)}–{formatMinutes(a.shift_end_min)} · Max {a.max_daily_minutes}m
                      </div>
                    </div>
                    <Button
                      size="sm"
                      destructive
                      icon={<Trash2 />}
                      aria-label={`Remove ${a.name}`}
                      disabled={scenario.resources.anesthesiologists.length <= 1}
                      onClick={() => removeAnesthesiologist(a.id)}
                    />
                  </div>
                ))}
              </div>
            </Glass>
          </div>
        </div>
      )}

      {/* Equipment & ICU Editor */}
      {section === "EQUIP" && (
        <Glass variant="regular" style={{ borderRadius: 24, padding: 24 }}>
          <h3 className="mb-4 text-sm font-semibold">
            Critical Shared Equipment &amp; Post-Op ICU Capacity
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(["C_ARM", "LAPAROSCOPY_TOWER", "DA_VINCI_ROBOT"] as EquipmentType[]).map((eq) => {
              const current =
                scenario.resources.equipment_pools.find((p) => p.equipment_type === eq)
                  ?.total_units ?? 1;
              return (
                <div
                  key={eq}
                  className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-4"
                >
                  <div className="text-xs font-semibold text-amber-300">{eq}</div>
                  <div className="font-mono text-2xl font-bold">{current} units</div>
                  <Stepper
                    aria-label={`${eq} units`}
                    min={1}
                    max={30}
                    step={1}
                    value={current}
                    onValueChange={(v) => updateEquipmentPool(eq, v)}
                  />
                </div>
              );
            })}

            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="text-xs font-semibold text-cyan-300">POST-OP ICU BEDS</div>
              <div className="font-mono text-2xl font-bold">
                {scenario.resources.icu_bed_capacity} beds
              </div>
              <Stepper
                aria-label="ICU Bed Capacity"
                min={1}
                max={100}
                step={1}
                value={scenario.resources.icu_bed_capacity}
                onValueChange={(v) =>
                  onUpdateScenario({
                    ...scenario,
                    resources: { ...scenario.resources, icu_bed_capacity: v },
                  })
                }
              />
            </div>
          </div>
        </Glass>
      )}
    </div>
  );
}
