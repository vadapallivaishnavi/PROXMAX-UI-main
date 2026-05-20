import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { BookingStatusBadge } from "@/components/StatusBadge";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { provisionBookingVm } from "@/lib/proxmox.functions";

export const Route = createFileRoute("/_app/bookings")({ component: BookingsPage });

function BookingsPage() {
  const { user, isAdmin, isApprover } = useAuth();
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; });
  const [bookings, setBookings] = useState<any[]>([]);
  const [vms, setVms] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);

  const load = async () => {
    const start = new Date(month); start.setDate(1);
    const end = new Date(month); end.setMonth(end.getMonth() + 2);
    const { data } = await supabase
      .from("bookings")
      .select("*, vm_instances(name), profiles:user_id(email, full_name)")
      .gte("end_at", start.toISOString())
      .lte("start_at", end.toISOString())
      .order("start_at");
    setBookings(data ?? []);
  };
  useEffect(() => { load(); supabase.from("vm_instances").select("id, name").then(({ data }) => setVms(data ?? [])); }, [month.getTime()]);

  const days = useMemo(() => {
    const first = new Date(month);
    const startOffset = first.getDay();
    const grid: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(first);
      d.setDate(d.getDate() - startOffset + i);
      grid.push(d);
    }
    return grid;
  }, [month]);

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const b of bookings) {
      const s = new Date(b.start_at), e = new Date(b.end_at);
      const cur = new Date(s); cur.setHours(0, 0, 0, 0);
      while (cur <= e) {
        const key = cur.toISOString().slice(0, 10);
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(b);
        cur.setDate(cur.getDate() + 1);
      }
    }
    return map;
  }, [bookings]);

  const cancelMine = async (id: string) => {
    if (!confirm("Cancel this booking?")) return;
    const { error } = await supabase.from("bookings").update({ status: "cancelled" }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Booking cancelled");
    load();
  };

  const approve = async (id: string, status: "approved" | "rejected") => {
    const { error } = await supabase.from("bookings").update({ status, approved_by: user!.id, approved_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(`Booking ${status}`);
    load();
  };

  const monthLabel = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const today = new Date(); today.setHours(0, 0, 0, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bookings</h1>
          <p className="text-sm text-muted-foreground mt-1">Reserve VMs for time-bounded windows. No overlaps allowed.</p>
        </div>
        <button onClick={() => setShowNew(true)} className="inline-flex items-center gap-2 rounded-md bg-primary text-primary-foreground px-3.5 h-9 text-sm font-medium">
          <Plus className="h-4 w-4" />New booking
        </button>
      </div>

      <div className="rounded-lg border bg-card overflow-hidden">
        <header className="flex items-center justify-between px-5 py-3 border-b">
          <div className="font-semibold">{monthLabel}</div>
          <div className="flex gap-1">
            <button onClick={() => { const d = new Date(month); d.setMonth(d.getMonth() - 1); setMonth(d); }} className="h-8 w-8 grid place-items-center rounded-md border hover:bg-muted"><ChevronLeft className="h-4 w-4" /></button>
            <button onClick={() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); setMonth(d); }} className="px-3 h-8 rounded-md border text-xs hover:bg-muted">Today</button>
            <button onClick={() => { const d = new Date(month); d.setMonth(d.getMonth() + 1); setMonth(d); }} className="h-8 w-8 grid place-items-center rounded-md border hover:bg-muted"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </header>
        <div className="grid grid-cols-7 text-[11px] uppercase tracking-wide text-muted-foreground border-b">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="px-2 py-2 text-center font-medium">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d, i) => {
            const inMonth = d.getMonth() === month.getMonth();
            const key = d.toISOString().slice(0, 10);
            const items = bookingsByDay.get(key) ?? [];
            const isToday = d.getTime() === today.getTime();
            return (
              <div key={i} className={`min-h-[110px] border-b border-r p-1.5 ${inMonth ? "bg-card" : "bg-muted/30"}`}>
                <div className={`text-xs font-medium mb-1 inline-flex items-center justify-center h-6 w-6 rounded-full ${isToday ? "bg-accent text-accent-foreground" : inMonth ? "" : "text-muted-foreground"}`}>{d.getDate()}</div>
                <div className="space-y-1">
                  {items.slice(0, 3).map((b) => (
                    <div key={b.id} title={`${b.vm_instances?.name} — ${b.profiles?.email}`}
                      className={`text-[10px] truncate px-1.5 py-0.5 rounded font-medium ${b.status === "approved" || b.status === "active" ? "bg-accent/20 text-accent" : b.status === "pending" ? "bg-warning/20 text-warning-foreground" : "bg-muted text-muted-foreground"}`}>
                      {b.vm_instances?.name ?? "VM"}
                    </div>
                  ))}
                  {items.length > 3 && <div className="text-[10px] text-muted-foreground">+{items.length - 3} more</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <section className="rounded-lg border bg-card">
        <header className="px-5 py-4 border-b"><h2 className="font-semibold">All bookings ({monthLabel})</h2></header>
        <div className="divide-y">
          {bookings.length === 0 && <div className="p-5 text-sm text-muted-foreground">No bookings this period.</div>}
          {bookings.map((b) => (
            <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <div className="font-medium text-sm">{b.vm_instances?.name ?? "VM"} <span className="text-muted-foreground text-xs ml-2">{b.profiles?.full_name ?? b.profiles?.email}</span></div>
                <div className="text-xs text-muted-foreground">{new Date(b.start_at).toLocaleString()} → {new Date(b.end_at).toLocaleString()}</div>
                {b.purpose && <div className="text-xs mt-0.5">{b.purpose}</div>}
              </div>
              <div className="flex items-center gap-2">
                <BookingStatusBadge status={b.status} />
                {isApprover && b.status === "pending" && (
                  <>
                    <button onClick={() => approve(b.id, "approved")} className="text-xs px-2 h-7 rounded border border-success/40 text-success hover:bg-success/10">Approve</button>
                    <button onClick={() => approve(b.id, "rejected")} className="text-xs px-2 h-7 rounded border border-destructive/40 text-destructive hover:bg-destructive/10">Reject</button>
                  </>
                )}
                {(b.user_id === user?.id || isAdmin) && b.status !== "cancelled" && b.status !== "expired" && (
                  <button onClick={() => cancelMine(b.id)} className="text-xs px-2 h-7 rounded border hover:bg-muted">Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {showNew && <NewBookingDialog vms={vms} onClose={() => setShowNew(false)} onCreated={() => { setShowNew(false); load(); }} />}
    </div>
  );
}

function toLocalInput(d: Date) {
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
}

function NewBookingDialog({ vms, onClose, onCreated }: { vms: any[]; onClose: () => void; onCreated: () => void }) {
  const { user } = useAuth();
  const provision = useServerFn(provisionBookingVm);
  const [vmId, setVmId] = useState(vms[0]?.id ?? "");
  const now = new Date();
  const later = new Date(now.getTime() + 2 * 3600000);
  const [start, setStart] = useState(toLocalInput(now));
  const [end, setEnd] = useState(toLocalInput(later));
  const [purpose, setPurpose] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data: booking, error } = await supabase.from("bookings").insert({
        vm_id: vmId, user_id: user!.id,
        start_at: new Date(start).toISOString(),
        end_at: new Date(end).toISOString(),
        purpose, status: "approved",
      }).select().single();
      if (error) throw error;
      toast.success("Booking saved — provisioning VM in Proxmox…");
      try {
        const res = await provision({ data: { bookingId: booking.id } });
        toast.success(`VM provisioned in Proxmox (vmid ${res.vmid})`);
      } catch (err) {
        toast.error(`Booking saved, Proxmox provisioning failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create booking");
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-md rounded-lg bg-card border shadow-xl p-6 space-y-4">
        <div>
          <h3 className="text-lg font-semibold">New booking</h3>
          <p className="text-sm text-muted-foreground">Reserve a VM for a specific time window.</p>
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">VM</label>
          <select required value={vmId} onChange={(e) => setVmId(e.target.value)} className="w-full h-10 rounded-md border bg-background px-3 text-sm">
            {vms.length === 0 && <option value="">No VMs available</option>}
            {vms.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-sm font-medium">Start</label>
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required className="w-full h-10 rounded-md border bg-background px-3 text-sm" /></div>
          <div><label className="text-sm font-medium">End</label>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required className="w-full h-10 rounded-md border bg-background px-3 text-sm" /></div>
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Purpose</label>
          <textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={300} rows={2}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="What will you use this VM for?" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 h-9 rounded-md border text-sm">Cancel</button>
          <button disabled={busy || !vmId} className="px-4 h-9 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
            {busy ? "Creating…" : "Submit booking"}
          </button>
        </div>
      </form>
    </div>
  );
}
