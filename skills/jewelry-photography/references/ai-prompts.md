# Jewelry with Nano Banana

The call itself (brief, 1K draft, small edits, `pro` final only after a yes)
follows the `nano-banana-prompting` skill. This file covers what is specific to
jewelry: describing the shot in photographic terms and keeping the real piece
unchanged.

## 1. Get good product references

The model can only keep what it can see. Ask the user for photos of the real
piece, or plan a quick reference shoot:

- sharp, evenly lit, on a plain light background, no strong colour cast;
- the whole piece front-on, plus a three-quarter view and a close-up of the
  stones, clasp or most distinctive detail;
- for necklaces and chokers, the piece laid out flat so every element is
  countable;
- crop tight, downscale to about 2000 px on the long side (the total reference
  budget is about 13 MB).

Without a reference, say clearly that the image will show an invented piece
in the brand's style, not the product, and must not be used as a product card.

## 2. Structure the prompt

Google's formula for reference images is
`[Reference images] + [Relationship instruction] + [New scenario]`.
For jewelry that becomes:

1. **What each image is**: "Image 1 is the product: a choker of baroque
   freshwater pearls and faceted hematite beads. Image 2 is a close-up of its
   clasp."
2. **What must stay exact**: "Keep the piece exactly as in image 1: the number
   and order of pearls and beads, each pearl's irregular baroque shape, their
   size relative to each other, the pearl colour and luster, the dark grey
   hematite, the silver clasp and chain."
3. **The new scene**, as a photographer's brief: subject placement,
   surface, composition and empty space, light, lens and aperture, mood, format.

Put the product and the preservation sentence first; the model weights early
text more. Name each object once and refer to it by the same name.

## 3. Translate photo settings into prompt language

The model does not simulate optics, but it has learned what these terms look
like. Use them to steer the look, and match them to the shot plan.

| Shot plan | Prompt wording |
|---|---|
| 100mm macro, f/8, stacked | "macro product photograph, 100mm macro lens, f/8, the whole piece tack-sharp from front to back, focus-stacked look" |
| macro detail, f/5.6 | "extreme close-up macro, 100mm macro lens, shallow depth of field, the nacre texture of one pearl in crisp focus, the rest dissolving into soft blur" |
| on body, 85mm f/2.8 | "photographed with an 85mm lens at f/2.8, the earring sharp, the neck and hair softly out of focus" |
| lifestyle, 35mm f/2 | "35mm lens at f/2, a quiet bright room, the woman by the window, the bracelet small but readable on her wrist" |
| top scrim / soft window | "soft diffused daylight from a large window on the left, gentle soft shadow, no harsh highlights" |
| gradient on metal / hematite | "a long soft gradient highlight along each hematite bead, white reflections defining the edges" |
| rim light on crystal | "soft backlight passing through the clear quartz so it glows from within, dark edges defined" |
| moonstone sheen | "a single directional light at a low angle revealing the blue-white adularescent sheen floating inside the moonstone" |
| pearl luster | "one large soft light source reflecting in the pearls, deep satin luster, soft gradual shadow" |
| ISO 100, clean | "clean, noise-free, true-to-life colour, neutral white balance" |
| 1/250 hand-held | "a natural candid moment, crisp, no motion blur" |
| catalogue | "seamless matte off-white background, the piece centred, soft natural contact shadow, even lighting, e-commerce product photo" |

Always state the aspect ratio in the prompt ("vertical 4:5 composition") and
in `aspect_ratio`.

## 4. Brand look in prompts

Read the brand file and turn its rules into positive description. For a quiet,
natural brand such as AMIDEA:

- say "generous empty space", "calm, minimal composition", "muted natural
  palette of warm white, sand, linen and grey stone", "soft natural light";
- for the cosmic hint: "a few distant, out-of-focus points of light in a deep
  navy darkness, like faraway stars" rather than "galaxy background";
- describe natural texture: "the slightly irregular surface of each pearl",
  "the natural inclusions of the quartz".

Phrase it positively: "a matte, softly lit surface with subtle highlights"
works better than "no gloss, no sparkle", because negatives tend to pull in
what they name. If a draft comes out too glossy, edit with "make the
highlights softer and more diffused, matte surroundings".

## 5. Known failure modes and fixes

| Problem | Fix in the next edit |
|---|---|
| Extra or missing pearls / beads | name the count and order explicitly ("exactly 9 pearls alternating with 8 hematite beads"), pass the flat-lay reference |
| Baroque pearls turned perfectly round | "keep each pearl's irregular baroque shape exactly as in image 1" |
| Metal colour shifted (silver to gold) | name the metal and colour again, pass the clasp close-up |
| Added sparkle, starbursts, glitter | "soft, diffused highlights, natural matte sparkle-free look" |
| Piece too large or too small on the body | describe real size: "a pearl about 1 cm across", "a delicate choker sitting at the base of the neck" |
| Hands with wrong fingers or odd poses | regenerate with a simpler pose, "relaxed natural hand, five fingers, resting on linen"; check every hand |
| Text misspelled | keep text short, draft on `2.1`, final on `pro` |
| Background colour tints the pearls | name the pearl colour and say "true white pearls, neutral colour" |

Make one change per call and pass the previous result together with the
original product reference.

## 6. Templates

Replace the brackets. Each starts with the product and the preservation
sentence.

**Catalogue card (1:1 or 4:5)**

```
Image 1 is the product: [piece]. Keep it exactly as in image 1: [counts, shapes,
colours, metal, clasp]. A clean e-commerce macro product photograph of the
piece on a seamless matte [off-white / light grey] background, centred, filling
about two thirds of the frame, soft natural contact shadow. One large soft
light from above at an angle with white reflectors, [material-specific light].
100mm macro lens, f/8, sharp from front to back. True-to-life colour, neutral
white balance. [4:5 vertical] composition.
```

**Still life with air (4:5 or 16:9)**

```
Image 1 is the product: [piece]. Keep it exactly as in image 1: [...].
A quiet still-life photograph: the piece resting on [raw grey stone / linen /
fine sand], small in the frame with generous empty space around it, a calm
minimal composition. Soft diffused daylight from the left, a long gentle
shadow. Muted natural palette of [warm white, sand, grey]. 100mm lens, f/5.6,
the piece in crisp focus, the surface softly falling out of focus.
[aspect] composition.
```

**On body (4:5 or 9:16)**

```
Image 1 is the product: [piece]. Keep it exactly as in image 1: [...].
A close-up photograph of the piece worn by a woman [on her wrist / at the base
of her neck / in her ear], natural skin, relaxed pose, face [out of frame /
softly blurred]. Soft window light from the side, warm true skin tones.
85mm lens at f/2.8, the piece sharp, the skin around it soft.
Calm, intimate, quiet mood. [aspect] composition.
```

**Cosmic mood (for collections about light and space)**

```
Image 1 is the product: [piece]. Keep it exactly as in image 1: [...].
The piece on a deep matte navy surface in near darkness, lit by a single soft
directional light that [makes the crystal glow from within / reveals the
moonstone's blue sheen], a few distant out-of-focus points of light far
behind like faraway stars, lots of dark empty space. 100mm macro lens, f/8.
Quiet, contemplative. [aspect] composition.
```

**Packaging flat lay (1:1 or 4:5)**

```
Image 1 is the product: [piece]. Image 2 is the packaging: [box, pouch, card].
Keep both exactly as in the images. A top-down flat lay on [linen], the open
box, the velvet pouch and the card arranged loosely with space between them,
the piece in the box. Soft even top light, gentle shadows. 50mm lens, f/8.
[aspect] composition.
```

## 7. Honesty

AI images of a real product must show it as the buyer will receive it.
Use them for mood, social posts and previews of a future shoot; for product
cards prefer a real photo or check the AI image against the piece in detail
before use. Results carry Google's SynthID watermark.
