# Data licence

The code in this repository is under Apache 2.0 (`LICENSE`). The data is not.

## MASSIVE

Every request, slot value and annotation under `data/` and in the per-case files under `results/`
comes from, or is derived from, Amazon MASSIVE 1.1:

- MASSIVE: A 1M-Example Multilingual Natural Language Understanding Dataset with 51
  Typologically-Diverse Languages. Jack FitzGerald, Christopher Hench, Charith Peris, Scott
  Mackie, Kay Rottmann, Ana Sanchez, Aaron Nash, Liam Urbach, Vishesh Kakarala, Richa Singh,
  Swetha Ranganath, Laurie Crist, Misha Britan, Wouter Leeuwis, Gokhan Tur, Prem Natarajan. 2022.
  arXiv:2204.08582. https://github.com/alexa/massive
- Licence: CC BY 4.0, Copyright Amazon.com Inc. or its affiliates.
- MASSIVE is built from SLURP (Bastianelli et al., EMNLP 2020), also CC BY 4.0.

What I changed: MASSIVE intents were mapped to 13 tool calls and slot values to their arguments
(`lib/massive.mjs`, `docs/DATA.md`); rows were filtered and sampled; each training row is written in
BotPsy-0.8B's chat format. The synthetic rows (`source: sw-synthetic` and `am-synthetic`) are
en-US MASSIVE train requests machine-translated into Swahili or Amharic by TranslatePsy-AfriSLM-0.8B.
The 40 no-tool replies per language are short riddles I wrote (the Amharic ones machine-translated).
This derived data is released under CC BY 4.0 too, with the attribution above.

## Models

- BotPsy-0.8B (https://huggingface.co/qvac/BotPsy-0.8B): Apache 2.0. The adapters in the Release are
  derived from it and are released under Apache 2.0.
- TranslatePsy-AfriSLM-0.8B (https://huggingface.co/collections/qvac/translatepsy-afrislm): used
  offline to translate training rows and, in the translate-first baseline, held-out requests. Its
  outputs are in `data/night*/translated/` and `data/translated/`. Check its model card for its terms.
