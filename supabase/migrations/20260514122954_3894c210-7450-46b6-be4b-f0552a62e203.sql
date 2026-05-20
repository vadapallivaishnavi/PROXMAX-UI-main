
-- Roles enum and table
CREATE TYPE public.app_role AS ENUM ('admin', 'approver', 'user');

CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT,
  email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

-- Security definer role check
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- VM templates (catalog)
CREATE TABLE public.vm_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  os TEXT NOT NULL,
  cpu INT NOT NULL DEFAULT 2,
  ram_mb INT NOT NULL DEFAULT 2048,
  disk_gb INT NOT NULL DEFAULT 20,
  proxmox_template_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- VM status enum
CREATE TYPE public.vm_status AS ENUM ('provisioning', 'running', 'stopped', 'rebooting', 'error', 'deleted');

CREATE TABLE public.vm_instances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  template_id UUID REFERENCES public.vm_templates(id) ON DELETE SET NULL,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cpu INT NOT NULL DEFAULT 2,
  ram_mb INT NOT NULL DEFAULT 2048,
  disk_gb INT NOT NULL DEFAULT 20,
  status public.vm_status NOT NULL DEFAULT 'stopped',
  node TEXT,
  proxmox_vmid TEXT,
  console_url TEXT,
  ip_address TEXT,
  last_activity_at TIMESTAMPTZ DEFAULT now(),
  cpu_usage_pct NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bookings
CREATE TYPE public.booking_status AS ENUM ('pending', 'approved', 'rejected', 'active', 'expired', 'cancelled', 'released');

CREATE TABLE public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vm_id UUID NOT NULL REFERENCES public.vm_instances(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  purpose TEXT,
  status public.booking_status NOT NULL DEFAULT 'pending',
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Validation: end > start (trigger, not check)
CREATE OR REPLACE FUNCTION public.validate_booking()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.end_at <= NEW.start_at THEN
    RAISE EXCEPTION 'Booking end time must be after start time';
  END IF;
  -- Overlap check: another active/pending/approved booking on same vm
  IF EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.vm_id = NEW.vm_id
      AND b.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND b.status IN ('pending','approved','active')
      AND tstzrange(b.start_at, b.end_at, '[)') && tstzrange(NEW.start_at, NEW.end_at, '[)')
  ) THEN
    RAISE EXCEPTION 'This time range overlaps an existing booking for this VM';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_booking
BEFORE INSERT OR UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.validate_booking();

-- Notifications
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vm_id UUID REFERENCES public.vm_instances(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'info',
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Activity logs
CREATE TABLE public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  vm_id UUID REFERENCES public.vm_instances(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Auto profile + default role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user');
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- updated_at triggers
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_vms_updated BEFORE UPDATE ON public.vm_instances
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vm_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- profiles policies
CREATE POLICY "profiles self read" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "profiles self update" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles admin all" ON public.profiles FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- user_roles policies (only admins manage; users can read their own roles)
CREATE POLICY "user_roles self read" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "user_roles admin manage" ON public.user_roles FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- vm_templates: read all signed in, admin manage
CREATE POLICY "templates read" ON public.vm_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "templates admin manage" ON public.vm_templates FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- vm_instances policies
CREATE POLICY "vms read" ON public.vm_instances FOR SELECT TO authenticated USING (true);
CREATE POLICY "vms owner insert" ON public.vm_instances FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "vms owner update" ON public.vm_instances FOR UPDATE TO authenticated USING (auth.uid() = owner_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "vms owner delete" ON public.vm_instances FOR DELETE TO authenticated USING (auth.uid() = owner_id OR public.has_role(auth.uid(),'admin'));

-- bookings policies
CREATE POLICY "bookings read all signed" ON public.bookings FOR SELECT TO authenticated USING (true);
CREATE POLICY "bookings self insert" ON public.bookings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bookings self update" ON public.bookings FOR UPDATE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'approver'));
CREATE POLICY "bookings self delete" ON public.bookings FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));

-- notifications policies
CREATE POLICY "notif self read" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "notif self update" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "notif insert any auth" ON public.notifications FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "notif admin delete" ON public.notifications FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin') OR auth.uid() = user_id);

-- activity logs
CREATE POLICY "logs self read" ON public.activity_logs FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "logs insert any auth" ON public.activity_logs FOR INSERT TO authenticated WITH CHECK (true);

-- Seed templates
INSERT INTO public.vm_templates (name, description, os, cpu, ram_mb, disk_gb) VALUES
('Ubuntu 22.04 Small', 'Lightweight Ubuntu LTS for general use', 'Ubuntu 22.04', 2, 2048, 20),
('Ubuntu 22.04 Medium', 'Balanced Ubuntu LTS for development', 'Ubuntu 22.04', 4, 4096, 40),
('Debian 12', 'Stable Debian Bookworm base image', 'Debian 12', 2, 2048, 20),
('Rocky Linux 9', 'Enterprise Linux compatible with RHEL', 'Rocky Linux 9', 4, 4096, 40),
('Windows Server 2022', 'Windows Server with desktop experience', 'Windows Server 2022', 4, 8192, 80);
