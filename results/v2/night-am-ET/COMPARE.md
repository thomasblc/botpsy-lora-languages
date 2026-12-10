# Night run: one Amharic adapter, no translator at inference

Shared held-out: 327 tool cases and 9 joke requests (no tool), the same MASSIVE ids as every other run. Semantic accuracy on the tool cases, 95% Wilson intervals; paired tests: exact two-sided McNemar on the discordant pairs, difference B minus A in points with an approximate 95% interval (paired Wald). Greedy decoding, thinking off, one training seed. The night adapter and its control use the compact prompt (tools written in the prompt text, about 350 tokens instead of 1,400; answer parsed by the SDK's own qwen35 parser); the earlier runs use the context prompt with native tools.

Gold: source = the Amharic MASSIVE values; en-US twin = the values of the English twin of the same id; either = correct under one of the two. The night adapter answers in Amharic and is scored on all three, so it can be set against the translate-first pipeline on the same gold.

## Amharic requests

| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |
|---|---|---|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | compact | source | 3.7% (12/327), 2.1 to 6.3 | 2.1% | 4% | 6.1% | 5/39 | 9/9 | 0.16 s |
| + night adapter | compact | source (am) | 44.6% (146/327), 39.4 to 50.1 | 36.1% | 74% | 0% | 20/39 | 9/9 | 0.17 s |
| + night adapter | compact | en-US twin | 6.4% (21/327), 4.2 to 9.6 | 6.4% | 74% | 0% | 20/39 | 9/9 | 0.17 s |
| + night adapter | compact | either | 44.6% (146/327), 39.4 to 50.1 | 36.1% | 74% | 0% | 20/39 | 9/9 | 0.17 s |
| BotPsy-0.8B (prompt-only control) | default | source | 2.4% (8/327), 1.2 to 4.8 | 1.5% | 2.4% | 83.5% | 5/39 | 9/9 | 0.64 s |
| BotPsy-0.8B (prompt-only control) | context | source | 3.7% (12/327), 2.1 to 6.3 | 3.4% | 4% | 81.7% | 9/39 | 9/9 | 0.63 s |
| + Amharic adapter (v2, 325 real rows) | context | source | 15.6% (51/327), 12.1 to 19.9 | 10.7% | 29.4% | 0% | 1/39 | 0/9 | 0.25 s |
| + English control adapter | context | source | 15.3% (50/327), 11.8 to 19.6 | 10.7% | 22% | 0% | 30/39 | 0/9 | 0.32 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | en-US twin | 43.7% (143/327), 38.5 to 49.1 | 30.9% | 86.5% | 0% | 28/39 | 0/9 | 0.27 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | source (am) | 35.2% (115/327), 30.2 to 40.5 | 8.9% | 86.5% | 0% | 28/39 | 0/9 | 0.27 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | either | 45.6% (149/327), 40.3 to 51 | 30.9% | 86.5% | 0% | 28/39 | 0/9 | 0.27 s |

Latency of the translate-first rows is end to end (translation plus tool call). web_search is scored on the tool name only. The English twins of the base model with the compact prompt are the Swahili night run's base-compact-en.json (the same configuration, not run twice).

## English twins

| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |
|---|---|---|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | compact | en | 30.6% (100/327), 25.8 to 35.8 | 19.9% | 57.2% | 11.6% | 0/39 | 8/9 | 0.13 s |
| + night adapter | compact | en | 80.1% (262/327), 75.5 to 84.1 | 74% | 96.6% | 0% | 35/39 | 0/9 | 0.14 s |
| BotPsy-0.8B (prompt-only control) | context | en | 49.2% (161/327), 43.9 to 54.6 | 37.9% | 58.1% | 28.4% | 16/39 | 7/9 | 0.20 s |
| + English control adapter | context | en | 86.9% (284/327), 82.8 to 90.1 | 78% | 96% | 0% | 35/39 | 0/9 | 0.23 s |
| + Amharic adapter (v2) | context | en | 53.2% (174/327), 47.8 to 58.6 | 44.6% | 69.4% | 0% | 5/39 | 0/9 | 0.22 s |

## Paired tests (semantic, tool cases)

| Comparison | A | B | Only A right | Only B right | Both | Neither | B minus A, points (approx. 95% CI) | p |
|---|---|---|---|---|---|---|---|---|
| night adapter vs prompt-only control, same compact prompt (the training effect) | baseCompact | night | 4 | 138 | 8 | 177 | +41 (35.4 to 46.6) | < 0.001 |
| night adapter vs Amharic adapter v2 (325 real rows, context prompt) | swAdapter | night | 19 | 114 | 32 | 162 | +29.1 (22.9 to 35.2) | < 0.001 |
| night adapter vs English control adapter on Amharic requests | enCtrl | night | 21 | 117 | 29 | 160 | +29.4 (23.1 to 35.6) | < 0.001 |
| night adapter (source gold) vs translate first + English control (en gold, the 43.7% headline) | pipe | night | 68 | 71 | 75 | 113 | +0.9 (-6.1 to 8) | 0.865 |
| night adapter vs translate first + English control, both on the source gold | pipeSrc | night | 56 | 87 | 59 | 125 | +9.5 (2.4 to 16.6) | 0.012 |
| night adapter vs translate first + English control, both on the en-US twin gold | pipe | nightEn | 128 | 6 | 15 | 178 | -37.3 (-42.9 to -31.7) | < 0.001 |
| night adapter vs translate first + English control, both on either gold | pipeEither | nightEither | 73 | 70 | 76 | 108 | -0.9 (-8.1 to 6.2) | 0.867 |
| training effect, without the 39 web_search cases | baseCompact | night | 2 | 121 | 5 | 160 | +41.3 (35.5 to 47.2) | < 0.001 |
| night adapter vs Amharic adapter v2, without web_search | swAdapter | night | 19 | 95 | 31 | 143 | +26.4 (19.8 to 33) | < 0.001 |
| night adapter vs English control adapter, without web_search | enCtrl | night | 9 | 115 | 11 | 153 | +36.8 (30.5 to 43.1) | < 0.001 |
| night adapter (source gold) vs translate first (en gold), without web_search | pipe | night | 54 | 65 | 61 | 108 | +3.8 (-3.6 to 11.2) | 0.359 |
| night adapter vs translate first, both on either gold, without web_search | pipeEither | nightEither | 59 | 64 | 62 | 103 | +1.7 (-5.8 to 9.3) | 0.719 |
| English twins: night adapter vs prompt-only control, compact prompt | enBaseCompact | enNight | 7 | 169 | 93 | 58 | +49.5 (43.7 to 55.4) | < 0.001 |
| English twins: night adapter vs English control adapter | enEnCtrl | enNight | 40 | 18 | 244 | 25 | -6.7 (-11.2 to -2.2) | 0.005 |
| English twins: night adapter vs Amharic adapter v2 | enSwAdapter | enNight | 23 | 111 | 151 | 42 | +26.9 (20.6 to 33.2) | < 0.001 |

## Per tool (semantic, Amharic requests)

| Tool | Control, compact | Night adapter | Amharic adapter v2 | English control adapter | Translate first + English control (en gold) | Same, either gold |
|---|---|---|---|---|---|---|
| create_event | 0/30 | 8/30 | 1/30 | 0/30 | 16/30 | 19/30 |
| find_recipe | 0/16 | 6/16 | 0/16 | 2/16 | 8/16 | 8/16 |
| get_news | 0/17 | 9/17 | 9/17 | 10/17 | 9/17 | 9/17 |
| get_route | 2/14 | 8/14 | 1/14 | 4/14 | 4/14 | 4/14 |
| get_time | 1/11 | 10/11 | 7/11 | 0/11 | 1/11 | 1/11 |
| get_weather | 2/47 | 25/47 | 14/47 | 1/47 | 22/47 | 22/47 |
| list_events | 1/37 | 7/37 | 0/37 | 2/37 | 17/37 | 17/37 |
| play_music | 0/34 | 8/34 | 4/34 | 0/34 | 9/34 | 9/34 |
| play_radio | 0/14 | 2/14 | 5/14 | 0/14 | 0/14 | 0/14 |
| read_email | 0/16 | 13/16 | 0/16 | 0/16 | 5/16 | 5/16 |
| send_email | 1/35 | 23/35 | 0/35 | 1/35 | 13/35 | 13/35 |
| set_alarm | 0/17 | 7/17 | 9/17 | 0/17 | 11/17 | 14/17 |
| web_search | 5/39 | 20/39 | 1/39 | 30/39 | 28/39 | 28/39 |

## Seen vs unseen in the night training rows (semantic, tool cases)

Template seen: the slot-masked Amharic request is the template of a Amharic training row (real or synthetic). Values seen: every scored value appears in those rows. Near duplicate: token Jaccard at least 0.8 or character similarity at least 0.9 to a Amharic training row (scripts/check-overlap-night.mjs).

| Model | Template seen | Template unseen | Values seen | Values unseen | Near duplicate | Not a near duplicate |
|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | 4.1% (2/49) | 3.6% (10/278) | 2.9% (4/139) | 2% (3/149) | 0% (0/11) | 3.8% (12/316) |
| + night adapter | 61.2% (30/49) | 41.7% (116/278) | 53.2% (74/139) | 34.9% (52/149) | 72.7% (8/11) | 43.7% (138/316) |
| + Amharic adapter (v2, 325 real rows) | 30.6% (15/49) | 12.9% (36/278) | 21.6% (30/139) | 13.4% (20/149) | 54.5% (6/11) | 14.2% (45/316) |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter (en gold) | 34.7% (17/49) | 45.3% (126/278) | 51.1% (71/139) | 29.5% (44/149) | 36.4% (4/11) | 44% (139/316) |

## Data

| Source | Rows in training (fit) | Notes |
|---|---|---|
| Amharic, real (MASSIVE am-ET train) | 1781 | all 1980 rows that pass the filters, minus 199 kept for validation loss |
| Amharic, synthetic (en-US train, translated by TranslatePsy-AfriSLM-0.8B) | 1484 | 1982 of 2828 translated rows survived the checks (70.1%); 511 new requests, 976 second renderings of a request whose human Amharic is also trained on |
| English, real (MASSIVE en-US train) | 827 | 20% of the mix |
| Amharic, no tool (joke requests, riddle reply) | 40 | English riddle by the experimenter, machine-translated |
| Total | 4132 | synthetic share 35.9%; validation 199 real Amharic rows; 3 rows over 608 tokens dropped before training (am-synthetic 3) |

Overlap check (scripts/check-overlap-night.mjs): passed. MASSIVE ids shared with held-out or dev: 0; held-out requests found in training rows: Amharic 0, English 0; dev requests 0. Near duplicates of a held-out request: Amharic 11 (am-synthetic 2, am-real 9), English 11.

## Training

| Training | Value |
|---|---|
| Rows | 4132 train (en-real 827, am-real 1781, am-synthetic 1484, am-no-tool 40), 199 validation |
| Prompt | compact (system prompt 358 tokens instead of 1402; median row 437.5 tokens instead of 1481.5) |
| Context length | 640 tokens (longest row at most 450), 5 steps of 128 tokens per row |
| Rows skipped as too long | 0 |
| Epochs, learning rate, LoRA rank, batch | 2 (cosine, 5% warmup), 0.0001, 16 (alpha 32), one optimizer step per row |
| Per-row loss | first 10 [2.1098,1.6018,0.9603,2.2084,3.2532,0.1978,0.4127,0.2263,0.6153,1.1254], median 0.0812, max 3.8869, median of the last 10 0.0285 |
| Epoch chosen on MASSIVE am-ET dev | 2 (epoch 1: 20/104, epoch 2: 51/104) |
| Training wall time | 439.9 min |
| Peak memory (process tree) | 2.97 GB, swap added 0 GB |
| Adapter | 24.4 MB, adapters/botpsy-am-night-2026-12-10-0656-ep2.gguf |

