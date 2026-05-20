import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { VmStatusBadge, BookingStatusBadge } from "@/components/StatusBadge";
import { ArrowLeft, Play, Square, RotateCw, Trash2, ExternalLink, Cpu, MemoryStick, HardDrive, Network } from "lucide-react";
import { toast } from "sonner";
import { controlProxmoxVm, deleteProxmoxVm } from "@/lib/proxmox.functions";

export const Route = createFileRoute("/_app/vms/$id")({ component: VmDetail });

function VmDetail() {
  const { id } = Route.useParams();
  const nav = useNavigate();
  const { user, isAdmin } = useAuth();
  const [vm, setVm] = useState<any>(null);
  const [bookings, setBookings] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [actionBusy, setActionBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase
      .from("vm_instances")
      .select("*, vm_templates(name, os)")
      .eq("id", id)
      .maybeSingle();
    setVm(data);
    const { data: b } = await supabase
      .from("bookings")
      .select("*, profiles:user_id(email, full_name)")
      .eq("vm_id", id)
      .order("start_at", { ascending: false });
    setBookings(b ?? []);
    const { data: l } = await supabase
      .from("activity_logs")
      .select("*")
      .eq("vm_id", id)
      .order("created_at", { ascending: false })
      .limit(15);
    setLogs(l ?? []);
  };

  useEffect(() => { load(); }, [id]);

  if (!vm) return <div className="text-muted-foreground">Loading VM…</div>;
  const canEdit = vm.owner_id === user?.id || isAdmin;

  // Guard: VM must have a real Proxmox VMID before we can call the API
  const hasProxmoxVmid = !!vm.proxmox_vmid;

  const action = async (status: "running" | "stopped" | "rebooting", label: string) => {
    if (!canEdit) return toast.error("Not authorized");
    if (!hasProxmoxVmid) return toast.error("VM has no Proxmox VMID — it may still be provisioning.");

    const proxmoxAction = label === "started" ? "start" : label === "stopped" ? "stop" : "reboot";

    setActionBusy(true);
    try {
      // 1. Call real Proxmox API
      await controlProxmoxVm({
        data: {
          proxmoxVmid: vm.proxmox_vmid,
          node: vm.node,
          action: proxmoxAction,
        },
      });

      // 2. Update Supabase status to reflect the new state
      await supabase
        .from("vm_instances")
        .update({ status, last_activity_at: new Date().toISOString() })
        .eq("id", id);

      // 3. Log the activity
      await supabase
        .from("activity_logs")
        .insert({ user_id: user!.id, vm_id: id, action: `vm.${label}` });

      toast.success(`VM ${label}`);

      // After reboot: poll back to "running" once Proxmox finishes
      if (status === "rebooting") {
        setTimeout(async () => {
          await supabase.from("vm_instances").update({ status: "running" }).eq("id", id);
          load();
        }, 5000);
      }

      load();
    } catch (err) {
      toast.error(`Proxmox error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActionBusy(false);
    }
  };

  const remove = async () => {
    if (!canEdit) return toast.error("Not authorized");
    if (!confirm(`Delete ${vm.name}? This will permanently destroy the VM and its disks on Proxmox.`)) return;

    setActionBusy(true);
    try {
      // 1. Delete from Proxmox (stops VM first, then purges disks)
      if (hasProxmoxVmid) {
        await deleteProxmoxVm({
          data: {
            proxmoxVmid: vm.proxmox_vmid,
            node: vm.node,
          },
        });
      }

      // 2. Remove from Supabase
      await supabase.from("vm_instances").delete().eq("id", id);

      toast.success("VM deleted from Proxmox");
      nav({ to: "/vms" });
    } catch (err) {
      toast.error(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Link to="/vms" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />Back to VMs
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight font-mono">{vm.name}</h1>
          <div className="flex items-center gap-2 mt-2">
            <VmStatusBadge status={vm.status} />
            <span className="text-xs text-muted-foreground">
              VMID {vm.proxmox_vmid ?? "—"} · Node {vm.node ?? "—"}
            </span>
          </div>
        </div>

        {canEdit && (
          <div className="flex gap-2">
            <button
              onClick={() => action("running", "started")}
              disabled={vm.status === "running" || actionBusy}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm hover:bg-muted disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />Start
            </button>
            <button
              onClick={() => action("stopped", "stopped")}
              disabled={vm.status === "stopped" || actionBusy}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm hover:bg-muted disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />Stop
            </button>
            <button
              onClick={() => action("rebooting", "rebooted")}
              disabled={vm.status !== "running" || actionBusy}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md border text-sm hover:bg-muted disabled:opacity-50"
            >
              <RotateCw className="h-3.5 w-3.5" />Reboot
            </button>
            <button
              onClick={remove}
              disabled={actionBusy}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-md border border-destructive/40 text-destructive text-sm hover:bg-destructive/10 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />Delete
            </button>
          </div>
        )}
      </div>

      {/* Warning banner if VM has no Proxmox VMID yet */}
      {!hasProxmoxVmid && (
        <div className="rounded-md border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-700 dark:text-yellow-400">
          ⚠️ This VM has not been provisioned on Proxmox yet. Start/Stop/Reboot/Delete will be unavailable until provisioning completes.
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-lg border bg-card p-5">
            <h2 className="font-semibold mb-4">Resources</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Stat icon={Cpu} label="vCPU" value={vm.cpu} />
              <Stat icon={MemoryStick} label="RAM" value={`${Math.round(vm.ram_mb / 1024)} GB`} />
              <Stat icon={HardDrive} label="Disk" value={`${vm.disk_gb} GB`} />
              <Stat icon={Network} label="IP" value={vm.ip_address ?? "—"} />
            </div>
            {canEdit && <ResizeForm vm={vm} onUpdated={load} />}
          </section>

          <section className="rounded-lg border bg-card p-5">
            <h2 className="font-semibold mb-3">Console</h2>
            {vm.console_url ? (
              <a
                href={vm.console_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline font-mono break-all"
              >
                {vm.console_url}<ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <p className="text-sm text-muted-foreground">Console URL will appear once VM is running.</p>
            )}
          </section>

          <section className="rounded-lg border bg-card">
            <header className="px-5 py-4 border-b"><h2 className="font-semibold">Bookings</h2></header>
            <div className="divide-y">
              {bookings.length === 0 && (
                <div className="p-5 text-sm text-muted-foreground">No bookings yet.</div>
              )}
              {bookings.map((b) => (
                <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm">
                      {new Date(b.start_at).toLocaleString()} → {new Date(b.end_at).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {b.purpose ?? "—"} · {b.profiles?.full_name ?? b.profiles?.email}
                    </div>
                  </div>
                  <BookingStatusBadge status={b.status} />
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border bg-card p-5">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Activity</h3>
            <ul className="mt-3 space-y-3">
              {logs.length === 0 && (
                <li className="text-sm text-muted-foreground">No activity recorded.</li>
              )}
              {logs.map((l) => (
                <li key={l.id} className="text-sm border-l-2 border-accent/30 pl-3">
                  <div className="font-mono text-xs">{l.action}</div>
                  <div className="text-xs text-muted-foreground">{new Date(l.created_at).toLocaleString()}</div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: any }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />{label}
      </div>
      <div className="text-lg font-semibold mt-1 font-mono">{value}</div>
    </div>
  );
}

function ResizeForm({ vm, onUpdated }: { vm: any; onUpdated: () => void }) {
  const [cpu, setCpu] = useState(vm.cpu);
  const [ramGb, setRamGb] = useState(Math.round(vm.ram_mb / 1024));
  const [diskGb, setDiskGb] = useState(vm.disk_gb);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from("vm_instances")
      .update({ cpu, ram_mb: ramGb * 1024, disk_gb: diskGb })
      .eq("id", vm.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Resources updated in database. Changes apply on next VM start.");
    onUpdated();
  };

  return (
    <form onSubmit={submit} className="mt-5 pt-5 border-t grid sm:grid-cols-4 gap-3 items-end">
      <div>
        <label className="text-xs text-muted-foreground">vCPU</label>
        <input type="number" min={1} max={64} value={cpu}
          onChange={(e) => setCpu(+e.target.value)}
          className="w-full h-9 rounded-md border bg-background px-3 text-sm" />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">RAM (GB)</label>
        <input type="number" min={1} max={256} value={ramGb}
          onChange={(e) => setRamGb(+e.target.value)}
          className="w-full h-9 rounded-md border bg-background px-3 text-sm" />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">Disk (GB)</label>
        <input type="number" min={5} max={2000} value={diskGb}
          onChange={(e) => setDiskGb(+e.target.value)}
          className="w-full h-9 rounded-md border bg-background px-3 text-sm" />
      </div>
      <button
        disabled={busy}
        className="h-9 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
      >
        {busy ? "Saving…" : "Resize"}
      </button>
    </form>
  );
}
