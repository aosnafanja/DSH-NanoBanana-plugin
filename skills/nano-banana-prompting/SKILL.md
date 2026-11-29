---
name: nano-banana-prompting
description: Use when generating or editing an image with the nano_banana tool (Google Nano Banana / Gemini image models) — writing the prompt, choosing model, size and aspect ratio, editing with reference images, or iterating on a result. Also for requests like "сгенерируй картинку", "нарисуй", "отредактируй изображение".
---

# Prompting Nano Banana

The `nano-banana` MCP server exposes two tools:

- `nano_banana` generates or edits one image per call and saves it under
  `outputs/nano-banana/` in the working directory. Arguments: `prompt`,
  `references` (paths, up to 14), `model`, `size`, `aspect_ratio`, `thinking`,
  `name`, `path`.
- `nano_banana_models` lists the image models the configured key can reach.
  Call it when a model returns 404 or the user asks what is available.

Every call is a paid API request, and the prompt and references go to Google.
Do not fire off calls speculatively; make one good call, show it, then iterate.

## Workflow: ask first, draft cheap, offer PRO last

1. **Ask before the first image.** Unless the user already said it, ask which
   aspect ratio (`1:1`, `16:9`, `9:16`, `4:5`, `3:2`, ...) and size or where the
   image will be used (post, story, banner, print). Do not guess and do not
   generate while waiting for the answer.
2. **Draft on the defaults.** Leave `model` and `size` unset: the server uses
   the cheapest model (`lite`) at `1K`. Pass only `aspect_ratio`. Iterate on the
   prompt with the user, one change at a time.
3. **Offer the final only at the end.** When the user says a draft is right,
   ask whether to make a final version with `pro` at `2K` or `4K` (4K costs
   more). Call with `model: "pro"` and the chosen `size` only after a yes,
   reusing the approved prompt and aspect ratio.

Never move to `pro` or above `1K` on your own. If the user asks for a specific
model or size up front, use it.

## Write a scene, not a keyword list

Nano Banana is a language model that draws. A sentence or two of plain
description beats a comma-separated tag soup. Cover, in roughly this order:

1. **Subject**: who or what, with concrete details (material, color, age, pose).
2. **Setting**: where, time of day, weather, background.
3. **Composition**: shot type (close-up, wide, top-down, three-quarter view),
   framing, what is in focus.
4. **Lighting and mood**: soft window light, golden hour, hard studio flash,
   overcast, neon.
5. **Style or medium**: product photo, 35mm film, watercolor, flat vector
   illustration, 3D render, isometric. For photos, a lens and aperture
   ("85mm, f/1.8, shallow depth of field") steers the look well.

Weak: `ring, sand, white, luxury, 4k, realistic`

Strong: `A product photo of a thin gold ring with a single emerald lying on
fine white sand, close-up from a low three-quarter angle, soft late-afternoon
sunlight casting a long shadow, shallow depth of field, clean premium
catalogue look.`

## Say what you want, not what you don't

The model often draws what a negative mentions. Rephrase positively:
"an empty street at dawn" rather than "no cars, no people".

## Text in the image

Put the exact text in quotes and describe its typography and placement:
`a poster with the headline "ЗИМНЯЯ РАСПРОДАЖА" in bold white condensed
sans-serif across the top third`. Keep it short. Use `pro` (or `2.1`) when the
lettering must be exact; `flash` and `lite` misspell more often. Cyrillic works,
but check the result.

## Editing and references

- Pass the files in `references` and refer to them by order: "image 1 is the
  product, image 2 is the background; place the bottle from image 1 on the
  table in image 2, matching its lighting".
- State what must stay unchanged: "keep the face, pose and clothing exactly the
  same; change only the background to a snowy forest".
- Make one change per call. For a series of edits, feed the previous output
  back as the reference instead of piling every change into one prompt.
- For style transfer, name what to borrow: "render image 1 in the palette and
  brush texture of image 2".
- The total reference budget is about 13 MB. Downscale large files or send
  fewer at once if the call fails on size.

## Parameters, not prose

- Set `aspect_ratio` (`16:9`, `9:16`, `4:5`, `1:1`, `21:9`, ...) instead of
  writing "wide format" in the prompt.
- Size: `1K` (default) for drafts; `2K` or `4K` only for the final version the
  user agreed to; 4K costs the most. `512` exists only on `flash`.
- Variants: one call is one image. For several options, make several calls in
  parallel with small prompt differences, not one prompt asking for "4 variants".

## Picking the model

| Need | Model |
|---|---|
| Cheapest drafts, simple one-shot images | `lite` (default) |
| Fast drafts with several references or tricky edits | `flash` |
| Better text and multi-step edits, still fast | `2.1` |
| Complex instructions, exact text, brand consistency | `pro` |
| Old keys, 1K only | `legacy` |

`thinking`: `minimal` is faster and cheaper; `high` helps with complex layouts.
`2.1` also accepts `medium`. `pro` and `legacy` ignore it.

## When a call fails

- **Blocked / SAFETY / no image**: rephrase the prompt; remove real-person
  names, violence or other sensitive content; check the references.
- **404 model**: run `nano_banana_models` and pick an available one.
- **429**: quota or rate limit; wait, or switch to another model.
- **Missing key**: the user needs `GEMINI_API_KEY` set in the environment that
  starts Claude Code (key from https://aistudio.google.com/apikey).

## After the call

The tool returns the saved path. Tell the user where the file is, and ask what
to change rather than regenerating unprompted. Results carry Google's SynthID
watermark.
