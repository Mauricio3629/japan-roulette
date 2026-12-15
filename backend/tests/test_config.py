"""Settings must load from a real .env file exactly as a developer writes it."""

from app.config import Settings


def test_env_example_loads(tmp_path, monkeypatch):
    # The shipped example must always be loadable as-is.
    example = (__import__("pathlib").Path(__file__).parents[1] / ".env.example").read_text()
    env = tmp_path / ".env"
    env.write_text(example)
    monkeypatch.chdir(tmp_path)
    s = Settings()
    assert s.allowed_origins == ["http://localhost:5173"]
    assert s.storage_backend == "memory"


def test_origins_comma_separated_and_json(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / ".env").write_text("ALLOWED_ORIGINS=https://a.com, https://b.com\n")
    assert Settings().allowed_origins == ["https://a.com", "https://b.com"]
    (tmp_path / ".env").write_text('ALLOWED_ORIGINS=["https://c.com"]\n')
    assert Settings().allowed_origins == ["https://c.com"]


def test_origins_from_environment_variable(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://prod.example.com")
    assert Settings().allowed_origins == ["https://prod.example.com"]
