import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Boxes } from "lucide-react";

export const Route = createFileRoute("/_app/templates")({ component: TemplatesPage });

function TemplatesPage() {
  const [tpl, setTpl] = useState<any[]>([]);
  useEffect(() => { supabase.from("vm_templates").select("*").order("name").then(({ data }) => setTpl(data ?? [])); }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">VM Templates</h1>
        <p className="text-sm text-muted-foreground mt-1">Cloud-init base images you can clone when creating new VMs.</p>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {tpl.map((t) => (
          <div key={t.id} className="rounded-lg border bg-card p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{t.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{t.os}</div>
              </div>
              <Boxes className="h-5 w-5 text-accent" />
            </div>
            {t.description && <p className="text-sm text-muted-foreground mt-3">{t.description}</p>}
            <div className="mt-4 flex gap-3 text-xs font-mono text-muted-foreground">
              <span>{t.cpu} vCPU</span><span>{Math.round(t.ram_mb / 1024)} GB RAM</span><span>{t.disk_gb} GB</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
