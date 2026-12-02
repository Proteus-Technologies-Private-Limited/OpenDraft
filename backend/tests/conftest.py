import sys
from pathlib import Path

# Tests import the app the way the server does: `app.…` from backend/.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
