"""Check the distribution boundary. Never print user content or file bodies."""
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
with ZipFile(root / "backend/build/libs/roundstride.jar") as jar:
    prefix = "BOOT-INF/classes/"
    contents = set(jar.namelist())
    assert prefix + "roundstride/ApplicationKt.class" in contents
    assert prefix + "static/index.html" in contents
    data = {name for name in contents if name.startswith(prefix + "content/") and not name.endswith("/")}
    assert data == {prefix + "content/" + name for name in ("development-cases.json", "problems.json")}
    for name in contents:
        assert not name.endswith((".pem", ".key", ".rs", "/cases.json", "/.env", "Cargo.toml"))
        assert "/private/" not in name
        if name.startswith(prefix + "static/") and name.endswith((".js", ".html")):
            for marker in (b"supabase", b"OPENAI_API_KEY", b"JUDGE0_TOKEN", b"GOOGLE_CLIENT_SECRET"):
                assert marker not in jar.read(name)
print("Verified the Kotlin entry point, React distribution and public content allowlist.")
