"""Check the two retained r4 JSON records; this does not run a benchmark."""

import hashlib
import json
import math
import sys
from pathlib import Path


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(path, expected):
    data = Path(path).read_bytes()
    require(hashlib.sha256(data).hexdigest() == expected, f"SHA-256 mismatch: {path}")
    return json.loads(data, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(f"invalid JSON constant: {value}")))


def check(summary, performance):
    require(isinstance(summary, dict) and isinstance(performance, dict), "records must be objects")
    require(summary["total_configurations"] == summary["successful_configurations"] == 1 and summary["failed_configurations"] == 0, "configuration counts disagree")
    require(isinstance(summary["models"], list) and len(summary["models"]) == 1, "expected one summary model")
    model = summary["models"][0]
    require(isinstance(model, dict), "summary model must be an object")
    for key in ("ttft_n", "tpot_n", "e2el_n", "itl_n", "ttft_p50_ms", "itl_p50_ms", "ttft_tail_validity", "itl_tail_validity", "samples", "completed_requests", "failed_requests", "empty_requests", "output_length", "input_length", "input_length_actual", "num_iterations", "itl_kind"):
        require(key in model and key in performance and model[key] == performance[key], f"summary/performance mismatch: {key}")
    require(model["completed_requests"] == 12 and model["failed_requests"] == model["empty_requests"] == 0, "unexpected request outcomes")
    require(model["input_length"] == 128 and model["input_length_actual"] == 167 and model["output_length"] == 16 and model["num_iterations"] == 1, "unexpected recorded serving shape")
    samples = performance["samples"]
    require(isinstance(samples, dict), "samples must be an object")
    for key in ("ttft_ms", "tpot_ms", "e2el_ms", "output_tokens"):
        values = samples[key]
        require(isinstance(values, list) and len(values) == 12 and all(type(x) in (int, float) and math.isfinite(x) and x >= 0 for x in values), f"invalid samples: {key}")
    require(all(x == 16 for x in samples["output_tokens"]) and sum(samples["output_tokens"]) == 192, "output token samples disagree")
    require(all(model[key] == 12 for key in ("ttft_n", "tpot_n", "e2el_n")) and model["itl_n"] == 180 and model["itl_kind"] == "inter_chunk", "sample counts or inter-chunk kind disagree")
    for metric, percentile, valid, required in (("itl", "p50", True, 20), ("itl", "p95", False, 200), ("ttft", "p50", False, 20)):
        entry = model[f"{metric}_tail_validity"][percentile]
        require(entry["valid"] is valid and entry["required_n"] == required and (model[f"{metric}_n"] >= required) == valid, f"inconsistent validity: {metric} {percentile}")
    require(abs(model["itl_p50_ms"] - 82.4345) < 0.000001 and abs(model["ttft_p50_ms"] - 299.91275) < 0.000001, "unexpected reported P50")


def main():
    require(len(sys.argv) == 3, "usage: python check_gbench_r4.py SUMMARY_JSON PERFORMANCE_JSON")
    summary = load(sys.argv[1], "2ee836f35fb895b64fa00a99d9923d44ed6a728a93a32cf132d9ac2245c706c9")
    performance = load(sys.argv[2], "b511b20388135b8ddf77fb90dbc1e87c1b808711202648a906b60cd676bb5ba0")
    check(summary, performance)
    print("r4 serving records consistent: inter-chunk P50 valid; TTFT P50 and inter-chunk P95 unavailable. No baseline or acceptance established.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, IndexError) as error:
        print(f"r4 check failed: {error}", file=sys.stderr)
        sys.exit(1)
