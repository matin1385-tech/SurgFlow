import { useMemo, useRef, useState } from "react";
import {
  Button,
  Checkbox,
  Glass,
  Input,
  SearchField,
  SegmentedControl,
  Select,
  Slider,
  Switch,
} from "glisse";
import { Download, FileUp, Play, Plus, Save, Trash2 } from "lucide-react";
import {
  logNormalFromMeanCv,
  type EquipmentType,
  type Scenario,
  type Specialty,
  type SurgicalCase,
} from "../types";

interface SurgicalBacklogPageProps {
  scenario: Scenario | null;
  hasUnsavedChanges: boolean;
  saving: boolean;
  busyAction: boolean;
  onUpdateScenario: (next: Scenario) => void;
  onSaveScenario: () => void;
  onSaveAndOptimize: () => void;
}

const EQUIP_LIST: EquipmentType[] = ["C_ARM", "LAPAROSCOPY_TOWER", "DA_VINCI_ROBOT"];

export function SurgicalBacklogPage({
  scenario,
  hasUnsavedChanges,
  saving,
  busyAction,
  onUpdateScenario,
  onSaveScenario,
  onSaveAndOptimize,
}: SurgicalBacklogPageProps) {
  const [patientId, setPatientId] = useState("");
  const [procedureName, setProcedureName] = useState("");
  const [priority, setPriority] = useState("3");
  const [specialty, setSpecialty] = useState<Specialty>("GENERAL");
  const [surgeonId, setSurgeonId] = useState("");
  const [durationMin, setDurationMin] = useState(90);
  const [cvPct, setCvPct] = useState(25);
  const [requiresIcu, setRequiresIcu] = useState(false);
  const [selectedEquip, setSelectedEquip] = useState<EquipmentType[]>([]);
  const [search, setSearch] = useState("");
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const eligibleSurgeons = useMemo(() => {
    if (!scenario) return [];
    const matching = scenario.resources.surgeons.filter((s) => s.specialty === specialty);
    return matching.length ? matching : scenario.resources.surgeons;
  }, [scenario, specialty]);

  if (!scenario) {
    return (
      <Glass variant="regular" style={{ borderRadius: 24, padding: 36 }}>
        <p className="text-center text-sm text-slate-400">
          Start a custom hospital plan or load a scenario first to enter surgical cases.
        </p>
      </Glass>
    );
  }

  const effectiveSurgeonId =
    eligibleSurgeons.some((s) => s.id === surgeonId)
      ? surgeonId
      : eligibleSurgeons[0]?.id ?? "";

  const toggleEquip = (eq: EquipmentType, checked: boolean) => {
    setSelectedEquip((prev) =>
      checked ? (prev.includes(eq) ? prev : [...prev, eq]) : prev.filter((x) => x !== eq)
    );
  };

  const handleAddCase = () => {
    if (!effectiveSurgeonId) return;
    const nextNum = scenario.cases.length + 1;
    const newCase: SurgicalCase = {
      id: `CASE-${String(nextNum).padStart(3, "0")}-${Math.floor(Math.random() * 90 + 10)}`,
      patient_id: patientId.trim() || `PAT-${2000 + nextNum}`,
      procedure_name: procedureName.trim() || `${specialty} Procedure`,
      priority: Number(priority),
      specialty,
      surgeon_id: effectiveSurgeonId,
      required_equipment: [...selectedEquip],
      requires_icu: requiresIcu,
      estimated_duration_min: durationMin,
      duration_dist: logNormalFromMeanCv(durationMin, cvPct / 100),
      is_emergency: Number(priority) === 5,
    };

    onUpdateScenario({
      ...scenario,
      cases: [newCase, ...scenario.cases],
    });
    setPatientId("");
    setProcedureName("");
    setSelectedEquip([]);
    setRequiresIcu(false);
  };

  const handleRemoveCase = (caseId: string) => {
    if (scenario.cases.length <= 1) return;
    onUpdateScenario({
      ...scenario,
      cases: scenario.cases.filter((c) => c.id !== caseId),
    });
  };

  const downloadSampleCsv = () => {
    const sample = [
      "patient_id,procedure_name,priority,specialty,estimated_duration_min,requires_icu,equipment",
      "PAT-3001,Laparoscopic Cholecystectomy,3,GENERAL,75,false,LAPAROSCOPY_TOWER",
      "PAT-3002,Coronary Artery Bypass (CABG),4,CARDIAC,195,true,",
      "PAT-3003,Total Knee Arthroplasty,2,ORTHOPEDIC,105,false,C_ARM",
      "PAT-3004,Tumor Craniotomy,4,NEURO,180,true,",
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "surgflow-cases-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFeedback(null);
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error("CSV must have a header row and at least one case.");

      const imported: SurgicalCase[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",").map((c) => c.trim());
        const [pid, proc, prioStr, specStr, durStr, icuStr, equipStr] = cols;
        const spec = (["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"].includes(specStr?.toUpperCase())
          ? specStr.toUpperCase()
          : "GENERAL") as Specialty;
        const specSurgeons = scenario.resources.surgeons.filter((s) => s.specialty === spec);
        const chosenSurgeon = (specSurgeons.length ? specSurgeons : scenario.resources.surgeons)[
          i % (specSurgeons.length || scenario.resources.surgeons.length)
        ];
        const dur = Math.max(15, Math.min(720, parseInt(durStr, 10) || 90));
        const prio = Math.max(1, Math.min(5, parseInt(prioStr, 10) || 3));
        const eq = (equipStr || "")
          .split("|")
          .map((x) => x.trim().toUpperCase())
          .filter((x): x is EquipmentType =>
            ["C_ARM", "LAPAROSCOPY_TOWER", "DA_VINCI_ROBOT"].includes(x)
          );

        imported.push({
          id: `CSV-${scenario.cases.length + i}-${Math.floor(Math.random() * 90 + 10)}`,
          patient_id: pid || `PAT-CSV-${i}`,
          procedure_name: proc || `${spec} Surgery`,
          priority: prio,
          specialty: spec,
          surgeon_id: chosenSurgeon.id,
          required_equipment: eq,
          requires_icu: icuStr?.toLowerCase() === "true" || icuStr === "1",
          estimated_duration_min: dur,
          duration_dist: logNormalFromMeanCv(dur, 0.24),
          is_emergency: prio === 5,
        });
      }

      onUpdateScenario({
        ...scenario,
        cases: [...imported, ...scenario.cases],
      });
      setCsvFeedback(`Imported ${imported.length} surgical cases successfully.`);
    } catch (err) {
      setCsvFeedback(err instanceof Error ? err.message : "CSV parse failed");
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  };

  const filteredCases = scenario.cases.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return `${c.id} ${c.patient_id} ${c.procedure_name} ${c.specialty} ${c.surgeon_id}`
      .toLowerCase()
      .includes(q);
  });

  const surgeonNameMap = new Map(scenario.resources.surgeons.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">
              Surgical Backlog &amp; Patient Case Entry ({scenario.cases.length} cases)
            </h2>
            <p className="text-xs text-slate-400">
              Add individual surgeries below or bulk-import via CSV — the CP-SAT solver optimizes directly on your entered data.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void handleCsvUpload(e)}
            />
            <Button size="sm" icon={<Download />} onClick={downloadSampleCsv}>
              Sample CSV
            </Button>
            <Button size="sm" icon={<FileUp />} onClick={() => csvInputRef.current?.click()}>
              Import CSV
            </Button>
            <Button size="sm" icon={<Save />} loading={saving} onClick={onSaveScenario}>
              {hasUnsavedChanges ? "Save*" : "Saved"}
            </Button>
            <Button
              variant="filled"
              size="md"
              icon={<Play />}
              loading={busyAction}
              onClick={onSaveAndOptimize}
            >
              Save &amp; Run CP-SAT Optimizer
            </Button>
          </div>
        </div>
        {csvFeedback && (
          <p className="mt-2 text-xs text-emerald-300">{csvFeedback}</p>
        )}
      </Glass>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Add New Surgical Case Form */}
        <div className="xl:col-span-4">
          <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
            <h3 className="text-sm font-semibold">Add New Surgical Case</h3>
            <div className="mt-3 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="mb-1 text-slate-400">Patient ID</div>
                  <Input
                    aria-label="Patient ID"
                    placeholder="PAT-4021"
                    value={patientId}
                    onValueChange={setPatientId}
                  />
                </div>
                <div>
                  <div className="mb-1 text-slate-400">Specialty</div>
                  <Select
                    aria-label="Case specialty"
                    value={specialty}
                    onValueChange={(v) => setSpecialty(v as Specialty)}
                    items={[
                      { value: "GENERAL", label: "GENERAL" },
                      { value: "CARDIAC", label: "CARDIAC" },
                      { value: "ORTHOPEDIC", label: "ORTHOPEDIC" },
                      { value: "NEURO", label: "NEURO" },
                    ]}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 text-slate-400">Procedure Name</div>
                <Input
                  aria-label="Procedure name"
                  placeholder="e.g. Robotic Colectomy"
                  value={procedureName}
                  onValueChange={setProcedureName}
                />
              </div>

              <div>
                <div className="mb-1 text-slate-400">Assigned Surgeon</div>
                <Select
                  aria-label="Assigned surgeon"
                  value={effectiveSurgeonId}
                  onValueChange={setSurgeonId}
                  items={eligibleSurgeons.map((s) => ({
                    value: s.id,
                    label: `${s.name} (${s.id})`,
                  }))}
                />
              </div>

              <div>
                <div className="mb-1 text-slate-400">Clinical Priority (1=Routine · 5=Emergency)</div>
                <SegmentedControl
                  aria-label="Case priority"
                  size="sm"
                  value={priority}
                  onValueChange={setPriority}
                  items={[
                    { value: "1", label: "P1" },
                    { value: "2", label: "P2" },
                    { value: "3", label: "P3" },
                    { value: "4", label: "P4" },
                    { value: "5", label: "P5" },
                  ]}
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>Estimated Duration</span>
                  <span className="font-mono font-bold text-sky-300">{durationMin} min</span>
                </div>
                <Slider
                  aria-label="Estimated duration minutes"
                  min={20}
                  max={360}
                  step={5}
                  value={durationMin}
                  onValueChange={setDurationMin}
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-400">
                  <span>Duration Uncertainty (Log-Normal CV)</span>
                  <span className="font-mono font-bold text-violet-300">{cvPct}%</span>
                </div>
                <Slider
                  aria-label="Duration uncertainty percent"
                  min={10}
                  max={45}
                  step={5}
                  value={cvPct}
                  onValueChange={setCvPct}
                />
              </div>

              <div>
                <div className="mb-1.5 text-slate-400">Required Shared Equipment</div>
                <div className="flex flex-wrap gap-3">
                  {EQUIP_LIST.map((eq) => (
                    <label key={eq} className="flex items-center gap-1.5 text-slate-200">
                      <Checkbox
                        checked={selectedEquip.includes(eq)}
                        onCheckedChange={(chk) => toggleEquip(eq, chk)}
                      />
                      <span className="font-mono text-[11px]">{eq}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <span className="text-slate-200">Requires Post-Op ICU Bed</span>
                <Switch
                  aria-label="Requires post-op ICU bed"
                  checked={requiresIcu}
                  onCheckedChange={setRequiresIcu}
                />
              </label>

              <Button
                variant="filled"
                icon={<Plus />}
                style={{ width: "100%" }}
                onClick={handleAddCase}
              >
                Add Case to Backlog
              </Button>
            </div>
          </Glass>
        </div>

        {/* Right: Backlog Table */}
        <div className="xl:col-span-8">
          <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                Case Queue ({filteredCases.length} shown)
              </h3>
              <div className="w-60">
                <SearchField
                  aria-label="Search backlog cases"
                  size="sm"
                  placeholder="Search patient, procedure..."
                  value={search}
                  onValueChange={setSearch}
                />
              </div>
            </div>

            <div className="max-h-[540px] overflow-y-auto rounded-xl border border-white/10">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-950/90 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Case / Patient</th>
                    <th className="px-3 py-2">Procedure</th>
                    <th className="px-3 py-2">Prio</th>
                    <th className="px-3 py-2">Surgeon</th>
                    <th className="px-3 py-2">Dur</th>
                    <th className="px-3 py-2">Needs</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredCases.slice(0, 100).map((c) => (
                    <tr key={c.id} className="hover:bg-white/5">
                      <td className="px-3 py-2 font-mono">
                        <div className="font-semibold text-sky-300">{c.id}</div>
                        <div className="text-[10px] text-slate-400">{c.patient_id}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{c.procedure_name}</div>
                        <div className="font-mono text-[10px] text-slate-400">{c.specialty}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                            c.priority >= 4
                              ? "bg-rose-500/20 text-rose-300"
                              : c.priority === 3
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-white/10 text-slate-300"
                          }`}
                        >
                          P{c.priority}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-300">
                        {surgeonNameMap.get(c.surgeon_id) ?? c.surgeon_id}
                      </td>
                      <td className="px-3 py-2 font-mono">{c.estimated_duration_min}m</td>
                      <td className="px-3 py-2 font-mono text-[10px]">
                        {c.requires_icu && (
                          <span className="mr-1 rounded bg-cyan-500/20 px-1.5 py-0.5 text-cyan-300">
                            ICU
                          </span>
                        )}
                        {c.required_equipment.map((eq) => (
                          <span
                            key={eq}
                            className="mr-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300"
                          >
                            {eq.split("_")[0]}
                          </span>
                        ))}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          size="sm"
                          destructive
                          icon={<Trash2 />}
                          aria-label={`Delete ${c.id}`}
                          disabled={scenario.cases.length <= 1}
                          onClick={() => handleRemoveCase(c.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Glass>
        </div>
      </div>
    </div>
  );
}
