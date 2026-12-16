import { useState } from "react";
import { Button, Glass, SegmentedControl } from "glisse";
import { Activity } from "lucide-react";
import { ResourceAnalyticsPanel } from "../components/ResourceAnalyticsPanel";
import { RiskAnalyticsPanel } from "../components/RiskAnalyticsPanel";
import type {
  MonteCarloConfig,
  Scenario,
  ScheduledCase,
  SimulationResult,
} from "../types";

interface AnalyticsPageProps {
  scenario: Scenario | null;
  scheduledCases: ScheduledCase[];
  simulation: SimulationResult | null;
  monteCarloConfig: MonteCarloConfig;
  onChangeMonteCarloConfig: (next: MonteCarloConfig) => void;
  onRunMonteCarlo: () => void;
  busyAction: boolean;
}

export function AnalyticsPage({
  scenario,
  scheduledCases,
  simulation,
  monteCarloConfig,
  onChangeMonteCarloConfig,
  onRunMonteCarlo,
  busyAction,
}: AnalyticsPageProps) {
  const [subTab, setSubTab] = useState<string>("MONTE_CARLO");

  return (
    <div className="space-y-5">
      <Glass variant="regular" style={{ borderRadius: 24, padding: 18 }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={subTab === "MONTE_CARLO" ? "filled" : "glass"}
              size="md"
              onClick={() => setSubTab("MONTE_CARLO")}
            >
              Monte Carlo Risk
            </Button>
            <Button
              variant={subTab === "RESOURCES" ? "filled" : "glass"}
              size="md"
              onClick={() => setSubTab("RESOURCES")}
            >
              Resources &amp; Waitlist
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              aria-label="Monte Carlo iterations"
              size="sm"
              value={String(monteCarloConfig.iterations)}
              onValueChange={(v) =>
                onChangeMonteCarloConfig({ ...monteCarloConfig, iterations: Number(v) })
              }
              items={[
                { value: "250", label: "250" },
                { value: "500", label: "500" },
                { value: "1000", label: "1K" },
                { value: "2000", label: "2K" },
              ]}
            />
            <Button
              variant="filled"
              tint="#8b5cf6"
              size="md"
              icon={<Activity />}
              loading={busyAction}
              disabled={!scheduledCases.length}
              onClick={onRunMonteCarlo}
            >
              Run Monte Carlo ({monteCarloConfig.iterations})
            </Button>
          </div>
        </div>
      </Glass>

      {subTab === "MONTE_CARLO" ? (
        <RiskAnalyticsPanel simulation={simulation} />
      ) : (
        <ResourceAnalyticsPanel scenario={scenario} scheduledCases={scheduledCases} />
      )}
    </div>
  );
}
