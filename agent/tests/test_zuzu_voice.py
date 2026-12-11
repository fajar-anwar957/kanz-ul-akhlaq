"""Zuzu voice style is registered with child-like AnaNeural delivery."""

from __future__ import annotations

from tts import STYLES, VoiceStyle


def test_zuzu_in_styles_and_voice_map():
    assert "zuzu" in STYLES
    style = STYLES["zuzu"]
    assert isinstance(style, VoiceStyle)
    assert style.voice == "en-US-AnaNeural"
    assert -18 <= style.rate <= 16
    assert -8 <= style.pitch <= 12
    assert style.rate == 6
    assert style.pitch == 4