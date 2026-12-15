import { z } from "zod";

const SpecialtyEnum = z.enum(["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"]);
const EquipmentEnum = z.enum(["C_ARM", "LAPAROSCOPY_TOWER", "DA_VINCI_ROBOT"]);

export const CustomScenarioSchema = z.object({
  scenario_id: z.string().min(1).optional(),
  name: z.string().min(1).max(160),
  horizon_start_min: z.number().int().min(0).max(1440).default(420),
  horizon_end_min: z.number().int().min(60).max(1680).default(1260),
  resources: z.object({
    operating_rooms: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          specialties: z.array(SpecialtyEnum).min(1),
          open_time_min: z.number().int().min(0).max(1440),
          close_time_min: z.number().int().min(0).max(1440),
          max_overtime_min: z.number().int().min(0).max(480),
          turnover_time_min: z.number().int().min(0).max(120),
        })
      )
      .min(1),
    surgeons: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          specialty: SpecialtyEnum,
          shift_start_min: z.number().int().min(0).max(1440),
          shift_end_min: z.number().int().min(0).max(1680),
          max_daily_minutes: z.number().int().min(60).max(960),
          buffer_time_min: z.number().int().min(0).max(90),
        })
      )
      .min(1),
    anesthesiologists: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          shift_start_min: z.number().int().min(0).max(1440),
          shift_end_min: z.number().int().min(0).max(1680),
          max_daily_minutes: z.number().int().min(60).max(960),
          buffer_time_min: z.number().int().min(0).max(60),
        })
      )
      .min(1),
    equipment_pools: z.array(
      z.object({
        equipment_type: EquipmentEnum,
        total_units: z.number().int().min(1).max(50),
      })
    ),
    icu_bed_capacity: z.number().int().min(1).max(200),
    icu_stay_window_min: z.number().int().min(30).max(1440).default(240),
  }),
  cases: z
    .array(
      z.object({
        id: z.string().min(1),
        patient_id: z.string().min(1),
        procedure_name: z.string().min(1),
        priority: z.number().int().min(1).max(5),
        specialty: SpecialtyEnum,
        surgeon_id: z.string().min(1),
        required_equipment: z.array(EquipmentEnum).default([]),
        requires_icu: z.boolean().default(false),
        estimated_duration_min: z.number().int().min(15).max(720),
        duration_dist: z.object({
          mu: z.number(),
          sigma: z.number().gt(0).max(1.5),
        }),
        is_emergency: z.boolean().default(false),
        arrival_time_min: z.number().int().min(0).max(1440).nullable().optional(),
        max_wait_min: z.number().int().min(0).max(480).nullable().optional(),
      })
    )
    .min(1),
});
