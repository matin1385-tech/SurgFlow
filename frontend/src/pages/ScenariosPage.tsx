import { useRef, useState } from "react";
import { Button, Glass, Input } from "glisse";
import { ArrowRight, Database, FileUp, FolderOpen, Plus, Sparkles } from "lucide-react";
import type { SavedScenarioSummary, Scenario } from "../types";

interface ScenariosPageProps {
  activeScenario: Scenario | null;
  savedScenarios: SavedScenarioSummary[];
  loadingList: boolean;
  busyAction: boolean;
  onRefreshList: () => void;
  onStartCustom: (name: string) => void;
  onLoadSaved: (scenarioId: string) => void;
  onImportJson: (scenario: Scenario) => void;
  onOpenTemplateBuilder: () => void;
  onGoToSetup: () => void;
}

export function ScenariosPage({
  activeScenario,
  savedScenarios,
  loadingList,
  busyAction,
  onRefreshList,
  onStartCustom,
  onLoadSaved,
  onImportJson,
  onOpenTemplateBuilder,
  onGoToSetup,
}: ScenariosPageProps) {
  const [customName, setCustomName] = useState("St. Jude Surgical Center — Daily Plan");
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const candidate: Scenario = parsed.scenario ?? parsed;
      if (!candidate?.resources?.operating_rooms || !Array.isArray(candidate.cases)) {
        throw new Error("JSON must contain 'resources.operating_rooms' and 'cases' arrays.");
      }
      onImportJson(candidate);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Invalid JSON file");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Action Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 1. Start Custom Hospital */}
        <Glass variant="regular" style={{ borderRadius: 24, padding: 22 }}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <Plus className="h-4 w-4" />
            Custom Hospital Data
          </div>
          <h2 className="mt-2 text-base font-bold">Build Your Own Schedule</h2>
          <p className="mt-1 text-xs text-slate-400">
            Enter your hospital&apos;s actual Operating Rooms, Surgeons, Equipment, ICU beds, and Surgical Cases — then optimize with CP-SAT.
          </p>
          <div className="mt-4 space-y-2.5">
            <Input
              aria-label="New hospital scenario name"
              size="md"
              placeholder="Hospital plan name..."
              value={customName}
              onValueChange={setCustomName}
            />
            <Button
              variant="filled"
              size="md"
              icon={<Plus />}
              style={{ width: "100%" }}
              onClick={() => onStartCustom(customName.trim() || "Custom Hospital Plan")}
            >
              Start Custom Hospital Plan
            </Button>
          </div>
        </Glass>

        {/* 2. Import JSON */}
        <Glass variant="regular" style={{ borderRadius: 24, padding: 22 }}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <FileUp className="h-4 w-4" />
            Import Real Dataset
          </div>
          <h2 className="mt-2 text-base font-bold">Upload Hospital JSON</h2>
          <p className="mt-1 text-xs text-slate-400">
            Import a full SurgFlow scenario JSON file exported from your EHR/HIS pipeline or a previous session, customize it, and solve.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
          <div className="mt-4 space-y-2">
            <Button
              size="md"
              icon={<FileUp />}
              style={{ width: "100%" }}
              onClick={() => fileInputRef.current?.click()}
            >
              Select JSON File
            </Button>
            {importError && (
              <p className="text-xs text-rose-400">{importError}</p>
            )}
          </div>
        </Glass>

        {/* 3. Synthetic Benchmark Template */}
        <Glass variant="regular" style={{ borderRadius: 24, padding: 22 }}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-400">
            <Sparkles className="h-4 w-4" />
            High-Scale Template
          </div>
          <h2 className="mt-2 text-base font-bold">Generate Benchmark Hospital</h2>
          <p className="mt-1 text-xs text-slate-400">
            Generate a parameterized 6–18 OR hospital (65–300 cases) as a starting template, then add or edit any rooms and cases manually.
          </p>
          <div className="mt-4">
            <Button
              size="md"
              tint="#a78bfa"
              icon={<Sparkles />}
              style={{ width: "100%" }}
              onClick={onOpenTemplateBuilder}
            >
              Open Template Generator
            </Button>
          </div>
        </Glass>
      </div>

      {/* Active Workspace Banner */}
      {activeScenario && (
        <Glass variant="regular" style={{ borderRadius: 24, padding: 20 }}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Active Workspace Loaded
              </div>
              <div className="mt-1 text-base font-bold">{activeScenario.name}</div>
              <div className="mt-1 font-mono text-xs text-slate-400">
                {activeScenario.scenario_id || "Unsaved Draft"} ·{" "}
                {activeScenario.resources.operating_rooms.length} ORs ·{" "}
                {activeScenario.resources.surgeons.length} Surgeons ·{" "}
                {activeScenario.cases.length} Surgical Cases ·{" "}
                {activeScenario.resources.icu_bed_capacity} ICU Beds
              </div>
            </div>
            <Button variant="filled" icon={<ArrowRight />} onClick={onGoToSetup}>
              Configure Hospital &amp; Cases
            </Button>
          </div>
        </Glass>
      )}

      {/* Saved Scenarios in MongoDB */}
      <Glass variant="regular" style={{ borderRadius: 24, padding: 22 }}>
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold">Saved Hospital Scenarios (MongoDB + MinIO)</h3>
          </div>
          <Button size="sm" loading={loadingList} onClick={onRefreshList}>
            Refresh
          </Button>
        </div>

        {savedScenarios.length === 0 ? (
          <p className="mt-4 text-xs text-slate-400">
            No scenarios saved in MongoDB yet. Start a custom hospital plan or generate a template above.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {savedScenarios.map((item) => (
              <div
                key={item.scenario_id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4"
              >
                <div>
                  <div className="truncate text-sm font-semibold">{item.name}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {item.scenario_id}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-slate-300">
                    <span className="rounded bg-white/10 px-2 py-0.5">{item.num_ors} ORs</span>
                    <span className="rounded bg-white/10 px-2 py-0.5">{item.num_surgeons} Surg</span>
                    <span className="rounded bg-white/10 px-2 py-0.5">{item.num_cases} Cases</span>
                    <span className="rounded bg-white/10 px-2 py-0.5">{item.icu_bed_capacity} ICU</span>
                  </div>
                </div>
                <Button
                  size="sm"
                  icon={<FolderOpen />}
                  loading={busyAction}
                  onClick={() => onLoadSaved(item.scenario_id)}
                >
                  Open &amp; Edit
                </Button>
              </div>
            ))}
          </div>
        )}
      </Glass>
    </div>
  );
}
