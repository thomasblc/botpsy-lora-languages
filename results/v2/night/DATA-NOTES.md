# Night run: data notes

Prepared 2026-12-09, before the training run. Goal: one BotPsy-0.8B LoRA adapter that acts on
Swahili requests with no translator on the phone. The translator (TranslatePsy-AfriSLM-0.8B Q8_0)
is used only offline, to make training rows. Builder: `scripts/build-night.mjs --sw-target 400
--en-share 0.2 --no-tool 40`, then `scripts/cap-night.mjs --max-tokens 480`; stats:
`build-stats.json`; leakage checks: `overlap-check.json`.

## Training mix

| Source | Fit rows | Share | How |
|---|---|---|---|
| sw-real | 1,714 | 42.0% | every sw-KE MASSIVE train row that passes the v2 filters (1,907, three judges, one tool call, duplicates removed), minus 191 kept for validation and 2 over the length cap |
| sw-synthetic | 1,508 | 37.0% | en-US MASSIVE train rows translated into Swahili offline (below); 3 more dropped by the length cap |
| en-real | 817 | 20.0% | en-US MASSIVE train rows, 63 per tool (61 for web_search) |
| sw-no-tool | 40 | 1.0% | sw-KE general_joke train requests, plain-text reply, no call |
| Total | 4,079 | | validation: 191 real Swahili rows (10% per tool), loss only |

Swahili rows per tool in the fit set (real plus synthetic): get_weather 400, web_search 397,
play_music 396, list_events 360, send_email 282, create_event 233, read_email 212, get_time 206,
find_recipe 180, get_news 168, get_route 165, set_alarm 123, play_radio 100. Balancing rule:
synthetic rows fill each tool up to 400 Swahili rows; real rows are all kept. play_radio and
set_alarm stay lowest because few of their synthetic rows survive (16 and 56).

Every row carries `source` (sw-real, sw-synthetic, en-real, sw-no-tool), in `train_fit.jsonl`,
`val.jsonl` and `train.jsonl` (which also keeps the English source and the MASSIVE annotation of
each synthetic row), so results can say how much was synthetic. The v2 adapter used 325 real rows.

Length cap: every row was measured with BotPsy's tokenizer (`data/night/row-tokens.json`,
median 412 tokens with the generation prompt). 5 rows over 480 tokens were dropped (2 real, 3
synthetic, 481 to 524 tokens): keeping them would have raised the trainer's contextLength from 512
to 640 for every row, 25% more training time. Longest row kept: 474 tokens.

## Synthetic Swahili: method

1. `scripts/translate-train.mjs`: every en-US MASSIVE train row whose intent maps to one of the 13
   tools (2,828 rows; 2 rows equal to an English held-out request skipped) is translated en to sw
   with TranslatePsy-AfriSLM-0.8B Q8_0 through the SDK's `translate()` (model card prompt,
   deterministic decoding, the same model and settings as the translate-first runs). Separately,
   every distinct slot value that becomes a tool argument (1,253 values: "nine am", "friday",
   "john") is translated on its own. 207 s in total, median 56 ms per sentence, peak 1.66 GB.
   Only the train split is read; no dev or test row is translated.
2. `scripts/build-night.mjs` keeps a row only if, for every argument, a value is found word for
   word in the translated sentence (lower case; punctuation and spacing between words free):
   - names (person, artist, song, station, email address): the original value only, so a name
     the translator turned into a Swahili word drops the row ("usher" to "Usheri", the song
     "purple haze" to "ukungu wa zambarau", "radio two" to "redio mbili")
   - places and time zones: the original or the translated value ("london", "pwani ya magharibi")
   - everything else (time, date, event, topic, food, genre, transport, relation): the translated
     value first, then the original
   The gold argument is that span of the translated sentence, so the call always repeats words the
   request contains, as the MASSIVE gold does. For times, a "saa" just before the span and a
   period of the day just after it ("asubuhi", "jioni", "usiku") are included, as in the sw-KE
   annotations. web_search has no argument to check: its query is the whole translated sentence.
3. Other drops: empty or multi-line output, untranslated (more than 70% of the words are the
   English ones), length ratio outside 0.5 to 3, a word repeated 4 times, a request equal to a
   held-out or dev request, a duplicate of another training request (any source).

## Synthetic Swahili: survival

1,891 of 2,828 translated rows survived (66.9%); 1,511 were selected for the mix (571 new
requests whose Swahili twin is not a real training row, 940 second renderings of a request whose
human Swahili twin is also in training), 1,508 after the length cap.

| Tool | Survived | Rate |
|---|---|---|
| web_search (no argument to check) | 524/544 | 96.3% |
| read_email | 114/127 | 89.8% |
| get_time | 109/137 | 79.6% |
| get_weather | 257/332 | 77.4% |
| get_route | 98/128 | 76.6% |
| send_email | 146/193 | 75.6% |
| find_recipe | 87/126 | 69.0% |
| set_alarm | 56/97 | 57.7% |
| play_music | 196/348 | 56.3% |
| get_news | 75/135 | 55.6% |
| list_events | 153/289 | 52.9% |
| create_event | 60/254 | 23.6% |
| play_radio | 16/118 | 13.6% |
| All rows with an argument | 1,367/2,284 | 59.9% |

Drop reasons (937 rows): an argument value not found in the sentence 749 (event_name 273,
radio_name 88, song_name 60, news_topic 52, date 47, time 43, place_name 43, music_genre 36,
food_type 35, artist_name 25, person 20, time_zone 10, email_address 8, relation 6,
transport_type 3), duplicate of another training request 144, untranslated 36, length ratio 5,
equal to a held-out request 3.

The 3 collisions are the case the overlap rule exists for: translated en-US train rows that came
out word for word as a Swahili held-out request. "how will be the weather tomorrow" became "hali
ya hewa itakuwaje kesho" (held-out massive-4383), "what is today's weather forecast" became "hali
ya hewa ya leo ni ipi" (massive-4266), "what's the capital of tanzania" became "mji mkuu wa
tanzania ni upi" (massive-14440). All three were dropped.

event_name fails most: a one-word event translated alone comes out as a verb ("meeting" to
"kukutana") while the sentence uses the noun ("mkutano"), so create_event keeps only 23.6%.

## Hand check of 20 synthetic rows

Checked by the experimenter (not a native speaker of Swahili) on the seeded sample in
`handcheck-sample.md` (20 of the 1,511 selected rows). A row is "fine" when the Swahili request
says what the call does and the arguments are the right words of it.

| Verdict | Rows | Which |
|---|---|---|
| Fine | 15 | 1, 2, 4, 5, 7, 8, 9, 11, 12, 13, 14, 15, 17, 18, 20 |
| Borderline | 4 | 3 ("krimu ya kuua jua", sun-killing cream, for sunburn cream; the place is right), 6 ("ambaye kwa sasa anaongoza", a relative clause instead of a question; topic right), 10 ("nipelekee wimbo", send me the song, for play me the song), 19 (infinitive "kucheza" instead of the command "cheza") |
| Wrong | 1 | 16: "show me reminders on tomorrow" became "niwape mawaidha ya kesho" (let me give them advice for tomorrow); the gold list_events call no longer matches the request |

Observations from the sample and from the alarm and calendar rows:

- Names stay as written (mgk, michael jackson, david bowie, mark, ben), because rows whose name
  was translated are dropped.
- Clock times are translated with the English hour number: "five am" becomes "saa tano asubuhi"
  and "two p. m." becomes "saa mbili usiku", which on the Swahili clock (hours counted from 6 am)
  mean 11 am and 8 pm. The real sw-KE rows use the Swahili clock. Because the gold copies the
  words of the request, the row stays consistent (the call repeats what the request says), but
  these synthetic requests do not mean the time the English said. This teaches copying, not clock
  conversion, which is what the scorer expects (the held-out gold is also the user's own words).
- A few durations lose words: "one hour from now" became "saa moja kuanzia sasa" with the gold
  "saa moja", which alone reads as a clock time (7 o'clock). Rare, but a wrong gold.
- The wake word "olly" is sometimes glued to a name ("mark olly"); the gold keeps "mark".
- MASSIVE's own label noise carries over ("postpone my alarm by fifteen minutes" as set_alarm,
  "send a notification to friend" as create_event); it is in the real rows too.
- Code-switching appears ("email kwa matthew", "change alarm kuanza"), which also occurs in the
  real sw-KE rows.

## English rows

817 en-US train rows (20% of the mix), balanced by tool, preferring ids not already used as a
Swahili row. They carry MASSIVE's request-to-tool conventions (the English control adapter reached
86.9% on the English twins). en-US has no translation judgments, so the judge filter does not
apply; rows equal to an English held-out or dev request are excluded.

## No-tool rows

40 sw-KE general_joke train requests (all that pass the judges and the overlap rules) with a
plain-text reply: one of four traditional Swahili riddles (vitendawili), for example
"Kitendawili: nyumba yangu haina mlango. Jibu: yai." (my house has no door; answer: an egg). No
fact is invented, but the replies were written by the experimenter, who is not a native speaker.
Their purpose: an adapter that calls a tool on every request scored 0/9 on the held-out joke
requests. They change only that metric. In the first smoke test their per-row loss was 11.1 and
9.0 (free text seen for the first time), against at most 1.8 for tool rows; the smoke gate checks
tool rows and joke rows apart.

## Leakage and overlap

`scripts/check-overlap-night.mjs`, every source included: all training rows come from MASSIVE
train splits; 0 MASSIVE ids shared with the held-out set or the sw-KE and en-US dev sets; 0
held-out requests (Swahili or English) and 0 dev requests equal to a training request. Near
duplicates (token Jaccard at least 0.8 or character similarity at least 0.9 to a training row of
the same language): 35 of 336 Swahili held-out requests (closest row real 32, synthetic 3) and 12
of 336 English ones (all en-real). Reported, not removed, as in v2; compare-night.mjs splits the
results by near duplicate. Held-out tool cases whose Swahili template appears in the training rows:
60 of 327 (56 through real rows); with all scored values seen: 172.

## Compact prompt

Tools written in the system text, one line each (name, every argument with its type and a `*` for
required, one short description), plus the call format on one example. completion() gets no
tools, and the answer is parsed by `parseToolCalls()` of the @qvac/inference 0.26.0 package that
@qvac/sdk 0.26.0 ships (`lib/toolparse.mjs`, loaded read only from the installed SDK), the code the
SDK runs on native tool calls. Measured with BotPsy's tokenizer (`prompt-tokens.json`): system
prompt 358 tokens instead of 1,402 (25.5%), median training row 417 tokens instead of 1,461; the
trainer's contextLength drops from 1,536 to 512 (4 steps of 128 tokens per row instead of 12).
The first version showed the call format with placeholders (TOOL, ARGUMENT, VALUE); the base model
copied them literally on 3 of 10 dev requests, so the format is now shown on one example
("weather in Paris"). Format check (`results/v2/format-check-compact.json`): 13 of 13 checks pass,
including the new check that the prompt BotPsy sees at inference is exactly the start of the
training text.

For a phone app this means the app parses the call itself (or uses the same parser), since the SDK
parses tool calls only when tools are passed natively.
