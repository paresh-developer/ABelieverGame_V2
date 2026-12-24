"""
Records every line the people of Ratnapur speak, in Hindi and Gujarati, with local Piper neural
voices, as small MP3s the game plays instead of the device's speech voices.

    python scripts/voice/make_voices.py            # record what is missing, drop what is no longer said
    python scripts/voice/make_voices.py --force    # record everything again (after changing voiceCast.json)
    python scripts/voice/make_voices.py --voice dadi --force   # one voice again
    python scripts/voice/make_voices.py --list     # only list the lines and what has no Hindi reading

Fully offline. Needs:
  * the Piper voices in W:/Documents/Projects/piper-voices (PIPER_VOICES to change):
    hi_IN-pratham-medium (man), hi_IN-rohan-medium (man), hi_IN-priyamvada-medium (woman);
  * ffmpeg (FFMPEG to point at it; the copy that comes with Free Download Manager is found).

Who says what is read from the game's own code (mission dialogue, speech bubbles, the street
talk, the sabzi-wala's calls); which voice each person gets is in game/src/audio/voiceCast.json,
which audio/Voice.ts reads too. A line is filed under a hash of "<voice>|<text as the game passes
it to Voice.speak>", so the game finds it without any table of texts:
  * Hindi / Gujarati: the translation from i18n/strings.ts (Gujarati is read by the Hindi voices
    after shifting it to Devanagari letters, as the game already does for live speech);
  * lines with no translation that are Hindi or Gujarati written in Latin letters (street talk,
    "Kem cho?"): their Devanagari reading from scripts/voice/readings.json, used in every language;
  * mantras (the puja's steps, the panchamrit's baths, the sankalpa's pieces, the havan's ahutis):
    Sanskrit in every language, read from the Devanagari.
English sentences are left to the device's English voice.

Writes game/public/voice/<hash>.mp3 and game/src/audio/voiceLines.json (the list of hashes).
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from fractions import Fraction
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "game" / "src"
OUT = ROOT / "game" / "public" / "voice"
LIST = SRC / "audio" / "voiceLines.json"
CAST = json.loads((SRC / "audio" / "voiceCast.json").read_text(encoding="utf-8"))
READINGS = json.loads((Path(__file__).parent / "readings.json").read_text(encoding="utf-8"))
READINGS.pop("_about", None)
VOICE_DIR = Path(os.environ.get("PIPER_VOICES", "W:/Documents/Projects/piper-voices"))

LIT = r'"((?:[^"\\]|\\.)*)"'


def unq(s):
    return json.loads('"' + s + '"')


def read(rel):
    return (SRC / rel).read_text(encoding="utf-8")


# ------------------------------------------------------------------------------------ translations

STRINGS = {}
for m in re.finditer(r'(?:' + LIT + r'|([A-Za-z_]\w*))\s*:\s*\{\s*hi:\s*' + LIT + r'\s*,\s*gu:\s*' + LIT + r'\s*,?\s*\}', read("i18n/strings.ts"), re.S):
    key = unq(m.group(1)) if m.group(1) is not None else m.group(2)
    STRINGS[key] = {"hi": unq(m.group(3)), "gu": unq(m.group(4))}


def tr(en, lang):
    """The same lookup as tr() in i18n/lang.ts."""
    if lang == "en":
        return en
    if en in STRINGS:
        return STRINGS[en][lang]
    nums = re.findall(r"\d+", en)
    if nums:
        key = re.sub(r"\d+", "{n}", en)
        if key in STRINGS:
            it = iter(nums)
            return re.sub(r"\{n\}", lambda _: next(it, ""), STRINGS[key][lang])
    return en


# ------------------------------------------------------------------------------------ who says what

ADULTS = CAST["crowd"]["male"] + CAST["crowd"]["female"] + ["elder_m", "elder_f"]
EVERYONE = sorted(CAST["voices"])
SAID = {}  # english source -> set of voices


def says(voices, text, where):
    if not text or text == "…" or text in CAST["names"] or text in CAST["labelsBySex"]:
        return  # (the speaker labels in Game.ts NAMES look like lines to the patterns above)
    SAID.setdefault(text, {"voices": set(), "where": set()})
    SAID[text]["voices"].update(voices)
    SAID[text]["where"].add(where)


def voice_of_name(name):
    return CAST["names"].get(name)


# mission dialogue: ["Speaker", "line"] and { speaker: "Speaker", text: "line" }
for rel in ("mission/sandhyaAarti.ts", "core/Game.ts"):
    src = read(rel)
    for m in re.finditer(r'\[\s*"([^"]+)"\s*,\s*' + LIT + r'\s*\]', src):
        v = voice_of_name(m.group(1))
        if v:
            says([v], unq(m.group(2)), rel)
    for m in re.finditer(r'speaker:\s*"([^"]+)"\s*,\s*text:\s*' + LIT, src):
        v = voice_of_name(m.group(1))
        if v:
            says([v], unq(m.group(2)), rel)

# Pandit-ji's dialogue round Arjun's puja (a text may be cond ? "…" : "…"; a `template` with today's date is not recorded)
for m in re.finditer(r'speaker:\s*"([^"]+)"\s*,\s*text:\s*([^`}]*?)\s*,?\s*\}', read("puja/PujaScene.ts")):
    v = voice_of_name(m.group(1))
    if v:
        for t in re.findall(LIT, m.group(2)):
            says([v], unq(t), "puja/PujaScene.ts")

# speech bubbles of the mission's people: this.priest.say("…" or cond ? "…" : "…", seconds)
FIELDS = {"priest": "pandit", "sadhu": "sadhu", "dadi": "dadi", "chaiwala": "ramesh", "flower": "kamla", "ghee": "gopal", "mehta": "mehta"}
for m in re.finditer(r'this\.(\w+)\.say\(((?:[^;])*?),\s*[\d.]+\)', read("mission/sandhyaAarti.ts")):
    v = FIELDS.get(m.group(1))
    if v is None:
        print(f"  ! unknown speaker this.{m.group(1)}.say: add it to FIELDS")
        continue
    for t in re.findall(LIT, m.group(2)):
        says([v], unq(t), "mission bubble")

# anyone hit or bumped
for t in re.findall(r'who\.say\(' + LIT, read("core/Game.ts")):
    says(EVERYONE, unq(t), "bumped")
bump = re.search(r'BUMP_LINES[^=]*=\s*\[(.*?)\];', read("npc/Npc.ts"), re.S)
for t in re.findall(LIT, bump.group(1)):
    says(EVERYONE, unq(t), "bump")

# street greetings and neighbours' chats
ped = read("npc/Pedestrians.ts")
for t in re.findall(LIT, re.search(r'const GREETINGS\s*=\s*\[(.*?)\];', ped, re.S).group(1)):
    says(ADULTS, unq(t), "greeting")
for t in re.findall(LIT, re.search(r'const CHATS[^=]*=\s*\[(.*?)\n\];', ped, re.S).group(1)):
    says(ADULTS, unq(t), "chat")
kid_hello = re.search(r'w\.role === "kid" \? \[(.*?)\]', ped)
for t in re.findall(LIT, kid_hello.group(1)):
    says(["boy", "girl"], unq(t), "kid greeting")

# common sense on the footpath: parked cars, traffic, people in the way, someone fallen
sense = read("npc/StreetSense.ts")
for t in re.findall(LIT, re.search(r'const SENSE_LINES\s*=\s*\{(.*?)\n\};', sense, re.S).group(1)):
    says(ADULTS, unq(t), "footpath")
for t in re.findall(LIT, re.search(r'const KID_LINES\s*=\s*\{(.*?)\};', sense, re.S).group(1)):
    says(["boy", "girl"], unq(t), "footpath kid")

# the sabzi-wala's calls
for t in re.findall(LIT, re.search(r'const CALLS\s*=\s*\[(.*?)\];', read("world/Laari.ts"), re.S).group(1)):
    says(["sabzi"], unq(t), "sabzi call")

# talking to people on the street: talkFor() lines and replies, said by the role's two voices
names = {m.group(1): (m.group(2), m.group(3)) for m in re.finditer(r'(\w+):\s*\["([^"]+)",\s*"([^"]+)"\]', re.search(r'const NAMES[^=]*=\s*\{(.*?)\};', read("core/Game.ts"), re.S).group(1))}


def role_voices(role):
    pair = []
    for i, label in enumerate(names.get(role, ("", ""))):
        v = CAST["names"].get(label) or (CAST["labelsBySex"].get(label) or [None, None])[i]
        if v:
            pair.append(v)
    return pair


folk = read("npc/Folk.ts")
body = folk[folk.index("export function talkFor"):]
blocks = re.split(r'\n    (case "(\w+)":|default:)', body)
# re.split with groups: [pre, label, role, block, label, role, block, ...]
for i in range(1, len(blocks) - 2, 3):
    role = blocks[i + 1] or "towns"
    block = blocks[i + 2]
    voices = role_voices(role)
    if role == "tourist" or not voices:
        continue  # visitors from elsewhere speak English: the device's voice
    for m in re.finditer(r'(label|hint|deed|reply)?:?\s*' + LIT, block):
        if m.group(1) in ("label", "hint", "deed"):
            continue
        says(voices, unq(m.group(2)), f"talk {role}")


# ------------------------------------------------------------------------------------ mantras

def dev_reading(s):
    """How a Sanskrit line is given to the Hindi voice: Om as a word, no avagraha, a danda for the double danda."""
    s = s.replace("ॐ", "ओम्").replace("ૐ", "ओम्").replace("ऽ", "").replace("॥", "।").replace("…", ", ")
    s = re.sub(r"\s*,\s*,", ",", s)
    return re.sub(r"\s+", " ", s).strip(" ,")


CHANTS = {}  # (voice, the text as the game passes it to Voice.speak) -> the Devanagari reading


def chant(voices, text, dev):
    for v in voices:
        CHANTS[(v, text)] = dev_reading(dev)


# the puja's mantras: said in Devanagari in every language (PujaScene.chant passes it when it is recorded)
puja = read("puja/PujaData.ts")
DEITY = unq(re.search(r"const DEITY = " + LIT, puja).group(1))
steps_src = puja[puja.index("export const STEPS"):]
steps_src = steps_src[: steps_src.index("\n];")]
STEP_MANTRA = {}
for chunk in re.split(r"\n  \{\n", steps_src)[1:]:
    sid = unq(re.search(r"id:\s*" + LIT, chunk).group(1))
    m_sm = re.search(r"\.\.\.sm\(\s*" + LIT + r"\s*,", chunk)
    m_mantra = re.search(r"\bmantra:\s*" + LIT, chunk)
    if m_sm:
        STEP_MANTRA[sid] = f"{DEITY}। {unq(m_sm.group(1))}॥"  # as sm() in PujaData.ts
    elif m_mantra and unq(m_mantra.group(1)):
        STEP_MANTRA[sid] = unq(m_mantra.group(1))
pan_src = puja[puja.index("export const PANCHAMRIT"):]
BATHS = [unq(t) for t in re.findall(r"\bdev:\s*" + LIT, pan_src[: pan_src.index("] as const;")])]
BATHS.append(unq(re.search(r"SHUDDHODAKA = \{\s*dev:\s*" + LIT, puja).group(1)))

# the sankalpa, in the pieces Panchang.sankalpa() says it in: every year, month and paksha, tithi and day
pan = read("puja/Panchang.ts")


def table(name):
    body = re.search(r"export const " + name + r"\s*=\s*\[(.*?)\]\s*as const;", pan, re.S).group(1)
    return [unq(d) for _, d in re.findall(r"\[\s*" + LIT + r"\s*,\s*" + LIT + r"\s*\]", body)]


def pair(name):
    return unq(re.search(r"export const " + name + r"\s*=\s*\[\s*" + LIT + r"\s*,\s*" + LIT, pan).group(2))


OPEN = "".join(unq(t) for t in re.findall(LIT, re.search(r"export const SANKALPA_OPEN\s*=\s*(.*?);", pan, re.S).group(1)))
WHO = dict((k, unq(v)) for k, v in re.findall(r"(\w+):\s*" + LIT, re.search(r"export const ARJUN = \{(.*?)\}", pan).group(1)))
I_AM = WHO["nameDev"] + ("ोऽहं" if "\u0915" <= WHO["nameDev"][-1] <= "\u0939" else "हं" if WHO["nameDev"].endswith("ा") else " अहं")
DEV_DIGITS = "०१२३४५६७८९"
SANKALPA = [OPEN]
SANKALPA += [f"विक्रमसंवत् {''.join(DEV_DIGITS[int(c)] for c in str(y))}" for y in range(2080, 2100)]
SANKALPA += [f"{m}मासे {p}पक्षे" for m in table("MONTHS") for p in ("शुक्ल", "कृष्ण")]
SANKALPA += [f"{t}तिथौ" for t in table("TITHI") + [pair("PURNIMA"), pair("AMAVASYA")]]
SANKALPA += table("VARA")
SANKALPA += [f"{WHO['gotraDev']}गोत्रः {I_AM} श्रीरत्नेश्वरमहादेवप्रीत्यर्थं {k}पूजनं करिष्ये॥" for k in ("षोडशोपचार", "पञ्चोपचार")]


def puja_voice(speaker):
    # (PujaScene.voiceProfile: Pappa on the phone is Pandit-ji)
    return CAST["names"].get("Pandit-ji" if speaker.startswith("Pappa") else speaker)


def puja_says(voice, ids):
    for sid in ids:
        if sid in STEP_MANTRA:
            chant([voice], STEP_MANTRA[sid], STEP_MANTRA[sid])
        if sid == "snana":
            for t in BATHS:
                chant([voice], t, t)
        if sid == "sankalpa":
            for t in SANKALPA:
                chant([voice], t, t)


# Arjun's puja with Pandit-ji: every step; the story's own pujas (S.g.puja.runCustom): their steps, by their speaker
puja_says(puja_voice("Pandit-ji"), list(STEP_MANTRA) + ["sankalpa"])
for f in sorted((SRC / "story").glob("*.ts")):
    for m in re.finditer(r"runCustom\(\{\s*ids:\s*\[(.*?)\](.*?)speaker:\s*" + LIT, f.read_text(encoding="utf-8"), re.S):
        v = puja_voice(unq(m.group(3)))
        if v:
            puja_says(v, [unq(t) for t in re.findall(LIT, m.group(1))])
        else:
            print(f"  ! no voice for the puja speaker {unq(m.group(3))} in {f.name}")

# the havan's mantras (TempleLife: the acharya's npc.say, translated as every line): each language's form, one reading
temple = read("activity/TempleLife.ts")
acharya = re.search(r'sitter\(person\([^)]*"([^"]+)"\)[^;]*HAVAN', temple).group(1)
for t in re.findall(LIT, re.search(r"const MANTRAS\s*=\s*\[(.*?)\];", temple, re.S).group(1)):
    en = unq(t)
    v = CAST["names"].get(acharya)
    if not v:
        print(f"  ! no voice for the havan's {acharya}")
        break
    hi = tr(en, "hi")
    for form in {en, hi, tr(en, "gu")}:
        chant([v], form, hi.replace(" स्वाहा", ", स्वाहा"))  # (a breath before the Svaha, as the ahuti is given)


# ------------------------------------------------------------------------------------ what to record

def fnv(s):
    """FNV-1a over UTF-16 code units, as voiceKey() in audio/Voice.ts."""
    h = 0x811C9DC5
    b = s.encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def reading(text, lang):
    """What the Hindi voice reads for a line as the game passes it."""
    s = text
    if lang == "gu":
        s = "".join(chr(ord(c) - 0x180) if 0x0A80 <= ord(c) <= 0x0AFF else c for c in s)
    s = re.sub(r"₹\s?(\d+)", r"\1 रुपये", s)
    s = s.replace("…", ", ").replace("“", "").replace("”", "").replace('"', "").replace("'", "")
    s = re.sub(r"\s*,\s*,", ",", s)
    return re.sub(r"\s+", " ", s).strip(" ,")


JOBS = {}  # hash -> (voice, key, reading)
missing = []
for en, info in SAID.items():
    for lang in ("hi", "gu"):
        t = tr(en, lang)
        if t != en:
            for v in info["voices"]:
                JOBS[fnv(f"{v}|{t}")] = (v, t, reading(t, lang))
        elif en in READINGS:
            for v in info["voices"]:
                JOBS[fnv(f"{v}|{en}")] = (v, en, reading(READINGS[en], "hi"))
        elif lang == "hi":
            missing.append((en, sorted(info["where"])))

for (v, text), dev in CHANTS.items():
    JOBS[fnv(f"{v}|{text}")] = (v, text, dev)

keys = {}
for h, (v, k, _) in JOBS.items():
    if h in keys and keys[h] != (v, k):
        sys.exit(f"hash collision {h}: {keys[h]} and {(v, k)}")
    keys[h] = (v, k)


# ------------------------------------------------------------------------------------ recording

def find_ffmpeg():
    for c in (os.environ.get("FFMPEG"), shutil.which("ffmpeg"), os.path.expandvars(r"%LOCALAPPDATA%\Softdeluxe\Free Download Manager\ffmpeg.exe")):
        if c and Path(c).exists():
            return c
    sys.exit("ffmpeg not found: set FFMPEG to ffmpeg.exe")


_models = {}


def model(name):
    if name not in _models:
        try:
            from piper_tts import PiperVoice  # noqa: F401
        except ImportError:
            from piper import PiperVoice  # older name of the same package
        _models[name] = PiperVoice.load(str(VOICE_DIR / f"hi_IN-{name}-medium.onnx"))
    return _models[name]


def synth(voice_id, text):
    try:
        from piper_tts import SynthesisConfig
    except ImportError:
        from piper import SynthesisConfig
    c = CAST["voices"][voice_id]
    v = model(c["model"])
    sr = v.config.sample_rate
    shift = 2 ** (c.get("pitch", 0) / 12)
    # noise: how much the intonation varies (Piper's default 0.667: flat), noisew: how much the length of each sound
    # varies (0.8; above ~0.9 words come apart mid-sentence); pause: the breath between sentences (s)
    cfg = SynthesisConfig(length_scale=c.get("length", 1.0) * shift, noise_scale=c.get("noise", 0.667), noise_w_scale=c.get("noisew", 0.8))
    pause = np.zeros(int(sr * c.get("pause", 0.36)), dtype=np.float32)
    parts = []
    for sentence in v.phonemize(text):
        if not sentence:
            continue
        a = v.phoneme_ids_to_audio(v.phonemes_to_ids(sentence), cfg).astype(np.float32)
        if parts:
            parts.append(pause)
        parts.append(a)
    y = np.concatenate(parts)
    if shift != 1:
        from scipy.signal import resample_poly  # (slow to import: only when recording)

        # played faster / slower: the pitch moves, the length comes back to what was asked
        f = Fraction(1 / shift).limit_denominator(200)
        y = resample_poly(y, f.numerator, f.denominator).astype(np.float32)
    # trim the silence Piper leaves at both ends, keep a breath of it
    loud = np.flatnonzero(np.abs(y) > 0.02 * np.abs(y).max())
    if len(loud):
        y = y[max(0, loud[0] - int(sr * 0.05)): loud[-1] + int(sr * 0.2)]
    # even loudness across voices (RMS of the speech), no clipping
    rms = np.sqrt(np.mean(y[np.abs(y) > 0.01 * np.abs(y).max()] ** 2)) or 1e-6
    y = y * (0.12 / rms)
    peak = np.abs(y).max()
    if peak > 0.95:
        y = y * (0.95 / peak)
    return y, sr


def encode(ffmpeg, y, sr, fx, out, room=True):
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        tmp = f.name
    try:
        with wave.open(tmp, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr)
            w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())
        # a warmer, clearer voice: no rumble, a little presence, gentle compression
        chain = ["highpass=f=70", "equalizer=f=2800:t=q:w=1.5:g=1.5", "acompressor=threshold=-22dB:ratio=2:attack=8:release=120:makeup=1"]
        if fx:
            chain.insert(1, fx)
        if room:
            # a small room: a voice in the air of a street or a home, not straight out of a box
            chain.append("aecho=0.9:0.6:18|31:0.10|0.06")
        # back to the loudness the lines had before the room and the gentler compression (about -24 dB mean)
        chain.append("volume=5.5dB" if room else "volume=2dB")
        chain.append("alimiter=limit=0.95")
        subprocess.run([ffmpeg, "-v", "error", "-y", "-i", tmp, "-af", ",".join(chain), "-ac", "1", "-ar", "22050",
                        "-c:a", "libmp3lame", "-b:a", "64k", str(out)], check=True)
    finally:
        os.unlink(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="record again even where the file exists")
    ap.add_argument("--voice", help="only this voice (with --force: record it again)")
    ap.add_argument("--list", action="store_true", help="list the lines, record nothing")
    a = ap.parse_args()

    by_voice = {}
    for h, (v, k, r) in JOBS.items():
        by_voice.setdefault(v, []).append((h, k, r))
    print(f"{len(SAID)} spoken lines, {len(JOBS)} recordings over {len(by_voice)} voices")
    for v in sorted(by_voice):
        print(f"  {v:8} {len(by_voice[v])}")
    if missing:
        print(f"\n{len(missing)} lines have no Hindi translation or reading (the device's voice reads them):")
        for en, where in sorted(missing):
            print(f"  [{', '.join(where)}] {en}")
    if a.list:
        return

    ffmpeg = find_ffmpeg()
    OUT.mkdir(parents=True, exist_ok=True)
    made = 0
    for h, (v, k, r) in sorted(JOBS.items(), key=lambda x: x[1][0]):
        out = OUT / f"{h}.mp3"
        if a.voice and v != a.voice:
            continue
        if out.exists() and not a.force:
            continue
        y, sr = synth(v, r)
        encode(ffmpeg, y, sr, CAST["voices"][v].get("fx"), out, CAST["voices"][v].get("room", True))
        made += 1
        if made % 50 == 0:
            print(f"  recorded {made}…", flush=True)
    stale = [p for p in OUT.glob("*.mp3") if p.stem not in JOBS]
    for p in stale:
        p.unlink()
    LIST.write_text(json.dumps(sorted(JOBS), separators=(",", ":")) + "\n", encoding="utf-8")
    size = sum(p.stat().st_size for p in OUT.glob("*.mp3"))
    print(f"recorded {made}, removed {len(stale)} no longer said; {len(JOBS)} files, {size / 1e6:.1f} MB in {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
