# Follow-up experiments: English control adapter and translate first

Shared held-out: 327 tool cases and 9 joke requests (no tool), the same MASSIVE ids in every language. Semantic accuracy on the tool cases, 95% Wilson intervals. Paired tests: exact two-sided McNemar on the discordant pairs; the difference is B minus A in points, with an approximate 95% interval (paired Wald). Context prompt, thinking off, greedy decoding everywhere.

## English control adapter

Same recipe as the language adapters, trained on 325 en-US MASSIVE train rows (28 per tool before the 90/10 split), epoch chosen on en-US dev.

| Requests in | Model | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | Joke requests, no tool | Median latency |
|---|---|---|---|---|---|---|---|
| Swahili | BotPsy-0.8B (prompt-only control) | 7.3% (24/327), 5 to 10.7 | 5.8% | 12.5% | 57.5% | 9/9 | 0.43 s |
| Swahili | + English control LoRA | 21.7% (71/327), 17.6 to 26.5 | 17.4% | 35.8% | 0% | 0/9 | 0.25 s |
| Swahili | + LoRA in the request language | 30.3% (99/327), 25.5 to 35.5 | 25.1% | 47.4% | 0% | 0/9 | 0.23 s |
| Amharic | BotPsy-0.8B (prompt-only control) | 3.7% (12/327), 2.1 to 6.3 | 3.4% | 4% | 81.7% | 9/9 | 0.63 s |
| Amharic | + English control LoRA | 15.3% (50/327), 11.8 to 19.6 | 10.7% | 22% | 0% | 0/9 | 0.32 s |
| Amharic | + LoRA in the request language | 15.6% (51/327), 12.1 to 19.9 | 10.7% | 29.4% | 0% | 0/9 | 0.25 s |
| Spanish | BotPsy-0.8B (prompt-only control) | 40.4% (132/327), 35.2 to 45.8 | 30.6% | 49.8% | 28.4% | 7/9 | 0.21 s |
| Spanish | + English control LoRA | 71.3% (233/327), 66.1 to 75.9 | 58.4% | 87.8% | 0% | 0/9 | 0.23 s |
| Spanish | + LoRA in the request language | 78.3% (256/327), 73.5 to 82.4 | 68.2% | 90.2% | 0% | 0/9 | 0.23 s |
| English | BotPsy-0.8B, default prompt | 41.6% (136/327), 36.4 to 47 | 30% | 49.5% | 35.2% | 9/9 | 0.21 s |
| English | BotPsy-0.8B (prompt-only control) | 49.2% (161/327), 43.9 to 54.6 | 37.9% | 58.1% | 28.4% | 7/9 | 0.20 s |
| English | + English control LoRA | 86.9% (284/327), 82.8 to 90.1 | 78% | 96% | 0% | 0/9 | 0.23 s |
| English | + Swahili LoRA | 52.9% (173/327), 47.5 to 58.3 | 40.7% | 68.8% | 0% | 0/9 | 0.23 s |
| English | + Amharic LoRA | 53.2% (174/327), 47.8 to 58.6 | 44.6% | 69.4% | 0% | 0/9 | 0.22 s |
| English | + Spanish LoRA | 82.9% (271/327), 78.4 to 86.6 | 73.1% | 92.4% | 0% | 0/9 | 0.23 s |

web_search requests answered with web_search (of 39; web_search is scored on the tool name only): Swahili: prompt-only control 2, English control adapter 24, Swahili adapter 2; Amharic: prompt-only control 9, English control adapter 30, Amharic adapter 1; Spanish: prompt-only control 21, English control adapter 29, Spanish adapter 28.

## Translate first

Each request is translated to English once (TranslatePsy-AfriSLM through the SDK translate(), model card prompt, greedy; Bergamot es-en, beam 1), then BotPsy answers the English text. One model in memory at a time. Gold: en = the en-US twin of the same MASSIVE id (headline, the pipeline answers in English); source = the request language's own MASSIVE values; either = correct under one of the two (translators of MASSIVE localised names and places, so a Kenyan name in the Swahili request has a US name in the en-US twin).

| Requests in | Translator | BotPsy | Semantic, en gold (95% CI) | Source gold | Either gold | Right tool | Clarifying question | Joke requests, no tool | Median translation | Median end to end | Peak memory, translator / BotPsy |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Swahili | TranslatePsy-AfriSLM-0.8B Q8_0 | base | 23.2% (76/327), 19 to 28.1 | 27.5% | 30.3% | 49.2% | 37.6% | 6/9 | 39 ms | 0.27 s | 1.64 / 1.38 GB |
| Swahili | TranslatePsy-AfriSLM-0.8B Q8_0 | + English control LoRA | 50.8% (166/327), 45.4 to 56.1 | 54.4% | 60.6% | 90.8% | 0% | 0/9 | 39 ms | 0.27 s | 1.64 / 1.38 GB |
| Swahili | TranslatePsy-AfriSLM-2B Q8_0 | base | 23.5% (77/327), 19.3 to 28.4 | 28.7% | 31.5% | 49.2% | 38.2% | 6/9 | 72 ms | 0.30 s | 2.99 / 1.38 GB |
| Swahili | TranslatePsy-AfriSLM-2B Q8_0 | + English control LoRA | 52% (170/327), 46.6 to 57.3 | 57.8% | 63.9% | 92% | 0% | 0/9 | 72 ms | 0.30 s | 2.99 / 1.38 GB |
| Swahili | none | + LoRA in the request language (source gold) | 30.3% (99/327), 25.5 to 35.5 | - | - | 47.4% | 0% | 0/9 | - | 0.23 s | - / 1.38 GB |
| Amharic | TranslatePsy-AfriSLM-0.8B Q8_0 | base | 18.7% (61/327), 14.8 to 23.2 | 14.4% | 19% | 37.3% | 47.4% | 7/9 | 40 ms | 0.29 s | 1.64 / 1.38 GB |
| Amharic | TranslatePsy-AfriSLM-0.8B Q8_0 | + English control LoRA | 43.7% (143/327), 38.5 to 49.1 | 35.2% | 45.6% | 86.5% | 0% | 0/9 | 40 ms | 0.27 s | 1.64 / 1.38 GB |
| Amharic | TranslatePsy-AfriSLM-2B Q8_0 | base | 20.8% (68/327), 16.7 to 25.5 | 16.8% | 21.4% | 44.6% | 43.7% | 9/9 | 74 ms | 0.31 s | 3.01 / 1.38 GB |
| Amharic | TranslatePsy-AfriSLM-2B Q8_0 | + English control LoRA | 44% (144/327), 38.8 to 49.5 | 35.8% | 46.5% | 88.1% | 0% | 0/9 | 74 ms | 0.31 s | 3.01 / 1.38 GB |
| Amharic | none | + LoRA in the request language (source gold) | 15.6% (51/327), 12.1 to 19.9 | - | - | 29.4% | 0% | 0/9 | - | 0.25 s | - / 1.38 GB |
| Spanish | Bergamot es-en | base | 25.1% (82/327), 20.7 to 30 | 30.6% | 34.3% | 45.6% | 37.9% | 8/9 | 14 ms | 0.23 s | 0.8 / 1.38 GB |
| Spanish | Bergamot es-en | + English control LoRA | 54.4% (178/327), 49 to 59.7 | 60.6% | 67.9% | 89.6% | 0% | 0/9 | 14 ms | 0.24 s | 0.8 / 1.38 GB |
| Spanish | none | + LoRA in the request language (source gold) | 78.3% (256/327), 73.5 to 82.4 | - | - | 90.2% | 0% | 0/9 | - | 0.23 s | - / 1.41 GB |

## Paired tests (semantic, tool cases)

| Comparison | A | B | Only A right | Only B right | Both | Neither | B minus A, points (approx. 95% CI) | p |
|---|---|---|---|---|---|---|---|---|
| sw-KE: Swahili adapter vs English control adapter (the language effect) | adapter-en-ctrl | adapter-off | 38 | 66 | 33 | 190 | +8.6 (2.5 to 14.6) | 0.008 |
| sw-KE: English control adapter vs prompt-only control (the MASSIVE-conventions effect) | base-ctx | adapter-en-ctrl | 6 | 53 | 18 | 250 | +14.4 (10 to 18.7) | < 0.001 |
| sw-KE: Swahili adapter vs prompt-only control (the whole training effect, as reported before) | base-ctx | adapter-off | 5 | 80 | 19 | 223 | +22.9 (18 to 27.9) | < 0.001 |
| sw-KE: Swahili adapter vs English control adapter, without the web_search cases (288 tool cases) | adapter-en-ctrl | adapter-off | 16 | 66 | 31 | 175 | +17.4 (11.5 to 23.2) | < 0.001 |
| sw-KE: English control adapter vs prompt-only control, without the web_search cases (288 tool cases) | base-ctx | adapter-en-ctrl | 5 | 30 | 17 | 236 | +8.7 (4.8 to 12.6) | < 0.001 |
| am-ET: Amharic adapter vs English control adapter (the language effect) | adapter-en-ctrl | adapter-off | 43 | 44 | 7 | 233 | +0.3 (-5.3 to 5.9) | 1.000 |
| am-ET: English control adapter vs prompt-only control (the MASSIVE-conventions effect) | base-ctx | adapter-en-ctrl | 5 | 43 | 7 | 272 | +11.6 (7.7 to 15.6) | < 0.001 |
| am-ET: Amharic adapter vs prompt-only control (the whole training effect, as reported before) | base-ctx | adapter-off | 11 | 50 | 1 | 265 | +11.9 (7.4 to 16.4) | < 0.001 |
| am-ET: Amharic adapter vs English control adapter, without the web_search cases (288 tool cases) | adapter-en-ctrl | adapter-off | 14 | 44 | 6 | 224 | +10.4 (5.4 to 15.5) | < 0.001 |
| am-ET: English control adapter vs prompt-only control, without the web_search cases (288 tool cases) | base-ctx | adapter-en-ctrl | 3 | 20 | 0 | 265 | +5.9 (2.7 to 9.1) | < 0.001 |
| es-ES: Spanish adapter vs English control adapter (the language effect) | adapter-en-ctrl | adapter-off | 22 | 45 | 211 | 49 | +7 (2.2 to 11.9) | 0.007 |
| es-ES: English control adapter vs prompt-only control (the MASSIVE-conventions effect) | base-ctx | adapter-en-ctrl | 10 | 111 | 122 | 84 | +30.9 (25.2 to 36.6) | < 0.001 |
| es-ES: Spanish adapter vs prompt-only control (the whole training effect, as reported before) | base-ctx | adapter-off | 10 | 134 | 122 | 61 | +37.9 (32 to 43.8) | < 0.001 |
| es-ES: Spanish adapter vs English control adapter, without the web_search cases (288 tool cases) | adapter-en-ctrl | adapter-off | 16 | 40 | 188 | 44 | +8.3 (3.3 to 13.3) | 0.002 |
| es-ES: English control adapter vs prompt-only control, without the web_search cases (288 tool cases) | base-ctx | adapter-en-ctrl | 7 | 100 | 104 | 77 | +32.3 (26.3 to 38.3) | < 0.001 |
| en-US: English control adapter vs prompt-only control | base-ctx | adapter-en-ctrl | 2 | 125 | 159 | 41 | +37.6 (32.2 to 43) | < 0.001 |
| en-US twins: Swahili adapter vs English control adapter | adapter-en-ctrl | sw-KE adapter-off-en | 117 | 6 | 167 | 37 | -33.9 (-39.5 to -28.4) | < 0.001 |
| en-US twins: Amharic adapter vs English control adapter | adapter-en-ctrl | am-ET adapter-off-en | 117 | 7 | 167 | 36 | -33.6 (-39.2 to -28) | < 0.001 |
| en-US twins: Spanish adapter vs English control adapter | adapter-en-ctrl | es-ES adapter-off-en | 25 | 12 | 259 | 31 | -4 (-7.6 to -0.4) | 0.047 |
| sw-KE: Swahili adapter vs translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, en gold) | translate-afrislm-0.8b-q8-base-ctx | adapter-off | 45 | 68 | 31 | 183 | +7 (0.7 to 13.4) | 0.038 |
| sw-KE: Swahili adapter vs translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, either gold) | translate-afrislm-0.8b-q8-base-ctx (either gold) | adapter-off | 55 | 55 | 44 | 173 | 0 (-6.3 to 6.3) | 1.000 |
| sw-KE: translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, en gold) vs prompt-only control | base-ctx | translate-afrislm-0.8b-q8-base-ctx | 10 | 62 | 14 | 241 | +15.9 (11.1 to 20.7) | < 0.001 |
| sw-KE: Swahili adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-0.8B Q8_0, en gold) | translate-afrislm-0.8b-q8-adapter-en-ctrl | adapter-off | 112 | 45 | 54 | 116 | -20.5 (-27.7 to -13.3) | < 0.001 |
| sw-KE: Swahili adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-0.8B Q8_0, en gold), without the web_search cases | translate-afrislm-0.8b-q8-adapter-en-ctrl | adapter-off | 82 | 44 | 53 | 109 | -13.2 (-20.7 to -5.7) | < 0.001 |
| sw-KE: English control adapter vs base BotPsy, both on TranslatePsy-AfriSLM-0.8B Q8_0 translations (en gold) | translate-afrislm-0.8b-q8-base-ctx | translate-afrislm-0.8b-q8-adapter-en-ctrl | 5 | 95 | 71 | 156 | +27.5 (22.3 to 32.7) | < 0.001 |
| sw-KE: Swahili adapter vs translate first (TranslatePsy-AfriSLM-2B Q8_0, base BotPsy, en gold) | translate-afrislm-2b-q8-base-ctx | adapter-off | 44 | 66 | 33 | 184 | +6.7 (0.5 to 13) | 0.045 |
| sw-KE: Swahili adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-2B Q8_0, en gold) | translate-afrislm-2b-q8-adapter-en-ctrl | adapter-off | 118 | 47 | 52 | 110 | -21.7 (-29 to -14.4) | < 0.001 |
| am-ET: Amharic adapter vs translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, en gold) | translate-afrislm-0.8b-q8-base-ctx | adapter-off | 49 | 39 | 12 | 227 | -3.1 (-8.7 to 2.6) | 0.337 |
| am-ET: Amharic adapter vs translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, either gold) | translate-afrislm-0.8b-q8-base-ctx (either gold) | adapter-off | 50 | 39 | 12 | 226 | -3.4 (-9 to 2.3) | 0.289 |
| am-ET: translate first (TranslatePsy-AfriSLM-0.8B Q8_0, base BotPsy, en gold) vs prompt-only control | base-ctx | translate-afrislm-0.8b-q8-base-ctx | 7 | 56 | 5 | 259 | +15 (10.5 to 19.5) | < 0.001 |
| am-ET: Amharic adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-0.8B Q8_0, en gold) | translate-afrislm-0.8b-q8-adapter-en-ctrl | adapter-off | 116 | 24 | 27 | 160 | -28.1 (-34.5 to -21.7) | < 0.001 |
| am-ET: Amharic adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-0.8B Q8_0, en gold), without the web_search cases | translate-afrislm-0.8b-q8-adapter-en-ctrl | adapter-off | 89 | 24 | 26 | 149 | -22.6 (-29.3 to -15.8) | < 0.001 |
| am-ET: English control adapter vs base BotPsy, both on TranslatePsy-AfriSLM-0.8B Q8_0 translations (en gold) | translate-afrislm-0.8b-q8-base-ctx | translate-afrislm-0.8b-q8-adapter-en-ctrl | 4 | 86 | 57 | 180 | +25.1 (20.1 to 30.1) | < 0.001 |
| am-ET: Amharic adapter vs translate first (TranslatePsy-AfriSLM-2B Q8_0, base BotPsy, en gold) | translate-afrislm-2b-q8-base-ctx | adapter-off | 55 | 38 | 13 | 221 | -5.2 (-11 to 0.6) | 0.097 |
| am-ET: Amharic adapter vs translate first + English control adapter (TranslatePsy-AfriSLM-2B Q8_0, en gold) | translate-afrislm-2b-q8-adapter-en-ctrl | adapter-off | 117 | 24 | 27 | 159 | -28.4 (-34.9 to -22) | < 0.001 |
| es-ES: Spanish adapter vs translate first (Bergamot es-en, base BotPsy, en gold) | translate-bergamot-base-ctx | adapter-off | 11 | 185 | 71 | 60 | +53.2 (47.1 to 59.3) | < 0.001 |
| es-ES: Spanish adapter vs translate first (Bergamot es-en, base BotPsy, either gold) | translate-bergamot-base-ctx (either gold) | adapter-off | 11 | 155 | 101 | 60 | +44 (38 to 50.1) | < 0.001 |
| es-ES: translate first (Bergamot es-en, base BotPsy, en gold) vs prompt-only control | base-ctx | translate-bergamot-base-ctx | 74 | 24 | 58 | 171 | -15.3 (-21 to -9.6) | < 0.001 |
| es-ES: Spanish adapter vs translate first + English control adapter (Bergamot es-en, en gold) | translate-bergamot-adapter-en-ctrl | adapter-off | 26 | 104 | 152 | 45 | +23.9 (17.5 to 30.2) | < 0.001 |
| es-ES: Spanish adapter vs translate first + English control adapter (Bergamot es-en, en gold), without the web_search cases | translate-bergamot-adapter-en-ctrl | adapter-off | 19 | 100 | 128 | 41 | +28.1 (21.4 to 34.8) | < 0.001 |
| es-ES: English control adapter vs base BotPsy, both on Bergamot es-en translations (en gold) | translate-bergamot-base-ctx | translate-bergamot-adapter-en-ctrl | 4 | 100 | 78 | 145 | +29.4 (24.1 to 34.6) | < 0.001 |

