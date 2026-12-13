# Temperans Habits

Temperans Habits is a habit tracker for Obsidian. It brings habits you log by hand, activity imported from web APIs, and Health Connect metrics from the optional Android companion into one history. Each day lives in a Markdown note in your vault, so you can read and edit your entries on desktop or mobile.

Log habits from the dashboard or directly in your notes. Use the calendar to revisit any day, or compare consistency across habits and categories in the analytics summary.

![Habit dashboard with a consistency heatmap and entries for the selected day](https://adg0.github.io/temperans/assets/dashboard-main.png)

[Log your first habit](#log-your-first-habit) · [Put a logger in a note](#put-a-logger-in-a-note) · [Illustrated guide](https://adg0.github.io/temperans/)

## Log your first habit

Install and enable **Temperans Habits** from **Settings → Community plugins → Browse**. [Manual installation instructions](https://adg0.github.io/temperans/#installation)

1. Run **Temperans Habits: Open habit dashboard** from the command palette. A new setup starts with **Reading**.
2. Choose **Log today**, enter the pages you read, and save your session.
3. Select today on the calendar to see your entry.

## Choose what to track

Open **Settings → Temperans Habits → Configure habits** to add a habit or edit Reading.

| What you want to know | How to set up the habit |
| --- | --- |
| Did I stretch today? | Choose a build habit with the **Boolean (done / not done)** unit. The Done toggle saves immediately. |
| Did I feel rested today? | Choose a metric tracker with the **Boolean** unit. Select **Yes** or **No** to record an answer. **Clear** removes the answer and keeps your note. |
| How many pages did I read this week? | Choose **pages**, a weekly cadence, and a minimum target. Enable multi-entry sessions to record individual books or sittings. |
| Did I stay within my limit? | Choose an avoidance habit and a maximum. Log occurrences as they happen. A blank day counts as zero toward the limit. Choose **Clean Day (0)** if you want to record that day explicitly. |
| How has my weight changed? | Choose a metric tracker with a unit such as **kg**. Add an optional reference range to see how often your readings fall within it. |

Set a **Category** to keep related habits together. For example, give both Stretching and Pull-ups the category **Fitness**. Drag the grip beside a habit to change its order. Removing a habit from settings preserves its past journal entries.

## Review your progress

Choose a category in the dashboard picker to see how many of its active daily goals you met each day. Select a date to see which goals contributed. **Log today** and the periodic goals list follow your selection.

Select a metric tracker to see your latest reading, observed range, and how often you were within your reference range. Without a reference, the dashboard shows the median. Boolean trackers show counts for **Yes** and **No**. A zero or a **No** counts toward your logging streak. A blank reading or a note alone leaves the calendar cell empty.

Run **Temperans Habits: Open habit analytics summary** to see the current week from Monday through today. Switch to **Month** or **Year** for a longer view, use the arrows to browse earlier periods, or choose a category. Expand a habit in the weekly report to see its daily entries.

The month-to-date report compares the days elapsed this month with the same span at the start of the previous month.

For a habit such as pull-ups, **Avg / active day** shows how much you did on training days. Monthly volume includes reps logged during the month. Weekly goals count toward the month in which the week ends. For a measurement such as weight, the report shows your observed range and how many recorded days fell within the reference target in effect that day.

A daily avoidance streak includes today while you are within your limit. A weekly or monthly avoidance streak gains a week or month when that period closes within its limit. Going over the limit breaks the streak immediately.

Use **Share** to save the selected period and category as JSON or CSV. The version 2 export includes the reporting and comparison dates once, in the JSON report or in the CSV’s accompanying metadata file.

## Put a logger in a note

Paste this block into a daily note after assigning the **Fitness** category. It opens a logger for that group, dated today.

````markdown
```temperans
category: Fitness
widgets: [logger]
```
````

Mark **Stretching** done, then choose **Finish** to collapse the logger to a summary. Select the summary to reopen it. [Watch this example](https://adg0.github.io/temperans/#category-logger-demo)

[![Watch a Fitness logger in a note: mark Stretching done and see the group summary](https://adg0.github.io/temperans/assets/category-boolean-logger-poster.jpg)](https://adg0.github.io/temperans/#category-logger-demo)

## Bring in data or sync devices

You can keep reading notes, step counts from your phone, and GitHub contributions in one dashboard. Choose the workflow that matches where your data already lives.

| Task | Where to start |
| --- | --- |
| Import Android sessions or Health Connect metrics | Export a staging file from Temperance Companion into your vault folder, then run **Import companion data** in Obsidian. [Companion setup](https://adg0.github.io/temperans/#companion-app) |
| Fetch activity from a service | Open **Browse presets** when adding a habit, then configure credentials and test the connection under **Automated API endpoints**. [Endpoint examples](https://github.com/Adg0/temperans/tree/main/examples) |
| Move habit logs between phone and desktop | On the same trusted Wi-Fi network, start a temporary desktop host, pair the phone, and review which files to send or receive. Stop hosting when finished. [Local peer sync guide](https://adg0.github.io/temperans/#peer-sync) |

## Vault and configuration reference

By default, a day’s entries go into `Habit Logs/YYYY-MM-DD.md`. In the same folder, `Settings.md` holds your habits and targets, and `Dashboard.md` controls which widgets appear. Manual logging works offline. Optional API integrations contact the services you configure, and the plugin has no hosted backend or telemetry.

<details>
<summary>Habit targets and effective dates</summary>

To change targets or add a historic target revision manually, edit `Habit Logs/Settings.md`. For example:

```yaml
# 1. Build habit
- id: reading
  name: Daily Reading
  unit: pages
  cadence: daily
  enabled: true
  type: session
  targetHistory:
    - effectiveDate: 2026-08-21
      min: 15

# 2. Avoidance habit
- id: no-junk
  name: No Junk Food
  unit: incidents
  cadence: daily
  enabled: true
  type: avoidance
  targetHistory:
    - effectiveDate: 2026-08-21
      max: 0

# 3. Metric tracker with an optional reference range
- id: weight
  name: Body Weight
  unit: kg
  cadence: daily
  enabled: true
  type: tracker
  targetHistory:
    - effectiveDate: 2026-08-21
      min: 72
      max: 74
```

</details>

<details>
<summary>Logger fields, quick entries, and duration formats</summary>

Add an optional `logging` block **inside a habit** in the YAML frontmatter of `Habit Logs/Settings.md`. Omitted options retain their defaults; no extra controls appear in habit creation. Save the note and reopen the logger to see changes.

For example, an existing minutes habit can include:

```yaml
  logging:
    amount:
      label: Practice time
      placeholder: "30 or 0:30"
      description: "How long did you practice?"
    remark:
      label: Reflection
      placeholder: "What improved today?"
    quickEntry:
      values: [10, 25, "0:30"]
      mode: add
      showClear: false
```

- `amount`, `remark`, and `title` accept `label`, `placeholder`, and `description`. `title` applies to session habits; `amount` changes their primary progress field. Empty strings hide default placeholder or description text.
- `quickEntry: false` hides the entire quick-entry row for that habit. A configuration object accepts `values`, `mode: add` (increment) or `mode: set` (replace), and `showClear`. `values: []` removes value buttons; set `showClear: false` to remove Clear too.
- Numeric quick entries use the habit's unit. Time strings follow the duration rules below. Existing sleep/duration habits use minutes for numeric quick entries; typing uses seconds. Explicit strings such as `"7h 30m"` or `"15m"` avoid ambiguity.
- For session habits, quick entries update the pending session's primary amount. For other habits they save immediately. Clear resets the current amount to zero, or empties the pending session field.

Time habits with units `minutes`, `hours`, or `seconds` accept ordinary numbers in that unit, `H:MM`, and explicit durations such as `1h 30m`, `90m`, or `45s`. For a minutes habit, `90`, `1:30`, and `1h 30m` all record 90 minutes. For an hours habit, `1.5` records 1.5 hours. No format toggle is needed.

Existing sleep/duration habits retain bare-hour and `H:MM` entry; typing retains bare-minute and `M:SS` entry. Both also accept explicit duration strings. Existing log values and targets keep their units.

</details>

<details>
<summary>Dashboard layout and widget options</summary>

You can reorder, duplicate, or omit widgets to design your own custom dashboard layout. Open `Dashboard.md` from **Settings → Temperans Habits → Customize dashboard layout** (or via the Command Palette: **Temperans Habits: Customize dashboard layout**).

Example layout

```yaml
---
temperans: dashboard
version: 1
layout:
  # 1. Header with custom title/subtitle, quick-log action, and habit dropdown
  - widget: header
    title: "My Habit Dashboard"              # Optional custom heading
    subtitle: "Daily consistency tracker"    # Optional custom description
    showActions: true                        # Show or hide Log today and action buttons
    showPeriodNav: true                      # Show or hide period navigation (‹ 2026 ›)
    showFilter: true                         # Show or hide the habit filter dropdown

  # 2. Analytics cards (pick which cards appear and in what order!)
  - widget: stats
    cards:
      - consistency         # Daily or habit consistency rate
      - total-volume        # Total volume (reps, pages, km, hours, etc.)
      - active-average      # Average appropriate to the selected cadence
      - peak-day            # Single-day peak amount & date
      - current-streak      # Active consecutive streak
      - best-streak         # Longest streak this year

  # 3. Calendar & Heat Map View
  - widget: calendar        # (or widget: heatmap)
    showLegend: true        # Show or hide Less...More intensity legend
    mode: auto              # auto (responsive), year (always 53-week), or month (monthly grid)

  # 4. Periodic goals & targets (weekly, monthly, quarterly, annual)
  - widget: period-goals
    cadences: [weekly, monthly, quarterly, annual] # Specify cadences or omit to show all

  # 5. Selected day inspector & multi-entry session logs
  - widget: day-detail
    showSessions: true      # Show or hide multi-entry session logs
    showNotes: true         # Show or hide task notes

---
```

If you prefer to move `day-detail` above `calendar`, remove `period-goals`, show only a specific subset of stats cards, or force a Monthly Calendar view on desktop, simply edit `Dashboard.md`. The dashboard automatically detects changes and live-refreshes your layout. Header arrows follow the first calendar widget's mode, stepping by month (including across years) or year as configured.

</details>

<details>
<summary>Embed filters and dashboard blocks</summary>

Both `habits` and `date` are optional filters. Without a habit or category filter, the logger displays all your enabled habits from `Settings.md`. Omitting `date` automatically targets today.

Category matching ignores capitalization and surrounding whitespace. With a category alone, the logger includes enabled habits in their `Settings.md` order. If you also provide `habit` or `habits`, it includes only selected habits that belong to the category, in the order you specify. An unmatched category displays an empty message.

You can also put `category` on an individual logger widget (alongside `widget: logger`, or inside its `config`). A widget's category overrides the codeblock's category. The `category` codeblock option applies to logger widgets.

Or embed a full live dashboard with heatmaps and statistics:

````markdown
```temperans
habit: reading
year: 2026
widgets:
  - stats
  - calendar
  - day-detail
```
````

</details>

<details>
<summary>API request and response mapping</summary>

Add an `endpoint` block to a habit in `Habit Logs/Settings.md` to fetch and map data from an HTTP API. The runner supports one request per sync, JSON responses, date templates, standard HTTP methods, headers, request bodies, and optional authentication. API secrets are stored in Obsidian Secret Storage. Imported values use `sourceName` (or `endpoint` by default), and existing manual entries are protected.

```yaml
- id: api-metric
  name: External metric
  unit: count
  cadence: daily
  enabled: true
  type: tracker
  targetHistory:
    - effectiveDate: 2026-01-01
  endpoint:
    sourceName: example-api
    url: "https://api.example.com/records?from={{startDate}}&to={{endDate}}"
    response:
      recordsPath: data
      dateField: date
      valueField: value
      aggregation: sum
```

Response mapping supports arrays or date-keyed objects. Use `aggregation` (`sum`, `count`, `max`, `latest`, or `average`) and optional numeric `valueTransform` (`divideBy:<number>` or `multiplyBy:<number>`). For JSON responses that contain a text field with a numeric value, `valuePattern` can extract the first capture group. Templates include `{{today}}`, `{{startDate}}`, `{{endDate}}`, and ISO or epoch variants.

Use **Settings → Temperans Habits → Automated API endpoints** to store credentials, test a request, or sync the past seven days. Browse or contribute community endpoint recipes in the [examples/ directory](https://github.com/Adg0/temperans/tree/main/examples) and the [API Recipe Gallery](https://adg0.github.io/temperans/#api-recipes).

</details>

<details>
<summary>Peer sync scope and security</summary>

Local peer sync uses Obsidian’s Base64 helpers to represent binary data in JSON, including authentication proofs and encrypted messages. Temperans also encodes file contents this way before encrypting them.

Peer sync requires mutual challenge-response authentication and AES-256-GCM encrypted RPC, with session keys derived through PBKDF2 (100,000 iterations) and a fresh session salt. Pairing-key changes and host shutdown revoke sessions; replayed encrypted requests are rejected. Handshakes, request sizes, connection count, and session lifetime are bounded. Update both devices before pairing.

The temporary host listens on local IPv4 interfaces while enabled. Use a trusted network and stop hosting when finished. This implementation has automated protocol coverage but has not undergone an independent cryptographic assessment.

The host is desktop-only, while Android is an outbound client. Files that differ require an explicit direction; a hash is checked again immediately before overwrite. The plugin does not configure WireGuard, discover devices through mDNS, sync automatically, or transfer any files outside `Habit Logs`.

</details>

<details>
<summary>Log paths, schema, and privacy</summary>

All targets and daily logs live as Markdown/YAML in your vault. New logs default to plain `Habit Logs/YYYY-MM-DD.md` filenames.

In **Settings → Temperans Habits → Storage & Preferences**:

- **Organize logs by year and month** enables `YYYY/MM/YYYY-MM-DD.md`. It is off by default.
- **Custom date format** accepts [Moment formatting tokens](https://momentjs.com/docs/#/displaying/format/), such as `DD-MM-YYYY`, `YYYY/MMMM/DD-dddd`, or `[Practice]/YYYY-MM-DD`. Enter the format without `.md`; the example path updates while you type. Click **Save format** or press Enter to apply it.

With year/month organization off, the saved custom format applies, or `YYYY-MM-DD` by default. Formats must identify a complete date and produce valid paths inside the operation folder.

Changing the naming mode never moves or renames existing notes. Temperans updates an existing day's note in place and discovers old custom names using their stored ISO date, so flat, nested, and custom histories can coexist. Notes retain their body text and unrelated frontmatter. Peer sync identifies daily files by date and uses the receiving device's chosen layout for new files, keeping existing destination paths intact. Settings.md and Dashboard.md keep their existing locations.

New and edited daily logs use one consistent top-level map per task: `typing`, `reading`, and custom habits. Numeric tasks use `value`, `source`, and an optional `note`; typing adds `value_unit`, `tests`, and imported results, while multi-entry habits use `sessions` with optional notes. This keeps every integration’s write path predictable without a separate metadata block.

```yaml
temperans: habit-log
temperans_schema: 3
date: 2026-08-22
calories: { value: 2200, source: health-connect }
guitar: { value: 15, source: manual }
typing:
  value: 930
  value_unit: seconds
  tests: 21
  source: monkeytype
  imported: []
reading:
  sessions: []
```

Obsidian plugin storage retains local display/configuration state; the optional Monkeytype ApeKey and peer-sync pairing secrets use Obsidian Secret Storage. Companion JSON and CSV staging data remain only in the selected local vault folder until replaced by the companion or removed by you.

Local peer sync transfers selected habit files, which can contain health data, to the paired device.

</details>

<details>
<summary>How history is loaded</summary>

History discovery uses Obsidian metadata when available, then reads only the requested logs. File edits and renames update individual index entries. Parsed-log caching is bounded to 800 entries and an estimated 16 MiB serialized payload; up to four content reads run at once, shared across consumers. Large discovery and loading jobs yield to the host, and plugin unload cancels further reads.

If metadata is unavailable, discovery still reads the history in cooperative batches. Before creating a missing day, unverified metadata hints are checked against file contents so custom-named notes cannot be duplicated. These fallback checks prioritize data integrity. Dashboards show controls and daily details before broader history. Widgets request only their required dates; annual statistics retain their full yearly scope even with a month calendar. Hidden views and offscreen embeds defer history work, obsolete requests are cancelled, and matching selected-habit analytics are shared between views.

</details>

## Contributing

To build the plugin, run its checks, or share an API preset, see the [contributor guide](https://github.com/Adg0/temperans/blob/main/contributions.md).
