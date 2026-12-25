# v10 基準參數（Lo 2026-12-23 指定保存，勿遺失）
- 腳本: ~/workspace/voice-clone-work/gen_v10.py；分段 segmenter.py；讀音 pronunciation.py（粵拼分組 jyutping=True）
- 參考: 原版歡迎詞單段 (71AC36A8..._A.mp3, trim 首0.35s)，CAM++ spk embedding L2 normalize
- 文本: 各位乘客，歡迎乘搭九龍巴士公司十六線。本班車將由旺角柏景灣開往藍田廣田邨。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。
- 分段: 各位乘客，歡迎乘搭／九龍巴士公司／十六線／本班車將由／旺角柏景灣／開往／藍田廣田邨／中途將有廣播／提示各位乘客落車／祝各位旅途愉快
- 逐段 seed=777+k, length_scale=1.02, n_timesteps=10, dp_temperature=0.3, dp_pause_temperature=0.6, prosody_temperature=0.5, prosody_strength=1.0, max_pause_frames=12, max_edge_frames=5
- trim 靜音 threshold 0.02, 前留0.03s 後留0.05s; 停頓 詞組0.16s/逗號0.32s/句號0.50s; peak normalize 0.89; 24kHz; 總長17.35s
- 讀音修正: 愉 jyu4; 乘 sing4 將 zoeng1 中 zung1 六 luk6 柏 paak3 邨 cyun1 巴士 si2
