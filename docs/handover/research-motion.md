# Research: motion

Status: IN PROGRESS (skeleton written; reading code and docs).

## Assignment

Research how the horse's MOTION could be improved. (1) For each item in "Known gaps" and the unchecked items of the "Realism checklist" in docs/MOTION-NOTES.md, find published data or techniques that would close it (equine biomechanics: Clayton, Back, Barrey, Hildebrand, Witte, Starke/Weller etc.; game/film procedural quadruped animation), and propose a concrete approach that fits the existing code (file:line where it lands), with impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk, and how to verify it with the repo's own tools (`npm run test:motion`, `npm run gait-timing`, captures). (2) Survey wider approaches — motion matching, Mode-Adaptive Neural Networks for quadrupeds (Zhang et al. 2018), DeepPhase / periodic autoencoders (Starke 2022), physics-based or RL quadruped controllers, procedural animation talks — and judge honestly whether any fits a browser project with no mocap data and a GPL licence (datasets and their licences matter), or whether the procedural approach should stay and be refined. (3) Look for motion missing entirely: e.g. transitions (walk→trot→canter timing), turning (body lean, bend through the spine, lead changes), stopping/sliding stop, standing behaviour (weight shift, resting a hind leg, head down grazing, tail swish at flies, ear movement, breathing, chewing), terrain (slopes). Rank everything. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings

(pending)

## Changes

None, research only.

## Verification

(pending)

## Open questions

(pending)
