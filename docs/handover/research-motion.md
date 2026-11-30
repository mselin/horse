# Research: motion

Status: IN PROGRESS (milestone 1). The code is read, the probes are measured and the proposals are drafted. Sources are still being added, and the ranking may change.

## Assignment

Research how the horse's MOTION could be improved. (1) For each item in "Known gaps" and the unchecked items of the "Realism checklist" in docs/MOTION-NOTES.md, find published data or techniques that would close it (equine biomechanics: Clayton, Back, Barrey, Hildebrand, Witte, Starke/Weller etc.; game/film procedural quadruped animation), and propose a concrete approach that fits the existing code (file:line where it lands), with impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk, and how to verify it with the repo's own tools (`npm run test:motion`, `npm run gait-timing`, captures). (2) Survey wider approaches — motion matching, Mode-Adaptive Neural Networks for quadrupeds (Zhang et al. 2018), DeepPhase / periodic autoencoders (Starke 2022), physics-based or RL quadruped controllers, procedural animation talks — and judge honestly whether any fits a browser project with no mocap data and a GPL licence (datasets and their licences matter), or whether the procedural approach should stay and be refined. (3) Look for motion missing entirely: e.g. transitions (walk→trot→canter timing), turning (body lean, bend through the spine, lead changes), stopping/sliding stop, standing behaviour (weight shift, resting a hind leg, head down grazing, tail swish at flies, ear movement, breathing, chewing), terrain (slopes). Rank everything. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings (draft)

Measured gaps, from the probes listed under Verification:
- Lean in turns is about 55% of the physical ideal (Locomotion.js:448 multiplies by 0.55). Brocklehurst, Weller & Pfau 2014 measured horses leaning to within about 1 degree of the ideal atan(v^2/(r g)) (search summary).
- There is no acceleration or deceleration pitch. Mean pitch moves by less than 1 degree between accelerating, steady and braking (Locomotion.js:445 has no acceleration term).
- A turn on the spot spins about the root origin (Locomotion.js:368-372), so the root does not move while the yaw changes.
- A halt from the gallop takes 3.8 s and 21.6 m. Halts from walk and trot take about 1.5 s.
- The duty factor at the top of canter and gallop is cut by the reach cap (Locomotion.js:299-307).

Proposals being written up (ranking pending): lean, acceleration pitch, stride-quantised speed changes, reach model, pastern at the gallop, GRF-driven trunk, turn on the forehand or haunches, halts, standing behaviour, circle asymmetry, walk nod numbers, muscle bulge, skinning, slopes, gallop slide.

## Changes

None, research only.

## Verification

`npm run test:motion` passes. `npm run gait-timing` has been run, and a scratch probe (outside the repo) measured halts, the turn on the spot, pitch under acceleration, lean in turns and head and withers range. The figures will be filled in at the next milestone.

## Open questions

(pending)
