# Gobble Dash — Tilly's Great Disguise

[![make.fun · turkey-run-game-01](https://make.fun/badge/turkey-run-game-01.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![rank](https://make.fun/badge/turkey-run-game-01/endog-ai/turkey-run-game-01/rank.svg)](https://make.fun/bounty/turkey-run-game-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![reward](https://make.fun/badge/turkey-run-game-01/endog-ai/turkey-run-game-01/reward.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)

A Thanksgiving sunset turkey escape runner for make.fun turkey-run-game-01.
Tilly the turkey flees Farmer Bram across an autumn farm on Thanksgiving
morning, 1,500 m to the forest gate — but this time she can grab disguises.

## How it plays

- Run: Space / Up / click to jump, Down to duck, F to fly (costs 1 golden
  feather), P pause, M sound, R restart. Best score is saved.
- Jump fences, hay bales, pumpkins and the hot oven; duck under the
  swinging carving knives; collect corn (+50) and golden feathers (+150).
- Disguises: pick up a pumpkin, scarecrow or chef-hat disguise and the
  farmer stops chasing — his suspicion meter drains while he walks calmly,
  wondering. Stumble while disguised and the disguise falls off.
- Near-miss bonus: clear an obstacle by a whisker and get HAMPIR! +100,
  with a combo multiplier that grows with each close call.
- The chase heats up: at 1,000 m the farmer brings his dog; at 1,300 m a
  tractor joins the chase. At 700 m a 10-second FEAST RUSH rains food.
- Power-ups: hot sauce (speed + brief invincibility) and the gravy boat
  (a shield that absorbs one hit).
- Humor: the farmer can trip over a pumpkin ("OOF!") and Tilly taunts him
  with a "gobble gobble!" bubble. Music speeds up as the farmer closes in.

## Why it is different from a plain runner

The disguise system turns the chase into a choice: grab a costume and buy
calm, or sprint and risk the farmer's suspicion spiking. The near-miss
combo rewards daring jumps instead of safe ones, the dog and tractor change
the chase in stages, and the FEAST RUSH breaks the rhythm with a 10-second
food grab. Sunset art — orange-purple sky, long shadows, falling leaves,
a barn with warm windows and string lights — makes every screenshot read
as Thanksgiving at a glance.

## Files

- game/index.html — the page (1280x720 canvas)
- game/style.css — page frame
- game/game.js — the whole game: physics, farmer AI, disguises, feast
  rush, particles, sunset art, WebAudio synth music and effects
- main.ts — hands the entry in (copies game/ and screenshots/ to /output,
  writes /output/dossier.json with the vendored make.fun library)
- vendor/makefun-game.ts — the kit's library, unchanged
- screenshots/ — 1-title, 2-play, 3-disguise, 4-escaped

## Play

Serve game/ with any static server and open index.html, or open it
directly from disk. No network requests, no libraries, no build step.
