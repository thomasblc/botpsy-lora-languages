# Translate first: hand check of the translations

Checked by the experimenter (not a native speaker of Swahili or Amharic) on 2026-12-09: 20
held-out requests per language, every 16th case, the same MASSIVE ids in every language. The full
sample, with every translation side by side and the en-US twin, is in `SAMPLES.md`
(`node scripts/translate-sample.mjs`). A translation is counted "fine" when a tool-calling model
reading it has what it needs: the intent and every argument with its meaning kept.

| Language, translator | Fine | Borderline | Wrong for the tool call |
|---|---|---|---|
| Swahili, TranslatePsy-AfriSLM-0.8B Q8_0 | 12 | 0 | 8 |
| Swahili, TranslatePsy-AfriSLM-2B Q8_0 | 14 | 0 | 6 |
| Amharic, TranslatePsy-AfriSLM-0.8B Q8_0 | 10 | 3 | 7 |
| Amharic, TranslatePsy-AfriSLM-2B Q8_0 | 12 | 2 | 6 |
| Spanish, Bergamot es-en | 15 | 2 | 3 |

No output was empty, none was left in the source script, and none ran on (3 Amharic outputs of
the 0.8B are more than 2.5 times the source length in characters, which is normal for Ethiopic to
Latin).

## Swahili

- Swahili clock times are the main failure. Swahili counts hours from 6 am, so "saa moja asubuhi"
  is 7 am and "saa nane alasiri" is 2 pm. The 0.8B translates the hour number literally: "saa moja
  asubuhi" becomes "1:00 am", "saa kumi na mbili na nusu" (6:30) becomes "twelve and a half", "saa
  nane alasiri" becomes "8 pm". 4 of the 4 clock times in the sample are wrong. Over the whole
  held-out set, 0 of the 27 cases with a time argument are right through the 0.8B pipeline and 3
  through the 2B (the Swahili adapter gets 8 of 27). The 2B gets "saa moja asubuhi" right
  ("7 a.m.") but not the others in the sample.
- Names are mostly kept as written (justin muturi, bakari, awilo longomba, pittsburgh), but a name
  that is also a Swahili word is translated: "juma" becomes "the week", "bahati" becomes "luck",
  "fadhili williams" becomes "kindness williams", "sauti sol" becomes "sound sol", the song
  "kristina dada" becomes "kristina sister". Word-for-word survival of name and place values (to,
  sender, place, destination, artist, song, station): 57 of 132 for the 0.8B, 69 of 132 for the 2B
  (`survival.json`). That count is a lower bound: correct translations of a place ("mji huu" to
  "this city", "pasifiki" to "pacific") also count as not kept.
- One question changed meaning: "ni saa ngapi huko dallas texas" (what time is it in Dallas) became
  "how many hours are there in dallas texas" with the 0.8B; the 2B gets it right.
- Radio numbers: "mia tisa na tisini na tisa f.m." (999 FM) became "99.999 f.m." (0.8B) and
  "Ninety-nine and ninety-nine f.m." (2B).

## Amharic

- Weaker than Swahili. Short commands without context are often misread: "ሐሙስ በሰባት ኤ. ኤም.
  መቀስቀሻ ያዘጋጁ" (set a wake-up alarm Thursday at seven am) became "Prepare a seven-minute
  prayer on Thursday" (0.8B) and "Prepare a seven-day meal plan for Thursday" (2B).
- Names and places are often mangled: singer Eyob Mekonnen and his song "Yene Konjo" became "Iob's
  officer says my beautiful play"; Bahir Dar became "sea level" (0.8B; the 2B writes "Bahar Dar");
  "ሳራ ዮሃንስ" (Sara Yohannes) became "Sarah Hughes" (0.8B) and "Sarah Johans" (2B); "ታገሰ" (the
  name Tagese, which also means "was patient") became "Thank you for your patience", losing the
  reply-to-email request.
- Times with "ኤ.ኤም." or "ፒ.ኤም." written out come through ("Set up a two-PM alarm", "six thirty
  A.M."), so Amharic alarms do better than Swahili ones through the pipeline (8 of 27 time cases
  right with the 0.8B).
- Radio numbers: "ዘጠና ሰባት ነጥብ አንድ" (97.1) became "Nineteen-seventeen point one" with the 0.8B;
  the 2B gets "Ninety-seven point one".
- Questions are sometimes turned into statements ("I have a birthday party scheduled" for "do I
  have a birthday party reminder").

## Spanish (Bergamot)

- Fluent and mostly faithful; names and places are kept (juan, robert castro, cáceres, barcelona).
- Systematic: "poner" / "pon" (play, set) is translated as "put": 21 of the 48 music and radio
  requests say "put" ("put the michael jackson song"), 12 say "play". BotPsy then often answers
  with a question or the wrong tool: 12 of 48 play_music and play_radio cases are right through
  the pipeline (either gold).
- Some names are dropped or translated: "me ha enviado juan un correo electrónico" became "He sent
  me an email"; "extremadura" became "extreme hard", "ciudad real" became "real city", the band "el
  barrio" became "the neighborhood". Word-for-word survival of name and place values: 70 of 132
  (same lower-bound caveat: "sevilla" to "Seville" counts as not kept).
- "pon alerta para las dos de la tarde" (set an alert for two pm) became "Be alert for two in the
  afternoon", which loses the command.

## What this means for the scores

- The en gold column undercounts the pipeline whenever MASSIVE's translators localised a name or a
  place (Swahili "juma" against English "john"): the pipeline keeps "juma" and fails. The either
  column counts those as right. For Swahili this moves the 0.8B pipeline from 23.2% to 30.3%; for
  Spanish from 25.1% to 34.3%; for Amharic from 18.7% to 19.0% (Amharic names rarely survive
  translation in a form that matches either gold).
- Against BotPsy on the human English twins with the same prompt (49.2%), the pipeline loses most
  where the translator changes the call: Swahili times, Amharic names and short commands, Spanish
  "put".
