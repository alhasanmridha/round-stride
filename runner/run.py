"""One local development submission per disposable container."""
import json
import pathlib
import subprocess
import sys

job = json.load(sys.stdin)
filename, build, run = {
    "python": ("main.py", ["python3", "-m", "py_compile", "main.py"], ["python3", "-I", "main.py"]),
    "cpp": ("main.cpp", ["g++", "-std=c++17", "-O1", "main.cpp", "-o", "main"], ["./main"]),
    "java": ("Main.java", ["javac", "Main.java"], ["java", "-Xmx192m", "Main"]),
    "kotlin": ("Main.kt", ["kotlinc", "Main.kt", "-d", "main.jar"], ["java", "-Xmx192m", "-cp", "main.jar:/usr/share/java/kotlin-stdlib.jar", "MainKt"]),
}[job["language"]]
pathlib.Path(filename).write_text(job["source"], encoding="utf-8")

def execute(command, stdin, timeout):
    with open("out", "w+b") as out, open("err", "w+b") as err:
        result = subprocess.run(command, input=stdin.encode(), stdout=out, stderr=err, timeout=timeout)
        out.seek(0)
        err.seek(0)
        return result.returncode, out.read(16385).decode(errors="replace"), err.read(8192).decode(errors="replace")

try:
    code, output, error = execute(build, "", 22)
    status = "compile_error"
    if not code:
        code, output, error = execute(run, job["input"], 4)
        status = "runtime_error" if code else "completed"
        if len(output) > 16384:
            status = "output_limit"
except subprocess.TimeoutExpired:
    status, output, error = "time_limit", "", "Time limit exceeded"
print(json.dumps(dict(status=status, stdout=output, stderr=error)))
