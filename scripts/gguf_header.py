"""Read a GGUF header without loading the model.

Prints the architecture, general.file_type, context length and a few tokenizer
keys, and can write tokenizer.chat_template to a file.

Usage:
  python3 -I scripts/gguf_header.py <model.gguf> [--template-out path]
"""
import json
import struct
import sys

FILE_TYPES = {0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0", 8: "Q5_0",
              9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M", 13: "Q3_K_L",
              14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M", 18: "Q6_K",
              32: "BF16", 36: "TQ1_0", 37: "TQ2_0"}
# Gates of the SDK finetune() (llm-llamacpp addon): quant first, then architecture.
FINETUNE_QUANTS = {0, 1, 2, 7, 36, 37}
FINETUNE_ARCHS = {"qwen3", "qwen35", "qwen35moe", "gemma3", "gemma4", "bitnet"}


def read_header(path):
    scalar = {0: "<B", 1: "<b", 2: "<H", 3: "<h", 4: "<I", 5: "<i", 6: "<f",
              7: "<?", 10: "<Q", 11: "<q", 12: "<d"}
    size = {k: struct.calcsize(v) for k, v in scalar.items()}
    out = {}
    with open(path, "rb") as f:
        if f.read(4) != b"GGUF":
            raise SystemExit("not a GGUF file")
        _version, _n_tensors, n_kv = struct.unpack("<IQQ", f.read(20))

        def read_str():
            (n,) = struct.unpack("<Q", f.read(8))
            return f.read(n).decode("utf-8", "replace")

        for _ in range(n_kv):
            key = read_str()
            (vtype,) = struct.unpack("<I", f.read(4))
            if vtype == 8:
                value = read_str()
            elif vtype == 9:
                etype, n = struct.unpack("<IQ", f.read(12))
                if etype == 8:
                    for _ in range(n):
                        read_str()
                else:
                    f.read(size[etype] * n)
                value = f"<array of {n}>"
            else:
                (value,) = struct.unpack(scalar[vtype], f.read(size[vtype]))
            out[key] = value
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    path = sys.argv[1]
    kv = read_header(path)
    arch = kv.get("general.architecture")
    ftype = kv.get("general.file_type")
    report = {
        "file": path.split("/")[-1],
        "general.name": kv.get("general.name"),
        "general.architecture": arch,
        "general.file_type": ftype,
        "file_type_name": FILE_TYPES.get(ftype, "unknown"),
        "context_length": kv.get(f"{arch}.context_length"),
        "block_count": kv.get(f"{arch}.block_count"),
        "tokenizer.ggml.model": kv.get("tokenizer.ggml.model"),
        "has_chat_template": "tokenizer.chat_template" in kv,
        "finetune_quant_gate": ftype in FINETUNE_QUANTS,
        "finetune_arch_gate": arch in FINETUNE_ARCHS,
    }
    print(json.dumps(report, indent=2))
    if "--template-out" in sys.argv:
        dest = sys.argv[sys.argv.index("--template-out") + 1]
        with open(dest, "w", encoding="utf-8") as fh:
            fh.write(kv.get("tokenizer.chat_template", ""))
        print(f"chat template written to {dest}")


if __name__ == "__main__":
    main()
