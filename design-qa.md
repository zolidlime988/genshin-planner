# Resin Runway Design QA

## Evidence

- Source visual truth: `/Users/cmd/.codex/generated_images/019ffb48-23e1-7d21-8651-1bc370b0f75e/exec-63a19469-b45f-4fb4-9f2f-029b45056455.png`
- Implementation: `http://127.0.0.1:5173/`
- Desktop implementation capture: `/private/tmp/resin-runway-qa-1440-final.png`
- Tablet implementation capture: `/private/tmp/resin-runway-qa-tablet-final.png`
- Mobile implementation capture: `/private/tmp/resin-runway-qa-mobile-final.png`
- Full-view comparison: `/private/tmp/resin-runway-comparison-final.png`
- Focused dashboard comparison: `/private/tmp/resin-runway-comparison-focused-final.png`
- Collection-height source capture: `/var/folders/8z/d_ldprrj3116777hgkwkyp_w0000gn/T/TemporaryItems/NSIRD_screencaptureui_VkHKTo/Screenshot 2569-08-14 at 10.58.03.png`
- Collection desktop capture: `/private/tmp/resin-runway-collections-comparison-implementation.png`
- Collection source/implementation comparison: `/private/tmp/resin-runway-collections-comparison-side-by-side.png`
- Collection tablet capture: `/private/tmp/resin-runway-collections-tablet.png`
- Collection mobile capture: `/private/tmp/resin-runway-collections-mobile.png`
- Three-digit queue-rank capture: `/private/tmp/resin-runway-collections-last-page.png`
- Viewport-contained dashboard capture: `/private/tmp/resin-runway-dashboard-final.png`
- Viewport before/after comparison: `/private/tmp/resin-runway-viewport-comparison.png`
- Edit-plan layout source: `/var/folders/8z/d_ldprrj3116777hgkwkyp_w0000gn/T/TemporaryItems/NSIRD_screencaptureui_gv37t0/Screenshot 2569-08-14 at 11.32.43.png`
- Edit-plan desktop capture: `/private/tmp/resin-runway-edit-desktop-final.png`
- Edit-plan mobile capture: `/private/tmp/resin-runway-edit-mobile-final.png`
- Edit-plan source/implementation comparison: `/private/tmp/resin-runway-edit-comparison.png`

The source is 1487 × 1058 pixels. It was normalized with Lanczos scaling to the 1440 × 1024 CSS target before comparison. The desktop implementation is 1440 × 1024 pixels at a 1440 × 1024 Chrome viewport, yielding a 1:1 CSS-to-capture density. Responsive captures are 1024 × 768 and 390 × 844 pixels at matching CSS viewports.

Compared state: authenticated local development identity, Dashboard route, World Level 8, August 13, 2026, three-character manual queue, rank-one Shenhe expanded, real provider imagery, and current estimator output. Dynamic counts and dates intentionally differ from the concept image because the implementation uses the persisted sample progress, 180 Resin/day, shared inventory, captured rates, and fail-closed non-Resin blockers.

## Findings

No actionable P0, P1, or P2 findings remain.

- Fonts and typography: Georgia display text and Manrope UI text reproduce the reference's editorial serif/sans hierarchy. Heading weight, compact labels, numeric emphasis, line height, wrapping, and truncation remain legible at all tested viewports.
- Spacing and layout rhythm: the navy shell, top bar, sidebar, ivory content plane, ranked queue, expanded progress strip, material tray, estimator columns, compact queue rows, radii, borders, and elevation follow the reference hierarchy. Desktop, tablet, and mobile captures have no horizontal document overflow or component overlap.
- Collection ergonomics: every list uses the same search, order, filter, page-size, result-count, internal scroll, and pager anatomy. The result body is viewport-bounded while the pager remains visible below it at 2048 × 1024, 768 × 1024, and 390 × 844. Changing query, filter, order, page size, or page resets the internal scroll position without requiring a document scroll.
- Colors and visual tokens: the navy, ivory, parchment, gold, blue progress, and muted semantic badge tokens match the visual direction and retain readable contrast and focus indicators.
- Image quality and asset fidelity: the branding mark and celestial backgrounds are raster assets; characters, weapons, and materials use real provider assets; UI controls use one consistent icon library. No visible game art is replaced by emoji, CSS art, placeholder boxes, or handcrafted SVG imagery.
- Copy and content: the automatic-order explanation truthfully states `Must → Next → Later, then lowest expected Resin`; XP is explicitly expressed as points; prerelease and source-version warnings are prominent; blocked and conditional dates do not imply false completion.
- Icons and states: navigation, progression, queue movement, dialogs, success/error notices, prerelease, World Level coverage, and empty/loading-safe states are visually coherent. Intentional deviations from the concept are accessible up/down queue controls instead of drag-only handles and truthful `Blocked` output instead of a fabricated ETA.
- Accessibility and responsiveness: keyboard focus is visible, dialogs trap focus and make the background inert, hidden mobile navigation is not focusable, reduced motion is respected, all visible mobile controls are at least 44 pixels tall, controls are labelled, images have `alt`, and main/navigation landmarks are present.
- Viewport ownership: the desktop document and body both measure exactly 1024 pixels at the 1440 × 1024 target, `window.scrollY` remains 0, and only the 557-pixel queue result body scrolls (1505 pixels of content). The pager ends at 908 pixels and queue guidance ends at 1000 pixels, so both remain reachable without document scrolling.
- Progress editor: the approved note's row-wise `Current → Target` model is applied consistently to character level, ascension, all three base talents, weapon level, and weapon ascension. Priority, role, weapon, and refinement remain grouped as plan metadata. Desktop uses aligned comparison columns; the 390 × 844 mobile editor stacks Current above Target with a full-width sticky save action.

## Comparison History

### Iteration 1

- Earlier P1: raw character/weapon XP values were presented as consumable item counts. Fixed by modelling and rendering them explicitly as XP points; post-fix evidence is visible in both final comparisons.
- Earlier P2: the expanded identity block overlapped the level/progression strip at 1440 × 1024. Fixed by separating identity and metric anatomy and aligning the hero grid; the focused final comparison shows no overlap.
- Earlier P2: inventory editing exposed only the first grade and the weapon picker could initialize blank after asynchronous catalog loading. Fixed with all-tier inventory inputs and a controlled picker; covered by interaction tests and retained in the final build.

### Iteration 2

- Earlier P2: blocked upstream plans still allowed later queue dates to read as unconditional, raw material IDs leaked into blockers, and mobile navigation/dialog backgrounds remained keyboard-reachable. Fixed with conditional schedule language, material-name projection, modal focus containment, inert background handling, and hidden-nav visibility rules.
- Earlier P2: compact progress anatomy collapsed too aggressively on responsive layouts. Fixed with explicit level/ascension/talent/weapon regions and stacked mobile estimator sections. Tablet and mobile captures show stable reading order with no overflow.

### Final pass

- The normalized full-view comparison confirms the same composition, hierarchy, palette, image treatment, and ranked-queue emphasis.
- The focused comparison confirms typography, hero identity, progression metrics, material thumbnails, resin emphasis, blocked state, borders, and spacing at readable scale.
- The mobile follow-up confirms no overflow, no focusable hidden navigation, and 44-pixel minimum visible control height.
- Chrome console diagnostics contained no error or warning entries after the final reload.

### Collection-controls pass

- Earlier P2: page controls sat below long document lists, forcing repeated page scrolling. Fixed with a shared viewport-height collection region, an internally scrolling result body, and a pager outside that body. The desktop, tablet, and mobile captures keep the pager inside the viewport with no horizontal overflow.
- Earlier P2: collection pages lacked consistent discovery and ordering tools. Fixed with immediate search, contextual stable sort options, grouped tag filters with active chips and clear-all, and consistent 10/25/50 page-size controls on Dashboard, Characters, Planner, Inventory, Domains, Bosses, Progress, and the add-character catalog.
- Earlier P2: three-digit ranks crowded the portrait. Fixed by widening the rank track and adding a 16-pixel identity gap; ranks 121–123 have a measured 16-pixel clearance before their portraits.
- Earlier P2: the World Level caret and separate sparkle shortcut implied unclear or duplicate actions. The header now exposes one labelled World Level select, including explicit WL9–11 unconfigured options, and the redundant sparkle shortcut is removed.
- Browser follow-up found the closed mobile drawer was visually off-canvas but remained focusable. It now becomes `inert` and `aria-hidden` only at compact widths while remaining available on desktop; this behavior is covered by a focused interaction test and confirmed in Chrome.

### Viewport and editor pass

- Earlier P2: the World Level control visually read as one pill, but only its narrow native number field was reliably interactive. Replaced it with one full-width labelled trigger and an accessible listbox for WL0–11. Chrome interaction changed WL8 to WL10, showed the fail-closed warning, and restored WL8 successfully.
- Earlier P2: the document owned dashboard scrolling, which allowed the brand/header to move or appear clipped and forced users to scroll back to pagination. The shell now owns `100dvh`; the top bar and navigation remain fixed while the queue body is the only dashboard scroll region. The before/after comparison confirms the brand, pager, and footer all remain inside the viewport.
- Earlier P2: Edit Plan separated all Current inputs from all Target inputs, making metric comparison laborious. The editor now pairs each metric in a semantic comparison table, uses the real provider portrait and source badges, and keeps a sticky recalculation-aware save action. The desktop and mobile captures confirm the approved reading order without clipping or horizontal overflow.

## Primary Interactions Tested

- Navigate every visible destination: Dashboard, Characters, Planner, Inventory, Domains, Bosses, Progress, and Settings.
- Add a released or prerelease character, edit current/target/base talent/weapon progress, archive a plan, and confirm prerelease warnings.
- Preview and explicitly apply an Enka showcase import without overwriting targets or queue metadata.
- Edit every inventory tier, reorder the full queue, reset the recommendation, and verify strict queue ordering.
- Switch to World Level 9 and confirm `rates not configured`, then restore World Level 8.
- Click anywhere on the World Level pill, select WL10 from the labelled listbox, confirm the unconfigured warning, and restore WL8.
- Search queue content by character, role, weapon, release state, and blockers; sort by name, semantic release version, Resin, level, and completion; combine intent/role/release/planning-state filters; clear all filters.
- Scroll the result body independently, change page, and confirm the result scroll resets while the pager remains visible; verify contextual sorts and filters across every list destination.
- Open and keyboard-cycle the progress dialog, close it with Escape, and verify background inertness.
- Compare and edit character and weapon Current/Target rows at desktop and mobile widths while retaining the sticky save action.
- Verify desktop, tablet, and mobile layout, labelled controls, landmarks, image alternatives, focus visibility, reduced motion, and console output.

## Follow-up Polish

The implementation is slightly less dense than the concept because truthful blocker copy, source badges, and accessible queue controls need more space. This is an acceptable P3 trade-off and does not weaken the source hierarchy or core task flow.

## Character guide and Planner follow-up

The visual reference was the supplied Anastasya and Danica material poster, `codex-clipboard-66b4d026-ce78-43cd-8c8d-3662fb63eda6.png` (3840 × 4098 pixels). Each catalog card opens its own guide. The comparison crops the poster to the selected character and removes the desktop navigation from the matching content area. The desktop capture was 1440 × 900 and the phone capture was 390 × 844, both at one screenshot pixel per CSS pixel.

- The [desktop capture](/private/tmp/resin-runway-anastasya-desktop.png) and [phone capture](/private/tmp/resin-runway-danica-mobile.png) show the character art, serif name, element and weapon badges, upgrade target, and prerelease notice. Ascension and Talents sit next to each other on desktop and stack on a phone. Material names wrap and all 20 Danica item images loaded at the phone width without horizontal overflow.
- The [overall comparison](/private/tmp/resin-runway-guide-comparison.png) shows the navy or violet field behind the character splash. The [tile comparison](/private/tmp/resin-runway-guide-tiles-comparison.png) shows the same rarity colors, stars, grade-specific item illustrations and prominent quantities as the poster. The published ascension gem counts read 1, 9, 9 and 6. The guide separates enemy drops by upgrade stage and includes the EXP and Mora for leveling.
- Anastasya, Danica and released character Mitya opened from their catalog cards. Escape restored keyboard focus to the original card. The guide made no changes to plans. Browser diagnostics showed no warnings or errors.
- The local Planner showed 0 active, 0 Wishlist and the existing 2 Done plans. Its empty state offered a single-character picker. The new crescent-and-star mark was visible in the app header, and the favicon assets loaded successfully.

No blocking visual or interaction issues remained in these checks.

final result: passed
