"""Keep `python -m app.pairing` working alongside `python -m app.pairing.cli`."""

from app.pairing.cli import main

if __name__ == "__main__":
    main()
