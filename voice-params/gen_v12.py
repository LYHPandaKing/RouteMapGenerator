import os,sys,time,glob,torch,torchaudio
sys.path.insert(0,os.path.expanduser('~/workspace/voice-clone-work'))
sys.path.insert(0,os.path.expanduser('~/workspace/voice-clone-work/JyutVoice'))
os.chdir(os.path.expanduser('~/workspace/voice-clone-work/JyutVoice'))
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
SR=24000
def trim(w):
    a=w[0].abs(); idx=(a>0.02).nonzero()
    if len(idx)==0: return w
    s=max(0,int(idx[0])-int(SR*0.03)); e=min(w.shape[1],int(idx[-1])+int(SR*0.05))
    return w[:,s:e]
def edge_fade(w,ms=35):
    # raised-cosine fade at both edges to remove splice clicks / abrupt onsets
    n=int(SR*ms/1000); w=w.clone()
    if w.shape[1]>2*n:
        ramp=0.5-0.5*torch.cos(torch.linspace(0,3.14159265,n))
        w[0,:n]*=ramp; w[0,-n:]*=ramp.flip(0)
    return w
def gen(segs,label,outname):
    pieces=[]
    for k,(seg,pause) in enumerate(segs):
        jp=to_jyutping_grouped(seg); print(label,'JP',seg,jp,flush=True)
        t=prepare_text(jp,'yue','pydips',True,jyutping=True)
        tok=text_tokens(t,lang='yue',add_blank=acoustic.manifest['add_blank'],jyutping=True)
        t0=time.time()
        wav,info=synthesise_wave(acoustic,decoder,hift,spk,c,tok,seed=777+k,length_scale=1.02,device=torch.device('cpu'),n_timesteps=10,dp_temperature=0.3,dp_pause_temperature=0.6,prosody_temperature=0.5,prosody_strength=1.0,max_pause_frames=12,max_edge_frames=5)
        wav=edge_fade(trim(wav.cpu()))
        print(label,seg,'dur',round(wav.shape[1]/SR,2),'pause',pause,'wall',round(time.time()-t0,1),flush=True)
        pieces.append(wav)
        if pause>0: pieces.append(torch.zeros(1,int(SR*pause)))
    out=torch.cat(pieces,dim=1); out=out/out.abs().max()*0.89
    p=os.path.expanduser(f'~/workspace/your_files/voice-clone-test/{outname}')
    torchaudio.save(p,out,SR); print(p,'total',round(out.shape[1]/SR,2),flush=True)

# A: sentence-level (4 chunks) - prosody continuous within each sentence, joins only at sentence boundaries
sent=[('各位乘客，歡迎乘搭九龍巴士公司十六線',0.48),
      ('本班車將由旺角柏景灣開往藍田廣田邨',0.48),
      ('中途將有廣播，提示各位乘客落車',0.48),
      ('祝各位旅途愉快',0)]
gen(sent,'A','v12a-welcome.wav')
# B: paired phrase chunks (6 chunks) - longer than v10's 10, shorter than full sentence
pair=[('各位乘客，歡迎乘搭九龍巴士公司',0.14),
      ('十六線',0.48),
      ('本班車將由旺角柏景灣',0.14),
      ('開往藍田廣田邨',0.48),
      ('中途將有廣播，提示各位乘客落車',0.48),
      ('祝各位旅途愉快',0)]
gen(pair,'B','v12b-welcome.wav')
