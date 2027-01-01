from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
import hashlib
import json
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "models" / "acompanhamento"
ASSETS = {
    "qwen25-1.5b-q4km.gguf": "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
    "qwen3-0.6b-q8.gguf": "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf",
    "qwen3-1.7b-q8.gguf": "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf",
    "llama-b13876-bin-win-cpu-x64.zip": "https://github.com/ggml-org/llama.cpp/releases/download/b13876/llama-b13876-bin-win-cpu-x64.zip",
}


def download(item):
    name, url = item
    target = (ROOT / "runtime" / "llama" / "b13876" / name) if name.endswith(".zip") else DEST / name
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 1_000_000:
        return {"name": name, "bytes": target.stat().st_size, "cached": True}
    temp = target.with_suffix(target.suffix + ".partial")
    request = Request(url, headers={"User-Agent": "Visium/companion-installer"})
    digest = hashlib.sha256()
    size = 0
    with urlopen(request, timeout=90) as response, temp.open("wb") as output:
        while chunk := response.read(1024 * 1024):
            output.write(chunk)
            digest.update(chunk)
            size += len(chunk)
            if size % (64 * 1024 * 1024) < len(chunk):
                print(f"{name}: {size / 1e9:.2f} GB", flush=True)
    if size < 1_000_000:
        raise RuntimeError(f"{name}: downloaded file too small ({size})")
    temp.replace(target)
    return {"name": name, "bytes": size, "sha256": digest.hexdigest(), "cached": False}


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(download, ASSETS.items()))
    runtime = ROOT / "runtime" / "llama" / "b13876"
    archive = runtime / "llama-b13876-bin-win-cpu-x64.zip"
    with ZipFile(archive) as package:
        root = runtime.resolve()
        for member in package.infolist():
            if not (runtime / member.filename).resolve().is_relative_to(root):
                raise RuntimeError(f"Unsafe runtime archive path: {member.filename}")
        package.extractall(runtime)
    if not (runtime / "llama-server.exe").is_file():
        raise RuntimeError("llama-server.exe was not extracted from the runtime archive")
    (ROOT / "models" / "acompanhamento" / "install-manifest.json").write_text(
        json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2), flush=True)
