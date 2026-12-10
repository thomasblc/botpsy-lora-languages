# Night run, Amharic: data notes

Prepared 2026-12-09, before any training or held-out run. Goal: one BotPsy-0.8B LoRA adapter that
acts on Amharic requests with no translator on the phone, with the recipe of the Swahili night run
(`results/v2/night/DATA-NOTES.md`). The translator (TranslatePsy-AfriSLM-0.8B Q8_0) is used only
offline, to make training rows. Builder: `scripts/build-night.mjs --locale am-ET --target 400
--en-share 0.2 --no-tool 40`, then `scripts/cap-night.mjs --locale am-ET --max-tokens 480` (final run: 608, see below); stats:
`build-stats.json`; leakage checks: `overlap-check.json`; hand-check sample: `handcheck-sample.md`.

The experimenter does not read Amharic. Everything below that depends on the meaning of an Amharic
sentence was checked by translating it back to English with the same model and comparing with the
original English, plus the experimenter's partial reading of Ge'ez script (not a speaker).

## Training mix

| Source | Fit rows | Share | How |
|---|---|---|---|
| am-real | 1,660 | 42.2% | every am-ET MASSIVE train row that passes the v2 filters (1,980: three judges, one tool call, duplicates removed), minus 199 kept for validation and 121 over the length cap |
| am-synthetic | 1,415 | 35.9% | en-US MASSIVE train rows translated into Amharic offline (below); 72 more dropped by the length cap |
| en-real | 827 | 21.0% | en-US MASSIVE train rows, 64 per tool (59 for web_search) |
| am-no-tool | 36 | 0.9% | am-ET general_joke train requests, plain-text reply, no call; 4 more dropped by the length cap |
| Total | 3,938 | | validation: 189 real Amharic rows (10 dropped by the length cap), loss only |

Amharic rows per tool in the fit set (real plus synthetic): get_weather 394, list_events 394,
play_music 394, web_search 347, send_email 253, create_event 197, read_email 196, get_route 192,
get_time 189, get_news 160, find_recipe 145, play_radio 113, set_alarm 101. Balancing rule, as in
Swahili: synthetic rows fill each tool up to 400 Amharic rows; real rows are all kept (before the
length cap). The English share moved from 20.0% to 21.0% because the cap removed only Amharic rows.

Every row carries `source` (am-real, am-synthetic, en-real, am-no-tool) in `train_fit.jsonl`,
`val.jsonl` and `train.jsonl` (which also keeps the English source and the MASSIVE annotation of
each synthetic row). The v2 Amharic adapter used 325 real rows (15.6% on the held-out).

## Length cap and context length

Every row was measured with BotPsy's tokenizer and chat template (`data/night-am-ET/row-tokens.json`,
promptTokens of a 1-token completion, an upper bound). Ge'ez script costs more tokens than Swahili:

| Rows | Median | p90 | p95 | Max |
|---|---|---|---|---|
| All 4,334 (fit and validation) | 436 | 467 | 480 | 774 |
| am-real | 441 | 470 | 486 | 552 |
| am-synthetic | 440 | 469 | 480 | 774 |
| en-real | 407 | 420 | 424 | 450 |
| am-no-tool | 456 | 471 | 485 | 488 |

Swahili for comparison: median 412, max 524, 5 rows over 480.

| contextLength | Longest row allowed | Steps of 128 tokens per row | Rows kept | Rows dropped (by source) |
|---|---|---|---|---|
| 512 | 480 | 4 | 95.2% | 207 (am-real 131, am-synthetic 72, am-no-tool 4) |
| 640 | 608 | 5 | 99.9% | 3 (am-synthetic 3) |
| 768 | 736 | 6 | 100.0% | 1 (am-synthetic 1) |
| 1024 | 992 | 8 | 100% | 0 |

Rule set before measuring: keep contextLength 512 if at least about 95% of the rows fit in 480
tokens. 95.2% fit, so the prepared data is capped at 480 (contextLength 512, 4 steps per row) and
207 rows are dropped. The drop is not spread evenly: by tool, create_event 88, web_search 56,
send_email 13, set_alarm 9, list_events 7, play_music 6, get_weather 6, get_news 5, get_route 5,
no_tool 4, read_email 3, play_radio 3, find_recipe 2. Those are the tools whose call repeats a long
part of the request (an event title, the whole question for web_search), so create_event keeps 197
Amharic rows instead of 280 and web_search 347 instead of 400. The held-out set has 30 create_event
and 39 web_search cases. The alternative, contextLength 640 (`MAX_TOKENS=608`), keeps 99.9% of the
rows for 25% more training time. The final run used
contextLength 640 (`MAX_TOKENS=608`, the default for am-ET in `run-night.sh`): 3 rows dropped,
4,132 fit rows. The tables below describe the 480 cap and are kept as prepared; the trained mix is
in `COMPARE.md` (Data and Training).

## Synthetic Amharic: method

1. `scripts/translate-train.mjs --locale am-ET`: the same 2,828 en-US MASSIVE train rows as for
   Swahili (rows whose intent maps to one of the 13 tools; 2 rows equal to an English held-out
   request skipped) are translated en to am with TranslatePsy-AfriSLM-0.8B Q8_0 through the SDK's
   `translate()` (`to: 'am'`, which the SDK maps to amh_Ethi, "Amharic" in the model card prompt;
   deterministic decoding). Every distinct slot value that becomes a tool argument (1,253 values) is
   also translated on its own. 450 s in total, median 125 ms per sentence (Swahili 56 ms), peak
   1.66 GB. Only the train split is read. Cache: `data/night-am-ET/translated/en-am-afrislm-0.8b-q8*.jsonl`.
2. `scripts/build-night.mjs --locale am-ET` keeps a row only if, for every argument, the value
   translated alone (or the original English value) is found in the translated sentence. Amharic
   glues prepositions and endings to the word, so the Swahili word-for-word rule would drop almost
   every place, recipient and sender. `lib/align-am.mjs` (tests: `scripts/test-align-am.mjs`, 23
   cases) matches whole words with these allowances, each with its reason:
   - Ethiopic homophone letters folded as the scorer does (ሐ ኀ to ሀ, ሠ to ሰ, ዐ to አ, ፀ to ጸ), so
     አሥራ matches አስራ
   - the first word may carry up to two glued prefixes: በ at, ለ for, የ of, ከ from, ስለ about, እንደ
     like, ወደ to, እስከ until, ከነ with ("moscow" ሞስኮ is found in በሞስኮ "in Moscow"); the colloquial
     እ "at" is not allowed, because it would make ንግድ "business" match እንግዳ "guest"
   - the last word may end in up to three ending syllables (object ን, definite ው ዋ ቱ, plural ዎች
     ኦች, possessive ዬ ህ ሽ ቸው ችን, also/and ም ና ስ, ordinal ኛ), and its last syllable may change
     vowel only when it is a vowelless consonant and only to the vowels those endings bring (ቤት to
     ቤቱ, ቤቶች); words of one syllable never take an ending, so a short value cannot match the start
     of an unrelated word
   - middle words of a value must match exactly
   - ይህ "this" also matches ዚህ after a prefix (የዚህ ሳምንት "of this week")
   - the bare form of a value that came out inflected on its own, and a value of several words
     written as one word (ስፖርት ኔት = ስፖርትኔት), are also tried
   The gold argument is the whole words of the sentence, prefixes and endings included (በሞስኮ, not
   ሞስኮ). The real am-ET annotations mostly do the same (`[place_name : በአዳማ]`, `[relation :
   ለእናቴ]`, `[artist_name : የቴዲ አፍሮን]`), and the scorer folds a single-letter prefix and
   ending (`lib/canon.mjs`), so a prediction with or without them scores the same. For times, a
   period-of-day word just before the span (ከጠዋቱ "in the morning", ከሰዓት በኋላ, ከምሽቱ) and an hour
   word or am/pm just after it (ሰዓት, ኤ. ኤም.) are added, as in the am-ET annotations.
3. Names (person, artist, song, station, email address): Swahili kept them only as written. Amharic
   always respells a name in Ge'ez script, so a name is kept when its Ge'ez form, romanized
   (`lib/romanize-am.mjs`), has a consonant skeleton at least 60% similar to the English one (ካሪ
   ጆቤ for "kari jobe" passes; ልዑል "prince" for the artist Prince, እውነተኛ ፍቅር for the song "true
   love", ሞኝ ፓንክ "fool punk" for Daft Punk fail). Station numbers written as Amharic number words
   pass (the am-ET annotations do the same: `[radio_name : ዘጠና ሰባት ነጥብ አንድ]`).
4. Other drops, as in Swahili: empty or multi-line output; untranslated (more than 70% of the words
   are the English ones, or more than half of the letters Latin); length ratio outside 0.3 to 2
   (characters of Amharic per character of English: a Ge'ez character is a syllable, median 0.71,
   1st percentile 0.42, 99th 1.17); a word repeated 4 times; a request equal to a held-out or dev
   request; a duplicate of another training request (any source). Held-out, dev and duplicate
   comparisons use the homophone fold too.

## Synthetic Amharic: survival

1,982 of 2,828 translated rows survived (70.1%; Swahili 66.9%); 1,487 were selected for the mix
(511 new requests whose Amharic twin is not a real training row, 976 second renderings of a
request whose human Amharic twin is also in training), 1,415 after the length cap.

| Tool | Survived | Rate | Swahili |
|---|---|---|---|
| web_search (no argument to check) | 533/544 | 98.0% | 96.3% |
| get_time | 121/137 | 88.3% | 79.6% |
| read_email | 102/127 | 80.3% | 89.8% |
| get_weather | 261/332 | 78.6% | 77.4% |
| get_route | 100/128 | 78.1% | 76.6% |
| list_events | 207/289 | 71.6% | 52.9% |
| send_email | 133/193 | 68.9% | 75.6% |
| find_recipe | 80/126 | 63.5% | 69.0% |
| get_news | 82/135 | 60.7% | 55.6% |
| play_music | 171/348 | 49.1% | 56.3% |
| set_alarm | 42/97 | 43.3% | 57.7% |
| create_event | 105/254 | 41.3% | 23.6% |
| play_radio | 45/118 | 38.1% | 13.6% |
| All rows with an argument | 1,449/2,284 | 63.4% | 59.9% |

Drop reasons (846 rows): an argument value not found in the sentence 685 (event_name 133,
time 88, radio_name 60, date 58, artist_name 57, place_name 52, news_topic 49, song_name 45,
food_type 44, relation 39, person 29, music_genre 23, email_address 6, time_zone 2); a name
translated instead of respelled 42 (song_name 16, artist_name 11, radio_name 10, person 5);
duplicate of another training request 91; untranslated 25; length ratio 2; equal to a held-out
request 1.

The one collision: the en-US train row "is it supposed to rain tomorrow" (massive-4627) came out
as ነገ ዝናብ ይዘንባል? ("will it rain tomorrow?"), word for word the am-ET held-out request
massive-348. Dropped.

How the 1,531 gold values of the selected rows were found: the translated value word for word 625
(41%), with a glued prefix or ending 834 (54%), its bare form 52, the original English value 15,
written as one word 5. Most affix matches are a preposition on a place, a recipient or a sender
(በሲድኒ, ለእህቴ, ከአለቃዬ).

## Hand check by back-translation

The seeded sample in `handcheck-sample.md`: 20 of the 1,487 selected rows and 10 dropped
candidates, each Amharic text and each gold argument translated back to English by the same model
(`scripts/backtranslate-night.mjs`). A row is "good" when the back-translation says what the call
does and the arguments back-translate to the right words. The back-translation is a second pass
through the same 0.8B model: it can hide an error (both directions wrong in the same way) or invent
one; read the counts as an estimate.

Selected rows (final sample):

| Verdict | Rows | Which |
|---|---|---|
| Good | 18 | 1 to 16, 19, 20 |
| Borderline | 2 | 17 ("should I bring extra water today" became a statement, "I have to bring more water today"; the call is right), 18 ("to my husband" became ለባልዎ "to your husband"; recipient word right, possessive wrong) |
| Wrong | 0 | |

A first sample of 20, drawn before the last two rules (names respelled, words joined) were added,
gave 16 good, 3 borderline, 1 wrong. 18 of its rows are still in the final mix: 15 good, 2
borderline (8678 "reschedule meeting" became an infinitive, "transferring the meeting to another
time"; 9070 "in fifteen" became "in fifteen years", the call itself is right), 1 wrong (7733 "wake
me up every weekday at seven am" became በየሳምንቱ ሰባት ሰዓት ላይ ትንፍህኝ, back-translated "I pray seven
times a week": the verb is not an Amharic word, the request no longer asks for an alarm). Its
song row 5000 ("true love" translated as a phrase) is now dropped by the name rule. Over the 38
distinct checked rows that are in training: 33 good, 4 borderline, 1 wrong.

Dropped candidates (final sample): 7 rightly dropped (the value is lost or changed in the sentence:
"play that funky music" became "that funny music", the song "love" disappeared, "i heart radio"
became "bed music radio", "pot roast" became "sugar cane", "kiss concert" became a garbled name,
"rock station" became "quarry", "ninety eight point seven" lost its "point"), 3 good sentences lost
because the value translated alone did not match (Pink Floyd respelled in the sentence but "pink"
translated alone; Seal respelled in the sentence but translated as "signature" alone; "five p. m."
alone came out as "five in the morning").

Observations:

- Clock times carry the Ethiopian clock problem Swahili had: "seven am" becomes ሰባት ሰዓት and "two
  p. m." ከምሽቱ ሁለት ሰዓት; on the Ethiopian clock (hours counted from 6 am) ሰባት ሰዓት is 1 pm or
  1 am and ከምሽቱ ሁለት ሰዓት is 8 pm. The gold copies the words of the request, so the rows stay
  consistent (copying, not clock conversion, which is what the scorer expects: the held-out gold
  is the user's own words), but these requests do not mean the time the English said. The real
  am-ET rows often write ኤ. ኤም. or ፒ. ኤም. instead. set_alarm keeps only 42 synthetic rows.
- Month names are mapped to Ethiopian months (March to መጋቢት, June to ሰኔ), which do not line up
  with the Gregorian months (መጋቢት starts around 10 March). Consistent copying again, not a date
  conversion.
- Some genre and topic words are translated by meaning, which is acceptable for a genre ("gospel"
  as የወንጌል) but not always the usual word ("metal" as ብረት, the material).
- MASSIVE's own label noise carries over ("sunday" alone as get_weather, "should I bring extra
  water" as get_weather); it is in the real rows too.

## English rows

827 en-US train rows (21.0% of the mix after the cap), balanced by tool, preferring ids not used
as an Amharic row, excluding any request equal to an English held-out or dev request.

## No-tool rows

40 am-ET general_joke train requests that pass the judges and the overlap rules (43 available),
each with a plain-text riddle reply and no call; 36 remain after the length cap. The replies were
not written in Amharic by anyone: four riddles were written in English by the experimenter (`lib/night.mjs`
AM_REPLIES_EN, chosen because their answer does not rest on a pun: an egg, a shadow, a towel, your
age) and machine-translated by TranslatePsy-AfriSLM-0.8B. The translator rendered "Riddle:" three
ways (ጥያቄ "question", እብድ ጥያቄ "crazy question", እንቆቅልሽ "riddle"); the label was set to its own
እንቆቅልሽ on all four, the only edit made by hand, by a non-native speaker. Back-translations (in
`handcheck-sample.md`) match the four English riddles; the second one came back as "I follow you
wherever you go", a back-translation slip (the Amharic ይከተለኛል is "it follows me"). Purpose, as in
Swahili: an adapter that calls a tool on every request scores 0/9 on the held-out joke requests.

## Leakage and overlap

`scripts/check-overlap-night.mjs --locale am-ET`, every source included: all training rows come
from MASSIVE train splits; 0 MASSIVE ids shared with the held-out set or the am-ET and en-US dev
sets; 0 held-out requests (Amharic or English) and 0 dev requests equal to a training request
(after normalisation and the homophone fold); the one synthetic collision was removed at build
time (above). Near duplicates (token Jaccard at least 0.8 or character similarity at least 0.9 to a
training row of the same language): 11 of 336 Amharic held-out requests (closest row real 9,
synthetic 2: get_time 5, get_weather 4, set_alarm 2) and 11 of 336 English ones (all en-real).
Reported, not removed, as in Swahili (35 Swahili near duplicates). Seen vs unseen, the 327 held-out
tool cases against the Amharic training rows: template seen 48 (40 through real rows), unseen 279;
all scored values seen 132, some unseen 156, no scored value 39 (web_search).

## Compact prompt

The same compact prompt as the Swahili night run (`lib/format.mjs`, format check 13/13,
`results/v2/format-check-compact.json`); it is language-independent. Amharic rows are longer in
tokens (above), not different in format.
