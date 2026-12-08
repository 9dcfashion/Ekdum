"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  Armchair,
  EyeOff,
  Eye,
  LayoutGrid,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Rows3,
  Trash2,
  Users,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { SubmitButton } from "@/components/shared/submit-button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ActionResult } from "@/lib/actions";
import {
  deleteAreaAction,
  deleteTableAction,
  moveAreaAction,
  moveTableAction,
  regenerateTableQrAction,
  setTableActiveAction,
} from "@/lib/tables/actions";
import type { SetupArea, SetupTable } from "@/lib/tables/types";
import { useAction } from "@/lib/use-action";
import { useAppRouter as useRouter } from "@/lib/use-app-router";
import { cn } from "@/lib/utils";
import { AreaDialog, BulkTablesDialog, TableDialog } from "./table-dialogs";

type DialogState =
  | { kind: "area"; area: SetupArea | null }
  | { kind: "table"; table: SetupTable | null; areaId: string | null }
  | { kind: "bulk"; areaId: string | null }
  | null;

interface ConfirmState {
  title: string;
  description: string;
  label: string;
  destructive?: boolean;
  success: string;
  action: () => Promise<ActionResult<unknown>>;
}

interface Group {
  key: string;
  area: SetupArea | null;
  tables: SetupTable[];
}

const ITEM = "min-h-11 gap-2";
/** Icon buttons: 44 px tap targets on phones, 40 px from the sm breakpoint up. */
const ICON = "size-11 sm:size-10";

/** Tables grouped by area, in area order; tables without a (known) area last. */
function groupTables(areas: SetupArea[], tables: SetupTable[]): Group[] {
  const known = new Set(areas.map((a) => a.id));
  const groups: Group[] = areas.map((area) => ({ key: area.id, area, tables: tables.filter((t) => t.area_id === area.id) }));
  const loose = tables.filter((t) => t.area_id === null || !known.has(t.area_id));
  if (loose.length > 0 || areas.length === 0) groups.push({ key: "none", area: null, tables: loose });
  return groups;
}

function seatsOf(tables: SetupTable[]): number {
  return tables.filter((t) => t.is_active).reduce((sum, t) => sum + t.seats, 0);
}

export function TablesManager({
  outletId,
  outletName,
  areas,
  tables,
}: {
  outletId: string;
  outletName: string;
  areas: SetupArea[];
  tables: SetupTable[];
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const groups = groupTables(areas, tables);
  const existingNames = tables.map((t) => t.name);
  const activeTables = tables.filter((t) => t.is_active);

  function saved() {
    setDialog(null);
    router.refresh();
  }

  function act<T>(action: () => Promise<ActionResult<T>>, success?: string) {
    run(action, { success, onSuccess: () => router.refresh() });
  }

  function runConfirm() {
    if (!confirm) return;
    run(confirm.action, {
      success: confirm.success,
      onSuccess: () => {
        setConfirm(null);
        router.refresh();
      },
    });
  }

  const addTablesButton = (
    <Button variant="brand" className="h-11 sm:h-10" onClick={() => setDialog({ kind: "bulk", areaId: null })}>
      <Plus aria-hidden /> Add tables
    </Button>
  );

  return (
    <div className="grid gap-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {activeTables.length === 0
            ? `No tables at ${outletName} yet.`
            : `${activeTables.length} ${activeTables.length === 1 ? "table" : "tables"} in use, ${seatsOf(tables)} seats.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11 sm:h-10" onClick={() => setDialog({ kind: "area", area: null })}>
            <Rows3 aria-hidden /> Add area
          </Button>
          <Button variant="outline" className="h-11 sm:h-10" onClick={() => setDialog({ kind: "table", table: null, areaId: null })}>
            <Plus aria-hidden /> One table
          </Button>
          {addTablesButton}
        </div>
      </div>

      {/* Areas */}
      <section aria-labelledby="areas-title" className="rounded-xl border bg-card p-4 sm:p-5">
        <div className="mb-3">
          <h2 id="areas-title" className="text-sm font-semibold">
            Areas
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Optional. Group tables by where they are, like Indoor, Terrace or AC hall. The orders board shows them in this order.
          </p>
        </div>
        {areas.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
            <span>No areas. All tables show together, which is fine for a small café.</span>
            <Button variant="outline" size="sm" className="h-10 sm:h-9" onClick={() => setDialog({ kind: "area", area: null })}>
              <Plus aria-hidden /> Add area
            </Button>
          </div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {areas.map((area, i) => {
              const count = tables.filter((t) => t.area_id === area.id).length;
              return (
                <li key={area.id} className="flex items-center gap-1.5 px-2 py-1.5 sm:gap-2">
                  <div className="flex">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ICON}
                      aria-label={`Move ${area.name} up`}
                      disabled={pending || i === 0}
                      onClick={() => act(() => moveAreaAction({ id: area.id, direction: "up" }))}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ICON}
                      aria-label={`Move ${area.name} down`}
                      disabled={pending || i === areas.length - 1}
                      onClick={() => act(() => moveAreaAction({ id: area.id, direction: "down" }))}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span className="truncate">{area.name}</span>
                      {area.is_active ? null : <StatusBadge status="inactive" label="Off" />}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {count} {count === 1 ? "table" : "tables"}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon" className={ICON} aria-label={`Edit ${area.name}`} onClick={() => setDialog({ kind: "area", area })}>
                    <Pencil aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={ICON}
                    aria-label={`Delete ${area.name}`}
                    onClick={() =>
                      setConfirm({
                        title: `Delete the area “${area.name}”?`,
                        description:
                          count > 0
                            ? `Its ${count} ${count === 1 ? "table stays" : "tables stay"} and ${count === 1 ? "moves" : "move"} to “No area”. QR codes keep working.`
                            : "It has no tables.",
                        label: "Delete area",
                        destructive: true,
                        success: "Area deleted",
                        action: () => deleteAreaAction({ id: area.id }),
                      })
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Tables */}
      {tables.length === 0 ? (
        <EmptyState
          icon={Armchair}
          title="No tables yet"
          description="Add your tables once, for example T1 to T10. Each gets its own QR code that opens your menu."
          action={addTablesButton}
        />
      ) : (
        groups.map((group) => (
          <section key={group.key} aria-label={group.area?.name ?? "Tables without an area"}>
            <div className="mb-2 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {group.area ? group.area.name : areas.length > 0 ? "No area" : "Tables"}
                  {group.area && !group.area.is_active ? <StatusBadge status="inactive" label="Area off" /> : null}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {group.tables.length} {group.tables.length === 1 ? "table" : "tables"} · {seatsOf(group.tables)} seats
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-10 sm:h-9"
                onClick={() => setDialog({ kind: "bulk", areaId: group.area?.id ?? null })}
              >
                <Plus aria-hidden /> Add here
              </Button>
            </div>
            {group.tables.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">No tables in this area yet.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {group.tables.map((table, i) => (
                  <li
                    key={table.id}
                    className={cn(
                      "relative rounded-xl border bg-card transition-colors hover:border-navy/40",
                      !table.is_active && "border-dashed bg-muted/40",
                    )}
                  >
                    <button
                      type="button"
                      className="block min-h-[5.5rem] w-full rounded-xl p-3 pr-12 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      onClick={() => setDialog({ kind: "table", table, areaId: table.area_id })}
                      aria-label={`Edit table ${table.name}`}
                    >
                      <span className={cn("block truncate text-xl font-bold tracking-tight", !table.is_active && "text-muted-foreground")}>
                        {table.name}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <Users className="size-3.5" aria-hidden /> {table.seats} {table.seats === 1 ? "seat" : "seats"}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {table.busy ? <StatusBadge tone="amber" label="Order running" /> : null}
                        {!table.is_active ? <StatusBadge status="inactive" label="Off" /> : null}
                      </span>
                    </button>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn("absolute top-1 right-1", ICON)}
                          aria-label={`More for table ${table.name}`}
                          disabled={pending}
                        >
                          <MoreVertical aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-56">
                        <DropdownMenuLabel>Table {table.name}</DropdownMenuLabel>
                        <DropdownMenuItem className={ITEM} onSelect={() => setDialog({ kind: "table", table, areaId: table.area_id })}>
                          <Pencil aria-hidden /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className={ITEM}
                          disabled={i === 0}
                          onSelect={() => act(() => moveTableAction({ id: table.id, direction: "up" }))}
                        >
                          <ArrowUp aria-hidden /> Move earlier
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className={ITEM}
                          disabled={i === group.tables.length - 1}
                          onSelect={() => act(() => moveTableAction({ id: table.id, direction: "down" }))}
                        >
                          <ArrowDown aria-hidden /> Move later
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className={ITEM} asChild>
                          <Link href={`/app/tables/qr?table=${table.id}`}>
                            <Printer aria-hidden /> Print its QR code
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className={ITEM}
                          onSelect={() =>
                            setConfirm({
                              title: `New QR code for table ${table.name}?`,
                              description:
                                "The QR code printed on this table stops working straight away. Use this if the code was copied or misused, then print the new one and replace it on the table.",
                              label: "Make a new QR code",
                              destructive: true,
                              success: `Table ${table.name} has a new QR code. Print it and replace the old one.`,
                              action: () => regenerateTableQrAction({ id: table.id }),
                            })
                          }
                        >
                          <RefreshCw aria-hidden /> New QR code
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className={ITEM}
                          onSelect={() =>
                            act(
                              () => setTableActiveAction({ id: table.id, is_active: !table.is_active }),
                              table.is_active ? `Table ${table.name} switched off` : `Table ${table.name} is in use again`,
                            )
                          }
                        >
                          {table.is_active ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                          {table.is_active ? "Switch off" : "Switch on"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className={ITEM}
                          variant="destructive"
                          disabled={table.busy}
                          onSelect={() =>
                            setConfirm({
                              title: `Delete table ${table.name}?`,
                              description:
                                "Its QR code stops working. Past bills stay, but old orders will no longer show this table's name. To keep it in your history, switch the table off instead.",
                              label: "Delete table",
                              destructive: true,
                              success: `Table ${table.name} deleted`,
                              action: () => deleteTableAction({ id: table.id }),
                            })
                          }
                        >
                          <Trash2 aria-hidden /> {table.busy ? "Delete (order running)" : "Delete"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}

      {tables.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          <LayoutGrid className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <p className="min-w-0 flex-1 text-muted-foreground">
            Print one QR code per table and stick it where guests can scan it. A table&apos;s code never changes unless you make a new one.
          </p>
          <Button asChild variant="outline" className="h-11 sm:h-10">
            <Link href="/app/tables/qr">
              <Printer aria-hidden /> Print QR codes
            </Link>
          </Button>
        </div>
      ) : null}

      {dialog?.kind === "area" ? (
        <AreaDialog key={dialog.area?.id ?? "new-area"} outletId={outletId} area={dialog.area} onClose={() => setDialog(null)} onSaved={saved} />
      ) : null}
      {dialog?.kind === "table" ? (
        <TableDialog
          key={dialog.table?.id ?? "new-table"}
          outletId={outletId}
          table={dialog.table}
          areas={areas}
          defaultAreaId={dialog.areaId}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : null}
      {dialog?.kind === "bulk" ? (
        <BulkTablesDialog
          outletId={outletId}
          areas={areas}
          existingNames={existingNames}
          defaultAreaId={dialog.areaId}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : null}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && !pending && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <SubmitButton type="button" variant={confirm?.destructive ? "destructive" : "default"} pending={pending} onClick={runConfirm}>
              {confirm?.label}
            </SubmitButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
