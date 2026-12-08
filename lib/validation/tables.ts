import { z } from "zod";
import {
  AREA_NAME_MAX,
  MAX_BULK_TABLES,
  MAX_SEATS,
  TABLE_NAME_MAX,
  bulkTableNames,
  cleanName,
  cleanPrefix,
} from "@/lib/tables/names";
import { uuid, uuidOptional } from "./common";

/**
 * Dining areas and tables of a restaurant outlet (/app/tables). Shared by the
 * forms on that screen and lib/tables/actions.ts.
 */

/** A whole number from a number or a form string, within [min, max]. */
const wholeNumber = (min: number, max: number, message: string) =>
  z.union([z.number(), z.string()]).transform((v, ctx) => {
    const s = String(v).trim();
    const n = Number(s);
    if (s === "" || !Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return n;
  });

export const seatsField = wholeNumber(1, MAX_SEATS, `Seats must be between 1 and ${MAX_SEATS}`);

const name = (label: string, max: number) =>
  z
    .string({ message: `${label} is required` })
    .transform(cleanName)
    .pipe(z.string().min(1, `${label} is required`).max(max, `Keep the ${label.toLowerCase()} under ${max + 1} characters`));

export const areaSchema = z.object({
  /** Set when editing. */
  id: uuid.optional(),
  outlet_id: uuid,
  name: name("Area name", AREA_NAME_MAX),
  is_active: z.boolean().default(true),
});
export type AreaInput = z.input<typeof areaSchema>;
export type AreaData = z.output<typeof areaSchema>;

export const tableSchema = z.object({
  /** Set when editing. */
  id: uuid.optional(),
  outlet_id: uuid,
  name: name("Table name", TABLE_NAME_MAX),
  seats: seatsField,
  area_id: uuidOptional,
  is_active: z.boolean().default(true),
});
export type TableInput = z.input<typeof tableSchema>;
export type TableData = z.output<typeof tableSchema>;

/** "Add T1–T10": a prefix, the first number and how many. */
export const bulkTablesSchema = z
  .object({
    outlet_id: uuid,
    prefix: z
      .string()
      .transform(cleanPrefix)
      .pipe(
        z
          .string()
          .max(12, "Keep the name start short (up to 12 characters)")
          .regex(/^[\p{L}\p{N} #/-]*$/u, "Use letters, numbers, spaces, # / or -"),
      ),
    start: wholeNumber(1, 9999, "Start from a number between 1 and 9999"),
    count: wholeNumber(1, MAX_BULK_TABLES, `Add between 1 and ${MAX_BULK_TABLES} tables at a time`),
    seats: seatsField,
    area_id: uuidOptional,
  })
  .superRefine((v, ctx) => {
    const names = bulkTableNames(v.prefix, v.start, v.count);
    const last = names[names.length - 1] ?? "";
    if (last.length > TABLE_NAME_MAX) {
      ctx.addIssue({
        code: "custom",
        path: ["prefix"],
        message: `"${last}" is longer than ${TABLE_NAME_MAX} characters. Use a shorter start.`,
      });
    }
  });
export type BulkTablesInput = z.input<typeof bulkTablesSchema>;
export type BulkTablesData = z.output<typeof bulkTablesSchema>;

export const moveSchema = z.object({ id: uuid, direction: z.enum(["up", "down"]) });
export const tableIdSchema = z.object({ id: uuid });
export const activeSchema = z.object({ id: uuid, is_active: z.boolean() });
