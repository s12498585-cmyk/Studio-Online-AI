"""All neural inference happens in this process, never in the browser."""
import base64
import gc
import io
import json
import os
from pathlib import Path
import re

CHAT = {'small':('0.5','7ae557604adf67be50417f59c2c2f167def9a775'),
        'large':('1.5','989aa7980e4cf806f80c7fef2b1adb7bc71aa306')}
IMAGE_REV = 'cad0bd7495fa6c4bcca01b19a723dc91627fe84f'
loaded = None
engine = None


def load(which):
    global loaded, engine
    if which == loaded:
        return engine
    loaded = engine = None
    gc.collect()
    import torch
    torch.set_num_threads(max(1, min(8,int(os.getenv('STUDIO_THREADS','4')))))
    if which=='qwen4':
        from llama_cpp import Llama
        from huggingface_hub import hf_hub_download
        path=hf_hub_download("unsloth/Qwen3-4B-Instruct-2507-GGUF", "Qwen3-4B-Instruct-2507-Q4_K_M.gguf", revision="a06e946bb6b655725eafa393f4a9745d460374c9")
        engine=Llama(model_path=path,n_ctx=4096,n_threads=2,n_batch=256,verbose=False,chat_format="chatml")
    elif which=='mini':
        from training.train import Mini
        import numpy as np
        code=Path(__file__).with_name('training').joinpath('weights.js').read_text()
        data=json.loads(code.split('=',1)[1].strip().rstrip(';'))
        model=Mini(len(data['vocab']))
        params={k:torch.from_numpy(np.frombuffer(base64.b64decode(data['weights'][k]),dtype='<f4').copy()).reshape(t.shape)
                for k,t in model.state_dict().items()}
        model.load_state_dict(params)
        engine=(data['vocab'],model.eval())
    elif which in CHAT:
        from transformers import AutoTokenizer, AutoModelForCausalLM
        size,rev=CHAT[which]
        repo=f'Qwen/Qwen2.5-{size}B-Instruct'
        tokenizer=AutoTokenizer.from_pretrained(repo,revision=rev)
        model=AutoModelForCausalLM.from_pretrained(repo,revision=rev,torch_dtype=torch.bfloat16 if which == "large" else torch.float32,
              use_safetensors=True,low_cpu_mem_usage=True)
        engine=(tokenizer,model.eval())
    else:
        from diffusers import StableDiffusionPipeline, StableDiffusionImg2ImgPipeline
        pipe=StableDiffusionPipeline.from_pretrained('segmind/tiny-sd',revision=IMAGE_REV,
               torch_dtype=torch.float32,low_cpu_mem_usage=True)
        pipe.enable_attention_slicing()
        engine=(pipe,StableDiffusionImg2ImgPipeline(**pipe.components))
    loaded=which
    return engine


def mini(text):
    import torch
    from training.train import split
    vocab,model=load('mini')
    ids={w:i for i,w in enumerate(vocab)}
    q=[ids.get(w,4) for w in split(text.lower().strip().rstrip('?!.,।'))]
    fallback='I only know a few practice topics. Try “Tell me a story” or use Qwen for a broader question.'
    if not q or len(q)>14 or q.count(4)>.35*len(q):
        return fallback
    context=[1]+q+[2]
    reply=[]
    while len(context)<56:
        idx=int(model(torch.tensor([context]))[0,-1].argmax())
        if idx==3:
            return re.sub(r'\s+([,.!?।])',r'\1',' '.join(reply)) or fallback
        if idx<5:
            break
        reply.append(vocab[idx])
        context.append(idx)
    return fallback


def run(data):
    import torch
    with torch.inference_mode():
        kind=data['kind']
        if kind=='chat':
            if data['model']=='mini':
                return {'text':mini(data['prompt'])}
            if data['model']=='qwen4':
                llm=load('qwen4')
                turns=[dict(role='system',content='Answer in the user language. Follow all requested steps. Be concise. For image creation suggest /image plus an English description. Preferences: '+data['memory']),*data['history'],dict(role='user',content=data['prompt'])]
                while sum(len(llm.tokenize(t['content'].encode()))+16 for t in turns)>3430:
                    if len(turns)<=2:
                        return {'error':'Shorten your message or preferences.'}
                    del turns[1:3]
                answer=llm.create_chat_completion(messages=turns,max_tokens=512,temperature=0.65,top_p=0.85)
                return {'text':answer['choices'][0]['message']['content'].strip()}
            tok,model=load(data['model'])
            turns=[{'role':'system','content':'Be concise. Reply in the language of the user. Personal preferences: '+data['memory']}]
            turns.extend(data['history'])
            turns.append({'role':'user','content':data['prompt']})
            tokens=tok.apply_chat_template(turns,add_generation_prompt=True,return_tensors='pt')[:,-2048:]
            output=model.generate(tokens,attention_mask=torch.ones_like(tokens),max_new_tokens=192,do_sample=False)
            return {'text':tok.decode(output[0,tokens.shape[1]:],skip_special_tokens=True).strip()}
        from PIL import Image
        params={'prompt':data['prompt'],'num_inference_steps':18,'guidance_scale':7.0}
        if kind=='edit':
            raw=base64.b64decode(data['image'],validate=True)
            with Image.open(io.BytesIO(raw),formats=['JPEG','PNG']) as pic:
                if max(pic.size)>2048 or min(pic.size)<8:
                    raise ValueError('Image dimensions')
                w,h=pic.size
                dims=tuple(max(64,round(64*n/max(w,h))*8) for n in (w,h))
                params['image']=pic.convert('RGB').resize(dims)
            params['strength']=.5
        else:
            params['width'],params['height']={'1':(512,512),'0.75':(384,512),'1.5':(576,384)}[data['ratio']]
        pipe=load('image')[int(kind=='edit')]
        if kind=='create' and data.get('mode')=='fast':
            from diffusers import DPMSolverMultistepScheduler
            params['width'],params['height']={'1':(320,320),'0.75':(240,320),'1.5':(384,256)}[data['ratio']]
            params['num_inference_steps']=8
            # The server runs one inference at a time. Restore the shared pipeline for edits and quality mode.
            original=pipe.scheduler
            try:
                pipe.scheduler=DPMSolverMultistepScheduler.from_config(original.config,solver_order=2)
                pipe.disable_attention_slicing()
                result=pipe(**params)
            finally:
                pipe.scheduler=original
                pipe.enable_attention_slicing()
        else:
            result=pipe(**params)
        buf=io.BytesIO()
        result.images[0].save(buf,format='PNG')
        return {'image':base64.b64encode(buf.getvalue()).decode()}
