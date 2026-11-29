---
name: jewelry-photography
description: Use when planning, shooting, retouching or generating photos of jewelry (rings, earrings, necklaces, chokers, bracelets, cuffs; pearls, gemstones, metal) — with a real camera or with Nano Banana — and when the photos must follow a brand's look, such as AMIDEA. Also for requests like "фото украшения", "сними кольцо", "сгенерируй фото серёг", "предметка украшений", "как снимать жемчуг".
---

# Jewelry photography: camera and Nano Banana

Jewelry is small, reflective and judged up close, so it fails in ways other
products do not: depth of field shrinks below a millimetre, metal mirrors the
room, pearls lose their glow under hard light, and an AI model happily adds a
pearl, smooths a baroque shape or sprinkles fake sparkle. This skill covers
both paths and the brand layer on top.

Read the reference files only when the step needs them:

| File | Read it for |
|---|---|
| `references/brand-amidea.md` | AMIDEA: philosophy, stones, collections, look. Read it first whenever the piece is AMIDEA's or the user names the brand |
| `references/camera.md` | lens, focal length, aperture, shutter, ISO, focus stacking, white balance |
| `references/light-and-materials.md` | lighting setups and how each material behaves: metal, hematite, rock crystal, pearl, moonstone |
| `references/styling-and-retouch.md` | backgrounds, props, hands and skin, product prep, retouching rules |
| `references/ai-prompts.md` | turning a shot plan into a Nano Banana prompt, keeping the real piece exact through references, templates |
| `references/sources.md` | where the advice comes from |

## Workflow

1. **Brief.** In one short message, ask what is still unknown:
   - the piece (type, stones, metal, collection) and photos of it, if any;
   - what the image is for (catalogue card on a plain background, macro
     detail, lifestyle, on a hand / ear / neck, flat lay with packaging,
     banner, story) and the aspect ratio;
   - the path: a real shoot plan, an AI image, or both (AI to preview a shot
     that will then be shot for real, or a real photo then AI-restyled).

   Do not generate before the answer. Every Nano Banana call is paid.
2. **Shot plan.** Pick a shot type (table below) and write the plan in the
   brand's terms: composition and empty space, background, light direction and
   quality, lens and aperture, what must be sharp. This plan is the same
   whichever path follows; it is what makes camera shots and AI images of one
   collection look like one series.
3. **Real shoot**: give the user the settings and setup from
   `camera.md` and `light-and-materials.md` as a short checklist they can
   follow on set, then retouching notes from `styling-and-retouch.md`.
4. **AI image**: translate the plan into a prompt with `ai-prompts.md` and
   follow the `nano-banana-prompting` skill for the call itself: draft at 1K on
   the default model, iterate with small edits, offer the `pro` 2K/4K final
   only after the user approves a draft.
5. **Check the piece.** Before showing a result, compare it with the product
   reference: number and order of pearls and stones, their shapes and colour,
   metal colour, clasp and chain. A beautiful image of a piece that does not
   exist is a defect, not a draft. Say what you checked.

## Shot types

| Type | Use | Frame | Light | Camera |
|---|---|---|---|---|
| Catalogue | product card, marketplace | piece centred, 60–80% of frame, plain light background, soft contact shadow | large diffused source, white cards, even | 100mm macro, f/8–f/11, stacked |
| Macro detail | stone texture, pearl skin, clasp | fills the frame, one zone razor sharp | directional soft light to show texture | 100mm macro at 0.5–1×, f/5.6–f/8, stacked |
| Still life | collection posts, banners | piece small in a large calm field, natural surface (stone, linen, sand, paper) | soft side window light, long gentle shadow | 90–105mm, f/4–f/8 |
| On body | how it sits and scales | hand, ear, neck, collarbone; crop without face or soft face | soft window light, skin warm and natural | 85–105mm, f/2.8–f/5.6; 35–50mm only for wider scenes |
| Lifestyle | context, mood | person, interior or nature, piece readable but not shouted | natural light, golden or overcast | 35–50mm for space, 85mm for portraits |
| Packaging | gift, unboxing | box, pouch, card, piece, top-down or 45° | soft top light | 50–100mm, f/8 |

## Rules that hold on both paths

- **The real piece wins.** Never invent stones, change counts, straighten a
  baroque pearl or recolour metal. Natural irregularity is part of the product.
- **Light shows the material.** Choose light for what the material needs
  (see `light-and-materials.md`), not for drama.
- **One light colour.** Do not mix daylight with warm lamps; on AI prompts,
  name one light source and its colour.
- **Keep a series consistent.** Same background family, light direction,
  angle and crop for every piece of a collection. Save the approved prompt
  or the set diagram and reuse it.
- **Honest images.** For a product card, the picture must show what the buyer
  receives: retouch dust and scratches, not the stone.
