# Reference clips: labels

Third-party footage collected as **motion reference only**. It is not part of
the horse engine or its assets, is not covered by the repository's GPL licence,
and is kept on this branch only; nothing here is merged into `main`. The
measurements taken from it are in `docs/VIDEO-REFERENCE.md` on `main`.

Times are seconds within each clip (cuts found with ffmpeg scene detection and
checked by eye). **Speed** says whether the motion plays in real time, judged
from the stride frequency against what a horse of that size can do: canter
strides at 1.0–1.15 per second can only be slow motion (about 2×), walk at
1.0 and trot at about 1.55 per second are real time. "—" means not measured.

## *Wild Horses of Australia* (documentary, YouTube `lgV1CB8Zhf4`)

25 fps, 3840×2160, AV1. File names start with the documentary time code.

| File | Shots | Gait, view, camera | Speed | Good for |
| --- | --- | --- | --- | --- |
| `wha-00m18s-montage-gallop-through-water-stallions-sparring.webm` | 0–1.4 horses gallop through shallow water; 1.4–2.8 black and bay stallions shoving on sand; 2.8–3.2 bays moving through bush | gallop 3/4 front, long lens; sparring close, rear 3/4 | — | splash, sparring behaviour |
| `wha-00m26s-dingo-aerial-herd-gallop-bay-gallop-tracking.webm` | 0–1.1 dingo (no horses); 1.1–2.8 aerial, herd galloping on red sand; 2.8–4.8 bay galloping | gallop, aerial; bay tracked from rear 3/4 | — | herd spacing, gallop from behind |
| `wha-00m57s-bay-gallop-side-tracking-desert.webm` | 0–0.8 two heads close (bay, chestnut); 0.9–5.0 bay galloping; 5.0–5.4 two horses standing by rocks | gallop, side-on, long-lens tracking from above, shadow visible | — | gallop silhouette, limb folding |
| `wha-02m25s-young-bay-canter-side-tracking-slowmo.webm` | 0–5.8 young bay brumby cantering across grassland; 5.8–6.2 aerial of a snowy river | canter, side-on, tracking | slow motion ≈2× (stride 25 frames) | **canter footfall timing (measured)**, head and back motion |
| `wha-03m40s-four-horses-walk-side-static.webm` | 0–5.1 grey, bays and palomino walking along a slope; 5.1–5.5 another shot | walk, side-on, static | — | walk in a group, coat colours |
| `wha-03m50s-herd-in-valley-dark-bay-walk-side-closeup.webm` | 0.3–4.9 herd grazing in a valley, one horse walking toward camera; 4.9–10.0 dark bay walking against the sky | walk; close side-on, tracking | real time (stride 25 frames = 1.0 Hz) | walk head nod, neck, belly, tail swish |
| `wha-11m49s-mare-foal-standing-then-canter-in-bush.webm` | 0–0.6 mare's belly close; 0.6–4.2 chestnut mare standing, foal behind; 4.2–12.6 mare and foal cantering through bush; 12.6–13.0 dingo | standing side-on; canter side-on, tracking | — | foal proportions and gait, standing posture |
| `wha-17m30s-herd-hillside-chestnut-toward-camera-trot-side.webm` | 0–2.0 herd on a wooded hillside; 2.1–5.0 chestnuts walking and trotting, 3/4; 5.0–8.3 chestnut with a blaze coming toward camera; 8.3–11.3 chestnut trotting against the sky; 11.3–11.8 palomino head close | trot side-on (last long shot) | real time (stride ≈16 frames = 1.56 Hz) | trot timing, front view |
| `wha-18m00s-herd-canter-along-ridge-side-tracking.webm` | 0–5.8 herd (grey, black, bays, chestnuts) cantering along a ridge; 5.8–6.3 blurred pass through trees | canter, side-on against the sky, tracking | — | herd canter, mane and tail in the wind |
| `wha-18m24s-herd-toward-camera-chestnuts-canter-side-dusk.webm` | 0–1.6 herd running toward camera through bush; 1.6–6.2 chestnuts cantering behind a fallen log at dusk; 6.2–6.9 legs close | toward camera; canter side-on | — | front view of a running herd |
| `wha-18m32s-hooves-closeup-herd-canter-side-slowmo.webm` | 0–1.2 chestnuts cantering at dusk; 1.3–4.9 legs and hooves striking the ground, close; 4.9–12.2 herd of bays cantering, close | canter side-on, tracking | slow motion ≈2× (22-frame stride) | hoof contact, fetlock sink, close canter |
| `wha-22m49s-aerial-bush-grey-canter-side-forest.webm` | 0–4.6 aerial over bush (no horses); 4.6–10.0 grey cantering through forest; 10.0–10.5 grey and bay toward camera | canter side-on, tracking | — | grey coat, canter |
| `wha-22m55s-grey-canter-toward-camera-foal-lying.webm` | 0–4.2 grey cantering toward camera, bay beside; 4.2–4.7 foal lying in grass | canter, front view | — | front-view canter, lying foal |
| `wha-23m57s-mare-foal-hillside-walk-trot-alert.webm` | 0–0.6 dark horse close; 0.6–8.7 mare and foal on a hillside, walking and trotting, mare stops alert with her head high; 8.7–9.2 mare and foal close | walk and trot, side and 3/4 | — | alert posture, foal following its dam |
| `wha-25m27s-grey-mare-foal-canter-toward-camera.webm` | 0–0.9 chestnuts running in forest; 0.9–9.4 grey mare and chestnut foal cantering and trotting through open forest | toward camera, panning | — | mare and foal together |
| `wha-45m36s-herd-gallop-through-snow-gums-rider.webm` | 0–8.3 herd galloping through snow and snow gums, partly hidden by branches; a rider at the end | gallop, side and 3/4 | — | snow spray, herd in winter |
| `wha-46m32s-herd-gallop-alpine-plain-wide-trap-yard.webm` | 0–10.5 herd galloping across an alpine plain; 10.5–11.0 brumby trap yard | gallop, wide, long lens | — | herd formation at a distance |
| `wha-50m48s-herd-trot-along-skyline-side.webm` | 0–3.8 herd trotting along a skyline, close; 3.8–4.2 dark horse galloping close | trot side-on against the sky | real time (stride ≈16 frames = 1.56 Hz) | trot timing, tail carriage |

## *Fast racehorse doing laps* (phone video, posted online)

Added by the owner in 14 parts, `fast-racehorse-doing-laps-<start>-<end>-segNN.webm`,
where start and end are the time codes in the original. 29.99 fps
(25681/856), 1080×1920 portrait, VP9 with Opus audio.

One bay ex-racehorse mare, "Ruby" (halter, white on the coronets), free in a
hilly grass paddock with a wire fence along the slope. Her owner films her
handheld from a pony, "Rusty", whose ears and pink saddle pad show in some
frames, so the camera moves. Burned-in captions tell the story; they are
quoted below to find the shots.

**Real footage.** The anatomy stays the same from frame to frame, the strides
are regular, and the shadows and the camera shake match. **Speed:** real time
throughout. The canter in seg05 takes about 15 frames a stride (2.0 Hz), and
the buck in it lasts 10 frames.

**Lead-in.** The parts were not cut on keyframes, so each file starts at the
keyframe before its nominal start and repeats the end of the part before.
Lead-in is the length of that repeat (file length minus nominal length). All
times are seconds from the start of the file, lead-in included. A shot can
start inside the lead-in, where the part before ends on it.

| File | Lead-in | Shots | Gait, view, camera | Speed | Good for |
| --- | --- | --- | --- | --- | --- |
| `fast-racehorse-doing-laps-00.00.00.000-00.00.01.316-seg01.webm` | 0.02 | 0–1.3 canters past close ("When you let your ex-race horse run free..") | canter, 3/4 side facing left, handheld | real time | — |
| `fast-racehorse-doing-laps-00.00.01.316-00.00.02.484-seg02.webm` | 1.33 | 1.33–2.2 canters toward camera; 2.2–2.5 far shot | canter, 3/4 front | real time | — |
| `fast-racehorse-doing-laps-00.00.02.484-00.00.11.066-seg03.webm` | 2.50 | 2.5–5.5 far, coming toward camera ("Before Ruby does her gallop.."); 6–8 canters past close ("She does a list of things first..."); 8–10.7 grazing, close | canter side-on facing right; grazing | real time | **grazing posture**, close canter |
| `fast-racehorse-doing-laps-00.00.11.066-00.00.15.128-seg04.webm` | 0.38 | 0–2 trots toward camera ("First she warms up"); 2–4.3 head close-up, standing and walking | trot 3/4 front; head close | real time | trot from the front, ears and head |
| `fast-racehorse-doing-laps-00.00.15.128-00.00.26.508-seg05.webm` | 0.15 | 0–2.5 canters along the fence; 3–7 "Her little bucks!": canter with **one buck at 4.27–4.60** (head drops, forelegs prop, hind legs kick back to about hip height, tail flags); 7–11 canters far off ("This helps her loosen up the body") | canter side-on facing right, panning | real time (canter ≈15 frames a stride) | **buck from the side (measured)**, canter |
| `fast-racehorse-doing-laps-00.00.26.508-00.00.33.090-seg06.webm` | 0.32 | 0–3 canters toward and past camera, close ("She also adds in some power work"); 4–6.5 canters near camera ("Which gets the blood pumping!") | canter side-on facing left, close | real time | close canter, mane and tail |
| `fast-racehorse-doing-laps-00.00.33.090-00.00.49.162-seg07.webm` | 0.38 | 0–2.5 gallops toward and past camera ("Then she does her full out sprint!"); 3–7 gallops alongside the moving camera, close ("...remind Rusty (my pony) the he is slow"); 8–12 canters away uphill ("By pulling ahead with incredible ease!"); 12–15.9 on the skyline ("Then comes her favourite parts..."); 15.9 trot shot starts | gallop side-on facing left, tracked from the pony; canter rear 3/4 | real time | **gallop side-on, tracked**, canter from behind |
| `fast-racehorse-doing-laps-00.00.49.162-00.00.59.523-seg08.webm` | 5.18 (repeats seg07 11.27–16.45) | 4.6–7.3 trots toward camera ("First she must show off..."); 7.5–7.7 shakes her head low; 7.7–9 high-stepping and turning, close; **9.4–10.0 half-rears**, seen from behind; 10.1–10.4 lands, head low; **10.6–11.0 leaps forward into canter, forelegs high**; 11–13 canters past close ("And remind people that she won"); 13.5–15 turns away | trot front; rear and leap from behind and 3/4; canter side-on facing left | real time | **half-rear, leap into canter, head shake** |
| `fast-racehorse-doing-laps-00.00.59.523-00.01.27.489-seg09.webm` | 0.30 | **0.3–0.6 leaping buck toward camera**: hind legs kicked back, forelegs reaching ("Then she has added in a new routine...!"); **1.6–1.9 flings her head up**; 2.0–3.3 high-action trot past close; 3.5–5.2 canters away, tail swishing, a small kick-out behind at 4.6–5.0; 5–9 away downhill ("I never see her do this before!"); 9–15 far ("Can you guess what she is doing?!", "She goes all the way down..."); 15–17 turns at the bottom; 17–24 back up toward camera ("Then comes back for a lap!"); 24–26 close approach and pass ("But not only does she do this..."); 26–27.4 uphill against the sky | buck 3/4 front; trot side-on facing left; canter rear view | real time | **buck from the front, head toss, kick-out from behind**, a whole lap |
| `fast-racehorse-doing-laps-00.01.27.489-00.01.31.054-seg10.webm` | 0.42 | 0–3.37 stands alert on the skyline, head high ("Once she shown how magnificent she is..."); 3.4–3.9 grazing | standing side-on facing right, against the sky | real time | **alert stance** |
| `fast-racehorse-doing-laps-00.01.31.054-00.02.12.468-seg11.webm` | 0.62 | 0–0.3 grazing; **0.3–1.0 spins out of grazing and canters at the camera** ("Mucks around a bit..."); 1.4–1.9 passes close, head high; 2.5–3.0 trots close; **3.0–4 canters away, tail flagged high**; 5–21 away and far ("She then goes all the way way back...", "Going even further than last time...", "Making sure she's got extra long room...", "And a little bit of down hill..."); 22–31 back along the fence ("To catch some extra acceleration", "To do it all over again!"); 31–37 toward camera ("While showing off to everyone"); 37 gallops past close; 38–41 uphill away ("Of how fast she is!") | spin 3/4 front; canter rear view; gallop toward and past | real time | **spin from grazing into canter, tail flagging**, gallop pass |
| `fast-racehorse-doing-laps-00.02.12.468-00.02.23.653-seg12.webm` | 0.51 | 0–3.5 canters downhill toward camera ("She then has a think..."); 4–4.5 flank close; 5–7.5 trots away ("To decide whether..."); 8–11 far, side-on ("She should eat...") | canter front view; trot rear view | real time | canter from the front, canter to trot |
| `fast-racehorse-doing-laps-00.02.23.653-00.02.33.345-seg13.webm` | 0.67 | 1–4 trots toward camera ("Or go for Another lap!!"); 4–5 stands alert; 6–7 canters past close; 8–9.9 away uphill, pink pad in the foreground | trot front; standing front; canter side-on facing right | real time | trot to a stop, alert |
| `fast-racehorse-doing-laps-00.02.33.345-00.02.42.861-seg14.webm` | 1.85 | 1.5–2.5 close ("Once she had her fill"); 3–4.5 walks past close; 5–8 grazing close ("She comes back to me"); 8.6–11.3 walks along a farm track ("And we wander on home!") | walk side-on facing right; grazing; walk rear 3/4 | real time | **walk and grazing, close** |

## Green-screen clips (stock, YouTube `UR_3cgjCnBA`)

29.97 fps, 1920×1070, H.264, about 5 s each. The horse runs in place against a
green backdrop.

| File | Content |
| --- | --- |
| `greenscreen-00m00s-bay-canter-in-place-synthetic.mkv` | bay, canter-like motion, 3/4 side |
| `greenscreen-00m05s-dark-heavy-horse-high-action-in-place-synthetic.mkv` | dark heavy horse, high knee action, 3/4 front |
| `greenscreen-00m10s-bay-canter-in-place-synthetic.mkv` | bay, canter-like motion, side |
| `greenscreen-00m15s-dark-bay-gallop-in-place-synthetic.mkv` | dark bay, gallop-like motion, 3/4 front |

**Not used for any measurement.** They look AI-generated: from one frame to
the next, legs merge, multiply and change length, hooves appear and vanish,
the body never travels, and the leg motion has no regular stride period
(pose self-similarity finds none). Their footfalls are not those of a real
horse.
