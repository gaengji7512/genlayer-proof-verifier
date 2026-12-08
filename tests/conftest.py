"""Pytest harness for the ContentVerifier contract (local direct-mode execution).

The tests run `contract.py` inside GenLayer's direct VM (`genlayer-test`), which
executes the real contract code against mocked web and LLM responses. No network
and no private key are involved.

Setup
-----
    python3 -m pip install genlayer-test pytest
    python3 -m pytest tests -v

`genlayer-test` 0.30.x ships a GenVM v0.3 SDK shim, while this contract's runner
bundle (py-genlayer:1jb45aa8…, genvm v0.6.0-rc18) uses the older `genlayer.py.*`
layout. The patches below adapt direct mode to that layout; they touch only this
test harness. When `genlayer-test` is not installed the whole module is skipped.
"""

import os
import tempfile

import pytest

gltest = pytest.importorskip(
    "gltest", reason="install genlayer-test to run the contract tests"
)

try:  # SDK shim: only needed for the older genlayer.py.* layout.
    import gltest.direct.loader as loader
    import gltest.direct.sdk_compat as sdk_compat

    def _import_calldata():
        import genlayer.py.calldata as calldata

        return calldata

    def _import_types():
        import genlayer.py.types as sdk_types

        return sdk_types

    def _import_address() -> type:
        return _import_types().Address

    sdk_compat.import_calldata = _import_calldata
    sdk_compat.import_types = _import_types
    sdk_compat.import_address = _import_address
    loader.import_calldata = _import_calldata

    import gltest.direct.wasi_mock as wasi_mock

    wasi_mock.import_calldata = _import_calldata

    def _inject_message_without_create2(vm) -> None:
        calldata = _import_calldata()
        Address = _import_address()

        sender_addr = vm.sender
        if isinstance(sender_addr, bytes):
            sender_addr = Address(sender_addr)

        contract_addr = vm._contract_address
        if isinstance(contract_addr, bytes):
            contract_addr = Address(contract_addr)

        origin_addr = vm.origin
        if isinstance(origin_addr, bytes):
            origin_addr = Address(origin_addr)

        message_data = {
            "contract_address": contract_addr,
            "sender_address": sender_addr,
            "origin_address": origin_addr,
            "stack": [],
            "value": vm._value,
            "datetime": vm._datetime,
            "is_init": False,
            "chain_id": vm._chain_id,
            "entry_kind": 0,
            "entry_data": b"",
            "entry_stage_data": None,
        }

        encoded = calldata.encode(message_data)

        fd, path = tempfile.mkstemp()
        try:
            os.write(fd, encoded)
            os.lseek(fd, 0, os.SEEK_SET)
            vm._original_stdin_fd = os.dup(0)
            os.dup2(fd, 0)
        finally:
            os.close(fd)
            os.unlink(path)

    loader._inject_message_to_fd0 = _inject_message_without_create2

    def _allocate_contract_legacy(contract_cls, vm, *args, **kwargs):
        """Allocate a storage-backed instance using the legacy (v0.2) SDK layout."""
        from genlayer.py.storage import Root

        Root.MANAGER = vm._storage
        root = Root.get()
        instance = root.get_contract_instance(contract_cls)
        instance.__init__(*args, **kwargs)
        return instance

    loader._allocate_contract = _allocate_contract_legacy

    _original_patch = loader._patch_run_nondet_for_direct_mode

    def _install_legacy_direct_nondet() -> None:
        _original_patch()  # no-op on this layout

        from gltest.direct import wasi_mock as _wasi_mock
        import genlayer.gl.vm as gl_vm
        from genlayer.py.types import Lazy

        def _direct(leader_fn, validator_fn, /, **kwargs):
            vm = _wasi_mock.get_vm()
            vm._in_nondet = True
            try:
                result = leader_fn()
            finally:
                vm._in_nondet = False
            vm._captured_validators.append((result, leader_fn, validator_fn))
            return result

        def _lazy(leader_fn, validator_fn, /, **kwargs):
            return Lazy(lambda: _direct(leader_fn, validator_fn, **kwargs))

        _direct.lazy = _lazy
        gl_vm.run_nondet = _direct
        gl_vm.run_nondet_unsafe = _direct
        if hasattr(gl_vm, "run_nondet_default"):
            gl_vm.run_nondet_default = _direct
        if hasattr(gl_vm, "run_nondet_unsafe_default"):
            gl_vm.run_nondet_unsafe_default = _direct

        import sys as _sys

        _sys.modules.setdefault("genlayer.vm", gl_vm)

    loader._patch_run_nondet_for_direct_mode = _install_legacy_direct_nondet
except Exception as error:  # pragma: no cover - toolchain dependent
    pytest.skip(f"genlayer-test SDK shim unavailable: {error}", allow_module_level=True)
