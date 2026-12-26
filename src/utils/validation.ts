import { z } from 'zod';

export const MIN_AMOUNT_ML = 1;
export const MAX_AMOUNT_ML = 10000;
export const MAX_NOTE_LENGTH = 120;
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

export const podNameSchema = z
  .string()
  .trim()
  .max(MAX_POD_NAME_LENGTH, { message: `Massimo ${MAX_POD_NAME_LENGTH} caratteri.` })
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null));

export const uuidSchema = z.string().uuid({ message: 'Identificativo non valido.' });

export const isoTimestampSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Orario non valido.' });

export const createLogSchema = z.object({
  amount_ml: amountMlSchema,
  note: noteSchema,
  logged_at: isoTimestampSchema.optional(),
  client_request_id: uuidSchema.optional(),
});

export const updateLogSchema = z
  .object({
    amount_ml: amountMlSchema.optional(),
    note: noteSchema,
    logged_at: isoTimestampSchema.optional(),
  })
  .refine(
    (data) =>
      data.amount_ml !== undefined ||
      data.note !== undefined ||
      data.logged_at !== undefined,
    { message: 'Nessuna modifica specificata.' }
  );

export const changePodSchema = z.object({
  name: podNameSchema,
});

export const updatePodSchema = z.object({
  name: z
    .string({ message: 'Inserisci il nome del pod.' })
    .trim()
    .min(1, { message: 'Il nome del pod non può essere vuoto.' })
    .max(MAX_POD_NAME_LENGTH, { message: `Massimo ${MAX_POD_NAME_LENGTH} caratteri.` }),
});

/**
 * Converte il testo digitato dall'utente in una quantità valida in ml.
 */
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
