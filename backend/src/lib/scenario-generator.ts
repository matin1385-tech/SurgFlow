import crypto from "crypto";
import type {
  Anesthesiologist,
  DurationDistribution,
  EquipmentType,
  OperatingRoom,
  Scenario,
  Specialty,
  Surgeon,
  SurgicalCase,
} from "@/lib/types";

export interface GenerateScenarioInput {
  num_ors?: number;
  num_surgeons?: number;
  num_anesthesiologists?: number;
  num_cases?: number;
  c_arm_units?: number;
  laparoscopy_units?: number;
  da_vinci_units?: number;
  icu_bed_capacity?: number;
  icu_stay_window_min?: number;
  or_open_time_min?: number;
  or_close_time_min?: number;
  or_max_overtime_min?: number;
  seed?: number;
  scenario_name?: string;
}

interface ProcedureTemplate {
  name: string;
  specialty: Specialty;
  meanMin: number;
  cv: number;
  equipment: EquipmentType[];
  icuProb: number;
  priorityWeights: [number, number, number, number];
}

const PROCEDURE_CATALOG: Record<Specialty, ProcedureTemplate[]> = {
  GENERAL: [
    {
      name: "Laparoscopic Cholecystectomy",
      specialty: "GENERAL",
      meanMin: 65,
      cv: 0.22,
      equipment: ["LAPAROSCOPY_TOWER"],
      icuProb: 0.05,
      priorityWeights: [0.35, 0.35, 0.2, 0.1],
    },
    {
      name: "Inguinal Hernia Repair",
      specialty: "GENERAL",
      meanMin: 55,
      cv: 0.2,
      equipment: [],
      icuProb: 0.02,
      priorityWeights: [0.45, 0.35, 0.15, 0.05],
    },
    {
      name: "Robotic Colectomy",
      specialty: "GENERAL",
      meanMin: 140,
      cv: 0.26,
      equipment: ["DA_VINCI_ROBOT"],
      icuProb: 0.35,
      priorityWeights: [0.1, 0.25, 0.4, 0.25],
    },
    {
      name: "Laparoscopic Appendectomy",
      specialty: "GENERAL",
      meanMin: 50,
      cv: 0.24,
      equipment: ["LAPAROSCOPY_TOWER"],
      icuProb: 0.05,
      priorityWeights: [0.1, 0.2, 0.4, 0.3],
    },
    {
      name: "Whipple Pancreaticoduodenectomy",
      specialty: "GENERAL",
      meanMin: 230,
      cv: 0.28,
      equipment: [],
      icuProb: 0.9,
      priorityWeights: [0.05, 0.15, 0.35, 0.45],
    },
    {
      name: "Robotic Gastrectomy",
      specialty: "GENERAL",
      meanMin: 160,
      cv: 0.25,
      equipment: ["DA_VINCI_ROBOT"],
      icuProb: 0.55,
      priorityWeights: [0.05, 0.2, 0.45, 0.3],
    },
    {
      name: "Thyroidectomy",
      specialty: "GENERAL",
      meanMin: 85,
      cv: 0.19,
      equipment: [],
      icuProb: 0.08,
      priorityWeights: [0.3, 0.35, 0.25, 0.1],
    },
  ],
  CARDIAC: [
    {
      name: "Coronary Artery Bypass (CABG)",
      specialty: "CARDIAC",
      meanMin: 195,
      cv: 0.25,
      equipment: [],
      icuProb: 0.95,
      priorityWeights: [0.05, 0.15, 0.4, 0.4],
    },
    {
      name: "Aortic Valve Replacement",
      specialty: "CARDIAC",
      meanMin: 175,
      cv: 0.24,
      equipment: [],
      icuProb: 0.9,
      priorityWeights: [0.05, 0.2, 0.4, 0.35],
    },
    {
      name: "Mitral Valve Repair",
      specialty: "CARDIAC",
      meanMin: 185,
      cv: 0.26,
      equipment: [],
      icuProb: 0.92,
      priorityWeights: [0.05, 0.2, 0.35, 0.4],
    },
    {
      name: "Transcatheter Aortic Valve (TAVR)",
      specialty: "CARDIAC",
      meanMin: 95,
      cv: 0.21,
      equipment: ["C_ARM"],
      icuProb: 0.45,
      priorityWeights: [0.1, 0.25, 0.35, 0.3],
    },
    {
      name: "Pacemaker Implantation",
      specialty: "CARDIAC",
      meanMin: 70,
      cv: 0.18,
      equipment: ["C_ARM"],
      icuProb: 0.15,
      priorityWeights: [0.2, 0.35, 0.3, 0.15],
    },
  ],
  ORTHOPEDIC: [
    {
      name: "Total Knee Arthroplasty",
      specialty: "ORTHOPEDIC",
      meanMin: 100,
      cv: 0.2,
      equipment: ["C_ARM"],
      icuProb: 0.05,
      priorityWeights: [0.35, 0.4, 0.2, 0.05],
    },
    {
      name: "Total Hip Replacement",
      specialty: "ORTHOPEDIC",
      meanMin: 110,
      cv: 0.22,
      equipment: ["C_ARM"],
      icuProb: 0.1,
      priorityWeights: [0.3, 0.4, 0.25, 0.05],
    },
    {
      name: "Lumbar Spinal Fusion",
      specialty: "ORTHOPEDIC",
      meanMin: 155,
      cv: 0.27,
      equipment: ["C_ARM"],
      icuProb: 0.45,
      priorityWeights: [0.1, 0.25, 0.4, 0.25],
    },
    {
      name: "Rotator Cuff Arthroscopy",
      specialty: "ORTHOPEDIC",
      meanMin: 75,
      cv: 0.19,
      equipment: ["LAPAROSCOPY_TOWER"],
      icuProb: 0.02,
      priorityWeights: [0.45, 0.35, 0.15, 0.05],
    },
    {
      name: "Femoral Fracture ORIF",
      specialty: "ORTHOPEDIC",
      meanMin: 120,
      cv: 0.24,
      equipment: ["C_ARM"],
      icuProb: 0.2,
      priorityWeights: [0.05, 0.15, 0.4, 0.4],
    },
    {
      name: "ACL Reconstruction",
      specialty: "ORTHOPEDIC",
      meanMin: 80,
      cv: 0.18,
      equipment: [],
      icuProb: 0.02,
      priorityWeights: [0.45, 0.35, 0.15, 0.05],
    },
  ],
  NEURO: [
    {
      name: "Tumor Craniotomy",
      specialty: "NEURO",
      meanMin: 185,
      cv: 0.28,
      equipment: [],
      icuProb: 0.9,
      priorityWeights: [0.05, 0.15, 0.35, 0.45],
    },
    {
      name: "Cerebral Aneurysm Clipping",
      specialty: "NEURO",
      meanMin: 205,
      cv: 0.3,
      equipment: ["C_ARM"],
      icuProb: 0.95,
      priorityWeights: [0.05, 0.1, 0.35, 0.5],
    },
    {
      name: "Deep Brain Stimulation Implant",
      specialty: "NEURO",
      meanMin: 140,
      cv: 0.22,
      equipment: ["C_ARM"],
      icuProb: 0.5,
      priorityWeights: [0.15, 0.3, 0.35, 0.2],
    },
    {
      name: "Lumbar Microdiscectomy",
      specialty: "NEURO",
      meanMin: 90,
      cv: 0.22,
      equipment: ["C_ARM"],
      icuProb: 0.15,
      priorityWeights: [0.25, 0.35, 0.25, 0.15],
    },
    {
      name: "VP Shunt Placement",
      specialty: "NEURO",
      meanMin: 70,
      cv: 0.2,
      equipment: [],
      icuProb: 0.4,
      priorityWeights: [0.1, 0.25, 0.35, 0.3],
    },
  ],
};

const SURGEON_NAMES = [
  "Patel", "Chen", "Kowalski", "Alvarez", "Okafor",
  "Lindqvist", "Haddad", "Tanaka", "Bianchi", "Morales",
  "Singh", "Richter", "Khoury", "Novak", "Mercer",
  "Farahani", "Dubois", "Sato", "Vargas", "Ebrahim",
];

const ANESTH_NAMES = ["Kim", "Rossi", "Brooks", "Nair", "Gomez", "Fischer", "Hassan", "Park"];

// Mulberry32 deterministic PRNG
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function weightedPick<T>(rng: () => number, items: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function logNormalFromMeanCv(meanMinutes: number, cv: number): DurationDistribution {
  const sigmaSq = Math.log(1 + cv * cv);
  const sigma = Math.sqrt(sigmaSq);
  const mu = Math.log(meanMinutes) - 0.5 * sigmaSq;
  return {
    mu: Number(mu.toFixed(6)),
    sigma: Number(sigma.toFixed(6)),
  };
}

export function generateHospitalScenario(input: GenerateScenarioInput = {}): Scenario {
  const numOrs = input.num_ors ?? 10;
  const numSurgeons = input.num_surgeons ?? 28;
  const numAnesths = input.num_anesthesiologists ?? 8;
  const numCases = input.num_cases ?? 140;
  const cArmUnits = input.c_arm_units ?? 5;
  const lapUnits = input.laparoscopy_units ?? 5;
  const daVinciUnits = input.da_vinci_units ?? 2;
  const icuCap = input.icu_bed_capacity ?? 14;
  const icuWindow = input.icu_stay_window_min ?? 240;
  const openMin = input.or_open_time_min ?? 450;
  const closeMin = input.or_close_time_min ?? 1050;
  const maxOt = input.or_max_overtime_min ?? 180;
  const seed = input.seed ?? Math.floor(Math.random() * 100000);
  const rng = createRng(seed);

  const scenarioId = `scn-${crypto.randomBytes(5).toString("hex")}`;

  const specialtyProfiles: Specialty[][] = [
    ["GENERAL", "ORTHOPEDIC"],
    ["GENERAL", "CARDIAC"],
    ["ORTHOPEDIC", "NEURO"],
    ["CARDIAC", "GENERAL"],
    ["NEURO", "ORTHOPEDIC"],
    ["GENERAL", "ORTHOPEDIC", "NEURO"],
  ];

  const operatingRooms: OperatingRoom[] = Array.from({ length: numOrs }, (_, i) => ({
    id: `OR-${i + 1}`,
    name: `Operating Room ${i + 1}`,
    specialties: specialtyProfiles[i % specialtyProfiles.length],
    open_time_min: openMin,
    close_time_min: closeMin,
    max_overtime_min: maxOt,
    turnover_time_min: pick(rng, [20, 25, 30]),
  }));

  const allSpecialties: Specialty[] = ["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"];
  const surgeons: Surgeon[] = Array.from({ length: numSurgeons }, (_, i) => {
    const spec = allSpecialties[i % allSpecialties.length];
    const shiftStart = openMin + pick(rng, [0, 0, 30, 60]);
    const shiftEnd = Math.min(closeMin + maxOt, shiftStart + pick(rng, [540, 600, 660]));
    const suffix = i >= SURGEON_NAMES.length ? ` #${Math.floor(i / SURGEON_NAMES.length) + 1}` : "";
    return {
      id: `SURG-${String(i + 1).padStart(2, "0")}`,
      name: `Dr. ${SURGEON_NAMES[i % SURGEON_NAMES.length]}${suffix}`,
      specialty: spec,
      shift_start_min: shiftStart,
      shift_end_min: shiftEnd,
      max_daily_minutes: pick(rng, [420, 480, 540]),
      buffer_time_min: pick(rng, [10, 15, 20]),
    };
  });

  const anesthesiologists: Anesthesiologist[] = Array.from({ length: numAnesths }, (_, i) => {
    const suffix = i >= ANESTH_NAMES.length ? ` #${Math.floor(i / ANESTH_NAMES.length) + 1}` : "";
    return {
      id: `ANES-${String(i + 1).padStart(2, "0")}`,
      name: `Dr. ${ANESTH_NAMES[i % ANESTH_NAMES.length]}${suffix}`,
      shift_start_min: openMin,
      shift_end_min: closeMin + maxOt,
      max_daily_minutes: 600,
      buffer_time_min: 10,
    };
  });

  const surgeonsBySpec: Record<Specialty, Surgeon[]> = {
    GENERAL: [],
    CARDIAC: [],
    ORTHOPEDIC: [],
    NEURO: [],
  };
  for (const s of surgeons) {
    surgeonsBySpec[s.specialty].push(s);
  }

  const cases: SurgicalCase[] = Array.from({ length: numCases }, (_, i) => {
    const spec = weightedPick(
      rng,
      ["GENERAL", "ORTHOPEDIC", "CARDIAC", "NEURO"] as const,
      [0.35, 0.3, 0.18, 0.17]
    );
    const tmpl = pick(rng, PROCEDURE_CATALOG[spec]);
    const surg = pick(rng, surgeonsBySpec[spec]);
    const jittered = Math.max(
      30,
      Math.round((tmpl.meanMin * (0.85 + rng() * 0.3)) / 5) * 5
    );
    const priority = weightedPick(rng, [1, 2, 3, 4] as const, tmpl.priorityWeights);

    return {
      id: `CASE-${String(i + 1).padStart(3, "0")}`,
      patient_id: `PAT-${1000 + i}`,
      procedure_name: tmpl.name,
      priority,
      specialty: spec,
      surgeon_id: surg.id,
      required_equipment: [...tmpl.equipment],
      requires_icu: rng() < tmpl.icuProb,
      estimated_duration_min: jittered,
      duration_dist: logNormalFromMeanCv(jittered, tmpl.cv),
      is_emergency: false,
      arrival_time_min: null,
      max_wait_min: null,
    };
  });

  return {
    scenario_id: scenarioId,
    name: input.scenario_name ?? "Metro General Hospital — Daily OR Schedule",
    horizon_start_min: Math.max(0, openMin - 30),
    horizon_end_min: closeMin + maxOt + 30,
    resources: {
      operating_rooms: operatingRooms,
      surgeons,
      anesthesiologists,
      equipment_pools: [
        { equipment_type: "C_ARM", total_units: cArmUnits },
        { equipment_type: "LAPAROSCOPY_TOWER", total_units: lapUnits },
        { equipment_type: "DA_VINCI_ROBOT", total_units: daVinciUnits },
      ],
      icu_bed_capacity: icuCap,
      icu_stay_window_min: icuWindow,
    },
    cases,
  };
}
