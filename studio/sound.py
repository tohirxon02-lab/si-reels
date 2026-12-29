"""python3 sound.py <papka>: voice.mp3 + script.txt (har qatorda bitta gap) + words.json → timing.js (gaplar va subtitr vaqti) va mix.wav (ovoz + effektlar).
words.json: ElevenLabs creative_get_flow_run_status javobidagi "words" ([[so'z, boshi, oxiri], ...]). Bo'lmasa, gaplar jimlik bo'yicha topiladi.
Qator boshida '!' bo'lsa, shu gapga subtitr chiqmaydi (matn ekranda katta yozilgan).
script.txt'dagi qator boshiga '~' qo'yilsa, shu gapda sahna almashadi (vush). cues.json bo'lsa: [[gap_raqami, ulush 0..1, 'pop'|'type:sekund'|'hit'], ...]"""
import sys, json, subprocess, numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt
from scipy.io import wavfile
d = sys.argv[1]; SR = 48000; LEAD, TAIL = 0.12, 0.9
raw = subprocess.run(['ffmpeg','-v','error','-i',d+'/voice.mp3','-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True,check=True).stdout
v = np.frombuffer(raw,'<f4').astype(float); L = [x.strip() for x in open(d+'/script.txt',encoding='utf8') if x.strip()]; cut = [i for i,x in enumerate(L) if '~' in x[:2]]; mute = [i for i,x in enumerate(L) if '!' in x[:2]]; L = [x.lstrip('~! ') for x in L]
try: words = json.load(open(d+'/words.json',encoding='utf8'))
except FileNotFoundError: words = None
h = SR//100; e = np.array([np.sqrt(np.mean(v[i:i+h]**2)+1e-12) for i in range(0,len(v)-h,h)]); db = 20*np.log10(e/np.percentile(e,95)); on = np.where(db>-32)[0]; off = 0 if words else max(0,on[0]-3)*h; v = v[off:(on[-1]+8)*h]; db = db[off//h:on[-1]+8]
caps=None
if words:
    k=0; st=[]; caps=[]
    for i,x in enumerate(L):
        ws=words[k:k+len(x.split())]; assert [w[0] for w in ws]==x.split(), ('script.txt va words.json mos emas', x); k+=len(ws); st.append(0 if i==0 else ws[0][1]-.06)
        if i in mute: continue
        g=[]; n0=len(caps)
        for w in ws:
            if g and (len(' '.join(q[0] for q in g))+len(w[0])>29 or g[-1][0][-1] in ',:!?.'): caps.append(g); g=[]
            g.append(w)
        caps.append(g)
        if len(g)==1 and len(caps)-n0>1 and len(caps[-2])>3 and caps[-2][-1][0][-1] not in ',:!?.': z=caps[-2]+g; caps[-2:]=[z[:len(z)//2],z[len(z)//2:]] # yakka so'z qolmasin
else:
    # jimliklar → gap chegaralari (dinamik dasturlash: uzun jimlik + kutilgan joyga yaqinlik)
    gaps=[]; i=0
    while i<len(db):
        if db[i]<-30:
            j=i
            while j<len(db) and db[j]<-30: j+=1
            if j-i>=9 and i>5 and j<len(db)-10: gaps.append((i/100,j/100))
            i=j
        else: i+=1
    w = np.array([len(x)+4 for x in L],float); ex = np.cumsum(w)/w.sum()*len(v)/SR; n=len(L)-1
    assert len(gaps)>=n, f'jimlik {len(gaps)} < {n}'
    cost=lambda k,g: ((g[1]-ex[k])/1.1)**2-6*min(g[1]-g[0],.7)
    D=np.full((n,len(gaps)),1e9); B=np.zeros((n,len(gaps)),int)
    for k in range(n):
        for g in range(len(gaps)):
            c=cost(k,gaps[g])
            if k==0: D[k,g]=c
            elif g>0: B[k,g]=int(np.argmin(D[k-1,:g])); D[k,g]=c+D[k-1,B[k,g]]
    g=int(np.argmin(D[-1])); pick=[g]
    for k in range(n-1,0,-1): g=B[k,g]; pick.append(g)
    st=[0]+[gaps[g][1]-.06 for g in pick[::-1]]
T=[0]+[round(x+LEAD,2) for x in st[1:]]+[round(len(v)/SR+LEAD+TAIL,2)]
js='window.T='+json.dumps(T)+';\n'
if caps:
    c=[[round(g[0][1]+LEAD-.05,2),round(g[-1][2]+LEAD+.1,2),' '.join(w[0] for w in g).replace("o'","o‘").replace("g'","g‘").replace("'","’")] for g in caps]
    for p,q in zip(c,c[1:]): p[1]=q[0] if q[0]-p[1]<.5 else p[1]
    js+='window.CAPS='+json.dumps(c,ensure_ascii=False)+';\n'
open(d+'/timing.js','w',encoding='utf8').write(js)
# ovoz: past shovqinni kesish, -14 LUFS atrofida
N=int(T[-1]*SR); out=np.zeros((N,2)); v=sosfilt(butter(2,75,'hp',fs=SR,output='sos'),v); v=v/np.sqrt(np.mean(v[np.abs(v)>.01]**2))*.16; v=np.tanh(v*1.25)/1.25
a=int(LEAD*SR); vv=np.zeros(N); vv[a:a+len(v)]=v[:N-a]; rng=np.random.default_rng(7)
def add(t,s,g,p=0):
    i=int(t*SR); s=s[:max(0,N-i)]
    if i>=0 and len(s): out[i:i+len(s),0]+=s*g*(1-max(0,p)); out[i:i+len(s),1]+=s*g*(1+min(0,p))
def whoosh(D=.5):
    t=np.linspace(0,1,int(D*SR)); x=rng.normal(size=len(t)); y=np.zeros_like(x); m=8
    for q in range(m):
        f=300*2**(q/m*3.4); s=sosfilt(butter(2,[f,f*1.6],'bp',fs=SR,output='sos'),x); y+=s*np.exp(-((t-(.2+.55*q/m))/.17)**2)
    return y*np.sin(np.pi*t)**1.3
def pop(f=520): t=np.arange(int(.13*SR))/SR; return np.sin(2*np.pi*(f*t+110*(1-np.exp(-t*50))/50*3))*np.exp(-t*34)*np.minimum(1,t*900)
def tick(): t=np.arange(int(.025*SR))/SR; return sosfilt(butter(2,[1500,5200],'bp',fs=SR,output='sos'),rng.normal(size=len(t)))*np.exp(-t*230)
def hit(): t=np.arange(int(.9*SR))/SR; return np.sin(2*np.pi*(52*t+34*(1-np.exp(-t*22))/22))*np.exp(-t*5.5)+.25*np.sin(2*np.pi*784*t)*np.exp(-t*9)
for i in cut: add(T[i]-.3,whoosh(),.16)
try: cues=json.load(open(d+'/cues.json'))
except FileNotFoundError: cues=[]
for k,u,c in cues:
    t=T[k]+(T[k+1]-T[k])*u
    if c.startswith('type'):
        z=t; end=t+float(c.split(':')[1])
        while z<end: add(z,tick(),.22*rng.uniform(.6,1),rng.uniform(-.3,.3)); z+=rng.uniform(.045,.095)
    else: add(t,{'pop':pop(rng.uniform(480,620)),'hit':hit()}[c],{'pop':.11,'hit':.3}[c])
# yumshoq fon: sekin akkordlar, ovoz paytida pasayadi
t=np.arange(N)/SR; bed=np.zeros(N); ch=[[110,165,220,277.2],[92.5,138.6,185,277.2],[73.4,146.8,220,293.7],[82.4,164.8,207.7,247]]; bar=3.2
for q in range(int(T[-1]/bar)+1):
    x=np.clip((t-q*bar)/.7,0,1)*np.clip(((q+1)*bar+.5-t)/.7,0,1)
    for f in ch[q%4]: bed+=x*(np.sin(2*np.pi*f*t)+.35*np.sin(2*np.pi*2.003*f*t))
pl=np.zeros(N)
for q in range(int(T[-1]/.4)):
    f=ch[int(q*.4/bar)%4][[1,3,2,3][q%4]]*2; i=int(q*.4*SR); s=np.arange(min(int(.35*SR),N-i))/SR; pl[i:i+len(s)]+=np.sin(2*np.pi*f*s)*np.exp(-s*13)
env=sosfiltfilt(butter(1,3,'lp',fs=SR,output='sos'),np.abs(vv)); duck=1-.55*np.clip(env/.06,0,1); fade=np.clip(t/.05,0,1)*np.clip((T[-1]-t)/.7,0,1)
m=vv[:,None]+out+((bed*.0095+pl*.017)*duck*fade)[:,None]; pk=np.abs(m).max(); m*=min(1,.9/pk)
wavfile.write(d+'/mix.wav',SR,(m*32767).astype('<i2')); print('T =',T); print('gap uzunligi:',[round(b-a,2) for a,b in zip(T,T[1:])])
