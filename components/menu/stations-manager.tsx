"use client";

import { useState } from "react";
import { ChefHat, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { StatusBadge } from "@/components/shared/status-badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { deleteStationAction, saveStationAction } from "@/lib/menu/actions";
import { dishCount, nameList } from "@/lib/menu/format";
import { moveLimits } from "@/lib/menu/sort";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { MoveButtons } from "./move-buttons";

export interface StationItem {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  dish_count: number;
  dish_names: string[];
}

/** Common stations for a café or quick-service kitchen, added with one tap. */
const SUGGESTIONS = ["Kitchen", "Coffee bar", "Grill", "Fryer", "Tandoor", "Bar", "Desserts"];

type Editing = { station: StationItem | null; name?: string } | null;

export function StationsManager({ stations, canManage }: { stations: StationItem[]; canManage: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const { run, pending } = useAction();
  const rows = stations.map((s) => ({ id: s.id, name: s.name, sort: s.sort_order }));
  const taken = new Set(stations.map((s) => s.name.toLowerCase()));
  const suggestions = SUGGESTIONS.filter((s) => !taken.has(s.toLowerCase()));

  function quickAdd(name: string) {
    run(() => saveStationAction({ name, is_active: true }), {
      success: `${name} added`,
      onSuccess: () => router.refresh(),
    });
  }

  function remove(station: StationItem) {
    return new Promise<boolean>((resolve) => {
      run(() => deleteStationAction({ id: station.id }), {
        success: `${station.name} deleted`,
        onSuccess: () => {
          resolve(true);
          router.refresh();
        },
        onError: () => resolve(false),
      });
    });
  }

  const newButton = canManage ? (
    <Button variant="brand" onClick={() => setEditing({ station: null })}>
      <Plus aria-hidden /> New station
    </Button>
  ) : null;

  return (
    <>
      {stations.length === 0 ? (
        <EmptyState
          icon={ChefHat}
          title="No kitchen stations yet"
          description={
            canManage
              ? "With one kitchen you don't need any. Add stations when different people make different things."
              : "Stations added by the owner or manager will show up here."
          }
          action={newButton ?? undefined}
        />
      ) : (
        <>
          {canManage ? <div className="mb-4">{newButton}</div> : null}
          <ul className="divide-y rounded-xl border bg-card">
            {stations.map((s) => {
              const limits = moveLimits(rows, s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {s.name}
                      {s.is_active ? null : <StatusBadge tone="gray" label="Switched off" />}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {s.dish_count > 0 ? `${dishCount(s.dish_count)}: ${nameList(s.dish_names)}` : "No dishes yet. Pick this station in the dish editor."}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex items-center gap-1">
                      <MoveButtons kind="station" id={s.id} name={s.name} canUp={limits.up} canDown={limits.down} />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 sm:size-9"
                        aria-label={`Edit ${s.name}`}
                        onClick={() => setEditing({ station: s })}
                      >
                        <Pencil />
                      </Button>
                      <ConfirmDialog
                        trigger={
                          <Button variant="ghost" size="icon" className="size-11 sm:size-9" aria-label={`Delete ${s.name}`}>
                            <Trash2 />
                          </Button>
                        }
                        title={`Delete ${s.name}?`}
                        description={
                          s.dish_count > 0
                            ? `${dishCount(s.dish_count)} will have no station, so they show on every kitchen screen. To pause the station instead, switch it off.`
                            : "No dishes use it. Items already sent to the kitchen are not affected."
                        }
                        confirmLabel="Delete station"
                        destructive
                        onConfirm={() => remove(s)}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {canManage && suggestions.length > 0 ? (
        <div className="mt-5">
          <p className="text-sm font-medium">Quick add</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((name) => (
              <Button key={name} variant="outline" size="sm" className="h-11 sm:h-9" disabled={pending} onClick={() => quickAdd(name)}>
                <Plus aria-hidden /> {name}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {canManage && editing ? (
        <StationDialog
          key={editing.station?.id ?? "new"}
          station={editing.station}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

function StationDialog({ station, onClose, onSaved }: { station: StationItem | null; onClose: () => void; onSaved: () => void }) {
  const { run, pending } = useAction();
  const [name, setName] = useState(station?.name ?? "");
  const [active, setActive] = useState(station?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Station name is required");
      return;
    }
    run(() => saveStationAction({ id: station?.id ?? null, name, is_active: active }), {
      success: station ? "Station saved" : "Station added",
      silentError: true,
      onSuccess: onSaved,
      onError: (message, fieldErrors) => setError(fieldErrors?.name?.[0] ?? message),
    });
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent>
        <form onSubmit={save} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{station ? "Edit station" : "New station"}</DialogTitle>
            <DialogDescription>A place in the kitchen that makes some of the dishes, like Coffee bar or Grill.</DialogDescription>
          </DialogHeader>
          <Field label="Station name" htmlFor="station-name" required error={error}>
            <Input
              id="station-name"
              value={name}
              maxLength={40}
              autoFocus
              placeholder="e.g. Coffee bar"
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <div className="flex min-h-11 items-start justify-between gap-3">
            <label htmlFor="station-active" className="text-sm font-medium">
              Switched on
              <span className="block text-xs font-normal text-muted-foreground">
                Off: the station leaves the kitchen screen&apos;s station list. Its dishes still show under All stations.
              </span>
            </label>
            <Switch id="station-active" checked={active} onCheckedChange={setActive} className="mt-0.5" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <SubmitButton pending={pending}>{station ? "Save" : "Add station"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
