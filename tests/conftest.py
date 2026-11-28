"""Test environment: offline and model-free.

Set before any `app` module is imported: no speech models (FYLAX_STT=0), BoC in mock mode (no network),
a fixed access key, the access guard on, and no LLM judge.
"""
import os

os.environ["FYLAX_STT"] = "0"
os.environ["BOC_MODE"] = "mock"
os.environ["FYLAX_KEY"] = "test-access-key"
os.environ["FYLAX_OPEN"] = "0"
os.environ["FYLAX_PUBLIC_URL"] = "http://testserver"
os.environ.pop("ANTHROPIC_API_KEY", None)
