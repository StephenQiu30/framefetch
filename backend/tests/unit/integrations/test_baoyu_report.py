"""The article renderer must not inherit host configuration or outlive its task."""

import asyncio
import os
import signal
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest
from app.integrations import baoyu_report


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_renderer_environment_and_lifetime(monkeypatch, cancel: bool) -> None:
    monkeypatch.setenv("NODE_OPTIONS", "--trace-warnings")
    monkeypatch.setattr(baoyu_report.shutil, "which", lambda _: "node")
    child = Mock(pid=123, returncode=None if cancel else 0)
    child.communicate = AsyncMock(
        side_effect=asyncio.CancelledError if cancel else None,
        return_value=(b"<p>example</p>", None),
    )
    child.wait = AsyncMock()
    spawn = AsyncMock(return_value=child)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    kill_group = Mock()
    monkeypatch.setattr(os, "killpg", kill_group, raising=False)

    if cancel:
        with pytest.raises(asyncio.CancelledError):
            await baoyu_report.render_wechat_html("example")
        if os.name == "nt":
            child.kill.assert_called_once_with()
            kill_group.assert_not_called()
        else:
            kill_group.assert_called_once_with(child.pid, signal.SIGKILL)
        child.wait.assert_awaited_once()
    else:
        assert await baoyu_report.render_wechat_html("example") == b"<p>example</p>"
        child.kill.assert_not_called()
        kill_group.assert_not_called()

    options = spawn.await_args.kwargs
    directory = options["cwd"]
    assert not Path(directory).exists()
    expected = {"PATH": os.defpath, "HOME": directory, "XDG_CONFIG_HOME": directory}
    if os.name == "nt":
        expected.update(SystemRoot=os.environ["SystemRoot"], USERPROFILE=directory)
    assert options["env"] == expected
