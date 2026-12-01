# F10: Upload photos from the phone, checked against the BodyM standard

**Status:** approved by Ryan, 29 Nov 2026 <!-- draft | approved | built | verified — only Ryan sets "approved" -->
**Milestone:** Practice Set 2 (separate track)
**Branch:** `f10-photo-upload`

Anthro Collect is a student research project at Ashesi University.

## Goal (one sentence)

During the same visit, after consent and the measurements, at the Photos step a collector can choose
the front, side and back photos from the phone's gallery instead of the in-app camera. The phone
checks each photo against the BodyM standard and makes the outline mask and face-hidden photo exactly
as the camera does.

## Decisions so far (Ryan, 29 Nov 2026)

- **Same visit, after consent only.** No photo without a consent record; no older photos.
- **Order unchanged:** consent → About → tape measurements → Photos. **Choose from gallery** is
  offered only at the Photos step, after the measurements (Ryan, 29 Nov: the photo does not come
  before the measurements).
- **Size and format:** a photo made smaller (as WhatsApp does) still works in the model, so the phone
  shrinks large photos and turns HEIC (iPhone) into JPEG; the minimum size is lowered to what such
  photos have (below).
- **Inspection:** the phone checks the photo and refuses it in plain words if it fails. The
  collector then confirms it on the same review screen as the camera (photo and mask, A4 taps,
  "whole body inside the outline?", "arms apart?"). No admin approval step.

## User story

As a collector, I want to use photos I took with the phone's own camera during the visit, so that I
can still collect a participant when the in-app camera is slow or fails on my phone. The photos must
still be checked, face-hidden and masked before anything is kept.

## Flow per participant

Consent → About → Measurements → Photos (**camera or gallery**) → Show → Done. Unchanged from F9.

The camera stays the default; **Choose from gallery** is a second button on each view.

## Screens

1. **Photos, per view (front, side, back):** the pose drawing and text as now, with two buttons:
   **Use the camera** and **Choose from gallery**. The gallery button opens the phone's picker
   (JPEG, PNG or HEIC). One line under the buttons: "Use photos you took of this participant during
   this visit." No tick box.
2. **Checking…** The photo is checked on the phone (no internet needed). If it fails, the phone
   says why in one plain sentence and offers **Choose another** and **Use the camera**. Nothing is
   kept.
3. **Review:** the same screen as the camera review (face-hidden photo and outline, A4 taps or
   **No A4 sheet**, the yes/no checks, **Use** or **Choose another**). It is labelled "From the
   phone's photos".
4. After the third view: Show the participant, as F9d.

## The BodyM standard check (on the phone, before anything is kept)

Each check refuses with plain words. The first five are the same rules as the in-app camera.

| Check | Rule | Message |
| --- | --- | --- |
| One person | exactly one person found; nobody else in the picture | "Only the participant may be in the photo." |
| Whole body, clear space | head below the top band and heels above the bottom band (5% each); the body fills ≥ 60% of the height; not touching the sides | "The whole body must show, with space above the head and below the feet." |
| Clean outline | outline found; not two people; not touching the edge | as the camera |
| Arms apart (front, back) | a gap between each arm and the waist | "Arms must be a little away from the body." |
| Face found and covered | the head area is found inside the outline and covered | "Couldn't find the head; choose another photo." |
| **Right view** | front: face towards the camera and shoulders wide; side: shoulders narrow, face in profile; back: no face points seen and shoulders wide | "This looks like a {side} photo. Choose the {front} photo." |
| **Upright and portrait** | taller than wide; the body's head-to-heel line within 10° of upright | "Hold the phone upright for the photo." |
| **Size** | at least 960 px on the long side and 540 px on the short side (a WhatsApp-sized photo, about 1600 × 1200, passes); larger photos are shrunk to 1920 px on the long side, as the camera does | "This photo is too small. Choose the original photo." |
| **Format** | JPEG, PNG or HEIC; HEIC is turned into JPEG on the phone; the kept face-hidden photo is always JPEG | "This kind of file can't be used. Choose a JPEG photo." |
| **Sharp enough** | edge sharpness inside the outline above a set level (to be calibrated on practice photos) | "The photo is blurred. Choose another." |
| **This visit** | where the photo has a date: taken after the consent was signed and not in the future. Where it has none (WhatsApp and some galleries remove it), the time it is chosen in the app is used as its date | "Only photos taken during this visit, after consent, can be used." |

After the checks, the same `captureView` path as the camera makes the mask and the face-hidden
photo. So the queue still only accepts a registered `SafeView`.

## Data written

| Where | Fields | When |
| --- | --- | --- |
| Dexie `views` (phone) | as F9, plus `source = 'upload'`; pitch and roll empty (no tilt reading), zoom empty | At Use |
| R2 | as F9: `<view>_mask.png`, `<view>_photo.jpg` (face-hidden) | Upload |
| Supabase `views` | as F9, plus **`source`** (`camera` / `upload`), **`photo_taken_at`** (to the minute) and **`photo_date_source`** (`file` / `chosen`); **zoom may be empty** for uploads | After both files are confirmed |
| Supabase `participants` | unchanged | — |

**The original photo is never kept and never sent.** It is read into memory, checked and turned into
the mask and face-hidden photo. Then every copy in the app (file input, decoded image, canvases) is
emptied. The app can't delete it from the phone's own gallery, so the collector is told: "The photo
is still in your gallery: delete it there after the visit." No names outside `consents`. No email
anywhere. No unblurred face.

### Changes to existing rules (need a migration)

- The order rule is unchanged: a view (camera or gallery) still needs consent and finished
  measurements; the Worker is unchanged.
- `views.source` (`camera` default, `upload`), `views.photo_taken_at`; `zoom` may be empty only when
  `source = 'upload'`.
- Export `anthro-set2-export/1` (F9e, not built yet) gains a `source` column per view.

## Acceptance criteria (testable)

- [ ] Choose from gallery is offered on each view, only at the Photos step (after the measurements); the camera stays the default.
- [ ] A large photo is shrunk; a HEIC photo is turned into JPEG; a WhatsApp-sized photo passes the size check.
- [ ] A photo failing any check is refused with its message, and nothing is written to Dexie.
- [ ] A passing photo shows the same review as the camera; Use saves a view with `source = 'upload'`.
- [ ] A photo dated before the consent, in the future, or with no date is refused.
- [ ] The original photo is never in Dexie, the upload queue, R2 or Supabase; every canvas is emptied.
- [ ] Works offline.

## Security requirements

- Inputs validated: on the phone (file type, size ≤ 25 MB before decoding, the checks above); in the
  Worker (types and sizes as F9); in the database (source, dates, zoom rule).
- Access checked server-side: views only for one's own consented, measured participant (RLS + trigger + Worker, as F9).
- Secrets: none in code. Logs: no names, signatures, photos, masks or phone numbers.
- Deny cases to test: a view before consent or before the measurements; a photo from before the
  consent; two people; a wrong view; a too-small or blurred photo; an unsupported file; an unblurred
  frame reaching the queue.

## Tests to write

| Test | Tool | Allow or deny |
| --- | --- | --- |
| Each standard check, pass and fail, with fixture landmarks and masks | Vitest | both |
| Right-view check: front, side and back fixtures; wrong view refused | Vitest | both |
| File date vs consent time; no date refused | Vitest | both |
| Upload path ends in `captureView`; original never queued; canvases emptied | Vitest | deny |
| Shrinking, HEIC → JPEG, size floor (WhatsApp-sized passes, smaller refused) | Vitest | both |
| `source`, `photo_taken_at`, empty zoom only for uploads | PGlite | both |
| Screens: Choose from gallery only at Photos, refusal messages, review label | Vitest | both |

## Phone test script

1. Practice participant → consent → measurements → Photos.
2. Front: Choose from gallery → pick a photo taken before the consent → refused ("Only photos taken during this visit…").
3. Take a front photo with the phone's own camera app (whole body, arms apart) → Choose from gallery → review → Use.
   On an iPhone, use a HEIC photo: it is accepted and kept as JPEG.
4. Side: choose the front photo again → "This looks like a front photo…". Choose a real side photo → Use.
5. Back: a photo with someone else in it → refused. Then a good one → Use.
6. Show the participant → Close and save.
7. Repeat steps 3–6 in airplane mode; go online; everything syncs. Check the gallery reminder appeared.

## Open questions for Ryan

None left. Answered (Ryan, 29 Nov 2026):
- Order unchanged; gallery only at the Photos step, after the measurements.
- Smaller (WhatsApp-sized) photos are fine; large photos are shrunk; HEIC is turned into JPEG.
- No tick box. A one-line instruction is enough: "Use photos you took of this participant during this visit."
- A photo without a date gets the time it is chosen in the app as its date (`photo_taken_at`, with
  `photo_date_source = 'chosen'`; `'file'` when the photo had its own date), so the export shows which.
- HEIC on Android: converted automatically on the phone. The converter (`heic2any`, free, MIT) is
  bundled with the app's camera files and loaded only when a HEIC photo is chosen; no extra step for
  the collector.
