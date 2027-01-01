"""Verify every recorded voice by decoding the delivered AAC, including final silence."""
from pathlib import Path
import json, struct, subprocess
import numpy as np
root=Path(__file__).resolve().parents[1]/'dist'
def decode(file):
    data=subprocess.check_output(['ffmpeg','-nostdin','-threads','1','-filter_threads','1','-loglevel','error','-i','pipe:','-vn','-ac','1','-ar','22050','-f','f32le','pipe:'],input=file)
    return np.frombuffer(data,dtype='<f4')
n=0
for bundle in sorted((root/'audio').glob('*.bin')):
    raw=bundle.read_bytes()
    offset=struct.unpack('<I',raw[:4])[0]+4
    header=json.loads(raw[4:offset])
    assert len(header['rows'])==23 and header['lang']==bundle.stem
    peaks=[]; levels=[]
    for number,(size,cues) in enumerate(header['rows'],1):
        audio=decode(raw[offset:offset+size])
        offset+=size
        assert abs(len(audio)/22050-33)<.08
        assert np.max(np.abs(audio[30*22050:]))<.003
        peaks.append(abs(audio).max())
        assert len(cues)==6
        for start,end in cues:
            segment=audio[round(start*22050):round(end*22050)]
            levels.append(segment.std())
            assert segment.std()>.012,(bundle,number,start)
        n+=1
    assert offset==len(raw) and max(peaks)<1
    print(bundle.stem,'max peak',round(float(max(peaks)),3),'min RMS',round(float(min(levels)),4),flush=True)
assert n==322
tone=decode((root/'assets/bulletin.m4a').read_bytes())
assert .45<len(tone)/22050<.65 and tone[:2205].std()>.015 and abs(tone).max()<1
print(n,'clips and countdown passed')
