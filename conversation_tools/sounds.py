"""The game's voice lines: which Sound objects exist, and how long each one plays.

Every line is a Sound object in System/DeusExConAudio<Pkg>.u holding a plain MP3. Its length
comes from counting the MP3's frames, which is exact for both constant and variable bitrates.
"""
import pathlib

from upkg import Pkg

# MPEG audio frame header tables (Layer III)
BITRATES = {  # kbit/s by version: MPEG-1, and MPEG-2/2.5
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
}
SAMPLE_RATES = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}


def mp3_seconds(b: bytes) -> float:
    """Play length of an MP3, by walking its frames."""
    p, samples, rate = 0, 0, 0
    if b[:3] == b"ID3":  # skip an ID3v2 tag
        p = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127))
    while p + 4 <= len(b):
        if b[p] != 0xFF or b[p + 1] & 0xE0 != 0xE0:
            p += 1
            continue
        version = (b[p + 1] >> 3) & 3  # 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
        layer = (b[p + 1] >> 1) & 3  # 1 = Layer III
        bitrate_i, rate_i, padding = b[p + 2] >> 4, (b[p + 2] >> 2) & 3, (b[p + 2] >> 1) & 1
        if version == 1 or layer != 1 or rate_i == 3 or bitrate_i in (0, 15):
            p += 1
            continue
        rate = SAMPLE_RATES[version][rate_i]
        kbps = BITRATES[1 if version == 3 else 2][bitrate_i]
        per_frame = 1152 if version == 3 else 576
        size = per_frame // 8 * kbps * 1000 // rate + padding
        samples += per_frame
        p += size
    return samples / rate if rate else 0.0


def sound_bytes(p: Pkg, e: dict) -> bytes:
    """The audio data of a Sound export: (empty) properties, format name, skip offset, byte count, data."""
    p.p = e["off"]
    while p.names[p.ci()] != "None":
        pass
    p.ci()  # format, "MP3"
    p.p += 4
    n = p.ci()
    return p.d[p.p:p.p + n]


def voice_lines(game: str) -> dict:
    """{"DeusExConAudio<Pkg>/<sound name>.mp3" (lower case): seconds} for every voice line in the game."""
    out = {}
    for pkg_file in sorted(pathlib.Path(game, "System").glob("DeusExConAudio*.u")):
        p = Pkg(str(pkg_file))
        for e in p.exports:
            if p.class_name(e["class"]) == "Sound" and e["size"] > 0:
                out[f"{pkg_file.stem}/{e['name']}.mp3".lower()] = round(mp3_seconds(sound_bytes(p, e)), 2)
    return out
