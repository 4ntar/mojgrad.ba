// Curated example reports in the local development database (owner request 2026-12-21): two to four per city in
// every lifecycle state, with photos (prisma/seed/examples/CREDITS.md), fixed vote counts held by real vote rows,
// official answers and notices on the city boards. The content lives in prisma/seed/examples/data.ts. This script
// checks all of it against the app's rules (lifecycle table, the seed's routing, office hours, when voting is
// open, feedback windows) before it writes anything, then writes the rows the API would have written, through
// the app's own database role.
//
//   npm run demo:examples
//
// Safe to re-run: a report that already exists is skipped and the notices are replaced. `npm run db:seed`
// deletes every demo notice (these included) and `-- --fresh` empties the tables: run this again after either.
// Since 2026-12-22 the owner wants only these reports in the database, so every report has photos: seed with
// `npm run db:seed -- --fresh --without-generated-reports`, then run this. Field workers then get their open
// tasks here, on these reports (prisma/seed/work.ts, only while the database has no field tasks at all).
import { createHash, randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import {
  FEEDBACK_WINDOW_DAYS,
  LIMITS,
  TERMS_VERSION,
  canTransition,
  isTerminal,
  normalizeForSearch,
  transitionRequirements,
  type ReportStatus,
} from "@mojgrad/shared";
import { loadConfig } from "../src/config/env.ts";
import { createDatabase } from "../src/core/db/database.ts";
import { processUploadedImage } from "../src/core/images/image-pipeline.ts";
import { createLogger } from "../src/core/logging/logger.ts";
import { createStorage, type MediaStorage } from "../src/core/storage/storage.ts";
import type { Prisma, PrismaClient } from "../src/generated/prisma/client.ts";
import { DEMO_DOMAIN } from "../prisma/seed/data/people.ts";
import { seedWorkTasks } from "../prisma/seed/work.ts";
import {
  EXAMPLE_ANNOUNCEMENTS,
  EXAMPLE_REPORTS,
  EXTRA_VOTERS,
  PHOTO_SOURCES,
  type ExamplePhoto,
  type ExampleReport,
  type RelativeTime,
} from "../prisma/seed/examples/data.ts";
import { DAY, HOUR, MINUTE, localTime, withLocalMinutes } from "../prisma/seed/local-time.ts";
import { Rng, hash32 } from "../prisma/seed/prng.ts";
import { distanceMeters } from "../prisma/seed/report-plan.ts";

const PHOTO_DIR = new URL("../prisma/seed/examples/photos/", import.meta.url);
/** Every time in data.ts lies before this local day; a later run moves the reports by whole weeks. */
const AUTHORED_BEFORE = Date.UTC(2026, 11, 22, 12);
const OFFICE_MINUTES = [7 * 60 + 30, 15 * 60 + 30] as const;
const AWAKE_MINUTES = [7 * 60, 23 * 60] as const;
const STAFF_ROLES: ReadonlySet<string> = new Set(["OFFICER", "INSTITUTION_ADMIN"]);
const ORDINALS = ["Prva", "Druga", "Treća", "Četvrta", "Peta", "Šesta"];

// ───────────────────────────── references ─────────────────────────────

interface Person {
  id: string;
  email: string;
  name: string;
  cityId: string | null;
  createdAt: number;
  /** May act as a citizen: an active, verified account without any institution membership (ADR 029). */
  citizen: boolean;
  memberships: { institutionId: string; role: string; grantedAt: number }[];
}

interface UnitRef {
  id: string;
  slug: string;
  parentSlug: string | null;
  lat: number;
  lng: number;
}

interface CityRef {
  id: string;
  slug: string;
  bbox: readonly [number, number, number, number];
  units: Map<string, UnitRef>;
}

interface InstitutionRef {
  id: string;
  slug: string;
  name: string;
  cityId: string;
  categories: ReadonlySet<string>;
  jurisdiction: ReadonlySet<string>;
  departments: ReadonlyMap<string, string>;
}

interface Refs {
  cities: Map<string, CityRef>;
  categories: Map<string, string>;
  institutions: Map<string, InstitutionRef>;
  institutionsById: Map<string, InstitutionRef>;
  /** By the local part of the e-mail. */
  people: Map<string, Person>;
}

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replaceAll("đ", "dj")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/(^\.|\.$)/g, "");

async function loadRefs(db: PrismaClient): Promise<Refs> {
  const [cities, units, categories, institutions, users] = await Promise.all([
    db.city.findMany({ select: { id: true, slug: true, bboxMinLat: true, bboxMinLng: true, bboxMaxLat: true, bboxMaxLng: true } }),
    db.administrativeUnit.findMany({ select: { id: true, cityId: true, slug: true, centerLat: true, centerLng: true, parent: { select: { slug: true } } } }),
    db.category.findMany({ select: { id: true, slug: true } }),
    db.institution.findMany({
      select: {
        id: true,
        slug: true,
        name: true,
        cityId: true,
        categories: { select: { category: { select: { slug: true } } } },
        jurisdictions: { select: { adminUnit: { select: { slug: true } } } },
        departments: { select: { id: true, name: true } },
      },
    }),
    db.user.findMany({
      where: { email: { endsWith: `@${DEMO_DOMAIN}` } },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        status: true,
        deletedAt: true,
        emailVerifiedAt: true,
        primaryCityId: true,
        createdAt: true,
        memberships: { where: { revokedAt: null }, select: { institutionId: true, role: true, grantedAt: true } },
      },
    }),
  ]);
  if (cities.length === 0 || institutions.length === 0) throw new Error("The demo data is missing: run `npm run db:seed` first.");

  const refs: Refs = { cities: new Map(), categories: new Map(), institutions: new Map(), institutionsById: new Map(), people: new Map() };
  for (const c of cities) {
    refs.cities.set(c.slug, { id: c.id, slug: c.slug, bbox: [c.bboxMinLat, c.bboxMinLng, c.bboxMaxLat, c.bboxMaxLng], units: new Map() });
  }
  const cityById = new Map([...refs.cities.values()].map((c) => [c.id, c]));
  for (const u of units) {
    if (u.centerLat === null || u.centerLng === null) continue;
    cityById.get(u.cityId)?.units.set(u.slug, { id: u.id, slug: u.slug, parentSlug: u.parent?.slug ?? null, lat: u.centerLat, lng: u.centerLng });
  }
  for (const c of categories) refs.categories.set(c.slug, c.id);
  for (const i of institutions) {
    const ref: InstitutionRef = {
      id: i.id,
      slug: i.slug,
      name: i.name,
      cityId: i.cityId,
      categories: new Set(i.categories.map((c) => c.category.slug)),
      jurisdiction: new Set(i.jurisdictions.map((j) => j.adminUnit.slug)),
      departments: new Map(i.departments.map((d) => [d.name, d.id])),
    };
    refs.institutions.set(i.slug, ref);
    refs.institutionsById.set(i.id, ref);
  }
  for (const u of users) {
    const memberships = u.memberships.map((m) => ({ institutionId: m.institutionId, role: m.role, grantedAt: m.grantedAt.getTime() }));
    refs.people.set(u.email.slice(0, -DEMO_DOMAIN.length - 1), {
      id: u.id,
      email: u.email,
      name: u.displayName,
      cityId: u.primaryCityId,
      createdAt: u.createdAt.getTime(),
      citizen: u.role === "CITIZEN" && u.status === "ACTIVE" && !u.deletedAt && !!u.emailVerifiedAt && memberships.length === 0,
      memberships,
    });
  }
  return refs;
}

/** The institution the demo seed routes a category to in a unit (prisma/seed/report-plan.ts). */
function routedInstitution(refs: Refs, city: CityRef, unit: UnitRef, category: string): string | null {
  const candidates = [...refs.institutions.values()].filter((i) => i.cityId === city.id && i.categories.has(category)).sort((a, b) => a.slug.localeCompare(b.slug));
  const scope = [unit.slug, unit.parentSlug].filter((s): s is string => s !== null);
  const local = candidates.find((i) => scope.some((s) => i.jurisdiction.has(s)));
  const citywide = candidates.find((i) => i.jurisdiction.size === 0);
  return (local ?? citywide)?.slug ?? null;
}

/** Voters beyond the seed's citizens (data.ts). Each account is made once and never changed afterwards. */
async function ensureVoters(db: PrismaClient, refs: Refs): Promise<number> {
  const rng = new Rng(hash32("mojgrad-example:voters"));
  let created = 0;
  for (const [i, v] of EXTRA_VOTERS.entries()) {
    const local = slugify(v.name);
    // Drawn for every voter, so the dates do not depend on which accounts already exist.
    const joined = withLocalMinutes(Date.UTC(2026, 1, 2, 12) + rng.int(0, 230) * DAY, rng.int(8 * 60, 22 * 60));
    const existing = refs.people.get(local);
    if (existing) {
      if (!existing.citizen) throw new Error(`${existing.email} already exists and cannot act as a citizen.`);
      continue;
    }
    const city = refs.cities.get(v.city);
    if (!city) throw new Error(`Voter ${v.name}: unknown city ${v.city}`);
    const email = `${local}@${DEMO_DOMAIN}`;
    const row = await db.user.create({
      data: {
        email,
        displayName: v.name,
        primaryCityId: city.id,
        role: "CITIZEN",
        status: "ACTIVE",
        emailVerifiedAt: new Date(joined + 6 * MINUTE),
        isProfilePublic: i % 6 !== 5,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(joined),
        createdAt: new Date(joined),
        updatedAt: new Date(joined),
      },
      select: { id: true },
    });
    refs.people.set(local, { id: row.id, email, name: v.name, cityId: city.id, createdAt: joined, citizen: true, memberships: [] });
    created += 1;
  }
  return created;
}

// ───────────────────────────── time ─────────────────────────────

function clockMinutes(text: string, what: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  if (!m) throw new Error(`${what}: bad time "${text}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "YYYY-MM-DD HH:MM" in Europe/Sarajevo, moved by `shiftDays` calendar days. */
function stampMs(stamp: string, shiftDays: number, what: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(stamp);
  if (!m) throw new Error(`${what}: bad time "${stamp}"`);
  return withLocalMinutes(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + shiftDays, 12), clockMinutes(m[4]!, what));
}

const inOffice = (ms: number) => {
  const t = localTime(ms);
  return t.weekday <= 4 && t.minutes >= OFFICE_MINUTES[0] && t.minutes <= OFFICE_MINUTES[1];
};
const awake = (ms: number) => {
  const t = localTime(ms);
  return t.minutes >= AWAKE_MINUTES[0] && t.minutes <= AWAKE_MINUTES[1];
};
const show = (ms: number) =>
  new Intl.DateTimeFormat("bs-BA", { timeZone: "Europe/Sarajevo", dateStyle: "short", timeStyle: "short" }).format(new Date(ms));

/** A day relative to `now` (noon-anchored, so daylight saving cannot move it to another date), at a local time. */
function relativeMs(r: RelativeTime, now: number, what: string): number {
  const noon = withLocalMinutes(now, 12 * 60);
  const minutes = clockMinutes(r.time, what);
  if ("days" in r) return withLocalMinutes(noon + r.days * DAY, minutes);
  let ahead = (r.nextWeekday - 1 - localTime(noon).weekday + 7) % 7;
  if (ahead === 0) ahead = 7;
  return withLocalMinutes(noon + ahead * DAY, minutes);
}

/** `count` working days before today, at a local time. */
function workdaysAgoMs(count: number, time: string, now: number, what: string): number {
  let day = withLocalMinutes(now, 12 * 60);
  for (let left = count; left > 0; ) {
    day -= DAY;
    if (localTime(day).weekday <= 4) left -= 1;
  }
  return withLocalMinutes(day, clockMinutes(time, what));
}

/** A front-loaded time inside the open windows, before `until` and not before `notBefore`, while people are awake. */
function pickTime(windows: readonly (readonly [number, number])[], rng: Rng, notBefore: number, until: number): number | null {
  const spans = windows
    .map(([a, b]) => [Math.max(a, notBefore) + MINUTE, Math.min(b, until) - MINUTE] as const)
    .filter(([a, b]) => b > a);
  const total = spans.reduce((sum, [a, b]) => sum + (b - a), 0);
  if (total <= 0) return null;
  const mean = Math.max(total * 0.3, 2 * HOUR);
  for (let attempt = 0; attempt < 500; attempt++) {
    let offset = rng.exponential(mean);
    if (offset >= total) offset = rng.float(0, total);
    for (const [a, b] of spans) {
      if (offset < b - a) {
        const t = Math.floor((a + offset) / MINUTE) * MINUTE;
        if (t >= a && awake(t)) return t;
        break;
      }
      offset -= b - a;
    }
  }
  return null;
}

/** Older notifications are more likely read, a few hours after they arrived (as in the demo seed). */
function readAt(createdAt: number, rng: Rng, now: number): Date | null {
  const age = now - createdAt;
  const chance = age > 14 * DAY ? 0.93 : age > 3 * DAY ? 0.7 : 0.35;
  if (!rng.chance(chance)) return null;
  const read = createdAt + Math.min(Math.max(rng.logNormal(5 * HOUR, 1.2), 2 * MINUTE), 7 * DAY);
  return read < now - MINUTE ? new Date(read) : null;
}

// ───────────────────────────── texts ─────────────────────────────

/** The visible credit for CC BY and CC BY-SA photos (CC0 needs none). */
function creditFor(photos: readonly ExamplePhoto[], what: string): string | null {
  const lines: string[] = [];
  for (const [i, p] of photos.entries()) {
    const source = PHOTO_SOURCES[p.file];
    if (!source) throw new Error(`${what}: ${p.file} has no entry in PHOTO_SOURCES`);
    if (source.licence === "CC0 1.0") continue;
    const label = photos.length > 1 ? `${ORDINALS[i] ?? `${i + 1}.`} fotografija` : "Fotografija";
    lines.push(`${label}: ${source.author} / Wikimedia Commons, ${source.licence}${source.platesBlurred ? " (zamućene registarske tablice)" : ""}`);
  }
  return lines.length ? lines.join("\n") : null;
}

const withCredit = (text: string, credit: string | null) => (credit ? `${text}\n\n${credit}` : text);

function checkLength(what: string, text: string | null | undefined, max: number, min = 0): void {
  const length = text?.length ?? 0;
  if (length > max || (text !== null && text !== undefined && length < min)) throw new Error(`${what}: ${length} characters (allowed ${min}–${max})`);
}

/** Stable idempotency key of an example report (a UUID, like the app's clientSubmissionId). */
function submissionIdOf(key: string): string {
  const h = createHash("sha256").update(`mojgrad.ba example report ${key}`).digest("hex");
  const variant = ((Number.parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

// ───────────────────────────── plan ─────────────────────────────

interface PlannedImage {
  id: string;
  file: string;
  alt: string;
  kind: "EVIDENCE" | "PROGRESS" | "RESOLUTION";
  uploaderId: string;
  statusHistoryId: string | null;
  position: number;
  uploadedAt: number;
  attachedAt: number;
}

interface Plan {
  report: Prisma.ReportUncheckedCreateInput & { id: string; status: ReportStatus };
  history: Prisma.ReportStatusHistoryCreateManyInput[];
  assignment: Prisma.ReportAssignmentCreateManyInput | null;
  feedback: Prisma.ResolutionFeedbackCreateManyInput[];
  comments: Prisma.ReportCommentCreateManyInput[];
  votes: Prisma.ReportVoteCreateManyInput[];
  followers: Prisma.ReportFollowerCreateManyInput[];
  images: PlannedImage[];
  /** `reportNumber` in `data` is filled in once the database has assigned it. */
  notifications: Prisma.NotificationCreateManyInput[];
}

interface Canonical {
  id: string;
  number: number;
  cityId: string;
  categoryId: string;
  createdAt: number;
  status: ReportStatus;
}

interface PlanContext {
  refs: Refs;
  now: number;
  shiftDays: number;
  pool: readonly Person[];
  canonicals: ReadonlyMap<string, Canonical>;
}

function planReport(x: ExampleReport, ctx: PlanContext): Plan {
  const { refs, now } = ctx;
  const fail = (message: string): never => {
    throw new Error(`${x.key}: ${message}`);
  };
  const rng = new Rng(hash32(`mojgrad-example:${x.key}`));
  const at = (stamp: string) => stampMs(stamp, ctx.shiftDays, x.key);

  // Place and routing, as the seed files reports.
  const city = refs.cities.get(x.city) ?? fail(`unknown city ${x.city}`);
  const unit = city.units.get(x.unit) ?? fail(`unknown unit ${x.unit} in ${x.city}`);
  const categoryId = refs.categories.get(x.category) ?? fail(`unknown category ${x.category}`);
  const institution = refs.institutions.get(x.institution) ?? fail(`unknown institution ${x.institution}`);
  if (institution.cityId !== city.id) fail(`${x.institution} is not in ${x.city}`);
  const departmentId = institution.departments.get(x.department) ?? fail(`${x.institution} has no department "${x.department}"`);
  const routed = routedInstitution(refs, city, unit, x.category);
  if (routed !== x.institution) fail(`the seed routes ${x.category} in ${x.unit} to ${routed ?? "nobody"}, not ${x.institution}`);
  const [minLat, minLng, maxLat, maxLng] = city.bbox;
  if (x.lat < minLat || x.lat > maxLat || x.lng < minLng || x.lng > maxLng) fail("the location is outside the city");
  if (distanceMeters(x.lat, x.lng, unit.lat, unit.lng) > 400) fail(`the location is more than 400 m from ${x.unit}`);

  // People.
  const person = (local: string) => refs.people.get(local) ?? fail(`no demo account ${local}@${DEMO_DOMAIN}`);
  const citizen = (local: string, ms: number, what: string): Person => {
    const p = person(local);
    if (!p.citizen) fail(`${local} cannot act as a citizen (${what})`);
    if (p.createdAt >= ms) fail(`${local}'s account is newer than ${what}`);
    if (!awake(ms)) fail(`${what} at ${show(ms)} is outside 07:00–23:00`);
    return p;
  };
  const staff = (local: string, ms: number, what: string, institutionId?: string) => {
    const p = person(local);
    const inCity = p.memberships.filter((m) => STAFF_ROLES.has(m.role) && refs.institutionsById.get(m.institutionId)?.cityId === city.id);
    const m = institutionId ? inCity.find((mm) => mm.institutionId === institutionId) : (inCity.find((mm) => mm.institutionId === institution.id) ?? inCity[0]);
    if (!m) return fail(`${local} is not an officer of ${institutionId ? x.institution : `an institution in ${x.city}`} (${what})`);
    if (m.grantedAt >= ms) fail(`${local} became staff after ${what}`);
    if (!inOffice(ms)) fail(`${what} at ${show(ms)} is outside office hours`);
    return { person: p, institutionId: m.institutionId };
  };

  // The report as the citizen sent it.
  const createdAt = at(x.at);
  if (createdAt >= now) fail("the report is in the future");
  const reportId = rng.uuidv7(createdAt);
  const author = citizen(x.author, createdAt, "the report");
  if (x.photos.length < 1 || x.photos.length > LIMITS.citizenImagesPerReport) fail("a report needs one to six photos");
  const description = withCredit(x.description, creditFor(x.photos, x.key));
  checkLength(`${x.key} title`, x.title, LIMITS.reportTitle.max, LIMITS.reportTitle.min);
  checkLength(`${x.key} description`, description, LIMITS.reportDescription.max, LIMITS.reportDescription.min);
  checkLength(`${x.key} address`, x.address, LIMITS.addressText.max);
  checkLength(`${x.key} location note`, x.locationNote, LIMITS.locationNote.max);
  const images: PlannedImage[] = x.photos.map((p, i) => {
    checkLength(`${x.key} ${p.file} alt text`, p.alt, 200, 1);
    // Uploaded in order while the citizen filled in the form.
    const uploadedAt = createdAt - (x.photos.length - i) * 2 * MINUTE;
    return { id: rng.uuidv7(uploadedAt), file: p.file, alt: p.alt, kind: "EVIDENCE", uploaderId: author.id, statusHistoryId: null, position: i, uploadedAt, attachedAt: createdAt };
  });

  // The canonical report of a duplicate.
  const canonical = x.duplicateOf ? (ctx.canonicals.get(x.duplicateOf) ?? fail(`unknown original ${x.duplicateOf}`)) : null;
  if (canonical) {
    if (canonical.cityId !== city.id || canonical.categoryId !== categoryId || canonical.createdAt >= createdAt) fail("the original must be an earlier report of the same city and category");
    if (canonical.status === "DUPLICATE" || canonical.status === "REJECTED") fail("the original is a duplicate or rejected");
  }

  // The lifecycle, one workspace action at a time.
  const history: Prisma.ReportStatusHistoryCreateManyInput[] = [
    { id: rng.uuidv7(createdAt), reportId, fromStatus: null, toStatus: "SUBMITTED", changedById: author.id, institutionId: null, reason: null, isPublic: true, feedbackId: null, createdAt: new Date(createdAt) },
  ];
  const statusEvents: { historyId: string; from: ReportStatus; to: ReportStatus; ms: number; actorId: string }[] = [];
  const feedback: (Prisma.ResolutionFeedbackCreateManyInput & { id: string; userId: string; resolutionCycle: number })[] = [];
  const queue = [...(x.feedback ?? [])].map((f) => ({ ...f, ms: at(f.at) })).sort((a, b) => a.ms - b.ms);
  let queued = 0;
  let status: ReportStatus = "SUBMITTED";
  let last = createdAt;
  let cycle = 0;
  let resolvedAt: number | null = null;
  let estimate: number | null = null;
  let firstVerifiedAt: number | null = null;
  let openSince: number | null = createdAt;
  const voteWindows: (readonly [number, number])[] = [];

  const takeFeedback = (before: number) => {
    for (; queued < queue.length && queue[queued]!.ms < before; queued++) {
      const f = queue[queued]!;
      const since = resolvedAt;
      if (status !== "RESOLVED" || since === null) return fail(`feedback at ${f.at} while the report is ${status}`);
      if (f.ms <= since || f.ms - since > FEEDBACK_WINDOW_DAYS * DAY) fail(`feedback at ${f.at} is outside its ${FEEDBACK_WINDOW_DAYS}-day window`);
      const who = citizen(f.by, f.ms, "resolution feedback");
      if (feedback.some((r) => r.userId === who.id && r.resolutionCycle === cycle)) fail(`${f.by} answered twice in one resolution cycle`);
      checkLength(`${x.key} feedback`, f.comment, 1000);
      feedback.push({
        id: rng.uuidv7(f.ms),
        reportId,
        userId: who.id,
        resolutionCycle: cycle,
        type: f.type,
        comment: f.comment,
        // Confirmations need no review; "not resolved" waits for staff (lifecycle.service.ts).
        review: f.type === "CONFIRMED_RESOLVED" ? "ACCEPTED" : "PENDING",
        reviewedById: null,
        reviewedAt: null,
        reviewNote: null,
        createdAt: new Date(f.ms),
      });
    }
  };

  for (const e of x.events) {
    const ms = at(e.at);
    if (ms <= last) fail(`${e.to} at ${e.at} does not come after the previous step`);
    if (ms >= now) fail(`${e.to} at ${e.at} is in the future`);
    takeFeedback(ms);
    if (!canTransition(status, e.to)) fail(`${status} → ${e.to} is not an allowed transition`);
    const requirements = transitionRequirements(status, e.to);
    const actor = staff(e.by, ms, `${e.to} at ${e.at}`, institution.id);
    const credit = e.photo ? creditFor([e.photo], x.key) : null;
    let reason = e.reason ? withCredit(e.reason, credit) : credit;
    if (requirements.reasonRequired && !reason?.trim()) fail(`${e.to} needs a reason`);
    if (requirements.duplicateTargetRequired) {
      if (!canonical) fail("DUPLICATE needs `duplicateOf`");
      else reason = reason?.replaceAll("{ref}", `#${canonical.number}`) ?? null;
    }
    checkLength(`${x.key} ${e.to} reason`, reason, LIMITS.reason.max);
    const historyId = rng.uuidv7(ms);

    // Reopening is the review of a citizen's "not resolved" answer (lifecycle.service.ts reviewFeedback).
    let feedbackId: string | null = null;
    if (e.to === "REOPENED") {
      const answer = [...feedback].reverse().find((f) => f.type === "NOT_RESOLVED" && f.review === "PENDING" && f.resolutionCycle === cycle);
      if (!answer) return fail("REOPENED needs a pending „nije riješeno” answer in this cycle");
      Object.assign(answer, { review: "ACCEPTED", reviewedById: actor.person.id, reviewedAt: new Date(ms), reviewNote: reason });
      feedbackId = answer.id;
    }
    history.push({
      id: historyId,
      reportId,
      fromStatus: status,
      toStatus: e.to,
      changedById: actor.person.id,
      institutionId: actor.institutionId,
      reason,
      isPublic: true,
      feedbackId,
      createdAt: new Date(ms),
    });
    if (e.photo) {
      checkLength(`${x.key} ${e.photo.file} alt text`, e.photo.alt, 200, 1);
      const uploadedAt = ms - rng.int(3, 15) * MINUTE;
      images.push({ id: rng.uuidv7(uploadedAt), file: e.photo.file, alt: e.photo.alt, kind: e.photo.kind, uploaderId: actor.person.id, statusHistoryId: historyId, position: 0, uploadedAt, attachedAt: ms });
    }
    if (e.estimate) {
      // Any status change may set one (lifecycle.service.ts), but not one that closes the report.
      if (isTerminal(e.to)) fail(`${e.to} carries no new estimate`);
      estimate = at(e.estimate);
      if (estimate <= ms) fail("the estimate is not after the change");
    }
    // Voting closes while the report is resolved, rejected or a duplicate (reportPolicy.vote).
    if (isTerminal(e.to) && openSince !== null) {
      voteWindows.push([openSince, ms]);
      openSince = null;
    } else if (!isTerminal(e.to) && openSince === null) {
      openSince = ms;
    }
    if (e.to === "VERIFIED" && firstVerifiedAt === null) firstVerifiedAt = ms;
    if (e.to === "RESOLVED") {
      cycle += 1;
      resolvedAt = ms;
    } else if (e.to === "REOPENED") {
      resolvedAt = null;
    }
    statusEvents.push({ historyId, from: status, to: e.to, ms, actorId: actor.person.id });
    status = e.to;
    last = ms;
  }
  takeFeedback(now);
  if (queued < queue.length) fail("feedback in the future");
  if (openSince !== null) voteWindows.push([openSince, now]);
  if ((status === "DUPLICATE") !== Boolean(canonical)) fail("`duplicateOf` belongs only to a duplicate");

  // Routing: the seed assigns exactly the reports that reached VERIFIED, shortly before.
  let assignment: Prisma.ReportAssignmentCreateManyInput | null = null;
  if ((firstVerifiedAt !== null) !== Boolean(x.assignment)) fail("a report is assigned exactly when it reaches VERIFIED");
  if (x.assignment && firstVerifiedAt !== null) {
    const ms = at(x.assignment.at);
    if (ms <= createdAt || ms > firstVerifiedAt) fail("the assignment must come after the report and by its verification");
    const by = staff(x.assignment.by, ms, "the assignment");
    checkLength(`${x.key} assignment note`, x.assignment.note, 500);
    assignment = {
      id: rng.uuidv7(ms),
      reportId,
      institutionId: institution.id,
      departmentId,
      assignedById: by.person.id,
      note: x.assignment.note ?? null,
      dueAt: null,
      endedAt: null,
      endedById: null,
      createdAt: new Date(ms),
    };
  }

  // Comments and official answers (engagement.service.ts).
  interface PlannedComment {
    id: string;
    authorId: string;
    institutionId: string | null;
    ms: number;
    parentId: string | null;
    parentAuthorId: string | null;
    body: string;
  }
  const comments: PlannedComment[] = [];
  const byLocalId = new Map<string, PlannedComment>();
  for (const c of [...(x.comments ?? [])].sort((a, b) => at(a.at) - at(b.at))) {
    const ms = at(c.at);
    if (ms <= createdAt || ms >= now) fail(`comment ${c.id} is outside the report's life`);
    checkLength(`${x.key} comment ${c.id}`, c.body, LIMITS.comment.max, LIMITS.comment.min);
    const parent = c.replyTo ? (byLocalId.get(c.replyTo) ?? fail(`comment ${c.id} answers an unknown or later comment`)) : null;
    if (parent?.parentId) fail(`comment ${c.id} answers a reply (one reply level)`);
    const official = c.official ? staff(c.by, ms, `official answer ${c.id}`) : null;
    const planned: PlannedComment = {
      id: rng.uuidv7(ms),
      authorId: official ? official.person.id : citizen(c.by, ms, `comment ${c.id}`).id,
      institutionId: official?.institutionId ?? null,
      ms,
      parentId: parent?.id ?? null,
      parentAuthorId: parent?.authorId ?? null,
      body: c.body,
    };
    comments.push(planned);
    byLocalId.set(c.id, planned);
  }
  const firstOfficial = comments.find((c) => c.institutionId !== null)?.ms ?? Infinity;

  // Votes: real rows, as many as the counters say. Commenting citizens vote before they comment.
  const forced = new Map<string, { person: Person; value: 1 | -1; before: number }>();
  for (const c of x.comments ?? []) {
    if (c.official || c.by === x.author || forced.has(c.by)) continue;
    forced.set(c.by, { person: person(c.by), value: c.vote ?? 1, before: at(c.at) });
  }
  const forcedDown = [...forced.values()].filter((f) => f.value === -1).length;
  const forcedUp = forced.size - forcedDown;
  if (forcedUp > x.votes.up || forcedDown > x.votes.down) fail("more commenting voters than votes");
  const taken = new Set([author.id, ...[...forced.values()].map((f) => f.person.id)]);
  const eligible = ctx.pool.filter((p) => !taken.has(p.id) && p.createdAt < createdAt - DAY);
  const ordered = [...rng.shuffle(eligible.filter((p) => p.cityId === city.id)), ...rng.shuffle(eligible.filter((p) => p.cityId !== city.id))];
  const needed = x.votes.up + x.votes.down - forced.size;
  if (ordered.length < needed) fail(`only ${ordered.length + forced.size} demo citizens can vote, ${x.votes.up + x.votes.down} needed`);
  const chosen = ordered.slice(0, needed);
  const against = new Set(rng.sample([...chosen.keys()], x.votes.down - forcedDown));
  const voters = [...forced.values(), ...chosen.map((p, i) => ({ person: p, value: against.has(i) ? (-1 as const) : (1 as const), before: now }))];
  const votes: Prisma.ReportVoteCreateManyInput[] = [];
  const votedAt = new Map<string, number>();
  for (const v of voters) {
    const t = pickTime(voteWindows, rng, Math.max(createdAt, v.person.createdAt), v.before) ?? fail(`no open moment for ${v.person.email}'s vote`);
    votes.push({ reportId, userId: v.person.id, value: v.value, createdAt: new Date(t), updatedAt: new Date(t) });
    votedAt.set(v.person.id, t);
  }

  // Followers: the author from the start, and some supporters right after they voted.
  const followSince = new Map<string, number>([[author.id, createdAt]]);
  const supporters = votes.filter((v) => v.value === 1).map((v) => v.userId);
  if (supporters.length < x.followers) fail("more followers than supporters");
  for (const userId of rng.sample(supporters, x.followers)) followSince.set(userId, Math.min(votedAt.get(userId)! + rng.int(0, 2) * MINUTE, now - MINUTE));
  const followers = [...followSince].map(([userId, since]) => ({ userId, reportId, createdAt: new Date(since) }));

  // Notifications, as the services write them (lifecycle.service.ts notifyStatus, engagement.service.ts).
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  const audience = (ms: number) => new Set([author.id, ...[...followSince].filter(([, since]) => since <= ms).map(([userId]) => userId)]);
  const notify = (row: Omit<Prisma.NotificationCreateManyInput, "id" | "readAt" | "createdAt" | "pushPending" | "reportId">, ms: number) =>
    notifications.push({ id: rng.uuidv7(ms), reportId, ...row, readAt: readAt(ms, rng, now), pushPending: false, createdAt: new Date(ms) });
  for (const e of statusEvents) {
    for (const userId of audience(e.ms)) {
      if (userId === e.actorId) continue;
      notify(
        { userId, type: "REPORT_STATUS_CHANGED", actorInstitutionId: institution.id, dedupeKey: `status:${e.historyId}`, data: { fromStatus: e.from, toStatus: e.to, reportNumber: 0, title: x.title } },
        e.ms,
      );
    }
  }
  for (const c of comments) {
    const told = new Set<string>();
    if (c.institutionId !== null) {
      for (const userId of audience(c.ms)) {
        if (userId === c.authorId) continue;
        told.add(userId);
        notify({ userId, type: "REPORT_OFFICIAL_RESPONSE", commentId: c.id, actorInstitutionId: c.institutionId, dedupeKey: `official:${c.id}`, data: { reportNumber: 0, title: x.title } }, c.ms);
      }
    }
    if (c.parentAuthorId && c.parentAuthorId !== c.authorId && !told.has(c.parentAuthorId)) {
      notify(
        { userId: c.parentAuthorId, type: "COMMENT_REPLY", commentId: c.id, actorInstitutionId: c.institutionId, dedupeKey: `reply:${c.id}`, data: { reportNumber: 0, title: x.title } },
        c.ms,
      );
    }
  }

  const firstResponse = Math.min(statusEvents[0]?.ms ?? Infinity, assignment ? (assignment.createdAt as Date).getTime() : Infinity, firstOfficial);
  const updatedAt = Math.max(last, ...votes.map((v) => (v.createdAt as Date).getTime()), ...comments.map((c) => c.ms), ...followSince.values());
  const upvotes = votes.filter((v) => v.value === 1).length;
  return {
    report: {
      id: reportId,
      cityId: city.id,
      categoryId,
      authorId: author.id,
      adminUnitId: unit.id,
      title: x.title,
      description,
      searchText: normalizeForSearch(`${x.title} ${description} ${x.address}`),
      latitude: x.lat,
      longitude: x.lng,
      addressText: x.address,
      locationNote: x.locationNote ?? null,
      status,
      statusChangedAt: new Date(last),
      severity: x.severity ?? "UNASSESSED",
      estimatedResolutionAt: estimate === null ? null : new Date(estimate),
      duplicateOfId: canonical?.id ?? null,
      isAnonymousPublic: x.anonymous ?? false,
      clientSubmissionId: submissionIdOf(x.key),
      upvoteCount: upvotes,
      downvoteCount: votes.length - upvotes,
      commentCount: comments.length,
      followerCount: followers.length,
      firstResponseAt: Number.isFinite(firstResponse) ? new Date(firstResponse) : null,
      resolvedAt: status === "RESOLVED" && resolvedAt !== null ? new Date(resolvedAt) : null,
      resolutionCycle: cycle,
      contentState: "VISIBLE",
      isDemo: true,
      createdAt: new Date(createdAt),
      updatedAt: new Date(updatedAt),
    },
    history,
    assignment,
    feedback: feedback.map((f) => ({ ...f })),
    comments: comments.map((c) => ({
      id: c.id,
      reportId,
      authorId: c.authorId,
      parentId: c.parentId,
      body: c.body,
      isOfficial: c.institutionId !== null,
      institutionId: c.institutionId,
      contentState: "VISIBLE",
      createdAt: new Date(c.ms),
      updatedAt: new Date(c.ms),
    })),
    votes,
    followers,
    images,
    notifications,
  };
}

// ───────────────────────────── write ─────────────────────────────

/** Stores the photos (WebP variants, as an upload would), then writes the report's rows in one transaction. */
async function insertPlan(db: PrismaClient, storage: MediaStorage, plan: Plan): Promise<number> {
  const stored: { image: PlannedImage; key: string; widths: number[]; width: number; height: number; sizeBytes: number; placeholder: string }[] = [];
  try {
    for (const image of plan.images) {
      const processed = await processUploadedImage(await readFile(new URL(image.file, PHOTO_DIR)), "image/jpeg");
      const month = new Date(image.uploadedAt);
      const key = `reports/${month.getUTCFullYear()}/${String(month.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
      stored.push({ image, key, widths: processed.variants.map((v) => v.slot), width: processed.width, height: processed.height, sizeBytes: processed.sizeBytes, placeholder: processed.placeholder });
      for (const v of processed.variants) await storage.put(`${key}/${v.slot}.webp`, v.body, "image/webp");
    }
    return await db.$transaction(
      async (tx) => {
        const { number } = await tx.report.create({ data: plan.report, select: { number: true } });
        if (plan.feedback.length) await tx.resolutionFeedback.createMany({ data: plan.feedback });
        await tx.reportStatusHistory.createMany({ data: plan.history });
        if (plan.assignment) await tx.reportAssignment.create({ data: plan.assignment });
        if (plan.comments.length) await tx.reportComment.createMany({ data: plan.comments });
        if (plan.votes.length) await tx.reportVote.createMany({ data: plan.votes });
        await tx.reportFollower.createMany({ data: plan.followers });
        await tx.reportImage.createMany({
          data: stored.map(({ image, key, widths, width, height, sizeBytes, placeholder }) => ({
            id: image.id,
            reportId: plan.report.id,
            uploaderId: image.uploaderId,
            kind: image.kind,
            state: "ATTACHED" as const,
            statusHistoryId: image.statusHistoryId,
            storageKey: key,
            widths,
            width,
            height,
            sizeBytes,
            placeholder,
            altText: image.alt,
            position: image.position,
            expiresAt: null,
            createdAt: new Date(image.uploadedAt),
            updatedAt: new Date(image.attachedAt),
          })),
        });
        if (plan.notifications.length) {
          await tx.notification.createMany({
            data: plan.notifications.map((n) => ({ ...n, data: { ...(n.data as Record<string, string | number | null>), reportNumber: number } })),
          });
        }
        return number;
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  } catch (err) {
    for (const s of stored) await storage.deletePrefix(s.key).catch(() => undefined);
    throw err;
  }
}

/** The notices: each replaces an earlier copy of itself (same institution and title). */
async function writeAnnouncements(db: PrismaClient, refs: Refs, now: number): Promise<number> {
  const rows = EXAMPLE_ANNOUNCEMENTS.map((a) => {
    const what = `notice "${a.title}"`;
    const fail = (message: string): never => {
      throw new Error(`${what}: ${message}`);
    };
    const city = refs.cities.get(a.city) ?? fail(`unknown city ${a.city}`);
    const institution = refs.institutions.get(a.institution) ?? fail(`unknown institution ${a.institution}`);
    if (institution.cityId !== city.id) fail(`${a.institution} is not in ${a.city}`);
    const author = refs.people.get(a.author) ?? fail(`no demo account ${a.author}`);
    const membership = author.memberships.find((m) => m.institutionId === institution.id && STAFF_ROLES.has(m.role)) ?? fail(`${a.author} is not an officer of ${a.institution}`);
    const published = workdaysAgoMs(a.published.workdaysAgo, a.published.time, now, what);
    if (published >= now || published <= membership.grantedAt || !inOffice(published)) fail("bad publication time");
    if ((a.from === null) !== (a.until === null)) fail("a notice has both dates or neither");
    const from = a.from ? relativeMs(a.from, now, what) : null;
    const until = a.until ? relativeMs(a.until, now, what) : null;
    if (from !== null && until !== null && until <= from) fail("it ends before it starts");
    checkLength(`${what} title`, a.title, 160, 3);
    checkLength(`${what} body`, a.body, 4000, 10);
    checkLength(`${what} area`, a.area, 200);
    return {
      institutionId: institution.id,
      cityId: city.id,
      authorId: author.id,
      type: a.type,
      title: a.title,
      body: a.body,
      affectedArea: a.area,
      validFrom: from === null ? null : new Date(from),
      validUntil: until === null ? null : new Date(until),
      publishedAt: new Date(published),
      isDemo: true,
      // Never pushed: these are examples, not news for anyone's phone.
      pushPending: false,
      createdAt: new Date(published),
      updatedAt: new Date(published),
    };
  });
  await db.$transaction([
    ...rows.map((r) => db.officialAnnouncement.deleteMany({ where: { institutionId: r.institutionId, title: r.title, isDemo: true } })),
    db.officialAnnouncement.createMany({ data: rows }),
  ]);
  return rows.length;
}

// ───────────────────────────── main ─────────────────────────────

async function main(): Promise<void> {
  const config = loadConfig({ ...process.env, LOG_LEVEL: "silent" });
  const dbName = new URL(config.DATABASE_URL).pathname.slice(1);
  if (config.isProduction || !dbName.endsWith("_dev")) {
    throw new Error(`Refusing to add example data to "${dbName}": only a local *_dev database may hold it.`);
  }
  const keys = EXAMPLE_REPORTS.map((x) => x.key);
  if (new Set(keys).size !== keys.length) throw new Error("Two example reports share a key.");
  for (const file of Object.keys(PHOTO_SOURCES)) await access(new URL(file, PHOTO_DIR));

  const database = createDatabase(config, createLogger(config));
  const db = database.prisma;
  const storage = createStorage(config, db);
  try {
    const now = Math.floor(Date.now() / MINUTE) * MINUTE;
    const authoredBefore = withLocalMinutes(AUTHORED_BEFORE, 0);
    const shiftDays = 7 * Math.max(0, Math.floor((now - authoredBefore) / (7 * DAY)));
    const refs = await loadRefs(db);
    const newVoters = await ensureVoters(db, refs);
    const pool = [...refs.people.values()].filter((p) => p.citizen).sort((a, b) => a.email.localeCompare(b.email));
    const examples = [...EXAMPLE_REPORTS].sort((a, b) => stampMs(a.at, 0, a.key) - stampMs(b.at, 0, b.key));

    // Which examples are already there (idempotency: the author's clientSubmissionId, as for an app upload).
    const existing = new Map<string, Canonical>();
    for (const x of examples) {
      const author = refs.people.get(x.author);
      if (!author) throw new Error(`${x.key}: no demo account ${x.author}@${DEMO_DOMAIN}`);
      const row = await db.report.findFirst({
        where: { authorId: author.id, clientSubmissionId: submissionIdOf(x.key) },
        select: { id: true, number: true, cityId: true, categoryId: true, createdAt: true, status: true },
      });
      if (row) existing.set(x.key, { ...row, createdAt: row.createdAt.getTime() });
    }

    // Check every example, stored or not, before writing anything (an original not stored yet gets a stand-in
    // number here). So a run also re-checks edits to data.ts.
    const dryRun = new Map(existing);
    for (const x of examples) {
      const plan = planReport(x, { refs, now, shiftDays, pool, canonicals: dryRun });
      if (!existing.has(x.key)) {
        dryRun.set(x.key, { id: plan.report.id, number: 0, cityId: plan.report.cityId, categoryId: plan.report.categoryId, createdAt: (plan.report.createdAt as Date).getTime(), status: plan.report.status });
      }
    }

    const canonicals = new Map(existing);
    const lines: string[] = [];
    for (const x of examples) {
      if (existing.has(x.key)) continue;
      const plan = planReport(x, { refs, now, shiftDays, pool, canonicals });
      const number = await insertPlan(db, storage, plan);
      canonicals.set(x.key, { id: plan.report.id, number, cityId: plan.report.cityId, categoryId: plan.report.categoryId, createdAt: (plan.report.createdAt as Date).getTime(), status: plan.report.status });
      const up = plan.votes.filter((v) => v.value === 1).length;
      lines.push(`  ${x.key.padEnd(5)} #${number}  ${plan.report.status.padEnd(12)} ${String(up).padStart(3)} for, ${String(plan.votes.length - up).padStart(2)} against, ${plan.images.length} photo(s)  ${x.title}`);
    }
    const notices = await writeAnnouncements(db, refs, now);
    const work = await seedWorkTasks(db, new Date(now));

    console.log(`Example reports in ${dbName}: ${lines.length} added, ${existing.size} already there.`);
    for (const line of lines) console.log(line);
    console.log(`Voters: ${EXTRA_VOTERS.length} extra demo citizens (${newVoters} new). Notices on the city boards: ${notices}.`);
    console.log(work.skipped ? `Field tasks: ${work.existing} already there, none added.` : `Field tasks: ${work.tasks} open tasks for ${work.workers} workers.`);
  } finally {
    await database.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
