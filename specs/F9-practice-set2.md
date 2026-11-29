# F9: Practice Set 2 (outline masks and face-hidden photos)

**Status:** approved by Ryan, 28 Nov 2026 <!-- draft | approved | built | verified — only Ryan sets "approved" -->
**Milestone:** separate track (does not change M5–M7 of the main app)
**Branch:** `f9-practice-set2`

Anthro Collect is a student research project at Ashesi University.

## Goal (one sentence)

A separate copy of Anthro Collect ("Practice Set 2") that records adult consent, tape measurements
and front, side and back views in the BodyM pose, each saved as a **body outline mask** made on the
phone plus a **face-hidden photo** whose head and body outline are untouched, fully offline, so the
data feeds the BodyM-trained model now and masks or a 3D body can be remade later.

## Why (research purpose)

- The model (BodyM r4) reads black-and-white body outlines (masks) plus height, weight and sex.
- Masks made later from our blurred photos are wrong: the blur blocks spill past the head and onto
  the body, so the outline and height shift.
- The phone already finds the body outline from the unblurred frame before blurring (F6,
  Amendment C). Saving that outline gives an accurate mask with the whole head and no face.
- Keeping a **face-hidden photo** too (Ryan, 28 Nov) means masks are not tied to one tool version
  forever: they can be remade with a better tool, and the photos support a later **3D body shape**
  (a parametric body model fitted to the three views).
- Everything happens on the phone, offline, at the moment of capture (Ryan, 28 Nov). No unblurred
  image ever leaves the phone or is written to storage.

## What is copied from the main app

| Stage | In Set 2 |
| --- | --- |
| 1. Join (invite code, phone + 6-digit PIN, wait for approval) | Same |
| 2. Sign in and install (Add to Home Screen, works offline) | Same |
| 3. Home and settings (unit, language, phone check) | Same; the phone check also times the mask model |
| 4. Practice or real (IRB gate) | Same: only Practice until IRB approval |
| 5. Consent | **Adults only** (the under-18 path is removed); new wording about images (below) |
| 6. About and measurements | Same, one per screen, skip, plausibility, summary; weight asked (F5 Amendment A) |
| 7. Photos | **Changed:** BodyM pose, no level lock, mask + face-hidden photo per view (below) |
| 8. Show the participant | **New:** the participant sees their record before it is closed |
| 9. Offline sync | Same rules; masks and face-hidden photos |
| 10. Admin | Same, minus under-18 items |
| 11. Export | **New format** `anthro-set2-export/1` (below) |

Not copied: the under-18 path; the main app's mosaic blur (replaced by the outline-safe face fill).

## Where it runs (separate from the main app)

- Its own **GitHub repository** (a copy of this one; Ryan, 28 Nov), its own **Cloudflare Worker**,
  its own private **R2 bucket** and its own **Supabase project** (free plan allows two). Nothing is
  shared with the main app's data.
- The same security as the main app: row-level security, invite code + approval, PIN lockout,
  Turnstile, Worker checks login and ownership before every write, no secrets in code, no names
  outside `consents`, no email anywhere.
- Ryan creates the repository, Supabase project, R2 bucket, Worker name and Turnstile hostname, and
  types the database password himself.

## Consent (adults only)

- Same ticks, signature and receipt code as F4, adult path only; weight keeps its own optional tick
  (F5 Amendment A).
- Wording about images (**new draft, replaces the outline-only wording approved earlier on 28 Nov**,
  English): "The phone takes three photos of you: front, side and back. Before anything is saved, the
  phone covers your face. We keep the photos with your face covered, and the outline of your body,
  like a shadow. Your body, clothes or hair may still show in the photos, so we keep them private:
  only the project team can see them."
- Read aloud by collectors; says "a student research project" and does not name Ashesi University
  (Ryan, 24 Nov).
- Practice volunteers only until the IRB approves this wording for real participants.

## Photos → mask + face-hidden photo

### Poses: BodyM pose only (Ryan, 28 Nov); the app's own drawings

| View | Required | Pose |
| --- | --- | --- |
| **Front** | yes | Facing the camera, upright, **arms down and held a little away from the body** (a visible gap between arm and waist), **feet apart** (a gap between the legs), looking ahead |
| **Side** | yes | Left side to the camera, upright, **arms down and close to the body**, **feet together**, looking ahead |
| **Back** | yes (Ryan, 28 Nov: needed for the 3D fit) | Back to the camera, same stance as the front |

No other pose (no W pose). Barefoot, light clothing as recorded in F5, a plain wall, the floor visible.

### Camera screen (level lock removed)

- **No level lock.** The shutter no longer waits for exact angles.
- A **soft tilt bar** stays: green when the phone is roughly upright, amber when it leans; it
  never blocks. The angles are stored with each view so badly tilted ones can be filtered later.
- **Framing guide** with two bands: a **head band** at the top and a **feet band** at the bottom,
  each with visible clear space (about 5% of the frame) above the head and below the heels. Plain
  hints: "Leave space above the head", "Leave space below the feet", "Step back", "Zoom in",
  and on the front view "Arms a little away from the body".
- **Shutter:** when the pose model sees one person, the whole body inside the bands and the person
  still for about 1 second, it counts "3, 2, 1" and takes the frame. A big **Take now** button is also
  there.
- Zoom 1–4× stays.

### What the phone does with the frame (all in memory, offline)

1. Finds the person and body points (MediaPipe pose `lite`).
2. Makes the **mask** from the full-resolution still (see Mask quality).
3. Cleans it: keeps only the largest person; refuses the frame if two people are found or the body
   touches the frame edge (same idea as the notebook's `photo.clean`).
4. Makes the **face-hidden photo** (see Face fill).
5. Saves the pure black-and-white mask (PNG), the face-hidden photo (JPEG, EXIF stripped by
   re-encoding), the body points (shoulders, hips, knees, ankles; **no face points**), the A4 points
   and the tool name and version.
6. Drops the unblurred frame. **No unblurred image is ever written, stored or sent.**

### Face fill (outline-safe)

- The face area is the face detector's box(es) and the fixed face zone, as in F6 (both layers, always).
- Inside that area, only pixels that belong to the person, **pulled 4 px in from the mask's edge**,
  are covered with one flat colour (the average of the covered pixels). The edge of the head and
  hair, and the wall around it, stay real pixels, so the outline is unchanged.
- **Privacy wins over outline:** face-area pixels the mask missed (outside the mask) are covered too,
  and that view is flagged `head_outline_ok = false`. A frame where no face area can be placed (no
  detector box and no head point) is refused: "Couldn't find the head; take again."
- The collector only ever sees the face-hidden photo and the mask.

### Mask quality (fully on the phone)

To get as close as possible to the notebook's DeepLabV3 (ResNet-101, 1024 px) masks:

1. **Crop, then segment.** The pose model finds the person; the phone cuts a box around them (with a
   margin) from the **full-resolution still**, not the preview, and segments only that box. The person
   then fills the model's input, which roughly doubles the usable detail.
2. **Edge refinement.** The model's outline is scaled up to full size with an edge-aware filter
   guided by the photo, so the edge snaps to the real edge of body and hair; then made pure black
   and white.
3. **Segmentation model (proposed, needs Ryan's yes and a `DISCUSSION.md` entry):** torchvision's
   **DeepLabV3 with a MobileNetV3-Large backbone**, same family and same `COCO_WITH_VOC_LABELS_V1`
   labels as the notebook's tool A, converted to ONNX and run with **ONNX Runtime Web** (one new
   library). The same runtime will later run the BodyM model on the phone (F10). Agreed fallback:
   MediaPipe pose `heavy` once on the still, `lite` for live framing (Ryan, 28 Nov).
4. **Every mask records** the tool name and version, crop box and timings.

**Validation before collection** (Ryan, on his laptop, team volunteers who agreed; Claude never sees
the photos):
- mask agreement with tool A: overlap (IoU), head-top and heel rows, widths at chest, waist and hip;
- the real test: run BodyM r4 on phone masks and on tool A masks and compare its predictions with the
  tape;
- face fill check: tool A's mask of the face-hidden photo vs tool A's mask of the original (head-top
  row and head outline must match).

### BodyM r4 input contract (from the model project, 28 Nov)

- r4 reads 5 channels at 256 × 128 (front mask, side mask, height, weight, sex), each mask cropped to
  the body with a 3% margin, padded to keep its shape, resized (`crop_pad_resize`), plus **25 outline
  measurements** taken from the full 960 × 720 canvas mask (body 832 px tall).
- So the saved mask must be **pure black and white (edge softness exactly 0)**, with no arm merged into
  the torso on the front view: the review screen refuses a front mask where the arm touches the
  waist ("Ask the person to hold the arms a little away from the body").
- **One cutting-out tool, the same in this app and in Stitch Connect**, same steps and settings.
- The JavaScript copies of `to_bodym`, `crop_pad_resize` and the 25 outline measurements must match
  Python exactly, checked against test images with expected outputs exported from Python
  (`src/lib/__fixtures__/bodym/`). The phone saves the full-frame mask; the BodyM canvas is made from
  it with the same code in the app (later, F10) and the notebook.
- **Weight** is used by r4: Set 2 asks for it (scale preferred, "told" allowed and marked). Missing
  weight is allowed; r4 fills a typical value with a warning.
- Predictions (when F10 adds on-phone BodyM) stay hidden from collectors until the tape values are saved.

**Later (retraining, not needed now):** train with mask damage (softened or rough edges, small
erode/dilate, low-resolution upscaling) so the model copes with phone masks.

### A4 sheet (scale and height check)

- A plain A4 sheet flat on the floor at the feet in every view, as in F6.
- On the review screen the collector **taps the two ends of the sheet's front edge** (the edge
  nearest the camera). The app stores those two points; 29.7 cm (long side) or 21 cm (short side,
  chosen by view) between them gives a scale at the feet.
- **Height (Ryan, 28 Nov): 100 cm wall mark plus A4.** The collector makes a wall mark once per site
  (masking tape at exactly 100 cm from the floor, measured with the cloth tape), measures from the
  mark to a straight edge on the head and types that; the app adds 100 and stores
  `height_method = wall_100`. Two readings, as in F5.
- **Amendment (Ryan, 29 Nov):** the collector is asked each time how height is measured: **Steel tape**
  (from the floor, in the collector's unit, `steel_tape`) or **Wall mark + cloth tape** (as above,
  `wall_100`). Nothing is preselected; no reading until one is chosen.
- The A4 scale is a **cross-check**: the app warns when the height from the mask and A4 differs from
  the typed height by more than 3 cm ("Measure the height again").
- **No A4 found:** if the sheet isn't in the photo or can't be tapped, the collector taps **No A4
  sheet**; the view is saved with `a4_points` empty and **the wall-mark height alone is used** for scale.

### Review (collector)

The face-hidden photo and the mask side by side, **Use** or **Retake**, and checks: "Whole body
inside the outline, head to heel?", "Arms apart from the waist?" (front and back) and "A4 edge tapped?"
(or **No A4 sheet**).

## Show the participant (new)

After the last view, one screen for the participant: their measurements (in the collector's unit),
the three face-hidden photos and the three outlines. It can be opened **at most twice**. **Close and
save** locks the record; after that the collector can't view the photos, masks or measurements again
on the phone.

## Look and feel (mobile)

Palette from Ryan (28 Nov), checked for contrast (WCAG):

| Token | Colour | Use |
| --- | --- | --- |
| `--bg` | `#E8DAB2` cream | Page background |
| `--text` | `#6B4226` brown | Text (6.2:1 on cream) |
| `--primary` | `#A45A3D` rust | Main buttons, white text (5.1:1) |
| `--accent` | `#D9BF77` gold | Progress, selected items, brown text on it (4.8:1) |
| `--muted` | `#C4B6A6` taupe | Borders, disabled, cards |

Rust text on cream is 3.7:1, so it is used only for large text (≥ 24 px) or icons, never body text.
Camera screens stay dark so the live view is clear.

Phone improvements:
- Main buttons at the bottom, in thumb reach, at least 56 px tall.
- A step bar per participant: Consent → About → Measurements → Photos → Show → Done.
- The screen stays on during measuring and the camera (Wake Lock, where the phone supports it).
- A short vibration (Android) and a beep on each "3, 2, 1" and on capture, so the collector can
  watch the person instead of the screen.
- Large number pad and big plain hints; nothing smaller than 16 px.

## Data written

| Where | Fields | When |
| --- | --- | --- |
| Dexie `views` (phone) | participant, view, mask PNG, face-hidden JPEG, body points, A4 points, pitch, roll, zoom, tool name + version, `head_outline_ok` | At Use; after the server confirms both files and the row, kept (not waiting) until **Close and save**, then deleted (Ryan, 29 Nov) |
| R2 (Set 2 bucket) | `practice/<participant_id>/<view>_mask.png` (PNG, max 1 MB); `practice/<participant_id>/<view>_photo.jpg` (JPEG, max 4 MB) | Upload |
| Supabase `views` | `participant_id`, `view` (front/side/back), `width`, `height`, `body_points` (JSON), `a4_points` (JSON), `pitch`, `roll`, `zoom`, `tool`, `tool_version`, `head_outline_ok`, `faces_detected`, `taken_at`; **no image, no name** | After both uploads are confirmed |
| Supabase `participants` | `shown_count` (0–2), `closed_at` | Show the participant / Close and save |

No names outside `consents`. No email anywhere. **No unblurred face anywhere.** Face-hidden photos are
private: admin only, never public.

## Export `anthro-set2-export/1`

```
anthro-set2-export-YYYY-MM-DD-HH-MM[-PRACTICE]/
  README.txt
  participants.csv      export_no (P1, P2, …), sex, age range, …
  measurements.csv      export_no, code, value_cm, unit_typed, value_typed, …
  views.csv             export_no, view, mask_file, photo_file, width, height, pitch, roll, zoom,
                        a4 points, height_from_a4_cm, tool, tool_version, head_outline_ok
  masks/P1_front.png, P1_side.png, P1_back.png
  photos/P1_front.jpg, P1_side.jpg, P1_back.jpg     (only with --include-photos)
  metadata/P1.json
…-MAPPING-keep-private.csv  (export_no,database_id), beside the folder, never shared
```

`P1, P2, …` are numbered per export (oldest first), so files are labelled `P1_front`, `P1_side`,
`P1_back` and every CSV joins on `export_no`. Face-hidden photos are left out unless Ryan asks for them
(`--include-photos`), because bodies, clothes or hair can still identify someone. Never: names,
signatures, receipt codes, consents, collectors' names or phones.

## Acceptance criteria (testable)

- [ ] No unblurred image is written to IndexedDB, R2 or Supabase, or sent, at any step.
- [ ] In every saved photo the face area is covered; the head-top row and head outline in the
      face-hidden photo match the mask (within 2 px).
- [ ] Face-area pixels outside the mask are covered too and set `head_outline_ok = false`; a frame with
      no face area is refused.
- [ ] Each mask is pure black and white, one person, body not touching the frame edge; a front mask
      with an arm merged into the waist is refused.
- [ ] Front, side and back saved (mask + photo each); a missing view shows "Photos needed" on the list.
- [ ] The camera never blocks on tilt; tilt angles stored with every view.
- [ ] The shutter fires only with the head band and feet band clear and one still person; Take now works.
- [ ] A4 edge taps stored; height cross-check warns at > 3 cm; **No A4 sheet** saves the view with
      empty A4 points and the wall-mark height only.
- [ ] Height typed as the reading above the 100 cm mark; stored as reading + 100 with `wall_100`.
- [ ] JavaScript `to_bodym`, `crop_pad_resize` and the 25 outline measurements match the Python test
      outputs exactly.
- [ ] Show the participant opens at most twice; after Close and save nothing is viewable on the phone.
- [ ] Adult consent only; the under-18 path is not reachable.
- [ ] Export writes `P1_front.png` etc. and CSVs that join on `export_no`; photos only with
      `--include-photos`; practice only with `--include-practice`.
- [ ] All main-app security tests pass in the copy.

## Security requirements

- Inputs validated on the phone, in the Worker (mask: PNG ≤ 1 MB; photo: JPEG ≤ 4 MB; view in
  front/side/back) and by database checks.
- Worker checks login, approval and ownership before every R2 write; RLS on `views`.
- Views can be written only after consent exists (database and Worker).
- Face-hidden photos readable by admins only (Worker + RLS); collectors can't read them back after
  Close and save.
- Secrets: none in code; Set 2 keys only in its own Worker and Supabase dashboards.
- Logs: no names, signatures, photos, masks or phone numbers.
- Deny cases to test: upload without login; another collector's participant; a wrong file type for
  mask or photo; a view before consent; a collector reading photos or masks after Close and save; a
  fourth view name; an unblurred frame reaching the save step.

## Tests to write

| Test | Tool | Allow or deny |
| --- | --- | --- |
| Face fill: covers detector box and fixed zone inside the mask, 4 px in from the edge; outline pixels unchanged | Vitest | both |
| Face fill: pixels outside the mask covered and flagged; no face area → refused | Vitest | deny |
| Mask cleaning: largest person, two people refused, edge touch refused, arm merged refused, pure black/white | Vitest | both |
| `to_bodym`, `crop_pad_resize`, 25 outline measurements vs Python fixtures | Vitest | both |
| Framing bands and shutter rules (no tilt gate) | Vitest | both |
| A4 scale and height cross-check | Vitest | both |
| No unblurred frame ever reaches Dexie or the upload queue | Vitest | deny |
| Show count ≤ 2, Close and save locks | Vitest + PGlite | both |
| `views` RLS, admin-only photo reads, consent-first rule | PGlite | both |
| Worker: file types, sizes, owner, consent | Vitest | both |
| Export layout, `P#` naming, joins, photos only on request, no names | Vitest | both |

## Phone test script

1. Join the Set 2 link, get approved, sign in, install.
2. Practice participant → adult consent (read the new image wording aloud) → measurements and weight.
3. Front: arms down a little away, feet apart; tilt the phone → bar turns amber but still takes;
   head too close to the top → "Leave space above the head"; arms against the waist → refused.
4. Side: arms close, feet together. Back: like front.
5. Review each view: face covered, head outline intact, mask beside it; tap the A4 front edge; Use.
6. Show the participant: open, close, open again; a third open is refused. Close and save.
7. Airplane mode for steps 2–6, then back online: everything syncs; nothing left on the phone.
8. Ryan exports with `--include-practice`: `masks/P1_front.png`, `P1_side.png`, `P1_back.png`;
   again with `--include-photos`: `photos/P1_front.jpg` etc., faces covered.

## Open questions for Ryan

None left. Answered (Ryan, 28 Nov): separate repository; back view required; mask fallback MediaPipe
`heavy` on the still with `lite` for live framing; keep face-hidden photos alongside the masks; BodyM
pose only (no W pose); height from the 100 cm wall mark with A4 as cross-check (wall mark alone when
there is no A4); **ONNX Runtime Web + DeepLabV3-MobileNetV3** approved as the one cutting-out tool for
this app and Stitch Connect; new consent wording approved for practice volunteers.

Before building: Ryan creates the Set 2 repository, Supabase project, R2 bucket, Worker name and
Turnstile hostname; the model project exports the Python test images (`to_bodym`, `crop_pad_resize`,
25 outline measurements) and the DeepLabV3-MobileNetV3 ONNX file with its settings.
