# ER diagrams

Entity-relationship diagrams of the MojGrad.ba database, drawn in crow's foot notation for the
presentation (16:9 pages, Bosnian labels). They are generated from `apps/api/prisma/schema.prisma`,
so every table, column, type, key and foreign key comes from the schema itself.

| File | What it is |
|---|---|
| `mojgrad-erd.pdf` | All twelve pages in one document, for the projector or for printing. |
| `png/00-pregled.png` … `png/11-pomocne-tabele.png` | The same pages as images (3072 × 1728), one per page. |

## Pages

The first page is the overview: every table, grouped into eleven numbered areas, with one line for
each pair of areas that have foreign keys between them. The number on a line is how many foreign
keys it stands for, and its thickness grows with that number. The badge `← n` marks the tables
that ten or more foreign keys point at (now `users`, `institutions`, `reports` and `cities`).

Every area then has its own page, with all columns of its tables and every foreign key:

| Page | Area | Tables |
|---|---|---|
| 2 | 1 Prijave | `reports`, `categories`, `report_images`, `report_status_history`, `report_assignments`, `resolution_feedback` |
| 3 | 2 Učešće građana | `report_votes`, `report_comments`, `saved_reports`, `report_followers` |
| 4 | 3 Korisnici i pristup | `users`, `user_identities`, `oauth_signups`, `sessions`, `auth_tokens` |
| 5 | 4 Gradovi i institucije | `cities`, `administrative_units`, `institutions`, `institution_jurisdictions`, `institution_categories`, `departments`, `institution_memberships` |
| 6 | 5 Terenski rad | `worker_invitations`, `work_tasks` |
| 7 | 6 Obavještenja | `notifications`, `notification_preferences`, `push_subscriptions`, `push_preferences`, `push_daily_marks` |
| 8 | 7 Inicijative | `citizen_initiatives`, `initiative_images`, `initiative_supports`, `initiative_participants`, `initiative_updates` |
| 9 | 8 Oglasna ploča i vijesti | `official_announcements`, `news_sources`, `news_articles` |
| 10 | 9 Moderacija i zapisnik | `content_flags`, `audit_logs` |
| 11 | 10 Kvalitet zraka | `air_quality_stations`, `air_quality_city_states` |
| 12 | 11 Pomoćne tabele | `geocode_cache`, `media_objects` |

A presentation usually needs page 1 (the whole model) and page 2 (reports, the core of the app);
the other pages answer questions about a single area.

## How to read an area page

- Each table shows its database name, a Bosnian label under it, and every column with its type.
  `?` after a type means the column may be NULL. Composite unique constraints are listed at the
  bottom of the table.
- `PK` marks the primary key, `UQ` a unique column, `FK` a foreign key. The colour of an `FK`
  badge is the colour of the area its target table belongs to.
- A dashed box is a table from another area. It shows only the key that lines point at, and names
  the area (with its number) whose page draws the table in full.
- A line runs from the foreign key column to the key it references. The end at the foreign key says
  how many rows may point at one referenced row, and the end at the key says whether the foreign key
  must be set:

| Symbol | Meaning |
|---|---|
| `>o` crow's foot with a circle | zero or more rows (an ordinary foreign key) |
| `o|` circle and bar | zero or one: at the foreign key end, the foreign key is also unique (a 1:1 relation); at the key end, the foreign key may be NULL |
| `||` two bars | exactly one: the foreign key is required (NOT NULL) |

For example, `reports.author_id` → `users.id` reads: a report has exactly one author, and a user
has zero or more reports. The legend at the bottom of every page repeats this.

## Regenerating

Run from the repository root after the schema changes, and commit the new PDF and images:

```
node scripts/erd/generate-erd.mjs
```

The script reads the schema, lays the pages out, and renders them with the installed Google Chrome
through Playwright (`channel: "chrome"`, as the e2e tests do; it never downloads a browser). Text
uses the Inter font the web app already depends on (`@fontsource-variable/inter`) and Consolas. It
needs no database and no network.

Only the grouping into areas with their descriptions, the Bosnian labels and the page layouts are
written by hand, in `AREAS`, `LABELS`, `LAYOUTS` and `OVERVIEW_GRID` at the top of the script.
The run stops with an error when a table has no area or label, or when the pages do not draw every
foreign key in the schema, so a new table has to be placed before the diagrams can be generated
again.
