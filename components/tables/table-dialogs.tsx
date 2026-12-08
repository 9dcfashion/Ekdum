"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "@/components/parties/form-utils";
import { CheckRow } from "@/components/settings/section";
import { Field, NativeSelect } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addTablesAction, saveAreaAction, saveTableAction } from "@/lib/tables/actions";
import {
  AREA_NAME_MAX,
  MAX_BULK_TABLES,
  MAX_SEATS,
  TABLE_NAME_MAX,
  bulkPreview,
  bulkTableNames,
  nameKey,
  nextTableNumber,
} from "@/lib/tables/names";
import type { SetupArea, SetupTable } from "@/lib/tables/types";
import { useAction } from "@/lib/use-action";
import {
  areaSchema,
  bulkTablesSchema,
  tableSchema,
  type AreaData,
  type AreaInput,
  type BulkTablesData,
  type BulkTablesInput,
  type TableData,
  type TableInput,
} from "@/lib/validation/tables";

const BIG = "h-11 sm:h-10";

function AreaSelect({ id, areas, ...props }: { id: string; areas: SetupArea[] } & React.ComponentProps<"select">) {
  return (
    <NativeSelect id={id} className={BIG} {...props}>
      <option value="">No area</option>
      {areas.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
          {a.is_active ? "" : " (off)"}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Add or rename an area (Indoor, Terrace…), or switch it off. */
export function AreaDialog({
  outletId,
  area,
  onClose,
  onSaved,
}: {
  outletId: string;
  /** Null → adding. */
  area: SetupArea | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { run, pending } = useAction();
  const form = useForm<AreaInput, unknown, AreaData>({
    resolver: zodResolver(areaSchema),
    defaultValues: { id: area?.id, outlet_id: outletId, name: area?.name ?? "", is_active: area?.is_active ?? true },
  });
  const { errors } = form.formState;

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{area ? `Edit ${area.name}` : "Add an area"}</DialogTitle>
          <DialogDescription>Group tables by where they are, like Indoor, Terrace or AC hall.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={form.handleSubmit((values) =>
            run(() => saveAreaAction(values), {
              success: area ? "Area saved" : `${values.name} added`,
              onSuccess: onSaved,
              onError: (_e, fieldErrors) => applyFieldErrors(form.setError, fieldErrors),
            }),
          )}
        >
          <Field label="Area name" htmlFor="area-name" required error={errors.name?.message}>
            <Input id="area-name" autoFocus maxLength={AREA_NAME_MAX} placeholder="e.g. Terrace" className={BIG} {...form.register("name")} />
          </Field>
          {area ? (
            <CheckRow
              title="In use"
              hint="Switch off an area you have closed for now (for example the terrace in the monsoon). Its tables stay."
              {...form.register("is_active")}
            />
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className={BIG} disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <SubmitButton pending={pending} className={BIG}>
              {area ? "Save area" : "Add area"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Add one table or change one. */
export function TableDialog({
  outletId,
  table,
  areas,
  defaultAreaId,
  onClose,
  onSaved,
}: {
  outletId: string;
  /** Null → adding. */
  table: SetupTable | null;
  areas: SetupArea[];
  defaultAreaId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { run, pending } = useAction();
  const form = useForm<TableInput, unknown, TableData>({
    resolver: zodResolver(tableSchema),
    defaultValues: {
      id: table?.id,
      outlet_id: outletId,
      name: table?.name ?? "",
      seats: String(table?.seats ?? 4),
      area_id: table ? (table.area_id ?? "") : (defaultAreaId ?? ""),
      is_active: table?.is_active ?? true,
    },
  });
  const { errors } = form.formState;

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{table ? `Edit table ${table.name}` : "Add a table"}</DialogTitle>
          <DialogDescription>
            {table ? "Its QR code stays the same, so printed codes keep working." : "It gets its own QR code. Print it from Print QR codes."}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={form.handleSubmit((values) =>
            run(() => saveTableAction(values), {
              success: table ? "Table saved" : `Table ${values.name} added`,
              onSuccess: onSaved,
              onError: (_e, fieldErrors) => applyFieldErrors(form.setError, fieldErrors),
            }),
          )}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Table name" htmlFor="table-name" required error={errors.name?.message} hint="Short, as staff say it: T4, 12, Patio 2">
              <Input id="table-name" autoFocus maxLength={TABLE_NAME_MAX} className={BIG} {...form.register("name")} />
            </Field>
            <Field label="Seats" htmlFor="table-seats" required error={errors.seats?.message}>
              <Input id="table-seats" type="number" inputMode="numeric" min={1} max={MAX_SEATS} className={`${BIG} tabular`} {...form.register("seats")} />
            </Field>
          </div>
          <Field label="Area" htmlFor="table-area" error={errors.area_id?.message}>
            <AreaSelect id="table-area" areas={areas} {...form.register("area_id")} />
          </Field>
          {table ? (
            <CheckRow
              title="In use"
              hint="A switched-off table is hidden from the orders board and cannot take new orders. Switch it on again any time."
              {...form.register("is_active")}
            />
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" className={BIG} disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <SubmitButton pending={pending} className={BIG}>
              {table ? "Save table" : "Add table"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Add T1–T10": many tables at once. Names that already exist are skipped. */
export function BulkTablesDialog({
  outletId,
  areas,
  existingNames,
  defaultAreaId,
  onClose,
  onSaved,
}: {
  outletId: string;
  areas: SetupArea[];
  existingNames: string[];
  defaultAreaId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { run, pending } = useAction();
  const form = useForm<BulkTablesInput, unknown, BulkTablesData>({
    resolver: zodResolver(bulkTablesSchema),
    defaultValues: {
      outlet_id: outletId,
      prefix: "T",
      start: String(nextTableNumber(existingNames, "T")),
      count: "10",
      seats: "4",
      area_id: defaultAreaId ?? "",
    },
  });
  const { errors } = form.formState;
  const [prefix, start, count] = useWatch({ control: form.control, name: ["prefix", "start", "count"] });

  const startN = Number(start);
  const countN = Number(count);
  const valid = Number.isInteger(startN) && startN >= 1 && Number.isInteger(countN) && countN >= 1 && countN <= MAX_BULK_TABLES;
  const names = valid ? bulkTableNames(prefix ?? "", startN, countN) : [];
  const taken = new Set(existingNames.map(nameKey));
  const skipped = names.filter((n) => taken.has(nameKey(n)));
  const adding = names.length - skipped.length;

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add tables</DialogTitle>
          <DialogDescription>Add all your tables in one go. Each one gets its own QR code.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={form.handleSubmit((values) =>
            run(() => addTablesAction(values), {
              success: (r) => (r.skipped ? `Added ${r.added} tables. Skipped ${r.skipped}: they already exist.` : `Added ${r.added} tables`),
              onSuccess: onSaved,
              onError: (_e, fieldErrors) => applyFieldErrors(form.setError, fieldErrors),
            }),
          )}
        >
          <div className="grid grid-cols-3 gap-3">
            <Field label="Starts with" htmlFor="bulk-prefix" error={errors.prefix?.message}>
              <Input
                id="bulk-prefix"
                maxLength={12}
                placeholder="T"
                autoComplete="off"
                className={BIG}
                {...form.register("prefix", {
                  onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                    if (!form.getFieldState("start").isDirty) form.setValue("start", String(nextTableNumber(existingNames, e.target.value)));
                  },
                })}
              />
            </Field>
            <Field label="From" htmlFor="bulk-start" required error={errors.start?.message}>
              <Input id="bulk-start" type="number" inputMode="numeric" min={1} className={`${BIG} tabular`} {...form.register("start")} />
            </Field>
            <Field label="How many" htmlFor="bulk-count" required error={errors.count?.message}>
              <Input
                id="bulk-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_BULK_TABLES}
                autoFocus
                className={`${BIG} tabular`}
                {...form.register("count")}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Seats at each" htmlFor="bulk-seats" required error={errors.seats?.message}>
              <Input id="bulk-seats" type="number" inputMode="numeric" min={1} max={MAX_SEATS} className={`${BIG} tabular`} {...form.register("seats")} />
            </Field>
            <Field label="Area" htmlFor="bulk-area" error={errors.area_id?.message}>
              <AreaSelect id="bulk-area" areas={areas} {...form.register("area_id")} />
            </Field>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm" aria-live="polite">
            {names.length === 0 ? (
              <span className="text-muted-foreground">Enter where to start and how many.</span>
            ) : adding === 0 ? (
              <span className="text-destructive">All of these tables already exist. Start from a higher number.</span>
            ) : (
              <>
                Adds <span className="font-medium">{adding}</span> {adding === 1 ? "table" : "tables"}:{" "}
                <span className="tabular font-medium">{bulkPreview(names.filter((n) => !taken.has(nameKey(n))))}</span>
                {skipped.length ? (
                  <span className="block text-xs text-muted-foreground">
                    Skips {bulkPreview(skipped)}: {skipped.length === 1 ? "it already exists" : "they already exist"}.
                  </span>
                ) : null}
              </>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className={BIG} disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <SubmitButton pending={pending} disabled={names.length > 0 && adding === 0} className={BIG}>
              {adding > 0 ? `Add ${adding} ${adding === 1 ? "table" : "tables"}` : "Add tables"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
