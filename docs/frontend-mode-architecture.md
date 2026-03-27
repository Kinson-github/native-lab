# NativeLab Frontend Mode Architecture

## Goal
Keep NativeLab feeling like one coherent coach, not a control panel.

## Product Layers

### 1. Main training modes
These are explicit user-selected modes:
- `Read`
- `Shadow`
- `Respond`

These should share the same core canvas (the circle) and only swap the instruction layer above it.

### 2. System-triggered coaching actions
These are not top-level modes:
- `Repair`
- `Native Upgrade`

These should appear after a result, as the coach's recommended next move.

### 3. Auxiliary modes
These are optional overlays / side modes:
- `Visual Blitz`

Visual Blitz should stay lightweight and should not compete with the main mode switcher.

---

## Recommended UI structure

### Top status
Use the top pill for current intent:
- Read: `Focus: Linking — words running together`
- Shadow: `Shadow: Rhythm — follow the native timing`
- Respond: `Scenario · respond freely`
- Repair: `Repair: Stress — word emphasis`

### Above-circle instruction area
#### Read
- Label: `say this aloud`
- Content: target sentence

#### Shadow
- Label progression:
  - `listen first`
  - `get ready`
  - `shadow`
- Content: target sentence
- Includes countdown and replay affordance

#### Respond
- Label: `respond naturally`
- Content: scenario card, not quoted sentence
- Supporting line: `Use your own words.`

#### Repair
- Label: `targeted repair drill`
- Content: short focused repair line for the weak skill

### Circle
Keep the circle as the main interaction surface across every mode.
Do not create separate screens unless absolutely necessary.

### Below-circle result area
Priority order:
1. critique
2. replay buttons
3. native upgrade card
4. repair card

Repair should feel like: “here’s the exact next thing to fix.”

### Footer controls
#### Left side
Use one compact segmented control for main modes:
- `Read`
- `Shadow`
- `Respond`

#### Right side
Keep `Visual Blitz` separate as an auxiliary toggle.

---

## Merge order recommendation
1. `Repair Loop`
   - Lowest risk
   - Best coaching feel
   - Minimal disruption to current flow
2. `Shadowing`
   - Strong training value
   - Needs replay + timing polish
3. `Prompted Response`
   - Highest long-term upside
   - Needs stronger scenario card UX and clearer mode language

---

## Naming recommendation
Prefer these user-facing labels:
- `Read`
- `Shadow`
- `Respond`
- `Repair`
- `Visual Blitz`

Avoid overly technical labels like `Prompted` in the main UI.

---

## Immediate next steps
1. Merge Repair Loop into main
2. Add a compact main-mode switcher scaffold
3. Bring in Shadow next, but include replay for native audio
4. Rework Prompted Response into a cleaner scenario-task presentation before merge
