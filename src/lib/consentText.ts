/**
 * F4 consent wording, Practice Set 2 (F9): adults only. PRACTICE (test-phase) text only (Ryan, 7 and 18 Nov;
 * image wording 28 Nov):
 * the real version (v1) will be the IRB-approved text, added here word for word at Gate B.
 * English only until French and Twi are translated and checked.
 */
export interface ConsentText {
  version: string
  /** Read to an adult participant, or to a guardian (`forChild`). */
  body: (forChild: boolean) => string[]
  tickData: (forChild: boolean) => string
  tickPhotos: (forChild: boolean) => string
  /** F5: optional third tick for the more personal measurements. */
  tickIntimate: (forChild: boolean) => string
  /** F5 Amendment A: optional tick for weight. */
  tickWeight: (forChild: boolean) => string
  /** Read to the child, in simple words. */
  assent: string[]
}

/** F9 consent wording about images (Ryan, 28 Nov 2026), word for word. */
export const IMAGE_WORDING =
  'The phone takes three photos of you: front, side and back. Before anything is saved, the phone covers your face. We keep the photos with your face covered, and the outline of your body, like a shadow. Your body, clothes or hair may still show in the photos, so we keep them private: only the project team can see them.'

const PRACTICE: ConsentText = {
  version: 'practice',
  // Practice Set 2 (F9, approved by Ryan 28 Nov 2026): adults only, so `forChild` is never true here.
  // Lines 1, 2 and 4–6 are Ryan's practice wording of 18 Nov; the image paragraph is his F9 wording,
  // word for word. Read aloud by collectors, so Ashesi University is not named (Ryan, 24 Nov).
  body: () => [
    'TEST OF THE COLLECTION TOOL. The tool is currently undergoing ethical review. We are testing this app before the real study starts.',
    'Anthro Collect is a student research project. We are building a computer model that estimates body measurements from photos. Later, it may be used in an app that tailors and their customers use to estimate clothing measurements from photos.',
    'If you agree, we will measure you with a tape (for example height, chest, waist and hips).',
    IMAGE_WORDING,
    'Your name and signature are kept only on this consent form, separate from the measurements and photos. Data collectors cannot read this form after it is signed.',
    "If the data from this test is good enough, some of it may also be used in the research to build the model, but only if the ethics committee allows it. It will never be put in the app itself or shown to the app's users.",
    'Taking part is voluntary. You can stop at any time. You will get a receipt code. Give it to the project lead at any time, without giving a reason, to see your data or to have it deleted or kept out of the research.',
  ],
  tickData: () => 'I agree to my body measurements being recorded for this research.',
  tickPhotos: () =>
    'I agree to three photos of my body being taken: front, side and back. My face is covered on the phone before anything is saved.',
  tickIntimate: () =>
    'Optional: I agree to the more personal measurements (inseam; for women also bust, under-bust and bust point). I can say no to these and still take part.',
  tickWeight: () => 'Optional: I agree to my weight being recorded (on a scale, or as I tell you).',
  // Set 2 has no under-18 path; kept empty so nothing can be read to a child.
  assent: [],
}

const TEXTS: Record<string, ConsentText> = { practice: PRACTICE }

/** The text for a version, or null if this app doesn't have it (e.g. v1 before Gate B). */
export function consentText(version: string | null): ConsentText | null {
  return version ? (TEXTS[version] ?? null) : null
}
