"""Compile the three workflow sources for each supported inference engine."""

import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github/workflows"
RUNTIME_SHA = "77d9990c6365a3aec005be071518ac236abafce5"
ENGINES = ("codex", "claude", "gemini", "copilot")
ENGINE_DECLARATION = re.compile(r"^engine:(?: codex|(?:\n +[^\n]+)+)$", re.M)


def main():
    compiler = os.environ.get("GH_AW_BINARY")
    command = [str(Path(compiler).resolve())] if compiler else ["gh", "aw"]
    with tempfile.TemporaryDirectory() as directory:
        build = Path(directory)
        generated = build / ".github/workflows"
        generated.mkdir(parents=True)
        subprocess.run(["git", "init", "-q", str(build)], check=True)

        for source in sorted(WORKFLOWS.glob("*.md")):
            markdown = source.read_text()
            for engine in ENGINES:
                suffix = "" if engine == "codex" else f"-{engine}"
                variant = markdown
                if suffix:
                    variant, count = ENGINE_DECLARATION.subn(f"engine: {engine}", variant, count=1)
                    if count != 1:
                        raise ValueError(f"Expected an engine declaration in {source.name}")
                    variant = re.sub(r"^name: (.+)$", rf"name: \1 ({engine})", variant, count=1, flags=re.M)
                if engine == "gemini":
                    detection = "  threat-detection:\n"
                    if detection not in variant:
                        variant = variant.replace("safe-outputs:\n", f"safe-outputs:\n{detection}", 1)
                    variant = variant.replace(detection, f"{detection}    engine: codex\n", 1)
                (generated / f"{source.stem}{suffix}.md").write_text(variant)

        subprocess.run(
            command + [
                "compile",
                "--no-check-update",
                "--no-logo",
                "--approve",
                "--action-mode", "action",
                "--action-tag", RUNTIME_SHA,
            ],
            cwd=build,
            check=True,
        )
        for lock in sorted(generated.glob("*.lock.yml")):
            shutil.copyfile(lock, WORKFLOWS / lock.name)


if __name__ == "__main__":
    main()
