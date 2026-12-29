"""Check our test child without sending a signal on Windows."""

import os


def process_exists(pid: int) -> bool:
    if os.name == "nt":
        # os.kill(pid, 0) terminates the child on Windows. Observe the process
        # handle instead, including after exit while another handle is open.
        import _winapi

        try:
            handle = _winapi.OpenProcess(_winapi.SYNCHRONIZE, False, pid)
        except OSError as exc:
            if exc.winerror == 87:
                return False
            raise
        try:
            return _winapi.WaitForSingleObject(handle, 0) == _winapi.WAIT_TIMEOUT
        finally:
            _winapi.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True
