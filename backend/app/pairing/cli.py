"""Local-only owner entry point. Never issue a pairing code over HTTP."""

import argparse

from app.pairing import service as pairing
from app.shared.db import check_database, sessions


def main() -> None:
    """Print the invitation only after its transaction commits."""
    parser = argparse.ArgumentParser(description="帧取本机浏览器配对")
    parser.add_argument("operation", choices=("issue", "revoke"))
    args = parser.parse_args()
    check_database()
    with sessions().begin() as db:
        if args.operation == "revoke":
            pairing.revoke_all(db)
            output = "已撤销所有本机连接与待兑换配对码。"
        else:
            if not pairing.settings().pairing_enabled:
                parser.error(
                    "请先在根目录 .env 启用 PAIRING_ENABLED 并重建容器"
                )
            output = pairing.issue(db)
    print(output)


if __name__ == "__main__":
    main()
