# Drop Studios: working notes

## Image quality standards (always)

Image quality always comes first in the design.

- **Never upscale or stretch.** Never draw a photo above 100% of its source pixels, and never change its aspect ratio. When compositing, check that the scale is ≤ 1. If a photo is too small for a format, crop it differently or use a different photo.
- **Make cut-outs from the full-resolution source.** Use rembg with birefnet-portrait, one image at a time. The subject must run off the edge of the frame. Arms or limbs must never look cut off.
- **Masters** (`design/approved/`): save at the largest native size the photo allows, never upscaled.

| Asset | Size | Format |
|---|---|---|
| App class card `public/classes/<name>.webp` | 1080×1350 | webp q86 |
| Wide class card `public/classes/<name>-wide.webp` | 1600×900 | webp |
| Studio photo `public/studio/photo-N.webp` | 1125×2000 | webp q80, graded `-modulate 101,112..118 -sigmoidal-contrast 2.5,50%` |
| Thamires class art `assistant-media/assets/classes/<name>.jpg` | 1080×1350 | jpg q90 |
| Thamires class art blur `assets/classes/<name>-blur.jpg` | 180×320 | blur 0x8 |
| Thamires studio photo `assets/studio/photo-N.jpg` | ~1125×2000 | jpg q90 |
| Thamires studio blur `assets/studio/photo-N-blur.jpg` | 225×400 | blur 0x8 |

Thamires Stories draw class art at 1080×1350, so her class assets must be at least that size.

## Every time new images are added, update Thamires too

When photos or class art are added, replaced or removed, do all of the following in the same change:

1. Update the site: `public/studio`, `public/classes`, `src/config/classImages.ts`.
2. Upload the matching Thamires assets to Supabase storage `assistant-media/assets/...` (upsert), using the sizes above.
3. Update `STUDIO_PHOTO_NUMBERS`, the labels and `STORY_PHOTOS` in `src/lib/thamires.ts`. Remove any photos taken out of the site.
