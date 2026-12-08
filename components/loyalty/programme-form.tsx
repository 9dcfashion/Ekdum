"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "@/components/parties/form-utils";
import { Field } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveProgrammeAction } from "@/lib/loyalty/actions";
import { earnExample, expiryRule } from "@/lib/loyalty/format";
import {
  EXPIRY_MONTHS_MAX,
  EXPIRY_MONTHS_MIN,
  POINTS_PER_100_MAX,
  POINTS_PER_100_MIN,
  programmeSchema,
  type ProgrammeData,
  type ProgrammeInput,
} from "@/lib/loyalty/schema";
import type { LoyaltyProgramme } from "@/lib/loyalty/types";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";

function wholeIn(value: unknown, min: number, max: number): number | null {
  const n = Number(String(value ?? "").trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** On/off, points for every ₹100 and the expiry rule, with a worked example. */
export function ProgrammeForm({ programme }: { programme: LoyaltyProgramme }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const form = useForm<ProgrammeInput, unknown, ProgrammeData>({
    resolver: zodResolver(programmeSchema),
    defaultValues: {
      enabled: programme.enabled,
      points_per_100: String(programme.points_per_100),
      expiry_months: String(programme.expiry_months),
    },
  });
  const { errors } = form.formState;
  const [enabled, perHundred, months] = useWatch({
    control: form.control,
    name: ["enabled", "points_per_100", "expiry_months"],
  });
  const rate = wholeIn(perHundred, POINTS_PER_100_MIN, POINTS_PER_100_MAX);
  const expiry = wholeIn(months, EXPIRY_MONTHS_MIN, EXPIRY_MONTHS_MAX);

  const onSubmit = form.handleSubmit((values) =>
    run(() => saveProgrammeAction(values), {
      success: values.enabled ? "Reward points are on" : "Saved. Reward points are off.",
      onSuccess: () => router.refresh(),
      onError: (_e, fieldErrors) => applyFieldErrors(form.setError, fieldErrors),
    }),
  );

  return (
    <form noValidate onSubmit={onSubmit} className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Reward points</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Guests earn points on every bill paid with their phone number, and spend them on free dishes.
          </p>
        </div>
        <Controller
          control={form.control}
          name="enabled"
          render={({ field }) => (
            <label className="flex h-11 shrink-0 cursor-pointer items-center gap-2 text-sm font-medium">
              <span>{field.value ? "On" : "Off"}</span>
              <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Reward points on" />
            </label>
          )}
        />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Points for every ₹100" htmlFor="loyalty-rate" required error={errors.points_per_100?.message}>
          <Input
            id="loyalty-rate"
            type="number"
            inputMode="numeric"
            min={POINTS_PER_100_MIN}
            max={POINTS_PER_100_MAX}
            className="tabular h-11 max-w-32 sm:h-10"
            aria-invalid={!!errors.points_per_100}
            {...form.register("points_per_100")}
          />
        </Field>
        <Field
          label="Points expire after"
          htmlFor="loyalty-expiry"
          required
          error={errors.expiry_months?.message}
          hint="Counted from the guest's last visit with points."
        >
          <div className="flex items-center gap-2">
            <Input
              id="loyalty-expiry"
              type="number"
              inputMode="numeric"
              min={EXPIRY_MONTHS_MIN}
              max={EXPIRY_MONTHS_MAX}
              className="tabular h-11 max-w-24 sm:h-10"
              aria-invalid={!!errors.expiry_months}
              {...form.register("expiry_months")}
            />
            <span className="text-sm text-muted-foreground">months without a visit</span>
          </div>
        </Field>
      </div>

      <div className="mt-4 rounded-lg bg-muted/60 px-3 py-2.5 text-sm" aria-live="polite">
        {rate ? <p>{earnExample(rate)}</p> : <p className="text-muted-foreground">Enter the points for every ₹100.</p>}
        {expiry ? <p className="text-muted-foreground">{expiryRule(expiry)}</p> : null}
        {!enabled ? <p className="mt-1 text-muted-foreground">Points are off: bills earn nothing until you switch them on.</p> : null}
      </div>

      <div className="mt-4 flex justify-end">
        <SubmitButton pending={pending} pendingText="Saving…" className="h-11">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}
