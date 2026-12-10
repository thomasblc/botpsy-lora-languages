# BotPsy LoRA for Swahili and Amharic

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/badges/built-with-qvac-dark-mode-landscape.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/badges/built-with-qvac-light-mode-landscape.svg">
  <img alt="Built with QVAC" src="docs/badges/built-with-qvac-light-mode-landscape.svg" width="200">
</picture>

Tool-calling models work far better in English than in most other languages. MASSIVE-Agents
(Kulkarni et al., 2025) tested function calling in 52 languages: the best model scored 57.37% in
English and 6.81% in Amharic. The gap hurts most on small models that run on a phone, because
those are the ones people without a fast connection or a cloud budget can use. I trained one LoRA
adapter per language on [BotPsy-0.8B](https://huggingface.co/qvac/BotPsy-0.8B), QVAC's open 0.8B
tool-calling model (Apache 2.0), on a single laptop with the [QVAC SDK](https://www.npmjs.com/package/@qvac/sdk).
On 327 held-out requests per language, the Swahili adapter lifts correct tool calls from 8.9% to
61.8% and the Amharic adapter from 3.7% to 44.6%, with no translator at inference. That matches a
two-model translate-first pipeline at half its latency.

![Semantic accuracy on 327 held-out tool requests, Swahili and Amharic](docs/results.png)

## Results

Held-out set: 327 tool requests per language from the MASSIVE 1.1 test split, the same MASSIVE ids
in Swahili (`sw-KE`) and Amharic (`am-ET`), written and checked by human translators. A case is
correct when the model calls the right tool and every argument means what the MASSIVE annotation
says ("saa mbili asubuhi" is 08:00 on the Swahili clock). Greedy decoding, thinking off,
BotPsy-0.8B Q8_0, QVAC SDK 0.26.0.

| Requests in | Setup | Models at inference | Correct (95% CI) | Right tool | Median latency |
|---|---|---|---|---|---|
| Swahili | BotPsy-0.8B, prompt only | 1 | 8.9% (6.2 to 12.4) | 10.7% | 0.13 s |
| Swahili | BotPsy-0.8B + Swahili LoRA | 1 | **61.8% (56.4 to 66.9)** | 82.0% | 0.14 s |
| Swahili | TranslatePsy-AfriSLM-0.8B, then BotPsy-0.8B + English LoRA | 2 | 60.6% (55.2 to 65.7) | 90.8% | 0.27 s |
| Amharic | BotPsy-0.8B, prompt only | 1 | 3.7% (2.1 to 6.3) | 4.0% | 0.16 s |
| Amharic | BotPsy-0.8B + Amharic LoRA | 1 | **44.6% (39.4 to 50.1)** | 74.0% | 0.17 s |
| Amharic | TranslatePsy-AfriSLM-0.8B, then BotPsy-0.8B + English LoRA | 2 | 45.6% (40.3 to 51.0) | 86.5% | 0.27 s |

- The prompt-only control and the language LoRA use the same system prompt, so the difference is
  the effect of training: +52.9 points in Swahili (176 cases fixed, 3 broken) and +41.0 points in
  Amharic (138 fixed, 4 broken), p < 0.001 for both.
- The translate-first pipeline is the strongest baseline I could build with the same tools:
  TranslatePsy-AfriSLM-0.8B translates the request to English, then BotPsy-0.8B answers with an
  adapter trained on 325 English MASSIVE rows (the same recipe, English only). Without that adapter
  the pipeline scores 30.3% in Swahili and 19.0% in Amharic.
- The pipeline answers in English, so it is scored as correct when it matches either the English
  twin's annotation or the source language's one (MASSIVE translators localised names: a Swahili
  "juma" is "john" in English). Scored the same way, the language LoRA reaches 62.1% (Swahili) and
  44.6% (Amharic). Paired difference, LoRA minus pipeline: +1.5 points (-4.8 to 7.9, p = 0.71) in
  Swahili and -0.9 points (-8.1 to 6.2, p = 0.87) in Amharic. Neither is significant.
- Latency is the median per request on the laptop, end to end for the pipeline (translation plus
  tool call). The adapter keeps one 0.8B model in memory instead of two.
- The language LoRA still declines the 9 "tell me a joke" requests in the held-out set: no tool
  call on 8 of 9 in Swahili and 9 of 9 in Amharic.

Full tables, per tool results and every paired test: [results/v2/night/COMPARE.md](results/v2/night/COMPARE.md)
(Swahili) and [results/v2/night-am-ET/COMPARE.md](results/v2/night-am-ET/COMPARE.md) (Amharic).

## English cost

The same 327 ids also exist in English. I scored each language LoRA on those English twins and
compared it with the English-only adapter.

| Model on the English twins | Correct (95% CI) | Paired difference vs English LoRA |
|---|---|---|
| BotPsy-0.8B, prompt only (same prompt as the language LoRA) | 30.6% (25.8 to 35.8) | |
| BotPsy-0.8B + English LoRA | 86.9% (82.8 to 90.1) | |
| BotPsy-0.8B + Swahili LoRA | 83.5% (79.1 to 87.1) | -3.4 points (-7.6 to 0.9), p = 0.16 |
| BotPsy-0.8B + Amharic LoRA | 80.1% (75.5 to 84.1) | -6.7 points (-11.2 to -2.2), p = 0.005 |

The Swahili adapter costs no significant English accuracy. The Amharic adapter costs 6.7 points
against an adapter trained on English alone; both language adapters are still far above the base
model on English (+52.9 and +49.5 points). 20% of each training mix is English for this reason.

## Method

Data, per language (`scripts/build-night.mjs`, `scripts/cap-night.mjs`):

| Rows in training | Swahili | Amharic |
|---|---|---|
| Real requests, MASSIVE train split, all rows that pass the filters | 1,714 | 1,781 |
| Synthetic requests, MASSIVE English train rows translated offline | 1,508 | 1,484 |
| English requests, MASSIVE en-US train split | 817 | 827 |
| "Tell me a joke" requests with a short riddle as the reply, no tool | 40 | 40 |
| Total | 4,079 | 4,132 |
| Validation (loss only), real requests | 191 | 199 |

- Tools: 13 assistant tools (alarm, weather, calendar add and list, music, radio, email send and
  read, world clock, directions, news, web search, recipes). MASSIVE intents pick the tool and
  slot values become the arguments, copied from the annotation (`lib/massive.mjs`,
  [docs/DATA.md](docs/DATA.md)). Only rows all three MASSIVE judges marked correct are kept.
- Synthetic rows: 2,828 English MASSIVE train requests, translated by TranslatePsy-AfriSLM-0.8B
  through the SDK's `translate()`, offline, once. Each argument value is translated on its own too,
  and a row is kept only if every value is found in the translated sentence (span check). Amharic
  glues prepositions and endings to words, so its span check allows them
  (`lib/align-am.mjs`, 23 tests), and a name is kept only if its Ge'ez spelling, romanised, is
  close to the English one. 66.9% of the Swahili and 70.1% of the Amharic translations survive.
  I read 20 surviving rows per language: Swahili 15 fine, 4 borderline, 1 wrong; Amharic 18 good,
  2 borderline, 0 wrong, checked by back-translation because I do not read Amharic
  ([Swahili notes](results/v2/night/DATA-NOTES.md), [Amharic notes](results/v2/night-am-ET/DATA-NOTES.md)).
- Prompt: a compact system prompt that lists the tools as text (358 tokens instead of 1,402 for
  the native tool block). The answer is a Qwen3.5 tool call, parsed by the SDK's own parser.
  `scripts/format-check.mjs` checks the training rows against what the engine renders at inference.
- Training (`train.mjs`, QVAC SDK `finetune()`): LoRA rank 16, alpha 32, on attention and
  feed-forward layers; learning rate 1e-4, cosine schedule, 5% warmup; 2 epochs; loss on the
  assistant answer only; one optimizer step per row; context 512 tokens (Swahili) and 640
  (Amharic); seed 42. Why one step per row matters: [docs/TRAINING-NOTES.md](docs/TRAINING-NOTES.md).
- Model selection: a checkpoint after each epoch, chosen on the MASSIVE dev split (104 tool
  cases): epoch 2 in both languages (Swahili 45 then 58 correct, Amharic 20 then 51). The held-out
  set is touched once per configuration; `eval.mjs` refuses to overwrite a held-out result.
- Cost: 366 min (Swahili) and 440 min (Amharic) of training on one Apple Silicon laptop, peak
  memory 2.86 and 2.97 GB for the whole process tree. Each adapter is 24.4 MB.

## Statistics

- 95% Wilson score intervals on every accuracy.
- Paired comparisons on the same 327 cases: exact two-sided McNemar test on the discordant pairs,
  with the difference in points and an approximate 95% interval (paired Wald).
- `scripts/test-score.mjs` checks the scorer, the Wilson interval and the McNemar test offline
  (23 tests). `node scripts/compare-night.mjs` rebuilds both COMPARE.md files, byte for byte, from
  the per-case results in `results/v2/`.

## Anti-cheat checks

`scripts/check-overlap-night.mjs` passed for both languages: no MASSIVE id is shared between
training and the held-out or dev sets, and no held-out request (in the language or in English)
appears in the training rows. One synthetic Amharic row that came out word for word equal to a
held-out request was dropped at build time. Near duplicates are reported, not removed. The
results, split by what the adapter saw in training:

| Held-out tool cases | Swahili, prompt only | Swahili LoRA | Amharic, prompt only | Amharic LoRA |
|---|---|---|---|---|
| Phrasing template never seen in training | 9.4% (25/267) | 59.6% (159/267) | 3.6% (10/278) | 41.7% (116/278) |
| Not a near duplicate of any training row | 8.2% (24/292) | 57.9% (169/292) | 3.8% (12/316) | 43.7% (138/316) |
| At least one argument value never seen in training | 4.3% (5/117) | 41.9% (49/117) | 2.0% (3/149) | 34.9% (52/149) |

The gain holds on requests whose phrasing never appears in training. It is smaller when an
argument value never appears in training (41.9% against 71.3% on seen values in Swahili, 34.9%
against 53.2% in Amharic): that is the main weakness left.

## Limits

- One training seed per language. Run-to-run variation is not measured.
- 327 cases per language: the 95% interval is about plus or minus 5 points.
- Evaluated on a laptop (Apple Silicon, QVAC SDK 0.26.0), not on a phone. The model and adapter
  fit in under 3 GB, but phone latency is not measured here.
- MASSIVE requests are translations of English voice-assistant requests by paid translators. They
  are real human Swahili and Amharic, but not requests people typed to an assistant on their own,
  and the 13 tools are a small, fixed set.
- The scorer, the gold adjudication of 28 ambiguous ids and the hand checks are mine. I am not a
  native speaker of Swahili or Amharic.
- web_search is scored on the tool name only (its query is the whole request).
- Whether MASSIVE requests appear in BotPsy's own training data was not checked.
- MASSIVE-Agents uses a different schema, tool set and scorer, so its numbers are context only and
  not comparable with mine.

## Reproduce

Requirements: macOS on Apple Silicon (the run scripts call `memory_pressure` and `pmset`), Node.js
22 or later, about 4 GB of free memory, and:

- BotPsy-0.8B Q8_0 (`botpsy-0.8b-q8_0.gguf`, 812 MB) from
  [qvac/BotPsy-0.8B-GGUFs](https://huggingface.co/qvac/BotPsy-0.8B-GGUFs)
- TranslatePsy-AfriSLM-0.8B Q8_0 from the
  [TranslatePsy-AfriSLM collection](https://huggingface.co/collections/qvac/translatepsy-afrislm),
  only to translate again (`RETRANSLATE=1`) or rerun the translate-first baseline: the translations
  used here are cached in `data/`
- MASSIVE 1.1, fetched with the commands in [docs/DATA.md](docs/DATA.md)

```bash
npm install                                   # @qvac/sdk ^0.26.0
export BOTPSY_GGUF=/path/to/botpsy-0.8b-q8_0.gguf
export TRANSLATEPSY_GGUF=/path/to/TranslatePsy-AfriSLM-0.8B-Q8_0.gguf

npm test                                      # scorer and Amharic span tests, no model
npm run compare                               # rebuild COMPARE.md from the per-case results, no model
npm run chart                                 # rebuild docs/results.svg

bash run-night.sh smoke --locale sw-KE        # checks and a 32-row smoke training with gates, about 5 min
bash run-night.sh full --locale sw-KE         # training, epoch choice, held-out runs, about 6 h
bash run-night.sh full --locale am-ET         # same for Amharic, about 7.5 h
```

`run-night.sh full` reuses the prepared rows in `data/night/` and `data/night-am-ET/` and the
cached translations, so no TranslatePsy model is needed. `smoke` rebuilds the rows from MASSIVE
and the cache: I checked that `scripts/build-night.mjs` gives the committed rows back, plus the 5
(Swahili) and 3 (Amharic) rows the length cap then drops. The script never overwrites a held-out
result: move the committed files in `results/v2/night*/` aside to rerun one. `battery-guard.sh` wraps a long run on a laptop: it waits for charge,
logs the battery and pauses the run when the battery is low. The baselines the comparison reads
(English LoRA, translate-first, the earlier 325-row adapters) come from `run-v2.sh`,
`run-en-ctrl.sh` and `run-translate.sh`; their per-case results are in `results/v2/sw-KE/`,
`results/v2/am-ET/` and `results/v2/en-US/`.

To use an adapter without retraining, download it from the Release assets of this repository, put
it in `adapters/` and pass it to `eval.mjs`:

```bash
node eval.mjs --locale sw-KE --split dev --prompt compact --think 0 \
  --adapter adapters/botpsy-0.8b-sw-lora.gguf --label my-check --out /tmp/check
```

In your own code, load BotPsy with the adapter through `loadModel()` (`modelConfig.lora`) and use
the compact prompt from `lib/format.mjs`: the adapters were trained on it.

## Adapters

The two adapters are GitHub Release assets, not files in git:

| File | Language | Size | SHA-256 |
|---|---|---|---|
| `botpsy-0.8b-sw-lora.gguf` | Swahili | 25,572,320 bytes | `44a428cac94b90ab5bac8183a437616ba888726863e209828cd0f712033c1307` |
| `botpsy-0.8b-am-lora.gguf` | Amharic | 25,572,320 bytes | `c03365086b7beeea49ef1f9f98e9e42c14634b0a599227cfc0f7eca5cd7ba8dc` |

Check a download with `shasum -a 256 -c SHA256SUMS`. Both are LoRA adapters for BotPsy-0.8B
(architecture qwen35), epoch 2 of the runs in `results/v2/night/` and `results/v2/night-am-ET/`
(there they are named `botpsy-sw-night-2026-12-09-1220-ep2.gguf` and
`botpsy-am-night-2026-12-10-0656-ep2.gguf`).

## Repository map

| Path | What |
|---|---|
| `train.mjs`, `eval.mjs`, `run-night.sh` | training, evaluation, the full pipeline of these results |
| `run-v2.sh`, `run-en-ctrl.sh`, `run-translate.sh` | the baselines: 325-row adapters, English LoRA, translate-first |
| `lib/` | MASSIVE mapping, prompt format, scorer, Swahili and Ethiopian clock handling, Amharic span matching |
| `scripts/` | data builders, overlap and format checks, comparisons, tests, chart |
| `data/heldout/` | the 336 held-out MASSIVE test ids (327 tool cases, 9 joke requests) in four languages |
| `data/night/`, `data/night-am-ET/` | training and validation rows of the two adapters, translation caches |
| `results/v2/` | per-case results (every request, answer and score) and the comparisons |
| `docs/` | data notes, training notes, the v1 audit, BotPsy's chat template, the chart |

## Licences

- Code: Apache 2.0 ([LICENSE](LICENSE)), Copyright 2026 Thomas Blanc.
- Data: derived from Amazon MASSIVE 1.1, CC BY 4.0, Copyright Amazon.com Inc. or its affiliates.
  The derived rows are released under CC BY 4.0 too. Details: [DATA-LICENSE.md](DATA-LICENSE.md).
- Adapters: derived from BotPsy-0.8B (Apache 2.0), released under Apache 2.0.

BotPsy-0.8B and TranslatePsy-AfriSLM are open models from QVAC. This is my own experiment built on
them, not an official QVAC release.

## Citation

If you use the data, please cite MASSIVE and SLURP:

```bibtex
@misc{fitzgerald2022massive,
  title={MASSIVE: A 1M-Example Multilingual Natural Language Understanding Dataset with 51 Typologically-Diverse Languages},
  author={Jack FitzGerald and Christopher Hench and Charith Peris and Scott Mackie and Kay Rottmann and Ana Sanchez and Aaron Nash and Liam Urbach and Vishesh Kakarala and Richa Singh and Swetha Ranganath and Laurie Crist and Misha Britan and Wouter Leeuwis and Gokhan Tur and Prem Natarajan},
  year={2022},
  eprint={2204.08582},
  archivePrefix={arXiv},
  primaryClass={cs.CL}
}

@inproceedings{slurp,
  author={Emanuele Bastianelli and Andrea Vanzo and Pawel Swietojanski and Verena Rieser},
  title={{SLURP: A Spoken Language Understanding Resource Package}},
  booktitle={Proceedings of the 2020 Conference on Empirical Methods in Natural Language Processing (EMNLP)},
  year={2020}
}
```

The language gap figures come from MASSIVE-Agents:

```bibtex
@inproceedings{kulkarni-etal-2025-massive,
  title={{MASSIVE}-Agents: A Benchmark for Multilingual Function-Calling in 52 Languages},
  author={Kulkarni, Mayank and Mazzia, Vittorio and Gaspers, Judith and Hench, Chris and FitzGerald, Jack},
  booktitle={Findings of the Association for Computational Linguistics: EMNLP 2025},
  year={2025},
  pages={20193--20215},
  address={Suzhou, China},
  publisher={Association for Computational Linguistics},
  doi={10.18653/v1/2025.findings-emnlp.1099}
}
```
