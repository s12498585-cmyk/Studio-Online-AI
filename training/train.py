"""Train a small causal transformer directly from the included text examples."""
import base64
import json
import math
import re
from pathlib import Path

import torch
from torch import nn
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[1]
D, N, DEPTH = 48, 56, 2


def split(text):
    return re.findall(r"[a-zA-Z0-9\u0900-\u0963]+|[^\s]", text)


def corpus():
    pairs = []
    for line in (ROOT / "training/dialogues.txt").read_text(encoding="utf8").splitlines():
        if not line.strip():
            continue
        questions, reply = line.split("\t")
        for q in questions.split("|"):
            prompt = split(q.lower().strip().rstrip("?!.,।"))
            pairs.append((prompt, split(reply)))
    vocab = ["<pad>", "<start>", "<answer>", "<end>", "<unk>"]
    vocab += sorted({w for q, a in pairs for w in q + a})
    ids = {w:i for i,w in enumerate(vocab)}
    inputs, targets = [], []
    for q, a in pairs:
        row = [1] + [ids[w] for w in q] + [2] + [ids[w] for w in a] + [3]
        if len(row) > N:
            raise ValueError(f"Shorten example: {q}")
        row += [0] * (N-len(row))
        inputs.append(row[:-1])
        targets.append([0]*(len(q)+1) + row[len(q)+2:])
    return vocab, torch.tensor(inputs), torch.tensor(targets)


def rms(x):
    return x * torch.rsqrt(x.square().mean(-1,keepdim=True)+1e-5)


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.qkv = nn.Linear(D,3*D,bias=False)
        self.out = nn.Linear(D,D,bias=False)
        self.up = nn.Linear(D,2*D,bias=False)
        self.down = nn.Linear(2*D,D,bias=False)

    def forward(self,x):
        q,k,v = self.qkv(rms(x)).chunk(3,-1)
        scores = (q @ k.transpose(-2,-1)) / math.sqrt(D)
        mask = torch.ones_like(scores[0],dtype=torch.bool).triu(1)
        attention = scores.masked_fill(mask,-torch.inf).softmax(-1)
        x = x + self.out(attention @ v)
        return x + self.down(F.relu(self.up(rms(x))))


class Mini(nn.Module):
    def __init__(self,size):
        super().__init__()
        self.emb = nn.Embedding(size,D)
        self.pos = nn.Embedding(N,D)
        self.layers = nn.ModuleList(Block() for _ in range(DEPTH))
        self.head = nn.Linear(D,size,bias=False)

    def forward(self,ids):
        x = self.emb(ids) + .22*self.pos(torch.arange(ids.size(1)))
        for block in self.layers:
            x = block(x)
        return self.head(rms(x))


def main():
    torch.manual_seed(7)
    torch.set_num_threads(2)
    vocab,x,y = corpus()
    length = int((y!=0).nonzero()[:,1].max())+1
    x,y = x[:,:length],y[:,:length]
    model = Mini(len(vocab))
    optim = torch.optim.AdamW(model.parameters(),lr=.007)
    for step in range(401):
        logits = model(x)
        loss = F.cross_entropy(logits.flatten(0,1),y.flatten(),ignore_index=0)
        optim.zero_grad()
        loss.backward()
        optim.step()
        if step%20==0:
            errors = int(((logits.argmax(-1)!=y)&(y!=0)).sum())
            print(step,round(loss.item(),5),errors,flush=True)
            if errors==0 and loss.item()<.012:
                break
    state = {k:base64.b64encode(v.detach().numpy().astype('<f4').tobytes()).decode()
             for k,v in model.state_dict().items()}
    info = dict(vocab=vocab,weights=state,width=D,depth=DEPTH,limit=N,
                count=sum(p.numel() for p in model.parameters()),pairs=len(x))
    print(info["count"],"parameters",len(x),"examples")
    (ROOT/'training/weights.js').write_text('globalThis.MINI='+json.dumps(info)+';\n',encoding='utf8')


if __name__=="__main__":
    main()
