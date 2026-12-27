#!/usr/bin/env node
// Draws the database ER diagrams for the presentation, in crow's foot notation, straight from
// apps/api/prisma/schema.prisma: an overview of every table grouped by area, then one page per
// area with every column, key and foreign key. Only the Bosnian labels, the grouping and the page
// layouts below are written by hand; tables, columns, types, keys and relations come from the schema.
//
// Output: docs/erd/mojgrad-erd.pdf (all pages) and docs/erd/png/*.png (one image per page).
// Run from the repository root: node scripts/erd/generate-erd.mjs
// It renders with the installed Google Chrome (as the e2e tests do), Consolas for code and the
// Inter font the web app already depends on.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCHEMA_FILE = path.join(ROOT, "apps/api/prisma/schema.prisma");
const MIGRATIONS_DIR = path.join(ROOT, "apps/api/prisma/migrations");
const FONT_CSS = path.join(ROOT, "node_modules/@fontsource-variable/inter/wght.css");
const OUT_DIR = path.join(ROOT, "docs/erd");

// 16:9 pages for a projector. Content that does not fit is scaled down to the content area.
const PAGE_W = 2048;
const PAGE_H = 1152;
const PNG_SCALE = 1.5;

// Everything sits on an 8 px grid: box edges, row centres, ports and routed lines.
const CELL = 8;
const HEADER = 64;
const ROW = 24;
const PORT = 28; // straight end of every line, where the crow's foot is drawn
const SLOT = 16; // spacing of line ends arriving on the same side of a box
const MARGIN = 64;

const SANS = "'Inter Variable', 'Segoe UI', sans-serif";
const MONO = "Consolas, 'Cascadia Mono', monospace";
const INK = "#182232";
const INK_SOFT = "#424E60";
const INK_MUTED = "#6B7585";
const LINE = "#3D4A5C";
const BORDER = "#CFD5DE";
const ZEBRA = "#F4F6F9";
const PK_FILL = "#F5C542";
const PK_TEXT = "#4A3500";

// ---------------------------------------------------------------------------------------------
// Areas, labels and layouts (the only hand-written part)
// ---------------------------------------------------------------------------------------------

const AREAS = [
  {
    key: "prijave",
    name: "Prijave",
    slug: "prijave",
    color: "#6F33B7",
    about:
      "Prijava problema s fotografijama, historija statusa, dodjele institucijama i povratne informacije građana.",
    tables: [
      "reports",
      "categories",
      "report_images",
      "report_status_history",
      "report_assignments",
      "resolution_feedback",
    ],
  },
  {
    key: "ucesce",
    name: "Učešće građana",
    slug: "ucesce-gradjana",
    color: "#A3195B",
    about: "Glasovi, komentari i službeni odgovori, spremljene i praćene prijave.",
    tables: ["report_votes", "report_comments", "saved_reports", "report_followers"],
  },
  {
    key: "korisnici",
    name: "Korisnici i pristup",
    slug: "korisnici-i-pristup",
    color: "#2350C9",
    about:
      "Nalozi, prijava Google nalogom, sesije i jednokratni linkovi za potvrdu adrese i novu lozinku.",
    tables: ["users", "user_identities", "oauth_signups", "sessions", "auth_tokens"],
  },
  {
    key: "gradovi",
    name: "Gradovi i institucije",
    slug: "gradovi-i-institucije",
    color: "#0B7A75",
    about:
      "Gradovi i njihova područja, institucije i njihova nadležnost, odjeli i članstva osoblja.",
    tables: [
      "cities",
      "administrative_units",
      "institutions",
      "institution_jurisdictions",
      "institution_categories",
      "departments",
      "institution_memberships",
    ],
  },
  {
    key: "teren",
    name: "Terenski rad",
    slug: "terenski-rad",
    color: "#B54708",
    about: "Pozivnice za terenske radnike i zadaci koje im službenici daju na prijavama.",
    tables: ["worker_invitations", "work_tasks"],
  },
  {
    key: "obavjestenja",
    name: "Obavještenja",
    slug: "obavjestenja",
    color: "#0369A1",
    about: "Obavještenja u aplikaciji i njihove postavke, te obavještenja na telefonu (Web Push).",
    tables: [
      "notifications",
      "notification_preferences",
      "push_subscriptions",
      "push_preferences",
      "push_daily_marks",
    ],
  },
  {
    key: "inicijative",
    name: "Inicijative",
    slug: "inicijative",
    color: "#237A3B",
    about: "Građanske akcije i volontiranje: podrške, učesnici, fotografije i novosti.",
    tables: [
      "citizen_initiatives",
      "initiative_images",
      "initiative_supports",
      "initiative_participants",
      "initiative_updates",
    ],
  },
  {
    key: "ploca",
    name: "Oglasna ploča i vijesti",
    slug: "oglasna-ploca-i-vijesti",
    color: "#8A5A00",
    about: "Službena obavještenja institucija, izvori vijesti i vijesti (naslov i link).",
    tables: ["official_announcements", "news_sources", "news_articles"],
  },
  {
    key: "moderacija",
    name: "Moderacija i zapisnik",
    slug: "moderacija-i-zapisnik",
    color: "#B42318",
    about: "Prijave neprikladnog sadržaja i zapisnik osjetljivih radnji.",
    tables: ["content_flags", "audit_logs"],
  },
  {
    key: "zrak",
    name: "Kvalitet zraka",
    slug: "kvalitet-zraka",
    color: "#5E6B00",
    about: "Posljednje mjerenje svake službene stanice (WAQI) i stanje preuzimanja po gradu.",
    tables: ["air_quality_stations", "air_quality_city_states"],
  },
  {
    key: "pomocne",
    name: "Pomoćne tabele",
    slug: "pomocne-tabele",
    color: "#4B5565",
    about: "Keš pretrage adresa i fotografije spremljene u bazu kada server nema stalni disk.",
    tables: ["geocode_cache", "media_objects"],
  },
];

const LABELS = {
  reports: "Prijave",
  categories: "Kategorije problema",
  report_images: "Fotografije prijava",
  report_status_history: "Historija statusa",
  report_assignments: "Dodjele institucijama",
  resolution_feedback: "Povratne informacije o rješenju",
  report_votes: "Glasovi",
  report_comments: "Komentari i službeni odgovori",
  saved_reports: "Spremljene prijave",
  report_followers: "Praćenja prijava",
  users: "Korisnici",
  user_identities: "Povezani Google nalozi",
  oauth_signups: "Google registracije na čekanju",
  sessions: "Sesije",
  auth_tokens: "Linkovi za potvrdu i lozinku",
  cities: "Gradovi",
  administrative_units: "Administrativne jedinice",
  institutions: "Institucije",
  institution_jurisdictions: "Nadležnost po područjima",
  institution_categories: "Kategorije koje obrađuje",
  departments: "Odjeli",
  institution_memberships: "Članstva osoblja",
  worker_invitations: "Pozivnice radnicima",
  work_tasks: "Terenski zadaci",
  notifications: "Obavještenja (Aktivnosti)",
  notification_preferences: "Postavke obavještenja",
  push_subscriptions: "Pretplate za Web Push",
  push_preferences: "Vrste obavještenja na telefonu",
  push_daily_marks: "Slanja jednom dnevno",
  citizen_initiatives: "Građanske inicijative",
  initiative_images: "Fotografije inicijativa",
  initiative_supports: "Podrške",
  initiative_participants: "Učesnici",
  initiative_updates: "Novosti",
  official_announcements: "Službena obavještenja",
  news_sources: "Izvori vijesti",
  news_articles: "Vijesti",
  content_flags: "Prijave neprikladnog sadržaja",
  audit_logs: "Zapisnik radnji",
  air_quality_stations: "Mjerne stanice",
  air_quality_city_states: "Stanje preuzimanja po gradu",
  geocode_cache: "Keš pretrage adresa",
  media_objects: "Fotografije u bazi",
};

// Columns of boxes, left to right. "@name" is a reference to a table of another area (a stub);
// a stub may appear more than once to keep lines short. A line goes to the nearest copy, or to the
// column that "via" names for it ("4:1" is the second copy in column 4). Each foreign key is drawn on the page of the area that owns it, so
// every one of them appears exactly once across the area pages.
const LAYOUTS = {
  prijave: {
    gutters: [128, 200, 168, 176],
    columns: [
      { items: ["@cities", "@administrative_units", "categories"] },
      { items: ["reports"] },
      { items: ["report_images", "@work_tasks", "@users"], align: "end" },
      { items: ["report_status_history", "resolution_feedback", "report_assignments"], gap: 24 },
      { items: ["@users", "@institutions", "@departments", "@users"], gap: 48 },
    ],
    via: { "report_assignments.assigned_by_id": "4:1", "report_assignments.ended_by_id": "4:1" },
  },
  ucesce: {
    loops: { report_comments: "right" },
    via: {
      "report_votes.report_id": 0,
      "saved_reports.report_id": 0,
      "report_followers.report_id": 0,
    },
    columns: [
      { items: ["@reports"] },
      { items: ["report_votes", "saved_reports", "report_followers"] },
      { items: ["@reports", "@users", "@institutions"] },
      { items: ["report_comments"] },
    ],
  },
  korisnici: {
    columns: [
      { items: ["@cities", "@institutions"] },
      { items: ["users"] },
      { items: ["user_identities", "auth_tokens"], gap: 64 },
      { items: ["sessions", "oauth_signups"] },
    ],
  },
  gradovi: {
    loops: { administrative_units: "left" },
    columns: [
      { items: ["administrative_units"] },
      { items: ["cities", "institution_jurisdictions"] },
      { items: ["institutions", "@users"] },
      { items: ["departments", "institution_categories", "institution_memberships"] },
      { items: ["@categories"] },
    ],
  },
  teren: {
    columns: [
      { items: ["@reports", "@institution_memberships", "@report_status_history"] },
      { items: ["work_tasks"] },
      { items: ["@institutions", "@users"], gap: 96 },
      { items: ["worker_invitations"] },
    ],
  },
  obavjestenja: {
    columns: [
      { items: ["@reports", "@report_comments", "@institutions"] },
      { items: ["notifications", "notification_preferences"] },
      { items: ["@users"] },
      { items: ["push_subscriptions", "push_preferences"] },
      { items: ["@sessions", "push_daily_marks"], gap: 96 },
    ],
  },
  inicijative: {
    columns: [
      { items: ["initiative_supports", "initiative_participants", "@users"] },
      { items: ["citizen_initiatives"] },
      { items: ["@cities", "@users", "@institutions"] },
      { items: ["initiative_images", "initiative_updates"] },
    ],
  },
  ploca: {
    columns: [
      { items: ["news_sources"] },
      { items: ["news_articles", "@cities"] },
      { items: ["official_announcements"] },
      { items: ["@institutions", "@users"] },
    ],
  },
  moderacija: {
    columns: [
      { items: ["@reports", "@report_comments", "@report_images", "@citizen_initiatives"] },
      { items: ["content_flags"] },
      { items: ["@users"] },
      { items: ["audit_logs"] },
    ],
  },
  zrak: {
    columns: [
      { items: ["air_quality_stations"] },
      { items: ["@cities"] },
      { items: ["air_quality_city_states"] },
    ],
  },
  pomocne: {
    gutters: [192],
    columns: [{ items: ["geocode_cache"] }, { items: ["media_objects"] }],
  },
};

// Overview: area panels on a grid, [row, column]. The places were chosen by trying many
// arrangements and keeping the one whose connectors cross least; the run prints the count.
const OVERVIEW_GRID = {
  moderacija: [0, 0],
  prijave: [0, 1],
  ucesce: [0, 2],
  korisnici: [1, 0],
  teren: [1, 1],
  obavjestenja: [1, 2],
  pomocne: [1, 3],
  inicijative: [2, 0],
  ploca: [2, 1],
  gradovi: [2, 2],
  zrak: [2, 3],
};
// Connectors between panels that are not neighbours in a row or a column: the sides they use, for
// the two areas in alphabetical order of their keys, so they go around the panel between them.
const OVERVIEW_SIDES = {
  "gradovi|inicijative": ["bottom", "bottom"],
  "gradovi|ucesce": ["right", "right"],
  "inicijative|moderacija": ["left", "left"],
  "korisnici|obavjestenja": ["top", "top"],
  "moderacija|ucesce": ["top", "top"],
};

// ---------------------------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------------------------

const SCALARS = new Set([
  "String",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "Boolean",
  "DateTime",
  "Json",
  "Bytes",
]);

function splitList(text) {
  return text
    .split(",")
    .map((s) => s.trim().replace(/\(.*$/, ""))
    .filter(Boolean);
}

function listArg(text, key) {
  const match = text.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`));
  return match ? splitList(match[1]) : null;
}

function parseSchema(src) {
  const models = [];
  const enums = new Set();
  let cur = null;
  for (const raw of src.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!cur) {
      const block = line.match(/^(model|enum)\s+(\w+)\s*\{/);
      if (block)
        cur = {
          kind: block[1],
          name: block[2],
          table: block[2],
          fields: [],
          ids: null,
          uniques: [],
        };
      continue;
    }
    if (line === "}") {
      if (cur.kind === "model") models.push(cur);
      else enums.add(cur.name);
      cur = null;
      continue;
    }
    if (!line || cur.kind === "enum") continue;
    if (line.startsWith("@@")) {
      const map = line.match(/^@@map\("([^"]+)"\)/);
      if (map) cur.table = map[1];
      const id = line.match(/^@@id\(\[([^\]]*)\]/);
      if (id) cur.ids = splitList(id[1]);
      const unique = line.match(/^@@unique\(\[([^\]]*)\]/);
      if (unique) cur.uniques.push(splitList(unique[1]));
      continue;
    }
    const field = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (!field) continue;
    const [, name, type, list, optional, attrs] = field;
    const relation = attrs.match(/@relation\(([^)]*)\)/);
    cur.fields.push({
      name,
      type,
      list: Boolean(list),
      optional: Boolean(optional),
      id: /(^|\s)@id(\s|$)/.test(attrs),
      unique: /@unique\b/.test(attrs),
      column: attrs.match(/@map\("([^"]+)"\)/)?.[1] ?? name,
      dbType: attrs.match(/@db\.(\w+)/)?.[1] ?? null,
      dbArgs: attrs.match(/@db\.\w+\(([^)]*)\)/)?.[1] ?? null,
      relation: relation
        ? { fields: listArg(relation[1], "fields"), references: listArg(relation[1], "references") }
        : null,
    });
  }
  const modelNames = new Set(models.map((m) => m.name));
  for (const model of models) {
    for (const f of model.fields) {
      f.kind = SCALARS.has(f.type)
        ? "scalar"
        : modelNames.has(f.type)
          ? "object"
          : enums.has(f.type)
            ? "enum"
            : "scalar";
    }
  }
  return { models, enumCount: enums.size };
}

function sqlType(f) {
  let type;
  if (f.kind === "enum") type = f.type;
  else if (f.type === "String") {
    type =
      { Uuid: "uuid", Inet: "inet", VarChar: `varchar(${f.dbArgs})`, Char: `char(${f.dbArgs})` }[
        f.dbType
      ] ?? "text";
  } else if (f.type === "DateTime")
    type = { Timestamptz: "timestamptz", Date: "date" }[f.dbType] ?? "timestamp";
  else if (f.type === "Int") type = f.dbType === "SmallInt" ? "smallint" : "int";
  else
    type =
      {
        BigInt: "bigint",
        Float: "float8",
        Decimal: "numeric",
        Boolean: "bool",
        Json: "jsonb",
        Bytes: "bytea",
      }[f.type] ?? f.type;
  return f.list ? `${type}[]` : type;
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

function buildTables(schema) {
  const byModel = new Map(schema.models.map((m) => [m.name, m]));
  const tables = new Map();
  for (const m of schema.models) {
    const field = (name) => m.fields.find((f) => f.name === name);
    const pk = m.ids ?? m.fields.filter((f) => f.id).map((f) => f.name);
    const fks = [];
    for (const f of m.fields) {
      if (f.kind !== "object" || !f.relation?.fields) continue;
      const target = byModel.get(f.type);
      const fields = f.relation.fields;
      const oneToOne =
        (fields.length === 1 && field(fields[0]).unique) ||
        sameSet(pk, fields) ||
        m.uniques.some((u) => sameSet(u, fields));
      fks.push({
        table: m.table,
        columns: fields.map((n) => field(n).column),
        target: target.table,
        targetColumns: f.relation.references.map(
          (n) => target.fields.find((x) => x.name === n).column,
        ),
        optional: f.optional,
        oneToOne,
      });
    }
    const fkByColumn = new Map(fks.flatMap((fk) => fk.columns.map((c) => [c, fk])));
    const columns = m.fields
      .filter((f) => f.kind !== "object")
      .map((f) => ({
        name: f.column,
        type: sqlType(f),
        nullable: f.optional,
        pk: pk.includes(f.name),
        unique: f.unique && !(pk.length === 1 && pk[0] === f.name),
        fk: fkByColumn.get(f.column) ?? null,
      }));
    const compositeUniques = m.uniques
      .filter((u) => u.length > 1)
      .map((u) => u.map((n) => field(n).column));
    tables.set(m.table, { name: m.table, columns, fks, compositeUniques });
  }
  return tables;
}

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

const snap = (v) => Math.round(v / CELL) * CELL;
const ceil8 = (v) => Math.ceil(v / CELL) * CELL;
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function plural(n, one, few, many) {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return `${n} ${one}`;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

function mix(hex, amount) {
  // Mix a colour with white: amount 0 = white, 1 = the colour.
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(255 + (c - 255) * amount),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function text(
  x,
  y,
  value,
  { size, weight = 400, family = SANS, fill = INK, anchor = "start", opacity = 1, italic = false },
) {
  const style = italic ? ' font-style="italic"' : "";
  const op = opacity === 1 ? "" : ` fill-opacity="${opacity}"`;
  return `<text x="${x}" y="${y}" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${op} text-anchor="${anchor}"${style}>${esc(value)}</text>`;
}

const FONTS = {
  header: `700 18px ${MONO}`,
  label: `600 14px ${SANS}`,
  column: `400 15px ${MONO}`,
  columnPk: `700 15px ${MONO}`,
  type: `400 13.5px ${MONO}`,
  footer: `500 13px ${SANS}`,
  stubName: `700 17px ${MONO}`,
  stubLabel: `500 13px ${SANS}`,
  pillName: `700 16px ${MONO}`,
  pillLabel: `500 13px ${SANS}`,
  hub: `700 12px ${SANS}`,
  panelTitle: `700 21px ${SANS}`,
  panelMeta: `500 14px ${SANS}`,
};

// ---------------------------------------------------------------------------------------------
// Line routing: A* on the 8 px grid, around boxes, keeping lines apart
// ---------------------------------------------------------------------------------------------

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
// touch: a line that ends one or two cells from another line running the same way reads as one line.
const COST = { bend: 10, overlap: 60, cross: 14, near: 3, near2: 1, touch: 16, touch2: 8 };

class MinHeap {
  constructor() {
    this.keys = [];
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(item, key) {
    const { keys, items } = this;
    let i = items.length;
    keys.push(key);
    items.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      items[i] = items[p];
      i = p;
    }
    keys[i] = key;
    items[i] = item;
  }
  pop() {
    const { keys, items } = this;
    const top = items[0];
    const lastKey = keys.pop();
    const lastItem = items.pop();
    if (items.length > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= items.length) break;
        if (c + 1 < items.length && keys[c + 1] < keys[c]) c += 1;
        if (keys[c] >= lastKey) break;
        keys[i] = keys[c];
        items[i] = items[c];
        i = c;
      }
      keys[i] = lastKey;
      items[i] = lastItem;
    }
    return top;
  }
}

class Router {
  constructor(width, height, cost = COST) {
    this.cost = { touch: 0, touch2: 0, ...cost };
    this.cols = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    // How many lines pass through each cell, per direction, so a line can be taken out again.
    this.horizontal = new Uint16Array(n);
    this.vertical = new Uint16Array(n);
  }

  block(x0, y0, x1, y1) {
    const i0 = Math.max(0, Math.floor(x0 / CELL));
    const i1 = Math.min(this.cols - 1, Math.floor((x1 - 1) / CELL));
    const j0 = Math.max(0, Math.floor(y0 / CELL));
    const j1 = Math.min(this.rows - 1, Math.floor((y1 - 1) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) this.blocked[j * this.cols + i] = 1;
  }

  cell(x, y) {
    return Math.floor(y / CELL) * this.cols + Math.floor(x / CELL);
  }

  // from/to: port points (cell centres); fromDir: direction leaving the source box;
  // toDir: direction of the last move into the target box. Returns points or null.
  route(from, fromDir, to, toDir) {
    const { cols, rows } = this;
    const start = this.cell(from.x, from.y);
    const goal = this.cell(to.x, to.y);
    const gi = goal % cols;
    const gj = Math.floor(goal / cols);
    const n = cols * rows * 4;
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new MinHeap();
    const s0 = start * 4 + fromDir;
    cost[s0] = 0;
    heap.push(s0, 0);
    let found = -1;
    while (heap.size > 0) {
      const s = heap.pop();
      if (done[s]) continue;
      done[s] = 1;
      const c = s >> 2;
      const dir = s & 3;
      if (c === goal) {
        found = s;
        break;
      }
      const ci = c % cols;
      const cj = Math.floor(c / cols);
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (dir ^ 2)) continue;
        const ni = ci + DX[nd];
        const nj = cj + DY[nd];
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
        const nc = nj * cols + ni;
        if (this.blocked[nc] && nc !== goal) continue;
        const weights = this.cost;
        let step = 1 + (nd !== dir ? weights.bend : 0);
        if (nd % 2 === 0) {
          if (this.horizontal[nc]) step += weights.overlap;
          if (this.vertical[nc]) step += weights.cross;
          step += this.near(this.horizontal, ni, nj, 0, 1);
          if (weights.touch)
            step += this.near(this.horizontal, ni, nj, 1, 0, weights.touch, weights.touch2);
        } else {
          if (this.vertical[nc]) step += weights.overlap;
          if (this.horizontal[nc]) step += weights.cross;
          step += this.near(this.vertical, ni, nj, 1, 0);
          if (weights.touch)
            step += this.near(this.vertical, ni, nj, 0, 1, weights.touch, weights.touch2);
        }
        if (nc === goal && nd !== toDir) step += weights.bend;
        const ns = nc * 4 + nd;
        const next = cost[s] + step;
        if (next < cost[ns]) {
          cost[ns] = next;
          prev[ns] = s;
          heap.push(ns, next + Math.abs(ni - gi) + Math.abs(nj - gj));
        }
      }
    }
    if (found < 0) return null;
    const cells = [];
    for (let s = found; s >= 0; s = prev[s]) cells.push(s >> 2);
    cells.reverse();
    const points = cells.map((c) => ({
      x: (c % cols) * CELL + CELL / 2,
      y: Math.floor(c / cols) * CELL + CELL / 2,
    }));
    this.mark(points);
    const path = simplify(points);
    path.raw = points;
    return path;
  }

  // Cost of running next to lines that go the same way, one or two cells away (across the
  // direction of travel), or of ending next to one (along it).
  near(flags, i, j, di, dj, w1 = this.cost.near, w2 = this.cost.near2) {
    let sum = 0;
    for (let d = 1; d <= 2; d++) {
      for (const s of [-1, 1]) {
        const ii = i + s * d * di;
        const jj = j + s * d * dj;
        if (ii >= 0 && jj >= 0 && ii < this.cols && jj < this.rows && flags[jj * this.cols + ii])
          sum += d === 1 ? w1 : w2;
      }
    }
    return sum;
  }

  mark(points, delta = 1) {
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1];
      const b = points[k];
      const flags = a.y === b.y ? this.horizontal : this.vertical;
      flags[this.cell(a.x, a.y)] += delta;
      flags[this.cell(b.x, b.y)] += delta;
    }
  }

  markSegment(a, b) {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / CELL;
    const pts = [];
    for (let k = 0; k <= steps; k++)
      pts.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
    this.mark(pts);
  }
}

function simplify(points) {
  const out = [points[0]];
  for (let k = 1; k < points.length - 1; k++) {
    const a = out[out.length - 1];
    const b = points[k];
    const c = points[k + 1];
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) continue;
    out.push(b);
  }
  if (points.length > 1) out.push(points[points.length - 1]);
  return out;
}

function roundedPath(points, radius = 7) {
  let d = `M${points[0].x},${points[0].y}`;
  for (let k = 1; k < points.length - 1; k++) {
    const a = points[k - 1];
    const b = points[k];
    const c = points[k + 1];
    const r = Math.min(
      radius,
      Math.hypot(b.x - a.x, b.y - a.y) / 2,
      Math.hypot(c.x - b.x, c.y - b.y) / 2,
    );
    const p1 = { x: b.x + Math.sign(a.x - b.x) * r, y: b.y + Math.sign(a.y - b.y) * r };
    const p2 = { x: b.x + Math.sign(c.x - b.x) * r, y: b.y + Math.sign(c.y - b.y) * r };
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last.x},${last.y}`;
}

// Crow's foot ends. edge: point on the box; out: +1 when the line leaves to the right, -1 to the left.
function endSymbol(edge, out, kind, color = LINE) {
  const at = (d) => edge.x + out * d;
  const bar = (d) =>
    `<line x1="${at(d)}" y1="${edge.y - 7}" x2="${at(d)}" y2="${edge.y + 7}" stroke="${color}" stroke-width="2.2"/>`;
  const ring = (d) =>
    `<circle cx="${at(d)}" cy="${edge.y}" r="4.6" fill="#fff" stroke="${color}" stroke-width="2"/>`;
  const foot = `<path d="M${at(14)},${edge.y} L${edge.x},${edge.y - 8} M${at(14)},${edge.y} L${edge.x},${edge.y} M${at(14)},${edge.y} L${edge.x},${edge.y + 8}" stroke="${color}" stroke-width="2" fill="none"/>`;
  if (kind === "one") return bar(9) + bar(15);
  if (kind === "zeroOrOne") return bar(9) + ring(20);
  return foot + ring(21);
}

// ---------------------------------------------------------------------------------------------
// Text measurement in the browser (exact widths for layout)
// ---------------------------------------------------------------------------------------------

function fontFaceCss() {
  const css = fs.readFileSync(FONT_CSS, "utf8");
  const files = path.dirname(FONT_CSS);
  const blocks = css.split("/*").filter((b) => /inter-latin(-ext)?-wght-normal \*\//.test(b));
  return blocks
    .map((b) => {
      const face = b.slice(b.indexOf("@font-face"));
      return face.replace(/url\(\.\/files\/([^)]+)\)/, (_, file) => {
        const data = fs.readFileSync(path.join(files, "files", file)).toString("base64");
        return `url(data:font/woff2;base64,${data})`;
      });
    })
    .join("\n");
}

async function measureTexts(page, entries) {
  return page.evaluate(async (list) => {
    const { document } = globalThis;
    const fonts = [...new Set(list.map(([, font]) => font))];
    await Promise.all(fonts.map((font) => document.fonts.load(font, "AČćšžđ")));
    const ctx = document.createElement("canvas").getContext("2d");
    return list.map(([value, font]) => {
      ctx.font = font;
      return ctx.measureText(value).width;
    });
  }, entries);
}

class Measurer {
  constructor() {
    this.wanted = new Map();
    this.widths = new Map();
  }
  want(value, font) {
    this.wanted.set(`${font}|${value}`, [value, font]);
  }
  async run(page) {
    const entries = [...this.wanted.values()];
    const widths = await measureTexts(page, entries);
    entries.forEach(([value, font], k) => this.widths.set(`${font}|${value}`, widths[k]));
  }
  w(value, font) {
    const width = this.widths.get(`${font}|${value}`);
    if (width === undefined) throw new Error(`Not measured: ${value} (${font})`);
    return width;
  }
}

// ---------------------------------------------------------------------------------------------
// Boxes
// ---------------------------------------------------------------------------------------------

function typeText(col) {
  return col.nullable ? `${col.type}?` : col.type;
}

function badgesOf(col) {
  const out = [];
  if (col.pk) out.push("PK");
  if (col.fk) out.push("FK");
  if (col.unique) out.push("UQ");
  return out;
}

function stubSubLabel(table, areaOf) {
  const area = areaOf.get(table);
  return `${LABELS[table]} · cjelina ${area.no}`;
}

function wantTexts(m, tables, areaOf) {
  for (const t of tables.values()) {
    m.want(t.name, FONTS.header);
    m.want(LABELS[t.name], FONTS.label);
    m.want(t.name, FONTS.stubName);
    m.want(stubSubLabel(t.name, areaOf), FONTS.stubLabel);
    m.want(t.name, FONTS.pillName);
    m.want(LABELS[t.name], FONTS.pillLabel);
    for (const c of t.columns) {
      m.want(c.name, c.pk ? FONTS.columnPk : FONTS.column);
      m.want(typeText(c), FONTS.type);
    }
    for (const u of t.compositeUniques) m.want(u.join(" + "), FONTS.footer);
  }
  for (const a of AREAS) m.want(a.name, FONTS.panelTitle);
  for (const value of Object.values(LEGEND)) m.want(value, LEGEND_FONT);
  for (const a of AREAS) m.want(`str. ${a.no + 1}`, FONTS.panelMeta);
}

function fullBox(t, area, m) {
  const badgeSlots = Math.max(0, ...t.columns.map((c) => badgesOf(c).length));
  const badgeArea = badgeSlots === 0 ? 0 : badgeSlots * 30 + 6;
  let width = Math.max(m.w(t.name, FONTS.header), m.w(LABELS[t.name], FONTS.label)) + 32;
  for (const c of t.columns) {
    width = Math.max(
      width,
      14 +
        badgeArea +
        m.w(c.name, c.pk ? FONTS.columnPk : FONTS.column) +
        24 +
        m.w(typeText(c), FONTS.type) +
        14,
    );
  }
  for (const u of t.compositeUniques)
    width = Math.max(width, 14 + 36 + m.w(u.join(" + "), FONTS.footer) + 14);
  const height = HEADER + ROW * t.columns.length + ROW * t.compositeUniques.length + CELL;
  return { kind: "full", table: t.name, area, w: ceil8(width), h: height, badgeArea, t };
}

function stubBox(t, ownArea, m, areaOf) {
  const width =
    Math.max(m.w(t.name, FONTS.stubName), m.w(stubSubLabel(t.name, areaOf), FONTS.stubLabel)) + 32;
  return {
    kind: "stub",
    table: t.name,
    area: areaOf.get(t.name),
    w: ceil8(Math.max(width, 200)),
    h: 88,
    t,
    ownArea,
  };
}

// ---------------------------------------------------------------------------------------------
// Area page: layout, routing and drawing
// ---------------------------------------------------------------------------------------------

// Positions for boxes kept in order with at least `gap` between them, as close as they can be to
// their targets (weighted least squares, by pool-adjacent-violators), all within lo..hi.
function placeInOrder(items, lo, hi, gap) {
  const offsets = [];
  let total = 0;
  for (const item of items) {
    offsets.push(total);
    total += item.h + gap;
  }
  total -= gap;
  const blocks = [];
  items.forEach((item, k) => {
    const w = item.w ?? 1;
    blocks.push({ sum: (item.target - offsets[k]) * w, w, n: 1 });
    while (blocks.length > 1) {
      const a = blocks[blocks.length - 2];
      const b = blocks[blocks.length - 1];
      if (a.sum / a.w <= b.sum / b.w) break;
      a.sum += b.sum;
      a.w += b.w;
      a.n += b.n;
      blocks.pop();
    }
  });
  const z = blocks.flatMap((b) => Array(b.n).fill(b.sum / b.w));
  return z.map((v, k) => snap(Math.min(Math.max(v, lo), hi - total)) + offsets[k]);
}

function layoutArea(area, tables, areaOf, m) {
  const spec = LAYOUTS[area.key];
  const own = new Set(area.tables);
  const seen = new Set();
  const columns = spec.columns.map((col, ci) => {
    const boxes = col.items.map((item, k) => {
      const isStub = item.startsWith("@");
      const name = isStub ? item.slice(1) : item;
      const t = tables.get(name);
      if (!t) throw new Error(`${area.key}: unknown table ${name}`);
      if (!isStub) {
        if (!own.has(name)) throw new Error(`${area.key}: ${name} belongs to another area`);
        if (seen.has(name)) throw new Error(`${area.key}: ${name} placed twice`);
        seen.add(name);
      }
      const box = isStub ? stubBox(t, area, m, areaOf) : fullBox(t, area, m);
      return Object.assign(box, { id: `${ci}:${k}`, col: ci, incoming: { left: [], right: [] } });
    });
    return { ...col, boxes };
  });
  for (const name of own)
    if (!seen.has(name)) throw new Error(`${area.key}: ${name} is missing from the layout`);

  // Column x positions; full boxes in a column share one width, stubs are centred.
  let x = MARGIN;
  columns.forEach((col, ci) => {
    const fullW = Math.max(0, ...col.boxes.filter((b) => b.kind === "full").map((b) => b.w));
    col.w = Math.max(fullW, ...col.boxes.map((b) => b.w));
    col.x = x;
    for (const b of col.boxes) {
      if (b.kind === "full") b.w = fullW;
      b.x = b.kind === "full" ? x : x + snap((col.w - b.w) / 2);
    }
    x += col.w + (spec.gutters?.[ci] ?? 144);
  });

  // Every foreign key owned by this area, with its target box and sides.
  const boxes = columns.flatMap((c) => c.boxes);
  const ownBox = new Map(boxes.filter((b) => b.kind === "full").map((b) => [b.table, b]));
  const lines = [];
  for (const name of area.tables) {
    const t = tables.get(name);
    const src = ownBox.get(name);
    for (const fk of t.fks) {
      let dst = ownBox.get(fk.target);
      if (!dst) {
        const via = spec.via?.[`${name}.${fk.columns[0]}`];
        const [viaCol, viaNth = 0] = via === undefined ? [] : String(via).split(":").map(Number);
        let stubs = boxes.filter(
          (b) =>
            b.kind === "stub" && b.table === fk.target && (via === undefined || b.col === viaCol),
        );
        if (via !== undefined) stubs = stubs.slice(viaNth, viaNth + 1);
        if (stubs.length === 0)
          throw new Error(`${area.key}: no box for ${fk.target} (${name}.${fk.columns.join(",")})`);
        stubs.sort(
          (a, b) => Math.abs(a.col - src.col) - Math.abs(b.col - src.col) || b.col - a.col,
        );
        dst = stubs[0];
      }
      const key = `${name}.${fk.columns[0]}`;
      let srcSide;
      let dstSide;
      if (dst === src) {
        srcSide = dstSide =
          spec.loops?.[name] ?? (src.col === columns.length - 1 ? "left" : "right");
      } else if (dst.col > src.col) {
        srcSide = "right";
        dstSide = "left";
      } else if (dst.col < src.col) {
        srcSide = "left";
        dstSide = "right";
      } else {
        srcSide = dstSide =
          spec.sides?.[key] ?? (src.col === columns.length - 1 ? "left" : "right");
      }
      const line = {
        fk,
        key,
        src,
        dst,
        srcSide,
        dstSide,
        row: t.columns.findIndex((c) => c.name === fk.columns[0]),
      };
      dst.incoming[dstSide].push(line);
      lines.push(line);
    }
  }

  // Stub heights grow with the number of lines that arrive on one side.
  for (const b of boxes) {
    if (b.kind !== "stub") continue;
    const n = Math.max(b.incoming.left.length, b.incoming.right.length, 1);
    b.h = Math.max(88, SLOT * (n + 1) + 8);
  }

  // Column y positions.
  const stackH = (col) =>
    col.boxes.reduce((s, b) => s + b.h, 0) + (col.boxes.length - 1) * (col.gap ?? 32);
  const contentH = Math.max(...columns.map(stackH));
  for (const col of columns) {
    const h = stackH(col);
    let y =
      MARGIN +
      (col.align === "end" ? contentH - h : col.align === "start" ? 0 : snap((contentH - h) / 2));
    for (const b of col.boxes) {
      b.y = y;
      y += b.h + (col.gap ?? 32);
    }
  }
  const width = Math.max(...columns.map((c) => c.x + c.w)) + MARGIN;
  const height = MARGIN + contentH + MARGIN;

  // Line ends: the source row on one side, the target slots spread around the key row.
  const edgeX = (b, side) => (side === "right" ? b.x + b.w : b.x);
  for (const line of lines) {
    line.from = {
      x: edgeX(line.src, line.srcSide),
      y: line.src.y + HEADER + ROW * line.row + ROW / 2,
    };
  }
  // Lines take the slots in the order of their rows. A line from the box to itself takes the lowest
  // slot, next to its own row, so it crosses nothing. On a stub, lines from boxes in the same column
  // run closest to the column, so they take the end slots on the side they come from, nested: the
  // nearer row takes the slot nearer to it.
  const order = (b, l) =>
    b.kind === "stub" && l.src.col === b.col ? (l.from.y < b.y ? -1e6 : 1e6) - l.from.y : l.from.y;
  for (const b of boxes) {
    for (const list of [b.incoming.left, b.incoming.right]) {
      list.sort(
        (p, q) => Number(p.src === p.dst) - Number(q.src === q.dst) || order(b, p) - order(b, q),
      );
    }
  }

  // Slots on one side of a box: in the order of the source rows, at least SLOT apart, on the grid
  // of row centres; on a full box from the top of the header down to the key row, never next to
  // another column, and anywhere along the side of a stub. A line that can arrive level with its
  // row runs straight. One that has to bend should bend clearly (a one-cell step looks like a slip),
  // and it must not arrive level with a row that sends another line this way, or the two would meet
  // end to end and read as one line.
  const facingRows = (b, side) =>
    new Set(
      lines
        .filter((l) =>
          side === "left"
            ? l.srcSide === "right" && l.from.x <= b.x
            : l.srcSide === "left" && l.from.x >= b.x + b.w,
        )
        .map((l) => l.from.y),
    );
  const slotsFor = (b, side) => {
    const list = b.incoming[side];
    if (list.length === 0) return { cost: 0, ys: [] };
    const taken = facingRows(b, side);
    const positions = [];
    const lastY = b.kind === "stub" ? b.y + b.h - 12 : b.y + HEADER + ROW / 2;
    for (let y = b.y + 12; y <= lastY; y += CELL) positions.push(y);
    const price = (line, y) => {
      const d = Math.abs(y - line.from.y);
      if (d === 0) return 0;
      return 10 + d / CELL + (d <= CELL ? 8 : 0) + (taken.has(y) ? 100 : 0);
    };
    const best = list.map(() => new Array(positions.length).fill(Infinity));
    const back = list.map(() => new Array(positions.length).fill(-1));
    positions.forEach((y, p) => {
      best[0][p] = price(list[0], y);
    });
    for (let k = 1; k < list.length; k++) {
      let run = Infinity;
      let arg = -1;
      let q = 0;
      positions.forEach((y, p) => {
        while (q < positions.length && positions[q] <= y - SLOT) {
          if (best[k - 1][q] < run) {
            run = best[k - 1][q];
            arg = q;
          }
          q += 1;
        }
        if (arg >= 0) {
          best[k][p] = run + price(list[k], y);
          back[k][p] = arg;
        }
      });
    }
    const last = best[list.length - 1];
    const cost = Math.min(...last);
    if (cost === Infinity)
      throw new Error(`${area.key}: no room for ${list.length} lines on ${b.table}`);
    let p = last.indexOf(cost);
    const ys = [];
    for (let k = list.length - 1; k >= 0; k--) {
      ys[k] = positions[p];
      p = back[k][p];
    }
    return { cost, ys };
  };

  // A column of stubs only follows the rows that point at it, in the order the layout gives. Each
  // stub starts at the median of its rows (weighted by how many lines it takes), then moves a few
  // cells if that lets more of its lines run straight.
  const median = (vs) => {
    const s = [...vs].sort((a, b) => a - b);
    const k = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[k] : (s[k - 1] + s[k]) / 2;
  };
  const stubColumns = columns.filter((col) => col.boxes.every((b) => b.kind === "stub"));
  for (const col of stubColumns) {
    const items = col.boxes.map((b) => {
      const ys = lines.filter((l) => l.dst === b).map((l) => l.from.y);
      return {
        h: b.h,
        w: Math.max(1, ys.length),
        target: ys.length > 0 ? median(ys) - b.h / 2 : b.y,
      };
    });
    const ys = placeInOrder(items, MARGIN, MARGIN + contentH, col.gap ?? 24);
    col.boxes.forEach((b, k) => {
      b.y = ys[k];
    });
  }
  // A stub also keeps out of the way of lines that pass its column, so they can run straight.
  const slotCost = (b) =>
    slotsFor(b, "left").cost +
    slotsFor(b, "right").cost +
    6 *
      lines.filter(
        (l) =>
          Math.min(l.src.col, l.dst.col) < b.col &&
          b.col < Math.max(l.src.col, l.dst.col) &&
          l.from.y >= b.y - CELL &&
          l.from.y <= b.y + b.h + CELL,
      ).length;
  for (let round = 0; round < 2; round++) {
    for (const col of stubColumns) {
      const gap = col.gap ?? 24;
      col.boxes.forEach((b, k) => {
        const prev = col.boxes[k - 1];
        const next = col.boxes[k + 1];
        const minY = prev ? prev.y + prev.h + gap : MARGIN;
        const maxY = (next ? next.y - gap : MARGIN + contentH) - b.h;
        const start = b.y;
        let bestY = start;
        let bestCost = slotCost(b);
        for (let d = -6 * CELL; d <= 6 * CELL; d += CELL) {
          const y = start + d;
          if (d === 0 || y < minY || y > maxY) continue;
          b.y = y;
          const cost = slotCost(b) + Math.abs(d) / 100;
          if (cost < bestCost) {
            bestCost = cost;
            bestY = y;
          }
        }
        b.y = bestY;
      });
    }
  }

  for (const b of boxes) {
    for (const side of ["left", "right"]) {
      const list = b.incoming[side];
      // A full box has room for five lines on a side, from the top of the header to the key row.
      if (b.kind === "full" && list.length > 5)
        throw new Error(`${area.key}: ${list.length} lines arrive on one side of ${b.table}`);
      const { ys } = slotsFor(b, side);
      list.forEach((line, k) => {
        line.to = { x: edgeX(b, side), y: ys[k] };
      });
    }
  }

  // Routing.
  const router = new Router(width, height);
  for (const b of boxes) router.block(b.x - 24, b.y - CELL, b.x + b.w + 24, b.y + b.h + CELL);
  const out = (side) => (side === "right" ? 1 : -1);
  for (const line of lines.filter((l) => l.src === l.dst)) {
    const s = out(line.srcSide);
    const lane = line.from.x + s * (PORT + 16);
    line.points = [line.from, { x: lane, y: line.from.y }, { x: lane, y: line.to.y }, line.to];
    router.markSegment({ x: lane, y: line.from.y }, { x: lane, y: line.to.y });
  }
  const pending = lines.filter((l) => l.src !== l.dst);
  pending.sort(
    (p, q) =>
      Math.abs(q.from.x - q.to.x) +
      Math.abs(q.from.y - q.to.y) -
      (Math.abs(p.from.x - p.to.x) + Math.abs(p.from.y - p.to.y)),
  );
  const dirOf = (o) => (o > 0 ? 0 : 2);
  for (const line of pending) {
    const so = out(line.srcSide);
    const dout = out(line.dstSide);
    line.p0 = { x: line.from.x + so * PORT, y: line.from.y };
    line.p1 = { x: line.to.x + dout * PORT, y: line.to.y };
    line.d0 = dirOf(so);
    line.d1 = dirOf(-dout);
    const path = router.route(line.p0, line.d0, line.p1, line.d1);
    if (!path) {
      console.warn(`  ! no route for ${line.key}`);
      line.points = [line.from, line.p0, { x: line.p0.x, y: line.p1.y }, line.p1, line.to];
    } else {
      line.raw = path.raw;
      line.points = [line.from, ...path, line.to];
    }
  }
  // Lines routed early do not know about the ones that come later, so take each line out and
  // route it again against all the others, a few times over. This undoes most needless crossings.
  for (let round = 0; round < 3; round++) {
    for (const line of pending) {
      if (!line.raw) continue;
      router.mark(line.raw, -1);
      const path = router.route(line.p0, line.d0, line.p1, line.d1);
      if (!path) {
        router.mark(line.raw, 1);
        continue;
      }
      line.raw = path.raw;
      line.points = [line.from, ...path, line.to];
    }
  }

  return { boxes, lines, width, height };
}

function drawFullBox(b, clipId) {
  const { t, area } = b;
  const parts = [];
  parts.push(
    `<clipPath id="${clipId}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9"/></clipPath>`,
  );
  parts.push(`<g clip-path="url(#${clipId})">`);
  parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#fff"/>`);
  parts.push(
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${HEADER}" fill="${area.color}"/>`,
  );
  t.columns.forEach((c, k) => {
    if (k % 2 === 1)
      parts.push(
        `<rect x="${b.x}" y="${b.y + HEADER + ROW * k}" width="${b.w}" height="${ROW}" fill="${ZEBRA}"/>`,
      );
  });
  parts.push("</g>");
  parts.push(
    text(b.x + 14, b.y + 29, t.name, { size: 18, weight: 700, family: MONO, fill: "#fff" }),
  );
  parts.push(
    text(b.x + 14, b.y + 50, LABELS[t.name], {
      size: 14,
      weight: 600,
      fill: "#fff",
      opacity: 0.92,
    }),
  );
  t.columns.forEach((c, k) => {
    const cy = b.y + HEADER + ROW * k + ROW / 2;
    let bx = b.x + 12;
    for (const badge of badgesOf(c)) {
      const fill = badge === "PK" ? PK_FILL : badge === "FK" ? b.targetColor(c.fk.target) : "#fff";
      const stroke = badge === "UQ" ? ` stroke="${INK_SOFT}" stroke-width="1.2"` : "";
      const color = badge === "PK" ? PK_TEXT : badge === "FK" ? "#fff" : INK_SOFT;
      parts.push(
        `<rect x="${bx}" y="${cy - 8}" width="27" height="16" rx="4" fill="${fill}"${stroke}/>`,
      );
      parts.push(
        text(bx + 13.5, cy + 4, badge, { size: 10.5, weight: 700, fill: color, anchor: "middle" }),
      );
      bx += 30;
    }
    const nameX = b.x + 14 + b.badgeArea;
    parts.push(
      text(nameX, cy + 5, c.name, { size: 15, weight: c.pk ? 700 : 400, family: MONO, fill: INK }),
    );
    const typeX = b.x + b.w - 14;
    if (c.nullable) {
      parts.push(
        text(typeX, cy + 5, "?", {
          size: 13.5,
          weight: 700,
          family: MONO,
          fill: "#9AA3AF",
          anchor: "end",
        }),
      );
      parts.push(
        text(typeX - 8, cy + 5, c.type, {
          size: 13.5,
          family: MONO,
          fill: INK_MUTED,
          anchor: "end",
        }),
      );
    } else
      parts.push(
        text(typeX, cy + 5, c.type, { size: 13.5, family: MONO, fill: INK_MUTED, anchor: "end" }),
      );
  });
  t.compositeUniques.forEach((u, k) => {
    const y = b.y + HEADER + ROW * (t.columns.length + k);
    parts.push(
      `<line x1="${b.x}" y1="${y}" x2="${b.x + b.w}" y2="${y}" stroke="${BORDER}" stroke-width="1"/>`,
    );
    parts.push(
      `<rect x="${b.x + 12}" y="${y + 4}" width="27" height="16" rx="4" fill="#fff" stroke="${INK_SOFT}" stroke-width="1.2"/>`,
    );
    parts.push(
      text(b.x + 25.5, y + 16, "UQ", { size: 10.5, weight: 700, fill: INK_SOFT, anchor: "middle" }),
    );
    parts.push(text(b.x + 48, y + 17, u.join(" + "), { size: 13, weight: 500, fill: INK_SOFT }));
  });
  parts.push(
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="none" stroke="${area.color}" stroke-width="2"/>`,
  );
  return parts.join("");
}

function drawStub(b, areaOf) {
  const color = b.area.color;
  const parts = [];
  parts.push(
    `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="${mix(color, 0.07)}" stroke="${color}" stroke-width="2" stroke-dasharray="8 6"/>`,
  );
  parts.push(
    text(b.x + 16, b.y + 26, b.table, { size: 17, weight: 700, family: MONO, fill: color }),
  );
  parts.push(
    text(b.x + 16, b.y + 46, stubSubLabel(b.table, areaOf), {
      size: 13,
      weight: 500,
      fill: INK_SOFT,
    }),
  );
  const cy = b.y + b.h - 20;
  parts.push(
    `<rect x="${b.x + 16}" y="${cy - 8}" width="27" height="16" rx="4" fill="${PK_FILL}"/>`,
  );
  parts.push(
    text(b.x + 29.5, cy + 4, "PK", { size: 10.5, weight: 700, fill: PK_TEXT, anchor: "middle" }),
  );
  parts.push(text(b.x + 52, cy + 5, "id", { size: 15, weight: 700, family: MONO, fill: INK }));
  parts.push(
    text(b.x + b.w - 16, cy + 5, "uuid", {
      size: 13.5,
      family: MONO,
      fill: INK_MUTED,
      anchor: "end",
    }),
  );
  return parts.join("");
}

// Lines are drawn under the boxes and their ends on top. A white halo under each line makes
// crossings read as one line passing over the other.
function drawLinePath(line) {
  const d = roundedPath(line.points);
  return `<path d="${d}" fill="none" stroke="#fff" stroke-width="6.5" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${LINE}" stroke-width="2.2" stroke-linejoin="round"/>`;
}

function drawLineEnds(line) {
  const childEnd = line.fk.oneToOne ? "zeroOrOne" : "many";
  const parentEnd = line.fk.optional ? "zeroOrOne" : "one";
  const so = line.srcSide === "right" ? 1 : -1;
  const doo = line.dstSide === "right" ? 1 : -1;
  return endSymbol(line.from, so, childEnd) + endSymbol(line.to, doo, parentEnd);
}

// ---------------------------------------------------------------------------------------------
// Page frames: title, legend, footer
// ---------------------------------------------------------------------------------------------

const CONTENT = { x: 40, y: 144, w: PAGE_W - 80, h: PAGE_H - 144 - 128 };
const LEGEND_Y = PAGE_H - 112;
const LEGEND_FONT = `500 16px ${SANS}`;
const LEGEND = {
  one: "tačno jedan",
  zeroOrOne: "nula ili jedan",
  many: "nula ili više",
  pk: "primarni ključ",
  fk: "strani ključ, u boji cjeline na koju pokazuje",
  uq: "jedinstvena vrijednost",
  nullable: "može biti prazno (NULL)",
  stub: "tabela iz druge cjeline",
  example: "prijava ima tačno jednog autora, a korisnik nula ili više prijava",
  pairs: "broj veza (stranih ključeva) između tabela dvije cjeline; deblja linija znači više veza",
  hub: "broj veza koje pokazuju na tabelu (najpovezanije tabele)",
  pages: "Svaka cjelina ima svoju stranicu sa svim kolonama i vezama.",
};

function fit(width, height) {
  const scale = Math.min(1.3, CONTENT.w / width, CONTENT.h / height);
  const x = CONTENT.x + (CONTENT.w - width * scale) / 2;
  const y = CONTENT.y + (CONTENT.h - height * scale) / 2;
  return {
    scale,
    transform: `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale.toFixed(4)})`,
  };
}

function header({ badge, color, title, about, meta, pageNo, pageCount }) {
  const parts = [];
  let tx = 56;
  if (badge !== undefined) {
    parts.push(`<circle cx="82" cy="62" r="26" fill="${color}"/>`);
    parts.push(text(82, 71, badge, { size: 26, weight: 700, fill: "#fff", anchor: "middle" }));
    tx = 124;
  }
  parts.push(text(tx, 76, title, { size: 42, weight: 700, fill: INK }));
  parts.push(text(tx, 108, about, { size: 20, fill: INK_SOFT }));
  parts.push(
    text(PAGE_W - 56, 50, "MojGrad.ba · model podataka", {
      size: 16,
      weight: 600,
      fill: INK_MUTED,
      anchor: "end",
    }),
  );
  parts.push(text(PAGE_W - 56, 78, meta, { size: 18, weight: 500, fill: INK_SOFT, anchor: "end" }));
  parts.push(
    text(PAGE_W - 56, 104, `stranica ${pageNo} / ${pageCount}`, {
      size: 15,
      fill: INK_MUTED,
      anchor: "end",
    }),
  );
  parts.push(
    `<line x1="56" y1="128" x2="${PAGE_W - 56}" y2="128" stroke="${BORDER}" stroke-width="1.5"/>`,
  );
  return parts.join("");
}

function legendRule() {
  return `<line x1="56" y1="${LEGEND_Y}" x2="${PAGE_W - 56}" y2="${LEGEND_Y}" stroke="${BORDER}" stroke-width="1.5"/>`;
}

function sourceLine(note) {
  return text(PAGE_W - 56, LEGEND_Y + 74, note, { size: 15, fill: INK_MUTED, anchor: "end" });
}

function miniTable(x, y, name, color, m) {
  const w = m.w(name, FONTS.pillName) + 24;
  return {
    w,
    svg:
      `<rect x="${x}" y="${y - 15}" width="${w}" height="30" rx="6" fill="#fff" stroke="${color}" stroke-width="2"/>` +
      text(x + 12, y + 5.5, name, { size: 16, weight: 700, family: MONO, fill: color }),
  };
}

function legendDetail(m, ctx) {
  const parts = [legendRule()];
  const yl = LEGEND_Y + 32;
  let x = 56;
  const label = (value, at) => {
    parts.push(text(at, yl + 6, value, { size: 16, weight: 500, fill: INK }));
    x = at + m.w(value, LEGEND_FONT) + 40;
  };
  for (const kind of ["one", "zeroOrOne", "many"]) {
    parts.push(
      `<line x1="${x}" y1="${yl}" x2="${x + 44}" y2="${yl}" stroke="${LINE}" stroke-width="2.2"/>`,
    );
    parts.push(
      `<line x1="${x + 44}" y1="${yl - 13}" x2="${x + 44}" y2="${yl + 13}" stroke="${INK_MUTED}" stroke-width="2.4"/>`,
    );
    parts.push(endSymbol({ x: x + 44, y: yl }, -1, kind));
    label(LEGEND[kind], x + 56);
  }
  const badge = (name, fill, color, stroke, caption) => {
    parts.push(
      `<rect x="${x}" y="${yl - 9}" width="30" height="18" rx="4" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1.2"` : ""}/>`,
    );
    parts.push(
      text(x + 15, yl + 4.5, name, { size: 11.5, weight: 700, fill: color, anchor: "middle" }),
    );
    label(caption, x + 40);
  };
  badge("PK", PK_FILL, PK_TEXT, null, LEGEND.pk);
  badge("FK", LINE, "#fff", null, LEGEND.fk);
  badge("UQ", "#fff", INK_SOFT, INK_SOFT, LEGEND.uq);
  parts.push(text(x, yl + 6, "uuid?", { size: 15, family: MONO, fill: INK_MUTED }));
  label(LEGEND.nullable, x + 54);
  parts.push(
    `<rect x="${x}" y="${yl - 12}" width="44" height="24" rx="5" fill="#fff" stroke="${INK_MUTED}" stroke-width="1.8" stroke-dasharray="6 4"/>`,
  );
  label(LEGEND.stub, x + 56);

  // A worked example, drawn with the same symbols as the diagram.
  const y2 = LEGEND_Y + 70;
  const left = miniTable(56, y2, "reports", ctx.colorOf("reports"), m);
  parts.push(left.svg);
  const a = 56 + left.w;
  const b = a + 120;
  parts.push(
    `<line x1="${a}" y1="${y2}" x2="${b}" y2="${y2}" stroke="${LINE}" stroke-width="2.2"/>`,
  );
  parts.push(endSymbol({ x: a, y: y2 }, 1, "many"), endSymbol({ x: b, y: y2 }, -1, "one"));
  const right = miniTable(b, y2, "users", ctx.colorOf("users"), m);
  parts.push(right.svg);
  parts.push(text(b + right.w + 20, y2 + 6, LEGEND.example, { size: 16, weight: 500, fill: INK }));
  parts.push(sourceLine(ctx.sourceNote));
  return parts.join("");
}

function svgPage(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}"><rect width="${PAGE_W}" height="${PAGE_H}" fill="#fff"/>${inner}</svg>`;
}

function areaPage(area, tables, areaOf, m, ctx) {
  const layout = layoutArea(area, tables, areaOf, m);
  const own = area.tables.map((n) => tables.get(n));
  const fks = own.flatMap((t) => t.fks);
  const inside = fks.filter((fk) => area.tables.includes(fk.target)).length;
  const meta = `${plural(own.length, "tabela", "tabele", "tabela")} · ${plural(inside, "veza", "veze", "veza")} unutar cjeline · ${fks.length - inside} prema drugim cjelinama`;
  const { transform, scale } = fit(layout.width, layout.height);
  const body = [];
  for (const line of layout.lines) body.push(drawLinePath(line));
  layout.boxes.forEach((b, k) => {
    if (b.kind === "full") {
      b.targetColor = ctx.colorOf;
      body.push(drawFullBox(b, `c${area.no}-${k}`));
    } else body.push(drawStub(b, areaOf));
  });
  for (const line of layout.lines) body.push(drawLineEnds(line));
  const inner = [
    header({
      badge: area.no,
      color: area.color,
      title: area.name,
      about: area.about,
      meta,
      pageNo: area.no + 1,
      pageCount: ctx.pageCount,
    }),
    `<g transform="${transform}">${body.join("")}</g>`,
    legendDetail(m, ctx),
  ].join("");
  return { svg: svgPage(inner), scale, fkCount: fks.length };
}

// ---------------------------------------------------------------------------------------------
// Overview page
// ---------------------------------------------------------------------------------------------

function overviewPage(tables, areaOf, m, ctx) {
  const PILL_H = 46;
  const PILL_GAP = 8;
  const COL_GAP = 12;
  const HEAD = 46;
  const PAD = 14;
  const H_GAP = 96;
  const V_GAP = 120;
  const OM = 48;
  const OV_LINE = "#7A8494";

  const incomingCount = new Map();
  for (const t of tables.values())
    for (const fk of t.fks) incomingCount.set(fk.target, (incomingCount.get(fk.target) ?? 0) + 1);
  const hubs = new Set([...incomingCount].filter(([, n]) => n >= 10).map(([name]) => name));
  const hubLabel = (name) => `← ${incomingCount.get(name)}`;

  let pillW = 0;
  for (const t of tables.values()) {
    const hubW = hubs.has(t.name) ? m.w(hubLabel(t.name), FONTS.hub) + 28 : 0;
    pillW = Math.max(
      pillW,
      m.w(t.name, FONTS.pillName) + hubW + 34,
      m.w(LABELS[t.name], FONTS.pillLabel) + 34,
    );
  }
  pillW = ceil8(pillW);

  // Panels on the grid; columns and rows take the size of their largest panel.
  const panels = new Map();
  for (const area of AREAS) {
    const [row, col] = OVERVIEW_GRID[area.key];
    const n = area.tables.length;
    const cols = n >= 4 ? 2 : 1;
    const rows = Math.ceil(n / cols);
    const pageLabel = `str. ${area.no + 1}`;
    const titleW =
      52 + m.w(area.name, FONTS.panelTitle) + 20 + m.w(pageLabel, FONTS.panelMeta) + 16;
    const w = ceil8(Math.max(cols * pillW + (cols - 1) * COL_GAP + 2 * PAD, titleW));
    const h = ceil8(HEAD + PAD + rows * PILL_H + (rows - 1) * PILL_GAP + PAD);
    panels.set(area.key, { area, row, col, cols, w, h, pageLabel });
  }
  const list = [...panels.values()];
  const nCols = Math.max(...list.map((p) => p.col)) + 1;
  const nRows = Math.max(...list.map((p) => p.row)) + 1;
  const colW = Array.from({ length: nCols }, (_, c) =>
    Math.max(...list.filter((p) => p.col === c).map((p) => p.w)),
  );
  const rowH = Array.from({ length: nRows }, (_, r) =>
    Math.max(...list.filter((p) => p.row === r).map((p) => p.h)),
  );
  const colX = [];
  let cx = OM;
  for (let c = 0; c < nCols; c++) {
    colX.push(cx);
    cx += colW[c] + H_GAP;
  }
  const rowY = [];
  let cy = OM;
  for (let r = 0; r < nRows; r++) {
    rowY.push(cy);
    cy += rowH[r] + V_GAP;
  }
  for (const p of list) {
    p.x = colX[p.col] + snap((colW[p.col] - p.w) / 2);
    const free = rowH[p.row] - p.h;
    // Panels lean towards the middle row, so the corridors between the rows stay even.
    p.y = rowY[p.row] + (p.row === 0 ? free : p.row === nRows - 1 ? 0 : snap(free / 2));
  }
  const width = cx - H_GAP + OM;
  const height = cy - V_GAP + OM;

  // One connector per pair of areas that have foreign keys between their tables, in either direction.
  const pairs = new Map();
  for (const t of tables.values()) {
    for (const fk of t.fks) {
      const a = areaOf.get(t.name).key;
      const b = areaOf.get(fk.target).key;
      if (a === b) continue;
      const key = [a, b].sort().join("|");
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  const ends = new Map();
  const connectors = [...pairs].map(([key, count]) => {
    const [ka, kb] = key.split("|");
    const a = panels.get(ka);
    const b = panels.get(kb);
    let sides = OVERVIEW_SIDES[key];
    if (!sides) {
      if (a.row === b.row) sides = a.x < b.x ? ["right", "left"] : ["left", "right"];
      else sides = a.row < b.row ? ["bottom", "top"] : ["top", "bottom"];
    }
    const c = { key, a, b, count, sa: sides[0], sb: sides[1] };
    for (const [p, side, other, end] of [
      [a, sides[0], b, "a"],
      [b, sides[1], a, "b"],
    ]) {
      const id = `${p.area.key}:${side}`;
      if (!ends.has(id)) ends.set(id, { p, side, list: [] });
      ends.get(id).list.push({ c, other, end });
    }
    return c;
  });

  // Where each connector meets a panel: facing the other panel, straight across when the two overlap,
  // at least 40 px from its neighbours on the same side.
  // Ends pushed to a corner keep a different distance from it on opposite sides, so two connectors
  // never meet end to end across a corridor and read as one line.
  const PORT_GAP = 40;
  for (const { p, side, list: sideEnds } of ends.values()) {
    const horizontal = side === "top" || side === "bottom";
    const [p0, p1] = horizontal ? [p.x, p.x + p.w] : [p.y, p.y + p.h];
    const margin = side === "top" || side === "left" ? 28 : 52;
    const lo = p0 + margin;
    const hi = p1 - margin;
    for (const e of sideEnds) {
      const q = e.other;
      const [q0, q1] = horizontal ? [q.x, q.x + q.w] : [q.y, q.y + q.h];
      const o0 = Math.max(p0, q0);
      const o1 = Math.min(p1, q1);
      const ideal = o1 - o0 >= 64 ? (o0 + o1) / 2 : (q0 + q1) / 2;
      e.t = Math.min(hi, Math.max(lo, ideal));
      e.order = (q0 + q1) / 2;
    }
    sideEnds.sort((u, v) => u.t - v.t || u.order - v.order);
    for (let k = 1; k < sideEnds.length; k++)
      sideEnds[k].t = Math.max(sideEnds[k].t, sideEnds[k - 1].t + PORT_GAP);
    for (let k = sideEnds.length - 1; k >= 0; k--) {
      const cap = k === sideEnds.length - 1 ? hi : sideEnds[k + 1].t - PORT_GAP;
      sideEnds[k].t = Math.min(sideEnds[k].t, cap);
    }
    for (const e of sideEnds) {
      const along = snap(e.t - CELL / 2) + CELL / 2;
      e.c[`${e.end}Edge`] =
        side === "top"
          ? { x: along, y: p.y }
          : side === "bottom"
            ? { x: along, y: p.y + p.h }
            : side === "left"
              ? { x: p.x, y: along }
              : { x: p.x + p.w, y: along };
    }
  }

  // Routing: short connectors first, wide berths around panels and between lines.
  const router = new Router(width, height, {
    bend: 24,
    overlap: 120,
    cross: 10,
    near: 10,
    near2: 5,
  });
  for (const p of list) router.block(p.x - 16, p.y - 16, p.x + p.w + 16, p.y + p.h + 16);
  const step = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  const dirOut = { right: 0, bottom: 1, left: 2, top: 3 };
  const dirIn = { top: 1, bottom: 3, left: 0, right: 2 };
  const portOf = (edge, side) => ({
    x: edge.x + step[side][0] * 20,
    y: edge.y + step[side][1] * 20,
  });
  const span = (c) => Math.abs(c.aEdge.x - c.bEdge.x) + Math.abs(c.aEdge.y - c.bEdge.y);
  connectors.sort((u, v) => span(u) - span(v));
  for (const c of connectors) {
    const pa = portOf(c.aEdge, c.sa);
    const pb = portOf(c.bEdge, c.sb);
    const path = router.route(pa, dirOut[c.sa], pb, dirIn[c.sb]);
    if (!path) console.warn(`  ! no route between ${c.a.area.key} and ${c.b.area.key}`);
    c.points = path ? [c.aEdge, ...path, c.bEdge] : [c.aEdge, pa, pb, c.bEdge];
  }

  // Each count sits on its own line, on a straight stretch, away from other lines and counts.
  const occupancy = new Uint16Array(router.cols * router.rows);
  for (const c of connectors) {
    c.samples = samplePath(c.points);
    c.cells = new Set(c.samples.map((s) => router.cell(s.x, s.y)));
    for (const i of c.cells) occupancy[i] += 1;
  }
  const placed = [];
  for (const c of [...connectors].sort((u, v) => v.count - u.count)) {
    const total = c.samples[c.samples.length - 1].d;
    let best = null;
    for (const s of c.samples) {
      if (s.d < 44 || s.d > total - 44) continue;
      const ci = Math.floor(s.x / CELL);
      const cj = Math.floor(s.y / CELL);
      let clash = 0;
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= router.cols || j >= router.rows) continue;
          const idx = j * router.cols + i;
          clash += occupancy[idx] - (c.cells.has(idx) ? 1 : 0);
        }
      }
      const crowded = placed.some((b) => Math.hypot(b.x - s.x, b.y - s.y) < 44);
      const score =
        clash * 100 +
        (crowded ? 5000 : 0) +
        (s.corner ? 400 : 0) +
        Math.abs(s.d - total / 2) * 0.05;
      if (!best || score < best.score) best = { x: s.x, y: s.y, score };
    }
    c.badge = best ?? c.samples[Math.floor(c.samples.length / 2)];
    placed.push(c.badge);
  }

  // Drawing: lines, then panels, then counts on top.
  const body = [];
  for (const c of connectors) {
    const d = roundedPath(c.points, 10);
    const w = 2.4 + c.count * 0.5;
    body.push(
      `<path d="${d}" fill="none" stroke="#fff" stroke-width="${(w + 7).toFixed(1)}" stroke-linejoin="round"/>`,
    );
    body.push(
      `<path d="${d}" fill="none" stroke="${OV_LINE}" stroke-width="${w.toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  }
  for (const p of list) {
    const { area } = p;
    body.push(
      `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="14" fill="${mix(area.color, 0.07)}" stroke="${mix(area.color, 0.55)}" stroke-width="1.6"/>`,
    );
    body.push(
      `<clipPath id="ov-${area.key}"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="14"/></clipPath>`,
    );
    body.push(
      `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${HEAD}" fill="${area.color}" clip-path="url(#ov-${area.key})"/>`,
    );
    body.push(`<circle cx="${p.x + 25}" cy="${p.y + HEAD / 2}" r="14" fill="#fff"/>`);
    body.push(
      text(p.x + 25, p.y + HEAD / 2 + 5.5, String(area.no), {
        size: 15,
        weight: 700,
        fill: area.color,
        anchor: "middle",
      }),
    );
    body.push(
      text(p.x + 50, p.y + HEAD / 2 + 7.5, area.name, { size: 21, weight: 700, fill: "#fff" }),
    );
    body.push(
      text(p.x + p.w - 16, p.y + HEAD / 2 + 5, p.pageLabel, {
        size: 14,
        weight: 500,
        fill: "#fff",
        opacity: 0.9,
        anchor: "end",
      }),
    );
    area.tables.forEach((name, k) => {
      const px = p.x + PAD + (k % p.cols) * (pillW + COL_GAP);
      const py = p.y + HEAD + PAD + Math.floor(k / p.cols) * (PILL_H + PILL_GAP);
      const hub = hubs.has(name);
      body.push(
        `<rect x="${px}" y="${py}" width="${pillW}" height="${PILL_H}" rx="7" fill="#fff" stroke="${hub ? INK : mix(area.color, 0.4)}" stroke-width="${hub ? 2.2 : 1.2}"/>`,
      );
      body.push(
        `<rect x="${px}" y="${py}" width="6" height="${PILL_H}" rx="3" fill="${area.color}"/>`,
      );
      body.push(text(px + 17, py + 20, name, { size: 16, weight: 700, family: MONO, fill: INK }));
      body.push(text(px + 17, py + 37, LABELS[name], { size: 13, weight: 500, fill: INK_SOFT }));
      if (hub) {
        const label = hubLabel(name);
        const bw = m.w(label, FONTS.hub) + 16;
        body.push(
          `<rect x="${px + pillW - bw - 10}" y="${py + 7}" width="${bw}" height="19" rx="9.5" fill="${INK}"/>`,
        );
        body.push(
          text(px + pillW - bw / 2 - 10, py + 20.5, label, {
            size: 12,
            weight: 700,
            fill: "#fff",
            anchor: "middle",
          }),
        );
      }
    });
  }
  for (const c of connectors) {
    body.push(
      `<circle cx="${c.badge.x}" cy="${c.badge.y}" r="15" fill="#fff" stroke="#4B5565" stroke-width="2"/>`,
    );
    body.push(
      text(c.badge.x, c.badge.y + 5.5, String(c.count), {
        size: 15,
        weight: 700,
        fill: INK,
        anchor: "middle",
      }),
    );
  }

  const { transform, scale } = fit(width, height);
  const fkTotal = [...tables.values()].reduce((s, t) => s + t.fks.length, 0);
  const about = `PostgreSQL 17 · ${plural(tables.size, "tabela", "tabele", "tabela")} u ${plural(AREAS.length, "cjelini", "cjeline", "cjelina")} · ${plural(fkTotal, "veza", "veze", "veza")} (stranih ključeva) · ${plural(ctx.enumCount, "enumeracija", "enumeracije", "enumeracija")} · ${plural(ctx.migrationCount, "migracija", "migracije", "migracija")}`;

  const topHub = [...hubs].sort((p, q) => incomingCount.get(q) - incomingCount.get(p))[0];
  const yl = LEGEND_Y + 32;
  const legend = [legendRule()];
  legend.push(
    `<line x1="56" y1="${yl}" x2="124" y2="${yl}" stroke="${OV_LINE}" stroke-width="4.4" stroke-linecap="round"/>`,
  );
  legend.push(`<circle cx="90" cy="${yl}" r="14" fill="#fff" stroke="#4B5565" stroke-width="2"/>`);
  legend.push(text(90, yl + 5, "4", { size: 14, weight: 700, fill: INK, anchor: "middle" }));
  legend.push(text(140, yl + 6, LEGEND.pairs, { size: 16, weight: 500, fill: INK }));
  const topLabel = hubLabel(topHub);
  const hubW = m.w(topLabel, FONTS.hub) + 16;
  const hx = 140 + m.w(LEGEND.pairs, LEGEND_FONT) + 48;
  legend.push(`<rect x="${hx}" y="${yl - 10}" width="${hubW}" height="20" rx="10" fill="${INK}"/>`);
  legend.push(
    text(hx + hubW / 2, yl + 4.5, topLabel, {
      size: 12,
      weight: 700,
      fill: "#fff",
      anchor: "middle",
    }),
  );
  legend.push(
    text(hx + hubW + 12, yl + 6, `${LEGEND.hub}, npr. ${topHub}`, {
      size: 16,
      weight: 500,
      fill: INK,
    }),
  );
  legend.push(
    text(
      56,
      LEGEND_Y + 74,
      `${LEGEND.pages} Broj u krugu je broj cjeline, „str.” je stranica u ovom dokumentu.`,
      { size: 16, weight: 500, fill: INK },
    ),
  );
  legend.push(sourceLine(ctx.sourceNote));

  const inner = [
    header({
      title: "Model podataka MojGrad.ba",
      about,
      meta: "Pregled cjelina",
      pageNo: 1,
      pageCount: ctx.pageCount,
    }),
    `<g transform="${transform}">${body.join("")}</g>`,
    legend.join(""),
  ].join("");
  return {
    svg: svgPage(inner),
    pairs: connectors.length,
    crossings: countCrossings(connectors.map((c) => c.points)),
    scale,
  };
}

// Crossings between orthogonal polylines. Runs in one direction are merged first, so a line that
// passes where another one turns or leaves its port still counts.
function countCrossings(paths) {
  const segments = paths.map((raw) => {
    const points = [];
    for (const p of raw) {
      const a = points[points.length - 1];
      if (a && a.x === p.x && a.y === p.y) continue;
      const o = points[points.length - 2];
      if (o && ((o.x === a.x && a.x === p.x) || (o.y === a.y && a.y === p.y)))
        points[points.length - 1] = p;
      else points.push(p);
    }
    return points.slice(1).map((b, k) => {
      const a = points[k];
      return a.y === b.y
        ? { horizontal: true, at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) }
        : { horizontal: false, at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) };
    });
  });
  let count = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      for (const p of segments[i]) {
        for (const q of segments[j]) {
          if (p.horizontal === q.horizontal) continue;
          const [h, v] = p.horizontal ? [p, q] : [q, p];
          if (v.at > h.lo && v.at < h.hi && h.at > v.lo && h.at < v.hi) count++;
        }
      }
    }
  }
  return count;
}

// Points every 8 px along a path, with the distance from its start and whether a bend is near.
function samplePath(points) {
  const out = [];
  let d = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    for (let s = 0; s < len; s += CELL) {
      const f = s / len;
      const nearBend = (k > 1 && s < 24) || (k < points.length - 1 && len - s < 24);
      out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, d: d + s, corner: nearBend });
    }
    d += len;
  }
  const last = points[points.length - 1];
  out.push({ x: last.x, y: last.y, d, corner: false });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------

async function main() {
  const schema = parseSchema(fs.readFileSync(SCHEMA_FILE, "utf8"));
  const tables = buildTables(schema);
  AREAS.forEach((a, k) => (a.no = k + 1));
  const areaOf = new Map();
  for (const a of AREAS) {
    for (const name of a.tables) {
      if (!tables.has(name)) throw new Error(`Unknown table in AREAS: ${name}`);
      if (areaOf.has(name)) throw new Error(`Table in two areas: ${name}`);
      if (!LABELS[name]) throw new Error(`No label for ${name}`);
      areaOf.set(name, a);
    }
  }
  const missing = [...tables.keys()].filter((name) => !areaOf.has(name));
  if (missing.length) throw new Error(`Tables without an area: ${missing.join(", ")}`);
  const migrationCount = fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory()).length;
  const today = new Intl.DateTimeFormat("bs-BA", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "Europe/Sarajevo",
  }).format(new Date());
  const ctx = {
    enumCount: schema.enumCount,
    migrationCount,
    pageCount: AREAS.length + 1,
    sourceNote: `Nacrtano iz apps/api/prisma/schema.prisma, ${today}`,
    colorOf: (table) => areaOf.get(table).color,
  };

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: PAGE_W, height: PAGE_H },
      deviceScaleFactor: PNG_SCALE,
    });
    const fontCss = fontFaceCss();
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}</style></head><body></body></html>`,
    );
    const m = new Measurer();
    wantTexts(m, tables, areaOf);
    // Hub badges on the overview are measured on demand, so measure once with a dry overview run.
    overviewPageWants(tables, m);
    await m.run(page);

    const pages = [];
    const overview = overviewPage(tables, areaOf, m, ctx);
    pages.push({ file: "00-pregled", svg: overview.svg });
    let drawn = 0;
    for (const area of AREAS) {
      const result = areaPage(area, tables, areaOf, m, ctx);
      drawn += result.fkCount;
      console.log(
        `${area.no}. ${area.name}: ${result.fkCount} FK, scale ${result.scale.toFixed(2)}`,
      );
      pages.push({ file: `${String(area.no).padStart(2, "0")}-${area.slug}`, svg: result.svg });
    }
    const fkTotal = [...tables.values()].reduce((s, t) => s + t.fks.length, 0);
    if (drawn !== fkTotal) throw new Error(`Drew ${drawn} foreign keys, the schema has ${fkTotal}`);
    console.log(
      `Overview: ${overview.pairs} area connections, ${overview.crossings} crossings, scale ${overview.scale.toFixed(2)}; all ${fkTotal} foreign keys drawn once on the area pages.`,
    );

    fs.mkdirSync(path.join(OUT_DIR, "png"), { recursive: true });
    const style = `${fontCss} @page { size: ${PAGE_W}px ${PAGE_H}px; margin: 0 } html, body { margin: 0; padding: 0 } .page { width: ${PAGE_W}px; height: ${PAGE_H}px; overflow: hidden; break-after: page } .page:last-child { break-after: auto } svg { display: block }`;
    const html = `<!doctype html><html lang="bs"><head><meta charset="utf-8"><title>MojGrad.ba · model podataka</title><style>${style}</style></head><body>${pages.map((p) => `<div class="page">${p.svg}</div>`).join("")}</body></html>`;
    await page.setContent(html);
    await page.evaluate(() => globalThis.document.fonts.ready);
    await page.pdf({
      path: path.join(OUT_DIR, "mojgrad-erd.pdf"),
      preferCSSPageSize: true,
      printBackground: true,
    });
    const blocks = page.locator(".page");
    for (let k = 0; k < pages.length; k++) {
      await blocks.nth(k).screenshot({ path: path.join(OUT_DIR, "png", `${pages[k].file}.png`) });
    }
    console.log(`Wrote docs/erd/mojgrad-erd.pdf and ${pages.length} PNG files.`);
  } finally {
    await browser.close();
  }
}

function overviewPageWants(tables, m) {
  const incoming = new Map();
  for (const t of tables.values())
    for (const fk of t.fks) incoming.set(fk.target, (incoming.get(fk.target) ?? 0) + 1);
  for (const [, n] of incoming) m.want(`← ${n}`, FONTS.hub);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
