# 語音生成參數備份（2026-12-25）
只備份參數與腳本，不含模型權重、不含參考錄音。網站只作中介：用家裝置直接向官方來源下載三個指定模型並快取於手機，網站預先調好參數，不託管權重。

## 廣東話 v14
- 模型 JyutVoice（hon9kon9ize/JyutVoice），自家權重 research use only，其他用途須聯絡作者；不可公開散布權重。
- 完整檔案約 820 MB；瀏覽器 ONNX 子集約 451 MB，運行約需 1.5–2 GB RAM，超過 GitHub 單檔 100 MB 限制；Release 附件單檔上限 2 GB 技術可行，但授權不容許公開。
- 基準 v10 參數見 cantonese-v10-baseline.md；v14 後製 pitch×0.97 formant shifted、lowshelf 250Hz +1.75dB、highshelf 2.2kHz -1.75dB、loudnorm -16 LUFS。
- 腳本 gen_v10.py、gen_v12.py、segmenter.py、pronunciation.py。

## 英文 Qwen v3 基準
- Qwen3-TTS-12Hz-0.6B-Base，Apache-2.0；官方權重約 2.52 GB，safetensors 格式，未有官方瀏覽器 ONNX/WebGPU 推理格式，超過 GitHub 單檔限制，LFS 免費配額不足以長期存放；可由官方來源重新下載，腳本記錄版本與參數即可重現。
- 參數見 english-baseline.md，腳本 gen_en_research_v3.py。

## 普通話 ZipVoice v1/v3
- ZipVoice Distill INT8（sherpa-onnx），num_steps 4、speed 1.0；v3 只重做第三句連讀，其餘保留 v1。
- 腳本 gen_zh_welcome_zipvoice.py。權重重新下載來源以 sherpa-onnx 發布為準，不在此散布。

## 替代備份建議
- 權重與參考錄音只作私人備份（私人 repo／私人 Release／本機加密備份），不入公開 repo。
- 將來生成：按本目錄腳本加私人備份權重與參考錄音離線預生成，不依賴外部服務。

## 英文瀏覽器原型（2026-12-25）
- 採用 wavekat/Qwen3-TTS-0.6B-Base-ONNX INT4 匯出（Apache-2.0）+ danyalmalik tok_decoder_q4c8 量化 codec 解碼器（Apache-2.0）。
- 下載子集約 1.34 GB：talker prefill/decode 共用 .data 472 MB、code predictor 335 MB、codec 解碼器 130 MB、speaker/tokenizer encoder 227 MB、嵌入表約 165 MB、tokenizer 約 11 MB。
- text_embedding.npy 1.24 GB 不全下載，生成時以 HTTP Range 逐行取所需 token（每行 8 KB）；zip 匯入如含全檔則本機切片。
- 運行記憶體估計 1.5–2.5 GB；iPhone Safari 可能被系統終止，桌面 Chrome WebGPU 較穩妥。參考聲線 preset 只存用家本機，不入 repo、不公開原錄音。
- 三語模型各自一個 zip：網站串流打包下載（store），匯入支援 zip 解壓（store/deflate）。廣東話 zip 約 451 MB（JyutVoice 自家權重只限研究用途）；英文 zip 約 1.34 GB；普通話 zip 約 163 MB。
