import os,time,subprocess
os.environ['HF_HOME']=os.path.expanduser('~/workspace/voice-clone-work/hf-cache')
os.environ['HF_HUB_OFFLINE']='1'
os.chdir(os.path.expanduser('~/workspace/voice-clone-work'))
F=os.path.expanduser('~/workspace/user/files/')
# Ref A: welcome to Mong Kok (same sentence frame, different destination, strong HK accent)
subprocess.run(['ffmpeg','-y','-v','error','-i',F+'7F832978-A780-4B87-A3D7-7BC274900F78-16往旺角柏景灣_B.mp3','-ar','24000','-ac','1','research3_ref_welcome_mk.wav'],check=True)
refA_text=("Dear passengers, on behalf of Kowloon Motor Bus Company, I would like to welcome you on board "
"our route number 16 to Mong Kok Park Avenue. Further announcements will be made as we approach "
"various midway bus stops. It is our pleasure to have you on board and we wish you a pleasant journey.")
# Ref B: arrival + next-stop place names compilation (Cantonese syllable place names)
parts=[('5F5114FC-7722-44EC-B798-0AE6AB6A25AF-16到藍田廣田#TSN_B.mp3',
        "We have now arrived at Lam Tin, Kwong Tin Estate. All passengers, please alight here. Thank you for travelling on our route number 16."),
('0EE6C028-90E0-4952-BF68-8729F01FC513-觀塘站_B.mp3',"The next stop is Kwun Tong Station."),
('575F1227-A0E6-4525-B73E-27EFAACD2E1E-九龍城警署_B.mp3',"The next stop is Kowloon City Police Station."),
('350CA6A8-DCA7-4FF9-9B38-A3C8539186CF-九龍城轉車站富豪東方酒店_B.mp3',"The next stop is Kowloon City Bus Interchange, Regal Oriental Hotel."),
('CC41EC41-9E42-4615-AFC5-490E8E18A771-牛頭角下#TSN_B.mp3',"The next stop is Lower Ngau Tau Kok Estate.")]
inputs=[]; filt=[]
for i,(f,_) in enumerate(parts):
    inputs+=['-i',F+f]
    filt.append(f'[{i}:a]aresample=24000,apad=pad_dur=0.3[a{i}]')
filt.append(''.join(f'[a{i}]' for i in range(len(parts)))+f'concat=n={len(parts)}:v=0:a=1[out]')
subprocess.run(['ffmpeg','-y','-v','error']+inputs+['-filter_complex',';'.join(filt),'-map','[out]','-ac','1','research3_ref_compilation.wav'],check=True)
refB_text=' '.join(t for _,t in parts)
import torch, soundfile as sf
torch.set_num_threads(4)
from qwen_tts import Qwen3TTSModel
t0=time.time(); model=Qwen3TTSModel.from_pretrained("/home/hatch/workspace/voice-clone-work/hf-cache/hub/models--Qwen--Qwen3-TTS-12Hz-0.6B-Base/snapshots/5d83992436eae1d760afd27aff78a71d676296fc",device_map="cpu",dtype=torch.bfloat16)
print('loaded',round(time.time()-t0,1),flush=True)
full=("Dear passengers, on behalf of Kowloon Motor Bus Company, I would like to welcome you on board "
"our route number 16 to Lam Tin, Kwong Tin Estate. Further announcements will be made as we approach "
"various midway bus stops. It is our pleasure to have you on board and we wish you a pleasant journey.")
for seed,temp,tag,ref,rt in [(20261225,0.7,'hk_a','research3_ref_welcome_mk.wav',refA_text),
                             (20261225,0.7,'hk_b','research3_ref_compilation.wav',refB_text)]:
    torch.manual_seed(seed); t0=time.time()
    wavs,sr=model.generate_voice_clone(text=full,language="English",ref_audio=ref,ref_text=rt,temperature=temp,top_p=0.9)
    sf.write(f'research3_{tag}.wav',wavs[0],sr)
    print(tag,sr,round(len(wavs[0])/sr,2),round(time.time()-t0,1),flush=True)
