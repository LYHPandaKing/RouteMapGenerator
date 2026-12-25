import time, os
import sherpa_onnx
import soundfile as sf
import numpy as np
BASE=os.path.dirname(os.path.abspath(__file__))
MODEL=os.path.join(BASE,"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia")
OUT=os.path.expanduser("~/workspace/your_files/voice-clone-test/zh-welcome-zipvoice.wav")
config=sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
 zipvoice=sherpa_onnx.OfflineTtsZipvoiceModelConfig(
  tokens=os.path.join(MODEL,"tokens.txt"),encoder=os.path.join(MODEL,"encoder.int8.onnx"),
  decoder=os.path.join(MODEL,"decoder.int8.onnx"),vocoder=os.path.join(BASE,"vocos_24khz.onnx"),
  data_dir=os.path.join(MODEL,"espeak-ng-data"),
  lexicon=os.path.join(MODEL,"lexicon.txt") if os.path.exists(os.path.join(MODEL,"lexicon.txt")) else ""),
 num_threads=4,provider="cpu",debug=False),max_num_sentences=1)
tts=sherpa_onnx.OfflineTts(config)
samples,sr=sf.read(os.path.join(BASE,"ref_zh.wav"),dtype="float32")
if samples.ndim>1: samples=samples[:,0]
ref_text="各位乘客，欢迎乘坐九龙巴士公司十六线。本班车将由旺角柏景湾开往蓝田广田邨。"
sentences=["各位乘客，欢迎乘坐九龙巴士公司十六线。",
"本班车将由旺角柏景湾开往蓝田广田邨。",
"中途将有广播，提示各位乘客下车。",
"祝各位旅途愉快。"]
parts=[]; t0=time.time()
for i,text in enumerate(sentences):
 gen=sherpa_onnx.GenerationConfig()
 gen.reference_audio=samples.tolist(); gen.reference_sample_rate=sr; gen.reference_text=ref_text
 gen.num_steps=4; gen.speed=1.0; gen.extra["min_char_in_sentence"]="5"
 t1=time.time(); audio=tts.generate(text,gen)
 print(i,text,f"gen {time.time()-t1:.1f}s audio {len(audio.samples)/audio.sample_rate:.2f}s sr {audio.sample_rate}")
 parts.append(np.array(audio.samples,dtype=np.float32))
 if i<len(sentences)-1: parts.append(np.zeros(int(audio.sample_rate*0.45),dtype=np.float32))
out=np.concatenate(parts)
sf.write(OUT,out,audio.sample_rate,subtype="PCM_16")
print(f"total gen {time.time()-t0:.1f}s audio {len(out)/audio.sample_rate:.2f}s RTF {(time.time()-t0)/(len(out)/audio.sample_rate):.2f} -> {OUT}")
