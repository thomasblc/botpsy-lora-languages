# Training notes

## The first MASSIVE adapter diverged (2026-12-08)

The first full run (325 rows, 2 epochs, lr 1e-4 cosine with 5% warmup, SDK 0.23, default
`batchSize`) produced an adapter that answers every request with a loop such as
`</>\n</\n</>...` (384 tokens, 1.8 s, no tool call). Its files are not in this repository.

### Cause

With the default `batchSize` of 128 tokens and rows of 1,536 tokens, the trainer runs one AdamW step
per 128-token micro-batch: 12 optimizer steps per row. Only the last micro-batch of a row holds
assistant tokens (the supervised span is about 40 tokens at the end of the row), so 11 of the 12
steps see no loss at all and AdamW keeps moving the weights on momentum alone. At lr 1e-4 that
amplified update made the run diverge within the first dozen rows, and it never recovered.

On SDK 0.23 the learning-rate schedule also counted one step per row while 12 steps ran per row, so
the schedule reached its end after about 54 of 325 rows. The addon changelog shipped with SDK 0.26
fixes that schedule bug ("It budgeted one step per sample, but training takes contextLength /
batchSize steps per sample", qvac PR 6114). It does not change the number of optimizer steps per row.

### Evidence

- Per-row training loss, rebuilt from the running mean in the progress stream: 0.36, 0, 0.005, 0.25,
  then 4.8, 9.9, 7.8, 5.5, 3.7, 48.5, 8.5, 25.2, 52.1 for rows 5 to 13, and about 6 per row until
  the end. The final train accuracy was 0.24, the share of `</` tokens in a tool-call answer.
- Same 32 rows, same constant lr 1e-4, one epoch, only the batch setting changed:
  - default `batchSize` (12 steps per row): per-row loss reaches 21.8 by row 8 (median 11.8); the
    adapter outputs nothing (0 tokens) on 10 of 10 held-out cases.
  - `batchSize` = `contextLength` (one step per row, gradient accumulated over the micro-batches):
    per-row loss at most 0.36, median 0.0004.
- On SDK 0.26, the same fixed setting (32 rows, 1 epoch, cosine lr 1e-4): per-row loss median 0.40,
  at most 1.41. The adapter returns a valid, parsed tool call on 10 of 10 held-out cases (25 to 39
  tokens, no loop). After 32 rows the tools are mostly wrong, which is expected at that size.
- Ruled out:
  - Loss masking: `scripts/mask-check.mjs` re-implements the trainer's span search. Only
    `<think>\n\n</think>\n\n<tool_call>...</tool_call><|im_end|>` is supervised, 2.9% of the row.
  - Data format: `scripts/format-check.mjs` passes character for character on SDK 0.23 and 0.26.
    The trainer reads only `role` and `content`, applies the GGUF chat template once, and nothing
    is wrapped twice.
  - Adapter loading: the earlier 16-row smoke adapter loads with `modelConfig.lora` (scale 1.0, no
    scale option) and returns valid calls on 10 of 10 cases.

### Fix

`train.mjs` now sets `batchSize` to `contextLength` and `microBatchSize` to 128 by default
(`--batch row`): one optimizer step per row, and an LR schedule counted in rows that is right on
both SDK versions. `--batch default` reproduces the old behaviour. `train.mjs` also logs the per-row
loss, so a divergence shows within minutes.

### Loss values

On SDK 0.23 the reported loss and accuracy (for example train loss 0.0004 and validation accuracy
1.0 on a 16-row smoke run) do not match the adapters' behaviour, so they are not cited. On 0.26 the
values are plausible. Only evaluation accuracy is reported as a result.

## v2 run, Swahili (2026-12-08, SDK 0.26.0)

- Same fixed setting: `batchSize` = `contextLength` = 1536, `microBatchSize` 128, one optimizer step
  per row, lr 1e-4 cosine with 5% warmup, rank 16, alpha 32, seed 42, 2 epochs, 325 rows, context
  system prompt in every row. `--ctx 1536` was set by hand: the longest row is at most 1,518 tokens
  (an upper bound that includes the generation prompt), and the automatic margin would have rounded
  up to 1,664 (13 steps per row, 8% slower). No row was skipped.
- A checkpoint is saved at the end of each epoch (3,900 steps) and copied to
  `adapters/botpsy-sw-v2-2026-12-08-2047-ep1.gguf`; the final adapter is `-ep2`.
- Smoke test first (32 rows, 1 epoch): per-row loss at most 1.18, median 0.19; the adapter returned
  a parsed tool call on 10 of 10 dev cases.
- Full run: per-row loss first 10 rows 0.92, 1.41, 0.80, 1.63, 0.85, 0.28, 0.86, 0.27, 0.16, 0.003,
  median 0.10, max 1.63, median of the last 10 rows 0.05. No divergence. 71.2 min, peak 3.95 GB
  (process tree), no swap, adapter 24.4 MB.
- Epoch chosen on the MASSIVE dev split (107 cases): epoch 1 26 of 104 tool cases, epoch 2 40 of
  104. Epoch 2 was used on the held-out set.
- The adapter, trained on answers with an empty think block, ignores thinking: with a reasoning
  budget of 512 it wrote reasoning on 3 of 336 requests.
