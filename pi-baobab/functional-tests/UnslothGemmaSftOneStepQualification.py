"""Review-only one-step SFT qualification runner; do not run without an allowlisted host slot."""
import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import sys
import time
import traceback

BASE_FILES = (
    'config.json', 'generation_config.json', 'model.safetensors.index.json',
    'model-00001-of-00002.safetensors', 'model-00002-of-00002.safetensors',
    'special_tokens_map.json', 'tokenizer.json', 'tokenizer.model', 'tokenizer_config.json',
)
ALLOWED_SNAPSHOT_ENTRIES = set(BASE_FILES) | {'gemma-2b.gguf'}  # known mismatching GGUF remains excluded from loading
VERSIONS = ('unsloth', 'unsloth_zoo', 'torch', 'transformers', 'peft', 'trl', 'accelerate', 'datasets', 'bitsandbytes')
BASE_REVISION = '9cf48e52b224239de00d483ec8eb84fb8d0f3a3a'
PINNED_BASE_PATH = r'F:\Users\Akash\Documents\huggingface\hub\models--google--gemma-2b\snapshots\9cf48e52b224239de00d483ec8eb84fb8d0f3a3a'
CACHE_ENV = ('HF_HOME', 'HUGGINGFACE_HUB_CACHE', 'TRANSFORMERS_CACHE', 'HF_DATASETS_CACHE',
             'TORCH_HOME', 'TRITON_CACHE_DIR', 'TORCHINDUCTOR_CACHE_DIR', 'UNSLOTH_COMPILE_LOCATION',
             'XDG_CACHE_HOME', 'TEMP', 'TMP')
PINNED_SHA256 = {
    'config.json': '4D8C4B061FAD0E3F51DF4F8501873531A4D9FC5B70A7B09E2231D18A12AD7D27',
    'generation_config.json': 'C89F77C237D7BC5EFA9931A84AD7DD4503ADF229DD9EA78DDD1D629F3DFB5BDF',
    'model.safetensors.index.json': '1B32948684E244670C6D7C9A9DC723BCE5D4B2B34319879C9C1844A0CBF1A15A',
    'model-00001-of-00002.safetensors': '98CAAD07F1E1D17FEDE7734906D6881D4CB231E1D0CD2EBCF7FC8A6317EEE4D6',
    'model-00002-of-00002.safetensors': '3342A2F7DB857BC9873C699EEF1416EB2B320603E5E042A6F7736689B26382CB',
    'special_tokens_map.json': 'BAEC30EA10906F16ADB8C18AF7A34023002C1746542612B8B41C9F09E1351351',
    'tokenizer_config.json': 'D1CC6E515E5900205FCC07B62FD16503BBFF92B9C2C22BED56FD64400402FBB5',
    'tokenizer.json': 'C15EB04BC5AD609FB26533E8525302C5640A945E5F67F65B7C849900ACDA7D99',
    'tokenizer.model': '61A7B147390C64585D6C3543DD6FC636906C9AF3865A5548F27F31AEE1D4C8E2',
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(8 * 1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def snapshot(base: Path) -> dict[str, str]:
    entries = {path.name for path in base.iterdir()}
    missing = set(BASE_FILES) - entries
    unexpected = entries - ALLOWED_SNAPSHOT_ENTRIES
    if missing or unexpected:
        raise RuntimeError(f'Unexpected/missing snapshot entries; missing={sorted(missing)}, unexpected={sorted(unexpected)}')
    result = {}
    for name in BASE_FILES:
        path = base / name
        if not path.is_file():
            raise RuntimeError(f'Missing pinned model/tokenizer file: {name}')
        actual = sha256(path)
        if actual.upper() != PINNED_SHA256[name]:
            raise RuntimeError(f'Pinned payload digest mismatch before/after use: {name}')
        result[name] = actual.upper()
    return result


def canonical_gpu_uuid(value: object) -> str:
    if not isinstance(value, str):
        raise RuntimeError(f'GPU UUID is unavailable or unsupported: {type(value).__name__}')
    normalized = value.strip().lower()
    if normalized.startswith('gpu-'):
        normalized = normalized[4:]
    if not (re.fullmatch(r'[0-9a-f]{32}', normalized) or
            re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', normalized)):
        raise RuntimeError('GPU UUID does not use a recognized canonical 128-bit UUID form.')
    return normalized.replace('-', '')


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--model-path', required=True)
    parser.add_argument('--run-root', required=True)
    parser.add_argument('--expected-gpu-name', required=True)
    parser.add_argument('--approved-gpu-uuid', required=True)
    args = parser.parse_args()
    base = Path(args.model_path).resolve(strict=True)
    root = Path(args.run_root).resolve(strict=True)
    if base == root or base.is_relative_to(root) or root.is_relative_to(base):
        raise RuntimeError('Run root must be disjoint from the pinned base snapshot.')
    if base != Path(PINNED_BASE_PATH).resolve(strict=True) or base.name != BASE_REVISION:
        raise RuntimeError(f'Unexpected model snapshot path or revision: {base}')
    output = root / 'candidate-adapter'
    receipt = root / 'qualification-result.json'
    if output.exists() or receipt.exists():
        raise RuntimeError('Run output collision; refusing to overwrite evidence or candidate.')
    if sys.executable.lower() != r'c:\users\akash\.unsloth\studio\unsloth_studio\scripts\python.exe':
        raise RuntimeError(f'Unexpected interpreter: {sys.executable}')
    if Path.cwd().resolve() != root:
        raise RuntimeError('Working directory must be the unique run root assigned by the outer launcher.')
    if os.environ.get('CUDA_VISIBLE_DEVICES') != args.approved_gpu_uuid:
        raise RuntimeError('CUDA_VISIBLE_DEVICES does not match Main-approved GPU UUID.')
    expected_gpu_uuid = canonical_gpu_uuid(args.approved_gpu_uuid)
    cache_paths = {}
    for key in CACHE_ENV:
        value = os.environ.get(key)
        if not value:
            raise RuntimeError(f'Outer launcher did not set isolated cache/temp path {key}.')
        path = Path(value).resolve(strict=True)
        if not path.is_dir() or not path.is_relative_to(root):
            raise RuntimeError(f'{key} is not an existing directory under the unique run root.')
        cache_paths[key] = str(path)
    required_environment = {
        'HF_HUB_OFFLINE': '1', 'TRANSFORMERS_OFFLINE': '1', 'HF_DATASETS_OFFLINE': '1',
        'HF_HUB_DISABLE_TELEMETRY': '1', 'TOKENIZERS_PARALLELISM': 'false',
    }
    if any(os.environ.get(key) != value for key, value in required_environment.items()):
        raise RuntimeError('Outer launcher must establish offline/telemetry environment before Python starts.')

    record = {
        'scope': 'synthetic-method-proof-only', 'status': 'started', 'started_unix': time.time(),
        'python': sys.version, 'python_executable': sys.executable,
        'base_path': str(base), 'base_snapshot_revision': BASE_REVISION,
        'known_dependency_status': 'pip_check_ok=false (recorded click issue); SFT-path impact unknown',
        'runner_sha256': sha256(Path(__file__).resolve()),
        'cache_roots_precreated_by_outer_launcher': cache_paths,
        'packages': {}, 'approved_gpu_uuid': args.approved_gpu_uuid, 'device': {},
        'dataset': {'kind': 'synthetic-authored', 'train_count': 2, 'heldout_count': 1, 'used_for_eval': False},
        'config': {'method': 'SFT', 'max_steps': 1, 'batch_size': 1, 'gradient_accumulation_steps': 1,
                   'max_length': 128, 'lora_rank': 8, 'lora_alpha': 16, 'seed': 42,
                   'packing': False, 'precision': '4-bit base; compute dtype selected by Unsloth'},
        'base_sha256_before': None, 'base_sha256_after': None, 'base_integrity_status': 'not-verified',
        'train_result': None, 'candidate_files': {},
        'not_run': {'conversion': True, 'inference_adapter_load': True, 'evaluation': True, 'rollback': True},
    }
    exit_code = 1
    try:
        record['packages'] = {name: importlib.metadata.version(name) for name in VERSIONS}
        record['base_sha256_before'] = snapshot(base)
        from unsloth import FastLanguageModel  # import before TRL so Unsloth patches its trainer path
        import torch
        from datasets import Dataset
        from trl import SFTConfig, SFTTrainer

        if not torch.cuda.is_available() or torch.cuda.device_count() != 1:
            raise RuntimeError('Expected exactly one Main-approved visible CUDA device.')
        props = torch.cuda.get_device_properties(0)
        if args.expected_gpu_name != props.name:
            raise RuntimeError(f'Visible device mismatch: {props.name}')
        observed_gpu_uuid = canonical_gpu_uuid(getattr(props, 'uuid', None))
        if observed_gpu_uuid != expected_gpu_uuid:
            raise RuntimeError('Observed PyTorch GPU UUID does not match Main-approved UUID.')
        record['device'] = {'name': props.name, 'capability': list(torch.cuda.get_device_capability(0)),
                            'total_memory_bytes': props.total_memory, 'visible_device_count': torch.cuda.device_count(),
                            'approved_uuid_canonical': expected_gpu_uuid,
                            'observed_uuid_canonical': observed_gpu_uuid}

        # Synthetic authored strings are method smoke inputs, not approved scoped data.
        train_rows = [
            {'text': 'Synthetic task: write the number after 2. Answer: 3.'},
            {'text': 'Synthetic task: write the number after 4. Answer: 5.'},
        ]
        heldout_rows = [{'text': 'Synthetic heldout task: write the number after 6. Answer: 7.'}]
        record['dataset']['examples'] = [
            {'id': f'synthetic-train-{i}', 'split': 'train', 'source_kind': 'synthetic-authored',
             'text_sha256': hashlib.sha256(row['text'].encode()).hexdigest()}
            for i, row in enumerate(train_rows, 1)
        ] + [
            {'id': 'synthetic-heldout-1', 'split': 'heldout-not-used', 'source_kind': 'synthetic-authored',
             'text_sha256': hashlib.sha256(row['text'].encode()).hexdigest()}
            for row in heldout_rows
        ]
        record['dataset']['heldout_not_passed_to_trainer'] = True

        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=str(base), max_seq_length=128, dtype=None, load_in_4bit=True,
            local_files_only=True, trust_remote_code=False, use_safetensors=True, random_state=42,
        )
        model = FastLanguageModel.get_peft_model(
            model, r=8, target_modules=['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj'],
            lora_alpha=16, lora_dropout=0, bias='none', use_gradient_checkpointing='unsloth',
            random_state=42, use_rslora=False, loftq_config=None,
        )
        output.mkdir(exist_ok=False)
        config = SFTConfig(
            output_dir=str(root / 'trainer-tmp'), max_steps=1, per_device_train_batch_size=1,
            gradient_accumulation_steps=1, learning_rate=2e-4, warmup_steps=0, logging_steps=1,
            save_strategy='no', report_to='none', dataset_text_field='text', max_length=128,
            packing=False, eval_strategy='no', seed=42, data_seed=42, dataloader_num_workers=0,
        )
        trainer = SFTTrainer(model=model, args=config, train_dataset=Dataset.from_list(train_rows), processing_class=tokenizer)
        quant = getattr(model.config, 'quantization_config', None)
        record['effective_config'] = {
            'trainer_args': {key: getattr(trainer.args, key, None) for key in (
                'max_steps', 'per_device_train_batch_size', 'gradient_accumulation_steps', 'learning_rate',
                'max_length', 'dataset_text_field', 'packing', 'seed', 'data_seed', 'dataloader_num_workers',
                'save_strategy', 'eval_strategy')},
            'model_dtype': str(getattr(model, 'dtype', None)),
            'config_torch_dtype': str(getattr(model.config, 'torch_dtype', None)),
            'quantization_config': str(quant),
        }
        result = trainer.train()
        if trainer.state.global_step != 1:
            raise RuntimeError(f'Expected one optimizer step; observed {trainer.state.global_step}.')
        loss = result.metrics.get('train_loss')
        if loss is None or not torch.isfinite(torch.tensor(loss)).item():
            raise RuntimeError(f'Expected finite train loss; observed {loss!r}.')
        model.save_pretrained(str(output))
        tokenizer.save_pretrained(str(output))
        record['train_result'] = {'global_step': trainer.state.global_step, 'train_loss': float(loss)}
        candidate_files = [path for path in sorted(output.rglob('*')) if path.is_file()]
        if not candidate_files or any(path.is_symlink() or path.stat().st_size <= 0 for path in candidate_files):
            raise RuntimeError('Candidate output is empty or contains a symlink; refusing ambiguous artifact.')
        record['candidate_files'] = {path.relative_to(root).as_posix(): sha256(path) for path in candidate_files}
        weights = output / 'adapter_model.safetensors'
        config_file = output / 'adapter_config.json'
        if not weights.is_file() or weights.stat().st_size <= 0:
            raise RuntimeError('Nonempty adapter_model.safetensors was not emitted.')
        if not config_file.is_file() or config_file.stat().st_size <= 0:
            raise RuntimeError('Nonempty adapter_config.json was not emitted.')
        record['status'] = 'completed-one-step-synthetic-sft'
        exit_code = 0
    except BaseException as error:
        record['status'] = 'failed'
        record['error_type'] = type(error).__name__
        record['error'] = str(error)
        record['traceback'] = traceback.format_exc()
    finally:
        try:
            record['base_sha256_after'] = snapshot(base)
            if record['base_sha256_before'] is None:
                record['base_integrity_status'] = 'unverified-pre-hash-missing'
                record['base_unchanged'] = None
                if record['status'] == 'started':
                    record['status'] = 'failed-base-integrity-unverified'
                exit_code = 1
            elif record['base_sha256_before'] == record['base_sha256_after']:
                record['base_integrity_status'] = 'verified-unchanged'
                record['base_unchanged'] = True
            else:
                record['base_integrity_status'] = 'failed-mismatch'
                record['base_unchanged'] = False
                record['status'] = 'failed-base-integrity-changed'
                exit_code = 1
        except BaseException as error:
            record['base_integrity_error'] = f'{type(error).__name__}: {error}'
            record['base_unchanged'] = False
            record['base_integrity_status'] = 'unverified-post-hash-failed'
            record['status'] = 'failed-base-integrity-unverified'
            exit_code = 1
        record['finished_unix'] = time.time()
        record['exit_code'] = exit_code if record['status'] == 'completed-one-step-synthetic-sft' else 1
        with receipt.open('x', encoding='utf-8') as stream:
            stream.write(json.dumps(record, indent=2) + '\n')
    return record['exit_code']


if __name__ == '__main__':
    raise SystemExit(main())
