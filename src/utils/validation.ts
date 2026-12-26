import { z } from 'zod';

export const MIN_AMOUNT_ML = 1;
export const MAX_AMOUNT_ML = 10000;
export const MAX_NOTE_LENGTH = 120;
export const MAX_DAILY_NOTE_LENGTH = 240;
export const MAX_POD_NAME_LENGTH = 60;

export const amountMlSchema = z
  .number({ message: 'Inserisci un numero valido.' })
  .int({ message: 'Inserisci un numero intero di ml.' })
  .min(MIN_AMOUNT_ML, { message: `Inserisci almeno ${MIN_AMOUNT_ML} ml.` })
  .max(MAX_AMOUNT_ML, { message: `Massimo ${MAX_AMOUNT_ML} ml per singola registrazione.` });

export const noteSchema = z
  .string()
  .trim()
  .max(MAX_NOTE_LENGTH, { message: `Massimo ${MAX_NOTE_LENGTH} caratteri.` })
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null));

export const dailyNoteSchema = z
  .string()
  .trim()
  .max(MAX_DAILY_NOTE_LENGTH, { message: `Massimo ${MAX_DAILY_NOTE_LENGTH} caratteri.` });

export const podNameSchema = z
  .string()
  .trim()
  .max(MAX_POD_NAME_LENGTH, { message: `Massimo ${MAX_POD_NAME_LENGTH} caratteri.` })
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null));

export const ratingSchema = z
  .number()
  .int()
  .min(1)
  .max(5)
  .optional()
  .nullable();

export const uuidSchema = z.string().uuid({ message: 'Identificativo non valido.' });

export const isoTimestampSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Orario non valido.' });

export const createLogSchema = z.object({
  amount_ml: amountMlSchema,
  note: noteSchema,
  logged_at: isoTimestampSchema.optional(),
  client_request_id: uuidSchema.optional(),
  link_to_pod: z.boolean().optional(),
  pod_id: uuidSchema.optional(),
});

export const updateLogSchema = z
  .object({
    amount_ml: amountMlSchema.optional(),
    note: noteSchema,
    logged_at: isoTimestampSchema.optional(),
    pod_id: uuidSchema.optional(),
  })
  .refine(
    (data) =>
      data.amount_ml !== undefined ||
      data.note !== undefined ||
      data.logged_at !== undefined ||
      data.pod_id !== undefined,
    { message: 'Nessuna modifica specificata.' }
  );

export const changePodSchema = z.object({
  name: podNameSchema,
  prev_rating: ratingSchema,
  prev_note: z
    .string()
    .trim()
    .max(240)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
});

export const updatePodSchema = z
  .object({
    name: z
      .string({ message: 'Inserisci il nome del pod.' })
      .trim()
      .min(1, { message: 'Il nome del pod non può essere vuoto.' })
      .max(MAX_POD_NAME_LENGTH, { message: `Massimo ${MAX_POD_NAME_LENGTH} caratteri.` })
      .optional(),
    rating: ratingSchema,
    note: z
      .string()
      .trim()
      .max(240)
      .optional()
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
  })
  .refine((d) => d.name !== undefined || d.rating !== undefined || d.note !== undefined, {
    message: 'Nessuna modifica specificata.',
  });

export const updatePreferencesSchema = z.object({
  display_name: z.string().trim().max(60).optional(),
  daily_goal_ml: z.number().int().min(250).max(10000).optional(),
  bottle_ml: z.number().int().min(100).max(3000).optional(),
  quick_amounts: z
    .array(z.number().int().min(10).max(5000))
    .min(2)
    .max(6)
    .optional(),
  day_start_hour: z.number().int().min(0).max(22).optional(),
  day_end_hour: z.number().int().min(1).max(23).optional(),
  pod_target_ml: z.number().int().min(500).max(20000).optional(),
});

export const inventoryUpsertSchema = z.object({
  flavor_name: z
    .string()
    .trim()
    .min(1, { message: 'Inserisci il nome del gusto.' })
    .max(MAX_POD_NAME_LENGTH, { message: `Massimo ${MAX_POD_NAME_LENGTH} caratteri.` }),
  quantity: z.number().int().min(0).max(999),
});

export function parseAmountInput(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) {
    return { ok: false, error: 'Inserisci la quantità in ml.' };
  }
  if (!/^\d+$/.test(cleaned)) {
    return { ok: false, error: 'Inserisci solo un numero intero positivo (es. 350).' };
  }
  const num = Number(cleaned);
  const parsed = amountMlSchema.safeParse(num);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Quantità non valida.' };
  }
  return { ok: true, value: parsed.data };
}

export function formatMl(ml: number): string {
  return `${Math.round(ml).toLocaleString('it-IT')} ml`;
}

export function formatLiters(ml: number): string {
  const liters = ml / 1000;
  return `${liters.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
}
