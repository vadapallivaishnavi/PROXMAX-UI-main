import { provisionBookingVm } from "@/lib/proxmox.functions";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { VmStatusBadge } from "@/components/StatusBadge";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
export const Route = createFileRoute("/_app/vms")({ component: VmsPage });

function VmsPage() {
  const { user, isAdmin } = useAuth();
  const [vms, setVms] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "mine">("all");
  const [showNew, setShowNew] = useState(false);
  const nav = useNavigate();

  const load = async () => {
    const { data } = await supabase.from("vm_instances").select("*, vm_templates(name, os)").order("created_at", { ascending: false });
    setVms(data ?? []);
  };
  useEffect(() => { load(); supabase.from("vm_templates").select("*").then(({ data }) => setTemplates(data ?? [])); }, []);

  const filtered = vms.filter((v) =>
    (filter === "all" || v.owner_id === user?.id) &&
    (q === "" || v.name.toLowerCase().includes(q.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Virtual Machines</h1>
          <p className="text-sm text-muted-foreground mt-1">Provision and manage VMs across your Proxmox cluster.</p>
        </div>
        <button onClick={() => setShowNew(true)} className="inline-flex items-center gap-2 rounded-md bg-primary text-primary-foreground px-3.5 h-9 text-sm font-medium hover:opacity-90">
          <Plus className="h-4 w-4" />New VM
        </button>
      </div>

      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search VMs…"
            className="w-full h-9 rounded-md border bg-card pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <div className="inline-flex rounded-md border bg-card text-sm">
          {(["all", "mine"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 h-9 capitalize ${filter === f ? "bg-secondary text-secondary-foreground font-medium" : "text-muted-foreground"}`}>
              {f === "all" ? "All VMs" : "Mine"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="text-left px-4 py-3 font-medium">Name</th>
              <th className="text-left px-4 py-3 font-medium">OS</th>
              <th className="text-left px-4 py-3 font-medium">Resources</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-left px-4 py-3 font-medium">Last activity</th>
              <th></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filtered.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">No VMs found.</td></tr>}
            {filtered.map((v) => (
              <tr key={v.id} className="hover:bg-muted/30">
                <td className="px-4 py-3"><Link to="/vms/$id" params={{ id: v.id }} className="font-medium hover:text-accent">{v.name}</Link></td>
                <td className="px-4 py-3 text-muted-foreground">{v.vm_templates?.os ?? "—"}</td>
                <td className="px-4 py-3 font-mono text-xs">{v.cpu} vCPU · {Math.round(v.ram_mb / 1024)} GB · {v.disk_gb} GB</td>
                <td className="px-4 py-3"><VmStatusBadge status={v.status} /></td>
                <td className="px-4 py-3 text-muted-foreground text-xs">{v.last_activity_at ? new Date(v.last_activity_at).toLocaleDateString() : "—"}</td>
                <td className="px-4 py-3 text-right">
                  <Link to="/vms/$id" params={{ id: v.id }} className="text-xs text-accent hover:underline">Manage →</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showNew && (
        <NewVmDialog
          templates={templates}
          onClose={() => setShowNew(false)}
          onCreated={(id) => { setShowNew(false); load(); nav({ to: "/vms/$id", params: { id } }); }}
        />
      )}
    </div>
  );
}

function NewVmDialog({ templates, onClose, onCreated }: { templates: any[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [tplId, setTplId] = useState(templates[0]?.id ?? "");
  const [cpu, setCpu] = useState(2);
  const [ramGb, setRamGb] = useState(2);
  const [diskGb, setDiskGb] = useState(20);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = templates.find((x) => x.id === tplId);
    if (t) { setCpu(t.cpu); setRamGb(Math.round(t.ram_mb / 1024)); setDiskGb(t.disk_gb); }
  }, [tplId, templates]);

  const submit = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!user) return;
  setBusy(true);
  try {
    // 1. Insert VM into Supabase with "provisioning" status
    const { data, error } = await supabase.from("vm_instances").insert({
      name,
      template_id: tplId || null,
      owner_id: user.id,
      cpu,
      ram_mb: ramGb * 1024,
      disk_gb: diskGb,
      status: "provisioning",
      node: process.env.PROXMOX_NODE ?? "OpenSource-DB-host2",
      last_activity_at: new Date().toISOString(),
    }).select().single();

    if (error) throw error;

    // 2. Call the real server function to provision on Proxmox
    await provisionBookingVm({ data: { bookingId: data.id } });

    await supabase.from("activity_logs").insert({
      user_id: user.id,
      vm_id: data.id,
      action: "vm.create",
      metadata: { name },
    });

    toast.success("VM provisioned on Proxmox");
    onCreated(data.id);
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Failed to create VM");
  } finally {
    setBusy(false);
  }
};

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-lg rounded-lg bg-card border shadow-xl p-6 space-y-4">
        <div>
          <h3 className="text-lg font-semibold">Create new VM</h3>
          <p className="text-sm text-muted-foreground">Clone from a template and customize resources.</p>
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required pattern="[a-zA-Z0-9-_]+" maxLength={63}
            className="w-full h-10 rounded-md border bg-background px-3 text-sm" placeholder="my-vm-01" />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Template</label>
          <select value={tplId} onChange={(e) => setTplId(e.target.value)} className="w-full h-10 rounded-md border bg-background px-3 text-sm">
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.os}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="text-xs font-medium text-muted-foreground">vCPU</label>
            <input type="number" min={1} max={64} value={cpu} onChange={(e) => setCpu(+e.target.value)} className="w-full h-10 rounded-md border bg-background px-3 text-sm" /></div>
          <div><label className="text-xs font-medium text-muted-foreground">RAM (GB)</label>
            <input type="number" min={1} max={256} value={ramGb} onChange={(e) => setRamGb(+e.target.value)} className="w-full h-10 rounded-md border bg-background px-3 text-sm" /></div>
          <div><label className="text-xs font-medium text-muted-foreground">Disk (GB)</label>
            <input type="number" min={5} max={2000} value={diskGb} onChange={(e) => setDiskGb(+e.target.value)} className="w-full h-10 rounded-md border bg-background px-3 text-sm" /></div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 h-9 rounded-md border text-sm">Cancel</button>
          <button disabled={busy} className="px-4 h-9 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
            {busy ? "Creating…" : "Create VM"}
          </button>
        </div>
      </form>
    </div>
  );
}
