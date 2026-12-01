import type { GateRequest, HostelId, MaintenanceReport, ReportStatus, SessionUser } from "./types";
import { isHostelId } from "./types";

export const DEMO_ENTRY = "25a1cseb0027";
export const DEMO_NAME = "Suyash";

const FLAG_KEY = "gatepass_demo";
const DATA_KEY = "gatepass_demo_data";
const KEEP_FRESH_MS = 90 * 1000;

type DemoRole = "student" | "staff";

interface Store {
  requests: GateRequest[];
  reports: MaintenanceReport[];
  reqSeq: number;
  repSeq: number;
}

const STUDENT: SessionUser = { name: DEMO_NAME, entry: DEMO_ENTRY, isAdmin: false, adminScope: null };
const STAFF: SessionUser = { name: "Demo staff", entry: "Main admin", isAdmin: true, adminScope: "all" };

function hasWindow() {
  return typeof window !== "undefined";
}

function getRole(): DemoRole | null {
  if (!hasWindow()) return null;
  try {
    const v = localStorage.getItem(FLAG_KEY);
    return v === "student" || v === "staff" ? v : null;
  } catch {
    return null;
  }
}

export function isDemoActive(): boolean {
  return getRole() !== null;
}

export function demoUser(): SessionUser | null {
  const role = getRole();
  return role === "staff" ? STAFF : role === "student" ? STUDENT : null;
}

export function setDemoRole(role: DemoRole | null) {
  try {
    if (role) localStorage.setItem(FLAG_KEY, role);
    else localStorage.removeItem(FLAG_KEY);
  } catch {}
}

function seed(): Store {
  const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
  const base = { entryHostel: null, entryRequestedAt: null, entryBy: null, entryTime: null, exitBy: null, exitTime: null };
  return {
    requests: [
      { ...base, id: 1, name: "Aarav", entry: "25a1cseb0011", dest: "Marina Mall", room: "214", bed: "A", hostel: "KCA1", status: "returned", createdAt: ago(600), exitTime: ago(580), exitBy: "Security", entryTime: ago(420), entryBy: "Security", entryHostel: "KCA1" },
      { ...base, id: 2, name: "Meera", entry: "25a1cseb0034", dest: "Yas Mall", room: "108", bed: "B", hostel: "KCA2", status: "out", createdAt: ago(200), exitTime: ago(190), exitBy: "Security" },
      { ...base, id: 3, name: "Rohan", entry: "25a1cseb0049", dest: "Airport pickup", room: "305", bed: "A", hostel: "KCA1", status: "pending", createdAt: ago(0.5) },
      { ...base, id: 4, name: "Dev", entry: "25a1cseb0056", dest: "Home", room: "201", bed: "D", hostel: "KCA3", status: "returned", createdAt: ago(1500), exitTime: ago(1490), exitBy: "Security", entryTime: ago(1200), entryBy: "Security", entryHostel: "KCA3" },
    ],
    reports: [
      { id: 1, category: "maintenance", description: "Ceiling fan makes a loud noise at night.", room: "305", hostel: "KCA1", status: "open", reportedByEntry: "25a1cseb0049", reportedByName: "Rohan", createdAt: ago(300) },
      { id: 2, category: "cleanliness", description: "Corridor bin overflowing.", room: "108", hostel: "KCA2", status: "resolved", reportedByEntry: "25a1cseb0034", reportedByName: "Meera", createdAt: ago(1400) },
    ],
    reqSeq: 4,
    repSeq: 2,
  };
}

function load(): Store {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) return JSON.parse(raw) as Store;
  } catch {}
  const s = seed();
  save(s);
  return s;
}

function save(s: Store) {
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(s));
  } catch {}
}

export function resetDemoData() {
  save(seed());
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function keepFresh(s: Store) {
  const now = Date.now();
  for (const r of s.requests) {
    if (r.status === "pending" && now - new Date(r.createdAt).getTime() > KEEP_FRESH_MS) {
      r.createdAt = new Date().toISOString();
    }
    if (r.status === "out" && r.entryRequestedAt && now - new Date(r.entryRequestedAt).getTime() > KEEP_FRESH_MS) {
      r.entryRequestedAt = new Date().toISOString();
    }
  }
}

async function body(init?: RequestInit): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(String(init?.body ?? "{}"));
  } catch {
    return {};
  }
}

async function handle(path: string, method: string, init?: RequestInit): Promise<Response> {
  const user = demoUser();
  if (!user) return json({ error: "Sign in required" }, 401);
  const url = new URL(path, "http://demo.local");
  const route = url.pathname;

  if (route === "/api/auth/me") return json({ user });
  if (route === "/api/auth/logout") {
    setDemoRole(null);
    resetDemoData();
    return json({ ok: true });
  }

  const s = load();

  if (route === "/api/requests" && method === "GET") {
    keepFresh(s);
    save(s);
    const mine = s.requests.filter((r) => r.entry.toLowerCase() === user.entry.toLowerCase());
    return json(user.isAdmin ? s.requests : mine);
  }

  if (route === "/api/requests" && method === "POST") {
    if (user.isAdmin) return json({ error: "Staff cannot create leave requests" }, 403);
    const b = await body(init);
    const dest = String(b.dest ?? "").trim();
    const room = String(b.room ?? "").trim();
    const bed = String(b.bed ?? "").trim().toUpperCase();
    const hostel = String(b.hostel ?? "").trim().toUpperCase();
    if (!dest) return json({ error: "Destination is required" }, 400);
    if (!/^\d{3}$/.test(room)) return json({ error: "Room number must be exactly 3 digits (e.g. 312)." }, 400);
    if (!/^[A-F]$/.test(bed)) return json({ error: "Bed number must be a letter from A to F." }, 400);
    if (!isHostelId(hostel)) return json({ error: "Hostel must be KCA1, KCA2 or KCA3." }, 400);
    const active = s.requests.find(
      (r) => r.entry.toLowerCase() === user.entry.toLowerCase() && (r.status === "pending" || r.status === "out")
    );
    if (active) return json({ error: "You already have an active leave request" }, 409);
    s.reqSeq += 1;
    const created: GateRequest = {
      id: s.reqSeq,
      name: user.name,
      entry: user.entry,
      dest: dest.slice(0, 60),
      room,
      bed,
      hostel: hostel as HostelId,
      entryHostel: null,
      status: "pending",
      createdAt: new Date().toISOString(),
      exitTime: null,
      exitBy: null,
      entryTime: null,
      entryBy: null,
      entryRequestedAt: null,
    };
    s.requests.push(created);
    save(s);
    return json(created, 201);
  }

  if (route === "/api/requests" && method === "DELETE") {
    if (!user.isAdmin) return json({ error: "Only main admin can clear all data" }, 403);
    resetDemoData();
    return json({ ok: true });
  }

  const m = route.match(/^\/api\/requests\/(\d+)$/);
  if (m && method === "PATCH") {
    const r = s.requests.find((x) => x.id === Number(m[1]));
    if (!r) return json({ error: "Request not found" }, 404);
    const b = await body(init);
    const action = String(b.action ?? "");
    const now = new Date().toISOString();
    const staffOnly = ["approve_exit", "reject_exit", "approve_entry", "reject_entry", "admin_mark_returned"];
    if (staffOnly.includes(action) && !user.isAdmin) return json({ error: "Staff only" }, 403);

    if (action === "approve_exit" || action === "reject_exit") {
      if (r.status !== "pending") return json({ error: "Not a pending exit request" }, 400);
      r.status = action === "approve_exit" ? "out" : "rejected";
      if (action === "approve_exit") r.exitTime = now;
      r.exitBy = user.name;
    } else if (action === "request_entry") {
      if (user.isAdmin) return json({ error: "Students only" }, 403);
      if (r.entry.toLowerCase() !== user.entry.toLowerCase()) return json({ error: "Not your request" }, 403);
      if (r.status !== "out" || r.entryRequestedAt) return json({ error: "Cannot request entry" }, 400);
      const eh = String(b.entryHostel || r.hostel || "").toUpperCase();
      if (!isHostelId(eh)) return json({ error: "entryHostel must be KCA1, KCA2 or KCA3." }, 400);
      r.entryRequestedAt = now;
      r.entryHostel = eh;
    } else if (action === "approve_entry") {
      if (!r.entryRequestedAt) return json({ error: "No entry request pending" }, 400);
      r.status = "returned";
      r.entryTime = now;
      r.entryBy = user.name;
      r.entryRequestedAt = null;
    } else if (action === "reject_entry") {
      if (!r.entryRequestedAt) return json({ error: "No entry request pending" }, 400);
      r.entryRequestedAt = null;
      r.entryHostel = null;
    } else if (action === "admin_mark_returned") {
      if (r.status !== "out") return json({ error: "Student is not outside" }, 400);
      r.status = "returned";
      r.entryTime = now;
      r.entryBy = user.name;
      r.entryRequestedAt = null;
    } else {
      return json({ error: "Unknown action" }, 400);
    }
    save(s);
    return json(r);
  }

  if (route === "/api/reports" && method === "GET") {
    const list = user.isAdmin ? s.reports : s.reports.filter((r) => r.reportedByEntry === user.entry);
    return json({ reports: list });
  }

  if (route === "/api/reports" && method === "POST") {
    const b = await body(init);
    if (b.action === "update_status") {
      if (!user.isAdmin) return json({ error: "Forbidden" }, 403);
      const status = String(b.status ?? "") as ReportStatus;
      if (!["open", "in_progress", "resolved"].includes(status)) return json({ error: "Invalid status" }, 400);
      const rep = s.reports.find((x) => x.id === Number(b.id));
      if (!rep) return json({ error: "Report not found" }, 404);
      rep.status = status;
      save(s);
      return json({ ok: true, report: rep });
    }
    if (user.isAdmin) return json({ error: "Staff cannot file reports" }, 403);
    const category = String(b.category ?? "").trim();
    const description = String(b.description ?? "").trim().slice(0, 500);
    const room = String(b.room ?? "").trim();
    const hostel = String(b.hostel ?? "").trim().toUpperCase();
    if (category !== "cleanliness" && category !== "maintenance") {
      return json({ error: "Category must be 'cleanliness' or 'maintenance'" }, 400);
    }
    if (!description) return json({ error: "Description is required" }, 400);
    if (!/^\d{3}$/.test(room)) return json({ error: "Room must be exactly 3 digits (e.g. 312)" }, 400);
    if (!isHostelId(hostel)) return json({ error: "Hostel must be KCA1, KCA2 or KCA3" }, 400);
    s.repSeq += 1;
    const report: MaintenanceReport = {
      id: s.repSeq,
      category,
      description,
      room,
      hostel,
      status: "open",
      reportedByEntry: user.entry,
      reportedByName: user.name,
      createdAt: new Date().toISOString(),
    };
    s.reports.push(report);
    save(s);
    return json({ ok: true, report }, 201);
  }

  return json({ error: "Not available in demo mode" }, 404);
}

let installed = false;

/** Routes /api calls to an in-browser sandbox while a demo session is active. Real sign-in is untouched. */
export function installDemoFetch() {
  if (!hasWindow() || installed) return;
  installed = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = raw.startsWith("http") ? new URL(raw).pathname + new URL(raw).search : raw;
    if (!path.startsWith("/api/")) return real(input, init);

    if (path === "/api/auth/login") {
      const b = await body(init);
      const entry = String(b.entry ?? "").trim().toLowerCase();
      const name = String(b.name ?? "").trim().toLowerCase();
      if (entry === DEMO_ENTRY && name === DEMO_NAME.toLowerCase()) {
        setDemoRole("student");
        resetDemoData();
        return json({ ok: true, user: STUDENT });
      }
      return real(input, init);
    }

    if (isDemoActive()) return handle(path, (init?.method || "GET").toUpperCase(), init);
    return real(input, init);
  };
}
