"""Synthetic stdlib-only checks of the existing snapshot helper; no ML execution."""
import importlib.util
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory


runner_path = Path(__file__).with_name('UnslothGemmaSftOneStepQualification.py')
spec = importlib.util.spec_from_file_location('synthetic_snapshot_runner', runner_path)
assert spec is not None and spec.loader is not None
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)  # __name__ differs from __main__; ML imports are inside main.

# Fixed known SHA-256 values, independent of the runner's digest function.
runner.BASE_FILES = ('synthetic-a', 'synthetic-b')
runner.ALLOWED_SNAPSHOT_ENTRIES = set(runner.BASE_FILES) | {'gemma-2b.gguf'}
runner.PINNED_SHA256 = {
    'synthetic-a': 'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD',
    'synthetic-b': 'CB8379AC2098AA165029E3938A51DA0BCECFC008FD6795F401178647F96C5B34',
}
real_sha256 = runner.sha256
hashed = []


def track_hash(path):
    hashed.append(path.name)
    if path.name == 'gemma-2b.gguf':
        raise AssertionError('optional GGUF must not be opened for hashing')
    return real_sha256(path)


runner.sha256 = track_hash


def rejects(base, expected):
    try:
        runner.snapshot(base)
    except RuntimeError as error:
        assert expected in str(error)
    else:
        raise AssertionError(f'expected rejection: {expected}')


assert len(sys.argv) == 2, 'explicit task-owned temporary parent required'
temp_parent = Path(sys.argv[1])
assert temp_parent.is_absolute() and temp_parent.is_dir()
with TemporaryDirectory(prefix='unsloth-snapshot-synthetic-', dir=temp_parent) as directory:
    root = Path(directory)
    base = root / 'base'
    base.mkdir()
    protected_base = root / 'protected-base-sentinel'
    unrelated_scope = root / 'unrelated-scope-sentinel'
    protected_base.write_bytes(b'base-sentinel')
    unrelated_scope.write_bytes(b'unrelated-sentinel')
    before = (protected_base.read_bytes(), unrelated_scope.read_bytes())
    (base / 'synthetic-a').write_bytes(b'abc')
    (base / 'synthetic-b').write_bytes(b'def')
    (base / 'gemma-2b.gguf').write_bytes(b'optional-not-a-model')
    gguf_path = os.path.normcase(os.path.abspath(base / 'gemma-2b.gguf'))
    attempted_opens = []
    audit_active = True

    def audit(event, args):
        if audit_active and event == 'open' and args and isinstance(args[0], (str, bytes, os.PathLike)):
            if os.path.normcase(os.path.abspath(os.fsdecode(args[0]))) == gguf_path:
                attempted_opens.append(gguf_path)
                raise AssertionError('optional GGUF must not be opened')

    sys.addaudithook(audit)
    assert runner.snapshot(base) == runner.PINNED_SHA256
    assert hashed == ['synthetic-a', 'synthetic-b']
    (base / 'unexpected').write_bytes(b'extra')
    rejects(base, 'Unexpected/missing snapshot entries')
    (base / 'unexpected').unlink()
    (base / 'synthetic-b').unlink()
    rejects(base, 'Unexpected/missing snapshot entries')
    (base / 'synthetic-b').write_bytes(b'wrong')
    rejects(base, 'Pinned payload digest mismatch')
    assert 'gemma-2b.gguf' not in hashed
    assert not attempted_opens
    audit_active = False
    assert (protected_base.read_bytes(), unrelated_scope.read_bytes()) == before
