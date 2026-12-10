# Night run: one Swahili adapter, no translator at inference

Shared held-out: 327 tool cases and 9 joke requests (no tool), the same MASSIVE ids as every other run. Semantic accuracy on the tool cases, 95% Wilson intervals; paired tests: exact two-sided McNemar on the discordant pairs, difference B minus A in points with an approximate 95% interval (paired Wald). Greedy decoding, thinking off, one training seed. The night adapter and its control use the compact prompt (tools written in the prompt text, about 350 tokens instead of 1,400; answer parsed by the SDK's own qwen35 parser); the earlier runs use the context prompt with native tools.

Gold: source = the Swahili MASSIVE values; en-US twin = the values of the English twin of the same id; either = correct under one of the two. The night adapter answers in Swahili and is scored on all three, so it can be set against the translate-first pipeline on the same gold.

## Swahili requests

| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |
|---|---|---|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | compact | source | 8.9% (29/327), 6.2 to 12.4 | 8% | 10.7% | 8.9% | 13/39 | 7/9 | 0.13 s |
| + night adapter | compact | source (sw) | 61.8% (202/327), 56.4 to 66.9 | 54.4% | 82% | 0% | 31/39 | 8/9 | 0.14 s |
| + night adapter | compact | en-US twin | 19% (62/327), 15.1 to 23.6 | 17.4% | 82% | 0% | 31/39 | 8/9 | 0.14 s |
| + night adapter | compact | either | 62.1% (203/327), 56.7 to 67.2 | 54.7% | 82% | 0% | 31/39 | 8/9 | 0.14 s |
| BotPsy-0.8B (prompt-only control) | context | source | 7.3% (24/327), 5 to 10.7 | 5.8% | 12.5% | 57.5% | 2/39 | 9/9 | 0.43 s |
| + Swahili adapter (v2, 325 real rows) | context | source | 30.3% (99/327), 25.5 to 35.5 | 25.1% | 47.4% | 0% | 2/39 | 0/9 | 0.23 s |
| + English control adapter | context | source | 21.7% (71/327), 17.6 to 26.5 | 17.4% | 35.8% | 0% | 24/39 | 0/9 | 0.25 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | en-US twin | 50.8% (166/327), 45.4 to 56.1 | 41% | 90.8% | 0% | 31/39 | 0/9 | 0.27 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | source (sw) | 54.4% (178/327), 49 to 59.7 | 24.5% | 90.8% | 0% | 31/39 | 0/9 | 0.27 s |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter | context | either | 60.6% (198/327), 55.2 to 65.7 | 47.7% | 90.8% | 0% | 31/39 | 0/9 | 0.27 s |

Latency of the translate-first rows is end to end (translation plus tool call). web_search is scored on the tool name only.

## English twins

| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |
|---|---|---|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | compact | en | 30.6% (100/327), 25.8 to 35.8 | 19.9% | 57.2% | 11.6% | 0/39 | 8/9 | 0.13 s |
| + night adapter | compact | en | 83.5% (273/327), 79.1 to 87.1 | 77.7% | 96.9% | 0% | 35/39 | 0/9 | 0.14 s |
| BotPsy-0.8B (prompt-only control) | context | en | 49.2% (161/327), 43.9 to 54.6 | 37.9% | 58.1% | 28.4% | 16/39 | 7/9 | 0.20 s |
| + English control adapter | context | en | 86.9% (284/327), 82.8 to 90.1 | 78% | 96% | 0% | 35/39 | 0/9 | 0.23 s |
| + Swahili adapter (v2) | context | en | 52.9% (173/327), 47.5 to 58.3 | 40.7% | 68.8% | 0% | 0/39 | 0/9 | 0.23 s |

## Paired tests (semantic, tool cases)

| Comparison | A | B | Only A right | Only B right | Both | Neither | B minus A, points (approx. 95% CI) | p |
|---|---|---|---|---|---|---|---|---|
| night adapter vs prompt-only control, same compact prompt (the training effect) | baseCompact | night | 3 | 176 | 26 | 122 | +52.9 (47.3 to 58.5) | < 0.001 |
| night adapter vs Swahili adapter v2 (325 real rows, context prompt) | swAdapter | night | 17 | 120 | 82 | 108 | +31.5 (25.4 to 37.6) | < 0.001 |
| night adapter vs English control adapter on Swahili requests | enCtrl | night | 13 | 144 | 58 | 112 | +40.1 (33.9 to 46.2) | < 0.001 |
| night adapter (source gold) vs translate first + English control (en gold, the 50.8% headline) | pipe | night | 45 | 81 | 121 | 80 | +11 (4.4 to 17.6) | 0.002 |
| night adapter vs translate first + English control, both on the source gold | pipeSrc | night | 44 | 68 | 134 | 81 | +7.3 (1 to 13.6) | 0.029 |
| night adapter vs translate first + English control, both on the en-US twin gold | pipe | nightEn | 112 | 8 | 54 | 153 | -31.8 (-37.4 to -26.2) | < 0.001 |
| night adapter vs translate first + English control, both on either gold | pipeEither | nightEither | 54 | 59 | 144 | 70 | +1.5 (-4.8 to 7.9) | 0.707 |
| training effect, without the 39 web_search cases | baseCompact | night | 1 | 156 | 15 | 116 | +53.8 (48 to 59.7) | < 0.001 |
| night adapter vs Swahili adapter v2, without web_search | swAdapter | night | 15 | 89 | 82 | 102 | +25.7 (19.4 to 32) | < 0.001 |
| night adapter vs English control adapter, without web_search | enCtrl | night | 8 | 132 | 39 | 109 | +43.1 (36.7 to 49.4) | < 0.001 |
| night adapter (source gold) vs translate first (en gold), without web_search | pipe | night | 38 | 74 | 97 | 79 | +12.5 (5.4 to 19.6) | < 0.001 |
| night adapter vs translate first, both on either gold, without web_search | pipeEither | nightEither | 47 | 52 | 120 | 69 | +1.7 (-5 to 8.5) | 0.688 |
| English twins: night adapter vs prompt-only control, compact prompt | enBaseCompact | enNight | 8 | 181 | 92 | 46 | +52.9 (47 to 58.8) | < 0.001 |
| English twins: night adapter vs English control adapter | enEnCtrl | enNight | 31 | 20 | 253 | 23 | -3.4 (-7.6 to 0.9) | 0.161 |
| English twins: night adapter vs Swahili adapter v2 | enSwAdapter | enNight | 13 | 113 | 160 | 41 | +30.6 (24.7 to 36.4) | < 0.001 |

## Per tool (semantic, Swahili requests)

| Tool | Control, compact | Night adapter | Swahili adapter v2 | English control adapter | Translate first + English control (en gold) | Same, either gold |
|---|---|---|---|---|---|---|
| create_event | 0/30 | 10/30 | 3/30 | 0/30 | 15/30 | 15/30 |
| find_recipe | 3/16 | 10/16 | 9/16 | 10/16 | 8/16 | 10/16 |
| get_news | 3/17 | 13/17 | 12/17 | 8/17 | 12/17 | 12/17 |
| get_route | 1/14 | 3/14 | 1/14 | 0/14 | 6/14 | 8/14 |
| get_time | 8/11 | 9/11 | 6/11 | 4/11 | 5/11 | 8/11 |
| get_weather | 1/47 | 33/47 | 19/47 | 8/47 | 36/47 | 40/47 |
| list_events | 0/37 | 16/37 | 2/37 | 4/37 | 21/37 | 22/37 |
| play_music | 0/34 | 20/34 | 9/34 | 7/34 | 9/34 | 12/34 |
| play_radio | 0/14 | 7/14 | 4/14 | 4/14 | 2/14 | 4/14 |
| read_email | 0/16 | 13/16 | 11/16 | 0/16 | 6/16 | 11/16 |
| send_email | 0/35 | 26/35 | 15/35 | 2/35 | 13/35 | 22/35 |
| set_alarm | 0/17 | 11/17 | 6/17 | 0/17 | 2/17 | 3/17 |
| web_search | 13/39 | 31/39 | 2/39 | 24/39 | 31/39 | 31/39 |

## Seen vs unseen in the night training rows (semantic, tool cases)

Template seen: the slot-masked Swahili request is the template of a Swahili training row (real or synthetic). Values seen: every scored value appears in those rows. Near duplicate: token Jaccard at least 0.8 or character similarity at least 0.9 to a Swahili training row (scripts/check-overlap-night.mjs).

| Model | Template seen | Template unseen | Values seen | Values unseen | Near duplicate | Not a near duplicate |
|---|---|---|---|---|---|---|
| BotPsy-0.8B (prompt-only control) | 6.7% (4/60) | 9.4% (25/267) | 6.4% (11/171) | 4.3% (5/117) | 14.3% (5/35) | 8.2% (24/292) |
| + night adapter | 71.7% (43/60) | 59.6% (159/267) | 71.3% (122/171) | 41.9% (49/117) | 94.3% (33/35) | 57.9% (169/292) |
| + Swahili adapter (v2, 325 real rows) | 30% (18/60) | 30.3% (81/267) | 36.8% (63/171) | 29.1% (34/117) | 51.4% (18/35) | 27.7% (81/292) |
| TranslatePsy-AfriSLM-0.8B, then + English control adapter (en gold) | 45% (27/60) | 52.1% (139/267) | 52% (89/171) | 39.3% (46/117) | 51.4% (18/35) | 50.7% (148/292) |

## Data

| Source | Rows in training (fit) | Notes |
|---|---|---|
| Swahili, real (MASSIVE sw-KE train) | 1714 | all 1907 rows that pass the filters, minus 191 kept for validation loss |
| Swahili, synthetic (en-US train, translated by TranslatePsy-AfriSLM-0.8B) | 1508 | 1891 of 2828 translated rows survived the checks (66.9%); 571 new requests, 940 second renderings of a request whose human Swahili is also trained on |
| English, real (MASSIVE en-US train) | 817 | 20% of the mix |
| Swahili, no tool (joke requests, riddle reply) | 40 | reply written by the experimenter |
| Total | 4079 | synthetic share 37%; validation 191 real Swahili rows; 5 rows over 480 tokens dropped before training (sw-real 2, sw-synthetic 3) |

Overlap check (scripts/check-overlap-night.mjs): passed. MASSIVE ids shared with held-out or dev: 0; held-out requests found in training rows: Swahili 0, English 0; dev requests 0. Near duplicates of a held-out request: Swahili 35 (sw-real 32, sw-synthetic 3), English 12.

## Training

| Training | Value |
|---|---|
| Rows | 4079 train (sw-real 1714, sw-synthetic 1508, en-real 817, sw-no-tool 40), 191 validation |
| Prompt | compact (system prompt 358 tokens instead of 1402; median row 417 tokens instead of 1461) |
| Context length | 512 tokens (longest row at most 474), 4 steps of 128 tokens per row |
| Rows skipped as too long | 0 |
| Epochs, learning rate, LoRA rank, batch | 2 (cosine, 5% warmup), 0.0001, 16 (alpha 32), one optimizer step per row |
| Per-row loss | first 10 [1.3052,1.4159,2.4488,2.1104,1.7351,1.3755,0.9814,2.7846,1.288,1.6455], median 0.0615, max 11.1528, median of the last 10 0.0266 |
| Epoch chosen on MASSIVE sw-KE dev | 2 (epoch 1: 45/104, epoch 2: 58/104) |
| Training wall time | 365.8 min |
| Peak memory (process tree) | 2.86 GB, swap added 0.39 GB |
| Adapter | 24.4 MB, adapters/botpsy-sw-night-2026-12-09-1220-ep2.gguf |

