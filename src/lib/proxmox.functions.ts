import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

if (typeof process !== "undefined" && process.env) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
}

function pveHeaders() {
  const id = process.env.PROXMOX_TOKEN_ID!;
  const secret = process.env.PROXMOX_TOKEN_SECRET!;
  return {
    Authorization: `PVEAPIToken=${id}=${secret}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
}

function baseUrl() {
  let url = process.env.PROXMOX_API_URL!;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url.replace(/\/+$/, "");
}

async function pve(path: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: { ...pveHeaders(), ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Proxmox ${path} ${res.status}: ${text.slice(0, 400)}`);
  }
  try { return JSON.parse(text); } catch { return { data: text }; }
}

/** Helper to wait for Proxmox tasks (like cloning) to finish */
async function waitForTask(node: string, upid: string) {
  let finished = false;
  while (!finished) {
    const res = await pve(`/nodes/${node}/tasks/${upid}/status`);
    if (res.data.status === "stopped") {
      if (res.data.exitstatus && res.data.exitstatus !== "OK") {
        throw new Error(`Task failed: ${res.data.exitstatus}`);
      }
      finished = true;
    } else {
      await new Promise(r => setTimeout(r, 2000));
    }
  }
}

const ProvisionInput = z.object({
  bookingId: z.string().uuid(),
});

export const provisionBookingVm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => ProvisionInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;

    const { data: booking, error: bErr } = await supabase
      .from("bookings")
      .select("id, vm_id, vm_instances(id, name, cpu, ram_mb, node, vm_templates(proxmox_template_id))")
      .eq("id", data.bookingId)
      .single();

    if (bErr || !booking) throw new Error("Booking not found");
    const vm: any = booking.vm_instances;
    const node = vm.node || process.env.PROXMOX_NODE || "OpenSource-DB-host2"; // Updated node name
    
    let vmid = await pve(`/cluster/nextid`).then(r => Number(r.data));

    const tplId = vm.vm_templates?.proxmox_template_id;
    if (!tplId) throw new Error("Template mapping missing");

    // 1. Start Clone
    const clone = await pve(`/nodes/${node}/qemu/${tplId}/clone`, {
      method: "POST",
      body: new URLSearchParams({ newid: String(vmid), name: vm.name, full: "1" }),
    });

    // 2. Wait for Clone to finish (Prevents "Locked" error)
    await waitForTask(node, clone.data);

    // 3. Configure Resources
    await pve(`/nodes/${node}/qemu/${vmid}/config`, {
      method: "POST",
      body: new URLSearchParams({ cores: String(vm.cpu), memory: String(vm.ram_mb) }),
    });

    // 4. Start VM
    await pve(`/nodes/${node}/qemu/${vmid}/status/start`, { method: "POST" });

    // 5. Update Database
    await supabase.from("vm_instances").update({
      proxmox_vmid: String(vmid),
      node,
      status: "running",
      last_activity_at: new Date().toISOString(),
    }).eq("id", vm.id);

    return { vmid, node };
  });

const CreateVmInput = z.object({
  vmId: z.string().uuid(),
  name: z.string(),
  cpu: z.number(),
  ramMb: z.number(),
  diskGb: z.number(),
  templateProxmoxId: z.string().optional(),
  isoFile: z.string().optional(),
});

export const createProxmoxVm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => CreateVmInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const node = process.env.PROXMOX_NODE!;
    const storage = process.env.PROXMOX_STORAGE!;       // local-zfs
    const isoStorage = process.env.PROXMOX_ISO_STORAGE!; // local
    const bridge = process.env.PROXMOX_BRIDGE!;          // vmbr0

    const vmid = await pve(`/cluster/nextid`).then(r => Number(r.data));

    if (data.templateProxmoxId) {
      // Clone from template
      const clone = await pve(`/nodes/${node}/qemu/${data.templateProxmoxId}/clone`, {
        method: "POST",
        body: new URLSearchParams({ newid: String(vmid), name: data.name, full: "1", storage }),
      });
      await waitForTask(node, clone.data);
    } else {
      // Create fresh from ISO
      const isoPath = `${isoStorage}:iso/ubuntu-24.04.1-live-server-amd64.iso`;
      await pve(`/nodes/${node}/qemu`, {
        method: "POST",
        body: new URLSearchParams({
          vmid: String(vmid),
          name: data.name,
          cores: String(data.cpu),
          memory: String(data.ramMb),
          net0: `virtio,bridge=${bridge}`,
          scsi0: `${storage}:${data.diskGb}`,
          scsihw: "virtio-scsi-pci",
          ide2: `${isoPath},media=cdrom`,
          boot: "order=ide2;scsi0",
          ostype: "l26",
        }),
      });
    }

    // Configure resources
    await pve(`/nodes/${node}/qemu/${vmid}/config`, {
      method: "POST",
      body: new URLSearchParams({ cores: String(data.cpu), memory: String(data.ramMb) }),
    });

    // Start the VM
    await pve(`/nodes/${node}/qemu/${vmid}/status/start`, { method: "POST" });

    // Update DB
    await supabase.from("vm_instances").update({
      proxmox_vmid: String(vmid),
      node,
      status: "running",
      last_activity_at: new Date().toISOString(),
    }).eq("id", data.vmId);

    return { vmid, node };
  });

const VmActionInput = z.object({
  proxmoxVmid: z.string(),
  node: z.string(),
  action: z.enum(["start", "stop", "reboot", "shutdown"]),
});

export const controlProxmoxVm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => VmActionInput.parse(input))
  .handler(async ({ data }) => {
    const { proxmoxVmid, node, action } = data;
    const result = await pve(`/nodes/${node}/qemu/${proxmoxVmid}/status/${action}`, {
      method: "POST",
    });
    return result;
  });

const DeleteVmInput = z.object({
  proxmoxVmid: z.string(),
  node: z.string(),
});

export const deleteProxmoxVm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => DeleteVmInput.parse(input))
  .handler(async ({ data }) => {
    const { proxmoxVmid, node } = data;
    // Stop first, then delete
    try {
      await pve(`/nodes/${node}/qemu/${proxmoxVmid}/status/stop`, { method: "POST" });
      await new Promise(r => setTimeout(r, 3000));
    } catch (_) { /* already stopped */ }
    return await pve(`/nodes/${node}/qemu/${proxmoxVmid}`, { method: "DELETE" });
  });