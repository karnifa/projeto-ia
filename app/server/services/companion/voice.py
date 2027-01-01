import json
import os
import sys
import tempfile
from pathlib import Path
import winsound
import soundfile as sf

engine = sys.argv[1]
if engine == "kokoro":
    import numpy as np
    from kokoro import KPipeline
    pipeline = KPipeline(lang_code="p")
    voices = {"dora": "pf_dora", "alex": "pm_alex", "santa": "pm_santa"}
else:
    import torch
    from qwen_tts import Qwen3TTSModel
    snapshot_root = Path(__file__).resolve().parents[4] / "models" / "voz" / "huggingface" / "hub" / "models--Qwen--Qwen3-TTS-12Hz-1.7B-VoiceDesign" / "snapshots"
    snapshots = list(snapshot_root.iterdir()) if snapshot_root.exists() else []
    if not snapshots:
        raise FileNotFoundError(f"Snapshot local do Qwen3-TTS ausente: {snapshot_root}")
    model = Qwen3TTSModel.from_pretrained(str(snapshots[0]), device_map="cpu", dtype=torch.float32)

print(json.dumps({"ready": True}), flush=True)

for line in sys.stdin:
    request = {}
    try:
        request = json.loads(line)
        text = str(request["text"])[:1200]
        if engine == "kokoro":
            chunks = [audio.numpy() for _, _, audio in pipeline(text, voice=voices.get(request.get("voice"), "pm_alex"), speed=0.96) if audio is not None]
            if chunks:
                audio = np.concatenate(chunks)
                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False, dir=os.environ.get("VISIUM_VOICE_TEMP_DIR")) as file:
                    temp = file.name
                try:
                    sf.write(temp, audio, 24000)
                    print(json.dumps({"id": request.get("id"), "phase": "speaking"}), flush=True)
                    winsound.PlaySound(temp, winsound.SND_FILENAME)
                finally:
                    Path(temp).unlink(missing_ok=True)
        else:
            style = "Voz brasileira natural, clara, masculina, calma e concisa."
            wavs, rate = model.generate_voice_design(text=text, language="Portuguese", instruct=style)
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False, dir=os.environ.get("VISIUM_VOICE_TEMP_DIR")) as file:
                temp = file.name
            try:
                sf.write(temp, wavs[0], rate)
                print(json.dumps({"id": request.get("id"), "phase": "speaking"}), flush=True)
                winsound.PlaySound(temp, winsound.SND_FILENAME)
            finally:
                Path(temp).unlink(missing_ok=True)
        print(json.dumps({"id": request.get("id"), "ok": True}), flush=True)
    except Exception as error:
        print(json.dumps({"id": request.get("id"), "ok": False, "error": str(error)}), flush=True)
