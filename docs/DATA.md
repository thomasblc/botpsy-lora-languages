# Data

This is the data note of the whole experiment. The public repository carries the files the
README lists; the superseded runs mentioned here (v1 in `data/v1/`, the synthetic pilot in
`pilot-synthetic/`, the v1 audit scripts) and some per-language reports (`DISAGREEMENTS.md`,
`HANDCHECK.md`) are not included. The scripts rebuild them.

The training and test requests are human translations from **Amazon MASSIVE 1.1**, a multilingual
virtual-assistant dataset: 1M utterances in 51 languages, each with an intent and slot annotations,
translated and localised by native speakers, then judged by three other workers. This experiment
uses Swahili (Kenya) `sw-KE` first, then Amharic `am-ET` and Spanish (Spain) `es-ES`, and their
English source `en-US`.

The tool calls are derived from MASSIVE's own labels: the intent picks the tool, and every argument
is a MASSIVE slot value copied verbatim. Nothing is translated, paraphrased or invented.

## Source

| | |
|---|---|
| Dataset | MASSIVE 1.1 (FitzGerald et al., 2022, arXiv 2204.08582), built from SLURP (Bastianelli et al., EMNLP 2020) |
| URL | https://amazon-massive-nlu-dataset.s3.amazonaws.com/amazon-massive-dataset-1.1.tar.gz |
| Code and documentation | https://github.com/alexa/massive |
| Version | 1.1 (2022-11-16; adds ca-ES to 1.0, other locales unchanged) |
| Licence | CC BY 4.0 (`LICENSE` in the archive, Copyright Amazon.com Inc. or its affiliates); SLURP is CC BY 4.0 too |
| Downloaded | 2026-12-08, 40,251,390 bytes |
| SHA-256, archive | `4cba5faa11c71437928e17cb1b9b3d8b8e727e7ea363a3a9a8045e19c0491577` |
| SHA-256, `1.1/data/sw-KE.jsonl` | `ecbba1155655fddc049ef501386cf2c16129f78d23f0d306d78ff04bfaa014a3` (16,521 rows: 11,514 train, 2,033 dev, 2,974 test) |
| SHA-256, `1.1/data/en-US.jsonl` | `c70f75c6a543a26e249ec383df67733ad9b1066f6c0406c2e04a3f03356e407e` |
| SHA-256, `1.1/data/am-ET.jsonl` | `13c5a4952e3169a940b6a7da3e0d278327d2895c999b8b5d07045285da5db231` (extracted from the same archive on 2026-12-08) |
| SHA-256, `1.1/data/es-ES.jsonl` | `310462a79fa181ff83c643a8d356c7b8155fd37a25e80a77ba3ca9b29305c4a5` (same) |

Only the four locale files and the archive's `LICENSE`, `NOTICE.md`, `CITATION.md` and
`CHANGELOG.md` are extracted (`data/massive/extracted/1.1/`). The files are read as data only.
To fetch them again:

```bash
mkdir -p data/massive/download data/massive/extracted
curl -L -o data/massive/download/amazon-massive-dataset-1.1.tar.gz \
  https://amazon-massive-nlu-dataset.s3.amazonaws.com/amazon-massive-dataset-1.1.tar.gz
shasum -a 256 data/massive/download/amazon-massive-dataset-1.1.tar.gz
tar -xzf data/massive/download/amazon-massive-dataset-1.1.tar.gz -C data/massive/extracted \
  1.1/data/sw-KE.jsonl 1.1/data/am-ET.jsonl 1.1/data/es-ES.jsonl 1.1/data/en-US.jsonl 1.1/LICENSE 1.1/NOTICE.md 1.1/CITATION.md 1.1/CHANGELOG.md
node scripts/build-massive.mjs --locale sw-KE   # also extracts a missing locale from the archive
```

## Mapping from MASSIVE to tool calls

`scripts/build-massive.mjs`. Each argument takes the value of the listed MASSIVE slot type, word for
word. Slot types not listed for a tool make the row ambiguous, so the row is dropped, except the
ignorable ones (they do not change the call).

| MASSIVE intent | Tool | Arguments (from slot types) | Rule |
|---|---|---|---|
| alarm_set | set_alarm | time (time), date (date) | time required |
| weather_query | get_weather | place (place_name), date (date) | at least one; weather_descriptor ignored |
| calendar_set | create_event | title (event_name), date (date), time (time) | title required |
| calendar_query | list_events | date (date), event (event_name) | at least one |
| play_music | play_music | artist (artist_name), song (song_name), genre (music_genre) | at least one |
| play_radio | play_radio | station (radio_name) | required |
| email_sendemail | send_email | to (person, relation or email_address) | exactly one |
| email_query | read_email | sender (person or relation) | exactly one |
| datetime_query | get_time | place (place_name or time_zone) | exactly one |
| transport_query, transport_traffic | get_route | destination (place_name), mode (transport_type) | destination required |
| news_query | get_news | topic (news_topic) | required |
| qa_factoid | web_search | query = the whole utterance, verbatim | scored on tool name only |
| cooking_recipe | find_recipe | dish (food_type) | required |
| general_joke, general_greet, qa_maths | no tool | none | held-out only |

All other MASSIVE intents (alarms and calendar removal, lights and smart plugs, lists, music
settings, podcasts, takeaway, stocks, currency, definitions, social media, general_quirky and so on)
are dropped: they have no matching tool in this set.

Other filters (the same for every locale, `lib/massive.mjs`):
- all three MASSIVE judges marked both the intent and the slots of the row as correct
- evaluation rows (test and dev): the `en-US` row with the same MASSIVE id must map to the same tool
  with the same argument names, and the utterance must not appear anywhere in the locale's own
  MASSIVE train split after normalisation
- train: duplicate utterances removed; no-tool intents are not trained on (MASSIVE has no reference
  reply for them, and writing one would mean inventing training text)

Translators localised names and places, so the twins of one id can carry different values ("juma"
for "john", "nairobi" for "new york"). Each language is scored against its own MASSIVE annotation.

## Protocol v2 (after the audit)

The audit of the first version (`docs/AUDIT-2026-12-08.md`) found the design sound but the numbers
not citable: 100 cases per language, a word-for-word scorer that penalised correct conversions, no
prompt-only control and no thinking-on baseline. v2 fixes these.

### One shared held-out set

`node scripts/build-massive.mjs --locale sw-KE` computes the surviving test pools of `sw-KE` (507
ids), `am-ET` (527) and `es-ES` (593) and keeps their intersection: **336 MASSIVE test ids** (327
tool cases, 9 no-tool cases, all "tell me a joke"), the same ids for every language, plus their
`en-US` twins. Tool cases per tool: get_weather 47, web_search 39, list_events 37, send_email 35,
play_music 34, create_event 30, set_alarm 17, get_news 17, find_recipe 16, read_email 16,
play_radio 14, get_route 14, get_time 11. Files: `data/heldout/{sw-KE,am-ET,es-ES,en-US}.jsonl`,
id list in `data/heldout/ids.json`.

The adapter of a locale trains only on that locale's MASSIVE train split. The epoch is chosen on
that locale's MASSIVE dev split (`data/<locale>/dev.jsonl`, 8 cases per tool and 3 no-tool, 107 for
sw-KE). Each configuration is run on the held-out set once: `eval.mjs` refuses to overwrite a
held-out result.

| File | Rows | From |
|---|---|---|
| `data/<locale>/train.jsonl` | 364 | the locale's MASSIVE train split, 28 per tool, seeded sample |
| `data/<locale>/train_fit.jsonl` | 325 | 90% of train, stratified by tool: what the LoRA trains on |
| `data/<locale>/val.jsonl` | 39 | the other 10%: validation loss only |
| `data/<locale>/dev.jsonl` | 107 | the locale's MASSIVE dev split: epoch choice only |
| `data/heldout/<locale>.jsonl` | 336 | the shared held-out, in sw-KE, am-ET, es-ES and en-US |

v1 files (100 held-out cases, sw-KE only) are kept in `data/v1/` for the record.

### Overlap and near duplicates

`node scripts/check-overlap.mjs --locale sw-KE` (`results/v2/sw-KE/overlap-check.json`):

| Check | sw-KE |
|---|---|
| Train rows from the train split, dev from dev, held-out from test | all |
| MASSIVE ids shared by train, dev and held-out | 0 |
| Held-out utterances found in the whole sw-KE train split, or in our training rows | 0, 0 |
| English held-out utterances found in our training rows; dev utterances in training rows | 0, 0 |
| Near duplicates (token Jaccard at least 0.8 or character similarity at least 0.9 to a training row) | 11 of 336, reported, not removed |
| Tool cases whose slot-masked template is the template of a training row | 21 of 327 (306 unseen) |
| Tool cases whose scored values all appear in the training rows | 108 (180 with at least one unseen value, 39 web_search cases have no scored value) |

The results are reported split by template seen vs unseen and values seen vs unseen
(`scripts/compare.mjs`), so a gain that only comes from memorised phrasings would show.

### Context prompt

The prompt-only control and the adapter use this system prompt (`lib/format.mjs`, `CONTEXT_PROMPT`)
instead of "You are a helpful assistant.":

> You are a helpful assistant in a phone app. Requests may be written in a language other than
> English: understand them in that language. The app resolves the user's location, contacts, dates
> and times on its own, so do not ask the user for optional details. Call the right tool with what
> the user said.

The training rows carry the same prompt. `node scripts/format-check.mjs --prompt context` re-checks,
character for character, that the rows match what the engine renders at inference
(`results/v2/format-check-context.json`, all checks pass on SDK 0.26), and
`node scripts/mask-check.mjs --locale sw-KE` shows that only the assistant answer carries the loss
(about 3 to 4% of the row).

## Training format

The SDK trainer reads only `role` and `content` from each message (a `tools` key and `tool_calls` are
ignored), so each row writes the tools and the call as text, exactly as BotPsy's chat template writes
them at inference: the template's tools block plus the system prompt as the system message, and the
call in the Qwen3.5 XML format as the assistant message:

```
<tool_call>
<function=set_alarm>
<parameter=time>
saa mbili asubuhi
</parameter>
</function>
</tool_call>
```

## Scoring

`lib/score.mjs` and `lib/canon.mjs`, tested offline by `node scripts/test-score.mjs` (23 tests).

- semantic (headline, tool cases only): right tool, or an adjudicated alternative, and every
  expected argument present with the same meaning. Times are parsed to clock times or durations:
  Swahili clock hours count from 6 am ("saa mbili asubuhi" is 08:00), Amharic times are read both
  on the Ethiopian clock and the Western one unless "ኤ.ኤም." or "ፒ.ኤም." is written, 12-hour times
  without am or pm keep both halves of the day, "half an hour", "nusu saa", "media hora" and
  "ከግማሽ ሰዓት" are 30 minutes. Other values are reduced to canonical tokens: number words to digits
  in all four languages ("mia moja na sita nukta tisa" is 106.9), weekdays, months, today and
  tomorrow to one English word, relations ("mama yangu", "mamá", "እናቴ" are "mom"), articles,
  possessives and connectives dropped, Amharic prepositions and suffixes attached to a word
  stripped, accents stripped (NFD), Ethiopic punctuation and the inverted Spanish marks removed.
  Values then match on equal tokens or word-boundary containment ("pacific standard time" holds
  "pacific"; a shorter prediction must keep more than half of the expected words, so
  "serikali" does not pass for "kufungwa kwa serikali"). An argument the
  model adds passes only if the user said its value, except a body or subject on send_email. One
  call is expected; two calls fail.
- strict (secondary): exactly the MASSIVE slot value after light normalisation, as in v1.
- right tool: the tool name, or an adjudicated alternative.
- outcome of each tool case: correct, wrong arguments, wrong tool, asked a clarifying question (no
  call and a question mark in the answer), or no call. The no-tool cases are reported apart as
  "joke requests".
- web_search is scored on the tool name only: its query is the whole request.

Gold adjudication (`data/adjudication.json`): 28 ids where another call is a reasonable reading
of the request, decided from the English twin before any v2 output was read. Examples: train
timetable questions also accept web_search, "wake me at six am thursday so i have time for the
meeting" also accepts set_alarm, "show me the events in my work calendar for next week" (labelled
calendar_set by MASSIVE) also accepts list_events, "what is the temperature in indianapolis" also
accepts get_weather.

`node scripts/disagreements.mjs --locale sw-KE` lists every prediction where semantic and strict
disagree, for a hand check (`results/v2/sw-KE/DISAGREEMENTS.md`).

## Earlier synthetic pilot

A first pilot used 206 machine-written Swahili requests and 50 hand-written test cases. It is kept
in `pilot-synthetic/` with its own notes (`pilot-synthetic/DATA-synthetic.md`) and partial results,
for reference only: that Swahili was never checked by native speakers, and train and test came from
the same writer.

## Follow-up experiments (2026-12-09)

Two experiments on the same shared held-out set, added after the three language runs. Neither
reruns or overwrites an existing held-out result: they write new labels only.

### English control adapter

The Spanish adapter, trained on Spanish rows only, scores 82.9% on the English twins, far above the
English base with the same prompt (49.2%). So part of what every language adapter learns is
MASSIVE's own request-to-tool conventions (what counts as web_search, which slot becomes which
argument), not the language. The control separates the two: the same LoRA recipe, trained on
English rows only, then scored in every language.

`node scripts/build-massive.mjs --locale en-US` builds `data/en-US/` exactly like the other locales
(the en-US train split, 28 per tool, the same seeded sampler, the same 90/10 fit/val split, the
context prompt, 107 dev cases from the en-US dev split), with two differences that come from en-US
being MASSIVE's source text:

- en-US rows have no translation judgments, so the "all three judges marked it correct" filter
  cannot apply and is skipped for en-US.
- The shared held-out was filtered against the target locales' train splits, not against en-US's:
  2 English held-out requests (massive-2322, massive-4232) also occur word for word in the en-US
  train split. Training rows whose request equals an English held-out request are dropped before
  sampling (2 rows), so none of our training rows repeats a held-out request.
  `scripts/check-overlap.mjs --locale en-US` reports the whole-split count and requires the
  training-row count to be zero (`results/v2/en-US/overlap-check.json`).

The shared held-out files are written once: a rebuild that would change them stops
(`writeOnce` in `scripts/build-massive.mjs`). A rebuild of sw-KE after this change produced
byte-identical `data/sw-KE/` and `data/heldout/` files.

Training, epoch choice and scoring are the language adapters' (`run-en-ctrl.sh`): `train.mjs
--locale en-US`, epoch picked on en-US dev with `scripts/pick-epoch.mjs`, then the chosen adapter
is scored once on each held-out language with the context prompt and thinking off, label
`adapter-en-ctrl`. The language effect is the paired difference between a language's own adapter
and the English control adapter on the same cases.

### Translate first

No training: each held-out request is translated to English once, then BotPsy-0.8B answers the
English text (`run-translate.sh`).

- Translators, through the SDK's `translate()` (`scripts/translate.mjs`), one model in memory at a
  time, every translation done before BotPsy loads:
  - Swahili and Amharic: TranslatePsy-AfriSLM-0.8B Q8_0 (primary: small enough to sit next to
    BotPsy on a phone) and TranslatePsy-AfriSLM-2B Q8_0 (second point). Both languages are among
    its 19 in-distribution languages. `translate()` recognises the family from the GGUF file name
    and applies the model card prompt with its own deterministic decoding (temperature 0, top_k 1,
    repeat penalty 1, no reasoning).
  - Spanish: Bergamot es-en (Mozilla's engine, SDK registry constant `BERGAMOT_ES_EN`, 37 MB),
    beam size 1.
- Cache: `data/translated/<locale>-<translator>.jsonl` (id, source, english, ms) and a `.meta.json`
  with the model, settings, latency and peak memory. A cached row is never translated again.
- BotPsy settings are the held-out settings of every other run (greedy, context prompt, thinking
  off). `eval.mjs --requests-file` keeps the held-out ids and case order and swaps only the request
  text.

Gold for a translated request. MASSIVE's gold values are in the request's language ("saa moja
asubuhi", "biashara"), but the pipeline answers in English. Each run is scored three ways from the
same answers:

- en gold (headline): the gold of the en-US twin of the same MASSIVE id, with the English
  translation as the request (for the rule that an extra argument must be something the user
  said).
- source gold: the request language's own gold, with the source request plus its translation as
  the request. The semantic scorer already maps times, numbers, days, months and relations across
  languages, so "8 am" matches "saa mbili asubuhi"; other words do not ("meeting" does not match
  "mkutano").
- either: correct under one of the two.

Limitation of the en gold: the MASSIVE translators localised names and places, so the twin of a
Swahili request that names "juma" or "nairobi" names "john" or "new york". A pipeline that keeps
"juma" is right for the user but wrong under the en gold. A translator that mangles a name
("fadhili williams" to "kindness williams") is wrong under every gold, which is fair: the value
changed meaning. A name kept as written is wrong under the en gold only when the twin was
localised; the either column counts those cases as right, so the true figure lies between the en
gold and the either column. The language adapters are scored against the source gold; the paired
tests against them use the pipeline's en gold and, as a check, its either gold.
