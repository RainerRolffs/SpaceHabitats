# The site as the browser gets it: the directory docs, plus the model in py/, which the playground runs with Pyodide.
# The model is not kept in docs: the local server (serve.py) hands out the files of the repository root, and the
# workflow that publishes the site (.github/workflows/pages.yml) puts them into the site it uploads.
#   python docs/pages.py _site      assembles the site in the directory _site
import hashlib
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")

# the modules the playground needs, all in the repository root
MODEL_FILES = ["absorption.py", "connection.py", "emission.py", "gravity.py", "habitat.py", "helpers.py", "hullTransfer.py",
               "light.py", "optimizer.py", "shape.py", "structure.py", "predefinedInputs.py", "input.py", "webapi.py",
               "geometry.py"]


def modelSource(name):
    """The content of one model module, with Unix line ends, so that the hash is the same on every system."""
    with open(os.path.join(ROOT, name), "rb") as f:
        return f.read().replace(b"\r\n", b"\n")


def modelHash():
    """A short hash of the model. It names the model in the playground and in data.js, and makes browsers load the files
    again after a change."""
    digest = hashlib.sha256()
    for name in MODEL_FILES:
        digest.update(name.encode() + b"\0" + modelSource(name))
    return digest.hexdigest()[:12]


def manifest():
    """py/manifest.json, which the worker reads first (docs/js/worker.js)."""
    return (json.dumps({"hash": modelHash(), "files": MODEL_FILES}, indent=1) + "\n").encode()


def isPublished(relativePath):
    """Whether a file of docs belongs to the site. The scripts in docs itself are tools of the build, not pages."""
    parts = relativePath.replace("\\", "/").split("/")
    if "__pycache__" in parts or parts[0] == "py":
        return False
    return not (len(parts) == 1 and parts[0].endswith(".py"))


def assemble(target):
    """Writes the site into the directory target, which must not exist yet or be empty."""
    if os.path.exists(target) and os.listdir(target):
        raise SystemExit("%s is not empty" % target)
    for directory, _, files in os.walk(DOCS):
        for name in files:
            source = os.path.join(directory, name)
            relative = os.path.relpath(source, DOCS)
            if isPublished(relative):
                os.makedirs(os.path.join(target, os.path.dirname(relative)), exist_ok=True)
                shutil.copyfile(source, os.path.join(target, relative))
    os.makedirs(os.path.join(target, "py"), exist_ok=True)
    for name in MODEL_FILES:
        with open(os.path.join(target, "py", name), "wb") as f:
            f.write(modelSource(name))
    with open(os.path.join(target, "py", "manifest.json"), "wb") as f:
        f.write(manifest())
    print("assembled the site in %s with the model %s" % (target, modelHash()))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python docs/pages.py <target directory>")
    assemble(sys.argv[1])
