# video-vc

A lightweight prototype exploring **Git-style version control for video editing timelines** — snapshots, private collaborator branches (variations), visual timeline diffs with ghost overlays, and explicit merge conflict resolution, running across two browser tabs.

## Features

- **Snapshots & History:** Lock in timeline checkpoints (`Save snapshot`) and browse or compare past snapshots without duplicating media files.
- **Collaborator Variations:** Open a collaborator tab (`/join/[id]`) to edit an independent branch of the sequence (trim, move, split, delete clips) without touching Main.
- **Visual Timeline Diff & Ghosts:** Compare any review or snapshot using clickable change cards, a `Git text` view, and inline ghost overlays on the timeline (removed clips, trimmed tails, and previous clip positions).
- **Merge Conflict Protection & Resolution:** Blocks **Combine** when Main has moved ahead or has unsaved draft edits, detects per-clip conflicts on **Sync from Main**, and prompts side-by-side (`Keep <Lead>'s version` vs. `Keep my version` or deletion vs. edited clip) before completing the rebase.
- **Real Media Preview:** Drop `.mp4`, `.mp3`, or `.wav` files directly into the Library; files are stored locally in IndexedDB with extracted filmstrip thumbnails and multi-clip HTML5 playback.

## Getting Started

```bash
pnpm install   # or npm install
pnpm dev       # or npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Scripts

- `npm run dev` — Start the Next.js development server
- `npm run build` — Create a production build
- `npm test` — Run the Vitest unit test suite (`50` tests)

## Quick Two-Tab Demo Flow

1. On `/`, create a new project to open the **Lead** editor (`/lead/[id]`).
2. Drop `.mp4` / `.mp3` / `.wav` clips into **Library**, then click **Save snapshot** in the top bar.
3. Click **Open collaborator tab** to open `/join/[id]` side by side.
4. On the Collaborator timeline, trim, move, or delete clips and click **Send for review**.
5. On the Lead side, open the **Review** tab to inspect change cards and timeline ghosts, then click **Combine** (or edit Main first to trigger a conflict and test **Sync from Main**).

## Project Structure

- `app/` — Next.js App Router pages (`/`, `/lead/[id]`, `/join/[id]`, `/lead/[id]/review/[reviewId]`)
- `components/` — Editor workspace rail/panel, interactive multi-track timeline (`TimelineView`), player (`PlayerView`), diff cards (`DiffViewer`), and conflict resolver (`RebaseConflictModal`)
- `lib/` — Immutable version control & rebase logic (`vc.ts`), timeline diff engine (`diff.ts`), IndexedDB media storage (`media.ts`), and `BroadcastChannel` tab sync (`sync.ts`)
- `test/` — Unit tests for version control, diffing, storage, sync, and media handling

## Prototype Scope

- Runs locally in the browser using `localStorage`, IndexedDB (for media blobs), and `BroadcastChannel` to sync between tabs on the same origin.
- Plays clips directly in HTML5 `<video>` / `<audio>` elements without server-side video rendering or export.

## Tech Stack

- [Next.js 14](https://nextjs.org/) & React 18
- TypeScript
- Tailwind CSS
- Lucide Icons
- Vitest
