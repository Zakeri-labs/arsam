"""Offline Whisper transcription for both directions of the office WhatsApp inbox."""
import argparse
from io import BytesIO
import os
from pathlib import Path
import time
from urllib.parse import urlsplit

from faster_whisper import WhisperModel
import requests


def transcribe(model, audio, language):
    segments, _ = model.transcribe(audio, language=language, beam_size=3,
                                   vad_filter=True, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segments if s.text.strip())


def process(model, language, endpoint, headers):
    result = requests.post(endpoint, headers=headers, timeout=30, allow_redirects=False)
    if result.status_code == 204:
        return "idle"
    if result.status_code != 200:
        raise RuntimeError("claim failed")
    job = result.json()
    if urlsplit(job["url"]).scheme != "https":
        raise ValueError("invalid storage URL")
    # Do not forward the worker secret to Storage or write customer audio to disk.
    audio = BytesIO()
    with requests.get(job["url"], timeout=60, stream=True, allow_redirects=False) as media:
        if media.status_code != 200:
            raise RuntimeError("download failed")
        for chunk in media.iter_content(65536):
            if audio.tell() + len(chunk) > 50 * 1024 * 1024:
                raise ValueError("oversize audio")
            audio.write(chunk)
    audio.seek(0)
    requested = job.get("language")
    if requested not in (None, "auto", "fa", "ar", "en"):
        raise ValueError("unsupported language")
    selected = language if requested is None else (None if requested == "auto" else requested)
    text = transcribe(model, audio, selected)
    if not text:
        return "no speech detected"
    saved = requests.patch(endpoint, headers=headers, timeout=30, allow_redirects=False,
                           json={"claim": job["claim"], "text": text})
    if saved.status_code == 409:
        return "expired or removed"
    if saved.status_code != 204:
        raise RuntimeError("update failed")
    return "saved"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", type=Path, help="offline test, no panel connection")
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="auto", help="auto, fa, ar, en, ...")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    lang = None if args.language == "auto" else args.language
    panel = os.environ.get("WHATSAPP_VOICE_PANEL", "").strip().rstrip("/")
    token = os.environ.get("WHATSAPP_VOICE_TOKEN", "").strip()
    if not args.file and (urlsplit(panel).scheme != "https" or len(token) < 32):
        parser.error("Set WHATSAPP_VOICE_PANEL and WHATSAPP_VOICE_TOKEN")
    model = WhisperModel(args.model, device="cpu", compute_type="int8", local_files_only=True)
    if args.file:
        print(transcribe(model, str(args.file), lang))
        return
    while True:
        try:
            state = process(model, lang, panel + "/api/whatsapp/voice",
                            {"Authorization": "Bearer " + token})
            print(state, flush=True)
        except Exception as exc:
            # Never log signed URLs, private messages or credentials.
            print("Processing failed:", type(exc).__name__, flush=True)
            if args.once:
                raise SystemExit(1) from None
            state = "failed"
        if args.once:
            return
        time.sleep(1 if state == "saved" else 30)


if __name__ == "__main__":
    main()
