import os,sys,time,glob,torch,torchaudio
sys.path.insert(0,os.path.expanduser('~/workspace/voice-clone-work'))
sys.path.insert(0,os.path.expanduser('~/workspace/voice-clone-work/JyutVoice'))
os.chdir(os.path.expanduser('~/workspace/voice-clone-work/JyutVoice'))
from segmenter import segment
from pronunciation import to_jyutping_grouped
from jyutvoice.utils.onnx_infer import extract_spk_embedding,load_decoder_and_vocoder,prepare_text,synthesise_wave,to_16k_mono
from jyutvoice.utils.onnx_synth import OnnxAcousticModel,load_session,text_tokens
base=os.path.expanduser('~/workspace/voice-clone-work')
acoustic=OnnxAcousticModel(f'{base}/jyut-models/onnx_models',threads=2)
decoder,affine,hift=load_decoder_and_vocoder('configs/onnx_infer.yaml','onnx',f'{base}/jyut-models/pretrained_models',torch.device('cpu'),threads=2)
spk_model=load_session(f'{base}/jyut-models/pretrained_models/campplus.onnx',threads=1)
orig=glob.glob(os.path.expanduser('~/workspace/user/files/71AC36A8*'))[0]
ref,sr=torchaudio.load(orig); ref=ref[:,int(sr*0.35):]
spk=torch.nn.functional.normalize(extract_spk_embedding(spk_model,to_16k_mono(ref,sr)),dim=1)
with torch.no_grad(): c=affine(spk)
full='各位乘客，歡迎乘搭九龍巴士公司十六線。本班車將由旺角柏景灣開往藍田廣田邨。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。'
segs=segment(full); print(segs,flush=True)
SR=24000; pieces=[]
def trim(w):
    a=w[0].abs(); idx=(a>0.02).nonzero()
    if len(idx)==0: return w
    s=max(0,int(idx[0])-int(SR*0.03)); e=min(w.shape[1],int(idx[-1])+int(SR*0.05))
    return w[:,s:e]
for k,(seg,pause) in enumerate(segs):
    jp=to_jyutping_grouped(seg); print('JP',seg,jp,flush=True)
    t=prepare_text(jp,'yue','pydips',True,jyutping=True)
    tok=text_tokens(t,lang='yue',add_blank=acoustic.manifest['add_blank'],jyutping=True)
    t0=time.time()
    wav,info=synthesise_wave(acoustic,decoder,hift,spk,c,tok,seed=777+k,length_scale=1.02,device=torch.device('cpu'),n_timesteps=10,dp_temperature=0.3,dp_pause_temperature=0.6,prosody_temperature=0.5,prosody_strength=1.0,max_pause_frames=12,max_edge_frames=5)
    wav=trim(wav.cpu())
    print(seg,'dur',round(wav.shape[1]/SR,2),'pause',pause,'wall',round(time.time()-t0,1),flush=True)
    pieces.append(wav)
    pause={0.18:0.16,0.3:0.32,0.45:0.50}.get(pause,pause)
    if pause>0: pieces.append(torch.zeros(1,int(SR*pause)))
out=torch.cat(pieces,dim=1)
# loudness normalize peak 0.89
out=out/out.abs().max()*0.89
p=os.path.expanduser('~/workspace/your_files/voice-clone-test/v10-welcome.wav')
torchaudio.save(p,out,SR); print(p,'total',out.shape[1]/SR)
