# 英文報站生成基準（Lo 2026-12-25 定）
基準版：en-welcome-research-v3.wav（20.56s，原版20.69s）
模型：Qwen3-TTS-12Hz-0.6B-Base Apache-2.0，CPU bf16，RTF約13，離線預生成
參考：旺角柏景灣歡迎詞原版（同句式唔同目的地）
生成：整段一次，temperature 0.7，seed 20261225，raw 18.72s
後製：atempo 0.90，rubberband pitch×1.06 formant preserved，loudnorm -16 LUFS
量度：Dear0.40/our0.48/to0.42/and0.54s，F0 164/232/331Hz，ASR全文正確
腳本：~/workspace/voice-clone-work/gen_en_research_v3.py
註：v4 passenger/Bus拼寫引導版另存，基準仍以v3為準，除非Lo改定。
