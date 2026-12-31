import ctypes as c
from ctypes import wintypes as w
from pathlib import Path
import sys
import time
import json
import os
import threading

GERENCIADO = "--managed" in sys.argv
parar = threading.Event()


def estado(valor, erro=None):
    if GERENCIADO:
        print(json.dumps({"state": valor, "error": erro}, ensure_ascii=False), flush=True)


def controlar():
    # Read the Windows pipe directly, independently of Python's text streams.
    kernel.GetStdHandle.argtypes = [w.DWORD]
    kernel.GetStdHandle.restype = w.HANDLE
    kernel.ReadFile.argtypes = [w.HANDLE, c.c_void_p, w.DWORD, c.POINTER(w.DWORD), c.c_void_p]
    handle = kernel.GetStdHandle(-10)
    buffer = c.create_string_buffer(1024)
    received = w.DWORD()
    pending = b""
    while not parar.is_set():
        if not kernel.ReadFile(handle, buffer, len(buffer), c.byref(received), None) or not received.value:
            break
        pending += buffer.raw[:received.value]
        while b"\n" in pending:
            line, pending = pending.split(b"\n", 1)
            try:
                if json.loads(line).get("command") == "stop":
                    parar.set()
            except (ValueError, AttributeError):
                pass
    parar.set()
    time.sleep(1)
    os._exit(0)

user = c.WinDLL("user32", use_last_error=True)
kernel = c.WinDLL("kernel32", use_last_error=True)
kernel.CreateMutexW.restype = w.HANDLE
user.GetForegroundWindow.restype = w.HWND
user.GetAsyncKeyState.restype = c.c_short
CTRL_DIREITO = 0xA3


class GUIInfo(c.Structure):
    _fields_ = [("size", w.DWORD), ("flags", w.DWORD),
                ("active", w.HWND), ("focus", w.HWND),
                ("others", w.HWND * 4), ("rect", w.RECT)]


class Keyboard(c.Structure):
    _fields_ = [("vk", w.WORD), ("scan", w.WORD), ("flags", w.DWORD),
                ("time", w.DWORD), ("extra", c.c_size_t)]


class Payload(c.Union):
    _fields_ = [("key", Keyboard), ("mouse", c.c_byte * 32)]


class Input(c.Structure):
    _fields_ = [("type", w.DWORD), ("payload", Payload)]


def destino():
    info = GUIInfo()
    info.size = c.sizeof(info)
    if user.GetGUIThreadInfo(0, c.byref(info)) and info.active:
        return info.active, info.focus
    janela = user.GetForegroundWindow()
    return (janela, None) if janela else None


def pressionada(vk):
    return bool(user.GetAsyncKeyState(vk) & 0x8000)


def eventos(texto):
    unidades = memoryview(texto.encode("utf-16-le")).cast("H")
    lote = (Input * (2 * len(unidades)))()
    for i, unidade in enumerate(unidades):
        for soltar in (0, 1):
            ev = lote[2*i + soltar]
            ev.type = 1
            ev.payload.key = Keyboard(0, unidade, 4 | (soltar * 2), 0, 0)
    return lote


def inserir(texto, alvo):
    lote = eventos(texto)
    limite = time.monotonic() + 1
    while any(pressionada(k) for k in (16, 17, 18, 91, 92)):
        if time.monotonic() >= limite:
            return False
        time.sleep(.015)
    if not alvo or destino() != alvo:
        return False
    return user.SendInput(len(lote), lote, c.sizeof(Input)) == len(lote)


def carregar():
    from faster_whisper import WhisperModel
    raiz = Path.home() / ".cache/huggingface/hub/models--Systran--faster-whisper-small/snapshots"
    if not raiz.is_dir():
        raise RuntimeError("Modelo small não encontrado em " + str(raiz))
    pasta = next((p for p in raiz.iterdir() if all((p / f).is_file()
                  for f in ("model.bin", "config.json", "tokenizer.json"))), None)
    if not pasta:
        raise RuntimeError("Modelo small incompleto em " + str(raiz))
    return WhisperModel(str(pasta), device="cpu", compute_type="int8",
                        local_files_only=True)


def normalizar(audio, taxa):
    if taxa == 16000:
        return audio
    import av
    import numpy as np
    frame = av.AudioFrame.from_ndarray(audio.reshape(1, -1), format="flt", layout="mono")
    frame.sample_rate = taxa
    conv = av.AudioResampler(format="flt", layout="mono", rate=16000)
    return np.concatenate([f.to_ndarray().ravel()
                           for f in conv.resample(frame) + conv.resample(None)])


def transcrever(modelo, audio):
    if len(audio) < 3200:
        return ""
    segmentos, _ = modelo.transcribe(audio, language="pt", beam_size=3,
        condition_on_previous_text=False, vad_filter=True,
        vad_parameters=dict(min_speech_duration_ms=120, min_silence_duration_ms=450))
    return "".join(s.text for s in segmentos).strip()


def abrir_microfone(callback):
    print("Preparando microfone...", flush=True)
    import sounddevice as sd
    padrao = sd.query_devices(kind="input")
    nomes = sd.query_hostapis()
    dispositivos = [d for d in sd.query_devices() if d["max_input_channels"]
                    and d["name"].casefold().startswith(padrao["name"].casefold())]
    ordem = ["Windows WASAPI", "MME", "Windows DirectSound", "Windows WDM-KS"]
    def api(d):
        return nomes[d["hostapi"]]["name"]
    erros = []
    for d in sorted(dispositivos, key=lambda x: ordem.index(api(x)) if api(x) in ordem else 5):
        for taxa in dict.fromkeys([int(d["default_samplerate"]), 16000]):
            try:
                stream = sd.InputStream(device=d["index"], samplerate=taxa, channels=1,
                    dtype="float32", callback=callback, latency="low")
                print(f'Microfone: {d["name"]} ({api(d)}, {taxa} Hz)')
                return stream, taxa
            except sd.PortAudioError as exc:
                erros.append(str(exc))
    raise RuntimeError("Confira o microfone padrão e a permissão de microfone para aplicativos de área de trabalho.\n" + "\n".join(erros))


def executar(modelo):
    import numpy as np
    blocos = []
    avisos = []
    def receber(dados, frames, tempo, status):
        if status:
            avisos.append(str(status))
        blocos.append(dados[:, 0].copy())

    stream, taxa = abrir_microfone(receber)
    print("SMALL  |  Português  |  Offline\nClique no campo, segure Ctrl direito para falar e solte para inserir.")
    print("Pode minimizar esta janela. Feche para encerrar.")
    try:
        while not parar.is_set():
            estado("ready")
            print("PRONTO")
            while pressionada(CTRL_DIREITO) and not parar.is_set():
                time.sleep(.015)
            while not pressionada(CTRL_DIREITO) and not parar.is_set():
                time.sleep(.008)
            if parar.is_set():
                break
            alvo = destino()
            blocos.clear()
            avisos.clear()
            stream.start()
            try:
                print("Gravando...")
                estado("recording")
                while pressionada(CTRL_DIREITO) and not parar.is_set():
                    time.sleep(.008)
            finally:
                stream.stop()
            if parar.is_set():
                break
            if avisos:
                print("Aviso de captura:", avisos[0])
            if not blocos:
                print("Nenhum áudio recebido.")
                continue
            print("Transcrevendo...")
            estado("transcribing")
            try:
                audio = normalizar(np.concatenate(blocos), taxa)
                blocos.clear()
                texto = transcrever(modelo, audio)
                del audio
                if parar.is_set():
                    break
                if not texto:
                    print("Nenhuma fala detectada.")
                elif not inserir(texto, alvo):
                    print("Não consegui inserir no campo original. Texto recuperável aqui:", texto)
                else:
                    print("Texto enviado.")
            except Exception as erro:
                print("Falha no ditado:", erro)
                estado("error", str(erro))
    finally:
        stream.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--teste"]:
        import wave, numpy as np
        modelo = carregar()
        with wave.open("teste.wav", "rb") as wav:
            audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype("float32") / 32768
        texto = transcrever(modelo, normalizar(audio, 22050))
        print(texto)
        assert "reconhecimento de voz" in texto.lower()
        assert not transcrever(modelo, audio[:16000]*0)
        assert c.sizeof(Input) == 40 and len(eventos("ação")) == 8
        assert not inserir("teste", None)
        print("OK")
    else:
        trava = kernel.CreateMutexW(None, False, r"Local\DitadoSmallPauli")
        if not trava:
            raise c.WinError(c.get_last_error())
        if c.get_last_error() == 183:
            print("O ditado já está aberto.")
            estado("error", "O ditado já está aberto. Feche a instância independente e tente novamente.")
            sys.exit(2)
        else:
            try:
                estado("loading")
                modelo = carregar()
                print("Modelo small carregado.", flush=True)
                # Initialize native audio libraries before the control thread.
                # During loading Visium's bounded stop still kills this tree.
                import sounddevice
                if GERENCIADO:
                    threading.Thread(target=controlar, daemon=True).start()
                executar(modelo)
            except KeyboardInterrupt:
                pass
            except Exception as erro:
                estado("error", str(erro))
                print("Falha no ditado:", erro)
                sys.exit(1)
            finally:
                kernel.CloseHandle.argtypes = [w.HANDLE]
                kernel.CloseHandle(trava)
